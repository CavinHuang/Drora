import { verifyAuthenticode } from "./check-win-pe-authenticode.mjs";

// 官方 ZCode 4.0.0 的 36 条参数校验 TypeError expects 文案（从官方二进制实证提取），
// check-win-pe-baseline.mjs 的 strict / align-4.0.0 档位共用这一份清单。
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
    officialContract: undefined,
    json: false,
    requireSigned: false,
    selfTest: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    // 带取值的参数必须真的带着取值：`--official --json` 这类漏写不得把下一个开关当成文件名。
    const value = (name) => {
      const v = argv[i + 1];
      if (v === undefined || v.startsWith("--")) throw new Error(`参数 ${name} 缺少取值`);
      i += 1;
      return v;
    };
    if (arg === "--strict") opts.stage = "strict";
    else if (arg === "--require-signed") opts.requireSigned = true;
    else if (arg === "--self-test") opts.selfTest = true;
    else if (arg === "--json") opts.json = true;
    else if (arg === "--addon") opts.addon = value(arg);
    else if (arg.startsWith("--addon=")) opts.addon = arg.slice("--addon=".length);
    else if (arg === "--arch") opts.arch = value(arg);
    else if (arg.startsWith("--arch=")) opts.arch = arg.slice("--arch=".length);
    else if (arg === "--stage") opts.stage = value(arg);
    else if (arg.startsWith("--stage=")) opts.stage = arg.slice("--stage=".length);
    else if (arg === "--official") opts.official = value(arg);
    else if (arg.startsWith("--official=")) opts.official = arg.slice("--official=".length);
    else if (arg === "--official-contract") opts.officialContract = value(arg);
    else if (arg.startsWith("--official-contract=")) {
      opts.officialContract = arg.slice("--official-contract=".length);
    } else if (!arg.startsWith("--") && !opts.addon) opts.addon = arg;
    else throw new Error(`未知参数: ${arg}`);
  }
  return opts;
}

// 导出目录、节区度量与 Authenticode 状态。解析不出来一律抛错——静默返回空结果会让坏掉的导出表
// 在早期档位（w10..w17 / strict 不查导出）下表现为「一切正常」。
export function parseExportAndSectionMetrics({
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
}) {
  let exportDllName = "";
  const exportNames = [];
  let napiVersion = null;
  const need = (rva, what) => {
    const off = rvaToOffset(sections, rva);
    if (off === null) throw new Error(`${what}的 RVA 0x${rva.toString(16)} 不落在任何节区的原始数据内`);
    return off;
  };
  if (exportDir.rva) {
    const expOff = need(exportDir.rva, "导出目录");
    if (expOff + 40 > buf.length) throw new Error("导出目录越界");
    const nameRva = buf.readUInt32LE(expOff + 12);
    const numFuncs = buf.readUInt32LE(expOff + 20);
    const numNames = buf.readUInt32LE(expOff + 24);
    const funcsRva = buf.readUInt32LE(expOff + 28);
    const namesRva = buf.readUInt32LE(expOff + 32);
    const ordsRva = buf.readUInt32LE(expOff + 36);
    // 数量上限按目录大小兜底：被写坏的计数字段不得驱动一次巨量循环。
    if (numFuncs > 0x10000 || numNames > 0x10000) {
      throw new Error(`导出目录计数异常：numFuncs=${numFuncs}, numNames=${numNames}`);
    }
    exportDllName = readCString(buf, need(nameRva, "导出目录内部名"), "导出目录内部名");
    const funcsOff = need(funcsRva, "导出函数表");
    const namesOff = need(namesRva, "导出名表");
    const ordsOff = need(ordsRva, "导出序号表");
    for (let i = 0; i < numNames; i += 1) {
      const nRva = buf.readUInt32LE(namesOff + i * 4);
      const nm = readCString(buf, need(nRva, "导出名"), "导出名");
      exportNames.push(nm);
      if (nm === "node_api_module_get_api_version_v1") {
        const ord = buf.readUInt16LE(ordsOff + i * 2);
        if (ord >= numFuncs) throw new Error(`导出序号 ${ord} 越界（numFuncs=${numFuncs}）`);
        const fnOff = need(buf.readUInt32LE(funcsOff + ord * 4), "导出函数");
        if (fnOff + 8 > buf.length) throw new Error("导出函数体越界");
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
  // 节区原始数据之外的文件字节分两段计量，含义不同：
  //   betweenSectionsAndCertBytes：最后一个节末尾到证书表之间（官方件为 0；非 0 即存在来历不明的 overlay）；
  //   trailingBytes：证书表之后（未签名时为最后一个节之后）的尾巴——任何口径下都是追加物。
  // 两段都钉死为 0，不设容差：官方 x64/arm64 与我方 x64/arm64 四份文件实测均为 0 / 0。
  const maxSectionEnd = sectionList.reduce((mx, s) => Math.max(mx, s.rawPointer + s.rawSize), 0);
  const certSize = securityDir.size || 0;
  const hasCertTable = Boolean(securityDir.rva) && certSize > 0;
  const betweenSectionsAndCertBytes = hasCertTable
    ? Math.max(0, securityDir.rva - maxSectionEnd)
    : 0;
  const trailingBytes = Math.max(0, buf.length - (hasCertTable ? securityDir.rva + certSize : maxSectionEnd));
  // 证书表起点落在节区范围内（畸形）时，上面两段都量不出来，单独拦。
  const certTableInsideSections = hasCertTable && securityDir.rva < maxSectionEnd;
  // Authenticode：无证书表 → absent；有则复算映像摘要并验签，valid 仅当逐项全过。
  const signature = verifyAuthenticode(buf, { optOffset, dataDirOffset, securityDir });
  return {
    exportInfo: { dllName: exportDllName, exports: exportNames, napiVersion },
    exportDirSize: exportDir.size || 0,
    authenticode: {
      signed: signature.status !== "absent",
      certSize,
      status: signature.status,
      digestAlgorithm: signature.digestAlgorithm,
      declaredDigest: signature.declaredDigest ? Buffer.from(signature.declaredDigest).toString("hex") : null,
      failedChecks: signature.checks.filter((c) => !c.pass).map((c) => c.id),
      signerSubject: signature.signer?.subject ?? null,
    },
    sectionMetrics: {
      textNonZero,
      trailingBytes,
      betweenSectionsAndCertBytes,
      certTableInsideSections,
      names: sectionList.map((s) => s.name),
    },
    sections: sectionList.map((s) => ({ name: s.name, characteristics: s.characteristics })),
  };
}

// 逐 DLL 的导入函数集差分，返回 onlyOfficial / onlyCurrent 两列 `dll!func`（两列内部各自排序，输出确定）。
export function importSetDiff(officialImports, currentImports) {
  const onlyOfficial = [];
  const onlyCurrent = [];
  const dlls = new Set([...officialImports.keys(), ...currentImports.keys()]);
  for (const dll of [...dlls].sort()) {
    const offSet = officialImports.get(dll)?.funcs ?? new Set();
    const curSet = currentImports.get(dll)?.funcs ?? new Set();
    for (const fn of [...offSet].sort()) if (!curSet.has(fn)) onlyOfficial.push(`${dll}!${fn}`);
    for (const fn of [...curSet].sort()) if (!offSet.has(fn)) onlyCurrent.push(`${dll}!${fn}`);
  }
  return { onlyOfficial, onlyCurrent };
}

const SECTION_EXECUTE = 0x20000000;
const SECTION_WRITE = 0x80000000;
const count = (imports) => [...imports.values()].reduce((n, e) => n + e.funcs.size, 0);
const brief = (list) => `${list.length} [${list.slice(0, 6).join(", ")}${list.length > 6 ? ", …" : ""}]`;

// align-4.0.0 终局档位：把「与官方 4.0.0 逐项相等」钉到具体字段上。
// 有参照（--official 二进制，或由官方二进制导出的契约）时做逐项比对；没有参照时只做结构自检，
// 自检项的 id 带 -self 后缀、明细写明「未与官方比对」——没比过就不算对齐。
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
  // 官方 4.0.0 两架构的延迟导入 node.exe 共 54 个函数，N-API 异步三件在其中；这一条不依赖参照。
  const requiredDelayNapi = ["napi_create_promise", "napi_resolve_deferred", "napi_create_async_work"];
  const missingDelay = requiredDelayNapi.filter((fn) => !pe.allDelayApis?.has(fn));
  record(
    "align.delay-import-napi",
    missingDelay.length === 0,
    missingDelay.length === 0
      ? `delay-import N-API core present (${pe.allDelayApis?.size ?? 0} funcs)`
      : `missing delay-import N-API: ${missingDelay.join(", ")}`,
  );
  const metrics = pe.sectionMetrics ?? {};
  record(
    "align.section-text-nonzero",
    Boolean(metrics.textNonZero),
    metrics.textNonZero ? ".text head 4096 B non-zero" : ".text head 4096 B is all zeros",
  );
  // 夹层与尾巴都不设容差：官方 x64/arm64 与我方 x64/arm64 四份实测均为 0 / 0。
  const between = metrics.betweenSectionsAndCertBytes ?? 0;
  const trailing = metrics.trailingBytes ?? 0;
  const inside = Boolean(metrics.certTableInsideSections);
  record(
    "align.section-no-trailing-junk",
    trailing === 0 && between === 0 && !inside,
    `betweenSectionsAndCert=${between}, trailing=${trailing}, certTableInsideSections=${inside} (expect 0 / 0 / false)`,
  );
  const secs = pe.sections ?? [];
  if (officialPe) {
    const regular = importSetDiff(officialPe.regularImports, pe.regularImports);
    record(
      "align.regular-import-exact",
      regular.onlyOfficial.length === 0 && regular.onlyCurrent.length === 0,
      `official=${count(officialPe.regularImports)}, current=${count(pe.regularImports)}, ` +
        `onlyOfficial=${brief(regular.onlyOfficial)}, onlyCurrent=${brief(regular.onlyCurrent)}`,
    );
    const delay = importSetDiff(officialPe.delayImports, pe.delayImports);
    record(
      "align.delay-import-exact",
      delay.onlyOfficial.length === 0 && delay.onlyCurrent.length === 0,
      `official=${count(officialPe.delayImports)}, current=${count(pe.delayImports)}, ` +
        `onlyOfficial=${brief(delay.onlyOfficial)}, onlyCurrent=${brief(delay.onlyCurrent)}`,
    );
    // 节区基线：名字序列与权限位逐项相等。节大小不在这里比（体积归因是 S2a 的独立口径）。
    const offSecs = officialPe.sections ?? [];
    const diffs = [];
    const n = Math.max(offSecs.length, secs.length);
    for (let i = 0; i < n; i += 1) {
      const a = offSecs[i];
      const b = secs[i];
      if (!a || !b) {
        diffs.push(`#${i}: official=${a?.name ?? "(none)"}, current=${b?.name ?? "(none)"}`);
        continue;
      }
      if (a.name !== b.name) diffs.push(`#${i}: name official=${a.name}, current=${b.name}`);
      if (a.characteristics !== b.characteristics) {
        diffs.push(
          `#${i} ${a.name}: characteristics official=0x${a.characteristics.toString(16)}, current=0x${b.characteristics.toString(16)}`,
        );
      }
    }
    record(
      "align.sections",
      diffs.length === 0,
      diffs.length === 0
        ? `${secs.length}/${offSecs.length} 节的名字与权限位逐项一致`
        : `${diffs.length} 处节区差异：${diffs.slice(0, 4).join("; ")}`,
    );
    // 导出目录大小由「函数表 + 名表 + 序号表 + 导出名 + DLL 内部名」决定，官方两架构均为 136。
    record(
      "align.export-dir-size",
      pe.exportDirSize === officialPe.exportDirSize,
      `official=${officialPe.exportDirSize}, current=${pe.exportDirSize}`,
    );
    // Worker 集合双向相等：既有 strict 档只查「官方的都在」，多出来的具名 Worker 不会红。
    const onlyOffWorkers = [...officialPe.workers].filter((w) => !pe.workers.has(w)).sort();
    const onlyCurWorkers = [...pe.workers].filter((w) => !officialPe.workers.has(w)).sort();
    record(
      "align.workers-exact",
      onlyOffWorkers.length === 0 && onlyCurWorkers.length === 0,
      `official=${officialPe.workers.size}, current=${pe.workers.size}, ` +
        `onlyOfficial=${brief(onlyOffWorkers)}, onlyCurrent=${brief(onlyCurWorkers)}`,
    );
    return;
  }
  // —— 无参照：结构自检 ——
  const user32 = pe.regularImports.get("user32.dll")?.funcs ?? new Set();
  const k32 = pe.regularImports.get("kernel32.dll")?.funcs ?? new Set();
  const hasDpi = user32.has("SetThreadDpiAwarenessContext");
  // 官方两架构都不导入 InitOnce*（我方因 5 处 std::call_once 引入，台账 107 / 盘点 win-surface §4.1）。
  const badK32 = ["InitOnceBeginInitialize", "InitOnceComplete"].filter((f) => k32.has(f));
  record(
    "align.regular-import-self",
    hasDpi && badK32.length === 0,
    `user32!SetThreadDpiAwarenessContext=${hasDpi}, forbiddenKernel32=[${badK32.join(", ")}]`,
  );
  const names = secs.map((s) => s.name);
  const dup = names.filter((nm, i) => names.indexOf(nm) !== i);
  const writableExecutable = secs.filter(
    (s) => (s.characteristics & SECTION_EXECUTE) !== 0 && (s.characteristics & SECTION_WRITE) !== 0,
  );
  const hasExecutable = secs.some((s) => (s.characteristics & SECTION_EXECUTE) !== 0);
  record(
    "align.sections-self",
    dup.length === 0 && writableExecutable.length === 0 && hasExecutable,
    dup.length === 0 && writableExecutable.length === 0 && hasExecutable
      ? "结构自检通过（节名唯一 / 无同时可写可执行节 / 存在可执行节）；未与官方节区比对"
      : `duplicate=[${dup.join(", ")}], writableExecutable=[${writableExecutable.map((s) => s.name).join(", ")}], hasExecutable=${hasExecutable}`,
  );
}
