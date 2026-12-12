// 能力套件（native/reverse/parity-native.mjs 的 compare）的检查逻辑用桩 API 驱动（2026-12-12，台账 114 第二轮返修）：
// 不加载 addon，导出 compare 直接跑。第三轮返修：每一次调用比的是返回值本身，这里按用例覆盖各个撤掉的容忍点，
// 以及两个工具共用的整体序列化（worker 通道能送达的每一种类型）。
// 第四轮返修（2026-12-12，台账 114，第四次独立复核第 4 条）：等值与形态同时检查——夹具按 SHAPE_CHECKS 补齐
// 必需的键，只读能力按源码类型期望作答；「两侧同错也判 DIFF」的场景在 s1-parity-native-suite-shape.node-test.mjs。
// 工具自身的纯函数与源码约定在 s1-parity-native-tools.node-test.mjs；这个文件是 2026-12-12 从那里拆出来的
//（测试文件按 max-lines 的 800 行上限分文件）。
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const reverse = "../native/reverse/";
const parity = () => import(reverse + "parity/win-parity-isolated-results.mjs");
// 参数校验行按源码作答（2026-12-12，台账 114 第四轮返修，提交前自查：这些行现在要求两侧都抛 TypeError）：实参形态
// 不符一律抛 TypeError。直接调用桩时抛出的必须是 NativeCallError——compare 只把它当作原生调用的异常，其它异常向上抛。
const { NativeCallError } = await import(reverse + "parity/win-parity-isolated-worker.mjs");
const typeError = () => {
  throw Object.assign(new NativeCallError("bad arguments"), { name: "TypeError" });
};
const source = (file) => readFile(new URL(file, import.meta.url), "utf8");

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
  // ref 的字面量按合法格式写（rt:<pid>:<数字(-数字)…>:generation:<n>，src/win/ax_win_uia.cc 的 ElementHostKey）；
  // 第四次返修（2026-12-12，台账 114）后归一只认合法格式，畸形 ref 原样参与比较。
  // value／has_menu／ownerPid 是 SHAPE_CHECKS.element 要求的键（ax_win_uia.cc 的 ElementToJs：value 是字符串
  // 或 null、has_menu 是布尔、ownerPid 是整数）。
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
// 窗口对象（src/win/surface_menu_win.cc 的 BuildWindowObject）：index、title、bounds、window_id、main、
// focused、cloaked、minimized——listWindows 的条目形态（SHAPE_CHECKS.window）。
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
const app = (pid, bundle_id) => ({
  pid,
  bundle_id,
  name: null,
  aumid: null,
  window_id: pid + 1000,
  active: false,
});
const explorer = app(101, "C:\\Windows\\explorer.exe");
const hostedAgent = app(202, "D:\\a\\GitHub\\HostedComputeAgent\\hosted-compute-agent");

const suite = () => import(reverse + "parity-native.mjs");
// 52 行全部走得到的基线：两侧行为相同、夹具齐全（只有剪贴板没有可备份的文本，2 行 SKIP）。
// 只读能力按源码的类型期望作答（2026-12-12，台账 114 第四轮返修）：布尔、null、固定取值集合——
// 依据见 win-parity-expectations.mjs 的注释。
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
  displays: async () => [{ id: 1, bounds: [0, 0, 10, 10], main: true, scale_factor: 1.5 }],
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
const stubSide = (overrides) => ({
  pid: 4242,
  types: { isTrusted: "function", elementAtPoint: "function" },
  api: new Proxy(overrides, {
    get: (target, method) =>
      typeof method === "string" && Object.hasOwn(target, method)
        ? target[method]
        : async () => null,
  }),
});
// 用例内的环境变量：保存原值并在 finally 恢复（2026-12-12，台账 114 第四轮返修，第四次独立复核第 10 条：
// 此前 finally 里直接 delete，预设的变量被删掉、原值丢失）。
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
async function runSuite(origOverrides = {}, restOverrides = {}) {
  // 覆盖对象必须是普通对象：把桩函数直接当覆盖对象传进来（展开后什么都不覆盖）会让场景悄悄退化成基线。
  for (const overrides of [origOverrides, restOverrides]) assert.equal(typeof overrides, "object");
  const { compare } = await suite();
  const lines = [];
  const original = console.log;
  console.log = (line) => lines.push(String(line));
  try {
    const code = await compare(
      stubSide({ ...suiteBaseline(), ...origOverrides }),
      stubSide({ ...suiteBaseline(), ...restOverrides }),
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
// 只替换 elementAtPoint(10,10) 的返回；固定坐标 (1280,700) 的回环行仍拿基线的元素，场景之间互不牵连。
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

test("B8 能力套件用桩驱动：基线 52 行、默认模式退出 0；行数不随两侧的返回与 UIPI 模式以外的因素而变", async () => {
  const { READ_ONLY_CATALOG_SIZE } = await parity();
  const { code, rows } = await runSuite();
  assert.equal(code, 0);
  assert.equal(rows.length, READ_ONLY_CATALOG_SIZE.default);
  assert.equal(rows.filter((row) => row.startsWith("SKIP")).length, 2);
  const outcomes = await runSuite(
    at({ ok: false, axError: "invalid_target" }),
    at({ ok: false, axError: "invalid_target" }),
  );
  assert.equal(outcomes.rows.length, READ_ONLY_CATALOG_SIZE.default);
  // UIPI 模式行随环境变量增加，目录常量与实现一致（high 54、medium 53）；环境变量保存原值并恢复。
  const sizes = [];
  for (const [mode, env] of [
    ["high", { CUA_UIPI_EXPLORER_PID: "1234" }],
    ["medium", { CUA_UIPI_HIGH_TARGET_PID: "1234" }],
  ]) {
    await withEnv({ CUA_UIPI_MODE: mode, ...env }, async () => {
      sizes.push((await runSuite()).rows.length);
    });
  }
  assert.deepEqual(sizes, [READ_ONLY_CATALOG_SIZE.high, READ_ONLY_CATALOG_SIZE.medium]);
});

test("B8 结果种类整体比较：缺 ok、错误码类型、ok 真假、null 对 undefined、键序都判 DIFF（默认模式非零）", async () => {
  const axError = { ok: false, axError: "invalid_target" };
  for (const [label, orig, rebuilt] of [
    ["缺 ok", axError, { axError: "invalid_target" }],
    ["错误码是数组", axError, { ok: false, axError: ["invalid_target"] }],
    ["ok 真假不同", axError, { ok: true, axError: "invalid_target" }],
    ["null 对 undefined", null, undefined],
    ["封套对元素", axError, el()],
    ["元素对 null", el(), null],
    ["键序不同", axError, { axError: "invalid_target", ok: false }],
  ]) {
    const { code, rows } = await runSuite(at(orig), at(rebuilt));
    assert.equal(code, 1, label);
    assert.equal(rowStatus(rows, "elementAtPoint(10,10) outcome"), "DIFF", label);
  }
  // 两侧是同一个错误封套：这一行 MATCH（合法封套满足 SHAPE_CHECKS.element），整体比较行记 SKIP（两侧都没有
  // 夹具）；没有别的差异时默认模式退出 0。
  const same = await runSuite(at(axError), at({ ok: false, axError: "invalid_target" }));
  assert.equal(same.code, 0);
  assert.equal(rowStatus(same.rows, "elementAtPoint(10,10) outcome"), "MATCH");
  assert.equal(rowOf(same.rows, "elementAtPoint(10,10)")?.slice(0, 5).trim(), "SKIP");
});

test("B8 元素整体比较：value、title、enabled、focused、editable、actions、多一个字段改了都判 DIFF；只归一 ref 的 generation 计数与 ptr 地址", async () => {
  // 第三次独立复核第 3 条（blocking）：夹具行原先只比键名、role、bounds 与 ref 形态——只改 (10,10) 元素的 value，
  // 第 17 步走完全部行并退出 0。
  for (const [label, extra] of [
    ["value", { value: "SYNTHETIC" }],
    ["title", { title: "SYNTHETIC" }],
    ["enabled", { enabled: false }],
    ["focused", { focused: true }],
    ["editable", { editable: false }],
    ["actions", { actions: ["press"] }],
    ["多一个字段", { has_menu: true }],
    ["bounds", { bounds: [1, 0, 1, 1] }],
    ["role", { role: "Window" }],
    ["ownerPid", { ownerPid: 9 }],
  ]) {
    const { code, rows } = await runSuite(at(el()), at(el(extra)));
    assert.equal(code, 1, label);
    assert.equal(rowOf(rows, "elementAtPoint(10,10)")?.slice(0, 5).trim(), "DIFF", label);
  }
  // ref 的 generation 计数与 ptr 地址不算差（合法格式才归一；第四次返修，2026-12-12，台账 114）。
  assert.equal((await runSuite(at(el()), at(el({ ref: "rt:3:1-2:generation:99" })))).code, 0);
  assert.equal(
    (
      await runSuite(
        at(el({ ref: "ptr:5:0xABC:generation:7" })),
        at(el({ ref: "ptr:5:0xDEF:generation:1" })),
      )
    ).code,
    0,
  );
  assert.equal((await runSuite(at(el()), at(el({ ref: "rt:4:1-2:generation:7" })))).code, 1);
  // 明细只给字段名与长度，不复述元素内容；前缀说明是「两侧不等」（第四轮返修后夹具行同时检查形态）。
  const detail = rowOf(
    (await runSuite(at(el()), at(el({ value: "SYNTHETIC" })))).rows,
    "elementAtPoint(10,10)",
  );
  assert.ok(detail.endsWith("→ 两侧不等：差异 1 处：value（官方 null／我方 字符串(9)）"), detail);
  assert.equal(detail.includes("SYNTHETIC"), false);
});

test("B8 整体序列化覆盖 worker 通道能送达的每一种类型：字节、时间值、条目、空位都算差", async () => {
  // 修复原因（2026-12-12，台账 114 第三轮返修，提交前自查）：第一版只按普通对象遍历键——Buffer 只比字节数，
  // Date、Map、Set、RegExp、ArrayBuffer、DataView 一律写成 {}，互相之间以及与空对象都判相等。worker 通道是结构化克隆，
  // 这些类型都带类型送达（2026-12-12 实测）。
  const { sameReturn } = await parity();
  const same = (a, b) => [sameReturn(a, b), sameReturn(b, a)];
  // 下标 1 是空位的数组，与下标 1 显式写成 undefined 的数组（空位与 undefined 在结构化克隆后各自保留）。
  const explicitUndefined = () => [1, undefined, 3];
  const sparse = () => {
    const array = explicitUndefined();
    delete array[1];
    return array;
  };
  for (const [label, a, b] of [
    ["Buffer 字节不同", Buffer.from([1, 0]), Buffer.from([1, 1])],
    ["Uint8Array 字节不同", new Uint8Array([1, 0]), new Uint8Array([1, 1])],
    ["Float64Array 字节不同", new Float64Array([1]), new Float64Array([1.5])],
    [
      "DataView 字节不同",
      new DataView(new Uint8Array([1, 0]).buffer),
      new DataView(new Uint8Array([1, 1]).buffer),
    ],
    ["ArrayBuffer 字节不同", new Uint8Array([1, 0]).buffer, new Uint8Array([1, 1]).buffer],
    ["类型名不同", new Uint8Array([1]), new Int8Array([1])],
    ["Date 不同", new Date(1), new Date(2)],
    ["Map 条目不同", new Map([["k", 1]]), new Map([["k", 2]])],
    [
      "Map 顺序不同",
      new Map([
        ["a", 1],
        ["b", 2],
      ]),
      new Map([
        ["b", 2],
        ["a", 1],
      ]),
    ],
    ["Set 条目不同", new Set([1]), new Set([2])],
    ["Set 顺序不同", new Set([1, 2]), new Set([2, 1])],
    ["RegExp 不同", /ab/gi, /ab/g],
    ["Error 文案不同", new TypeError("a"), new TypeError("b")],
    ["Error 种类不同", new TypeError("a"), new RangeError("a")],
    ["数组空位对 undefined", sparse(), explicitUndefined()],
    ["Map 对空对象", new Map([["k", 1]]), {}],
    ["Date 对空对象", new Date(1), {}],
    ["ArrayBuffer 对空对象", new ArrayBuffer(2), {}],
    ["undefined 对缺键", { a: undefined }, {}],
    ["-0 对 0", -0, 0],
    ["NaN 对 null", NaN, null],
  ]) {
    assert.deepEqual(same(a, b), [false, false], label);
  }
  const make = () => ({
    ref: "ptr:5:0xABC:generation:7",
    png: Buffer.from([1, 2]),
    at: new Date(5),
    tags: new Set(["a"]),
    holes: sparse(),
  });
  assert.equal(sameReturn(make(), make()), true);
  // 第四次返修（2026-12-12，台账 114，第四次独立复核第 1 条）：只有合法格式的 ref 才归一，归一记号在序列化里——
  // 字面量占位符原样参与比较，与合法 ref 判不等。
  assert.equal(
    sameReturn(
      { list: [{ ref: "ptr:5:0xABC:generation:7" }], n: 1 },
      { list: [{ ref: "ptr:5:0xDEF:generation:9" }], n: 1 },
    ),
    true,
  );
  assert.equal(
    sameReturn(
      { list: [{ ref: "ptr:5:0xABC:generation:7" }], n: 1 },
      { list: [{ ref: "ptr:5:<ptr>:generation:<n>" }], n: 1 },
    ),
    false,
  );
});

test("B8 光标、显示器、抓窗探针不再有容差：差 1 像素、缩放差 0.01、取整差、键序、标题或 ownerActive 不同都判 DIFF", async () => {
  const display = (extra = {}) => ({
    id: 1,
    bounds: [0, 0, 10, 10],
    main: true,
    scale_factor: 1.5,
    ...extra,
  });
  const titled = (title) => [win(7, { title, ownerName: title })];
  for (const [label, orig, rebuilt, name] of [
    ["光标差 1 像素", of({ x: 10, y: 20 }), of({ x: 11, y: 20 }), "cursorPoint"],
    ["光标差 80 像素", of({ x: 10, y: 20 }), of({ x: 90, y: 20 }), "cursorPoint"],
    ["缩放差 0.01", showing([display()]), showing([display({ scale_factor: 1.51 })]), "displays"],
    [
      "边界取整差",
      showing([display({ bounds: [0, 0, 10.4, 10] })]),
      showing([display()]),
      "displays",
    ],
    [
      "显示器键序不同",
      showing([display()]),
      showing([{ bounds: [0, 0, 10, 10], id: 1, main: true, scale_factor: 1.5 }]),
      "displays",
    ],
    [
      "抓窗标题不同",
      probing(titled("SYNTHETIC TITLE")),
      probing(titled("another title")),
      "screenCaptureProbeWindows",
    ],
    [
      "抓窗 ownerActive 不同",
      probing([win(7)]),
      probing([win(7, { ownerActive: true })]),
      "screenCaptureProbeWindows",
    ],
    [
      "抓窗边界不同",
      probing([win(7)]),
      probing([win(7, { bounds: { x: 0, y: 0, width: 11, height: 10 } })]),
      "screenCaptureProbeWindows",
    ],
    [
      "W5：两侧各有一个对方没有的窗口",
      probing([win(7), win(8)]),
      probing([win(7), win(9)]),
      "screenCaptureProbeWindows",
    ],
    [
      "抓窗顺序不同",
      probing([win(7), win(8)]),
      probing([win(8), win(7)]),
      "screenCaptureProbeWindows",
    ],
  ]) {
    const { code, rows } = await runSuite(orig, rebuilt);
    assert.equal(code, 1, label);
    assert.equal(rowStatus(rows, name), "DIFF", label);
  }
  // 明细：数字给原值，字符串只给长度；前缀说明是「两侧不等」。
  const cursor = (await runSuite(of({ x: 10, y: 20 }), of({ x: 11, y: 20 }))).rows;
  assert.ok(
    rowOf(cursor, "cursorPoint").endsWith("→ 两侧不等：差异 1 处：x（官方 10／我方 11）"),
    cursor.join("\n"),
  );
  const titleRow = rowOf(
    (await runSuite(probing(titled("SYNTHETIC TITLE")), probing(titled("another title")))).rows,
    "screenCaptureProbeWindows",
  );
  assert.ok(
    titleRow.endsWith(
      "→ 两侧不等：仅官方 windowId=[] 仅我方 windowId=[]；字段不同的窗口 [windowId 7：ownerName、title]",
    ),
    titleRow,
  );
  assert.equal(titleRow.includes("SYNTHETIC"), false);
});

test("B8 应用列表整体比较：漏掉 runner 进程、同一进程字段不同、顺序不同都判 DIFF；W6 豁免撤掉", async () => {
  // 第三次独立复核第 1 条（blocking）：第 17 步无参调用的 W6 豁免——我方少一条 runner 进程时打一行说明后退出 0，
  // 第 18 步只测有参格，兜不住。
  const missingRunner = await runSuite(listing([explorer, hostedAgent]), listing([explorer]));
  assert.equal(missingRunner.code, 1);
  assert.ok(
    rowOf(missingRunner.rows, "listApplications").endsWith(
      "→ 两侧不等：仅官方=[202（runner 进程）] 仅我方=[]（严格恒等，不豁免；多出的只有 runner 进程，可能是两次探测之间的进出，重跑确认）",
    ),
    missingRunner.rows.join("\n"),
  );
  // 不再有豁免说明行；可执行路径不进日志。
  assert.equal(
    missingRunner.lines.some((line) => line.startsWith("note:")),
    false,
  );
  assert.equal(
    missingRunner.lines.some((line) => line.includes("hosted-compute-agent")),
    false,
  );
  const script = await source(reverse + "parity-native.mjs");
  assert.doesNotMatch(script, /CI_RUNNER_NOISE_PATTERN|exempt|<= 80|0\.01/);
  // 第三次独立复核第 2 条（blocking）：原先只比键集合与 pid:bundle_id 集合，window_id、active、name 改了照样 MATCH。
  for (const [label, extra] of [
    ["window_id", { window_id: 9999 }],
    ["active", { active: true }],
    ["name", { name: "SYNTHETIC NAME" }],
    ["aumid", { aumid: "x" }],
  ]) {
    const { code, rows } = await runSuite(
      listing([explorer]),
      listing([{ ...explorer, ...extra }]),
    );
    assert.equal(code, 1, label);
    const row = rowOf(rows, "listApplications");
    assert.ok(
      row.endsWith(
        `→ 两侧不等：仅官方=[] 仅我方=[]；同一进程两侧行字段不同=[101]（字段：${label}）（严格恒等，不豁免）`,
      ),
      row,
    );
    assert.equal(row.includes("SYNTHETIC"), false);
  }
  const reordered = await runSuite(
    listing([explorer, hostedAgent]),
    listing([hostedAgent, explorer]),
  );
  assert.equal(reordered.code, 1);
  assert.ok(rowOf(reordered.rows, "listApplications").includes("两侧条目相同但顺序不同"));
  assert.equal(
    (await runSuite(listing([explorer, hostedAgent]), listing([explorer, hostedAgent]))).code,
    0,
  );
});

test("B8 参数校验：两侧都必须抛 TypeError——两侧都不抛、种类不对、一侧抛一侧返回都判 DIFF；文案不同也算差，文案不进明细", async () => {
  // 第三次独立复核查出的容忍点：参数校验行原先只比抛不抛、错误种类与文案。提交前自查（第四轮返修）又补上「该抛的要真的抛」：
  // 换成整体比较时这一条被撤掉了，两侧都返回 false 也能 MATCH。
  const answering = (value) => ({ applicationInfoByAumid: async () => value });
  // 让这一行抛出指定种类的异常（抛出的必须是 NativeCallError，见基线桩上方的说明）。
  const thrown = (name, message) => ({
    applicationInfoByAumid: async () => {
      throw Object.assign(new NativeCallError(message), { name });
    },
  });
  const row = "validation: applicationInfoByAumid";
  const expectation =
    "官方期望不满足：应抛出 TypeError（实参形态不符），实际返回了值；我方期望不满足：应抛出 TypeError（实参形态不符），实际返回了值";
  // 两侧都不抛：返回值相同也不放过，两侧各有一条期望不满足。
  for (const value of [null, false, { ok: false, axError: "illegal_argument" }]) {
    const both = await runSuite(answering(value), answering(value));
    assert.equal(both.code, 1);
    assert.ok(rowOf(both.rows, row).endsWith(`→ ${expectation}`), both.rows.join("\n"));
  }
  // 一侧抛、一侧返回。
  assert.equal((await runSuite(answering(null), thrown("TypeError", "string expected"))).code, 1);
  // 两侧都抛但种类不对：白名单里的种类给名字；白名单外的 name 与文案都不进明细。
  const wrongKind = await runSuite(thrown("RangeError", "a"), thrown("RangeError", "a"));
  assert.equal(wrongKind.code, 1);
  assert.ok(
    rowOf(wrongKind.rows, row).endsWith(
      "→ 官方期望不满足：抛出的应是 TypeError，实际 RangeError；我方期望不满足：抛出的应是 TypeError，实际 RangeError",
    ),
    wrongKind.rows.join("\n"),
  );
  const oddName = await runSuite(
    thrown("SYNTHETIC-ODD-NAME", "SYNTHETIC-SECRET-MESSAGE"),
    thrown("SYNTHETIC-ODD-NAME", "SYNTHETIC-SECRET-MESSAGE"),
  );
  const oddRow = rowOf(oddName.rows, row);
  assert.equal(oddName.code, 1);
  assert.ok(oddRow.includes("抛出的应是 TypeError，实际 Error"), oddRow);
  assert.equal(/SYNTHETIC/.test(oddRow), false, oddRow);
  // 两侧都抛 TypeError 但文案不同：整体比较保留，文案只给长度。
  const messages = await runSuite(
    thrown("TypeError", "SYNTHETIC-LONG-MESSAGE"),
    thrown("TypeError", "short"),
  );
  assert.equal(messages.code, 1);
  assert.ok(
    rowOf(messages.rows, row).endsWith(
      "→ 两侧不等：差异 1 处：message（官方 字符串(22)／我方 字符串(5)）",
    ),
    messages.rows.join("\n"),
  );
  // 两侧都按源码抛 TypeError、文案相同：MATCH。
  assert.equal(
    (await runSuite(thrown("TypeError", "string expected"), thrown("TypeError", "string expected")))
      .code,
    0,
  );
});

test("B8 两侧都没有可观测对象：光标与应用列表都是 null 明确报错；列表两侧都是空数组记 SKIP（覆盖缺口），只有一侧是空判 DIFF", async () => {
  const noCursor = await runSuite(of(null), of(null));
  assert.match(noCursor.thrown?.message ?? "", /cursorPoint 两侧都未返回坐标.*GetCursorPos 失败/);
  const oneCursor = await runSuite(of({ x: 10, y: 20 }), of(null));
  assert.equal(oneCursor.thrown, undefined);
  assert.equal(oneCursor.code, 1);
  assert.equal(rowStatus(oneCursor.rows, "cursorPoint"), "DIFF");
  const noList = await runSuite(listing(null), listing(null));
  assert.match(
    noList.thrown?.message ?? "",
    /listApplications 两侧都未返回数组.*UIA 未就绪或会话没有可用桌面/,
  );
  // 只有官方返回数组（或反过来）：两侧行为不一致，记 DIFF（明细含形态问题），套件继续跑完。
  for (const [orig, rebuilt, detail] of [
    [
      [explorer],
      null,
      "两侧不等：差异 1 处：官方 数组(1 项)／我方 null；我方形态不满足：应是数组，实际 null",
    ],
    [
      null,
      [explorer],
      "两侧不等：差异 1 处：官方 null／我方 数组(1 项)；官方形态不满足：应是数组，实际 null",
    ],
  ]) {
    const oneList = await runSuite(listing(orig), listing(rebuilt));
    assert.equal(oneList.thrown, undefined);
    assert.equal(oneList.code, 1);
    assert.ok(
      rowOf(oneList.rows, "listApplications").endsWith(`→ ${detail}`),
      oneList.rows.join("\n"),
    );
  }
  // 明细只描述形状：应用列表只报条数，不复述每一行（行里有可执行路径）。
  const shapes = await runSuite(listing([explorer, hostedAgent]), listing(null));
  assert.equal(
    shapes.lines.some((line) => line.includes("explorer.exe")),
    false,
  );
  // 列表两侧都是空数组：两侧都没有返回可比较的条目，记 SKIP（覆盖缺口，不解释原因），不是 MATCH，也不报错。
  // listApplications 空对空时 listWindows 没有 window_id > 0 的条目可用，也记 SKIP（所以是 4 行 SKIP）。
  for (const [name, overrides, skips] of [
    ["listApplications", listing([]), 4],
    ["listWindows", windowing([]), 3],
    ["screenCaptureProbeWindows", probing([]), 3],
    ["displays", showing([]), 3],
  ]) {
    const both = await runSuite(overrides, overrides);
    assert.equal(both.code, 0, name);
    assert.equal(rowStatus(both.rows, name), "SKIP", name);
    assert.equal(both.rows.filter((row) => row.startsWith("SKIP")).length, skips, name);
    const onlyOrig = await runSuite({ ...suiteBaseline(), ...overrides }, { ...suiteBaseline() });
    const onlyRest = await runSuite({ ...suiteBaseline() }, { ...suiteBaseline(), ...overrides });
    for (const one of [onlyOrig, onlyRest]) {
      assert.equal(one.code, 1, name);
      assert.equal(rowStatus(one.rows, name), "DIFF", name);
    }
  }
  // 严格模式（--require-full-coverage／CUA_REQUIRE_FULL_COVERAGE=1）下 SKIP 计入失败；环境变量保存原值并恢复。
  await withEnv({ CUA_REQUIRE_FULL_COVERAGE: "1" }, async () => {
    assert.equal((await runSuite(listing([]), listing([]))).code, 1);
  });
  assert.equal(process.env.CUA_REQUIRE_FULL_COVERAGE, undefined);
});

test("B8 入口的报错不带路径：参照物缺失只报标签（两个都缺失时先报官方参照物）；工具自己的结论性报错原样打印，其它异常只报种类与文案长度", async () => {
  const { main } = await suite();
  const { describeError, SuiteError } = await parity();
  const errors = [];
  const run = (env) => main({ platform: "win32", env }, (error) => errors.push(error));
  // 两个都缺失：入口按条目顺序探测，先报官方参照物（原先并发探测，报哪一条随竞争时序变化）。
  assert.equal(await run({ AX_NATIVE_ORIG: "" }), 1);
  assert.match(errors[0], /官方参照物.*缺失/);
  // 显式路径缺失：另一条指向真实存在的文件，保证报出来的就是这一条（断言不依赖两个探测谁先落定）。
  const local = join(tmpdir(), "s1-parity-secret-dir", "official.node");
  const localRebuilt = join(tmpdir(), "s1-parity-secret-dir", "rebuilt.node");
  for (const [env, label] of [
    [{ AX_NATIVE_ORIG: local }, "官方参照物"],
    [{ AX_NATIVE_ORIG: import.meta.filename, AX_NATIVE_REBUILT: localRebuilt }, "重编译 addon"],
  ]) {
    errors.length = 0;
    assert.equal(await run(env), 1, label);
    assert.match(errors[0], new RegExp(`${label}缺失`), label);
    assert.equal(errors[0].includes("s1-parity-secret-dir"), false, errors[0]);
  }
  // 排查开关：只有本地设了 CUA_PARITY_LOG_RAW_ERROR=1 才打印非工具异常的原文。
  const unexpected = new TypeError("SYNTHETIC C:\\Users\\synthetic\\x.node");
  assert.equal(
    describeError(unexpected, {}),
    `TypeError（文案 字符串(${unexpected.message.length})，不进日志；本地排查可设 CUA_PARITY_LOG_RAW_ERROR=1）`,
  );
  assert.equal(describeError(unexpected, { CUA_PARITY_LOG_RAW_ERROR: "1" }), unexpected.message);
  assert.equal(describeError(new SuiteError("工具自己的结论"), {}), "工具自己的结论");
});

test("B8 剪贴板往返：两侧同一个调用的返回值整体比较，写多一个键、读封套多一个键或键序不同都判 DIFF", async () => {
  // 提交前自查（2026-12-12，台账 114 第三轮返修）：这两行原先只看 ok === true 与往返的文本。
  const WRITE = () => ({ ok: true });
  const READ = (text) => ({ ok: true, text });
  // 两侧共用同一个剪贴板：这两行验的是「我方写、官方读」与「官方写、我方读」的往返。
  const clipboard = (shared, write, read) => () => ({
    readClipboardTextAsync: async () => read(shared.text),
    writeClipboardTextAsync: async (value) => {
      // 参数校验行会拿非字符串调用：与基线一样返回 null，不动剪贴板（否则备份读到数字，两行记 SKIP）。
      if (typeof value !== "string") return null;
      shared.text = value;
      return write(value);
    },
  });
  const run = (orig, rest = orig) => {
    const shared = { text: "backup" };
    return runSuite(clipboard(shared, ...orig)(), clipboard(shared, ...rest)());
  };
  const statuses = (rows) =>
    ["clipboard rest-write→orig-read", "clipboard orig-write→rest-read"].map((name) =>
      rowOf(rows, name)?.slice(0, 5).trim(),
    );
  assert.deepEqual(statuses((await run([WRITE, READ])).rows), ["MATCH", "MATCH"]);
  // 两行按「我方写→官方读」「官方写、我方读」排：写返回值的差落在第一行，读封套的差落在第二行。
  for (const [label, orig, rest, expected] of [
    ["我方的写多一个键", [WRITE, READ], [() => ({ ok: true, extra: 1 }), READ], ["DIFF", "MATCH"]],
    [
      "我方的读封套多一个 error",
      [WRITE, READ],
      [WRITE, (text) => ({ ok: true, text, error: "x" })],
      ["MATCH", "DIFF"],
    ],
    [
      "我方的读封套键序不同",
      [WRITE, READ],
      [WRITE, (text) => ({ text, ok: true })],
      ["MATCH", "DIFF"],
    ],
    ["我方的读封套少 text", [WRITE, READ], [WRITE, () => ({ ok: true })], ["MATCH", "DIFF"]],
  ]) {
    const { code, rows } = await run(orig, rest);
    assert.equal(code, 1, label);
    assert.deepEqual(statuses(rows), expected, label);
  }
  // DIFF 明细：官方在前、我方在后；剪贴板文本不进明细。第四轮返修后明细还带形态问题（封套形态见
  // win-parity-expectations.mjs 的 clipboardReadIssues／clipboardWriteIssues）。
  const written = rowOf(
    (await run([WRITE, READ], [() => ({ ok: true, extra: 1 }), READ])).rows,
    "clipboard rest-write→orig-read",
  );
  assert.ok(
    written.endsWith(
      "→ 两侧写返回值不等：差异 1 处：extra（仅我方有这个键）；我方形态不满足：写返回值成功时键集合应只有 ok",
    ),
    written,
  );
  const { rows } = await run([WRITE, READ], [WRITE, (text) => ({ text, ok: true })]);
  const detail = rowOf(rows, "clipboard orig-write→rest-read");
  assert.ok(
    detail.includes("两侧读封套不等") && detail.includes("键序") && !detail.includes("ax-parity-"),
    detail,
  );
  // 两侧都返回同样的畸形封套（多一个键）：相等也不放过（等值与形态同时检查）。
  for (const [label, stubs, expected] of [
    ["两侧的写都多一个键", [() => ({ ok: true, extra: 1 }), READ], ["DIFF", "DIFF"]],
    [
      "两侧的读封套都多一个 error",
      [WRITE, (text) => ({ ok: true, text, error: "x" })],
      ["DIFF", "DIFF"],
    ],
  ]) {
    const { code, rows } = await run(stubs);
    assert.equal(code, 1, label);
    assert.deepEqual(statuses(rows), expected, label);
  }
  // 两侧的写都返回失败封套：两行判 DIFF，恢复备份的写同样报失败——套件以结论性报错中止（不把没恢复的剪贴板
  // 当成没事）；失败封套里的错误码字符串不进输出。
  const failing = await run([() => ({ ok: false, error: "synthetic" }), READ]);
  assert.match(failing.thrown?.message ?? "", /剪贴板文本恢复失败/);
  assert.deepEqual(statuses(failing.rows), ["DIFF", "DIFF"]);
  assert.equal(failing.rows.join("\n").includes("synthetic"), false);
});
