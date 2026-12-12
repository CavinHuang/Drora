// 真实 IPC 通道（serialization: "advanced"，与 worker 子进程同一结构化克隆通道）的往返用例：通道能送达的差异
// 都必须判不等，「应相等」的对往返之后仍判相等，不能克隆送达的值到不了比较路径。
// 修复原因（2026-12-12，台账 114 第四轮返修，第四次独立复核第 2 条）：此前「序列化覆盖通道能送达的每一种类型」
// 与实现不符——装箱数值、数组上的自有属性、Error 的 cause 会被写成相等；这里的每一对都先经通道往返再进
// sameReturn。各类型在通道上的保真边界（2026-12-12 实测，Node 24）：字符串键的自有属性、空位、undefined 值、
// bigint、装箱原始值、字节视图（byteOffset／byteLength）、时间值、条目与顺序、来源与标志、Error 的
// name／message／cause、键序、循环引用都原样送达；Symbol 键、不可枚举属性、取值器身份、原型、
// AggregateError 的 errors、内建对象上的额外属性到不了通道（另由 s1-parity-native-value.node-test.mjs 在本进程内覆盖）。
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const parityPath = "../native/reverse/parity/win-parity-isolated-results.mjs";
const isChild = process.argv[2] === "child";

if (isChild) {
  // 子进程变体：把收到的消息原样送回（parent→child→parent 一个完整往返）。通道对端断开时静默退出。
  process.on("message", (message) => process.send(message));
  process.on("error", () => {});
} else {
  const forkSelf = (variant) =>
    fork(fileURLToPath(import.meta.url), ["child", variant], {
      serialization: "advanced",
      stdio: ["ignore", "ignore", "inherit", "ipc"],
    });
  const stop = (child) =>
    new Promise((done) => {
      child.once("exit", done);
      child.disconnect();
    });
  const sparse = () => {
    const array = [1, undefined, 3];
    delete array[1];
    return array;
  };
  const withExtra = (array, key, value) => {
    array[key] = value;
    return array;
  };
  const cyclic = () => {
    const a = { n: 1 };
    a.self = a;
    return a;
  };
  const cyclicNested = () => {
    const a = {};
    a.wrapper = {};
    a.wrapper.self = a;
    return a;
  };
  // [标签, a 工厂, b 工厂, 往返后应相等?]——只列通道能送达的差异；到不了通道的类型由文件头说明、
  // 在 s1-parity-native-value.node-test.mjs 里以本进程样本覆盖。
  const pairs = [
    ["-0", () => -0, () => -0, true],
    ["-0 对 0", () => -0, () => 0, false],
    ["NaN", () => NaN, () => NaN, true],
    ["NaN 对 null", () => NaN, () => null, false],
    ["undefined", () => undefined, () => undefined, true],
    ["undefined 对缺键", () => ({ a: undefined }), () => ({}), false],
    ["bigint", () => BigInt(1), () => BigInt(1), true],
    ["bigint 值不同", () => BigInt(1), () => BigInt(2), false],
    ["装箱 Number", () => Object(1), () => Object(1), true],
    ["装箱 Number 值不同", () => Object(1), () => Object(2), false],
    ["装箱 Number 对原始值", () => Object(1), () => 1, false],
    ["装箱 String 值不同", () => Object("a"), () => Object("b"), false],
    ["装箱 Boolean 值不同", () => Object(true), () => Object(false), false],
    ["装箱 BigInt 值不同", () => Object(BigInt(1)), () => Object(BigInt(2)), false],
    ["数组空位", () => sparse(), () => sparse(), true],
    ["数组空位对 undefined", () => sparse(), () => [1, undefined, 3], false],
    ["数组字符串键自有属性", () => withExtra([1], "x", 1), () => withExtra([1], "x", 1), true],
    ["数组字符串键自有属性不同", () => withExtra([1], "x", 1), () => withExtra([1], "x", 2), false],
    ["Uint8Array", () => new Uint8Array([1, 0]), () => new Uint8Array([1, 0]), true],
    ["Uint8Array 字节不同", () => new Uint8Array([1, 0]), () => new Uint8Array([1, 1]), false],
    ["Float64Array 字节不同", () => new Float64Array([1]), () => new Float64Array([1.5]), false],
    [
      "DataView 覆盖相同字节（byteOffset 不同）",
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
      "ArrayBuffer 字节不同",
      () => new Uint8Array([1, 0]).buffer,
      () => new Uint8Array([1, 1]).buffer,
      false,
    ],
    ["Buffer 字节不同", () => Buffer.from([1, 0]), () => Buffer.from([1, 1]), false],
    ["Buffer 对同字节 Uint8Array", () => Buffer.from([1]), () => new Uint8Array([1]), false],
    ["Date 时间值不同", () => new Date(5), () => new Date(6), false],
    ["Map 对象键相同", () => new Map([[{ a: 1 }, 1]]), () => new Map([[{ a: 1 }, 1]]), true],
    ["Map 值不同", () => new Map([["k", 1]]), () => new Map([["k", 2]]), false],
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
    ["Set 顺序不同", () => new Set([1, 2]), () => new Set([2, 1]), false],
    ["RegExp 标志不同", () => /ab/gi, () => /ab/g, false],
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
      "Error cause 链",
      () => new Error("a", { cause: new TypeError("b") }),
      () => new Error("a", { cause: new TypeError("c") }),
      false,
    ],
    ["键序不同", () => ({ a: 1, b: 2 }), () => ({ b: 2, a: 1 }), false],
    ["循环图相同", () => cyclic(), () => cyclic(), true],
    ["循环图不同", () => cyclic(), () => cyclicNested(), false],
    // 元素的 ref：worker 通道送达的是字符串，代次与指针段的归一要在送达之后的那一侧成立（真实比较路径）。
    [
      "元素 ref 代次不同",
      () => [{ ref: "rt:3:1-2:generation:7" }],
      () => [{ ref: "rt:3:1-2:generation:9" }],
      true,
    ],
    [
      "元素 ref 对字面量占位符",
      () => [{ ref: "rt:3:1-2:generation:7" }],
      () => [{ ref: "rt:3:1-2:generation:<n>" }],
      false,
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
  ];
  const echo = (child, seq, value) =>
    new Promise((done, reject) => {
      // 回显带着序号：送回来的必须就是这一条（通道按序送达，错位说明用例自己乱了）。
      child.once("message", (message) =>
        message.seq === seq
          ? done(message.value)
          : reject(new Error(`回显序号错位：${message.seq} ≠ ${seq}`)),
      );
      child.send({ seq, value });
    });

  test("B8 通道能送达的差异经 IPC 往返后仍判不等，「应相等」的对往返后仍判相等", async () => {
    const { sameReturn } = await import(parityPath);
    const child = forkSelf("pairs");
    const roundtripped = [];
    for (let seq = 0; seq < pairs.length; seq += 1) {
      const [, makeA, makeB] = pairs[seq];
      // 两个方向各自走一个完整往返（parent→child→parent），再进 sameReturn。
      const a = await echo(child, seq * 2, makeA());
      const b = await echo(child, seq * 2 + 1, makeB());
      roundtripped.push([a, b]);
    }
    await stop(child);
    for (let index = 0; index < pairs.length; index += 1) {
      const [label, , , expected] = pairs[index];
      const [a, b] = roundtripped[index];
      assert.equal(sameReturn(a, b), expected, label);
      assert.equal(sameReturn(b, a), expected, `${label}（反过来）`);
    }
  });

  test("B8 不能经通道克隆送达的值到不了比较路径：send 同步抛出（2026-12-12 实测本工具链报 Error、文案 could not be cloned）", async () => {
    const child = forkSelf("refuse");
    for (const [label, value] of [
      ["函数", { v: () => {} }],
      ["Symbol 值", { v: Symbol("s") }],
      ["Promise", { v: Promise.resolve(1) }],
      ["WeakMap", { v: new WeakMap() }],
      ["SharedArrayBuffer", new SharedArrayBuffer(2)],
    ]) {
      assert.throws(() => child.send(value), /could not be cloned/, label);
    }
    await stop(child);
  });
}
