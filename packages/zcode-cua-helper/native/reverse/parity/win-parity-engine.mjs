#!/usr/bin/env node
/**
 * Windows CUA 原生插件双独立进程对照引擎（ELECTRON_RUN_AS_NODE=1 隔离宿主）。
 *
 * 设计依据：
 *   Windows 上 SetProcessDpiAwarenessContext、COM 套间（MTA/STA）、WH_MOUSE_LL /
 *   WH_KEYBOARD_LL 钩子、Ghost 窗口类（ZcodeGhostCursorOverlay）与 ProvidedPaste
 *   常驻 Owner 窗均为进程级全局状态。若在同一进程内同时 require 官方与我方两个
 *   ax_native.node，先加载方会抢占进程级资源并污染后加载方（台账 98 实证）。
 *   本引擎分别为官方与我方各自拉起独立的 ELECTRON_RUN_AS_NODE=1 子进程，经
 *   stdin/stdout NDJSON + parity-typed 类型保真编解码驱动逐函数调用与状态序列。
 *
 * 模块同时承担两个角色：
 *   1. 作为 ES Module 被 probe-matrix-win97.mjs 等上层脚本 import（导出
 *      resolveElectronHost、WinParityHost、WinParityEngine、compareCallResults）；
 *   2. 传入 --worker <addonPath> 时作为单 addon 隔离宿主进程运行。
 *
 * W11 探针增量（E2E 深度对照底座，对 97 导出既有用例零行为变更）：
 *   - {$dyn} 进程内动态实参：self pid / 前台窗口 pid / 按映像名查 pid / 最小化窗口 pid /
 *     任务栏·资源管理器窗口采样点，均在隔离宿主进程内、调用发生的那一刻解析，保证官方与
 *     我方两侧拿到的是「同一桌面、同一进程态」的事实值。桌面事实经独立 PowerShell P/Invoke
 *     读取（tasklist + user32/dwmapi），不依赖任何一侧被测 addon——测量仪器不依赖被测对象。
 *   - kind="skipped"：动态实参在当前会话态不可得（如 Session 0 没有 explorer / 前台窗口）时，
 *     两侧同跳过记 MATCH（单边记 PASS），一侧跳过一侧执行记 DIFF；序列中被跳过步骤的
 *     {$step} 引用级联跳过，避免把 undefined 实参的 TypeError 误判成行为差异。
 *   - compareCallResults：顶层对象键集独立成因（object_keys_mismatch）、exactKeys 口径、
 *     值差异给出首个差异路径与两侧类型保真值（firstTypedDiff），拒绝「可见 JSON 相同」式吞差。
 */

import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { createRequire } from "node:module";
import { createInterface } from "node:readline";
import { performance } from "node:perf_hooks";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { ser, deser } from "./parity-typed.mjs";

const execFileP = promisify(execFile);

const SELF_PATH = fileURLToPath(import.meta.url);
const REPO_ROOT = path.resolve(path.dirname(SELF_PATH), "../../../../..");
const DEFAULT_ELECTRON_WIN = path.join(REPO_ROOT, "node_modules", "electron", "dist", "electron.exe");

/**
 * 解析运行 Windows Electron 44.7.0 ABI 原生插件的宿主可执行文件路径。
 * 优先级：显式参数 > PROBE_ELECTRON > ZCODE_ELECTRON_PATH > 仓内 electron.exe > process.execPath。
 */
export function resolveElectronHost(explicitPath) {
  const candidates = [
    explicitPath,
    process.env.PROBE_ELECTRON,
    process.env.ZCODE_ELECTRON_PATH,
    DEFAULT_ELECTRON_WIN,
    process.execPath,
  ].filter(Boolean);
  for (const c of candidates) {
    const resolved = path.resolve(c);
    if (fs.existsSync(resolved)) return resolved;
  }
  return process.execPath;
}

/**
 * 面向 Win32 原生插件调用与断言的递归反序列化器：
 *   macOS 共用的 parity-typed.mjs:93 将 ["big", s] 还原为字符串，会导致 Win32 C++
 *   插件（winAxElementRelease / elementPatternCallAsync / elementValueReadAsync /
 *   setValueReadbackAsync 等）的 IsBigInt() 校验误抛 TypeError。
 *   本函数在不改动 parity-typed.mjs 的前提下将 ["big", s] 还原为真实 BigInt(s)，
 *   并对 arr / obj / map / set / err 递归处理，其余基础类型复用 parity-typed.mjs 的 deser。
 */
export function deserValue(t) {
  if (!Array.isArray(t)) return t;
  switch (t[0]) {
    case "big":
      return BigInt(t[1]);
    case "arr":
      return t[1].map(deserValue);
    case "map":
      return new Map(t[1].map(([k, x]) => [deserValue(k), deserValue(x)]));
    case "set":
      return new Set(t[1].map(deserValue));
    case "err": {
      const e = new Error(t[2]);
      e.name = t[1];
      for (const [k, x] of t[3]) {
        try {
          e[k] = deserValue(x);
        } catch {
          // 忽略只读属性
        }
      }
      return e;
    }
    case "obj": {
      const o = {};
      for (const [k, x] of t[2]) o[k] = deserValue(x);
      return o;
    }
    default:
      return deser(t);
  }
}

// =============================================================================
// 1b. 进程内动态实参与桌面事实（W11 探针；仅在 --worker 进程内惰性求值）
// =============================================================================

// {$dyn} 实参的解析结果只在极短窗口内复用：官方与我方两个隔离进程是先后执行的，
// TTL 取 1.5s 既能让同一次 sequence 内的多个 {$dyn} 共享一份快照，又不至于把过期的桌面状态
// （前台窗口切换、explorer 重启）当成「同一时刻」。
const DYN_TTL_MS = 1500;
const POWERSHELL_EXE = "powershell.exe";
const SKIPPED = Symbol("ax.dyn.skipped");

// 独立桌面事实采集：Windows PowerShell 5.1 内置 CodeDom C# 编译器（C# 5 语法），
// 经 -EncodedCommand 投递，规避 cmd 引号与行尾转义坑。输出单行 JSON。
const PS_FACTS_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
# powershell.exe 默认 DPI 不感知，GetWindowRect 会返回被虚拟化的逻辑坐标（如 2560x1372），
# 而被测 addon 是 Per-Monitor V2（物理坐标 5120x2744）。必须先把自己切成 DPI 感知再采样，
# 否则采样点整体缩放错位（Session 1 冒烟实证：任务栏矩形 0,1324,2560x48 ← 逻辑值）。
$dw = @'
[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
[DllImport("user32.dll")] public static extern int GetSystemMetrics(int n);
[DllImport("user32.dll")] public static extern uint GetDpiForSystem();
'@
Add-Type -Namespace AxProbe -Name Dpi -MemberDefinition $dw
$dpiAwareSet = [AxProbe.Dpi]::SetProcessDPIAware()
$sig = @'
[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
[DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
[DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
[DllImport("user32.dll")] public static extern IntPtr GetWindowLongPtrW(IntPtr h, int idx);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassNameW(IntPtr h, System.Text.StringBuilder sb, int n);
[DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
[DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int s);
public delegate bool EnumProc(IntPtr h, IntPtr l);
public struct RECT { public int L; public int T; public int R; public int B; }
'@
Add-Type -Namespace AxProbe -Name U -MemberDefinition $sig
$rows = New-Object System.Collections.ArrayList
$cb = [AxProbe.U+EnumProc] {
  param([IntPtr]$h, [IntPtr]$l)
  if ([AxProbe.U]::IsWindowVisible($h)) {
    $wpid = [uint32]0
    [void][AxProbe.U]::GetWindowThreadProcessId($h, [ref]$wpid)
    $r = New-Object AxProbe.U+RECT
    [void][AxProbe.U]::GetWindowRect($h, [ref]$r)
    $sb = New-Object System.Text.StringBuilder 256
    [void][AxProbe.U]::GetClassNameW($h, $sb, 256)
    $cloaked = 0
    [void][AxProbe.U]::DwmGetWindowAttribute($h, 14, [ref]$cloaked, 4)
    [void]$rows.Add([pscustomobject]@{
      h = $h.ToInt64(); pid = $wpid; iconic = [bool][AxProbe.U]::IsIconic($h); cls = $sb.ToString()
      x = $r.L; y = $r.T; w = ($r.R - $r.L); hh = ($r.B - $r.T)
      ex = [AxProbe.U]::GetWindowLongPtrW($h, -20).ToInt64(); cloaked = $cloaked
    })
  }
  return $true
}
[void][AxProbe.U]::EnumWindows($cb, [IntPtr]::Zero)
$fgPid = [uint32]0
$fg = [AxProbe.U]::GetForegroundWindow()
if ($fg -ne [IntPtr]::Zero) { [void][AxProbe.U]::GetWindowThreadProcessId($fg, [ref]$fgPid) }
[pscustomobject]@{
  session = [System.Diagnostics.Process]::GetCurrentProcess().SessionId
  fgPid = $fgPid
  dpiAware = $dpiAwareSet
  screenW = [AxProbe.Dpi]::GetSystemMetrics(0)
  screenH = [AxProbe.Dpi]::GetSystemMetrics(1)
  systemDpi = [AxProbe.Dpi]::GetDpiForSystem()
  windows = @($rows)
} | ConvertTo-Json -Compress -Depth 4
`;

async function runPsFacts() {
  const encoded = Buffer.from(PS_FACTS_SCRIPT, "utf16le").toString("base64");
  const { stdout } = await execFileP(
    POWERSHELL_EXE,
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded],
    { timeout: 45000, windowsHide: true, maxBuffer: 16 * 1024 * 1024, encoding: "utf8" },
  );
  const start = stdout.indexOf("{");
  const end = stdout.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error(`powershell facts: no JSON output`);
  const facts = JSON.parse(stdout.slice(start, end + 1));
  if (!facts || !Array.isArray(facts.windows)) throw new Error("powershell facts: malformed JSON");
  return facts;
}

// tasklist CSV 输出形如 "explorer.exe","1352","Console","1","123,456 K"
// （列序：映像名, PID, 会话名, 会话号#, 内存）；INFO: No tasks are running… 之类的提示行不匹配即忽略
async function runTasklistCsv(filter) {
  const { stdout } = await execFileP(
    "tasklist.exe",
    ["/FI", filter, "/FO", "CSV", "/NH"],
    { timeout: 20000, windowsHide: true, encoding: "utf8" },
  );
  const out = [];
  for (const line of stdout.split(/\r?\n/)) {
    const m = line.match(/^"([^"]+)","(\d+)","([^"]*)","(\d*)"/);
    if (m) {
      out.push({ pid: Number(m[2]), image: m[1], sessionName: m[3], sessionId: Number(m[4]) });
    }
  }
  return out;
}

async function runTasklistPids(image) {
  const rows = await runTasklistCsv(`IMAGENAME eq ${image}`);
  return rows.filter((r) => r.image.toLowerCase() === image.toLowerCase());
}

function pointsFromFacts(facts) {
  const pts = {};
  const windows = facts.windows ?? [];
  const tray = windows.find((w) => w.cls === "Shell_TrayWnd" && w.w > 0 && w.hh > 0);
  if (tray) {
    const midY = Math.round(tray.y + tray.hh * 0.5);
    pts.taskbar_left = [Math.round(tray.x + tray.w * 0.12), midY];
    // Win11 任务栏默认居中对齐：几何中心落在「开始 / 搜索 / 任务视图」按钮簇内（搜索框居中，开始按钮在其左侧），
    // 具体落点不保证是开始按钮本身——taskbar_sweep 以 1/48 宽度逐点扫过整条任务栏，必然覆盖开始按钮与系统托盘
    pts.taskbar_center = [Math.round(tray.x + tray.w * 0.5), midY];
    pts.taskbar_start = [Math.round(tray.x + tray.w * 0.44), midY];
    pts.taskbar_right = [Math.round(tray.x + tray.w * 0.94), midY];
    pts.taskbar_sweep = [];
    for (let i = 0; i < 24; i += 1) {
      pts.taskbar_sweep.push([Math.round(tray.x + (tray.w * (i + 0.5)) / 24), midY]);
    }
  }
  const cab = windows.find(
    (w) => w.cls === "CabinetWClass" && !w.iconic && !w.cloaked && (w.ex & 0x80) === 0 && w.w > 200,
  );
  if (cab) {
    // 窗口内纵向偏移按逻辑像素书写再乘系统缩放（systemDpi/96），200% 缩放的真机与 100% 环境落在同一 UI 部件上
    const scale = (facts.systemDpi ?? 96) / 96;
    const px = (fx, logicalDy) => [
      Math.round(cab.x + cab.w * fx),
      Math.round(cab.y + logicalDy * scale),
    ];
    pts.explorer_window = [Math.round(cab.x + cab.w * 0.6), Math.round(cab.y + cab.hh * 0.55)];
    pts.explorer_nav = [Math.round(cab.x + cab.w * 0.1), Math.round(cab.y + cab.hh * 0.55)];
    pts.explorer_address = px(0.5, 50);
    // Win11 资源管理器命令栏是 WinUI CommandBar（ControlType 50040，官方映射 "AppBar"）。
    // 真机探索实证（5120x2744@200%）：官方在 (0.05w, 逻辑 y 50/70) 与 (0.35w, 逻辑 y 110/130) 返回 "AppBar"。
    pts.explorer_commandbar = px(0.35, 120);
    pts.explorer_appbar_left = px(0.05, 60);
    pts.explorer_grid = [];
    const cols = [0.05, 0.2, 0.35, 0.5, 0.65, 0.8, 0.95];
    for (const logicalDy of [10, 30, 50, 70, 90, 110, 130, 150]) {
      for (const fx of cols) pts.explorer_grid.push(px(fx, logicalDy));
    }
  }
  return pts;
}

// 采样点（任务栏 / 资源管理器窗口矩形）属于「准静态」桌面事实：一次采样序列里几十个点共用一份
// 快照即可，否则每点各起一次 PowerShell（约 2s）会让一轮采样退化成分钟级。
const DYN_STATIC_TTL_MS = 60000;

function createDynResolver() {
  let factsAt = 0;
  let facts = null;
  let staticAt = 0;
  let staticFacts = null;
  let points = {};
  const pidCache = new Map();
  let selfSession;

  // 当前进程的会话号：直接读 tasklist 里自己那一行（进程生命周期内恒定，只查一次），
  // 不依赖 PowerShell；拿不到时退回桌面事实里的 session，仍拿不到则返回 null。
  async function getSelfSession() {
    if (selfSession !== undefined) return selfSession;
    selfSession = null;
    try {
      const me = (await runTasklistCsv(`PID eq ${process.pid}`)).find((r) => r.pid === process.pid);
      if (me && Number.isFinite(me.sessionId)) selfSession = me.sessionId;
    } catch {
      selfSession = null;
    }
    if (selfSession === null) {
      try {
        const f = await getFacts();
        if (typeof f.session === "number") selfSession = f.session;
      } catch {
        selfSession = null;
      }
    }
    return selfSession;
  }

  async function loadFacts() {
    const f = await runPsFacts();
    factsAt = Date.now();
    facts = f;
    if (!staticFacts || Date.now() - staticAt >= DYN_STATIC_TTL_MS) {
      staticFacts = f;
      staticAt = factsAt;
      points = pointsFromFacts(f);
    }
    return f;
  }

  async function getFacts() {
    if (facts && Date.now() - factsAt < DYN_TTL_MS) return facts;
    return loadFacts();
  }

  async function getPoints() {
    if (points && staticFacts && Date.now() - staticAt < DYN_STATIC_TTL_MS) return points;
    await loadFacts();
    return points;
  }

  // 按映像名取 pid。默认语义是「仅取与当前进程同一会话的实例」且过滤是严格的：
  // Session 0 下 tasklist 仍会列出 Session 1 的 explorer，但那扇窗口不属于当前会话桌面，
  // 把跨会话 pid 当成「可达」会把不可达误判成可达——同会话无实例（或拿不到自己的会话号）时返回空 → SKIPPED。
  // 只有显式带 crossSession:true 的调用才取全部会话的实例，专用于验证「跨会话 pid 的隔离」
  // （如 Session 0 下 applicationInfo(explorer) 必须为 null、processExecutablePath(explorer) 仍可查询）。
  async function pidsOf(image, { crossSession = false } = {}) {
    const key = `${image.toLowerCase()}@${crossSession ? "any" : "self"}`;
    const hit = pidCache.get(key);
    if (hit && Date.now() - hit.at < DYN_TTL_MS) return hit.list;
    let list = [];
    try {
      list = await runTasklistPids(image);
    } catch {
      list = [];
    }
    if (!crossSession) {
      const session = await getSelfSession();
      list = session === null ? [] : list.filter((p) => p.sessionId === session);
    }
    pidCache.set(key, { at: Date.now(), list });
    return list;
  }

  return async function resolveDyn(arg) {
    switch (arg.$dyn) {
      case "self_pid":
        return process.pid;
      case "pid_of": {
        const list = await pidsOf(String(arg.image), { crossSession: arg.crossSession === true });
        return list.length > 0 ? list[0].pid : SKIPPED;
      }
      case "fg_pid": {
        const f = await getFacts();
        return f.fgPid > 0 ? f.fgPid : SKIPPED;
      }
      case "minimized_pid": {
        const f = await getFacts();
        const w = (f.windows ?? []).find(
          (x) => x.iconic && !x.cloaked && (x.ex & 0x80) === 0 && x.cls !== "Shell_TrayWnd",
        );
        return w && w.pid > 0 ? w.pid : SKIPPED;
      }
      case "point": {
        const pts = await getPoints();
        const entry = pts[String(arg.at)];
        if (!entry) return SKIPPED;
        // taskbar_sweep 之类是点列表，用 index 取点；单点是 [x, y]
        const p = Array.isArray(entry[0]) ? entry[Number(arg.index) ?? 0] : entry;
        if (!p) return SKIPPED;
        return arg.axis === "y" ? p[1] : p[0];
      }
      case "ptr_token": {
        // 把某一步返回的元素指针（BigInt）格式化成官方降级 ref 形态 ptr:%d:%p，用于验证「活跃指针的 ptr: token」
        // 在两侧的解析口径（格式规则见 formatPtrToken）
        const steps = arg.stepResults ?? [];
        const raw = arg.from !== undefined ? rawStepValue(arg.from, steps) : undefined;
        const owner = arg.pidFrom !== undefined ? rawStepValue(arg.pidFrom, steps) : undefined;
        const n = typeof raw === "bigint" ? raw : typeof raw === "number" ? BigInt(raw) : null;
        if (n === null || n <= 0n) return SKIPPED;
        const pid = typeof owner === "number" && owner > 0 ? owner : process.pid;
        return formatPtrToken(pid, n, arg.style);
      }
      case "no_generation": {
        // 去掉 ref 尾部的 :generation:N，验证不带代数的 rt: token 是否仍可解析
        const raw = arg.from !== undefined ? rawStepValue(arg.from, arg.stepResults ?? []) : undefined;
        if (typeof raw !== "string" || raw.length === 0) return SKIPPED;
        return raw.replace(/:generation:\d+$/, "");
      }
      default:
        throw new Error(`unknown $dyn: ${String(arg.$dyn)}`);
    }
  };
}

/**
 * 官方降级 ref `ptr:%d:%p` 的书写规则。%p 必须按 MSVC 实际产出书写：x64/arm64 下为 16 位大写十六进制
 * 零填充、无 0x 前缀（如 ptr:1352:0000018F4A2B3C40）。带 0x 的写法不是官方形态——它会被我方 hex 校验
 * 直接拒绝，从而掩盖「按指针反查命中活跃元素」的问题。style="0x" 仅供另立用例甄别两侧对非规范 token
 * 的处理，不是默认值。
 */
export function formatPtrToken(pid, pointer, style = "msvc") {
  const n = typeof pointer === "bigint" ? pointer : BigInt(pointer);
  if (n <= 0n) throw new RangeError("pointer must be positive");
  const p = Number.isInteger(pid) && pid > 0 ? pid : process.pid;
  return style === "0x" ? `ptr:${p}:0x${n.toString(16)}` : `ptr:${p}:${n.toString(16).toUpperCase().padStart(16, "0")}`;
}

function isDynArg(a) {
  return Boolean(a) && typeof a === "object" && !Array.isArray(a) && typeof a.$dyn === "string";
}

// {$step, $path} 引用 → 前序步骤返回值的原始 JS 值（BigInt 仍是 BigInt）；引用了被跳过步骤时返回 SKIPPED 哨兵
function rawStepValue(ref, stepResults) {
  let cur = stepResults[ref.$step];
  if (cur === SKIPPED) return SKIPPED;
  if (ref.$path) {
    for (const seg of String(ref.$path).split(".")) {
      if (cur == null) return undefined;
      cur = cur[seg];
    }
  }
  return cur;
}

// sequence/call 实参中需要原样透传给 worker 的描述符（{$step} 引用与 {$dyn} 动态实参）
export function isPassthroughArg(a) {
  return (
    Boolean(a) &&
    typeof a === "object" &&
    !Array.isArray(a) &&
    (typeof a.$step === "number" || typeof a.$dyn === "string")
  );
}

function skippedResult(reason, t0) {
  return {
    ok: true,
    kind: "skipped",
    reason: `dyn_unavailable:${reason}`,
    value: ["skipped"],
    ms: t0 === undefined ? 0 : Math.round((performance.now() - t0) * 10) / 10,
  };
}

// =============================================================================
// 1. Worker 子进程模式（ELECTRON_RUN_AS_NODE=1 <electron> win-parity-engine.mjs --worker <addon>）
// =============================================================================

function runWorkerMode(addonPath) {
  const resolvedAddon = path.resolve(addonPath);
  const out = (msg) => process.stdout.write(JSON.stringify(msg) + "\n");
  const elapsed = (t0) => Math.round((performance.now() - t0) * 10) / 10;
  const resolveDyn = createDynResolver();

  let addon;
  try {
    const req = createRequire(import.meta.url);
    addon = req(resolvedAddon);
  } catch (err) {
    out({
      type: "boot_error",
      error: String(err?.message ?? err),
      stack: String(err?.stack ?? "").slice(0, 600),
    });
    process.exit(2);
  }

  process.on("unhandledRejection", (err) => {
    process.stderr.write(`[win-parity-worker] unhandledRejection: ${String(err?.message ?? err).slice(0, 240)}\n`);
  });
  process.on("uncaughtException", (err) => {
    process.stderr.write(`[win-parity-worker] uncaughtException: ${String(err?.stack ?? err).slice(0, 400)}\n`);
  });

  function invokeMethod(method, rawArgs, asyncCapMs) {
    return new Promise((resolve) => {
      const fn = addon[method];
      if (typeof fn !== "function") {
        resolve({
          ok: true,
          missing: true,
          kind: "missing",
          value: ["missing"],
          ms: 0,
        });
        return;
      }
      const args = (rawArgs ?? []).map(deserValue);
      const t0 = performance.now();
      let ret;
      try {
        ret = fn.apply(addon, args);
      } catch (err) {
        resolve({
          ok: true,
          kind: "sync_throw",
          thrown: ser(err),
          ms: elapsed(t0),
        });
        return;
      }
      if (ret && typeof ret.then === "function") {
        let settled = false;
        const done = (payload) => {
          if (settled) return;
          settled = true;
          resolve(payload);
        };
        const timer = setTimeout(() => {
          done({
            ok: true,
            kind: "promise_pending",
            value: ["pending"],
            ms: asyncCapMs,
          });
        }, asyncCapMs);
        ret.then(
          (v) => {
            clearTimeout(timer);
            done({
              ok: true,
              kind: "promise_resolved",
              value: ser(v),
              ms: elapsed(t0),
            });
          },
          (err) => {
            clearTimeout(timer);
            done({
              ok: true,
              kind: "promise_rejected",
              thrown: ser(err),
              ms: elapsed(t0),
            });
          },
        );
        return;
      }
      resolve({
        ok: true,
        kind: "sync_return",
        value: ser(ret),
        ms: elapsed(t0),
      });
    });
  }

  // 支持在同一进程内按步引用前序调用结果的微型状态序列（如 beginProvidedPaste -> mark -> await -> finish
  // 或 elementAtPoint -> winAxElementFromToken -> elementValueReadAsync -> winAxElementRelease）。
  function resolveRefArg(arg, stepResults) {
    if (arg && typeof arg === "object" && !Array.isArray(arg) && typeof arg.$step === "number") {
      const cur = rawStepValue(arg, stepResults);
      return cur === SKIPPED ? SKIPPED : ser(cur);
    }
    return arg;
  }

  // 单步执行：先解析 {$step} 引用，再在调用发生的那一刻解析 {$dyn} 动态实参。
  // 任一实参不可得 → 本步 skipped（引用了 skipped 步骤的 {$step} 级联 skipped）。
  async function invokeStep(method, rawArgs, asyncCapMs, stepResults = []) {
    const t0 = performance.now();
    const args = [];
    for (const raw of rawArgs ?? []) {
      if (isDynArg(raw)) {
        // {$dyn} 可引用前序步骤（from: {$step}），引用目标被跳过时同样级联跳过
        if (raw.from && typeof raw.from === "object" && typeof raw.from.$step === "number") {
          if (rawStepValue(raw.from, stepResults) === SKIPPED) return skippedResult(`cascade(step=${raw.from.$step})`, t0);
        }
        let value;
        try {
          value = await resolveDyn({ ...raw, stepResults });
        } catch (err) {
          process.stderr.write(`[win-parity-worker] $dyn ${raw.$dyn} failed: ${String(err?.message ?? err).slice(0, 200)}\n`);
          return skippedResult(`${raw.$dyn}(${String(err?.message ?? err).slice(0, 120)})`, t0);
        }
        if (value === SKIPPED) {
          return skippedResult(`${raw.$dyn}${raw.at ? `:${raw.at}` : ""}${raw.image ? `:${raw.image}` : ""}`, t0);
        }
        args.push(ser(value));
        continue;
      }
      const arg = resolveRefArg(raw, stepResults);
      if (arg === SKIPPED) return skippedResult(`cascade(step=${raw.$step})`, t0);
      args.push(arg);
    }
    return invokeMethod(method, args, asyncCapMs);
  }

  // 落稳轮询（step.settle = { path, equals, minMs, intervalMs, maxMs }）：按 intervalMs 重复调用同一步，直到
  // 返回值在 path 上的子值严格等于 equals 才采信，上限 maxMs。
  // 修复（W17 终验第 1 轮）：此前「等命令异步生效」靠固定次数的全屏截图充当等待，截图耗时随显示几何变化
  //（3024x1898 下两次不足 0.6s），W16 就绪态的 ±2px 落位不变量在官方与我方各失败过一次。Ghost 覆盖窗的
  // UI 线程空闲时 250ms 才消费一拍命令，缓动落位最长约 1.3s——等待必须是「读到落稳」而不是「等够固定时间」。
  // minMs：接受 equals 之前至少等满该时长，避免读到「命令尚未被 UI 线程消费」的入队前旧状态；轮询期间
  // 一旦观察到过未落稳的值（sawUnsettled），之后再次等于 equals 即可立即接受。
  async function settleStep(reinvoke, first, settle) {
    if (!first || first.ok === false || first.kind === "skipped" || first.kind === "crashed" || first.kind === "timeout") {
      return first;
    }
    const dotPath = String(settle.path ?? "").split(".").filter(Boolean);
    const read = (res) => {
      if (!res || res.value === undefined) return undefined;
      let cur = deserValue(res.value);
      for (const seg of dotPath) {
        if (cur == null) return undefined;
        cur = cur[seg];
      }
      return cur;
    };
    const intervalMs = Math.max(10, Number(settle.intervalMs) || 100);
    const minMs = Math.max(0, Number(settle.minMs) || 0);
    const maxMs = Math.max(minMs + intervalMs, Number(settle.maxMs) || 5000);
    const startedAt = performance.now();
    let res = first;
    let value = read(res);
    let sawUnsettled = value !== settle.equals;
    let polls = 1;
    while (!(value === settle.equals && (sawUnsettled || performance.now() - startedAt >= minMs))) {
      if (performance.now() - startedAt >= maxMs) break;
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
      res = await reinvoke();
      polls += 1;
      if (!res || res.ok === false || res.kind === "skipped" || res.kind === "crashed" || res.kind === "timeout") break;
      value = read(res);
      if (value !== settle.equals) sawUnsettled = true;
    }
    return { ...res, settle: { polls, waitedMs: Math.round(performance.now() - startedAt), settled: value === settle.equals } };
  }

  async function runSequence(steps, defaultCapMs) {
    const results = [];
    const rawValues = [];
    for (const step of steps) {
      const invoke = () => invokeStep(step.method, step.args ?? [], step.asyncCapMs ?? defaultCapMs, rawValues);
      const res = step.settle ? await settleStep(invoke, await invoke(), step.settle) : await invoke();
      results.push({ label: step.label ?? step.method, method: step.method, ...res });
      if (res.kind === "skipped") rawValues.push(SKIPPED);
      else rawValues.push(res.value !== undefined ? deserValue(res.value) : undefined);
    }
    return results;
  }

  // 独立桌面事实（不含任何被测 addon 的返回值）：供探针把「会话态」原样写进基线 JSON，
  // 使 Session 1 与 Session 0 两份报告的上下文可被事后核对。
  async function collectFacts() {
    const summary = { pid: process.pid, arch: process.arch };
    try {
      const [facts, explorer, frameHost] = await Promise.all([
        runPsFacts(),
        runTasklistPids("explorer.exe"),
        runTasklistPids("ApplicationFrameHost.exe"),
      ]);
      const windows = facts.windows ?? [];
      const tray = windows.find((w) => w.cls === "Shell_TrayWnd");
      const cabinets = windows.filter((w) => w.cls === "CabinetWClass" && !w.cloaked);
      Object.assign(summary, {
        ok: true,
        session: facts.session,
        fgPid: facts.fgPid,
        dpiAware: facts.dpiAware,
        screen: [facts.screenW, facts.screenH],
        systemDpi: facts.systemDpi,
        visibleWindowCount: windows.length,
        iconicWindowCount: windows.filter((w) => w.iconic && !w.cloaked && (w.ex & 0x80) === 0).length,
        taskbar: tray ? { x: tray.x, y: tray.y, width: tray.w, height: tray.hh } : null,
        explorerWindows: cabinets.slice(0, 4).map((w) => ({ hwnd: w.h, pid: w.pid, x: w.x, y: w.y, width: w.w, height: w.hh })),
        explorerPids: explorer.map((p) => ({ pid: p.pid, sessionId: p.sessionId })),
        applicationFrameHostPids: frameHost.map((p) => ({ pid: p.pid, sessionId: p.sessionId })),
        points: pointsFromFacts(facts),
      });
    } catch (err) {
      Object.assign(summary, { ok: false, error: String(err?.message ?? err).slice(0, 240) });
    }
    return summary;
  }

  // ready 附带宿主运行时版本：探针报告据此留痕「官方与我方是否跑在同一个宿主 / 同一 Node ABI 上」
  out({
    type: "ready",
    pid: process.pid,
    arch: process.arch,
    addon: resolvedAddon,
    node: process.versions.node,
    electron: process.versions.electron ?? null,
  });

  const rl = createInterface({ input: process.stdin });
  rl.on("line", async (line) => {
    if (!line.trim()) return;
    let req;
    try {
      req = JSON.parse(line);
    } catch {
      process.stderr.write("[win-parity-worker] invalid JSON request\n");
      return;
    }
    const { id, op } = req;
    if (op === "ping") {
      out({ id, ok: true, pid: process.pid });
      return;
    }
    if (op === "keys") {
      const rawKeys = Object.keys(addon);
      const types = {};
      for (const k of rawKeys) types[k] = typeof addon[k];
      out({ id, ok: true, keys: rawKeys, sortedKeys: [...rawKeys].sort(), types });
      return;
    }
    if (op === "facts") {
      out({ id, ...(await collectFacts()) });
      return;
    }
    if (op === "call") {
      const res = await invokeStep(req.method, req.args ?? [], req.asyncCapMs ?? 5000, []);
      out({ id, ...res });
      return;
    }
    if (op === "sequence") {
      const results = await runSequence(req.steps ?? [], req.asyncCapMs ?? 5000);
      out({ id, ok: true, steps: results });
      return;
    }
    if (op === "shutdown") {
      out({ id, ok: true });
      process.exit(0);
    }
    out({ id, ok: false, error: `unknown op: ${String(op)}` });
  });
}

// =============================================================================
// 2. Host 进程代理（父进程管理单个 ELECTRON_RUN_AS_NODE=1 隔离宿主）
// =============================================================================

// worker 启动（Electron 冷启动 + addon 模块初始化）在 Prism x64 仿真 + 真机有负载时可能远超一次调用的预算，
// 启动超时单独给 60s（W11 Session 1 首跑实证：夹具刚打开资源管理器窗口时 15s 启动超时误报 FATAL）
const BOOT_TIMEOUT_MS = 60000;

export class WinParityHost {
  constructor({ label, addonPath, electronPath, env = {}, defaultTimeoutMs = 15000, bootTimeoutMs = BOOT_TIMEOUT_MS }) {
    this.label = label;
    this.addonPath = path.resolve(addonPath);
    this.electronPath = resolveElectronHost(electronPath);
    this.extraEnv = env;
    this.defaultTimeoutMs = defaultTimeoutMs;
    this.bootTimeoutMs = bootTimeoutMs;
    this.child = null;
    this.reqId = 0;
    this.pending = new Map();
    this.stderrTail = "";
    this.ready = false;
    this.bootError = null;
    this.workerInfo = null;
  }

  async start() {
    if (this.child && this.ready) return;
    if (!fs.existsSync(this.addonPath)) {
      throw new Error(`[${this.label}] addon 不存在: ${this.addonPath}`);
    }
    this.stderrTail = "";
    this.bootError = null;
    this.ready = false;

    const child = spawn(this.electronPath, [SELF_PATH, "--worker", this.addonPath], {
      env: {
        ...process.env,
        ...this.extraEnv,
        ELECTRON_RUN_AS_NODE: "1",
      },
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    this.child = child;

    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => {
      this.stderrTail += chunk;
      if (this.stderrTail.length > 4000) this.stderrTail = this.stderrTail.slice(-4000);
    });

    await new Promise((resolve, reject) => {
      const bootTimer = setTimeout(() => {
        this.close();
        reject(new Error(`[${this.label}] worker 启动超时(${this.bootTimeoutMs}ms); stderr=${this.stderrTail.slice(-400)}`));
      }, this.bootTimeoutMs);

      let buf = "";
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (chunk) => {
        buf += chunk;
        let idx;
        while ((idx = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, idx).trim();
          buf = buf.slice(idx + 1);
          if (!line) continue;
          let msg;
          try {
            msg = JSON.parse(line);
          } catch {
            continue;
          }
          if (!this.ready) {
            if (msg.type === "ready") {
              this.ready = true;
              this.workerInfo = msg;
              clearTimeout(bootTimer);
              resolve();
              continue;
            }
            if (msg.type === "boot_error") {
              this.bootError = msg.error;
              clearTimeout(bootTimer);
              reject(new Error(`[${this.label}] addon 加载失败: ${msg.error}`));
              continue;
            }
          }
          if (typeof msg.id === "number") {
            const waiter = this.pending.get(msg.id);
            if (waiter) {
              this.pending.delete(msg.id);
              clearTimeout(waiter.timer);
              waiter.resolve(msg);
            }
          }
        }
      });

      child.once("exit", (code, signal) => {
        const reason = `worker exited (code=${code}, signal=${signal ?? "none"})`;
        if (!this.ready) {
          clearTimeout(bootTimer);
          reject(new Error(`[${this.label}] ${reason}; stderr=${this.stderrTail.slice(-400)}`));
        }
        this.ready = false;
        this.child = null;
        for (const [id, waiter] of this.pending.entries()) {
          clearTimeout(waiter.timer);
          waiter.resolve({
            id,
            ok: false,
            crashed: true,
            kind: "crashed",
            error: reason,
            stderr: this.stderrTail.slice(-400),
          });
        }
        this.pending.clear();
      });
    });
  }

  async _send(payload, timeoutMs = this.defaultTimeoutMs) {
    if (!this.child || !this.ready) {
      await this.start();
    }
    const id = ++this.reqId;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        resolve({
          id,
          ok: false,
          timeout: true,
          kind: "timeout",
          error: `host timeout after ${timeoutMs}ms`,
        });
      }, timeoutMs);
      this.pending.set(id, { resolve, timer });
      try {
        this.child.stdin.write(JSON.stringify({ id, ...payload }) + "\n");
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        resolve({
          id,
          ok: false,
          crashed: true,
          kind: "crashed",
          error: String(err?.message ?? err),
        });
      }
    });
  }

  async ping() {
    return this._send({ op: "ping" }, 5000);
  }

  async keys() {
    return this._send({ op: "keys" }, 5000);
  }

  async facts() {
    return this._send({ op: "facts" }, 60000);
  }

  async call(method, args = [], opts = {}) {
    const asyncCapMs = opts.asyncCapMs ?? 5000;
    const timeoutMs = opts.timeoutMs ?? Math.max(asyncCapMs + 3000, this.defaultTimeoutMs);
    const res = await this._send(
      { op: "call", method, args: args.map((a) => (isPassthroughArg(a) ? a : ser(a))), asyncCapMs },
      timeoutMs,
    );
    if (res.timeout || res.crashed) {
      await this.restart().catch(() => {});
    }
    return res;
  }

  async sequence(steps, opts = {}) {
    const asyncCapMs = opts.asyncCapMs ?? 5000;
    // 落稳轮询步（step.settle）最长额外占用 maxMs，计入整段超时，避免轮询未结束先被控制器判超时。
    const settleMs = steps.reduce((sum, s) => sum + (s.settle ? Math.max(0, Number(s.settle.maxMs) || 5000) : 0), 0);
    const timeoutMs = opts.timeoutMs ?? Math.max(steps.length * asyncCapMs + settleMs + 5000, this.defaultTimeoutMs);
    const encodedSteps = steps.map((s) => ({
      label: s.label,
      method: s.method,
      asyncCapMs: s.asyncCapMs,
      args: (s.args ?? []).map((a) => (isPassthroughArg(a) ? a : ser(a))),
      ...(s.settle ? { settle: { path: s.settle.path, equals: s.settle.equals, minMs: s.settle.minMs, intervalMs: s.settle.intervalMs, maxMs: s.settle.maxMs } } : {}),
    }));
    const res = await this._send({ op: "sequence", steps: encodedSteps, asyncCapMs }, timeoutMs);
    if (res.timeout || res.crashed) {
      await this.restart().catch(() => {});
    }
    return res;
  }

  async restart() {
    await this.close();
    await this.start();
  }

  async close() {
    const child = this.child;
    this.child = null;
    this.ready = false;
    for (const waiter of this.pending.values()) {
      clearTimeout(waiter.timer);
    }
    this.pending.clear();
    if (!child) return;
    try {
      child.stdin.write(JSON.stringify({ id: ++this.reqId, op: "shutdown" }) + "\n");
    } catch {
      // ignore
    }
    await new Promise((resolve) => {
      const t = setTimeout(() => {
        try {
          child.kill("SIGKILL");
        } catch {
          // ignore
        }
        resolve();
      }, 1000);
      child.once("exit", () => {
        clearTimeout(t);
        resolve();
      });
    });
  }
}

// =============================================================================
// 3. 双端对照引擎（同时管理 orig + rebuilt 两个隔离进程，或单端 rebuilt）
// =============================================================================

export class WinParityEngine {
  constructor({ mode = "diff", origPath, rebuiltPath, electronPath, env = {}, defaultTimeoutMs = 15000 }) {
    this.mode = mode;
    this.origPath = origPath ? path.resolve(origPath) : null;
    this.rebuiltPath = path.resolve(rebuiltPath);
    this.electronPath = resolveElectronHost(electronPath);
    this.env = env;
    this.defaultTimeoutMs = defaultTimeoutMs;
    this.origHost =
      mode === "diff"
        ? new WinParityHost({
            label: "official",
            addonPath: this.origPath,
            electronPath: this.electronPath,
            env,
            defaultTimeoutMs,
          })
        : null;
    this.rebuiltHost = new WinParityHost({
      label: "rebuilt",
      addonPath: this.rebuiltPath,
      electronPath: this.electronPath,
      env,
      defaultTimeoutMs,
    });
  }

  async start() {
    if (this.origHost) await this.origHost.start();
    await this.rebuiltHost.start();
  }

  async keys() {
    const orig = this.origHost ? await this.origHost.keys() : null;
    const rebuilt = await this.rebuiltHost.keys();
    return { orig, rebuilt };
  }

  async call(method, args = [], opts = {}) {
    if (opts.fresh) {
      return this.freshCall(method, args, opts);
    }
    const orig = this.origHost ? await this.origHost.call(method, args, opts) : null;
    const rebuilt = await this.rebuiltHost.call(method, args, opts);
    return { orig, rebuilt };
  }

  /**
   * 为进程级一次性状态（如 dpiAwarenessInfo / startupError / ghostInit）拉起一次性干净子进程，
   * 彻底杜绝前序用例遗留状态污染。
   */
  async freshCall(method, args = [], opts = {}) {
    return this.freshSequence([{ method, args, asyncCapMs: opts.asyncCapMs }], opts);
  }

  /**
   * 在一次性干净子进程里执行多步序列（官方与我方各一个新进程，先后执行）。
   * 用于「模块加载即定型」的状态：子进程隔离口径是主判据，常驻宿主里的复测只作旁证。
   */
  async freshSequence(steps = [], opts = {}) {
    const runOne = async (label, addonPath) => {
      const host = new WinParityHost({
        label: `${label}-fresh`,
        addonPath,
        electronPath: this.electronPath,
        env: { ...this.env, ...(opts.env ?? {}) },
        defaultTimeoutMs: opts.timeoutMs ?? this.defaultTimeoutMs,
      });
      try {
        await host.start();
        const res = await host.sequence(steps, opts);
        if (steps.length === 1 && res.ok && Array.isArray(res.steps)) {
          // 单步调用保持与常驻 host.call 完全相同的单结果形态（既有 fresh 用例的报告结构不变）
          return res.steps[0];
        }
        return res;
      } catch (err) {
        return { ok: false, crashed: true, kind: "crashed", error: String(err?.message ?? err) };
      } finally {
        await host.close();
      }
    };
    const orig = this.origHost ? await runOne("official", this.origPath) : null;
    const rebuilt = await runOne("rebuilt", this.rebuiltPath) ?? { ok: false, crashed: true, kind: "crashed", error: "no_result" };
    return { orig, rebuilt };
  }

  async facts() {
    const orig = this.origHost ? await this.origHost.facts() : null;
    const rebuilt = await this.rebuiltHost.facts();
    return { orig, rebuilt };
  }

  async sequence(steps, opts = {}) {
    const orig = this.origHost ? await this.origHost.sequence(steps, opts) : null;
    const rebuilt = await this.rebuiltHost.sequence(steps, opts);
    return { orig, rebuilt };
  }

  async close() {
    if (this.origHost) await this.origHost.close();
    await this.rebuiltHost.close();
  }
}

// =============================================================================
// 4. 类型保真比对器（输出明确 MATCH / DIFF 原因，拒绝模糊吞差）
// =============================================================================

export function summarizeTyped(t) {
  if (!Array.isArray(t)) return String(t);
  switch (t[0]) {
    case "u":
      return "undefined";
    case "n":
      return "null";
    case "b":
      return String(t[1]);
    case "num":
      return String(t[1]);
    case "str":
      return JSON.stringify(t[1].length > 80 ? t[1].slice(0, 77) + "..." : t[1]);
    case "big":
      return `${t[1]}n`;
    case "buf":
      return `Buffer(${Math.floor((t[1].length * 3) / 4)})`;
    case "err":
      return `${t[1]}: ${t[2]}`;
    case "arr":
      return `Array(${t[1].length})`;
    case "obj": {
      const keys = t[2].map(([k]) => k);
      const preview = keys.slice(0, 6).join(",");
      return `{${preview}${keys.length > 6 ? `,+${keys.length - 6}` : ""}}`;
    }
    case "missing":
      return "<MISSING>";
    case "pending":
      return "<PENDING>";
    default:
      return JSON.stringify(t).slice(0, 80);
  }
}

export function summarizeCallResult(res) {
  if (!res) return "<none>";
  if (res.kind === "missing") return "MISSING_EXPORT";
  if (res.kind === "crashed") return `CRASHED(${res.error ?? "exit"})`;
  if (res.kind === "timeout") return `TIMEOUT(${res.error ?? ""})`;
  if (res.kind === "skipped") return `SKIPPED(${res.reason ?? ""})`;
  if (res.kind === "sync_throw") return `THROW(${summarizeTyped(res.thrown)})`;
  if (res.kind === "promise_rejected") return `REJECT(${summarizeTyped(res.thrown)})`;
  if (res.kind === "promise_pending") return `PENDING(${res.ms}ms)`;
  if (res.kind === "promise_resolved") return `Promise<${summarizeTyped(res.value)}>`;
  return summarizeTyped(res.value);
}

function typedTag(t) {
  return Array.isArray(t) ? t[0] : typeof t;
}

// 顶层对象的键集（Object.keys 顺序保存在 typed 树里；比较时排序后逐键）
export function topLevelKeys(t) {
  return Array.isArray(t) && t[0] === "obj" ? t[2].map(([k]) => k) : null;
}

// 调用态白名单。no_result / undefined 之类不是合法调用态：两侧同为无效态时值都是 undefined，
// 若放行到值比较会因 JSON.stringify(undefined) 相等而判 match:true（双份 bootError 报告对比的假绿）。
const VALID_RESULT_KINDS = new Set([
  "sync_return",
  "sync_throw",
  "promise_resolved",
  "promise_rejected",
  "promise_pending",
  "missing",
  "crashed",
  "timeout",
  "skipped",
]);

/**
 * 类型保真的首差异定位：沿两棵 typed 树同路径下探，收集「类型标签不同 / 长度不同 / 键只在一侧 /
 * 同标签不同载荷」的差异点（上限 limit 条）。返回 [{path, orig, rebuilt}]。
 * 为什么要它：旧比较器对值差异只给 `{ok,axError}` 对 `{ok,axError}` 这种可见摘要，
 * 「可见 JSON 相同但类型保真不等」的差异（undefined 值键、null vs ""、false vs 0）无从甄别。
 */
export function firstTypedDiff(a, b, path = "$", out = [], limit = 6) {
  // typed 树是纯 JSON 载荷，结构相等即 JSON 文本相等（数组不能用 === 判等）
  if (a === b || JSON.stringify(a) === JSON.stringify(b)) return out;
  if (out.length >= limit) return out;
  const ta = typedTag(a);
  const tb = typedTag(b);
  if (ta !== tb) {
    out.push({ path, orig: a, rebuilt: b });
    return out;
  }
  if (ta === "arr") {
    if (a[1].length !== b[1].length) {
      out.push({ path: `${path}.length`, orig: a[1].length, rebuilt: b[1].length });
    }
    const n = Math.min(a[1].length, b[1].length);
    for (let i = 0; i < n && out.length < limit; i += 1) {
      firstTypedDiff(a[1][i], b[1][i], `${path}[${i}]`, out, limit);
    }
    return out;
  }
  if (ta === "obj") {
    const ea = new Map(a[2]);
    const eb = new Map(b[2]);
    const missing = [];
    const extra = [];
    for (const [k, v] of a[2]) {
      if (!eb.has(k)) missing.push(k);
    }
    for (const [k, v] of b[2]) {
      if (!ea.has(k)) extra.push(k);
    }
    if (missing.length || extra.length) {
      out.push({
        path,
        orig: `{${a[2].map(([k]) => k).join(",")}}`,
        rebuilt: `{${b[2].map(([k]) => k).join(",")}}`,
        origOnlyKeys: missing,
        rebuiltOnlyKeys: extra,
      });
    }
    for (const [k, v] of a[2]) {
      if (out.length >= limit) break;
      if (eb.has(k)) firstTypedDiff(v, eb.get(k), `${path}.${k}`, out, limit);
    }
    return out;
  }
  if (ta === "buf") {
    out.push({ path, orig: `Buffer(${Buffer.from(a[1], "base64").length})`, rebuilt: `Buffer(${Buffer.from(b[1], "base64").length})` });
    return out;
  }
  out.push({ path, orig: a, rebuilt: b });
  return out;
}

function briefTyped(t, max = 160) {
  const s = Array.isArray(t) ? JSON.stringify(t) : String(t);
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

export function formatTypedDiffs(diffs) {
  return (diffs ?? [])
    .map((d) => {
      const keys =
        d.origOnlyKeys || d.rebuiltOnlyKeys
          ? ` keys(orig_only=[${(d.origOnlyKeys ?? []).join(",")}], rebuilt_only=[${(d.rebuiltOnlyKeys ?? []).join(",")}])`
          : "";
      return `${d.path}: orig=${briefTyped(d.orig)} rebuilt=${briefTyped(d.rebuilt)}${keys}`;
    })
    .join(" | ");
}

function normalizeTyped(t, opts, observe, at = "$", depth = 0) {
  if (!Array.isArray(t)) return t;
  const tag = t[0];
  if (tag === "buf" && opts.shapeOnlyBuffer) {
    // 原来连字节长度也归一成常量，截短的截图会被当成等价。
    observe?.(at, "buffer", t);
    return ["buf_len", Buffer.from(t[1], "base64").length];
  }
  if (tag === "big" && opts.normalizeBigInt) {
    observe?.(at, "bigint", t);
    return ["big", "<bigint>"];
  }
  if (tag === "str") {
    let s = t[1];
    if (opts.normalizeDynamicStrings && (at === "$" || at.endsWith(".ref")) &&
      /^(?:ptr:\d+:(?:0x)?[\da-f]+|rt:\d+:[\d-]+)(?::generation:\d+)?$/iu.test(s)) {
      s = s.replace(/:generation:\d+$/, ":generation:<n>");
      // ref 内的 PID 仍是同一机器上的元素属主，只有地址与进程内代数可放开。
      s = s.replace(/^(ptr:\d+:)(?:0x)?[0-9a-fA-F]+(?=:generation:<n>$|$)/, "$1<ptr>");
      if (s !== t[1]) observe?.(at, "string", t);
    }
    return ["str", s];
  }
  if (tag === "arr") {
    if (opts.shapeOnlyArray) {
      observe?.(at, "array", t);
      const sample = t[1].length > 0 ? normalizeTyped(t[1][0], opts, observe, `${at}[0]`, depth + 1) : null;
      return ["arr_shape", t[1].length > 0 ? "nonempty" : "empty", sample];
    }
    return ["arr", t[1].map((item, i) => normalizeTyped(item, opts, observe, `${at}[${i}]`, depth + 1))];
  }
  if (tag === "obj") {
    // exactKeys 口径：仅列出的顶层键逐值精确比对，其余顶层键只比类型标签（volatile）。
    // 用于 UIA 元素这类「role 必须逐字一致、ref/title/bounds 随进程与时刻变化」的返回对象。
    const exactOnly = depth === 0 && Array.isArray(opts.exactKeys) ? new Set(opts.exactKeys) : null;
    const entries = t[2]
      .map(([k, v]) => {
        if (opts.volatileKeys?.has(k) || (exactOnly && !exactOnly.has(k))) {
          observe?.(`${at}.${k}`, opts.volatileKeys?.has(k) ? "key" : "exact", v, k);
          return [k, ["volatile", Array.isArray(v) ? v[0] : typeof v]];
        }
        return [k, normalizeTyped(v, opts, observe, `${at}.${k}`, depth + 1)];
      })
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return ["obj", t[1], entries];
  }
  return t;
}

// 键集差异的结构化记录：消费方（探针 / 报告）据此打印明细，不必再从原因串里反解
function keySetDiffRecord(ok, rk) {
  return [
    {
      path: "$",
      orig: { keys: ok },
      rebuilt: { keys: rk },
      origOnlyKeys: ok.filter((k) => !rk.includes(k)),
      rebuiltOnlyKeys: rk.filter((k) => !ok.includes(k)),
    },
  ];
}

function keySetDiffReason(ok, rk) {
  const oOnly = ok.filter((k) => !rk.includes(k));
  const rOnly = rk.filter((k) => !ok.includes(k));
  if (!oOnly.length && !rOnly.length) return null;
  return `object_keys_mismatch (orig_only=[${oOnly.join(",")}], rebuilt_only=[${rOnly.join(",")}]; orig_keys={${ok.join(",")}} rebuilt_keys={${rk.join(",")}})`;
}

export function compareCallResults(origRes, rebuiltRes, opts = {}) {
  // volatileKeys 允许以数组书写（规范化为 Set），避免 .has 不存在时把整轮矩阵打成 FATAL
  if (Array.isArray(opts.volatileKeys)) opts = { ...opts, volatileKeys: new Set(opts.volatileKeys) };
  if (!origRes || !rebuiltRes) {
    return { match: false, reason: "missing_result" };
  }
  if (origRes.kind === "missing" || rebuiltRes.kind === "missing") {
    if (origRes.kind === rebuiltRes.kind) return { match: true, reason: "both_missing" };
    return { match: false, reason: `export_presence_mismatch (orig=${origRes.kind}, rebuilt=${rebuiltRes.kind})` };
  }
  if (origRes.kind === "crashed" || rebuiltRes.kind === "crashed") {
    return { match: false, reason: `host_crashed (orig=${origRes.kind}, rebuilt=${rebuiltRes.kind}; ${origRes.error ?? ""} | ${rebuiltRes.error ?? ""})` };
  }
  if (origRes.kind === "timeout" || rebuiltRes.kind === "timeout") {
    return { match: false, reason: `host_timeout (orig=${origRes.kind}, rebuilt=${rebuiltRes.kind})` };
  }
  // 动态实参在同一会话态下两侧都不可得 → 同跳过（未验证，不计入 MATCH 也不计入 DIFF）；
  // 一侧可得一侧不可得 → 会话态或进程态分歧，记 DIFF 并附结构化 diffs。
  // 修复依据（W11 验收第 1 轮）：此前 both_skipped 返回 match:true，会把环境缺失导致的未验证用例
  // （如无 ApplicationFrameHost.exe）谎报为 MATCH；改为三态 match:null + skipped:true。
  if (origRes.kind === "skipped" || rebuiltRes.kind === "skipped") {
    if (origRes.kind === rebuiltRes.kind) {
      return { match: null, skipped: true, reason: `both_skipped (${origRes.reason ?? ""})` };
    }
    return {
      match: false,
      skipped: false,
      reason: `skipped_mismatch (orig=${origRes.kind}:${origRes.reason ?? ""}, rebuilt=${rebuiltRes.kind}:${rebuiltRes.reason ?? ""})`,
      diffs: [
        {
          path: "$",
          orig: { kind: origRes.kind, reason: origRes.reason ?? null },
          rebuilt: { kind: rebuiltRes.kind, reason: rebuiltRes.reason ?? null },
        },
      ],
    };
  }
  // 无效调用态（no_result / 缺失 kind 等）一律不判 match，哪怕两侧「同样无效」
  if (!VALID_RESULT_KINDS.has(origRes.kind) || !VALID_RESULT_KINDS.has(rebuiltRes.kind)) {
    return {
      match: false,
      reason: `invalid_result_kind (orig=${String(origRes.kind)}, rebuilt=${String(rebuiltRes.kind)})`,
      diffs: [
        {
          path: "$",
          orig: { kind: origRes.kind ?? null, error: origRes.error ?? null },
          rebuilt: { kind: rebuiltRes.kind ?? null, error: rebuiltRes.error ?? null },
        },
      ],
    };
  }
  // 同步 vs Promise 返回形态必须 100% 一致（蓝图红线：如 holdKeyGlobalAsync 必须返回 Promise）
  if (origRes.kind !== rebuiltRes.kind) {
    return {
      match: false,
      reason: `return_kind_mismatch (orig=${origRes.kind}, rebuilt=${rebuiltRes.kind})`,
      diffs: [{ path: "$", orig: { kind: origRes.kind }, rebuilt: { kind: rebuiltRes.kind } }],
    };
  }
  if (origRes.kind === "sync_throw" || origRes.kind === "promise_rejected") {
    const oe = origRes.thrown;
    const re = rebuiltRes.thrown;
    const oName = Array.isArray(oe) && oe[0] === "err" ? oe[1] : String(oe);
    const rName = Array.isArray(re) && re[0] === "err" ? re[1] : String(re);
    const oMsg = Array.isArray(oe) && oe[0] === "err" ? oe[2] : "";
    const rMsg = Array.isArray(re) && re[0] === "err" ? re[2] : "";
    if (oName !== rName) {
      return {
        match: false,
        reason: `error_type_mismatch (orig=${oName}, rebuilt=${rName})`,
        diffs: [{ path: "$.name", orig: oName, rebuilt: rName }],
      };
    }
    if (oMsg !== rMsg) {
      return {
        match: false,
        reason: `error_message_mismatch (orig=${JSON.stringify(oMsg)}, rebuilt=${JSON.stringify(rMsg)})`,
        diffs: [{ path: "$.message", orig: oMsg, rebuilt: rMsg }],
      };
    }
    return { match: true, reason: "match" };
  }

  if (opts.compareMode === "type_only") {
    opts.recordMask?.("official", "$", "type", origRes.value);
    opts.recordMask?.("rebuilt", "$", "type", rebuiltRes.value);
    const ot = Array.isArray(origRes.value) ? origRes.value[0] : typeof origRes.value;
    const rt = Array.isArray(rebuiltRes.value) ? rebuiltRes.value[0] : typeof rebuiltRes.value;
    if (ot !== rt) {
      return {
        match: false,
        reason: `value_type_mismatch (orig=${ot}, rebuilt=${rt})`,
        diffs: [{ path: "$", orig: ot, rebuilt: rt }],
      };
    }
    return { match: true, reason: "match(type)" };
  }

  if (opts.compareMode === "keys_only") {
    const ok = topLevelKeys(origRes.value);
    const rk = topLevelKeys(rebuiltRes.value);
    if (!ok || !rk) {
      const exact = JSON.stringify(origRes.value) === JSON.stringify(rebuiltRes.value);
      return exact
        ? { match: true, reason: "match" }
        : {
            match: false,
            reason: `value_mismatch (orig=${summarizeTyped(origRes.value)}, rebuilt=${summarizeTyped(rebuiltRes.value)})`,
            diffs: firstTypedDiff(origRes.value, rebuiltRes.value),
          };
    }
    opts.recordMask?.("official", "$", "keys", origRes.value);
    opts.recordMask?.("rebuilt", "$", "keys", rebuiltRes.value);
    const keyReason = keySetDiffReason(ok, rk);
    if (keyReason) return { match: false, reason: keyReason, diffs: keySetDiffRecord(ok, rk) };
    return { match: true, reason: "match(keys)" };
  }

  // 顶层对象键集独立成因：键只在一侧出现（含被 JSON.stringify 丢弃的 undefined 值键）时，
  // 旧口径只会给出「值不等」，无法区分「键集不同」与「同键集下值不同」。
  {
    const ok = topLevelKeys(origRes.value);
    const rk = topLevelKeys(rebuiltRes.value);
    if (ok && rk) {
      const keyReason = keySetDiffReason(ok, rk);
      if (keyReason) return { match: false, reason: keyReason, diffs: keySetDiffRecord(ok, rk) };
    }
  }

  const observe = (side) => opts.recordMask?.bind(null, side);
  const normOrig = normalizeTyped(origRes.value, opts, observe("official"));
  const normRebuilt = normalizeTyped(rebuiltRes.value, opts, observe("rebuilt"));
  if (JSON.stringify(normOrig) !== JSON.stringify(normRebuilt)) {
    const diffs = firstTypedDiff(normOrig, normRebuilt);
    return {
      match: false,
      reason: `value_mismatch (${formatTypedDiffs(diffs)})`,
      diffs,
    };
  }
  return { match: true, reason: "match" };
}

// 若以 --worker 启动，则进入隔离宿主循环
const workerIdx = process.argv.indexOf("--worker");
if (workerIdx >= 0) {
  const addonArg = process.argv[workerIdx + 1];
  if (!addonArg) {
    process.stderr.write("usage: win-parity-engine.mjs --worker <addonPath>\n");
    process.exit(2);
  }
  runWorkerMode(addonArg);
}
