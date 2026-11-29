#!/usr/bin/env node
// mac 原生 addon 链接完整性检查：产物里不得有「运行时动态查找」的内部 C++ 符号。
//
// 为什么需要：node addon 以 `-undefined dynamic_lookup` 链接，声明与定义不一致
// （参数类型不同导致 C++ 名修饰不同、或只有前向声明没有定义）时，调用方引用的那个
// 符号从未被定义，却会被链接器静默放行；运行时 dlsym 查不到 → 调用地址 0 → SIGSEGV。
// 2026-11-23 扩展行为矩阵即由此抓到两条崩溃路径（dragToPid 合法调用、后台会话
// mouseUp），根因见 native/reverse/batches/link25-batch25.md。官方产物同类符号数为 0。
//
// 口径：`nm -m` 输出里标了 `(dynamically looked up)` 且以 `__Z` 开头的符号即违规。
// 系统符号（`_CALayer`、`_SecCode…`、`_TIS…`、`_audit_token_to_pid`、`_kCA…` 等）属
// 正常形态——宿主进程加载了对应框架后可解析，官方产物也有数十个，不在检查范围内。
//
// 用法：node tools/check-native-link-integrity.mjs <ax_native_mac.node>   有违规退出 1
import { execFileSync } from "node:child_process";
import process from "node:process";
import { pathToFileURL } from "node:url";

/** 从 `nm -m` 文本里挑出「动态查找」的符号名。纯函数，便于回归测试。 */
export function listDynamicLookups(nmText) {
  const out = [];
  for (const raw of String(nmText).split("\n")) {
    const line = raw.trim();
    if (!line.endsWith("(dynamically looked up)")) continue;
    out.push(line.slice(0, -"(dynamically looked up)".length).trim().split(/\s+/).pop());
  }
  return out;
}

const isInternal = (symbol) => symbol.startsWith("__Z");

/** 返回 { total, system, internal: string[] }。 */
export function classifyDynamicLookups(nmText) {
  const all = listDynamicLookups(nmText);
  const internal = all.filter(isInternal);
  return { total: all.length, system: all.length - internal.length, internal };
}

export function checkNativeLinkIntegrity(addonPath) {
  const nmText = execFileSync("nm", ["-m", addonPath], { encoding: "utf8", maxBuffer: 1 << 26 });
  return classifyDynamicLookups(nmText);
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const addonPath = process.argv[2];
  if (!addonPath) {
    console.error("usage: check-native-link-integrity.mjs <ax_native_mac.node>");
    process.exit(2);
  }
  let result;
  try {
    result = checkNativeLinkIntegrity(addonPath);
  } catch (error) {
    console.error(`[link-integrity] nm 执行失败：${error?.message ?? error}`);
    process.exit(2);
  }
  console.log(
    `[link-integrity] ${addonPath}\n  动态查找符号 ${result.total} 个（系统 ${result.system} / 内部 ${result.internal.length}）`,
  );
  for (const symbol of result.internal) console.error(`  ✗ 内部未定义符号：${symbol}`);
  process.exit(result.internal.length ? 1 : 0);
}
