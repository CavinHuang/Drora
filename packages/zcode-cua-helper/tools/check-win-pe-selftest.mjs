// PE 门禁自检：对官方 / 我方件的副本做变异，逐个证明 align-4.0.0（必要时加 --require-signed）会拦下它。
// 「可归因」是硬要求（S1 返修）：每个变异体声明 mustFail——必须因这处变异而失败的检查 id；自检同时验证
// 「同配置下未变异的底件通过 mustFail 里的每一项」。底件本来就红的检查不能用来给变异体定罪，
// 所以需要参照的变异体都以「同架构未变异的那份」为参照，保证唯一的差别就是变异本身。
// M1–M8 沿用盘点 win-surface §8.3 的变异体定义（基线底件与改动一致）；M9 起为 S1 返修新增。
// 对照：PC = 阳性对照（必须全过），NC = 阴性对照（必须在指定项上红）。
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import {
  computeImageDigest,
  parseAuthenticodeSignature,
  splitCertificateTable,
} from "./check-win-pe-authenticode.mjs";
import { printSelfTest, runAttributedCases, summarizeResults } from "./selftest-harness.mjs";

function peHeader(buf) {
  const peOff = buf.readUInt32LE(0x3c);
  const optOffset = peOff + 24;
  const optSize = buf.readUInt16LE(peOff + 20);
  return {
    peOff,
    optOffset,
    dataDirOffset: optOffset + 112,
    secOff: optOffset + optSize,
    numSections: buf.readUInt16LE(peOff + 6),
  };
}

function sectionHeaderOffset(buf, name) {
  const h = peHeader(buf);
  for (let i = 0; i < h.numSections; i += 1) {
    const at = h.secOff + i * 40;
    if (buf.subarray(at, at + 8).toString("ascii").replace(/\0+$/u, "") === name) return at;
  }
  throw new Error(`找不到节 ${name}`);
}

function rvaToOffset(buf, rva) {
  const h = peHeader(buf);
  for (let i = 0; i < h.numSections; i += 1) {
    const at = h.secOff + i * 40;
    const virtualAddress = buf.readUInt32LE(at + 12);
    const rawSize = buf.readUInt32LE(at + 16);
    const rawPointer = buf.readUInt32LE(at + 20);
    if (rva >= virtualAddress && rva < virtualAddress + rawSize) return rawPointer + (rva - virtualAddress);
  }
  return null;
}

// 变异器单独导出：回归测试用同一份变异构造反例，避免测试与自检各写一套、口径漂移。
export const mutators = {
  // 等长改名，替换全部出现位置（只改第一处会漏掉导入名与动态解析字面量的第二处）。
  rename: (from, to) => (src) => {
    if (from.length !== to.length) throw new Error(`等长改名要求长度相同：${from} / ${to}`);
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
  },
  tail64k: () => (src) => Buffer.concat([src, Buffer.alloc(65536)]),
  textWipe4k: () => (src) => {
    const out = Buffer.from(src);
    const rawPtr = out.readUInt32LE(sectionHeaderOffset(out, ".text") + 20);
    out.fill(0, rawPtr, rawPtr + 4096);
    return out;
  },
  // 去掉签名：安全目录项清零，证书表字节仍留在文件里（按 PE 口径属于未签名）。
  stripSignature: () => (src) => {
    const out = Buffer.from(src);
    out.fill(0, peHeader(out).dataDirOffset + 4 * 8, peHeader(out).dataDirOffset + 4 * 8 + 8);
    return out;
  },
  // 攻击场景：改了映像，再把证书表里的声明摘要改成新映像的摘要去迎合（签名不动）。
  rewriteDeclaration: () => (src) => {
    const out = Buffer.from(src);
    const h = peHeader(out);
    const rawPtr = out.readUInt32LE(sectionHeaderOffset(out, ".text") + 20);
    out[rawPtr] ^= 0xff;
    const certOffset = out.readUInt32LE(h.dataDirOffset + 4 * 8);
    const certSize = out.readUInt32LE(h.dataDirOffset + 4 * 8 + 4);
    const sig = parseAuthenticodeSignature(splitCertificateTable(out, certOffset, certSize)[0]);
    const newDigest = computeImageDigest(
      out,
      { optOffset: h.optOffset, dataDirOffset: h.dataDirOffset, certOffset },
      "sha256",
    );
    let replaced = 0;
    for (let p = certOffset; p + sig.declaredDigest.length <= certOffset + certSize; p += 1) {
      if (out.subarray(p, p + sig.declaredDigest.length).equals(sig.declaredDigest)) {
        newDigest.copy(out, p);
        replaced += 1;
        p += sig.declaredDigest.length - 1;
      }
    }
    if (replaced !== 1) throw new Error(`声明摘要在证书表内应恰好出现 1 次，实际 ${replaced}`);
    return out;
  },
  sectionWriteFlag: (name) => (src) => {
    const out = Buffer.from(src);
    const at = sectionHeaderOffset(out, name) + 36;
    // JS 位或得到有符号 32 位数，写回前转回无符号。
    out.writeUInt32LE((out.readUInt32LE(at) | 0x80000000) >>> 0, at);
    return out;
  },
  addSection: () => (src) => {
    const out = Buffer.from(src);
    const h = peHeader(out);
    const at = h.secOff + h.numSections * 40;
    out.fill(0, at, at + 40);
    out.write(".junk", at, "ascii");
    out.writeUInt32LE(0x1000, at + 8);
    out.writeUInt32LE(0x7fff0000, at + 12);
    out.writeUInt32LE(0x40000040, at + 36);
    out.writeUInt16LE(h.numSections + 1, h.peOff + 6);
    return out;
  },
  clearDelayRvaAttr: () => (src) => {
    const out = Buffer.from(src);
    const h = peHeader(out);
    const off = rvaToOffset(out, out.readUInt32LE(h.dataDirOffset + 13 * 8));
    if (off === null) throw new Error("延迟导入目录解析不出来");
    out.writeUInt32LE(out.readUInt32LE(off) & ~1, off);
    return out;
  },
  importDirSizeNoTerminator: () => (src) => {
    const out = Buffer.from(src);
    const at = peHeader(out).dataDirOffset + 1 * 8 + 4;
    out.writeUInt32LE(20, at);
    return out;
  },
  importNameRvaOutOfSections: () => (src) => {
    const out = Buffer.from(src);
    const h = peHeader(out);
    const off = rvaToOffset(out, out.readUInt32LE(h.dataDirOffset + 1 * 8));
    if (off === null) throw new Error("导入目录解析不出来");
    out.writeUInt32LE(0x7ffffff0, off + 12);
    return out;
  },
};

export function runPeBaselineSelfTest({ parsePe32Plus, evaluatePeBaseline, loadContract }) {
  const pkgRoot = path.resolve(path.dirname(import.meta.filename), "..");
  const files = {
    officialX64: path.join(pkgRoot, "native/reverse/baseline/official-4.0.0-win-x64.node"),
    oursX64: path.join(pkgRoot, "runtime/cua-helper/build/Release/ax_native.node"),
    oursArm64: path.join(pkgRoot, "runtime/cua-helper/build/Release/win32-arm64/ax_native.node"),
  };
  const bufs = Object.fromEntries(Object.entries(files).map(([k, p]) => [k, fs.readFileSync(p)]));
  const parse = (name, buf) => parsePe32Plus({ filePath: `<self-test:${name}>`, buf });
  const baseline = Object.fromEntries(Object.entries(bufs).map(([k, b]) => [k, parse(k, b)]));
  const contracts = {
    x64: loadContract(path.join(pkgRoot, "native/reverse/baseline/official-4.0.0-win-x64.contract.json")),
    arm64: loadContract(path.join(pkgRoot, "native/reverse/baseline/official-4.0.0-win-arm64.contract.json")),
  };
  const R = mutators.rename;
  const options = (o) => ({
    arch: o.arch,
    officialPe: o.reference ?? (o.referenceOf ? baseline[o.referenceOf] : null),
    officialContract: o.tamperContract
      ? { ...contracts[o.tamperContract], exportDirSize: contracts[o.tamperContract].exportDirSize + 1 }
      : (o.contract ?? null),
    requireSigned: Boolean(o.requireSigned),
  });
  const signedOfficial = options({
    arch: "x64",
    reference: baseline.officialX64,
    contract: contracts.x64,
    requireSigned: true,
  });
  const M = (name, o, extra) => ({ name, kind: "mutant", base: bufs[o.base ?? "oursX64"], options: options(o), ...extra });
  // 以已签名官方 x64 件为底件的变异体。
  const MS = (name, extra) => ({ name, kind: "mutant", base: bufs.officialX64, options: signedOfficial, ...extra });
  const cases = [
    M("M1_export_name_x64", { arch: "x64" }, {
      mutate: R("napi_register_module_v1", "napi_register_module_X1"),
      mustFail: ["align.export-symbols"],
    }),
    MS("M2_delay_import_x64", {
      mutate: R("napi_create_promise", "napi_create_promisX"),
      mustFail: ["align.delay-import-napi", "align.delay-import-exact"],
      detailIncludes: ["napi_create_promisX"],
    }),
    M("M3_tail_64k_x64", { arch: "x64" }, {
      mutate: mutators.tail64k(),
      mustFail: ["align.section-no-trailing-junk"],
    }),
    {
      // 已签名件在证书表之后追加：签名照样有效（摘要不含证书表之后的字节），拦住它的只能是节区基线。
      name: "M3b_tail_after_certificate_x64",
      kind: "mutant",
      base: bufs.officialX64,
      options: signedOfficial,
      mutate: mutators.tail64k(),
      mustFail: ["align.section-no-trailing-junk"],
      mustPass: ["pe.authenticode-signed"],
    },
    M("M4_text_wipe_4k_x64", { arch: "x64" }, {
      mutate: mutators.textWipe4k(),
      mustFail: ["align.section-text-nonzero"],
    }),
    M("M5_k32_import_x64", { arch: "x64", referenceOf: "oursX64" }, {
      mutate: R("InitOnceBeginInitialize", "InitOnceBeginInitializX"),
      mustFail: ["align.regular-import-exact"],
      detailIncludes: ["InitOnceBeginInitializX"],
    }),
    M("M6_export_name_arm64", { base: "oursArm64", arch: "arm64", contract: contracts.arm64 }, {
      mutate: R("napi_register_module_v1", "napi_register_module_X1"),
      mustFail: ["align.export-symbols"],
    }),
    MS("M7_user32_dpi_x64", {
      mutate: R("SetThreadDpiAwarenessContext", "SetThreadDpiAwarenessContexX"),
      mustFail: ["pe.authenticode-signed", "align.regular-import-exact"],
      detailIncludes: ["authenticode.image-digest-matches", "SetThreadDpiAwarenessContexX"],
    }),
    M("M8_k32_import_arm64", { base: "oursArm64", arch: "arm64", referenceOf: "oursArm64" }, {
      mutate: R("InitOnceComplete", "InitOnceCompletX"),
      mustFail: ["align.regular-import-exact"],
      detailIncludes: ["InitOnceCompletX"],
    }),
    MS("M9_signature_stripped_x64", {
      mutate: mutators.stripSignature(),
      mustFail: ["pe.authenticode-signed"],
      detailIncludes: ["absent"],
    }),
    MS("M10_declaration_rewritten_x64", {
      mutate: mutators.rewriteDeclaration(),
      mustFail: ["pe.authenticode-signed"],
      detailIncludes: ["authenticode.signed-message-digest-matches"],
    }),
    M("M11_section_write_flag_x64", { base: "officialX64", arch: "x64", referenceOf: "officialX64" }, {
      mutate: mutators.sectionWriteFlag(".text"),
      mustFail: ["align.sections"],
    }),
    M("M12_section_added_x64", { base: "officialX64", arch: "x64", referenceOf: "officialX64" }, {
      mutate: mutators.addSection(),
      mustFail: ["align.sections"],
    }),
    // 变异的是契约：手改一个字段后，与官方二进制的一致性核对必须失败。
    // baseOptions 配未篡改的契约——它必须通过一致性核对，失败才归因于篡改。
    M("M13_contract_tampered_x64", { base: "officialX64", arch: "x64", referenceOf: "officialX64", tamperContract: "x64" }, {
      mustFail: ["official.contract-consistent"],
      detailIncludes: ["exportDirSize"],
    }),
    M("M14_delay_descriptor_va_form_x64", { arch: "x64" }, {
      mutate: mutators.clearDelayRvaAttr(),
      mustFail: ["parse"],
    }),
    M("M15_import_table_unterminated_x64", { arch: "x64" }, {
      mutate: mutators.importDirSizeNoTerminator(),
      mustFail: ["parse"],
    }),
    M("M16_import_name_rva_out_of_sections_x64", { arch: "x64" }, {
      mutate: mutators.importNameRvaOutOfSections(),
      mustFail: ["parse"],
    }),
    { name: "PC1_official_x64_signed_all_pass", kind: "positive-control", base: bufs.officialX64, options: signedOfficial },
    {
      name: "NC1_ours_x64_unsigned_must_be_red",
      kind: "negative-control",
      base: bufs.oursX64,
      options: options({ arch: "x64", requireSigned: true }),
      mustFail: ["pe.authenticode-signed"],
      detailIncludes: ["absent"],
    },
    {
      name: "NC2_ours_arm64_unsigned_must_be_red",
      kind: "negative-control",
      base: bufs.oursArm64,
      options: options({ arch: "arm64", requireSigned: true }),
      mustFail: ["pe.authenticode-signed"],
      detailIncludes: ["absent"],
    },
  ];
  // 篡改契约那一例的 baseOptions。
  for (const c of cases) {
    if (c.name === "M13_contract_tampered_x64") {
      c.baseOptions = options({ arch: "x64", referenceOf: "officialX64", contract: contracts.x64 });
    }
  }
  const evaluate = (buf, opts) =>
    evaluatePeBaseline({ pe: parse("candidate", buf), stage: "align-4.0.0", ...opts });
  return summarizeResults(
    runAttributedCases({ cases, parse: (buf) => parse("candidate", buf), evaluate }),
    { requireFullCoverage: process.env.CUA_REQUIRE_FULL_COVERAGE === "1" },
  );
}

const isEntry =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename);
if (isEntry) {
  const run = async () => {
    const { parsePe32Plus, evaluatePeBaseline } = await import("./check-win-pe-baseline.mjs");
    const { loadContract } = await import("./check-win-pe-contract.mjs");
    const st = runPeBaselineSelfTest({ parsePe32Plus, evaluatePeBaseline, loadContract });
    printSelfTest(st, { json: process.argv.includes("--json"), label: "PE 门禁" });
  };
  run().catch((error) => {
    console.error(String(error?.message ?? error));
    process.exit(1);
  });
}
