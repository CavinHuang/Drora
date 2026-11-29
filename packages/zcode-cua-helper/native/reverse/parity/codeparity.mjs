#!/usr/bin/env node
// 代码对齐轴 · 逐函数调用面比对（静态，不需要屏幕）。
// 对官方与我方两个 addon 分别反汇编（llvm-objdump --macho -d），用 nm 文本符号界定函数范围
// （不靠 objdump 标签——局部标签/合并函数会让边界错位），按「归一化符号名」配对同名函数，比对：
//   - 指令数（函数体规模）
//   - 调用面：被调目标的多重集（系统 API 桩 / _objc_msgSend$选择器 / 内部函数），过滤运行时噪音
//     （ARC/MRC 引用计数、异常展开、new/delete、mem*、libc++ 模板内部、dispatch/os 底层）
//   - ObjC 类引用、字符串字面量；N-API 调用单独一栏
// 产出「官方调了而我方没调」(missing) 与「我方多调」(extra)——前者是缺失逻辑的定位图。
// 用法：node codeparity.mjs --official <.node> --ours <.node> --out <json> [--md <md>] [--top N]
import { execFileSync } from "node:child_process";
import fs from "node:fs";

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const OFF = opt("--official"), OUR = opt("--ours"), OUT = opt("--out", "/tmp/cua-parity/codeparity.json"), MD = opt("--md"), TOP = Number(opt("--top", 80));
if (!OFF || !OUR) { console.error("usage: codeparity.mjs --official P --ours P [--out json] [--md md]"); process.exit(2); }
const sh = (cmd, args, o = {}) => execFileSync(cmd, args, { encoding: "utf8", maxBuffer: 1024 * 1024 * 512, ...o });

// 品牌前缀差异归一（其余逐字）
export function normName(n) {
  return n.replace(/\bZCode(?=[A-Z_])/g, "Drora").replace(/\bZc(?=[A-Z])/g, "Drora")
    .replace(/ZN12_GLOBAL__N_1\d+Drora/g, "ZN12_GLOBAL__N_1")
    .replace(/Drora(BackgroundInputWorker|GhostCursorWorker|PipStartWorker|InputWorker)\b/g, "$1")
    .replace(/\(anonymous namespace\)::/g, "");
}
// 运行时噪音：与逻辑无关、两侧因 MRC/ARC/编译器版本/模板实例化方式天然不同的调用
const NOISE = /^(_objc_(retain|release|autorelease|storeStrong|destroyWeak|initWeak|copyWeak|loadWeak|moveWeak|retainAutoreleasedReturnValue|retainAutorelease|unsafeClaimAutoreleasedReturnValue|claimAutoreleasedReturnValue)|_+_?[Uu]nwind_Resume|___clang_call_terminate|_+_cxa_|__Znwm|__Znam|__ZdlPv|__ZdaPv|_+_mem(cpy|set|move|cmp)|_+_bzero|_+_strlen|__stack_chk|___stack_chk|_guard|___cxa_guard|_pthread_|___pthread_|__ZNSt3__1|__ZNKSt3__1|__ZTVNSt3__1|__ZTSNSt3__1|__ZNVKSt3__1|_dispatch_|_os_|__os_|_swift_|___chkstk|_aligned_|__sync_|___sync_|_atomic_|___atomic_)/;
const NAPI = /^_napi_/;

function analyze(bin) {
  const nmRaw = sh("nm", ["-n", bin]).split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
    const m = /^([0-9a-f]+)\s+(\S)\s+(.*)$/.exec(l);
    return m ? { addr: BigInt("0x" + m[1]), type: m[2], name: m[3] } : null;
  }).filter(Boolean);
  const base = nmRaw.reduce((m, s) => (s.addr && s.addr < m ? s.addr : m), 0xffffffffffffffffn) & ~0xffffffffn;
  const byAddr = new Map(nmRaw.map((s) => [s.addr.toString(16), s.name]));
  const textSyms = nmRaw.filter((s) => s.type === "t" || s.type === "T").sort((p, q) => (p.addr < q.addr ? -1 : p.addr > q.addr ? 1 : 0));
  // 批量反修饰（c++filt 逐行对应）
  let demangled = [];
  try {
    demangled = execFileSync("bash", ["-c", "xcrun c++filt -n"], { input: textSyms.map((s) => s.name).join("\n") + "\n", encoding: "utf8", maxBuffer: 1024 * 1024 * 64 }).split("\n");
  } catch { demangled = []; }
  textSyms.forEach((s, i) => { s.pretty = (demangled[i] ?? s.name).trim(); });

  const dis = sh("xcrun", ["llvm-objdump", "--macho", "-d", "--no-show-raw-insn", bin]).split("\n");
  const funcs = new Map();
  const bump = (m, k) => m.set(k, (m.get(k) ?? 0) + 1);
  let fi = -1, cur = null;
  const addrOf = (a) => BigInt("0x" + a) + base;
  for (const line of dis) {
    const m = /^\s*([0-9a-f]+):\t([a-z.]+)\s*(.*)$/.exec(line);
    if (!m) continue;
    const a = addrOf(m[1]);
    while (fi + 1 < textSyms.length && a >= textSyms[fi + 1].addr) {
      fi++;
      const sym = textSyms[fi];
      const key = normName(sym.pretty);
      let f = funcs.get(key);
      if (!f) { f = { key, raw: sym.name, insns: 0, calls: new Map(), napi: new Map(), classes: new Map(), strs: new Map() }; funcs.set(key, f); }
      cur = f;
    }
    if (!cur) continue;
    cur.insns++;
    const mnem = m[2], rest = m[3];
    const ci = rest.indexOf(" ; ");
    const cmt = ci >= 0 ? rest.slice(ci + 3) : "";
    let r, callee = null;
    if ((r = /^symbol stub for: (\S+)$/.exec(cmt))) callee = r[1];
    else if ((r = /^Objc class ref: (\S+)$/.exec(cmt))) { bump(cur.classes, r[1].replace(/^_OBJC_CLASS_\$_/, "")); continue; }
    else if ((r = /^Objc selector ref: "?([^"]*)"?$/.exec(cmt))) callee = "_objc_msgSend$" + r[1];
    else if ((r = /^Objc cfstring ref: @"((?:[^"\\]|\\.)*)"$/.exec(cmt))) { bump(cur.strs, r[1]); continue; }
    else if (/^(bl|b)$/.test(mnem)) {
      const t = /^0x([0-9a-f]+)/.exec(rest);
      if (!t) continue;
      const nm2 = byAddr.get(addrOf(t[1]).toString(16));
      if (!nm2 || (mnem === "b" && nm2 === cur.raw)) continue;
      callee = normName(nm2);
    } else continue;
    if (NOISE.test(callee)) continue;
    if (NAPI.test(callee)) { bump(cur.napi, callee); continue; }
    bump(cur.calls, callee);
  }
  return { funcs };
}

const A = analyze(OFF), B = analyze(OUR);
const both = [], onlyOff = [], onlyOur = [];
for (const [k] of A.funcs) (B.funcs.has(k) ? both : onlyOff).push(k);
for (const k of B.funcs.keys()) if (!A.funcs.has(k)) onlyOur.push(k);
const mdiff = (ma, mb) => {
  const oa = [], ob = [];
  for (const [k, n] of ma) { const d = n - (mb.get(k) ?? 0); if (d > 0) oa.push(d > 1 ? `${k}×${d}` : k); }
  for (const [k, n] of mb) { const d = n - (ma.get(k) ?? 0); if (d > 0) ob.push(d > 1 ? `${k}×${d}` : k); }
  return [oa, ob];
};
const rows = [];
for (const k of both) {
  const a = A.funcs.get(k), b = B.funcs.get(k);
  const [missCalls, extraCalls] = mdiff(a.calls, b.calls);
  const [missCls, extraCls] = mdiff(a.classes, b.classes);
  const [missStr, extraStr] = mdiff(a.strs, b.strs);
  const [missNapi, extraNapi] = mdiff(a.napi, b.napi);
  rows.push({ fn: k, offInsns: a.insns, ourInsns: b.insns, missCalls, extraCalls, missCls, extraCls, missStr, extraStr, missNapi, extraNapi,
    score: missCalls.length + missCls.length + missStr.length });
}
// 聚合：每个被调目标在两侧各有多少个调用方函数
const usage = new Map();
for (const [tag, X] of [["off", A], ["our", B]]) for (const f of X.funcs.values()) for (const c of f.calls.keys()) {
  const u = usage.get(c) ?? { off: 0, our: 0 };
  u[tag]++;
  usage.set(c, u);
}
const apiGap = [...usage.entries()].filter(([, u]) => u.off !== u.our).map(([c, u]) => ({ callee: c, offCallers: u.off, ourCallers: u.our }))
  .sort((p, q) => (q.offCallers - q.ourCallers) - (p.offCallers - p.ourCallers));
const sum = (X) => [...X.funcs.values()].reduce((s, f) => s + f.insns, 0);
rows.sort((p, q) => q.score - p.score || (q.offInsns - q.ourInsns) - (p.offInsns - p.ourInsns));
const summary = {
  off: { total: A.funcs.size, insns: sum(A) }, our: { total: B.funcs.size, insns: sum(B) },
  both: both.length, onlyOff: onlyOff.length, onlyOur: onlyOur.length,
  fnWithMissingCalls: rows.filter((r) => r.missCalls.length).length,
  fnBiggerOfficial: rows.filter((r) => r.offInsns - r.ourInsns >= 100).length,
  fnBiggerOurs: rows.filter((r) => r.ourInsns - r.offInsns >= 100).length,
  missingCallTotal: rows.reduce((s, r) => s + r.missCalls.length, 0),
  extraCallTotal: rows.reduce((s, r) => s + r.extraCalls.length, 0),
  missingStrTotal: rows.reduce((s, r) => s + r.missStr.length, 0),
  apiGapCount: apiGap.length,
};
fs.writeFileSync(OUT, JSON.stringify({ summary, rows, apiGap, onlyOff, onlyOur }, null, 1));
console.log(JSON.stringify(summary));
if (MD) {
  const short = (s) => s.replace(/^_objc_msgSend\$/, "msg:").replace(/^_OBJC_CLASS_\$_/, "");
  const L = ["# 代码对齐 · 逐函数调用面比对", "", "```", JSON.stringify(summary), "```", "",
    `## 调用面缺口最大的 ${Math.min(TOP, rows.length)} 个同名函数`, "",
    "| 函数 | 指令 官/我 | missing（官方调了我方没调） | extra（我方多调） |", "|---|---|---|---|"];
  for (const r of rows.slice(0, TOP)) {
    const miss = [...r.missCalls.map(short), ...r.missCls.map((c) => "class:" + c), ...r.missStr.map((s) => `"${s.slice(0, 36)}"`)];
    L.push(`| ${r.fn.slice(0, 66)} | ${r.offInsns}/${r.ourInsns} | ${miss.slice(0, 16).join(", ")}${miss.length > 16 ? ` …+${miss.length - 16}` : ""} | ${r.extraCalls.slice(0, 6).map(short).join(", ")}${r.extraCalls.length > 6 ? ` …+${r.extraCalls.length - 6}` : ""} |`);
  }
  L.push("", "## 调用方数量不同的被调目标（系统 API / 选择器 / 内部函数）", "", "| 被调目标 | 调用方数 官/我 |", "|---|---|");
  for (const g of apiGap.slice(0, 400)) L.push(`| ${short(g.callee).slice(0, 100)} | ${g.offCallers}/${g.ourCallers} |`);
  L.push("", "## 仅官方有的函数", "", ...onlyOff.map((s) => `- ${s.slice(0, 130)}`), "", "## 仅我方有的函数", "", ...onlyOur.map((s) => `- ${s.slice(0, 130)}`));
  fs.writeFileSync(MD, L.join("\n"));
}
