#!/usr/bin/env node
// 官方 Helper SEA 模块转写工具（spec：specs/mac-cua-helper-app-alignment.md §九「整模块转写」）。
//
// 移植源是登记表（packages/zcode-cua/tools/official-reference.mjs 的 OFFICIAL_BASELINE）那一版官方 Helper；它的 SEA 载荷
// 是未压缩的 esbuild bundle：每个模块带 `// packages/zcode-cua/dist/<模块>.js`
// 注释，语句原样、名字未混淆，但模块头是 `var import_x = require("…")`，跨模块引用是 bundle 顶层的裸标识符。
// 本工具把指定模块转成本仓的 ESM TypeScript 源文件：
//   - `var import_x = require("spec")` ＋ `(0, import_x.y)(…)` / `import_x.y`（esbuild 对具名导入的输出）
//     → `import { y } from "spec"`，正文里的 `import_x.y` 改回 `y`；
//   - `var import_x = __toESM(require("spec"), 1)` ＋ `import_x.default.y` → `import import_x from "spec"`；
//   - 被引用但本模块未声明、也不是全局的名字，按官方全模块的顶层符号表找到定义模块，补相对 import；
//   - 被其它官方模块引用的顶层声明加 export（本仓 src 里的既有 import 面也必须继续导出）；
//   - 正文逐字保留；只有 Helper 身份串（应用显示名、bundle id）换成 Drora（specs/drora-rename.md 豁免区 2）。
// 转写结果用 tools/parity-helper-js.mjs 要求逐 token 与官方相等（归一项只有品牌词与 esbuild 改名序号）。
//
// 用法：node tools/port-official-helper-module.mjs [--write] <模块名> [模块名…]
//   不带 --write 只打印将生成的 import 与 export，不写文件。模块名用官方路径去掉包前缀，如
//   broker/server/electronInputHandlers.js。
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { OFFICIAL_BASELINE } from "../../zcode-cua/tools/official-reference.mjs";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(join(packageRoot, "package.json"));
const ts = require("typescript");

// 正文逐字保留（specs/drora-rename.md 豁免区 2：还原权威区只换 import specifier 与包名 scope）。唯一的
// 例外是 Helper 身份串——2026-09-28 修订（用户裁定：Helper 身份 Drora 化）：应用显示名与 bundle id 是
// 用户在 TCC 弹窗／活动监视器里看到的身份，必须是 Drora。诊断文案里的裸 "ZCode" 不是身份，保持官方原文
// （HEAD 的 33 处 "in this ZCode build" 一直如此，test/r8-input-guards.mjs 也按官方原文断言）。
export const IDENTITY_REPLACEMENTS = [
  ["ZCode Computer Use", "Drora Computer Use"],
  ["dev.zcode.cua-helper", "dev.drora.cua-helper"],
];

export const GLOBALS = new Set(
  (
    "process Buffer Promise Map Set WeakMap WeakRef WeakSet Array Object JSON Math Number String Boolean Symbol Error " +
    "TypeError RangeError ReferenceError SyntaxError URIError EvalError AggregateError ErrorConstructor Date RegExp URL " +
    "URLSearchParams TextDecoder TextEncoder TextEncoderStream TextDecoderStream console setTimeout clearTimeout " +
    "setInterval clearInterval queueMicrotask structuredClone AbortController AbortSignal Reflect Proxy BigInt Intl " +
    "DOMException Function Infinity NaN undefined globalThis atob btoa Uint8Array Int8Array Uint16Array Int16Array " +
    "Uint32Array Int32Array Float32Array Float64Array BigInt64Array BigUint64Array Uint8ClampedArray ArrayBuffer " +
    "SharedArrayBuffer DataView fetch Response Request Headers Blob EventTarget Event MessagePort MessageChannel " +
    "BroadcastChannel performance crypto FinalizationRegistry AsyncFunction GeneratorFunction AsyncGeneratorFunction " +
    "Iterator AsyncIterator WebAssembly escape unescape eval isFinite isNaN parseFloat parseInt decodeURI " +
    "decodeURIComponent encodeURI encodeURIComponent require module exports __filename __dirname arguments __name " +
    // esbuild 运行时助手：bundle 作用域里的工具函数，ESM 源里不存在（头里的 __toESM 会随 require 头一起删掉）
    "__toESM __commonJS __esm __require __export __copyProps __defProp __getOwnPropDesc __getOwnPropDescs " +
    "__getOwnPropNames __hasOwnProp __toCommonJS __toESM __spreadValues __spreadProps __async __await __generator " +
    "__publicField __accessCheck __superGetObj __superGetBase __superSetBase __normalESM"
  ).split(/\s+/).filter(Boolean),
);

const parse = (text, name) => ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);

/** 顶层声明名与 require 头（变量名 → { spec, toESM }）。 */
export function topLevel(sourceFile) {
  const names = new Set();
  const importVars = new Map();
  ts.forEachChild(sourceFile, (node) => {
    if (ts.isVariableStatement(node)) {
      for (const decl of node.declarationList.declarations) {
        if (!ts.isIdentifier(decl.name)) return;
        names.add(decl.name.text);
        const init = decl.initializer;
        if (!init || !ts.isCallExpression(init)) continue;
        const callee = init.expression;
        if (ts.isIdentifier(callee) && callee.text === "require" && ts.isStringLiteral(init.arguments[0])) {
          importVars.set(decl.name.text, { spec: init.arguments[0].text, toESM: false });
        } else if (ts.isIdentifier(callee) && callee.text === "__toESM") {
          const inner = init.arguments[0];
          if (inner && ts.isCallExpression(inner) && ts.isStringLiteral(inner.arguments[0])) {
            importVars.set(decl.name.text, { spec: inner.arguments[0].text, toESM: true });
          }
        }
      }
    } else if ((ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) && node.name) {
      names.add(node.name.text);
    }
  });
  return { names, importVars };
}

/** 模块内全部声明名（含嵌套）与全部标识符引用（排除属性名／键名）。 */
export function analyze(sourceFile) {
  const declared = new Set();
  const referenced = new Set();
  const collectDecl = (node) => {
    if (ts.isParameter(node) && ts.isIdentifier(node.name)) declared.add(node.name.text);
    else if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) declared.add(node.name.text);
    else if ((ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) && node.name) declared.add(node.name.text);
    else if (ts.isBindingElement(node) && ts.isIdentifier(node.name)) declared.add(node.name.text);
    else if (ts.isCatchClause(node) && node.variableDeclaration && ts.isIdentifier(node.variableDeclaration.name)) {
      declared.add(node.variableDeclaration.name.text);
    }
    ts.forEachChild(node, collectDecl);
  };
  collectDecl(sourceFile);
  const walk = (node) => {
    if (ts.isIdentifier(node)) {
      const parent = node.parent;
      // 名字位置不算引用：属性访问的属性名、对象字面量的键、方法名、参数名、声明名；解构里的
      // `{ registry: registry2 }` 的 registry 是被读取的属性名（BindingElement.propertyName）。
      const isNamePosition =
        (ts.isPropertyAccessExpression(parent) && parent.name === node) ||
        (ts.isPropertyAssignment(parent) && parent.name === node) ||
        ((ts.isMethodDeclaration(parent) || ts.isGetAccessor(parent) || ts.isSetAccessor(parent)) && parent.name === node) ||
        ((ts.isPropertySignature(parent) || ts.isPropertyDeclaration(parent)) && parent.name === node) ||
        (ts.isBindingElement(parent) && parent.propertyName === node) ||
        (ts.isBindingElement(parent) && parent.name === node) ||
        (ts.isParameter(parent) && parent.name === node) ||
        (ts.isVariableDeclaration(parent) && parent.name === node) ||
        ((ts.isFunctionDeclaration(parent) || ts.isClassDeclaration(parent)) && parent.name === node);
      if (!isNamePosition) referenced.add(node.text);
      return;
    }
    if (ts.isShorthandPropertyAssignment(node)) referenced.add(node.name.text);
    ts.forEachChild(node, walk);
  };
  walk(sourceFile);
  return { declared, referenced };
}

/** 官方全模块符号表：每个自有模块的顶层声明、require 头、引用集；顶层名 → 定义模块。 */
export function buildSymbolTable(official) {
  const declaredByModule = new Map();
  const moduleInfo = new Map();
  for (const name of official.keys()) {
    if (name.startsWith("node_modules/")) continue;
    const sourceFile = parse(official.get(name), name);
    const { names, importVars } = topLevel(sourceFile);
    const analysis = analyze(sourceFile);
    moduleInfo.set(name, { sourceFile, declared: names, importVars, analysis });
    for (const n of names) {
      if (declaredByModule.has(n)) throw new Error(`顶层名重复：${n}（${declaredByModule.get(n)} 与 ${name}）`);
      declaredByModule.set(n, name);
    }
  }
  return { moduleInfo, declaredByModule };
}

export function relativeImport(fromModule, toModule) {
  const rel = relative(dirname(join("src", fromModule)), join("src", toModule)).split("\\").join("/");
  return rel.startsWith(".") ? rel : `./${rel}`;
}

export function escapeRe(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** 顶层 `var a = …, b = …;` 的各声明名（按括号深度 0 的逗号切）。 */
export function splitTopLevelDeclarators(line) {
  let depth = 0;
  let current = "";
  const parts = [];
  for (const ch of line.replace(/^export /, "").replace(/^var /, "")) {
    if ("([{".includes(ch)) depth += 1;
    if (")]}".includes(ch)) depth -= 1;
    if (ch === "," && depth === 0) {
      parts.push(current);
      current = "";
      continue;
    }
    current += ch;
  }
  parts.push(current);
  return parts.map((part) => /^([A-Za-z_$][\w$]*)\s*=/.exec(part.trim())?.[1]).filter(Boolean);
}

/** 本仓 src 里从本模块 import 的名字：手工还原模块的既有消费面必须继续导出。 */
export function collectConsumerImports(srcRoot, moduleName) {
  const ourBase = moduleName.replace(/\.js$/, "");
  const ourModulePath = join(srcRoot, ourBase);
  const consumerImports = new Set();
  const walkDir = (dir) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) walkDir(full);
      else if (/\.(ts|mts|js|mjs)$/.test(entry)) {
        const source = readFileSync(full, "utf8");
        for (const m of source.matchAll(/import\s*\{([^}]*)\}\s*from\s*["']([^"']+)["']/g)) {
          const target = m[2];
          if (!target.endsWith(`/${ourBase.split("/").pop()}.js`) && target !== `./${ourBase.split("/").pop()}.js`) continue;
          // 只认指向本模块的路径（相对路径解析后等于本模块文件）
          const resolvedTarget = resolve(dirname(full), target).replace(/\.js$/, "").split("\\").join("/");
          if (resolvedTarget !== ourModulePath.split("\\").join("/")) continue;
          for (const name of m[1].split(",")) {
            const trimmed = name.trim();
            // type 导入不是运行时导出面，转写稿是无类型 JS，也不可能有这些类型
            if (!trimmed || /^type\s/.test(trimmed)) continue;
            consumerImports.add(trimmed.split(/\s+as\s+/)[0]);
          }
        }
      }
    }
  };
  walkDir(srcRoot);
  return consumerImports;
}

/**
 * 把 esbuild 的 require 头改回 ESM import，正文里的引用改回本地名。
 *   - 具名导入：`var import_x = require("spec")` ＋ `(0, import_x.y)(…)` / `import_x.y` → `import { y } from "spec"`；
 *   - 默认导入：`import_x.default…`（头是 `require` 或 `__toESM(require(), 1)`）→ `import local from "spec"`，
 *     local 取路径末段（node:process → process；与本模块已声明的名字冲突时加 Default 后缀）；
 *   - 命名空间整体引用（裸 `import_x`，多见于 __toESM 头）→ `import * as import_x from "spec"`，正文不动。
 * @returns {{ body: string, lines: string[] }}
 */
export function rewriteRequireImports(body, importVars, moduleName, declared) {
  const lines = [];
  for (const [importVar, { spec, toESM }] of importVars) {
    const pattern = new RegExp(`^var ${escapeRe(importVar)} = (?:__toESM\\()?require\\([^\\n]*\\n`, "m");
    if (!pattern.test(body)) throw new Error(`${moduleName}: 找不到 require 头 var ${importVar}`);
    body = body.replace(pattern, "");
    const names = new Set();
    const usage = new RegExp(`\\b${escapeRe(importVar)}\\.([A-Za-z_$][\\w$]*)`, "g");
    for (const m of body.matchAll(usage)) names.add(m[1]);
    const named = [...names].filter((n) => n !== "default").sort();
    const usesDefault = names.has("default");
    const usesNamespace = new RegExp(`\\b${escapeRe(importVar)}\\b(?!\\.)`).test(body);
    const parts = [];
    if (usesDefault) {
      const base = spec.split(/[/:]/).pop().replace(/[^A-Za-z0-9_$]/g, "_");
      let local = base;
      while (declared.has(local) || importVars.has(local)) local = `${local}Default`;
      body = body.replace(new RegExp(`\\(0, ${escapeRe(importVar)}\\.default\\)\\(`, "g"), `${local}(`);
      body = body.replace(new RegExp(`\\b${escapeRe(importVar)}\\.default\\b`, "g"), local);
      parts.push(local);
    }
    for (const name of named) {
      body = body.replace(new RegExp(`\\(0, ${escapeRe(importVar)}\\.${escapeRe(name)}\\)\\(`, "g"), `${name}(`);
      body = body.replace(new RegExp(`\\b${escapeRe(importVar)}\\.${escapeRe(name)}\\b`, "g"), name);
    }
    if (named.length > 0) parts.push(`{ ${named.join(", ")} }`);
    if (usesNamespace) parts.push(`* as ${importVar}`);
    // 没有任何引用的头是副作用导入（`import "spec"`），必须保留，否则 bundle 里少一次 require
    if (parts.length === 0) lines.push(`import ${JSON.stringify(spec)};`);
    else lines.push(`import ${parts.join(", ")} from ${JSON.stringify(spec)};`);
  }
  return { body, lines };
}

/**
 * 把一个官方模块转成本仓 ESM 源文件。
 * @returns {{ source: string, importLines: string[], exported: Set<string>, unresolved: string[], byModule: Map<string, string[]> }}
 */
export function transcribeModule({ moduleName, text, info, moduleInfo, declaredByModule, consumerImports = new Set() }) {
  const { declared, referenced } = info.analysis;

  // 跨模块引用
  const byModule = new Map();
  const unresolved = [];
  for (const name of [...referenced].sort()) {
    if (declared.has(name) || GLOBALS.has(name) || info.importVars.has(name)) continue;
    const owner = declaredByModule.get(name);
    if (!owner) {
      unresolved.push(name);
      continue;
    }
    if (!byModule.has(owner)) byModule.set(owner, []);
    byModule.get(owner).push(name);
  }

  // require 头 → import；正文里的 import_x.y 改回本地名
  const rewritten = rewriteRequireImports(text, info.importVars, moduleName, declared);
  const importLines = rewritten.lines.filter(Boolean);
  const body = rewritten.body;
  for (const [owner, names] of [...byModule.entries()].sort()) {
    importLines.push(`import { ${names.join(", ")} } from "${relativeImport(moduleName, owner)}";`);
  }

  // export：其它官方模块引用了本模块的哪些顶层名，加上本仓 src 的既有 import 面
  const exported = new Set();
  for (const [otherName, otherInfo] of moduleInfo) {
    if (otherName === moduleName) continue;
    for (const name of otherInfo.analysis.referenced) {
      if (info.declared.has(name) && !otherInfo.analysis.declared.has(name)) exported.add(name);
    }
  }
  for (const name of consumerImports) {
    if (info.declared.has(name)) exported.add(name);
  }

  // 组装
  const output = [];
  for (const line of body.split("\n")) {
    const decl = /^(?:var|let|const|function|async function|class) ([A-Za-z_$][\w$]*)/.exec(line);
    if (decl && exported.has(decl[1])) {
      output.push(line.startsWith("export ") ? line : `export ${line}`);
      continue;
    }
    if (line.startsWith("var ") && splitTopLevelDeclarators(line).some((n) => exported.has(n))) {
      output.push(`export ${line}`);
      continue;
    }
    output.push(line);
  }
  const header =
    `// @ts-nocheck\n` +
    // 文件头里的官方版本取登记表：移植源就是登记的那一版（main 里经 pinnedOfficialHelper 取），两处写死会各说各话——
    // 第一轮返修后移植源已是 4.2.0，这里仍写 4.0.0，新生成的还原文件头会写错出处（返修复核指出）。
    `// 还原自官方 ${OFFICIAL_BASELINE} Helper SEA（packages/zcode-cua/dist/${moduleName}）：由 tools/port-official-helper-module.mjs 整模块转写，\n` +
    `// 正文逐字保留官方 bundle 原文（仅 Helper 身份串按 specs/drora-rename.md 豁免区 2 的 2026-09-28 修订换成 Drora），\n` +
    `// 逐 token 对照见 tools/parity-helper-js.mjs（specs/mac-cua-helper-app-alignment.md §九）。\n` +
    `// 正文是无类型标注的 JavaScript，与其它模块里本仓补写的类型标注只是猜出的重建稿：按那些标注检查官方调用\n` +
    `// 形状只会出假错（实参数量、字面量联合），所以整文件跳过类型检查；正确性由逐 token 相等与本工具的未解析名字检查保证。\n`;
  let source = `${header}${importLines.filter(Boolean).join("\n")}\n\n${output.join("\n").replace(/^\n+/, "")}`;
  for (const [from, to] of IDENTITY_REPLACEMENTS) source = source.replaceAll(from, to);
  return { source: source.endsWith("\n") ? source : `${source}\n`, importLines, exported, unresolved, byModule };
}

async function main() {
  const { extractOfficialPayload, splitModules, pinnedOfficialHelper } = await import("./parity-helper-js.mjs");
  const args = process.argv.slice(2);
  const write = args.includes("--write");
  const requested = args.filter((a) => !a.startsWith("--"));
  if (requested.length === 0) {
    console.error("用法：node tools/port-official-helper-module.mjs [--write] <模块名…>");
    process.exitCode = 2;
    return;
  }
  // 移植源必须是登记的那一版官方 Helper（版本见登记表的 OFFICIAL_BASELINE）：缺省路径过去写死
  // /Applications/ZCode.app，随官方自动升级漂移后，对着别的版本移植会把它的代码带进当前对齐树。
  // 不在本机、放着别的版本都直接抛错。
  const official = splitModules(extractOfficialPayload(readFileSync(pinnedOfficialHelper(false))));
  const { moduleInfo, declaredByModule } = buildSymbolTable(official);
  let failed = false;
  for (const moduleName of requested) {
    const text = official.get(moduleName);
    if (text === undefined) {
      console.error(`没有这个官方模块：${moduleName}`);
      failed = true;
      continue;
    }
    const result = transcribeModule({
      moduleName,
      text,
      info: moduleInfo.get(moduleName),
      moduleInfo,
      declaredByModule,
      consumerImports: collectConsumerImports(join(packageRoot, "src"), moduleName),
    });
    const { importLines, exported, unresolved, byModule, source } = result;

    console.log(`\n== ${moduleName}`);
    console.log(`  require 头：${moduleInfo.get(moduleName).importVars.size}；跨模块 import：${byModule.size} 个模块；export：${exported.size} 个名字`);
    for (const line of importLines.filter(Boolean)) console.log(`    ${line}`);
    console.log(`    export: ${[...exported].sort().join(", ") || "(无)"}`);
    if (unresolved.length > 0) {
      console.log(`    ⚠ 未解析的名字：${unresolved.join(", ")}`);
      failed = true;
    }
    if (write) {
      const target = `${join(packageRoot, "src", moduleName.replace(/\.js$/, ""))}.ts`;
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, source);
      console.log(`  已写入 ${relative(packageRoot, target)}`);
    }
  }
  process.exitCode = failed ? 1 : 0;
}

// 作为模块导入时（单测）不执行；只有直接运行才转写。
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
