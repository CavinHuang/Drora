// 矩阵探针返回值的带类型标记无损编码（parity-value-v1）。
// 修复原因（2026-12-12，台账 114 第四轮返修，第四次独立复核第 3 条）：probe-matrix.mjs 原先用 norm() 把返回值
// 写成 JSON 文本（Buffer 只记 Buffer(<长度>)、undefined 记字符串 "undefined"、其余 JSON.stringify），第 18 步
// 按文本比较——值为 undefined 的自有键被丢掉、NaN 变 null、-0 变 0、嵌套 Buffer 与同形普通对象判相等。
// 现在返回值编码成带类型标记的嵌套数组（元组），第 18 步解码后用与第 17 步同一个 sameReturn 比较。
// 口径（win 规格 §14.1 第 13 条「矩阵探针的无损编码」）：编码再解码后的值与原值在 win-parity-isolated-results.mjs
// 的 canonical 意义下逐字相等；留档的 r117、r118 原始报告是旧编码，只作存档。
//
// 编码格式：一切值都是 JSON 可表达的（数组、字符串、数字、布尔、null），JSON.stringify→JSON.parse 后不变。
//   原始值：字符串、有限非零数字、布尔、null 原样（裸值）；undefined → ["u"]；-0 → ["-0"]；NaN → ["nan"]；
//   ±Infinity → ["inf"]／["-inf"]；bigint → ["bigint", 十进制字符串]。
//   装箱原始值：["Number", 内部值]／["String", 内部值]／["Boolean", 内部值]／["BigInt", 十进制字符串]
//  （canonical 对装箱值只记构造名与内部值，自有属性不参与，编码同样不读）。
//   数组：["arr", id, 条目, 属性]，条目按下标（空位 → ["hole"]）；属性是数组 length 与下标之外的其它自有属性。
//   对象：["obj", id, 原型, 属性]，原型：0 = Object.prototype、1 = null 原型、字符串 = 原型的 constructor.name
//  （canonical 对非普通原型只记这个名字；解码侧以 {constructor:{name}} 假原型还原同一记号）。
//   Map／Set／Date／RegExp／Error：["map", id, 条目, 属性]／["set", id, 条目, 属性]／["date", id, 时间值, 属性]／
//  ["regexp", id, source, flags, 属性]／["err", id, name, message, cause, errors, 额外自有可枚举属性]
//  （cause／errors 缺席时是 ["absent"]；Error 的口径与 canonical 一致：stack 不参与，额外属性只记可枚举的）。
//   视图与缓冲区：["view", 构造名, byteLength, 字节数组]（Buffer、类型化数组、DataView；字节数组是
//   视图实际覆盖的字节；byteOffset 不进编码，它不参与相等判定）／["ab", 字节数组]／["sab", 字节数组]。
//   属性条目：[键, 可枚举标记, 值]；键是字符串原样，Symbol 键按 canonical 的口径记成描述文字——["sym", 描述]
//  （描述为 undefined 时是 ["sym", ["u"]]），解码侧新建同描述的 Symbol，canonical 按描述文字比较键，两者相等；
//   值是 ["acc"] 表示访问器属性（取值器不执行；解码侧定义不做事的 get/set，canonical 对两侧都只记「是取值器」）。
//   循环与回引：容器（数组／对象／Map／Set／Date／RegExp／Error）编码时沿遍历路径编号，遇到祖先引用输出
//  ["ref", id]；解码侧先登记容器再解码子节点，回引还原为同一对象（共享引用不在路径上，按复制出来的等价结构编码，
//   与 canonical 的口径一致）。
//   失败标记：["fail"]。编码的任何一步失败（Proxy 的 trap 抛错、过深嵌套的 RangeError、已 detach 的缓冲区）不向外抛，
//   在那个节点留下失败标记；原生返回值里不该出现的值（函数、Symbol 值、Promise、WeakMap／WeakSet——不能经结构化
//   克隆送达，canonical 对它们只记类型）同样记失败标记。解码（decodeCell）走到失败标记就返回 ok 为假，
//   第 18 步据此直接判 DIFF——不退化成「两侧相同的失败记号」而判相等。
//
// 与 canonical 的宽严关系：凡解码成功的编码，decode(encode(v)) 与 v 在 canonical 意义下逐字相等，且不同的值编码后
// 必不同——canonical 判不等的两个值不会编成相同。两处有意更严（任务口径要求，特此说明）：(1) canonical 对函数、
// Symbol 值、Promise、WeakMap／WeakSet 只记类型、同名族判相等，编码侧按「原生返回值里不该出现」记失败标记，
// 第 18 步判 DIFF；(2) canonical 对类型未知的视图子类记构造名，编码侧的构造名不在已知视图清单时解码报错、
// 该格判 DIFF（NAPI 返回的视图都是内建类型，子类只在人为构造时出现）。

// 报告顶层标记：$encoding 的值与键名。旧编码（norm 文本）的报告没有这个键，读取时即拒。
export const REPORT_ENCODING = "parity-value-v1";
export const ENCODING_KEY = "$encoding";

const TAG = Object.freeze({
  undefined: "u",
  negativeZero: "-0",
  nan: "nan",
  infinity: "inf",
  negativeInfinity: "-inf",
  bigint: "bigint",
  boxedNumber: "Number",
  boxedString: "String",
  boxedBoolean: "Boolean",
  boxedBigInt: "BigInt",
  array: "arr",
  object: "obj",
  map: "map",
  set: "set",
  date: "date",
  regexp: "regexp",
  error: "err",
  view: "view",
  arrayBuffer: "ab",
  sharedArrayBuffer: "sab",
  accessor: "acc",
  hole: "hole",
  reference: "ref",
  failure: "fail",
  absent: "absent",
  symbolKey: "sym",
});

// 数组下标键：与 win-parity-isolated-results.mjs 的 isArrayIndexKey 同一判定（规范写法的 0 到 2^32-2；
// 4294967295 起是普通属性名，必须留在「其它自有属性」里）。
const isArrayIndexKey = (key) => {
  if (typeof key !== "string" || !/^\d+$/.test(key)) return false;
  const index = Number(key);
  return index < 4294967295 && String(index) === key;
};

// 解码失败：只发生在编码被人为改动（手工构造的报告）或构造名不在已知视图清单时。不描述节点内容。
const malformed = () => new Error("编码不是 parity-value-v1 的合法节点");

// —— 编码 ——

// 编码上下文：遍历路径上的容器编号（循环引用回引用）。
const encodeContext = () => ({ path: new Map(), nextId: 0 });

const encKey = (key) =>
  typeof key === "symbol"
    ? [TAG.symbolKey, key.description === undefined ? [TAG.undefined] : key.description]
    : key;

// 自有属性：Reflect.ownKeys（含不可枚举与 Symbol 键，键序算差）；skip 排除数组要单列的 length 与下标；
// enumerableOnly 为真时只留可枚举属性（Error 的口径，与 canonical 一致）。取值器不执行，记 ["acc"]。
const ownProps = (value, ctx, skip, enumerableOnly) => {
  const props = [];
  for (const key of Reflect.ownKeys(value)) {
    if (skip && skip(key)) continue;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor) continue;
    if (enumerableOnly && !descriptor.enumerable) continue;
    const flag = descriptor.enumerable ? 1 : 0;
    const valueEnc =
      descriptor.get !== undefined || descriptor.set !== undefined
        ? [TAG.accessor]
        : enc(descriptor.value, ctx);
    props.push([encKey(key), flag, valueEnc]);
  }
  return props;
};

const isPlainPrototype = (proto) => proto === Object.prototype || proto === null;

// 普通对象与类实例：原型记号（0／1／构造名字符串）＋全部自有属性。
const encObject = (value, ctx, id) => {
  const proto = Object.getPrototypeOf(value);
  let protoEnc;
  if (proto === Object.prototype) protoEnc = 0;
  else if (proto === null) protoEnc = 1;
  else {
    const name = proto?.constructor?.name;
    // 原型的 constructor.name 不是字符串（如被改成 Symbol）时编不成 JSON：记失败标记。
    if (typeof name !== "string") return [TAG.failure];
    protoEnc = name;
  }
  return [TAG.object, id, protoEnc, ownProps(value, ctx, undefined, false)];
};

const encArray = (value, ctx, id) => {
  const items = [];
  for (let index = 0; index < value.length; index += 1)
    items.push(Object.hasOwn(value, index) ? enc(value[index], ctx) : [TAG.hole]);
  return [
    TAG.array,
    id,
    items,
    ownProps(value, ctx, (key) => key === "length" || isArrayIndexKey(key), false),
  ];
};

const encMap = (value, ctx, id) => {
  const entries = [];
  value.forEach((item, key) => entries.push([enc(key, ctx), enc(item, ctx)]));
  return [TAG.map, id, entries, ownProps(value, ctx, undefined, false)];
};

const encSet = (value, ctx, id) => [
  TAG.set,
  id,
  [...value].map((item) => enc(item, ctx)),
  ownProps(value, ctx, undefined, false),
];

const encDate = (value, ctx, id) => [
  TAG.date,
  id,
  enc(value.getTime(), ctx),
  ownProps(value, ctx, undefined, false),
];

const encRegExp = (value, ctx, id) => [
  TAG.regexp,
  id,
  value.source,
  value.flags,
  ownProps(value, ctx, undefined, false),
];

// Error：name、message、cause、errors（不可枚举，单独取）与额外自有可枚举属性；stack 不参与（环境相关），
// 与 canonical 的 Error 口径一致。
const encError = (value, ctx, id) => {
  const extras = ownProps(
    value,
    ctx,
    (key) =>
      key === "stack" || key === "name" || key === "message" || key === "cause" || key === "errors",
    true,
  );
  return [
    TAG.error,
    id,
    String(value.name),
    String(value.message),
    Object.hasOwn(value, "cause") ? enc(value.cause, ctx) : [TAG.absent],
    Object.hasOwn(value, "errors") ? enc(value.errors, ctx) : [TAG.absent],
    extras,
  ];
};

// 视图与缓冲区：构造名＋实际覆盖的每一个字节。已 detach 的缓冲区读字节会抛 → 失败标记（canonical 同样记失败）。
// byteOffset 不进编码：它只说明视图落在底下的缓冲区的哪一段，不参与相等判定（canonical 只看覆盖的字节），
// 写进报告只会让两份等值的报告因为缓冲池的分配位置不同而不同。
const encBytes = (buffer, offset, length) => Array.from(new Uint8Array(buffer, offset, length));
const encView = (value) => {
  try {
    return [
      TAG.view,
      String(value.constructor?.name ?? "View"),
      value.byteLength,
      encBytes(value.buffer, value.byteOffset, value.byteLength),
    ];
  } catch {
    return [TAG.failure];
  }
};

// 容器包装：沿路径编号，祖先引用输出回引；构建一步抛出的异常（Proxy trap、过深嵌套）退化为该节点的失败标记，
// 不向外抛，也不中断兄弟节点。离开路径即除名：共享引用按复制出来的等价结构编码（与 canonical 一致）。
const encContainer = (value, ctx, build) => {
  if (ctx.path.has(value)) return [TAG.reference, ctx.path.get(value)];
  const id = ctx.nextId;
  ctx.nextId += 1;
  ctx.path.set(value, id);
  let node;
  try {
    node = build(id);
  } catch {
    node = [TAG.failure];
  }
  ctx.path.delete(value);
  return node;
};

function enc(value, ctx) {
  if (value === undefined) return [TAG.undefined];
  if (value === null) return null;
  const type = typeof value;
  if (type === "number") {
    if (Number.isNaN(value)) return [TAG.nan];
    if (value === 0) return Object.is(value, -0) ? [TAG.negativeZero] : 0;
    if (value === Number.POSITIVE_INFINITY) return [TAG.infinity];
    if (value === Number.NEGATIVE_INFINITY) return [TAG.negativeInfinity];
    return value;
  }
  if (type === "string" || type === "boolean") return value;
  if (type === "bigint") return [TAG.bigint, value.toString()];
  // 不能经结构化克隆送达、原生返回值里不该出现的值：失败标记（见文件头「与 canonical 的宽严关系」）。
  if (type === "function" || type === "symbol") return [TAG.failure];
  if (type !== "object") return [TAG.failure];
  // 装箱原始值：构造名与内部值；内部值的读取（valueOf 的 get trap）抛错时由容器包装退化为失败标记。
  if (value instanceof Number) return [TAG.boxedNumber, enc(value.valueOf(), ctx)];
  if (value instanceof String) return [TAG.boxedString, enc(value.valueOf(), ctx)];
  if (value instanceof Boolean) return [TAG.boxedBoolean, enc(value.valueOf(), ctx)];
  if (value instanceof BigInt) return [TAG.boxedBigInt, value.valueOf().toString()];
  if (value instanceof Promise) return [TAG.failure];
  if (value instanceof WeakMap || value instanceof WeakSet) return [TAG.failure];
  if (Array.isArray(value)) return encContainer(value, ctx, (id) => encArray(value, ctx, id));
  if (ArrayBuffer.isView(value)) return encView(value);
  try {
    if (value instanceof SharedArrayBuffer)
      return [TAG.sharedArrayBuffer, encBytes(value, 0, value.byteLength)];
    if (value instanceof ArrayBuffer)
      return [TAG.arrayBuffer, encBytes(value, 0, value.byteLength)];
  } catch {
    return [TAG.failure];
  }
  if (value instanceof Date) return encContainer(value, ctx, (id) => encDate(value, ctx, id));
  if (value instanceof RegExp) return encContainer(value, ctx, (id) => encRegExp(value, ctx, id));
  if (value instanceof Map) return encContainer(value, ctx, (id) => encMap(value, ctx, id));
  if (value instanceof Set) return encContainer(value, ctx, (id) => encSet(value, ctx, id));
  if (value instanceof Error) return encContainer(value, ctx, (id) => encError(value, ctx, id));
  return encContainer(value, ctx, (id) => encObject(value, ctx, id));
}

// 编码一个值：任何一步失败都不向外抛（顶层再兜一层），失败处留下 ["fail"] 标记。
export function encodeValue(value) {
  const ctx = encodeContext();
  try {
    return enc(value, ctx);
  } catch {
    return [TAG.failure];
  }
}

// —— 解码 ——
// —— 解码 ——

const VIEW_CONSTRUCTORS = new Map(
  [
    "Int8Array",
    "Uint8Array",
    "Uint8ClampedArray",
    "Int16Array",
    "Uint16Array",
    "Int32Array",
    "Uint32Array",
    "Float16Array",
    "Float32Array",
    "Float64Array",
    "BigInt64Array",
    "BigUint64Array",
  ]
    .filter((name) => typeof globalThis[name] === "function")
    .map((name) => [name, globalThis[name]]),
);

// cause／errors 的「缺席」标记：任何真实的值都不会编码成 ["absent"]。
const isAbsent = (node) => Array.isArray(node) && node[0] === TAG.absent;

const decKey = (keyEnc) => {
  if (typeof keyEnc === "string") return keyEnc;
  if (!Array.isArray(keyEnc) || keyEnc[0] !== TAG.symbolKey) throw malformed();
  // Symbol 键按描述文字还原（canonical 按描述文字比较键）；描述为 undefined 与空串是两种键。
  if (Array.isArray(keyEnc[1]) && keyEnc[1][0] === TAG.undefined) return Symbol();
  if (typeof keyEnc[1] !== "string") throw malformed();
  return Symbol(keyEnc[1]);
};

// 属性条目还原：数据属性按记录的可枚举标记定义；访问器定义不做事的 get/set（canonical 只记「是取值器」，
// 不执行也不比较返回值）。
const applyProps = (target, props, ctx) => {
  if (!Array.isArray(props)) throw malformed();
  for (const prop of props) {
    if (!Array.isArray(prop) || prop.length !== 3) throw malformed();
    const [keyEnc, flag, valueEnc] = prop;
    const key = decKey(keyEnc);
    const enumerable = flag === 1;
    const accessor = Array.isArray(valueEnc) && valueEnc[0] === TAG.accessor;
    const existing = Object.getOwnPropertyDescriptor(target, key);
    if (existing && !existing.configurable) {
      // 内建对象带不可配置的自有数据属性（如 RegExp 的 lastIndex）：可写时按值赋，其余（访问器、不可写）
      // 在解码侧造不出来，判解码失败。
      if (
        existing.get === undefined &&
        existing.set === undefined &&
        existing.writable &&
        !accessor
      ) {
        target[key] = dec(valueEnc, ctx);
        continue;
      }
      throw malformed();
    }
    Object.defineProperty(target, key, {
      ...(accessor
        ? {
            get: () => undefined,
            set: () => {},
          }
        : { value: dec(valueEnc, ctx), writable: true }),
      enumerable,
      configurable: true,
    });
  }
};

const decBytes = (node) => {
  if (!Array.isArray(node)) throw malformed();
  return new Uint8Array(
    node.map((byte) => {
      if (!Number.isInteger(byte) || byte < 0 || byte > 255) throw malformed();
      return byte;
    }),
  );
};

function dec(node, ctx) {
  if (node === null) return null;
  const type = typeof node;
  if (type === "string" || type === "number" || type === "boolean") return node;
  if (!Array.isArray(node) || node.length === 0 || typeof node[0] !== "string") throw malformed();
  const [tag] = node;
  switch (tag) {
    case TAG.undefined:
      return undefined;
    case TAG.negativeZero:
      return -0;
    case TAG.nan:
      return NaN;
    case TAG.infinity:
      return Number.POSITIVE_INFINITY;
    case TAG.negativeInfinity:
      return Number.NEGATIVE_INFINITY;
    case TAG.bigint: {
      if (typeof node[1] !== "string") throw malformed();
      try {
        return BigInt(node[1]);
      } catch {
        throw malformed();
      }
    }
    case TAG.reference: {
      const target = ctx.refs.get(node[1]);
      if (target === undefined) throw malformed();
      return target;
    }
    case TAG.failure:
      // 失败标记：记一笔就够（decodeCell 据此判 ok 为假），这个位置的值不参与比较。
      ctx.failed = true;
      return undefined;
    case TAG.boxedNumber:
      return new Number(dec(node[1], ctx));
    case TAG.boxedString:
      return new String(dec(node[1], ctx));
    case TAG.boxedBoolean:
      return new Boolean(dec(node[1], ctx));
    case TAG.boxedBigInt: {
      if (typeof node[1] !== "string") throw malformed();
      try {
        return Object(BigInt(node[1]));
      } catch {
        throw malformed();
      }
    }
    case TAG.array: {
      const [, id, items, props] = node;
      if (!Array.isArray(items)) throw malformed();
      const array = [];
      ctx.refs.set(id, array);
      for (let index = 0; index < items.length; index += 1) {
        const item = items[index];
        // 空位标记：不下标赋值，保留 hole（显式 undefined 与数组空位是两种值）。
        if (Array.isArray(item) && item[0] === TAG.hole) continue;
        array[index] = dec(item, ctx);
      }
      array.length = items.length;
      applyProps(array, props, ctx);
      return array;
    }
    case TAG.object: {
      const [, id, protoEnc, props] = node;
      const target =
        protoEnc === 0
          ? {}
          : protoEnc === 1
            ? Object.create(null)
            : Object.create({ constructor: { name: String(protoEnc) } });
      ctx.refs.set(id, target);
      applyProps(target, props, ctx);
      return target;
    }
    case TAG.map: {
      const [, id, entries, props] = node;
      if (!Array.isArray(entries)) throw malformed();
      const map = new Map();
      ctx.refs.set(id, map);
      for (const entry of entries) {
        if (!Array.isArray(entry) || entry.length !== 2) throw malformed();
        map.set(dec(entry[0], ctx), dec(entry[1], ctx));
      }
      applyProps(map, props, ctx);
      return map;
    }
    case TAG.set: {
      const [, id, items, props] = node;
      if (!Array.isArray(items)) throw malformed();
      const set = new Set();
      ctx.refs.set(id, set);
      for (const item of items) set.add(dec(item, ctx));
      applyProps(set, props, ctx);
      return set;
    }
    case TAG.date: {
      const [, id, timeEnc, props] = node;
      const date = new Date(dec(timeEnc, ctx));
      ctx.refs.set(id, date);
      applyProps(date, props, ctx);
      return date;
    }
    case TAG.regexp: {
      const [, id, source, flags, props] = node;
      if (typeof source !== "string" || typeof flags !== "string") throw malformed();
      // 非法的 source／flags 组合在这里抛（手工构造的报告才可能出现）：decodeCell 接住后判 DIFF。
      const regexp = new RegExp(source, flags);
      ctx.refs.set(id, regexp);
      applyProps(regexp, props, ctx);
      return regexp;
    }
    case TAG.error: {
      const [, id, name, message, causeEnc, errorsEnc, extras] = node;
      if (typeof name !== "string" || typeof message !== "string") throw malformed();
      const error = new Error(message);
      ctx.refs.set(id, error);
      error.name = name;
      if (!isAbsent(causeEnc)) error.cause = dec(causeEnc, ctx);
      if (!isAbsent(errorsEnc)) error.errors = dec(errorsEnc, ctx);
      applyProps(error, extras, ctx);
      return error;
    }
    case TAG.view: {
      const [, ctorName, byteLength, bytes] = node;
      if (typeof ctorName !== "string" || typeof byteLength !== "number") throw malformed();
      const covered = decBytes(bytes);
      // 字节数组就是视图覆盖的那一段：长度必须与 byteLength 一致（手工改过的报告才会不一致）。
      if (byteLength !== covered.length) throw malformed();
      if (ctorName === "Buffer") return Buffer.from(covered);
      if (ctorName === "DataView") return new DataView(covered.buffer, 0, byteLength);
      const ctor = VIEW_CONSTRUCTORS.get(ctorName);
      if (!ctor) throw malformed();
      return new ctor(covered.buffer);
    }
    case TAG.arrayBuffer:
      return decBytes(node[1]).buffer;
    case TAG.sharedArrayBuffer: {
      const covered = decBytes(node[1]);
      const sab = new SharedArrayBuffer(covered.length);
      new Uint8Array(sab).set(covered);
      return sab;
    }
    default:
      // hole／acc／absent／sym 只能出现在固定位置（由各自的消费方消费），单独作为值出现即非法。
      throw malformed();
  }
}

// 解码一个编码值（第 18 步每一格调一次）：{ ok: true, value }；编码树里有失败标记、解码抛出（编码被改动、
// 构造名不在已知视图清单、过深嵌套的 RangeError）→ { ok: false }，不向外抛——比较格见到 ok 为假直接判 DIFF。
// 失败标记在解码走到的那一刻记进 ctx.failed，不需要在解码后的值上再走一遍（解码后的值上有取值器与视图，
// 再走一遍既慢又要小心不执行取值器）。
export function decodeCell(encoded) {
  const ctx = { refs: new Map(), failed: false };
  try {
    const value = dec(encoded, ctx);
    return ctx.failed ? { ok: false } : { ok: true, value };
  } catch {
    return { ok: false };
  }
}
