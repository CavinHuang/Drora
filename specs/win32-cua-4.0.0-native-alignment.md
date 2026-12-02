# Windows CUA 原生插件（`ax_native.node`）对齐官方 ZCode 4.0.0 专项规格（W10–W17）

> **状态**：W10 已落地（多 TU 工程底座）；W11 启动态底座已落地（见 §7，待 CI 双架构实编与真机双端验收）  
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
| `src/win/ax_win_shared.h` | 跨 TU 类型定义、`SafeAsyncWorker` 异常隔离基类、`ScopedDpiAwareness`、RAII `ScopedHandle`/`ComPtr`（含 `ComPtr::AddRefed`）/`ScopedComInit`、`ElementCacheEntry` 与元素缓存 `extern` 声明、`DynamicDwmGetWindowAttribute`/`DynamicGetDpiForMonitor`/`DynamicSetThreadDpiAwarenessContext`/`DynamicSetProcessDpiAwarenessContext`、`MarkMutation`/`SendTaggedInput`/`SetTaggedCursorPos`、W11 启动态/会话/完整性/锁屏/窗口基础查询与 `Shutdown*` 分模块回收声明（§7.4）与全 97 导出函数声明 |
| `src/win/ax_win_state.h` / `ax_win_state.cc` | 全局唯一状态所有者：`g_startup_ok`/`g_startup_error`/`g_com_initialized`/`g_shutting_down`、`g_self_integrity_rid`/`g_self_integrity_queried`、`g_dpi_awareness`/`g_dpi_per_monitor_v2`/`g_dpi_awareness_scope`、`g_uia`/`g_uia_mutex`、`g_active_envs`/`g_com_init_envs`/`EnvCleanupCtx`（env 生命周期）、元素缓存 `g_element_lru`/`g_element_by_ref`/`g_element_by_host`/`g_element_map_mutex`/`g_ref_generation`、`g_held_chords`/`g_held_chords_mutex`/`g_held_chord_seq`、`g_mutationSequence`/`g_externalInputSequence`/`g_extraInfoTag`/`g_hooksInstalled`/4 项输入原子计数器、`MarkMutation()`、动态 DLL 加载封装、启动态纯函数（`InitDpiAwareness`/`CheckInteractiveSession`/`QueryProcessIntegrityRid`/`QueryPidIntegrityRid`/`TargetExceedsSelfIntegrity`/`IsLockScreenOrLogonProcess`/`IsInputDesktopDefault`）与窗口/进程基础工具（`WindowTextOf`/`EnumVisibleAppWindows`/`FindMainWindowOfPid`/`TryGetPackagedAumid`） |
| `src/win/guids_win.cc` | 全工程唯一允许 `#include <initguid.h>` 的 TU，集中物化 `BHID_EnumItems`/`CLSID_ShellLink`/`PKEY_AppUserModel_ID`/`PKEY_Link_TargetParsingPath`/`PKEY_Link_Arguments`/WIC/UIA GUID |
| `src/win/ax_win_module.cc` | `InitModule`（W11 启动状态机 ①DPI → ②COM/Session/桌面/UIA → ③Integrity → ④缓存 → ⑤`env.AddCleanupHook` 与 `NODE_API_MODULE(ax_native_win, InitModule)`）、`CleanupAddon`（env 清理钩子：按 env 配对 COM、仅最后一个活跃 env 回收全局资源）、97 导出注册表、健康探针（5 导出，只读直返）、DPI/显示器（动态 `Shcore.dll`）、进程路径、相对提权判定、按进程合并的应用列表与主窗口查询（14 导出） |
| `src/win/ax_win_uia.cc` | UIA COM 访问（`AcquireUia`/`IsUiaReady` 唯一入口）与 RAII 双索引元素缓存（`RegisterElementRef`/`LookupElementRef`/`LookupElementByHostKey`/`ResolveElementByRefString`/`ClearElementCache`）、`ParseRef`/`ElementHostKey`/`ResolveRefToElement`、ControlType 角色映射（含 50039/50040）、全 Pattern 读写、`captureApp`/`elementAtPoint`/`readElement`/`performAction`/`setValue`/`selectText`/`setFocused`/`scrollElement`/`getWindowId`/`getDispatchWindowId`/`winAxElement*` 及 5 路 UIA 异步导出（17 导出） |
| `src/win/screen_capture_win.cc` | WinRT `Graphics.Capture` 截图引擎、WIC PNG 编码、复合截图、`screenCaptureProbeWindows`/`isScreenCaptureSupported`/`screenCaptureStatus` 与应用图标 PNG 提取（8 导出） |
| `src/win/surface_menu_win.cc` | `EnumTopWindows`/`AppEntryToJs`、`frameWindowContext`、`getForegroundRootWindowId`、`restoreForegroundWindow`、`classifyPostMessageDelivery`、`enumerateSurfacesForFrame` 与后续双层防抢焦盾（5 导出） |
| `src/win/input_hook_win.cc` | 全局输入（`SendInput`/`ParseChord`/按住键追踪与取消）、PostMessage 5 路投递、`windowsOperationScene` 与后续 LL 钩子线程及点击关联门控（26 导出） |
| `src/win/clipboard_win.cc` | 异步剪贴板读写与延迟渲染 ProvidedPaste 宿主窗（`ZCodeCuaProvidedPasteOwner`）及 3 路 `SafeAsyncWorker`（6 导出） |
| `src/win/ghost_cursor_win.cc` | Ghost 16 导出（含 `ghostPaletteSelftest` 消费 `ghost_palette_generated.h`）与覆盖窗线程（保留唯一静态 `dwmapi.dll!DwmFlush` 调用点）（16 导出） |
| `src/win/app_launch_win.cc` | `activateApplication`/`activateApplicationByAumid`/`activateWindow`、`LaunchApplicationWorker`、`InstalledApplicationsWorker`（5 导出） |

### 2.3 环境卸载清理钩子顺序契约（W11 启用 `env.AddCleanupHook`）

> 落地进度（W11）：[1] [2]（键盘 HoldKey）[4]（WM_CLOSE 投递，线程为 detached 消息循环不 join）[5] [7] 已由 `ax_win_module.cc` 的 `CleanupAddon` 实现；[3] LL Hook 线程回收与 [6] 双层防抢焦护盾分别随 W15、W14 接入同一钩子，届时只需在 `TeardownGlobalResources` 对应位置追加调用，不改变既有顺序。
>
> 生命周期与并发契约（W11 复核后确立）：
> - **按 env 记账**：`InitModule` 以 `new EnvCleanupCtx{ com_initialized }` 登记活跃 env（`g_active_envs` +1），并把它作为 `env.AddCleanupHook` 的 hint；`CleanupAddon(void* hint)` 负责 `delete`。
> - **COM 按线程、按 env 配对**：`CoInitializeEx`/`CoUninitialize` 严格按线程配对。清理钩子只在本 env 自己的 `CoInitializeEx` 成功（`ctx->com_initialized`，含 `S_FALSE`）时、于本 env 线程调用一次 `CoUninitialize()`。禁止用进程级标志代替：线程 A 初始化成功、遇 `RPC_E_CHANGED_MODE` 的线程 B 先退出时，B 若据全局标志调用 `CoUninitialize()` 会摧毁宿主套间。`g_com_initialized` 仅作诊断（持有配对义务的 env 数 `g_com_init_envs` 归零时置 false）。
> - **全局资源只在最后一个活跃 env 退出时回收**：`g_active_envs` 减到 0 才执行 [1]–[7]（`TeardownGlobalResources`）；多环境并发（`worker_threads`）时任一子 env 退出不得令同进程存活 env 的 AX 面失效。各 env 自己的 COM 配对（第 [8] 步）始终执行，且在全局回收之后。
> - **COM Release 一律在锁外**：`g_uia_mutex`、`g_element_map_mutex` 的临界区内只做指针交换与索引增删；`ClearElementCache` 锁内 `swap` 到局部表、`EraseElementLocked` 锁内 `splice` 到 graveyard，ComPtr 析构与 `g_uia->Release()` 都在解锁之后——跨进程 UIA 代理的 Release 可能触发 RPC，持锁调用存在锁内重入死锁风险。

```text
[1] g_shutting_down = true (atomic release)
 └──► [2] 取消全部活跃 HoldKey 并发送带 tag 的 KEYUP/MOUSEUP 防止卡键
       └──► [3] 向 LL Hook 线程投递 WM_QUIT → WaitForSingleObject → 两次 UnhookWindowsHookEx
             └──► [4] 向 Ghost 覆盖窗投递 WM_CLOSE → join() 释放 GDI/DIB
                   └──► [5] 向 ProvidedPaste Owner 线程投递 WM_CLOSE → join()（Owner/token 匹配时恢复剪贴板）
                         └──► [6] 遍历双层防抢焦护盾表，恢复全部残留 EnableWindow(FALSE)/WS_EX_NOACTIVATE 窗口
                               └──► [7] 清空 RAII 元素缓存表 → Release g_uia → 配对 CoUninitialize()
```

清理钩子由 N-API 在**环境所属线程、VM 仍存活**时同步调用，不在 `DllMain`、不持加载器锁，因此允许 COM Release / `CoUninitialize` / 线程 join；严禁把任何回收逻辑搬进 `DllMain`。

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
- **W11（本批已落地，接口/状态所有者/错误码/边界见 §7）**：主线程 MTA 启动态诊断（COM/Session 0/桌面名/UIA）、DPI 启动缓存、`TokenIntegrityLevel` 相对提权判定、`IsLockScreenOrLogonProcess` 纯函数、`napi_add_env_cleanup_hook`、RAII 双索引元素缓存（含 `ptr:%d:%p` 与 `token_unknown`）、`MarkMutation()`/`SendTaggedInput()` 接入、长路径/长标题/ControlType 补齐；同时闭合 W10 真机暴露的 Session 0 自述一致性与 `listApplications` 按进程合并。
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

---

## 7. W11 落地记录：启动态 COM / Session / DPI / Integrity 底座

> 对照证据：官方 ZCode 4.0.0 `win32-x64` `ax_native.node`（sha256 `ad498f44…`）`/usr/bin/objdump -d -M intel` 反汇编；下文地址均为该 x64 二进制的 `.text` 虚拟地址（`arm64` 同构，未逐指令对照）。

### 7.1 状态所有者与写入方

| 状态 | 定义处 | 唯一写入方 | 读取方 |
| --- | --- | --- | --- |
| `g_startup_ok`（初值 `true`） | `ax_win_state.cc` | `SetStartupFailure`（仅 `InitModule` 调用） | 5 健康导出与全部带门禁导出，只读直返 |
| `g_startup_error`（+ `g_startup_error_mutex`） | 同上 | 同上 | `startupError` |
| `g_com_initialized`（诊断） | 同上 | `InitModule` 成功置 `true`；`g_com_init_envs` 归零时置 `false` | 仅诊断；配对以各 env 的 `EnvCleanupCtx` 为准 |
| `g_active_envs` / `g_com_init_envs` | 同上 | `InitModule`（+1）/ `CleanupAddon`（-1） | `CleanupAddon`（决定是否为最后一个活跃 env） |
| `g_shutting_down` | 同上 | `InitModule` 置 `false` / 最后一个活跃 env 的 `CleanupAddon` 置 `true` | W15 LL Hook 线程与按住追踪（预留） |
| `g_uia`（+ `g_uia_mutex`） | 同上 | `InitModule`（接管单例）/ `CleanupAddon`（释放置空） | 仅经 `AcquireUia`/`IsUiaReady` 访问 |
| `g_self_integrity_rid`（初值 `0x2000`）/ `g_self_integrity_queried` | 同上 | `InitModule` ③ | `TargetExceedsSelfIntegrity` |
| `g_dpi_awareness` / `g_dpi_per_monitor_v2` / `g_dpi_awareness_scope`（初值 `-1` / `false` / `"none"`） | 同上 | `InitDpiAwareness`（仅 `InitModule` 调用） | `dpiAwarenessInfo`、`ScopedDpiAwareness` |
| `g_element_lru` / `g_element_by_ref`（+ `g_element_map_mutex`） | 同上 | `ax_win_uia.cc` 的 `RegisterElementRef` / `LookupElementRef`（陈旧摘除）/ `ClearElementCache` | 元素引用解析路径 |
| `g_held_chords`（+ `g_held_chords_mutex` / `g_held_chord_seq`） | 同上 | `input_hook_win.cc` 的 `RegisterHeldChord` / `ReleaseHeldChord` / `ShutdownInputHolds` | 清理钩子；W15 的 `hasActiveInputHolds` |

启动结论是**启动期一次性判定 + 常驻缓存**：导出内不做二次探测，这是与官方「Session 0 自述逐字一致」的前提（台账 101 真机事实 (a)）。失败为**粘滞**：`g_startup_ok` 一旦为 `false` 不在本进程内恢复（与官方全局 `g_startup_ok` 语义一致）。

### 7.2 `InitModule` 状态机与错误码

按蓝图顺序；括号内为官方对照地址。

1. **DPI**（`0x180048098`–`0x18004817c`）：`GetModuleHandleW(L"user32.dll") + GetProcAddress("SetProcessDpiAwarenessContext")`，**不得静态导入**该 API（官方 user32 静态导入仅 `SetProcessDPIAware`）。
   - 在场且 `SetProcessDpiAwarenessContext(PER_MONITOR_AWARE_V2)` 返回 `TRUE` → 经 `GetThreadDpiAwarenessContext`/`GetAwarenessFromDpiAwarenessContext`/`AreDpiAwarenessContextsEqual(ctx,-4)` 验真：`scope="process"`，验真失败 `"none"`（进程级支路不再回退线程级）。
   - 在场但被拒（典型：DPI 感知已由清单/他处设定）→ 直接 `SetThreadDpiAwarenessContext(-4)` 重测：`scope="thread"`，否则 `"none"`。
   - API 缺失 → 先 `SetProcessDPIAware()`（静态导入），再走线程级支路。
   - 结果写缓存供 `dpiAwarenessInfo` 三键直返（键序 `awareness` / `per_monitor_v2` / `scope`，`0x180004b70`）。
2. **COM / Session / 桌面 / UIA**（`0x180048182`–`0x18004829e`），依次且以 `g_startup_ok` 短路：
   - `CoInitializeEx(nullptr, COINIT_MULTITHREADED)`：`RPC_E_CHANGED_MODE` → `COM apartment conflict (RPC_E_CHANGED_MODE)`；其余失败 → `CoInitializeEx failed`；成功（含 `S_FALSE`）→ `g_com_initialized = true`。
   - `CheckInteractiveSession`（`0x180004650`）：`ProcessIdToSessionId` 失败 → `ProcessIdToSessionId failed`；`Session 0` → `process is in Session 0 (no interactive desktop)`；`GetThreadDesktop` 为空 → `GetThreadDesktop returned NULL`；`GetUserObjectInformationW(UOI_NAME)` 失败 → `GetUserObjectInformationW(UOI_NAME) failed`；桌面名非 `default` → `non-interactive desktop '<name>'`。
   - `CoCreateInstance(CUIAutomation)` 失败或空指针 → `CoCreateInstance(CUIAutomation) failed`。
   - `startupError` 兜底串：`unknown startup failure`（`0x1800acab8`）。
   - **桌面名比较为不区分大小写**：官方经 CRT `_wcsicmp` 包装（`0x180083d30`，带 locale 第 3 参）与 `L"default"` 比较；系统默认桌面实际名为 `Default`，区分大小写会在 Session 1 误判。
3. **Integrity**（`0x18004829e`–`0x1800483fa`）：`QueryProcessIntegrityRid(GetCurrentProcess())` 成功则覆写 `g_self_integrity_rid` 并置 `g_self_integrity_queried`；失败保持 `0x2000`。
4. **RAII 元素缓存**无需启动期初始化（见 §7.4）。
5. **`env.AddCleanupHook`**：官方在函数入口登记（`0x180048046`），本仓按蓝图顺序置于末尾；两者对外可观测行为相同。

### 7.3 门禁矩阵（官方被门禁短路时的返回值，反汇编实证）

| 导出 | 官方门禁 | 短路返回 | 证据（跳转目标首个 N-API 调用） | W11 状态 |
| --- | --- | --- | --- | --- |
| `isTrusted` / `probeAccessibility` | `g_uia && g_startup_ok` | `false` | `0x18001ca70` | 已接 |
| `isInteractiveSession` | `g_startup_ok` | `false` | `0x18001cb40` | 已接 |
| `startupError` | `g_startup_ok` | 错误串 / `null` | `0x18001cc00` | 已接 |
| `probeAccessibilityStatus` | 同上 | `{ok:false, axError:"api_disabled"}` | `0x18001ceb0` | 已接 |
| `screenCaptureStatus` | `g_startup_ok`（WGC 就绪未接） | `"denied"` | `0x18001d170` | 仅启动态分支 |
| `isScreenCaptureSupported` | `g_startup_ok`（WGC 就绪未接） | `false` | `0x18006fe00` | 仅启动态分支 |
| `listApplications` / `applicationInfo` / `applicationInfoByAumid` | `g_uia && g_startup_ok` | `null` | `0x18001e5d8` / `0x18001e9f9` / `0x18001f0f5` | 已接 |
| `listWindows` | `g_uia && g_startup_ok`（先于参数校验） | `null` | `0x18002282f` | 已接 |
| `readElement` / `winAxElementFromToken` / `elementAtPoint` / `getWindowId` | `g_uia && g_startup_ok` | `null` | `0x18002e6d3` / `0x18002ed08` / `0x18002f372` / `0x18003b41f` | 已接 |
| `performAction` / `setValue` / `selectText` / `setFocused` / `scrollElement` | `g_uia && g_startup_ok`（先于参数校验） | `{ok:false, axError:"api_disabled"}` | `0x18003c7f1` / `0x18003c9d2` / `0x18003d368` / `0x18003cf54` / `0x18003da35`（均为 `0x180010f10(out, env, 0, "api_disabled")`） | 已接 |
| `captureApp` | `g_uia && g_startup_ok`；目标 RID > 自身 | `null` | `0x18002e320`；完整性 `0x18002d88f` | 已接 |
| `activateApplication` | `g_startup_ok`；自身 RID 已读到且目标 RID > 自身 | `false` | `0x180046edf`；完整性 `0x180046a5f` | 已接 |
| `restoreForegroundWindow` / `activateWindow` | `g_startup_ok` | `false` | `0x1800474dd` / `0x180047d42` | 已接 |
| `activateApplicationByAumid` | `g_startup_ok` | `null` | `0x18001f5e1` | 已接 |
| `getForegroundRootWindowId` | `g_startup_ok` | `Number(0)` | `0x180046fc9` | 已接 |
| `elementValueReadAsync` / `hitTestInvokeAtPointAsync` / `invokeAcceleratorAsync` | `g_uia && g_startup_ok` | `null` | `0x18003af4e` / `0x180030c59` / `0x18003a3fe` | **本批未接**（随 W14 重写 Worker 时接） |
| `enumerateSurfacesForFrame` | `g_uia && g_startup_ok` | `null`（经 `startupError` 同款 env-null 辅助函数 `0x1800025f0`） | `0x1800281e7` | **本批未接** |
| `setValueReadbackAsync` / `elementPatternCallAsync` | `g_uia && g_startup_ok` | 未核实（短路值经辅助函数 `0x180010f10`，未解析） | `0x18003bf27` / `0x180036a40` | **本批未接** |

`listWindows(0)`：官方 `pid <= 0` 返回空数组（`0x180022608`），本仓一致。

`cursorPoint` 不受启动门禁，但以 `GetCursorPos` 的返回值为准：失败（Session 0 等无交互桌面场景）返回 `null`（官方 `0x18001d270`：`0x18001d2bf test eax,eax; jne` 不跳即 `napi_get_null`），不构造 `{x:0,y:0}`。

### 7.4 公共接口（`ax_win_shared.h` 声明）

- 启动态：`SetStartupFailure(const wchar_t*)`、`InitDpiAwareness()`、`CheckInteractiveSession(std::wstring*)`。
- 完整性：`QueryProcessIntegrityRid(HANDLE, DWORD*)`（`TOKEN_QUERY` → 两次 `GetTokenInformation(TokenIntegrityLevel)` → `IsValidSid` → `*GetSidSubAuthorityCount` → `*GetSidSubAuthority(sid, count-1)`，`0x1800049b0`）；`QueryPidIntegrityRid(DWORD, DWORD*)`（`PROCESS_QUERY_LIMITED_INFORMATION`）；`TargetExceedsSelfIntegrity(DWORD)`（严格 `targetRid > g_self_integrity_rid`）。
- 锁屏/桌面纯函数：`IsLockScreenOrLogonProcess(DWORD)`（映像基名小写精确命中 `lockapp.exe` / `logonui.exe` / `winlogon.exe`，`0x1800695e0`）、`IsInputDesktopDefault()`（`OpenInputDesktop(0, FALSE, DESKTOP_READOBJECTS)` + `UOI_NAME` 不区分大小写等于 `default`）。两者本批仅提供定义，W12 的 `IsWgcCaptureRuntimeReady` 复用。
- 锁屏/窗口判定细节：`TryGetPackagedAumid` 对**整个字符串**逐字符校验（`0x18000ca61–0x18000cab1`），任一字符 `<= L' '`、为 `\\` 或 `/` 即判否；首个 `!` 不在 0 号位、其后至少 1 字符、其后不得再有 `!`。
- 窗口基础查询：`WindowTextOf(HWND)`（全工程唯一 `GetWindowTextW` 调用点：`GetWindowTextLengthW` 取长 → `len+1` 动态缓冲，`0x18000d110`）、`EnumVisibleAppWindows(DWORD pid_filter)`（`0x18000c5e0`：可见且 `(ex & (WS_EX_APPWINDOW|WS_EX_TOOLWINDOW)) != WS_EX_TOOLWINDOW`）、`FindMainWindowOfPid(DWORD)`（`0x18000d310`：前台优先 → 跳过最小化/cloaked → 首候选不限尺寸、其后须 ≥50×50 且面积更大 → 无候选回退枚举首窗）、`TryGetValidWindowRect(HWND, RECT*)`（`0x1800753d0`：DWMWA_EXTENDED_FRAME_BOUNDS 优先、回退 GetWindowRect，宽高须均严格 `> 0`）、`BuildWindowObject(env, hwnd, index, &skip)`（`0x1800104f0`：`listWindows` / `captureApp` 共用，宽高任一 `<= 0` 时置 `skip=true`、空标题输出 `null`、`main` 以 `win_pid == fg_pid` 判定、`focused` 以 `hwnd == GetForegroundWindow()` 判定）、`TryGetPackagedAumid(HWND, std::wstring*)`（`0x18000c8b0`）、`MakeWindowEntry(HWND)`（供官方入口构造器使用，`aumid` 仅保留打包应用标识）。
- UIA：`AcquireUia()`（返回独立持有的 `ComPtr<IUIAutomation>`，取代 W10 的借用式 `GetUia`）、`IsUiaReady()`、`ElementHostKey(DWORD, IUIAutomationElement*)`、`RegisterElementRef(ref, el)`、`LookupElementRef(ref)`（严格按完整 `ref` 精确查表 + 锁外 `get_CurrentProcessId > 0` 验活，陈旧则摘除）、`ResolveElementByRefString(ref)`（全工程唯一的 ref 解析入口，直接走 `LookupElementRef`）、`ClearElementCache()`。
- 写路径：`MarkMutation()`、`SendTaggedInput(UINT, LPINPUT)`、`SetTaggedCursorPos(int, int)`。
- 清理：`ShutdownInputHolds()` / `ShutdownGhostOverlay()` / `ShutdownProvidedPaste()`、`RegisterHeldChord(const AxChord&)` / `ReleaseHeldChord(uint64_t)`。
- 动态加载：`DynamicSetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT)`（返回 `1` 应用 / `0` 被拒 / `-1` API 缺失）；`displays()` 继续经 `LoadLibraryW(L"Shcore.dll")` 取 `GetDpiForMonitor`，绝不链接 `shcore.lib`。

### 7.5 相对完整性门禁（UIPI）

`isTargetElevated(pid)`（`0x18003c3c0`）：非 number 或 `pid <= 0` → `false`；否则 `QueryPidIntegrityRid(pid)` 成功且 RID 严格大于 `g_self_integrity_rid`。W10 以 `TokenElevation` 判定，与官方口径不同，已替换。`captureApp(pid[, windowId])` 与 `activateApplication(pid)` 接入同一判定：前者在枚举窗口前直接返回 `null`；后者仅在 `g_self_integrity_queried` 为真时判定（`0x180046a5f`），拒绝返回 `false`。`activateWindow` 的同款门禁（`0x18004792c`）本批未接。

### 7.6 应用列表、主窗口与 `name: null`

- `listApplications()`（`0x18001dee0`）：第一遍标记「存在打包 AUMID 窗口」的 pid；第二遍按 Z 序——无打包窗口的进程每个 pid 仅输出**首窗**，有打包窗口的进程仅输出 AUMID 窗口且同一 `(pid, AUMID)` 仅输出首窗。`name` 为代表窗口标题，空标题输出 `null`（`0x18000fd30`）。修复依据：W10 按顶层窗口逐条输出且空名为 `""`，broker E2E `list_applications` 计数 6 vs 7（台账 101）。
- `AppEntryToJs`（官方入口构造器 `0x18000fd30`）三字段对全部调用方统一：`name` 空标题 → `null`（`0x18000febf`）；`bundle_id` 进程映像路径取不到 → `null`（`0x18000ffde`，如受限进程）；`aumid` 仅打包应用为字符串，其余 `null`（`0x1800101cb`）——`MakeWindowEntry` 只以 `TryGetPackagedAumid` 的结果填充，Win32 应用自设的 AUMID 不输出。Helper 侧 `adaptApp2` 透传并以 `?.` 判空，与官方原生返回形态一致。
- `applicationInfo(pid)`（`0x18001e750`）：门禁先于参数校验；`pid <= 0` → `null`；窗口取 `FindMainWindowOfPid`。
- `applicationInfoByAumid(aumid)`（`0x18001ea80` → `0x18000cbd0` 匹配、`0x18000fd30` 输出）：只以 `TryGetPackagedAumid` 的结果做大小写不敏感匹配，命中后经入口构造器输出；Win32 应用自设的 AUMID 既不参与匹配也不会被输出（非打包 → `null`）。
- `captureApp(pid, windowId?)`（`0x18002d826`、`0x18002d8e7`、`0x18002df70`）：int32 `pid <= 0` 直接 `null`（不得把负 pid 强转 `DWORD` 继续枚举）。第二参未传或不是 number（如 `undefined`）→ 前台优先的主窗口选择（`0x18002daa7`）；第二参是 number 时须为有限整数且 `0 < x <= 2^53-1`，并满足 `IsWindow`、属该 pid、可见、`GetAncestor(GA_ROOT)` 为自身，**任一失败直接返回 `null`，绝不回落主窗口**（`0x18002da46` / `0x18002da7b` → `napi_get_null`）。窗口对象走 `BuildWindowObject(0x1800104f0)`：若 `TryGetValidWindowRect(0x1800753d0)` 失败（宽高任一 `<= 0`，如 `explorer.exe` 的 `0×0` 壳窗 `ApplicationManager_ImmersiveShellWindow`）直接返回 `null`（与 `listWindows` 同过滤，而 `applicationInfo` 不走此过滤）。UIA 遍历走 `RawViewWalker` + **DFS 栈**（`0x18002dc50–0x18002de60`：`FirstChild` → `NextSibling` 依次压栈、`pop_back` 出栈，`visited < 1600` 且 `elements < 400`）。
- `listWindows(pid)`（`0x18002255a`）：门禁先于参数校验；非 number 或 int32 `pid <= 0` → `[]`；枚举走 `EnumVisibleAppWindows(pid)`（`0x18000c5e0`，不再以 `GW_OWNER` 过滤），逐窗走 `BuildWindowObject(0x1800104f0)`，`skip == true`（`0×0` 宽高窗）跳过且不占用 `index`。
- `processExecutablePath(pid)`：非整数（`floor(x) != x`）或 `<= 0` → `null`；路径查询经 `QueryProcessImagePath`（32768 wchar，spec B1）。
- `FileDescriptionOf`：尾随空白（`iswspace`）裁剪，裁剪后为空视为无描述。

### 7.7 写路径打标与写变更序号

全工程 `SendInput` / `SetCursorPos` 的唯一直接调用点是 `SendTaggedInput` / `SetTaggedCursorPos`（`ax_win_state.cc`）。`g_extraInfoTag == 0` 时透明透传（W15 启用后自动全链打标）。**自 W11 起每次实际送达（`SendInput` 返回非 0 / `SetCursorPos` 成功）即 `MarkMutation()`**；W12–W14 新增写路径（如 PostMessage 5 路）应在其投递成功处同样调用。

### 7.8 RAII 元素缓存与元素序列化

- 条目 `ElementCacheEntry { full_ref, ComPtr<IUIAutomationElement> }`，`std::list` LRU（上限 512，与 W10 一致）+ `full_ref` 精确哈希索引 `g_element_by_ref`。
- `full_ref` 正常路径与 W10 **逐字一致**：`rt:<pid>:<id1-id2-…>:generation:<n>`；`GetRuntimeId` 失败时宿主键降级 `ptr:<pid>:<HEX>`（官方 `snprintf("ptr:%d:%p")` 口径，MSVC `%p` 为 16 位大写十六进制无前缀）。**`ptr:` 只是字符串键**：它由本模块在登记时生成，解析时只按完整 `full_ref` 字符串在缓存内精确寻址。
- **统一解析 `ResolveElementByRefString`（直接委派 `LookupElementRef`）**：全部 9 个消费 ref 的导出（`winAxElementFromToken`、`readElement`、`getWindowId`/`getDispatchWindowId`、`performAction`、`setValue`、`selectText`、`setFocused`、`scrollElement`）共用；对齐官方 `0x18000c3a0`——仅按完整 `ref` 字符串做 FNV-1a 精确哈希查表（无剥离 `:generation:<n>` 宿主键回落、无 UIA 树遍历回退、无裸指针扫描），命中后在锁外以 `get_CurrentProcessId(&pid) > 0` 验活，陈旧则锁内剪接进 `graveyard` 并在锁外析构返回 `nullptr`。
- 摘除函数 `EraseElementLocked` 的迭代器参数**必须按值传递**：陈旧摘除路径传入的是 `g_element_by_ref` 节点内的迭代器对象，而函数首句即 `erase` 该节点，按引用接收会使之后对条目的读取成为 use-after-free。
- 摘除/清空一律「锁内剪接、锁外析构」：`EraseElementLocked` 把节点 `splice` 进调用方的 graveyard，`ClearElementCache` 锁内 `swap` 整表到局部；ComPtr 的 COM Release 全部发生在解锁之后（`RegisterElementRef` / `LookupElementRef` 的 graveyard 声明在锁块之外）。
- `winAxElementFromToken` 返回给 JS 的 BigInt 携带一次独立 AddRef，由 `winAxElementRelease` 配对；环境清理时 `ClearElementCache()` 统一释放，W10「缓存引用悬挂到进程退出」的问题随之消除。
- **元素序列化（官方 `0x18000e820`）**：
  - `value`（`0x18000dec0` + `0x18000f642`）：三层顺序读取 `ValuePattern::get_CurrentValue` → `TextPattern::get_DocumentRange()->GetText(-1)` → `LegacyIAccessiblePattern::get_CurrentValue`（任一层拿到非空 BSTR 指针即返回、不继续降级），空串一律输出 `null`。
  - `editable`（`0x18000eef0–0x18000efa9`）：须同时满足 `ValuePattern::get_CurrentIsReadOnly == FALSE` 且 `role` 属于 `{"Edit", "Document", "ComboBox", "Spinner"}`。
  - `actions`（`0x18000e0f0`）：严格顺序 `Invoke`→`"AXPress"`、`Value(IsReadOnly==FALSE)`→`"AXSetValue"`、`Toggle`→`"AXToggle"`、`SelectionItem`→`"AXSelect"`、`ExpandCollapse`→`"AXExpand"` + `"AXCollapse"`、`ScrollItem`→`"AXScrollIntoView"`、`RangeValue`→`"AXSetValue"`、`LegacyIAccessible::get_CurrentDefaultAction` 非空且尚无 `"AXPress"`→`"AXPress"`。
  - `has_menu`（`0x18000fa26–0x18000fab5`）：`actions` 含 `"AXExpand"` 或 `"AXShowMenu"` 时为 `true`，否则 `false`。

### 7.9 有意边界与本批未闭合项

1. `screenCaptureStatus` / `isScreenCaptureSupported` 仅接入 `g_startup_ok` 联动；WGC 就绪判定（官方 `0x18006fbf0`）与「传参返回 `"unknown"` / `false`」的 W10 既有行为留给 W12 一并收敛。
2. `elementValueReadAsync` / `hitTestInvokeAtPointAsync` / `invokeAcceleratorAsync` / `enumerateSurfacesForFrame` 官方同样受 `g_uia && g_startup_ok` 门禁且短路为 `null`（见 §7.3 证据列），`setValueReadbackAsync` / `elementPatternCallAsync` 受同一门禁但短路值未核实；以上本批均未接，随 W14 重写 Worker 时一并处理（属台账 101 的 W14 DIFF 组）。
3. `activateWindow` 的完整性门禁（`0x18004792c`）未接；`activateApplication` 的选窗仍为 W10 的枚举首窗（官方为前台优先 + 主窗口选择）。
4. （已由第二轮复核修复取代）COM 改为按 env、按线程配对，全局资源仅在最后一个活跃 env 退出时回收，见 §2.3。注意官方语义：`g_startup_ok` 为进程级粘滞位，同进程内任一 env 的启动失败会令其余 env 的 AX 面一并 `api_disabled`（本仓与官方一致，未做隔离）。
5. Ghost 覆盖窗线程为 detached 消息循环，清理时经 `WM_CLOSE` 异步回收而不 `join`；W16 重构覆盖窗时改为可 join 线程。
6. `HasActiveInputHolds` / `cancelPendingInputHolds` / `cancelInputHoldsForSession` 仍为 W10 桩返回值，按住追踪的可观测化随 W15 落地（登记表 `g_held_chords` 已就位）。
7. `processExecutablePath` 保留 spec B1 的受控差异（`QueryFullProcessImageNameW` 32768 vs 官方 `K32GetModuleFileNameExW` 260）；对 `pid 4`（System）等受限进程两侧返回是否一致未经本机验证。

### 7.10 独立复核修复记录（W11 启动态底座）

| # | 复核发现 | 根因 | 修复 | 可观测行为 |
| --- | --- | --- | --- | --- |
| 1 | 对以 `rt:` 登记的活跃元素传入合成 `ptr:<任意 pid>:<HEX>`，`winAxElementFromToken` 越权返回 `{ok:true, element}` | `LookupElementByPointer` 按裸指针全表扫描 `g_element_lru`，且不校验 pid；`ptr:` 被当成可反解为指针的引用形态 | 删除 `LookupElementByPointer` / `ParsePtrRef` / `RefData::element_ptr` 及全部指针反查分支；新增统一入口 `ResolveElementByRefString`（§7.8） | 合成 `ptr:` token（含带 `:generation:`）→ `{ok:false, reason:"token_unknown"}`；`readElement` / `getWindowId` → `null`；`performAction` / `setValue` → `invalid_element`；`selectText` → `illegal_argument` |
| 2 | 真正的 `ptr:` 降级条目以宿主键查询时 pid 恒被解析为 0，活跃条目被误判陈旧并摘除 | 宿主键 pid 解析硬编码 `find(':', 3)` / `substr(3, …)`，只对 3 字符前缀 `rt:` 成立 | 按首冒号 / 次冒号解析 pid；`ptr:` 键以键内指针验活 | `ptr:` 宿主键（剥离代次）连续查询均命中且条目不被摘除；`readElement(ptr 宿主键)` 的 `ownerPid` 正确 |
| 2' | Session 0 下 `cursorPoint` 返回 `{x:0,y:0}` | 忽略 `GetCursorPos` 的 `BOOL` 返回值 | 失败即返回 `null`（官方 `0x18001d270`） | `GetCursorPos` 失败 → `null`；成功 → `{x, y}` |
| 3（自查） | `rt:` 元素销毁后按宿主键查询会触发 use-after-free（SIGSEGV） | `EraseElementLocked` 以 `const iterator&` 接收 `g_element_by_ref` 节点内的迭代器，首句 `erase` 该节点后引用悬空 | 迭代器按值传递，键串先拷出 | 陈旧条目被摘除后返回 `nullptr`，进程不崩溃；随后同宿主键的完整 ref 亦不再命中 |

**复验方式与边界**：本机无 Windows 工具链，除 `clang -fsyntax-only` + Windows SDK 桩头语义编译外，另以「真实 `src/win` TU（8 个）+ 可控 Win32/COM 假实现」链接成可 `dlopen` 插件，在 macOS Node 中逐场景调用真实导出并断言（交互会话、前台切换、Session 0、COM 套间冲突 / 失败、非 `default` 桌面、桌面句柄为空、`UOI_NAME` 失败、会话号查询失败、CUIAutomation 创建失败、DPI 四分支、相对完整性、陈旧摘除），并以突变体验证断言有效（分别重新注入缺陷 1、2、2' 与自查缺陷 3，各自恰在对应断言处失败）。该复验覆盖的是控制流与返回形态，不替代 MSVC `/W4 /permissive-` 实编、`check-win-pe-baseline --stage=w11` 与真机双端探针。

### 7.11 独立复核修复记录（第二轮）

| # | 复核发现 | 官方证据 | 修复 | 可观测行为 |
| --- | --- | --- | --- | --- |
| 1 | `captureApp` 对负 pid 强转 `DWORD` 继续枚举；显式传入 number 第二参校验失败后静默回落主窗口 | `0x18002d826`：`test ebx,ebx; jg` 否则 `napi_get_null`；`0x18002da46` / `0x18002da7b` 均为 `napi_get_null` | `pid <= 0` 即返回 `null`；number 第二参任一校验失败即返回 `null`；只有未传/非 number 第二参才走主窗口选择 | `captureApp(0)`、`captureApp(-5)` → `null`；`captureApp(pid, <不可见/属其它 pid/非窗口/0/非整数/NaN/超 2^53-1>)` → `null`；`captureApp(pid, undefined)` → 主窗口 |
| 2 | `TryGetPackagedAumid` 只校验 `!` 之后的后缀；`MakeWindowEntry` 直接取原始 AUMID；`AppEntryToJs` 对空映像路径输出 `bundle_id: ""`（同类缺口：`applicationInfoByAumid` 以原始 AUMID 匹配并输出） | `0x18000ca61–0x18000cab1` 自 `data()` 起遍历整个字符串；`0x180010114` 调 `TryGetPackagedAumid`，`0x1800101cb` 非打包 `aumid` 为 `null`；`0x18000ffde` 空路径 `napi_get_null` | 整串逐字符校验；`MakeWindowEntry` 仅以打包标识填充 `aumid`；空 `exe_path` → `bundle_id: null`；`applicationInfoByAumid` 改为仅以打包标识匹配并经入口构造器输出 | `listApplications` / `applicationInfo` / `captureApp.app`：含路径或空格的 AUMID → `aumid: null`；受限进程 → `bundle_id: null`；`applicationInfoByAumid("<Win32 自设 AUMID>")` → `null` |
| 3 | `CleanupAddon` 以进程级标志配对 COM、持锁 Release、无活跃 env 引用计数 | （设计层缺陷；官方钩子 `0x180054e90` 仅析构钩子对象） | per-env `EnvCleanupCtx` 按线程配对；`g_active_envs` 仅末 env 回收全局资源；全部 COM Release 移出锁外（§2.3） | 主 env + Worker env 并发：Worker 退出后主 env 的 AX 面与元素缓存不受影响；STA 工作线程的 env 退出时不调用 `CoUninitialize`，主线程恰 1 次；无锁内重入死锁 |
| 4 | 5 个 UIA 操作导出未接启动门禁；`selectText` 以 `ParseRef` 误拒合法 `ptr:` 降级 ref | `performAction` `0x18003c7f1`、`setValue` `0x18003c9d2`、`selectText` `0x18003d368`、`setFocused` `0x18003cf54`、`scrollElement` `0x18003da35`：先于参数校验调 `0x180010f10(out, env, 0, "api_disabled")` | 入口先 `IsUiaReady()`；`selectText` 的形态判定改为「`rt:` 可解析或 `ptr:` 结构合法（pid 非零）」 | 启动失败态下 5 导出（含无参调用）统一 `{ok:false, axError:"api_disabled"}`；交互会话下合法 `ptr:` ref 的 `selectText` 不再返回 `illegal_argument` |

**复验**：沿用 §7.10 的可执行复验台，场景扩至 19 个（新增多环境：主 env + 同进程 Worker env；Worker 为 STA 套间冲突线程），并给假对象的 `Release()` 加重入探针（回调需要获取同一把锁的真实导出），使「锁内 Release」表现为可被超时检出的自死锁。突变体验证：对本轮四项分别重新注入缺陷，各自恰在对应断言处失败。

### 7.12 W11 第 1 轮真机验收修复记录（x64 + arm64 双端）

| # | 验收差异 / 回归 | 官方证据 | 修复 | 预期可观测收敛 |
| --- | --- | --- | --- | --- |
| A | `readElement/ref-no-generation` 与 `winAxElementFromToken/real-rt-ref-no-generation`（W11 真回归）：去掉 `:generation:<n>` 的 ref 仍被解析 | `0x18000c3a0`（9 处调用点共用）：仅按完整 ref 字符串做精确哈希查表 + `get_CurrentProcessId > 0` 验活，无宿主键回落亦无树遍历回退 | 移除 `g_element_by_host`、`LookupElementByHostKey`、`ResolveRefToElement`；`ResolveElementByRefString` 直接委派 `LookupElementRef`（精确查表 + 锁外 `get_CurrentProcessId > 0` 验活，陈旧则锁内剪接、锁外析构） | 无代次 ref 在 `readElement` 返 `null`、`winAxElementFromToken` 返 `{ok:false, reason:"token_unknown"}`（`winAxElementRelease` 返 `false`），消除全部 W11 回归 |
| B | Session 1 `listWindows(explorer=1352)` 纳入 `0×0` 壳窗（hwnd 65850 `ApplicationManager_ImmersiveShellWindow`）且 `captureApp(explorer=1352)` 未返 `null`（`startup-state` 28/30） | `0x1800753d0`（`TryGetValidWindowRect`：DWMWA 优先、回退 `GetWindowRect`，宽高均须严格 `> 0`）；`0x1800104f0`（`BuildWindowObject`：失败置 `skip=true`、空标题 `null`、`main`=`win_pid==fg_pid`、`focused`=`hwnd==fg`）；`0x18002255a` `listWindows` 走 `EnumVisibleAppWindows` + `BuildWindowObject`；`0x18002df70` `captureApp` 在 `skip==true` 时返 `null`；`applicationInfo` 不走此过滤 | 新增 `TryGetValidWindowRect`、`BuildWindowObject`；`ListWindows` 改用 `EnumVisibleAppWindows` + `BuildWindowObject`（跳过 `skip`）；`CaptureApp` 在 `skip` 时直接返 `null` | `listWindows(explorer)` → `[]`、`captureApp(explorer)` → `null`、`applicationInfo(explorer)` 仍报 `window_id: 65850`；S1 `startup-state` 30/30 |
| C1 | `captureApp/foreground-pid` 的 `elements[1..3]` 为 `Pane`（0 动作）而非官方的 `TitleBar` / `Button`（各 1 动作） | `0x18002db84` 调 `get_RawViewWalker`；`0x18002dc50–0x18002de60` 为 **DFS 栈**（`FirstChild`→`NextSibling` 依次压栈、`pop_back` 出栈，上限 `visited < 1600`、`elements < 400`） | `CaptureApp` 树遍历由 BFS 队列改为 DFS 栈（同 `1600`/`400` 上限，节点引用移交栈且收尾全释放） | 窗尾 `TitleBar` 及其关闭/最大化按钮与官方同序先出 |
| C2 | `elementAtPoint/explorer-grid` 16/56 步 `$.value` 两侧 str ↔ null 反向 | `0x18000dec0` 三层读值：`ValuePattern` → `TextPattern::DocumentRange::GetText(-1)` → `LegacyIAccessible::get_CurrentValue`（非空 BSTR 指针即返、不降级）；`0x18000f642` 空串输出 `null` | 新增 `ReadElementValue` 三层读值，`ElementToJs` 空串输出 `null` | 无 `ValuePattern` 元素可回退读出文本；空值 `ValuePattern` 统一输出 `null` |
| C3 | `readElement` 4 个真实元素用例的 `actions` / `editable` / `has_menu` 差异（`AXSetSelected` vs `AXToggle`、缺 `AXExpand`/`AXCollapse`/`LegacyIAccessible`、只读 Edit 报 `editable:true`、`has_menu` 恒 `false`） | `0x18000eef0–0x18000efa9`（`editable` = `ValuePattern.IsReadOnly==FALSE` 且 role ∈ `{Edit,Document,ComboBox,Spinner}`）；`0x18000e0f0`（8 项 Pattern 顺序 + `LegacyIAccessible.DefaultAction` 补 `AXPress`）；`0x18000fa26–0x18000fab5`（`has_menu` = 含 `AXExpand` 或 `AXShowMenu`）；`0x18003c650` `PerformAction` | 对齐 `ActionsOfElement`、`editable`、`has_menu` 与 `PerformAction`（`AXPress` 含 LegacyIAccessible `DoDefaultAction` 回退，`AXToggle`/`AXSelect`/`AXExpand`/`AXCollapse`/`AXScrollIntoView`） | 4 个 `readElement` 真实元素用例逐键逐项对齐 |

