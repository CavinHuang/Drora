// 能力套件（native/reverse/parity-native.mjs 的 compare）的检查逻辑用桩 API 驱动（2026-12-12，台账 114 第二轮返修）：
// 不加载 addon，导出 compare 直接跑。第三轮返修：每一次调用比的是返回值本身，这里按用例覆盖各个撤掉的容忍点，
// 以及两个工具共用的整体序列化（worker 通道能送达的每一种类型）；其余导出两侧行为相同，断言整份目录的行数与默认模式的退出码。
// 工具自身的纯函数与源码约定在 s1-parity-native-tools.node-test.mjs；这个文件是 2026-12-12 从那里拆出来的
//（测试文件按 max-lines 的 800 行上限分文件）。
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const reverse = "../native/reverse/";
const parity = () => import(reverse + "parity/win-parity-isolated-results.mjs");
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
  ref: "rt:3:0x1:Window:generation:7",
  role: "Edit",
  title: null,
  value: null,
  bounds: [0, 0, 1, 1],
  enabled: true,
  focused: false,
  editable: true,
  actions: [],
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
const suiteBaseline = () => ({
  isTargetElevated: async () => false,
  displays: async () => [{ id: 1, bounds: [0, 0, 10, 10], main: true, scale_factor: 1.5 }],
  cursorPoint: async () => ({ x: 10, y: 20 }),
  listApplications: async () => [explorer],
  listWindows: async () => [{ windowId: 7 }],
  screenCaptureProbeWindows: async () => [win(7)],
  elementAtPoint: async () => el(),
  readElement: async () => el(),
  readClipboardTextAsync: async () => ({ ok: false, error: "synthetic" }),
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
async function runSuite(origOverrides = {}, restOverrides = {}) {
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
const at = (value) => ({
  elementAtPoint: async (x, y) => (x === 10 && y === 10 ? value : suiteBaseline().elementAtPoint()),
});
const of = (value) => ({ cursorPoint: async () => value });
const listing = (rows) => ({ listApplications: async () => rows });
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
  // UIPI 模式行随环境变量增加，目录常量与实现一致（high 54、medium 53）。
  const sizes = [];
  for (const [mode, env] of [
    ["high", { CUA_UIPI_EXPLORER_PID: "1234" }],
    ["medium", { CUA_UIPI_HIGH_TARGET_PID: "1234" }],
  ]) {
    Object.assign(process.env, { CUA_UIPI_MODE: mode, ...env });
    try {
      sizes.push((await runSuite()).rows.length);
    } finally {
      delete process.env.CUA_UIPI_MODE;
      for (const key of Object.keys(env)) delete process.env[key];
    }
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
  // 两侧是同一个错误封套：这一行 MATCH，整体比较行记 SKIP（两侧都没有夹具）；没有别的差异时默认模式退出 0。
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
  // ref 的 generation 计数与 ptr 地址不算差。
  assert.equal(
    (await runSuite(at(el()), at(el({ ref: "rt:3:0x1:Window:generation:99" })))).code,
    0,
  );
  assert.equal(
    (
      await runSuite(
        at(el({ ref: "ptr:5:0xABC:Window:generation:7" })),
        at(el({ ref: "ptr:5:0xDEF:Window:generation:1" })),
      )
    ).code,
    0,
  );
  assert.equal((await runSuite(at(el()), at(el({ ref: "rt:4:0x1:Window:generation:7" })))).code, 1);
  // 明细只给字段名与长度，不复述元素内容。
  const detail = rowOf(
    (await runSuite(at(el()), at(el({ value: "SYNTHETIC" })))).rows,
    "elementAtPoint(10,10)",
  );
  assert.ok(detail.endsWith("→ 差异 1 处：value（官方 null／我方 字符串(9)）"), detail);
  assert.equal(detail.includes("SYNTHETIC"), false);
});

test("B8 整体序列化覆盖 worker 通道能送达的每一种类型：字节、时间值、条目、空位都算差", async () => {
  // 修复原因（2026-12-12，台账 114 第三轮返修，提交前自查）：第一版只按普通对象遍历键——Buffer 只比字节数，
  // Date、Map、Set、RegExp、ArrayBuffer、DataView 一律写成 {}，互相之间以及与空对象都判相等。worker 通道是结构化克隆，
  // 这些类型都带类型送达（2026-12-12 实测）。
  const { sameReturn, normalizeRefs } = await parity();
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
    ref: "ptr:5:0xABC:Window:generation:7",
    png: Buffer.from([1, 2]),
    at: new Date(5),
    tags: new Set(["a"]),
    holes: sparse(),
  });
  assert.equal(sameReturn(make(), make()), true);
  // 归一只重建数组与普通对象：Map、Date 等原样通过，不会被改写成普通对象。
  const marker = new Map([["ref", "ptr:5:0xABC:Window:generation:7"]]);
  assert.equal(normalizeRefs(marker), marker);
  assert.deepEqual(normalizeRefs({ list: [{ ref: "ptr:5:0xABC:Window:generation:7" }], n: 1 }), {
    list: [{ ref: "ptr:5:<ptr>:Window:generation:<n>" }],
    n: 1,
  });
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
  // 明细：数字给原值，字符串只给长度。
  const cursor = (await runSuite(of({ x: 10, y: 20 }), of({ x: 11, y: 20 }))).rows;
  assert.ok(
    rowOf(cursor, "cursorPoint").endsWith("→ 差异 1 处：x（官方 10／我方 11）"),
    cursor.join("\n"),
  );
  const titleRow = rowOf(
    (await runSuite(probing(titled("SYNTHETIC TITLE")), probing(titled("another title")))).rows,
    "screenCaptureProbeWindows",
  );
  assert.ok(
    titleRow.endsWith(
      "→ 仅官方 windowId=[] 仅我方 windowId=[]；字段不同的窗口 [windowId 7：ownerName、title]",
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
      "→ 仅官方=[202（runner 进程）] 仅我方=[]（严格恒等，不豁免；多出的只有 runner 进程，可能是两次探测之间的进出，重跑确认）",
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
        `→ 仅官方=[] 仅我方=[]；同一进程两侧行字段不同=[101]（字段：${label}）（严格恒等，不豁免）`,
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

test("B8 参数校验：两侧都不抛异常时返回值也要相等，键序不同也算差", async () => {
  // 第三次独立复核查出的容忍点：参数校验行原先只比抛不抛、错误种类与文案。
  const answering = (value) => ({ applicationInfoByAumid: async () => value });
  const differ = await runSuite(answering(null), answering({ ok: false }));
  assert.equal(differ.code, 1);
  assert.equal(rowStatus(differ.rows, "validation: applicationInfoByAumid"), "DIFF");
  const envelope = { ok: false, axError: "illegal_argument" };
  assert.equal((await runSuite(answering(envelope), answering({ ...envelope }))).code, 0);
  const ordered = await runSuite(
    answering(envelope),
    answering({ axError: "illegal_argument", ok: false }),
  );
  assert.equal(ordered.code, 1);
  assert.ok(
    rowOf(ordered.rows, "validation: applicationInfoByAumid").endsWith(
      "→ 差异 1 处：value（键序：官方 [ok, axError]／我方 [axError, ok]）",
    ),
    ordered.rows.join("\n"),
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
  // 只有官方返回数组（或反过来）：两侧行为不一致，记 DIFF，套件继续跑完。
  for (const [orig, rebuilt, detail] of [
    [[explorer], null, "orig=数组(1 项) rest=null"],
    [null, [explorer], "orig=null rest=数组(1 项)"],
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
  // 列表两侧都是空数组：没有可观测对象，记 SKIP，不是 MATCH，也不报错（实测 Windows 虚拟机的桌面上 listWindows() 两侧都是空）。
  for (const [name, overrides] of [
    ["listApplications", listing([])],
    ["listWindows", { listWindows: async () => [] }],
    ["screenCaptureProbeWindows", probing([])],
    ["displays", showing([])],
  ]) {
    const both = await runSuite(overrides, overrides);
    assert.equal(both.code, 0, name);
    assert.equal(rowStatus(both.rows, name), "SKIP", name);
    assert.equal(both.rows.filter((row) => row.startsWith("SKIP")).length, 3, name);
    const onlyOrig = await runSuite({ ...suiteBaseline(), ...overrides }, { ...suiteBaseline() });
    const onlyRest = await runSuite({ ...suiteBaseline() }, { ...suiteBaseline(), ...overrides });
    for (const one of [onlyOrig, onlyRest]) {
      assert.equal(one.code, 1, name);
      assert.equal(rowStatus(one.rows, name), "DIFF", name);
    }
  }
  // 严格模式（--require-full-coverage／CUA_REQUIRE_FULL_COVERAGE=1）下 SKIP 计入失败。
  process.env.CUA_REQUIRE_FULL_COVERAGE = "1";
  try {
    assert.equal((await runSuite(listing([]), listing([]))).code, 1);
  } finally {
    delete process.env.CUA_REQUIRE_FULL_COVERAGE;
  }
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
  // 两行按「我方写→官方读」「官方写→我方读」排：写返回值的差落在第一行，读封套的差落在第二行。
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
  // DIFF 明细：官方在前、我方在后；剪贴板文本不进明细。
  const written = rowOf(
    (await run([WRITE, READ], [() => ({ ok: true, extra: 1 }), READ])).rows,
    "clipboard rest-write→orig-read",
  );
  assert.ok(written.endsWith("→ 差异 1 处：extra（仅我方有这个键）"), written);
  const { rows } = await run([WRITE, READ], [WRITE, (text) => ({ text, ok: true })]);
  const detail = rowOf(rows, "clipboard orig-write→rest-read");
  assert.ok(detail.includes("键序") && !detail.includes("ax-parity-"), detail);
});
