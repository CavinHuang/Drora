# Windows CUA 原生插件（`ax_native.node`）对齐官方 ZCode 专项规格（W10–W17；基线 4.0.0 → 4.2.0）

> **状态**：W10 已落地（多 TU 工程底座）；W11 已落地收官（CI 双架构与真机双端全量通过，见 §7）；W12+W13 已落地收官（CI run 46995274360 5/5 CUA 全绿、真机双端验收通过，见 §8–§9）；W14 已落地收官（CI run 47038887619 5/5 CUA 全绿、真机双端 win97 95/97 MATCH，见 §10，台账 104）；W15+W16 已落地收官（提交 `6df75fb1e` / 代码 `c7ae0b1ae` / CI run `47195016840`，双架构 PE `--stage=w16 --official` 23/23 PASS、真机双端 win97 97/97 MATCH 0 DIFF、W15 141/141、W16 Ghost 126/126，见 §11–§12，台账 105）；W17（双架构资产换装、Desktop/CLI-SEA/Release 交付闭环、CI `--strict` 双轨与统一 9 域/Layer 3 验收器）实现已落地（见 §13），第 1 轮终验暴露的验收器 / 探针假 DIFF 已根因修复并复测（见 §13.7），第 2 轮真机终验回报的 4 项验收工具链缺陷（恒定跳过用例、覆盖率口径、记事本夹具遮挡、W14a 前置时序）已修复并复测（见 §13.8）；补验独立复核指出的 6 项验收工具链问题（探针 check 级 SKIPPED 静默通过、记事本窗口缺失不计缺口且回退到别的窗口、覆盖口径对缺失字段 fail-open、`{$dyn}` 伴生字段无自检、收官证据先于工具链改动、`--only` 覆盖率行易误读）已修正（见 §13.9）；W12 探针 S1 / S2 两处判据经两轮独立复核后收紧（跨侧弹窗区与贴片像素门禁、相对带、显式 SKIPPED、相邻成功路落定间隔、busy 前提与落定上下界、计时修正；真机回填校准未做，见 §13.10）  
> **收官证据的时序（§13.9 第 5 条）**：台账 106 的收官证据（`r1fix/verify-run1`、`verify-run2`）由 §13.8 / §13.9 修复**之前**的工具链产生，只对被测产物成立；「覆盖率完整」必须用 §13.9 之后的工具链重跑完整矩阵重新取证。  
> **适用范围**：`packages/zcode-cua-helper/native/reverse/src/win/`、`binding.gyp`（仅 `ax_native_win` target）、`runtime/cua-helper/`、Electron Desktop / CLI SEA 双架构交付链与 Windows CUA 验收门禁。  
> **对照基线**：官方 ZCode 4.0.0 Windows 原生插件（`win32-x64`: 839,576 B / sha256 `ad498f44…`；`win32-arm64`: 966,040 B / sha256 `2a36eb15…`）与本仓 W9b 收官产物（台账 100，x64: 478,720 B / sha256 `8732ef56…`）。  
> **基线改向（2026-12-10，分歧台账 110）**：现行对照基线是官方 ZCode 4.2.0 Windows 原生插件（`win32-x64`: 839,576 B / sha256 `e29b9901f2a3e7b6de6a793b45dc9614f64eee3100878d82aff8fc1ae90c346c`；`win32-arm64`: 966,040 B / sha256 `8c082a5b531cb49613fbcdf47892d06e8f2bf2e7edaaa7346140723c8a9b02eb`），规则与重钉范围见 §15。§1–§14 里的「官方 4.0.0」与偏移是 W10–W17 施工当时的记录，原文保留；本文件名与仓内对它的引用（含 CI／发行工作流）不随版本改。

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

### 1.2 受控有意边界（现仅 1 项；原第 2 项 `B1` 已撤销）

| 编号   | 差异点                                    | 官方 4.0.0 现状                                                                                                                                           | 本仓受控实现与理由                                                                                                                                                                                                                                                               | 替换/对齐条件                                            |
| ------ | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| **B2** | `napi_add_env_cleanup_hook` 清理覆盖面    | 官方仅回收低级输入钩子线程                                                                                                                                | 在完整对齐官方回收 LL Hook 线程基础上，额外按确定顺序兜底回收活跃 HoldKey、Ghost 覆盖线程、ProvidedPaste 常驻 Owner 线程、残留 `EnableWindow(FALSE)`/`WS_EX_NOACTIVATE` 双层防抢焦护盾（元素缓存自 2026-12-13 起不在清理之列，见 §17.4），根除 `worker_threads` 热卸载 `std::terminate`/UAF/目标窗口永久卡死风险 | 长期保留，属于纯防御性资源清理增强，无对外可观测行为分歧 |

> **`B1` 已撤销（2026-12-13，分歧台账 116 第二块）**：`processExecutablePath(pid)` 等按 pid 取映像路径的 11 处已按 §17.2.3 回官方的 `K32GetModuleFileNameExW`（260 个 wchar）；`QueryFullProcessImageNameW`（32768 个 wchar）只留在官方也用它的 3 处（锁屏与截图校验）。映像路径超过 259 个字符时同样截断，与官方一致。表格里的 `B1` 行于 2026-12-13 删除（分歧台账 116 第二块的返修）。
>
> **`B2` 的实测更正（2026-12-13，分歧台账 116 第二块）**：下表「无对外可观测行为分歧」一句不成立。调用过 `elementAtPoint` 之后以 `process.exit` 结束进程，本仓件在退出阶段崩溃（入库件 x64 退出码 -36861、arm64 -1073741819），官方 4.2.0 同样步骤退出码为 0；详见 §17.2.6。
>
> **`B2` 的定位更正（2026-12-13，S2a-丙 第一项，§17.4）**：上面这次崩溃的根因已查清，不在 `B2` 的扩展清理里：调用过 `elementAtPoint` 之后显式退出崩溃，是因为元素缓存条目用 RAII 持有 UIA 元素引用、要到 `DLL_PROCESS_DETACH` 的静态析构才释放（官方存裸指针，退出时不释放）；另外两处全局可结合的 `std::thread`（ProvidedPaste Owner 线程、Ghost 覆盖窗线程）在显式退出时同样触发 `std::terminate`。前两处按 §17.4 回官方形态。Ghost 覆盖窗线程那一处是官方自身的退出缺陷（官方只要启动过覆盖窗线程，进程自退必 `0xC0000409`），本仓与官方逐格相同，本项不改，要不要偏离官方去修待用户裁定（§17.4.3 第 4 条）。`B2` 的其余子项（取消 HoldKey、护盾恢复、ProvidedPaste 关停与剪贴板还原、释放 `g_uia` 与 COM 配对）本项不动，去留待用户裁定。

---

## 2. 多 TU 源码架构与工程铁律

### 2.1 三大 C++ 多 TU 工程铁律

1. **禁止头文件 `static` 可变全局状态**：所有跨 TU 全局状态唯一定义在 `src/win/ax_win_state.cc`（模块私有状态定义在各自 `.cc` 的匿名命名空间内），头文件仅提供 `extern` 声明、`inline constexpr` 只读常量或函数访问器，杜绝多 TU 静默状态撕裂。
2. **强制 `SafeAsyncWorker` 异常隔离基类**：`binding.gyp` 同时开启 `NAPI_DISABLE_CPP_EXCEPTIONS` 与 MSVC `ExceptionHandling: 1`。经核查 `node_modules/node-addon-api/napi-inl.h:5189-5199`，`NAPI_DISABLE_CPP_EXCEPTIONS` 下 `Napi::AsyncWorker::OnExecute()` 不包裹 `try/catch`，任何逃逸的 `winrt::hresult_error` 或 STL 异常都会触发 `std::terminate()`。因此全部 22 个具名 `AsyncWorker` 一律继承 `SafeAsyncWorker : public Napi::AsyncWorker`，由基类 `void Execute() final` 统一挂载 `ScopedDpiAwareness` 并全捕获 `winrt::hresult_error` / `std::exception` / `...`，并要求每个子类覆写 `OnError(const Napi::Error&)` 按契约结算 `Promise`。
3. **GUID 单一物化归属 + 零 `#pragma comment(lib, ...)`**：全工程仅允许 `src/win/guids_win.cc` 唯一一处 `#include <initguid.h>`，严禁 `ax_win_shared.h` 与其他 `.cc` 包含 `<initguid.h>`；所有库依赖唯一收口于 `binding.gyp` 的 `VCLinkerTool.AdditionalDependencies`（含静态 `uuid.lib`）。

### 2.2 文件归属矩阵（`packages/zcode-cua-helper/native/reverse/`）

| 文件路径                                     | 职责与唯一所有者边界                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `tools/gen-ghost-palette-header.mjs`         | 薄常量头生成与校验脚本（支持 `--check`），以 `data/ghost-shared-constants.json` 为单一事实源生成 `src/win/ghost_palette_generated.h`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `src/win/ghost_palette_generated.h`          | 自动生成的只读 `inline constexpr` 11 色调色板与 FNV-1a 常量头（零 `static`、勿手改）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `src/win/ax_win_shared.h`                    | 跨 TU 类型定义、`SafeAsyncWorker` 异常隔离基类、`ScopedDpiAwareness`、RAII `ScopedHandle`/`ComPtr`（含 `ComPtr::AddRefed`）/`ScopedComInit`、`ElementCacheEntry` 与元素缓存 `extern` 声明、`DynamicDwmGetWindowAttribute`/`DynamicGetDpiForMonitor`/`DynamicSetThreadDpiAwarenessContext`/`DynamicSetProcessDpiAwarenessContext`、`MarkMutation`/`SendTaggedInput`/`SetTaggedCursorPos`、W11 启动态/会话/完整性/锁屏/窗口基础查询与 `Shutdown*` 分模块回收声明（§7.4）与全 97 导出函数声明                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `src/win/ax_win_state.h` / `ax_win_state.cc` | 全局唯一状态所有者：`g_startup_ok`/`g_startup_error`/`g_com_initialized`/`g_shutting_down`、`g_self_integrity_rid`/`g_self_integrity_queried`、`g_dpi_awareness`/`g_dpi_per_monitor_v2`/`g_dpi_awareness_scope`、`g_uia`/`g_uia_mutex`、`g_active_envs`/`g_com_init_envs`/`EnvCleanupCtx`（env 生命周期）、元素缓存 `g_element_lru`/`g_element_by_ref`/`g_element_by_host`/`g_element_map_mutex`/`g_ref_generation`、`g_held_chords`/`g_held_chords_mutex`/`g_held_chord_seq`、`g_mutationSequence`/`g_externalInputSequence`/`g_extraInfoTag`/`g_hooksInstalled`/4 项输入原子计数器、`MarkMutation()`、动态 DLL 加载封装、启动态纯函数（`InitDpiAwareness`/`CheckInteractiveSession`/`QueryProcessIntegrityRid`/`QueryPidIntegrityRid`/`TargetExceedsSelfIntegrity`/`IsLockScreenOrLogonProcess`/`IsInputDesktopDefault`）与窗口/进程基础工具（`WindowTextOf`/`EnumVisibleAppWindows`/`FindMainWindowOfPid`/`TryGetPackagedAumid`） |
| `src/win/guids_win.cc`                       | 全工程唯一允许 `#include <initguid.h>` 的 TU，集中物化 `BHID_EnumItems`/`CLSID_ShellLink`/`PKEY_AppUserModel_ID`/`PKEY_Link_TargetParsingPath`/`PKEY_Link_Arguments`/WIC/UIA GUID                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `src/win/ax_win_module.cc`                   | `InitModule`（W11 启动状态机 ①DPI → ②COM/Session/桌面/UIA → ③Integrity → ④缓存 → ⑤`env.AddCleanupHook` 与 `NODE_API_MODULE(ax_native_win, InitModule)`）、`CleanupAddon`（env 清理钩子：按 env 配对 COM、仅最后一个活跃 env 回收全局资源）、97 导出注册表、健康探针（5 导出，只读直返）、DPI/显示器（动态 `Shcore.dll`）、进程路径、相对提权判定、按进程合并的应用列表与主窗口查询（14 导出）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `src/win/ax_win_uia.cc`                      | UIA COM 访问（`AcquireUia`/`IsUiaReady` 唯一入口）与双索引元素缓存（`RegisterElementRef`/`LookupElementRef`/`LookupElementByHostKey`/`ResolveElementByRefString`；§17.4 起条目不随环境卸载清理）、`ParseRef`/`ElementHostKey`/`ResolveRefToElement`、ControlType 角色映射（含 50039/50040）、全 Pattern 读写、`captureApp`/`elementAtPoint`/`readElement`/`performAction`/`setValue`/`selectText`/`setFocused`/`scrollElement`/`getWindowId`/`getDispatchWindowId`/`winAxElement*` 及 5 路 UIA 异步导出（17 导出）                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `src/win/screen_capture_win.cc`              | WinRT `Graphics.Capture` 截图引擎、WIC PNG 编码、复合截图、`screenCaptureProbeWindows`/`isScreenCaptureSupported`/`screenCaptureStatus` 与应用图标 PNG 提取（8 导出）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `src/win/surface_menu_win.cc`                | `EnumTopWindows`/`AppEntryToJs`/`BuildWindowObject`、双层防抢焦 RAII 护盾（`ScopedBackgroundFocusShield` / `RestoreAllFocusShields` / `IsUwpOrWinUi3Window` / `IsChromiumTopWindow`）、W14/W15 共享装饰与身份辅助（`QueryWindowIdentityGeneration`/`FocusedInputWindowOf`/`FindMenuForegroundHostWindow`/`IsSystemSurfaceClass`/`HasFocusedDescendantInWindow`）、21 字段 `frameWindowContext`、`getForegroundRootWindowId`、`restoreForegroundWindow`、54 格 `classifyPostMessageDelivery` 与全量 12 过滤 5 路归属 `enumerateSurfacesForFrame`（5 导出，见 §10）                                                                                                                                                                                                                                                                                                                                                                    |
| `src/win/input_hook_win.cc`                  | 全局输入（`SendTagged`/`ParseChord`/按住键追踪与取消）、PostMessage 5 路投递、`windowsOperationScene`、LL 钩子线程与 `g_extraInfoTag`、点击关联门控、`WinBoolWorker` / `TypeTextOutcomeWorker`（26 导出，见 §11）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `src/win/clipboard_win.cc`                   | 异步剪贴板读写与延迟渲染 ProvidedPaste 宿主窗（`ZCodeCuaProvidedPasteOwner`）及 3 路 `SafeAsyncWorker`（6 导出）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `src/win/ghost_cursor_win.cc`                | Ghost 16 导出（含 `ghostPaletteSelftest` 消费 `ghost_palette_generated.h`）与像素级渲染覆盖窗 UI 线程（`RegisterClassW` + 脏矩形 `UpdateLayeredWindowIndirect` + 徽章 + 贝塞尔动画 + 遮挡淡出；保留唯一静态 `dwmapi.dll!DwmFlush` 调用点；原生输入回放的 Ghost 侧回调注册）（16 导出，见 §12）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `src/win/app_launch_win.cc`                  | `activateApplication`/`activateApplicationByAumid`/`activateWindow`、`LaunchApplicationWorker`、`InstalledApplicationsWorker`（5 导出）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |

### 2.3 环境卸载清理钩子顺序契约（W11 启用 `env.AddCleanupHook`）

> 落地进度（W15）：[1]–[7] 全部由 `ax_win_module.cc` 的 `CleanupAddon` 实现——[1] [2]（键盘 HoldKey）[3]（LL Hook 线程 `WM_QUIT` → 有界等待 → 关句柄，W15 接入，见 §11.3 / §11.10）[4]（W16：向覆盖窗投递 `WM_CLOSE` 后 join 覆盖窗消息线程；线程对象保持官方的全局 `std::thread` 形态，见 §17.4）[5]（`ShutdownProvidedPaste`；2026-12-13 起以线程句柄等待代替 join，见 §17.4）[6]（`RestoreAllFocusShields`，W14a 接入）[7]；[3] 插入后既有调用顺序未变。
>
> 生命周期与并发契约（W11 复核后确立）：
>
> - **按 env 记账**：`InitModule` 以 `new EnvCleanupCtx{ com_initialized }` 登记活跃 env（`g_active_envs` +1），并把它作为 `env.AddCleanupHook` 的 hint；`CleanupAddon(void* hint)` 负责 `delete`。
> - **COM 按线程、按 env 配对**：`CoInitializeEx`/`CoUninitialize` 严格按线程配对。清理钩子只在本 env 自己的 `CoInitializeEx` 成功（`ctx->com_initialized`，含 `S_FALSE`）时、于本 env 线程调用一次 `CoUninitialize()`。禁止用进程级标志代替：线程 A 初始化成功、遇 `RPC_E_CHANGED_MODE` 的线程 B 先退出时，B 若据全局标志调用 `CoUninitialize()` 会摧毁宿主套间。`g_com_initialized` 仅作诊断（持有配对义务的 env 数 `g_com_init_envs` 归零时置 false）。
> - **全局资源只在最后一个活跃 env 退出时回收**：`g_active_envs` 减到 0 才执行 [1]–[7]（`TeardownGlobalResources`）；多环境并发（`worker_threads`）时任一子 env 退出不得令同进程存活 env 的 AX 面失效。各 env 自己的 COM 配对（第 [8] 步）始终执行，且在全局回收之后。
> - **COM Release 一律在锁外**：`g_uia_mutex`、`g_element_map_mutex` 的临界区内只做指针交换与索引增删；`EraseElementLocked` 锁内 `splice` 到 graveyard，被摘条目的 `Release()` 与 `g_uia->Release()` 都在解锁之后——跨进程 UIA 代理的 Release 可能触发 RPC，持锁调用存在锁内重入死锁风险。

```text
[1] g_shutting_down = true (atomic release)
 └──► [2] 取消全部活跃 HoldKey 并发送带 tag 的 KEYUP/MOUSEUP 防止卡键
       └──► [3] 向 LL Hook 线程投递 WM_QUIT → WaitForSingleObject → 两次 UnhookWindowsHookEx
             └──► [4] 向 Ghost 覆盖窗投递 WM_CLOSE → 等线程结束（释放 GDI/DIB）
                   └──► [5] 向 ProvidedPaste Owner 线程投递 WM_CLOSE → 等线程结束（Owner/token 匹配时恢复剪贴板）
                         └──► [6] 遍历双层防抢焦护盾表，恢复全部残留 EnableWindow(FALSE)/WS_EX_NOACTIVATE 窗口
                               └──► [7] Release g_uia → 配对 CoUninitialize()
```

清理钩子由 N-API 在**环境所属线程、VM 仍存活**时同步调用，不在 `DllMain`、不持加载器锁，因此允许 COM Release / `CoUninitialize` / 等线程结束；严禁把任何回收逻辑搬进 `DllMain`。

> **适用范围（2026-12-13，§17.4）**：本钩子只在环境被 Node 正常释放时运行（自然退出、`worker_threads` 环境卸载）；`process.exit()` 这条路径不运行它，而 Helper 的正常收尾正是 `process.exit(0)`。没有机会经过本钩子的退出路径，只能靠「`DLL_PROCESS_DETACH` 与静态析构阶段不做 COM `Release`、不析构可结合线程」保证不崩（§17.4 的退出阶段约束）。Ghost 覆盖窗线程是已知例外：它是官方的全局 `std::thread` 形态，启动过它的进程显式退出时两边都是 `0xC0000409`（§17.4.3 第 4 条）。元素缓存自 §17.4 起不再在第 [7] 步清理。

---

## 3. 22 个具名 `AsyncWorker` 与 97 个 N-API 导出契约

### 3.1 22 个具名 `AsyncWorker` 全表（覆盖全部 24 个异步导出）

全部 22 个 Worker 均须继承 `SafeAsyncWorker` 并传入与官方完全一致的 N-API resource name 字符串：

| #   | Worker 类名（resourceName）    | 所属 TU                 | 承载 JS 导出                                              | COM 套间        | 落地阶段                        |
| --- | ------------------------------ | ----------------------- | --------------------------------------------------------- | --------------- | ------------------------------- |
| 1   | `InstalledApplicationsWorker`  | `app_launch_win.cc`     | `listInstalledApplicationsAsync`                          | STA             | W10（已继承 `SafeAsyncWorker`） |
| 2   | `LaunchApplicationWorker`      | `app_launch_win.cc`     | `launchApplicationAsync`                                  | STA             | W10（已继承 `SafeAsyncWorker`） |
| 3   | `ProvidedPasteBeginWorker`     | `clipboard_win.cc`      | `pasteboardBeginProvidedPaste`                            | 宿主线程        | W13（见 §9）                    |
| 4   | `ProvidedPasteReadWorker`      | `clipboard_win.cc`      | `pasteboardAwaitProvidedRead`                             | 无/等待         | W13（见 §9）                    |
| 5   | `ProvidedPasteFinishWorker`    | `clipboard_win.cc`      | `pasteboardFinishProvidedPaste`                           | 宿主线程        | W13（见 §9）                    |
| 6   | `ScreenCaptureWorker`          | `screen_capture_win.cc` | `captureMonitorPngAsync`、`captureWindowPngVerifiedAsync` | MTA             | W12                             |
| 7   | `ScreenCaptureCompositeWorker` | `screen_capture_win.cc` | `captureWindowPngCompositeAsync`                          | MTA             | W12                             |
| 8   | `ApplicationIconWorker`        | `screen_capture_win.cc` | `applicationIconPngAsync`                                 | STA             | W12                             |
| 9   | `ClipboardReadWorker`          | `clipboard_win.cc`      | `readClipboardTextAsync`                                  | 无              | W13                             |
| 10  | `ClipboardWriteWorker`         | `clipboard_win.cc`      | `writeClipboardTextAsync`                                 | 无              | W13                             |
| 11  | `PostMessageClickWorker`       | `input_hook_win.cc`     | `postMessageClickAsync`                                   | 无              | W14                             |
| 12  | `PostMessageCharWorker`        | `input_hook_win.cc`     | `postMessageCharAsync`                                    | 无              | W14                             |
| 13  | `PostMessageKeyWorker`         | `input_hook_win.cc`     | `postMessageKeyAsync`                                     | 无              | W14                             |
| 14  | `PostMessageScrollWorker`      | `input_hook_win.cc`     | `postMessageScrollAsync`                                  | 无              | W14                             |
| 15  | `PostMessageDragWorker`        | `input_hook_win.cc`     | `postMessageDragAsync`                                    | 无              | W14                             |
| 16  | `HitTestInvokeWorker`          | `ax_win_uia.cc`         | `hitTestInvokeAtPointAsync`                               | MTA + 4s 看门狗 | W14                             |
| 17  | `PatternCallWorker`            | `ax_win_uia.cc`         | `elementPatternCallAsync`                                 | MTA + 4s 看门狗 | W14                             |
| 18  | `AccelInvokeWorker`            | `ax_win_uia.cc`         | `invokeAcceleratorAsync`                                  | MTA + 4s 看门狗 | W14                             |
| 19  | `ElementValueReadWorker`       | `ax_win_uia.cc`         | `elementValueReadAsync`                                   | MTA + 4s 看门狗 | W14                             |
| 20  | `SetValueReadbackWorker`       | `ax_win_uia.cc`         | `setValueReadbackAsync`                                   | MTA + 4s 看门狗 | W14                             |
| 21  | `TypeTextOutcomeWorker`        | `input_hook_win.cc`     | `typeTextGlobalAsync`                                     | 无              | W15                             |
| 22  | `WinBoolWorker`                | `input_hook_win.cc`     | `clickAtPointAsync`、`holdKeyGlobalAsync`                 | 无              | W15                             |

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

| 层级                                           | 执行环境                                                                               | 触发时机                  | 量化通过标准                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ---------------------------------------------- | -------------------------------------------------------------------------------------- | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Layer 1：CI 无头自动化门禁**                 | GitHub Actions（`ubuntu-latest` + `windows-2022` + `windows-11-arm` + `macos-latest`） | 每次 PR/Push 自动阻断     | x64+arm64 编译 0 错 0 告警；`gen-ghost-palette-header.mjs --check` PASS；`check-win-pe-baseline.mjs`（按阶段 `--stage=w10..w17`/`--strict`）PASS；97 导出零漂移；`probe-matrix-win97.mjs`（x64 `--mode=diff` 0 DIFF / arm64 `--mode=single` 全绿）；16 路并发期间主线程心跳 p95 `< 50ms`、max `< 150ms`；20 轮 `worker_threads` 强杀零 `std::terminate`；C++ 故障注入单测 PASS；`e2e-fork-win.cjs --addon <新编产物>` 双模式 PASS；`windowsCuaPackaging`/`windowsCuaRuntime`/`cuaLazyLaunchBridge`/`build-sea` 单测与 macOS `verify:mac` 全绿。 |
| **Layer 2：Win11 真机无人值守双宿主 9 域 E2E** | Parallels Win11 24H2 ARM64（Prism x64 对官方 x64 + 原生 ARM64 对官方 arm64）           | 每批换装前 + 发版终验     | `tools/verify-win-alignment.mjs --live --arch=both` 在 5 类自托管靶标（覆盖全部 11 宿主类名）跑通 9 域 0 DIFF；`tools/win-broker-full-e2e.cjs` 23/23 MATCH；100 轮并发压测 0 崩溃、静置 3s 后 GDI/USER/内核句柄净增 `≤ 5`、独占真机事件循环抖动 `< 30ms`。严格不触发真锁屏或 UAC 弹窗。                                                                                                                                                                                                                                                         |
| **Layer 3：受控管理员/发版专项检查**           | Parallels Win11 管理员脚本 `tools/run-win-privileged-matrix.ps1` + 发版前宿主机按键    | W11/W14/W17 及 Release 前 | ① SYSTEM 计划任务在 Session 0 实证 `isInteractiveSession()===false`、`startupError()==="process is in Session 0 (no interactive desktop)"`、`screenCaptureStatus()==="denied"`；② High + Medium 双令牌交叉验证 UIPI（`Medium→High` 返 `true`/`refused`，`High→High` 返 `false`/放行）；③ 发版前人工触发真实锁屏与 UAC 安全桌面，确认探针日志记录 `screenCaptureStatus()` 瞬切 `"unknown"` 且解锁后自动恢复 `"granted"`（报告单独标注，不冒充无人值守门禁）。                                                                                    |

---

## 7. W11 落地记录：启动态 COM / Session / DPI / Integrity 底座

> 对照证据：官方 ZCode 4.0.0 `win32-x64` `ax_native.node`（sha256 `ad498f44…`）`/usr/bin/objdump -d -M intel` 反汇编；下文地址均为该 x64 二进制的 `.text` 虚拟地址（`arm64` 同构，未逐指令对照）。

### 7.1 状态所有者与写入方

| 状态                                                                                                   | 定义处            | 唯一写入方                                                                                    | 读取方                                       |
| ------------------------------------------------------------------------------------------------------ | ----------------- | --------------------------------------------------------------------------------------------- | -------------------------------------------- |
| `g_startup_ok`（初值 `true`）                                                                          | `ax_win_state.cc` | `SetStartupFailure`（仅 `InitModule` 调用）                                                   | 5 健康导出与全部带门禁导出，只读直返         |
| `g_startup_error`（+ `g_startup_error_mutex`）                                                         | 同上              | 同上                                                                                          | `startupError`                               |
| `g_com_initialized`（诊断）                                                                            | 同上              | `InitModule` 成功置 `true`；`g_com_init_envs` 归零时置 `false`                                | 仅诊断；配对以各 env 的 `EnvCleanupCtx` 为准 |
| `g_active_envs` / `g_com_init_envs`                                                                    | 同上              | `InitModule`（+1）/ `CleanupAddon`（-1）                                                      | `CleanupAddon`（决定是否为最后一个活跃 env） |
| `g_shutting_down`                                                                                      | 同上              | `InitModule` 置 `false` / 最后一个活跃 env 的 `CleanupAddon` 置 `true`                        | W15 LL Hook 线程与按住追踪（预留）           |
| `g_uia`（+ `g_uia_mutex`）                                                                             | 同上              | `InitModule`（接管单例）/ `CleanupAddon`（释放置空）                                          | 仅经 `AcquireUia`/`IsUiaReady` 访问          |
| `g_self_integrity_rid`（初值 `0x2000`）/ `g_self_integrity_queried`                                    | 同上              | `InitModule` ③                                                                                | `TargetExceedsSelfIntegrity`                 |
| `g_dpi_awareness` / `g_dpi_per_monitor_v2` / `g_dpi_awareness_scope`（初值 `-1` / `false` / `"none"`） | 同上              | `InitDpiAwareness`（仅 `InitModule` 调用）                                                    | `dpiAwarenessInfo`、`ScopedDpiAwareness`     |
| `g_element_lru` / `g_element_by_ref`（+ `g_element_map_mutex`）                                        | 同上              | `ax_win_uia.cc` 的 `RegisterElementRef` / `LookupElementRef`（陈旧摘除）/ `ClearElementCache` | 元素引用解析路径                             |
| `g_held_chords`（+ `g_held_chords_mutex` / `g_held_chord_seq`）                                        | 同上              | `input_hook_win.cc` 的 `RegisterHeldChord` / `ReleaseHeldChord` / `ShutdownInputHolds`        | 清理钩子；W15 的 `hasActiveInputHolds`       |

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

| 导出                                                                             | 官方门禁                                                     | 短路返回                                                         | 证据（跳转目标首个 N-API 调用）                                                                                                  | W11 状态                                |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------ | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| `isTrusted` / `probeAccessibility`                                               | `g_uia && g_startup_ok`                                      | `false`                                                          | `0x18001ca70`                                                                                                                    | 已接                                    |
| `isInteractiveSession`                                                           | `g_startup_ok`                                               | `false`                                                          | `0x18001cb40`                                                                                                                    | 已接                                    |
| `startupError`                                                                   | `g_startup_ok`                                               | 错误串 / `null`                                                  | `0x18001cc00`                                                                                                                    | 已接                                    |
| `probeAccessibilityStatus`                                                       | 同上                                                         | `{ok:false, axError:"api_disabled"}`                             | `0x18001ceb0`                                                                                                                    | 已接                                    |
| `screenCaptureStatus`                                                            | `IsWgcCaptureRuntimeReady()`；未就绪时按 `g_startup_ok` 分流 | `"unknown"` / `"denied"`                                         | `0x18001d170`                                                                                                                    | 已接（W12，见 §8.1）                    |
| `isScreenCaptureSupported`                                                       | `IsWgcCaptureRuntimeReady()`                                 | `false`                                                          | `0x18006fe00`                                                                                                                    | 已接（W12，见 §8.1）                    |
| `listApplications` / `applicationInfo` / `applicationInfoByAumid`                | `g_uia && g_startup_ok`                                      | `null`                                                           | `0x18001e5d8` / `0x18001e9f9` / `0x18001f0f5`                                                                                    | 已接                                    |
| `listWindows`                                                                    | `g_uia && g_startup_ok`（先于参数校验）                      | `null`                                                           | `0x18002282f`                                                                                                                    | 已接                                    |
| `readElement` / `winAxElementFromToken` / `elementAtPoint` / `getWindowId`       | `g_uia && g_startup_ok`                                      | `null`                                                           | `0x18002e6d3` / `0x18002ed08` / `0x18002f372` / `0x18003b41f`                                                                    | 已接                                    |
| `performAction` / `setValue` / `selectText` / `setFocused` / `scrollElement`     | `g_uia && g_startup_ok`（先于参数校验）                      | `{ok:false, axError:"api_disabled"}`                             | `0x18003c7f1` / `0x18003c9d2` / `0x18003d368` / `0x18003cf54` / `0x18003da35`（均为 `0x180010f10(out, env, 0, "api_disabled")`） | 已接                                    |
| `captureApp`                                                                     | `g_uia && g_startup_ok`；目标 RID > 自身                     | `null`                                                           | `0x18002e320`；完整性 `0x18002d88f`                                                                                              | 已接                                    |
| `activateApplication`                                                            | `g_startup_ok`；自身 RID 已读到且目标 RID > 自身             | `false`                                                          | `0x180046edf`；完整性 `0x180046a5f`                                                                                              | 已接                                    |
| `restoreForegroundWindow` / `activateWindow`                                     | `g_startup_ok`                                               | `false`                                                          | `0x1800474dd` / `0x180047d42`                                                                                                    | 已接                                    |
| `activateApplicationByAumid`                                                     | `g_startup_ok`                                               | `null`                                                           | `0x18001f5e1`                                                                                                                    | 已接                                    |
| `getForegroundRootWindowId`                                                      | `g_startup_ok`                                               | `Number(0)`                                                      | `0x180046fc9`                                                                                                                    | 已接                                    |
| `elementValueReadAsync` / `hitTestInvokeAtPointAsync` / `invokeAcceleratorAsync` | `g_uia && g_startup_ok`                                      | `null`                                                           | `0x18003af4e` / `0x180030c59` / `0x18003a3fe`                                                                                    | **本批未接**（随 W14 重写 Worker 时接） |
| `enumerateSurfacesForFrame`                                                      | `g_uia && g_startup_ok`                                      | `null`（经 `startupError` 同款 env-null 辅助函数 `0x1800025f0`） | `0x1800281e7`                                                                                                                    | **本批未接**                            |
| `setValueReadbackAsync` / `elementPatternCallAsync`                              | `g_uia && g_startup_ok`                                      | 未核实（短路值经辅助函数 `0x180010f10`，未解析）                 | `0x18003bf27` / `0x180036a40`                                                                                                    | **本批未接**                            |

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
- `processExecutablePath(pid)`：非整数（`floor(x) != x`）或 `<= 0` → `null`；路径查询经 `ProcessImagePathK32`（`K32GetModuleFileNameExW`，260 个 wchar；原先 spec B1 的受控差异已于 2026-12-13 按 §17.2.3 撤销）。
- `FileDescriptionOf`：尾随空白（`iswspace`）裁剪，裁剪后为空视为无描述。

### 7.7 写路径打标与写变更序号

全工程 `SendInput` / `SetCursorPos` 的唯一直接调用点是 `SendTaggedInput` / `SetTaggedCursorPos`（`ax_win_state.cc`）。`g_extraInfoTag == 0` 时透明透传（W15 启用后自动全链打标）。**自 W11 起每次实际送达（`SendInput` 返回非 0 / `SetCursorPos` 成功）即 `MarkMutation()`**；W12–W14 新增写路径（如 PostMessage 5 路）应在其投递成功处同样调用。

> **W15 修订**：`input_hook_win.cc` 内的一切注入改走本 TU 的 `SendTagged()`（官方 `0x180012b20`：仅逐条写 `dwExtraInfo = tag`，不触碰序号），并在本 TU 的 19 个变更型导出入口各 `MarkMutation()` 一次以对齐官方蹦床口径（§11.4）；`ClickOnce` 另以 `SetMessageExtraInfo(tag)` 包夹直接 `SetCursorPos`（§11.8）。`SendTaggedInput` / `SetTaggedCursorPos` 仍是其余 TU 的唯一直接调用点，其「送达即计数」口径与官方的差异见 §11.12 D6。

### 7.8 RAII 元素缓存与元素序列化

- 条目 `ElementCacheEntry { full_ref, IUIAutomationElement* element }`（2026-12-13 起，§17.4）：元素是裸指针，条目持有一份引用（登记时 `AddRef`），只在被显式摘除（验活失败）或 LRU 驱逐时 `Release`；元素成员必须是裸指针（`static_assert` 钉住它的类型；整条 `ElementCacheEntry` 带着 `std::string`，不可能可平凡析构，也不需要——字符串析构只释放内存，官方的静态析构做的也是这件事），进程退出时 `g_element_lru` 的静态析构只释放节点、不碰元素指针——与官方一致（官方静态析构 `0x18009ddc0` → `0x18004e4a0`，没有间接调用）。`std::list` LRU（上限 512，与 W10 一致）+ `full_ref` 精确哈希索引 `g_element_by_ref`。
- `full_ref` 正常路径与 W10 **逐字一致**：`rt:<pid>:<id1-id2-…>:generation:<n>`；`GetRuntimeId` 失败时宿主键降级 `ptr:<pid>:<HEX>`（官方 `snprintf("ptr:%d:%p")` 口径，MSVC `%p` 为 16 位大写十六进制无前缀）。**`ptr:` 只是字符串键**：它由本模块在登记时生成，解析时只按完整 `full_ref` 字符串在缓存内精确寻址。
- **统一解析 `ResolveElementByRefString`（直接委派 `LookupElementRef`）**：全部 9 个消费 ref 的导出（`winAxElementFromToken`、`readElement`、`getWindowId`/`getDispatchWindowId`、`performAction`、`setValue`、`selectText`、`setFocused`、`scrollElement`）共用；对齐官方 `0x18000c3a0`——仅按完整 `ref` 字符串做 FNV-1a 精确哈希查表（无剥离 `:generation:<n>` 宿主键回落、无 UIA 树遍历回退、无裸指针扫描），命中后在锁外以 `get_CurrentProcessId(&pid) > 0` 验活，陈旧则锁内剪接进 `graveyard` 并在锁外析构返回 `nullptr`。
- 摘除函数 `EraseElementLocked` 的迭代器参数**必须按值传递**：陈旧摘除路径传入的是 `g_element_by_ref` 节点内的迭代器对象，而函数首句即 `erase` 该节点，按引用接收会使之后对条目的读取成为 use-after-free。
- 摘除一律「锁内剪接、锁外释放」：`EraseElementLocked` 把节点 `splice` 进调用方的 graveyard，解锁后由 `ReleaseGraveyard` 逐条 `Release` 元素并清表（`RegisterElementRef` / `LookupElementRef` 的 graveyard 声明在锁块之外）。
- `winAxElementFromToken` 返回给 JS 的 BigInt 携带一次独立 AddRef，由 `winAxElementRelease` 配对。缓存条目的引用不随环境卸载释放，随进程退出丢弃（官方同样不释放；2026-12-13 之前经 `ClearElementCache()` 在清理钩子里释放，见 §17.4）。
- **元素序列化（官方 `0x18000e820`）**：
  - `value`（`0x18000dec0` + `0x18000f642`）：三层顺序读取 `ValuePattern::get_CurrentValue` → `TextPattern::get_DocumentRange()->GetText(-1)` → `LegacyIAccessiblePattern::get_CurrentValue`（任一层拿到非空 BSTR 指针即返回、不继续降级），空串一律输出 `null`。
  - `editable`（`0x18000eef0–0x18000efa9`）：须同时满足 `ValuePattern::get_CurrentIsReadOnly == FALSE` 且 `role` 属于 `{"Edit", "Document", "ComboBox", "Spinner"}`。
  - `actions`（`0x18000e0f0`）：严格顺序 `Invoke`→`"AXPress"`、`Value(IsReadOnly==FALSE)`→`"AXSetValue"`、`Toggle`→`"AXToggle"`、`SelectionItem`→`"AXSelect"`、`ExpandCollapse`→`"AXExpand"` + `"AXCollapse"`、`ScrollItem`→`"AXScrollIntoView"`、`RangeValue`→`"AXSetValue"`、`LegacyIAccessible::get_CurrentDefaultAction` 非空且尚无 `"AXPress"`→`"AXPress"`。
  - `has_menu`（`0x18000fa26–0x18000fab5`）：`actions` 含 `"AXExpand"` 或 `"AXShowMenu"` 时为 `true`，否则 `false`。

### 7.9 有意边界与本批未闭合项

1. （已由 W12 收敛，见 §8.1）`screenCaptureStatus` / `isScreenCaptureSupported` 已接入完整 `IsWgcCaptureRuntimeReady()` 门禁并移除传参分支。
2. `elementValueReadAsync` / `hitTestInvokeAtPointAsync` / `invokeAcceleratorAsync` / `enumerateSurfacesForFrame` 官方同样受 `g_uia && g_startup_ok` 门禁且短路为 `null`（见 §7.3 证据列），`setValueReadbackAsync` / `elementPatternCallAsync` 受同一门禁但短路值未核实；以上本批均未接，随 W14 重写 Worker 时一并处理（属台账 101 的 W14 DIFF 组）。
3. `activateWindow` 的完整性门禁（`0x18004792c`）未接；`activateApplication` 的选窗仍为 W10 的枚举首窗（官方为前台优先 + 主窗口选择）。
4. （已由第二轮复核修复取代）COM 改为按 env、按线程配对，全局资源仅在最后一个活跃 env 退出时回收，见 §2.3。注意官方语义：`g_startup_ok` 为进程级粘滞位，同进程内任一 env 的启动失败会令其余 env 的 AX 面一并 `api_disabled`（本仓与官方一致，未做隔离）。
5. Ghost 覆盖窗线程为 detached 消息循环，清理时经 `WM_CLOSE` 异步回收而不 `join`；W16 重构覆盖窗时改为可 join 线程；线程对象始终是全局 `std::thread`，与官方同形（2026-12-13 的首稿曾改成 `CreateThread` 加句柄，同日撤回：产物导入表因此比官方少两项，见 §17.4.3 第 4 条）。
6. `HasActiveInputHolds` / `cancelPendingInputHolds` / `cancelInputHoldsForSession` 仍为 W10 桩返回值，按住追踪的可观测化随 W15 落地（登记表 `g_held_chords` 已就位）。
7. （2026-12-13 起不再保留：已按 §17.2.3 回官方。）`processExecutablePath` 曾保留 spec B1 的受控差异（`QueryFullProcessImageNameW` 32768 vs 官方 `K32GetModuleFileNameExW` 260）；对 `pid 4`（System）等受限进程两侧返回是否一致未经本机验证。

### 7.10 独立复核修复记录（W11 启动态底座）

| #         | 复核发现                                                                                                        | 根因                                                                                                            | 修复                                                                                                                                        | 可观测行为                                                                                                                                                                                                  |
| --------- | --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1         | 对以 `rt:` 登记的活跃元素传入合成 `ptr:<任意 pid>:<HEX>`，`winAxElementFromToken` 越权返回 `{ok:true, element}` | `LookupElementByPointer` 按裸指针全表扫描 `g_element_lru`，且不校验 pid；`ptr:` 被当成可反解为指针的引用形态    | 删除 `LookupElementByPointer` / `ParsePtrRef` / `RefData::element_ptr` 及全部指针反查分支；新增统一入口 `ResolveElementByRefString`（§7.8） | 合成 `ptr:` token（含带 `:generation:`）→ `{ok:false, reason:"token_unknown"}`；`readElement` / `getWindowId` → `null`；`performAction` / `setValue` → `invalid_element`；`selectText` → `illegal_argument` |
| 2         | 真正的 `ptr:` 降级条目以宿主键查询时 pid 恒被解析为 0，活跃条目被误判陈旧并摘除                                 | 宿主键 pid 解析硬编码 `find(':', 3)` / `substr(3, …)`，只对 3 字符前缀 `rt:` 成立                               | 按首冒号 / 次冒号解析 pid；`ptr:` 键以键内指针验活                                                                                          | `ptr:` 宿主键（剥离代次）连续查询均命中且条目不被摘除；`readElement(ptr 宿主键)` 的 `ownerPid` 正确                                                                                                         |
| 2'        | Session 0 下 `cursorPoint` 返回 `{x:0,y:0}`                                                                     | 忽略 `GetCursorPos` 的 `BOOL` 返回值                                                                            | 失败即返回 `null`（官方 `0x18001d270`）                                                                                                     | `GetCursorPos` 失败 → `null`；成功 → `{x, y}`                                                                                                                                                               |
| 3（自查） | `rt:` 元素销毁后按宿主键查询会触发 use-after-free（SIGSEGV）                                                    | `EraseElementLocked` 以 `const iterator&` 接收 `g_element_by_ref` 节点内的迭代器，首句 `erase` 该节点后引用悬空 | 迭代器按值传递，键串先拷出                                                                                                                  | 陈旧条目被摘除后返回 `nullptr`，进程不崩溃；随后同宿主键的完整 ref 亦不再命中                                                                                                                               |

**复验方式与边界**：本机无 Windows 工具链，除 `clang -fsyntax-only` + Windows SDK 桩头语义编译外，另以「真实 `src/win` TU（8 个）+ 可控 Win32/COM 假实现」链接成可 `dlopen` 插件，在 macOS Node 中逐场景调用真实导出并断言（交互会话、前台切换、Session 0、COM 套间冲突 / 失败、非 `default` 桌面、桌面句柄为空、`UOI_NAME` 失败、会话号查询失败、CUIAutomation 创建失败、DPI 四分支、相对完整性、陈旧摘除），并以突变体验证断言有效（分别重新注入缺陷 1、2、2' 与自查缺陷 3，各自恰在对应断言处失败）。该复验覆盖的是控制流与返回形态，不替代 MSVC `/W4 /permissive-` 实编、`check-win-pe-baseline --stage=w11` 与真机双端探针。

### 7.11 独立复核修复记录（第二轮）

| #   | 复核发现                                                                                                                                                                                       | 官方证据                                                                                                                                                                                                  | 修复                                                                                                                                                           | 可观测行为                                                                                                                                                                             |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `captureApp` 对负 pid 强转 `DWORD` 继续枚举；显式传入 number 第二参校验失败后静默回落主窗口                                                                                                    | `0x18002d826`：`test ebx,ebx; jg` 否则 `napi_get_null`；`0x18002da46` / `0x18002da7b` 均为 `napi_get_null`                                                                                                | `pid <= 0` 即返回 `null`；number 第二参任一校验失败即返回 `null`；只有未传/非 number 第二参才走主窗口选择                                                      | `captureApp(0)`、`captureApp(-5)` → `null`；`captureApp(pid, <不可见/属其它 pid/非窗口/0/非整数/NaN/超 2^53-1>)` → `null`；`captureApp(pid, undefined)` → 主窗口                       |
| 2   | `TryGetPackagedAumid` 只校验 `!` 之后的后缀；`MakeWindowEntry` 直接取原始 AUMID；`AppEntryToJs` 对空映像路径输出 `bundle_id: ""`（同类缺口：`applicationInfoByAumid` 以原始 AUMID 匹配并输出） | `0x18000ca61–0x18000cab1` 自 `data()` 起遍历整个字符串；`0x180010114` 调 `TryGetPackagedAumid`，`0x1800101cb` 非打包 `aumid` 为 `null`；`0x18000ffde` 空路径 `napi_get_null`                              | 整串逐字符校验；`MakeWindowEntry` 仅以打包标识填充 `aumid`；空 `exe_path` → `bundle_id: null`；`applicationInfoByAumid` 改为仅以打包标识匹配并经入口构造器输出 | `listApplications` / `applicationInfo` / `captureApp.app`：含路径或空格的 AUMID → `aumid: null`；受限进程 → `bundle_id: null`；`applicationInfoByAumid("<Win32 自设 AUMID>")` → `null` |
| 3   | `CleanupAddon` 以进程级标志配对 COM、持锁 Release、无活跃 env 引用计数                                                                                                                         | （设计层缺陷；官方钩子 `0x180054e90` 仅析构钩子对象）                                                                                                                                                     | per-env `EnvCleanupCtx` 按线程配对；`g_active_envs` 仅末 env 回收全局资源；全部 COM Release 移出锁外（§2.3）                                                   | 主 env + Worker env 并发：Worker 退出后主 env 的 AX 面与元素缓存不受影响；STA 工作线程的 env 退出时不调用 `CoUninitialize`，主线程恰 1 次；无锁内重入死锁                              |
| 4   | 5 个 UIA 操作导出未接启动门禁；`selectText` 以 `ParseRef` 误拒合法 `ptr:` 降级 ref                                                                                                             | `performAction` `0x18003c7f1`、`setValue` `0x18003c9d2`、`selectText` `0x18003d368`、`setFocused` `0x18003cf54`、`scrollElement` `0x18003da35`：先于参数校验调 `0x180010f10(out, env, 0, "api_disabled")` | 入口先 `IsUiaReady()`；`selectText` 的形态判定改为「`rt:` 可解析或 `ptr:` 结构合法（pid 非零）」                                                               | 启动失败态下 5 导出（含无参调用）统一 `{ok:false, axError:"api_disabled"}`；交互会话下合法 `ptr:` ref 的 `selectText` 不再返回 `illegal_argument`                                      |

**复验**：沿用 §7.10 的可执行复验台，场景扩至 19 个（新增多环境：主 env + 同进程 Worker env；Worker 为 STA 套间冲突线程），并给假对象的 `Release()` 加重入探针（回调需要获取同一把锁的真实导出），使「锁内 Release」表现为可被超时检出的自死锁。突变体验证：对本轮四项分别重新注入缺陷，各自恰在对应断言处失败。

### 7.12 W11 第 1 轮真机验收修复记录（x64 + arm64 双端）

| #   | 验收差异 / 回归                                                                                                                                                                                                 | 官方证据                                                                                                                                                                                                                                                                                                                                                                                    | 修复                                                                                                                                                                                                            | 预期可观测收敛                                                                                                                                                |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A   | `readElement/ref-no-generation` 与 `winAxElementFromToken/real-rt-ref-no-generation`（W11 真回归）：去掉 `:generation:<n>` 的 ref 仍被解析                                                                      | `0x18000c3a0`（9 处调用点共用）：仅按完整 ref 字符串做精确哈希查表 + `get_CurrentProcessId > 0` 验活，无宿主键回落亦无树遍历回退                                                                                                                                                                                                                                                            | 移除 `g_element_by_host`、`LookupElementByHostKey`、`ResolveRefToElement`；`ResolveElementByRefString` 直接委派 `LookupElementRef`（精确查表 + 锁外 `get_CurrentProcessId > 0` 验活，陈旧则锁内剪接、锁外析构） | 无代次 ref 在 `readElement` 返 `null`、`winAxElementFromToken` 返 `{ok:false, reason:"token_unknown"}`（`winAxElementRelease` 返 `false`），消除全部 W11 回归 |
| B   | Session 1 `listWindows(explorer=1352)` 纳入 `0×0` 壳窗（hwnd 65850 `ApplicationManager_ImmersiveShellWindow`）且 `captureApp(explorer=1352)` 未返 `null`（`startup-state` 28/30）                               | `0x1800753d0`（`TryGetValidWindowRect`：DWMWA 优先、回退 `GetWindowRect`，宽高均须严格 `> 0`）；`0x1800104f0`（`BuildWindowObject`：失败置 `skip=true`、空标题 `null`、`main`=`win_pid==fg_pid`、`focused`=`hwnd==fg`）；`0x18002255a` `listWindows` 走 `EnumVisibleAppWindows` + `BuildWindowObject`；`0x18002df70` `captureApp` 在 `skip==true` 时返 `null`；`applicationInfo` 不走此过滤 | 新增 `TryGetValidWindowRect`、`BuildWindowObject`；`ListWindows` 改用 `EnumVisibleAppWindows` + `BuildWindowObject`（跳过 `skip`）；`CaptureApp` 在 `skip` 时直接返 `null`                                      | `listWindows(explorer)` → `[]`、`captureApp(explorer)` → `null`、`applicationInfo(explorer)` 仍报 `window_id: 65850`；S1 `startup-state` 30/30                |
| C1  | `captureApp/foreground-pid` 的 `elements[1..3]` 为 `Pane`（0 动作）而非官方的 `TitleBar` / `Button`（各 1 动作）                                                                                                | `0x18002db84` 调 `get_RawViewWalker`；`0x18002dc50–0x18002de60` 为 **DFS 栈**（`FirstChild`→`NextSibling` 依次压栈、`pop_back` 出栈，上限 `visited < 1600`、`elements < 400`）                                                                                                                                                                                                              | `CaptureApp` 树遍历由 BFS 队列改为 DFS 栈（同 `1600`/`400` 上限，节点引用移交栈且收尾全释放）                                                                                                                   | 窗尾 `TitleBar` 及其关闭/最大化按钮与官方同序先出                                                                                                             |
| C2  | `elementAtPoint/explorer-grid` 16/56 步 `$.value` 两侧 str ↔ null 反向                                                                                                                                          | `0x18000dec0` 三层读值：`ValuePattern` → `TextPattern::DocumentRange::GetText(-1)` → `LegacyIAccessible::get_CurrentValue`（非空 BSTR 指针即返、不降级）；`0x18000f642` 空串输出 `null`                                                                                                                                                                                                     | 新增 `ReadElementValue` 三层读值，`ElementToJs` 空串输出 `null`                                                                                                                                                 | 无 `ValuePattern` 元素可回退读出文本；空值 `ValuePattern` 统一输出 `null`                                                                                     |
| C3  | `readElement` 4 个真实元素用例的 `actions` / `editable` / `has_menu` 差异（`AXSetSelected` vs `AXToggle`、缺 `AXExpand`/`AXCollapse`/`LegacyIAccessible`、只读 Edit 报 `editable:true`、`has_menu` 恒 `false`） | `0x18000eef0–0x18000efa9`（`editable` = `ValuePattern.IsReadOnly==FALSE` 且 role ∈ `{Edit,Document,ComboBox,Spinner}`）；`0x18000e0f0`（8 项 Pattern 顺序 + `LegacyIAccessible.DefaultAction` 补 `AXPress`）；`0x18000fa26–0x18000fab5`（`has_menu` = 含 `AXExpand` 或 `AXShowMenu`）；`0x18003c650` `PerformAction`                                                                        | 对齐 `ActionsOfElement`、`editable`、`has_menu` 与 `PerformAction`（`AXPress` 含 LegacyIAccessible `DoDefaultAction` 回退，`AXToggle`/`AXSelect`/`AXExpand`/`AXCollapse`/`AXScrollIntoView`）                   | 4 个 `readElement` 真实元素用例逐键逐项对齐                                                                                                                   |

---

## 8. W12：WGC 截图引擎、复合截图与 STA 图标提取

本批全量重写 `src/win/screen_capture_win.cc` 并在 `src/win/ax_win_shared.h` 增补 `WgcCaptureError` / `WgcCaptureErrorName` / `MapWgcHresultToError` / `IsWgcCaptureRuntimeReady` 声明，使 8 个截图与图标导出对齐官方 ZCode 4.0.0 x64/arm64 行为并收敛 PE 12-DLL 导入红线（`SHELL32.dll` 严格 2 项、`ole32.dll` 引入 `CoCreateFreeThreadedMarshaler`）。

### 8.1 运行时就绪门禁（`IsWgcCaptureRuntimeReady`）

- **官方锚点**：`IsWgcCaptureRuntimeReady`（`0x18006fbf0–0x18006fdf7`）、`isScreenCaptureSupported`（`0x18006fe00`）、`screenCaptureStatus`（`0x18001d170–0x18001d267`）。
- **检查链路（全部短路为 `false`，WinRT 调用统一 `try/catch(...)` 兜底不逃逸）**：
  1. `!(g_shutting_down.load(acquire) || g_wgc_cancelled.load(acquire))`（其中 `g_wgc_cancelled` 为 `screen_capture_win.cc` 独立 WGC 取消原子标志，对应官方 `0x1800c6077`——全 `.text` 仅由 `cancelPendingInputHolds` `0x180046650` 在 `0x1800466a9` 置位且仅被 WGC 13 处读取；经 `CancelWgcCapture()` 供 `input_hook_win.cc` 接线，同时唤醒等待中的 WGC `condition_variable`，绝不污染 `g_shutting_down` 或 W13 `clipboard_win.cc`）；
  2. `IsInputDesktopDefault()`（`OpenInputDesktop(0, FALSE, DESKTOP_READOBJECTS)` + `UOI_NAME == L"default"`，Session 0 / UAC 安全桌面 / 屏保直接 `false`）；
  3. `GetForegroundWindow()` 非空、属主 `pid != 0` 且 `!IsLockScreenOrLogonProcess(pid)`；
  4. `GraphicsCaptureSession::IsSupported() == true`；
  5. `winrt::get_activation_factory<GraphicsCaptureItem, IGraphicsCaptureItemInterop>()` 非空（与官方 `0x18006fbf0` 一致，不在同步探测中创建 D3D11 设备，避免 JS 轮询反复建/毁 GPU 设备）。
- **导出映射**：
  - `isScreenCaptureSupported()`：直返 `IsWgcCaptureRuntimeReady()`（官方 `0x18006fe00` 与 `0x18006fbf0` 全程不读 `info.Length()`，忽略额外实参；调用 `cancelPendingInputHolds()` 后无论无参或带参均翻转为 `false`）；
  - `screenCaptureStatus()`：就绪返 `"granted"`；否则 `g_startup_ok ? "unknown" : "denied"`（同样忽略额外实参；Session 0 启动失败态返 `"denied"`，锁屏/安全桌面或 `cancelPendingInputHolds()` 之后返 `"unknown"`）。

### 8.2 `screenCaptureProbeWindows`（窗口探针修复）

- **官方锚点**：`0x1800228c0`。
- 挂载 `ScopedDpiAwareness`，通过 `EnumWindows` 遍历全部可见、非 cloaked（`DynamicDwmGetWindowAttribute(kDwmwaCloaked)`）、非最小化顶层窗口（不过滤 `WS_EX_TOOLWINDOW`，以覆盖浮层/菜单/popup），校验 `TryGetValidWindowRect` 且 `0 < w, h <= 32768`。
- 键集与口径：`windowId`（number）、`ownerPid`（number）、`layer`（`WS_EX_TOPMOST` 置位为 `1`，否则 `0`）、`ownerBundleId`（空路径输出 `null`）、`ownerName`（与 `title` 同源，官方 `0x180022f92..0x18002306c` 与 `0x18002330e..0x18002336d` 同读 `[rbp+0x110]` 窗口标题；无标题输出 `null`，不用 `ExeShortName`）、`ownerActive`（`pid == fg_pid`）、`acceptsLeftMouseDown`（`(ex & (WS_EX_LAYERED | WS_EX_TRANSPARENT)) != (WS_EX_LAYERED | WS_EX_TRANSPARENT)`，精确对齐官方 `0x80020` 掩码）、`title`（`WindowTextOf`，空标题输出 `null`）、`bounds`（`{x, y, width, height}`）、`onScreen`（`true`）。

### 8.3 事件驱动 WGC 引擎、`MapWgcHresultToError` 与 `ScreenCaptureWorker`

- **官方锚点**：`MapWgcHresultToError`（`0x180069b70`）、错误名跳转表（`0x18006c430`）、`CreateCaptureDevice`（`0x180069bb0`）、单帧捕获（单路 `0x18006b6c0` / `0x18006a5b0`，复合路 `0x18006ad30` / `0x18006a9c0`）、目标强校验（`0x1800698c0`）、路径规范化（`0x180068e20`）、`captureMonitorPngAsync`（`0x18006fec0` / `0x18006f700`）、`captureWindowPngVerifiedAsync`（`0x180070060` / `0x18006f8c0`）、`ScreenCaptureWorker::OnOK/OnError`（`0x18006ef00` / `0x18006f6c0`）、Execute 捕获 funclet（单路 `0x18009d0ac` / `0x18009d0dd`，复合路 `0x18009cca8` / `0x18009ccdb`）。
- **并发与套间**：具名 `ScreenCaptureWorker` 继承 `SafeAsyncWorker`（自动挂载 `ScopedDpiAwareness` 与全异常捕获），在 MTA（`ScopedComInit(COINIT_MULTITHREADED)`）执行；共享模块级 `std::timed_mutex` 并发门禁（`try_lock_for(250ms)` 失败返 `"busy"`，官方 `0x1800c3ee0`）；入口顺序 `g_shutting_down → 2` → 门禁 `→ 3` → `CoInitializeEx` 失败 `→ 2` → `IsWgcCaptureRuntimeReady()` 为假 `→ 1`。
- **设备创建**（任务局部 `CaptureDevice`，官方 `0x180069bb0`）：`D3D11CreateDevice(nullptr, HARDWARE, nullptr, D3D11_CREATE_DEVICE_BGRA_SUPPORT(0x20), {11_1, 11_0, 10_1, 10_0}, D3D11_SDK_VERSION)`，失败以 WARP 回退；经 `IDXGIDevice` QI + `d3d11!CreateDirect3D11DeviceFromDXGIDevice` 封装 `IDirect3DDevice`（不依赖 `dxgi.lib`）。设备不缓存于进程级，随任务结束整体释放；映射结果为 `"device_lost"` 时先 `Reset()` 再结算，确保后续取帧不复用失活设备。
- **错误分流契约（两条路径，逐分支对齐官方）**：
  1. **返回 false 的失败**——原生 COM/D3D 调用失败（`GetInterface` / `CreateTexture2D` / `Map`）、`Item.Size` 非法、`Item.Closed`、`g_shutting_down`、2000ms 超时、到期仍无帧。单路以具体码结算（`too_large` / `target_changed` / `unavailable` / `timeout` / `MapHresult(hr)`）；复合路 root 一律记 9 `capture_failed`（`0x18006df36`）、popup 一律记 `gap("capture_failed")`（`0x18006e0ef`），均不采用内部细分码。
  2. **穿出的 `winrt::hresult_error`**——全部 C++/WinRT `check_hresult` 调用：`interop->CreateForWindow/CreateForMonitor`（`0x18006a020` / `0x18006f7e5`→`0x18006f8b8`）、`CreateFreeThreaded`、`CreateCaptureSession`、`StartCapture`、`TryGetNextFrame`、`ContentSize`、`Surface`、`as<>`。官方由 Execute 的 `catch (const hresult_error&)` 以 `error = MapHresult(e.code())` 结算整次任务（`catch (...)` → 9）；本仓由 `SafeAsyncWorker` 捕获后经 `OnWinrtError` 做同一映射。node-addon-api `SetError` 路径的 `OnError` 恒为 9（`0x18006ddb0` / `0x18006f6c0`）。
  3. `MapHresult` 只按 HRESULT 本身映射（DXGI `0x887A0005..7` → `device_lost`、`E_ACCESSDENIED` → `unavailable`、`E_INVALIDARG` → `invalid_target`、其余 → `capture_failed`）。官方全映像 0 处调用 `ID3D11Device::GetDeviceRemovedReason`（vtbl 槽 `0x138`），不得额外改写失败原因。
- **事件驱动取帧**：`Direct3D11CaptureFramePool::CreateFreeThreaded(device, B8G8R8A8UIntNormalized, 2, size)`，注册 `FrameArrived` 与 `Item.Closed` lambda 委托（引入 `ole32.dll!CoCreateFreeThreadedMarshaler`），以 `condition_variable::wait_until`（总超时 2000ms，50ms 切片感知 `g_shutting_down`）阻塞等待，彻底废除主线程 `Sleep(15)` 轮询；会话回收由 RAII 守卫在正常返回与异常穿出两条路径上按「撤销 FrameArrived → 撤销 Closed → 关闭会话 → 关闭帧池」执行。输出宽高恒等于 `ContentSize`，逐行紧拷贝 BGRA。
- **维度上限**（`Item.Size` 与 `ContentSize` 同口径）：`w <= 0 || h <= 0 || w > 16384 || h > 16384 || w * h > 33554432` 一律 `"too_large"`（官方 `0x18006b72a–0x18006bdd7` 全部跳同一分支记 7）。
- **PNG 编码**：仅走 WIC（`Initialize(NoCache)` → `CreateNewFrame` → `SetSize` → `SetPixelFormat(32bppBGRA)` → `WritePixels` → 双 `Commit`），长度取 `GlobalSize(HGLOBAL)`（官方 `0x18006a4e5`，非 `IStream::Stat`）且须在 `[1, 0x80000000]` 内，失败返 `"encode_failed"`；旧存储块 PNG 回退已删除。
- **10 态错误码（与 `windowsScreenCapture.ts` 逐字一致）**：`unsupported`、`unavailable`、`busy`、`timeout`、`invalid_target`、`target_changed`、`too_large`、`device_lost`、`capture_failed`、`encode_failed`。
- **单路执行顺序**：`ValidateRootWindow`（失败 `→ invalid_target`）→ `CreateForWindow`（失败按 `MapHresult`）→ 设备创建 → 取帧 → 编码 → 截后复验（卸载 / 校验失败 / 矩形漂移 `→ target_changed`）；显示器路径为 `EnumDisplayMonitors` 精确匹配 LTRB（失败 `→ invalid_target`）→ `CreateForMonitor` → 设备 → 取帧 → 编码 → 重枚举同一 `HMONITOR`（漂移 `→ target_changed`）。
- **窗口目标强校验（`ValidateRootWindow`，官方 `0x1800698c0`）**：`IsWindow` → `pid != 0` 且非自身进程 → 属主 `pid` 一致 → `!IsLockScreenOrLogonProcess(pid)` → `OpenProcess(0x1000)` 与两侧完整性 RID 均读取成功且 `targetRid <= selfRid` → `!IsIconic && IsWindowVisible` → 映像路径非空且规范化后一致 → `TryGetValidWindowRect` 及可选期望矩形一致。规范化（`0x180068e20`）：串长 `>= 4` 且首字符为 `\` 或 `?` 时擦除前 4 字符；`/` → `\`；逐字符 `towlower`；映像路径为空直接判否（`0x180069a07 → 0x180069a84`）。

### 8.4 复合截图 `captureWindowPngCompositeAsync` 与 `ScreenCaptureCompositeWorker`

- **官方锚点**：入口校验（`0x1800703d0`）、Execute 包装（`0x18006c780`，与单路相同的门禁/COM/就绪顺序）、Worker 执行（`0x18006ddf0`）、预乘 alpha 叠绘（`0x18006b470`）、`OnOK` 序列化（`0x18006c9d0`）、`OnError`（`0x18006ddb0`，恒 9）。
- **同步参数校验**：入参须为 `{ root: { windowId, pid, expectedCanonicalBundleId, expectedBounds }, popups: [{ windowId, pid, expectedBounds }, ...] }`（`popups.length <= 64`）；任何非法参数返回 `Promise.resolve({ ok: false, error: "invalid_target" })`（与官方 `0x18006c460` / `0x1800703d0` 一致）。
- **执行链路**：门禁与就绪通过后 `ValidateRootWindow(root)`（失败 `→ invalid_target`，`0x18006de85`）→ 设备创建（失败按 `MapHresult`）→ root `CreateForWindow`（失败按 `MapHresult` 整帧失败）→ root 取帧（返回 false 一律 `→ capture_failed`，`0x18006df36`）→ popup 循环（`0x18006df90–0x18006e41c`，循环内无 `g_shutting_down` 检查）→ 截后统一复验 → 合成 → 编码。
- **popup 循环逐分支契约**：

  | 条件                                                                  | 官方分支                                                        | 结果                                                                                    |
  | --------------------------------------------------------------------- | --------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
  | `IsWindow` 为假 / 属主 pid 不符 / `!IsWindowVisible` / `IsIconic`     | `0x18006e390`                                                   | `gaps.push({window_id, reason:"invalid_target"})`，继续                                 |
  | `TryGetValidWindowRect` 失败或与 `expectedBounds`（LTRB）不符         | `0x18006e31c`                                                   | `gaps.push({window_id, reason:"target_changed"})`，继续                                 |
  | `interop->CreateForWindow` 返回负 HRESULT                             | `0x18006a020` `check_hresult` 抛出 → `0x18006e0ac` 调用后无判空 | **整帧失败**，错误码 = `MapHresult(hr)`（如 `E_INVALIDARG → invalid_target`），不记 gap |
  | 取帧返回 false（`0x18006ad30`：Closed / 超时 / 卸载 / 原生 COM 失败） | `0x18006e0ef`                                                   | `gaps.push({window_id, reason:"capture_failed"})`，继续                                 |
  | 取帧过程中 WinRT `check_hresult` 抛出                                 | 穿出循环                                                        | **整帧失败**，错误码 = `MapHresult(hr)`（`0x18009cca8`）                                |

- **截后复验**：`g_shutting_down`、root `ValidateRootWindow(以截前矩形为期望)` 失败或矩形漂移、任一已截 popup 的 `IsWindow` / pid / 可见 / 非最小化 / 矩形与截时不符 → 整帧 `"target_changed"`（`0x18006e918` / `0x18006e91a`）；随后按偏移 `(popup.left - root.left, popup.top - root.top)` 对每个已截 popup 做预乘 alpha `source-over` 合成（`0x18006b470`），紧排拷贝后 WIC 编码（失败 `→ encode_failed`）。
- **成功输出**：`{ ok: true, format: "png", data: Buffer, width, height, bounds: [x,y,w,h], captured: [{ window_id, pid, owner_bundle_id, bounds }], gaps: [{ window_id, reason }] }`；`captured` 先依次压入各已截 popup（`owner_bundle_id` 为 `QueryProcessImagePath(pid)`），最后把 root（`owner_bundle_id` 为校验记录路径）插入队首。
- **真机实证（x64，官方侧）**：`/tmp/zcode-official-400/win-live/w1213-json/smoke/w12-x64-smoke5.json` 的 S2 / S2b / S3 中，记事本右键菜单（`#32768`）、Alt+F 菜单、查找对话框（`#32770`）三类弹窗：`expectedBounds` 与弹窗矩形一致时复合截图官方均返 `{ok:false, error:"invalid_target"}`（键集仅 `[ok, error]`）；`expectedBounds` 故意偏移时官方返 `ok:true` + `gaps:[{reason:"target_changed"}]`；pid 不符 / 弹窗已关闭 → `gaps:[{reason:"invalid_target"}]`。

### 8.5 异步图标 `applicationIconPngAsync` 与 `ApplicationIconWorker`

- **官方锚点**：入口（`0x1800451d0`）、Execute 包装（`0x180045020`：仅挂线程 DPI 上下文，无并发闸门、无 `g_shutting_down` 判定）、提取链（`0x180044600–0x180044e40`）、WIC HBITMAP 编码（`0x180044300`）。
- **入口契约**：缺参或非法 `pid`（非有限正整数）同步返 `null`；合法 `pid` 投递具名 STA `ApplicationIconWorker`（`SafeAsyncWorker`，链内 `CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED)` 与 `CoUninitialize` 严格配对），成功 resolve Base64 PNG 字符串、无图标或异常 resolve `null`。
- **提取链路（单路解析名，彻底删除 `SHGetFileInfoW`）**：
  1. AUMID 解析：`preferredHwnd` 属该 pid 时 `TryGetPackagedAumid(preferredHwnd)`；仍为空时只取 `EnumVisibleAppWindows(pid)` 的**首窗**再试一次（`0x18004469c` / `0x1800447f1`，不遍历全部窗口）。
  2. 解析名单路选择（`0x18004483e–0x180044c6a`）：有 AUMID → `shell:AppsFolder\<aumid>`；否则映像路径为空 → 无图标；否则映像路径（已 `towlower` 小写）以 `applicationframehost.exe` 结尾（串长 `>= 0x18` 且命中位置恰为 `size - 0x18`）→ 无图标；否则 → 小写映像路径。全程只调用一次 `SHCreateItemFromParsingName`，不存在「AUMID 失败回退 exe 路径」或「窗口图标优先」的回退链。
  3. `SHCreateItemFromParsingName(parsing, nullptr, IID_IShellItemImageFactory)` → `GetImage({32, 32}, SIIGBF_ICONONLY | SIIGBF_BIGGERSIZEOK)`（官方 `0x180044d39`，flags = `0x5`）→ `DeleteObject` 配对 → `IWICImagingFactory::CreateBitmapFromHBITMAP(hbm, nullptr, WICBitmapUseAlpha)` + `WriteSource(bitmap, nullptr)` → WIC PNG，长度取 `GlobalSize` 且须在 `[1, 0x6000]`（24 KiB）内 → Base64。
- **非官方链路排除证据**：官方 x64 PE 导入表无任何 `DrawIcon*`；全映像 `GetClassLongPtrW` 仅 1 处（`0x1800157bb`，`GCL_STYLE`）；`SendMessageTimeoutW` 的 4 处调用均为 `WM_GETTEXTLENGTH`，无 `WM_GETICON`。故 `WM_GETICON` / `GCLP_HICON` / `DrawIconEx` 分支不属对齐实现，且会让窗口大图标（如资源管理器窗口的文件夹图标）覆盖 exe 图标，破坏 S6「解码像素 sha256 逐值相等」。
- **受控差异（2026-12-13 已撤销）**：官方映像路径取自 `K32GetModuleFileNameExW`（`0x18000cd60`），本仓曾按 spec B1 统一走 `QueryProcessImagePath`（`QueryFullProcessImageNameW` 32768）；现已按 §17.2.3 回官方，`ApplicationIconWorker` 走 `ProcessImagePathK32`。
- **PE 洁净度**：移除 `<shellapi.h>` 与全部 `SHGetFileInfoW` 调用，`SHELL32.dll` 静态导入严格收敛为 `SHCreateItemFromParsingName` 与 `SHGetPropertyStoreForWindow` 2 项。

### 8.6 W12 范围说明、本机边界与复核修复记录

- `captureWindowImage` 不在 W12 蓝图范围内，保持 W10/W11 返回 `null` 的同步桩（与 `probe-matrix-win97.mjs` 契约一致）。
- 本机 macOS 无法执行 MSVC `/W4 /permissive-` 实编、`check-win-pe-baseline.mjs --stage=w12`、`probe-win-capture-composite.mjs` 及 Win11 双架构真机探针；已基于官方 4.0.0 x64 反汇编、Windows SDK `10.0.26100.8249` 真实头文件核对与 `clang++ -std=c++17 -fsyntax-only -Wall -Wextra -Wconversion -Wsign-conversion -Wshadow` 桩头编译完成静态验证，后续由 CI 双架构实编、PE 门禁与真机验收闭环。

| #   | 复核发现                                                                                                                                                                                                                  | 官方证据                                                                                                                                                                                                                                                                                                                                                                                                                      | 修复                                                                                                                                                                                                                                                                                                                                                                                                                          | 可观测收敛                                                                                                                                                       |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | 复合截图 popup 的 WGC item 创建失败被记为 `gap("capture_failed")` 并继续返回 `ok:true`                                                                                                                                    | `0x18006a020` 对 `CreateForWindow` 负 HRESULT `check_hresult` 抛出；复合循环 `0x18006e0ac` 调用后无判空、无 gap 分支；Execute 捕获 funclet `0x18009cca8` 以 `MapHresult(e.code())` 结算；真机 smoke5 三类弹窗复合截图均返 `invalid_target`                                                                                                                                                                                    | item 创建失败 → 整帧失败并按 `MapWgcHresultToError` 映射；`gap("capture_failed")` 仅保留给取帧返回 false                                                                                                                                                                                                                                                                                                                      | 打开中的菜单 / 对话框作为 popup 且 `expectedBounds` 匹配时，复合截图返 `{ok:false, error:"invalid_target"}`；S2「B 结构」与 S3「mixed 结构」对齐                 |
| 2   | 非 UWP 图标先走 `WM_GETICON`/`GCLP_HICON` → `DrawIconEx` → WIC，失败才回退 exe 路径                                                                                                                                       | 官方导入表无 `DrawIcon*`；`GetClassLongPtrW` 仅 `0x1800157bb`（`GCL_STYLE`）；`SendMessageTimeoutW` 4 处均为 `WM_GETTEXTLENGTH`；图标链 `0x180044600` 为单路解析名                                                                                                                                                                                                                                                            | 删除 `QueryWindowIcon` / `RenderHiconToPngBase64Wic` / `ScopedDc` 与全部 `WM_GETICON` 分支；非 UWP 直接 `SHCreateItemFromParsingName(小写 exe 路径)`；AUMID 路径失败不再回退                                                                                                                                                                                                                                                  | 不新增 `gdi32.dll!DrawIconEx` 静态导入；S6 图标解码像素与官方逐值相等                                                                                            |
| 3   | 复合路 root 取帧失败沿用内部细分码；popup 取帧遇 `device_lost` 中止整次；popup 循环附带锁屏 / 完整性 / `g_shutting_down` 判定                                                                                             | `0x18006df36` root 取帧 false 恒记 9；`0x18006e0ef` popup 取帧 false 恒记 gap；循环 `0x18006df90–0x18006e41c` 仅含 IsWindow / pid / 可见 / 非最小化 / 矩形判定                                                                                                                                                                                                                                                                | 对齐为：root 取帧 false → `capture_failed`；popup 取帧 false → gap；移除循环内的非官方判定                                                                                                                                                                                                                                                                                                                                    | 超时 / Closed 等取帧失败在复合路表现为 `capture_failed` 或 gap，与官方一致                                                                                       |
| 4   | 取帧内部吞掉 WinRT `hresult_error` 并映射为返回码；失败时额外调用 `GetDeviceRemovedReason` 改写原因                                                                                                                       | 官方 Execute 捕获 funclet（`0x18009cca8` / `0x18009d0ac`）统一以 `MapHresult(e.code())` 结算；官方全映像 0 处 `GetDeviceRemovedReason` 调用                                                                                                                                                                                                                                                                                   | 取帧函数只对原生 COM/D3D 失败映射返回，WinRT 异常直接穿出（RAII 守卫负责回收）；删除 `ResolveDeviceLostHr`                                                                                                                                                                                                                                                                                                                    | `E_INVALIDARG` 等 HRESULT 的最终错误码与官方逐值一致                                                                                                             |
| 5   | PNG 长度取 `IStream::Stat`；单路先建设备再建目标                                                                                                                                                                          | 官方两个编码器均取 `GlobalSize`（`0x18006a4e5` / `0x1800444a2`）；单路顺序为校验 → `CreateForWindow/Monitor` → 设备 → 取帧（`0x18006f8c0` / `0x18006f700` → `0x18006b6c0`）                                                                                                                                                                                                                                                   | 长度改取 `GlobalSize`；单路改为先建目标再建设备                                                                                                                                                                                                                                                                                                                                                                               | `data` Buffer 长度与失败路径耗时形态与官方一致                                                                                                                   |
| 6   | 路径规范化只在完整 `\\?\` / `\\.\` 前缀时剥离                                                                                                                                                                             | `0x180068e5f–0x180068e90`：串长 `>= 4` 且首字符命中 `{\\, ?}` 即擦除前 4 字符                                                                                                                                                                                                                                                                                                                                                 | 规范化条件改为仅看首字符                                                                                                                                                                                                                                                                                                                                                                                                      | `bundle-case-insensitive` 等 S5 用例与官方一致                                                                                                                   |
| 7   | 第 1 轮 CI（run `46959441368`）x64 / arm64 编译报错：`ScreenCaptureWorker::CreateWindow` 命中 `WinUser.h` 11 参函数式宏 `CreateWindowA`（`C4003`×2、`C2059`×2、`C2065`×6、`C3536`×2），全文件其余行双架构 0 警告 0 错误   | Windows SDK `10.0.26100.0` `WinUser.h` 将未加 `UNICODE` 时的 `CreateWindow` 展开为 `CreateWindowA` → `CreateWindowExA(0L, …)`；扫描 SDK `um/shared/ucrt/cppwinrt` 全部 253,898 条 `#define` 宏名确认全仓 `src/win/*` 仅此一处非预期宏撞名                                                                                                                                                                                     | 将工厂方法改名为 `ScreenCaptureWorker::ForWindow` / `ScreenCaptureWorker::ForMonitor`（两处定义与两处调用，SDK 宏表核验均无撞名），并在本机静态自查桩头补齐 `CreateWindowA/W` 宏定义防止回归                                                                                                                                                                                                                                  | `screen_capture_win.cc` 在 MSVC x64 / arm64 `/W4 /permissive-` 下解除编译阻塞，进入后续 TU 编译与链接                                                            |
| 8   | 第 2 轮 CI x64 轨 `parity-native-matrix.mjs` 出现 2 格差：`isScreenCaptureSupported["x"]`（官方 `false` vs 我方 `true`）与 `screenCaptureStatus["x"]`（官方 `"unknown"` vs 我方 `"granted"`），121/123                    | 官方 `0x18006fe00` / `0x18001d170` / `0x18006fbf0` 均不读 `info.Length()`（Win11 Session 1 实测初始态无参/1参/3参均返 `true`/`"granted"`，与 `w12-x64-smoke5.json` S7 一致）；全 `.text` 唯一写入 `0x1800c6077` 的指令为 `0x1800466a9`（位于 `cancelPendingInputHolds` `0x180046650`）；`probe-matrix.mjs:21` 按字母序先调 `cancelPendingInputHolds`，令官方 WGC 就绪标志翻转，W10/W11 仅靠错误的 `info.Length()==0` 巧合掩盖 | 严禁加回违背官方与 S7 的 `info.Length()==0` 假判断；在 `screen_capture_win.cc` 维护独立原子标志 `g_wgc_cancelled` 与活跃等待唤醒守卫并导出 `CancelWgcCapture()`（`ax_win_shared.h` 声明），在 `IsWgcCaptureRuntimeReady()` 及 WGC 等待/校验点统一检查 `g_shutting_down \|\| g_wgc_cancelled`；仅在 `input_hook_win.cc:593` `CancelPendingInputHolds` 增 1 行 `ax_win::CancelWgcCapture();`（不污染 `g_shutting_down` 与 W13） | `parity-native.mjs`（57/57）、`parity-native-matrix.mjs`（123/123）与真机 `probe-win-capture-composite.mjs` S7（无参/多参均 `true`/`"granted"`）三者同时对齐官方 |
| 9   | 第 3 轮真机（x64 + arm64）`screenCaptureProbeWindows/default`（win97）与 `S7-status-probe` 仅剩 1 处 W12 差异：`ownerName` 在无标题窗（如 hwnd 65732/65828）输出 `"explorer"` 而非 `null`，有标题窗输出进程名而非窗口标题 | 官方反汇编 `0x180022f92..0x18002306c`（`ownerName`）与 `0x18002330e..0x18002336d`（`title`）同读栈槽 `[rbp+0x110]` 窗口标题，空串输出 `null`                                                                                                                                                                                                                                                                                  | `screen_capture_win.cc` `ScreenCaptureProbeWindows` 移除 `ExeShortName(exe_path)`，`ownerName` 改为与 `title` 同源（`title.empty() ? env.Null() : Napi::String::New(env, title)`）                                                                                                                                                                                                                                            | `screenCaptureProbeWindows/default`（win97）与 `S7-status-probe` 双架构全绿，W12 自身 0 差异                                                                     |

---

## 9. W13：异步剪贴板读写与常驻 ProvidedPaste 延迟渲染引擎

本批全量重写 `src/win/clipboard_win.cc`（单 TU，5 路具名 `SafeAsyncWorker`、6 个导出），并实现 §1.2 **B2** 与 §2.3 第 [5] 步约定的 `ShutdownProvidedPaste()` 卸载回收。全部返回形态、键序、错误码、常量、门禁与同步 / `Promise` 边界以官方 ZCode 4.0.0 **x64 反汇编为唯一依据**（下列锚点逐函数核对；`awaitRead` 三段钳位区间已在 arm64 映像另行实证一致）。蓝图（首轮任务书）与官方二进制不一致之处一律以官方为准，逐条记入 §9.9。

### 9.1 导出与 Worker 契约总表

| 导出                                                                   | 返回形态                                                                                                                        | Worker（resourceName）      | 官方 x64 锚点                                                                           |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | --------------------------- | --------------------------------------------------------------------------------------- |
| `readClipboardTextAsync()`                                             | `Promise<{ok:true, text}>` 或 `Promise<{ok:false, error}>`（不校验实参）                                                        | `ClipboardReadWorker`       | 入口 `0x180006190`、Execute `0x1800054f0`、封套 `0x1800051b0`、OnError `0x180005870`    |
| `writeClipboardTextAsync(text)`                                        | 同步 `TypeError("writeClipboardTextAsync(text) expects one string")`；否则 `Promise<{ok:true}>` 或 `Promise<{ok:false, error}>` | `ClipboardWriteWorker`      | 入口 `0x1800062b3`、Execute `0x180005980`、封套 `0x180005c20`、OnError `0x180005f90`    |
| `pasteboardBeginProvidedPaste(text, format, expectedReaderPid?)`       | 同步对象 / 同步 `TypeError` / `Promise<{ok, error, token}>`（键序 `ok` → `error` → `token`）                                    | `ProvidedPasteBeginWorker`  | 入口 `0x180008af0`、Execute `0x180008150`、OnOK / OnError `0x180008670` / `0x180009180` |
| `pasteboardMarkProvidedPasteDispatched(token)`                         | 同步 `boolean`（无 Worker）                                                                                                     | —                           | `0x180009450`                                                                           |
| `pasteboardAwaitProvidedRead(token, timeoutMs?, graceMs?, minHoldMs?)` | 同步 `TypeError` 或 `Promise<{ok, reads, readsBeforeDispatch, holdMs, readerPid, refusedReads, unverifiedReads, error}>`        | `ProvidedPasteReadWorker`   | 入口 `0x18000a3f0`、Execute `0x180009880`、封套 `0x180009d30`                           |
| `pasteboardFinishProvidedPaste(token)`                                 | 同步 `TypeError` 或 `Promise<boolean>`                                                                                          | `ProvidedPasteFinishWorker` | 入口 `0x18000aed0`、Execute `0x18000aa90`、OnOK / OnError `0x18000ad15` / `0x18000ada0` |

- 全部异步导出在 JS 线程只做参数校验与 Worker 排队，剪贴板访问全部发生在 libuv 线程或 Owner 线程（主线程同步占用 ≤ 排队开销）。
- 5 个 Worker 均继承 `SafeAsyncWorker`；`OnError` 一律 resolve（不 reject）：文本读写按码 2 结算 `unavailable`，Begin 按失败封套，Read 按 `worker_error`，Finish 按 `false`。

### 9.2 文本读写：5 态错误码与判定顺序

- **官方锚点**：错误名跳转表 `0x1800054d0`（读）/ `0x180005ed0`（写）；`OpenClipboard` 重试 `0x180005591` / `0x180005596`；互斥量 `0x180005549` / `0x180005aae`。
- **5 态（码值即跳转表下标，越界一律 `unavailable`）**：`1 busy`、`2 unavailable`、`3 invalid_data`、`4 too_large`、`5 write_failed`。
- **进程内串行化**：模块级 `std::timed_mutex g_clipMutex`，`try_lock_for(250ms)` 失败即 `busy`。
- **打开剪贴板**：`OpenClipboard(nullptr)` 最多 8 次、失败间歇 `Sleep(10)`，耗尽即 `unavailable`；成功后由 RAII 保证任何路径都 `CloseClipboard`。
- **读（`ClipboardReadWorker::ExecuteImpl`）判定顺序**：
  1. `!g_startup_ok` → `unavailable`（先于互斥量）；
  2. 250ms 抢锁失败 → `busy`；
  3. 打开失败 → `unavailable`；
  4. 无 `CF_UNICODETEXT` → 成功且 `text === ""`（`0x1800055c7`，非错误）；
  5. `GetClipboardData` 失败、`GlobalSize < 2` 或为奇数、`GlobalLock` 失败 → `invalid_data`（`0x180005600` / `0x18000560a`）；
  6. NUL 扫描窗口 `min(size/2, 0x800001)`（`0x18000562e`）：窗口内无 NUL 时，`size/2 > 0x800000` → `too_large`，否则 `invalid_data`；找到 NUL 但长度 `> 0x800000` → `too_large`；
  7. `WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS)` 失败 → `invalid_data`。
- **写（`ClipboardWriteWorker::ExecuteImpl`）判定顺序**：
  1. `!g_startup_ok` → `unavailable`；
  2. `MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS)` 失败（非法 UTF-8）→ `write_failed`（`0x1800059e7`）；
  3. UTF-16 码元数 `> 0x800000` → `too_large`（`0x180005a06`）；
  4. `GlobalAlloc(GMEM_MOVEABLE)` / `GlobalLock` 失败 → `unavailable`（官方码值保持初值 2，`0x180005a4d` / `0x180005b75`）；
  5. 数据准备完成后 250ms 抢锁失败 → `busy`；打开失败 → `unavailable`；
  6. `EmptyClipboard` 失败 → `write_failed`；
  7. `SetClipboardData(CF_UNICODETEXT)` 失败 → 回收 `HGLOBAL` 后 `write_failed`；成功则所有权移交系统。
- **结果封套键序**：读为 `ok` → `text`（成功）/ `ok` → `error`（失败）；写成功**仅** `{ok:true}`，失败 `{ok:false, error}`（`0x180005c20`：码值 0 时直接跳过 `error` 分支）。

### 9.3 `pasteboardBeginProvidedPaste`：同步门禁、载荷与接管任务

- **同步阶段（JS 线程，顺序不可交换）**：
  1. `!g_startup_ok` → 同步返回普通对象 `{ok:false, error:"pasteboard_write_failed", token:0}`（非 `Promise`，`0x180008b3e`）；
  2. 实参少于 2 个或前两参非 string → `TypeError("pasteboardBeginProvidedPaste(text, format) expects two strings")`；
  3. `format ∉ {"text","md","html"}` → 同步返回普通对象 `{ok:false, error:"unsupported_format", token:0}`（非 `Promise`，`0x180008c1c..0x180008fc2`）；
  4. 第 3 参为 number 且 `0 < pid <= 4294967295` 时截断为 `expectedReaderPid`（读者钉扎），否则不钉扎（`0x180008e3d`）；
  5. 载荷构造失败（非法 UTF-8 / `RegisterClipboardFormatW` 失败）→ 同步返回 `pasteboard_write_failed` 封套（`0x180008e59`）；
  6. 通过后排队 `ProvidedPasteBeginWorker`，返回 `Promise`。
- **载荷**：`text` / `md` 仅 `CF_UNICODETEXT`（`(n+1)*2` 字节，含结尾 NUL，`0x180007ff0`）；`html` 追加注册格式 `L"HTML Format"` 的 CF_HTML（§9.4）。
- **Worker 结算（`0x1800082ae`）**：先以自 1 起单调递增的 id 登记全局令牌表（`0x1800c3d40`），再把接管任务同步派发到 Owner 线程；**仅当派发完成且接管成功**才 resolve `{ok:true, error:null, token}`，否则 `{ok:false, error:"pasteboard_write_failed", token:0}`；`OnOK` 与 `OnError` 是同一结算路径。
- **接管任务（Owner 线程，`0x180008370`）**：
  1. 窗口上仍挂着上一轮令牌：未终结 → 拒绝叠加；已终结但未回收 → 先 `RestoreSnapshotOnOwner`，还原失败即拒绝（`0x1800083b5..0x1800083da`）；
  2. `OpenClipboard(ownerHwnd)` 8×10ms → 失败即拒绝；
  3. 多格式无损快照（§9.5）→ 超 64 MiB 放弃接管（剪贴板原样未动）；
  4. 复核派发任务仍为"执行中"（`0x1800084b0`），调用方已放弃则在清空剪贴板前止步；
  5. `EmptyClipboard` → `SetWindowLongPtrW(hwnd, GWLP_USERDATA, id)`；
  6. 逐格式**延迟注册**：`SetLastError(0)` → `SetClipboardData(fmt, NULL)` → 以 `GetLastError() == 0 && IsClipboardFormatAvailable(fmt)` 为唯一成功判据（返回值不代表成败，`0x180008580..0x1800085a6`）；
  7. 任一格式失败 → 回滚：令牌置终结 → `RestoreEntries(snapshot)`；**还原成功**才清除窗口登记并摘表，失败则保留等待重试（`0x1800085d9..0x180008632`）。

### 9.4 CF_HTML 两段式模板与字节偏移

- **官方锚点**：`RegisterClipboardFormatW(L"HTML Format")` `0x180007b58`；模板字面量 `0x1800ac250`；两段式 `snprintf` `0x180007ba7` / `0x180007c75`（缓冲 `0xC0` 字节，占位值 `-1`）；`<!--StartFragment-->` `0x1800ac2a8`（20 字节）、`<!--EndFragment-->` `0x1800ac2c0`（18 字节）。
- **模板**（头部长度恒为 105 字节）：

  ```text
  Version:0.9\r\nStartHTML:%010d\r\nEndHTML:%010d\r\nStartFragment:%010d\r\nEndFragment:%010d\r\n<!--StartFragment-->{utf8}<!--EndFragment-->
  ```

- **两段式**：4 个偏移均定宽 10 位，先以 `-1` 占位量出头部长度，再以真实偏移重排，两次长度必然一致；参数序为 `StartHTML, EndHTML, StartFragment, EndFragment`（`0x180007c54..0x180007c62`）。
- **字节偏移**（设 UTF-8 正文长度为 `n`）：`StartHTML = 105`、`StartFragment = 105 + 20 = 125`、`EndFragment = 125 + n`、`EndHTML = EndFragment + 18 = n + 143`。
- **硬约束**：正文不包裹 `<html><body>`，仅以起止注释夹住 UTF-8 原文；载荷**不含**结尾 NUL。

### 9.5 多格式快照与还原范围（64 MiB）

- **官方锚点**：快照 `0x1800074d0`、逐项还原 `0x1800077a0` / `0x1800077b9`、还原快照 `0x1800078a0`。
- **快照**（调用方已 `OpenClipboard(ownerHwnd)`）：`EnumClipboardFormats(0)` 起枚举全部格式，累计上限 `0x4000000`（64 MiB，`0x18000759c` / `0x180007685`），超限整体放弃：
  - 跳过 `CF_BITMAP(2)`、`CF_PALETTE(9)`、`CF_METAFILEPICT(3)`（非 `HGLOBAL` 且无法按字节原样重建，`0x180007547..0x18000755c`）；
  - `CF_ENHMETAFILE(14)`：两段式 `GetEnhMetaFileBits` 先取长度再取字节（`0x18000756b..0x180007650`）；
  - 其余格式：`GlobalSize` + `GlobalLock` + `memcpy`；单条取不到（`GetClipboardData` 为空、长度 0、锁失败）即跳过该条。
- **还原**：`EmptyClipboard` 后逐项写回——`CF_ENHMETAFILE` 走 `SetEnhMetaFileBits` → `SetClipboardData`（失败 `DeleteEnhMetaFile` 防泄漏，`0x18000780c`）；其余 `GlobalAlloc(GMEM_MOVEABLE)` + `memcpy` → `SetClipboardData`（失败 `GlobalFree`）。任一项失败即整体返回失败。
- **`RestoreSnapshotOnOwner(id)` 返回语义**：未知令牌 → `true`（视作已完成）；Owner 窗口不存在或 `OpenClipboard` 耗尽 → `false`（令牌保留）；**仅当 `GetClipboardOwner() == ownerHwnd` 且 `GWLP_USERDATA == id` 才还原**（外部程序已接管时绝不覆写用户的新剪贴板）；还原失败 → `false` 且保留窗口登记与令牌，留待下一轮 begin 重试（`0x18000795d`）；否则清除窗口登记、摘表并返回 `true`。

### 9.6 `markDispatched` / `awaitRead` / `finish` 契约

- **`pasteboardMarkProvidedPasteDispatched(token)`**（同步，`0x180009450`）：
  - 实参少于 1 个或非 number → `TypeError("pasteboardMarkProvidedPasteDispatched(token) expects a token")`；
  - 查表未知 → 同步返回 `false`（`0x18000955d`，非对象）；查表不过滤终结标志；
  - 已知令牌：持令牌锁，**仅首次标记**写入 `readsBeforeDispatch = 0` 与 `dispatched = true`（`0x180009628..0x180009637`，`0` 来自 `0x18000947c` 的寄存器初值，是该字段全映像唯一写入点），一律返回 `true`。
- **`pasteboardAwaitProvidedRead(token, timeoutMs?, graceMs?, minHoldMs?)`**：
  - 实参少于 1 个或 token 非 number → `TypeError("pasteboardAwaitProvidedRead(token, timeoutMs, graceMs, minHoldMs) expects a token")`；
  - 三个可选时长仅当实参为 number 时取值，按 32 位截断后做无符号范围校验，越界 / 负数 / `NaN` 一律回落默认值而非钳到边界（`0x18000a4ca..0x18000a6f4`）：

    | 参数        | 合法区间     | 默认值 |
    | ----------- | ------------ | ------ |
    | `timeoutMs` | `[1, 30000]` | `2000` |
    | `graceMs`   | `[0, 2000]`  | `400`  |
    | `minHoldMs` | `[0, 5000]`  | `1200` |

  - **Worker（`0x180009880`）**：
    1. 查表未知 → `error:"unknown_paste_token"`（`0x1800098e1`），其余键取 Worker 构造初值（数值键均为 `0`）；
    2. `readsBeforeDispatch = dispatched ? 令牌值 : 0`（`0x180009927..0x180009936`；令牌值恒 0，见 §9.7）；
    3. 阶段一：持令牌锁等待 `reads > 0` 或 `changed`，截止 `start + timeoutMs`；超时 → `pasteboard_read_timed_out`（`0x180009a17`），期间 `changed` → `pasteboard_changed_during_paste`（`0x180009b85`）；
    4. 阶段二入口：**首次观测到读取之后**才拷贝 `reads / readerPid / refusedReads / unverifiedReads`（`0x180009a29..0x180009a50`）——拒返计数因此只在至少一次合法读取后才进入返回包；
    5. 滑动窗口：`deadline = max(firstRead + minHoldMs, now + graceMs)`，每观测到新读取即重拷 `reads / refusedReads / unverifiedReads`（`readerPid` 保持首读值不重拷，`0x180009b58..0x180009b79`）并重新武装；到期无新读取即结束；
    6. `holdMs = now - start`（`0x180009bd7`，自 Worker 开始执行起算），随后解锁并复核 `GetClipboardOwner() == ownerHwnd`，不等即 `pasteboard_changed_during_paste`（`0x180009be6..0x180009c38`）；
    7. `OnError` → 同封套 `error:"worker_error"`。
  - **返回键序**：`ok, reads, readsBeforeDispatch, holdMs, readerPid, refusedReads, unverifiedReads, error`（`0x180009d30`）；成功时 `error === null`，失败时 `ok === false`。

- **`pasteboardFinishProvidedPaste(token)`**：
  - 实参少于 1 个或非 number → `TypeError("pasteboardFinishProvidedPaste(token) expects a token")`；
  - 查表未知 → `Promise<true>`（幂等，`0x18000aadb`）；
  - 置终结标志（`xchg`，`0x18000aaef`），**不**唤醒条件变量——并发等待中的 `awaitRead` 不因 finish 提前结算，其后由还原时的 `EmptyClipboard` 经 `WM_DESTROYCLIPBOARD` 置 `changed` 再唤醒；
  - 以 2000ms 预算同步派发 `RestoreSnapshotOnOwner`（`0x18000ab3c` / `0x18000abd1`），`Promise` 结算为其布尔值；派发未完成或 `OnError` → `false`（`0x18000ada0`）。

### 9.7 `WM_RENDERFORMAT` 四道门禁与拒返计数口径

- **官方锚点**：`ProvidedPasteWndProc` `0x1800068f0`；`WM_RENDERFORMAT` 处理 `0x180006b02`；`WM_DESTROYCLIPBOARD` `0x1800069b5`；`WM_RENDERALLFORMATS` `0x180006a1b`。
- **四道门禁（顺序固定，全部通过才渲染）**：
  1. `!dispatched`（未 `markDispatched`）→ **静默拒返**：不渲染、不递增任何计数、不唤醒等待方（`cmpb $0, 0xd8` → `je 0x180006d1f`，该目标仅解锁并返回 0）；
  2. `finished` → 拒绝渲染（`0x180006b56`）；
  3. `GetOpenClipboardWindow() == NULL`（无法核验读者身份）→ 拒绝并 `unverifiedReads++`（`0x180006b71` → `0x180006d19`）；
  4. `expectedReaderPid != 0 && readerPid != expectedReaderPid` → 拒绝并 `refusedReads++`（`0x180006bb7..0x180006bdc`）；通过则记录 `readerPid`。
- **计数口径**：`readsBeforeDispatch` 对外恒为 `0`——`WM_RENDERFORMAT` 未派发拒返**不**递增，唯一写入点是 `markDispatched` 首次标记写入的 `0`。任何"未派发读取尝试计数"的实现都会令 `awaitRead.readsBeforeDispatch` 与官方不一致。
- **渲染与唤醒**：按请求格式定位载荷，`GlobalAlloc(GMEM_MOVEABLE)` + `memcpy` → `SetClipboardData`（失败 `GlobalFree`）；仅成功后 `reads++` 并 `notify_all`（`0x180006cd2` / `0x180006ce8`）。三条拒返路径均不唤醒等待方。
- **`WM_DESTROYCLIPBOARD`**（他人 `EmptyClipboard` 接管；本仓自身还原时的 `EmptyClipboard` 按 Win32 文档同样会把该消息发给当时的属主窗口）：`changed = true` 并 `notify_all`。
- **`WM_RENDERALLFORMATS`**：`OpenClipboard(ownerHwnd)` 成功且 `GetClipboardOwner() == ownerHwnd` 时逐条具体化载荷（不设终结门禁，与官方一致）。

### 9.8 常驻 Owner 线程生命周期、同步派发与卸载顺序

- **单例常驻线程**（首次派发时懒启动，绝不随单次 begin 创建；官方 `0x180006ffd..0x1800070da`、线程例程 `0x180006da0`）：`WNDCLASSW` + `RegisterClassW(L"ZCodeCuaProvidedPasteOwner")` + `CreateWindowExW(0, class, L"", 0, 0,0,0,0, …)` 消息窗，`GetMessageW` 循环常驻；窗口句柄即剪贴板属主身份，令牌 id 登记在 `GWLP_USERDATA`。
- **同步派发（`0x180006f30`）**：`PostMessageW(hwnd, WM_APP+0x401, 0, task)`（`0x180007339`）+ 任务自带自动复位事件 + `WaitForSingleObject`；Owner 线程 `thread_local` 标志置位时直接内联执行（`0x180006f7b`），避免等待自身死锁。
- **任务状态机（`0x180006942` / `0x180007363..0x180007387`）**：`0 待执行 / 1 执行中 / 2 已完成 / 3 调用方已放弃`；WndProc 以 CAS `0→1` 取得执行权、`1→2` 宣告完成，调用方等待超时以 CAS `→3` 宣告放弃；"完成"与"放弃"各由一次 CAS 唯一裁决，未开跑的任务被跳过，已开跑的任务完成后交 `onAbandon` 回滚。
- **锁序（无死锁不变量）**：令牌锁 `tok->mtx` 内只做计数读写与条件变量等待，绝不跨 `OpenClipboard` / `SetClipboardData` / `GetOpenClipboardWindow` 持有；全局令牌表锁与 `g_owner.mtx` 只做指针交换，绝不持有期间等待 Owner 线程。
- **卸载（`ShutdownProvidedPaste()`，§2.3 第 [5] 步，由 `CleanupAddon` 在最后一个活跃 env 退出时调用）**：
  1. 逐个在途令牌：持令牌锁置 `finished` 与 `changed` 并 `notify_all`（仍在等待的 `awaitRead` 立即按 `pasteboard_changed_during_paste` 结算，不必等到自身超时）；
  2. 以 2000ms 预算同步派发 `RestoreSnapshotOnOwner`（仅 Owner / 令牌匹配时还原快照，绝不覆写外部接管后的剪贴板）；
  3. 清空全局令牌表；
  4. `PostMessageW(hwnd, WM_CLOSE)` → `DefWindowProcW` 销毁窗口 → `WM_DESTROY` → `PostQuitMessage` 终止消息循环（窗口归属 Owner 线程，禁止跨线程 `DestroyWindow`）；
  5. 先在 5000ms 内等线程置出退出标志；等到了再 `WaitForSingleObject` 等它真正结束（随即返回）；超时、或者在 Owner 线程自身上被调用，则只关闭线程句柄、不等待（关闭句柄不影响线程继续运行；线程例程只在本代仍是当前代时回写全局状态）。线程由 `CreateThread` 创建、句柄放在 `ScopedHandle` 里（§17.4）：进程退出阶段不存在会被析构的可结合 `std::thread`。

### 9.9 与官方 4.0.0 差异清单（有意分歧：依据与替换条件）

**蓝图 / 首轮实现口径勘误（以官方二进制为准，本仓已对齐，不构成差异）**：

| 蓝图或首轮实现口径                                                   | 官方实证                                                                                                                                                                        | 本仓实现                                     |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| `WM_RENDERFORMAT` 未派发拒返时递增 `readsBeforeDispatch`（蓝图）     | 该拒返路径不递增（`0x180006b4a` → `0x180006d1f`）；字段唯一写入点为 `markDispatched` 写 `0`（`0x180009630`）；`awaitRead` 仅在已派发时拷贝（`0x18000992f`）；官方真机实测恒 `0` | 未派发静默拒返；`readsBeforeDispatch` 恒 `0` |
| 写路径 `GlobalAlloc` / `GlobalLock` 失败返回 `write_failed`（蓝图）  | 码值保持初值 2（`0x180005a4d` / `0x180005b75`）                                                                                                                                 | `unavailable`                                |
| 写成功封套带 `text` 键（首轮实现）                                   | 码值 0 时直接跳过 `error` / `text` 分支（`0x180005c20`）                                                                                                                        | 仅 `{ok:true}`                               |
| 已终结令牌在 `markDispatched` / `awaitRead` 中提前判失效（首轮实现） | 查表 `0x1800066c0` 不过滤终结标志，两个 Worker 均无 `finished` 分支                                                                                                             | 不过滤；渲染由 WndProc 终结门禁拒绝          |
| 拒返计数随每次唤醒拷贝、`finish` 即时唤醒 `awaitRead`（首轮实现）    | 仅在至少一次合法读取后拷贝（`0x180009a29`），新读取只重拷三项（`0x180009b58`）；`finish` 仅 `xchg` 置位、不唤醒（`0x18000aaef`）                                                | 同官方                                       |

**有意分歧（逐项依据与替换条件）**：

| 编号   | 差异点                                               | 官方现状（锚点）                                                                                                                                                                                                                                                         | 本仓实现与理由                                                                                                                                           | 替换条件                                                                                          |
| ------ | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| **D1**（已闭合） | （**已闭合**：写剪贴板不再计入变更序号，台账 116 第五块，见 §17.6.3 第 3 条；替换条件里说的消费方——`windowsOperationScene` 与 `clickAtPoint` 的关联门控——早已存在，原先「对外不可观测」的说法不成立，见 §17.6.2。本行原文保留）剪贴板写成功后 `MarkMutation()`                      | `ClipboardWriteWorker::Execute`（`0x180005980..0x180005b90`）调用表为 `MultiByteToWideChar` / `GlobalAlloc` / `GlobalLock` / `memcpy` / 互斥量 / 剪贴板 4 项（`OpenClipboard` / `EmptyClipboard` / `SetClipboardData` / `CloseClipboard`）/ `GlobalFree`，无任何序号递增 | 按 W13 蓝图调用；`g_mutation_sequence` 当前全工程只写不读（`ax_win_state.cc:67`），对外不可观测                                                          | 一旦 `g_mutation_sequence` 出现消费方（如 W14 元素缓存陈旧判定），立即删除该调用以与官方一致      |
| **D2** | `ProvidedPasteBeginWorker` 的 `g_shutting_down` 门禁 | 无（`0x180008150` 起仅 DPI 上下文与登记）                                                                                                                                                                                                                                | 卸载后不再接管，避免清理钩子 `join` 回收常驻线程之后又把它拉起                                                                                           | 长期保留（随 B2）                                                                                 |
| **D3** | 派发等待预算                                         | 线程就绪 `5000ms`（`0x1800070e6`）与任务完成 `5000ms`（`0x18000735d`）各自固定                                                                                                                                                                                           | 单一截止预算：就绪与任务合计 `Begin 5000ms` / `Finish 2000ms`（后者取自蓝图对 `0x18000ab3c` 的解读）                                                     | 真机若出现官方 `finish` 返回 `true` 而本仓因 2000ms 预算返回 `false`，将 Finish 预算回调至 5000ms |
| **D4** | begin 失败后的令牌收尾                               | Worker 与接管任务的早退路径均不摘表，令牌滞留全局表（`0x1800082bc` / `0x1800085b8`）                                                                                                                                                                                     | 按"是否触碰剪贴板"代为清理：从未开跑或未接管即摘表；已开跑未完成交 Owner 线程 `onAbandon` 收尾；回滚且快照还原失败的令牌（`restorePending`）保留以供重试 | 长期保留（官方为泄漏，无对外可观测面）                                                            |
| **D5** | 接管后调用方超时放弃的回滚                           | 接管任务只接收状态指针（`0x180008370`），无回滚钩子：该竞态下剪贴板停留在"已接管但无人认领"的延迟提供态                                                                                                                                                                  | 任务状态 `→3` 后由 `onAbandon` 在 Owner 线程还原快照并摘表                                                                                               | 长期保留（数据安全）                                                                              |
| **D6** | Owner 线程可退出 + 代次隔离                          | 常驻线程永不退出（WndProc `0x1800068f0` 无 `WM_DESTROY` 处理）                                                                                                                                                                                                           | `WM_DESTROY → PostQuitMessage`、代次计数、5000ms 有界等待后不再等待（线程句柄形态见 §17.4）                                                                                 | 长期保留（随 B2）                                                                                 |
| **D7** | `ShutdownProvidedPaste()` 环境清理钩子               | 官方无此清理                                                                                                                                                                                                                                                             | §9.8 卸载顺序；额外置 `changed` 以即时唤醒在途 `awaitRead`                                                                                               | 长期保留（随 B2）                                                                                 |
| **D8** | `finish` 派发完成但未还原时的收尾                    | 额外等待约 10ms 再结算（`0x18000abe8..0x18000ac51`）                                                                                                                                                                                                                     | 直接结算 `false`                                                                                                                                         | 可忽略（仅时序差 10ms）                                                                           |

### 9.10 W13 范围说明与本机验证边界

- 本机 macOS 无 MSVC / Windows SDK，无法执行 MSVC `/W4 /permissive-` 双架构实编、`check-win-pe-baseline.mjs --stage=w13 --official` 与 Win11 双架构真机探针；已基于官方 4.0.0 x64 反汇编与自写 Win32 桩头完成 `clang++ -std=c++17 -fsyntax-only -Wall -Wextra -Wconversion -Wsign-conversion -Wshadow` 等严格告警的静态校验（`clipboard_win.cc` 自身 0 诊断），PE 门禁 `w13` 阶段条款（user32 剪贴板族 10 项、gdi32 `GetEnhMetaFileBits` / `SetEnhMetaFileBits` / `DeleteEnhMetaFile`、契约字符串与 UTF-16 字面量、2 个 Worker 名）已逐条静态比对在场，全文件 Win32 调用仅落在 `kernel32.dll` / `user32.dll` / `gdi32.dll`。
- 真机对齐口径：`probe-win-clipboard-multiformat.mjs` 以官方为基线比较 `readsBeforeDispatch` 的 `>0` 折叠值与全部拒返计数的 `>0` 折叠值；本仓实现须使 S3（未派发拦截 / pid 钉扎 / 未验证读）三条比较与官方一致。
- CF_BITMAP / CF_PALETTE / CF_METAFILEPICT 不进入快照（与官方一致），位图类剪贴板内容在 begin → finish 后不保证恢复。

---

## 10. W14a：Surface 宿主策略、21 字段窗口上下文与双层防抢焦 RAII 护盾

### 10.1 双层防抢焦 RAII 护盾与跨 TU 契约

- **官方锚点**：Layer 1 `WS_EX_NOACTIVATE`（`0x180073db0` 构造 / `0x180073f70` 析构 / `0x180073bc0` 摘表）；Layer 2 `EnableWindow(FALSE)`（`0x180074240` 构造 / `0x180074400` 析构 / `0x180074070` 摘表）；宿主识别 `IsUwpOrWinUi3Window`（`0x180073390`）、`IsChromiumTopWindow`（`0x180073580`）。
- **跨 TU 唯一声明与实现边界**：
  - 唯一声明位于 `src/win/ax_win_shared.h`：`ScopedBackgroundFocusShield`、`RestoreAllFocusShields()`、`IsUwpOrWinUi3Window(HWND)`、`IsChromiumTopWindow(HWND)`；
  - 唯一实现位于 `src/win/surface_menu_win.cc`（两张引用计数表、互斥量、条件变量与单调令牌计数器均收口于匿名命名空间，头文件零可变静态）；
  - `ax_win_module.cc` 的 `TeardownGlobalResources()` 第 [6] 步调用 `ax_win::RestoreAllFocusShields()`（对应 spec B2 防御性清理）。
- **构造与析构不变量**：
  1. `root_hwnd == nullptr` 直接空操作返回；否则经 `GetAncestor(root_hwnd, GA_ROOT)` 归一化并校验 `IsWindow` 与 `pid != 0`。
  2. **Layer 1（`WS_EX_NOACTIVATE`）**：所有有效根窗均参与引用计数；首次进入若原样式不含 `WS_EX_NOACTIVATE` 则置位并记 `restore_clear_flag = true`，已含则不触碰且析构时不误清。
  3. **Layer 2（`EnableWindow(FALSE)`）**：仅当 `allow_disable_enable && (force_disable_enable || IsUwpOrWinUi3Window(root) || IsChromiumTopWindow(root))` 时启用（构造第三参 `bool allow_disable_enable = true`，传 `false` 时等价于官方独立 Layer 1 护盾 `0x180073db0`，供 `PostMessage{Key,Char,Scroll,Drag}` 在 UWP/Chromium 上仅挂 `WS_EX_NOACTIVATE` 而不触发 `EnableWindow(FALSE)`）；首次进入记录 `was_enabled = IsWindowEnabled(root)` 后 `EnableWindow(root, FALSE)`。
  4. **锁外恢复与逆序析构**：析构严格先解 Layer 2 再解 Layer 1；计数归零时先置 `removing = true`（并发入栈者经 `condition_variable` 等待）并**释放互斥量后再执行** `EnableWindow` / `SetWindowLongPtrW`（校验 `IsWindow && cur_pid == saved_pid` 防 HWND 复用误伤），防止跨线程 `WM_ENABLE` 重入死锁；随后重锁摘表并 `notify_all()`。
  5. **租约令牌隔离**：每层表项附单调 `uint64_t token`，`RestoreAllFocusShields()` 清空两张表后在途未析构护盾的迟到析构因令牌不再命中而安全退化为空操作。

### 10.2 `classifyPostMessageDelivery`：zero-hwnd 实证与 11 类名 54 格策略矩阵

- **官方锚点**：N-API 入口 `0x1800491c0..0x1800498b0`，核心策略 `0x180073720..0x1800739c0`。
- **win97 `zero-hwnd` DIFF 根因实证**：
  - 官方 `0x1800493e6` 对 `info[0]` 数值执行 `comisd xmm7(0.0), xmm6; jae → napi_get_boolean(env, 0)`，要求 `std::isfinite(x) && std::floor(x) == x && x > 0.0 && x <= 2^64`。
  - 因此 `[0, "mouse_click"]`、负数、小数、`NaN`/`Infinity`、未知 `kind`、非 `(number, string)` 参数一律同步返回 **`false`**（与 W12/W13 真机基线 `orig:"false"` 100% 一致）；仅当数值等于边界 `2^64`（截断后 `hwnd == nullptr`）时进入核心函数并返 `{delivery: "dropped", host: "invalid_hwnd"}`。
- **11 类名（9 宿主类 × 6 动作 = 54 格）完整策略矩阵**（已移除 W10 误写前缀 `yChrome_WidgetWin_`）：

| 宿主分类（`host`）      | 窗口类名匹配口径（缓冲 256 wchar）                                                            | `mouse_click` | `mouse_move` | `mouse_scroll` | `keystroke`  | `key_combo`  | `text_input` |
| ----------------------- | --------------------------------------------------------------------------------------------- | ------------- | ------------ | -------------- | ------------ | ------------ | ------------ |
| `chromium`              | 顶层前缀 `Chrome_WidgetWin_` / `CefBrowser`                                                   | dropped       | dropped      | dropped        | dropped      | dropped      | dropped      |
| `embedded_chromium_wpf` | 非 Chromium 顶层 + `EnumChildWindows` 含 Chromium 子窗 + 顶层前缀 `HwndWrapper`               | deliverable   | dropped      | dropped        | deliverable  | dropped      | deliverable  |
| `embedded_chromium`     | 非 Chromium 顶层 + `EnumChildWindows` 含 Chromium 子窗 + 非 `HwndWrapper`                     | deliverable   | dropped      | dropped        | deliverable  | dropped      | deliverable  |
| `wpf`                   | 顶层前缀 `HwndWrapper`（无内嵌 Chromium 子窗）                                                | dropped       | dropped      | deliverable    | 前台同根可投 | 前台同根可投 | dropped      |
| `tk`                    | 精确 `TkTopLevel` 或前缀 `TkTopLevel.`                                                        | deliverable   | deliverable  | deliverable    | dropped      | dropped      | dropped      |
| `gtk`                   | 前缀 `gdkWindow` / `gdkSurface`                                                               | dropped       | deliverable  | deliverable    | deliverable  | deliverable  | deliverable  |
| `vcl`                   | 前缀 `SAL`                                                                                    | deliverable   | deliverable  | deliverable    | dropped      | dropped      | deliverable  |
| `winui3_exempt`         | 精确 `ApplicationFrameWindow` / `Windows.UI.Core.CoreWindow` / `WinUIDesktopWin32WindowClass` | deliverable   | deliverable  | deliverable    | deliverable  | deliverable  | deliverable  |
| `unknown`               | 其余全部类名（含无效但非空句柄）                                                              | deliverable   | deliverable  | deliverable    | deliverable  | deliverable  | deliverable  |

> 注：`wpf` 的 `keystroke` / `key_combo` 可投条件为 `GetAncestor(hwnd, GA_ROOT) != nullptr && GetForegroundWindow() != nullptr && GetAncestor(fg, GA_ROOT) == target_root`。

### 10.3 `frameWindowContext`（全 21 字段）

- **官方锚点**：`0x1800291e0..0x18002a95a`（辅助：`0x18000b6f0` 身份代次、`0x180014a50` `GetMenuBarInfo(OBJID_CLIENT)+IsMenu`、`0x180014ad0` + `0x18000b8f0` UIA 菜单验证、`0x180014e40` + `0x180023db0` 菜单前台宿主、`0x180016c00` 跨子线程最深聚焦子窗）。
- **前置门禁**（无 `IsUiaReady()` 硬门禁；任一不满足返 `null`）：非 number / 非有限正整数或 `> 2^53 - 1` → `!IsWindow` → `GetAncestor(hwnd, GA_ROOT) != hwnd`（拒绝子窗）→ `pid == 0` 或 `QueryProcessImagePath(pid)` 为空 → `TryGetValidWindowRect` 失败。
- **全 21 字段（17 顶层 + 4 嵌套 `input`，键序与官方一致）**：
  1. `window_id`
  2. `window_generation`（按 `(pid, tid, GW_OWNER, IsWindow&&IsWindowVisible, processCreationFiletime)` 5 元组追踪；无变更复用，任一变化递增）
  3. `producer_id`（复用 `GetProducerId()`）
  4. `minimized`（`IsIconic`）
  5. `pid`
  6. `tid`
  7. `bundle_id`（`Narrow(QueryProcessImagePath(pid))`）
  8. `owner_window_id`（`GetWindow(hwnd, GW_OWNER)`）
  9. `focused_input_window_id`（跨窗口主线程与全部子窗线程收集 `GetGUIThreadInfo.hwndFocus`，筛选自身或 `IsChild`，沿 `GA_PARENT` 上溯至 `hwnd` 上限 64 取最深者）
  10. `enabled`（`IsWindowEnabled`）
  11. `visible`（`IsWindowVisible && !IsIconic && QueryCloakedMask == 0`）
  12. `is_modal`（经 `IUIAutomation::ElementFromHandle` → `GetCurrentPatternAs(UIA_WindowPatternId, __uuidof(IUIAutomationWindowPattern))` → `get_CurrentIsModal`；无论 `is_menu` 真假均在 UIA 元素可用时查询）
  13. `is_menu`（先 `GetMenuBarInfo(hwnd, OBJID_CLIENT /*-4*/, 0, &mbi) && mbi.hMenu && IsMenu(mbi.hMenu)`；未命中再走 UIA：`Menu`/`MenuBar`，或 `Pane`/`Group` 含 `EqualRect` 且经 `RuntimeId` + `CompareElements` 验真的 `Menu`/`MenuBar` 后代）
  14. `menu_foreground_host_window_id`（**仅 `is_menu == true` 时输出**；三路反查 `fg_root`：`GetGUIThreadInfo(tid).hwndMenuOwner` 根窗 → `GW_OWNER` 链 ≤ 8 跳 → UIA `RawViewWalker` ≤ 64 跳最高原生窗口祖先）
  15. `bounds`（`[x, y, w, h]`，来自 `TryGetValidWindowRect`）
  16. `process_start_time`（**仅 `OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION) + GetProcessTimes` 成功时输出**十进制 FILETIME 字符串；失败省略键而非写 `"0"`）
  17. `input`（**仅 `GetGUIThreadInfo(tid, &gti)` 成功时输出**，直接输出原始句柄不做 `GA_ROOT` 裁零）：
      - 18. `input.active`（`gti.hwndActive`）
      - 19. `input.focus`（`gti.hwndFocus`）
      - 20. `input.capture`（`gti.hwndCapture`）
      - 21. `input.menu_owner`（`gti.hwndMenuOwner`）

### 10.4 `enumerateSurfacesForFrame`（全量 Z-order `layer` / 12 过滤规则 / 5 路归属）

- **官方锚点**：`0x1800240e0..0x180028329`（辅助：`0x180023b60` `IsSystemSurfaceClass`、`0x180023c50` `#32768/#32770` 豁免、`0x180023cc0` `HasFocusedDescendantInWindow`、`0x180023d60` `OwnerChainReaches`、`0x180023db0` `HighestNativeWindowAncestor`）。
- **门禁与参数**：`!IsUiaReady()` **先于**参数校验返 `null`；非双 number 抛 `TypeError("enumerateSurfacesForFrame(pid, rootHwnd) expects two numbers")`；`pid <= 0` / `rootHwnd` 非 `(0, 2^53-1]` 整数 / `!IsWindow` / `PidOf(root) != pid` 返 `null`；通过后挂 `ScopedDpiAwareness`。
- **全量 Z-order `layer`**：首遍 `EnumWindows` **不过滤可见性**，0-based 序号写入每个幸存窗记录，随后同时落入 `surfaces[i].layer` 与 `independent_candidates[i].layer`（根除 W10 仅枚举可见窗导致 `layer` 偏小及 candidate 恒 0 的失配）。
- **12 条过滤规则（严格按官方顺序）**：
  1. `mandatory:invisible`（`!IsWindowVisible`）
  2. `mandatory:child`（`GWL_STYLE & WS_CHILD`）
  3. `mandatory:no_client`（`GetClientRect` 宽或高 `<= 0`）
  4. `cloaked:<mask>`（`DynamicDwmGetWindowAttribute(kDwmwaCloaked) != 0`）
  5. `minimized`（`IsIconic`）
  6. `mandatory:no_geometry`（`!TryGetValidWindowRect`）
  - （至此若 `hwnd == root`，标记豁免并保留，跳过第 7–12 条）
  7. `system_class`（精确匹配 6 类：`SysShadow`、`Ghost`、`tooltips_class32`、`#32769`、`#32771`、`#32772`；**不**计入 `decorative_summaries`）
  - （以下第 8–12 条对 `#32768` / `#32770` 或 `HasFocusedDescendantInWindow(hwnd)` 豁免；被过滤者全部计入按**首次出现类名保序**的 `decorative_summaries`，`label = "<class> ×<count>"`）
  8. `decorative:layered_clickthrough`（`WS_EX_LAYERED && WS_EX_TRANSPARENT`）
  9. `decorative:shadow_geometry`（`WS_EX_LAYERED` + 可见 owner 为 root 或 owner 链可达 root + 与 owner Z 序紧邻 `GW_HWNDNEXT`/`GW_HWNDPREV` + 四边外扩差值全在 `[0, 32]` 且至少一边 `> 0`）
  10. `decorative:offscreen`（与虚拟屏幕 `[SM_XVIRTUALSCREEN..+CX, SM_YVIRTUALSCREEN..+CY]` 无交集）
  11. `decorative:shadow_owner_form`（`WS_EX_LAYERED && GW_OWNER != root`）
  12. `decorative:keytip_cluster`（Pass 2：同 `(class_name, title, GW_OWNER)` 簇全员 `WS_EX_NOACTIVATE` 且 client `<= 40×40` 且成员数 `>= 2` 时，仅保留包围盒面积首个最大者，其余滤除）
- **5 路归属与同 exe 切分**：
  1. `window` / `presentation_root`（`hwnd == root`）
  2. `owned_popup` / `owner_chain`（`OwnerChainReaches(hwnd, root)` ≤ 8 跳）
  3. `menu_popup` / `menu_thread_parent`（汇总 `root` 与已归属 `owner_chain` 弹窗的全部主/子线程 ID，查 `GetGUIThreadInfo.hwndMenuOwner`，匹配同 `tid` + `IsMenuWindowFast` + `GA_ROOT(hwndMenuOwner) ∈ frame_hwnds`）
  4. `menu_popup` / `uia_ancestor`（`IUIAutomation::get_RawViewWalker` 向上 ≤ 64 跳不动点迭代，总 UIA 查询预算 64 次；最高原生窗口祖先根窗为 `root` 或自身位于 `frame_hwnds` 且异于自身）
  5. `child_window` / `parent_chain`（`EnumChildWindows(root)` 中 `GA_PARENT == root && IsWindowVisible && pid != 0 && pid != root_pid` 且 `TryGetValidWindowRect` 有效，`layer = -1`）
  - 未归属窗口经 `CompareStringOrdinal(..., TRUE) == CSTR_EQUAL` 与 `root_pid` 及已归属跨进程 surface 的映像路径集合比对：命中入 `independent_candidates`（`attribution_failure: "no_owner_no_uia_no_menu_state"`，保留全量 `layer`），否则入 `filtered`（`reason: "unattributed_other_exe"`）。
- **供 W15 `windowsOperationScene` 复用的共享辅助**：经官方二进制交叉引用核实，`0x18002a960`（`windowsOperationScene`）直接调用 `0x180023b60`（`IsSystemSurfaceClass`）、`0x180023cc0`（`HasFocusedDescendantInWindow`）与 `0x18000b6f0`（`QueryWindowIdentityGeneration`），已统一声明于 `ax_win_shared.h` 并在 `surface_menu_win.cc` 实现，供 W15 直接复用。

### 10.5 W14a 本机验证边界与下游注意事项

- **本机验证（macOS）**：无 MSVC / Windows SDK，未执行 MSVC `/W4 /permissive-` 双架构实编、PE `--stage=w14` 扫描与 Win11 双架构真机探针；已基于官方 4.0.0 x64 反汇编与 W14 Win32/UIA 桩头完成：
  1. `clang++ -std=c++17 -fsyntax-only -Wall -Wextra -Wconversion -Wsign-conversion -Wshadow` 对 `surface_menu_win.cc`、`ax_win_module.cc`、`ax_win_state.cc` 均 **0 警告 0 错误**；
  2. 编译真 `surface_menu_win.cc` 为可 `dlopen` 的模拟 N-API 台架（`/tmp/wf-land/w14-harness/w14a_harness.node`），经钉版 Node 24.14.0 运行 5 组行为测试（54 格策略矩阵 + `zero-hwnd → false` + `2^64 → invalid_hwnd` + 双层护盾引用计数/逆序析构/`RestoreAllFocusShields` + 21 字段 `frameWindowContext` + 12 过滤 5 路归属全量 `layer` `enumerateSurfacesForFrame`）全部通过。
- **跨 TU 已知后续协同点（超出 W14a 文件边界，记录备查）**：
  - `ax_win_state.cc` 的 `GetProducerId()` 当前使用首次调用 `GetSystemTimeAsFileTime`，而官方 `0x18000b6f0`/`0x1800291e0` 使用自身进程 `GetProcessTimes` 创建 FILETIME（格式均为 `<pid>:<uint64>`，不影响结构断言，W15 统一收敛）；
  - `ax_win_uia.cc:566` 的旧 `QueryWindowGeneration(HWND)` 与 `input_hook_win.cc` 的菜单 `GetMenuBarInfo(OBJID_MENU)` 可在后续阶段复用 W14a 新增的 `QueryWindowIdentityGeneration` 与 `OBJID_CLIENT` 口径（W15 的 `windowsOperationScene` 条目已改用 `QueryWindowIdentityGeneration`；`GetProducerId()` 时间源与 `OBJID_CLIENT` 口径因 `ax_win_state.cc` / PostMessage 公共设施不在 W15 文件边界内，仍未收敛，见 §11.12）。

---

## 11. W15：低级输入钩子线程、`g_extraInfoTag` 激活、按住状态机、操作关联门控与 `windowsOperationScene`

> 行为依据：官方 4.0.0 x64 `ax_native.node` 反汇编（本文地址均为 `.text` 虚拟地址），并以 W11–W14 真机基线 JSON 交叉印证。唯一实现在 `src/win/input_hook_win.cc`；跨 TU 仅暴露 §11.10 的 3 个函数。PE 门禁随 W15+W16 升至 `--stage=w16`：新增 6 个 `USER32.dll` 静态导入（`SetWindowsHookExW`、`UnhookWindowsHookEx`、`CallNextHookEx`、`SetMessageExtraInfo`、`PeekMessageW`、`PostThreadMessageW`）与第 21/22 号具名 Worker（`TypeTextOutcomeWorker`、`WinBoolWorker`，累计 22/22）。

### 11.1 状态所有者、锁序与回调铁律

全部可变状态唯一定义在 `input_hook_win.cc` 匿名命名空间（§2.1 铁律 1），头文件零可变静态。

| 状态（本仓命名）                                                                                                                                      | 官方全局（x64）                                                               | 语义                                                                                                     |
| ----------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `g_extra_info_tag`（`ax_win_state`）                                                                                                                  | `0x1800c6020`                                                                 | 自身注入标记：32 位非零，零扩展至 `ULONG_PTR`（§11.2）                                                   |
| `g_hooks_installed`（`ax_win_state`）                                                                                                                 | `0x1800c6072`                                                                 | 双钩子均挂装成功即 `true`，是 `monitor_ready` 的唯一来源                                                 |
| `g_input_counter_own` / `g_external_input_sequence` / `g_input_counter_other_injected` / `g_input_counter_unmarked` / `g_input_counter_truncated_tag` | `0x1800c6140` / `0x1800c6168` / `0x1800c60c8` / `0x1800c6160` / `0x1800c6178` | 钩子回调 `relaxed` 原子计数（`input_monitor_counters` 四键 + `external_input_sequence`）                 |
| `g_mutation_sequence`（`ax_win_state`）                                                                                                               | `0x1800c6138`                                                                 | 变更序号：28 个变更型导出每次调用 +1（§11.4）                                                            |
| `g_tracked_vks` / `g_tracked_mouse_ups`                                                                                                               | `0x1800c6028` / `0x1800c6010`                                                 | 按住表：待抬起的 VK / 待配对的鼠标 UP 标志（§11.5）                                                      |
| `g_input_cancel_all`                                                                                                                                  | `0x1800c6070`                                                                 | `cancelPendingInputHolds` 置位后**粘滞**，此后一切注入拒发                                               |
| `g_active_hold_count` / `g_cancelled_sessions`                                                                                                        | `0x1800c60d8` / `0x1800c61c8`                                                 | 活跃 hold 计数 / 已取消会话集合（只增不删）                                                              |
| `g_hook_thread` / `g_hook_thread_id`                                                                                                                  | `0x1800c60d0` / `0x1800c6158`                                                 | 钩子线程句柄 / 线程 id（§11.3）                                                                          |
| `g_send_serial_mutex`（**try-lock**）/ `g_input_hold_table_mutex` / `g_hold_state_mutex` / `g_hold_wake_cv`                                           | `0x1800c3ca0` / `0x1800c3cf0` / `0x1800c3da0` / `0x1800c60e0`                 | 发送串行化（6 个持有者全部 try-lock，失败即时 `false`）/ 按住表（阻塞锁）/ hold 状态（阻塞锁）/ 取消唤醒 |

- **锁序**（与官方一致，绝不反向嵌套）：`g_send_serial_mutex → g_input_hold_table_mutex`；`g_send_serial_mutex → g_hold_state_mutex`。`cancelInputHoldsForSession` / `ReleaseAllHeld` / `hasActiveInputHolds` 只取单锁且不在持锁期间等待；仅 `WaitForHold` 在 `g_hold_state_mutex` 上等待 `g_hold_wake_cv`（官方 `0x180004480`）。
- **`g_send_serial_mutex` 是 try-lock**：官方对其 6 个持有者调用的全是 `_Mtx_trylock` 桩 `0x180076b78`（栈上造 `{0,0}` timespec 再进 `_Mtx_dolock`，零超时）——`PressChord` `0x1800135a6` / `RunHoldKey` `0x1800138a1` / `PerformClick` `0x18001bff0` / `drag` `0x18003ff79` / `keyDownGlobal` `0x180042bac` / `keyUpGlobal` `0x180043131`，失败分支为 `xor bl,bl` 或 `napi_get_boolean(env,false)` **即时返回 `false`、绝不排队**；阻塞式 `_Mtx_lock` 桩 `0x180076b70` 只用于按住表锁（`MoveAbs` `0x18001b6f9` / `ClickOnce` `0x18001bb59`）与 hold 状态锁。因此**在途 hold（最长 30 s）期间**官方的 `keyUpGlobal` / `keyDownGlobal` / `pressKeyGlobal` / `holdKeyGlobal[Async]` / `clickAtPoint[Async]` / `drag`（含 `setFocused` 尾部回退点击）一律立即 `false`，异步侧立即结算 `Promise<false>`、不会在 hold 结束后补做；`moveTo` / `scrollAt`（只取按住表锁）与 `typeTextGlobal[Async]`（无锁）照常可用。本仓 6 处均为 `std::unique_lock<std::mutex>(g_send_serial_mutex, std::try_to_lock)`，`owns_lock()` 为假即返回 `false`。
- **回调铁律**：`LowLevelMouseProc`（`0x1800128d0`）/ `LowLevelKeyboardProc`（`0x180012940`）运行在钩子线程的消息分发上下文，系统对低级钩子回调有超时（超时即静默摘钩），因此回调内**零锁、零分配、零 IO、零 COM**——只读取 `dwExtraInfo` / `flags`、`relaxed` 原子加计数、尾调 `CallNextHookEx`。
- **回调分类**（鼠标）：`nCode >= 0` 时，`dwExtraInfo == tag` → `own`；否则 `external_input_sequence +1`，再按 `flags & LLMHF_INJECTED` 分 `other_injected` / `unmarked`，且当 `dwExtraInfo == low32(tag)` 时 `truncated_tag +1`（tag 恒为 32 位零扩展，故该计数在本仓与官方均为恒 0，保留分支只为位级对齐）。（键盘）：非自身 tag 一律 `external_input_sequence +1`，官方不按 `LLKHF_INJECTED` 细分键盘、亦不计 `own`。

### 11.2 `g_extraInfoTag` 与打标发送

- **公式**（官方 `0x1800015e0`）：`tag = pid ^ creation.dwLowDateTime ^ creation.dwHighDateTime ^ low32(&g_mutation_sequence)`，结果为 0 则置 1，零扩展至 `ULONG_PTR`。`EnsureExtraInfoTag()` 幂等，由 `InitInputMonitorHooks()` 在任何导出可调用之前初始化（Session 0 亦初始化，钩子线程同样启动）。本仓 `&g_mutation_sequence` 的地址与官方不同，tag 数值必然不同——tag 仅用于本进程内自识别，不跨进程/跨模块比较，无数值对齐要求。
- **打标发送** `SendTagged()`（官方 `SendTaggedInput` `0x180012b20`）：复制调用方 `INPUT`，`INPUT_MOUSE` 写 `mi.dwExtraInfo`、`INPUT_KEYBOARD` 写 `ki.dwExtraInfo`，`SendInput` 后返回「全部送达」；**不触碰** `g_mutation_sequence`。本 TU 一切注入一律走此函数。
- **光标消息打标**：`ClickOnce` 以 `SetMessageExtraInfo(tag)` 包夹 `SetCursorPos`（`0x18001bb00`），使系统为该移动排队的鼠标消息携带 tag，随后恢复先前的 extra info。

### 11.3 低级输入钩子线程生命周期（启动 / 回调 / 停止 / 卸载）

- **启动**（`InitModule` 步骤 ④；官方 `0x180047fb2..0x180048016` + 线程入口 `0x180012970`）：`EnsureExtraInfoTag()` → 仅「正在关停」（`g_shutting_down`）时不起——官方在模块入口无条件起线程，本仓同、不设启动态门禁（Session 0 / 启动失败态亦挂装，`monitor_ready = true`；§11.12 D1 已闭合）→ `g_hook_lifecycle_mutex` 内：若有一次停止正在进行则有界陪等其结束（`g_hook_stopped_cv`；停止方的等待不持本锁，故不会互等），再幂等（`g_hook_thread` 非空即返回）→ 启动代次 `g_hook_generation + 1` → `CreateThread`（以 out 参数取得线程 id，**先于 `g_hook_thread` 写入 `g_hook_thread_id`**，停止方只要取到句柄读到的就是该线程的 id）→ 在生命周期锁上有界等待就绪（`kHookStartTimeoutMs = 2000`；官方 `WaitForSingleObject(event, INFINITE)`；等待期间该锁被释放，线程入口方能取锁发布句柄；线程入口的临界区只做纯内存操作，故超时必能按时返回；就绪以「就绪代次 == 本次启动代次」判定，被放弃的旧线程不会误唤醒新一次启动）。
- **线程入口顺序**：① `PeekMessageW(&msg, nullptr, 0, 0, PM_NOREMOVE)` 预建消息队列（保证此后 `PostThreadMessageW` 必有队列可投）→ ② `GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT, &LowLevelMouseProc)` 取模块句柄（低级钩子须提供模块句柄；UNCHANGED_REFCOUNT 使线程不持有自身模块引用）→ ③ 锁外预检（启动代次未作废且未关停）后双挂 `SetWindowsHookExW(WH_MOUSE_LL / WH_KEYBOARD_LL, proc, hMod, 0)`——挂钩不占生命周期锁，`SetWindowsHookExW` 若卡住不会连带卡住启动方的就绪等待与停止方 → ④ 在 `g_hook_lifecycle_mutex` 内（与启动方 / 停止方串行化的唯一临界区，纯内存操作）复查「启动代次不符（停止方超时作废）/ `g_hook_stopping`（已有停止方取走本线程句柄、正在等它退出）/ `g_shutting_down`」：命中即视为已放弃，句柄从未发布，由本线程自摘后直接退出（不进消息循环、不触碰共享槽位）；否则把句柄发布进 `g_mouse_hook` / `g_keyboard_hook` 槽、`g_hooks_installed = 两者皆非空`（release）、记就绪代次 → ⑤ 唤醒启动方 → ⑥ `GetMessageW` 循环。
- **退出**：`WM_QUIT` 使 `GetMessageW` 返回 0（返回 -1 出错亦同）→ `ReleaseOwnHooks`：先以 CAS 清掉自己的线程 id（仅当 `g_hook_thread_id` 仍是本线程 id）→ 仅当句柄槽内仍是本线程装入的句柄（`compare_exchange` 成功取走）时才 `UnhookWindowsHookEx` 并清 `g_hooks_installed` → 线程返回。线程入口不触碰任何 N-API / COM / JS 对象。
- **线程 id 与句柄槽的所有权**：`g_hook_thread_id` 的唯一写入方是持生命周期锁的启动方（先于句柄发布）；清零有两处：线程自退（`GetMessageW` 返回 0 或 -1）时以 CAS 清掉自己的 id（线程入口的发布阶段必经生命周期锁，其退出清零必然晚于启动方的写入，且不会误清后继线程的 id），停止方以 `exchange` 取走 id（置 0）后才投递——每个 id 至多被投递一次。官方由线程自写且从不清零——线程异常自退（`GetMessageW` 返回 -1）后会残留一个可能已被系统回收复用的线程 id，下一次停机就可能向陌生线程投 `WM_QUIT`；本仓停止方还以 `WaitForSingleObject(thread, 0)` 复查线程仍在运行才投递，仅剩「复查后线程即刻退出且其 id 在微秒级内被系统回收复用」的理论窗口。句柄槽遵循「谁以 `compare_exchange` / `exchange` 取走句柄，谁负责摘钩」：停止方超时兜底取走并摘钩后，线程稍后醒来发现槽内已不是自己的句柄便什么都不做（不重复摘钩，也不会误清后继线程的 `g_hooks_installed`）。
- **停止**（`ShutdownInputMonitorHooks()`；官方停机例程 `0x180012ac0`，被 env 清理钩子与 `cancelPendingInputHolds` `0x180046650` 共用）：`g_hook_lifecycle_mutex` 内取走句柄（先置空：后到的停止方 / 启动方不会再用到它）并置 `g_hook_stopping` → `exchange` 取走线程 id → **释放锁后**仅当 `WaitForSingleObject(thread, 0)` 表明线程仍在运行时 `PostThreadMessageW(tid, WM_QUIT, 0, 0)`（线程已自退则不投递、不等待）→ 有界 `WaitForSingleObject`（`kHookStopTimeoutMs = 2000`；官方 INFINITE）——等待期间不持生命周期锁 → 重新加锁清 `g_hook_stopping` 并唤醒 `g_hook_stopped_cv` → `CloseHandle`。没有线程可停时若另一停止方正在等待则陪等到它结束（并发调用幂等）。**超时兜底**（系统级卡死）：启动代次再 +1 使该线程的后续动作自我作废（它若还卡在入口，锁内复查见到代次不符即自行摘钩退出、不触碰任何共享槽位），清 `g_hooks_installed`，并由停止方 `exchange` 取走两钩句柄各摘一次，保证不再有回调进入本模块且清理钩子不被无限挂起。
- **关停竞态**：清理钩子先置 `g_shutting_down` 再停钩子，而 `PostThreadMessageW` 要求目标队列已存在。线程入口在生命周期锁内复查关停标志与「停止进行中」标志：命中即不发布、自摘、直接退出（不等 `WM_QUIT`）；已发布则队列必已存在，`WM_QUIT` 不会因「队列未建」而丢失。停止方等待期间不持生命周期锁，故即便就绪等待超时后立即关停（线程尚未执行到入口、`WM_QUIT` 因队列未建而投递失败），线程醒来后也能立即取锁见到 `g_hook_stopping` 并退出，不会与停止方互等到超时。双挂皆失败时线程仍进入消息循环（与官方同），`g_hooks_installed` 为 `false`。
- **卸载安全**：停止只在 N-API env 清理钩子（环境线程、VM 存活、不持加载器锁）中发生，绝不在 `DllMain`（§2.3）；`ShutdownInputMonitorHooks` 不取任何输入/按住锁，与在途 `PerformClick` / `RunHoldKey` 无锁依赖；钩子线程终止后系统即停止向其派发低级钩子回调。Node 不会在 env 存活期间卸载原生插件，线程句柄在停止时即关闭，不存在「回调进入已卸载模块」的窗口。

### 11.4 变更序号：28 个变更型导出每次调用 +1

- **官方机制**：模块初始化（`0x180047f80`）经辅助函数 `0x180049080` 为恰好 28 个导出注册蹦床 `0x180050b70`——`lock inc g_mutation_sequence` 后再调内层函数。因此**每次调用**（含被启动态门禁直接返回的调用）序号 +1，与是否真正发送输入无关。
- **28 个变更型导出**：`postMessageClickAsync`、`postMessageCharAsync`、`postMessageKeyAsync`、`postMessageScrollAsync`、`postMessageDragAsync`、`invokeAcceleratorAsync`、`setValueReadbackAsync`、`hitTestInvokeAtPointAsync`、`elementPatternCallAsync`、`performAction`、`setValue`、`setFocused`、`selectText`、`scrollElement`、`clickAtPointAsync`、`clickAtPoint`、`moveTo`、`scrollAt`、`drag`、`mouseDown`、`mouseUp`、`typeTextGlobal`、`typeTextGlobalAsync`、`pressKeyGlobal`、`keyDownGlobal`、`keyUpGlobal`、`holdKeyGlobal`、`holdKeyGlobalAsync`。
- **非变更型**（不计序号、无启动态门禁）：`windowsOperationScene`、`cancelPendingInputHolds`、`cancelInputHoldsForSession`、`hasActiveInputHolds`、`preventActivation` / `reenableActivation` / `isFocusStealPrevented`、`elementValueReadAsync`。
- **本仓落地**：本 TU 的 19 个变更型导出（14 个全局输入导出 + 5 个 PostMessage 导出）一律以 `MarkMutation()` 为入口第一条语句，随后才是 `IsUiaReady()` 门禁；`PmPost` 不再逐条送达计数。该口径是 §11.8 关联门控 `g_mutation_sequence == proof + 1` 成立的前提。

### 11.5 按住状态机与取消

- **按住表写入方**（均持 `g_input_hold_table_mutex`）：
  - `TrackKeyDown`（官方 `0x180012c80`）：`cancel_all` 置位即拒 → 单条 `KEYBDINPUT{wVk = vk}`（`wScan` / `dwFlags` 皆 0）送达后把 `vk` 登记进 `g_tracked_vks`；
  - `TrackKeyUp`（`0x180012e20`）：**不受** `cancel_all` 约束（取消后仍须能抬键）→ `KEYEVENTF_KEYUP` 送达后出表；
  - `TrackMouseDown` / `TrackMouseUp`（`0x18001b800` / `0x18001b9b0`）：DOWN 受 `cancel_all` 约束，送达后把 UP 标志登记进 `g_tracked_mouse_ups`；UP 不受限，送达后出表；按钮名仅把 `A–Z` 小写化后精确匹配 `left`（空串同）/ `right` / `middle`（`0x180014150`）。
- **`ReleaseAllHeld`**（`0x180012f60`）：锁表内复制两张表，逐个补发带 tag 的 `KEYUP` / `MOUSEUP`，**送达成功才从原表摘除**（失败项留表，供后续再次兜底），结果取与；无按住即 `true`。
- **和弦 → 键序列**：`ParseChord` 结果经 `ChordVks` 展开为「修饰键按序在前、主键在后」的单一 `vector<WORD>`。`pressKeyGlobal` / `keyDownGlobal` / `keyUpGlobal` / `holdKeyGlobal[Async]` 的空串或非法 token 一律 `false`；**`clickAtPoint` 系的第 5 参不同**：空串直接跳过和弦解析、视为无修饰键继续点击（官方 `0x180040745` `cmp qword [rbp+0xa0],0 ; je 0x1800407b7`），仅非空串解析失败或得到空键序列才 `false`（`0x18004079f` 比较的是解析结果的 begin/end）。
- **`PressChord`**（`0x180013560`）：空和弦 / `cancel_all` → `false`；对 `g_send_serial_mutex` try-lock（`0x1800135a6`，失败即 `false`）成功后全按下、逆序全抬起。
- **`RunHoldKey`**（`0x180013780`）：空和弦 / `cancel_all` / 会话已取消 → `false`；对 `g_send_serial_mutex` **try-lock**（`0x1800138a1`，失败 `xor bl,bl` 即返 `false`、不排队、不计入活跃数）；成功后才取 `g_hold_state_mutex` 令 `g_active_hold_count +1`（`0x1800138c2`；RAII 守卫保证任何路径都 -1）；逐键按下（任一失败即不再等待）；全部按下后 `WaitForHold(duration, session)`；逆序抬键取与；返回「等待完整 && 全部抬起」。
- **`WaitForHold`**（`0x180004480`）：时长夹到 `[0, 30000]`，故 **0 时长立即成功**；持 `g_hold_state_mutex` 以 `steady_clock` 截止期等待 `g_hold_wake_cv`，每轮先查「会话已取消 / `cancel_all` / `g_shutting_down`」→ `false`；到期后复查一次 → `true`。会话名为空串永不取消（`0x1800043f0`）。
- **`keyDownGlobal` / `keyUpGlobal`**：两者在锁内逐键发送前都对 `g_send_serial_mutex` try-lock（`0x180042bac` / `0x180043131`，失败即 `napi_get_boolean(false)`）；`keyDownGlobal` 成功时已按下的键**保持按下**（守卫 `Disarm`），由 `keyUpGlobal`（逆序 `TrackKeyUp`，取与）或取消 / env 清理释放。
- **取消三导出**（无门禁、不看启动态）：
  - `cancelPendingInputHolds`（`0x180046650`）：① 锁按住表置 `cancel_all`（粘滞）→ ② `ax_win::CancelWgcCapture()`（W12 取消入口，保留）→ ③ `ShutdownInputMonitorHooks()`（此后本进程 `monitor_ready` 恒 `false`，直至新 env 再次初始化模块）→ ④ `g_hold_wake_cv.notify_all()` → ⑤ 以 `ReleaseAllHeld()` 的结果作为返回值；
  - `cancelInputHoldsForSession(session)`（`0x180046450`）：无参 / 非字符串 / 空串 → `false`；会话名登记进只增不删的取消集合并唤醒在途 hold，返回「是否为新登记」（重复取消同一会话 → `false`）；
  - `hasActiveInputHolds`（`0x180013b30`）：`g_active_hold_count > 0`。
- **env 清理**（`ShutdownInputHolds`，§2.3 第 [2] 步）：调用方已置 `g_shutting_down` → 唤醒在途 hold → 以 100 ms 上限轮询等待 `g_active_hold_count` 归零（让 Worker 先行抬键）→ `ReleaseAllHeld()` 补发仍滞留的 `KEYUP` / `MOUSEUP`。全 TU 不再使用 `std::thread::detach()`。

### 11.6 鼠标导出：`moveTo` / `scrollAt` / `drag` / `mouseDown` / `mouseUp`

统一形态：`MarkMutation()` → `!IsUiaReady()` 同步返回 `false` → 实参形态不符抛 `TypeError`（`moveTo(x, y) expects two finite numbers` / `scrollAt(x, y, delta, direction) expects three numbers and a direction` / `drag(fromX, fromY, toX, toY, button) expects four numbers and a button` / `mouseDown(button) expects a button string` / `mouseUp(button) expects a button string`）→ 其余非法取值返回 `false`。

- **`moveTo`**（`0x18003e890`）：非有限坐标 → `false`；结果取 `MoveAbs`（`0x18001b6d0`：锁表 → `cancel_all` 即拒 → 虚拟桌面归一化 `0x180013f00` → 单条 `MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK | MOUSEEVENTF_MOVE`）；`round` 后越出虚拟桌面 → `false`。
- **`scrollAt`**（`0x18003ef1f..0x18003f20c`）：`x` / `y` / `delta` 任一非有限 → `false`；`delta` 须为整数且 `0 <= delta <= 100`；方向仅 `up` / `down` / `left` / `right`，其余直接 `false`（不移动光标）；先 `MoveAbs(x, y)`，`delta == 0` 即 `true`（只移动）；`up` / `down` 发 `MOUSEEVENTF_WHEEL`、`left` / `right` 发 `MOUSEEVENTF_HWHEEL`，`up` / `right` 为 `+120·n`、`down` / `left` 为 `−120·n`（单条 `INPUT`）。
- **`drag`**（`0x18003fb60`，主体 `0x18004001b..0x180040138`）：非有限坐标 / 未知按钮 → `false`；记住光标后对 `g_send_serial_mutex` try-lock（`0x18003ff79`，失败即同步 `false`），成功后在锁内：记住光标 → `MoveAbs(起点)` → `TrackMouseDown` → **12 个等分插值移动**（`0x18003fbf8` `mov r15d,1` 起算、`0x180040063` `cmp r15d,0xc ; jg` 收尾，即 `t = 1/12 … 12/12`，末点恰为终点）→ 若已按下则 `TrackMouseUp` → 两者皆成功时等 40 ms（`GetTickCount64` 轮询、单次 `Sleep <= 10ms`，`cancel_all` 即中断）→ 光标归位；返回 `ok && up_ok`。一次成功的 drag 共 **15** 条鼠标输入。
- **`mouseDown` / `mouseUp`**：直接委托 `TrackMouseDown` / `TrackMouseUp`（按钮名大小写不敏感，`LEFT` / `Middle` 皆合法，空串同 `left`）。

### 11.7 `typeTextGlobal` / `typeTextGlobalAsync`（`TypeTextOutcomeWorker`）

- **同步边界**（两者一致）：`MarkMutation()` → `!IsUiaReady()` 同步返回 **`false`（async 亦返回布尔而非 Promise）** → 实参 < 1 或非字符串抛 `TypeError("typeTextGlobal(text) expects a string")` / `TypeError("typeTextGlobalAsync(text) expects a string")`。
- **`TypeTextCore`**（`0x180013c50`，同步与 Worker 共用）：UTF-8 → UTF-16 码元逐个注入；`\r` / `\n` 发 `VK_RETURN`（`wScan = MapVirtualKeyW`），其余发 `KEYEVENTF_UNICODE`；紧随 `\r` 的 `\n` 跳过且不计 `sent`；非末字符发完 `Sleep(回车 24ms / 其他 4ms)`；`SendInput` 未全量送达即停，回报截断进度 `{sent, total}`（`total` 为去尾 NUL 的 UTF-16 码元数）。
- **结算**：`typeTextGlobal` 返回 `total != 0 && sent == total`（`0x180041b0f..0x180041b1d`，**空文本 → `false`**）；`typeTextGlobalAsync` 经 `TypeTextOutcomeWorker`（`0x1800423c0`）结算 `{ok, sent, total}`（`ok` 同上口径，`0x180041da0`；空文本 → `{ok:false, sent:0, total:0}`），出错结算 `{}`（`0x1800420c0`），**绝不 reject**。

### 11.8 `clickAtPoint` / `clickAtPointAsync` 与第 8 参操作关联证明

- **签名**：`clickAtPoint(x, y, button, clicks, modifiers?, pid?, window?, association?)`；async 形态相同，返回 `Promise<boolean>`。
- **同步边界**：`MarkMutation()` → `!IsUiaReady()` 同步返回 `false`（async 同）→ `ParseClickArgs`。
- **`ParseClickArgs`**（`0x1800403d0`）：
  - 实参形态（< 4 参，或前 4 参任一类型不符）→ 抛 `TypeError("clickAtPoint(x, y, button, clicks, modifiers?) expects two numbers, a button string, a click count, and an optional modifiers chord")`（同步/async 导出共用，故 async 形态不符时 JS 侧表现为抛错而非 Promise）；
  - 其余校验一律**不抛、仅 `false`**：坐标 / 击数非有限 → `false`；击数须为整数且 `1 <= clicks <= 3`；第 5 参非字符串一律忽略，字符串为空串时同样忽略（无修饰键），非空串须解析为非空键序列；第 6 参 `pid`（`Int32`）与第 7 参 `window`（`Int64`）仅在为 number 时取值；**给了窗口却没给 pid → `false`**；第 6 参窗口为菜单宿主（`PmIsMenuHostWindow`）时置 `menu_flag` 并以 `FindMenuForegroundHostWindow(window)` 为 `host_window_id`。
- **第 8 参操作关联证明**（`0x180040d6e..0x1800414b3`）：**仅当为对象或函数时才解析**——取值既非 `napi_object` 也非 `napi_function` 时 `jne 0x1800414c0`（`0x180040cd6..0x180040ceb`），而 `0x1800414c0` 正是 `argc < 8` 的汇合点（`mov bl,1` → `true`），即**按「未传证明」继续点击**（数字 / 字符串 / `null` / `undefined` 一律忽略，同步返回 `true`、async 结算 `Promise<true>`）；解析时 8 个键逐一 `typeof` 校验，任一不符 → `false`（`0x1800407b0`）。本族**无字符串错误码族，全部 fail-closed 路径以 `false` 结算，Promise 侧为 resolve `false`，绝不 reject**：

  | 键                        | 取值类型        | 关联门控中的比较对象                                        |
  | ------------------------- | --------------- | ----------------------------------------------------------- |
  | `host_window_id`          | number → Int64  | 以此句柄现查 `(pid, tid)`，并覆盖 `task.host_window_id`     |
  | `host_pid`                | number → Uint32 | `GetWindowThreadProcessId(host_window_id)` 的 pid           |
  | `host_tid`                | number → Uint32 | 同上的 tid                                                  |
  | `mutation_sequence`       | number → Int64  | `g_mutation_sequence == proof + 1`（+1 即本次调用自身入口） |
  | `external_input_sequence` | number → Int64  | `g_external_input_sequence` 未变                            |
  | `host_start`              | string          | `QueryProcessStartTime(host_pid)`（创建 FILETIME 十进制串） |
  | `menu_start`              | string          | `QueryProcessStartTime(pid)`（第 6 参 pid）                 |
  | `producer_id`             | string          | `GetProducerId()`                                           |

  第 8 参在场即置 `menu_flag = true` 并以 `proof.host_window_id` 覆盖宿主句柄。

- **`ValidateClickGate`**（`0x18001c3f0`，点击前与每一击前各验一次）：
  1. 第 6 参窗口为空 → 仅 `ForegroundGateNoWindow(pid)`（`0x18001c440..0x18001c516`：须有前台窗口、其进程非 0、完整性放行；给定 pid 时前台进程须与之一致）；
  2. 关联判定（`proof.host_window_id != 0` 时）：宿主窗当前 `(pid, tid)` 等于证明的 `(host_pid, host_tid)`；`host_start` / `menu_start` / `producer_id` 三串逐一相等；`g_hooks_installed` 为 `true`；`g_mutation_sequence == proof.mutation_sequence + 1`；`g_external_input_sequence == proof.external_input_sequence`——全部成立才 `associated = true`；
  3. **提供了证明却未通过关联 → 立即 `false`**（期间出现外部/竞争输入，fail-closed）；
  4. 前台一致性：前台根窗即目标；否则菜单链（`menu_flag && host_window_id != 0`）下前台根窗须等于关联宿主——已关联直接放行，未关联还须 `FindMenuForegroundHostWindow(target)` 仍指向该宿主（`0x18001c7bc`）。**宿主句柄按原值比较、不归约到根窗**：`0x18001c7dd..0x18001c7e6` 以 `GetAncestor(foreground, GA_ROOT)` 直接与 `task.host_window_id`（即 `proof.host_window_id` 原值，`0x1800414b8..0x1800414bc`）比较，输入钩子范围（`0x180012000..0x180048100`）内的 `GetAncestor` / `IsChild` 调用点无一作用于该句柄。因此目标即前台根窗时，`host_window_id` 给根窗、其子窗或同线程任一窗口都只影响 `(pid, tid)` 关联而放行；目标非前台根窗时，子窗句柄因不等于前台根窗被拒（探针侧「官方会把子句柄归约到根窗」的记录实为「随后的点击已把靶窗推到前台」所致，见 §11.11 批 7）。本仓不做归约——归约会在菜单链分支比官方更宽松；
  5. 目标窗口存活、属主 pid 与第 6 参一致、非最小化、未被 cloak（`0x18000d470`）、属主 pid 非 0、完整性放行（目标严格高于自身即拒，`0x18001c46f..0x18001c4d9`）、前台一致；
  6. `(round(x), round(y))` 的 `WindowFromPoint` 根窗即目标，且窗口矩形自进入发送前快照后未变（`EqualRect`）。
- **`ClickOnce`**（`0x18001bb00`）：锁表 → `cancel_all` 即拒 → 虚拟桌面归一化（`0x180013f00`，`round` 后须落在虚拟桌面内并映射到 0..65535）→ 以 `SetMessageExtraInfo(tag)` 包夹 `SetCursorPos` → 单批 `INPUT[3]{绝对移动 0xC001, DOWN, UP}`；UP 标志先登记进按住表、送达后摘除，批次未全量送达则单独补发一条 UP（仍失败则留表，由 `ReleaseAllHeld` 兜底）。
- **`PerformClick`**（`0x18001bf20`）：`GetCursorPos` 与击数夹取（`[1, 3]`）在锁前完成；对 `g_send_serial_mutex` **try-lock**（`0x18001bff0`，失败立即 `false`、不排队）；成功后修饰键按序按下、逆序抬起（RAII 守卫）；节拍 5 ms（有修饰键）/ 击间 80 ms / 收尾 120 ms（`GetTickCount64` 轮询、单次 `Sleep <= 10ms`，`cancel_all` 即中断）；**全部击中且修饰键全部抬起后**回放叠加层动作（§11.10 端口；`0x18001c30e`）；光标归位；返回「全部击中且修饰键全部抬起」。
- **`setFocused` 尾部回退点击**（官方 `0x18003ca20` / 调用点 `0x18003ce23`）：`ax_win_uia.cc` 的编辑控件物理点击回退改为委托 `PerformForegroundClick(x, y)` = `PerformClick(x, y, "left", 1, 空修饰, pid 0, window 0, menu_flag 0, host 0, 空证明)`，即仅经 `ForegroundGateNoWindow(0)`。原先 `SetTaggedCursorPos + SendTaggedInput` 直发形态既无门控，又会经 `ax_win_state` 的发送路径重复计入 `g_mutation_sequence`，破坏关联证明的 +1 口径。

### 11.9 `windowsOperationScene`（全量键，官方 `0x18002b7f0`）

- **实参**（`0x18002b83c..0x18002bd65`）：< 2 参或前两参非 number → `null`；`root` / `host` 取 `Int64`。目标窗口三选一：

  | 形态   | 条件                                         | 解析                                                                                                                                                                                                                         |
  | ------ | -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | 宿主形 | 不足 3 参                                    | `target = host`（第 2 参），不做任何解析                                                                                                                                                                                     |
  | 坐标形 | ≥ 5 参且第 4、5 参为 number（第 3 参被忽略） | 坐标须有限且落在 int32；`ResolveClickTarget(root, x, y)` 命中的子窗即 `target`，失败 → `null`                                                                                                                                |
  | 元素形 | ≥ 3 参且不满足坐标形                         | 第 3 参须为 lossless 且非 0 的 `BigInt`（裸 `IUIAutomationElement*`）且 UIA 就绪，否则 `null`；AddRef 后沿 `RawViewWalker` 上溯 ≤ 64 层取首个非空 `CurrentNativeWindowHandle`（`0x18002be5d..0x18002bf33`），取不到 → `null` |

- **主校验**（`0x18002bff4..0x18002c044`）：`IsWindow(root)`、`GetAncestor(root, GA_ROOT) == root`、`IsWindow(target)`、`target == root || IsChild(root, target)`，任一不符 → `null`。
- **键序**：`root` / `host` / `producer_id` / `monitor_ready` / `mutation_sequence` / `external_input_sequence` / `input_monitor_counters` / `input` / `root_input` / `input_roots` / `windows`。
  - `root`、`host` 与 `windows[]` 元素同构（`BuildEntry` `0x18002a960`）：`window_id`、`pid`、`tid`、`root_window_id`（`GA_ROOT`）、`owner_window_id`（`GW_OWNER`）、`bundle_id`（进程映像路径）、`window_generation`（`QueryWindowIdentityGeneration`）、`visible`（`IsWindowVisible && !IsIconic && !cloaked`）、`bounds`（`[x, y, w, h]`）、`process_start_time`（**仅 `OpenProcess + GetProcessTimes` 成功时输出**的十进制 FILETIME 串）、`decorative`（系统装饰类名 → `true`；`#32768` / `#32770` / 线程焦点落在本窗内 → `false`；否则 `WS_EX_LAYERED | WS_EX_TRANSPARENT`（`0x80020`）同时置位才为 `true`，`0x18002b62f`）；
  - `monitor_ready` = `g_hooks_installed`；`mutation_sequence` / `external_input_sequence` 为当前值；
  - `input_monitor_counters` = `{own, other_injected, unmarked, truncated_tag}`；
  - `input` / `root_input` = `{active, focus, capture, menu_owner}`：分别为 `target` 线程与 `root` 线程的 `GetGUIThreadInfo` 原始句柄（查询失败四键皆 0；`cbSize = sizeof(GUITHREADINFO)`）；
  - `input_roots`：以上两组中每个非零句柄 `to_string(hwnd) → double(GA_ROOT)`；
  - `windows`：`EnumWindows` 中「与 `target` 同 pid 且同 tid」或「即 `root`」的顶层窗口，按枚举顺序（`0x18002d460..0x18002d4de`）。

### 11.10 跨 TU 接入点与清理顺序

- **`ax_win_shared.h` 增量声明**（唯一声明；唯一实现在 `input_hook_win.cc`）：`void InitInputMonitorHooks();`、`void ShutdownInputMonitorHooks();`、`bool PerformForegroundClick(double x, double y);`。
- **`ax_win_module.cc`**：
  - `InitModule` 在 ③ Integrity 之后新增「④ 低级输入钩子线程」调用 `ax_win::InitInputMonitorHooks()`，原 ④ 缓存注释顺延为 ⑤；97 导出注册表未改动；
  - `TeardownGlobalResources` 按 §2.3 既定顺序在 [2] `ShutdownInputHolds` 之后、任何 COM Release 之前插入 [3] `ax_win::ShutdownInputMonitorHooks()`，其后步骤注释序号顺延，既有调用顺序未改动。此时 `g_shutting_down` 已置位，钩子线程若仍在入口阶段会直接退出。
- **`ax_win_uia.cc`**：仅 `ClickPointLeftPhysical` 一处委托 `PerformForegroundClick`。
- **原生输入 → Ghost 叠加层回放端口（`NativeInputReplay`）**：官方在原生输入成功后向光标叠加层回放本次动作（反汇编）：
  - `MoveAbs` 尾部（表锁内、`SendInput` 成功后）`0x18001b797 → 0x18005f0f0` 追踪移动；
  - `PerformClick` 尾部 `0x18001c30e`（仅 `ok && all_up && (flagA || 叠加层 env 开启)`）：会话非空走 `0x18005fd70(x, y, pid, modifier_vk, session)`，否则 `0x18005f8e0(x, y, pid, modifier_vk, 1)`；`modifier_vk` 为 10 或最后按下的修饰键；
  - PostMessage 点击只在三处结算回放：UP 投递失败 `0x180015d66`、投递成功 `0x180015f9c`、循环后目标变更 `0x18001611d`；循环内 DOWN 失败与循环内目标变更不回放。入口按会话非空 `0x18005fba0` / 有窗口或 pid `0x18005f390` / 否则 `0x18005f0f0` 选择；
  - 拖动在每个插值步 `WM_MOUSEMOVE` 投递成功后 `0x18001a816`，坐标为未取整的 `from + (to - from) * t`。

  回放的消费方（`flagA || ZCODE_CUA_CURSOR_OVERLAY` 门控、`requestSession` 读取、`EnqueueCommand` 入队）全部位于 Ghost 叠加层域（`0x18005ee70..0x1800624ea`）。为保留官方调用点且不让 `input_hook_win.cc` 反向依赖 Ghost TU，采用注册端口：
  - `ax_win_shared.h` 仅增量声明 `struct ax_win::NativeInputReplay { tracked_move; action; post_message; }` 与 `void SetNativeInputReplay(const NativeInputReplay*) noexcept`（唯一实现在 `input_hook_win.cc`，写入原子槽；参数须指向静态存储期对象，运行期只替换不注销）；
  - `input_hook_win.cc` 在上述官方调用点以 `ReplayTrackedMove` / `ReplayAction` / `ReplayPostMessage` 读取原子槽并转发，**未注册即空操作**（W16 注册前为空操作；W16 已注册，见 §12.9）；回调在本 TU 的表锁 / 发送串行锁内被调用，实现方不得回调本 TU 导出、不得阻塞；
  - 注册义务在 `ghost_cursor_win.cc`（W16 文件边界）：须在 Ghost 初始化处以静态函数指针表调用 `SetNativeInputReplay`，回调内按官方口径门控并入队（W16 已以模块加载期静态注册落地，见 §12.9）；
  - UIA 侧回放点（`0x18002feff` / `0x18003112d` / `0x1800311ca` / `0x1800316bb`）未接入：`ax_win_uia.cc` 仅允许最小化改动，待其文件边界放开时补齐（§11.12 D5 的剩余项）。

- **文件边界**：`ghost_cursor_win.cc`、`surface_menu_win.cc`、`clipboard_win.cc`、`screen_capture_win.cc`、`ax_win_state.*`、`binding.gyp`、探针与 `tools/*` 均未触碰。

### 11.11 实证口径（供 win97 探针校准）

下表为官方 4.0.0 addon 在 Win11 24H2 交互桌面（Session 1）以干净进程实测的返回形状：**arm64**（VM 内已装 ZCode 自带，966,040 B）6 批，**x64**（`x64-extract` 官方 addon，经 Prism x64 宿主）复跑批 1 / 5 / 6 / 7，两架构逐条返回种类与取值一致。原始记录见 `/tmp/zcode-official-400/win-live/w1516-json/hooks-s1/w15-holdcheck{,2,3,5,6,7}-arm64.json` 与 `w15-holdcheck{,5,6,7}-x64.json`（取证脚本在同目录上一级 `scripts/hooks/`；Session 0 记录见 `hooks-s0/`）。

| 用例                                                                                                                      | 官方结果                                                                                                                                                                                                                                                                                                                                  | 依据                                                         |
| ------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `holdKeyGlobal("shift", 0)` / `holdKeyGlobalAsync("shift", 0)`                                                            | `true` / `Promise<true>`（时长夹到 0 后到期复查即 `true`）                                                                                                                                                                                                                                                                                | 批 1；反汇编 `0x180004480`                                   |
| `holdKeyGlobalAsync("shift", 50, 42)` / `("shift", 50, "")` / `("shift", 50)`                                             | `Promise<true>`（非字符串第 3 参视为无会话；空会话永不取消）                                                                                                                                                                                                                                                                              | 批 1                                                         |
| `holdKeyGlobalAsync("shift", -1)` / `("shift", 30001)` / `("shift", NaN)`                                                 | **`Promise<false>`（不是同步 `false`）**：三处时长比较全部跳 `0x18004604b → 0x1800462d0`                                                                                                                                                                                                                                                  | 批 1                                                         |
| `holdKeyGlobalAsync("bogus", 10)` / `("shift", 10, <已取消会话>)`                                                         | `Promise<false>`                                                                                                                                                                                                                                                                                                                          | 批 2 / 5                                                     |
| `holdKeyGlobal("shift", -1)` / `("shift", 30001)` / `("shift", NaN)` / `("bogus", 10)` / `("", 10)`                       | 同步 `false`                                                                                                                                                                                                                                                                                                                              | 批 5                                                         |
| `holdKeyGlobalAsync` / `holdKeyGlobal` 形态不符                                                                           | `TypeError("holdKeyGlobalAsync(text, durationMs) expects a key chord and a duration")` / `…holdKeyGlobal…`                                                                                                                                                                                                                                | 批 2 / 5                                                     |
| 在途 hold 期间 `cancelInputHoldsForSession("s")`                                                                          | `hasActiveInputHolds()` 为 `true` → 取消返回 `true` → hold 在 1 ms 内结算 `false` → 再取消 `false` → 该会话不可再 hold                                                                                                                                                                                                                    | 批 5                                                         |
| `keyDownGlobal("shift")` 与活跃计数                                                                                       | `hasActiveInputHolds()` 仍 `false`；未按下时 `keyUpGlobal("shift")` 仍 `true`                                                                                                                                                                                                                                                             | 批 5                                                         |
| `typeTextGlobal("")` / `typeTextGlobalAsync("")`                                                                          | `false` / `{ok:false, sent:0, total:0}`                                                                                                                                                                                                                                                                                                   | 批 1；反汇编 `0x180041b0f` / `0x180041da0`                   |
| `typeTextGlobalAsync("a\r\nb")` / `("\r\n")` / `("\n")`                                                                   | `{ok:true, sent:4, total:4}` / `{ok:false, sent:1, total:2}` / `{ok:true, sent:1, total:1}`                                                                                                                                                                                                                                               | 批 5（紧随 `\r` 的 `\n` 跳过且不计）                         |
| `typeTextGlobalAsync(42)` / `typeTextGlobal()`                                                                            | `TypeError("typeTextGlobalAsync(text) expects a string")` / `…typeTextGlobal…`                                                                                                                                                                                                                                                            | 批 2                                                         |
| `clickAtPoint(…, <第 5 参>)`                                                                                              | `""` → `true`（继续点击）；`42` / `null` → 忽略，`true`；`"shift"` → `true`；`" "` / `"shift+bogus"` → `false`                                                                                                                                                                                                                            | 批 3；反汇编 `0x180040745` / `0x18004079f`                   |
| `clickAtPoint` 击数 / 按钮                                                                                                | `2` → `true`；`0` / `1.5` / `4` → `false`；按钮 `"bogus"` → `false`                                                                                                                                                                                                                                                                       | 批 3                                                         |
| `clickAtPoint(…, 0, 0, <证明>)`（无目标窗口）                                                                             | 类型合规即 `true`，证明不参与门控                                                                                                                                                                                                                                                                                                         | 批 1 / 3                                                     |
| `clickAtPoint[Async](…, pid, window, <新鲜证明>)`                                                                         | 同步 `true` / `Promise<true>`（证明按官方 `windows-helper.js` 的 `args[7]` 构造）                                                                                                                                                                                                                                                         | 批 1 / 3                                                     |
| `clickAtPoint[Async]` 陈旧证明 / `host_pid` 为字符串                                                                      | `false` / `Promise<false>`，不点击（fail-closed）                                                                                                                                                                                                                                                                                         | 批 1 / 2                                                     |
| `clickAtPoint[Async]` 实参校验失败（非形态）                                                                              | **同步 `false`**（`NaN` 坐标、击数 `0`、窗口无 pid；同步与 async 导出一致）                                                                                                                                                                                                                                                               | 批 2 / 6；反汇编 `0x180045694..0x1800456a6`                  |
| `clickAtPoint[Async](…, 0, 0, <第 8 参非对象非函数>)` / `(…, pid, window, <同>)`                                          | `42` / `"x"` / `null` / `true` 一律按「未传证明」处理（与 argc < 8 汇合于 `0x1800414c0`）：`true` / `Promise<true>` 并点击；`(…, 0, window, <同>)` 仍因窗口无 pid 同步 `false`                                                                                                                                                            | 批 6；反汇编 `0x180040cd6..0x180040ceb`                      |
| 在途 hold 期间（`holdKeyGlobalAsync("shift", 2500, …)` 未结算）调用                                                       | `keyUpGlobal` / `keyDownGlobal` / `pressKeyGlobal` / `holdKeyGlobal` / `clickAtPoint` / `drag` 即时同步 `false`，`holdKeyGlobalAsync` / `clickAtPointAsync` 即时 `Promise<false>`，均不发送输入（`own` 计数不增）；`moveTo` / `scrollAt` / `typeTextGlobal` 不受影响仍 `true`；hold 结算后恢复（`keyUpGlobal` / `clickAtPoint` → `true`） | 批 6；反汇编 try-lock 桩 `0x180076b78` 的六处调用点（§11.1） |
| `clickAtPoint` 第 8 参 `host_window_id` 取法（批 7：WinForms 同线程 A = 前台根窗含 Edit 子窗、B = 另一顶层窗）            | 目标即前台根窗：宿主给根窗 / 其子窗 / 同线程另一窗口均 `true`，无效句柄 `false`；目标非前台根窗（首次点击前）：宿主为前台根窗 `true`，宿主为根窗的子窗 `false`（原值比较）；真实点击会把靶窗推到前台，此后同批的子窗宿主用例因「前台根窗 == 目标」而 `true`                                                                               | 批 7（9 条）；反汇编 `0x18001c7dd` / `0x1800414b8`（§11.8）  |
| `clickAtPointAsync` 实参合法、门控在 Worker 内失败                                                                        | `Promise<false>`（例：取证明后前台被切换）                                                                                                                                                                                                                                                                                                | 批 2                                                         |
| `clickAtPointAsync("a", 1, "left", 1)`                                                                                    | `TypeError("clickAtPoint(x, y, button, clicks, modifiers?) expects two numbers, a button string, a click count, and an optional modifiers chord")`                                                                                                                                                                                        | 批 2                                                         |
| `moveTo` / `scrollAt` / `drag` / `mouseDown` / `mouseUp` / `pressKeyGlobal` / `keyDown` / `keyUp` 校验                    | 形态不符抛对应 `TypeError`；非有限值、越界 `delta`、未知方向 / 按钮 / 和弦一律 `false`                                                                                                                                                                                                                                                    | 批 5                                                         |
| `preventActivation` / `reenableActivation` / `isFocusStealPrevented` / `cancelInputHoldsForSession`（无参 / `42` / `""`） | `false` / `true` / `false` / `false`                                                                                                                                                                                                                                                                                                      | 批 2 / 5                                                     |
| `cancelPendingInputHolds()` 之后                                                                                          | `true`；此后 `holdKeyGlobalAsync("shift", 0)` → `Promise<false>`，`holdKeyGlobal` / `keyDownGlobal` / `pressKeyGlobal` / `moveTo` / `clickAtPoint` → `false`；**`typeTextGlobal("a")` 仍 `true`**；`monitor_ready` → `false`                                                                                                              | 批 2 / 5                                                     |
| `mutation_sequence`                                                                                                       | 每次变更型调用 +1（含全部返回 `false` 的调用：批 1 中 10 次 → 10、批 3 中 12 次 → 12）；`windowsOperationScene` / `hasActiveInputHolds` / `cancelInputHoldsForSession` / `cancelPendingInputHolds` +0                                                                                                                                     | 批 1 / 3 / 5                                                 |
| `input_monitor_counters.own`（鼠标输入计数对照）                                                                          | `moveTo` +1；`scrollAt` `delta 0` +1、`delta n` +2；`mouseDown` / `mouseUp` 各 +1；单击 +3、双击 +6；`drag` +15；键盘事件不计 `own`；自身注入期间 `external_input_sequence` / `unmarked` / `other_injected` 恒 0                                                                                                                          | 批 3 / 5                                                     |
| Session 0 / 启动失败态                                                                                                    | 14 个全局输入导出同步 `false`（async 导出亦不返回 Promise）；官方 `monitor_ready` 为 `true`（本仓已对齐为无条件起线程，rebuilt 侧待 CI 实测）                                                                                                                                                                                             | `hooks-s0/`                                                  |

> 探针若在 `cancel.pending` 之后采样 `zero-duration` / `non-string-session` / `empty-session`，采到的是粘滞后的 `false`，并非这些入参本身的语义；`typeTextGlobal("")` 期望应为 `RETURN_BOOL(false)`；`holdKeyGlobalAsync` 时长越界期望应为 `RESOLVE_BOOL(false)` 而非同步 `false`；同步 `clickAtPoint` 的第 8 参并非一律拒绝（非对象非函数等同未传）。

### 11.12 有意分歧、未闭合项与本机验证边界

| 编号         | 差异点                                                                                | 官方 4.0.0 现状                                                                                                                                            | 本仓受控实现与理由                                                                                                                                                                                                                                                                                                                                                                                                           | 替换/对齐条件                                                                                              |
| ------------ | ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| D1（已闭合） | 钩子线程启动条件                                                                      | 模块入口无条件起线程；Session 0 亦挂装成功，`monitor_ready = true`                                                                                         | 已对齐：与官方同为无条件启动，仅「正在关停则不起」。原分歧（仅 `g_startup_ok` 时启动）于第 2 轮复核撤销：`WH_*_LL` 钩子按会话 / 桌面隔离，Session 0 的钩子线程不进入交互会话的输入链路；各全局输入导出在 Session 0 仍由自身启动态门禁同步返回 `false`（与官方同）                                                                                                                                                            | —                                                                                                          |
| D2           | 启动 / 停止等待                                                                       | `WaitForSingleObject(…, INFINITE)`                                                                                                                         | 均有界 2 s；停止超时由停止方自行摘钩。挂装卡死或系统级卡死时不得把模块初始化与 env 清理钩子无限挂起：线程入口的挂钩在生命周期锁外进行、锁内临界区只做纯内存操作，故启动方的就绪等待必能按时返回；停止方等待线程退出期间不持生命周期锁（§11.3）                                                                                                                                                                               | 出现 2 s 内未就绪的稳定复现时评估放宽                                                                      |
| D3           | 回收时机                                                                              | 每个 env 的清理钩子都停钩子线程                                                                                                                            | 仅最后一个活跃 env 退出时回收（B2 既定口径，`worker_threads` 多 env 共存时不互相摘钩）                                                                                                                                                                                                                                                                                                                                       | 随 B2 复评                                                                                                 |
| D4           | 元素形 `target` 取不到原生子窗                                                        | 回落元素缓存的菜单关联反查                                                                                                                                 | 直接 `null`（本仓无对应缓存结构）                                                                                                                                                                                                                                                                                                                                                                                            | W14a 元素缓存若补齐菜单关联反查再接入                                                                      |
| D5           | 原生输入成功后的光标叠加层回放（`MoveAbs` / `PerformClick` / PostMessage 点击与拖动） | `0x18005f0f0` / `0x18005f8e0` / `0x18005fd70` / `0x18005f390` / `0x18005fba0` 族（回调内以 `flagA` 或 `ZCODE_CUA_CURSOR_OVERLAY` 为门控并入队，同 §11.10） | W15 侧调用点与注册端口 `NativeInputReplay` 已落地（§11.10）；W16 已在 `ghost_cursor_win.cc` 以静态函数指针表于模块加载期注册（§12.9），三类调用点运行时生效，但真实回放链路尚未在真机取证；UIA 侧 4 处回放点仍未接入                                                                                                                                                                                                         | UIA 侧回放点待 `ax_win_uia.cc` 边界放开时补齐；回放链路随 W16 真机探针（`probe-win-ghost-render.mjs`）取证 |
| D6（入口计入已闭合；死代码清理未做） | （**2026-12-13 更新**：`ax_win_uia.cc` 的 9 个变更型导出已在入口 +1、`clipboard_win.cc` 不再计入——台账 116 第五块，见 §17.6.3；源码里现在只有 28 个入口与 `SendTaggedInput` / `SetTaggedCursorPos` 两处（都没有调用方）写这个序号，这两处死代码删不删待裁定。本行原文保留）变更序号的其余写入方                                                                  | 仅 28 个蹦床 +1                                                                                                                                            | 本 TU 19 个导出已对齐；`ax_win_uia.cc` 的变更型导出仍是「动作成功后 +1」、`clipboard_win.cc` 仍在写入成功后 +1（均不在 W15 文件边界）；`ax_win_state.cc` 的 `SendTaggedInput` / `SetTaggedCursorPos`（送达后 +1）自 W14 起已无调用方，仅余定义。混合调用序列下 `mutation_sequence` 绝对值仍可能与官方偏离，但 `clickAtPoint` 的 `+1` 口径在「取场景 → 立即点击」路径上已成立（两调用之间若夹入上述导出会按设计 fail-closed） | 后续阶段把其余 TU 的入口改为蹦床口径，并清理无调用方的 `SendTaggedInput` / `SetTaggedCursorPos`            |
| D7           | 和弦键序列顺序                                                                        | 单一 `vector<WORD>`（token 序）                                                                                                                            | 修饰键在前、主键在后（`AxChord` 结构所限）；对常规写法 `ctrl+shift+a` 等价，仅 `a+ctrl` 这类主键在前的写法按下顺序不同                                                                                                                                                                                                                                                                                                       | `ParseChord` 改为保序输出时收敛                                                                            |
| D8           | `RegisterHeldChord` / `ReleaseHeldChord` 与 `g_held_chords*`（W11 契约）              | 无对应物                                                                                                                                                   | W15 起无调用方（hold 改走 `RunHoldKey` 追踪表）；因声明在 `ax_win_shared.h`、状态在 `ax_win_state.cc`，本次保留实现未删                                                                                                                                                                                                                                                                                                      | 后续清理 W11 遗留契约时一并删除                                                                            |
| D9           | `GetProducerId()` 时间源                                                              | 自身进程 `GetProcessTimes` 创建 FILETIME                                                                                                                   | 仍为首次调用的 `GetSystemTimeAsFileTime`（格式同为 `<pid>:<uint64>`；§10.5 已记），`ax_win_state.cc` 不在 W15 边界                                                                                                                                                                                                                                                                                                           | 后续在 `ax_win_state.cc` 收敛                                                                              |

- **本机验证（macOS，无 MSVC / Windows SDK）**：
  1. `clang++ -std=c++17 -fsyntax-only -Wall -Wextra -Wshadow` 及追加 `-Wconversion -Wsign-conversion`（W15 Win32 桩头）对 `input_hook_win.cc`、`ax_win_module.cc`、`ax_win_state.cc` 均 **0 警告 0 错误**（日志 `/tmp/wf-land/w15-clang-syntax.log`）。桩头的 `UIA_HWND` 已按真实 SDK 更正为 `void *`（`UIAutomationClient.h`：`typedef void *UIA_HWND;`；此前误写成 `HWND` 别名，致 `windowsOperationScene` 元素形分支沿树取窗的隐式转换只在 CI 的 MSVC 下报 C2440——提交 `df92a2c71` 首编 x64 / arm64 均止于该处；更正后 clang 在同一行复现该错误，改为显式 `static_cast<HWND>` 后 6 组仍 0 警告 0 错误）；
  2. 以真实 `input_hook_win.cc` + mock Win32（钩子线程 / 每线程消息队列 / `SendInput` 记录 / 完整性与前台桩）链接为可 `dlopen` 的 N-API 台架（`/tmp/wf-land/w15-harness/out/w15_harness.node`，钉版 Node 24.14.0），行为测试 core 组 29/29、sticky 组 31/31 通过，覆盖：tag 初始化、钩子线程启动 / `monitor_ready` / 双挂失败、启动态未就绪亦起线程（官方口径）/ 关停中不起、回调五计数、关停竞态与停止超时兜底、就绪超时后立即关停时停止方无锁等待并随线程醒来收敛、停止进行中启动陪等、hold 状态机（0 时长、夹取、取消、会话取消、活跃计数、`keyDownGlobal` 保持按下）、`typeText` 全量 / 截断 / `\r\n` 口径、`clickAtPoint` 实参 / 第 8 参字段 / 关联门控 fail-closed / 菜单链 / 第 8 参 `host_window_id` 原值比较（目标为前台根窗时子句柄放行；菜单链分支子句柄不匹配）、`windowsOperationScene` 全键序、`CancelPendingInputHolds` 粘滞与 WGC 取消保留、清理顺序、发送串行锁 try-lock（在途 hold 期间串行导出即时 `false`）、停止超时由停止方摘钩、线程自退（`GetMessageW` 出错）自清线程 id 且后续停机不投 `WM_QUIT`、回放端口调用点（注册后每类调用点按官方口径触发、未注册空操作）。
- **官方侧真机取证（Win11 24H2，Session 1 干净进程）**：以官方 `ax_native.node` 实测 arm64 6 批 174 条调用记录，并以 x64（Prism 宿主）复跑批 1 / 5 / 6 / 7，两架构逐条一致（§11.11），据此修正了 3 处仅凭反汇编误读的行为：`holdKeyGlobalAsync` 时长越界应为 `Promise<false>`（原实现为同步 `false`）、`clickAtPoint` 第 5 参空串应忽略（原实现为 `false`）、`drag` 插值移动应为 12 步（原实现 13 步）。第 6 批（arm64 + x64 逐条一致）另行确认两处此前仅有反汇编依据的口径：发送串行锁为 try-lock、第 8 参非对象非函数等同未传（§11.11）。第 7 批（arm64 + x64 逐条一致）确认第 8 参 `host_window_id` 为原值比较、不归约（§11.8），据此否决「归约到根窗」的修复建议——归约会在菜单链分支比官方更宽松。
- **未执行（如实记录）**：MSVC `/W4 /permissive-` x64 / arm64 实编、`check-win-pe-baseline.mjs --stage=w16` 双架构扫描、CI 与 rebuilt addon 的 Win11 真机探针均未在本机运行；官方 x64 addon 的批 2 / 批 3（粘滞取消、和弦口径）未复跑（仅 arm64）；rebuilt addon 在 Session 0 的 `monitor_ready = true`（D1 对齐后）未实测；回放端口的 Ghost 侧回调已随 W16 落地（§12.9），但 `input_hook_win.cc → ghost_cursor_win.cc` 的真实回放链路未在真机取证（台架仅以 mock 回调验证调用点），UIA 侧 4 处回放点仍未接入、未取证；`ax_win_uia.cc` 仅做 2 行委托改动，桩头不足以整 TU 语法检查。

---

## 12. W16：Ghost 像素级渲染覆盖窗、文字徽章、贝塞尔动画与遮挡淡出

> 行为依据：官方 4.0.0 x64 `ax_native.node` 反汇编（`ImageBase 0x180000000`，本文地址均为 `.text` 虚拟地址）；arm64 官方映像未逐指令反汇编，按与 x64 共享同一 C++ 源码处理（§12.11 第 6 条）。唯一实现在 `src/win/ghost_cursor_win.cc`（全 16 导出 + 覆盖窗 UI 线程，单 TU，全部可变状态在其匿名命名空间，§2.1 铁律 1）；16 导出与 `ShutdownGhostOverlay` 的声明（`ax_win_shared.h`）、97 导出注册表（`ax_win_module.cc`）与 `ghost_palette_generated.h` 的引入自 W10 起即已就绪，本批零改动。PE 门禁随 W15+W16 升至 `--stage=w16`（全部 C++ 能力的终局静态门禁）：W16 新增 9 个 Win32 静态导入——`USER32.dll` 4 项（`UpdateLayeredWindowIndirect`、`SetTimer`、`KillTimer`、`RegisterClassW`）、`GDI32.dll` 4 项（`CreateDIBSection`、`CreateFontW`、`GetGlyphOutlineW`、`GetTextMetricsW`）、`dwmapi.dll` 1 项（`DwmFlush`）；官方 x64 导入表实测 `dwmapi.dll` 仅 `DwmFlush` 1 项、`USER32.dll` 含 `RegisterClassW` 而无 `RegisterClassExW`。

### 12.1 覆盖窗与 UI 线程

- **窗口形态**（`OverlayThreadProc`，官方 `0x18005eb30`）：窗口类 `L"ZcodeGhostCursorOverlay"`、标题 `L"Zcode Ghost Cursor"`；以 `RegisterClassW` 注册（官方双架构均如此，**绝不使用 `RegisterClassExW`**——`--stage=w16` 下其静态导入与过渡期旧类名宽字面量 `L"ZCODE_CUA_CURSOR_OVERLAY"` 均为确定性 FAIL 项）；`CreateWindowExW` 的 `dwExStyle = 0x080800A0`（`WS_EX_NOACTIVATE | WS_EX_LAYERED | WS_EX_TOOLWINDOW | WS_EX_TRANSPARENT`，**不含 `WS_EX_TOPMOST`**）、`WS_POPUP`、位置与尺寸取虚拟屏（`SM_XVIRTUALSCREEN` 等 4 项）；`ShowWindow(SW_SHOWNOACTIVATE)`。
- **Z 序维持**（`RaiseOverlay`，官方 `0x18005d140`）：以 `SetWindowPos` 先 `HWND_TOPMOST` 再 `HWND_NOTOPMOST`（标志 `0x213 = SWP_NOSIZE | SWP_NOMOVE | SWP_NOACTIVATE | SWP_NOOWNERZORDER`）把覆盖窗提到非置顶 Z 序顶端而不抢焦；建窗后与每次 80 ms 遮挡轮询各调用一次。
- **线程 DPI**：UI 线程入口经 `GetModuleHandleW(L"user32.dll") + GetProcAddress("SetThreadDpiAwarenessContext")` 动态切到 `DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2`（PMv2），**不静态链接 `shcore.lib`**。
- **建窗失败**：`CreateWindowExW` 返回空即向 stderr 打印 `[cua-ghost] CreateWindowExW failed err=%lu virt=%ld,%ld %ldx%ld`，清 `g_threadLaunched` 后线程返回（此后 `ghostInit()` 返回 `false`，下一次启用门控通过的调用会重新拉起）。
- **启动等待**（`EnsureGhostInit`，官方 `0x18005ee70`）：`g_threadMutex` 内幂等（已拉起即返回；前任线程 `joinable` 则先 `join`）→ `std::thread` 构造异常隔离 → 有界等待至多 **100 × 10 ms**，以「窗口句柄已发布」或「线程已退出」任一成立提前结束；`ghostInit()` 返回 `hwnd != null`。
- **启用门控**（`OverlayEnabledFromEnv`，官方 `0x180059a10`）：`IsOverlayEnabled() = g_forceEnabled || 环境变量 ZCODE_CUA_CURSOR_OVERLAY ∈ {"1", "true", "on", "auto", "always"}`（变量名与取值均**精确大小写匹配**，不 trim）。
- **`WM_DISPLAYCHANGE`**：重载虚拟屏 → `g_displayGeneration +1` → 清空 DIB 并整幅提交 → 失效上一帧脏矩形 → `ReleaseSurface()` → `SetWindowPos(HWND_NOTOPMOST, 新虚拟屏矩形, SWP_NOACTIVATE | SWP_NOZORDER)`。

### 12.2 命令队列：12 类命令与 `WM_APP+1` 唤醒

- **入队**（`EnqueueCommand`，官方 `0x18005a110`）：`g_queueMutex` 内 `push_back` 进 `std::deque<GhostCommand>`，随后 `PostMessageW(hwnd, WM_APP+1)` 唤醒 `GetMessageW`；线程未拉起时直接丢弃。
- **消费**：`WM_APP+1` 处理分支为 **no-op**（官方 `0x18005e770`，仅用于唤醒）；命令统一在 `WM_TIMER → HandleTimer → ProcessCommands` 中一次性 `swap` 出整批后逐条处理（官方 `0x18005dde0`）。

| type | 名称                     | 生产方（导出 / 回放回调）                                                   | UI 线程语义（`ProcessCommands`）                                                                                                                           |
| ---- | ------------------------ | --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | `kMove0`                 | 原生移动回放 `tracked_move`（`0x18005f0f0`）                                | 无遮挡目标（`kind = 0`）、无涟漪的移动；不改写既有组的 `occlusionAlpha`                                                                                    |
| 1    | `kMove1`                 | PostMessage 点击 / 拖动回放 `post_message`（`0x18005f390` / `0x18005fba0`） | 无涟漪、带遮挡目标：`pid == 0 → kind = 1`（待锁存）；`hasTarget && hwnd → kind = 3(hwnd)`；否则 `kind = 2(pid)`                                            |
| 2    | `kMoveTracked2`          | `ghostShow` / `ghostMove` / `ghostClickRipple`                              | `kind = 0` 且**带涟漪**；不重锁 `occlusionAlpha`，故 `ghostHide` 对既有组保持粘滞隐藏、不触发 80 ms 轮询（官方 `0x18005e13c..0x18005e18c`）                |
| 3    | `kMoveTracked3`          | 原生点击动作回放 `action`（`0x18005f8e0` / `0x18005fd70`）                  | 带涟漪：`kind = (pid != 0 ? 2 : 1)`                                                                                                                        |
| 4    | `kTurnEnd`               | `ghostSessionTurnEnd`                                                       | 该组隐藏并清遮挡 / 涟漪态；`default` 组在任一 multi 组仍可见时不清                                                                                         |
| 5    | `kRemoveSession`         | `ghostRemoveSession`                                                        | 会话登记进已移除集并从组表摘除（`default` 与空串忽略）                                                                                                     |
| 6    | `kBeginAction`           | `ghostBeginAction`                                                          | 开启遮挡检测、`idleAlpha = 1`、续租 20 s；`kind == 1 → actionKind = 1` 且组可见时在当前位置起一次涟漪，`kind == 2 → actionKind = 0`，其余 `actionKind = 2` |
| 7    | `kEndAction`             | `ghostEndAction`                                                            | `actionKind = 0`                                                                                                                                           |
| 8    | `kUpdateBadge`           | `ghostBeginActionWithTitle`（经 `0x180060520`）                             | 徽章文本变更时重建徽章                                                                                                                                     |
| 9    | `kSetEnabled`            | （保留项；导出侧为同步写）                                                  | 写 `g_forceEnabled`                                                                                                                                        |
| 10   | `kSetMultiCursorEnabled` | `ghostSetMultiCursorEnabled`                                                | 写 `g_multiCursorEnabled`                                                                                                                                  |
| 11   | `kSetCapture`            | `ghostSetCapture`                                                           | UI 线程 `SetWindowDisplayAffinity(hwnd, flag ? WDA_EXCLUDEFROMCAPTURE : WDA_NONE)` 后连续 **2 次 `DwmFlush()`**（官方 `0x18005e6b4..0x18005e6c0`）         |

### 12.3 像素合成：Top-Down 预乘 BGRA DIB 与脏矩形提交

- **表面**（`EnsureSurface`，官方 `0x18005b210`）：按需创建覆盖整个虚拟屏的 32 位 **Top-Down**（`biHeight = -H`）`BI_RGB` `CreateDIBSection`；像素按**预乘 BGRA** 逐点 `source-over` 混合（`BlendPixel`，官方 `0x18005a530`）；尺寸不变即复用。
- **提交**（`PresentSurface`，官方 `0x18005b3b0`）：`IntersectRect` 把本帧脏矩形夹到全幅，`EqualRect` 判等于全幅时 `prcDirty = nullptr`（整幅提交），否则只提交裁剪后的脏区；`UpdateLayeredWindowIndirect` 以 `ULW_ALPHA + AC_SRC_OVER + SourceConstantAlpha 255 + AC_SRC_ALPHA` 提交。
- **释放**（`ReleaseSurface`）：先把原位图选回内存 DC 再 `DeleteObject` / `DeleteDC`（位图仍被选入 DC 时 `DeleteObject` 返回 0，W16 复核轮 2 修复）；**无可见组且无在途动画**时清屏一次后释放 DIB / DC（官方 `0x18005d45b..0x18005da86`），下一次有可见帧再按需重建；`WM_DISPLAYCHANGE` / `WM_DESTROY` / 线程退出路径同样释放。

### 12.4 矢量光标、点击涟漪与文字徽章

- **矢量光标**（`DrawGroupCursor`，官方 `0x18005b530`；轮廓 `BuildCursorArtPath` `0x1800673e0`）：8 节点三次贝塞尔轮廓，每节点 12 个采样点共 96 点，基准偏移 `(55, 30)`、缩放 `0.328125`，按运动切向朝向旋转（旋转角 `-(heading + 0.75π)`，基准朝向 `-3π/4`）；**8 层光晕**（官方 `0x1800aba60`，宽度 `44/36/29/23/18/14/10/7 × scale / 3`、不透明度 `0.020..0.095` 递增的同色描边）+ 组填充色（`FillColorForGroup`，默认 `#1F8CFF`）+ 白描边（线宽 `scale × 1.640625`，`StrokePolylineAA` 官方 `0x18005ab50`）。
- **点击涟漪**：圆环半径 `(pulse × 36 + 6) × scale`、线宽 `2 × scale`、不透明度 `alpha × (1 − pulse) × 0.8`；`pulse` 在 400 ms（`kRippleDurationSec = 0.4`）内由 0 推进到 1，结束后回到哨兵值 `-2.5`。
- **字形**（`GetOrRenderGlyph` 官方 `0x18005bd50`、`RenderGlyph` `0x18005bbb0`）：字体 `Microsoft YaHei UI`（`CreateFontW`），`GetGlyphOutlineW(GGO_GRAY8_BITMAP)` 取 **65 级灰度**位图（无位图时回落 `GGO_METRICS`），`GetTextMetricsW` 取度量；字形缓存键 `(wchar, int(scale × 2))`，`WM_DESTROY` 与线程退出时清空。
- **胶囊徽章**（`RebuildBadge` 官方 `0x18005c9e0`、`DrawGroupBadge` `0x18005bf00` / `0x18005c4a0`）：文本按墨迹宽 `168 × scale` 截断并以省略号 `U+2026` 收尾；宽度夹在 `[55, 188] × scale`（`max(55·s, min(188·s, 20·s + 墨迹宽))`）、高度 **`30 × scale`**；位于光标下方 `+45 × scale`，触底则上翻到 `-45 × scale`，并以 `2 × scale` 边距夹进屏幕；描边色为填充色经 RGB → HSL 把 **L × 0.55** → RGB（`SessionStrokeForFill`，官方 `0x180066cb0`）。

### 12.5 三级 `WM_TIMER`、贝塞尔动画与弹簧落定

- **定时器**（`HandleTimer`，官方 `0x18005e7cc`）：单定时器（id = 1），间隔取三级——任一组在动画中（`moving` / `settling` / `pulse >= 0`）为 **8 ms**，否则任一组需遮挡轮询（`occlEnabled && targetKind != 0`）为 **80 ms**，否则 **250 ms**；仅当期望间隔变化时 `KillTimer` + `SetTimer` 重挂。80 ms 节拍额外执行 `RaiseOverlay()` 与 `CheckAllOcclusions()`。帧步长 `dt` 夹在 `[0, 0.04] s`。
- **贝塞尔滑行**（`MotionMoveTo` / `MotionTick`，官方 `0x1800660b0` / `0x180066580`）：`MotionParams = {handle0 0.3, handle1 0.3, curveAmount 0.25, curveBias 0.125, settleK 0.72, vmax 900, baseEarly 300, baseLate 200, maxDuration 0.8}`；控制点沿法向偏置，钟形速度曲线 `base + (vmax − base) × 16f²(1 − f)²`（`base`：`f < 0.5` 取 300、否则 200）；弧长按 32 段折线估计，自然耗时按 256 点积分，`timeScale = max(1, 自然耗时 × 弧长 / 0.8)`——**任何一次滑行不超过 0.8 s**。首次落位以目标左上 `(x − 144, y − 144)` 夹进所在显示器作为种子起点（`SeedMotionPosition`，官方 `0x18005dc13..0x18005dcc7`）。
- **弹簧落定**：滑行结束时沿末端切向以 `速度 × 0.5 × settleK` 起振，每个 tick 做 **4 个子步**（`h = dt × 0.25`），加速度 `a = −288·Δ − 14.4·v`；`|Δ| < 0.3 && |v| < 2.0` 即落定并清零。
- **租约与淡出**：移动与 `BeginAction` 均续租 **20 s**（`kLeaseMs`）；**仅当 `occlEnabled` 且租约到期**时 `idleAlpha` 按 180 ms（`kIdleFadeSec = 0.18`）线性衰减，归零即关闭遮挡检测与待发涟漪；`shown = (idleAlpha × occlusionAlpha) > 1/256`（`kVisibleThreshold`）。

### 12.6 遮挡检测（`CheckGroupOcclusionLocked`，官方 `0x18005cf40`）

仅对 `occlEnabled && targetKind != 0 && placed` 的组执行；采样点取命令坐标（`≤ −1e17` 时回落到组当前坐标，官方 `0x1800afe48`），`WindowFromPoint` 后以 `GetAncestor(GA_ROOT)` 取顶层窗：

| 命中结果                           | 处理                                                                                                                                                                |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `WindowFromPoint` 返回空（空命中） | `selfMisses + 1`，**达到 3 次置 `occlusionAlpha = 0`**                                                                                                              |
| 顶层窗即覆盖窗自身（自命中）       | 仅 `selfMisses + 1`，不改 `occlusionAlpha`（官方 `0x18005cfc2`）                                                                                                    |
| 外部窗，`targetKind == 1`          | 锁存 `(pid, hwnd)` 并升为 `targetKind = 2`，`occlusionAlpha = 1`，`selfMisses = 0`                                                                                  |
| 外部窗，`targetKind == 2` / `3`    | `pid == ownerPid` / `root == ownerHwnd` 命中 → `occlusionAlpha = 1`；未命中 → `shown = false`、`pendingRipple = false`、`occlusionAlpha = 0`；随后 `selfMisses = 0` |

`BeginMoveLocked`（官方 `0x18005db90`）自身不改写 `occlusionAlpha`，只在上表判定时变更——故 `targetKind == 0` 的移动（`ghostShow` 族 / `kMove0`）对被 `ghostHide` 清零的既有组保持粘滞隐藏。

### 12.7 16 个 Ghost 导出契约（官方 x64 锚点）

全部导出**不抛 `TypeError`**：实参形态不符一律同步返回 `false`，其余一律返回 `true`（布尔语义表示「已受理」，不表示已渲染）。

| #   | 导出                         | 官方地址                      | 实参校验                                   | 行为                                                                                                                                                |
| --- | ---------------------------- | ----------------------------- | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `ghostInit`                  | `0x180060df0`                 | 无                                         | 启用门控通过则 `EnsureGhostInit()`；返回 `hwnd != null`                                                                                             |
| 2   | `ghostShow`                  | `0x180060ed0`                 | ≥ 2 个 number；可选第 3 参 string          | **先于启用门控**无条件把 `g_requestSession` 赋为第 3 参（缺省 / 非字符串即清空回 `default` 组，官方 `0x180060fcb..0x180061021`）；启用时入队 type 2 |
| 3   | `ghostHide`                  | `0x180061270`                 | 无                                         | 清空全部组的可见 / 遮挡 / 涟漪态（不看启用门控）                                                                                                    |
| 4   | `ghostMove`                  | thunk `0x180061250`           | 同 `ghostShow`                             | 与 `ghostShow` **共用同一函数体**                                                                                                                   |
| 5   | `ghostClickRipple`           | 同上 thunk                    | 同 `ghostShow`                             | 与 `ghostShow` **共用同一函数体**（三者均触发涟漪）                                                                                                 |
| 6   | `ghostBeginAction`           | `0x180063310`                 | ≥ 1 且第 1 参为 number；可选第 2 参 string | 启用时入队 type 6                                                                                                                                   |
| 7   | `ghostBeginActionWithTitle`  | `0x180062fa0`                 | 恰 `(number, string, string)`              | 走 `UpdateBadge`（`0x180060520`）入队 type 8：仅会话非空、非 `default`、标题非空、multi 已开且启用时                                                |
| 8   | `ghostEndAction`             | `0x1800635c0`                 | 第 1 参可选 string                         | 入队 type 7（不看启用门控）                                                                                                                         |
| 9   | `ghostSetEnabled`            | `0x180062430`                 | 第 1 参为 boolean                          | **同步写** `g_forceEnabled`，不起线程                                                                                                               |
| 10  | `ghostSetMultiCursorEnabled` | `0x1800625c0`                 | 第 1 参为 boolean                          | 入队 type 10                                                                                                                                        |
| 11  | `ghostSetCapture`            | `0x180062810`                 | 第 1 参为 boolean                          | 入队 type 11（UI 线程 `SetWindowDisplayAffinity` + 2× `DwmFlush`，§12.2）                                                                           |
| 12  | `ghostSetRequestSession`     | `0x180062a60`                 | 第 1 参为 `string` 或 `null`               | 同步写 / 清空 `g_requestSession`                                                                                                                    |
| 13  | `ghostSessionTurnEnd`        | `0x180062ce0`                 | 第 1 参为 string                           | 会话非空且 multi 已开时入队 type 4                                                                                                                  |
| 14  | `ghostRemoveSession`         | `0x180062e40`                 | 第 1 参为 string（非空、非 `default`）     | multi 已开时入队 type 5                                                                                                                             |
| 15  | `ghostState`                 | `0x1800613f0`                 | 无                                         | 返回 8 顶层键对象（§12.8）                                                                                                                          |
| 16  | `ghostPaletteSelftest`       | `0x180063760` + `0x180063b90` | 无                                         | 返回 `{palette, samples}`（§12.8）                                                                                                                  |

### 12.8 `ghostState()` 与 `ghostPaletteSelftest()` 的精确结构

- **`ghostState()`** 顶层恰 8 键：`ready: boolean`（`hwnd != null`）、`enabled: boolean`（`IsOverlayEnabled()`）、`shown: boolean`（任一组可见）、`ripples: number`（**恒为 0**）、`multiCursorEnabled: boolean`、`sessionCount: number`（组表大小）、`displayGeneration: number`（初值 1）、`groups: Record<string, GroupState>`。
- **`groups[key]`** 恰 9 键，`placed` 为真时另有 `x` / `y` 共 11 键：`multi: boolean`、`shown: boolean`、`idleAlpha: number`、`occlusionAlpha: number`、`feedbackAlpha: number`（`= occlusionAlpha × idleAlpha`）、`placed: boolean`、`animating: boolean`（`= moving || settling`）、`badgeText: string`、`fillHex: string`（`#RRGGBB`，大写）、`x?: number`、`y?: number`。官方无 `screenIdx` / `title` / `color` / `occlusionUncertainMisses`。
- **`ghostPaletteSelftest()`** 顶层恰 2 键：`palette` 为普通对象，键 `"0"`..`"10"` 共 11 项（官方经 `napi_set_element` 写入），每项 `{r, g, b}` 对应 `ghost_palette_generated.h` 的 11 色；`samples = { default: {r: 31, g: 140, b: 255}, "agent-3": {r: 205, g: 222, b: 130} }`（`agent-3` 经 `StableSessionIndex`，官方 `0x180066b60`，命中 `palette[2] = #CDDE82`）。

### 12.9 原生输入回放注册（闭合 §11.12 D5 的 Ghost 侧义务）

- `ghost_cursor_win.cc` 以静态存储期函数表 `kNativeInputReplayTable{tracked_move, action, post_message}` 调用 `ax_win::SetNativeInputReplay()`（§11.10 声明，唯一实现在 `input_hook_win.cc`）。`RegisterNativeInputReplayOnce()` 以 `std::atomic<bool>` 的 `exchange` 保证进程内仅注册一次，运行期不注销；由匿名命名空间内的静态对象 `GhostReplayAutoRegister` 在**模块加载期**触发（首次 `moveTo` / `clickAtPoint` 早于 `ghostInit()` 时即可回放），`EnsureGhostInit()` 入口再兜底调用一次。
- 回调在 `input_hook_win.cc` 的锁内被调用，只做门控、会话解析与入队，**不回调任何 `input_hook_win.cc` 导出、不阻塞**：

| 回调           | 官方入口                                      | 本仓映射                                                                                                        |
| -------------- | --------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `tracked_move` | `0x18005f0f0`                                 | type 0（`kMove0`，无目标、无涟漪）                                                                              |
| `action`       | `0x18005f8e0` / `0x18005fd70`                 | type 3（`kMoveTracked3`，带 `pid` 与涟漪）；`session_utf8` 非空即作为会话名，否则回落 `g_requestSession`        |
| `post_message` | `0x18005f390` / `0x18005fba0` / `0x18005f0f0` | `pid == 0 && window == 0 && 无会话` 时 type 0，否则 type 1（`kMove1`，带 `pid` / `hwnd` / `hasTarget`，无涟漪） |

- 三者均以 `IsOverlayEnabled()` 为门控。UIA 侧 4 处回放点（`0x18002feff` / `0x18003112d` / `0x1800311ca` / `0x1800316bb`）仍未接入（`ax_win_uia.cc` 不在 W15 / W16 文件边界），§11.12 D5 的剩余项仅此一处。

### 12.10 受控回收 `ShutdownGhostOverlay()`（§2.3 第 [4] 步）

- 由 `ax_win_module.cc` 的 `TeardownGlobalResources()` 在第 [3] 步 `ShutdownInputMonitorHooks()` 之后、`ShutdownProvidedPaste()` 之前调用；**幂等、未初始化安全、零 `std::thread::detach()`**（线程对象保持官方的全局 `std::thread` 形态，§17.4.3 第 4 条）。
- **关停序列**：持 `g_threadMutex` 置 `g_overlayQuitRequested` → 窗口句柄仍在则 `PostMessageW(hwnd, WM_CLOSE)` → `join`（线程可结合、且当前线程不是覆盖窗线程才 join；线程对象保持官方的全局 `std::thread` 形态，§17.4.3 第 4 条）→ 清已拉起标志。UI 线程侧：`WM_CLOSE → DestroyWindow → WM_DESTROY`（`KillTimer` + `ReleaseSurface` 释放 DIB / DC + 清字形缓存 + `PostQuitMessage(0)`）→ `GetMessageW` 返回 0 退出循环 → 再做一次释放与清理后线程返回。
- **竞态封口**：UI 线程在发布窗口句柄之后、进入消息循环之前复查 `g_overlayQuitRequested`——命中则直接 `DestroyWindow` 后退出。因此即便 `WM_CLOSE` 早于建窗投递（或投递失败），等待也能确定返回，不存在无法收敛的线程。

### 12.11 官方二进制与蓝图措辞差异（均以官方 4.0.0 x64 反汇编为准）

| 编号 | 蓝图措辞                                                                           | 官方 4.0.0 实际                                                               | 本仓落地                                                                        |
| ---- | ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| G1   | 覆盖窗带 `WS_EX_TOPMOST`                                                           | `dwExStyle = 0x080800A0` 不含 `WS_EX_TOPMOST`                                 | `RaiseOverlay` 以置顶 → 取消置顶维持 Z 序（§12.1）                              |
| G2   | 徽章高度 `20 × scale`                                                              | `30 × scale`                                                                  | `badgeH = 30 × scale`（§12.4）                                                  |
| G3   | `ghostShow` / `ghostMove` / `ghostClickRipple` 各自实现                            | 三者共用同一函数体（`0x180060ed0`，后两者为 thunk `0x180061250`），均触发涟漪 | 三个导出注册到同一 `GhostShow`，入队 type 2                                     |
| G4   | `ghostState().ripples` 为实时涟漪数，组含 `screenIdx` / `occlusionUncertainMisses` | `ripples` 恒 0；组内无上述键                                                  | 按 §12.8 精确输出                                                               |
| G5   | `WM_APP+1` 处理函数内消费命令                                                      | `WM_APP+1` 分支为 no-op，消费统一在 `WM_TIMER`                                | §12.2                                                                           |
| G6   | （无）                                                                             | arm64 官方映像未单独反汇编，按与 x64 共享同一 C++ 源码处理                    | 双架构以 CI 实编 + PE `--stage=w16` 双端门禁 + 真机双端探针实证，不凭假设判通过 |

以上均为**实现取官方口径**的措辞修正，不构成与官方的有意分歧；W16 范围内本仓与官方的受控差异仅 §12.12 所列的受控回收增强（B2 既定口径）一项，其余一律按官方实现。

### 12.12 受控差异、本机验证边界与未执行项

- **受控差异（唯一一项）**：覆盖窗线程回收由「投递 `WM_CLOSE`、线程 `detach` 不等待」改为 §12.10 的 **`join` 受控回收**——属规格 §1.2 B2 既定的防御性资源清理增强，对外无可观测行为分歧；替换条件同 B2。官方把覆盖窗线程放在全局 `std::thread` 里且从不 join，进程自退时其静态析构 `0x18009de40` 必调 `std::terminate`——实测官方只要启动过覆盖窗线程，显式、自然退出都是 `0xC0000409`；本仓显式退出同为 `0xC0000409`（与官方逐格相同），自然退出因这一步 join 而是 0。线程对象保持官方形态（§17.4.3 第 4 条：2026-12-13 的首稿曾改成 `CreateThread` 加句柄，同日撤回）。
- **提交阶段已执行（macOS，2026-12-04）**：`check-win-pe-baseline.mjs --stage=w16` 对官方 x64 / arm64 自参照均 **23/23 PASS**（exit 0）；负向校验——W14 终版 x64 产物（`5e50f10b…`）在 `--stage=w16` 下 **16 PASS / 7 FAIL**（exit 1），FAIL 恰为 `RegisterClassExW` 静态导入、旧类名宽字面量 `ZCODE_CUA_CURSOR_OVERLAY`、14/69 条契约 ASCII 串、3/7 条契约 UTF-16 串、13/36 个必需 API、2/22 个具名 Worker 与官方 Worker 差集 2 项，证明 `--stage=w16` 门禁非空转。另以 `clang++ -std=c++17 -fsyntax-only -Wall -Wextra -Wshadow`（及追加 `-Wconversion -Wsign-conversion`）在 macOS 上对 `ghost_cursor_win.cc` 复核（Win32 桩头由提交阶段另行补充）：**0 警告 0 错误**——只代表 clang 语法层面，不替代 MSVC 实编。
- **未执行（如实记录，由 CI 与真机验收闭合）**：MSVC `/W4 /permissive-` x64 / arm64 实编、rebuilt 产物的 `--stage=w16` 双架构扫描、`probe-win-ghost-render.mjs` 与 `probe-matrix-win97.mjs` 的 Win11 双架构真机运行、原生输入回放真实链路（`input_hook_win.cc → ghost_cursor_win.cc`）与 `WM_DISPLAYCHANGE` 的真机取证，均在规格落笔时未运行；验收计划见台账 105（上述项已于提交 `6df75fb1e` / CI run `47195016840` 收官闭合）。

---

## 13. W17：双架构资产治理、Desktop / CLI-SEA / Release 闭环与终验体系

W17 将 W15+W16 收官产出的双架构原生插件（CI run `47195016840`，双端 `--stage=w16 --official` 23/23 PASS、真机双端 win97 97/97 MATCH 0 DIFF）正式切换为全仓唯一物理包含资产源，并闭合 CI、Desktop、CLI SEA、Release 与自动化双层验收链路，同时严守 macOS 零退化（不动 `native/ax_native_mac.node`、`binding.gyp` 第 57 行之后及任何 darwin 行为）。

### 13.1 唯一物理包含资产契约与旧副本治理

1. **契约（`packages/zcode-cua-helper/runtime/cua-helper/package.json`，向后兼容 `schema: 1`）**：

   ```json
   {
     "droraCuaRuntime": {
       "schema": 1,
       "windows": {
         "entry": "dist/windows-helper.js",
         "nativeAddon": "build/Release/ax_native.node",
         "nativeAddonsByArch": {
           "x64": "build/Release/ax_native.node",
           "arm64": "build/Release/win32-arm64/ax_native.node"
         }
       }
     }
   }
   ```

   - `nativeAddon` 保持指向 x64 路径，兼容只读 `schema: 1` 旧字段的消费方；支持双架构的装配方与加载方按 `nativeAddonsByArch[arch]` 精确选件。
   - Desktop 打包（`packages/desktop`）、本地开发态（`packages/services`）、CLI SEA 打包（`apps/drora-cli/packages/cli`）与 Helper 加载器（`packages/zcode-cua-helper/src/broker/server/helperAddonLoader.ts`）统一以此目录为唯一物理包含源，不再维护分散二进制副本。

2. **W17 定版双架构产物（来源：CI run `47195016840`）**：
   - `win32-x64`：`runtime/cua-helper/build/Release/ax_native.node`（774,144 B，PE Machine `0x8664`，SHA-256 `2676e95a477fc43472bef474c4f85161c8ac46c1f9e1317f3a0a0581369d8756`）；
   - `win32-arm64`：`runtime/cua-helper/build/Release/win32-arm64/ax_native.node`（894,976 B，PE Machine `0xaa64`，SHA-256 `f307158c43fd3f0fd67d947c1f1ddafc144c98375a3098c76b77bfa20115c36c`）；
   - `runtime/cua-helper/runtime-manifest.json` 同步刷新 `sha256.entry` 与 `sha256.addon`，与磁盘文件逐字节一致。
3. **旧副本清理与官方对照参照归档**：
   - 删除冗余副本 `packages/zcode-cua-helper/native/ax_native_win.node`；
   - 将原 `packages/zcode-cua-helper/build/Release/ax_native.node` 迁至 `packages/zcode-cua-helper/native/reverse/baseline/official-4.0.0-win-x64.node`，仅作为 CI / 验收器官方 x64 参照基线使用（arm64 官方参照物不入库，真机对照时经 `--orig-arm64` / `-OrigAddonArm64` 显式传入）。
   - **对照参照哈希说明（实证）**：仓内迁入的 `official-4.0.0-win-x64.node`（839,576 B，SHA-256 `07898827…`）与本机提取的官方 4.0.0 安装包映像（839,576 B，SHA-256 `ad498f44…`）字节长度完全一致，全文件仅 21 段共 1,215 字节不同（位于 PE `TimeDateStamp` 偏移 272–275、调试目录与尾部数字签名区），导出表、导入表、契约串与 22 个具名 Worker 完全一致，两者作为 `--official` 参照在 `check-win-pe-baseline.mjs --strict` 下均 23/23 PASS。

### 13.2 CI 门禁终态升级（`.github/workflows/ci.yml`）

`addon-parity` 作业（`x64` + `arm64` 双架构矩阵）在 W17 升级为两项硬门禁：

1. **官方 x64 参照路径迁移**：`AX_NATIVE_ORIG` 由已退役的 `packages\zcode-cua-helper\build\Release\ax_native.node` 迁至 `${{ github.workspace }}\packages\zcode-cua-helper\native\reverse\baseline\official-4.0.0-win-x64.node`。
2. **PE 12-DLL 静态门禁升至 `--strict` 双轨**：矩阵新增 `runtime_addon` 字段（x64 → `build/Release/ax_native.node`，arm64 → `build/Release/win32-arm64/ax_native.node`），每架构串行执行两次 `check-win-pe-baseline.mjs --arch ${{ matrix.arch }} --strict`（校验 12 标准 DLL、22/22 具名 `SafeAsyncWorker`、36 项必需 Win32 API、36 条参数校验文案、69/7 契约串及 `SHELL32.dll === 2` / `dwmapi.dll` 仅 `DwmFlush` / 零 `shcore`·`windowsapp`·`dxgi`·`combase`）：
   - 轨 1：校验本轮源码现编产物 `packages/zcode-cua-helper/native/reverse/out/${{ matrix.arch }}/Release/ax_native_win.node`（拦截 C++ 源码回退）；
   - 轨 2：校验仓内入库定版 `${{ matrix.runtime_addon }}`（拦截入库产物误替换或与源码漂移）。
3. **非 CUA 作业零扰动**：不修改 `verify`、`smoke`、`cli-build`、`desktop-build`、`macos-helper` 等非目标作业，也不触碰父提交既有的 `visualize-plugin` `lucide-1.17.0.js` 红点。

### 13.3 Desktop、CLI SEA 与 Release 闭环（`.github/workflows/release.yml`）

| 流水线环节                         | W17 变更要点                                                                                                                                                                                                                                                                                                                                                                                                                                                | 依据与验证机制                                                                                                                                                                 |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------- | -------------------------------------------------------------------- |
| **Desktop 4 路矩阵**               | `strategy.matrix.include` 启用第 4 路 `win/arm64`（`os: windows-2022`、`pnpm_import_method: copy`，与 `win/x64` 同避 Windows ReFS `TS6231`）；新增 `Ensure MSVC ARM64 cross-compile toolset` 步骤（复用 `ci.yml`，条件 `matrix.builder-os == 'win' && matrix.builder-arch == 'arm64'`）                                                                                                                                                                     | 保证 `windows-2022` 上 `VC.Tools.ARM64` 与 `um\arm64\user32.lib` 就绪                                                                                                          |
| **Desktop 去重构建与目标透传**     | `Build desktop production bundles` 透传 `ZCODE_TARGET_OS: ${{ matrix.builder-os }}` 与 `ZCODE_TARGET_ARCH: ${{ matrix.builder-arch }}`；随后 `node scripts/bundle.mjs --os=... --arch=... --skip-prepare --skip-build`                                                                                                                                                                                                                                      | 消除 `desktop run build` 与 `bundle.mjs` 之间的重复 `prepare:runtime-assets` / `prepare:cua-helper` / `vite` 构建，且确保 `prepare:cua-helper` 按目标架构挑选 `ax_native.node` |
| **Desktop 通道清单命名链**         | 经核查 `node_modules/app-builder-lib/out/publish/updateInfoBuilder.js`（`getUpdateInfoFileName` / `getArchPrefixForUpdateFile`），Windows 恒输出 `latest.yml`、macOS 恒输出 `latest-mac.yml`（仅 Linux 带架构前缀）；Locate 步骤继续将非 arm64 作业的清单重命名为 `latest-x64.yml` / `latest-mac-x64.yml` 防 artifact 覆盖                                                                                                                                  | 合并步骤在 `release` 作业内按 `latest` 与 `latest-mac` 两条通道严格聚合                                                                                                        |
| **CLI SEA 4 路显式矩阵**           | 改为显式 `include`：`macos-latest`、`ubuntu-latest`、`windows-2022 + sea-target: win-x64`、新增 `windows-2022 + sea-target: win-arm64`；构建命令按 `matrix.sea-target` 传 `--target`；artifact 名改为 `cli-sea-${{ matrix.sea-target                                                                                                                                                                                                                        |                                                                                                                                                                                | matrix.os }}` | 避免双 Windows 作业 artifact 同名冲突，同时不再用 `head -1` 盲捞产物 |
| **CLI SEA 精确 Locate 与分流验真** | `Locate SEA binary` 复用 `apps/drora-cli/packages/cli/scripts/sea-targets.mjs` 的 `hostTarget` / `normalizeTarget` / `outputBinaryName` / `isHostTarget` 输出精确 `bin` 路径与 `host_exec`（`1`/`0`）；`host_exec == '1'` 跑 `--version` 冒烟；`host_exec != '1'`（`win-arm64` 交叉产物）跑静态验真：校验 PE `MZ`/`PE\0\0`、Machine `=== 0xaa64`（`win-x64` 为 `0x8664`）且镜像内恰含 1 个已翻转的 `NODE_SEA_FUSE_<hex>:1` 哨兵（对照 `postject` 注入规则） | `windows-2022` x64 runner 无法直接运行 ARM64 EXE，静态 PE+Fuse 验真提供零假绿的跨架构门禁                                                                                      |
| **通道清单合并严格化**             | `Merge per-arch update channel manifests` 强制 `latest.yml` + `latest-x64.yml` 与 `latest-mac.yml` + `latest-mac-x64.yml` 四份源清单全齐、版本号一致；合并 `files[]` 去重后，逐条核对合并清单同时包含 `arm64` 与 `x64` 安装器且每项 `sha512` 严格等于磁盘对应安装器的 `Base64(SHA-512)`，最后清理临时 `*-x64.yml`                                                                                                                                           | 防止单架构通道缺失、版本漂移或文件与清单摘要脱节                                                                                                                               |
| **7 项独立发布完整性断言**         | `Integrity check on downloaded assets` 独立断言：`have_installer_win_x64`、`have_installer_win_arm64`、`have_installer_mac_x64`、`have_installer_mac_arm64`、`have_sea_win_x64`、`have_sea_win_arm64`、`have_sea`（darwin/linux），并核查 `latest.yml` / `latest-mac.yml` 存在及 `SHA256SUMS.txt` 全量自检                                                                                                                                                  | 任何单架构安装器或 SEA 缺失即直接阻断发布                                                                                                                                      |

### 13.4 统一一键 9 域验收器（`packages/zcode-cua-helper/tools/verify-win-alignment.mjs`）

对标 macOS 侧 `verify-mac-alignment.mjs`，提供面向 Windows 双架构（`x64` / `arm64` / `both`）的单一入口：

1. **CLI 与退出码契约**：
   - 支持 `--arch=x64|arm64|both`、`--live`、`--static-only`（缺省）、`--dry-run`、`--orig-x64`、`--orig-arm64`、`--rebuilt-x64`、`--rebuilt-arm64`、`--electron-x64`、`--electron-arm64`、`--orig-helper-x64`、`--orig-helper-arm64`、`--rebuilt-helper`、`--out`、`--rounds`（缺省 20）、`--step-timeout-minutes`（缺省 30）、`--settle-seconds`（缺省 30）、`--no-desktop-reset`、`--no-fixtures`、`--require-full-coverage`、`--only <regex>`。
   - 缺省待测产物 = 仓内已换装定版（`runtime/cua-helper/build/Release/{,win32-arm64/}ax_native.node`）；缺省 `x64` 官方参照 = `native/reverse/baseline/official-4.0.0-win-x64.node`。
   - 退出码：`0` = 全部通过；`1` = 任一静态项或已执行真机域失败（或 `--require-full-coverage` 下覆盖不完整——什么算覆盖缺口见 §13.8 第 2 条与 §13.9 第 1–3 条）；`2` = 参数错误 / 预检失败 / 编排致命错误。
2. **静态段（跨平台可跑，macOS 本地门禁可用）**：
   - `pe-strict.x64` / `pe-strict.arm64`：`check-win-pe-baseline.mjs --strict --json`（有官方参照时自动加 `--official`），并校验 PE Machine 与架构一致；
   - `runtime-contract`：校验 `runtime/cua-helper/package.json` 的 `droraCuaRuntime` 精确匹配 §13.1 契约且磁盘双架构文件存在、PE Machine 正确；
   - `runtime-manifest-hashes`：校验 `runtime-manifest.json` 的 `sha256.entry` / `sha256.addon` 与磁盘摘要一致；
   - `ghost-palette-header`：`gen-ghost-palette-header.mjs --check`；
   - `win97-catalog`：`probe-matrix-win97.mjs --check-catalog`（97/97 导出目录一致）。
3. **真机段（`--live`，仅 Windows 交互桌面 Session 1）**：
   - **预检**：校验 `process.platform === "win32"`、当前非 Session 0、包根目录非 UNC 共享（见下）、目标与官方 addon 存在、目标与宿主 Electron PE Machine 与架构一致；剥离 `AX_NATIVE_*` / `ZCODE_CUA_*` / `PROBE_ELECTRON` 等隐式环境变量。
   - **每架构 22 步串行编排**（域 0 + 9 域，对应蓝图 §5.3）：
     - 域 0（静态门禁复核）：① `pe-strict-official` + `ax-native-interface`（`AX_NATIVE_EXPECTED_WIN=1`）；
     - 域 2（UIA 树与读写梯）：② `win97-diff`（`--mode=diff`，段前重置并按「资源管理器 → 最小化 PowerShell → 记事本最后拉起」拉起夹具并校验记事本采样点置顶，见 §13.7 第 1 条）+ ③ `parity-native` / `parity-native-full` / `parity-native-matrix`；
     - 域 1 / 6（④）：`probe-win-capture-composite.mjs`（W12）+ `probe-win-clipboard-multiformat.mjs`（W13）；
     - 域 3 / 4（⑤）：`probe-win-surface-host-matrix.mjs`（W14a）+ `probe-win-async-uia-postmessage.mjs`（W14bc）；
     - 域 5 / 7（⑥）：`probe-win-input-hook-association.mjs`（W15）+ `probe-win-ghost-render.mjs`（W16）；
     - 域 8（⑦）：`probe-win-startup-state.mjs`（official / ours / `--compare`）+ `probe-win-env-cleanup.mjs` ×4（process/worker × official/ours，缺省 20 轮）；
     - 域 9（⑧）：`win-broker-full-e2e.cjs`（23/23）+ `e2e-fork-win.cjs`（默认不传 `--addon` 验证 `nativeAddonsByArch[process.arch]` 自动选件；含常规与 `--ghost-flags` 两组）。`e2e-fork-win.cjs` 经 `await import("@drora/drora-cua/broker")` 依赖同仓兄弟包 `packages/zcode-cua`，故暂存闭包必须同时含该包及其 `node_modules\@drora\drora-cua` 解析入口（见 §13.7 第 5 条），`preflightLive` 对计划中的 `e2e-fork*` 步骤做入口可解析预检。
   - **防静默空跑与证据门槛（实证加固）**：Win11 24H2 实测证实，Electron `ELECTRON_RUN_AS_NODE=1` 对 UNC 共享路径上的 `.mjs` 主脚本（如 `\\Mac\drora\...`）会静默退出 0 且无任何输出/报告。因此：`preflightLive` 显式拒绝从 UNC 共享启动 `--live`（引导通过 `run-win-privileged-matrix.ps1 -StageFrom ... -StageOnly` 暂存到本地盘）；同时 `evidenceProblem()` 要求每个真机步骤除退出码 0 外必须产出各自的可解析证据（报告 JSON 或统计行），否则一律判 FAIL。
   - **段间清理与安全边界**：仅按运行前快照 `(pid, CreationDate)` 增量与资源管理器 `HWND` 增量清理本次运行新拉起的探针与夹具进程，不碰既有桌面应用；`try/finally` 保证异常中断也执行清理；输出 `<out>/summary.json` 与 `<out>/report.txt`（含人类可读 9 域对照表与覆盖率缺口标注）。

### 13.5 Layer 3 受控管理员提权矩阵（`packages/zcode-cua-helper/tools/run-win-privileged-matrix.ps1`）

覆盖 §6 Layer 3 的系统会话与跨完整性级别边界，**严格禁止调用 `LockWorkStation()` 或触发任何交互式 UAC 同意弹窗**（真实锁屏与 UAC 安全桌面仍归发版前人工专项）：

1. **三段串行计划任务投递**（由管理员或 SYSTEM 登记，全部 `ELECTRON_RUN_AS_NODE=1`，官方与我方 addon 均在各自独立进程内加载）：
   - **① S0（`SYSTEM` / `ServiceAccount` / Session 0）**：跑 `probe-win-startup-state.mjs` official / ours / `--compare`，断言 `compareOk === true`、`keysEqual >= 29`（缺省下限 `-Session0MinKeys 29`）、`realDiffs === 0`、`session === 0`，并逐字核对两侧 Session 0 自述（`startupError() === "process is in Session 0 (no interactive desktop)"`、`isInteractiveSession() === false`、`screenCaptureStatus() === "denied"`）。
   - **② HIGH（交互用户 / `LogonType Interactive` / `RunLevel Highest` / Session 1 High IL）**：跑 `probe-win-startup-state.mjs --pids <explorer pid>` `--compare`，断言 `compareOk === true`、`keysEqual >= 32`（`-HighMinKeys 32`）、`realDiffs === 0`、`session === 1`；随后为每个「架构 × 侧」各拉起一扇全新的 High IL WinForms 靶窗（`DroraCuaUiPiTarget`，`Shown` 时激活并聚焦文本框，避免 Win11 记事本单实例复用与跨侧焦点污染），确认 `isTargetElevated(targetPid) === false` 且 `postMessageClickAsync` / `postMessageKeyAsync` 两侧均放行返回 `{ok: true}`；最后另留一扇高权靶窗供 MED 段使用。
   - **③ MED（交互用户 / `LogonType Interactive` / `RunLevel Limited` / Session 1 Medium IL）**：对 HIGH 段保留的高权靶窗执行 official / rebuilt 双侧驱动，确认 `isTargetElevated(targetPid) === true` 且 `postMessageClickAsync` / `postMessageKeyAsync` 两侧均返回 `{ok: false, error: "refused"}`，且双侧结论完全一致。
2. **UNC 自动暂存与收尾零残留**：检测到脚本或探针目录位于 UNC 共享时自动暂存最小闭包到 `<OutDir>\stage\zcode-cua-helper\`，并连带暂存兄弟包 `packages/zcode-cua` 到 `<OutDir>\stage\zcode-cua\` 与目录联接 `<OutDir>\stage\zcode-cua-helper\node_modules\@drora\drora-cua`（域 9 `e2e-fork` 的 `@drora/drora-cua/broker` 入口，见 §13.7 第 5 条；另提供 `-StageFrom` + `-StageOnly` 专供 `verify-win-alignment.mjs` 复用）；`try/finally` 自动结束全部高权靶窗、残留输出目录关联进程并按前缀（缺省 `DroraCuaW17-*`）注销全部临时计划任务，结果落盘 `<OutDir>\summary.json`（退出码 `0` PASS / `1` FAIL / `2` 致命错误）。

### 13.6 W17 终验口径与当前验证边界

- **终验放行条件**：
  1. `verify-win-alignment.mjs --static-only` 全项 PASS（双架构 PE `--strict`、资产契约、清单哈希、Ghost 调色板头、win97 97 导出目录）；
  2. GitHub Actions CI 5 个 CUA 作业全绿（含 `addon-parity` x64 + arm64 双轨 `--strict`）；
  3. macOS 零退化：`pnpm --filter @drora/drora-cua-helper-runtime run verify:mac` PASS；
  4. Win11 双架构（x64 + arm64）真机：`verify-win-alignment.mjs --live --arch=both` 9 域全绿 + `run-win-privileged-matrix.ps1 -Arch both` S0/HIGH/UIPI 全绿且零任务/零靶窗残留；
  5. Release 干跑/发版：Desktop 4 路 + CLI SEA 4 路产出齐备、通道清单合并及 7 项完整性断言全通过。
- **本子任务已实际执行的验证（2026-12-04）**：
  - **YAML 与 Release 内联脚本**：`python3 -I` + PyYAML 6.0.1 解析 `.github/workflows/ci.yml` 与 `.github/workflows/release.yml` 通过；在临时目录实跑提取的 `Locate SEA binary`（`win-arm64` → `host_exec=0`）、`Verify cross-built SEA binary statically`（合法 arm64+`:1` PASS、`:0` 与 `0x8664` 均 FAIL）、`Merge per-arch update channel manifests`（四份清单合并 + sha512 校验 PASS，篡改 sha512 FAIL）与 7 项发布完整性断言脚本（全齐 PASS，逐一移除 7 类资产各自 FAIL）。
  - **统一验收器静态段、行为测试与 Session 1 `--live` 子集冒烟**：`node --check` 通过；`verify-win-alignment.mjs --static-only` 在集成工作区实测 6/6 PASS（x64 23/23 对照仓内官方参照，arm64 21/21；传入外部官方双端参照时双端 23/23；负向用 W14 x64 产物 16/23 FAIL 退出 1）；54 项本地行为断言全通；另在 Win11 24H2 ARM64 VM Session 1 本地暂存副本上实跑 `--live --arch=arm64 --only "^pe-strict-official$|^ax-native-interface$"`，静态段 5/5 + 域 0（`pe-strict-official` 23/23、`ax-native-interface` 97/97）全绿 PASS 且 `REMAINING_TASKS=0`。
  - **Layer 3 真机双架构全量实测（Parallels Win11 24H2 ARM64）**：`run-win-privileged-matrix.ps1 -Arch both`（`x64` 经 Prism 宿主 `ZCode.exe` + 仓内官方基线，`arm64` 经原生宿主 + 官方 arm64 参照）全绿退出 0：`S0` 双端 29/30（有效 29/29、REAL DIFF 0、session 0、自述三元组匹配），`HIGH` 双端 32/32（REAL DIFF 0、session 1），`UIPI` 双端 High→High `elevated=False click=ok key=ok`、Medium→High `elevated=True click=refused key=refused`，自动清理高权靶窗与全部 3 个 `DroraCuaW17-*` 计划任务（复核 `TASKS=0`），报告落盘 `/tmp/zcode-official-400/win-live/w17-json/privileged-both-r4/summary.json`。
- **尚未在本子任务内执行（交由总控汇聚与 CI/终验阶段执行）**：
  - 完整 9 域双架构 `verify-win-alignment.mjs --live --arch=both` 真机全量跑批；
  - GitHub Actions 远端 CI 与 `release.yml` 实际运行（含 `windows-2022` Desktop `win/arm64` 与 CLI SEA `win-arm64` 实编）；
  - `verify:mac`、Desktop/Services/CLI 单测与 `verify:pre-push`（待 W17a/W17b/W17c 三路汇总后统一验收）。

### 13.7 W17 第 1 轮终验缺陷根因修复（验收口径修订）

W17 第 1 轮终验（Parallels Win11 24H2 ARM64，几何 3024×1898@192 与 5120×2880@192）暴露出 3 类与被测 addon 无关的验收器 / 探针缺陷。本节记录根因、修复口径与复测证据。修复仅涉及验收工具链（`tools/verify-win-alignment.mjs`、`tools/run-win-privileged-matrix.ps1`、`native/reverse/probe-matrix-win97.mjs`、`native/reverse/probe-win-capture-composite.mjs`、`native/reverse/parity/win-parity-engine.mjs`），未触碰任何 C++ 源码、入库产物与 macOS 路径。

1. **夹具拉起次序与遮挡门控（win97 顺序型假 DIFF ①③ 的共同根因）**
   - **根因**：验收器第 1 版 `fixturesUp` 把资源管理器夹具窗留在最后拉起，使其位于记事本之上 / 之前；`elementAtPoint(记事本采样点)` 因此命中 explorer.exe 自有的「Close」按钮 / 「Name」编辑框，W14 真实元素用例实际作用在外来窗口上。先跑的一侧扰动了资源管理器界面，后跑的一侧拿到不同的元素与返回值：`setFocused notepad-edit-focus` 先跑者 `{ok:false, axError:"cannot_complete"}`、后跑者 `{ok:true}`（角色互换后镜像）；`performAction notepad-edit-alias-sweep` 的 `elementAtPoint` 角色先跑者 `Button` / 后跑者 `Edit`；`captureApp[foreground-pid] $.elements[210].actions.length` 6 vs 5。
   - **实证**（VM 诊断脚本按旧 / 新次序分别拉起同一组夹具后读取采样点元素）：旧次序 → `{"role":"Window","title":"Windows - File Explorer","ownerPid":2108,…}`，继而 `{"role":"Edit","title":"Name","ownerPid":2108,…}`；新次序 → `{"role":"Edit","title":"Text Editor","ownerPid":2620,"editable":true,"focused":true,…}`（记事本 pid 2620）。
   - **修复（验收器）**：`fixturesUp` 改为「资源管理器 → 最小化 PowerShell → 等待 → 记事本最后拉起」，并新增 `topcheck`：取记事本最大可见、非最小化、未 cloaked、非工具窗口，按 `(x + w×0.5, y + h×0.62)` 取采样点，要求 `WindowFromPoint → GetAncestor(GA_ROOT)` 等于记事本 HWND；不等则 `SetWindowPos(HWND_TOP)` 提升并复查（最多 3 次），仍未置顶时输出 `⚠ 记事本采样点 (…) 最上层是 …：W14 真实元素用例将按「夹具被遮挡」记 SKIPPED`。
   - **修复（win97 探针）**：记事本编辑区夹具门 `NOTEPAD_EDIT_FIXTURE` 按归属进程判遮挡——元素 `ownerPid !== notepadWindow.pid` 即夹具不成立（`why = occluded(ownerPid=…,role=…,notepadPid=…)`）：两侧同被遮挡记 `SKIPPED fixture_unavailable:<why>`，仅一侧记 `DIFF fixture_unavailable(<side>): <why>`。遮挡从此显式可见，不再伪装成行为差异。
2. **Ghost 落稳读取（win97 假 DIFF ②）**
   - **根因**：Ghost 覆盖窗的命令在 `WM_TIMER` tick 上消费（8 ms 动画 / 80 ms 遮挡检测 / 250 ms 空闲三级定时器），位移后弹簧动画需约 1.3 s 才落定；旧用例用「两次 `captureMonitorPngAsync`」充当固定等待，其墙钟时长随显示几何变化，落稳不变量（±2 px）因此对几何敏感。
   - **修复**：`WinParityEngine.sequence` 的步骤新增可选 `settle: { path, equals, minMs, intervalMs, maxMs }`——首发后按 `intervalMs` 轮询重读，直到 `path` 处取值 `=== equals` 且（期间出现过未落稳值或已满 `minMs`），`maxMs` 计入整段超时。`ghostMove` / `ghostHide` 用例的 `ghostState(settled)` 步改为轮询 `groups.default.animating === false`（`minMs 400 / intervalMs 50 / maxMs 6000`），落稳不变量改为「`placed === true && animating === false`」，不再依赖抓图耗时与像素坐标容差。
3. **`captureApp` 稳态采样（win97 假 DIFF ③）**
   - 资源管理器是活的第三方夹具，其 UIA 树随激活 / 首次检视瞬变。`captureApp` 的 `explorer-pid` / `foreground-pid` 用例标记 `settled: true`：每侧经 `host.sequence` 连续采样（与常规路径同样解析 `{$dyn}` 实参），直到相邻两次按用例 `compare` 口径一致（上限 `settledMaxAttempts`，缺省 4），取稳定后的末次样本对齐。官方自身始终不稳 → `SKIPPED fixture_volatile(official)`（基线不可判，不算我方失败）；官方稳定而我方不稳 → `DIFF self_inconsistent(rebuilt)`。报告行附 `settled: { official: { attempts, stable }, rebuilt: { attempts, stable } }`。
   - **实现备注**：`settled` 分支必须排在 `usesRefs` 分支之前——带 `{$dyn}` 实参的单步用例同样命中 `usesRefs`，后置会使稳态采样永远走不到（本轮复测中经报告行缺 `settled` 字段发现并修正）。`verifyCatalogIntegrity` 相应新增两条目录自检：`settled-requires-single-call`（`settled` 仅用于无前序引用、无夹具门控、非 `fresh` 的单步用例）与 `settle-shape`（`settle` 须给出非空 `path` 与 `equals`）。
4. **W12 探针判据修订（`probe-win-capture-composite.mjs`）**
   - `S2-composite-popup`：B（复合截图）结构比较时把弹窗 `window_id` 归一为 `<popup>`（弹窗两次重开的 HWND 必然不同，旧硬门禁是确定性假阴性）；「弹窗区相对无弹窗基线差异占比」旧阈值 `≥ 0.2` 连官方自身都不满足（arm64 实测官方 / 我方同为 0.065），改为两侧各自须 `≥ 0.03` 且高于弹窗区外漂移 `+0.03`，并新增两侧之差 `≤ max(0.05, 官方 × 0.6)`；旧阈值以 `INFO [历史阈值留痕]` 保留。
   - `S1-concurrent-capture`：WGC 抓图受模块级互斥闸门串行化，6 路并发下哪一路抢到锁随时序变化，成功 / busy 计数不是对齐量。改为比较结果聚合形状（总路数、调用类型多重集、同侧同类成功路宽高一致、每路仅「成功或 busy」），两侧均须「至少 1 路成功」，并要求「最快一路成功抓图墙钟 ≤ max(50, 官方 × 1.5 + 25) ms」；计数仅以 INFO 记录。
   - **后续修订（§13.10）**：本条两处判据未经独立复核，复核判「存疑」后已收紧——S2 改为以跨侧弹窗区 / 贴片像素门禁把关、相对带改为 `max(0.02, 官方 × 0.3)`，官方复合截图未成功不再静默跳过；S1 的逐路计时当时在 `await` 之前求值（不是落定耗时），已修正并新增 busy 不变量。第二次复核后再修正：S1 新增相邻成功路落定间隔（判并发抓图）与 busy 路落定耗时的上下界，busy 路数改为以官方出现争用超时为前提；弹窗矩形门禁的通道容差降到 2 并计入 alpha。
5. **域 9 暂存闭包（`run-win-privileged-matrix.ps1`）**
   - **根因**：`Stage-PackageClosure` 第 1 版只暂存 `packages/zcode-cua-helper`；`tools/e2e-fork-win.cjs` 经 `await import("@drora/drora-cua/broker")` 依赖同仓兄弟包 `packages/zcode-cua`，暂存副本内没有解析目标，域 9 `broker-e2e` 23/23 PASS 而两步 `e2e-fork` 均 `Cannot find package '@drora/drora-cua'`。
   - **修复**：暂存闭包同时暂存 `packages/zcode-cua`（顶层 `*.js` + `package.json`，以及 `broker/`、`mcp/`、`frame-contract/` 下的 `.js`）到 `<OutDir>\stage\zcode-cua\`，并在暂存包根建立目录联接 `node_modules\@drora\drora-cua` 指向它（重复暂存先删旧联接）；`-StageOnly` 输出 `STAGED <n> files` 与 `BROKER_ENTRY_OK`。验收器 `preflightLive` 新增域 9 预检：计划中的 `e2e-fork*` 步骤若无法自暂存包根解析出 `@drora/drora-cua/broker` 入口（`exports["./broker"].import`）即致命退出 `2`。
6. **本轮复测结果（2026-12-04，Parallels Win11 24H2 ARM64，交互桌面 Session 1；被测 = 入库定版镜像，官方 = 官方 4.0.0 提取件；x64 经 Prism 宿主、arm64 经原生宿主；日志与 JSON 落盘 `/tmp/zcode-official-400/win-live/w17-json/fix1/`）**：
   - **域 9（暂存副本）**：`run-win-privileged-matrix.ps1 -StageFrom … -StageOnly` → `STAGED 209 files`、`BROKER_ENTRY_OK`；暂存副本上的验收器 `--live --arch=arm64 --only "broker-e2e|e2e-fork"` → `broker-e2e` 23/23 MATCH、`e2e-fork-default` 通过（9 步）、`e2e-fork-ghost-flags` 通过（9 步）、`覆盖率: 完整（无 SKIPPED）`、`总结论: PASS`、`DOMAIN9_EXIT=0`。
   - **W12 探针**：arm64 三组（official vs 我方 / official vs official / 我方 vs 我方）、x64（official vs 我方）与 arm64 终版文件复测（official vs 我方）均 `11 PASS, 0 FAIL, 0 SKIPPED, 0 SETUP_FAILED; checks 268/268 PASS (0 FAIL, 0 官方基线违反); aligned=true`。
   - **win97 全量**：arm64 与 x64 各自 `verify-win-alignment.mjs --live --only "win97-diff" --require-full-coverage` @5120×2880@192 → `97/97 MATCH, 0 DIFF, 0 SKIPPED`、`覆盖率: 完整（无 SKIPPED）`、`总结论: PASS`、退出码 0（首轮与终版文件复测两轮一致）；`setFocused notepad-edit-focus`、`performAction notepad-edit-alias-sweep` 及全部 `ghostMove` / `ghostHide` 用例均 MATCH，`captureApp explorer-pid / foreground-pid` 报告行带 `settled = { official: { attempts: 2, stable: true }, rebuilt: { attempts: 2, stable: true } }`。
   - **既有口径留痕（第 1 轮未改，第 2 轮已在 §13.8 补齐）**：win97 的「97/97」是导出面级结论；用例级为 513/515，`enumerateSurfacesForFrame:taskbar-root` 与 `notepad-root-foreign-pid` 两例自 W16 起即因 `both_skipped (dyn_unavailable: …(unknown $dyn: explorerPid / selfPid))` 未执行（W15+W16 收官 JSON 与本轮 JSON 的 `casesSkipped: 2 / stepsSkipped: 2` 一致）。它与本轮三类缺陷无关，未在本轮修改，是否补齐这两个 `{$dyn}` 名另行决策。
   - **Ghost 几何敏感项**：3024×1898@192 下 `--filter "ghostMove|ghostHide"`，arm64 与 x64 各跑 official vs 我方、official vs official，四组均 `2/2 MATCH`（11/11 用例，0 DIFF，0 SKIPPED）。
   - **非空匹配证据**：新次序夹具下记事本采样点置顶（`onTop=True`），`arm64 / x64 × official / 我方` 四路各自在全新进程里首跑：`elementAtPoint` → `{"role":"Edit","title":"Text Editor","ownerPid":<记事本 pid>,…}`，`setFocused` → `{"ok":true,"axError":null}`，`performAction(invoke)` → `{"ok":true,"axError":null}`，`performAction(bogus_action_97)` → `{"ok":false,"axError":"action_unsupported"}`，四路逐值一致。
7. **本轮未执行（交由总控汇聚与终验阶段执行）**：完整 9 域双架构 `verify-win-alignment.mjs --live --arch=both` 全量跑批（本轮仅按缺陷项分段复测 `win97-diff` 与域 9）；Layer 3 提权矩阵本轮未重跑（第 1 轮终验 `-Arch both` 已 PASS）；GitHub Actions 远端 CI 与 `release.yml` 实跑；`verify:mac` 与 `verify:pre-push`。

### 13.8 覆盖率口径与恒定跳过用例补齐（W17 第 2 轮真机终验缺陷修复）

第 2 轮真机终验（证据 `/tmp/zcode-official-400/win-live/w17-json/r1fix/`，verify-run1 / verify-run2）在 9 域全绿之外回报了 4 项验收工具链缺陷。本节记录现状数字、定因、修复口径与回归验证。修复只涉及 `native/reverse/probe-matrix-win97.mjs`、`tools/verify-win-alignment.mjs`、`native/reverse/probe-win-surface-host-matrix.mjs`、`test/` 下的回归测试与 `package.json` 的 `test` 脚本；不触碰任何 C++、入库产物、macOS 路径与 `parity/win-parity-engine.mjs`。

**现状数字**（只读解析 r1fix 落盘的 `win97-diff.json` 与 `summary.json`；两次运行都带 `--require-full-coverage`）：

| 运行 | 架构  | 导出级      | 用例级（已执行 / 总数） | 跳过用例 | 步级（已执行 / 总数） | 跳过步 | `coverage.complete` | 总结论                      |
| ---- | ----- | ----------- | ----------------------- | -------- | --------------------- | ------ | ------------------- | --------------------------- |
| run1 | x64   | 97/97 MATCH | 513 / 515               | 2        | 942 / 944             | 2      | true（gaps 空）     | FAIL（W14a，`LIVE_EXIT=1`） |
| run1 | arm64 | 97/97 MATCH | 503 / 515               | 12       | 887 / 944             | 57     | true（gaps 空）     | 同上                        |
| run2 | x64   | 97/97 MATCH | 513 / 515               | 2        | 942 / 944             | 2      | true（gaps 空）     | PASS                        |
| run2 | arm64 | 97/97 MATCH | 513 / 515               | 2        | 942 / 944             | 2      | true（gaps 空）     | PASS                        |

run1 arm64 的 12 条跳过 = 2 条恒定跳过（第 1 条）+ 10 条 W14 真实记事本元素用例（第 3 条）。导出级「97/97 MATCH」掩盖了用例级缺口，而验收器当时只判导出级。

1. **恒定跳过用例补齐（两条用例自 W16 起从未执行）**
   - **根因**：`enumerateSurfacesForFrame` 的 `taskbar-root` 与 `notepad-root-foreign-pid` 两例把实参写成字面量 `{ $dyn: "explorerPid" }` / `{ $dyn: "selfPid" }`——这是探针内 `DYN` 别名表的键名，不是引擎 `resolveDyn` 认识的名称；引擎对未知名称抛 `unknown $dyn`，探针按「动态实参不可得」让两侧同跳过。四份 `win97-diff.json`（run1 / run2 × x64 / arm64）的 `summary` 因此恒为 `casesExecuted 513/515`、`casesSkipped 2`、`stepsSkipped 2`。
   - **修复**：两例改用与同文件其它用例一致的别名写法 `DYN.explorerPid`（引擎名 `pid_of` + `image: "explorer.exe"`）与 `DYN.selfPid`（引擎名 `self_pid`）；`compare` 与 `singleExpect` 原样保留，目录仍是 97 个导出、515 条用例。
   - **目录自检新规则**：用例定义里（`args` / `steps[].args` 及其任意嵌套）出现的每个 `$dyn` 名称必须是引擎认识的名称，否则 `--check-catalog` 以 `unknown-dyn:<名称>` 拒绝。引擎认识的名称不另抄一份常量表，而是从 `parity/win-parity-engine.mjs` 的 `switch (arg.$dyn)` 分支实时读出（引擎新增名称时探针自动跟随）；读不出任何名称（引擎文件改名 / 结构变化）时以 `dyn-names-unresolved` 拒绝，不允许「扫不到就全放行」。`--check-catalog` 的输出行追加 `` `$dyn` names <用到数>/<引擎契约数> ``。
2. **覆盖率口径（win97 用例级 / 步级 SKIPPED 必须计入覆盖缺口）**
   - **根因**：验收器已把 `summary.casesSkipped` 读进 `metrics`，但 `coverageGaps` 对 win97 只判导出级 `m.skipped > 0`。verify-run1 的 arm64 实际 `casesExecuted 503/515`、`casesSkipped 12`、`stepsSkipped 57`，报告却写「覆盖率完整」，`--require-full-coverage` 也没有拦住。
   - **口径**：win97 的 `casesSkipped` 或 `stepsSkipped` 任一大于 0 即计入 `coverageGaps`，缺口文案写明「用例级 SKIPPED a/总数（已执行 b：真实元素夹具不成立 c / 桌面事实不可得 d / 动态实参不可得 e / 其它 f）；步级 SKIPPED g/总数（已执行 h）」。验收表 win97 行写明「用例 已执行/总数（跳过 n）（步跳过 m）」，有 SKIPPED 的步骤标 `◐`（不与全部执行的 `✓` 混同）。带 `--require-full-coverage` 时据此判失败（退出码 1）；不带时只在报告里标「覆盖率: 不完整（N 项缺口）」、逐条列出缺口，并在结论行带出「覆盖率 不完整（未要求完整：仅标注）」，不改变退出码。导出级 `skipped > 0` 的既有规则保留。
   - **与夹具前置的衔接**：`win97-diff` 步骤在夹具就位后若采样点仍被遮挡（第 3 条），验收器另记一条 `fixture_occluded` 缺口，文案含遮挡者栈；被跳过的用例由探针记 `SKIPPED`（不记 `MATCH`）并经本条计入缺口。只有读记事本采样点的步骤（`win97`）计这条缺口：启动态（域 8）步骤同样拉起这组夹具，但它不读采样点，遮挡只留档不计缺口——判定集中在 `stepCoverageGaps`（`executeStep` 与回归测试共用）。
3. **记事本夹具被资源管理器窗口遮挡（偶发）**
   - **定因**：遮挡采样点的 `CabinetWClass` 窗口就是验收器自己拉起的资源管理器夹具窗口，且是当时的前台窗口——verify-run1 arm64 的 `win97-diff.json` 记录探针启动时 `desktopFacts.fgPid = 11760`（官方 / 我方两侧宿主一致）、`explorerWindows = [{ pid: 11760 }]`（除 shell 6232 外唯一的资源管理器窗口），与 `topcheck` 报出的遮挡者 pid 相同；记事本 pid 3968 在其后。同一步骤收尾为「关闭夹具资源管理器窗口 1/1」，不是残留窗（`win97-diff` 之前的桌面复位已关闭基线之外的全部资源管理器窗口）。遮挡如何形成未被直接观测到：可能是资源管理器完成首帧导航后的自我激活晚于记事本出现，也可能是记事本由非前台进程拉起而未被激活——两者都落在「资源管理器在前台且压住记事本」这一形态上。
   - **日志归属更正**：运行 2 的同类告警（13:08:41Z，pid 1632）出现在 **x64 的域 8 启动态夹具就位处**（`startup-state-x64-s1-official`），不是 arm64 的 win97；启动态采集不使用采样点，所以没有用例受影响。
   - **修复（把「采样点被遮挡」从静默跳过改成运行前的确定性前置 + 显式诊断）**：
     1. 桌面复位（既有）：步骤开始前关闭基线之外的全部资源管理器窗口、结束新出现的记事本 / 设置进程；
     2. 前台稳定门：资源管理器窗口就位后，等前台窗口连续稳定 ≥ 1.2 s（上限 10 s）再拉起记事本，让资源管理器出现后的自我激活先发生完；
     3. 置顶改为 `HWND_TOPMOST → HWND_NOTOPMOST` 往返（先入顶置带再降回非顶置带最上层；不激活、不挪窗口、不改变最终顶置属性），之后隔 0.8 s 复核一次采样点属主仍是记事本（捕获刚发生的再遮挡），最多 4 轮。实测依据：在「资源管理器在前台且压住记事本」的形态下，旧法对记事本连做 3 次 `HWND_TOP`（不激活）三次调用均返回成功但 Z 序不变，这正是终验「提升 Z 序 3 次后仍未置顶」的来源；往返置顶 1 次即生效；
     4. 仍被遮挡时：报告显式写出遮挡者栈（Z 序在采样点之上、矩形覆盖采样点的可见顶层窗：类名 / pid / 映像名 / 是否夹具资源管理器窗口 / 是否 TOPMOST / 标题）、提升次数与前台窗口，并计入 `fixture_occluded` 覆盖缺口。运行前已存在的窗口一律不关闭（既有边界）。
   - **记事本窗口缺失（§13.9 第 2 条补齐）**：`topcheck` 报 `no-notepad-window`（或等待后 `wait.notepad === 0`）时另记 `fixture_missing` 缺口；探针的采样点不再回退到资源管理器 / 普通窗口。
   - **实现备注**：`topcheck` 的 JSON 输出显式 `-Depth 6`——遮挡者栈是「数组 → 哈希表 → rect 数组」三层，Windows PowerShell 5.1 的 `ConvertTo-Json` 缺省深度为 2，第三层的 `rect` 会被压成字符串（实测 `"rect":"1 2 3 4"`）。
   - **几何事实**：资源管理器夹具窗的默认摆位随几何变化。3024×1898@192 下为 `383,311 2278×1200`（纵向 311–1511），不覆盖记事本采样点 `(2017,1685)`，遮挡在几何上不可能发生；5120×2880@192（终验几何）下为 `1431,761 2278×1282`（纵向 761–2043），覆盖采样点，竞态才有机会出现。
4. **W14a 官方侧瞬时漏列（`M3-synthetic-surfaces-decor-modal`）**
   - **定因（探针前置时序问题，被测无缺陷）**：verify-run1 arm64 的 `surface-host-matrix-w14a.json` 里，官方侧 `enumerateSurfacesForFrame` 把该 `#32770` 对话框放进了 `filtered`，原因 `mandatory:invisible`——调用发生时对话框窗口已存在但尚未显示；同一份状态里随后的中性描述（`IsWindowVisible`）与官方自己稍后的 `frameWindowContext(对话框)` 都已是 `visible: true`。探针夹具的 `StartModal` 只等到 `FindDialogOnThread` 找到 `#32770` 句柄就返回，紧接着调两侧，撞上了「已创建、未显示」的瞬态。其余 7 份状态（run1 x64 双侧、run2 双端双侧、run1 arm64 我方侧）对话框都在 `surfaces` 里（`owner_chain / owned_popup`），未被过滤。
   - **修复（只加前置门，不做任何重读）**：`startModal` 返回后，用中性来源（夹具辅助进程的 `describe`：Win32 `IsWindowVisible` / `IsWindowEnabled`）轮询到「对话框可见 且 owner 已被禁用」（上限 3 s）才调两侧；首个采样的状态、轮询次数与等待时长写入既有 INFO 行备查。两侧各自的被测调用仍只发生一次，不做单侧选择性重读。超时未就绪（或对话框在就绪前消失、辅助进程持续应答失败）按「夹具未成立」处理，不调被测；辅助进程单次应答失败只记原因并继续轮询。
     **更正（§13.9 第 1 条）**：本条初版写的是「记 `SKIPPED`，由验收器计为覆盖缺口」，与当时的实际行为不符——探针只写了一条 check 级 `SKIPPED` 行，场景仍记 `PASS`，验收器对探针只数场景级 `SKIPPED`，7 项硬检查消失后报告仍是「4/4 场景·200/200 checks·覆盖率: 完整」。现行为：该状态块的检查项整体不执行，场景记 `PARTIAL`，`summary.skippedChecks` 计数，验收器计覆盖缺口（`--require-full-coverage` 判失败）。
5. **回归测试（接入现有测试入口）**：`packages/zcode-cua-helper/test/` 新增，并追加到 `package.json` 的 `test` 脚本既有 `node --test` 清单（CI `addon-parity` 作业经 `pnpm --filter @drora/drora-cua-helper-runtime test` 执行）；不增删依赖，`third-party/inventory.json` 仅由 `node scripts/licenses.mjs notices` 刷新 `package.json` 的哈希行。
   - `probe-win97-catalog.node-test.mjs`（10 项）：真实目录 97 导出 / 515 用例自检通过；注入字面量 `{ $dyn: "explorerPid" }`、`{ $dyn: "selfPid" }` 与嵌套未知名称的目录必须被 `unknown-dyn:<名称>` 拒绝；引擎源码解析出的名称集合与嵌套 switch 的处理；解析不出名称时 `dyn-names-unresolved` 拒绝；两条补齐用例的实参形状与 `singleExpect` 语义；`--check-catalog` 入口退出码。
   - `verify-win-alignment-coverage.node-test.mjs`（14 项）：喂入 `casesSkipped > 0` 或 `stepsSkipped > 0` 的 win97 结果必须出现覆盖缺口（文案含已执行用例数与跳过原因分类），喂入 0 必须无缺口；`extractMetrics` 对落盘报告的取数；验收表文案；`collectCoverage`；`--require-full-coverage` 下缺口判失败、不带时结论不变；`stepCoverageGaps`（夹具遮挡只对 win97 计缺口）；`renderReport` 的覆盖率行、逐条缺口与结论行；`topcheck` 序列化深度的源码守卫。
   - `probe-win-surface-host-matrix-ready.node-test.mjs`（6 项）：就绪门的立即就绪 / 「已创建未显示」等待后就绪 / owner 未禁用不放行 / 超时 / 对话框消失 / 辅助进程应答失败容错六条分支，全部用假夹具回放。
6. **本轮验证（2026-12-05，证据 `/tmp/zcode-official-400/win-live/w17-json/r2fix/`）**
   - **真机**（Parallels Win11 24H2 ARM64，交互桌面 Session 1；被测 = 入库定版镜像，官方 = 官方 4.0.0 提取件；x64 经 `x64-extract` 宿主、arm64 经原生宿主；几何 3024×1898@192——VM 重启后虚拟显示适配器的模式表最大 3600×2338，5120×2880 不在可选模式内）：
     - win97：arm64 与 x64 各 `verify-win-alignment.mjs --live --arch=<arch> --only "win97-diff" --require-full-coverage` → `用例收敛: 515/515 executed (0 DIFF, 0 SKIPPED)`、`总计: 97/97 MATCH`、验收表 `✓97/97 MATCH·0 DIFF·0 SKIPPED·用例 515/515`、`覆盖率: 完整（无 SKIPPED）`、`总结论: PASS`、退出码 0；`enumerateSurfacesForFrame:taskbar-root` 与 `notepad-root-foreign-pid` 双端均 `MATCH`（步骤真实执行）。
     - W14a：`probe-win-surface-host-matrix.mjs`（official vs 我方）arm64 ×6 + x64 ×4 → 10/10 `4 PASS, 0 FAIL, 0 SKIPPED; checks 207/207; aligned=true`；就绪门首采样 20/20 侧均为 `{ dialogVisible: true, ownerDisabled: true }`、轮询 1 次（8–34 ms）——瞬态本轮未再出现，「等待」「超时」分支由回归测试覆盖。
     - 遮挡（隔离测试，`DESKTOP_PS` 原样抽出执行）：复现 run1-arm64 形态（资源管理器夹具窗覆盖采样点、在前台且压住记事本）后，旧法 `HWND_TOP`×3 三次调用均返回成功但记事本仍在资源管理器之下；验收器新 `topcheck` 以 `TOPMOST→NOTOPMOST` 往返 1 次并经 0.8 s 复核后属主为记事本。对常驻 TOPMOST 遮挡窗，`topcheck` 4 次往返后报 `onTop=false` 并输出遮挡者栈（`rect` 为数组）；撤掉遮挡窗后 `onTop=true`。
     - 遮挡（端到端，常驻 TOPMOST 遮挡窗盖住采样点）：带 `--require-full-coverage` → 验收表 `◐97/97 MATCH·0 DIFF·0 SKIPPED·用例 505/515（跳过 10）（步跳过 55）`，10 条 W14 真实元素用例记 `SKIPPED fixture_unavailable:occluded(ownerPid=<遮挡者>,role=Window,notepadPid=…)`，`覆盖率: 不完整（2 项缺口）`（用例级 10/515 + `fixture_occluded`，文案含遮挡者栈），`总结论: FAIL   覆盖率 不完整（2 项缺口，--require-full-coverage 判失败）`，退出码 1；不带该开关 → 同样的缺口标注，`总结论: PASS   覆盖率 不完整（2 项缺口，未要求完整：仅标注）`，退出码 0。
   - **本地**：`node --check` ×6 通过；`--check-catalog` → `catalog verified ✓ (97/97 exports, milestones W10–W16, cases=515, `$dyn` names 7/7 in engine contract)`；W14a 探针 `--selftest` → `SELFTEST OK`；`node --test` 三个回归文件 30/30 通过；`verify-win-alignment.mjs --static-only` → 静态 6/6 通过；oxlint 对改动与新增文件 8 条告警 0 错误，与 HEAD 同名文件的告警签名逐一相同（0 新增）；`pnpm lint`、`pnpm typecheck` 均退出 0；`node scripts/licenses.mjs notices` 退出 0，`inventory.json` 仅 `package.json` 哈希行变化。
7. **未执行 / 边界**：**收官证据先于本轮工具链改动**——台账 106 的收官证据（`r1fix/verify-run1`、`verify-run2`，两次 9 域全量）由本节修复**之前**的验收器与探针产生（当时只判导出级 SKIPPED、无就绪门、无夹具遮挡前置），本节修复只在分步复测（win97、W14a、遮挡端到端）上验证过；它们证明的是被测产物（双架构入库 addon）的对齐，不证明「覆盖率完整」。用 §13.9 之后工具链重跑的完整矩阵见 §13.9 验证段；在其落盘之前不得据本节宣布收官。其它边界：5120×2880@192（终验几何）下的复测本轮未能执行（VM 模式表不含该模式）；完整 9 域 `--live --arch=both` 未重跑（仅 `win97-diff` 分步与 W14a 探针直跑）；就绪门「等待 / 超时」分支的真机触发（瞬态无法按需复现）；GitHub Actions、`verify:mac`（本机官方参照已换 4.1.2，与本轮无关）与 `verify:pre-push` 未执行。包 `test` 脚本全量在本机为 52 项 51 通过 / 1 失败：`test/in-process-restoration.test.mjs` 读取本机 `/Applications/ZCode.app`（已是 4.1.2）与 4.0.0 的哈希不符——环境原因，本轮未改其任何输入，CI 无该路径时该用例自动跳过。

### 13.9 验收工具链独立复核修正（W17 补验复核 6 项）

W17 补验的独立复核对 §13.8 的修复提出 6 项问题（2 项 major、4 项 minor），共同形态是**失败分支被写成静默跳过**：就绪门或夹具不成立时，报告仍写「全部通过 / 覆盖率完整」。本节记录现状、修正口径与验证。修改范围与 §13.8 相同（`native/reverse/probe-matrix-win97.mjs`、`native/reverse/probe-win-surface-host-matrix.mjs`、`tools/verify-win-alignment.mjs`、`test/` 回归与本节）；W12–W16 的其余探针源码不在修改范围内，它们由验收器的通用口径覆盖。

1. **探针的 check 级 SKIPPED 不得再是静默跳过（major）**
   - **现状**：W14a 探针 `M3-synthetic-surfaces-decor-modal` 的模态块在「就绪门超时 / 对话框在就绪前消失 / 辅助进程报错 / 对话框句柄缺失」时只写一条 `status: INFO, note: SKIPPED` 的行并跳过该状态块，该块的 7 项硬检查（`enumerateSurfacesForFrame` 签名、owner 与对话框两份 `frameWindowContext`、对话框归属 `owner_chain` ×2 侧、模态标志 ×2 侧）不再产生。场景状态只由「已产生的硬检查」决定，所以仍记 `PASS`；`summary.skipped` 只数场景级 `SKIPPED`，`summary.info` 只数 `status === INFO`；验收器对探针只判场景级 `skipped > 0`。净效果：207 → 200 项硬检查消失，验收表写「4/4 场景·200/200 checks·0 SKIPPED」「覆盖率: 完整」，带 `--require-full-coverage` 也 PASS。`M1` 的 classify 相位、`M2` 的弹窗状态与 `expectBoth` 的 `ready` 门（`SKIPPED: 前置夹具未成立`）是同一形态；W12 探针另有两条同类路径（弹窗夹具两侧都打不开 → INFO「未验证」；官方复合截图未成功 → 像素断言「对双方跳过」），且这两条连 `note: SKIPPED` 标记都没有（§13.10 已在 W12 探针内改为显式 SKIPPED 行并接入同一口径）。
   - **探针口径**（`native/reverse/probe-win-surface-host-matrix.mjs`）：
     1. check 级 SKIPPED 的判定（`isSkippedCheck`）：`status === "SKIPPED"`，或 `note` 以 `SKIPPED` 开头。
     2. 场景结论（`scenarioVerdict`，纯函数）：有硬检查失败 → `FAIL`；没有任何硬检查 → `SKIPPED`；存在 check 级 SKIPPED → **`PARTIAL`**（新增）；否则 `PASS`。`PASS` 从此只表示「该场景的检查项全部执行且通过」。每个场景行带 `skippedChecks`。
     3. 汇总（`summarizeScenarioRows`，纯函数）：`summary` 新增 `skippedChecks`（全部场景的 check 级 SKIPPED 行数）与 `partial`（PARTIAL 场景数）；`pass + partial + fail + skipped + setupFailed === scenarios`。控制台汇总行带出 `N PARTIAL` 与 `check 级 SKIPPED m`。
     4. 退出码语义不变：`SKIPPED` / `PARTIAL` 不是失败（探针单独运行时不因「未验证」返回非 0）；是否判失败由验收器的覆盖口径决定。`--selftest` 追加对 1–3 的断言。
   - **验收器口径**（`kind: probe` 的全部步骤，不依赖各探针是否已自行汇总，因此同样覆盖不在修改范围内的 W12–W16 探针）：
     1. `extractMetrics` 读 `summary.skippedChecks`，并**独立扫描** `scenarios[].checks[]`：按探针口径 1 的判定，外加 W12 两条无标记路径的检查项文案（含「未验证」或「对双方跳过」）；`metrics.skippedChecks` 取两者较大值——汇总字段缺失（未升级的探针）或与明细不一致时都不会漏计。被跳过的检查项 id 另存 `metrics.skippedCheckIds`（最多 5 条）。
     2. `coverageGaps`：场景级 `skipped > 0` 或 `skippedChecks > 0` 任一成立即计缺口，文案列出被跳过的检查项。
     3. 验收表探针行追加 `·N 项检查 SKIPPED`；有缺口的步骤标 `◐`（既有）。
     4. 证据门（`evidenceProblem`）：报告的 `scenarios` 明细条数必须等于 `summary.scenarios`，否则判「无证据」——明细缺失时无法证明没有 check 级跳过。
   - **不会误伤正常通过的报告**：只读扫描 `r1fix/verify-run1` 与 `verify-run2`（x64 / arm64 × 6 个探针，共 24 份报告，含 run1 arm64 那份 W14a 失败报告），check 级 SKIPPED 行全部为 0；全部 INFO 行都是「原始值 / 落稳耗时 / 仅记录」类留痕行，文案不含「未验证」「对双方跳过」。探针把某个靶标标为「可选」（如 W14bc A1 的系统设置窗口未拉起）而写出的 SKIPPED 行，同样是一条没有执行的断言，按本条计缺口；是否接受由是否带 `--require-full-coverage` 决定，报告里写明是哪一条。
2. **记事本窗口缺失必须计缺口，且用例不得回退到别的窗口（major）**
   - **现状**：验收器在 `topcheck` 报 `no-notepad-window` 时写「依赖记事本的用例将记 SKIPPED 并计入覆盖缺口」，但探针的 `realWindowCenter` 经 `realWindow` 回退到 `explorerWindow` / `normalWindow`，`NOTEPAD_EDIT_FIXTURE` 在拿不到 `notepadWindow` 事实时直接判成立——10 条 W14「真实记事本元素」用例（`EDIT_FIXTURE` ×4、`ELEMENT_FIXTURE` ×6）会在资源管理器或别的窗口的元素上执行并记 `MATCH`，夹具诊断为 `null`，没有缺口。真实输入（`clickAtPoint` / `moveTo` / `drag` / `scrollAt` 的安全点）同样会落到别的窗口，与「真实输入只落在记事本编辑区安全点」的既有约定相悖。
   - **探针口径**（`native/reverse/probe-matrix-win97.mjs`）：
     1. `realWindowCenter` 只取 `notepadWindow`，不再回退。没有记事本窗口（或其扩展框小于 200×150）时，读采样点的用例按 `live_fact_unavailable:realWindowCenter.0`（`$path: "0"` / `"1"`）两侧同跳过，不调被测。`realWindow`（W12 截图类用例的「任意真实窗口」）的回退链不变。
     2. `NOTEPAD_EDIT_FIXTURE`：拿不到 `notepadWindow` 事实即判夹具不成立（`why: "notepad-missing"`）；两侧同不成立记 `SKIPPED fixture_unavailable:notepad-missing`，单侧不成立记 `DIFF`（既有三态口径）。
   - **验收器口径**（`tools/verify-win-alignment.mjs`）：`top.reason === "no-notepad-window"` 或 `wait.notepad === 0` 时记结构化诊断 `{ missing: "notepad", reason, waited }`；对读采样点的步骤（`win97`）计 `fixture_missing` 缺口，文案如实：「夹具缺失（fixture_missing）：记事本窗口未出现（桌面查询 … ；夹具计数 资源管理器 a / 最小化窗口 b / 记事本 0）；依赖真实记事本元素的用例无从执行、不记 MATCH」。段前处理日志同步改写为与探针行为一致的一句：「记事本窗口未出现（夹具缺失，fixture_missing）：依赖真实记事本元素的用例不会回退到别的窗口，按夹具不成立记 SKIPPED、不记 MATCH；读记事本采样点的步骤据此计覆盖缺口」。启动态步骤同样拉起这组夹具但不读采样点，不计这条缺口（与 `fixture_occluded` 同一门）。跳过原因分类新增 `notepad`（记事本窗口缺失）一栏：`notepad-missing`、`live_fact_unavailable:realWindowCenter.*` 与 `live_fact_unavailable:notepadWindow.*` 归入此栏（匹配顺序上它先于通用的 `fixture_unavailable`，后者的 reason 形如 `fixture_unavailable:<why>`；遮挡的 reason 里带 `notepadPid=<n>`，不会被误归）。夹具门另加一条：窗口记录没有整数 `pid` 时归属进程无从核验，同样判不成立（`why: "notepad-pid-unknown"`）。
3. **覆盖口径对缺失字段 fail-closed（minor）**：win97 报告的 `summary` 缺少用例级（`casesExecuted` / `casesSkipped` / `cases`）或步级（`stepsExecuted` / `stepsSkipped` / `steps`）任一字段时，`coverageGaps` 原先按 0 处理（`Number(m.casesSkipped ?? 0)`）——旧格式报告会被判「覆盖率完整」。现在计一条缺口「win97 报告缺少执行汇总字段 [<所缺字段>]：无法证明用例全部执行，按证据缺失计」（判定集中在 `win97CaseSummaryMissing`），带 `--require-full-coverage` 即判失败；验收表 win97 行在缺汇总时写明「无执行汇总」。
4. **目录自检校验 `{$dyn}` 的伴生字段（minor）**：原自检只校验 `$dyn` 名称。现在按名称逐个校验用例里出现的每个 `{$dyn}` 实参（真实目录共 226 个，其中 218 个带必填字段），与 `unknown-dyn` 同级（`--check-catalog` 退出码非 0，真机运行前的自检失败即拒绝运行）：
   - **必填字段缺失** → `dyn-missing-field:<名称>.<字段>`；**形状不符** → `dyn-field-shape:<名称>.<字段>`。依据是引擎 `resolveDyn` 对这些字段缺失时的行为是静默 `SKIPPED`，与两条恒定跳过用例同一类缺陷：`pid_of.image`（非空字符串；缺失时 `String(undefined)` 查不到进程）、`point.at`（非空字符串；缺失时取不到点）、`ptr_token.from` 与 `no_generation.from`（带整数 `$step` 的步骤引用；缺失时取不到原值）。必填字段表是探针里的显式常量（`ENGINE_DYN_REQUIRED_FIELDS`），只列「缺失即静默跳过」的字段；可选字段（`crossSession` / `index` / `axis` / `pidFrom` / `style`）不在此表。
   - **引擎在该分支从不读取的字段**（拼写错误，如 `Image`；或属于别的分支的字段）→ `dyn-unknown-field:<名称>.<字段>`。各分支读取的字段集合从 `parity/win-parity-engine.mjs` 对应 `case` 分支体实时解析（与名称集合同出一张分支表），不在探针里另抄；一个字段都不读的分支（`self_pid` / `fg_pid` / `minimized_pid`）带任何伴随字段都按未知字段拒绝。
   - **必填字段表与引擎脱节**：表里的名称在引擎分支表中已不存在、或必填字段不在该分支的读取集合里 → `dyn-fields-stale`；引擎源码读不出任何分支 → `dyn-fields-unresolved`（与 `dyn-names-unresolved` 同时出现）。两种情况都拒绝（fail-closed，不允许「表过期就全放行」）。`$dyn` 不是字符串 → `dyn-name-not-string`。
   - `--check-catalog` 的输出行追加 `` `$dyn` args <实参数> field-checked (<带必填字段数> with required fields) ``。
5. **收官证据先于本轮工具链改动（minor）**：台账 106 的收官证据（`r1fix/verify-run1`、`verify-run2`）由 §13.8 / §13.9 修复之前的工具链产生；§13.8 的修复只在分步复测上验证过，终验几何（5120×2880@192）与完整 9 域 `--live --arch=both --require-full-coverage` 均未用新工具链重跑，就绪门的「等待 / 超时」分支也没有在真机上触发过。处理：§13.8 第 7 条与本节显式标注该时序；本轮用最终工具链重跑的范围、几何与结果记入本节验证段。**在终验几何下用最终工具链重跑完整矩阵并落盘之前，不得宣布收官。**台账 106 自身的改写不在本节修改范围内，交总控处理。
6. **`--only` 的覆盖率行与频率注释（minor）**：`--only` 只跑子集时覆盖率行原样写「覆盖率: 完整（无 SKIPPED）」，读起来像 9 域完整。现在 `--only` 生效时写明范围：「覆盖率: 完整（无 SKIPPED；--only 生效：仅覆盖已执行步骤 x64 N/M、arm64 N/M，未执行步骤不在本结论内）」，`summary.json` 记 `planScope`（`only`、各架构计划步数与已执行步数）。回归测试注释里的「瞬态约 1/8 次」没有出处，改为落盘实测：按运行去重后的 22 次 W14a 真机报告里出现 1 次（arm64 14 次中的 1 次，`r1fix/verify-run1/arm64/surface-host-matrix-w14a.json`）。
7. **回归测试**（`packages/zcode-cua-helper/test/`，全部接入 `package.json` 的 `test` 脚本既有 `node --test` 清单；不增删依赖）：
   - `probe-win97-catalog.node-test.mjs`（21 项 = §13.8 的 10 项 + 本轮 11 项）：`loadEngineDynFields` 的分支字段解析（合成引擎源码含嵌套 switch）与真实引擎的结构断言；真实目录 226 个 `{$dyn}` 实参逐个校验通过；`collectDynNodes`；必填字段缺失 ×4、形状不符 ×5、拼写错误 / 属于别的分支的字段 / 一个字段都不读的分支带伴随字段、必填字段表与引擎脱节（`dyn-fields-stale` / `dyn-fields-unresolved` / `dyn-name-not-string`）、`--check-catalog` 输出带字段自检计数；`realWindowCenter` 不回退（含窗口过小、无桌面快照，`realWindow` 回退链不变）；`NOTEPAD_EDIT_FIXTURE`（`notepad-missing` / `notepad-pid-unknown` / 既有的成立、遮挡、`real-element`、`handle` 口径不变）；`runSpecCase` 以真实目录用例验证「没有记事本窗口 → 两侧同跳过、不调被测」。
   - `verify-win-alignment-coverage.node-test.mjs`（14 项，即 §13.8 的 14 项）：其中「旧报告不凭空造出缺口」的断言按第 3 条**改为必须计缺口**，跳过原因分类加 `notepad` 栏；其余断言不变。
   - `verify-win-alignment-coverage-review.node-test.mjs`（新增文件，10 项——覆盖率测试文件超过仓库单文件 800 行的 lint 上限，§13.9 的验收器用例拆到这里）：缺执行汇总字段计缺口（全部缺 / 只缺步级，`--require-full-coverage` 判失败）；记事本窗口缺失的原因分类；`fixture_missing` 缺口与启动态不计；探针 check 级 SKIPPED 计缺口、验收表文案、`--require-full-coverage` 判失败；`isProbeSkippedCheck` 判定；`extractMetrics` 对新版报告 / 未升级探针 / W12 无标记行 / 汇总与明细不一致（两个方向）的扫描；证据门明细条数（齐全 / 缺失 / 截断 / 既有规则）；report.txt 渲染（探针 check 级、`fixture_missing`、`--only` 范围注记，含计划步数未知与编排中断两种形态）。
   - `probe-win-surface-host-matrix-ready.node-test.mjs`（9 项 = §13.8 的 6 项 + 本轮 3 项）：**「模态未就绪 + 装饰链正常」**直接驱动 M3 的 `compare` → `scenarioVerdict`（`PARTIAL`，与基线相比恰好少 7 项硬检查）→ `summarizeScenarioRows`（`pass 3 / partial 1 / skippedChecks 1`，场景级 `skipped` 仍为 0）→ 验收器 `extractMetrics` → `coverageGaps` 判缺口、`--require-full-coverage` 判失败；单侧未就绪同样 `PARTIAL` 且不做单侧补跑；`scenarioVerdict` / `isSkippedCheck` / 汇总恒等式。
8. **验证（2026-12-05）**
   - **本地**：`node --check` 通过（验收器、两个探针与其余四个探针）；六个探针 `--selftest` → `SELFTEST OK`；`--check-catalog` → ``catalog verified ✓ (97/97 exports, milestones W10–W16, cases=515, `$dyn` names 7/7 in engine contract, `$dyn` args 226 field-checked (218 with required fields))``；`node --test` 四个回归文件 54/54 通过；`verify-win-alignment.mjs --static-only` → 静态 6/6 通过；四个测试文件 oxfmt 已格式化、oxlint 0 告警 0 错误；`pnpm lint`（711 条既有告警，0 错误）、`pnpm typecheck`、`pnpm architecture:check --changed`（violations 0 / new 0）均退出 0；`node scripts/licenses.mjs notices` 退出 0，`inventory.json` 仅 `package.json` 哈希行变化（`6c3e4c68…` → `22a47cd6…`）。包 `test` 脚本全量在本机为 76 项 75 通过 / 1 失败，失败项仍是 §13.8 第 7 条记录的环境性用例（`in-process-restoration.test.mjs` 对照本机已换版的 `/Applications/ZCode.app`），与本轮无关；脚本末尾的 `node test/native-link-integrity.mjs` 单独执行 → `native-link-integrity: OK`。用验收器的真实扫描函数复核既有证据：`r1fix/verify-run1`、`verify-run2` 的 24 份探针报告与 14 份 W14a 单独报告，check 级 SKIPPED 行均为 0、明细条数均与汇总一致。
   - **真机**（Parallels Win11 24H2 ARM64，交互桌面 Session 1、Medium 完整性；被测 = 入库定版镜像，官方 = 官方 4.0.0 提取件，x64 经 `x64-extract` 宿主、arm64 经原生宿主；工具取自集成工作区的 VM 本地镜像，三个文件的 sha256 与工作区一致 `38c61064…` / `6c586c23…` / `586f8b98…`；证据 `/tmp/zcode-official-400/win-live/w17-json/r3fix/`，报告经 sha256 逐文件校验取回）：
     - **终验几何不可得**：`ChangeDisplaySettingsW` 设 5120×2880 返回 `DISP_CHANGE_BADMODE (-2)`；虚拟显示适配器当前模式表共 36 个模式，最大 3600×2338（`logs/r3f-02-disp.log`、`logs/r3f-00-state.log`）。本轮完整矩阵在**最大可用几何 3600×2338@192** 上重跑。
     - **故障注入（仅 VM 镜像副本，仓库未改）**：把 M3 就绪门强制判为未就绪后，真实验收器 `--live --arch=arm64 --only "surface-host-matrix-w14a" --require-full-coverage` → 探针报告 `probeVersion 2`、`pass 3 / partial 1 / skippedChecks 1`、硬检查 200/200（还原后 207/207，恰少 7 项），验收表 `◐3/4 场景·200/200 checks·0 SKIPPED·1 项检查 SKIPPED`，`覆盖率: 不完整（1 项缺口；--only 生效：仅覆盖已执行步骤 arm64 1/22，未执行步骤不在本结论内）`，缺口行 `3/4 场景通过，1 项检查 SKIPPED（夹具未成立而未执行的断言：M3-synthetic-surfaces-decor-modal: M3 modal：夹具未成立）`，`总结论: FAIL   覆盖率 不完整（1 项缺口，--require-full-coverage 判失败）`，退出码 1；不带该开关 → 同样的缺口标注，`总结论: PASS … 未要求完整：仅标注`，退出码 0。探针控制台为 `PARTIAL M3-synthetic-surfaces-decor-modal` 与 `汇总: 3 PASS, 1 PARTIAL, 0 FAIL, 0 SKIPPED, 0 SETUP_FAILED; checks 200/200 PASS (…); check 级 SKIPPED 1（…）`。还原真实探针（sha256 回到 `586f8b98…`）后同一命令 → `✓4/4 场景·207/207 checks·0 SKIPPED`、`总结论: PASS`，退出码 0。
     - **完整矩阵 r1**（`--live --arch=both --require-full-coverage`，04:05:24–04:23:56Z，18.5 分钟）：x64 22/22 步通过；arm64 21/22 —— win97 `93/97 MATCH·4 DIFF·0 SKIPPED·用例 515/515`，4 条 DIFF 全是 W16 就绪态用例的**官方侧**单边不变量（`ghostSetMultiCursorEnabled:ready-toggle-state`、`ghostClickRipple:ready-ripple-feedback`、`ghostBeginActionWithTitle:ready-session-group-lifecycle`、`ghostSessionTurnEnd:ready-turn-end`；逐步比对全部 MATCH）。同一步骤运行期间显示模式被复位：该步 04:15:58Z 开始时报告记录 3600×2338，下一步（W12，04:17:19Z 开始）记录的 `screen` 已是 `[3024,1898]`。复位来源未查明（本轮脚本只读取显示模式；§13.7 期间也出现过外部改动显示几何的情况）。
     - **完整矩阵 r2**（同命令，04:31:57–04:50:52Z，18.9 分钟；显示模式监视器每 5 s 采样一次，12:31:51–12:50:50 共 228 次全部为 `3600x2338 dpi=192`）→ `总结论: PASS   静态 6/6 通过   真机域 x64 9/9（静态门禁复核 PASS） / arm64 9/9（静态门禁复核 PASS）`、`覆盖率: 完整（无 SKIPPED）`、退出码 0；`planScope` 两架构各已执行 22/22。逐项：PE `--strict --official` 双端 23/23、导出接口 97；win97 双端 `97/97 MATCH·0 DIFF·0 SKIPPED·用例 515/515`（步级 944/944，跳过原因全 0）；parity 57 / 39 / 123 格 0 差异；W12 `11/11 场景·268/268 checks`、W13 `5/5·102/102`、W14a `4/4·207/207`、W14bc `5/5·143/143`、W15 `6/6·141/141`、W16 `5/5·126/126`（六个探针两架构均无 check 级 SKIPPED，W14a `partial 0 / skippedChecks 0`）；启动态 30/30 keys、REAL DIFF 0；env-cleanup 每架构 4 组 × 20/20（crash 0 / hang 0）；broker 23/23；fork 链默认与 `--ghost-flags` 各 9 步通过；收尾清理无失败项。该几何下夹具遮挡竞态真实出现（arm64 win97 与 x64 启动态夹具：`记事本采样点 (2017,1685) 曾被遮挡，TOPMOST→NOTOPMOST 往返置顶 1 次后复核属主为记事本`），由 §13.8 第 3 条的确定性置顶化解，未产生 SKIPPED 或 DIFF。
     - **就绪门「等待」分支（未触发）**：4 vCPU 上启动 12 个忙循环进程后直跑 W14a（arm64 ×3、x64 ×2）→ 5/5 `4 PASS, 0 PARTIAL, 0 FAIL, 0 SKIPPED; checks 207/207; check 级 SKIPPED 0`；10/10 侧首采样即 `{ dialogVisible: true, ownerDisabled: true }`、轮询 1 次（arm64 54–63 ms）。连同两次完整矩阵（各 4 侧）与还原后的复跑（2 侧），本轮未注入故障的 20/20 侧均首采样就绪——「等待 / 超时」分支仍只有回归测试覆盖；失败分支的报告与验收口径由上面的故障注入在真机验证。
     - **无记事本窗口（负向）**：交互会话内的循环在 `notepad.exe` 出现时立即结束它，再跑真实验收器 `--live --arch=arm64 --only "win97-diff" --require-full-coverage` → `◐96/97 MATCH·0 DIFF·1 SKIPPED·用例 440/515（跳过 75）（步跳过 197）`，`覆盖率: 不完整（3 项缺口…）`：`96/97 MATCH，1 个导出两侧同跳过（SKIPPED）`、`win97 用例级 SKIPPED 75/515（已执行 440：真实元素夹具不成立 0 / 记事本窗口缺失 75 / 桌面事实不可得 0 / 动态实参不可得 0 / 其它 0）；win97 步级 SKIPPED 197/944（已执行 747）`、`夹具缺失（fixture_missing）：记事本窗口未出现（桌面查询 topcheck=no-notepad-window；夹具计数 资源管理器 1 / 最小化窗口 1 / 记事本 0）；依赖真实记事本元素的用例无从执行、不记 MATCH`，`总结论: FAIL   覆盖率 不完整（3 项缺口，--require-full-coverage 判失败）`，退出码 1；不带该开关 → `总结论: PASS   覆盖率 不完整（3 项缺口，未要求完整：仅标注）`，退出码 0。75 条跳过分布在 28 个导出（41 × `live_fact_unavailable:realWindowCenter.N`、30 × `notepadWindow.h`、4 × `notepadWindow.pid`），其中含 `clickAtPoint` 10 条与 `clickAtPointAsync` 11 条真实输入用例——修复前它们会落在资源管理器 / 别的窗口上。
     - **收尾**：临时计划任务（前缀 `DroraCuaW17R3Fix-`）全部注销，`notepad.exe` / `ZCode.exe` / `SystemSettings.exe` / 忙循环 / 监视器进程无残留，资源管理器窗口 0；记事本重新拉起为单个 `Untitled - Notepad` 窗口、无未保存标签状态目录；显示几何还原为 3024×1898（本轮开始时的模式）。
   - **未执行 / 边界**：(a) 终验几何 5120×2880@192 下的完整矩阵仍未用新工具链重跑（虚拟显示适配器当前不提供该模式）——第 5 条的收官条件尚未满足；(b) 就绪门「等待 / 超时」分支的真机自然触发；(c) Layer 3 提权矩阵未重跑（`run-win-privileged-matrix.ps1` 的 Session 0 段不经过本轮改动的探针口径，验收器侧只有 `startup-compare` 一种步骤类型与本次改动无关）；(d) GitHub Actions 与 `verify:pre-push` 未执行（改动尚未提交）；(e) 台账 106 的时序标注不在本节修改范围内。

### 13.10 W12 验收口径收紧（S1 并发抓图 / S2 弹窗区像素）

§13.7 第 4 条对 `native/reverse/probe-win-capture-composite.mjs` 的两处判据修订（S2 弹窗区占比由绝对 `≥ 0.2` 改为相对阈值；S1 不再比较成功计数）当时没有独立复核。第一次独立复核对两条结论均判「存疑」；按复核意见落实后，第二次复核又指出 5 处判据缺口（S1 判不出「我方闸门容量更大」、「两侧各至少 1 路 busy」会假红、busy 落定只有单边上界、弹窗矩形门禁的通道容差 24 放过小幅合成偏差、两条跨侧像素门禁的阈值证据不全且从未在真实像素上执行）与 2 处口径问题（像素度量不看 alpha、场景 PARTIAL 不改探针退出码）；第 8 条（探针整件 `oxfmt --check` 不通过，全部来自 HEAD 既有行）按复核意见不处理，见第 9 条 (f)。本节记录两轮修正后的口径。凡标注「未在真实像素 / 真机落定耗时上验证」的阈值都只有模型或落盘间接证据，须按第 9 条回填校准；校准前它们是可能假红的保守值，不得为了让真机通过而就地放宽。修改范围只有该探针、`test/` 下的回归测试、`package.json` 的 `test` 脚本（追加两个测试文件）与本节；不触碰任何 C++、入库产物、`parity/win-parity-engine.mjs`、其它探针、`tools/verify-win-alignment.mjs` 与 macOS 路径。

**证据基线**（只读解析 `/tmp/zcode-official-400/win-live/w17-json/` 下 24 份 W12 报告：`final/` 7、`fix1/` 5、`r1fix/` 4、`r3fix/` 4、`supplement/` 4；`r1fix/verify-run1`、`verify-run2` 是 `verify`、`verify-2` 的符号链接，不重复计。报告里 `pngB64` 只存占位串，像素不在盘上）：

| 量                                        | 实测                                                                                                                                                         | 说明                                                                                                                                                                                      |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S2 跨侧复合截图 B 整幅差异像素（容差 24） | 72/72 行记为 `0`                                                                                                                                             | 记录值经 3 位小数舍入，真值 < 0.0005，即全画幅差异像素 < 2 906 px（画布 3032×1917 = 5 812 344 px）；只是容差 24 下的上界                                                                  |
| S2 跨侧 B 的 PNG sha256                   | 25 行两侧相同、47 行不同                                                                                                                                     | 相同即字节相同；不同的 47 行在容差 2 下有多少像素不同无从得知                                                                                                                             |
| S2 跨侧整幅平均绝对差（RGB）              | 0（28 行）/ 0.001（7）/ 0.003（20）/ 0.004（5）/ 0.006（9）/ 0.008（3）                                                                                      | 3 位小数，最大 0.008（真值 < 0.0085）                                                                                                                                                     |
| S2 弹窗矩形占画幅                         | contextMenu 510×599 = 5.26 %；altFMenu 439×384 = 2.90 %；findDialog 712×291 = 3.56 %                                                                         | 弹窗 100 % 不同时整幅占比也只有 0.029–0.053，低于整幅门禁 0.10——整幅门禁对弹窗区没有分辨力                                                                                                |
| S2 本侧弹窗区基线差异占比（官方 / 我方）  | contextMenu `0.065 / 0.065`（24/24）；altFMenu `0.092 / 0.092`（9 行）、`0.093 / 0.092`（15 行）；findDialog `0.063 / 0.063`（21 行）、`0.15 / 0.15`（3 行） | 同一份报告内两侧之差 ≤ 0.001；区外占比两种菜单恒为 0、查找对话框恒为 0.001                                                                                                                |
| S2 本侧贴片对齐（B 对 P，容差 2）         | 最佳偏移 (0,0)；一致率两种菜单 1、查找对话框 0.98；48 侧相同                                                                                                 | 本侧口径，不是跨侧证据                                                                                                                                                                    |
| S2 跨侧 P 的 PNG sha256                   | 67 行两侧相同、5 行不同                                                                                                                                      | 跨侧可证的 67 行一致率为 1；不同的 5 行都是 findDialog：`final/diag/w12-arm64-off-vs-ours`、`final/verify-r2/arm64`、`final/verify/x64`、`fix1/w12-arm64-off-vs-ours`、`r1fix/verify/x64` |
| S2 PNG 的 alpha                           | 报告不落盘 alpha 信息                                                                                                                                        | 官方复合截图 / 贴片的 alpha 取值未知，所以 alpha 门禁按「跨侧相等」而不是「恒为 255」                                                                                                     |
| S1 六路结果（48 侧）                      | ok=1 / busy=5：28 侧（抓屏 5120×2880）；ok=2 / busy=4：17 侧（3600×2338 的 14 侧与 3024×1898 的 3 侧）；ok=3 / busy=3：3 侧（3024×1898）                     | 每侧 busy ≥ 3、成功 ≥ 1                                                                                                                                                                   |
| S1 成功路的位置（48 侧）                  | 首批（下标 0–3）都恰 1 路成功且是抓屏路，同批其余 3 路 busy；第 2、3 路成功都是排队批的抓窗路（w#4 / w#5）                                                   | 容量 1 下相邻成功路是「抓屏 → 抓窗」，相邻落定间隔 = 抓窗的纯抓图耗时                                                                                                                     |
| S1 运行总时长                             | 555.8–1501.2 ms                                                                                                                                              | —                                                                                                                                                                                         |
| S1 主线程最大心跳延迟                     | 最小 14.7 ms、中位 24.1 ms、最大 135.8 ms（1 侧，其余 ≤ 69.7 ms）                                                                                            | 旧 worker 在落定回调里同步算 PNG sha256；首批 busy 上界的余量取「实测最大心跳延迟 + 25ms」                                                                                                |
| S1 逐路计时                               | 48 侧都没有落定耗时                                                                                                                                          | `final/` 7 份没有 `calls[].ms`；其余 17 份有，busy 路记 0.1–7.7 ms，是发起偏移（第 5 条）                                                                                                 |

1. **S2 跨侧弹窗区像素门禁（新增，两条硬检查，未在真实像素上验证）**：直接比两侧复合截图 B 在弹窗矩形内的像素，R/G/B/A 任一通道差 > 2 即算差异像素。
   - **像素计数**：差异像素占比 ≤ **0.005**，通道容差 **2**（与贴片门禁同口径）。第二次复核指出原容差 24 放过整块小幅合成偏差：我方弹窗区按 90% 不透明度合成时墨迹像素每通道只差 13–20，像素计数为 0，42/42 硬检查通过。依据与限度：25 行两侧 B 字节相同（0 px，兼容）；其余 47 行只有容差 24 下的上界（折合矩形 0.95%–1.72%，高于 0.005），容差 2 下的像素数无从得知，是否假红只能真机回填。alpha 计入（原只比 RGB：我方弹窗区 alpha 置 0、RGB 不变时同样通过）。分辨力边界：墨迹对比度 128 时 2% 不透明度偏差（每通道差 4）判出，1%（每通道差 1）落在容差之下、两条门禁都不判出。整幅门禁 ≤ 0.10 仍按 HEAD 口径（RGB、容差 24），只拦弹窗区外的大面积差异。
   - **矩形内平均绝对差 ≤ 0.2**（R/G/B/A 四通道）：像素计数对「很多像素各差一点」不敏感（矩形内每通道 +1 时计数为 0）。依据：跨侧整幅平均绝对差最大 0.008（真值 < 0.0085），即便全部落在最小的 altFMenu 矩形（占画幅 2.90%）内，四通道均值也只有 0.0085 × 3/4 ÷ 0.029 ≈ 0.22；0.2 比这个极端上界略紧。90% 不透明度合成的矩形内均值约 0.6。
   - 实测值（`diffPx`、`alphaDiffPx`、`ratio`、`rectMeanAbsDiff`、`wholeMeanAbsDiff`）写进检查项，并按弹窗汇总到场景行的 `crossMetrics`，供真机回填。两侧矩形不同、画幅尺寸不同、我方像素不可解码都记 FAIL；官方像素不可解码两条都记 SKIPPED（第 4 条）。
2. **S2 跨侧弹窗贴片门禁（新增，硬检查，未在真实像素上验证）**：官方 P 对我方 P 用 `patchAlign` 比较（±2 px 搜索、通道容差 2、含 alpha，与本侧贴片对齐相同），(0,0) 须是最佳偏移（`patchAlign` 遇到并列取先遍历到的偏移，纯色贴片下所有偏移一致率相同，所以判「没有偏移比 (0,0) 更好」）且一致率 ≥ **0.98**。依据是跨侧实测：67 行两侧 P 字节相同，一致率为 1；其余 5 行 findDialog 两侧 P 字节不同，像素不在盘上，一致率无从得知——0.98 是给这类行的余量（数值上与本侧 B 对 P 的实测最小值相同），真机回填 `crossMetrics[kind].p.ratio00` 后校准。
3. **S2 相对阈值收紧**：下限与带宽都以官方占比为基准——下限 `max(0.02, 官方 × 0.3)`，两侧之差 `≤ max(0.02, 官方 × 0.3)`（原为 `≥ 0.03` 与 `≤ max(0.05, 官方 × 0.6)`）；「高于弹窗区外漂移 +0.03」不变；旧绝对阈值 `≥ 0.2` 仍以 INFO 留痕。按 72 行逐份核对，我方占比全部落在新带内：

   | 弹窗        | 官方占比      | 新口径我方允许区间              | 旧口径我方允许区间            | 实测我方                     |
   | ----------- | ------------- | ------------------------------- | ----------------------------- | ---------------------------- |
   | contextMenu | 0.065         | [0.045, 0.085]                  | [0.03, 0.115]                 | 0.065（24 行）               |
   | altFMenu    | 0.093 / 0.092 | [0.065, 0.121] / [0.064, 0.120] | [0.03, 0.149] / [0.03, 0.147] | 0.092（24 行）               |
   | findDialog  | 0.063 / 0.15  | [0.043, 0.083] / [0.105, 0.195] | [0.03, 0.113] / [0.03, 0.240] | 0.063（21 行）/ 0.15（3 行） |

4. **S2 静默跳过改为显式 SKIPPED**：官方复合截图未成功时，原来只写一条 INFO 就跳过全部像素断言，场景仍可记 PASS；弹窗夹具两侧都打不开、贴片 P 未成功抓取是同一形态（§13.9 第 1 条点名 W12 的两条路径）。现在都写显式的 check 级 SKIPPED 行（`status: "SKIPPED"`、`note` 以 `SKIPPED` 开头），口径与 W14a 探针一致：`isSkippedCheck`、`scenarioVerdict`（有 check 级 SKIPPED 的场景记 `PARTIAL`，不记 `PASS`；硬检查失败仍记 `FAIL`）、`summary.skippedChecks`、`summary.skippedCheckIds`、`summary.partial`，场景行带 `skippedChecks`；`probeVersion` 升为 2。验收器不改也能识别：`isProbeSkippedCheck` 对 `status === "SKIPPED"` 与 `note` 前缀 `SKIPPED` 都判跳过，`skippedChecks > 0` 计覆盖缺口（`probeVersion` 在 §13.11 再升为 3）。W12 对 `OFFICIAL_BASELINE_VIOLATION` 的既有语义不变（不计场景 FAIL、不改退出码）。
   - **PARTIAL 不改探针退出码**：`summary.aligned` 只看硬检查，场景 PARTIAL 时探针仍退出 0、步骤 `ok = true`。验收器不带 `--require-full-coverage` 时只在验收表标 ◐ 与 `覆盖率: 不完整（N 项缺口）`，`decidePass` 仍为 true、总结论 PASS（`tools/verify-win-alignment.mjs` 的 `decidePass`，§13.9 既有口径，验收器不在本次改动范围）。**收官验收命令必须带 `--require-full-coverage`**，否则「官方复合截图未成功」这类未验证不会被判失败。
5. **S1 计时修正**：`concurrentCapture` 把逐路耗时写在对象字面量 `{ …, ms: performance.now() - s0, ...(await promise) }` 里，`ms` 在 `await` 之前求值，得到的是「该路发起时刻到六路全部发起完」的偏移，不是落定耗时（17 份报告 busy 路记 0.1–7.7 ms，而同一轮运行总时长 555.8–1501.2 ms；node 24.14.0 最小复现：承诺 100/150/200 ms 后落定，旧写法记 1/0/0 ms）。第一次复核意见里「busy 在启动后 0.1–4 ms 返回」「并发争用是退化的」即由此而来，不成立：24 份报告 48 侧全部出现 busy（最少 3 路）。现在先 `await` 承诺再取时间，逐路记 `launchMs`（发起时刻）、`settledAtMs`（落定时刻）、`settleMs`（两者之差），不再写有歧义的 `ms`；「最快一路成功抓图耗时」改用 `settleMs`，公式 `≤ max(50, 官方 × 1.5 + 25) ms` 不变。落定时刻在承诺兑现的第一时间取，结果摘要（PNG sha256 等同步工作）挪到全部落定之后：摘要原先夹在每路的回调里，同刻完成的两路会被主线程上的摘要工作人为隔开，第 6 条的落定间隔就判不出并发。
6. **S1 相邻成功路落定间隔（新增硬检查，未经真机校准）**：容量 1 的闸门下，后一路要等前一路放锁才能开始抓图，相邻成功路的落定间隔就是后一路的纯抓图耗时；容量 ≥ 2 时同刻开始的两路会同刻落定。每侧一行：相邻成功路的最小落定间隔 ≥ **25 ms**，否则判失败（官方侧记基线违反）。第二次复核指出只比聚合形状判不出「我方闸门容量更大」：容量 2 的闸门（等待仍 250 ms）在三种几何下 10/10 通过。25 ms 是保守下界——一路整窗抓图 + PNG 编码 + 跨线程回传的耗时远大于此；真机回填 `okSettleGapsMs` 后可上调到实测最小值以下。回归测试用线程池 + 闸门模型复现落盘报告的形态（5120×2880：抓屏 950 ms / 抓窗 200 ms → ok=1 / busy=5；3600×2338：400 / 150 → ok=2 / busy=4；3024×1898：300 / 95 → ok=3 / busy=3），容量 1 全部通过，容量 2、容量 3 在三种几何下都判失败。
   - **每轮只有 ≤ 1 路成功时检查不适用，记 INFO**（不是 SKIPPED）：每路只能成功或 busy（另有检查约束），容量 ≥ 2 的闸门在同刻入队的 6 路里必然让 ≥ 2 路同时持锁并完成，所以「恰 1 路成功」本身就排除了本轮出现并发抓图。5120×2880 落盘报告两侧都是 ok=1，这一几何下 S1 的这一行是 INFO。
   - **已知缺口**：容量 ≥ 2 但并发各路落定彼此错开 ≥ 25 ms 的闸门判不出——例如同刻持锁的两路耗时 950 ms 与 300 ms，三路成功落在 300 / 600 / 950 ms，busy 也等满 250 ms 才回，落定时刻与容量 1 无法区分（回归测试里有一条用例固定这个缺口）。落盘报告里首批其余路都是 busy、后成功路都是排队批抓窗路，实测的相邻间隔数据要等真机回填后再定更细的判据。
7. **S1 busy 路数与落定耗时**：
   - **至少 1 路 busy 以官方为前提**。原先无条件要求两侧各 ≥ 1，不是不变量：容量 1 + 250 ms 等待 + 4 线程池在单路抓图约 ≤ 80 ms 时 6 路都会成功（3 倍抓图耗时 < 250 ms，等待中的路都能在超时前拿到锁），两侧相同实现也会官方记基线违反、我方同值记 FAIL，是假红。现在官方本轮出现 busy，才要求我方也出现（从不返回 busy = 放行并发抓图）；官方 6 路全部成功时两侧都记 SKIPPED（本轮没有争用超时，闸门容量无从判定），场景 PARTIAL。落盘报告 48 侧 busy 均为 3–5，这一前提在三种几何下都成立。下界只要求 ≥ 1，没有做成实测下界 3。
   - **busy 路落定耗时的上下界**（每侧一行）。第二次复核指出原先只有单边上界 ⌈路数 / 线程数⌉ × 250 + 150 = 650 ms：我方不等锁、立即回 busy（等待上限 0 ms）10/10 通过，等待上限 300 ms 三种几何通过、400 ms 两种几何通过。现在：
     - 下界：每条 busy 的落定耗时 ≥ 250 − 25 = **225 ms**。每条 busy 都来自等满闸门 250 ms 的超时（官方闸门是模块级 `std::timed_mutex` 的 `try_lock_for(250ms)`，§8.3；我方源码 `screen_capture_win.cc` 的 `try_lock_for(kCaptureGateTimeout)`），不等锁立即回 busy 在这一条上直接暴露。25 ms 余量留给系统定时器提前唤醒（最多一个调度量子，Windows 默认 15.6 ms）；线程池派发与主线程回调只会让落定更晚。
     - 上界分两档：批序号 = ⌊下标 / 线程池线程数⌋。首批（同刻被线程取走）≤ 250 + max(50, 本轮实测最大心跳延迟 + 25) ms，缺省 4 线程、心跳延迟 20 ms 时是 300 ms；排队批（要等有线程空出来才开始等，首批最晚 250 ms 超时返回）≤ 500 + 150 ms。worker 回报 `UV_THREADPOOL_SIZE`，非默认值时按实际值分批。
     - 分辨上限与限度：等待上限落在 (225, 300] 内的实现分不出来（回归测试里 300 ms 一例固定这个边界）。下界与两档上界在 24 份报告里没有任何落定耗时可核对（48 侧都没有 `settleMs`），只有闸门常数与线程池模型的依据；首批余量里的心跳延迟是实测的（14.7–135.8 ms）。busy 路缺少落定耗时时记 SKIPPED，不记 PASS。
8. **回归测试**（`packages/zcode-cua-helper/test/`，node:test，两个文件都接入 `package.json` 的 `test` 脚本；按场景拆成两个文件，格式化后都在仓库单文件 800 行的 lint 上限之内）。断言全部走探针真实代码路径：合成图像编成 PNG、经探针自己的解码器与像素度量进真实的 `compare()`，worker 计时用假 addon 直接驱动真实的 `concurrentCapture`，闸门容量 / 等待上限的反例由测试夹具里的线程池 + 闸门模型生成数据后进真实的 `compare()`。
   - `probe-win-capture-composite-popup.node-test.mjs`（13 项）：两侧像素相同全部通过（45 硬 + 9 INFO）；弹窗区大面积像素差时整幅门禁通过而三条新门禁判失败；阈值内的小噪声通过、矩形内 2 px 越界；贴片 12/384 ≈ 3% 不同判失败而本侧 `≥ 0.9` 放行；相对带对 0.031 / 0.065 判失败而旧口径放行；`insideBand` 以 24 份报告的实测值逐对核对；官方复合截图未成功 → 显式 SKIPPED 行、场景 `PARTIAL`，经验收器真实的 `extractMetrics` → `coverageGaps` 判出缺口、`--require-full-coverage` 判失败而不带该开关判通过；贴片 P 未成功 / 弹窗夹具两侧都打不开同样显式 SKIPPED；跨侧门禁的失败分支；`crossSideImages` 的各状态；二次复核的反例——90% 不透明度合成（容差 24 的整幅计数为 0，容差 2 的像素计数与平均绝对差都判失败）、97% 判出与 1% 不判出的分辨力边界、弹窗区 / 贴片 alpha 置 0 判失败而既有 RGB 口径照常通过、矩形内每通道 +1 由平均绝对差门禁判出。
   - `probe-win-capture-composite-concurrent.node-test.mjs`（10 项）：容量 1 在三种几何下既有 7 项硬检查逐条在位并新增 busy 前提、上下界、落定间隔（12 硬 + 5 INFO；恰 1 路成功时 10 硬 + 7 INFO），计数与区间只作 INFO；容量 2 / 容量 3 在三种几何下由落定间隔判失败；官方有 busy 而我方没有判失败、我方无 busy 时上下界记 SKIPPED；官方 6 路全部成功（80/70 ms、60/50 ms）不假红——busy 前提与上下界记 SKIPPED、场景 PARTIAL、无 FAIL；立即回 busy（等待上限 0 ms）与等待上限 400 ms 判失败、官方侧违反记基线违反、300 ms 在分辨上限内；已知缺口（容量 2 且落定错开 ≥ 25 ms 判不出）；旧格式数据计时类检查不放行；真实 worker 的输出 `settleMs` 是真实等待时间、不再写 `ms`、不泄漏原始返回值，带闸门的假 addon 12 项硬检查全过，没有闸门的假 addon 由落定间隔判失败；主流程走 `scenarioVerdict` / `summarizeScenarioRows` 的源码守卫与汇总恒等式。
9. **验证（2026-12-07，本地 macOS arm64，`source /tmp/wf-land/r88-env.sh` 后 node 24.14.0；未跑 Windows 真机）**：
   - **行数对照**（通过路径；改动前取自 17 份由 HEAD 探针产出的落盘报告——`final/` 的 7 份产自更早的探针，是 S1 7 行 = 4 硬、S2 42 行 = 36 硬、全部场景 265 硬；改动后取自回归测试）：

     | 场景                    | HEAD                   | 第一次收紧后           | 第二次修正后                            | 变化                                                                |
     | ----------------------- | ---------------------- | ---------------------- | --------------------------------------- | ------------------------------------------------------------------- |
     | `S2-composite-popup`    | 45 行 = 36 硬 + 9 INFO | 51 行 = 42 硬 + 9 INFO | 54 行 = 45 硬 + 9 INFO                  | 每种弹窗 3 条跨侧门禁：像素计数、平均绝对差、贴片                   |
     | `S1-concurrent-capture` | 11 行 = 7 硬 + 4 INFO  | 15 行 = 10 硬 + 5 INFO | 17 行 = 12 硬 + 5 INFO（成功路 ≥ 2 时） | +1 硬 busy 前提、+2 硬上下界（每侧一行）、+2 硬落定间隔（每侧一行） |
     | 全部 11 个场景          | 268 硬                 | 277 硬                 | 282 硬                                  | +14                                                                 |

     恰 1 路成功时（5120×2880）S1 是 17 行 = 10 硬 + 7 INFO（落定间隔每侧一行是 INFO）；官方 6 路全部成功时（单路抓图很快的机器）是 17 行 = 9 硬 + 5 INFO + 3 行 SKIPPED（busy 前提 1 行、上下界 2 行）。

   - **本地命令与结果**：见本节末「自证记录」。
   - **真机回填校准步骤**（校准前本节的阈值与缺口标注保持不变）：
     1. 在 5120×2880、3600×2338、3024×1898 三种几何下用 `probeVersion` 3 的探针（§13.11）各跑一轮官方 vs 我方，验收器带 `--require-full-coverage`。
     2. 从报告 `scenarios[].crossMetrics[kind]` 取 `b.diffPx`、`b.alphaDiffPx`、`b.rectMeanAbsDiff`、`p.ratio00` 回填第 1、2 条的证据；从 S1 的 INFO 行取 `okSettleMs`、`busySettleMs`、`okSettleGapsMs` 回填第 6、7 条。
     3. 按回填值校准：跨侧像素门禁若在真实像素上假红，按实测值重定并记录依据；相邻成功路落定间隔的实测最小值远大于 25 ms 时把下界上调到它以下；busy 上下界按实测落定耗时收紧；第 6 条的已知缺口若在真机上有可区分的落定形态，补判据。
   - **未执行 / 边界**：(a) Windows 真机未跑，两条跨侧像素门禁的三个阈值、落定间隔下界、busy 上下界都未在真实数据上执行过；(b) 排队批上界 500 + 150 ms 与「最快一路成功抓图」的真实落定耗时从未被记录过（间接证据只有两侧均 ok=1 的 10 份跨侧报告里运行总时长减 30 ms 的我方 / 官方比值 0.783–1.053）；(c) 等待上限在 (225, 300] 内、容量 ≥ 2 且落定错开 ≥ 25 ms 的闸门是已知判不出的缺口；(d) 本侧贴片对齐仍按 HEAD 的 `≥ 0.9`，没有按实测最小值 0.98 收紧——查找对话框的 0.98 没有余量，而跨侧矩形门禁已经把关合成偏差；(e) `verify:mac` 未执行（未触碰任何 macOS 文件）；(f) 探针文件在 HEAD 上本就不满足 `oxfmt --check`（CI 的 `fmt:check` 已注释停用），只对新增 / 改写的行套用 oxfmt 结果、HEAD 既有行一字不动（`oxfmt` 对一处链式调用不幂等，按第二次格式化的不动点取值），没有整件格式化；(g) 本节所在的 spec 在 HEAD 上同样不满足 `oxfmt --check`，整件格式化，§13.3 / §13.8 的表格只有空白变化。

**自证记录**（2026-12-07，命令在仓库根目录或 `packages/zcode-cua-helper` 下执行）：

- `node --check native/reverse/probe-win-capture-composite.mjs` 退出 0；`node native/reverse/probe-win-capture-composite.mjs --selftest` → 48 PASS / 0 FAIL、`SELFTEST OK`（HEAD 为 35 项）。
- `node --test test/probe-win-capture-composite-popup.node-test.mjs test/probe-win-capture-composite-concurrent.node-test.mjs` → 23/23 通过。
- 变异检查（对探针最终文件逐个施加、每次只跑两个回归测试文件，改完还原并核对 sha256）：24 种全部被捕获——弹窗矩形门禁占比阈值 → 1 / → 0.05、通道容差 → 24、不计 alpha；平均绝对差上界取消；相对带基准 → 0.6、下限 → 0.03 / → 0.05；整幅门禁 → 0；贴片门禁一致率下限 → 0 / → 0.9、不计 alpha；官方复合截图未成功改回 INFO；主流程改回「有 PASS 就记 PASS」；场景结论把 SKIPPED 记成 PASS；汇总 `skippedChecks` 恒 0；落定间隔下界 → 0、恒记 PASS；busy 下界取消、首批余量 50 → 5000、排队批余量 150 → 15000；至少 1 路 busy 放宽为 `>= 0`、busy 前提取消；逐路计时改回 `await` 之前求值。
- 包 `test` 脚本的完整 `node --test` 清单（既有 6 个文件 + 新增 2 个）→ 99 项 98 通过 / 1 失败，失败项是 `test/in-process-restoration.test.mjs:38`（读本机 `/Applications/ZCode.app` 4.1.2 与 4.0.0 的哈希不符，§13.8 第 7 条已记录的环境性失败，该文件不引用本轮改动的任何文件）；`pnpm --filter @drora/drora-cua-helper-runtime test` 因同一项退出 1；`node test/native-link-integrity.mjs` → `native-link-integrity: OK`。
- 引用本探针的其余 5 个探针 `--selftest` 均 `SELFTEST OK`；`probe-matrix-win97.mjs --check-catalog` → `catalog verified ✓ (97/97 exports … cases=515 …)`；`node tools/verify-win-alignment.mjs --static-only` → 静态 6/6 通过；`pnpm lint`（既有告警，0 错误）、`pnpm typecheck`、`pnpm architecture:check --changed`（violations 0 / new 0）均退出 0；两个测试文件 oxfmt 已格式化（792 / 685 行）、oxlint 0 告警 0 错误。
- 离线回放（把 24 份报告的 `official` / `rebuilt` 场景结果喂给真实的 `compare()`）：S2 相对带 72/72 PASS、下限 72/72 PASS，像素不在盘上，9 条跨侧像素门禁只能记 SKIPPED；S1「至少 1 路 busy」24/24 PASS，旧报告没有落定耗时，上下界与落定间隔记 SKIPPED、最快成功路判失败（计时缺失不放行）。

### 13.11 W12 验收口径的接管复审修正（2026-12-08）

§13.10 的收紧改动在「口径收紧后的独立复核」一步停住，没有出结论。接管后的定向复审（只读）对现有改动给出 1 项阻断、3 项重大问题，另有 1 项回归夹具误报；本地首次回归 23 项里 22 项通过、1 项失败（首败留档，见文末「接管复审后的自证记录」）。本节记录修正口径。`probeVersion` 升为 **3**；§13.10「真机回填校准步骤」与一切收官证据都以 `probeVersion` 3 的报告为准（`probeVersion` 2 没有在任何真机运行上产生过报告）。

1. **S2 场景记录缺失不得记 PASS（阻断）**：`compare()` 对每种弹窗从两侧结果里取记录，原先两侧都没有记录时写一行 `checkEqual(false, false)`，通过。两侧三种弹窗的记录全部缺失时场景得 6 PASS、0 SKIPPED。现在：
   - 两侧都没有该种弹窗的记录：一行 check 级 SKIPPED（`<kind>: 两侧都没有场景记录，未验证`），场景 `PARTIAL`，验收器计覆盖缺口。
   - 只有一侧没有：`expectBoth` 判该侧（我方缺记录 `FAIL`；官方缺记录记基线违反），并追加一行 SKIPPED（该种弹窗的几何、结构、像素与跨侧断言整体未执行）。官方缺记录时如果不追加 SKIPPED，场景会在跨侧门禁没有执行的情况下记 PASS。
   - 记录带 `setupFailed` 的既有路径（§13.10 第 4 条）不变。
2. **弹窗矩形按可见部分取（重大）**：`clipRect` 是 HEAD 既有代码，原先只把负的原点抬到 0、宽高不减。弹窗矩形 `[-8, 4, 16, 12]` 在 96×72 画布上可见面积是 8 × 12 = 96 px，探针记成 192 px；画布列 8–15 不在弹窗内却进了弹窗矩形门禁，只改弹窗外 (12,4) 一个像素，像素计数与平均绝对差两条门禁都判失败（假红）；贴片对齐的取样列也整体错位 8 列。现在裁剪同时减去被裁掉的宽高，并返回可见部分在原矩形里的起点（`ox` / `oy`）；`patchAlign` 的前置条件改为贴片不小于可见部分加上被裁掉的起点（`patch.width < r.w + r.ox` 或 `patch.height < r.h + r.oy` 时返回 `null`），取样下标按该起点偏移。跨侧复合截图门禁的报告行新增 `visibleRect`（裁剪后的矩形），`rect` 仍是完整的弹窗矩形。右、下越界的既有行为不变。
3. **已观测到的越界优先于缺计时（重大）**：S1 的 busy 落定上下界与相邻成功路落定间隔两条检查，原先只要本侧有路缺计时就整行记 SKIPPED。反例：我方一条 busy 在 0 ms 落定（低于下界 225 ms，越界已被观测到），同侧另一条 busy 缺计时，报告里写着 `0 < 225` 却记 SKIPPED、场景 `PARTIAL`。现在先判已计时的部分：有越界即按越界判定（我方 `FAIL`、官方记基线违反），行里加注「另有 N 条缺少落定耗时，未计入」；已计时部分没有越界而仍有缺计时才记 SKIPPED。`busyStat` 新增 `untimed` 与 `outOfBandTotal`。
4. **一致率用未舍入值比较（重大）**：`patchAlign` 的 `ratio00` 与 `best.ratio` 是 3 位小数的落盘值，原先直接参与阈值比较。反例：两侧贴片 9799 / 10000 = 0.9799，舍入成 0.980 后满足 `≥ 0.98`。现在判定用未舍入的值（`ratio00Exact`、`bestRatioExact`），落盘值不变，跨侧贴片门禁的报告行新增 `ratio00Exact`。同一处的「(0,0) 是最佳偏移」也改为未舍入比较：原先两个偏移的一致率只差 1 px（1 / 10000）时被舍入成并列而放行。本侧贴片对齐的 `≥ 0.9` 同样改用未舍入值，阈值不变。
5. **回归夹具的次序（S1 worker 用例误报）**：`probe-win-capture-composite-concurrent.node-test.mjs` 的假 addon 用 `sleep(5)` 轮询一把布尔锁，没有次序保证；用例却无条件要求两条成功路的落定间隔 ≥ 抓屏耗时 − 10 ms。先抓屏后抓窗是合法的串行序列（间隔约等于抓窗耗时 100 ms，满足探针的 ≥ 25 ms），首跑实测间隔 100.6 ms 即由此误报。现在假 addon 的闸门按发起次序排队（FIFO），用例分成两条：抓屏 → 抓屏（间隔 ≥ 抓屏耗时）与抓屏 → 抓窗（间隔约等于抓窗耗时且 ≥ 25 ms）；没有闸门的假 addon 由落定间隔判失败的反例保留。
6. **回归测试**（`packages/zcode-cua-helper/test/`，node:test）：
   - `probe-win-capture-composite-popup-review.node-test.mjs`（新增文件，3 项）：场景记录缺失、弹窗越过左边缘、一致率舍入（含 (0,0) 差 1 px 的「并列」）。
   - `probe-win-capture-composite-concurrent.node-test.mjs` 加 3 项：busy 越界优先、落定间隔越界优先、抓屏 → 抓窗次序；原「带闸门的假 addon」用例限定为抓屏 → 抓屏。
   - `probe-win-capture-composite-fixtures.mjs`（新增文件）：S2 的合成图像与场景结果夹具，从 `probe-win-capture-composite-popup.node-test.mjs` 原样抽出（代码未改，只加了 `export`），供两个 S2 测试文件共用。拆分的原因是仓库单文件 800 行的 lint 上限：三条反例并入原文件后该文件有效行数 935，`oxlint` 报 `max-lines` 错误。
   - `package.json` 的 `test` 脚本追加复审测试文件；`third-party/inventory.json` 里该 `package.json` 的哈希随之更新。
   - 探针 `--selftest` 从 48 项加到 59 项（第 1–4 条各有对应的纯函数级与 `compare()` 级自检），真机上不依赖 node:test 也能就地验证。
7. **未执行 / 边界**：Windows 真机未跑；真实像素与落定耗时上的阈值仍未校准，按 §13.10「真机回填校准步骤」回填。相邻成功路落定间隔的比较对象是 1 位小数的 `gapMs`（边界宽度 0.05 ms），25 ms 是保守下界，没有为它改动 `okSettleGapsMs` 的落盘格式。
8. **格式**：三个测试文件与夹具模块整件过了 `oxfmt`；探针只对本次新增、改写的行套用 `oxfmt` 结果，HEAD 既有行不动（同 §13.10 第 9 条 (f)）。

**接管复审后的自证记录**（2026-12-08，本地 macOS arm64，`source ~/zcode-ref/r88-env.sh` 后 node 24.14.0；未跑 Windows 真机。原始日志在主检出 `out/cua-native-alignment/e2e-evidence/S0/fb9b63cb3…/host/` 下的各时间戳目录）：

- **接管时的首次回归**（未改任何文件）：两个测试文件 23 项里 22 项通过、1 项失败——`probe-win-capture-composite-concurrent.node-test.mjs` 的「S1 worker 逐路计时」用例，断言「相邻成功路间隔 ≥ 190 ms」而实测 100.6 ms，即第 5 条的夹具误报（`20261208-215836/regression.log`）。同一批里 `pnpm typecheck` 退出 0，`pnpm lint` 0 错误、711 警告。
- **先红**：六条反例用例写完、探针未改时 `node --test` 29 项里 23 项通过、6 项失败（`20261208-222249-red/regression-red.log`）：两条「越界优先」用例实际 `SKIPPED`、期望 `FAIL`；「两侧像素相同」缺 `visibleRect`；「场景记录缺失」实际 6 行硬检查、期望 3 行；「左边缘」实际面积 192、期望 96；「一致率舍入」没有未舍入值。改夹具后的两条次序用例不依赖探针改动，在这一轮已经通过。
- **后绿**：探针修改后 29 / 29（`20261208-222432-fix1/regression.log`）。
- **最终态**（`20261208-223304-gates/`，以 `results.json` 里带 `-final`、`-2`、`-4` 后缀的记录为准；同目录更早的 `w12-regression.log`、`package-test.log` 与带 `-2`、`-3` 后缀的记录是拆分测试文件时四处导入遗漏的中间态，如实保留，目录内的 `FINAL.md` 列明对应关系）：
  - `node --test` 三个测试文件：29 / 29（`popup` 13、`popup-review` 3、`concurrent` 13）。
  - `probe-win-capture-composite.mjs --selftest`：59 PASS / 0 FAIL、`SELFTEST OK`（接管前 48 项）。引用本探针的 5 个探针（`clipboard-multiformat`、`input-hook-association`、`surface-host-matrix`、`ghost-render`、`async-uia-postmessage`）`--selftest` 均 `SELFTEST OK`；`probe-matrix-win97.mjs` 没有自检入口（传 `--selftest` 报未知参数），它的 `--check-catalog` 通过（97 / 97 导出、515 用例）。
  - `tools/verify-win-alignment.mjs --static-only`：静态 6 / 6、`总结论: PASS`；`test/native-link-integrity.mjs`：OK。
  - 包的 `test` 脚本（`tsc -p tsconfig.json`、既有入口与 `node --test` 全清单）：105 项里 104 项通过、1 项失败，脚本退出 1。失败项是 `in-process-restoration.test.mjs` 的「restored assembly and logger match the two official 4.0.0 slices token for token」：它读本机 `/Applications/ZCode.app`（已是 4.1.2），与 4.0.0 的哈希不符，是 §13.8 第 7 条已记录的环境性失败，该文件不引用本轮改动的任何文件。
  - `pnpm typecheck` 退出 0；`pnpm lint` 0 错误、711 警告（与接管时数量相同）；`pnpm architecture:check --changed` violations 0 / new 0；四个测试相关文件 `oxfmt --check` 通过，`oxlint` 0 警告 0 错误。
- **独立复审**：返修后的定向复审结论是「可以收口（离线部分）」——五处返修逐项在真实代码路径上验证，未发现新的假绿或假红；提出的 3 项次要问题（第 2 条补全前置条件、补文末归档、证据目录注明中间态）已处理。
- **仍未执行**：Windows 真机。第 7 条的边界不变。

## 14. S1：Windows 验收工具链去假绿与 PE `align` 分轨契约（2026-12-09）

> 本节是 S1 第一轮的口径；档位名随基线版本走（当时 `align-4.0.0`，现为 `align-4.2.0`，见 §15），自检已由 §14.1 的可归因自检取代（下面的 8 类变异体是当时的最小集）。

1. **PE 门禁分轨（`tools/check-win-pe-baseline.mjs`）**：
   - 保留 `--strict` 承接既有 W17 21/23 项静态基线（CI `addon-parity` 既有的 `--strict` 双轨不降级、不自锁）。
   - 新增终局档位 `--stage=align-4.0.0`：在 `--strict` 基础上额外校验 ① 常规导入逐函数集合（对照官方同架构时须 0 仅官方 / 0 仅我方；自参照时校验必选导入函数集与禁用旧过渡符号）、② 导出目录内部名（`ax_native.node`）、③ 导出函数表（含 `napi_register_module_v1` 与 `node_api_module_get_api_version_v1`，且 `node_api_module_get_api_version_v1` 返回常量 `7`）、④ 节区基线（节名序列、禁止尾部异常填充、`.text` 非零校验）、⑤ 延迟导入表（仅 `node.exe` 且含必需 N-API 符号）。
   - 新增独立开关 `--require-signed`：校验 Authenticode 证书表存在且 PE 镜像摘要匹配；不带该开关时仅输出签名状态（`signed`/`unsigned`），不伪装已签也不误杀无证 CI 构建。
   - 新增 `--self-test`：基于入库或官方二进制在内存中构造 8 类变异体（M1 导出名篡改、M2 延迟导入名篡改、M3 尾部 64 KiB 追加、M4 `.text` 首 4 KiB 清零、M5/M8 `KERNEL32` 导入篡改、M6 arm64 导出名篡改、M7 `USER32` `SetThreadDpiAwarenessContext` 导入篡改与签名失配），断言 `--stage=align-4.0.0`（及 M7 配合 `--require-signed`）8/8 必红，并接入包 `test` 脚本。
2. **Fork / Broker 优雅退出与夹具隔离（`tools/e2e-fork-win.cjs`、`tools/win-broker-full-e2e.cjs`）**：
   - 拉起 Helper 改用 `stdio: ["ignore", "pipe", "pipe", "ipc"]`，关闭阶段通过 `child.send({ protocol, type: "shutdown" })` 发送控制帧，并断言自然退出 `code === 0`（取消 10 s SIGKILL 记「非致命」的假绿）。
   - `win-broker-full-e2e.cjs` 为官方与我方各自拉起独立记事本靶窗并在收尾仅清理自建进程，消除跨侧状态污染。
3. **Parity 与 Win97 去假绿**：
   - `native/reverse/parity-native.mjs` 拆分为双隔离进程分别加载官方与我方 addon；修复 `isTargetElevated(self)` 同义反复断言；不再静默跳过 `probeWindows` / `elementAtPoint`。
   - `native/reverse/parity-native-full.mjs` 去除静默 `SKIP` 与只调官方侧的单边兜底，清理仅限自建记事本 PID。
   - `tools/verify-win-alignment.mjs` 补齐 `evidenceProblem` 对未知 `kind` 的 fail-closed、`broker` 逐行核对与 `startup-compare` 覆盖门；`native/reverse/probe-matrix-win97.mjs` 保留 MATCH 原始值并收紧过宽掩码。
   - `.gitattributes` 增加 `packages/zcode-cua-helper/native/reverse/baseline/*.node -text -whitespace` 防止 Windows `autocrlf` 破坏官方参照二进制。

## 14.1 S1 返修：PE／Mach-O 门禁可归因化，Win97 与 parity 工具链去假绿（2026-12-09 施工，12-10 接回）

施工报告留档在 `out/cua-native-alignment/s1-rework/{A-win97,B-parity-native,C-mac-tooling}.md`（`out/` 不入库；报告里的行号是施工当时的位置）。在途提交 `275e1c01c`（分叉点 `d313c45bd`）以 `8cfbd4d8b` 接到已合并上游 v4.2.0 的 `64c7c9f0e` 上；台账 107 的「S1 至此收口」不成立——那是一个未经真机、CI 与独立复核的检查点，验证状态见本节末与 §15。

1. **PE 门禁的可归因自检（`tools/check-win-pe-selftest.mjs`、`tools/selftest-harness.mjs`）**：每个变异体声明 `mustFail`（必须因这处变异而失败的检查 id，`parse` 表示必须被解析器拒绝）。判通过要同时成立：`caught`（变异体被拦下，对照结论符合预期）、`attributed`（`mustFail` 每一项都在失败项里）、`baseClean`（同配置下未变异的底件通过 `mustFail` 的每一项——底件本来就红的检查不能用来给变异体定罪）、`detailOk`、`mustPass`。依赖本机才有的官方二进制的用例缺席时单列未执行、不计入通过；`CUA_REQUIRE_FULL_COVERAGE=1` 下缺席即失败。归因规则只在 `selftest-harness.mjs` 一份，PE 与 Mach-O 共用。
2. **真 Authenticode 校验（`tools/check-win-pe-authenticode.mjs`）**：只回答「证书表里的签名是否覆盖眼前这份 PE 映像的字节」——① 按标准口径复算映像摘要，与 `SpcIndirectDataContent` 里声明的摘要比对；② 已认证属性里的 `messageDigest` 必须等于 `SpcIndirectDataContent` 内容字节的摘要（这段声明不在签名覆盖范围内，少了这一步可以直接改声明去迎合被改过的映像）；③ 用 PKCS#7 内嵌的签名者证书公钥验算「签名值 对 已认证属性」。不做的事在结果里如实列为 `notChecked`：证书链到受信任根的信任、吊销、时间戳与有效期。`--require-signed` 只接受这三步齐全的结论；不带该开关只把状态写进报告。
3. **官方参照契约（`tools/check-win-pe-contract.mjs`、`native/reverse/baseline/official-4.2.0-win-{x64,arm64}.contract.json`）**：把从官方二进制解析出的事实落成可入库的 JSON——机器类型、导出、节区名字与权限位、常规与延迟导入的逐 DLL 函数集、具名 Worker、36 条 `expects` 的在场性、证书表身份；不收节大小（体积归因是 S2a 的独立口径）。契约不是第二份真相：有官方二进制的环境每次运行都做「契约 ≡ 二进制」逐字段核对，不一致即门禁失败；信任锚是 `source.sha256` 与生成器的确定性。官方 arm64 件不在仓内，CI 的 arm64 交叉轨靠契约跑同一套比对。
4. **解析 fail-closed（`tools/check-win-pe-baseline.mjs`）**：导入／导出／延迟导入目录以目录大小为遍历上限，没有终止项即抛错；名字或数据的 RVA 落在节外、`dlattrRva` 未置位的旧式 VA 形态延迟导入描述符、目录大小为 0，一律拒绝。阶段需求表与官方形态常量在 `tools/check-win-pe-stage-tables.mjs`（2026-12-10 从主文件原样拆出，只为守住 lint 的 `max-lines`；拆分前后门禁与自检的输出逐字节相同）。
5. **档位与现状（`--stage=align-4.2.0`，2026-12-10 对官方 4.2.0 实测）**：
   - 自检：PE 门禁 20/20（变异体 17 个被归因拦截：导出名、延迟导入名、尾部 64 KiB 追加、证书表后追加、`.text` 首 4 KiB 清零、`KERNEL32`／`USER32` 导入篡改、arm64 导出名、剥签名、改写摘要声明、节权限位、加节、契约篡改、三类畸形目录；对照 3 个结论符合预期）。
   - 我方入库件（x64 `2676e95a…` 774,144 B、arm64 `f307158c…` 894,976 B）：`--strict` 对照官方件（带 `--official`）两架构都是 23/23 PASS（12 DLL、22 Worker、36 条 `expects`、契约字符串 69/69 与 7/7，另含 `official.regular-dlls`、`official.workers` 两项）；CI 原样命令不带 `--official`，两架构都是 21/21；`align-4.2.0` 两架构都是 33/37，恰好红 4 项——`align.export-dll-name`（导出目录内部名 `ax_native_win.node` 对官方 `ax_native.node`）、`align.napi-version`（`node_api_module_get_api_version_v1` 返回 9，官方 7）、`align.regular-import-exact`（逐函数集合总数相同——x64 245、arm64 237——但各差 7 项：仅官方有 `kernel32.dll!K32GetModuleFileNameExW`、`user32.dll!SetThreadDpiAwarenessContext` 与 `oleaut32.dll` 的序号 2／23／24／26／411，仅我方有 `kernel32.dll!FormatMessageW`／`GetModuleHandleA`／`InitOnceBeginInitialize`／`InitOnceComplete` 与 `oleaut32.dll` 的序号 4／8／25）、`align.export-dir-size`（140 对 136）。其余逐项相等：导出符号、延迟导入 54/54、7 个节的名字与权限位、22 个 Worker。
   - 官方 4.2.0 两架构自参照 `align-4.2.0 --require-signed`：38/38，`Authenticode valid（sha256，证书表 12184 B）`。
   - 这 4 项红是 W10–W17 既有的受控差异与未闭合项，属 S2a 范围；重钉基线不改变它们，也不因重钉而写成通过。
6. **Win97 探针与统一验收器（A1–A8；`native/reverse/probe-matrix-win97.mjs`、`win97-observations.mjs`、`win97-w10-cases.mjs`、`parity/win-parity-engine.mjs`、`tools/verify-win-alignment.mjs`）**：
   - A1 窗口归属判据由 27 键缩为 `producer_id`、`window_generation`；两侧共享窗口的 PID、HWND、标题、应用归属、几何、焦点、目标进程创建时间与场景输入归属改为逐值判。只归一合法 ref 的地址与代数；每步记录实际生效的掩码（路径、依据、两侧原值；Buffer 以字节数与 SHA-256 表示），验收器从明细独立计数并与汇总核对，严格模式把掩码计为覆盖缺口。
   - A2 六个形态类导出（显示器、应用列表、抓窗等）逐值比较并做同侧不变量检查；`shapeOnlyBuffer` 比实际字节数，同长度保留两侧 SHA-256，内容未逐字节判定计缺口。
   - A3 W10 新增 16 条用例（12 个导出各有 `W10-fixture` 用例，用记事本与资源管理器的真实 PID、HWND 与元素 ref）；前台切换、应用启动、防抢焦三类副作用用例各用新宿主，顺序固定为 `preventActivation → isFocusStealPrevented === true → reenableActivation → isFocusStealPrevented === false`。目录由 97／515／944 增至 **97／531／980**（导出／用例／调用步）。
   - A4 用例期望对实际两侧分别执行并落盘 `expect.official/rebuilt.pass`；两侧同错也判 DIFF，未执行的一侧记 `pass: null`。新目录 958／980 步受期望覆盖。
   - A5 MATCH、DIFF、SKIPPED 都落盘带类型标签的双侧原值；单份值或异常的 JSON 超过 4096 字节时只存完整负载的 SHA-256、字节数与前 256 字节（Base64）。
   - A6 统一验收证据门：11 个已知 `kind` 逐一要求真实明细（启动态至少 30 个实测相等键、parity 57／39 条且保留 SKIP、矩阵从双侧 JSON 取真实格数、Broker 23 条明细逐条核对、fork 只接受 `__E2E_JSON__` 的 `pass:true` 与数值 `exitCode === 0`、会话号不可证明为交互桌面时预检失败、静态重跑拒绝覆盖首次证据），未知 `kind` 按无证据返回原因。
   - A7 任一步跳过即该用例不记 MATCH；`--require-full-coverage`／`CUA_REQUIRE_FULL_COVERAGE=1` 下非零退出，`--no-fail` 显著打印「结果不阻断」。
7. **parity／broker／fork（B1–B8；`native/reverse/parity-native{,-full,-matrix}.mjs`、`parity/win-parity-isolated-{results,worker,helper}.*`、`tools/win-broker-full-e2e.cjs`、`tools/e2e-fork-win.cjs`）**：
   - B1 `parity-native.mjs` 不再在宿主进程里同时加载两份 addon：官方与我方各由独立 worker 加载一次；缺参照物、显式路径失效都不回退并以非零退出。
   - B2 布尔值同型不同值也判错，双方同错亦失败（`isTargetElevated` 不再是同义反复）。B3 缺夹具显式入表而不是静默通过，严格模式下非零退出（2026-12-12 更正，台账 114 返修：只有双侧都缺才是 SKIP；只有一侧缺判 DIFF——CI 的能力套件按默认模式运行、SKIP 不计退出码，单侧缺会让功能回归过门）。`elementAtPoint(10,10)` 的「结果种类」整体比较（2026-12-12，台账 114 第二轮返修：结局分 `null`／`undefined`／带 `axError` 键的错误封套／元素，错误封套与空值整体深比较；上一轮只比错误码字符串，缺 `ok`、错误码类型不同、`null` 对 `undefined` 都会落进 SKIP）。用例直接调用比较函数 `sameElementOutcome`。
   - B4 写路径的跳过入表、去掉单侧兜底、只接受自建 PID 的窗口。B5 矩阵按探针声明解析目录，零格、漏格、双缺失均非零；`listApplications` 的投影严格恒等，不设豁免（2026-12-12，台账 114 第二轮返修：上一轮加的 runner 噪声豁免会把条目从两侧都摘掉再比，我方漏枚举 runner 进程或同一进程字段不同都会放行）；`DIFF` 行带明细，明细只描述形状、不输出原值，多出的 runner 进程条目标注出来便于归因。
   - B6 broker E2E：官方侧不得回退成我方件；逐侧启动独立靶窗并只清理自建进程；23 个方法按固定清单比较错误码、结果键与稳定值，同一空成功封套不能冒充认证、靶窗采集或写后回读。
   - B7 fork 与 broker 的 shutdown 只认 IPC 控制证据并要求自然退出码 0；IPC 发包异常、早退、信号终止都不记通过。
8. **验证状态（2026-12-10，重钉之后）**：Helper 包 `pnpm test` 232/232、0 跳过，其中 `s1-pe-tools` 13、`s1-macho-tools` 9、`s1-parity-native-tools` 17、`s1-win97-probe` 11、`s1-win97-verifier` 10、`s1-coverage-dual-mode` 14、`s1-gates-and-parity` 4；引擎包 `official-reference` 22、`parity-engine-js` 14、`s1-tools-parity` 13；`verify-win-alignment.mjs --static-only` 6/6 PASS。
9. **Windows 11 VM 冒烟（2026-12-10，Parallels「Windows 11」ARM64，交互会话，对官方 4.2.0；证据 `out/cua-native-alignment/e2e-evidence/cua-repin-420/win11/`，不入库）**：暂存 1132 个文件、清单哈希 0 差；验的是入库件（x64 `2676e95a…`、arm64 `f307158c…`）。x64 腿的宿主是官方 4.2.0 x64 `ZCode.exe`（sha256 `e03e6fe0…2af`），arm64 腿的宿主是 VM 里已装的官方 4.0.0.10870 arm64 `ZCode.exe`（sha256 `cbd6a0e3…a12d`；VM 里没有装 4.2.0 的 arm64 版），两者都是 Electron 44.7.0／node 24.21.0／modules 149／napi 10。两架构结果相同：`check-ax-native-interface.mjs` 导出面 97 项（预期 97）、源码 `native.*` 调用点 128 个名字全部可解析；`parity-native.mjs` 58 MATCH／0 DIFF／0 SKIP；`parity-native-matrix.mjs` 123 格、目录 123 格、结构差异 0；`e2e-fork-win.cjs` 默认与 `--ghost-flags` 都是 `pass:true`、退出码 0、自然退出；`--strict` 21/21；`align-4.2.0` 33/37，红的是第 5 条的同 4 项。跑完清理：无遗留计划任务、无暂存目录进程；清理后复查显示为 5120x2880（运行前的值没有落盘，不写「前后不变」）。
   **仍未执行**：A3 的 W10 新用例、A1 强化后的掩码、broker 与 Win97 探针的行为路径（B6 与探针本体）、services 的三份 Windows 测试、CI 现编产物的 97 导出门——以推送后的 CI 与后续真机批为准。
10. **CI 的 `addon-parity` x64 轨第 15–18 步在 Windows 上的口径（2026-12-12，台账 114 及其返修；与第 11 条冲突处以第 11 条为准）**：
   - 第 15 步（Helper 包 `test` 脚本）：Windows 上允许的显式跳过只有两类——macOS 专属用例，与缺参照的断言（macOS、arm64、官方 `server.js`）；`parity-idle-watch.test.mjs` 里真读 `ioreg` 的时序用例在非 macOS 平台用 `t.skip` 显式跳过（Windows 没有 `ioreg`），「读进行期间事件循环不被堵」另有一条注入可控异步读的用例，两个平台都执行。跳过是覆盖缺口，不是通过。
   - 第 16 步（services 的三份测试）：符号链接建不出来时只有权限类错误（`EPERM`／`EACCES`）与文件系统不支持（`ENOTSUP`／`UNKNOWN`）才跳过，其它错误让用例失败。
   - 第 17 步（`parity-native.mjs`，默认模式）：默认目录 59 项（UIPI high 61、medium 60；CI 步骤显示名里的「read-only suite (57 checks)」是旧名，套件里有剪贴板写入与恢复）。只有一侧取不到夹具判 `DIFF`；`listApplications()` 不是数组（UIA 未就绪或会话没有可用桌面）时明确报错、非零退出；`(1280, 700)` 固定坐标的回读取不到元素仍判 `DIFF`。
   - 第 18 步（`parity-native-matrix.mjs`）：两侧都取不到光标位置（`GetCursorPos` 都失败）仍判 `DIFF`——会话没有可用桌面时整步没有可观测对象，不记成通过或跳过；`DIFF` 行带明细以便归因。
   - hosted runner 上的结果以 CI 为准；Windows 11 ARM64 虚拟机（第 9 条）是另一处真实桌面的证据，被测的是入库件。
11. **第二轮返修的口径（2026-12-12，台账 114；第二次独立复核之后；用户裁定「全部按照对齐 zcode 实现进行，保证对齐 zcode 的实现」）**：
   - 第 17 步（`parity-native.mjs`）：`elementAtPoint(10,10)` 的「结果种类」整体比较——结局分 `null`／`undefined`／带 `axError` 键的错误封套／元素四种，错误封套与空值整体深比较。`cursorPoint()` 两侧都没返回坐标时明确报错、非零退出，只有一侧没返回判 `DIFF`；`listApplications()` 同样处理（两侧都是 `null` 是环境，明确报错；只有一侧不是数组，两行都记 `DIFF`）。既有的 W6 豁免（单侧的 runner 进程条目）判定不动，但放行时打印一行说明，不再静默。目录仍是 59 项。
   - 第 18 步（`parity-native-matrix.mjs`）：`listApplications` 的投影严格恒等，不设任何豁免——单侧出现的条目就是差异。runner 自身的辅助进程在两次串行探测之间进出会判 `DIFF`，明细里把多出的条目标成「runner 进程」便于归因；`CI_RUNNER_NOISE_PATTERN` 在矩阵里只用于这条标注。取舍：重探放行会掩盖间歇性差异，单侧豁免会放过稳定漏枚举，都做不到保证对齐。
   - 第二轮返修新写与改写的 `DIFF` 明细与异常信息只描述形状（类型、键名、错误码、条数、字符串长度、PID）；正常形状的返回值里，剪贴板文本、元素值、窗口标题、可执行路径不进日志。**范围（第三次独立复核第 5 条更正，原写「不进日志」写宽了）**：`describeShape` 对 `error`／`axError` 两个键给原值（截 80 个字符），畸形返回能把任意字符串带进日志；第 17 步没改的既有整值诊断（非法调用的返回值、光标返回对象、bogus AX 返回值、回环 role、透传的异常消息）仍可能输出原值；参照物缺失时，两个入口的外层错误日志（`parity-native.mjs` 与 `parity-native-matrix.mjs` 的 `main`）会把异常消息连同文件路径打出来。这几处留待第三轮返修。
   - 第 16 步：`isSymlinkHostLimit` 只认 `EPERM`／`EACCES`／`ENOTSUP`，`UNKNOWN` 不再算宿主限制；`windowsCuaPackaging.node-test.mjs` 两处「解析到同一个目录」的断言两侧都取物理路径。
   - 第 19、20 步（`e2e-fork-win.cjs`）：探测结果是「非交互」而 `list_applications` 返回了数组时判失败（官方语义是 fail-closed 拒绝）。会话契约收进纯函数 `assertListApplicationsSessionContract`，调用只要没抛异常，返回值就必须过它；「已按非交互拒绝」用显式的布尔量标记，不用 `apps === undefined`。
   - 用例：能力套件的检查逻辑由用例用桩 API 整套驱动（`compare` 导出），不再只靠源码匹配；矩阵用例按严格口径重写，并断言明细里不出现原值。
12. **第三轮返修的口径（2026-12-12，台账 114；第三次独立复核之后；与第 10、11 条冲突处以本条为准）**：第三次独立复审判了 4 条 blocking，根因是同一个——第 17、18 步比的是返回值的投影，不是返回值本身（`parity-native.mjs` 文件头的原话是「结构全等；动态值容差」），前两轮都是被点名哪条就堵哪条。本轮按用户 2026-12-12 的裁定「全部按照对齐 zcode 实现进行，保证对齐 zcode 的实现」，把两个工具的比较口径整体换掉。第三轮做不做曾向用户请裁定、未获答复：施工方按该裁定先行施工，全部是不推送的本地提交，独立复核通过之前不推送。
    - **比较口径（第 17、18 步共用，`parity/win-parity-isolated-results.mjs` 单一出处）**：每次调用比的是官方与我方**返回值本身**——归一之后按同一套规则整体序列化，逐字相等才是 `MATCH`。序列化覆盖 worker 通道（`serialization: "advanced"`，结构化克隆）能送达的每一种类型：键按出现顺序（键序算差）；`undefined` 与缺键、`-0` 与 `0`、`NaN` 与 `null`、数组空位与 `undefined` 各自分开；`Buffer`、类型化数组、`DataView`、`ArrayBuffer` 按类型名与每一个字节；`Date` 按时间值；`Map`、`Set` 按条目与顺序；`RegExp` 按来源与标志；`Error` 按种类、文案与自有可枚举属性；其余对象按自有可枚举属性（取值器不执行，不可枚举属性与 `Symbol` 键不参与）。唯一的归一是元素 `ref` 的 generation 计数与 `ptr` 地址：ref 的格式是 `rt:<属主进程 pid>:<运行时 ID>:generation:<n>`，`GetRuntimeId` 失败时降级为 `ptr:<属主进程 pid>:<指针>:generation:<n>`（`src/win/ax_win_uia.cc` 的 `ElementHostKey`／`ElementToJs`）；pid 是元素属主进程的，两侧看同一个桌面时相同，不归一；归一的只有结尾的 `:generation:<数字>`，以及 `ptr:<数字>:` 之后到下一个冒号的那一段。结构化克隆把这些类型原样送达是 2026-12-12 实测的（`Buffer` 送达后仍是 `Buffer`）。依据：只量不改的批次 r117 在三种宿主上取到的官方与重建件原始返回值（矩阵 123 格加补充探针 25 个调用）逐字节相同，键序也相同，所以「键序算差」在真桌面上不是误红面。
    - **撤掉的容忍点**：`cursorPoint` 的 ±80 像素；`displays` 的缩放容差 0.01 与边界取整；W6（第 17 步对单侧 runner 进程条目的豁免）；W5（`screenCaptureProbeWindows` 的 1 个对称瞬态差）；`listApplications` 的键集合与 `pid:bundle_id` 集合比较；矩阵的 `appProjection`（只比 `pid`、`bundle_id`、`aumid` 与键名）与 `compareWindowLists`（只比 4 个字段与键名）；`screenCaptureProbeWindows` 只比首个窗口的键集合；`elementAtPoint(10,10)` 的夹具行只比键名、`role`、`bounds` 与 `ref` 形态；参数校验行两侧都不抛异常时不比返回值；`cancelPendingInputHolds` 把非整数换成占位符。`CI_RUNNER_NOISE_PATTERN` 在两步里都只用于给差异明细里的 PID 加「runner 进程」标注，不参与判定。
    - **保留的期望值与形态断言（比相等更严）**：`isTargetElevated` 各行两侧都必须等于该模式的期望布尔值；第 17 步的 `applicationInfo(self)`、`captureApp(invalid)` 必须是 `null`；矩阵里目录只给非法实参的 `listWindows`、`activateApplication`、`activateApplicationByAumid`、`applicationIconPngAsync`、`captureApp`、`isTargetElevated` 各格仍钉住期望值，`cursorPoint` 必须是有限的坐标、`listApplications` 是 `null` 或每一项都是应用条目、`screenCaptureProbeWindows` 每一项都是探针窗口、`readClipboardTextAsync` 的封套键与类型、`elementAtPoint` 的元素形态与错误码（`invalid_target` 或 `ax_unavailable`）这几条形态断言也保留。矩阵这一步的比较对象是探针写下的文本：`undefined` 写成 `undefined`，按原样比；顶层 `Buffer` 探针只记字节数（`Buffer(<n>)`），内容无从比较，这种格一律判 `DIFF`（原先字节数相同就过门；批次 r117 留档的 60 份原始探针报告里没有一格返回 `Buffer`，真出现了就把探针格式补上，不是放行）；嵌在对象里的 `Buffer` 经 `JSON.stringify` 带全字节，逐字节比；JSON 写不下的值（`NaN`、`-0`、对象里值为 `undefined` 的键）在探针里就已经被抹平，这是探针格式的既有边界，本轮不改；带期望值断言的导出不接受写不成 JSON 的返回值。
    - **用例文件**：工具自身的纯函数与源码约定留在 `test/s1-parity-native-tools.node-test.mjs`；用桩 API 驱动整套能力套件的用例（`compare` 导出）与两个工具共用的整体序列化的类型覆盖用例在 `test/s1-parity-native-suite.node-test.mjs`（原文件超过 lint 的 `max-lines` 800 行上限，拆文件而不是调上限或加豁免），已登记进 Helper 包的 `test` 脚本。
    - **剪贴板往返两行（第 17 步）**：除了原有的「`ok === true` 加往返文本逐字相等」，两侧同一个调用的返回值也整体比较——写的返回值两侧比；读的结果两次读到的文本本来就不同，只比封套的其余字段。此前这两行只看 `ok === true`，我方多返回一个键、或带着 `ok: true` 的同时多出 `error` 都能过门。行数不变。
    - **第 17 步的目录（`READ_ONLY_CATALOG_SIZE`：默认 52 项，UIPI high 54、medium 53）**：导出面 2；参数校验 18；只读能力 11（`isTrusted` 到 `cancelPendingInputHolds`）；`isTargetElevated` 默认 2 行（high 4、medium 3）；`displays`、`cursorPoint`、`listApplications`、`listWindows`、`screenCaptureProbeWindows` 各 1；`applicationInfo(self)` 1；bogus AX 路径 5；`elementAtPoint(10,10)` 的「结果种类」1 加整体比较 1；剪贴板往返 2；`captureApp(invalid)` 与 `preventActivation toggle` 各 1；`readElement` 回环 2。比第二轮返修少 7 行：`listApplications` 2 行并成 1 行，`displays` 2 行并成 1 行，`screenCaptureProbeWindows` 3 行并成 1 行，`elementAtPoint(10,10)` 的 4 条夹具行并成 1 行。CI 步骤显示名里的「57 checks」是旧名，不改。
    - **两侧都没有可观测对象（会话没有可用桌面）**：`cursorPoint()` 两侧都是 `null`、`listApplications()` 两侧都是 `null`，维持明确报错、非零退出；只有一侧是 `null` 判 `DIFF`。列表类返回（`displays()`、`listApplications()`、`listWindows()`、`screenCaptureProbeWindows()`）两侧都是空数组时，这一行记 `SKIP`——没有可观测对象，是覆盖缺口，不是通过，也不报错；只有一侧是空数组判 `DIFF`。依据：Windows 虚拟机的桌面上 `listWindows()` 两侧都返回空数组（批次 r117 的补充探针报告、r116 的第 17 步），空对空既不能记成 `MATCH`，也不是环境故障。
    - **差异明细与报错只给字段路径与形状**：`DIFF` 行给出两侧不同的字段路径（应用列表与窗口列表按 `pid`／`windowId` 对齐后，给「仅官方」「仅我方」与字段不同的条目；同一 `pid` 两侧行字段不同时不再附带「可能是进程进出」的提示）。数字与布尔给原值（PID、坐标、边界、条数）；字符串只给长度；只有 `error`／`axError` 键下形如错误码的值（小写字母、数字、下划线，不超过 48 个字符——原生源码里的错误码都是这个形态）给原值。残留：畸形返回把一个这种形态的字符串放进这两个键时，它会原样进日志。入口的报错：参照物缺失不再把路径写进异常消息；两个条目按顺序探测（官方参照物在前），都缺失时先报官方参照物——原先两个条目并发探测，报出的是先落定的那一条，随竞争时序变化；worker 的启动或通信错误只报种类与文案长度；两个入口的外层 `catch` 原样打印的只有工具自己的结论性报错，其它异常只打印种类与文案长度（本地排查时设 `CUA_PARITY_LOG_RAW_ERROR=1` 打印原文）。
    - **第 19、20 步（`e2e-fork-win.cjs`）**：会话探测的结果（`true`／`false`／失败）先打进日志；探测失败即判失败，不再按交互口径放行。探测是「非交互」时，`list_applications` 必须以官方文案拒绝——异常的 `message` 逐字等于 `list_applications: ` 加 `FAIL_CLOSED_REASON`（取自与被 fork 的 Helper 同一份 `dist/windows-helper.js` 里的声明，不在工具里另抄一份；`callBrokerMethod` 只把 `message` 交给调用方，错误码在那一步已被丢弃，所以能核对的只有文案）；探测是「交互」时必须返回数组、不得抛异常。
    - **ioreg 用例（`parity-idle-watch.test.mjs`）**：补一条确定性的对照用例，两个平台都执行、不靠耗时。把 `child_process` 的 `execFile` 与 `execFileSync` 换成桩之后另加载一份 `parity-engine.mjs`，直接看默认执行器调的是哪一个：现在的实现把读交给异步的 `execFile`，调用返回时还没有结果，也不碰同步接口；对照实现「同步读再多包一层 `await`」在微任务断言里与异步实现分不出来（`marker` 先），但同步接口被调到、结果在调用返回时已有。这条用例守住的是「默认执行器走异步接口」，微任务那条守住的是「默认执行器确实被调用，并且调用返回时 Promise 还没有落定」；「同步读再多包一层 `await`」不在微任务断言的覆盖范围内，由这条对照用例覆盖。
    - **误红面（有意接受）**：两次探测之间桌面自己变了（runner 辅助进程进出、前台窗口或标题变化、鼠标移动、提示窗出现或消失），第 17、18 步都会判 `DIFF`；明细把多出的条目标成 runner 进程便于归因，重跑作业。不加重探放行，它会掩盖间歇性差异。
    - **验证状态**：施工后出具，记在台账 114 的「第三轮返修」里；本条不预支。
    - **第四次独立复核更正（2026-12-12；复核判须返修；用户随后裁定「剩下的任务你自己完成」，口径按第 13 条返修，逐条见台账 114）**：本条有两处写错。(1)「序列化覆盖 worker 通道能送达的每一种类型」与实现不符——装箱数值、数组上的自有属性、`Error` 的 `cause` 仍会被写成相等，循环对象会抛 `RangeError`；`ref` 归一会让畸形的 `ref` 与合法的 `ref` 碰撞。(2) 把 `listWindows()` 两侧都是空数组当成「没有可观测对象」的依据是错的：`ListWindows` 在参数不是 number 时直接返回空数组（`src/win/ax_win_module.cc`），第 17 步调用的是无参形式，空数组是缺 PID 实参的结果。本条的口径（只比相等、撤掉形态断言；列表空对空记 SKIP；探针格式的边界「本轮不改」）经第四次复核判定不成立，**在第 13 条落地并经独立复核通过之前，不得据本条认为第 17、18 步已经对齐**。
13. **第四轮返修的口径（2026-12-12，台账 114；第四次独立复核之后；与第 10–12 条冲突处以本条为准）**：第四次复核查出第 12 条把「比返回值本身」做成了「只比相等」——撤容差的时候把原先能拦「两侧同错」的形态断言一并撤了；序列化与归一对 worker 通道能送达的值覆盖不全，归一占位符会与原始值碰撞；矩阵探针的 JSON 编码抹平差异。本轮的规则：
    - **等值与形态同时检查**：第 17 步的每一行、第 18 步的每一格，既要求两侧返回值相等（`sameReturn`），又要求两侧的返回值**各自**满足这一行／格的形态或期望值断言——两侧同错判 `DIFF`，不因为相等而放过。相等的判定不变：只比返回值本身，没有容差。形态与期望值断言（两侧各自都要过）：`cursorPoint` 是两个有限数字的坐标对象；`displays` 是数组，每一项的 `id` 是整数、`bounds` 是 4 个有限数字、`main` 是布尔、`scale_factor` 是有限的正数；`screenCaptureProbeWindows` 是数组，每一项是探针窗口（`windowId` 是正整数、`ownerPid` 是整数、`layer` 是整数、`ownerActive` 与 `acceptsLeftMouseDown` 与 `onScreen` 是布尔、`title` 是字符串或 `null`、`bounds` 是 4 个有限数字），`windowId` 在数组内不重复；`listWindows` 是数组，每一项是窗口对象（字段按 `src/win/surface_menu_win.cc` 的 `BuildWindowObject`），`window_id` 在数组内不重复；`listApplications` 每一项是应用条目；`elementAtPoint` 或者是元素（`ref` 是合法引用、`role` 是字符串、`bounds` 是 4 个有限数字、`enabled`／`focused`／`editable` 是布尔、`actions` 是字符串数组），或者是错误封套（`ok` 是 `false`、`axError` 是 `invalid_target` 或 `ax_unavailable`）；`isTargetElevated` 等于该模式的期望布尔值；`preventActivation()` 返回 `false`、`reenableActivation()` 返回 `true`、`isFocusStealPrevented()` 三次都返回 `false`（官方语义，`src/win/input_hook_win.cc`）。
    - **穷尽序列化**（`canonical`，两个工具共用）：每一种值都有确定的序列化——原始值（`-0`、`NaN`、`bigint`、`undefined` 与缺键各自分开）；装箱的原始值按类型与内部值；数组按下标（空位单独记）并包含其它自有属性；`Buffer`、类型化数组、`DataView`、`ArrayBuffer` 按类型名与每一个字节；`Date` 按时间值；`Map`、`Set` 按条目与顺序；`RegExp` 按来源与标志；`Error` 按 `name`、`message`、`cause`、`errors` 与自有属性；其它对象按**全部自有属性**（含不可枚举的与 `Symbol` 键；取值器不执行，只记「是取值器」）；原型不是 `Object.prototype` 的记构造名；循环引用按回引记号处理，不抛异常；不能经结构化克隆送达的值（函数、`Symbol` 值、`Promise`）只记类型。**证明方式**：用例对每一种可克隆的类型各给「应相等」与「应不等」的样本，并把「应不等」的每一对经与 worker 相同的 `serialization: "advanced"` 通道往返之后再比——通道能送达的差异都必须判不等。
    - **ref 归一**：只有匹配合法格式的 `ref`（`rt:<数字>:<数字(-数字)…>:generation:<数字>`，或 `ptr:<数字>:<十六进制>:generation:<数字>`）才归一——代次与指针段换成带内部标记的结构，任何原始字符串、普通对象都不可能与之相等；不合法的 `ref` 原样参与比较，并由元素形态断言判 `DIFF`。
    - **矩阵探针的无损编码**：`probe-matrix.mjs` 把返回值写成带类型标记的编码（上一段列的各项都保留：`undefined` 与缺键、`NaN`、`-0`、`Buffer`、数组空位与自定义属性、键序……），第 18 步解码后用同一个 `sameReturn` 比较。留档的 r117、r118 原始报告是旧编码，只作存档。
    - **报错与明细只给形状**：`DIFF` 明细、异常输出、各行的说明里不出现返回值的原文（包括 UIPI 行、激活切换行；矩阵里两侧不同的非 JSON 文本只给长度与形状）；工具自己的结论性报错用内部标记识别（不看 `name`），其它异常只报种类与文案长度，种类只认白名单里的名字；worker 的 `send` 回调与 `error` 事件同样经 `describeError`。
    - **另外四处**：(1) 第 17 步的 `listWindows` 带合法 PID 调用——PID 取自 `listApplications()` 里 `window_id > 0` 的第一个条目，两侧用同一个 PID；取不到这样的条目时这一行记 `SKIP`。(2) 空列表记 `SKIP` 的含义收窄为「两侧都没有返回可比较的条目」，是覆盖缺口，不对原因作解释（`ListWindows` 在参数不是 number 时本来就返回空数组）。(3) `readElement` 回环两行：回读的结果必须是与原元素同一形态的元素（不是错误封套），并且两侧回读结果整体比较；激活切换一行：两个调用的返回值与三次状态查询既两侧整体比较，又满足上面的期望值。(4) fork E2E 的会话探测：探测脚本输出 `JSON.stringify({ type: typeof v, value: v })`，只有 `type` 是 `"boolean"` 才算探测成功，其它一律按探测失败处理。
    - **验证状态**：施工后出具，记在台账 114 的「第四轮返修」里；本条不预支。
14. **第 13 条落地时的补充口径（2026-12-12，台账 114 第四轮返修；施工方集成时的自查、包内全量测试与提交前的变异检查补全；与第 13 条冲突处以本条为准）**。第 13 条定的是规则，这一条记落地时查出的缺口与补严，都是「规则本来就有、实现或用例没钉住」的：
    - **第 18 步的逐格期望表**（`parity-native-matrix.mjs` 的 `cellExpectations`）：第 13 条的「等值＋形态」在第 18 步落地时只做到「返回时形态像、抛出时是 `Error`」——该抛 `TypeError` 的格两侧都返回 `false`、该返回 `false` 的格两侧都抛、动作导出两侧都返回别的错误码，都能过门。现在目录里的 123 格（49 个导出）**逐格钉死**，依据是 `src/win/` 各导出「启动态门禁 → 实参校验 → 执行」的顺序：每一格要么**必须抛出 `TypeError`**（实参形态不符），要么**必须返回值并满足期望**。期望分两类：钉死的值（`false`、`true`、`null`、空数组、AX 失败封套 `{ok:false, axError:…}`、截屏失败封套 `{ok:false, error:"invalid_target"}`）按键集合与值相等——不看键序，多出键、值为 `undefined`、换成别的错误码、`null` 原型的对象都不等；可观测对象（光标、显示器、应用列表、`elementAtPoint[1,2]`、抓窗列表）按形态断言，并且**不接受 `null` 与空列表**（没有可比较的对象）。
    - **期望按就绪状态分支，UIA 就绪是前提**：期望取自**同一份报告**的两个健康探针格——`probeAccessibilityStatus` 的 `ok` 定义这一侧的 UIA 是否就绪（`IsUiaReady()`），`isInteractiveSession` 定义启动态；取不到时依赖它的格一律判不满足。三个健康探针格（`isTrusted`、`probeAccessibility`、`probeAccessibilityStatus`）**要求 UIA 就绪**：未就绪时门禁在前、AX 面没有执行，各格只是返回未就绪的值，没有可比较的对象；**包在就绪分支里的格**（AX 类返回 `null` 或 `api_disabled` 封套，输入类返回 `false`，`listWindows` 返回 `null`）按源码接受未就绪时的返回值，归因落在就绪状态上；**可观测对象格不在其列**（`cursorPoint`、`displays`、`listApplications`、`screenCaptureProbeWindows`、`elementAtPoint[1,2]`）——未就绪时它们返回的 `null` 或空列表同样判「期望不满足」，没有可比较的对象，与上一段「不接受 `null` 与空列表」一致。（2026-12-12 更正，台账 114 第五次独立复核的 minor 第 2 条：原写「其余格按源码接受未就绪时的返回值」，把可观测对象格也包含进去了，写宽了；门禁行为不变。）依据：main 上最近一次 x64 parity 作业成功的运行 48436720342（`64c7c9f0e`）第 17 步 57/57，`elementAtPoint keys/role/bounds/ref-format`、`readElement round-trip (orig)/(rest)`、`probeWindows element keys` 都是 `MATCH`，即 hosted runner 上两侧 UIA 就绪（留档 `out/cua-repin-420/plugins-420/unify/ci-runs-580/`，不入库）。期望表与目录逐格对齐，对不上（目录有而表没有的导出、调用形态数不相等）就拒绝比较，起探针之前先核对。
    - **目录顺序带来的三个结果**（写进表里，免得当成差异）：`cancelPendingInputHolds` 置位的 `cancel_all` 与 WGC 取消标志是粘滞的，排在它后面的 `isScreenCaptureSupported` 因此是 `false`、`screenCaptureStatus` 是 `"unknown"`（启动失败时 `"denied"`）、`clickAtPoint` 的末形态是 `false`。`listWindows` 在就绪时对非 number 实参返回空数组，这一格钉空数组。
    - **第 17 步**：18 行参数校验两侧都**必须抛出 `TypeError`**（此前只要求两侧结果相等）；四个 bogus AX 行用形态合法的实参调用（如 `selectText("bogus-ref", 0, 1)`），钉 `{ok:false, axError:"invalid_element"}`，`readElement("bogus-ref")` 钉 `null`；剪贴板两行按源码的封套形态断言（读：`{ok:true, text}` 或 `{ok:false, error}`，写：`{ok:true}` 或 `{ok:false, error}`，键集合不符即形态不满足）。
    - **编码的细节**（补充第 13 条「矩阵探针的无损编码」）：解码失败的格直接判 `DIFF`，两侧相同也判——探针编码时留下的失败标记（原生返回值里不该出现的函数、`Symbol` 值、`Promise`、`WeakMap`／`WeakSet`，或编码、解码本身失败）与被改动过的编码都算；`byteOffset` 不进编码（不参与相等判定）；报告顶层必须带 `$encoding = "parity-value-v1"`，没有就拒绝比较并点明哪一侧。**校验在两条生产路径共用的比较入口里**（`compareMatrixReports`）：本工具的 `main`，与统一验收器自己跑探针、读落盘 JSON 后直接调的那条路。此前只在 `main` 读文件处校验，验收器那条路绕得过——标记键被当成「未声明的导出」，旧编码的报告被当成普通字符串去比。
    - **整体比较与明细的补严**（补充第 13 条「穷尽序列化」）：`sameReturn` 任一侧序列化失败即判不等；`null` 原型不等于普通对象；视图记号固定以 `View` 开头、类型名放在里面（类型名直接当记号头会与别的类型撞名）；错误封套的键恰为 `ok`、`axError`；差异明细的归因——键的有无也算字段不同（多一个值为 `undefined` 的键不会落进「顺序不同」），条目顺序不同与行内键序不同分开报，两个文案不同的异常给出 `message` 的差异。
    - **报错登记表的单一出处**（补充第 13 条「报错与明细只给形状」）：`suiteError`、`isSuiteError`、`describeError`、`errorKind`、`errorCode` 只在 `parity/win-parity-isolated-errors.cjs` 定义一次（CommonJS：fork E2E 与它的 helper 直接 `require`，ESM 一侧经 `win-parity-isolated-results.mjs` 转出）；fork E2E 的 helper 抛出的会话契约报错也是经登记的结论性报错，入口原样打印（此前是普通 `Error`，入口只能打印种类与文案长度，结论反而看不到）。第 13 条里「矩阵里两侧不同的非 JSON 文本只给长度与形状」改准为：抛出的值两侧不同时，明细只给字段路径与字符串长度（`name`、`message` 都不给原值）。
    - **统一验收器**（`tools/verify-win-alignment.mjs` 的 `parity-matrix` 步骤）：比较器给出的原因（报告编码不对、目录声明解析不了）与逐格 `DIFF` 明细写进证据门文案、`metrics`（`matrixProblem`、`matrixDiffs`，随 `summary.json` 落盘）与步骤失败时的输出。此前比较器抛出的原因一律被吞掉，证据门只剩「未取到矩阵双侧 JSON 明细」。
    - **ref 合法格式的更正（2026-12-12，Windows 虚拟机批次 r120；更正第 13 条「ref 归一」里的格式）**：运行时 ID 是**有符号**整数——`RuntimeIdKeyOrEmpty` 把 `GetRuntimeId` 的 SAFEARRAY 元素逐个读成 `int`、用 `std::to_string` 以 `-` 连接，负数带着负号，所以合法的 `rt` 形态是 `rt:<非负整数>:<整数>(-<整数>)*:generation:<非负整数>`（真实桌面上回环那个元素的 ref 是 `rt:9756:42-459552-4--1:generation:1`）。第 13 条把运行时 ID 写成「数字」，第一版实现照此只认非负整数，官方与我方两侧的回读都被判「ref 应是合法引用」，第 17 步在真实桌面上两腿都是 50 MATCH／2 DIFF。负号只许出现在每段运行时 ID 的开头：悬空的负号、pid 或代次带负号、`+` 号、下划线都不合法。
    - **被代次归一掩盖的一处原生差异（记账，不在本条处理）**：同一串调用（`elementAtPoint(1280,700)`，再 `readElement(该 ref)`）下，官方回读出来的 `ref` 与传入的相同（代次不变），我方是新代次（`generation:1` → `2`）——我方 `ReadElement` 走 `ElementToJs`，每次都取新代次并新登记一条缓存（`src/win/ax_win_uia.cc`）。这个差异被「代次不参与相等判定」的归一规则盖住，第 17 步的回环两行不会因为它变红。它是原生面的差异，归 S2a：修法、以及是否给第 17 步加「回读的 ref 与传入的相同」这一条期望，要先对照官方二进制里 `ReadElement` 怎么给 `ref`（证据：`out/cua-native-alignment/e2e-evidence/cua-repin-420/win11-r120/diag-ref/`，两架构各两次采样一致，不入库）。
    - **验证状态**：施工后出具，记在台账 114 的「第四轮返修」里；本条不预支。



## 15. 对齐基线改向官方 4.2.0（2026-12-10，分歧台账 110）

用户裁定「直接用最新的」；规矩是先合并上游再谈对齐——上游开源 v4.2.0 已合并落地（`64c7c9f0e`），本节是把对照基线从官方 4.0.0 换到官方 4.2.0 的范围与规则。

1. **参照物**（登记表 `packages/zcode-cua/tools/official-reference.mjs`，单一出处）：
   | 件 | sha256 | 大小 | 位置 |
   | --- | --- | --- | --- |
   | 官方 4.2.0 `win32-x64` `ax_native.node` | `e29b9901f2a3e7b6de6a793b45dc9614f64eee3100878d82aff8fc1ae90c346c` | 839,576 B | 仓内 `native/reverse/baseline/official-4.2.0-win-x64.node` |
   | 官方 4.2.0 `win32-arm64` `ax_native.node` | `8c082a5b531cb49613fbcdf47892d06e8f2bf2e7edaaa7346140723c8a9b02eb` | 966,040 B | 不在仓内，由契约承载；本机持久副本 `official-4.2.0-win/addon-arm64/` |
   | 官方 4.2.0 `windows-helper.js` | `4e7577a0dabd86341ffd6e0e672719c0d8cb994388bc368796252d6d2d8ceff3` | 1,353,913 B | 与 4.0.0 逐字节相同 |
   | Authenticode 映像摘要（x64／arm64） | `2b95a3457793ce34f5e46e9874cab55c0d4ffd4b7b15e6a29fe3692dd90171bc`／`2f8e551e0237b766c82bc4de7772004db437c6996b3b6b61361482a2c3ccfc2d` | — | 契约 `authenticode` 字段 |
2. **两版官方件之间的差**（用契约生成器分别导出 4.0.0 与 4.2.0 的件，逐字段比）：机器类型、导出、节区名字与权限位、Worker、逐 DLL 常规与延迟导入函数集完全相同，契约只差 `source`、`provenance` 与 `authenticode.declaredDigest`。这只说明门禁比对的事实面相同；两版二进制是否逐字节相同没有比对（§13.1 记录过同版的 4.0.0 两份 x64 件之间有时间戳等 1,215 字节的差），不能据此写成「二进制相同」。
3. **重钉规则**：登记表的标识符与环境键不带版本号（`OFFICIAL_REFERENCE`、`CUA_OFFICIAL_REFERENCE_HOME`、`CUA_OFFICIAL_REFERENCE_NO_BUNDLED`、`CUA_OFFICIAL_MAC_ADDON`／`CUA_OFFICIAL_HELPER`／`CUA_OFFICIAL_SERVER_JS`／`CUA_OFFICIAL_APP_ASAR`／`CUA_OFFICIAL_CLI_BUNDLE`／`CUA_OFFICIAL_WINDOWS_HELPER`／`CUA_OFFICIAL_WIN_X64_ADDON`／`CUA_OFFICIAL_WIN_ARM64_ADDON`），版本只写在 `OFFICIAL_BASELINE = "4.2.0"`、标签与持久路径里（`~/zcode-ref/official-<版本>-{mac,win}/`）；入库件与契约文件名带版本（`official-4.2.0-*`）；PE 档位名是报告里的结论，随版本改（`align-4.0.0`→`align-4.2.0`，`evaluateAlign400Checks`→`evaluateAlign420Checks`）；登记表不再有 `unverified` 中间态，八项都按整件 sha256 钉（第八项 `macCliBundle` 是桌面包内 `glm/zcode.cjs`，请求安全版的还原校验按它切片比对；`app.asar` 里按条目钉的三个切片登记在 `macAppAsar.entries`；显式指定的路径给了空串、`null` 或非字符串直接报错，不回落（只有没传才算未指定）；参照目录环境键 `CUA_OFFICIAL_REFERENCE_HOME` 的取值必须是绝对路径，按当前平台的规则判断（`path.isAbsolute`。2026-12-12 补，台账 114：原先只认以 `/` 开头的形态，Windows 上显式设了参照目录就会被拒）。
4. **不改的**：本规格文件名与仓内引用；还原源文件头里「还原自官方 4.0.0 … 行号／哈希」的出处记录与 `native/reverse/batches/*`、`parity-findings.md` 的逆向笔记（它们记录的是还原当时的对照物，对照物是哪个版本就以哪个版本为准）；§14 之前正文里的 4.0.0 偏移。
5. **头部旧哈希的来源说明**：§对照基线 一行登记的 `ad498f44…`／`2a36eb15…` 是当时 Windows 真机上安装的那一份官方 4.0.0 插件（长度与安装包内的件相同，x64 件与仓内迁入的 `07898827…` 只差时间戳等 1,215 字节，见 §13.1）；其所属的安装包版本没有再核实，不再作为任何门禁的参照。

## 16. 原生裁定落账：Windows 侧回官方的三项（2026-12-10 用户裁定，分歧台账 115）

用户对对齐矩阵的裁定答复「全部回官方」（台账 115）。涉及 Windows 的是 `D-04` 与 `D-10` 第 ① 项；本节只落账，代码施工在 `S2a`。施工之前这两项在 `--stage=align-4.2.0` 上仍是红（§14.1 第 5 条：33／37）。

1. **`D-04` `NAPI_VERSION` 回 7，PE 导出目录内部名回 `ax_native.node`**：
   - `binding.gyp` 的 `ax_native_win` 目标把 `NAPI_VERSION` 定义成 9，官方是 7。导出函数 `node_api_module_get_api_version_v1` 由 `NODE_API_MODULE` 宏生成，函数体就是返回这个常量，门禁的 `align.napi-version` 直接读到 9 对 7。回 7 不丢功能的依据有两重：两侧延迟导入 `node.exe` 的 54 个函数集合相同，都没有 N-API 8（`napi_add_async_cleanup_hook`／`napi_remove_async_cleanup_hook`）与 9（`node_api_get_module_file_name`）才声明的接口；Windows 源码里也没有用到这三个名字。
   - 导出目录的内部名是 `ax_native_win.node`，官方是 `ax_native.node`（`align.export-dll-name`）。内部名来自链接时的输出文件名，落点（链接产物名与入库文件名的关系）施工时按官方 PE 导出目录的 Name 字段核对后定。
   - `align.export-dir-size`（导出目录大小 140 对 136）没有单独的裁定项：改完前两项后重测，剩下的差随 `S2a` 归因，归因不出就不写成已对齐。
2. **`D-10` 第 ① 项：7 项导入差集回官方静态导入**：
   - 仅官方有：`kernel32.dll!K32GetModuleFileNameExW`、`user32.dll!SetThreadDpiAwarenessContext`、`oleaut32.dll` 序号 2／23／24／26／411；仅我方有：`kernel32.dll!FormatMessageW`／`GetModuleHandleA`／`InitOnceBeginInitialize`／`InitOnceComplete`、`oleaut32.dll` 序号 4／8／25（§14.1 第 5 条）。
   - `SetThreadDpiAwarenessContext` 官方是静态导入，调用面 60＋1；我方是运行时动态解析的包装（台账 101 第 3 条「PE 导入面收敛」改的），调用面 18＋1——差出的 42 处是没有做 DPI 上下文切换的点，多屏异构缩放下坐标会漂。本条裁定把台账 101 第 3 条对这一个函数的改法反过来：回官方的静态导入与 60＋1 调用面，逐处对照官方反汇编定位。
   - 另外几项（`K32GetModuleFileNameExW`、`InitOnce*`、`FormatMessageW`／`GetModuleHandleA`、`oleaut32.dll` 序号）按同一原则回官方的导入形态。
3. **验收**（施工后出具，本节不预支）：`check-win-pe-baseline.mjs --stage=align-4.2.0` 两架构对照官方件；CI 现编产物的同一门禁；虚拟机双架构现编与真机回归（§14.1 第 9 条的场景）在修后的件上重跑。
4. **不在本节范围**：`D-09`（Windows 发布件 Authenticode 签名与 CI arm64 轨跳过运行时步的准入）仍待裁定；体积差（入库件比官方小 3%～8%）的归因是 `S2a` 的独立口径。

## 17. S2a：Windows 原生源码回官方（2026-12-12 施工；分歧台账 116）

台账 115 裁定的 Windows 两项（`D-04`、`D-10` 第 ① 项）在这里施工。施工之前，入库件对官方 4.2.0 的 `check-win-pe-baseline.mjs --stage=align-4.2.0` 在两个架构上都是 37 项里 33 项通过，不过的是 `align.export-dll-name`、`align.napi-version`、`align.regular-import-exact`、`align.export-dir-size`（§16）。本节先写口径与验收办法；结果以台账 116 的记录为准，不预支。

### 17.1 `D-04`：`NAPI_VERSION` 回 7，链接产物名回 `ax_native.node`

1. **依据（官方 4.2.0 两件，只读解析）**：`node_api_module_get_api_version_v1` 都返回 7；导出目录的 Name 都是 `ax_native.node`、Size 都是 136；调试目录里的 PDB 路径都以 `…\packages\zcode-cua\build\Release\ax_native.pdb` 结尾。也就是说官方的链接产物名是 `ax_native.node`／`ax_native.pdb`；`ax_native_win` 只是本仓的 gyp 目标名。官方包里这个文件也叫 `ax_native.node`（登记表 `packages/zcode-cua/tools/official-reference.mjs` 的两个 Windows 条目），本仓入库件同名。
2. **改什么**（只动构建配置与构建脚本，不动原生源码）：
    - `native/reverse/binding.gyp` 的 Windows 目标（`ax_native_win`）：`defines` 里的 `NAPI_VERSION=9` 改成 `NAPI_VERSION=7`；加 `"product_name": "ax_native"`。回 7 不丢功能的依据见 §16 第 1 条（Windows 源码没有用到 N-API 8／9 才声明的接口；2026-12-12 复查，仍然没有）。
    - 用 gyp 的 `product_name`，不改目标名：目标名决定 `.vcxproj` 的文件名与中间目录，不进二进制；`product_name` 决定 MSBuild 的 `TargetName`，也就是链接产物名、导出目录的 Name 与 PDB 名（node-gyp 12.4.0 自带的 gyp 生成器在没有显式 `TargetName` 时用它）。这样 `.vcxproj` 仍是 `ax_native_win.vcxproj`。
    - `native/reverse/build-rebuilt.mjs`：到 `build/Release/ax_native.node`（以及交叉模板的 `build/<Platform>/Release/ax_native.node`）取链接产物。**兼容副本与归档副本的文件名不变**（`build/Release/ax_native_win.node`、`out/<arch>/Release/ax_native_win.node`）：CI 工作流、各探针，以及两处按文件名判断「Windows 接口面（97 个导出）」的工具（`tools/check-ax-native-interface.mjs`、`tools/probe-ax-native.mjs`）都依赖这个名字。文件名不是 PE 的一部分，改它只会牵动二十多个文件，不带来对齐。
3. **不改的**：`src/win/ax_win_module.cc` 的 `NODE_API_MODULE(ax_native_win, InitModule)`。模块名不进二进制——官方件里含 `ax_native` 的 ASCII 字串只有导出目录名与 PDB 路径两处，我方件同样只有这两处（没有单独的模块名，也没有模块源文件路径），没有原版证据支持改它。macOS 的三个目标仍是 `NAPI_VERSION=9`，归 `S3a`。入库件在换装之前不变；`test/s1-pe-tools.node-test.mjs` 里针对入库件的三条断言（返回 9、内部名 `ax_native_win.node`、导出目录大小 140）与它记的「入库件在 `align-4.2.0` 下不过的项」清单随换装一起改，不在本条。（2026-12-13 更正：原写「两条断言」，漏了导出目录大小那一条。）
4. **`align.export-dir-size`（140 对 136）的归因**：导出目录的 Size 字段把内部名字串也算进去；`ax_native_win.node` 比 `ax_native.node` 多 3 个字节，按 4 字节对齐后多 4 个字节，与差值相等。这是推断，要以现编件的实测为准：内部名改掉之后这一项变绿才算归因成立；不变绿就继续按实测归因，不写成已对齐。（2026-12-13 实测：现编件两架构的导出目录大小都是 136，这一项转绿，归因成立；`align-4.2.0` 两架构到 36／37，数字与证据见台账 116。）
5. **验收**（施工后出具）：
    - 回归用例 `test/s2a-build-config.node-test.mjs`：读 `binding.gyp` 与 `build-rebuilt.mjs`，钉住第 2 条的口径（Windows 目标的 `NAPI_VERSION=7` 与 `product_name`；构建脚本取 `ax_native.node` 为链接产物，兼容与归档副本仍叫 `ax_native_win.node`）。它只能钉住配置，证明不了产物——产物靠下一条。
    - 虚拟机里用 `build-rebuilt.mjs --arch=x64|arm64` 现编两个架构，产物带回宿主机跑 `check-win-pe-baseline.mjs`：`--strict` 仍全过；`--stage=align-4.2.0` 里 `align.napi-version`、`align.export-dll-name` 通过，`align.export-dir-size` 按第 4 条的实测；`align.regular-import-exact` 这时仍不过（归 17.2）。
    - 现编件照常加载：第 17、18 步与 fork E2E 在现编件上重跑（虚拟机批次）。
    - CI 的现编轨：`--strict` 门禁与接口门禁照旧。把现编轨切到 `--stage=align-4.2.0` 要等 17.2 把导入差集补齐、37 项全过之后。

### 17.2 `D-10` 第 ① 项：7 项导入差集回官方的静态导入

施工之前的现状（2026-12-12，入库件对官方 4.2.0，用门禁工具的 `parsePe32Plus` 按 DLL 比对；留档 `out/cua-native-alignment/s2a-prep/import-diff.txt`，不入库）：

| DLL | 共同 | 仅官方有 | 仅我方有 |
| --- | --- | --- | --- |
| `kernel32.dll` | 111（x64）／103（arm64） | `K32GetModuleFileNameExW` | `FormatMessageW`、`GetModuleHandleA`、`InitOnceBeginInitialize`、`InitOnceComplete` |
| `oleaut32.dll` | 8 | 序号 2、23、24、26、411 | 序号 4、8、25 |
| `user32.dll` | 84 | `SetThreadDpiAwarenessContext` | （无） |

- `oleaut32.dll` 序号的名字（虚拟机里对系统自带的 `oleaut32.dll` 跑 `dumpbin /EXPORTS` 得到；留档 `out/cua-native-alignment/e2e-evidence/S2a/pe/oleaut32-ordinals.txt`）：官方独有的 5 个是 `SysAllocString`（2）、`SafeArrayAccessData`（23）、`SafeArrayUnaccessData`（24）、`SafeArrayPutElement`（26）、`SafeArrayCreateVector`（411）；我方独有的 3 个是 `SysAllocStringLen`（4）、`VariantInit`（8）、`SafeArrayGetElement`（25）。也就是说官方在「造 SAFEARRAY、往里放元素」，我方在「读 SAFEARRAY 的元素」——这是源码用法上的差，要对照官方反汇编定位调用点，不是链接选项能补的。
- 其余 9 个 DLL 的常规导入两侧逐项相同；`node.exe` 的延迟导入两侧相同（门禁的 `align.delay-import-exact`）。
#### 17.2.1 逐项定位（2026-12-13，只读调查）

调查记录、引用点与反汇编留档在 `out/cua-native-alignment/s2a-prep/`（不入库；`findings-s2b.md` 第三版为准，`findings-s2b.v1-wrong-export-map.md` 是作废的第一版）。下文的地址都是官方 4.2.0 x64 件（`native/reverse/baseline/official-4.2.0-win-x64.node`）的 VA；对应的文件字节偏移记在台账 116 第二块里。导入差集在两个架构上逐字相同；函数级的对照只做了 x64——arm64 件的 `.pdata` 把函数切成多段，按函数归属的统计还没法做，本节对 arm64 只要求导入表对齐、现编能过门禁。

#### 17.2.2 `A`：`user32!SetThreadDpiAwarenessContext`（官方独有）

1. **官方怎么做**：
    - 静态导入（IAT 槽 `0x18009f6b0`）。初始化函数里（`0x180048098`–`0x18004817c`）：`GetModuleHandleW(L"user32.dll")` → `GetProcAddress(…, "SetProcessDpiAwarenessContext")` → 取得到就调它 `(-4)`，返回 1 时读回线程上下文验真，验真为真记模式 2、否则 0；取不到函数（或取不到 user32）先调 `SetProcessDPIAware()`；进程级这一路没走通时，**静态调用** `SetThreadDpiAwarenessContext(-4)`（`0x18004812c`）再读回验真，真则模式 1、否则 0。模式值是一个全局整数（`0x1800c5f80`，初值 0），只有这一个写入点。`dpiAwarenessInfo`（`0x180004d7a`）把它翻译成字串：1 → `"thread"`、2 → `"process"`、其余 → `"none"`。
    - 守卫（`0x180004200`）：模式值等于 1 才 `SetThreadDpiAwarenessContext(-4)` 并保存返回值，不等于 1 就把保存值置空；退出时保存值非空才还原。
    - 守卫落点（共 31 个函数）：22 个异步工作类的 `Execute` 各一对（进入设、退出还原）；5 个把活放到另一个线程上跑的 UIA 工作类（`SetValueReadback`、`ElementValueRead`、`AccelInvoke`、`PatternCall`、`HitTestInvoke`），那个线程的入口各带一份；同步导出 `screenCaptureProbeWindows`（`0x228c0`）一对；`enumerateSurfacesForFrame`（`0x240e0`）只在参数与目标窗校验通过之后挂一份（外联构造函数 `0x4200` 在 `0x1800242af` 被调用）；初始化函数里那一次探测调用。`listWindows`（`0x22520`）没有守卫。
    - 22 个工作类与导出：`readClipboardTextAsync`、`writeClipboardTextAsync`、`pasteboardBeginProvidedPaste`、`pasteboardAwaitProvidedRead`、`pasteboardFinishProvidedPaste`、`postMessageClickAsync`、`postMessageCharAsync`、`postMessageKeyAsync`、`postMessageScrollAsync`、`postMessageDragAsync`、`listInstalledApplicationsAsync`、`launchApplicationAsync`、`typeTextGlobalAsync`、`clickAtPointAsync` 与 `holdKeyGlobalAsync`（共用一个只返回真假的工作类）、`applicationIconPngAsync`、`setValueReadbackAsync`、`elementValueReadAsync`、`invokeAcceleratorAsync`、`elementPatternCallAsync`、`hitTestInvokeAtPointAsync`、`captureWindowPngCompositeAsync`、`captureMonitorPngAsync` 与 `captureWindowPngVerifiedAsync`（共用一个工作类）。
2. **我方现状**：线程级的 `SetThreadDpiAwarenessContext` 是动态解析的（`DynamicSetThreadDpiAwarenessContext`，`std::call_once`）；模式值存成字串指针 `g_dpi_awareness_scope`，守卫看首字母是不是 `t`；守卫挂在基类 `SafeAsyncWorker::Execute()` 上，对**全部**工作类生效。
3. **改什么**：
    - 线程级改成静态调用；进程级的 `SetProcessDpiAwarenessContext` 在 `InitDpiAwareness` 里就地 `GetModuleHandleW`＋`GetProcAddress`，两个 `Dynamic*` 包装与它们的 `std::call_once` 一并删掉。
    - 模式值改成一个整数全局量 `g_dpi_awareness_mode`（0／1／2），替代字串指针；`dpiAwarenessInfo` 的 `scope` 按官方的映射现翻。`awareness`、`per_monitor_v2` 两个键与它们的全局量不动。
    - `ScopedDpiAwareness` 的条件改成「模式值等于 1」，调用改成静态导入。
    - 基类 `SafeAsyncWorker::Execute()` 里的守卫去掉，挪到 17.2.2 第 1 条那 22 个工作类各自的 `ExecuteImpl` 第一行。线程入口（`RunWithUiaWatchdog` 里那个 lambda，我方 5 个类共用一个入口，正是官方 5 个线程体的对应物）、`ScreenCaptureProbeWindows`（对应 `0x228c0`）、`EnumerateSurfacesForFrame`（对应 `0x1800242af`）三处我方已经有、位置与官方一致，不动。
4. **不改的**：幽灵光标初始化里那次 `GetProcAddress` 后当场调 `(-4)`（我方 `ghost_cursor_win.cc` 与官方 `0x5eb30` 同写法）；`listWindows` 两边都没有守卫。
5. **状态与时序**（模式值的唯一写入点是模块初始化，读取方是各条线程上的守卫）：

    ```
    JS 线程（模块初始化 InitModule）
      │ InitDpiAwareness()：进程级探测 →（没走通）线程级探测 → 写 g_dpi_awareness_mode（仅此一次）
      ▼ 之后才登记导出；导出被调用时才有工作类入队
    libuv 线程：ExecuteImpl 第一行 ScopedDpiAwareness ──读模式值──▶ 等于 1 才设 (-4)，函数退出时还原
    watchdog 线程：线程入口第一行 ScopedDpiAwareness ──同上
    JS 线程：ScreenCaptureProbeWindows／EnumerateSurfacesForFrame ──同上
    ```

    写入发生在任何工作类入队之前（入队经 libuv 的锁），读取方看到的一定是终值；中途没有第二次写入，也没有回环。
6. **行为变化**：只在「进程级没走通、线程级可用」（模式 1）时可见——不在这 22 个类里、也不经线程入口的工作类，从此不再被套上线程级上下文；进程级走通（模式 2，Windows 10 1703 以上的常态）时两边都不设，行为不变。

#### 17.2.3 `B`：`kernel32!K32GetModuleFileNameExW`（官方独有）

1. **官方怎么做**：两个函数。按 pid 的（`0x18000cd60`）：`OpenProcess(0x1000, 0, pid)` → `K32GetModuleFileNameExW(句柄, NULL, 缓冲, 0x104)` → `CloseHandle`，缓冲是 260 个 wchar；按句柄的（`0x180068fa0`）：`QueryFullProcessImageNameW`，缓冲 32768 个 wchar。两个导入在全件各只有 1 处引用，没有内联副本。
2. **我方现状**：只有后一种写法的一个函数 `QueryProcessImagePath(pid)`，14 处调用。
3. **改什么**：新增按 pid 的 `ProcessImagePathK32(pid)`（写法同 `0x18000cd60`），调用点按「所在导出在官方调哪个」逐处归位——11 处改用它，3 处留在 `QueryProcessImagePath`：

    | 我方调用点 | 所在函数 → 导出 | 官方对应 | 版本 |
    | --- | --- | --- | --- |
    | `ax_win_module.cc` `ProcessExecutablePath` | → `processExecutablePath` | `0x18000ce80` | K32 |
    | `surface_menu_win.cc` `EnumTopWindows` | ← `activateApplication` | `0x180046800` | K32 |
    | `surface_menu_win.cc` `MakeWindowEntry` | ← `listApplications`／`applicationInfo`／`applicationInfoByAumid`／`captureApp` | `0x18000fd30` | K32 |
    | `surface_menu_win.cc` `FrameWindowContext` | → `frameWindowContext` | `0x1800291e0` | K32 |
    | `surface_menu_win.cc` `EnumerateSurfacesForFrame`（3 处） | → `enumerateSurfacesForFrame` | `0x1800240e0`（3 处） | K32 |
    | `ax_win_state.cc` `WindowMatchesTarget` | ← `activateWindow` | `0x180047580` | K32 |
    | `input_hook_win.cc` `SceneWindowEntry` | ← `windowsOperationScene` | `0x18002a960` | K32 |
    | `screen_capture_win.cc` `ApplicationIconWorker::ExecuteImpl` | ← `applicationIconPngAsync` | `0x180045020` → `0x180044600` → `0x18000cd60` | K32 |
    | `screen_capture_win.cc` `ScreenCaptureProbeWindows` | → `screenCaptureProbeWindows` | `0x1800228c0` | K32 |
    | `ax_win_state.cc` `IsLockScreenOrLogonProcess` | ← `isScreenCaptureSupported`、`screenCaptureStatus`、两个截图工作类、`ValidateRootWindow` | `0x1800695e0` | `QueryFullProcessImageNameW` |
    | `screen_capture_win.cc` `ValidateRootWindow` | ← `captureWindowPngVerifiedAsync`、`captureWindowPngCompositeAsync` | `0x1800698c0` | `QueryFullProcessImageNameW` |
    | `screen_capture_win.cc` `ScreenCaptureCompositeWorker::ExecuteImpl`（弹窗的 `exe_path`） | ← `captureWindowPngCompositeAsync` | `0x18006ddf0` | `QueryFullProcessImageNameW` |

4. **行为变化**：改用 K32 版的 11 处，映像路径超过 259 个字符时被截断（官方同样截断）；`QueryFullProcessImageNameW` 版不受影响。

#### 17.2.4 `C`：`oleaut32.dll` 的 8 个序号

1. **`C1` `SysAllocString`（官方独有）对 `SysAllocStringLen`（我方独有）**：官方写值（`0x180011200`，`setValue` 与 `SetValueReadbackWorker` 共用）是 `MultiByteToWideChar(CP_UTF8, …, -1, …)` 之后 `SysAllocString(缓冲)`（`0x180011353`）。我方 `WriteElementValue`（`ax_win_uia.cc`）用 `SysAllocStringLen(宽串.data(), 长度)`，改成 `SysAllocString(宽串.c_str())`。
2. **`C2` `SafeArrayAccessData`／`SafeArrayUnaccessData`（官方独有）对 `SafeArrayGetElement`（我方独有）**：官方读运行时 ID（`0x18000e820`，字串 `rt:`）是 `SafeArrayGetLBound`／`GetUBound` 之后 `SafeArrayAccessData`（`0x18000e977`）拿数据指针、用完 `SafeArrayUnaccessData`（`0x18000e9f7`）。我方 `RuntimeIdKeyOrEmpty`、`QueryWindowGeneration` 两处逐个 `SafeArrayGetElement`，改成同一写法。
3. **`C3` `SafeArrayCreateVector`／`SafeArrayPutElement`（官方独有）**：命中测试回退路径里「9 类控件类型」的「或」条件，官方（`0x18002fa12`–`0x18002fadf`）是 9 个 `CreatePropertyCondition` → `SafeArrayCreateVector(VT_UNKNOWN, 0, 个数)` → 逐个 `SafeArrayPutElement` → `CreateOrConditionFromArray`，9 个全建成功才继续；每一遍扫描现建现放，用完 `SafeArrayDestroy`。我方用 `std::vector` 攒指针再 `CreateOrConditionFromNativeArray`，并且建在两遍扫描之外共用。改成官方写法。虚表下标的出处是 Windows SDK 10.0.26100.0 的 `um\UIAutomationClient.h`：`IUIAutomation` 下标 23 是 `CreatePropertyCondition`、29 是 `CreateOrConditionFromArray`、30 是 `CreateOrConditionFromNativeArray`。
4. **`C4` `VariantInit`（我方独有）**：官方全件 0 处，VARIANT 都是内联清零。我方 11 处源码调用（`ax_win_uia.cc` 8 处、`surface_menu_win.cc` 3 处）改成值初始化（`VARIANT v{};`），其中 6 处本来就有 `VARIANT v{};` 紧跟着一句多余的 `VariantInit`，只删那一句。

#### 17.2.5 `D`：我方独有的其余 4 项

1. **`D1` `InitOnceBeginInitialize`／`InitOnceComplete`**：来自 `ax_win_state.cc` 的 5 处 `std::call_once`，官方一处都没有。逐处对上官方写法：
    - `DynamicDwmGetWindowAttribute`：官方是**函数内静态量**（三个翻译单元各一份，如 `0x18000d491`：`static HMODULE m = LoadLibraryW(L"dwmapi.dll")` → `static Fn fn = m ? GetProcAddress(m, "DwmGetWindowAttribute") : nullptr`），线程安全初始化由编译器负责（MSVC 的 `_Init_thread_header`／`_Init_thread_footer`，`0x180075960`／`0x1800758f4`）。我方改成同样的两个函数内静态量。
    - `DynamicGetDpiForMonitor`：官方 `displays`（`0x18001db74`–`0x18001dbb7`）每次调用都 `LoadLibraryW(L"Shcore.dll")` → `GetProcAddress` → 用完 `FreeLibrary`，不缓存。我方的包装函数改成每次现取；调用处（`displays` 回调）的回退逻辑不动。
    - 两个 DPI 的 `Dynamic*`：随 17.2.2 删掉。
    - `GetProducerId`：官方（`0x18000b5b0`）每次现算、没有任何静态量——`GetCurrentProcessId`、进程**创建** FILETIME（`OpenProcess`＋`GetProcessTimes`，`0x18000b510`），拼成 `<pid>:<创建 FILETIME>`。我方是「首次调用时刻的 FILETIME」且只算一次，改成每次现算、取创建时间（复用现成的 `QueryProcessStartTime`）。
2. **`D2` `GetModuleHandleA`**：来自 node-gyp 自带的延迟加载钩子（`win_delay_load_hook.cc`）里的 `GetModuleHandle(TEXT("libnode.dll"))`；官方同一个钩子（`0x180001a20`）用的是 `GetModuleHandleW`＋`L"libnode.dll"`，说明官方编译这个目标时定义了 `UNICODE`。改法：`binding.gyp` 的 Windows 目标 `defines` 加 `UNICODE`、`_UNICODE`。我方自己的 Windows 源码不用 `TEXT()` 一类跟着宏走的写法（都是显式的 `W`／`A` 后缀），不受影响；这一点以现编件的导入表为准（除 `GetModuleHandleA` 消失外不应有别的变化）。
3. **`D3` `FormatMessageW`**：只来自基类默认的 `OnWinrtError` 里的 `e.message()`（`ax_win_shared.h`）。官方全件 0 处；两个截图工作类的覆写本来只取 `e.code()`（我方源码注释记着官方截图工作类的捕获 funclet `0x18009cca8` 也只按 `e.code()` 映射）。改法：默认 `OnWinrtError` 不再调 `message()`，只按错误码出文案（沿用现有的 `winrt::hresult_error 0x%08lx`）。

#### 17.2.6 顺带发现、不在本节处理的差异（归 S2a-丙）

> **更正（2026-12-13，动代码之前逐条重读）**：本小节的记法是对照导入差集时顺手记下的，每一条当时只读了几条指令。重读之后有三条不成立（`classifyPostMessageDelivery`、命中测试的「包含坐标」、`listWindows`），两条有了确切含义（`0x18002fd33`、cppwinrt 字串），详见 §17.5.1。**本小节的原文保留不动，与 §17.5.1 冲突的以 §17.5.1 为准。** 另外，下面第一条里「写值那处同理」与 `displays` 那一条，当时记的是准确的，现在已经在 §17.5.2 回官方（台账 116 第四块）。

- 命中测试取到候选之后，官方用 `GetCurrentPattern`（元素虚表下标 16）后直接调返回指针的 `Expand`／`Invoke`（`0x18002fe69`、`0x18002fead`）；我方用 `GetCurrentPatternAs`（下标 14）加带类型的指针（`ax_win_uia.cc` 的 `HitTestInvokeWorker`）。写值那处同理（官方 `0x180011200` 用 `GetCurrentPattern`，我方 `WriteElementValue` 用 `GetCurrentPatternAs`）。
- 命中测试回退路径里，我方候选的取舍多一个「矩形包含坐标」的判断（`HitContainsPoint`），且「或」条件建在两遍之外（这一条随 17.2.4 的 `C3` 一并改掉）。
- `0x18002fd33` 的 `cmp byte ptr [rax],0`（`rax=[this]`）之后跟的是结果码 5，这句在读什么还没有弄清。
- `listWindows`：我方经 `MakeWindowEntry` 取映像路径，官方 `listWindows`（`0x180022520`）不取路径。
- `displays`：`GetDpiForMonitor` 不可用时我方回退到设备 DC 的 `LOGPIXELSX`，官方直接用 96。
- `classifyPostMessageDelivery`：官方没有给它挂函数，我方登记成了函数（导出面的一处差异）。
- 官方件里有 14 条 `…\cppwinrt\winrt\…` 的断言文件名字串，我方没有。
- **显式退出时崩溃（2026-12-13 彩排实测；触发条件与根因均已确认，见 §17.4）**：调用过 `elementAtPoint` 之后以 `process.exit` 结束进程，本仓件在退出阶段崩溃——入库件 x64 的退出码是 -36861、arm64 是 -1073741819（`0xC0000005`），批次 `s2a-b1`、`s2a-b2` 的现编件（x64）同为 -36861；官方 4.2.0 走同样步骤退出码是 0。同样的调用之后让事件循环自然走完，两边都是 0；只加载、只调同步导出、只起靶窗列窗口之后的显式退出，两边也都是 0。Helper 的正常收尾正是显式退出（`helperMain.ts`：`drain complete → process.exit(0)`）。根因已于同日查清并在 §17.4 处理：不在 §1.2 `B2` 的扩展清理里，而是元素缓存条目的 RAII 所有权与两处全局可结合的 `std::thread`；同批还查到「ProvidedPaste 接管后显式退出」与「启动过 Ghost 覆盖窗线程后退出」两种退出崩溃，一并在 §17.4（后一种是官方自身的缺陷，本项不改）。

#### 17.2.7 验收（施工后出具，不预支）

1. **回归用例** `test/s2b-native-imports.node-test.mjs`（只钉源码口径，证明不了产物）：钉住 17.2.2–17.2.5 的每一条——没有 `std::call_once`／`std::once_flag`、`VariantInit(`、`SysAllocStringLen(`、`SafeArrayGetElement(`、`.message()`；DWM 的两个函数内静态量；`GetDpiForMonitor` 每次现取；守卫的条件与 25 处落点（22 个 `ExecuteImpl` 第一行、线程入口、两个同步导出）且基类 `Execute()` 里没有；两个取路径函数各自的写法与调用点集合；命中测试的 SAFEARRAY 写法且建在扫描循环之内；`producer_id` 每次现算；`binding.gyp` 的 `UNICODE`。每一条都要做变异检查：把被钉住的写法改回去，用例必须失败。
2. **产物**：虚拟机里用 `build-rebuilt.mjs --arch=x64|arm64` 现编两个架构，带回宿主机跑 `check-win-pe-baseline.mjs`：`--strict` 仍全过；`--stage=align-4.2.0` 两架构 37／37，其中 `align.regular-import-exact` 转绿；按 DLL 比对的导入差集两架构都为空（留档 `out/cua-native-alignment/e2e-evidence/S2a/pe-s2a-b2/import-diff.txt`）。除这 7 对之外导入表不应有别的变化，有就逐项归因。
3. **调用面**（x64）：官方带守卫的每一条路径，我方对应路径上带守卫；官方不带的，我方也不带。按导出逐个核（清单见 17.2.2），不要求函数个数与官方相等（内联方式不同）。arm64 只记录，不下函数级结论。
4. **运行时**：现编件上重跑 Helper 运行时与 W3 投递、Windows CUA 打包与懒启动桥、只读套件（57 项）、输入×输出矩阵（123 格）、fork E2E 两遍（虚拟机批次，两架构）；另跑四个针对性探针——`dpiAwarenessInfo` 三个键、`processExecutablePath` 对本进程与一个别的进程、`displays` 的 `scale_factor`、命中测试对一条菜单项——与换装前的现编件（批次 `s2a-b1`）对照。
5. **CI**：两架构现编轨的 PE 门禁从 `--strict` 切到 `--stage=align-4.2.0`，推送后看日志。入库件在换装（S4）之前不变。

### 17.3 顺带记下的一处字串差异（不在 17.1、17.2 里处理）

> **更正（2026-12-13）**：这不是一处带 `__FILE__` 的断言代码，而是 C++/WinRT 在 C++20 模式下记录调用点的默认实参（项目自己源文件里的调用点），与 §17.2.6 所说的 cppwinrt 头文件路径字串是同一个机制。见 §17.5.1。

官方件里有一处源文件路径字串（`…\packages\zcode-cua\src\native\screen_capture_win.cc`，官方构建机的绝对路径），我方件里没有任何 `.cc` 路径字串。路径前缀是构建机决定的、对不齐；但它说明官方在 `screen_capture_win.cc` 里有一处带 `__FILE__` 的代码，我方没有对应物。归到对齐矩阵的字串审计里处理，要有结论（对上，或登记为无法对齐的构建机路径）。

### 17.4 S2a-丙 第一项：进程退出阶段的崩溃对齐官方（2026-12-13 施工；分歧台账 116 第三块）

> **范围（2026-12-13 更正）**：本项只去掉本仓比官方多出来的崩溃。官方自己也崩的那一格（启动过 Ghost 覆盖窗线程之后退出）本仓不改，与官方保持逐格相同；要不要偏离官方去修，待用户裁定（17.4.3 第 4 条）。首稿的节名是「进程退出阶段不再崩溃」。

#### 17.4.1 现象与根因

Helper 的正常收尾是 `process.exit(0)`（`helperMain.ts`：`drain complete → process.exit(0)`）。在这条退出路径上，本仓件有三种状态会让进程崩溃；x64 腿与 arm64 腿逐格相同：

| 退出时仍活着的状态 | 显式退出（`process.exit`） | 自然退出（事件循环走完） |
| --- | --- | --- |
| 调用过 `elementAtPoint`（元素缓存非空） | 本仓 -36861（x64，`0xFFFF7003`）／-1073741819（arm64，`0xC0000005`），官方 0 | 两边 0 |
| 一次未收尾的 ProvidedPaste 接管（Owner 线程在运行） | 本仓 -1073740791（`0xC0000409`），官方 0 | 两边 0 |
| 启动过 Ghost 覆盖窗线程 | 两边都是 -1073740791 | **本仓 0，官方 -1073740791** |

调查记录与全部原始文件留档在 `out/cua-native-alignment/e2e-evidence/cua-repin-420/win11-exitcrash/`（不入库；索引见其中的 `README.md`）。要点：

- **`process.exit()` 不运行 env 清理钩子。** 同一件现编件（批次 `s2a-b2`）：自然退出时清理钩子在栈上可见（`node::FreeEnvironment → … → Napi::Env::CleanupHook::WrapperWithArg → CleanupAddon`，取自清理钩子里被吞掉的 C++ 异常的栈）；显式退出的崩溃栈里没有这一段，是 `ExitProcess → RtlExitUserProcess → LdrShutdownProcess → _DllMainCRTStartup → dllmain_dispatch → dllmain_crt_dispatch → dllmain_crt_process_detach → __scrt_dllmain_uninitialize_c → common_exit → _execute_onexit_table → ax_win 里 `g_element_lru` 的 atexit 析构 → uiautomationcore.dll 11 层`（arm64 腿取到的完整栈，见 `run/table-crash.v2-rtl-unwind-no-stop-reason.txt`），也就是缓存原封不动走到了 `DLL_PROCESS_DETACH`。
- **元素缓存崩溃的根因**：条目用 `ComPtr` 持有跨进程 UIA 元素引用，`g_element_lru` 的静态析构在进程分离阶段逐条 `Release`，调用进到 `uiautomationcore.dll` 后读空指针偏移（0x8／0x38／0x68）崩溃。该 DLL 在这个阶段内部还剩什么状态没有逐项证实，也不需要证实——官方在这个阶段不调 `Release`（17.4.2）。
- **两个线程崩溃的根因**：全局可结合的 `std::thread`（`OwnerState::thread`、`g_overlayThread`）在静态析构时调 `std::terminate`。`0xC0000409` 是快速失败，不经过异常处理器，所以崩溃栈抓不到，归因靠静态证据和修复后的干预验证。
- **§1.2 `B2` 的扩展清理不是元凶。** 五个只改清理钩子的消融变体在「调用过 `elementAtPoint` 后显式退出」上全部照崩，退出前等 3 秒也崩；清元素缓存的那两个变体只是把「自然退出」那一路盖住了。
- **官方自己启动过 Ghost 覆盖窗线程后进程自退必崩**（与光标是否显示无关）：官方把线程放在全局 `std::thread`（`0x1800c6038`）里且从不 join／detach，其静态析构函数 `0x18009de40` 在可结合时调 `0x180001b40` → `0x18007dd50`（`__std_terminate`）。
- x64 腿是经 Prism 模拟运行的，取不到完整崩溃栈（系统的与 dbghelp 的两条回溯路径都在第 1–2 帧停下）；x64 的归因依据是同一份源码、同样的退出码与故障模块，以及修复后退出码转 0。

#### 17.4.2 官方 4.2.0 x64 的事实

反汇编节选留档在 `win11-exitcrash/official-x64-excerpts.txt`（文件头有基线件的 sha256 与复现命令）。

| 主题 | 地址 | 事实 |
| --- | --- | --- |
| 元素缓存节点 | 登记 `0x18000bf60…`、插入 `0x180049bb0` | 节点 0x78 字节：`+0x10` ref 字符串、`+0x30` 元素**裸指针**、`+0x38` 第二个字符串、`+0x58`…`+0x70` 四个 qword。登记时持有一份引用：新节点 `AddRef`（`0x18000c16b`）；同键已存在且验活通过时 `AddRef` 新元素（`0x18000c01f`）、`Release` 旧元素（`0x18000c029`）后替换 |
| 元素引用的释放点 | 摘除 `0x18000bb10`（`Release` 在 `0x18000bcc2`）、替换 `0x18000c029` | 只有这两处。没有条数上限，没有驱逐 |
| 元素缓存的静态析构 | `0x18009ddc0` → `0x18004de70`、`0x18004e4a0` | 释放哈希桶；逐节点销毁两个字符串（`0x1800513b0`）并 `free`。**没有任何间接调用，元素指针不 `Release`** |
| env 清理钩子 | `0x180012ac0`（`InitModule` 在 `0x180048046` 登记） | 只停低级输入钩子线程 |
| ProvidedPaste Owner 线程 | `0x180007075` | `CreateThread(NULL, 0, 0x180006da0, NULL, 0, NULL)`，返回的句柄不保存 |
| Ghost 覆盖窗线程 | 启动 `0x18005ee70`，析构 `0x18009de40` | `std::thread` 存进全局 `0x1800c6038`，从不 join／detach；退出时 `std::terminate` |
| 两项 `kernel32` 导入的来路 | x64 `0x180078da0`–`0x180078e05`（引用点 `0x180078db9`、`0x180078dd1`）；arm64 引用点 `0x1800896f0`、`0x180089718` | `WaitForSingleObjectEx` 与 `GetExitCodeThread` 在官方件里各只有一处引用。x64 上两处同在一个独立的小函数里：`WaitForSingleObjectEx(句柄, INFINITE, FALSE)` → 结果指针非空则 `GetExitCodeThread` → `CloseHandle`，返回 0 或 4——与 C 运行库线程 join（`_Thrd_join`）的实现形态一致。arm64 只数了引用点，没有逐指令核。官方有这两项导入，只因覆盖窗线程是 `std::thread`。读数脚本 `s2c-import-sites.py`，输出留档 `win11-s2c/import-sites.txt` |

官方 arm64 件只做了运行时对照（17.4.1 表里的三类结果两架构逐格一致），没有做静态反汇编。

#### 17.4.3 规则

1. **退出阶段约束（新增，全 `src/win` 适用）**：`DLL_PROCESS_DETACH` 与静态析构阶段不得对 COM 指针调 `Release`，不得析构可结合的 `std::thread`。依据是 `process.exit()` 这条退出路径不经过清理钩子，§2.3 那套回收对它无效。
   - `ElementCacheEntry::element` 必须是裸指针 `IUIAutomationElement*`（`static_assert(std::is_same_v<decltype(ElementCacheEntry::element), IUIAutomationElement*>)`）。整条 `ElementCacheEntry` 带着 `std::string`，不可能可平凡析构，也不需要：字符串析构只释放内存，官方的静态析构做的也是这件事；要排除的是会在进程分离阶段做 COM `Release` 的成员。
   - `src/win` 里 `std::thread` 只允许两处，都是既有形态：UIA 看门狗在函数内构造后随即 `detach()` 的那个局部对象（它析构时不可结合，不会终止进程，也不在静态析构之列）；Ghost 覆盖窗线程的全局对象（官方形态，见第 4 条，它是这条约束的已知例外）。`.join()` 只出现在 `ghost_cursor_win.cc` 的两处（`EnsureGhostInit()` 重启前收上一条线程、`ShutdownGhostOverlay()` 关停时收线程）。除这两处之外，线程一律用 `CreateThread` 加句柄。
   - 不得有命名空间作用域的 `ComPtr` 对象：它的静态析构同样落在进程分离阶段。
2. **元素缓存的所有权回官方形态**（§7.8）：条目的元素是裸指针，持有一份引用（登记时 `AddRef`）；`Release` 只在条目被显式摘除（验活失败）或 LRU 驱逐时进行，且在锁外。`ClearElementCache()` 删除，清理钩子第 [7] 步只剩「释放 `g_uia`」。缓存条目的引用随进程退出丢弃，与官方一致。
3. **ProvidedPaste Owner 线程**（§9.8）：`CreateThread` 创建，句柄放在 `OwnerState::thread`（`ScopedHandle`，析构即 `CloseHandle`）。重启时先等旧线程结束并关句柄（等价于原先的 join）；`ShutdownProvidedPaste()` 第 5 步：先在 5000ms 内等线程置出退出标志，等到了再 `WaitForSingleObject` 等线程真正结束；超时、或者在 Owner 线程自身上被调用，则只关句柄（等价于原先的 detach：关闭句柄不影响线程继续运行）。这一项是回官方——官方就是 `CreateThread`；官方不保存句柄，本仓保存只为关停时能等。
4. **Ghost 覆盖窗线程（§12.10）本项不改**（2026-12-13 更正；首稿把它也改成了 `CreateThread` 加句柄）。
   - **撤回的经过**：首稿的现编件（批次 `s2a-d1`）过 PE 门禁时 `align.regular-import-exact` 转红——`kernel32.dll!GetExitCodeThread`、`WaitForSingleObjectEx` 两项导入不见了（x64 官方 245／本仓 243，arm64 237／235，两架构「本仓有、官方没有」都是 0 项；留档 `out/cua-native-alignment/e2e-evidence/S2a/pe-s2a-d1/`）。官方件里这两项各只有一处引用，在 C 运行库的线程 join 里（17.4.2 末行）：官方有它们，只因覆盖窗线程是 `std::thread`；改成 `CreateThread` 之后运行库的线程对象不再被链接。
   - **为什么撤回**：这一格（启动过覆盖窗线程后显式退出）两边本来就都是 `0xC0000409`，本仓不比官方差；改它是偏离官方，又没有裁定。
   - **现在的口径**：线程对象、启动与关停保持批次 `s2a-b2` 的形态（`ghost_cursor_win.cc` 与首稿之前逐字相同），这一格的崩溃保留，与官方逐格相同。
   - **留给用户裁定**：要不要偏离官方去修。改法与证据现成——`CreateThread` 加句柄、另记线程 id 供「在覆盖窗线程自身上被调用」的判断（批次 `s2a-d1` 的现编件即此方案）；代价是产物导入表比官方少上述两项、门禁的口径要跟着改。
5. **本项不动、去留待用户裁定的部分**：§1.2 `B2` 的其余子项（第 [2] 步取消 HoldKey、第 [5] 步 ProvidedPaste 关停与剪贴板还原、第 [6] 步护盾恢复、第 [7] 步释放 `g_uia`、第 [8] 步 COM 配对）与钩子线程生命周期（§11.12 的 D2／D3）；Ghost 覆盖窗线程那一格的退出崩溃要不要偏离官方去修（第 4 条）。

#### 17.4.4 回归用例

1. **源码口径** `test/s2c-exit-safety.node-test.mjs`（钉文字，证明不了产物）：钉住 17.4.3 的每一条——`ElementCacheEntry` 的元素是裸指针、没有 `ComPtr` 成员、带钉住元素成员类型的 `static_assert`；`src/win` 里 `std::thread` 字面恰好三处、对象两个（看门狗里随即 `detach()` 的局部对象；覆盖窗线程的全局对象，声明与构造各一处）、`.join()` 只有 `ghost_cursor_win.cc` 的两处（`EnsureGhostInit()`、`ShutdownGhostOverlay()`）；没有命名空间作用域的 `ComPtr` 对象；`ClearElementCache` 不复存在、清理钩子里不再清缓存；`RegisterElementRef` 登记时 `AddRef`；两处 graveyard 用完后都经 `ReleaseGraveyard`；Owner 线程用 `CreateThread`、以句柄等待；`ghost_cursor_win.cc` 里没有 `CreateThread`、没有 `WaitForSingleObject`（防止未裁定的偏离再进来）。每一条都要做变异检查：把被钉住的写法改回去，用例必须失败。
2. **运行时退出矩阵** `native/reverse/probe-win-exit-states.mjs`（文件名按该目录的惯例；首提时写的是 `exit-matrix-native.mjs`）：一进程一格，先让某个状态活着（`atpoint`／`ghostinit`／`ghost`／`ghosthide`／`paste`／`all`，另加 `load`、`windows` 两种无状态的对照），再显式退出或自然退出，不做任何清理调用；状态没真的到达（比如靶窗没起来、`ghostInit` 返回 false）记 `invalid`，不算通过，整轮也不能判通过。带 `--compare-with` 时参照件同样跑一遍、只记录；本仓崩的格，只有参照件同一格也崩、且退出码相同，才不计失败——官方自己也崩的格，对齐的要求是相同；参照件不崩而本仓崩、挂起、状态没到达，一律失败。它的判定逻辑（状态是否到达、单格结局、整轮结论）是纯函数，另有用例 `test/s2c-exit-states-probe.node-test.mjs`；子进程里「让 Ghost 状态到达并写记录」的那一段也抽成了函数，用假插件走一遍它的用例钉住「记录的写法与判定方对得上」（探针第 3 版的更正，17.4.6 第 1 条）。
   宿主（以 `ELECTRON_RUN_AS_NODE=1` 起子进程的 Electron）按这个顺序取第一个存在的：`--electron`、环境变量 `PROBE_ELECTRON`、环境变量 `ZCODE_ELECTRON_PATH`、仓库根的 `node_modules/electron/dist/electron.exe`（与 `tools/e2e-fork-win.cjs` 的缺省 command 同源）。一个都找不到就报错退出，不退到启动探针的那个进程；`--electron` 指定的文件不存在也报错。2026-12-13 更正：首提在没有给宿主时退到启动探针的那个进程，而插件按 Electron 的 ABI 编译、普通 node 加载不了——CI 那一步正是用普通 node 启动探针、不带 `--electron`，照首提的写法 16 格都会是 invalid。JSON 报告的 `summary.probeSha256` 是探针文件自己的 sha256。这几条同样有用例并做变异检查。

#### 17.4.5 顺带发现、不在本节处理

- 元素缓存的语义与官方还有差别：登记时同键是「保留首条」，官方是「验活通过则替换元素」；本仓有 512 条 LRU 上限，官方没有上限与驱逐；本仓每次序列化新生成一代 ref，官方同键返回同一个 ref。归到元素缓存语义对齐里单独处理，要有官方 arm64 的对照。
- 修复前（批次 `s2a-b2`）每个调用过 `elementAtPoint` 的进程，在退出阶段有 2552 条首次机会的 `0xE06D7363`（抛出方 `uiautomationcore.dll`；自然退出时发生在清理钩子释放元素代理的过程中）；官方是 0。预期它随 17.4.3 第 2 条消失，在 17.4.6 第 2 条里复核，不单独处理。
- UIA 看门狗那个随即 `detach()` 的局部 `std::thread` 与官方的线程形态是否一致，本项没有核实。

#### 17.4.6 验收结果（2026-12-13；推送与 hosted runner 上的结果另记，不预支）

1. **回归用例**：
   - 源码口径 `test/s2c-exit-safety.node-test.mjs` 10 条：对修复前的源码（`75df3a8ca`）过 2、败 8——过的两条是「命名空间作用域没有 `ComPtr` 对象」（修复前就成立）与「Ghost 覆盖窗线程保持官方形态」（修复前后逐字相同）；对修复后全过。变异 36／36 抓住，对照全过。
   - 探针判定逻辑 `test/s2c-exit-states-probe.node-test.mjs` 9 条：变异 48／48 抓住，对照全过。第 7 条（用假插件走真的 Ghost 记录生成）与第 8、9 条（宿主的确定、报告里的探针文件哈希）是验证之中补的，各自都由验证之中暴露的问题逼出来（见第 2 条末）。
   - Helper 包 `test` 脚本里 `node --test` 清单的 32 个文件，node 报 325 条，全过（2026-12-13 更正：这里原写「35 个文件 326 条」，是第一次独立复核指出的——计数脚本把清单结尾的另一条命令 `&& node test/native-link-integrity.mjs` 也带了进去，多出的那 1 条是那个脚本被当成第 33 个文件跑出来的文件级条目；改正后重跑，留档 `s2c-pkg-tests-5.log`）。
2. **运行时**（虚拟机交互会话；原始文件与读数在 `out/cua-native-alignment/e2e-evidence/cua-repin-420/win11-s2c/`，索引是其中的 `README.md`）：
   - **退出矩阵**（17.4.4 第 2 条的工具）：修复前的现编件（批次 `s2a-b2`，`--record-only`）对官方 4.2.0 多出两格崩——`atpoint` 的显式退出（x64 `0xFFFF7003`、arm64 `0xC0000005`）与 `paste` 的显式退出（`0xC0000409`），与 17.4.1 的表一致。修复后的两架构现编件（批次 `s2a-d2`）两腿都是 PASS（`ok=12 crash=4 hang=0 invalid=0`）：`atpoint`、`paste` 的两种退出都是 0（修复前显式退出崩）；Ghost 四格（`ghostinit`／`ghost`／`ghosthide`／`all` 的显式退出）与官方同码地崩 `0xC0000409`（17.4.3 第 4 条，如实记录）；自然退出 8 格本仓全部 0，其中 Ghost 四格官方是 `0xC0000409`。官方自己的读数是 `ok=8 crash=8`；对照读数是「同格同码地崩 4 格、参照件崩而本仓不崩 4 格、本仓多出来的 0 格」。首稿的方案件（批次 `s2a-d1`）16 格全 ok、没有崩，它的代价记在 17.4.3 第 4 条。
   - **首次机会 C++ 异常**（诊断模块 `ec_crashhook`，与调查时同一套）：调用过 `elementAtPoint` 之后的显式退出与自然退出，官方 0／0，修复后 0／0（两架构），修复前 2552／2552（其中重复条 2544；显式退出的进程退出码 x64 -36861、arm64 -1073741819）。17.4.5 第 2 条的预期成立。
   - **卸载清理探针**（`probe-win-env-cleanup.mjs`，各 20 轮，两架构相同）：process 口径本方 0 崩 0 挂起、每轮都有结果，探针判 PASS；worker 口径本方 0 崩 0 挂起 0 无结果，判 ALIGNED。
   - **验证之中修掉的两处探针缺陷**（都是探针的错，不是件的）：第 2 版把 `ghosthide` 两格「收尾时光标已收起」当成没有到达（官方与被测件同样中招），修成第 3 版（提交 `fe6863e10`）后整套重跑。首提在没有给宿主时退到启动探针的那个进程，而 CI 那一步用普通 node 启动——插件按 Electron 的 ABI 编译、普通 node 加载不了，照首提的写法 16 格都会是 invalid；更正为 17.4.4 第 2 条的顺序（提交 `fe23a5f6f`），并按 CI 的原始命令形态（普通 node 驱动、相对路径、不带 `--electron`，布局与 runner 相同）在同一个交互会话里彩排：探针退出码 0、PASS、逐格读数与 x64 腿相同，宿主解析到仓库根的 `node_modules\electron\dist\electron.exe`。
3. **产物**：更正后的现编件两架构 0 Warning／0 Error；PE 门禁 `--strict` 23／23、`--stage=align-4.2.0` **37／37**、CI 入库轨的形态 21／21，对官方的导入差集为空（留档 `out/cua-native-alignment/e2e-evidence/S2a/pe-s2a-d2/`）。首稿的 `s2a-d1` 件就是在这里转红的（36／37，17.4.3 第 4 条）。修复后件的导入表相对批次 `s2a-b2` 逐 DLL 没有差；`GetExitCodeThread`、`WaitForSingleObjectEx` 各 1 处引用，与官方、b2 相同。
4. **批次**（r124，提交 `fe23a5f6f`，被测件 `s2a-d2`；原始文件与读数在 `…/cua-repin-420/win11-r124/`，索引是其中的 `README.md`）：只读套件两架构 **52 MATCH／0 DIFF／0 SKIP**；输入×输出矩阵两架构 **123 格、结构差异 0**（官方与现编件的原始报告逐字节相同）；fork E2E **8／8**；接口门禁两架构「导出面 97 项（预期 97）一致」；用例在三种宿主 × 两种 TEMP 上数字相同——默认 TEMP 17 个文件 153 过／1 败／6 跳过、短路径 7 个文件 85／1／6（比 r123 各多 2 个文件、19 条，多的正是两个新用例，全过；那 1 败是 `restored-smoke` 缺 `zod`，从 r123 起每批相同的暂存环境限制，没有修绿）；针对性探针对本批现编件两腿 **36／36**（r123 对 `s2a-b2` 是 35／36，转绿的正是「探针进程退出码是 0」）；两腿的退出矩阵都是 PASS，报告里的探针文件哈希等于提交里那一份。
5. **CI**：x64 的 `addon-parity` 作业加一步运行时退出矩阵，对照官方 x64 件判定（arm64 件在 x64 runner 上跑不了，不加）；命令形态已在第 2 条彩排。结果（2026-12-13 补记）：推送的 `db91f403d` 的运行 `49068419871` 是 8／9——`CUA smoke + helper bundle (ubuntu)` 死在 `Install dependencies` 一步，pnpm 报 `ERR_PNPM_ENOENT`（把 `node_modules/tsup/node_modules/` 下的临时目录改名成 `esbuild` 时找不到文件），发生在任何构建之前；x64 作业（含 `Exit-state matrix (8 states x explicit/natural exit, vs official)` 一步）与其余 7 个作业通过。没有自行重跑，也没有进一步归因；之后提交 `02ee817b2` 的运行 `49079190760`（含本块的代码）9／9 全绿，同一作业通过。

### 17.5 S2a-丙 第二块：导出函数名与三处小差异回官方（2026-12-13 施工；分歧台账 116 第四块）

#### 17.5.1 对 17.2.6、17.3 的更正（逐条重读；证据与地址见 `out/cua-native-alignment/s2a-prep/findings-s2d.md`，不入库）

重读的对象是官方 4.2.0 x64 件（sha256 `e29b9901…c346c`）；运行时事实来自虚拟机 Session 0 里加载官方与现编件的只读探针（两架构）。

| 17.2.6／17.3 的原记法 | 重读结论 |
| --- | --- |
| `classifyPostMessageDelivery`：官方没有给它挂函数，我方登记成了函数 | **不成立。** 官方挂的就是函数。初始化函数 `0x180048afc`–`0x180048b75` 是正常路径（`napi_create_function`、名字传空 → `napi_add_finalizer` → `jmp 0x180048bc5`，跳过两条清零指令），那两条清零只在失败路径上顺序落到；`0x180048bc5` 处 `Set(exports, "classifyPostMessageDelivery", 函数值)`，运行时键序里它是第 63 个键、紧挨 `elementAtPoint`。官方用的是 lambda 写法（专用 thunk `0x180050ab0` 不读回调指针，直接调 lambda 体 `0x1800491c0`），我方是具名函数。原记法只看了 `Set` 之前的十几条指令。 |
| 命中测试回退路径里，我方候选的取舍多一个「矩形包含坐标」的判断 | **不成立。** 官方的候选判定 `0x18002f410(el, x, y, out)` 第 3 步就是它（`x < left`、`x > right`、`y < top`、`y > bottom` 任一成立即否）。完整的判定是：控件类型属于 9 类（Button、CheckBox、Hyperlink、ListItem、MenuItem、RadioButton、TabItem、TreeItem、SplitButton；跳转表 `0x2f578`／`0x2f570`，其余 23 类都落到否）→ 取矩形 → 闭区间包含坐标 → Invoke 或 ExpandCollapse 模式取得到。我方 `HitContainsPoint` 与它的细差只有三条：半开区间、多了「宽或高 ≤ 0 即否」、模式探测用 `GetCurrentPatternAs`。 |
| `0x18002fd33` 的 `cmp byte ptr [rax],0` 在读什么还没有弄清 | 读的是**取消标志**。命中测试线程体 `0x18002f730` 的 `this` 是状态对象；`+0` 是指向取消标志对象的指针，其首字节非 0 就放掉候选、结果码 5（`0x18002ff99`）。同一个指针还作为实参传给两个守卫的构造函数 `0x180073db0`、`0x180074240`。 |
| `listWindows`：我方经 `MakeWindowEntry` 取映像路径，官方不取路径 | **不成立。** 我方 `listWindows` 走 `EnumVisibleAppWindows` → `BuildWindowObject`，不经过 `MakeWindowEntry`；取路径的入口构造器只被 `listApplications`、`applicationInfo`、`applicationInfoByAumid`、`captureApp` 调用，与官方 `0xfd30` 的四个调用者相同。 |
| 官方件里有 14 条 `…\cppwinrt\winrt\…` 的断言文件名字串，我方没有 | 不是断言。「14」是其中一条字串被引用的次数。去重后一共 4 条源文件路径：`winrt\base.h`（引用 6 次）、`Windows.Foundation.h`（3 次）、`Windows.Graphics.Capture.h`（14 次）与 17.3 的那条项目路径（2 次）。它们来自 C++/WinRT 的 `slim_source_location`——`check_hresult` 与 `hresult_error` 构造函数的默认实参，用 `__builtin_FILE()`／`__builtin_LINE()` 记调用点，只在 `__cpp_lib_source_location` 有定义（C++20 模式）且没有定义 `WINRT_NO_SOURCE_LOCATION` 时启用（Windows SDK 10.0.26100.0 的 `winrt\base.h` 第 200–217 行）。官方版本横幅是 `C++/WinRT version:2.0.250303.1`，本仓（虚拟机现编）是 `…303.5`。 |
| 17.3：官方在 `screen_capture_win.cc` 里有一处带 `__FILE__` 的代码，我方没有对应物 | 同一个机制：项目自己源文件里的调用点。 |
| （本次新增）导出面 | 两边都是 97 个自有键、集合相同、全是函数、`fn.length` 都是 0、描述符标志相同；**`fn.name` 不同——官方 97 个都是 `''`，我方是导出名**。另有键的登记顺序不同（官方按初始化顺序，我方按字母序），只影响 `Object.keys` 的枚举顺序。 |

#### 17.5.2 本块的改动

1. **导出函数不带名字。** 官方两处造函数值都不传名字（外联副本 `0x18004a3c0` 与初始化函数里的内联副本，都是 `napi_create_function(env, 空, -1, …)`）。我方 `ax_win_module.cc` 的登记 lambda 写的是 `Napi::Function::New(env, cb, name)`，第三参就是 `utf8name`，改成 `Napi::Function::New(env, cb)`。
   - 行为变化：97 个导出的 `fn.name` 从导出名变成 `''`。本仓 Helper 的 TypeScript 源没有读原生函数 `.name` 的地方，也没有遍历原生键的代码；异常栈里原生帧的名字随之与官方相同。
2. **`displays` 的 DPI 回退。** 官方（`0x18001db5d`–`0x18001dbb7`）把 x、y 的初值都置 96，`GetDpiForMonitor` 返回负值才把 x 置回 96，全程不调 `GetDeviceCaps`。我方初值是 0、失败置 0、为 0 时取回调 DC 的 `LOGPIXELSX`，改成官方写法。
   - 行为变化：只在 `Shcore.dll` 或 `GetDpiForMonitor` 取不到的系统上可达（那时一律 96）；Windows 10／11 上不可达。
3. **写值的三处。** 官方 `0x180011200`；我方 `WriteElementValue`。
   - 长度上限量的是 UTF-8 串的字节数（入口 `cmp qword ptr [rdx+0x10], 0x10000`），我方量的是转成 UTF-16 之后的单元数，改成量 `value_utf8.size()`。行为变化：UTF-8 长度超过 65536 字节、UTF-16 长度不超过 65536 的值（多字节字符的大段文本）官方拒绝，我方原先会尝试写，改后拒绝。
   - 取模式用 `GetCurrentPattern(UIA_ValuePatternId, &p)`（元素虚表下标 16），拿裸的 `IUIAutomationValuePattern*` 调 `get_CurrentIsReadOnly`、`SetValue`；我方用的是 `GetCurrentPatternAs`（下标 14）。失败时「不支持」的判定（`0x80040204`、非负、`0x80004002` 三者之一）不变。
   - 宽字符转换保持 `Widen()`（按显式长度）。官方用 `c_str()` 加 `-1`，差别只在值里带 NUL 字节时中间宽串的内容；两边最后都在第一个 NUL 处截止，送进 `SetValue` 的 BSTR 相同。
4. **接口门禁加一项（产物级回归）。** `tools/check-ax-native-interface.mjs` 用 Windows 清单时，在键集合比对之后检查每个导出都是函数、`name === ""`、`length === 0`，不满足就列出键与实际值并以非零退出。依据是上表最后一行的官方实测。macOS 清单不加（mac 侧官方件的同项事实还没有实测，归 S3a）。

#### 17.5.3 记录下来、不在本块处理的

- **命中测试专项（单独一块）**：命中成功后的叠加层点击回放（官方 `0x18002ff11`–`0x18002ff75`：按「会话串非空 → `0x18005fd70(x, y, pid, hwnd, 串)`；否则 hwnd 非空 → `0x18005f8e0(x, y, pid, hwnd, 1)`；否则 pid 非空 → `0x18005f8e0(x, y, pid, 0, 0)`；否则 `0x18005f640(x, y)`」，受叠加层总开关门控），我方这条路径只调了 `MarkMutation()`；取消标志对象与两个带它的守卫（我方只有一个 `ScopedBackgroundFocusShield`）；回退循环里我方多出的取消检查；候选判定的三条细差；模式调用形态 4 处；完整性级别检查的逐条核对；导出的参数（会话串的来源）。
- **`WriteElementValue` 的另外两处（第四块的独立复核指出；施工方重读官方 `0x180011200` 确认；下一个代码块里修）**：官方调完 `get_CurrentIsReadOnly`（`0x180011332`）之后，返回码为负**照样往下走**去写（`0x180011337` 的 `js` 直接跳到 `0x180011350`），只有返回码非负且只读标志非 0 才放掉（`0x180011339`–`0x18001134b`）；我方是返回失败码或只读都放掉（`ax_win_uia.cc` 的 `FAILED(ro_hr) || read_only != FALSE`）。`*out_attempted` 官方是在 `SysAllocString` 成功之后才置位（`0x180011361`–`0x180011366`；分配失败走 `0x180011389`、记 `E_OUTOFMEMORY`、不置位），我方在分配之前就置位。两处都不是第四块引入的（对 `db91f403d` 的版本同样成立）；取证笔记 `findings-s2d.md` 第 4 节「之后……本仓相同」那一句已据此更正。（2026-12-13 第五块收尾时补一句：第五块的范围只有变更序号一项，这两处没有动，顺延到第六块，连同回归用例一起修。）
- **第五块开工前取证新发现的（2026-12-13；证据在 `out/cua-native-alignment/s2a-prep/findings-s2e.md`，不入库；各自另立一块，口径与验收写到那一步时再定）**：
  - **变更序号的计入时机。** 官方有 28 个导出经「变更型蹦床」（登记辅助函数 `0x180049080` → `0x180050b70`）登记，每次调用在入口无条件 +1（含门禁未就绪、参数非法的调用）。本仓 `input_hook_win.cc` 的 19 个相同；`ax_win_uia.cc` 的 9 个（`performAction`、`setValue`、`setFocused`、`selectText`、`scrollElement`、`elementPatternCallAsync`、`setValueReadbackAsync`、`hitTestInvokeAtPointAsync`、`invokeAcceleratorAsync`）入口不计、改成事后按成败计；写剪贴板成功之后还多计一次（官方的 28 个里没有剪贴板导出）。`windowsOperationScene` 会把这个序号当数字返回，`clickAtPoint` 的关联门控也读它。
  - **`hitTestInvokeAtPointAsync` 与 `invokeAcceleratorAsync` 两条工作类路径**：入口参数校验的上限（`hitTestInvokeAtPointAsync`：官方 windowId ≤ 2^64（`0x18003037e`）、pid 只要是正整数、没有上限；`invokeAcceleratorAsync`：官方 windowId ≤ 2^64（`0x180039eac`）、pid ≤ INT32_MAX（`0x180039efb`）；本仓两个入口都按 `IsValidPosWindowId`（2^53）与 `IsValidPosPid`（UINT32_MAX）判，`kMaxSafeInt` 的注释把官方 `0x1800afe18` 的 2^64 读成了 2^53）、入口取会话串（官方 `0x18005f010`，两个入口都有，本仓没有）、回退循环里本仓多出的取消检查、候选判定的三条细差、调用成功后的叠加层回放（官方按「会话串 → hwnd → pid → 都没有」分派，两个工作类都有，本仓没有）、两个护盾（官方同时挂两层并把取消标志交给护盾，本仓只挂第一层）。
  - 官方 4.0.0 与 4.2.0 的 x64 件 `.text`、`.data`、`.pdata`、`.reloc`、`.rsrc` 逐字节相同，`.rdata` 只差调试目录里的 32 个字节（PDB 的 GUID 与 age）。按 4.0.0 的件读到的代码行为对 4.2.0 继续有效；上面这些差异都不是版本差异。
  - 其余导出各自的参数校验上限（官方的 2^64、2^63、2^53−1、INT32_MAX 四个常量共 50 处引用）还没有逐个对。
- **语言标准（待用户裁定）**：官方按 C++20 编（`slim_source_location` 的字串在，且 node-gyp 工具链缺省给 `-std:c++20`）；我方 `binding.gyp` 显式 `/std:c++17` 并摘掉工具链的 `-std:c++20`（§2 定的 C++17）。两者目前已知的外部可见差别只有：二进制里多出调用点文件路径与行号（路径前缀由构建机决定，对不齐）、`hresult_error::message()` 的文案带位置信息。改不改是 §2 既定口径的变更，本块不动。
- **导出键的登记顺序（待用户裁定）**：只影响 `Object.keys` 的枚举顺序，没有代码依赖。
- 17.4.5 已记的元素缓存语义、UIA 看门狗线程形态，以及官方工作线程的 COM 配对形态、钩子线程生命周期、`.text` 体积归因、清理路径 21 处的归属、`readElement` 回读代次、`native/reverse/README.md` 的过期表述。

#### 17.5.4 验收结果（2026-12-13；推送与 CI 的结果另记）

1. **回归用例**（`test/s2d-exports-small-diffs.node-test.mjs`，8 条；留档 `out/cua-repin-420/plugins-420/unify/`，不入库）：
   - 源码口径 3 条（登记 lambda、`displays` 的回退、`WriteElementValue` 的三处）与门禁的行为 5 条（用假插件走真的门禁脚本：导出全为无名函数时通过并报出形态一行；有一个带名字、`length` 不是 0、不是函数时失败并报出那个键；macOS 清单不核形态）。对修复前的源码（`db91f403d`）过 1、败 7，对修复后全过（`s2d-red-before.log`、`s2d-green-after-1.log`）。
   - 变异 18／18 抓住，对照全过（`s2d-mutation-2.log`，脚本 `scripts/r3b/s2d-make-mut.py`）。第一次跑把「失败明细不报键名」这一个变异的期望写窄了（列了 1 条，实际会有 3 条失败），是期望写错、不是用例漏了；那份日志留作 `s2d-mutation-1.log`，更正期望后重跑。
   - Helper 包 `test` 脚本里 `node --test` 清单的 33 个文件，node 报 333 条，全过（`s2d-pkg-tests-1.log`）。
2. **产物**（批次 `s2a-d3`；留档 `out/cua-native-alignment/e2e-evidence/S2a/`，不入库）：树是提交 `0a1f5f5cf`，两个包的 1151 个受跟踪文件逐个与 blob 相同（`stage-d3/`、`recheck-stage-d3.log`，独立的复核脚本同第三块）；虚拟机里两架构 0 Warning／0 Error（`build-s2a-d3.log`）；x64 768,000 字节（与上一批相同）、sha256 `9b4397c1…`，arm64 897,024 字节（上一批 897,536）、`e88c83ea…`。PE 门禁（`pe-s2a-d3/`）：`--strict` 两架构 23／23、`--stage=align-4.2.0`（带官方参照件）**37／37**、CI 形态 21／21；对官方的导入差集为空（x64 245 项／12 个 DLL，arm64 237 项／12 个 DLL）；对上一批 `s2a-d2` 的导入表逐 DLL 没有差（`import-diff-d2-vs-d3.txt`）。
3. **运行时**（虚拟机）：
   - 导出面探针（17.5.1 所用的那一个，第 2 版）对 `s2a-d3` 在 Session 0 里两架构各跑一遍（`…/cua-repin-420/win11-s2d/`，读数 `run/read-d3.out`，结论 `S2D_READ_OK`）：97 个自有键、键集合相同、逐键的 `name`／`length`／描述符标志与官方差异 0（修复前的 `s2a-d2` 是 97 个键都差在 `name`）。键的登记顺序仍不同（17.5.3）。
   - 批次 r125（提交 `0a1f5f5cf`，被测件 `s2a-d3`；原始文件与读数在 `…/cua-repin-420/win11-r125/`，索引是其中的 `README.md`；交互会话三条腿的用时：node 20 秒、x64 271 秒、a64 221 秒）：
     - 只读套件两架构 **52 MATCH／0 DIFF／0 SKIP**；输入×输出矩阵两架构 **123 格、目录 123 格、结构差异 0**（官方与现编件的原始报告逐字节相同）；fork E2E **8／8**（交互会话的 4 次探测为交互会话、`list_applications → 8 个应用`；Session 0 的 4 次探测为非交互、`list_applications` 按官方语义 fail-closed；都自然退出 0）；Session 0 的接口门禁（`r125-s0-if2-{x64,arm64}.log`，rc 都是 0）两架构都是三行：「导出面: 97 项（预期 97） 一致」、新加的「导出函数形态: 97 项都是无名函数、length 0」、「源码 native.* 调用点: 128 个名字，全部可解析」。
     - 用例在三种宿主 × 两种 TEMP 上数字相同——默认 TEMP 18 个文件，过 161／败 1／跳过 6；短路径 TEMP 8 个文件，过 93／败 1／跳过 6（比 r124 各多 1 个文件、8 条，多的正是新用例 `s2d-exports-small-diffs`，六处都是 8 条全过；那 1 败是 `restored-smoke` 缺 `zod`，暂存环境的限制，从 r123 起每批相同，没有修绿）。rc 文件共 109 个：rc=0 的 103 个、rc=1 的 6 个（就是那 1 败 × 6 处）。
     - 退出矩阵：两腿都是 **PASS**（`ok=12 crash=4 hang=0 invalid=0`；Ghost 四格与官方同码地崩 `0xC0000409`，其余 12 格都是 0；官方自己是 `ok=8 crash=8`；对照 same 4／better 4／worse 0），探针退出码 0，报告里的探针文件哈希等于提交里那一份（`0c02f083…`）——与 r124 相同。
     - 卸载清理探针：两腿的 process 口径都是 **PASS**（官方、本方各 20 轮，0 崩 0 挂起），worker 口径都是 **ALIGNED**（各 20 轮，0 崩 0 挂起 0 无结果）——与第三块的结果相同。
     - 针对性探针（`r125-probe.mjs`，在 r124 的四项之外多出导出函数形态、写值上限两段；三个件各一个进程）：对本批现编件两腿都是 **65／65**（r124 对 `s2a-d2` 是 36 项；多出的 29 项是导出函数形态 4 项、写值上限 25 项），六个探针进程的退出码都是 0，报告里的被测件 sha256 等于现编件清单。上一批的现编件 `s2a-d2` 与官方恰好只差两项——导出函数形态（97 个函数都带名字）、写值上限逐例。
     - 写值上限的逐例读数（官方／`s2a-d2`／`s2a-d3`；括号里是靶窗进程自己报的文本长度，两腿相同）：3 万个 3 字节字符（90000 字节／30000 个 UTF-16 单元）拒绝（0）／写入（30000）／拒绝（0）；65536 个 ASCII 字符三方都写（65536）；65537 个 ASCII 字符三方都拒（0）；21845 个 3 字节字符（65535 字节）三方都写（21845）；再加 1 个 ASCII 字符正好 65536 字节，三方都写（21846）；再加 2 个（65537 字节／21847 单元）拒绝／写入（21847）／拒绝；16384 个 4 字节字符（65536 字节／32768 单元）三方都写（32768）；16385 个（65540 字节／32770 单元）拒绝／写入（32770）／拒绝。官方的分界线正好在 65536 字节，`s2a-d3` 与官方逐例相同；`s2a-d2` 的分界线在 65536 个 UTF-16 单元。
4. **CI**（2026-12-13 补记）：提交 `02ee817b2` 的运行 `49079190760` 9／9 全绿；x64 的 `Win32 addon rebuild + parity` 作业里接口门禁（`Native addon interface gate (97 exports)`）与退出矩阵（`Exit-state matrix (8 states x explicit/natural exit, vs official)`）两步都通过。

### 17.6 S2a-丙 第三块：变更序号的计入时机回官方（2026-12-13 施工；分歧台账 116 第五块）

#### 17.6.1 官方 4.2.0 x64 的事实，以及对 17.5.3 的更正

对象与 17.5.1 是同一份官方 4.2.0 x64 件（与 4.0.0 的件代码相同，17.5.3）。地址与反汇编片段见 `out/cua-native-alignment/s2a-prep/findings-s2e.md` 第 4、9、11 节（不入库）；函数范围按异常目录的函数表查（工具 `s2a-prep/tools-s2e/pe-pdata.py`）。

| 主题 | 地址 | 事实 |
| --- | --- | --- |
| 计数器 | `0x1800c6138` | `.data` 里按零填充加载的 64 位全局量（在节的原始数据之外），没有构造代码，初值 0。全件对它的代码引用只有四处：`__security_init_cookie` 把它的地址混进安全 cookie（`0x18000162c`，不是初始化）；读 `0x18001c714`（点击关联门控，拿证明里的序号加 1 与它比）；读 `0x18002c32e`（转成 double，放进 `windowsOperationScene` 的返回对象）；写 `0x180050b9d`。除此之外没有任何指令写它，工作线程里也没有；按 8 字节地址与 4 字节 RVA 在全件里搜，也没有存着它的地址的数据。 |
| 变更型蹦床 | `0x180050b70`–`0x180050bd3` | `0x180050b82` 造出 `CallbackInfo`；`0x180050b9c`–`0x180050b9d` 是 `lock inc qword ptr [0x1800c6138]`；`0x180050bb1` 才 `call rax` 去调真正的回调。加 1 发生在 JS 线程上，先于回调里的一切（门禁、参数校验）。 |
| 登记 | 辅助函数 `0x180049080`，`0x1800490dc` | 初始化函数经它登记 28 个导出（全件调用 28 处，名单留档 `s2a-prep/xrefs/s2e-reg-28.txt`）；它造函数值时写的蹦床就是 `0x180050b70`。 |

28 个导出：postMessageClickAsync、postMessageCharAsync、postMessageKeyAsync、postMessageScrollAsync、postMessageDragAsync、invokeAcceleratorAsync、setValueReadbackAsync、hitTestInvokeAtPointAsync、elementPatternCallAsync、performAction、setValue、setFocused、selectText、scrollElement、clickAtPointAsync、clickAtPoint、moveTo、scrollAt、drag、mouseDown、mouseUp、typeTextGlobal、typeTextGlobalAsync、pressKeyGlobal、keyDownGlobal、keyUpGlobal、holdKeyGlobal、holdKeyGlobalAsync。

**口径**：这 28 个导出每次调用加 1，不看结果——门禁未就绪、参数非法、动作失败、异步任务还没开始跑，都照计，一次调用只计一次；其余 69 个导出与所有工作线程都不碰计数器。

读它的两处决定了这个序号对外可见。`windowsOperationScene` 把它当数字返回；Helper 的 `associateWindowsMenu` 与 `advanceWindowsMenuAssociation` 要求「后一次取的场景正好比前一次多 1」、`revalidateWindowsMenuFacts` 要求「当前值等于证明里的值」（`packages/zcode-cua-helper/src/lib/windows-operation-association.ts`，还原自官方）。`clickAtPoint` 的关联门控要求它等于「证明里的序号加 1」（§11）。

**对 17.5.3 的更正**（原文保留不动）：

| 17.5.3 的原记法 | 重读结论 |
| --- | --- |
| 成功后的叠加层回放「官方按『会话串 → hwnd → pid → 都没有』分派，两个工作类都有，本仓没有」——写在「`hitTestInvokeAtPointAsync` 与 `invokeAcceleratorAsync` 两条工作类路径」那一条里 | **成员记错了。** 官方有回放的工作类是命中测试与 `elementPatternCallAsync` 两个，快捷键那个没有。把全件对三个回放函数（`0x18005fd70`、`0x18005f8e0`、`0x18005f640`）的调用点逐个按函数表归并，只有四处：`PerformClick` 尾部（`0x18001c34f`–`0x18001c38f`，本仓已对）；命中测试工作类（`0x18002ff3c`–`0x18002ff75`）；`elementPatternCallAsync` 的工作类（函数 `0x180031240`–`0x1800317a6`，回放在 `0x1800316f7`、`0x180031712`、`0x180031719`，另有 funclet `0x180031193` 里的 `0x180031210`、`0x180031217`）；Ghost 模块里的函数 `0x180060ed0`–`0x180061247`（`0x18006113c`），是哪个导出还没有读。认 `0x180031240` 那个函数是 `elementPatternCallAsync` 的依据：同一函数里有 `invoke_double` 的串比较（`0x18003142f`）、双次调用之间 40ms 的等待（`0x1800314f0`–`0x18003153d`）、带取消标志的两个护卫构造（`0x180031493`、`0x1800314a7`）。`invokeAcceleratorAsync` 的工作类（线程体 `0x18004b4a0`–`0x18004b7f5`）里没有回放。`elementPatternCallAsync` 那一条路没有「hwnd 非空」的一支（传给回放函数的 hwnd 恒为 0）。 |

#### 17.6.2 本仓现状与差别

`MarkMutation()`（`ax_win_state.cc`）就是那个加 1。本仓 28 个导出里（读数留档 `s2a-prep/xrefs/s2e-ours-mark-28.txt`）：

- `input_hook_win.cc` 的 19 个与官方相同：入口第一句（门禁之前）`MarkMutation();`，函数里没有第二处。
- `ax_win_uia.cc` 的 9 个不同：入口不计，改成事后、按成败计。

| 导出 | 现在在哪计（`ax_win_uia.cc`） | 与官方的差别 |
| --- | --- | --- |
| `performAction` | 动作成功之后（`:986`） | 失败、参数非法、元素无效、门禁未就绪的调用都不计 |
| `setValue` | 写成功之后（`:1007`） | 同上 |
| `setFocused` | 落焦成功之后（`:1084`、`:1099`）；物理点击回退的那一支成功时也不计 | 同上 |
| `selectText` | 选中成功之后（`:1061`） | 同上 |
| `scrollElement` | 滚动成功之后（`:1213`） | 同上 |
| `elementPatternCallAsync` | 工作线程里、每次模式调用之前（`:2330`，双次调用就是两次）；看门狗超时另计一次（`:2345`） | 入口不计；计在工作线程上，晚于调用返回；一次调用可以计两次 |
| `setValueReadbackAsync` | 工作线程里写成功之后（`:2163`）、`WM_SETTEXT` 回退写成功之后（`:2093`）；看门狗超时另计一次（`:2188`） | 同上 |
| `hitTestInvokeAtPointAsync` | 工作线程里取到模式并调用之后（`:2581`，不论调用成败）；看门狗超时另计一次（`:2592`） | 同上 |
| `invokeAcceleratorAsync` | 工作线程里调用之后（`:2717`）；看门狗超时另计一次（`:2732`） | 同上 |

第 10 处：`clipboard_win.cc:364`，写剪贴板的工作类在写入成功之后 `MarkMutation()`，注释说「官方二进制此路径不递增任何序号；该序号仅供后续写变更检测使用，无对外可观测差异」。前半句对（官方的 28 个里没有剪贴板导出），后半句不对——17.6.1 的两个读处都读它。

另有三处注释与官方不符，随本块改正：`ax_win_uia.cc:902`「Pattern 缺失或调用失败一律返回 action_failed，成功时登记 MarkMutation」；`ax_win_uia.cc:2326`–`2328`「官方 0x18003154f..0x180031625：实际派发 Pattern 调用前先置 possibly_sent 并登记 MarkMutation」（前半句对：`0x18003154f` 把结果码置 1；后半句不对：官方全件只有蹦床那一处写入）；`clipboard_win.cc:363`。

#### 17.6.3 本块的改动

1. **9 个导出的入口加 1。** `ax_win_uia.cc` 的 `performAction`、`setValue`、`setFocused`、`selectText`、`scrollElement`、`elementPatternCallAsync`、`setValueReadbackAsync`、`hitTestInvokeAtPointAsync`、`invokeAcceleratorAsync` 都在 `Napi::Env env = info.Env();` 之后、门禁之前加一句 `MarkMutation();`，与 `input_hook_win.cc` 的 19 个同一写法。
2. **删去 15 处事后计入**：17.6.2 表里的 `:986`、`:1007`、`:1084`、`:1099`、`:1061`、`:1213`、`:2093`、`:2163`、`:2188`、`:2330`、`:2345`、`:2581`、`:2592`、`:2717`、`:2732`。
3. **写剪贴板不再计入**：删 `clipboard_win.cc:364`。
4. **三处注释改正**（17.6.2 末段）。
5. **不动的**：`MarkMutation()` 的定义与返回值；`input_hook_win.cc` 的 19 处；`ax_win_state.cc` 的 `SendTaggedInput`（`:303`）与 `SetTaggedCursorPos`（`:309`）里各一处——这两个函数除声明与定义外没有引用（死代码），官方全件没有第二处写入，它们不是官方形态；本块不删，用例钉住「没有调用方」。

行为变化（JS 可见）：

- 这 9 个导出在门禁未就绪、参数非法、动作失败时，变更序号也加 1；`setFocused` 的物理点击回退那一支成功时也加 1。
- 4 个异步导出在调用返回的那一刻序号已经加 1（原先要等工作线程跑到那一步）；看门狗超时不再多加一次。
- 写剪贴板不再动这个序号。
- 按两边的代码推得（本块不做端到端验证）：菜单操作关联在前一次取场景与投递之间夹了一次失败的调用时，现在与官方一样判 `competing_input`；`clickAtPoint` 的关联门控同理。

#### 17.6.4 回归用例与验收计划

> **指引（2026-12-13）**：实际做法与本计划有几处不同（靶窗脚本、失败一组与成功一组的成员、对照取哪几例、写剪贴板一例的做法、`invalid` 的记法、Session 0 两腿跑哪几组），更正表在 §17.6.6 末尾。**下文原文保留不动。**

1. **源码口径** `test/s2e-mutation-sequence.node-test.mjs`（钉文字，证明不了产物），加进 Helper 包 `test` 脚本的 `node --test` 清单：
   - 名单取自登记表：从 `ax_win_module.cc` 解析 `reg("名字", ax_win::函数)`，17.6.1 的 28 个导出名都在表里。
   - 这 28 个函数都以 `Napi::Env env = info.Env();` 加 `MarkMutation();` 开头（在第一条 `if` 之前），函数体里 `MarkMutation(` 恰好出现一次。
   - `src/win` 里 `MarkMutation(` 的出现位置只有三类：28 个入口、`ax_win_state.cc` 里的定义、`SendTaggedInput` 与 `SetTaggedCursorPos` 里各一处；且这两个函数除声明与定义外没有引用。
   - `clipboard_win.cc` 里没有 `MarkMutation`。
   - 每一条都做变异检查：去掉一个入口的计入、把它挪到门禁之后、在工作类或剪贴板里加回一处、给不在名单里的导出加一处、从登记表里拿掉一个名字、入口计两次、把入口那句改成注释、在别处引用这两个函数之一——用例都必须失败。
2. **运行时**（虚拟机；批次 r126 的针对性探针 `r126-probe.mjs`，在 r125-probe 上多一段 `mutationSequence`）：腿是交互会话的 x64 与 arm64、Session 0 的 x64 与 arm64；三个件各一个进程——官方 4.2.0、上一批现编件 `s2a-d3`（修复前）、本批现编件 `s2a-d4`（修复后）。读数用 `windowsOperationScene(靶窗, 靶窗).mutation_sequence`，靶窗是 r125 的写值靶窗（`r125-editbox.ps1`）与 charmap。每一例记调用前、调用刚返回时、异步的等它结算之后三个读数与返回值。
   - 门禁未就绪（Session 0）：9 个导出各调一次，期望返回门禁结果。
   - 参数非法、同步返回：类型错（`illegal_argument` 或 TypeError）、`elementPatternCallAsync(0n, 0, …)`、`setValueReadbackAsync(0n, 0, …)`、`hitTestInvokeAtPointAsync(0, 0, …)`、`invokeAcceleratorAsync(0, 0, …)`。
   - 元素无效或动作失败（交互会话）：五个同步导出传无效 ref；`performAction` 对编辑框（没有 Invoke）与静态文本；`setValue`、`selectText` 对静态文本；两个按窗口的异步导出传 pid 不符的窗口、传靶窗里没有的和弦。
   - 成功（对照）：`setValue`、`selectText`、`setFocused`、`scrollElement` 对编辑框；`elementPatternCallAsync`、`setValueReadbackAsync`（元素指针经 `winAxElementFromToken` 取，用完 `winAxElementRelease`）；命中测试三例（r125-probe 已有的直接命中与两个回退）；`clickAtPoint` 一例（`input_hook_win.cc` 那 19 个的对照）。
   - 写剪贴板：`writeClipboardText` 与 `writeClipboardTextAsync` 各一次。写之前读剪贴板现有的格式，只有空或纯文本才跑，跑完还原；否则这一例记跳过并计进覆盖缺口。
   - 判定：修复后的件与官方逐例的三个读数、返回值都相同才算过；「门禁未就绪」「参数非法」「元素无效或动作失败」「写剪贴板」四组里修复前必须至少各有一例与官方不同（否则这一段没有显示出修复前后的差别，判失败）；「成功」一组三个件必须全同。状态没到达（靶窗没起来、场景读不出来）记 `invalid`，不算通过。
3. **产物**：现编批次 `s2a-d4`，PE 门禁三轨与对官方的导入差集照前几块的做法；提交后检查（黄金对照、typecheck、lint、`verify:pre-push`、`test:engineering`）对 post36。
4. **独立复核**之后才推送；CI 另记。

#### 17.6.5 记录下来、不在本块处理的

- 官方 arm64 件只做运行时对照，没有静态分析（同 17.4.2）。
- 看门狗超时那一次计入的差异触发不了（要让模式调用卡住 4 秒），只有源码口径。
- `SendTaggedInput` 与 `SetTaggedCursorPos` 的死代码（删不删）。
- 17.5.3 已记的命中测试与 `elementPatternCallAsync` 两条工作类路径的其余差异（含成功后的回放）、Ghost 模块里 `0x180060ed0` 那一处回放，归第六块。

#### 17.6.6 验收结果（2026-12-13；六个提交的推送与 CI 见第 5 条，用例修复的复核、推送与 CI 见第 6 条）

1. **回归用例**（`test/s2e-mutation-sequence.node-test.mjs`，5 条；留档 `out/cua-repin-420/plugins-420/unify/s2e/`，不入库）：
   - 五条对应 17.6.4 第 1 条的四项：名单取自登记表（S2e-1）；28 个导出都在入口、门禁之前计入，函数体里只计一次（S2e-2）；`src/win` 里 `MarkMutation(` 的调用点只有这 28 个入口（S2e-3）；`SendTaggedInput` 与 `SetTaggedCursorPos` 除声明与定义外没有引用、写剪贴板不计（S2e-4、S2e-5）。
   - 对修复前的源码（`9f5044342`）过 2、败 3（S2e-2、S2e-3、S2e-5；`s2e-red-before.log`）。代码改完后第一次跑是过 4、败 1（`s2e-green-after-1.log`）——败的 S2e-3 是用例自己的错：它把两处死代码都算在 `SendTaggedInput` 里，实际 `ax_win_state.cc:309` 在 `SetTaggedCursorPos` 里（取证笔记 `findings-s2e.md` 第 9 节的同一个错，已在该笔记追加 11.3 更正）。改正用例后 5／5（`s2e-green-after-2.log`、`s2e-green-after-3.log`）。
   - 变异 15／15 抓住、对照全过，跑了五次（`s2e-mutation-1.log` 到 `-5.log`，脚本 `scripts/r3b/s2e-make-mut.py`）。前三次的「修复前」引用的是规格提交返修前的旧提交号（`7cb103388`，已被 `9f5044342` 取代、之后会被回收），后两次是 `9f5044342`；五次结果相同。15 个变异覆盖 17.6.4 第 1 条列的八种：去掉一个入口的计入（M1、M7）、挪到门禁之后（M2）、在工作类或超时分支里加回（M3、M4、M12、M14、M15）、剪贴板里加回（M5）、给不在名单里的导出加一处（M6）、从登记表里拿掉一个名字（M8）、入口计两次（M10）、入口那句改成注释（M11）、在别处引用两个死代码函数之一（M9、M13）。
   - Helper 包 `test` 脚本里 `node --test` 清单的 34 个文件，node 报 338 条，全过（`s2e-pkg-tests-2.log`）。
2. **产物**（批次 `s2a-d4`；留档 `out/cua-native-alignment/e2e-evidence/S2a/`，不入库）：树是提交 `39f1ffb27`，两个包的 1152 个受跟踪文件逐个与 blob 相同（`stage-d4/`、`recheck-stage-d4.log`）；虚拟机里两架构 0 Warning／0 Error（`build-s2a-d4.log`）；x64 768,000 字节（与上一批相同）、sha256 `e098d28c…`，arm64 897,024 字节（与上一批相同）、`bd5a85c6…`。PE 门禁（`pe-s2a-d4/`）：`--strict` 两架构 23／23、`--stage=align-4.2.0`（带官方参照件）**37／37**、CI 形态 21／21；对官方的导入差集为空（x64 245 项／12 个 DLL，arm64 237 项／12 个 DLL）；对上一批 `s2a-d3` 的导入表逐 DLL 没有差（`import-diff-d3-vs-d4.txt`）。
3. **运行时**（虚拟机）：
   - 批次 r126（提交 `39f1ffb27`，被测件 `s2a-d4`；原始文件与读数在 `…/cua-repin-420/win11-r126/`，索引是其中的 `README.md`；交互会话三条腿的用时：node 30 秒、x64 341 秒、a64 251 秒）：
     - 只读套件两架构 **52 MATCH／0 DIFF／0 SKIP**；输入×输出矩阵两架构 **123 格、目录 123 格、结构差异 0**（官方与现编件的原始报告逐字节相同）；fork E2E **8／8**（交互会话的 4 次探测为交互会话、`list_applications → 8 个应用`；Session 0 的 4 次探测为非交互、`list_applications` 按官方语义 fail-closed；都自然退出 0）；Session 0 的接口门禁（`r126-s0-if2-{x64,arm64}.log`，rc 都是 0）两架构都是三行，与 17.5.4 相同。
     - 用例在三种宿主 × 两种 TEMP 上数字相同——默认 TEMP 19 个文件，过 166／败 1／跳过 6；短路径 TEMP 9 个文件，过 98／败 1／跳过 6（比 r125 各多 1 个文件、5 条，多的正是新用例 `s2e-mutation-sequence`，六处都是 5 条全过；那 1 败是 `restored-smoke` 缺 `zod`，暂存环境的限制，从 r123 起每批相同，没有修绿）。rc 文件共 121 个：rc=0 的 115 个、rc=1 的 6 个（就是那 1 败 × 6 处）。
     - 退出矩阵：两腿都是 **PASS**（`ok=12 crash=4 hang=0 invalid=0`；Ghost 四格与官方同码地崩 `0xC0000409`，其余 12 格都是 0；官方自己是 `ok=8 crash=8`；对照 same 4／better 4／worse 0），探针退出码 0——与 r125 相同。卸载清理探针：两腿的 process 口径都是 **PASS**、worker 口径都是 **ALIGNED**（各 20 轮，0 崩 0 挂起 0 无结果）。
   - 针对性探针（`r126-probe.mjs`，版本 `r126-probe-v3`，在 r125-probe 上多一段 `mutationSequence`；三个件各一个进程——官方 4.2.0、`s2a-d3`（修复前，记作 d3）、`s2a-d4`（修复后，记作 d4）；四条腿共十二个进程）：对本批现编件 **交互会话两腿各 220／220、Session 0 两腿各 113／113**，合计不通过 0 项。交互会话的 220 项＝r125 的 65 项（都在，其中 16 项的名字里带着各次运行自己的哈希与进程号）＋变更序号一段 154 项＋「三个探针进程的退出码都是 0」1 项；Session 0 的 113 项＝变更序号一段 105 项＋被测件哈希、加载与导出、报告里没有别的 thrown、三个探针进程的退出码等 8 项。十二个探针进程的退出码都是 0，报告里的被测件 sha256 等于现编件清单；r125 那些对照项对 `s2a-d4` 仍与官方相同。

     | 用例（组） | 例数 | 官方 | d3（修复前） | d4（本批） |
     | --- | --- | --- | --- | --- |
     | 门禁未就绪（Session 0；9 个导出各调一次） | 9 | 1／1 | 0／0 | 1／1 |
     | 非法实参（两种会话都跑） | 11 | 1／1 | 0／0 | 1／1 |
     | 元素无效或动作失败（交互会话） | 12 | 1／1 | 0／0 | 1／1 |
     | 成功：`setValue` 对编辑框、`moveTo`（对照） | 2 | 1／1 | 1／1 | 1／1 |
     | 成功：`setValueReadbackAsync` 对编辑框 | 1 | 1／1 | 0／1 | 1／1 |
     | 命中测试（交互会话；r125-probe 已有的三例，在 charmap 上） | 3 | 1／1 | 0／1 | 1／1 |
     | 写剪贴板：`writeClipboardTextAsync`（交互会话；不在 28 个里） | 1 | 0／0 | 0／1 | 0／0 |

     读法是「调用返回时加了几／结算后加了几」，同一种会话的两腿读数相同。修复后与官方逐例相同，就是 17.6.1 的口径；修复前与官方不同的用例，交互会话两腿各 28 例、Session 0 两腿各 20 例，17.6.4 点名的四组（门禁未就绪、非法实参、失败、写剪贴板）都各有与官方不同的用例，对照两例三方相同。十二个进程都是：这一段没有 error、没有跳过的用例，两次空读相等，靶窗只在收尾时被探针结束，收尾残留 0。写剪贴板一例的六个交互会话进程都是写之前读到 6 个原生格式、写进去了、按字节放回、回读比对通过（做法与比对的判据见下面更正表的倒数第三行；实测的依据在批次 r126 的 README）。
4. **提交后检查 post37**（`out/cua-repin-420/plugins-420/unify/post37/`，对 post36；HEAD `39f1ffb27`，工作区干净）：黄金对照 rc 0——SAME 19124、DIFF 474、UPSTREAM-ONLY 6、DRORA-ONLY 8000，对上一轮新出现的非等价项 1 条，就是新加的回归用例 `packages/zcode-cua-helper/test/s2e-mutation-sequence.node-test.mjs`（DRORA-ONLY），消失的 0 条、类别变化的 0 条；`pnpm typecheck` rc 0；`pnpm lint` rc 0（693 条告警、0 条错误，与上一轮相同）；`verify:pre-push` rc 0；`pnpm test:engineering`（显式全量）rc 0——180 个文件通过、3 个跳过（共 183），1182 条通过、25 条跳过（共 1207），失败文件集合与上一轮相同。

5. **推送后的 CI**（2026-12-13 补记；留档 `out/cua-repin-420/plugins-420/unify/ci-runs-2597f6f3f/`，不入库）：六个提交 21:13:41 推送，提交 `2597f6f3f` 的运行 `49113989287` 是 **8／9，没有全绿**。红的是 `Win32 addon rebuild + parity (x64)` 的第 15 步（`Helper runtime unit + W3 delivery machinery regressions`）：`node --test` 338 条里过 327、败 2、跳过 9，败的两条是本块新加的 `test/s2e-mutation-sequence.node-test.mjs` 的 `S2e-2`（`5 !== 1`）与 `S2e-3`（入口清单为空）。
   - **原因是用例自己的错**：`functionDefinitions` 用 `"\n}\n"` 找函数体的结尾，GitHub 的 Windows runner 检出时行尾是 CRLF（`.gitattributes` 没有给 `native/reverse/src/**` 定 `eol`），结尾找不到（`close` 是 −1），函数体一直取到文件末尾（所以 `MarkMutation(` 数出 5 个），入口的区间判断全部不成立（所以入口清单是空的）。macOS 上与虚拟机批次里源码是 LF，所以 5 条全过。本地复现（`ci-runs-2597f6f3f/crlf-diagnosis/`）：LF 5／5；CRLF 3／5，两条失败的报错文字与 CI 日志相同。
   - 第 15 步之前的都过了：现编 0 Warning／0 Error（MSVC 14.44.35207、Windows SDK 10.0.26100.0、`NAPI_VERSION=7`）、PE 门禁（现编轨 `align-4.2.0` 35／35、入库轨 `--strict` 21／21）、两个门禁自检、接口门禁。第 16–22 步被跳过，所以**这一版源码在 CI 上的只读套件、输入×输出矩阵、fork E2E 与退出矩阵没有结果**。其余 4 个 CUA 作业与 4 个非 CUA 作业都是 success。
   - **修法**：用例读入源码时把行尾归一成 LF（`winSources()` 一处）。在仓库外的副本上验证：CRLF 源码加改后的用例 5／5，LF 不变；变异 15／15 仍抓住，修复前与对照的结论不变。修复的提交、它的验证、复核、推送与 CI 结果另记（分歧台账 116）。
   - **修复与验证**（代码 `4aea718b6`，只动用例的 `winSources()` 一处；留档 `out/cua-repin-420/plugins-420/unify/s2e/`，不入库）：macOS 上单跑 5／5（`s2e-crlf-fix-single.log`）；同一套复现脚本对集成工作区里的用例再跑一遍，LF 5／5、**CRLF 5／5**（`s2e-crlf-repro-after-fix.out`、`s2e-crlf-fix-lf.log`、`s2e-crlf-fix-crlf.log`）；变异 15／15 仍抓住，修复前（`9f5044342` 的源码）过 2、败 3，对照全过（`s2e-mutation-crlf-fix-1.log`）；包内 `node --test` 清单 34 个文件 338 条全过（`s2e-crlf-fix-pkg-tests-1.log`）；`pnpm typecheck` rc 0、`pnpm lint` rc 0（693 条告警、0 条错误，与 post37 相同）。Windows runner 上的结果待推送后的 CI，另记。
6. **用例修复的复核、推送与 CI**（2026-12-14 补记；CI 留档 `out/cua-repin-420/plugins-420/unify/ci-runs-1fb2e994d/`，不入库）：
   - **独立复核**（`review/review-116-12.json`，不入库；只读复核员，没有参与施工）：判**通过**——阻断 0、应修 0、小问题 3、建议 2；核实 28 条、未核实 4 条（4 条里的第 3 条——Windows runner 上第 15 步转绿、第 16–22 步的结果、修复的推送与它的 CI，复核时都还没有发生——由下面的「推送」与「CI」两行补上）。复核员自己复现了 LF／CRLF × 修复前／修复后四种组合，重做了变异并重做 M2、M5 的归因，数字都是自取的，与第 5 条相同。小问题与建议的处置记在分歧台账 116。
   - **推送**：2026-12-14 00:07:46，`origin/main` 由 `2597f6f3f` 到 `1fb2e994d`，五个提交（规格 `0b23d5420`、台账 `b525f6215`、代码 `4aea718b6`、规格 `8a7313e50`、台账 `1fb2e994d`）；推送前钩子全过（架构检查 0 违规；受影响的工程用例选中 0／183，因为改动的只有 CUA 包的用例与两份文档；钩子与推送的输出留档在 `…/unify/push-116-crlf-fix.log`）；主检出已快进到 `1fb2e994d`。
   - **CI**（运行 `49132043798`）：**9／9 全绿，5 个 CUA 作业都是 success**。x64 作业 25 步，24 步 success、第 7 步（arm64 专用的交叉工具链）skipped。上一条里「Windows runner 上的结果」如下：
     - 第 15 步：`node --test` **338 条，过 329、败 0、跳过 9**——第 5 条里红的两条转绿。跳过的 9 条与修复前那一次相同，都是只在 macOS 可执行的条目（`hidIdleSecAsync` 的 ioreg 时序、`verify-mac-alignment` 的 4 条、mac 启动契约的离线段）或要有本机官方参照件才跑的条目（4.2.0 的 node-repl-host 产物、官方 mac 与官方 arm64 二进制的契约回放）。
     - 第 16 步（Windows 打包、运行时与懒启动桥回归）：37 条全过、跳过 0。
     - 第 17 步：只读套件 **52 MATCH／0 DIFF／0 SKIP（覆盖缺口 0）**。
     - 第 18 步：输入×输出矩阵 **通过**（123 格，目录 123 格，结构差异 0）。
     - 第 19、20 步：fork E2E（默认、`--ghost-flags`）都通过——`isInteractiveSession=true`，`list_applications → 6 个应用`，退出码 0、自然退出。
     - 第 21 步：退出矩阵 **PASS**——16 格，本仓 `ok=12 crash=4 hang=0 invalid=0`，官方 `ok=8 crash=8`；对照 same 4（Ghost 四格本仓与官方同格、同退出码 `0xC0000409`）、better 4、worse 0。
     - 这五步的读数与第 3 条里虚拟机批次 r126 的相同（`list_applications` 的个数随机器而异，不比）。被测件是 CI 这次现编的 x64 件，第 21 步报告里的 sha256 是 `ebc615ff…`；它与第 2 条里虚拟机批次的 `e098d28c…` 是同一份源码的两次构建。
     - arm64 作业 25 步：17 步 success、第 14–21 步 8 步 skipped（这些步本来就不在 arm64 上跑）、失败 0。

**对 17.6.4 验收计划的更正**（原文保留不动；下面是施工与验证之中定下来的实际做法）：

| 17.6.4 的原计划 | 实际做法与原因 |
| --- | --- |
| 第 2 条：靶窗是 r125 的写值靶窗（`r125-editbox.ps1`）与 charmap | 靶窗是 `r126-editbox.ps1`（由 r125 的改来：ready 行多一个框架窗句柄；没给 `-HeartbeatFile` 时不再退出）。变更序号一段只用这一个靶窗；charmap 只用于命中测试三例（r125-probe 已有的那一段，在它前后量序号）。 |
| 第 2 条「元素无效或动作失败」：`performAction` 对编辑框（没有 Invoke）与静态文本；`setValue`、`selectText` 对静态文本 | 靶窗里没有静态文本控件。五个同步导出传无效 ref 的五例照做；其余换成结果可由源码确定的四例——`performAction` 未知动作名、`scrollElement` 对不可滚动的编辑框、`selectText` 对没有 TextPattern 的编辑框（官方 4.2.0 实测返回 `action_unsupported`）、`elementPatternCallAsync` 对没有 Invoke 的编辑框。计划里就有的两个按窗口的异步导出传 pid 不符的窗口、`invokeAcceleratorAsync` 传靶窗里没有的和弦，三例照做。共 12 例。 |
| 第 2 条「成功（对照）」：`setValue`、`selectText`、`setFocused`、`scrollElement` 对编辑框；`elementPatternCallAsync`、`setValueReadbackAsync`；命中测试三例；`clickAtPoint` 一例 | 成功一组只留 `setValue`、`setValueReadbackAsync` 对编辑框，命中测试三例，另加 `moveTo`。`selectText` 对这个编辑框官方是失败（见上一行）；`setFocused`、`scrollElement`、`elementPatternCallAsync` 成功的例子没有做。`clickAtPoint` 换成 `moveTo`：两个都在 `input_hook_win.cc` 的 19 个里，对照要的只是「本块没动的路径也在入口加 1」，而 `clickAtPoint` 带关联门控（§11）。 |
| 第 2 条判定：「成功」一组三个件必须全同 | 对照（三个件必须全同）只取 `setValue-edit`、`moveTo` 两例。成功一组里的 `setValueReadbackAsync-edit` 与命中测试三例，修复前在「调用刚返回」的读数上与官方不同（0／1 对 1／1），所以它们计入「修复前与官方不同」的用例，不作对照。 |
| 第 2 条：`writeClipboardText` 与 `writeClipboardTextAsync` 各一次。写之前读剪贴板现有的格式，只有空或纯文本才跑，跑完还原；否则这一例记跳过并计进覆盖缺口 | 官方 4.2.0 没有同步的 `writeClipboardText` 导出，只有异步那个，所以只有一例。虚拟机的剪贴板里是富文本，按原规矩这一例每次都会跳过、这一组没有覆盖；改成写之前对每个原生格式做字节快照、写完按字节放回、再读一遍比对，比对相同才算过，不同就保留快照并判不通过。比对允许系统合成的 `CF_TEXT`，`DataObject` 只要求还在与长度不变（它是系统每次清空剪贴板都重写的值）。位图、图元文件这类放不回去的格式遇到时仍然跳过并计进覆盖缺口。 |
| 第 2 条判定：状态没到达（靶窗没起来、场景读不出来）记 `invalid`，不算通过 | 状态没到达记进报告的 `mut.error`、整腿判不通过（没有单独的 `invalid` 档）。另加一条：靶窗在这一段里退出即判不通过（退出只允许发生在收尾）。 |
| 第 2 条：腿是交互会话的 x64 与 arm64、Session 0 的 x64 与 arm64 | 腿不变。Session 0 两腿按探针的 gate-only 模式只跑「门禁未就绪」「非法实参」两组（20 例），其余四组记在报告的 `notInMode`；交互会话两腿 30 例。 |

### 17.7 S2a-丙 第四块：命中测试与 `elementPatternCallAsync` 两条工作类路径的其余差异回官方，顺带 `WriteElementValue` 另外两处（2026-12-14 施工；分歧台账 116 第六块）

范围取自 17.5.3 第一、二条与 17.6.5 第一条。开工前先做了只读取证（`out/cua-native-alignment/s2a-prep/findings-s2f.md` 与 `disasm-s2f/`，不入库）；施工方没有直接采信取证笔记，而是用宿主机的 `objdump -d -M intel --no-show-raw-insn` 把官方 4.2.0 x64 件（sha256 `e29b9901f2a3…c346c`）整件重新反汇编，对笔记引用的 28 份片段共 4261 行指令逐行核对：4254 行逐字相同，其余 7 行是片段边界上的解码错位（函数起点前的数据字节、跳转表），不是证据差异；下文引用的地址都经这次核对。文件偏移按 PE 节表换算（`.text`：文件 `0x400` 起、VA `0x180001000` 起；`.rdata`：文件 `0x9d600` 起、VA `0x18009f000` 起）。

#### 17.7.1 官方 4.2.0 x64 的事实，以及对 17.5.3 的更正

1. **入口校验的上限（逐条指令）**
   - `hitTestInvokeAtPointAsync`（`0x180030160`）：windowId＝指数位 ≠ 0x7ff（`0x18003033e`–`0x180030356`）∧ `floor(v) == v`（`0x18003035c`–`0x18003036e`）∧ `v > 0`（`0x180030374` `comisd xmm7, xmm6`、`jae 0x180030ab0`，xmm7＝0）∧ `v <= [0x1800afe18]`＝2^64（`0x18003037e`、`0x180030386`，文件偏移 `0x2f77e`）；pid＝有限 ∧ 整数 ∧ `> 0`（`0x18003038c`–`0x1800303c9`），**之后直接是 `mov ecx, 0x18; call 0x1800759dc`（`operator new`，`0x1800303cf`），没有任何上界比较**。不满足时同步返回布尔 `false`（`0x180030ab0`）。
   - `invokeAcceleratorAsync`（`0x180039c50`）：windowId 同上（`0x180039e6b`–`0x180039eb4`，上限指令 `0x180039eac`，文件偏移 `0x392ac`）；pid＝有限 ∧ 整数 ∧ `> 0` ∧ `<= [0x1800afe00]`＝INT32_MAX（`0x180039efb`，文件偏移 `0x392fb`）。不满足时同步返回 `unavailable` 对象（`0x18003a29c`）。
   - `elementPatternCallAsync`（`0x180036020`）：arg1 hostWindowId＝有限 ∧ 整数 ∧ `v >= 0`（`0x180036278` `comisd xmm7, xmm6`、`ja 0x180036821`）∧ `v <= 2^64`（`0x180036282`，文件偏移 `0x35682`）。不满足时同步返回 `false`（`0x180036821`）。`elementValueReadAsync`（上限指令 `0x18003a988`）与 `setValueReadbackAsync`（`0x18003b6e1`）的 hostWindowId 是同一形状。
   - 四个常量在 `.rdata` 里的字节（`0x1800afe00` 起，文件偏移 `0xae400`）：`41efffffffe00000`＝2147483647.0、`433fffffffffffff`＝2^53−1、`43e0000000000000`＝2^63、`43f0000000000000`＝2^64。全件对四个常量的引用是 **51 处**（INT32_MAX 12、2^53−1 5、2^64 13、2^63 21），不是 17.5.3 写的 50 处（`findings-s2e.md` 第 1 节少计了 `0x180009519`）。其余导出的上限不在本块（见 17.7.5）。
2. **句柄的转换**（校验通过之后，`0x18003043d`–`0x18003046a`）：`v >= 2^63` 时先减 2^63，差值仍小于 2^63 时把结果加上 `0x8000000000000000`（即按 2^64 回绕成有符号 64 位），再 `cvttsd2si`。pid 是 `cvttsd2si` 之后取低 32 位（`0x18003046f`–`0x180030474`）。
3. **入口里各步的先后**（`0x180030477`–`0x1800305cb`，文件偏移 `0x2f877`–`0x2f9cb`）：`is_menu = 0x180014d50(hwnd)`（`0x180030477`）→ 取 x（`0x18003047f`–`0x1800304ee`）→ 取 y（`0x1800304f3`–`0x18003055f`）→ 取会话串（`0x180030564` `call 0x18005f010`，返回的指针非空且首字节非 0 才拷进状态串，`0x180030569`–`0x180030591`）→ `IsWindow(hwnd)`（`0x180030596`）→ `GetWindowThreadProcessId(hwnd) == pid`（`0x1800305a9`–`0x1800305c5`）→ 造工作对象（`0x1800305cb`）。也就是说 **`is_menu` 在 `IsWindow` 之前算**，会话串在 `IsWindow` 之前取。x、y 不做入口校验。
4. **取会话串的入口（更正 17.5.3「两个入口都有」）**：`0x18005f010`（文件偏移 `0x5e410`）＝锁（互斥量 `0x1800c3e10`）→ TLS 一次性初始化 → 返回线程局部 `std::string` 的 `c_str()`，初值取全局串 `0x1800c3eb8`（当前为空串）。全件调用它的只有辅助函数 `0x180004270`（`0x18000429e`）、`hitTestInvokeAtPointAsync`（`0x180030564`）与 `elementPatternCallAsync`（`0x180036582`）三处；`0x180004270` 的调用者是 `clickAtPointAsync`（`0x180045747`）、`postMessageClickAsync`（`0x18003e09d`）、`postMessageDragAsync`（`0x1800395b8`）。**`invokeAcceleratorAsync` 的入口 `0x180039c50`–`0x18003a4a1` 里没有对 `0x18005f010` 的调用。**全局串的写者是导出 `ghostSetRequestSession`（`0x180062a60`：string → 锁内赋值；null → 赋空串；其它类型 → 返回 `false`）。
5. **成功后的叠加层回放（命中测试线程体，`0x18002fec1`–`0x18002ff97`）**：模式调用的成败写进结果码（`0x18002fed2`：成功 0、否则 1）→ 成功才回放：取状态里的会话串（`0x18002fede`）、hwnd（`+0x28`）、pid（`+0x30`）、y（`+0x40`）、x（`+0x38`）→ 门控 `byte[0x1800c6074] != 0 || 0x180059a10()`（`0x18002feff`–`0x18002ff0f`，文件偏移 `0x2f2ff`–`0x2f30f`）→ 会话串非空走 `0x18005fd70(x, y, pid, hwnd, 串)`（`0x18002ff3c`）；否则 hwnd ≠ 0 走 `0x18005f8e0(x, y, pid, hwnd, 1)`（`0x18002ff59`）；否则 pid ≠ 0 走 `0x18005f8e0(x, y, pid, 0, 0)`（`0x18002ff6e`，第 5 参是 `esi`＝0）；否则 `0x18005f640(x, y)`（`0x18002ff75`）。三个回放的返回值都不检测。回放发生在两个守卫都还在的时候，之后先析构守卫 B（`0x18002ff88`）再析构守卫 A（`0x18002ff92`）。`0x180059a10` 读环境变量 `ZCODE_CUA_CURSOR_OVERLAY`，小写化后等于 `1`、`true`、`no`、`auto`、`always` 之一为真。
   - `elementPatternCallAsync` 的工作类（`0x180031240`–`0x1800317a6`）尾部同形：全部调用成功后取包围矩形（`0x18003163e`，要求右大于左、下大于上）、取 pid（`0x180031670`）、算中心点，过同一道门控（`0x1800316bb`–`0x1800316cb`）后：会话串非空走 `0x18005fd70(x, y, pid, 0, 串)`（`0x1800316f7`）；否则 pid ≠ 0 走 `0x18005f8e0(x, y, pid, 0, 0)`（`0x180031712`）；否则 `0x18005f640(x, y)`（`0x180031719`）。**没有「hwnd 非空」那一支。**
   - `invokeAcceleratorAsync` 的工作类线程体（`0x18004b4a0`–`0x18004b7f5`）里没有任何对三个回放函数的调用，也没有对两个守卫构造函数的调用（17.6.1 的更正成立）。
   - Ghost 模块里对 `0x18005f640` 的那一处调用（`0x18006113c`）在导出 `ghostShow`（`0x180060ed0`）体内，是它自己的落位命令入队，不是工作类的回放。
6. **取消标志会置位（更正 `findings-s2e.md` 第 6 节「没找到写入」）**：五个 UIA 工作类的 `Execute` 在看门狗超时分支各有一次 `xchg byte ptr [rax], r14b`（r14b＝1），例如命中测试的 `0x18004cb6a`（文件偏移 `0x4bf6a`，之前 `0x18004cb5e` 读完成字节 `[rsi+0x108]` 仍为 0），置位后结果码记 4。
7. **两个守卫**（命中测试线程体里的挂载点）：候选确定之后、复核之前只读一次取消标志（`0x18002fd33`–`0x18002fd3c`，非 0 → 放掉候选、结果码 5）；两遍回退扫描的循环里没有读取。复核 `IsWindow`（`0x18002fd56`）、pid（`0x18002fd70`）、`OpenProcess(0x1000)`（`0x18002fdb1`）与目标、自身的完整性级别（`0x180073a00`）之后：守卫 A（`0x180073db0`，文件偏移 `0x731b0`）在 `0x18002fe2f` 构造，实参＝（`is_menu ? 0 : hwnd`，取消标志指针）；守卫 B（`0x180074240`，文件偏移 `0x73640`）在 `0x18002fe4e` 构造，实参＝（`is_menu ? 0 : hwnd`，`r8d = 0`，取消标志指针）。两个构造函数都在各自的锁里读取消标志（A：`0x180073e7b`；B：`0x180074338`），非 0 就不装；B 在第 3 参为 0 时还要窗口类是 UWP／WinUI3（`0x180073470`）或 Chromium 系前缀（`0x180072e10`）才生效。
8. **候选判定**（`0x18002f410`，392 字节）：`get_CurrentControlType`（元素虚表下标 21，`0x18002f448`）失败 → 否 → 32 桶跳转表（控件类型减 50000 后 ≤ 31，`0x18002f45a`–`0x18002f483`）→ `get_CurrentBoundingRectangle`（下标 43，`0x18002f498`）失败 → 否 → **闭区间**包含：`x < left`、`x > right`、`y < top`、`y > bottom` 才否（`0x18002f4a6`–`0x18002f4cc`），**没有宽或高 ≤ 0 的判断**→ 矩形写回出参（`0x18002f4ed`）→ `GetCurrentPattern(0x2710)`（下标 16，`0x18002f4f4`，文件偏移 `0x2e8f4`）成功且指针非空 → `Release` 探测指针（`0x18002f50b`）、置「支持 Invoke」→ `GetCurrentPattern(0x2715)`（`0x18002f52a`，文件偏移 `0x2e92a`）同理置「支持 ExpandCollapse」→ 返回两者之或。回退循环里面积＝`(int64)(right - left) * (int64)(bottom - top)`（`0x18002fc35`–`0x18002fc4a`），只有 `面积 < 当前最小`才替换（`0x18002fc53` `cmp rdi, r13`、`jge` 不换）。
9. **最终的模式调用**：`GetCurrentPattern`（下标 16）取 ExpandCollapse（`0x18002fe69`）、再取 Invoke（`0x18002fead`），都是裸指针按虚表直调。
10. **`WriteElementValue`（`0x180011200`）**：只读标志槽先清 0（`0x18001131f` `mov dword ptr [rsp + 0x88], r14d`，r14d＝0，文件偏移 `0x1071f`）→ `get_CurrentIsReadOnly`（`0x180011332`，文件偏移 `0x10732`）→ `test eax, eax; js 0x180011350`（`0x180011335`、`0x180011337`，文件偏移 `0x10737`）：**返回码为负照样往下走去写** → 返回码非负时 `cmp [rsp + 0x88], 0; je 0x180011350`：标志为 0（可写）去写，非 0 才 `Release` 并返回假（`0x180011339`–`0x18001134b`）→ `SysAllocString`（`0x180011353`）→ 为空走 `0x180011389`（文件偏移 `0x10789`）：记 `E_OUTOFMEMORY`、`Release`、返回假，**不置 `*out_attempted`** → 非空才 `*out_attempted = 1`（`0x180011361`–`0x180011366`，文件偏移 `0x10766`）→ `SetValue`（`0x18001136a`）→ `SysFreeString`、`Release`，返回 `SUCCEEDED(SetValue)`。
11. **叠加层门控函数 `0x180059a10`（文件偏移 `0x58e10` 起）**：`getenv("ZCODE_CUA_CURSOR_OVERLAY")`（字串 `0x1800aefc8`）为空 → 假；否则拷成 `std::string`，**逐字节 `tolower`**（`0x180059ab5`–`0x180059ac6`，调 `0x180084e68`），再比长度与内容：长度 1 且为 `"1"`（`0x180059aea` `cmp byte ptr [rax], 0x31`）、长度 4 且为 `"true"`（`0x180059b06` `cmp dword ptr [rax], 0x65757274`）、长度 2 且为 `"no"`（`0x180059b21` `cmp word ptr [rax], 0x6e6f`）、长度 4 且为 `"auto"`（`0x180059b3b` `cmp dword ptr [rax], 0x6f747561`）、长度 6 且为 `"always"`（`0x180059b56`–`0x180059b6c`）之一才真。所以它**不分大小写**，`no` 也算开，**`on` 不算开**。
12. **对取证笔记自身的两处更正**（施工方重读时发现）：`findings-s2f.md` 第 2 节说只读标志槽的初值「来自 esi」——片段是从 `0x180011320` 起反汇编的，把 `0x18001131f` 的 `mov dword ptr [rsp + 0x88], r14d`（4 字节）从中间切开读成了 `mov …, esi`；初值是 0。第 1.4 节说命中测试路径「只挂一层、默认参使 Layer 2 关闭」——不对，`ScopedBackgroundFocusShield` 的 `allow_disable_enable` 缺省是 `true`（`ax_win_shared.h:410`），Layer 2 在 UWP／WinUI3／Chromium 顶层窗上是叠着的；差别只在没有把取消标志交给护盾。

#### 17.7.2 本仓现状与差别

| 项 | 本仓（提交 `95039db46`） | 差 |
| --- | --- | --- |
| `hitTestInvokeAtPointAsync` 的 windowId、pid 上限 | `IsValidPosWindowId`：≤ 2^53（`ax_win_uia.cc:2851`、`:741`） | 官方 windowId ≤ 2^64、pid 无上界 |
| `invokeAcceleratorAsync` 的 windowId、pid 上限 | `IsValidPosWindowId`（2^53）、`IsValidPosPid`（UINT32_MAX）（`:2882`） | 官方 2^64、INT32_MAX |
| `elementPatternCallAsync`、`elementValueReadAsync`、`setValueReadbackAsync` 的 hostWindowId 上限 | `IsValidNonNegWindowId`：≤ 2^53（`:2820`、`:2762`、`:2788`） | 官方 ≤ 2^64 |
| `kMaxSafeInt` 的注释 | 「2^53（官方 0x1800afe18）」（`:728`） | `0x1800afe18` 是 2^64 |
| 命中测试入口的先后 | 先 `IsWindow`、后 `is_menu`（`:2857`、`:2860`） | 官方先 `is_menu` |
| 入口取会话串 | 两个 UIA 入口都不取；工作类状态里没有会话串 | 官方取 |
| 命中测试成功后的回放 | 没有（第五块之后线程体不再计入变更序号，也没有回放） | 官方有 |
| 护盾与取消标志 | `ScopedBackgroundFocusShield shield(st->is_menu ? nullptr : st->target_hwnd)`（`:2550`）：两层都在，但类没有取消标志参数 | 官方把标志交给两个守卫、各在锁内读 |
| 回退循环里的取消检查 | `:2499`、`:2524`、`:2542` 三处 | 官方只有一处（候选确定之后） |
| 候选判定 | 半开区间（`:1523` `pt.x >= rect.right`）、先按 `w <= 0 || h <= 0` 判否（`:1520`–`:1522`）、`GetCurrentPatternAs`（下标 14）且先探 ExpandCollapse 后探 Invoke（`:1496`、`:1504`） | 官方闭区间、无宽高判断、`GetCurrentPattern`（下标 16）先探 Invoke 后探 ExpandCollapse |
| 最终的模式调用 | `GetCurrentPatternAs`（`:2555`、`:2563`） | 官方 `GetCurrentPattern` |
| `elementPatternCallAsync` 工作类 | 护盾不带标志（`:2307`）；成功后没有回放 | 官方有（中心点、pid、会话串） |
| 叠加层门控 `OverlayEnabledFromEnv`（`ghost_cursor_win.cc:262`–`271`） | 大小写敏感的精确匹配，接受 `1`、`true`、`on`、`auto`、`always`；注释写「精确大小写匹配」 | 官方转小写后比，接受 `1`、`true`、`no`、`auto`、`always`：`TRUE`／`True` 官方开、本仓关；`on` 本仓开、官方关；`no` 官方开、本仓关 |
| `WriteElementValue` | `FAILED(ro_hr) || read_only != FALSE` 都放掉（`:818`）；`*out_attempted` 在分配之前置位（`:823`）；标志槽初值 `TRUE`（`:816`） | 见 17.7.1 第 10 条 |

#### 17.7.3 本块的改动

分两段提交，每段自己带回归用例：甲是入口与同步返回（外加 `WriteElementValue`），乙是两个工作类的线程体。

**甲：入口校验、同步返回与 `WriteElementValue`**

1. `ax_win_uia.cc` 的公共常量区：`kMaxSafeInt` 的注释改正；新增 `kMaxHandle64`（2^64，官方 `0x1800afe18`）与 `kMaxPosPidInt32`（INT32_MAX，官方 `0x1800afe00`）；新增判定 `IsValidPosHandle64`（有限 ∧ 整数 ∧ `> 0` ∧ ≤ 2^64）、`IsValidNonNegHandle64`（≥ 0 ∧ ≤ 2^64）、`IsValidPosInt32`（`> 0` ∧ ≤ INT32_MAX）、`IsValidPosInteger`（有限 ∧ 整数 ∧ `> 0`，无上界）。原 `IsValidPosWindowId`、`IsValidNonNegWindowId`、`IsValidPosPid` 三个判定只被这几个入口用到，随调用点一并替换后删除。
2. 新增把校验通过的 double 按 17.7.1 第 2 条转成 64 位句柄的辅助函数，`hitTestInvokeAtPointAsync` 用它。
3. `hitTestInvokeAtPointAsync`：windowId 用 `IsValidPosHandle64`，pid 用 `IsValidPosInteger`；`is_menu` 挪到 `IsWindow` 之前；在 `IsWindow` 之前取会话串（经 17.7.3 乙第 6 条新增的取值函数），非空才带进工作类。
4. `invokeAcceleratorAsync`：windowId 用 `IsValidPosHandle64`，pid 用 `IsValidPosInt32`。
5. `elementPatternCallAsync`、`elementValueReadAsync`、`setValueReadbackAsync`：hostWindowId 用 `IsValidNonNegHandle64`；`elementPatternCallAsync` 取会话串带进工作类。
6. `WriteElementValue`：只读判断改成「返回码非负且只读标志非 0 才放掉」，返回码为负照样往下走；`*out_attempted` 挪到 `SysAllocString` 成功之后；标志槽初值改 `FALSE`。

行为变化（JS 可见）：`hitTestInvokeAtPointAsync` 的 windowId 在 (2^53, 2^64] 或 pid 在 (2^53, 2^64) 且整数时，从同步返回 `false` 变成走到 `IsWindow`——不是真窗口就同步返回 `{ok:false, result:"unavailable"}`（与官方相同）；`invokeAcceleratorAsync` 的 pid 在 (INT32_MAX, UINT32_MAX] 时从走到 `IsWindow` 变成同步返回 `unavailable`（两边结局相同，只是判定路径不同）；三个带 hostWindowId 的异步导出在 hostWindowId ∈ (2^53, 2^64] 时从同步拒绝变成入队。`setValue`／`setValueReadbackAsync` 对「`get_CurrentIsReadOnly` 返回负码」的元素从放弃变成照写；分配失败时 `*out_attempted` 不再是 true。

**乙：两个工作类的线程体**

7. `surface_menu_win.cc`／`ax_win_shared.h` 的 `ScopedBackgroundFocusShield`：构造函数加第 4 个参数（取消标志的指针，缺省空）；两层各自在自己的锁里读它，已置位就不装那一层（官方 `0x180073e7b`、`0x180074338`）。其余调用点不传，行为不变。
8. 命中测试线程体：护盾构造时传入取消标志；删掉回退循环里的两处取消检查（每遍扫描开头、每个候选元素处），只留候选确定之后、复核之前的那一处；成功之后按 17.7.1 第 5 条回放（门控与分派照官方）。
9. 候选判定：改闭区间、删宽高判断、探测改 `GetCurrentPattern` 并先探 Invoke 后探 ExpandCollapse；最终调用改 `GetCurrentPattern`。
10. `elementPatternCallAsync` 的线程体：护盾带取消标志；全部成功后在包围矩形的中心点回放（会话串 → pid → 都没有，没有 hwnd 那一支）。
11. `ghost_cursor_win.cc` 的回放端口新增一个对应 `0x18005f640` 的入口（命令类型 2、无 pid／hwnd／标志，会话按缺省解析），`NativeInputReplay` 多一个成员；命中测试与模式调用里「会话、hwnd、pid 都没有」的那一支走它。`0x18005f8e0` 与 `0x18005fd70` 继续走已有的 `action` 入口（类型 3）。命令里的 hwnd 与两个布尔位对类型 2、3 没有读者：叠加层线程 `0x18005e13c`–`0x18005e18c` 对类型 3 只取命令里的 pid（`[r14+0x58]`）定遮挡目标（pid 为 0 → kind 1，否则 kind 2）、hwnd 置 0、带涟漪，类型 2 是 kind 0、pid 0、带涟漪——本块施工时重读确认，与本仓 `ghost_cursor_win.cc:1366`–`1381` 相同。
12. 新增取会话串的函数（等价 `0x18005f010`：在 Ghost 的状态锁里把请求会话串拷出来），放在 `ghost_cursor_win.cc`，经 `ax_win_shared.h` 声明给两个入口用。
13. `OverlayEnabledFromEnv`（`ghost_cursor_win.cc`）：改成官方的形状——取到环境变量后逐字节转小写，再与 `1`、`true`、`no`、`auto`、`always` 比；`on` 不再算开。注释改正。这一处影响所有走 `IsOverlayEnabled()` 的路径（回放与 Ghost 的几个导出），不只是本块新加的回放。

行为变化（JS 可见，乙）：设置 `ZCODE_CUA_CURSOR_OVERLAY` 为 `TRUE`、`True`、`NO`、`no` 时叠加层从关变成开，为 `on` 时从开变成关；命中测试与模式调用成功之后叠加层会回放落位（原先不会）。

#### 17.7.4 回归用例与验收计划

1. **源码口径** `test/s2f-worker-paths.node-test.mjs`（钉文字，证明不了产物），加进 Helper 包 `test` 脚本的 `node --test` 清单；读入源码时把行尾归一成 LF（见 `reference`：GitHub 的 Windows runner 是 CRLF 检出）：
   - 甲：五个入口各自用的判定名；`IsValidPosWindowId`、`IsValidNonNegWindowId`、`IsValidPosPid` 在 `src/win` 里没有引用；`kMaxSafeInt` 的注释不再提 `0x1800afe18`；命中测试入口里 `IsMenuWindow` 在 `IsWindow` 之前、取会话串在 `IsWindow` 之前；`WriteElementValue` 的只读判断文字、`*out_attempted` 的位置在 `SysAllocString` 的判空之后。
   - 乙：`ScopedBackgroundFocusShield` 的构造函数有取消标志参数，两层各在锁内读一次；命中测试线程体里护盾带标志、回退循环里没有取消检查、候选确定之后有一处；成功之后有回放的四路分派与门控；候选判定是闭区间、没有宽高判断、两处探测与两处最终调用都是 `GetCurrentPattern`，探测先 Invoke 后 ExpandCollapse；模式调用线程体带标志并回放；`NativeInputReplay` 有第四个成员且 `0x18005f640` 的入口入队类型 2；`OverlayEnabledFromEnv` 逐字节转小写、比的五个值是 `1`、`true`、`no`、`auto`、`always`。
   - 每一条都做变异检查（把判定换回去、把先后换回去、把 `GetCurrentPattern` 换成 `GetCurrentPatternAs`、把回放删掉、把标志参数去掉等），用例都必须失败；变异重复跑。
2. **运行时（Session 0，不占桌面）**：对着官方 4.2.0、上一批现编件 `s2a-d4`（修复前）与本批现编件（修复后）各调一次并比同步返回值：
   - `hitTestInvokeAtPointAsync`：windowId 取 2^53、2^53＋2、2^60、2^64、2^64＋2^10、2^65，pid 取 2^53、2^53＋2、10^15、2^32、非整数与小值各一，坐标取 (1, 1)；每例同时给「pid 配一个真实进程」的版本，看走没走到 `IsWindow`。
   - `invokeAcceleratorAsync`：windowId 同上一组；pid 取 INT32_MAX、INT32_MAX＋1、UINT32_MAX、2^32＋1。
   - 三个带 hostWindowId 的异步导出：元素句柄给 0（同步拒绝的那一支），hostWindowId 取 2^53、2^53＋2、2^64、2^64＋2^10。
   - 判定：修复后的件与官方逐例的返回值与类型（`false`／`unavailable` 对象／失败对象／Promise／`null`）相同才算过；修复前必须至少有一例与官方不同（否则这一段没有显示出修复前后的差别，判失败）。
3. **运行时（交互会话，虚拟机的临时计划任务）**：命中测试三例（直接命中、两个回退）与模式调用一例对靶窗照跑，确认返回值不变；`ghostSetRequestSession("s2f")` 之后命中一次，用叠加层的诊断导出读最近一条命令的会话字段（没有这样的导出就记「只有源码口径」，计进覆盖缺口）；`setValue` 对靶窗编辑框一例（`out_attempted` 的时机没有外部可见读数，只有源码口径）。
4. **产物**：现编批次 `s2a-d5`，PE 门禁三轨与对官方的导入差集照前几块的做法；提交后检查（黄金对照、typecheck、lint、`verify:pre-push`、`test:engineering`）。
5. **独立复核**之后才推送；CI 另记。

#### 17.7.5 记录下来、不在本块处理的

- 其余导出的参数校验上限（`findings-s2f.md` 第 3 节的本仓对照表）：`postMessageChar`／`Key`／`Scroll`／`Drag`／`Click` 五个导出的 pid 上限（本仓 UINT32_MAX、官方 INT32_MAX；windowId 已同）、`processExecutablePath`（UINT32_MAX → INT32_MAX）、`applicationIconPngAsync` 的首选句柄（2^32 → 2^64）、`captureApp`／`activateApplication`／`activateWindow` 的校验集合（本仓 `Int32Value` 截断，官方「有限 ∧ 整数 ∧ > 0 ∧ 上界」）、`captureWindowPngVerifiedAsync` 的 arg1（UINT32_MAX → INT32_MAX）、`captureWindowPngCompositeAsync` 的 pid（官方 `0x18007072b` 的 INT32_MAX 绑在哪个属性上未定）。另立一块。
- `invokeAcceleratorAsync` 工作类本身：官方的线程体不挂护盾（本仓 `:2685` 挂了），实际工作在帮助线程 `0x1800566c0`（359 字节）里，本仓在线程体里做（`:2689`、`:2697` 有两处模式调用）；线程形态的差别（`_beginthreadex` 起帮助线程与本仓的局部 `std::thread`）没有展开。
- 三类工作类的 `Execute` 与帮助线程适配器里各有一次菜单闸门（`cmpxchg 0x1800c6078`），本仓没有；除命中测试外官方入口把 `is_menu` 恒置 0，不可达。
- `IsMenuWindow`（官方 `0x180014d50`）有没有副作用没有读；`0x1800025f0`、`0x18006c460` 两个拒绝值的形态没有展开；`elementValueRead`／`setValueReadback` 拒绝对象的键序没有逐字核。
- `PerformClick` 尾部（`input_hook_win.cc:1281`–`1284`）本仓把「pid 为 0」的那一支也走 `ReplayAction`（类型 3），官方最后一支是 `0x18005f640`（类型 2）；17.7.3 乙第 11 条新增入口之后可以一并回官方，本块先不动。
- 官方 arm64 件只做运行时对照，没有静态分析（同 17.4.2）。
- 17.5.3 已记的语言标准、导出键登记顺序、17.4.5 的各项。

#### 17.7.6 验收结果、五处更正与覆盖缺口（2026-12-14，代码提交 `fa6bd8548`，现编批次 `s2a-d6`）

1. **源码口径与仓库门禁**：
   - `test/s2f-worker-paths.node-test.mjs`：修复后 14／14 通过，修复前 0／14，CRLF 副本 14／14，变异检查三轮 49／49 全部拦截（`caught=49 missed=0 broken=0`）。
   - `pnpm typecheck` 0 错；`pnpm lint` 0 错（693 告警，新用例文件 0 告警）；`pnpm verify:pre-push` 通过（architecture OK，violations 0；`engineering:affected` 选中 0／183）。
2. **现编（批次 `s2a-d6`）与二进制门禁**：
   - `s2a-d6` x64（`0be417c6c51cc49b790b8d72a22d111009f08f3dbd9481a230e77e2996859b44`，770,560 字节）与 arm64（`2720756db51d2d3eff6615653ca86e2cfd1ec810f40749fbc76e7015c174b96d`，901,120 字节）均 0 警告 0 错误编过。
   - PE 门禁（两架构）：`--strict` 23／23、`--profile align-4.2.0` 37／37、不带 `--official` 的 `--strict` 21／21；对官方 4.2.0 的导入差集为空（x64 245 项／12 DLL，arm64 237 项／12 DLL）。
3. **同步返回对照（虚拟机 `win11-s2f`）**：
   - 交互会话（`iar2`，探针第 2 版）：x64 与 arm64 两腿各 76 个样例全部走到参数校验（无 throw、无跳过），`s2a-d6` 与官方 4.2.0 逐例相同（76／76）；修复前 `s2a-d4` 与官方在 14 个样例上不同（命中测试假窗口 windowId 4 例、假窗口 pid 3 例、真实窗口 pid 3 例、`elementValueReadAsync` 真实元素 hostWindowId 4 例），`s2a-d6` 在这 14 例上全部与官方相同。
   - Session 0（`s0r2`）：两腿各 51 样例，三件全部返回门禁值（`null` 或 `{ok:false, axError:"api_disabled"}`），不作为参数校验的证据。
4. **成功路径回归（虚拟机 `win11-s2f/success`）**：
   - 原样重跑 r126 探针（三方：官方、`s2a-d4`、`s2a-d6`）：交互会话 x64 220／220、arm64 220／220，Session 0 x64 113／113、arm64 113／113，不通过 0；命中测试三例三件均 `invoked`，变更序号三件逐例相同，剪贴板一例写入并按字节还原，退出码全 0。
5. **原生 x64 Windows（Session 0，`x86-native/n2`，作业 `20261214-031516-win-97414d93`）**：
   - 复用 `n1` 暂存树，覆盖 `fa6bd8548` 的 7 个提交文件并换成 `s2a-d6` x64 件；纯 Node 24.14.0 x64（12 步）与 Electron 44.7.0 x64 as Node（11 步）全部 `rc=0`。
   - 包内测试脚本：`tests=352 pass=343 fail=0 cancelled=0 skipped=9 todo=0`（相对 CI 运行 `49132043798` 的 338／329／0／9 恰好新增 `S2f-1`…`S2f-14` 共 14 条，跳过 9 条逐条相同，tsc 0 错）。
   - 门禁（ghost-palette、pe-source 35／35、pe-runtime 21／21、pe-selftest 20／20、macho-selftest 17／17、接口门禁 `if2-d6`／`h-if2-d6`／`h-if2-official`／`e-if2-d6`）与 4 路 fork E2E 全过；r126 `--gate-only`（20 例）三宿主下 `d6` 与 `d4` 均 20／20 等于官方，且官方宿主下与虚拟机 `win11-s2f/success` Session 0 x64 报告逐段一致。
6. **对 17.7.1–17.7.4 的五处更正**：
   - 17.7.1 第 4 条：会话串取值每次调用都在锁里把全局串赋给线程局部串，不是「TLS 一次性初始化」。
   - 17.7.3：「分两段提交」实际合并为一个代码提交 `fa6bd8548`。
   - 17.7.4 第 4 步：首次现编批次 `s2a-d5` 在两架构均报 `ax_win_uia.cc(2403,17): error C2664`（`get_CurrentProcessId` 出参误写为 `DWORD*`，应为 `int*`）；修正后 amend 为 `fa6bd8548`，成功现编的批次是 `s2a-d6`（`s2a-d5` 失败证据原样留档）。
   - 17.7.4 第 2 步：Session 0 下启动门禁恒关，参数校验走不到；同步返回对照实际在虚拟机交互会话（只读、不发输入）里完成。
   - 17.7.4 第 2 步：样例点 `2^64＋2^10` 在 IEEE-754 双精度里等于 `2^64`（该量级相邻可表示数相差 4096），另增 `2^64＋2^12`（最小大于 `2^64` 的双精度数）作为超界样例。
7. **覆盖缺口（如实记录）**：
   - 成功命中测试／模式调用之后的回放分派与带进去的请求会话串（`ghostState()` 读分组）：只有源码口径，未写运行时探针读它。
   - `setValueReadbackAsync` 与 `elementPatternCallAsync` 的 `hostWindowId` 上限：只有源码口径（对真实元素调会写值／触发模式）。
   - `elementPatternCallAsync` 模式调用**成功**的一例：未跑（r126 探针里只有无 Invoke 模式的失败一例）。
   - `WriteElementValue` 中 `*out_attempted` 的置位时机：只有源码口径。
   - `invokeAcceleratorAsync` 的上限变化：官方两条拒绝路径均返回 `unavailable` 对象，同步返回观察不到修复前后差别。
   - 官方 arm64 件仅做运行时对照，未做静态反汇编；原生 x64 机器的交互会话腿待用户给时间窗。

### 17.8 第七块（其余导出的参数校验上限专项＋更正 `0x1800afe00` 常量读数，2026-12-14）

#### 17.8.1 对 §17.7 的关键更正（原版二进制实测）

1. **`.rdata` `0x1800afe00`（文件偏移 `0xae400`）实测为 `UINT32_MAX`（`4294967295.0`），不是 `INT32_MAX`（`2147483647.0`）**：
   - `official-4.2.0-win-x64.node` 逐字节读取：`0x1800afe00`＝`0x41efffffffe00000`＝`4294967295.0`（`UINT32_MAX`）；`0x1800afe08`＝`0x433fffffffffffff`＝`9007199254740991.0`（`2^53-1`）；`0x1800afe10`＝`0x43e0000000000000`＝`9223372036854775808.0`（`2^63`）；`0x1800afe18`＝`0x43f0000000000000`＝`18446744073709551616.0`（`2^64`）。
   - `findings-s2f.md` 第 3 节误将 `0x41efffffffe00000` 读成了 `2147483647.0`。因此：
     - `postMessageClick/Char/Key/Scroll/Drag`（`input_hook_win.cc:645`）、`processExecutablePath`（`ax_win_module.cc:144`）、`captureWindowPngVerifiedAsync`（`screen_capture_win.cc:1611`）、`captureWindowPngCompositeAsync`（`screen_capture_win.cc:1658,1685`，官方 `0x18007069a` 绑 `"windowId"` 用 `2^53-1`，`0x18007072b` 绑 `"pid"` 用 `0x1800afe00`＝`UINT32_MAX`）**本仓原本即与官方一致，无需改动**。
     - 第六块中 `ax_win_uia.cc` 将 `invokeAcceleratorAsync` 的 pid 上限由 `UINT32_MAX` 改成了 `kMaxPosPidInt32 = 2147483647.0`（因官方两条拒绝路径均返回 `unavailable` 对象，同步返回对照未暴露该误改）；**本块改回 `UINT32_MAX`（`4294967295.0`）**。
2. **`PerformClick` 尾部回放分派（`0x18001c320`–`0x18001c38f`）**：官方仅在「无 session ∧ `mod_vk == 0` ∧ `pid == 0`」时走 `0x18005f640`（类型 2）；但无修饰键时 `mod_vk` 恒为 `10u`，该分支在 `PerformClick` 路径不可达。本块保持 `input_hook_win.cc:1281–1284` 不动。
3. **`captureApp`（`ax_win_uia.cc:607–610`）**：arg1 已为 `<= 9007199254740991.0`（`2^53-1`），拒绝返回 `null`，已与官方一致。

#### 17.8.2 本块改动清单

1. `packages/zcode-cua-helper/native/reverse/src/win/ax_win_uia.cc`：
   - 将 `kMaxPosPidInt32 = 2147483647.0`／`IsValidPosInt32` 改回 `kMaxPosPidUint32 = 4294967295.0`（`UINT32_MAX`，官方 `0x1800afe00`）／`IsValidPosUint32`，同步更新 `invokeAcceleratorAsync` 调用点与注释。
2. `packages/zcode-cua-helper/native/reverse/src/win/screen_capture_win.cc`：
   - 将 `kMaxUint32PlusOne = 4294967296.0`（`2^32`）改为 `kTwoPow64 = 18446744073709551616.0`（`2^64`，官方 `0x1800afe18`），`applicationIconPngAsync` 的 arg1 首选窗口句柄上界改为 `hwnd_raw <= kTwoPow64`（无整数性校验，越界则 `preferred_hwnd = nullptr` 继续）。
3. `packages/zcode-cua-helper/native/reverse/src/win/app_launch_win.cc`：
   - `activateApplication`：补齐 arg0 `pid` 校验（`std::isfinite(raw) && std::floor(raw) == raw && raw > 0.0 && raw <= 4294967295.0`，官方 `0x180046918`）以及 `info.Length() >= 2 && IsStr(info[1])`（官方 `0x180046929`／`0x18004694f`），不满足返回 `false`。
   - `activateWindow`：补齐 arg0 `pid` 校验（有限 ∧ 整数 ∧ > 0 ∧ ≤ `4294967295.0`，官方 `0x180047793`）与 arg2 `windowId` 校验（有限 ∧ 整数 ∧ > 0 ∧ ≤ `18446744073709551616.0`，官方 `0x1800477e0`），pid 先校验，不满足返回 `false`；句柄转换按官方 2^63 调整。

#### 17.8.3 回归用例与验收计划

1. 更新 `test/s2f-worker-paths.node-test.mjs` 中因 `0x1800afe00` 误读而写的 `kMaxPosPidInt32`／`IsValidPosInt32` 断言为 `kMaxPosPidUint32`／`IsValidPosUint32`（`4294967295.0`）。
2. 新增 `test/s2g-param-limits.node-test.mjs`（读入源码归一行尾，登记进 `package.json` `test` 脚本），验证上述 3 处改动及 `kMaxUint32PlusOne` 已移除；在仓库外临时副本跑变异检查。
3. 跑 `pnpm typecheck`、`pnpm lint`、`pnpm verify:pre-push`；Windows 11 虚拟机现编批次 `s2a-d7`（双架构），跑 PE 门禁与导入差集；独立复核通过后推送并核对 CI 5 个 CUA 作业全绿。

#### 17.8.4 验收结果（2026-12-14，代码提交 `f468a4ab7`，现编批次 `s2a-d7`）

1. **源码口径与仓库门禁**：`test/s2f-worker-paths.node-test.mjs`＋`test/s2g-param-limits.node-test.mjs` 18／18 通过；`pnpm typecheck` 0 错、`pnpm lint` 0 错（改动文件 0 告警）、`pnpm verify:pre-push` 通过。
2. **现编（批次 `s2a-d7`）与二进制门禁**：
   - x64 `b0914283f8c636f7ca15a52e5915a9554aaf4515070b9d31e5235bd8b9556772`、arm64 `e95ad8ba745a8435a43c2aeb8d66a27c6194bad948fce4fc4e7ba4128a945752`，双架构编译通过。
   - PE 门禁（两架构）：`--strict` 23／23、`--profile align-4.2.0` 37／37、无官方 `--strict` 21／21；对官方 4.2.0 的导入差集为空（x64 245 项／12 DLL，arm64 237 项／12 DLL）。
3. **覆盖缺口**：本块三处参数上限改动（`invokeAcceleratorAsync` pid `UINT32_MAX`、`applicationIconPngAsync` 首选句柄 `2^64`、`activateApplication`／`activateWindow` 校验）目前为源码口径＋双架构现编与 PE 门禁验证，未另写虚拟机交互会话同步返回探针（CI 运行后会覆盖全部回归与只读／矩阵套件）。

#### 17.8.5 补修：`activateApplication` 第 2 参 `expectedBundleId` 为可选（2026-12-14）

- 复查官方 `activateApplication`（`0x180046800`）反汇编确认：`0x18004684a` 仅要求 `argc >= 1 && IsNum(arg0)`；`0x180046929`–`0x180046952` 判断 `argc >= 2 && IsStr(arg1)`，不满足时跳到 `0x180046a5a` 继续激活，仅在提供非空 string 时校验目标进程映像路径（`lstrcmpiW`，不匹配返回 `false`）。
- 第七块 `f468a4ab7` 误将 `argc < 2 || !IsStr(info[1])` 写成直接返回 `false`，会拒绝合法的单参调用 `activateApplication(pid)`。本补修更正 `app_launch_win.cc` 与 `test/s2g-param-limits.node-test.mjs`（`S2g-3`）。

#### 17.8.6 第七块返修：错在哪、重读官方、改了什么、怎么验的（2026-12-14）

> 本节是追加的更正记录。§17.8.1–§17.8.5 的原文保留不动，与本节冲突的以本节为准。§17.8.5 写于发现问题的当时，只记了结论，没有记它是怎么来的、还欠着什么；那些在这里补齐。

**一、错在哪（如实）**

1. **`f468a4ab7` 把 `activateApplication` 的第 2 参写成了必填**。单参调用 `activateApplication(pid)` 从此恒返回 `false`，而本仓的 JS 就有单参调用点（`src/broker/server/nativeAxSource.ts` 的 `source.activateApplication = (pid) => activateApplication(pid)`）。这个状态在 `main` 上从 `f468a4ab7` 到 `9eef3e9ff` 存在了约两个半小时。随包分发的三件 `.node` 没有换装，所以它没有进过任何分发产物，只在源码与 CI 的现编件里。
   - 错的来源：结论转抄自取证笔记（`findings-s2f.md` 第 3 节写的是「其后还要求 argc≥2 且 arg1 为 string」），落规格之前没有自己读官方的反汇编。笔记把两条「跳过核对、继续激活」的转移读成了拒绝。
   - 为什么没有东西拦下：独立复核核的是「代码与规格一致」，规格本身错它就跟着过；CI 的只读套件不激活应用，输入×输出矩阵对参数校验行不比返回值。
   - 本来能拦下的两道门当时都没有跑：§17.8.3 计划里的变异检查与「修复前必须红」。事后补跑，这两道门都判红（变异 `G07` 被 `S2g-3` 拦下；修复前对照表里 `5f23e6e55` 一行 `S2g-3` 是红的）。§17.8.4 的验收结果里也没有写「这两项没有跑」。
2. **`9eef3e9ff` 没有在 Windows 上编译过就推送了**，推送前只跑了 `s2f`＋`s2g` 两个用例文件。CI 运行 `49223554347` 的 `Win32 addon rebuild + parity (x64)` 第 15 步红：`tests=356 pass=346 fail=1 skipped=9`，红的是 `S2b-8`——新加的 `ProcessImagePathK32` 调用让按 pid 取映像路径的调用点从 11 处变成 12 处。现编与 PE 门禁那一步是通过的。
3. **§17.8 里有两句是转抄的**：`captureApp`「arg1 已一致」（结论对，但当时没有自己核）与 `PerformClick` 尾部「不可达」（见下面第七行）。本次都重读了。

**二、重读官方（本次逐条自己读）**

工具：`out/cua-native-alignment/s2a-prep/s2g/const-refs.py`（读 `.rdata` 常量、按 `.pdata` 对齐反汇编、解析 IAT 槽）、`call-census.py`（全件直接调用点普查）；留档在同目录的 `const-refs-2.txt`、`const-refs-3.txt`、`call-census-1.txt`、`disasm-*.txt`。被测件是 `native/reverse/baseline/official-4.2.0-win-x64.node`（sha256 `e29b9901…c346c`），只读。

| 导出 | 官方在做什么（地址） | 本仓 | 结论 |
| --- | --- | --- | --- |
| `invokeAcceleratorAsync` 的 pid | `0x180039efb` `comisd xmm7, [0x1800afe00]`，`0x1800afe00`＝`0x41efffffffe00000`＝4294967295.0 | `f468a4ab7` 改回 `UINT32_MAX` | 一致 |
| `postMessageChar`／`Key`／`Scroll`／`Drag`／`Click` 的 pid | `0x180036e76`、`0x180037f1a`、`0x18003890f`、`0x1800394cc`、`0x18003df3d`，五处都读 `0x1800afe00` | `UINT32_MAX` | 一致（原本就一致） |
| `processExecutablePath` | `0x18000ce80`：`argc < 1` 或第 1 参不是 number → `null`（`0x18000ceba` → `0x18000d07b`）；有限（`0x18000cf4f`）、整数（`0x18000cf65`）、`> 0`（`0x18000cf75` `jae`）、`<= 4294967295.0`（`0x18000cf7f`），否则 `null`（`0x18000d052`）；路径为空 → `null`（`0x18000cf9c`） | 同 | 一致 |
| `captureApp` | 第 1 参走 `napi_get_value_int32`（`0x18002d7e2`，IAT 槽 `0x1800c4a98`），`<= 0` → `null`；第 2 参：`argc < 2` → `0x18002daa7`（前台优先选主窗口），给了数就要求有限、整数、`> 0`（`0x18002d984`–`0x18002d9b1`）且 `<= 2^53-1`（`0x18002d9b7` 读 `0x1800afe08`），否则 `null`（`0x18002da7b`） | 同 | 一致。`findings-s2f.md` 把第 2 参的上限写到了第 1 参上，§17.8.1 第 3 条只说了第 2 参 |
| `applicationIconPngAsync` | `argc < 1` 或第 1 参不是 number → `null`（`0x1800454f9`）；pid 有限、`> 0`（`0x1800452b7`）、整数（`0x1800452ca`），没有上界，否则 `null`（`0x1800454d0`）；第 2 参见下面一段 | 上界 `f468a4ab7` 改成 2^64；本次把转换改成官方的 2^63 调整 | 一致 |
| `activateApplication` | `0x180046800`：见下 | `9eef3e9ff` 已改 | 参数部分一致 |
| `activateWindow` | `0x180047580`：见下 | `f468a4ab7` 已补 | 参数部分一致 |
| `PerformClick` 尾部 | `0x18001c320`–`0x18001c394`：会话串非空 → `0x18005fd70(x, y, pid, 修饰键, 会话)`；否则修饰键非 0 → `0x18005f8e0(x, y, pid, 修饰键, 1)`；否则 pid 非 0 → `0x18005f8e0(x, y, pid, 0, 0)`；否则 `0x18005f640(x, y)`。修饰键初值 `0xa`（`0x18001c0fa`），循环里逐个 `movzx edi, word ptr [rbx]`（`0x18001c110`） | 不动 | 后两支要某个修饰键的 VK 为 0 才到得了。§17.8.1 第 2 条写的「不可达」以此为条件；和弦解析会不会产出 VK 0 没有逐字核，**未核实** |

`applicationIconPngAsync` 的第 2 参（`0x1800452df`–`0x1800453c7`）：`argc < 2`（`jb 0x1800453ca`）或不是 number（`jne`）→ 句柄留 0；非有限（`0x180045384` `jg`）、`<= 0`（`0x180045386` `comisd xmm6, xmm8`／`0x18004538b` `jbe`）、`> 2^64`（`0x18004538d` `comisd xmm0, [0x1800afe18]`／`0x180045399` `jb`）都只是跳到 `0x1800453ca`，不是拒绝；中间没有 floor 比较。满足时 `0x18004539b`–`0x1800453c7` 先按 2^63（`0x1800afe10`）调整再 `cvttsd2si`，2^64 这一点得 `0x8000000000000000`。pid 在 `0x180045410` `cvttsd2si` 后取低 32 位。

`activateApplication`（`0x180046800`）的参数部分：

| 官方 | 地址 |
| --- | --- |
| 启动失败态 → `false` | `0x18004683d`／`0x180046844` → `0x180046edf` |
| `argc < 1` 或第 1 参不是 number → `false` | `0x18004684a` `cmp qword ptr [rdx + 0x20], 1`／`0x18004684f` `jb 0x180046edf`；`0x18004686d`／`0x180046870` |
| pid 有限（`0x1800468e8`／`0x1800468f0`）、整数（`0x1800468f9`／`0x180046902`、`0x180046908`）、`> 0`（`0x18004690e`／`0x180046912`）、`<= 4294967295.0`（`0x180046918`／`0x180046920`），否则 `false` | → `0x180046eb2` |
| `argc < 2` → 跳过对第 2 参的处理 | `0x180046929` `cmp qword ptr [rsi + 0x20], 2`／`0x18004692e` `jb 0x180046a5a` |
| 第 2 参不是 string → 跳过 | `0x18004694f` `cmp eax, 4`／`0x180046952` `jne 0x180046a5a` |
| 第 2 参是空串 → 跳过 | `0x18004698b` `cmp qword ptr [rbp - 0x10], r14`／`0x18004698f` `je 0x180046a51` |
| UTF-8 转宽串失败 → `false` | `0x1800469c5` `call 0x180005050`／`0x1800469cc` `je 0x180046b29` |
| 该 pid 的映像路径（`0x18000cd60`）为空 → `false` | `0x1800469d2`／`0x1800469d6` → `0x180046b29` |
| `lstrcmpiW(映像路径, 第 2 参)` 不为 0 → `false` | `0x1800469f8`（IAT 槽 `0x18009f0e0`＝`KERNEL32.dll!lstrcmpiW`）／`0x180046a00` → `0x180046b29` |
| `0x180046b29`：`call [0x1800c4990]`，`edx = 0` → 布尔 `false` | `0x180046b29`–`0x180046b33` |

`activateWindow`（`0x180047580`）的参数部分：`argc < 3` 或三个实参的类型不是 number、string、number → `false`（`0x1800475cf`–`0x18004763d` → `0x180047d42`）；pid 的四项检查在 `0x18004775f`–`0x18004779b`，不过 → `false`（`0x180047d12`）；bundle 为空 → `false`（`0x1800477a1` → `0x180047ce5`）；windowId 的四项检查在 `0x1800477ac`–`0x1800477e8`，上限读 `0x1800afe18`，不过 → `false`（`0x180047ce5`）；句柄 `0x1800477ee`–`0x18004781a` 按 2^63 调整。四个出口都是布尔 `false`。

**按 pid 取映像路径（`0x18000cd60`）的调用点普查**（`call-census.py`，全件的直接 `call`）：官方 **11 处**——`processExecutablePath` `0x18000cf96`、`MakeWindowEntry`（`0x1800fd30`）`0x18000fe03`、`screenCaptureProbeWindows` `0x180022b30`、`enumerateSurfacesForFrame` `0x18002576e`／`0x1800257b2`／`0x180025873`、`frameWindowContext` `0x180029380`、`windowsOperationScene` `0x18002ae11`、图标工作类的帮助函数（`0x180044600`）`0x180044814`、`activateApplication` `0x1800469b7`、`activateWindow` `0x1800478d8`；按句柄取的那个函数（`0x180068fa0`）3 处，与 §17.2.3 相同。官方的顶层窗口枚举（`0x1800c5e0`）不在其中。本仓在 `9eef3e9ff` 时是 12 处：多出来的是 `EnumTopWindows`，它对每个窗口取一次映像路径。§17.2.3 归位表里「`EnumTopWindows` ← `activateApplication`，官方 `0x180046800`」那一行对得不准：官方 `0x180046800` 里的那一处是 `activateApplication` 自己核对第 2 参用的，不在枚举里。

**三、本次改了什么**

1. `surface_menu_win.cc` `EnumTopWindows`：删掉枚举之后对每个窗口取映像路径、查 AUMID 的循环。它唯一的调用方 `ActivateApplication` 只用 pid 与 hwnd；官方的枚举不做这两件事。归位之后本仓也是 11 处，与官方逐处对应。
2. `screen_capture_win.cc` `applicationIconPngAsync`：首选句柄的转换改成官方的写法（按 2^63 调整再 `cvttsd2si`）。
3. `test/s2b-native-imports.node-test.mjs` `S2b-8`：期望表里 `surface_menu_win.cc:EnumTopWindows` 换成 `app_launch_win.cc:ActivateApplication`，注释里写明官方 11 处的地址。
4. `test/s2g-param-limits.node-test.mjs`：`S2g-2` 加严（越界不是拒绝、不查整数、2^63 调整的先后、pid 的三项检查）；`S2g-3` 加严（第 2 参不是必填、可选分支里「非空 → 取映像路径 → `lstrcmpiW` → `false`」的先后）；新增 `S2g-5`（`EnumTopWindows` 不取映像路径、不查 AUMID）。
5. **仍然不对齐、照旧记着的**：`activateApplication` 的选窗与激活算法（本仓取枚举到的第一个窗口、找到就返回 `true`；官方先看前台窗口是不是目标的可见窗口，再对每个可见的目标窗口 `SetForegroundWindow`，返回值看最后那个窗口的进程是不是前台——`0x180046a5a`–`0x180046e1b`），以及 `activateWindow` 的完整性门禁。这两条 §17 已有记录，另立一块做。

**四、怎么验的（实际做过的）**

- 三个源码口径的用例文件 32／32（`s2f` 14、`s2g` 5、`s2b` 13）。
- **修复前对照**（`out/cua-native-alignment/s2a-prep/s2g/s2g-red.py`，结果 `s2g-red-2.txt`）：拿现在的三个用例文件去读各个提交上的源码（`git archive`，不检出）——

  | 源码来自 | S2g-1 | S2g-2 | S2g-3 | S2g-4 | S2g-5 | S2b-8 | 合计 |
  | --- | --- | --- | --- | --- | --- | --- | --- |
  | `5d487a93a`（第七块之前） | 红 | 红 | 红 | 红 | 红 | 红 | 32 条里 8 红 |
  | `5f23e6e55`（第七块推送时） | 绿 | 红 | **红** | 绿 | 红 | 红 | 4 红 |
  | `9eef3e9ff`（CI 运行 `49223554347` 红的那一版） | 绿 | 红 | 绿 | 绿 | 红 | **红** | 3 红 |
  | 工作区 | 绿 | 绿 | 绿 | 绿 | 绿 | 绿 | 32 绿 |
  | 工作区的 CRLF 副本 | 绿 | 绿 | 绿 | 绿 | 绿 | 绿 | 32 绿 |

- **变异检查**（`out/cua-repin-420/plugins-420/scripts/r3b/s2g-make-mut.py`，由 `out/cua-native-alignment/s2a-prep/s2g/gen-mutation-script.py` 从第六块的 `s2f-make-mut.py` 生成，不是手写的）：第六块的 49 个变异里 `M02`、`M07`、`M08` 改成新名字后原样保留，加第七块的 `G01`–`G18`，每个变异跑三个用例文件。**三轮都是 67／67 被拦、`missed=0`、`broken=0`**，未变异的对照通过。其中 `G07`「第 2 参写成必填（第七块代码提交的错）」由 `S2g-3` 拦下。
- Helper 包完整的 `test` 脚本（macOS，`out/cua-native-alignment/s2a-prep/s2g/pkg-test-1.log`）：`tests=357 pass=357 fail=0 skipped=0`，`native-link-integrity: OK`。
- 自己的错，照记：变异脚本的第一次生成没把 `binding.gyp` 带进暂存副本，未变异的对照里 `S2b` 有一条读不到文件（`s2g-control-1.log`），改了生成器重来；新用例第一版有两处写错（期望表没有按排序写、把函数开头的一行放进了块内断言），是用例自己当场报出来的。
- **还没有做的**（以之后的补记为准）：`pnpm typecheck`／`pnpm lint`／`pnpm verify:pre-push`；现编批次 `s2a-d8` 与 PE 门禁；虚拟机交互会话里对官方、`s2a-d6`（第七块之前）、`s2a-d7`（第七块推送时）、`s2a-d8`（返修后）四件比 `activateApplication` 的单参、双参匹配、双参不匹配与非整数 pid；独立复核；推送与 CI。

#### 17.8.7 第七块返修的验收结果（2026-12-15；代码提交 `dbc392602`，现编批次 `s2a-d8`）

> 本节是 §17.8.6 第四部分末尾「还没有做的」各项的实况补记，原文保留不动。证据目录 `out/cua-native-alignment/e2e-evidence/cua-repin-420/win11-s2h/`（说明见其中 `README.md`），不入库。

**一、仓库门禁（`dbc392602` 的树）**

`pnpm typecheck` 0 错、`pnpm lint` 0 错（693 告警 0 错误，改动文件 0 诊断）、`pnpm verify:pre-push` 0（`architecture: OK`，violations 0，affected 0／183）。留档 `out/cua-native-alignment/s2a-prep/s2g/typecheck-3.log`、`lint-3.log`、`verify-pre-push-4.log`（都在提交 `dbc392602` 之后跑的）。

**二、现编批次 `s2a-d8`（`dbc392602`）与二进制门禁**

- x64 `0d991814c20dcf699f41b880c884942fc3630de9a426d305e9190613dc560eb2`（771,072 B）、arm64 `3f8b485baed551117ffea4454d1527f95f33ab9066333b42d59d6cb657696c1a`（902,144 B），两架构 0 Warning(s) 0 Error(s)。
- PE 门禁（两架构）：`--strict` 23／23、`--profile align-4.2.0` 37／37、无官方 `--strict` 21／21；对官方 4.2.0 的导入逐项相同（x64 245 项／12 DLL，arm64 237 项／12 DLL，`onlyOfficial` 与 `onlyCurrent` 都是空），导出目录一致（2 个导出、N-API 7、136 B）。
- 虚拟机里的 `C:\B\s2a-d8\…\out\<arch>\Release\ax_native_win.node` 在两处读到的 sha256（状态脚本的 `Get-FileHash`、cmd 里的 `certutil -hashfile`）都与现编件落盘时记录的相同。

**三、虚拟机交互会话对照（`win11-s2h`，探针 v2，运行 `ia3`，读数 `S2H_READ_OK`）**

做法：Parallels「Windows 11」的交互会话（drora、Interactive、Limited）里，cmd 起一个 `charmap.exe` 当靶窗；同一个 Electron-as-node 宿主（node 24.21.0／electron 44.7.0；x64 腿是 Prism 下的 x64 宿主，arm64 腿是原生宿主）依次加载官方 4.2.0、`s2a-d6`（`fa6bd8548`，第七块之前）、`s2a-d7`（`f468a4ab7`，第七块推送时）、`s2a-d8`（返修后），逐个调用 `activateApplication` 23 例、`activateWindow` 16 例。每个 addon 开跑前把靶窗置前（四次的 `ACTIVATE=` 都是 `n/a`，即本来就在前台），每个点名靶窗的样例前后各读一次前台窗口的 pid 与靶窗状态。

被测件哈希三方一致（三批现编的落盘记录、虚拟机里 `certutil -hashfile`、探针行里的 `addonSha256`）：

| 件 | x64 sha256 | arm64 sha256 |
| --- | --- | --- |
| 官方 4.2.0 | `e29b9901f2a3e7b6de6a793b45dc9614f64eee3100878d82aff8fc1ae90c346c` | `8c082a5b531cb49613fbcdf47892d06e8f2bf2e7edaaa7346140723c8a9b02eb` |
| `s2a-d6` | `0be417c6c51cc49b790b8d72a22d111009f08f3dbd9481a230e77e2996859b44` | `2720756db51d2d3eff6615653ca86e2cfd1ec810f40749fbc76e7015c174b96d` |
| `s2a-d7` | `b0914283f8c636f7ca15a52e5915a9554aaf4515070b9d31e5235bd8b9556772` | `e95ad8ba745a8435a43c2aeb8d66a27c6194bad948fce4fc4e7ba4128a945752` |
| `s2a-d8` | `0d991814c20dcf699f41b880c884942fc3630de9a426d305e9190613dc560eb2` | `3f8b485baed551117ffea4454d1527f95f33ab9066333b42d59d6cb657696c1a` |

两腿的 39 例逐例相同（x64 与 arm64 的表一样）：

| 导出与样例 | 官方 | `s2a-d6` | `s2a-d7` | `s2a-d8` |
| --- | --- | --- | --- | --- |
| `activateApplication`：无参、`0`、`-1`、`4.5`、`Infinity`、`NaN`、`2^31`、`2^32`、`2^53`、字符串、`null`、`undefined`、pid 4（13 例） | false | false | false | false |
| `activateApplication(pid + 0.5)` | false | **true** | false | false |
| `activateApplication(pid)`、`(pid, undefined)`、`(pid, 123)`、`(pid, null)`（4 例） | true | true | **false** | true |
| `activateApplication(pid, "")` | true | true | true | true |
| `activateApplication(pid, 不存在的路径)` | false | **true** | **true** | false |
| `activateApplication(pid, 映像路径)`、`(pid, 映像路径全大写)`（2 例） | true | true | true | true |
| `activateApplication(pid, 映像路径 + "\x")` | false | **true** | **true** | false |
| `activateWindow()`、`(pid, 映像路径)`（2 例） | false | false | false | false |
| `activateWindow(pid + 0.5, 映像路径, hwnd)` | false | **true** | false | false |
| `activateWindow(字符串 pid, …)`、`(pid, "", hwnd)`、`(pid, 不存在的路径, hwnd)`、`(pid, 映像路径, 0)`、`(…, -1)`、`(…, NaN)`、`(…, 2^63)`、`(…, 2^64)`、`(…, 2^64 + 4096)`、`(pid, 映像路径, 字符串 hwnd)`（10 例） | false | false | false | false |
| `activateWindow(pid, 映像路径, hwnd + 0.5)` | false | **true** | false | false |
| `activateWindow(pid, 映像路径, hwnd)`、`(pid, 映像路径全大写, hwnd)`（2 例） | true | true | true | true |

- **`s2a-d8` 与官方 39／39 相同**，两腿都是。
- **回归显示出来了**：`s2a-d7` 在 `(pid)`、`(pid, undefined)`、`(pid, 123)`、`(pid, null)` 四例返回 `false`，官方与 `s2a-d8` 返回 `true`。`s2a-d7` 在 `(pid, "")`、两条不匹配路径上是 `true`，因为它不核对映像路径。
- **第七块改掉的东西显示出来了**：`s2a-d6` 在 `pid + 0.5`（两处）与两条不匹配路径上是 `true`；`activateWindow` 的 16 例里 `s2a-d7` 与官方逐例相同（第七块给这个导出写的校验第一次就是对的），`s2a-d6` 只在 `pid + 0.5`、`hwnd + 0.5` 两例不同（`Int32Value`／`Int64Value` 截断）。
- **官方的值与预期表 39／39 相同**。预期表的官方列是我自己读官方 x64 反汇编定的（`activateApplication` 的地址见 §17.8.6 第二部分；`activateWindow` 的校验部分见 §17.8.6 第二部分末段，校验之后的部分见下面第五部分）。**arm64 官方件没有读反汇编**，arm64 这一列只有运行时证据。
- 顺带的一处运行时证据：探针传给第 2 参的映像路径是 .NET 报的 `C:\WINDOWS\System32\charmap.exe`，`QueryFullProcessImageNameW` 答的是 `C:\Windows\System32\charmap.exe`（只差大小写），官方与 `s2a-d8` 的「映像路径」「全大写」两例都是 `true`——官方与 `s2a-d8` 的比较都不区分大小写。
- 每个 addon 的 `isTrusted` 为 `true`、`isInteractiveSession` 为 `true`、无启动错误、导出 97 项；cmd 跑在会话 1；每腿四次探针的退出码都是 0；靶窗只停了自己这一个 pid；私有 TEMP 无残留。跑前跑后的状态检查都是 `S2H_STATE_OK`（八件二进制与两个宿主哈希不变、无残留进程、无 charmap、本块的临时计划任务已注销）。
- 运行 `ia2`（探针 v1，只含 `activateApplication` 23 例）另有两腿的独立读数 `S2H_READ_OK`，23 例与 `ia3` 逐例相同。运行 `ia1`（探针第一版，x64 一腿）那 23 例的值也与上表相同，但探针自己有三处错（事实被包了两层、靶窗状态读成空、`QueryFullProcessImageNameW` 读回一个 `C`），读数 `BAD`，不作证据。

**四、读数脚本与自检**

`s2h-read.py` 从落盘的宿主日志重新解析并判定，任何一项不过就 `S2H_READ_BAD`：包装器标记、文件段齐全有序、`LEG=`／`LABEL=`、宿主架构、会话 1、五件哈希、四个退出码、靶窗（pid 与句柄非零、进程名、未退出、没有预先存在的 charmap、两个 API 报的路径是同一个文件）、每个 addon 前后的 cmd 级前台状态、`CLOSED … LEFT=0 CHARMAP_LEFT=0`、探针行里的版本／架构／`isTrusted`／`isInteractiveSession`／启动错误／导出数／靶窗、样例齐全有序且点名了正确的导出、每例都调用成功且是布尔、每个点名靶窗的样例前后与开头结尾前台状态都保持、每个 addon 的值与它的预期表、`s2a-d8` 等于官方、`s2a-d7` 与 `s2a-d6` 在指定的样例上不等于官方（否则算「没有显示」）。自检 62 例全过（58 例应 BAD 的都 BAD、4 例应 OK 的都 OK），其中包括 `ia1` 出现过的三种形态与 `ia2` 出现过的形态。

**看过数据之后改过的一条判据（照记）**：读数脚本第一版要求 `QueryFullProcessImageNameW` 与 .NET 报的映像路径逐字节相等，`ia2` 因此读成 `BAD`（`run/read-ia2.log` 留着）。实测两者只差大小写，这是我自己的假设不对，改成了「不区分大小写相等」。除此之外没有改过任何判据。

**五、重读官方 `activateWindow`（`0x180047580`）校验之后的部分时记下的（留给下一块用）**

留档 `out/cua-native-alignment/s2a-prep/s2g/disasm-activate-window-2.txt`（第 166 行起）与 `iat-slots-activate-window.txt`（IAT 槽对应的 API 名）。

1. `0x180047822`–`0x18004784e`：先 `IsWindow`（槽 `0x18009f650`），再 `GetWindowThreadProcessId(hwnd, &pid)`（`0x18009f558`），pid 不等就跳 `0x180047c68`；`0x180047854` 句柄为 0 也跳 `0x180047c68`。
2. `0x180047860`–`0x180047893`：`IsWindowVisible`（`0x18009f5b8`）为假时要求 `IsIconic`（`0x18009f4d0`）为真；然后 `GetWindowLongW(hwnd, -20)`（`0x18009f550`）取 `& 0x40080`，等于 `0x80` 就跳 `0x180047c68`。
3. `0x180047899`–`0x18004790d`：第 2 参转宽串失败、长度为 0、该 pid 的映像路径（`0x18000cd60`）为空、`lstrcmpiW`（`0x18009f0e0`）不为 0，各跳到失败出口。
4. **完整性门禁**（`0x180047913`–`0x180047943`）：`cmp byte ptr [0x1800c6073], al`，标志位没置就跳 `0x180047b49`；否则 `call 0x1800049b0(pid, &级别)`，没读到也跳 `0x180047b49`；读到了就拿它与 `[0x1800c3ba0]`（自身）比，`ja 0x180047b49`。本仓的 `ActivateWindow` 没有这一段（已记的已知差异）。
5. **激活**（`0x180047949`–`0x1800479e1`）：最小化则 `ShowWindow(9)`；`GetForegroundWindow` 已是它就跳过；否则 `SetForegroundWindow`，再看一次，还不行就 `AttachThreadInput` 到前台线程后 `BringWindowToTop`＋`SetForegroundWindow` 再解挂。
6. **返回值是轮询出来的**（`0x180047a00`–`0x180047a42`）：最多 0x32（50）轮，每轮 `IsWindow`、pid 相等、`GetForegroundWindow() == hwnd` 成立就走 `0x180047a9a`（`mov dl, 1`），否则 `Sleep(0xa)`（`0x18009f2e0`＝`KERNEL32.dll!Sleep`）进下一轮；轮询耗尽走 `0x180047a44`（`xor edx, edx`，布尔 `false`）。本仓只看一次 `GetForegroundWindow() == hwnd`。

`0x180047b49`、`0x180047bb1`、`0x180047b7d`、`0x180047c68` 这几个出口我**没有往下读**它们各自落到哪个返回值，只从上面的路径推断是 `false`；运行时上表里官方对那 16 例的回答与这个推断一致。这两段（完整性门禁、轮询）连同 `activateApplication` 的选窗与激活算法（`0x180046a5a`–`0x180046e1b`，本节的地址表不覆盖那一段，动手前须重新逐条读）另立一块。

**六、仍然没有运行时证据的（照实记）**

- `applicationIconPngAsync` 首选句柄的 2^63 调整：只有一个窗口的靶进程看不出用没用首选句柄，只有源码口径（`S2g-2`）与静态读数。
- `invokeAcceleratorAsync` 的 pid 上限（第七块从 `INT32_MAX` 改回 `UINT32_MAX`）：第六块 `win11-s2f` 的 `iar2` 里有 pid 边界样例，但官方的拒绝路径与「不可用」都同步返回 `{ok:false, result:"unavailable"}`，观察不到上限（§17.7.6 第 7 条已记）；本块没有另写探针，只有源码口径与静态读数。
- `activateWindow` 句柄的 2^63 调整写法：真窗口句柄没有高位，`2^63`／`2^64` 两例官方与我方都是 `false`，分不出写法，只有源码口径（`S2g-4`）与静态读数。
- arm64 官方件：只有运行时对照，没有静态反汇编。
- 原生 x64 Windows（远程机器）上没有跑过这个探针；交互会话腿要等用户给时间窗。

**七、CI 记录（只改台账的全绿运行不单独推送，折记在这里）**

| 提交 | CI 运行 | 结果 | x64 作业第 15 步 |
| --- | --- | --- | --- |
| `5d487a93a`（第六块验收记录） | `49154853518` | 9／9 全绿 | `tests=352 pass=343 fail=0 skipped=9` |
| `5f23e6e55`（第七块验收记录） | `49186067167` | 9／9 全绿 | `tests=356 pass=347 fail=0 skipped=9` |
| `9eef3e9ff`（第 2 参补修） | `49223554347` | `Win32 addon rebuild + parity (x64)` 失败，其余 8 个成功 | `tests=356 pass=346 fail=1 skipped=9`，红的是 `S2b-8` |

`5f23e6e55` 那一次全绿时回归已经在里面了（§17.8.6 第一部分），CI 的套件没有碰到它。返修自身的推送与 CI 结果另记。

### 17.9 第八块：`activateApplication` 的选窗与激活算法、`activateWindow` 的完整性门禁与返回值轮询（2026-12-15）

#### 17.9.1 范围、官方读数、本仓差异与施工计划（2026-12-15，开工前定的；结果另记，本节不预支）

**一、范围与读数留档**

第七块留下的两条已知差异（§17.8.6 第三部分第 5 条、§17.8.7 第五部分）：`activateApplication` 校验之后的部分与 `activateWindow` 校验之后的部分。本块把这两段连同它们调用的三个函数（顶层窗口枚举、按 pid 取完整性级别、模块初始化里写两个全局的那一段）逐条读过，对齐本仓的 `ActivateApplication`／`ActivateWindow`，去掉 `ActivateApplication` 专用的那个枚举 `EnumTopWindows`，补上本仓没有的完整性门禁。

官方 4.2.0 x64 件（sha256 `e29b9901…c346c`）的函数边界（`.pdata`）：`activateApplication` `0x180046800`–`0x180046f95`，`activateWindow` `0x180047580`–`0x180047dff`，模块初始化 `0x180047f80`–`0x180049072`，`0x18000c500`–`0x18000c5ca`，`0x18000c5e0`–`0x18000c77d`，`0x1800049b0`–`0x180004a50`（之后的冷块是它的续段）。读数留档 `out/cua-native-alignment/s2a-prep/s2i/`（不入库）：`official-activate-application.txt`、`official-activate-application-tail.txt`、`official-activate-window.txt`、`official-enum-raw.txt`（`0x18000c4a0`–`0x18000c5e0`）、`official-enum-top-windows.txt`、`official-integrity-level.txt`、`official-init-ready.txt`（`0x180048100`–`0x180048420`）、`ripref-gate-globals.txt`、`pdata-bounds.txt`、`call-census-enum.txt`。工具：`s2i-dis.py`（带 IAT 槽名与 rip 相对目标读数的反汇编）、`s2i-pdata.py`、`s2i-ripref.py`（逐指令确认的穷举引用扫描）、第七块起的 `s2g/call-census.py`。下面第二部分的每一条都是我自己读的，没有转抄取证笔记或复核员的结论。

**读数工具与初稿上的三处错，照记**：(1) `s2i-dis.py` 的名字表里把枚举函数写成了 `0x1800c5e0`（少一个 0，落在 `.data` 的 BSS 里），第一次导出是 0 条指令，改成 `0x18000c5e0` 才导出来。§17.8.6 第二部分末段「官方的顶层窗口枚举（`0x1800c5e0`）」写的也是少一个 0 的形式，指的就是 `0x18000c5e0`（原文不动，以本条为准）。(2) 先写的 `s2i-xref.py` 是整段 `.text` 线性反汇编后逐条算 rip 相对目标，在跳转表之后会失步——它漏掉了 `0x1800483fa` 这个唯一的写者；第一版 `s2i-ripref.py` 又因为没有算位移后面的立即数漏掉了 `0x180046a5f`。现在的 `s2i-ripref.py` 把 `.text` 里每个 4 字节窗口都当成位移（后跟 0／1／2／4 字节立即数各算一次），再对每个候选从它之前 11 个字节内的每个起点各解码一次，只认「一条指令正好跨过位移、且 objdump 的注释指向目标地址」的解码。引用普查以它为准；`s2i-xref.py` 与它的输出 `xref-runtime-region.txt` 不作证据。(3) 本节第一稿把 `0x40080` 拆成了带 `WS_EX_TOPMOST` 的三个标志，错了：`0x8` 不在里面，`0x40080` 只是 `WS_EX_APPWINDOW`｜`WS_EX_TOOLWINDOW`（动手前对着常量重算过，提交前改掉）；连带作废了「带 `TOPMOST` 的工具窗」这个对照样例。

**二、官方行为（逐条，地址都是官方 x64 件）**

1. **顶层窗口枚举分两层**。
   - `0x18000c500`（原始收集，`rcx`＝出参 `vector<HWND>*`）：局部 `vector<HWND>` 清零（`0x18000c514`–`0x18000c51d`）；`EnumWindows(0x18000c4e0, &局部)`（IAT 槽 `0x18009f6d8`＝`USER32.dll!EnumWindows`，`0x18000c52e`）；回调 `0x18000c4e0`–`0x18000c4ff` 只做 `push_back(hwnd)` 并返回 1，**没有任何过滤**；枚举完把局部整体拷进出参（`0x18000c534`–`0x18000c5a3`），再析构局部。所以列表就是 `EnumWindows` 的顺序（Z 序，从上到下）。
   - `0x18000c5e0`（过滤，`rcx`＝出参、`edx`＝pid）：`*out = {}`（`0x18000c60b`–`0x18000c612`），按候选数 `reserve`（`0x18000c61e`–`0x18000c6bb`），再逐个判断（`0x18000c6d0`–`0x18000c744`）：句柄为 0 跳过（`0x18000c6db`）；`IsWindowVisible`（IAT 槽 `0x18009f5b8`）为假跳过（`0x18000c6e3`–`0x18000c6eb`）；`GetWindowLongW(hwnd, -20)`（`0x18009f550`）`& 0x40080` 等于 `0x80` 跳过（`0x18000c6f5`–`0x18000c705`）；`pid != 0` 时出参先清 0、`GetWindowThreadProcessId`（`0x18009f558`）、与 pid 不等跳过（`0x18000c707`–`0x18000c72b`），`pid == 0` 不按 pid 过滤；其余 `push_back`（`0x18000c738`）。
   - `0x40080`＝`WS_EX_APPWINDOW`（`0x40000`）｜`WS_EX_TOOLWINDOW`（`0x80`），不含 `WS_EX_TOPMOST`（`0x8`）。「等于 `0x80`」＝带 `TOOLWINDOW` 且没有 `APPWINDOW`，与是否 `TOPMOST` 无关。下文把这种窗口叫**纯工具窗**。
2. **按 pid 取完整性级别** `0x1800049b0(pid, DWORD* out)`：`pid == 0` 或 `out` 为空 → 假（`0x1800049bb`–`0x1800049c6`）；`OpenProcess(0x1000, 0, pid)`（`0x18009f300`）失败 → 假（`0x1800049d8`–`0x1800049de`）；`OpenProcessToken(h, 0x8, &token)`（`0x18009f010`）失败 → 只关进程句柄、假（`0x1800049fc`–`0x1800049fe` → `0x180004a3d`–`0x180004a46`）；第一次 `GetTokenInformation(token, 0x19, 0, 0, &needed)`（`0x18009f018`）**的返回值不看**（`0x180004a22`–`0x180004a2d`），`needed == 0` → 关令牌与进程两个句柄、假（`0x180004a30`–`0x180004a46`）；按 `needed` 分配并清零再取一次，两次调用后都关句柄，失败 → 释放、假（`0x180004a50`–`0x180004ac1`）；`sid = *(PSID*)buf`，空或 `IsValidSid`（`0x18009f008`）为假 → 假（`0x180004ac3`–`0x180004ad3`）；`*GetSidSubAuthorityCount(sid)`（`0x18009f020`）为 0 → 假（`0x180004ad8`–`0x180004ae3`）；`*out = *GetSidSubAuthority(sid, 数-1)`（`0x18009f000`；**整个 DWORD，没有 `& 0xFFF`**）→ 真（`0x180004aea`–`0x180004af7`）。本仓 `QueryPidIntegrityRid`（`ax_win_state.cc`）与之逐步对应。
3. **两个全局的初始化与引用**。模块初始化里（`0x18004829e`–`0x1800483fa`）：`[rsp+0x58] = 0`，`OpenProcessToken(GetCurrentProcess(), 0x8, &token)` 失败 → 直接去 `0x1800483fa`，此时 `al` 就是它的返回值 0（`0x1800482b6`–`0x1800482be`）；`GetTokenInformation(TokenIntegrityLevel)` 取长度（`0x1800482e3`），`needed == 0` → 关句柄、`al = 0`（`0x1800482ee`–`0x180048300`）；分配并清零、再取一次（`0x18004834b`）、关句柄，失败 → 关令牌句柄、释放、`al = 0`（`0x180048356`–`0x18004839a`）；`count = *GetSidSubAuthorityCount`（直接取 `buf` 的第一个指针当 sid，不像 `0x1800049b0` 那样查空与 `IsValidSid`），`count == 0` → 释放、`al = 0`（`0x1800483ae`–`0x1800483b3`）；成功则 `[0x1800c3ba0] = *GetSidSubAuthority(sid, count-1)`（`0x1800483ba`–`0x1800483c2`）、释放、`al = 1`（`0x1800483f8`）；`0x1800483fa`：`[0x1800c6073] = al`。文件里两个全局的初值：`[0x1800c3ba0]`＝`0x00002000`，`[0x1800c6073]`＝0。引用普查（`s2i-ripref.py`：2 个目标、33 个候选、确认 8 处）：`0x1800c6073` 恰好 3 处——读 `0x180046a5f`（`activateApplication`）、读 `0x180047918`（`activateWindow`）、写 `0x1800483fa`（初始化）；`0x1800c3ba0` 恰好 5 处——读 `0x18002d8a3`、`0x18003c4ba`、`0x180046a86`、`0x180047939`，写 `0x1800483c2`。即 `[0x1800c6073]` 是「初始化时自身级别读到了」的一次性标志，之后不变。
4. **`activateApplication` 校验之后**（`0x180046a5a`–`0x180046e17`）：
   - **完整性门禁，三条都是拒绝**（`0x180046a5a`–`0x180046a90`）：`[rsp+0x30] = 0`；`cmp byte ptr [0x1800c6073], 0`、`je 0x180046e81`；`cvttsd2si r15, xmm6`（pid）、`call 0x1800049b0(pid, &[rsp+0x30])`、`test al, al`、`je 0x180046e81`；`mov eax, [0x1800c3ba0]`、`cmp [rsp+0x30], eax`、`ja 0x180046e81`（无符号比较）。`0x180046e81`：`xor edx, edx` → `call [0x1800c4990]`（`napi_create_boolean`，`.data` 里的 napi 函数指针槽，不是导入表）→ `0x180046f34` 把布尔写进返回槽，即 `false`。
   - **前台快路径**（`0x180046a96`–`0x180046b24`）：`r12 = GetForegroundWindow()`；`r12` 为 0 → `0x180046c00`（枚举）；`[rsp+0x30] = 0`、`GetWindowThreadProcessId(r12, &[rsp+0x30])`、与 pid 不等 → 枚举；`IsWindowVisible(r12)` 为假 → 枚举；`GetWindowLongW(r12, -20) & 0x40080 == 0x80` → 枚举；都过 → `mov dl, 1` → `call [0x1800c4990]` → `0x180046f34`，即 `true`。**不枚举、不激活。**
   - **选窗**（`0x180046c00`–`0x180046cfa`）：`call 0x18000c5e0(&[rsp+0x50], pid)`；`begin == end` → `0x180046c1a`（`xor edx, edx`，即 `false`）。否则 `rsi = *begin`（`0x180046c96`）——**只取第一个**。此后到返回没有任何转移回到 `0x180046c96`；这一段里唯一的向后转移是 `0x180046e2b` 与 `0x180046e5f` 的 `je 0x180046c6f`，那是 `napi_create_boolean` 失败时的返回路径。对这第一个窗口复核：`IsWindow` 假、属主 pid 不等、句柄为 0、`IsWindowVisible` 假、`& 0x40080 == 0x80`，都跳 `0x180046e4d`（`xor edx, edx` → `call [0x1800c4990]` → `0x180046c6f` 写返回槽，即 `false`）。**复核不过不试下一个窗口。**
   - **激活**（`0x180046d00`–`0x180046dc6`）：`IsIconic(hwnd)` 真 → `ShowWindow(hwnd, 9)`；`SetForegroundWindow(hwnd)`；`fg = GetForegroundWindow()`，为 0 时前台 pid 记 0，否则 `GetWindowThreadProcessId(fg, &pid)`；前台 pid 等于目标 pid → `0x180046dc6`（复核）。不等时：`r12`（**调用前的那个前台窗口**，`0x180046a9c` 取的）为 0 → `0x180046dae`（调一次 `GetCurrentThreadId()`，结果不用）→ `0x180046db4`；否则 `fgT = GetWindowThreadProcessId(r12, 0)`、`cur = GetCurrentThreadId()`，`fgT == 0`、`fgT == cur`、`AttachThreadInput(cur, fgT, TRUE)` 失败，三者任一 → `0x180046db4`；挂上了则 `BringWindowToTop(hwnd)`、`SetForegroundWindow(hwnd)`、`AttachThreadInput(cur, fgT, FALSE)` → 复核。`0x180046db4`：`BringWindowToTop(hwnd)`、`SetForegroundWindow(hwnd)`。**不挂目标窗口的线程。**
   - **返回值是复核结果**（`0x180046dc6`–`0x180046e17`）：`IsWindow(hwnd)` 假 → `dl = 0`；属主 pid 不等 → `dl = 0`；`fg2 = GetForegroundWindow()`，为 0 时前台 pid 记 0（`r14d`，自 `0x180046926` 起恒为 0），否则取它的 pid；等于目标 pid → `dl = 1`，否则 `dl = 0`。`0x180046e1b`：`napi_create_boolean(env, dl, &值)` → `0x180046f34` 写返回槽。收尾 `0x180046f4c`–`0x180046f7f` 是栈 cookie 检查与寄存器恢复。
5. **`activateWindow` 校验之后**（§17.8.7 第五部分的 6 条，这次逐条重读并补上每条转移的落点）：`0x180047822` `IsWindow` 假 → `0x180047c68`；`0x18004783b` 属主 pid 不等 → `0x180047c68`；`0x180047854` 句柄为 0 → `0x180047c68`；`0x180047860` `IsWindowVisible` 为假时要求 `IsIconic` 为真，否则 → `0x180047c68`；`0x180047883`–`0x180047893` `& 0x40080 == 0x80` → `0x180047c68`；`0x1800478b9` 第 2 参转宽串失败或长度 0 → `0x180047bb1`；`0x1800478d8` 该 pid 的映像路径（`0x18000cd60`）为空 → `0x180047b7d`；`0x180047905` `lstrcmpiW` 不为 0 → `0x180047b7d`。四个出口（`0x180047b49`、`0x180047bb1`、`0x180047b7d`、`0x180047c68`）都是 `xor edx, edx` → `call [0x1800c4990]`，即 `false`。**完整性门禁**（`0x180047913`–`0x180047943`）与 `activateApplication` 的三条逐条同形（`cmp byte ptr [0x1800c6073], al` → `je 0x180047b49`；`call 0x1800049b0` → `je 0x180047b49`；`cmp [rsp+0x30], eax` → `ja 0x180047b49`）。**激活**（`0x180047949`–`0x1800479e1`）：最小化则 `ShowWindow(hwnd, 9)`；`rsi = GetForegroundWindow()`，已是 `hwnd` → `0x1800479fb`；否则 `SetForegroundWindow(hwnd)`，再看一次 `GetForegroundWindow() == hwnd`，是 → `0x1800479fb`；否则 `rsi` 为 0 → `0x1800479e3`（调一次 `GetCurrentThreadId()`，结果不用）→ `0x1800479e9`；`fgT = GetWindowThreadProcessId(rsi, 0)`、`cur = GetCurrentThreadId()`，`fgT == 0`、`fgT == cur`、`AttachThreadInput(cur, fgT, TRUE)` 失败，三者任一 → `0x1800479e9`；挂上了则 `BringWindowToTop(hwnd)`、`SetForegroundWindow(hwnd)`、`AttachThreadInput(cur, fgT, FALSE)` → `0x1800479fb`。`0x1800479e9`：`BringWindowToTop(hwnd)`、`SetForegroundWindow(hwnd)`。**返回值是轮询出来的**（`0x1800479fb`–`0x180047a42`）：`esi = 0`；每轮 `IsWindow(hwnd)`、属主 pid 相等、`GetForegroundWindow() == hwnd` 都成立 → `0x180047a9a`（`mov dl, 1`，即 `true`）；否则 `Sleep(10)`（IAT 槽 `0x18009f2e0`＝`KERNEL32.dll!Sleep`）、`inc esi`、`cmp esi, 0x32`、`jl 0x180047a00`；50 轮都不过 → `0x180047a44`（`xor edx, edx`，即 `false`）。即最多 50 次检查，每次不过睡 10 ms（最长 500 ms）。

**更正 §17.8.6 第三部分第 5 条**：那里写官方「对每个可见的目标窗口 `SetForegroundWindow`，返回值看最后那个窗口的进程是不是前台」，不对。官方只取枚举结果的第一个窗口，复核不过直接返回 `false`，不试下一个；返回值看的是这同一个窗口（上面第 4 条）。原文不动，以本条为准。

**三、本仓现状（`f07991b2d`）与差异**

| 项 | 官方 | 本仓 |
| --- | --- | --- |
| 完整性门禁（`activateApplication`） | 自身级别没读到、目标级别读不到、目标级别高于自身，三条都拒绝 | `g_self_integrity_queried && TargetExceedsSelfIntegrity(pid)`：自身级别没读到时放行；目标级别读不到时 `TargetExceedsSelfIntegrity` 返回假，也放行。方向相反 |
| 完整性门禁（`activateWindow`） | 有 | 没有 |
| 前台快路径 | 前台窗口属于目标 pid、可见、不是纯工具窗 → 直接 `true` | 没有，总是枚举并激活 |
| 枚举的过滤 | 句柄非 0、可见、不是纯工具窗、属主 pid 相等（`pid != 0` 时） | `ActivateApplication` 用的是 `EnumTopWindows(false)`（`surface_menu_win.cc`）：可见；排除**所有**带 `WS_EX_TOOLWINDOW` 的窗口（不看 `APPWINDOW`）；另外排除 `WS_EX_LAYERED && !WS_EX_APPWINDOW`（官方没有）；不按 pid 过滤，对每个窗口取标题与矩形；调用方再取第一个 pid 相等的。W11 已对齐官方 `0x18000c5e0` 的 `EnumVisibleAppWindows(DWORD)`（`ax_win_state.cc`，判据与顺序相同）另有 5 处调用方，`ActivateApplication` 没有用它 |
| 第一个窗口的复核 | 复核不过 → `false` | 没有 |
| 激活 | 最小化则还原 → `SetForegroundWindow` → 前台 pid 已是目标则不再动 → 否则挂**调用前前台窗口的线程**（非 0、非自己、挂上才）`BringWindowToTop`＋`SetForegroundWindow` 后解挂；挂不上或没有前台窗口就只 `BringWindowToTop`＋`SetForegroundWindow` | 最小化则还原 → 无条件挂**当前前台窗口的线程**与**目标窗口的线程** → `BringWindowToTop`＋`SetForegroundWindow` → 解挂 |
| 返回值（`activateApplication`） | 复核：窗口还在、属主是目标、前台窗口的 pid 是目标 | 恒 `true` |
| `activateWindow` 的窗口检查 | `IsWindow` → 属主 pid → 句柄非 0 → 可见或最小化 → 不是纯工具窗 → 第 2 参非空 → 映像路径非空 → `lstrcmpiW` | `WindowMatchesTarget`（`ax_win_state.cc`）：`IsWindow` → 属主 pid → 第 2 参非空 → 映像路径。没有「可见或最小化」「不是纯工具窗」两条；「第 2 参为空」的检查在 windowId 校验之后（官方在 pid 校验之后、windowId 之前，`0x1800477a1`；谓词等价） |
| `activateWindow` 的激活与返回值 | 已在前台则不动；否则 `SetForegroundWindow` → 再看 → 挂调用前前台窗口的线程 → 轮询 50 次、每次不过 `Sleep(10)` | 无条件挂两个线程、`BringWindowToTop`＋`SetForegroundWindow`；只看一次 `GetForegroundWindow() == hwnd` |

`TargetExceedsSelfIntegrity` 另有 4 处调用方（`ax_win_module.cc`、`ax_win_uia.cc` 两处、`screen_capture_win.cc`），各有自己的官方读数，不在本块里动。

**四、改什么**

1. `surface_menu_win.cc` `EnumTopWindows`：删掉（唯一调用方是 `ActivateApplication`，全包 grep），`ax_win_shared.h` 的声明一并删。`ActivateApplication` 改用 W11 已有的 `EnumVisibleAppWindows(pid)`——它就是官方 `0x18000c5e0` 的对应物，判据与顺序相同（官方是「原始收集＋循环过滤」两层，本仓在 `EnumWindows` 回调里一次过滤；结构不同、行为相同，本块不动它）。
2. `ax_win_state.cc`／`ax_win_shared.h`：新增 `HasAppWindowExStyle(HWND)`（`GetWindowLongW(hwnd, GWL_EXSTYLE)` 套上已有的 `IsAppWindowExStyle`——官方在三处内联的同一个样式判据，掩码只在一处定义）与 `PassesIntegrityGate(DWORD pid)`（官方的三条拒绝）；删掉 `WindowMatchesTarget`（唯一调用方 `ActivateWindow` 改成内联，官方就是内联的）。
3. `app_launch_win.cc` `ActivateApplication`：参数校验不变；之后 门禁 → 前台快路径 → `EnumTopWindows(pid)` → 第一个窗口复核 → 官方顺序的激活 → 复核结果作返回值。
4. `app_launch_win.cc` `ActivateWindow`：参数校验里把「第 2 参为空 → `false`」挪到 pid 校验之后、windowId 校验之前（官方 `0x1800477a1`）；窗口检查照官方顺序内联；加完整性门禁；激活与轮询照官方。
5. 用例：新增 `test/s2i-activate-algorithm.node-test.mjs`；改 `s2g-param-limits.node-test.mjs` 的 `S2g-3`、`S2g-4`、`S2g-5`；改 `s2b-native-imports.node-test.mjs` 的 `S2b-8` 期望表（`ax_win_state.cc:WindowMatchesTarget` 换成 `app_launch_win.cc:ActivateWindow`，仍是 11 处）。
6. 不改 JS：Helper 里 5 处调用点（`windowsInputDispatch.ts`、`nativeAxSource.ts`、`electronInputHandlers.ts` 两处、`native/win.ts`）都按布尔返回值使用，语义不变。

**五、怎么验（计划；结果另记，没跑的照实写没跑）**

- 源码口径用例读入时归一行尾。新用例与改过的用例都要「修复前红」：拿 `f07991b2d` 的源码跑应当红，工作区与工作区的 CRLF 副本应当绿。
- 变异检查：对第四部分的每一条都做变异（门禁方向与三条各自、快路径的有无与三个条件、只取第一个、复核项、挂谁、返回值、`activateWindow` 的两条新检查与空串位置、轮询次数与睡眠），每个变异至少被一条用例拦下，未变异的对照通过。
- `.cc` 改动推送前在 Windows 虚拟机里现编两架构（批次 `s2a-d9`），0 警告 0 错误，PE 门禁三轨全过，对官方的导入差集为空。
- 虚拟机交互会话对照（探针 v3）：官方、`s2a-d8`（本块之前）、`s2a-d9`（本块之后），x64 与 arm64 两腿。靶窗除 cmd 起的 `charmap.exe` 外，另起几个各自独立进程的 WinForms 窗口当靶（纯工具窗、带 `TOOLWINDOW` 与 `APPWINDOW` 的窗、半透明窗、`WS_EX_NOACTIVATE` 窗、同一进程的两个普通窗、可隐藏的普通窗），每个样例先用这些窗口摆好前置状态、读一次前台与各靶窗状态，再调用，再读一次。预期：
  1. 靶窗在前台：三件都 `true`（官方走快路径）。
  2. 靶窗可见但不在前台：官方与 `d9` `true` 且靶窗被置前；`d8` `true`。
  3. 靶窗最小化：三件都 `true`，靶窗被还原并置前。
  4. 只有纯工具窗的进程：官方 `false`、前台不变；`d8` 也 `false`（它的枚举排除所有带 `TOOLWINDOW` 的窗口——**`d8` 的值是推断，跑了照记**）。
  5. 只有「`TOOLWINDOW`｜`APPWINDOW`」窗口的进程、只有半透明普通窗（`WS_EX_LAYERED`、无 `APPWINDOW`）的进程：官方 `true` 且窗口被置前；`d8` `false`（被它的枚举排除）。
  6. 同一进程两个普通窗、另一个进程在前台：激活后前台应是 Z 序靠上的那个；用 `SetWindowPos(HWND_TOP, SWP_NOACTIVATE)` 把 Z 序倒过来再测一次，前台应跟着换。
  7. 只有 `WS_EX_NOACTIVATE` 窗口的进程：官方的返回值取决于 Windows 是否允许这种窗口成为前台（不是读反汇编能定的）；读数只要求 `d9` 与官方逐例相同，并记下耗时。`d8` 恒 `true`。
  8. `activateWindow` 对可见的纯工具窗：官方 `false`、前台不变；`d8` 会去激活，预期 `true` 且该窗被置前（**`d8` 的值是推断**）。
  9. `activateWindow` 对不可见也不最小化的窗口：官方 `false`、前台不变；`d8` 试激活后读一次。
  10. `activateWindow` 的门禁需要更高完整性级别的靶窗：交互腿按 Limited 起，提权靶窗要么不做（照实写没跑），要么只在虚拟机里用最高权限的临时任务起靶窗（不弹 UAC）；远程机器上不做。
  - 读数脚本：`d9` 与官方逐例相同（返回值与样例后的前台状态）；`d8` 在指定的样例上不等于官方；样例的前置状态成立；哈希三方一致；私有 TEMP 残留与 cmd 级 `ACTIVATE=` 收进 BAD 判定（第七块复核的第 2 条 minor）；自检覆盖每条判据的反向变异。
- Helper 包完整的 `test` 脚本（日志头写 TREEISH）、`pnpm typecheck`、`pnpm lint`、`pnpm verify:pre-push`。
- 独立复核要求对着二进制核第二部分的每一条地址；通过才推送；CI 的 5 个 CUA 作业全绿。

**六、折记**

- **第七块返修的推送与 CI**：`4f177638c`→`dbc392602`→`f07991b2d` 于 2026-12-15 09:15 推送，`origin/main`＝主检出＝集成工作区＝`f07991b2d`。CI 运行 `49436624912`（01:15:39Z–01:29:24Z）**9／9 全绿，5 个 CUA 作业都 success**：x64 现编 0 警告 0 错误（MSVC 14.44.35207、SDK 10.0.26100.0、`NAPI_VERSION=7`），PE 门禁 35／35 与 21／21，门禁自检 20／20 与 17／17，接口门禁 97 项，`node --test` **357／348／0／9**（比上一版恰好多 `S2g-5` 一条）＋37／37，能力对齐 52 MATCH／0 DIFF／0 SKIP，矩阵 123 格，fork E2E 双过，退出矩阵通过；arm64 0 警告 0 错误、PE 门禁 35／35 与 21／21。留档 `out/cua-repin-420/plugins-420/unify/ci-runs-f07991b2d/`（读数 `ci-facts.txt`）。
- **独立复核（第七块返修，`out/cua-native-alignment/s2a-prep/s2g/review-3.json`，0 blocking／5 minor）的 5 条 minor 的处置**：
  1. §17.8.7 第三部分写「预期表的官方列是我自己读官方 x64 反汇编定的」：其中 `int32max1`、`sys4`、`pid_wrong` 三行过了参数校验，结果取决于当时没读的 `0x180046a5a`–`0x180046e1b`，当时的预期是推断加运行时佐证。现在第二部分第 4 条已逐条读过：`int32max1` 是不存在的 pid，在门禁第二条（`OpenProcess` 失败）就返回 `false`，走不到枚举；`sys4` 是 System 进程（pid 4），要么令牌读不到走第二条、要么读到的级别高于自身走第三条，两条路都是 `false`（pid 4 的令牌能不能读，我没有运行时证据）；`pid_wrong` 在参数阶段就返回 `false`（§17.8.6 第二部分），与选窗无关。原文不动。
  2. 读数脚本 `s2h-read.py` 对私有 TEMP 残留与 cmd 级 `ACTIVATE=` 只记录不判：本块的读数脚本收进 BAD 判定（第五部分）。
  3. §17.8.6 第二部分表格把 `0x1800c4a98` 叫「IAT 槽」不对：它不在导入地址表里，是 `.data` 里的 napi 函数指针槽。原文不动，以本条为准。
  4. 门禁与测试日志头要写 treeish：本块起照做。
  5. 官方 `activateWindow` 的空 bundle 检查在 pid 检查之后、windowId 之前（`0x1800477a1`），本仓在 `WindowMatchesTarget` 里：本块把参数阶段的检查挪到官方位置（第四部分第 4 条）。

**七、不在本块里的**

- 官方 `0x18000c5e0` 另有 5 个调用点（`0x18000cc28`、`0x18000d384`、`0x18001df4b`、`0x18002267d`、`0x1800446e1`），`0x18000c500` 另有 2 个（`0x180022a17`、`0x1800242e0`）；本仓 `EnumVisibleAppWindows` 的 5 处调用方是 W11 对过去的，本块没有重读。
- `TargetExceedsSelfIntegrity` 的另外 4 处调用方；它们各自的「读不到时放行还是拒绝」没有在本块里重读。
- arm64 官方件没有静态反汇编（照旧），arm64 这一列只有运行时证据。

#### 17.9.2 第八块的验收结果（2026-12-15；代码提交 `a5776035a`，现编批次 `s2a-d9`）

> 本节是 §17.9.1 第五部分（计划）的实况记录，原文保留不动。证据目录 `out/cua-native-alignment/e2e-evidence/cua-repin-420/win11-s2i/`（说明见其中 `README.md`，不入库），门禁日志在 `out/cua-native-alignment/s2a-prep/s2i/`，现编在 `out/cua-native-alignment/e2e-evidence/S2a/`。

**一、提交**

- `bab5bdead` 规格提交（§17.9／§17.9.1 与台账登记，10:30）；`a5776035a` 代码提交（11:19）。`git diff --stat f07991b2d a5776035a`：10 个文件、503 插入／107 删除——`app_launch_win.cc`（改动 134 行）、`ax_win_shared.h`（10）、`ax_win_state.cc`（27）、`surface_menu_win.cc`（49）、`package.json`（2）、`test/s2b-native-imports.node-test.mjs`（6）、`test/s2g-param-limits.node-test.mjs`（20）、新增 `test/s2i-activate-algorithm.node-test.mjs`（257）、台账（14）、本规格（91）。没有改 JS。

**二、源码口径用例（干净树，`TREEISH=a5776035a1e27d75d995c25ca12a6da5934f8082`，`DIRTY=0`）**

- 新增 `S2i-1`…`S2i-5`，改 `S2g-3`／`S2g-4`／`S2g-5`、`S2b-8`。四个用例文件 `node --test`：**37／37，0 失败 0 跳过**（`four-files-clean-1.log`）。
- 修复前对照（`s2i-red-clean-1.txt`，末行 `S2I_RED failures=0`）：拿 `f07991b2d` 的 57 个源文件（git 对象）配当前用例，**37 例里 8 例红**（`S2g-3`、`S2g-4`、`S2b-8`、`S2i-1`…`S2i-5`）；`S2g-5` 照旧是绿的（枚举从来不去取映像路径，这一条锁的是「改完也不多取一次」）。工作区 37／37；把工作区的 13 个源文件与全部用例转成 CRLF 的副本 37／37。
- 变异检查（`s2i-mutation-run-clean-1.log`）：对第四部分每一条做的 **124 个变异全部被拦下（`S2I_MUTATION caught=124 missed=0 broken=0`）**；未变异的对照 0 失败（`s2i-mutation-control-clean-1.console.log`）。

**三、仓库门禁（同一棵干净树；日志头都带 `TREEISH`／`DIRTY`／`DATE`／`NODE=v24.14.0`，时间在代码提交之后）**

`pnpm typecheck` 0；`pnpm lint` 0 错（**693 警告 0 错误**，与第七块的读数相同；三个改动的用例文件在 lint 日志里 0 条诊断）；`pnpm verify:pre-push` 0（`[engineering:affected] 选中 0/183：无选中测试`）。Helper 包完整的 `test` 脚本：**362／362，0 失败 0 跳过，`native-link-integrity: OK`**（比第七块的 357 恰好多 `S2i-1`…`S2i-5` 五条）。日志 `helper-test-clean-1.log`、`typecheck-clean-1.log`、`lint-clean-1.log`、`verify-clean-1.log`，一条链的汇总 `block8-gates-clean-1.console.log`（各步 `RC=0`，`FINAL_DIRTY=0`）。

**四、现编批次 `s2a-d9`（`a5776035a`）与二进制门禁**

- 暂存自 `a5776035a`（`stage-d9.log`：`TREEISH=a5776035a`，`packages/zcode-cua-helper` 964 个＋`packages/zcode-cua` 191 个＝1155 个受跟踪文件对树逐字节相同，`bad=0`；对 `stage-d8` 是 added=1 changed=7）。
- x64 `fe34ae04d6f99f3e28e6a0a42c8c5c9db6c18c94747dcd41b74155095d54ee64`（771,072 B）、arm64 `4d2fd2dd586a34e3b837f211fbda6d3baea1f03bcfed7cb78a919963c64a5004`（903,168 B），两架构 0 Warning(s) 0 Error(s)。
- PE 门禁（两架构）：`--strict` 23／23、`--stage=align-4.2.0` 37／37、不带官方的 `--strict` 21／21；对官方的导入差集两架构有差的 DLL 都是 0（x64 245 项／12 DLL、arm64 237 项／12 DLL），导出目录一致（2 个导出、N-API 7、136 B）。
- 虚拟机里的现编件（状态脚本的 `Get-FileHash`）、驱动取的哈希、cmd 里的 `certutil -hashfile`、探针行里的 `addonSha256`、宿主侧落盘文件：五处读数相同（读数脚本逐腿核对后四处；状态日志的 `FILE d9-*` 行与现编记录相同）。

**五、虚拟机交互会话对照（`win11-s2i`，探针 v3）**

做法：Parallels「Windows 11」的交互会话（drora、Interactive、Limited，Medium 完整性）里，七个各自独立进程的 WinForms 靶窗（`anchor`、`norm`：普通窗；`tool`：纯工具窗；`to`：带 `TOOLWINDOW` 与 `APPWINDOW` 的窗；`lay`：`WS_EX_LAYERED`、无 `APPWINDOW` 的半透明窗；`noact`：`WS_EX_NOACTIVATE` 窗；`two`：同一进程的两个普通窗），各自在自己的 UI 线程上服务一个文件邮箱（显示、隐藏、最小化、置顶、置前、退出，应答里带自己的窗口状态）。驱动 `s2i-drive.ps1` 对每个样例×每件：复位 → 按样例摆前置状态 → 把指定的窗强制到前台（挂到前台线程的输入上再置前，读回核对）→ 读一次状态 → 起一个**新的** Electron-as-node 进程加载一件、调一个导出一次（`s2i-activate.mjs`）→ 读状态 → 400 ms 后再读前台。每格是一个新的进程，三件（官方 4.2.0、`s2a-d8`＝`f07991b2d`、`s2a-d9`＝`a5776035a`）互不相干。x64 腿是 Prism 下的 x64 宿主（node 24.21.0／electron 44.7.0），arm64 腿是原生宿主。读数 `s2i-read.py` 只看落盘的宿主日志。

**运行 r2（不带提权靶窗；18 样例 × 3 件 × 2 腿＝108 格）：`PASS_COVERED`，108／108 格前置状态成立并调用成功，0 条 BAD。**

被测件哈希：官方 4.2.0 x64 `e29b9901f2a3e7b6de6a793b45dc9614f64eee3100878d82aff8fc1ae90c346c`、arm64 `8c082a5b531cb49613fbcdf47892d06e8f2bf2e7edaaa7346140723c8a9b02eb`；`s2a-d8` x64 `0d991814c20dcf699f41b880c884942fc3630de9a426d305e9190613dc560eb2`、arm64 `3f8b485baed551117ffea4454d1527f95f33ab9066333b42d59d6cb657696c1a`；`s2a-d9` 见第四部分。

两腿逐格相同（下面是合并两腿的表；耗时写 x64／arm64）：

| 样例 | 调用前 | 官方：值，调用后的前台与靶窗状态（耗时 ms） | `s2a-d9` | `s2a-d8` |
| --- | --- | --- | --- | --- |
| `fg_norm_app` | `norm.w0` 在前台 | true，不变（0.3／0.1）——快路径，不枚举不激活 | 相同（0.8／0.2） | true |
| `fg_norm_win` | `norm.w0` 在前台 | true，不变（2.3／0.2） | 相同 | true |
| `bg_norm_app` | `anchor.w0` 在前台 | true，`norm.w0` 到前台（7.2／6.7） | 相同（6.5／5.5） | true，同 |
| `min_norm_app` | `norm.w0` 最小化 | true，还原并到前台（13.4／8.8） | 相同（11／9.4） | true，同 |
| `hidden_norm_app` | `norm.w0` 隐藏 | **false**，前台不变、窗仍隐藏（0.6／0.4） | 相同 | false，同 |
| `only_tool_app` | 目标进程只有纯工具窗 | **false**，不变（0.6／0.3） | 相同 | false，同 |
| `fg_tool_app` | 纯工具窗在前台 | **false**，不变（0.7／0.4）——快路径的第三条不成立，枚举为空 | 相同 | false，同 |
| `to_app` | `anchor.w0` 在前台 | true，`to.w0` 到前台（12.2／8.1） | 相同（9.2／8.2） | **false**，不变 |
| `lay_app` | `anchor.w0` 在前台 | true，`lay.w0` 到前台（9.1／14.6） | 相同（6.2／7.7） | **false**，不变 |
| `two_b_app` | `two.w1` 在 Z 序上面 | true，`two.w1` 到前台（4.4／9.1） | 相同 | true，同 |
| `two_a_app` | `two.w0` 在 Z 序上面 | true，`two.w0` 到前台（9.5／9.8） | 相同 | true，同 |
| `noact_app` | `anchor.w0` 在前台 | true，`noact.w0` 到前台（23.1／15.1）——观察项 | 相同（10.9／9.4） | true，同 |
| `aw_tool` | 可见的纯工具窗 | **false**，不变（0.3／0.1） | 相同（0.3／0.1） | **true，`tool.w0` 被置前** |
| `aw_hidden` | 隐藏且未最小化的窗 | **false**，不变（0.3／0.1） | 相同（0.4／0.1） | **true**，前台变成这个仍不可见的窗（5／6.3）——观察项 |
| `aw_min` | `norm.w0` 最小化 | true，还原并到前台（11.9／13.2） | 相同（10／11.8） | true，同 |
| `aw_to` | `anchor.w0` 在前台 | true，`to.w0` 到前台（3.3／3.1） | 相同（10.4／7.2） | true，同 |
| `aw_lay` | `anchor.w0` 在前台 | true，`lay.w0` 到前台（7.7／8） | 相同（5.3／6.7） | true，同 |
| `aw_noact` | `anchor.w0` 在前台 | true，`noact.w0` 到前台（4.1／8.9）——观察项 | 相同（10／9.4） | true，同 |

- **官方的值与第二部分的读数 16／16 相同**（两腿都是）；两个 `NOACTIVATE` 样例是观察项（返回值取决于 Windows，读反汇编定不了），实测是 true 且该窗被置前。
- **`s2a-d9` 与官方 108／108 格逐格相同**（返回值、调用后的前台窗口、靶窗状态）。
- **`s2a-d8` 与官方不同、这次改动要显示的**：`to_app`、`lay_app`（`d8` 的枚举把「带 `TOOLWINDOW` 又带 `APPWINDOW`」的窗与半透明普通窗都排除了，返回 false）、`aw_tool`（`d8` 的 `activateWindow` 没有「不是纯工具窗」这一条，把纯工具窗置前并返回 true）。`aw_hidden` 上 `d8` 是 true（观察项）。其余 14 例 `d8` 与官方相同。
- 每个 addon 的 `isTrusted` 为 `true`、`isInteractiveSession` 为 `true`、无启动错误、导出 97 项；cmd 跑在会话 1、Medium；探针的退出码都是 0；每次强制前台都是第一次就成；靶窗全部自己退出、邮箱空、私有 TEMP 空、清理兜底 `found=0`。每腿约 80 秒。
- 跑前跑后的状态检查都是 `S2I_STATE OK`（八件二进制与两个宿主哈希不变、无残留进程、本块的临时计划任务已注销）；r7 的前后（状态 10、11）也是。

**完整性门禁的样例（提权靶窗；规格第五部分第 10 条）**

做法：drora 在本机 Administrators 组（拆分令牌）。Session 0 的 SYSTEM 用 `prlctl exec` 注册 Interactive 登录、RunLevel Highest 的临时任务（不弹 UAC）起两个 High 完整性令牌（`il=12288`）的靶窗进程：`high`（普通窗）与 `highmin`（一出现就最小化的普通窗）。任务动作是 `conhost.exe --headless cmd.exe /c …`，没有控制台窗。两个进程在普通 18 组之前就启动，等驱动写 `go` 文件（放在 18 组之后）才显示窗口；显示出来也不会得到前台（进程已不是新进程），所以每格之前把 `anchor.w0` 强制到前台并读回核对，提权窗留在后面（`highmin` 的每格之前再发一次「最小化」并等应答）。收尾：驱动经邮箱发带序号的 `quit`，两个进程都自己退出，任务注销（两腿都是 `found=0 stopped=0 left=0 task_left=0`）。

**运行 r7（18＋4 样例 × 3 件 × 2 腿＝132 格）：`PASS_COVERED`，132／132 格前置状态成立并调用成功，0 条 BAD；普通 18 组的读数与 r2 相同。**

| 样例 | 调用前 | 官方：值，调用后（x64／arm64，耗时 ms） | `s2a-d9` | `s2a-d8` |
| --- | --- | --- | --- | --- |
| `high_app` | `high.w0` 可见、不在前台；`anchor.w0` 在前台 | false，前台不变、靶窗不动（0.3／0.1） | 相同（0.5／0.2） | false（0.3／0.1） |
| `high_win` | 同上 | false，不变（0.7／0.2） | 相同（0.5／0.2） | false（1.9／1）——观察项 |
| `highmin_app` | `highmin.w0` 最小化；`anchor.w0` 在前台 | false，前台不变、**没有还原**（0.4／0.1） | 相同（0.5／0.1） | false（0.3／0.1） |
| `highmin_win` | 同上 | false，不变、没有还原（0.5／0.3）——门禁在「最小化则还原」之前 | 相同（0.5／0.3） | false（4.3／1），也没有还原——观察项 |

- 官方的值与第二部分的读数 4／4 相同（两腿）；**`s2a-d9` 与官方 24／24 格逐格相同**。
- **这组样例在运行时分不出「有没有门禁」**：`d8` 的 `activateWindow` 没有门禁、会先试还原再激活，但 Medium 进程还原不了也激活不了更高级别的窗口（UIPI），所以也是 false、靶窗没动（`highmin_win` 上多花的那 1–4 ms 就是它试过的痕迹）。`d8` 在两个 `win` 样例上是观察项。结论只有一条：官方与 `s2a-d9` 对更高级别的靶窗都返回 false 且不动它，与读数一致。
- r6（判据改之前的那一轮）在同样四个样例上读到的值与此相同（当时前台是上一个样例留下的 `noact.w0`）：按原判据 `PASS_WITH_GAPS`、按现在的判据 FAIL（没有强制前台），不作证据。

**六、读数脚本与自检**

`s2i-read.py` 从落盘的宿主日志重新解析并判定，任何一项不过就是 `FAIL`：哈希（探针在虚拟机里取的、驱动取的、`certutil` 取的、宿主侧文件）、暂存配置与四个脚本的哈希、会话与完整性、每个 addon 的事实（`isTrusted`／`isInteractiveSession`／启动错误／导出 97）、每格的前置状态（前台窗口、八个窗的状态与扩展样式、目标 pid 可见的非纯工具顶层窗口恰是预期的那几个且 Z 序预期）、调用参数、退出码、布尔值、400 ms 内前台没再变；没摆成前置状态的格子算 NOT COVERED，绝不算通过；官方的值等于读数、`d9` 等于官方、`d8` 等于源码推断并在指定样例上不等于官方；靶窗自己退出、邮箱空、私有 TEMP 空、清理 `found=0 stopped=0 left=0`。结论三种：`PASS_COVERED`／`PASS_WITH_GAPS`／`FAIL`。自检 `s2i-selftest.py` 合成两腿的日志建「干净世界」，对每条判据做反向变异：**119／119**（`run/selftest-17`）——干净世界（普通模式与提权模式）与三条「必须接受」的观察项读成 `PASS_COVERED`，其余 111 条都读成预期的结论并印出预期的文字。

**看过数据之后改过的判据（照记，共四次）**

1. r2 之后：读数脚本里对 `d8` 在两个 `NOACTIVATE` 样例上的推断错了（我原以为 `WS_EX_NOACTIVATE` 的窗不能被 `SetForegroundWindow` 置前，`d8` 会返回 true 而不置前）。实测这种窗能被置前，官方与 `d8` 都是 true 且置前，按实测改了 `d8` 的推断表（`run/selftest-7.ok-before-noact-correction` 是改之前的自检）。官方那两行是观察项，没有改过。
2. r4 之后：`d8` 的 `activateWindow` 对提权窗的推断错了（我原以为它会返回 true）。实测 false，改成观察项。
3. r6 之后：提权样例的前置状态改了（下面第七部分第 5 条）。r6 按原判据的读数留着（`run/read-r6-high-criterion-1.txt`，`PASS_WITH_GAPS`，24 格 NOT COVERED）。
4. r5 之后：读数脚本新增「暂存配置里的路径必须是绝对路径、不许带未展开的 cmd 变量、提权靶窗恰是两个」的判定（起因见第七部分第 4 条）。这条只加严。

**七、探针自己出过的问题与弯路（照实记）**

1. r1（x64 首跑）中断在第二个样例读应答文件时的共享冲突上。暴露并修掉四处：`ShowInTaskbar=false` 不加 `WS_EX_TOOLWINDOW`（实测 `0x00010100`，官方判据不算纯工具窗）→ 在 `CreateParams` 里显式置位；应答文件要共享读加重试；清理脚本没被 cmd 拷进本地任务目录；`.ready` 留在邮箱里。状态脚本还把常驻任务 `cua-s2a-install` 数进了本批任务。
2. r3（提权样例第一版）：宿主侧并发的第二个 `prlctl exec` 被堵约 100 秒，最高权限任务启动时驱动已经等满退出。改成先起最高权限任务再起 Limited 任务。
3. r4：提权靶窗在进程启动后 2 秒内显示，一出现就占了前台，Medium 的驱动抢不回来，18 组普通样例全部 PREFAILED（读数 FAIL）。两个提权样例（`high_app`、`high_win`）两腿都有读数：官方／`d8`／`d9` 都是 false、前台不变。
4. r5：我把提权靶窗邮箱写成了 cmd 变量的形式（`%L%\run-r5-x64\highmb`）留在 JSON 配置里，驱动建不了邮箱，普通 18 组跑完后在提权段抛错退出（两条腿的驱动退出码都是 1，读数 FAIL）。提权进程一直在等 `go` 文件，由收尾步骤停掉（`stopped=1 left=0 task_left=0`）。之后生成器拒绝带 `%` 的配置，读数脚本加了同一条判定（自检里有反向变异）；普通 18 组的 108 格在这一轮里都是成立的。
5. r6：提权样例的前置状态是我按 r4 的现象设计的——「提权窗出现后占着前台」。实测不是：进程早就启动（不是新进程）时，`go` 之后显示的窗**不会**得到前台，前台仍是上一个样例留下的 `noact.w0`（Medium）。这个前置状态本来也不是这组样例需要的（需要的是：靶窗属于更高级别的进程、处于指定状态、调用方是 Medium、调用前的前台是确定的）。按原判据 r6 是 `PASS_WITH_GAPS`（24 格 NOT_COVERED）。改成与普通样例同样的做法——每格之前把 `anchor.w0` 强制到前台并读回核对——之后用 r7 重跑，不拿 r6 的数据充数。
6. 设计 B 头两处漏洞是在动真格之前查出来的：(a) 最高权限任务的 cmd 与 PowerShell 带一个 High 完整性的控制台窗，等 `go` 期间就 visible 且会占前台——改成任务动作用 `conhost.exe --headless`，先在交互会话里用同样的动作起了一个 Limited 任务实测（20 秒内没有新的可见窗口、前台没动、里面的 cmd 确实执行了；`run/host-conhost-test-1.log`）；(b) 高权限 cmd 原先等「脚本出现在本地目录」，而上一轮的旧脚本还在那里——改成等本轮标签的配置文件（Limited 的 cmd 最后才拷它）。
7. 收尾脚本 `s2i-run-high.ps1` 在「恰找到一个残留进程」时把 `found=` 打成空（函数返回的单元素数组被展开，PS 5.1 下 CIM 对象没有 `.Count`），r5 里暴露，已改成强制数组。
8. C# 的编译彩排（Session 0，只编译）抓到过四处编译错：缺 `using`、`S2I.Native` 跨程序集不可见（PS 5.1 带 `-ReferencedAssemblies` 的 `Add-Type` 看不到前一次编译出的程序集）→ 合并成一次编译；两段拼接时 `using` 落在 `namespace` 之后；重复的 `using`。`conhost` 实测脚本里的类型名笔误是进虚拟机前的语法检查抓到的。
9. 读数脚本与自检自己的错：`label` 被包成 `Path`、`activateWindow` 样例误用了枚举顺序前置条件、前台没变时没记下是哪个窗、非布尔返回值让读数崩溃、缺腿时没打印原因、门禁记录打印错位；自检的 `mkdir` 两次、`.upper()` 用在 dict 上、变异没进日志、一条无效变异（x64 腿上设 x64）、`TABLE_HIGH` 定义在 `TOP_B` 之前、`find` 找到的是第一个 READY；本段又改出两处——提权样例的备注让「已覆盖格数」数错（自检的干净世界没读成 `PASS_COVERED` 才发现），合成世界里暂存配置没带提权靶窗。作废的自检目录都带说明留在 `run/` 下。

**八、与计划的差异、没跑的和覆盖缺口（照实记）**

- 计划里写「靶窗除 cmd 起的 `charmap.exe` 外」：实际没有用 `charmap.exe`，全是 WinForms 窗。
- 「同一进程两个普通窗」的样例不是 `d8` 的区分样例（读 `f07991b2d` 的源码：`d8` 也只取第一个）。
- **完整性门禁在运行时分不出有无**：`d8` 的 `activateWindow` 没有门禁，但 Medium 进程本来就激活不了更高级别的窗口、也还原不了它（r4 的两个、r6 与 r7 的四个提权样例上 `d8` 也是 false、靶窗没动）。这组样例证明的是「官方与 `d9` 都返回 false、靶窗与前台都不动」，门禁本身只有源码口径（`S2i-*`）与静态读数。门禁的另外两条（自身级别没读到、目标级别读不到）在运行时触发不了。
- `activateWindow` 轮询等满 50 次（约 500 ms 后返回 false）的路径运行时触发不了：没有一个「调完之后 500 ms 内始终不是前台、且窗口检查与门禁都通过」的靶窗状态。运行时里官方走不到轮询（每次都是第一轮就成立或在检查处就返回）。
- 「挂调用前前台窗口的线程」与 `d8`「挂两个线程」的差别、第一个窗口复核不过即 false、前台快路径不枚举，这三条在返回值上与 `d8` 分不出来（只有源码口径与耗时：`fg_norm_app` 官方 0.3／0.1 ms，`d8` 2.3／1.0 ms）。
- arm64 官方件：只有运行时对照，没有静态反汇编。
- 远程原生 x64 机器上没有跑过第八块的原生现编与交互对照（第七块 `f07991b2d` 的那一批见第九部分；第八块的同批已派子代理在跑，结果另记）。
- 虚拟机里留着 High 完整性进程写的文件，Medium 删不掉：`C:\Users\drora\cua-r420\tasks\s2i\run-r5-*`、`run-r6-*`、`run-r7-*` 下的 `high-*.{start.log,stdout.log,stderr.log,rc}`、`highmb\`、`highminmb\`（加上之前 `tasks\s2h` 121 项、`tasks\n3reh` 7 项）。要不要清，待用户裁定。

**九、折记：第七块 `f07991b2d` 在远程原生 x64 机器上的那一批（`x86-native/n3`，2026-12-15；不入库）**

机器是用户正在用的真实桌面（Ryzen 5 7600X、Windows 11 26300）。子代理按 n1／n2 的做法把暂存树升到 `f07991b2d`（两个包 1154 个受跟踪文件逐 sha256 对上本机清单），在这台机器上第一次原生现编 x64 件 **`s2a-n3`**（771,072 B，sha256 `ad358c47e9d10760828a363db691f1c5e5ff7d6e8d6dead79d27d86636b74f04`；MSVC 14.44.35207、SDK 10.0.26100.0，与 CI 同版本；`0 个警告`／`0 个错误`），带回本机做静态门禁：PE `--stage=align-4.2.0 --official` 37／37、`--strict --official` 23／23，导入差集对官方 IDENTICAL（`a4/gate-*.txt`、`a4/import-diff.txt`）。Session 0 的不占桌面腿（`a3/read-3.txt`＝`N3_READ failures=0`）：门禁结果行与 CI 运行 `49436624912` 的 x64 作业日志逐字相同，包内 `test` 脚本 357／348／0／9＝CI，fork 链 E2E 四次全过。交互会话腿（会话 1）：CI 第 17、18、21 步的等价物与 CI 逐字一致（`b1/read-b1.txt`、`b1b/read-b1b.txt` 都是 `failures=0`；第 17、18 步要在会话是活动的 console 会话时才成立，断开的 RDP 会话上读不到光标，`b1` 里那一次按环境受阻记录）。**没有得出结论的**：探针 v2 的 39 例（`b2/attempt-2/read-b2.txt` 是 BAD，而且应当 BAD——用户当时在用桌面，靶窗抢不到前台）与 r126 的 220 例（没跑；它要注入鼠标键盘并改剪贴板）。这两项要等「会话 1 登录、用户几分钟不碰鼠标键盘」的时间窗（各约 4 分钟与 8–12 分钟）。子代理自己的错与作业表见该目录的 `README.md`。以上数字是我从它的落盘文件重新读的，机器上的事我没有亲眼看。

**十、留给用户裁定的**

- 无新增。上一批留着的照旧：`tasks\s2h`、`tasks\n3reh` 与本块 High 完整性进程写的残留文件要不要清。

**十一、独立复核（`out/cua-native-alignment/s2a-prep/s2i/review-1.json`，对 `f07991b2d..554bffcf4`：通过，0 blocking／3 minor／23 verified／0 unverified）三条 minor 的处置**

1. 第五部分里官方 x64 件的 sha256 抄错了一个字节（写成 `…f64eee3108878d82…`）：已就地改成文件实算的值 `…f64eee3100878d82…`。全仓只有这一处写错；旧章节与台账里的同一串都是对的（复核员说旧章节也写错，我 grep 核过，不是）。
2. **更正 §17.9.1 第二部分第 4 条「选窗」段的一句**。原文「这一段里唯一的向后转移是 `0x180046e2b` 与 `0x180046e5f` 的 `je 0x180046c6f`，那是 `napi_create_boolean` 失败时的返回路径」不对。重读 `0x180046c00`–`0x180046e90`：跳到 `0x180046c96` 的只有 `0x180046c18` 的 `jne`，这一条不变。`je 0x180046c6f`（`0x180046c2c`、`0x180046e2b`、`0x180046e5f`）是 `napi_create_boolean` **成功**（`test eax, eax` 为 0）后的写回：`0x180046c6f`–`0x180046c84` 把 `[rsp+0x30]` 里的布尔与 `rbx` 两个四字写进返回槽 `[rdi]`。失败是顺落：`0x180046e31`–`0x180046e48`、`0x180046e65`–`0x180046e7c`（另有一处 `0x180046c2e`–`0x180046c44`）先做两次清理调用（`0x180002eb0`、`0x1800034e0`），再 `jmp 0x180046c45`——这就是原文漏掉的两条向后转移（`0x180046e48`、`0x180046e7c`；第三处失败路径顺落进 `0x180046c45`）。`0x180046c45`–`0x180046c6a` 是收尾（一次调用 `0x1800513b0`、一次条件调用 `[0x1800c49c0]`），`0x180046c6a` `xorps xmm0, xmm0` 后把两个零字写进返回槽，再析构枚举结果（`0x180046c87` → `0x18004d660`）去 `0x180046f4c`。这些向后转移都不回到 `0x180046c96`，「只取第一个、复核不过不试下一个」的结论不变。原文不动，以本条为准。这句当时是我凭记忆写的，没有照着指令清单写——照记。
3. 第二部分与台账里「8 例红」的列举只列了 7 条，漏了 `S2i-5`：已就地补上（两处都在未推送的提交里）。`s2i-red.py` 的期望清单本来就钉了 8 条（含 `S2i-5`；`s2i-red-clean-1.txt` 里有「before block 8 (f07991b2d): S2i-5 is red」），复核员说脚本没钉，与文件不符。

### 17.9.3 第八块的推送、CI 与原生 x64 机器上的现编（2026-12-15；折记 n3、n4）

- **推送**：验收记录由 `554bffcf4` 按独立复核的三条 minor amend 成 `8a870c06b`，同一复核员确认了增量并把结论文件更新到新提交号（`out/cua-native-alignment/s2a-prep/s2i/review-1.json`，不入库）之后才推送。现在 `origin/main`＝主检出＝`8a870c06b`（规格 `bab5bdead` → 代码 `a5776035a` → 验收记录 `8a870c06b`）。
- **CI（运行 `49494955066`，08:11:40Z–08:30:46Z）**：9 个作业都是 success，5 个 CUA 作业都是 success。留档 `out/cua-repin-420/plugins-420/unify/ci-runs-8a870c06b/`（作业清单、5 个 CUA 作业的完整日志、`s2a-ci-facts.py` 的读数 `ci-facts.txt`）。x64 现编：MSVC 14.44.35207、Windows SDK 10.0.26100.0、`NAPI_VERSION=7`，`0 Warning(s)`／`0 Error(s)`；PE 门禁现编轨 35／35、入库轨 21／21；PE 门禁自检 20／20、Mach-O 门禁自检 17／17；接口门禁 97 项、源码 `native.*` 调用点 128 个名字全部可解析；真实目录 97 个导出、531 条用例自检通过；能力对齐 52 MATCH／0 DIFF／0 SKIP；输入×输出矩阵 123 格、结构差异 0；包内 `node --test` 362 条（353 过、0 败、9 跳）另加 37 条全过。arm64 作业：`0 Warning(s)`／`0 Error(s)`、35／35、21／21、两项门禁自检 20／20 与 17／17（接口门禁、目录自检、能力对齐、矩阵与包内测试只在 x64 作业里跑，arm64 日志里没有这些行）。
- **n3（远程原生 x64 机器，第七块的已推送提交 `f07991b2d`；`e2e-evidence/x86-native/n3/`，不入库）**：源码升级后两个包 1154 个受跟踪文件逐 sha256 等于本机从 git 对象生成的清单；第一次原生现编 **`s2a-n3` x64：771,072 字节，sha256 `ad358c47…`**，MSVC 14.44.35207、Windows SDK 10.0.26100.0（与 CI 相同），`0 个警告`／`0 个错误`；不占桌面的一腿（CI 第 8、10–15、19、20 步的等价物）与 CI 运行 `49436624912` 的 x64 作业日志逐项相同（包内 `test` 357／348／0／9，通过的 348 条与跳过的 9 条标题逐条相同）；件带回后本机 PE 门禁 `--stage=align-4.2.0 --official` 37／37、`--strict --official` 23／23，对官方的导入差集为空。交互会话的三步只读对照（CI 第 17、18、21 步的等价物）全部与 CI 逐字一致。**没得出结论的**：`win11-s2h` 探针 v2 的 39 例——机制走通，但用户正在用那台机器的桌面、探针抢不到前台，读数不成立；r126 针对性探针的交互腿 220 例没有跑。两者都要用户不在交互的时间窗。
- **n4（同一台机器，第八块的代码 `a5776035a`；`e2e-evidence/x86-native/n4/`，不入库）**：`a5776035a` 当时未推送，用 `git archive` 导出 8 个覆盖文件，机器自己解到暂存树；两个包 1155 个受跟踪文件逐 sha256 等于本机从 `git ls-tree -r a5776035a` 生成的清单。原生现编 **`s2a-n4` x64：771,072 字节，sha256 `a2c550e5…`**，工具集与 SDK 同 n3，`0 个警告`／`0 个错误`；不占桌面的一腿包内 `test` 362／353／0／9（跳过的 9 条是只在 macOS 上跑的用例，与 n3 同机逐条相同），门禁行与 n3 同机逐字相同，fork E2E 4 次全过；件带回后本机 PE 门禁 37／37、23／23，导入差集为空。交互会话里的只读三步（会话 1 在运行；这三步不注入输入）：第 17 步 `parity-native` **首跑 51 MATCH／1 DIFF**——唯一一格是 `elementAtPoint(10,10)` 返回的 `ref`（运行时 ID，带进程号）长度 38 对 41；**重跑 52／0／0**。那一格 DIFF 的原因没有证实（当时按环境瞬态解释，没有复核），照记；第 18 步两跑都是 123 格；第 21 步两跑通过。B2 的 39 例与 B3 的 220 例没有跑。
- 这两批与「虚拟机里 `s2a-d9` 现编件是第八块的证据」的关系：n3／n4 证明同一源码在真实 x64 机器上现编得到同样的门禁读数；交互会话里抢前台、注入输入的腿仍然欠着。

## 18. S2b：Windows 真机双端全量行为对拍（2026-12-15；分歧台账 117）

S2a（§17，台账 116 的八块）把 Windows 原生源码逐块回官方，每一块的运行时证据只覆盖那一块自己的导出与样例。计划里 S2b 阶段要的是「Win11 真机双端全量 E2E 闭环」。到今天为止的事实：

- 仓内 9 域验收器 `packages/zcode-cua-helper/tools/verify-win-alignment.mjs` 最近一次 9 域全量真机运行是台账 106 的收官证据与 §13.9 的补验（2026-12-04／05；入库定版镜像对官方 4.0.0，旧目录 515 条用例）。S1 改造后的新目录（97 个导出、531 条用例）**没有在真机上跑过**；对官方 4.2.0 的全量运行**一次都没有**。
- Windows 侧剩余缺口的清点（`out/cua-native-alignment/s2a-prep/inventory-windows-remaining-2026-12-15.md`，不入库）：D5 的真实滚动、非零拖拽、ProvidedPaste 的 `Ctrl+V`、`refusedReads` 精确相等，以及卸载清理探针，在最终代码（`a5776035a`）上都是零读数。

### 18.1 批次划分

| 批 | 内容 | 状态 |
| --- | --- | --- |
| 第一批 | 9 域验收器全量（静态段＋真机段全部步骤）对官方 4.2.0，x64 与 arm64 两腿，`--require-full-coverage`；落盘报告由独立读数脚本重解析 | §18.2 登记；**已跑，两腿都不通过（域 2、域 9），逐项分诊后另立块修**（§18.3） |
| 第二批 | 第一批没有覆盖的 D5 深层效果：逐项按第一批的落盘报告定哪些真的被探针执行到了，没执行到的另写探针（计划点名的七项：真实滚动、非零拖拽、ProvidedPaste `Ctrl+V`、`refusedReads` 精确相等、多 DPI、跨完整性级别、W12 弹窗复验）；跨完整性级别用 `tools/run-win-privileged-matrix.ps1 -Arch both` 的 Layer 3 矩阵 | 第一批出结果后另写登记 |
| 第三批 | 100 轮加载／卸载压测（句柄泄漏 ≤5、在途 worker 与分离线程的卸载安全）与 16 路并发的主线程心跳（保存原始延迟序列，重算 p95 < 50 ms、max < 150 ms） | 同上 |

第一批暴露的行为差不在这三个批里修：按台账 116 的块流程另立块（规格 → 代码 → 独立复核 → 推送），修完用新件把受影响的两腿重跑。

### 18.2 第一批的登记：范围、判据与口径（2026-12-15；开工前定的，结果另记，本节不预支）

**一、被测件、参照物与工具**

- 待测：`s2a-d9`（代码 `a5776035a`；`8a870c06b` 的两个包与之相同）。x64 `fe34ae04…ee64`（771,072 字节）、arm64 `4d2fd2dd…a5004`（903,168 字节），取虚拟机本地盘 `C:\B\s2a-d9\repo\packages\zcode-cua-helper\native\reverse\out\<arch>\Release\ax_native_win.node`。
- 官方 4.2.0：x64 `e29b9901…c346c`（839,576 字节）、arm64 `8c082a5b…9b02eb`（966,040 字节）、`dist/windows-helper.js` `4e7577a0…ceff3`（1,353,913 字节），与 `packages/zcode-cua/tools/official-reference.mjs` 的登记表相同。在批次根下另摆一份 `official\<arch>\cua-helper\{build\Release\ax_native.node, dist\windows-helper.js}`，从虚拟机本地盘上已有的钉版文件复制，逐个核 sha256，四个路径都显式传给验收器（`--orig-x64`、`--orig-arm64`、`--orig-helper-x64`、`--orig-helper-arm64`）。
- 工具：`8a870c06b` 的 `packages/zcode-cua-helper` 闭包，用 `tools/run-win-privileged-matrix.ps1 -StageFrom \\Mac\drora\packages\zcode-cua-helper -OutDir C:\B\s2b-1 -StageOnly` 暂存到虚拟机本地盘（`tools/`、`native/reverse` 顶层脚本、`parity/`、`data/`、`src/`、入库定版的两件 `.node` 与 `dist/windows-helper.js`，以及域 9 的 fork 链要的 `packages/zcode-cua` 与 `node_modules\@drora\drora-cua` 目录联接）。验收器与全部下层脚本都从本地盘副本运行（§13.7：Electron 宿主对 UNC 主脚本静默空跑）。
- 宿主：x64 腿 `C:\Users\drora\cua-r420\host\x64\ZCode.exe`（经 Prism），arm64 腿 `C:\Users\drora\AppData\Local\Programs\ZCode\ZCode.exe`（原生）。**验收器自己的进程也用同架构的宿主起**：域 2 的 `parity-native`／`parity-native-full`／`parity-native-matrix` 不带 `--electron`，下层按 `process.execPath` 取宿主（验收器派生子进程前剥离 `PROBE_ELECTRON`、`ZCODE_ELECTRON_PATH`）。

**二、运行方式**

- 两条腿各调用一次：`<同架构宿主> <暂存>\zcode-cua-helper\tools\verify-win-alignment.mjs --live --arch=<x64|arm64> --require-full-coverage … --rebuilt-helper <暂存>\zcode-cua-helper\runtime\cua-helper\dist\windows-helper.js --out C:\B\s2b-1\verify\<轮次>-<腿>`。不带 `--only`；`--rounds`（20）、`--step-timeout-minutes`（30）、`--settle-seconds`（30）都用缺省值。`--out` 每次是新目录。
- 位置：Parallels「Windows 11」的交互会话（会话 1、`drora`、Interactive 登录、Limited），临时计划任务（前缀 `DroraCuaS2B1-`）里跑 cmd；cmd 先从共享拷到虚拟机本地盘。开跑前先做一次 `--dry-run` 并留日志。
- 显示几何用虚拟机当前的 5120×2880@60：只记录、不修改；跑前、跑后各读一次，必须相同。不锁屏、不弹 UAC、不打开／缩放 Parallels 窗口。
- 计划（每个架构）：静态段 6 项（双架构 PE `--strict` 对照官方、`runtime-contract`、`runtime-manifest-hashes`、`ghost-palette-header`、`win97-catalog`）；真机段 23 步——域 0 `pe-strict-official`、`ax-native-interface`；域 2 `win97-diff`、`parity-native`、`parity-native-full`（计划里出现两次，同 id、同命令）、`parity-native-matrix`（一步跑官方、我方两侧，出两份报告）；域 1／6／3／4／5／7 是 W12／W13／W14a／W14bc／W15／W16 六个探针；域 8 `startup-state` 三步与 `env-cleanup` 四步（process／worker × 官方／我方，各 20 轮）；域 9 `broker-e2e`、`e2e-fork-default`、`e2e-fork-ghost-flags`。
- 静态段里 `runtime-contract` 与 `runtime-manifest-hashes` 核的是暂存闭包里的入库定版件（S4 换装前的旧件）与它自己的清单；`pe-strict` 两项核的是 `s2a-d9`。读数时分开写。

**三、判据（读数脚本只看落盘文件；任何一条不成立即不通过）**

1. **哈希一致**：cmd 里对待测两件、官方两件、官方 Helper JS、两个宿主、验收器、win97 探针取的 sha256＝只读状态检查取的＝宿主侧的值（官方三件对 `official-reference.mjs` 的登记值；`s2a-d9` 两件对 `e2e-evidence/S2a/build-s2a-d9.log` 的 `OUTPUT` 行）；暂存闭包逐文件等于集成工作区同路径的文件，并含验收器、六个探针、parity 引擎、`official-reference` 与域 9 要的 `broker.js`。
2. **身份与环境**：会话 1、`drora`、Medium 完整性；跑前没有 `notepad.exe`／`ZCode.exe`／`node.exe`、没有 `DroraCua*` 任务；跑前跑后的显示模式相同。
3. **验收器结论**：`LIVE_EXIT=0`；静态 6／6 通过；真机段每一步 `ok`、9 个域两腿都是 `pass`；`coverage.complete` 为真——win97 用例 531／531 已执行、步级全部已执行、0 SKIPPED、0 DIFF、97／97 MATCH、掩码生效 0 项、跨步判据未执行 0 项；六个探针的场景级与 check 级 SKIPPED 都是 0；没有 `fixture_missing`／`fixture_occluded`。
4. **独立重解析**：读数脚本不采信 `report.txt` 的结论行与 `summary.json` 的 `ok`，从每一步的落盘 JSON 自己取数（`win97-diff.json` 的 `summary` 与逐导出结果、`parity-matrix-official.json`／`parity-matrix-rebuilt.json` 的 123 格、六个探针各自的汇总与 `aligned`、`startup-state-<arch>-s1-compare.json` 的逐键比对、四份 `env-cleanup-*.json` 的轮数与结果、`broker-e2e.json` 的 23 项），再要求与 `summary.json` 的取数逐项相同。
5. **收尾**：cmd 结束时没有命令行含暂存闭包路径的进程、没有相对跑前新出现的 `notepad.exe`／`SystemSettings.exe`，临时任务已注销；验收器的收尾清单里没有失败项。
6. **读数脚本自检**：合成的「干净世界」必须读成通过；逐条反向变异（哈希错位、SKIPPED 或 DIFF 变成非 0、某一步不 ok、覆盖缺口、残留进程、会话 0、显示模式变了、暂存文件对不上……）都必须被拦下。

**四、口径**

- 任何一步失败、任何 SKIPPED、任何 DIFF 原样进结果节；**不重跑到绿为止**。环境原因（夹具遮挡、记事本没起来、批次脚本自己的错）与被测行为差分开写：前者修批次脚本之后整条腿重跑并保留首轮；后者另立块修。
- 彩排只用来量时长、暴露批次脚本与读数脚本的问题，不作证据；正式轮与彩排用同一套脚本，脚本在彩排之后改过就照记。
- 判据看过数据之后改过，照记，并且改完新跑一轮再当证据。
- 验收器与探针本批不改。运行中暴露的工具缺陷只记录；要改工具另立登记并先补回归用例。

**五、本批不覆盖的**

- 第二、三批的各项（§18.1）。
- 清点里记下的三条与官方反汇编复核有关的疑点（`ProvidedPasteFinish` 的 2 秒预算、PostMessage 点击的 80 毫秒等待、`IsWgcStopped` 仍读 `g_shutting_down`）、`IsTargetIntegrityAllowed` 其余调用方的门禁方向、`InitModule` 钩子顺序等「没动」项：属于 S2a 的余项，不在本批。
- 远程原生 x64 机器上的交互腿（n3 的 B2／B3）：等时间窗。

#### 18.2.1 开跑前发现的验收器闭包缺口与修法（2026-12-15；登记在改工具之前，修复与验证另记）

- **现象**：按 §18.2 第一部分暂存之后（`host-stage-1.log`：闭包 230 个文件，逐文件等于集成工作区的受跟踪文件；官方四件的哈希与登记值相同），在宿主机上对暂存清单做了一次静态闭包检查（`e2e-evidence/S2b/win11-b1/scripts/s2b1-closure-imports.py`：暂存的每个 JS 文件的相对 `import`／`require` 目标是否也在暂存集里）。12 处目标不在暂存集里，其中 **7 处是同一个文件 `packages/zcode-cua/tools/official-reference.mjs`**：`tools/verify-win-alignment.mjs`、`native/reverse/parity/parity-matrix.mjs` 与 `tools/` 下另外 5 个工具直接 import 它（引入提交 `8cfbd4d8b`，2026-12-09 的 S1 返修检查点（`git log -S` 查得））。`tools/run-win-privileged-matrix.ps1` 的 `Stage-PackageClosure` 对 `zcode-cua` 只带「顶层、`broker/`、`mcp/`、`frame-contract/` 的 `.js` 与 `package.json`」，没有 `tools/`。暂存副本的验收器因此一加载就会 `Cannot find module`——9 域验收器的官方暂存路径从 `8cfbd4d8b` 起就是坏的（暂存工具最近一次改动是 2026-12-10 的 `856ae2123`，没有带上它），此后没有任何一次运行经过这条路径（与「S1 改造后没有在真机上跑过」一致）。
- 另 5 处是 `zcode-cua/broker/server/helper-installer.js`、`helperInstaller.js` 对 `vendor-shared/*.js` 的 import。这两个文件不在 `@drora/drora-cua/broker` 入口（`broker.js`）的静态导入闭包里——闭包是顶层 2 个、`broker/` 7 个、`broker/server/` 1 个、`mcp/` 1 个文件，没有第三方裸包；它们是按目录整批带进来的，验收器不会加载，不构成缺口，照记。
- **修法**（只动暂存工具，不动验收器与探针）：`Stage-PackageClosure` 增带 `zcode-cua\tools` 顶层的 `.mjs` 与 `.json`，说明文字同步。
- **回归用例**（先于修复提交）：`packages/zcode-cua-helper/test/s2b1-stage-closure.node-test.mjs`，加进包内 `test` 脚本的 `node --test` 清单。
  1. 闭包检查器自测（所有平台）：合成的小暂存树里缺一个目标时，检查器必须报出它；经 `node_modules/@drora/drora-cua` 联接解析的裸包名要能落到同仓的包上。
  2. 真实暂存（只在 Windows 上跑；其余平台记 skip，照实计入）：对仓库里的真实包跑 `run-win-privileged-matrix.ps1 -StageFrom … -OutDir <临时目录> -StageOnly`，断言验收器会拉起的每个入口——验收器、两个门禁工具、两个域 9 工具、win97 探针、三个 parity 工具与 `parity-matrix.mjs`、六个探针、启动态与卸载清理探针、调色板头生成器，以及经联接解析的 `@drora/drora-cua/broker` 入口——的静态相对导入闭包全部在暂存集里；并把暂存副本里删掉 `zcode-cua/tools/official-reference.mjs` 的一份当反向对照，检查器必须报缺。
- **验证**（不预支）：本批在虚拟机里用修复后的工具重新暂存，静态闭包检查 0 处缺失；回归用例在 Windows 上的结果取自推送后的 CI（两个 Windows CUA 作业都跑包内 `test`）。

#### 18.2.2 彩排暴露的第二个工具缺陷：验收器的 `--orig-helper-x64`／`--orig-helper-arm64` 一传就崩（2026-12-15；登记在改工具之前）

- **现象**：第一次彩排（`reh1`，x64 腿；不作证据）按 §18.2 的调用方式显式传了 `--orig-helper-x64` 与 `--orig-helper-arm64`，验收器的 `--dry-run` 与 `--live` 两次调用都在解析入参时以退出码 2 结束：`FATAL: TypeError: Cannot set properties of undefined (setting 'x64')`，位置 `setValue`（`tools/verify-win-alignment.mjs`）。5 秒结束，没有执行任何检查（`run/results/s2b1-reh1-x64/logs/verify-dryrun.log`、`verify-live.log`，不入库）。
- **根因**：`parseArgs` 的 `setValue` 用正则 `^(orig|rebuilt|electron|orig-helper)-(x64|arm64)$` 拆按架构取值的参数，随后直接拿第一个捕获组当选项表的键（`opts[archFlag[1]]`）。选项表的键是驼峰的 `origHelper`；`orig`、`rebuilt`、`electron` 三个恰好与捕获组同名所以没有事，`orig-helper` 对应的键不存在。这两个参数自提交 `98210a426`（2026-12-04，W17；`git log -S` 查得）起就写在 HELP 里，但从没有能用过；以前的运行都靠「由官方 addon 路径推导」拿到官方 Helper JS。宿主机上复现：`parseArgs(["--orig-x64", "o.node"])` 正常，`parseArgs(["--orig-helper-x64", "o.js"])` 抛 `TypeError`。
- **修法**（只动验收器的入参解析，不动判据与计划）：把捕获组的连字符形式换成选项表的驼峰键再赋值。
- **回归用例**（先于修复提交）：`test/s2b1-verifier-args.node-test.mjs`，加进包内 `test` 脚本的 `node --test` 清单——`parseArgs` 对四族按架构取值的参数都落到各自的键上、取值解析成绝对路径；`resolveInputs` 把显式传入的官方 Helper JS 带进 `origHelper`；`buildLivePlan` 的 `broker-e2e` 步骤随之带 `--orig-helper`；命令行入口带 `--orig-helper-x64 … --orig-helper-arm64 …` 的 `--static-only --arch=x64` 不再以退出码 2 崩溃；传入的是临时目录里的占位文件时，钉版检查必须拒绝它（退出码 1，文案点名传入的文件）——写用例时发现显式传入的非登记文件本来就会被拒，原想写的「退出码 0」要有一份登记过的官方 Helper JS 才成立，仓内没有，所以改成这个更强的判据（证明参数被解析并真的用上了）。
- 与 §18.2 的衔接：显式传四个路径的做法不变（显式优于推导）；修复之后重新暂存、重新彩排。

### 18.3 第一批的结果（2026-12-15；台账 117；证据在 `out/cua-native-alignment/e2e-evidence/S2b/win11-b1/`，不入库）

**一、结论：两腿都不通过，不通过的是域 2 与域 9；判据三不成立，判据一、二、四、五、六成立。**

§18.2 第三部分的六条判据逐条对照（读数脚本 `scripts/s2b1-read.py` 对两腿各做 303 项检查，输出 `run/read-r1-x64.txt`、`run/read-r1-arm64.txt`）：

| 判据 | x64 腿 | arm64 腿 | 说明 |
| --- | --- | --- | --- |
| 一 哈希一致 | 成立 | 成立 | 待测两件、官方四件、两个宿主、验收器、win97 探针：cmd 里的 `certutil`、只读状态检查的 `Get-FileHash`、宿主侧真值三方相同；暂存闭包 237 个文件逐个等于集成工作区的受跟踪文件；17 个入口脚本（16 个暂存脚本＋`broker.js`）的相对导入闭包共 43 个文件，全部在暂存集里 |
| 二 身份与环境 | 成立 | 成立 | 会话 1、`drora`、Medium；5120×2880@60 跑前跑后相同；跑前跑后都没有 `notepad.exe`／`ZCode.exe`／`node.exe`／批根下的进程；任务运行器报告 `BATCH_TASKS_LEFT=0`；两腿跑完后的只读清理报告 `CLEAN_*` 全为 0 |
| 三 验收器结论 | **不成立** | **不成立** | `LIVE_EXIT=1`；域 2、域 9 是 `fail`，其余 7 个域 `pass`；`coverage.complete` 为假 |
| 四 独立重解析 | 成立 | 成立 | 每一步的落盘 JSON 重数后与 `summary.json` 逐项相同；23 份步骤日志头的 id、命令、环境、退出码与 `summary.json` 逐条对上；`report.txt` 按验收器的渲染格式重排后逐行相同 |
| 五 收尾 | 成立 | 成立 | 收尾清单无失败项；临时任务已注销 |
| 六 读数脚本自检 | 成立 | 成立 | 以两腿各自的收集结果为底合成「干净世界」都读成 `PASS_COVERED`；两腿各 122 条逐条反向变异全部被拦下；每条变异之后世界按哈希恢复（`run/selftest-r1-x64.txt`、`run/selftest-r1-arm64.txt`） |

**二、运行事实**

| 项 | x64 腿 | arm64 腿 |
| --- | --- | --- |
| 轮次 | `s2b1-r1-x64` | `s2b1-r1-arm64` |
| 宿主 | `C:\Users\drora\cua-r420\host\x64\ZCode.exe`（经 Prism，Machine 0x8664） | `C:\Users\drora\AppData\Local\Programs\ZCode\ZCode.exe`（原生 arm64） |
| 位置 | 会话 1、`drora`、Interactive 登录、Limited、`conhost.exe --headless`；临时任务 `DroraCuaS2B1-s2b1-r1-<腿>` | 同左 |
| 待测 | `s2a-d9` x64 `fe34ae04…ee64`（771,072 字节） | `s2a-d9` arm64 `4d2fd2dd…a5004`（903,168 字节） |
| 参照 | 官方 x64 `e29b9901…c346c`、Helper JS `4e7577a0…ceff3`（钉版） | 官方 arm64 `8c082a5b…9b02eb`、同一份 Helper JS（钉版） |
| 工具 | 暂存 4：237 个文件，暂存工具 `8e4c37de…`、验收器 `057dc7ab…`、win97 探针 `8d2c11ca…` | 同一份暂存（两次运行之间没有重新暂存） |
| 时间 | 2026-12-15 21:07:56–21:21:57，任务 837 秒（验收器自报 828 秒） | 2026-12-15 21:24:39–21:36:14，任务 692 秒（验收器自报 684 秒） |
| 结果 | `LIVE_EXIT=1`；收集 57 个文件（另加验收器留的隐藏占位 `verify/.verify-win-alignment`，磁盘 58 个），清单逐个核对 | `LIVE_EXIT=1`；收集 57 个文件，同上 |

**三、各域读数（两腿）**

| 域 | 步骤 | x64 腿 | arm64 腿 |
| --- | --- | --- | --- |
| 静态段 | `pe-strict.<arch>`、`runtime-contract`、`runtime-manifest-hashes`、`ghost-palette-header`、`win97-catalog` | 5／5 通过；PE `--strict` 对照官方 23／23 | 5／5 通过；23／23 |
| 0 | `pe-strict-official`、`ax-native-interface` | 通过；23／23、97 个导出 | 通过；23／23、97 |
| 1 | `capture-composite-w12` | 11／11 场景、280／280 checks、0 SKIPPED | 同左 |
| 2 | `win97-diff` | **不通过**：导出 80／97 MATCH、17 DIFF；用例 528／531 已执行、18 DIFF、3 SKIPPED；步 977／980 已执行、21 DIFF、3 SKIPPED；掩码生效 367 项 | **不通过**：75／97 MATCH、22 DIFF；用例 528／531、23 DIFF、3 SKIPPED；步 977／980、33 DIFF、3 SKIPPED；掩码生效 348 项 |
| 2 | `parity-native` | 52 MATCH／0 DIFF／0 SKIP | 同左 |
| 2 | `parity-native-full`（两次） | 39／0／**3 SKIP**（两次相同） | 39／0／**3 SKIP** |
| 2 | `parity-native-matrix` | 123 格、结构差异 0（工作区的比较器重算相同） | 同左 |
| 3 | `surface-host-matrix-w14a` | 4／4、207／207、0 SKIPPED | 同左 |
| 4 | `async-uia-postmessage-w14bc` | 5／5、143／143、0 SKIPPED | 同左 |
| 5 | `input-hook-association-w15` | 6／6、141／141、0 SKIPPED | 同左 |
| 6 | `clipboard-multiformat-w13` | 5／5、102／102、0 SKIPPED | 同左 |
| 7 | `ghost-render-w16` | 5／5、126／126、0 SKIPPED | 同左 |
| 8 | `startup-state-<arch>-s1-*` | 比对 30／30、REAL DIFF 0 | 同左 |
| 8 | `env-cleanup` 四份 | 各 20／20 轮 ok、crash 0、hang 0。耗时（不计入判据）：进程隔离官方均 171／最大 206 毫秒、我方 169／199；worker 官方 105／125、我方 101／119 | 各 20／20、crash 0、hang 0。进程隔离官方 92／100、我方 85／89；worker 官方 40／67、我方 38／55 |
| 9 | `broker-e2e` | **不通过**：20／23 MATCH、3 DIFF | **不通过**：20／23、3 DIFF（同三个方法） |
| 9 | `e2e-fork-default`、`e2e-fork-ghost-flags` | 通过（10 步） | 通过（10 步） |

win97 按里程碑（MATCH／总数）：x64 W10 11／16、W11 14／15、W12 8／8、W13 6／6、W14 14／18、W15 13／18、W16 14／16；arm64 W10 9／16、W11 13／15、W12 7／8、W13 6／6、W14 14／18、W15 14／18、W16 12／16。

**四、不通过的项与分诊（按落盘数据分类，`run/classify-win97.txt` 由脚本从 `win97-diff.json` 数出；归因是初判，逐项另立块核实）**

win97 的 DIFF 用例按「差在哪里」分四类。x64 18 条＝期望在官方侧不成立 8（9 个步）＋截屏字节长度 4（6 个步）＋W14 共享记事本状态 5（5 个步）＋真值差 1（1 个步）；arm64 23 条＝11（16）＋6（11）＋5（5）＋1（1）。

| 类 | 用例 | 数据里看到什么 | 初判 | 去向 |
| --- | --- | --- | --- | --- |
| 期望在官方侧不成立（两腿相同） | `preventActivation`／`reenableActivation`／`isFocusStealPrevented` 的 `prevent-query-reenable-query`；`winAxElementFromToken` 的 `null-arg`；`cancelPendingInputHolds`／`cancelInputHoldsForSession`／`holdKeyGlobalAsync` 的 `cancels-active-hold*`／`cancel-by-session`；`getDispatchWindowId` 的 `explorerCenter-element` | 前三组：失败的那一步两侧返回值相同，但官方侧自己不满足目录的期望（`preventActivation` 两侧都是 `false`、其后的 `isFocusStealPrevented` 两侧都是 `false`；`null-arg` 两侧都是 `sync_throw`，目录写的是 `sync_return`；`holdKeyGlobalAsync` 两侧在 250 毫秒时都还是 `pending`）。最后一组：各步两侧相同，是目录的用例级不变量在官方侧不成立——「资源管理器中心点」落在了记事本夹具窗上 | 目录（S1 的 A3 写的期望）对官方二进制不成立，或依赖环境；不是被测件与官方的差 | T4：对着官方二进制逐条核这三个导出的返回条件，改目录并附证据；`explorerCenter-element` 归 T6（夹具几何） |
| 仅 arm64：期望在官方侧不成立 | `activateApplication`／`activateWindow`／`restoreForegroundWindow` 的三条夹具用例 | `#0:activateWindow(资源管理器)`、`#1:activateWindow(记事本)`、`#4:activateWindow(记事本)` 两侧都是 `false`，耗时两侧都在 0.80–0.88 秒；`#2:restoreForegroundWindow` 两侧都是 `false`。x64 腿同一批步骤两侧都是 `true` | 这台虚拟机在 arm64 腿的那次运行里激活不成功（官方件同样不成功），两侧一致；「激活成功」的路径在 arm64 腿没有被采样到，照实计为覆盖缺口 | T6：查清 arm64 腿激活失败的环境原因（同一台虚拟机 x64 腿同一批步骤两侧都是 `true`），登记后重跑 |
| 截屏字节长度 | `settle-wait(captureMonitorPngAsync)` 的 `$.data`：x64 `holdKeyGlobal`、`keyUpGlobal`、`ghostSetMultiCursorEnabled`、`ghostClickRipple`；arm64 `clickAtPoint`、`ghostSetMultiCursorEnabled`、`ghostClickRipple`、`ghostBeginActionWithTitle`、`ghostSetRequestSession`；arm64 另有 `captureMonitorPngAsync` 的 `primary-full` | 两次实时截屏的 PNG 字节数不同（相差几百到几千字节）。三次运行（reh2、r1 两腿）落在这个类里的导出每次不一样：reh2 是 `holdKeyGlobal`、`holdKeyGlobalAsync`、`clickAtPointAsync`、`ghostClickRipple` | 探针把动态截屏的长度当成值来比；同长度时掩码只留散列（S1 的 A2），长度一变就是 DIFF。不是被测件的差 | T3：与 T5 一并定口径 |
| W14 共享记事本状态 | `elementValueReadAsync`／`setValueReadbackAsync`／`setValue`（两条）／`selectText` 的 `notepad-edit-*` | 失败步都是 `elementAtPoint(notepad-edit)` 的 `$.value`（arm64 一条另有 `$.focused`）：官方趟读到的是前面用例留下的 `w14-probe-中文…`，我方趟读到的是官方趟留下的 `W14-read-seed`。同一个记事本编辑框被两趟先后改写 | 探针的夹具在两趟之间共享；三次运行这 5 条全部相同 | T2：用例改成自带前置（先写种子再读）或每趟各起一个夹具 |
| 真值差 | x64：`restoreForegroundWindow` 的 `restore-explorer-from-notepad`；arm64：`captureApp` 的 `foreground-pid` | x64：`#0`、`#1` 两次 `activateWindow` 两侧都是 `true` 之后，`#2:restoreForegroundWindow(资源管理器窗, 记事本窗)` **官方 `false`（30.9 毫秒）、我方 `true`（0.2 毫秒）**；随后的 `getForegroundRootWindowId` 两侧都是记事本窗（都没有真的还原前台）。reh2 同一条读数相同。arm64：`elements[*].ownerPid` 官方趟 7440、我方趟 324（`app.pid` 两侧都是 324），x64 腿同一用例两侧一致 | x64 那一条是目前唯一两侧返回值不同的非截屏读数，**是被测件行为差的候选**；arm64 那一条是两次采集之间前台窗属主变了，归每侧身份／时序，但没有做到逐值证实 | T7（优先）：对着官方二进制读 `restoreForegroundWindow` 的返回路径；arm64 那条归 T6 复核 |

附带观察（不计入判据，不归因）：x64 腿 `activateWindow` 成功路径的耗时我方比官方长（`6.1 对 81.8`、`17.9 对 400.0`、`77.5 对 103.7`、`179.3 对 360.1` 毫秒），arm64 腿失败轮询两侧都是 0.80–0.88 秒；留给 T7 一并核。

其余不通过的项：

| 项 | 数据里看到什么 | 初判 | 去向 |
| --- | --- | --- | --- |
| win97 3 条 SKIPPED：`launchApplicationAsync::launch-packaged-notepad`、`activateApplicationByAumid::activate-packaged-notepad`、`applicationInfoByAumid::packaged-notepad-aumid` | 原因都是 `live_fact_unavailable:packagedNotepad`；这台虚拟机的记事本是 `C:\Windows\System32\notepad.exe`（经典版），没有商店版的 AUMID | 环境给不出 | T6：装商店版记事本之后重跑（需要交互会话与商店，不是无人值守脚本能做的） |
| `parity-native-full` 3 SKIP（两次相同）：`captureApp(ZCode)` 两项「未找到兼容靶窗」、`applicationInfoByAumid(notepad)`「双侧未取得记事本 AUMID」 | 虚拟机里没有开着的 ZCode 窗口；记事本同上 | 环境给不出。开一个 ZCode 窗口当夹具与判据二「跑前没有 `ZCode.exe`」相抵，要先改登记 | T6 |
| `broker-e2e` 3 DIFF：`capture_app_no_shot`、`capture_app_with_shot`、`element_scroll` | 原始结果不同的叶子只有每侧靶窗的身份值：`window.actual_owner_pid`、`frame_surfaces[0].layer`（30 对 31）、`surfaces[0].owner_tid`／`process_start_time`／`producer_id`、由窗口 id 组成的 `before_fingerprint`／`after_fingerprint`；`element_scroll` 的 `result` 两侧完全相同（`sameResponse` 为真），原始响应只差 `error.details.dispatch_surface` 的每侧窗口 id 与属主 pid | e2e 工具已经把 pid、窗口 id、token 归一成占位符，这几种每侧各自的值没有归一；两腿三跑都是同三个方法 | T1：工具补归一（每侧自己的 pid／tid／启动时间／producer、Z 序层号、指纹） |
| win97 掩码生效 367（x64）／348（arm64）项，分布在 246 步、42 个导出 | 按掩码理由分四类（`run/mask-breakdown.txt`，脚本 `s2b1-mask-breakdown.py`）：各隔离宿主自己的标识值 282 项（arm64 263；`$.ref` 一族 193、`window_generation` 一族 32、`displayGeneration` 14、`$.element` 13、`$.producer_id` 12、各类 sequence／counter 15、`$.token` 3）；动态截屏字节 38 项；Ghost 动画随采样时刻变化的进度量 44 项（`idleAlpha`／`occlusionAlpha`／`feedbackAlpha`／`animating`／`x`／`y`，`default` 组各 6、`w97` 组各 2）；只比类型的旧用例 3 项。带自洽比较断言（`comparison`）的 22 项。两腿按导出的分布只在 `captureApp` 上不同（28 对 9）。**这 367／348 是「规则上带了掩码」的项数，不是两侧值确实不同的项数**：两侧值确实不同的是 x64 228 项（标识值 220、截屏长度 8）、arm64 213 项（201、12）；其余 139／135 项两侧的值相同（标识值 62、截屏同长度 30／26、Ghost 动画 44、只比类型 3） | S1 把「掩码实际生效」计为覆盖缺口（A1）。这些掩码在，`coverage.complete` 就不可能为真 | T5：**口径须用户裁定**（见第五部分） |

**五、掩码口径：需要用户裁定**

按 S1 的设计，「掩码实际生效」就是覆盖缺口，所以只要目录里有掩码（x64 腿 367 项、arm64 腿 348 项带了掩码），判据三的「覆盖完整」在两腿上都不可能达到——这与被测件是否对齐无关。带掩码的项按两侧的值分三种情况：

1. **两侧的值相同**（x64 139 项、arm64 135 项）：归一化没有派上用场，掩码只是按规则贴上去的。把它们计成缺口是多算的，改法明确（只计两侧值确实不同的掩码）。
2. **标识值两侧确实不同**（x64 220 项、arm64 201 项；如 `$.ref` 的 `generation:1` 对 `generation:3`，我方趟在后、代数已推进）：要么维持「计缺口」，要么改成「受检归一」——两侧归一化后的值相等、且掩码自带的比较断言成立时算作已检查的归一化，不计缺口。
3. **本来就不是可逐值比较的量**：动态截屏的字节（38 项，其中长度不同的 8／12 项）与 Ghost 动画的进度量（44 项）。改成只比形状并单列项数，不计缺口但写明。

走法：

- **甲 维持现状**：带掩码一律计缺口。9 域验收器在真机上的结论永远是「不通过」，只能靠逐类的人工分诊来读；S2b 第一批的判据三等于不可达。
- **乙 改口径（我的建议）**：第 1 种情况不计缺口；第 2 种情况改成「受检归一」；第 3 种情况按设计不比较、单列。只比类型的旧用例 3 项不属于以上三种，仍按缺口计。这是改 S1 的覆盖率口径（验收器与探针），要先补规格与回归用例，不能在第一批里顺手改。
- 如果只想先去掉多算的部分：可以只做第 1 种情况（不改任何比较，只改计数），第 2、3 种情况维持计缺口。

乙会降低「覆盖完整」的门槛，所以不由我自己定。在裁定之前，两腿的结论按甲如实记为不通过。

**六、读数脚本的判据在看过数据之后改过的地方（照记；最终读数 `run/read-r1-*.txt` 都是改完之后的新跑）**

- 静态段的项数：登记写的是 6 项（含双架构 PE `--strict`）。单腿运行（`--arch=x64` 或 `arm64`）的 `summary.json` 里静态检查是 5 项（`pe-strict.<arch>` 只核本架构）。读数按落盘的 5 项判；两个架构的 PE `--strict` 对照官方由两腿各自的 `pe-strict-official` 覆盖。
- 判据二「跑前没有 `DroraCua*` 任务」：只读状态检查是在本轮任务里面跑的，那一刻唯一存在的 `DroraCua*` 任务就是本轮自己。读数判的是「跑前、跑后都恰好 1 个批任务，且是本轮的任务」，加上任务运行器结束时的 `BATCH_TASKS_LEFT=0`。
- 解析细节是对着彩排 `reh2` 的真实输出调的（步骤日志头一行多个键值、`command=` 可含换行、`pe-strict` 日志是 JSON、探针 `checksTotal` 不含 INFO 行、`report.txt` 以空行开头、收集清单路径是反斜杠、`COLLECT_DONE` 的 `files=` 只数 `COLLECT` 行）；验收器留的隐藏占位 `verify/.verify-win-alignment` 不在收集清单里，读数只放行这一个例外。
- 彩排之后新加的三条检查（都是加严）：23 份步骤日志头的 id／命令／环境／退出码与 `summary.json` 逐条对上；17 个入口脚本的相对导入闭包全部已暂存（更正（一）那一类缺口的独立复查）；`report.txt` 按验收器 `renderReport` 的格式重排后逐行相等。
- 自检暴露后改的两处（也都是加严）：域的点名与判据用的是两个谓词（`perArch` 不是 `pass` 时检查会失败但点名列表是空的），改成同一个；`report.txt` 的表头原先用子串匹配，「输出目录后面多一截」能骗过去，改成整行相等。
- 读数脚本在 `hashes.txt` 缺标签时会直接崩溃（`KeyError`）而不是判失败，已改成读成空值。
- 批次脚本：在虚拟机里执行的全部脚本（暂存、撤除、状态、哈希、任务运行器、cmd 生成、收集、回归用例红绿）最后一次修改都在 20:35 之前（最晚的是 20:34 的撤除脚本与 20:32 的红绿脚本），早于彩排 `reh2`（20:47 起）与正式轮两腿，之后没有改过；其中状态脚本与哈希脚本的哈希在每次运行的 `hashes.txt` 里，读数核过等于现在的文件。正式轮之后只改了宿主侧：`s2b1-run.sh` 的 `read`／`selftest` 两个子命令对齐到读数脚本与自检脚本的最终入参（正式轮的读数与自检都是直接调用脚本，不经这两个子命令），以及分诊用的只读脚本。
- 独立复核（全新上下文的只读子代理：对着证据重算规格里的数字、重跑读数与自检、试了 6 种不重签收集清单而改结果文件的改法）判通过，无阻断项；三条 minor 已在这个订正提交里逐条改掉：`displayGeneration` 是各宿主自己推进的代数，归标识值那一类（原先的子清单把它列在标识值里、分桶却落在 Ghost 动画里）；台账里 3 条 SKIPPED 注明是用例级；脚本修改时间的枚举补全到撤除与红绿两个脚本。
- 暂存树里步骤加载不到的文件有 5 条未暂存的相对导入（`zcode-cua/broker/server/helper-installer.js`、`helperInstaller.js` → `vendor-shared/*.js`）：§18.2.1 已记为不构成缺口；读数把它们记成 NOTE 并单列项数，不判失败。

**七、彩排（不作证据）**

| 轮 | 腿 | 结果 | 暴露的问题 |
| --- | --- | --- | --- |
| `reh1` | x64 | 5 秒，`LIVE_EXIT=2` | 更正（二）：`--orig-helper-*` 一传就崩 |
| `reh2` | x64 | 847 秒，`LIVE_EXIT=1` | 第一次完整跑通；读数 13 条不通过，与正式轮同一组（win97 81／97 MATCH、16 DIFF、3 SKIPPED、367 项掩码；parity-full 3 SKIP；broker 20／23）；读数脚本的解析细节照它调通 |

**八、两处更正的验证结果**

- 更正（一）（`0d2d1edfb`）：修复后的暂存工具在虚拟机里重新暂存（暂存 2／3／4 都是 237 个文件）；回归用例 `s2b1-stage-closure.node-test.mjs` 在虚拟机上的红绿（`host-wintest-1.log`、`host-wintest-2.log`）：对修复前的工具（`9801cbd3…`）4 条里 1 条红（「真实暂存闭包」那一条），对修复后的工具（`f179ab28…`）4 条全绿；提交后的用例文件（`87a3d349…`）配提交后的工具（`8e4c37de…`）4 条全绿（`host-wintest-3.log`；这一轮的「红」段用的已经是含修复的工具，所以不红，不作红绿证据）。正式轮两腿的读数里，17 个入口的导入闭包 43 个文件全部已暂存。包内 `test` 在 CI 两个 Windows 作业上的结果取自推送之后。
- 更正（二）（`93a025e27`）：彩排 `reh2` 与正式轮两腿的 `--dry-run`、`--live` 都正常解析了 `--orig-helper-x64`／`--orig-helper-arm64`：`summary.json` 的 `inputs.<arch>.origHelper` 是显式传入的路径，`origHelperPinned` 为真，哈希等于登记值。
- 提交 `0d2d1edfb` 与 `93a025e27` 的 `pnpm typecheck` 退出码 0、`pnpm lint` 退出码 0（693 个告警、0 个错误；`run/gates-1/`、`run/gates-2/`）。

**九、后续（都不在第一批里做；按台账 116 的块流程：规格 → 回归用例 → 代码 → Windows 验证 → 独立复核）**

| 块 | 内容 | 前置 |
| --- | --- | --- |
| T7 | `restoreForegroundWindow` 的返回值：对着官方二进制读返回路径，写回归用例，修我方；顺带核 `activateWindow` 成功路径的耗时 | 无（优先） |
| T4 | 目录期望对官方二进制的核实：`preventActivation`／`isFocusStealPrevented`／`reenableActivation`、`winAxElementFromToken(null)`、按住键的 promise | 无 |
| T1 | `win-broker-full-e2e.cjs` 补每侧靶窗身份值的归一 | 无 |
| T2 | win97 目录 W14 `notepad-edit-*` 的夹具前置 | 无 |
| T3＋T5 | 截屏字节与掩码的覆盖率口径 | **等用户裁定** |
| T6 | 环境：商店版记事本、ZCode 靶窗夹具（要先改判据二的登记）、arm64 腿激活失败的原因、`explorerCenter-element` 的夹具几何、`captureApp [foreground-pid]` 的复核 | 商店版记事本需要交互会话 |
| — | 以上修完之后，用新件与新目录把两腿整条重跑，首轮结果保留 | T1–T7 |

**十、本批没有做的**

- 第二、三批的各项（§18.1）。
- 虚拟机里没有装商店版记事本，没有为 `captureApp(ZCode)` 起过 ZCode 窗口；arm64 腿「激活成功」的路径没有采样到。
- 远程原生 x64 机器上的交互腿、§18.2 第五部分列的 S2a 余项，都没有动。
- `broker-e2e` 三行的差异叶子清单在 `run/broker-diffs-r1-x64.txt`、`run/broker-diffs-r1-arm64.txt`（`result` 一侧；`element_scroll` 的原始响应差异是另外单独核的三处）。

### 18.4 分诊块 T7：`restoreForegroundWindow` 还原的是哪一个窗口（2026-12-15；登记在改代码之前，验证另记）

- **现象**（§18.3 真值差一行）：x64 腿 `restoreForegroundWindow` 的 `restore-explorer-from-notepad`——两次 `activateWindow` 两侧都是 `true` 之后，`restoreForegroundWindow(资源管理器窗 2098008, 记事本窗 1049554)` **官方 `false`（30.9 毫秒）、我方 `true`（0.2 毫秒）**；随后的 `getForegroundRootWindowId` 两侧都是记事本窗。彩排 `reh2` 同一条读数相同。arm64 腿同一用例因为前置的 `activateWindow` 两侧都失败，这一步两侧都是 `false`，看不出差。
- **Helper JS 的调用点**（官方与我们的 `windows-helper.js` 相同）：`adapter.restoreForegroundWindow(previousRoot, targetRoot)`——第 1 参是操作之前的前台根窗口，第 2 参是被切到前台的根窗口。语义是「用完 targetRoot 之后把前台还给 previousRoot」。
- **官方读数**（逐行读反汇编；x64 的登记代码在 `0x180048f17`–`0x180048f3b`：`lea r8, [0x180047120]` 配名字串 `0x1800ae540`；arm64 的在 `0x1800586e0`–`0x180058708`：回调 `0x180054b60` 配名字串 `0x1800c0c80`）：

| 步骤 | x64（`0x180047120`） | arm64（`0x180054b60`） |
| --- | --- | --- |
| 启动失败态 → `false` | `0x180047162`（`cmp byte ptr [0x1800c3ba4], 0`，`je 0x1800474dd`） | `0x180054b9c`–`0x180054bac`（`ldrb w8, [0x1800e1af4]`，`cbz → 0x180055244`） |
| 实参少于 2 个 → `false` | `0x18004716f`–`0x180047174` | `0x180054bb0`–`0x180054bb8` |
| 两个实参各查一次 `typeof`，不是 number（返回 3）→ `false` | `0x18004717a`–`0x1800471b7` | `0x180054bd4`–`0x180054c9c` |
| 取双精度：第 1 参 prev、第 2 参 target | `0x1800471bd`–`0x180047298`（经 `0x1800c4ad0` 的函数指针） | `0x180054d40`–`0x180054ef8`（`0x1800e2a60`） |
| 两个数各查三条，任一不过 → `false`：`_dclass(x) > 0`（NaN 返回 2、±Inf 返回 1；x64 `0x180089a40`，调用点 `0x180094060` 是一条 `jmp` 到它的跳板）；`trunc(x) != x`（向零取整：x64 `0x180084150` 在有 SSE4.1 时转 `0x180089ad0` 的 `roundsd …, 0xb`、没有时走软件模拟 `0x1800899a0`；arm64 `0x180001700` 是 `frintz`。判的是「是不是整数」，取整方向不改变结果）；`0 >= x` | `0x180047298`–`0x1800472fa` | `0x180054efc`–`0x180054f50`（`0x1800a5148`、`0x180001700`、`fcmpe`／`b.ls`） |
| 转成 64 位窗口句柄：prev ＝ 第 1 参、target ＝ 第 2 参 | `0x180047300`–`0x180047361`（`cvttsd2si` 加 2^63 回绕，常量 `0x1800afe10`） | `0x180054f54`、`0x180054f60`（`fcvtzu`） |
| `IsWindow(prev)` 不过 → `false`；`prev == target` → `false` | `0x180047336`–`0x180047367` | `0x180054f58`–`0x180054f74` |
| **`GetForegroundWindow() != target` → `false`**（不尝试） | `0x18004736d`–`0x180047376` | `0x180054f7c`–`0x180054f88` |
| 两轮；第二轮之前先等：截止期＝`GetTickCount64() + 12`，单次 `Sleep` 不超过 10 毫秒，`g_input_cancel_all`（x64 `0x1800c6070`、arm64 `0x1800e3e90`，`ldarb`）置位就不再等 | `0x18004737c`–`0x1800473cb` | `0x180054f8c`–`0x180054ffc` |
| 每轮 `SetForegroundWindow(prev)`：前台窗口为空时先调一次 `GetCurrentThreadId`（结果没有用到）再设；前台线程为 0、等于自己、或 `AttachThreadInput(自己, 前台线程, TRUE)` 失败时直接设；挂上时设完成再解挂 | `0x1800473cd`–`0x180047437` | `0x180055000`–`0x1800550a8` |
| 返回 `GetForegroundWindow() == prev` | `0x18004743d`–`0x180047450` | `0x1800550ac`–`0x1800550d8` |

- 官方里没有的：`IsWindow(target)`、`IsIconic`、`ShowWindow`、`BringWindowToTop`、对 target 的线程挂接。
- **我方现状**（`native/reverse/src/win/surface_menu_win.cc` 的 `RestoreForegroundWindow`）：启动门禁与参数类型检查之后，`IsIconic(target)` 就 `ShowWindow(target, SW_RESTORE)`，挂接前台线程与 target 的线程，`BringWindowToTop(target)`、`SetForegroundWindow(target)`，返回 `GetForegroundWindow() == target`。**设的是第二个参数**（当时的前台窗），等于没有还原却返回 `true`；也没有「当前前台必须是 target」这条前置。主体来自提交 `fb4110003`（2026-11-11，0.6.5 战役 W1–W5；`git log -S` 查得），`078015bc1`（2026-12-02）拆文件时原样搬过来，`4c8959a42`（2026-12-02）加了启动门禁；函数体此前没有对着官方指令清单核过。
- **修法**：按上表重写函数体。`g_input_cancel_all` 在 `input_hook_win.cc` 的匿名命名空间里，加一个只读访问函数 `InputCancelAllLatched()`（`ax_win_shared.h` 声明）。不小于 2^64 的数 x64 落 `0x8000000000000000`、arm64 落 `0xFFFFFFFFFFFFFFFF`，两架构都必然 `IsWindow` 不过，我方走同一条 `false` 路径（取 0）。
- **回归用例**（先于修复提交）：`packages/zcode-cua-helper/test/s2b1-t7-restore-foreground.node-test.mjs`（源码口径，所有平台；CRLF 归一后按文字断言）——参数检查的顺序、三处 `SetForegroundWindow` 都是 `prev`、函数里没有 `IsIconic`／`ShowWindow`／`BringWindowToTop`／`IsWindow(target)`、前置的前台检查、两轮与 12／10 两个常量、等待遇到 cancel_all 即停、返回值比的是 `prev`；`InputCancelAllLatched` 读的是 `g_input_cancel_all`。
- **验证**（不预支）：`pnpm typecheck`、`pnpm lint`；在虚拟机里现编两个架构（新件另起编号），PE 门禁 23／23 对照官方；交互会话里用 win97 探针 `--filter` 只跑 `restoreForegroundWindow`、`getForegroundRootWindowId`、`activateWindow` 三个导出对官方双端对照，两腿各一次；修复前的那一份读数就是 §18.3 的 x64 真值差。

### 18.5 第一批推送之后的更正（三）：回归用例在 hosted runner 上假红（2026-12-15；台账 114 同类；登记在改用例之前）

- **现象**：`a60b965a0` 推送后，CI 运行 `49567672969` 的 `Win32 addon rebuild + parity (x64)`（作业 `152624283040`）在第 15 步「Helper runtime unit + W3 delivery machinery regressions」失败：`node --test` 369 条，359 过、1 败、9 条跳过（9 条都是既有的平台跳过——只在 macOS 跑的、缺官方参照物的）。败的是 §18.2.1 的回归用例 `test/s2b1-stage-closure.node-test.mjs` 第 313 行「域 9 的 broker 入口经联接解析到」。其后的 7 步（打包与懒启动桥回归、只读 parity、123 格矩阵、fork 链 E2E 两腿、退出态矩阵、产物上传）没有跑。其余 8 个作业成功，其中 4 个是 CUA 作业；`Win32 addon rebuild + parity (arm64)` 不跑这一步（`if: "!matrix.cross"`），这条用例在 CI 上只在 x64 作业里跑。按约定没有重跑。
- **根因（已在虚拟机里复现，同一行同一断言）**：用例最后两条「走到了」的断言按「相对暂存根的写法」比——`visited.includes("zcode-cua/broker.js")`，其中 `visited` 是 `fs.realpathSync`（JS 实现）解析后相对 `fs.realpathSync(stage)` 的路径。hosted runner 的 `TEMP` 是 8.3 短路径（`C:\Users\RUNNER~1\AppData\Local\Temp`——台账 114 的 CI 日志里有原样路径），Node 侧拼出的暂存根是短写法；暂存工具 `run-win-privileged-matrix.ps1` 用 `New-Item -ItemType Junction -Value $cuaDest` 建联接，联接里存的目标是长写法。经联接解析到的 `broker.js` 因此是长写法，`path.relative(短根, 长路径)` 得到一串 `..` 加长目录名，不等于 `zcode-cua/broker.js`；登记表那一条（第 309 行）不经联接、两侧同为短写法，所以过了。
  - 虚拟机实测（`run/host-shorttemp-3.log`；把 `TEMP`／`TMP` 指到一个长名目录的短名 `C:\B\s2b-1\SHORTT~1`，Node 24.14.0）：`os.tmpdir()` 是短写法；`readlinkSync(联接)` 是 `…\Short Temp Probe Long Name Directory\…\stage\zcode-cua`；`relative(js, js)` 是 `..\..\..\..\Short Temp Probe Long Name Directory\…\zcode-cua\broker.js`；`relative(native, native)` 是 `zcode-cua\broker.js`；两侧按原生 realpath 与 inode 都是同一个文件。未改的用例文件（sha256 `87a3d349…`，与集成工作区相同）在同一条件下跑：`TEST_RC=1`，失败在 `s2b1-stage-closure.node-test.mjs:313:14`，与 CI 日志里的位置相同。
- **不是产品行为差**：暂存闭包本身是对的——联接指向暂存目录内的 `zcode-cua`，broker 入口就是暂存副本；验收器预检用的 `resolveBrokerEntry`（从包目录逐级向上找 `node_modules/@drora/drora-cua`、读 `exports["./broker"]`）与用例里的比法无关。教训与台账 114 相同：加进 Helper 包 `test` 脚本的用例，在 Windows 上还要按 hosted runner 的形态（短路径 `TEMP`）再跑一遍——这次只在常规 `TEMP` 下跑过。
- **改法**（只改用例；暂存工具与验收器不动）：两条「走到了」的断言改成两侧都取原生 realpath（`fs.realpathSync.native`）之后比文件——「暂存副本 `stage\<相对路径>` 的规范路径在闭包走到的那一组规范路径里」，失败信息带上 `os.tmpdir()`、联接目标与实际走到的清单。另加一条反向对照：把联接改指工作区里的 `packages/zcode-cua`，同一条断言必须不成立、走到的那一份必须是工作区的 `broker.js`（证明它分辨得出「暂存副本」与「随便哪一份 broker」）。合成自测那一条也改用同一个比法，让这段比较在所有平台上都跑到。
- **验证**（不预支）：虚拟机里短路径 `TEMP` 下新用例全绿、常规 `TEMP` 下全绿；反向对照在两种条件下都成立；macOS 上 Windows 专属那条记跳过，其余三条照跑；`pnpm typecheck`、`pnpm lint`。推送后的 CI 才是 hosted runner 上的实证。

### 18.6 分诊块 T7 与更正（三）的验证结果（2026-12-15 夜—12-16 上午；台账 117；证据在 `out/cua-native-alignment/e2e-evidence/S2b/win11-b1/` 与 `…/S2a/`，不入库）

- **T7 的回归用例（源码口径，macOS）**：对修复前的源码（`44350aee4`）3 条全红（`run/t7-test-red.log`，`TEST_RC=1`，三条各因预期的原因失败）；修复后（`8d06900be`）3 条全绿（`run/t7-test-green.log`）。变异检查（`scripts/t7-mutation.py` → `run/t7-mutation.txt`）：18 条逐条改坏源码——返回值改比 target、挂上输入队列之后设 target、去掉「当前前台必须是 target」、12 改 20、两轮改三轮、等待不看 cancel_all、多出 `BringWindowToTop`／`IsIconic`／`IsWindow(target)`、三条数值判据各去一条、直接设与前台为空两处改设 target、访问函数改成写、删头文件声明、`Sleep` 上限改 20、prev／target 对调——18 条全部被拦下，每条之后三个源文件按 sha256 恢复。包内 `test` 脚本：`node --test` 372 条，371 过、0 败、1 条既有跳过（`r3-behavior-restoration` 的 spawn 断言，需要构建好的 .app，与本块无关）。独立复核之后（minor 5：「对 target 的线程挂接」只靠 `GetWindowThreadProcessId(target` 这一个写法拦，`AllowSetForegroundWindow` 没有断言）给第 2 条补了断言——取线程号的调用只有一次且实参是当前前台窗口、挂接与解挂各一处且挂的都是它、`AllowSetForegroundWindow(` 进缺失清单——并加两条变异（M19 经别名多挂一次 target 的线程、M20 多一次 `AllowSetForegroundWindow`）：补之前这两条都拦不住（`run/t7-mutation-2-before.txt`，两条 MISSED、用例全绿），补之后 20 条全部被拦下（`run/t7-mutation-2.txt`），用例仍是 3 条全过（`run/t7-test-green-2.log`）。Windows 侧也跑了一遍（虚拟机，Node 24.14.0，`scripts/s2b1-53-win-test-t7.ps1`，把用例读的三个源文件按指定行尾拷贝后跑）：LF 副本与 CRLF 副本（模拟 CI 的检出）各 3 条全过（`run/host-t7test-win-{LF,CRLF}-none-1.log`）；在 CRLF 副本上做两条变异对照——去掉「当前前台必须是 target」那一行，第 1 条变红；经别名多挂一次 target 的线程，第 2 条变红（`run/host-t7test-win-CRLF-M3-1.log`、`run/host-t7test-win-CRLF-M19-2.log`；`-M19-1` 那一次是脚本的锚点写错，没有跑用例）。
- **`pnpm typecheck`、`pnpm lint`**：`8d06900be`（T7 修复）与 `88b010282`（更正（三））两次都在工作区干净的提交上跑，四项都是 RC=0（`run/gates-3/`、`run/gates-4/`）；lint 是 693 条既有告警、0 错误，没有一条落在两次改动的文件上。`75a705bfa`（补断言的用例）同样在工作区干净的提交上跑（`run/gates-5/`）：typecheck RC=0、lint RC=0，仍是 693 条既有告警、0 错误。
- **T7 的 Windows 现编（批次 s2a-d10；暂存自 `8d06900be`）**：
  - 暂存（`S2a/stage-d10.log`）：两个包 967＋191＝1158 个受跟踪文件对树逐字节相同（`bad=0`）；对 `stage-d9` 恰好是 added=3、changed=6——T7 改到的三个源文件与 `package.json`，S2b 第一批两处工具更正改到的两个工具，三个回归用例文件；`UNEXPECTED_CHANGES=[]`、`EXPECTED_BUT_UNCHANGED=[]`、`NEW_FILE_NOT_ADDED=[]`。`88b010282` 只再改了一个用例文件，原生源码与 `8d06900be` 相同。
  - 现编（`S2a/build-s2a-d10.log`；虚拟机 Session 0，23:50:07–23:52:05）：x64、arm64 各一次编译链接，两架构都是 `0 Warning(s)`、`0 Error(s)`；x64 `771,584` 字节、sha256 `b60929d2142b20ab529a81e12266b18465cbc8a08089b76b6099a67fb95cf76d`（d9 是 771,072）；arm64 `904,192` 字节、sha256 `2ef7226baf989a136f24b81c1bb333575a02dcab681eae0ef184f5dcdc9b5400`（d9 是 903,168）。
  - PE 门禁（`S2a/pe-s2a-d10/`）：带官方参照的 `--strict` 两架构 23／23、`--stage=align-4.2.0` 两架构 37／37；按 CI 的调用形态（不带 `--official` 的 `--strict`）两架构 21／21；常规导入逐项差集（`import-diff.txt`）：x64 官方 245 项／12 个 DLL 对我方 245／12、arm64 官方 237／12 对我方 237／12，有差的 DLL 0 个。
- **T7 的交互会话对照（标签 `t7`；验收器 `--only win97-diff`，夹具同第一批，官方 4.2.0 对 d10，两腿各一次）**。读数脚本是 `scripts/s2b1-t7-read.py`，输出 `run/read-t7-{arm64,x64}-v2.txt`。首版输出（`run/read-t7-*.txt`）作废：脚本有两处读法错——Windows 路径在 macOS 宿主上被 `os.path.join` 用 `/` 拼（造成 4 条「路径不对」的假 BAD），`planScope.planned` 当成 1（实际是整份真机计划的 23，`--only` 只把 `executed` 收到 1）；改后重读。重读后 80 项检查里 BAD 6 条，全部落在下面两点上，其余都过：
  - 核过的事实：跑的是生成的 cmd；哈希三方一致（Get-FileHash、certutil、宿主真值——d10 与官方的四个 sha256 同上两批）；会话 1、Medium、显示模式跑前跑后不变、没有残留进程与靶窗；dry-run 退出 0；`LIVE_EXIT=1`（目录既有 DIFF 与 3 条 packagedNotepad 跳过，两侧一样）；`summary.json` 只计划并执行 win97-diff 一步、静态 5／5；win97 报告 97 对 97 导出。
  - 三个目标导出：`getForegroundRootWindowId`、`activateWindow` 两腿 MATCH（`activateWindow` 在 arm64 腿的 r1 是 DIFF——r1 时激活两侧都失败；x64 腿的 r1 本来就是 MATCH）；`restoreForegroundWindow` 两腿都仍是 DIFF，原因不同：
    - x64：`restore-explorer-from-notepad` 第 #2 步官方与我方都是 false（值相同），记 DIFF 只因目录期望写死「官方返回 true」——期望在官方侧不成立（r1 同一步官方也是 false）。
    - arm64：第 #2 步官方 true（20.5 ms）、我方 false（21.6 ms），第 #3 步读到的前台窗随之不同（官方是资源管理器窗、我方是记事本窗），其余三步两侧相同。
  - 全矩阵：x64 match 78／diff 19（r1 80／17）、用例 DIFF 23（r1 18）；arm64 match 79／diff 18（r1 75／22）、用例 DIFF 20（r1 23）。比 r1 少的 DIFF：arm64 是 `activateApplication`、`activateWindow`、`captureApp`、`ghostBeginActionWithTitle`、`ghostSetRequestSession`（r1 时激活两侧都失败），x64 是 `holdKeyGlobal`、`keyUpGlobal`。比 r1 多出的 DIFF 逐条看过（9 条），都不经过 `restoreForegroundWindow` 的代码路径：
    - 5 条是 `settle-wait(captureMonitorPngAsync)` 步——arm64 的 `clickAtPointAsync`、`holdKeyGlobalAsync` 的 `rejected-during-active-hold`，x64 的 `clickAtPoint`、`keyDownGlobal` 的 `rejected-during-active-hold` 与 `ghostSetRequestSession` 的 `ready-request-and-clear`：两侧在不同时刻截的全屏 PNG 压缩长度相差 476 到 2388 字节（同一用例里另外的 settle 步两侧逐字节相同；`ghostSetRequestSession` 那条只有一个 settle 步），用例自己的断言步全部 MATCH。属截屏稳定判据的时序问题，归 T3／T5。
    - 4 条是 x64 的 `clickAtPoint`、`clickAtPointAsync` 各自的 `pid-hwnd-gated`、`association-non-object-ignored`：两侧都返回 false，目录期望 true——期望在官方侧不成立，归 T4（第二次对照里它们两侧都变成了 true，见下一条）。
- **第二次对照（标签 `t7r`；同一验收器、同一对二进制，两腿各再跑一次）**。读数 `run/read-t7r-{arm64,x64}.txt`：除同样的 6 条 BAD 外都过（哈希、会话、无残留都与 `t7` 相同）。把两次运行里**官方自己**的每一步结果逐项对比（每腿 531 条用例）：
  - arm64：官方的布尔值只有一处变了——`restore-explorer-from-notepad` 第 #2 步，第一次 true、第二次 false；我方两次都是 false。这条用例两次都是 DIFF：第一次是「我方不满足期望」，第二次是「官方自己不满足期望」。全矩阵 match 79／diff 18、用例 DIFF 19（`t7` 是 20）。
  - x64：官方的布尔值变了 4 处——`clickAtPoint`、`clickAtPointAsync` 各自的 `pid-hwnd-gated`、`association-non-object-ignored`，第一次 false、第二次 true；**我方在同样这 4 处同步变化**（第一次都 false、第二次都 true）。`restore-explorer-from-notepad` 两次都是两侧 false。全矩阵 match 78／diff 19、用例 DIFF 20（`t7` 是 23）。
  - 两次运行之间用例状态的其它变化（arm64 3 条、x64 5 条）全部只差在 `settle-wait(captureMonitorPngAsync)` 步的截屏长度上，同上一条。
  - 也就是说，「目录期望在官方侧成立与否」在这台机器上本身随运行变化；x64 那 4 条里我方与官方同起同落。
- **arm64 那一对为什么不一致——诊断（脚本在 `scripts/`，结果在 `run/results/`，都不入库）**：
  - 过程照记：`s2b1-t7-restore-diag.mjs`（标签 `t7d`）首跑等资源管理器窗 20 秒没有等到（开始后 24 秒的状态里那扇窗已在；原因没有查，推测是机器休眠约 7 小时后首次拉起慢），出错路径没有关窗，桌面上留了一扇资源管理器窗；`s2b1-49-cabinet.ps1`（标签 `t7c`）只关显示批处理目录的那一扇（数量 1→0）。第二版（`t7d2`）启动即退（`Get-Process` 在没有记事本时退出码 1），没有开任何东西。第三版起可用。
  - 引擎事实：多步用例是官方把整条序列跑完、我方再从头跑整条（`win-parity-engine.mjs` 的 `sequence()`），不是逐步交错。所以验收器那一对里两侧的可见起点相同：各自先 `activateWindow(A)`、`activateWindow(B)`，再 restore。
  - `s2b1-t7-restore-diag3.mjs`（标签 `t7d3`，arm64；两侧各自完整走序列，own／direct／cross 三种，先后逐轮交替，A 为资源管理器窗与 A、B 都是记事本窗两个变体，4 轮；每个计划前后从外部桌面工具和两个 worker 的 `getForegroundRootWindowId` 三处读前台，三处始终一致）：A 是资源管理器窗时，两侧各 12 次 restore 全部 false；A、B 都是记事本窗时两侧都出现 true（官方 5／12、我方 6／12）。
  - `s2b1-t7-restore-diag4.mjs`（标签 `t7d4`，两腿；按验收器的单条 sequence 消息、带与不带矩阵里此前的调用、对照的分步调用三种，6 轮，第 4 轮起加一个最小化的控制台窗）：结果随「谁先跑」和轮次变，不随侧变——arm64 官方 true 5／18、我方 6／18，先跑的一侧 8／18、后跑的 3／18；x64 官方 9／18、我方 5／18，先跑 9／18、后跑 5／18（计数由脚本从 `diag.jsonl` 重算，手算错过两次，不复用）。按轮次和走法把两侧严格配对：可见起点（前台是 A 还是 B）相同的 23 对里 16 对一致、7 对不一致——官方 true、我方 false 4 条，我方 true、官方 false 3 条。可见起点相同不等于状态相同——先跑的一侧改变了后跑一侧的状态。其中 `seq@3`（先跑的官方 true、后跑的我方 false）与 `seq@6`（反过来）和验收器那一对同形。
  - 原生探针（`s2b1-51-t7-probe.ps1`、`s2b1-52-t7-probe.ps1`，标签 `t7p2`、`t7p3`、`t7p4`；不经任何被测 addon，在全新的 Windows PowerShell 进程里直接调 Win32，逐个调用记返回值、错误码和前台窗口；起点由另一个进程摆好）：
    - 这台虚拟机 `SPI_GETFOREGROUNDLOCKTIMEOUT` 读数是 2147483647（`t7p3`、`t7p4` 的 38 次探针运行里读数相同；仓库里没有脚本或规格设置过这个值，它由谁设的没有查）。后台进程直接调 `SetForegroundWindow` 基本都被拒（返回 FALSE），激活靠挂接前台线程那条路才成立。
    - 进程内逐项相同的调用序列，结果随桌面此前的前台历史不同：`probe-B-full-1` false，紧接着的 `probe-B-full-2` true（两次的进程内日志逐项相同，都包含开头直接调 `SetForegroundWindow(A)` 被拒）。想单独验证「被拒的那次调用」是不是原因的那一组（`after-denied`，及其对照 `after-direct`，各 3 次）没有验证成——那 6 次里 A 当时已经在前台，对 A 的直接调用返回的是 true。具体是哪一项系统状态，没有查明。
    - 起点是「A（资源管理器）在前台」时，官方写法的 restore 18／18 true；「B（记事本）在前台」时 10 次里 9 次 false。false 的状态下 restore 的三种写法（官方写法／完全不挂接／延后解挂）都是 false。
    - 每次开跑前由另一个进程把 A 放到前台（`t7p4`）：三种写法各 8／8 true——**完全不挂接的写法也是 8／8 true**。这个状态下任何 `SetForegroundWindow` 都成功，拿它当判据分不出实现里有没有挂接逻辑。
    - 过程照记：首轮 `t7p`（`s2b1-50-t7-probe.ps1`）在 setup 阶段失败（`[uint[]]` 不是 PowerShell 类型名），收尾关了资源管理器窗、漏了一个记事本进程，由批处理清理脚本结束（清理报告 4；跑前状态里记事本为空）。
- **结论（如实）**：
  - 实现层面：我方 `RestoreForegroundWindow` 与官方是同一套 Win32 调用序列（§18.4 逐行对照；源码级回归 3 条、变异 20／20；d10 两架构现编与 PE 门禁全过）。
  - 活体层面：这台机器上返回值由系统的前台权限状态决定，官方自己在这些状态里 true 的比例是 arm64 10／30、x64 9／18，验收器两次运行里 arm64 那一步一次 true 一次 false。活体对照**既不能证明也不能否定**两侧行为相等；验收器那一对 arm64 的「官方 true、我方 false」归因于起点状态不同，不能归因于实现。
  - `restoreForegroundWindow` 的这条活体用例**没有关闭**：win97 里仍是 DIFF，目录判据「官方返回 true」在这台机器上不稳定。T7 不写成「已对齐」；修复提交保留（它与官方同序列，且去掉了旧实现多出的调用）。
- **待裁定（T4 之前要先定）：依赖系统前台权限状态的活体用例怎么判**。同类的不止这一条（x64 的 4 条点击用例也是「两侧相等但官方不满足目录期望」）。
  - 甲（建议）：判据确定性门。同一条用例先在官方一侧连跑 K 次（K=3）；官方结果不一致就记 SKIPPED（原因写「判据在官方侧不确定」）并计入覆盖缺口，一致时才拿它判我方。通用、便宜、如实；代价是这类用例在这台机器上多数会变成覆盖缺口而不是 MATCH。
  - 乙：做一个 Win32 调用记录垫片——在 worker 进程里挂 IAT，把 `SetForegroundWindow`／`AttachThreadInput`／`GetForegroundWindow`／`GetTickCount64`／`Sleep` 等换成可脚本化的假桌面，对两个 addon 回放同一份脚本、逐调用比对。证据最强；要新编一个注入件，工作量大。
  - 丙：固定起点配方——每侧开跑前由验收器把 A 放到前台。能稳定得到 true／true，但探针证明它对挂接逻辑不敏感（不挂接也过），只能当弱判据。
  - 本块没有改目录：改判据是改验收口径，等裁定。
- **更正（三）的验证**：
  - 复现（虚拟机，Node 24.14.0，`run/host-shorttemp-3.log`）：`TEMP` 指到长名目录的 8.3 短名之后，未改的用例文件（sha256 `87a3d349…`，即第一批提交的那一份）4 条里 3 过 1 败，败在第 313 行第 14 列「域 9 的 broker 入口经联接解析到」，与 CI 同一行同一断言；同一次运行里 `os.tmpdir()` 是短写法、`readlinkSync(联接)` 是长写法。
  - 修复后：短路径 `TEMP` 下 4 条全过（`run/host-shorttemp-4.log`）；常规 `TEMP` 下 4 条全过（`run/host-shorttemp-5.log`）；两份日志里的用例文件 sha256 都是 `e64fd1d0…`（即 `88b010282` 提交的那一份）。
  - macOS（`run/fix3-test-macos.log`）：4 条，3 过、0 败、1 条按设计跳过（真实暂存闭包那条只在 Windows 上跑）。
  - `pnpm typecheck`、`pnpm lint`：见上（`run/gates-4/`，RC=0）。
  - CI 现状：运行 `49567672969`（`a60b965a0`）的 `Win32 addon rebuild + parity (x64)`（作业 `152624283040`）失败，其余 8 个作业成功（`run/ci-a60b965a0-1/`）。按约定没有重跑；更正（三）推送后的 CI 才是 hosted runner 上的实证。
- **独立复核（全新上下文的只读复核员，两轮；结论文件 `run/review-117-t7.json`、`run/review-117-t7-recheck.json`）**：
  - 第一轮（对 `44350aee4` 到改写前的登记提交）：**通过**，没有 blocker／major，5 条 minor。复核员自己反汇编两架构，逐条核了 §18.4 的官方读数，含全部「没有」的全称断言。5 条我逐条自己核过，全部属实，已订正：r1 里 `activateWindow` 只有 arm64 是 DIFF；arm64 那条用例第 #3 步两侧不同；t7d4 的四个计数是手算错的；截屏差值是 476 到 2388 字节且有一条只有一个 settle 步；回归用例对「对 target 的线程挂接」只靠一个写法拦（`75a705bfa` 补断言）。第一轮声明未核：`S2a/stage-d10.log` 的暂存逐字节比对与 PE 门禁的数字（属上一批已验证的口径）。
  - 第二轮（对改写后的登记提交、`75a705bfa` 与新增的第二次对照）：**通过**，1 条 minor——`75a705bfa` 的门禁结果当时还没登记，已补在上面。t7d4 的 8 个计数与第二次对照的全部数字由复核员再独立重算，相符。声明未核：第二次对照的会话环境细节——由我补核：两腿跑前跑后都是会话 1、Medium、显示模式不变，记事本／宿主／node／批处理进程为空，资源管理器窗 0→0，跑的就是登记的 cmd；arm64 跑后留过一个承载夹具窗口的独立 `explorer.exe` 进程，下一次运行前已自行退出。
  - 复核员对归因的独立判断：第二次对照里官方自己在同一用例上翻转，是决定性的新证据；加上静态同序列、t7d4 的双向配对与探针结果，「起点状态不同、不能归因于实现」作为诊断级结论足够，用例仍如实不关闭。
- **没有做的**：远程原生 x64 机器上没有另编（CI 的 x64 作业会从源码现编并过同一套 PE 门禁）；系统前台权限状态具体由哪几项决定没有查明（探针只给出了上面的经验规律）；验收器目录没有改。
