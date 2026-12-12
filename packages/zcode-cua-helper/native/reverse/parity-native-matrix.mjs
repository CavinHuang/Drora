// 两侧分别运行 probe-matrix.mjs，按其调用目录逐格核对：每一格比的是两侧返回值本身（归一后整体序列化、逐字相等），
// 少数只给非法实参的导出另有期望值断言。
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { promisify } from "node:util";
import {
  describeAppListDiff,
  describeDiff,
  describeError,
  describeShape,
  isAppEntry,
  resolveAddonPaths,
  sameReturn,
  suiteError,
  workerLaunch,
} from "./parity/win-parity-isolated-results.mjs";

const runFile = promisify(execFile);
const object = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const keys = (v) => Object.keys(v).sort();
const textOrNull = (v) => v === null || typeof v === "string";
const rect = (v) =>
  Array.isArray(v) && v.length === 4 && v.every(Number.isFinite) && v[2] >= 0 && v[3] >= 0;
const element = (v) =>
  object(v) &&
  /^(rt|ptr):\d+:.+:generation:\d+$/.test(v.ref ?? "") &&
  typeof v.role === "string" &&
  rect(v.bounds) &&
  typeof v.enabled === "boolean" &&
  typeof v.focused === "boolean" &&
  typeof v.editable === "boolean" &&
  Array.isArray(v.actions) &&
  v.actions.every((action) => typeof action === "string") &&
  textOrNull(v.title) &&
  textOrNull(v.value);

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

// 期望值断言：目录里这些导出只给非法、缺省或类型错误的实参，官方与我方的返回值不但要相等，还要是这里钉住的值或形态。
// 比相等更严，2026-12-12 第三轮返修（台账 114）之后保留；其余格只要求两侧返回值逐字相等。
const AX_ERROR_CODES = ["invalid_target", "ax_unavailable"];
const probeWindow = (v) =>
  object(v) &&
  Number.isSafeInteger(v.windowId) &&
  v.windowId > 0 &&
  Number.isSafeInteger(v.ownerPid) &&
  v.ownerPid > 0 &&
  ["x", "y", "width", "height"].every((key) => Number.isFinite(v.bounds?.[key])) &&
  v.bounds.width > 0 &&
  v.bounds.height > 0 &&
  [0, 1].includes(v.layer) &&
  v.onScreen === true &&
  typeof v.acceptsLeftMouseDown === "boolean" &&
  typeof v.ownerActive === "boolean" &&
  textOrNull(v.ownerBundleId) &&
  textOrNull(v.title) &&
  v.ownerName === v.title;
const expectedValues = {
  // 会话没有可用桌面时两侧都是 null：没有可观测对象，不记成通过或跳过。
  cursorPoint: (v) => object(v) && Number.isFinite(v.x) && Number.isFinite(v.y),
  // 目录仅传非数字 PID。
  listWindows: (v) => v === null || (Array.isArray(v) && v.length === 0),
  // 非交互会话的启动态门禁：null。
  listApplications: (v) => v === null || (Array.isArray(v) && v.every(isAppEntry)),
  screenCaptureProbeWindows: (v) => Array.isArray(v) && v.every(probeWindow),
  readClipboardTextAsync: (v) =>
    object(v) &&
    (v.ok === true
      ? keys(v).join() === "ok,text" && typeof v.text === "string"
      : v.ok === false &&
        keys(v).join() === "error,ok" &&
        typeof v.error === "string" &&
        v.error !== ""),
  elementAtPoint: (v) =>
    v === null || (v?.axError ? AX_ERROR_CODES.includes(v.axError) : element(v)),
  activateApplicationByAumid: (v) => v === null,
  activateApplication: (v) => v === false,
  applicationIconPngAsync: (v) => v === null,
  captureApp: (v) => v === null,
  isTargetElevated: (v) => v === false,
};

// 探针把返回值写成 JSON 文本；undefined 写成 "undefined"、顶层 Buffer 写成 "Buffer(n)"，这两类不是合法 JSON。
// 修复原因（2026-12-12，台账 114 第三轮返修，提交前自查）：这两类原先都按原样比，顶层 Buffer 字节数相同就过门，
// 内容不同判不出来。现在只有 undefined 按原样比；Buffer 只记了字节数、内容无从比较，一律判不过
//（批次 r117 留档的 60 份原始探针报告里没有一格返回 Buffer；真出现了就把探针格式补上，不是放行）。
const BUFFER_BYTES_ONLY = /^Buffer\(\d+\)$/;
const parseValue = (text) => {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, text };
  }
};

export function compareMatrixCell(fn, orig, rebuilt) {
  if (![orig, rebuilt].every(object) || orig.thrown !== rebuilt.thrown) return false;
  if (orig.thrown === true) {
    return (
      typeof orig.name === "string" && typeof orig.message === "string" && sameReturn(orig, rebuilt)
    );
  }
  if (
    orig.thrown !== false ||
    keys(orig).join() !== "thrown,value" ||
    keys(rebuilt).join() !== "thrown,value" ||
    typeof orig.value !== "string" ||
    typeof rebuilt.value !== "string"
  )
    return false;
  const a = parseValue(orig.value);
  const b = parseValue(rebuilt.value);
  if (a.ok !== b.ok) return false;
  // 不是 JSON 的返回值：只有 undefined 按原样比；Buffer(n) 与其它写不成 JSON 的文本判不过。带期望值断言的导出两种都不接受。
  if (!a.ok) return a.text === b.text && a.text === "undefined" && expectedValues[fn] === undefined;
  // 返回值整体比较（2026-12-12，台账 114 第三轮返修）：此前光标有 ±80 像素容差、应用列表只比 pid／bundle_id／aumid
  // 与键名（appProjection）、抓窗探针只比 4 个字段并容忍 1 个对称瞬态差（compareWindowLists）——window_id、active、
  // name、标题、ownerActive、边界取值与官方不同都能过门。现在只归一元素 ref 的 generation 计数与 ptr 地址。
  if (!sameReturn(a.value, b.value)) return false;
  const expect = expectedValues[fn];
  return expect === undefined || (expect(a.value) && expect(b.value));
}

// DIFF 行的明细，只为归因服务，不参与判定：只给字段路径与形状（应用列表按 pid 给「仅官方」「仅我方」与字段不同的条目）。
// 修复原因（2026-12-12，台账 114 返修）：原先只打印「DIFF <导出><实参>」，会话没有可用桌面时两侧 cursorPoint
// 都是 null 这类环境问题，看上去和 addon 不一致是同一种红。
// 第二轮返修（第二次独立复核查出）：明细原先复述原值的前 160 个字符，会把剪贴板文本、元素值、窗口标题、可执行路径
// 写进 CI 日志。应用列表里有不是应用条目的元素（如 [null]）时明细写明哪一侧有几项，不抛异常遮住原差异与汇总。
function cellDiffDetail(fn, orig, rebuilt) {
  if (![orig, rebuilt].every((cell) => object(cell) && typeof cell.value === "string")) return "";
  const a = parseValue(orig.value);
  const b = parseValue(rebuilt.value);
  if (a.ok !== b.ok) return `官方 ${a.ok ? "JSON" : a.text}／我方 ${b.ok ? "JSON" : b.text}`;
  if (!a.ok) {
    if (a.text !== b.text) return `官方 ${a.text}／我方 ${b.text}`;
    return BUFFER_BYTES_ONLY.test(a.text)
      ? "探针只记了 Buffer 的字节数，内容无从比较，判不过"
      : "两侧返回值相同，但不满足这一格的期望值断言";
  }
  if (sameReturn(a.value, b.value)) return "两侧返回值相同，但不满足这一格的期望值断言";
  if (fn === "listApplications") return describeAppListDiff(a.value, b.value);
  return (
    describeDiff(a.value, b.value) ||
    `官方 ${describeShape(a.value)}／我方 ${describeShape(b.value)}`
  );
}

export function compareMatrixReports(orig, rebuilt, catalog) {
  if (![orig, rebuilt].every(object)) throw suiteError("矩阵报告格式错误");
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
    const forms = (r) => (object(r[fn]) ? keys(r[fn]).filter((k) => k !== "missing") : []);
    const a = forms(orig);
    const b = forms(rebuilt);
    const observed = new Set([...a, ...b]);
    cells += observed.size;
    for (const args of new Set([...declared, ...observed])) {
      if (
        !declared.has(args) ||
        !a.includes(args) ||
        !b.includes(args) ||
        !compareMatrixCell(fn, orig[fn]?.[args], rebuilt[fn]?.[args])
      )
        diffs.push({
          fn,
          args,
          detail: cellDiffDetail(fn, orig[fn]?.[args], rebuilt[fn]?.[args]),
        });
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

async function main() {
  const paths = await resolveAddonPaths(import.meta.dirname);
  const probe = join(import.meta.dirname, "probe-matrix.mjs");
  const catalog = readMatrixCatalog(await readFile(probe, "utf8"));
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
        throw suiteError(
          `${side} addon 不可加载或矩阵探针失败（${error.code ?? error.signal ?? error.name}）`,
        );
      }
      return JSON.parse(await readFile(out, "utf8"));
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

if (import.meta.main) {
  try {
    process.exitCode = await main();
  } catch (error) {
    console.error(`[parity-native-matrix] ${describeError(error)}`);
    process.exitCode = 1;
  }
}
