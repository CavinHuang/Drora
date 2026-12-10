// Mach-O 门禁自检：与 PE 侧共用一套「可归因」规则（selftest-harness.mjs）。
// 干净底件：当前入库 mac addon 的内存副本，把两处已知与官方不一致的形态就地改成官方形态——
//   ① ScreenCaptureKit 由强链改成弱链（load command 就地改写，长度不变）；
//   ② 字符串表里的 _OBJC_IVAR_$_ 改成等长的 _OBJC_XVAR_$_。
// 这样 strict 红线在底件上通过，随后每个变异体各改回一处，必须恰好由针对它的检查拦下。
// 我方件真修好之后这两个补丁自动变成空操作，自检不需要跟着改。
// 对照：PC = 阳性（必须全过），NC = 阴性（必须在指定项上红，即当前已知的与官方不一致项）。
// 依赖本机官方 4.2.0 mac addon 的对照是可选的：没有时单列为未执行，严格模式下判失败。
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { resolveOfficialReference } from "../../zcode-cua/tools/official-reference.mjs";
import { printSelfTest, runAttributedCases, summarizeResults } from "./selftest-harness.mjs";

const LC_SYMTAB = 0x02;
const LC_LOAD_DYLIB = 0x0c;
const LC_LAZY_LOAD_DYLIB = 0x20;
const LC_LOAD_WEAK_DYLIB = 0x80000018;
const LC_SEGMENT_64 = 0x19;
const LC_FUNCTION_STARTS = 0x26;

const pad16 = (buf, at) => buf.subarray(at, at + 16).toString("ascii").replace(/\0+$/u, "");
const cstr = (buf, at) => buf.subarray(at, buf.indexOf(0, at)).toString("utf8");

// 各类表在文件里的位置。范围已由 parseMachO64 校验过，这里只取偏移。
export function machoLocations(buf) {
  const ncmds = buf.readUInt32LE(16);
  const dylibs = [];
  const sections = [];
  let symtab = null;
  let funcStarts = null;
  let off = 32;
  for (let i = 0; i < ncmds; i += 1) {
    const cmd = buf.readUInt32LE(off);
    const cmdsize = buf.readUInt32LE(off + 4);
    if (cmd === LC_LOAD_DYLIB || cmd === LC_LOAD_WEAK_DYLIB || cmd === LC_LAZY_LOAD_DYLIB) {
      dylibs.push({ cmdOff: off, cmd, nameOff: off + buf.readUInt32LE(off + 8) });
    } else if (cmd === LC_SEGMENT_64) {
      const segname = pad16(buf, off + 8);
      const nsects = buf.readUInt32LE(off + 64);
      for (let s = 0; s < nsects; s += 1) {
        const sectOff = off + 72 + s * 80;
        sections.push({
          sectOff,
          segname,
          sectname: pad16(buf, sectOff),
          offset: buf.readUInt32LE(sectOff + 48),
        });
      }
    } else if (cmd === LC_SYMTAB) {
      symtab = {
        cmdOff: off,
        symoff: buf.readUInt32LE(off + 8),
        nsyms: buf.readUInt32LE(off + 12),
        stroff: buf.readUInt32LE(off + 16),
        strsize: buf.readUInt32LE(off + 20),
      };
    } else if (cmd === LC_FUNCTION_STARTS) {
      funcStarts = { cmdOff: off, dataoff: buf.readUInt32LE(off + 8), datasize: buf.readUInt32LE(off + 12) };
    }
    off += cmdsize;
  }
  if (!symtab || !funcStarts) throw new Error("自检需要 LC_SYMTAB 与 LC_FUNCTION_STARTS 都在场");
  return { dylibs, sections, symtab, funcStarts };
}

// 外部定义符号（与解析器同口径）及其名字在文件里的绝对偏移。
function exportedNameOffsets(buf) {
  const { symtab } = machoLocations(buf);
  const out = [];
  for (let i = 0; i < symtab.nsyms; i += 1) {
    const off = symtab.symoff + i * 16;
    const nStrx = buf.readUInt32LE(off);
    const nType = buf[off + 4];
    const typeBits = nType & 0x0e;
    if ((nType & 0xe0) !== 0 || (nType & 0x01) === 0 || (nType & 0x10) !== 0) continue;
    if (typeBits !== 0x0e && typeBits !== 0x02) continue;
    const at = symtab.stroff + nStrx;
    out.push({ name: cstr(buf, at), at, entryOff: off });
  }
  return out;
}

const replaceAscii = (buf, from, to) => {
  if (from.length !== to.length) throw new Error(`等长改名要求长度相同：${from} / ${to}`);
  const needle = Buffer.from(from, "ascii");
  const repl = Buffer.from(to, "ascii");
  let count = 0;
  let pos = 0;
  while ((pos = buf.indexOf(needle, pos)) >= 0) {
    repl.copy(buf, pos);
    pos += needle.length;
    count += 1;
  }
  return count;
};

// 干净底件。
export function makeCleanBase(src) {
  const out = Buffer.from(src);
  const { dylibs, symtab } = machoLocations(out);
  for (const d of dylibs) {
    if (d.cmd === LC_LOAD_DYLIB && cstr(out, d.nameOff).includes("ScreenCaptureKit")) {
      out.writeUInt32LE(LC_LOAD_WEAK_DYLIB, d.cmdOff);
    }
  }
  const table = out.subarray(symtab.stroff, symtab.stroff + symtab.strsize);
  replaceAscii(table, "_OBJC_IVAR_$_", "_OBJC_XVAR_$_");
  return out;
}

// 变异器单独导出：回归测试复用同一份变异构造。
export const mutators = {
  badMagic: () => (src) => {
    const out = Buffer.from(src);
    out.writeUInt32LE(0xdeadbeef, 0);
    return out;
  },
  textWipe4k: () => (src) => {
    const out = Buffer.from(src);
    const text = machoLocations(out).sections.find((s) => s.segname === "__TEXT" && s.sectname === "__text");
    out.fill(0, text.offset, text.offset + 4096);
    return out;
  },
  exportName: () => (src) => {
    const out = Buffer.from(src);
    if (replaceAscii(out, "_napi_register_module_v1", "_napi_register_module_X1") === 0) {
      throw new Error("self-test needle not found: _napi_register_module_v1");
    }
    return out;
  },
  // 只改某一条 dylib 链接命令里的名字（等长），不动别处的同名字符串。
  dylibRename: (from, to) => (src) => {
    const out = Buffer.from(src);
    const d = machoLocations(out).dylibs.find((x) => cstr(out, x.nameOff).endsWith(from));
    if (!d) throw new Error(`self-test: 没有以 ${from} 结尾的 dylib 名`);
    out.write(to, d.nameOff + cstr(out, d.nameOff).length - from.length, "ascii");
    return out;
  },
  screencapturekitStrong: () => (src) => {
    const out = Buffer.from(src);
    const d = machoLocations(out).dylibs.find((x) => x.cmd === LC_LOAD_WEAK_DYLIB && cstr(out, x.nameOff).includes("ScreenCaptureKit"));
    if (!d) throw new Error("self-test: 干净底件里没有弱链接的 ScreenCaptureKit");
    out.writeUInt32LE(LC_LOAD_DYLIB, d.cmdOff);
    return out;
  },
  // 注入一处泄漏：把一个够长的导出符号名的前缀改成 _OBJC_IVAR_$_leak（不改长度）。
  objcIvarLeak: () => (src) => {
    const out = Buffer.from(src);
    const target = exportedNameOffsets(out).find(
      (e) => e.name.length >= 15 && !e.name.startsWith("_napi_") && !e.name.startsWith("_OBJC_IVAR_$_"),
    );
    if (!target) throw new Error("self-test: 找不到够长的导出符号名用于注入");
    out.write("_OBJC_IVAR_$_leak", target.at, "ascii");
    return out;
  },
  lazyDylib: () => (src) => {
    const out = Buffer.from(src);
    const d = machoLocations(out).dylibs.find(
      (x) => x.cmd === LC_LOAD_DYLIB && !cstr(out, x.nameOff).includes("ScreenCaptureKit"),
    );
    if (!d) throw new Error("self-test: 没有可改成惰性链接的 dylib");
    out.writeUInt32LE(LC_LAZY_LOAD_DYLIB, d.cmdOff);
    return out;
  },
  sectionFlag: (segname, sectname, mask) => (src) => {
    const out = Buffer.from(src);
    const s = machoLocations(out).sections.find((x) => x.segname === segname && x.sectname === sectname);
    if (!s) throw new Error(`self-test: 找不到节 ${segname},${sectname}`);
    // JS 位异或得到有符号 32 位数，写回前转回无符号。
    out.writeUInt32LE((out.readUInt32LE(s.sectOff + 64) ^ mask) >>> 0, s.sectOff + 64);
    return out;
  },
  // 把 LC_FUNCTION_STARTS 的长度截到一个多字节 ULEB128 值的首字节之后。
  functionStartsTruncated: () => (src) => {
    const out = Buffer.from(src);
    const { funcStarts } = machoLocations(out);
    let cut = -1;
    for (let i = 0; i < funcStarts.datasize; i += 1) {
      if ((out[funcStarts.dataoff + i] & 0x80) !== 0) {
        cut = i + 1;
        break;
      }
    }
    if (cut < 0) throw new Error("self-test: 函数起始表里没有多字节 ULEB128 值");
    out.writeUInt32LE(cut, funcStarts.cmdOff + 12);
    return out;
  },
  // 把函数起始表截成只剩前 keep 个增量、以 0 收尾的合法短表：解析器照常解码出 keep 条，
  // 只能靠门禁的条数下限拦（下限被降到 keep 以下时这个变异体就会漏过）。
  functionStartsDecimated: (keep) => (src) => {
    const out = Buffer.from(src);
    const { funcStarts } = machoLocations(out);
    let pos = funcStarts.dataoff;
    for (let i = 0; i < keep; i += 1) {
      while ((out[pos] & 0x80) !== 0) pos += 1;
      pos += 1;
    }
    out[pos] = 0;
    out.writeUInt32LE(pos + 1 - funcStarts.dataoff, funcStarts.cmdOff + 12);
    return out;
  },
  symtabCountOverflow: () => (src) => {
    const out = Buffer.from(src);
    out.writeUInt32LE(0x7ffffff, machoLocations(out).symtab.cmdOff + 12);
    return out;
  },
  symbolNameOffsetOverflow: () => (src) => {
    const out = Buffer.from(src);
    const { symtab } = machoLocations(out);
    const first = exportedNameOffsets(out)[0];
    if (!first) throw new Error("self-test: 没有导出符号");
    out.writeUInt32LE(symtab.strsize + 16, first.entryOff);
    return out;
  },
  loadCommandCountOverflow: () => (src) => {
    const out = Buffer.from(src);
    out.writeUInt32LE(out.readUInt32LE(16) + 1, 16);
    return out;
  },
  dylibNameOffsetOutOfCommand: () => (src) => {
    const out = Buffer.from(src);
    out.writeUInt32LE(0x7ffffff0, machoLocations(out).dylibs[0].cmdOff + 8);
    return out;
  },
};

// 官方 4.2.0 mac addon：本机有才跑的对照。查找与钉版核对都走登记表（../../zcode-cua/tools/official-reference.mjs）：
//   显式指定（CUA_OFFICIAL_MAC_ADDON）却不存在 → 配置错误，解析器直接抛错，不回落、不跳过；
//   未指定时先看持久参照目录、再看随包位置，两处都没有 → 记为未执行；
//   路径上放着别的文件（哈希不是登记的那一个）→ 判失败，不拿来当官方件用。
function findOfficialBinary() {
  const result = resolveOfficialReference("macAddon");
  if (result.status === "absent") return { skipReason: result.problem };
  if (result.status !== "pinned") throw new Error(`官方参照不可用——${result.problem}`);
  return { buf: fs.readFileSync(result.path) };
}

export function runMachOSelfTest({ parseMachO64, evaluateMachO, loadContract }) {
  const pkgRoot = path.resolve(path.dirname(import.meta.filename), "..");
  const ours = fs.readFileSync(path.join(pkgRoot, "native/ax_native_mac.node"));
  const contract = loadContract(path.join(pkgRoot, "native/reverse/baseline/official-4.2.0-mac.contract.json"));
  const clean = makeCleanBase(ours);
  const strict = (o = {}) => ({ strict: true, ...o });
  const selfRef = (buf) => ({ officialMacho: parseMachO64({ filePath: "<self-test:base>", buf }) });
  const M = (name, o, extra) => ({ name, kind: "mutant", base: clean, options: strict(o), ...extra });
  const official = findOfficialBinary();
  const cases = [
    M("MM1_dylib_renamed", selfRef(clean), {
      mutate: mutators.dylibRename("CoreMedia", "CoreMediX"),
      mustFail: ["official.dylibs-strong-weak"],
      detailIncludes: ["CoreMediX"],
    }),
    M("MM2_screencapturekit_strong", {}, {
      mutate: mutators.screencapturekitStrong(),
      mustFail: ["macho.strict.screencapturekit-weak"],
    }),
    M("MM3_objc_ivar_leak", {}, {
      mutate: mutators.objcIvarLeak(),
      mustFail: ["macho.strict.no-leaked-objc-ivars"],
    }),
    M("MM4_export_name", selfRef(clean), {
      mutate: mutators.exportName(),
      mustFail: ["macho.napi-register-export", "official.exported-symbols"],
    }),
    M("MM5_text_wiped_4k", {}, {
      mutate: mutators.textWipe4k(),
      mustFail: ["macho.text-nonzero"],
    }),
    M("MM6_lazy_dylib_link", {}, {
      mutate: mutators.lazyDylib(),
      mustFail: ["macho.strict.no-other-dylib-links"],
    }),
    M("MM7_section_flag", selfRef(clean), {
      mutate: mutators.sectionFlag("__TEXT", "__text", 0x1),
      mustFail: ["official.sections"],
    }),
    M("MM8_bad_magic", {}, { mutate: mutators.badMagic(), mustFail: ["parse"] }),
    M("MM9_function_starts_truncated", {}, { mutate: mutators.functionStartsTruncated(), mustFail: ["parse"] }),
    M("MM9b_function_starts_decimated", {}, {
      mutate: mutators.functionStartsDecimated(3),
      mustFail: ["macho.function-starts"],
    }),
    M("MM10_symtab_count_overflow", {}, { mutate: mutators.symtabCountOverflow(), mustFail: ["parse"] }),
    M("MM11_symbol_name_offset_overflow", {}, { mutate: mutators.symbolNameOffsetOverflow(), mustFail: ["parse"] }),
    M("MM12_load_command_count_overflow", {}, { mutate: mutators.loadCommandCountOverflow(), mustFail: ["parse"] }),
    M("MM13_dylib_name_offset_out_of_command", {}, {
      mutate: mutators.dylibNameOffsetOutOfCommand(),
      mustFail: ["parse"],
    }),
    { name: "PC1_clean_base_strict_all_pass", kind: "positive-control", base: clean, options: strict(selfRef(clean)) },
    {
      // 当前入库件在 strict 红线上的已知不一致：泄漏 _OBJC_IVAR_$_ 导出、ScreenCaptureKit 强链。
      name: "NC1_ours_strict_must_be_red",
      kind: "negative-control",
      base: ours,
      options: strict(),
      mustFail: ["macho.strict.no-leaked-objc-ivars", "macho.strict.screencapturekit-weak"],
    },
    {
      // 当前入库件对官方契约的已知表面差异：dylib 集合、导出符号、节区序列。S3a 修复后须更新。
      name: "NC2_ours_vs_contract_must_be_red",
      kind: "negative-control",
      base: ours,
      options: strict({ officialContract: contract }),
      mustFail: ["official.dylibs-strong-weak", "official.exported-symbols", "official.sections"],
    },
    {
      // 官方件以自身为二进制参照：契约一致性、来源同一与全部比对项都必须成立。
      name: "PC2_official_strict_all_pass",
      kind: "positive-control",
      skipReason: official.skipReason,
      base: official.buf,
      options: official.buf
        ? strict({
            officialContract: contract,
            officialMacho: parseMachO64({ filePath: "<official>", buf: official.buf }),
          })
        : {},
    },
  ];
  const parse = (buf) => parseMachO64({ filePath: "<self-test:candidate>", buf });
  const evaluate = (buf, opts) => evaluateMachO({ macho: parse(buf), ...opts });
  return summarizeResults(runAttributedCases({ cases, parse, evaluate }), {
    requireFullCoverage: process.env.CUA_REQUIRE_FULL_COVERAGE === "1",
  });
}

const isEntry = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename);
if (isEntry) {
  const run = async () => {
    const { parseMachO64, evaluateMachO } = await import("./check-mac-macho-baseline.mjs");
    const { loadContract } = await import("./check-mac-macho-contract.mjs");
    const st = runMachOSelfTest({ parseMachO64, evaluateMachO, loadContract });
    printSelfTest(st, { json: process.argv.includes("--json"), label: "Mach-O 门禁" });
    if (!st.pass) process.exitCode = 1;
  };
  run().catch((error) => {
    console.error(String(error?.message ?? error));
    process.exit(1);
  });
}
