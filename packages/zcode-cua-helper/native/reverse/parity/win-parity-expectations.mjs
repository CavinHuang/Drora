// 行级类型期望与「等值＋形态」的判定、明细（2026-12-12，台账 114 第四轮返修，第四次独立复核第 4 条）。
// 第 17 步（parity-native.mjs）与第 18 步（parity-native-matrix.mjs）共用：每一行／格既要求两侧返回值相等
//（sameReturn），又要求两侧各自满足这一行／格的形态或期望值断言——两侧同错判 DIFF，不因为相等而放过。
// 条目形态（SHAPE_CHECKS／arrayShapeIssues）与整体比较（sameReturn）在 win-parity-isolated-results.mjs；
// 这里是两个工具都要用、那边没有的行级类型期望（布尔、null、固定取值集合、钉死的封套），逐条对照原生源码
//（packages/zcode-cua-helper/native/reverse/src/win/，下称 src/win/）。第 18 步的逐格期望表（哪个调用形态必须抛
// TypeError、哪个必须返回什么）在 parity-native-matrix.mjs 的 cellExpectations，钉值与类型期望从这里取。
// 断言函数一律 (value) => string[]，空数组表示满足；问题字符串只写字段路径、类型与形状——期望值是布尔或
// 固定字面量时给原值，其余用 describeShape（字符串只给长度，不复述原文：返回值里的字符串可能带着窗口标题、
// 可执行路径与剪贴板内容）。
import {
  describeDiff,
  describeShape,
  errorKind,
  sameReturn,
} from "./win-parity-isolated-results.mjs";

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const one = (holds, problem) => (holds ? [] : [problem]);

// 钉死的返回值：布尔、null、空数组，或值都是原始值的普通对象（错误码封套）。对象按键名排序后比较、不看键序
//（键序由两侧相等比较负责）；多出键、值为 undefined 都不等。写不成 JSON 的值（BigInt、循环引用）直接判不等。
// label 写期望值本身（只含布尔、null 与源码里的固定字面量），可以进日志。
export const exactly = (expected, label) => {
  const shape = (value) => {
    try {
      return JSON.stringify(
        value !== null && typeof value === "object"
          ? Array.isArray(value)
            ? value
            : Object.keys(value)
                .sort()
                .map((key) => [key, value[key]])
          : value,
      );
    } catch {
      return Symbol("不可比较");
    }
  };
  return (value) => {
    const sameKind =
      expected === null
        ? value === null
        : typeof expected === "object"
          ? Array.isArray(expected)
            ? Array.isArray(value)
            : isObject(value) && Object.getPrototypeOf(value) === Object.prototype
          : typeof value === typeof expected;
    return sameKind && shape(value) === shape(expected)
      ? []
      : [`应等于 ${label}，实际 ${describeShape(value)}`];
  };
};

// 「期望文案 + 判定」组成一个断言函数；不满足时的问题字符串带上实际的形状。
export const typed = (expectation, holds) => (value) =>
  holds(value) ? [] : [`${expectation}，实际 ${describeShape(value)}`];
export const expectBoolean = typed("应是布尔", (value) => typeof value === "boolean");
// 恒定的布尔返回值（isFocusStealPrevented、preventActivation 一类：源码里固定返回同一个值）。
export const expectFalse = typed("应是 false", (value) => value === false);
export const expectTrue = typed("应是 true", (value) => value === true);
export const expectNull = typed("应是 null", (value) => value === null);
export const expectStringOrNull = typed(
  "应是字符串或 null",
  (value) => value === null || typeof value === "string",
);
const oneOf = (words) => typed(`应是 ${words.join("／")} 之一`, (value) => words.includes(value));

// screenCaptureStatus（src/win/screen_capture_win.cc 的 ScreenCaptureStatus）：就绪 "granted"，否则
// g_startup_ok ? "unknown" : "denied"——取值集合是源码里固定的三个字面量。
export const screenCaptureStatusIssues = oneOf(["granted", "unknown", "denied"]);

// probeAccessibilityStatus（src/win/ax_win_module.cc 的 ProbeAccessibilityStatus）：
// {ok: 布尔, axError: ok ? null : "api_disabled"}，ok 与 axError 按源码配对。
export function probeStatusIssues(value) {
  if (!isObject(value)) return [`应是普通对象，实际 ${describeShape(value)}`];
  if (typeof value.ok !== "boolean") return ["ok 应是布尔"];
  return value.ok
    ? one(value.axError === null, "ok 为 true 时 axError 应是 null")
    : one(value.axError === "api_disabled", "ok 为 false 时 axError 应是 api_disabled");
}

// dpiAwarenessInfo（src/win/ax_win_module.cc 的 DpiAwarenessInfo）：awareness 是 DPI_AWARENESS 枚举值
//（ax_win_state.cc 的 g_dpi_awareness，atomic<int>，初值 -1），断言整数；per_monitor_v2 是布尔；scope 的取值
// 集合来自 ax_win_state.cc 的 InitModule（"none"／"thread"／"process"）。
export function dpiAwarenessIssues(value) {
  if (!isObject(value)) return [`应是普通对象，实际 ${describeShape(value)}`];
  return [
    ...one(Number.isSafeInteger(value.awareness), "awareness 应是整数"),
    ...one(typeof value.per_monitor_v2 === "boolean", "per_monitor_v2 应是布尔"),
    ...one(
      ["none", "thread", "process"].includes(value.scope),
      "scope 应是 none／thread／process 之一",
    ),
  ];
}

// AX 失败封套的期望值（src/win/ax_win_state.cc 的 AxErrorResult：{ok:false, axError}，只有这两个键）。实参形态
// 合法而引用解析不到时，performAction／selectText／setValue／setFocused 都给 invalid_element（src/win/ax_win_uia.cc：
// ResolveElementByRefString 查不到缓存）。axError 是源码里的固定字面量。
// 修复原因（2026-12-12，台账 114 第四轮返修，提交前自查）：此前只要求「ok 是 false、带非空的 axError」——两侧都
// 返回 illegal_argument（实参校验不过的错误码）也能过门。
export const axErrorIs = (axError) =>
  exactly({ ok: false, axError }, `AX 失败封套 {ok:false, axError:"${axError}"}`);

// 参数校验行的期望（第 17 步的 validation 行）：outcome 是 {thrown, name?, message?}。目录里的实参形态都不合法，
// 源码在实参校验处一律抛 TypeError（实参不足或类型不符；逐个导出的依据见 src/win 各导出的开头几行）。未抛出、
// 抛出的不是 TypeError 都不满足；错误种类只认白名单里的名字，文案不进问题字符串。
// 修复原因（2026-12-12，台账 114 第四轮返修，提交前自查）：这些行此前只要求两侧结果相等——该抛 TypeError 的调用
// 两侧都返回 false 也能 MATCH。
export function typeErrorOutcomeIssues(outcome) {
  if (!outcome || typeof outcome !== "object" || outcome.thrown !== true)
    return ["应抛出 TypeError（实参形态不符），实际返回了值"];
  return outcome.name === "TypeError"
    ? []
    : [`抛出的应是 TypeError，实际 ${errorKind({ name: outcome.name })}`];
}

// 剪贴板封套（src/win/clipboard_win.cc 的 BuildReadResult／BuildWriteResult）：
//   读：{ok:true, text: 字符串} 或 {ok:false, error: 非空字符串}；写：{ok:true} 或 {ok:false, error: 非空字符串}。
// 成功不设 error、失败不设 text；键集合就是这几种，多一个键就不是源码里的形态。
function clipboardIssues(value, reads) {
  if (!isObject(value)) return [`应是普通对象，实际 ${describeShape(value)}`];
  const keysOf = (v) =>
    Object.keys(v)
      .filter((key) => key !== "ok")
      .sort()
      .join();
  if (value.ok === true)
    return one(
      keysOf(value) === (reads ? "text" : ""),
      reads ? "成功时键集合应是 ok、text" : "成功时键集合应只有 ok",
    );
  if (value.ok === false)
    return one(
      keysOf(value) === "error" && typeof value.error === "string" && value.error.length > 0,
      "失败时键集合应是 ok、error，error 应是非空字符串",
    );
  return ["ok 应是布尔"];
}
export const clipboardReadIssues = (value) => clipboardIssues(value, true);
export const clipboardWriteIssues = (value) => clipboardIssues(value, false);

// 只读导出的行级类型期望，按键取用（第 17 步逐行从这里取；第 18 步的逐格期望表也取这里的一部分）。processExecutablePath
// 不在表里：它的期望随实参形态而变（实参不是 number 时源码返回 null），由两个工具各自给。
export const READ_ONLY_TYPES = Object.freeze({
  isTrusted: expectBoolean,
  probeAccessibility: expectBoolean,
  probeAccessibilityStatus: probeStatusIssues,
  isInteractiveSession: expectBoolean,
  isScreenCaptureSupported: expectBoolean,
  screenCaptureStatus: screenCaptureStatusIssues,
  dpiAwarenessInfo: dpiAwarenessIssues,
  startupError: expectStringOrNull,
  // isFocusStealPrevented（src/win/input_hook_win.cc）：读 g_prevent_activation 后丢弃，固定返回 false。
  isFocusStealPrevented: expectFalse,
  cancelPendingInputHolds: expectBoolean,
});

// 「等值＋形态」一行的明细：要能看出是「两侧不等」还是「哪一侧的形态不满足、缺哪个字段」；全部满足时返回空串。
// kind 是行内断言的种类词（「形态」或「期望」），只进前缀。
export function issuesDetail(orig, rebuilt, issuesOf, kind = "形态") {
  const parts = [];
  if (!sameReturn(orig, rebuilt)) parts.push(`两侧不等：${describeDiff(orig, rebuilt)}`);
  const origIssues = issuesOf(orig);
  const restIssues = issuesOf(rebuilt);
  if (origIssues.length) parts.push(`官方${kind}不满足：${origIssues.join("；")}`);
  if (restIssues.length) parts.push(`我方${kind}不满足：${restIssues.join("；")}`);
  return parts.join("；");
}
