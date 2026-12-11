import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { test } from "node:test";

// CLI 独立 workspace 的依赖补丁镜像规则（specs/drora-divergence-ledger.md 台账 112 缺陷 3）。
// 原因：apps/drora-cli 是独立的 pnpm workspace，根 workspace 不包含它，根 package.json 的
// pnpm.patchedDependencies 对它不生效。上游开源树根上有十条补丁，CLI 锁里存在其中五个目标包，
// 但 CLI 自己的 package.json 只带了两条，@aiden0z/pptx-renderer、@extend-ai/react-xlsx、
// chokidar 三条在产物里缺失。CI 用 pnpm --dir apps/drora-cli install --frozen-lockfile 构建，
// 所以本地与 CI 的产物同样缺补丁，冻结锁文件不会报错。
// 规则：
//   1. 根 patchedDependencies 里凡「包名@版本」出现在 CLI 锁的已锁定版本集合中的条目，CLI package.json
//      必须声明同一条，补丁文件名相同且与根 patches/ 下同名文件逐字节相同。只按「包名@版本」精确匹配：
//      CLI 锁里是同一包的其它版本时不算，那种差异另行判断。
//   2. CLI 声明的每条补丁必须登记在 CLI 锁的 patchedDependencies 段、路径一致、文件存在，登记的哈希等于
//      补丁文件内容的 sha256（两份真实锁里十五条登记逐条核对过，pnpm 的 patch_hash 就是补丁文件的摘要）。
//      补丁文件改了而锁没跟着更新，或者锁里的哈希、包键、引用一致地换成另一个值而补丁文件不动，
//      单看引用核对不出来，这一条能拦住。
//   3. 登记必须落到包上，按真实的依赖路径核对，不按哈希出现的次数计。pnpm 锁（lockfileVersion 9.0）里
//      packages 段的包键不带补丁哈希；打过补丁的包以 snapshots 段里「包名@版本(patch_hash=登记哈希)(peer…)」
//      的键出现；importer 的 version、snapshots 里别的包的依赖值再按这个键引用它。所以：锁里指向目标包的
//      每一处引用（importer 的 version、snapshots 的 dependencies／optionalDependencies 里的值）都必须带着
//      登记哈希且至少有一处；snapshots 段必须有带这个哈希的包键，且不能同时有同一版本不带哈希的包键。
//      只留登记与清单、把引用里的 patch_hash 抹掉，或者把哈希放在注释里、放在没人引用的包键上，都是
//      「声明了但没打上」，不算通过。
// 锁文件只按缩进读四个段（patchedDependencies、importers、packages、snapshots），只认 pnpm 写出来的行形态
// （依据是两份真实锁的逐行扫描，形态见 readLockfile）。不认识的形态、读不出来的引用直接失败，不当作通过：
// 读漏一处，规则就少核对一处。注释（整行或行尾）、带单双引号的段名与键是合法写法，照常接受。

const repository = resolve(import.meta.dirname, "../..");
const cliWorkspace = "apps/drora-cli";
const lockRelativePath = `${cliWorkspace}/pnpm-lock.yaml`;
// 这个测试要读的四个段。段里出现不认识的写法就失败；不读的段怎么写都不管。
const READ_SECTIONS = new Set(["patchedDependencies", "importers", "packages", "snapshots"]);
const DEPENDENCY_BLOCKS = new Set(["dependencies", "devDependencies", "optionalDependencies"]);
// 段名与键都可能是单引号、双引号或不带引号；括号里是三个候选，按同一个顺序取。
const QUOTED_OR_BARE = "(?:'([^'\\n]*)'|\"([^\"\\n]*)\"|([^'\"\\s:][^:\\n]*))";
const unquote = (text) => text.replace(/^['"]|['"]$/gu, "");
// 顶层段名。解析与下面的逐行改写共用同一个：改写时不认带引号的段名，变异会落空。
const SECTION_HEADING =
  /^(?:'([A-Za-z][A-Za-z0-9]*)'|"([A-Za-z][A-Za-z0-9]*)"|([A-Za-z][A-Za-z0-9]*)):(?:[ \t].*)?$/;
const nameOf = (match) => unquote(match[1] ?? match[2] ?? match[3]);

function unrecognized(section, line) {
  return `无法识别 ${lockRelativePath} 的 ${section} 段里的这一行：${line.trim().slice(0, 90)}。锁文件的写法变了，这个测试的解析器要跟着改，不能当作通过`;
}

// 「包名@版本(后缀)(后缀)」形式的键或值：目标是第一个左括号之前的部分，其余必须是首尾相接的括号组，
// 组内可以嵌套（peer 后缀形如 (react-dom@19.2.7(react@19.2.7))）。返回目标与括号组里的补丁哈希；形状不对返回 null。
function parseVersioned(text) {
  if (text.length === 0) return null;
  const open = text.indexOf("(");
  if (open < 0) return { target: text, hashes: [] };
  const target = text.slice(0, open);
  const rest = text.slice(open);
  let depth = 0;
  for (const char of rest) {
    if (char === "(") depth += 1;
    else if (char === ")") depth -= 1;
    else if (depth === 0) return null;
    if (depth < 0) return null;
  }
  if (depth !== 0 || target.length === 0) return null;
  return {
    target,
    hashes: [...rest.matchAll(/\(patch_hash=([0-9a-f]+)\)/gu)].map((use) => use[1]),
  };
}

// 行尾注释：不在引号里的「空白＋#」之后的内容不是这一行的值。
function cutComment(line) {
  let quote = "";
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (quote) {
      // 引号里的引号写成两个。
      if (char !== quote) continue;
      if (line[index + 1] === quote) index += 1;
      else quote = "";
    } else if (char === "'" || char === '"') quote = char;
    else if (char === "#" && index > 0 && /\s/u.test(line[index - 1])) return line.slice(0, index);
  }
  return line;
}

// 以 { 或 [ 开头的值是流式集合（resolution: {integrity: …}、cpu: [x64]），pnpm 写在一行里。
// 行内没闭合说明它跨了行，后面的行就不再是「键: 值」。
function flowClosed(value) {
  let depth = 0;
  let quote = "";
  for (let index = 0; index < value.length; index += 1) {
    const char = value[index];
    if (quote) {
      if (char !== quote) continue;
      if (value[index + 1] === quote) index += 1;
      else quote = "";
    } else if (char === "'" || char === '"') quote = char;
    else if (char === "{" || char === "[") depth += 1;
    else if (char === "}" || char === "]") {
      depth -= 1;
      if (depth === 0) return value.slice(index + 1).trim() === "";
    }
  }
  return false;
}

// pnpm 锁（lockfileVersion 9.0）只按缩进读。真实锁里出现过、这里认的行形态：
//   两格          条目键，键后面不带内容或只带空的 {}（importers 的目录、三个段的包键与补丁目标）；
//   patchedDependencies 的四格   只有 hash、path；
//   importers 的四格、六格、八格 块名、依赖名、specifier 与 version；依赖条目必须读到 version；
//   packages、snapshots 的四格   块名（dependencies、engines、resolution…）或包条目的字段（hasBin、optional）；
//   packages、snapshots 的六格及更深   块里的字段、依赖值（snapshots 的 dependencies／optionalDependencies）或列表项。
// importers 的 version 与 snapshots 里 dependencies／optionalDependencies 的值是对包的引用，逐条记下来；
// peerDependencies 里是版本范围，不指向确切的包。依赖块只能写成块（写成一行流式集合时里面的引用读不出来），
// 依赖值必须是标量，带括号时括号要成组。
function readLockfile(text) {
  const packages = new Map(); // 包名@版本 → 键上出现的补丁哈希集合（packages 段的键不带哈希，集合为空）
  const snapshots = new Map();
  const patchedDependencies = new Map();
  const references = []; // { name, target, hashes, via }：importer 的 version 与 snapshots 的依赖值
  let section = "";
  let target = "";
  let block = ""; // 包条目或 importer 下面四格缩进的块名
  let dependencyName = ""; // importers 里当前六格缩进的依赖名
  let versionSeen = false;
  // importer 的依赖条目要读到 version 才算完；条目换了还没读到，就是有一处引用没读出来。
  const closeDependency = (line) => {
    if (dependencyName !== "" && !versionSeen) throw new Error(unrecognized("importers", line));
    dependencyName = "";
    versionSeen = false;
  };
  const reference = (name, value, via, line) => {
    const parsed = /^[{[]/u.test(value) ? null : parseVersioned(unquote(value));
    if (parsed === null) throw new Error(unrecognized(section, line));
    references.push({ name, target: `${name}@${parsed.target}`, hashes: parsed.hashes, via });
  };
  let last = "";
  for (const rawLine of text.split("\n")) {
    last = rawLine.replace(/\r$/, "");
    if (last.trim() === "" || last.trimStart().startsWith("#")) continue;
    const line = cutComment(last).trimEnd();
    const heading = SECTION_HEADING.exec(line);
    if (heading) {
      closeDependency(line);
      section = nameOf(heading);
      target = "";
      block = "";
      continue;
    }
    if (!READ_SECTIONS.has(section)) continue;
    const indent = line.length - line.trimStart().length;
    // 缩进步长是 2，最浅的两格是条目键。
    if (indent < 2 || indent % 2 !== 0) throw new Error(unrecognized(section, line));
    const item = indent >= 6 && line.startsWith(`${" ".repeat(indent)}- `);
    const match = item
      ? null
      : new RegExp(`^ {${indent}}${QUOTED_OR_BARE}:(?:[ \\t]+(.*))?$`).exec(line);
    const name = match ? nameOf(match) : "";
    const value = match?.[4] === undefined ? null : match[4].trim() || null; // null＝键后面没有内容
    const emptyCollection = value !== null && ["{}", "[]"].includes(value.replace(/[ \t]+/gu, ""));
    const scalar = value !== null && !emptyCollection && !/^[{[]/u.test(value);
    const shaped =
      match !== null && (value === null || emptyCollection || scalar || flowClosed(value));
    if (section === "patchedDependencies") {
      if (indent === 2 && match && value === null) {
        const entry = parseVersioned(name);
        if (entry === null) throw new Error(unrecognized(section, line));
        target = entry.target;
        patchedDependencies.set(target, {});
        continue;
      }
      if (indent === 4 && shaped && scalar && target && (name === "hash" || name === "path")) {
        patchedDependencies.get(target)[name] = unquote(value);
        continue;
      }
      throw new Error(
        `无法识别 ${lockRelativePath} 的 patchedDependencies 段里 ${target || "（未知目标）"} 条目的这一行：${line.trim().slice(0, 90)}。登记条目只认 hash 与 path 两个字段，多出来的字段可能改变补丁是否生效，不能当作通过`,
      );
    }
    if (section === "importers") {
      if ((indent === 2 || indent === 4) && shaped && (value === null || emptyCollection)) {
        closeDependency(line);
        if (indent === 4) block = name;
        continue;
      }
      if (indent === 6 && match && value === null) {
        closeDependency(line);
        dependencyName = name;
        continue;
      }
      if (
        indent === 8 &&
        shaped &&
        scalar &&
        dependencyName !== "" &&
        (name === "specifier" || name === "version")
      ) {
        if (name === "version") {
          versionSeen = true;
          if (DEPENDENCY_BLOCKS.has(block)) reference(dependencyName, value, "importer", line);
        }
        continue;
      }
      throw new Error(unrecognized(section, line));
    }
    if (indent === 2) {
      if (!match || !(value === null || emptyCollection))
        throw new Error(unrecognized(section, line));
      const entry = parseVersioned(name);
      if (entry === null) throw new Error(unrecognized(section, line));
      target = entry.target;
      block = "";
      const table = section === "packages" ? packages : snapshots;
      if (!table.has(target)) table.set(target, new Set());
      for (const hash of entry.hashes) table.get(target).add(hash);
      continue;
    }
    if (!shaped && !item) throw new Error(unrecognized(section, line));
    if (match && indent === 4) {
      if (
        section === "snapshots" &&
        DEPENDENCY_BLOCKS.has(name) &&
        value !== null &&
        !emptyCollection
      )
        throw new Error(unrecognized(section, line));
      block = name;
      continue;
    }
    if (
      section === "snapshots" &&
      indent === 6 &&
      (block === "dependencies" || block === "optionalDependencies")
    ) {
      if (!scalar) throw new Error(unrecognized(section, line));
      reference(name, value, "snapshot-dependency", line);
      continue;
    }
  }
  closeDependency(last);
  return { packages, snapshots, patchedDependencies, references };
}

function lockedTargets(lock) {
  return new Set([...lock.packages.keys(), ...lock.snapshots.keys()]);
}

function readJson(relativePath) {
  return JSON.parse(readFileSync(join(repository, relativePath), "utf8"));
}

function patchedDependencies(relativePath) {
  return readJson(relativePath).pnpm?.patchedDependencies ?? {};
}

function sha256(relativePath) {
  return createHash("sha256")
    .update(readFileSync(join(repository, relativePath)))
    .digest("hex");
}

// 规则本身。输入都抽成数据：真实仓库与下面改过的锁文本走同一条路径。
// patchSha 与 patchExists 按相对仓库根的路径取补丁文件的摘要与是否存在。
function evaluate({ rootPatches, cliPatches, lock, patchSha, patchExists }) {
  const problems = [];
  const cliLocked = lockedTargets(lock);
  const registered = [...lock.patchedDependencies.keys()];
  if (registered.length === 0) problems.push(`${lockRelativePath} 没有 patchedDependencies 段`);
  const orphan = registered.filter((key) => !cliLocked.has(key));
  if (orphan.length > 0)
    problems.push(`${lockRelativePath} 登记了补丁，但解析不到对应的包：${orphan.join("、")}`);
  const mirrored = Object.keys(rootPatches)
    .filter((target) => cliLocked.has(target))
    .sort();
  if (mirrored.length === 0)
    problems.push("根 package.json 没有落在 CLI 锁里的补丁，这条规则已空转");
  if (Object.keys(cliPatches).length === 0)
    problems.push(`${cliWorkspace}/package.json 没有声明任何补丁`);
  for (const target of mirrored) {
    if (!(target in cliPatches)) {
      problems.push(
        `${target} 在 ${lockRelativePath} 里，但 ${cliWorkspace}/package.json 没有声明补丁；CLI 是独立 workspace，根的 patchedDependencies 对它不生效`,
      );
      continue;
    }
    if (basename(cliPatches[target]) !== basename(rootPatches[target])) {
      problems.push(`${target} 的 CLI 补丁文件名与根不一致`);
      continue;
    }
    const cliPatchPath = join(cliWorkspace, cliPatches[target]);
    if (!patchExists(cliPatchPath)) {
      problems.push(`缺少补丁文件 ${cliPatchPath}`);
      continue;
    }
    if (patchSha(cliPatchPath) !== patchSha(rootPatches[target]))
      problems.push(`${target} 的 CLI 补丁与根 patches/ 下的同名补丁内容不同`);
  }
  for (const [target, patchPath] of Object.entries(cliPatches)) {
    const filePath = join(cliWorkspace, patchPath);
    if (!patchExists(filePath)) problems.push(`缺少补丁文件 ${filePath}`);
    const registeredEntry = lock.patchedDependencies.get(target);
    if (!registeredEntry) {
      problems.push(
        `${target} 在 ${cliWorkspace}/package.json 声明了补丁，但 ${lockRelativePath} 的 patchedDependencies 段没有登记`,
      );
      continue;
    }
    if (registeredEntry.path !== patchPath)
      problems.push(`${target} 的锁内补丁路径（${registeredEntry.path}）与清单不一致`);
    const hash = registeredEntry.hash;
    // 登记的哈希是补丁文件内容的 sha256。路径对不上或文件不在时上面已经报了，这里不再重复。
    if (registeredEntry.path === patchPath && patchExists(filePath)) {
      const fileHash = patchSha(filePath);
      if (fileHash !== hash)
        problems.push(
          `${target} 锁内登记的哈希（${hash ? hash.slice(0, 12) : "缺"}）与补丁文件 ${filePath} 内容的 sha256（${fileHash.slice(0, 12)}）不一致`,
        );
    }
    const snapshotHashes = lock.snapshots.get(target) ?? new Set();
    const references = lock.references.filter((reference) => reference.target === target);
    const unpatched = references.filter((reference) => !reference.hashes.includes(hash));
    const snapshotTagged = snapshotHashes.size === 1 && snapshotHashes.has(hash);
    if (!snapshotTagged || references.length === 0 || unpatched.length > 0)
      problems.push(
        `${target} 登记了补丁 ${hash ? hash.slice(0, 12) : "（缺哈希）"}，但没有落到包上：锁里指向它的引用共 ${references.length} 处、其中不带这个哈希的 ${unpatched.length} 处（${[...new Set(unpatched.map((reference) => reference.via))].join("、") || "无"}）；snapshots 段的包键${
          snapshotHashes.size === 0
            ? "不存在"
            : [...snapshotHashes]
                .map((value) =>
                  value === hash ? "带登记哈希" : `带别的哈希 ${value.slice(0, 12)}`,
                )
                .join("、")
        }；补丁声明是空挂的`,
      );
  }
  return { problems, mirrored };
}

const rootPatches = patchedDependencies("package.json");
const cliPatches = patchedDependencies(`${cliWorkspace}/package.json`);
const cliLockText = readFileSync(join(repository, lockRelativePath), "utf8");
const realPatchSha = sha256;
const realPatchExists = (relativePath) => existsSync(join(repository, relativePath));

test("锁文件解析：三种引号、带引号的段名、整行与行尾注释、补丁与 peer 后缀、补丁登记、对包的引用", () => {
  const lock = readLockfile(
    [
      "lockfileVersion: '9.0'",
      "settings:",
      "  autoInstallPeers: true",
      "patchedDependencies:",
      "  '@scope/pkg@1.2.3':",
      "    hash: 5d0f",
      "    path: patches/@scope__pkg@1.2.3.patch",
      "  plain@4.0.3: # 行尾注释",
      "    hash: 7ab1",
      "    path: patches/plain@4.0.3.patch",
      "importers:",
      "  '.':",
      "    dependencies:",
      "      '@scope/pkg':",
      "        specifier: ^1.2.3",
      "        version: 1.2.3(patch_hash=5d0f)(peer@9.9.9(peer2@1.0.0)) # 行尾注释",
      "      other:",
      "        specifier: ^2.0.0",
      "        version: 2.0.0",
      "    optionalDependencies:",
      "      plain:",
      "        specifier: ^4.0.3",
      "        version: link:../plain",
      "  packages/empty: {}",
      "packages:",
      "  # 注释行是合法写法",
      "  '@scope/pkg@1.2.3':",
      "    resolution: {integrity: sha512-x}",
      "    engines: {node: '>=18'}",
      "    cpu: [x64]",
      "    hasBin: true",
      "    deprecated: it's deprecated [see v2",
      "    peerDependencies:",
      "      peer: ^9.0.0",
      "    peerDependenciesMeta:",
      "      pdfjs-dist:",
      "        optional: true",
      '  "plain@4.0.3":',
      "    engines: {node: '>=18'}",
      "  other@2.0.0: {}",
      '"snapshots":',
      "  '@scope/pkg@1.2.3(patch_hash=5d0f)(peer@9.9.9(peer2@1.0.0))': {}",
      '  "plain@4.0.3(patch_hash=7ab1)": {}',
      "  other@2.0.0:",
      "    optional: true",
      "    transitivePeerDependencies:",
      "      - peer",
      "    dependencies:",
      "      peer: 9.9.9",
      "      plain: 4.0.3(patch_hash=7ab1)",
      "    optionalDependencies:",
      "      '@scope/pkg': 1.2.3(patch_hash=5d0f)",
      "    peerDependencies:",
      "      plain: '>=4 <5'",
      "",
    ].join("\r\n"),
  );
  assert.deepEqual([...lockedTargets(lock)].sort(), [
    "@scope/pkg@1.2.3",
    "other@2.0.0",
    "plain@4.0.3",
  ]);
  assert.deepEqual(
    lock.patchedDependencies,
    new Map([
      ["@scope/pkg@1.2.3", { hash: "5d0f", path: "patches/@scope__pkg@1.2.3.patch" }],
      ["plain@4.0.3", { hash: "7ab1", path: "patches/plain@4.0.3.patch" }],
    ]),
  );
  // snapshots 段的键带着补丁哈希；packages 段的键不带。
  assert.deepEqual(lock.snapshots.get("@scope/pkg@1.2.3"), new Set(["5d0f"]));
  assert.deepEqual(lock.packages.get("@scope/pkg@1.2.3"), new Set());
  // 对包的引用：importer 的 version 与 snapshots 的依赖值各按出现顺序；peerDependencies 里是版本范围，不算引用。
  assert.deepEqual(lock.references, [
    { name: "@scope/pkg", target: "@scope/pkg@1.2.3", hashes: ["5d0f"], via: "importer" },
    { name: "other", target: "other@2.0.0", hashes: [], via: "importer" },
    { name: "plain", target: "plain@link:../plain", hashes: [], via: "importer" },
    { name: "peer", target: "peer@9.9.9", hashes: [], via: "snapshot-dependency" },
    { name: "plain", target: "plain@4.0.3", hashes: ["7ab1"], via: "snapshot-dependency" },
    {
      name: "@scope/pkg",
      target: "@scope/pkg@1.2.3",
      hashes: ["5d0f"],
      via: "snapshot-dependency",
    },
  ]);
});

test("锁文件解析：不认识的写法明确失败，不当通过；合法写法不误报", () => {
  const base = ["packages:", "  'a@1.0.0':", "    resolution: {integrity: sha512-x}"];
  const prefix = /无法识别 apps\/drora-cli\/pnpm-lock[.]yaml/u;
  const registry = [
    "patchedDependencies:",
    "  'a@1.0.0':",
    "    hash: 5d0f",
    "    path: patches/a.patch",
  ];
  const importer = ["importers:", "  '.':", "    dependencies:", "      a:"];
  for (const [label, lines, pattern] of [
    ["复合键", [...base, "  ? b@2.0.0", "  : {}"], prefix],
    ["不带引号又含冒号的键", [...base, "  c@3.0.0:extra: {}"], prefix],
    ["顶层的裸内容", [...base, "stray"], prefix],
    ["段内三格缩进", [...base, "   d@4.0.0: {}"], prefix],
    ["后缀的括号没有闭合", [...base, "  e@5.0.0(patch_hash=abc: {}"], prefix],
    ["包条目的键后面带了内容", [...base, "  c@3.0.0: {resolution: {integrity: sha512-x}}"], prefix],
    ["流式集合没有在行内闭合", [...base, "    engines: {node: '>=18',"], prefix],
    [
      "依赖块写成了一行的流式集合",
      ["snapshots:", "  'a@1.0.0':", "    dependencies: {b: 2.0.0}"],
      prefix,
    ],
    ["依赖块里的列表项", ["snapshots:", "  'a@1.0.0':", "    dependencies:", "      - b"], prefix],
    [
      "依赖值是流式集合",
      ["snapshots:", "  'a@1.0.0':", "    dependencies:", "      b: {version: 2.0.0}"],
      prefix,
    ],
    [
      "依赖值的括号没有成组",
      ["snapshots:", "  'a@1.0.0':", "    dependencies:", "      b: 2.0.0(patch_hash=abc) x"],
      prefix,
    ],
    ["登记条目里的未知字段", [...registry, "    enabled: false"], /只认 hash 与 path 两个字段/u],
    [
      "登记条目里缩进更深的未知字段",
      [...registry, "      enabled: false"],
      /只认 hash 与 path 两个字段/u,
    ],
    [
      "登记条目的键后面带了内容",
      ["patchedDependencies:", "  'a@1.0.0': {}", "    hash: 5d0f", "    path: patches/a.patch"],
      /只认 hash 与 path 两个字段/u,
    ],
    [
      "登记条目里 hash 的值是流式集合",
      ["patchedDependencies:", "  'a@1.0.0':", "    hash: {x: 1}", "    path: patches/a.patch"],
      /只认 hash 与 path 两个字段/u,
    ],
    ["importer 的依赖条目没有 version", [...importer, "        specifier: ^1.0.0"], prefix],
    [
      "importer 的依赖块写成了一行的流式集合",
      ["importers:", "  '.':", "    dependencies: {a: 1.0.0}"],
      prefix,
    ],
    [
      "importer 依赖条目里 specifier、version 以外的字段",
      [...importer, "        version: 1.0.0", "        resolved: true"],
      prefix,
    ],
    [
      "importer 的依赖值带括号却没有成组",
      [...importer, "        specifier: ^1.0.0", "        version: 1.0.0(patch_hash=abc) x"],
      prefix,
    ],
    [
      "importer 依赖条目下面的缩进更深",
      [...importer, "        version: 1.0.0", "          nested: true"],
      prefix,
    ],
  ]) {
    assert.throws(() => readLockfile(lines.join("\n")), pattern, label);
  }
  // 合法写法：任意缩进的整行注释、行尾注释、带引号的段名与键、不读的段里的任何缩进，都不报错。
  assert.doesNotThrow(() =>
    readLockfile(
      [
        "settings:",
        "   odd: 1",
        "importers:",
        "  # 段内注释",
        "  '.':",
        "    dependencies:",
        "      # 依赖块里的注释",
        "      a:",
        "        specifier: ^1.0.0 # 行尾注释",
        "        version: 1.0.0",
        "'packages':",
        "  # 段内注释",
        ...base.slice(1),
        "    # 键下面的注释",
      ].join("\n"),
    ),
  );
  assert.deepEqual(
    readLockfile(
      [
        "importers:",
        "  '.':",
        "    dependencies:",
        "      a:",
        "        version: 1.0.0(patch_hash=5d0f) # 行尾注释",
      ].join("\n"),
    ).references,
    [{ name: "a", target: "a@1.0.0", hashes: ["5d0f"], via: "importer" }],
  );
  assert.deepEqual(
    readLockfile([...registry.slice(0, 1), "  # 注释", ...registry.slice(1)].join("\n"))
      .patchedDependencies,
    new Map([["a@1.0.0", { hash: "5d0f", path: "patches/a.patch" }]]),
  );
});

test("真实仓库：根补丁的镜像与 CLI 补丁的登记都成立，登记都落到了包上", () => {
  const lock = readLockfile(cliLockText);
  const { problems, mirrored } = evaluate({
    rootPatches,
    cliPatches,
    lock,
    patchSha: realPatchSha,
    patchExists: realPatchExists,
  });
  assert.deepEqual(problems, []);
  assert.ok(mirrored.length > 0);
  // 规则确实盯着本次修的三个包；它们在锁里的每一处引用都带着登记哈希。
  for (const target of [
    "@aiden0z/pptx-renderer@1.2.4",
    "@extend-ai/react-xlsx@0.16.0",
    "chokidar@4.0.3",
  ]) {
    assert.ok(mirrored.includes(target), `${target} 应当在镜像范围内`);
    const references = lock.references.filter((reference) => reference.target === target);
    assert.ok(references.length > 0, `${target} 在锁里没有引用`);
    assert.ok(
      references.every((reference) =>
        reference.hashes.includes(lock.patchedDependencies.get(target).hash),
      ),
      `${target} 有不带登记哈希的引用`,
    );
  }
});

// 下面用真实锁文本的改写版做变异检查：每一条对应一种「看起来声明了补丁、其实没打上」或「读漏了」的状态。
const TARGET = "chokidar@4.0.3";
const chokidarHash = readLockfile(cliLockText).patchedDependencies.get(TARGET)?.hash;
const tagged = `patch_hash=${chokidarHash}`;
// snapshots 的段名行。三种写法（不带引号、单引号、双引号）都认，换行原样保留。
const snapshotsHeading = /^(?:snapshots|'snapshots'|"snapshots"):[ \t]*(\r?\n)/mu;

// 逐行改写，回调拿到该行所在的段、（两格缩进键的）目标与缩进。
function mapLines(text, edit) {
  let section = "";
  let target = "";
  return text
    .split("\n")
    .map((raw) => {
      const line = raw.replace(/\r$/, "");
      const heading = SECTION_HEADING.exec(line);
      if (heading) {
        section = nameOf(heading);
        target = "";
      } else {
        // 改写过的行可能已经不是合法的键（例如换成复合键），这时沿用上一个目标。
        const entry = /^ {2}(?:'([^'\n]*)'|([^\s'"][^:\n]*?)):(?:\s.*)?$/.exec(line);
        if (entry) {
          const key = entry[1] ?? entry[2];
          target = key.slice(0, key.indexOf("(") < 0 ? key.length : key.indexOf("("));
        }
      }
      return edit(raw, { section, target, indent: line.length - line.trimStart().length });
    })
    .join("\n");
}

// 改写必须真的改到了行。没改到时，后面的断言只是在重复真实仓库的结果。
function rewrite(text, edit) {
  const next = mapLines(text, edit);
  assert.notEqual(next, text, "改写没有改变任何一行");
  return next;
}

const stripHash = (line) => line.replace(`(${tagged})`, "");

function runMutation({
  lockText,
  manifest = cliPatches,
  patchSha = realPatchSha,
  patchExists = realPatchExists,
}) {
  assert.ok(
    lockText !== cliLockText ||
      manifest !== cliPatches ||
      patchSha !== realPatchSha ||
      patchExists !== realPatchExists,
    "变异没有施加到任何输入上",
  );
  return evaluate({
    rootPatches,
    cliPatches: manifest,
    lock: readLockfile(lockText),
    patchSha,
    patchExists,
  }).problems;
}

function assertChokidarDangling(problems) {
  assert.ok(
    problems.some(
      (problem) => problem.startsWith(`${TARGET} 登记了补丁`) && problem.includes("空挂"),
    ),
    `应当报出 chokidar 的补丁声明是空挂的，实际：${JSON.stringify(problems)}`,
  );
  // 其余四个包不受影响。
  assert.deepEqual(
    problems.filter((problem) => !problem.startsWith(TARGET)),
    [],
  );
}

test("变异：清单、登记、importer 的引用都保留，只抹掉 snapshots 包键上的 patch_hash", () => {
  assertChokidarDangling(
    runMutation({
      lockText: rewrite(cliLockText, (line, { section }) =>
        section === "snapshots" ? stripHash(line) : line,
      ),
    }),
  );
});

test("变异：清单、登记、带哈希的 snapshots 包键都保留，只把 importer 的引用改成不带哈希的同一版本", () => {
  // 包键还在、却没有任何可达的引用带着它。独立复核用这种写法打通了按哈希出现次数计数的旧版规则。
  const importerUnpatched = rewrite(cliLockText, (line, { section }) =>
    section === "importers" ? stripHash(line) : line,
  );
  assert.ok(importerUnpatched.includes(tagged), "带哈希的 snapshots 包键应当还在");
  assert.ok(readLockfile(importerUnpatched).snapshots.get(TARGET)?.has(chokidarHash));
  assertChokidarDangling(runMutation({ lockText: importerUnpatched }));
});

test("变异：别的包的依赖值里对它的引用不带哈希（真实锁里 chokidar 只被 importer 直接依赖，这里补一个依赖它的包）", () => {
  // 在 snapshots 段开头补一个依赖 chokidar 的包：带着哈希时全过，抹掉哈希后报出。
  const withDependent = (dependencyLine) =>
    cliLockText.replace(
      snapshotsHeading,
      `$&  'zz-dependent@1.0.0':$1    dependencies:$1      ${dependencyLine}$1`,
    );
  assert.notEqual(withDependent("chokidar: 4.0.3"), cliLockText);
  assert.deepEqual(runMutation({ lockText: withDependent(`chokidar: 4.0.3(${tagged})`) }), []);
  assertChokidarDangling(runMutation({ lockText: withDependent("chokidar: 4.0.3") }));
});

test("变异：登记段之外的全部 patch_hash 都抹掉", () => {
  assertChokidarDangling(
    runMutation({
      lockText: rewrite(cliLockText, (line, { section }) =>
        section === "patchedDependencies" ? line : stripHash(line),
      ),
    }),
  );
});

test("变异：哈希只留在注释里（importer 的引用不带哈希，snapshots 的包键带哈希，另加一行含哈希的注释）", () => {
  const hashInComment = rewrite(cliLockText, (line, { section }) => {
    if (section !== "importers") return line;
    const stripped = stripHash(line);
    return stripped === line ? line : `${stripped}\n        # 曾是 ${tagged}`;
  });
  assert.ok(hashInComment.includes(`# 曾是 ${tagged}`));
  assertChokidarDangling(runMutation({ lockText: hashInComment }));
});

test("变异：登记的哈希改成别的值（与包键、引用和补丁文件都对不上）", () => {
  const rehashed = rewrite(cliLockText, (line, { section, target }) =>
    section === "patchedDependencies" && target === TARGET && /^ {4}hash: /u.test(line)
      ? line.replace(/(^ {4}hash: )[0-9a-f]/u, "$10")
      : line,
  );
  assertChokidarDangling(runMutation({ lockText: rehashed }));
});

test("变异：删掉 CLI 的声明与锁里的登记，未打补丁的包键改写成双引号形式", () => {
  const unregistered = rewrite(
    rewrite(cliLockText, (line, { section }) =>
      section === "patchedDependencies" ? line : stripHash(line),
    ),
    (line, { section, target }) => {
      if (section === "patchedDependencies") return target === TARGET ? "" : line;
      if (
        (section === "packages" || section === "snapshots") &&
        target === TARGET &&
        /^ {2}chokidar@4[.]0[.]3:/u.test(line)
      )
        return line.replace("  chokidar@4.0.3:", '  "chokidar@4.0.3":');
      return line;
    },
  );
  const parsed = readLockfile(unregistered);
  assert.equal(parsed.patchedDependencies.has(TARGET), false, "变异应当已经删掉 chokidar 的登记");
  assert.ok(parsed.snapshots.get(TARGET), "双引号写法的包键也应当被解析到");
  const withoutChokidar = { ...cliPatches };
  delete withoutChokidar[TARGET];
  assert.deepEqual(runMutation({ lockText: unregistered, manifest: withoutChokidar }), [
    `${TARGET} 在 ${lockRelativePath} 里，但 ${cliWorkspace}/package.json 没有声明补丁；CLI 是独立 workspace，根的 patchedDependencies 对它不生效`,
  ]);
});

test("变异：包键换成解析器不认识的写法、登记条目里多出一个字段时明确失败", () => {
  const complexKey = rewrite(cliLockText, (line, { section, target }) =>
    section === "snapshots" && target === TARGET && line.includes(tagged) ? `  ? ${TARGET}` : line,
  );
  assert.throws(
    () => runMutation({ lockText: complexKey }),
    /无法识别 apps\/drora-cli\/pnpm-lock[.]yaml/u,
  );

  const extraField = rewrite(cliLockText, (line, { section, target }) =>
    section === "patchedDependencies" && target === TARGET && /^ {4}path: /u.test(line)
      ? `${line}\n    enabled: false`
      : line,
  );
  assert.throws(() => runMutation({ lockText: extraField }), /只认 hash 与 path 两个字段/u);
});

test("合法写法不误报：整行注释、行尾注释与带引号的段名加上以后，规则检查仍然全过，变异照样报出", () => {
  const decorated = rewrite(cliLockText, (line, { section, target, indent }) => {
    const heading = SECTION_HEADING.exec(line);
    if (heading && ["snapshots", "importers"].includes(nameOf(heading)) && !/^['"]/u.test(line))
      return `"${nameOf(heading)}":`;
    if (section === "packages" && indent === 2 && target) return `  # 下面是 ${target}\n${line}`;
    if (section === "importers" && indent === 8 && /^ {8}version: /u.test(line))
      return `${line} # 行尾注释`;
    return line;
  });
  assert.deepEqual(runMutation({ lockText: decorated }), []);
  // 段名带引号不再让变异落空：装饰过的锁上，抹掉包键的哈希、补一个不带哈希的依赖都报出来。
  assertChokidarDangling(
    runMutation({
      lockText: rewrite(decorated, (line, { section }) =>
        section === "snapshots" ? stripHash(line) : line,
      ),
    }),
  );
  assertChokidarDangling(
    runMutation({
      lockText: decorated.replace(
        snapshotsHeading,
        `$&  'zz-dependent@1.0.0':$1    dependencies:$1      chokidar: 4.0.3$1`,
      ),
    }),
  );
});

test("变异：清单里的补丁路径与锁内登记不一致、补丁文件名与根不同、补丁内容与根不同", () => {
  const cliPatch = join(cliWorkspace, cliPatches[TARGET]);
  const moved = runMutation({
    lockText: cliLockText,
    manifest: { ...cliPatches, [TARGET]: `patches/elsewhere/${basename(cliPatches[TARGET])}` },
  });
  assert.ok(
    moved.includes(`${TARGET} 的锁内补丁路径（${cliPatches[TARGET]}）与清单不一致`),
    JSON.stringify(moved),
  );
  assert.ok(
    moved.includes(
      `缺少补丁文件 ${cliWorkspace}/patches/elsewhere/${basename(cliPatches[TARGET])}`,
    ),
    JSON.stringify(moved),
  );

  const renamed = runMutation({
    lockText: cliLockText,
    manifest: { ...cliPatches, [TARGET]: `patches/renamed-${basename(cliPatches[TARGET])}` },
    patchExists: (relativePath) =>
      relativePath === join(cliWorkspace, `patches/renamed-${basename(cliPatches[TARGET])}`) ||
      realPatchExists(relativePath),
  });
  assert.ok(renamed.includes(`${TARGET} 的 CLI 补丁文件名与根不一致`), JSON.stringify(renamed));

  // CLI 那份补丁文件的内容变了（这里改的是摘要）：与根的同名补丁内容不同，登记的哈希也对不上文件。
  const altered = runMutation({
    lockText: cliLockText,
    patchSha: (relativePath) =>
      relativePath === cliPatch ? "0".repeat(64) : realPatchSha(relativePath),
  });
  assert.deepEqual(altered, [
    `${TARGET} 的 CLI 补丁与根 patches/ 下的同名补丁内容不同`,
    `${TARGET} 锁内登记的哈希（${chokidarHash.slice(0, 12)}）与补丁文件 ${cliPatch} 内容的 sha256（000000000000）不一致`,
  ]);
});

test("变异：登记哈希、包键、引用一致地换成另一个值而补丁文件不动；只有根那份补丁的内容不同", () => {
  const cliPatch = join(cliWorkspace, cliPatches[TARGET]);
  const mismatch = (hash, fileHash) =>
    `${TARGET} 锁内登记的哈希（${hash.slice(0, 12)}）与补丁文件 ${cliPatch} 内容的 sha256（${fileHash.slice(0, 12)}）不一致`;
  // 三处仍然互相一致，按引用核对的规则看不出来；登记的哈希不是补丁文件内容的摘要，pnpm 自己也不会认。
  const fakeHash = `${chokidarHash[0] === "0" ? "1" : "0"}${chokidarHash.slice(1)}`;
  assert.deepEqual(
    runMutation({
      lockText: rewrite(cliLockText, (line) => line.split(chokidarHash).join(fakeHash)),
    }),
    [mismatch(fakeHash, chokidarHash)],
  );
  // 只有根那份的内容不同：CLI 的清单、锁、补丁文件三者仍然一致，只报内容不同。
  assert.deepEqual(
    runMutation({
      lockText: cliLockText,
      patchSha: (relativePath) =>
        relativePath === rootPatches[TARGET] ? "0".repeat(64) : realPatchSha(relativePath),
    }),
    [`${TARGET} 的 CLI 补丁与根 patches/ 下的同名补丁内容不同`],
  );
});
