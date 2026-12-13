// probe-win-exit-states.mjs（退出状态矩阵探针，win 规格 §17.4.4 第 2 条、台账 116 第三块）的判定逻辑用例。
// 探针本身只能在 Windows 上对着真插件跑；这里用构造的子进程报告把它「怎么判一格的结局、怎么判整轮」
// 的分支钉住——尤其是「状态没有真正到达的格子永远不算通过」这一条，它松了整份矩阵就是假绿。
import assert from "node:assert/strict";
import test from "node:test";
import {
  CHILD_MARK,
  EXIT_KINDS,
  STATES,
  buildCases,
  classifyCell,
  decideVerdict,
  expandState,
  judgeReached,
  parseCliArgs,
} from "../native/reverse/probe-win-exit-states.mjs";

const SHA = "a".repeat(64);
const reachedOf = (patch = {}) => ({
  load: { ok: true, exports: 97 },
  target: { ok: true, exe: "charmap.exe", pid: 4321, windows: [{ bounds: [41, 125, 954, 826] }] },
  atpoint: { ok: true, count: 37 },
  ghost: { ok: true, init: true, ready: true, enabled: true, shown: true, hidden: true },
  paste: { ok: true, token: 1, error: null },
  ...patch,
});
const reportOf = (state, patch = {}) => ({
  probe: CHILD_MARK,
  state,
  states: expandState(state),
  addonSha256: SHA,
  reached: reachedOf(),
  ...patch,
});
const cell = (state, exitCode, extra = {}) =>
  classifyCell({
    exitCode,
    signal: null,
    timedOut: false,
    report: reportOf(state),
    expectedSha: SHA,
    states: expandState(state),
    ...extra,
  });

test("S2c-P1 默认 16 格：8 种状态 × 2 种退出方式；--only 只挑状态", () => {
  const cases = buildCases("");
  assert.equal(cases.length, STATES.length * EXIT_KINDS.length);
  assert.deepEqual(
    cases.slice(0, 2).map((c) => `${c.state}-${c.exitKind}`),
    ["load-exit", "load-natural"],
  );
  assert.equal(new Set(cases.map((c) => `${c.state}-${c.exitKind}`)).size, 16);
  assert.deepEqual(
    buildCases("paste, ghost").map((c) => `${c.state}-${c.exitKind}`),
    ["ghost-exit", "ghost-natural", "paste-exit", "paste-natural"],
  );
  assert.throws(() => buildCases("paste, typo"), /未知状态: typo/);
  assert.deepEqual(expandState("all"), ["atpoint", "ghost", "paste"]);
  assert.deepEqual(expandState("ghosthide"), ["ghosthide"]);
});

test("S2c-P2 参数：--addon 必填，--timeout-ms 必须是正整数，未知参数报错", () => {
  assert.throws(() => parseCliArgs([]), /缺少 --addon/);
  assert.throws(() => parseCliArgs(["--addon", "a.node", "--timeout-ms", "0"]), /正整数/);
  assert.throws(() => parseCliArgs(["--addon", "a.node", "--label"]), /缺少取值/);
  assert.throws(() => parseCliArgs(["--addon", "a.node", "--bogus"]), /未知参数/);
  const opts = parseCliArgs([
    "--addon",
    "a.node",
    "--record-only",
    "--only",
    "load",
    "--compare-with",
    "o.node",
  ]);
  assert.equal(opts.recordOnly, true);
  assert.equal(opts.only, "load");
  assert.equal(opts.compareWith, "o.node");
});

test("S2c-P3 状态到达的判断：每一种状态要的证据，缺一样就不算到达", () => {
  assert.equal(judgeReached(["load"], reachedOf()).ok, true);
  assert.deepEqual(judgeReached(["load"], reachedOf({ load: undefined })).problems, [
    "插件没有加载成功",
  ]);

  assert.equal(judgeReached(["windows"], reachedOf()).ok, true);
  assert.equal(judgeReached(["windows"], reachedOf({ target: { ok: false } })).problems.length, 1);
  assert.equal(
    judgeReached(["windows"], reachedOf({ target: { ok: true, windows: [] } })).problems.length,
    1,
  );

  assert.equal(judgeReached(["atpoint"], reachedOf()).ok, true);
  assert.deepEqual(
    judgeReached(["atpoint"], reachedOf({ atpoint: { ok: false, count: 0 } })).problems,
    ["elementAtPoint 没有登记到靶窗进程的任何元素"],
  );
  assert.equal(
    judgeReached(
      ["atpoint"],
      reachedOf({ target: { ok: false }, atpoint: { ok: false, count: 0 } }),
    ).problems.length,
    2,
  );
  // ok 为真但一个元素都没登记到：同样不算到达（ok 与数量都是子进程报的，两个都要看）。
  assert.deepEqual(
    judgeReached(["atpoint"], reachedOf({ atpoint: { ok: true, count: 0 } })).problems,
    ["elementAtPoint 没有登记到靶窗进程的任何元素"],
  );

  assert.equal(
    judgeReached(["ghostinit"], reachedOf({ ghost: { ok: true, ready: true, shown: false } })).ok,
    true,
  );
  assert.equal(
    judgeReached(
      ["ghostinit"],
      reachedOf({ ghost: { ok: false, error: "ghostSetEnabled=true，ghostInit=false" } }),
    ).problems[0],
    "Ghost 覆盖窗线程没有就绪（ghostSetEnabled=true，ghostInit=false）",
  );
  assert.deepEqual(
    judgeReached(["ghost"], reachedOf({ ghost: { ok: true, ready: false } })).problems,
    ["ghostState().ready 不是 true", "ghostState().shown 不是 true：光标没有显示"],
  );
  assert.deepEqual(
    judgeReached(
      ["ghosthide"],
      reachedOf({ ghost: { ok: true, ready: true, shown: true, hidden: false } }),
    ).problems,
    ["ghostHide 之后光标仍在显示"],
  );

  assert.equal(judgeReached(["paste"], reachedOf()).ok, true);
  assert.equal(
    judgeReached(["paste"], reachedOf({ paste: { ok: false, error: "clipboard_busy" } }))
      .problems[0],
    "ProvidedPaste 没有接管成功（clipboard_busy）",
  );
  assert.equal(judgeReached(expandState("all"), reachedOf()).ok, true);
  assert.equal(
    judgeReached(expandState("all"), reachedOf({ atpoint: undefined, ghost: undefined })).problems
      .length,
    3,
  );
});

test("S2c-P4 一格的结局：状态到达且退出码 0 才是 ok；没到达、没报告、文件不对都是 invalid，不是通过", () => {
  for (const state of STATES)
    assert.equal(cell(state, 0).status, "ok", `${state} 退出码 0 应是 ok`);
  assert.equal(cell("ghost", -1073740791).status, "crash");
  assert.match(cell("ghost", -1073740791).why, /退出码 -1073740791（0xC0000409）/);
  assert.match(cell("atpoint", -36861).why, /（0xFFFF7003）/);
  assert.match(cell("atpoint", -1073741819).why, /（0xC0000005）/);
  assert.equal(cell("load", 1).status, "crash");
  // 被信号终止：结局是 crash，原因要写明是信号，不是「退出码 null」。
  assert.deepEqual(cell("load", null, { signal: "SIGTERM" }), {
    status: "crash",
    why: "被信号 SIGTERM 终止",
  });

  // 关键的一条：退出码 0 但状态没到达（ghostInit 返回 false）——不能记 ok。
  const notReached = classifyCell({
    exitCode: 0,
    signal: null,
    timedOut: false,
    report: reportOf("ghost", {
      reached: reachedOf({ ghost: { ok: false, error: "ghostInit=false" } }),
    }),
    expectedSha: SHA,
    states: ["ghost"],
  });
  assert.equal(notReached.status, "invalid");
  assert.match(notReached.why, /状态没有真正到达：Ghost 覆盖窗线程没有就绪/);

  assert.equal(
    classifyCell({
      exitCode: 0,
      signal: null,
      timedOut: true,
      report: reportOf("load"),
      expectedSha: SHA,
      states: ["load"],
    }).status,
    "hang",
  );
  assert.equal(
    classifyCell({
      exitCode: 1,
      signal: null,
      timedOut: false,
      report: null,
      expectedSha: SHA,
      states: ["load"],
    }).status,
    "invalid",
  );
  assert.equal(
    classifyCell({
      exitCode: 0,
      signal: null,
      timedOut: false,
      report: { probe: "别的东西" },
      expectedSha: SHA,
      states: ["load"],
    }).status,
    "invalid",
  );
  assert.equal(
    cell("load", 0, { report: reportOf("load", { addonSha256: "b".repeat(64) }) }).status,
    "invalid",
  );
  assert.match(
    cell("load", 0, { report: reportOf("load", { addonSha256: "b".repeat(64) }) }).why,
    /不是指定的插件文件/,
  );
});

test("S2c-P5 整轮的判定：全 ok 才 PASS；有 crash／hang 是 FAIL；有 invalid 就不能判通过", () => {
  const ok16 = { ok: 16, crash: 0, hang: 0, invalid: 0 };
  assert.deepEqual(decideVerdict(ok16, { recordOnly: false }), {
    exitCode: 0,
    text: "PASS（16 格：ok=16 crash=0 hang=0 invalid=0）",
  });
  const oneCrash = { ok: 15, crash: 1, hang: 0, invalid: 0 };
  assert.equal(decideVerdict(oneCrash, { recordOnly: false }).exitCode, 1);
  assert.equal(
    decideVerdict({ ok: 15, crash: 0, hang: 1, invalid: 0 }, { recordOnly: false }).exitCode,
    1,
  );
  // 其余全过、只有一格 invalid：仍然不能判通过。
  const oneInvalid = { ok: 15, crash: 0, hang: 0, invalid: 1 };
  assert.equal(decideVerdict(oneInvalid, { recordOnly: false }).exitCode, 2);
  assert.match(decideVerdict(oneInvalid, { recordOnly: false }).text, /矩阵没有跑全，不能判通过/);
  assert.equal(
    decideVerdict({ ok: 0, crash: 0, hang: 0, invalid: 0 }, { recordOnly: false }).exitCode,
    2,
  );
  // record-only（跑修复前的件、官方参照）：崩溃只记录；invalid 仍然退出码 2。
  assert.equal(decideVerdict(oneCrash, { recordOnly: true }).exitCode, 0);
  assert.match(decideVerdict(oneCrash, { recordOnly: true }).text, /^RECORD-ONLY/);
  assert.equal(decideVerdict(oneInvalid, { recordOnly: true }).exitCode, 2);
});
