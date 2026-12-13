// probe-win-exit-states.mjs（退出状态矩阵探针，win 规格 §17.4.4 第 2 条、台账 116 第三块）的判定逻辑用例。
// 探针本身只能在 Windows 上对着真插件跑；这里用构造的子进程报告把它「怎么判一格的结局、怎么对照参照件、怎么判整轮」
// 的分支钉住——尤其是「状态没有真正到达的格子永远不算通过」「参照件也崩才抵得掉本仓的崩、且退出码要相同」这两条，
// 它们松了整份矩阵就是假绿。另有一条用假插件走一遍子进程的 Ghost 记录生成，钉住「记录的写法与判定方对得上」；
// 两条钉住宿主的确定顺序（普通 node 启动时必须找到仓库里的 Electron）与报告里的探针文件哈希。
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  CHILD_MARK,
  DEFAULT_ELECTRON_HOST,
  EXIT_KINDS,
  STATES,
  buildCases,
  classifyCell,
  decideVerdict,
  expandState,
  judgeReached,
  parseCliArgs,
  reachGhostState,
  relateCells,
  resolveElectronHost,
  sha256OfFile,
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
  // record-only（跑修复前的件）：崩溃只记录；invalid 仍然退出码 2。
  assert.equal(decideVerdict(oneCrash, { recordOnly: true }).exitCode, 0);
  assert.match(decideVerdict(oneCrash, { recordOnly: true }).text, /^RECORD-ONLY/);
  assert.equal(decideVerdict(oneInvalid, { recordOnly: true }).exitCode, 2);
});

test("S2c-P6 对照参照件：本仓崩的格，只有参照件同格也崩且退出码相同才不计失败", () => {
  const ok = (name) => ({ name, status: "ok", exitCode: 0, signal: null });
  const crash = (name, exitCode) => ({ name, status: "crash", exitCode, signal: null });
  const sig = (name, signal) => ({ name, status: "crash", exitCode: null, signal });
  const G = -1073740791; // 0xC0000409

  // 同一格、同一退出码：same。
  assert.deepEqual(
    relateCells(
      [ok("atpoint-exit"), crash("ghost-exit", G)],
      [ok("atpoint-exit"), crash("ghost-exit", G)],
    ),
    [null, "same"],
  );
  // 参照件这一格不崩：worse。
  assert.deepEqual(relateCells([crash("atpoint-exit", -36861)], [ok("atpoint-exit")]), ["worse"]);
  // 参照件也崩、但退出码不同：worse——对齐的要求是相同，不是「都崩就行」。
  assert.deepEqual(
    relateCells([crash("atpoint-exit", -36861)], [crash("atpoint-exit", -1073741819)]),
    ["worse"],
  );
  // 参照件这一格是 invalid、hang、根本没有这一格、或者没有参照件：都不能拿来抵——退出码（信号）相同也不能。
  assert.deepEqual(
    relateCells(
      [crash("ghost-exit", G)],
      [{ name: "ghost-exit", status: "invalid", exitCode: G, signal: null }],
    ),
    ["worse"],
  );
  assert.deepEqual(
    relateCells(
      [sig("ghost-exit", "SIGTERM")],
      [{ name: "ghost-exit", status: "hang", exitCode: null, signal: "SIGTERM" }],
    ),
    ["worse"],
  );
  assert.deepEqual(relateCells([crash("ghost-exit", G)], []), ["worse"]);
  assert.deepEqual(relateCells([crash("ghost-exit", G)], null), ["worse"]);
  // 被信号终止的格：信号相同才算 same。
  assert.deepEqual(relateCells([sig("load-exit", "SIGSEGV")], [sig("load-exit", "SIGSEGV")]), [
    "same",
  ]);
  assert.deepEqual(relateCells([sig("load-exit", "SIGSEGV")], [sig("load-exit", "SIGABRT")]), [
    "worse",
  ]);
  // 参照件崩而本仓 ok：better。本仓的 hang／invalid 不参与对照。
  assert.deepEqual(relateCells([ok("ghost-exit")], [crash("ghost-exit", G)]), ["better"]);
  assert.deepEqual(
    relateCells(
      [
        { name: "a", status: "hang", exitCode: null, signal: "SIGTERM" },
        { name: "b", status: "invalid", exitCode: 0, signal: null },
      ],
      [crash("a", G), crash("b", G)],
    ),
    [null, null],
  );

  // 整轮：3 格与参照件相同地崩 → PASS，文字里写明对照的读数。
  const threeSame = { ok: 13, crash: 3, hang: 0, invalid: 0 };
  const pass = decideVerdict(threeSame, {
    recordOnly: false,
    relations: [...Array(13).fill(null), "same", "same", "same"],
  });
  assert.equal(pass.exitCode, 0);
  assert.equal(
    pass.text,
    "PASS（16 格：ok=13 crash=3 hang=0 invalid=0；对照参照件：本仓崩而参照件同格同退出码 3 格，参照件崩而本仓不崩 0 格，本仓多出来的 0 格）",
  );
  // better 的格数要如实写出来。
  assert.match(
    decideVerdict(
      { ok: 15, crash: 1, hang: 0, invalid: 0 },
      {
        recordOnly: false,
        relations: [...Array(15).fill("better"), "same"],
      },
    ).text,
    /参照件崩而本仓不崩 15 格，本仓多出来的 0 格）$/,
  );
  // 一格 same、一格 worse：FAIL——same 的格数不得把 worse 的盖住。
  const oneWorse = decideVerdict(
    { ok: 2, crash: 2, hang: 0, invalid: 0 },
    {
      recordOnly: false,
      relations: [null, null, "same", "worse"],
    },
  );
  assert.equal(oneWorse.exitCode, 1);
  assert.match(oneWorse.text, /本仓多出来的 1 格/);
  // better 的格再多，也抵不掉一格 worse。
  assert.equal(
    decideVerdict(
      { ok: 14, crash: 1, hang: 0, invalid: 0 },
      {
        recordOnly: false,
        relations: [...Array(14).fill("better"), "worse"],
      },
    ).exitCode,
    1,
  );
  // 挂起：即使参照件的同一格也挂起也不行（hang 不参与对照）。
  assert.equal(
    decideVerdict(
      { ok: 14, crash: 1, hang: 1, invalid: 0 },
      {
        recordOnly: false,
        relations: [...Array(14).fill(null), "same", null],
      },
    ).exitCode,
    1,
  );
  // invalid：照样不能判通过。
  assert.equal(
    decideVerdict(
      { ok: 14, crash: 1, hang: 0, invalid: 1 },
      {
        recordOnly: false,
        relations: [...Array(14).fill(null), "same", null],
      },
    ).exitCode,
    2,
  );
  // 不带参照件（relations 不传）：同样的读数判 FAIL，文字里没有对照那一段。
  const noRef = decideVerdict(threeSame, { recordOnly: false });
  assert.equal(noRef.exitCode, 1);
  assert.doesNotMatch(noRef.text, /对照参照件/);
  // record-only：带不带对照都只记录。
  assert.equal(
    decideVerdict(
      { ok: 0, crash: 1, hang: 0, invalid: 0 },
      { recordOnly: true, relations: ["worse"] },
    ).exitCode,
    0,
  );
});

// 假插件：ghostShow 之后 shown 为真，ghostHide 之后为假；behavior 可以改坏每一环。
function fakeGhostAddon(behavior = {}) {
  const state = { ready: behavior.ready ?? true, enabled: true, shown: false };
  const calls = [];
  return {
    state,
    calls,
    async ghostSetEnabled() {
      calls.push("setEnabled");
      return behavior.setEnabled ?? true;
    },
    async ghostInit() {
      calls.push("init");
      return behavior.init ?? true;
    },
    async ghostShow() {
      calls.push("show");
      if (behavior.showTakesEffect ?? true) state.shown = true;
      return true;
    },
    async ghostHide() {
      calls.push("hide");
      if (behavior.hideTakesEffect ?? true) state.shown = false;
      return true;
    },
    ghostState() {
      return { ...state };
    },
  };
}

test("S2c-P7 子进程写的 Ghost 记录与判定方对得上：用假插件把三种状态各走一遍，再交给 judgeReached", async () => {
  // 探针第 2 版的缺陷：ghosthide 收尾时光标已经收起，记录里的 shown 是 false，judgeReached 却要求它为 true，
  // 官方与被测件的 ghosthide 两格都被判成「没有到达」。手写的报告样本抓不到这种错，所以这里用真的记录生成函数。
  const attempt = async (name, fn) => {
    try {
      const v = await fn();
      return v === undefined ? true : v;
    } catch {
      return undefined;
    }
  };
  const noPause = async () => {};
  const reach = (addon, kind) =>
    reachGhostState(
      addon,
      kind,
      {
        target: null,
        displays: [{ main: true, bounds: [0, 0, 3024, 1898] }],
        attempt,
      },
      noPause,
    );

  // 三种状态都到达：记录交给 judgeReached 没有问题；调用序列也对得上。
  for (const [kind, calls] of [
    ["ghostinit", ["setEnabled", "init"]],
    ["ghost", ["setEnabled", "init", "show"]],
    ["ghosthide", ["setEnabled", "init", "show", "hide"]],
  ]) {
    const addon = fakeGhostAddon();
    const record = await reach(addon, kind);
    assert.deepEqual(judgeReached([kind], { ...reachedOf(), ghost: record }), {
      ok: true,
      problems: [],
    });
    assert.deepEqual(addon.calls, calls);
  }
  const hidden = await reach(fakeGhostAddon(), "ghosthide");
  assert.equal(hidden.shownBeforeHide, true);
  assert.equal(hidden.shown, true, "ghosthide 的 shown 记的是「显示过」，不是收尾时的值");
  assert.equal(hidden.hidden, true);

  // 每一环坏了，判定方都要报出来。
  for (const [behavior, kind, expected] of [
    [{ init: false }, "ghost", /Ghost 覆盖窗线程没有就绪/],
    [{ ready: false }, "ghostinit", /ghostState\(\)\.ready 不是 true/],
    [{ showTakesEffect: false }, "ghost", /ghostState\(\)\.shown 不是 true：光标没有显示/],
    [{ showTakesEffect: false }, "ghosthide", /ghostState\(\)\.shown 不是 true：光标没有显示/],
    [{ hideTakesEffect: false }, "ghosthide", /ghostHide 之后光标仍在显示/],
  ]) {
    const record = await reach(fakeGhostAddon(behavior), kind);
    const judged = judgeReached([kind], { ...reachedOf(), ghost: record });
    assert.equal(judged.ok, false, `${kind} ${JSON.stringify(behavior)} 不应到达`);
    assert.match(judged.problems.join("；"), expected);
  }
});

test("S2c-P8 宿主的确定：--electron、两个环境变量、仓库里的 Electron，按顺序取第一个存在的；都没有就报错，不拿普通 node 去试", () => {
  // 哪些路径「存在」由用例指定；本进程假扮普通 node（execPath 与 isElectron）。
  const hostOf = ({ explicit, env, existing = [], isElectron = false }) =>
    resolveElectronHost(explicit, {
      env: env ?? {},
      exists: (p) => existing.map((e) => path.resolve(e)).includes(p),
      execPath: "/plain/node",
      isElectron,
    });
  const E = "/e/electron.exe";

  assert.equal(hostOf({ explicit: E, existing: [E] }), path.resolve(E));
  // 显式指定的宿主不存在：报错，不悄悄换用别的。
  assert.throws(
    () => hostOf({ explicit: "/typo/electron.exe", existing: [DEFAULT_ELECTRON_HOST] }),
    /找不到 --electron 指定的宿主/,
  );
  assert.equal(
    hostOf({
      env: { PROBE_ELECTRON: "/pe/electron.exe", ZCODE_ELECTRON_PATH: "/zp/electron.exe" },
      existing: ["/pe/electron.exe", "/zp/electron.exe", DEFAULT_ELECTRON_HOST],
    }),
    path.resolve("/pe/electron.exe"),
  );
  assert.equal(
    hostOf({
      env: { PROBE_ELECTRON: "/pe/missing.exe", ZCODE_ELECTRON_PATH: "/zp/electron.exe" },
      existing: ["/zp/electron.exe", DEFAULT_ELECTRON_HOST],
    }),
    path.resolve("/zp/electron.exe"),
  );
  // 环境变量都没设：仓库里的 Electron——CI 就是这个形态（普通 node 启动、不带 --electron）。
  assert.equal(hostOf({ existing: [DEFAULT_ELECTRON_HOST] }), DEFAULT_ELECTRON_HOST);
  // 一个都找不到、本探针又是普通 node 起的：报错。首提的写法在这里退到启动本探针的那个进程，
  // 而插件按 Electron 的 ABI 编译、普通 node 加载不了，退回去只会让每一格都是 invalid。
  assert.throws(() => hostOf({}), /找不到 Electron 宿主/);
  // 本探针自己就是 Electron 起的：宿主就是它。
  assert.equal(hostOf({ isElectron: true }), "/plain/node");

  // 缺省路径与 fork E2E 工具的缺省 command 同源：包目录上两级（仓库根）下的 node_modules/electron/dist/electron.exe。
  const pkgDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  assert.equal(
    DEFAULT_ELECTRON_HOST,
    path.resolve(pkgDir, "..", "..", "node_modules", "electron", "dist", "electron.exe"),
  );
  const forkTool = fs.readFileSync(path.join(pkgDir, "tools", "e2e-fork-win.cjs"), "utf8");
  assert.match(forkTool, /const PKG_DIR = path\.resolve\(\s*TOOL_DIR,\s*"\.\.",?\s*\);/);
  assert.match(
    forkTool,
    /const DEFAULT_ELECTRON = path\.resolve\(\s*PKG_DIR,\s*"\.\.",\s*"\.\.",\s*"node_modules",\s*"electron",\s*"dist",\s*"electron\.exe",?\s*\);/,
  );
});

test("S2c-P9 JSON 报告写明是哪一份探针文件跑出来的：summary.probeSha256 是探针文件自己的 sha256", () => {
  const self = fileURLToPath(
    new URL("../native/reverse/probe-win-exit-states.mjs", import.meta.url),
  );
  // 报告是 main() 在真 Windows 上跑出来的，这里钉写法：字段在 summary 里、取的是本文件（SELF_PATH）的哈希。
  const source = fs.readFileSync(self, "utf8");
  assert.match(
    source,
    /summary: \{\s*probe: PROBE_NAME,\s*probeVersion: PROBE_VERSION,\s*probeSha256: sha256OfFile\(SELF_PATH\),/,
  );
  // 哈希函数算的确实是文件字节的 sha256。
  const want = createHash("sha256").update(fs.readFileSync(self)).digest("hex");
  assert.equal(sha256OfFile(self), want);
});
