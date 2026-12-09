#!/usr/bin/env node
// 引擎反打包（spec：specs/cua-engine-alignment.md §四.2「整块转写」）：把官方锚（upstream/zcode-cua-0.6.6.r1-4.2.0.index.js，
// 由 parity-engine-js.mjs 的 ANCHOR_FILE 指定）
// 里带 __esm 路径标签的懒模块及其被 esbuild 提到外层的平铺声明，机械还原成 ESM 模块源。
//
// esbuild 对懒模块的输出形态：模块里不依赖模块级状态的 function 声明被提到懒包装外面（放在上一个包装之后、
// 本包装之前），其余顶层语句在 `var init_x = __esm({ "src/path.ts"() { "use strict"; init_dep(); … } })` 里；
// 懒模块的 export 变成作用域顶部的 `var X;` 前置声明 ＋ 包装体内的 `X = …;` 赋值。
//
// 规则：
//   - 模块 = [上一个懒包装之后、本包装之前的平铺语句] ＋ [本包装体语句]；去掉 "use strict" 与 init_x() 调用；
//   - 包装体里对前置声明／导出名的赋值 `X = …;` → `export const X = …;`，`X = class …` → `export class X …`；
//     平铺的 function 声明被别的模块引用时加 export；
//   - 引用但本模块未声明的名字：bundle 顶部 import 绑定 → `import { 原名 } from "来源"`（去掉 esbuild 改名序号）；
//     其它引擎模块的顶层声明 → 相对 import；全局不动；
//   - 标识符去掉 esbuild 改名序号（join2 → join），条件是基名在本模块没有另一个声明。
//
// 用法：node tools/debundle-engine.mjs --from <首个懒模块标签> --to <末个懒模块标签> --out <目录> [--print]
//   产出按官方路径落盘（src/broker/server/helperLauncher.ts → <out>/broker/server/helperLauncher.ts）。
//   --print 只打印每个模块的 import／export／未解析名字，不写文件。
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(join(packageRoot, "package.json"));
const esbuild = require("esbuild");
const ts = require("typescript");
const { ANCHOR_FILE, readAnchorBody, canonLabel } = await import("./parity-engine-js.mjs");

const GLOBALS = new Set(
  (
    "process Buffer Promise Map Set WeakMap WeakRef WeakSet Array Object JSON Math Number String Boolean Symbol Error " +
    "TypeError RangeError ReferenceError SyntaxError URIError EvalError AggregateError Date RegExp URL URLSearchParams " +
    "TextDecoder TextEncoder console setTimeout clearTimeout setInterval clearInterval queueMicrotask structuredClone " +
    "AbortController AbortSignal Reflect Proxy BigInt Intl DOMException Function Infinity NaN undefined globalThis " +
    "atob btoa Uint8Array Int8Array Uint16Array Int16Array Uint32Array Int32Array Float32Array Float64Array " +
    "BigInt64Array BigUint64Array Uint8ClampedArray ArrayBuffer SharedArrayBuffer DataView fetch Response Request " +
    "Headers Blob performance crypto FinalizationRegistry WebAssembly escape unescape eval isFinite isNaN parseFloat " +
    "parseInt decodeURI decodeURIComponent encodeURI encodeURIComponent require module exports __filename __dirname " +
    "arguments __name Symbol"
  ).split(/\s+/).filter(Boolean),
);

/** Helper 身份串（有意分歧，spec §四.3 `identity`）。 */
export const IDENTITY_REPLACEMENTS = [
  ["ZCode Computer Use", "Drora Computer Use"],
  ["dev.zcode.cua-helper", "dev.drora.cua-helper"],
];

/**
 * Drora 在官方模块上的有意分歧（spec §四.3），在生成结果上打补丁，让工具可重跑出同一份文件。
 * 每条带原因；对照工具会把这些声明判成 DIFF，须登记基线 `intentional`。
 *   build-id      —— 官方 bundle 里 ZCODE_CUA_HELPER_BUILD_ID 已被构建期 define 折叠成字面量；本仓同一定义来自
 *                    宿主构建注入的 __ZCODE_CUA_HELPER_BUILD_ID__（dev 构建为空串）。
 *   route-a       —— 路线 A 分发 profile：Drora 的随包 Helper 是 adhoc 签名（没有官方 TeamID），需要显式选项
 *                    allowUnsignedDistribution 让产品态走 local_dev_unsigned 校验（specs/mac-cua-helper-app-alignment.md §七.0）。
 *   passthrough   —— createCuaHelperInstaller 把 embeddedBuildId／version／allowUnsignedDistribution 透传进默认安装计划
 *                    （桌面包装层从随包 .app 的 Info.plist 读出的真实身份；同 spec §六）。
 *   version       —— 打包态的 Helper 版本优先取显式注入的随包版本，缺省才回退构建期 ZCODE_VERSION：官方 Helper 版本
 *                    恒等于应用版本，Drora 的 Helper 随包版本与应用版本不一定相同（同 spec §六）。
 */
/**
 * 类型标注补丁：只加 TypeScript 标注（esbuild 输出里不可见，逐声明对照不受影响），让有类型的消费方能过类型检查。
 * 官方源码的标注无从得知，这里只标注消费方确实依赖的面（返回形状、必填参数）。
 */
export const TYPE_HINTS = [
  {
    module: "src/broker/server/execFileHelpers.ts",
    search: "export function execFileText(file22, args) {",
    replacement:
      "export function execFileText(file22: string, args: readonly string[]): Promise<{ stdout: string; stderr: string }> {",
  },
  {
    module: "src/broker/helperErrors.ts",
    search: "export class CuaHelperError extends Error {\n      code;\n      constructor(code, message, options) {",
    replacement: "export class CuaHelperError extends Error {\n      code: string;\n      constructor(code: string, message?: string, options?: { cause?: unknown }) {",
  },
];

export const DRORA_PATCHES = [
  {
    module: "src/broker/shared/cua-version.ts",
    kind: "build-id",
    search: 'export const ZCODE_CUA_HELPER_BUILD_ID = true ? "pipeline-364708-f472766a" : "";',
    replacement:
      "// Drora 有意分歧（build-id）：官方 bundle 里这里是构建期 define 折叠后的字面量；本仓由宿主构建注入同名 define，dev 构建为空串。\n" +
      'export const ZCODE_CUA_HELPER_BUILD_ID = typeof __ZCODE_CUA_HELPER_BUILD_ID__ < "u" ? __ZCODE_CUA_HELPER_BUILD_ID__ : "";',
  },
  {
    module: "src/broker/server/helperInstaller.ts",
    kind: "version",
    search: 'if (!localDevelopmentRuntime) return ZCODE_VERSION;\n  return options.explicitVersion?.trim() || env.ZCODE_CUA_HELPER_VERSION?.trim() || void 0;',
    replacement:
      "// Drora 有意分歧（version）：显式注入的随包 Helper 版本优先；缺省才回退构建期 ZCODE_VERSION。\n" +
      'if (!localDevelopmentRuntime) return options.explicitVersion?.trim() || ZCODE_VERSION;\n' +
      'return options.explicitVersion?.trim() || env.ZCODE_CUA_HELPER_VERSION?.trim() || void 0;',
  },
  {
    module: "src/broker/server/helperInstaller.ts",
    kind: "route-a",
    search: "allowUnsignedLocalDev: isUnsignedHelperLocalDevRequested(env)",
    replacement:
      "allowUnsignedLocalDev: options.allowUnsignedDistribution === true ? true : isUnsignedHelperLocalDevRequested(env)",
  },
  {
    module: "src/broker/server/helperInstaller.ts",
    kind: "passthrough",
    search: "const plan = options.plan ?? resolveCuaHelperInstallPlan({\n    env: options.env,\n    bundledAppPath: options.bundledAppPath\n  });",
    replacement:
      "const plan = options.plan ?? resolveCuaHelperInstallPlan({\n" +
      "    env: options.env,\n" +
      "    bundledAppPath: options.bundledAppPath,\n" +
      "    // Drora 有意分歧（passthrough）：桌面包装层从随包 .app 的 Info.plist 读出的真实构建身份，与路线 A 放行\n" +
      "    embeddedBuildId: options.embeddedBuildId,\n" +
      "    version: options.version,\n" +
      "    ...(options.allowUnsignedDistribution === true ? { allowUnsignedDistribution: true } : {})\n" +
      "  });",
  },
];


export async function main(argv = process.argv.slice(2)) {
  const args = argv;
  const opt = (name) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const write = args.includes("--write");
  const from = opt("--from");
  const to = opt("--to");
  const outDir = opt("--out");
  if (!from || !to) {
    console.error("用法：node tools/debundle-engine.mjs --from <标签> --to <标签> [--out <目录> --write] [--print]");
    process.exit(2);
  }

  // ---- 1. 读锚、打印、解析 ----
  const officialRaw = readAnchorBody(readFileSync(ANCHOR_FILE, "utf8"));
  const printed = (await esbuild.transform(officialRaw, { minify: false, platform: "node", format: "esm", target: "node24", legalComments: "none" })).code;
  const sf = ts.createSourceFile("official.js", printed, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);

  // bundle 顶部 import 绑定：局部名 → { imported, spec }
  const importBindings = new Map();
  for (const stmt of sf.statements) {
    if (!ts.isImportDeclaration(stmt)) continue;
    const spec = stmt.moduleSpecifier.text;
    const clause = stmt.importClause;
    if (!clause) continue;
    if (clause.name) importBindings.set(clause.name.text, { imported: "default", spec, default: true });
    const nb = clause.namedBindings;
    if (nb && ts.isNamespaceImport(nb)) importBindings.set(nb.name.text, { imported: "*", spec, namespace: true });
    if (nb && ts.isNamedImports(nb)) {
      for (const el of nb.elements) importBindings.set(el.name.text, { imported: el.propertyName?.text ?? el.name.text, spec });
    }
  }

  // 懒包装：顶层 `var init_x = __esm({ "label"() {…} })`
  const wrappers = [];
  sf.statements.forEach((stmt, i) => {
    if (!ts.isVariableStatement(stmt)) return;
    const d = stmt.declarationList.declarations;
    if (d.length !== 1 || !d[0].initializer || !ts.isCallExpression(d[0].initializer)) return;
    if (!ts.isIdentifier(d[0].initializer.expression) || d[0].initializer.expression.text !== "__esm") return;
    const arg = d[0].initializer.arguments[0];
    if (!arg || !ts.isObjectLiteralExpression(arg)) return;
    const p = arg.properties[0];
    if (!(ts.isMethodDeclaration(p) && p.body)) return;
    wrappers.push({ index: i, label: p.name.getText(sf).replace(/"/g, ""), initName: d[0].name.getText(sf), body: p.body });
  });
  const first = wrappers.findIndex((w) => canonLabel(w.label) === canonLabel(from));
  const last = wrappers.findIndex((w) => canonLabel(w.label) === canonLabel(to));
  if (first < 0 || last < 0 || last < first) {
    console.error(`找不到区间：${from} → ${to}（可用：${wrappers.map((w) => w.label).join(", ")}）`);
    process.exit(2);
  }

  // ---- 2. 每个模块的语句 ----
  const isForwardDecl = (stmt, sfOwn) => ts.isVariableStatement(stmt) && stmt.declarationList.declarations.length === 1 && !stmt.declarationList.declarations[0].initializer;
  const modules = [];
  for (let k = first; k <= last; k += 1) {
    const w = wrappers[k];
    const flatStart = k === first ? w.index - 1 : wrappers[k - 1].index + 1;
    // 区间首个模块的平铺声明没有「上一个懒包装」可依：从包装前一条往前走，碰到任何包装（__esm／__commonJS／
    // esbuild 助手）或 import 就停——第三方块里也有 __esm 包装，不能按「锚里第一个包装」判断。
    let s = flatStart;
    if (k === first) {
      while (s > 0) {
        const t = sf.statements[s - 1].getText(sf);
        if (/^(var require_\w+ = __commonJS|var __\w+ = |import |var init_\w+ = __esm\()/.test(t)) break;
        s -= 1;
      }
    }
    const flat = [];
    for (let i = s; i < w.index; i += 1) {
      const stmt = sf.statements[i];
      if (isForwardDecl(stmt, sf)) continue;
      const text = stmt.getText(sf);
      if (/^var \w+_exports\d* = \{\};$/.test(text) || /^__export\d*\(/.test(text)) continue;
      flat.push(text);
    }
    const bodyStmts = [];
    for (const stmt of w.body.statements) {
      const text = stmt.getText(sf);
      if (text === '"use strict";' || /^init_\w+\(\);$/.test(text)) continue;
      bodyStmts.push(text);
    }
    modules.push({ label: w.label, flat, body: bodyStmts });
  }

  // 作用域顶层的引擎声明（平铺）：名 → 模块
  const allNames = new Map(); // 声明名 → { module, exportedByWiring }
  // helperInstaller 这类有显式导出接线 `__export2(helperInstaller_exports, { a: () => a, … })`
  const wiringExports = new Map();
  for (const stmt of sf.statements) {
    if (!ts.isExpressionStatement(stmt) || !ts.isCallExpression(stmt.expression)) continue;
    const call = stmt.expression;
    if (!ts.isIdentifier(call.expression) || !/^__export\d*$/.test(call.expression.text)) continue;
    const obj = call.arguments[1];
    if (!obj || !ts.isObjectLiteralExpression(obj)) continue;
    const names = obj.properties.map((p) => (ts.isPropertyAssignment(p) ? p.name.getText(sf).replace(/"/g, "") : null)).filter(Boolean);
    wiringExports.set(call.arguments[0].getText(sf).replace(/_exports\d*$/, ""), names);
  }

  // 每个模块：解析、收集声明与引用
  const parseModule = (m) => {
    const flatText = m.flat.join("\n");
    const bodyText = m.body.join("\n");
    const text = `${flatText}\n${bodyText}`;
    const inner = ts.createSourceFile("m.js", `function _m() {\n${text}\n}`, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    const stmts = inner.statements[0].body.statements;
    const declared = new Set();
    const collect = (node) => {
      if ((ts.isParameter(node) || ts.isVariableDeclaration(node) || ts.isBindingElement(node)) && ts.isIdentifier(node.name)) declared.add(node.name.text);
      else if ((ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) && node.name) declared.add(node.name.text);
      else if (ts.isCatchClause(node) && node.variableDeclaration && ts.isIdentifier(node.variableDeclaration.name)) declared.add(node.variableDeclaration.name.text);
      ts.forEachChild(node, collect);
    };
    // 模块顶层声明名（含对前置声明的赋值）
    const topLevel = new Map(); // name → kind: "fn" | "assign"
    for (const stmt of stmts) {
      if (ts.isFunctionDeclaration(stmt) && stmt.name) topLevel.set(stmt.name.text, "fn");
      else if (ts.isVariableStatement(stmt)) {
        for (const d of stmt.declarationList.declarations) {
          if (ts.isIdentifier(d.name)) topLevel.set(d.name.text, "var");
        }
      } else if (
        ts.isExpressionStatement(stmt) &&
        ts.isBinaryExpression(stmt.expression) &&
        stmt.expression.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isIdentifier(stmt.expression.left)
      ) {
        topLevel.set(stmt.expression.left.text, "assign");
      }
    }
    collect(inner);
    const referenced = new Set();
    const walk = (node) => {
      if (ts.isIdentifier(node)) {
        const parent = node.parent;
        const isNamePosition =
          (ts.isPropertyAccessExpression(parent) && parent.name === node) ||
          (ts.isPropertyAssignment(parent) && parent.name === node) ||
          ((ts.isMethodDeclaration(parent) || ts.isGetAccessor(parent) || ts.isSetAccessor(parent)) && parent.name === node) ||
          (ts.isBindingElement(parent) && (parent.propertyName === node || parent.name === node)) ||
          (ts.isParameter(parent) && parent.name === node) ||
          (ts.isVariableDeclaration(parent) && parent.name === node) ||
          ((ts.isFunctionDeclaration(parent) || ts.isClassDeclaration(parent)) && parent.name === node);
        if (!isNamePosition) referenced.add(node.text);
        return;
      }
      if (ts.isShorthandPropertyAssignment(node)) referenced.add(node.name.text);
      ts.forEachChild(node, walk);
    };
    walk(inner);
    // 顶层赋值目标在 `X = …` 里被 walk 记为引用；它们是声明
    for (const name of topLevel.keys()) if (topLevel.get(name) === "assign") referenced.delete(name);
    return { stmts, inner, declared, topLevel, referenced };
  };
  for (const m of modules) Object.assign(m, parseModule(m));

  // 全部模块的顶层声明名 → 所属模块（引擎作用域符号表；只看本区间内的模块）
  for (const m of modules) for (const name of m.topLevel.keys()) allNames.set(name, m);
  // 区间外引擎代码的引用名：锚里不在区间内的顶层语句（非 import、非第三方段）里出现的标识符
  const outsideReferences = new Set();
  {
    const inRange = new Set();
    for (let k = first; k <= last; k += 1) {
      for (let i = (k === first ? wrappers[k].index - 1 : wrappers[k - 1].index + 1); i <= wrappers[k].index; i += 1) inRange.add(i);
    }
    const collectRefs = (node) => {
      if (ts.isIdentifier(node)) outsideReferences.add(node.text);
      ts.forEachChild(node, collectRefs);
    };
    sf.statements.forEach((stmt, i) => {
      if (inRange.has(i) || ts.isImportDeclaration(stmt)) return;
      collectRefs(stmt);
    });
  }

  // ---- 3. 生成 ----
  const result = [];
  for (const m of modules) {
    const renames = new Map(); // 旧名 → 新名
    const imports = new Map(); // spec → Map(local → imported)
    const crossImports = new Map(); // 目标模块标签 → Set(名字)
    const unresolved = [];
    const exported = new Set();
    const base = (n) => n.replace(/\d+$/, "");
    // 引用解析
    for (const name of [...m.referenced].sort()) {
      if (m.declared.has(name) || GLOBALS.has(name)) continue;
      if (importBindings.has(name)) {
        const { imported, spec, namespace, default: isDefault } = importBindings.get(name);
        const local = base(name) !== name && !m.declared.has(base(name)) && !m.topLevel.has(base(name)) ? base(name) : name;
        if (local !== name) renames.set(name, local);
        if (!imports.has(spec)) imports.set(spec, new Map());
        imports.get(spec).set(local, namespace ? "*" : isDefault ? "default" : imported);
        continue;
      }
      const owner = allNames.get(name);
      if (owner && owner !== m) {
        if (!crossImports.has(owner.label)) crossImports.set(owner.label, new Set());
        crossImports.get(owner.label).add(name);
        continue;
      }
      if (owner === m) continue;
      unresolved.push(name);
    }
    // 导出：模块的每个顶层声明都 export（esbuild 打包时会丢掉没用到的 export，不改变 bundle 形态；
    // 本仓的宿主侧还原稿按需引用其中的常量与函数）
    for (const name of m.topLevel.keys()) exported.add(name);
    // 语句改写
    const lines = [];
    const emit = (text) => {
      let out = text;
      // 标识符改名（词边界；属性名不改——只改引用位置的标识符）
      if (renames.size) {
        const inner = ts.createSourceFile("x.js", out, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
        const edits = [];
        const visit = (node) => {
          if (ts.isIdentifier(node) && renames.has(node.text)) {
            const parent = node.parent;
            const isNamePosition =
              (ts.isPropertyAccessExpression(parent) && parent.name === node) ||
              (ts.isPropertyAssignment(parent) && parent.name === node) ||
              ((ts.isMethodDeclaration(parent) || ts.isGetAccessor(parent) || ts.isSetAccessor(parent)) && parent.name === node) ||
              (ts.isBindingElement(parent) && parent.propertyName === node);
            if (!isNamePosition) edits.push([node.getStart(inner), node.getEnd(), renames.get(node.text)]);
            return;
          }
          ts.forEachChild(node, visit);
        };
        visit(inner);
        edits.sort((a, b) => b[0] - a[0]);
        for (const [s0, e0, rep] of edits) out = out.slice(0, s0) + rep + out.slice(e0);
      }
      // 顶层赋值 → 声明
      const am = /^([A-Za-z_$][\w$]*) = (class\b[\s\S]*)$/.exec(out);
      if (am && exported.has(am[1])) return `export ${am[2].replace(/^class\b/, `class ${am[1]}`)}`;
      if (am) return am[2].replace(/^class\b/, `class ${am[1]}`);
      const cm = /^([A-Za-z_$][\w$]*) = ([\s\S]+)$/.exec(out);
      if (cm) return `${exported.has(cm[1]) ? "export " : ""}const ${cm[1]} = ${cm[2]}`;
      const fm = /^(async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/.exec(out);
      if (fm && exported.has(fm[2])) return `export ${out}`;
      // 去掉 esbuild 给 catch 等局部名的改名序号（error622 → error）：只在本模块无同名冲突时
      return out;
    };
    // 常量／类（包装体里的赋值）放前面，被提到外层的函数放后面：函数声明提升，不会有时序问题
    for (const text of m.body) lines.push(emit(text));
    for (const text of m.flat) lines.push(emit(text));
    const importLines = [];
    for (const [spec, names] of [...imports.entries()].sort()) {
      const parts = [];
      // node 内建模块的默认导入（import process from "node:process"）esbuild 打成 `import { process } from "node:process"`：
      // 导入名等于说明符末段时还原成源码形态的默认导入
      const lastSeg = spec.split(/[/:]/).pop();
      const isDefault = (imported) => imported === "default" || (spec.startsWith("node:") && imported === lastSeg);
      const defaults = [...names.entries()].filter(([, imported]) => isDefault(imported)).map(([local]) => local);
      const named = [...names.entries()].filter(([, imported]) => !isDefault(imported));
      for (const [local, imported] of named) parts.push(imported === "*" ? `* as ${local}` : imported === "default" ? local : imported === local ? local : `${imported} as ${local}`);
      for (const d of defaults) importLines.push(`import ${d} from ${JSON.stringify(spec)};`);
      if (parts.length) importLines.push(`import { ${parts.join(", ")} } from ${JSON.stringify(spec)};`);
    }
    const modulePath = m.label.replace(/^src\//, "").replace(/\.ts$/, "");
    for (const [target, names] of [...crossImports.entries()].sort()) {
      const targetPath = target.replace(/^src\//, "").replace(/\.ts$/, "");
      let rel = relative(dirname(modulePath), targetPath).split("\\").join("/");
      if (!rel.startsWith(".")) rel = `./${rel}`;
      importLines.push(`import { ${[...names].sort().join(", ")} } from "${rel}.js";`);
    }
    const header =
      `// oxlint-disable-file\n` +
      `// @ts-nocheck\n` +
      `// 还原自官方 4.2.0 引擎 bundle（packages/zcode-cua/${m.label}；仓内锚 upstream/zcode-cua-0.6.6.r1-4.2.0.index.js）：\n` +
      `// 由 tools/debundle-engine.mjs 机械反打包，逐声明对照见 tools/parity-engine-js.mjs（specs/cua-engine-alignment.md）。\n` +
      `// 声明名、参数名、局部名是官方原名；正文是无类型标注的 JavaScript（跳过类型检查：按别处猜出的类型标注检查官方\n` +
      `// 调用形状只会出假错，正确性由逐声明对照保证）。Drora 有意分歧（身份串、数据目录、DRORA_PATCHES）见该 spec §四.3。\n`;
    let source = `${header}${importLines.length ? `${importLines.join("\n")}\n` : ""}\n${lines.join("\n")}\n`;
    // 有意分歧（spec §四.3）：Helper 身份串按 specs/drora-rename.md 豁免区 2 的 2026-09-28 修订换成 Drora；
    // 用户数据目录按台账 79 用 .drora（只在 resolveZcodeHome 的默认值里）。
    for (const [from, to] of IDENTITY_REPLACEMENTS) source = source.replaceAll(from, to);
    source = source.replace('join(env.HOME.trim(), ".zcode")', 'join(env.HOME.trim(), ".drora")');
    for (const patch of DRORA_PATCHES) {
      if (patch.module !== m.label) continue;
      if (!source.includes(patch.search)) throw new Error(`Drora 补丁 ${patch.kind} 的锚点在 ${m.label} 里找不到（官方锚变了？）`);
      source = source.replace(patch.search, patch.replacement);
    }
    for (const hint of TYPE_HINTS) {
      if (hint.module !== m.label) continue;
      if (!source.includes(hint.search)) throw new Error(`类型标注 ${hint.module} 的锚点找不到（官方锚变了？）`);
      source = source.replace(hint.search, hint.replacement);
    }

    result.push({ label: m.label, path: `${modulePath}.ts`, source, imports: importLines, exported: [...exported].sort(), unresolved, topLevel: m.topLevel, flatCount: m.flat.length, bodyCount: m.body.length });
  }

  for (const r of result) {
    console.log(`\n== ${r.label}  →  ${r.path}`);
    console.log(`  exports: ${r.exported.join(", ") || "(无)"}`);
    if (args.includes("--debug")) console.log(`  flat ${r.flatCount} body ${r.bodyCount}; topLevel: ${[...r.topLevel.entries()].map(([k, v]) => `${k}:${v}`).join(" ")}`);
    if (r.unresolved.length) console.log(`  ⚠ 未解析：${r.unresolved.join(", ")}`);
    if (args.includes("--print")) for (const l of r.imports) console.log(`    ${l}`);
  }
  if (write) {
    if (!outDir) {
      console.error("--write 需要 --out");
      process.exit(2);
    }
    for (const r of result) {
      const target = join(outDir, r.path);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, r.source);
      console.log(`已写入 ${r.path}（${r.source.split("\n").length} 行）`);
    }
  }
  return result.some((r) => r.unresolved.length > 0 && r.unresolved.some((n) => !/^__ZCODE_[A-Z_]+__$/.test(n))) ? 1 : 0;
}

// 作为模块导入时（单测、对照工具）不执行；只有直接运行才反打包。编译期 define（__ZCODE_*__）不算未解析。
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      console.error(error);
      process.exitCode = 1;
    },
  );
}
