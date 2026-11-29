// G17（2026-11-18）：包根 mcp 引擎的 .d.ts 是 tsc declaration 产物（tsconfig 平时
// declaration:false，靠 build 时机再生成），曾出现两份声明随 src 演进而漏再生成的
// 漂移——session.d.ts 残留 24 个运行时已不存在的名字（台账 45 退役的 mouse 三工具
// Schema/Tool 与指针持有锁族、MOVE_NOTE/MOUSE_UP_NOTE/MOUSE_DOWN_NOTE、官方 2026-09
// 折叠的 double/triple/right/middleClick Schema/Tool，证据 upstream/zcode-cua-0.6.5.index.js
// :40215-40217）并漏声明 18 个现行导出（paste 等，:40383/:44139）；tools.d.ts 残留
// 台账 16 退役的 withKillSwitchPreflight、漏声明 withActionPolicy。本脚本挂在 build
// 之后，把 build 的 esbuild 入口面（errors/client/session/tools 四文件）逐一对账：
// 每份 .d.ts 尾部 export 列表必须与对应 .js 的运行时导出键完全一致，防止再次漂移。
//
// AUD-5（R3，2026-11-19）：上述名字级对账存在盲区——收口批曾手删 session.d.ts 23 行，
// export 列表仍引用 scrollNote/mouseButtonEnum/OFFICIAL_CUA_FRAME_INTEGRITY_META_KEY
// 但对应 declare 已被删（src/mcp/session.ts 与 mcp/session.js 运行时均 live），本脚本
// 因只对账 export 名与 js 键而照常通过。故新增 declare 级对账：export 列表中每个名字
// 必须在 .d.ts 主体里有对应声明（declare function/var/class/... 或顶层 interface/type），
// 名字缺失即失败，逼手工稿走 tsc 再生成而不是手删。
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import assert from "node:assert/strict";

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

// 入口清单直接取自 package.json build 脚本的 esbuild 入口（src/mcp/*.ts → mcp/*.js），
// 不在本测试里重复维护，避免后续新增入口时校验清单悄悄过期。
const pkg = JSON.parse(readFileSync(join(packageRoot, "package.json"), "utf8"));
const BUILD_ENTRIES = [
  ...pkg.scripts.build.matchAll(/src\/mcp\/([A-Za-z0-9_-]+)\.ts/g),
].map((m) => m[1]);
assert.ok(
  BUILD_ENTRIES.length > 0,
  "package.json build 脚本必须声明 src/mcp/*.ts esbuild 入口",
);

for (const name of BUILD_ENTRIES) {
  const dts = readFileSync(join(packageRoot, "mcp", `${name}.d.ts`), "utf8");
  const exportMatches = [...dts.matchAll(/export\s*\{([^}]*)\}\s*;/g)];
  assert.ok(exportMatches.length > 0, `mcp/${name}.d.ts 必须有 export 列表`);
  // tsc 产物只应有一条总导出语句；出现多条即格式异常，直接报错。
  assert.equal(exportMatches.length, 1, `mcp/${name}.d.ts export 语句应为一条`);
  const declared = exportMatches[0][1]
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const mod = await import(`../mcp/${name}.js`);
  const runtime = Object.keys(mod).sort();

  const ghost = declared.filter((n) => !runtime.includes(n));
  const missing = runtime.filter((n) => !declared.includes(n));

  // AUD-5：declare 级对账。收集 .d.ts 主体里所有被声明的名字——tsc 产物里
  // 值与函数是 declare var/const/let/function（var 可一条语句声明多个名字），
  // class/enum/namespace 也是 declare 前缀；interface 与顶层 type 别名无 declare 前缀。
  const declaredNames = new Set();
  for (const m of dts.matchAll(
    /^declare\s+(?:abstract\s+)?(?:function|class|enum|namespace|type|interface)\s+([A-Za-z0-9_$]+)/gm,
  )) {
    declaredNames.add(m[1]);
  }
  for (const m of dts.matchAll(/^declare\s+(?:var|const|let)\s+([^;]+);/gm)) {
    for (const part of m[1].split(",")) {
      const id = part.trim().match(/^([A-Za-z0-9_$]+)/);
      if (id) declaredNames.add(id[1]);
    }
  }
  for (const m of dts.matchAll(/^(?:interface|type)\s+([A-Za-z0-9_$]+)/gm)) {
    declaredNames.add(m[1]);
  }
  // export { a as b } 时本地声明名是 a、对外暴露 b，对账本地名。
  const undeclared = declared
    .map((n) => (n.includes(" as ") ? n.split(/\s+as\s+/)[0] : n))
    .filter((n) => !declaredNames.has(n));

  assert.deepEqual(
    { ghost, missing, undeclared },
    { ghost: [], missing: [], undeclared: [] },
    `mcp/${name}.d.ts 与 mcp/${name}.js 导出面漂移` +
      `（ghost=声明了但运行时不存在，missing=运行时有但未声明，` +
      `undeclared=export 列表引用但 .d.ts 主体缺 declare）。` +
      `请以 tsc -p tsconfig.json --declaration --emitDeclarationOnly 重新生成 d.ts。`,
  );
}

console.log(
  "dts-export-parity: errors/client/session/tools 的 .d.ts 导出面与 .js 运行时一致，export 名均有 declare 背书 ✓",
);
