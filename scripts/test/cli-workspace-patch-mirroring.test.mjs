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
//   2. CLI 声明的每条补丁必须登记在 CLI 锁的 patchedDependencies 段、路径一致、文件存在。
//   3. 登记必须落到包上，按真实的依赖路径核对，不按哈希出现的次数计。pnpm 锁（lockfileVersion 9.0）里
//      packages 段的包键不带补丁哈希；打过补丁的包以 snapshots 段里「包名@版本(patch_hash=登记哈希)(peer…)」
//      的键出现；importer 的 version、snapshots 里别的包的依赖值再按这个键引用它。所以：锁里指向目标包的
//      每一处引用（importer 的 version、snapshots 的 dependencies／optionalDependencies 里的值）都必须带着
//      登记哈希且至少有一处；snapshots 段必须有带这个哈希的包键，且不能同时有同一版本不带哈希的包键。
//      只留登记与清单、把引用里的 patch_hash 抹掉，或者把哈希放在注释里、放在没人引用的包键上，都是
//      「声明了但没打上」，不算通过。
// 锁文件只按缩进读。受管辖的三个段（packages、snapshots、patchedDependencies）里出现解析器不认识的键写法
// （复合键、带冒号的裸键、奇数缩进、括号不配平、顶层裸内容），或登记条目里出现 hash、path 以外的字段时，
// 直接失败，不当作通过：读漏的键或字段会让规则空转。注释行、带单双引号的段名是合法写法，照常接受。

const repository = resolve(import.meta.dirname, "../..");
const cliWorkspace = "apps/drora-cli";
const lockRelativePath = `${cliWorkspace}/pnpm-lock.yaml`;
const TRACKED_SECTIONS = new Set(["packages", "snapshots", "patchedDependencies"]);
const DEPENDENCY_BLOCKS = new Set(["dependencies", "devDependencies", "optionalDependencies"]);
// 段名与键都可能是单引号、双引号或不带引号；括号里是三个候选，按同一个顺序取。
const QUOTED_OR_BARE = "(?:'([^'\\n]*)'|\"([^\"\\n]*)\"|([^'\"\\s:][^:\\n]*))";
const unquote = (text) => text.replace(/^['"]|['"]$/gu, "");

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

// packages、snapshots 的两格缩进键是「包名@版本」或带补丁与 peer 后缀的同一个键；patchedDependencies 段的
// 两格缩进键是补丁目标，四格缩进的 hash、path 是补丁哈希与补丁文件相对该 workspace 根的路径。
// importers 里 8 格缩进的 version、snapshots 里 6 格缩进的依赖值是对包的引用，逐条记下来。
function readLockfile(text) {
  const packages = new Map(); // 包名@版本 → 键上出现的补丁哈希集合（packages 段的键不带哈希，集合为空）
  const snapshots = new Map();
  const patchedDependencies = new Map();
  const references = []; // { name, target, hashes, via }：importer 的 version 与 snapshots 的依赖值
  let section = "";
  let target = "";
  let block = ""; // 四格缩进的块名（dependencies、devDependencies…）
  let dependencyName = ""; // importers 里当前 6 格缩进的依赖名
  for (const rawLine of text.split("\n")) {
    const line = rawLine.replace(/\r$/, "");
    if (line.trim() === "" || line.trimStart().startsWith("#")) continue;
    const heading =
      /^(?:'([A-Za-z][A-Za-z0-9]*)'|"([A-Za-z][A-Za-z0-9]*)"|([A-Za-z][A-Za-z0-9]*)):(?:\s.*)?$/.exec(
        line,
      );
    if (heading) {
      section = heading[1] ?? heading[2] ?? heading[3];
      target = "";
      block = "";
      dependencyName = "";
      continue;
    }
    const indent = line.length - line.trimStart().length;
    const tracked = TRACKED_SECTIONS.has(section);
    if (indent === 0) {
      if (tracked) throw new Error(unrecognized(section, line));
      continue;
    }
    // 缩进步长是 2。受管辖的段里奇数缩进不是这份锁的写法。
    if (tracked && indent % 2 !== 0) throw new Error(unrecognized(section, line));
    if (indent === 2 && tracked) {
      const match = new RegExp(`^ {2}${QUOTED_OR_BARE}\\s*:(?:\\s.*)?$`).exec(line);
      const entry = match ? parseVersioned(match[1] ?? match[2] ?? match[3]) : null;
      if (!entry) throw new Error(unrecognized(section, line));
      target = entry.target;
      if (section === "patchedDependencies") {
        patchedDependencies.set(target, {});
        continue;
      }
      const table = section === "packages" ? packages : snapshots;
      if (!table.has(target)) table.set(target, new Set());
      for (const hash of entry.hashes) table.get(target).add(hash);
      continue;
    }
    if (indent === 4) {
      if (section === "patchedDependencies") {
        const field = /^ {4}(hash|path): (.+)$/.exec(line);
        if (field && target) {
          patchedDependencies.get(target)[field[1]] = unquote(field[2].trim());
          continue;
        }
        throw new Error(
          `无法识别 ${lockRelativePath} 的 patchedDependencies 段里 ${target || "（未知目标）"} 条目的这一行：${line.trim().slice(0, 90)}。登记条目只认 hash 与 path 两个字段，多出来的字段可能改变补丁是否生效，不能当作通过`,
        );
      }
      const key = new RegExp(`^ {4}${QUOTED_OR_BARE}:(?:\\s.*)?$`).exec(line);
      block = key ? unquote(key[1] ?? key[2] ?? key[3]) : "";
      dependencyName = "";
      continue;
    }
    if (section === "importers" && indent === 6) {
      const key = new RegExp(`^ {6}${QUOTED_OR_BARE}:(?:\\s.*)?$`).exec(line);
      dependencyName = key ? unquote(key[1] ?? key[2] ?? key[3]) : "";
      continue;
    }
    const inlineValue = (spaces) => {
      const match = new RegExp(`^ {${spaces}}${QUOTED_OR_BARE}:\\s+(\\S.*)$`).exec(line);
      return match ? { name: unquote(match[1] ?? match[2] ?? match[3]), value: match[4] } : null;
    };
    const record = (entry, via) => {
      const parsed = parseVersioned(unquote(entry.value.trim()));
      // 解析不了形状的值（link:… 之类以外的怪写法）不当作引用；它指向哪个包说不清，由别的规则兜。
      if (parsed)
        references.push({
          name: entry.name,
          target: `${entry.name}@${parsed.target}`,
          hashes: parsed.hashes,
          via,
        });
    };
    if (section === "importers" && indent === 8) {
      const version = /^ {8}version: (.+)$/.exec(line);
      if (version && DEPENDENCY_BLOCKS.has(block) && dependencyName)
        record({ name: dependencyName, value: version[1] }, "importer");
      continue;
    }
    if (section === "snapshots" && indent === 6) {
      const entry = inlineValue(6);
      // 只认解析后的依赖块；peerDependencies 里是版本范围，不指向确切的包。
      if (entry && (block === "dependencies" || block === "optionalDependencies"))
        record(entry, "snapshot-dependency");
    }
  }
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
    if (!patchExists(join(cliWorkspace, patchPath)))
      problems.push(`缺少补丁文件 ${cliWorkspace}/${patchPath}`);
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

test("锁文件解析：三种引号、带引号的段名、段内注释、补丁与 peer 后缀、补丁登记、对包的引用", () => {
  const lock = readLockfile(
    [
      "lockfileVersion: '9.0'",
      "settings:",
      "  autoInstallPeers: true",
      "patchedDependencies:",
      "  '@scope/pkg@1.2.3':",
      "    hash: 5d0f",
      "    path: patches/@scope__pkg@1.2.3.patch",
      "  plain@4.0.3:",
      "    hash: 7ab1",
      "    path: patches/plain@4.0.3.patch",
      "importers:",
      "  '.':",
      "    dependencies:",
      "      '@scope/pkg':",
      "        specifier: ^1.2.3",
      "        version: 1.2.3(patch_hash=5d0f)(peer@9.9.9(peer2@1.0.0))",
      "      other:",
      "        specifier: ^2.0.0",
      "        version: 2.0.0",
      "packages:",
      "  # 注释行是合法写法",
      "  '@scope/pkg@1.2.3':",
      "    resolution: {integrity: sha512-x}",
      '  "plain@4.0.3":',
      "    engines: {node: '>=18'}",
      "  other@2.0.0: {}",
      '"snapshots":',
      "  '@scope/pkg@1.2.3(patch_hash=5d0f)(peer@9.9.9(peer2@1.0.0))':",
      "    dependencies:",
      "      peer: 9.9.9",
      '  "plain@4.0.3(patch_hash=7ab1)": {}',
      "  other@2.0.0:",
      "    dependencies:",
      "      plain: 4.0.3(patch_hash=7ab1)",
      "    optionalDependencies:",
      "      '@scope/pkg': 1.2.3(patch_hash=5d0f)",
      "    peerDependencies:",
      "      plain: ^4.0.3",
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
  for (const [label, lines, pattern] of [
    ["复合键", [...base, "  ? b@2.0.0", "  : {}"], prefix],
    ["不带引号又含冒号的键", [...base, "  c@3.0.0:extra: {}"], prefix],
    ["顶层的裸内容", [...base, "stray"], prefix],
    ["段内三格缩进", [...base, "   d@4.0.0: {}"], prefix],
    ["后缀的括号没有闭合", [...base, "  e@5.0.0(patch_hash=abc: {}"], prefix],
    [
      "登记条目里的未知字段",
      [
        "patchedDependencies:",
        "  'a@1.0.0':",
        "    hash: 5d0f",
        "    path: patches/a.patch",
        "    enabled: false",
      ],
      /只认 hash 与 path 两个字段/u,
    ],
  ]) {
    assert.throws(() => readLockfile(lines.join("\n")), pattern, label);
  }
  // 合法写法：任意缩进的注释、带引号的段名、不受管辖的段里的缩进，都不报错。
  assert.doesNotThrow(() =>
    readLockfile(
      [
        "importers:",
        "   odd: 1",
        "  '.':",
        "    dependencies:",
        "      # 依赖块里的注释",
        "      a:",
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
        "patchedDependencies:",
        "  # 注释",
        "  'a@1.0.0':",
        "    hash: 5d0f",
        "    path: patches/a.patch",
      ].join("\n"),
    ).patchedDependencies,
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

// 逐行改写，回调拿到该行所在的段、（两格缩进键的）目标与缩进。
function mapLines(text, edit) {
  let section = "";
  let target = "";
  return text
    .split("\n")
    .map((raw) => {
      const line = raw.replace(/\r$/, "");
      if (/^[A-Za-z][A-Za-z0-9]*:/.test(line)) {
        section = line.slice(0, line.indexOf(":"));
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

const stripHash = (line) => line.replace(`(${tagged})`, "");

function runMutation({ lockText, manifest = cliPatches, patchSha = realPatchSha }) {
  return evaluate({
    rootPatches,
    cliPatches: manifest,
    lock: readLockfile(lockText),
    patchSha,
    patchExists: realPatchExists,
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
      lockText: mapLines(cliLockText, (line, { section }) =>
        section === "snapshots" ? stripHash(line) : line,
      ),
    }),
  );
});

test("变异：清单、登记、带哈希的 snapshots 包键都保留，只把 importer 的引用改成不带哈希的同一版本", () => {
  // 包键还在、却没有任何可达的引用带着它。独立复核用这种写法打通了按哈希出现次数计数的旧版规则。
  const importerUnpatched = mapLines(cliLockText, (line, { section }) =>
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
      /^snapshots:\n/mu,
      `snapshots:\n  'zz-dependent@1.0.0':\n    dependencies:\n      ${dependencyLine}\n`,
    );
  assert.notEqual(withDependent("chokidar: 4.0.3"), cliLockText);
  assert.deepEqual(runMutation({ lockText: withDependent(`chokidar: 4.0.3(${tagged})`) }), []);
  assertChokidarDangling(runMutation({ lockText: withDependent("chokidar: 4.0.3") }));
});

test("变异：登记段之外的全部 patch_hash 都抹掉", () => {
  assertChokidarDangling(
    runMutation({
      lockText: mapLines(cliLockText, (line, { section }) =>
        section === "patchedDependencies" ? line : stripHash(line),
      ),
    }),
  );
});

test("变异：哈希只留在注释里（importer 的引用不带哈希，snapshots 的包键带哈希，另加一行含哈希的注释）", () => {
  const hashInComment = mapLines(cliLockText, (line, { section }) => {
    if (section !== "importers") return line;
    const stripped = stripHash(line);
    return stripped === line ? line : `${stripped}\n        # 曾是 ${tagged}`;
  });
  assert.ok(hashInComment.includes(`# 曾是 ${tagged}`));
  assertChokidarDangling(runMutation({ lockText: hashInComment }));
});

test("变异：登记的哈希改成别的值（与包键和引用上的不一致）", () => {
  const rehashed = mapLines(cliLockText, (line, { section, target }) =>
    section === "patchedDependencies" && target === TARGET && /^ {4}hash: /u.test(line)
      ? line.replace(/(^ {4}hash: )[0-9a-f]/u, "$10")
      : line,
  );
  assert.notEqual(rehashed, cliLockText);
  assertChokidarDangling(runMutation({ lockText: rehashed }));
});

test("变异：删掉 CLI 的声明与锁里的登记，未打补丁的包键改写成双引号形式", () => {
  const unregistered = mapLines(
    mapLines(cliLockText, (line, { section }) =>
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
  const complexKey = mapLines(cliLockText, (line, { section, target }) =>
    section === "snapshots" && target === TARGET && line.includes(tagged) ? `  ? ${TARGET}` : line,
  );
  assert.notEqual(complexKey, cliLockText);
  assert.throws(
    () => runMutation({ lockText: complexKey }),
    /无法识别 apps\/drora-cli\/pnpm-lock[.]yaml/u,
  );

  const extraField = mapLines(cliLockText, (line, { section, target }) =>
    section === "patchedDependencies" && target === TARGET && /^ {4}path: /u.test(line)
      ? `${line}\n    enabled: false`
      : line,
  );
  assert.throws(() => runMutation({ lockText: extraField }), /只认 hash 与 path 两个字段/u);
});

test("合法写法不误报：段内注释与带引号的段名加上去以后，真实仓库的规则检查仍然全过", () => {
  const decorated = mapLines(cliLockText, (line, { section, target, indent }) => {
    if (/^snapshots:$/u.test(line)) return '"snapshots":';
    if (section === "packages" && indent === 2 && target) return `  # 下面是 ${target}\n${line}`;
    return line;
  });
  assert.notEqual(decorated, cliLockText);
  assert.deepEqual(runMutation({ lockText: decorated }), []);
});

test("变异：清单里的补丁路径与锁内登记不一致、补丁内容与根不同", () => {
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

  const altered = runMutation({
    lockText: cliLockText,
    patchSha: (relativePath) =>
      relativePath === join(cliWorkspace, cliPatches[TARGET])
        ? "0".repeat(64)
        : realPatchSha(relativePath),
  });
  assert.deepEqual(altered, [`${TARGET} 的 CLI 补丁与根 patches/ 下的同名补丁内容不同`]);
});
