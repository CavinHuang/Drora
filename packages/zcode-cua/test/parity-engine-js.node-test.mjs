#!/usr/bin/env node
// CUA 引擎对照工具（tools/parity-engine-js.mjs）与反打包工具（tools/debundle-engine.mjs）的回归测试
//（spec：specs/cua-engine-alignment.md §四.1／§四.2）。纯函数部分不依赖官方锚；反打包一段读仓内锚
// upstream/zcode-cua-0.6.6.r1-4.2.0.index.js（随仓库入库，CI 可跑）。
// 运行：node --test test/parity-engine-js.node-test.mjs
import { strict as assert } from "node:assert";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(join(packageRoot, "package.json"));
const ts = require("typescript");
const parity = await import("../tools/parity-engine-js.mjs");
const { canonLabel, baseName, readAnchorBody, tagRegions, splitUnits, pairUnits, refNames } = parity;
const debundle = await import("../tools/debundle-engine.mjs");

const parse = (code) => ts.createSourceFile("x.js", code, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);

test("canonLabel：懒模块标签归一成 kebab 路径，只用于报告", () => {
  assert.equal(canonLabel("src/broker/server/helperLauncher.ts"), "broker/server/helper-launcher");
  assert.equal(canonLabel("src/vendor-shared/intranetDefaults.ts"), "vendor-shared/intranet-defaults");
  assert.equal(canonLabel("broker/server/helper-launcher.js"), "broker/server/helper-launcher");
  assert.equal(canonLabel(""), "");
});

test("baseName：去掉 esbuild 改名序号；下划线后的数字与基名不存在的不是序号", () => {
  const known = new Set(["join", "error"]);
  assert.equal(baseName("join12", known), "join");
  assert.equal(baseName("error622", known), "error");
  assert.equal(baseName("MH_MAGIC_64", known), "MH_MAGIC_64");
  assert.equal(baseName("sha256", known), "sha256");
  assert.equal(baseName("createComputerUseRuntime", known), "createComputerUseRuntime");
  // 不给 known：只排除下划线形态
  assert.equal(baseName("sha256"), "sha");
  assert.equal(baseName("FAT_MAGIC_64"), "FAT_MAGIC_64");
});

test("readAnchorBody：跳过文件头的 // 说明行", () => {
  assert.equal(readAnchorBody("// a\n// b\nvar x = 1;\n// c\n"), "var x = 1;\n// c\n");
});

test("tagRegions：第三方块、hono、服务端副本按语句特征标注，不依赖序号", () => {
  const code = [
    "var a = 1;",
    'var require_uri = __commonJS({ "../../node_modules/ajv/dist/uri.js"(exports) {} });',
    "var init_helperInstaller = __esm({ \"src/broker/server/helperInstaller.ts\"() {} });",
    "var util;",
    'var BROKER_UNAVAILABLE_CODE = "broker_unavailable";',
    "var PermissionBrokerError = class extends Error {};",
    "var GlobalRequest = global.Request;",
    "var requestPrototype = {};",
    "var BROKER_METHODS = [];",
    "var MAX_DRAIN_BYTES = 1;",
    "var SAFE_VARIANT = /x/;",
    "function helperLogDateStamp() {}",
  ].join("\n");
  const sf = parse(code);
  const tags = tagRegions(sf.statements, sf);
  assert.deepEqual(tags, ["engine", "tp-cjs", "engine", "tp-block", "engine", "engine", "tp-hono", "tp-hono", "server-copy", "server-copy", "engine", "engine"]);
});

test("refNames：引用按 AST 级算，属性名、键名、方法名、声明名不算", () => {
  // 解构参数的属性名 a 不是引用；绑定名 alias 在函数体里被读到才算引用
  const refs = refNames("function f(env, { a: alias }) { return env.ZCODE_ENV ?? g({ a: 1, b }) ?? alias; }");
  assert.deepEqual([...refs].sort(), ["alias", "b", "env", "g"]);
  assert.deepEqual([...refNames("function h({ a: alias }) { return 1; }")], []);
});

test("splitUnits：懒模块下钻、跳过 import／接线／助手／前置声明／use strict／init 调用，多声明 var 拆分，显式自身属性归一", () => {
  const code = [
    'import { join } from "node:path";',
    "var __defProp = Object.defineProperty;",
    "var X;",
    "var X_exports = {};",
    "__export(X_exports, { a: () => a });",
    "var a = 1, b = a + 1;",
    "function f(x) {}",
    "function g(p) { return { platform: platform2 }; }",
    'var init_x = __esm({ "src/foo/bar.ts"() {',
    '  "use strict";',
    "  init_y();",
    "  B_C = 2;",
    "  C = class extends Error {};",
    "}});",
  ].join("\n");
  const known = new Set(["platform", "platform2"]);
  const units = splitUnits(code, known, "x");
  assert.deepEqual(
    units.map((u) => [u.name, u.label]),
    [["a", ""], ["b", ""], ["f", ""], ["g", ""], ["B_C", "foo/bar"], ["C", "foo/bar"]],
  );
  assert.deepEqual(units[0].toks, ["ID:a", "P:=", "NUM:1"]);
  assert.deepEqual(units[1].toks, ["ID:b", "P:=", "ID:a", "P:+", "NUM:1"]);
  // 别名归一：platform2 → platform（基名已知），随后 `{ platform: platform }` 归一成简写
  assert.deepEqual(units[3].toks.filter((t) => /platform/.test(t)), ["ID:platform"]);
  assert.deepEqual(units[4].toks, ["ID:B_C", "P:=", "NUM:2"]);
});

test("pairUnits：按基名配对，同哈希 EQUAL、否则 DIFF；配不上的分到各自 ONLY-IN", () => {
  const mk = (name, toks) => ({ name, toks, hash: toks.join("|"), n: toks.length, label: "", refs: new Set() });
  const official = [mk("join", ["ID:join", "P:=", "NUM:1"]), mk("f2", ["ID:f2", "P:(", "P:)"]), mk("onlyO", ["ID:x"])];
  const ours = [mk("join9", ["ID:join", "P:=", "NUM:1"]), mk("f", ["ID:f", "P:(", "P:)", "P:;"]), mk("onlyR", ["ID:y"])];
  const known = new Set(["join", "f"]);
  const { equal, diff, onlyOfficial, onlyOurs } = pairUnits(official, ours, known);
  assert.deepEqual(equal.map((e) => e.o.name), ["join"]);
  assert.deepEqual(diff.map((d) => d.o.name), ["f2"]);
  assert.deepEqual(onlyOfficial.map((u) => u.name), ["onlyO"]);
  assert.deepEqual(onlyOurs.map((r) => r.name), ["onlyR"]);
});

test("Drora 有意分歧登记在反打包工具的补丁表里，且每条都带原因类别", () => {
  const kinds = new Set(debundle.DRORA_PATCHES.map((p) => p.kind));
  assert.deepEqual([...kinds].sort(), ["build-id", "passthrough", "route-a", "version"]);
  for (const patch of debundle.DRORA_PATCHES) {
    assert.ok(patch.module.startsWith("src/"), patch.module);
    assert.notEqual(patch.search, patch.replacement);
  }
  assert.deepEqual(debundle.IDENTITY_REPLACEMENTS, [
    ["ZCode Computer Use", "Drora Computer Use"],
    ["dev.zcode.cua-helper", "dev.drora.cua-helper"],
  ]);
});

test("反打包：读仓内锚，Helper 管理区间能完整还原，补丁锚点全部命中，未解析只剩编译期 define", async () => {
  const code = await debundle.main(["--from", "src/broker/shared/cua-env.ts", "--to", "src/broker/server/helperInstaller.ts", "--print"]);
  assert.equal(code, 0);
});

// ---- R3 宿主侧对照工具（tools/parity-host-r3.mjs，spec §四.4）----
const r3 = await import("../tools/parity-host-r3.mjs");
const { structTokens: r3Tokens, diffHunks: r3Diff, compare: r3Compare, cuaSliceRange } = r3;

test("structTokens：压缩形态归一——!0/!1→布尔、括号透明、逗号序列、keepNames 注解与类 static 块跳过、TS 类型语法不记", () => {
  const minified = 'class{static{i(this,"X")}_n=0;constructor(t){this.n=t}async f(e){try{e.g?.(),u9(open,NN(e),{env:g9(e.env)},(r)=>{if(r)throw new ot("launch_failed",r,{cause:r})}),t()}catch(r){n(!1)}}}i(f,"f");';
  const restored = "class X { static {} _n = 0; constructor(t: unknown) { this.n = t } async f(e: any) { try { e.g?.(); await u9(open, NN(e), { env: g9(e.env) }, (r) => { if (r) throw new ot('launch_failed', r, { cause: r }); }); t(); } catch (r) { n(false); } } }";
  assert.deepEqual(r3Tokens(minified, "x.js"), r3Tokens(restored, "x.ts"));
  // 类型实参 / as 断言 / 非空断言 不进指纹
  assert.deepEqual(r3Tokens("new Promise<void>((t) => t())", "x.ts"), r3Tokens("new Promise((t) => t())", "x.js"));
  assert.deepEqual(r3Tokens("(e as Error).message", "x.ts"), r3Tokens("e.message", "x.js"));
});

test("diffHunks：LCS 多 hunk，插入与删除各自成段", () => {
  const hunks = r3Diff(["ID", "P:(", "P:)"], ["ID", "P:(", "STR:x", "P:)"]);
  assert.equal(hunks.length, 1);
  assert.deepEqual(hunks[0].ours, ["STR:x"]);
  assert.deepEqual(hunks[0].official, []);
});

test("compare：同名声明按 CUA 段优先配对；R1 来源的声明只记覆盖不比结构；单侧分别归入 ONLY-IN", () => {
  const mk = (name, toks, pos = 0) => ({ name, kind: "fn", toks, line: 1, pos });
  const official = [mk("readJsonObject", ["A"], 10), mk("readJsonObject", ["B"], 500), mk("onlyOfficial", ["X"], 520), mk("helperVerifierFn", ["Y"], 530)];
  const ours = [mk("readJsonObject", ["B"]), { name: "helperVerifierFn", kind: "r1", toks: null }, mk("onlyOurs", ["Z"])];
  const { equal, diff, onlyOfficial, onlyOurs, viaR1 } = r3Compare(official, ours, { start: 400, end: 600 });
  assert.equal(equal.length, 1); // readJsonObject 配到段内的那个
  assert.equal(diff.length, 0);
  assert.equal(viaR1, 1);
  assert.deepEqual(onlyOfficial.map((u) => u.name), ["onlyOfficial"]);
  assert.deepEqual(onlyOurs.map((u) => u.name), ["onlyOurs"]);
});

test("cuaSliceRange：锚点取 ZCODE_PLUGIN_ID 字面量与 createCuaPipSessionService 注解，不取压缩后的变量名", () => {
  // 官方 4.2.0 的真实形态：变量名是压缩产物（l0 / a7），锚点只认字面量与注解名。
  const pretty = [
    "var a=1;",
    'var l0 = "ZCODE_PLUGIN_ID", yw = "computer-use@zcode-plugins-official";',
    "function a7() {}",
    'i(a7, "createCuaPipSessionService");',
    "var z=2;",
  ].join("\n");
  const r = cuaSliceRange(pretty);
  assert.ok(r.start > 0 && r.end > r.start);
  assert.equal(pretty.slice(r.start, r.start + r3.CUA_SLICE_START.length), r3.CUA_SLICE_START);
  // 终点是注解语句的起点：终点的函数声明在它之前，落在切片内。
  assert.equal(pretty.slice(r.end), 'i(a7, "createCuaPipSessionService");\nvar z=2;');
  // 起点必须恰好一次；终点缺失或落在起点之前都直接抛错。
  assert.throws(() => cuaSliceRange("var nothing=1;"), /起点锚[\s\S]*应恰好出现一次，实际 0 次/u);
  assert.throws(() => cuaSliceRange(`${pretty}\nvar again = "ZCODE_PLUGIN_ID";`), /应恰好出现一次，实际 2 次/u);
  assert.throws(() => cuaSliceRange('var l0 = "ZCODE_PLUGIN_ID";'), /找不到 CUA 宿主段终点锚/u);
  assert.throws(
    () => cuaSliceRange('i(a7, "createCuaPipSessionService");\nvar l0 = "ZCODE_PLUGIN_ID";'),
    /找不到 CUA 宿主段终点锚/u,
  );
});

test("afterSliceProblems：终点之后不得再出现与本仓同名的声明（豁免的通用名除外），且第一条必须是登记的那一条", () => {
  const unit = (name, pos) => ({ name, pos, line: pos });
  const range = { start: 0, end: 100 };
  const ourNames = new Set(["verifyCuaHelperBundle", "readString", "readJsonObject", "formatErrorMessage"]);
  const clean = [unit("projectSelectionId", 200), unit("readString", 300), unit("readJsonObject", 400), unit("formatErrorMessage", 500)];
  assert.deepEqual(r3.afterSliceProblems(clean, range, ourNames), []);
  // 段外出现了未豁免的同名声明：有官方模块落到了终点锚之外，ONLY-IN-OFFICIAL 会少报。
  assert.deepEqual(
    r3.afterSliceProblems([unit("projectSelectionId", 200), unit("verifyCuaHelperBundle", 300)], range, ourNames),
    ["切片之后出现与本仓声明同名的官方声明：verifyCuaHelperBundle（R3 pretty 行 300）"],
  );
  // 第一条不是登记的那一条：有东西插到了段尾与它之间。
  assert.deepEqual(r3.afterSliceProblems([unit("someNewCuaModule", 200), ...clean], range, ourNames), [
    "切片之后的第一条声明是 someNewCuaModule（R3 pretty 行 200），不是登记的 projectSelectionId",
  ]);
  assert.deepEqual(r3.afterSliceProblems([], range, ourNames), [
    "切片之后的第一条声明是 （无），不是登记的 projectSelectionId",
  ]);
  // 切片内的同名声明不归这道绊线管（由 compare 按段内优先配对）。
  assert.deepEqual(r3.afterSliceProblems([unit("verifyCuaHelperBundle", 50), ...clean], range, ourNames), []);
  // 豁免表只收通用名：表里每一条都必须真是本仓的声明名，否则等于给未来的同名留后门。
  for (const name of Object.keys(r3.AFTER_SLICE_NAME_EXEMPT)) assert.ok(ourNames.has(name), name);
});
