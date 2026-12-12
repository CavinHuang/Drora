import { stat } from "node:fs/promises";
import { resolve } from "node:path";
import process from "node:process";

export async function resolveAddonPaths(
  root,
  { platform = process.platform, arch = process.arch, env = process.env } = {},
) {
  if (platform !== "win32") throw suiteError(`平台不支持：需要 Windows（当前 ${platform}）`);
  const official =
    env.AX_NATIVE_ORIG ?? (arch === "x64" && resolve(root, "baseline/official-4.2.0-win-x64.node"));
  const entries = [
    ["官方参照物", official ?? ""],
    [
      "重编译 addon",
      env.AX_NATIVE_REBUILT ?? resolve(root, "out", arch, "Release/ax_native_win.node"),
    ],
  ];
  // 按条目顺序逐个探测（2026-12-12，台账 114 第三轮返修）：原先两个条目并发探测，都缺失时入口报出的是先落定的那一条，
  // 报哪一条随竞争时序变化；顺序探测时始终先报官方参照物。
  const files = [];
  for (const [label, candidate] of entries) {
    const path = candidate && resolve(candidate);
    const info = path && (await stat(path, { bigint: true }).catch(() => null));
    if (!info || !info.isFile())
      // 路径不写进异常消息：入口会把它原样打进日志。默认路径是固定的，显式路径由调用方自己给出。
      throw suiteError(
        `${label}缺失：${candidate ? "显式指定或按默认规则推导的路径上没有可读的文件" : "请设置 AX_NATIVE_ORIG"}`,
      );
    files.push({ path, info });
  }
  const [orig, rebuilt] = files;
  if (orig.info.dev === rebuilt.info.dev && orig.info.ino === rebuilt.info.ino) {
    throw suiteError("官方参照物与重编译 addon 指向同一份文件");
  }
  return { orig: orig.path, rebuilt: rebuilt.path };
}

export function workerLaunch(addonPath, env = process.env) {
  // Windows 环境变量不区分大小写，也不能继承带预加载参数的 NODE_OPTIONS。
  const addonEnv = /^(?:AX_NATIVE_(?:ORIG|REBUILT)|(?:ZCODE|DRORA)_CUA_.*ADDON.*|NODE_OPTIONS)$/i;
  return {
    args: [addonPath],
    env: Object.fromEntries(Object.entries(env).filter(([key]) => !addonEnv.test(key))),
  };
}

// 工具自己的结论性报错：文案由工具写成，不含路径与用户数据，入口原样打印（describeError）。
export class SuiteError extends Error {
  name = "SuiteError";
}
export const suiteError = (message) => new SuiteError(message);

// 入口打印异常：工具自己的结论性报错原样打印；其它异常（addon 抛出的、worker 的、意外的）只给种类与文案长度——
// 它们的文案可能带着模块路径、报告原文或界面内容。本地排查时设 CUA_PARITY_LOG_RAW_ERROR=1 打印原文，CI 不设。
const RAW_ERROR = "CUA_PARITY_LOG_RAW_ERROR";
export function describeError(error, env = process.env) {
  const message = String(error?.message ?? error);
  if (error?.name === "SuiteError" || env[RAW_ERROR] === "1") return message;
  return `${error?.name ?? "Error"}（文案 字符串(${message.length})，不进日志；本地排查可设 ${RAW_ERROR}=1）`;
}

export function expectedBoolean(orig, rebuilt, expected) {
  return typeof expected === "boolean" && orig === expected && rebuilt === expected;
}

// CI runner 自身的辅助进程会在两次枚举之间进出（W6 2026-11-15，CI run 43685502935：orig 与 rest 两次枚举之间，
// hosted-compute-agent 恰好在一侧消失）。能力套件与输入×输出矩阵共用这一条模式，但两步都只拿它给差异明细里的 PID
// 加「runner 进程」标注，不参与判定（2026-12-12，台账 114 第三轮返修：此前的 W6 单侧豁免与摘条目再比都会放过
// 稳定漏枚举）。按应用条目的可执行路径匹配。
export const CI_RUNNER_NOISE_PATTERN =
  /github[\\/]hostedcomputeagent|github-actions|[\\/]runneradmin[\\/]|[\\/]actions-runner[\\/]|runner\.(worker|service|listener)\.exe/i;

// 夹具检查的三种结局：两侧都有夹具就比较；两侧都没有记 SKIP（覆盖缺口，严格模式下非零退出）；只有一侧没有判 DIFF。
// 只缺一侧不是「夹具不可得」而是两侧行为不一致——桌面是两侧共用的，同一时刻同一坐标一侧取到元素、另一侧取不到，
// 或者一侧枚举得到窗口而另一侧枚举不到。
// 修复原因（2026-12-12，台账 114 返修，第一次独立复核查出）：此前任一侧缺夹具都记 SKIP，而 CI 的能力套件按默认模式
// 运行、SKIP 不计退出码——官方在同一坐标取到元素、我方返回 null 或 axError 时，4 条元素对齐检查全部记 SKIP，作业照样
// 退出 0。改写成显式 SKIP 之前的旧入口（if (ea && eb) 之外的键集合比较）对这种情形是判红的。
// describe（可选）：两侧都有夹具而比较不成立时的明细。
export function fixtureChecks(orig, rebuilt, checks, describe) {
  const missing = [orig == null && "官方", rebuilt == null && "我方"].filter(Boolean);
  return Object.entries(checks).map(([name, compare]) => {
    if (!missing.length)
      return compare(orig, rebuilt)
        ? { name, status: "MATCH" }
        : { name, status: "DIFF", detail: describe?.(orig, rebuilt) };
    return missing.length === 2
      ? { name, status: "SKIP", detail: "官方 / 我方 夹具不可得" }
      : { name, status: "DIFF", detail: `只有${missing[0]}一侧夹具不可得（两侧行为不一致）` };
  });
}

// elementAtPoint 这类「可能取不到」的返回值的四种结局。axError 键按有没有这个自有属性判，不看真值。
export function elementOutcomeKind(value) {
  if (value === null) return "null";
  if (value === undefined) return "undefined";
  return typeof value === "object" && Object.hasOwn(value, "axError") ? "axError" : "element";
}

// 「结果种类」一行：先比结局种类；错误封套与空值整体比较，元素交给后面的夹具行比。
// 修复原因（2026-12-12，台账 114 第二轮返修，第二次独立复核查出）：上一轮的「结果种类」按真值取 axError、再把错误码
// 转成字符串比较——官方 {ok:false, axError:'invalid_target'} 对我方 {axError:'invalid_target'}（缺 ok）、字符串错误码对
// 数组错误码、ok:false 对 ok:true、null 对 undefined，都判成同一种结局，随后 4 条夹具行记 SKIP，默认门禁放行。
export function sameElementOutcome(orig, rebuilt) {
  const kind = elementOutcomeKind(orig);
  if (kind !== elementOutcomeKind(rebuilt)) return false;
  return kind === "element" || sameReturn(orig, rebuilt);
}

// —— 整体比较（能力套件与输入×输出矩阵共用，2026-12-12，台账 114 第三轮返修）——
// 每次调用比的是官方与我方的返回值本身：归一之后按同一套规则整体序列化，逐字相等才算相等。此前的做法是比投影
//（键集合、pid:bundle_id 集合、字段子集）加动态值容差（光标 ±80 像素、缩放 0.01、单侧豁免），官方与我方返回值不同时
// 照样能过门。只量不改的批次 r117 在三种宿主上取到的两侧原始返回值逐字节相同（键序也相同），所以这里不留容差。

// 只归一元素 ref 的 generation 计数与 ptr 地址，其余原样；返回新值，不改入参。
// ref 的格式（src/win/ax_win_uia.cc 的 ElementHostKey／ElementToJs）："rt:<属主进程 pid>:<运行时 ID>:generation:<n>"，
// GetRuntimeId 失败时降级为 "ptr:<属主进程 pid>:<指针>:generation:<n>"。pid 是元素属主进程的，两侧看同一个桌面时相同，不归一。
// 修复原因（2026-12-12，台账 114 第三轮返修，提交前自查）：第一版的指针正则是贪婪的（^(ptr:\d+:).*），会把指针之后的
// 整段都抹掉，ref 在指针之后还有别的段时也判相等；现在只归一指针那一段。
// 只重建数组与普通对象（原型是 Object.prototype 或 null）；Buffer、类型化数组、Date、Map 等原样交给整体序列化。
const REF_PTR_ADDRESS = /^(ptr:\d+:)[^:]+/;
const REF_GENERATION = /:generation:\d+$/;
const isPlainObject = (value) => {
  if (value === null || typeof value !== "object") return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};
export function normalizeRefs(value) {
  if (Array.isArray(value)) return value.map(normalizeRefs);
  if (!isPlainObject(value)) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      key === "ref" && typeof item === "string"
        ? item.replace(REF_GENERATION, ":generation:<n>").replace(REF_PTR_ADDRESS, "$1<ptr>")
        : normalizeRefs(item),
    ]),
  );
}

// 整体序列化：键按出现顺序（键序算差）；undefined 与缺键、-0 与 0、NaN 与 null、数组里的空位各自分开；Buffer、类型化数组、
// DataView、ArrayBuffer 按类型名与每一个字节；Date 按时间值；Map、Set 按条目与顺序；RegExp 按来源与标志；Error 按种类、
// 文案与自有可枚举属性；其余对象按自有可枚举属性（取值器不执行，不可枚举属性与 Symbol 键不参与）。
// 修复原因（2026-12-12，台账 114 第三轮返修，提交前自查）：第一版只按普通对象遍历键，Buffer 只写字节数，Date、Map、Set、
// RegExp、ArrayBuffer、DataView 一律写成 {}——互相之间以及与空对象都判相等。能力套件的 worker 通道是结构化克隆
//（serialization: "advanced"），这些类型都会带类型送达（2026-12-12 实测），不是到不了的比较路径。
export function canonical(value) {
  if (value === undefined) return "undefined";
  if (value === null) return "null";
  const type = typeof value;
  if (type === "number") return Object.is(value, -0) ? "-0" : String(value);
  if (type === "boolean") return String(value);
  if (type === "bigint") return `${value}n`;
  if (type === "string") return JSON.stringify(value);
  if (type !== "object") return `<${type}>`;
  const tag = (name, body) => `<${name}:${body}>`;
  const bytes = (buffer, offset = 0, length = buffer.byteLength) =>
    Array.from(new Uint8Array(buffer, offset, length)).join(",");
  const own = (item) =>
    Object.keys(item)
      .map((key) => `${JSON.stringify(key)}:${canonical(item[key])}`)
      .join(",");
  if (Array.isArray(value)) {
    const items = [];
    for (let index = 0; index < value.length; index += 1)
      items.push(Object.hasOwn(value, index) ? canonical(value[index]) : "<hole>");
    return `[${items.join(",")}]`;
  }
  if (ArrayBuffer.isView(value))
    return tag(
      value.constructor?.name ?? "View",
      bytes(value.buffer, value.byteOffset, value.byteLength),
    );
  if (value instanceof ArrayBuffer || value instanceof SharedArrayBuffer)
    return tag("ArrayBuffer", bytes(value));
  if (value instanceof Date) return tag("Date", String(value.getTime()));
  if (value instanceof Map) {
    const entries = [];
    value.forEach((item, key) => entries.push(`${canonical(key)}=${canonical(item)}`));
    return tag("Map", entries.join(";"));
  }
  if (value instanceof Set) return tag("Set", [...value].map(canonical).join(";"));
  if (value instanceof RegExp)
    return tag("RegExp", `${JSON.stringify(value.source)}/${value.flags}`);
  if (value instanceof Error)
    return tag(`Error:${JSON.stringify([value.name, value.message])}`, own(value));
  return `{${own(value)}}`;
}

const signature = (value) => canonical(normalizeRefs(value));
export function sameReturn(orig, rebuilt) {
  return signature(orig) === signature(rebuilt);
}

// —— 差异明细：只给字段路径与形状 ——
// 数字与布尔给原值（PID、坐标、边界、条数）；字符串只给长度；只有 error／axError 键下形如错误码的值给原值
//（原生源码里的错误码都是小写字母、数字、下划线的字面量，不超过 48 个字符）。残留：畸形返回把一个这种形态的字符串
// 放进这两个键时，它会原样进日志。
// 修复原因（2026-12-12，台账 114 第二轮返修，第二次独立复核查出）：矩阵的 DIFF 明细原先复述原值的前 160 个字符，
// 第 17 步的 listApplications 异常把两侧应用结果整个序列化——会把真实剪贴板内容和界面内容写进 CI 日志。
const CODE_KEYS = new Set(["axError", "error"]);
const ERROR_CODE_SHAPE = /^[a-z][a-z0-9_]{0,47}$/;
const text = (key, value) =>
  key !== undefined && CODE_KEYS.has(key) && ERROR_CODE_SHAPE.test(value)
    ? value
    : `字符串(${value.length})`;
const atom = (key, value) => {
  if (value === null || value === undefined) return String(value);
  if (typeof value === "object")
    return Array.isArray(value) ? `数组(${value.length} 项)` : `对象(${Object.keys(value).length} 键)`;
  return typeof value === "string" ? text(key, value) : String(value);
};
const clip = (list) =>
  `[${(list.length > 5 ? [...list.slice(0, 5), `…共 ${list.length} 项`] : list).join(", ")}]`;
const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const keyedBy = (rows, key) =>
  Array.isArray(rows) &&
  rows.length > 0 &&
  rows.every((row) => isObject(row) && Number.isSafeInteger(row[key]));
const differingFields = (x, y) =>
  [...new Set([...Object.keys(x), ...Object.keys(y)])].filter(
    (name) => signature(x[name]) !== signature(y[name]),
  );

// 逐字段找差异，最多列 limit 处，其余只报总数。返回 undefined 表示没有差异。
function valueDiffs(a, b, limit) {
  const listed = [];
  let total = 0;
  const note = (where, detail) => {
    total += 1;
    if (listed.length < limit) listed.push(where ? `${where}（${detail}）` : detail);
  };
  const differs = (where, name, x, y) => {
    if (x === y) return;
    const xo = x !== null && typeof x === "object";
    const yo = y !== null && typeof y === "object";
    if (!xo || !yo || Array.isArray(x) !== Array.isArray(y)) {
      if (!(typeof x === "number" && typeof y === "number" && Object.is(x, y)))
        note(where, `官方 ${atom(name, x)}／我方 ${atom(name, y)}`);
      return;
    }
    if (Array.isArray(x)) {
      if (x.length !== y.length) note(where, `条数：官方 ${x.length}／我方 ${y.length}`);
      for (let i = 0; i < Math.max(x.length, y.length); i += 1)
        differs(`${where}[${i}]`, undefined, x[i], y[i]);
      return;
    }
    const xk = Object.keys(x);
    const yk = Object.keys(y);
    if (xk.length === yk.length && [...xk].sort().join() === [...yk].sort().join() && xk.join() !== yk.join())
      note(where, `键序：官方 [${xk.join(", ")}]／我方 [${yk.join(", ")}]`);
    for (const key of new Set([...xk, ...yk])) {
      const sub = where ? `${where}.${key}` : key;
      if (!Object.hasOwn(x, key) || !Object.hasOwn(y, key))
        note(sub, `仅${Object.hasOwn(x, key) ? "官方" : "我方"}有这个键`);
      else differs(sub, key, x[key], y[key]);
    }
  };
  differs("", undefined, a, b);
  if (!total) return undefined;
  return `差异 ${total} 处：${listed.join("、")}${total > listed.length ? "（其余从略）" : ""}`;
}

// 应用条目的形态（矩阵的期望值断言与明细共用）。
export const isAppEntry = (v) =>
  isObject(v) &&
  Number.isSafeInteger(v.pid) &&
  v.pid > 0 &&
  Number.isSafeInteger(v.window_id) &&
  v.window_id > 0 &&
  typeof v.active === "boolean" &&
  ["bundle_id", "name", "aumid"].every((k) => v[k] === null || typeof v[k] === "string");

// 应用列表的差异明细：按 pid 对齐，只给 PID、条数与字段名，标出 CI runner 自身的进程。可执行路径不进日志。
// 同一个 PID 两侧行字段不同时只报「字段不同」，不再把它算进「仅官方」「仅我方」，也不附带「可能是进程进出」的提示
//（第三次独立复核第 7 条：原先两句话会同时出现）。
export function describeAppListDiff(orig, rebuilt) {
  const note = (rows) =>
    Array.isArray(rows)
      ? `${rows.length} 项里有 ${rows.filter((v) => !isAppEntry(v)).length} 项不是应用条目`
      : describeShape(rows);
  if (![orig, rebuilt].every((rows) => Array.isArray(rows) && rows.every(isAppEntry)))
    return `官方：${note(orig)}；我方：${note(rebuilt)}`;
  const pidOf = (row) => Number(row.pid);
  const isRunner = (row) => CI_RUNNER_NOISE_PATTERN.test(String(row.bundle_id ?? ""));
  const label = (row) => (isRunner(row) ? `${pidOf(row)}（runner 进程）` : String(pidOf(row)));
  const group = (rows) => {
    const byPid = new Map();
    rows.forEach((row) => {
      if (!byPid.has(pidOf(row))) byPid.set(pidOf(row), []);
      byPid.get(pidOf(row)).push(row);
    });
    return byPid;
  };
  const ga = group(orig);
  const gb = group(rebuilt);
  const only = (from, other) => [...from.values()].flat().filter((row) => !other.has(pidOf(row)));
  const onlyOrig = only(ga, gb);
  const onlyRebuilt = only(gb, ga);
  // 同一个 PID 两侧行字段不同，或同一个 PID 两侧行数不同。
  const changed = [];
  const fields = new Set();
  for (const [pid, rows] of ga) {
    if (!gb.has(pid)) continue;
    const other = gb.get(pid);
    const names = new Set();
    if (rows.length !== other.length) names.add("条数");
    rows.forEach((row, i) => {
      if (other[i]) differingFields(row, other[i]).forEach((field) => names.add(field));
    });
    if (names.size) {
      changed.push(pid);
      names.forEach((field) => fields.add(field));
    }
  }
  const reordered =
    !changed.length &&
    !onlyOrig.length &&
    !onlyRebuilt.length &&
    signature(orig) !== signature(rebuilt);
  const runnerOnly = onlyOrig.every(isRunner) && onlyRebuilt.every(isRunner);
  return (
    `仅官方=${clip(onlyOrig.map(label))} 仅我方=${clip(onlyRebuilt.map(label))}` +
    (changed.length
      ? `；同一进程两侧行字段不同=${clip(changed)}（字段：${[...fields].join("、")}）`
      : "") +
    (reordered ? "；两侧条目相同但顺序不同" : "") +
    "（严格恒等，不豁免" +
    (!changed.length && !reordered && runnerOnly && onlyOrig.length + onlyRebuilt.length > 0
      ? "；多出的只有 runner 进程，可能是两次探测之间的进出，重跑确认"
      : "") +
    "）"
  );
}

// 窗口列表的差异明细：按 windowId 对齐，给「仅官方」「仅我方」与字段不同的窗口及其字段。
function describeWindowListDiff(orig, rebuilt) {
  const index = (rows) => new Map(rows.map((row) => [row.windowId, row]));
  const ai = index(orig);
  const bi = index(rebuilt);
  const only = (a, b) => clip([...a.keys()].filter((id) => !b.has(id)));
  const changed = [...ai]
    .filter(([id, row]) => bi.has(id) && differingFields(row, bi.get(id)).length)
    .map(([id, row]) => `windowId ${id}：${differingFields(row, bi.get(id)).join("、")}`);
  const reordered =
    !changed.length &&
    ai.size === bi.size &&
    [...ai.keys()].every((id) => bi.has(id)) &&
    signature(orig) !== signature(rebuilt);
  return (
    `仅官方 windowId=${only(ai, bi)} 仅我方 windowId=${only(bi, ai)}` +
    (changed.length ? `；字段不同的窗口 ${clip(changed)}` : "") +
    (reordered ? "；两侧条目相同但顺序不同" : "")
  );
}

// 差异明细：应用列表与窗口列表按身份对齐，其它值逐字段找。没有差异返回空串。
export function describeDiff(orig, rebuilt) {
  if (sameReturn(orig, rebuilt)) return "";
  if (keyedBy(orig, "pid") && keyedBy(rebuilt, "pid")) return describeAppListDiff(orig, rebuilt);
  if (keyedBy(orig, "windowId") && keyedBy(rebuilt, "windowId"))
    return describeWindowListDiff(orig, rebuilt);
  if (Array.isArray(orig) && Array.isArray(rebuilt) && orig.length !== rebuilt.length)
    return `条数：官方 ${orig.length}／我方 ${rebuilt.length}`;
  return (
    valueDiffs(orig, rebuilt, 8) ??
    `官方 ${atom(undefined, orig)}／我方 ${atom(undefined, rebuilt)}`
  );
}

// 诊断输出只描述形状，不复述内容：字符串给长度（剪贴板文本、元素值、窗口标题、可执行路径都不进日志），数字与布尔给原值
//（坐标、边界、PID），数组给前几项与条数，对象按键递归；error／axError 是错误码时给原值（规则同上）。
export function describeShape(value, key, depth = 0) {
  if (value === null) return "null";
  if (value === undefined) return "undefined";
  if (typeof value === "string") return text(key, value);
  if (typeof value !== "object") return String(value);
  if (Array.isArray(value)) {
    const head = value.slice(0, 3).map((item) => describeShape(item, undefined, depth + 1));
    return `[${head.join(", ")}${value.length > 3 ? `, …共 ${value.length} 项` : ""}]`;
  }
  if (depth > 3) return "对象";
  const names = Object.keys(value);
  const entries = names
    .slice(0, 16)
    .map((name) => `${name}: ${describeShape(value[name], name, depth + 1)}`);
  return `{${entries.join(", ")}${names.length > 16 ? ", …" : ""}}`;
}

export function summarizeChecks(rows, strict) {
  const match = rows.filter((row) => row.status === "MATCH").length;
  const diff = rows.filter((row) => row.status === "DIFF").length;
  const skipped = rows.filter((row) => row.status === "SKIP").length;
  return {
    match,
    diff,
    skipped,
    exitCode: Number(
      !match || !!diff || (strict && !!skipped) || match + diff + skipped !== rows.length,
    ),
  };
}

// 目录大小——与目录同处维护，工具自检与统一验收器的证据门共用这一个出处。
//（S1 返修：验收器此前把 57 / 39 写死在另一个文件里，目录一变就对不上。）
// 口径（逐行清点 parity-native.mjs 的 compare；2026-12-12 第三轮返修后每一次调用比的是返回值本身）：
//   2 个导出面检查 + 18 个非法调用校验 + 11 个只读能力单次检查（isTrusted 到 cancelPendingInputHolds）+ UIPI 模式行
//   + displays、cursorPoint、listApplications、listWindows、screenCaptureProbeWindows、applicationInfo(self) 各 1 行
//   + 5 个 bogus AX 路径 + elementAtPoint(10,10) 的「结果种类」与整体比较各 1 行 + 2 个剪贴板往返
//   + captureApp(invalid)、preventActivation toggle + 2 个 readElement 回环行；
//   UIPI 模式行：默认 self / bogus 共 2 行，high 另加 explorer / pid 4，medium 另加 High IL target。
//   行数不随两侧的返回而变：列表两侧都是空数组、元素两侧都不是元素、剪贴板没有可备份的文本时以 SKIP 行占位。
// 写路径全量：完整路径 42 行；夹具缺失的分支以 SKIP 行占位、行数不变，
// 只有「记事本靶窗始终未出现」会提前返回 1 行。
export const READ_ONLY_CATALOG_SIZE = Object.freeze({ default: 52, high: 54, medium: 53 });
export const FULL_CATALOG_SIZE = 42;

export function uipiCatalogKey(env = process.env) {
  return env.CUA_UIPI_MODE === "high" || env.CUA_UIPI_MODE === "medium" ? env.CUA_UIPI_MODE : "default";
}

// expected：该模式下应执行的行数（目录大小）。给了就必须对上——少了说明有检查项没跑到（静默缩水），
// 多了说明目录常量没跟上实现；两种情况都非零退出。
export function reportChecks(results, title, { expected } = {}) {
  const strict =
    process.argv.includes("--require-full-coverage") ||
    process.env.CUA_REQUIRE_FULL_COVERAGE === "1";
  const { match, diff, skipped } = summarizeChecks(results, strict);
  const catalogComplete = expected === undefined || results.length === expected;
  if (!catalogComplete) {
    console.error(`目录不完整：执行 ${results.length} 行，目录 ${expected} 项`);
  }
  console.log(`\n${title}：${match} MATCH / ${diff} DIFF / ${skipped} SKIP（覆盖缺口 ${skipped}）`);
  return Number(!match || !!diff || (strict && !!skipped) || !catalogComplete);
}

export function recordCheck(results, { name, status, detail }) {
  results.push({ name, status, detail });
  console.log(`${status.padEnd(5)} ${name}${detail && status !== "MATCH" ? `  → ${detail}` : ""}`);
}

export function findOwnedWindow(windows, pid) {
  // Win11 记事本可能转发给已有进程。只有启动句柄的 PID 才能登记和清理。
  if (!Number.isSafeInteger(pid) || pid <= 0) return undefined;
  return windows?.find(
    (window) =>
      window.ownerPid === pid && Number.isSafeInteger(window.windowId) && window.windowId > 0,
  );
}
