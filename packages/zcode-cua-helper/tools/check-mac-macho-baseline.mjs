#!/usr/bin/env node
/**
 * macOS Mach-O 64-bit 静态基线门禁（零外部依赖，纯 Node.js 字节解析）。
 *
 * 解析 load commands：LC_LOAD_DYLIB / LC_LOAD_WEAK_DYLIB / 其它 dylib 链接命令、LC_SEGMENT_64 的
 * 段与节（名字 + 权限位）、LC_SYMTAB 的外部定义符号、LC_FUNCTION_STARTS（ULEB128 增量列表）。
 *
 * 口径（S1 返修）：
 *   · 解析不出来一律抛错：名字没有终止符、符号表 / 函数起始表越界、load command 畸形或遍历不完整，
 *     都不再静默收尾——静默截断的符号表会让「_OBJC_IVAR_$_ 泄漏」检查假绿；
 *   · dylib 链接命令全部入账（强 / 弱 / 其它）：官方 4.2.0 只有强与弱两种，出现惰性 / 重导出 /
 *     向上链接即判红，不再被静默丢弃；
 *   · 与官方的逐项比对（dylib 强弱集合、外部定义符号、节的序列与权限位）需要参照：--official 二进制，
 *     或由官方二进制导出的契约（--official-contract / 仓内缺省 official-4.2.0-mac.contract.json）。
 *     没有参照时只做结构自检，比对项不出现；
 *   · --strict 追加三条不依赖参照的红线：不得泄漏 _OBJC_IVAR_$_ 导出、ScreenCaptureKit 必须弱链接、
 *     不得有其它 dylib 链接类型（官方 4.2.0 的实测形态）。
 *
 * 用法：
 *   node tools/check-mac-macho-baseline.mjs --addon <path> [--official <path>] [--official-contract <path>]
 *        [--strict] [--self-only] [--json]
 *   --self-only：显式不用任何官方参照，只做结构自检（诊断用；比对项不会出现）。
 *   node tools/check-mac-macho-baseline.mjs --self-test [--json]
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import {
  contractView,
  defaultContractPath,
  loadContract,
  verifyContractAgainstBinary,
} from "./check-mac-macho-contract.mjs";
import { runMachOSelfTest } from "./check-mac-macho-selftest.mjs";
import { printSelfTest } from "./selftest-harness.mjs";

const MH_MAGIC_64 = 0xfeedfacf;
const LC_SYMTAB = 0x02;
const LC_LOAD_DYLIB = 0x0c;
const LC_LAZY_LOAD_DYLIB = 0x20;
const LC_LOAD_WEAK_DYLIB = 0x80000018;
const LC_REEXPORT_DYLIB = 0x8000001f;
const LC_LOAD_UPWARD_DYLIB = 0x80000023;
const LC_SEGMENT_64 = 0x19;
const LC_FUNCTION_STARTS = 0x26;
const N_STAB = 0xe0;
const N_PEXT = 0x10;
const N_TYPE = 0x0e;
const N_EXT = 0x01;
const N_ABS = 0x02;
const N_SECT = 0x0e;
const OTHER_DYLIB_COMMANDS = new Map([
  [LC_LAZY_LOAD_DYLIB, "LC_LAZY_LOAD_DYLIB"],
  [LC_REEXPORT_DYLIB, "LC_REEXPORT_DYLIB"],
  [LC_LOAD_UPWARD_DYLIB, "LC_LOAD_UPWARD_DYLIB"],
]);

const isDylibCommand = (cmd) =>
  cmd === LC_LOAD_DYLIB || cmd === LC_LOAD_WEAK_DYLIB || OTHER_DYLIB_COMMANDS.has(cmd);
const pad16 = (buf, at) => buf.subarray(at, at + 16).toString("ascii").replace(/\0+$/u, "");

// 读 NUL 结尾的串；越界或到 limit 前没有终止符都抛错，不返回空串。
function readCString(buf, offset, what, limit = buf.length) {
  if (!Number.isInteger(offset) || offset < 0 || offset >= limit) {
    throw new Error(`${what}的偏移越界：${offset}`);
  }
  const end = buf.indexOf(0, offset);
  if (end < 0 || end >= limit) throw new Error(`${what}在允许范围末尾前没有终止符（@${offset}）`);
  return buf.subarray(offset, end).toString("utf8");
}

function decodeUleb128List(buf, offset, size) {
  const deltas = [];
  let pos = offset;
  const end = offset + size;
  while (pos < end) {
    let val = 0;
    let shift = 0;
    let terminated = false;
    do {
      // 一个 ULEB128 值跨过了数据末尾：不当作解码完成，直接拒绝。
      if (pos >= end) throw new Error("LC_FUNCTION_STARTS 的 ULEB128 值在数据末尾被截断");
      const byte = buf[pos++];
      val += (byte & 0x7f) * 2 ** shift;
      shift += 7;
      if (!(byte & 0x80)) terminated = true;
    } while (!terminated);
    if (val === 0) return deltas; // 0 终止符，其后是对齐填充
    deltas.push(val);
  }
  // 走到数据末尾仍没见到 0 终止符：列表不完整。
  throw new Error("LC_FUNCTION_STARTS 在数据末尾前没有 0 终止符");
}

export function parseMachO64(filePathOrMem) {
  const isMem = typeof filePathOrMem === "object" && filePathOrMem !== null && Buffer.isBuffer(filePathOrMem.buf);
  const filePath = isMem ? filePathOrMem.filePath : filePathOrMem;
  const buf = isMem ? filePathOrMem.buf : fs.readFileSync(filePath);
  const sha256 = crypto.createHash("sha256").update(buf).digest("hex");
  if (buf.length < 32) throw new Error(`非法 Mach-O 文件（小于 32 字节）: ${filePath}`);
  const magic = buf.readUInt32LE(0);
  if (magic !== MH_MAGIC_64) {
    throw new Error(`仅支持 64-bit little-endian Mach-O (0xfeedfacf)，实际=0x${magic.toString(16)}: ${filePath}`);
  }
  const cputype = buf.readInt32LE(4);
  const headerFlags = buf.readUInt32LE(24);
  const ncmds = buf.readUInt32LE(16);
  const sizeofcmds = buf.readUInt32LE(20);
  if (32 + sizeofcmds > buf.length) throw new Error(`load commands 越界（sizeofcmds=${sizeofcmds}）: ${filePath}`);

  const strongDylibs = [];
  const weakDylibs = [];
  const otherDylibs = [];
  const sections = [];
  let symtab = null;
  let funcStartsInfo = null;

  let cmdOff = 32;
  const cmdsEnd = 32 + sizeofcmds;
  let walked = 0;
  for (; walked < ncmds; walked += 1) {
    if (cmdOff + 8 > cmdsEnd) throw new Error(`load command #${walked} 越过 sizeofcmds`);
    const cmd = buf.readUInt32LE(cmdOff);
    const cmdsize = buf.readUInt32LE(cmdOff + 4);
    if (cmdsize < 8 || (cmdsize & 3) !== 0 || cmdOff + cmdsize > cmdsEnd) {
      throw new Error(`load command #${walked}（cmd=0x${cmd.toString(16)}）的 cmdsize 非法：${cmdsize}`);
    }
    if (isDylibCommand(cmd)) {
      const nameOff = buf.readUInt32LE(cmdOff + 8);
      // dylib.name.offset 相对本条 load command 起点，名字必须整条落在本命令内。
      const name = readCString(buf, cmdOff + nameOff, "dylib 名", cmdOff + cmdsize);
      if (cmd === LC_LOAD_DYLIB) strongDylibs.push(name);
      else if (cmd === LC_LOAD_WEAK_DYLIB) weakDylibs.push(name);
      else otherDylibs.push({ cmd: OTHER_DYLIB_COMMANDS.get(cmd), name });
    } else if (cmd === LC_SEGMENT_64) {
      if (cmdsize < 72) throw new Error(`LC_SEGMENT_64 的 cmdsize 过小：${cmdsize}`);
      const segname = pad16(buf, cmdOff + 8);
      const nsects = buf.readUInt32LE(cmdOff + 64);
      if (72 + nsects * 80 > cmdsize) {
        throw new Error(`段 ${segname} 的节数 ${nsects} 超出 load command 大小 ${cmdsize}`);
      }
      let sectOff = cmdOff + 72;
      for (let s = 0; s < nsects; s += 1) {
        sections.push({
          segname,
          sectname: pad16(buf, sectOff),
          addr: Number(buf.readBigUInt64LE(sectOff + 32)),
          size: Number(buf.readBigUInt64LE(sectOff + 40)),
          offset: buf.readUInt32LE(sectOff + 48),
          align: buf.readUInt32LE(sectOff + 52),
          flags: buf.readUInt32LE(sectOff + 64),
        });
        sectOff += 80;
      }
    } else if (cmd === LC_SYMTAB) {
      if (cmdsize < 24) throw new Error(`LC_SYMTAB 的 cmdsize 过小：${cmdsize}`);
      symtab = {
        symoff: buf.readUInt32LE(cmdOff + 8),
        nsyms: buf.readUInt32LE(cmdOff + 12),
        stroff: buf.readUInt32LE(cmdOff + 16),
        strsize: buf.readUInt32LE(cmdOff + 20),
      };
    } else if (cmd === LC_FUNCTION_STARTS) {
      if (cmdsize < 16) throw new Error(`LC_FUNCTION_STARTS 的 cmdsize 过小：${cmdsize}`);
      funcStartsInfo = { dataoff: buf.readUInt32LE(cmdOff + 8), datasize: buf.readUInt32LE(cmdOff + 12) };
    }
    cmdOff += cmdsize;
  }
  if (cmdOff !== cmdsEnd) {
    throw new Error(`load commands 总大小与 sizeofcmds 不符：遍历到 ${cmdOff}，声明 ${cmdsEnd}`);
  }

  // 外部定义符号（nm -gU 口径）：非调试、external、已定义（落在某个节内 N_SECT，或绝对 N_ABS）。
  // 私有外部（N_PEXT）不计：它们不进入导出面。
  const exportedSymbols = [];
  if (symtab) {
    const { symoff, nsyms, stroff, strsize } = symtab;
    if (nsyms > 0 && symoff + nsyms * 16 > buf.length) {
      throw new Error(`符号表越界：symoff=${symoff}, nsyms=${nsyms}`);
    }
    if (strsize > 0 && stroff + strsize > buf.length) {
      throw new Error(`字符串表越界：stroff=${stroff}, strsize=${strsize}`);
    }
    for (let i = 0; i < nsyms; i += 1) {
      const off = symoff + i * 16;
      const nStrx = buf.readUInt32LE(off);
      const nType = buf[off + 4];
      const typeBits = nType & N_TYPE;
      const defined = typeBits === N_SECT || typeBits === N_ABS;
      if (nType & N_STAB || !(nType & N_EXT) || nType & N_PEXT || !defined) continue;
      exportedSymbols.push(readCString(buf, stroff + nStrx, "符号名", stroff + strsize));
    }
  }
  if (funcStartsInfo) {
    const { dataoff, datasize } = funcStartsInfo;
    if (datasize > 0 && dataoff + datasize > buf.length) {
      throw new Error(`LC_FUNCTION_STARTS 越界：dataoff=${dataoff}, datasize=${datasize}`);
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
    headerFlags,
    strongDylibs,
    weakDylibs,
    otherDylibs,
    sections,
    textNonZero,
    exportedSymbols,
    functionStartsCount: funcStartDeltas.length,
  };
}

const notIn = (a, b) => a.filter((x) => !b.has(x));
const list = (items, max = 4) => `${items.length} [${items.slice(0, max).join(", ")}${items.length > max ? ", …" : ""}]`;

// 门禁判定。reference：官方参照（--official 二进制的解析结果，或契约视图）；没有则只做结构自检。
export function evaluateMachOBaseline({ macho, officialMacho = null, strict = false }) {
  const checks = [];
  const record = (id, pass, detail) => checks.push({ id, pass: Boolean(pass), detail });

  record(
    "macho.arch-64bit",
    macho.arch === "arm64" || macho.arch === "x64",
    `arch=${macho.arch} (cputype=0x${(macho.cputype >>> 0).toString(16)})`,
  );
  record(
    "macho.text-nonzero",
    macho.textNonZero,
    macho.textNonZero ? "__TEXT,__text head 4096 B non-zero" : "__TEXT,__text head 4096 B is all zeros",
  );
  record(
    "macho.function-starts",
    // 条数须大于 10，保持主线上原本的条件。S1 返修的在途稿曾把它降到 0，没有任何依据，也没有登记——
    // 官方件与我方件都解码出一千多条，降门槛只会让「表被截成合法的短表」这种情况漏过；
    // 自检里的 MM9b 专门盯这一段（截到只剩 3 条、能正常解析的表，必须由这一项拦下）。
    macho.functionStartsCount > 10,
    `LC_FUNCTION_STARTS decoded=${macho.functionStartsCount}（须大于 10）`,
  );
  const hasNapiReg = macho.exportedSymbols.includes("_napi_register_module_v1");
  record(
    "macho.napi-register-export",
    hasNapiReg,
    hasNapiReg ? "_napi_register_module_v1 exported" : "missing _napi_register_module_v1",
  );

  if (strict) {
    const leakedIvars = macho.exportedSymbols.filter((s) => s.startsWith("_OBJC_IVAR_$_"));
    record(
      "macho.strict.no-leaked-objc-ivars",
      leakedIvars.length === 0,
      leakedIvars.length === 0
        ? "0 leaked _OBJC_IVAR_$_ exports"
        : `leaked ${list(leakedIvars)} _OBJC_IVAR_$_ exports`,
    );
    const sckWeak = macho.weakDylibs.some((d) => d.includes("ScreenCaptureKit"));
    const sckStrong = macho.strongDylibs.some((d) => d.includes("ScreenCaptureKit"));
    record(
      "macho.strict.screencapturekit-weak",
      sckWeak && !sckStrong,
      `ScreenCaptureKit weak=${sckWeak} strong=${sckStrong}`,
    );
    record(
      "macho.strict.no-other-dylib-links",
      macho.otherDylibs.length === 0,
      macho.otherDylibs.length === 0
        ? "0 lazy / re-export / upward dylib links"
        : `unexpected dylib link types: ${macho.otherDylibs.map((d) => `${d.cmd} ${d.name}`).join(", ")}`,
    );
  }

  if (officialMacho) {
    const offStrong = new Set(officialMacho.strongDylibs);
    const curStrong = new Set(macho.strongDylibs);
    const offWeak = new Set(officialMacho.weakDylibs);
    const curWeak = new Set(macho.weakDylibs);
    const missingStrong = notIn(officialMacho.strongDylibs, curStrong);
    const extraStrong = notIn(macho.strongDylibs, offStrong);
    const missingWeak = notIn(officialMacho.weakDylibs, curWeak);
    const extraWeak = notIn(macho.weakDylibs, offWeak);
    record(
      "official.dylibs-strong-weak",
      missingStrong.length === 0 && extraStrong.length === 0 && missingWeak.length === 0 && extraWeak.length === 0,
      `strong(miss=${list(missingStrong)}, extra=${list(extraStrong)}) weak(miss=${list(missingWeak)}, extra=${list(extraWeak)})`,
    );

    const offExps = new Set(officialMacho.exportedSymbols);
    const curExps = new Set(macho.exportedSymbols);
    const extraExps = notIn(macho.exportedSymbols, offExps);
    const missingExps = notIn(officialMacho.exportedSymbols, curExps);
    record(
      "official.exported-symbols",
      extraExps.length === 0 && missingExps.length === 0,
      `official=${offExps.size}, current=${curExps.size}, extra=${list(extraExps)}, missing=${list(missingExps)}`,
    );

    // 节区基线：段的序列、节的名字序列与权限位逐项相等。大小与地址不在这里比（S3a 的独立口径）。
    const key = (s) => `${s.segname},${s.sectname}`;
    const offSecs = officialMacho.sections ?? [];
    const curSecs = macho.sections ?? [];
    const diffs = [];
    const n = Math.max(offSecs.length, curSecs.length);
    for (let i = 0; i < n; i += 1) {
      const a = offSecs[i];
      const b = curSecs[i];
      if (!a || !b) {
        diffs.push(`#${i}: official=${a ? key(a) : "(none)"}, current=${b ? key(b) : "(none)"}`);
        continue;
      }
      if (key(a) !== key(b)) diffs.push(`#${i}: official=${key(a)}, current=${key(b)}`);
      else if (a.flags !== b.flags) {
        diffs.push(`#${i} ${key(a)}: flags official=0x${a.flags.toString(16)}, current=0x${b.flags.toString(16)}`);
      }
    }
    record(
      "official.sections",
      diffs.length === 0,
      diffs.length === 0
        ? `${curSecs.length}/${offSecs.length} 节的序列与权限位逐项一致`
        : `${diffs.length} 处节区差异：${diffs.slice(0, 5).join("; ")}`,
    );
    const otherOff = (officialMacho.otherDylibs ?? []).length;
    record(
      "official.other-dylib-links",
      otherOff === 0 && macho.otherDylibs.length === 0,
      `official=${otherOff}, current=${macho.otherDylibs.length}`,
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
    otherDylibCount: macho.otherDylibs.length,
    sectionCount: macho.sections.length,
    exportedSymbolCount: macho.exportedSymbols.length,
    functionStartsCount: macho.functionStartsCount,
    checks,
  };
}

// 对外的自检入口（与 check-win-pe-baseline.mjs 的 runSelfTest 同形）。
export function runSelfTest() {
  return runMachOSelfTest({ parseMachO64, evaluateMachO, loadContract });
}

function parseArgs(argv) {
  const opts = {
    addon: undefined,
    official: undefined,
    officialContract: undefined,
    strict: false,
    selfOnly: false,
    json: false,
    selfTest: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    const value = (name) => {
      const v = argv[i + 1];
      if (v === undefined || v.startsWith("--")) throw new Error(`参数 ${name} 缺少取值`);
      i += 1;
      return v;
    };
    if (a === "--strict") opts.strict = true;
    else if (a === "--self-only") opts.selfOnly = true;
    else if (a === "--json") opts.json = true;
    else if (a === "--self-test") opts.selfTest = true;
    else if (a === "--addon") opts.addon = value(a);
    else if (a.startsWith("--addon=")) opts.addon = a.slice("--addon=".length);
    else if (a === "--official") opts.official = value(a);
    else if (a.startsWith("--official=")) opts.official = a.slice("--official=".length);
    else if (a === "--official-contract") opts.officialContract = value(a);
    else if (a.startsWith("--official-contract=")) opts.officialContract = a.slice("--official-contract=".length);
    else if (!a.startsWith("--") && !opts.addon) opts.addon = a;
    else throw new Error(`未知参数: ${a}`);
  }
  return opts;
}

const packageRoot = path.resolve(path.dirname(import.meta.filename), "..");

// 完整评估：解析 + 参照一致性 + 门禁判定，返回带一致性与架构检查的报告。
export function evaluateMachO({ macho, officialMacho = null, officialContract = null, strict = false }) {
  const extra = [];
  const note = (id, pass, detail) => extra.push({ id, pass: Boolean(pass), detail });
  if (officialMacho && officialContract) {
    const verdict = verifyContractAgainstBinary(officialContract, officialMacho);
    note(
      "official.contract-consistent",
      verdict.ok,
      verdict.ok
        ? "契约事实与官方二进制逐字段一致"
        : `契约与官方二进制有 ${verdict.differences.length} 处事实差异：${verdict.differences.join(", ")}`,
    );
    note(
      "official.source-matches-contract",
      verdict.sourceMatches,
      verdict.sourceMatches
        ? `参照件即契约登记的官方件（sha256 ${officialContract.source.sha256.slice(0, 12)}…）`
        : `参照件 sha256=${officialMacho.sha256.slice(0, 12)}… 与契约登记的 ${officialContract.source.sha256.slice(0, 12)}… 不同（不是同一份官方件）`,
    );
  }
  const reference = officialMacho ?? (officialContract ? contractView(officialContract) : null);
  if (officialContract) {
    note("official.contract-arch", officialContract.arch === macho.arch, `contract.arch=${officialContract.arch}, addon arch=${macho.arch}`);
  }
  const report = evaluateMachOBaseline({ macho, officialMacho: reference, strict });
  report.checks = [...report.checks, ...extra];
  report.pass = report.checks.every((c) => c.pass);
  report.official = reference
    ? { kind: reference.kind ?? "binary", sha256: reference.sha256 }
    : null;
  return report;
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
      console.error(`Mach-O 门禁自检无法执行：${String(error?.message ?? error)}`);
      process.exit(1);
    }
    printSelfTest(st, { json: opts.json, label: "Mach-O 门禁" });
    process.exit(st.pass ? 0 : 1);
  }
  if (!opts.addon) {
    console.error(
      "用法: node check-mac-macho-baseline.mjs --addon <path> [--official <官方 .node>] [--official-contract <契约.json>] [--strict] [--json] | --self-test\n" +
        "  未给参照时使用仓内 native/reverse/baseline/official-4.2.0-mac.contract.json（存在才用）。",
    );
    process.exit(2);
  }
  const addonPath = path.resolve(opts.addon);
  if (!fs.existsSync(addonPath)) {
    console.error(`addon 文件不存在: ${addonPath}`);
    process.exit(2);
  }
  let macho;
  let officialMacho = null;
  let officialContract = null;
  try {
    macho = parseMachO64(addonPath);
    if (opts.official) {
      const officialPath = path.resolve(opts.official);
      if (!fs.existsSync(officialPath)) throw new Error(`official 参照文件不存在: ${officialPath}`, { cause: "usage" });
      officialMacho = parseMachO64(officialPath);
    }
    if (opts.selfOnly && (opts.official || opts.officialContract)) {
      throw new Error("--self-only 不能与 --official / --official-contract 同时使用", { cause: "usage" });
    }
    const contractPath = opts.selfOnly ? null : (opts.officialContract ?? defaultContractPath(packageRoot));
    if (opts.officialContract && !fs.existsSync(path.resolve(opts.officialContract))) {
      throw new Error(`官方参照契约不存在: ${path.resolve(opts.officialContract)}`, { cause: "usage" });
    }
    if (contractPath && fs.existsSync(contractPath)) officialContract = loadContract(contractPath);
  } catch (error) {
    console.error(
      error?.cause === "usage"
        ? String(error.message)
        : `Mach-O 解析被拒绝：${String(error?.message ?? error)}`,
    );
    process.exit(error?.cause === "usage" ? 2 : 1);
  }
  const report = evaluateMachO({ macho, officialMacho, officialContract, strict: opts.strict });
  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(
      `[MACHO-BASELINE] addon=${report.addon} (${report.size} B) arch=${report.arch} strict=${report.strict} ` +
        `dylibs=${report.strongDylibCount}+${report.weakDylibCount}weak exports=${report.exportedSymbolCount} ` +
        `funcStarts=${report.functionStartsCount} sections=${report.sectionCount} reference=${report.official?.kind ?? "none"}`,
    );
    for (const c of report.checks) console.log(`  ${c.pass ? "PASS" : "FAIL"} ${c.id}: ${c.detail}`);
    console.log(`\nMach-O 基线门禁${report.pass ? "通过 ✓" : "失败 ✗"} (${report.checks.filter((c) => c.pass).length}/${report.checks.length})`);
  }
  process.exit(report.pass ? 0 : 1);
}

const isEntry = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename);
if (isEntry) main();
