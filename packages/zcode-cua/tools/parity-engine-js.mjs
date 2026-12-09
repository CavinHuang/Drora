#!/usr/bin/env node
// CUA 引擎 JS 逐声明静态对照（spec：specs/cua-engine-alignment.md §四.1）。
//
// 官方引擎是 node-repl-host 内嵌的 packages/zcode-cua/dist/index.js（未压缩 esbuild bundle，ESM；21 个
// __esm 懒模块带 src/…ts 路径标签，其余平铺）。对齐基线是官方 4.2.0（台账 109）：仓内锚是
// upstream/zcode-cua-0.6.6.r1-4.2.0.index.js（node-repl-host 0.7.2 的段）；旧锚 upstream/zcode-cua-0.6.6.index.js
// （0.7.0 的段）保留作历史对照与差分依据，见 spec §一。本仓侧把包根入口 index.js 按 node-repl-host
// scripts/build.mjs 同样的选项打成非压缩 bundle（第三方与 Helper 包 external）。两侧过同一 esbuild 打印器，
// 切成顶层声明（懒模块下钻到内部声明；import、__export 接线、esbuild 助手、前置声明不算），规范化 token
// 后按声明名（去掉 esbuild 改名序号）配对。
//
// 官方侧排除三类非引擎代码：第三方（锚里打进了 zod 两份、zod v3、MCP SDK、ajv 等——按位置段与名字族）、
// R1 末尾的服务端模块副本（本仓由 Helper 包提供，归 Helper 对照管）、CJS 包装。
//
// 判级 EQUAL / DIFF / ONLY-IN-OFFICIAL / ONLY-IN-OURS。非 EQUAL 的声明必须登记在基线
// tools/parity-engine-js-baseline.json（类别见 CATEGORIES）且指纹一致；上游更新或本仓改动带来的新差异会失败。
//
// 用法：node tools/parity-engine-js.mjs [--hunks [声明名…]] [--max-hunks N] [--hunk-width N] [--min-block N]
//       [--json <文件>] [--update-baseline]
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { coverageSummary as summarizeCoverage, fullCoverage } from "../../zcode-cua-helper/native/reverse/parity/parity-coverage.mjs";

export function coverageSummary(counts, argv, env) {
  return summarizeCoverage("parity-engine-js", counts, fullCoverage(argv, env));
}

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(join(packageRoot, "package.json"));
const esbuild = require("esbuild");
const ts = require("typescript");
const { scanTokens, canonTokens, normalizeBrand, diffOps } = await import(
  "../../zcode-cua-helper/tools/parity-helper-js.mjs"
);

export const ANCHOR_FILE = join(packageRoot, "upstream", "zcode-cua-0.6.6.r1-4.2.0.index.js");
/** 仓内锚里 ZCODE_CUA_HELPER_BUILD_ID 已折叠成的字面量（4.2.0 发行包，构建期注入）。 */
export const ANCHOR_BUILD_ID = "pipeline-364708-f472766a";
const BASELINE_PATH = join(packageRoot, "tools", "parity-engine-js-baseline.json");

export const CATEGORIES = {
  intentional: "本 spec 已记的有意分歧（Helper 身份、数据目录等）",
  "pending-ruling": "待裁定：--update-baseline 新登记的缺省类别，入库前必须人工复核并改类",
};

const HELPERS = new Set([
  "__esm", "__commonJS", "__defProp", "__export", "__copyProps", "__toESM", "__toCommonJS", "__require",
  "__accessCheck", "__normalESM", "__superGetObj", "__superGetBase", "__superSetBase", "__publicField", "__async",
  "__await", "__generator", "__spreadValues", "__spreadProps", "__defNormalProp",
]);
/** 懒模块标签归一：src/broker/server/helperLauncher.ts ↔ broker/server/helper-launcher.js（只用于报告）。 */
export function canonLabel(label) {
  return label
    ? label.replace(/^src\//, "").replace(/\.[a-z]+$/, "").replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase()
    : "";
}
/**
 * 声明名去掉 esbuild 改名序号：join2 → join、error622 → error。配对键。
 * 只在基名确实存在于 bundle（known）、且数字前面不是下划线时才算序号：MH_MAGIC_64、FAT_MAGIC_64 是原名不是序号。
 */
export function baseName(name, known = null) {
  const m = /^(.*?[^_\d])(\d+)$/.exec(name);
  if (!m) return name;
  if (known && !known.has(m[1])) return name;
  return m[1];
}

function parseArgs(argv) {
  const args = { hunks: [], maxHunks: 40, hunkWidth: 1200, minBlock: 4 };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--require-full-coverage") continue;
    if (a === "--update-baseline") args.updateBaseline = true;
    else if (a === "--json") args.json = argv[++i];
    else if (a === "--max-hunks") args.maxHunks = Number(argv[++i]);
    else if (a === "--hunk-width") args.hunkWidth = Number(argv[++i]);
    else if (a === "--min-block") args.minBlock = Number(argv[++i]);
    else if (a === "--hunks") {
      while (i + 1 < argv.length && !argv[i + 1].startsWith("--")) args.hunks.push(argv[++i]);
      args.hunksAll = args.hunks.length === 0;
    } else throw new Error(`unknown argument: ${a}`);
  }
  return args;
}

/** 仓内锚正文：跳过文件头的 `//` 说明行（三处 standalone 化适配的记录）。 */
export function readAnchorBody(text) {
  const lines = text.split("\n");
  let i = 0;
  while (i < lines.length && lines[i].startsWith("//")) i += 1;
  return lines.slice(i).join("\n");
}

/**
 * 官方侧的区域标注：给每个顶层语句打标签。排除段的边界用语句文本的起始特征定位，不依赖序号。
 *   tp-cjs       —— `var require_x = __commonJS…` 包装（ajv 等）
 *   tp-block     —— `init_helperInstaller` 懒包装之后、`var BROKER_UNAVAILABLE_CODE` 之前（zod 两份、zod v3、
 *                   MCP SDK、ajv 等整块第三方副本）
 *   tp-hono      —— `var GlobalRequest = global.Request` 到 `var BROKER_METHODS = [` 之前（hono／express）
 *   server-copy  —— `var BROKER_METHODS = [` 到 `var SAFE_VARIANT = ` 之前（服务端模块副本，归 Helper 对照；其后是 runtime 模块的声明）
 */
export function tagRegions(statements, sf) {
  const tags = Array.from({ length: statements.length }, () => "engine");
  let mode = "engine";
  statements.forEach((stmt, i) => {
    const text = stmt.getText(sf);
    if (mode === "engine" && /^var require_\w+ = __commonJS/.test(text)) {
      tags[i] = "tp-cjs";
      return;
    }
    if (mode === "tp-block") {
      if (text.startsWith('var BROKER_UNAVAILABLE_CODE = "broker_unavailable";')) mode = "engine";
      else {
        tags[i] = "tp-block";
        return;
      }
    }
    if (mode === "engine" && text.startsWith('var GlobalRequest = global.Request;')) {
      mode = "tp-hono";
      tags[i] = "tp-hono";
      return;
    }
    if (mode === "tp-hono") {
      if (text.startsWith('var BROKER_METHODS = [')) mode = "server-copy";
      tags[i] = mode === "server-copy" ? "server-copy" : "tp-hono";
      return;
    }
    if (mode === "server-copy") {
      if (text.startsWith('var SAFE_VARIANT = ')) mode = "engine";
      else {
        tags[i] = "server-copy";
        return;
      }
    }
    if (mode === "engine" && text.startsWith('var init_helperInstaller = __esm(')) mode = "tp-block";
  });
  return tags;
}

/**
 * 顶层声明名：var/let/const、function、class；懒模块里对前置声明的赋值 `X = …;`（esbuild 把 `export class X`
 * 放进懒模块时输出成这种形态）也算 X；esbuild runtime 助手（`__` 开头）不算声明；其余用语法种类。
 */
function declName(text, stmt) {
  const m =
    /^(?:export\s+)?(?:var|let|const)\s+([A-Za-z_$][\w$]*)/.exec(text) ||
    /^(?:export\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/.exec(text) ||
    /^(?:export\s+)?class\s+([A-Za-z_$][\w$]*)/.exec(text) ||
    /^([A-Za-z_$][\w$]*) = (?!=>)/.exec(text);
  return m ? m[1] : `<${ts.SyntaxKind[stmt.kind]}>`;
}

/** 声明文本里引用到的标识符（AST 级：排除属性访问的属性名、对象字面量的键名、方法名、声明的名字）。 */
export function refNames(text) {
  const file = ts.createSourceFile("u.js", text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const names = new Set();
  const visit = (node) => {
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
      if (!isNamePosition) names.add(node.text);
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return names;
}

/**
 * 切声明：顶层语句；`var init_x = __esm({ "label"() {…} })` 下钻到函数体里的语句（label 记在声明上）。
 * 跳过 import／re-export、`__export(...)` 接线、esbuild 助手、`var X;` 前置声明与 `X_exports = {}`。
 */
export function splitUnits(code, known, tag, tags = null) {
  const out = [];
  const pushText = (text, name, label, region) => {
    // 声明关键字（var/let/const）与懒模块里的裸赋值是同一种声明的两种打包形态，比较时去掉
    let toks = canonTokens(text, known);
    if (toks.length > 0 && /^P:(var|let|const)$/.test(toks[0])) toks = toks.slice(1);
    // 结尾分号：整条语句带、拆出来的声明符不带，统一去掉
    if (toks.length > 0 && toks[toks.length - 1] === "P:;") toks = toks.slice(0, -1);
    // 别名归一（打包形态）：zod 的命名空间导入（官方 external_exports2 / 本仓 z2）一律记作 z；
    // 首字母大写的改名序号（Readable2）与 esbuild 的小写局部名同样处理
    toks = toks.map((t) => {
      if (/^ID:(external_exports\d*|z\d*)$/.test(t)) return "ID:z";
      const m = /^ID:([A-Za-z_$][A-Za-z0-9$_]*?[A-Za-z$_])(\d+)$/.exec(t);
      if (m && known.has(m[1])) return `ID:${m[1]}`;
      return t;
    });
    // 对象字面量的显式自身属性 `{ platform: platform }` 与简写 `{ platform }` 是同一份源码的两种打印形态：
    // esbuild 打印时会把同名属性缩成简写，除非该变量被改名（官方 bundle 里 `platform: platform2`）。归一成简写。
    const collapsed = [];
    for (let i = 0; i < toks.length; i += 1) {
      if (toks[i].startsWith("ID:") && toks[i + 1] === "P::" && toks[i + 2] === toks[i]) {
        collapsed.push(toks[i]);
        i += 2;
        continue;
      }
      collapsed.push(toks[i]);
    }
    toks = collapsed;
    out.push({
      label: canonLabel(label),
      region,
      name,
      n: toks.length,
      toks,
      refs: refNames(text),
      hash: createHash("sha256").update(toks.join("\n")).digest("hex").slice(0, 16),
      head: text.slice(0, 110).replace(/\s+/g, " "),
    });
  };
  const push = (stmt, sf, label, region) => pushText(stmt.getText(sf), declName(stmt.getText(sf), stmt), label, region);
  const walk = (stmts, sf, label, regionOf) => {
    stmts.forEach((stmt, i) => {
      const k = stmt.kind;
      if (k === ts.SyntaxKind.ImportDeclaration || k === ts.SyntaxKind.ExportDeclaration) return;
      const text = stmt.getText(sf);
      if (k === ts.SyntaxKind.ExpressionStatement && /^__export\d*\(/.test(text)) return;
      const region = regionOf ? regionOf(i, text) : "engine";
      if (region !== "engine") return;
      if (k === ts.SyntaxKind.VariableStatement) {
        const d = stmt.declarationList.declarations;
        if (d.length === 1 && d[0].initializer && ts.isCallExpression(d[0].initializer)) {
          const callee = d[0].initializer.expression;
          if (ts.isIdentifier(callee) && callee.text === "__esm") {
            const arg = d[0].initializer.arguments[0];
            if (arg && ts.isObjectLiteralExpression(arg)) {
              for (const p of arg.properties) {
                let l = label;
                let body = null;
                if (ts.isMethodDeclaration(p) && p.body) {
                  l = p.name.getText(sf).replace(/"/g, "");
                  body = p.body;
                } else if (ts.isPropertyAssignment(p) && ts.isFunctionExpression(p.initializer)) {
                  l = p.name.getText(sf).replace(/"/g, "").replace(/^\[\]$/, "");
                  body = p.initializer.body;
                }
                if (!body) continue;
                const inner = ts.createSourceFile("x.js", `function _w() ${body.getText(sf)}`, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
                walk(inner.statements[0].body.statements, inner, l, null);
              }
            }
            return;
          }
          if (ts.isIdentifier(callee) && HELPERS.has(callee.text)) return;
        }
        // 懒模块的前置声明 `var X;`（3 个 token）与 `X_exports = {}` 是打包形态
        if (d.length === 1 && !d[0].initializer) return;
        if (d.length === 1 && d[0].initializer && ts.isObjectLiteralExpression(d[0].initializer) && d[0].initializer.properties.length === 0 && /_exports\d*$/.test(declName(text, stmt))) return;
      }
      if (/^__[A-Za-z_$]*\d*$/.test(declName(text, stmt))) return; // esbuild runtime 助手（锚头部 standalone 化前置块）
      if (/^init_\w+\(\);$/.test(text)) return; // 懒模块体里的依赖模块初始化调用（打包形态）
      if (/^"use strict";$/.test(text)) return;
      // 多声明 var（esbuild 会把同一作用域里连续的同种声明并成一条）拆成按声明名的单元，与官方懒模块里的逐条赋值同形
      if (k === ts.SyntaxKind.VariableStatement && stmt.declarationList.declarations.length > 1) {
        for (const d of stmt.declarationList.declarations) {
          if (!ts.isIdentifier(d.name) || !d.initializer) continue;
          pushText(d.getText(sf), d.name.text, label, region);
        }
        return;
      }
      push(stmt, sf, label, region);
    });
  };
  const sf = ts.createSourceFile(`${tag}.js`, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  walk(sf.statements, sf, "", tags ? (i) => tags[i] : null);
  return out;
}

/** 按声明基名配对；同名多个按出现顺序。 */
export function pairUnits(official, ours, known = null) {
  const byKey = new Map();
  for (const r of ours) byKey.set(baseName(r.name, known), [...(byKey.get(baseName(r.name, known)) ?? []), r]);
  const used = new Set();
  const equal = [];
  const diff = [];
  const onlyOfficial = [];
  for (const u of official) {
    const cands = (byKey.get(baseName(u.name, known)) ?? []).filter((r) => !used.has(r));
    const same = cands.find((r) => r.hash === u.hash);
    if (same) {
      used.add(same);
      equal.push({ o: u, r: same });
      continue;
    }
    if (cands.length) {
      const r = cands[0];
      used.add(r);
      diff.push({ o: u, r });
    } else onlyOfficial.push(u);
  }
  return { equal, diff, onlyOfficial, onlyOurs: ours.filter((r) => !used.has(r)) };
}

export async function buildOurs() {
  const result = await esbuild.build({
    entryPoints: [join(packageRoot, "index.js")],
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node24",
    write: false,
    minify: false,
    legalComments: "none",
    absWorkingDir: packageRoot,
    logLevel: "silent",
    define: { __ZCODE_CUA_HELPER_BUILD_ID__: JSON.stringify(ANCHOR_BUILD_ID) },
    external: ["zod", "@modelcontextprotocol/sdk", "express", "ajv", "ajv-formats", "@drora/drora-cua-helper-runtime", "koffi", "sharp", "ax_native.node"],
  });
  return normalizeBrand(result.outputFiles[0].text);
}

async function print(code) {
  return (await esbuild.transform(code, { minify: false, platform: "node", format: "esm", target: "node24", legalComments: "none" })).code;
}

function changed(ops) {
  let a = 0;
  let b = 0;
  for (const [, i1, i2, j1, j2] of ops) {
    a += i2 - i1;
    b += j2 - j1;
  }
  return [a, b];
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!existsSync(ANCHOR_FILE)) {
    console.log(`[SKIP] 官方引擎锚缺失：${ANCHOR_FILE}`);
    const summary = coverageSummary({ skipped: 1 });
    console.log(summary.line);
    return summary.exitCode;
  }
  const officialRaw = readAnchorBody(readFileSync(ANCHOR_FILE, "utf8"));
  const oursRaw = await buildOurs();
  const [po, pu] = await Promise.all([print(officialRaw), print(oursRaw)]);
  const known = new Set([...scanTokens(po), ...scanTokens(pu)].map(([, t]) => t));
  const sf = ts.createSourceFile("official.js", po, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const tags = tagRegions(sf.statements, sf);
  const U = splitUnits(po, known, "official", tags);
  const R = splitUnits(pu, known, "ours");
  const regionCount = {};
  for (const t of tags) regionCount[t] = (regionCount[t] ?? 0) + 1;
  if (!U.length || !R.length) throw new Error("官方或本仓引擎没有可比声明");
  const { equal, diff, onlyOfficial, onlyOurs } = pairUnits(U, R, known);
  for (const d of diff) [d.ca, d.cb] = changed(diffOps(d.o.toks, d.r.toks, args.minBlock));

  const entries = [];
  for (const { o, r } of diff) {
    const ops = diffOps(o.toks, r.toks, args.minBlock);
    entries.push({
      name: o.name, kind: "DIFF", label: o.label, officialTokens: o.n, oursTokens: r.n, changed: changed(ops), hunks: ops,
      fingerprint: createHash("sha256").update(o.toks.join("\n")).update("\0").update(r.toks.join("\n")).digest("hex"),
    });
  }
  // 只在官方的声明：从入口出发在官方 bundle 里不可达的，是 esbuild 懒包装保住的死代码（本仓 ESM 源里会被
  // tree-shake 掉），不算缺口——单独记一类，不要求登记基线。入口＝模块导出 createComputerUseRuntime ＋ helperInstaller
  // 的显式导出接线（宿主侧动态导入消费）；引用按 AST 级算（属性名不算引用）。
  const live = (() => {
    const byName = new Map();
    for (const u of U) byName.set(u.name, u);
    const wiringText = sf.statements.map((s) => s.getText(sf)).find((t) => /^__export\d*\(helperInstaller_exports,/.test(t)) ?? "";
    const seeds = new Set(["createComputerUseRuntime", ...refNames(wiringText)]);
    const seen = new Set();
    const queue = [...seeds];
    while (queue.length) {
      const n = queue.pop();
      if (seen.has(n)) continue;
      seen.add(n);
      const u = byName.get(n);
      if (u) for (const r of u.refs) if (!seen.has(r)) queue.push(r);
    }
    return seen;
  })();
  for (const o of onlyOfficial) {
    const reachable = live.has(o.name);
    entries.push({ name: o.name, kind: reachable ? "ONLY-IN-OFFICIAL" : "ONLY-IN-OFFICIAL-UNREFERENCED", label: o.label, officialTokens: o.n, oursTokens: 0, changed: [o.n, 0], hunks: [], refs: reachable ? 1 : 0, fingerprint: createHash("sha256").update(o.toks.join("\n")).digest("hex"), head: o.head });
  }
  for (const r of onlyOurs) entries.push({ name: r.name, kind: "ONLY-IN-OURS", label: r.label, officialTokens: 0, oursTokens: r.n, changed: [0, r.n], hunks: [], fingerprint: createHash("sha256").update(r.toks.join("\n")).digest("hex"), head: r.head });

  const skipped = Number(!existsSync(BASELINE_PATH));
  if (skipped) console.log(`[SKIP] 引擎差异基线缺失：${BASELINE_PATH}`);
  const baseline = skipped ? { schemaVersion: 1, anchorSha256: "", declarations: {} } : JSON.parse(readFileSync(BASELINE_PATH, "utf8"));
  const anchorSha = createHash("sha256").update(officialRaw).digest("hex");
  const failures = [];
  for (const e of entries) {
    if (e.kind === "ONLY-IN-OFFICIAL-UNREFERENCED") continue;
    const reg = baseline.declarations[`${e.kind}:${e.name}`];
    if (!reg) {
      failures.push(`${e.kind} ${e.name}: 未登记基线`);
      continue;
    }
    if (reg.fingerprint !== e.fingerprint) failures.push(`${e.kind} ${e.name}: 指纹变化`);
    if (!CATEGORIES[reg.category]) failures.push(`${e.kind} ${e.name}: 基线类别无效 ${reg.category}`);
    if (reg.category === "pending-ruling") failures.push(`${e.kind} ${e.name}: 基线类别仍是 pending-ruling`);
    e.category = reg.category;
  }
  for (const key of Object.keys(baseline.declarations)) {
    if (!entries.some((e) => `${e.kind}:${e.name}` === key)) failures.push(`${key}: 已与官方一致，基线条目应删除`);
  }
  if (baseline.anchorSha256 && baseline.anchorSha256 !== anchorSha) failures.push("官方锚内容已变化：重新复核差异后 --update-baseline");

  if (args.updateBaseline) {
    const next = { schemaVersion: 1, anchorSha256: anchorSha, declarations: {} };
    for (const e of entries) {
      if (e.kind === "ONLY-IN-OFFICIAL-UNREFERENCED") continue;
      const prev = baseline.declarations[`${e.kind}:${e.name}`];
      next.declarations[`${e.kind}:${e.name}`] = {
        category: prev?.category ?? "pending-ruling",
        reason: prev?.reason ?? "待复核",
        fingerprint: e.fingerprint,
      };
    }
    writeFileSync(BASELINE_PATH, `${JSON.stringify(next, null, 2)}\n`);
    console.log(`baseline 已更新：${BASELINE_PATH}（${Object.keys(next.declarations).length} 条；新条目类别为 pending-ruling）`);
  }

  const sum = (arr, f = (x) => x.n) => arr.reduce((a, x) => a + f(x), 0);
  console.log(`官方锚：顶层语句 ${sf.statements.length}（${Object.entries(regionCount).map(([k, v]) => `${k} ${v}`).join("，")}）`);
  console.log(`引擎自有声明：官方 ${U.length} 个／${sum(U)} token；本仓 ${R.length} 个／${sum(R)} token`);
  const dead = entries.filter((e) => e.kind === "ONLY-IN-OFFICIAL-UNREFERENCED");
  const liveOnly = onlyOfficial.filter((o) => !dead.some((e) => e.name === o.name));
  console.log(`EQUAL ${equal.length}  DIFF ${diff.length}（改动 o/r ${sum(diff, (d) => d.ca)}/${sum(diff, (d) => d.cb)} token）  ONLY-IN-OFFICIAL ${liveOnly.length}（${sum(liveOnly)} token）  ONLY-IN-OURS ${onlyOurs.length}（${sum(onlyOurs)} token）  官方侧死代码 ${dead.length}`);
  if (dead.length) console.log(`  官方侧死代码（懒包装保住、入口不可达，本仓被 tree-shake）：${dead.map((e) => e.name).join(", ")}`);
  for (const e of [...entries].sort((a, b) => b.changed[0] + b.changed[1] - (a.changed[0] + a.changed[1]))) {
    if (e.kind === "ONLY-IN-OFFICIAL-UNREFERENCED") continue;
    console.log(`  ${e.kind.padEnd(16)} ${e.name.padEnd(48)} 官方 ${String(e.officialTokens).padStart(5)} / 本仓 ${String(e.oursTokens).padStart(5)}  改动 ${e.changed[0]}/${e.changed[1]}${e.label ? `  [${e.label}]` : ""}${e.category ? `  {${e.category}}` : ""}`);
  }
  const wanted = args.hunksAll ? entries.filter((e) => e.kind === "DIFF").map((e) => e.name) : args.hunks;
  for (const name of wanted) {
    const e = entries.find((x) => x.name === name && x.hunks.length > 0);
    if (!e) {
      console.log(`\n### ${name}: 没有差异块`);
      continue;
    }
    const pair = diff.find((d) => d.o.name === name);
    console.log(`\n### ${name}  DIFF  hunks=${e.hunks.length}`);
    e.hunks.slice(0, args.maxHunks).forEach(([tag, i1, i2, j1, j2], index) => {
      const context = pair.o.toks.slice(Math.max(0, i1 - 10), i1).join(" ");
      console.log(`  #${index} [${tag} @${i1}]`);
      if (context) console.log(`     ctx: ${context.slice(-300)}`);
      console.log(`     官方: ${pair.o.toks.slice(i1, i2).join(" ").slice(0, args.hunkWidth) || "∅"}`);
      console.log(`     本仓: ${pair.r.toks.slice(j1, j2).join(" ").slice(0, args.hunkWidth) || "∅"}`);
    });
  }
  if (args.json) {
    writeFileSync(args.json, `${JSON.stringify({ summary: coverageSummary({ skipped, diff: failures.length }), entries: entries.map(({ hunks: _hunks, ...rest }) => rest) }, null, 1)}\n`);
  }
  const summary = coverageSummary({ skipped, diff: failures.length });
  console.log(summary.line);
  if (failures.length > 0) {
    console.log(`\n引擎 JS 静态对照未通过：${failures.length} 项`);
    for (const f of failures.slice(0, 80)) console.log(`  - ${f}`);
    if (failures.length > 80) console.log(`  … 另有 ${failures.length - 80} 项`);
  } else if (!skipped) {
    console.log("\n引擎 JS 静态对照通过 ✓（非 EQUAL 声明均已登记且指纹与基线一致）");
  }
  return summary.exitCode;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      console.error(error);
      console.log(coverageSummary({ error: 1 }).line);
      process.exitCode = 1;
    },
  );
}
