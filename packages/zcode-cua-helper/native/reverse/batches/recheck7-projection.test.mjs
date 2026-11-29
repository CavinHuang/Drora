#!/usr/bin/env node
// recheck7-projection.test.mjs —— 13/13 投影单测补档（批次 8 · recheck7，2026-11-21）
//
// 用法：ZCODE_CUA_LIVE_NATIVE=1 node batches/recheck7-projection.test.mjs <addon.node>
//   （钩子 projectFrameContentForTest 仅在 ZCODE_CUA_LIVE_NATIVE=1 时注册——官方与
//   自建同门；批次 sck-frame-stream §五曾以 13 用例 13/13 PASS 验证但脚本未存档，
//   本文件按官方投影函数重写补档）
//
// 依据（官方 3.18.2 发行物反汇编，otool -tV）：
//   - NAPI 面 projectFrameContentForTest 0x15c0c：6 参（content[4]/frame[4]/
//     outW/outH/scaleX/scaleY）；两矩形走 TestProjectionRect 0x43f1c（IsArray/
//     len==4/typeof number/有限）；outW/outH 有限+≥1+整数（frintm）；scale 双参
//     typeof number；不过 → null。
//   - ComputeFrameContentProjection 0x40cf0；scale 门 0x40dd4-0x40e34 位级正有限
//     ccmp 链（±0/负/±inf/NaN 拒、正 denormal 过——0x3fe/0xffffffffffffe 常量族，
//     通过集 bits∈[1,0x7FEFFFFFFFFFFFFF]，与 FrameInfoPositiveNumber 0x4089c 链
//     数学等价——批次 8 recheck7 机器解码定谳）。
//   - 后续门：两维容差均对 scaleX |content.wh−frame.wh×scaleX|≤max(2,·×0.02)；
//     scaled=content×scaleY 非 Null/空/有限；scaled ⊆ inset((0,0,outW,outH),-1,-1)；
//     isect=Integral(scaled)∩viewport；pointer=frame.xy+(isect.xy/scaleY−
//     content.xy)×ratio、size=ratio×(isect.wh/scaleY)，ratio=frame.wh/content.wh。
//
// 13 用例 = 参数面 5（1-5）+ scale 位级门 5（6-10）+ 几何门 2（11 容差/12 内嵌）
//         + 数值通过 1（13，含批次 sck-frame-stream §五的非零 origin 数值断言）。
import { createRequire } from 'node:module';
const target = process.argv[2];
if (!target) {
  console.error('usage: ZCODE_CUA_LIVE_NATIVE=1 node recheck7-projection.test.mjs <addon.node>');
  process.exit(2);
}
const require2 = createRequire(import.meta.url);
const addon = require2(target.startsWith('/') ? target : new URL(target, `file://${process.cwd()}/`).href);
const f = addon.projectFrameContentForTest;
if (typeof f !== 'function') {
  console.error('FATAL: projectFrameContentForTest 不可见（需 ZCODE_CUA_LIVE_NATIVE=1）');
  process.exit(2);
}

const eq4 = (a, b) => Array.isArray(a) && a.length === 4 && a.every((v, i) => v === b[i]);
let pass = 0, fail = 0;
function t(no, name, run) {
  let ok, detail;
  try { ok = run(); } catch (e) { ok = false; detail = String(e); }
  if (ok) { pass++; console.log(`PASS ${no} ${name}`); }
  else { fail++; console.log(`FAIL ${no} ${name}${detail ? ' :: ' + detail : ''}`); }
}

// —— 参数面（0x15c0c NAPI 门）——
t(1, 'arity 5 → null', () => f([0, 0, 100, 100], [0, 0, 100, 100], 200, 200, 1) === null);
t(2, 'content 非数组 → null', () => f('x', [0, 0, 100, 100], 200, 200, 1, 1) === null);
t(3, 'frame 元素 NaN → null', () => f([0, 0, 100, 100], [0, NaN, 100, 100], 200, 200, 1, 1) === null);
t(4, 'outW=0.5（<1）→ null', () => f([0, 0, 100, 100], [0, 0, 100, 100], 0.5, 200, 1, 1) === null);
t(5, 'outH=1.5（非整数）→ null', () => f([0, 0, 100, 100], [0, 0, 100, 100], 200, 1.5, 1, 1) === null);
// —— scale 位级正有限门（0x40dd4-0x40e34 ccmp 链）——
t(6, 'scaleX=-1（负拒）→ null', () => f([0, 0, 350, 250], [0, 0, 350, 250], 400, 300, -1, 1) === null);
t(7, 'scaleY=-2（负拒）→ null', () => f([0, 0, 350, 250], [0, 0, 350, 250], 400, 300, 1, -2) === null);
t(8, 'scaleX=0（+0 拒）→ null', () => f([0, 0, 350, 250], [0, 0, 350, 250], 400, 300, 0, 1) === null);
t(9, 'scaleX=Infinity（inf 拒）→ null', () => f([0, 0, 350, 250], [0, 0, 350, 250], 400, 300, Infinity, 1) === null);
t(10, 'scaleY=NaN（NaN 拒）→ null', () => f([0, 0, 350, 250], [0, 0, 350, 250], 400, 300, 1, NaN) === null);
// —— 几何门 ——
t(11, '容差门外（|400−350|>max(2,7)）→ null',
  () => f([0, 0, 400, 250], [0, 0, 350, 250], 400, 300, 1, 1) === null);
t(12, '内嵌门外（scaled 越 viewport inset(-1)）→ null',
  () => f([-50, 0, 350, 250], [0, 0, 350, 250], 400, 300, 1, 1) === null);
// —— 数值通过（与官方公式逐分量断言；批次 sck-frame-stream §五数值）——
t(13, '非零 origin 通过：crop=[5,10,350,250] pointer=[5,8,350,250]', () => {
  const r = f([5, 10, 350, 250], [5, 8, 350, 250], 400, 300, 1, 1);
  return r !== null && eq4(r.crop, [5, 10, 350, 250]) && eq4(r.pointer, [5, 8, 350, 250]);
});

console.log(`${pass}/${pass + fail} PASS${fail ? '，' + fail + ' FAIL' : ''}`);
process.exit(fail ? 1 : 0);
