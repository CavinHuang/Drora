// S1 回归：PE 门禁工具链——解析器固定样本、Authenticode、官方参照契约、可归因自检、fail-closed。
// 固定样本的数值由独立于本工具的解析器交叉核对过（S1 返修）：
//   · 节表 / 数据目录 / 延迟导入描述符：独立的结构体读取脚本（只读诊断，不复用本工具代码）；
//   · 常规导入「仅官方 7 / 仅我方 7」与盘点 win-surface 报告 §4.1 逐项一致；
//   · Authenticode 映像摘要在官方 4.2.0 x64/arm64 上与签名内声明一致，篡改后不一致。
// 我方件不钉哈希（换装会变）：只钉「当前对齐状态」这一条结论，S2a 修复后须同步更新——
// 它是换装时必须显式确认的绊线，不是可以悄悄跟着变的数。
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import process from "node:process";
import { importSetDiff } from "../tools/check-win-pe-align.mjs";
import { evaluatePeBaseline, parsePe32Plus } from "../tools/check-win-pe-baseline.mjs";
import { OFFICIAL_REFERENCE, resolveOfficialReference } from "../../zcode-cua/tools/official-reference.mjs";
import {
  contractView,
  defaultContractPath,
  loadContract,
  validateContract,
  verifyContractAgainstBinary,
} from "../tools/check-win-pe-contract.mjs";
import { verifyAuthenticode } from "../tools/check-win-pe-authenticode.mjs";
import { mutators, runPeBaselineSelfTest } from "../tools/check-win-pe-selftest.mjs";

const pkgRoot = resolve(import.meta.dirname, "..");
const baselineDir = join(pkgRoot, "native/reverse/baseline");
const officialX64Path = join(baselineDir, "official-4.2.0-win-x64.node");
const oursX64Path = join(pkgRoot, "runtime/cua-helper/build/Release/ax_native.node");
const oursArm64Path = join(pkgRoot, "runtime/cua-helper/build/Release/win32-arm64/ax_native.node");
const gate = join(pkgRoot, "tools/check-win-pe-baseline.mjs");

// —— 固定样本 ——
// 官方件的整件哈希取登记表（与两份契约、入库的 x64 件互证，见 packages/zcode-cua/test/official-reference.node-test.mjs）。
const OFFICIAL_X64_SHA = OFFICIAL_REFERENCE.winAddonX64.sha256;
const OFFICIAL_ARM64_SHA = OFFICIAL_REFERENCE.winAddonArm64.sha256;
const OFFICIAL_X64_DECLARED_DIGEST =
  "2b95a3457793ce34f5e46e9874cab55c0d4ffd4b7b15e6a29fe3692dd90171bc";
const SECTIONS = [
  [".text", 0x60000020],
  [".rdata", 0x40000040],
  [".data", 0xc0000040],
  [".pdata", 0x40000040],
  [".fptable", 0xc0000040],
  [".rsrc", 0x40000040],
  [".reloc", 0x42000040],
];
const EXPECTED_EXPORTS = ["napi_register_module_v1", "node_api_module_get_api_version_v1"];
// 官方 4.2.0 两架构的常规导入差（两架构完全相同；盘点 win-surface §4.1）。
const ONLY_OFFICIAL = [
  "kernel32.dll!K32GetModuleFileNameExW",
  "oleaut32.dll!ORD#2",
  "oleaut32.dll!ORD#23",
  "oleaut32.dll!ORD#24",
  "oleaut32.dll!ORD#26",
  "oleaut32.dll!ORD#411",
  "user32.dll!SetThreadDpiAwarenessContext",
];
const ONLY_OURS = [
  "kernel32.dll!FormatMessageW",
  "kernel32.dll!GetModuleHandleA",
  "kernel32.dll!InitOnceBeginInitialize",
  "kernel32.dll!InitOnceComplete",
  "oleaut32.dll!ORD#25",
  "oleaut32.dll!ORD#4",
  "oleaut32.dll!ORD#8",
];
// 我方在 align-4.2.0 下的现行结论：恰好这 4 项红（S2a 修复后须更新为全过）。
const OURS_ALIGN_FAILURES = [
  "align.export-dll-name",
  "align.napi-version",
  "align.regular-import-exact",
  "align.export-dir-size",
];

const countFuncs = (imports) => [...imports.values()].reduce((n, e) => n + e.funcs.size, 0);
const sectionView = (pe) => pe.sections.map((s) => [s.name, s.characteristics]);
const failedIds = (report) => report.checks.filter((c) => !c.pass).map((c) => c.id);
const loadContractFor = (arch) => loadContract(defaultContractPath(pkgRoot, arch));
const contractX64 = loadContractFor("x64");
const contractArm64 = loadContractFor("arm64");
const officialX64 = readFileSync(officialX64Path);
const officialX64Pe = parsePe32Plus({ filePath: officialX64Path, buf: officialX64 });
const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

function peMeta(buf) {
  const optOffset = buf.readUInt32LE(0x3c) + 24;
  const dataDirOffset = optOffset + 112;
  return {
    optOffset,
    dataDirOffset,
    securityDir: {
      rva: buf.readUInt32LE(dataDirOffset + 4 * 8),
      size: buf.readUInt32LE(dataDirOffset + 4 * 8 + 4),
    },
  };
}

// 子进程环境去掉 NODE_TEST_CONTEXT：否则被 spawn 的 `node --test` 会把结果并进本运行器的流。
const cli = (args) => {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  return spawnSync(process.execPath, [gate, ...args], { cwd: pkgRoot, encoding: "utf8", env });
};

test("官方 x64 参照件固定样本：哈希、节表、导出、导入、Worker、证书表与签名", () => {
  const pe = officialX64Pe;
  assert.equal(pe.sha256, OFFICIAL_X64_SHA);
  assert.equal(pe.size, 839576);
  assert.equal(pe.machine, 0x8664);
  assert.deepEqual(sectionView(pe), SECTIONS);
  assert.equal(pe.exportInfo.dllName, "ax_native.node");
  assert.deepEqual(pe.exportInfo.exports, EXPECTED_EXPORTS);
  assert.equal(pe.exportInfo.napiVersion, 7);
  // 导出目录大小 = 目录 40 + 函数表 8 + 名表 8 + 序号表 4 + 两个导出名 59 + 内部名 15，按 4 对齐。
  assert.equal(pe.exportDirSize, 136);
  assert.equal(pe.regularImports.size, 12);
  assert.equal(countFuncs(pe.regularImports), 245);
  assert.deepEqual([...pe.delayImports.keys()], ["node.exe"]);
  assert.equal(countFuncs(pe.delayImports), 54);
  assert.equal(pe.workers.size, 22);
  assert.equal(pe.expectsPresent.size, 36);
  assert.deepEqual(pe.sectionMetrics, {
    textNonZero: true,
    trailingBytes: 0,
    betweenSectionsAndCertBytes: 0,
    certTableInsideSections: false,
    names: SECTIONS.map(([name]) => name),
  });
  assert.ok(pe.regularImports.get("user32.dll").funcs.has("SetThreadDpiAwarenessContext"));
  assert.ok(!pe.regularImports.get("kernel32.dll").funcs.has("InitOnceBeginInitialize"));
  for (const name of ["napi_create_promise", "napi_resolve_deferred", "napi_create_async_work"]) {
    assert.ok(pe.allDelayApis.has(name), name);
  }
  assert.equal(pe.authenticode.certSize, 12184);
  assert.equal(pe.authenticode.status, "valid");
  assert.equal(pe.authenticode.digestAlgorithm, "sha256");
  assert.equal(pe.authenticode.declaredDigest, OFFICIAL_X64_DECLARED_DIGEST);
  assert.deepEqual(pe.authenticode.failedChecks, []);
});

test("官方 arm64 契约：来源哈希与事实固定，视图与二进制解析结果同形", () => {
  const c = contractArm64;
  assert.equal(c.source.sha256, OFFICIAL_ARM64_SHA);
  assert.equal(c.source.size, 966040);
  assert.equal(c.machine, "0xaa64");
  assert.equal(c.exportDirSize, 136);
  assert.equal(c.exportInfo.napiVersion, 7);
  assert.equal(c.exportInfo.dllName, "ax_native.node");
  assert.deepEqual(
    c.sections.map((s) => [s.name, Number.parseInt(s.characteristics, 16)]),
    SECTIONS,
  );
  const view = contractView(c);
  assert.equal(view.regularImports.size, 12);
  assert.equal(countFuncs(view.regularImports), 237);
  assert.deepEqual([...view.delayImports.keys()], ["node.exe"]);
  assert.equal(countFuncs(view.delayImports), 54);
  assert.equal(view.workers.size, 22);
  assert.equal(view.expectsPresent.size, 36);
  assert.equal(view.machine, 0xaa64);
  // 契约落盘内容不含本机路径或个人信息。
  for (const arch of ["x64", "arm64"]) {
    const text = readFileSync(defaultContractPath(pkgRoot, arch), "utf8");
    assert.doesNotMatch(text, /cavinhuang|\/tmp\/|\/Users\//u);
  }
});

test("x64 契约 ≡ 仓内官方 x64 二进制；换成我方件即判不一致", () => {
  assert.equal(contractX64.source.sha256, OFFICIAL_X64_SHA);
  assert.deepEqual(verifyContractAgainstBinary(contractX64, officialX64Pe), {
    ok: true,
    differences: [],
    sourceMatches: true,
  });
  const ours = parsePe32Plus(oursX64Path);
  const verdict = verifyContractAgainstBinary(contractX64, ours);
  assert.equal(verdict.ok, false);
  assert.equal(verdict.sourceMatches, false);
  for (const field of ["exportDirSize", "exportInfo", "regularImports", "authenticode"]) {
    assert.ok(verdict.differences.includes(field), field);
  }
  // 视图与二进制同形：对同一份官方件做逐 DLL 差分，两个方向都必须为空。
  const diff = importSetDiff(contractView(contractX64).regularImports, officialX64Pe.regularImports);
  assert.deepEqual(diff, { onlyOfficial: [], onlyCurrent: [] });
});

test("官方 arm64 契约回放：有官方 arm64 二进制时契约 ≡ 二进制；没有时如实记缺口", (t) => {
  // 参照走登记表（official-reference.mjs）：显式指定却不存在 = 配置错误（解析器直接抛错，不回落、不记成缺口）；
  // 不在本机 = 如实记缺口；路径上放着别的版本 = 判失败，不拿来当官方件用。
  const reference = resolveOfficialReference("winAddonArm64");
  if (reference.status === "absent") {
    console.log(
      "SKIPPED official-arm64-contract-roundtrip: 官方 arm64 二进制不在本机，契约未经二进制回放（coverageGaps=1）",
    );
    if (process.env.CUA_REQUIRE_FULL_COVERAGE === "1") {
      assert.fail("STRICT_COVERAGE_GAP: 官方 arm64 契约未经二进制回放");
    }
    t.skip("官方 arm64 二进制不在本机：契约回放未执行");
    return;
  }
  assert.equal(reference.status, "pinned", reference.problem);
  const buf = readFileSync(reference.path);
  // 登记值与本测试自带的钉值互为印证：路径上放着别的东西时判失败，不拿来当官方件用。
  assert.equal(sha256(buf), OFFICIAL_ARM64_SHA, `参照件 ${reference.path} 不是登记的官方 4.2.0 arm64 件`);
  const pe = parsePe32Plus({ filePath: reference.path, buf });
  assert.deepEqual(verifyContractAgainstBinary(contractArm64, pe), {
    ok: true,
    differences: [],
    sourceMatches: true,
  });
  const report = evaluatePeBaseline({
    pe,
    arch: "arm64",
    stage: "align-4.2.0",
    officialContract: contractArm64,
    requireSigned: true,
  });
  assert.equal(report.pass, true, JSON.stringify(report.checks.filter((c) => !c.pass)));
});

test("align-4.2.0 真实文件结论：官方全过；我方两架构恰好红 4 项", () => {
  const official = evaluatePeBaseline({
    pe: officialX64Pe,
    arch: "x64",
    stage: "align-4.2.0",
    officialPe: officialX64Pe,
    officialContract: contractX64,
    requireSigned: true,
  });
  assert.equal(official.pass, true, JSON.stringify(official.checks.filter((c) => !c.pass)));
  assert.equal(official.authenticode.status, "valid");
  assert.equal(official.official.kind, "binary");

  for (const [label, file, arch, contract, funcs] of [
    ["x64", oursX64Path, "x64", contractX64, 245],
    ["arm64", oursArm64Path, "arm64", contractArm64, 237],
  ]) {
    const pe = parsePe32Plus(file);
    const report = evaluatePeBaseline({ pe, arch, stage: "align-4.2.0", officialContract: contract });
    assert.deepEqual(failedIds(report), OURS_ALIGN_FAILURES, label);
    assert.equal(report.pass, false);
    assert.equal(report.official.kind, "contract");
    assert.deepEqual(sectionView(pe), SECTIONS, label);
    assert.equal(pe.regularImports.size, 12);
    assert.equal(countFuncs(pe.regularImports), funcs);
    assert.equal(pe.exportInfo.napiVersion, 9);
    assert.equal(pe.exportInfo.dllName, "ax_native_win.node");
    // 140 对 136 的差恰好是内部名 ax_native_win.node 比 ax_native.node 多出的 4 字节。
    assert.equal(pe.exportDirSize, 140);
    assert.equal(pe.authenticode.status, "absent");
    const regular = importSetDiff(contractView(contract).regularImports, pe.regularImports);
    assert.deepEqual(regular, { onlyOfficial: ONLY_OFFICIAL, onlyCurrent: ONLY_OURS }, label);
    const delay = importSetDiff(contractView(contract).delayImports, pe.delayImports);
    assert.deepEqual(delay, { onlyOfficial: [], onlyCurrent: [] }, label);
    // 既有 strict 档不受影响：21/21。
    const strict = evaluatePeBaseline({ pe, arch, stage: "strict" });
    assert.equal(strict.checks.length, 21);
    assert.equal(strict.pass, true, JSON.stringify(strict.checks.filter((c) => !c.pass)));
    // --require-signed 对未签名件必红，且明细点名 absent。
    const signed = evaluatePeBaseline({ pe, arch, stage: "align-4.2.0", requireSigned: true });
    const entry = signed.checks.find((c) => c.id === "pe.authenticode-signed");
    assert.equal(entry.pass, false);
    assert.match(entry.detail, /absent/u);
  }
});

test("无参照时只做结构自检：检查 id 带 -self 后缀，不出现任何比对项", () => {
  const report = evaluatePeBaseline({
    pe: parsePe32Plus(oursX64Path),
    arch: "x64",
    stage: "align-4.2.0",
  });
  const ids = report.checks.map((c) => c.id);
  assert.equal(report.official, null);
  assert.ok(ids.includes("align.sections-self"));
  assert.ok(ids.includes("align.regular-import-self"));
  for (const id of ["align.sections", "align.regular-import-exact", "align.delay-import-exact", "align.export-dir-size", "align.workers-exact", "official.contract-arch"]) {
    assert.ok(!ids.includes(id), id);
  }
  assert.match(report.checks.find((c) => c.id === "align.sections-self").detail, /未与官方节区比对/u);
  // 自检档同样如实报出已知分歧：kernel32 的 InitOnce* 导入。
  assert.equal(report.checks.find((c) => c.id === "align.regular-import-self").pass, false);
});

test("契约与架构不符、契约被改、参照件不是登记的那份：各自点名失败", () => {
  const wrongArch = evaluatePeBaseline({
    pe: parsePe32Plus(oursArm64Path),
    arch: "arm64",
    stage: "align-4.2.0",
    officialContract: contractX64,
  });
  assert.ok(failedIds(wrongArch).includes("official.contract-arch"));

  const tampered = { ...contractX64, exportDirSize: contractX64.exportDirSize + 1 };
  const verdict = evaluatePeBaseline({
    pe: officialX64Pe,
    arch: "x64",
    stage: "align-4.2.0",
    officialPe: officialX64Pe,
    officialContract: tampered,
  });
  const consistent = verdict.checks.find((c) => c.id === "official.contract-consistent");
  assert.equal(consistent.pass, false);
  assert.match(consistent.detail, /exportDirSize/u);
  assert.equal(verdict.checks.find((c) => c.id === "official.source-matches-contract").pass, true);

  const swapped = evaluatePeBaseline({
    pe: officialX64Pe,
    arch: "x64",
    stage: "align-4.2.0",
    officialPe: parsePe32Plus(oursX64Path),
    officialContract: contractX64,
  });
  for (const id of ["official.contract-consistent", "official.source-matches-contract"]) {
    assert.equal(swapped.checks.find((c) => c.id === id).pass, false, id);
  }
});

test("契约校验 fail-closed：任何一处结构或取值不对都拒绝", () => {
  const clone = () => JSON.parse(JSON.stringify(contractArm64));
  const bad = [
    ["多出顶层键", (c) => ({ ...c, extra: 1 })],
    ["缺顶层键", (c) => Object.fromEntries(Object.entries(c).filter(([k]) => k !== "workers"))],
    ["schema 版本不符", (c) => ({ ...c, schema: 2 })],
    ["机器类型与架构不符", (c) => ({ ...c, machine: "0x8664" })],
    ["权限位不是 0x 十六进制", (c) => ({ ...c, sections: c.sections.map((s, i) => (i === 0 ? { ...s, characteristics: 1610612768 } : s)) })],
    ["节区条目多出字段", (c) => ({ ...c, sections: c.sections.map((s, i) => (i === 0 ? { ...s, rawSize: 1 } : s)) })],
    ["同一 DLL 内重复函数", (c) => ({ ...c, regularImports: { ...c.regularImports, "gdi32.dll": { name: "GDI32.dll", funcs: ["Dup", "Dup"] } } })],
    ["来源哈希不是 64 位十六进制", (c) => ({ ...c, source: { ...c.source, sha256: "abc" } })],
    ["authenticode 状态不在取值域", (c) => ({ ...c, authenticode: { ...c.authenticode, status: "fine" } })],
    ["导出信息缺字段", (c) => ({ ...c, exportInfo: { dllName: "ax_native.node", exports: [] } })],
  ];
  for (const [name, mutate] of bad) {
    assert.throws(() => validateContract(mutate(clone())), /官方参照契约非法/u, name);
  }
  // 未改动的克隆通过校验并原样返回。
  const good = clone();
  assert.equal(validateContract(good), good);
});

test("Authenticode：原样 valid；篡改映像 / 改声明迎合 / 去签名 / 畸形证书表逐项判定", () => {
  const pristine = verifyAuthenticode(officialX64, peMeta(officialX64));
  assert.equal(pristine.status, "valid");
  assert.deepEqual(pristine.checks.filter((c) => !c.pass), []);
  // 没做的检查如实列出，不假装验过。
  assert.deepEqual(pristine.notChecked, ["证书链到受信任根的信任", "吊销状态", "时间戳与有效期判定"]);

  const renamed = mutators.rename("SetThreadDpiAwarenessContext", "SetThreadDpiAwarenessContexX")(officialX64);
  const tampered = verifyAuthenticode(renamed, peMeta(renamed));
  assert.equal(tampered.status, "invalid");
  assert.deepEqual(tampered.checks.filter((c) => !c.pass).map((c) => c.id), ["authenticode.image-digest-matches"]);

  // 攻击场景：映像摘要「对得上」、签名也验得过，但声明摘要不再受签名保护。
  const attacked = mutators.rewriteDeclaration()(officialX64);
  const attack = verifyAuthenticode(attacked, peMeta(attacked));
  assert.equal(attack.status, "invalid");
  assert.deepEqual(attack.checks.filter((c) => !c.pass).map((c) => c.id), ["authenticode.signed-message-digest-matches"]);
  assert.equal(attack.checks.find((c) => c.id === "authenticode.image-digest-matches").pass, true);
  assert.equal(attack.checks.find((c) => c.id === "authenticode.signature-verifies").pass, true);

  const stripped = mutators.stripSignature()(officialX64);
  const absent = verifyAuthenticode(stripped, peMeta(stripped));
  assert.equal(absent.status, "absent");
  assert.deepEqual(absent.checks.map((c) => c.id), ["authenticode.cert-table-present"]);

  const outOfRange = Buffer.from(officialX64);
  const meta = peMeta(officialX64);
  outOfRange.writeUInt32LE(0x7fffffff, meta.securityDir.rva);
  assert.equal(verifyAuthenticode(outOfRange, meta).status, "invalid");
  const beyondFile = Buffer.from(officialX64);
  beyondFile.writeUInt32LE(beyondFile.length + 4096, meta.dataDirOffset + 4 * 8);
  // 元数据必须从变异后的副本重读：verifyAuthenticode 按传入的目录项取证书表位置。
  assert.equal(verifyAuthenticode(beyondFile, peMeta(beyondFile)).status, "invalid");

  // 我方两架构未签名。
  for (const file of [oursX64Path, oursArm64Path]) {
    const buf = readFileSync(file);
    assert.equal(verifyAuthenticode(buf, peMeta(buf)).status, "absent");
  }
});

test("解析器 fail-closed：延迟导入 VA 形态、导入表无终止项、名字 / 导出目录越界一律抛错", () => {
  const ours = readFileSync(oursX64Path);
  const parseMutant = (name, buf) => parsePe32Plus({ filePath: `<test:${name}>`, buf });
  assert.throws(() => parseMutant("delay-va", mutators.clearDelayRvaAttr()(ours)), /dlattrRva/u);
  assert.throws(() => parseMutant("no-term", mutators.importDirSizeNoTerminator()(ours)), /没有终止项/u);
  assert.throws(() => parseMutant("name-rva", mutators.importNameRvaOutOfSections()(ours)), /DLL 名的文件偏移越界/u);
  const exportRva = Buffer.from(ours);
  exportRva.writeUInt32LE(0x7ffffff0, exportRva.readUInt32LE(0x3c) + 24 + 112);
  assert.throws(() => parseMutant("export-rva", exportRva), /导出目录的 RVA/u);
  // 未变异的同一份文件解析得了。
  assert.equal(parseMutant("pristine", ours).regularImports.size, 12);
});

test("自检：变异体全部被归因拦截，对照结论符合预期", () => {
  const st = runPeBaselineSelfTest({ parsePe32Plus, evaluatePeBaseline, loadContract });
  assert.equal(st.pass, true, JSON.stringify(st.results.filter((r) => !r.pass)));
  assert.equal(st.passed, st.total);
  assert.equal(st.total, 20);
  assert.equal(st.mutantsPassed, st.mutants);
  assert.equal(st.controlsPassed, st.controls);
  // 盘点 win-surface §8.3 的 M1–M8 一个不少。
  for (const name of ["M1_export_name_x64", "M2_delay_import_x64", "M3_tail_64k_x64", "M4_text_wipe_4k_x64", "M5_k32_import_x64", "M6_export_name_arm64", "M7_user32_dpi_x64", "M8_k32_import_arm64"]) {
    assert.ok(st.results.some((r) => r.name === name && r.pass), name);
  }
});

test("自检不是自证：弄坏一项检查后，依赖它的变异体必须报为未被拦下", () => {
  const sabotage = (id) => (args) => {
    const report = evaluatePeBaseline(args);
    for (const c of report.checks) if (c.id === id) c.pass = true;
    return { ...report, pass: report.checks.every((c) => c.pass) };
  };
  const run = (id) =>
    runPeBaselineSelfTest({ parsePe32Plus, evaluatePeBaseline: sabotage(id), loadContract })
      .results.filter((r) => !r.pass)
      .map((r) => r.name);
  assert.deepEqual(run("align.sections"), ["M11_section_write_flag_x64", "M12_section_added_x64"]);
  assert.deepEqual(run("pe.authenticode-signed"), [
    "M7_user32_dpi_x64",
    "M9_signature_stripped_x64",
    "M10_declaration_rewritten_x64",
    "NC1_ours_x64_unsigned_must_be_red",
    "NC2_ours_arm64_unsigned_must_be_red",
  ]);
  assert.deepEqual(run("official.contract-consistent"), ["M13_contract_tampered_x64"]);
});

test("CLI：缺取值 / 未知参数 / 契约缺失 / 架构非法 rc 2；畸形 PE rc 1；--self-test rc 0", () => {
  assert.equal(cli(["--official", "--json"]).status, 2);
  assert.equal(cli(["--bogus"]).status, 2);
  assert.equal(cli(["--addon", oursX64Path, "--official-contract", "/nonexistent.json"]).status, 2);
  assert.equal(cli(["--addon", oursX64Path, "--arch", "ia64"]).status, 2);
  const malformed = cli(["--addon", join(import.meta.dirname, "s1-pe-tools.node-test.mjs")]);
  assert.equal(malformed.status, 1);
  assert.match(malformed.stderr, /PE 解析被拒绝/u);
  const selfTest = cli(["--self-test"]);
  assert.equal(selfTest.status, 0, selfTest.stdout + selfTest.stderr);
  assert.match(selfTest.stdout, /PE 门禁自检通过/u);
  const json = cli(["--addon", oursX64Path, "--stage=align-4.2.0", "--json"]);
  const report = JSON.parse(json.stdout);
  assert.equal(json.status, 1);
  assert.equal(report.authenticode.status, "absent");
  assert.equal(report.official.kind, "contract");
});
