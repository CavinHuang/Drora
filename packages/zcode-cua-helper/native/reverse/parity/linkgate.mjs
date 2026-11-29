#!/usr/bin/env node
// 链接完整性门禁（矩阵用薄壳）：实现单一出处在包工具链 tools/check-native-link-integrity.mjs
// （已并入 verify:mac 验收链；回归测试 test/native-link-integrity.mjs）。
// 用法：node linkgate.mjs <.node>   有违规退出 1
import process from "node:process";
import { checkNativeLinkIntegrity } from "../../../tools/check-native-link-integrity.mjs";

const bin = process.argv.slice(2).find((a) => !a.startsWith("--") && a.endsWith(".node"));
if (!bin) { console.error("usage: linkgate.mjs <.node>"); process.exit(2); }
const r = checkNativeLinkIntegrity(bin);
console.log(`[linkgate] ${bin}\n  动态查找符号 ${r.total} 个（系统 ${r.system} / 内部 ${r.internal.length}）`);
for (const s of r.internal) console.log(`  ✗ 内部未定义符号：${s}`);
process.exit(r.internal.length ? 1 : 0);
