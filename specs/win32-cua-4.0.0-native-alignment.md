# Windows CUA 原生插件（`ax_native.node`）对齐官方 ZCode 4.0.0 专项规格（W10–W17）

> **状态**：已立项（W10 实施基线）  
> **适用范围**：`packages/zcode-cua-helper/native/reverse/src/win/`、`binding.gyp`（仅 `ax_native_win` target）、`runtime/cua-helper/`、Electron Desktop / CLI SEA 双架构交付链与 Windows CUA 验收门禁。  
> **对照基线**：官方 ZCode 4.0.0 Windows 原生插件（`win32-x64`: 839,576 B / sha256 `ad498f44…`；`win32-arm64`: 966,040 B / sha256 `2a36eb15…`）与本仓 W9b 收官产物（台账 100，x64: 478,720 B / sha256 `8732ef56…`）。

---

## 1. 对齐总目标与量化完成标准

本规格定义将 Windows CUA 原生插件由 W9b 单文件补丁链升级为**自主维护的多 TU C++17 工程**，最终由本仓源码独立编译产出 `win32-x64`（PE Machine `0x8664`）与 `win32-arm64`（PE Machine `0xaa64`）双架构 `ax_native.node`，经统一物理包含源 `packages/zcode-cua-helper/runtime/cua-helper/` 同时供给 Electron Desktop 双架构安装包与 CLI SEA 双架构产物，在 Windows 10/11（x64 与 ARM64 原生及 Prism x64）上实现与官方 ZCode 4.0.0 **导出面、行为状态机、错误码、并发套间模型、视觉反馈与安全保护 100% 对齐**。

### 1.1 零妥协红线

1. **97 个 N-API 导出面**：与 `packages/zcode-cua-helper/tools/ax-native-expected-win.txt` 逐名 100% 一致（含 16 个 Ghost 导出及 `ghostPaletteSelftest`）；36 条参数校验 `TypeError` 文案逐字一致；同步 vs `Promise` 返回形态 100% 一致（含 `holdKeyGlobalAsync` 最终返 `Promise<boolean>`、`pasteboardBeginProvidedPaste` 非法 `format` 同步返 `{ok:false, error:"unsupported_format", token:0}`、`elementPatternCallAsync` 未知 pattern 同步返 `false`）。
2. **PE 12 标准 DLL 洁净导入面**：
   - 严格收敛为：`KERNEL32.dll`、`USER32.dll`、`GDI32.dll`、`dwmapi.dll`、`ADVAPI32.dll`、`SHELL32.dll`、`ole32.dll`、`OLEAUT32.dll`、`VERSION.dll`、`d3d11.dll`、`api-ms-win-core-winrt-error-l1-1-1.dll`、`api-ms-win-core-winrt-l1-1-0.dll`；
   - 非 WinRT `api-ms-win-core-*` 导入数 `=== 0`（禁止链接 `windowsapp.lib`）；
   - 严禁静态链接 `shcore.lib`（`displays()` 动态加载 `Shcore.dll!GetDpiForMonitor`）；
   - `dwmapi.dll` 仅静态导入 `DwmFlush`（全工程 `DwmGetWindowAttribute` 统一走运行时 `LoadLibraryW(L"dwmapi.dll") + GetProcAddress` 动态封装）；
   - `SHELL32.dll` 至 W12 收口为严格 2 项（`SHCreateItemFromParsingName` 与 `SHGetPropertyStoreForWindow`，无 `SHGetFileInfoW`）；
   - Delay Import 仅含 `node.exe`（至 W11 起包含 `napi_add_env_cleanup_hook`）。
3. **跨平台无损**：严禁修改 `binding.gyp` 第 57 行之后的 macOS targets，严禁破坏任何 macOS CUA 实现与 `verify:mac` 门禁。

### 1.2 受控有意边界（仅此 2 项）

| 编号 | 差异点 | 官方 4.0.0 现状 | 本仓受控实现与理由 | 替换/对齐条件 |
| --- | --- | --- | --- | --- |
| **B1** | `processExecutablePath(pid)` 路径查询 API | WGC/锁屏路径已用 `OpenProcess(0x1000) + QueryFullProcessImageNameW(32768 wchar)`，仅 `processExecutablePath` 分支仍用 `K32GetModuleFileNameExW(MAX_PATH)` | 统一复用 `OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION) + QueryFullProcessImageNameW(32768 wchar)` 并补齐 `std::isfinite && std::floor(raw) == raw` 校验，避免跨架构受限进程查询失败与 >260 字符长路径截断 | 仅在发现消费方依赖 `MAX_PATH` 截断行为时复评 |
| **B2** | `napi_add_env_cleanup_hook` 清理覆盖面 | 官方仅回收低级输入钩子线程 | 在完整对齐官方回收 LL Hook 线程基础上，额外按确定顺序兜底回收活跃 HoldKey、Ghost 覆盖线程、ProvidedPaste 常驻 Owner 线程、残留 `EnableWindow(FALSE)`/`WS_EX_NOACTIVATE` 双层防抢焦护盾与 RAII 元素缓存表，根除 `worker_threads` 热卸载 `std::terminate`/UAF/目标窗口永久卡死风险 | 长期保留，属于纯防御性资源清理增强，无对外可观测行为分歧 |

---

## 2. 多 TU 源码架构与工程铁律

### 2.1 三大 C++ 多 TU 工程铁律

1. **禁止头文件 `static` 可变全局状态**：所有跨 TU 全局状态唯一定义在 `src/win/ax_win_state.cc`（模块私有状态定义在各自 `.cc` 的匿名命名空间内），头文件仅提供 `extern` 声明、`inline constexpr` 只读常量或函数访问器，杜绝多 TU 静默状态撕裂。
2. **强制 `SafeAsyncWorker` 异常隔离基类**：`binding.gyp` 同时开启 `NAPI_DISABLE_CPP_EXCEPTIONS` 与 MSVC `ExceptionHandling: 1`。经核查 `node_modules/node-addon-api/napi-inl.h:5189-5199`，`NAPI_DISABLE_CPP_EXCEPTIONS` 下 `Napi::AsyncWorker::OnExecute()` 不包裹 `try/catch`，任何逃逸的 `winrt::hresult_error` 或 STL 异常都会触发 `std::terminate()`。因此全部 22 个具名 `AsyncWorker` 一律继承 `SafeAsyncWorker : public Napi::AsyncWorker`，由基类 `void Execute() final` 统一挂载 `ScopedDpiAwareness` 并全捕获 `winrt::hresult_error` / `std::exception` / `...`，并要求每个子类覆写 `OnError(const Napi::Error&)` 按契约结算 `Promise`。
3. **GUID 单一物化归属 + 零 `#pragma comment(lib, ...)`**：全工程仅允许 `src/win/guids_win.cc` 唯一一处 `#include <initguid.h>`，严禁 `ax_win_shared.h` 与其他 `.cc` 包含 `<initguid.h>`；所有库依赖唯一收口于 `binding.gyp` 的 `VCLinkerTool.AdditionalDependencies`（含静态 `uuid.lib`）。

### 2.2 文件归属矩阵（`packages/zcode-cua-helper/native/reverse/`）

| 文件路径 | 职责与唯一所有者边界 |
| --- | --- |
| `tools/gen-ghost-palette-header.mjs` | 薄常量头生成与校验脚本（支持 `--check`），以 `data/ghost-shared-constants.json` 为单一事实源生成 `src/win/ghost_palette_generated.h` |
| `src/win/ghost_palette_generated.h` | 自动生成的只读 `inline constexpr` 11 色调色板与 FNV-1a 常量头（零 `static`、勿手改） |
| `src/win/ax_win_shared.h` | 跨 TU 类型定义、`SafeAsyncWorker` 异常隔离基类、`ScopedDpiAwareness`、RAII `ScopedHandle`/`ComPtr`/`ScopedComInit`、`DynamicDwmGetWindowAttribute`/`DynamicGetDpiForMonitor`/`DynamicSetThreadDpiAwarenessContext`、`MarkMutation`/`SendTaggedInput`/`SetTaggedCursorPos` 与全 97 导出函数声明 |
| `src/win/ax_win_state.h` / `ax_win_state.cc` | 全局唯一状态所有者：`g_startup_ok`/`g_startup_error`/`g_com_initialized`/`g_shutting_down`、`g_self_integrity_rid`、`g_dpi_awareness`/`g_dpi_per_monitor_v2`/`g_dpi_awareness_scope`、`g_uia`/`g_element_map`/`g_ref_generation`、`g_mutationSequence`/`g_externalInputSequence`/`g_extraInfoTag`/`g_hooksInstalled`/4 项输入原子计数器、`MarkMutation()`、动态 DLL 加载封装与基础工具实现 |
| `src/win/guids_win.cc` | 全工程唯一允许 `#include <initguid.h>` 的 TU，集中物化 `BHID_EnumItems`/`CLSID_ShellLink`/`PKEY_AppUserModel_ID`/`PKEY_Link_TargetParsingPath`/`PKEY_Link_Arguments`/WIC/UIA GUID |
| `src/win/ax_win_module.cc` | `InitModule`（启动态初始化与 `NODE_API_MODULE(ax_native_win, InitModule)`）、97 导出注册表、健康探针（5 导出）、DPI/显示器（动态 `Shcore.dll`）、进程路径、提权判定、窗口/应用基础列表（14 导出） |
| `src/win/ax_win_uia.cc` | UIA COM 访问与元素注册表缓存、`ParseRef`/`MakeRef`/`ResolveRefToElement`、ControlType 角色映射、全 Pattern 读写、`captureApp`/`elementAtPoint`/`readElement`/`performAction`/`setValue`/`selectText`/`setFocused`/`scrollElement`/`getWindowId`/`getDispatchWindowId`/`winAxElement*` 及 5 路 UIA 异步导出（17 导出） |
| `src/win/screen_capture_win.cc` | WinRT `Graphics.Capture` 截图引擎、WIC PNG 编码、复合截图、`screenCaptureProbeWindows`/`isScreenCaptureSupported`/`screenCaptureStatus` 与应用图标 PNG 提取（8 导出） |
| `src/win/surface_menu_win.cc` | `EnumTopWindows`/`AppEntryToJs`、`frameWindowContext`、`getForegroundRootWindowId`、`restoreForegroundWindow`、`classifyPostMessageDelivery`、`enumerateSurfacesForFrame` 与后续双层防抢焦盾（5 导出） |
| `src/win/input_hook_win.cc` | 全局输入（`SendInput`/`ParseChord`/按住键追踪与取消）、PostMessage 5 路投递、`windowsOperationScene` 与后续 LL 钩子线程及点击关联门控（26 导出） |
| `src/win/clipboard_win.cc` | 异步剪贴板读写与延迟渲染 ProvidedPaste 宿主窗（`ZCodeCuaProvidedPasteOwner`）及 3 路 `SafeAsyncWorker`（6 导出） |
| `src/win/ghost_cursor_win.cc` | Ghost 16 导出（含 `ghostPaletteSelftest` 消费 `ghost_palette_generated.h`）与覆盖窗线程（保留唯一静态 `dwmapi.dll!DwmFlush` 调用点）（16 导出） |
| `src/win/app_launch_win.cc` | `activateApplication`/`activateApplicationByAumid`/`activateWindow`、`LaunchApplicationWorker`、`InstalledApplicationsWorker`（5 导出） |

### 2.3 环境卸载清理钩子顺序契约（W11 启用 `env.AddCleanupHook`）

```text
[1] g_shutting_down = true (atomic release)
 └──► [2] 取消全部活跃 HoldKey 并发送带 tag 的 KEYUP/MOUSEUP 防止卡键
       └──► [3] 向 LL Hook 线程投递 WM_QUIT → WaitForSingleObject → 两次 UnhookWindowsHookEx
             └──► [4] 向 Ghost 覆盖窗投递 WM_CLOSE → join() 释放 GDI/DIB
                   └──► [5] 向 ProvidedPaste Owner 线程投递 WM_CLOSE → join()（Owner/token 匹配时恢复剪贴板）
                         └──► [6] 遍历双层防抢焦护盾表，恢复全部残留 EnableWindow(FALSE)/WS_EX_NOACTIVATE 窗口
                               └──► [7] 清空 RAII 元素缓存表 → Release g_uia → 配对 CoUninitialize()
```

---

## 3. 22 个具名 `AsyncWorker` 与 97 个 N-API 导出契约

### 3.1 22 个具名 `AsyncWorker` 全表（覆盖全部 24 个异步导出）

全部 22 个 Worker 均须继承 `SafeAsyncWorker` 并传入与官方完全一致的 N-API resource name 字符串：

| # | Worker 类名（resourceName） | 所属 TU | 承载 JS 导出 | COM 套间 | 落地阶段 |
| --- | --- | --- | --- | --- | --- |
| 1 | `InstalledApplicationsWorker` | `app_launch_win.cc` | `listInstalledApplicationsAsync` | STA | W10（已继承 `SafeAsyncWorker`） |
| 2 | `LaunchApplicationWorker` | `app_launch_win.cc` | `launchApplicationAsync` | STA | W10（已继承 `SafeAsyncWorker`） |
| 3 | `ProvidedPasteBeginWorker` | `clipboard_win.cc` | `pasteboardBeginProvidedPaste` | 宿主线程 | W10（已继承 `SafeAsyncWorker`）→ W13 升级 |
| 4 | `ProvidedPasteReadWorker` | `clipboard_win.cc` | `pasteboardAwaitProvidedRead` | 无/等待 | W10（已继承 `SafeAsyncWorker`）→ W13 升级 |
| 5 | `ProvidedPasteFinishWorker` | `clipboard_win.cc` | `pasteboardFinishProvidedPaste` | 宿主线程 | W10（已继承 `SafeAsyncWorker`）→ W13 升级 |
| 6 | `ScreenCaptureWorker` | `screen_capture_win.cc` | `captureMonitorPngAsync`、`captureWindowPngVerifiedAsync` | MTA | W12 |
| 7 | `ScreenCaptureCompositeWorker` | `screen_capture_win.cc` | `captureWindowPngCompositeAsync` | MTA | W12 |
| 8 | `ApplicationIconWorker` | `screen_capture_win.cc` | `applicationIconPngAsync` | STA | W12 |
| 9 | `ClipboardReadWorker` | `clipboard_win.cc` | `readClipboardTextAsync` | 无 | W13 |
| 10 | `ClipboardWriteWorker` | `clipboard_win.cc` | `writeClipboardTextAsync` | 无 | W13 |
| 11 | `PostMessageClickWorker` | `input_hook_win.cc` | `postMessageClickAsync` | 无 | W14 |
| 12 | `PostMessageCharWorker` | `input_hook_win.cc` | `postMessageCharAsync` | 无 | W14 |
| 13 | `PostMessageKeyWorker` | `input_hook_win.cc` | `postMessageKeyAsync` | 无 | W14 |
| 14 | `PostMessageScrollWorker` | `input_hook_win.cc` | `postMessageScrollAsync` | 无 | W14 |
| 15 | `PostMessageDragWorker` | `input_hook_win.cc` | `postMessageDragAsync` | 无 | W14 |
| 16 | `HitTestInvokeWorker` | `ax_win_uia.cc` | `hitTestInvokeAtPointAsync` | MTA + 4s 看门狗 | W14 |
| 17 | `PatternCallWorker` | `ax_win_uia.cc` | `elementPatternCallAsync` | MTA + 4s 看门狗 | W14 |
| 18 | `AccelInvokeWorker` | `ax_win_uia.cc` | `invokeAcceleratorAsync` | MTA + 4s 看门狗 | W14 |
| 19 | `ElementValueReadWorker` | `ax_win_uia.cc` | `elementValueReadAsync` | MTA + 4s 看门狗 | W14 |
| 20 | `SetValueReadbackWorker` | `ax_win_uia.cc` | `setValueReadbackAsync` | MTA + 4s 看门狗 | W14 |
| 21 | `TypeTextOutcomeWorker` | `input_hook_win.cc` | `typeTextGlobalAsync` | 无 | W15 |
| 22 | `WinBoolWorker` | `input_hook_win.cc` | `clickAtPointAsync`、`holdKeyGlobalAsync` | 无 | W15 |

### 3.2 97 个 N-API 导出分域归属清单

- **`ax_win_module.cc`（14）**：`isTrusted`、`probeAccessibility`、`probeAccessibilityStatus`、`isInteractiveSession`、`startupError`、`isTargetElevated`、`displays`、`cursorPoint`、`dpiAwarenessInfo`、`processExecutablePath`、`listApplications`、`listWindows`、`applicationInfo`、`applicationInfoByAumid`
- **`ax_win_uia.cc`（17）**：`captureApp`、`elementAtPoint`、`readElement`、`performAction`、`setValue`、`selectText`、`setFocused`、`scrollElement`、`getWindowId`、`getDispatchWindowId`、`winAxElementFromToken`、`winAxElementRelease`、`elementValueReadAsync`、`setValueReadbackAsync`、`elementPatternCallAsync`、`hitTestInvokeAtPointAsync`、`invokeAcceleratorAsync`
- **`screen_capture_win.cc`（8）**：`captureWindowImage`、`captureWindowPngVerifiedAsync`、`captureMonitorPngAsync`、`captureWindowPngCompositeAsync`、`isScreenCaptureSupported`、`screenCaptureStatus`、`screenCaptureProbeWindows`、`applicationIconPngAsync`
- **`surface_menu_win.cc`（5）**：`frameWindowContext`、`getForegroundRootWindowId`、`restoreForegroundWindow`、`classifyPostMessageDelivery`、`enumerateSurfacesForFrame`
- **`input_hook_win.cc`（26）**：`moveTo`、`mouseDown`、`mouseUp`、`drag`、`scrollAt`、`clickAtPoint`、`clickAtPointAsync`、`typeTextGlobal`、`typeTextGlobalAsync`、`pressKeyGlobal`、`keyDownGlobal`、`keyUpGlobal`、`holdKeyGlobal`、`holdKeyGlobalAsync`、`preventActivation`、`reenableActivation`、`isFocusStealPrevented`、`cancelPendingInputHolds`、`cancelInputHoldsForSession`、`hasActiveInputHolds`、`postMessageScrollAsync`、`postMessageKeyAsync`、`postMessageCharAsync`、`postMessageClickAsync`、`postMessageDragAsync`、`windowsOperationScene`
- **`clipboard_win.cc`（6）**：`readClipboardTextAsync`、`writeClipboardTextAsync`、`pasteboardBeginProvidedPaste`、`pasteboardMarkProvidedPasteDispatched`、`pasteboardFinishProvidedPaste`、`pasteboardAwaitProvidedRead`
- **`ghost_cursor_win.cc`（16）**：`ghostInit`、`ghostShow`、`ghostHide`、`ghostMove`、`ghostClickRipple`、`ghostBeginAction`、`ghostBeginActionWithTitle`、`ghostEndAction`、`ghostSetEnabled`、`ghostSetMultiCursorEnabled`、`ghostSetCapture`、`ghostSetRequestSession`、`ghostRemoveSession`、`ghostSessionTurnEnd`、`ghostState`、`ghostPaletteSelftest`
- **`app_launch_win.cc`（5）**：`activateApplication`、`activateApplicationByAumid`、`activateWindow`、`launchApplicationAsync`、`listInstalledApplicationsAsync`

### 3.3 关键契约错误码族（W10–W16 渐进收齐）

- **WGC 截屏（10 码）**：`invalid_target`、`target_changed`、`busy`、`timeout`、`device_lost`、`unavailable`、`too_large`、`encode_failed`、`unsupported`、`capture_failed`
- **剪贴板（5 态）**：`busy`、`unavailable`、`invalid_data`、`too_large`、`write_failed`
- **ProvidedPaste**：`unsupported_format`（非法 format 同步返回普通对象）、`pasteboard_write_failed`、`unknown_paste_token`、`pasteboard_read_timed_out`、`pasteboard_changed_during_paste`、`worker_error`
- **PostMessage & UIA 防重放/动作**：`invalid_target`、`refused`、`invalid_button`、`invalid_chord`、`invalid_coordinates`、`invalid_amount`、`invalid_direction`、`empty_text`、`screen_to_client_failed`、`out_of_range`、`focus_missing`、`menu_hit_mismatch`、`foreign_child`、`failed`、`possibly_failed`、`possibly_failed_target_changed`、`possibly_sent`、`worker_failed`、`busy`、`timeout`、`unavailable`、`unsupported`、`miss`、`invoked`、`token_unknown`、`illegal_argument`、`invalid_element`、`action_unsupported`、`action_failed`、`api_disabled`、`cannot_complete`
- **启动态诊断（8 串）**：`COM apartment conflict (RPC_E_CHANGED_MODE)`、`CoInitializeEx failed`、`ProcessIdToSessionId failed`、`process is in Session 0 (no interactive desktop)`、`GetThreadDesktop returned NULL`、`GetUserObjectInformationW(UOI_NAME) failed`、`non-interactive desktop '<name>'`、`CoCreateInstance(CUIAutomation) failed`（兜底 `unknown startup failure`）

---

## 4. 分阶段里程碑（W10–W17）

```text
W10（多TU拆分 + SafeAsyncWorker/guids_win + 12-DLL洁净 + x64/arm64双架构CI前移 + 门禁补接）
 └──► W11（启动态COM/Session/DPI/Integrity底座 + EnvCleanup + MarkMutation/SendTaggedInput + 元素缓存）
       ├──► W12（WGC CreateFreeThreaded + 复合截图弹窗合成 + UWP/SHCreateItemFromParsingName图标）
       ├──► W13（多格式ProvidedPaste + 异步剪贴板5态错误码）
       └──► W14（Surface 5路归属 + 11类名/9宿主54格矩阵 + 21字段frameWindowContext + 双层防抢焦盾 + 10路Worker）
             ├──► W15（WH_MOUSE_LL/KB_LL钩子 + 激活g_extraInfoTag + 按住追踪取消 + 操作关联门控）
             └──► W16（Ghost RegisterClassW + DIB脏矩形 + 徽章 + 贝塞尔动画 + 遮挡 + 16导出）
                   └──► W17（droraCuaRuntime双架构物理包含 + Desktop/CLI SEA/Release闭环 + 双端真机终验换装）
```

- **W10（本批）**：退役 `generate-win-rebuilt.py` 与旧单体 `src/ax_native_win.cc`，按 §2.2 完成 10 `.cc` + 3 `.h` 多 TU 拆分与 `SafeAsyncWorker` / `guids_win.cc` / 动态 `DwmGetWindowAttribute` / `gen-ghost-palette-header.mjs` 落地，收敛 `binding.gyp` 依赖（删除 `windowsapp.lib`/`dxgi.lib`，补 `dwmapi.lib`/`uuid.lib`，开 `/std:c++17 /W4`），前移 x64+arm64 双架构 CI、PE 基线门禁与全量自动化测试接通，保持 W9b 97 导出零退化。
- **W11**：主线程 MTA 启动态诊断（COM/Session 0/桌面名/UIA）、DPI 启动缓存、`TokenIntegrityLevel` 相对提权判定、`IsLockScreenOrLogonProcess` 纯函数、`napi_add_env_cleanup_hook`、RAII 双索引元素缓存（含 `ptr:%d:%p` 与 `token_unknown`）、`MarkMutation()`/`SendTaggedInput()` 接入、长路径/长标题/ControlType 补齐。
- **W12**：WGC 迁入 MTA `ScreenCaptureWorker`/`ScreenCaptureCompositeWorker`（`CreateFreeThreaded` + 事件等待 + 10 错误码 + `MapWgcHresultToError`）、复合截图弹窗合成与二次复核、真实锁屏/安全桌面门禁、`ApplicationIconWorker`（STA + `SHCreateItemFromParsingName` + `IShellItemImageFactory`，移除 `SHGetFileInfoW`）。
- **W13**：`ClipboardReadWorker`/`ClipboardWriteWorker`（250ms `timed_mutex` + 8×10ms + 5 态错误码）与单常驻 `ZCodeCuaProvidedPasteOwner` 线程、64 MiB 多格式快照（含 `CF_ENHMETAFILE`）、`text/md/html` 精确 CF_HTML 模板与 `WM_DESTROYCLIPBOARD` 冲突检测。
- **W14**：`enumerateSurfacesForFrame` 0-based Z 序 + 12 项过滤装饰 + 5 路归属、`classifyPostMessageDelivery` 全 11 类名/9 宿主 54 格矩阵、`frameWindowContext` 21 字段、双层防抢焦 RAII 护盾、PostMessage 5 路 Worker + UIA 5 路 Worker（独立 MTA + 4s 看门狗 + RichEdit + 15 动作别名）。
- **W15**：32-bit 非零 `g_extraInfoTag` 激活、`WH_MOUSE_LL`/`WH_KEYBOARD_LL` 独立钩子线程（零阻塞原子计数）、按住键追踪取消、`WinBoolWorker`（修复 `holdKeyGlobalAsync` 返 `Promise<boolean>`）与 `TypeTextOutcomeWorker`、点击关联门控。
- **W16**：Ghost 覆盖窗重构（`RegisterClassW`、`ZcodeGhostCursorOverlay`、`CreateDIBSection` + `UpdateLayeredWindowIndirect` 脏矩形、2× `DwmFlush`、`Microsoft YaHei UI` 65 级灰度字形胶囊徽章、8/80/250ms 定时器、贝塞尔动画、遮挡淡出与 16 导出 `"multi"` 键状态机）。
- **W17**：双架构物理包含资产治理、Desktop + CLI SEA 全链适配与 Release 闭环、双端真机终验与换装入库。

---

## 5. 双架构交付与物理包含方案（`win32-x64` + `win32-arm64`）

1. **构建归档**：`build-rebuilt.mjs --arch=x64|arm64` 单架构清 `build/` → `node-gyp configure --arch=<arch> --target=44.7.0` → MSBuild Release → 校 PE Machine（`0x8664`/`0xaa64`）→ 归档至 `out/<arch>/Release/ax_native_win.node`（防双架构互覆），并保留 `build/Release/ax_native_win.node` 兼容本地单编。
2. **唯一物理包含源**：`packages/zcode-cua-helper/runtime/cua-helper/` 为 Desktop 与 CLI SEA 唯一物理包含 `sourceRoot`：
   - `runtime/cua-helper/package.json` 扩展向后兼容可选键 `droraCuaRuntime.windows.nativeAddonsByArch: { x64: "build/Release/ax_native.node", arm64: "build/Release/win32-arm64/ax_native.node" }`；
   - `packages/desktop/scripts/windows-cua-helper-assets.mjs` 将契约解析拆分为 `sourceAddon`（按 `targetArch` 读取与校验物理包含/PE Machine）与 `packagedAddon`（固定落盘为 `build/Release/ax_native.node`，同构官方 4.0.0 安装包布局）；
   - `packages/services/src/cua-permission-broker/windowsCuaDevRuntime.ts` 透传 `options.arch ?? process.arch` 并放宽 `hasExactKeys` 支持可选 `nativeAddonsByArch`；
   - `apps/drora-cli/packages/cli/scripts/sea-cua-runtime-assets.mjs` 按 `nativeAddonsByArch?.[arch] ?? nativeAddon` 选包并经 `readPeArchs` 强校验；
   - `helperAddonLoader.ts` 仅保留裸开发态按 `process.arch` 回退定位对应架构 addon，不重复实现第二套 manifest 校验（W17 同批同步刷新双份 `parity-helper-js*-baseline.json` 与 `runtime/cua-helper/dist/windows-helper.js`）；
   - W17 废弃重复副本 `native/ax_native_win.node`，并将官方 CI x64 参照物迁至 `native/reverse/baseline/official-4.0.0-win-x64.node`。
3. **Release 流水线（`.github/workflows/release.yml`）**：
   - Desktop job 启用 `win/arm64` 矩阵，L154 透传 `ZCODE_TARGET_OS/ARCH` 且 L174 改用 `--skip-prepare --skip-build` 消除重复构建，保留双架构 `latest.yml` 合并；
   - CLI SEA job 新增 `win-arm64` 矩阵项（交叉编译态校验 PE `0xaa64` + `NODE_SEA_FUSE_` 替代执行 `--version`）；
   - 发布完整性校验拆分为 7 项独立断言（Desktop win-x64/win-arm64/mac-x64/mac-arm64 + CLI SEA win-x64/win-arm64 + mac/linux SEA）。

---

## 6. 三层诚实验收标准

| 层级 | 执行环境 | 触发时机 | 量化通过标准 |
| --- | --- | --- | --- |
| **Layer 1：CI 无头自动化门禁** | GitHub Actions（`ubuntu-latest` + `windows-2022` + `windows-11-arm` + `macos-latest`） | 每次 PR/Push 自动阻断 | x64+arm64 编译 0 错 0 告警；`gen-ghost-palette-header.mjs --check` PASS；`check-win-pe-baseline.mjs`（按阶段 `--stage=w10..w17`/`--strict`）PASS；97 导出零漂移；`probe-matrix-win97.mjs`（x64 `--mode=diff` 0 DIFF / arm64 `--mode=single` 全绿）；16 路并发期间主线程心跳 p95 `< 50ms`、max `< 150ms`；20 轮 `worker_threads` 强杀零 `std::terminate`；C++ 故障注入单测 PASS；`e2e-fork-win.cjs --addon <新编产物>` 双模式 PASS；`windowsCuaPackaging`/`windowsCuaRuntime`/`cuaLazyLaunchBridge`/`build-sea` 单测与 macOS `verify:mac` 全绿。 |
| **Layer 2：Win11 真机无人值守双宿主 9 域 E2E** | Parallels Win11 24H2 ARM64（Prism x64 对官方 x64 + 原生 ARM64 对官方 arm64） | 每批换装前 + 发版终验 | `tools/verify-win-alignment.mjs --live --arch=both` 在 5 类自托管靶标（覆盖全部 11 宿主类名）跑通 9 域 0 DIFF；`tools/win-broker-full-e2e.cjs` 23/23 MATCH；100 轮并发压测 0 崩溃、静置 3s 后 GDI/USER/内核句柄净增 `≤ 5`、独占真机事件循环抖动 `< 30ms`。严格不触发真锁屏或 UAC 弹窗。 |
| **Layer 3：受控管理员/发版专项检查** | Parallels Win11 管理员脚本 `tools/run-win-privileged-matrix.ps1` + 发版前宿主机按键 | W11/W14/W17 及 Release 前 | ① SYSTEM 计划任务在 Session 0 实证 `isInteractiveSession()===false`、`startupError()==="process is in Session 0 (no interactive desktop)"`、`screenCaptureStatus()==="denied"`；② High + Medium 双令牌交叉验证 UIPI（`Medium→High` 返 `true`/`refused`，`High→High` 返 `false`/放行）；③ 发版前人工触发真实锁屏与 UAC 安全桌面，确认探针日志记录 `screenCaptureStatus()` 瞬切 `"unknown"` 且解锁后自动恢复 `"granted"`（报告单独标注，不冒充无人值守门禁）。 |
