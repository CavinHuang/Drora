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
// 规则：根 patchedDependencies 里凡「包名@版本」出现在 CLI 锁的已锁定版本集合中的条目，
// CLI package.json 必须声明同一条，补丁文件名相同且与根 patches/ 下同名文件逐字节相同；
// CLI 声明的每条补丁必须登记在 CLI 锁的 patchedDependencies 段并且文件存在。
// 只按「包名@版本」精确匹配：CLI 锁里是同一包的其它版本时不算，那种差异另行判断。

const repository = resolve(import.meta.dirname, "../..");
const cliWorkspace = "apps/drora-cli";

// 「包名@版本」：去掉 snapshots 键上的 (patch_hash=…)(peer@…) 后缀。
function packageVersion(key) {
  return key.includes("(") ? key.slice(0, key.indexOf("(")) : key;
}

// pnpm 锁文件（lockfileVersion 9.0）只按缩进读三段：packages、snapshots 的两格缩进键是
// 「包名@版本」或带补丁与 peer 后缀的同一个键；patchedDependencies 段的两格缩进键是补丁目标，
// 四格缩进的 path 是补丁文件相对该 workspace 根的路径。其余段落不参与。
function readLockfile(text) {
  const packages = new Set();
  const snapshots = new Set();
  const patchedDependencies = new Map();
  let section = "";
  let target = "";
  for (const rawLine of text.split("\n")) {
    const line = rawLine.replace(/\r$/, "");
    const heading = /^([A-Za-z][A-Za-z0-9]*):\s*$/.exec(line);
    if (heading) {
      section = heading[1];
      target = "";
      continue;
    }
    // 键后面可能带行内值（如 'x@1.0.0': {}），键本身不含冒号。
    const entry = /^ {2}('[^']+'|[^ :][^:]*):.*$/.exec(line);
    if (entry) {
      target = packageVersion(entry[1].replace(/^'|'$/g, ""));
      if (section === "packages") packages.add(target);
      else if (section === "snapshots") snapshots.add(target);
      else if (section === "patchedDependencies") patchedDependencies.set(target, {});
      continue;
    }
    const field = /^ {4}(hash|path): (.+)$/.exec(line);
    if (field && section === "patchedDependencies" && target)
      patchedDependencies.get(target)[field[1]] = field[2];
  }
  return { packages, snapshots, patchedDependencies };
}

function lockedVersions(lock) {
  return new Set([...lock.packages, ...lock.snapshots]);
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

const rootPatches = patchedDependencies("package.json");
const cliPatches = patchedDependencies(`${cliWorkspace}/package.json`);
const cliLock = readLockfile(
  readFileSync(join(repository, cliWorkspace, "pnpm-lock.yaml"), "utf8"),
);
const cliLocked = lockedVersions(cliLock);

test("锁文件解析：带引号与不带引号的键、补丁与 peer 后缀、无关段落", () => {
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
      "  packages/core:",
      "    specifiers: {}",
      "packages:",
      "  '@scope/pkg@1.2.3':",
      "    resolution: {integrity: sha512-x}",
      "  'plain@4.0.3':",
      "    engines: {node: '>=18'}",
      "  other@2.0.0: {}",
      "snapshots:",
      "  '@scope/pkg@1.2.3(patch_hash=5d0f)(peer@9.9.9)':",
      "    dependencies:",
      "      peer: 9.9.9",
      "  'plain@4.0.3(patch_hash=7ab1)': {}",
      "  other@2.0.0: {}",
      "",
    ].join("\r\n"),
  );
  assert.deepEqual([...lockedVersions(lock)].sort(), [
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
});

test("解析器没有空转：CLI 锁里登记的补丁目标都在解析出的已锁定版本集合里", () => {
  // 只查 CLI 锁：根清单带 allowUnusedPatches，@ai-sdk 两条补丁的目标包只出现在 CLI 锁里，
  // 根锁登记了补丁却没有对应的包，这是根 workspace 不包含 CLI 的正常结果。
  const registered = [...cliLock.patchedDependencies.keys()];
  assert.ok(registered.length > 0, "CLI 锁没有 patchedDependencies 段");
  const orphan = registered.filter((key) => !cliLocked.has(key));
  assert.deepEqual(orphan, [], "apps/drora-cli/pnpm-lock.yaml 登记了补丁，但解析不到对应的包");
});

test("根补丁的目标包落在 CLI 锁里时，CLI workspace 必须原样声明同一条补丁", () => {
  const mirrored = Object.keys(rootPatches)
    .filter((target) => cliLocked.has(target))
    .sort();
  assert.ok(mirrored.length > 0, "根 package.json 没有落在 CLI 锁里的补丁，这条规则已空转");
  const missing = mirrored.filter((target) => !(target in cliPatches));
  assert.deepEqual(
    missing,
    [],
    "这些包在 apps/drora-cli/pnpm-lock.yaml 里，但 apps/drora-cli/package.json 没有声明补丁；CLI 是独立 workspace，根的 patchedDependencies 对它不生效",
  );
  for (const target of mirrored) {
    assert.equal(
      basename(cliPatches[target]),
      basename(rootPatches[target]),
      `${target} 的 CLI 补丁文件名与根不一致`,
    );
    assert.equal(
      sha256(join(cliWorkspace, cliPatches[target])),
      sha256(rootPatches[target]),
      `${target} 的 CLI 补丁与根 patches/ 下的同名补丁内容不同`,
    );
  }
});

test("CLI workspace 声明的补丁都登记在它自己的锁里，并且文件存在", () => {
  assert.ok(Object.keys(cliPatches).length > 0, "apps/drora-cli/package.json 没有声明任何补丁");
  for (const [target, patchPath] of Object.entries(cliPatches)) {
    const registered = cliLock.patchedDependencies.get(target);
    assert.ok(
      registered,
      `${target} 在 apps/drora-cli/package.json 声明了补丁，但 apps/drora-cli/pnpm-lock.yaml 的 patchedDependencies 段没有登记`,
    );
    assert.equal(registered.path, patchPath, `${target} 的锁内补丁路径与清单不一致`);
    assert.ok(cliLocked.has(target), `${target} 声明了补丁，但 CLI 锁里没有这个版本的包`);
    assert.ok(
      existsSync(join(repository, cliWorkspace, patchPath)),
      `缺少补丁文件 ${cliWorkspace}/${patchPath}`,
    );
  }
});
