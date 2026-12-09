#!/usr/bin/env node
// CUA 引擎 E2E 功能对比（spec：specs/cua-engine-alignment.md §六.4）。
//
// 两边引擎＝官方锚（upstream/zcode-cua-0.6.6.r1-4.2.0.index.js，standalone 可加载；对齐基线 4.2.0，台账 109）与本仓包根 index.js，各自
// createComputerUseRuntime()，接同一个 Helper broker（本仓 dev 产物、私有 socket）——这样比出来的差异只来自引擎。
//
// 分层：
//   L0 不依赖 Helper 的纯函数面（暂未开放：锚不导出内部函数）；
//   L1 只读工具（list_apps / list_windows / get_app_state 与错误路径）——不注入输入、不激活应用、不弹 TCC，用户在场可跑；
//   L2 注入类工具——以 app_ref 调用 MCP type／key（不碰前台焦点），按 HIDIdleTime 空闲守卫，
//      机器有人用时不开跑（--layer L2 --min-idle <分钟> --target-bundle-id <可随便打字的 app>）。
//
// 判级：结果去掉动态字段（时间戳、base64、socket 路径、session id）后逐字段比：MATCH / DIFF（列出字段路径）/ SKIP（原因）。
// TCC 态不一致的场景记 SKIP 不判 DIFF。报告默认写到 out/parity-e2e/report.json。
//
// 用法：node tools/parity-e2e.mjs [--layer L1|L2|all] [--helper-app <.app>] [--official <锚文件>] [--min-idle N]
//       [--target-bundle-id <bundle id>] [--json <文件>]
import { spawn, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

import { coverageSummary as summarizeCoverage, fullCoverage } from "../../zcode-cua-helper/native/reverse/parity/parity-coverage.mjs";

export function coverageSummary(counts, argv, env) {
  return summarizeCoverage("parity-e2e", counts, fullCoverage(argv, env));
}

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const workspaceRoot = resolve(packageRoot, "../..");

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
};
const layer = opt("--layer", "L1");
const helperApp = opt("--helper-app", join(packageRoot, "../zcode-cua-helper/dist-cua-helper/Drora Computer Use.app"));
const officialPath = opt("--official", join(packageRoot, "upstream/zcode-cua-0.6.6.r1-4.2.0.index.js"));
const minIdleMinutes = Number(opt("--min-idle", "10"));
const targetBundleId = opt("--target-bundle-id");
const jsonOut = opt("--json", join(workspaceRoot, "out/parity-e2e/report.json"));

// ---- 空闲守卫（只在 L2） ----
function idleSeconds() {
  const out = execFileSync("/usr/sbin/ioreg", ["-r", "-c", "IOHIDSystem", "-d", "1"], { encoding: "utf8" });
  const m = /"HIDIdleTime"\s*=\s*(\d+)/.exec(out);
  return m ? Number(m[1]) / 1e9 : NaN;
}
const screenLocked = () => {
  try {
    const out = execFileSync("/usr/bin/python3", ["-c", 'import Quartz; print(Quartz.CGSessionCopyCurrentDictionary().get("CGSSessionScreenIsLocked", 0))'], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    return !["0", "False"].includes(out.trim());
  } catch {
    return true; // 无法证明已解锁时不发输入。
  }
};

// ---- 启动 Helper（产品分发 profile 的 dev 产物；逃生旗让未签名的测试进程接入） ----
async function startHelper() {
  const exe = join(helperApp, "Contents", "MacOS", "Drora Computer Use");
  if (!existsSync(exe)) throw new Error(`Helper 产物不存在：${exe}（先按 verify:mac 的口径构建）`);
  const plist = join(helperApp, "Contents", "Info.plist");
  const read = (key) => execFileSync("/usr/bin/plutil", ["-extract", key, "raw", "-o", "-", plist], { encoding: "utf8" }).trim();
  const socketPath = join(tmpdir(), `zcode-cua-helper-${randomUUID().replace(/-/g, "")}.sock`);
  const child = spawn(exe, [
    "--socket", socketPath, "--version", read("CFBundleShortVersionString"),
    "--expected-app-bundle-path", helperApp, "--exit-log", `${socketPath}.exit.log`,
    "--allow-unsigned-launcher-local-dev", "--allow-external-broker-client-local-dev",
  ], { stdio: ["ignore", "pipe", "pipe"] });
  let output = "", spawnError;
  const collect = (d) => { output = (output + d).slice(-16384); };
  child.stdout.on("data", collect);
  child.stderr.on("data", collect);
  child.on("error", (error) => { spawnError = error; });
  const ready = await new Promise((res) => {
    const deadline = Date.now() + 30000;
    const poll = () => {
      if (spawnError || child.exitCode !== null || child.signalCode !== null || Date.now() > deadline) return res(false);
      if (output.includes('"ready":true')) return res(true);
      setTimeout(poll, 150);
    };
    poll();
  });
  if (!ready) {
    child.kill("SIGKILL");
    throw new Error("Helper 未就绪");
  }
  return { child, socketPath, stop: () => { child.kill("SIGTERM"); setTimeout(() => child.exitCode === null && child.kill("SIGKILL"), 800); } };
}

// ---- 结果归一 ----
export function normalize(value) {
  if (Array.isArray(value)) return value.map((v) => normalize(v));
  if (value && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = normalize(v);
    return out;
  }
  if (typeof value === "string") {
    let s = value;
    if (/^[A-Za-z0-9+/=\s]{256,}$/.test(s)) return "<b64>";
    s = s.replace(/\d{4}-\d{2}-\d{2}T[\d:.]+(Z|[+-]\d{2}:\d{2})/g, "<ts>");
    s = s.replace(/session-[0-9a-f-]{36}/g, "<session>");
    s = s.replace(/parity-e2e-(official|ours)/g, "parity-e2e");
    s = s.replace(/\/(private\/)?(tmp|var\/folders)\/\S*?\.sock/g, "<sock>");
    return s;
  }
  return value;
}
/** 逐字段比，返回差异路径列表。 */
export function diffPaths(a, b, path = "$", out = []) {
  if (a === b) return out;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) out.push(`${path}.length`);
    for (let i = 0; i < Math.min(a.length, b.length); i += 1) diffPaths(a[i], b[i], `${path}[${i}]`, out);
    return out;
  }
  if (a && b && typeof a === "object" && typeof b === "object") {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (!(k in a)) out.push(`${path}.${k} (只在本仓)`);
      else if (!(k in b)) out.push(`${path}.${k} (只在官方)`);
      else diffPaths(a[k], b[k], `${path}.${k}`, out);
    }
    return out;
  }
  out.push(path);
  return out;
}

const TCC = /Accessibility not granted|screen recording (is )?not granted|not_authorized|errno 1[0-9]{3}|promptTrust/i;
const failedTool = (value) => value == null || typeof value !== "object" || "thrown" in value || value.isError === true;
export function classifyScenario(out, paths, expectError) {
  const official = JSON.stringify(out.official) ?? "";
  const ours = JSON.stringify(out.ours) ?? "";
  const tccOff = TCC.test(official), tccOurs = TCC.test(ours);
  if (tccOff || tccOurs) {
    return { verdict: "SKIP", skipReason: "授权态阻止预期场景执行" };
  }
  const bad = [out.official, out.ours].some((value) => value == null || failedTool(value) !== Boolean(expectError))
    || (expectError instanceof RegExp && (!expectError.test(official) || !expectError.test(ours)));
  return { verdict: bad || paths.length ? "DIFF" : "MATCH" };
}

const E2E_WORKSPACE = join(tmpdir(), "cua-parity-e2e-workspace");
async function main() {
  const layers = layer === "all" ? ["L1", "L2"] : [layer];
  if (layers.some((id) => !["L1", "L2"].includes(id))) throw new Error(`未知 E2E 层：${layer}`);
  if (!Number.isFinite(minIdleMinutes) || minIdleMinutes < 0) throw new Error("--min-idle 须为非负有限值");
  const report = { startedAt: new Date().toISOString(), results: [] };
  const skip = (label, skipReason) => {
    console.log(`[SKIP] ${label}：${skipReason}`);
    report.results.push({ label, skipReason, verdict: "SKIP" });
  };
  const run = async () => {
    if (layer === "all") skip("L0", "官方锚未导出内部函数");
    if (process.platform !== "darwin" || !existsSync(officialPath)) {
      const reason = process.platform !== "darwin" ? "非 darwin" : "官方锚缺失";
      for (const id of layers) skip(id, reason);
      return;
    }
    const l2Block = () => {
      const idle = idleSeconds(), locked = screenLocked();
      if (!Number.isFinite(idle) || idle < minIdleMinutes * 60 || locked || !targetBundleId) {
        return `需要机器空闲 ≥${minIdleMinutes} 分钟、屏幕解锁且指定 --target-bundle-id（idle=${idle}，locked=${locked}）`;
      }
      return null;
    };
    if (layers.includes("L2")) {
      const reason = l2Block();
      if (reason) {
        skip("L2", reason);
        layers.splice(layers.indexOf("L2"), 1);
      }
    }
    if (!layers.length) return;
    const helper = await startHelper();
    let runtimes;
    report.helperSocket = helper.socketPath;
    try {
      // 官方锚：切段里的 require("express") 在裸 ESM 加载时走全局 require
      const req = createRequire(import.meta.url);
      globalThis.require ??= req;
      const official = await import(resolve(officialPath));
      const ours = await import(join(packageRoot, "index.js"));
      const env = { ...process.env, ZCODE_CUA_PERMISSION_BROKER_SOCKET: helper.socketPath };
      runtimes = {};
      runtimes.official = official.createComputerUseRuntime({ env, brokerSocketPath: helper.socketPath });
      runtimes.ours = ours.createComputerUseRuntime({ env, brokerSocketPath: helper.socketPath });
      const call = async (name, argsObj) => {
        const out = {};
        for (const [side, runtime] of Object.entries(runtimes)) {
          try {
            // 两侧各用自己的会话键（workspaceKey + sessionId）：Helper 按会话键记观察基线，共用会让后跑的一侧
            // 拿到 no_change——那是执行顺序的产物，不是引擎差异。
            out[side] = await runtime.execute({
              toolName: name,
              arguments: argsObj,
              context: { workspaceKey: E2E_WORKSPACE, sessionId: `parity-e2e-${side}` },
            });
          } catch (error) {
            out[side] = { thrown: String(error?.message ?? error) };
          }
        }
        return out;
      };
      const judge = async (label, name, argsObj, expectError = false) => {
        const out = await call(name, argsObj);
        const a = normalize(out.official);
        const b = normalize(out.ours);
        const paths = diffPaths(a, b);
        const { verdict, skipReason } = classifyScenario(out, paths, expectError);
        report.results.push({ label, name, verdict, paths, skipReason, official: a, ours: b });
        console.log(`${verdict.padEnd(6)} ${label}${skipReason ? `  (${skipReason})` : ""}${paths.length ? `\n         ${paths.slice(0, 6).join("；")}${paths.length > 6 ? ` … 共 ${paths.length} 处` : ""}` : ""}`);
        return out;
      };
      if (layers.includes("L1")) {
        console.log(`\n== L1 只读工具（同一个 Helper：${helper.socketPath}）`);
        await judge("list_apps", "list_apps", {});
        await judge("list_windows(Finder)", "list_windows", { app_ref: { bundle_id: "com.apple.finder" } });
        // Helper 的快照基线缓存按 (pid, window) 记、不分会话：两侧先后跑同一窗口，后跑的一侧必然拿到 no_change。
        // 所以「首次观察」用 disable_diffing 两侧都强制整树来比；再比一次普通观察（两侧都是重复观察 → no_change）。
        await judge("get_app_state(Finder, 整树, 无截图)", "get_app_state", { app_ref: { bundle_id: "com.apple.finder" }, include_screenshot: false, disable_diffing: true });
        await judge("get_app_state(Finder, 重复观察)", "get_app_state", { app_ref: { bundle_id: "com.apple.finder" }, include_screenshot: false });
        // 勘误（2026-12-01）：此前这里有一条 `capture_app` 场景——它不是 MCP 工具而是 broker 方法，官方 14 工具面里没有，
        // 两侧都抛 "Unknown Computer Use tool" 才被判 MATCH，并没有真的比到截图。截图能力由下面带 include_screenshot 的
        // get_app_state 两条（整树／重复观察）覆盖。
        await judge("get_app_state(Finder, 带截图)", "get_app_state", { app_ref: { bundle_id: "com.apple.finder" }, include_screenshot: true, disable_diffing: true });
        await judge("get_app_state(Finder, 带截图, 重复观察)", "get_app_state", { app_ref: { bundle_id: "com.apple.finder" }, include_screenshot: true });
        await judge("未知工具名", "no_such_tool", {}, /Unknown Computer Use tool: no_such_tool/);
        await judge("list_windows(不存在的 bundle)", "list_windows", { app_ref: { bundle_id: "dev.example.nonexistent" } }, true);
        await judge("get_app_state(缺 app_ref)", "get_app_state", {}, /app_ref/);
        await judge("list_apps(多余参数)", "list_apps", { unexpected: true }, /unrecognized_keys|Unrecognized key/i);
      }
      if (layers.includes("L2")) {
        const reason = l2Block();
        if (reason) { skip("L2", reason); return; }
        // 只用 app 定向的注入工具：按键/文本发给目标 app（按 bundle id），不依赖也不改变前台焦点。
        // 目标必须是一个可以随便打字的 app（比如空白的 TextEdit 文稿），由调用方用 --target-bundle-id 指定。
        console.log(`\n== L2 注入类（目标 ${targetBundleId}；空闲 ${Math.round(idleSeconds())}s）`);
        const ref = { app_ref: { bundle_id: targetBundleId } };
        // runtime.execute 接受 MCP 工具名。broker 内部方法名会让两侧都在派发前报未知工具。
        await judge("type(drora parity)", "type", { ...ref, text: "drora parity " });
        await judge("key(a)", "key", { ...ref, text: "a" });
        await judge("key(Backspace)", "key", { ...ref, text: "Backspace" });
        await judge("type(空串无动作)", "type", { ...ref, text: "" });
      }
    } finally {
      try { await Promise.all(Object.values(runtimes ?? {}).map((r) => r.dispose())); }
      finally { helper.stop(); }
    }
  };
  try {
    await run();
  } catch (error) {
    report.error = String(error?.message ?? error);
    console.error(report.error);
  }
  if (!report.error && !report.results.length) skip("E2E", "没有执行场景");
  report.finishedAt = new Date().toISOString();
  report.failed = report.results.filter((r) => r.verdict === "DIFF").length;
  const skipped = report.results.filter((r) => r.verdict === "SKIP").length;
  report.summary = coverageSummary({ skipped, diff: report.failed, error: Number(Boolean(report.error)) });
  mkdirSync(dirname(jsonOut), { recursive: true });
  writeFileSync(jsonOut, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`报告：${jsonOut}`);
  console.log(report.summary.line);
  if (report.summary.exitCode) console.log("E2E 功能对比未通过");
  return report.summary.exitCode;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      console.error(error);
      console.log(coverageSummary({ error: 1 }).line);
      process.exitCode = 1;
    },
  );
}
