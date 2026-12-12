// 两个工具共用的整体序列化、ref 归一、SuiteError 识别与形态校验器（win-parity-isolated-results.mjs）的本文件穷尽用例。
// 修复原因（2026-12-12，台账 114 第四轮返修，第四次独立复核第 1、2 条）：此前的归一把畸形 ref 归一成合法的
//（字面量占位符与合法 ref 碰撞），序列化丢掉装箱数值、数组自有属性、Error 的 cause、循环对象这些通道能送达的
// 差异，describeError 只凭 name === "SuiteError" 认工具自己的报错；第四次独立复核第 4 条要「等值与形态同时检查」，
// 形态校验器（SHAPE_CHECKS／arrayShapeIssues）从两个工具各自的表达式收拢到这个单一出处，这里按形态逐个覆盖。
// 与真实 IPC 通道（serialization: "advanced"）的往返用例在 s1-parity-native-value-ipc.node-test.mjs。
import assert from "node:assert/strict";
import { test } from "node:test";

const reverse = "../native/reverse/";
const parity = () => import(reverse + "parity/win-parity-isolated-results.mjs");
const fresh = (make) => make();
const sparse = () => {
  const array = [1, undefined, 3];
  delete array[1];
  return array;
};
const explicitUndefined = () => [1, undefined, 3];
const withExtra = (array, key, value) => {
  array[key] = value;
  return array;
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
  const a = {};
  if (shape === "direct") a.self = a;
  if (shape === "nested") {
    a.wrapper = {};
    a.wrapper.self = a;
  }
  return a;
};

test("B8 整体序列化穷尽每一种值：各给「应相等」与「应不等」的样本，两个方向都判一致", async () => {
  const { sameReturn } = await parity();
  const same = (a, b) => [sameReturn(a, b), sameReturn(b, a)];
  for (const [label, makeA, makeB, expected] of [
    // 「空对象」样本一律写成 () => ({})：() => {} 是返回 undefined 的函数体，不是对象。本轮第一版有 4 条样本
    //（对缺键、Date、Map、null 原型各自「对空对象」）踩了这个坑，实际比的是「对 undefined」——施工方核查时改正。
    // 数字：-0、NaN、±Infinity 各自分开。
    ["-0", () => -0, () => -0, true],
    ["-0 对 0", () => -0, () => 0, false],
    ["NaN", () => NaN, () => NaN, true],
    ["NaN 对 null", () => NaN, () => null, false],
    ["Infinity 对 -Infinity", () => Infinity, () => -Infinity, false],
    ["undefined 对缺键", () => ({ a: undefined }), () => ({}), false],
    ["undefined 值的键", () => ({ a: undefined }), () => ({ a: undefined }), true],
    ["bigint", () => BigInt(1), () => BigInt(1), true],
    ["bigint 值不同", () => BigInt(1), () => BigInt(2), false],
    ["bigint 对同值数字", () => BigInt(1), () => 1, false],
    // 装箱的原始值：按构造名与内部值。
    ["装箱 Number", () => Object(1), () => Object(1), true],
    ["装箱 Number 值不同", () => Object(1), () => Object(2), false],
    ["装箱 Number 对原始值", () => Object(1), () => 1, false],
    ["装箱 String", () => Object("a"), () => Object("a"), true],
    ["装箱 String 值不同", () => Object("a"), () => Object("b"), false],
    ["装箱 Boolean", () => Object(true), () => Object(true), true],
    ["装箱 Boolean 值不同", () => Object(true), () => Object(false), false],
    ["装箱 BigInt", () => Object(BigInt(1)), () => Object(BigInt(1)), true],
    ["装箱 BigInt 值不同", () => Object(BigInt(1)), () => Object(BigInt(2)), false],
    // 数组：空位单独记号；其它自有属性（字符串键与 Symbol 键）参与；键序算差。
    ["数组空位", () => fresh(sparse), () => fresh(sparse), true],
    ["数组空位对 undefined", () => fresh(sparse), () => explicitUndefined(), false],
    ["数组字符串键自有属性", () => withExtra([1], "x", 1), () => withExtra([1], "x", 1), true],
    ["数组字符串键自有属性不同", () => withExtra([1], "x", 1), () => withExtra([1], "x", 2), false],
    [
      "数组 Symbol 键自有属性",
      () => withExtra([1], Symbol("k"), 1),
      () => withExtra([1], Symbol("k"), 1),
      true,
    ],
    ["数组 Symbol 键有无不同", () => withExtra([1], Symbol("k"), 1), () => [1], false],
    // Buffer、类型化数组、DataView 按构造名与覆盖的每一个字节；视图按覆盖范围（byteOffset／byteLength）取字节。
    ["Uint8Array", () => new Uint8Array([1, 0]), () => new Uint8Array([1, 0]), true],
    ["Uint8Array 字节不同", () => new Uint8Array([1, 0]), () => new Uint8Array([1, 1]), false],
    ["Float64Array", () => new Float64Array([1]), () => new Float64Array([1]), true],
    ["Float64Array 字节不同", () => new Float64Array([1]), () => new Float64Array([1.5]), false],
    [
      "DataView 覆盖相同字节（byteOffset 不同）",
      () => new DataView(new Uint8Array([9, 1, 0]).buffer, 1, 2),
      () => new DataView(new Uint8Array([9, 1, 0]).buffer, 1, 2),
      true,
    ],
    [
      "DataView 覆盖相同字节、来源不同",
      () => new DataView(new Uint8Array([1, 0, 9]).buffer, 0, 2),
      () => new DataView(new Uint8Array([9, 1, 0]).buffer, 1, 2),
      true,
    ],
    [
      "DataView 覆盖的字节不同",
      () => new DataView(new Uint8Array([1, 0]).buffer),
      () => new DataView(new Uint8Array([1, 1]).buffer),
      false,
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
    ["Buffer", () => Buffer.from([1, 0]), () => Buffer.from([1, 0]), true],
    ["Buffer 字节不同", () => Buffer.from([1, 0]), () => Buffer.from([1, 1]), false],
    [
      "Buffer 对同字节 Uint8Array（类型名不同）",
      () => Buffer.from([1]),
      () => new Uint8Array([1]),
      false,
    ],
    // 视图的记号固定以 View 开头：类型名取自构造函数，把 Uint8Array 的子类命名为 Date 也撞不上 <Date:5>。
    [
      "视图子类与别的类型同名",
      () => new (class Date extends Uint8Array {})([5]),
      () => new Date(5),
      false,
    ],
    // Date／RegExp 按时间值／来源与标志；内建对象上的额外自有可枚举属性也参与。
    ["Date", () => new Date(5), () => new Date(5), true],
    ["Date 时间值不同", () => new Date(5), () => new Date(6), false],
    ["Date 对空对象", () => new Date(1), () => ({}), false],
    ["Date 额外自有属性", () => withExtra(new Date(5), "x", 1), () => new Date(5), false],
    ["RegExp", () => /ab/gi, () => /ab/gi, true],
    ["RegExp 标志不同", () => /ab/gi, () => /ab/g, false],
    ["RegExp 来源不同", () => /ab/g, () => /ac/g, false],
    // Map、Set 按条目（键与值递归）与插入顺序。
    ["Map", () => new Map([["k", 1]]), () => new Map([["k", 1]]), true],
    ["Map 值不同", () => new Map([["k", 1]]), () => new Map([["k", 2]]), false],
    ["Map 对象键相同", () => new Map([[{ a: 1 }, 1]]), () => new Map([[{ a: 1 }, 1]]), true],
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
    ["Set 条目不同", () => new Set([1]), () => new Set([2]), false],
    ["Set 顺序不同", () => new Set([1, 2]), () => new Set([2, 1]), false],
    // Error：name、message、cause、errors 与自有可枚举属性；两个 name 不同判不等；stack 不参与。
    ["Error", () => new TypeError("a"), () => new TypeError("a"), true],
    ["Error message 不同", () => new TypeError("a"), () => new TypeError("b"), false],
    ["Error name 不同", () => new TypeError("a"), () => new RangeError("a"), false],
    ["Error cause", () => new Error("a", { cause: 1 }), () => new Error("a", { cause: 1 }), true],
    [
      "Error cause 不同",
      () => new Error("a", { cause: 1 }),
      () => new Error("a", { cause: 2 }),
      false,
    ],
    ["Error 有 cause 对无 cause", () => new Error("a", { cause: 1 }), () => new Error("a"), false],
    [
      "Error cause 链",
      () => new Error("a", { cause: new TypeError("b") }),
      () => new Error("a", { cause: new TypeError("b") }),
      true,
    ],
    [
      "Error errors",
      () => new AggregateError([new TypeError("x")], "m"),
      () => new AggregateError([new TypeError("x")], "m"),
      true,
    ],
    [
      "Error errors 不同",
      () => new AggregateError([new TypeError("x")], "m"),
      () => new AggregateError([new TypeError("y")], "m"),
      false,
    ],
    // 其它对象：全部自有属性（含不可枚举与 Symbol 键，键序算差）；取值器对数据属性；原型。
    [
      "不可枚举自有属性",
      () => nonEnumerable({ a: 1 }, "hidden", 1),
      () => nonEnumerable({ a: 1 }, "hidden", 1),
      true,
    ],
    ["不可枚举自有属性不同", () => nonEnumerable({ a: 1 }, "hidden", 1), () => ({ a: 1 }), false],
    [
      "Symbol 键属性",
      () => withExtra({}, Symbol("k"), 1),
      () => withExtra({}, Symbol("k"), 1),
      true,
    ],
    ["Symbol 键有无不同", () => withExtra({}, Symbol("k"), 1), () => ({}), false],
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
    ["键序不同", () => ({ a: 1, b: 2 }), () => ({ b: 2, a: 1 }), false],
    ["类实例", () => new Instance(), () => new Instance(), true],
    ["类实例对普通对象", () => new Instance(), () => ({ a: 1 }), false],
    ["null 原型", () => Object.create(null), () => Object.create(null), true],
    ["null 原型对普通对象", () => Object.create(null), () => ({}), false],
    // 循环引用：结构相同的循环图相等、不同的不等；不能克隆送达的值只记类型。
    ["循环图相同", () => cyclic("direct"), () => cyclic("direct"), true],
    ["循环图不同", () => cyclic("direct"), () => cyclic("nested"), false],
    ["函数", () => () => 1, () => () => 2, true],
    ["Symbol 值", () => Symbol("a"), () => Symbol("a"), true],
    ["Symbol 值对字符串", () => Symbol("a"), () => "a", false],
    ["Promise", () => Promise.resolve(1), () => Promise.resolve(2), true],
    ["WeakMap 对 WeakSet", () => new WeakMap(), () => new WeakSet(), false],
  ]) {
    const a = makeA();
    const b = makeB();
    assert.deepEqual(same(a, b), [expected, expected], label);
  }
});

test("B8 原型记号：普通对象不记、null 原型记 null、类实例记构造名（canonical 的文本形态钉住，null 原型不等于普通对象）", async () => {
  const { canonical, sameReturn } = await parity();
  assert.equal(canonical({}), "{}");
  assert.equal(canonical(Object.create(null)), "{null|}");
  assert.equal(canonical(new Instance()), '{Instance|"a":1}');
  assert.equal(sameReturn(Object.create(null), {}), false);
  assert.equal(sameReturn(Object.create(null), Object.create(null)), true);
  assert.equal(canonical(new Map()), "<Map:>");
  assert.equal(canonical(new Date(5)), "<Date:5>");
  assert.equal(canonical(new Uint8Array([5])), "<View:Uint8Array:5>");
});

test("B8 循环对象与自身比较、过深嵌套、Proxy trap、已 detach 的缓冲区都不向外抛异常：canonical 退化为记号，序列化失败过的比较判不等", async () => {
  const { canonical, sameReturn } = await parity();
  const direct = cyclic("direct");
  // 与自身比较不抛异常（第四次独立复核第 2 条：此前循环对象与自身比较抛 RangeError）。
  assert.equal(sameReturn(direct, direct), true);
  // 回引记号：结构里能看到回引，两个相同循环图输出一致。
  const marker = canonical(direct);
  assert.equal(marker.includes("循环"), true, marker);
  assert.equal(canonical(cyclic("direct")), marker);
  // 过深嵌套：canonical 不向外抛。
  const deep = {};
  let cursor = deep;
  for (let index = 0; index < 100000; index += 1) {
    cursor.n = {};
    cursor = cursor.n;
  }
  // 过深嵌套：canonical 不向外抛；序列化里有一步失败，sameReturn 就判不等——与自身比较、与同样过深的另一个值比较
  // 都不相等（两侧同样失败不算相等；施工方核查时改：第一版此时会判相等）。
  assert.equal(typeof canonical(deep), "string");
  assert.equal(sameReturn(deep, deep), false);
  assert.equal(sameReturn(deep, cyclic("direct")), false);
  assert.equal(typeof sameReturn(cyclic("direct"), cyclic("nested")), "boolean");
  // 回引记号要分回到第几层祖先（提交前变异检查补）：两个形状相同的对象，一个回引到根、一个回引到中间那层，
  // 各自与自身比较相等、互相比较不相等——记号里不带祖先编号时两者会判相等。
  const backTo = (target) => {
    const root = { mid: { back: null } };
    root.mid.back = target === "root" ? root : root.mid;
    return root;
  };
  assert.equal(sameReturn(backTo("root"), backTo("root")), true);
  assert.equal(sameReturn(backTo("mid"), backTo("mid")), true);
  assert.equal(sameReturn(backTo("root"), backTo("mid")), false);
  assert.equal(canonical(backTo("root")).includes("<循环:@0>"), true);
  assert.equal(canonical(backTo("mid")).includes("<循环:@1>"), true);
  // Proxy 的 trap 抛错：退化为记号，与空对象、与另一个同样抛错的 Proxy 都判不等。
  const hostile = () =>
    new Proxy(
      {},
      {
        ownKeys: () => {
          throw new TypeError("trap");
        },
      },
    );
  assert.equal(typeof canonical(hostile()), "string");
  assert.equal(sameReturn(hostile(), {}), false);
  assert.equal(sameReturn(hostile(), hostile()), false);
  // 已 detach 的缓冲区：读字节会抛，同样判不等、不向外抛。
  const detached = (make) => {
    const view = make();
    structuredClone(view.buffer, { transfer: [view.buffer] });
    return view;
  };
  assert.equal(
    sameReturn(
      detached(() => new Uint8Array(2)),
      detached(() => new Uint8Array(2)),
    ),
    false,
  );
});

test("B8 ref 归一只认合法格式（第四次独立复核第 1 条）：占位符字面量、缺代次、多一段都不归一，归一记号与任何原始值不等", async () => {
  const { canonical, isLegalRef, refStaticParts, sameReturn } = await parity();
  // 合法格式：rt 与 ptr（指针带与不带 0x、大小写均可）。运行时 ID 是有符号整数，可以是负数——Windows 虚拟机批次
  // r120 在真实桌面上取到的回环元素就是 "rt:9756:42-459552-4--1:generation:1"（第一版把它判成不合法）。
  const negative = "rt:9756:42-459552-4--1:generation:1";
  for (const ref of [
    "rt:12:4-5:generation:1",
    "rt:12:7:generation:1",
    negative,
    "rt:12:-1:generation:1",
    "rt:12:0-0:generation:1",
    "ptr:5:0xABC:generation:1",
    "ptr:5:abcdef:generation:1",
    "ptr:1234:00007FFA1B2C3D4E:generation:3",
  ]) {
    assert.equal(isLegalRef(ref), true, ref);
    assert.ok(refStaticParts(ref), ref);
  }
  assert.deepEqual(refStaticParts("rt:12:4-5:generation:1"), { kind: "rt", pid: "12", ids: "4-5" });
  assert.deepEqual(refStaticParts(negative), { kind: "rt", pid: "9756", ids: "42-459552-4--1" });
  assert.deepEqual(refStaticParts("ptr:5:0xABC:generation:1"), { kind: "ptr", pid: "5" });
  assert.deepEqual(refStaticParts("ptr:5:DEF:generation:2"), { kind: "ptr", pid: "5" });
  // 不合法的 ref（含第 1 条的两个占位符字面量）；负号只许出现在每段运行时 ID 的开头，不许悬空、不许出现在 pid 与代次上。
  for (const ref of [
    "rt:12:4-5:generation:<n>",
    "ptr:5:<ptr>:generation:1",
    "rt:12:4-5:generation:x",
    "rt:12:4-5",
    "rt:12:4-5:extra:generation:1",
    "ptr:5:0xABC:Window:generation:1",
    "rt:12:0x1:generation:1",
    "ptr:5:generation:1",
    ":generation:1",
    "",
    12,
    null,
    "rt:12:4-5-:generation:1",
    "rt:12:4--5-:generation:1",
    "rt:12:-:generation:1",
    "rt:12::generation:1",
    "rt:-12:4:generation:1",
    "rt:12:4-5:generation:-1",
    "rt:12:4-5:generation:+1",
    "rt:12:4_5:generation:1",
    "rt:12:4--5:extra:generation:1",
    "rt:12:4-5 :generation:1",
  ]) {
    assert.equal(isLegalRef(ref), false, String(ref));
    assert.equal(refStaticParts(ref), null, String(ref));
  }
  // 负的运行时 ID 是静态部分：两段 ID 只差一个负号就不等；代次不同仍相等。
  assert.equal(sameReturn({ ref: negative }, { ref: "rt:9756:42-459552-4--1:generation:9" }), true);
  assert.equal(sameReturn({ ref: negative }, { ref: "rt:9756:42-459552-4-1:generation:1" }), false);
  assert.equal(canonical({ ref: negative }), '{"ref":<ref:rt:9756:42-459552-4--1>}');
  // 代次与指针段不参与相等判定；静态部分（pid、ids）参与。
  assert.equal(
    sameReturn({ ref: "rt:12:4-5:generation:1" }, { ref: "rt:12:4-5:generation:9" }),
    true,
  );
  assert.equal(
    sameReturn({ ref: "ptr:5:0xABC:generation:7" }, { ref: "ptr:5:def:generation:1" }),
    true,
  );
  assert.equal(
    sameReturn({ ref: "rt:12:4-5:generation:1" }, { ref: "rt:13:4-5:generation:1" }),
    false,
  );
  assert.equal(
    sameReturn({ ref: "rt:12:4-5:generation:1" }, { ref: "rt:12:4-6:generation:1" }),
    false,
  );
  assert.equal(
    sameReturn({ ref: "rt:12:4-5:generation:1" }, { ref: "ptr:12:4-5:generation:1" }),
    false,
  );
  // 第 1 条的两个碰撞反例：字面量占位符不匹配合法格式，原样参与比较，与归一后的合法 ref 判不等。
  assert.equal(
    sameReturn({ ref: "rt:12:4-5:generation:1" }, { ref: "rt:12:4-5:generation:<n>" }),
    false,
  );
  assert.equal(
    sameReturn({ ref: "ptr:5:0xABC:generation:1" }, { ref: "ptr:5:<ptr>:generation:1" }),
    false,
  );
  // 归一记号在序列化里：普通对象的 ref 键输出 <ref:静态部分>；原始字符串的序列化带 JSON 引号，与之不相等——
  // 我方即使原样返回字面量 "<ref:rt:12:4-5>" 也碰不上。
  const legal = "rt:12:4-5:generation:1";
  assert.equal(canonical({ ref: legal }), `{"ref":<ref:rt:12:4-5>}`);
  assert.equal(canonical({ ref: "ptr:5:0xABC:generation:1" }), `{"ref":<ref:ptr:5>}`);
  assert.equal(canonical({ ref: "ptr:5:DEF:generation:2" }), `{"ref":<ref:ptr:5>}`);
  assert.equal(canonical(legal), '"rt:12:4-5:generation:1"');
  assert.equal(sameReturn({ ref: legal }, { ref: "<ref:rt:12:4-5>" }), false);
  assert.equal(sameReturn({ ref: "<ref:rt:12:4-5>" }, { ref: "<ref:rt:12:4-5>" }), true);
});

test("B8 ref 归一只发生在普通对象的 ref 键上，比较不改入参；数组上下标与 length 之外的属性名都参与（含 4294967295）", async () => {
  const { canonical, sameReturn } = await parity();
  const legal = "rt:1:2:generation:3";
  const other = "rt:1:2:generation:9";
  // 比较不改入参（归一做在序列化里，不重建值）。
  const input = { list: [{ ref: legal }, "x"], at: new Date(5), tags: new Map([["ref", legal]]) };
  const snapshot = structuredClone(input);
  sameReturn(input, { list: [{ ref: other }] });
  assert.deepEqual(input, snapshot);
  // 普通对象（含 null 原型）上键名为 ref 的合法 ref：归一。嵌在数组里、嵌在普通对象里的也一样
  //（null 原型对象与普通对象本身不相等，所以两侧都取 null 原型）。
  assert.equal(sameReturn([{ list: [{ ref: legal }] }], [{ list: [{ ref: other }] }]), true);
  assert.equal(
    sameReturn(
      { list: [Object.assign(Object.create(null), { ref: legal })] },
      { list: [Object.assign(Object.create(null), { ref: other })] },
    ),
    true,
  );
  assert.equal(
    sameReturn(
      { list: [Object.assign(Object.create(null), { ref: legal })] },
      { list: [{ ref: other }] },
    ),
    false,
  );
  // 其它位置上的 ref 字符串原样参与比较：别的键名、非字符串、数组自己的 ref 属性、Map 的条目、
  // Date 与类实例上的 ref 属性。
  assert.equal(sameReturn({ reference: legal }, { reference: other }), false);
  assert.equal(sameReturn({ ref: 12 }, { ref: 12 }), true);
  assert.equal(sameReturn({ ref: 12 }, { ref: "12" }), false);
  assert.equal(sameReturn({ list: [legal] }, { list: [other] }), false);
  assert.equal(sameReturn(withExtra([1], "ref", legal), withExtra([1], "ref", other)), false);
  assert.equal(sameReturn(new Map([["ref", legal]]), new Map([["ref", other]])), false);
  assert.equal(
    sameReturn(withExtra(new Date(5), "ref", legal), withExtra(new Date(5), "ref", other)),
    false,
  );
  assert.equal(
    sameReturn(withExtra(new Instance(), "ref", legal), withExtra(new Instance(), "ref", other)),
    false,
  );
  assert.equal(
    canonical({ ref: legal, other: "<ref:rt:1:2>" }),
    `{"ref":<ref:rt:1:2>,"other":"<ref:rt:1:2>"}`,
  );
  // 4294967295 不是数组下标，是普通属性名：不能当成下标从「其它自有属性」里漏掉。
  assert.equal(canonical(withExtra([1], "4294967295", 7)), `[1,"4294967295":7]`);
  assert.equal(sameReturn(withExtra([1], "4294967295", 7), [1]), false);
});

test("B8 SuiteError 只凭内部登记认定（第四次独立复核第 2 条后半）：改 name 的普通 Error 不被认出，种类只认白名单", async () => {
  const { SuiteError, describeError, isSuiteError, suiteError } = await parity();
  assert.equal(isSuiteError(new SuiteError("工具自己的结论")), true);
  assert.equal(isSuiteError(suiteError("工厂函数")), true);
  assert.equal(isSuiteError(new Error("普通异常")), false);
  assert.equal(isSuiteError(undefined), false);
  assert.equal(describeError(new SuiteError("工具自己的结论"), {}), "工具自己的结论");
  assert.equal(describeError(suiteError("工厂函数"), {}), "工厂函数");
  // name 被改成 "SuiteError" 的普通 Error 不被认出：文案只以长度出现，原文不进日志。
  const renamed = new Error("SYNTHETIC RAW MESSAGE");
  renamed.name = "SuiteError";
  assert.equal(isSuiteError(renamed), false);
  assert.equal(
    describeError(renamed, {}),
    `Error（文案 字符串(${renamed.message.length})，不进日志；本地排查可设 CUA_PARITY_LOG_RAW_ERROR=1）`,
  );
  assert.equal(describeError(renamed, {}).includes("SYNTHETIC"), false);
  // 白名单内的种类原样输出，白名单外一律写 Error。
  for (const kind of [
    "Error",
    "TypeError",
    "RangeError",
    "ReferenceError",
    "SyntaxError",
    "NativeCallError",
    "DataCloneError",
  ]) {
    const error = new Error("x");
    error.name = kind;
    assert.ok(describeError(error, {}).startsWith(`${kind}（文案 字符串(1)`), kind);
  }
  const odd = new Error("x");
  odd.name = "Widget_Crash_Kind";
  assert.ok(describeError(odd, {}).startsWith("Error（文案 字符串(1)"));
  // 排查开关不变：CUA_PARITY_LOG_RAW_ERROR=1 原样输出。
  assert.equal(describeError(renamed, { CUA_PARITY_LOG_RAW_ERROR: "1" }), renamed.message);
  assert.equal(describeError(odd, { CUA_PARITY_LOG_RAW_ERROR: "1" }), odd.message);
});

test("B8 形态校验器（第四次独立复核第 4 条）：每种形态给通过与不通过的样本，问题只写字段路径与形状", async () => {
  const { SHAPE_CHECKS, isAppEntry } = await parity();
  const display = (extra = {}) => ({
    id: 1,
    bounds: [0, 0, 10, 10],
    main: true,
    scale_factor: 1.5,
    ...extra,
  });
  const probeWindow = (extra = {}) => ({
    windowId: 7,
    ownerPid: 8,
    layer: 0,
    ownerBundleId: null,
    ownerName: null,
    ownerActive: false,
    acceptsLeftMouseDown: true,
    title: null,
    bounds: { x: 0, y: 0, width: 10, height: 10 },
    onScreen: true,
    ...extra,
  });
  const windowObject = (extra = {}) => ({
    index: 0,
    title: null,
    bounds: [0, 0, 10, 20],
    window_id: 7,
    main: true,
    focused: false,
    cloaked: false,
    minimized: false,
    ...extra,
  });
  const appEntry = (extra = {}) => ({
    pid: 101,
    bundle_id: null,
    name: null,
    aumid: null,
    window_id: 1101,
    active: false,
    ...extra,
  });
  const element = (extra = {}) => ({
    ref: "rt:3:12-34:generation:7",
    role: "Edit",
    title: null,
    value: null,
    bounds: [0, 0, 10, 20],
    enabled: true,
    focused: false,
    editable: true,
    actions: [],
    has_menu: false,
    ownerPid: 3,
    ...extra,
  });
  // 通过样本：空数组表示满足形态。
  assert.deepEqual(SHAPE_CHECKS.cursorPoint({ x: 10, y: -20 }), []);
  assert.deepEqual(SHAPE_CHECKS.display(display()), []);
  assert.deepEqual(SHAPE_CHECKS.probeWindow(probeWindow()), []);
  assert.deepEqual(SHAPE_CHECKS.window(windowObject()), []);
  assert.deepEqual(SHAPE_CHECKS.appEntry(appEntry()), []);
  assert.deepEqual(SHAPE_CHECKS.element(element()), []);
  assert.deepEqual(SHAPE_CHECKS.element({ ok: false, axError: "invalid_target" }), []);
  assert.deepEqual(SHAPE_CHECKS.element({ ok: false, axError: "ax_unavailable" }), []);
  // 不通过样本：非有限坐标、displays 为 null、抓窗项没有 bounds、畸形 ref 加数字 role、错误码不合法。
  assert.deepEqual(SHAPE_CHECKS.cursorPoint({ x: NaN, y: 1 }), ["x 应是有限数字"]);
  assert.deepEqual(SHAPE_CHECKS.cursorPoint({ x: Infinity, y: 1 }), ["x 应是有限数字"]);
  assert.deepEqual(SHAPE_CHECKS.cursorPoint({ x: "5", y: 1 }), ["x 应是有限数字"]);
  assert.deepEqual(SHAPE_CHECKS.cursorPoint(null), ["光标坐标应是普通对象"]);
  assert.deepEqual(SHAPE_CHECKS.display(null), ["显示器条目应是对象"]);
  assert.deepEqual(SHAPE_CHECKS.display(display({ id: 1.5 })), ["id 应是整数"]);
  assert.deepEqual(SHAPE_CHECKS.display(display({ scale_factor: 0 })), [
    "scale_factor 应是有限的正数",
  ]);
  assert.deepEqual(SHAPE_CHECKS.display(display({ bounds: [0, 0, 10] })), [
    "bounds 应是 4 个有限数字的数组",
  ]);
  const noBounds = probeWindow();
  delete noBounds.bounds;
  assert.deepEqual(SHAPE_CHECKS.probeWindow(noBounds), [
    "bounds 应是含 x、y、width、height 四个有限数字的对象",
  ]);
  assert.ok(
    SHAPE_CHECKS.probeWindow(probeWindow({ title: 5 })).includes("title 应是字符串或 null"),
  );
  assert.ok(SHAPE_CHECKS.probeWindow(probeWindow({ windowId: 0 })).includes("windowId 应是正整数"));
  assert.deepEqual(SHAPE_CHECKS.window(windowObject({ bounds: [0, 0, 10, Infinity] })), [
    "bounds 应是 4 个有限数字的数组",
  ]);
  const brokenElement = SHAPE_CHECKS.element({ ref: "rt:1:x:generation:1", role: 3 });
  assert.ok(brokenElement.includes("ref 应是合法引用"));
  assert.ok(brokenElement.includes("role 应是字符串"));
  assert.ok(brokenElement.length > 2);
  assert.deepEqual(SHAPE_CHECKS.element({ ok: false, axError: "boom" }), [
    "axError 应是 invalid_target 或 ax_unavailable",
  ]);
  assert.ok(SHAPE_CHECKS.element({ ok: true }).includes("ref 应是合法引用"));
  // 错误封套的键集合恰为 ok、axError（提交前变异检查补）：多出键、换一个键都不是这个封套，两侧同样返回也判形态不满足。
  assert.deepEqual(SHAPE_CHECKS.element({ ok: false, axError: "invalid_target", extra: 1 }), [
    "错误封套的键应恰为 ok、axError",
  ]);
  assert.deepEqual(
    SHAPE_CHECKS.element({ ok: false, axError: "ax_unavailable", error: "invalid_target" }),
    ["错误封套的键应恰为 ok、axError"],
  );
  assert.ok(
    SHAPE_CHECKS.element(element({ actions: ["press", 5] })).includes("actions 应是字符串数组"),
  );
  assert.ok(
    SHAPE_CHECKS.element(element({ ref: "ptr:5:<ptr>:generation:1" })).includes("ref 应是合法引用"),
  );
  // appEntry 沿用 isAppEntry 的规则：同一判定同进同退。
  for (const candidate of [
    appEntry(),
    appEntry({ pid: 0 }),
    appEntry({ active: 1 }),
    appEntry({ aumid: 5 }),
    null,
    [appEntry()],
  ]) {
    assert.equal(
      SHAPE_CHECKS.appEntry(candidate).length === 0,
      isAppEntry(candidate),
      JSON.stringify(candidate),
    );
  }
  // 问题字符串不带样本里的字符串原值。
  const secretProbe = probeWindow({ ownerBundleId: "C:\\secret\\path.exe", title: "SECRET TITLE" });
  delete secretProbe.bounds;
  for (const problem of SHAPE_CHECKS.probeWindow(secretProbe)) {
    assert.equal(problem.includes("SECRET"), false, problem);
    assert.equal(problem.includes("path.exe"), false, problem);
  }
  const secretElement = SHAPE_CHECKS.element(element({ title: "SECRET TITLE", ref: "nope" }));
  for (const problem of secretElement) assert.equal(problem.includes("SECRET"), false, problem);
  // 钉死的返回值（win-parity-expectations.mjs 的 exactly，第 18 步的逐格期望表用它钉布尔、null、空数组与错误封套）：
  // 键序不算差；多出键、值为 undefined、换成别的错误码都不等；null 原型的对象不是普通对象（与 canonical 的口径一致）。
  const { exactly } = await import(reverse + "parity/win-parity-expectations.mjs");
  const envelope = exactly({ ok: false, axError: "invalid_element" }, "AX 失败封套");
  assert.deepEqual(envelope({ axError: "invalid_element", ok: false }), []);
  assert.deepEqual(envelope({ ok: false, axError: "invalid_element", extra: 1 }), [
    "应等于 AX 失败封套，实际 {ok: false, axError: invalid_element, extra: 1}",
  ]);
  assert.deepEqual(envelope({ ok: false, axError: "invalid_element", extra: undefined }), [
    "应等于 AX 失败封套，实际 {ok: false, axError: invalid_element, extra: undefined}",
  ]);
  assert.equal(envelope({ ok: false, axError: "illegal_argument" }).length, 1);
  assert.equal(envelope({ ok: true, axError: "invalid_element" }).length, 1);
  assert.deepEqual(
    envelope(Object.assign(Object.create(null), { ok: false, axError: "invalid_element" })),
    ["应等于 AX 失败封套，实际 {ok: false, axError: invalid_element}"],
  );
  assert.deepEqual(exactly([], "空数组")([]), []);
  assert.deepEqual(exactly([], "空数组")([1]), ["应等于 空数组，实际 [1]"]);
  assert.deepEqual(exactly(null, "null")(null), []);
  assert.deepEqual(exactly(null, "null")(undefined), ["应等于 null，实际 undefined"]);
  assert.deepEqual(exactly(false, "false")(0), ["应等于 false，实际 0"]);
  // 写不成 JSON 的值直接判不等；问题字符串不带字符串原值。
  assert.equal(exactly({}, "封套")({ v: BigInt(1) }).length, 1);
  assert.deepEqual(exactly({ ok: "SECRET-VALUE" }, "封套")({ ok: "SECRET-VALUE", extra: 1 }), [
    "应等于 封套，实际 {ok: 字符串(12), extra: 1}",
  ]);
});

test("B8 arrayShapeIssues：非数组、坏项、重复 id 各报问题；问题前带下标，明细不带原值", async () => {
  const { arrayShapeIssues } = await parity();
  const probeWindow = (extra = {}) => ({
    windowId: 7,
    ownerPid: 8,
    layer: 0,
    ownerBundleId: null,
    ownerName: null,
    ownerActive: false,
    acceptsLeftMouseDown: true,
    title: null,
    bounds: { x: 0, y: 0, width: 10, height: 10 },
    onScreen: true,
    ...extra,
  });
  const windowObject = (extra = {}) => ({
    index: 0,
    title: null,
    bounds: [0, 0, 10, 20],
    window_id: 7,
    main: true,
    focused: false,
    cloaked: false,
    minimized: false,
    ...extra,
  });
  // 非数组：返回一条问题。
  assert.deepEqual(arrayShapeIssues("display", null, "id"), ["应是数组，实际 null"]);
  assert.deepEqual(arrayShapeIssues("display", "oops", "id"), ["应是数组，实际 字符串(4)"]);
  // 坏项：问题前面带 [下标]。
  const issues = arrayShapeIssues(
    "probeWindow",
    [probeWindow({ windowId: 0, layer: 0.5, onScreen: "yes" })],
    "windowId",
  );
  assert.ok(issues.includes("[0] windowId 应是正整数"));
  assert.ok(issues.includes("[0] layer 应是整数"));
  assert.ok(issues.includes("[0] onScreen 应是布尔"));
  // 重复 id（两条相同 windowId）：每一项各报一条。
  assert.deepEqual(
    arrayShapeIssues("probeWindow", [probeWindow(), probeWindow()], "windowId").filter((problem) =>
      problem.includes("重复"),
    ),
    ["[0] windowId 重复", "[1] windowId 重复"],
  );
  assert.deepEqual(
    arrayShapeIssues("window", [windowObject(), windowObject()], "window_id").filter((problem) =>
      problem.includes("重复"),
    ),
    ["[0] window_id 重复", "[1] window_id 重复"],
  );
  // idKey 对应的值必须是正整数；idKey 为 undefined 时不查 id。
  assert.ok(
    arrayShapeIssues("window", [windowObject({ window_id: -1 })], "window_id").includes(
      "[0] window_id 应是正整数",
    ),
  );
  assert.deepEqual(
    arrayShapeIssues(
      "display",
      [{ id: 1, bounds: [0, 0, 1, 1], main: true, scale_factor: 1 }],
      undefined,
    ),
    [],
  );
  // 明细不带样本里的字符串原值。
  const secret = arrayShapeIssues(
    "probeWindow",
    [probeWindow({ title: "SECRET TITLE", bounds: null })],
    "windowId",
  );
  for (const problem of secret) assert.equal(problem.includes("SECRET"), false, problem);
});

test("B8 应用列表一侧为空数组：差异明细列出非空一侧的 PID（runner 进程照旧标注），不只报条数（第四次独立复核第 10 条）", async () => {
  const { describeDiff } = await parity();
  const app = (pid, bundle_id) => ({
    pid,
    bundle_id,
    name: null,
    aumid: null,
    window_id: pid + 1000,
    active: false,
  });
  const explorer = app(101, "C:\\Windows\\explorer.exe");
  const runner = app(202, "D:\\a\\GitHub\\HostedComputeAgent\\hosted-compute-agent");
  for (const [orig, rebuilt, expectedPid] of [
    [[], [explorer], "101"],
    [[explorer], [], "101"],
    [[], [runner], "202"],
    [[runner], [], "202"],
  ]) {
    const detail = describeDiff(orig, rebuilt);
    assert.ok(detail.includes(`仅${orig.length ? "官方" : "我方"}=[${expectedPid}`), detail);
    assert.equal(detail.includes("条数"), false, detail);
  }
  // runner 进程照旧标注；可执行路径不进明细。
  const runnerDetail = describeDiff([], [runner]);
  assert.ok(runnerDetail.includes("202（runner 进程）"), runnerDetail);
  assert.equal(runnerDetail.includes("hosted-compute-agent"), false);
  // 两侧都是空数组：describeDiff 在 sameReturn 相等时返回空串（SKIP 由第 17 步的 list 记）。
  assert.equal(describeDiff([], []), "");
  // 不是应用条目形态的数组仍走「条数」分支：字符串原值不出现。
  assert.equal(describeDiff([], ["SECRET ENTRY"]), "条数：官方 0／我方 1");
});

test("B8 差异明细与形状描述在新序列化下仍不带字符串原值：装箱、cause、Symbol 键、不可枚举属性的差异都只给形状", async () => {
  const { describeDiff, describeShape } = await parity();
  const secret = "SYNTHETIC-CLIPBOARD-CONTENT";
  // 字符串只给长度；error／axError 下形如错误码的值给原值。
  const envelope = describeDiff({ ok: true, text: secret }, { ok: true, text: "short" });
  assert.equal(envelope.includes("SYNTHETIC"), false, envelope);
  assert.ok(envelope.includes(`字符串(${secret.length})`), envelope);
  assert.equal(
    describeDiff({ axError: "invalid_target" }, { axError: "ax_unavailable" }),
    "差异 1 处：axError（官方 invalid_target／我方 ax_unavailable）",
  );
  // 新序列化覆盖的差异（装箱、cause、Symbol 键、不可枚举）也走明细：只给形状，不复述内容。
  const boxed = describeDiff(Object("SECRET"), Object("OTHER"));
  assert.equal(boxed.includes("SECRET"), false, boxed);
  const cause = describeDiff(new Error("a", { cause: secret }), new Error("a", { cause: "b" }));
  assert.equal(cause.includes("SYNTHETIC"), false, cause);
  const symbolKey = describeDiff({ ok: true, [Symbol("k")]: secret }, { ok: true });
  assert.equal(symbolKey.includes("SYNTHETIC"), false, symbolKey);
  const hidden = describeDiff(nonEnumerable({ ok: true }, "h", secret), { ok: true });
  assert.equal(hidden.includes("SYNTHETIC"), false, hidden);
  // describeShape 同口径：字符串给长度，错误码给原值。
  assert.equal(describeShape({ title: secret }), `{title: 字符串(${secret.length})}`);
  assert.equal(describeShape({ axError: "invalid_target" }), "{axError: invalid_target}");
  assert.equal(describeShape(secret), `字符串(${secret.length})`);
});
