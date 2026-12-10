#!/usr/bin/env node
// Helper JS 静态对照工具（tools/parity-helper-js.mjs）与官方模块转写工具
//（tools/port-official-helper-module.mjs）的回归测试（spec：specs/mac-cua-helper-app-alignment.md
// §四.3／§九）。只测导出的纯函数，不依赖本机官方 Helper——CI 没有 /Applications/ZCode.app。
// 运行：node --test test/parity-helper-js.node-test.mjs
import { strict as assert } from "node:assert";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { OFFICIAL_BASELINE } from "../../zcode-cua/tools/official-reference.mjs";

const packageRoot = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const parity = await import("../tools/parity-helper-js.mjs");
const port = await import("../tools/port-official-helper-module.mjs");
const { canonModuleName, splitModules, extractOfficialPayload, normalizeBrand, scanTokens, canonTokens, diffOps } =
  parity;
const { analyze, relativeImport, splitTopLevelDeclarators, rewriteRequireImports, transcribeModule, buildSymbolTable } =
  port;

const ts = (await import("node:module")).createRequire(join(packageRoot, "package.json"))("typescript");
const parse = (text) => ts.createSourceFile("x.js", text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const texts = (code) => scanTokens(code).map(([, text]) => text);

// ---- tools/parity-helper-js.mjs ----

test("canonModuleName：两侧打包根不同，只留包内相对路径", () => {
  assert.equal(canonModuleName("packages/zcode-cua/dist/broker/types.js"), "broker/types.js");
  assert.equal(canonModuleName("src/broker/types.ts"), "broker/types.js");
  assert.equal(canonModuleName("src/helper-sea-entry.mts"), "helper-sea-entry.js");
  assert.equal(canonModuleName(".tmp/cua-helper-build-EtUQW6/helper-sea-entry.mjs"), "helper-sea-entry.js");
  assert.equal(canonModuleName("../node_modules/zod/v4/classic/schemas.js"), "node_modules/zod/v4/classic/schemas.js");
  assert.equal(canonModuleName("node_modules/zod/v4/classic/schemas.js"), "node_modules/zod/v4/classic/schemas.js");
});

test("splitModules：首个模块头之前的内容丢弃，同名多段按出现顺序拼接", () => {
  const text = [
    "var __defProp = Object.defineProperty;",
    "// packages/zcode-cua/dist/broker/types.js",
    "var A = 1;",
    "// node_modules/zod/v4/x.js",
    "var Z = 1;",
    "// packages/zcode-cua/dist/broker/types.js",
    "var B = 2;",
    "",
  ].join("\n");
  const modules = splitModules(text);
  assert.deepEqual([...modules.keys()], ["broker/types.js", "node_modules/zod/v4/x.js"]);
  assert.equal(modules.get("broker/types.js"), "var A = 1;\nvar B = 2;\n");
  // 最后一个模块后面紧跟下一个模块头，没有换行可拼
  assert.equal(modules.get("node_modules/zod/v4/x.js"), "var Z = 1;");
});

test("extractOfficialPayload：从首个自有模块头起到第一个 NUL 止", () => {
  const payload = "// packages/zcode-cua/dist/broker/types.js\nvar A = 1;\n";
  const binary = Buffer.concat([Buffer.from([0xde, 0xad, 0xbe, 0xef]), Buffer.from(payload), Buffer.from([0]), Buffer.from("binary tail")]);
  assert.equal(extractOfficialPayload(binary), payload);
  assert.throws(() => extractOfficialPayload(Buffer.from("no marker here")), /module header marker not found/);
  assert.throws(() => extractOfficialPayload(Buffer.from(payload)), /payload end \(NUL\) not found/);
});

test("normalizeBrand：产品名与应用标识是本仓身份，不作为差异", () => {
  assert.equal(normalizeBrand("Drora Computer Use.app"), "ZCode Computer Use.app");
  assert.equal(normalizeBrand('from "@drora/drora-cua"'), 'from "@zcode/zcode-cua"');
  assert.equal(normalizeBrand("DRORA_CUA_X drora-cua-cap-"), "ZCODE_CUA_X zcode-cua-cap-");
});

test("scanTokens：正则字面量只在可起始表达式的位置重扫", () => {
  assert.deepEqual(texts("const re = /a\\/b[/]/g;"), ["const", "re", "=", "/a\\/b[/]/g", ";"]);
  assert.deepEqual(texts("return /a/.test(x) ? 1 : 2;"), ["return", "/a/", ".", "test", "(", "x", ")", "?", "1", ":", "2", ";"]);
  assert.deepEqual(texts("const q = (a) / 2;"), ["const", "q", "=", "(", "a", ")", "/", "2", ";"]);
  assert.deepEqual(texts("const r = a[0] / 2;"), ["const", "r", "=", "a", "[", "0", "]", "/", "2", ";"]);
});

test("scanTokens：模板表达式内嵌套花括号、正则与字符串里的 } 不得截断模板", () => {
  assert.deepEqual(texts('const s = `${{ a: 1 }.a}${/}/.test("}")} end`;'), [
    "const", "s", "=", "`${", "{", "a", ":", "1", "}", ".", "a", "}${", "/}/", ".", "test", "(", '"}"', ")", "} end`", ";",
  ]);
});

test("canonTokens：esbuild 改名序号、node:process 默认导入与数字归一", () => {
  const ids = (code, known) => canonTokens(code, known).filter((t) => t.startsWith("ID:"));
  // catch 是关键字 token（P:catch），不进 ID: 流
  assert.deepEqual(ids("catch (error62) { log(error62, error9); }", new Set(["error"])), ["ID:error", "ID:log", "ID:error", "ID:error"]);
  assert.deepEqual(ids("catch (error62) { log(error62, error9); }", new Set()), ["ID:error62", "ID:log", "ID:error62", "ID:error9"]);
  assert.deepEqual(canonTokens("import_node_process.default.exit(1)", new Set()), ["ID:process", "P:.", "ID:exit", "P:(", "NUM:1", "P:)"]);
  assert.deepEqual(canonTokens("1e3 0x10 .5 100", new Set()).filter((t) => t.startsWith("NUM:")), ["NUM:1000", "NUM:0x10", "NUM:0.5", "NUM:100"]);
});

test("diffOps：与 Python difflib.SequenceMatcher（autojunk 关）的 opcodes 逐项相同", () => {
  const chars = (s) => [...s];
  assert.deepEqual(diffOps(chars("qabxcd"), chars("abycdf"), 1), [
    ["delete", 0, 1, 0, 0],
    ["replace", 3, 4, 2, 3],
    ["insert", 6, 6, 5, 6],
  ]);
  assert.deepEqual(diffOps(chars("abc"), chars("abc"), 1), []);
  assert.deepEqual(diffOps(chars(""), chars("abc"), 1), [["insert", 0, 0, 0, 3]]);
  assert.deepEqual(diffOps(chars("abc"), chars(""), 1), [["delete", 0, 3, 0, 0]]);
  assert.deepEqual(diffOps(chars("ababab"), chars("abab"), 1), [["delete", 4, 6, 4, 4]]);
});

test("diffOps：minBlock 以下的孤立匹配不单独成块（显示用，避免碎成单 token）", () => {
  assert.deepEqual(diffOps([1, 9, 9, 2], [1, 8, 8, 2], 1), [["replace", 1, 3, 1, 3]]);
  assert.deepEqual(diffOps([1, 9, 9, 2], [1, 8, 8, 2], 2), [["replace", 0, 4, 0, 4]]);
});

// ---- tools/port-official-helper-module.mjs ----

test("analyze：属性名／键名／解构重命名的属性名不算引用", () => {
  const { declared, referenced } = analyze(
    parse("const { registry: registry2, adapter } = options;\nfoo({ layer: _l, expectedBounds });\noptions.registry;\nclass C { m() {} }\n"),
  );
  // 解构声明里的 registry2／adapter 是声明名，不是引用；对象字面量里的 _l／expectedBounds 才是
  assert.deepEqual([...referenced].sort(), ["_l", "expectedBounds", "foo", "options"]);
  assert.ok(declared.has("registry2") && declared.has("C") && declared.has("adapter"));
});

test("relativeImport 与 splitTopLevelDeclarators", () => {
  assert.equal(relativeImport("broker/server/a.js", "broker/types.js"), "../types.js");
  assert.equal(relativeImport("broker/server/a.js", "broker/server/b.js"), "./b.js");
  assert.equal(relativeImport("lib/a.js", "broker/types.js"), "../broker/types.js");
  assert.deepEqual(splitTopLevelDeclarators("var a = 1, b = f(1, 2), c = { x: [1, 2] };"), ["a", "b", "c"]);
});

test("rewriteRequireImports：具名／默认／命名空间／副作用四类头各回其位", () => {
  const body = [
    "var import_node_path = require(\"node:path\");",
    "var import_node_process = require(\"node:process\");",
    "var import_node_fs = __toESM(require(\"node:fs\"), 1);",
    "var import_side = require(\"./side\");",
    "var a = (0, import_node_path.join)(\"x\");",
    "var b = import_node_process.default.platform;",
    "var c = import_node_fs.default.existsSync(\"x\");",
    "var d = (0, import_node_fs.default)();",
    "",
  ].join("\n");
  const importVars = new Map([
    ["import_node_path", { spec: "node:path", toESM: false }],
    ["import_node_process", { spec: "node:process", toESM: false }],
    ["import_node_fs", { spec: "node:fs", toESM: true }],
    ["import_side", { spec: "./side", toESM: false }],
  ]);
  const { body: out, lines } = rewriteRequireImports(body, importVars, "m.js", new Set(["a", "b", "c", "d"]));
  assert.deepEqual(lines, [
    'import { join } from "node:path";',
    'import process from "node:process";',
    'import fs from "node:fs";',
    'import "./side";',
  ]);
  assert.equal(out, 'var a = join("x");\nvar b = process.platform;\nvar c = fs.existsSync("x");\nvar d = fs();\n');
});

test("rewriteRequireImports：默认导入的本地名与本模块已声明的名字冲突时加 Default 后缀", () => {
  const body = 'var import_node_process = require("node:process");\nvar process = "shadow";\nvar b = import_node_process.default.platform;\n';
  const importVars = new Map([["import_node_process", { spec: "node:process", toESM: false }]]);
  const { body: out, lines } = rewriteRequireImports(body, importVars, "m.js", new Set(["process", "b"]));
  assert.deepEqual(lines, ['import processDefault from "node:process";']);
  assert.equal(out, 'var process = "shadow";\nvar b = processDefault.platform;\n');
});

test("transcribeModule：跨模块引用补 import、被引用的顶层声明加 export、正文逐字（身份串除外）", () => {
  const official = new Map([
    [
      "broker/types.js",
      [
        "var import_node_path = require(\"node:path\");",
        "var BROKER_SOCKET_ENV = \"ZCODE_CUA_PERMISSION_BROKER_SOCKET\";",
        "var HELPER_NAME = \"ZCode Computer Use\";",
        "var NOTE = \"in this ZCode build\";",
        "class BrokerError extends Error {",
        "}",
        "function notAuthorized(message) {",
        "  return new BrokerError(\"not_authorized\", message);",
        "}",
        "var MODES = [\"a\", \"b\"], LIMIT = 1e3;",
        "var joined = (0, import_node_path.join)(\"a\", \"b\");",
        "",
      ].join("\n"),
    ],
    [
      "broker/main.js",
      [
        "var import_node_fs = __toESM(require(\"node:fs\"), 1);",
        "function run(argv) {",
        "  const { registry: registry2, adapter } = argv;",
        "  if (registry2) throw notAuthorized(\"denied \" + NOTE);",
        "  console.log(process.env[BROKER_SOCKET_ENV], MODES, LIMIT, import_node_fs.default.existsSync(\"x\"), HELPER_NAME);",
        "  return { adapter, joined };",
        "}",
        "run([]);",
        "",
      ].join("\n"),
    ],
  ]);
  const { moduleInfo, declaredByModule } = buildSymbolTable(official);
  const main = transcribeModule({
    moduleName: "broker/main.js",
    text: official.get("broker/main.js"),
    info: moduleInfo.get("broker/main.js"),
    moduleInfo,
    declaredByModule,
  });
  assert.deepEqual(main.unresolved, []);
  assert.deepEqual(main.importLines, [
    'import fs from "node:fs";',
    'import { BROKER_SOCKET_ENV, HELPER_NAME, LIMIT, MODES, NOTE, joined, notAuthorized } from "./types.js";',
  ]);
  assert.deepEqual([...main.exported], []);
  assert.ok(main.source.startsWith("// @ts-nocheck\n"));
  // 文件头写的官方版本必须与移植源一致：移植源取登记表的那一版（main 里经 pinnedOfficialHelper），这里另写一个
  // 版本号就会让新生成的还原文件头写错出处（返修复核指出：模板曾写死 4.0.0，而移植源已是 4.2.0）。
  assert.ok(
    main.source.includes(`\n// 还原自官方 ${OFFICIAL_BASELINE} Helper SEA（packages/zcode-cua/dist/broker/main.js）：`),
    main.source.split("\n")[1],
  );
  assert.match(
    main.source,
    /import fs from "node:fs";\nimport \{ BROKER_SOCKET_ENV, HELPER_NAME, LIMIT, MODES, NOTE, joined, notAuthorized \} from "\.\/types\.js";\n\nfunction run\(argv\) \{\n  const \{ registry: registry2, adapter \} = argv;/,
  );
  assert.match(main.source, /fs\.existsSync\("x"\)/);
  // 诊断文案里的裸 ZCode 逐字保留；被其它官方模块引用的 NOTE 也必须从 types 导出
  assert.match(main.source, /denied " \+ NOTE/);

  const types = transcribeModule({
    moduleName: "broker/types.js",
    text: official.get("broker/types.js"),
    info: moduleInfo.get("broker/types.js"),
    moduleInfo,
    declaredByModule,
  });
  assert.deepEqual(types.unresolved, []);
  assert.deepEqual(
    [...types.exported].sort(),
    ["BROKER_SOCKET_ENV", "HELPER_NAME", "LIMIT", "MODES", "NOTE", "joined", "notAuthorized"],
  );
  assert.match(types.source, /^import \{ join \} from "node:path";\n\nexport var BROKER_SOCKET_ENV/m);
  assert.match(types.source, /^export var HELPER_NAME = "Drora Computer Use";$/m);
  // 诊断文案里的裸 ZCode 逐字保留（只有 Helper 身份串换名）
  assert.match(types.source, /^export var NOTE = "in this ZCode build";$/m);
  assert.match(types.source, /^class BrokerError extends Error \{$/m);
  assert.match(types.source, /^export function notAuthorized\(message\) \{$/m);
  assert.match(types.source, /^export var MODES = \["a", "b"\], LIMIT = 1e3;$/m);
  assert.match(types.source, /^export var joined = join\("a", "b"\);$/m);
  assert.ok(types.source.endsWith("\n"));
});

test("transcribeModule：既不在本模块声明、也不是全局、官方全模块都没定义的名字报未解析", () => {
  const official = new Map([["a.js", "function f() {\n  return mystery(1);\n}\n"]]);
  const { moduleInfo, declaredByModule } = buildSymbolTable(official);
  const result = transcribeModule({
    moduleName: "a.js",
    text: official.get("a.js"),
    info: moduleInfo.get("a.js"),
    moduleInfo,
    declaredByModule,
  });
  assert.deepEqual(result.unresolved, ["mystery"]);
});

test("buildSymbolTable：两个模块声明同名顶层名时直接报错（符号表不可信）", () => {
  assert.throws(
    () => buildSymbolTable(new Map([["a.js", "var x = 1;\n"], ["b.js", "var x = 2;\n"]])),
    /顶层名重复：x/,
  );
});

test("collectConsumerImports：本仓 src 的既有 import 面必须继续导出（忽略 type 导入，取原名不取别名）", () => {
  const srcRoot = mkdtempSync(join(tmpdir(), "parity-port-test-"));
  try {
    mkdirSync(join(srcRoot, "broker", "server"), { recursive: true });
    mkdirSync(join(srcRoot, "other"));
    writeFileSync(
      join(srcRoot, "broker", "server", "consumer.ts"),
      [
        'import { createThing, type Shape, releaseThing as release } from "../types.js";',
        'import { unrelated } from "../../other/types.js";',
        'import { sameName } from "./types.js";',
        "",
      ].join("\n"),
    );
    const names = port.collectConsumerImports(srcRoot, "broker/types.js");
    assert.deepEqual([...names].sort(), ["createThing", "releaseThing"]);
  } finally {
    rmSync(srcRoot, { recursive: true, force: true });
  }
});
