#!/usr/bin/env node
// e2e-fork-win.cjs —— win CUA fork 链端到端验收（specs/win32-cua-0.6.5-implementation-design.md
// §五 W1 出口判据：fork 链 E2E（RECIPE → argv → socket → authenticate v3 → 工具冒烟）
// ＝ win CUA 复活，三断同修实证。
//
// 链路（镜像切段 ensureWindowsHelperForked 的真实组装）：
//   1. recipe：root=runtime/cua-helper（ZCODE_CUA_DEV_ROOT 同源契约：package.json
//      droraCuaRuntime 指认 entry+addon），command=ELECTRON 宿主 + ELECTRON_RUN_AS_NODE=1；
//   2. argv 契约（官方 :34053-34090）：entry --socket \\.\pipe\<name> --parent-pid <pid>；
//   3. 等控制协议（zcode-cua-windows-dev/v1）IPC transport_ready → ready；
//   4. brokerExchange（@drora/drora-cua/broker）authenticate clientApiVersion=3 + 工具冒烟
//      （broker_info / list_applications）；
//   5. shutdown 控制消息（生产 IPC 通道）→ 子进程退出。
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
const DEFAULT_ELECTRON = path.resolve(
  PKG_DIR,
  "..",
  "..",
  "node_modules",
  "electron",
  "dist",
  "electron.exe",
);
const {
  recordHelperControl,
  shutdownHelper,
  watchHelperExit,
  assertListApplicationsSessionContract,
} = require("../native/reverse/parity/win-parity-isolated-helper.cjs");
// describeError／suiteError 的单一出处（win-parity-isolated-errors.cjs，CommonJS）：入口打印异常、工具自身的
// 结论性报错、helper 的会话契约报错都走同一份登记表（2026-12-12，台账 114 第四轮返修，第四次独立复核第 7 条）。
const {
  describeError,
  suiteError,
} = require("../native/reverse/parity/win-parity-isolated-errors.cjs");

// 官方 fail-closed 文案（src/broker/server/electronNativeBackendTypes.ts 的 FAIL_CLOSED_REASON）取自与被 fork 的 Helper
// 同一份入口文件里的声明，不在工具里另抄一份。取不到就判失败。
function readFailClosedReason(entrySource) {
  const literal = /^var FAIL_CLOSED_REASON = ("(?:[^"\\]|\\.)*");\s*$/m.exec(entrySource)?.[1];
  if (literal === undefined) throw suiteError("入口文件里找不到 FAIL_CLOSED_REASON 的声明");
  return JSON.parse(literal);
}

// 探测脚本：只输出恰好一个 JSON 对象。addon 没有 isInteractiveSession 时输出 {"type":"missing"}；调用抛异常时
// 输出 {"type":"throws"}（不带异常文案）；其余输出 {"type":typeof v,"value":v}。typeof v 不是 "boolean" 时
// value 可能带内容（字符串里可能有路径或界面内容），解析端只认 "boolean"，其它类型一律判探测失败，原文不进日志。
const PROBE_SCRIPT =
  "const a=require(process.argv[1]);" +
  "if(typeof a.isInteractiveSession!=='function'){" +
  "process.stdout.write(JSON.stringify({type:'missing'}));}" +
  "else{let out;try{const v=a.isInteractiveSession();" +
  "out=JSON.stringify({type:typeof v,value:v});}catch{out=JSON.stringify({type:'throws'});}" +
  "process.stdout.write(out);}";

/**
 * 解析探测输出（纯函数，有用例直接断言）。
 * 修复原因（2026-12-12，台账 114 第四轮返修，第四次独立复核第 6 条）：探测脚本原先 String(v) 后只认字面
 * "true"/"false"——addon 返回字符串 "true" 时被当成布尔 true（"false" 同理走非交互分支），返回值的类型
 * 没有参与判定。现在脚本带类型标记输出，解析端只有「恰好一个 JSON 对象、type 是 "boolean"、value 恰为
 * true／false」才算探测成功；宿主输出为空、不是 JSON、多份输出混进 stdout、JSON 数组、缺 value 键，
 * 一律返回 null（探测失败）。
 */
function parseSessionProbe(output) {
  let parsed;
  try {
    parsed = JSON.parse(String(output ?? ""));
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  if (parsed.type !== "boolean") return null;
  return typeof parsed.value === "boolean" ? parsed.value : null;
}

/**
 * 经隔离的 ELECTRON_RUN_AS_NODE=1 子进程读取待测 addon 的 isInteractiveSession()。
 * 本脚本跑在普通 node（ABI 与 Electron 44 产物不同），不能直接 require addon。
 * 返回 true / false；探测失败返回 null（调用方判失败：会话契约无从判定）。
 * 宿主的其它输出（警告、日志）混进 stdout 时 JSON.parse 失败或类型不符 → 判探测失败；
 * 宿主退出非 0、spawn 失败或超时被杀（res.error）时输出不可信 → 直接判探测失败。
 */
function probeInteractiveSession(electronHost, addonPath) {
  const res = spawnSync(electronHost, ["-e", PROBE_SCRIPT, addonPath], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
    encoding: "utf8",
    timeout: 20000,
    windowsHide: true,
  });
  if (res.error || res.status !== 0) return null;
  return parseSessionProbe(res.stdout);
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
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw suiteError("无效的 --timeout-ms");
  const addonArg = argOf("--addon");
  // --ghost-flags：argv 携官方 ghost 双旗（0.6.5 契约 5-6 args 形态）——
  // allowedFlags 过滤后 positional 恒 4，起链应与 4-arg 基线一致。
  const ghostFlags = process.argv.includes("--ghost-flags")
    ? ["--ghost-cursor-overlay", "--disable-multi-cursor-overlay"]
    : [];
  const pkg = JSON.parse(fs.readFileSync(path.join(RUNTIME_ROOT, "package.json"), "utf8"));
  const contract = pkg.droraCuaRuntime && pkg.droraCuaRuntime.windows;
  if (!contract) throw suiteError("runtime package.json 缺 droraCuaRuntime.windows 契约块");
  const entryPath = path.join(RUNTIME_ROOT, contract.entry);
  const defaultRelAddon =
    (contract.nativeAddonsByArch && contract.nativeAddonsByArch[process.arch]) ||
    contract.nativeAddon;
  const addonPath = addonArg ? path.resolve(addonArg) : path.join(RUNTIME_ROOT, defaultRelAddon);
  // 修复原因（2026-12-12，台账 114 第四轮返修，第四次独立复核第 7 条）：缺失检查原先把具体路径插值进异常文案，
  // 入口会原样打进日志——路径可能带用户名。现在各链路件缺什么报什么，路径不进日志。
  for (const [label, p] of [
    ["宿主", command],
    ["入口", entryPath],
    ["addon", addonPath],
  ]) {
    if (!fs.existsSync(p)) throw suiteError(`链路文件缺失：${label}（路径不进日志）`);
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

  step(
    `recipe: command=${path.basename(command)} entry=${contract.entry} addon=${addonPath} v${pkg.version}`,
  );

  // fork：argv 契约 = [entry, (--ghost 双旗…), --socket, pipe, --parent-pid, pid]（positional 恰 4）
  // W10 对齐生产 Host（windowsCuaDevHelperHost.ts:327）：无论是否传 --addon，均显式注入 ZCODE_CUA_HELPER_ADDON；
  // S1 对齐生产 IPC 通道：使用 stdio[3]="ipc" + child.send(shutdown)，不再向不监听的 stdin 写入。
  const child = spawn(
    command,
    [entryPath, ...ghostFlags, "--socket", pipe, "--parent-pid", String(process.pid)],
    {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", ZCODE_CUA_HELPER_ADDON: addonPath },
      stdio: ["ignore", "pipe", "pipe", "ipc"],
      windowsHide: true,
    },
  );
  step(`argv-fork: pid=${child.pid} --socket <pipe> --parent-pid ${process.pid}`);

  const lifecycle = watchHelperExit(child);
  const controlMessages = [];
  child.on("message", (msg) => {
    if (recordHelperControl(controlMessages, msg)) step("control-message: " + msg.type);
  });
  // processRuntime 有 IPC 时只走 process.send。stdout 是日志，不提供第二份控制证据。
  child.stdout.resume();
  child.stderr.resume();

  try {
    const deadline = Date.now() + timeoutMs;
    while (!controlMessages.includes("ready")) {
      if (lifecycle.observed() || controlMessages.includes("error")) {
        throw suiteError("helper 子进程在 ready 前退出或报错");
      }
      if (Date.now() >= deadline) throw suiteError("超时未见 ready 控制消息");
      await sleep(100);
    }
    if (
      !controlMessages.includes("transport_ready") ||
      controlMessages.indexOf("transport_ready") > controlMessages.indexOf("ready")
    ) {
      throw suiteError("未见有序的 transport_ready → ready 控制消息");
    }
    step("socket-ready: transport_ready ✓ ready ✓");

    // —— authenticate v3 + 工具冒烟（brokerExchange 自带 authenticate clientApiVersion=3）——
    // broker 模块已在铸造管道名时导入（见上），此处直接复用。
    const info = await broker.callBrokerMethod({
      socketPath: pipe,
      method: "broker_info",
      params: {},
      timeoutMs: 8000,
    });
    step(
      `authenticate-v3 + broker_info: bundle_id=${info && info.bundle_id} pid=${info && info.pid}`,
    );
    // 修复（W10，CI run 46739641966 后真机 Session 0 复现）：Helper 的 AX 源在非交互会话按官方语义
    // fail-closed（native/win.ts createAxWinReadOnlySource：!native.isInteractiveSession() → null，
    // 还原自官方 0.6.5 win32 entry），此时 list_applications 必然以 FAIL_CLOSED_REASON 拒绝；hosted
    // CI runner 与 SYSTEM 服务态均属此类。工具冒烟按会话形态分流：交互桌面必须返回应用数组，
    // 非交互必须以官方 fail-closed 文案拒绝（不得伪造空树）。
    // 2026-12-12（台账 114 第二轮返修，第二次独立复核查出）：另一半契约原先没有落地——探测明确是 non-interactive
    // 而 list_applications 没有抛异常、返回了数组时，下面照样按「N 个应用」通过。会话契约收进
    // assertListApplicationsSessionContract（纯函数，有用例）。
    // 第三轮返修（第三次独立复核查出）：探测失败时原先按交互口径放行，非交互会话若恰好探测失败，伪造的应用数组
    // 仍能通过；已探明非交互时原先用 includes(前缀) 判断拒绝文案，夹带官方片段的其它异常也会被当成官方拒绝。
    // 现在探测结果先打进日志，探测失败即判失败，拒绝文案必须逐字等于官方文案。
    const interactive = probeInteractiveSession(command, addonPath);
    step(`session-probe: isInteractiveSession=${interactive === null ? "探测失败" : interactive}`);
    const outcome = {};
    try {
      outcome.apps = await broker.callBrokerMethod({
        socketPath: pipe,
        method: "list_applications",
        params: {},
        timeoutMs: 15000,
      });
    } catch (error) {
      outcome.error = error;
    }
    const branch = assertListApplicationsSessionContract(
      interactive,
      outcome,
      readFailClosedReason(fs.readFileSync(entryPath, "utf8")),
    );
    step(
      branch === "non-interactive"
        ? "tool-smoke: list_applications → 非交互会话按官方语义 fail-closed ✓"
        : `tool-smoke: list_applications → ${outcome.apps.length} 个应用`,
    );

    // 等待发送回调和自然退出，避免把断开 IPC 或清理时 kill 记成退出成功。
    const exit = await shutdownHelper(child, lifecycle, 10000);
    step("shutdown: IPC 控制帧");
    step("exit: code=" + exit.code + " signal=" + (exit.signal ?? "none"));
    if (!exit.pass || controlMessages.includes("error")) {
      console.log(
        "__E2E_JSON__" +
          JSON.stringify({ pass: false, exitCode: exit.code, exit, steps, controlMessages }),
      );
      throw suiteError("Helper 未在 IPC shutdown 后自然退出 0");
    }
    console.log(
      "__E2E_JSON__" +
        JSON.stringify({ pass: true, exitCode: exit.code, exit, steps, controlMessages }),
    );
  } finally {
    if (!lifecycle.observed()) child.kill("SIGKILL");
  }
}

// 入口打印异常（2026-12-12，台账 114 第四轮返修，第四次独立复核第 7 条）：工具自己的结论性报错
//（经 suiteError 构造、内部登记的）文案原样；其它异常（broker、IPC、意外的）文案可能带模块路径或管道名，
// 只给种类与文案长度。原先 err && err.message 直传。拆成独立函数供用例直接断言。
function reportFailure(error) {
  console.error("[e2e] FAIL:", describeError(error));
  process.exitCode = 1;
}

// 只为用例导出：s1-parity-native-tools 核对工具读到的官方文案与源码常量一致；会话探测与入口报错口径
// 由 s1-parity-native-fork 直接驱动。
module.exports = {
  readFailClosedReason,
  probeInteractiveSession,
  parseSessionProbe,
  reportFailure,
};

if (require.main === module) {
  main().catch(reportFailure);
}
