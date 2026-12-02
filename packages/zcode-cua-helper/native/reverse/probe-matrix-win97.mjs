#!/usr/bin/env node
/**
 * Windows CUA 原生插件 97 导出全量逐函数行为对照矩阵（probe-matrix-win97.mjs）。
 *
 * 依托 parity/win-parity-engine.mjs（双独立 ELECTRON_RUN_AS_NODE=1 隔离宿主进程），
 * 覆盖 tools/ax-native-expected-win.txt 中的全部 97 个导出函数：
 *   - --mode=diff --orig <官方.node> --rebuilt <我方.node>：
 *       在两个完全隔离的 Electron 进程中分别驱动官方与我方 addon，逐函数比对同步/异步
 *       返回形态、参数校验 TypeError 逐字文案、返回值结构/错误码，输出逐函数 JSON 与
 *       人类可读对照表（标注每个函数所属里程碑 W10–W16，方便每批验收追踪 DIFF 收敛到 0）。
 *   - --mode=single --rebuilt <我方.node>：
 *       无官方参照时（如托管 ARM64 CI），对全部 97 个导出执行单边契约断言与返回形态校验。
 *
 * 用法：
 *   node probe-matrix-win97.mjs --mode=diff --orig <official.node> --rebuilt <rebuilt.node> [--out report.json] [--electron <exe>] [--filter <regex>] [--no-fail]
 *   node probe-matrix-win97.mjs --mode=single --rebuilt <rebuilt.node> [--out report.json] [--electron <exe>]
 *   node probe-matrix-win97.mjs --check-catalog   # 离线校验 97 函数清单与 ax-native-expected-win.txt 一致性
 */

import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import {
  WinParityEngine,
  compareCallResults,
  summarizeCallResult,
  resolveElectronHost,
  deserValue,
} from "./parity/win-parity-engine.mjs";

const SELF_DIR = path.dirname(fileURLToPath(import.meta.url));
const EXPECTED_WIN_PATH = path.resolve(SELF_DIR, "../../tools/ax-native-expected-win.txt");

const VOLATILE_WINDOW_KEYS = new Set([
  "pid",
  "tid",
  "ownerPid",
  "windowId",
  "window_id",
  "bounds",
  "title",
  "layer",
  "producer_id",
  "window_generation",
  "process_start_time",
  "focused_input_window_id",
  "menu_foreground_host_window_id",
  "active",
  "focus",
  "capture",
  "menu_owner",
  "input",
  "ownerActive",
  "ownerName",
  "ownerBundleId",
  "bundle_id",
  "name",
  "aumid",
  "target_path",
  "id",
  "scale_factor",
]);

const VOLATILE_SCENE_KEYS = new Set([
  "mutation_sequence",
  "external_input_sequence",
  "input_monitor_counters",
  "producer_id",
  "process_start_time",
  "window_generation",
  "foreground_root_window_id",
  "root_window_id",
  "active",
  "focus",
  "input",
  "root_input",
  "input_roots",
  "surfaces",
  "decorative",
  "decorative_summaries",
  "filtered",
  "independent_candidates",
]);

const VOLATILE_GHOST_KEYS = new Set([
  "x",
  "y",
  "displayGeneration",
  "idleAlpha",
  "occlusionAlpha",
  "feedbackAlpha",
  "occlusionUncertainMisses",
  "screenIdx",
]);

/**
 * 全部 97 个 Win32 导出函数的完整测试规范（与 ax-native-expected-win.txt 严格 1:1）。
 * 每项定义：
 *   - name: 导出函数名
 *   - milestone: 归属里程碑阶段（W10..W16）
 *   - cases: 至少 1 个真实调用用例（{ label, args, fresh?, compare?, singleExpect? }）
 *     - singleExpect: --mode=single 下的单边契约断言：{ kind?, errorName?, errorContains?, check?(val, res) }
 */
export const WIN97_SPECS = [
  // =========================================================================
  // W10 — 基础查询 / 窗口管理 / 激活 / 应用枚举基线（16 项）
  // =========================================================================
  {
    name: "displays",
    milestone: "W10",
    cases: [
      {
        label: "default",
        args: [],
        compare: { shapeOnlyArray: true, volatileKeys: VOLATILE_WINDOW_KEYS },
        singleExpect: { kind: "sync_return", check: (v) => Array.isArray(v) },
      },
    ],
  },
  {
    name: "cursorPoint",
    milestone: "W10",
    cases: [
      {
        label: "default",
        args: [],
        compare: { compareMode: "keys_only" },
        singleExpect: {
          kind: "sync_return",
          check: (v) => v && typeof v.x === "number" && typeof v.y === "number",
        },
      },
    ],
  },
  {
    name: "listApplications",
    milestone: "W10",
    cases: [
      {
        label: "default",
        args: [],
        compare: { shapeOnlyArray: true, volatileKeys: VOLATILE_WINDOW_KEYS },
        singleExpect: { kind: "sync_return", check: (v) => Array.isArray(v) },
      },
    ],
  },
  {
    name: "listWindows",
    milestone: "W10",
    cases: [
      {
        label: "bogus-pid",
        args: [999999999],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => Array.isArray(v) },
      },
    ],
  },
  {
    name: "listInstalledApplicationsAsync",
    milestone: "W10",
    cases: [
      {
        label: "default",
        args: [],
        asyncCapMs: 15000,
        compare: { shapeOnlyArray: true, volatileKeys: VOLATILE_WINDOW_KEYS },
        singleExpect: { kind: "promise_resolved", check: (v) => Array.isArray(v) },
      },
    ],
  },
  {
    name: "launchApplicationAsync",
    milestone: "W10",
    cases: [
      {
        label: "all-null",
        args: [null, null, null],
        compare: {},
        singleExpect: { kind: "promise_resolved" },
      },
      {
        label: "nonexistent-path",
        args: [null, "C:\\nonexistent\\drora-probe-97.exe", null],
        compare: {},
        singleExpect: { kind: "promise_resolved" },
      },
    ],
  },
  {
    name: "activateApplication",
    milestone: "W10",
    cases: [
      {
        label: "bogus-pid",
        args: [999999999],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => typeof v === "boolean" },
      },
      {
        label: "bad-arg",
        args: ["x"],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
    ],
  },
  {
    name: "activateApplicationByAumid",
    milestone: "W10",
    cases: [
      {
        label: "bogus-aumid",
        args: ["Drora.Nonexistent.App!Id"],
        compare: {},
        // 修复：官方 4.0.0 与 app_launch_win.cc:406-425 失败返回 null、成功返回对象，非布尔值。
        singleExpect: { kind: "sync_return", check: (v) => v === null },
      },
    ],
  },
  {
    name: "activateWindow",
    milestone: "W10",
    cases: [
      {
        label: "zeros",
        args: [0, "", 0],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => typeof v === "boolean" },
      },
      {
        label: "wrong-types",
        args: ["a", "b", "c"],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
    ],
  },
  {
    name: "applicationInfoByAumid",
    milestone: "W10",
    cases: [
      {
        label: "bad-arg",
        args: [42],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "applicationInfoByAumid(aumid) expects a string",
        },
      },
      {
        label: "bogus-aumid",
        args: ["Drora.Nonexistent.App!Id"],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => v === null },
      },
    ],
  },
  {
    name: "restoreForegroundWindow",
    milestone: "W10",
    cases: [
      {
        label: "bogus-hwnd",
        args: [999999123, 999999124],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => typeof v === "boolean" },
      },
    ],
  },
  {
    name: "getForegroundRootWindowId",
    milestone: "W10",
    cases: [
      {
        label: "default",
        args: [],
        compare: { compareMode: "type_only" },
        singleExpect: {
          kind: "sync_return",
          check: (v) => v === null || typeof v === "number",
        },
      },
    ],
  },
  {
    name: "getDispatchWindowId",
    milestone: "W10",
    cases: [
      {
        label: "bogus-ref",
        args: ["rt:999999:1-2-3"],
        compare: {},
        singleExpect: {
          kind: "sync_return",
          check: (v) => v === null || v === 0 || typeof v === "number",
        },
      },
    ],
  },
  {
    name: "preventActivation",
    milestone: "W10",
    cases: [
      {
        label: "default",
        args: [],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => typeof v === "boolean" },
      },
    ],
  },
  {
    name: "reenableActivation",
    milestone: "W10",
    cases: [
      {
        label: "default",
        args: [],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => typeof v === "boolean" },
      },
    ],
  },
  {
    name: "isFocusStealPrevented",
    milestone: "W10",
    cases: [
      {
        label: "default",
        args: [],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => typeof v === "boolean" },
      },
    ],
  },

  // =========================================================================
  // W11 — 启动态 COM/Session/DPI/Integrity 底座与元素缓存（15 项）
  // =========================================================================
  {
    name: "isTrusted",
    milestone: "W11",
    cases: [
      {
        label: "default",
        args: [],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => typeof v === "boolean" },
      },
    ],
  },
  {
    name: "probeAccessibility",
    milestone: "W11",
    cases: [
      {
        label: "default",
        args: [],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => typeof v === "boolean" },
      },
    ],
  },
  {
    name: "probeAccessibilityStatus",
    milestone: "W11",
    cases: [
      {
        label: "default",
        args: [],
        compare: {},
        singleExpect: {
          kind: "sync_return",
          check: (v) => v && typeof v.ok === "boolean",
        },
      },
    ],
  },
  {
    name: "isInteractiveSession",
    milestone: "W11",
    cases: [
      {
        label: "default",
        args: [],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => typeof v === "boolean" },
      },
    ],
  },
  {
    name: "startupError",
    milestone: "W11",
    cases: [
      {
        label: "default",
        args: [],
        compare: {},
        singleExpect: {
          kind: "sync_return",
          check: (v) => v === null || typeof v === "string",
        },
      },
    ],
  },
  {
    name: "dpiAwarenessInfo",
    milestone: "W11",
    cases: [
      {
        label: "fresh-process",
        args: [],
        fresh: true,
        compare: {},
        singleExpect: {
          kind: "sync_return",
          check: (v) => v && typeof v.scope === "string" && typeof v.per_monitor_v2 === "boolean",
        },
      },
    ],
  },
  {
    name: "isTargetElevated",
    milestone: "W11",
    cases: [
      {
        label: "self-pid",
        args: [process.pid],
        compare: { compareMode: "type_only" },
        singleExpect: {
          kind: "sync_return",
          check: (v) => typeof v === "boolean" || v === undefined,
        },
      },
      {
        label: "bogus-pid",
        args: [999999999],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
    ],
  },
  {
    name: "processExecutablePath",
    milestone: "W11",
    cases: [
      {
        label: "non-integer-float",
        args: [1234.5],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => v === null },
      },
      {
        label: "bogus-pid",
        args: [999999999],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => v === null },
      },
    ],
  },
  {
    name: "applicationInfo",
    milestone: "W11",
    cases: [
      {
        label: "bad-arg",
        args: ["x"],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "applicationInfo(pid) expects a number",
        },
      },
      {
        label: "bogus-pid",
        args: [999999999],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => v === null },
      },
    ],
  },
  {
    name: "captureApp",
    milestone: "W11",
    cases: [
      {
        label: "bad-arg",
        args: ["x"],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "captureApp(pid) expects a number",
        },
      },
      {
        label: "bogus-pid",
        args: [999999999],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => v === null },
      },
    ],
  },
  {
    name: "elementAtPoint",
    milestone: "W11",
    cases: [
      {
        label: "bad-args",
        args: ["x", "y"],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "elementAtPoint(x, y) expects two numbers",
        },
      },
      {
        label: "point-10-10",
        args: [10, 10],
        compare: { compareMode: "keys_only" },
        singleExpect: {
          kind: "sync_return",
          check: (v) => v === null || (typeof v === "object" && typeof v.ref === "string"),
        },
      },
    ],
  },
  {
    name: "readElement",
    milestone: "W11",
    cases: [
      {
        label: "bad-arg",
        args: [42],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "readElement(ref) expects a string",
        },
      },
      {
        label: "bogus-ref",
        args: ["bogus-ref-97"],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => v === null },
      },
    ],
  },
  {
    name: "getWindowId",
    milestone: "W11",
    cases: [
      {
        label: "bad-arg",
        args: [42],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "getWindowId(ref) expects a string",
        },
      },
      {
        label: "bogus-ref",
        args: ["rt:999999:1-2-3"],
        compare: {},
        singleExpect: {
          kind: "sync_return",
          check: (v) => v === null || typeof v === "number",
        },
      },
    ],
  },
  {
    name: "winAxElementFromToken",
    milestone: "W11",
    cases: [
      {
        label: "bad-arg",
        args: [42],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "winAxElementFromToken(ref) expects a string",
        },
      },
      {
        label: "unknown-token",
        args: ["ptr:0:DEADBEEF"],
        compare: {},
        singleExpect: {
          kind: "sync_return",
          check: (v) => v && v.ok === false,
        },
      },
    ],
  },
  {
    name: "winAxElementRelease",
    milestone: "W11",
    cases: [
      {
        label: "zero-handle",
        args: [0n],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
    ],
  },

  // =========================================================================
  // W12 — WGC 截屏 / 复合截图 / 锁屏门禁 / UWP 图标（8 项）
  // =========================================================================
  {
    name: "isScreenCaptureSupported",
    milestone: "W12",
    cases: [
      {
        label: "default",
        args: [],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => typeof v === "boolean" },
      },
    ],
  },
  {
    name: "screenCaptureStatus",
    milestone: "W12",
    cases: [
      {
        label: "default",
        args: [],
        compare: {},
        singleExpect: {
          kind: "sync_return",
          check: (v) => ["granted", "unknown", "denied"].includes(v),
        },
      },
    ],
  },
  {
    name: "screenCaptureProbeWindows",
    milestone: "W12",
    cases: [
      {
        label: "default",
        args: [],
        compare: { shapeOnlyArray: true, volatileKeys: VOLATILE_WINDOW_KEYS },
        singleExpect: { kind: "sync_return", check: (v) => Array.isArray(v) },
      },
    ],
  },
  {
    name: "captureMonitorPngAsync",
    milestone: "W12",
    cases: [
      {
        label: "bogus-monitor",
        args: [999999],
        compare: { shapeOnlyBuffer: true },
        singleExpect: { kind: "promise_resolved" },
      },
    ],
  },
  {
    name: "captureWindowImage",
    milestone: "W12",
    cases: [
      {
        label: "bogus-hwnd",
        args: [999999999],
        compare: { shapeOnlyBuffer: true },
        singleExpect: { kind: "sync_return", check: (v) => v === null || Buffer.isBuffer(v) },
      },
    ],
  },
  {
    name: "captureWindowPngVerifiedAsync",
    milestone: "W12",
    cases: [
      {
        label: "zero-hwnd",
        args: [0],
        compare: {},
        singleExpect: { kind: "promise_resolved" },
      },
    ],
  },
  {
    name: "captureWindowPngCompositeAsync",
    milestone: "W12",
    cases: [
      {
        label: "bad-arg",
        args: ["x"],
        compare: {},
        singleExpect: {
          kind: "promise_resolved",
          check: (v) => v && v.ok === false,
        },
      },
      {
        label: "bogus-root",
        args: [
          {
            root: {
              windowId: 999999123,
              pid: 999999,
              expectedCanonicalBundleId: "C:\\nope\\nope.exe",
              expectedBounds: [0, 0, 100, 100],
            },
            popups: [],
          },
        ],
        compare: {},
        singleExpect: {
          kind: "promise_resolved",
          check: (v) => v && v.ok === false,
        },
      },
    ],
  },
  {
    name: "applicationIconPngAsync",
    milestone: "W12",
    cases: [
      {
        label: "bogus-pid",
        args: [999999999],
        compare: { shapeOnlyBuffer: true },
        singleExpect: { kind: "promise_resolved" },
      },
    ],
  },

  // =========================================================================
  // W13 — 多格式剪贴板与常驻 ProvidedPaste 引擎（6 项）
  // =========================================================================
  {
    name: "readClipboardTextAsync",
    milestone: "W13",
    cases: [
      {
        label: "default",
        args: [],
        compare: { compareMode: "keys_only" },
        singleExpect: {
          kind: "promise_resolved",
          check: (v) => v && typeof v.ok === "boolean",
        },
      },
    ],
  },
  {
    name: "writeClipboardTextAsync",
    milestone: "W13",
    cases: [
      {
        label: "bad-arg",
        args: [42],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "writeClipboardTextAsync(text) expects one string",
        },
      },
    ],
  },
  {
    name: "pasteboardBeginProvidedPaste",
    milestone: "W13",
    cases: [
      {
        label: "bad-args",
        args: [],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "pasteboardBeginProvidedPaste(text, format) expects two strings",
        },
      },
      {
        label: "unsupported-format-sync",
        args: ["probe-text", "text/plain", 4242],
        compare: {},
        singleExpect: {
          kind: "sync_return",
          check: (v) => v && v.ok === false && v.error === "unsupported_format",
        },
      },
    ],
  },
  {
    name: "pasteboardMarkProvidedPasteDispatched",
    milestone: "W13",
    cases: [
      {
        label: "bad-args",
        args: [],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "pasteboardMarkProvidedPasteDispatched(token) expects a token",
        },
      },
      {
        label: "unknown-token",
        args: [99999991],
        compare: {},
        // 修复：官方 4.0.0 与 clipboard_win.cc:503 对未知 token 同步返回布尔值 false（非 {ok:false} 对象）。
        singleExpect: {
          kind: "sync_return",
          check: (v) => v === false,
        },
      },
    ],
  },
  {
    name: "pasteboardAwaitProvidedRead",
    milestone: "W13",
    cases: [
      {
        label: "bad-args",
        args: [],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "pasteboardAwaitProvidedRead(token, timeoutMs, graceMs, minHoldMs) expects a token",
        },
      },
      {
        label: "unknown-token",
        args: [99999991, 50, 10, 10],
        compare: {},
        singleExpect: {
          kind: "promise_resolved",
          check: (v) => v && v.ok === false,
        },
      },
    ],
  },
  {
    name: "pasteboardFinishProvidedPaste",
    milestone: "W13",
    cases: [
      {
        label: "bad-args",
        args: [],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "pasteboardFinishProvidedPaste(token) expects a token",
        },
      },
      {
        label: "unknown-token",
        args: [99999991],
        compare: {},
        singleExpect: { kind: "promise_resolved" },
      },
    ],
  },

  // =========================================================================
  // W14 — Surface 归属 / 宿主矩阵 / 21 字段上下文 / PostMessage & UIA 10 Worker 梯（18 项）
  // =========================================================================
  {
    name: "enumerateSurfacesForFrame",
    milestone: "W14",
    cases: [
      {
        label: "bad-args",
        args: ["x", "y"],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "enumerateSurfacesForFrame(pid, rootHwnd) expects two numbers",
        },
      },
      {
        label: "bogus-frame",
        args: [999999, 12345],
        compare: { compareMode: "keys_only" },
        // 修复：官方 4.0.0 与 surface_menu_win.cc:220 对无效 HWND 返回 null，允许 null 或对象。
        singleExpect: {
          kind: "sync_return",
          check: (v) => v === null || typeof v === "object",
        },
      },
    ],
  },
  {
    name: "classifyPostMessageDelivery",
    milestone: "W14",
    cases: [
      {
        label: "zero-hwnd",
        args: [0, "mouse_click"],
        compare: {},
        singleExpect: {
          kind: "sync_return",
          check: (v) => v && v.delivery === "dropped",
        },
      },
      {
        label: "bogus-hwnd",
        args: [999999123, "mouse_click"],
        compare: {},
        singleExpect: {
          kind: "sync_return",
          check: (v) => v && typeof v.delivery === "string" && typeof v.host === "string",
        },
      },
    ],
  },
  {
    name: "frameWindowContext",
    milestone: "W14",
    cases: [
      {
        label: "bogus-hwnd",
        args: [999999123],
        compare: { volatileKeys: VOLATILE_WINDOW_KEYS, normalizeDynamicStrings: true },
        singleExpect: {
          kind: "sync_return",
          check: (v) => v === null || typeof v === "object",
        },
      },
    ],
  },
  {
    name: "postMessageClickAsync",
    milestone: "W14",
    cases: [
      {
        label: "bad-args",
        args: ["x", 1, 2, 3, "left", 1],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "postMessageClickAsync(windowId, pid, x, y, button, clicks) expects numbers, a button string, and a click count",
        },
      },
      {
        label: "bogus-hwnd",
        args: [999999123, 999999, 10, 10, "left", 1],
        compare: {},
        singleExpect: {
          kind: "promise_resolved",
          check: (v) => v && v.ok === false,
        },
      },
    ],
  },
  {
    name: "postMessageKeyAsync",
    milestone: "W14",
    cases: [
      {
        label: "bad-args",
        args: ["x", 1, "a"],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "postMessageKeyAsync(windowId, pid, chord) expects numbers and a string",
        },
      },
      {
        label: "bogus-hwnd",
        args: [999999123, 999999, "enter"],
        compare: {},
        singleExpect: {
          kind: "promise_resolved",
          check: (v) => v && v.ok === false,
        },
      },
    ],
  },
  {
    name: "postMessageCharAsync",
    milestone: "W14",
    cases: [
      {
        label: "bad-args",
        args: ["x", 1, 2],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "postMessageCharAsync(windowId, pid, text, elementRef?) expects numbers and strings",
        },
      },
      {
        label: "bogus-hwnd",
        args: [999999123, 999999, "a"],
        compare: {},
        singleExpect: {
          kind: "promise_resolved",
          check: (v) => v && v.ok === false,
        },
      },
    ],
  },
  {
    name: "postMessageScrollAsync",
    milestone: "W14",
    cases: [
      {
        label: "bad-args",
        args: ["x", 1, "down", 1],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "postMessageScrollAsync(windowId, pid, direction, amount) expects numbers, a direction string, and an amount",
        },
      },
      {
        label: "bogus-hwnd",
        args: [999999123, 999999, "down", 1],
        compare: {},
        singleExpect: {
          kind: "promise_resolved",
          check: (v) => v && v.ok === false,
        },
      },
    ],
  },
  {
    name: "postMessageDragAsync",
    milestone: "W14",
    cases: [
      {
        label: "bad-args",
        args: ["x", 1, 2, 3, 4, 5],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "postMessageDragAsync(windowId, pid, fromX, fromY, toX, toY) expects numbers",
        },
      },
      {
        label: "bogus-hwnd",
        args: [999999123, 999999, 10, 10, 20, 20],
        compare: {},
        singleExpect: {
          kind: "promise_resolved",
          check: (v) => v && v.ok === false,
        },
      },
    ],
  },
  {
    name: "elementPatternCallAsync",
    milestone: "W14",
    cases: [
      {
        label: "bad-args",
        args: [1, "x", 2],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "elementPatternCallAsync(elementRef, hostWindowId, pattern) expects a bigint, a number, and a pattern string",
        },
      },
      {
        label: "unknown-pattern-sync-false",
        args: [1n, 999999123, "unknown_pattern_97"],
        compare: {},
        singleExpect: {
          kind: "sync_return",
          check: (v) => v === false,
        },
      },
    ],
  },
  {
    name: "elementValueReadAsync",
    milestone: "W14",
    cases: [
      {
        label: "bad-args",
        args: [1, "x"],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "elementValueReadAsync(elementRef, hostWindowId) expects a bigint and a number",
        },
      },
      {
        label: "zero-handle",
        args: [0n, 999999123],
        compare: {},
        singleExpect: { kind: "promise_resolved" },
      },
    ],
  },
  {
    name: "setValueReadbackAsync",
    milestone: "W14",
    cases: [
      {
        label: "bad-args",
        args: [1, "x", 2],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "setValueReadbackAsync(elementRef, hostWindowId, value) expects a bigint, a number, and a string",
        },
      },
      {
        label: "zero-handle",
        args: [0n, 999999123, "x"],
        compare: {},
        singleExpect: { kind: "promise_resolved" },
      },
    ],
  },
  {
    name: "hitTestInvokeAtPointAsync",
    milestone: "W14",
    cases: [
      {
        label: "bad-args",
        args: ["x", 1, 2, 3],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "hitTestInvokeAtPointAsync(windowId, pid, x, y) expects numbers",
        },
      },
      {
        label: "bogus-hwnd",
        args: [999999123, 999999, 10, 10],
        compare: {},
        singleExpect: { kind: "promise_resolved" },
      },
    ],
  },
  {
    name: "invokeAcceleratorAsync",
    milestone: "W14",
    cases: [
      {
        label: "bad-args",
        args: ["x", 1, "a"],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "invokeAcceleratorAsync(windowId, pid, chord) expects numbers and a string",
        },
      },
      {
        label: "bogus-hwnd",
        args: [999999123, 999999, "ctrl+s"],
        compare: {},
        singleExpect: { kind: "promise_resolved" },
      },
    ],
  },
  {
    name: "performAction",
    milestone: "W14",
    cases: [
      {
        label: "bogus-ref",
        args: ["bogus-ref-97", "press"],
        compare: {},
        singleExpect: {
          kind: "sync_return",
          check: (v) => v && v.ok === false,
        },
      },
    ],
  },
  {
    name: "setValue",
    milestone: "W14",
    cases: [
      {
        label: "bogus-ref",
        args: ["bogus-ref-97", "val"],
        compare: {},
        singleExpect: {
          kind: "sync_return",
          check: (v) => v && v.ok === false,
        },
      },
    ],
  },
  {
    name: "selectText",
    milestone: "W14",
    cases: [
      {
        label: "bogus-ref",
        args: ["bogus-ref-97", 0, 1],
        compare: {},
        singleExpect: {
          kind: "sync_return",
          check: (v) => v && v.ok === false,
        },
      },
    ],
  },
  {
    name: "setFocused",
    milestone: "W14",
    cases: [
      {
        label: "bogus-ref",
        args: ["bogus-ref-97"],
        compare: {},
        singleExpect: {
          kind: "sync_return",
          check: (v) => v && v.ok === false,
        },
      },
    ],
  },
  {
    name: "scrollElement",
    milestone: "W14",
    cases: [
      {
        label: "bogus-ref",
        args: ["bogus-ref-97", "down", 1],
        compare: {},
        singleExpect: {
          kind: "sync_return",
          check: (v) => v && v.ok === false,
        },
      },
    ],
  },

  // =========================================================================
  // W15 — 全局低级输入钩子 / 操作场景 / 按住键取消 / 物理输入（18 项）
  // =========================================================================
  {
    name: "windowsOperationScene",
    milestone: "W15",
    cases: [
      {
        // 修复：真实签名为 (rootWindowId, hostWindowId)，缺参或无效窗口对返回 null（input_hook_win.cc:784）。
        label: "bogus-windows",
        args: [999999123, 999999124],
        compare: { compareMode: "keys_only", volatileKeys: VOLATILE_SCENE_KEYS },
        singleExpect: {
          kind: "sync_return",
          check: (v) => v === null || typeof v === "object",
        },
      },
    ],
  },
  {
    name: "hasActiveInputHolds",
    milestone: "W15",
    cases: [
      {
        label: "initial",
        args: [],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => v === false },
      },
    ],
  },
  {
    name: "cancelPendingInputHolds",
    milestone: "W15",
    cases: [
      {
        label: "default",
        args: [],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
    ],
  },
  {
    name: "cancelInputHoldsForSession",
    milestone: "W15",
    cases: [
      {
        label: "empty-session",
        args: ["nonexistent-session-97"],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => v === false },
      },
    ],
  },
  {
    name: "holdKeyGlobal",
    milestone: "W15",
    cases: [
      {
        label: "bad-args",
        args: [42],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "holdKeyGlobal(text, durationMs) expects a key chord and a duration",
        },
      },
    ],
  },
  {
    name: "holdKeyGlobalAsync",
    milestone: "W15",
    cases: [
      {
        label: "bad-args",
        args: [42],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "holdKeyGlobalAsync(text, durationMs) expects a key chord and a duration",
        },
      },
      {
        label: "invalid-chord-returns-promise",
        args: ["__nonexistent_key_97__", 10],
        compare: {},
        singleExpect: {
          kind: "promise_resolved",
          check: (v) => typeof v === "boolean",
        },
      },
    ],
  },
  {
    name: "keyDownGlobal",
    milestone: "W15",
    cases: [
      {
        label: "bad-arg",
        args: [42],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "keyDownGlobal(text) expects a key chord string",
        },
      },
    ],
  },
  {
    name: "keyUpGlobal",
    milestone: "W15",
    cases: [
      {
        label: "bad-arg",
        args: [42],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "keyUpGlobal(text) expects a key chord string",
        },
      },
    ],
  },
  {
    name: "pressKeyGlobal",
    milestone: "W15",
    cases: [
      {
        label: "bad-arg",
        args: [42],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "pressKeyGlobal(text) expects a key chord string",
        },
      },
      {
        label: "empty-chord",
        args: [""],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => v === false },
      },
    ],
  },
  {
    name: "typeTextGlobal",
    milestone: "W15",
    cases: [
      {
        label: "bad-arg",
        args: [42],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "typeTextGlobal(text) expects a string",
        },
      },
      {
        label: "empty-text",
        args: [""],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => typeof v === "boolean" },
      },
    ],
  },
  {
    name: "typeTextGlobalAsync",
    milestone: "W15",
    cases: [
      {
        label: "bad-arg",
        args: [42],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "typeTextGlobalAsync(text) expects a string",
        },
      },
      {
        label: "empty-text",
        args: [""],
        compare: {},
        singleExpect: { kind: "promise_resolved" },
      },
    ],
  },
  {
    name: "moveTo",
    milestone: "W15",
    cases: [
      {
        label: "bad-args",
        args: ["x", 1],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "moveTo(x, y) expects two finite numbers",
        },
      },
    ],
  },
  {
    name: "mouseDown",
    milestone: "W15",
    cases: [
      {
        label: "bad-arg",
        args: [42],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "mouseDown(button) expects a button string",
        },
      },
      {
        label: "bogus-button",
        args: ["bogus"],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => v === false },
      },
    ],
  },
  {
    name: "mouseUp",
    milestone: "W15",
    cases: [
      {
        label: "bad-arg",
        args: [42],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "mouseUp(button) expects a button string",
        },
      },
      {
        label: "bogus-button",
        args: ["bogus"],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => v === false },
      },
    ],
  },
  {
    name: "clickAtPoint",
    milestone: "W15",
    cases: [
      {
        label: "bad-args",
        args: [1, 2, 3],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "clickAtPoint(x, y, button, clicks, modifiers?) expects two numbers, a button string, a click count, and an optional modifiers chord",
        },
      },
    ],
  },
  {
    name: "clickAtPointAsync",
    milestone: "W15",
    cases: [
      {
        label: "bad-args",
        args: ["x", 1, 2, "left", 1, ""],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
        },
      },
    ],
  },
  {
    name: "drag",
    milestone: "W15",
    cases: [
      {
        label: "bad-args",
        args: [1, 2, 3],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "drag(fromX, fromY, toX, toY, button) expects four numbers and a button",
        },
      },
      {
        label: "bogus-button",
        args: [1, 2, 3, 4, "bogus"],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => v === false },
      },
    ],
  },
  {
    name: "scrollAt",
    milestone: "W15",
    cases: [
      {
        label: "bad-args",
        args: [1, 2, "x"],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "scrollAt(x, y, delta, direction) expects three numbers and a direction",
        },
      },
      {
        label: "bogus-dir",
        args: [10, 10, 1, "sideways"],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => v === false },
      },
    ],
  },

  // =========================================================================
  // W16 — Ghost 像素级覆盖窗与 16 导出（16 项）
  // =========================================================================
  {
    name: "ghostInit",
    milestone: "W16",
    cases: [
      {
        label: "default",
        args: [],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => typeof v === "boolean" },
      },
    ],
  },
  {
    name: "ghostShow",
    milestone: "W16",
    cases: [
      {
        label: "default",
        args: [],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
    ],
  },
  {
    name: "ghostHide",
    milestone: "W16",
    cases: [
      {
        label: "default",
        args: [],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
    ],
  },
  {
    name: "ghostSetEnabled",
    milestone: "W16",
    cases: [
      {
        label: "disable",
        args: [false],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
    ],
  },
  {
    name: "ghostSetMultiCursorEnabled",
    milestone: "W16",
    cases: [
      {
        label: "false",
        args: [false],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
    ],
  },
  {
    name: "ghostSetCapture",
    milestone: "W16",
    cases: [
      {
        label: "false",
        args: [false],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
    ],
  },
  {
    name: "ghostMove",
    milestone: "W16",
    cases: [
      {
        label: "coords",
        args: [100, 200],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
    ],
  },
  {
    name: "ghostClickRipple",
    milestone: "W16",
    cases: [
      {
        label: "coords",
        args: [150, 250],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
    ],
  },
  {
    name: "ghostBeginAction",
    milestone: "W16",
    cases: [
      {
        label: "default",
        args: [],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
    ],
  },
  {
    name: "ghostEndAction",
    milestone: "W16",
    cases: [
      {
        label: "default",
        args: [],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
    ],
  },
  {
    name: "ghostBeginActionWithTitle",
    milestone: "W16",
    cases: [
      {
        label: "session-s1",
        args: [0, "s1", "Probe Title"],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
    ],
  },
  {
    name: "ghostSessionTurnEnd",
    milestone: "W16",
    cases: [
      {
        label: "session-s1",
        args: ["s1"],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
    ],
  },
  {
    name: "ghostSetRequestSession",
    milestone: "W16",
    cases: [
      {
        label: "session-s1",
        args: ["s1"],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
    ],
  },
  {
    name: "ghostRemoveSession",
    milestone: "W16",
    cases: [
      {
        label: "session-s1",
        args: ["s1"],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
    ],
  },
  {
    name: "ghostState",
    milestone: "W16",
    cases: [
      {
        label: "snapshot",
        args: [],
        compare: { volatileKeys: VOLATILE_GHOST_KEYS },
        singleExpect: {
          kind: "sync_return",
          check: (v) => v && typeof v === "object" && typeof v.enabled === "boolean",
        },
      },
    ],
  },
  {
    name: "ghostPaletteSelftest",
    milestone: "W16",
    cases: [
      {
        label: "default",
        args: [],
        compare: {},
        // 修复：官方 4.0.0 与 ghost_cursor_win.cc:219 返回的 palette 为键 "0".."10" 的 11 色对象而非数组。
        singleExpect: {
          kind: "sync_return",
          check: (v) =>
            Boolean(
              v &&
                typeof v === "object" &&
                v.palette &&
                typeof v.palette === "object" &&
                !Array.isArray(v.palette) &&
                Object.keys(v.palette).length === 11,
            ),
        },
      },
    ],
  },
];

function loadExpectedWinExports() {
  return fs
    .readFileSync(EXPECTED_WIN_PATH, "utf8")
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
    .sort();
}

function verifyCatalogIntegrity() {
  const expected = loadExpectedWinExports();
  const defined = WIN97_SPECS.map((s) => s.name).sort();
  const expectedSet = new Set(expected);
  const definedSet = new Set(defined);
  const missing = expected.filter((n) => !definedSet.has(n));
  const extra = defined.filter((n) => !expectedSet.has(n));
  const dupes = defined.filter((n, i) => i > 0 && defined[i - 1] === n);
  return {
    ok: missing.length === 0 && extra.length === 0 && dupes.length === 0 && defined.length === 97,
    expectedCount: expected.length,
    definedCount: defined.length,
    missing,
    extra,
    dupes,
  };
}

function parseCliArgs(argv) {
  const opts = {
    mode: "diff",
    orig: process.env.AX_NATIVE_ORIG,
    rebuilt: process.env.AX_NATIVE_REBUILT,
    electron: undefined,
    out: undefined,
    filter: undefined,
    noFail: false,
    checkCatalog: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--check-catalog") opts.checkCatalog = true;
    else if (a === "--no-fail") opts.noFail = true;
    else if (a === "--mode") opts.mode = argv[++i];
    else if (a.startsWith("--mode=")) opts.mode = a.slice("--mode=".length);
    else if (a === "--orig") opts.orig = argv[++i];
    else if (a.startsWith("--orig=")) opts.orig = a.slice("--orig=".length);
    else if (a === "--rebuilt") opts.rebuilt = argv[++i];
    else if (a.startsWith("--rebuilt=")) opts.rebuilt = a.slice("--rebuilt=".length);
    else if (a === "--electron") opts.electron = argv[++i];
    else if (a.startsWith("--electron=")) opts.electron = a.slice("--electron=".length);
    else if (a === "--out") opts.out = argv[++i];
    else if (a.startsWith("--out=")) opts.out = a.slice("--out=".length);
    else if (a === "--filter") opts.filter = argv[++i];
    else if (a.startsWith("--filter=")) opts.filter = a.slice("--filter=".length);
    else throw new Error(`未知参数: ${a}`);
  }
  return opts;
}

function evaluateSingleCase(res, expect) {
  if (!res) return { pass: false, reason: "no_result" };
  if (res.kind === "missing") return { pass: false, reason: "missing_export" };
  if (res.kind === "crashed") return { pass: false, reason: `host_crashed: ${res.error}` };
  if (res.kind === "timeout") return { pass: false, reason: `host_timeout: ${res.error}` };
  if (!expect) return { pass: true, reason: "ok" };
  if (expect.kind && res.kind !== expect.kind) {
    return { pass: false, reason: `kind_mismatch (expected=${expect.kind}, actual=${res.kind})` };
  }
  if (res.kind === "sync_throw" || res.kind === "promise_rejected") {
    const err = res.thrown;
    const errName = Array.isArray(err) && err[0] === "err" ? err[1] : "";
    const errMsg = Array.isArray(err) && err[0] === "err" ? err[2] : "";
    if (expect.errorName && errName !== expect.errorName) {
      return { pass: false, reason: `error_name_mismatch (expected=${expect.errorName}, actual=${errName})` };
    }
    if (expect.errorContains && !errMsg.includes(expect.errorContains)) {
      return {
        pass: false,
        reason: `error_msg_mismatch (expected~=${JSON.stringify(expect.errorContains)}, actual=${JSON.stringify(errMsg)})`,
      };
    }
    return { pass: true, reason: "ok" };
  }
  if (typeof expect.check === "function") {
    const val = res.value !== undefined ? deserValue(res.value) : undefined;
    let ok = false;
    try {
      ok = Boolean(expect.check(val, res));
    } catch (e) {
      return { pass: false, reason: `predicate_threw: ${String(e?.message ?? e)}` };
    }
    if (!ok) {
      return { pass: false, reason: `contract_failed (actual=${summarizeCallResult(res)})` };
    }
  }
  return { pass: true, reason: "ok" };
}

function pad(str, len) {
  const s = String(str);
  return s.length >= len ? s.slice(0, len) : s + " ".repeat(len - s.length);
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  const catalog = verifyCatalogIntegrity();
  if (!catalog.ok) {
    console.error(
      `[probe-matrix-win97] 97 导出清单不一致: expected=${catalog.expectedCount} defined=${catalog.definedCount} missing=[${catalog.missing}] extra=[${catalog.extra}] dupes=[${catalog.dupes}]`,
    );
    process.exit(2);
  }
  if (opts.checkCatalog) {
    console.log(
      `[probe-matrix-win97] catalog verified ✓ (${catalog.definedCount}/${catalog.expectedCount} exports, milestones W10–W16)`,
    );
    process.exit(0);
  }

  if (opts.mode !== "diff" && opts.mode !== "single") {
    console.error(`不支持的 --mode=${opts.mode}（仅支持 diff | single）`);
    process.exit(2);
  }

  const defaultOrig = path.resolve(SELF_DIR, "../../build/Release/ax_native.node");
  const defaultRebuilt = path.resolve(SELF_DIR, "build/Release/ax_native_win.node");
  const origPath = opts.mode === "diff" ? path.resolve(opts.orig || defaultOrig) : null;
  const rebuiltPath = path.resolve(opts.rebuilt || defaultRebuilt);
  const electronPath = resolveElectronHost(opts.electron);

  if (origPath && !fs.existsSync(origPath)) {
    console.error(`官方 addon 不存在: ${origPath}`);
    process.exit(2);
  }
  if (!fs.existsSync(rebuiltPath)) {
    console.error(`我方 addon 不存在: ${rebuiltPath}`);
    process.exit(2);
  }

  const filterRe = opts.filter ? new RegExp(opts.filter, "i") : null;
  const specs = filterRe ? WIN97_SPECS.filter((s) => filterRe.test(s.name)) : WIN97_SPECS;

  const engine = new WinParityEngine({
    mode: opts.mode,
    origPath,
    rebuiltPath,
    electronPath,
  });

  const startedAt = new Date().toISOString();
  const functionRows = [];
  let keysReport = null;

  try {
    await engine.start();
    const { orig: origKeys, rebuilt: rebuiltKeys } = await engine.keys();
    const expectedList = loadExpectedWinExports();
    const rebuiltSet = new Set(rebuiltKeys?.sortedKeys ?? []);
    const origSet = new Set(origKeys?.sortedKeys ?? []);
    keysReport = {
      expectedCount: expectedList.length,
      origCount: origKeys ? origKeys.sortedKeys.length : null,
      rebuiltCount: rebuiltKeys ? rebuiltKeys.sortedKeys.length : 0,
      rebuiltMissing: expectedList.filter((k) => !rebuiltSet.has(k)),
      rebuiltExtra: (rebuiltKeys?.sortedKeys ?? []).filter((k) => !expectedList.includes(k)),
      origMissing: origKeys ? expectedList.filter((k) => !origSet.has(k)) : null,
    };

    for (const spec of specs) {
      const caseResults = [];
      let fnPass = true;
      let firstDiffReason = "";
      let origSummary = "";
      let rebuiltSummary = "";

      for (const tc of spec.cases) {
        const { orig, rebuilt } = await engine.call(spec.name, tc.args, {
          fresh: Boolean(tc.fresh),
          asyncCapMs: tc.asyncCapMs ?? 5000,
        });
        const oSum = orig ? summarizeCallResult(orig) : "-";
        const rSum = summarizeCallResult(rebuilt);
        if (!origSummary) origSummary = oSum;
        if (!rebuiltSummary) rebuiltSummary = rSum;

        if (opts.mode === "diff") {
          const cmp = compareCallResults(orig, rebuilt, tc.compare ?? {});
          caseResults.push({
            label: tc.label,
            match: cmp.match,
            reason: cmp.reason,
            orig: oSum,
            rebuilt: rSum,
          });
          if (!cmp.match) {
            fnPass = false;
            if (!firstDiffReason) firstDiffReason = `[${tc.label}] ${cmp.reason}`;
            origSummary = oSum;
            rebuiltSummary = rSum;
          }
        } else {
          const ev = evaluateSingleCase(rebuilt, tc.singleExpect);
          caseResults.push({
            label: tc.label,
            match: ev.pass,
            reason: ev.reason,
            orig: "-",
            rebuilt: rSum,
          });
          if (!ev.pass) {
            fnPass = false;
            if (!firstDiffReason) firstDiffReason = `[${tc.label}] ${ev.reason}`;
            rebuiltSummary = rSum;
          }
        }
      }

      functionRows.push({
        name: spec.name,
        milestone: spec.milestone,
        status: opts.mode === "diff" ? (fnPass ? "MATCH" : "DIFF") : fnPass ? "PASS" : "FAIL",
        match: fnPass,
        orig: origSummary,
        rebuilt: rebuiltSummary,
        diffReason: fnPass ? "" : firstDiffReason,
        cases: caseResults,
      });
    }
  } finally {
    await engine.close();
  }

  // 按里程碑 W10–W16 聚合收敛统计
  const byMilestone = {};
  for (const ms of ["W10", "W11", "W12", "W13", "W14", "W15", "W16"]) {
    const items = functionRows.filter((r) => r.milestone === ms);
    const matched = items.filter((r) => r.match).length;
    byMilestone[ms] = { total: items.length, match: matched, diff: items.length - matched };
  }

  const totalMatch = functionRows.filter((r) => r.match).length;
  const totalDiff = functionRows.length - totalMatch;
  const report = {
    startedAt,
    mode: opts.mode,
    electron: electronPath,
    orig: origPath,
    rebuilt: rebuiltPath,
    exports: keysReport,
    summary: {
      total: functionRows.length,
      match: totalMatch,
      diff: totalDiff,
      byMilestone,
    },
    functions: functionRows,
  };

  if (opts.out) {
    const outPath = path.resolve(opts.out);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2));
  }

  // 输出人类可读逐函数对照表
  console.log(`\n=== Win32 ax_native 97 导出对照矩阵 (${opts.mode.toUpperCase()}) ===`);
  console.log(`electron : ${electronPath}`);
  if (origPath) console.log(`official : ${origPath}`);
  console.log(`rebuilt  : ${rebuiltPath}`);
  console.log(
    `exports  : rebuilt=${keysReport.rebuiltCount}/${keysReport.expectedCount}` +
      (keysReport.origCount !== null ? ` official=${keysReport.origCount}/${keysReport.expectedCount}` : "") +
      (keysReport.rebuiltMissing.length ? ` missing=[${keysReport.rebuiltMissing.join(",")}]` : ""),
  );
  console.log("");
  console.log(
    `${pad("STG", 4)} ${pad("STATUS", 6)} ${pad("FUNCTION", 36)} ${pad("OFFICIAL", 30)} ${pad("REBUILT", 30)} REASON`,
  );
  console.log("-".repeat(132));
  for (const row of functionRows) {
    console.log(
      `${pad(row.milestone, 4)} ${pad(row.status, 6)} ${pad(row.name, 36)} ${pad(row.orig, 30)} ${pad(row.rebuilt, 30)} ${row.diffReason}`,
    );
  }
  console.log("-".repeat(132));
  const msSummary = Object.entries(byMilestone)
    .map(([m, s]) => `${m}:${s.match}/${s.total}`)
    .join("  ");
  console.log(`里程碑收敛: ${msSummary}`);
  console.log(
    `总计: ${totalMatch}/${functionRows.length} ${opts.mode === "diff" ? "MATCH" : "PASS"}, ${totalDiff} ${opts.mode === "diff" ? "DIFF" : "FAIL"}`,
  );
  if (opts.out) {
    console.log(`JSON 报告已写入: ${path.resolve(opts.out)}`);
  }

  const exportsOk =
    keysReport.rebuiltMissing.length === 0 && keysReport.rebuiltExtra.length === 0;
  const ok = totalDiff === 0 && exportsOk;
  process.exit(ok || opts.noFail ? 0 : 1);
}

const isEntry =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isEntry) {
  main().catch((err) => {
    console.error("[probe-matrix-win97] FATAL:", err?.stack ?? err);
    process.exit(2);
  });
}
