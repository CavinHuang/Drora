// 两侧分别运行 probe-matrix.mjs，按其调用目录逐格核对：每一格既要求两侧结果相等（返回值解码后用与第 17 步同一个
// sameReturn 整体比较、逐字相等；抛出的值整体比较），又要求两侧各自符合逐格期望表（cellExpectations）——两侧同错判 DIFF。
// 报告是带类型标记的无损编码（win-parity-value-codec.mjs，parity-value-v1）：compareMatrixReports 校验 $encoding，
// 本工具的 main 与统一验收器（tools/verify-win-alignment.mjs）都从它过；留档的 r117、r118 原始报告是旧编码（JSON 文本），
// 只作存档，这里不再比较。
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { promisify } from "node:util";
import {
  clipboardReadIssues,
  exactly,
  expectBoolean,
  READ_ONLY_TYPES,
} from "./parity/win-parity-expectations.mjs";
import {
  arrayShapeIssues,
  describeDiff,
  describeError,
  describeShape,
  errorKind,
  resolveAddonPaths,
  sameReturn,
  SHAPE_CHECKS,
  suiteError,
  workerLaunch,
} from "./parity/win-parity-isolated-results.mjs";
import { decodeCell, ENCODING_KEY, REPORT_ENCODING } from "./parity/win-parity-value-codec.mjs";

const runFile = promisify(execFile);
const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

export function readMatrixCatalog(source) {
  // 探针目录每行一个数组声明。解析失败就停止，避免探针和验收器各维护一份格清单。
  const declaration = source.match(/^const matrix = \{\r?\n([\s\S]*?)^\};/m)?.[1];
  const catalog = Object.create(null);
  for (const line of declaration?.trim().split(/\r?\n/) ?? []) {
    const row = /^\s*(\w+):\s*(\[.*\]),\s*$/.exec(line);
    if (!row || Object.hasOwn(catalog, row[1])) throw suiteError("矩阵目录声明无法解析");
    const forms = JSON.parse(row[2]);
    const args = forms.map((form) => JSON.stringify(form));
    if (!forms.length || !forms.every(Array.isArray) || new Set(args).size !== args.length) {
      throw suiteError(`矩阵目录存在空或重复调用形态：${row[1]}`);
    }
    catalog[row[1]] = args;
  }
  if (!Object.keys(catalog).length) throw suiteError("矩阵目录声明为空或缺失");
  return catalog;
}

// —— 逐格期望表 ——
// 修复原因（2026-12-12，台账 114 第四轮返修，第四次独立复核第 3、4 条；提交前自查补全）：此前探针按 JSON 文本编码返回值，
// 值为 undefined 的自有键、NaN 对 null、-0 对 0、嵌套 Buffer 对同形普通对象都被抹平；抓窗 windowId 的唯一性检查在第三轮
// 返修时被去掉；比较只要求「返回时形态像、抛出时是 Error」——该抛 TypeError 的格两侧都返回 false、该返回 false 的格两侧都
// 抛，都能过门。
// 目录里的实参都是非法、缺省或类型错误的，每一格的结果由源码的「门禁 → 实参校验」顺序决定，所以逐格钉死：要么必须抛出
// TypeError，要么必须返回钉住的值或满足某项形态。期望按这一侧的启动态分支（ctx 取自同一份报告的两个健康探针格，见
// sideContext）：AX 类导出在 UIA 未就绪时不做实参校验（门禁在前），返回 null 或 api_disabled 封套；输入类导出同步返回 false。
// 表里每个导出的数组与目录里该导出的调用形态一一对应（比较前先核对对齐，目录改了而表没跟上就拒绝比较）。
// r118 留档的四份原始报告（官方、我方 × x64、arm64）逐格符合就绪分支下的这张表。
const TYPE_ERROR = Object.freeze({ thrown: true, name: "TypeError" });
// returns：这一格必须返回值，且值满足 issues（(value, ctx) => string[]，空数组表示满足）。
const returns = (issues) => Object.freeze({ thrown: false, issues });
// 就绪与未就绪各给一个期望；这一侧的就绪状态取不到时给 UNKNOWN（依赖它的格一律判不满足）。
const UNKNOWN_UIA =
  "取不到这一侧的 UIA 就绪状态（probeAccessibilityStatus 那一格不是 {ok, axError}）";
const UNKNOWN_STARTUP = "取不到这一侧的启动态（isInteractiveSession 那一格不是布尔）";
const unknown = (message) => ({ unknown: message });
const whenReady = (ready, notReady) => (ctx) =>
  ctx.uiaReady === undefined ? unknown(UNKNOWN_UIA) : ctx.uiaReady ? ready : notReady;
const same = (count, expectation) => Array.from({ length: count }, () => expectation);
const every = (issuesOf) => (v) =>
  Array.isArray(v)
    ? v.flatMap((item, index) => issuesOf(item).map((problem) => `[${index}] ${problem}`))
    : [`应是数组，实际 ${describeShape(v)}`];
// 钉死的返回值（布尔、null、空数组、错误码封套）用共用模块的 exactly；标签写期望值本身（只含布尔、null 与源码里的
// 固定字面量），可以进日志。
const FALSE = returns(exactly(false, "false"));
const TRUE = returns(exactly(true, "true"));
const NULL = returns(exactly(null, "null"));
const EMPTY_ARRAY = returns(exactly([], "空数组"));
const envelope = (axError) =>
  returns(exactly({ ok: false, axError }, `AX 失败封套 {ok:false, axError:"${axError}"}`));
const ILLEGAL_ARGUMENT = envelope("illegal_argument");
const INVALID_ELEMENT = envelope("invalid_element");
const API_DISABLED = envelope("api_disabled");
const INVALID_TARGET = returns(
  exactly(
    { ok: false, error: "invalid_target" },
    '截屏失败封套 {ok:false, error:"invalid_target"}',
  ),
);
// 可观测对象的列表：空列表说明没有可比较的对象，不记成通过。
const nonEmpty = (issues) =>
  returns((value) => [
    ...issues(value),
    ...(Array.isArray(value) && value.length === 0 ? ["没有返回任何条目（没有可比较的对象）"] : []),
  ]);
// 探针窗比 SHAPE_CHECKS.probeWindow 更严（这一组期望自第三轮返修起就有）：目录只给 ["x"] 一种形态，返回的应当是在屏的
// 顶层窗口——ownerPid 是正整数、边界是正数、layer 是 0 或 1、onScreen 为 true、ownerName 与 title 相同
//（src/win/screen_capture_win.cc 的 ScreenCaptureProbeWindows）。
const strictProbeWindow = (v) => {
  const issues = SHAPE_CHECKS.probeWindow(v);
  if (issues.length) return issues;
  return [
    ...(v.ownerPid > 0 ? [] : ["ownerPid 应是正整数"]),
    ...(v.bounds.width > 0 && v.bounds.height > 0 ? [] : ["bounds 的 width／height 应是正数"]),
    ...([0, 1].includes(v.layer) ? [] : ["layer 应是 0 或 1"]),
    ...(v.onScreen === true ? [] : ["onScreen 应是 true"]),
    ...(v.ownerName === v.title ? [] : ["ownerName 应与 title 相同"]),
  ];
};
// UIA 就绪是第 18 步的前提：未就绪时门禁在前、AX 面没有执行（各格都返回未就绪的值），没有可比较的对象——这一格判不满足，
// 其余格按源码接受未就绪时的返回值（归因时看得出问题在就绪状态，而不是几十格「应抛出 TypeError」）。
// IsTrusted 与 ProbeAccessibility 同一个实现（IsUiaReady），与 probeAccessibilityStatus 的 ok 一致。
const requiresUia = (issues) => (value, ctx) => [
  ...issues(value),
  ...(ctx.uiaReady === true
    ? []
    : [ctx.uiaReady === false ? "UIA 未就绪：AX 面没有执行，没有可比较的对象" : UNKNOWN_UIA]),
];
// 目录顺序里 cancelPendingInputHolds 排在截屏探针之前：它置位的 WGC 取消标志是粘滞的，此后
// IsWgcCaptureRuntimeReady() 恒为 false，ScreenCaptureStatus 按启动态给 "unknown" 或 "denied"。
const captureStatusByStartup = (value, ctx) =>
  ctx.startupOk === undefined
    ? [UNKNOWN_STARTUP]
    : value === (ctx.startupOk ? "unknown" : "denied")
      ? []
      : [`应等于 ${ctx.startupOk ? '"unknown"' : '"denied"'}（WGC 取消标志已被前面的格置位）`];
// StartupError：启动成功返回 null，失败返回错误串（空串兜底为 "unknown startup failure"）。
const startupErrorByStartup = (value, ctx) =>
  ctx.startupOk === undefined
    ? [UNKNOWN_STARTUP]
    : ctx.startupOk
      ? value === null
        ? []
        : ["启动成功时应是 null"]
      : typeof value === "string" && value !== ""
        ? []
        : ["启动失败时应是非空的错误串"];

// 各表项的源码依据（packages/zcode-cua-helper/native/reverse/src/win/）：
//   app_launch_win.cc      ActivateApplication、ActivateApplicationByAumid
//   ax_win_module.cc       ApplicationInfo、ApplicationInfoByAumid、ListApplications、ListWindows、IsTrusted、
//                          ProbeAccessibility、ProbeAccessibilityStatus、IsInteractiveSession、StartupError、
//                          IsTargetElevated、CursorPoint、Displays、DpiAwarenessInfo、ProcessExecutablePath
//   ax_win_uia.cc          CaptureApp、ElementAtPoint、ReadElement、PerformAction、SetValue、SelectText、SetFocused
//   input_hook_win.cc      CancelInputHoldsForSession、CancelPendingInputHolds、ClickAtPoint、TypeTextGlobal、
//                          PressKeyGlobal、HoldKeyGlobal、HoldKeyGlobalAsync、KeyDownGlobal、KeyUpGlobal、MouseDown、
//                          MouseUp、MoveTo、Drag、ScrollAt、PreventActivation、ReenableActivation、IsFocusStealPrevented
//   screen_capture_win.cc  ApplicationIconPngAsync、CaptureWindowImage、CaptureMonitorPngAsync、
//                          CaptureWindowPngVerifiedAsync、IsScreenCaptureSupported、ScreenCaptureStatus、
//                          ScreenCaptureProbeWindows
//   clipboard_win.cc       ReadClipboardTextAsync、WriteClipboardTextAsync
// pid 42 与 999999999 的进程不存在：Windows 的 PID 都是 4 的倍数。
const cellExpectations = Object.freeze({
  // 启动失败态、非 number、没有该 pid 的顶层窗口 → false。
  activateApplication: same(5, FALSE),
  // 非 string、空串、激活失败（目录给的是不存在的 AUMID）→ null。
  activateApplicationByAumid: same(4, NULL),
  // 非 number、pid <= 0 同步返回 null；pid 999999999 的进程不存在，Promise 结算为 null。
  applicationIconPngAsync: same(4, NULL),
  // 门禁在前：未就绪一律 null；就绪时非 number 抛 TypeError，pid <= 0 返回 null。
  applicationInfo: [whenReady(TYPE_ERROR, NULL), whenReady(TYPE_ERROR, NULL), NULL],
  applicationInfoByAumid: [whenReady(TYPE_ERROR, NULL), whenReady(TYPE_ERROR, NULL), NULL],
  // 无门禁：无参或非字符串 → false；会话名首次登记 → true。
  cancelInputHoldsForSession: [FALSE, TRUE],
  // 无门禁：返回 ReleaseAllHeld()，此刻没有任何按住的键 → true。它置位的 cancel_all 与 WGC 取消标志都是粘滞的，
  // 影响排在后面的格（isScreenCaptureSupported、screenCaptureStatus、clickAtPoint 的末形态）。
  cancelPendingInputHolds: same(2, TRUE),
  // 门禁在前：未就绪一律 null；就绪时非 number 抛 TypeError，int32 pid <= 0 返回 null。
  captureApp: [whenReady(TYPE_ERROR, NULL), whenReady(TYPE_ERROR, NULL), NULL, NULL],
  // 无门禁：expectedBounds 不是合法的 [x,y,w,h]，Promise 结算为 {ok:false, error:"invalid_target"}。
  captureMonitorPngAsync: same(4, INVALID_TARGET),
  // 历史同步导出，一律返回 null。
  captureWindowImage: same(4, NULL),
  // 实参不足 3 个 → invalid_target。
  captureWindowPngVerifiedAsync: same(3, INVALID_TARGET),
  // 门禁 → false；实参不足或类型不符抛 TypeError；clicks < 1 → false；末形态的第 5 参是 number（被忽略），走到
  // PerformClick 时 cancel_all 已置位、注入被拒 → false。
  clickAtPoint: [...same(4, whenReady(TYPE_ERROR, FALSE)), FALSE, FALSE],
  // 可观测对象：取不到光标位置时返回 null，没有可比较的对象。
  cursorPoint: [returns(SHAPE_CHECKS.cursorPoint)],
  // 可观测对象：显示器列表至少 1 项，各项 id 是整数、bounds 是 4 个有限数字、main 是布尔、scale_factor 是有限的正数。
  displays: [nonEmpty(every(SHAPE_CHECKS.display))],
  dpiAwarenessInfo: [returns(READ_ONLY_TYPES.dpiAwarenessInfo)],
  // 门禁 → false；实参不足 5 个或类型不符抛 TypeError。
  drag: same(4, whenReady(TYPE_ERROR, FALSE)),
  // 门禁 → null；实参不是两个 number 抛 TypeError；[1,2] 取到元素或 AX 错误封套（可观测对象，不接受 null）。
  elementAtPoint: [...same(3, whenReady(TYPE_ERROR, NULL)), returns(SHAPE_CHECKS.element)],
  // 门禁 → false；不足 2 参或类型不符抛 TypeError；时长越界（-1）→ false。
  holdKeyGlobal: [...same(3, whenReady(TYPE_ERROR, FALSE)), FALSE],
  holdKeyGlobalAsync: same(3, whenReady(TYPE_ERROR, FALSE)),
  // 官方语义：恒为 false。
  isFocusStealPrevented: [FALSE],
  // 直返启动态缓存 g_startup_ok；这一格同时定义这一侧的启动态（sideContext）。
  isInteractiveSession: [returns(expectBoolean)],
  // WGC 取消标志已被前面的 cancelPendingInputHolds 置位 → false。
  isScreenCaptureSupported: [FALSE],
  // 非 number 或 pid <= 0 → false；pid 999999999 的进程不存在 → false。
  isTargetElevated: same(5, FALSE),
  // 三个健康探针格要求 UIA 就绪（见 requiresUia）；probeAccessibilityStatus 的 ok 同时定义这一侧的就绪状态（sideContext）。
  isTrusted: [returns(requiresUia(exactly(true, "true")))],
  keyDownGlobal: same(2, whenReady(TYPE_ERROR, FALSE)),
  keyUpGlobal: same(2, whenReady(TYPE_ERROR, FALSE)),
  // 可观测对象：未就绪时返回 null、桌面没有可见应用窗口时是空列表，都没有可比较的对象。
  listApplications: [nonEmpty(every(SHAPE_CHECKS.appEntry))],
  // 门禁 → null；非 number → 空数组（目录只给 "x" 这一种形态）。
  listWindows: [whenReady(EMPTY_ARRAY, NULL)],
  mouseDown: same(2, whenReady(TYPE_ERROR, FALSE)),
  mouseUp: same(2, whenReady(TYPE_ERROR, FALSE)),
  moveTo: same(4, whenReady(TYPE_ERROR, FALSE)),
  // 门禁 → api_disabled；实参不足或类型不符 → illegal_argument；ref 解析不到 → invalid_element。
  performAction: [
    ...same(3, whenReady(ILLEGAL_ARGUMENT, API_DISABLED)),
    whenReady(INVALID_ELEMENT, API_DISABLED),
  ],
  // 门禁 → false；非 string 抛 TypeError；空字符串解析不出按键 → false。
  pressKeyGlobal: [whenReady(TYPE_ERROR, FALSE), whenReady(TYPE_ERROR, FALSE), FALSE],
  preventActivation: [FALSE],
  probeAccessibility: [returns(requiresUia(exactly(true, "true")))],
  probeAccessibilityStatus: [returns(requiresUia(READ_ONLY_TYPES.probeAccessibilityStatus))],
  // 非 number → null；pid 42 的进程不存在 → null。
  processExecutablePath: same(2, NULL),
  // 不校验实参：{ok:true, text} 或 {ok:false, error}。
  readClipboardTextAsync: [returns(clipboardReadIssues)],
  // 门禁 → null；非 string 抛 TypeError。
  readElement: same(2, whenReady(TYPE_ERROR, NULL)),
  reenableActivation: [TRUE],
  // 可观测对象：抓窗列表至少 1 项，windowId 不重复。
  screenCaptureProbeWindows: [nonEmpty((v) => arrayShapeIssues(strictProbeWindow, v, "windowId"))],
  screenCaptureStatus: [returns(captureStatusByStartup)],
  // 门禁 → false；实参不足 4 个或类型不符抛 TypeError。
  scrollAt: same(4, whenReady(TYPE_ERROR, FALSE)),
  // 门禁 → api_disabled；实参不足或类型不符 → illegal_argument（在查 ref 之前）。
  selectText: same(5, whenReady(ILLEGAL_ARGUMENT, API_DISABLED)),
  setFocused: same(2, whenReady(ILLEGAL_ARGUMENT, API_DISABLED)),
  setValue: same(3, whenReady(ILLEGAL_ARGUMENT, API_DISABLED)),
  startupError: [returns(startupErrorByStartup)],
  // 门禁 → false；非 string 抛 TypeError；空文本发送数不等于总数 → false。
  typeTextGlobal: [whenReady(TYPE_ERROR, FALSE), whenReady(TYPE_ERROR, FALSE), FALSE],
  // 无门禁：实参不是恰好一个 string → TypeError。
  writeClipboardTextAsync: same(2, TYPE_ERROR),
});

// 期望表与目录的对齐情况（给用例核对；compareMatrixReports 开比较前据此把关）：
//   missing     目录里有、表里没有的导出；
//   misaligned  目录里的调用形态数与表里的期望数不相等的导出；
//   stale       表里有、目录里没有的导出。
// 目录加了调用形态而期望表没跟上时，新格不能带着「没有期望」去比：missing 与 misaligned 一律拒绝比较。
export function matrixExpectationGaps(catalog) {
  const gaps = { missing: [], misaligned: [], stale: [] };
  for (const [fn, forms] of Object.entries(catalog)) {
    const expectations = cellExpectations[fn];
    if (!Array.isArray(expectations)) gaps.missing.push(fn);
    else if (expectations.length !== forms.length) gaps.misaligned.push(fn);
  }
  for (const fn of Object.keys(cellExpectations)) {
    if (!Object.hasOwn(catalog, fn)) gaps.stale.push(fn);
  }
  return gaps;
}
function checkExpectations(catalog) {
  const { missing, misaligned } = matrixExpectationGaps(catalog);
  if (missing.length || misaligned.length) {
    throw suiteError(
      `第 18 步的逐格期望表与目录对不上：目录有而表没有的导出 ${missing.length} 个，调用形态数与期望数不相等的导出 ${misaligned.length} 个`,
    );
  }
}

// 一侧的启动态，取自同一份报告的两个健康探针格：probeAccessibilityStatus 的 ok（g_uia && g_startup_ok）与
// isInteractiveSession 的返回值（g_startup_ok）。取不到时相应字段是 undefined，依赖它的期望一律判不满足。
function sideContext(report) {
  const decoded = (fn) => {
    const cell = isObject(report[fn]) ? report[fn]['["x"]'] : undefined;
    if (!isObject(cell) || cell.thrown !== false) return undefined;
    const outcome = decodeCell(cell.value);
    return outcome.ok ? outcome.value : undefined;
  };
  const status = decoded("probeAccessibilityStatus");
  const session = decoded("isInteractiveSession");
  return {
    uiaReady: isObject(status) && typeof status.ok === "boolean" ? status.ok : undefined,
    startupOk: typeof session === "boolean" ? session : undefined,
  };
}

// 一侧一格相对期望表的问题。表外导出（用例里的合成名字）没有期望：只要求抛出时是 Error 对象。
function expectationProblems(fn, args, { thrown, value }, ctx = {}, catalog) {
  const expectations = cellExpectations[fn];
  if (expectations === undefined)
    return thrown && !(value instanceof Error)
      ? [`抛出的应是 Error 对象，实际 ${describeShape(value)}`]
      : [];
  const index = catalog?.[fn]?.indexOf(args) ?? -1;
  if (index < 0 || index >= expectations.length) return ["期望表里没有这一格"];
  const entry = expectations[index];
  const expected = typeof entry === "function" ? entry(ctx) : entry;
  if (expected.unknown) return [expected.unknown];
  if (expected.thrown) {
    if (!thrown) return [`这一格应抛出 ${expected.name}（实参形态不符），实际返回了值`];
    return value instanceof Error && value.name === expected.name
      ? []
      : [
          `抛出的应是 ${expected.name}，实际 ${
            value instanceof Error ? errorKind(value) : describeShape(value)
          }`,
        ];
  }
  if (thrown) return ["这一格应返回值，实际抛出了异常"];
  return expected.issues(value, ctx);
}

// 一格的判定：{ pass, detail }。两侧先比结果（抛出与否、抛出值或返回值整体），再各自对照期望表；detail 写两侧是否不等
//（字段路径与形状，不带原文）与哪一侧的期望不满足，通过时是空串。表外导出只比结果。
// options.catalog 是 readMatrixCatalog 的结果（期望表按目录的调用形态取）；options.contexts 是 [官方, 我方] 各自的启动态
//（sideContext 的结果，比较整份报告时给出；依赖启动态的期望在取不到时判不满足）。
export function judgeMatrixCell(fn, args, origCell, rebuiltCell, options = {}) {
  const { contexts = [], catalog } = options;
  const sides = [
    ["官方", origCell],
    ["我方", rebuiltCell],
  ];
  const problems = [];
  for (const [side, cell] of sides) {
    if (cell === undefined) problems.push(`${side}的报告里没有这一格`);
    else if (
      !isObject(cell) ||
      Object.keys(cell).sort().join() !== "thrown,value" ||
      typeof cell.thrown !== "boolean"
    )
      problems.push(`${side}的格结构不是 {thrown, value}`);
  }
  if (problems.length) return { pass: false, detail: problems.join("；") };
  const [orig, rebuilt] = [origCell, rebuiltCell];
  if (orig.thrown !== rebuilt.thrown) {
    return {
      pass: false,
      detail: `一侧抛出异常、另一侧返回了值（官方${orig.thrown ? "抛出" : "返回"}／我方${rebuilt.thrown ? "抛出" : "返回"}）`,
    };
  }
  const decoded = [orig, rebuilt].map((cell) => decodeCell(cell.value));
  decoded.forEach((outcome, index) => {
    if (!outcome.ok) problems.push(`${sides[index][0]}的编码无法解码（探针编码失败或报告被改动）`);
  });
  if (problems.length) return { pass: false, detail: problems.join("；") };
  const [a, b] = decoded.map((outcome) => outcome.value);
  // 抛出的值同样整体比较：两侧的 Error 文案不同也算不等，明细只给种类与文案长度。
  const differs = sameReturn(a, b)
    ? ""
    : describeDiff(a, b) || `官方 ${describeShape(a)}／我方 ${describeShape(b)}`;
  const detail = [differs ? `两侧不等：${differs}` : ""];
  decoded.forEach((outcome, index) => {
    const found = expectationProblems(
      fn,
      args,
      { thrown: orig.thrown, value: outcome.value },
      contexts[index],
      catalog,
    );
    if (found.length) detail.push(`${sides[index][0]}期望不满足：${found.join("；")}`);
  });
  const text = detail.filter(Boolean).join("；");
  return { pass: !text, detail: text };
}
export const compareMatrixCell = (fn, args, orig, rebuilt, options) =>
  judgeMatrixCell(fn, args, orig, rebuilt, options).pass;

// 报告顶层必须带 $encoding = parity-value-v1（探针写的），校验只有 requireEncoding 一处，两个入口都要过。
// 修复原因（2026-12-12，台账 114 第四轮返修，提交前的包内全量测试）：校验原先只在 readMatrixReport 里。第 18 步有两条
// 生产路径——本工具的 main（CI 直接跑），以及统一验收器（tools/verify-win-alignment.mjs 自己跑两遍探针、读落盘的
// JSON 后直接调 compareMatrixReports，不经过 main）——验收器那条路径绕过了校验：旧编码（JSON 文本格）的报告会被当成
// 普通字符串去比，$encoding 键本身还会被当成「未声明的导出」凭空多出 1 条结构差异。校验放进两条路径共用的比较入口才绕不过。
function requireEncoding(report, side) {
  if (report[ENCODING_KEY] !== REPORT_ENCODING) {
    throw suiteError(
      `${side}矩阵报告的编码不是 ${REPORT_ENCODING}：旧编码的报告只作存档，不能比较`,
    );
  }
}
const stripEncoding = (report) =>
  Object.fromEntries(Object.entries(report).filter(([key]) => key !== ENCODING_KEY));

// orig、rebuilt 是探针落盘报告的原样对象（顶层带 $encoding），catalog 是 readMatrixCatalog 的结果。
// 逐格明细只为归因服务：只给字段路径与形状（数字与布尔给原值，字符串只给长度；应用列表按 pid 对齐）。
export function compareMatrixReports(orig, rebuilt, catalog) {
  if (![orig, rebuilt].every(isObject)) throw suiteError("矩阵报告格式错误");
  for (const [side, report] of [
    ["官方", orig],
    ["我方", rebuilt],
  ]) {
    requireEncoding(report, side);
  }
  checkExpectations(catalog);
  [orig, rebuilt] = [orig, rebuilt].map(stripEncoding);
  const options = { contexts: [orig, rebuilt].map(sideContext), catalog };
  let cells = 0;
  let expected = 0;
  const diffs = [];
  for (const fn of new Set([
    ...Object.keys(catalog),
    ...Object.keys(orig),
    ...Object.keys(rebuilt),
  ])) {
    const declared = new Set(Object.hasOwn(catalog, fn) ? catalog[fn] : []);
    expected += declared.size;
    const forms = (r) => (isObject(r[fn]) ? Object.keys(r[fn]).filter((k) => k !== "missing") : []);
    const a = forms(orig);
    const b = forms(rebuilt);
    const observed = new Set([...a, ...b]);
    cells += observed.size;
    for (const args of new Set([...declared, ...observed])) {
      if (!declared.has(args) || !a.includes(args) || !b.includes(args)) {
        // 目录、两侧报告各自有没有这一格写清楚：缺格的一侧是报告没写，多出的一侧是报告多写。
        const has = (present) => (present ? "有" : "没有");
        diffs.push({
          fn,
          args,
          detail: `调用形态对不上：目录${has(declared.has(args))}、官方报告${has(a.includes(args))}、我方报告${has(b.includes(args))}`,
        });
        continue;
      }
      const judged = judgeMatrixCell(fn, args, orig[fn][args], rebuilt[fn][args], options);
      if (!judged.pass) diffs.push({ fn, args, detail: judged.detail });
    }
    if (!declared.size && !observed.size) diffs.push({ fn, args: "<未声明的导出>" });
    if (
      observed.size &&
      [orig, rebuilt].some((report) => Object.hasOwn(report[fn] ?? {}, "missing"))
    ) {
      diffs.push({ fn, args: "<报告同时包含 missing 和格值>" });
    }
  }
  return {
    cells,
    expected,
    diffs,
    exitCode: Number(!cells || cells !== expected || diffs.length > 0),
  };
}

// 读一份探针报告（JSON 文本）：不是对象、或没带 $encoding = parity-value-v1 就抛结论性报错。
// 旧编码（JSON 文本格）的报告没有这个键——只作存档。返回的报告原样带着标记，交给 compareMatrixReports 再校验一次并摘掉；
// main 在每一侧探针跑完后就过这道门：官方报告的编码不对时，我方那一遍探针不必再跑。
export function readMatrixReport(text, side) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    throw suiteError(`${side}矩阵报告不是合法的 JSON`);
  }
  if (!isObject(raw)) throw suiteError(`${side}矩阵报告不是对象`);
  requireEncoding(raw, side);
  return raw;
}

// main 导出只为用例：s1-parity-native-matrix-e2e 用合成 addon 驱动真实的「起探针 → 写报告 → 读取 → 逐格比较」。
// options／logError 的用法与第 17 步（parity-native.mjs）的 main 相同。
export async function main(options, logError = console.error) {
  try {
    return await run(options);
  } catch (error) {
    logError(`[parity-native-matrix] ${describeError(error)}`);
    return 1;
  }
}

async function run(options) {
  const paths = await resolveAddonPaths(import.meta.dirname, options);
  const probe = join(import.meta.dirname, "probe-matrix.mjs");
  const catalog = readMatrixCatalog(await readFile(probe, "utf8"));
  // 起探针之前先核对期望表与目录对齐：目录改了而表没跟上时不必白跑两遍探针。
  checkExpectations(catalog);
  const dir = await mkdtemp(join(tmpdir(), "cua-parity-matrix-"));
  try {
    const run = async (side) => {
      const out = join(dir, `${side}.json`);
      const { args, env } = workerLaunch(paths[side]);
      try {
        await runFile(process.execPath, [probe, ...args, out], {
          env,
          windowsHide: true,
          timeout: 120000,
        });
      } catch (error) {
        // 子进程的 stderr（Node 的报错栈，带模块路径）不转述：只报哪一侧失败与失败的种类。
        throw suiteError(`${side} addon 不可加载或矩阵探针失败（${describeError(error)}）`);
      }
      return readMatrixReport(await readFile(out, "utf8"), side);
    };
    const orig = await run("orig");
    const rebuilt = await run("rebuilt");
    const { cells, expected, diffs, exitCode } = compareMatrixReports(orig, rebuilt, catalog);
    for (const { fn, args, detail } of diffs)
      console.log(`DIFF ${fn}${args}${detail ? `  → ${detail}` : ""}`);
    console.log(
      `\n输入×输出矩阵（${exitCode ? "失败" : "通过"}） (${cells} 格, 目录 ${expected} 格, 结构差异 ${diffs.length})`,
    );
    return exitCode;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

if (import.meta.main) process.exitCode = await main();
