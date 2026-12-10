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
//   3. 登记必须落到包上：pnpm 锁（lockfileVersion 9.0）里 packages 段的包键不带补丁哈希，打过补丁的包
//      以 snapshots 段里「包名@版本(patch_hash=登记哈希)(peer…)」的键出现，importer 的 version 或别的包的
//      依赖再按这个键引用它。所以 snapshots 段必须有带登记哈希的键，登记段之外至少还有一处引用带着它。
//      只留登记与清单、把键和引用里的 patch_hash 抹掉，是「声明了但没打上」，不算通过。
// 锁文件只按缩进读受管辖的三个段。这三个段里出现本解析器不认识的写法（键的引号形式变了、复合键等）时
// 直接失败，不当作通过：读漏的键会让规则空转。

const repository = resolve(import.meta.dirname, "../..");
const cliWorkspace = "apps/drora-cli";
const lockRelativePath = `${cliWorkspace}/pnpm-lock.yaml`;
const TRACKED_SECTIONS = new Set(["packages", "snapshots", "patchedDependencies"]);
const HASH_USE = /\(patch_hash=([0-9a-f]+)\)/gu;

// 两格缩进的键：引号可单可双也可以不带。目标是第一个左括号之前的部分，其余必须是首尾相接的括号组，
// 组内可以嵌套（peer 后缀形如 (react-dom@19.2.7(react@19.2.7))）。返回目标与键上带的补丁哈希；形状不对返回 null。
function parseEntry(line) {
  const match = /^ {2}(?:'([^'\n]*)'|"([^"\n]*)"|([^'"\s:][^:\n]*))\s*:(?:\s.*)?$/.exec(line);
  if (!match) return null;
  const key = match[1] ?? match[2] ?? match[3];
  const open = key.indexOf("(");
  if (open < 0) return { target: key, hashes: [], malformed: key.length === 0 };
  const rest = key.slice(open);
  let depth = 0;
  for (const char of rest) {
    if (char === "(") depth += 1;
    else if (char === ")") depth -= 1;
    else if (depth === 0) return { target: "", hashes: [], malformed: true };
    if (depth < 0) return { target: "", hashes: [], malformed: true };
  }
  if (depth !== 0) return { target: "", hashes: [], malformed: true };
  return {
    target: key.slice(0, open),
    hashes: [...rest.matchAll(/\(patch_hash=([0-9a-f]+)\)/gu)].map((use) => use[1]),
    malformed: false,
  };
}

function unrecognized(section, line) {
  return `无法识别 ${lockRelativePath} 的 ${section} 段里的这一行：${line.trim().slice(0, 90)}。锁文件的写法变了，这个测试的解析器要跟着改，不能当作通过`;
}

// packages、snapshots 的两格缩进键是「包名@版本」或带补丁与 peer 后缀的同一个键；patchedDependencies 段的
// 两格缩进键是补丁目标，四格缩进的 hash、path 是补丁哈希与补丁文件相对该 workspace 根的路径。
// 其余段落不参与，只在里面数「登记段之外带补丁哈希的非键行」。
function readLockfile(text) {
  const packages = new Map(); // 包名@版本 → 键上出现的补丁哈希集合（packages 段的键不带哈希，集合为空）
  const snapshots = new Map();
  const patchedDependencies = new Map();
  const patchHashReferences = new Map(); // 补丁哈希 → 登记段之外带 (patch_hash=哈希) 的非键行数
  let section = "";
  let target = "";
  for (const rawLine of text.split("\n")) {
    const line = rawLine.replace(/\r$/, "");
    const heading = /^([A-Za-z][A-Za-z0-9]*):(?:\s.*)?$/.exec(line);
    if (heading) {
      section = heading[1];
      target = "";
      continue;
    }
    const indent = line.length - line.trimStart().length;
    const tracked = TRACKED_SECTIONS.has(section);
    if (indent === 0) {
      if (tracked && line.trim() !== "" && !line.startsWith("#"))
        throw new Error(unrecognized(section, line));
      continue;
    }
    // 缩进步长是 2：键两格、字段四格。奇数缩进不是这份锁的写法。
    if (tracked && indent % 2 !== 0) throw new Error(unrecognized(section, line));
    if (indent === 2) {
      if (!tracked) continue;
      const entry = parseEntry(line);
      if (!entry || entry.malformed) throw new Error(unrecognized(section, line));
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
    const field = /^ {4}(hash|path): (.+)$/.exec(line);
    if (field && section === "patchedDependencies" && target) {
      patchedDependencies.get(target)[field[1]] = field[2].trim().replace(/^['"]|['"]$/gu, "");
    } else if (section !== "patchedDependencies") {
      for (const use of line.matchAll(HASH_USE))
        patchHashReferences.set(use[1], (patchHashReferences.get(use[1]) ?? 0) + 1);
    }
  }
  return { packages, snapshots, patchedDependencies, patchHashReferences };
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
    const taggedSnapshots = (lock.snapshots.get(target) ?? new Set()).has(hash);
    const references = hash ? (lock.patchHashReferences.get(hash) ?? 0) : 0;
    if (!taggedSnapshots || references === 0)
      problems.push(
        `${target} 登记了补丁 ${hash ? hash.slice(0, 12) : "（缺哈希）"}，但没有落到包上（snapshots 段带这个哈希的包键 ${taggedSnapshots ? "有" : "没有"}，登记段之外带它的引用 ${references} 处）；补丁声明是空挂的`,
      );
  }
  return { problems, mirrored };
}

const rootPatches = patchedDependencies("package.json");
const cliPatches = patchedDependencies(`${cliWorkspace}/package.json`);
const cliLockText = readFileSync(join(repository, lockRelativePath), "utf8");
const realPatchSha = sha256;
const realPatchExists = (relativePath) => existsSync(join(repository, relativePath));

test("锁文件解析：三种引号、补丁与 peer 后缀、补丁登记、无关段落", () => {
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
      "        version: 1.2.3(patch_hash=5d0f)(peer@9.9.9)",
      "  packages/core:",
      "    specifiers: {}",
      "packages:",
      "  '@scope/pkg@1.2.3':",
      "    resolution: {integrity: sha512-x}",
      '  "plain@4.0.3":',
      "    engines: {node: '>=18'}",
      "  other@2.0.0: {}",
      "snapshots:",
      "  '@scope/pkg@1.2.3(patch_hash=5d0f)(peer@9.9.9(peer2@1.0.0))':",
      "    dependencies:",
      "      peer: 9.9.9",
      '  "plain@4.0.3(patch_hash=7ab1)": {}',
      "  other@2.0.0:",
      "    dependencies:",
      "      plain: 4.0.3(patch_hash=7ab1)",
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
  // snapshots 段的键带着补丁哈希；packages 段的键不带。peer 后缀里有嵌套括号。
  assert.deepEqual(lock.snapshots.get("@scope/pkg@1.2.3"), new Set(["5d0f"]));
  assert.deepEqual(lock.packages.get("@scope/pkg@1.2.3"), new Set());
  // 登记段之外带哈希的非键行：@scope/pkg 是 importer 的 version，plain 是别的包的依赖。
  assert.deepEqual(
    lock.patchHashReferences,
    new Map([
      ["5d0f", 1],
      ["7ab1", 1],
    ]),
  );
});

test("锁文件解析：受管辖的段里出现不认识的写法时明确失败，不当通过", () => {
  const base = ["packages:", "  'a@1.0.0':", "    resolution: {integrity: sha512-x}"];
  for (const [label, lines] of [
    ["复合键", [...base, "  ? b@2.0.0", "  : {}"]],
    ["不带引号又含冒号的键", [...base, "  c@3.0.0:extra: {}"]],
    ["顶层的裸内容", [...base, "stray"]],
    ["段内三格缩进", [...base, "   d@4.0.0: {}"]],
    ["后缀的括号没有闭合", [...base, "  e@5.0.0(patch_hash=abc: {}"]],
  ]) {
    assert.throws(
      () => readLockfile(lines.join("\n")),
      /无法识别 apps\/drora-cli\/pnpm-lock[.]yaml/u,
      label,
    );
  }
  // 不受管辖的段（如 importers）里的缩进不参与这个判断。
  assert.doesNotThrow(() => readLockfile(["importers:", "   odd: 1", ...base].join("\n")));
});

test("真实仓库：根补丁的镜像与 CLI 补丁的登记都成立，登记都落到了包上", () => {
  const { problems, mirrored } = evaluate({
    rootPatches,
    cliPatches,
    lock: readLockfile(cliLockText),
    patchSha: realPatchSha,
    patchExists: realPatchExists,
  });
  assert.deepEqual(problems, []);
  assert.ok(mirrored.length > 0);
  // 规则确实盯着本次修的三个包。
  for (const target of [
    "@aiden0z/pptx-renderer@1.2.4",
    "@extend-ai/react-xlsx@0.16.0",
    "chokidar@4.0.3",
  ])
    assert.ok(mirrored.includes(target), `${target} 应当在镜像范围内`);
});

// 下面用真实锁文本的改写版做变异检查：每一条对应一种「看起来声明了补丁、其实没打上」或「读漏了」的状态。
const TARGET = "chokidar@4.0.3";
const chokidarHash = readLockfile(cliLockText).patchedDependencies.get(TARGET)?.hash;
const tagged = `patch_hash=${chokidarHash}`;

// 逐行改写，回调拿到该行所在的段与（两格缩进键的）目标。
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
      return edit(raw, { section, target });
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

test("变异：清单、登记、snapshots 包键都保留，只抹掉 importer 与别的包的依赖里的 patch_hash", () => {
  assertChokidarDangling(
    runMutation({
      lockText: mapLines(cliLockText, (line, { section }) =>
        section === "importers" || (section === "snapshots" && !/^ {2}\S/u.test(line))
          ? stripHash(line)
          : line,
      ),
    }),
  );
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

test("变异：登记的哈希改成别的值（与包键上的不一致）", () => {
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

test("变异：包键换成解析器不认识的写法时明确失败", () => {
  const complexKey = mapLines(cliLockText, (line, { section, target }) =>
    section === "snapshots" && target === TARGET && line.includes(tagged) ? `  ? ${TARGET}` : line,
  );
  assert.notEqual(complexKey, cliLockText);
  assert.throws(
    () => runMutation({ lockText: complexKey }),
    /无法识别 apps\/drora-cli\/pnpm-lock[.]yaml/u,
  );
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
