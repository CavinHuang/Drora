#!/usr/bin/env node
/**
 * Windows CUA 原生插件（ax_native_win.node / ax_native.node）PE32+ 静态基线门禁。
 *
 * 零外部依赖，纯 Node.js 解析 PE32+ 头、节表、Regular Import Table、Delay Import Table
 * 与嵌入式 ASCII 字符串，按里程碑阶段（w10..w17 / strict）验证：
 *   1. PE Machine 精确匹配（x64=0x8664, arm64=0xaa64）；
 *   2. 零非 WinRT api-ms-win-core-* 静态导入，零 shcore.dll 导入；
 *   3. dwmapi.dll 禁止静态导入 DwmGetWindowAttribute（仅允许 DwmFlush）；
 *   4. Delay Import 仅允许 node.exe（w11+ 须含 napi_add_env_cleanup_hook）；
 *   5. 各阶段（w10..w17 / strict）必需 Win32 API、SHELL32.dll 2-import 约束、
 *      22 个具名 AsyncWorker 字符串与 36 条参数校验 expects 文案；
 *   6. w12+：SHELL32.dll 静态导入数严格 === 2 且映像内不得出现 SHGetFileInfo（含 GetProcAddress
 *      动态解析用的字面量）、ole32.dll 必含 CoCreateFreeThreadedMarshaler、严禁链接
 *      dxgi/shcore/windowsapp/combase、截图 10 错误码与复合截图契约键在场；
 *   7. w13+：官方 user32 剪贴板族 10 项在场、ProvidedPaste Owner 窗口类名与 CF_HTML 模板、
 *      剪贴板 5 态错误码与 awaitRead 返回字段字符串在场；
 *   8. w15+：LL 钩子 6 项 Win32 API、WinBoolWorker / TypeTextOutcomeWorker 与 windowsOperationScene 动态指标键、
 *      clickAtPoint(Async) 第 8 参操作关联证明键、typeTextGlobalAsync 截断进度键在场；
 *   9. w16+：Ghost 9 项 Win32 API（RegisterClassW 替代 RegisterClassExW）、dwmapi.dll 严格仅 DwmFlush、
 *      Regular Import 精确 12 DLL、36 条 expects、Ghost 状态机键 / 调色板自检键 / 建窗失败日志格式与
 *      L"ZcodeGhostCursorOverlay" / L"Zcode Ghost Cursor" / L"Microsoft YaHei UI" 三条宽字面量在场，
 *      且不得残留过渡期旧类名宽字面量 L"ZCODE_CUA_CURSOR_OVERLAY"。
 *
 * 用法：
 *   node packages/zcode-cua-helper/tools/check-win-pe-baseline.mjs \
 *     --addon <path> --arch x64|arm64 [--stage w10..w17|strict] [--official <path>] [--json]
 *   --arch 缺省（且未设 WIN_ADDON_ARCH）按 x64 解析：arm64 产物必须显式传 --arch arm64，否则 pe.machine 项必败
 *   （CI 矩阵步骤须保留 --arch ${{ matrix.arch }}）。
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import {
  OFFICIAL_36_EXPECTS,
  evaluateAlign400Checks,
  parseExportAndSectionMetrics,
  parsePeCliArgs,
} from "./check-win-pe-align.mjs";
import {
  contractView,
  defaultContractPath,
  loadContract,
  verifyContractAgainstBinary,
} from "./check-win-pe-contract.mjs";
import { runPeBaselineSelfTest } from "./check-win-pe-selftest.mjs";
import { printSelfTest } from "./selftest-harness.mjs";

const ARCH_MACHINE = {
  x64: 0x8664,
  arm64: 0xaa64,
};

const STAGE_ORDER = ["w10", "w11", "w12", "w13", "w14", "w15", "w16", "w17", "strict", "align-4.0.0"];

// 官方 ZCode 4.0.0（x64 + arm64 实证一致）12 个标准 Regular Import DLL（小写规范化）。
const OFFICIAL_12_DLLS = [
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
const OFFICIAL_12_DLL_SET = new Set(OFFICIAL_12_DLLS);

const ALLOWED_WINRT_APIS = new Set([
  "api-ms-win-core-winrt-error-l1-1-1.dll",
  "api-ms-win-core-winrt-l1-1-0.dll",
]);

const EXPECTED_SHELL32_APIS = ["SHCreateItemFromParsingName", "SHGetPropertyStoreForWindow"];

// w12+ 严禁以任何形式引入 SHGetFileInfo：既查静态/延迟导入名，也查映像内字面量——后者用于阻断
// GetProcAddress(GetModuleHandleW("shell32.dll"), "SHGetFileInfoW") 这种绕过导入表的动态解析。
// 依据：官方 4.0.0 x64/arm64 映像内既无 SHGetFileInfoW/A 导入，也不含该字面量（ASCII/UTF-16 全文扫描实证）；
// 图标链路只走 SHGetPropertyStoreForWindow + SHCreateItemFromParsingName + IShellItemImageFactory::GetImage。
const FORBIDDEN_SHELL32_SYMBOLS = ["SHGetFileInfoW", "SHGetFileInfoA"];

// w12+（WGC 引入 D3D11/WinRT、Shell 图标引入 COM 之后）严禁链接的库。依据：
//   - dxgi.lib → dxgi.dll：官方 CreateDirect3D11DeviceFromDXGIDevice 实际由 d3d11.dll 导出，IDXGIDevice 经 COM QI 取得，
//     官方 12 DLL 中没有 dxgi.dll；
//   - shcore.lib → shcore.dll：官方仅以 GetModuleHandleW(L"Shcore.dll") 探测，不静态链接（旧系统缺该 DLL 会让模块加载期失败）；
//   - windowsapp.lib → api-ms-win-core-* / windowsapp 一族：WGC 只经 C++/WinRT 头 + RoGetActivationFactory 走 2 个 WinRT api-set；
//   - combase.dll：官方 CoIncrementMTAUsage 经 combase.dll + GetProcAddress 动态取用，不静态导入。
const FORBIDDEN_W12_DLLS = ["dxgi.dll", "shcore.dll", "windowsapp.dll", "combase.dll"];

// w16+ 严禁残留的宽字面量：W10–W14 过渡期 Ghost 覆盖窗使用的旧窗口类名 L"ZCODE_CUA_CURSOR_OVERLAY"。
// 依据：官方 4.0.0 x64/arm64 映像内该串的 UTF-16LE 字节序列均不存在（ASCII 形式仅作环境变量名
// ZCODE_CUA_CURSOR_OVERLAY 读取），官方覆盖窗类名 / 标题固定为 L"ZcodeGhostCursorOverlay" /
// L"Zcode Ghost Cursor"（蓝图 W16 覆盖缺口项 1）。W14 产物 x64/arm64 映像内该宽字面量均在场（旧桩
// RegisterClassExW + 旧类名），故本条同时是「W14 产物在 --stage=w16 下确定性 FAIL」的判别项之一。
const FORBIDDEN_W16_UTF16_LITERALS = ["ZCODE_CUA_CURSOR_OVERLAY"];

// 官方 4.0.0 user32 静态导入的剪贴板族（x64/arm64 实证一致，10 项）：W13 多格式快照/恢复与
// WM_RENDERFORMAT 读者核验（GetOpenClipboardWindow → 读者 pid）的最小 API 集，缺任一项即无法对齐官方口径。
const OFFICIAL_USER32_CLIPBOARD_APIS = [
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
const STAGE_ASCII_STRINGS = {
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
const STAGE_UTF16_STRINGS = {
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
const OLE32_FREE_THREADED_API = "CoCreateFreeThreadedMarshaler";

// w16+ Ghost 覆盖窗窗口类注册口径（蓝图 W16 覆盖缺口项 1「使用 RegisterClassW」）：user32.dll 严禁静态导入
// RegisterClassExW。依据：官方 4.0.0 x64/arm64 user32 静态导入（各 85 项）均含 RegisterClassW 且不含
// RegisterClassExW；W14 产物 x64 同时静态导入两者（Ghost 过渡桩 RegisterClassExW(&wc)），故本条在 --stage=w16 下
// 对 W14 产物确定性 FAIL，属预期。
const USER32_FORBIDDEN_W16_APIS = ["RegisterClassExW"];

// 各阶段增量必需 Win32 Regular Import API（随 stage 累加）。
const STAGE_APIS = {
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
const STAGE_WORKERS = {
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

// 官方 ZCode 4.0.0 全部 36 条参数校验 TypeError expects 文案（从官方二进制实证提取）。
// OFFICIAL_36_EXPECTS 已抽至 ./check-win-pe-align.mjs 统一维护。

function parseArgs(argv) {
  return parsePeCliArgs(argv);
}

const packageRoot = path.resolve(path.dirname(import.meta.filename), "..");

// 读 NUL 结尾的 ASCII 串。偏移解析不出来、或到缓冲末尾都没有终止符时抛错，不返回空串：
// 静默返回 "" 会让坏掉的导入名 / 导出名以空名字混进集合，比对时表现为「凭空少一项」而门禁照常通过。
function readCString(buf, offset, what = "字符串") {
  if (offset === null || offset === undefined || offset < 0 || offset >= buf.length) {
    throw new Error(`${what}的文件偏移越界：${offset}`);
  }
  const end = buf.indexOf(0, offset);
  if (end === -1) throw new Error(`${what}在缓冲末尾前没有终止符（@${offset}）`);
  return buf.subarray(offset, end).toString("ascii");
}

// RVA → 文件偏移。只认有原始数据的范围：落在节区「仅虚拟」尾部（virtualSize > rawSize）的 RVA 在文件里
// 没有对应字节，必须返回 null 让调用方拒绝，不能算出一个越过原始数据末尾的偏移继续读。
function rvaToOffset(sections, rva) {
  for (const sec of sections) {
    if (rva >= sec.virtualAddress && rva < sec.virtualAddress + sec.rawSize) {
      return sec.rawPointer + (rva - sec.virtualAddress);
    }
  }
  return null;
}

function readImportThunkNames(buf, sections, thunkRva, what) {
  const funcs = [];
  if (!thunkRva) return funcs;
  let off = rvaToOffset(sections, thunkRva);
  if (off === null) throw new Error(`${what}的 thunk RVA 0x${thunkRva.toString(16)} 不落在任何节区的原始数据内`);
  // 遍历上限 = 该 thunk 所在节的原始数据末尾：找不到终止项就抛错，不越界把后续字节读成函数名。
  const sec = sections.find(
    (s) => thunkRva >= s.virtualAddress && thunkRva < s.virtualAddress + s.rawSize,
  );
  const limit = Math.min(buf.length, sec.rawPointer + sec.rawSize);
  while (off + 8 <= limit) {
    const val = buf.readBigUInt64LE(off);
    if (val === 0n) return funcs;
    // PE32+ IMAGE_ORDINAL_FLAG64 = 1n << 63n
    if ((val & 0x8000000000000000n) !== 0n) {
      funcs.push(`ORD#${Number(val & 0xffffn)}`);
    } else {
      const nameRva = Number(val & 0x7fffffffn);
      const nameOff = rvaToOffset(sections, nameRva);
      if (nameOff === null) throw new Error(`${what}的函数名 RVA 0x${nameRva.toString(16)} 不落在任何节区的原始数据内`);
      funcs.push(readCString(buf, nameOff + 2, `${what}函数名`));
    }
    off += 8;
  }
  throw new Error(`${what}的 thunk 表在节区原始数据末尾前没有终止项`);
}

function parseImportTable(buf, sections, dir, isDelay) {
  const imports = new Map();
  const kind = isDelay ? "延迟导入表" : "导入表";
  if (!dir.rva) return imports;
  if (!dir.size) throw new Error(`${kind}目录大小为 0`);
  const tableOff = rvaToOffset(sections, dir.rva);
  if (tableOff === null) throw new Error(`${kind}目录 RVA 不落在任何节区的原始数据内`);
  const entrySize = isDelay ? 32 : 20;
  // 遍历上限 = 目录大小：目录内没有全零终止项就抛错，不再一路读到文件末尾。
  const limit = Math.min(buf.length, tableOff + dir.size);
  let off = tableOff;
  for (;;) {
    if (off + entrySize > limit) throw new Error(`${kind}在目录大小（${dir.size} B）内没有终止项`);
    let nameRva;
    let thunkRva;
    if (isDelay) {
      // ImgDelayDescr: grAttrs(0), rvaDLLName(4), rvaHmod(8), rvaIAT(12), rvaINT(16)
      nameRva = buf.readUInt32LE(off + 4);
      if (nameRva === 0) break;
      const grAttrs = buf.readUInt32LE(off);
      // 字段是 RVA 还是旧式 VA 由 grAttrs 的 dlattrRva 位（bit 0）决定。未置位时按 RVA 读会得到一组
      // 看似合法的错值（盘点记录的 pediff.py 延迟导入偏移 bug 即此类），所以不猜、直接拒绝。
      if ((grAttrs & 1) === 0) {
        throw new Error(`${kind}描述符 grAttrs=0x${grAttrs.toString(16)} 未置 dlattrRva 位（旧式 VA 形态，不支持）`);
      }
      const rvaIat = buf.readUInt32LE(off + 12);
      const rvaInt = buf.readUInt32LE(off + 16);
      thunkRva = rvaInt || rvaIat;
    } else {
      // IMAGE_IMPORT_DESCRIPTOR: OriginalFirstThunk(0), Name(12), FirstThunk(16)
      const origFirstThunk = buf.readUInt32LE(off);
      nameRva = buf.readUInt32LE(off + 12);
      if (nameRva === 0) break;
      const firstThunk = buf.readUInt32LE(off + 16);
      thunkRva = origFirstThunk || firstThunk;
    }
    const dllName = readCString(buf, rvaToOffset(sections, nameRva), `${kind} DLL 名`);
    const funcs = readImportThunkNames(buf, sections, thunkRva, `${kind} ${dllName}`);
    const key = dllName.toLowerCase();
    const existing = imports.get(key);
    if (existing) {
      for (const fn of funcs) existing.funcs.add(fn);
    } else {
      imports.set(key, { name: dllName, funcs: new Set(funcs) });
    }
    off += entrySize;
  }
  return imports;
}

export function parsePe32Plus(filePathOrMem) {
  const isMem = typeof filePathOrMem === "object" && filePathOrMem !== null && Buffer.isBuffer(filePathOrMem.buf);
  const filePath = isMem ? filePathOrMem.filePath : filePathOrMem;
  const buf = isMem ? filePathOrMem.buf : fs.readFileSync(filePath);
  const sha256 = crypto.createHash("sha256").update(buf).digest("hex");
  if (buf.length < 0x40 || buf.readUInt16LE(0) !== 0x5a4d) {
    throw new Error(`非法 PE 文件（缺少 MZ 头）: ${filePath}`);
  }
  const peOffset = buf.readUInt32LE(0x3c);
  if (peOffset + 24 > buf.length || buf.readUInt32LE(peOffset) !== 0x00004550) {
    throw new Error(`非法 PE 文件（缺少 PE\\0\\0 签名）: ${filePath}`);
  }
  const machine = buf.readUInt16LE(peOffset + 4);
  const numSections = buf.readUInt16LE(peOffset + 6);
  const optHeaderSize = buf.readUInt16LE(peOffset + 20);
  const optOffset = peOffset + 24;
  if (optOffset + optHeaderSize > buf.length) {
    throw new Error(`PE Optional Header 越界: ${filePath}`);
  }
  const optMagic = buf.readUInt16LE(optOffset);
  if (optMagic !== 0x20b) {
    throw new Error(`仅支持 PE32+（Magic=0x20b），实际=0x${optMagic.toString(16)}: ${filePath}`);
  }

  const numRvaAndSizes = buf.readUInt32LE(optOffset + 108);
  const dataDirOffset = optOffset + 112;
  const getDataDir = (index) => {
    if (index >= numRvaAndSizes) return { rva: 0, size: 0 };
    const o = dataDirOffset + index * 8;
    if (o + 8 > optOffset + optHeaderSize) return { rva: 0, size: 0 };
    return { rva: buf.readUInt32LE(o), size: buf.readUInt32LE(o + 4) };
  };

  const exportDir = getDataDir(0);
  const importDir = getDataDir(1);
  const securityDir = getDataDir(4);
  const delayImportDir = getDataDir(13);

  const secTableOffset = optOffset + optHeaderSize;
  const sections = [];
  const sectionList = [];
  for (let i = 0; i < numSections; i += 1) {
    const so = secTableOffset + i * 40;
    if (so + 40 > buf.length) break;
    const name = buf.subarray(so, so + 8).toString("ascii").replace(/\0+$/u, "");
    const virtualSize = buf.readUInt32LE(so + 8);
    const virtualAddress = buf.readUInt32LE(so + 12);
    const rawSize = buf.readUInt32LE(so + 16);
    const rawPointer = buf.readUInt32LE(so + 20);
    sections.push({
      virtualAddress,
      span: Math.max(virtualSize, rawSize),
      rawSize,
      rawPointer,
    });
    sectionList.push({
      name,
      virtualSize,
      virtualAddress,
      rawSize,
      rawPointer,
      characteristics: buf.readUInt32LE(so + 36),
    });
  }

  const { exportInfo, exportDirSize, authenticode, sectionMetrics, sections: sectionBaseline } =
    parseExportAndSectionMetrics({
      buf,
      machine,
      sections,
      sectionList,
      exportDir,
      securityDir,
      optOffset,
      dataDirOffset,
      rvaToOffset,
      readCString,
    });

  const regularImports = parseImportTable(buf, sections, importDir, false);
  const delayImports = parseImportTable(buf, sections, delayImportDir, true);

  // 扫描所有可打印 ASCII 串中的具名 *Worker 与 expects 文案（静态符号证据）。
  const ascii = buf.toString("latin1");
  const workers = new Set();
  for (const m of ascii.matchAll(/\b([A-Z][A-Za-z0-9_]+Worker)\b/g)) {
    workers.add(m[1]);
  }
  const expectsPresent = new Set();
  for (const exp of OFFICIAL_36_EXPECTS) {
    if (ascii.includes(exp)) expectsPresent.add(exp);
  }

  // 各阶段契约字符串在场性：ASCII 在 latin1 全文内查找（与字节对齐无关）；UTF-16LE 先做精确字节序列查找，
  // 标记 ci（大小写不敏感）的条目再按偏移 0/1 两种对齐解码后小写比对——宽字面量在映像里不保证 2 字节对齐。
  const contractAscii = new Set();
  for (const list of Object.values(STAGE_ASCII_STRINGS)) {
    for (const s of list) {
      if (ascii.includes(s)) contractAscii.add(s);
    }
  }
  const contractUtf16 = new Set();
  for (const list of Object.values(STAGE_UTF16_STRINGS)) {
    for (const { s, ci } of list) {
      if (buf.includes(Buffer.from(s, "utf16le"))) {
        contractUtf16.add(s);
      } else if (ci) {
        const needle = s.toLowerCase();
        for (const off of [0, 1]) {
          if (buf.toString("utf16le", off).toLowerCase().includes(needle)) {
            contractUtf16.add(s);
            break;
          }
        }
      }
    }
  }

  // SHGetFileInfo 字面量（ASCII + UTF-16）：既覆盖导入名，也覆盖 GetProcAddress 动态解析用的字符串
  const shell32ForbiddenHits = FORBIDDEN_SHELL32_SYMBOLS.filter(
    (sym) => ascii.includes(sym) || buf.includes(Buffer.from(sym, "utf16le")),
  );

  // w16+ 严禁残留的过渡期旧窗口类名宽字面量（见 FORBIDDEN_W16_UTF16_LITERALS；按 UTF-16LE 字节序列查找，与对齐无关）
  const forbiddenW16Utf16Hits = FORBIDDEN_W16_UTF16_LITERALS.filter((s) =>
    buf.includes(Buffer.from(s, "utf16le")),
  );

  const allRegularApis = new Set();
  for (const entry of regularImports.values()) {
    for (const fn of entry.funcs) allRegularApis.add(fn);
  }

  const allDelayApis = new Set();
  for (const entry of delayImports.values()) {
    for (const fn of entry.funcs) allDelayApis.add(fn);
  }

  return {
    filePath,
    sha256,
    size: buf.length,
    machine,
    exportInfo,
    exportDirSize,
    authenticode,
    sectionMetrics,
    sections: sectionBaseline,
    regularImports,
    delayImports,
    allRegularApis,
    allDelayApis,
    workers,
    expectsPresent,
    contractAscii,
    contractUtf16,
    shell32ForbiddenHits,
    forbiddenW16Utf16Hits,
  };
}

function collectCumulative(table, stageIndex) {
  const out = [];
  for (let i = 0; i <= stageIndex; i += 1) {
    const items = table[STAGE_ORDER[i]] ?? [];
    for (const item of items) out.push(item);
  }
  return out;
}

// officialPe          ：--official 官方二进制的解析结果（最强参照）。
// officialContract    ：官方参照契约（--official-contract，或仓内缺省的 official-4.0.0-win-<arch>.contract.json）。
// 两者同时存在时必须互相一致（事实逐字段相等，且二进制就是契约登记的那份官方件）；
// 只有契约时以契约为参照做同一套逐项比对；都没有时 align-4.0.0 只做结构自检（检查 id 带 -self 后缀）。
export function evaluatePeBaseline({
  pe,
  arch,
  stage,
  officialPe,
  officialContract = null,
  requireSigned = false,
}) {
  const stageIdx = STAGE_ORDER.indexOf(stage);
  if (stageIdx < 0) {
    throw new Error(`不支持的 stage: ${stage}（允许 ${STAGE_ORDER.join("|")}）`);
  }
  const expectedMachine = ARCH_MACHINE[arch];
  if (!expectedMachine) {
    throw new Error(`不支持的 arch: ${arch}（允许 x64|arm64）`);
  }

  const checks = [];
  const record = (id, pass, detail) => {
    checks.push({ id, pass, detail });
  };

  // 1. PE Machine 精确匹配。失配时点名实际架构并提示 --arch 缺省口径（复核意见 #2：arm64 产物漏传 --arch arm64 时只败在这一项，
  //    其余 22 项照常通过，容易误判成「只差一点」；实际是整份检查都按错误的架构期望在跑）
  const actualArch = Object.entries(ARCH_MACHINE).find(([, machine]) => machine === pe.machine)?.[0] ?? "unknown";
  const machineOk = pe.machine === expectedMachine;
  record(
    "pe.machine",
    machineOk,
    `expected=0x${expectedMachine.toString(16)} (${arch}), actual=0x${pe.machine.toString(16)}${machineOk ? "" : ` (${actualArch})`}${
      machineOk ? "" : "；--arch 缺省按 x64 解析，arm64 产物必须显式传 --arch arm64"
    }`,
  );

  // 2. 非 WinRT api-ms-win-core-* 导入数为 0
  const regularDllKeys = [...pe.regularImports.keys()];
  const disallowedApiSets = regularDllKeys
    .filter((d) => d.startsWith("api-ms-win-core-") && !ALLOWED_WINRT_APIS.has(d))
    .sort();
  record(
    "pe.no-non-winrt-api-sets",
    disallowedApiSets.length === 0,
    disallowedApiSets.length === 0
      ? "0 non-WinRT api-ms-win-core-* imports"
      : `found ${disallowedApiSets.length}: ${disallowedApiSets.slice(0, 6).join(", ")}`,
  );

  // 3. 严禁静态导入 shcore.dll
  const hasShcore = pe.regularImports.has("shcore.dll") || pe.delayImports.has("shcore.dll");
  record(
    "pe.no-shcore",
    !hasShcore,
    hasShcore ? "found static/delay import of shcore.dll" : "shcore.dll absent",
  );

  // 4. dwmapi.dll 禁止静态导入 DwmGetWindowAttribute（仅允许 DwmFlush）
  const dwmapiEntry = pe.regularImports.get("dwmapi.dll");
  const dwmapiFuncs = dwmapiEntry ? [...dwmapiEntry.funcs].sort() : [];
  const dwmapiBad = dwmapiFuncs.filter((fn) => fn !== "DwmFlush");
  const requireDwmFlush = stageIdx >= STAGE_ORDER.indexOf("w16");
  const dwmapiOk =
    dwmapiBad.length === 0 && (!requireDwmFlush || dwmapiFuncs.includes("DwmFlush"));
  record(
    "pe.dwmapi-only-dwmflush",
    dwmapiOk,
    dwmapiFuncs.length === 0
      ? requireDwmFlush
        ? "dwmapi.dll missing (expected DwmFlush)"
        : "dwmapi.dll not linked yet (0 disallowed imports)"
      : `dwmapi.dll imports=[${dwmapiFuncs.join(", ")}]`,
  );

  // 5. Delay Import 仅允许 node.exe
  const delayDllKeys = [...pe.delayImports.keys()].sort();
  const delayOnlyNode = delayDllKeys.length === 1 && delayDllKeys[0] === "node.exe";
  record(
    "pe.delay-import-only-node",
    delayOnlyNode,
    `delayImports=[${delayDllKeys.join(", ")}]`,
  );

  // 6. Regular Import DLL 集合约束：所有阶段均不得超出官方 12 DLL；w16+/strict 要求精确等于官方 12 DLL
  const extraDlls = regularDllKeys.filter((d) => !OFFICIAL_12_DLL_SET.has(d)).sort();
  const missingDlls = OFFICIAL_12_DLLS.filter((d) => !pe.regularImports.has(d)).sort();
  const requireExact12 = stageIdx >= STAGE_ORDER.indexOf("w16");
  record(
    requireExact12 ? "pe.exact-12-dlls" : "pe.subset-of-12-dlls",
    extraDlls.length === 0 && (!requireExact12 || missingDlls.length === 0),
    `count=${regularDllKeys.length}, extra=[${extraDlls.join(", ")}], missing=[${missingDlls.join(", ")}]`,
  );

  // 7. w11+ 校验 delay-import node.exe 含 napi_add_env_cleanup_hook
  if (stageIdx >= STAGE_ORDER.indexOf("w11")) {
    const nodeDelay = pe.delayImports.get("node.exe");
    const hasCleanup = Boolean(nodeDelay && nodeDelay.funcs.has("napi_add_env_cleanup_hook"));
    record(
      "pe.node-env-cleanup-hook",
      hasCleanup,
      hasCleanup ? "napi_add_env_cleanup_hook present" : "napi_add_env_cleanup_hook missing",
    );
  }

  // 7b. w11+ 校验 user32 静态导入的 DPI 口径与官方 4.0.0（x64/arm64 实证一致）吻合（蓝图 W11 InitModule ①）：
  //     - SetProcessDPIAware 必须静态导入：它是 SetProcessDpiAwarenessContext 不可用时的进程级回退；
  //     - SetProcessDpiAwarenessContext 严禁静态导入：官方经 GetModuleHandleW(user32) + GetProcAddress 动态取用，
  //       静态链接会让缺少该 API 的旧系统在模块加载期直接失败。
  //     依据：官方 x64/arm64 user32 静态导入 DPI 族均为
  //     {AreDpiAwarenessContextsEqual, GetAwarenessFromDpiAwarenessContext, GetThreadDpiAwarenessContext,
  //      SetProcessDPIAware, SetThreadDpiAwarenessContext}（85 项中的 5 项）。
  //     注意：W10 产物静态导入 SetProcessDpiAwarenessContext 且无 SetProcessDPIAware，在 --stage w11 下必然 FAIL，
  //     属预期——该门禁用于 W11 落地后的产物。
  if (stageIdx >= STAGE_ORDER.indexOf("w11")) {
    const user32 = pe.regularImports.get("user32.dll");
    const user32Funcs = user32 ? user32.funcs : new Set();
    const dpiFamily = [...user32Funcs].filter((fn) => /dpi/i.test(fn)).sort();
    const hasSetProcessDpiAware = user32Funcs.has("SetProcessDPIAware");
    const hasStaticAwarenessContext = user32Funcs.has("SetProcessDpiAwarenessContext");
    record(
      "pe.user32-dpi-static-imports",
      hasSetProcessDpiAware && !hasStaticAwarenessContext,
      `user32 DPI static imports=[${dpiFamily.join(", ")}]; SetProcessDPIAware=${hasSetProcessDpiAware ? "present" : "missing"}, SetProcessDpiAwarenessContext=${hasStaticAwarenessContext ? "FORBIDDEN static import" : "absent (dynamic via GetProcAddress)"}`,
    );
  }

  // 8. w12+ 校验 SHELL32.dll 严格仅 2 项（蓝图 W12 静态门禁；12-DLL 洁净度硬红线）。
  //    拆成三条独立成因，避免「数量对但成员错」「成员对但多导入了 SHGetFileInfoW」「静态导入干净却用 GetProcAddress 动态解析」
  //    三类漂移被一条合并判定吞掉：
  //    8a. 导入数严格 === 2；8b. 成员集合精确等于官方 2 项；8c. 映像内无 SHGetFileInfo 字面量（导入名与动态解析串一并阻断）。
  if (stageIdx >= STAGE_ORDER.indexOf("w12")) {
    const shell32 = pe.regularImports.get("shell32.dll");
    const actualShell32 = shell32 ? [...shell32.funcs].sort() : [];
    const expectedShell32 = [...EXPECTED_SHELL32_APIS].sort();
    record(
      "pe.shell32-import-count-2",
      actualShell32.length === 2,
      `SHELL32.dll import count=${actualShell32.length} (required === 2): [${actualShell32.join(", ")}]`,
    );
    record(
      "pe.shell32-exact-2-apis",
      actualShell32.length === expectedShell32.length &&
        actualShell32.every((fn, idx) => fn === expectedShell32[idx]),
      `actual=[${actualShell32.join(", ")}], expected=[${expectedShell32.join(", ")}]`,
    );
    record(
      "pe.no-shgetfileinfo",
      pe.shell32ForbiddenHits.length === 0,
      pe.shell32ForbiddenHits.length === 0
        ? "no SHGetFileInfoW/A import or literal in image"
        : `FORBIDDEN SHGetFileInfo literal(s) in image: ${pe.shell32ForbiddenHits.join(", ")}`,
    );

    // 8d. CreateFreeThreaded 帧池线程的 MTA 封送拆组必须由 ole32.dll 的 CoCreateFreeThreadedMarshaler 伴生
    //     （官方 ole32.dll 8 项导入之一；required-apis 只校验「任一 DLL」，这里钉死落在 ole32.dll）。
    const ole32 = pe.regularImports.get("ole32.dll");
    const hasFreeThreadedMarshaler = Boolean(ole32 && ole32.funcs.has(OLE32_FREE_THREADED_API));
    record(
      "pe.ole32-free-threaded-marshaler",
      hasFreeThreadedMarshaler,
      hasFreeThreadedMarshaler
        ? `ole32.dll imports ${OLE32_FREE_THREADED_API}`
        : `ole32.dll missing ${OLE32_FREE_THREADED_API} (imports=[${ole32 ? [...ole32.funcs].sort().join(", ") : ""}])`,
    );

    // 8e. 严禁链接 dxgi.lib / shcore.lib / windowsapp.lib / combase（WGC 与 Shell 图标引入 COM 之后的越界依赖）
    const forbiddenHits = FORBIDDEN_W12_DLLS.filter(
      (d) => pe.regularImports.has(d) || pe.delayImports.has(d),
    );
    record(
      "pe.no-forbidden-w12-dlls",
      forbiddenHits.length === 0,
      forbiddenHits.length === 0
        ? `none of [${FORBIDDEN_W12_DLLS.join(", ")}] imported`
        : `FORBIDDEN import(s): ${forbiddenHits.join(", ")}`,
    );
  }

  // 8f. w13+ 官方 user32 剪贴板族 10 项必须全部在场（多格式快照/恢复 + WM_RENDERFORMAT 读者核验的最小 API 集）
  if (stageIdx >= STAGE_ORDER.indexOf("w13")) {
    const user32Clip = pe.regularImports.get("user32.dll");
    const user32ClipFuncs = user32Clip ? user32Clip.funcs : new Set();
    const missingClip = OFFICIAL_USER32_CLIPBOARD_APIS.filter((fn) => !user32ClipFuncs.has(fn));
    record(
      "pe.user32-clipboard-family",
      missingClip.length === 0,
      missingClip.length === 0
        ? `${OFFICIAL_USER32_CLIPBOARD_APIS.length}/${OFFICIAL_USER32_CLIPBOARD_APIS.length} user32 clipboard APIs present`
        : `missing ${missingClip.length}/${OFFICIAL_USER32_CLIPBOARD_APIS.length}: ${missingClip.join(", ")}`,
    );
  }

  // 8h. w16+ Ghost 覆盖窗口径（蓝图 W16 覆盖缺口项 1）：
  //     a. user32.dll 严禁静态导入 RegisterClassExW（官方双架构均以 RegisterClassW 注册覆盖窗类）；
  //     b. 映像内不得残留过渡期旧窗口类名宽字面量 L"ZCODE_CUA_CURSOR_OVERLAY"（官方双架构映像内均不存在）。
  if (stageIdx >= STAGE_ORDER.indexOf("w16")) {
    const user32Ghost = pe.regularImports.get("user32.dll");
    const user32GhostFuncs = user32Ghost ? user32Ghost.funcs : new Set();
    const classExHits = USER32_FORBIDDEN_W16_APIS.filter((fn) => user32GhostFuncs.has(fn));
    record(
      "pe.user32-registerclassw-not-exw",
      classExHits.length === 0,
      classExHits.length === 0
        ? "user32.dll does not statically import RegisterClassExW"
        : `FORBIDDEN static import(s): ${classExHits.join(", ")}`,
    );
    record(
      "pe.no-retired-ghost-class-literal",
      pe.forbiddenW16Utf16Hits.length === 0,
      pe.forbiddenW16Utf16Hits.length === 0
        ? "no retired ghost class literal in image"
        : `FORBIDDEN UTF-16 literal(s) in image: ${pe.forbiddenW16Utf16Hits.join(", ")}`,
    );
  }

  // 8g. 各阶段契约字符串（截图 10 错误码 / 复合截图键 / 剪贴板 5 态 / ProvidedPaste 字段 / CF_HTML 模板 / Owner 窗口类名）
  const requiredAsciiStrings = collectCumulative(STAGE_ASCII_STRINGS, stageIdx);
  if (requiredAsciiStrings.length > 0) {
    const missingStrings = requiredAsciiStrings.filter((s) => !pe.contractAscii.has(s));
    record(
      `stage.${stage}.contract-ascii-strings`,
      missingStrings.length === 0,
      missingStrings.length === 0
        ? `${requiredAsciiStrings.length}/${requiredAsciiStrings.length} contract strings present`
        : `missing ${missingStrings.length}/${requiredAsciiStrings.length}: ${missingStrings.join(" | ")}`,
    );
  }
  const requiredUtf16Strings = collectCumulative(STAGE_UTF16_STRINGS, stageIdx);
  if (requiredUtf16Strings.length > 0) {
    const missingWide = requiredUtf16Strings.filter((e) => !pe.contractUtf16.has(e.s));
    record(
      `stage.${stage}.contract-utf16-strings`,
      missingWide.length === 0,
      missingWide.length === 0
        ? `${requiredUtf16Strings.length}/${requiredUtf16Strings.length} UTF-16 literals present`
        : `missing ${missingWide.length}/${requiredUtf16Strings.length}: ${missingWide.map((e) => e.s).join(" | ")}`,
    );
  }

  // 9. 当前阶段必需 Win32 Regular Import API 族
  const requiredApis = collectCumulative(STAGE_APIS, stageIdx);
  if (requiredApis.length > 0) {
    const missingApis = requiredApis.filter((api) => !pe.allRegularApis.has(api));
    record(
      `stage.${stage}.required-apis`,
      missingApis.length === 0,
      missingApis.length === 0
        ? `${requiredApis.length}/${requiredApis.length} APIs present`
        : `missing ${missingApis.length}/${requiredApis.length}: ${missingApis.join(", ")}`,
    );
  }

  // 10. 当前阶段必需具名 AsyncWorker 字符串
  const requiredWorkers = collectCumulative(STAGE_WORKERS, stageIdx);
  const missingWorkers = requiredWorkers.filter((w) => !pe.workers.has(w));
  record(
    `stage.${stage}.required-workers`,
    missingWorkers.length === 0,
    missingWorkers.length === 0
      ? `${requiredWorkers.length}/${requiredWorkers.length} Workers present (total found=${pe.workers.size})`
      : `missing ${missingWorkers.length}/${requiredWorkers.length}: ${missingWorkers.join(", ")}`,
  );

  // 11. w16+/strict 校验全部 36 条参数校验 expects 文案
  if (stageIdx >= STAGE_ORDER.indexOf("w16")) {
    const missingExpects = OFFICIAL_36_EXPECTS.filter((s) => !pe.expectsPresent.has(s));
    record(
      `stage.${stage}.expects-36`,
      missingExpects.length === 0,
      missingExpects.length === 0
        ? `36/36 expects validation messages present`
        : `missing ${missingExpects.length}/36: ${missingExpects.slice(0, 4).join(" | ")}`,
    );
  }

  // 12. 官方参照一致性（二进制与契约同时存在时）：契约由官方件导出，两者对不上说明参照物被换过或契约过期。
  let official = null;
  if (officialPe && officialContract) {
    const verdict = verifyContractAgainstBinary(officialContract, officialPe);
    record(
      "official.contract-consistent",
      verdict.ok,
      verdict.ok
        ? `契约事实与官方二进制逐字段一致（${verdict.differences.length === 0 ? "0 处差异" : ""}）`
        : `契约与官方二进制有 ${verdict.differences.length} 处事实差异：${verdict.differences.join(", ")}`,
    );
    record(
      "official.source-matches-contract",
      verdict.sourceMatches,
      verdict.sourceMatches
        ? `参照件即契约登记的官方件（sha256 ${officialContract.source.sha256.slice(0, 12)}…）`
        : `参照件 sha256=${officialPe.sha256.slice(0, 12)}… / size=${officialPe.size}，与契约登记的 ${officialContract.source.sha256.slice(0, 12)}… / size=${officialContract.source.size} 不同（不是同一份官方件）`,
    );
  }
  if (officialContract) {
    official = officialPe ?? contractView(officialContract);
    record(
      "official.contract-arch",
      officialContract.arch === arch,
      `contract.arch=${officialContract.arch}, addon arch=${arch}`,
    );
  } else if (officialPe) {
    official = officialPe;
  }

  // 13. 对照官方参照直接比对（DLL 集合与 Worker 集合）
  if (official) {
    const offDlls = [...official.regularImports.keys()].sort();
    const curDlls = [...pe.regularImports.keys()].sort();
    const dllOnlyCur = curDlls.filter((d) => !official.regularImports.has(d));
    const dllOnlyOff = offDlls.filter((d) => !pe.regularImports.has(d));
    const dllMatch =
      dllOnlyCur.length === 0 && (!requireExact12 || dllOnlyOff.length === 0);
    record(
      "official.regular-dlls",
      dllMatch,
      `official=${offDlls.length}, current=${curDlls.length}, extra=[${dllOnlyCur.join(", ")}], missing=[${dllOnlyOff.join(", ")}]`,
    );

    if (requireExact12) {
      const offWorkers = [...official.workers].sort();
      const missingOffWorkers = offWorkers.filter((w) => !pe.workers.has(w));
      record(
        "official.workers",
        missingOffWorkers.length === 0,
        missingOffWorkers.length === 0
          ? `${offWorkers.length}/${offWorkers.length} official workers present`
          : `missing ${missingOffWorkers.length}: ${missingOffWorkers.join(", ")}`,
      );
    }
  }

  // 14. align-4.0.0 终局分轨：把「与官方 4.0.0 逐项相等」钉到导出、N-API 版本、延迟导入、节区与逐函数导入上
  if (stage === "align-4.0.0") {
    evaluateAlign400Checks({ pe, officialPe: official, record });
  }

  // 15. Authenticode（仅 --require-signed 时阻断）：必须是「签名覆盖眼前这份映像字节」的完整证明——
  //     映像摘要复算一致、声明摘要受签名保护、签名值对已认证属性验算成立，逐项全过才是 valid。
  //     只查「证书表存在」不够：改过的已签名件照样带着证书表（盘点变异体 M7）。
  //     不带 --require-signed 时只把状态写进报告，不伪装已签、也不拦无证构建。
  const auth = pe.authenticode ?? { signed: false, certSize: 0, status: "absent", failedChecks: [] };
  if (requireSigned) {
    record(
      "pe.authenticode-signed",
      auth.status === "valid",
      auth.status === "valid"
        ? `Authenticode valid（${auth.digestAlgorithm}，证书表 ${auth.certSize} B）`
        : `Authenticode ${auth.status}${auth.failedChecks?.length ? `：${auth.failedChecks.join(", ")}` : ""}`,
    );
  }

  const failed = checks.filter((c) => !c.pass);
  return {
    pass: failed.length === 0,
    addon: pe.filePath,
    sha256: pe.sha256,
    size: pe.size,
    arch,
    stage,
    machine: `0x${pe.machine.toString(16)}`,
    authenticode: auth,
    official: official
      ? {
          kind: official.kind ?? "binary",
          sha256: official.sha256,
          ...(officialContract ? { contract: officialContract.source.file } : {}),
        }
      : null,
    sections: pe.sections ?? [],
    regularDllCount: pe.regularImports.size,
    delayDlls: [...pe.delayImports.keys()].sort(),
    workerCount: pe.workers.size,
    expectsCount: pe.expectsPresent.size,
    checks,
  };
}

export function runSelfTest() {
  return runPeBaselineSelfTest({ parsePe32Plus, evaluatePeBaseline, loadContract });
}

function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(String(error?.message ?? error));
    process.exit(2);
  }
  if (opts.selfTest) {
    let st;
    try {
      st = runSelfTest();
    } catch (error) {
      console.error(`PE 门禁自检无法执行：${String(error?.message ?? error)}`);
      process.exit(1);
    }
    printSelfTest(st, { json: opts.json, label: "PE 门禁" });
    process.exit(st.pass ? 0 : 1);
  }
  if (!opts.addon) {
    console.error(
      "用法: node check-win-pe-baseline.mjs --addon <path> --arch x64|arm64 [--stage w10..w17|strict|align-4.0.0] " +
        "[--require-signed] [--official <官方 .node>] [--official-contract <契约.json>] [--json] | --self-test\n" +
        "  align-4.0.0 档位的官方参照：--official 二进制优先；未给且未显式给 --official-contract 时，" +
        "使用仓内 native/reverse/baseline/official-4.0.0-win-<arch>.contract.json（存在才用）。",
    );
    process.exit(2);
  }
  const addonPath = path.resolve(opts.addon);
  if (!fs.existsSync(addonPath)) {
    console.error(`addon 文件不存在: ${addonPath}`);
    process.exit(2);
  }
  const arch = (opts.arch ?? process.env.WIN_ADDON_ARCH ?? "x64").trim().toLowerCase();
  const stage = (opts.stage ?? "w10").trim().toLowerCase();
  if (!ARCH_MACHINE[arch]) {
    console.error(`不支持的 arch: ${arch}（允许 x64|arm64）`);
    process.exit(2);
  }

  let pe;
  let officialPe = null;
  let officialContract = null;
  try {
    pe = parsePe32Plus(addonPath);
    if (opts.official) {
      const officialPath = path.resolve(opts.official);
      if (!fs.existsSync(officialPath)) {
        console.error(`official 参照文件不存在: ${officialPath}`);
        process.exit(2);
      }
      officialPe = parsePe32Plus(officialPath);
    }
    // 契约：显式 --official-contract 优先；否则 align-4.0.0 档位用仓内缺省契约（存在才用，不存在即无契约参照）。
    const contractPath =
      opts.officialContract ?? (stage === "align-4.0.0" ? defaultContractPath(packageRoot, arch) : null);
    if (opts.officialContract && !fs.existsSync(path.resolve(opts.officialContract))) {
      console.error(`官方参照契约不存在: ${path.resolve(opts.officialContract)}`);
      process.exit(2);
    }
    if (contractPath && fs.existsSync(contractPath)) officialContract = loadContract(contractPath);
  } catch (error) {
    // 解析被拒（畸形 PE、非法契约）同样是门禁结论：非零退出并说明原因，不输出「通过」。
    console.error(`PE 解析被拒绝：${String(error?.message ?? error)}`);
    process.exit(1);
  }

  const report = evaluatePeBaseline({
    pe,
    arch,
    stage,
    officialPe,
    officialContract,
    requireSigned: opts.requireSigned,
  });
  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(
      `[PE-BASELINE] addon=${report.addon} (${report.size} B) arch=${report.arch} machine=${report.machine} stage=${report.stage}`,
    );
    for (const c of report.checks) {
      console.log(`  ${c.pass ? "PASS" : "FAIL"} ${c.id}: ${c.detail}`);
    }
    const passed = report.checks.filter((c) => c.pass).length;
    console.log(
      `\nPE 基线门禁${report.pass ? "通过 ✓" : "失败 ✗"} (${passed}/${report.checks.length})`,
    );
  }
  process.exit(report.pass ? 0 : 1);
}

const isEntry =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename);
if (isEntry) {
  main();
}
