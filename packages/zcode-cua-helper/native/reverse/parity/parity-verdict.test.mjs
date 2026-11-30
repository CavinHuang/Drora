#!/usr/bin/env node
// 判级辅助的用例（node --test parity/parity-verdict.test.mjs）：nodeAt / crossSideSwap。全部是纯函数。
// 背景（2026-11-26）：screencapture 对像素相同的面板给出两种 PNG 编码，stack-two-groups 首跑 off=A/our=B、
// 换序 off=B/our=A，两轮都是值差；自噪音轮恰好各自一致，被判成 stable。两侧都产出过对方的值 → 不归属于侧别。
import test from "node:test";
import assert from "node:assert/strict";
import { nodeAt, crossSideSwap, sideFlipExplains, classifyObs } from "./parity-engine.mjs";

// 观测树：{ ret: { panels: [ { png: <buf>, x: <num> } ] } }（typed 形态）
const tree = (sha, x = 4780) => ["obj", null, [["ret", ["obj", null, [["panels", ["arr", [["obj", null, [["png", ["buf", 26583, sha, { w: 320, h: 230 }]], ["x", ["num", x]]]]]]]]]]]];
const A = "21ed0ed5c691", B = "39f608fb07fe";

test("nodeAt：按 diffTree 的路径格式取到数组元素里的字段；缓冲节点原样返回", () => {
  const t = tree(A);
  assert.deepEqual(nodeAt(t, ".ret.panels[0].png"), ["buf", 26583, A, { w: 320, h: 230 }]);
  assert.deepEqual(nodeAt(t, ".ret.panels[0].x"), ["num", 4780]);
  assert.equal(nodeAt(t, ".ret.panels[1].x"), undefined);
  assert.equal(nodeAt(t, ".ret.nope.x"), undefined);
  assert.equal(nodeAt(t, ".ret.panels[0].<ctor>"), undefined);
});

test("crossSideSwap：两侧在两轮里互换取值 → true（每个侧都产出过两个值）", () => {
  const paths = classifyObs(tree(A), tree(B)).paths;
  assert.equal(paths.length, 1);
  assert.equal(crossSideSwap(paths, tree(A), tree(B), tree(B), tree(A)), true);
});

test("crossSideSwap：取值差归属于侧别（两轮里官方恒 A、我方恒 B）→ false", () => {
  const paths = classifyObs(tree(A), tree(B)).paths;
  assert.equal(crossSideSwap(paths, tree(A), tree(B), tree(A), tree(B)), false);
});

test("crossSideSwap：只有一条路径互换、另一条恒定 → false（不能让一条噪声路径盖住真差异）", () => {
  const t = (sha, x) => ["obj", null, [["a", ["buf", 1, sha, {}]], ["b", ["num", x]]]];
  const paths = classifyObs(t(A, 1), t(B, 2)).paths;
  assert.equal(paths.length, 2);
  assert.equal(crossSideSwap(paths, t(A, 1), t(B, 2), t(B, 2), t(A, 1)), true); // 两条都互换
  assert.equal(crossSideSwap(paths, t(A, 1), t(B, 2), t(B, 5), t(A, 2)), false); // b 路径不互换（官方恒 5、我方恒 2）
});

test("crossSideSwap：路径取不到节点（存在性差异等）→ false；空差异清单 → false", () => {
  assert.equal(crossSideSwap([{ path: ".ret.panels[1].png" }], tree(A), tree(B), tree(B), tree(A)), false);
  assert.equal(crossSideSwap([], tree(A), tree(B), tree(B), tree(A)), false);
});

// ---- 单侧逐轮自变（2026-11-26 傍晚）：首跑差异路径全部落在某一侧自己的首跑↔换序变化里 → 不算稳定差异 ----
// 背景：scrollAt/down 首跑官方读到 scroll=0 + 滚轮落在旧光标位置，其余三轮官方与我方四次同形；自噪音两轮各自一致。
const t3 = (scroll, first) => ["obj", null, [["state", ["obj", null, [["scroll", ["num", scroll]]]]], ["log", ["str", first]]]];
test("sideFlipExplains：首跑差异路径全在官方自己的首跑↔换序变化里 → true", () => {
  const first = classifyObs(t3(0, "wheel@old"), t3(3, "moved;wheel")).paths;
  const offFlip = classifyObs(t3(0, "wheel@old"), t3(3, "moved;wheel")).paths.map((d) => d.path);
  const ourFlip = classifyObs(t3(3, "moved;wheel"), t3(3, "moved;wheel")).paths.map((d) => d.path);
  assert.equal(first.length, 2);
  assert.equal(sideFlipExplains(first, offFlip, ourFlip), true);
});
test("sideFlipExplains：两侧各自四轮都稳定（官方恒 A、我方恒 B）→ false，仍是稳定差异", () => {
  const first = classifyObs(t3(0, "A"), t3(3, "B")).paths;
  assert.equal(sideFlipExplains(first, [], []), false);
});
test("sideFlipExplains：还有一条路径两侧稳定地不同（真差异）→ false，噪声路径不能盖住它", () => {
  const t = (scroll, tag, other) => ["obj", null, [["scroll", ["num", scroll]], ["tag", ["str", tag]], ["other", ["num", other]]]];
  const first = classifyObs(t(0, "wheel@old", 1), t(3, "moved;wheel", 2)).paths; // scroll / tag / other 三条
  const offFlip = classifyObs(t(0, "wheel@old", 1), t(3, "moved;wheel", 1)).paths.map((d) => d.path); // 官方只在 scroll / tag 上变
  assert.equal(sideFlipExplains(first, offFlip, []), false);
  assert.equal(sideFlipExplains([], [], []), false);
});
