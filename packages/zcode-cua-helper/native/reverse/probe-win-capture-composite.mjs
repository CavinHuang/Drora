#!/usr/bin/env node
/**
 * W12 专项真机双端对照探针：WGC 截屏 / 复合截图弹窗合成 / UWP 图标异步管线
 * （probe-win-capture-composite.mjs）。
 *
 * 口径：同一台真机、同一交互会话（Session 1）、同一组夹具窗口（记事本 / 右键菜单弹窗 / 设置
 * ApplicationFrameHost 宿主窗 / 资源管理器窗），先后在两个完全隔离的 ELECTRON_RUN_AS_NODE=1 进程里
 * 驱动官方 4.0.0 ax_native 与我方 ax_native_win，逐值比对返回结构、逐像素比对合成结果。
 * 官方与我方不能同进程共载（台账 98 实证：进程级 COM / 窗口类 / 钩子互污），故「同时」指同一桌面、
 * 同一夹具、同一秒级窗口内先后执行；两侧各自重新采集夹具事实，夹具几何在两侧之间漂移即判 SETUP_FAILED。
 *
 * 测量仪器不依赖被测对象：桌面事实（窗口类 / 矩形 / 扩展框 / TOPMOST / cloaked / 可执行路径）、键盘鼠标注入、
 * 夹具启停全部由独立的 PowerShell P/Invoke 常驻工具进程完成；事件循环心跳在隔离宿主进程内以 5ms 定时器采样。
 *
 * 场景（对应蓝图 W12 验收脚本 1–4 与任务书 2 ①–⑤）：
 *   S1 concurrent-capture   并发 3 路 captureMonitorPngAsync + 3 路 captureWindowPngVerifiedAsync 期间 5ms 心跳
 *                           测主线程最大延迟与同步占用（验证真 AsyncWorker 不再同步阻塞 ~600ms）
 *   S2 composite-popup      记事本 + 右键菜单弹窗（#32768）：返回结构（ok/width/height/bounds/captured/gaps）两侧
 *                           逐值相等；解码 PNG 验证弹窗区真实像素合成（与无弹窗基线对比、与单独抓取的弹窗逐像素
 *                           对齐，最佳偏移必须为 (0,0)）
 *   S3 composite-drift      菜单仍开着时故意传错 popup bounds / popup pid，以及关闭弹窗后再调用，
 *                           比对 gaps / target_changed 行为
 *   S4 composite-matrix     纯参数矩阵：非法参数、缺失 expectedCanonicalBundleId、popups > 64、64 个伪 popup、
 *                           真实窗口 + 空 popups 等
 *   S5 boundary-errors      monitor 全边界 / 子区域 / 非法边界 / 过大尺寸（too_large）、verified 抓窗的错误
 *                           pid / bundle / bounds、legacy captureWindowImage
 *   S6 icon-*               applicationIconPngAsync(pid, wid)：普通 Win32（记事本 / 资源管理器）与 UWP 宿主
 *                           （ApplicationFrameHost.exe + ApplicationFrameWindow）均返回合法 PNG（签名 + 32×32），
 *                           像素与官方一致，且不阻塞主线程
 *   S7 status-probe         isScreenCaptureSupported / screenCaptureStatus（无参 / 多参）与 screenCaptureProbeWindows
 *                           （完整键集、无名窗 title === null、TOPMOST layer）对独立事实复核
 *
 * 用法（Windows 交互会话内；驱动进程与两个隔离宿主都以 --electron 指定的 ZCode.exe 以 node 模式运行）：
 *   <ZCode.exe> probe-win-capture-composite.mjs --orig <官方.node> --rebuilt <我方.node> --electron <ZCode.exe>
 *        --out <report.json> [--only <regex>] [--dump-png] [--op-timeout-ms <ms>]
 *   <ZCode.exe> probe-win-capture-composite.mjs --rebuilt <我方.node> --electron <ZCode.exe> --out <report.json>
 *        # 单边（无官方参照，只跑契约断言）
 *   node probe-win-capture-composite.mjs --selftest   # 纯 JS 部件自检（PNG 解码 / 像素度量 / 事实选取）
 *
 * 退出码：0 = 无对齐 FAIL 且至少 1 项真实执行；1 = 存在对齐 FAIL；2 = 用法 / 致命错误 / 全部 SKIPPED（未验证）。
 *
 * 本文件同时是 W12/W13 探针与 probe-matrix-win97.mjs 的共享底座（见「共享探针底座」各导出）：
 * PowerShell 投递、常驻桌面事实工具（WinDesktopTool）、Electron 隔离宿主（ElectronAddonHost / runProbeWorker）、
 * PNG 解码与像素度量。本轮新增文件受严格文件边界限制，共享件集中于此，不另开模块。
 */

import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { createInterface } from "node:readline";
import { performance } from "node:perf_hooks";
import { promisify } from "node:util";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
// 注意：这里不能 import ./parity/win-parity-engine.mjs。引擎模块在被求值时无条件检测 argv 的 --worker 并启动自己的
// 宿主循环接管 stdin（win-parity-engine.mjs 末尾 `const workerIdx = process.argv.indexOf("--worker")`），被本探针的
// --worker 进程一 import 就会有两个 readline 争抢同一 stdin：ping/call 落进引擎循环、scenario 回 unknown op（真机实测）。
// 因此只从无副作用的 parity-typed.mjs 取 ser/deser，resolveElectronHost / deserValue 在此等价实现（与引擎逐行同口径）。
import { ser, deser } from "./parity/parity-typed.mjs";

const SELF_PATH = fileURLToPath(import.meta.url);
const PROBE = "probe-win-capture-composite";
const PROBE_VERSION = 1;
const execFileP = promisify(execFile);
const REPO_ROOT = path.resolve(path.dirname(SELF_PATH), "../../../../..");
const DEFAULT_ELECTRON_WIN = path.join(REPO_ROOT, "node_modules", "electron", "dist", "electron.exe");

/**
 * 解析运行 Electron 原生插件的宿主可执行文件：显式参数 > PROBE_ELECTRON > ZCODE_ELECTRON_PATH > 仓内 electron.exe >
 * process.execPath（与引擎 resolveElectronHost 同口径）。
 */
export function resolveElectronHost(explicitPath) {
  const candidates = [explicitPath, process.env.PROBE_ELECTRON, process.env.ZCODE_ELECTRON_PATH, DEFAULT_ELECTRON_WIN, process.execPath].filter(
    Boolean,
  );
  for (const c of candidates) {
    const resolved = path.resolve(c);
    if (fs.existsSync(resolved)) return resolved;
  }
  return process.execPath;
}

/** 面向 Win32 原生插件调用的递归反序列化器（与引擎 deserValue 同口径）：["big",s] 还原为 BigInt，其余递归。 */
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

// 官方 windowsScreenCapture.ts 的 10 个错误码（ERROR_CODES）
const CAPTURE_ERROR_CODES = new Set([
  "unsupported",
  "unavailable",
  "busy",
  "timeout",
  "invalid_target",
  "target_changed",
  "too_large",
  "device_lost",
  "capture_failed",
  "encode_failed",
]);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const round1 = (n) => Math.round(n * 10) / 10;
const round3 = (n) => (n === null || n === undefined ? null : Math.round(n * 1000) / 1000);

// =============================================================================
// 共享探针底座 1：PowerShell 投递
// =============================================================================

/**
 * 一次性执行 PowerShell 脚本（-EncodedCommand 投递，规避 cmd 引号与行尾转义坑），返回 stdout 中首个 { 到
 * 最后一个 } 的 JSON。脚本文本里不得出现反引号（JS 模板字面量定界符）与美元花括号序列。
 */
export async function runPowerShellScript(script, { timeoutMs = 45000, powershell = "powershell.exe" } = {}) {
  const encoded = Buffer.from(script, "utf16le").toString("base64");
  const { stdout } = await execFileP(
    powershell,
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded],
    { timeout: timeoutMs, windowsHide: true, maxBuffer: 32 * 1024 * 1024, encoding: "utf8" },
  );
  const start = stdout.indexOf("{");
  const end = stdout.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error(`powershell: no JSON output (${stdout.slice(0, 200)})`);
  return JSON.parse(stdout.slice(start, end + 1));
}

// =============================================================================
// 共享探针底座 2：常驻桌面事实 / 输入注入工具（PowerShell 5.1 + CodeDom C#，语法限 C# 5）
// =============================================================================

// 窗口事实字段：h(HWND) pid cls title x y w hh(GetWindowRect) ex(ExStyle) st(Style) cloaked iconic owner
// exb(DWMWA_EXTENDED_FRAME_BOUNDS = [x,y,w,h]) exe(QueryFullProcessImageNameW)。只列可见顶层窗口。
const WIN_DESKTOP_PS_PREAMBLE = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$sig = @'
[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
[DllImport("user32.dll")] public static extern int GetSystemMetrics(int n);
[DllImport("user32.dll")] public static extern uint GetDpiForSystem();
[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
[DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
[DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
[DllImport("user32.dll")] public static extern IntPtr GetWindowLongPtrW(IntPtr h, int idx);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassNameW(IntPtr h, System.Text.StringBuilder sb, int n);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowTextW(IntPtr h, System.Text.StringBuilder sb, int n);
[DllImport("user32.dll")] public static extern int GetWindowTextLengthW(IntPtr h);
[DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr h, uint cmd);
[DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
[DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int a, out RECT v, int s);
[DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int s);
[DllImport("kernel32.dll")] public static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
[DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr h);
[DllImport("kernel32.dll", CharSet = CharSet.Unicode)] public static extern bool QueryFullProcessImageNameW(IntPtr h, uint flags, System.Text.StringBuilder name, ref uint size);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
[DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr h);
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
[DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
[DllImport("user32.dll")] public static extern bool AttachThreadInput(uint a, uint b, bool attach);
[DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
[DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
[DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint dx, uint dy, uint data, UIntPtr extra);
[DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
[DllImport("user32.dll")] public static extern bool PostMessageW(IntPtr h, uint msg, IntPtr w, IntPtr l);
public delegate bool EnumProc(IntPtr h, IntPtr l);
public struct RECT { public int L; public int T; public int R; public int B; }
public struct POINT { public int X; public int Y; }
'@
Add-Type -Namespace AxProbe -Name U -MemberDefinition $sig
[void][AxProbe.U]::SetProcessDPIAware()
function Get-Exe([uint32]$procId) {
  if ($procId -eq 0) { return $null }
  $h = [AxProbe.U]::OpenProcess(0x1000, $false, $procId)
  if ($h -eq [IntPtr]::Zero) { return $null }
  try {
    $sb = New-Object System.Text.StringBuilder 1024
    [uint32]$n = 1024
    if ([AxProbe.U]::QueryFullProcessImageNameW($h, 0, $sb, [ref]$n)) { return $sb.ToString() } else { return $null }
  } finally { [void][AxProbe.U]::CloseHandle($h) }
}
function Get-Facts {
  $script:rows = New-Object System.Collections.ArrayList
  $cb = [AxProbe.U+EnumProc] {
    param([IntPtr]$h, [IntPtr]$l)
    if ([AxProbe.U]::IsWindowVisible($h)) {
      [uint32]$wpid = 0
      [void][AxProbe.U]::GetWindowThreadProcessId($h, [ref]$wpid)
      $r = New-Object AxProbe.U+RECT
      [void][AxProbe.U]::GetWindowRect($h, [ref]$r)
      $sb = New-Object System.Text.StringBuilder 256
      [void][AxProbe.U]::GetClassNameW($h, $sb, 256)
      $len = [AxProbe.U]::GetWindowTextLengthW($h)
      $tb = New-Object System.Text.StringBuilder ($len + 2)
      [void][AxProbe.U]::GetWindowTextW($h, $tb, $len + 2)
      $cloaked = 0
      [void][AxProbe.U]::DwmGetWindowAttribute($h, 14, [ref]$cloaked, 4)
      $e = New-Object AxProbe.U+RECT
      $exb = $null
      if ([AxProbe.U]::DwmGetWindowAttribute($h, 9, [ref]$e, 16) -eq 0) { $exb = @($e.L, $e.T, ($e.R - $e.L), ($e.B - $e.T)) }
      [void]$script:rows.Add([pscustomobject]@{
        h = $h.ToInt64(); pid = $wpid; cls = $sb.ToString(); title = $tb.ToString()
        x = $r.L; y = $r.T; w = ($r.R - $r.L); hh = ($r.B - $r.T)
        ex = [AxProbe.U]::GetWindowLongPtrW($h, -20).ToInt64(); st = [AxProbe.U]::GetWindowLongPtrW($h, -16).ToInt64()
        cloaked = $cloaked; iconic = [bool][AxProbe.U]::IsIconic($h); owner = [AxProbe.U]::GetWindow($h, 4).ToInt64()
        exb = $exb; exe = (Get-Exe $wpid)
      })
    }
    return $true
  }
  [void][AxProbe.U]::EnumWindows($cb, [IntPtr]::Zero)
  [uint32]$fgPid = 0
  $fg = [AxProbe.U]::GetForegroundWindow()
  if ($fg -ne [IntPtr]::Zero) { [void][AxProbe.U]::GetWindowThreadProcessId($fg, [ref]$fgPid) }
  $pt = New-Object AxProbe.U+POINT
  [void][AxProbe.U]::GetCursorPos([ref]$pt)
  [pscustomobject]@{
    ok = $true; session = [System.Diagnostics.Process]::GetCurrentProcess().SessionId
    fg = $fg.ToInt64(); fgPid = $fgPid; cursorX = $pt.X; cursorY = $pt.Y
    systemDpi = [AxProbe.U]::GetDpiForSystem(); screenW = [AxProbe.U]::GetSystemMetrics(0); screenH = [AxProbe.U]::GetSystemMetrics(1)
    windows = @($script:rows)
  }
}
function Invoke-Action($a) {
  if ($a.type -eq 'close') {
    [void][AxProbe.U]::PostMessageW([IntPtr][Int64]$a.hwnd, 0x10, [IntPtr]::Zero, [IntPtr]::Zero)
  } elseif ($a.type -eq 'focus') {
    $hw = [IntPtr][Int64]$a.hwnd
    [uint32]$fgPid = 0
    $fgT = [AxProbe.U]::GetWindowThreadProcessId([AxProbe.U]::GetForegroundWindow(), [ref]$fgPid)
    $me = [AxProbe.U]::GetCurrentThreadId()
    [void][AxProbe.U]::AttachThreadInput($me, $fgT, $true)
    [void][AxProbe.U]::ShowWindow($hw, 9)
    [void][AxProbe.U]::BringWindowToTop($hw)
    [void][AxProbe.U]::SetForegroundWindow($hw)
    [void][AxProbe.U]::AttachThreadInput($me, $fgT, $false)
  } elseif ($a.type -eq 'moveCursor') {
    [void][AxProbe.U]::SetCursorPos([int]$a.x, [int]$a.y)
  } elseif ($a.type -eq 'rclick') {
    [void][AxProbe.U]::SetCursorPos([int]$a.x, [int]$a.y)
    Start-Sleep -Milliseconds 120
    [void][AxProbe.U]::mouse_event(0x0008, 0, 0, 0, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 40
    [void][AxProbe.U]::mouse_event(0x0010, 0, 0, 0, [UIntPtr]::Zero)
  } elseif ($a.type -eq 'key') {
    [void][AxProbe.U]::keybd_event([byte]$a.vk, 0, 0, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 30
    [void][AxProbe.U]::keybd_event([byte]$a.vk, 0, 2, [UIntPtr]::Zero)
  } elseif ($a.type -eq 'lclick') {
    [void][AxProbe.U]::SetCursorPos([int]$a.x, [int]$a.y)
    Start-Sleep -Milliseconds 120
    [void][AxProbe.U]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 40
    [void][AxProbe.U]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
  } elseif ($a.type -eq 'altkey') {
    [void][AxProbe.U]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 60
    [void][AxProbe.U]::keybd_event([byte]$a.vk, 0, 0, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 40
    [void][AxProbe.U]::keybd_event([byte]$a.vk, 0, 2, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 40
    [void][AxProbe.U]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
  } elseif ($a.type -eq 'ctrlkey') {
    [void][AxProbe.U]::keybd_event(0x11, 0, 0, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 60
    [void][AxProbe.U]::keybd_event([byte]$a.vk, 0, 0, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 40
    [void][AxProbe.U]::keybd_event([byte]$a.vk, 0, 2, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 40
    [void][AxProbe.U]::keybd_event(0x11, 0, 2, [UIntPtr]::Zero)
  } elseif ($a.type -eq 'sleep') {
    Start-Sleep -Milliseconds ([int]$a.ms)
  } else {
    throw ('unknown action type: ' + [string]$a.type)
  }
}
`;

// 常驻循环：stdin 每行一个 JSON 请求，stdout 每行一个 JSON 应答（Add-Type 只编译一次，事实采集约 10ms/次）。
// 输入必须走 [Console]::OpenStandardInput() 的裸管道：Windows PowerShell 5.1 的 ConsoleHost 会接管 [Console]::In，
// 在 stdin 为管道时 ReadLine() 永不返回（真机实测首个 facts 请求 30s 超时）。
const WIN_DESKTOP_PS_SERVER_LOOP = String.raw`
$stdinReader = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), [System.Text.Encoding]::UTF8)
function Write-Reply($obj) {
  # 应答回带请求 id（驱动侧按 id 配对；facts 对象与错误哈希表统一经此出口）
  if ($null -ne $script:req) { $obj | Add-Member -NotePropertyName id -NotePropertyValue $script:req.id -Force }
  [Console]::Out.WriteLine(($obj | ConvertTo-Json -Compress -Depth 4))
}
[Console]::Out.WriteLine('{"ok":true,"type":"ready"}')
while ($true) {
  $line = $stdinReader.ReadLine()
  if ($null -eq $line) { break }
  if ($line.Trim().Length -eq 0) { continue }
  $script:req = $null
  try {
    $script:req = $line | ConvertFrom-Json
    if ($req.op -eq 'exit') {
      [Console]::Out.WriteLine('{"ok":true,"type":"bye"}')
      break
    } elseif ($req.op -eq 'facts') {
      Write-Reply (Get-Facts)
    } elseif ($req.op -eq 'act') {
      foreach ($a in @($req.actions)) { if ($null -ne $a) { Invoke-Action $a } }
      if ([int]$req.settleMs -gt 0) { Start-Sleep -Milliseconds ([int]$req.settleMs) }
      Write-Reply (Get-Facts)
    } else {
      throw ('unknown op: ' + [string]$req.op)
    }
  } catch {
    $errId = $null
    if ($null -ne $script:req) { $errId = $script:req.id }
    [Console]::Out.WriteLine((@{ ok = $false; error = ([string]$_.Exception.Message); id = $errId } | ConvertTo-Json -Compress))
  }
}
`;

const WIN_DESKTOP_PS_ONESHOT_FACTS = `${WIN_DESKTOP_PS_PREAMBLE}\n[Console]::Out.WriteLine((Get-Facts | ConvertTo-Json -Compress -Depth 4))\n`;

/** 一次性采集桌面事实（每次都要编译 Add-Type，约 2–3s）；高频采集请用常驻的 WinDesktopTool。 */
export async function collectWinDesktopFacts(opts = {}) {
  const res = await runPowerShellScript(WIN_DESKTOP_PS_ONESHOT_FACTS, { timeoutMs: opts.timeoutMs ?? 60000 });
  if (!res || res.ok !== true) throw new Error(`desktop facts failed: ${res?.error ?? "no result"}`);
  return res;
}

/** 常驻桌面事实 / 输入注入工具进程（驱动侧持有）。 */
export class WinDesktopTool {
  constructor({ powershell = "powershell.exe", bootTimeoutMs = 60000, timeoutMs = 30000 } = {}) {
    this.powershell = powershell;
    this.bootTimeoutMs = bootTimeoutMs;
    this.timeoutMs = timeoutMs;
    this.child = null;
    this.reqId = 0;
    this.pending = new Map();
    this.stderrTail = "";
    this.ready = false;
  }

  async start() {
    if (this.child && this.ready) return;
    const script = `${WIN_DESKTOP_PS_PREAMBLE}\n${WIN_DESKTOP_PS_SERVER_LOOP}`;
    const encoded = Buffer.from(script, "utf16le").toString("base64");
    const child = spawn(
      this.powershell,
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded],
      { stdio: ["pipe", "pipe", "pipe"], windowsHide: true },
    );
    this.child = child;
    this.stderrTail = "";
    this.ready = false;
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => {
      this.stderrTail = (this.stderrTail + chunk).slice(-4000);
    });
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.close().catch(() => {});
        reject(new Error(`desktop tool 启动超时(${this.bootTimeoutMs}ms); stderr=${this.stderrTail.slice(-400)}`));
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
          if (!this.ready && msg.type === "ready") {
            this.ready = true;
            clearTimeout(timer);
            resolve();
            continue;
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
        const reason = `desktop tool exited (code=${code}, signal=${signal ?? "none"}); stderr=${this.stderrTail.slice(-300)}`;
        const wasBooting = !this.ready;
        this.ready = false;
        this.child = null;
        if (wasBooting) {
          clearTimeout(timer);
          reject(new Error(reason));
        }
        for (const [id, waiter] of this.pending.entries()) {
          clearTimeout(waiter.timer);
          waiter.resolve({ ok: false, error: reason });
        }
        this.pending.clear();
      });
    });
  }

  _request(payload, timeoutMs = this.timeoutMs) {
    if (!this.child || !this.ready) {
      return Promise.resolve({ ok: false, error: "desktop tool not running" });
    }
    const id = ++this.reqId;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        resolve({ ok: false, error: `desktop tool timeout after ${timeoutMs}ms` });
      }, timeoutMs);
      this.pending.set(id, { resolve, timer });
      try {
        this.child.stdin.write(`${JSON.stringify({ id, ...payload })}\n`);
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        resolve({ ok: false, error: String(err?.message ?? err) });
      }
    });
  }

  /** 桌面事实快照（可见顶层窗口 + 前台 + 光标 + 屏幕）。 */
  async facts() {
    const res = await this._request({ op: "facts" });
    if (!res || res.ok !== true) throw new Error(`desktop facts failed: ${res?.error ?? "no result"}`);
    return res;
  }

  /**
   * 注入输入 / 关窗 / 睡眠，随后（settleMs 后）返回新鲜事实。
   * actions: {type:"close",hwnd} | {type:"focus",hwnd} | {type:"moveCursor",x,y} | {type:"rclick",x,y} |
   *          {type:"lclick",x,y} | {type:"key",vk} | {type:"altkey",vk} | {type:"ctrlkey",vk} | {type:"sleep",ms}
   */
  async act(actions, settleMs = 250) {
    const res = await this._request({ op: "act", actions, settleMs }, this.timeoutMs + settleMs + 5000);
    if (!res || res.ok !== true) throw new Error(`desktop action failed: ${res?.error ?? "no result"}`);
    return res;
  }

  async close() {
    const child = this.child;
    this.child = null;
    this.ready = false;
    for (const waiter of this.pending.values()) clearTimeout(waiter.timer);
    this.pending.clear();
    if (!child) return;
    try {
      child.stdin.end(`${JSON.stringify({ id: ++this.reqId, op: "exit" })}\n`);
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
      }, 1500);
      child.once("exit", () => {
        clearTimeout(t);
        resolve();
      });
    });
  }
}

// —— 事实选取（本探针与 probe-matrix-win97.mjs 的 {$live} 实参共用）——

const WS_EX_TOPMOST = 0x8;
const WS_EX_TRANSPARENT = 0x20;
const WS_EX_TOOLWINDOW = 0x80;
const SHELL_OR_HOST_CLASSES = new Set([
  "Shell_TrayWnd",
  "Shell_SecondaryTrayWnd",
  "Progman",
  "WorkerW",
  "DummyDWMListenerWindow",
  "prl_cc_wndclass",
  "prl_cc_fgproxy",
]);

export const WS_EX = Object.freeze({ TOPMOST: WS_EX_TOPMOST, TRANSPARENT: WS_EX_TRANSPARENT, TOOLWINDOW: WS_EX_TOOLWINDOW });

const exeBasename = (exe) => (typeof exe === "string" ? exe.split(/[\\/]/).pop().toLowerCase() : "");

/** 可作为抓图根窗的普通应用窗口：可见、非最小化、未 cloaked、非工具窗、尺寸有效。 */
export function isAppWindow(w) {
  return Boolean(
    w &&
      !w.iconic &&
      w.cloaked === 0 &&
      (w.ex & WS_EX_TOOLWINDOW) === 0 &&
      w.w > 0 &&
      w.hh > 0 &&
      typeof w.cls === "string" &&
      !SHELL_OR_HOST_CLASSES.has(w.cls),
  );
}

/**
 * 按名取一项桌面事实（原始窗口记录或派生值）。取不到返回 undefined（调用方记 SKIPPED / SETUP_FAILED）。
 *   primaryBounds     → [0,0,screenW,screenH]（主屏物理像素）
 *   taskbar           → Shell_TrayWnd 窗口记录（无名窗，TOPMOST）
 *   explorerWindow    → 首个可见 CabinetWClass（资源管理器窗口）
 *   notepadWindow     → notepad.exe 的首个普通应用窗口
 *   frameHostWindow   → ApplicationFrameHost.exe 的可见、未 cloaked、有标题的 ApplicationFrameWindow
 *   normalWindow      → 首个有标题的普通应用窗口（非任务栏 / 桌面 / 记事本 / 宿主窗 / 资源管理器）
 *   minimizedWindow   → 首个可见、未 cloaked 的最小化应用窗口
 */
export function pickLiveFact(facts, name) {
  if (!facts || !Array.isArray(facts.windows)) return undefined;
  const wins = facts.windows;
  const first = (pred) => wins.find((w) => pred(w) && w.exe !== null) ?? wins.find(pred);
  switch (name) {
    case "primaryBounds":
      return Number.isInteger(facts.screenW) && Number.isInteger(facts.screenH)
        ? [0, 0, facts.screenW, facts.screenH]
        : undefined;
    case "taskbar":
      return wins.find((w) => w.cls === "Shell_TrayWnd" && w.w > 0);
    case "explorerWindow":
      return first((w) => w.cls === "CabinetWClass" && isAppWindow(w) && w.w > 200);
    case "notepadWindow":
      return first((w) => exeBasename(w.exe) === "notepad.exe" && isAppWindow(w) && w.w > 200);
    case "frameHostWindow":
      return first(
        (w) =>
          w.cls === "ApplicationFrameWindow" &&
          isAppWindow(w) &&
          w.w > 400 &&
          exeBasename(w.exe) === "applicationframehost.exe" &&
          typeof w.title === "string" &&
          w.title.length > 0,
      );
    case "normalWindow":
      return first(
        (w) =>
          isAppWindow(w) &&
          w.w >= 200 &&
          w.hh >= 150 &&
          typeof w.title === "string" &&
          w.title.length > 0 &&
          w.cls !== "CabinetWClass" &&
          exeBasename(w.exe) !== "notepad.exe" &&
          exeBasename(w.exe) !== "applicationframehost.exe",
      );
    case "minimizedWindow":
      return first((w) => w.iconic && w.cloaked === 0 && (w.ex & WS_EX_TOOLWINDOW) === 0 && w.w > 0);
    default:
      return undefined;
  }
}

/** 取事实对象（或任意值）上的点路径子值，如 $path:"exb" / "bounds.x"。 */
export function pathValue(value, dotPath) {
  let cur = value;
  for (const seg of String(dotPath ?? "").split(".")) {
    if (cur == null) return undefined;
    cur = cur[seg];
  }
  return cur;
}

// =============================================================================
// 共享探针底座 3：Electron 隔离宿主（驱动侧 ElectronAddonHost + 工作侧 runProbeWorker）
// =============================================================================

const BOOT_TIMEOUT_MS = 60000;

/**
 * 驱动侧：拉起一个 ELECTRON_RUN_AS_NODE=1 的隔离宿主进程（workerScript --worker <addon>），stdin/stdout
 * NDJSON 请求应答。与 parity/win-parity-engine.mjs 的 WinParityHost 同口径，但 worker 脚本可换
 * （引擎宿主硬编码为引擎自身，只能跑逐函数 call / sequence，跑不了本探针的场景）。
 */
export class ElectronAddonHost {
  constructor({
    label,
    workerScript,
    addonPath,
    electronPath,
    env = {},
    defaultTimeoutMs = 15000,
    bootTimeoutMs = BOOT_TIMEOUT_MS,
  }) {
    this.label = label;
    this.workerScript = workerScript;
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
    this.workerInfo = null;
    this.exitInfo = null;
  }

  async start() {
    if (this.child && this.ready) return;
    if (!fs.existsSync(this.addonPath)) throw new Error(`[${this.label}] addon 不存在: ${this.addonPath}`);
    this.stderrTail = "";
    this.ready = false;
    this.exitInfo = null;
    const child = spawn(this.electronPath, [this.workerScript, "--worker", this.addonPath], {
      env: { ...process.env, ...this.extraEnv, ELECTRON_RUN_AS_NODE: "1" },
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    this.child = child;
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => {
      this.stderrTail = (this.stderrTail + chunk).slice(-4000);
    });
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.close().catch(() => {});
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
              clearTimeout(timer);
              resolve();
              continue;
            }
            if (msg.type === "boot_error") {
              clearTimeout(timer);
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
        const reason = `worker exited (code=${code}, signal=${signal ?? "none"}); stderr=${this.stderrTail.slice(-300)}`;
        const wasBooting = !this.ready;
        this.exitInfo = { code, signal: signal ?? null, reason };
        this.ready = false;
        this.child = null;
        if (wasBooting) {
          clearTimeout(timer);
          reject(new Error(`[${this.label}] ${reason}`));
        }
        for (const [id, waiter] of this.pending.entries()) {
          clearTimeout(waiter.timer);
          waiter.resolve({ id, ok: false, crashed: true, error: reason, stderr: this.stderrTail.slice(-400) });
        }
        this.pending.clear();
      });
    });
  }

  async request(payload, timeoutMs = this.defaultTimeoutMs) {
    if (!this.child || !this.ready) {
      return { ok: false, crashed: true, error: `worker not running (${this.exitInfo?.reason ?? "not started"})` };
    }
    const id = ++this.reqId;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        resolve({ id, ok: false, timeout: true, error: `worker timeout after ${timeoutMs}ms` });
      }, timeoutMs);
      this.pending.set(id, { resolve, timer });
      try {
        this.child.stdin.write(`${JSON.stringify({ id, ...payload })}\n`);
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        resolve({ id, ok: false, crashed: true, error: String(err?.message ?? err) });
      }
    });
  }

  async close() {
    const child = this.child;
    this.child = null;
    this.ready = false;
    for (const waiter of this.pending.values()) clearTimeout(waiter.timer);
    this.pending.clear();
    if (!child) return;
    try {
      child.stdin.write(`${JSON.stringify({ id: ++this.reqId, op: "shutdown" })}\n`);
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

/**
 * 在已 require addon 的进程里调用一个导出；返回与引擎一致的调用态（value / thrown 为 typed 树），另附：
 *   syncMs            调用到返回（或 Promise 落定前 JS 线程被占用）的毫秒数——同步跑 WGC 轮询时直接暴露 ~600ms；
 *   settledWithinTick Promise 是否在当前宏任务内落定（deferred.Resolve 后立即返回的「同步 resolve」契约形态）。
 */
export async function invokeAddonMethod(addon, method, rawArgs = [], asyncCapMs = 5000) {
  const t0 = performance.now();
  const elapsed = () => Math.round((performance.now() - t0) * 10) / 10;
  const fn = addon?.[method];
  if (typeof fn !== "function") return { ok: true, missing: true, kind: "missing", value: ["missing"], ms: 0 };
  const args = (rawArgs ?? []).map(deserValue);
  let ret;
  try {
    ret = fn.apply(addon, args);
  } catch (err) {
    return { ok: true, kind: "sync_throw", thrown: ser(err), ms: elapsed() };
  }
  const syncMs = elapsed();
  if (!ret || typeof ret.then !== "function") {
    return { ok: true, kind: "sync_return", value: ser(ret), ms: elapsed(), syncMs };
  }
  return new Promise((resolve) => {
    let settled = false;
    let ticked = false;
    const tick = setImmediate(() => {
      ticked = true;
    });
    const done = (payload) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearImmediate(tick);
      resolve({
        ...payload,
        syncMs,
        settledWithinTick: payload.kind === "promise_resolved" ? !ticked : null,
      });
    };
    const timer = setTimeout(
      () => done({ ok: true, kind: "promise_pending", value: ["pending"], ms: asyncCapMs }),
      asyncCapMs,
    );
    ret.then(
      (v) => done({ ok: true, kind: "promise_resolved", value: ser(v), ms: elapsed() }),
      (err) => done({ ok: true, kind: "promise_rejected", thrown: ser(err), ms: elapsed() }),
    );
  });
}

/**
 * 工作侧：通用隔离宿主循环。入口先 require addon 再回 ready；ops：
 *   ping / keys / call {method,args,asyncCapMs} / scenario {name,params} / shutdown
 * scenarios[name](params, ctx) 的返回值原样 JSON 化回传（调用方自行保证可 JSON 化）。
 */
export function runProbeWorker({ addonPath, probe, scenarios = {} }) {
  const resolvedAddon = path.resolve(addonPath);
  const out = (msg) => process.stdout.write(`${JSON.stringify(msg)}\n`);
  process.on("unhandledRejection", (err) => {
    process.stderr.write(`[${probe}-worker] unhandledRejection: ${String(err?.message ?? err).slice(0, 240)}\n`);
  });
  process.on("uncaughtException", (err) => {
    process.stderr.write(`[${probe}-worker] uncaughtException: ${String(err?.stack ?? err).slice(0, 400)}\n`);
  });
  let addon;
  try {
    const req = createRequire(import.meta.url);
    addon = req(resolvedAddon);
  } catch (err) {
    out({ type: "boot_error", error: String(err?.message ?? err), stack: String(err?.stack ?? err).slice(0, 600) });
    process.exit(2);
  }
  const ctx = { addon };
  out({
    type: "ready",
    pid: process.pid,
    arch: process.arch,
    addon: resolvedAddon,
    node: process.versions.node,
    electron: process.versions.electron ?? null,
    sessionName: process.env.SESSIONNAME ?? null,
  });
  const rl = createInterface({ input: process.stdin });
  rl.on("line", async (line) => {
    if (!line.trim()) return;
    let reqMsg;
    try {
      reqMsg = JSON.parse(line);
    } catch {
      process.stderr.write(`[${probe}-worker] invalid JSON request\n`);
      return;
    }
    const { id, op } = reqMsg;
    const reply = (msg) => out({ id, ...msg });
    if (op === "ping") return reply({ ok: true, pid: process.pid });
    if (op === "keys") {
      const keys = Object.keys(addon);
      const types = {};
      for (const k of keys) types[k] = typeof addon[k];
      return reply({ ok: true, keys, sortedKeys: [...keys].sort(), types });
    }
    if (op === "call") {
      return reply(await invokeAddonMethod(addon, reqMsg.method, reqMsg.args ?? [], reqMsg.asyncCapMs ?? 5000));
    }
    if (op === "scenario") {
      const handler = scenarios[reqMsg.name];
      if (typeof handler !== "function") return reply({ ok: false, error: `unknown scenario: ${reqMsg.name}` });
      try {
        const value = await handler(reqMsg.params ?? {}, ctx);
        return reply({ ok: true, value });
      } catch (err) {
        return reply({ ok: false, error: String(err?.stack ?? err).slice(0, 1200) });
      }
    }
    if (op === "shutdown") {
      reply({ ok: true });
      process.exit(0);
    }
    return reply({ ok: false, error: `unknown op: ${String(op)}` });
  });
}

// =============================================================================
// 共享探针底座 4：PNG 解码与像素度量（纯 JS，node:zlib）
// =============================================================================

const toU8 = (bytes) => {
  if (bytes instanceof Uint8Array) return bytes;
  if (ArrayBuffer.isView(bytes)) return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes instanceof ArrayBuffer) return new Uint8Array(bytes);
  if (typeof bytes === "string") return new Uint8Array(Buffer.from(bytes, "base64"));
  return new Uint8Array(Buffer.from(bytes ?? []));
};

export const sha256Hex = (bytes) => createHash("sha256").update(toU8(bytes)).digest("hex");

const be32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const isPngSignature = (b) =>
  b.length >= 8 &&
  b[0] === 0x89 &&
  b[1] === 0x50 &&
  b[2] === 0x4e &&
  b[3] === 0x47 &&
  b[4] === 0x0d &&
  b[5] === 0x0a &&
  b[6] === 0x1a &&
  b[7] === 0x0a;

/** 读 PNG 签名与 IHDR（不解码像素）。 */
export function pngInfo(bytes) {
  const b = toU8(bytes);
  if (!isPngSignature(b) || b.length < 33) return { isPng: false, bytes: b.length };
  return {
    isPng: true,
    bytes: b.length,
    width: be32(b, 16),
    height: be32(b, 20),
    bitDepth: b[24],
    colorType: b[25],
    compression: b[26],
    filter: b[27],
    interlace: b[28],
  };
}

const PNG_CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const ADAM7 = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
];

// 对一个（子）图像的扫描行做 PNG 反滤波；stride 为每行字节数（含每行 1 字节滤波类型由调用方跳过）。
function unfilterPass(raw, offset, pw, ph, bpp, rowBytes) {
  const out = new Uint8Array(pw * ph * 0 + ph * rowBytes);
  let off = offset;
  for (let y = 0; y < ph; y += 1) {
    const ft = raw[off];
    off += 1;
    const row = out.subarray(y * rowBytes, (y + 1) * rowBytes);
    const prev = y > 0 ? out.subarray((y - 1) * rowBytes, y * rowBytes) : null;
    for (let i = 0; i < rowBytes; i += 1) {
      const a = i >= bpp ? row[i - bpp] : 0;
      const up = prev ? prev[i] : 0;
      const c = prev && i >= bpp ? prev[i - bpp] : 0;
      let v = raw[off];
      off += 1;
      if (ft === 1) v += a;
      else if (ft === 2) v += up;
      else if (ft === 3) v += (a + up) >> 1;
      else if (ft === 4) {
        const p = a + up - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? up : c;
      }
      row[i] = v & 255;
    }
  }
  return { out, off };
}

/** 把 PNG 解码为 RGBA（8/16bit 全支持含 Adam7；<8bit 仅支持非隔行；tRNS 透明忽略）。失败抛错。 */
export function decodePngRgba(bytes) {
  const b = toU8(bytes);
  const info = pngInfo(b);
  if (!info.isPng) throw new Error("not a PNG");
  const { width, height, colorType, bitDepth } = info;
  if (!(width > 0 && height > 0 && width <= 65535 && height <= 65535)) throw new Error(`bad IHDR ${width}x${height}`);
  const channels = PNG_CHANNELS[colorType];
  if (!channels) throw new Error(`unsupported colorType ${colorType}`);
  if (![1, 2, 4, 8, 16].includes(bitDepth)) throw new Error(`unsupported bitDepth ${bitDepth}`);
  if (bitDepth < 8 && info.interlace !== 0) throw new Error("interlaced <8bit PNG unsupported");
  let off = 8;
  const idat = [];
  let palette = null;
  while (off + 8 <= b.length) {
    const len = be32(b, off);
    const type = String.fromCharCode(b[off + 4], b[off + 5], b[off + 6], b[off + 7]);
    const data = b.subarray(off + 8, off + 8 + len);
    if (type === "IDAT") idat.push(data);
    else if (type === "PLTE") palette = data;
    else if (type === "IEND") break;
    off += 12 + len;
  }
  if (idat.length === 0) throw new Error("no IDAT");
  const raw = new Uint8Array(zlib.inflateSync(Buffer.concat(idat.map((d) => Buffer.from(d)))));
  const sampleBytes = bitDepth === 16 ? 2 : 1;
  const bitsPerPixel = channels * bitDepth;
  const bpp = Math.max(1, bitsPerPixel >> 3);
  const rgba = new Uint8Array(width * height * 4);
  const writePixel = (x, y, row, px) => {
    const o = (y * width + x) * 4;
    if (bitDepth >= 8) {
      const base = px * channels * sampleBytes;
      const s0 = row[base];
      const s1 = channels >= 3 ? row[base + sampleBytes] : s0;
      const s2 = channels >= 3 ? row[base + 2 * sampleBytes] : s0;
      rgba[o] = s0;
      rgba[o + 1] = s1;
      rgba[o + 2] = s2;
      rgba[o + 3] = channels === 4 ? row[base + 3 * sampleBytes] : channels === 2 ? row[base + sampleBytes] : 255;
      return;
    }
    const bitPos = px * bitDepth;
    const byte = row[bitPos >> 3];
    const v = (byte >> (8 - bitDepth - (bitPos & 7))) & (bitDepth === 1 ? 1 : bitDepth === 2 ? 3 : 15);
    if (colorType === 3) {
      if (!palette) throw new Error("palette PNG without PLTE");
      rgba[o] = palette[v * 3];
      rgba[o + 1] = palette[v * 3 + 1];
      rgba[o + 2] = palette[v * 3 + 2];
    } else {
      const max = (1 << bitDepth) - 1;
      const g = Math.round((v * 255) / max);
      rgba[o] = g;
      rgba[o + 1] = g;
      rgba[o + 2] = g;
    }
    rgba[o + 3] = 255;
  };
  if (info.interlace === 0) {
    const rowBytes = Math.ceil((width * bitsPerPixel) / 8);
    const { out } = unfilterPass(raw, 0, width, height, bpp, rowBytes);
    for (let y = 0; y < height; y += 1) {
      const row = out.subarray(y * rowBytes, (y + 1) * rowBytes);
      for (let x = 0; x < width; x += 1) writePixel(x, y, row, x);
    }
  } else {
    let cursor = 0;
    for (const [xs, ys, xstep, ystep] of ADAM7) {
      const pw = Math.ceil((width - xs) / xstep);
      const ph = Math.ceil((height - ys) / ystep);
      if (pw <= 0 || ph <= 0) continue;
      const rowBytes = Math.ceil((pw * bitsPerPixel) / 8);
      const pass = unfilterPass(raw, cursor, pw, ph, bpp, rowBytes);
      cursor = pass.off;
      for (let py = 0; py < ph; py += 1) {
        const row = pass.out.subarray(py * rowBytes, (py + 1) * rowBytes);
        for (let px = 0; px < pw; px += 1) writePixel(xs + px * xstep, ys + py * ystep, row, px);
      }
    }
  }
  return { width, height, rgba, info };
}

function clipRect(rect, width, height) {
  const x = Math.max(0, Math.trunc(rect.x ?? rect[0] ?? 0));
  const y = Math.max(0, Math.trunc(rect.y ?? rect[1] ?? 0));
  const w = Math.max(0, Math.min(Math.trunc(rect.w ?? rect[2] ?? 0), width - x));
  const h = Math.max(0, Math.min(Math.trunc(rect.h ?? rect[3] ?? 0), height - y));
  return { x, y, w, h };
}

function pixelDiffers(a, b, ia, ib, threshold) {
  return (
    Math.abs(a[ia] - b[ib]) > threshold ||
    Math.abs(a[ia + 1] - b[ib + 1]) > threshold ||
    Math.abs(a[ia + 2] - b[ib + 2]) > threshold
  );
}

function diffCount(a, b, rect, threshold) {
  let diff = 0;
  for (let y = rect.y; y < rect.y + rect.h; y += 1) {
    for (let x = rect.x; x < rect.x + rect.w; x += 1) {
      if (pixelDiffers(a.rgba, b.rgba, (y * a.width + x) * 4, (y * b.width + x) * 4, threshold)) diff += 1;
    }
  }
  return diff;
}

/** 区域内差异像素占比（任一通道差 > threshold）；区域无效或两图尺寸不同返回 null。 */
export function diffRatio(a, b, rect, threshold = 16) {
  if (a.width !== b.width || a.height !== b.height) return null;
  const r = clipRect(rect, a.width, a.height);
  if (!(r.w > 0 && r.h > 0)) return null;
  return diffCount(a, b, r, threshold) / (r.w * r.h);
}

/** 区域外（整幅减去 rect）差异像素占比。 */
export function diffRatioOutside(a, b, rect, threshold = 16) {
  if (a.width !== b.width || a.height !== b.height) return null;
  const full = { x: 0, y: 0, w: a.width, h: a.height };
  const r = clipRect(rect, a.width, a.height);
  const total = a.width * a.height - r.w * r.h;
  if (total <= 0) return null;
  return (diffCount(a, b, full, threshold) - diffCount(a, b, r, threshold)) / total;
}

/** 整幅平均绝对差（RGB 三通道，0–255）；尺寸不同返回 null。 */
export function meanAbsDiff(a, b) {
  if (a.width !== b.width || a.height !== b.height) return null;
  let sum = 0;
  const n = a.width * a.height;
  for (let i = 0; i < n; i += 1) {
    const ia = i * 4;
    sum +=
      Math.abs(a.rgba[ia] - b.rgba[ia]) +
      Math.abs(a.rgba[ia + 1] - b.rgba[ia + 1]) +
      Math.abs(a.rgba[ia + 2] - b.rgba[ia + 2]);
  }
  return sum / (n * 3);
}

/**
 * 弹窗贴片对齐：把 patch 与 canvas 在 rect 区域内按 (dx,dy) 平移逐像素比对，返回各偏移下的一致率最佳者与
 * (0,0) 处的一致率。一致 = RGB 各通道差 ≤ tol（alpha 不参与：菜单弹窗不透明）。
 * 官方与我方的最佳偏移都必须是 (0,0)：证明合成按物理像素偏移 (popup.left-root.left, popup.top-root.top) 落位。
 */
export function patchAlign(canvas, patch, rect, search = 2, tol = 2) {
  const r = clipRect(rect, canvas.width, canvas.height);
  if (!(r.w > 0 && r.h > 0) || patch.width < r.w || patch.height < r.h) return null;
  let best = null;
  let ratio00 = null;
  for (let dy = -search; dy <= search; dy += 1) {
    for (let dx = -search; dx <= search; dx += 1) {
      let same = 0;
      let seen = 0;
      for (let y = 0; y < r.h; y += 1) {
        const cy = r.y + y + dy;
        if (cy < 0 || cy >= canvas.height) continue;
        for (let x = 0; x < r.w; x += 1) {
          const cx = r.x + x + dx;
          if (cx < 0 || cx >= canvas.width) continue;
          seen += 1;
          if (!pixelDiffers(canvas.rgba, patch.rgba, (cy * canvas.width + cx) * 4, (y * patch.width + x) * 4, tol)) {
            same += 1;
          }
        }
      }
      const ratio = seen > 0 ? same / seen : 0;
      if (dx === 0 && dy === 0) ratio00 = ratio;
      if (!best || ratio > best.ratio) best = { dx, dy, ratio: round3(ratio) };
    }
  }
  return { best, ratio00: round3(ratio00) };
}


// =============================================================================
// W12 探针：隔离宿主内的场景实现（worker 侧）
// =============================================================================

// 5ms 定时器心跳：lag = 实际间隔 - 5。主线程被同步占用时定时器停摆，lag 直接给出最大阻塞时长。
function startHeartbeat(intervalMs = 5) {
  const samples = [];
  let last = performance.now();
  const timer = setInterval(() => {
    const now = performance.now();
    samples.push(Math.max(0, now - last - intervalMs));
    last = now;
  }, intervalMs);
  return {
    stop() {
      clearInterval(timer);
      const sorted = [...samples].sort((x, y) => x - y);
      const at = (q) => (sorted.length === 0 ? 0 : sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]);
      return {
        samples: samples.length,
        maxLagMs: round1(sorted.length ? sorted[sorted.length - 1] : 0),
        p95LagMs: round1(at(0.95)),
        p50LagMs: round1(at(0.5)),
      };
    },
  };
}

function bytesOf(v) {
  if (v === null || v === undefined) return null;
  if (v instanceof Uint8Array) return v;
  if (ArrayBuffer.isView(v)) return new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  if (v instanceof ArrayBuffer) return new Uint8Array(v);
  if (typeof v === "string") return new Uint8Array(Buffer.from(v, "base64"));
  return null;
}

// 截图类返回值的结构摘要（PNG 只留字节数 / IHDR / sha256，原始字节按需另附）
function outcomeSummary(v) {
  if (v === null || v === undefined) return { kind: String(v) };
  if (typeof v !== "object") return { kind: typeof v, value: String(v).slice(0, 120) };
  const keys = Object.keys(v);
  if (v.ok === false) return { ok: false, error: v.error ?? null, keys };
  const bytes = bytesOf(v.data);
  const info = bytes ? pngInfo(bytes) : { isPng: false, bytes: 0 };
  const out = {
    ok: true,
    format: v.format ?? null,
    width: v.width ?? null,
    height: v.height ?? null,
    bounds: Array.isArray(v.bounds) ? [...v.bounds] : v.bounds ?? null,
    keys,
  };
  if (bytes) out.png = { isPng: info.isPng, bytes: bytes.length, ihdr: [info.width, info.height], sha256: sha256Hex(bytes) };
  if (Array.isArray(v.captured)) out.captured = v.captured;
  if (Array.isArray(v.gaps)) out.gaps = v.gaps;
  return out;
}

function thrownOf(res) {
  const e = deserValue(res.thrown);
  return { name: e?.name ?? null, message: e?.message ?? String(e).slice(0, 200) };
}

// 一次抓图调用：心跳 + 同步占用 + tick 内落定 + 结构摘要 +（可选）PNG 字节的 base64
async function timedCapture(addon, method, args, { keepPng = false } = {}) {
  const hb = startHeartbeat(5);
  const res = await invokeAddonMethod(addon, method, args, 30000);
  const heartbeat = hb.stop();
  const entry = {
    kind: res.kind,
    syncMs: round1(res.syncMs ?? res.ms ?? 0),
    ms: round1(res.ms ?? 0),
    settledWithinTick: res.settledWithinTick ?? null,
    heartbeat,
  };
  if (res.kind === "promise_resolved" || res.kind === "sync_return") {
    const v = deserValue(res.value);
    entry.outcome = outcomeSummary(v);
    const bytes = v && typeof v === "object" && v.ok === true ? bytesOf(v.data) : null;
    if (bytes && pngInfo(bytes).isPng) {
      entry.decoded = { width: pngInfo(bytes).width, height: pngInfo(bytes).height };
      if (keepPng) entry.pngB64 = Buffer.from(bytes).toString("base64");
    }
  } else if (res.kind === "sync_throw" || res.kind === "promise_rejected") {
    entry.thrown = thrownOf(res);
  }
  return entry;
}

function summarizeIcon(v) {
  if (v === null || v === undefined) return { kind: String(v) };
  if (typeof v !== "string") return { kind: typeof v, value: String(v).slice(0, 80) };
  const bytes = bytesOf(v);
  const info = pngInfo(bytes);
  const out = { kind: "string", base64Length: v.length, png: info };
  if (!info.isPng) return out;
  try {
    const img = decodePngRgba(bytes);
    out.rgbaSha256 = sha256Hex(img.rgba);
    let nonTransparent = 0;
    for (let i = 3; i < img.rgba.length; i += 4) if (img.rgba[i] !== 0) nonTransparent += 1;
    out.nonTransparentPixels = nonTransparent;
  } catch (err) {
    out.decodeError = String(err?.message ?? err).slice(0, 160);
  }
  return out;
}

const CAPTURE_SCENARIOS = {
  /** S1：并发 3 路抓屏 + 3 路抓窗期间的主线程心跳与同步占用。 */
  async concurrentCapture(params, { addon }) {
    const { monitorBounds, root, rounds = 1 } = params;
    const idle = startHeartbeat(5);
    await sleep(300);
    const idleHeartbeat = idle.stop();
    const runs = [];
    for (let r = 0; r < rounds; r += 1) {
      const hb = startHeartbeat(5);
      const t0 = performance.now();
      const jobs = [];
      const launch = (kind, make) => {
        const s0 = performance.now();
        let ret;
        let thrown = null;
        try {
          ret = make();
        } catch (err) {
          thrown = err;
        }
        const syncMs = round1(performance.now() - s0);
        const promise = thrown
          ? Promise.resolve({ kind: "sync_throw", thrown: { name: thrown.name, message: String(thrown.message).slice(0, 200) } })
          : Promise.resolve(ret).then(
              (v) => ({ kind: "promise_resolved", outcome: outcomeSummary(v) }),
              (err) => ({ kind: "promise_rejected", thrown: { name: err?.name, message: String(err?.message).slice(0, 200) } }),
            );
        jobs.push({ kind, s0, syncMs, promise });
      };
      for (let i = 0; i < 3; i += 1) launch("monitor", () => addon.captureMonitorPngAsync(monitorBounds));
      for (let i = 0; i < 3; i += 1) {
        launch("window", () =>
          addon.captureWindowPngVerifiedAsync(root.windowId, root.pid, root.expectedCanonicalBundleId, root.expectedBounds),
        );
      }
      // 每路保留调用类型 callKind 并补记墙钟时长 ms：返回态的 kind（promise_resolved 等）会覆盖 launch 时的
      // monitor / window 标签；成功路数随时序变化，两侧可比的是「每路只能是成功或 busy」与最快一路的抓图延迟。
      const calls = await Promise.all(
        jobs.map(async (j, index) => ({ index, callKind: j.kind, syncMs: j.syncMs, ms: round1(performance.now() - j.s0), ...(await j.promise) })),
      );
      // 全部落定后再等两个定时周期：同步阻塞期间一个心跳样本都不会产生，停止前至少落 1 个样本才能把阻塞时长记进 maxLag
      await sleep(30);
      runs.push({ heartbeat: hb.stop(), totalMs: round1(performance.now() - t0), calls });
    }
    return { idleHeartbeat, runs };
  },

  /** 单次抓图调用（驱动在两次调用之间采集夹具事实，判断弹窗是否被抓图动作顶掉）。 */
  async captureOnce(params, { addon }) {
    const entry = await timedCapture(addon, params.method, params.args ?? [], { keepPng: Boolean(params.keepPng) });
    return { entry };
  },

  /** S4 / S5：纯参数矩阵逐项调用。 */
  async captureMatrix(params, { addon }) {
    const items = [];
    for (const item of params.calls ?? []) {
      const rec = { id: item.id, method: item.method };
      try {
        const entry = await timedCapture(addon, item.method, item.args ?? []);
        rec.kind = entry.kind;
        rec.syncMs = entry.syncMs;
        rec.ms = entry.ms;
        rec.settledWithinTick = entry.settledWithinTick;
        rec.outcome = entry.outcome;
        rec.thrown = entry.thrown;
        rec.decoded = entry.decoded;
      } catch (err) {
        rec.probeError = String(err?.message ?? err).slice(0, 200);
      }
      items.push(rec);
    }
    return { items };
  },

  /** S6：图标提取若干轮，每轮记同步占用与心跳。 */
  async iconCapture(params, { addon }) {
    const { pid, hwnd, rounds = 3 } = params;
    const roundsOut = [];
    for (let r = 0; r < rounds; r += 1) {
      const hb = startHeartbeat(5);
      const t0 = performance.now();
      let v;
      let error = null;
      let syncMs;
      try {
        const p = addon.applicationIconPngAsync(pid, hwnd);
        syncMs = round1(performance.now() - t0);
        v = await p;
      } catch (err) {
        syncMs = round1(performance.now() - t0);
        error = `${err?.name ?? "Error"}: ${String(err?.message ?? err).slice(0, 200)}`;
      }
      const heartbeat = hb.stop();
      roundsOut.push({
        round: r,
        syncMs,
        totalMs: round1(performance.now() - t0),
        heartbeat,
        error,
        icon: summarizeIcon(v),
        b64: v && typeof v === "string" ? v : null,
      });
    }
    return { pid, hwnd, rounds: roundsOut };
  },

  /** S7：截屏就绪门禁与探针窗口枚举（无参 / 多参）。 */
  async statusProbe(params, { addon }) {
    const call = async (method, args = []) => {
      const res = await invokeAddonMethod(addon, method, args, 5000);
      if (res.kind === "sync_return") return { kind: res.kind, value: deserValue(res.value) };
      if (res.kind === "sync_throw") return { kind: res.kind, thrown: thrownOf(res) };
      return { kind: res.kind };
    };
    return {
      supported: await call("isScreenCaptureSupported"),
      status: await call("screenCaptureStatus"),
      supportedExtra: await call("isScreenCaptureSupported", [1, "x", null]),
      statusExtra: await call("screenCaptureStatus", [1, "x", null]),
      probeWindows: await call("screenCaptureProbeWindows"),
    };
  },

  /** S2：被测 addon 自己的 Surface 归属视图（根窗与弹窗的 surface_kind / relation / layer），只作对照上下文。 */
  async surfaces(params, { addon }) {
    const { pid, rootHwnd, popupHwnd } = params;
    const res = await invokeAddonMethod(addon, "enumerateSurfacesForFrame", [pid, rootHwnd], 10000);
    if (res.kind !== "sync_return") {
      return { kind: res.kind, thrown: res.kind === "sync_throw" ? thrownOf(res) : undefined };
    }
    const report = deserValue(res.value);
    if (!report || typeof report !== "object") return { kind: "sync_return", value: report === undefined ? "<undefined>" : report };
    const all = Array.isArray(report.surfaces) ? report.surfaces : [];
    const pick = (s) =>
      s && typeof s === "object"
        ? {
            window_id: s.window_id,
            pid: s.pid,
            surface_kind: s.surface_kind,
            relation: s.relation,
            layer: s.layer,
            bounds: Array.isArray(s.bounds) ? [...s.bounds] : s.bounds ?? null,
            class_name: s.class_name ?? null,
          }
        : s;
    return {
      kind: "sync_return",
      keys: Object.keys(report),
      surfaceCount: all.length,
      root: all.find((s) => s?.window_id === rootHwnd) ? pick(all.find((s) => s?.window_id === rootHwnd)) : null,
      popup: all.find((s) => s?.window_id === popupHwnd) ? pick(all.find((s) => s?.window_id === popupHwnd)) : null,
    };
  },
};

// =============================================================================
// W12 探针：驱动侧（夹具 / 场景编排 / 双端比对 / 报告）
// =============================================================================

const VK_ESCAPE = 0x1b;
// 官方 screenCaptureProbeWindows 每项的键集（x64/arm64 实证）
const PROBE_WINDOW_KEYS = ["acceptsLeftMouseDown", "bounds", "layer", "onScreen", "ownerActive", "ownerBundleId", "ownerName", "ownerPid", "title", "windowId"];
const WS_EX_LAYERED = 0x80000;

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

const same = (a, b) => canonical(a) === canonical(b);

function structuralOf(entry, popupHwnd = null) {
  if (!entry) return null;
  if (entry.outcome && typeof entry.outcome === "object") {
    const o = entry.outcome;
    const normList = (arr) =>
      Array.isArray(arr)
        ? arr.map((it) =>
            popupHwnd && it && typeof it === "object" && it.window_id === popupHwnd ? { ...it, window_id: "<popup>" } : it,
          )
        : arr ?? null;
    return {
      kind: entry.kind,
      ok: o.ok ?? null,
      error: o.error ?? null,
      format: o.format ?? null,
      width: o.width ?? null,
      height: o.height ?? null,
      bounds: o.bounds ?? null,
      keys: [...(o.keys ?? [])].sort(),
      captured: normList(o.captured),
      gaps: normList(o.gaps),
      value: o.kind && o.kind !== "object" ? o : null,
      thrown: entry.thrown ?? null,
      settledWithinTick: entry.settledWithinTick ?? null,
    };
  }
  return { kind: entry.kind, thrown: entry.thrown ?? null, settledWithinTick: entry.settledWithinTick ?? null };
}

// 检查项：kind = equal（两侧逐值相等）| expect（两侧各自满足契约）| bounded（我方相对官方的容差上界）| info（只记录）
function checkEqual(id, official, rebuilt, note = "") {
  return { id, kind: "equal", status: same(official, rebuilt) ? "PASS" : "FAIL", side: "both", official, rebuilt, note };
}
function checkBounded(id, official, rebuilt, limit, ok) {
  return { id, kind: "bounded", status: ok ? "PASS" : "FAIL", side: "rebuilt", official, rebuilt, limit };
}
function checkInfo(id, official, rebuilt, note = "") {
  return { id, kind: "info", status: "INFO", side: "both", official, rebuilt, note };
}
// 双侧 expect：官方违反记 OFFICIAL_BASELINE_VIOLATION（探针假设或环境与官方不符，不算我方对齐失败），我方违反记 FAIL。
function expectBoth(id, pick, ok, expected) {
  return (off, reb) => {
    const out = [];
    const vo = pick(off);
    const vr = pick(reb);
    const okO = Boolean(ok(vo));
    const okR = Boolean(ok(vr));
    if (okO && okR) out.push({ id, kind: "expect", status: "PASS", side: "both", official: vo, rebuilt: vr, expected });
    else {
      if (!okO) out.push({ id, kind: "expect", status: "OFFICIAL_BASELINE_VIOLATION", side: "official", official: vo, rebuilt: vr, expected });
      if (!okR) out.push({ id, kind: "expect", status: "FAIL", side: "rebuilt", official: vo, rebuilt: vr, expected });
    }
    return out;
  };
}

const isCode = (c) => typeof c === "string" && CAPTURE_ERROR_CODES.has(c);
const isFailureOutcome = (s) => Boolean(s && s.ok === false && isCode(s.error));
const isInvalidTarget = (s) => Boolean(s && s.ok === false && s.error === "invalid_target");

class Fixtures {
  constructor(tool, log) {
    this.tool = tool;
    this.log = log;
    this.notepad = null;
    this.notepadFile = null;
    this.explorer = null;
    this.settings = null;
    this.baselineHandles = new Set();
    this.baselineFacts = null;
    this.notes = [];
    this.systemRoot = process.env.SystemRoot || "C:\\Windows";
  }

  async dismissNags() {
    // Parallels Tools 的「Activation settings」提示框（prl_cc.exe，#32770，TOPMOST）会周期性抢前台并把打开的菜单
    // 顶掉（真机探索实证），属于环境噪声；探针开始前先关掉，且只关 prl_cc.exe 的那一个。
    const facts = await this.tool.facts();
    const nags = facts.windows.filter((w) => w.cls === "#32770" && exeBasename(w.exe) === "prl_cc.exe");
    if (nags.length === 0) return 0;
    await this.tool.act(nags.map((w) => ({ type: "close", hwnd: w.h })), 500);
    this.notes.push(`dismissed ${nags.length} prl_cc nag dialog(s)`);
    return nags.length;
  }

  async waitFor(pred, timeoutMs, stepMs = 150) {
    const t0 = Date.now();
    let facts = await this.tool.facts();
    while (Date.now() - t0 < timeoutMs) {
      const hit = pred(facts);
      if (hit) return { hit, facts };
      await sleep(stepMs);
      facts = await this.tool.facts();
    }
    return { hit: null, facts };
  }

  detached(exe, args) {
    const child = spawn(exe, args, { detached: true, stdio: "ignore", windowsHide: false });
    child.on("error", (err) => this.notes.push(`spawn ${exe}: ${String(err?.message ?? err)}`));
    child.unref();
    return child;
  }

  async up() {
    await this.dismissNags();
    const base = await this.tool.facts();
    this.baselineHandles = new Set(base.windows.map((w) => w.h));
    this.baselineFacts = base;
    // 不按「不在基线句柄集」过滤设置窗：上一轮残留或用户已打开的设置会让 ms-settings: 只是激活同一扇窗
    // （真机实测同句柄 5374836 复用），按基线过滤会永远等不到。
    const isSettings = (w) =>
      w.cls === "ApplicationFrameWindow" &&
      isAppWindow(w) &&
      w.w > 400 &&
      typeof w.title === "string" &&
      w.title.length > 0 &&
      exeBasename(w.exe) === "applicationframehost.exe";

    // 设置（UWP 宿主）冷启动可达 30s 以上，先发起，最后再等它
    this.detached(path.join(this.systemRoot, "explorer.exe"), ["ms-settings:"]);

    this.notepadFile = path.join(os.tmpdir(), `w12-probe-fixture-${process.pid}.txt`);
    fs.writeFileSync(this.notepadFile, "W12 probe fixture line1\r\nline2 中文\r\n");
    this.detached(path.join(this.systemRoot, "System32", "notepad.exe"), [this.notepadFile]);
    const np = await this.waitFor(
      (f) => f.windows.find((w) => !this.baselineHandles.has(w.h) && exeBasename(w.exe) === "notepad.exe" && isAppWindow(w) && w.w > 400),
      15000,
    );
    this.notepad = np.hit ? { ...np.hit, exe: np.hit.exe ?? path.join(this.systemRoot, "System32", "notepad.exe") } : null;
    if (!this.notepad) this.notes.push("notepad window not observed after launch");

    this.detached(path.join(this.systemRoot, "explorer.exe"), [this.systemRoot]);
    const ex = await this.waitFor(
      (f) => f.windows.find((w) => !this.baselineHandles.has(w.h) && w.cls === "CabinetWClass" && isAppWindow(w) && w.w > 200),
      15000,
    );
    this.explorer = ex.hit ?? null;
    if (!this.explorer) this.notes.push("explorer CabinetWClass window not observed after launch");

    const st = await this.waitFor((f) => f.windows.find(isSettings), 60000, 300);
    this.settings = st.hit ?? null;
    if (!this.settings) this.notes.push("ApplicationFrameHost ApplicationFrameWindow (ms-settings:) not observed after launch");

    // 夹具全部就位后把记事本拉回前台（设置窗口冷启动完成时会抢前台）
    if (this.notepad) {
      await this.tool.act([{ type: "focus", hwnd: this.notepad.h }], 400);
      const f = await this.tool.facts();
      if (f.fg !== this.notepad.h) this.notes.push(`notepad not foreground after fixture setup (fg=${f.fg})`);
    }
    return this;
  }

  summary() {
    const pick = (w) =>
      w
        ? { h: w.h, pid: w.pid, cls: w.cls, title: w.title, rect: [w.x, w.y, w.w, w.hh], exb: w.exb, ex: w.ex, exe: w.exe }
        : null;
    return { notepad: pick(this.notepad), explorer: pick(this.explorer), settings: pick(this.settings), notes: [...this.notes] };
  }

  findPopup(facts, root, cls) {
    const cand = facts.windows.filter(
      (w) =>
        w.h !== root.h &&
        w.pid === root.pid &&
        !w.iconic &&
        w.cloaked === 0 &&
        w.w > 50 &&
        w.hh > 20 &&
        Array.isArray(w.exb) &&
        w.exb[2] > 50 &&
        w.exb[3] > 20,
    );
    return cand.find((w) => w.cls === cls) ?? cand[0] ?? null;
  }

  async popupState(popup) {
    const facts = await this.tool.facts();
    const w = facts.windows.find((x) => x.h === popup.h);
    return { visible: Boolean(w), cloaked: w?.cloaked ?? null, exb: w?.exb ?? null, fg: facts.fg === popup.h ? "popup" : facts.fg === popup.owner || facts.fg ? "other" : "none" };
  }

  async openPopup(def, root) {
    const cx = Math.round(root.x + root.w * 0.5);
    const cy = Math.round(root.y + root.hh * 0.6);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await this.dismissNags();
      const key = def.open === "rclick" ? null : def.open === "alt+f" ? { type: "altkey", vk: 0x46 } : { type: "ctrlkey", vk: 0x46 };
      const actions = [{ type: "focus", hwnd: root.h }];
      if (def.open === "rclick") actions.push({ type: "moveCursor", x: cx, y: cy }, { type: "rclick", x: cx, y: cy });
      // 查找对话框：先左键点编辑区把键盘焦点放回文本框——Alt+F/Esc 之后焦点会留在菜单栏，Ctrl+F 被菜单栏吞掉（真机实测）
      else if (def.open === "findDialog") actions.push({ type: "lclick", x: cx, y: cy }, key);
      else actions.push(key);
      const f0 = await this.tool.act(actions, def.open === "rclick" ? 700 : 500);
      const found = await this.waitFor((f) => this.findPopup(f, root, def.cls), def.open === "findDialog" ? 4000 : 2500, 100);
      const facts = found.facts;
      const popup = this.findPopup(facts, root, def.cls);
      if (popup) {
        if (def.open === "findDialog" && popup.owner !== root.h) {
          this.notes.push(`find dialog owner=${popup.owner} != root ${root.h}`);
        }
        return { popup, facts };
      }
      if (f0.fg !== root.h) {
        this.notes.push(`focus failed on attempt ${attempt} for ${def.kind} (fg=${f0.fg}, want ${root.h})`);
        await sleep(400);
        continue;
      }
      return { popup: null, facts, reason: `${def.kind} popup (class ${def.cls}) not observed (fg=${f0.fg})` };
    }
    return { popup: null, facts: null, reason: `${def.kind} popup not observed after 2 attempts` };
  }

  async closePopup(def, root, popup) {
    if (!popup) return true;
    if (def.close === "wmclose") {
      await this.tool.act([{ type: "close", hwnd: popup.h }], 500);
    } else {
      for (let i = 0; i < 2; i += 1) {
        await this.tool.act([{ type: "key", vk: VK_ESCAPE }], 350);
        const facts = await this.tool.facts();
        if (!facts.windows.some((w) => w.h === popup.h)) return true;
      }
    }
    return !(await this.tool.facts()).windows.some((w) => w.h === popup.h);
  }

  async closeWindow(handle) {
    await this.tool.act([{ type: "close", hwnd: handle }], 900);
    return !(await this.tool.facts()).windows.some((w) => w.h === handle);
  }

  async ensureColorPair() {
    if (this.colorPair) return this.colorPair;
    // 同进程高对比 WinForms 双窗夹具（深蓝根窗 + 亮黄全内叠窗 + 亮绿半出界裁切窗，均为无 owner 顶层窗）：
    // 真机实测官方 WGC CreateForWindow 拒绝 #32768 菜单与带 owner 的 #32770 对话框，而接受同进程无 owner 顶层窗；
    // 用此夹具驱动官方与我方同时走通 captured.length>=2 的真实像素合成与边界裁切路径。
    const psScript = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$code = @'
using System;
using System.Runtime.InteropServices;
public static class W12ColorDw {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L,T,R,B; }
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int a, out RECT r, int cb);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  public static int[] Exb(IntPtr h) { RECT r; DwmGetWindowAttribute(h, 9, out r, Marshal.SizeOf(typeof(RECT))); return new int[]{r.L,r.T,r.R-r.L,r.B-r.T}; }
}
'@
Add-Type -TypeDefinition $code -Language CSharp
[W12ColorDw]::SetProcessDPIAware() | Out-Null

$root = New-Object System.Windows.Forms.Form
$root.Text = 'W12CompositeRoot'; $root.StartPosition = 'Manual'; $root.Location = New-Object System.Drawing.Point(220,220); $root.Size = New-Object System.Drawing.Size(900,700); $root.BackColor = [System.Drawing.Color]::FromArgb(20,40,180)
$inside = New-Object System.Windows.Forms.Form
$inside.Text = 'W12CompositeInside'; $inside.StartPosition = 'Manual'; $inside.Location = New-Object System.Drawing.Point(380,340); $inside.Size = New-Object System.Drawing.Size(340,220); $inside.BackColor = [System.Drawing.Color]::FromArgb(240,220,20)
$clipped = New-Object System.Windows.Forms.Form
$clipped.Text = 'W12CompositeClipped'; $clipped.StartPosition = 'Manual'; $clipped.Location = New-Object System.Drawing.Point(920,660); $clipped.Size = New-Object System.Drawing.Size(340,220); $clipped.BackColor = [System.Drawing.Color]::FromArgb(20,220,40)

# Node spawn({windowsHide:true}) 传 STARTF_USESHOWWINDOW=SW_HIDE，会被进程首次 ShowWindow 消费导致 $root 隐藏，显式 ShowWindow(SW_SHOW=5) 复显。
$root.Show(); [W12ColorDw]::ShowWindow($root.Handle, 5) | Out-Null
$inside.Show(); [W12ColorDw]::ShowWindow($inside.Handle, 5) | Out-Null
$clipped.Show(); [W12ColorDw]::ShowWindow($clipped.Handle, 5) | Out-Null
for ($i = 0; $i -lt 15; $i++) { [System.Windows.Forms.Application]::DoEvents(); Start-Sleep -Milliseconds 30 }

$pidSelf = [System.Diagnostics.Process]::GetCurrentProcess().Id
$exe = (Get-Process -Id $pidSelf).MainModule.FileName
$info = @{
  ok = $true; pid = $pidSelf; exe = $exe
  root = @{ h = $root.Handle.ToInt64(); exb = [W12ColorDw]::Exb($root.Handle) }
  inside = @{ h = $inside.Handle.ToInt64(); exb = [W12ColorDw]::Exb($inside.Handle) }
  clipped = @{ h = $clipped.Handle.ToInt64(); exb = [W12ColorDw]::Exb($clipped.Handle) }
}
[Console]::Out.WriteLine(($info | ConvertTo-Json -Compress -Depth 4))
[Console]::Out.Flush()

$reader = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), [System.Text.Encoding]::UTF8)
$readTask = $reader.ReadLineAsync()
while (-not $readTask.IsCompleted) {
  [System.Windows.Forms.Application]::DoEvents()
  Start-Sleep -Milliseconds 30
}
try { $clipped.Close(); $inside.Close(); $root.Close() } catch {}
`;
    const enc = Buffer.from(psScript, "utf16le").toString("base64");
    const child = spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-STA", "-EncodedCommand", enc], {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    const stderr = [];
    child.stderr.on("data", (d) => stderr.push(String(d)));
    const info = await new Promise((resolve, reject) => {
      let buf = "";
      const timer = setTimeout(() => reject(new Error(`colorPair fixture boot timeout: ${stderr.join("").slice(0, 300)}`)), 25000);
      child.stdout.on("data", (chunk) => {
        buf += String(chunk);
        const idx = buf.indexOf("\n");
        if (idx >= 0) {
          const line = buf.slice(0, idx).trim();
          clearTimeout(timer);
          try {
            resolve(JSON.parse(line));
          } catch (err) {
            reject(new Error(`colorPair bad json: ${line.slice(0, 200)} (${err.message})`));
          }
        }
      });
      child.once("exit", (code) => {
        clearTimeout(timer);
        reject(new Error(`colorPair exited early code=${code}: ${stderr.join("").slice(0, 300)}`));
      });
    });
    this.colorPair = { child, info };
    return this.colorPair;
  }

  async closeColorPair() {
    if (!this.colorPair) return "absent";
    const { child } = this.colorPair;
    this.colorPair = null;
    try {
      child.stdin.write("exit\n");
      child.stdin.end();
    } catch {
      // ignore
    }
    const exited = await new Promise((resolve) => {
      const t = setTimeout(() => resolve(false), 3000);
      child.once("exit", () => {
        clearTimeout(t);
        resolve(true);
      });
    });
    if (!exited) {
      try {
        child.kill();
      } catch {
        // ignore
      }
      return "killed";
    }
    return "closed";
  }

  async down() {
    const out = {};
    try {
      out.colorPair = await this.closeColorPair();
      // 先收掉记事本进程名下的弹出体（菜单 / 对话框），再关主窗；主窗有模态对话框时 WM_CLOSE 会被挡住
      await this.tool.act([{ type: "key", vk: VK_ESCAPE }], 300);
      const facts = await this.tool.facts();
      const np = this.notepad;
      if (np) {
        for (const w of facts.windows.filter((x) => x.pid === np.pid && x.h !== np.h && (x.cls === "#32770" || x.cls === "#32768"))) {
          await this.tool.act([{ type: "close", hwnd: w.h }], 300);
        }
      }
      for (const [name, handle] of [
        ["notepad", this.notepad?.h],
        ["explorer", this.explorer?.h],
        ["settings", this.settings?.h],
      ]) {
        if (!Number.isInteger(handle)) {
          out[name] = "absent";
          continue;
        }
        out[name] = (await this.closeWindow(handle)) ? "closed" : "still-open";
      }
      // 记事本若因残留（如首次运行提示）未随 WM_CLOSE 退出，兜底结束进程：夹具文件由本探针创建，无用户数据。
      if (out.notepad === "still-open") {
        await new Promise((resolve) => {
          const p = spawn("taskkill", ["/F", "/IM", "notepad.exe"], { stdio: "ignore", windowsHide: true });
          p.on("exit", () => resolve());
          p.on("error", () => resolve());
        });
        out.notepad = "taskkill-fallback";
      }
    } catch (err) {
      out.error = String(err?.message ?? err).slice(0, 200);
    }
    try {
      if (this.notepadFile && fs.existsSync(this.notepadFile)) fs.unlinkSync(this.notepadFile);
    } catch {
      // ignore
    }
    return out;
  }
}

function parseCliArgs(argv) {
  const opts = {
    orig: undefined,
    rebuilt: undefined,
    electron: undefined,
    out: undefined,
    only: undefined,
    dumpPng: false,
    opTimeoutMs: 120000,
    selftest: false,
    worker: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--selftest") opts.selftest = true;
    else if (a === "--dump-png") opts.dumpPng = true;
    else if (a === "--worker") {
      opts.worker = true;
      i += 1;
    } else if (a === "--orig") opts.orig = argv[++i];
    else if (a.startsWith("--orig=")) opts.orig = a.slice("--orig=".length);
    else if (a === "--rebuilt") opts.rebuilt = argv[++i];
    else if (a.startsWith("--rebuilt=")) opts.rebuilt = a.slice("--rebuilt=".length);
    else if (a === "--electron") opts.electron = argv[++i];
    else if (a.startsWith("--electron=")) opts.electron = a.slice("--electron=".length);
    else if (a === "--out") opts.out = argv[++i];
    else if (a.startsWith("--out=")) opts.out = a.slice("--out=".length);
    else if (a === "--only") opts.only = argv[++i];
    else if (a.startsWith("--only=")) opts.only = a.slice("--only=".length);
    else if (a === "--op-timeout-ms") opts.opTimeoutMs = Number(argv[++i]) || 120000;
    else if (a.startsWith("--op-timeout-ms=")) opts.opTimeoutMs = Number(a.slice("--op-timeout-ms=".length)) || 120000;
    else throw new Error(`未知参数: ${a}`);
  }
  return opts;
}

async function runSideScenario(host, name, params, opTimeoutMs) {
  const res = await host.request({ op: "scenario", name, params }, opTimeoutMs);
  if (!res.ok) {
    const err = new Error(res.error ?? "worker request failed");
    err.workerCrashed = Boolean(res.crashed);
    err.workerTimeout = Boolean(res.timeout);
    throw err;
  }
  return res.value;
}

// 复合截图参数矩阵（root = 真实记事本窗口）
function compositeMatrix(root, extraWindow) {
  const R = {
    windowId: root.h,
    pid: root.pid,
    expectedCanonicalBundleId: root.exe,
    expectedBounds: root.exb,
  };
  const bogusPopup = (i, bounds = [0, 0, 10, 10]) => ({ windowId: 999999000 + i, pid: 999999, expectedBounds: bounds });
  const popups = (n) => Array.from({ length: n }, (_, i) => bogusPopup(i));
  const items = [
    { id: "non-object", payload: "x" },
    { id: "null", payload: null },
    { id: "array", payload: [R] },
    { id: "missing-root", payload: { popups: [bogusPopup(1)] } },
    { id: "root-non-object", payload: { root: 123, popups: [bogusPopup(1)] } },
    { id: "missing-bundle", payload: { root: { windowId: R.windowId, pid: R.pid, expectedBounds: R.expectedBounds }, popups: [bogusPopup(1)] } },
    { id: "bundle-blank", payload: { root: { ...R, expectedCanonicalBundleId: "   " }, popups: [bogusPopup(1)] } },
    { id: "bundle-non-string", payload: { root: { ...R, expectedCanonicalBundleId: 123 }, popups: [bogusPopup(1)] } },
    { id: "missing-pid", payload: { root: { windowId: R.windowId, expectedCanonicalBundleId: R.exe, expectedBounds: R.expectedBounds }, popups: [bogusPopup(1)] } },
    { id: "pid-bogus", payload: { root: { ...R, pid: 999999 }, popups: [bogusPopup(1)] } },
    { id: "missing-bounds", payload: { root: { windowId: R.windowId, pid: R.pid, expectedCanonicalBundleId: R.exe }, popups: [bogusPopup(1)] } },
    { id: "bounds-nonfinite", payload: { root: { ...R, expectedBounds: [0, 0, Infinity, 10] }, popups: [bogusPopup(1)] } },
    { id: "bounds-nonpositive", payload: { root: { ...R, expectedBounds: [0, 0, 0, 10] }, popups: [bogusPopup(1)] } },
    { id: "bounds-arity3", payload: { root: { ...R, expectedBounds: [0, 0, 10] }, popups: [bogusPopup(1)] } },
    { id: "bounds-non-array", payload: { root: { ...R, expectedBounds: "0,0,10,10" }, popups: [bogusPopup(1)] } },
    { id: "windowid-fraction", payload: { root: { ...R, windowId: R.windowId + 0.5 }, popups: [bogusPopup(1)] } },
    { id: "windowid-string", payload: { root: { ...R, windowId: String(R.windowId) }, popups: [bogusPopup(1)] } },
    { id: "windowid-zero", payload: { root: { ...R, windowId: 0 }, popups: [bogusPopup(1)] } },
    { id: "bogus-root", payload: { root: { windowId: 999999123, pid: 999999, expectedCanonicalBundleId: "C:\\nope\\nope.exe", expectedBounds: [0, 0, 100, 100] }, popups: [bogusPopup(1)] } },
    { id: "popups-missing", payload: { root: R } },
    { id: "popups-non-array", payload: { root: R, popups: "x" } },
    { id: "popups-null", payload: { root: R, popups: null } },
    { id: "popups-empty", payload: { root: R, popups: [] } },
    { id: "popups-65", payload: { root: R, popups: popups(65) } },
    { id: "popups-64-bogus-outside-root", payload: { root: R, popups: popups(64) } },
    { id: "popups-64-bogus-inside-root", payload: { root: R, popups: popups(64, [600, 600, 10, 10]) } },
    { id: "popups-1-bogus-outside-root", payload: { root: R, popups: popups(1) } },
    { id: "popups-1-bogus-inside-root", payload: { root: R, popups: popups(1, [600, 600, 10, 10]) } },
    { id: "popup-missing-bounds", payload: { root: R, popups: [{ windowId: 123456, pid: 456789 }] } },
    { id: "popup-missing-pid", payload: { root: R, popups: [{ windowId: 123456, expectedBounds: [0, 0, 10, 10] }] } },
    { id: "popup-null", payload: { root: R, popups: [null] } },
    { id: "popup-bounds-nonpositive", payload: { root: R, popups: [{ windowId: 123456, pid: 456789, expectedBounds: [0, 0, 0, 0] }] } },
    { id: "popup-is-root-wrong-pid", payload: { root: R, popups: [{ windowId: R.windowId, pid: 999999, expectedBounds: R.expectedBounds }] } },
    { id: "popup-is-root", payload: { root: R, popups: [{ windowId: R.windowId, pid: R.pid, expectedBounds: R.expectedBounds }] } },
  ];
  // 另一个真实窗口（资源管理器）当 popup：真实存在、pid 与 root 不同、bounds 取其扩展框——甄别「伪 popup 被同步拒」的判定依据
  if (extraWindow) {
    items.push({ id: "popup-other-real-window", payload: { root: R, popups: [{ windowId: extraWindow.h, pid: extraWindow.pid, expectedBounds: extraWindow.exb }] } });
    items.push({ id: "popup-other-real-window-shifted", payload: { root: R, popups: [{ windowId: extraWindow.h, pid: extraWindow.pid, expectedBounds: [extraWindow.exb[0] + 1, extraWindow.exb[1], extraWindow.exb[2], extraWindow.exb[3]] }] } });
    items.push({ id: "popup-other-real-window-wrong-pid", payload: { root: R, popups: [{ windowId: extraWindow.h, pid: 999999, expectedBounds: extraWindow.exb }] } });
  }
  return items.map((it) => ({ id: `composite:${it.id}`, method: "captureWindowPngCompositeAsync", args: [it.payload] }));
}

function boundaryMatrix(root, primaryBounds) {
  return [
    { id: "monitor:bogus", method: "captureMonitorPngAsync", args: [[999999]] },
    { id: "monitor:no-args", method: "captureMonitorPngAsync", args: [] },
    { id: "monitor:zero-size", method: "captureMonitorPngAsync", args: [[0, 0, 0, 0]] },
    { id: "monitor:arity3", method: "captureMonitorPngAsync", args: [[0, 0, 10]] },
    { id: "monitor:arity5", method: "captureMonitorPngAsync", args: [[0, 0, 10, 10, 1]] },
    { id: "monitor:non-numeric", method: "captureMonitorPngAsync", args: [[0, 0, "w", 1]] },
    { id: "monitor:non-array", method: "captureMonitorPngAsync", args: ["0,0,10,10"] },
    { id: "monitor:negative-size", method: "captureMonitorPngAsync", args: [[0, 0, -10, 10]] },
    { id: "monitor:negative-origin", method: "captureMonitorPngAsync", args: [[-16, -16, 16, 16]] },
    { id: "monitor:offscreen-origin", method: "captureMonitorPngAsync", args: [[primaryBounds[2] + 8, primaryBounds[3] + 8, 64, 64]] },
    { id: "monitor:oversize-width-16385", method: "captureMonitorPngAsync", args: [[0, 0, 16385, 8]] },
    { id: "monitor:oversize-height-16385", method: "captureMonitorPngAsync", args: [[0, 0, 8, 16385]] },
    { id: "monitor:oversize-pixels-33M", method: "captureMonitorPngAsync", args: [[0, 0, 5800, 5800]] },
    { id: "monitor:huge", method: "captureMonitorPngAsync", args: [[0, 0, 100000, 100000]] },
    { id: "monitor:full-primary", method: "captureMonitorPngAsync", args: [primaryBounds] },
    { id: "monitor:subrect-64", method: "captureMonitorPngAsync", args: [[0, 0, 64, 64]] },
    { id: "window:no-args", method: "captureWindowPngVerifiedAsync", args: [] },
    { id: "window:zero-hwnd", method: "captureWindowPngVerifiedAsync", args: [0, 1, "C:\\Windows\\explorer.exe"] },
    { id: "window:bogus-hwnd", method: "captureWindowPngVerifiedAsync", args: [999999123, 999999, "C:\\nope\\nope.exe"] },
    { id: "window:missing-bundle", method: "captureWindowPngVerifiedAsync", args: [root.h, root.pid] },
    { id: "window:wrong-pid", method: "captureWindowPngVerifiedAsync", args: [root.h, 999999, root.exe, root.exb] },
    { id: "window:wrong-bundle", method: "captureWindowPngVerifiedAsync", args: [root.h, root.pid, "C:\\nope\\nope.exe", root.exb] },
    { id: "window:blank-bundle", method: "captureWindowPngVerifiedAsync", args: [root.h, root.pid, "", root.exb] },
    { id: "window:wrong-bounds", method: "captureWindowPngVerifiedAsync", args: [root.h, root.pid, root.exe, [0, 0, 100, 100]] },
    { id: "window:bounds-shifted-1px", method: "captureWindowPngVerifiedAsync", args: [root.h, root.pid, root.exe, [root.exb[0] + 1, root.exb[1], root.exb[2], root.exb[3]]] },
    { id: "window:bounds-arity3", method: "captureWindowPngVerifiedAsync", args: [root.h, root.pid, root.exe, [0, 0, 10]] },
    { id: "window:valid", method: "captureWindowPngVerifiedAsync", args: [root.h, root.pid, root.exe, root.exb] },
    { id: "window:valid-no-bounds", method: "captureWindowPngVerifiedAsync", args: [root.h, root.pid, root.exe] },
    { id: "window:bundle-case-insensitive", method: "captureWindowPngVerifiedAsync", args: [root.h, root.pid, root.exe.toUpperCase(), root.exb] },
    { id: "image:valid", method: "captureWindowImage", args: [root.h] },
    { id: "image:bogus-hwnd", method: "captureWindowImage", args: [999999999] },
    { id: "image:zero-hwnd", method: "captureWindowImage", args: [0] },
    { id: "image:no-args", method: "captureWindowImage", args: [] },
    { id: "icon:zero-pid", method: "applicationIconPngAsync", args: [0] },
    { id: "icon:negative-pid", method: "applicationIconPngAsync", args: [-1] },
    { id: "icon:non-numeric-pid", method: "applicationIconPngAsync", args: ["123"] },
    { id: "icon:bogus-pid", method: "applicationIconPngAsync", args: [999999999] },
    { id: "icon:no-args", method: "applicationIconPngAsync", args: [] },
  ];
}

// 弹窗夹具种类：官方 helper 的 selectCompositePopups 只把 surface_kind ∈ {owned_popup, menu_popup} 的 Surface 作为 popups，
// 这里按两类各备一种真实弹窗，逐种记录官方/我方的「单独抓弹窗」与「复合截图」返回及调用期间的弹窗存活状态。
const POPUP_KINDS = [
  { kind: "contextMenu", label: "右键菜单弹窗（#32768 menu_popup，无 owner）", cls: "#32768", open: "rclick", close: "escape" },
  { kind: "altFMenu", label: "Alt+F 文件菜单弹窗（#32768 menu_popup，owner=根窗）", cls: "#32768", open: "alt+f", close: "escape" },
  { kind: "findDialog", label: "Ctrl+F 查找对话框（#32770 owned_popup，owner=根窗，非工具窗）", cls: "#32770", open: "findDialog", close: "wmclose" },
];

const geomOf = (p) =>
  p
    ? {
        cls: p.cls,
        pid: p.pid,
        exb: p.exb,
        title: p.title,
        ownerIsRoot: p.ownerIsRoot ?? null,
        topmost: Boolean(p.ex & WS_EX_TOPMOST),
        toolwindow: Boolean(p.ex & WS_EX_TOOLWINDOW),
        layered: Boolean(p.ex & WS_EX_LAYERED),
      }
    : null;

function summarizeWindow(w, rootH = null) {
  if (!w) return null;
  return { h: w.h, pid: w.pid, cls: w.cls, title: w.title, owner: w.owner, ownerIsRoot: rootH !== null ? w.owner === rootH : null, exb: w.exb, rect: [w.x, w.y, w.w, w.hh], ex: w.ex, exe: w.exe };
}

function compositeRect(rootBounds, popupBounds) {
  return { x: popupBounds[0] - rootBounds[0], y: popupBounds[1] - rootBounds[1], w: popupBounds[2], h: popupBounds[3] };
}

function decodeB64(b64) {
  if (typeof b64 !== "string" || b64.length === 0) return null;
  try {
    return decodePngRgba(Buffer.from(b64, "base64"));
  } catch {
    return null;
  }
}

// 弹窗区像素合成证据：B(复合) 对 A(无弹窗基线) 的区域内/外差异占比；B 的弹窗贴片对 P(单独抓弹窗) 的对齐。
function compositeMetrics(kind, root, popup, baselineA = null) {
  const A = decodeB64((baselineA ?? kind.A)?.pngB64);
  const B = decodeB64(kind.B?.pngB64);
  const P = decodeB64(kind.P?.pngB64);
  const metrics = {};
  const rect = compositeRect(root.expectedBounds, popup.exb);
  metrics.popupRectInCanvas = [rect.x, rect.y, rect.w, rect.h];
  if (A && B && A.width === B.width && A.height === B.height) {
    metrics.insideDiffRatio = round3(diffRatio(A, B, rect, 16));
    metrics.outsideDiffRatio = round3(diffRatioOutside(A, B, rect, 16));
  }
  if (B && P) metrics.patchAlign = patchAlign(B, P, rect);
  return metrics;
}

let dumpDir = null;
function writeDump(name, bytes) {
  try {
    fs.mkdirSync(dumpDir, { recursive: true });
    fs.writeFileSync(path.join(dumpDir, name), bytes);
  } catch {
    // 证据落盘失败不影响判定
  }
}

function dumpEntry(prefix, entry) {
  if (!dumpDir || !entry?.pngB64) return;
  writeDump(`${prefix}.png`, Buffer.from(entry.pngB64, "base64"));
}

function buildScenarios(ctx) {
  const { fx, tool, opTimeoutMs, dump } = ctx;
  const scenarios = [];
  const rootTarget = () => {
    const w = fx.notepad;
    if (!w) return null;
    return { windowId: w.h, pid: w.pid, expectedCanonicalBundleId: w.exe, expectedBounds: w.exb };
  };
  const call = async (side, method, args, keepPng = false) => {
    const v = await runSideScenario(side.host, "captureOnce", { method, args, keepPng }, opTimeoutMs);
    return v.entry;
  };

  scenarios.push({
    id: "S7-status-probe",
    title: "isScreenCaptureSupported / screenCaptureStatus（无参 / 多参）与 screenCaptureProbeWindows 对独立事实复核",
    needs: [],
    async run(side) {
      const facts = await tool.facts();
      const v = await runSideScenario(side.host, "statusProbe", {}, opTimeoutMs);
      return { facts: { session: facts.session, fg: facts.fg, screen: [facts.screenW, facts.screenH], windows: facts.windows }, ...v };
    },
    compare(off, reb) {
      const checks = [];
      const mapById = (s) => {
        const byId = new Map();
        for (const e of Array.isArray(s.probeWindows?.value) ? s.probeWindows.value : []) {
          if (e && typeof e === "object") byId.set(e.windowId, e);
        }
        return byId;
      };
      const mo = mapById(off);
      const mr = mapById(reb);
      // 取两侧共同存活窗口交集对齐（剔除期间由其他场景/系统短暂开启的窗口，每侧独立全量事实校验见下方循环）
      const sharedIds = [...mo.keys()].filter((id) => mr.has(id)).sort((x, y) => x - y);
      const projMap = (m) => ({
        sharedCount: sharedIds.length,
        entries: sharedIds.map((id) => {
          const e = m.get(id);
          return {
            windowId: id,
            keys: Object.keys(e).sort(),
            layer: e.layer,
            onScreen: e.onScreen,
            acceptsLeftMouseDown: e.acceptsLeftMouseDown,
            ownerActive: typeof e.ownerActive,
            title: e.title === null ? null : typeof e.title,
            ownerName: e.ownerName === null ? null : typeof e.ownerName,
            ownerPid: typeof e.ownerPid,
            ownerBundleId: typeof e.ownerBundleId,
            boundsKeys: e.bounds && typeof e.bounds === "object" ? Object.keys(e.bounds).sort() : null,
            boundsTypes: e.bounds && typeof e.bounds === "object" ? Object.values(e.bounds).map((x) => typeof x) : null,
          };
        }),
      });
      checks.push(checkEqual("isScreenCaptureSupported()", off.supported, reb.supported));
      checks.push(checkEqual("screenCaptureStatus()", off.status, reb.status));
      checks.push(checkEqual("isScreenCaptureSupported(1,'x',null)", off.supportedExtra, reb.supportedExtra));
      checks.push(checkEqual("screenCaptureStatus(1,'x',null)", off.statusExtra, reb.statusExtra));
      checks.push(checkEqual("screenCaptureProbeWindows(): 共同窗口键集/layer/onScreen/title 类型/bounds 形态（按 windowId 对齐）", projMap(mo), projMap(mr)));
      checks.push(...expectBoth("supported() 返回布尔", (s) => s.supported?.value, (v) => typeof v === "boolean", "boolean")(off, reb));
      checks.push(
        ...expectBoth("status() ∈ {granted,unknown,denied}", (s) => s.status?.value, (v) => ["granted", "unknown", "denied"].includes(v), "granted|unknown|denied")(
          off,
          reb,
        ),
      );
      // 与独立事实逐窗复核（每侧各自的事实快照）：键集、layer=TOPMOST、无名窗 title 为 null、pid / 路径 / 扩展框 / onScreen
      for (const [side, s] of [["official", off], ["rebuilt", reb]]) {
        const byId = new Map();
        for (const e of s.probeWindows?.value ?? []) if (e && typeof e === "object") byId.set(e.windowId, e);
        const factsById = new Map((s.facts?.windows ?? []).map((w) => [w.h, w]));
        const bad = [];
        let matched = 0;
        let unnamed = 0;
        for (const [id, e] of byId) {
          const w = factsById.get(id);
          if (!same(Object.keys(e).sort(), PROBE_WINDOW_KEYS)) bad.push(`#${id}: keys=${Object.keys(e).sort().join(",")}`);
          if (!Number.isInteger(e.layer) || (e.layer !== 0 && e.layer !== 1)) bad.push(`#${id}: layer=${e.layer}`);
          if (!w) continue;
          matched += 1;
          if (e.layer !== ((w.ex & WS_EX_TOPMOST) ? 1 : 0)) bad.push(`#${id}(${w.cls}): layer=${e.layer} topmost=${Boolean(w.ex & WS_EX_TOPMOST)}`);
          if (e.ownerPid !== w.pid) bad.push(`#${id}: ownerPid=${e.ownerPid} pid=${w.pid}`);
          if (typeof e.ownerBundleId !== "string" || e.ownerBundleId.toLowerCase() !== String(w.exe ?? "").toLowerCase()) {
            bad.push(`#${id}: ownerBundleId=${JSON.stringify(e.ownerBundleId)} exe=${w.exe}`);
          }
          if (Array.isArray(w.exb) && e.bounds && typeof e.bounds === "object") {
            const got = [e.bounds.x, e.bounds.y, e.bounds.width, e.bounds.height];
            if (got.some((x, i) => typeof x !== "number" || Math.abs(x - w.exb[i]) > 1)) bad.push(`#${id}(${w.cls}): bounds=${got.join(",")} exb=${w.exb.join(",")}`);
            const onScreen = got[2] > 0 && got[3] > 0 && got[0] < s.facts.screen[0] && got[1] < s.facts.screen[1];
            if (e.onScreen !== onScreen) bad.push(`#${id}: onScreen=${e.onScreen} expected=${onScreen}`);
          }
          if (w.title === "") {
            unnamed += 1;
            if (e.title !== null) bad.push(`#${id}(${w.cls}): unnamed title=${JSON.stringify(e.title)} (must be null)`);
          } else if (e.title !== w.title) bad.push(`#${id}(${w.cls}): title=${JSON.stringify(e.title)} facts=${JSON.stringify(w.title)}`);
          if (e.acceptsLeftMouseDown !== ((w.ex & WS_EX_TRANSPARENT) === 0)) bad.push(`#${id}: acceptsLeftMouseDown=${e.acceptsLeftMouseDown}`);
          if (e.ownerName !== null && (typeof e.ownerName !== "string" || e.ownerName.length === 0)) bad.push(`#${id}: ownerName=${JSON.stringify(e.ownerName)}`);
        }
        const ok = bad.length === 0 && matched >= 1;
        checks.push({
          id: "screenCaptureProbeWindows ↔ 独立事实复核（键集/TOPMOST layer/无名窗 title===null/pid/路径/扩展框/onScreen）",
          kind: "expect",
          status: ok ? "PASS" : side === "official" ? "OFFICIAL_BASELINE_VIOLATION" : "FAIL",
          side,
          official: { entries: byId.size, matched, unnamed, violations: bad.slice(0, 12) },
          rebuilt: { entries: byId.size, matched, unnamed, violations: bad.slice(0, 12) },
          expected: "0 violations, matched>=1",
        });
      }
      return checks;
    },
  });

  scenarios.push({
    id: "S1-concurrent-capture",
    title: "并发 3 路 captureMonitorPngAsync + 3 路 captureWindowPngVerifiedAsync 期间主线程 5ms 心跳",
    needs: ["notepad"],
    async run(side) {
      const f = await tool.facts();
      return runSideScenario(side.host, "concurrentCapture", { monitorBounds: [0, 0, f.screenW, f.screenH], root: rootTarget(), rounds: 1 }, opTimeoutMs);
    },
    compare(off, reb) {
      const checks = [];
      // 修复（W17 终验第 1 轮）：官方并发闸门是模块级互斥量 + try_lock_for(250ms)，抢不到锁的一路立即返回 busy。
      // 6 路同时发起时「几路成功」取决于每路抓图耗时与时序（终验 r1 arm64 实测 okCount 2 vs 3、busy 4 vs 3），
      // 用例名早已声明「哪一路抢到随时序变化不比」，聚合里却仍逐值比较成功路数——那是时序量，不是对齐量。
      // 可比的不变量：总路数与类型多重集、每路只能是「成功」或 busy（不得出现别的错误码或抛错）、成功路宽高按
      // 类型一致；成功路数只留 INFO。抓图的快慢另以「最快一路成功抓图耗时」做有界对照（慢的一侧自然成功更少）。
      const callsOf = (s) => (s.runs ?? []).flatMap((r) => r.calls ?? []);
      const isBusy = (c) => c?.kind === "promise_resolved" && c.outcome?.ok === false && c.outcome?.error === "busy";
      const isOk = (c) => c?.kind === "promise_resolved" && c.outcome?.ok === true && Number.isInteger(c.outcome.width) && Number.isInteger(c.outcome.height);
      const shape = (s) => {
        const calls = callsOf(s);
        const firstDims = {};
        const violations = [];
        for (const c of calls) {
          if (isOk(c)) {
            const dims = `${c.outcome.width}x${c.outcome.height}`;
            if (firstDims[c.callKind] && firstDims[c.callKind] !== dims) violations.push(`${c.callKind}#${c.index}:dims=${dims}!=${firstDims[c.callKind]}`);
            firstDims[c.callKind] = firstDims[c.callKind] ?? dims;
          } else if (!isBusy(c)) {
            violations.push(`${c.callKind ?? "?"}#${c.index}:${c.kind}:${c.outcome?.error ?? c.thrown?.message ?? ""}`);
          }
        }
        return { total: calls.length, callKinds: calls.map((c) => c.callKind).sort(), violations };
      };
      checks.push(checkEqual("6 路并发结果聚合（总路数 / 类型多重集 / 同侧同类成功路宽高一致 / 每路仅「成功或 busy」；成功路数与哪一路抢到随时序变化不比）", shape(off), shape(reb)));
      const dimsByKind = (s) => {
        const out = {};
        for (const c of callsOf(s).filter(isOk)) out[c.callKind] = out[c.callKind] ?? [c.outcome.width, c.outcome.height];
        return out;
      };
      const dimsO = dimsByKind(off);
      const dimsR = dimsByKind(reb);
      const commonKinds = Object.keys(dimsO).filter((k) => k in dimsR);
      const pickCommon = (d) => Object.fromEntries(commonKinds.map((k) => [k, d[k]]));
      checks.push(checkEqual("成功路的宽高按类型跨侧一致（仅比较两侧都有成功路的类型）", pickCommon(dimsO), pickCommon(dimsR)));
      const okCount = (s) => callsOf(s).filter(isOk).length;
      checks.push(...expectBoth("6 路并发至少 1 路成功（互斥闸门容量 ≥ 1，首个持锁者必然完成）", okCount, (v) => v >= 1, ">=1")(off, reb));
      const fastestOkMs = (s) => {
        const ms = callsOf(s).filter(isOk).map((c) => c.ms).filter((v) => typeof v === "number");
        return ms.length > 0 ? Math.min(...ms) : null;
      };
      const fastLimit = round1(Math.max(50, (fastestOkMs(off) ?? 0) * 1.5 + 25));
      checks.push(
        checkBounded(
          "最快一路成功抓图墙钟耗时 ≤ max(50, 官方×1.5+25) ms（成功路的最小耗时，即首个持锁者的纯抓图时间）",
          fastestOkMs(off),
          fastestOkMs(reb),
          fastLimit,
          fastestOkMs(reb) !== null && fastestOkMs(reb) <= fastLimit,
        ),
      );
      const maxLag = (s) => Math.max(0, ...(s.runs ?? []).map((r) => r.heartbeat?.maxLagMs ?? 0));
      const p95 = (s) => Math.max(0, ...(s.runs ?? []).map((r) => r.heartbeat?.p95LagMs ?? 0));
      const maxSync = (s) => Math.max(0, ...(s.runs ?? []).flatMap((r) => r.calls.map((c) => c.syncMs ?? 0)));
      const limit = Math.max(150, round1(maxLag(off) * 1.5 + 25));
      const samples = (s) => (s.runs ?? []).reduce((n, r) => n + (r.heartbeat?.samples ?? 0), 0);
      checks.push(
        checkBounded(
          "并发期间主线程最大心跳延迟 ≤ max(150, 官方×1.5+25) ms 且心跳样本 ≥ 5（蓝图 Layer 1 门禁 max<150ms）",
          maxLag(off),
          maxLag(reb),
          limit,
          maxLag(reb) <= limit && samples(reb) >= 5,
        ),
      );
      const p95Limit = Math.max(50, round1(p95(off) * 1.5 + 10));
      checks.push(checkBounded("并发期间 p95 心跳延迟 ≤ max(50, 官方×1.5+10) ms（蓝图 Layer 1 门禁 p95<50ms）", p95(off), p95(reb), p95Limit, p95(reb) <= p95Limit));
      checks.push(...expectBoth("每路调用 JS 线程同步占用 < 50ms（真 AsyncWorker，不同步跑 WGC）", maxSync, (v) => v < 50, "<50ms")(off, reb));
      const tally = (s) => {
        const calls = callsOf(s);
        const okCalls = calls.filter(isOk);
        return {
          ok: okCalls.length,
          busy: calls.filter(isBusy).length,
          okByKind: okCalls.map((c) => c.callKind).sort(),
          fastestOkMs: fastestOkMs(s),
        };
      };
      checks.push(checkInfo("成功 / busy 路数与成功路类型（随时序变化，仅记录不比）", tally(off), tally(reb)));
      checks.push(checkInfo("空载 5ms 心跳最大延迟（校准）", off.idleHeartbeat, reb.idleHeartbeat));
      checks.push(checkInfo("并发期间主线程最大 / p95 心跳延迟（ms）", { max: maxLag(off), p95: p95(off) }, { max: maxLag(reb), p95: p95(reb) }));
      checks.push(checkInfo("每路 JS 线程同步占用（ms，按 monitor×3 / window×3 顺序）", (off.runs ?? [])[0]?.calls.map((c) => c.syncMs), (reb.runs ?? [])[0]?.calls.map((c) => c.syncMs)));
      return checks;
    },
  });

  scenarios.push({
    id: "S2-composite-popup",
    title: "记事本 + 真实弹窗（右键菜单 / Alt+F 菜单 / 查找对话框）：单独抓弹窗与复合截图结构逐值相等 + 弹窗区真实像素合成验证",
    needs: ["notepad"],
    async run(side) {
      const root = rootTarget();
      const out = { root };
      out.A = await call(side, "captureWindowPngVerifiedAsync", [root.windowId, root.pid, root.expectedCanonicalBundleId, root.expectedBounds], true);
      out.C0 = await call(side, "captureWindowPngCompositeAsync", [{ root, popups: [] }]);
      out.kinds = [];
      for (const def of POPUP_KINDS) {
        const opened = await fx.openPopup(def, fx.notepad);
        const k = { kind: def.kind, label: def.label };
        if (!opened.popup) {
          k.setupFailed = opened.reason;
          k.facts = opened.facts ? summarizeFacts(opened.facts) : null;
          out.kinds.push(k);
          continue;
        }
        const popup = opened.popup;
        k.popup = summarizeWindow(popup, root.windowId);
        k.stateOpen = await fx.popupState(popup);
        try {
          k.surfaces = await runSideScenario(side.host, "surfaces", { pid: root.pid, rootHwnd: root.windowId, popupHwnd: popup.h }, opTimeoutMs);
          k.P = await call(side, "captureWindowPngVerifiedAsync", [popup.h, popup.pid, popup.exe ?? root.expectedCanonicalBundleId, popup.exb], true);
          k.stateAfterP = await fx.popupState(popup);
          k.B = await call(side, "captureWindowPngCompositeAsync", [{ root, popups: [{ windowId: popup.h, pid: popup.pid, expectedBounds: popup.exb }] }], true);
          k.stateAfterB = await fx.popupState(popup);
        } finally {
          await fx.closePopup(def, fx.notepad, popup);
        }
        k.stateClosed = await fx.popupState(popup);
        k.metrics = compositeMetrics(k, root, popup, out.A);
        out.kinds.push(k);
      }
      return out;
    },
    compare(off, reb) {
      const checks = [];
      checks.push(checkEqual("A（无弹窗基线：verified 抓根窗）结构", structuralOf(off.A), structuralOf(reb.A)));
      checks.push(checkEqual("C0（复合截图 root + 空 popups）结构", structuralOf(off.C0), structuralOf(reb.C0)));
      checks.push(...expectBoth("A（无弹窗基线）ok === true", (s) => s.A?.outcome?.ok, (v) => v === true, "true")(off, reb));
      const kindsOf = (s) => new Map((s.kinds ?? []).map((k) => [k.kind, k]));
      const ko = kindsOf(off);
      const kr = kindsOf(reb);
      let anyPixel = false;
      for (const kind of POPUP_KINDS.map((p) => p.kind)) {
        const o = ko.get(kind);
        const r = kr.get(kind);
        if (!o || !r) {
          checks.push(checkEqual(`${kind}: 两侧均执行`, Boolean(o), Boolean(r)));
          continue;
        }
        if (o.setupFailed || r.setupFailed) {
          checks.push(checkEqual(`${kind}: 弹窗夹具可打开`, o.setupFailed ?? "opened", r.setupFailed ?? "opened"));
          if (o.setupFailed && r.setupFailed) checks.push(checkInfo(`${kind}: 两侧都未能打开弹窗夹具，未验证`, o.setupFailed, r.setupFailed));
          continue;
        }
        checks.push(checkEqual(`${kind}: 弹窗几何/类名/pid/owner/样式位（两侧各自采集）`, geomOf(o.popup), geomOf(r.popup)));
        checks.push(checkEqual(`${kind}: P（verified 单独抓弹窗）结构`, structuralOf(o.P), structuralOf(r.P)));
        // 修复（W17 终验第 1 轮）：弹窗由两侧各自的宿主进程先后重开，HWND 必然不同；structuralOf 只有传入
        // popupHwnd 才把 captured/gaps 里的弹窗 window_id 归一为 "<popup>"（下方 INFO 对照早已归一）。此前硬门禁
        // 漏传，官方 vs 官方也稳定复现 3 条结构 FAIL（除 popup window_id 外逐字段一致），是与被测 addon 无关的假阴性。
        checks.push(
          checkEqual(`${kind}: B（复合截图 root+弹窗）结构（captured/gaps 逐值，弹窗 window_id 归一为 <popup>）`, structuralOf(o.B, o.popup?.h), structuralOf(r.B, r.popup?.h)),
        );
        checks.push(
          checkEqual(`${kind}: 调用期间弹窗存活/可见状态（打开时 / P 后 / B 后 / 关闭后）`, [o.stateOpen, o.stateAfterP, o.stateAfterB, o.stateClosed], [r.stateOpen, r.stateAfterP, r.stateAfterB, r.stateClosed]),
        );
        // 修复（W12+W13 第 3 轮验收探针收口）：enumerateSurfacesForFrame 归属 W14 里程碑
        // （见 specs/win32-cua-4.0.0-native-alignment.md:303 与 probe-matrix-win97.mjs W14 分组），
        // 在 W12 专项探针中按第 1387 行约定仅保留为 INFO 对照上下文，不得作为 W12 硬门禁 FAIL；
        // 其 5 路归属证明链与全量 Z 序 layer 硬对齐交由 W14 里程碑覆盖。
        const normSurf = (s) => ({
          root: s.surfaces?.root,
          popup: s.surfaces?.popup
            ? { ...s.surfaces.popup, window_id: s.surfaces.popup.window_id === s.popup?.h ? "<popup>" : s.surfaces.popup.window_id }
            : null,
          count: s.surfaces?.surfaceCount,
        });
        checks.push(
          checkInfo(
            `${kind}: [W14 上下文参考] enumerateSurfacesForFrame 对根窗/弹窗的 surface_kind/relation/layer/bounds`,
            normSurf(o),
            normSurf(r),
            "enumerateSurfacesForFrame 归属 W14，仅记录不计入 W12 硬门禁",
          ),
        );
        if (o.B?.outcome?.ok === true) {
          anyPixel = true;
          checks.push(
            ...expectBoth(`${kind}: B.ok 且 captured >= 2 且 gaps = []`, (s) => s.B?.outcome, (v) => Boolean(v && v.ok === true && Array.isArray(v.captured) && v.captured.length >= 2 && Array.isArray(v.gaps) && v.gaps.length === 0), "ok:true, captured>=2, gaps=[]")(o, r),
          );
          checks.push(
            ...expectBoth(`${kind}: B 的 PNG IHDR = 根窗扩展框宽高 = B.width/height`, (s) => [s.B?.decoded?.width, s.B?.decoded?.height, s.B?.outcome?.width, s.B?.outcome?.height, s.metrics?.popupRectInCanvas], (v) => v[0] === v[2] && v[1] === v[3] && Array.isArray(v[4]), "IHDR==(width,height)")(o, r),
          );
          // 修复（W17 终验第 1 轮）：原门禁写死「弹窗区相对无弹窗基线差异占比 ≥ 0.2」，而官方对真实弹窗实测仅
          // 0.063–0.15（浅色菜单 / 对话框叠在浅色编辑区上，逐像素差 >16 的像素本就不多），官方自身即违反该阈值
          // （官方 vs 官方 3 条 OFFICIAL_BASELINE_VIOLATION + 3 条 FAIL 稳定复现）。阈值前提错误，不是对齐差异。
          // 「弹窗像素真实合成」的可判据是相对量：弹窗区必须有可辨识的变化（≥ 0.03）且明显高于弹窗区外的漂移
          //（≥ 区外 + 0.03）；两侧合成程度的一致性另由下方有界对照约束。原绝对阈值降为 INFO 留痕。
          const compositeVisible = (s) => [s.metrics?.insideDiffRatio, s.metrics?.outsideDiffRatio];
          const compositeVisibleOk = (v) =>
            typeof v[0] === "number" && v[0] >= 0.03 && v[0] >= (typeof v[1] === "number" ? v[1] : 0) + 0.03;
          checks.push(
            ...expectBoth(
              `${kind}: 弹窗区相对无弹窗基线差异占比 ≥ 0.03 且高于弹窗区外漂移 +0.03（弹窗像素真实合成）`,
              compositeVisible,
              compositeVisibleOk,
              "inside>=0.03, inside>=outside+0.03",
            )(o, r),
          );
          // 两侧合成程度对照：容差取 max(0.05, 官方占比 × 0.6)。菜单项高亮 / 悬停态会令占比在同一种弹窗上
          // 小幅漂移，逐像素的一致性已由下方「整幅差异 ≤ 0.10」与贴片对齐把关，这里只拦「一侧合成、一侧没合成」。
          const insideOf = (s) => (typeof s.metrics?.insideDiffRatio === "number" ? s.metrics.insideDiffRatio : null);
          const insideDelta = insideOf(o) !== null && insideOf(r) !== null ? round3(Math.abs(insideOf(o) - insideOf(r))) : null;
          const insideTolerance = round3(Math.max(0.05, 0.6 * (insideOf(o) ?? 0)));
          checks.push(
            checkBounded(
              `${kind}: 我方与官方的弹窗区基线差异占比之差 ≤ max(0.05, 官方 × 0.6)（合成程度对齐）`,
              insideOf(o),
              insideOf(r),
              insideTolerance,
              insideDelta !== null && insideDelta <= insideTolerance,
            ),
          );
          const legacy020 = (s) => ({ insideDiffRatio: insideOf(s), meets020: insideOf(s) !== null && insideOf(s) >= 0.2 });
          checks.push(
            checkInfo(
              `${kind}: [历史阈值留痕] 弹窗区基线差异占比 ≥ 0.2`,
              legacy020(o),
              legacy020(r),
              "W12 初版绝对阈值；官方对真实弹窗实测 0.063–0.15 不满足，仅记录不计判定",
            ),
          );
          checks.push(...expectBoth(`${kind}: 弹窗区外相对基线差异占比 ≤ 0.25`, (s) => s.metrics?.outsideDiffRatio, (v) => typeof v === "number" && v <= 0.25, "<=0.25")(o, r));
          if (o.P?.outcome?.ok === true && r.P?.outcome?.ok === true) {
            checks.push(
              ...expectBoth(`${kind}: 合成弹窗区与单独抓取的弹窗逐像素对齐：最佳偏移 (0,0) 且一致率 ≥ 0.9`, (s) => s.metrics?.patchAlign, (v) => Boolean(v && v.best.dx === 0 && v.best.dy === 0 && v.ratio00 >= 0.9), "best=(0,0), ratio00>=0.9")(o, r),
            );
          }
          if (r.B?.outcome?.ok === true) {
            const bo = decodeB64(o.B.pngB64);
            const br = decodeB64(r.B.pngB64);
            if (bo && br && bo.width === br.width && bo.height === br.height) {
              const ratio = round3(diffRatio(bo, br, [0, 0, bo.width, bo.height], 24));
              checks.push(checkBounded(`${kind}: 官方 vs 我方复合截图整幅差异占比 ≤ 0.10`, ratio, ratio, 0.1, ratio <= 0.1));
              checks.push(checkInfo(`${kind}: 官方 vs 我方复合截图平均绝对差`, round3(meanAbsDiff(bo, br)), null));
            }
          }
        } else {
          checks.push(
            checkInfo(`${kind}: 官方复合截图未成功（${o.B?.outcome?.error ?? o.B?.kind}），像素合成断言对双方跳过，仅做结构逐值对齐`, o.B?.outcome?.error ?? o.B?.kind, r.B?.outcome?.error ?? r.B?.kind),
          );
        }
        if (dump) {
          for (const [sideTag, s] of [["official", o], ["rebuilt", r]]) {
            dumpEntry(`S2-${kind}-${sideTag}-A`, s.A ?? off.A);
            dumpEntry(`S2-${kind}-${sideTag}-P`, s.P);
            dumpEntry(`S2-${kind}-${sideTag}-B`, s.B);
          }
        }
      }
      void anyPixel;
      return checks;
    },
  });

  // 诊断场景（只做两侧逐值对齐 + 记录）：官方对「单独抓弹窗」与「复合截图里带弹窗」的接受面。真机实测官方对
  // 右键菜单 / Alt+F 菜单 / 查找对话框三种真实弹窗都回 invalid_target，这里把 bounds 取值口径（扩展框 / 窗口矩形 / 不传）
  // 与「非弹窗的普通应用窗口能否单独抓取」逐项打出来，给 W12 实现方一份可对照的官方接受面清单。
  scenarios.push({
    id: "S2b-popup-capture-diagnostics",
    title: "诊断：verified 抓弹窗的 bounds 口径（扩展框 / 窗口矩形 / 不传）与普通应用窗口可抓性",
    needs: ["notepad"],
    async run(side) {
      const root = rootTarget();
      const out = { root, windows: {}, kinds: [] };
      const bundleOf = (w) => w.exe ?? root.expectedCanonicalBundleId;
      const verified = async (w, bounds) =>
        call(side, "captureWindowPngVerifiedAsync", bounds ? [w.h, w.pid, bundleOf(w), bounds] : [w.h, w.pid, bundleOf(w)]);
      // 非弹窗的普通应用窗口：资源管理器窗 / 设置宿主窗（UWP）
      if (fx.explorer) out.windows.explorer = await verified(fx.explorer, fx.explorer.exb);
      if (fx.settings) out.windows.settingsFrame = await verified(fx.settings, fx.settings.exb);
      for (const def of POPUP_KINDS.filter((p) => p.kind !== "altFMenu")) {
        const opened = await fx.openPopup(def, fx.notepad);
        const k = { kind: def.kind };
        if (!opened.popup) {
          k.setupFailed = opened.reason;
          out.kinds.push(k);
          continue;
        }
        const popup = opened.popup;
        k.popupHwnd = popup.h;
        const rect = [popup.x, popup.y, popup.w, popup.hh];
        try {
          k.P_exb = await call(side, "captureWindowPngVerifiedAsync", [popup.h, popup.pid, bundleOf(popup), popup.exb]);
          k.P_noBounds = await call(side, "captureWindowPngVerifiedAsync", [popup.h, popup.pid, bundleOf(popup)]);
          k.P_windowRect = await call(side, "captureWindowPngVerifiedAsync", [popup.h, popup.pid, bundleOf(popup), rect]);
          k.B_windowRect = await call(side, "captureWindowPngCompositeAsync", [{ root, popups: [{ windowId: popup.h, pid: popup.pid, expectedBounds: rect }] }]);
          k.B_exbShrunk = await call(side, "captureWindowPngCompositeAsync", [{ root, popups: [{ windowId: popup.h, pid: popup.pid, expectedBounds: [popup.exb[0] + 2, popup.exb[1] + 2, popup.exb[2] - 4, popup.exb[3] - 4] }] }]);
          k.stateAfter = await fx.popupState(popup);
        } finally {
          await fx.closePopup(def, fx.notepad, popup);
        }
        out.kinds.push(k);
      }
      return out;
    },
    compare(off, reb) {
      const checks = [];
      for (const key of ["explorer", "settingsFrame"]) {
        checks.push(checkEqual(`普通应用窗口 verified 抓取（${key}）结构`, structuralOf(off.windows?.[key]), structuralOf(reb.windows?.[key])));
      }
      const kindsOf = (s) => new Map((s.kinds ?? []).map((k) => [k.kind, k]));
      for (const [kind, o] of kindsOf(off)) {
        const r = kindsOf(reb).get(kind);
        if (!o || !r || o.setupFailed || r.setupFailed) {
          checks.push(checkEqual(`${kind}: 弹窗夹具可打开`, o?.setupFailed ?? "opened", r?.setupFailed ?? "opened"));
          continue;
        }
        for (const key of ["P_exb", "P_noBounds", "P_windowRect", "B_windowRect", "B_exbShrunk"]) {
          checks.push(checkEqual(`${kind}: ${key} 结构 + tick 内落定`, structuralOf(o[key], o.popupHwnd), structuralOf(r[key], r.popupHwnd)));
        }
      }
      return checks;
    },
  });

  // 高对比同进程双窗像素合成验收：用深蓝根窗 + 亮黄全内叠窗 + 亮绿半出界窗驱动官方与我方真实走通 captured.length>=2
  // 的 BGRA Premultiplied Alpha 合成、物理像素偏移对齐与画布边界裁切路径，弥补 Win11 WGC 拒绝 #32768/#32770 弹窗的覆盖空缺。
  scenarios.push({
    id: "S2c-composite-pixel-synthesis",
    title: "同进程高对比双窗复合截图：captured>=2 结构逐值相等 + 全内/半出界弹窗区逐像素合成与 (0,0) 偏移对齐",
    needs: [],
    async run(side) {
      let cp;
      try {
        cp = await fx.ensureColorPair();
      } catch (err) {
        return { setupFailed: `colorPair fixture failed: ${String(err?.message ?? err).slice(0, 300)}` };
      }
      const { pid, exe, root, inside, clipped } = cp.info;
      const rootArg = { windowId: root.h, pid, expectedCanonicalBundleId: exe, expectedBounds: root.exb };
      const popIn = { windowId: inside.h, pid, expectedBounds: inside.exb };
      const popClip = { windowId: clipped.h, pid, expectedBounds: clipped.exb };
      const A = await call(side, "captureWindowPngVerifiedAsync", [root.h, pid, exe, root.exb], true);
      const P_in = await call(side, "captureWindowPngVerifiedAsync", [inside.h, pid, exe, inside.exb], true);
      const B_in = await call(side, "captureWindowPngCompositeAsync", [{ root: rootArg, popups: [popIn] }], true);
      const P_clip = await call(side, "captureWindowPngVerifiedAsync", [clipped.h, pid, exe, clipped.exb], true);
      const B_clip = await call(side, "captureWindowPngCompositeAsync", [{ root: rootArg, popups: [popClip] }], true);
      const B_both = await call(side, "captureWindowPngCompositeAsync", [{ root: rootArg, popups: [popIn, popClip] }], true);
      const metricsIn = compositeMetrics({ B: B_in, P: P_in }, rootArg, inside, A);
      const metricsClip = compositeMetrics({ B: B_clip, P: P_clip }, rootArg, clipped, A);
      return { fixture: { pid, exe, root, inside, clipped }, A, P_in, B_in, P_clip, B_clip, B_both, metricsIn, metricsClip };
    },
    compare(off, reb) {
      const checks = [];
      for (const [label, key] of [
        ["A（深蓝根窗单抓基线）", "A"],
        ["P_in（亮黄全内叠窗单抓）", "P_in"],
        ["B_in（复合：根窗 + 全内叠窗）", "B_in"],
        ["P_clip（亮绿半出界窗单抓）", "P_clip"],
        ["B_clip（复合：根窗 + 半出界裁切窗）", "B_clip"],
        ["B_both（复合：根窗 + 两叠窗）", "B_both"],
      ]) {
        checks.push(checkEqual(`${label} 结构 + captured/gaps + tick 内落定`, structuralOf(off[key]), structuralOf(reb[key])));
      }
      checks.push(
        ...expectBoth(
          "B_in: ok===true 且 captured.length===2 且 gaps=[]",
          (s) => s.B_in?.outcome,
          (v) => Boolean(v && v.ok === true && Array.isArray(v.captured) && v.captured.length === 2 && Array.isArray(v.gaps) && v.gaps.length === 0),
          "ok:true, captured.length===2, gaps=[]",
        )(off, reb),
      );
      checks.push(
        ...expectBoth(
          "B_in: PNG IHDR === (width,height) === 根窗扩展框宽高",
          (s) => [s.B_in?.decoded?.width, s.B_in?.decoded?.height, s.B_in?.outcome?.width, s.B_in?.outcome?.height, s.fixture?.root?.exb?.[2], s.fixture?.root?.exb?.[3]],
          (v) => v[0] === v[2] && v[1] === v[3] && v[0] === v[4] && v[1] === v[5],
          "IHDR==(width,height)==root.exb",
        )(off, reb),
      );
      checks.push(
        ...expectBoth(
          "B_in: 亮黄全内叠窗区相对深蓝基线像素差异占比 ≥ 0.70（确认真实像素合成）",
          (s) => s.metricsIn?.insideDiffRatio,
          (v) => typeof v === "number" && v >= 0.7,
          ">=0.70",
        )(off, reb),
      );
      checks.push(
        ...expectBoth(
          "B_in: 叠窗区外相对深蓝基线像素差异占比 ≤ 0.05（未污染背景）",
          (s) => s.metricsIn?.outsideDiffRatio,
          (v) => typeof v === "number" && v <= 0.05,
          "<=0.05",
        )(off, reb),
      );
      checks.push(
        ...expectBoth(
          "B_in: 合成贴片与单独抓 P_in 逐像素对齐：最佳偏移 (0,0) 且一致率 ≥ 0.90",
          (s) => s.metricsIn?.patchAlign,
          (v) => Boolean(v && v.best.dx === 0 && v.best.dy === 0 && v.ratio00 >= 0.9),
          "best=(0,0), ratio00>=0.90",
        )(off, reb),
      );
      if (off.B_in?.outcome?.ok === true && reb.B_in?.outcome?.ok === true) {
        const bo = decodeB64(off.B_in.pngB64);
        const br = decodeB64(reb.B_in.pngB64);
        if (bo && br && bo.width === br.width && bo.height === br.height) {
          const ratio = round3(diffRatio(bo, br, { x: 0, y: 0, w: bo.width, h: bo.height }, 24));
          checks.push(checkBounded("B_in: 官方 vs 我方整幅合成 PNG 像素差异占比 ≤ 0.05", ratio, ratio, 0.05, ratio <= 0.05));
          checks.push(checkInfo("B_in: 官方 vs 我方整幅合成平均绝对差", round3(meanAbsDiff(bo, br)), null));
        }
      }
      if (off.B_clip?.outcome?.ok === true) {
        checks.push(
          ...expectBoth(
            "B_clip: 半出界叠窗交集区内像素差异占比 ≥ 0.60 且交集外 ≤ 0.05（画布边界裁切正确）",
            (s) => [s.metricsClip?.insideDiffRatio, s.metricsClip?.outsideDiffRatio],
            (v) => typeof v[0] === "number" && v[0] >= 0.6 && typeof v[1] === "number" && v[1] <= 0.05,
            "inside>=0.60, outside<=0.05",
          )(off, reb),
        );
        if (reb.B_clip?.outcome?.ok === true) {
          const co = decodeB64(off.B_clip.pngB64);
          const cr = decodeB64(reb.B_clip.pngB64);
          if (co && cr && co.width === cr.width && co.height === cr.height) {
            const ratio = round3(diffRatio(co, cr, { x: 0, y: 0, w: co.width, h: co.height }, 24));
            checks.push(checkBounded("B_clip: 官方 vs 我方半出界裁切合成 PNG 差异占比 ≤ 0.05", ratio, ratio, 0.05, ratio <= 0.05));
          }
        }
      }
      if (off.B_both?.outcome?.ok === true && reb.B_both?.outcome?.ok === true) {
        const to = decodeB64(off.B_both.pngB64);
        const tr = decodeB64(reb.B_both.pngB64);
        if (to && tr && to.width === tr.width && to.height === tr.height) {
          const ratio = round3(diffRatio(to, tr, { x: 0, y: 0, w: to.width, h: to.height }, 24));
          checks.push(checkBounded("B_both: 官方 vs 我方双叠窗合成 PNG 差异占比 ≤ 0.05", ratio, ratio, 0.05, ratio <= 0.05));
        }
      }
      if (dump) {
        for (const [sideTag, s] of [["official", off], ["rebuilt", reb]]) {
          dumpEntry(`S2c-${sideTag}-A`, s.A);
          dumpEntry(`S2c-${sideTag}-P_in`, s.P_in);
          dumpEntry(`S2c-${sideTag}-B_in`, s.B_in);
          dumpEntry(`S2c-${sideTag}-B_clip`, s.B_clip);
          dumpEntry(`S2c-${sideTag}-B_both`, s.B_both);
        }
      }
      return checks;
    },
  });

  scenarios.push({
    id: "S3-composite-drift",
    title: "菜单仍开着时故意传错 popup bounds / pid，以及关闭弹窗后再调用：gaps / target_changed 行为",
    needs: ["notepad"],
    async run(side) {
      const root = rootTarget();
      const def = POPUP_KINDS[0];
      const opened = await fx.openPopup(def, fx.notepad);
      if (!opened.popup) return { setupFailed: opened.reason, facts: summarizeFacts(opened.facts) };
      const popup = opened.popup;
      const results = {};
      const once = async (popups) => {
        const entry = await call(side, "captureWindowPngCompositeAsync", [{ root, popups }]);
        return entry;
      };
      try {
        results.wrongBounds = await once([{ windowId: popup.h, pid: popup.pid, expectedBounds: [popup.exb[0] + 1, popup.exb[1], popup.exb[2], popup.exb[3]] }]);
        results.wrongPid = await once([{ windowId: popup.h, pid: 999999, expectedBounds: popup.exb }]);
        results.mixed = await once([
          { windowId: popup.h, pid: popup.pid, expectedBounds: popup.exb },
          { windowId: 999999777, pid: 999999, expectedBounds: [600, 600, 10, 10] },
        ]);
        results.stateDuring = await fx.popupState(popup);
      } finally {
        await fx.closePopup(def, fx.notepad, popup);
      }
      results.stateClosed = await fx.popupState(popup);
      results.staleClosed = await once([{ windowId: popup.h, pid: popup.pid, expectedBounds: popup.exb }]);
      return { root, kind: def.kind, popup: summarizeWindow(popup, root.windowId), ...results };
    },
    compare(off, reb) {
      const checks = [];
      checks.push(checkEqual("弹窗几何/类名/pid/owner/样式位（两侧各自采集）", geomOf(off.popup), geomOf(reb.popup)));
      for (const key of ["wrongBounds", "wrongPid", "mixed", "staleClosed"]) {
        checks.push(
          checkEqual(
            `${key} 结构（ok/error/format/width/height/bounds/键集/captured/gaps + tick 内落定）`,
            structuralOf(off[key], off.popup?.h),
            structuralOf(reb[key], reb.popup?.h),
          ),
        );
      }
      checks.push(checkEqual("调用期间弹窗存活 / 关闭后弹窗消失", [off.stateDuring, off.stateClosed?.visible], [reb.stateDuring, reb.stateClosed?.visible]));
      const gapsOf = (e) => (Array.isArray(e?.outcome?.gaps) ? e.outcome.gaps.map((g) => g.reason) : null);
      const isGapOrFrame = (v, gapReason, frameCode) =>
        (v.ok === true && Array.isArray(v.gaps) && v.gaps.length === 1 && v.gaps[0] === gapReason) || (v.ok === false && v.error === frameCode);
      const pick = (s, key) => {
        const e = s[key];
        return { ok: e?.outcome?.ok, error: e?.outcome?.error, gaps: gapsOf(e) };
      };
      // 以下三条为官方 4.0.0 x64 真机实测语义（蓝图 §W12 复合截图第 3 步同口径）：预检失败的 popup 记 gap、根窗照常成功
      checks.push(...expectBoth("popup 扩展框不符 → gap(reason=target_changed) 或整帧 target_changed", (s) => pick(s, "wrongBounds"), (v) => isGapOrFrame(v, "target_changed", "target_changed"), "gap(target_changed)")(off, reb));
      checks.push(...expectBoth("popup pid 不符 → gap(reason=invalid_target) 或整帧 invalid_target", (s) => pick(s, "wrongPid"), (v) => isGapOrFrame(v, "invalid_target", "invalid_target"), "gap(invalid_target)")(off, reb));
      checks.push(...expectBoth("弹窗已关闭 → gap(reason=invalid_target) 或整帧 invalid_target/target_changed", (s) => pick(s, "staleClosed"), (v) => isGapOrFrame(v, "invalid_target", "invalid_target") || (v.ok === false && v.error === "target_changed"), "gap(invalid_target)")(off, reb));
      return checks;
    },
  });

  scenarios.push({
    id: "S4-composite-matrix",
    title: "复合截图纯参数矩阵（非法参数 / 缺失 expectedCanonicalBundleId / popups>64 / 64 伪 popup / 真实窗口+空 popups / 他进程真实窗口当 popup）",
    needs: ["notepad"],
    async run(side) {
      const root = rootTarget();
      const v = await runSideScenario(side.host, "captureMatrix", { calls: compositeMatrix(root, fx.explorer) }, opTimeoutMs);
      return { root, ...v };
    },
    compare(off, reb) {
      const checks = [];
      const mapOf = (s) => new Map((s.items ?? []).map((it) => [it.id, it]));
      const mo = mapOf(off);
      const mr = mapOf(reb);
      const proj = (it) => (it ? { ...structuralOf(it), ms: undefined, outcome: it.outcome && it.outcome.kind && !("ok" in it.outcome) ? it.outcome : undefined } : null);
      for (const id of new Set([...mo.keys(), ...mr.keys()])) {
        checks.push(checkEqual(`${id} 结构（ok/error/width/height/bounds/键集/captured/gaps）+ 调用态 + tick 内落定`, proj(mo.get(id)), proj(mr.get(id))));
      }
      const pick = (s, id) => structuralOf(mapOf(s).get(id));
      // 官方 4.0.0 x64 真机实测：形态非法一律在当前宏任务内 resolve {ok:false,error:"invalid_target"}（含空 popups 与
      // bounds 落在根窗外的伪 popup）；root 形态合法但窗口/pid/bounds 不符才进工作线程（bogus-root 约 30ms 异步落定）。
      const syncInvalid = [
        "non-object",
        "null",
        "array",
        "missing-root",
        "root-non-object",
        "missing-bundle",
        "bundle-blank",
        "bundle-non-string",
        "missing-pid",
        "pid-bogus",
        "missing-bounds",
        "bounds-nonfinite",
        "bounds-nonpositive",
        "bounds-arity3",
        "bounds-non-array",
        "windowid-fraction",
        "windowid-string",
        "windowid-zero",
        "popups-missing",
        "popups-non-array",
        "popups-null",
        "popups-empty",
        "popups-65",
        "popups-64-bogus-outside-root",
        "popups-1-bogus-outside-root",
        "popup-missing-bounds",
        "popup-missing-pid",
        "popup-null",
        "popup-bounds-nonpositive",
        "popup-is-root-wrong-pid",
        "popup-is-root",
      ];
      for (const id of syncInvalid) {
        checks.push(
          ...expectBoth(`官方实测：composite:${id} → tick 内落定的 invalid_target`, (s) => mapOf(s).get(`composite:${id}`), (it) => Boolean(it && it.settledWithinTick === true && isInvalidTarget(it.outcome)), "sync invalid_target")(
            off,
            reb,
          ),
        );
      }
      checks.push(
        ...expectBoth("官方实测：composite:bogus-root → 工作线程内落定的 invalid_target", (s) => mapOf(s).get("composite:bogus-root"), (it) => Boolean(it && it.settledWithinTick === false && isInvalidTarget(it.outcome)), "async invalid_target")(
          off,
          reb,
        ),
      );
      return checks;
    },
  });

  scenarios.push({
    id: "S5-boundary-errors",
    title: "monitor 全边界 / 子区域 / 非法边界 / 过大尺寸与 verified 抓窗错误 pid/bundle/bounds、legacy captureWindowImage、非法 pid 图标",
    needs: ["notepad"],
    async run(side) {
      const f = await tool.facts();
      const v = await runSideScenario(side.host, "captureMatrix", { calls: boundaryMatrix(fx.notepad, [0, 0, f.screenW, f.screenH]) }, opTimeoutMs);
      return { root: rootTarget(), screen: [f.screenW, f.screenH], ...v };
    },
    compare(off, reb) {
      const checks = [];
      const mapOf = (s) => new Map((s.items ?? []).map((it) => [it.id, it]));
      const mo = mapOf(off);
      const mr = mapOf(reb);
      const proj = (it) => {
        if (!it) return null;
        const o = it.outcome;
        // 成功抓图时活窗光标闪烁会导致 zlib 压缩字节数浮动十余字节，故只比 isPng / IHDR 宽高 / 非空，不比裸压缩字节数
        const png = o?.png ? { isPng: o.png.isPng, ihdr: o.png.ihdr, nonEmpty: o.png.bytes > 0 } : undefined;
        return { kind: it.kind, thrown: it.thrown, settledWithinTick: it.settledWithinTick, decoded: it.decoded, outcome: o ? (png ? { ...o, png } : o) : null };
      };
      for (const id of new Set([...mo.keys(), ...mr.keys()])) {
        checks.push(checkEqual(`${id}（结构 + 调用态 + tick 内落定；成功时含 IHDR 与非空 PNG）`, proj(mo.get(id)), proj(mr.get(id))));
      }
      const invalidIds = [
        "monitor:bogus",
        "monitor:no-args",
        "monitor:zero-size",
        "monitor:arity3",
        "monitor:arity5",
        "monitor:non-numeric",
        "monitor:non-array",
        "monitor:negative-size",
        "monitor:negative-origin",
        "monitor:offscreen-origin",
        "monitor:oversize-width-16385",
        "monitor:oversize-height-16385",
        "monitor:oversize-pixels-33M",
        "monitor:huge",
        "monitor:subrect-64",
        "window:no-args",
        "window:zero-hwnd",
        "window:bogus-hwnd",
        "window:missing-bundle",
        "window:wrong-pid",
        "window:wrong-bundle",
        "window:blank-bundle",
        "window:wrong-bounds",
        "window:bounds-shifted-1px",
        "window:bounds-arity3",
      ];
      // 官方 4.0.0 x64 真机实测：边界非法一律 invalid_target（过大尺寸在定位显示器阶段就被拒，too_large 只出现在
      // WGC 帧宽高 > 16384 / 像素 > 33M 的真实目标上，本机无法稳定触发；expectedBounds 不符也是 invalid_target 而非 target_changed）。
      for (const id of invalidIds) {
        checks.push(...expectBoth(`官方实测：${id} → invalid_target`, (s) => mapOf(s).get(id)?.outcome, isInvalidTarget, "ok:false error:invalid_target")(off, reb));
      }
      const syncInvalid = ["monitor:bogus", "monitor:no-args", "monitor:zero-size", "monitor:arity3", "monitor:arity5", "monitor:non-numeric", "monitor:non-array", "monitor:negative-size", "monitor:oversize-width-16385", "monitor:oversize-height-16385", "monitor:oversize-pixels-33M", "monitor:huge", "window:no-args", "window:zero-hwnd", "window:missing-bundle", "window:blank-bundle", "window:bounds-arity3"];
      for (const id of syncInvalid) {
        checks.push(...expectBoth(`官方实测：${id} → tick 内落定`, (s) => mapOf(s).get(id)?.settledWithinTick, (v) => v === true, "settledWithinTick")(off, reb));
      }
      checks.push(
        ...expectBoth("monitor:full-primary → ok:true 且 IHDR = 主屏宽高", (s) => [mapOf(s).get("monitor:full-primary")?.outcome?.ok, mapOf(s).get("monitor:full-primary")?.decoded, s.screen], (v) => v[0] === true && Boolean(v[1]) && Array.isArray(v[2]) && v[1].width === v[2][0] && v[1].height === v[2][1], "ok:true IHDR==screen")(off, reb),
      );      for (const id of ["window:valid", "window:valid-no-bounds", "window:bundle-case-insensitive"]) {
        checks.push(
          ...expectBoth(`${id} → ok:true 且 IHDR = 扩展框宽高`, (s) => [mapOf(s).get(id)?.outcome?.ok, mapOf(s).get(id)?.decoded, s.root?.expectedBounds], (v) => v[0] === true && v[1] && v[1].width === v[2][2] && v[1].height === v[2][3], "ok:true IHDR==exb")(off, reb),
        );
      }
      for (const id of ["image:valid", "image:bogus-hwnd", "image:zero-hwnd", "image:no-args"]) {
        checks.push(...expectBoth(`官方实测：${id}（legacy）→ 同步返回 null`, (s) => mapOf(s).get(id), (it) => it?.kind === "sync_return" && it.outcome?.kind === "null", "sync null")(off, reb));
      }
      for (const id of ["icon:zero-pid", "icon:negative-pid", "icon:non-numeric-pid", "icon:no-args"]) {
        checks.push(...expectBoth(`官方实测：${id} → 同步返回 null（非 Promise）`, (s) => mapOf(s).get(id), (it) => it?.kind === "sync_return" && it.outcome?.kind === "null", "sync null")(off, reb));
      }
      checks.push(...expectBoth("官方实测：icon:bogus-pid → Promise 落定 null", (s) => mapOf(s).get("icon:bogus-pid"), (it) => it?.kind === "promise_resolved" && it.outcome?.kind === "null", "promise null")(off, reb));
      return checks;
    },
  });

  const iconTargets = [
    { key: "notepad", id: "S6-icon-notepad-win32", title: "applicationIconPngAsync(记事本 pid, wid)：普通 Win32 窗口图标合法 PNG 32×32、像素与官方一致、不阻塞主线程" },
    { key: "explorer", id: "S6-icon-explorer-win32", title: "applicationIconPngAsync(资源管理器 pid, wid)：普通 Win32 窗口图标" },
    { key: "settings", id: "S6-icon-uwp-frame-host", title: "applicationIconPngAsync(ApplicationFrameHost pid, wid)：UWP 宿主窗口经 shell:AppsFolder\\<AUMID> 提取图标" },
  ];
  for (const target of iconTargets) {
    scenarios.push({
      id: target.id,
      title: target.title,
      needs: [target.key],
      async run(side) {
        const w = fx[target.key];
        const v = await runSideScenario(side.host, "iconCapture", { pid: w.pid, hwnd: w.h, rounds: 2 }, opTimeoutMs);
        return { target: summarizeWindow(w), ...v };
      },
      compare(off, reb) {
        const checks = [];
        checks.push(checkEqual("图标目标夹具（两侧各自采集）", geomOf(off.target), geomOf(reb.target)));
        const iconOf = (s) =>
          (s.rounds ?? []).map((r) => {
            const i = r.icon ?? {};
            const png = i.png ? { isPng: i.png.isPng, width: i.png.width, height: i.png.height, bitDepth: i.png.bitDepth, colorType: i.png.colorType, interlace: i.png.interlace } : null;
            return { kind: i.kind, png, rgbaSha256: i.rgbaSha256, nonTransparentPixels: i.nonTransparentPixels, decodeError: i.decodeError, error: r.error };
          });
        checks.push(checkEqual("图标 PNG（是否为空 / IHDR 宽高 / 位深 / 颜色类型）+ 解码像素 sha256 逐值相等（逐像素一致）", iconOf(off), iconOf(reb)));
        checks.push(
          ...expectBoth("返回 base64 字符串，解码后为 PNG（签名 89 50 4E 47），IHDR 32×32", (s) => s.rounds?.[0]?.icon, (v) => Boolean(v && v.kind === "string" && v.png?.isPng && v.png.width === 32 && v.png.height === 32), "string, PNG 32x32")(off, reb),
        );
        checks.push(...expectBoth("图标提取不阻塞主线程：JS 线程同步占用 < 25ms", (s) => Math.max(0, ...(s.rounds ?? []).map((r) => r.syncMs ?? 0)), (v) => v < 25, "<25ms")(off, reb));
        checks.push(...expectBoth("图标提取期间主线程心跳最大延迟 < 100ms", (s) => Math.max(0, ...(s.rounds ?? []).map((r) => r.heartbeat?.maxLagMs ?? 0)), (v) => v < 100, "<100ms")(off, reb));
        checks.push(...expectBoth("图标提取总耗时 < 3000ms", (s) => Math.max(0, ...(s.rounds ?? []).map((r) => r.totalMs ?? 0)), (v) => v < 3000, "<3000ms")(off, reb));
        if (dump) {
          for (const [sideTag, s] of [["official", off], ["rebuilt", reb]]) {
            for (const r of s.rounds ?? []) {
              if (r.b64) writeDump(`${target.id}-${sideTag}-round${r.round}.png`, Buffer.from(r.b64, "base64"));
            }
          }
        }
        return checks;
      },
    });
  }

  return scenarios;
}

function stripPngB64(value) {
  if (Array.isArray(value)) return value.map(stripPngB64);
  if (value && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = k === "pngB64" || k === "b64" ? (v ? `<${v.length} chars>` : v) : stripPngB64(v);
    return out;
  }
  return value;
}

function summarizeFacts(facts) {
  if (!facts) return null;
  return { session: facts.session, fg: facts.fg, windows: facts.windows.map((w) => `${w.cls}:${w.h}:${w.pid}`) };
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.selftest) return selftest();
  if (opts.worker) return;

  if (!opts.rebuilt) {
    console.error("用法: probe-win-capture-composite.mjs --orig <官方.node> --rebuilt <我方.node> --electron <ZCode.exe> --out <report.json> [--only <regex>] [--dump-png]");
    process.exit(2);
  }
  const mode = opts.orig ? "diff" : "single";
  const origPath = opts.orig ? path.resolve(opts.orig) : null;
  const rebuiltPath = path.resolve(opts.rebuilt);
  const electronPath = resolveElectronHost(opts.electron);
  if (origPath && !fs.existsSync(origPath)) {
    console.error(`官方 addon 不存在: ${origPath}`);
    process.exit(2);
  }
  if (!fs.existsSync(rebuiltPath)) {
    console.error(`我方 addon 不存在: ${rebuiltPath}`);
    process.exit(2);
  }
  if (opts.dumpPng && opts.out) dumpDir = `${path.resolve(opts.out).replace(/\.json$/i, "")}-png`;
  const startedAt = new Date().toISOString();
  const tool = new WinDesktopTool();
  await tool.start();
  const fx = new Fixtures(tool);
  const sides = [];
  const scenariosAll = buildScenarios({ fx, tool, opTimeoutMs: opts.opTimeoutMs, dump: opts.dumpPng });
  const only = opts.only ? new RegExp(opts.only, "i") : null;
  const scenarios = scenariosAll.filter((s) => !only || only.test(s.id));
  if (scenarios.length === 0) {
    console.error(`--only 没有匹配到任何场景: ${opts.only}`);
    process.exit(2);
  }
  let fixturesUp = null;
  let cleanup = null;
  const rows = [];
  try {
    fixturesUp = await fx.up();
    const sidesDef = [];
    if (mode === "diff") sidesDef.push({ side: "official", addon: origPath });
    sidesDef.push({ side: "rebuilt", addon: rebuiltPath });
    for (const def of sidesDef) {
      const host = new ElectronAddonHost({ label: def.side, workerScript: SELF_PATH, addonPath: def.addon, electronPath });
      await host.start();
      sides.push({ side: def.side, host });
    }
    const resultsBySide = {};
    for (const { side, host } of sides) {
      resultsBySide[side] = {};
      for (const sc of scenarios) {
        if (sc.needs.some((k) => !fx[k])) {
          resultsBySide[side][sc.id] = { skipped: `fixture:${sc.needs.find((k) => !fx[k])} unavailable` };
          continue;
        }
        const t0 = Date.now();
        let value;
        try {
          value = await sc.run({ side, host });
        } catch (err) {
          value = { error: `probe threw: ${String(err?.stack ?? err).slice(0, 600)}` };
        }
        resultsBySide[side][sc.id] = { ...value, ms: Date.now() - t0 };
      }
    }
    for (const sc of scenarios) {
      const off = resultsBySide.official?.[sc.id] ?? null;
      const reb = resultsBySide.rebuilt?.[sc.id] ?? { error: "no result" };
      let checks = [];
      let status;
      let reason = "";
      if (reb.skipped) {
        status = "SKIPPED";
        reason = reb.skipped;
      } else if (reb.setupFailed || off?.setupFailed || reb.error || off?.error) {
        status = "SETUP_FAILED";
        reason = reb.setupFailed ?? off?.setupFailed ?? reb.error ?? off?.error ?? "unknown";
      } else {
        try {
          checks = sc.compare(off, reb);
        } catch (err) {
          checks = [{ id: "compare", kind: "equal", status: "FAIL", side: "both", reason: String(err?.stack ?? err).slice(0, 400) }];
        }
        const hard = checks.filter((c) => c.status === "FAIL");
        const executed = checks.filter((c) => c.status === "PASS" || c.status === "FAIL");
        status = hard.length > 0 ? "FAIL" : executed.length > 0 ? "PASS" : "SKIPPED";
        reason = hard[0]?.id ?? "";
      }
      rows.push({ id: sc.id, title: sc.title, status, reason, checks, official: stripPngB64(off), rebuilt: stripPngB64(reb) });
    }
  } finally {
    cleanup = await fx.down();
    for (const { host } of sides) await host.close().catch(() => {});
    await tool.close().catch(() => {});
  }
  const checksAll = rows.flatMap((r) => r.checks ?? []);
  const summary = {
    mode,
    scenarios: rows.length,
    pass: rows.filter((r) => r.status === "PASS").length,
    fail: rows.filter((r) => r.status === "FAIL").length,
    skipped: rows.filter((r) => r.status === "SKIPPED").length,
    setupFailed: rows.filter((r) => r.status === "SETUP_FAILED").length,
    checksTotal: checksAll.filter((c) => c.status === "PASS" || c.status === "FAIL" || c.status === "OFFICIAL_BASELINE_VIOLATION").length,
    checksPass: checksAll.filter((c) => c.status === "PASS").length,
    checksFail: checksAll.filter((c) => c.status === "FAIL").length,
    officialBaselineViolations: checksAll.filter((c) => c.status === "OFFICIAL_BASELINE_VIOLATION").length,
  };
  summary.aligned = summary.checksFail === 0 && summary.checksPass > 0;
  summary.verified = summary.checksPass > 0;
  const report = {
    probe: PROBE,
    probeVersion: PROBE_VERSION,
    startedAt,
    finishedAt: new Date().toISOString(),
    mode,
    electron: electronPath,
    orig: origPath,
    rebuilt: rebuiltPath,
    environment: {
      driver: { pid: process.pid, arch: process.arch, node: process.versions.node, electron: process.versions.electron ?? null },
      toolSession: (await tool.facts().catch(() => null))?.session ?? null,
      fixtures: { ...fixturesUp?.summary?.(), ...fx.summary() },
      baselineFacts: fixturesUp?.baselineFacts ? summarizeFacts(fixturesUp.baselineFacts) : null,
      cleanup,
    },
    summary,
    scenarios: rows,
  };
  if (opts.out) {
    const outPath = path.resolve(opts.out);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2));
  }
  console.log(`\n=== W12 probe-win-capture-composite (${mode.toUpperCase()}) ===`);
  console.log(`electron : ${electronPath}`);
  if (origPath) console.log(`official : ${origPath}`);
  console.log(`rebuilt  : ${rebuiltPath}`);
  console.log(`fixtures : ${JSON.stringify(fx.summary())}`);
  for (const row of rows) {
    console.log(`${row.status.padEnd(12)} ${row.id}`);
    for (const c of row.checks ?? []) {
      if (c.kind === "info") continue;
      const tag = c.status === "OFFICIAL_BASELINE_VIOLATION" ? "OFFICIAL≠" : c.status === "FAIL" ? "FAIL" : "PASS";
      console.log(`  ${tag.padEnd(9)} ${c.id}${c.status === "FAIL" || c.status === "OFFICIAL_BASELINE_VIOLATION" ? ` :: official=${brief(c.official ?? c.value)} rebuilt=${brief(c.rebuilt)}` : ""}`);
    }
    if (row.reason && row.status !== "PASS") console.log(`  reason: ${row.reason}`);
  }
  console.log(`\n汇总: ${summary.pass} PASS, ${summary.fail} FAIL, ${summary.skipped} SKIPPED, ${summary.setupFailed} SETUP_FAILED; checks ${summary.checksPass}/${summary.checksTotal} PASS (${summary.checksFail} FAIL, ${summary.officialBaselineViolations} 官方基线违反); aligned=${summary.aligned}`);
  if (opts.out) console.log(`JSON 报告已写入: ${path.resolve(opts.out)}`);
  process.exit(summary.aligned ? 0 : summary.checksFail > 0 ? 1 : 2);
}

const brief = (v) => {
  const s = typeof v === "string" ? v : canonical(v);
  return s.length > 160 ? `${s.slice(0, 159)}…` : s;
};

// 纯 JS 部件自检（macOS / Linux 可跑）：PNG 解码（5 种滤波 / 调色板 / 16bit / Adam7）、像素度量、事实选取。
async function selftest() {
  const crcTable = new Uint32Array(256).map((_, n) => {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const encode = (width, height, rgba, colorType, filter, { interlace = 0, bitDepth = 8 } = {}) => {
    const channels = PNG_CHANNELS[colorType];
    const sample = (x, y, c) => rgba[(y * width + x) * 4 + c];
    const raws = [];
    const bpp = Math.max(1, (channels * bitDepth) >> 3);
    const passes = interlace === 0 ? [[0, 0, 1, 1]] : ADAM7;
    for (const [xs, ys, xstep, ystep] of passes) {
      const pw = interlace === 0 ? width : Math.ceil((width - xs) / xstep);
      const ph = interlace === 0 ? height : Math.ceil((height - ys) / ystep);
      if (pw <= 0 || ph <= 0) continue;
      const rowBytes = Math.ceil((pw * channels * bitDepth) / 8);
      let prev = null;
      for (let y = 0; y < ph; y += 1) {
        const row = Buffer.alloc(rowBytes);
        for (let x = 0; x < pw; x += 1) {
          const sx = xs + x * xstep;
          const sy = ys + y * ystep;
          // 采样通道 → RGBA 通道：灰度取 R；灰度+alpha 的第 2 通道是 A
          for (let c = 0; c < channels; c += 1) row[x * channels + c] = sample(sx, sy, c === 1 && channels === 2 ? 3 : c);
        }
        const scan = Buffer.alloc(rowBytes + 1);
        scan[0] = filter;
        for (let i = 0; i < rowBytes; i += 1) {
          const a = i >= bpp ? row[i - bpp] : 0;
          const up = prev ? prev[i] : 0;
          const cc = prev && i >= bpp ? prev[i - bpp] : 0;
          let v = row[i];
          if (filter === 1) v -= a;
          else if (filter === 2) v -= up;
          else if (filter === 3) v -= (a + up) >> 1;
          else if (filter === 4) {
            const p = a + up - cc;
            const pa = Math.abs(p - a);
            const pb = Math.abs(p - up);
            const pc = Math.abs(p - cc);
            v -= pa <= pb && pa <= pc ? a : pb <= pc ? up : cc;
          }
          scan[i + 1] = v & 255;
        }
        prev = row;
        raws.push(scan);
      }
    }
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0);
    ihdr.writeUInt32BE(height, 4);
    ihdr[8] = bitDepth;
    ihdr[9] = colorType;
    ihdr[12] = interlace;
    return Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk("IHDR", ihdr),
      chunk("IDAT", zlib.deflateSync(Buffer.concat(raws))),
      chunk("IEND", Buffer.alloc(0)),
    ]);
  };
  let failed = 0;
  const expect = (label, ok) => {
    console.log(`${ok ? "PASS" : "FAIL"} ${label}`);
    if (!ok) failed += 1;
  };
  const w = 19;
  const h = 13;
  const rgba = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i += 1) {
    rgba[i * 4] = (i * 37) & 255;
    rgba[i * 4 + 1] = (i * 91 + 7) & 255;
    rgba[i * 4 + 2] = (i * 13 + 200) & 255;
    rgba[i * 4 + 3] = i % 5 === 0 ? 0 : 255;
  }
  for (const filter of [0, 1, 2, 3, 4]) {
    for (const colorType of [6, 2, 0, 4]) {
      const png = encode(w, h, rgba, colorType, filter);
      const img = decodePngRgba(png);
      let samePx = true;
      for (let i = 0; i < w * h; i += 1) {
        // 无 alpha 通道的 PNG 解码后 alpha 恒 255
        const want = (c) => {
          if (colorType === 0) return c === 3 ? 255 : rgba[i * 4];
          if (colorType === 2) return c === 3 ? 255 : rgba[i * 4 + c];
          if (colorType === 4) return c === 3 ? rgba[i * 4 + 3] : rgba[i * 4];
          return rgba[i * 4 + c];
        };
        for (let c = 0; c < 4; c += 1) if (img.rgba[i * 4 + c] !== want(c)) samePx = false;
      }
      expect(`decode filter=${filter} colorType=${colorType}`, samePx && pngInfo(png).width === w && img.height === h);
    }
  }
  const adam7 = decodePngRgba(encode(w, h, rgba, 6, 4, { interlace: 1 }));
  expect("decode Adam7 RGBA", adam7.rgba.every((v, i) => v === rgba[i]));
  const facts = {
    screenW: 5120,
    screenH: 2744,
    windows: [
      { h: 1, pid: 1352, cls: "Shell_TrayWnd", title: "", x: 0, y: 2648, w: 5120, hh: 96, ex: 0x88, cloaked: 0, iconic: false, exb: [0, 2648, 5120, 96], exe: "C:\\Windows\\explorer.exe" },
      { h: 2, pid: 1120, cls: "CabinetWClass", title: "Windows", x: 10, y: 10, w: 2200, hh: 1200, ex: 0x110, cloaked: 0, iconic: false, exb: [21, 10, 2178, 1189], exe: "C:\\Windows\\explorer.exe" },
      { h: 3, pid: 2600, cls: "Notepad", title: "a - Notepad", x: 490, y: 490, w: 3840, hh: 1950, ex: 0x110, cloaked: 0, iconic: false, exb: [501, 490, 3818, 1939], exe: "C:\\Windows\\System32\\notepad.exe" },
      { h: 4, pid: 8928, cls: "ApplicationFrameWindow", title: "Settings", x: 231, y: 192, w: 2426, hh: 1878, ex: 0x200100, cloaked: 0, iconic: false, exb: [242, 192, 2404, 1867], exe: "C:\\Windows\\System32\\ApplicationFrameHost.exe" },
      { h: 5, pid: 1352, cls: "ApplicationFrameWindow", title: "", x: 0, y: 0, w: 5120, hh: 2648, ex: 0x200100, cloaked: 2, iconic: false, exb: [11, 0, 5098, 2637], exe: "C:\\Windows\\explorer.exe" },
      { h: 6, pid: 4848, cls: "ConsoleWindowClass", title: "cmd.exe", x: 392, y: 392, w: 1860, hh: 1031, ex: 0xc0110, cloaked: 0, iconic: false, exb: [403, 392, 1838, 1020], exe: "C:\\Windows\\System32\\cmd.exe" },
    ],
  };
  expect("pickLiveFact primaryBounds", same(pickLiveFact(facts, "primaryBounds"), [0, 0, 5120, 2744]));
  expect("pickLiveFact taskbar", pickLiveFact(facts, "taskbar")?.h === 1);
  expect("pickLiveFact explorerWindow", pickLiveFact(facts, "explorerWindow")?.h === 2);
  expect("pickLiveFact notepadWindow", pickLiveFact(facts, "notepadWindow")?.h === 3);
  expect("pickLiveFact frameHostWindow", pickLiveFact(facts, "frameHostWindow")?.h === 4);
  // normalWindow 排除夹具窗（资源管理器 / 记事本 / 宿主窗），落在普通 cmd 控制台窗
  expect("pickLiveFact normalWindow", pickLiveFact(facts, "normalWindow")?.h === 6);
  expect("pickLiveFact minimizedWindow absent", pickLiveFact(facts, "minimizedWindow") === undefined);
  expect("pathValue exb", same(pathValue(pickLiveFact(facts, "notepadWindow"), "exb"), [501, 490, 3818, 1939]));
  const a = decodePngRgba(encode(w, h, rgba, 6, 0));
  const b = decodePngRgba(encode(w, h, rgba, 6, 0));
  expect("diffRatio identical = 0", diffRatio(a, b, [0, 0, w, h]) === 0 && diffRatioOutside(a, b, [2, 2, 4, 4]) === 0);
  const patchRect = [3, 2, 6, 5];
  const c = { width: w, height: h, rgba: new Uint8Array(rgba) };
  for (let y = 0; y < patchRect[3]; y += 1) {
    for (let x = 0; x < patchRect[2]; x += 1) {
      const o = ((patchRect[1] + y) * w + patchRect[0] + x) * 4;
      c.rgba[o] = (c.rgba[o] + 90) & 255;
    }
  }
  const inside = diffRatio(a, c, { x: patchRect[0], y: patchRect[1], w: patchRect[2], h: patchRect[3] });
  const outside = diffRatioOutside(a, c, { x: patchRect[0], y: patchRect[1], w: patchRect[2], h: patchRect[3] });
  expect("diffRatio inside=1 outside=0", inside === 1 && outside === 0);
  const patch = { width: patchRect[2], height: patchRect[3], rgba: new Uint8Array(patchRect[2] * patchRect[3] * 4) };
  for (let y = 0; y < patchRect[3]; y += 1) {
    for (let x = 0; x < patchRect[2]; x += 1) {
      const so = ((patchRect[1] + y) * w + patchRect[0] + x) * 4;
      patch.rgba.set(c.rgba.subarray(so, so + 4), (y * patchRect[2] + x) * 4);
    }
  }
  const align = patchAlign(c, patch, { x: patchRect[0], y: patchRect[1], w: patchRect[2], h: patchRect[3] });
  expect("patchAlign best=(0,0) ratio00=1", align.best.dx === 0 && align.best.dy === 0 && align.ratio00 === 1);
  // 贴片落位偏 1px：在 (x+1,y+1) 处比对时，最佳对齐偏移必须指向 (-1,-1) 而不是 (0,0)
  const shifted = patchAlign(c, patch, { x: patchRect[0] + 1, y: patchRect[1] + 1, w: patchRect[2], h: patchRect[3] });
  expect("patchAlign 1px 落位偏差被识别为 best=(-1,-1)", shifted.best.dx === -1 && shifted.best.dy === -1 && shifted.ratio00 < 1);
  // W17 修复回归：传入 popupHwnd 时只归一弹窗的 window_id，根窗与其余字段原样保留；不传时不做任何归一
  const sb = structuralOf(
    { kind: "promise_resolved", outcome: { ok: true, width: 10, height: 20, captured: [{ window_id: 7, pid: 1 }, { window_id: 99, pid: 1 }], gaps: [] } },
    99,
  );
  expect(
    "structuralOf 归一弹窗 window_id（根窗不动）",
    sb.captured[1].window_id === "<popup>" && sb.captured[0].window_id === 7 && sb.captured[0].pid === 1 && sb.ok === true && sb.width === 10,
  );
  const sbRaw = structuralOf({ kind: "promise_resolved", outcome: { ok: true, captured: [{ window_id: 99 }], gaps: [] } });
  expect("structuralOf 未传 popupHwnd 不归一", sbRaw.captured[0].window_id === 99);
  console.log(failed === 0 ? "SELFTEST OK" : `SELFTEST FAILED (${failed})`);
  process.exit(failed === 0 ? 0 : 1);
}

const isEntry = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(SELF_PATH);
if (isEntry) {
  const workerIdx = process.argv.indexOf("--worker");
  if (workerIdx >= 0) {
    runProbeWorker({ addonPath: process.argv[workerIdx + 1], probe: PROBE, scenarios: CAPTURE_SCENARIOS });
  } else {
    main().catch((err) => {
      console.error(`[${PROBE}] FATAL:`, err?.stack ?? err);
      process.exit(2);
    });
  }
}
