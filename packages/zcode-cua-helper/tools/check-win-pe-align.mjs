import fs from "node:fs";
import path from "node:path";

export const OFFICIAL_36_EXPECTS = [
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

export function parsePeCliArgs(argv) {
  const opts = {
    addon: undefined,
    arch: undefined,
    stage: "w10",
    official: undefined,
    json: false,
    requireSigned: false,
    selfTest: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--strict") opts.stage = "strict";
    else if (arg === "--require-signed") opts.requireSigned = true;
    else if (arg === "--self-test") opts.selfTest = true;
    else if (arg === "--json") opts.json = true;
    else if (arg === "--addon") opts.addon = argv[++i];
    else if (arg.startsWith("--addon=")) opts.addon = arg.slice("--addon=".length);
    else if (arg === "--arch") opts.arch = argv[++i];
    else if (arg.startsWith("--arch=")) opts.arch = arg.slice("--arch=".length);
    else if (arg === "--stage") opts.stage = argv[++i];
    else if (arg.startsWith("--stage=")) opts.stage = arg.slice("--stage=".length);
    else if (arg === "--official") opts.official = argv[++i];
    else if (arg.startsWith("--official=")) opts.official = arg.slice("--official=".length);
    else if (!arg.startsWith("--") && !opts.addon) opts.addon = arg;
    else throw new Error(`未知参数: ${arg}`);
  }
  return opts;
}

export function parseExportAndSectionMetrics({
  buf,
  machine,
  sections,
  sectionList,
  exportDir,
  securityDir,
  rvaToOffset,
  readCString,
}) {
  let exportDllName = "";
  const exportNames = [];
  let napiVersion = null;
  if (exportDir.rva) {
    const expOff = rvaToOffset(sections, exportDir.rva);
    if (expOff !== null && expOff + 40 <= buf.length) {
      const nameRva = buf.readUInt32LE(expOff + 12);
      const numFuncs = buf.readUInt32LE(expOff + 20);
      const numNames = buf.readUInt32LE(expOff + 24);
      const funcsRva = buf.readUInt32LE(expOff + 28);
      const namesRva = buf.readUInt32LE(expOff + 32);
      const ordsRva = buf.readUInt32LE(expOff + 36);
      exportDllName = readCString(buf, rvaToOffset(sections, nameRva));
      const funcsOff = rvaToOffset(sections, funcsRva);
      const namesOff = rvaToOffset(sections, namesRva);
      const ordsOff = rvaToOffset(sections, ordsRva);
      if (funcsOff !== null && namesOff !== null && ordsOff !== null) {
        for (let i = 0; i < numNames; i += 1) {
          const nRva = buf.readUInt32LE(namesOff + i * 4);
          const nm = readCString(buf, rvaToOffset(sections, nRva));
          exportNames.push(nm);
          if (nm === "node_api_module_get_api_version_v1") {
            const ord = buf.readUInt16LE(ordsOff + i * 2);
            if (ord < numFuncs) {
              const fnRva = buf.readUInt32LE(funcsOff + ord * 4);
              const fnOff = rvaToOffset(sections, fnRva);
              if (fnOff !== null && fnOff + 8 <= buf.length) {
                if (machine === 0x8664 && buf[fnOff] === 0xb8) {
                  napiVersion = buf.readUInt32LE(fnOff + 1);
                } else if (machine === 0xaa64) {
                  const insn = buf.readUInt32LE(fnOff);
                  if ((insn & 0xffe0001f) === 0x52800000) {
                    napiVersion = (insn >>> 5) & 0xffff;
                  }
                }
              }
            }
          }
        }
      }
    }
  }
  const textSec = sectionList.find((s) => s.name === ".text");
  let textNonZero = false;
  if (textSec && textSec.rawSize > 0) {
    const checkLen = Math.min(4096, textSec.rawSize, buf.length - textSec.rawPointer);
    for (let i = 0; i < checkLen; i += 1) {
      if (buf[textSec.rawPointer + i] !== 0) {
        textNonZero = true;
        break;
      }
    }
  }
  const maxSectionEnd = sectionList.reduce((mx, s) => Math.max(mx, s.rawPointer + s.rawSize), 0);
  const certSize = securityDir.size || 0;
  const trailingBytes = Math.max(0, buf.length - maxSectionEnd - certSize);
  return {
    exportInfo: { dllName: exportDllName, exports: exportNames, napiVersion },
    authenticode: { signed: certSize > 0, certSize },
    sectionMetrics: { textNonZero, trailingBytes, names: sectionList.map((s) => s.name) },
  };
}

export function evaluateAlign400Checks({ pe, officialPe, record }) {
  const exp = pe.exportInfo ?? { dllName: "", exports: [], napiVersion: null };
  record(
    "align.export-dll-name",
    exp.dllName === "ax_native.node",
    `exportDllName=${JSON.stringify(exp.dllName)} (expect "ax_native.node")`,
  );
  const hasReg = exp.exports.includes("napi_register_module_v1");
  const hasVer = exp.exports.includes("node_api_module_get_api_version_v1");
  record("align.export-symbols", hasReg && hasVer, `exports=[${exp.exports.join(", ")}]`);
  record(
    "align.napi-version",
    exp.napiVersion === 7,
    `node_api_module_get_api_version_v1=${exp.napiVersion} (expect 7)`,
  );
  const requiredDelayNapi = ["napi_create_promise", "napi_resolve_deferred", "napi_create_async_work"];
  const missingDelay = requiredDelayNapi.filter((fn) => !pe.allDelayApis?.has(fn));
  record(
    "align.delay-import-napi",
    missingDelay.length === 0,
    missingDelay.length === 0
      ? `delay-import N-API core present (${pe.allDelayApis?.size ?? 0} funcs)`
      : `missing delay-import N-API: ${missingDelay.join(", ")}`,
  );
  record(
    "align.section-text-nonzero",
    Boolean(pe.sectionMetrics?.textNonZero),
    pe.sectionMetrics?.textNonZero ? ".text head 4096 B non-zero" : ".text head 4096 B is all zeros",
  );
  record(
    "align.section-no-trailing-junk",
    (pe.sectionMetrics?.trailingBytes ?? 0) <= 1024,
    `trailingBytes=${pe.sectionMetrics?.trailingBytes ?? 0} (limit 1024)`,
  );
  if (officialPe) {
    const onlyOff = [];
    const onlyCur = [];
    const allDlls = new Set([...officialPe.regularImports.keys(), ...pe.regularImports.keys()]);
    for (const dll of [...allDlls].sort()) {
      const offSet = officialPe.regularImports.get(dll)?.funcs ?? new Set();
      const curSet = pe.regularImports.get(dll)?.funcs ?? new Set();
      for (const fn of offSet) if (!curSet.has(fn)) onlyOff.push(`${dll}!${fn}`);
      for (const fn of curSet) if (!offSet.has(fn)) onlyCur.push(`${dll}!${fn}`);
    }
    record(
      "align.regular-import-exact",
      onlyOff.length === 0 && onlyCur.length === 0,
      `onlyOfficial=${onlyOff.length} [${onlyOff.slice(0, 6).join(", ")}], onlyCurrent=${onlyCur.length} [${onlyCur.slice(0, 6).join(", ")}]`,
    );
  } else {
    const user32 = pe.regularImports.get("user32.dll")?.funcs ?? new Set();
    const k32 = pe.regularImports.get("kernel32.dll")?.funcs ?? new Set();
    const hasDpi = user32.has("SetThreadDpiAwarenessContext");
    const badK32 = ["InitOnceBeginInitialize", "InitOnceComplete"].filter((f) => k32.has(f));
    record(
      "align.regular-import-self",
      hasDpi && badK32.length === 0,
      `user32!SetThreadDpiAwarenessContext=${hasDpi}, forbiddenKernel32=[${badK32.join(", ")}]`,
    );
  }
}

export function runPeBaselineSelfTest({ parsePe32Plus, evaluatePeBaseline }) {
  const pkgRoot = path.resolve(path.dirname(import.meta.filename), "..");
  const x64OffPath = path.join(pkgRoot, "native/reverse/baseline/official-4.0.0-win-x64.node");
  const arm64CurPath = path.join(pkgRoot, "runtime/cua-helper/build/Release/win32-arm64/ax_native.node");
  const x64Buf = fs.readFileSync(x64OffPath);
  const arm64Buf = fs.readFileSync(arm64CurPath);
  const x64OffPe = parsePe32Plus({ filePath: x64OffPath, buf: x64Buf });

  const mutateAscii = (src, from, to) => {
    const out = Buffer.from(src);
    const needle = Buffer.from(from, "ascii");
    const repl = Buffer.from(to, "ascii");
    let count = 0;
    let pos = 0;
    while ((pos = out.indexOf(needle, pos)) >= 0) {
      repl.copy(out, pos);
      pos += needle.length;
      count += 1;
    }
    if (count === 0) throw new Error(`self-test needle not found: ${from}`);
    return out;
  };
  const zeroText4k = (src) => {
    const out = Buffer.from(src);
    const peOff = out.readUInt32LE(0x3c);
    const optSize = out.readUInt16LE(peOff + 20);
    const secOff = peOff + 24 + optSize;
    const rawPtr = out.readUInt32LE(secOff + 20);
    out.fill(0, rawPtr, rawPtr + 4096);
    return out;
  };

  const positive = evaluatePeBaseline({
    pe: x64OffPe,
    arch: "x64",
    stage: "align-4.0.0",
    officialPe: x64OffPe,
    requireSigned: true,
  });
  if (!positive.pass) {
    throw new Error(`self-test positive baseline failed: ${JSON.stringify(positive.checks.filter((c) => !c.pass))}`);
  }

  const mutants = [
    ["M1_export_name_x64", "x64", mutateAscii(x64Buf, "napi_register_module_v1", "napi_register_module_X1"), x64OffPe, false],
    ["M2_delay_import_x64", "x64", mutateAscii(x64Buf, "napi_create_promise", "napi_create_promisX"), x64OffPe, false],
    ["M3_tail_64k_x64", "x64", Buffer.concat([x64Buf, Buffer.alloc(65536)]), x64OffPe, false],
    ["M4_text_wipe_4k_x64", "x64", zeroText4k(x64Buf), x64OffPe, false],
    ["M5_k32_import_x64", "x64", mutateAscii(x64Buf, "GetCurrentProcessId", "GetCurrentProcessIX"), x64OffPe, false],
    ["M6_export_name_arm64", "arm64", mutateAscii(arm64Buf, "napi_register_module_v1", "napi_register_module_X1"), null, false],
    ["M7_user32_dpi_x64", "x64", mutateAscii(x64Buf, "SetThreadDpiAwarenessContext", "SetThreadDpiAwarenessContexX"), x64OffPe, false],
    ["M8_unsigned_arm64", "arm64", arm64Buf, null, true],
  ];

  const results = [];
  for (const [name, arch, buf, officialPe, requireSigned] of mutants) {
    const pe = parsePe32Plus({ filePath: `<mutant:${name}>`, buf });
    const rep = evaluatePeBaseline({ pe, arch, stage: "align-4.0.0", officialPe, requireSigned });
    const failedIds = rep.checks.filter((c) => !c.pass).map((c) => c.id);
    results.push({ name, caught: !rep.pass, failedIds });
  }
  const uncaught = results.filter((r) => !r.caught);
  return { pass: uncaught.length === 0, total: results.length, caught: results.length - uncaught.length, results };
}
