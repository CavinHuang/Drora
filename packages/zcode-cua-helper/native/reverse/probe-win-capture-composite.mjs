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
 *                           测主线程最大延迟与同步占用（验证真 AsyncWorker 不再同步阻塞 ~600ms）；六路结果形状、
 *                           至少 1 路成功、busy 路数（官方出现争用超时才要求我方也出现）、busy 路落定耗时的上下界、
 *                           相邻成功路落定间隔（判并发抓图）、最快成功路落定耗时（规格 §13.10）
 *   S2 composite-popup      记事本 + 右键菜单弹窗（#32768）：返回结构（ok/width/height/bounds/captured/gaps）两侧
 *                           逐值相等；解码 PNG 验证弹窗区真实像素合成（与无弹窗基线对比、与单独抓取的弹窗逐像素
 *                           对齐，最佳偏移必须为 (0,0)）；两侧复合截图在弹窗矩形内逐像素一致（R/G/B/A、容差 2，
 *                           另有矩形内平均绝对差上界）、两侧弹窗贴片逐像素一致（规格 §13.10）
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
 * 场景级 PARTIAL（有检查项因前置不成立而未执行，即 check 级 SKIPPED）不改退出码：summary.skippedChecks 计数，
 * 由验收器计覆盖缺口（与 probe-win-surface-host-matrix.mjs 同口径）；验收器不带 --require-full-coverage 时缺口
 * 只标注、不改结论，收官验收须带该开关（规格 §13.10 第 4 条）。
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
// 报告结构版本：2 = 场景状态新增 PARTIAL，summary 新增 partial / skippedChecks / skippedCheckIds，场景行带 skippedChecks
//（W12 验收口径收紧，规格 §13.10 第 4 条；与 probe-win-surface-host-matrix.mjs 的版本 2 同义）。
const PROBE_VERSION = 3;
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

/**
 * 矩形裁剪到画幅内。除裁剪后的矩形外，还返回可见部分在原矩形里的起点（ox / oy）。
 * 修复依据（独立复核，规格 §13.11 第 2 条）：原实现只把负的原点抬到 0、宽高不减。弹窗越过根窗左 / 上边缘时
 * （矩形 [-8, 4, 16, 12] 在 96×72 画布上）可见面积 8×12 = 96 px 被记成 192 px，画布列 8–15 不在弹窗内却进了
 * 弹窗矩形门禁，贴片对齐的取样列也整体错位。
 */
function clipRect(rect, width, height) {
  const rx = Math.trunc(rect.x ?? rect[0] ?? 0);
  const ry = Math.trunc(rect.y ?? rect[1] ?? 0);
  const rw = Math.trunc(rect.w ?? rect[2] ?? 0);
  const rh = Math.trunc(rect.h ?? rect[3] ?? 0);
  const x = Math.max(0, rx);
  const y = Math.max(0, ry);
  return {
    x,
    y,
    w: Math.max(0, Math.min(rw - (x - rx), width - x)),
    h: Math.max(0, Math.min(rh - (y - ry), height - y)),
    ox: x - rx,
    oy: y - ry,
  };
}

function pixelDiffers(a, b, ia, ib, threshold) {
  return (
    Math.abs(a[ia] - b[ib]) > threshold ||
    Math.abs(a[ia + 1] - b[ib + 1]) > threshold ||
    Math.abs(a[ia + 2] - b[ib + 2]) > threshold
  );
}

/**
 * 四通道版：alpha 也参与。修复依据（独立复核）：pixelDiffers 只比 RGB，我方弹窗区 alpha 置 0（RGB 不变）时跨侧门禁
 * 42/42 通过，与检查项名「逐像素一致」不符。既有门禁（整幅 ≤ 0.10、本侧贴片对齐）沿用 HEAD 的 RGB 口径不动；
 * 新增的跨侧弹窗矩形 / 贴片门禁用四通道。
 */
function pixelDiffersRGBA(a, b, ia, ib, threshold) {
  return pixelDiffers(a, b, ia, ib, threshold) || Math.abs(a[ia + 3] - b[ib + 3]) > threshold;
}

function diffCount(a, b, rect, threshold, rgba = false) {
  const differs = rgba ? pixelDiffersRGBA : pixelDiffers;
  let diff = 0;
  for (let y = rect.y; y < rect.y + rect.h; y += 1) {
    for (let x = rect.x; x < rect.x + rect.w; x += 1) {
      if (differs(a.rgba, b.rgba, (y * a.width + x) * 4, (y * b.width + x) * 4, threshold))
        diff += 1;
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

/**
 * 区域内差异像素数（整数；占比按 3 位小数落盘时分不清 0 与千分之几，门禁需要像素级分辨率）；无效返回 null。
 * alpha: true 时 alpha 通道也参与（跨侧「逐像素一致」门禁用）。
 */
export function diffPx(a, b, rect, threshold = 16, { alpha = false } = {}) {
  if (a.width !== b.width || a.height !== b.height) return null;
  const r = clipRect(rect, a.width, a.height);
  if (!(r.w > 0 && r.h > 0)) return null;
  return diffCount(a, b, r, threshold, alpha);
}

/** 区域内四通道（R/G/B/A）平均绝对差（0–255）；区域无效或两图尺寸不同返回 null。 */
export function meanAbsDiffRgba(a, b, rect) {
  if (a.width !== b.width || a.height !== b.height) return null;
  const r = clipRect(rect, a.width, a.height);
  if (!(r.w > 0 && r.h > 0)) return null;
  let sum = 0;
  for (let y = r.y; y < r.y + r.h; y += 1) {
    for (let x = r.x; x < r.x + r.w; x += 1) {
      const ia = (y * a.width + x) * 4;
      const ib = (y * b.width + x) * 4;
      sum +=
        Math.abs(a.rgba[ia] - b.rgba[ib]) +
        Math.abs(a.rgba[ia + 1] - b.rgba[ib + 1]) +
        Math.abs(a.rgba[ia + 2] - b.rgba[ib + 2]) +
        Math.abs(a.rgba[ia + 3] - b.rgba[ib + 3]);
    }
  }
  return sum / (r.w * r.h * 4);
}

/** 区域内 alpha 通道差异像素数（|ΔA| > threshold），只用于解释差异像素里有多少来自 alpha；无效返回 null。 */
export function alphaDiffPx(a, b, rect, threshold = 2) {
  if (a.width !== b.width || a.height !== b.height) return null;
  const r = clipRect(rect, a.width, a.height);
  if (!(r.w > 0 && r.h > 0)) return null;
  let diff = 0;
  for (let y = r.y; y < r.y + r.h; y += 1) {
    for (let x = r.x; x < r.x + r.w; x += 1) {
      if (
        Math.abs(a.rgba[(y * a.width + x) * 4 + 3] - b.rgba[(y * b.width + x) * 4 + 3]) > threshold
      )
        diff += 1;
    }
  }
  return diff;
}

/** 区域内有效像素数（rect 裁剪到画幅后）。 */
export function rectArea(rect, width, height) {
  const r = clipRect(rect, width, height);
  return r.w > 0 && r.h > 0 ? r.w * r.h : 0;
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
 * alpha: true 时 alpha 也参与（跨侧贴片门禁用）；既有调用方不传，行为不变。
 * 矩形越过画布左 / 上边缘时，可见部分对应贴片里被裁掉 ox / oy 之后的区域，取样起点随之下移（规格 §13.11 第 2 条）。
 * ratio00 与 best.ratio 是 3 位小数的落盘值；ratio00Exact 与 bestRatioExact 是未舍入的值，阈值比较一律用后者
 * （规格 §13.11 第 4 条：2939 / 3000 = 0.97967 舍入成 0.980 后曾按 ≥ 0.98 放行）。
 */
export function patchAlign(canvas, patch, rect, search = 2, tol = 2, { alpha = false } = {}) {
  const r = clipRect(rect, canvas.width, canvas.height);
  if (!(r.w > 0 && r.h > 0) || patch.width < r.w + r.ox || patch.height < r.h + r.oy) return null;
  const differs = alpha ? pixelDiffersRGBA : pixelDiffers;
  let best = null;
  let bestExact = null;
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
          if (
            !differs(
              canvas.rgba,
              patch.rgba,
              (cy * canvas.width + cx) * 4,
              ((y + r.oy) * patch.width + (x + r.ox)) * 4,
              tol,
            )
          ) {
            same += 1;
          }
        }
      }
      const ratio = seen > 0 ? same / seen : 0;
      if (dx === 0 && dy === 0) ratio00 = ratio;
      // 严格大于才替换：并列时保留先遍历到的偏移
      if (bestExact === null || ratio > bestExact) {
        best = { dx, dy, ratio: round3(ratio) };
        bestExact = ratio;
      }
    }
  }
  return { best, ratio00: round3(ratio00), ratio00Exact: ratio00, bestRatioExact: bestExact };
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

// —— S1 并发闸门的计时口径（W12 验收口径收紧，规格 §13.10 第 5–8 条）——
/** 官方并发闸门：模块级 std::timed_mutex 的 try_lock_for(250ms)，抢不到即回 busy（规格 §8.3）。 */
export const CAPTURE_GATE_WAIT_MS = 250;
/** N-API AsyncWorker 跑在 libuv 线程池，默认 4 线程（UV_THREADPOOL_SIZE 可改）。 */
export const LIBUV_THREADPOOL_DEFAULT = 4;
/**
 * busy 落定下界的余量（规格 §13.10 第 7 条）。依据：每条 busy 都来自等满闸门 250ms 的超时（源码
 * screen_capture_win.cc 的 try_lock_for(kCaptureGateTimeout)，官方闸门同口径，规格 §8.3），落定耗时不应明显低于 250ms；
 * 不等锁、立即回 busy 的实现（等待上限 0ms）在这一条上直接暴露。线程池派发与主线程回调只会让落定更晚，可能让实测值
 * 偏低的只有系统定时器提前唤醒（最多一个调度量子，Windows 默认 15.6ms），取 25ms（10%）。
 */
export const BUSY_SETTLE_LOWER_MARGIN_MS = 25;
/** 首批路落定上界的固定余量：线程池派发 + 定时器粒度。 */
export const BUSY_FIRST_BATCH_SLOP_MS = 25;
/** 首批路落定上界的最小总余量（主线程很空闲时也要留的底线）。 */
export const BUSY_FIRST_BATCH_MIN_SLACK_MS = 50;
/**
 * 排队批落定上界的余量：与本场景「并发期间最大心跳延迟 < 150ms」同一常数；排队批的开始时刻还取决于哪个线程先空出来。
 */
export const BUSY_MAIN_THREAD_SLACK_MS = 150;
/**
 * 同侧相邻成功路落定间隔的下界（规格 §13.10 第 6 条）。容量 1 的闸门下，后一路要等前一路放锁才能开始抓图，相邻成功路
 * 的落定间隔就是后一路的纯抓图耗时（整窗抓图 + PNG 编码 + 跨线程回传，百万像素级）；两路同刻落定只能是并发抓图。
 * 这是未经真机校准的保守下界，真机回填 okSettleGapsMs 后再校准。
 */
export const SERIAL_SETTLE_GAP_MIN_MS = 25;

/** 线程池线程数：libuv 读 UV_THREADPOOL_SIZE 的规则（atoi；0 → 1；超过或绕过上限 → 1024）；未设置按缺省 4。 */
export function libuvThreadPoolSize(threadPoolSize = null) {
  if (threadPoolSize === null || threadPoolSize === undefined) return LIBUV_THREADPOOL_DEFAULT;
  const parsed = Number.parseInt(String(threadPoolSize), 10);
  let pool = Number.isNaN(parsed) ? 0 : parsed;
  if (pool === 0) pool = 1;
  if (pool < 0 || pool > 1024) pool = 1024;
  return pool;
}

/**
 * 一条 busy 路的落定耗时应落在的区间 [lower, upper]（纯函数）。
 * lower：闸门等待 250ms 减余量，各路相同。
 * upper：250ms × (批序号 + 1) + 余量，批序号 = ⌊下标 / 线程池线程数⌋。并发各路同刻入队、线程池按入队顺序取走：
 *   - 首批（下标 < 线程数）立即开始等，最晚 250ms + 余量落定。余量 = 线程池派发与定时器粒度（25ms）+ 主线程回调延迟
 *     （不超过本轮实测的最大心跳延迟 maxLagMs），且不小于 50ms；
 *   - 排队批要等有线程空出来才开始等：首批最晚在 250ms 超时返回，所以最晚再 +250ms；线程交接时刻不稳定，余量取 150ms。
 * 旧口径只有一个单边上界 ⌈路数 / 线程数⌉ × 250 + 150：等待上限 0ms / 300ms / 400ms 的实现都能通过。
 */
export function busySettleBand({ index, threadPoolSize = null, maxLagMs = null }) {
  const pool = libuvThreadPoolSize(threadPoolSize);
  const batch = Math.floor(Math.max(0, Number(index) || 0) / pool);
  const lag = Number.isFinite(Number(maxLagMs)) ? Number(maxLagMs) : 0;
  const slack =
    batch === 0
      ? Math.max(BUSY_FIRST_BATCH_MIN_SLACK_MS, round1(lag + BUSY_FIRST_BATCH_SLOP_MS))
      : BUSY_MAIN_THREAD_SLACK_MS;
  return {
    pool,
    batch,
    lower: CAPTURE_GATE_WAIT_MS - BUSY_SETTLE_LOWER_MARGIN_MS,
    upper: CAPTURE_GATE_WAIT_MS * (batch + 1) + slack,
  };
}

/**
 * 同侧一轮里相邻成功路的落定间隔（纯函数）：按落定时刻排序后逐对相减。成功路不足 2 条或缺少落定时刻时 gaps 为空。
 */
export function okSettleGapsMs(calls) {
  const ends = (Array.isArray(calls) ? calls : [])
    .filter(
      (c) =>
        c?.kind === "promise_resolved" && c.outcome?.ok === true && Number.isFinite(c.settledAtMs),
    )
    .map((c) => ({ call: `${c.callKind}#${c.index}`, settledAtMs: c.settledAtMs }))
    .sort((a, b) => a.settledAtMs - b.settledAtMs);
  const gaps = ends.slice(1).map((c, i) => ({
    from: ends[i].call,
    to: c.call,
    gapMs: round1(c.settledAtMs - ends[i].settledAtMs),
  }));
  return { ends, gaps };
}

// 导出供回归测试用假 addon 直接驱动 S1 的 worker 场景（断言逐路计时的真实代码路径）。
export const CAPTURE_SCENARIOS = {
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
        jobs.push({
          kind,
          s0,
          syncMs: round1(performance.now() - s0),
          promise: thrown ? null : Promise.resolve(ret),
          thrown,
        });
      };
      for (let i = 0; i < 3; i += 1) launch("monitor", () => addon.captureMonitorPngAsync(monitorBounds));
      for (let i = 0; i < 3; i += 1) {
        launch("window", () =>
          addon.captureWindowPngVerifiedAsync(root.windowId, root.pid, root.expectedCanonicalBundleId, root.expectedBounds),
        );
      }
      // 计时修正（规格 §13.10 第 5 条）：原写法把耗时写在对象字面量 `{ …, ms: now - s0, ...(await promise) }` 里，ms 在 await
      // 之前求值，量到的是「该路发起到六路全部发起完」的偏移（17 份报告 busy 路记 0.1–7.7ms，而同轮运行总时长 556–1501ms）。
      // 现在先等承诺落定再取时间，逐路记发起时刻 / 落定时刻 / 两者之差；字段改名 settleMs，不与旧报告里歧义的 ms 混用。
      // 每路保留调用类型 callKind：返回态的 kind（promise_resolved 等）会覆盖 launch 时的 monitor / window 标签。
      //
      // 落定时刻在承诺兑现的第一时间取，结果摘要（PNG sha256 等同步工作）挪到全部落定之后（规格 §13.10 第 6 条）：
      // 原先摘要夹在每路的 then 回调里，同刻完成的两路会被主线程上的摘要工作人为隔开，相邻成功路落定间隔就判不出并发抓图。
      const calls = await Promise.all(
        jobs.map(async (j, index) => {
          const settled = (settledAt) => ({
            index,
            callKind: j.kind,
            launchMs: round1(j.s0 - t0),
            syncMs: j.syncMs,
            settledAtMs: round1(settledAt - t0),
            settleMs: round1(settledAt - j.s0),
          });
          if (j.thrown) {
            return {
              ...settled(performance.now()),
              kind: "sync_throw",
              thrown: { name: j.thrown.name, message: String(j.thrown.message).slice(0, 200) },
            };
          }
          try {
            const value = await j.promise;
            const settledAt = performance.now();
            return { ...settled(settledAt), raw: value };
          } catch (err) {
            const settledAt = performance.now();
            return {
              ...settled(settledAt),
              rejected: { name: err?.name, message: String(err?.message).slice(0, 200) },
            };
          }
        }),
      );
      for (const c of calls) {
        if (Object.hasOwn(c, "raw")) {
          const value = c.raw;
          delete c.raw;
          c.kind = "promise_resolved";
          c.outcome = outcomeSummary(value);
        } else if (c.rejected) {
          const thrown = c.rejected;
          delete c.rejected;
          c.kind = "promise_rejected";
          c.thrown = thrown;
        }
      }
      // 全部落定后再等两个定时周期：同步阻塞期间一个心跳样本都不会产生，停止前至少落 1 个样本才能把阻塞时长记进 maxLag
      await sleep(30);
      runs.push({ heartbeat: hb.stop(), totalMs: round1(performance.now() - t0), calls });
    }
    // busy 落定上界要按线程池线程数分批：回报宿主的 UV_THREADPOOL_SIZE（未设置为 null，按 libuv 缺省 4）
    return { idleHeartbeat, runs, threadPoolSize: process.env.UV_THREADPOOL_SIZE ?? null };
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

// check 级「未执行」行与场景结论（W12 验收口径收紧，规格 §13.10 第 4 条；口径与字段名同 probe-win-surface-host-matrix.mjs）。
// 修复依据：官方复合截图未成功 / 弹窗夹具两侧都打不开 / 贴片 P 未成功抓取时，原实现只写一条 INFO（或什么都不写）就跳过
// 该组断言，场景状态只由「已产生的硬检查」决定，于是仍记 PASS；验收器对探针原先只数场景级 SKIPPED。
function checkSkipped(id, official, rebuilt, note, side = "both") {
  return { id, kind: "info", status: "SKIPPED", side, official, rebuilt, note };
}

/** check 级「未验证」行：status === "SKIPPED"，或 note 以 "SKIPPED" 开头（验收器 isProbeSkippedCheck 对两种写法都识别）。 */
export function isSkippedCheck(check) {
  if (!check || typeof check !== "object") return false;
  if (check.status === "SKIPPED") return true;
  return typeof check.note === "string" && check.note.startsWith("SKIPPED");
}

/**
 * 场景结论（纯函数，主流程 / 自测 / 回归测试共用）：有硬检查 FAIL → FAIL；没有任何已执行并通过的硬检查 → SKIPPED；
 * 存在 check 级 SKIPPED → PARTIAL；否则 PASS。PASS 只表示「本场景的检查项全部执行且通过」。
 * W12 对 OFFICIAL_BASELINE_VIOLATION 的既有语义不变：不计场景 FAIL（它是官方自身违反探针假设，不是对齐失败）。
 */
export function scenarioVerdict(checks) {
  const list = Array.isArray(checks) ? checks : [];
  const failed = list.filter((c) => c?.status === "FAIL");
  const skippedChecks = list.filter(isSkippedCheck).length;
  let status;
  if (failed.length > 0) status = "FAIL";
  else if (!list.some((c) => c?.status === "PASS")) status = "SKIPPED";
  else status = skippedChecks > 0 ? "PARTIAL" : "PASS";
  return { status, reason: failed[0]?.id ?? "", skippedChecks };
}

/**
 * 汇总（纯函数）：既有字段之外给出 partial（PARTIAL 场景数）、skippedChecks（全部场景的 check 级 SKIPPED 行数）与
 * skippedCheckIds（被跳过的检查项「场景 id: 检查项 id」，最多 8 条），验收器读 skippedChecks 计覆盖缺口。
 * 恒等式：pass + partial + fail + skipped + setupFailed === scenarios。
 */
export function summarizeScenarioRows(rows, { mode = null } = {}) {
  const list = Array.isArray(rows) ? rows : [];
  const count = (status) => list.filter((r) => r.status === status).length;
  const checksAll = list.flatMap((r) => (Array.isArray(r?.checks) ? r.checks : []));
  const skippedRows = list.flatMap((r) =>
    (Array.isArray(r?.checks) ? r.checks : [])
      .filter(isSkippedCheck)
      .map((c) => `${r.id}: ${c.id ?? "(无 id)"}`),
  );
  const summary = {
    mode,
    scenarios: list.length,
    pass: count("PASS"),
    partial: count("PARTIAL"),
    fail: count("FAIL"),
    skipped: count("SKIPPED"),
    setupFailed: count("SETUP_FAILED"),
    checksTotal: checksAll.filter(
      (c) =>
        c?.status === "PASS" || c?.status === "FAIL" || c?.status === "OFFICIAL_BASELINE_VIOLATION",
    ).length,
    checksPass: checksAll.filter((c) => c?.status === "PASS").length,
    checksFail: checksAll.filter((c) => c?.status === "FAIL").length,
    officialBaselineViolations: checksAll.filter((c) => c?.status === "OFFICIAL_BASELINE_VIOLATION")
      .length,
    info: checksAll.filter((c) => c?.status === "INFO").length,
    skippedChecks: skippedRows.length,
    skippedCheckIds: skippedRows.slice(0, 8),
  };
  summary.aligned = summary.checksFail === 0 && summary.checksPass > 0;
  summary.verified = summary.checksPass > 0;
  return summary;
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
// 导出供回归测试用合成 PNG 走与 run() 相同的 metrics 计算路径。
export function compositeMetrics(kind, root, popup, baselineA = null) {
  const A = decodeB64((baselineA ?? kind.A)?.pngB64);
  const B = decodeB64(kind.B?.pngB64);
  const P = decodeB64(kind.P?.pngB64);
  const metrics = {};
  const rect = compositeRect(root.expectedBounds, popup.exb);
  metrics.popupRectInCanvas = [rect.x, rect.y, rect.w, rect.h];
  // 弹窗矩形占画幅的比例 = 整幅差异门禁对弹窗区的分辨力上限（24 份报告实测 2.9%–5.3%，规格 §13.10 证据基线）
  if (B)
    metrics.popupShareOfCanvas = round4(rectArea(rect, B.width, B.height) / (B.width * B.height));
  if (A && B && A.width === B.width && A.height === B.height) {
    metrics.insideDiffRatio = round3(diffRatio(A, B, rect, 16));
    metrics.outsideDiffRatio = round3(diffRatioOutside(A, B, rect, 16));
  }
  if (B && P) metrics.patchAlign = patchAlign(B, P, rect);
  return metrics;
}

// —— 跨侧像素门禁（W12 验收口径收紧，规格 §13.10 第 1–3 条）——
// 修复依据（独立复核）：整幅差异占比 ≤ 0.10 对弹窗区没有分辨力——弹窗只占画幅 2.9%–5.3%，弹窗 100% 不同时整幅占比
// 也 ≤ 0.053；本侧占比带 max(0.05, 官方 × 0.6) 在官方占比 0.063–0.093 时由 0.05 下限主导，弹窗内变化像素少一半或多六成
// 都能通过。两侧是否合成了同样的像素，只能直接比两侧的像素。
/**
 * 弹窗矩形内跨侧差异像素占比上限（未在真实像素上验证，待真机回填校准，规格 §13.10 第 2 条）：24 份报告 72 行跨侧整幅
 * 差异像素 < 2 906 px，其中 25 行两侧 B 字节相同；0.005 折合 1 527 / 843 / 1 036 px，比证据能排除的上界更紧。
 */
export const CROSS_POPUP_DIFF_RATIO_LIMIT = 0.005;
/**
 * 跨侧弹窗像素门禁的通道容差：2，与贴片门禁同一口径。修复依据（独立复核）：原取 24，我方弹窗区按 90% 不透明度合成时
 * 墨迹像素每通道只差约 20，diffPx = 0，42/42 硬检查全部通过；72 行里 25 行两侧 B 字节相同，说明零偏差可达。
 */
export const CROSS_PIXEL_TOLERANCE = 2;
/** 整幅门禁仍按 HEAD 的口径（RGB、容差 24、占比 ≤ 0.10），不随弹窗矩形门禁收紧。 */
const CROSS_WHOLE_TOLERANCE = 24;
/**
 * 弹窗矩形内跨侧平均绝对差上限（R/G/B/A 四通道）。依据：24 份报告跨侧整幅平均绝对差最大 0.008（3 位小数，真值 < 0.0085）；
 * 即便整幅差异全部落在最小的 altFMenu 矩形（占画幅 2.90%）内，四通道均值也只有 0.0085 × 3/4 ÷ 0.029 ≈ 0.22。
 * 像素计数门禁对「很多像素各差一点」不敏感，这条补上（90% 不透明度合成的矩形内均值约 0.6）。
 */
export const CROSS_POPUP_MEAN_ABS_LIMIT = 0.2;
/**
 * 跨侧弹窗贴片一致率下限（未在真实像素上验证，待真机回填校准）：跨侧 P 字节相同的 67 行一致率为 1；另外 5 行都是
 * findDialog、两侧 P 字节不同，像素不在盘上、一致率无从得知。0.98 是给这类行的余量，数值上与本侧 B 对 P 的实测最小值
 *（findDialog 0.98）相同，但依据是跨侧实测：其余 67 行都为 1。
 */
export const CROSS_PATCH_MIN_RATIO00 = 0.98;
/** 本侧弹窗区基线差异占比的下限与带宽：max(0.02, 官方 × 0.3)。 */
export const INSIDE_FLOOR = 0.02;
export const INSIDE_REL = 0.3;
const round4 = (n) => Math.round(n * 1e4) / 1e4;
const round5 = (n) => Math.round(n * 1e5) / 1e5;

/** 本侧弹窗区占比的下限 max(0.02, 官方 × 0.3)；官方占比不可得时只剩绝对下限。 */
export function insideLowerBound(officialInside) {
  return round3(
    Math.max(INSIDE_FLOOR, INSIDE_REL * (typeof officialInside === "number" ? officialInside : 0)),
  );
}

/** 两侧占比之差的容差带（纯函数）：带宽与下限同式；lower / upper 是我方占比的允许区间（下限与带宽两条约束的交集）。 */
export function insideBand(officialInside, rebuiltInside) {
  if (typeof officialInside !== "number" || typeof rebuiltInside !== "number") {
    return { tolerance: null, delta: null, lower: null, upper: null, ok: false };
  }
  const tolerance = insideLowerBound(officialInside);
  const delta = round3(Math.abs(officialInside - rebuiltInside));
  const lower = round3(Math.max(insideLowerBound(officialInside), officialInside - tolerance));
  return {
    tolerance,
    delta,
    lower,
    upper: round3(officialInside + tolerance),
    ok: delta <= tolerance,
  };
}

/**
 * 跨侧像素门禁的实测值（纯函数，入参是已解码的像素）：b = 两侧复合截图在弹窗矩形内的差异，p = 两侧弹窗贴片的对齐。
 * state：ok（已比较）| undecodable（某侧没有像素，side 指明哪一侧）| size_mismatch | rect_mismatch | rect_invalid。
 */
export function crossSideImages({ bo, br, po, pr, rectO, rectR }) {
  let b;
  if (!bo && !br) b = { state: "undecodable", side: "both" };
  else if (!bo) b = { state: "undecodable", side: "official" };
  else if (!br) b = { state: "undecodable", side: "rebuilt" };
  else if (bo.width !== br.width || bo.height !== br.height)
    b = { state: "size_mismatch", official: [bo.width, bo.height], rebuilt: [br.width, br.height] };
  else if (!Array.isArray(rectO) || !Array.isArray(rectR) || !same(rectO, rectR))
    b = { state: "rect_mismatch", official: rectO ?? null, rebuilt: rectR ?? null };
    else {
      // 矩形越过画布边缘时按可见部分比较与计数（规格 §13.11 第 2 条）；落盘同时保留完整矩形与裁剪后的 visibleRect
      const visible = clipRect(rectO, bo.width, bo.height);
      const visibleRect = [visible.x, visible.y, visible.w, visible.h];
      const area = rectArea(visibleRect, bo.width, bo.height);
      if (area <= 0) b = { state: "rect_invalid", rect: rectO };
      else {
        // 弹窗矩形门禁：四通道（含 alpha）、容差 2。像素计数与矩形内平均绝对差各是一条门禁（ok 只表示像素计数在限内）。
        const px = diffPx(bo, br, visibleRect, CROSS_PIXEL_TOLERANCE, { alpha: true });
        const rectMean = meanAbsDiffRgba(bo, br, visibleRect);
        const whole = diffPx(bo, br, [0, 0, bo.width, bo.height], CROSS_WHOLE_TOLERANCE);
        b = {
          state: "ok",
          tolerance: CROSS_PIXEL_TOLERANCE,
          canvas: [bo.width, bo.height],
          rect: rectO,
          visibleRect,
          area,
        diffPx: px,
        alphaDiffPx: alphaDiffPx(bo, br, visibleRect, CROSS_PIXEL_TOLERANCE),
        ratio: round5(px / area),
        limit: CROSS_POPUP_DIFF_RATIO_LIMIT,
        ok: px / area <= CROSS_POPUP_DIFF_RATIO_LIMIT,
        rectMeanAbsDiff: round5(rectMean),
        meanLimit: CROSS_POPUP_MEAN_ABS_LIMIT,
        meanOk: rectMean <= CROSS_POPUP_MEAN_ABS_LIMIT,
        wholeDiffPx: whole,
        wholeRatio: round5(whole / (bo.width * bo.height)),
        wholeMeanAbsDiff: round5(meanAbsDiff(bo, br)),
      };
    }
  }
  let p;
  if (!po && !pr) p = { state: "undecodable", side: "both" };
  else if (!po) p = { state: "undecodable", side: "official" };
  else if (!pr) p = { state: "undecodable", side: "rebuilt" };
  else if (po.width !== pr.width || po.height !== pr.height)
    p = { state: "size_mismatch", official: [po.width, po.height], rebuilt: [pr.width, pr.height] };
  else {
    // 与本侧贴片对齐同口径：±2px 搜索、通道容差 2，另加 alpha；(0,0) 须是最佳偏移。patchAlign 遇到并列取先遍历到的偏移
    //（纯色贴片下所有偏移一致率相同），所以判「没有偏移比 (0,0) 更好」（并列即可），不要求 best 字面等于 (0,0)。
    const align = patchAlign(po, pr, [0, 0, po.width, po.height], 2, 2, { alpha: true });
    p = align
      ? {
          state: "ok",
          size: [po.width, po.height],
          search: 2,
          tolerance: 2,
          alpha: true,
          best: align.best,
          ratio00: align.ratio00,
          ratio00Exact: align.ratio00Exact,
          bestRatioExact: align.bestRatioExact,
          limit: CROSS_PATCH_MIN_RATIO00,
          // 阈值与「没有偏移严格好于 (0,0)」都用未舍入的值比较（规格 §13.11 第 4 条）
          ok:
            align.ratio00Exact >= CROSS_PATCH_MIN_RATIO00 &&
            align.bestRatioExact <= align.ratio00Exact,
        }
      : { state: "rect_invalid", size: [po.width, po.height] };
  }
  return { b, p };
}

/** 从两侧的场景结果取像素并做跨侧门禁（pngB64 只在 compare 时的内存里，落盘前被 stripPngB64 换成占位串）。 */
export function crossSidePopupMetrics(o, r) {
  return crossSideImages({
    bo: decodeB64(o?.B?.pngB64),
    br: decodeB64(r?.B?.pngB64),
    po: decodeB64(o?.P?.pngB64),
    pr: decodeB64(r?.P?.pngB64),
    rectO: o?.metrics?.popupRectInCanvas ?? null,
    rectR: r?.metrics?.popupRectInCanvas ?? null,
  });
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

// 导出供回归测试直接驱动 S1 / S2 的 compare（合成图像经探针自己的 PNG 解码与像素度量）。
export function buildScenarios(ctx) {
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
      // 修复（W17 终验第 1 轮）：官方并发闸门是模块级互斥量 + try_lock_for(250ms)，抢不到锁的一路返回 busy。
      // 6 路同时发起时「几路成功」取决于每路抓图耗时与时序（终验 r1 arm64 实测 okCount 2 vs 3、busy 4 vs 3），
      // 用例名早已声明「哪一路抢到随时序变化不比」，聚合里却仍逐值比较成功路数——那是时序量，不是对齐量。
      // 可比的不变量：总路数与类型多重集、每路只能是「成功」或 busy（不得出现别的错误码或抛错）、成功路宽高按
      // 类型一致；成功路数只留 INFO。
      // 收紧（W12 验收口径收紧，规格 §13.10 第 6、7 条）：独立复核指出只比聚合形状约束不了闸门容量——放行更多路抓图、
      // 从不等锁或等待更久的实现都能通过。补成硬检查的是与成功路数无关的时序不变量：相邻成功路落定间隔（判并发抓图）、
      // busy 路落定耗时的上下界（判不等锁 / 等待更久）；busy 路数只在官方出现 busy 时要求我方也出现。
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
      // 公式不变；耗时改用 worker 修正后的逐路落定耗时 settleMs（旧字段 calls[].ms 是发起偏移，见 concurrentCapture）。
      const settleOf = (c) => (Number.isFinite(c?.settleMs) ? c.settleMs : null);
      const fastestOkMs = (s) => {
        const ms = callsOf(s)
          .filter(isOk)
          .map(settleOf)
          .filter((v) => v !== null);
        return ms.length > 0 ? Math.min(...ms) : null;
      };
      const fastLimit = round1(Math.max(50, (fastestOkMs(off) ?? 0) * 1.5 + 25));
      checks.push(
        checkBounded(
          "最快一路成功抓图墙钟耗时 ≤ max(50, 官方×1.5+25) ms（成功路的最小落定耗时，即首个持锁者的纯抓图时间）",
          fastestOkMs(off),
          fastestOkMs(reb),
          fastLimit,
          fastestOkMs(reb) !== null && fastestOkMs(reb) <= fastLimit,
        ),
      );
      // —— busy 路数（规格 §13.10 第 7 条）——
      // 修复依据（独立复核）：「两侧各至少 1 路 busy」不是无条件的不变量——容量 1 + 250ms 等待 + 4 线程池在单路抓图约 ≤ 80ms
      // 时 6 路都会成功（3 倍抓图耗时 < 250ms，等待中的路都能在超时前拿到锁），原先官方侧记基线违反、我方同值记 FAIL，是假红。
      // 改为以官方为前提：官方本轮出现 busy，才要求我方也出现（从不返回 busy = 放行并发抓图）；官方 6 路全部成功时两侧都记
      // SKIPPED——本轮没有争用超时，闸门容量无从判定，不判任何一侧失败。
      const busyCount = (s) => callsOf(s).filter(isBusy).length;
      const busyMinId =
        "6 路并发至少 1 路 busy（官方出现争用超时时我方也必须出现；从不返回 busy 即放行并发抓图）";
      if (busyCount(off) === 0) {
        checks.push(
          checkSkipped(
            busyMinId,
            busyCount(off),
            busyCount(reb),
            `SKIPPED: 官方 6 路全部成功、没有 busy（单路抓图耗时短到 250ms 内能排完 6 路），本轮没有争用超时，闸门容量无从判定（我方 busy ${busyCount(reb)} 路）`,
          ),
        );
      } else {
        checks.push(...expectBoth(busyMinId, busyCount, (v) => v >= 1, ">=1")(off, reb));
      }
      const maxLag = (s) => Math.max(0, ...(s.runs ?? []).map((r) => r.heartbeat?.maxLagMs ?? 0));
      // —— busy 路落定耗时的上下界（规格 §13.10 第 7 条，区间见 busySettleBand）——
      // 修复依据（独立复核）：原先只有单边上界 ⌈路数 / 线程数⌉ × 250 + 150 = 650ms。我方不等锁、立即回 busy（等待上限 0ms）
      // 10/10 通过；等待上限 300ms 三种几何通过、400ms 两种几何通过。现在：下界 250 − 25（每条 busy 都来自等满 250ms 的超时），
      // 上界分两档（首批 ≤ 250 + 余量，排队批 ≤ 500 + 150）。计时缺失（旧版 worker）或本侧没有 busy 路时记 SKIPPED，不记 PASS。
      const busyStat = (s) => {
        const busy = callsOf(s).filter(isBusy);
        const pool = libuvThreadPoolSize(s?.threadPoolSize);
        const bandOf = (index) =>
          busySettleBand({ index, threadPoolSize: s?.threadPoolSize, maxLagMs: maxLag(s) });
        const rows = busy.map((c) => ({
          call: `${c.callKind}#${c.index}`,
          settleMs: settleOf(c),
          ...bandOf(c.index),
        }));
        const timed = rows.filter((r) => r.settleMs !== null);
        const outOfBand = timed.filter((r) => r.settleMs < r.lower || r.settleMs > r.upper);
        return {
          busy: busy.length,
          timed: timed.length,
          untimed: busy.length - timed.length,
          pool,
          minMs: timed.length > 0 ? round1(Math.min(...timed.map((r) => r.settleMs))) : null,
          maxMs: timed.length > 0 ? round1(Math.max(...timed.map((r) => r.settleMs))) : null,
          lower: bandOf(0).lower,
          firstBatchUpper: bandOf(0).upper,
          queuedBatchUpper: bandOf(pool).upper,
          outOfBandTotal: outOfBand.length,
          outOfBand: outOfBand.slice(0, 3).map((r) => ({
            call: r.call,
            batch: r.batch,
            settleMs: r.settleMs,
            lower: r.lower,
            upper: r.upper,
          })),
        };
      };
      const busyBandId =
        "busy 路落定耗时在 [闸门等待 250ms − 25ms, 250ms × (批序号 + 1) + 余量] 内（首批 ≤ 250ms + 余量、排队批 ≤ 500ms + 150ms；不等锁立即回 busy 或等待更久都在这一条暴露）";
      for (const [side, s, label] of [
        ["official", off, "官方"],
        ["rebuilt", reb, "我方"],
      ]) {
        const st = busyStat(s);
        const untimed = st.busy - st.timed;
        if (st.busy === 0) {
          checks.push(
            checkSkipped(
              busyBandId,
              busyStat(off),
              busyStat(reb),
              `SKIPPED: ${label}无 busy 路，没有落定耗时可判`,
              side,
            ),
          );
        } else if (untimed > 0 && st.outOfBandTotal === 0) {
          checks.push(
            checkSkipped(
              busyBandId,
              busyStat(off),
              busyStat(reb),
              `SKIPPED: ${label}的 busy 路缺少落定耗时（旧版 worker 的 calls[].ms 是发起偏移，不是落定耗时）`,
              side,
            ),
          );
        } else {
          // 已观测到的越界优先于缺计时（规格 §13.11 第 3 条）：原先只要有一路缺计时就整行记 SKIPPED，
          // 报告里写着「0 < 225」却记 SKIPPED、场景 PARTIAL。现在已计时的部分有越界就按越界判定，缺计时的路数写明。
          checks.push({
            id: busyBandId,
            kind: "expect",
            status:
              st.outOfBandTotal === 0
                ? "PASS"
                : side === "official"
                  ? "OFFICIAL_BASELINE_VIOLATION"
                  : "FAIL",
            side,
            official: busyStat(off),
            rebuilt: busyStat(reb),
            expected: `${st.lower}<=busySettleMs<=upper(按批)`,
            ...(untimed > 0
              ? {
                  note: `已计时的 busy 路里有 ${st.outOfBandTotal} 条越界，按越界判定；另有 ${untimed} 条 busy 路缺少落定耗时，未计入`,
                }
              : {}),
          });
        }
      }
      // —— 相邻成功路落定间隔（规格 §13.10 第 6 条）——
      // 修复依据（独立复核）：只比聚合形状判不出「我方闸门容量更大」——容量 2 的闸门（等待仍 250ms）在三种几何下 10/10 通过。
      // 容量 1 的闸门下后一路要等前一路放锁才能开始抓图，相邻成功路的落定间隔就是后一路的纯抓图耗时；容量 ≥ 2 时同刻
      // 开始的两路会同刻落定。每轮只有 ≤ 1 路成功时检查不适用（记 INFO）：每路只能成功或 busy（另有检查约束），容量 ≥ 2
      // 的闸门在同刻入队的 6 路里必然让 ≥ 2 路同时持锁并完成，所以「恰 1 路成功」本身就排除了本轮出现并发抓图。
      const gapId = `同侧相邻成功路落定间隔 ≥ ${SERIAL_SETTLE_GAP_MIN_MS}ms（容量 1 的闸门下后一路须等前一路放锁才能开始抓图；同刻落定即并发抓图）`;
      for (const [side, s, label] of [
        ["official", off, "官方"],
        ["rebuilt", reb, "我方"],
      ]) {
        const perRun = (s.runs ?? []).map((r) => {
          const gaps = okSettleGapsMs(r.calls ?? []);
          const ok = (r.calls ?? []).filter(isOk).length;
          return {
            ok,
            timedOk: gaps.ends.length,
            gaps: gaps.gaps,
            untimedOk: ok - gaps.ends.length,
          };
        });
        // 已计时的相邻间隔里有没有越界、缺落定时刻的成功路有几条（规格 §13.11 第 3 条：已观测到的越界优先于缺计时）
        const timedGaps = perRun.flatMap((run) => run.gaps);
        const minTimedGapMs =
          timedGaps.length > 0 ? round1(Math.min(...timedGaps.map((g) => g.gapMs))) : null;
        const timedViolation = minTimedGapMs !== null && minTimedGapMs < SERIAL_SETTLE_GAP_MIN_MS;
        const untimedOk = perRun.reduce((n, run) => n + run.untimedOk, 0);
        if (perRun.every((run) => run.ok <= 1)) {
          const notApplicable = { okPerRun: perRun.map((run) => run.ok), minGapMs: null };
          checks.push({
            ...checkInfo(
              gapId,
              side === "official" ? notApplicable : null,
              side === "rebuilt" ? notApplicable : null,
              `${label}每轮只有 ≤ 1 路成功：只有一路拿到锁并完成，本轮没有并发抓图，检查不适用`,
            ),
            side,
          });
        } else if (!timedViolation && perRun.some((run) => run.ok >= 2 && run.timedOk < run.ok)) {
          const missingTiming = { okPerRun: perRun.map((run) => run.ok) };
          checks.push(
            checkSkipped(
              gapId,
              side === "official" ? missingTiming : null,
              side === "rebuilt" ? missingTiming : null,
              `SKIPPED: ${label}有成功路缺少落定时刻（旧版 worker），相邻落定间隔无从计算`,
              side,
            ),
          );
        } else {
          const gaps = timedGaps;
          const minGapMs = minTimedGapMs;
          checks.push({
            id: gapId,
            kind: "expect",
            status:
              minGapMs >= SERIAL_SETTLE_GAP_MIN_MS
                ? "PASS"
                : side === "official"
                  ? "OFFICIAL_BASELINE_VIOLATION"
                  : "FAIL",
            side,
            official: side === "official" ? { minGapMs, gaps: gaps.slice(0, 6) } : null,
            rebuilt: side === "rebuilt" ? { minGapMs, gaps: gaps.slice(0, 6) } : null,
            expected: `minGapMs>=${SERIAL_SETTLE_GAP_MIN_MS}`,
            ...(timedViolation && untimedOk > 0
              ? {
                  note: `已计时的相邻成功路间隔最小 ${minGapMs}ms，低于 ${SERIAL_SETTLE_GAP_MIN_MS}ms，按越界判定；另有 ${untimedOk} 条成功路缺少落定时刻，未计入`,
                }
              : {}),
          });
        }
      }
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
      // 计数与时序留痕（随时序变化，不比）：供真机阶段做成功 / busy 分布统计。
      const tally = (s) => {
        const calls = callsOf(s);
        const okCalls = calls.filter(isOk);
        const tag = (c) => `${c.callKind}#${c.index}`;
        return {
          ok: okCalls.length,
          busy: calls.filter(isBusy).length,
          okByIndex: okCalls.map(tag).sort(),
          okByKind: okCalls.map((c) => c.callKind).sort(),
          okSettleMs: okCalls.map((c) => [tag(c), settleOf(c)]),
          busySettleMs: calls.filter(isBusy).map((c) => [tag(c), settleOf(c)]),
          fastestOkMs: fastestOkMs(s),
          maxBusyMs: busyStat(s).maxMs,
          threadPoolSize: s?.threadPoolSize ?? null,
        };
      };
      checks.push(
        checkInfo(
          "成功 / busy 路数、成功路下标与类型、各路落定耗时（随时序变化，仅记录不比；供真机分布统计）",
          tally(off),
          tally(reb),
        ),
      );
      // 成功路的 [发起, 落定] 墙钟区间只留痕：区间含等锁与线程池排队，6 路同刻发起时后成功路的区间必然包住先成功路的
      // 落定时刻，重叠对数 > 0 是正常形态，不能拿它判串行；判定并发用的是上面的相邻落定间隔。相邻间隔原值一并落盘，
      // 供真机校准下界（规格 §13.10 第 6 条：24 份报告都没有落定时刻，下界 25ms 尚未经真机校准）。
      const intervalStats = (s) => {
        const timeline = callsOf(s)
          .filter(isOk)
          .map((c) => ({
            call: `${c.callKind}#${c.index}`,
            launchMs: c.launchMs ?? null,
            settledAtMs: c.settledAtMs ?? null,
            settleMs: settleOf(c),
          }));
        let overlapPairs = 0;
        for (let i = 0; i < timeline.length; i += 1) {
          for (let j = i + 1; j < timeline.length; j += 1) {
            const a = timeline[i];
            const b = timeline[j];
            if (
              [a.launchMs, a.settledAtMs, b.launchMs, b.settledAtMs].every(
                (v) => typeof v === "number",
              ) &&
              a.launchMs < b.settledAtMs &&
              b.launchMs < a.settledAtMs
            ) {
              overlapPairs += 1;
            }
          }
        }
        return {
          intervals: timeline,
          overlapPairs,
          okSettleGapsMs: (s.runs ?? []).flatMap((r) => okSettleGapsMs(r.calls ?? []).gaps),
        };
      };
      checks.push(
        checkInfo(
          "成功路的 [发起, 落定] 墙钟区间、两两重叠与相邻落定间隔（区间含等锁与线程池排队；判定用相邻落定间隔，这里只留痕供真机校准）",
          intervalStats(off),
          intervalStats(reb),
        ),
      );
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
      // 跨侧像素门禁的实测值，按弹窗汇总到场景行 crossMetrics（规格 §13.10 第 1 条：新指标写进 metrics 与 checks）
      const crossMetrics = {};
      for (const kind of POPUP_KINDS.map((p) => p.kind)) {
        const o = ko.get(kind);
        const r = kr.get(kind);
        if (!o || !r) {
          // 场景记录缺失不得记 PASS（规格 §13.11 第 1 条）：原先写一行 checkEqual(false, false)，两侧都没有记录时通过，
          // 三种弹窗的记录全部缺失，场景得 6 PASS / 0 SKIPPED。
          if (!o && !r) {
            checks.push(
              checkSkipped(
                `${kind}: 两侧都没有场景记录，未验证`,
                null,
                null,
                `SKIPPED: 两侧的 S2 结果里都没有 ${kind} 的记录，该种弹窗的结构、像素合成与跨侧门禁整体未执行`,
              ),
            );
          } else {
            // 只有一侧没有：是两侧结果的差异，判该侧（我方 FAIL / 官方基线违反）；跨侧断言没有执行，另记 SKIPPED
            checks.push(
              ...expectBoth(
                `${kind}: 两侧都有该种弹窗的场景记录`,
                (s) => kindsOf(s).has(kind),
                (v) => v === true,
                "两侧都有记录",
              )(off, reb),
            );
            checks.push(
              checkSkipped(
                `${kind}: 一侧没有场景记录，未验证`,
                Boolean(o),
                Boolean(r),
                `SKIPPED: ${o ? "我方" : "官方"}的 S2 结果里没有 ${kind} 的记录，该种弹窗的几何、结构、像素与跨侧断言整体未执行`,
                o ? "rebuilt" : "official",
              ),
            );
          }
          continue;
        }
        if (o.setupFailed || r.setupFailed) {
          checks.push(checkEqual(`${kind}: 弹窗夹具可打开`, o.setupFailed ?? "opened", r.setupFailed ?? "opened"));
          if (o.setupFailed && r.setupFailed) {
            // 两侧都打不开时结构检查两侧同值而 PASS，这种弹窗的其余断言整体没有执行：记显式 SKIPPED，场景记 PARTIAL
            //（规格 §13.10 第 4 条；原先是一条 INFO「未验证」，场景仍可记 PASS）
            checks.push(
              checkSkipped(
                `${kind}: 两侧都未能打开弹窗夹具，未验证`,
                o.setupFailed,
                r.setupFailed,
                `SKIPPED: 两侧都未能打开弹窗夹具（${o.setupFailed}），本种弹窗的结构与像素合成断言整体未执行`,
              ),
            );
          }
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
          checks.push(
            ...expectBoth(`${kind}: B.ok 且 captured >= 2 且 gaps = []`, (s) => s.B?.outcome, (v) => Boolean(v && v.ok === true && Array.isArray(v.captured) && v.captured.length >= 2 && Array.isArray(v.gaps) && v.gaps.length === 0), "ok:true, captured>=2, gaps=[]")(o, r),
          );
          checks.push(
            ...expectBoth(`${kind}: B 的 PNG IHDR = 根窗扩展框宽高 = B.width/height`, (s) => [s.B?.decoded?.width, s.B?.decoded?.height, s.B?.outcome?.width, s.B?.outcome?.height, s.metrics?.popupRectInCanvas], (v) => v[0] === v[2] && v[1] === v[3] && Array.isArray(v[4]), "IHDR==(width,height)")(o, r),
          );
          // 修复（W17 终验第 1 轮）：原门禁写死「弹窗区相对无弹窗基线差异占比 ≥ 0.2」，而官方对真实弹窗实测仅
          // 0.063–0.15（浅色菜单 / 对话框叠在浅色编辑区上，逐像素差 >16 的像素本就不多），官方自身即违反该阈值
          //（官方 vs 官方 3 条 OFFICIAL_BASELINE_VIOLATION + 3 条 FAIL 稳定复现）。阈值前提错误，不是对齐差异。
          // 收紧（W12 验收口径收紧，规格 §13.10 第 3 条）：独立复核指出上一版相对口径的容差 max(0.05, 官方 × 0.6) 在官方
          // 占比 0.063–0.093 时由 0.05 下限主导，我方弹窗内变化像素少一半或多六成都能通过。下限与带宽都改为以官方占比为
          // 基准：下限 max(0.02, 官方 × 0.3)，两侧之差 ≤ max(0.02, 官方 × 0.3)。「高于弹窗区外漂移 +0.03」不变；
          // 原绝对阈值降为 INFO 留痕。
          const insideOf = (s) =>
            typeof s.metrics?.insideDiffRatio === "number" ? s.metrics.insideDiffRatio : null;
          const insideO = insideOf(o);
          const insideR = insideOf(r);
          const lowerBound = insideLowerBound(insideO);
          const compositeVisible = (s) => [insideOf(s), s.metrics?.outsideDiffRatio];
          const compositeVisibleOk = (v) =>
            typeof v[0] === "number" &&
            v[0] >= lowerBound &&
            v[0] >= (typeof v[1] === "number" ? v[1] : 0) + 0.03;
          checks.push(
            ...expectBoth(
              `${kind}: 弹窗区相对无弹窗基线差异占比 ≥ max(0.02, 官方 × 0.3) 且高于弹窗区外漂移 +0.03（弹窗像素真实合成）`,
              compositeVisible,
              compositeVisibleOk,
              "inside>=max(0.02,0.3×官方), inside>=outside+0.03",
            )(o, r),
          );
          const band = insideBand(insideO, insideR);
          checks.push({
            ...checkBounded(
              `${kind}: 我方与官方的弹窗区基线差异占比之差 ≤ max(0.02, 官方 × 0.3)（合成程度对齐；我方允许区间见 lower / upper）`,
              insideO,
              insideR,
              band.tolerance,
              band.ok,
            ),
            lower: band.lower,
            upper: band.upper,
          });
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
          // 贴片对齐（本侧 B 对 P）与跨侧贴片门禁（官方 P 对我方 P）都以两侧 P 都抓成功为前提；否则显式 SKIPPED
          //（规格 §13.10 第 4 条：原先 P 不成功时整组贴片断言静默消失）。
          const pErrOf = (s) => s.P?.outcome?.error ?? s.P?.kind ?? null;
          const patchReady = o.P?.outcome?.ok === true && r.P?.outcome?.ok === true;
          if (patchReady) {
            checks.push(
              ...expectBoth(`${kind}: 合成弹窗区与单独抓取的弹窗逐像素对齐：最佳偏移 (0,0) 且一致率 ≥ 0.9`, (s) => s.metrics?.patchAlign, (v) => Boolean(v && v.best.dx === 0 && v.best.dy === 0 && v.ratio00Exact >= 0.9), "best=(0,0), ratio00>=0.9")(o, r),
            );
          } else {
            checks.push(
              checkSkipped(
                `${kind}: 贴片 P 未成功抓取（官方 ${pErrOf(o)} / 我方 ${pErrOf(r)}），本侧贴片对齐与跨侧贴片门禁未执行`,
                pErrOf(o),
                pErrOf(r),
                `SKIPPED: 贴片 P 须两侧都抓取成功才能做本侧贴片对齐与跨侧贴片逐像素比较；官方 ${pErrOf(o)} / 我方 ${pErrOf(r)}`,
              ),
            );
          }
          // 跨侧像素门禁（规格 §13.10 第 1–3 条）：直接比两侧在弹窗矩形内的像素。整幅差异占比 ≤ 0.10 对弹窗区没有
          // 分辨力（弹窗只占画幅 2.9%–5.3%，100% 不同时整幅占比也 ≤ 0.053），本侧占比带也拦不住「两侧都合成了、但像素不同」。
          // 修复依据（独立复核）：像素计数的通道容差原为 24，我方弹窗区按 90% 不透明度合成时墨迹像素每通道只差约 20，
          // 整块合成偏差被放过（42/42 硬检查通过）；度量又只比 RGB，我方弹窗区 alpha 置 0 同样通过。现在容差降到 2
          //（与贴片门禁同口径）并计入 alpha，另加矩形内平均绝对差上界，补像素计数对「很多像素各差一点」的不敏感。
          const cross = crossSidePopupMetrics(o, r);
          crossMetrics[kind] = cross;
          const b = cross.b;
          const rectGateId = `${kind}: 官方 vs 我方复合截图在弹窗矩形内逐像素一致：差异像素占比 ≤ 0.005（容差 2，含 alpha）`;
          const meanGateId = `${kind}: 官方 vs 我方复合截图在弹窗矩形内的平均绝对差 ≤ 0.2（R/G/B/A 四通道）`;
          const rectGates = [
            [rectGateId, CROSS_POPUP_DIFF_RATIO_LIMIT],
            [meanGateId, CROSS_POPUP_MEAN_ABS_LIMIT],
          ];
          if (b.state === "ok") {
            const fields = {
              rect: b.rect,
              visibleRect: b.visibleRect,
              area: b.area,
              diffPx: b.diffPx,
              alphaDiffPx: b.alphaDiffPx,
              ratio: b.ratio,
              tolerance: b.tolerance,
            };
            const meanFields = { rect: b.rect, meanAbsDiff: b.rectMeanAbsDiff };
            const whole = {
              diffPx: b.wholeDiffPx,
              area: b.canvas[0] * b.canvas[1],
              ratio: round3(b.wholeRatio),
            };
            checks.push({
              ...checkBounded(rectGateId, fields, fields, CROSS_POPUP_DIFF_RATIO_LIMIT, b.ok),
              whole,
            });
            checks.push(
              checkBounded(
                meanGateId,
                meanFields,
                meanFields,
                CROSS_POPUP_MEAN_ABS_LIMIT,
                b.meanOk,
              ),
            );
            // 整幅门禁只拦弹窗区外的大面积差异，不再充当弹窗区的像素把关（弹窗区的把关是弹窗矩形门禁与下面的贴片门禁）。
            checks.push(
              checkBounded(
                `${kind}: 官方 vs 我方复合截图整幅差异占比 ≤ 0.10（整幅门禁；对弹窗区无分辨力，弹窗区由弹窗矩形门禁把关）`,
                whole,
                whole,
                0.1,
                whole.ratio <= 0.1,
              ),
            );
            checks.push(
              checkInfo(`${kind}: 官方 vs 我方复合截图平均绝对差`, b.wholeMeanAbsDiff, null),
            );
          } else if (b.state === "undecodable" && b.side !== "rebuilt") {
            // 官方像素不可得：门禁无从执行，记 SKIPPED（我方像素不可得、画幅或弹窗矩形两侧不同则是对齐差异，记 FAIL）
            for (const [id] of rectGates) {
              checks.push(
                checkSkipped(
                  id,
                  { state: b.state, side: b.side },
                  { state: b.state, side: b.side },
                  "SKIPPED: 官方复合截图像素不可解码，跨侧弹窗矩形门禁（像素计数与平均绝对差）与整幅门禁未执行",
                ),
              );
            }
          } else {
            const why =
              b.state === "undecodable"
                ? "我方复合截图像素不可得"
                : b.state === "size_mismatch"
                  ? `两侧画幅尺寸不同（官方 ${b.official.join("×")} / 我方 ${b.rebuilt.join("×")}）`
                  : b.state === "rect_mismatch"
                    ? "两侧弹窗矩形不同"
                    : "弹窗矩形无效";
            const detail = {
              state: b.state,
              official: b.official ?? b.side ?? null,
              rebuilt: b.rebuilt ?? null,
            };
            for (const [id, limit] of rectGates) {
              checks.push({
                ...checkBounded(id, detail, detail, limit, false),
                note: `${why}，无法逐像素比较`,
              });
            }
          }
          if (patchReady) {
            // 跨侧贴片门禁：官方 P 对我方 P，±2px 搜索、容差 2（与本侧贴片对齐同口径）并计入 alpha，(0,0) 须是最佳偏移
            const p = cross.p;
            const patchGateId = `${kind}: 官方 vs 我方的弹窗贴片 P 逐像素一致：(0,0) 是最佳偏移且一致率 ≥ 0.98（±2px 搜索，容差 2，含 alpha）`;
            if (p.state === "ok") {
              const patchFields = {
                size: p.size,
                best: p.best,
                ratio00: p.ratio00,
                ratio00Exact: p.ratio00Exact,
              };
              checks.push(
                checkBounded(patchGateId, patchFields, patchFields, CROSS_PATCH_MIN_RATIO00, p.ok),
              );
            } else if (p.state === "undecodable" && p.side !== "rebuilt") {
              checks.push(
                checkSkipped(
                  patchGateId,
                  { state: p.state, side: p.side },
                  { state: p.state, side: p.side },
                  "SKIPPED: 官方弹窗贴片 P 的像素不可解码，跨侧贴片门禁未执行",
                ),
              );
            } else {
              const detail = {
                state: p.state,
                official: p.official ?? p.side ?? null,
                rebuilt: p.rebuilt ?? null,
              };
              const why =
                p.state === "size_mismatch"
                  ? `两侧贴片尺寸不同（官方 ${p.official.join("×")} / 我方 ${p.rebuilt.join("×")}）`
                  : p.state === "undecodable"
                    ? "我方弹窗贴片像素不可得"
                    : "贴片尺寸无效";
              checks.push({
                ...checkBounded(patchGateId, detail, detail, CROSS_PATCH_MIN_RATIO00, false),
                note: `${why}，无法逐像素比较`,
              });
            }
          }
        } else {
          // 不再静默跳过（规格 §13.10 第 4 条）：官方复合截图未成功时，上面分支里的全部像素断言都没有执行。原先只留一条
          // INFO、场景仍可记 PASS；现在写显式 SKIPPED 行，场景记 PARTIAL，summary.skippedChecks 计数。
          const errOf = (s) => s.B?.outcome?.error ?? s.B?.kind ?? null;
          checks.push(
            checkSkipped(
              `${kind}: 官方复合截图未成功（${errOf(o)}），像素合成断言未执行`,
              errOf(o),
              errOf(r),
              `SKIPPED: 官方复合截图未成功（${errOf(o)}），B.ok / IHDR / 弹窗区占比 / 贴片对齐 / 跨侧像素门禁整体未执行，仅做了结构逐值对齐`,
            ),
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
      // 挂在数组上的非下标属性：JSON 序列化 checks 数组时不会出现，由主流程抄到场景行的 crossMetrics
      checks.crossMetrics = crossMetrics;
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
        // 场景结论集中在 scenarioVerdict（规格 §13.10 第 4 条）：有 check 级 SKIPPED（前置不成立而未执行的检查项）时
        // 记 PARTIAL，不再因别的检查项通过而记 PASS。
        ({ status, reason } = scenarioVerdict(checks));
      }
      // 跨侧像素门禁的实测值挂在 checks 数组的非下标属性上，抄到场景行的 crossMetrics（JSON 序列化数组时不会带上它）
      const crossMetrics = Array.isArray(checks) ? (checks.crossMetrics ?? null) : null;
      rows.push({
        id: sc.id,
        title: sc.title,
        status,
        reason,
        skippedChecks: checks.filter(isSkippedCheck).length,
        ...(crossMetrics ? { crossMetrics } : {}),
        checks,
        official: stripPngB64(off),
        rebuilt: stripPngB64(reb),
      });
    }
  } finally {
    cleanup = await fx.down();
    for (const { host } of sides) await host.close().catch(() => {});
    await tool.close().catch(() => {});
  }
  // 汇总字段与恒等式见 summarizeScenarioRows：skippedChecks / partial 是验收器覆盖口径的输入。
  const summary = summarizeScenarioRows(rows, { mode });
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
      // 留痕类 INFO 行不上控制台；check 级 SKIPPED 逐条列出，读者不必翻 JSON 就能看到哪些断言没有发生
      if (c.kind === "info" && c.status !== "SKIPPED") continue;
      const tag =
        c.status === "OFFICIAL_BASELINE_VIOLATION"
          ? "OFFICIAL≠"
          : c.status === "FAIL"
            ? "FAIL"
            : c.status === "SKIPPED"
              ? "SKIPPED"
              : "PASS";
      const detail =
        c.status === "SKIPPED" && c.note
          ? `（${c.note}）`
          : c.status === "FAIL" || c.status === "OFFICIAL_BASELINE_VIOLATION"
            ? ` :: official=${brief(c.official ?? c.value)} rebuilt=${brief(c.rebuilt)}`
            : "";
      console.log(`  ${tag.padEnd(9)} ${c.id}${detail}`);
    }
    if (row.reason && row.status !== "PASS") console.log(`  reason: ${row.reason}`);
  }
  console.log(
    `\n汇总: ${summary.pass} PASS, ${summary.partial} PARTIAL, ${summary.fail} FAIL, ${summary.skipped} SKIPPED, ${summary.setupFailed} SETUP_FAILED; ` +
      `checks ${summary.checksPass}/${summary.checksTotal} PASS (${summary.checksFail} FAIL, ${summary.officialBaselineViolations} 官方基线违反, ${summary.info} INFO); ` +
      `check 级 SKIPPED ${summary.skippedChecks}${summary.skippedChecks > 0 ? `（${summary.skippedCheckIds.join(" | ")}）` : ""}; aligned=${summary.aligned}`,
  );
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
  // W12 验收口径收紧（规格 §13.10）回归：check 级 SKIPPED / 场景结论 / 汇总
  expect(
    "isSkippedCheck：status SKIPPED 与 note 前缀 SKIPPED 都算跳过，留痕 INFO 不算",
    isSkippedCheck({ status: "SKIPPED" }) &&
      isSkippedCheck({ status: "INFO", note: "SKIPPED: x" }) &&
      !isSkippedCheck({ status: "INFO", note: "仅记录" }) &&
      !isSkippedCheck(null),
  );
  expect(
    "scenarioVerdict：有 SKIPPED 记 PARTIAL，硬检查失败优先，全部通过才 PASS",
    scenarioVerdict([{ status: "PASS" }, { status: "SKIPPED" }]).status === "PARTIAL" &&
      scenarioVerdict([{ status: "PASS" }, { status: "FAIL" }, { status: "SKIPPED" }]).status ===
        "FAIL" &&
      scenarioVerdict([{ status: "PASS" }, { status: "INFO" }]).status === "PASS" &&
      scenarioVerdict([{ status: "SKIPPED" }]).status === "SKIPPED",
  );
  const sumRows = summarizeScenarioRows([
    { id: "a", status: "PASS", checks: [{ status: "PASS" }] },
    { id: "b", status: "PARTIAL", checks: [{ status: "PASS" }, { status: "SKIPPED", id: "s1" }] },
    { id: "c", status: "SKIPPED", checks: [] },
    { id: "d", status: "SETUP_FAILED", checks: [] },
  ]);
  expect(
    "summarizeScenarioRows：skippedChecks 计明细、恒等式成立、aligned 不受 PARTIAL 影响",
    sumRows.skippedChecks === 1 &&
      sumRows.skippedCheckIds[0] === "b: s1" &&
      sumRows.pass + sumRows.partial + sumRows.fail + sumRows.skipped + sumRows.setupFailed ===
        sumRows.scenarios &&
      sumRows.aligned === true,
  );
  // 弹窗区占比带：24 份报告实测值全部在带内；我方占比掉到旧口径也能通过的 0.03 必须判出
  expect(
    "insideBand：实测值在带内，0.065 / 0.03 越界",
    insideBand(0.065, 0.065).ok &&
      insideBand(0.093, 0.092).ok &&
      insideBand(0.15, 0.15).ok &&
      insideBand(0.065, 0.065).lower === 0.045 &&
      !insideBand(0.065, 0.03).ok &&
      insideLowerBound(0.065) === 0.02,
  );
  expect(
    "busySettleBand：首批 [225, 250+余量]、排队批 [225, 650]；首批余量随实测心跳延迟上浮；UV_THREADPOOL_SIZE=8 时 6 路全是首批",
    busySettleBand({ index: 0, maxLagMs: 20 }).lower === 225 &&
      busySettleBand({ index: 0, maxLagMs: 20 }).upper === 300 &&
      busySettleBand({ index: 3, maxLagMs: 20 }).upper === 300 &&
      busySettleBand({ index: 4, maxLagMs: 20 }).upper === 650 &&
      busySettleBand({ index: 0, maxLagMs: 120 }).upper === 395 &&
      busySettleBand({ index: 0, maxLagMs: null }).upper === 300 &&
      busySettleBand({ index: 5, threadPoolSize: "8" }).batch === 0 &&
      busySettleBand({ index: 5, threadPoolSize: "8" }).upper === 300 &&
      busySettleBand({ index: 2, threadPoolSize: "3" }).batch === 0 &&
      busySettleBand({ index: 5, threadPoolSize: "3" }).batch === 1 &&
      busySettleBand({ index: 5, threadPoolSize: "abc" }).upper === 250 * 6 + 150,
  );
  expect(
    "okSettleGapsMs：按落定时刻排序逐对相减，busy 路不参与；成功路不足 2 条为空",
    JSON.stringify(
      okSettleGapsMs([
        {
          kind: "promise_resolved",
          outcome: { ok: true },
          callKind: "window",
          index: 4,
          settledAtMs: 690.2,
        },
        {
          kind: "promise_resolved",
          outcome: { ok: false, error: "busy" },
          callKind: "monitor",
          index: 1,
          settledAtMs: 250.3,
        },
        {
          kind: "promise_resolved",
          outcome: { ok: true },
          callKind: "monitor",
          index: 0,
          settledAtMs: 540.1,
        },
      ]).gaps,
    ) === JSON.stringify([{ from: "monitor#0", to: "window#4", gapMs: 150.1 }]) &&
      okSettleGapsMs([
        {
          kind: "promise_resolved",
          outcome: { ok: true },
          callKind: "monitor",
          index: 0,
          settledAtMs: 540,
        },
      ]).gaps.length === 0,
  );
  // 跨侧像素门禁（已解码像素层）：64×48 画布上 16×12 的贴片（占画幅 6.25%）——整块不同时整幅占比 0.0625 < 0.10，
  // 整幅门禁拦不住，矩形内门禁与贴片门禁必须判失败；两侧相同时三条都是 0 差异。
  const img = (iw, ih, v) => ({ width: iw, height: ih, rgba: new Uint8Array(iw * ih * 4).fill(v) });
  const tex = (iw, ih, bias) => {
    const out = new Uint8Array(iw * ih * 4);
    for (let i = 0; i < iw * ih; i += 1)
      out.set(
        [(i * 37 + bias) & 255, (255 - i * 13 + bias) & 255, (i * 3 + bias) & 255, 255],
        i * 4,
      );
    return out;
  };
  const blit = (dst, src, x, y) => {
    for (let yy = 0; yy < src.height; yy += 1)
      dst.rgba.set(
        src.rgba.subarray(yy * src.width * 4, (yy + 1) * src.width * 4),
        ((y + yy) * dst.width + x) * 4,
      );
  };
  // 带纹理的贴片：各偏移一致率不同，(0,0) 严格最佳
  const popTex = { width: 16, height: 12, rgba: tex(16, 12, 40) };
  const popB = { width: 16, height: 12, rgba: tex(16, 12, 90) };
  const compA = img(64, 48, 200);
  blit(compA, popTex, 10, 8);
  const compB = img(64, 48, 200);
  blit(compB, popB, 10, 8);
  const rect16 = [10, 8, 16, 12];
  const crossSame = crossSideImages({
    bo: compA,
    br: { ...compA, rgba: new Uint8Array(compA.rgba) },
    po: popTex,
    pr: popTex,
    rectO: rect16,
    rectR: rect16,
  });
  expect(
    "crossSideImages：两侧相同 → 矩形内差异 0、贴片对齐 (0,0)",
    crossSame.b.state === "ok" &&
      crossSame.b.diffPx === 0 &&
      crossSame.b.ok &&
      crossSame.p.state === "ok" &&
      crossSame.p.ok &&
      crossSame.p.ratio00 === 1,
  );
  const crossDiff = crossSideImages({
    bo: compA,
    br: compB,
    po: popTex,
    pr: popB,
    rectO: rect16,
    rectR: rect16,
  });
  expect(
    "crossSideImages：弹窗整块不同 → 整幅占比 0.0625 < 0.10 而矩形内占比 = 1，两条门禁判失败",
    crossDiff.b.state === "ok" &&
      crossDiff.b.ratio === 1 &&
      !crossDiff.b.ok &&
      crossDiff.b.wholeRatio === 0.0625 &&
      !crossDiff.p.ok &&
      crossDiff.p.ratio00 === 0,
  );
  // 纯色贴片：所有偏移并列最佳，(0,0) 并列即通过（patchAlign 的 best 取先遍历到的偏移，不能按字面比较）
  const flat = img(16, 12, 60);
  const crossFlat = crossSideImages({
    bo: compA,
    br: compA,
    po: flat,
    pr: flat,
    rectO: rect16,
    rectR: rect16,
  });
  expect("crossSideImages：纯色贴片并列最佳不误判", crossFlat.p.ok && crossFlat.p.best.dx !== 0);
  // W12 复核修复回归：alpha 与小幅合成偏差。
  // 1) 我方弹窗区 alpha 置 0（RGB 不变）：四通道门禁必须判失败，差异全部来自 alpha；只比 RGB 的整幅计数看不见
  const rectPx = (image, i) => ((8 + Math.floor(i / 16)) * 64 + 10 + (i % 16)) * 4;
  const compAlpha = { ...compA, rgba: new Uint8Array(compA.rgba) };
  for (let i = 0; i < 16 * 12; i += 1) compAlpha.rgba[rectPx(compAlpha, i) + 3] = 0;
  const crossAlpha = crossSideImages({
    bo: compA,
    br: compAlpha,
    po: popTex,
    pr: popTex,
    rectO: rect16,
    rectR: rect16,
  });
  expect(
    "crossSideImages：弹窗区 alpha 置 0（RGB 不变）→ 矩形门禁判失败，差异全部来自 alpha",
    crossAlpha.b.diffPx === 192 &&
      crossAlpha.b.alphaDiffPx === 192 &&
      !crossAlpha.b.ok &&
      crossAlpha.b.meanOk === false,
  );
  const popAlpha = { ...popTex, rgba: new Uint8Array(popTex.rgba) };
  for (let i = 0; i < 16 * 12; i += 1) popAlpha.rgba[i * 4 + 3] = 0;
  const crossPatchAlpha = crossSideImages({
    bo: compA,
    br: compA,
    po: popTex,
    pr: popAlpha,
    rectO: rect16,
    rectR: rect16,
  });
  expect(
    "crossSideImages：贴片 P 的 alpha 置 0（RGB 不变）→ 贴片门禁判失败",
    crossPatchAlpha.p.state === "ok" && !crossPatchAlpha.p.ok && crossPatchAlpha.p.alpha === true,
  );
  // 2) 我方弹窗区按 90% 不透明度合成（0.9 × 贴片 + 0.1 × 底色）：每通道差 ≤ 20，容差 24 下像素计数为 0；
  //    容差 2 的矩形门禁与矩形内平均绝对差门禁都要判失败，整幅门禁（容差 24）仍然看不见
  const compBlend = img(64, 48, 200);
  for (let i = 0; i < 16 * 12; i += 1) {
    const o = rectPx(compBlend, i);
    for (let c = 0; c < 3; c += 1)
      compBlend.rgba[o + c] = Math.round(0.9 * popTex.rgba[i * 4 + c] + 0.1 * 200);
  }
  const crossBlend = crossSideImages({
    bo: compA,
    br: compBlend,
    po: popTex,
    pr: popTex,
    rectO: rect16,
    rectR: rect16,
  });
  expect(
    "crossSideImages：弹窗区 90% 不透明度合成 → 整幅门禁看不见，矩形门禁（容差 2）与平均绝对差门禁判失败",
    crossBlend.b.wholeDiffPx === 0 &&
      crossBlend.b.diffPx === 192 &&
      !crossBlend.b.ok &&
      !crossBlend.b.meanOk &&
      crossBlend.b.rectMeanAbsDiff > 0.2,
  );
  // 3) 矩形内每通道 +1：低于容差 2，像素计数为 0，平均绝对差门禁补上
  const compPlus1 = { ...compA, rgba: new Uint8Array(compA.rgba) };
  for (let i = 0; i < 16 * 12; i += 1) {
    const o = rectPx(compPlus1, i);
    for (let c = 0; c < 3; c += 1) if (compPlus1.rgba[o + c] < 255) compPlus1.rgba[o + c] += 1;
  }
  const crossPlus1 = crossSideImages({
    bo: compA,
    br: compPlus1,
    po: popTex,
    pr: popTex,
    rectO: rect16,
    rectR: rect16,
  });
  expect(
    "crossSideImages：矩形内每通道 +1 低于容差 → 像素计数为 0，平均绝对差门禁判失败",
    crossPlus1.b.diffPx === 0 && crossPlus1.b.ok && !crossPlus1.b.meanOk,
  );
  // 4) 接管复审修正回归（规格 §13.11）。
  //    a. 弹窗越过画布左边缘：[-6, 2, 16, 12] 在 64×48 画布上的可见部分是 [0, 2, 10, 12] = 120 px（原实现记 160）；
  //       本侧贴片对齐从贴片第 6 列起取样；弹窗外的 (14, 2) 改 1 px 不进门禁，弹窗内可见的 (4, 9) 改 1 px 判失败
  const edgeRect = [-6, 2, 16, 12];
  const popTail = { width: 10, height: 12, rgba: new Uint8Array(10 * 12 * 4) };
  const popHead = { width: 10, height: 12, rgba: new Uint8Array(10 * 12 * 4) };
  for (let yy = 0; yy < 12; yy += 1) {
    popTail.rgba.set(popTex.rgba.subarray((yy * 16 + 6) * 4, (yy * 16 + 16) * 4), yy * 10 * 4);
    popHead.rgba.set(popTex.rgba.subarray(yy * 16 * 4, (yy * 16 + 10) * 4), yy * 10 * 4);
  }
  const compEdge = img(64, 48, 200);
  blit(compEdge, popTail, 0, 2);
  const edgeRectObj = { x: edgeRect[0], y: edgeRect[1], w: edgeRect[2], h: edgeRect[3] };
  const edgeAlign = patchAlign(compEdge, popTex, edgeRectObj);
  expect(
    "patchAlign：弹窗左越界时贴片从第 6 列起取样，最佳偏移 (0,0)、一致率 1",
    edgeAlign.best.dx === 0 && edgeAlign.best.dy === 0 && edgeAlign.ratio00 === 1,
  );
  const compEdgeWrong = img(64, 48, 200);
  blit(compEdgeWrong, popHead, 0, 2);
  expect(
    "patchAlign：可见部分贴的是贴片列 0–9（没有按裁剪偏移取样）→ 不再对齐",
    patchAlign(compEdgeWrong, popTex, edgeRectObj).ratio00 < 1,
  );
  const xorPx = (image, x, y) => {
    const o = (y * image.width + x) * 4;
    for (let c = 0; c < 3; c += 1) image.rgba[o + c] ^= 0x80;
  };
  const edgeOf = (mutate = () => {}) => {
    const br = { ...compEdge, rgba: new Uint8Array(compEdge.rgba) };
    mutate(br);
    return crossSideImages({
      bo: compEdge,
      br,
      po: popTex,
      pr: popTex,
      rectO: edgeRect,
      rectR: edgeRect,
    }).b;
  };
  const edgeSame = edgeOf();
  expect(
    "crossSideImages：弹窗左越界 → 按可见部分 [0, 2, 10, 12] = 120 px 比较",
    same(edgeSame.visibleRect, [0, 2, 10, 12]) &&
      edgeSame.area === 120 &&
      rectArea(edgeRect, 64, 48) === 120 &&
      edgeSame.diffPx === 0 &&
      edgeSame.ok &&
      rectArea([50, 40, 16, 12], 64, 48) === 112,
  );
  const edgeOutside = edgeOf((image) => xorPx(image, 14, 2));
  expect(
    "crossSideImages：弹窗左越界时弹窗外的 (14, 2) 改 1 px 不进矩形门禁（原实现把画布列 10–15 也算进弹窗）",
    edgeOutside.diffPx === 0 && edgeOutside.ok && edgeOutside.meanOk,
  );
  const edgeInside = edgeOf((image) => xorPx(image, 4, 9));
  expect(
    "crossSideImages：弹窗左越界时弹窗内可见的 (4, 9) 改 1 px → 1 / 120 判失败",
    edgeInside.diffPx === 1 && !edgeInside.ok,
  );
  //    b. 一致率先舍入再比较：3000 px 里 61 px 只差 alpha → 2939 / 3000 = 0.97967，落盘 0.980，不得按 ≥ 0.98 放行；
  //       (0,0) 与另一偏移只差 1 px 时不是并列
  const flatPatch = img(60, 50, 60);
  const flat61 = { ...flatPatch, rgba: new Uint8Array(flatPatch.rgba) };
  for (let i = 0; i < 61; i += 1) {
    const [x, y] = i < 53 ? [5 + i, 5] : [5 + (i - 53), 6];
    flat61.rgba[(y * 60 + x) * 4 + 3] = 0;
  }
  const fullRect = [0, 0, 60, 50];
  const crossRound = crossSideImages({
    bo: null,
    br: null,
    po: flatPatch,
    pr: flat61,
    rectO: fullRect,
    rectR: fullRect,
  });
  expect(
    "crossSideImages：贴片 2939 / 3000 = 0.97967 舍入成 0.980 → 不按 ≥ 0.98 放行",
    crossRound.p.ratio00 === 0.98 &&
      crossRound.p.best.dx === 0 &&
      crossRound.p.best.dy === 0 &&
      !crossRound.p.ok,
  );
  const flatBig = img(100, 100, 60);
  const flatOne = { ...flatBig, rgba: new Uint8Array(flatBig.rgba) };
  flatOne.rgba[3] = 0;
  const fullBig = [0, 0, 100, 100];
  const crossOne = crossSideImages({
    bo: null,
    br: null,
    po: flatBig,
    pr: flatOne,
    rectO: fullBig,
    rectR: fullBig,
  });
  expect(
    "crossSideImages：(0,0) 与偏移 (-2,-2) 只差 1 px → 不是并列，贴片门禁判失败",
    crossOne.p.ratio00Exact === 0.9999 && crossOne.p.bestRatioExact === 1 && !crossOne.p.ok,
  );
  //    c. S2 场景记录缺失不得记 PASS：两侧三种弹窗的记录全部缺失 → 3 行 SKIPPED、场景 PARTIAL（原为 6 PASS / 0 SKIPPED）
  const builtSelf = buildScenarios({ fx: {}, tool: null, opTimeoutMs: 0, dump: false });
  const s2Self = builtSelf.find((s) => s.id === "S2-composite-popup");
  const sideNoKinds = {
    root: {
      windowId: 7,
      pid: 1,
      expectedCanonicalBundleId: "C:\\\\x\\\\y.exe",
      expectedBounds: [0, 0, 64, 48],
    },
    A: { kind: "promise_resolved", outcome: { ok: true, width: 64, height: 48, format: "png" } },
    C0: {
      kind: "promise_resolved",
      outcome: {
        ok: true,
        width: 64,
        height: 48,
        format: "png",
        captured: [{ window_id: 7, pid: 1 }],
        gaps: [],
      },
    },
    kinds: [],
  };
  const noKindChecks = s2Self.compare(structuredClone(sideNoKinds), structuredClone(sideNoKinds));
  expect(
    "S2 场景记录缺失：两侧都没有记录 → 3 行 SKIPPED、场景 PARTIAL、只剩 3 行硬检查",
    noKindChecks.filter(isSkippedCheck).length === 3 &&
      noKindChecks.filter((c) => ["PASS", "FAIL", "OFFICIAL_BASELINE_VIOLATION"].includes(c.status))
        .length === 3 &&
      scenarioVerdict(noKindChecks).status === "PARTIAL",
  );
  //    d. S1 已观测到的越界优先于缺计时：busy 一条 0ms 落定、另一条缺计时 → 判 FAIL；
  //       已计时两路的落定间隔 10ms、另一路成功缺落定时刻 → 判 FAIL（原先两处都记 SKIPPED）
  const s1Self = builtSelf.find((s) => s.id === "S1-concurrent-capture");
  const callSelf = (index, callKind, ok, settledAtMs) => ({
    index,
    callKind,
    launchMs: 0,
    syncMs: 0.2,
    settledAtMs,
    settleMs: settledAtMs,
    kind: "promise_resolved",
    outcome: ok
      ? {
          ok: true,
          width: callKind === "monitor" ? 5120 : 3032,
          height: callKind === "monitor" ? 2880 : 1917,
        }
      : { ok: false, error: "busy" },
  });
  const hb = { samples: 60, maxLagMs: 20, p95LagMs: 18, p50LagMs: 12 };
  const sideSelf = (calls) => ({
    idleHeartbeat: hb,
    runs: [{ heartbeat: hb, totalMs: 600, calls }],
    threadPoolSize: null,
  });
  const goodCalls = () => [
    callSelf(0, "monitor", true, 400),
    callSelf(1, "monitor", false, 250),
    callSelf(2, "monitor", false, 250.2),
    callSelf(3, "window", false, 250.4),
    callSelf(4, "window", true, 550),
    callSelf(5, "window", false, 500.6),
  ];
  const rowSelf = (checks, prefix, side) =>
    checks.filter((c) => c.id.startsWith(prefix) && c.side === side);
  const hardRowSelf = (checks, prefix, side, status) =>
    rowSelf(checks, prefix, side).length === 1 &&
    rowSelf(checks, prefix, side)[0].status === status;
  const goodSelf = sideSelf(goodCalls());
  expect(
    "S1（自检基准数据）：官方与我方的 busy 上下界、落定间隔都通过",
    hardRowSelf(
      s1Self.compare(goodSelf, sideSelf(goodCalls())),
      "busy 路落定耗时在 [",
      "rebuilt",
      "PASS",
    ) &&
      hardRowSelf(
        s1Self.compare(goodSelf, sideSelf(goodCalls())),
        "同侧相邻成功路落定间隔 ≥",
        "rebuilt",
        "PASS",
      ),
  );
  const badBusy = goodCalls();
  badBusy[1].settleMs = 0;
  delete badBusy[2].settleMs;
  const busyRow = rowSelf(
    s1Self.compare(goodSelf, sideSelf(badBusy)),
    "busy 路落定耗时在 [",
    "rebuilt",
  );
  expect(
    "S1 busy 越界优先于缺计时：一条 0ms 落定、另一条缺计时 → FAIL 并写明缺计时的路数",
    busyRow.length === 1 &&
      busyRow[0].status === "FAIL" &&
      busyRow[0].rebuilt.outOfBandTotal === 1 &&
      busyRow[0].rebuilt.untimed === 1 &&
      /另有 1 条 busy 路缺少落定耗时/u.test(busyRow[0].note ?? ""),
  );
  const badGap = [
    callSelf(0, "monitor", true, 300),
    callSelf(1, "monitor", false, 250),
    callSelf(2, "monitor", false, 250.2),
    callSelf(3, "window", false, 250.4),
    callSelf(4, "window", true, 310),
    callSelf(5, "window", true, 490),
  ];
  delete badGap[5].settledAtMs;
  const gapRow = rowSelf(
    s1Self.compare(goodSelf, sideSelf(badGap)),
    "同侧相邻成功路落定间隔 ≥",
    "rebuilt",
  );
  expect(
    "S1 相邻成功路落定间隔越界优先于缺计时：已计时两路只差 10ms、另一路缺落定时刻 → FAIL",
    gapRow.length === 1 && gapRow[0].status === "FAIL" && gapRow[0].rebuilt.minGapMs === 10,
  );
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
