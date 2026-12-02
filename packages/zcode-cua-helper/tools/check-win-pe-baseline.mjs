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
 *      22 个具名 AsyncWorker 字符串与 36 条参数校验 expects 文案。
 *
 * 用法：
 *   node packages/zcode-cua-helper/tools/check-win-pe-baseline.mjs \
 *     --addon <path> --arch x64|arm64 [--stage w10..w17|strict] [--official <path>] [--json]
 */

import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const ARCH_MACHINE = {
  x64: 0x8664,
  arm64: 0xaa64,
};

const STAGE_ORDER = ["w10", "w11", "w12", "w13", "w14", "w15", "w16", "w17", "strict"];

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
const OFFICIAL_36_EXPECTS = [
  "applicationInfo(pid) expects a number",
  "applicationInfoByAumid(aumid) expects a string",
  "captureApp(pid) expects a number",
  "clickAtPoint(x, y, button, clicks, modifiers?) expects two numbers, a button string, a click count, and an optional modifiers chord",
  "drag(fromX, fromY, toX, toY, button) expects four numbers and a button",
  "elementAtPoint(x, y) expects two numbers",
  "elementPatternCallAsync(elementRef, hostWindowId, pattern) expects a bigint, a number, and a pattern string",
  "elementValueReadAsync(elementRef, hostWindowId) expects a bigint and a number",
  "enumerateSurfacesForFrame(pid, rootHwnd) expects two numbers",
  "getWindowId(ref) expects a string",
  "hitTestInvokeAtPointAsync(windowId, pid, x, y) expects numbers",
  "holdKeyGlobal(text, durationMs) expects a key chord and a duration",
  "holdKeyGlobalAsync(text, durationMs) expects a key chord and a duration",
  "invokeAcceleratorAsync(windowId, pid, chord) expects numbers and a string",
  "keyDownGlobal(text) expects a key chord string",
  "keyUpGlobal(text) expects a key chord string",
  "mouseDown(button) expects a button string",
  "mouseUp(button) expects a button string",
  "moveTo(x, y) expects two finite numbers",
  "pasteboardAwaitProvidedRead(token, timeoutMs, graceMs, minHoldMs) expects a token",
  "pasteboardBeginProvidedPaste(text, format) expects two strings",
  "pasteboardFinishProvidedPaste(token) expects a token",
  "pasteboardMarkProvidedPasteDispatched(token) expects a token",
  "postMessageCharAsync(windowId, pid, text, elementRef?) expects numbers and strings",
  "postMessageClickAsync(windowId, pid, x, y, button, clicks) expects numbers, a button string, and a click count",
  "postMessageDragAsync(windowId, pid, fromX, fromY, toX, toY) expects numbers",
  "postMessageKeyAsync(windowId, pid, chord) expects numbers and a string",
  "postMessageScrollAsync(windowId, pid, direction, amount) expects numbers, a direction string, and an amount",
  "pressKeyGlobal(text) expects a key chord string",
  "readElement(ref) expects a string",
  "scrollAt(x, y, delta, direction) expects three numbers and a direction",
  "setValueReadbackAsync(elementRef, hostWindowId, value) expects a bigint, a number, and a string",
  "typeTextGlobal(text) expects a string",
  "typeTextGlobalAsync(text) expects a string",
  "winAxElementFromToken(ref) expects a string",
  "writeClipboardTextAsync(text) expects one string",
];

function parseArgs(argv) {
  const opts = {
    addon: undefined,
    arch: undefined,
    stage: "w10",
    official: undefined,
    json: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--strict") {
      opts.stage = "strict";
    } else if (arg === "--json") {
      opts.json = true;
    } else if (arg === "--addon") {
      opts.addon = argv[++i];
    } else if (arg.startsWith("--addon=")) {
      opts.addon = arg.slice("--addon=".length);
    } else if (arg === "--arch") {
      opts.arch = argv[++i];
    } else if (arg.startsWith("--arch=")) {
      opts.arch = arg.slice("--arch=".length);
    } else if (arg === "--stage") {
      opts.stage = argv[++i];
    } else if (arg.startsWith("--stage=")) {
      opts.stage = arg.slice("--stage=".length);
    } else if (arg === "--official") {
      opts.official = argv[++i];
    } else if (arg.startsWith("--official=")) {
      opts.official = arg.slice("--official=".length);
    } else if (!arg.startsWith("--") && !opts.addon) {
      opts.addon = arg;
    } else {
      throw new Error(`未知参数: ${arg}`);
    }
  }
  return opts;
}

function readCString(buf, offset) {
  if (offset === null || offset < 0 || offset >= buf.length) return "";
  let end = buf.indexOf(0, offset);
  if (end === -1) end = buf.length;
  return buf.subarray(offset, end).toString("ascii");
}

function rvaToOffset(sections, rva) {
  for (const sec of sections) {
    if (rva >= sec.virtualAddress && rva < sec.virtualAddress + sec.span) {
      return sec.rawPointer + (rva - sec.virtualAddress);
    }
  }
  return null;
}

function readImportThunkNames(buf, sections, thunkRva) {
  const funcs = [];
  if (!thunkRva) return funcs;
  let off = rvaToOffset(sections, thunkRva);
  if (off === null) return funcs;
  while (off + 8 <= buf.length) {
    const val = buf.readBigUInt64LE(off);
    if (val === 0n) break;
    // PE32+ IMAGE_ORDINAL_FLAG64 = 1n << 63n
    if ((val & 0x8000000000000000n) !== 0n) {
      funcs.push(`ORD#${Number(val & 0xffffn)}`);
    } else {
      const nameRva = Number(val & 0x7fffffffn);
      const nameOff = rvaToOffset(sections, nameRva);
      if (nameOff !== null && nameOff + 2 < buf.length) {
        funcs.push(readCString(buf, nameOff + 2));
      }
    }
    off += 8;
  }
  return funcs;
}

function parseImportTable(buf, sections, dirRva, isDelay) {
  const imports = new Map();
  if (!dirRva) return imports;
  let off = rvaToOffset(sections, dirRva);
  if (off === null) return imports;
  const entrySize = isDelay ? 32 : 20;
  while (off + entrySize <= buf.length) {
    let nameRva;
    let thunkRva;
    if (isDelay) {
      // ImgDelayDescr: grAttrs(0), rvaDLLName(4), rvaHmod(8), rvaIAT(12), rvaINT(16)
      nameRva = buf.readUInt32LE(off + 4);
      const rvaIat = buf.readUInt32LE(off + 12);
      const rvaInt = buf.readUInt32LE(off + 16);
      thunkRva = rvaInt || rvaIat;
    } else {
      // IMAGE_IMPORT_DESCRIPTOR: OriginalFirstThunk(0), Name(12), FirstThunk(16)
      const origFirstThunk = buf.readUInt32LE(off);
      nameRva = buf.readUInt32LE(off + 12);
      const firstThunk = buf.readUInt32LE(off + 16);
      thunkRva = origFirstThunk || firstThunk;
    }
    if (nameRva === 0) break;
    const dllName = readCString(buf, rvaToOffset(sections, nameRva));
    const funcs = readImportThunkNames(buf, sections, thunkRva);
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

export function parsePe32Plus(filePath) {
  const buf = fs.readFileSync(filePath);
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

  const importDir = getDataDir(1);
  const delayImportDir = getDataDir(13);

  const secTableOffset = optOffset + optHeaderSize;
  const sections = [];
  for (let i = 0; i < numSections; i += 1) {
    const so = secTableOffset + i * 40;
    if (so + 40 > buf.length) break;
    const virtualSize = buf.readUInt32LE(so + 8);
    const virtualAddress = buf.readUInt32LE(so + 12);
    const rawSize = buf.readUInt32LE(so + 16);
    const rawPointer = buf.readUInt32LE(so + 20);
    sections.push({
      virtualAddress,
      span: Math.max(virtualSize, rawSize),
      rawPointer,
    });
  }

  const regularImports = parseImportTable(buf, sections, importDir.rva, false);
  const delayImports = parseImportTable(buf, sections, delayImportDir.rva, true);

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

  const allRegularApis = new Set();
  for (const entry of regularImports.values()) {
    for (const fn of entry.funcs) allRegularApis.add(fn);
  }

  return {
    filePath,
    size: buf.length,
    machine,
    regularImports,
    delayImports,
    allRegularApis,
    workers,
    expectsPresent,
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

export function evaluatePeBaseline({ pe, arch, stage, officialPe }) {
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

  // 1. PE Machine 精确匹配
  record(
    "pe.machine",
    pe.machine === expectedMachine,
    `expected=0x${expectedMachine.toString(16)} (${arch}), actual=0x${pe.machine.toString(16)}`,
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

  // 8. w12+ 校验 SHELL32.dll 严格仅 2 项（严禁 SHGetFileInfoW）
  if (stageIdx >= STAGE_ORDER.indexOf("w12")) {
    const shell32 = pe.regularImports.get("shell32.dll");
    const actualShell32 = shell32 ? [...shell32.funcs].sort() : [];
    const expectedShell32 = [...EXPECTED_SHELL32_APIS].sort();
    const shellOk =
      actualShell32.length === expectedShell32.length &&
      actualShell32.every((fn, idx) => fn === expectedShell32[idx]);
    record(
      "pe.shell32-exact-2-apis",
      shellOk,
      `actual=[${actualShell32.join(", ")}], expected=[${expectedShell32.join(", ")}]`,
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

  // 12. 可选：对照 --official 官方二进制直接比对（DLL 集合与 Worker 集合）
  if (officialPe) {
    const offDlls = [...officialPe.regularImports.keys()].sort();
    const curDlls = [...pe.regularImports.keys()].sort();
    const dllOnlyCur = curDlls.filter((d) => !officialPe.regularImports.has(d));
    const dllOnlyOff = offDlls.filter((d) => !pe.regularImports.has(d));
    const dllMatch =
      dllOnlyCur.length === 0 && (!requireExact12 || dllOnlyOff.length === 0);
    record(
      "official.regular-dlls",
      dllMatch,
      `official=${offDlls.length}, current=${curDlls.length}, extra=[${dllOnlyCur.join(", ")}], missing=[${dllOnlyOff.join(", ")}]`,
    );

    if (requireExact12) {
      const offWorkers = [...officialPe.workers].sort();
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

  const failed = checks.filter((c) => !c.pass);
  return {
    pass: failed.length === 0,
    addon: pe.filePath,
    size: pe.size,
    arch,
    stage,
    machine: `0x${pe.machine.toString(16)}`,
    regularDllCount: pe.regularImports.size,
    delayDlls: [...pe.delayImports.keys()].sort(),
    workerCount: pe.workers.size,
    expectsCount: pe.expectsPresent.size,
    checks,
  };
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.addon) {
    console.error(
      "用法: node check-win-pe-baseline.mjs --addon <path> --arch x64|arm64 [--stage w10..w17|strict] [--official <path>] [--json]",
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

  const pe = parsePe32Plus(addonPath);
  let officialPe = null;
  if (opts.official) {
    const officialPath = path.resolve(opts.official);
    if (!fs.existsSync(officialPath)) {
      console.error(`official 参照文件不存在: ${officialPath}`);
      process.exit(2);
    }
    officialPe = parsePe32Plus(officialPath);
  }

  const report = evaluatePeBaseline({ pe, arch, stage, officialPe });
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
