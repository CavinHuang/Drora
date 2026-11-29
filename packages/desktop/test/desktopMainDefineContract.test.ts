import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import tsupConfig from "../tsup.config";

// 修复原因（2026-11-29，分歧台账 78 续二）：台账 77 把注入方 tsup.config.ts 的编译期常量改成官方名
// __ZCODE_PACKAGED_AGENT_TELEMETRY_ENV__，消费方 desktopRuntimeEnv.ts 仍读 __DRORA_ 名。消费方靠
// declare const 声明，typecheck 不报错；运行时 typeof 恒为 undefined，打包态给 agent 的遥测环境静默
// 退回进程环境，现有门禁全绿。这里把「main 源码声明的每个编译期常量都必须由 main 的 define 注入」
// 钉成契约：两侧名字再漂移，这条就红。

function getDefines(configName: string): Record<string, string> {
  const configs = Array.isArray(tsupConfig) ? tsupConfig : [tsupConfig];
  const target = configs.find((config) => config.name === configName);
  expect(target).toBeDefined();
  return target?.define ?? {};
}

function collectTsFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) collectTsFiles(full, acc);
    else if (/\.tsx?$/.test(entry.name) && !/\.d\.ts$/.test(entry.name)) acc.push(full);
  }
  return acc;
}

describe("desktop main 编译期常量契约", () => {
  it("main 源码 declare 的每个编译期常量都由 tsup main 的 define 注入", () => {
    const mainRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "main");
    const declared = new Set<string>();
    for (const file of collectTsFiles(mainRoot)) {
      for (const match of readFileSync(file, "utf8").matchAll(/declare const (__[A-Z][A-Z0-9_]*__)/g)) {
        declared.add(match[1] ?? "");
      }
    }
    // 防空转：扫描面里必须包含这次修复的常量
    expect(declared.has("__ZCODE_PACKAGED_AGENT_TELEMETRY_ENV__")).toBe(true);
    const defines = getDefines("main");
    expect([...declared].filter((name) => !(name in defines))).toEqual([]);
  });
});
