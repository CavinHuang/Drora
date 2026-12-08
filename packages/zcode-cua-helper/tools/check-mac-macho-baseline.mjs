#!/usr/bin/env node
/**
 * macOS Mach-O 64-bit 静态基线门禁（零外部依赖，纯 Node.js 字节解析）。
 *
 * 正确区分 LC_LOAD_DYLIB (0x0c) 与 LC_LOAD_WEAK_DYLIB (0x80000018)，
 * 正确解码 LC_FUNCTION_STARTS (0x26) ULEB128 增量列表，
 * 解析 LC_SYMTAB (0x02) 的外部定义符号（拦截 _OBJC_IVAR_$_ 与内部 C++ 符号泄漏）
 * 与 __TEXT / __DATA 节布局。
 *
 * 用法：
 *   node tools/check-mac-macho-baseline.mjs --addon <path> [--official <path>] [--strict] [--json]
 *   node tools/check-mac-macho-baseline.mjs --self-test [--json]
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const MH_MAGIC_64 = 0xfeedfacf;
const LC_SEGMENT_64 = 0x19;
const LC_SYMTAB = 0x02;
const LC_LOAD_DYLIB = 0x0c;
const LC_LOAD_WEAK_DYLIB = 0x80000018;
const LC_FUNCTION_STARTS = 0x26;

function readCString(buf, offset) {
  if (offset < 0 || offset >= buf.length) return "";
  let end = buf.indexOf(0, offset);
  if (end < 0) end = buf.length;
  return buf.subarray(offset, end).toString("utf8");
}

function decodeUleb128List(buf, offset, size) {
  const deltas = [];
  let pos = offset;
  const end = Math.min(buf.length, offset + size);
  while (pos < end) {
    let val = 0;
    let shift = 0;
    let byte = 0;
    do {
      if (pos >= end) break;
      byte = buf[pos++];
      val += (byte & 0x7f) * 2 ** shift;
      shift += 7;
    } while (byte & 0x80);
    if (val === 0) break; // 0 终止符，后续为对齐填充
    deltas.push(val);
  }
  return deltas;
}

export function parseMachO64(filePathOrMem) {
  const isMem = typeof filePathOrMem === "object" && filePathOrMem !== null && Buffer.isBuffer(filePathOrMem.buf);
  const filePath = isMem ? filePathOrMem.filePath : filePathOrMem;
  const buf = isMem ? filePathOrMem.buf : fs.readFileSync(filePath);
  const sha256 = crypto.createHash("sha256").update(buf).digest("hex");

  if (buf.length < 32) {
    throw new Error(`非法 Mach-O 文件（小于 32 字节）: ${filePath}`);
  }
  const magic = buf.readUInt32LE(0);
  if (magic !== MH_MAGIC_64) {
    throw new Error(`仅支持 64-bit little-endian Mach-O (0xfeedfacf)，实际=0x${magic.toString(16)}: ${filePath}`);
  }
  const cputype = buf.readInt32LE(4);
  const ncmds = buf.readUInt32LE(16);
  const sizeofcmds = buf.readUInt32LE(20);

  const strongDylibs = [];
  const weakDylibs = [];
  const sections = [];
  let symtab = null;
  let funcStartsInfo = null;

  let cmdOff = 32;
  const cmdsEnd = Math.min(buf.length, 32 + sizeofcmds);
  for (let i = 0; i < ncmds && cmdOff + 8 <= cmdsEnd; i += 1) {
    const cmd = buf.readUInt32LE(cmdOff);
    const cmdsize = buf.readUInt32LE(cmdOff + 4);
    if (cmdsize < 8 || cmdOff + cmdsize > cmdsEnd) break;

    if (cmd === LC_LOAD_DYLIB || cmd === LC_LOAD_WEAK_DYLIB) {
      const nameOff = buf.readUInt32LE(cmdOff + 8);
      const name = readCString(buf, cmdOff + nameOff);
      if (cmd === LC_LOAD_WEAK_DYLIB) weakDylibs.push(name);
      else strongDylibs.push(name);
    } else if (cmd === LC_SEGMENT_64 && cmdsize >= 72) {
      const segname = buf.subarray(cmdOff + 8, cmdOff + 24).toString("ascii").replace(/\0+$/u, "");
      const nsects = buf.readUInt32LE(cmdOff + 64);
      let sectOff = cmdOff + 72;
      for (let s = 0; s < nsects && sectOff + 80 <= cmdOff + cmdsize; s += 1) {
        const sectname = buf.subarray(sectOff, sectOff + 16).toString("ascii").replace(/\0+$/u, "");
        const size = Number(buf.readBigUInt64LE(sectOff + 40));
        const offset = buf.readUInt32LE(sectOff + 48);
        sections.push({ segname, sectname, size, offset });
        sectOff += 80;
      }
    } else if (cmd === LC_SYMTAB && cmdsize >= 24) {
      symtab = {
        symoff: buf.readUInt32LE(cmdOff + 8),
        nsyms: buf.readUInt32LE(cmdOff + 12),
        stroff: buf.readUInt32LE(cmdOff + 16),
        strsize: buf.readUInt32LE(cmdOff + 20),
      };
    } else if (cmd === LC_FUNCTION_STARTS && cmdsize >= 16) {
      funcStartsInfo = {
        dataoff: buf.readUInt32LE(cmdOff + 8),
        datasize: buf.readUInt32LE(cmdOff + 12),
      };
    }

    cmdOff += cmdsize;
  }

  // 解析外部定义符号（N_EXT=0x01 且 N_TYPE=0x0e N_SECT，非调试符号 N_STAB=0xe0）
  const exportedSymbols = [];
  if (symtab) {
    for (let i = 0; i < symtab.nsyms; i += 1) {
      const off = symtab.symoff + i * 16;
      if (off + 16 > buf.length) break;
      const nStrx = buf.readUInt32LE(off);
      const nType = buf[off + 4];
      const isStab = (nType & 0xe0) !== 0;
      const isExt = (nType & 0x01) !== 0;
      const typeBits = nType & 0x0e;
      if (!isStab && isExt && typeBits === 0x0e) {
        exportedSymbols.push(readCString(buf, symtab.stroff + nStrx));
      }
    }
  }

  const funcStartDeltas = funcStartsInfo
    ? decodeUleb128List(buf, funcStartsInfo.dataoff, funcStartsInfo.datasize)
    : [];

  const textSec = sections.find((s) => s.segname === "__TEXT" && s.sectname === "__text");
  let textNonZero = false;
  if (textSec && textSec.size > 0 && textSec.offset < buf.length) {
    const checkLen = Math.min(4096, textSec.size, buf.length - textSec.offset);
    for (let i = 0; i < checkLen; i += 1) {
      if (buf[textSec.offset + i] !== 0) {
        textNonZero = true;
        break;
      }
    }
  }

  return {
    filePath,
    sha256,
    size: buf.length,
    cputype,
    arch: cputype === 0x0100000c ? "arm64" : cputype === 0x01000007 ? "x64" : `0x${(cputype >>> 0).toString(16)}`,
    strongDylibs,
    weakDylibs,
    sections,
    textNonZero,
    exportedSymbols,
    functionStartsCount: funcStartDeltas.length,
  };
}

export function evaluateMachOBaseline({ macho, officialMacho = null, strict = false }) {
  const checks = [];
  const record = (id, pass, detail) => checks.push({ id, pass: Boolean(pass), detail });

  record(
    "macho.arch-64bit",
    macho.arch === "arm64" || macho.arch === "x64",
    `arch=${macho.arch} (cputype=${macho.cputype})`,
  );
  record(
    "macho.text-nonzero",
    macho.textNonZero,
    macho.textNonZero ? "__TEXT,__text head 4096 B non-zero" : "__TEXT,__text head 4096 B is all zeros",
  );
  record(
    "macho.function-starts",
    macho.functionStartsCount > 10,
    `LC_FUNCTION_STARTS decoded=${macho.functionStartsCount}`,
  );
  const hasNapiReg = macho.exportedSymbols.includes("_napi_register_module_v1");
  record(
    "macho.napi-register-export",
    hasNapiReg,
    hasNapiReg ? "_napi_register_module_v1 exported" : "missing _napi_register_module_v1",
  );

  const leakedIvars = macho.exportedSymbols.filter((s) => s.startsWith("_OBJC_IVAR_$_"));
  if (strict) {
    record(
      "macho.strict.no-leaked-objc-ivars",
      leakedIvars.length === 0,
      leakedIvars.length === 0
        ? "0 leaked _OBJC_IVAR_$_ exports"
        : `leaked ${leakedIvars.length} _OBJC_IVAR_$_ exports (sample: ${leakedIvars.slice(0, 4).join(", ")})`,
    );
    const sckWeak = macho.weakDylibs.some((d) => d.includes("ScreenCaptureKit"));
    const sckStrong = macho.strongDylibs.some((d) => d.includes("ScreenCaptureKit"));
    record(
      "macho.strict.screencapturekit-weak",
      sckWeak && !sckStrong,
      `ScreenCaptureKit weak=${sckWeak} strong=${sckStrong}`,
    );
  }

  if (officialMacho) {
    const offStrong = new Set(officialMacho.strongDylibs);
    const curStrong = new Set(macho.strongDylibs);
    const offWeak = new Set(officialMacho.weakDylibs);
    const curWeak = new Set(macho.weakDylibs);
    const missingStrong = [...offStrong].filter((d) => !curStrong.has(d));
    const extraStrong = [...curStrong].filter((d) => !offStrong.has(d));
    const missingWeak = [...offWeak].filter((d) => !curWeak.has(d));
    const extraWeak = [...curWeak].filter((d) => !offWeak.has(d));
    record(
      "official.dylibs-strong-weak",
      missingStrong.length === 0 && extraStrong.length === 0 && missingWeak.length === 0 && extraWeak.length === 0,
      `strong(miss=${missingStrong.length},extra=${extraStrong.length}) weak(miss=${missingWeak.length},extra=${extraWeak.length})`,
    );

    const offExps = new Set(officialMacho.exportedSymbols);
    const curExps = new Set(macho.exportedSymbols);
    const extraExps = [...curExps].filter((s) => !offExps.has(s));
    const missingExps = [...offExps].filter((s) => !curExps.has(s));
    record(
      "official.exported-symbols",
      extraExps.length === 0 && missingExps.length === 0,
      `official=${offExps.size} current=${curExps.size} extra=${extraExps.length} missing=${missingExps.length}`,
    );
  }

  const failed = checks.filter((c) => !c.pass);
  return {
    pass: failed.length === 0,
    addon: macho.filePath,
    sha256: macho.sha256,
    size: macho.size,
    arch: macho.arch,
    strict,
    strongDylibCount: macho.strongDylibs.length,
    weakDylibCount: macho.weakDylibs.length,
    exportedSymbolCount: macho.exportedSymbols.length,
    functionStartsCount: macho.functionStartsCount,
    checks,
  };
}

export function runSelfTest() {
  const pkgRoot = path.resolve(path.dirname(import.meta.filename), "..");
  const curPath = path.join(pkgRoot, "native/ax_native_mac.node");
  const baseBuf = fs.readFileSync(curPath);
  const baseMacho = parseMachO64({ filePath: curPath, buf: baseBuf });

  // 正向对照（非 strict）：当前入库 mac addon 应通过基础 Mach-O 解析门
  const positive = evaluateMachOBaseline({ macho: baseMacho, strict: false });
  if (!positive.pass) {
    throw new Error(`self-test positive failed: ${JSON.stringify(positive.checks.filter((c) => !c.pass))}`);
  }

  // 变异体 1：破坏魔数
  const m1 = Buffer.from(baseBuf);
  m1.writeUInt32LE(0xdeadbeef, 0);
  let m1Caught = false;
  try {
    parseMachO64({ filePath: "<mutant:M1_bad_magic>", buf: m1 });
  } catch {
    m1Caught = true;
  }

  // 变异体 2：__TEXT,__text 首 4096 B 清零
  const m2 = Buffer.from(baseBuf);
  const textSec = baseMacho.sections.find((s) => s.segname === "__TEXT" && s.sectname === "__text");
  m2.fill(0, textSec.offset, textSec.offset + 4096);
  const r2 = evaluateMachOBaseline({ macho: parseMachO64({ filePath: "<mutant:M2_text_zero>", buf: m2 }), strict: false });

  // 变异体 3：篡改 _napi_register_module_v1 导出名
  const m3 = Buffer.from(baseBuf);
  const needle = Buffer.from("_napi_register_module_v1", "ascii");
  const idx = m3.indexOf(needle);
  if (idx < 0) throw new Error("self-test: _napi_register_module_v1 not found");
  Buffer.from("_napi_register_module_X1", "ascii").copy(m3, idx);
  const r3 = evaluateMachOBaseline({ macho: parseMachO64({ filePath: "<mutant:M3_export_name>", buf: m3 }), strict: false });

  // 变异体 4：strict 模式拦截当前入库件的 _OBJC_IVAR_$_ 泄漏与 ScreenCaptureKit 强链
  const r4 = evaluateMachOBaseline({ macho: baseMacho, strict: true });

  const results = [
    { name: "M1_bad_magic", caught: m1Caught, failedIds: m1Caught ? ["parse.magic"] : [] },
    { name: "M2_text_zero", caught: !r2.pass, failedIds: r2.checks.filter((c) => !c.pass).map((c) => c.id) },
    { name: "M3_export_name", caught: !r3.pass, failedIds: r3.checks.filter((c) => !c.pass).map((c) => c.id) },
    { name: "M4_strict_leaked_ivars_and_weak_dylib", caught: !r4.pass, failedIds: r4.checks.filter((c) => !c.pass).map((c) => c.id) },
  ];
  const uncaught = results.filter((r) => !r.caught);
  return { pass: uncaught.length === 0, total: results.length, caught: results.length - uncaught.length, results };
}

function parseArgs(argv) {
  const opts = { addon: undefined, official: undefined, strict: false, json: false, selfTest: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--strict") opts.strict = true;
    else if (a === "--json") opts.json = true;
    else if (a === "--self-test") opts.selfTest = true;
    else if (a === "--addon") opts.addon = argv[++i];
    else if (a.startsWith("--addon=")) opts.addon = a.slice("--addon=".length);
    else if (a === "--official") opts.official = argv[++i];
    else if (a.startsWith("--official=")) opts.official = a.slice("--official=".length);
    else if (!a.startsWith("--") && !opts.addon) opts.addon = a;
    else throw new Error(`未知参数: ${a}`);
  }
  return opts;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.selfTest) {
    const st = runSelfTest();
    if (opts.json) console.log(JSON.stringify(st, null, 2));
    else {
      for (const r of st.results) {
        console.log(`  ${r.caught ? "PASS" : "FAIL"} ${r.name}: caught=${r.caught} [${r.failedIds.join(", ")}]`);
      }
      console.log(`\nMach-O 门禁自检${st.pass ? "通过 ✓" : "失败 ✗"} (${st.caught}/${st.total} 变异体必红)`);
    }
    process.exit(st.pass ? 0 : 1);
  }
  if (!opts.addon) {
    console.error("用法: node check-mac-macho-baseline.mjs --addon <path> [--official <path>] [--strict] [--json] | --self-test");
    process.exit(2);
  }
  const macho = parseMachO64(path.resolve(opts.addon));
  const officialMacho = opts.official ? parseMachO64(path.resolve(opts.official)) : null;
  const rep = evaluateMachOBaseline({ macho, officialMacho, strict: opts.strict });
  if (opts.json) {
    console.log(JSON.stringify(rep, null, 2));
  } else {
    console.log(
      `[MACHO-BASELINE] addon=${rep.addon} (${rep.size} B) arch=${rep.arch} strict=${rep.strict} exports=${rep.exportedSymbolCount} funcStarts=${rep.functionStartsCount}`,
    );
    for (const c of rep.checks) {
      console.log(`  ${c.pass ? "PASS" : "FAIL"} ${c.id}: ${c.detail}`);
    }
    const passed = rep.checks.filter((c) => c.pass).length;
    console.log(`\nMach-O 基线门禁${rep.pass ? "通过 ✓" : "失败 ✗"} (${passed}/${rep.checks.length})`);
  }
  process.exit(rep.pass ? 0 : 1);
}

const isEntry =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename);
if (isEntry) main();
