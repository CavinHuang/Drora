// 矩阵工具（native/reverse/parity-native-matrix.mjs）的用例：目录与报告编码、逐格判定（等值＋期望）、DIFF 明细、
// 抛出与解码失败、探针源码约定。逐格期望表本身的用例在 s1-parity-native-matrix-expectations.node-test.mjs；
// 用合成 addon 驱动真探针的端到端用例在 s1-parity-native-matrix-e2e.node-test.mjs；编解码的逐类型样本在
// s1-parity-native-codec（测试文件 max-lines 的 800 行上限；用例文件之间不互相 import 以免重复注册）。
// 修复原因（2026-12-12，台账 114 第四轮返修，第四次独立复核第 3、4、7 条）：探针原先按 JSON 文本编码返回值，值为 undefined 的
// 自有键、NaN 对 null、-0 对 0、嵌套 Buffer 对同形普通对象都被抹平；抓窗 windowId 的唯一性检查在第三轮返修时被去掉；
// DIFF 明细把两侧不同的非 JSON 文本直接拼进去。现在每一格既要求两侧结果相等，又要求两侧各自符合逐格期望表
//（提交前自查补全：此前只要求「返回时形态像、抛出时是 Error」）。
// 标 B5 的用例从 s1-parity-native-tools.node-test.mjs 搬来（那边钉的是旧编码的格），按新编码改写。
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const reverse = "../native/reverse/";
const matrix = () => import(reverse + "parity-native-matrix.mjs");
const codec = () => import(reverse + "parity/win-parity-value-codec.mjs");
const parity = () => import(reverse + "parity/win-parity-isolated-results.mjs");
const source = (file) => readFile(new URL(file, import.meta.url), "utf8");
const { readMatrixCatalog } = await matrix();
// 真目录（探针源码里的调用形态）与就绪状态下的启动态（r118 留档报告的环境：UIA 就绪、交互会话）。
const CATALOG = readMatrixCatalog(await source(reverse + "probe-matrix.mjs"));
const READY = { uiaReady: true, startupOk: true };

// 报告里的格：探针写出的编码经 JSON 文本往返（与真实报告文件同一条路）。
const cell = async (thrown, value) => {
  const { encodeValue } = await codec();
  const encoded = JSON.parse(JSON.stringify(encodeValue(value)));
  return thrown ? { thrown: true, value: encoded } : { thrown: false, value: encoded };
};
const ret = (value) => cell(false, value);
const threw = (error) => cell(true, error);
// 单格判定的三种写法：
//   judgeCell(fn, 调用形态, 格, 格, 启动态)   指定调用形态与两侧启动态，返回 { pass, detail }；
//   eq(导出, 返回值, 返回值)                  真导出，取目录里该导出的最后一种调用形态（测试返回值的用例关心的都是
//                                             「不抛、有返回值」的那一格），就绪状态下按期望表判定；
//   free(返回值, 返回值)                      表外导出（没有期望）：只比两侧结果。
const judgeCell = async (fn, args, orig, rebuilt, contexts = [READY, READY]) => {
  const { judgeMatrixCell } = await matrix();
  return judgeMatrixCell(fn, args, await orig, await rebuilt, { contexts, catalog: CATALOG });
};
const lastForm = (name) => CATALOG[name].at(-1);
const eq = (name, a, b) =>
  judgeCell(name, lastForm(name), ret(a), ret(b)).then((judged) => judged.pass);
const free = (a, b) => judgeCell("f", undefined, ret(a), ret(b)).then((judged) => judged.pass);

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
const display = (extra = {}) => ({
  id: 1,
  bounds: [0, 0, 10, 10],
  main: true,
  scale_factor: 1.5,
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
const runnerListener = app(303, "C:\\actions-runner\\bin\\Runner.Listener.exe");
const notepad = app(404, "C:\\Windows\\notepad.exe");
const underRunneradmin = app(505, "C:\\Users\\runneradmin\\AppData\\Local\\Programs\\app\\app.exe");

test("B5 矩阵按目录验格数：零格、漏格、多出导出、missing 与格值并存都非零；$encoding 由两个入口各自校验（验收器直接调比较入口）", async () => {
  const script = await source(reverse + "parity-native-matrix.mjs");
  assert.doesNotMatch(script, /123 格|\.matrix-[ab]\.json/);
  const { compareMatrixReports, readMatrixReport } = await matrix();
  const { ENCODING_KEY, REPORT_ENCODING, encodeValue } = await codec();
  const { isSuiteError } = await parity();
  const catalog = readMatrixCatalog('const matrix = {\n  cursorPoint: [["x"]],\n};');
  const marked = (cells) => ({ [ENCODING_KEY]: REPORT_ENCODING, ...cells });
  const point = () =>
    marked({ cursorPoint: { '["x"]': { thrown: false, value: encodeValue({ x: 1, y: 2 }) } } });
  assert.equal(compareMatrixReports(point(), point(), catalog).exitCode, 0);
  assert.equal(compareMatrixReports(marked({}), marked({}), catalog).exitCode, 1);
  assert.equal(
    compareMatrixReports(
      marked({ cursorPoint: { missing: true } }),
      marked({ cursorPoint: { missing: true } }),
      catalog,
    ).exitCode,
    1,
  );
  assert.equal(compareMatrixReports(point(), marked({}), catalog).diffs.length, 1);
  const extra = () =>
    marked({ ...point(), displays: { '["x"]': { thrown: false, value: encodeValue([]) } } });
  assert.equal(compareMatrixReports(point(), extra(), catalog).diffs.length, 1);
  assert.equal(compareMatrixReports(extra(), point(), catalog).diffs.length, 1);
  // 多出的导出在两侧都没有任何格值（只有 missing 标记、空对象、或者根本不是对象）：没有格可比，也要报出这个导出
  //（提交前变异检查补：这一条原先只有「带格值的多出导出」样本，走的是另一条分支）。
  for (const ghostValue of [{ missing: true }, {}, 1, null]) {
    const ghost = () => marked({ ...point(), displays: ghostValue });
    const ghosted = compareMatrixReports(ghost(), ghost(), catalog);
    assert.equal(ghosted.exitCode, 1, JSON.stringify(ghostValue));
    assert.deepEqual(
      ghosted.diffs.map(({ fn, args }) => `${fn}${args}`),
      ["displays<未声明的导出>"],
      JSON.stringify(ghostValue),
    );
    // 只有一侧多出：同样报这个导出。
    assert.deepEqual(
      compareMatrixReports(point(), ghost(), catalog).diffs.map(({ fn, args }) => `${fn}${args}`),
      ["displays<未声明的导出>"],
      JSON.stringify(ghostValue),
    );
  }
  // 有格值的同时带 missing 标记：判不过。
  const mixed = marked({ cursorPoint: { ...point().cursorPoint, missing: true } });
  assert.equal(compareMatrixReports(mixed, mixed, catalog).exitCode, 1);
  const actual = readMatrixCatalog(await source(reverse + "probe-matrix.mjs"));
  assert.ok(Object.keys(actual).length > 1 && actual.elementAtPoint.includes("[1,2]"));
  // $encoding（提交前的包内全量测试查出的漏洞：验收器不经过 readMatrixReport）：标记键本身不算「未声明的导出」，
  // 哪一侧的报告没带标记就点哪一侧。
  const falseCell = { thrown: false, value: encodeValue(false) };
  const one = { cursorPoint: { '["x"]': falseCell } };
  const both = compareMatrixReports(marked(one), marked(one), catalog);
  assert.equal(both.cells, 1);
  assert.deepEqual(
    both.diffs.map(({ fn }) => fn),
    ["cursorPoint"],
  );
  for (const [label, orig, rebuilt, side] of [
    ["官方没有标记", one, marked(one), "官方"],
    ["我方没有标记", marked(one), one, "我方"],
    ["标记取值不对", { ...one, [ENCODING_KEY]: "parity-value-v0" }, marked(one), "官方"],
    [
      "旧编码的文本格",
      { cursorPoint: { '["x"]': { thrown: false, value: "undefined" } } },
      marked(one),
      "官方",
    ],
  ]) {
    assert.throws(
      () => compareMatrixReports(orig, rebuilt, catalog),
      (error) =>
        isSuiteError(error) &&
        error.message.startsWith(`${side}矩阵报告的编码不是 ${REPORT_ENCODING}`),
      label,
    );
  }
  // readMatrixReport 在 main 读文件时先过同一道门；通过时返回的报告原样带着标记（交给比较入口摘掉）。
  const good = JSON.stringify(marked(one));
  assert.deepEqual(readMatrixReport(good, "官方"), JSON.parse(good));
  for (const [label, text] of [
    ["没有标记", JSON.stringify(one)],
    ["标记取值不对", JSON.stringify({ ...one, [ENCODING_KEY]: "parity-value-v0" })],
    ["不是 JSON", "{not json"],
    ["不是对象", "[1]"],
  ]) {
    assert.throws(
      () => readMatrixReport(text, "官方"),
      (error) => isSuiteError(error) && /矩阵报告/.test(error.message),
      label,
    );
  }
});

test("B5 每一格比的是返回值本身：数值、字段、键序、顺序都算差；该返回的格另钉期望值与形态", async () => {
  assert.equal(await eq("cursorPoint", { x: 1, y: 2 }, { x: 1, y: 2 }), true);
  assert.equal(await eq("cursorPoint", { x: 1, y: 2 }, { x: 3, y: 4 }), false);
  assert.equal(await eq("cursorPoint", { x: 1, y: 2 }, { x: 81, y: 2 }), false);
  assert.equal(await eq("cursorPoint", { x: 1 }, { x: 1 }), false); // 形态断言：坐标必须有限
  assert.equal(await eq("cursorPoint", null, null), false); // 没有可观测对象，不记成通过
  assert.equal(await eq("displays", [display()], [display()]), true);
  assert.equal(await eq("displays", [display()], [display({ scale_factor: 1.51 })]), false);
  assert.equal(await eq("displays", [display({ bounds: [0, 0, 10.4, 10] })], [display()]), false);
  assert.equal(
    await eq(
      "displays",
      [display()],
      [{ bounds: [0, 0, 10, 10], id: 1, main: true, scale_factor: 1.5 }],
    ),
    false,
  ); // 键序
  assert.equal(await eq("elementAtPoint", el(), el()), true);
  // 只归一 ref 的 generation 计数与 ptr 地址（合法格式才归一；第四次返修，2026-12-12，台账 114）。
  assert.equal(await eq("elementAtPoint", el(), el({ ref: "rt:3:1-2:generation:8" })), true);
  // 降级路径的真实格式：ptr:<属主进程 pid>:<指针>:generation:<n>（%p 在 Windows 上是不带 0x 的大写十六进制）。
  assert.equal(
    await eq(
      "elementAtPoint",
      el({ ref: "ptr:1234:00007FFA1B2C3D4E:generation:3" }),
      el({ ref: "ptr:1234:00007FFA9A8B7C6D:generation:4" }),
    ),
    true,
  );
  assert.equal(
    await eq(
      "elementAtPoint",
      el({ ref: "ptr:5:0xABC:generation:7" }),
      el({ ref: "ptr:5:0xDEF:generation:9" }),
    ),
    true,
  );
  // 指针之后还有别的段时照样比：第一版的指针正则是贪婪的，这两种差异都会被抹平。
  assert.equal(
    await eq(
      "elementAtPoint",
      el({ ref: "ptr:5:0xABC:Window:generation:7" }),
      el({ ref: "ptr:5:0xDEF:Edit:generation:7" }),
    ),
    false,
  );
  assert.equal(
    await eq(
      "elementAtPoint",
      el({ ref: "ptr:1234:00007FFA1B2C3D4E:generation:3" }),
      el({ ref: "ptr:1234:00007FFA1B2C3D4E" }),
    ),
    false,
  );
  assert.equal(await eq("elementAtPoint", el(), el({ ref: "rt:4:1-2:generation:7" })), false);
  // 第三次独立复核第 3 条：夹具行原先只比键名、role、bounds 与 ref 形态，下面这些字段的回归都能过门。
  for (const [label, extra] of [
    ["value", { value: "SYNTHETIC" }],
    ["title", { title: "SYNTHETIC" }],
    ["enabled", { enabled: false }],
    ["focused", { focused: true }],
    ["editable", { editable: false }],
    ["actions", { actions: ["press"] }],
    ["has_menu", { has_menu: true }],
  ]) {
    assert.equal(await eq("elementAtPoint", el(), el(extra)), false, label);
    assert.equal(await eq("elementAtPoint", el(extra), el()), false, `${label}（反过来）`);
  }
  assert.equal(await eq("elementAtPoint", { role: "Edit" }, { role: "Edit" }), false); // 形态断言
  // 没有取到元素、也不是错误封套（未就绪时源码返回 null）：没有可比较的对象，两侧相同也不记成通过。
  assert.equal(await eq("elementAtPoint", null, null), false);
  assert.equal(
    await eq(
      "elementAtPoint",
      { ok: false, axError: "invalid_target" },
      { ok: false, axError: "invalid_target" },
    ),
    true,
  );
  assert.equal(
    await eq(
      "elementAtPoint",
      { ok: false, axError: "failure" },
      { ok: false, axError: "failure" },
    ),
    false,
  ); // 错误码断言
  // 错误封套只有 ok、axError 两个键（AxErrorResult）：多一个键的不是这个封套。
  assert.equal(
    await eq(
      "elementAtPoint",
      { ok: false, axError: "invalid_target", error: "x" },
      { ok: false, axError: "invalid_target", error: "x" },
    ),
    false,
  );
  assert.equal(await eq("screenCaptureProbeWindows", [win(7)], [win(7)]), true);
  for (const [label, extra] of [
    ["title", { title: "SYNTHETIC", ownerName: "SYNTHETIC" }],
    ["ownerActive", { ownerActive: true }],
    ["bounds", { bounds: { x: 0, y: 0, width: 11, height: 10 } }],
    ["layer", { layer: 1 }],
    ["acceptsLeftMouseDown", { acceptsLeftMouseDown: false }],
    ["ownerBundleId", { ownerBundleId: "synthetic.other" }],
    ["ownerPid", { ownerPid: 9 }],
  ]) {
    assert.equal(await eq("screenCaptureProbeWindows", [win(7)], [win(7, extra)]), false, label);
  }
  // W5 撤掉：两侧各有一个对方没有的窗口，原先容忍为「对称瞬态差」。
  assert.equal(await eq("screenCaptureProbeWindows", [win(7), win(8)], [win(7), win(9)]), false);
  assert.equal(await eq("screenCaptureProbeWindows", [win(7), win(8)], [win(8), win(7)]), false); // 顺序
  // 抓窗列表是空：没有可比较的对象。
  assert.equal(await eq("screenCaptureProbeWindows", [], []), false);
  assert.equal(await eq("isTargetElevated", true, true), false);
  assert.equal(await eq("isTargetElevated", false, false), true);
  assert.equal(await eq("activateApplication", true, true), false);
  assert.equal(await eq("activateApplicationByAumid", null, null), true);
  // 目录里 listWindows 只给 "x"：实参不是 number 时源码直接返回空数组（不枚举窗口），返回了窗口列表反而不对。
  assert.equal(await eq("listWindows", [], []), true);
  assert.equal(await eq("listWindows", [windowEntry(7)], [windowEntry(7)]), false);
  assert.equal(await eq("listWindows", [{}], [{}]), false);
  assert.equal(await eq("captureApp", {}, {}), false);
  assert.equal(
    await eq(
      "readClipboardTextAsync",
      { ok: true, text: "synthetic" },
      { ok: true, text: "different" },
    ),
    false,
  );
  // 新编码（第四次独立复核第 3 条）：undefined 与 Buffer 不再靠探针写的文本——undefined 就是 undefined，Buffer 按字节比。
  // 旧编码里 Buffer 只记 "Buffer(n)"，字节数相同内容不同判不出来；没有期望的表外导出也按字节比。
  assert.equal(await free(undefined, undefined), true);
  assert.equal(await free(undefined, null), false);
  assert.equal(await eq("startupError", undefined, undefined), false); // 启动成功时 startupError 期望 null
  assert.equal(await eq("startupError", Buffer.from([1]), Buffer.from([2])), false);
  assert.equal(await free(Buffer.from([1]), Buffer.from([2])), false);
  assert.equal(await free(Buffer.from([1]), Buffer.from([1])), true);
  assert.equal(await free(Buffer.from([1]), { type: "Buffer", data: [1] }), false);
  assert.equal(await eq("applicationIconPngAsync", Buffer.from([1]), Buffer.from([1])), false);
  assert.equal(await eq("applicationIconPngAsync", undefined, undefined), false);
});

test("B5 应用列表严格恒等：runner 进程被漏掉、同一进程字段不同都判错；DIFF 明细只给 PID 与形状，不含原值", async () => {
  const { CI_RUNNER_NOISE_PATTERN, describeDiff } = await parity();
  const { compareMatrixReports, readMatrixCatalog } = await matrix();
  const { ENCODING_KEY, REPORT_ENCODING } = await codec();
  assert.ok(CI_RUNNER_NOISE_PATTERN.test(hostedAgent.bundle_id));
  assert.ok(CI_RUNNER_NOISE_PATTERN.test(underRunneradmin.bundle_id));
  assert.ok(!CI_RUNNER_NOISE_PATTERN.test(explorer.bundle_id));
  // 两侧完全相同（含 runner 进程）→ 相等；顺序不同也是差（2026-12-12，台账 114 第三轮返修：原先把投影排序后再比）。
  assert.equal(
    await eq("listApplications", [explorer, hostedAgent], [explorer, hostedAgent]),
    true,
  );
  assert.equal(
    await eq("listApplications", [explorer, hostedAgent], [hostedAgent, explorer]),
    false,
  );
  // 第三次独立复核第 2 条：投影只比 pid、bundle_id、aumid 与键名，下面三个字段的回归原先都能过门。
  for (const [label, extra] of [
    ["window_id", { window_id: 9999 }],
    ["active", { active: true }],
    ["name", { name: "SYNTHETIC NAME" }],
  ]) {
    assert.equal(
      await eq("listApplications", [explorer], [{ ...explorer, ...extra }]),
      false,
      label,
    );
  }
  // 第二轮返修（第二次独立复核查出）：上一轮为了抗 runner 进出，把命中 runner 模式的条目从两侧都摘掉再比，
  // 下面这些真实差异都会放行。现在严格恒等，不设豁免。
  assert.equal(await eq("listApplications", [explorer, hostedAgent], [explorer]), false);
  assert.equal(
    await eq("listApplications", [explorer, hostedAgent], [explorer, runnerListener]),
    false,
  );
  assert.equal(await eq("listApplications", [explorer, hostedAgent], [hostedAgent]), false);
  assert.equal(
    await eq(
      "listApplications",
      [explorer, runnerListener],
      [explorer, { ...runnerListener, aumid: "x" }],
    ),
    false,
  );
  assert.equal(
    await eq(
      "listApplications",
      [explorer, runnerListener],
      [explorer, { ...runnerListener, extra: 1 }],
    ),
    false,
  );
  assert.equal(await eq("listApplications", [explorer, underRunneradmin], [explorer]), false);
  // 一侧是 null 而另一侧不是 → 差；两侧都是 null（非交互会话的启动态门禁）或都是空列表 → 相等也没有可比较的对象，同样判差。
  assert.equal(await eq("listApplications", null, [explorer]), false);
  assert.equal(await eq("listApplications", [explorer], null), false);
  assert.equal(await eq("listApplications", null, null), false);
  assert.equal(await eq("listApplications", [], []), false);
  // DIFF 明细只为归因：应用列表只给 PID、标出 runner 进程，其它格只描述形状。
  const catalog = readMatrixCatalog(
    'const matrix = {\n  listApplications: [["x"]],\n  cursorPoint: [["x"]],\n  readClipboardTextAsync: [["x"]],\n  dpiAwarenessInfo: [["x"]],\n};',
  );
  const marked = (cells) => ({ [ENCODING_KEY]: REPORT_ENCODING, ...cells });
  // 造报告：每个导出都是目录里的 ["x"] 这一种形态（子目录必须与期望表对齐：每个导出的形态数要一样）。
  const reportOf = async (cells) =>
    marked(
      Object.fromEntries(
        await Promise.all(
          Object.entries(cells).map(async ([name, value]) => [name, { '["x"]': await ret(value) }]),
        ),
      ),
    );
  const details = async (a, b) => {
    const { diffs, exitCode } = compareMatrixReports(await reportOf(a), await reportOf(b), catalog);
    assert.equal(exitCode, 1);
    return Object.fromEntries(diffs.map(({ fn, detail }) => [fn, detail]));
  };
  // 明细的前缀说明是「两侧不等」还是「哪一侧的期望不满足」（2026-12-12，台账 114 第四轮返修）。
  assert.equal(
    (await details({ listApplications: [explorer, hostedAgent] }, { listApplications: [explorer] }))
      .listApplications,
    "两侧不等：仅官方=[202（runner 进程）] 仅我方=[]（严格恒等，不豁免；多出的只有 runner 进程，可能是两次探测之间的进出，重跑确认）",
  );
  // 同一个 PID 两侧行字段不同：只报「字段不同」与字段名，不算进程进出（第三次独立复核第 7 条）。可执行路径不进明细。
  assert.equal(
    (
      await details(
        { listApplications: [explorer, runnerListener] },
        { listApplications: [{ ...explorer, aumid: "x" }, runnerListener] },
      )
    ).listApplications,
    "两侧不等：仅官方=[] 仅我方=[]；同一进程两侧行字段不同=[101]（字段：aumid）（严格恒等，不豁免）",
  );
  const renamed = (
    await details(
      { listApplications: [explorer, hostedAgent] },
      { listApplications: [{ ...explorer, name: "SYNTHETIC NAME" }, hostedAgent] },
    )
  ).listApplications;
  assert.equal(
    renamed,
    "两侧不等：仅官方=[] 仅我方=[]；同一进程两侧行字段不同=[101]（字段：name）（严格恒等，不豁免）",
  );
  assert.equal(renamed.includes("SYNTHETIC"), false);
  const reordered = (
    await details(
      { listApplications: [explorer, hostedAgent] },
      { listApplications: [hostedAgent, explorer] },
    )
  ).listApplications;
  assert.equal(
    reordered,
    "两侧不等：仅官方=[] 仅我方=[]；两侧条目相同但顺序不同（严格恒等，不豁免）",
  );
  // PID 序列相同、各行字段也没有差别，只有行内键序不同：归因写「键序不同」，不写成「顺序不同」（提交前变异检查补）。
  const keyOrder = (
    await details(
      { listApplications: [explorer, hostedAgent] },
      {
        listApplications: [Object.fromEntries(Object.entries(explorer).reverse()), hostedAgent],
      },
    )
  ).listApplications;
  assert.equal(
    keyOrder,
    "两侧不等：仅官方=[] 仅我方=[]；同一个进程两侧行的键序不同（严格恒等，不豁免）",
  );
  assert.equal(
    (
      await details(
        { listApplications: [explorer, hostedAgent] },
        { listApplications: [explorer, { ...hostedAgent, aumid: "x" }] },
      )
    ).listApplications,
    "两侧不等：仅官方=[] 仅我方=[]；同一进程两侧行字段不同=[202]（字段：aumid）（严格恒等，不豁免）",
  );
  // 会话没有可用桌面时两侧 cursorPoint 都是 null：仍然判 DIFF，明细写明两侧的期望都不满足。
  const desktopless = await details({ cursorPoint: null }, { cursorPoint: null });
  assert.equal(
    desktopless.cursorPoint,
    "官方期望不满足：光标坐标应是普通对象；我方期望不满足：光标坐标应是普通对象",
  );
  // 第二次独立复核第 3 条：明细原先复述原值，会把剪贴板文本、元素值、可执行路径写进 CI 日志。现在只描述形状。
  const secret = "SYNTHETIC-CLIPBOARD-CONTENT";
  const shapes = await details(
    {
      cursorPoint: { x: 1, y: 2 },
      readClipboardTextAsync: { ok: true, text: secret },
      dpiAwarenessInfo: { role: "Edit", value: secret, title: secret, axError: null },
    },
    {
      cursorPoint: null,
      readClipboardTextAsync: { ok: true, text: "short" },
      dpiAwarenessInfo: null,
    },
  );
  // 明细给字段路径与形状：数字与布尔给原值，字符串只给长度。
  assert.equal(
    shapes.cursorPoint,
    "两侧不等：差异 1 处：官方 对象(2 键)／我方 null；我方期望不满足：光标坐标应是普通对象",
  );
  assert.equal(
    shapes.readClipboardTextAsync,
    "两侧不等：差异 1 处：text（官方 字符串(27)／我方 字符串(5)）",
  );
  assert.ok(
    shapes.dpiAwarenessInfo.startsWith("两侧不等：差异 1 处：官方 对象(4 键)／我方 null"),
    shapes.dpiAwarenessInfo,
  );
  // error／axError 键下形如错误码的值给原值；其它形态只给长度——畸形返回塞进这两个键的路径不会进日志。
  const path = "C:\\Users\\synthetic\\secret-file.txt";
  const codes = await details(
    { dpiAwarenessInfo: { ok: false, axError: "invalid_target", error: path } },
    { dpiAwarenessInfo: { ok: false, axError: "ax_unavailable", error: "unavailable" } },
  );
  assert.ok(
    codes.dpiAwarenessInfo.startsWith(
      `两侧不等：差异 2 处：axError（官方 invalid_target／我方 ax_unavailable）、error（官方 字符串(${path.length})／我方 unavailable）`,
    ),
    codes.dpiAwarenessInfo,
  );
  assert.equal(codes.dpiAwarenessInfo.includes("secret-file"), false);
  // 窗口列表按 windowId 对齐：给「仅官方」「仅我方」与字段不同的窗口及其字段名，标题只给长度。
  assert.equal(
    describeDiff(
      [win(7, { title: "SYNTHETIC TITLE", ownerName: "SYNTHETIC TITLE" }), win(8)],
      [win(7, { title: "another title", ownerName: "another title" }), win(9)],
    ),
    "仅官方 windowId=[8] 仅我方 windowId=[9]；字段不同的窗口 [windowId 7：ownerName、title]",
  );
  assert.equal(
    describeDiff([win(8), win(7)], [win(7), win(8)]),
    "仅官方 windowId=[] 仅我方 windowId=[]；两侧条目相同但顺序不同",
  );
  assert.equal(
    describeDiff([win(7)], [win(7, { ownerActive: true })]),
    "仅官方 windowId=[] 仅我方 windowId=[]；字段不同的窗口 [windowId 7：ownerActive]",
  );
  assert.equal(describeDiff([win(7)], [win(7)]), "");
  for (const detail of Object.values(shapes)) assert.equal(detail.includes(secret), false, detail);
  for (const detail of Object.values(
    await details({ listApplications: [explorer, notepad] }, { listApplications: [explorer] }),
  )) {
    assert.equal(/explorer\.exe|notepad\.exe|Windows/.test(detail), false, detail);
  }
  // 第二次独立复核第 7 条：应用列表里有非法条目（如 [null]）时原先明细抛 TypeError、遮住汇总；现在判差并写明
  // 哪一项不满足形态。这一组只声明 listApplications 一格，只有这一格判差。
  const listOnly = readMatrixCatalog('const matrix = {\n  listApplications: [["x"]],\n};');
  for (const [a, b, expected] of [
    [
      [null],
      [explorer],
      "两侧不等：差异 1 处：[0]（官方 null／我方 对象(6 键)）；官方期望不满足：[0] 应用条目应是对象",
    ],
    [
      [explorer, null],
      [explorer],
      "两侧不等：条数：官方 2／我方 1；官方期望不满足：[1] 应用条目应是对象",
    ],
    [
      [explorer],
      "oops",
      "两侧不等：差异 1 处：官方 数组(1 项)／我方 字符串(4)；我方期望不满足：应是数组，实际 字符串(4)",
    ],
  ]) {
    const { diffs, exitCode } = compareMatrixReports(
      await reportOf({ listApplications: a }),
      await reportOf({ listApplications: b }),
      listOnly,
    );
    assert.equal(exitCode, 1);
    assert.equal(diffs.length, 1);
    assert.equal(diffs[0].detail, expected);
  }
  // 缺格的一侧写明目录、两侧报告各自有没有这一格，判定不受影响。
  const missing = compareMatrixReports(
    await reportOf({ listApplications: [explorer] }),
    marked({ cursorPoint: { '["x"]': await ret(null) } }),
    catalog,
  );
  assert.equal(missing.exitCode, 1);
  assert.equal(
    missing.diffs.find(({ fn }) => fn === "listApplications").detail,
    "调用形态对不上：目录有、官方报告有、我方报告没有",
  );
  assert.equal(
    missing.diffs.find(({ fn }) => fn === "dpiAwarenessInfo").detail,
    "调用形态对不上：目录有、官方报告没有、我方报告没有",
  );
});

test("B5 第四次独立复核第 3 条的四个反例都判 DIFF：多一个值为 undefined 的键、NaN 对 null、-0 对 0、嵌套 Buffer 对同形普通对象", async () => {
  const entry = () => ({
    pid: 101,
    bundle_id: "C:\\Windows\\explorer.exe",
    name: null,
    aumid: null,
    window_id: 1101,
    active: false,
  });
  const withUndefined = () => Object.assign(entry(), { extra: undefined });
  assert.equal(await eq("listApplications", [entry()], [withUndefined()]), false);
  assert.equal(await free({ d: NaN }, { d: null }), false);
  assert.equal(await free({ d: -0 }, { d: 0 }), false);
  assert.equal(
    await free({ data: Buffer.from([1, 2]) }, { data: { type: "Buffer", data: [1, 2] } }),
    false,
  );
  // 反过来，这些差异的「应相等」对照都通过（证明上面判的是那一点差异，不是格结构坏了）。
  assert.equal(await free({ d: NaN }, { d: NaN }), true);
  assert.equal(await free({ d: -0 }, { d: -0 }), true);
  assert.equal(await free({ d: undefined }, { d: undefined }), true);
  assert.equal(await free({ data: Buffer.from([1, 2]) }, { data: Buffer.from([1, 2]) }), true);
  // 明细只给形状：undefined 键的差异写「字段：extra」，Buffer 对普通对象写构造名，字节内容不进明细。
  const judged = await judgeCell(
    "listApplications",
    '["x"]',
    ret([entry()]),
    ret([withUndefined()]),
  );
  assert.equal(judged.pass, false);
  assert.ok(judged.detail.includes("字段：extra"), judged.detail);
});

test("B5 两侧同错也判 DIFF（等值与期望表同时检查，第四次独立复核第 4 条）：明细写明哪一侧的期望不满足", async () => {
  for (const [label, name, value, expectation] of [
    [
      "抓窗 windowId 两侧都重复",
      "screenCaptureProbeWindows",
      [win(7), win(7)],
      "[1] windowId 重复",
    ],
    [
      "抓窗项两侧都没有 bounds",
      "screenCaptureProbeWindows",
      [win(7, { bounds: undefined })],
      "bounds 应是含 x、y、width、height 四个有限数字的对象",
    ],
    [
      "抓窗两侧都不是在屏窗口",
      "screenCaptureProbeWindows",
      [win(7, { onScreen: false })],
      "onScreen 应是 true",
    ],
    [
      "显示器 scale_factor 两侧都不是正数",
      "displays",
      [display({ scale_factor: -1 })],
      "scale_factor 应是有限的正数",
    ],
    ["显示器两侧都是 null", "displays", null, "应是数组，实际 null"],
    ["显示器两侧都是空列表", "displays", [], "没有返回任何条目"],
    ["光标两侧都是非有限坐标", "cursorPoint", { x: NaN, y: Infinity }, "x 应是有限数字"],
    // 目录里 listWindows 只给 "x"：未就绪时返回 null，就绪时返回空数组——两侧相同都不是这个环境下的期望。
    ["listWindows 两侧都返回窗口列表", "listWindows", [{ windowId: 7 }], "应等于 空数组"],
    [
      "listWindows 两侧的 window_id 都重复",
      "listWindows",
      [windowEntry(7), windowEntry(7)],
      "应等于 空数组",
    ],
    ["listWindows 两侧都是 null", "listWindows", null, "应等于 空数组"],
    [
      "应用列表两侧都有不是应用条目的项",
      "listApplications",
      [explorer, { foo: 1 }],
      "[1] pid 应是正整数",
    ],
    [
      "元素两侧都只有畸形 ref 与数字 role",
      "elementAtPoint",
      { ref: "not-a-ref", role: 123 },
      "ref 应是合法引用",
    ],
    [
      "元素两侧都是非法错误封套",
      "elementAtPoint",
      { ok: false, axError: "weird" },
      "axError 应是 invalid_target 或 ax_unavailable",
    ],
    ["isTargetElevated 两侧都是 true", "isTargetElevated", true, "应等于 false"],
    ["preventActivation 两侧都返回 true", "preventActivation", true, "应等于 false"],
    ["reenableActivation 两侧都返回 false", "reenableActivation", false, "应等于 true"],
    ["isTrusted 两侧都是字符串", "isTrusted", "yes", "应等于 true"],
    [
      "screenCaptureStatus 两侧都不是取消 WGC 之后的取值",
      "screenCaptureStatus",
      "maybe",
      '应等于 "unknown"',
    ],
    [
      "probeAccessibilityStatus 两侧都缺键",
      "probeAccessibilityStatus",
      { ok: true },
      "axError 应是 null",
    ],
    [
      "dpiAwarenessInfo 两侧都缺键",
      "dpiAwarenessInfo",
      { awareness: 2 },
      "per_monitor_v2 应是布尔",
    ],
    ["startupError 两侧都是数字", "startupError", 42, "启动成功时应是 null"],
    [
      "processExecutablePath 两侧都是字符串",
      "processExecutablePath",
      "C:\\synthetic\\tool.exe",
      "应等于 null",
    ],
    ["isFocusStealPrevented 两侧都是 true", "isFocusStealPrevented", true, "应等于 false"],
    [
      "performAction 两侧都返回 null",
      "performAction",
      null,
      '应等于 AX 失败封套 {ok:false, axError:"invalid_element"}',
    ],
    [
      // 最后一种形态 ["x", 42]：实参校验不过 → illegal_argument。
      "setValue 两侧的封套 ok 都是 true",
      "setValue",
      { ok: true, axError: "invalid_element" },
      '应等于 AX 失败封套 {ok:false, axError:"illegal_argument"}',
    ],
    [
      "读剪贴板两侧都多一个键",
      "readClipboardTextAsync",
      { ok: true, text: "x", error: "y" },
      "成功时键集合应是 ok、text",
    ],
    [
      "截屏两侧都缺 error",
      "captureMonitorPngAsync",
      { ok: false },
      '应等于 截屏失败封套 {ok:false, error:"invalid_target"}',
    ],
  ]) {
    const judged = await judgeCell(name, lastForm(name), ret(value), ret(value));
    assert.equal(judged.pass, false, label);
    assert.ok(judged.detail.startsWith("官方期望不满足："), `${label}：${judged.detail}`);
    assert.ok(judged.detail.includes(expectation), `${label}：${judged.detail}`);
    assert.ok(judged.detail.includes("我方期望不满足："), label);
    assert.equal(judged.detail.includes("synthetic"), false, `${label}：${judged.detail}`);
  }
  // 只有一侧不满足：明细只点那一侧。
  const oneSide = await judgeCell("cursorPoint", '["x"]', ret({ x: 1, y: 2 }), ret({ x: 1 }));
  assert.equal(
    oneSide.detail,
    "两侧不等：差异 1 处：y（仅官方有这个键）；我方期望不满足：y 应是有限数字",
  );
});

test("B5 抛出、解码失败与格结构：一侧抛出另一侧返回判 DIFF；表外导出两侧抛出的值整体比较且都必须是 Error；两侧相同的编码失败也判 DIFF", async () => {
  const typeError = () => new TypeError("number expected");
  assert.equal(
    (await judgeCell("f", undefined, threw(typeError()), threw(typeError()))).pass,
    true,
  );
  assert.equal(
    (await judgeCell("f", undefined, threw(new TypeError("a")), threw(new RangeError("a")))).pass,
    false,
  );
  assert.equal(
    (await judgeCell("f", undefined, threw(new TypeError("a")), threw(new TypeError("b")))).pass,
    false,
  );
  // 抛出字符串：两侧相同也不是原生异常的形态。
  const thrownString = await threw("boom");
  assert.deepEqual(await judgeCell("f", undefined, thrownString, thrownString), {
    pass: false,
    detail:
      "官方期望不满足：抛出的应是 Error 对象，实际 字符串(4)；我方期望不满足：抛出的应是 Error 对象，实际 字符串(4)",
  });
  // 一侧抛出、另一侧返回值。
  const mismatch = await judgeCell("f", undefined, threw(typeError()), ret(null));
  assert.equal(mismatch.pass, false);
  assert.equal(mismatch.detail, "一侧抛出异常、另一侧返回了值（官方抛出／我方返回）");
  // 表外导出里真导出的名字带着调用形态：期望表按目录取——同一导出的第 1 种形态该抛、第 4 种该返回值。
  // applicationInfo 的三种形态：["x"] 与 [] 该抛 TypeError，[0] 该返回 null。
  const forms = CATALOG.applicationInfo;
  const says = (args, orig, rebuilt) => judgeCell("applicationInfo", args, orig, rebuilt);
  assert.equal((await says(forms[0], threw(typeError()), threw(typeError()))).pass, true);
  assert.equal(
    (await says(forms[0], ret(null), ret(null))).detail,
    "官方期望不满足：这一格应抛出 TypeError（实参形态不符），实际返回了值；我方期望不满足：这一格应抛出 TypeError（实参形态不符），实际返回了值",
  );
  assert.equal((await says(forms[2], ret(null), ret(null))).pass, true);
  assert.equal(
    (await says(forms[2], threw(typeError()), threw(typeError()))).detail,
    "官方期望不满足：这一格应返回值，实际抛出了异常；我方期望不满足：这一格应返回值，实际抛出了异常",
  );
  // 抛出的不是 TypeError（RangeError）：明细给白名单里的种类；白名单外的种类只写 Error。
  const rangeError = () => new RangeError("a");
  assert.equal((await says(forms[0], threw(rangeError()), threw(rangeError()))).pass, false);
  assert.ok(
    (await says(forms[0], threw(rangeError()), threw(rangeError()))).detail.includes(
      "抛出的应是 TypeError，实际 RangeError",
    ),
  );
  const odd = () => Object.assign(new Error("a"), { name: "SYNTHETIC-ODD-NAME" });
  const oddDetail = (await says(forms[0], threw(odd()), threw(odd()))).detail;
  assert.ok(oddDetail.includes("抛出的应是 TypeError，实际 Error"), oddDetail);
  assert.equal(oddDetail.includes("SYNTHETIC"), false, oddDetail);
  // 抛出的值不同：明细只给种类与文案长度，不给文案原文。
  const secret = "SYNTHETIC-ERROR-TEXT";
  const differs = await judgeCell(
    "f",
    undefined,
    threw(new TypeError(secret)),
    threw(new TypeError("other")),
  );
  assert.equal(differs.pass, false);
  assert.ok(differs.detail.includes(`字符串(${secret.length})`), differs.detail);
  assert.equal(differs.detail.includes(secret), false);
  // 格结构不对、缺格。
  assert.equal(
    (await judgeCell("f", undefined, { thrown: "no", value: 1 }, ret(null))).detail,
    "官方的格结构不是 {thrown, value}",
  );
  // 格的键集合恰为 thrown、value（提交前变异检查补）：多出键、缺 thrown、缺 value、格不是对象，都是结构不对。
  const encoded = await ret(false);
  for (const broken of [
    { ...encoded, extra: 1 },
    { value: encoded.value },
    { thrown: false },
    [],
    null,
    "cell",
  ]) {
    assert.deepEqual(
      await judgeCell("f", undefined, broken, encoded),
      { pass: false, detail: "官方的格结构不是 {thrown, value}" },
      JSON.stringify(broken),
    );
    assert.deepEqual(
      await judgeCell("f", undefined, encoded, broken),
      { pass: false, detail: "我方的格结构不是 {thrown, value}" },
      JSON.stringify(broken),
    );
  }
  assert.equal(
    (await judgeCell("f", undefined, undefined, ret(null))).detail,
    "官方的报告里没有这一格",
  );
  // 两侧相同的失败标记（探针编码失败）：相等也不放过。
  const failed = { thrown: false, value: ["fail"] };
  assert.equal(
    (await judgeCell("f", undefined, failed, failed)).detail,
    "官方的编码无法解码（探针编码失败或报告被改动）；我方的编码无法解码（探针编码失败或报告被改动）",
  );
  // 被改动的编码（未知的记号、回引指向不存在的编号）同样解不出。
  assert.equal(
    (
      await judgeCell(
        "f",
        undefined,
        { thrown: false, value: ["nope"] },
        { thrown: false, value: ["nope"] },
      )
    ).pass,
    false,
  );
});

test("B5 探针源码：返回值经无损编码写出，报告顶层带编码标记，不再有按文本写的 norm()", async () => {
  const probe = await source(reverse + "probe-matrix.mjs");
  assert.match(probe, /encodeValue\(await native\[name\]\(\.\.\.args\)\)/);
  assert.match(probe, /encodeValue\(error\)/);
  assert.match(probe, /\[ENCODING_KEY\]: REPORT_ENCODING/);
  assert.doesNotMatch(probe, /Buffer\(\$\{|JSON\.stringify\(v\)|message: String\(e\?\.message\)/);
  // 调用目录没有变（实参表是两侧共同的事实，本轮只改编码）。
  const catalogLines = probe.match(/^const matrix = \{\r?\n([\s\S]*?)^\};/m)?.[1] ?? "";
  assert.equal(catalogLines.split(/\r?\n/).filter(Boolean).length, 49);
});
