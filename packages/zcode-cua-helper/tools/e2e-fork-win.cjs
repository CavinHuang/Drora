#!/usr/bin/env node
// e2e-fork-win.cjs —— win CUA fork 链端到端验收（specs/win32-cua-0.6.5-implementation-design.md
// §五 W1 出口判据：fork 链 E2E（RECIPE → argv → socket → authenticate v3 → 工具冒烟）
// ＝ win CUA 复活，三断同修实证。
//
// 链路（镜像切段 ensureWindowsHelperForked 的真实组装）：
//   1. recipe：root=runtime/cua-helper（ZCODE_CUA_DEV_ROOT 同源契约：package.json
//      droraCuaRuntime 指认 entry+addon），command=ELECTRON 宿主 + ELECTRON_RUN_AS_NODE=1；
//   2. argv 契约（官方 :34053-34090）：entry --socket \\.\pipe\<name> --parent-pid <pid>；
//   3. 等控制协议（zcode-cua-windows-dev/v1）stdout 行 transport_ready → ready；
//   4. brokerExchange（@drora/drora-cua/broker）authenticate clientApiVersion=3 + 工具冒烟
//      （broker_info / list_applications）；
//   5. shutdown 控制消息（stdin JSON 行，无 IPC 通道时的控制面）→ 子进程退出。
//
// 用法（packages/zcode-cua-helper/ 下）：
//   node tools/e2e-fork-win.cjs [--addon <path>] [--command <electron.exe>] [--timeout-ms 60000] [--ghost-flags]
// 缺省 command=../../node_modules/electron/dist/electron.exe（desktop 44.7.0 宿主同源）。
// 缺省 addon=contract.nativeAddonsByArch?.[process.arch] ?? contract.nativeAddon，并无论是否传 --addon
// 均显式注入 ZCODE_CUA_HELPER_ADDON（与生产 Host windowsCuaDevHelperHost.ts:327 保持同源）。

"use strict";

const { spawn, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const TOOL_DIR = __dirname;
const PKG_DIR = path.resolve(TOOL_DIR, "..");
const RUNTIME_ROOT = path.join(PKG_DIR, "runtime", "cua-helper");
const DEFAULT_ELECTRON = path.resolve(PKG_DIR, "..", "..", "node_modules", "electron", "dist", "electron.exe");
const CONTROL_PROTOCOL = "zcode-cua-windows-dev/v1";
// 官方 fail-closed 文案前缀（src/broker/server/electronNativeBackendTypes.ts FAIL_CLOSED_REASON 的起首句）。
const FAIL_CLOSED_REASON_PREFIX =
  "requires a native AX/CGEvent backend that is not implemented in the Electron backend yet";

/**
 * 经隔离的 ELECTRON_RUN_AS_NODE=1 子进程读取待测 addon 的 isInteractiveSession()。
 * 本脚本跑在普通 node（ABI 与 Electron 44 产物不同），不能直接 require addon。
 * 返回 true / false；探测失败返回 null（调用方按交互口径从严）。
 */
function probeInteractiveSession(electronHost, addonPath) {
  const script =
    "const a=require(process.argv[1]);" +
    "process.stdout.write(typeof a.isInteractiveSession==='function'?String(a.isInteractiveSession()):'unknown');";
  const res = spawnSync(electronHost, ["-e", script, addonPath], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
    encoding: "utf8",
    timeout: 20000,
    windowsHide: true,
  });
  const out = (res.stdout || "").trim();
  if (res.status !== 0 || (out !== "true" && out !== "false")) return null;
  return out === "true";
}

function argOf(name) {
  const prefix = `${name}=`;
  for (let i = 2; i < process.argv.length; i += 1) {
    const a = process.argv[i];
    if (a === name) return process.argv[i + 1];
    if (a.startsWith(prefix)) return a.slice(prefix.length);
  }
  return undefined;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const command = argOf("--command") || DEFAULT_ELECTRON;
  const timeoutMs = Number(argOf("--timeout-ms") || 60000);
  const addonArg = argOf("--addon");
  // --ghost-flags：argv 携官方 ghost 双旗（0.6.5 契约 5-6 args 形态）——
  // allowedFlags 过滤后 positional 恒 4，起链应与 4-arg 基线一致。
  const ghostFlags = process.argv.includes("--ghost-flags")
    ? ["--ghost-cursor-overlay", "--disable-multi-cursor-overlay"] : [];
  const pkg = JSON.parse(fs.readFileSync(path.join(RUNTIME_ROOT, "package.json"), "utf8"));
  const contract = pkg.droraCuaRuntime && pkg.droraCuaRuntime.windows;
  if (!contract) throw new Error("runtime package.json 缺 droraCuaRuntime.windows 契约块");
  const entryPath = path.join(RUNTIME_ROOT, contract.entry);
  const defaultRelAddon =
    (contract.nativeAddonsByArch && contract.nativeAddonsByArch[process.arch]) ||
    contract.nativeAddon;
  const addonPath = addonArg
    ? path.resolve(addonArg)
    : path.join(RUNTIME_ROOT, defaultRelAddon);
  for (const p of [command, entryPath, addonPath]) {
    if (!fs.existsSync(p)) throw new Error(`链路文件缺失: ${p}`);
  }
  // 修复（W10，CI run 46739641966 x64 轨实证 "refusing broker pipe outside zcode-cua-helper
  // namespace"）：此前自拼 \\.\pipe\drora-cua-e2e-<8 位 UUID>，而引擎 broker 客户端在 connect 后
  // 先做管道命名空间预检（permission-broker-client.ts:182 WINDOWS_NAMED_PIPE_PATTERN 只放行
  // \\.\pipe\zcode-cua-helper-<hex8+|default>，属还原的官方安全契约，不可放宽）。
  // 改用引擎公共出口的 mintBrokerSocketPath（单一出处铸造同命名空间的 16 位 hex 管道名）。
  const broker = await import("@drora/drora-cua/broker");
  const pipe = broker.mintBrokerSocketPath();
  const steps = [];
  const step = (name, detail) => {
    steps.push({ name });
    console.log(`[e2e] ${name}${detail !== undefined ? " — " + detail : ""}`);
  };

  step(`recipe: command=${path.basename(command)} entry=${contract.entry} addon=${addonPath} v${pkg.version}`);

  // fork：argv 契约 = [entry, (--ghost 双旗…), --socket, pipe, --parent-pid, pid]（positional 恰 4）
  // W10 对齐生产 Host（windowsCuaDevHelperHost.ts:327）：无论是否传 --addon，均显式注入 ZCODE_CUA_HELPER_ADDON；
  // S1 对齐生产 IPC 通道：使用 stdio[3]="ipc" + child.send(shutdown)，不再向不监听的 stdin 写入。
  const child = spawn(command, [entryPath, ...ghostFlags, "--socket", pipe, "--parent-pid", String(process.pid)], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", ZCODE_CUA_HELPER_ADDON: addonPath },
    stdio: ["ignore", "pipe", "pipe", "ipc"],
    windowsHide: true,
  });
  step(`argv-fork: pid=${child.pid} --socket <pipe> --parent-pid ${process.pid}`);

  let stdoutBuf = "";
  let stderrBuf = "";
  const controlMessages = [];
  const recordControl = (msg) => {
    if (msg && msg.protocol === CONTROL_PROTOCOL && typeof msg.type === "string") {
      controlMessages.push(msg.type);
      step(`control-message: ${msg.type}`);
    }
  };
  child.on("message", recordControl);
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    stdoutBuf += chunk;
    let idx;
    while ((idx = stdoutBuf.indexOf("\n")) >= 0) {
      const line = stdoutBuf.slice(0, idx).trim();
      stdoutBuf = stdoutBuf.slice(idx + 1);
      if (!line) continue;
      try {
        recordControl(JSON.parse(line));
      } catch { /* 非 JSON 行忽略（普通日志） */ }
    }
  });
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk) => {
    stderrBuf += chunk;
    if (stderrBuf.length > 8000) stderrBuf = stderrBuf.slice(-8000);
  });
  const exited = new Promise((resolve) => child.on("exit", (code, signal) => resolve({ code, signal })));

  const deadline = Date.now() + timeoutMs;
  const fail = async (msg) => {
    child.kill("SIGKILL");
    throw new Error(`${msg}（控制消息: ${controlMessages.join(",") || "无"}；stderr 尾部: ${stderrBuf.slice(-500)}）`);
  };

  // —— 等 ready 控制消息（transport_ready → ready；defer 面在 transport_ready 后加载 addon）——
  while (!controlMessages.includes("ready") && Date.now() < deadline) {
    if (child.exitCode !== null) {
      await fail("helper 子进程提前退出");
    }
    await sleep(100);
  }
  if (!controlMessages.includes("transport_ready")) await fail("未见 transport_ready 控制消息");
  if (!controlMessages.includes("ready")) await fail("超时未见 ready 控制消息");
  step("socket-ready: transport_ready ✓ ready ✓");

  // —— authenticate v3 + 工具冒烟（brokerExchange 自带 authenticate clientApiVersion=3）——
  // broker 模块已在铸造管道名时导入（见上），此处直接复用。
  const info = await broker.callBrokerMethod({ socketPath: pipe, method: "broker_info", params: {}, timeoutMs: 8000 });
  step(`authenticate-v3 + broker_info: bundle_id=${info && info.bundle_id} pid=${info && info.pid}`);
  // 修复（W10，CI run 46739641966 后真机 Session 0 复现）：Helper 的 AX 源在非交互会话按官方语义
  // fail-closed（native/win.ts createAxWinReadOnlySource：!native.isInteractiveSession() → null，
  // 还原自官方 0.6.5 win32 entry），此时 list_applications 必然以 FAIL_CLOSED_REASON 拒绝；hosted
  // CI runner 与 SYSTEM 服务态均属此类。工具冒烟按会话形态分流：交互桌面必须返回应用数组，
  // 非交互必须以官方 fail-closed 文案拒绝（不得伪造空树），探测失败则按交互口径从严。
  const interactive = probeInteractiveSession(command, addonPath);
  let apps;
  try {
    apps = await broker.callBrokerMethod({ socketPath: pipe, method: "list_applications", params: {}, timeoutMs: 15000 });
  } catch (error) {
    const message = String(error && error.message ? error.message : error);
    if (interactive === false && message.includes(FAIL_CLOSED_REASON_PREFIX)) {
      step("tool-smoke: list_applications → 非交互会话按官方语义 fail-closed ✓");
      apps = undefined;
    } else {
      throw error;
    }
  }
  if (apps !== undefined) {
    if (!Array.isArray(apps)) throw new Error(`list_applications 未返回数组：${JSON.stringify(apps).slice(0, 120)}`);
    step(`tool-smoke: list_applications → ${apps.length} 个应用`);
  }

  // —— shutdown 控制消息（生产 IPC 通道）→ 断言自然退出且 exit.code === 0 ——
  child.send({ protocol: CONTROL_PROTOCOL, type: "shutdown" });
  step("shutdown: 已经 IPC 发送 shutdown 控制消息");
  const exit = await Promise.race([exited, sleep(10000).then(() => null)]);
  if (!exit) {
    child.kill("SIGKILL");
    throw new Error("exit: 发送 IPC shutdown 后 10s 内未自然退出，已 kill");
  }
  step(`exit: code=${exit.code} signal=${exit.signal ?? "none"}`);
  if (exit.code !== 0) {
    throw new Error(`exit: 期望退出码 0，实际 code=${exit.code} signal=${exit.signal ?? "none"}`);
  }

  console.log("__E2E_JSON__" + JSON.stringify({ pass: true, exitCode: exit.code, steps, controlMessages }));
  process.exit(0);
}

main().catch((err) => {
  console.error("[e2e] FAIL:", err && err.message);
  process.exit(1);
});
