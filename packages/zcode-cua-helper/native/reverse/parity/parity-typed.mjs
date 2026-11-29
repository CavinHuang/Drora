// 对齐矩阵的类型保真编解码（宿主 parity-host.mjs 与引擎 parity-matrix.mjs 共用）。
// 为什么不用 JSON 直传：JSON 会把 undefined 变成 null、丢 NaN/±Infinity/-0、把 Buffer
// 变成 {type,data}、把 Error 拍平——而这些正是「抛错形态/返回形态」对照的判定面。
// typed 树（JSON 可载）：
//   ["u"] undefined            ["n"] null                 ["b",bool]
//   ["num",n] ｜ ["num","NaN"|"Inf"|"-Inf"|"-0"]
//   ["str",s]  ["big",s]  ["sym",s]  ["fn",name]
//   ["buf",b64]  ["ta",ctor,b64]  ["ab",b64]  ["date",ms]
//   ["arr",[...]]  ["obj", ctor|null, [[k,<typed>],...]]（键按插入序保序）
//   ["err", name, message, [[k,<typed>],...]]（可枚举自有属性，含 code）
//   ["map",[[k,v],...]]  ["set",[...]]  ["cycle"]  ["deep"]（超深度）  ["threw",msg]（取属性时抛）
// Typed：已是 typed 树的数组（宿主应答/证据）。ser() 见到即原样透传，不再二次编码——
// 否则用例返回值里的证据会被当普通数组重包一层，归一化（axh-N）与缓冲像素比较都够不到内层。
export class Typed extends Array {
  static of(x) {
    if (x instanceof Typed) return x;
    if (!Array.isArray(x)) return x;
    return Typed.from(x);
  }
}
export function ser(v, depth = 0, seen = new Set()) {
  // 防御：被直接当 map 回调时 depth/seen 会收到下标与数组
  if (typeof depth !== "number" || !(seen instanceof Set)) { depth = 0; seen = new Set(); }
  if (v instanceof Typed) return v;
  if (v === undefined) return ["u"];
  if (v === null) return ["n"];
  const t = typeof v;
  if (t === "boolean") return ["b", v];
  if (t === "number") {
    if (Number.isNaN(v)) return ["num", "NaN"];
    if (v === Infinity) return ["num", "Inf"];
    if (v === -Infinity) return ["num", "-Inf"];
    if (Object.is(v, -0)) return ["num", "-0"];
    return ["num", v];
  }
  if (t === "string") return ["str", v];
  if (t === "bigint") return ["big", String(v)];
  if (t === "function") return ["fn", v.name || ""];
  if (t === "symbol") return ["sym", String(v)];
  if (Buffer.isBuffer(v)) return ["buf", v.toString("base64")];
  if (v instanceof ArrayBuffer) return ["ab", Buffer.from(v).toString("base64")];
  if (ArrayBuffer.isView(v)) {
    return ["ta", v.constructor?.name ?? "TypedArray",
      Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString("base64")];
  }
  if (v instanceof Date) return ["date", v.getTime()];
  if (v instanceof Error) {
    const props = [];
    for (const k of Object.keys(v)) safePush(props, v, k, depth, seen);
    return ["err", v.name, String(v.message), props];
  }
  if (depth > 18) return ["deep"];
  if (seen.has(v)) return ["cycle"];
  seen.add(v);
  try {
    if (v instanceof Map) {
      return ["map", [...v].map(([k, x]) => [ser(k, depth + 1, seen), ser(x, depth + 1, seen)])];
    }
    if (v instanceof Set) return ["set", [...v].map((x) => ser(x, depth + 1, seen))];
    if (Array.isArray(v)) return ["arr", v.map((x) => ser(x, depth + 1, seen))];
    const proto = Object.getPrototypeOf(v);
    const ctor = proto === null || proto === Object.prototype ? null : (v.constructor?.name ?? "unknown");
    const ent = [];
    for (const k of Object.keys(v)) safePush(ent, v, k, depth, seen);
    return ["obj", ctor, ent];
  } finally {
    seen.delete(v);
  }
}
function safePush(ent, v, k, depth, seen) {
  try {
    ent.push([k, ser(v[k], depth + 1, seen)]);
  } catch (e) {
    ent.push([k, ["threw", String(e?.message ?? e).slice(0, 200)]]);
  }
}

// typed 树 → JS 值（仅用于用例里的控制流判断；证据与对照一律用 typed 树）
export function deser(t) {
  if (!Array.isArray(t)) return t;
  switch (t[0]) {
    case "u": return undefined;
    case "n": return null;
    case "b": return t[1];
    case "num": {
      const x = t[1];
      if (x === "NaN") return NaN;
      if (x === "Inf") return Infinity;
      if (x === "-Inf") return -Infinity;
      if (x === "-0") return -0;
      return x;
    }
    case "str": case "big": return t[1];
    case "sym": return Symbol(t[1]);
    case "fn": {
      const f = function () {};
      Object.defineProperty(f, "name", { value: t[1] || "" });
      return f;
    }
    case "buf": return Buffer.from(t[1], "base64");
    case "ta": {
      // 类型化数组（auditToken 等是 Uint8Array）：按原构造器还原，视图落在自己的缓冲上
      const buf = Buffer.from(t[2], "base64");
      const Ctor = globalThis[t[1]];
      if (typeof Ctor !== "function") return buf;
      const bytes = Ctor.BYTES_PER_ELEMENT || 1;
      const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
      return new Ctor(ab, 0, buf.byteLength / bytes);
    }
    case "ab": return Buffer.from(t[1], "base64").buffer;
    case "date": return new Date(t[1]);
    case "arr": return t[1].map(deser);
    case "map": return new Map(t[1].map(([k, x]) => [deser(k), deser(x)]));
    case "set": return new Set(t[1].map(deser));
    case "err": {
      const e = new Error(t[2]);
      e.name = t[1];
      for (const [k, x] of t[3]) { try { e[k] = deser(x); } catch {} }
      return e;
    }
    case "obj": {
      const o = {};
      for (const [k, x] of t[2]) o[k] = deser(x);
      return o;
    }
    default: return t;
  }
}

// 一行式摘要（报告用）：把 typed 树压成短字符串
export function brief(t, max = 110) {
  let s;
  try {
    s = briefIn(t, 0);
  } catch {
    s = "<brief-failed>";
  }
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}
function briefIn(t, d) {
  if (d > 6) return "…";
  if (!Array.isArray(t)) return JSON.stringify(t);
  switch (t[0]) {
    case "u": return "undefined";
    case "n": return "null";
    case "b": return String(t[1]);
    case "num": return String(t[1]);
    case "str": return JSON.stringify(t[1].length > 90 ? t[1].slice(0, 89) + "…" : t[1]);
    case "big": return t[1] + "n";
    case "sym": return "Symbol(" + t[1] + ")";
    case "fn": return "[fn " + t[1] + "]";
    case "buf": return "Buffer(" + Buffer.from(t[1], "base64").length + ")";
    case "ta": return t[1] + "(" + Buffer.from(t[2], "base64").length + ")";
    case "ab": return "ArrayBuffer(" + Buffer.from(t[1], "base64").length + ")";
    case "date": return "Date(" + t[1] + ")";
    case "arr": return "[" + t[1].map((x) => briefIn(x, d + 1)).join(",") + "]";
    case "obj": {
      const es = t[2].slice(0, 9).map(([k, x]) => k + ":" + briefIn(x, d + 1));
      return "{" + (t[1] ? t[1] + " " : "") + es.join(",") + (t[2].length > 9 ? ",…+" + (t[2].length - 9) : "") + "}";
    }
    case "err": return t[1] + "(" + JSON.stringify(t[2].slice(0, 80)) + (t[3].length ? " " + t[3].map(([k, x]) => k + "=" + briefIn(x, d + 1)).join(",") : "") + ")";
    case "map": return "Map(" + t[1].length + ")";
    case "set": return "Set(" + t[1].length + ")";
    default: return JSON.stringify(t);
  }
}
