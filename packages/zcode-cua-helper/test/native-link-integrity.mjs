#!/usr/bin/env node
// 回归：tools/check-native-link-integrity.mjs 的符号分类。
// 背景（2026-11-23）：扩展行为矩阵抓到两条空指针崩溃——PostToPidMouseEventMod 的共享头
// 声明（uint64_t）与定义（uint32_t）名修饰不同、ZCodePostKeyboardEventToWindowImpl 只有
// 前向声明，二者都以「(undefined) external … (dynamically looked up)」形态留在产物里。
// 本测试把当时的真实 nm -m 行钉成夹具：分类器必须抓住这两条、放过系统符号。
// 用法：node test/native-link-integrity.mjs
import assert from "node:assert/strict";
import {
  classifyDynamicLookups,
  listDynamicLookups,
} from "../tools/check-native-link-integrity.mjs";

// 当时的真实输出行（nm -m ax_native_mac.node | grep 'dynamically looked up'）
const NM_TEXT = [
  "                 (undefined) external _CATransform3DMakeScale (dynamically looked up)",
  "                 (undefined) external _OBJC_CLASS_$_CALayer (dynamically looked up)",
  "                 (undefined) external _SecCodeCheckValidity (dynamically looked up)",
  "                 (undefined) external _TISCopyCurrentKeyboardLayoutInputSource (dynamically looked up)",
  "                 (undefined) external __Z22PostToPidMouseEventModi11CGEventType7CGPointiy (dynamically looked up)",
  "                 (undefined) external __ZN12_GLOBAL__N_134ZCodePostKeyboardEventToWindowImplEP9__CGEventij (dynamically looked up)",
  "                 (undefined) external _audit_token_to_pid (dynamically looked up)",
  "                 (undefined) external _kCAAlignmentCenter (dynamically looked up)",
  "00000000000090d0 (__TEXT,__text) external __Z22PostToPidMouseEventModi11CGEventType7CGPointij",
  "000000000004615c (__TEXT,__text) non-external (was a private external) __ZN12_GLOBAL__N_1L4CopyBark",
  "",
].join("\n");

const lookups = listDynamicLookups(NM_TEXT);
assert.equal(lookups.length, 8, "只收带 (dynamically looked up) 的行");
assert.equal(lookups[0], "_CATransform3DMakeScale");
assert.ok(!lookups.some((s) => s.includes("CGPointij")), "有定义的符号不得被收进来");

const classified = classifyDynamicLookups(NM_TEXT);
assert.equal(classified.total, 8);
assert.equal(classified.system, 6, "系统符号单列");
assert.deepEqual(classified.internal, [
  "__Z22PostToPidMouseEventModi11CGEventType7CGPointiy",
  "__ZN12_GLOBAL__N_134ZCodePostKeyboardEventToWindowImplEP9__CGEventij",
]);

// 已修复形态：只剩系统符号
const clean = NM_TEXT.split("\n")
  .filter((l) => !/__Z.*dynamically looked up/.test(l))
  .join("\n");
assert.deepEqual(classifyDynamicLookups(clean).internal, []);

// 边界：空输入 / 仅有已定义符号
assert.deepEqual(classifyDynamicLookups(""), { total: 0, system: 0, internal: [] });
assert.deepEqual(
  classifyDynamicLookups("0000000000000000 (__TEXT,__text) external __Z1fv").internal,
  [],
);

console.log("native-link-integrity: OK");
