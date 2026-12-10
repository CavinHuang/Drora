// S1 回归：Mach-O 门禁工具链——解析器固定样本、官方参照契约、可归因自检、fail-closed。
// 固定样本的地面真值来自系统工具（独立于本工具的解析代码；S1 返修时在本机实测）：
//   · dylib 链接：`otool -L`；段 / 节与权限位：`otool -l`；外部定义符号：`nm -gU`。
// 我方件不钉哈希（换装会变）：钉的是「当前对齐状态」这一条结论——三种导出符号差异的精确构成、
// dylib 与节区的差异清单。S3a 修复后须同步更新，它是换装时必须显式确认的绊线。
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import process from "node:process";
import { evaluateMachO, parseMachO64 } from "../tools/check-mac-macho-baseline.mjs";
import {
  contractView,
  defaultContractPath,
  loadContract,
  validateContract,
  verifyContractAgainstBinary,
} from "../tools/check-mac-macho-contract.mjs";
import { mutators, runMachOSelfTest } from "../tools/check-mac-macho-selftest.mjs";
import { OFFICIAL_REFERENCE, resolveOfficialReference } from "../../zcode-cua/tools/official-reference.mjs";

const pkgRoot = resolve(import.meta.dirname, "..");
const oursPath = join(pkgRoot, "native/ax_native_mac.node");
const gate = join(pkgRoot, "tools/check-mac-macho-baseline.mjs");
const F = "/System/Library/Frameworks";
const SCK = `${F}/ScreenCaptureKit.framework/Versions/A/ScreenCaptureKit`;

// —— 官方 4.2.0 mac addon 的地面真值（otool -L / otool -l / nm -gU）——
// 官方件的整件哈希取登记表；这一份的字面量钉值与契约、入库件互证，见 packages/zcode-cua/test/official-reference.node-test.mjs。
const OFFICIAL_SHA = OFFICIAL_REFERENCE.macAddon.sha256;
const OFFICIAL_STRONG = [
  `${F}/Cocoa.framework/Versions/A/Cocoa`,
  `${F}/ApplicationServices.framework/Versions/A/ApplicationServices`,
  `${F}/CoreGraphics.framework/Versions/A/CoreGraphics`,
  `${F}/ImageIO.framework/Versions/A/ImageIO`,
  `${F}/Security.framework/Versions/A/Security`,
  `${F}/QuartzCore.framework/Versions/A/QuartzCore`,
  `${F}/CoreMedia.framework/Versions/A/CoreMedia`,
  `${F}/CoreVideo.framework/Versions/A/CoreVideo`,
  "/usr/lib/libc++.1.dylib",
  "/usr/lib/libSystem.B.dylib",
  `${F}/AppKit.framework/Versions/C/AppKit`,
  `${F}/CoreFoundation.framework/Versions/A/CoreFoundation`,
  `${F}/CoreServices.framework/Versions/A/CoreServices`,
  `${F}/Foundation.framework/Versions/C/Foundation`,
  "/usr/lib/libobjc.A.dylib",
];
// `otool -l` 的 37 个节（顺序与 flags）。注意段命令自己也有 flags 行（__DATA_CONST 为 0x10 = SG_READ_ONLY，
// 其余为 0x0），那不是节——第一版字面量把三条段级 flags 行当成节抄了进来，被本回归与解析器的逐项比对拦下。
const OFFICIAL_SECTIONS = [
  ["__TEXT", "__text", 0x80000400],
  ["__TEXT", "__stubs", 0x80000408],
  ["__TEXT", "__stub_helper", 0x80000400],
  ["__TEXT", "__objc_stubs", 0x80000400],
  ["__TEXT", "__objc_methlist", 0x0],
  ["__TEXT", "__gcc_except_tab", 0x0],
  ["__TEXT", "__const", 0x0],
  ["__TEXT", "__objc_classname", 0x2],
  ["__TEXT", "__objc_methname", 0x2],
  ["__TEXT", "__objc_methtype", 0x2],
  ["__TEXT", "__cstring", 0x2],
  ["__TEXT", "__ustring", 0x0],
  ["__TEXT", "__oslogstring", 0x2],
  ["__TEXT", "__unwind_info", 0x0],
  ["__TEXT", "__eh_frame", 0x6800000b],
  ["__DATA_CONST", "__got", 0x6],
  ["__DATA_CONST", "__mod_init_func", 0x9],
  ["__DATA_CONST", "__const", 0x0],
  ["__DATA_CONST", "__cfstring", 0x0],
  ["__DATA_CONST", "__objc_classlist", 0x10000000],
  ["__DATA_CONST", "__objc_protolist", 0x0],
  ["__DATA_CONST", "__objc_imageinfo", 0x0],
  ["__DATA_CONST", "__objc_intobj", 0x0],
  ["__DATA_CONST", "__objc_doubleobj", 0x0],
  ["__DATA_CONST", "__objc_arraydata", 0x0],
  ["__DATA_CONST", "__objc_arrayobj", 0x0],
  ["__DATA", "__la_symbol_ptr", 0x7],
  ["__DATA", "__objc_const", 0x0],
  ["__DATA", "__objc_selrefs", 0x10000005],
  ["__DATA", "__objc_classrefs", 0x10000000],
  ["__DATA", "__objc_superrefs", 0x10000000],
  ["__DATA", "__objc_ivar", 0x0],
  ["__DATA", "__objc_data", 0x0],
  ["__DATA", "__data", 0x0],
  ["__DATA", "__thread_vars", 0x13],
  ["__DATA", "__thread_bss", 0x12],
  ["__DATA", "__bss", 0x1],
];
// 官方导出的 6 个 ObjC 类（类 + 元类）。
const OFFICIAL_CLASSES = [
  "ZCodeCuaPasteDataProvider",
  "ZCodeOneShotStreamOutput",
  "ZcPipCloseButtonView",
  "ZcPipCompletionBadgeView",
  "ZcPipController",
  "ZcPipImageView",
];
// 我方 addon 的地面真值（otool -L 链接顺序）。
const OURS_STRONG = [
  `${F}/AppKit.framework/Versions/C/AppKit`,
  `${F}/ApplicationServices.framework/Versions/A/ApplicationServices`,
  `${F}/CoreGraphics.framework/Versions/A/CoreGraphics`,
  SCK,
  `${F}/CoreMedia.framework/Versions/A/CoreMedia`,
  `${F}/CoreVideo.framework/Versions/A/CoreVideo`,
  "/usr/lib/libc++.1.dylib",
  "/usr/lib/libSystem.B.dylib",
  `${F}/CoreFoundation.framework/Versions/A/CoreFoundation`,
  `${F}/CoreServices.framework/Versions/A/CoreServices`,
  `${F}/Foundation.framework/Versions/C/Foundation`,
  `${F}/ImageIO.framework/Versions/A/ImageIO`,
  "/usr/lib/libobjc.A.dylib",
];
// 我方以外部符号导出的 12 个内部 C / C++ 符号（官方不导出）。
const OURS_LEAKED_INTERNALS = [
  "__Z11BoundsArrayN4Napi3EnvEPKd",
  "__Z11ResolveBoolRKN4Napi12CallbackInfoEb",
  "__Z13BundleMatchesiRKNSt3__112basic_stringIcNS_11char_traitsIcEENS_9allocatorIcEEEE",
  "__Z14CuaEventSourcev",
  "__Z15ButtonForStringRKNSt3__112basic_stringIcNS_11char_traitsIcEENS_9allocatorIcEEEE",
  "__Z16ClockUptimeNanosv",
  "__Z17CgWindowNameForIdiPNSt3__112basic_stringIcNS_11char_traitsIcEENS_9allocatorIcEEEEPd",
  "__Z17PostPreparedToPidiP9__CGEvent",
  "__Z22PostToPidMouseEventModi11CGEventType7CGPointij",
  "__Z28Mac_setCpsActivationDisabledRKN4Napi12CallbackInfoE",
  "__dengdai_waitstate_bridge",
  "_g_cpsActivationDisabled",
];
// 我方在「strict + 官方契约」下的现行结论：恰好这 5 项红（S3a 修复后须更新为全过）。
const OURS_FAILURES = [
  "macho.strict.no-leaked-objc-ivars",
  "macho.strict.screencapturekit-weak",
  "official.dylibs-strong-weak",
  "official.exported-symbols",
  "official.sections",
];

const contract = loadContract(defaultContractPath(pkgRoot));
const ours = parseMachO64(oursPath);
const failedIds = (report) => report.checks.filter((c) => !c.pass).map((c) => c.id);
const sectionView = (sections) => sections.map((s) => [s.segname, s.sectname, s.flags]);
const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
const load = (path, buf = readFileSync(path)) => parseMachO64({ filePath: path, buf });

test("官方 mac 契约固定样本：来源哈希、dylib 强弱、37 个节的序列与权限位、152 个外部定义符号", () => {
  assert.equal(contract.source.sha256, OFFICIAL_SHA);
  assert.equal(contract.source.size, 1088928);
  assert.equal(contract.cputype, "0x0100000c");
  assert.deepEqual([...contract.strongDylibs].sort(), [...OFFICIAL_STRONG].sort());
  assert.deepEqual(contract.weakDylibs, [SCK]);
  assert.deepEqual(contract.otherDylibs, []);
  assert.equal(contract.exportedSymbols.length, 152);
  assert.ok(contract.exportedSymbols.includes("_napi_register_module_v1"));
  assert.equal(contract.exportedSymbols.filter((s) => s.startsWith("_OBJC_IVAR_$_")).length, 0);
  for (const cls of OFFICIAL_CLASSES) {
    assert.ok(contract.exportedSymbols.includes(`_OBJC_CLASS_$_${cls}`), cls);
    assert.ok(contract.exportedSymbols.includes(`_OBJC_METACLASS_$_${cls}`), cls);
  }
  assert.deepEqual(
    contract.sections.map((s) => [s.segname, s.sectname, Number.parseInt(s.flags, 16)]),
    OFFICIAL_SECTIONS,
  );
  assert.equal(contract.info.functionStartsCount, 1146);
  assert.equal(contract.info.headerFlags, "0x00818085");
  // 视图与二进制解析结果同形。
  const view = contractView(contract);
  assert.deepEqual(sectionView(view.sections), OFFICIAL_SECTIONS);
  assert.equal(view.cputype, 0x0100000c);
  assert.equal(view.headerFlags, 0x818085);
  // 契约落盘内容不含本机路径或个人信息。
  assert.doesNotMatch(readFileSync(defaultContractPath(pkgRoot), "utf8"), /cavinhuang|\/tmp\/|\/Users\//u);
});

test("官方 mac 契约回放：有官方 addon 时契约 ≡ 二进制且全过；没有时如实记缺口", (t) => {
  // 参照走登记表（official-reference.mjs）：显式指定却不存在 = 配置错误（解析器直接抛错，不回落、不记成缺口）；
  // 不在本机 = 如实记缺口；路径上放着别的版本 = 判失败，不拿来当官方件用。
  const reference = resolveOfficialReference("macAddon");
  if (reference.status === "absent") {
    console.log(
      "SKIPPED official-mac-contract-roundtrip: 官方 4.2.0 mac addon 不在本机，契约未经二进制回放（coverageGaps=1）",
    );
    if (process.env.CUA_REQUIRE_FULL_COVERAGE === "1") {
      assert.fail("STRICT_COVERAGE_GAP: 官方 mac 契约未经二进制回放");
    }
    t.skip("官方 4.2.0 mac addon 不在本机：契约回放未执行");
    return;
  }
  assert.equal(reference.status, "pinned", reference.problem);
  const buf = readFileSync(reference.path);
  // 登记值与本测试自带的钉值互为印证：任何一侧被改动都会在这里暴露。
  assert.equal(sha256(buf), OFFICIAL_SHA, `参照件 ${reference.path} 不是登记的官方 4.2.0 mac addon`);
  const official = load(reference.path, buf);
  assert.deepEqual(verifyContractAgainstBinary(contract, official), {
    ok: true,
    differences: [],
    sourceMatches: true,
  });
  assert.deepEqual(sectionView(official.sections), OFFICIAL_SECTIONS);
  assert.deepEqual(official.strongDylibs, OFFICIAL_STRONG);
  assert.deepEqual(official.weakDylibs, [SCK]);
  assert.equal(official.functionStartsCount, 1146);
  const report = evaluateMachO({
    macho: official,
    officialMacho: official,
    officialContract: contract,
    strict: true,
  });
  assert.equal(report.pass, true, JSON.stringify(report.checks.filter((c) => !c.pass)));
  assert.equal(report.official.kind, "binary");
});

test("我方 mac addon 固定样本与当前对齐状态：恰好 5 项红，三种导出差异的构成精确", () => {
  assert.equal(ours.arch, "arm64");
  assert.equal(ours.size, 1053752);
  assert.deepEqual(ours.strongDylibs, OURS_STRONG);
  assert.deepEqual(ours.weakDylibs, []);
  assert.deepEqual(ours.otherDylibs, []);
  assert.equal(ours.exportedSymbols.length, 291);
  assert.equal(ours.functionStartsCount, 1325);
  assert.equal(ours.headerFlags >>> 0, 0x818085);
  assert.equal(ours.textNonZero, true);
  // 节区：与官方相比 __cstring 提前到 __objc_classname 之前，并多一个 __DATA,__common。
  const expected = OFFICIAL_SECTIONS.filter((s) => !(s[0] === "__TEXT" && s[1] === "__cstring"));
  expected.splice(7, 0, ["__TEXT", "__cstring", 0x2]);
  expected.splice(expected.findIndex((s) => s[1] === "__bss" && s[0] === "__DATA"), 0, ["__DATA", "__common", 0x1]);
  assert.deepEqual(sectionView(ours.sections), expected);

  const report = evaluateMachO({ macho: ours, officialContract: contract, strict: true });
  assert.deepEqual(failedIds(report), OURS_FAILURES);
  assert.equal(report.pass, false);
  assert.equal(report.official.kind, "contract");
  assert.ok(report.checks.find((c) => c.id === "official.contract-arch").pass);

  // 导出符号 291 对 152：多 151 = 127 个泄漏 ivar + 12 个被改名的类 / 元类 + 12 个内部符号；缺 12 个官方类 / 元类。
  const officialSet = new Set(contract.exportedSymbols);
  const oursSet = new Set(ours.exportedSymbols);
  const extra = ours.exportedSymbols.filter((s) => !officialSet.has(s));
  const missing = contract.exportedSymbols.filter((s) => !oursSet.has(s));
  const ivars = extra.filter((s) => s.startsWith("_OBJC_IVAR_$_"));
  const renamedClasses = extra.filter((s) => s.startsWith("_OBJC_CLASS_$_") || s.startsWith("_OBJC_METACLASS_$_"));
  const internals = extra.filter((s) => !ivars.includes(s) && !renamedClasses.includes(s));
  assert.equal(extra.length, 151);
  assert.equal(ivars.length, 127);
  assert.equal(renamedClasses.length, 12);
  assert.equal(internals.length, 12);
  assert.deepEqual([...internals].sort(), OURS_LEAKED_INTERNALS);
  assert.deepEqual(
    [...missing].sort(),
    OFFICIAL_CLASSES.flatMap((cls) => [`_OBJC_CLASS_$_${cls}`, `_OBJC_METACLASS_$_${cls}`]).sort(),
  );
  assert.deepEqual(
    renamedClasses.sort(),
    OFFICIAL_CLASSES.map((cls) => `Drora${cls.replace(/^ZCode|^Zc/u, "")}`)
      .flatMap((cls) => [`_OBJC_CLASS_$_${cls}`, `_OBJC_METACLASS_$_${cls}`])
      .sort(),
  );
  // dylib：缺 Cocoa / QuartzCore / Security 强链；ScreenCaptureKit 应弱链而强链。
  const dy = report.checks.find((c) => c.id === "official.dylibs-strong-weak");
  assert.match(dy.detail, /Cocoa\.framework/u);
  assert.match(dy.detail, /QuartzCore\.framework/u);
  assert.match(dy.detail, /Security\.framework/u);
  // 节区：4 处顺序差 + 1 处多出的节。
  assert.match(report.checks.find((c) => c.id === "official.sections").detail, /6 处节区差异/u);

  // 基础档（不带 --strict）：只有 3 项比对红。
  const basic = evaluateMachO({ macho: ours, officialContract: contract });
  assert.deepEqual(failedIds(basic), OURS_FAILURES.slice(2));
});

test("无参照（--self-only）：只做结构自检，比对项不出现；strict 红线照常点名已知不一致", () => {
  const selfOnly = evaluateMachO({ macho: ours, strict: true });
  assert.equal(selfOnly.official, null);
  assert.deepEqual(failedIds(selfOnly), OURS_FAILURES.slice(0, 2));
  assert.ok(!selfOnly.checks.some((c) => c.id.startsWith("official.")));
  const basic = evaluateMachO({ macho: ours });
  assert.equal(basic.pass, true);
});

test("契约校验 fail-closed：任何一处结构或取值不对都拒绝", () => {
  const clone = () => JSON.parse(JSON.stringify(contract));
  const bad = [
    ["多出顶层键", (c) => ({ ...c, extra: 1 })],
    ["平台不符", (c) => ({ ...c, platform: "windows" })],
    ["schema 版本不符", (c) => ({ ...c, schema: 2 })],
    ["cputype 与架构不符", (c) => ({ ...c, cputype: "0x01000007" })],
    ["列表未排序", (c) => ({ ...c, strongDylibs: [...c.strongDylibs].reverse() })],
    ["列表内有重复", (c) => ({ ...c, weakDylibs: [...c.weakDylibs, ...c.weakDylibs] })],
    ["其它链接条目格式非法", (c) => ({ ...c, otherDylibs: ["LazyLoad foo"] })],
    ["节区条目多出字段", (c) => ({ ...c, sections: c.sections.map((s, i) => (i === 0 ? { ...s, size: 1 } : s)) })],
    ["权限位不是 0x 八位十六进制", (c) => ({ ...c, sections: c.sections.map((s, i) => (i === 0 ? { ...s, flags: 2147483712 } : s)) })],
    ["来源哈希不是 64 位十六进制", (c) => ({ ...c, source: { ...c.source, sha256: "0xabc" } })],
  ];
  for (const [name, mutate] of bad) {
    assert.throws(() => validateContract(mutate(clone())), /macOS 官方参照契约非法/u, name);
  }
  const good = clone();
  assert.equal(validateContract(good), good);
});

test("解析器 fail-closed：魔数、截断的函数起始表 / 符号表、越界的名字偏移、不完整的 load command 遍历一律抛错", () => {
  const buf = readFileSync(oursPath);
  const cases = [
    ["badMagic", /0xdeadbeef/u],
    ["functionStartsTruncated", /ULEB128 值在数据末尾被截断/u],
    ["symtabCountOverflow", /符号表越界/u],
    ["symbolNameOffsetOverflow", /符号名的偏移越界/u],
    ["loadCommandCountOverflow", /越过 sizeofcmds/u],
    ["dylibNameOffsetOutOfCommand", /dylib 名的偏移越界/u],
  ];
  for (const [name, pattern] of cases) {
    assert.throws(() => load(`<test:${name}>`, mutators[name]()(buf)), pattern, name);
  }
  assert.equal(load("<test:pristine>", buf).strongDylibs.length, 13);
});

test("自检：变异体全部被归因拦截，对照结论符合预期", () => {
  const st = runMachOSelfTest({ parseMachO64, evaluateMachO, loadContract });
  assert.equal(st.pass, true, JSON.stringify(st.results.filter((r) => !r.pass)));
  assert.equal(st.passed, st.total);
  assert.equal(st.mutants, 14);
  assert.equal(st.mutantsPassed, st.mutants);
  assert.ok(st.controls >= 3, `controls=${st.controls}`);
  assert.equal(st.controlsPassed, st.controls);
  // 官方 addon 不在本机时，依赖它的可选对照单列为未执行——计入缺口，严格模式下判失败。
  if (st.skipped.length > 0) {
    assert.deepEqual(
      st.skipped.map((s) => s.name),
      ["PC2_official_strict_all_pass"],
    );
    console.log(
      `SKIPPED macho-selftest:${st.skipped.map((s) => s.name).join(",")}: ${st.skipped[0].reason}（coverageGaps=1）`,
    );
    if (process.env.CUA_REQUIRE_FULL_COVERAGE === "1") {
      assert.fail("STRICT_COVERAGE_GAP: Mach-O 自检的可选对照未执行");
    }
  }
});

test("自检不是自证：弄坏一项检查后，依赖它的变异体必须报为未被拦下", () => {
  const sabotage = (id) => (args) => {
    const report = evaluateMachO(args);
    for (const c of report.checks) if (c.id === id) c.pass = true;
    return { ...report, pass: report.checks.every((c) => c.pass) };
  };
  const run = (id) =>
    runMachOSelfTest({ parseMachO64, evaluateMachO: sabotage(id), loadContract })
      .results.filter((r) => !r.pass)
      .map((r) => r.name);
  assert.deepEqual(run("macho.strict.screencapturekit-weak"), ["MM2_screencapturekit_strong", "NC1_ours_strict_must_be_red"]);
  assert.deepEqual(run("macho.strict.no-leaked-objc-ivars"), ["MM3_objc_ivar_leak", "NC1_ours_strict_must_be_red"]);
  assert.deepEqual(run("official.sections"), ["MM7_section_flag", "NC2_ours_vs_contract_must_be_red"]);
  assert.deepEqual(run("official.dylibs-strong-weak"), ["MM1_dylib_renamed", "NC2_ours_vs_contract_must_be_red"]);
  // 条数下限只由 macho.function-starts 这一项把关：把它弄成恒通过，「截成合法短表」的变异体就漏过。
  // 独立复核查出在途稿曾把下限从 10 降到 0、没有任何依据——这一行是那次的回归。
  assert.deepEqual(run("macho.function-starts"), ["MM9b_function_starts_decimated"]);
});

test("CLI：缺取值 / 未知参数 / 参照缺失 / 开关冲突 rc 2；畸形文件 rc 1；--self-test rc 0", () => {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  delete env.CUA_OFFICIAL_MAC_ADDON;
  const cli = (args) => spawnSync(process.execPath, [gate, ...args], { cwd: pkgRoot, encoding: "utf8", env });
  assert.equal(cli(["--official", "--json"]).status, 2);
  assert.equal(cli(["--bogus"]).status, 2);
  assert.equal(cli(["--addon", oursPath, "--official-contract", "/nonexistent.json"]).status, 2);
  assert.equal(cli(["--addon", oursPath, "--official", "/nonexistent.node"]).status, 2);
  assert.equal(cli(["--addon", oursPath, "--self-only", "--official", oursPath]).status, 2);
  const malformed = cli(["--addon", join(import.meta.dirname, "s1-macho-tools.node-test.mjs")]);
  assert.equal(malformed.status, 1);
  assert.match(malformed.stderr, /Mach-O 解析被拒绝/u);
  const selfTest = cli(["--self-test"]);
  assert.equal(selfTest.status, 0, selfTest.stdout + selfTest.stderr);
  assert.match(selfTest.stdout, /Mach-O 门禁自检通过/u);
  // --self-only 基础档通过；strict 档如实红在两处已知不一致上。
  assert.equal(cli(["--addon", oursPath, "--self-only"]).status, 0);
  const strictSelf = cli(["--addon", oursPath, "--self-only", "--strict"]);
  assert.equal(strictSelf.status, 1);
  assert.match(strictSelf.stdout, /FAIL macho\.strict\.no-leaked-objc-ivars/u);
  assert.match(strictSelf.stdout, /FAIL macho\.strict\.screencapturekit-weak/u);
  const json = cli(["--addon", oursPath, "--strict", "--json"]);
  const report = JSON.parse(json.stdout);
  assert.equal(json.status, 1);
  assert.deepEqual(
    report.checks.filter((c) => !c.pass).map((c) => c.id),
    OURS_FAILURES,
  );
  assert.equal(report.official.kind, "contract");
});
