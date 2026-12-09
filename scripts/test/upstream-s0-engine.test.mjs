import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { transformContent } from "../upstream/transform-upstream-tree.mjs";

const tools = fileURLToPath(new URL("../upstream/", import.meta.url));
const snapshotPath = "scripts/architecture/upstream-snapshot.json";

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "upstream-s0-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = (p) => path.join(dir, p);
  const write = (p, content) => {
    fs.mkdirSync(path.dirname(file(p)), { recursive: true });
    fs.writeFileSync(file(p), content);
  };
  const run = (command, args, cwd = dir) => spawnSync(command, args, { cwd, encoding: "utf8" });
  const git = (...args) => ok(run("git", args)).stdout.trim();
  const commit = (message) => {
    git("add", "-A");
    git("-c", "core.hooksPath=", "commit", "-qm", message);
    return git("rev-parse", "HEAD");
  };
  const init = () => git("init", "-q");
  const node = (script, ...args) => run(process.execPath, [path.join(tools, script), ...args]);
  return { file, write, run, git, commit, init, node };
}

function initRepository(f) {
  f.init();
  f.git("config", "user.name", "Upstream test");
  f.git("config", "user.email", "upstream@example.invalid");
  f.git("config", "commit.gpgsign", "false");
  f.git("config", "core.autocrlf", "false");
}

function ok(result) {
  assert.equal(result.status, 0, result.error?.message ?? result.stderr + result.stdout);
  return result;
}

function applyFixture(t, items, decisions) {
  const f = fixture(t);
  fs.mkdirSync(f.file("base"));
  fs.mkdirSync(f.file("theirs"));
  f.write(
    "inventory.json",
    JSON.stringify(
      items.map(([droraPath, outcome]) => ({
        segment: "S1",
        droraPath,
        outcome,
      })),
    ),
  );
  f.write("decisions.json", JSON.stringify(decisions));
  const apply = (...args) =>
    f.node(
      "apply-segment.mjs",
      "--segment",
      "S1",
      "--base-dir",
      "base",
      "--theirs-dir",
      "theirs",
      "--inventory",
      "inventory.json",
      "--decisions",
      "decisions.json",
      "--report",
      "nested/reports/s1.json",
      ...args,
    );
  const report = () => JSON.parse(fs.readFileSync(f.file("nested/reports/s1.json"), "utf8"));
  return { ...f, apply, report };
}

test("显式取上游和删除在 --dry 模式下只写报告", (t) => {
  const f = applyFixture(
    t,
    [
      ["replace", "zone-decision"],
      ["remove", "delete-decision"],
    ],
    {
      replace: "take-theirs",
      remove: "delete",
    },
  );
  f.write("replace", "ours");
  f.write("remove", "keep");
  f.write("theirs/replace", "theirs");
  const result = f.apply("--dry");
  assert.equal(fs.readFileSync(f.file("replace"), "utf8"), "ours");
  assert.equal(fs.readFileSync(f.file("remove"), "utf8"), "keep");
  ok(result);
  assert.deepEqual(f.report().errors, []);
});

test("拒绝未知决策值，且在落盘前校验整个决策表", (t) => {
  const f = applyFixture(
    t,
    [
      ["first", "new"],
      ["second", "zone-decision"],
    ],
    { second: "typo" },
  );
  f.write("theirs/first", "theirs");
  const result = f.apply();
  assert.notEqual(result.status, 0);
  assert.equal(fs.existsSync(f.file("first")), false);
  assert.match(f.report().errors.join("\n"), /typo/);
});

test("显式取上游缺失写入 error 报告并返回非零", (t) => {
  const f = applyFixture(t, [["absent", "zone-decision"]], { absent: "take-theirs" });
  assert.notEqual(f.apply("--dry").status, 0);
  assert.match(f.report().errors.join("\n"), /theirs.*absent/);
});

test("默认报告写到清单旁，可从任意工作目录运行", (t) => {
  const f = applyFixture(t, [], {});
  ok(
    f.node(
      "apply-segment.mjs",
      "--segment",
      "S2",
      "--base-dir",
      "base",
      "--theirs-dir",
      "theirs",
      "--inventory",
      "inventory.json",
      "--dry",
    ),
  );
  assert.deepEqual(JSON.parse(fs.readFileSync(f.file("apply-S2.json"), "utf8")).errors, []);
});

test("冲突重放按统一 EOL 合并，报告实际冲突", (t) => {
  const f = applyFixture(t, [["file", "conflict"]], {});
  f.write("base/file", "top\nbase\nend\n");
  f.write("theirs/file", "top\ntheirs\nend\n");
  f.write("file", "\ufefftop\r\nours\r\nend\r\n");
  ok(f.apply());
  assert.deepEqual(f.report().conflicts, ["file (1 hunks)"]);
  assert.equal(
    fs.readFileSync(f.file("file"), "utf8"),
    "top\n<<<<<<< ours\nours\n=======\ntheirs\n>>>>>>> theirs\nend\n",
  );
});

// 回归背景（2026-11-27，v4.0.0 合并的 S5 预演实测）：S4 已把上游的
// apps/drora-cli/packages/bootstrap/tests/workflow-git-world-read-real.test.ts 落位（夹具里嵌 NUL 字节）。
// 重跑预演时该路径 ours==theirs≠base，引擎仍去做三方合并，git merge-file 按二进制拒绝并返回 255，
// 整个预演中止。ours 与 theirs 相同本就没有可合并的分歧。
test("应用：已落位的含 NUL 字节文件（ours 等于 theirs）不做三方合并，直接保留", (t) => {
  const f = applyFixture(t, [["blob.bin", "clean-merge"]], {});
  f.write("base/blob.bin", Buffer.from("head\nbase\0tail\n"));
  f.write("theirs/blob.bin", Buffer.from("head\nupstream\0tail\n"));
  fs.writeFileSync(f.file("blob.bin"), Buffer.from("head\nupstream\0tail\n"));
  ok(f.apply());
  assert.deepEqual(f.report().conflicts, []);
  assert.equal(fs.readFileSync(f.file("blob.bin"), "utf8"), "head\nupstream\0tail\n");
});

test("预演：已落位的含 NUL 字节文件归为无冲突，而不是让整个预演中止", (t) => {
  const f = fixture(t);
  initRepository(f);
  f.write("change", Buffer.from("head\nbase\0tail\n"));
  const base = f.commit("base");
  f.write("change", Buffer.from("head\ntheirs\0tail\n"));
  const target = f.commit("target");
  f.write("base/change", Buffer.from("head\nbase\0tail\n"));
  f.write("theirs/change", Buffer.from("head\ntheirs\0tail\n"));
  f.write("rules.json", '{"segments":[{"id":"S1","prefixes":["change"]}]}');
  ok(
    f.node(
      "merge-dryrun.mjs",
      "--base-ref",
      base,
      "--theirs-ref",
      target,
      "--base-dir",
      "base",
      "--theirs-dir",
      "theirs",
      "--rules",
      "rules.json",
      "--out",
      "reports",
    ),
  );
  const [entry] = JSON.parse(fs.readFileSync(f.file("reports/inventory.json"), "utf8"));
  assert.equal(entry.outcome, "clean-merge");
});

test("真正的二进制三方分歧给出明确的错误，而不是透传 git 的 255", (t) => {
  const f = applyFixture(t, [["blob.bin", "clean-merge"]], {});
  f.write("base/blob.bin", Buffer.from("head\nbase\0tail\n"));
  f.write("theirs/blob.bin", Buffer.from("head\ntheirs\0tail\n"));
  fs.writeFileSync(f.file("blob.bin"), Buffer.from("head\nours\0tail\n"));
  const result = f.apply();
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /二进制文件无法三方合并/u);
});

test("保留官方预装归档与 CDN 契约，照常改名本地品牌", () => {
  const literals = [
    "https://cdn-zcode.z.ai/zcode/preinstalled-tools/python",
    "zcode-tool-resource.json",
    "${INSTALL_DIR_URL}/zcode/constraints.txt",
    "zcode-python",
    "zcode-soffice",
    "zcode-python-ok",
    "/__zcode_python_install__",
    "https://cdn.zcode-ai.com",
    "https://studio.zcode-ai.com",
    "/zcode/official-plugin/assets/zcode-guide/icon.png",
    // 分开拼接形态（插件声明把前缀放在常量里）：只保护完整路径时匹配不到，对象目录会被兜底规则改名
    "/zcode/official-plugin/assets/zcode-site/icon.png",
    "${OFFICIAL_PLUGIN_ASSETS_BASE_URL}/zcode-guide/icon.png",
    "${OFFICIAL_PLUGIN_ASSETS_BASE_URL}/zcode-site/icon.png",
    "https://cdn-zcode.z.ai/zcode/config/zcode-builtin.json",
  ];
  assert.equal(
    transformContent([...literals, "~/.zcode", "ZCode"].join("\n")),
    [...literals, "~/.drora", "Drora"].join("\n"),
  );
});

test("规则 0 占位：官方驼峰版本头、CUA 插件真实包名、裸段 zcode-plan 与链式默认 appId 不被兜底规则改写", () => {
  // 2026-11-29 第二轮对齐官方查出的四处占位缺口（台账 76）：缺占位时转换树会产出
  // X-Drora-App-Version、@drora/zcode-cua-plugin、drora-plan、|| "drora" 这些半形态。
  const literals = [
    '"X-ZCode-App-Version"',
    'import plugin from "@zcode/zcode-cua-plugin";',
    "fetch(\"/api/v1/zcode-plan/anthropic\")",
    "// 见 zcode-plan 路由",
    'bigmodelAppId: env.VITE_BIGMODEL_OAUTH_APP_ID?.trim() || "zcode",',
    // 2026-11-29 补（台账 77，用户口径「服务相关一律以 zcode 为准」）：发往服务端的裸默认值按表达式钉，
    // 插件 UI 的扩展能力名为 ZCode 写的插件 UI 按名读取
    'salesChannel: request.salesChannel ?? "zcode",',
    'this.clientName = options.clientName ?? "zcode";',
    'experimental["zcode/widgetState"]',
    'experimental["zcode/resourceSubscribe"]',
    'experimental["zcode/surface"]',
    '_meta["zcode/activity"]',
    '"zcode/isSkill"?',
    '"zcode/skillName"?',
    // 二次普查补齐：服务端请求体字段、API Key 名、MCP Apps 与插件 UI 宿主身份、云端 hero 通道名、桩里的响应
    '{ clientType: "zcode", clientVersion: 1 },',
    'const name = input.team ? "zcode-team-api-key" : "zcode-api-key";',
    'export const MCP_APPS_HOST_NAME = "zcode";',
    'hostVersion: "zcode",',
    'userAgent: "zcode",',
    'export const CLOUD_HERO_MESSAGE_CHANNEL = "zcode-cloud-hero-v1" as const;',
    '{\n        name: "zcode",\n        version: "9.8.7",\n      }',
    '[{ name: "zcode", apiKey: "bigmodel-personal-api-key" }]',
    // 工件链接协议与远端握手类型保持官方
    'return ref.startsWith("zcode-artifact://") ? ref : null;',
    'type: "zcode-hello-ack",',
    // 规则 2 退役：环境变量键与 ZCODE_* 标识符保持官方
    'const configuredHome = process.env.ZCODE_HOME?.trim();',
    'export const ZCODE_VERSION = "4.0.0";',
    '"ZCODE_CUA_PERMISSION_BROKER_SOCKET"',
  ];
  assert.equal(
    transformContent([...literals, "ZCode 品牌"].join("\n")),
    [...literals, "Drora 品牌"].join("\n"),
  );
  // 对照：普通包 scope、未登记表达式的裸默认值照常改名（Linux 图标名这类本仓资产名要跟着产品走）
  assert.equal(
    transformContent('import a from "@zcode/shared";\nconst icon = params.iconName ?? "zcode";'),
    'import a from "@drora/shared";\nconst icon = params.iconName ?? "drora";',
  );
});

test("规则 0 占位：市场 id、官方大小写的请求头、appId 的赋值与断言形态、分开拼接的图标路径不被改写（台账 91、93）", () => {
  // 2026-11-30 盘点「改名与品牌」查出的占位缺口：缺占位时转换树会产出 X-Drora-*、BIGMODEL_APP_ID = "drora"、
  // drora-plugins-official 这些形态，与本仓不一致，下次同步会把它们重放回来。
  const literals = [
    // 台账 91：官方市场 id（官方 CDN 清单名、已装数据的键）
    'export const ZCODE_OFFICIAL_PLUGIN_MARKETPLACE = "zcode-plugins-official";',
    '"zcode-cua@zcode-plugins-official"',
    // 台账 93：上游原文的驼峰请求头
    '"X-ZCode-Session-Type": "main",',
    '"X-ZCode-Trace-ID": started.traceId,',
    '"X-ZCode-Query-Source": "stale_default"',
    '"X-ZCode-Trace-Id": "trace-1"',
    '"X-ZCode-Agent": "glm"',
    // 模型请求的会话能力标签头、官方命令端点的错误类别头
    'export const MODEL_SESSION_FEATURES_HEADER = "x-zcode-session-features";',
    '"X-ZCode-Session-Features"',
    'export const OFFICIAL_ENDPOINT_ERROR_HEADER = "X-ZCode-Official-Endpoint-Error";',
    'const ENDPOINT_ERROR_HEADER = "x-zcode-official-endpoint-error";',
    // appId 的常量赋值形态与测试断言形态
    'const BIGMODEL_APP_ID = "zcode";',
    'assert.equal(url.searchParams.get("appId"), "zcode");',
    // 分开拼接的 CUA 插件图标路径
    'icon: `${OFFICIAL_PLUGIN_ASSETS_BASE_URL}/zcode-cua/icon.png`,',
    // node_repl 宿主的管道名、worker 类别、进程标题与桥的注册表键；CUA 的 _meta 键前缀
    '? `\\\\\\\\.\\\\pipe\\\\zcode-node-repl-${id}`',
    'const WORKER_KIND = "zcode-node-repl-call";',
    'export const NODE_REPL_MCP_PROCESS_TITLE = "zcode-node-repl-mcp";',
    'Symbol.for("zcode.node-repl.computer-use-bridge")',
    '_meta["zcode.cua/app-associations-v1"]',
    // 文档与策略说明里不带引号的扩展键写法
    "`zcode/nodeReplBrowserUse: true` / `zcode/nodeReplComputerUse: true`",
  ];
  assert.equal(
    transformContent([...literals, "ZCode 品牌"].join("\n")),
    [...literals, "Drora 品牌"].join("\n"),
  );
  // 对照：其它带 zcode 的头名、同主机的其它路径照常改名。
  assert.equal(
    transformContent('"x-zcode-custom-flag"\nfetch("/zcode-cua/other.png")'),
    '"x-drora-custom-flag"\nfetch("/drora-cua/other.png")',
  );
});

test("变换和应用保留上游可执行位", { skip: process.platform === "win32" }, (t) => {
  const f = applyFixture(t, [["drora-hook", "new"]], {});
  initRepository(f);
  f.write("zcode-hook", "ZCode\n");
  fs.chmodSync(f.file("zcode-hook"), 0o755);
  f.commit("executable");
  ok(f.node("transform-upstream-tree.mjs", "--ref", "HEAD", "--out", "theirs"));
  assert.equal(fs.statSync(f.file("theirs/drora-hook")).mode & 0o777, 0o755);
  ok(f.apply());
  assert.equal(fs.statSync(f.file("drora-hook")).mode & 0o777, 0o755);
});

test("CRLF 条件下扫描频道键并拒绝同块重复", (t) => {
  const f = fixture(t);
  f.write("channels.ts", 'export const Channels = {\r\n  key: "one",\r\n};\r\n');
  assert.match(
    ok(f.node("check-channel-duplicate-keys.mjs", "channels.ts")).stdout,
    /1 blocks scanned/,
  );
  f.write("channels.ts", 'export const Channels = {\r\n  key: "one",\r\n  key: "two",\r\n};\r\n');
  assert.notEqual(f.node("check-channel-duplicate-keys.mjs", "channels.ts").status, 0);
  f.write("channels.ts", "// no channels\n");
  assert.notEqual(f.node("check-channel-duplicate-keys.mjs", "channels.ts").status, 0);
});

test("导航检查传播 Git 错误", (t) => {
  const f = fixture(t);
  const result = f.node("check-app-nav-residue.mjs");
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /git repository/i);
  assert.doesNotMatch(result.stdout, /零残留/);
});

test("预演可固定 ours 提交，路径参数不能用相同变换树", (t) => {
  const f = fixture(t);
  initRepository(f);
  f.write("change", "base\n");
  const base = f.commit("base");
  f.write("change", "theirs\n");
  const target = f.commit("target");
  f.write("change", "dirty\n");
  f.write("base/change", "base\n");
  f.write("theirs/change", "theirs\n");
  f.write("rules.json", '{"segments":[{"id":"S1","prefixes":["change"]}]}');
  const args = [
    "--base-ref",
    base,
    "--theirs-ref",
    target,
    "--ours-ref",
    base,
    "--base-dir",
    "base",
    "--rules",
    "rules.json",
    "--out",
    "reports",
  ];
  assert.notEqual(f.node("merge-dryrun.mjs", ...args, "--theirs-dir", "base").status, 0);
  ok(f.node("merge-dryrun.mjs", ...args, "--theirs-dir", "theirs"));
  const [entry] = JSON.parse(fs.readFileSync(f.file("reports/inventory.json"), "utf8"));
  assert.equal(entry.outcome, "take-theirs");
  assert.equal(fs.readFileSync(f.file("change"), "utf8"), "dirty\n");
});

test("快照按段基线识别新增，并冻结官方历史条目的相符版本", (t) => {
  const f = fixture(t);
  initRepository(f);
  f.write("zcode-history.js", "ZCode\n");
  f.write("zcode-diverged.js", "ZCode\n");
  f.write("new.js", "upstream\n");
  const official = (p) => `100644 ${f.git("hash-object", p)}`;
  f.write(
    snapshotPath,
    JSON.stringify({
      version: 1,
      files: {},
      introduced: [],
      historicalFiles: {
        "zcode-history.js": official("zcode-history.js"),
        "zcode-diverged.js": official("zcode-diverged.js"),
      },
    }),
  );
  const target = f.commit("upstream");
  f.git("rm", "zcode-history.js", "zcode-diverged.js", "new.js");
  const initial = JSON.stringify({ version: 1, files: {}, introduced: [], historicalFiles: {} });
  f.write(snapshotPath, initial);
  f.write("drora-history.js", "Drora\n");
  f.write("drora-diverged.js", "local\n");
  const base = f.commit("before stages");
  f.write("new.js", "upstream\n");
  f.write("drora-only.js", "local\n");
  const tree = f.commit("stage");
  const args = ["--upstream", target, "--segment-base", base, "--tree", tree];
  ok(f.node("regenerate-architecture-snapshot.mjs", ...args));
  assert.equal(fs.readFileSync(f.file(snapshotPath), "utf8"), initial);
  const conflicted = "<<<<<<< ours\n{}\n=======\n{}\n>>>>>>> theirs\n";
  f.write(snapshotPath, conflicted);
  ok(f.node("regenerate-architecture-snapshot.mjs", ...args, "--previous-ref", base));
  assert.equal(fs.readFileSync(f.file(snapshotPath), "utf8"), conflicted);
  ok(f.node("regenerate-architecture-snapshot.mjs", ...args, "--previous-ref", base, "--write"));
  const snapshot = JSON.parse(fs.readFileSync(f.file(snapshotPath), "utf8"));
  assert.deepEqual(snapshot.introduced, ["new.js"]);
  assert.deepEqual(snapshot.historicalFiles, { "drora-history.js": official("drora-history.js") });
});

test("分段驱动校验预演、决策、冲突及暂存范围后提交", (t) => {
  const f = fixture(t);
  initRepository(f);
  f.write(".gitignore", "/out/\n");
  f.write(
    "packages/shared/src/channels.ts",
    'export const Channels = {\r\n  key: "one",\r\n};\r\n',
  );
  f.write("conflicted", "top\nbase\nend\n");
  f.write("pnpm-lock.yaml", "base");
  const base = f.commit("base");
  f.write("conflicted", "top\ntheirs\nend\n");
  f.write("pnpm-lock.yaml", "theirs");
  const target = f.commit("target");
  f.write("conflicted", "top\nours\nend\n");
  f.write("pnpm-lock.yaml", "ours");
  const ours = f.commit("ours");
  const runDir = "out/upstream-v4/run";
  const runPath = f.file(runDir);
  f.write(
    `${runDir}/config.env`,
    `BASE=${base}\nTARGET=${target}\nOURS=${ours}\nW='${f.file(".")}'\nRUN='${runPath}'\n`,
  );
  f.write(
    `${runDir}/03-segment-rules.json`,
    '{"segments":[{"id":"S1","prefixes":["conflicted","pnpm-lock.yaml"]}]}',
  );
  for (const [dir, ref] of [
    ["base-transformed", base],
    ["theirs-transformed", target],
  ]) {
    ok(f.node("transform-upstream-tree.mjs", "--ref", ref, "--out", `${runDir}/${dir}`));
  }
  const driver = (mode, segment = "S1") =>
    f.run("bash", [path.join(tools, "stage-driver.sh"), mode, segment]);
  assert.notEqual(driver("apply").status, 0);
  f.write("stray", "outside");
  assert.notEqual(driver("preview").status, 0);
  fs.rmSync(f.file("stray"));
  assert.match(ok(driver("preview")).stdout, /pnpm-lock.yaml/);
  assert.equal(f.git("status", "--porcelain"), "");
  assert.notEqual(driver("apply").status, 0);
  f.write(`${runDir}/decisions/S1.json`, '{"pnpm-lock.yaml":"bogus"}');
  assert.notEqual(driver("apply").status, 0);
  f.write(`${runDir}/decisions/S1.json`, '{"pnpm-lock.yaml":"keep-ours","stray":"skip"}');
  assert.notEqual(driver("apply").status, 0);
  f.write(`${runDir}/decisions/S1.json`, '{"pnpm-lock.yaml":"keep-ours"}');
  ok(driver("apply"));
  assert.match(ok(driver("conflicts")).stdout, /conflicted/);
  assert.notEqual(driver("apply").status, 0);
  const unresolved = driver("finish");
  assert.match(unresolved.stderr, /冲突标记残留/);
  assert.equal(f.git("rev-parse", "HEAD"), ours, unresolved.stdout + unresolved.stderr);
  f.write("conflicted", "resolved\n");
  f.write("stray", "outside");
  f.git("add", "stray");
  const stagedOutside = driver("finish");
  assert.notEqual(stagedOutside.status, 0, stagedOutside.stdout);
  assert.match(stagedOutside.stderr, /存在未登记的段外路径/);
  assert.equal(f.git("rev-parse", "HEAD"), ours);
  f.git("rm", "--cached", "stray");
  assert.notEqual(driver("finish").status, 0);
  fs.rmSync(f.file("stray"));
  assert.match(ok(driver("finish")).stdout, /1 blocks scanned/);
  assert.equal(f.git("rev-parse", "HEAD^"), ours);
  assert.equal(f.git("status", "--porcelain"), "");
  const completed = f.git("rev-parse", "HEAD");
  assert.notEqual(driver("apply").status, 0);

  f.write(
    `${runDir}/03-segment-rules.json`,
    '{"segments":[{"id":"S1","prefixes":["conflicted"]},{"id":"S8","prefixes":["pnpm-lock.yaml"]}]}',
  );
  f.write(`${runDir}/decisions/S8.json`, '{"pnpm-lock.yaml":"keep-ours"}');
  ok(driver("preview", "S8"));
  ok(driver("apply", "S8"));
  assert.match(ok(driver("finish", "S8")).stdout, /无暂存改动/);
  assert.equal(f.git("rev-parse", "HEAD"), completed);
  assert.equal(f.git("status", "--porcelain"), "");
});

test("分段驱动的运行目录与提交说明标签由配置决定", (t) => {
  const f = fixture(t);
  initRepository(f);
  f.write(".gitignore", "/out/\n");
  f.write("file.txt", "base\n");
  // S1 收口固定做频道键重复检查，夹具里要有被检查的文件。
  f.write("packages/shared/src/channels.ts", 'export const Channels = {\r\n  key: "one",\r\n};\r\n');
  const base = f.commit("base");
  f.write("file.txt", "theirs\n");
  const target = f.commit("target");
  f.git("checkout", "-q", "--detach", base);
  f.write("ours-only.txt", "drora\n");
  const ours = f.commit("ours");
  // 本轮同步自己的运行目录：不落在上一轮的 out/upstream-v4/run。
  const run = "out/upstream-v4.2/run";
  const runPath = f.file(run);
  f.write(
    `${run}/config.env`,
    `BASE=${base}\nTARGET=${target}\nOURS=${ours}\nW='${f.file(".")}'\nRUN='${runPath}'\nLABEL='v4.0.0→v4.2.0'\n`,
  );
  f.write(`${run}/03-segment-rules.json`, '{"segments":[{"id":"S1","prefixes":["file.txt"]}]}');
  for (const [dir, ref] of [
    ["base-transformed", base],
    ["theirs-transformed", target],
  ]) {
    ok(f.node("transform-upstream-tree.mjs", "--ref", ref, "--out", `${run}/${dir}`));
  }
  const driver = (mode) =>
    spawnSync("bash", [path.join(tools, "stage-driver.sh"), mode, "S1"], {
      cwd: f.file("."),
      encoding: "utf8",
      env: { ...process.env, UPSTREAM_RUN_CONFIG: `${run}/config.env` },
    });
  ok(driver("preview"));
  ok(driver("apply"));
  ok(driver("finish"));
  assert.equal(f.git("log", "-1", "--format=%s"), "feat(upstream): S1 段合并（v4.0.0→v4.2.0）");
  assert.equal(fs.readFileSync(f.file("file.txt"), "utf8"), "theirs\n");
  assert.equal(fs.existsSync(f.file("out/upstream-v4")), false);
  assert.equal(f.git("status", "--porcelain"), "");
  // 不给 UPSTREAM_RUN_CONFIG 时仍读缺省位置；缺省位置没有配置就明确失败，不静默换目录。
  const missing = spawnSync("bash", [path.join(tools, "stage-driver.sh"), "preview", "S1"], {
    cwd: f.file("."),
    encoding: "utf8",
    env: { ...process.env, UPSTREAM_RUN_CONFIG: "" },
  });
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /out\/upstream-v4\/run\/config\.env/);
});

for (const scenario of ["已暂存删除", "孤立冲突分隔线"]) {
  test(`finish 处理${scenario}`, (t) => {
    const f = fixture(t);
    initRepository(f);
    f.write(".gitignore", "/out/\n");
    f.write("file.txt", "before\n");
    const base = f.commit("base");
    const deleting = scenario === "已暂存删除";
    if (deleting) {
      f.git("rm", "file.txt");
    } else {
      f.write("file.txt", "after\n");
      f.write("heading.md", "Title\n=======\n");
    }
    const target = f.commit("target");
    f.git("checkout", "--detach", base);
    if (!deleting) {
      // 既有合法标题经过修改后仍应保留其 Setext 下划线。
      f.write("heading.md", "Title\n=======\n");
      f.commit("existing heading");
    }
    const ours = f.git("rev-parse", "HEAD");
    const run = "out/upstream-v4/run";
    f.write(
      `${run}/config.env`,
      `BASE=${base}\nTARGET=${target}\nOURS=${ours}\nW='${f.file(".")}'\nRUN='${f.file(run)}'\n`,
    );
    f.write(
      `${run}/03-segment-rules.json`,
      '{"segments":[{"id":"S7","prefixes":["file.txt","heading.md"]}]}',
    );
    if (!deleting) f.write(`${run}/decisions/S7.json`, '{"heading.md":"keep-ours"}');
    for (const [dir, ref] of [
      ["base-transformed", base],
      ["theirs-transformed", target],
    ]) {
      ok(f.node("transform-upstream-tree.mjs", "--ref", ref, "--out", `${run}/${dir}`));
    }
    const driver = (mode) => f.run("bash", [path.join(tools, "stage-driver.sh"), mode, "S7"]);
    ok(driver("preview"));
    ok(driver("apply"));
    if (deleting) {
      f.git("add", "-u", "--", "file.txt");
      assert.equal(f.git("diff", "--cached", "--name-status"), "D\tfile.txt");
    } else {
      f.write("file.txt", "after\n=======\n");
      const result = driver("finish");
      assert.notEqual(result.status, 0, result.stdout);
      assert.match(result.stderr, /冲突标记残留/);
      assert.equal(f.git("rev-parse", "HEAD"), ours);
      f.write("file.txt", "after with trailing space \n");
      f.write("heading.md", "Updated\n=======\n");
    }
    ok(driver("finish"));
    assert.equal(f.git("rev-parse", "HEAD^"), ours);
    assert.equal(f.git("status", "--porcelain"), "");
    if (!deleting) {
      const log = `${run}/dryrun/S7/${ours}/whitespace.txt`;
      assert.match(fs.readFileSync(f.file(log), "utf8"), /trailing whitespace/);
    }
  });
}

test(
  "黄金校验按 Git mode 拦截内容相同的非可执行 hook",
  { skip: process.platform === "win32" },
  (t) => {
    const f = fixture(t);
    initRepository(f);
    f.write("hook.sh", "same\n");
    const nonExecutable = f.commit("non-executable");
    fs.chmodSync(f.file("hook.sh"), 0o755);
    f.git("add", "--chmod=+x", "hook.sh");
    const executable = f.commit("executable");
    ok(f.node("transform-upstream-tree.mjs", "--ref", executable, "--out", "transformed"));
    const golden = (ref) =>
      f.node(
        "golden-compare.mjs",
        "--tree",
        "transformed",
        "--ours-ref",
        ref,
        "--require-executable",
        "hook.sh",
      );
    const failed = golden(nonExecutable);
    assert.notEqual(failed.status, 0, failed.stdout);
    assert.match(failed.stderr, /hook\.sh.*100644/);
    assert.equal(JSON.parse(ok(golden(executable)).stdout).SAME, 1);
  },
);

test("01 分类器拒绝缺失及不可读的必需变换文件", (t) => {
  const f = fixture(t);
  initRepository(f);
  f.write("modified.txt", "old");
  f.write("deleted.txt", "old");
  const base = f.commit("base");
  f.write("modified.txt", "new");
  f.write("added.txt", "new");
  f.git("rm", "deleted.txt");
  const target = f.commit("target");
  for (const [dir, ref] of [
    ["base", base],
    ["theirs", target],
  ]) {
    ok(f.node("transform-upstream-tree.mjs", "--ref", ref, "--out", dir));
  }
  const classify = () =>
    f.node(
      "classify-inventory.mjs",
      "--base-ref",
      base,
      "--theirs-ref",
      target,
      "--ours-ref",
      base,
      "--base-dir",
      "base",
      "--theirs-dir",
      "theirs",
      "--out-tsv",
      "inventory.tsv",
    );
  for (const file of [
    "theirs/added.txt",
    "theirs/modified.txt",
    "base/modified.txt",
    "base/deleted.txt",
  ]) {
    const content = fs.readFileSync(f.file(file));
    fs.unlinkSync(f.file(file));
    const result = classify();
    assert.notEqual(result.status, 0, result.stdout);
    assert.ok(result.stderr.includes(file), result.stderr);
    assert.equal(fs.existsSync(f.file("inventory.tsv")), false);
    f.write(file, content);
  }
  fs.unlinkSync(f.file("theirs/added.txt"));
  fs.mkdirSync(f.file("theirs/added.txt"));
  const unreadable = classify();
  assert.notEqual(unreadable.status, 0, unreadable.stdout);
  assert.match(unreadable.stderr, /EISDIR/);
  assert.equal(fs.existsSync(f.file("inventory.tsv")), false);
  fs.rmdirSync(f.file("theirs/added.txt"));
  f.write("theirs/added.txt", "new");
  assert.equal(JSON.parse(ok(classify()).stdout).total, 3);
});

test("规则 3：数据目录与点文件改成 .drora，前面是标识符的点分名字保持官方（台账 79）", () => {
  // 用户口径（2026-11-29）：「所有 Drora 应用的数据都应该进 .drora 目录」——用户数据目录与项目内目录都叫 .drora，
  // 项目级 Hook 配置文件随规则 8 叫 drora.json。服务相关与外部契约仍以官方为准（台账 77）：window.zcode、
  // _meta.zcode、engines.zcode、com.zcode/… 这类前面是标识符、`)`、`]`、`?` 的点分名字（属性访问）不动。
  const renamed = [
    ['join(homedir(), ".zcode", "cli", "log")', 'join(homedir(), ".drora", "cli", "log")'],
    ['join(resolveUserHomeDir(), ".zcode", "AGENTS.md")', 'join(resolveUserHomeDir(), ".drora", "AGENTS.md")'],
    ['join(dataBaseDir, ".zcode", "v2")', 'join(dataBaseDir, ".drora", "v2")'],
    ['"~/.zcode/v2（配置、凭据、日志）"', '"~/.drora/v2（配置、凭据、日志）"'],
    ['export const SAVED_WORKFLOW_GLOBAL_DIR = ".zcode/workflows";', 'export const SAVED_WORKFLOW_GLOBAL_DIR = ".drora/workflows";'],
    ['posix.join(".zcode", "cli", "log"); archivePrefix: ".zcode/cli/log"', 'posix.join(".drora", "cli", "log"); archivePrefix: ".drora/cli/log"'],
    ['const SEED_MARKER_FILE = ".zcode-bundled-skills-seed.json";', 'const SEED_MARKER_FILE = ".drora-bundled-skills-seed.json";'],
    ['services.zcodeAgentService.x(); createLogger("bootstrap.zcode_protocol")', 'services.droraAgentService.x(); createLogger("bootstrap.drora_protocol")'],
    ['HELPER_BUNDLE_ID = "dev.zcode.cua-helper"; join(appData, "ai.z.zcode", "store.json")', 'HELPER_BUNDLE_ID = "dev.drora.cua-helper"; join(appData, "ai.z.drora", "store.json")'],
    // 项目内目录（台账 79 回到 .drora）
    ['join(workspacePath, ".zcode", "config.json")', 'join(workspacePath, ".drora", "config.json")'],
    ['join(workingDirectory, ".zcode", "agents")', 'join(workingDirectory, ".drora", "agents")'],
    ['resolve(workingDirectory, ".zcode", "config.json")', 'resolve(workingDirectory, ".drora", "config.json")'],
    ['export const SAVED_WORKFLOW_PROJECT_DIR = ".zcode/workflows";', 'export const SAVED_WORKFLOW_PROJECT_DIR = ".drora/workflows";'],
    ['export const WORKFLOW_DRAFTS_DIR = ".zcode/workflow-drafts";', 'export const WORKFLOW_DRAFTS_DIR = ".drora/workflow-drafts";'],
    ['const ZCODE_DIR = ".zcode";', 'const ZCODE_DIR = ".drora";'],
    ['"`.zcode/agents/*.md` frontmatter"', '"`.drora/agents/*.md` frontmatter"'],
    ['basename(configDirectory) === ".zcode"', 'basename(configDirectory) === ".drora"'],
    ['".zcodeignore"', '".droraignore"'],
    ['".zcode-site.json"', '".drora-site.json"'],
    ['join(workspacePath, ".zcode-share")', 'join(workspacePath, ".drora-share")'],
    ['"zcode.json"', '"drora.json"'],
    // 点文件、CSS 类名与 E2E 目录（不以标识符开头）
    ['".zcode-boot-loading__logo-shell"', '".drora-boot-loading__logo-shell"'],
    ['"/.zcode-e2e-home"', '"/.drora-e2e-home"'],
    ['".zcode/workspace-hook-trust-uat-recorder.mjs"', '".drora/workspace-hook-trust-uat-recorder.mjs"'],
    ['/\\.zcode\\//u', '/\\.drora\\//u'],
  ];
  const kept = [
    'window.zcode?.log?.("x")',
    "window?.zcode?.log",
    "(window as DesktopLogBridgeWindow).zcode?.log?.(level, args);",
    "frames[0].zcode",
    "globalThis.zcode",
    "raw._meta.zcode.toolName",
    "meta.zcode",
    "data.zcode.error",
    "engines.data.engines.zcode",
    '"com.zcode/official-mcp-auth"',
    "attributes.zcode.model_attempt.outcome",
    '"application/vnd.zcode.workspace-checkpoint+json"',
    "https://cdn.zcode-ai.com/x",
    '"dev.zcode.app"',
    '".zcode-plugin/plugin.json"',
    "url: `https://${prefix}-${id}.zcode-cn.site`",
    "/^https:\\/\\/tokyo-trip-\\d+\\.zcode-cn\\.site$/",
  ];
  for (const [input, expected] of renamed) assert.equal(transformContent(input), expected, input);
  for (const input of kept) assert.equal(transformContent(input), input, input);
  // 同一行里工作区与用户目录两支都改名
  assert.equal(
    transformContent('workspacePath ? join(baseDir, ".zcode") : join(baseDir, ".zcode", "cli")'),
    'workspacePath ? join(baseDir, ".drora") : join(baseDir, ".drora", "cli")',
  );
  assert.equal(
    transformContent('userConfigDirSegments: [".zcode", "cli"],\n  workspaceConfigDirSegments: [".zcode"],'),
    'userConfigDirSegments: [".drora", "cli"],\n  workspaceConfigDirSegments: [".drora"],',
  );
});

test("负载命名空间与 window.zcode 全局桥保持官方（台账 77）", () => {
  const kept = [
    "const host = window.zcode;",
    "contextBridge.exposeInMainWorld(\"zcode\", {",
    'Object.defineProperty(window, "zcode", { value: runtime.zcode,',
    "_meta: {\n      ...meta,\n      zcode: {",
    'readStringFromNestedRecord(raw, ["_meta", "zcode", "nickname"])',
    'zcode: z.string().regex(ENGINE_RANGE_PATTERN, "engines.zcode must be ^x.y.z or x.y.z")',
    "const required = engines.data.engines.zcode;",
    '"com.zcode/official-mcp-auth"',
    "credentials.zcodejwttoken",
    "type: \"zcode_official\"",
  ];
  for (const input of kept) {
    // ZcodeAliasApi 这类驼峰类型名仍按规则 6 改名，这里只断言裸 zcode 不动
    assert.equal(transformContent(input), input.replace("ZcodeAliasApi", "DroraAliasApi"), input);
  }
  // 内部映射键不受影响，照常改名
  assert.equal(transformContent('zcode: "ZCode"'), 'drora: "Drora"');
});

test("官方 CDN 配置目录保持官方，同主机其它目录与大小写变体照常改名（台账 78 续、台账 79）", () => {
  // docs/force-update-client-config.md：官方 CDN 的对象目录，路径段改名即 404。
  const url = "静态 `https://cdn.zcode-ai.com/zcode/config/default.json`";
  assert.equal(transformContent(url), url);
  // 占位只认这一处：同一主机下的其它目录照常改名。
  assert.equal(transformContent("https://cdn.zcode-ai.com/zcode/other/x.json"), "https://cdn.zcode-ai.com/drora/other/x.json");
  // bootstrap/tests/plugins.test.ts 里工作区配置路径用例的 Windows 大写形态：项目内目录回 .drora（台账 79）后，
  // 被测的 isWorkspacePluginConfigPath 认的是 .drora，夹具跟着改名才自洽。
  const fixture = String.raw`expect(isWorkspacePluginConfigPath("C:\\repo\\.ZCODE\\CONFIG.JSON", "win32")).toBe(true);`;
  assert.equal(
    transformContent(fixture),
    String.raw`expect(isWorkspacePluginConfigPath("C:\\repo\\.DRORA\\CONFIG.JSON", "win32")).toBe(true);`,
  );
});
