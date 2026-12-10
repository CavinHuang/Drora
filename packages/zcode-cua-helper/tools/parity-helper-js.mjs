#!/usr/bin/env node
// Helper JS 载荷模块级静态对照（spec：specs/mac-cua-helper-app-alignment.md §四.3 静态段）。
//
// 官方 Helper 是 SEA（单文件可执行），里面的 JS 载荷未压缩、带 `// packages/zcode-cua/dist/<模块>.js`
// 模块注释；本仓用与 build-cua-helper-app.mjs 相同的 esbuild 选项把入口打成非压缩 bundle。两侧按模块做
// 规范化 token 对照：片段各过一遍同一 esbuild 打印器再切 token，归一项只有品牌词（ZCode↔Drora）、
// esbuild 作用域改名序号（error62→error，仅当基名在全文出现）、import_node_process.default→process、
// 数字字面量按数值。
//
// 判级：EQUAL / REORDER（token 多重集相同、仅顺序不同）/ DIFF / ONLY-IN-OFFICIAL / ONLY-IN-OURS。
// 第三方依赖模块（node_modules/*）只报不计。非 EQUAL 的自有模块必须登记在基线
// tools/parity-helper-js-baseline.json（类别见 CATEGORIES），且模块指纹必须与基线一致——上游更新或本仓
// 改动带来的任何新差异都会失败；基线条目变 EQUAL 也失败（提示清理）。
//
// 用法：node tools/parity-helper-js.mjs [--official <官方 Helper 可执行文件>] [--update-baseline]
//       [--hunks [模块名…]] [--max-hunks N] [--hunk-width N] [--json <文件>]
//       [--windows [--official <官方 Windows 包内 dist/windows-helper.js>]]
//   官方参照走登记表（official-reference.mjs）：不在本机时打印 SKIP 并以 0 退出（CI 无此前提）；
//   找到的不是登记的官方 4.2.0 那一份（随包位置随官方升级漂移）时判失败，不拿来对照。
//   --hunks 不带模块名时打印全部非 EQUAL 模块的差异 hunk。
//   --windows 对照 Windows 发行包（ZCode-<ver>-win-{arm64,x64}.exe 解包出的 resources/tools/cua-helper/dist/
//   windows-helper.js，明文 ESM，不走 SEA 提取）：本仓入口换成 src/windows-helper.ts、与 build.mjs 同选项
//   （ESM、无 define），基线独立为 parity-helper-js-windows-baseline.json。Windows 专属模块
//   （native/win.js、broker/server/windowsSystemSurface.js…）只在这条入口下装配，台账 98 起纳入门禁。
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { OFFICIAL_REFERENCE, resolveOfficialReference } from "../../zcode-cua/tools/official-reference.mjs";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(join(packageRoot, "package.json"));
const { build, transform } = require("esbuild");
const ts = require("typescript");

export const CATEGORIES = {
  intentional: "本 spec 已记的有意分歧（跟随官方会丢本仓特性，或属产品身份）",
  "win32-pending": "Windows 专属面，待 win32 换装线处理",
  "build-profile": "构建期常量折叠差或官方构建管线注入的工具链垫片（版本号、分发 profile 的 define、import.meta.url 垫片）",
  packaging: "发行／开发态装配差（SEA 入口、addon 解析回退）",
  "pending-ruling": "待裁定：--update-baseline 新登记的缺省类别，入库前必须人工复核并改类",
};

// 官方参照走登记表（../../zcode-cua/tools/official-reference.mjs）。缺省位置过去写死 /Applications/ZCode.app
// （随官方自动升级漂移——2026-12-07 本机已到 4.2.0）与 /tmp 解包件（宿主机重启即清空），现在只有哈希等于
// 登记值的官方 4.2.0 那一份才会被采用。移植工具（port-official-helper-module.mjs）也从这里取路径。
export function officialReference(windows, explicit) {
  return resolveOfficialReference(windows ? "windowsHelper" : "macHelper", { explicit });
}
// 官方件的版本元数据（名字由登记表给）：包内布局在上两级（<app>/Contents/Info.plist、
// cua-helper/runtime-manifest.json）；持久参照目录里是裸二进制，元数据与它并排。
export function officialMetaFile(officialPath, name) {
  const inBundle = resolve(officialPath, "..", "..", name);
  return existsSync(inBundle) ? inBundle : resolve(officialPath, "..", name);
}
// 只要钉版的那一份的路径：不在本机、放着别的版本都抛错（移植源绝不能是别的版本）。
export function pinnedOfficialHelper(windows, explicit) {
  const reference = officialReference(windows, explicit);
  if (reference.status !== "pinned") throw new Error(`官方参照不可用——${reference.problem}`);
  return reference.path;
}
const BASELINE_PATH = join(packageRoot, "tools", "parity-helper-js-baseline.json");
const WINDOWS_BASELINE_PATH = join(packageRoot, "tools", "parity-helper-js-windows-baseline.json");
const MODULE_HEADER = /^\/\/ (\S+\.(?:js|mjs|cjs|ts|mts))\s*$/;
const RENAME_SUFFIX = /^([a-z][A-Za-z0-9$_]*?[a-zA-Z$_])(\d+)$/;

function parseArgs(argv) {
  const args = { hunks: [], maxHunks: 40, hunkWidth: 1500, minBlock: 2 };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--official") args.official = argv[++i];
    else if (a === "--windows") args.windows = true;
    else if (a === "--update-baseline") args.updateBaseline = true;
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

/** 模块头归一：两侧的打包根不同（官方 packages/zcode-cua/dist、本仓 src），只留包内相对路径。 */
export function canonModuleName(rawHeader) {
  return rawHeader
    .replace(/^.*node_modules\//, "node_modules/")
    .replace(/^packages\/zcode-cua\/dist\//, "")
    .replace(/^\.tmp\/[^/]+\//, "")
    .replace(/^(\.\.\/)+/, "")
    .replace(/^src\//, "")
    .replace(/\.(ts|mts|mjs)$/, ".js");
}

/** 按模块头切分；同名模块被 esbuild 拆成多段时按出现顺序拼接。返回 Map<模块名, 源码>。 */
export function splitModules(text, canonName = canonModuleName) {
  const modules = new Map();
  let current;
  for (const line of text.split("\n")) {
    const m = MODULE_HEADER.exec(line);
    if (m) {
      current = canonName(m[1]);
      if (!modules.has(current)) modules.set(current, []);
      continue;
    }
    if (current !== undefined) modules.get(current).push(line);
  }
  return new Map([...modules].map(([name, lines]) => [name, lines.join("\n")]));
}

/** 官方 SEA 载荷：从首个自有模块头起，到第一个 NUL 字节止（载荷是明文 JS，二进制段以 NUL 分隔）。 */
export function extractOfficialPayload(binary) {
  const start = binary.indexOf("// packages/zcode-cua/dist/");
  if (start < 0) throw new Error("official Helper: module header marker not found (payload layout changed?)");
  const end = binary.indexOf(0, start);
  if (end < 0) throw new Error("official Helper: payload end (NUL) not found");
  return binary.subarray(start, end).toString("utf8");
}

/** 品牌归一（只用于本仓一侧）：产品名与应用标识是本仓身份，不作为差异。 */
export function normalizeBrand(text) {
  return text
    .replace(/Drora Computer Use/g, "ZCode Computer Use")
    .replace(/@drora\//g, "@zcode/")
    .replace(/drora/g, "zcode")
    .replace(/Drora/g, "ZCode")
    .replace(/DRORA/g, "ZCODE");
}

// 正确的 JS 扫描需要上下文：正则字面量只在「可起始表达式」的位置重扫；模板表达式内的 } 在花括号深度为 0 时
// 才是模板续段（reScanTemplateToken）。不这样做会把代码吞进字面量 token。
const K = ts.SyntaxKind;
const REGEX_NOT_ALLOWED_AFTER = new Set([
  K.Identifier, K.NumericLiteral, K.BigIntLiteral, K.StringLiteral, K.NoSubstitutionTemplateLiteral,
  K.CloseParenToken, K.CloseBracketToken, K.CloseBraceToken, K.PlusPlusToken, K.MinusMinusToken,
  K.RegularExpressionLiteral, K.PrivateIdentifier,
]);
const REGEX_ALLOWED_KEYWORDS = new Set(["return", "typeof", "instanceof", "in", "of", "new", "delete", "void", "case", "do", "else", "yield", "await"]);

/** 原始 token 序列：[SyntaxKind, 文本]。 */
export function scanTokens(code) {
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, true, ts.LanguageVariant.JSX, code);
  const out = [];
  let prevKind = K.Unknown;
  let prevText = "";
  const frames = [];
  for (;;) {
    let kind = scanner.scan();
    if (kind === K.EndOfFileToken) break;
    let text = scanner.getTokenText();
    if (kind === K.SlashToken || kind === K.SlashEqualsToken) {
      const regexAllowed = !(REGEX_NOT_ALLOWED_AFTER.has(prevKind) && !(prevKind === K.Identifier && REGEX_ALLOWED_KEYWORDS.has(prevText)));
      if (regexAllowed) {
        const rescanned = scanner.reScanSlashToken();
        if (rescanned !== kind) {
          kind = rescanned;
          text = scanner.getTokenText();
        }
      }
    } else if (kind === K.CloseBraceToken) {
      if (frames.length && frames[frames.length - 1] === 0) {
        kind = scanner.reScanTemplateToken();
        text = scanner.getTokenText();
        if (text.endsWith("`")) frames.pop();
      } else if (frames.length) {
        frames[frames.length - 1] -= 1;
      }
    } else if (kind === K.OpenBraceToken) {
      if (frames.length) frames[frames.length - 1] += 1;
    } else if (kind === K.TemplateHead) {
      frames.push(0);
    }
    out.push([kind, text]);
    prevKind = kind;
    prevText = text;
  }
  return out;
}

function normalizeNumber(text) {
  const body = text.replace(/n$/, "");
  if (/^[0-9.]+[eE]?[0-9]*$/.test(body)) {
    const value = Number(body);
    if (Number.isFinite(value)) return `NUM:${String(value)}`;
  }
  return `NUM:${text}`;
}

/** 规范化 token：标识符去 esbuild 改名序号、字符串／模板／数字按类别前缀，其余按标点。 */
export function canonTokens(code, knownIdentifiers) {
  const tokens = scanTokens(code).map(([kind, text]) => {
    if (kind === K.Identifier) {
      const m = RENAME_SUFFIX.exec(text);
      return `ID:${m && knownIdentifiers.has(m[1]) ? m[1] : text}`;
    }
    if (kind === K.StringLiteral || kind === K.NoSubstitutionTemplateLiteral) return `STR:${text}`;
    // 模板 Head/Middle 是纯文案（空白敏感保留）；Tail 文案之后跟着源码，源码的折行/缩进属于格式噪声 → 空白折叠
    if (kind === K.TemplateHead || kind === K.TemplateMiddleOrTemplateTail) return `TPL:${text}`;
    if (kind === K.NumericLiteral || kind === K.BigIntLiteral) return normalizeNumber(text);
    return `P:${text}`;
  });
  // 本仓源码 `import process from "node:process"`，esbuild 输出成 import_node_process.default.x；官方 bundle
  // 直接用全局 process。两者是同一个对象，归一成 process（只归一 node:process，其它 import_x.default 保持）。
  const out = [];
  for (let i = 0; i < tokens.length; i += 1) {
    if (/^ID:import_node_process\d*$/.test(tokens[i]) && tokens[i + 1] === "P:." && (tokens[i + 2] === "ID:default" || tokens[i + 2] === "P:default")) {
      out.push("ID:process");
      i += 2;
      continue;
    }
    out.push(tokens[i]);
  }
  return out;
}

function collectIdentifiers(code) {
  const names = new Set();
  for (const [kind, text] of scanTokens(code)) if (kind === K.Identifier) names.add(text);
  return names;
}

async function printModule(code) {
  return (await transform(code, { minify: false, platform: "node", format: "cjs", target: "node24", legalComments: "none" })).code;
}

function sha256(...parts) {
  const hash = createHash("sha256");
  for (const part of parts) {
    hash.update(part);
    hash.update("\0");
  }
  return hash.digest("hex");
}

// ---- 差异 hunk（只用于打印，不参与指纹）：最长匹配块式对齐（Python difflib.SequenceMatcher 的
// find_longest_match / get_matching_blocks / get_opcodes 逐行移植，autojunk 关），整块移动／整块新增会
// 聚成一个 hunk，而不是碎成单 token。----
export function diffOps(a, b, minBlock = 2) {
  const b2j = new Map();
  for (let j = 0; j < b.length; j += 1) {
    const list = b2j.get(b[j]);
    if (list) list.push(j);
    else b2j.set(b[j], [j]);
  }
  const findLongestMatch = (alo, ahi, blo, bhi) => {
    let besti = alo;
    let bestj = blo;
    let bestsize = 0;
    let j2len = new Map();
    for (let i = alo; i < ahi; i += 1) {
      const newj2len = new Map();
      const positions = b2j.get(a[i]);
      if (positions) {
        for (const j of positions) {
          if (j < blo) continue;
          if (j >= bhi) break;
          const k = (j2len.get(j - 1) ?? 0) + 1;
          newj2len.set(j, k);
          if (k > bestsize) {
            besti = i - k + 1;
            bestj = j - k + 1;
            bestsize = k;
          }
        }
      }
      j2len = newj2len;
    }
    // 向两端延伸等值 token（difflib 的扩展步：besti 之前与 bestj 之前相等的也算进块）
    while (besti > alo && bestj > blo && a[besti - 1] === b[bestj - 1]) {
      besti -= 1;
      bestj -= 1;
      bestsize += 1;
    }
    while (besti + bestsize < ahi && bestj + bestsize < bhi && a[besti + bestsize] === b[bestj + bestsize]) {
      bestsize += 1;
    }
    return [besti, bestj, bestsize];
  };
  const queue = [[0, a.length, 0, b.length]];
  const blocks = [];
  while (queue.length > 0) {
    const [alo, ahi, blo, bhi] = queue.pop();
    const block = findLongestMatch(alo, ahi, blo, bhi);
    if (block[2] >= minBlock) {
      blocks.push(block);
      if (alo < block[0] && blo < block[1]) queue.push([alo, block[0], blo, block[1]]);
      if (block[0] + block[2] < ahi && block[1] + block[2] < bhi) queue.push([block[0] + block[2], ahi, block[1] + block[2], bhi]);
    }
  }
  blocks.sort((x, y) => x[0] - y[0]);
  // 合并相邻块，末尾补哨兵
  const merged = [];
  for (const block of blocks) {
    const last = merged[merged.length - 1];
    if (last && last[0] + last[2] === block[0] && last[1] + last[2] === block[1]) last[2] += block[2];
    else merged.push([...block]);
  }
  merged.push([a.length, b.length, 0]);
  const ops = [];
  let i = 0;
  let j = 0;
  for (const [ai, bj, size] of merged) {
    const tag = i < ai && j < bj ? "replace" : i < ai ? "delete" : j < bj ? "insert" : "equal";
    if (tag !== "equal") ops.push([tag, i, ai, j, bj]);
    i = ai + size;
    j = bj + size;
  }
  return ops;
}

function renderTokens(tokens) {
  return tokens.join(" ");
}

/** 两侧模块按名配对；ONLY-IN 的指纹取本侧源码文本（放在 source 里，official/ours 的 token 序列留空）。 */
function pairModules(official, ours) {
  const names = [...new Set([...official.keys(), ...ours.keys()])].sort();
  return names.map((name) => {
    const a = official.get(name);
    const b = ours.get(name);
    if (a === undefined) return { name, verdict: "ONLY-IN-OURS", official: [], ours: [], source: b };
    if (b === undefined) return { name, verdict: "ONLY-IN-OFFICIAL", official: [], ours: [], source: a };
    return { name, verdict: "DIFF", officialText: a, oursText: b };
  });
}

function verdictOf(officialTokens, oursTokens) {
  const same = officialTokens.length === oursTokens.length && officialTokens.every((token, i) => token === oursTokens[i]);
  if (same) return "EQUAL";
  const reorder =
    officialTokens.length === oursTokens.length &&
    [...officialTokens].sort().join("\n") === [...oursTokens].sort().join("\n");
  return reorder ? "REORDER" : "DIFF";
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const baselinePath = args.windows ? WINDOWS_BASELINE_PATH : BASELINE_PATH;
  // 参照必须是登记的官方 4.2.0 那一份（显式 --official 却不存在时解析器直接抛错）：
  //   不在本机 → 如实记 [SKIP]（严格模式判失败）；
  //   找到的不是登记的那一份（随包位置随官方升级漂移，或路径上放着别的文件）→ 失败，不拿来对照，
  //   更不得用 --update-baseline 把基线里的官方钉值改成别的版本。
  const reference = officialReference(args.windows, args.official);
  if (reference.status === "absent") {
    // 行首必须是 `[SKIP]`：tools/verify-mac-alignment.mjs 以 /^\[SKIP\]/m 识别跳过段并计数；
    // 改掉前缀会让跳过被记成 PASS（S1 返修时发现并纠正）。
    const requireFullCoverage =
      process.argv.includes("--require-full-coverage") ||
      process.env.CUA_REQUIRE_FULL_COVERAGE === "1";
    console.log(
      `[SKIP] Helper JS 静态对照：${reference.problem}（静态段依赖本机官方发行包；coverageGaps=1${requireFullCoverage ? "；严格模式判失败" : ""}）`,
    );
    return requireFullCoverage ? 1 : 0;
  }
  if (reference.status !== "pinned") {
    console.log(`\nHelper JS 静态对照未通过：1 项\n  - 官方参照不可用——${reference.problem}`);
    return 1;
  }
  const officialPath = reference.path;
  const binary = readFileSync(officialPath);
  const officialInfo = {
    sha256: createHash("sha256").update(binary).digest("hex"),
    size: binary.length,
    version: "",
    buildId: "",
  };
  try {
    if (args.windows) throw new Error("windows: no plist");
    const plist = officialMetaFile(officialPath, OFFICIAL_REFERENCE.macHelper.meta);
    const read = (key) => execFileSync("plutil", ["-extract", key, "raw", "-o", "-", plist], { encoding: "utf8" }).trim();
    officialInfo.version = read("CFBundleShortVersionString");
    officialInfo.buildId = read("ZCodeCUAHelperBuildId");
  } catch {
    // plist 读不到不阻断对照：版本 define 回落到 0.0.0，会在指纹上体现。
  }
  if (args.windows) {
    // Windows 发行包没有 plist；版本取同目录 runtime-manifest.json 的 packageVersion（官方 4.2.0 = 0.6.6）。
    try {
      const manifest = JSON.parse(readFileSync(officialMetaFile(officialPath, OFFICIAL_REFERENCE.windowsHelper.meta), "utf8"));
      officialInfo.version = `${manifest.packageVersion ?? ""}`.trim();
      officialInfo.buildId = `win32-${manifest.arch ?? "?"}`;
    } catch {
      // manifest 读不到不阻断对照。
    }
  }

  // 官方载荷：macOS SEA 从二进制提取；Windows 发行包是明文 ESM 文件，整文件即载荷。
  const officialText = args.windows ? binary.toString("utf8") : extractOfficialPayload(binary);
  // 本仓入口：与 build-cua-helper-app.mjs（macOS SEA）／build.mjs（Windows）相同的 esbuild 选项，只是不压缩；
  // macOS 的 define 取发行 profile（版本号取官方 plist 的值，dev 常量折叠为 false，未签名发射门按分发 profile
  // 折叠为 true），Windows 入口 build.mjs 本就不注入 define。
  const oursResult = await build({
    bundle: true,
    entryPoints: [
      join(packageRoot, "src", args.windows ? "windows-helper.ts" : "helper-sea-entry.ts"),
    ],
    format: args.windows ? "esm" : "cjs",
    platform: "node",
    target: "node24",
    write: false,
    outfile: join(packageRoot, "dist-cua-helper", ".parity-readable.cjs"),
    legalComments: "none",
    minify: false,
    ...(args.windows
      ? {}
      : {
          define: {
            __DRORA_CUA_HELPER_VERSION__: JSON.stringify(officialInfo.version || "0.0.0"),
            __ZCODE_LOCAL_DEVELOPMENT_RUNTIME__: "false",
            __DRORA_CUA_HELPER_ALLOW_UNSIGNED_LAUNCHER__: "true",
          },
        }),
    external: ["sharp", "koffi", "ax_native.node"],
    absWorkingDir: packageRoot,
    logLevel: "silent",
  });
  const oursText = normalizeBrand(oursResult.outputFiles[0].text);

  const knownIdentifiers = new Set([...collectIdentifiers(officialText), ...collectIdentifiers(oursText)]);
  const officialModules = splitModules(officialText);
  const oursModules = splitModules(oursText);
  const results = await Promise.all(
    pairModules(officialModules, oursModules).map(async (entry) => {
      if (entry.verdict.startsWith("ONLY-IN")) return entry;
      const [printedOfficial, printedOurs] = await Promise.all([printModule(entry.officialText), printModule(entry.oursText)]);
      const officialTokens = canonTokens(printedOfficial, knownIdentifiers);
      const oursTokens = canonTokens(printedOurs, knownIdentifiers);
      return { name: entry.name, verdict: verdictOf(officialTokens, oursTokens), official: officialTokens, ours: oursTokens };
    }),
  );

  const baseline = existsSync(baselinePath) ? JSON.parse(readFileSync(baselinePath, "utf8")) : { schemaVersion: 1, official: null, modules: {} };
  const failures = [];
  const rows = [];
  for (const entry of results) {
    const thirdParty = entry.name.startsWith("node_modules/");
    const fingerprint =
      entry.verdict === "EQUAL"
        ? null
        : entry.verdict.startsWith("ONLY-IN")
          ? sha256(entry.source)
          : sha256(entry.official.join("\n"), entry.ours.join("\n"));
    const registered = baseline.modules[entry.name];
    const row = { ...entry, fingerprint, thirdParty };
    rows.push(row);
    if (entry.verdict === "EQUAL") {
      if (registered && !thirdParty) failures.push(`${entry.name}: 已与官方一致，基线条目应删除`);
      continue;
    }
    if (thirdParty) continue; // 第三方依赖模块只报不计
    if (!registered) {
      failures.push(`${entry.name}: ${entry.verdict} 未登记基线（新差异）`);
      continue;
    }
    if (registered.verdict !== entry.verdict) failures.push(`${entry.name}: 判级 ${registered.verdict} → ${entry.verdict}`);
    if (registered.fingerprint !== fingerprint) failures.push(`${entry.name}: 差异指纹变化（${registered.verdict}）`);
    if (!CATEGORIES[registered.category]) failures.push(`${entry.name}: 基线类别无效 ${registered.category}`);
    if (registered.category === "pending-ruling") failures.push(`${entry.name}: 基线类别仍是 pending-ruling，须人工复核改类`);
  }
  for (const name of Object.keys(baseline.modules)) {
    if (!rows.some((row) => row.name === name)) failures.push(`${name}: 基线登记的模块已不存在`);
  }
  if (baseline.official && baseline.official.sha256 !== officialInfo.sha256) {
    // 走到这里说明基线里的官方钉值与登记表（official-reference.mjs）不一致：登记表是唯一出处，
    // 基线值由回归测试对着登记表核对。不要用 --update-baseline 把基线改成别的版本。
    failures.push(`基线的官方钉值与参照登记表不一致（基线 ${baseline.official.sha256.slice(0, 12)}… ≠ 登记的官方 4.2.0 件 ${officialInfo.sha256.slice(0, 12)}…）`);
  }

  if (args.updateBaseline) {
    const next = { schemaVersion: 1, official: officialInfo, modules: {} };
    for (const row of rows) {
      if (row.thirdParty) continue;
      if (row.verdict === "EQUAL") {
        if (baseline.modules[row.name]) console.log(`[baseline] 移除已一致的模块 ${row.name}`);
        continue;
      }
      const previous = baseline.modules[row.name];
      next.modules[row.name] = {
        verdict: row.verdict,
        category: previous?.category ?? "pending-ruling",
        reason: previous?.reason ?? "待复核：新出现的差异",
        fingerprint: row.fingerprint,
      };
      if (!previous || previous.fingerprint !== row.fingerprint) {
        console.log(`[baseline] ${previous ? "更新指纹" : "新登记"} ${row.name}（${row.verdict}）`);
      }
    }
    writeFileSync(baselinePath, `${JSON.stringify(next, null, 2)}\n`);
    console.log(`baseline 已更新：${baselinePath}（新登记条目类别为 pending-ruling，入库前须复核改类）`);
  }

  const counts = { EQUAL: 0, REORDER: 0, DIFF: 0, "ONLY-IN-OFFICIAL": 0, "ONLY-IN-OURS": 0 };
  for (const row of rows) {
    if (row.thirdParty) continue;
    counts[row.verdict] += 1;
  }
  console.log(`官方 Helper ${officialInfo.version} ${officialInfo.buildId}（sha256 ${officialInfo.sha256.slice(0, 12)}…）`);
  for (const row of rows) {
    if (row.thirdParty && row.verdict === "EQUAL") continue;
    const registered = baseline.modules[row.name];
    const tag = row.thirdParty ? " [third-party]" : row.verdict === "EQUAL" ? "" : ` [${registered?.category ?? "未登记"}]`;
    const size = row.verdict.startsWith("ONLY-IN") ? "" : `  tokens ${row.official.length}/${row.ours.length}`;
    console.log(`  ${row.verdict.padEnd(16)} ${row.name}${size}${tag}`);
  }
  console.log(`\n自有模块：EQUAL ${counts.EQUAL}  REORDER ${counts.REORDER}  DIFF ${counts.DIFF}  ONLY-IN-OFFICIAL ${counts["ONLY-IN-OFFICIAL"]}  ONLY-IN-OURS ${counts["ONLY-IN-OURS"]}`);
  const thirdPartyTotal = rows.filter((row) => row.thirdParty).length;
  const thirdPartyDiff = rows.filter((row) => row.thirdParty && row.verdict !== "EQUAL").length;
  console.log(`第三方模块 ${thirdPartyTotal} 个，其中非 EQUAL ${thirdPartyDiff}（只报不计）`);

  const wanted = args.hunksAll ? rows.filter((row) => row.verdict !== "EQUAL" && !row.thirdParty).map((row) => row.name) : args.hunks;
  for (const name of wanted) {
    const row = rows.find((candidate) => candidate.name === name);
    if (!row) {
      console.log(`\n### ${name}: 没有这个模块`);
      continue;
    }
    if (row.verdict === "EQUAL") {
      console.log(`\n### ${name}: EQUAL`);
      continue;
    }
    const ops = diffOps(row.official, row.ours, args.minBlock);
    console.log(`\n### ${name}  ${row.verdict}  hunks=${ops.length}`);
    ops.slice(0, args.maxHunks).forEach(([tag, i1, i2, j1, j2], index) => {
      const context = row.official.slice(Math.max(0, i1 - 10), i1).join(" ");
      console.log(`  #${index} [${tag} @${i1}]`);
      if (context) console.log(`     ctx: ${context.slice(-300)}`);
      console.log(`     官方: ${renderTokens(row.official.slice(i1, i2)).slice(0, args.hunkWidth) || "∅"}`);
      console.log(`     本仓: ${renderTokens(row.ours.slice(j1, j2)).slice(0, args.hunkWidth) || "∅"}`);
    });
    if (ops.length > args.maxHunks) console.log(`  … 另有 ${ops.length - args.maxHunks} 个 hunk 未打印（--max-hunks 调整）`);
  }

  if (args.json) {
    writeFileSync(args.json, `${JSON.stringify({ official: officialInfo, modules: rows.map(({ official, ours, ...rest }) => rest) }, null, 2)}\n`);
  }
  if (failures.length > 0) {
    console.log(`\nHelper JS 静态对照未通过：${failures.length} 项`);
    for (const failure of failures) console.log(`  - ${failure}`);
    return 1;
  }
  console.log("\nHelper JS 静态对照通过 ✓（非 EQUAL 模块均已登记且指纹与基线一致）");
  return 0;
}

// 作为模块导入时（单测、导出工具）不执行；只有直接运行才对照。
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
