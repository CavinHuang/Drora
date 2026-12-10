#!/usr/bin/env node
// 桌面宿主侧（R3）CUA 模块对照工具（spec：specs/cua-engine-alignment.md §四.4）。
//
// R3＝官方桌面包 app.asar 的 /out/host/index.js（Electron main，压缩产物，`i(fn,"原名")` 注解保留函数名）。
// 对齐基线的版本以官方参照登记表为准（./official-reference.mjs 的 OFFICIAL_BASELINE）；本工具只认哈希与基线
// 钉值相符的那一份，见下方 officialPayloadPinned。
// 它没有未压缩锚，不能做 token 对照；本工具按「函数／类」粒度做结构对照：
//   1. 从 R3 抽出全部带 i(fn,"Name") 注解的顶层函数与 static{i(this,"Name")} 类，建 官方名→结构指纹 表；
//   2. 本仓 src/broker/server 的宿主侧模块（R3 还原稿）逐个顶层函数／类算同一结构指纹；
//   3. 按声明名配对：EQUAL（指纹相同）/ DIFF（指纹不同，打印官方 R3 行号）/ ONLY-IN-*。
// 结构指纹＝丢弃标识符、保留关键字/运算符/属性名/数值/品牌归一后的字符串的 token 序列。
// 缺发行包或核对文件时记录覆盖缺口，严格模式失败。非 EQUAL 项须登记在
// tools/parity-host-r3-baseline.json 且指纹一致。
//
// 用法：node tools/parity-host-r3.mjs [--official <app.asar>] [--baseline <基线.json>] [--hunks <声明名>]
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import { coverageSummary as summarizeCoverage, fullCoverage } from "../../zcode-cua-helper/native/reverse/parity/parity-coverage.mjs";
import { OFFICIAL_BASELINE, OFFICIAL_REFERENCE, resolveOfficialReference } from "./official-reference.mjs";

export function coverageSummary(counts, argv, env) {
  return summarizeCoverage("parity-host-r3", counts, fullCoverage(argv, env));
}

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const workspaceRoot = resolve(packageRoot, "../..");
const req = createRequire(join(packageRoot, "package.json"));
const ts = req("typescript");
const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
};

// 官方参照走登记表（./official-reference.mjs）：缺省位置过去写死 /Applications/ZCode.app（随官方自动升级漂移），
// 现在只有哈希等于登记值的才会被采用。登记表钉的是 app.asar 整件，本工具另钉载荷（out/host/index.js）——
// 见 officialPayloadPinned：整件对、载荷对，才是对登记基线的那一份的结论。
export const DEFAULT_OFFICIAL = OFFICIAL_REFERENCE.macAppAsar.bundled;
export const R3_HOST_ENTRY = "out/host/index.js";
// R3 宿主侧还原稿（桌面主进程压缩 bundle 反混淆而来）。
// 4.2.0 起没有 canonical-installer.ts：它是 4.0.0 时镜像开源包装层（createCanonicalCuaHelperInstaller 等 4 个导出）的
// 还原稿，官方 4.2.0 把架构归一挪进引擎后已无对应物，仓内也无消费方，随本次重锚删除。
export const HOST_SIDE_FILES = [
  "cua-spec.ts",
  "refresh-marker.ts",
  "permission-broker-config.ts",
  "helper-launcher.ts",
  "helper-verifier.ts",
  "helper-installer.ts",
  "orphan-reaper.ts",
  "helper-host.ts",
  "product-helper-host.ts",
  "permission-broker-client.ts",
  "windows-helper-host.ts",
];
// R1 未压缩锚里逐 token 对齐过的官方模块（台账 95）；R3 里同名声明来自同一份源码，这里只做存在性核对
//（它们在 R3 压缩产物里与 R1 的差异只会是压缩形态，逐 token 对照由 parity-engine-js.mjs 负责）。
export const R1_OFFICIAL_MODULES = [
  "src/broker/shared/cua-env.ts",
  "src/broker/shared/cua-constants.ts",
  "src/broker/shared/cua-version.ts",
  "src/broker/socketPath.ts",
  "src/broker/helperErrors.ts",
  "src/broker/helperConstants.ts",
  "src/broker/server/execFileHelpers.ts",
  "src/broker/server/helperRuntimeTrustPolicy.ts",
  "src/broker/server/macosSystemCommands.ts",
  "src/broker/server/machoArchs.ts",
  "src/broker/server/helperLaunchGuard.ts",
  "src/broker/server/helperLauncher.ts",
  "src/broker/server/helperVerifier.ts",
  "src/broker/server/helperLocalDevAuthorization.ts",
  "src/broker/server/helperInstaller.ts",
  "src/vendor-shared/version.ts",
  "src/vendor-shared/env.ts",
  "src/vendor-shared/intranetDefaults.ts",
  "src/vendor-shared/mcp.ts",
  "src/vendor-shared/index.ts",
];
export const BASELINE_FILE = join(packageRoot, "tools/parity-host-r3-baseline.json");

// 官方载荷必须与基线钉的是同一份：基线 official.sha256 是从登记基线那一版 app.asar 的 out/host/index.js 取的。
// 整件哈希对得上只说明「是这一版安装包」，本工具比的是其中的载荷——两道都过才是对登记基线的结论。
export function officialPayloadPinned(payloadSha256, baseline) {
  return typeof baseline?.official?.sha256 === "string" && baseline.official.sha256 === payloadSha256;
}

// ---- R3 载荷提取（经桌面包的 @electron/asar；包路径按 desktop 包解析） ----
export function extractOfficialPayload(asarPath) {
  const desktopReq = createRequire(join(workspaceRoot, "packages/desktop/package.json"));
  const asar = desktopReq("@electron/asar");
  const code = asar.extractFile(asarPath, R3_HOST_ENTRY).toString("utf8");
  const esbuild = req("esbuild");
  // 压缩单行无法按语句切；用 esbuild 只做空白重排（不改语义）再交给 TS 解析。
  const pretty = esbuild.transformSync(code, { loader: "js", minifyWhitespace: false, charset: "utf8" }).code;
  return { code, pretty, sha256: createHash("sha256").update(code).digest("hex") };
}

// ---- 结构指纹 ----
export function structTokens(code, fileName) {
  const sf = ts.createSourceFile(fileName ?? "x.js", code, ts.ScriptTarget.Latest, true, fileName && /\.tsx?$/.test(fileName) ? ts.ScriptKind.TS : ts.ScriptKind.JS);
  const toks = [];
  const norm = (v) => v.replace(/Drora/g, "ZCode").replace(/drora/g, "zcode");
  const walk = (node) => {
    // 官方 R3 的 i(fn,"Name") 包装：只走第一个参数
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "i" &&
      node.arguments.length === 2 &&
      ts.isStringLiteral(node.arguments[1])
    ) {
      // i(fnExpr, "Name") 包装 → 下钻被包装的函数；i(fnName, "Name") 独立注解语句（第一个参数是标识符）→ 整句跳过
      if (ts.isIdentifier(node.arguments[0])) return;
      walk(node.arguments[0]);
      return;
    }
    // 类的 static 块只承载 esbuild keepNames 的 i(this,"Name") 注解（还原稿里是空块）——不是行为，整体跳过
    if (ts.isClassStaticBlockDeclaration(node)) return;
    // 类：只比成员（类名、泛型参数、heritage 子句在压缩产物里都已匿名化／不可比）
    if (ts.isClassDeclaration(node) || ts.isClassExpression(node)) {
      for (const m of node.members) walk(m);
      return;
    }
    // TS 专用语法（类型标注／类型实参／非空断言／as 断言）不参与结构指纹：TypeNode 一律跳过；
    // 带 <T> 的调用／new 表达式只下钻参数，不记 < > 与类型实参。
    if (ts.isTypeNode(node) && !ts.isExpressionNode(node)) return;
    if (ts.isNonNullExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) {
      walk(node.expression);
      return;
    }
    if (ts.isNewExpression(node)) {
      walk(node.expression);
      for (const a of node.arguments ?? []) walk(a);
      return;
    }
    if (ts.isTypeParameterDeclaration(node) || ts.isPropertySignature(node) || ts.isPropertyDeclaration(node)) {
      // 字段声明：只保留修饰符序列与名字（类型标注丢弃）
      const mods = ts.getModifiers?.(node) ?? [];
      for (const m of mods) toks.push("MOD:" + ts.SyntaxKind[m.kind]);
      if (node.name) toks.push("PROP:" + node.name.getText(sf));
      if (node.initializer) walk(node.initializer);
      return;
    }
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      const v = node.text;
      if (v.length >= 3) toks.push("STR:" + norm(v));
      return;
    }
    if (ts.isNumericLiteral(node)) {
      toks.push("NUM:" + Number(node.text));
      return;
    }
    // esbuild 把 true/false 压成 !0/!1：归一成布尔字面量
    if (
      ts.isPrefixUnaryExpression(node) &&
      node.operator === ts.SyntaxKind.ExclamationToken &&
      ts.isNumericLiteral(node.operand) &&
      (node.operand.text === "0" || node.operand.text === "1")
    ) {
      toks.push(node.operand.text === "0" ? "KW:TrueKeyword" : "KW:FalseKeyword");
      return;
    }
    // 逗号表达式 / 括号包裹的赋值序列：(a, b, c) 与语句序列 a; b; c 同义，统一按序列记
    // 括号只是分组：(x) 与 x 同义——透明下钻（覆盖 `(a, b)` 逗号序列、`(await x)`、`(n = K)` 等所有形态）
    if (ts.isParenthesizedExpression(node)) {
      walk(node.expression);
      return;
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.CommaToken) {
      walk(node.left);
      walk(node.right);
      return;
    }
    if (ts.isIdentifier(node)) {
      const p = node.parent;
      const isPropName =
        (ts.isPropertyAccessExpression(p) && p.name === node) ||
        (ts.isPropertyAssignment(p) && p.name === node) ||
        (ts.isMethodDeclaration(p) && p.name === node) ||
        (ts.isPropertyDeclaration(p) && p.name === node) ||
        (ts.isBindingElement(p) && p.propertyName === node) ||
        (ts.isShorthandPropertyAssignment(p) && p.name === node);
      toks.push(isPropName ? "PROP:" + node.text : "ID");
    } else if (node.kind >= ts.SyntaxKind.FirstKeyword && node.kind <= ts.SyntaxKind.LastKeyword) {
      if (node.kind !== ts.SyntaxKind.ExportKeyword && node.kind !== ts.SyntaxKind.DeclareKeyword) {
        toks.push("KW:" + ts.SyntaxKind[node.kind]);
      }
    } else if (ts.isTemplateExpression(node)) {
      toks.push("STR:" + norm(node.head.text));
      for (const span of node.templateSpans) {
        walk(span.expression);
        toks.push("STR:" + norm(span.literal.text));
      }
    } else if (ts.isBinaryExpression(node)) {
      walk(node.left);
      toks.push("OP:" + ts.SyntaxKind[node.operatorToken.kind]);
      walk(node.right);
    } else {
      ts.forEachChild(node, walk);
    }
  };
  walk(sf);
  return toks;
}

// 官方 R3 顶层声明：function X(){} i(X,"Name") 与 var X=class{static{i(this,"Name")}}
export function officialUnits(pretty) {
  const sf = ts.createSourceFile("r3.js", pretty, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const varToName = new Map();
  for (const st of sf.statements) {
    const txt = st.getText(sf).trim().replace(/;$/, "");
    const m = /^i\(([A-Za-z_$][\w$]*),\s*"([^"]+)"\)$/.exec(txt);
    if (m) varToName.set(m[1], m[2]);
  }
  const units = [];
  for (const st of sf.statements) {
    if (ts.isFunctionDeclaration(st) && st.name) {
      const v = st.name.text;
      const officialName = varToName.get(v) || v;
      units.push({
        name: officialName,
        kind: "fn",
        toks: structTokens(st.getText(sf), "x.js"),
        line: sf.getLineAndCharacterOfPosition(st.getStart(sf)).line + 1,
        pos: st.getStart(sf),
      });
    } else if (ts.isVariableStatement(st)) {
      for (const d of st.declarationList.declarations) {
        if (ts.isIdentifier(d.name) && d.initializer && ts.isClassExpression(d.initializer)) {
          const txt = d.initializer.getText(sf);
          const cm = /static\s*\{\s*i\(this,\s*"([^"]+)"\)/.exec(txt);
          const officialName = cm ? cm[1] : d.name.text;
          units.push({
            name: officialName,
            kind: "class",
            toks: structTokens(txt, "x.js"),
            line: sf.getLineAndCharacterOfPosition(st.getStart(sf)).line + 1,
            pos: st.getStart(sf),
          });
        }
      }
    }
  }
  return units;
}

export function oursUnits(code, fileName) {
  const sf = ts.createSourceFile(fileName, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const units = [];
  const push = (name, kind, text) => {
    if (name) units.push({ name, kind, toks: structTokens(text, fileName), file: fileName });
  };
  for (const st of sf.statements) {
    if (ts.isFunctionDeclaration(st) && st.name) {
      push(st.name.text, "fn", st.getText(sf));
    } else if (ts.isClassDeclaration(st) && st.name) {
      push(st.name.text, "class", st.getText(sf));
    } else if (ts.isVariableStatement(st)) {
      for (const d of st.declarationList.declarations) {
        if (ts.isIdentifier(d.name) && d.initializer && ts.isClassExpression(d.initializer)) {
          push(d.name.text, "class", d.initializer.getText(sf));
        }
      }
    }
  }
  return units;
}

// 官方 R3 全文件里存在同名函数（如 readJsonObject：MCP 配置的异步版与 CUA 的同步版），
// 配对时优先选落在 CUA 宿主段内的那个。
//
// 宿主段的两个锚都不取压缩后的变量名（4.0.0 的 `var SN="ZCODE_PLUGIN_ID"`、`i(Ab,"…")` 到 4.2.0 变量名全变）：
//   · 起点："ZCODE_PLUGIN_ID" 字符串字面量本身（cua-spec 的第一段），文件内必须恰好出现一次；
//   · 终点：PiP 会话服务的注解 createCuaPipSessionService。4.2.0 的 CUA 宿主段到它为止，下一条起是无关代码。
//     4.0.0 的终点是 createCanonicalCuaHelperInstaller（段尾的包装层），官方 4.2.0 已没有它。
// 终点返回注解语句的起点：终点的函数声明在它之前，落在切片内。
export const CUA_SLICE_START = '"ZCODE_PLUGIN_ID"';
export const CUA_SLICE_END_NAME = "createCuaPipSessionService";
const annotationOf = (name) => new RegExp(`i\\([A-Za-z_$][\\w$]*,\\s*"${name}"\\)`);
export function cuaSliceRange(pretty) {
  const occurrences = pretty.split(CUA_SLICE_START).length - 1;
  if (occurrences !== 1) {
    throw new Error(`R3 里 CUA 宿主段起点锚 ${CUA_SLICE_START} 应恰好出现一次，实际 ${occurrences} 次（官方 bundle 形态变了？）`);
  }
  const start = pretty.indexOf(CUA_SLICE_START);
  const endMatch = annotationOf(CUA_SLICE_END_NAME).exec(pretty);
  if (!endMatch || endMatch.index <= start) {
    throw new Error(`R3 里找不到 CUA 宿主段终点锚（注解 ${CUA_SLICE_END_NAME}；官方 bundle 形态变了？）`);
  }
  return { start, end: endMatch.index };
}

// onlyOfficial 只保留切片内的声明，所以终点锚一旦定早了，新落在段尾的官方模块会被悄悄排除、不报缺口。
// 两道绊线，任一触发都判失败、逼人重新定锚：
//   1. 切片之后不得再出现与本仓声明同名的官方声明。豁免表只收与本仓某声明同名、但确属无关代码的通用名——
//      每一条都是对着官方 4.2.0 的 pretty 输出逐个看过上下文登记的（2026-12-10，共 8 处同名全部在表内）。
//   2. 切片之后的第一条带注解声明必须是登记的那一条：有新的官方模块插到段尾与它之间时，这里先红。
export const AFTER_SLICE_NAME_EXEMPT = Object.freeze({
  readString: "通用名，6 处：机器人 / 反馈 / 配置提供方的私有读值函数（本仓同名声明在 helperVerifier）",
  readJsonObject: "MCP 配置文件的异步读取函数（本仓同名的是 product-helper-host 里的同步版）",
  formatErrorMessage: "MCP 配置模块的私有函数（本仓同名声明在 execFileHelpers）",
});
export const AFTER_SLICE_FIRST_NAME = "projectSelectionId";
export function afterSliceProblems(officialUnits, range, ourNames) {
  const after = officialUnits.filter((u) => u.pos > range.end);
  const problems = [];
  const collisions = after.filter((u) => ourNames.has(u.name) && !AFTER_SLICE_NAME_EXEMPT[u.name]);
  for (const u of collisions) problems.push(`切片之后出现与本仓声明同名的官方声明：${u.name}（R3 pretty 行 ${u.line}）`);
  const first = after[0];
  if (!first || first.name !== AFTER_SLICE_FIRST_NAME) {
    problems.push(`切片之后的第一条声明是 ${first ? `${first.name}（R3 pretty 行 ${first.line}）` : "（无）"}，不是登记的 ${AFTER_SLICE_FIRST_NAME}`);
  }
  return problems;
}

export function compare(official, ours, range = null) {
  const byName = new Map();
  const inSlice = (u) => range && u.pos >= range.start && u.pos <= range.end;
  for (const u of official) {
    const prev = byName.get(u.name);
    if (!prev || (range && inSlice(u) && !inSlice(prev))) byName.set(u.name, u);
  }
  const equal = [];
  const diff = [];
  const onlyOurs = [];
  const used = new Set();
  let viaR1 = 0;
  for (const r of ours) {
    const o = byName.get(r.name);
    if (!o) {
      if (r.kind !== "r1") onlyOurs.push(r);
      continue;
    }
    used.add(r.name);
    if (r.kind === "r1") {
      viaR1 += 1;
      continue;
    }
    if (o.toks.join("|") === r.toks.join("|")) equal.push({ o, r });
    else diff.push({ o, r, hunks: diffHunks(o.toks, r.toks) });
  }
  const onlyOfficial = official.filter((u) => !used.has(u.name));
  return { equal, diff, onlyOfficial, onlyOurs, viaR1 };
}

// 多 hunk 差异：LCS 回溯出编辑脚本，相邻编辑合并成 hunk；每个 hunk 带两侧上下文。
export function diffHunks(a, b) {
  const n = a.length;
  const m = b.length;
  // 滚动数组的 LCS 长度表（n、m 在千级，O(n·m) 可接受）
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const ops = []; // { type: "same"|"del"|"ins", ai, bi }
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      ops.push({ type: "same", ai: i, bi: j });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      ops.push({ type: "del", ai: i, bi: j });
      i += 1;
    } else {
      ops.push({ type: "ins", ai: i, bi: j });
      j += 1;
    }
  }
  while (i < n) ops.push({ type: "del", ai: i++, bi: j });
  while (j < m) ops.push({ type: "ins", ai: i, bi: j++ });
  // 合并：非 same 的连续段（允许中间夹 ≤2 个 same）成为一个 hunk
  const hunks = [];
  let cur = null;
  let sameRun = 0;
  const ctx = (arr, pos) => arr.slice(Math.max(0, pos - 8), Math.min(arr.length, pos + 8)).join(" ");
  const close = () => {
    if (!cur) return;
    hunks.push(cur);
    cur = null;
  };
  for (const op of ops) {
    if (op.type === "same") {
      if (cur) {
        sameRun += 1;
        if (sameRun > 2) close();
      }
    } else {
      if (!cur) {
        sameRun = 0;
        cur = { at: op.ai, official: [], ours: [], ctxOfficial: ctx(a, op.ai), ctxOurs: ctx(b, op.bi) };
      }
      sameRun = 0;
      if (op.type === "del") cur.official.push(a[op.ai]);
      else cur.ours.push(b[op.bi]);
    }
  }
  close();
  return hunks;
}

function shaToks(toks) {
  return createHash("sha256").update(toks.join("\n")).digest("hex");
}

export async function main() {
  const gaps = [];
  const skip = (reason) => {
    gaps.push(reason);
    console.log(`[SKIP] ${reason}`);
  };
  const finish = (diff = 0) => {
    const summary = coverageSummary({ skipped: gaps.length, diff });
    console.log(summary.line);
    return summary.exitCode;
  };
  const hunksName = opt("--hunks", null);
  let reference;
  try {
    reference = resolveOfficialReference("macAppAsar", { explicit: opt("--official", undefined) });
  } catch (error) {
    // 显式 --official 却不存在：配置错误。
    console.error(error.message);
    console.log(coverageSummary({ error: 1 }).line);
    return 1;
  }
  if (reference.status === "absent") {
    skip(`本机没有官方 ${OFFICIAL_BASELINE} 桌面包（${reference.problem}），无法做 R3 宿主侧对照`);
    return finish();
  }
  // 找到了但不是登记的那一份（随包位置漂到了别的版本）：失败，不拿它出结论，也不落到后面用空路径去读。
  if (reference.status !== "pinned") {
    console.log(`  ✗ 官方参照不可用——${reference.problem}`);
    return finish(1);
  }
  const official = reference.path;
  const { pretty, sha256 } = extractOfficialPayload(official);
  // 基线可用 --baseline 另指一份（缺省仓内 tools/parity-host-r3-baseline.json）：回归用它验证「整件对、载荷不对」这一道钉。
  const baselineFile = opt("--baseline", null);
  if (baselineFile !== null && !existsSync(baselineFile)) {
    console.error(`--baseline 指定的基线不存在：${baselineFile}`);
    console.log(coverageSummary({ error: 1 }).line);
    return 1;
  }
  const baselinePath = baselineFile ?? BASELINE_FILE;
  const haveBaseline = existsSync(baselinePath);
  if (!haveBaseline) skip(`缺少差异基线：${baselinePath}`);
  const baseline = haveBaseline ? JSON.parse(readFileSync(baselinePath, "utf8")) : { declarations: {} };
  // 载荷钉先于一切比对：对不上就不是对登记基线的结论，后面的 EQUAL / DIFF 都不必看。
  // 修复前这里只把载荷哈希打印在「通过 ✓」那一行、从不核对——随包位置漂到 4.2.0 之后照样出结论
  // （S1 返修实测：当时只是因为 4.2.0 的 bundle 形态变了、找不到宿主段锚点才碰巧抛错）。
  if (!officialPayloadPinned(sha256, baseline)) {
    console.log(
      `  ✗ 官方载荷与基线不是同一份（基线 ${String(baseline.official?.sha256 ?? "缺").slice(0, 12)}… ≠ 现载荷 ${sha256.slice(0, 12)}…）：参照漂移或放错文件，本次 R3 结论不成立`,
    );
    return finish(1);
  }
  const officialList = officialUnits(pretty);
  const ours = [];
  for (const fn of HOST_SIDE_FILES) {
    const p = join(packageRoot, "src/broker/server", fn);
    ours.push(...oursUnits(readFileSync(p, "utf8"), fn));
  }
  // R1 官方模块只取声明名（供 ONLY-IN-OFFICIAL 的存在性核对；这些文件多数带 @ts-nocheck，函数体以 R1 对照为准）
  const r1Names = new Set();
  for (const rel of R1_OFFICIAL_MODULES) {
    const p = join(packageRoot, rel);
    if (!existsSync(p)) { skip(`缺少用于存在性核对的源码：${p}`); continue; }
    for (const u of oursUnits(readFileSync(p, "utf8"), rel)) r1Names.add(u.name);
  }
  // 把 R1 模块的声明并入 ours，但不参与结构比对（toks 置空表示「来自 R1，已由 parity-engine-js 对照」）
  for (const name of r1Names) ours.push({ name, kind: "r1", toks: null, file: "R1" });
  // R3 段里另有一些声明在本仓落在别的文件：包内 broker-ports.js / broker/socket-path.ts，以及 packages/services
  // 的 cua-permission-broker（PiP 会话服务、standalone 状态发射）。同样只做存在性核对。
  const ELSEWHERE_FILES = [
    join(packageRoot, "broker-ports.js"),
    join(packageRoot, "src/broker/socket-path.ts"),
    join(workspaceRoot, "packages/services/src/cua-permission-broker/cuaPipSessionService.ts"),
    join(workspaceRoot, "packages/services/src/cua-permission-broker/cuaStandaloneStatusLaunch.ts"),
  ];
  for (const p of ELSEWHERE_FILES) {
    if (!existsSync(p)) { skip(`缺少用于存在性核对的源码：${p}`); continue; }
    for (const u of oursUnits(readFileSync(p, "utf8"), p)) ours.push({ name: u.name, kind: "r1", toks: null, file: p });
  }
  const range = cuaSliceRange(pretty);
  if (!officialList.some((unit) => unit.pos >= range.start && unit.pos <= range.end) || !ours.some((unit) => unit.kind !== "r1")) {
    throw new Error("R3 宿主段缺少可对照声明");
  }
  // 终点锚的两道绊线先于比对：定早了会让 ONLY-IN-OFFICIAL 少报，后面的结论都不可信。
  const sliceProblems = afterSliceProblems(officialList, range, new Set(ours.map((unit) => unit.name)));
  for (const problem of sliceProblems) console.log(`  ✗ ${problem}`);
  const result = compare(officialList, ours, range);
  result.onlyOfficial = result.onlyOfficial.filter((u) => u.pos >= range.start && u.pos <= range.end);
  const baselineDecls = baseline.declarations ?? {};

  for (const { r } of result.equal) console.log(`  EQUAL   ${r.kind.padEnd(5)} ${r.name}`);
  let failed = 0;
  let registeredDiff = 0;
  let unregistered = 0;
  for (const { o, r, hunks } of result.diff) {
    const key = `DIFF:${r.name}`;
    const entry = baselineDecls[key];
    const fp = shaToks(r.toks);
    const tag = entry ? `[${entry.category}]` : "[UNREGISTERED]";
    console.log(`  DIFF    ${r.kind.padEnd(5)} ${r.name.padEnd(44)} [R3 L${o.line}] ${tag}`);
    if (hunksName === r.name) {
      for (const h of hunks) {
        console.log(`     官方: ${h.ctxOfficial}`);
        console.log(`     本仓: ${h.ctxOurs}`);
      }
    }
    if (entry) {
      if (entry.fingerprint !== fp) {
        console.log(`    ✗ 指纹与基线不一致（基线 ${entry.fingerprint.slice(0, 12)}…，现 ${fp.slice(0, 12)}…）——差异 hunk 集变了，请复核后更新基线`);
        failed += 1;
      } else {
        registeredDiff += 1;
      }
    } else {
      unregistered += 1;
    }
  }
  for (const u of result.onlyOfficial) console.log(`  ONLY-IN-OFFICIAL ${u.kind.padEnd(5)} ${u.name} [R3 L${u.line}]`);
  let registeredOnlyOurs = 0;
  for (const u of result.onlyOurs) {
    const entry = baselineDecls[`ONLY-IN-OURS:${u.name}`];
    const fp = shaToks(u.toks);
    if (!entry) {
      console.log(`  ONLY-IN-OURS     ${u.kind.padEnd(5)} ${u.name} (${u.file}) [UNREGISTERED]`);
      unregistered += 1;
    } else if (entry.fingerprint !== fp) {
      console.log(`  ONLY-IN-OURS     ${u.kind.padEnd(5)} ${u.name} (${u.file}) [${entry.category}]`);
      console.log(`    ✗ 指纹与基线不一致（基线 ${entry.fingerprint.slice(0, 12)}…，现 ${fp.slice(0, 12)}…）`);
      failed += 1;
    } else {
      console.log(`  ONLY-IN-OURS     ${u.kind.padEnd(5)} ${u.name} (${u.file}) [${entry.category}]`);
      registeredOnlyOurs += 1;
    }
  }

  console.log(
    `\n宿主侧声明：EQUAL ${result.equal.length}  DIFF ${result.diff.length}（已登记 ${registeredDiff}，未登记 ${unregistered}）  经 R1 锚覆盖 ${result.viaR1}  ONLY-IN-OFFICIAL ${result.onlyOfficial.length}  ONLY-IN-OURS ${result.onlyOurs.length}（已登记 ${registeredOnlyOurs}）`,
  );
  const diff = unregistered + result.onlyOfficial.length + failed + sliceProblems.length;
  const exitCode = finish(diff);
  if (diff) {
    console.log("R3 宿主侧对照未通过：存在未登记差异、单侧声明、基线指纹漂移或宿主段锚点问题。");
  } else if (!gaps.length) {
    console.log(`R3 宿主侧对照通过 ✓（官方 ${OFFICIAL_BASELINE} /out/host/index.js sha256 ${sha256.slice(0, 16)}…）`);
  }
  return exitCode;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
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
