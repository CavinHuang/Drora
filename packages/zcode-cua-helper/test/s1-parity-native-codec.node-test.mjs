// 矩阵探针返回值的无损编码（native/reverse/parity/win-parity-value-codec.mjs）的用例。
// 修复原因（2026-12-12，台账 114 第四轮返修，第四次独立复核第 3 条）：探针原先按 JSON 编码返回值，值为 undefined 的
// 自有键、NaN 对 null、-0 对 0、嵌套 Buffer 对同形普通对象都被抹平。规格的证明方式（win 规格 §14.1 第 13 条）：
// 对每一种可克隆的类型各给「应相等」与「应不等」的样本，编码再解码后的值与原值在共用模块的 canonical 意义下逐字相等；
// 通道（这里是报告文件，JSON 文本）能送达的差异都必须判不等。
import assert from "node:assert/strict";
import { test } from "node:test";

const codec = () => import("../native/reverse/parity/win-parity-value-codec.mjs");
const parity = () => import("../native/reverse/parity/win-parity-isolated-results.mjs");

const sparse = () => {
  const array = [1, undefined, 3];
  delete array[1];
  return array;
};
const explicitUndefined = () => [1, undefined, 3];
const withExtra = (target, key, value) => {
  target[key] = value;
  return target;
};
const nonEnumerable = (object, key, value) => {
  Object.defineProperty(object, key, { value, enumerable: false });
  return object;
};
class Instance {
  constructor() {
    this.a = 1;
  }
}
const cyclic = (shape) => {
  const a = { n: 1 };
  if (shape === "direct") a.self = a;
  if (shape === "nested") {
    a.wrapper = {};
    a.wrapper.self = a;
  }
  return a;
};
// 各层自有属性的可枚举标记：每层一项，键=标记（1 可枚举、0 不可枚举）按自有键的顺序列出，子属性值接在后面。
// 回到祖先处给空项（沿遍历路径判循环；共享引用两侧都按各自的访问次数列出）。只用来核对「解码后的标记与原值
// 一致」，不参与相等判定。
const enumerability = (value, ancestors = new Set()) => {
  if (value === null || typeof value !== "object" || value instanceof Error || ancestors.has(value))
    return [[]];
  ancestors.add(value);
  const descriptors = Reflect.ownKeys(value).map((key) => [
    typeof key === "symbol" ? `symbol:${String(key.description)}` : key,
    Object.getOwnPropertyDescriptor(value, key),
  ]);
  const result = [
    descriptors.map(([key, descriptor]) => `${key}=${descriptor.enumerable ? 1 : 0}`).join(","),
    ...descriptors.flatMap(([, descriptor]) =>
      "value" in descriptor ? enumerability(descriptor.value, ancestors) : [[]],
    ),
  ];
  ancestors.delete(value);
  return result;
};
// [标签, a 工厂, b 工厂, 解码后应相等?]
const pairs = [
  // 原始值。
  ["-0", () => -0, () => -0, true],
  ["-0 对 0", () => -0, () => 0, false],
  ["NaN", () => NaN, () => NaN, true],
  ["NaN 对 null", () => NaN, () => null, false],
  ["Infinity 对 -Infinity", () => Infinity, () => -Infinity, false],
  ["undefined", () => undefined, () => undefined, true],
  ["undefined 对缺键", () => ({ a: undefined }), () => ({}), false],
  ["bigint", () => BigInt(1), () => BigInt(1), true],
  ["bigint 值不同", () => BigInt(1), () => BigInt(2), false],
  ["bigint 对同值数字", () => BigInt(1), () => 1, false],
  ["数字对同值字符串", () => 1, () => "1", false],
  ["布尔对字符串", () => true, () => "true", false],
  ["null 对 undefined", () => null, () => undefined, false],
  ["字符串", () => "x", () => "x", true],
  ["字符串不同", () => "x", () => "y", false],
  // 字符串的内容像编码记号也不会被误认：值位置上的记号一定是数组，字符串原样是字符串。
  ["像失败标记的字符串", () => "fail", () => "fail", true],
  ["像元组的字符串", () => '["u"]', () => '["u"]', true],
  ["像元组的字符串对 undefined", () => '["u"]', () => undefined, false],
  ["数组里放着字符串 u", () => ["u"], () => ["u"], true],
  [
    "数组里放着字符串 u 对空位",
    () => ["u"],
    () => {
      const a = ["u"];
      delete a[0];
      return a;
    },
    false,
  ],
  ["属性名叫 fail", () => ({ fail: 1 }), () => ({ fail: 1 }), true],
  ["属性名叫 fail 对没有这个属性", () => ({ fail: 1 }), () => ({}), false],
  ["lone surrogate 字符串", () => "\ud800x", () => "\ud800x", true],
  ["lone surrogate 字符串不同", () => "\ud800x", () => "\udc00x", false],
  // 装箱的原始值。
  ["装箱 Number", () => Object(1), () => Object(1), true],
  ["装箱 Number 值不同", () => Object(1), () => Object(2), false],
  ["装箱 Number 对原始值", () => Object(1), () => 1, false],
  ["装箱 NaN 对装箱 0", () => Object(NaN), () => Object(0), false],
  ["装箱 String 值不同", () => Object("a"), () => Object("b"), false],
  ["装箱 Boolean 值不同", () => Object(true), () => Object(false), false],
  ["装箱 BigInt 值不同", () => Object(BigInt(1)), () => Object(BigInt(2)), false],
  // 数组。
  ["数组", () => [1, "a", null], () => [1, "a", null], true],
  ["数组空位", () => sparse(), () => sparse(), true],
  ["数组空位对 undefined", () => sparse(), () => explicitUndefined(), false],
  ["数组字符串键自有属性", () => withExtra([1], "x", 1), () => withExtra([1], "x", 1), true],
  ["数组字符串键自有属性不同", () => withExtra([1], "x", 1), () => withExtra([1], "x", 2), false],
  ["数组 Symbol 键有无不同", () => withExtra([1], Symbol("k"), 1), () => [1], false],
  ["数组上 4294967295 属性", () => withExtra([1], "4294967295", 7), () => [1], false],
  [
    "尾部空位",
    () => {
      const a = [1];
      a.length = 3;
      return a;
    },
    () => [1],
    false,
  ],
  // 视图与缓冲区。
  ["Uint8Array", () => new Uint8Array([1, 0]), () => new Uint8Array([1, 0]), true],
  ["Uint8Array 字节不同", () => new Uint8Array([1, 0]), () => new Uint8Array([1, 1]), false],
  ["Uint16Array", () => new Uint16Array([258]), () => new Uint16Array([258]), true],
  ["Uint16Array 字节不同", () => new Uint16Array([258]), () => new Uint16Array([259]), false],
  ["Float64Array 字节不同", () => new Float64Array([1]), () => new Float64Array([1.5]), false],
  ["类型名不同", () => new Uint8Array([1]), () => new Int8Array([1]), false],
  ["Buffer", () => Buffer.from([1, 0]), () => Buffer.from([1, 0]), true],
  ["Buffer 字节不同", () => Buffer.from([1, 0]), () => Buffer.from([1, 1]), false],
  ["Buffer 对同字节 Uint8Array", () => Buffer.from([1]), () => new Uint8Array([1]), false],
  [
    "嵌套 Buffer 对同形普通对象",
    () => ({ data: Buffer.from([1, 2]) }),
    () => ({ data: { type: "Buffer", data: [1, 2] } }),
    false,
  ],
  [
    "DataView",
    () => new DataView(new Uint8Array([9, 1, 0]).buffer, 1, 2),
    () => new DataView(new Uint8Array([9, 1, 0]).buffer, 1, 2),
    true,
  ],
  [
    "DataView 覆盖的字节不同",
    () => new DataView(new Uint8Array([1, 0]).buffer),
    () => new DataView(new Uint8Array([1, 1]).buffer),
    false,
  ],
  [
    "带 byteOffset 的视图",
    () => new Uint8Array(new Uint8Array([9, 1, 0]).buffer, 1, 2),
    () => new Uint8Array([1, 0]),
    true,
  ],
  ["ArrayBuffer", () => new Uint8Array([1, 0]).buffer, () => new Uint8Array([1, 0]).buffer, true],
  [
    "ArrayBuffer 字节不同",
    () => new Uint8Array([1, 0]).buffer,
    () => new Uint8Array([1, 1]).buffer,
    false,
  ],
  ["SharedArrayBuffer", () => new SharedArrayBuffer(4), () => new SharedArrayBuffer(4), true],
  [
    "SharedArrayBuffer 字节不同",
    () => new SharedArrayBuffer(4),
    () => {
      const sab = new SharedArrayBuffer(4);
      new Uint8Array(sab)[0] = 1;
      return sab;
    },
    false,
  ],
  [
    "SharedArrayBuffer 对 ArrayBuffer",
    () => new SharedArrayBuffer(4),
    () => new ArrayBuffer(4),
    false,
  ],
  // Date／RegExp／Map／Set。
  ["Date", () => new Date(5), () => new Date(5), true],
  ["Date 时间值不同", () => new Date(5), () => new Date(6), false],
  ["无效 Date", () => new Date(NaN), () => new Date(NaN), true],
  ["Date 额外自有属性", () => withExtra(new Date(5), "x", 1), () => new Date(5), false],
  ["RegExp", () => /ab/gi, () => /ab/gi, true],
  ["RegExp 标志不同", () => /ab/gi, () => /ab/g, false],
  ["RegExp lastIndex 不同", () => withExtra(/ab/g, "lastIndex", 1), () => /ab/g, false],
  ["Map", () => new Map([["k", 1]]), () => new Map([["k", 1]]), true],
  ["Map 值不同", () => new Map([["k", 1]]), () => new Map([["k", 2]]), false],
  ["Map 对象键不同", () => new Map([[{ a: 1 }, 1]]), () => new Map([[{ a: 2 }, 1]]), false],
  [
    "Map 顺序不同",
    () =>
      new Map([
        ["a", 1],
        ["b", 2],
      ]),
    () =>
      new Map([
        ["b", 2],
        ["a", 1],
      ]),
    false,
  ],
  ["Map 对空对象", () => new Map([["k", 1]]), () => ({}), false],
  ["Set", () => new Set([1, 2]), () => new Set([1, 2]), true],
  ["Set 顺序不同", () => new Set([1, 2]), () => new Set([2, 1]), false],
  // Error。
  ["Error", () => new TypeError("a"), () => new TypeError("a"), true],
  ["Error name 不同", () => new TypeError("a"), () => new RangeError("a"), false],
  ["Error message 不同", () => new TypeError("a"), () => new TypeError("b"), false],
  [
    "Error cause 相同",
    () => new Error("a", { cause: 1 }),
    () => new Error("a", { cause: 1 }),
    true,
  ],
  [
    "Error cause 不同",
    () => new Error("a", { cause: 1 }),
    () => new Error("a", { cause: 2 }),
    false,
  ],
  [
    "Error 有 cause 对无 cause",
    () => new Error("a", { cause: undefined }),
    () => new Error("a"),
    false,
  ],
  [
    "AggregateError",
    () => new AggregateError([new TypeError("x")], "m"),
    () => new AggregateError([new TypeError("x")], "m"),
    true,
  ],
  [
    "AggregateError errors 不同",
    () => new AggregateError([new TypeError("x")], "m"),
    () => new AggregateError([new TypeError("y")], "m"),
    false,
  ],
  [
    "Error 自有可枚举属性 code 不同",
    () => withExtra(new Error("a"), "code", "ERR_X"),
    () => withExtra(new Error("a"), "code", "ERR_Y"),
    false,
  ],
  ["Error 对普通对象", () => new Error("a"), () => ({ name: "Error", message: "a" }), false],
  // 其它对象：全部自有属性（含不可枚举与 Symbol 键，键序算差）；取值器；原型。
  ["对象", () => ({ a: 1, b: [1, { c: null }] }), () => ({ a: 1, b: [1, { c: null }] }), true],
  ["键序不同", () => ({ a: 1, b: 2 }), () => ({ b: 2, a: 1 }), false],
  [
    "不可枚举自有属性",
    () => nonEnumerable({ a: 1 }, "hidden", 1),
    () => nonEnumerable({ a: 1 }, "hidden", 1),
    true,
  ],
  ["不可枚举自有属性不同", () => nonEnumerable({ a: 1 }, "hidden", 1), () => ({ a: 1 }), false],
  // 可枚举标记照记（往返后属性的 enumerable 不变），但 canonical 不看可枚举性——两边都不把这一项算作差异。
  ["可枚举标记不同（不算差）", () => nonEnumerable({ a: 1 }, "x", 1), () => ({ a: 1, x: 1 }), true],
  ["Symbol 键属性", () => withExtra({}, Symbol("k"), 1), () => withExtra({}, Symbol("k"), 1), true],
  ["Symbol 键有无不同", () => withExtra({}, Symbol("k"), 1), () => ({}), false],
  [
    "Symbol 键描述不同",
    () => withExtra({}, Symbol("k"), 1),
    () => withExtra({}, Symbol("j"), 1),
    false,
  ],
  [
    "取值器",
    () => ({
      get x() {
        return 1;
      },
    }),
    () => ({
      get x() {
        return 2;
      },
    }),
    true,
  ],
  [
    "取值器对数据属性",
    () => ({
      get x() {
        return 1;
      },
    }),
    () => ({ x: 1 }),
    false,
  ],
  [
    "__proto__ 作为自有数据属性",
    () =>
      Object.defineProperty({}, "__proto__", {
        value: 1,
        enumerable: true,
        writable: true,
        configurable: true,
      }),
    () => ({ __proto__: null }),
    false,
  ],
  ["类实例", () => new Instance(), () => new Instance(), true],
  ["类实例对普通对象", () => new Instance(), () => ({ a: 1 }), false],
  ["null 原型", () => Object.create(null), () => Object.create(null), true],
  ["null 原型对普通对象", () => Object.create(null), () => ({}), false],
  // 循环引用。
  ["循环图相同", () => cyclic("direct"), () => cyclic("direct"), true],
  ["循环图不同", () => cyclic("direct"), () => cyclic("nested"), false],
  [
    "循环数组",
    () => {
      const a = [1];
      a[1] = a;
      return a;
    },
    () => {
      const a = [1];
      a[1] = a;
      return a;
    },
    true,
  ],
  [
    "循环 Map",
    () => {
      const m = new Map();
      m.set("self", m);
      return m;
    },
    () => {
      const m = new Map();
      m.set("self", m);
      return m;
    },
    true,
  ],
  [
    "共享引用按复制处理",
    () => {
      const s = { s: 1 };
      return { a: s, b: s };
    },
    () => ({ a: { s: 1 }, b: { s: 1 } }),
    true,
  ],
  // 元素的 ref：解码之后由共用模块归一（代次与指针段不算差，静态部分算差）。
  [
    "元素 ref 代次不同",
    () => [{ ref: "rt:3:1-2:generation:7" }],
    () => [{ ref: "rt:3:1-2:generation:9" }],
    true,
  ],
  [
    "元素 ref 指针段不同",
    () => [{ ref: "ptr:5:0xABC:generation:1" }],
    () => [{ ref: "ptr:5:def:generation:3" }],
    true,
  ],
  [
    "元素 ref 的 pid 不同",
    () => [{ ref: "rt:3:1-2:generation:7" }],
    () => [{ ref: "rt:4:1-2:generation:7" }],
    false,
  ],
  [
    "元素 ref 对字面量占位符",
    () => [{ ref: "rt:3:1-2:generation:7" }],
    () => [{ ref: "rt:3:1-2:generation:<n>" }],
    false,
  ],
];

test("B5 无损编码：每一种类型各给应相等与应不等的样本，解码后的值与原值在 canonical 意义下逐字相等，不同的值解码后仍不同", async () => {
  const { decodeCell, encodeValue } = await codec();
  const { sameReturn } = await parity();
  let checked = 0;
  for (const [label, makeA, makeB, expected] of pairs) {
    const va = makeA();
    const vb = makeB();
    // 报告是 JSON 文本：编码结果经 JSON.stringify → JSON.parse 必须不变（lone surrogate、-0 一类的边缘在这里见分晓）。
    const rawA = encodeValue(va);
    const rawB = encodeValue(vb);
    const a = JSON.parse(JSON.stringify(rawA));
    const b = JSON.parse(JSON.stringify(rawB));
    assert.deepEqual(a, rawA, `${label}（a 的编码经 JSON 往返不变）`);
    assert.deepEqual(b, rawB, `${label}（b 的编码经 JSON 往返不变）`);
    const left = decodeCell(a);
    const right = decodeCell(b);
    assert.equal(left.ok, true, `${label}（a 解码成功）`);
    assert.equal(right.ok, true, `${label}（b 解码成功）`);
    // 编码再解码后的值与原值整体等价（两侧样本都查）。
    assert.equal(sameReturn(left.value, va), true, `${label}（a 往返后与原值相等）`);
    assert.equal(sameReturn(right.value, vb), true, `${label}（b 往返后与原值相等）`);
    // 可枚举标记原样还原（提交前变异检查补）：canonical 不看可枚举性，上面的往返相等查不出标记的丢失——解码侧是按
    // 记录的标记定义属性的，这里单独核对每一层自有属性的标记。Error 不查（解码侧的 name 是自有属性，与内建异常的
    // 继承属性不同，canonical 也不看它的可枚举性）。
    assert.deepEqual(enumerability(left.value), enumerability(va), `${label}（a 的可枚举标记）`);
    assert.deepEqual(enumerability(right.value), enumerability(vb), `${label}（b 的可枚举标记）`);
    // 应相等的解码后相等，应不等的解码后两个方向都不等。
    assert.deepEqual(
      [sameReturn(left.value, right.value), sameReturn(right.value, left.value)],
      [expected, expected],
      label,
    );
    checked += 1;
  }
  assert.equal(checked, pairs.length);
});

test("B5 不能编码的值留失败标记：解码返回 ok 为假、不向外抛——两侧相同的失败不会判相等", async () => {
  const { decodeCell, encodeValue } = await codec();
  const hostile = () =>
    new Proxy(
      {},
      {
        ownKeys: () => {
          throw new TypeError("trap");
        },
      },
    );
  const detached = (make) => {
    const view = make();
    structuredClone(view.buffer, { transfer: [view.buffer] });
    return view;
  };
  for (const [label, value] of [
    ["函数", { v: () => 1 }],
    ["两个不同的函数", { v: () => 2 }],
    ["Symbol 值", { v: Symbol("s") }],
    ["Promise", { v: Promise.resolve(1) }],
    ["WeakMap", { v: new WeakMap() }],
    ["trap 抛错的 Proxy", hostile()],
    ["另一个 trap 抛同一种异常的 Proxy", hostile()],
    ["已 detach 的缓冲区", detached(() => new Uint8Array(2))],
  ]) {
    let encoded;
    assert.doesNotThrow(() => {
      encoded = encodeValue(value);
    }, label);
    assert.equal(JSON.parse(JSON.stringify(encoded)).flat(Infinity).includes("fail"), true, label);
    assert.deepEqual(decodeCell(encoded), { ok: false }, label);
  }
  // 过深嵌套：编码或解码总有一端溢出，接住后是 ok 为假，不向外抛。
  const deep = {};
  let cursor = deep;
  for (let index = 0; index < 100000; index += 1) {
    cursor.n = {};
    cursor = cursor.n;
  }
  let result;
  assert.doesNotThrow(() => {
    result = decodeCell(JSON.parse(JSON.stringify(encodeValue(deep))));
  });
  assert.deepEqual(result, { ok: false });
});

test("B5 被改动过的编码解码失败（ok 为假、不抛），不会被读成某个真实的值", async () => {
  const { decodeCell } = await codec();
  for (const [label, node] of [
    ["未知的记号", ["nope"]],
    ["空数组", []],
    ["只允许出现在固定位置的 hole", ["hole"]],
    ["只允许出现在固定位置的 absent", ["absent"]],
    ["只允许出现在固定位置的 sym", ["sym", "k"]],
    ["只允许出现在固定位置的 acc", ["acc"]],
    ["回引指向不存在的编号", ["ref", 99]],
    ["数组的条目不是数组", ["arr", 0, "x", []]],
    ["视图的构造名不在清单里", ["view", "Nope", 1, [1]]],
    ["视图的字节越界", ["view", "Uint8Array", 1, [300]]],
    ["视图的 byteLength 与字节数不一致", ["view", "Uint8Array", 2, [1]]],
    ["bigint 不是数字串", ["bigint", "x"]],
    ["Symbol 键的描述不是字符串", ["obj", 0, 0, [[["sym", 5], 1, 1]]]],
    ["正则的 source 非法", ["regexp", 0, "(", "g", []]],
    ["对象的属性条目长度不对", ["obj", 0, 0, [["k", 1]]]],
    ["Error 的 name 不是字符串", ["err", 0, 5, "m", ["absent"], ["absent"], []]],
  ]) {
    let outcome;
    assert.doesNotThrow(() => {
      outcome = decodeCell(node);
    }, label);
    assert.deepEqual(outcome, { ok: false }, label);
  }
});

test("B5 报告顶层标记：$encoding 的键名与取值是固定字面量", async () => {
  const { ENCODING_KEY, REPORT_ENCODING } = await codec();
  assert.equal(ENCODING_KEY, "$encoding");
  assert.equal(REPORT_ENCODING, "parity-value-v1");
});
