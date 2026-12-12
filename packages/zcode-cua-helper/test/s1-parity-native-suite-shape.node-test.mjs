// 能力套件的「等值与形态同时检查」用例（2026-12-12，台账 114 第四轮返修，第四次独立复核第 4、5、7、8、10 条）：
// 桩 API 驱动真实的 compare()，每一种「两侧同错」都要有一个场景并且判 DIFF、退出码非 0；只读能力按源码类型期望
// 各补「两侧都返回错误类型」的场景；listWindows 带 PID 的调用参数、明细不带原文、环境变量保存原值并恢复。
// 与 s1-parity-native-suite.node-test.mjs 共用同一套桩结构（两份都从 s1-parity-native-tools.node-test.mjs 拆出，
// 按测试文件 max-lines 的 800 行上限分文件，用例文件之间不互相 import 以免重复注册）。
import assert from "node:assert/strict";
import { test } from "node:test";

const reverse = "../native/reverse/";
const parity = () => import(reverse + "parity/win-parity-isolated-results.mjs");
// 参数校验行按源码作答（2026-12-12，台账 114 第四轮返修，提交前自查：这些行现在要求两侧都抛 TypeError）：实参形态
// 不符一律抛 TypeError。直接调用桩时抛出的必须是 NativeCallError——compare 只把它当作原生调用的异常，其它异常向上抛。
const { NativeCallError } = await import(reverse + "parity/win-parity-isolated-worker.mjs");
const typeError = () => {
  throw Object.assign(new NativeCallError("bad arguments"), { name: "TypeError" });
};

const win = (windowId, extra = {}) => ({
  windowId,
  ownerPid: 8,
  layer: 0,
  ownerBundleId: "synthetic.bundle",
  ownerName: null,
  ownerActive: false,
  acceptsLeftMouseDown: true,
  title: null,
  bounds: { x: 0, y: 0, width: 10, height: 10 },
  onScreen: true,
  ...extra,
});
const el = (extra = {}) => ({
  // value／has_menu／ownerPid 是 SHAPE_CHECKS.element 要求的键（src/win/ax_win_uia.cc 的 ElementToJs）。
  ref: "rt:3:1-2:generation:7",
  role: "Edit",
  title: null,
  value: null,
  bounds: [0, 0, 1, 1],
  enabled: true,
  focused: false,
  editable: true,
  actions: [],
  has_menu: false,
  ownerPid: 3,
  ...extra,
});
// 窗口对象（src/win/surface_menu_win.cc 的 BuildWindowObject）——listWindows 的条目形态。
const windowEntry = (window_id, extra = {}) => ({
  index: 0,
  title: null,
  bounds: [0, 0, 10, 10],
  window_id,
  main: true,
  focused: false,
  cloaked: false,
  minimized: false,
  ...extra,
});
const app = (pid, bundle_id, name = null) => ({
  pid,
  bundle_id,
  name,
  aumid: null,
  window_id: pid + 1000,
  active: false,
});
const explorer = app(101, "C:\\Windows\\explorer.exe");
const display = (extra = {}) => ({
  id: 1,
  bounds: [0, 0, 10, 10],
  main: true,
  scale_factor: 1.5,
  ...extra,
});

// 只读能力按源码的类型期望作答（依据见 win-parity-expectations.mjs 的注释）。
const suiteBaseline = () => ({
  isTrusted: async () => true,
  probeAccessibility: async () => true,
  probeAccessibilityStatus: async () => ({ ok: true, axError: null }),
  isInteractiveSession: async () => true,
  isScreenCaptureSupported: async () => true,
  screenCaptureStatus: async () => "granted",
  dpiAwarenessInfo: async () => ({ awareness: 2, per_monitor_v2: true, scope: "process" }),
  startupError: async () => null,
  processExecutablePath: async () => null,
  isFocusStealPrevented: async () => false,
  cancelPendingInputHolds: async () => true,
  preventActivation: async () => false,
  reenableActivation: async () => true,
  isTargetElevated: async () => false,
  displays: async () => [display()],
  cursorPoint: async () => ({ x: 10, y: 20 }),
  listApplications: async () => [explorer],
  listWindows: async () => [windowEntry(7)],
  screenCaptureProbeWindows: async () => [win(7)],
  elementAtPoint: async (x, y) =>
    typeof x === "number" && typeof y === "number" ? el() : typeError(),
  // 对无效引用的调用按源码作答：实参形态合法、引用解析不到，四个动作导出都返回 {ok:false, axError:"invalid_element"}
  //（src/win/ax_win_uia.cc 的 PerformAction／SelectText／SetValue／SetFocused；封套见 src/win/ax_win_state.cc 的
  // AxErrorResult），readElement 对解析不到的引用返回 null（同文件 ReadElement）。
  performAction: async () => ({ ok: false, axError: "invalid_element" }),
  selectText: async () => ({ ok: false, axError: "invalid_element" }),
  setValue: async () => ({ ok: false, axError: "invalid_element" }),
  setFocused: async () => ({ ok: false, axError: "invalid_element" }),
  readElement: async (ref) =>
    typeof ref !== "string" ? typeError() : ref === "bogus-ref" ? null : el(),
  readClipboardTextAsync: async () => ({ ok: false, error: "synthetic" }),
  applicationInfo: async (pid) => (typeof pid === "number" ? null : typeError()),
  applicationInfoByAumid: async (aumid) => (typeof aumid === "string" ? null : typeError()),
  captureApp: async (pid) => (typeof pid === "number" ? null : typeError()),
  moveTo: async (x, y) => (Number.isFinite(x) && Number.isFinite(y) ? false : typeError()),
  scrollAt: async (x, y, delta, direction) =>
    [x, y, delta].every(Number.isFinite) && typeof direction === "string" ? false : typeError(),
  mouseDown: async (button) => (typeof button === "string" ? false : typeError()),
  mouseUp: async (button) => (typeof button === "string" ? false : typeError()),
  drag: async (...args) => (args.length >= 5 ? false : typeError()),
  clickAtPoint: async (...args) => (args.length >= 4 ? false : typeError()),
  typeTextGlobal: async (text) => (typeof text === "string" ? true : typeError()),
  pressKeyGlobal: async (text) => (typeof text === "string" ? true : typeError()),
  keyDownGlobal: async (text) => (typeof text === "string" ? true : typeError()),
  keyUpGlobal: async (text) => (typeof text === "string" ? true : typeError()),
  holdKeyGlobal: async (...args) => (args.length >= 2 ? false : typeError()),
  holdKeyGlobalAsync: async (...args) => (args.length >= 2 ? false : typeError()),
  writeClipboardTextAsync: async (...args) =>
    args.length === 1 && typeof args[0] === "string" ? { ok: true } : typeError(),
});
const stubSide = (overrides, types = { isTrusted: "function", elementAtPoint: "function" }) => ({
  pid: 4242,
  types,
  api: new Proxy(overrides, {
    get: (target, method) =>
      typeof method === "string" && Object.hasOwn(target, method)
        ? target[method]
        : async () => null,
  }),
});
// 用例内的环境变量：保存原值并在 finally 恢复（第四次独立复核第 10 条：此前直接 delete，预设值丢失）。
const withEnv = async (vars, run) => {
  const saved = Object.entries(vars).map(([key]) => [key, process.env[key]]);
  Object.assign(process.env, vars);
  try {
    return await run();
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
};
async function runSuite(origOverrides = {}, restOverrides = {}, origTypes, restTypes) {
  // 覆盖对象必须是普通对象：把桩函数直接当覆盖对象传进来（展开后什么都不覆盖）会让场景悄悄退化成基线。
  for (const overrides of [origOverrides, restOverrides]) assert.equal(typeof overrides, "object");
  const { compare } = await import(reverse + "parity-native.mjs");
  const lines = [];
  const original = console.log;
  console.log = (line) => lines.push(String(line));
  try {
    const code = await compare(
      stubSide({ ...suiteBaseline(), ...origOverrides }, origTypes),
      stubSide({ ...suiteBaseline(), ...restOverrides }, restTypes),
    );
    return { code, lines, rows: lines.filter((line) => /^(MATCH|DIFF|SKIP) /.test(line)) };
  } catch (error) {
    return { thrown: error, lines, rows: lines.filter((line) => /^(MATCH|DIFF|SKIP) /.test(line)) };
  } finally {
    console.log = original;
  }
}
const rowStatus = (rows, name) =>
  rows
    .find((row) => row.slice(6).startsWith(name))
    ?.slice(0, 5)
    .trim();
const rowOf = (rows, name) => rows.find((row) => row.slice(6).split("  →")[0] === name);
// 只替换 elementAtPoint(10,10) 的返回；(1280,700) 的回环行仍拿基线的元素，场景之间互不牵连。
// 实参不是两个 number 时（参数校验行）交回基线桩按源码抛 TypeError。
const at = (value) => ({
  elementAtPoint: async (x, y) =>
    x === 10 && y === 10 ? value : suiteBaseline().elementAtPoint(x, y),
});
const of = (value) => ({ cursorPoint: async () => value });
const listing = (rows) => ({ listApplications: async () => rows });
const windowing = (rows) => ({ listWindows: async () => rows });
const showing = (rows) => ({ displays: async () => rows });
const probing = (rows) => ({ screenCaptureProbeWindows: async () => rows });
// readElement 的场景桩：对 bogus 引用仍按源码返回 null，只改有效引用的回读。
// 实参不是 string 时（参数校验行）交回基线桩按源码抛 TypeError。
const reading = (readback) => ({
  readElement: async (ref) =>
    typeof ref !== "string"
      ? suiteBaseline().readElement(ref)
      : ref === "bogus-ref"
        ? null
        : readback,
});
// 四个动作导出对 bogus 引用的返回（场景用）。
// 参数校验行里 applicationInfoByAumid 那一行的作答（场景用）：该行要求抛 TypeError，这里让它返回值。
const answering = (value) => ({ applicationInfoByAumid: async () => value });
const notAnEnvelope = (value) => ({
  performAction: async () => value,
  selectText: async () => value,
  setValue: async () => value,
  setFocused: async () => value,
});

test("B8 导出面的类型期望：两侧的导出名表都坏（空名）也判 DIFF，不因为相等而放过", async () => {
  const { code, rows } = await runSuite({}, {}, { "": "function" }, { "": "function" });
  assert.equal(code, 1);
  assert.equal(rowStatus(rows, "export names"), "DIFF");
  assert.equal(rowStatus(rows, "export types all function"), "MATCH");
});

test("B8 两侧同错也判 DIFF（等值与形态同时检查，第四次独立复核第 4、5 条）：退出码非 0，对应用的行是 DIFF", async () => {
  for (const [label, origOverrides, restOverrides, name] of [
    [
      "cursorPoint 两侧都是非有限坐标",
      of({ x: NaN, y: Infinity }),
      of({ x: NaN, y: Infinity }),
      "cursorPoint",
    ],
    ["displays 两侧都是 null", showing(null), showing(null), "displays"],
    [
      "显示器 scale_factor 两侧都不是正数",
      showing([display({ scale_factor: -1 })]),
      showing([display({ scale_factor: -1 })]),
      "displays",
    ],
    [
      "抓窗项两侧都没有 bounds",
      probing([win(7, { bounds: undefined })]),
      probing([win(7, { bounds: undefined })]),
      "screenCaptureProbeWindows",
    ],
    [
      "抓窗 windowId 两侧都重复",
      probing([win(7), win(7)]),
      probing([win(7), win(7)]),
      "screenCaptureProbeWindows",
    ],
    [
      "listWindows 条目两侧都不是窗口对象",
      windowing([{ windowId: 7 }]),
      windowing([{ windowId: 7 }]),
      "listWindows",
    ],
    [
      "listWindows 的 window_id 两侧都重复",
      windowing([windowEntry(7), windowEntry(7)]),
      windowing([windowEntry(7), windowEntry(7)]),
      "listWindows",
    ],
    [
      "应用列表两侧都有不是应用条目的项",
      listing([explorer, { foo: 1 }]),
      listing([explorer, { foo: 1 }]),
      "listApplications",
    ],
    [
      "激活切换两侧都返回错误的值",
      { preventActivation: async () => true },
      { preventActivation: async () => true },
      "preventActivation toggle",
    ],
    [
      "回环两侧回读的 bounds 都与原元素不同",
      reading(el({ bounds: [9, 9, 9, 9] })),
      reading(el({ bounds: [9, 9, 9, 9] })),
      "readElement round-trip (orig)",
    ],
    // bogus AX 路径（施工方集成时按源码补的断言）：两侧都返回 null、或失败封套的 ok 是 true，相等也不放过。
    [
      "四个动作导出两侧都返回 null",
      notAnEnvelope(null),
      notAnEnvelope(null),
      "performAction(bogus)",
    ],
    [
      "四个动作导出两侧的封套 ok 都是 true",
      notAnEnvelope({ ok: true, axError: "invalid_element" }),
      notAnEnvelope({ ok: true, axError: "invalid_element" }),
      "setFocused(bogus)",
    ],
    [
      "readElement(bogus) 两侧都返回元素",
      { readElement: async () => el() },
      { readElement: async () => el() },
      "readElement(bogus)",
    ],
    // 提交前自查补的两类：动作导出两侧都给出别的错误码（实参合法、引用解析不到时应是 invalid_element）；
    // 参数校验行两侧都不抛、返回值相同。
    [
      "四个动作导出两侧都返回 illegal_argument",
      notAnEnvelope({ ok: false, axError: "illegal_argument" }),
      notAnEnvelope({ ok: false, axError: "illegal_argument" }),
      "setValue(bogus)",
    ],
    [
      "四个动作导出两侧的封套都多一个键",
      notAnEnvelope({ ok: false, axError: "invalid_element", extra: 1 }),
      notAnEnvelope({ ok: false, axError: "invalid_element", extra: 1 }),
      "selectText(bogus)",
    ],
    [
      "参数校验行两侧都不抛、返回 null",
      answering(null),
      answering(null),
      "validation: applicationInfoByAumid",
    ],
    [
      "参数校验行两侧都不抛、返回同一个失败封套",
      answering({ ok: false, axError: "illegal_argument" }),
      answering({ ok: false, axError: "illegal_argument" }),
      "validation: applicationInfoByAumid",
    ],
  ]) {
    const { code, rows } = await runSuite(origOverrides, restOverrides);
    assert.equal(code, 1, label);
    assert.equal(rowStatus(rows, name), "DIFF", label);
  }
  // 四个动作导出逐行都有断言（不是一个行名前缀盖住其余）。
  for (const name of [
    "performAction(bogus)",
    "selectText(bogus)",
    "setValue(bogus)",
    "setFocused(bogus)",
  ]) {
    const { code, rows } = await runSuite(notAnEnvelope(null), notAnEnvelope(null));
    assert.equal(code, 1, name);
    const row = rowOf(rows, name);
    assert.equal(row?.slice(0, 5).trim(), "DIFF", name);
    assert.ok(
      row.includes('应等于 AX 失败封套 {ok:false, axError:"invalid_element"}，实际 null'),
      row,
    );
  }
  // 错误码不对、封套多一个键：四个动作导出逐行判 DIFF（实参合法、引用解析不到时应是 invalid_element）。
  for (const wrong of [
    { ok: false, axError: "illegal_argument" },
    { ok: false, axError: "invalid_element", extra: 1 },
  ]) {
    const { code, rows } = await runSuite(notAnEnvelope(wrong), notAnEnvelope(wrong));
    assert.equal(code, 1);
    for (const name of [
      "performAction(bogus)",
      "selectText(bogus)",
      "setValue(bogus)",
      "setFocused(bogus)",
    ]) {
      const row = rowOf(rows, name);
      assert.equal(row?.slice(0, 5).trim(), "DIFF", `${JSON.stringify(wrong)}：${name}`);
      assert.ok(row.includes('应等于 AX 失败封套 {ok:false, axError:"invalid_element"}'), row);
    }
  }
  // (10,10) 元素两侧都只有畸形 ref 与数字 role：结局行（形态并入）与夹具行都判 DIFF。
  const malformed = await runSuite(
    at({ ref: "not-a-ref", role: 123 }),
    at({ ref: "not-a-ref", role: 123 }),
  );
  assert.equal(malformed.code, 1);
  assert.equal(rowStatus(malformed.rows, "elementAtPoint(10,10) outcome"), "DIFF");
  assert.equal(rowOf(malformed.rows, "elementAtPoint(10,10)")?.slice(0, 5).trim(), "DIFF");
  // 回环一侧回读是错误封套：回读不是元素，且两侧回读整体不等（跨行条件）——两行都判 DIFF。
  //（对 bogus 引用的调用仍按源码返回 null，场景之间互不牵连。）
  const envelope = await runSuite({}, reading({ ok: false, axError: "invalid_target" }));
  assert.equal(envelope.code, 1);
  assert.equal(rowStatus(envelope.rows, "readElement round-trip (orig)"), "DIFF");
  assert.equal(rowStatus(envelope.rows, "readElement round-trip (rest)"), "DIFF");
  // 明细能看出是哪一侧、缺什么（只写字段路径与形状）。
  assert.ok(
    envelope.rows
      .find((row) => row.startsWith("DIFF  readElement round-trip (rest)"))
      ?.includes("我方形态不满足：回读不是元素（axError）"),
    envelope.rows.join("\n"),
  );
});

test("B8 只读能力的类型期望：两侧都返回错误类型也判 DIFF（两侧同错不放过；明细写期望与实际形状）", async () => {
  for (const [label, overrides, name, expectation] of [
    ["isTrusted 两侧都是字符串", { isTrusted: async () => "yes" }, "isTrusted", "应是布尔"],
    [
      "probeAccessibility 两侧都是字符串",
      { probeAccessibility: async () => "yes" },
      "probeAccessibility",
      "应是布尔",
    ],
    [
      "probeAccessibilityStatus 两侧都是字符串",
      { probeAccessibilityStatus: async () => "granted" },
      "probeAccessibilityStatus",
      "应是普通对象",
    ],
    [
      "isInteractiveSession 两侧都是数字",
      { isInteractiveSession: async () => 1 },
      "isInteractiveSession",
      "应是布尔",
    ],
    [
      "isScreenCaptureSupported 两侧都是 null",
      { isScreenCaptureSupported: async () => null },
      "isScreenCaptureSupported",
      "应是布尔",
    ],
    [
      "screenCaptureStatus 两侧都不在取值集合",
      { screenCaptureStatus: async () => "maybe" },
      "screenCaptureStatus",
      "应是 granted／unknown／denied 之一",
    ],
    [
      "dpiAwarenessInfo 两侧都缺键",
      { dpiAwarenessInfo: async () => ({ awareness: 2 }) },
      "dpiAwarenessInfo",
      "per_monitor_v2 应是布尔",
    ],
    [
      "startupError 两侧都是数字",
      { startupError: async () => 42 },
      "startupError",
      "应是字符串或 null",
    ],
    [
      "processExecutablePath 两侧都是字符串（套件无参调用，期望 null）",
      { processExecutablePath: async () => "C:\\synthetic\\tool.exe" },
      "processExecutablePath",
      "应是 null",
    ],
    [
      "isFocusStealPrevented 两侧都是 true",
      { isFocusStealPrevented: async () => true },
      "isFocusStealPrevented(initial)",
      "期望 false",
    ],
    [
      "cancelPendingInputHolds 两侧都是数字",
      { cancelPendingInputHolds: async () => 1 },
      "cancelPendingInputHolds",
      "应是布尔",
    ],
  ]) {
    const { code, rows } = await runSuite(overrides, overrides);
    assert.equal(code, 1, label);
    const row = rowOf(rows, name);
    assert.equal(row?.slice(0, 5).trim(), "DIFF", label);
    assert.ok(row?.includes(expectation), `${label}：${row}`);
  }
});

test("B8 listWindows 带合法 PID：两侧用同一个 PID（取自官方侧第一个 window_id > 0 的应用条目），取不到时记 SKIP", async () => {
  const calls = { orig: [], rest: [] };
  const spy = (side) => async (pid) => {
    calls[side].push(pid);
    return [windowEntry(7)];
  };
  const { code, rows } = await runSuite({ listWindows: spy("orig") }, { listWindows: spy("rest") });
  assert.equal(code, 0);
  // 探针条目 window_id = 1101 > 0，PID 取 explorer.pid = 101；恰好一次调用、两侧同一个 PID（不再有无参调用）。
  assert.deepEqual(calls.orig, [explorer.pid]);
  assert.deepEqual(calls.rest, [explorer.pid]);
  assert.equal(rowStatus(rows, "listWindows"), "MATCH");
  // 官方侧应用列表为空：没有 window_id > 0 的条目可用，两侧都不调用，listWindows 记 SKIP（覆盖缺口）。
  const empty = await runSuite(
    { ...listing([]), listWindows: spy("orig") },
    { ...listing([]), listWindows: spy("rest") },
  );
  assert.equal(rowStatus(empty.rows, "listWindows"), "SKIP");
  assert.deepEqual(calls.orig, [explorer.pid]);
  assert.deepEqual(calls.rest, [explorer.pid]);
  // 官方侧条目 window_id > 0 但 pid 不可用：同样 SKIP，不带坏 PID 调用。
  const unusable = {
    pid: "x",
    window_id: 5,
    bundle_id: null,
    name: null,
    aumid: null,
    active: false,
  };
  const malformed = await runSuite(
    { ...listing([unusable]), listWindows: spy("orig") },
    { ...listing([unusable]), listWindows: spy("rest") },
  );
  assert.equal(rowStatus(malformed.rows, "listWindows"), "SKIP");
  assert.deepEqual(calls.orig, [explorer.pid]);
  assert.deepEqual(calls.rest, [explorer.pid]);
});

test("B8 明细不带原文：标题、可执行路径、界面内容的哨兵字符串不出现在任何输出行（第四次独立复核第 7 条）", async () => {
  const TITLE = "SENTINEL-WINDOW-TITLE";
  const EXE = "SENTINEL-EXE-PATH";
  const UI = "SENTINEL-UI-CONTENT";
  const origOverrides = {
    ...listing([app(101, EXE, UI)]),
    ...probing([win(7, { title: TITLE, ownerName: TITLE })]),
    ...at(el({ title: TITLE, value: UI })),
  };
  const restOverrides = {
    ...listing([{ ...app(101, EXE, UI), active: true }]),
    ...probing([win(7, { title: TITLE, ownerName: TITLE, ownerActive: true })]),
    ...at(el({ title: TITLE, value: `${UI}-2` })),
  };
  const { code, rows, lines } = await runSuite(origOverrides, restOverrides);
  assert.equal(code, 1);
  // 三行的 DIFF 明细确实产生了（先证明明细存在，「不出现哨兵」的断言才不空转）。
  for (const name of ["listApplications", "screenCaptureProbeWindows", "elementAtPoint(10,10)"]) {
    assert.equal(rowOf(rows, name)?.slice(0, 5).trim(), "DIFF", name);
  }
  for (const line of lines) {
    assert.equal(line.includes(TITLE), false, line);
    assert.equal(line.includes(EXE), false, line);
    assert.equal(line.includes(UI), false, line);
  }
});

test("B8 预设的 UIPI 环境变量在用例结束后原样还在（第四次独立复核第 10 条：保存原值并恢复，不直接删除）", async () => {
  const { READ_ONLY_CATALOG_SIZE } = await parity();
  // 先预设（模拟 CI 作业在用例启动前已设置好的 UIPI 变量），全程不删除这两键。
  await withEnv({ CUA_UIPI_MODE: "high", CUA_UIPI_EXPLORER_PID: "1234" }, async () => {
    // 用例内部把变量改写成另一组值再跑一遍（走 withEnv 的保存-恢复路径；旧实现在这里直接 delete）。
    await withEnv({ CUA_UIPI_MODE: "medium", CUA_UIPI_HIGH_TARGET_PID: "5678" }, async () => {
      const { rows } = await runSuite();
      assert.equal(rows.length, READ_ONLY_CATALOG_SIZE.medium);
    });
    // 内层结束：恢复到预设值，而不是被删掉；内层独有变量消失，预设的靶进程变量原样还在。
    assert.equal(process.env.CUA_UIPI_MODE, "high");
    assert.equal(process.env.CUA_UIPI_EXPLORER_PID, "1234");
    assert.equal(process.env.CUA_UIPI_HIGH_TARGET_PID, undefined);
    // 预设值下整套件仍可运行（high 模式 54 行、退出 0）。
    const { code, rows } = await runSuite();
    assert.equal(code, 0);
    assert.equal(rows.length, READ_ONLY_CATALOG_SIZE.high);
    assert.equal(rowStatus(rows, "isTargetElevated(explorer)"), "MATCH");
  });
  // 外层结束：清理本用例引入的变量（这些键此前不存在）。
  assert.equal(process.env.CUA_UIPI_MODE, undefined);
  assert.equal(process.env.CUA_UIPI_EXPLORER_PID, undefined);
});
