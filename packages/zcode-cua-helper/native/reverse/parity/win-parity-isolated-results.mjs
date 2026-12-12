import { stat } from "node:fs/promises";
import { resolve } from "node:path";
import process from "node:process";
import parityErrors from "./win-parity-isolated-errors.cjs";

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

// 工具自己的结论性报错（SuiteError／suiteError／isSuiteError）、入口打印异常（describeError）、异常种类白名单
//（errorKind）与错误码取值（errorCode）的实现在 win-parity-isolated-errors.cjs（CommonJS）——fork E2E 与它的 helper
// 是 CommonJS，要直接 require 同一份登记表；这里原样转出，ESM 一侧的导入路径不变。
export const {
  SuiteError,
  suiteError,
  isSuiteError,
  describeError,
  errorKind,
  errorCode,
} = parityErrors;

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

// —— 整体比较（能力套件与输入×输出矩阵共用，2026-12-12，台账 114 第三轮返修；第四轮返修重写归一与序列化）——
// 每次调用比的是官方与我方的返回值本身：按同一套规则整体序列化（只归一元素 ref 的代次与指针段），逐字相等才算相等。
// 此前的做法是比投影（键集合、pid:bundle_id 集合、字段子集）加动态值容差（光标 ±80 像素、缩放 0.01、单侧豁免），
// 官方与我方返回值不同时照样能过门。只量不改的批次 r117 在三种宿主上取到的两侧原始返回值逐字节相同（键序也相同），
// 所以这里不留容差。

// ref 的合法格式只有两种（src/win/ax_win_uia.cc 的 ElementHostKey／ElementToJs）：
//   "rt:<属主进程 pid>:<运行时 ID：有符号整数，可多段 - 连接>:generation:<n>"；
//   "ptr:<属主进程 pid>:<指针：十六进制（Windows 的 %p 不带 0x，这里兼容 0x 前缀与大小写）>:generation:<n>"。
// pid 是元素属主进程的，两侧看同一个桌面时相同，不归一；归一的只有结尾的 :generation:<数字> 与 ptr 的指针段。
// 归一直接做在序列化里：普通对象（原型是 Object.prototype 或 null）上键名为 ref 的自有数据属性、值是合法的 ref
// 字符串时，这一项输出 <ref:静态部分>。原始字符串的序列化带 JSON 引号，其它类型的记号以各自的类型名开头，所以这个
// 记号不会与任何原始字符串、其它类型的序列化结果相撞。
// 修复原因（2026-12-12，台账 114 第四轮返修，第四次独立复核第 1 条）：此前的归一是对字符串做替换——把结尾的
// :generation:<数字> 换成占位符、把 ptr:<数字>: 之后那一段换成占位符，我方返回字面量 "rt:12:4-5:generation:<n>"
//（或 "ptr:5:<ptr>:generation:1"）时与合法的 "rt:12:4-5:generation:1" 判相等；指针规则还接受任意非冒号字符串。
// 现在只有匹配合法格式的 ref 才归一；不合法的 ref（含字面量占位符、缺代次、多一段、空串、非字符串）原样参与比较，
// 并由元素形态断言（SHAPE_CHECKS.element）判 DIFF。
// 修复原因（2026-12-12，台账 114 第四轮返修，Windows 虚拟机批次 r120）：运行时 ID 是有符号的 int
//（RuntimeIdKeyOrEmpty 把 SAFEARRAY 里的每个元素读成 int、std::to_string 拼接），可以是负数——真实桌面上回环那个元素的
// ref 是 "rt:9756:42-459552-4--1:generation:1"。第一版把运行时 ID 写成「非负整数」，官方与我方两侧的回读都被判
// 「ref 应是合法引用」，第 17 步在真实桌面上两腿都是 2 行 DIFF。现在每一段运行时 ID 允许带负号。
// 不先重建出一个归一后的值再比较（施工方核查本轮第一版实现时改）：重建要按描述符逐个复制数组与普通对象，复制漏掉的
// 结构（下标与 length 之外的属性、访问器属性、原型、循环引用的祖先）都会变成「通道送达了却没比到」的差异；
// 并进序列化之后没有这一层，也就没有这一类漏洞。
const REF_RT_PATTERN = /^rt:(\d+):(-?\d+(?:--?\d+)*):generation:(\d+)$/;
const REF_PTR_PATTERN = /^ptr:(\d+):(?:0x)?([0-9A-Fa-f]+):generation:(\d+)$/;
export function isLegalRef(ref) {
  return typeof ref === "string" && (REF_RT_PATTERN.test(ref) || REF_PTR_PATTERN.test(ref));
}
// 合法 ref 的静态部分（不随代次与指针变化的部分）：kind、pid，rt 类另有 ids；ptr 类没有 ids——指针段与代次
// 都不参与相等判定。不合法（含非字符串）返回 null。
export function refStaticParts(ref) {
  const rt = typeof ref === "string" ? REF_RT_PATTERN.exec(ref) : null;
  if (rt) return { kind: "rt", pid: rt[1], ids: rt[2] };
  const ptr = typeof ref === "string" ? REF_PTR_PATTERN.exec(ref) : null;
  if (ptr) return { kind: "ptr", pid: ptr[1] };
  return null;
}
const refToken = (ref) => {
  const parts = refStaticParts(ref);
  return parts.kind === "rt" ? `<ref:rt:${parts.pid}:${parts.ids}>` : `<ref:ptr:${parts.pid}>`;
};
const isPlainObject = (value) => {
  if (value === null || typeof value !== "object") return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};
// 数组下标键：规范写法的 0 到 2^32-2。4294967295 起是普通属性名而不是下标，不能当成下标从「其它自有属性」里排除。
const isArrayIndexKey = (key) => {
  if (typeof key !== "string" || !/^\d+$/.test(key)) return false;
  const index = Number(key);
  return index < 4294967295 && String(index) === key;
};

// 整体序列化（canonical）：穷尽、确定、不向外抛异常。每一种值都有确定的序列化——
//   原始值（-0、NaN、±Infinity、bigint 各自分开；undefined 与缺键分开，对象按全部自有属性序列化）；
//   装箱的原始值按构造名与内部值（valueOf()）；数组按下标逐项（空位单独记号）并序列化其它自有属性
//   （字符串键与 Symbol 键，不含 length 与下标，键序算差）；Buffer、类型化数组、DataView 按类型名与视图
//   实际覆盖（byteOffset／byteLength）的每一个字节；ArrayBuffer、SharedArrayBuffer 按类型名与全部字节；
//   Date 按时间值；RegExp 按来源与标志；Map、Set 按条目与插入顺序；Error（含子类）按 name、message、cause、
//   errors（有的话）与自有可枚举属性（stack 不参与，环境相关）；其它对象按全部自有属性
//   （getOwnPropertyNames + getOwnPropertySymbols，不论是否可枚举，键序算差；取值器不执行，只记「是取值器」）；
//   原型不是 Object.prototype 的记构造名（Object.create(null) 记 null 原型）；循环引用按回引记号（沿遍历路径
//   给对象编号，遇到祖先引用输出回引记号；共享引用按复制出来的等价结构处理）；不能经结构化克隆送达的值
//   （函数、Symbol 值、Promise、WeakMap／WeakSet）只记类型。
// 任何一步抛出的异常（过深嵌套的 RangeError、Proxy 的 trap 抛错、已 detach 的缓冲区）接住并退化为同一个记号，同时在
// 上下文里记一笔失败——sameReturn 只要有一侧失败过就判不等。
// 修复原因（2026-12-12，台账 114 第四轮返修，第四次独立复核第 2 条前半）：上一版按自有可枚举的字符串键遍历——
// 装箱数值（Object(1) 对 Object(2)）、数组上的自有属性、Error 的 cause（不可枚举的自有属性）都判相等，循环对象
// 与自身比较抛 RangeError；「覆盖通道能送达的每一种类型」的规格与实现不符。能力套件的 worker 通道是结构化克隆
//（serialization: "advanced"），这些类型都会带类型与数据送达，不是到不了的比较路径。
const tag = (name, body) => `<${name}:${body}>`;
const FAILURE_TOKEN = "<序列化失败>";
// 任何一步抛出的异常都退化为同一个记号并记一笔失败（ctx.failed）；不向外抛。记号不带异常的种类与文案——
// 序列化文本只用于比较，不需要区分是怎么失败的。
const safe = (ctx, serialize) => {
  try {
    return serialize();
  } catch {
    ctx.failed = true;
    return FAILURE_TOKEN;
  }
};
const numberToken = (value) => (Object.is(value, -0) ? "-0" : String(value));
const bytesToken = (buffer, offset, length) => Array.from(new Uint8Array(buffer, offset, length)).join(",");
const keyToken = (key) =>
  typeof key === "symbol" ? `<symbol:${String(key.description)}>` : JSON.stringify(key);
// 自有属性条目：字符串键与 Symbol 键；skip 是键上的谓词，用来排除数组要单列的 length 与下标；
// enumerableOnly 为真时只留可枚举属性（Error 的口径）；refKeys 为真时，键名为 ref 的合法 ref 字符串归一成记号
//（只有普通对象这一处传 true）。取值器不执行，只记「是取值器」。
const ownEntries = (value, ctx, skip, enumerableOnly, refKeys) =>
  Reflect.ownKeys(value)
    .filter((key) => !(skip && skip(key)))
    .filter((key) => {
      if (!enumerableOnly) return true;
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      return !!descriptor && !!descriptor.enumerable;
    })
    .map((key) => {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor) return `${keyToken(key)}:<no-descriptor>`;
      if (descriptor.get !== undefined || descriptor.set !== undefined)
        return `${keyToken(key)}:<accessor>`;
      const normalized = refKeys && key === "ref" && isLegalRef(descriptor.value);
      return `${keyToken(key)}:${normalized ? refToken(descriptor.value) : serialize(descriptor.value, ctx)}`;
    });
const extrasSuffix = (entries) => (entries.length ? `|${entries.join(",")}` : "");
function serialize(value, ctx) {
  if (value === undefined) return "undefined";
  if (value === null) return "null";
  const type = typeof value;
  if (type === "number") return numberToken(value);
  if (type === "boolean") return String(value);
  if (type === "bigint") return `${value}n`;
  if (type === "string") return JSON.stringify(value);
  if (type === "symbol") return "<symbol>";
  if (type === "function") return "<function>";
  if (type !== "object") return `<${type}>`;
  // 对象的每一步都可能被 Proxy 的 trap 或极端结构（如已 detach 的缓冲区）抛异常：接住并退化为记号。
  return safe(ctx, () => serializeObject(value, ctx));
}
function serializeObject(value, ctx) {
  const { seen } = ctx;
  // 循环引用：沿遍历路径给对象编号，遇到祖先引用输出回引记号；离开路径即除名（共享引用按复制出来的等价结构处理）。
  if (seen.has(value)) return `<循环:@${seen.get(value)}>`;
  // 装箱的原始值：按构造名与内部值（valueOf()）。
  if (value instanceof Number) return tag("Number", numberToken(value.valueOf()));
  if (value instanceof String) return tag("String", JSON.stringify(value.valueOf()));
  if (value instanceof Boolean) return tag("Boolean", String(value.valueOf()));
  if (value instanceof BigInt) return tag("BigInt", `${value.valueOf()}n`);
  // 不能经结构化克隆送达的值：只记类型。
  if (value instanceof Promise) return "<promise>";
  if (value instanceof WeakMap || value instanceof WeakSet)
    return `<${value.constructor?.name ?? "Weak"}>`;
  if (Array.isArray(value)) {
    seen.set(value, seen.size);
    const items = [];
    for (let index = 0; index < value.length; index += 1)
      items.push(Object.hasOwn(value, index) ? serialize(value[index], ctx) : "<hole>");
    // 数组的其它自有属性（字符串键与 Symbol 键，不含 length 与下标）：键序算差。
    items.push(...ownEntries(value, ctx, (key) => key === "length" || isArrayIndexKey(key)));
    seen.delete(value);
    return `[${items.join(",")}]`;
  }
  // Buffer、类型化数组、DataView：按构造名与视图实际覆盖（byteOffset／byteLength）的每一个字节。记号固定以 View
  // 开头、类型名放在里面：类型名取自构造函数，直接当记号头会与别的类型撞名（把 Uint8Array 的子类命名为 Date，
  // 一个字节是 5 的视图就与 new Date(5) 的 <Date:5> 相同）。
  if (ArrayBuffer.isView(value))
    return tag(
      "View",
      `${value.constructor?.name ?? "View"}:${bytesToken(value.buffer, value.byteOffset, value.byteLength)}`,
    );
  if (value instanceof SharedArrayBuffer)
    return tag("SharedArrayBuffer", bytesToken(value, 0, value.byteLength));
  if (value instanceof ArrayBuffer) return tag("ArrayBuffer", bytesToken(value, 0, value.byteLength));
  if (value instanceof Date)
    return tag("Date", `${value.getTime()}${extrasSuffix(ownEntries(value, ctx))}`);
  if (value instanceof RegExp)
    return tag(
      "RegExp",
      `${JSON.stringify(value.source)}/${value.flags}${extrasSuffix(ownEntries(value, ctx))}`,
    );
  if (value instanceof Map) {
    seen.set(value, seen.size);
    const entries = [];
    value.forEach((item, key) => entries.push(`${serialize(key, ctx)}=${serialize(item, ctx)}`));
    const body = `${entries.join(";")}${extrasSuffix(ownEntries(value, ctx))}`;
    seen.delete(value);
    return tag("Map", body);
  }
  if (value instanceof Set) {
    seen.set(value, seen.size);
    const body = `${[...value].map((item) => serialize(item, ctx)).join(";")}${extrasSuffix(ownEntries(value, ctx))}`;
    seen.delete(value);
    return tag("Set", body);
  }
  if (value instanceof Error) {
    seen.set(value, seen.size);
    const entries = [];
    // cause 与 errors 是不可枚举的自有属性，单独取；stack 不参与（环境相关）。
    if (Object.hasOwn(value, "cause")) entries.push(`cause:${serialize(value.cause, ctx)}`);
    if (Object.hasOwn(value, "errors")) entries.push(`errors:${serialize(value.errors, ctx)}`);
    entries.push(
      ...ownEntries(
        value,
        ctx,
        (key) =>
          key === "stack" ||
          key === "name" ||
          key === "message" ||
          key === "cause" ||
          key === "errors",
        true,
      ),
    );
    seen.delete(value);
    return tag(
      `Error:${JSON.stringify(String(value.name))},${JSON.stringify(String(value.message))}`,
      entries.join(";"),
    );
  }
  // 其它对象（普通对象、原型为 null 的对象、类实例）：全部自有属性（不论是否可枚举，键序算差）；
  // 普通对象上键名为 ref 的合法 ref 字符串归一成记号。
  seen.set(value, seen.size);
  const proto = Object.getPrototypeOf(value);
  // 原型记号：Object.prototype 不记；null 原型记 null；其余记构造名。
  let protoToken = "";
  if (proto !== Object.prototype) {
    const name = proto === null ? "null" : safe(ctx, () => proto?.constructor?.name);
    protoToken = `${name}|`;
  }
  const entries = ownEntries(value, ctx, undefined, false, isPlainObject(value));
  seen.delete(value);
  return `{${protoToken}${entries.join(",")}}`;
}
// 一次序列化的上下文：沿遍历路径的对象编号，与「有没有哪一步失败过」。
const canonicalWithStatus = (value) => {
  const ctx = { seen: new Map(), failed: false };
  return { text: serialize(value, ctx), failed: ctx.failed };
};
export function canonical(value) {
  return canonicalWithStatus(value).text;
}

// 归一之后按同一套规则整体序列化，逐字相等才算相等；任何一侧的序列化里有过失败就判不等。
// 修复原因（2026-12-12，台账 114 第四轮返修，施工方核查本轮第一版实现时改）：第一版把失败也记成一个带异常 name 的
// 记号，两侧同样失败（都因过深嵌套抛 RangeError、都是 trap 抛同一种异常的 Proxy）时会判相等——与本轮「两侧同错
// 不算相等」的口径相反。
export function sameReturn(orig, rebuilt) {
  const left = canonicalWithStatus(orig);
  if (left.failed) return false;
  const right = canonicalWithStatus(rebuilt);
  return !right.failed && left.text === right.text;
}
// 签名只给差异明细定位字段用，不参与判定（判定走 sameReturn）。
const signature = (value) => canonicalWithStatus(value).text;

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
  if (typeof value === "number") return numberToken(value);
  return typeof value === "string" ? text(key, value) : String(value);
};
const clip = (list) =>
  `[${(list.length > 5 ? [...list.slice(0, 5), `…共 ${list.length} 项`] : list).join(", ")}]`;
const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const keyedBy = (rows, key) =>
  Array.isArray(rows) &&
  rows.length > 0 &&
  rows.every((row) => isObject(row) && Number.isSafeInteger(row[key]));
// 两行里取值不同的字段名。「键的有无」也算不同：只按 x[name] 取值时，一侧多一个值为 undefined 的键
//（通道能送达的差异）两侧读到的都是 undefined，会被当成字段相同——随后落进「顺序不同」，归因就是错的
//（2026-12-12，台账 114 第四轮返修，施工方集成第 18 步时改）。
const differingFields = (x, y) =>
  [...new Set([...Object.keys(x), ...Object.keys(y)])].filter(
    (name) =>
      Object.hasOwn(x, name) !== Object.hasOwn(y, name) || signature(x[name]) !== signature(y[name]),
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
    // Error 的 message 是不可枚举的自有属性：逐字段找差异时要带上，否则两个文案不同的异常只报「对象(n 键) 对 对象(n 键)」
    //（文案只给长度）。
    const diffKeys = (value) =>
      value instanceof Error ? ["message", ...Object.keys(value)] : Object.keys(value);
    const xk = diffKeys(x);
    const yk = diffKeys(y);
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

// —— 形态校验器（2026-12-12，台账 114 第四轮返修，第四次独立复核第 4 条：第 17、18 步要「等值与形态同时检查」，
// 两侧同错不能因为相等而放过——形态断言从两个工具各自的表达式收拢到这个单一出处，两个工具各取所需）——
// 每个：(value) => string[]，空数组表示满足形态。问题字符串只描述字段路径与应有的形状（可带数字、布尔、null），
// 不带字符串原值——返回值里的字符串可能带着窗口标题、可执行路径与剪贴板内容。不限制额外的键：两侧多出的键
// 或键上的差异由等值判定（sameReturn）负责，这里只断言必需的键与类型。
// 字段与类型依据（原生源码）：光标与显示器 src/win/ax_win_module.cc 的 CursorPoint／Displays；探针窗
// src/win/screen_capture_win.cc 的 ScreenCaptureProbeWindows；窗口 src/win/surface_menu_win.cc 的
// BuildWindowObject；应用条目同文件的 AppEntryToJs；元素 src/win/ax_win_uia.cc 的 ElementToJs
//（value 是字符串或 null、has_menu 是布尔、ownerPid 是整数；错误封套的 axError 只有 invalid_target 与
// ax_unavailable 两种，见 elementAtPoint 的降级路径）。
const isFiniteNumber = (value) => typeof value === "number" && Number.isFinite(value);
const isInt = (value) => typeof value === "number" && Number.isSafeInteger(value);
const isPositiveSafeInt = (value) => isInt(value) && value > 0;
const stringOrNull = (value) => value === null || typeof value === "string";
const boundsArrayIssues = (value, label) =>
  Array.isArray(value) && value.length === 4 && value.every(isFiniteNumber)
    ? []
    : [`${label} 应是 4 个有限数字的数组`];
const boundsObjectIssue = (value) =>
  isObject(value) && ["x", "y", "width", "height"].every((key) => isFiniteNumber(value[key]))
    ? []
    : ["bounds 应是含 x、y、width、height 四个有限数字的对象"];
export const SHAPE_CHECKS = Object.freeze({
  cursorPoint(value) {
    if (!isPlainObject(value)) return ["光标坐标应是普通对象"];
    return [
      ...(isFiniteNumber(value.x) ? [] : ["x 应是有限数字"]),
      ...(isFiniteNumber(value.y) ? [] : ["y 应是有限数字"]),
    ];
  },
  display(value) {
    if (!isObject(value)) return ["显示器条目应是对象"];
    return [
      ...(isInt(value.id) ? [] : ["id 应是整数"]),
      ...boundsArrayIssues(value.bounds, "bounds"),
      ...(typeof value.main === "boolean" ? [] : ["main 应是布尔"]),
      ...(isFiniteNumber(value.scale_factor) && value.scale_factor > 0
        ? []
        : ["scale_factor 应是有限的正数"]),
    ];
  },
  probeWindow(value) {
    if (!isObject(value)) return ["探针窗口应是对象"];
    return [
      ...(isPositiveSafeInt(value.windowId) ? [] : ["windowId 应是正整数"]),
      ...(isInt(value.ownerPid) ? [] : ["ownerPid 应是整数"]),
      ...(isInt(value.layer) ? [] : ["layer 应是整数"]),
      ...(typeof value.ownerActive === "boolean" ? [] : ["ownerActive 应是布尔"]),
      ...(typeof value.acceptsLeftMouseDown === "boolean" ? [] : ["acceptsLeftMouseDown 应是布尔"]),
      ...(typeof value.onScreen === "boolean" ? [] : ["onScreen 应是布尔"]),
      ...(stringOrNull(value.ownerBundleId) ? [] : ["ownerBundleId 应是字符串或 null"]),
      ...(stringOrNull(value.ownerName) ? [] : ["ownerName 应是字符串或 null"]),
      ...(stringOrNull(value.title) ? [] : ["title 应是字符串或 null"]),
      ...boundsObjectIssue(value.bounds),
    ];
  },
  window(value) {
    // 字段照 BuildWindowObject：index、title、bounds（4 个数字的数组）、window_id、main、focused、cloaked、minimized。
    if (!isObject(value)) return ["窗口条目应是对象"];
    return [
      ...(isInt(value.index) ? [] : ["index 应是整数"]),
      ...(stringOrNull(value.title) ? [] : ["title 应是字符串或 null"]),
      ...boundsArrayIssues(value.bounds, "bounds"),
      ...(isPositiveSafeInt(value.window_id) ? [] : ["window_id 应是正整数"]),
      ...(typeof value.main === "boolean" ? [] : ["main 应是布尔"]),
      ...(typeof value.focused === "boolean" ? [] : ["focused 应是布尔"]),
      ...(typeof value.cloaked === "boolean" ? [] : ["cloaked 应是布尔"]),
      ...(typeof value.minimized === "boolean" ? [] : ["minimized 应是布尔"]),
    ];
  },
  appEntry(value) {
    // 沿用 isAppEntry 的规则，逐键给出字段级问题；同一判定的两种写法必须同进同退。
    if (isAppEntry(value)) return [];
    if (!isObject(value)) return ["应用条目应是对象"];
    return [
      ...(!isPositiveSafeInt(value.pid) ? ["pid 应是正整数"] : []),
      ...(!isPositiveSafeInt(value.window_id) ? ["window_id 应是正整数"] : []),
      ...(typeof value.active === "boolean" ? [] : ["active 应是布尔"]),
      ...["bundle_id", "name", "aumid"]
        .filter((key) => !stringOrNull(value[key]))
        .map((key) => `${key} 应是字符串或 null`),
    ];
  },
  element(value) {
    // 或者是错误封套，或者是元素；两者都不是就是形态问题。
    // 封套（src/win/ax_win_state.cc 的 AxErrorResult）只有 ok、axError 两个键：ok 是 false，axError 是
    // ElementAtPoint 会给的两种错误码（src/win/ax_win_uia.cc：UIA 对象取不到 ax_unavailable，ElementFromPoint 失败
    // invalid_target）。多出键、缺键的返回值不是这个封套（2026-12-12，台账 114 第四轮返修，提交前自查补严）。
    if (isObject(value) && value.ok === false) {
      if (value.axError !== "invalid_target" && value.axError !== "ax_unavailable")
        return ["axError 应是 invalid_target 或 ax_unavailable"];
      return Object.keys(value).sort().join() === "axError,ok" ? [] : ["错误封套的键应恰为 ok、axError"];
    }
    if (!isObject(value)) return ["元素应是对象"];
    return [
      ...(!isLegalRef(value.ref) ? ["ref 应是合法引用"] : []),
      ...(typeof value.role === "string" ? [] : ["role 应是字符串"]),
      ...(stringOrNull(value.title) ? [] : ["title 应是字符串或 null"]),
      ...boundsArrayIssues(value.bounds, "bounds"),
      ...["enabled", "focused", "editable"]
        .filter((key) => typeof value[key] !== "boolean")
        .map((key) => `${key} 应是布尔`),
      ...(Array.isArray(value.actions) && value.actions.every((action) => typeof action === "string")
        ? []
        : ["actions 应是字符串数组"]),
      ...(stringOrNull(value.value) ? [] : ["value 应是字符串或 null"]),
      ...(typeof value.has_menu === "boolean" ? [] : ["has_menu 应是布尔"]),
      ...(isInt(value.ownerPid) ? [] : ["ownerPid 应是整数"]),
    ];
  },
});

// 数组形态：value 必须是数组（不是就返回一条问题）；每一项用条目断言检查，问题前面带 [下标]；
// idKey 对应的值必须是正整数，并在数组内不重复（重复的每一项各报一条）。idKey 传 undefined 时不查 id。
// 条目断言 itemCheck 是 SHAPE_CHECKS 的键名，或者一个断言函数 (item) => string[]（更严的条目期望，如第 18 步
// 对探针窗的额外要求）。同一条问题（同下标、同文案）只报一次：条目断言与 idKey 检查对同一个无效的 id 字段
// 都会报，重复列只是文案噪音。
export function arrayShapeIssues(itemCheck, value, idKey) {
  const check = typeof itemCheck === "function" ? itemCheck : SHAPE_CHECKS[itemCheck];
  if (!check) return [`未知的条目形态：${itemCheck}`];
  if (!Array.isArray(value)) return [`应是数组，实际 ${describeShape(value)}`];
  const problems = [];
  const note = (message) => {
    if (!problems.includes(message)) problems.push(message);
  };
  const ids = new Map();
  const idOf = (item) => (isObject(item) ? item[idKey] : undefined);
  value.forEach((item, index) => {
    for (const problem of check(item)) note(`[${index}] ${problem}`);
    if (idKey === undefined) return;
    const id = idOf(item);
    if (!isPositiveSafeInt(id)) {
      note(`[${index}] ${idKey} 应是正整数`);
      return;
    }
    ids.set(id, (ids.get(id) ?? 0) + 1);
  });
  if (idKey !== undefined)
    value.forEach((item, index) => {
      const id = idOf(item);
      if (isPositiveSafeInt(id) && (ids.get(id) ?? 0) > 1) note(`[${index}] ${idKey} 重复`);
    });
  return problems;
}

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
  // PID 集合相同、各行字段也没有差别，但两侧整体仍不等：PID 序列不同是条目顺序不同；序列相同时是同一个 PID
  // 的行内键序不同（键序算差）。不把后一种写成「顺序不同」。
  const unordered =
    !changed.length &&
    !onlyOrig.length &&
    !onlyRebuilt.length &&
    signature(orig) !== signature(rebuilt);
  const sameSequence = [...ga.keys()].join() === [...gb.keys()].join();
  const reordered = unordered && !sameSequence;
  const keyOrderChanged = unordered && sameSequence;
  const runnerOnly = onlyOrig.every(isRunner) && onlyRebuilt.every(isRunner);
  return (
    `仅官方=${clip(onlyOrig.map(label))} 仅我方=${clip(onlyRebuilt.map(label))}` +
    (changed.length
      ? `；同一进程两侧行字段不同=${clip(changed)}（字段：${[...fields].join("、")}）`
      : "") +
    (reordered ? "；两侧条目相同但顺序不同" : "") +
    (keyOrderChanged ? "；同一个进程两侧行的键序不同" : "") +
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
// 修复原因（2026-12-12，台账 114 第四轮返修，第四次独立复核第 10 条）：应用列表一侧为空数组、另一侧不是时，
// 此前 keyedBy（要求非空数组）不成立，明细落到「条数」分支，只报条数、没有 PID 标注。现在应用列表形态
//（含空数组）都交给 describeAppListDiff 按 pid 对齐，列出非空一侧的 PID（runner 进程照旧标注）。
const appListShaped = (rows) => Array.isArray(rows) && rows.every(isAppEntry);
export function describeDiff(orig, rebuilt) {
  if (sameReturn(orig, rebuilt)) return "";
  if (appListShaped(orig) && appListShaped(rebuilt)) return describeAppListDiff(orig, rebuilt);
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
