import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import process from "node:process";
import * as wire from "../../zcode-cua-helper/tools/parity-helper-wire.mjs";
import { extractOfficialPayload } from "../../zcode-cua-helper/tools/parity-helper-js.mjs";
import * as e2e from "../tools/parity-e2e.mjs";
import * as engine from "../tools/parity-engine-js.mjs";
import * as host from "../tools/parity-host-r3.mjs";
import { OFFICIAL_REFERENCE, resolveOfficialReference } from "../tools/official-reference.mjs";

// 官方 4.2.0 macOS Helper（ZCode Computer Use.app/Contents/MacOS/ZCode Computer Use）的 sha256 取登记表；
// 它与两份 Helper JS 基线互证，见 official-reference.node-test.mjs。
const OFFICIAL_HELPER_SHA = OFFICIAL_REFERENCE.macHelper.sha256;

test("C10a D4 使用协议只读表与逐方法取证的期望：无应答、成功、错误码不符均失败", () => {
  const probes = wire.d4Probes(["broker_info", "click", "type_text_to_app", "controller_takeover"]);
  assert.deepEqual(probes, [
    { method: "broker_info", mode: "presence" },
    { method: "click", mode: "contract" },
    { method: "type_text_to_app", mode: "contract" },
    { method: "controller_takeover", mode: "excluded" },
  ]);
  const row = (probe, id, reply) => ({ ...probe, id, reply });
  const others = [
    row(probes[0], 100, { id: 100, ok: true, result: null }),
    // type_text_to_app：空文本是合法的「无事可做」，官方成功返回 null。
    row(probes[2], 102, { id: 102, ok: true, result: null }),
  ];
  const verdict = (clickReply) => wire.summarizeD4(probes, [...others, row(probes[1], 101, clickReply)]).verdict;
  assert.equal(wire.summarizeD4(probes, [...others, row(probes[1], 101, wire.parseReply(""))]).probed, 2);
  assert.equal(verdict(wire.parseReply("")), "DIFF");
  assert.equal(verdict({ id: 101, ok: true, result: null }), "DIFF");
  // 错误码逐方法钉死：官方对 click 的空参抛 permission_denied，别的码不算对齐。
  assert.equal(verdict({ id: 101, ok: false, error: { code: "invalid_request", message: "Fixture rejected" } }), "DIFF");
  assert.equal(verdict({ id: 101, ok: false, error: { code: "controller_busy", message: "Fixture busy" } }), "DIFF");
  assert.equal(
    verdict({ id: 101, ok: false, error: { code: "permission_denied", message: "Fixture denied" } }),
    "MATCH",
  );
  const withTypeToApp = (reply) =>
    wire.summarizeD4(probes, [others[0], row(probes[2], 102, reply), row(probes[1], 101, { id: 101, ok: false, error: { code: "permission_denied", message: "Fixture denied" } })]).verdict;
  // type_text_to_app：成功 null 与 not_authorized（本机无应用级键盘输入能力）都符合官方契约；其余不符。
  assert.equal(withTypeToApp({ id: 102, ok: false, error: { code: "not_authorized", message: "Fixture unavailable" } }), "MATCH");
  assert.equal(withTypeToApp({ id: 102, ok: false, error: { code: "permission_denied", message: "Fixture denied" } }), "DIFF");
  assert.equal(withTypeToApp({ id: 102, ok: true, result: { typed: 0 } }), "DIFF");
});

test("C10a D4 期望表的前提核对：合成夹具逐条成立才通过，任一前提被改即拒绝", () => {
  // 片段形态取自官方 4.2.0 Helper SEA 原文（真实 SEA 上的验证见下一条）。
  const elementRef = (m) => `methods.${m} = async (params) => {\n  const ref = await refForAction(source, registry2, params, "${m}");`;
  const premise = [
    'macBackgroundInputRequired: platform2 === "darwin",',
    "function refuseTargetlessMacGlobalInput(method) {\n  throw permissionDenied(`fixture`);\n}",
    'function refFromParams(registry2, params, method) {\n  const token = typeof params.native === "string" ? params.native : "";\n  const ref = registry2.refFor(token);\n  if (!ref) {\n    throw elementUnavailable(`${method}: gone`);\n  }\n}',
    'if (presentationMethod && conn.authRole !== "presentation") {\n    return errorResponse(request.id, "not_authorized", "PiP session methods require presentation authority");\n  }',
    'type_text: (params) => {\n  if (macBackgroundMode)\n    refuseTargetlessMacGlobalInput("type_text");',
    'press_key: async (params) => {\n  if (macBackgroundMode)\n    refuseTargetlessMacGlobalInput("press_key");',
    'throw permissionDenied("click requires point {x, y} as numbers.");',
    'throw permissionDenied("scroll requires point {x, y} as numbers.");',
    'throw permissionDenied("drag requires start {x, y} and end {x, y} as numbers.");',
    'throw permissionDenied("app-scoped keyboard input requires app_ref.");',
    'throw permissionDenied("element_scroll: direction must be one of up|down|left|right. action_sent=false.", { action_sent: false });',
    ...["element_press", "element_show_menu", "element_focus", "element_set_value", "element_perform_action", "element_select_text"].map(elementRef),
    'type_text_to_app: async (params) => {\n  if (platform2 !== "win32" && typeof adapter.typeTextToApp !== "function") {\n    throw notAuthorized("type_text_to_app is unavailable in this ZCode build.");\n  }\n  const text = syntheticTextParam(params.text, "type_text_to_app");\n  if (!text)\n    return null;',
  ].join("\n");
  assert.equal(wire.verifyEmptyParamEvidence(premise), wire.EMPTY_PARAM_EXPECT);
  assert.throws(() => wire.verifyEmptyParamEvidence(""), /源码证据不符/u);
  assert.throws(
    () => wire.verifyEmptyParamEvidence(premise.replace('macBackgroundInputRequired: platform2 === "darwin"', "macBackgroundInputRequired: false")),
    /macBackgroundInputRequired/u,
  );
  assert.throws(
    () => wire.verifyEmptyParamEvidence(premise.replace('refuseTargetlessMacGlobalInput("type_text");', 'refuseTargetlessMacGlobalInput("type_textX");')),
    /type_text 的首句/u,
  );
  assert.throws(() => wire.verifyEmptyParamEvidence(premise.replace("if (!text)\n    return null;", "")), /type_text_to_app/u);
  assert.throws(
    () => wire.verifyEmptyParamEvidence(premise.replace('throw permissionDenied("click requires point {x, y} as numbers.");', "")),
    /click 的缺参拒绝文案/u,
  );
});

test("C10a D4 期望表在真实的官方 4.2.0 Helper SEA 上全部成立（本机有钉住的官方 Helper 才执行）", (t) => {
  // 参照走登记表（official-reference.mjs）：显式指定却不存在 = 配置错误（解析器直接抛错）；
  // 不在本机 = 如实记缺口；路径上放着别的版本 = 判失败。
  const reference = resolveOfficialReference("macHelper");
  if (reference.status === "absent") {
    console.log("SKIPPED d4-official-sea-evidence: 官方 4.2.0 Helper 不在本机，D4 期望表未经真实 SEA 验证（coverageGaps=1）");
    if (process.env.CUA_REQUIRE_FULL_COVERAGE === "1") {
      assert.fail("STRICT_COVERAGE_GAP: D4 期望表未经真实官方 SEA 验证");
    }
    t.skip("官方 4.2.0 Helper 不在本机：D4 期望表未经真实 SEA 验证");
    return;
  }
  assert.equal(reference.status, "pinned", reference.problem);
  // 登记值与本测试自带的钉值互为印证：路径上放着别的版本时判失败，不拿它当 4.2.0 官方件用。
  assert.equal(createHash("sha256").update(readFileSync(reference.path)).digest("hex"), OFFICIAL_HELPER_SHA, `参照件 ${reference.path} 不是登记的官方 4.2.0 Helper`);
  const payload = extractOfficialPayload(readFileSync(reference.path));
  const contract = wire.officialContract(payload);
  const expect = wire.verifyEmptyParamEvidence(payload);
  const probes = wire.d4Probes(contract.methods, expect);
  const tally = probes.reduce((acc, p) => ({ ...acc, [p.mode]: (acc[p.mode] ?? 0) + 1 }), {});
  // 43 个方法：18 个只读存在性、15 个有取证期望、10 个不探测。
  assert.deepEqual(tally, { presence: 18, contract: 15, excluded: 10 });
  assert.equal(contract.methods.length, 43);
});

test("C10b D7 只在无其他 Helper 且租约空闲时发请求", () => {
  assert.equal(wire.d7SkipReason("331 /Fixture.app/Contents/MacOS/ZCode Computer Use --socket /tmp/test.sock", 9, "idle")?.length > 0, true);
  assert.equal(wire.d7SkipReason("9 Drora Computer Use", 9, "observer").length > 0, true);
  assert.equal(wire.d7SkipReason("9 Drora Computer Use\n42 /usr/bin/other", 9, "idle"), null);
  assert.equal(wire.d7SkipReason(null, 9, "idle").length > 0, true);
});

test("C10c/e wire 未实现入缺口，异常、跳过和零匹配不能通过", () => {
  const results = [{ verdict: "MATCH" }, ...wire.notImplemented()];
  assert.equal(wire.wireSummary(results).coverageGaps, 3);
  assert.equal(wire.wireSummary(results).exitCode, 0);
  assert.equal(wire.wireSummary(results, { strict: true }).exitCode, 1);
  assert.equal(wire.wireSummary(results, { error: true }).exitCode, 1);
  assert.equal(wire.wireSummary([...results, { verdict: "SKIP" }]).exitCode, 1);
  assert.equal(wire.wireSummary([]).exitCode, 1);
});

test("C10d wire 逐条匹配 id、ok、error.code 与文案及成功结果", () => {
  const expected = { id: 6, ok: false, error: { code: "method_not_found", message: "unknown broker method: fixture" } };
  assert.equal(wire.matchesReply(expected, expected), true);
  assert.equal(wire.matchesReply({ ...expected, error: { ...expected.error, message: "wrong" } }, expected), false);
  assert.equal(wire.matchesReply({ id: 8, ok: true, result: { ok: true } }, { id: 8, ok: true, result: { ok: true } }), true);
  assert.equal(wire.matchesReply({ id: 8, ok: true, error: {}, result: { ok: true } }, { id: 8, ok: true }), false);
});

test("C10f 二进制身份证据含路径和 sha256", () => {
  const file = new URL(import.meta.url);
  const identity = wire.binaryIdentity(file);
  assert.match(identity.sha256, /^[a-f0-9]{64}$/);
  assert.match(identity.path, /s1-tools-parity\.node-test\.mjs$/);
});

for (const [tool, mod] of [["parity-e2e", e2e], ["parity-host-r3", host], ["parity-engine-js", engine]]) {
  test(`C11 ${tool} 显式汇总、默认与严格退出码`, () => {
    const source = readFileSync(new URL(`../tools/${tool}.mjs`, import.meta.url), "utf8");
    const summary = mod.coverageSummary({ skipped: 1 }, ["--require-full-coverage"], {});
    assert.equal(summary.exitCode, 1);
    assert.equal(summary.line, `SUMMARY ${tool}: skipped=1 coverageGaps=1`);
    assert.equal(mod.coverageSummary({ skipped: 1 }, [], { CUA_REQUIRE_FULL_COVERAGE: "1" }).exitCode, 1);
    assert.equal(mod.coverageSummary({ skipped: 1 }, [], {}).exitCode, 0);
    assert.equal(mod.coverageSummary({ diff: 1 }, [], {}).exitCode, 1);
    assert.equal(mod.coverageSummary({}, [], {}).exitCode, 0);
    assert.match(source, /coverageSummary\(/);
  });
}

test("C11 E2E 预期成功的双侧相同异常不能假绿", () => {
  const out = { official: { thrown: "missing" }, ours: { thrown: "missing" } };
  assert.equal(e2e.classifyScenario(out, [], false).verdict, "DIFF");
  assert.equal(e2e.classifyScenario(out, [], true).verdict, "MATCH");
  const tcc = { official: { thrown: "Accessibility not granted" }, ours: { thrown: "Accessibility not granted" } };
  assert.equal(e2e.classifyScenario(tcc, [], false).verdict, "SKIP");
});

test("C11 L2 使用公开 MCP 名称，保留空文本 no-op 场景", () => {
  const source = readFileSync(new URL("../tools/parity-e2e.mjs", import.meta.url), "utf8");
  assert.match(source, /judge\("type[^"]*", "type",/);
  assert.match(source, /judge\("key[^"]*", "key",/);
  assert.doesNotMatch(source, /judge\([^\n]+, "(type_text_to_app|press_key_to_app)",/);
});

test("C10d 从官方 SEA 模块提取成功形态和错误文案，缺字段直接失败", () => {
  const payload = [
    "// broker/ipcVersion.js",
    "var CUA_BROKER_IPC_VERSION = 3;",
    "// broker/brokerProtocol.js",
    ...Array.from({ length: 5 }, (_, index) => `return { code: "invalid_request", message: "fixture-${index}" };`),
    'return errorResponse(request.id, "method_not_found", `unknown broker method: ${request.method}`);',
    "// broker/server/brokerServer.js",
    'authenticated: true, authRole: "tool",',
    'return errorResponse(request.id, "version_mismatch", `fixture version`);',
    "// broker/server/helperMain.js",
    'process.stderr.write("fixture --launcher-pid did not verify\\n");',
    "// broker/server/controllerCoordinator.js",
    "return { ok: true, controller: publicOwner(result.owner) };",
    "// broker/server/controllerLease.js",
    'if (read.state === "missing")',
    '  return { state: "free" };',
    "// broker/server/electronNativeBackend.js",
    'api_version: "ZCodeComputerUseIPC-1", framing: "ndjson",',
    "// broker/types.js",
    'var BROKER_METHODS = ["broker_info"];',
  ].join("\n");
  const contract = wire.officialContract(payload);
  assert.equal(contract.leaseIdleState, "free");
  assert.equal(contract.unknownMethod.message, 'unknown broker method: ${request.method}');
  assert.equal(contract.brokerInfo.framing, "ndjson");
  assert.throws(() => wire.officialContract(payload.replace('framing: "ndjson",', "")), /契约不完整/);
});
