export function isCuaPermissionStatusAvailable(result) {
  return Boolean(result) && typeof result === "object" && result.available === true;
}

// 还原自官方 4.0.0 桌面主进程 bundle（app.asar /out/host/index.js，i(yb,"shouldRunCuaScreenCaptureProbe")）：
// 开源占位包（a4b444514）此处恒 false；官方实现＝调用方显式要求功能探针且屏幕录制已授权才跑
// screen_capture_probe。specs/cua-engine-alignment.md §二.2「占位实现换成官方实现」。
export function shouldRunCuaScreenCaptureProbe(state, options) {
  return options?.includeFunctionalProbes === true && state === "granted";
}
