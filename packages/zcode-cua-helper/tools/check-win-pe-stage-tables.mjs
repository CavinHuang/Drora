// PE 门禁的阶段需求表与官方形态常量——从 check-win-pe-baseline.mjs 拆出，内容未改（拆出的原因：那份文件超过
// lint 的 800 行上限，规则不许调高上限绕过）。这里只有数据：各阶段累加的契约字符串、必需 API 与具名 Worker，
// 以及官方 12 DLL、禁用符号等常量；判定逻辑仍在 check-win-pe-baseline.mjs 与 check-win-pe-align.mjs。
// 下面各段注释里的「官方 4.0.0 …实证」是这些表的取证记录：现行对照基线是官方 4.2.0（规格
// specs/win32-cua-4.0.0-native-alignment.md §15），两版在门禁比对的事实面上相同。

export const ARCH_MACHINE = {
  x64: 0x8664,
  arm64: 0xaa64,
};

export const STAGE_ORDER = [
  "w10",
  "w11",
  "w12",
  "w13",
  "w14",
  "w15",
  "w16",
  "w17",
  "strict",
  "align-4.2.0",
];

// 官方 ZCode 4.0.0（x64 + arm64 实证一致）12 个标准 Regular Import DLL（小写规范化）。
export const OFFICIAL_12_DLLS = [
  "kernel32.dll",
  "user32.dll",
  "gdi32.dll",
  "dwmapi.dll",
  "advapi32.dll",
  "shell32.dll",
  "ole32.dll",
  "oleaut32.dll",
  "version.dll",
  "d3d11.dll",
  "api-ms-win-core-winrt-error-l1-1-1.dll",
  "api-ms-win-core-winrt-l1-1-0.dll",
];
export const OFFICIAL_12_DLL_SET = new Set(OFFICIAL_12_DLLS);

export const ALLOWED_WINRT_APIS = new Set([
  "api-ms-win-core-winrt-error-l1-1-1.dll",
  "api-ms-win-core-winrt-l1-1-0.dll",
]);

export const EXPECTED_SHELL32_APIS = ["SHCreateItemFromParsingName", "SHGetPropertyStoreForWindow"];

// w12+ 严禁以任何形式引入 SHGetFileInfo：既查静态/延迟导入名，也查映像内字面量——后者用于阻断
// GetProcAddress(GetModuleHandleW("shell32.dll"), "SHGetFileInfoW") 这种绕过导入表的动态解析。
// 依据：官方 4.0.0 x64/arm64 映像内既无 SHGetFileInfoW/A 导入，也不含该字面量（ASCII/UTF-16 全文扫描实证）；
// 图标链路只走 SHGetPropertyStoreForWindow + SHCreateItemFromParsingName + IShellItemImageFactory::GetImage。
export const FORBIDDEN_SHELL32_SYMBOLS = ["SHGetFileInfoW", "SHGetFileInfoA"];

// w12+（WGC 引入 D3D11/WinRT、Shell 图标引入 COM 之后）严禁链接的库。依据：
//   - dxgi.lib → dxgi.dll：官方 CreateDirect3D11DeviceFromDXGIDevice 实际由 d3d11.dll 导出，IDXGIDevice 经 COM QI 取得，
//     官方 12 DLL 中没有 dxgi.dll；
//   - shcore.lib → shcore.dll：官方仅以 GetModuleHandleW(L"Shcore.dll") 探测，不静态链接（旧系统缺该 DLL 会让模块加载期失败）；
//   - windowsapp.lib → api-ms-win-core-* / windowsapp 一族：WGC 只经 C++/WinRT 头 + RoGetActivationFactory 走 2 个 WinRT api-set；
//   - combase.dll：官方 CoIncrementMTAUsage 经 combase.dll + GetProcAddress 动态取用，不静态导入。
export const FORBIDDEN_W12_DLLS = ["dxgi.dll", "shcore.dll", "windowsapp.dll", "combase.dll"];

// w16+ 严禁残留的宽字面量：W10–W14 过渡期 Ghost 覆盖窗使用的旧窗口类名 L"ZCODE_CUA_CURSOR_OVERLAY"。
// 依据：官方 4.0.0 x64/arm64 映像内该串的 UTF-16LE 字节序列均不存在（ASCII 形式仅作环境变量名
// ZCODE_CUA_CURSOR_OVERLAY 读取），官方覆盖窗类名 / 标题固定为 L"ZcodeGhostCursorOverlay" /
// L"Zcode Ghost Cursor"（蓝图 W16 覆盖缺口项 1）。W14 产物 x64/arm64 映像内该宽字面量均在场（旧桩
// RegisterClassExW + 旧类名），故本条同时是「W14 产物在 --stage=w16 下确定性 FAIL」的判别项之一。
export const FORBIDDEN_W16_UTF16_LITERALS = ["ZCODE_CUA_CURSOR_OVERLAY"];

// 官方 4.0.0 user32 静态导入的剪贴板族（x64/arm64 实证一致，10 项）：W13 多格式快照/恢复与
// WM_RENDERFORMAT 读者核验（GetOpenClipboardWindow → 读者 pid）的最小 API 集，缺任一项即无法对齐官方口径。
export const OFFICIAL_USER32_CLIPBOARD_APIS = [
  "CloseClipboard",
  "EmptyClipboard",
  "EnumClipboardFormats",
  "GetClipboardData",
  "GetClipboardOwner",
  "GetOpenClipboardWindow",
  "IsClipboardFormatAvailable",
  "OpenClipboard",
  "RegisterClipboardFormatW",
  "SetClipboardData",
];

// 各阶段增量必需的契约字符串（随 stage 累加）。ASCII 取自官方 .rdata 字符串池，UTF-16 为官方宽字面量；
// 均为官方 4.0.0 x64/arm64 实证在场，用于阻断「错误码 / 返回键 / 模板拼错」这类还原稿逻辑等价但字面量带错的漂移。
export const STAGE_ASCII_STRINGS = {
  w10: [],
  w11: [],
  // W12：截图 10 错误码中归截图簇的 6 项（其余 invalid_target/too_large/busy/unavailable 与他簇共用）+ 复合截图契约键
  w12: [
    "unsupported",
    "timeout",
    "target_changed",
    "device_lost",
    "encode_failed",
    "capture_failed",
    "invalid_target",
    "too_large",
    "busy",
    "unavailable",
    "captured",
    "gaps",
    "popups",
    "expectedCanonicalBundleId",
    "expectedBounds",
    "owner_bundle_id",
  ],
  // W13：剪贴板 5 态错误码 + ProvidedPaste 错误码/返回字段 + CF_HTML 两段式模板
  w13: [
    "invalid_data",
    "write_failed",
    "pasteboard_changed_during_paste",
    "pasteboard_write_failed",
    "unknown_paste_token",
    "pasteboard_read_timed_out",
    "unsupported_format",
    "worker_error",
    "readsBeforeDispatch",
    "holdMs",
    "readerPid",
    "refusedReads",
    "unverifiedReads",
    "Version:0.9",
    "StartHTML:%010d",
    "EndHTML:%010d",
    "StartFragment:%010d",
    "EndFragment:%010d",
    "<!--StartFragment-->",
    "<!--EndFragment-->",
  ],
  // W15（x64/arm64 官方映像原始字节子串查找均实证在场，2026-12 扫描）：
  //   - windowsOperationScene 动态指标键 9 项（own 仅 3 字符且是 window/owner* 的子串，作为子串门禁无判别力，不单列）；
  //   - clickAtPoint / clickAtPointAsync 第 8 参操作关联证明键 5 项（官方 JS windows-operation-request.ts 改写
  //     args[7] = {host_window_id, host_pid, host_tid, host_start, menu_start, producer_id, mutation_sequence,
  //     external_input_sequence}，后 3 项与场景键共用字面量）；
  //   - typeTextGlobalAsync（TypeTextOutcomeWorker）截断进度 {ok, sent, total} 的 total 键。
  // 明确不加入 competing_input：它是官方 JS windows-operation-association.ts 的拒绝码，官方原生 .node
  // x64/arm64 映像内 ASCII / UTF-16 全文扫描均不存在，加入即必然误判。
  w15: [
    "monitor_ready",
    "mutation_sequence",
    "external_input_sequence",
    "input_monitor_counters",
    "other_injected",
    "unmarked",
    "truncated_tag",
    "root_input",
    "input_roots",
    "host_window_id",
    "host_pid",
    "host_tid",
    "host_start",
    "menu_start",
    "total",
  ],
  // W16（同上口径双端实证在场）：
  //   - 环境变量门控名 ZCODE_CUA_CURSOR_OVERLAY；ghostState 顶层键 4 项与 groups 每组字段 8 项；
  //   - ghostPaletteSelftest 的 palette / samples 与样本键 agent-3，以及调色板十六进制格式 #%02X%02X%02X；
  //   - 覆盖窗建窗失败 stderr 日志格式串（蓝图 W16 覆盖缺口项 1「建窗失败 stderr 日志」）。
  // 明确不加入的环境变量取值 true / on / auto / always：arm64 映像内为连续字面量，x64 映像被编译器折叠成
  // 立即数比较而不存在连续字面量（x64 仅 ZCODE_CUA_CURSOR_OVERLAY 与 default 在场），不满足「双端均在场」；
  // ready / enabled / shown / default / multi 过于泛化（multi 是 multiCursorEnabled 的子串），不作判别项。
  w16: [
    "ZCODE_CUA_CURSOR_OVERLAY",
    "multiCursorEnabled",
    "sessionCount",
    "ripples",
    "displayGeneration",
    "groups",
    "idleAlpha",
    "occlusionAlpha",
    "feedbackAlpha",
    "placed",
    "animating",
    "badgeText",
    "fillHex",
    "palette",
    "agent-3",
    "samples",
    "#%02X%02X%02X",
    "[cua-ghost] CreateWindowExW failed err=%lu virt=%ld,%ld %ldx%ld",
  ],
  w17: [],
  strict: [],
};

// UTF-16LE 宽字面量：[{ s, ci }]，ci=true 表示大小写不敏感匹配（官方 applicationframehost.exe 为小写字面量，
// 实现以 _wcsicmp 比较时大小写不限，但字面量本身必须在场）。
export const STAGE_UTF16_STRINGS = {
  w10: [],
  w11: [],
  // W12 ApplicationIconWorker：ApplicationFrameHost 的 AUMID → shell:AppsFolder\<AUMID> 图标路径
  w12: [{ s: "shell:AppsFolder" }, { s: "applicationframehost.exe", ci: true }],
  // W13 常驻 ProvidedPaste Owner 窗口类名 + CF_HTML 的注册格式名 "HTML Format"
  w13: [{ s: "ZCodeCuaProvidedPasteOwner" }, { s: "HTML Format" }],
  w14: [],
  w15: [],
  // W16 Ghost 覆盖窗：窗口类名 / 窗口标题 / 徽章字体族（官方 x64/arm64 映像内 UTF-16LE 字节序列均实证在场；
  // 字体串在映像里紧邻 ASCII "default" 且落在奇数偏移，按字节序列查找与对齐无关）
  w16: [{ s: "ZcodeGhostCursorOverlay" }, { s: "Zcode Ghost Cursor" }, { s: "Microsoft YaHei UI" }],
  w17: [],
  strict: [],
};

// 官方 4.0.0 ole32.dll 8 项导入中由 CreateFreeThreaded（MTA 帧池线程）伴生的一项；必须落在 ole32.dll 而非其它 DLL。
export const OLE32_FREE_THREADED_API = "CoCreateFreeThreadedMarshaler";

// w16+ Ghost 覆盖窗窗口类注册口径（蓝图 W16 覆盖缺口项 1「使用 RegisterClassW」）：user32.dll 严禁静态导入
// RegisterClassExW。依据：官方 4.0.0 x64/arm64 user32 静态导入（各 85 项）均含 RegisterClassW 且不含
// RegisterClassExW；W14 产物 x64 同时静态导入两者（Ghost 过渡桩 RegisterClassExW(&wc)），故本条在 --stage=w16 下
// 对 W14 产物确定性 FAIL，属预期。
export const USER32_FORBIDDEN_W16_APIS = ["RegisterClassExW"];

// 各阶段增量必需 Win32 Regular Import API（随 stage 累加）。
export const STAGE_APIS = {
  w10: [],
  w11: [
    "ProcessIdToSessionId",
    "GetThreadDesktop",
    "GetUserObjectInformationW",
    "IsValidSid",
    "GetSidSubAuthorityCount",
    "GetSidSubAuthority",
    "GetWindowTextLengthW",
  ],
  w12: [
    "CoCreateFreeThreadedMarshaler",
    "SHCreateItemFromParsingName",
    "SHGetPropertyStoreForWindow",
  ],
  w13: [
    "EnumClipboardFormats",
    "GetClipboardOwner",
    "GetEnhMetaFileBits",
    "SetEnhMetaFileBits",
    "DeleteEnhMetaFile",
  ],
  w14: [
    "EnableWindow",
    "GetMenuBarInfo",
    "IsMenu",
    "WindowFromPoint",
    "AttachThreadInput",
    "GetClassLongPtrW",
  ],
  w15: [
    "SetWindowsHookExW",
    "UnhookWindowsHookEx",
    "CallNextHookEx",
    "SetMessageExtraInfo",
    "PeekMessageW",
    "PostThreadMessageW",
  ],
  w16: [
    "UpdateLayeredWindowIndirect",
    "DwmFlush",
    "CreateDIBSection",
    "CreateFontW",
    "GetGlyphOutlineW",
    "GetTextMetricsW",
    "SetTimer",
    "KillTimer",
    // Ghost 覆盖窗以 RegisterClassW 注册（见 USER32_FORBIDDEN_W16_APIS：RegisterClassExW 严禁静态导入）
    "RegisterClassW",
  ],
  w17: [],
  strict: [],
};

// 各阶段增量必需具名 AsyncWorker 类名字符串（合计 22 个，对齐官方 4.0.0 x64/arm64 实证）。
export const STAGE_WORKERS = {
  w10: [
    "InstalledApplicationsWorker",
    "LaunchApplicationWorker",
    "ProvidedPasteBeginWorker",
    "ProvidedPasteFinishWorker",
    "ProvidedPasteReadWorker",
  ],
  w11: [],
  w12: ["ScreenCaptureWorker", "ScreenCaptureCompositeWorker", "ApplicationIconWorker"],
  w13: ["ClipboardReadWorker", "ClipboardWriteWorker"],
  w14: [
    "PostMessageClickWorker",
    "PostMessageKeyWorker",
    "PostMessageCharWorker",
    "PostMessageScrollWorker",
    "PostMessageDragWorker",
    "ElementValueReadWorker",
    "SetValueReadbackWorker",
    "PatternCallWorker",
    "HitTestInvokeWorker",
    "AccelInvokeWorker",
  ],
  w15: ["WinBoolWorker", "TypeTextOutcomeWorker"],
  w16: [],
  w17: [],
  strict: [],
};
