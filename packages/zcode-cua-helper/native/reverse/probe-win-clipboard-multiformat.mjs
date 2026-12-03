#!/usr/bin/env node
/**
 * W13 专项真机双端对照探针：多格式剪贴板安全体系与常驻 ProvidedPaste 引擎（6 导出函数）。
 *
 * 在同一台 Win11 交互桌面（Session 1）下，以两个隔离 ELECTRON_RUN_AS_NODE=1 宿主进程分别加载
 * 官方 ZCode 4.0.0 ax_native.node 与我方 ax_native_win.node（避免进程内冲突，见台账 98），
 * 并在独立 PowerShell STA 外部子进程中持真实隐藏 HWND 操作 Windows 剪贴板，逐字节/逐值校验：
 *   - S1-multiformat-lossless-restore：CF_UNICODETEXT + CF_HTML + CF_ENHMETAFILE + 自定义注册格式二进制
 *     完整 begin -> markDispatched -> 外部子进程真读 -> awaitRead -> finish 后 4 种格式逐字节无损恢复；
 *   - S2-external-overwrite-conflict：awaitRead 期间外部子进程写入 "EXTERNAL_OVERRIDE"，验证两端均返回
 *     error:"pasteboard_changed_during_paste" 且 finish 绝不覆写 "EXTERNAL_OVERRIDE"；
 *   - S3-undispatched-and-pid-guard：未调 markDispatched 前外部子进程读取被拒绝且 readsBeforeDispatch >= 1，
 *     另覆盖 expectedReaderPid 失配（refusedReads）与 OpenClipboard(NULL) 未验证读取（unverifiedReads）；
 *     3d「异 pid 读者被拒 + 随后合法读成功」以探针自己的第二个外部助手进程做确定性异 pid 读取，使
 *     refusedReads >= 1 在 awaitRead 返回包里可观测并严格断言（3b 钉扎到不存在 pid 时永远没有合法读取，
 *     官方仅在至少一次合法读取后才把拒读计数拷入返回包，故 3b 返回包的 refusedReads 恒为 0）；
 *   - S4-formats-cfhtml-and-errors："text" / "md" / "html" / "bad" 逐字节比对（含 CF_HTML 头字段、精确字节偏移、
 *     不含 <html><body> 包装）、非法参数 TypeError、未知 token（unknown_paste_token）与无读取超时（pasteboard_read_timed_out）；
 *   - S5-async-clipboard-concurrency：基础往返（空串/ASCII/Unicode/超限 too_large/非法参数）+ 10 路并发
 *     writeClipboardTextAsync / readClipboardTextAsync（5 态错误码集合 + 5ms 心跳 + 外部持锁 unavailable）。
 *
 * 全程启动前备份用户原剪贴板、结束在 finally 恢复，不留脏数据。
 *
 * 用法：
 *   node probe-win-clipboard-multiformat.mjs \
 *     --orig <官方 ax_native.node> \
 *     --rebuilt <我方 ax_native_win.node> \
 *     --electron <ZCode.exe> \
 *     --out <report.json> \
 *     [--only <regex>] [--op-timeout-ms 25000]
 *   node probe-win-clipboard-multiformat.mjs --selftest
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import {
  ElectronAddonHost,
  invokeAddonMethod,
  runProbeWorker,
  sha256Hex,
} from "./probe-win-capture-composite.mjs";
import { deser } from "./parity/parity-typed.mjs";

const SELF_PATH = fileURLToPath(import.meta.url);
const PROBE = "probe-win-clipboard-multiformat";
// v2：拒读计数口径收口（常规场景类型保真 + 专用确定性场景严格断言），见 shapePasteResult 注释。
const PROBE_VERSION = 2;

const CLIPBOARD_FIVE_ERRORS = new Set(["busy", "unavailable", "too_large", "invalid_data", "write_failed"]);
const CUSTOM_FORMAT_NAME = "DroraW13ProbeCustomBinary";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const round1 = (n) => (typeof n === "number" && Number.isFinite(n) ? Math.round(n * 10) / 10 : n);

function stableJson(v) {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(stableJson).join(",")}]`;
  const ks = Object.keys(v).sort();
  return `{${ks.map((k) => `${JSON.stringify(k)}:${stableJson(v[k])}`).join(",")}}`;
}

function same(a, b) {
  return stableJson(a) === stableJson(b);
}

// =============================================================================
// CF_HTML 规范解析与字节偏移核验（蓝图 §W13：不含 <html><body> 包装）
// =============================================================================

/**
 * 解析 Windows CF_HTML 原始字节（按 UTF-8 解码并剥离末尾 NUL），校验：
 *   - 头部含 Version:0.9、StartHTML/EndHTML/StartFragment/EndFragment 四个 10 位十进制偏移
 *   - 偏移与实际字节边界、<!--StartFragment--> / <!--EndFragment--> 完全吻合
 *   - 不含 <html> / <body> 包装标签（官方 4.0.0 两段式模板约定）
 */
export function parseCfHtmlBytes(bytesInput) {
  const raw = bytesInput instanceof Uint8Array ? bytesInput : new Uint8Array(bytesInput ?? []);
  // 截断首个 NUL 字节作为字符串主体（Windows GlobalAlloc 可能按对齐略多分配尾部字节）
  let nulAt = raw.indexOf(0);
  const contentLen = nulAt >= 0 ? nulAt : raw.length;
  const contentBytes = raw.subarray(0, contentLen);
  const text = Buffer.from(contentBytes).toString("utf8");
  const lines = text.split("\r\n");
  const headers = {};
  for (const line of lines) {
    if (line === "") break;
    const idx = line.indexOf(":");
    if (idx <= 0) break;
    const key = line.slice(0, idx);
    if (!/^[A-Za-z]+$/.test(key)) break;
    headers[key] = line.slice(idx + 1);
  }
  const required = ["Version", "StartHTML", "EndHTML", "StartFragment", "EndFragment"];
  const missingHeaders = required.filter((k) => !(k in headers));
  const parse10 = (s) => (typeof s === "string" && /^\d{10}$/.test(s) ? Number.parseInt(s, 10) : null);
  const startHtml = parse10(headers.StartHTML);
  const endHtml = parse10(headers.EndHTML);
  const startFrag = parse10(headers.StartFragment);
  const endFrag = parse10(headers.EndFragment);
  const htmlSlice =
    startHtml !== null && endHtml !== null && startHtml >= 0 && endHtml <= contentLen && startHtml <= endHtml
      ? Buffer.from(contentBytes.subarray(startHtml, endHtml)).toString("utf8")
      : null;
  const fragSlice =
    startFrag !== null && endFrag !== null && startFrag >= 0 && endFrag <= contentLen && startFrag <= endFrag
      ? Buffer.from(contentBytes.subarray(startFrag, endFrag)).toString("utf8")
      : null;
  const hasStartMarker = htmlSlice !== null && htmlSlice.includes("<!--StartFragment-->");
  const hasEndMarker = htmlSlice !== null && htmlSlice.includes("<!--EndFragment-->");
  const hasHtmlWrapper = /<\s*\/?\s*(html|body)\b/i.test(text);
  const offsetsExact =
    headers.Version === "0.9" &&
    startHtml !== null &&
    endHtml !== null &&
    startFrag !== null &&
    endFrag !== null &&
    endHtml === contentLen &&
    startHtml <= startFrag &&
    startFrag <= endFrag &&
    endFrag <= endHtml &&
    hasStartMarker &&
    hasEndMarker &&
    htmlSlice === `<!--StartFragment-->${fragSlice}<!--EndFragment-->`;
  return {
    rawBytes: raw.length,
    contentBytes: contentLen,
    hasTrailingNul: nulAt >= 0,
    sha256Content: sha256Hex(contentBytes),
    version: headers.Version ?? null,
    missingHeaders,
    startHtml,
    endHtml,
    startFrag,
    endFrag,
    htmlSlice,
    fragSlice,
    hasStartMarker,
    hasEndMarker,
    hasHtmlWrapper,
    offsetsExact,
    textPreview: text.slice(0, 400),
  };
}

/** 从 UTF-16LE 原始字节截断到首个 U+0000 还原 JS 字符串。 */
export function decodeUtf16Z(bytesInput) {
  const raw = bytesInput instanceof Uint8Array ? bytesInput : new Uint8Array(bytesInput ?? []);
  const pairLen = raw.length - (raw.length % 2);
  let end = pairLen;
  for (let i = 0; i < pairLen; i += 2) {
    if (raw[i] === 0 && raw[i + 1] === 0) {
      end = i;
      break;
    }
  }
  return {
    text: Buffer.from(raw.subarray(0, end)).toString("utf16le"),
    rawBytes: raw.length,
    contentBytes: end,
    hasNul: end < pairLen,
    sha256Content: sha256Hex(raw.subarray(0, end)),
  };
}

function b64ToU8(b64) {
  if (typeof b64 !== "string" || b64.length === 0) return new Uint8Array(0);
  return new Uint8Array(Buffer.from(b64, "base64"));
}

// =============================================================================
// 外部剪贴板助手（独立 PowerShell STA 进程，持真实隐藏 HWND）
// =============================================================================
// 设计依据：官方 ProvidedPaste 的 WM_RENDERFORMAT 会检查 GetOpenClipboardWindow() != NULL
// 并用 GetWindowThreadProcessId 反查读进程 PID；若外部读端调用 OpenClipboard(NULL)，官方会
// 视为未验证读取（unverifiedReads++）并拒绝渲染。因此外部助手在 STA 线程上创建 NativeWindow
// 持有合法 HWND，默认传该 HWND 模拟真实第三方应用，也可按参数传 IntPtr.Zero 主动验证 unverifiedReads。

const WIN_CLIPBOARD_HELPER_PS = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms

$csharp = @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

public class W13ClipWindow : NativeWindow {
  public W13ClipWindow() {
    CreateParams cp = new CreateParams();
    cp.Caption = "W13ClipHelperWin";
    CreateHandle(cp);
  }
}

public static class W13Clip {
  [StructLayout(LayoutKind.Sequential)]
  public struct RECT { public int Left, Top, Right, Bottom; }

  [DllImport("user32.dll", SetLastError = true)] public static extern bool OpenClipboard(IntPtr hWndNewOwner);
  [DllImport("user32.dll", SetLastError = true)] public static extern bool CloseClipboard();
  [DllImport("user32.dll", SetLastError = true)] public static extern bool EmptyClipboard();
  [DllImport("user32.dll", SetLastError = true)] public static extern uint EnumClipboardFormats(uint format);
  [DllImport("user32.dll", SetLastError = true)] public static extern bool IsClipboardFormatAvailable(uint format);
  [DllImport("user32.dll", SetLastError = true)] public static extern IntPtr GetClipboardData(uint uFormat);
  [DllImport("user32.dll", SetLastError = true)] public static extern IntPtr SetClipboardData(uint uFormat, IntPtr hMem);
  [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Unicode)] public static extern uint RegisterClipboardFormatW(string lpszFormat);
  [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Unicode)] public static extern int GetClipboardFormatNameW(uint format, StringBuilder lpszFormatName, int cchMaxCount);
  [DllImport("user32.dll")] public static extern IntPtr GetClipboardOwner();
  [DllImport("user32.dll")] public static extern uint GetClipboardSequenceNumber();

  [DllImport("kernel32.dll", SetLastError = true)] public static extern IntPtr GlobalAlloc(uint uFlags, UIntPtr dwBytes);
  [DllImport("kernel32.dll", SetLastError = true)] public static extern IntPtr GlobalFree(IntPtr hMem);
  [DllImport("kernel32.dll", SetLastError = true)] public static extern IntPtr GlobalLock(IntPtr hMem);
  [DllImport("kernel32.dll", SetLastError = true)] public static extern bool GlobalUnlock(IntPtr hMem);
  [DllImport("kernel32.dll", SetLastError = true)] public static extern UIntPtr GlobalSize(IntPtr hMem);

  [DllImport("gdi32.dll", SetLastError = true, CharSet = CharSet.Unicode)] public static extern IntPtr CreateEnhMetaFileW(IntPtr hdcRef, string lpFilename, ref RECT lpRect, string lpDescription);
  [DllImport("gdi32.dll")] public static extern bool Rectangle(IntPtr hdc, int left, int top, int right, int bottom);
  [DllImport("gdi32.dll")] public static extern IntPtr CloseEnhMetaFile(IntPtr hdc);
  [DllImport("gdi32.dll", SetLastError = true)] public static extern uint GetEnhMetaFileBits(IntPtr hemf, uint cbBuffer, byte[] lpbBuffer);
  [DllImport("gdi32.dll", SetLastError = true)] public static extern IntPtr SetEnhMetaFileBits(uint cbBuffer, byte[] lpData);
  [DllImport("gdi32.dll")] public static extern bool DeleteEnhMetaFile(IntPtr hemf);

  public const uint CF_BITMAP = 2;
  public const uint CF_METAFILEPICT = 3;
  public const uint CF_PALETTE = 9;
  public const uint CF_UNICODETEXT = 13;
  public const uint CF_ENHMETAFILE = 14;
  public const uint CF_OWNERDISPLAY = 0x0080;
  public const uint CF_DSPBITMAP = 0x0082;
  public const uint CF_DSPMETAFILEPICT = 0x0083;
  public const uint CF_DSPENHMETAFILE = 0x008E;
  public const uint GMEM_MOVEABLE = 0x0002;

  public static bool OpenRetry(IntPtr hwnd, int attempts, int sleepMs) {
    for (int i = 0; i < attempts; i++) {
      if (OpenClipboard(hwnd)) return true;
      Thread.Sleep(sleepMs);
    }
    return false;
  }

  public static string FormatName(uint fmt) {
    if (fmt < 0xC000) return "";
    StringBuilder sb = new StringBuilder(256);
    int n = GetClipboardFormatNameW(fmt, sb, sb.Capacity);
    return n > 0 ? sb.ToString(0, n) : "";
  }

  public static bool ShouldSkipBackup(uint fmt) {
    return fmt == CF_BITMAP || fmt == CF_METAFILEPICT || fmt == CF_PALETTE
      || fmt == CF_OWNERDISPLAY || fmt == CF_DSPBITMAP || fmt == CF_DSPMETAFILEPICT || fmt == CF_DSPENHMETAFILE;
  }

  public static byte[] ReadEmfBytes(IntPtr hEmf) {
    if (hEmf == IntPtr.Zero) return null;
    uint sz = GetEnhMetaFileBits(hEmf, 0, null);
    if (sz == 0 || sz > 32 * 1024 * 1024) return null;
    byte[] buf = new byte[sz];
    uint got = GetEnhMetaFileBits(hEmf, sz, buf);
    return got == sz ? buf : null;
  }

  public static byte[] ReadGlobalBytes(IntPtr hMem) {
    if (hMem == IntPtr.Zero) return null;
    ulong sz = GlobalSize(hMem).ToUInt64();
    if (sz == 0 || sz > 32UL * 1024UL * 1024UL) return null;
    IntPtr ptr = GlobalLock(hMem);
    if (ptr == IntPtr.Zero) return null;
    try {
      byte[] buf = new byte[(int)sz];
      Marshal.Copy(ptr, buf, 0, (int)sz);
      return buf;
    } finally {
      GlobalUnlock(hMem);
    }
  }

  public static bool SetGlobalBytes(uint fmt, byte[] bytes) {
    IntPtr hMem = GlobalAlloc(GMEM_MOVEABLE, (UIntPtr)bytes.Length);
    if (hMem == IntPtr.Zero) return false;
    IntPtr ptr = GlobalLock(hMem);
    if (ptr == IntPtr.Zero) { GlobalFree(hMem); return false; }
    Marshal.Copy(bytes, 0, ptr, bytes.Length);
    GlobalUnlock(hMem);
    if (SetClipboardData(fmt, hMem) == IntPtr.Zero) {
      GlobalFree(hMem);
      return false;
    }
    return true;
  }

  public static bool SetEmfBytes(byte[] bytes) {
    IntPtr hEmf = SetEnhMetaFileBits((uint)bytes.Length, bytes);
    if (hEmf == IntPtr.Zero) return false;
    if (SetClipboardData(CF_ENHMETAFILE, hEmf) == IntPtr.Zero) {
      DeleteEnhMetaFile(hEmf);
      return false;
    }
    return true;
  }

  public static byte[] BuildSampleEmf() {
    RECT rc = new RECT { Left = 0, Top = 0, Right = 3200, Bottom = 2400 };
    IntPtr hdc = CreateEnhMetaFileW(IntPtr.Zero, null, ref rc, "W13Probe\0EmfFixture\0\0");
    if (hdc == IntPtr.Zero) return null;
    Rectangle(hdc, 4, 4, 28, 20);
    IntPtr hEmf = CloseEnhMetaFile(hdc);
    if (hEmf == IntPtr.Zero) return null;
    try {
      return ReadEmfBytes(hEmf);
    } finally {
      DeleteEnhMetaFile(hEmf);
    }
  }

  public static List<uint> ListFormats() {
    List<uint> list = new List<uint>();
    uint f = 0;
    while ((f = EnumClipboardFormats(f)) != 0) {
      list.Add(f);
    }
    return list;
  }
}
'@
Add-Type -TypeDefinition $csharp -Language CSharp -ReferencedAssemblies @('System.Windows.Forms')

$win = New-Object W13ClipWindow
$hwnd = $win.Handle
$selfPid = [System.Diagnostics.Process]::GetCurrentProcess().Id
$htmlFmt = [W13Clip]::RegisterClipboardFormatW('HTML Format')
$customFmt = [W13Clip]::RegisterClipboardFormatW('DroraW13ProbeCustomBinary')

function Read-AllCurrent($useHwnd) {
  $h = if ($useHwnd) { $hwnd } else { [IntPtr]::Zero }
  if (-not [W13Clip]::OpenRetry($h, 12, 15)) {
    return @{ ok = $false; error = 'open_failed'; lastError = [Runtime.InteropServices.Marshal]::GetLastWin32Error() }
  }
  try {
    $fmts = [W13Clip]::ListFormats()
    $items = @()
    $skipped = @()
    foreach ($f in $fmts) {
      if ([W13Clip]::ShouldSkipBackup($f)) {
        $skipped += [uint32]$f
        continue
      }
      $name = [W13Clip]::FormatName($f)
      $hData = [W13Clip]::GetClipboardData($f)
      $bytes = $null
      $kind = 'global'
      if ($f -eq [W13Clip]::CF_ENHMETAFILE) {
        $kind = 'emf'
        $bytes = [W13Clip]::ReadEmfBytes($hData)
      } else {
        $bytes = [W13Clip]::ReadGlobalBytes($hData)
      }
      if ($null -ne $bytes) {
        $items += @{
          fmt = [uint32]$f
          name = $name
          kind = $kind
          size = $bytes.Length
          b64 = [Convert]::ToBase64String($bytes)
        }
      } else {
        $skipped += [uint32]$f
      }
    }
    return @{
      ok = $true
      pid = $selfPid
      seq = [uint32][W13Clip]::GetClipboardSequenceNumber()
      ownerHwnd = [W13Clip]::GetClipboardOwner().ToInt64()
      available = @($fmts)
      skipped = @($skipped)
      items = @($items)
    }
  } finally {
    [W13Clip]::CloseClipboard() | Out-Null
  }
}

$stdinReader = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), [System.Text.Encoding]::UTF8)
$script:req = $null
function Write-Reply($obj) {
  if ($null -ne $script:req) {
    $obj | Add-Member -NotePropertyName id -NotePropertyValue $script:req.id -Force
  }
  [Console]::Out.WriteLine(($obj | ConvertTo-Json -Compress -Depth 6))
  [Console]::Out.Flush()
}

[Console]::Out.WriteLine((@{
  ok = $true
  type = 'ready'
  pid = $selfPid
  hwnd = $hwnd.ToInt64()
  htmlFmt = [uint32]$htmlFmt
  customFmt = [uint32]$customFmt
} | ConvertTo-Json -Compress))
[Console]::Out.Flush()

# STA 线程持有 W13ClipWindow 成为剪贴板所有者后，其他进程调用 EmptyClipboard() 会同步 SendMessage(WM_DESTROYCLIPBOARD)；
# 必须用 ReadLineAsync + DoEvents 泵送消息循环，绝不能阻塞在同步 ReadLine() 上导致官方 5000ms 超时。
while ($true) {
  $readTask = $stdinReader.ReadLineAsync()
  while (-not $readTask.IsCompleted) {
    [System.Windows.Forms.Application]::DoEvents()
    Start-Sleep -Milliseconds 10
  }
  $line = $readTask.Result
  if ($null -eq $line) { break }
  if ([string]::IsNullOrWhiteSpace($line)) { continue }
  $script:req = $null
  try {
    $req = $line | ConvertFrom-Json
    $script:req = $req
    $op = [string]$req.op
    if ($op -eq 'exit') {
      Write-Reply @{ ok = $true }
      break
    } elseif ($op -eq 'info') {
      Write-Reply @{
        ok = $true
        pid = $selfPid
        hwnd = $hwnd.ToInt64()
        htmlFmt = [uint32]$htmlFmt
        customFmt = [uint32]$customFmt
        seq = [uint32][W13Clip]::GetClipboardSequenceNumber()
        ownerHwnd = [W13Clip]::GetClipboardOwner().ToInt64()
      }
    } elseif ($op -eq 'snapshot' -or $op -eq 'readAll') {
      Write-Reply (Read-AllCurrent $true)
    } elseif ($op -eq 'restore') {
      if (-not [W13Clip]::OpenRetry($hwnd, 12, 15)) {
        Write-Reply @{ ok = $false; error = 'open_failed' }
        continue
      }
      try {
        [W13Clip]::EmptyClipboard() | Out-Null
        $restored = 0
        $failed = @()
        foreach ($it in @($req.items)) {
          $fmt = [uint32]$it.fmt
          if ($it.name -and $it.name.Length -gt 0) {
            $fmt = [W13Clip]::RegisterClipboardFormatW([string]$it.name)
          }
          $bytes = [Convert]::FromBase64String([string]$it.b64)
          $okSet = if ($it.kind -eq 'emf' -or $fmt -eq [W13Clip]::CF_ENHMETAFILE) {
            [W13Clip]::SetEmfBytes($bytes)
          } else {
            [W13Clip]::SetGlobalBytes($fmt, $bytes)
          }
          if ($okSet) { $restored += 1 } else { $failed += $fmt }
        }
        Write-Reply @{ ok = ($failed.Count -eq 0); restored = $restored; failed = @($failed); seq = [uint32][W13Clip]::GetClipboardSequenceNumber() }
      } finally {
        [W13Clip]::CloseClipboard() | Out-Null
      }
    } elseif ($op -eq 'seedMultiFormat') {
      $emfBytes = [W13Clip]::BuildSampleEmf()
      if ($null -eq $emfBytes) {
        Write-Reply @{ ok = $false; error = 'build_emf_failed' }
        continue
      }
      $uniBytes = [System.Text.Encoding]::Unicode.GetBytes(([string]$req.text) + [char]0)
      $htmlBytes = [Convert]::FromBase64String([string]$req.htmlB64)
      $customBytes = [Convert]::FromBase64String([string]$req.customB64)
      $cfCust = [W13Clip]::RegisterClipboardFormatW([string]$req.customName)
      if (-not [W13Clip]::OpenRetry($hwnd, 12, 15)) {
        Write-Reply @{ ok = $false; error = 'open_failed' }
        continue
      }
      try {
        [W13Clip]::EmptyClipboard() | Out-Null
        $okUni = [W13Clip]::SetGlobalBytes([W13Clip]::CF_UNICODETEXT, $uniBytes)
        $okHtml = [W13Clip]::SetGlobalBytes($htmlFmt, $htmlBytes)
        $okEmf = [W13Clip]::SetEmfBytes($emfBytes)
        $okCust = [W13Clip]::SetGlobalBytes($cfCust, $customBytes)
        Write-Reply @{
          ok = ($okUni -and $okHtml -and $okEmf -and $okCust)
          seq = [uint32][W13Clip]::GetClipboardSequenceNumber()
          seeded = @{
            unicode = @{ fmt = 13; size = $uniBytes.Length; b64 = [Convert]::ToBase64String($uniBytes) }
            html = @{ fmt = [uint32]$htmlFmt; size = $htmlBytes.Length; b64 = [Convert]::ToBase64String($htmlBytes) }
            emf = @{ fmt = 14; size = $emfBytes.Length; b64 = [Convert]::ToBase64String($emfBytes) }
            custom = @{ fmt = [uint32]$cfCust; name = [string]$req.customName; size = $customBytes.Length; b64 = [Convert]::ToBase64String($customBytes) }
          }
        }
      } finally {
        [W13Clip]::CloseClipboard() | Out-Null
      }
    } elseif ($op -eq 'writeText') {
      $useHwnd = if ($null -eq $req.useHwnd) { $true } else { [bool]$req.useHwnd }
      $h = if ($useHwnd) { $hwnd } else { [IntPtr]::Zero }
      $uniBytes = [System.Text.Encoding]::Unicode.GetBytes(([string]$req.text) + [char]0)
      if (-not [W13Clip]::OpenRetry($h, 12, 15)) {
        Write-Reply @{ ok = $false; error = 'open_failed' }
        continue
      }
      try {
        [W13Clip]::EmptyClipboard() | Out-Null
        $okSet = [W13Clip]::SetGlobalBytes([W13Clip]::CF_UNICODETEXT, $uniBytes)
        Write-Reply @{ ok = $okSet; pid = $selfPid; seq = [uint32][W13Clip]::GetClipboardSequenceNumber() }
      } finally {
        [W13Clip]::CloseClipboard() | Out-Null
      }
    } elseif ($op -eq 'readFormats') {
      $useHwnd = if ($null -eq $req.useHwnd) { $true } else { [bool]$req.useHwnd }
      $h = if ($useHwnd) { $hwnd } else { [IntPtr]::Zero }
      if (-not [W13Clip]::OpenRetry($h, 12, 15)) {
        Write-Reply @{ ok = $false; error = 'open_failed'; lastError = [Runtime.InteropServices.Marshal]::GetLastWin32Error() }
        continue
      }
      try {
        $avail = [W13Clip]::ListFormats()
        $results = @()
        foreach ($fObj in @($req.formats)) {
          $f = [uint32]$fObj
          $isAvail = [W13Clip]::IsClipboardFormatAvailable($f)
          $hData = [IntPtr]::Zero
          $bytes = $null
          $lastErr = 0
          if ($isAvail) {
            $hData = [W13Clip]::GetClipboardData($f)
            $lastErr = [Runtime.InteropServices.Marshal]::GetLastWin32Error()
            if ($hData -ne [IntPtr]::Zero) {
              $bytes = if ($f -eq [W13Clip]::CF_ENHMETAFILE) { [W13Clip]::ReadEmfBytes($hData) } else { [W13Clip]::ReadGlobalBytes($hData) }
            }
          }
          $results += @{
            fmt = [uint32]$f
            available = $isAvail
            gotData = ($null -ne $bytes)
            size = if ($null -ne $bytes) { $bytes.Length } else { 0 }
            b64 = if ($null -ne $bytes) { [Convert]::ToBase64String($bytes) } else { $null }
            lastError = $lastErr
          }
        }
        Write-Reply @{
          ok = $true
          pid = $selfPid
          useHwnd = $useHwnd
          seq = [uint32][W13Clip]::GetClipboardSequenceNumber()
          ownerHwnd = [W13Clip]::GetClipboardOwner().ToInt64()
          available = @($avail)
          results = @($results)
        }
      } finally {
        [W13Clip]::CloseClipboard() | Out-Null
      }
    } elseif ($op -eq 'holdOpen') {
      $holdMs = [int]$req.holdMs
      if (-not [W13Clip]::OpenRetry($hwnd, 12, 15)) {
        Write-Reply @{ ok = $false; error = 'open_failed' }
        continue
      }
      try {
        [Console]::Out.WriteLine((@{ id = $req.id; ok = $true; phase = 'locked'; pid = $selfPid } | ConvertTo-Json -Compress))
        [Console]::Out.Flush()
        $endAt = [DateTime]::UtcNow.AddMilliseconds($holdMs)
        while ([DateTime]::UtcNow -lt $endAt) {
          [System.Windows.Forms.Application]::DoEvents()
          Start-Sleep -Milliseconds 10
        }
      } finally {
        [W13Clip]::CloseClipboard() | Out-Null
      }
      # 锁已释放，发最终回复（不重复用 id，避免混淆请求匹配；主控按 locked 回复即开始压测）
    } else {
      Write-Reply @{ ok = $false; error = "unknown op: $op" }
    }
  } catch {
    Write-Reply @{ ok = $false; error = ($_.Exception.Message) }
  }
}
try { $win.DestroyHandle() } catch {}
`;

class WinClipboardHelper {
  constructor() {
    this.proc = null;
    this.scriptPath = null;
    this.nextId = 1;
    this.pending = new Map();
    this.buf = "";
    this.info = null;
  }

  async start(timeoutMs = 25000) {
    // 避开 Windows CreateProcess 32KB 命令行长度上限（-EncodedCommand 在脚本 >12KB 时触发 ENAMETOOLONG）：
    // 落盘临时 .ps1（带 UTF-8 BOM 供 PowerShell 5.1 正确解码），退出时自动清理。
    this.scriptPath = path.join(os.tmpdir(), `w13-clip-helper-${process.pid}-${Date.now()}.ps1`);
    fs.writeFileSync(this.scriptPath, `\uFEFF${WIN_CLIPBOARD_HELPER_PS}`, "utf8");
    this.proc = spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-STA", "-File", this.scriptPath], {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    const stderr = [];
    this.proc.stderr.on("data", (d) => stderr.push(String(d)));
    const ready = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`WinClipboardHelper boot timeout: ${stderr.join("").slice(0, 300)}`)), timeoutMs);
      const onData = (chunk) => {
        this.buf += String(chunk);
        while (true) {
          const nl = this.buf.indexOf("\n");
          if (nl < 0) break;
          const line = this.buf.slice(0, nl).trim();
          this.buf = this.buf.slice(nl + 1);
          if (!line) continue;
          let msg;
          try {
            msg = JSON.parse(line);
          } catch {
            continue;
          }
          if (msg.type === "ready") {
            clearTimeout(timer);
            resolve(msg);
          } else if (msg.id !== undefined && this.pending.has(msg.id)) {
            const p = this.pending.get(msg.id);
            this.pending.delete(msg.id);
            clearTimeout(p.timer);
            p.resolve(msg);
          }
        }
      };
      this.proc.stdout.on("data", onData);
      this.proc.once("exit", (code) => {
        clearTimeout(timer);
        const err = new Error(`WinClipboardHelper exited code=${code}: ${stderr.join("").slice(0, 300)}`);
        for (const p of this.pending.values()) {
          clearTimeout(p.timer);
          p.reject(err);
        }
        this.pending.clear();
        reject(err);
      });
    });
    this.info = { pid: ready.pid, hwnd: ready.hwnd, htmlFmt: ready.htmlFmt, customFmt: ready.customFmt };
    return this.info;
  }

  request(payload, timeoutMs = 15000) {
    if (!this.proc || this.proc.exitCode !== null) return Promise.reject(new Error("WinClipboardHelper not running"));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`WinClipboardHelper timeout op=${payload.op} after ${timeoutMs}ms`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.proc.stdin.write(`${JSON.stringify({ id, ...payload })}\n`);
    });
  }

  async close() {
    if (!this.proc) return;
    try {
      await this.request({ op: "exit" }, 3000);
    } catch {
      // ignore
    }
    try {
      this.proc.kill();
    } catch {
      // ignore
    }
    this.proc = null;
    if (this.scriptPath) {
      try {
        if (fs.existsSync(this.scriptPath)) fs.unlinkSync(this.scriptPath);
      } catch {
        // ignore
      }
      this.scriptPath = null;
    }
  }
}

// =============================================================================
// Worker 侧场景（在隔离 ELECTRON_RUN_AS_NODE=1 宿主中运行）
// =============================================================================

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
      };
    },
  };
}

function summarizeVal(v) {
  if (v === null || v === undefined) return v;
  if (typeof v !== "object") return v;
  if (Array.isArray(v)) return v.map(summarizeVal);
  const out = {};
  for (const k of Object.keys(v)) {
    const val = v[k];
    if (typeof val === "string" && val.length > 200) {
      out[k] = { type: "string", len: val.length, sha256: sha256Hex(Buffer.from(val, "utf8")) };
    } else {
      out[k] = summarizeVal(val);
    }
  }
  return out;
}

async function callOne(addon, method, args, asyncCapMs = 15000) {
  const t0 = performance.now();
  const res = await invokeAddonMethod(addon, method, args, asyncCapMs);
  const rawVal = res.kind === "sync_return" || res.kind === "promise_resolved" ? deser(res.value) : null;
  const rawErr = res.kind === "sync_throw" || res.kind === "promise_rejected" ? deser(res.thrown) : null;
  return {
    method,
    kind: res.kind,
    syncMs: round1(res.syncMs),
    ms: round1(performance.now() - t0),
    settledWithinTick: res.settledWithinTick ?? null,
    errorName: rawErr?.name ?? null,
    errorMessage: rawErr?.message ?? null,
    value: rawVal !== null && rawVal !== undefined ? summarizeVal(rawVal) : rawVal,
  };
}

const CLIPBOARD_WORKER_SCENARIOS = {
  async callMethod(p, { addon }) {
    return await callOne(addon, p.method, p.args ?? [], p.asyncCapMs ?? 15000);
  },

  async callMatrix(p, { addon }) {
    const items = [];
    for (const c of p.calls) {
      let args = c.args ?? [];
      if (c.oversizeChars) args = ["a".repeat(c.oversizeChars)];
      const entry = await callOne(addon, c.method, args, c.asyncCapMs ?? 15000);
      items.push({ id: c.id, ...entry });
    }
    return { items };
  },

  // 10 路并发读写 + 5ms 心跳测主线程阻塞 + 事后回读一致性校验
  async concurrentClip(p, { addon }) {
    const rounds = p.rounds ?? 2;
    const hbIdle = startHeartbeat(5);
    await sleep(120);
    const idleHeartbeat = hbIdle.stop();

    const runs = [];
    for (let r = 0; r < rounds; r += 1) {
      const writes = Array.from({ length: 5 }, (_, i) => `w13-conc-r${r}-w${i}-中文-${i * 17}`);
      const hb = startHeartbeat(5);
      const t0 = performance.now();
      const tasks = [];
      for (let i = 0; i < 5; i += 1) {
        tasks.push(callOne(addon, "writeClipboardTextAsync", [writes[i]], 15000).then((x) => ({ op: "write", idx: i, ...x })));
        tasks.push(callOne(addon, "readClipboardTextAsync", [], 15000).then((x) => ({ op: "read", idx: i, ...x })));
      }
      const calls = await Promise.all(tasks);
      await sleep(80);
      const heartbeat = hb.stop();
      const postRead = await callOne(addon, "readClipboardTextAsync", [], 15000);
      runs.push({
        round: r,
        wallMs: round1(performance.now() - t0),
        heartbeat,
        writes,
        calls,
        postRead,
      });
    }
    return { idleHeartbeat, runs };
  },
};

// =============================================================================
// 比较器与检查项工具
// =============================================================================

// info：仅供观测的原始数值（不参与 pass 判定）。用于把被归一化掉的环境相关计数（如 refusedReads 实际取值）
// 原样写进报告，使「两侧类型保真一致」与「这一轮监听进程有没有来」在报告里都可事后核对。
function checkEqual(id, official, rebuilt, note = null, info = null) {
  const pass = same(official, rebuilt);
  return { id, kind: "equal", status: pass ? "PASS" : "FAIL", side: "both", official, rebuilt, ...(note ? { note } : {}), ...(info ? { info } : {}) };
}

function checkInfo(id, official, rebuilt, note = null) {
  return { id, kind: "info", status: "INFO", side: "both", official, rebuilt, ...(note ? { note } : {}) };
}

/**
 * 单边契约断言：official / rebuilt 各一行。ready(data) 返回 false 表示该侧的前置夹具未成立（如外部异 pid 读者进程
 * 未能打开剪贴板），该侧记 INFO（不计 PASS/FAIL）而不是把夹具失败误判成行为违约。
 */
function expectBoth(id, pick, pred, expected, ready = null) {
  return (off, reb) => {
    const out = [];
    for (const [side, data] of [["official", off], ["rebuilt", reb]]) {
      if (!data) continue;
      if (ready && !ready(data)) {
        out.push({ id, kind: "info", status: "INFO", side, official: null, rebuilt: null, expected, note: "SKIPPED: 前置夹具未成立（见本场景 setup 备注）" });
        continue;
      }
      const got = pick(data);
      const ok = Boolean(pred(got));
      out.push({
        id,
        kind: "expect",
        status: ok ? "PASS" : side === "official" ? "OFFICIAL_BASELINE_VIOLATION" : "FAIL",
        side,
        official: off ? pick(off) : null,
        rebuilt: reb ? pick(reb) : null,
        expected,
      });
    }
    return out;
  };
}

/**
 * 归一化 ProvidedPaste 单步返回：剔除自增 token、实际耗时 holdMs、真实子进程 pid 等易变数，仅保留类型/状态/字段集合与精确错误码。
 *
 * 拒读计数（refusedReads / unverifiedReads）口径 —— 修复 W12+W13 r3 真机 rerun 暴露的对称假 FAIL：
 *   这两个计数是「环境相关计数」。Windows / Parallels 常驻剪贴板监听进程（如 prl_cc.exe）会在 awaitRead 窗口内
 *   随机嗅探一次：它以自身 HWND OpenClipboard，读者 pid 与钉扎的 expectedReaderPid 不符 → 被拒并计数
 *   （r3 四轮落盘 JSON 里官方与我方两侧都出现过 refusedReads = 2，另一侧同为 0；角色每次随机）。旧口径把它折成
 *   refusedReadsGt0 布尔做精确相等断言，等于把「监听进程这一次有没有来」当成被测行为，必然随机假红。
 *   - mode = "type"（常规场景默认）：只校验类型保真（refusedReadsType / unverifiedReadsType === "number"），
 *     键集仍逐键精确比对；实际取值经 pasteCountersInfo 记入 check 的 info 字段供观测，不参与判定。
 *   - mode = "exact"：返回包取值逐值精确相等——只用于计数由官方门禁逻辑决定、与外部进程无关的确定性场景。
 *   - mode = "gt0"：断言 > 0——只用于计数由本探针自己的外部读取动作保证的确定性场景（S3 3c / 3d）。
 * 真实行为断言（是否泄密、reads、ok / error、载荷逐字节、恢复无损）全部不放松。
 *
 * @param {object} entry callOne 返回的单步结果
 * @param {{refused?: "type"|"exact"|"gt0", unverified?: "type"|"exact"|"gt0"}} [opts]
 */
export function shapePasteResult(entry, opts = {}) {
  if (!entry) return null;
  const v = entry.value;
  if (!v || typeof v !== "object") {
    return { kind: entry.kind, settledWithinTick: entry.settledWithinTick, errorName: entry.errorName, value: v };
  }
  const out = {
    kind: entry.kind,
    settledWithinTick: entry.settledWithinTick,
    keys: Object.keys(v).sort(),
    ok: v.ok ?? null,
    error: v.error ?? null,
  };
  const counter = (key, mode) => {
    const raw = v[key];
    if (mode === "exact") return { [`${key}Exact`]: raw };
    if (mode === "gt0") return { [`${key}Gt0`]: typeof raw === "number" ? raw > 0 : typeof raw };
    return { [`${key}Type`]: typeof raw };
  };
  if ("token" in v) out.tokenShape = typeof v.token === "number" ? (v.token > 0 ? "positive_int" : v.token) : typeof v.token;
  if ("restored" in v) out.restored = v.restored;
  if ("reads" in v) out.readsGt0 = typeof v.reads === "number" ? v.reads > 0 : typeof v.reads;
  if ("readsExact" in v) out.readsExact = v.readsExact;
  if ("refusedReads" in v) Object.assign(out, counter("refusedReads", opts.refused ?? "type"));
  if ("unverifiedReads" in v) Object.assign(out, counter("unverifiedReads", opts.unverified ?? "type"));
  if ("readsBeforeDispatch" in v) out.readsBeforeDispatchGt0 = typeof v.readsBeforeDispatch === "number" ? v.readsBeforeDispatch > 0 : typeof v.readsBeforeDispatch;
  if ("holdMs" in v) out.holdMsType = typeof v.holdMs;
  if ("readerPid" in v) out.readerPidPresent = typeof v.readerPid === "number" && v.readerPid > 0;
  return out;
}

/**
 * awaitRead 返回包里被归一化掉的字段原值（reads / refusedReads / unverifiedReads / readsBeforeDispatch / holdMs /
 * readerPid），写进 check 的 info 字段供观测；非返回包（begin / mark / finish 或抛错）返回 null。
 */
export function pasteCountersInfo(entry) {
  const v = entry?.value;
  if (!v || typeof v !== "object") return null;
  const out = {};
  for (const k of ["ok", "error", "reads", "readsBeforeDispatch", "refusedReads", "unverifiedReads", "holdMs", "readerPid"]) {
    if (k in v) out[k] = v[k];
  }
  return out;
}

/** 结构等值比对 + 把两侧 awaitRead 返回包的计数原值记入 info（official / rebuilt 各一组，顺序与入参一致）。 */
function checkEqualPaste(id, offEntries, rebEntries, { note = null, ...modes } = {}) {
  const shape = (entries) => (Array.isArray(entries) ? entries : [entries]).map((e) => shapePasteResult(e, modes));
  const info = (entries) => (Array.isArray(entries) ? entries : [entries]).map(pasteCountersInfo);
  const o = shape(offEntries);
  const r = shape(rebEntries);
  const isArr = Array.isArray(offEntries) || Array.isArray(rebEntries);
  const hasPacket = [...(Array.isArray(offEntries) ? offEntries : [offEntries]), ...(Array.isArray(rebEntries) ? rebEntries : [rebEntries])].some(
    (e) => pasteCountersInfo(e) !== null && "reads" in (e.value ?? {}),
  );
  return checkEqual(id, isArr ? o : o[0], isArr ? r : r[0], note, hasPacket ? { official: info(offEntries), rebuilt: info(rebEntries) } : null);
}

/** 归一化 readClipboardTextAsync / writeClipboardTextAsync 单步返回。 */
function shapeClipResult(entry) {
  if (!entry) return null;
  const v = entry.value;
  return {
    kind: entry.kind,
    settledWithinTick: entry.settledWithinTick,
    errorName: entry.errorName,
    keys: v && typeof v === "object" ? Object.keys(v).sort() : null,
    ok: v && typeof v === "object" ? (v.ok ?? null) : null,
    error: v && typeof v === "object" ? (v.error ?? null) : null,
    text: v && typeof v === "object" && "text" in v ? v.text : undefined,
  };
}

/**
 * 核对恢复后的剪贴板快照与进入前 4 种格式是否逐字节一致：
 *   - CF_UNICODETEXT(13)：按 NUL 截断内容 sha256 与全文完全一致（容忍 Windows GlobalAlloc 尾部对齐余字节，但同时记录 rawBytes）
 *   - CF_HTML：NUL 截断内容字节 sha256 完全一致
 *   - CF_ENHMETAFILE(14)：GetEnhMetaFileBits 精确字节数与 sha256 完全一致
 *   - 自定义注册二进制格式：前 seeded.size 字节逐字节一致且恢复后 size >= seeded.size（精确比较 rawBytes 时同步记录）
 */
export function compareMultiFormatRestore(seeded, afterSnapshot) {
  const byFmt = new Map((afterSnapshot?.items ?? []).map((it) => [it.fmt, it]));
  const report = {};
  const specs = [
    ["unicode", seeded.unicode, "utf16z"],
    ["html", seeded.html, "nul"],
    ["emf", seeded.emf, "exact"],
    ["custom", seeded.custom, "binary"],
  ];
  let allExact = true;
  for (const [label, want, mode] of specs) {
    const got = byFmt.get(want.fmt);
    const wantU8 = b64ToU8(want.b64);
    const gotU8 = got ? b64ToU8(got.b64) : null;
    if (!got || !gotU8) {
      allExact = false;
      report[label] = { present: false, match: false, wantFmt: want.fmt, wantSize: wantU8.length };
      continue;
    }
    let match = false;
    let detail = {};
    if (mode === "exact") {
      match = gotU8.length === wantU8.length && sha256Hex(gotU8) === sha256Hex(wantU8);
      detail = { wantSize: wantU8.length, gotSize: gotU8.length, wantSha: sha256Hex(wantU8), gotSha: sha256Hex(gotU8) };
    } else if (mode === "utf16z") {
      const w = decodeUtf16Z(wantU8);
      const g = decodeUtf16Z(gotU8);
      match = w.text === g.text && w.sha256Content === g.sha256Content;
      detail = { wantContentBytes: w.contentBytes, gotContentBytes: g.contentBytes, wantRaw: wantU8.length, gotRaw: gotU8.length, shaMatch: w.sha256Content === g.sha256Content };
    } else if (mode === "nul") {
      const wEnd = wantU8.indexOf(0) >= 0 ? wantU8.indexOf(0) : wantU8.length;
      const gEnd = gotU8.indexOf(0) >= 0 ? gotU8.indexOf(0) : gotU8.length;
      const wSha = sha256Hex(wantU8.subarray(0, wEnd));
      const gSha = sha256Hex(gotU8.subarray(0, gEnd));
      match = wEnd === gEnd && wSha === gSha;
      detail = { wantContentBytes: wEnd, gotContentBytes: gEnd, wantRaw: wantU8.length, gotRaw: gotU8.length, shaMatch: wSha === gSha };
    } else {
      // binary: 对比完整精确字节；若 Windows GlobalAlloc 对齐产生尾部余字节，要求前缀长度与字节 100% 匹配并单独标注 exactRaw
      const exactRaw = gotU8.length === wantU8.length && sha256Hex(gotU8) === sha256Hex(wantU8);
      const prefixExact = gotU8.length >= wantU8.length && sha256Hex(gotU8.subarray(0, wantU8.length)) === sha256Hex(wantU8);
      match = exactRaw || prefixExact;
      detail = { wantSize: wantU8.length, gotSize: gotU8.length, exactRaw, prefixExact, wantSha: sha256Hex(wantU8), gotPrefixSha: sha256Hex(gotU8.subarray(0, Math.min(gotU8.length, wantU8.length))) };
    }
    if (!match) allExact = false;
    report[label] = { present: true, match, fmt: want.fmt, ...detail };
  }
  return { allExact, formats: report };
}

// =============================================================================
// 主控驱动：五大真机场景
// =============================================================================

async function runHostScenario(host, scenario, payload, timeoutMs) {
  const res = await host.request({ op: "scenario", name: scenario, params: payload }, timeoutMs);
  if (!res.ok) throw new Error(`worker scenario ${scenario} failed: ${res.error ?? "unknown"}`);
  return res.value;
}

// 导出仅供离线回放（把历史落盘报告里的 official / rebuilt 原始结果喂给 compare，验证断言口径）；ctx 仅在 run 阶段使用。
export function buildScenarios(ctx) {
  const { helper, opTimeoutMs } = ctx;
  const { htmlFmt, pid: helperPid } = helper.info;
  const call = (host, method, args, asyncCapMs = opTimeoutMs) =>
    runHostScenario(host, "callMethod", { method, args, asyncCapMs }, asyncCapMs + 5000);

  // 启动延迟粘贴并安全兜底 finish 的辅助函数
  async function safeFinish(host, token) {
    if (typeof token === "number" && token > 0) {
      return await call(host, "pasteboardFinishProvidedPaste", [token]);
    }
    return null;
  }

  return [
    // ① 多格式无损恢复
    {
      id: "S1-multiformat-lossless-restore",
      title: "多格式无损恢复：CF_UNICODETEXT + CF_HTML + CF_ENHMETAFILE + 自定义二进制经 begin/mark/真读/awaitRead/finish 后逐字节一致",
      async run({ host }) {
        const htmlSeed = "Version:0.9\r\nStartHTML:0000000097\r\nEndHTML:0000000150\r\nStartFragment:0000000117\r\nEndFragment:0000000132\r\n<!--StartFragment--><b>Seed中文</b><!--EndFragment-->\0";
        // 含 NUL / 0xFF / 高位字节的确定性二进制载荷
        const customRaw = Buffer.from([0xde, 0xad, 0x00, 0xbe, 0xef, 0x01, 0x02, 0x7f, 0x80, 0xff, 0x00, 0x57, 0x31, 0x33, 0xaa, 0x55]);
        const seedRes = await helper.request({
          op: "seedMultiFormat",
          text: "W13 原剪贴板文本 🎉 Line1\r\nLine2",
          htmlB64: Buffer.from(htmlSeed, "utf8").toString("base64"),
          customName: CUSTOM_FORMAT_NAME,
          customB64: customRaw.toString("base64"),
        });
        if (!seedRes.ok) return { setupFailed: `seedMultiFormat failed: ${seedRes.error}` };

        let token = 0;
        let begin = null;
        let mark = null;
        let externalRead = null;
        let awaitRes = null;
        let finish = null;
        try {
          begin = await call(host, "pasteboardBeginProvidedPaste", ["hello", "text", 0]);
          token = begin.value?.ok === true ? begin.value.token : 0;
          if (token > 0) {
            mark = await call(host, "pasteboardMarkProvidedPasteDispatched", [token]);
            const awaitPromise = call(host, "pasteboardAwaitProvidedRead", [token, 4000, 150, 200], 10000);
            await sleep(80);
            externalRead = await helper.request({ op: "readFormats", formats: [13], useHwnd: true });
            awaitRes = await awaitPromise;
          }
        } finally {
          finish = await safeFinish(host, token);
        }
        const afterSnapshot = await helper.request({ op: "readAll" });
        const restoreCheck = compareMultiFormatRestore(seedRes.seeded, afterSnapshot);
        const readEntry = externalRead?.results?.[0] ?? null;
        const delivered = readEntry?.gotData ? decodeUtf16Z(b64ToU8(readEntry.b64)) : null;
        return {
          helperPid,
          begin,
          mark,
          deliveredText: delivered?.text ?? null,
          externalReadOk: Boolean(externalRead?.ok && readEntry?.gotData),
          awaitRes,
          finish,
          restoreCheck,
        };
      },
      compare(off, reb) {
        const checks = [];
        checks.push(checkEqual("begin(\"hello\",\"text\",0) 结构", shapePasteResult(off.begin), shapePasteResult(reb.begin)));
        checks.push(checkEqual("markDispatched(token) 结构", shapePasteResult(off.mark), shapePasteResult(reb.mark)));
        checks.push(checkEqual("外部子进程读到的延迟载荷文本", off.deliveredText, reb.deliveredText));
        checks.push(...expectBoth("外部子进程真读拿到精确载荷 \"hello\"", (s) => s.deliveredText, (v) => v === "hello", "\"hello\"")(off, reb));
        checks.push(checkEqualPaste("awaitRead(token) 结构（含 reads/readerPid/holdMs 字段）", off.awaitRes, reb.awaitRes, {
          note: "refusedReads / unverifiedReads 仅类型保真（常驻剪贴板监听进程随机嗅探属环境噪声），实际取值见 info",
        }));
        checks.push(
          ...expectBoth(
            // readerPid 是「首个合法读者」的 pid。本用例 expectedReaderPid = 0（不钉扎），任一持 HWND 的读者都是合法读者：
            // 若常驻监听进程（如 prl_cc.exe）抢在探针助手之前读取，readerPid 就是它的 pid（与 refusedReads 噪声同源，
            // r3 四轮未出现但机制相同）。故仅在探针助手是唯一合法读者（reads === 1）时要求 readerPid === helperPid；
            // 出现额外合法读者（reads > 1）时仍要求上报正整数 pid，不把监听进程的到达时序当成被测行为。
            "awaitRead ok===true 且 reads>=1；探针助手为唯一合法读者时 readerPid === 外部子进程 PID（否则为正整数 pid）",
            (s) => ({ ok: s.awaitRes?.value?.ok, reads: s.awaitRes?.value?.reads, readerPid: s.awaitRes?.value?.readerPid, wantPid: s.helperPid }),
            (v) =>
              v.ok === true &&
              typeof v.reads === "number" &&
              v.reads >= 1 &&
              Number.isInteger(v.readerPid) &&
              v.readerPid > 0 &&
              (v.reads > 1 || v.readerPid === v.wantPid),
            "ok:true, reads>=1, readerPid===helperPid when reads===1 else positive int",
          )(off, reb),
        );
        checks.push(checkEqual("finish(token) 结构", shapePasteResult(off.finish), shapePasteResult(reb.finish)));
        checks.push(
          ...expectBoth(
            "finish 后 4 种格式（CF_UNICODETEXT + CF_HTML + CF_ENHMETAFILE + 自定义二进制）逐字节无损恢复",
            (s) => s.restoreCheck,
            (v) => Boolean(v && v.allExact === true),
            "all 4 formats byte-identical",
          )(off, reb),
        );
        checks.push(checkEqual("4 种格式逐项恢复结果", off.restoreCheck?.formats, reb.restoreCheck?.formats));
        return checks;
      },
    },

    // ② 外部篡改冲突检测
    {
      id: "S2-external-overwrite-conflict",
      title: "外部篡改冲突检测：awaitRead 期间外部写入 EXTERNAL_OVERRIDE → pasteboard_changed_during_paste 且 finish 绝不覆写",
      async run({ host }) {
        await helper.request({ op: "writeText", text: "PRE_CONFLICT_SENTINEL", useHwnd: true });
        let token = 0;
        let begin = null;
        let mark = null;
        let overwriteRes = null;
        let awaitRes = null;
        let finish = null;
        try {
          // 传 expectedReaderPid=helperPid 防止虚拟机 Parallels 剪贴板同步进程 prl_cc.exe 在写入 EXTERNAL_OVERRIDE 前抢读一次
          begin = await call(host, "pasteboardBeginProvidedPaste", ["CONFLICT_PAYLOAD", "text", helperPid]);
          token = begin.value?.ok === true ? begin.value.token : 0;
          if (token > 0) {
            mark = await call(host, "pasteboardMarkProvidedPasteDispatched", [token]);
            const awaitPromise = call(host, "pasteboardAwaitProvidedRead", [token, 4000, 200, 600], 10000);
            await sleep(80);
            overwriteRes = await helper.request({ op: "writeText", text: "EXTERNAL_OVERRIDE", useHwnd: true });
            awaitRes = await awaitPromise;
          }
        } finally {
          finish = await safeFinish(host, token);
        }
        const afterRead = await helper.request({ op: "readFormats", formats: [13], useHwnd: true });
        const afterText = afterRead?.results?.[0]?.gotData ? decodeUtf16Z(b64ToU8(afterRead.results[0].b64)).text : null;
        return { begin, mark, overwriteOk: Boolean(overwriteRes?.ok), awaitRes, finish, afterText };
      },
      compare(off, reb) {
        const checks = [];
        checks.push(checkEqual("begin 结构", shapePasteResult(off.begin), shapePasteResult(reb.begin)));
        checks.push(checkEqual("markDispatched 结构", shapePasteResult(off.mark), shapePasteResult(reb.mark)));
        checks.push(checkEqualPaste("awaitRead 外部篡改返回结构", off.awaitRes, reb.awaitRes, {
          note: "refusedReads / unverifiedReads 仅类型保真（环境噪声），实际取值见 info",
        }));
        checks.push(
          ...expectBoth(
            "awaitRead 返回 ok:false 且 error === \"pasteboard_changed_during_paste\"",
            (s) => ({ ok: s.awaitRes?.value?.ok, error: s.awaitRes?.value?.error }),
            (v) => v.ok === false && v.error === "pasteboard_changed_during_paste",
            "ok:false, error:\"pasteboard_changed_during_paste\"",
          )(off, reb),
        );
        checks.push(checkEqual("冲突后 finish 返回结构", shapePasteResult(off.finish), shapePasteResult(reb.finish)));
        checks.push(checkEqual("finish 后剪贴板文本（绝不覆写外部新值）", off.afterText, reb.afterText));
        checks.push(
          ...expectBoth(
            "finish 后剪贴板仍保持 \"EXTERNAL_OVERRIDE\"",
            (s) => s.afterText,
            (v) => v === "EXTERNAL_OVERRIDE",
            "\"EXTERNAL_OVERRIDE\"",
          )(off, reb),
        );
        return checks;
      },
    },

    // ③ 未派发拦截 + expectedReaderPid / unverifiedReads 防护
    {
      id: "S3-undispatched-and-pid-guard",
      title: "未派发拦截（不调 markDispatched 拒返载荷）+ expectedReaderPid 失配（3b 全拒超时 / 3d 异 pid 读者被拒并计数 refusedReads>=1）与 OpenClipboard(NULL) 未验证读防护",
      async run({ host }) {
        // 3a: 未调 markDispatched 直接由外部子进程真读（按官方 4.0.0 实测：WM_RENDERFORMAT 拒返数据 ptr=0，未泄露载荷）
        await helper.request({ op: "writeText", text: "PRE_UNDISPATCHED_SENTINEL", useHwnd: true });
        let tokA = 0;
        let beginA = null;
        let preReadA = null;
        let awaitA = null;
        let finishA = null;
        try {
          beginA = await call(host, "pasteboardBeginProvidedPaste", ["SECRET_UNDISPATCHED_PAYLOAD", "text", 0]);
          tokA = beginA.value?.ok === true ? beginA.value.token : 0;
          if (tokA > 0) {
            preReadA = await helper.request({ op: "readFormats", formats: [13], useHwnd: true });
            awaitA = await call(host, "pasteboardAwaitProvidedRead", [tokA, 350, 50, 50], 10000);
          }
        } finally {
          finishA = await safeFinish(host, tokA);
        }
        const afterA = await helper.request({ op: "readFormats", formats: [13], useHwnd: true });
        const preReadTextA = preReadA?.results?.[0]?.gotData ? decodeUtf16Z(b64ToU8(preReadA.results[0].b64)).text : null;
        const afterTextA = afterA?.results?.[0]?.gotData ? decodeUtf16Z(b64ToU8(afterA.results[0].b64)).text : null;

        // 3b: expectedReaderPid 失配（指定不存在的 PID 999999）→ 外部子进程拒返载荷 + 超时
        let tokB = 0;
        let beginB = null;
        let markB = null;
        let wrongPidRead = null;
        let awaitB = null;
        let finishB = null;
        try {
          beginB = await call(host, "pasteboardBeginProvidedPaste", ["SECRET_WRONG_PID", "text", 999999]);
          tokB = beginB.value?.ok === true ? beginB.value.token : 0;
          if (tokB > 0) {
            markB = await call(host, "pasteboardMarkProvidedPasteDispatched", [tokB]);
            const p = call(host, "pasteboardAwaitProvidedRead", [tokB, 400, 50, 50], 10000);
            await sleep(60);
            wrongPidRead = await helper.request({ op: "readFormats", formats: [13], useHwnd: true });
            awaitB = await p;
          }
        } finally {
          finishB = await safeFinish(host, tokB);
        }
        const wrongPidText = wrongPidRead?.results?.[0]?.gotData ? decodeUtf16Z(b64ToU8(wrongPidRead.results[0].b64)).text : null;

        // 3c: OpenClipboard(NULL) 未验证读取被拒 + 随后同一 token 由合法 HWND+PID 读取成功
        // 注：官方 4.0.0 仅在至少有一次合法读取后将 unverifiedReads/refusedReads 拷入 awaitRead 返回包，
        // 故先做一次 useHwnd:false 未验证读（拒返），再做一次 useHwnd:true 合法读（成功），同时验证拒返与 unverifiedReads>=1。
        let tokC = 0;
        let beginC = null;
        let markC = null;
        let unverifiedRead = null;
        let verifiedRead = null;
        let awaitC = null;
        let finishC = null;
        try {
          beginC = await call(host, "pasteboardBeginProvidedPaste", ["SECRET_UNVERIFIED", "text", helperPid]);
          tokC = beginC.value?.ok === true ? beginC.value.token : 0;
          if (tokC > 0) {
            markC = await call(host, "pasteboardMarkProvidedPasteDispatched", [tokC]);
            const p = call(host, "pasteboardAwaitProvidedRead", [tokC, 4000, 150, 200], 10000);
            await sleep(60);
            unverifiedRead = await helper.request({ op: "readFormats", formats: [13], useHwnd: false });
            await sleep(40);
            verifiedRead = await helper.request({ op: "readFormats", formats: [13], useHwnd: true });
            awaitC = await p;
          }
        } finally {
          finishC = await safeFinish(host, tokC);
        }
        const unverifiedText = unverifiedRead?.results?.[0]?.gotData ? decodeUtf16Z(b64ToU8(unverifiedRead.results[0].b64)).text : null;
        const verifiedText = verifiedRead?.results?.[0]?.gotData ? decodeUtf16Z(b64ToU8(verifiedRead.results[0].b64)).text : null;

        // 3d: 异 pid 读者被拒并计数 + 随后合法读成功 —— refusedReads >= 1 的确定性可观测用例。
        // 修复依据（W12+W13 r3 真机 rerun）：3b 把 expectedReaderPid 钉到不存在的 pid 999999，任何读者都非法 → 永远没有
        // 合法读取；而官方仅在至少一次合法读取之后才把拒读计数拷入 awaitRead 返回包（3b 返回包 refusedReads 恒为 0，
        // r3 四轮官方与我方 8/8 一致），因此 3b 无法对返回包断言 refusedReads >= 1。本子用例把 token 钉扎到主助手 pid，
        // 由探针自己拉起的第二个外部助手进程（不同 pid、持真实 HWND）先读一次（必被拒并计数），再由主助手合法读一次，
        // 使 refusedReads >= 1 在返回包里可观测——不依赖常驻监听进程（prl_cc.exe）是否恰好到来。
        // 外部监听进程若也来读只会让计数更大（仍 > 0），故 > 0 口径是确定性的；取值原样记入 info。
        const wrongPidThenValid = { performed: false, begin: null, mark: null, foreignOpenOk: false, foreignAttempts: 0, foreignGotData: null, foreignText: null, validText: null, awaitRes: null, finish: null, foreignHelper: null, setupError: null };
        let foreignHelper = null;
        let tokD = 0;
        try {
          foreignHelper = new WinClipboardHelper();
          const finfo = await foreignHelper.start();
          if (finfo.pid === helperPid) throw new Error("foreign helper pid collides with primary helper pid");
          wrongPidThenValid.foreignHelper = { pid: finfo.pid, hwnd: finfo.hwnd };
          wrongPidThenValid.begin = await call(host, "pasteboardBeginProvidedPaste", ["SECRET_WRONG_PID_THEN_VALID", "text", helperPid]);
          tokD = wrongPidThenValid.begin.value?.ok === true ? wrongPidThenValid.begin.value.token : 0;
          if (tokD > 0) {
            wrongPidThenValid.mark = await call(host, "pasteboardMarkProvidedPasteDispatched", [tokD]);
            const pD = call(host, "pasteboardAwaitProvidedRead", [tokD, 4000, 150, 200], 10000);
            // 防御：后续夹具步骤抛错时 pD 不得成为未处理的 rejection（Node 默认会因 unhandledRejection 终止驱动进程）；
            // 先挂 noop catch，正常路径仍由下方 await 取值。
            pD.catch(() => {});
            await sleep(60);
            // 异 pid 读取：最多重试 3 次（剪贴板被别的进程短暂占用时 OpenRetry 会失败），成功打开即计一次拒读。
            let foreignRead = null;
            for (let attempt = 0; attempt < 3; attempt += 1) {
              wrongPidThenValid.foreignAttempts += 1;
              foreignRead = await foreignHelper.request({ op: "readFormats", formats: [13], useHwnd: true }).catch((e) => ({ ok: false, error: String(e?.message ?? e) }));
              if (foreignRead?.ok) break;
              await sleep(60);
            }
            wrongPidThenValid.foreignOpenOk = Boolean(foreignRead?.ok);
            const fr = foreignRead?.results?.[0] ?? null;
            wrongPidThenValid.foreignGotData = foreignRead?.ok ? Boolean(fr?.gotData) : null;
            wrongPidThenValid.foreignText = fr?.gotData ? decodeUtf16Z(b64ToU8(fr.b64)).text : null;
            if (foreignRead?.ok) {
              await sleep(40);
              const validRead = await helper.request({ op: "readFormats", formats: [13], useHwnd: true });
              const vr = validRead?.results?.[0] ?? null;
              wrongPidThenValid.validText = vr?.gotData ? decodeUtf16Z(b64ToU8(vr.b64)).text : null;
              wrongPidThenValid.performed = true;
            }
            wrongPidThenValid.awaitRes = await pD;
          }
        } catch (err) {
          wrongPidThenValid.setupError = String(err?.stack ?? err).slice(0, 400);
        } finally {
          wrongPidThenValid.finish = await safeFinish(host, tokD);
          await foreignHelper?.close().catch(() => {});
        }

        return {
          helperPid,
          undispatched: { begin: beginA, preReadGotData: Boolean(preReadA?.results?.[0]?.gotData), preReadText: preReadTextA, awaitRes: awaitA, finish: finishA, afterText: afterTextA },
          wrongPid: { begin: beginB, mark: markB, readGotData: Boolean(wrongPidRead?.results?.[0]?.gotData), readText: wrongPidText, awaitRes: awaitB, finish: finishB },
          unverifiedThenValid: {
            begin: beginC,
            mark: markC,
            unverifiedGotData: Boolean(unverifiedRead?.results?.[0]?.gotData),
            unverifiedText,
            verifiedGotData: Boolean(verifiedRead?.results?.[0]?.gotData),
            verifiedText,
            awaitRes: awaitC,
            finish: finishC,
          },
          wrongPidThenValid,
        };
      },
      compare(off, reb) {
        const checks = [];
        // 计数口径：门禁一（未派发）在任何计数之前返回，3a 两个计数恒为 0 → 与外部进程无关，继续逐值精确（exact）。
        checks.push(checkEqual("未派发：外部读是否拿到载荷", [off.undispatched.preReadGotData, off.undispatched.preReadText], [reb.undispatched.preReadGotData, reb.undispatched.preReadText]));
        checks.push(
          ...expectBoth(
            "未派发：拒返延迟载荷（未泄露 SECRET_UNDISPATCHED_PAYLOAD）",
            (s) => ({ got: s.undispatched.preReadGotData, text: s.undispatched.preReadText }),
            (v) => v.got === false && v.text !== "SECRET_UNDISPATCHED_PAYLOAD",
            "got:false, no secret leak",
          )(off, reb),
        );
        checks.push(checkEqualPaste("未派发：awaitRead 结构（含 reads / readsBeforeDispatch / error）", off.undispatched.awaitRes, reb.undispatched.awaitRes, {
          refused: "exact",
          unverified: "exact",
          note: "未派发拒返不递增任何计数（门禁一先于全部计数），refusedReads / unverifiedReads 逐值精确",
        }));
        checks.push(
          ...expectBoth(
            "未派发：awaitRead 返 ok:false 且 reads === 0 且 error === \"pasteboard_read_timed_out\"",
            (s) => ({ ok: s.undispatched.awaitRes?.value?.ok, reads: s.undispatched.awaitRes?.value?.reads, error: s.undispatched.awaitRes?.value?.error }),
            (v) => v.ok === false && v.reads === 0 && v.error === "pasteboard_read_timed_out",
            "ok:false, reads===0, error:\"pasteboard_read_timed_out\"",
          )(off, reb),
        );
        checks.push(checkInfo("未派发：readsBeforeDispatch 计数对照（官方 4.0.0 实测未派发拒返时不递增，返回 0）", off.undispatched.awaitRes?.value?.readsBeforeDispatch, reb.undispatched.awaitRes?.value?.readsBeforeDispatch));
        checks.push(checkEqual("未派发：finish 恢复原剪贴板", off.undispatched.afterText, reb.undispatched.afterText));

        // 3b：expectedReaderPid 钉到不存在的 pid → 任何读者都非法、永远没有合法读取。官方仅在至少一次合法读取之后才把
        // 拒读计数拷入 awaitRead 返回包，故此处返回包计数恒为 0（与外部进程是否嗅探无关）→ 逐值精确（exact）。
        checks.push(
          checkEqual(
            "wrongPid：外部读是否拿到载荷 + awaitRead 结构",
            [off.wrongPid.readGotData, off.wrongPid.readText, shapePasteResult(off.wrongPid.awaitRes, { refused: "exact", unverified: "exact" })],
            [reb.wrongPid.readGotData, reb.wrongPid.readText, shapePasteResult(reb.wrongPid.awaitRes, { refused: "exact", unverified: "exact" })],
            "无合法读取时返回包不携带拒读计数（refusedReads / unverifiedReads 逐值精确）",
            { official: pasteCountersInfo(off.wrongPid.awaitRes), rebuilt: pasteCountersInfo(reb.wrongPid.awaitRes) },
          ),
        );
        checks.push(
          ...expectBoth(
            "wrongPid：拒返载荷且 awaitRead 超时（reads === 0）",
            (s) => ({ got: s.wrongPid.readGotData, ok: s.wrongPid.awaitRes?.value?.ok, reads: s.wrongPid.awaitRes?.value?.reads, error: s.wrongPid.awaitRes?.value?.error }),
            (v) => v.got === false && v.ok === false && v.reads === 0 && v.error === "pasteboard_read_timed_out",
            "got:false, ok:false, reads===0, pasteboard_read_timed_out",
          )(off, reb),
        );
        checks.push(
          ...expectBoth(
            "wrongPid：无合法读取 → 返回包 reads / readerPid / refusedReads / unverifiedReads 均为 0（官方仅在合法读取后才拷入计数）",
            (s) => {
              const v = s.wrongPid.awaitRes?.value ?? {};
              return { reads: v.reads, readerPid: v.readerPid, refusedReads: v.refusedReads, unverifiedReads: v.unverifiedReads };
            },
            (v) => v.reads === 0 && v.readerPid === 0 && v.refusedReads === 0 && v.unverifiedReads === 0,
            "reads===0, readerPid===0, refusedReads===0, unverifiedReads===0",
          )(off, reb),
        );

        // 3c：未验证读（OpenClipboard(NULL)）由探针自己触发 → unverifiedReads >= 1 确定性严格断言；
        // refusedReads 在本用例属环境噪声（监听进程随机嗅探）→ 仅类型保真，取值记入 info。
        checks.push(
          checkEqual(
            "unverified→valid：未验证读拒返 + 合法读拿到载荷 + awaitRead 结构（含 unverifiedReads）",
            [off.unverifiedThenValid.unverifiedGotData, off.unverifiedThenValid.verifiedText, shapePasteResult(off.unverifiedThenValid.awaitRes, { unverified: "gt0" })],
            [reb.unverifiedThenValid.unverifiedGotData, reb.unverifiedThenValid.verifiedText, shapePasteResult(reb.unverifiedThenValid.awaitRes, { unverified: "gt0" })],
            "unverifiedReads > 0 确定性；refusedReads 仅类型保真（环境噪声），实际取值见 info",
            { official: pasteCountersInfo(off.unverifiedThenValid.awaitRes), rebuilt: pasteCountersInfo(reb.unverifiedThenValid.awaitRes) },
          ),
        );
        checks.push(
          ...expectBoth(
            "unverified→valid：OpenClipboard(NULL) 拒返且随后合法读成功并上报 unverifiedReads >= 1",
            (s) => ({
              unvGot: s.unverifiedThenValid.unverifiedGotData,
              verText: s.unverifiedThenValid.verifiedText,
              ok: s.unverifiedThenValid.awaitRes?.value?.ok,
              reads: s.unverifiedThenValid.awaitRes?.value?.reads,
              unvReads: s.unverifiedThenValid.awaitRes?.value?.unverifiedReads,
            }),
            (v) => v.unvGot === false && v.verText === "SECRET_UNVERIFIED" && v.ok === true && v.reads >= 1 && v.unvReads >= 1,
            "unvGot:false, verText:\"SECRET_UNVERIFIED\", ok:true, reads>=1, unvReads>=1",
          )(off, reb),
        );

        // 3d：异 pid 读者（探针自己的第二个外部助手进程）被拒并计数，随后合法读成功 → refusedReads >= 1 确定性严格断言。
        const d = (s) => (s && typeof s.wrongPidThenValid === "object" ? s.wrongPidThenValid : null);
        const dReady = (s) => d(s)?.performed === true;
        if (!d(off) && !d(reb)) {
          // 旧版报告回放（无 3d 数据）：不伪造通过，仅记 INFO。
          checks.push(checkInfo("wrongPid→valid：报告不含 3d 数据（探针 v1），未验证", null, null));
        } else {
          const oD = d(off) ?? {};
          const rD = d(reb) ?? {};
          const bothPerformed = oD.performed === true && rD.performed === true;
          const dShape = (x) => [x.foreignOpenOk, x.foreignGotData, x.foreignText, x.validText, shapePasteResult(x.awaitRes, { refused: "gt0" }), shapePasteResult(x.finish)];
          const dInfo = (x) => ({ helper: x.foreignHelper ?? null, attempts: x.foreignAttempts ?? null, setupError: x.setupError ?? null, await: pasteCountersInfo(x.awaitRes) });
          // 两侧夹具都成立才是有效的结构等值比对；任一侧异 pid 读者未能打开剪贴板时只记 INFO（不伪造通过、不误判违约）。
          checks.push(
            bothPerformed
              ? checkEqual(
                  "wrongPid→valid：异 pid 读取结果 + 合法读文本 + awaitRead 结构（refusedReads > 0）+ finish 结构",
                  dShape(oD),
                  dShape(rD),
                  "refusedReads > 0 由探针自己的异 pid 读取保证；实际取值（含监听进程带来的增量）见 info",
                  { official: dInfo(oD), rebuilt: dInfo(rD) },
                )
              : checkInfo("wrongPid→valid：异 pid 读者夹具未成立（记 SKIPPED，不计 PASS/FAIL）", dInfo(oD), dInfo(rD)),
          );
          checks.push(
            ...expectBoth(
              "wrongPid→valid：异 pid 读者被拒返（未泄露 SECRET_WRONG_PID_THEN_VALID）",
              (s) => ({ got: d(s)?.foreignGotData, text: d(s)?.foreignText }),
              (v) => v.got === false && v.text === null,
              "got:false, text:null",
              dReady,
            )(off, reb),
          );
          checks.push(
            ...expectBoth(
              "wrongPid→valid：随后合法读者读到精确载荷 \"SECRET_WRONG_PID_THEN_VALID\"",
              (s) => d(s)?.validText,
              (v) => v === "SECRET_WRONG_PID_THEN_VALID",
              "\"SECRET_WRONG_PID_THEN_VALID\"",
              dReady,
            )(off, reb),
          );
          checks.push(
            ...expectBoth(
              "wrongPid→valid：awaitRead ok===true 且 reads>=1 且 refusedReads>=1 且 readerPid === 外部子进程 PID",
              (s) => {
                const v = d(s)?.awaitRes?.value ?? {};
                return { ok: v.ok, reads: v.reads, refusedReads: v.refusedReads, readerPid: v.readerPid, wantPid: s.helperPid ?? helperPid, error: v.error };
              },
              (v) => v.ok === true && v.reads >= 1 && v.refusedReads >= 1 && v.readerPid === v.wantPid && v.error === null,
              "ok:true, reads>=1, refusedReads>=1, readerPid===helperPid, error:null",
              dReady,
            )(off, reb),
          );
        }
        return checks;
      },
    },

    // ④ 格式与模板对齐 + 错误码矩阵
    {
      id: "S4-formats-cfhtml-and-errors",
      title: "格式与模板对齐（text / md / html 逐字节 CF_HTML 头 / bad unsupported_format / unknown_paste_token / pasteboard_read_timed_out / 非法参数）",
      async run({ host }) {
        const formatCases = [
          { fmt: "text", payload: "Hello W13 你好\nLine2" },
          { fmt: "md", payload: "**Bold** _italic_ 中文\n- item" },
          { fmt: "html", payload: "<p>Hello <b>世界</b> &amp; W13</p>" },
        ];
        const formats = {};
        for (const fc of formatCases) {
          await helper.request({ op: "writeText", text: `PRE_FMT_${fc.fmt}`, useHwnd: true });
          let tok = 0;
          let begin = null;
          let mark = null;
          let readRes = null;
          let awaitRes = null;
          let finish = null;
          try {
            begin = await call(host, "pasteboardBeginProvidedPaste", [fc.payload, fc.fmt, helperPid]);
            tok = begin.value?.ok === true ? begin.value.token : 0;
            if (tok > 0) {
              mark = await call(host, "pasteboardMarkProvidedPasteDispatched", [tok]);
              const p = call(host, "pasteboardAwaitProvidedRead", [tok, 4000, 150, 200], 10000);
              await sleep(80);
              readRes = await helper.request({ op: "readFormats", formats: [13, htmlFmt], useHwnd: true });
              awaitRes = await p;
            }
          } finally {
            finish = await safeFinish(host, tok);
          }
          const rUni = readRes?.results?.[0] ?? null;
          const rHtml = readRes?.results?.[1] ?? null;
          const uniDecoded = rUni?.gotData ? decodeUtf16Z(b64ToU8(rUni.b64)) : null;
          const htmlParsed = rHtml?.gotData ? parseCfHtmlBytes(b64ToU8(rHtml.b64)) : null;
          formats[fc.fmt] = {
            begin,
            mark,
            awaitRes,
            finish,
            availableCount: readRes?.available?.length ?? null,
            hasUnicode: Boolean(rUni?.available),
            hasHtml: Boolean(rHtml?.available),
            unicode: uniDecoded,
            html: htmlParsed,
          };
        }

        // bad 格式 / 未知 token / 无读取超时 / 非法参数矩阵
        const badFormat = await call(host, "pasteboardBeginProvidedPaste", ["hello", "bad", 0]);
        const unknownMark = await call(host, "pasteboardMarkProvidedPasteDispatched", [987654321]);
        const unknownAwait = await call(host, "pasteboardAwaitProvidedRead", [987654321, 100, 0, 0]);
        const unknownFinish = await call(host, "pasteboardFinishProvidedPaste", [987654321]);

        // 无读取超时：传 expectedReaderPid=helperPid（而本用例不让 helper 读），避免虚拟机 Parallels 剪贴板同步进程
        // prl_cc.exe 在 250ms 内抢读导致偶发 ok:true（真机实测），同时仍真实触发 pasteboard_read_timed_out。
        let tokTo = 0;
        let beginTo = null;
        let markTo = null;
        let awaitTo = null;
        let finishTo = null;
        try {
          beginTo = await call(host, "pasteboardBeginProvidedPaste", ["NO_READ_TIMEOUT", "text", helperPid]);
          tokTo = beginTo.value?.ok === true ? beginTo.value.token : 0;
          if (tokTo > 0) {
            markTo = await call(host, "pasteboardMarkProvidedPasteDispatched", [tokTo]);
            awaitTo = await call(host, "pasteboardAwaitProvidedRead", [tokTo, 250, 50, 50], 10000);
          }
        } finally {
          finishTo = await safeFinish(host, tokTo);
        }

        const invalidArgs = await runHostScenario(
          host,
          "callMatrix",
          {
            calls: [
              { id: "begin:no-args", method: "pasteboardBeginProvidedPaste", args: [] },
              { id: "begin:num-text", method: "pasteboardBeginProvidedPaste", args: [123, "text", 0] },
              { id: "begin:num-format", method: "pasteboardBeginProvidedPaste", args: ["hi", 123, 0] },
              { id: "begin:bad-pid-type", method: "pasteboardBeginProvidedPaste", args: ["hi", "text", "not-a-pid"] },
              { id: "mark:no-args", method: "pasteboardMarkProvidedPasteDispatched", args: [] },
              { id: "mark:str-token", method: "pasteboardMarkProvidedPasteDispatched", args: ["1"] },
              { id: "await:no-args", method: "pasteboardAwaitProvidedRead", args: [] },
              { id: "await:str-token", method: "pasteboardAwaitProvidedRead", args: ["1", 100] },
              { id: "finish:no-args", method: "pasteboardFinishProvidedPaste", args: [] },
              { id: "finish:str-token", method: "pasteboardFinishProvidedPaste", args: ["1"] },
            ],
          },
          opTimeoutMs,
        );

        // 若某个非法参数用例（如 begin:bad-pid-type）被官方宽容接受并签发了 token，及时 finish 避免泄露剪贴板占用
        for (const it of invalidArgs.items ?? []) {
          if (it.method === "pasteboardBeginProvidedPaste" && it.value?.ok === true && it.value.token > 0) {
            await safeFinish(host, it.value.token);
          }
        }

        return {
          formats,
          badFormat,
          unknown: { mark: unknownMark, await: unknownAwait, finish: unknownFinish },
          timeout: { begin: beginTo, mark: markTo, awaitRes: awaitTo, finish: finishTo },
          invalidArgs: invalidArgs.items,
        };
      },
      compare(off, reb) {
        const checks = [];
        for (const fmt of ["text", "md", "html"]) {
          const o = off.formats[fmt];
          const r = reb.formats[fmt];
          // r3 真机假红现场（x64 首跑 md、arm64 首跑 html、arm64 rerun md+html、x64 rerun html）：常驻监听进程在某一侧的
          // awaitRead 窗口内嗅探 → 该侧 refusedReads = 2、另一侧 = 0。这里 refusedReads / unverifiedReads 仅类型保真。
          checks.push(checkEqualPaste(`format="${fmt}": begin/mark/await/finish 结构`, [o.begin, o.mark, o.awaitRes, o.finish], [r.begin, r.mark, r.awaitRes, r.finish], {
            note: "refusedReads / unverifiedReads 仅类型保真（常驻剪贴板监听进程随机嗅探属环境噪声），实际取值见 info[2]",
          }));
          checks.push(checkEqual(`format="${fmt}": 剪贴板可用格式槽（CF_UNICODETEXT / CF_HTML）`, { hasUnicode: o.hasUnicode, hasHtml: o.hasHtml }, { hasUnicode: r.hasUnicode, hasHtml: r.hasHtml }));
          checks.push(checkEqual(`format="${fmt}": CF_UNICODETEXT 逐字节内容 sha256 与文本`, o.unicode ? { text: o.unicode.text, sha256Content: o.unicode.sha256Content, contentBytes: o.unicode.contentBytes } : null, r.unicode ? { text: r.unicode.text, sha256Content: r.unicode.sha256Content, contentBytes: r.unicode.contentBytes } : null));
          checks.push(checkEqual(`format="${fmt}": CF_HTML 逐字节内容 sha256 与头部解析`, o.html, r.html));
        }
        // html 专项硬断言：精确偏移 + 无 <html><body> 包装
        checks.push(
          ...expectBoth(
            "format=\"html\": CF_HTML 含 Version:0.9 / StartHTML / EndHTML / StartFragment / EndFragment 精确偏移且不含 <html><body>",
            (s) => s.formats?.html?.html,
            (h) => Boolean(h && h.offsetsExact === true && h.hasHtmlWrapper === false && h.fragSlice === "<p>Hello <b>世界</b> &amp; W13</p>"),
            "offsetsExact===true, hasHtmlWrapper===false, exact fragment",
          )(off, reb),
        );
        checks.push(checkEqual("format=\"bad\": 返回结构与同步/异步口径", shapePasteResult(off.badFormat), shapePasteResult(reb.badFormat)));
        checks.push(
          ...expectBoth(
            "format=\"bad\": 返回 error === \"unsupported_format\"",
            (s) => ({ ok: s.badFormat?.value?.ok, error: s.badFormat?.value?.error }),
            (v) => v.ok === false && v.error === "unsupported_format",
            "ok:false, error:\"unsupported_format\"",
          )(off, reb),
        );
        for (const k of ["mark", "await", "finish"]) {
          checks.push(checkEqual(`未知 token (${k}) 结构`, shapePasteResult(off.unknown[k]), shapePasteResult(reb.unknown[k])));
        }
        // 官方 4.0.0 实测语义：未知 token 时 mark 同步返 false、finish 幂等 Promise 返 true、await 返 error:"unknown_paste_token"
        checks.push(
          ...expectBoth(
            "未知 token (mark) → 同步返回 false",
            (s) => ({ kind: s.unknown?.mark?.kind, value: s.unknown?.mark?.value }),
            (v) => v.kind === "sync_return" && v.value === false,
            "sync_return: false",
          )(off, reb),
        );
        checks.push(
          ...expectBoth(
            "未知 token (await) → error === \"unknown_paste_token\"",
            (s) => ({ ok: s.unknown?.await?.value?.ok, error: s.unknown?.await?.value?.error }),
            (v) => v.ok === false && v.error === "unknown_paste_token",
            "ok:false, error:\"unknown_paste_token\"",
          )(off, reb),
        );
        checks.push(
          ...expectBoth(
            "未知 token (finish) → 幂等返回 true",
            (s) => ({ kind: s.unknown?.finish?.kind, value: s.unknown?.finish?.value }),
            (v) => v.kind === "promise_resolved" && v.value === true,
            "promise_resolved: true",
          )(off, reb),
        );
        checks.push(checkEqualPaste("无读取超时 awaitRead 结构", off.timeout.awaitRes, reb.timeout.awaitRes, {
          note: "refusedReads / unverifiedReads 仅类型保真（环境噪声），实际取值见 info",
        }));
        checks.push(
          ...expectBoth(
            "无读取超时 → error === \"pasteboard_read_timed_out\"",
            (s) => ({ ok: s.timeout?.awaitRes?.value?.ok, error: s.timeout?.awaitRes?.value?.error }),
            (v) => v.ok === false && v.error === "pasteboard_read_timed_out",
            "ok:false, error:\"pasteboard_read_timed_out\"",
          )(off, reb),
        );
        const byId = (arr) => new Map((arr ?? []).map((x) => [x.id, x]));
        const mo = byId(off.invalidArgs);
        const mr = byId(reb.invalidArgs);
        for (const [id, o] of mo) {
          checks.push(checkEqual(`非法参数 ${id}`, shapePasteResult(o), shapePasteResult(mr.get(id))));
        }
        return checks;
      },
    },

    // ⑤ 异步剪贴板基础矩阵 + 外部持锁 unavailable + 10 路并发读写
    {
      id: "S5-async-clipboard-concurrency",
      title: "异步剪贴板基础/超限/非法参数 + 外部持锁 unavailable + 10 路并发读写（5 态错误码集合 + 5ms 心跳）",
      async run({ host }) {
        // 5a: 基础往返 + 超限 too_large (0x800001 UTF-16 chars) + 非法参数
        const matrix = await runHostScenario(
          host,
          "callMatrix",
          {
            calls: [
              { id: "write:empty", method: "writeClipboardTextAsync", args: [""] },
              { id: "read:after-empty", method: "readClipboardTextAsync", args: [] },
              { id: "write:ascii", method: "writeClipboardTextAsync", args: ["hello-w13-ascii"] },
              { id: "read:after-ascii", method: "readClipboardTextAsync", args: [] },
              { id: "write:unicode", method: "writeClipboardTextAsync", args: ["Drora 剪贴板 🚀\r\n第二行"] },
              { id: "read:after-unicode", method: "readClipboardTextAsync", args: [] },
              { id: "write:oversize-too-large", method: "writeClipboardTextAsync", oversizeChars: 0x800001 },
              { id: "write:no-args", method: "writeClipboardTextAsync", args: [] },
              { id: "write:num-arg", method: "writeClipboardTextAsync", args: [12345] },
              { id: "read:extra-arg", method: "readClipboardTextAsync", args: ["ignored-or-err"] },
            ],
          },
          opTimeoutMs,
        );

        // 5b: 外部进程持剪贴板锁 400ms（超过 8×10ms 重试窗口），测试 unavailable 错误码
        const lockRes = await helper.request({ op: "holdOpen", holdMs: 400 }, 5000);
        let whileLockedRead = null;
        let whileLockedWrite = null;
        if (lockRes?.ok) {
          whileLockedRead = await call(host, "readClipboardTextAsync", [], 5000);
          whileLockedWrite = await call(host, "writeClipboardTextAsync", ["blocked-by-lock"], 5000);
          // 等外部锁彻底释放
          await sleep(450);
        }

        // 5c: 10 路并发读写 × 2 轮
        const concurrent = await runHostScenario(host, "concurrentClip", { rounds: 2 }, opTimeoutMs);
        return { matrix: matrix.items, whileLockedRead, whileLockedWrite, concurrent };
      },
      compare(off, reb) {
        const checks = [];
        const byId = (arr) => new Map((arr ?? []).map((x) => [x.id, x]));
        const mo = byId(off.matrix);
        const mr = byId(reb.matrix);
        for (const [id, o] of mo) {
          checks.push(checkEqual(`matrix ${id}`, shapeClipResult(o), shapeClipResult(mr.get(id))));
        }
        checks.push(
          ...expectBoth(
            "write:oversize-too-large → error === \"too_large\"",
            (s) => byId(s.matrix).get("write:oversize-too-large")?.value,
            (v) => Boolean(v && v.ok === false && v.error === "too_large"),
            "ok:false, error:\"too_large\"",
          )(off, reb),
        );
        checks.push(checkEqual("外部持锁期间 readClipboardTextAsync 结构", shapeClipResult(off.whileLockedRead), shapeClipResult(reb.whileLockedRead)));
        checks.push(checkEqual("外部持锁期间 writeClipboardTextAsync 结构", shapeClipResult(off.whileLockedWrite), shapeClipResult(reb.whileLockedWrite)));

        // 10 路并发校验：不崩溃、不抛异常、全部落入 ok:true 或 5 态错误码、事后回读为写入集之一、主线程不阻塞
        const summarizeConc = (s) => {
          const allCalls = (s.concurrent?.runs ?? []).flatMap((r) => r.calls);
          const errors = allCalls
            .filter((c) => c.value && c.value.ok === false)
            .map((c) => c.value.error);
          const invalidErrors = errors.filter((e) => !CLIPBOARD_FIVE_ERRORS.has(e));
          const badKinds = allCalls.filter((c) => c.kind !== "promise_resolved").map((c) => `${c.op}:${c.kind}`);
          const okCount = allCalls.filter((c) => c.value?.ok === true).length;
          const postValid = (s.concurrent?.runs ?? []).every((r) => r.postRead?.value?.ok === true && r.writes.includes(r.postRead.value.text));
          const maxSyncMs = Math.max(0, ...allCalls.map((c) => c.syncMs ?? 0));
          const maxLagMs = Math.max(0, ...(s.concurrent?.runs ?? []).map((r) => r.heartbeat?.maxLagMs ?? 0));
          const minSamples = Math.min(...(s.concurrent?.runs ?? []).map((r) => r.heartbeat?.samples ?? 0));
          return { total: allCalls.length, okCount, errors: [...new Set(errors)].sort(), invalidErrors, badKinds, postValid, maxSyncMs: round1(maxSyncMs), maxLagMs: round1(maxLagMs), minSamples };
        };
        const co = summarizeConc(off);
        const cr = summarizeConc(reb);
        checks.push(
          ...expectBoth(
            "10 路并发×2 轮：全部 Promise 落定、无异常、错误码全部属于 5 态（busy/unavailable/too_large/invalid_data/write_failed）",
            summarizeConc,
            (v) => v.total === 20 && v.badKinds.length === 0 && v.invalidErrors.length === 0 && v.okCount >= 1,
            "total=20, badKinds=[], invalidErrors=[], okCount>=1",
          )(off, reb),
        );
        checks.push(
          ...expectBoth(
            "10 路并发结束后回读文本属于本轮写入集（无撕裂/乱码）",
            (s) => summarizeConc(s).postValid,
            (v) => v === true,
            "true",
          )(off, reb),
        );
        checks.push(
          ...expectBoth(
            "10 路并发期间主线程同步占用 ≤ 50ms 且心跳样本 ≥ 3（异步 Worker 不卡事件循环）",
            (s) => ({ maxSyncMs: summarizeConc(s).maxSyncMs, minSamples: summarizeConc(s).minSamples }),
            (v) => v.maxSyncMs <= 50 && v.minSamples >= 3,
            "maxSyncMs<=50, minSamples>=3",
          )(off, reb),
        );
        checks.push(checkInfo("10 路并发摘要对照（okCount / errors / maxSyncMs / maxLagMs）", co, cr));
        return checks;
      },
    },
  ];
}

// =============================================================================
// CLI 入口与本地 --selftest
// =============================================================================

function parseCliArgs(argv) {
  const opts = { orig: undefined, rebuilt: undefined, electron: undefined, out: undefined, only: undefined, opTimeoutMs: 25000, selftest: false, worker: false, addon: undefined };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--orig") opts.orig = argv[++i];
    else if (a === "--rebuilt") opts.rebuilt = argv[++i];
    else if (a === "--electron") opts.electron = argv[++i];
    else if (a === "--out") opts.out = argv[++i];
    else if (a === "--only") opts.only = argv[++i];
    else if (a === "--op-timeout-ms") opts.opTimeoutMs = Number(argv[++i]);
    else if (a === "--selftest") opts.selftest = true;
    else if (a === "--worker") {
      opts.worker = true;
      if (argv[i + 1] && !argv[i + 1].startsWith("--")) opts.addon = argv[++i];
    } else if (a === "--addon") opts.addon = argv[++i];
    else if (a === "-h" || a === "--help") {
      console.log(
        "用法: probe-win-clipboard-multiformat.mjs --orig <官方.node> --rebuilt <我方.node> --electron <ZCode.exe> --out <report.json> [--only <regex>] [--op-timeout-ms 25000] | --selftest",
      );
      process.exit(0);
    } else {
      console.error(`未知参数: ${a}`);
      process.exit(2);
    }
  }
  return opts;
}

function runSelftest() {
  const assert = (cond, msg) => {
    if (!cond) throw new Error(`SELFTEST FAIL: ${msg}`);
    console.log(`PASS ${msg}`);
  };
  // 1. CF_HTML 精确模板校验（含多字节 UTF-8 中文）
  const frag = "<p>Hello <b>世界</b></p>";
  const headerTpl = (sh, eh, sf, ef) =>
    `Version:0.9\r\nStartHTML:${String(sh).padStart(10, "0")}\r\nEndHTML:${String(eh).padStart(10, "0")}\r\nStartFragment:${String(sf).padStart(10, "0")}\r\nEndFragment:${String(ef).padStart(10, "0")}\r\n`;
  const hLen = Buffer.byteLength(headerTpl(0, 0, 0, 0), "utf8");
  const startMarker = "<!--StartFragment-->";
  const endMarker = "<!--EndFragment-->";
  const sf = hLen + Buffer.byteLength(startMarker, "utf8");
  const ef = sf + Buffer.byteLength(frag, "utf8");
  const eh = ef + Buffer.byteLength(endMarker, "utf8");
  const cfHtmlBuf = Buffer.from(`${headerTpl(hLen, eh, sf, ef)}${startMarker}${frag}${endMarker}\0`, "utf8");
  const parsed = parseCfHtmlBytes(cfHtmlBuf);
  assert(parsed.offsetsExact === true, "parseCfHtmlBytes valid UTF-8 template exact");
  assert(parsed.hasHtmlWrapper === false, "parseCfHtmlBytes no <html><body> wrapper");
  assert(parsed.fragSlice === frag, "parseCfHtmlBytes exact fragment slice");

  // 2. 检出非法 <html><body> 包装与错偏移
  const badWrapper = Buffer.from(`${headerTpl(hLen, eh + 13, sf, ef)}<html><body>${startMarker}${frag}${endMarker}</body></html>\0`, "utf8");
  const parsedBad = parseCfHtmlBytes(badWrapper);
  assert(parsedBad.hasHtmlWrapper === true && parsedBad.offsetsExact === false, "parseCfHtmlBytes detects wrapper and bad offsets");

  // 3. UTF-16LE NUL 解码与多格式对比器
  const u16 = Buffer.from("Hi 中文\0\0", "utf16le");
  const dec = decodeUtf16Z(u16);
  assert(dec.text === "Hi 中文" && dec.hasNul === true, "decodeUtf16Z truncates at first NUL");

  const customBytes = Buffer.from([0xde, 0xad, 0x00, 0xff]);
  const emfBytes = Buffer.from([0x01, 0x00, 0x00, 0x00, 0x6c, 0x00, 0x00, 0x00]);
  const seeded = {
    unicode: { fmt: 13, b64: u16.toString("base64") },
    html: { fmt: 49356, b64: cfHtmlBuf.toString("base64") },
    emf: { fmt: 14, b64: emfBytes.toString("base64") },
    custom: { fmt: 49999, b64: customBytes.toString("base64") },
  };
  const okRestore = compareMultiFormatRestore(seeded, {
    items: [
      { fmt: 13, b64: Buffer.concat([u16, Buffer.from([0, 0])]).toString("base64") },
      { fmt: 49356, b64: cfHtmlBuf.toString("base64") },
      { fmt: 14, b64: emfBytes.toString("base64") },
      { fmt: 49999, b64: customBytes.toString("base64") },
    ],
  });
  assert(okRestore.allExact === true, "compareMultiFormatRestore passes on 4-format lossless match");
  const badRestore = compareMultiFormatRestore(seeded, {
    items: [
      { fmt: 13, b64: u16.toString("base64") },
      { fmt: 49356, b64: cfHtmlBuf.toString("base64") },
      { fmt: 14, b64: Buffer.from([0x01, 0x00, 0x00, 0x00, 0x6c, 0x00, 0x00, 0x01]).toString("base64") },
      { fmt: 49999, b64: customBytes.toString("base64") },
    ],
  });
  assert(badRestore.allExact === false && badRestore.formats.emf.match === false, "compareMultiFormatRestore detects 1-byte EMF corruption");

  // 4. 拒读计数口径（W12+W13 r3 真机假红回归）：复刻 r3 落盘里的 awaitRead 返回包——一侧 refusedReads=0、另一侧=2。
  const packet = (refusedReads, unverifiedReads = 0) => ({
    kind: "promise_resolved",
    settledWithinTick: false,
    errorName: null,
    errorMessage: null,
    value: { ok: true, reads: 1, readsBeforeDispatch: 0, holdMs: 318, readerPid: 2220, refusedReads, unverifiedReads, error: null },
  });
  const regularA = shapePasteResult(packet(0));
  const regularB = shapePasteResult(packet(2));
  assert(regularA.refusedReadsType === "number" && regularB.refusedReadsType === "number", "shapePasteResult regular mode keeps refusedReadsType==='number'");
  assert(!("refusedReadsGt0" in regularA) && !("refusedReadsExact" in regularA), "shapePasteResult regular mode emits no boolean/exact refusedReads key");
  assert(same(regularA, regularB), "regular mode: refusedReads 0 vs 2 (prl_cc noise) compares EQUAL");
  assert(!same(shapePasteResult(packet(0), { refused: "gt0" }), shapePasteResult(packet(2), { refused: "gt0" })), "gt0 mode still distinguishes refusedReads 0 vs 2");
  assert(!same(shapePasteResult(packet(0), { refused: "exact" }), shapePasteResult(packet(2), { refused: "exact" })), "exact mode still distinguishes refusedReads 0 vs 2");
  assert(same(shapePasteResult(packet(0), { refused: "exact" }), shapePasteResult(packet(0), { refused: "exact" })), "exact mode: 0 vs 0 EQUAL (wrongPid no-legit-read packet)");
  assert(
    same(shapePasteResult(packet(1), { refused: "gt0" }), shapePasteResult(packet(3), { refused: "gt0" })),
    "gt0 mode: 1 vs 3 EQUAL (deterministic foreign-pid read plus listener noise)",
  );
  // 类型保真不得吞掉真实漂移：缺键、非 number、键集变化仍判不等
  const nonNumber = packet(0);
  nonNumber.value.refusedReads = undefined;
  assert(!same(shapePasteResult(packet(0)), shapePasteResult(nonNumber)), "regular mode: number vs undefined refusedReads DIFFERS");
  const missingKey = packet(0);
  delete missingKey.value.refusedReads;
  assert(!same(shapePasteResult(packet(0)), shapePasteResult(missingKey)), "regular mode: missing refusedReads key DIFFERS (key set exact)");
  const okFlip = packet(0);
  okFlip.value.ok = false;
  okFlip.value.error = "pasteboard_read_timed_out";
  assert(!same(shapePasteResult(packet(0)), shapePasteResult(okFlip)), "regular mode: ok/error drift still DIFFERS");
  const unvA = packet(0, 0);
  const unvB = packet(0, 1);
  assert(same(shapePasteResult(unvA), shapePasteResult(unvB)), "regular mode: unverifiedReads 0 vs 1 compares EQUAL (type only)");
  assert(!same(shapePasteResult(unvA, { unverified: "gt0" }), shapePasteResult(unvB, { unverified: "gt0" })), "gt0 mode still distinguishes unverifiedReads 0 vs 1");
  assert(pasteCountersInfo(packet(2)).refusedReads === 2 && pasteCountersInfo({ value: true }) === null, "pasteCountersInfo reports raw counters and null for non-packets");
  // S1 首个合法读者判据：助手为唯一读者时必须等于助手 pid；出现额外合法读者时只要求正整数 pid
  const s1Ok = (v) => v.ok === true && typeof v.reads === "number" && v.reads >= 1 && Number.isInteger(v.readerPid) && v.readerPid > 0 && (v.reads > 1 || v.readerPid === v.wantPid);
  assert(s1Ok({ ok: true, reads: 1, readerPid: 2220, wantPid: 2220 }), "S1 readerPid: sole reader must equal helper pid");
  assert(!s1Ok({ ok: true, reads: 1, readerPid: 4242, wantPid: 2220 }), "S1 readerPid: sole reader with foreign pid is rejected");
  assert(s1Ok({ ok: true, reads: 2, readerPid: 4242, wantPid: 2220 }), "S1 readerPid: extra legit reader (reads>1) only needs positive pid");
  assert(!s1Ok({ ok: true, reads: 2, readerPid: 0, wantPid: 2220 }), "S1 readerPid: zero readerPid is rejected even with extra readers");
  console.log("SELFTEST OK");
}

async function runMain(opts) {
  if (!opts.rebuilt) {
    console.error("缺少必填参数 --rebuilt <我方 ax_native_win.node>");
    process.exit(2);
  }
  const origPath = opts.orig ? path.resolve(opts.orig) : null;
  const rebuiltPath = path.resolve(opts.rebuilt);
  const electronPath = opts.electron ? path.resolve(opts.electron) : process.execPath;
  const mode = origPath ? "diff" : "single";
  const startedAt = new Date().toISOString();

  const helper = new WinClipboardHelper();
  await helper.start();
  let backupSnapshot = null;
  let restoreOutcome = null;
  const sides = [];
  const rows = [];

  try {
    backupSnapshot = await helper.request({ op: "snapshot" });
    const scenariosAll = buildScenarios({ helper, opTimeoutMs: opts.opTimeoutMs });
    const only = opts.only ? new RegExp(opts.only, "i") : null;
    const scenarios = scenariosAll.filter((s) => !only || only.test(s.id));
    if (scenarios.length === 0) {
      console.error(`--only 没有匹配到任何场景: ${opts.only}`);
      process.exit(2);
    }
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
      if (reb.setupFailed || off?.setupFailed || reb.error || off?.error) {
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
      rows.push({ id: sc.id, title: sc.title, status, reason, checks, official: off, rebuilt: reb });
    }
  } finally {
    // 无论成功或失败，先关闭双端宿主再恢复用户原剪贴板
    for (const { host } of sides) await host.close().catch(() => {});
    if (backupSnapshot?.ok) {
      restoreOutcome = await helper.request({ op: "restore", items: backupSnapshot.items ?? [] }).catch((e) => ({ ok: false, error: String(e) }));
    }
    await helper.close().catch(() => {});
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
  summary.aligned = summary.checksFail === 0 && summary.checksPass > 0 && summary.setupFailed === 0;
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
      clipboardHelper: helper.info,
      backupFormats: backupSnapshot?.ok ? (backupSnapshot.items ?? []).map((x) => ({ fmt: x.fmt, name: x.name, size: x.size })) : null,
      restoreOutcome,
    },
    summary,
    scenarios: rows,
  };

  if (opts.out) {
    const outPath = path.resolve(opts.out);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  }

  console.log(`\n=== W13 ${PROBE} (${mode.toUpperCase()}) ===`);
  console.log(`electron : ${electronPath}`);
  if (origPath) console.log(`official : ${origPath}`);
  console.log(`rebuilt  : ${rebuiltPath}`);
  console.log(`restore  : ${JSON.stringify(restoreOutcome)}`);
  for (const r of rows) {
    console.log(`${r.status.padEnd(12)} ${r.id}`);
    for (const c of r.checks ?? []) {
      if (c.status === "FAIL" || c.status === "OFFICIAL_BASELINE_VIOLATION") {
        const tag = c.status === "OFFICIAL_BASELINE_VIOLATION" ? "OFFICIAL≠" : "FAIL     ";
        console.log(`  ${tag} ${c.id} :: official=${JSON.stringify(c.official)?.slice(0, 140)} rebuilt=${JSON.stringify(c.rebuilt)?.slice(0, 140)}`);
      }
    }
    if (r.reason) console.log(`  reason: ${r.reason}`);
  }
  console.log(
    `\n汇总: ${summary.pass} PASS, ${summary.fail} FAIL, ${summary.skipped} SKIPPED, ${summary.setupFailed} SETUP_FAILED; ` +
      `checks ${summary.checksPass}/${summary.checksTotal} PASS (${summary.checksFail} FAIL, ${summary.officialBaselineViolations} 官方基线违反); aligned=${summary.aligned}`,
  );
  if (opts.out) console.log(`JSON 报告已写入: ${path.resolve(opts.out)}`);
  if (summary.setupFailed > 0 || summary.checksFail > 0 || summary.officialBaselineViolations > 0) process.exit(1);
  if (!summary.verified) process.exit(2);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === SELF_PATH;
if (isMain) {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.worker) {
    runProbeWorker({ addonPath: opts.addon, probe: PROBE, scenarios: CLIPBOARD_WORKER_SCENARIOS }).catch((err) => {
      console.error(err?.stack ?? err);
      process.exit(1);
    });
  } else if (opts.selftest) {
    runSelftest();
  } else {
    runMain(opts).catch((err) => {
      console.error(err?.stack ?? err);
      process.exit(1);
    });
  }
}
