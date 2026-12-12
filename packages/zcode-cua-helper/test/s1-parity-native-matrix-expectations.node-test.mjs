// 第 18 步的逐格期望表（native/reverse/parity-native-matrix.mjs 的 cellExpectations）的用例。
// 修复原因（2026-12-12，台账 114 第四轮返修，提交前自查）：第四次独立复核第 4 条补上的「等值＋形态」只要求返回时形态像、
// 抛出时是 Error——该抛 TypeError 的格两侧都返回 false、该返回 false 的格两侧都抛、动作导出两侧都返回别的错误码，都能过门。
// 现在每一格钉死「抛 TypeError」或「返回某个值／满足某项形态」，按同一份报告的 UIA 就绪状态分支。
// 对照表 R118 与造报告的函数在同目录的夹具模块 s1-matrix-expectation-fixtures.mjs（与验收器用例共用）。
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CATALOG,
  R118,
  buildMatrixReport,
  probeWindow,
  ret,
  threw,
  windowEntry,
} from "./s1-matrix-expectation-fixtures.mjs";

const reverse = "../native/reverse/";
const matrix = () => import(reverse + "parity-native-matrix.mjs");
const codec = () => import(reverse + "parity/win-parity-value-codec.mjs");
const parity = () => import(reverse + "parity/win-parity-isolated-results.mjs");
const cellsOf = (diffs) => diffs.map(({ fn, args }) => `${fn}${args}`);

test("B5 逐格期望表：对照表与目录逐格对齐（49 个导出、123 格）；r118 官方侧的结果两侧相同时整份通过，期望表没有缺口", async () => {
  assert.equal(Object.keys(CATALOG).length, 49);
  assert.equal(
    Object.values(CATALOG).reduce((n, forms) => n + forms.length, 0),
    123,
  );
  for (const [fn, forms] of Object.entries(CATALOG))
    assert.equal(R118[fn].length, forms.length, fn);
  assert.deepEqual(Object.keys(R118).sort(), Object.keys(CATALOG).sort());
  const { compareMatrixReports, matrixExpectationGaps } = await matrix();
  assert.deepEqual(matrixExpectationGaps(CATALOG), { missing: [], misaligned: [], stale: [] });
  const report = await buildMatrixReport("ready");
  assert.deepEqual(compareMatrixReports(report, report, CATALOG), {
    cells: 123,
    expected: 123,
    diffs: [],
    exitCode: 0,
  });
});

test("B5 逐格期望表：每一格两侧同错都判 DIFF——该抛的不抛、该返回的抛了、钉住的值不对、可观测对象缺失；只动这一格就只报这一格", async () => {
  const { compareMatrixReports } = await matrix();
  const report = await buildMatrixReport("ready");
  // 每个字母换成另一个「形态像但不对」的值。不改变就绪状态的两个格（isInteractiveSession、probeAccessibilityStatus）
  // 另算：动了它们，依赖启动态的格会跟着判不满足。
  const wrongValue = {
    F: true,
    R: false,
    N: {},
    0: [windowEntry(7)],
    X: { ok: false, error: "other" },
    A: { ok: false, axError: "invalid_element" },
    V: { ok: false, axError: "illegal_argument" },
    // 不改 ok（它定义就绪状态），只破坏 ok 与 axError 的配对。
    G: { ok: true, axError: "api_disabled" },
    S: "granted",
    P: { x: 1 },
    D: [],
    I: { awareness: 2 },
    E: null,
    L: [],
    W: [probeWindow(7), probeWindow(7)],
  };
  const cascade = new Set(["isInteractiveSession", "probeAccessibilityStatus"]);
  let thrownCells = 0;
  let checked = 0;
  for (const [fn, letters] of Object.entries(R118)) {
    for (const [index, args] of CATALOG[fn].entries()) {
      const letter = letters[index];
      const mutations = [];
      if (letter === "!") {
        thrownCells += 1;
        mutations.push(
          ["实际返回了值", await ret(false)],
          // 抛出了、但种类不对（提交前变异检查补：期望表钉的是 TypeError，任何 Error 都算就过不了这一条）。
          ["抛出的应是 TypeError，实际 RangeError", await threw(new RangeError("synthetic"))],
        );
      } else {
        mutations.push(
          ["实际抛出了异常", await threw(new TypeError("synthetic"))],
          [
            "期望不满足",
            // isInteractiveSession 只断言布尔：false 也是合法值，换成非布尔。
            await ret(fn === "isInteractiveSession" ? 1 : wrongValue[letter]),
          ],
        );
      }
      for (const [expected, replacement] of mutations) {
        const mutated = structuredClone(report);
        mutated[fn][args] = replacement;
        const { diffs, exitCode } = compareMatrixReports(mutated, mutated, CATALOG);
        const label = `${fn}${args}（${letter}，${expected}）`;
        const own = diffs.find((diff) => diff.fn === fn && diff.args === args);
        assert.ok(own, `${label}：没有报出这一格`);
        assert.ok(own.detail.includes(expected), `${label}：${own.detail}`);
        assert.equal(exitCode, 1, label);
        if (!cascade.has(fn)) {
          assert.equal(diffs.length, 1, `${label}：多报了 ${cellsOf(diffs).join(" ")}`);
          assert.equal(
            own.detail.startsWith("两侧不等"),
            false,
            `${label}：两侧相同，不应报两侧不等`,
          );
        }
        checked += 1;
      }
    }
  }
  // r118 官方侧抛 TypeError 的格有 47 个，各查 2 种改法（没抛、抛的不是 TypeError）；其余 76 格各查 2 种。
  assert.equal(thrownCells, 47);
  assert.equal(checked, 2 * 47 + 2 * 76);
});

test("B5 UIA 未就绪的会话不通过：就绪状态三格与取不到的可观测对象判 DIFF，其余格按源码接受未就绪时的返回值（归因落在就绪状态上）", async () => {
  const { compareMatrixReports } = await matrix();
  for (const state of ["notReady", "startupFailed"]) {
    const report = await buildMatrixReport(state);
    const { diffs, exitCode } = compareMatrixReports(report, report, CATALOG);
    assert.deepEqual(
      cellsOf(diffs).sort(),
      [
        'cursorPoint["x"]',
        "elementAtPoint[1,2]",
        'isTrusted["x"]',
        'listApplications["x"]',
        'probeAccessibility["x"]',
        'probeAccessibilityStatus["x"]',
      ].sort(),
      state,
    );
    assert.equal(exitCode, 1, state);
    for (const fn of ["isTrusted", "probeAccessibility", "probeAccessibilityStatus"]) {
      assert.ok(
        diffs
          .find((diff) => diff.fn === fn)
          .detail.includes("UIA 未就绪：AX 面没有执行，没有可比较的对象"),
        `${state}：${fn}`,
      );
    }
    // 启动失败时 startupError 是非空的错误串、screenCaptureStatus 是 "denied"、isInteractiveSession 是 false——按启动态给期望。
    const ready = await buildMatrixReport("ready");
    assert.equal(compareMatrixReports(ready, report, CATALOG).exitCode, 1, state);
  }
});

test("B5 就绪状态取不到时依赖它的格一律判不满足：probeAccessibilityStatus 抛出异常、不是对象、ok 不是布尔", async () => {
  const { compareMatrixReports } = await matrix();
  const ready = await buildMatrixReport("ready");
  // 依赖就绪状态的格：r118 里 UIA 门禁之后才轮到实参校验的那些（抛 TypeError 的 AX 类与输入类导出，未就绪时返回别的值）。
  const gated = Object.entries(R118)
    .flatMap(([fn, letters]) => [...letters].map((letter, index) => ({ fn, index, letter })))
    .filter(({ fn, letter }) => letter === "!" && fn !== "writeClipboardTextAsync");
  assert.equal(gated.length, 45);
  for (const [label, broken] of [
    ["抛出异常", await threw(new TypeError("synthetic"))],
    ["不是对象", await ret("granted")],
    ["ok 不是布尔", await ret({ ok: 1, axError: null })],
  ]) {
    const report = structuredClone(ready);
    report.probeAccessibilityStatus['["x"]'] = broken;
    const { diffs, exitCode } = compareMatrixReports(report, report, CATALOG);
    assert.equal(exitCode, 1, label);
    const own = diffs.find((diff) => diff.fn === "probeAccessibilityStatus");
    assert.ok(own.detail.includes("官方期望不满足"), `${label}：${own.detail}`);
    for (const { fn, index } of gated) {
      const detail = diffs.find(
        (diff) => diff.fn === fn && diff.args === CATALOG[fn][index],
      )?.detail;
      assert.ok(
        detail?.includes("取不到这一侧的 UIA 就绪状态"),
        `${label}：${fn}${CATALOG[fn][index]}：${detail}`,
      );
    }
    // isTrusted／probeAccessibility 跟着判不满足（它们要求就绪）。
    for (const fn of ["isTrusted", "probeAccessibility"]) {
      assert.ok(
        diffs.some((diff) => diff.fn === fn && diff.detail.includes("取不到这一侧的 UIA 就绪状态")),
        `${label}：${fn}`,
      );
    }
  }
});

test("B5 启动态取不到时依赖它的两格判不满足：isInteractiveSession 抛出异常或不是布尔", async () => {
  const { compareMatrixReports } = await matrix();
  const ready = await buildMatrixReport("ready");
  for (const [label, broken] of [
    ["抛出异常", await threw(new TypeError("synthetic"))],
    ["不是布尔", await ret(1)],
  ]) {
    const report = structuredClone(ready);
    report.isInteractiveSession['["x"]'] = broken;
    const { diffs } = compareMatrixReports(report, report, CATALOG);
    for (const fn of ["startupError", "screenCaptureStatus"]) {
      const detail = diffs.find((diff) => diff.fn === fn)?.detail;
      assert.ok(detail?.includes("取不到这一侧的启动态"), `${label}：${fn}：${detail}`);
    }
  }
});

test("B5 期望表与目录对不上就拒绝比较：目录多一种调用形态、多一个导出，或表里有目录没有的导出", async () => {
  const { compareMatrixReports, readMatrixCatalog, matrixExpectationGaps } = await matrix();
  const { ENCODING_KEY, REPORT_ENCODING } = await codec();
  const { isSuiteError } = await parity();
  const empty = () => ({ [ENCODING_KEY]: REPORT_ENCODING });
  for (const [label, text, gap] of [
    ["目录多一种调用形态", 'const matrix = {\n  cursorPoint: [["x"], [1]],\n};', "misaligned"],
    ["目录多一个导出", 'const matrix = {\n  cursorPoint: [["x"]],\n  f: [[]],\n};', "missing"],
    ["表里有目录没有的导出", 'const matrix = {\n  cursorPoint: [["x"]],\n};', "stale"],
  ]) {
    const catalog = readMatrixCatalog(text);
    assert.ok(matrixExpectationGaps(catalog)[gap].length > 0, label);
    if (gap !== "stale") {
      assert.throws(
        () => compareMatrixReports(empty(), empty(), catalog),
        (error) => isSuiteError(error) && /逐格期望表与目录对不上/.test(error.message),
        label,
      );
    }
  }
  // stale 不拦截比较（表里多出一项不影响判定），真目录上三类缺口都必须是空的——第一条用例已核对。
  const single = readMatrixCatalog('const matrix = {\n  cursorPoint: [["x"]],\n};');
  const compared = compareMatrixReports(empty(), empty(), single);
  assert.deepEqual(cellsOf(compared.diffs), ['cursorPoint["x"]']);
  assert.equal(compared.diffs[0].detail, "调用形态对不上：目录有、官方报告没有、我方报告没有");
});
