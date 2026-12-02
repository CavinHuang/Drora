// 还原自官方 4.0.0 Windows 发行包（ZCode-4.0.0-win-{arm64,x64}.exe 内 resources/tools/cua-helper/dist/windows-helper.js，
// 模块 src/broker/server/windowsSystemSurface.ts，arm64 与 x64 逐字节相同）：台账 98 起整模块按官方原文还原。
// 官方 4.0.0 的 Windows 系统面是占位面（无屏幕捕获／剪贴板），openApplication 不在本模块——Windows 的应用启动
// 整条路在 src/native/win.ts 的 captureApp 内走原生 launchApplicationAsync（见 nodeAutomationAdapter 对
// system.openApplication 的装配注释）。此前本仓在此用 node:child_process spawn 自研启动器，与官方形态不符。
// 逐 token 对照见 tools/parity-helper-js.mjs --windows（specs/drora-divergence-ledger.md 台账 98）。
import { notAuthorized } from "../types.js";

export function createWindowsNodeSystemSurface(_options: any = {}) {
  return {
    supportsScreenCapture: false,
    supportsClipboard: false,
    captureScreenPng: async () => null,
    captureWindowPng: async () => null,
    readClipboardText: () => {
      throw notAuthorized(
        "read_clipboard is unavailable on Windows until the native clipboard adapter is installed.",
      );
    },
    writeClipboardText: () => {
      throw notAuthorized(
        "write_clipboard is unavailable on Windows until the native clipboard adapter is installed.",
      );
    },
  };
}
