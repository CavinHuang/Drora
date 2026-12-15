#!/usr/bin/env node
/**
 * Windows CUA 原生插件（ax_native.node）统一一键 9 域验收器（W17）。
 *
 * 规格：specs/win32-cua-4.0.0-native-alignment.md §13（蓝图 §5.3「统一一键真机验收器 9 域清单」）。
 *
 * 两段式：
 *   静态段（缺省执行；纯 PE / JSON 解析，跨平台可跑，macOS 本地门禁同样适用）
 *     S1/S2  双架构定版产物 PE --strict（check-win-pe-baseline.mjs；有官方参照物时追加 --official）
 *     S3     runtime/cua-helper/package.json 的 droraCuaRuntime 契约（向后兼容 schema 1）与落盘产物架构
 *     S4     runtime-manifest.json 哈希一致（sha256.entry / sha256.addon 与磁盘文件摘要相同）
 *     S5     gen-ghost-palette-header.mjs --check
 *     S6     probe-matrix-win97.mjs --check-catalog（97 导出清单）
 *   真机段（--live；仅 Windows 交互桌面 Session 1）——按架构串行编排双端对照，段间 settle 清理残留进程：
 *     域 0  静态门禁复核        PE --strict --official + check-ax-native-interface.mjs（97 导出）
 *     域 1  截图与复合截图      probe-win-capture-composite.mjs（W12）
 *     域 2  UIA 树与读写梯      probe-matrix-win97 --mode=diff + parity-native / -full / -matrix
 *     域 3  Surface 与宿主矩阵  probe-win-surface-host-matrix.mjs（W14a）
 *     域 4  PostMessage 后台投递 probe-win-async-uia-postmessage.mjs（W14bc）
 *     域 5  LL Hook 与操作关联  probe-win-input-hook-association.mjs（W15）
 *     域 6  多格式剪贴板        probe-win-clipboard-multiformat.mjs（W13）
 *     域 7  Ghost 覆盖窗像素级  probe-win-ghost-render.mjs（W16）
 *     域 8  启动态与卸载清理    probe-win-startup-state --compare + probe-win-env-cleanup ×4
 *     域 9  Helper 管道端到端   win-broker-full-e2e.cjs（23/23）+ e2e-fork-win.cjs（默认 + --ghost-flags）
 *     域号取自蓝图 §5.3；执行顺序按验收清单 ①→⑧（域 0 → win97 → parity → W12/W13 → W14 → W15/W16
 *     → 启动态 → broker/fork）。
 *
 * 用法：
 *   node packages/zcode-cua-helper/tools/verify-win-alignment.mjs \
 *     [--arch=x64|arm64|both] [--live] [--static-only] [--dry-run] \
 *     [--orig-x64 <官方.node>] [--orig-arm64 <官方.node>] \
 *     [--rebuilt-x64 <我方.node>] [--rebuilt-arm64 <我方.node>] \
 *     [--electron-x64 <exe>] [--electron-arm64 <exe>] \
 *     [--orig-helper-x64 <官方 windows-helper.js>] [--orig-helper-arm64 <...>] [--rebuilt-helper <...>] \
 *     [--out <dir>] [--rounds 20] [--step-timeout-minutes 30] [--settle-seconds 30] \
 *     [--no-desktop-reset] [--no-fixtures] [--require-full-coverage] [--only <步骤 id 正则>]
 *
 * 口径：
 *   - 缺省待测产物 = 仓库已换装的 runtime/cua-helper/build/Release/ax_native.node（x64）与
 *     runtime/cua-helper/build/Release/win32-arm64/ax_native.node（arm64）；--rebuilt-* 可指向待验的 CI 产物。
 *   - 缺省官方参照物：x64 取仓内 native/reverse/baseline/official-4.2.0-win-x64.node；arm64 仓内无参照，
 *     --live 时必须显式传 --orig-arm64。
 *   - 真机段的每个步骤都在与产物同架构的 Electron 宿主（ELECTRON_RUN_AS_NODE=1）下运行；宿主 PE 架构
 *     与目标架构不符时预检即失败，不会带着错配的宿主跑出一份「两侧同样 bootError」的假绿报告。
 *   - 退出码：0 = 全部通过；1 = 任一静态检查 / 真机域失败（或 --require-full-coverage 下覆盖不完整）；
 *     2 = 用法 / 预检致命错误。跳过（SKIPPED）不算失败，但如实计入覆盖率并在验收表标出。
 *   - 覆盖率口径：win97 的用例级 / 步级 SKIPPED（casesSkipped 或 stepsSkipped > 0）都计入覆盖缺口，验收表写明
 *     「用例 已执行/总数」与跳过原因分类；带 --require-full-coverage 时据此判失败，不带时只标「覆盖率: 不完整」。
 *     导出级「97/97 MATCH」不代表用例全部执行（W17 第 2 轮终验：503/515 已执行却报覆盖率完整）。
 *     win97 报告缺用例级 / 步级执行汇总字段时同样计缺口（无法证明用例全部执行，fail-closed）。
 *   - 探针口径（W12–W16 六个探针，kind=probe）：场景级 SKIPPED 与 check 级 SKIPPED 都计入覆盖缺口。check 级 SKIPPED =
 *     夹具未成立而未执行的断言（status SKIPPED / note 以 SKIPPED 开头 / W12 的「未验证」「对双方跳过」INFO 行），
 *     验收器直接扫描 scenarios[].checks[] 明细，不依赖探针汇总；明细条数与 summary.scenarios 不符判「无证据」。
 *   - 夹具拉起顺序：资源管理器窗口 → 最小化窗口 → 等前台稳定 → 记事本（最后出现、叠在最上层），随后校验记事本
 *     采样点（probe-matrix-win97 realWindowCenter，只取记事本窗口）最上层确实是记事本；被遮挡则做不依赖前台权限的
 *     TOPMOST→NOTOPMOST 往返置顶并复核（最多 4 轮）。仍未置顶时报告显式写出遮挡者栈并计入 fixture_occluded
 *     覆盖缺口，W14 真实元素用例由探针记 SKIPPED，不会在别人的窗口上得出假 DIFF / 假 MATCH。记事本窗口没出现时
 *     计入 fixture_missing 覆盖缺口（探针不回退到资源管理器 / 普通窗口，用例跳过、不记 MATCH）。
 *   - 覆盖率行的范围：--only 只跑子集、或有计划内步骤没执行时，覆盖率行带「仅覆盖已执行步骤 <arch> N/M」注记，
 *     summary.json 记 planScope；「覆盖率: 完整」只对已执行的步骤成立。
 *   - 域 9 的 fork 链步骤（tools/e2e-fork-win.cjs）要求 @drora/drora-cua/broker 可从本包解析：预检即校验，
 *     暂存闭包须含 packages/zcode-cua 与 node_modules/@drora/drora-cua 联接
 *     （run-win-privileged-matrix.ps1 -StageFrom 的闭包已包含）。
 *
 * 真机段仅限专用测试桌面：W12–W16 探针会向前台桌面注入真实输入并拉起 / 关闭记事本、设置等夹具窗口；
 * 本工具的段间清理只结束「本次运行开始之后新出现的」探针进程与夹具，不动运行前已存在的进程与窗口。
 */

import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { compareMatrixReports, readMatrixCatalog } from "../native/reverse/parity-native-matrix.mjs";
import { classifyOfficialFile } from "../../zcode-cua/tools/official-reference.mjs";
import { WIN97_SPECS } from "../native/reverse/probe-matrix-win97.mjs";
import { resolveElectronHost } from "../native/reverse/parity/win-parity-engine.mjs";
import {
  describeError,
  errorKind,
  FULL_CATALOG_SIZE,
  isSuiteError,
  READ_ONLY_CATALOG_SIZE,
  uipiCatalogKey,
} from "../native/reverse/parity/win-parity-isolated-results.mjs";

const TOOLS_DIR = path.dirname(fileURLToPath(import.meta.url));
const PACKAGE_ROOT = path.resolve(TOOLS_DIR, "..");
const REVERSE_DIR = path.join(PACKAGE_ROOT, "native", "reverse");
const RUNTIME_DIR = path.join(PACKAGE_ROOT, "runtime", "cua-helper");
const ARCHS = Object.freeze(["x64", "arm64"]);
const PE_MACHINE = Object.freeze({ x64: 0x8664, arm64: 0xaa64 });
// W17 唯一物理包含资产契约（蓝图 §4.2）。这里按字面量钉死：验收器要回答的正是「仓库契约是否
// 恰好长这样」，所以不从契约自身推导期望值。
export const RUNTIME_CONTRACT = Object.freeze({
  schema: 1,
  entry: "dist/windows-helper.js",
  nativeAddon: "build/Release/ax_native.node",
  nativeAddonsByArch: Object.freeze({
    x64: "build/Release/ax_native.node",
    arm64: "build/Release/win32-arm64/ax_native.node",
  }),
});
// W17a 起仓内的官方 x64 参照物（CI AX_NATIVE_ORIG 同源）；arm64 官方参照物不入库。
const REPO_OFFICIAL_X64 = path.join(REVERSE_DIR, "baseline", "official-4.2.0-win-x64.node");
const DEFAULT_OUT_ROOT = path.join(REVERSE_DIR, "out", "verify-win-alignment");
const SUMMARY_FILE = "summary.json";
const WIN97_EXPORTS = 97;
const BROKER_METHODS = 23;
const STARTUP_MIN_KEYS = 30; // 交互桌面 §13.8 的 30 个键；Session 0 与 High IL 各有独立目录。
// parity 的目录大小取自工具自身的目录常量（与目录同处维护的单一出处）；只读对照的行数随 UIPI 模式变化。
// 证据门按行首独立重数 MATCH / DIFF / SKIP，再与目录大小对账：少了是有检查项没跑到，多了是目录没跟上。
const parityCatalogSize = (stepId, env = process.env) =>
  stepId === "parity-native" ? READ_ONLY_CATALOG_SIZE[uipiCatalogKey(env)] : FULL_CATALOG_SIZE;
const PARITY_MATRIX_CELLS = 123;
const OUTPUT_CAP_BYTES = 64 * 1024 * 1024;

// 域号取自蓝图 §5.3；域 0 是真机上下文里的静态门禁复核（清单 ①），不计入 9 域。
export const DOMAINS = Object.freeze([
  { id: 0, title: "静态门禁复核（PE --strict --official + 97 导出接口）" },
  { id: 1, title: "截图与复合截图（W12）" },
  { id: 2, title: "UIA 树与读写梯（win97 + parity ×3）" },
  { id: 3, title: "弹窗 / 菜单 Surface 与 54 格宿主矩阵（W14a）" },
  { id: 4, title: "PostMessage 后台投递与防抢焦盾（W14bc）" },
  { id: 5, title: "LL Hook、操作关联与按住键取消（W15）" },
  { id: 6, title: "多格式剪贴板与 ProvidedPaste（W13）" },
  { id: 7, title: "Ghost 覆盖窗像素级验收（W16）" },
  { id: 8, title: "启动态与卸载清理（startup-state --compare + env-cleanup）" },
  { id: 9, title: "Helper 命名管道端到端与 fork 链（broker 23 + e2e-fork）" },
]);

// 这些环境变量会被下层工具当作「隐式入参」读取（官方 / 我方 addon、宿主、覆盖层开关）。验收器一律
// 显式传参，所以派生子进程前先剥离，避免外层 shell 的残留值悄悄改写被测对象
// （W15/W16 真机脚本同样以 set AX_NATIVE_ORIG= / set ZCODE_CUA_CURSOR_OVERLAY= 开场）。
const STRIPPED_ENV = Object.freeze([
  "AX_NATIVE_ORIG",
  "AX_NATIVE_REBUILT",
  "PROBE_ELECTRON",
  "ZCODE_ELECTRON_PATH",
  "ZCODE_CUA_CURSOR_OVERLAY",
  "ZCODE_CUA_HELPER_ADDON",
  "ZCODE_CUA_NATIVE_ADDON",
  "ZCODE_ORIG_HELPER_ENTRY",
  "ZCODE_REBUILT_HELPER_ENTRY",
]);

const HELP = `用法: node verify-win-alignment.mjs [选项]

  --arch=x64|arm64|both        真机段覆盖的架构（缺省 both）
  --live                       在静态段之后追加真机段（仅 Windows 交互桌面）
  --static-only                只跑静态段（与缺省相同；与 --live 互斥）
  --dry-run                    只解析入参与计划并打印，不执行任何检查
  --orig-x64 <path>            官方 x64 ax_native.node（缺省取仓内 baseline）
  --orig-arm64 <path>          官方 arm64 ax_native.node（--live 必填）
  --rebuilt-x64 <path>         待验 x64 产物（缺省 runtime/cua-helper 入库定版）
  --rebuilt-arm64 <path>       待验 arm64 产物（缺省 runtime/cua-helper/build/Release/win32-arm64）
  --electron-x64 <exe>         x64 宿主可执行文件（ELECTRON_RUN_AS_NODE=1）
  --electron-arm64 <exe>       arm64 宿主可执行文件
  --orig-helper-x64 <path>     官方 windows-helper.js（缺省由 --orig-x64 路径推导）
  --orig-helper-arm64 <path>   官方 arm64 windows-helper.js（缺省由 --orig-arm64 路径推导）
  --rebuilt-helper <path>      我方 windows-helper.js（缺省 runtime/cua-helper/dist）
  --out <dir>                  输出目录（缺省 native/reverse/out/verify-win-alignment/<时间戳>/）
  --rounds <n>                 env-cleanup 每轮侧的轮数（缺省 20）
  --step-timeout-minutes <n>   单个步骤的超时（缺省 30；超时结束整棵进程树并判失败）
  --settle-seconds <n>         段间等待残留探针进程退出的上限（缺省 30）
  --no-desktop-reset           关闭段间夹具清理（只结束本次运行新出现的探针 / 记事本 / 设置进程与新开的资源管理器窗口）
  --no-fixtures                不为 win97 拉起夹具窗口（记事本 / 最小化窗口 / 资源管理器窗口）
  --require-full-coverage      掩码、SKIPPED 与夹具等覆盖缺口判失败
  --only <regex>               只跑 id 命中正则的真机步骤
`;

class UsageError extends Error {}

function toPositiveInt(value, flag) {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw new UsageError(`--${flag} 需要正整数，实际为 ${value}`);
  return n;
}

export function parseArgs(argv) {
  const opts = {
    arch: "both",
    live: false,
    staticOnly: false,
    dryRun: false,
    help: false,
    out: undefined,
    rounds: 20,
    stepTimeoutMinutes: 30,
    settleSeconds: 30,
    desktopReset: true,
    fixtures: true,
    requireFullCoverage: false,
    only: undefined,
    rebuiltHelper: undefined,
    orig: {},
    rebuilt: {},
    electron: {},
    origHelper: {},
  };
  const boolFlags = {
    live: () => (opts.live = true),
    "static-only": () => (opts.staticOnly = true),
    "dry-run": () => (opts.dryRun = true),
    "require-full-coverage": () => (opts.requireFullCoverage = true),
    "desktop-reset": () => (opts.desktopReset = true),
    "no-desktop-reset": () => (opts.desktopReset = false),
    fixtures: () => (opts.fixtures = true),
    "no-fixtures": () => (opts.fixtures = false),
  };
  const valueFlags = new Set([
    "arch",
    "out",
    "rounds",
    "step-timeout-minutes",
    "settle-seconds",
    "only",
    "rebuilt-helper",
    "orig-x64",
    "orig-arm64",
    "rebuilt-x64",
    "rebuilt-arm64",
    "electron-x64",
    "electron-arm64",
    "orig-helper-x64",
    "orig-helper-arm64",
  ]);
  const setValue = (flag, value) => {
    const archFlag = /^(orig|rebuilt|electron|orig-helper)-(x64|arm64)$/.exec(flag);
    if (archFlag) {
      // 选项表的键是驼峰（origHelper）：此前直接拿连字符形式的捕获组当键，--orig-helper-x64／--orig-helper-arm64
      // 一传就 TypeError、退出码 2，什么检查都不执行（台账 117 更正二，win 规格 §18.2.2）。
      const key = archFlag[1].replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
      opts[key][archFlag[2]] = path.resolve(value);
      return;
    }
    switch (flag) {
      case "arch":
        if (!["x64", "arm64", "both"].includes(value)) {
          throw new UsageError(`--arch 只接受 x64|arm64|both，实际为 ${value}`);
        }
        opts.arch = value;
        break;
      case "out":
        opts.out = path.resolve(value);
        break;
      case "rebuilt-helper":
        opts.rebuiltHelper = path.resolve(value);
        break;
      case "rounds":
        opts.rounds = toPositiveInt(value, flag);
        break;
      case "step-timeout-minutes":
        opts.stepTimeoutMinutes = toPositiveInt(value, flag);
        break;
      case "settle-seconds":
        opts.settleSeconds = toPositiveInt(value, flag);
        break;
      case "only":
        opts.only = value;
        break;
      default:
        throw new UsageError(`未知参数: --${flag}`);
    }
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      opts.help = true;
      continue;
    }
    if (!arg.startsWith("--")) throw new UsageError(`未知参数: ${arg}`);
    const eq = arg.indexOf("=");
    const flag = arg.slice(2, eq > 0 ? eq : undefined);
    const value = eq > 0 ? arg.slice(eq + 1) : undefined;
    if (value === "") throw new UsageError(`--${flag} 缺少取值`);
    if (eq < 0 && Object.hasOwn(boolFlags, flag)) {
      boolFlags[flag]();
      continue;
    }
    if (valueFlags.has(flag)) {
      if (value !== undefined) {
        setValue(flag, value);
        continue;
      }
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("--")) throw new UsageError(`--${flag} 缺少取值`);
      i += 1;
      setValue(flag, next);
      continue;
    }
    throw new UsageError(`未知参数: ${arg}`);
  }
  if (opts.live && opts.staticOnly) throw new UsageError("--live 与 --static-only 互斥");
  if (opts.only !== undefined) {
    try {
      new RegExp(opts.only);
    } catch (err) {
      throw new UsageError(`--only 不是合法正则: ${err.message}`);
    }
  }
  return opts;
}

export function sha256File(file) {
  return createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

/** 读 PE32+ 的 Machine；非 PE（Mach-O / ELF / 文本）返回 null。 */
export function readPeMachine(file) {
  const bytes = fs.readFileSync(file);
  if (bytes.length < 64 || bytes.toString("ascii", 0, 2) !== "MZ") return null;
  const peOffset = bytes.readUInt32LE(60);
  if (peOffset + 6 > bytes.length || bytes.toString("ascii", peOffset, peOffset + 4) !== "PE\u0000\u0000") {
    return null;
  }
  return bytes.readUInt16LE(peOffset + 4);
}

function formatMachine(machine) {
  return machine === null ? "非 PE" : `0x${machine.toString(16)}`;
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function displayWidth(text) {
  let width = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0);
    const wide =
      (code >= 0x1100 && code <= 0x115f) ||
      (code >= 0x2e80 && code <= 0xa4cf) ||
      (code >= 0xac00 && code <= 0xd7a3) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xff00 && code <= 0xff60) ||
      (code >= 0xffe0 && code <= 0xffe6);
    width += wide ? 2 : 1;
  }
  return width;
}

function pad(text, width) {
  const s = String(text);
  return s + " ".repeat(Math.max(0, width - displayWidth(s)));
}

function readJsonQuiet(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function tailLines(text, count, maxWidth = 220) {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== "");
  return lines
    .slice(-count)
    .map((line) => (line.length > maxWidth ? `${line.slice(0, maxWidth - 1)}…` : line));
}

function log(message) {
  console.log(`[${new Date().toISOString().slice(11, 19)}] ${message}`);
}

// ───────────────────────────── 入参解析 ─────────────────────────────

function toolPath(name) {
  return path.join(TOOLS_DIR, name);
}

function reversePath(...segments) {
  return path.join(REVERSE_DIR, ...segments);
}

/** 与 tools/win-broker-full-e2e.cjs 的 derivedOrigHelper 同一口径：build/Release/ax_native.node 的上两级 dist 下取 entry。 */
function deriveOrigHelper(origAddon) {
  return path.resolve(path.dirname(origAddon), "..", "..", ...RUNTIME_CONTRACT.entry.split("/"));
}

export function resolveInputs(opts, archs) {
  const inputs = {};
  const rebuiltHelper =
    opts.rebuiltHelper ?? path.join(RUNTIME_DIR, ...RUNTIME_CONTRACT.entry.split("/"));
  for (const arch of archs) {
    const rebuiltDefault = path.join(RUNTIME_DIR, ...RUNTIME_CONTRACT.nativeAddonsByArch[arch].split("/"));
    const rebuilt = opts.rebuilt[arch] ?? rebuiltDefault;
    const origDeclared = opts.orig[arch] ?? (arch === "x64" ? REPO_OFFICIAL_X64 : undefined);
    const origHelperDeclared = opts.origHelper[arch] ?? (origDeclared ? deriveOrigHelper(origDeclared) : undefined);
    inputs[arch] = {
      arch,
      rebuilt,
      rebuiltExists: fs.existsSync(rebuilt),
      rebuiltIsRuntimeDefault: path.normalize(rebuilt) === path.normalize(rebuiltDefault),
      origDeclared: origDeclared ?? null,
      orig: origDeclared && fs.existsSync(origDeclared) ? origDeclared : undefined,
      origHelperDeclared: origHelperDeclared ?? null,
      origHelper: origHelperDeclared && fs.existsSync(origHelperDeclared) ? origHelperDeclared : undefined,
      electron: resolveElectronHost(opts.electron[arch]),
      electronExplicit: Boolean(opts.electron[arch]),
      rebuiltHelper,
      rebuiltHelperExists: fs.existsSync(rebuiltHelper),
    };
  }
  return inputs;
}

function describeInputs(inputs, archs) {
  const rows = {};
  for (const arch of archs) {
    const input = inputs[arch];
    const digest = (file) => (file && fs.existsSync(file) ? sha256File(file) : null);
    rows[arch] = {
      rebuilt: input.rebuilt,
      rebuiltIsRuntimeDefault: input.rebuiltIsRuntimeDefault,
      rebuiltSha256: digest(input.rebuilt),
      rebuiltMachine: input.rebuiltExists ? formatMachine(readPeMachine(input.rebuilt)) : null,
      orig: input.orig ?? null,
      origDeclared: input.origDeclared,
      origSha256: digest(input.orig),
      origHelper: input.origHelper ?? null,
      origHelperSha256: digest(input.origHelper),
      origPinned: input.orig ? officialReferenceProblems(arch, { orig: input.orig }) === "" : null,
      origHelperPinned: input.origHelper ? officialReferenceProblems(arch, { origHelper: input.origHelper }) === "" : null,
      electron: input.electron,
      electronExplicit: input.electronExplicit,
      electronMachine: fs.existsSync(input.electron) ? formatMachine(readPeMachine(input.electron)) : null,
      rebuiltHelper: input.rebuiltHelper,
      rebuiltHelperSha256: input.rebuiltHelperExists ? digest(input.rebuiltHelper) : null,
    };
  }
  return rows;
}

// ───────────────────────────── 静态段 ─────────────────────────────

function baseEnv(extra = {}) {
  const env = { ...process.env };
  for (const name of STRIPPED_ENV) delete env[name];
  // 驱动进程本身可能是 Electron-as-node，process.execPath 就是 Electron：静态工具同样需要 node 模式。
  return { ...env, ELECTRON_RUN_AS_NODE: "1", ...extra };
}

function runToolSync(script, args, env) {
  const startedAt = Date.now();
  const res = spawnSync(process.execPath, [script, ...args], {
    cwd: PACKAGE_ROOT,
    env: baseEnv(env),
    encoding: "utf8",
    maxBuffer: OUTPUT_CAP_BYTES,
    windowsHide: true,
  });
  return {
    status: res.status,
    signal: res.signal,
    stdout: res.stdout ?? "",
    stderr: res.stderr ?? "",
    error: res.error ? String(res.error.message) : null,
    durationMs: Date.now() - startedAt,
  };
}

// Electron 的 node 模式对 UNC 主脚本（\\host\share\a.mjs）会静默退出 0：无输出、无报告、退出码 0
// （Win11 24H2 + 官方 4.0.0 宿主实测）。退出码单独不足以判定通过——每个子工具都必须留下证据。
const SILENT_NOOP_HINT = "exit=0 但没有任何输出：宿主对主脚本静默空跑（脚本位于 UNC 共享？请从本地盘副本运行，可用 run-win-privileged-matrix.ps1 -StageFrom 暂存）";

function finishStaticCheck(check, run) {
  check.exitCode = run.status;
  check.durationMs = run.durationMs;
  check.error = run.error;
  check.pass = run.status === 0 && !run.error;
  if (check.pass && `${run.stdout}\n${run.stderr}`.trim() === "") {
    // 修复依据：W17 真机冒烟时探针经 UNC 路径拉起，退出 0 且无任何输出，若只看退出码会被记成 PASS。
    check.pass = false;
    check.detail = SILENT_NOOP_HINT;
  }
  // 已从结构化报告里取到逐项失败原因（PE 门禁的 failures）时不再回显原始 JSON 输出。
  const structured = Array.isArray(check.failures) && check.failures.length > 0;
  check.outputTail = !check.pass && !structured ? tailLines(`${run.stdout}\n${run.stderr}`, 12) : [];
  if (!check.detail) check.detail = lastOutputLine(run);
  return check;
}

function lastOutputLine(run) {
  const lines = `${run.stdout}\n${run.stderr}`.split(/\r?\n/).filter((line) => line.trim() !== "");
  return lines.length > 0 ? lines[lines.length - 1] : "";
}

// 官方参照的钉版核对：addon 与 helper 分别对登记表（packages/zcode-cua/tools/official-reference.mjs）。
// 全部钉版返回空串，否则返回问题清单。
export function officialReferenceProblems(arch, input) {
  const problems = [];
  if (input.orig) {
    const addon = classifyOfficialFile(arch === "x64" ? "winAddonX64" : "winAddonArm64", input.orig);
    if (addon.status !== "pinned") problems.push(addon.problem);
  }
  if (input.origHelper) {
    const helper = classifyOfficialFile("windowsHelper", input.origHelper);
    if (helper.status !== "pinned") problems.push(helper.problem);
  }
  return problems.join("；");
}

function peStrictCheck(arch, input) {
  const check = {
    id: `pe-strict.${arch}`,
    title: `PE --strict（${arch} 定版产物）`,
    kind: "pe",
    arch,
    addon: input.rebuilt,
    pass: false,
    metrics: {},
  };
  if (!input.rebuiltExists) {
    check.detail = `待测产物不存在: ${input.rebuilt}`;
    if (input.rebuiltIsRuntimeDefault) {
      check.hint = "入库定版缺失：W17a 尚未换装，或改用 --rebuilt-* 指向待验的 CI 产物";
    }
    return check;
  }
  const machine = readPeMachine(input.rebuilt);
  if (machine !== PE_MACHINE[arch]) {
    check.detail = `PE Machine ${formatMachine(machine)} 与架构 ${arch} 不符（预期 0x${PE_MACHINE[arch].toString(16)}）`;
    return check;
  }
  // 官方参照必须钉版：给了参照却不是登记的官方 4.2.0 那一份时，对它做逐项比对得出的结论不成立——
  // 直接判失败，不拿它当基准（修复前只把官方件哈希记进报告，不核对）。
  const unpinned = officialReferenceProblems(arch, input);
  if (unpinned) {
    check.detail = `官方参照未钉版：${unpinned}`;
    check.hint = "换回官方 4.2.0 的参照件（--orig-x64 / --orig-arm64 / --orig-helper-*），或去掉参数改用仓内 baseline";
    return check;
  }
  const args = ["--addon", input.rebuilt, "--arch", arch, "--strict", "--json"];
  if (input.orig) args.push("--official", input.orig);
  check.command = [process.execPath, toolPath("check-win-pe-baseline.mjs"), ...args];
  const run = runToolSync(toolPath("check-win-pe-baseline.mjs"), args);
  let report = null;
  try {
    report = JSON.parse(run.stdout);
  } catch {
    report = null;
  }
  if (report && Array.isArray(report.checks)) {
    const failed = report.checks.filter((c) => !c.pass);
    check.metrics = {
      passed: report.checks.length - failed.length,
      total: report.checks.length,
      regularDllCount: report.regularDllCount,
      workerCount: report.workerCount,
      expectsCount: report.expectsCount,
      withOfficial: Boolean(input.orig),
    };
    check.detail = `${report.checks.length - failed.length}/${report.checks.length} checks（DLL ${report.regularDllCount} / Worker ${report.workerCount} / expects ${report.expectsCount}${input.orig ? " / 对照官方" : ""}）`;
    check.failures = failed.map((c) => `${c.id}: ${c.detail}`);
  } else {
    // --json 模式下 PE 门禁一定产出结构化报告：退出 0 却解析不出报告同样按静默空跑处理，不能记成通过。
    check.detail =
      run.status === 0 && !run.error
        ? `PE 门禁未产出可解析的报告（${SILENT_NOOP_HINT}）`
        : "PE 门禁未产出可解析的报告";
    check.outputTail = tailLines(`${run.stdout}\n${run.stderr}`, 12);
  }
  check.exitCode = run.status;
  check.durationMs = run.durationMs;
  check.error = run.error;
  check.pass = run.status === 0 && !run.error && report?.checks?.length > 0 && (check.failures ?? []).length === 0;
  return check;
}

export function evaluateRuntimeContract(pkg) {
  const items = [];
  const check = (ok, text) => items.push({ ok: Boolean(ok), text });
  const runtime = pkg?.droraCuaRuntime;
  const windows = runtime?.windows;
  const byArch = windows?.nativeAddonsByArch;
  check(runtime?.schema === RUNTIME_CONTRACT.schema, `droraCuaRuntime.schema === ${RUNTIME_CONTRACT.schema}（实际 ${JSON.stringify(runtime?.schema)}）`);
  check(windows?.entry === RUNTIME_CONTRACT.entry, `windows.entry === "${RUNTIME_CONTRACT.entry}"（实际 ${JSON.stringify(windows?.entry)}）`);
  check(
    windows?.nativeAddon === RUNTIME_CONTRACT.nativeAddon,
    `windows.nativeAddon === "${RUNTIME_CONTRACT.nativeAddon}"（实际 ${JSON.stringify(windows?.nativeAddon)}）`,
  );
  const extraKeys = Object.keys(windows ?? {}).filter((key) => !["entry", "nativeAddon", "nativeAddonsByArch"].includes(key));
  check(extraKeys.length === 0, `windows 无未知键（${extraKeys.join(", ") || "无"}）`);
  const extraArches = Object.keys(byArch ?? {}).filter((key) => !ARCHS.includes(key));
  check(extraArches.length === 0, `nativeAddonsByArch 无未知架构键（${extraArches.join(", ") || "无"}）`);
  for (const arch of ARCHS) {
    const expected = RUNTIME_CONTRACT.nativeAddonsByArch[arch];
    check(byArch?.[arch] === expected, `nativeAddonsByArch.${arch} === "${expected}"（实际 ${JSON.stringify(byArch?.[arch])}）`);
  }
  for (const arch of ARCHS) {
    const rel = RUNTIME_CONTRACT.nativeAddonsByArch[arch];
    const file = path.join(RUNTIME_DIR, ...rel.split("/"));
    if (!fs.existsSync(file)) {
      check(false, `${arch} 定版产物存在: ${rel}`);
      continue;
    }
    const machine = readPeMachine(file);
    check(machine === PE_MACHINE[arch], `${arch} 定版产物 PE Machine === 0x${PE_MACHINE[arch].toString(16)}（实际 ${formatMachine(machine)}）`);
  }
  const entryFile = path.join(RUNTIME_DIR, ...RUNTIME_CONTRACT.entry.split("/"));
  check(fs.existsSync(entryFile), `entry 存在: ${RUNTIME_CONTRACT.entry}`);
  return { pass: items.every((item) => item.ok), items };
}

export function evaluateRuntimeManifest(manifest, pkg) {
  const items = [];
  const check = (ok, text) => items.push({ ok: Boolean(ok), text });
  const contract = pkg?.droraCuaRuntime?.windows;
  check(manifest !== null, "runtime-manifest.json 可解析");
  if (!manifest || typeof manifest !== "object") return { pass: false, items };
  check(manifest.platform === "win32", `platform === "win32"（实际 ${JSON.stringify(manifest.platform)}）`);
  // 仓内清单是「默认 x64 开发态清单」（蓝图 §4.2），打包期按目标架构重新生成。
  check(manifest.arch === "x64", `arch === "x64"（仓内为默认 x64 开发态清单；实际 ${JSON.stringify(manifest.arch)}）`);
  check(manifest.entry === contract?.entry, `entry 与契约一致（${JSON.stringify(manifest.entry)} / ${JSON.stringify(contract?.entry)}）`);
  check(manifest.addon === contract?.nativeAddon, `addon 与契约 nativeAddon 一致（${JSON.stringify(manifest.addon)} / ${JSON.stringify(contract?.nativeAddon)}）`);
  const digestOf = (rel) => {
    const file = path.join(RUNTIME_DIR, ...String(rel).split("/"));
    return fs.existsSync(file) ? sha256File(file) : null;
  };
  const isSha256 = (value) => typeof value === "string" && /^[0-9a-f]{64}$/u.test(value);
  for (const key of ["entry", "addon"]) {
    const declared = manifest.sha256?.[key];
    const actual = digestOf(manifest[key]);
    check(
      isSha256(declared) && actual !== null && declared === actual,
      `sha256.${key} 与磁盘 ${manifest[key]} 一致（声明 ${String(declared).slice(0, 16)}… / 实际 ${actual === null ? "文件不存在" : `${actual.slice(0, 16)}…`}）`,
    );
  }
  return { pass: items.every((item) => item.ok), items };
}

function contractStaticCheck(pkg) {
  const check = { id: "runtime-contract", title: "runtime/cua-helper 物理包含契约", kind: "contract" };
  if (!pkg) {
    return { ...check, pass: false, detail: "无法解析 runtime/cua-helper/package.json", items: [] };
  }
  const result = evaluateRuntimeContract(pkg);
  const failed = result.items.filter((item) => !item.ok).length;
  return { ...check, ...result, detail: result.pass ? "契约与双架构产物落位一致" : `${failed}/${result.items.length} 项不一致` };
}

function manifestStaticCheck(pkg) {
  const check = { id: "runtime-manifest-hashes", title: "runtime-manifest.json 哈希一致", kind: "manifest" };
  const manifest = readJsonQuiet(path.join(RUNTIME_DIR, "runtime-manifest.json"));
  const result = evaluateRuntimeManifest(manifest, pkg);
  const failed = result.items.filter((item) => !item.ok).length;
  return {
    ...check,
    ...result,
    detail: result.pass ? "entry / addon 哈希与磁盘一致" : `${failed}/${result.items.length} 项不一致`,
  };
}

export function runStaticChecks(inputs, archs) {
  const checks = [];
  for (const arch of archs) checks.push(peStrictCheck(arch, inputs[arch]));
  const pkg = readJsonQuiet(path.join(RUNTIME_DIR, "package.json"));
  checks.push(contractStaticCheck(pkg));
  checks.push(manifestStaticCheck(pkg));
  const palette = { id: "ghost-palette-header", title: "Ghost 调色板常量头与单一事实源一致", kind: "tool", command: [process.execPath, reversePath("tools", "gen-ghost-palette-header.mjs"), "--check"] };
  checks.push(finishStaticCheck({ ...palette, detail: "" }, runToolSync(reversePath("tools", "gen-ghost-palette-header.mjs"), ["--check"])));
  const catalog = { id: "win97-catalog", title: `win97 导出清单与 ax-native-expected-win.txt 一致（${WIN97_EXPORTS} 导出）`, kind: "tool", command: [process.execPath, reversePath("probe-matrix-win97.mjs"), "--check-catalog"] };
  checks.push(finishStaticCheck({ ...catalog, detail: "" }, runToolSync(reversePath("probe-matrix-win97.mjs"), ["--check-catalog"])));
  return checks;
}

// ───────────────────────────── 真机段基础设施（仅 Windows） ─────────────────────────────

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function killTree(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return;
  if (process.platform === "win32") {
    // /T 连同子进程一起结束：探针会在自己的宿主下再拉隔离宿主，只杀父进程会留下孤儿。
    spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true, timeout: 15000 });
    return;
  }
  try {
    process.kill(pid, "SIGKILL");
  } catch {
    // 进程已退出
  }
}

/** 跑一段 PowerShell 并返回 stdout：脚本以 UTF-16LE Base64 经 -EncodedCommand 传入，不经命令行引号转义。 */
function runPowerShell(script, env = {}, timeoutMs = 120000) {
  const encoded = Buffer.from(script, "utf16le").toString("base64");
  const res = spawnSync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded],
    { env: baseEnv(env), encoding: "utf8", timeout: timeoutMs, windowsHide: true, maxBuffer: OUTPUT_CAP_BYTES },
  );
  const stdout = (res.stdout ?? "").replace(/^\uFEFF/u, "").trim();
  if (res.status !== 0 || res.error) {
    const reason = res.error ? res.error.message : `exit=${res.status}`;
    throw new Error(`PowerShell 辅助脚本失败（${reason}）: ${tailLines(res.stderr ?? "", 6).join(" | ")}`);
  }
  return stdout;
}

/**
 * 桌面夹具辅助（可见顶层窗口枚举 / 等待夹具就绪 / 记事本采样点遮挡校验与提升 / 关闭指定窗口）。
 * 测量仪器不依赖被测 addon：窗口事实直接走 user32 P/Invoke，与 W11/W14 真机脚本的 desktop-state /
 * close-explorer 同口径，区别是这里只处理「传入的窗口句柄」或「基线之外新出现的窗口」，不整体关闭资源管理器窗口。
 */
const DESKTOP_PS = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'
$sig = @'
public struct RECT { public int L; public int T; public int R; public int B; }
public struct POINT { public int X; public int Y; }
[DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
[DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
[DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
[DllImport("user32.dll")] public static extern bool PostMessageW(IntPtr h, uint msg, IntPtr w, IntPtr l);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassNameW(IntPtr h, System.Text.StringBuilder sb, int n);
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
[DllImport("user32.dll")] public static extern IntPtr GetWindowLongPtrW(IntPtr h, int idx);
[DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int s);
[DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int a, out RECT v, int s);
[DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT p);
[DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint flags);
[DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowTextW(IntPtr h, System.Text.StringBuilder sb, int n);
public delegate bool EnumProc(IntPtr h, IntPtr l);
'@
Add-Type -Namespace DroraWinVerify -Name U -MemberDefinition $sig
Add-Type -Namespace DroraWinVerify -Name Dpi -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();'
# 窗口矩形必须用物理像素采样（与 Per-Monitor V2 的被测 addon 同口径）：200% 缩放下不感知 DPI 的进程会拿到虚拟化的逻辑坐标
[void][DroraWinVerify.Dpi]::SetProcessDPIAware()
$script:all = New-Object System.Collections.ArrayList
$cb = [DroraWinVerify.U+EnumProc] {
  param([IntPtr]$h, [IntPtr]$l)
  if ([DroraWinVerify.U]::IsWindowVisible($h)) {
    $sb = New-Object System.Text.StringBuilder 256
    [void][DroraWinVerify.U]::GetClassNameW($h, $sb, 256)
    [uint32]$ownerPid = 0
    [void][DroraWinVerify.U]::GetWindowThreadProcessId($h, [ref]$ownerPid)
    $r = New-Object DroraWinVerify.U+RECT
    [void][DroraWinVerify.U]::GetWindowRect($h, [ref]$r)
    $cloaked = 0
    [void][DroraWinVerify.U]::DwmGetWindowAttribute($h, 14, [ref]$cloaked, 4)
    [void]$script:all.Add([pscustomobject]@{
      h = $h.ToInt64(); pid = [int64]$ownerPid; cls = $sb.ToString(); iconic = [bool][DroraWinVerify.U]::IsIconic($h)
      x = $r.L; y = $r.T; w = ($r.R - $r.L); hh = ($r.B - $r.T); ex = [DroraWinVerify.U]::GetWindowLongPtrW($h, -20).ToInt64(); cloaked = $cloaked
    })
  }
  return $true
}
function Get-VisibleWindows {
  $script:all.Clear()
  [void][DroraWinVerify.U]::EnumWindows($cb, [IntPtr]::Zero)
  $script:all
}
function Get-NotepadPids {
  @(($env:DRORA_WINVERIFY_NOTEPAD_PIDS -split ',') | Where-Object { $_ -ne '' } | ForEach-Object { [int64]$_ })
}
$op = $env:DRORA_WINVERIFY_OP
if ($op -eq 'close') {
  $closed = 0
  $requested = 0
  foreach ($raw in ($env:DRORA_WINVERIFY_HWNDS -split ',')) {
    if ($raw -eq '') { continue }
    $requested++
    $h = [IntPtr][int64]$raw
    if ([DroraWinVerify.U]::IsWindowVisible($h) -and [DroraWinVerify.U]::PostMessageW($h, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero)) { $closed++ }
  }
  ConvertTo-Json -Compress -InputObject @{ op = 'close'; requested = $requested; closed = $closed }
  exit 0
}
if ($op -eq 'wait') {
  $baseline = @(($env:DRORA_WINVERIFY_BASELINE -split ',') | Where-Object { $_ -ne '' } | ForEach-Object { [int64]$_ })
  $notepadPids = Get-NotepadPids
  $deadline = (Get-Date).AddSeconds(25)
  $explorer = @(); $iconic = @(); $notepad = @()
  do {
    $wins = @(Get-VisibleWindows)
    $explorer = @($wins | Where-Object { $_.cls -eq 'CabinetWClass' -and -not ($baseline -contains $_.h) })
    $iconic = @($wins | Where-Object { $_.iconic })
    $notepad = @($wins | Where-Object { $notepadPids -contains $_.pid })
    # 记事本在资源管理器窗口与最小化窗口就绪之后才拉起（保证它叠在最上层）：未给记事本 pid 时只等前两样
    $notepadReady = ($notepadPids.Count -eq 0) -or ($notepad.Count -gt 0)
    if ($explorer.Count -gt 0 -and $iconic.Count -gt 0 -and $notepadReady) { break }
    Start-Sleep -Milliseconds 700
  } while ((Get-Date) -lt $deadline)
  ConvertTo-Json -Compress -InputObject @{ op = 'wait'; explorer = $explorer.Count; iconic = $iconic.Count; notepad = $notepad.Count }
  exit 0
}
if ($op -eq 'fgsettle') {
  # 前台稳定门（夹具就位前的确定性前置）：资源管理器窗口出现后还会在完成首帧导航时自我激活一次，若这次激活
  # 发生在记事本出现之后，就会把记事本压在下面（W17 第 2 轮终验实证：遮挡者就是夹具资源管理器窗口且为前台）。
  # 这里等到前台窗口连续稳定 >= 1200ms（上限 10000ms）才放行，让这次激活先发生完。
  $need = 1200; $max = 10000
  $t0 = Get-Date; $since = $t0; $last = [IntPtr]::Zero; $changes = 0
  do {
    $fg = [DroraWinVerify.U]::GetForegroundWindow()
    if ($fg -ne $last) { $changes++; $last = $fg; $since = Get-Date }
    $elapsed = ((Get-Date) - $t0).TotalMilliseconds
    $stable = ((Get-Date) - $since).TotalMilliseconds
    if ($elapsed -ge $need -and $stable -ge $need) { break }
    Start-Sleep -Milliseconds 250
  } while ($elapsed -lt $max)
  $sb = New-Object System.Text.StringBuilder 256
  [void][DroraWinVerify.U]::GetClassNameW($last, $sb, 256)
  [uint32]$fgPid = 0
  [void][DroraWinVerify.U]::GetWindowThreadProcessId($last, [ref]$fgPid)
  ConvertTo-Json -Compress -InputObject @{
    op = 'fgsettle'; changes = $changes; waitedMs = [int]((Get-Date) - $t0).TotalMilliseconds; stableMs = [int]$stable
    fgH = $last.ToInt64(); fgPid = [int64]$fgPid; fgCls = $sb.ToString(); settled = ($stable -ge $need)
  }
  exit 0
}
if ($op -eq 'topcheck') {
  # 记事本采样点遮挡校验（夹具就位后的确定性前置）。probe-matrix-win97 的 realWindowCenter 取记事本窗口
  # 「水平中点 / 竖向 62%」处，该点最上层的根窗口必须是记事本自己。
  # 修复（W17 第 2 轮终验）：原先用 HWND_TOP 提升，且只提示不拦截。实测记事本由非前台进程拉起时未必被激活，
  # 资源管理器窗口在前台；非前台进程的不激活 HWND_TOP 无法把别的窗口提到前台窗口之上（3 次提升全部无效）。
  # 改为 HWND_TOPMOST -> HWND_NOTOPMOST 往返：先入顶置带（不受前台权限限制），再降回非顶置带最上层；全程不激活、
  # 不挪窗口、不改变最终顶置属性。每次置顶后隔 800ms 复核一次采样点属主（捕获刚发生的再遮挡），最多 4 轮。
  # 仍未置顶时输出遮挡者栈（Z 序在采样点之上、矩形覆盖采样点的可见顶层窗），供报告显式标出并计入覆盖缺口。
  $notepadPids = Get-NotepadPids
  $script:occFixtureExplorer = @(($env:DRORA_WINVERIFY_FIXTURE_EXPLORER -split ',') | Where-Object { $_ -ne '' } | ForEach-Object { [int64]$_ })
  $noMove = 0x0013
  $script:occ = New-Object System.Collections.ArrayList
  $occCb = [DroraWinVerify.U+EnumProc] {
    param([IntPtr]$h, [IntPtr]$l)
    if ($h.ToInt64() -eq $script:occTarget) { return $false }
    if ([DroraWinVerify.U]::IsWindowVisible($h)) {
      $r = New-Object DroraWinVerify.U+RECT
      [void][DroraWinVerify.U]::GetWindowRect($h, [ref]$r)
      if ($r.L -le $script:occPoint.X -and $script:occPoint.X -lt $r.R -and $r.T -le $script:occPoint.Y -and $script:occPoint.Y -lt $r.B) {
        $sb = New-Object System.Text.StringBuilder 256
        [void][DroraWinVerify.U]::GetClassNameW($h, $sb, 256)
        $tb = New-Object System.Text.StringBuilder 256
        [void][DroraWinVerify.U]::GetWindowTextW($h, $tb, 256)
        [uint32]$wpid = 0
        [void][DroraWinVerify.U]::GetWindowThreadProcessId($h, [ref]$wpid)
        $ex = [DroraWinVerify.U]::GetWindowLongPtrW($h, -20).ToInt64()
        [void]$script:occ.Add(@{
          h = $h.ToInt64(); pid = [int64]$wpid; cls = $sb.ToString(); title = $tb.ToString()
          rect = @($r.L, $r.T, ($r.R - $r.L), ($r.B - $r.T)); topmost = [bool]($ex -band 0x8); toolwindow = [bool]($ex -band 0x80)
          fixtureExplorer = ($script:occFixtureExplorer -contains $h.ToInt64())
        })
        if ($script:occ.Count -ge 6) { return $false }
      }
    }
    return $true
  }
  function Read-TopState {
    $wins = @(Get-VisibleWindows)
    $cand = @($wins | Where-Object {
      ($notepadPids -contains $_.pid) -and -not $_.iconic -and $_.cloaked -eq 0 -and ($_.ex -band 0x80) -eq 0 -and $_.w -gt 200
    } | Sort-Object -Property { $_.w * $_.hh } -Descending)
    if ($cand.Count -eq 0) { return $null }
    $np = $cand[0]
    $pt = New-Object DroraWinVerify.U+POINT
    $pt.X = [int][math]::Round($np.x + $np.w * 0.5)
    $pt.Y = [int][math]::Round($np.y + $np.hh * 0.62)
    $root = [DroraWinVerify.U]::GetAncestor([DroraWinVerify.U]::WindowFromPoint($pt), 2)
    $sb = New-Object System.Text.StringBuilder 256
    [void][DroraWinVerify.U]::GetClassNameW($root, $sb, 256)
    [uint32]$topPid = 0
    [void][DroraWinVerify.U]::GetWindowThreadProcessId($root, [ref]$topPid)
    return @{
      op = 'topcheck'; notepad = $cand.Count; notepadH = $np.h; pid = $np.pid; rect = @($np.x, $np.y, $np.w, $np.hh)
      point = @($pt.X, $pt.Y); topH = $root.ToInt64(); topPid = [int64]$topPid; topCls = $sb.ToString()
      onTop = ($root -eq [IntPtr][int64]$np.h)
    }
  }
  $result = $null
  $raised = 0
  $method = 'none'
  $recheckLost = 0
  for ($attempt = 0; $attempt -lt 4; $attempt++) {
    $result = Read-TopState
    if ($null -eq $result) { $result = @{ op = 'topcheck'; notepad = 0; onTop = $false; reason = 'no-notepad-window' }; break }
    if (-not $result.onTop) {
      $npH = [IntPtr][int64]$result.notepadH
      [void][DroraWinVerify.U]::SetWindowPos($npH, [IntPtr](-1), 0, 0, 0, 0, $noMove)
      [void][DroraWinVerify.U]::SetWindowPos($npH, [IntPtr](-2), 0, 0, 0, 0, $noMove)
      $raised++
      $method = 'topmost-roundtrip'
      Start-Sleep -Milliseconds 400
      $result = Read-TopState
      if ($null -eq $result) { break }
    }
    if ($result.onTop) {
      # 复核：隔 800ms 再读一次采样点属主，捕获置顶之后立刻发生的再遮挡
      Start-Sleep -Milliseconds 800
      $again = Read-TopState
      if ($null -eq $again) { $result = $again; break }
      if ($again.onTop) { $result = $again; break }
      $recheckLost++
      $result = $again
    }
  }
  if ($null -eq $result) { $result = @{ op = 'topcheck'; notepad = 0; onTop = $false; reason = 'no-notepad-window' } }
  $result['raised'] = $raised
  $result['method'] = $method
  $result['recheckLost'] = $recheckLost
  $result['occluders'] = @()
  if (-not $result.onTop -and $result.notepad -gt 0) {
    $script:occTarget = [int64]$result.notepadH
    $script:occPoint = New-Object DroraWinVerify.U+POINT
    $script:occPoint.X = [int]$result.point[0]
    $script:occPoint.Y = [int]$result.point[1]
    $script:occ.Clear()
    [void][DroraWinVerify.U]::EnumWindows($occCb, [IntPtr]::Zero)
    $result['occluders'] = @($script:occ)
  }
  $fg = [DroraWinVerify.U]::GetForegroundWindow()
  $sb = New-Object System.Text.StringBuilder 256
  [void][DroraWinVerify.U]::GetClassNameW($fg, $sb, 256)
  [uint32]$fgPid = 0
  [void][DroraWinVerify.U]::GetWindowThreadProcessId($fg, [ref]$fgPid)
  $result['foreground'] = @{ h = $fg.ToInt64(); pid = [int64]$fgPid; cls = $sb.ToString() }
  # -Depth 6：occluders 是「数组 → 哈希表 → rect 数组」三层嵌套；Windows PowerShell 5.1 的 ConvertTo-Json 缺省深度为 2，
  # 第三层的 rect 会被序列化成类型名字符串（实测 "1 2 3 4"），验收器侧拿不到矩形。
  ConvertTo-Json -Compress -Depth 6 -InputObject $result
  exit 0
}
$visible = @(Get-VisibleWindows)
ConvertTo-Json -Compress -InputObject @($visible | ForEach-Object { @{ h = $_.h; pid = $_.pid; cls = $_.cls; iconic = $_.iconic } })
`;

function desktopQuery(op, env = {}) {
  return JSON.parse(runPowerShell(DESKTOP_PS, { DRORA_WINVERIFY_OP: op, ...env }));
}

function listWindows() {
  return desktopQuery("list");
}

function closeExplorerWindows(hwnds) {
  if (hwnds.length === 0) return { requested: 0, closed: 0 };
  return desktopQuery("close", { DRORA_WINVERIFY_HWNDS: hwnds.join(",") });
}

function listProcesses() {
  // created = 进程创建时间（FileTimeUtc 字符串）：pid 会被系统复用，仅凭 pid 判断「是不是运行前就在的进程」
  // 有误杀风险，所以基线与清理一律按 (pid, 创建时间) 配对。
  const out = runPowerShell(`
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'
$p = @(Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, Name, CommandLine, CreationDate)
ConvertTo-Json -Compress -InputObject @($p | ForEach-Object { @{ pid = [int64]$_.ProcessId; ppid = [int64]$_.ParentProcessId; name = [string]$_.Name; cmd = [string]$_.CommandLine; created = [string]$(if ($_.CreationDate) { $_.CreationDate.ToFileTimeUtc() } else { '0' }) } })
`);
  return JSON.parse(out);
}

function querySessionId() {
  return runPowerShell("[Console]::Out.Write([string](Get-Process -Id $PID).SessionId)");
}

export function checkDesktopSession(read = querySessionId) {
  try {
    const text = read();
    const sessionId = Number(text);
    if (!/^\d+$/u.test(text) || !Number.isSafeInteger(sessionId)) throw new Error("未返回有效整数");
    const problem = sessionId === 0
      ? "当前处于 Session 0（无交互桌面）：真机段需要交互会话；Session 0 的启动态对照由 run-win-privileged-matrix.ps1 负责"
      : null;
    return { sessionId, problem };
  } catch (err) {
    return { sessionId: null, problem: `无法确认交互桌面会话号（${err.message}）` };
  }
}

/** 驱动进程自身及其全部祖先：它们的命令行同样含本工具路径，绝不能被 settle 结束。 */
function selfAndAncestors(processes) {
  const byPid = new Map(processes.map((proc) => [proc.pid, proc]));
  const excluded = new Set();
  let pid = process.pid;
  while (Number.isInteger(pid) && pid > 0 && !excluded.has(pid)) {
    excluded.add(pid);
    pid = byPid.get(pid)?.ppid;
  }
  return excluded;
}

/**
 * 命令行点名了「本验收器会拉起的探针 / 驱动脚本」的进程。匹配范围精确到脚本路径：只认
 * native/reverse（及其 parity/）下的 *.mjs 与 tools/ 下的 4 个入口，不按进程名匹配——
 * 同名的 ZCode.exe 可能是机器上真实运行的官方应用，按映像名清理会误杀。
 */
export function probeProcessMatchers(packageRoot) {
  const norm = (value) => escapeRegExp(value.replaceAll("\\", "/").toLowerCase());
  const root = norm(packageRoot);
  return [
    new RegExp(`${root}/native/reverse/(?:parity/)?[a-z0-9_.-]+\\.mjs(?:\\s|")`),
    new RegExp(`${root}/tools/(?:win-broker-full-e2e\\.cjs|e2e-fork-win\\.cjs|check-ax-native-interface\\.mjs|check-win-pe-baseline\\.mjs)(?:\\s|")`),
  ];
}

function listProbeProcesses(ctx) {
  const processes = listProcesses();
  const excluded = selfAndAncestors(processes);
  return processes.filter((proc) => {
    if (excluded.has(proc.pid) || typeof proc.cmd !== "string" || proc.cmd === "") return false;
    const cmd = proc.cmd.replaceAll("\\", "/").toLowerCase();
    return ctx.matchers.some((re) => re.test(cmd));
  });
}

/** 段间 settle：等残留探针进程自然退出；超时仍存活的（都是本工具拉起的隔离宿主）结束整棵进程树。 */
async function settle(ctx) {
  const deadline = Date.now() + ctx.settleMs;
  let live = listProbeProcesses(ctx);
  while (live.length > 0 && Date.now() < deadline) {
    await sleep(1000);
    live = listProbeProcesses(ctx);
  }
  if (live.length === 0) return [];
  for (const proc of live) killTree(proc.pid);
  await sleep(1500);
  const remaining = listProbeProcesses(ctx);
  if (remaining.length > 0) {
    throw new Error(
      `段间 settle 失败：结束后仍有 ${remaining.length} 个本验收器的探针进程存活（${remaining
        .map((proc) => `${proc.name}:${proc.pid}`)
        .join(", ")}）`,
    );
  }
  return live.map((proc) => `结束残留进程 ${proc.name}:${proc.pid}`);
}

// 探针自建且以映像名结束的共享夹具。清理只针对本次运行开始之后新出现的进程，运行前已开着的不动。
const RESET_IMAGES = new Set(["notepad.exe", "systemsettings.exe", "werfault.exe"]);

/** 段间桌面复位：先收夹具，再关掉本次运行新开的资源管理器窗口，结束新出现的记事本 / 设置 / WerFault。 */
function desktopReset(ctx) {
  const actions = fixturesDown(ctx);
  const processes = listProcesses();
  for (const proc of processes) {
    if (!RESET_IMAGES.has(proc.name.toLowerCase())) continue;
    // 运行前就存在的进程（pid 与创建时间都与基线相同）不动。
    if (ctx.baselinePids.get(proc.pid) === proc.created) continue;
    killTree(proc.pid);
    actions.push(`结束夹具进程 ${proc.name}:${proc.pid}`);
  }
  const newExplorerWindows = listWindows().filter(
    (win) => win.cls === "CabinetWClass" && !ctx.baselineExplorerHwnds.has(win.h),
  );
  const closed = closeExplorerWindows(newExplorerWindows.map((win) => win.h));
  if (closed.requested > 0) actions.push(`关闭资源管理器窗口 ${closed.closed}/${closed.requested}`);
  return actions;
}

/**
 * win97 夹具：记事本（前台 / notepadWindow）、最小化的 PowerShell 窗口（minimizedWindow）、
 * 资源管理器窗口（explorerWindow 与采样点）。W14 真机实证（win97 97/97 全部有真实结果）就是
 * 这组夹具；缺夹具时 win97 的 {$dyn} 用例两侧同跳过记 SKIPPED，拿不到「97/97 MATCH」。
 */
async function fixturesUp(ctx) {
  // 返回 { actions, diagnostic }：actions 进「段前处理」日志，diagnostic 在采样点仍被遮挡时为结构化诊断（否则 null）。
  if (ctx.fixtures.pids.size > 0) return { actions: [], diagnostic: null };
  const explorerWindowsBefore = new Set(
    listWindows()
      .filter((win) => win.cls === "CabinetWClass")
      .map((win) => win.h),
  );
  const systemRoot = process.env.SystemRoot || "C:\\Windows";
  // 修复（W17 终验第 1 轮根因）：原先按「记事本 → 最小化窗口 → 资源管理器」的顺序拉起，最后出现的资源管理器
  // 窗口叠在记事本之上并成为前台窗口（r1 x64 报告里 captureApp[foreground-pid] 的 app 即
  // "Windows - File Explorer"、active=true）。probe-matrix-win97 的 realWindowCenter 取的是记事本窗口内的点，
  // 被盖住后 elementAtPoint 命中的是资源管理器的元素（r4 报告：role=Button title="Close" /
  // role=Edit title="Name"），W14 的 setFocused / performAction / setValue 全都作用在别人的窗口上——先跑的一侧
  // 改变了资源管理器的界面状态，后跑的一侧拿到不同结果，形成与被测 addon 无关的假 DIFF。
  // 改为：资源管理器窗口与最小化窗口先就绪，记事本最后拉起（叠在最上层），再核实记事本采样点未被遮挡。
  // explorer.exe <目录> 通常把窗口交给已在运行的 shell 进程后立即退出：不记它的 pid（退出后 pid 可能被
  // 复用），窗口靠下面记下的句柄用 WM_CLOSE 关闭。
  const explorer = spawn(path.join(systemRoot, "explorer.exe"), [systemRoot], { detached: true, stdio: "ignore", windowsHide: false });
  explorer.unref();
  const minimizedPid = Number(
    runPowerShell(
      `$ErrorActionPreference = 'Stop'
$p = Start-Process -FilePath powershell.exe -ArgumentList @('-NoProfile','-NonInteractive','-Command','Start-Sleep -Seconds 3600') -WindowStyle Minimized -PassThru
[Console]::Out.Write([string]$p.Id)`,
    ),
  );
  desktopQuery("wait", {
    DRORA_WINVERIFY_BASELINE: [...explorerWindowsBefore].join(","),
    DRORA_WINVERIFY_NOTEPAD_PIDS: "",
  });
  // 前台稳定门（W17 第 2 轮终验）：原先固定等 1.5s。资源管理器窗口完成首帧导航时会自我激活一次，机器忙时这次激活
  // 可能晚于记事本出现，把它压在下面。改为等前台窗口连续稳定 >= 1.2s（上限 10s）再拉记事本。
  const fg = desktopQuery("fgsettle");
  const notepad = spawn(path.join(systemRoot, "notepad.exe"), [], { detached: true, stdio: "ignore", windowsHide: false });
  notepad.unref();
  await sleep(1500);
  // Win11 记事本经应用执行别名启动，窗口归属进程可能不是 spawn 返回的 pid：按「基线之外新出现的 notepad.exe」收齐。
  const processes = listProcesses();
  const processNames = new Map(processes.map((proc) => [proc.pid, proc.name]));
  const isBaseline = (proc) => ctx.baselinePids.get(proc.pid) === proc.created;
  const notepadPids = [];
  for (const proc of processes) {
    const isFixture =
      (proc.name.toLowerCase() === "notepad.exe" && !isBaseline(proc)) || proc.pid === minimizedPid;
    if (!isFixture) continue;
    ctx.fixtures.pids.set(proc.pid, proc.created);
    if (proc.name.toLowerCase() === "notepad.exe") notepadPids.push(proc.pid);
  }
  const notepadPidList = [...new Set([...notepadPids, notepad.pid].filter(Boolean))];
  const waited = desktopQuery("wait", {
    DRORA_WINVERIFY_BASELINE: [...explorerWindowsBefore].join(","),
    DRORA_WINVERIFY_NOTEPAD_PIDS: notepadPidList.join(","),
  });
  ctx.fixtures.explorerHwnds = listWindows()
    .filter((win) => win.cls === "CabinetWClass" && !explorerWindowsBefore.has(win.h))
    .map((win) => win.h);
  // 遮挡校验 + 确定性置顶（topcheck 内：TOPMOST→NOTOPMOST 往返，最多 4 轮，每轮置顶后 800ms 复核）。
  const top = desktopQuery("topcheck", {
    DRORA_WINVERIFY_NOTEPAD_PIDS: notepadPidList.join(","),
    DRORA_WINVERIFY_FIXTURE_EXPLORER: ctx.fixtures.explorerHwnds.join(","),
  });
  ctx.fixtures.last = { ...waited, ...top, fgSettle: fg };
  const actions = [];
  const notepadMissing = top.reason === "no-notepad-window" || waited.notepad === 0;
  if (waited.explorer === 0 || waited.iconic === 0) {
    actions.push(
      `⚠ 夹具未全部就绪（资源管理器窗口 ${waited.explorer} / 最小化窗口 ${waited.iconic}），读这两项桌面事实的用例将记 SKIPPED，经用例级口径计入覆盖缺口`,
    );
  }
  if (!fg.settled) {
    actions.push(`⚠ 前台窗口在 ${fg.waitedMs}ms 内持续变化（${fg.changes} 次切换），未等到稳定就拉起了记事本`);
  }
  const describeWindow = (win) =>
    `${win.cls}${win.pid ? `（pid ${win.pid}${processNames.get(win.pid) ? `，${processNames.get(win.pid)}` : ""}）` : ""}`;
  let diagnostic = null;
  if (notepadMissing) {
    // 修复（W17 补验复核第 2 条）：原先这里只写一句「依赖记事本的用例将记 SKIPPED 并计入覆盖缺口」，既没有留下诊断，
    // 也不符合探针当时的行为——realWindowCenter 会回退到资源管理器 / 普通窗口，10 条 W14 真实记事本元素用例在别人的
    // 窗口上执行并记 MATCH，夹具诊断为 null、没有缺口。现在：记结构化诊断（coverageGaps 对读采样点的步骤计 fixture_missing），
    // 文案与探针行为一致（采样点只取记事本，缺窗即跳过、不记 MATCH、不回退）。
    diagnostic = {
      missing: "notepad",
      reason: top.reason === "no-notepad-window" ? "topcheck=no-notepad-window" : "wait.notepad=0",
      waited: { explorer: waited.explorer, iconic: waited.iconic, notepad: waited.notepad },
    };
    actions.push(
      "⚠ 记事本窗口未出现（夹具缺失，fixture_missing）：依赖真实记事本元素的用例不会回退到别的窗口，按夹具不成立记 SKIPPED、不记 MATCH；" +
        "读记事本采样点的步骤据此计覆盖缺口（--require-full-coverage 判失败）",
    );
  } else if (top.onTop === true) {
    actions.push(
      top.raised > 0
        ? `记事本采样点 (${top.point.join(",")}) 曾被遮挡，TOPMOST→NOTOPMOST 往返置顶 ${top.raised} 次后复核属主为记事本`
        : `记事本采样点 (${top.point.join(",")}) 属主为记事本（未被遮挡）`,
    );
  } else {
    // 仍被遮挡：显式诊断（遮挡者栈按 Z 序自顶向下）+ 结构化诊断，交由 coverageGaps 计入缺口（依赖采样点的步骤）。
    const occluders = Array.isArray(top.occluders) ? top.occluders : [];
    const stack = occluders
      .map(
        (win) =>
          `${win.cls}（pid ${win.pid}${processNames.get(win.pid) ? `，${processNames.get(win.pid)}` : ""}${win.fixtureExplorer ? "，夹具资源管理器窗口" : ""}${win.topmost ? "，TOPMOST" : ""}${win.title ? `，"${win.title}"` : ""}）`,
      )
      .join(" > ");
    diagnostic = {
      occluded: true,
      point: top.point ?? [],
      raised: top.raised ?? 0,
      method: top.method ?? "none",
      recheckLost: top.recheckLost ?? 0,
      top: { cls: top.topCls ?? null, pid: top.topPid ?? null, exe: processNames.get(top.topPid) ?? null },
      foreground: top.foreground ? { cls: top.foreground.cls, pid: top.foreground.pid, exe: processNames.get(top.foreground.pid) ?? null } : null,
      occluders: occluders.map((win) => ({
        cls: win.cls,
        pid: win.pid,
        exe: processNames.get(win.pid) ?? null,
        title: win.title ?? "",
        rect: win.rect ?? [],
        topmost: win.topmost === true,
        fixtureExplorer: win.fixtureExplorer === true,
      })),
    };
    actions.push(
      `⚠ 记事本采样点 (${(top.point ?? []).join(",")}) 仍被遮挡：最上层 ${describeWindow({ cls: top.topCls, pid: top.topPid })}，` +
        `确定性置顶（${top.method ?? "none"}）${top.raised ?? 0} 次后复核未通过${top.recheckLost ? `（其中复核时再次被遮挡 ${top.recheckLost} 次）` : ""}` +
        `${stack ? `；遮挡者栈 ${stack}` : ""}；前台 ${describeWindow({ cls: top.foreground?.cls, pid: top.foreground?.pid })}`,
    );
  }
  return { actions, diagnostic };
}
/** 收夹具：只结束登记过的 (pid, 创建时间) 仍匹配的进程，并关闭夹具拉起的资源管理器窗口。返回动作清单。 */
function fixturesDown(ctx) {
  const actions = [];
  if (ctx.fixtures.pids.size > 0) {
    const processes = listProcesses();
    for (const [pid, created] of ctx.fixtures.pids) {
      const proc = processes.find((item) => item.pid === pid);
      if (!proc || proc.created !== created) continue;
      killTree(pid);
      actions.push(`结束夹具进程 ${proc.name}:${pid}`);
    }
  }
  const closed = closeExplorerWindows(ctx.fixtures.explorerHwnds ?? []);
  if (closed.requested > 0) actions.push(`关闭夹具资源管理器窗口 ${closed.closed}/${closed.requested}`);
  ctx.fixtures.pids.clear();
  ctx.fixtures.explorerHwnds = [];
  return actions;
}

/** 异步跑一个真机步骤：收集输出到内存，超时结束整棵进程树。 */
function runProcess(command, args, { cwd, env, timeoutMs }) {
  return new Promise((resolveRun) => {
    const startedAt = Date.now();
    const out = { stdout: "", stderr: "" };
    let truncatedBytes = 0;
    let timedOut = false;
    let spawnError = null;
    let settled = false;
    let timer = null;
    const finish = (payload) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolveRun({ ...payload, ...out, truncatedBytes, durationMs: Date.now() - startedAt });
    };
    const child = spawn(command, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    timer = setTimeout(() => {
      timedOut = true;
      killTree(child.pid);
    }, timeoutMs);
    const collect = (bucket) => (chunk) => {
      if (out[bucket].length + chunk.length > OUTPUT_CAP_BYTES) {
        truncatedBytes += chunk.length;
        return;
      }
      out[bucket] += chunk.toString("utf8");
    };
    child.stdout.on("data", collect("stdout"));
    child.stderr.on("data", collect("stderr"));
    child.on("error", (err) => {
      spawnError = err;
      // spawn 失败时 close 可能不触发：留出一次事件循环再结算。
      setTimeout(() => finish({ status: null, signal: null, timedOut, spawnError }), 1000);
    });
    child.on("close", (status, signal) => finish({ status, signal, timedOut, spawnError }));
  });
}

// ───────────────────────────── 真机段编排 ─────────────────────────────

/**
 * 单架构真机计划。步骤顺序即执行顺序（验收清单 ①→⑧）；domain 是蓝图 §5.3 的域号，只用于汇总。
 * 每个步骤都以该架构的 Electron 宿主运行（ELECTRON_RUN_AS_NODE=1），入参全部显式给出。
 */
export function buildLivePlan(arch, input, options) {
  const { archOutDir, rounds } = options;
  const report = (name) => path.join(archOutDir, `${name}.json`);
  const parityEnv = { AX_NATIVE_ORIG: input.orig, AX_NATIVE_REBUILT: input.rebuilt };
  const parity = (id, title, file, kind) => ({
    id,
    domain: 2,
    title,
    kind,
    tool: reversePath(file),
    args: [],
    cwd: REVERSE_DIR,
    env: parityEnv,
  });
  const probe = (id, domain, title, file) => ({
    id,
    domain,
    title,
    kind: "probe",
    tool: reversePath(file),
    args: ["--orig", input.orig, "--rebuilt", input.rebuilt, "--electron", input.electron, "--out", report(id)],
    report: report(id),
    resetBefore: true,
  });
  const startupReport = (name) => report(`startup-state-${arch}-s1-${name}`);
  const startup = (side) => ({
    id: `startup-state-${arch}-s1-${side}`,
    domain: 8,
    title: `启动态采集（${side === "official" ? "官方" : "我方"}）`,
    kind: "startup-single",
    tool: reversePath("probe-win-startup-state.mjs"),
    args: [
      "--addon",
      side === "official" ? input.orig : input.rebuilt,
      "--electron",
      input.electron,
      "--label",
      `${side}-s1-${arch}`,
      "--out",
      startupReport(side),
    ],
    report: startupReport(side),
    resetBefore: side === "official",
    // 与 W11 / W14 真机脚本同口径：启动态对照在「桌面复位 + 夹具」之后采集，才有 30/30 个键都拿到真实结果。
    fixturesUp: side === "official",
  });
  const envCleanup = (isolation, side) => {
    const name = `env-cleanup-${arch}-${isolation}-${side}`;
    return {
      id: name,
      domain: 8,
      title: `env-cleanup（${isolation} / ${side === "official" ? "官方" : "我方"}，${rounds} 轮）`,
      kind: "env-cleanup",
      tool: reversePath("probe-win-env-cleanup.mjs"),
      args: [
        "--addon",
        side === "official" ? input.orig : input.rebuilt,
        "--rounds",
        String(rounds),
        "--isolation",
        isolation,
        "--electron",
        input.electron,
        "--label",
        `${side}-s1-${arch}-${isolation}`,
        "--out",
        report(name),
      ],
      report: report(name),
    };
  };
  // e2e-fork-win.cjs 缺省不带 --addon 时按 process.arch 读契约选包；待测产物就是入库定版时走这条
  // 缺省路径，顺带验证「按架构自动选包」本身。只有 --rebuilt-* 指向别处时才显式传 --addon。
  const fork = (id, title, ghostFlags) => ({
    id,
    domain: 9,
    title,
    kind: "e2e-fork",
    tool: toolPath("e2e-fork-win.cjs"),
    cwd: PACKAGE_ROOT,
    args: [
      "--command",
      input.electron,
      "--timeout-ms",
      "45000",
      ...(input.rebuiltIsRuntimeDefault ? [] : ["--addon", input.rebuilt]),
      ...(ghostFlags ? ["--ghost-flags"] : []),
    ],
  });
  return [
    {
      id: "pe-strict-official",
      domain: 0,
      title: "PE --strict（对照官方）",
      kind: "pe",
      tool: toolPath("check-win-pe-baseline.mjs"),
      args: ["--addon", input.rebuilt, "--arch", arch, "--strict", "--official", input.orig, "--json"],
    },
    {
      id: "ax-native-interface",
      domain: 0,
      title: "97 导出接口双向漂移",
      kind: "interface",
      tool: toolPath("check-ax-native-interface.mjs"),
      // 入库定版文件名不含 ax_native_win，接口清单按环境变量选 win 面（97）。
      args: [input.rebuilt],
      env: { AX_NATIVE_EXPECTED_WIN: "1" },
    },
    {
      id: "win97-diff",
      domain: 2,
      title: "97 导出全量逐函数对照",
      kind: "win97",
      tool: reversePath("probe-matrix-win97.mjs"),
      args: [
        "--mode=diff",
        "--orig",
        input.orig,
        "--rebuilt",
        input.rebuilt,
        "--electron",
        input.electron,
        "--out",
        report("win97-diff"),
      ],
      report: report("win97-diff"),
      resetBefore: true,
      fixturesUp: true,
      fixturesDown: true,
    },
    parity(
      "parity-native",
      `只读能力对照（目录 ${READ_ONLY_CATALOG_SIZE.default} 项；UIPI high / medium 模式 ${READ_ONLY_CATALOG_SIZE.high} / ${READ_ONLY_CATALOG_SIZE.medium} 项）`,
      "parity-native.mjs",
      "parity",
    ),
    parity("parity-native-full", `写路径对照（目录 ${FULL_CATALOG_SIZE} 项）`, "parity-native-full.mjs", "parity"),
    parity("parity-native-full", "写路径对照", "parity-native-full.mjs", "parity"),
    {
      id: "parity-native-matrix",
      domain: 2,
      title: "输入×输出矩阵（123 格）",
      kind: "parity-matrix",
      tool: reversePath("probe-matrix.mjs"),
      args: [input.orig, report("parity-matrix-official")],
      rebuiltArgs: [input.rebuilt, report("parity-matrix-rebuilt")],
      report: report("parity-matrix-official"),
      rebuiltReport: report("parity-matrix-rebuilt"),
    },
    probe("capture-composite-w12", 1, "截图与复合截图", "probe-win-capture-composite.mjs"),
    probe("clipboard-multiformat-w13", 6, "多格式剪贴板与 ProvidedPaste", "probe-win-clipboard-multiformat.mjs"),
    probe("surface-host-matrix-w14a", 3, "Surface 归属与 54 格宿主矩阵", "probe-win-surface-host-matrix.mjs"),
    probe("async-uia-postmessage-w14bc", 4, "PostMessage 后台投递与 UIA 异步梯", "probe-win-async-uia-postmessage.mjs"),
    probe("input-hook-association-w15", 5, "LL Hook 与操作关联门控", "probe-win-input-hook-association.mjs"),
    probe("ghost-render-w16", 7, "Ghost 覆盖窗像素级渲染", "probe-win-ghost-render.mjs"),
    startup("official"),
    startup("ours"),
    {
      id: `startup-state-${arch}-s1-compare`,
      domain: 8,
      title: "启动态逐键比对（Session 1）",
      kind: "startup-compare",
      tool: reversePath("probe-win-startup-state.mjs"),
      args: ["--compare", startupReport("official"), startupReport("ours"), "--out", report(`startup-state-${arch}-s1-compare`)],
      report: report(`startup-state-${arch}-s1-compare`),
      fixturesDown: true,
    },
    envCleanup("process", "official"),
    envCleanup("process", "ours"),
    envCleanup("worker", "official"),
    envCleanup("worker", "ours"),
    {
      id: "broker-e2e",
      domain: 9,
      title: "Helper 23 项命名管道端到端双端对照",
      kind: "broker",
      tool: toolPath("win-broker-full-e2e.cjs"),
      cwd: PACKAGE_ROOT,
      args: [
        "--electron",
        input.electron,
        "--orig-addon",
        input.orig,
        "--rebuilt-addon",
        input.rebuilt,
        ...(input.origHelper ? ["--orig-helper", input.origHelper] : []),
        ...(input.rebuiltHelperExists ? ["--rebuilt-helper", input.rebuiltHelper] : []),
        "--json-out",
        report("broker-e2e"),
      ],
      report: report("broker-e2e"),
      resetBefore: true,
    },
    fork("e2e-fork-default", "fork 链端到端（默认）", false),
    fork("e2e-fork-ghost-flags", "fork 链端到端（--ghost-flags）", true),
  ];
}

function countLines(text, pattern) {
  return (text.match(pattern) ?? []).length;
}

/**
 * win97 被跳过用例的原因分类（按报告里每条 skipped 用例的 reason 归类）：
 *   occluded  = 真实记事本元素夹具不成立（含采样点被遮挡：fixture_unavailable:occluded / real-element）
 *   notepad   = 记事本窗口缺失（W17 补验复核第 2 条：采样点只取记事本，缺窗即跳过，不再回退到别的窗口）
 *   livefact  = 桌面事实不可得（live_fact_unavailable，如没有资源管理器 / 最小化窗口）
 *   dyn       = 进程内动态实参不可得（dyn_unavailable）
 *   other     = 其它
 * 让覆盖缺口一眼看出是「夹具被遮挡」「记事本没起来」还是「探针自身的问题」。
 * 匹配顺序有讲究：夹具门写出的 reason 形如 fixture_unavailable:<why>，「记事本窗口缺失」（why = notepad-missing）必须先于
 * 通用的 fixture_unavailable 匹配；遮挡的 reason 里带 notepadPid=<n>，不能被记事本缺失的 live_fact 规则误收。
 */
export function win97SkippedByReason(report) {
  const tally = { occluded: 0, notepad: 0, livefact: 0, dyn: 0, other: 0 };
  for (const fn of report?.functions ?? []) {
    for (const tc of fn?.cases ?? []) {
      if (!tc?.skipped) continue;
      const reason = String(tc.reason ?? "");
      if (/notepad-missing/u.test(reason)) tally.notepad += 1;
      else if (/fixture_unavailable|fixture_volatile/u.test(reason)) tally.occluded += 1;
      else if (/live_fact_unavailable:(?:realWindowCenter|notepadWindow)\b/u.test(reason)) tally.notepad += 1;
      else if (/live_fact_unavailable/u.test(reason)) tally.livefact += 1;
      else if (/dyn_unavailable|unknown \$dyn/u.test(reason)) tally.dyn += 1;
      else tally.other += 1;
    }
  }
  return tally;
}

/**
 * 探针报告里 check 级「未验证」行的判定（W17 补验复核第 1 条）。
 * 修复依据：探针的 compare 在夹具未成立时只写一条 `status: INFO, note: SKIPPED` 的行并跳过该状态块，被跳过的硬检查不会出现，
 * 场景级 skipped 仍为 0——W14a 模态块 7 项硬检查消失后验收表仍是「4/4 场景·200/200 checks·覆盖率: 完整」。
 * 这里不看 summary（未升级的探针没有 skippedChecks 字段），直接扫明细：
 *   · status === "SKIPPED"；
 *   · note 以 "SKIPPED" 开头（compare 分支的 "SKIPPED"、expectBoth 就绪门的 "SKIPPED: 前置夹具未成立"）；
 *   · W12 探针（probe-win-capture-composite）的两条同类路径没有 note 标记，只以 INFO 行文案表达：弹窗夹具两侧都打不开 →
 *     「…未验证」；官方复合截图未成功 → 像素合成断言「对双方跳过」。该探针不在修改范围内，按文案识别。
 * 正常通过的报告里 INFO 行都是「原始值 / 落稳耗时 / 仅记录」类留痕行，文案不含这两段（r1fix 24 份报告实测）。
 */
const PROBE_SKIPPED_CHECK_ID = /未验证|对双方跳过/u;
export function isProbeSkippedCheck(check) {
  if (!check || typeof check !== "object") return false;
  if (check.status === "SKIPPED") return true;
  if (typeof check.note === "string" && check.note.startsWith("SKIPPED")) return true;
  return check.status === "INFO" && PROBE_SKIPPED_CHECK_ID.test(String(check.id ?? ""));
}

/** 扫描探针报告的全部场景明细，返回明细条数、check 级 SKIPPED 行数与「场景 id: 检查项 id」清单。 */
export function scanProbeSkippedChecks(report) {
  const rows = Array.isArray(report?.scenarios) ? report.scenarios : [];
  const ids = [];
  for (const row of rows) {
    for (const check of Array.isArray(row?.checks) ? row.checks : []) {
      if (isProbeSkippedCheck(check)) ids.push(`${row.id ?? "?"}: ${String(check.id ?? "(无 id)").slice(0, 120)}`);
    }
  }
  return { rows: rows.length, count: ids.length, ids };
}

function matrixEvidence(step, official) {
  const rebuilt = readJsonQuiet(step.rebuiltReport ?? "");
  if (!official || !rebuilt) return {};
  try {
    // 独立对拍入口会清理临时报告，统一验收器保留双侧输入并复用同一目录与逐格比较器。
    // 两份报告是探针落盘的原样对象：$encoding 编码标记由 compareMatrixReports 校验并摘掉（2026-12-12，台账 114 第四轮返修）。
    const catalog = readMatrixCatalog(fs.readFileSync(step.tool, "utf8"));
    const { cells, expected, diffs, exitCode } = compareMatrixReports(official, rebuilt, catalog);
    return {
      cells,
      expectedCells: expected,
      diff: diffs.length,
      matrixComplete: exitCode === 0,
      // 逐格明细（比较器只描述形状，不带原值）：这条路径原先只数条数，哪几格不同、为什么不同要另跑矩阵工具才知道。
      // 明细随 metrics 进 summary.json；步骤失败时由 executeStep 打印。
      matrixDiffs: diffs.map(({ fn, args, detail }) => `DIFF ${fn}${args}${detail ? `  → ${detail}` : ""}`),
    };
  } catch (error) {
    // 比较器抛的是结论性报错（报告不是 parity-value-v1 编码、目录声明解析不了），文案可以进验收表与日志；
    // 其它异常只给种类。原先一律吞掉，证据门只剩「未取到矩阵双侧 JSON 明细」，报告编码不对时看不出原因。
    return {
      matrixProblem: isSuiteError(error)
        ? describeError(error)
        : `矩阵比较抛出异常（${errorKind(error)}）`,
    };
  }
}

function hasWin97Observation(result, expect) {
  switch (result?.kind) {
    case "sync_return":
    case "promise_resolved":
      return Object.hasOwn(result, "value");
    case "sync_throw":
    case "promise_rejected":
      return Object.hasOwn(result, "thrown");
    case "promise_pending":
      return expect?.kind === "promise_pending";
    default:
      return false;
  }
}

function win97CoverageRows(report) {
  if (!Array.isArray(report.functions)) return {};
  const functions = report.functions;
  const cases = functions.flatMap((fn) => fn?.cases ?? []);
  const steps = cases.flatMap((tc) => tc?.steps ?? []);
  const masked = steps.reduce((n, step) => n + (Array.isArray(step?.masks) ? step.masks.length : 0), 0);
  const unchecked = cases.reduce((n, tc) => n + (Array.isArray(tc?.unchecked) ? tc.unchecked.length : 0), 0);
  const byName = new Map(functions.map((fn) => [fn?.name, fn]));
  const catalogueComplete = WIN97_SPECS.every((spec) => {
    const rows = byName.get(spec.name)?.cases;
    return Array.isArray(rows) && rows.length === spec.cases.length && spec.cases.every((tc, i) => {
      const row = rows[i];
      const expectedSteps = tc.steps ?? [tc];
      return row?.label === tc.label && Array.isArray(row.steps) && row.steps.length === expectedSteps.length &&
        expectedSteps.every((step, j) => {
          const detail = row.steps[j];
          const expect = step.expect ?? tc.singleExpect;
          const observed = detail?.observations;
          return detail?.method === (step.method ?? spec.name) &&
            ["MATCH", "DIFF", "SKIPPED"].includes(detail.status) &&
            Array.isArray(detail.masks) && detail.masks.every((mask) => typeof mask?.path === "string" &&
              typeof mask.reason === "string" && mask.reason.length > 0 &&
              Object.hasOwn(mask, "official") && Object.hasOwn(mask, "rebuilt")) &&
            typeof observed?.official?.kind === "string" && typeof observed?.rebuilt?.kind === "string" &&
            (!expect || [detail.expect?.official, detail.expect?.rebuilt].every((item) =>
              item && (typeof item.pass === "boolean" || (item.pass === null && item.skipped === true)))) &&
            (detail.status !== "MATCH" || (
              hasWin97Observation(observed.official, expect) && hasWin97Observation(observed.rebuilt, expect) &&
              (!expect || (detail.expect.official.pass === true && detail.expect.rebuilt.pass === true))
            ));
        });
    });
  });
  const anyDiff = [...functions, ...cases, ...steps].some((row) => row?.match === false || row?.status === "DIFF");
  return {
    masked,
    unchecked,
    caseRowsSkipped: cases.filter((tc) => tc?.skipped || tc?.status === "SKIPPED").length,
    stepRowsSkipped: steps.filter((step) => step?.skipped || step?.status === "SKIPPED").length,
    rowsComplete: functions.length === WIN97_EXPORTS && byName.size === WIN97_EXPORTS &&
      report.mode === "diff" && catalogueComplete && !anyDiff &&
      cases.length === report.summary.cases && steps.length === report.summary.steps,
  };
}

/** 从步骤输出与落盘报告里提取可读指标。各工具的退出码已表达通过与否，这里只为验收表与 summary.json 取数。 */
export function extractMetrics(step, run) {
  const metrics = {};
  const text = `${run.stdout}\n${run.stderr}`;
  const report = step.report ? readJsonQuiet(step.report) : null;
  switch (step.kind) {
    case "pe": {
      let parsed = null;
      try {
        parsed = JSON.parse(run.stdout);
      } catch {
        parsed = null;
      }
      if (parsed && Array.isArray(parsed.checks)) {
        metrics.passed = parsed.checks.filter((c) => c.pass).length;
        metrics.total = parsed.checks.length;
        metrics.withOfficial = parsed.checks.some((c) => c.id.startsWith("official."));
      }
      break;
    }
    case "interface": {
      const m = text.match(/导出面:\s*(\d+)\s*项（预期\s*(\d+)）/u);
      if (m) {
        metrics.exports = Number(m[1]);
        metrics.expected = Number(m[2]);
      }
      break;
    }
    case "win97": {
      const summary = report?.summary;
      if (summary) {
        metrics.match = summary.match;
        metrics.total = summary.total;
        metrics.diff = summary.diff;
        metrics.skipped = summary.skipped;
        metrics.casesExecuted = summary.casesExecuted;
        metrics.casesSkipped = summary.casesSkipped;
        // 用例级 / 步级覆盖（W17 第 2 轮终验）：导出级「97/97 MATCH」会掩盖 12 条用例被跳过，
        // 这里把用例总数、步级执行数与跳过原因分类一并取出来，供覆盖率口径与报告使用。
        metrics.casesTotal = summary.cases;
        metrics.stepsTotal = summary.steps;
        metrics.stepsExecuted = summary.stepsExecuted;
        metrics.stepsSkipped = summary.stepsSkipped;
        metrics.skippedByReason = win97SkippedByReason(report);
        const rows = win97CoverageRows(report);
        metrics.caseRowsSkipped = rows.caseRowsSkipped;
        metrics.stepRowsSkipped = rows.stepRowsSkipped;
        metrics.masked = rows.masked;
        metrics.unchecked = rows.unchecked;
        metrics.rowsComplete = report.probeSchemaVersion === 3 && rows.rowsComplete === true &&
          summary.masked === rows.masked && summary.unchecked === rows.unchecked;
      }
      break;
    }
    case "parity": {
      metrics.match = countLines(run.stdout, /^MATCH\s/gm);
      metrics.diff = countLines(run.stdout, /^DIFF\s/gm);
      metrics.skipped = countLines(run.stdout, /^SKIP(?:PED)?\s/gm);
      break;
    }
    case "parity-matrix": {
      Object.assign(metrics, matrixEvidence(step, report));
      break;
    }
    case "probe": {
      const summary = report?.summary;
      // 明细扫描与 summary.skippedChecks 取较大值（W17 补验复核第 1 条）：未升级的探针没有该字段、或汇总与明细不一致时，
      // 都不能让 check 级 SKIPPED 漏计；明细条数另留给证据门核对。
      const scan = scanProbeSkippedChecks(report);
      if (summary) {
        metrics.scenarios = summary.scenarios;
        metrics.pass = summary.pass;
        metrics.fail = summary.fail;
        metrics.skipped = summary.skipped;
        metrics.setupFailed = summary.setupFailed;
        metrics.checksPass = summary.checksPass;
        metrics.checksTotal = summary.checksTotal;
        metrics.aligned = summary.aligned;
      }
      metrics.skippedChecks = Math.max(Number.isInteger(summary?.skippedChecks) ? summary.skippedChecks : 0, scan.count);
      metrics.skippedCheckIds = scan.ids.slice(0, 5);
      metrics.scenarioRows = scan.rows;
      break;
    }
    case "startup-compare": {
      const summary = report?.summary;
      if (summary) {
        metrics.keysEqual = summary.keysEqual;
        metrics.keysCompared = summary.keysCompared;
        metrics.effectiveCompared = summary.effectiveCompared;
        const rows = Array.isArray(report.rows) ? report.rows : [];
        metrics.bothSkipped = Math.max(summary.bothSkipped ?? 0, rows.filter((row) => row?.skipped || row?.status === "SKIPPED").length);
        metrics.startupRowsOk = rows.length === summary.keysCompared && new Set(rows.map((row) => row?.key)).size === rows.length &&
          rows.every((row) => typeof row?.key === "string" && (row.match === true || row.match === false || row.skipped === true)) &&
          rows.filter((row) => row.match === true).length === summary.keysEqual &&
          rows.filter((row) => row.match === false).length === summary.realDiffs &&
          summary.bothSkipped === metrics.bothSkipped;
        metrics.realDiffs = summary.realDiffs;
        metrics.compareOk = summary.compareOk;
        metrics.session = summary.ours?.session ?? null;
      }
      break;
    }
    case "env-cleanup": {
      const side = report?.ours;
      if (side) {
        metrics.rounds = side.rounds;
        metrics.ok = side.ok;
        metrics.crash = side.crash;
        metrics.hang = side.hang;
      }
      if (report?.summary) metrics.verdict = report.summary.verdict;
      break;
    }
    case "broker": {
      if (report) {
        metrics.match = report.match;
        metrics.diff = report.diff;
        metrics.rows = Array.isArray(report.rows) ? report.rows.length : undefined;
      }
      break;
    }
    case "e2e-fork": {
      const m = run.stdout.match(/__E2E_JSON__(\{.*\})/u);
      if (m) {
        const parsed = readJsonText(m[1]);
        if (parsed) {
          metrics.pass = parsed.pass === true;
          metrics.exitCode = parsed.exitCode;
          metrics.steps = Array.isArray(parsed.steps) ? parsed.steps.length : undefined;
        }
      }
      break;
    }
    default:
      break;
  }
  return { metrics, report };
}

function readJsonText(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** 验收表单元格文案（纯函数，回归测试用）：win97 行必须带「用例 已执行/总数」与跳过数。 */
export function summaryText(result) {
  const m = result.metrics ?? {};
  switch (result.kind) {
    case "pe":
      return Number.isInteger(m.passed) ? `${m.passed}/${m.total} checks` : null;
    case "interface":
      return Number.isInteger(m.exports) ? `${m.exports} 导出（预期 ${m.expected}）` : null;
    case "win97": {
      if (!Number.isInteger(m.match)) return null;
      // 「用例 已执行/总数」必须出现在验收表里：导出级 97/97 与用例级 503/515 曾同时出现而报告写「覆盖率完整」。
      const cases = Number.isInteger(m.casesExecuted) && Number.isInteger(m.casesTotal) ? `·用例 ${m.casesExecuted}/${m.casesTotal}` : "";
      const skippedCases = m.casesSkipped > 0 ? `（跳过 ${m.casesSkipped}）` : "";
      const skippedSteps = m.stepsSkipped > 0 ? `（步跳过 ${m.stepsSkipped}）` : "";
      // 报告没有用例级 / 步级执行汇总（旧格式）时如实写明，不能显示得像「全部执行」
      const noSummary = win97CaseSummaryMissing(m).length > 0 ? "·无执行汇总" : "";
      const masked = Number.isInteger(m.masked) ? `·掩码 ${m.masked}` : "";
      return `${m.match}/${m.total} MATCH·${m.diff} DIFF·${m.skipped} SKIPPED${cases}${skippedCases}${skippedSteps}${noSummary}${masked}`;
    }
    case "parity":
      return `${m.match} MATCH·${m.diff} DIFF·${m.skipped} SKIP`;
    case "parity-matrix":
      return Number.isInteger(m.diff) ? `结构差异 ${m.diff}${Number.isInteger(m.cells) ? `（${m.cells} 格）` : ""}` : null;
    case "probe":
      return Number.isInteger(m.scenarios)
        ? `${m.pass}/${m.scenarios} 场景·${m.checksPass}/${m.checksTotal} checks·${m.skipped} SKIPPED${m.skippedChecks > 0 ? `·${m.skippedChecks} 项检查 SKIPPED` : ""}`
        : null;
    case "startup-compare":
      return Number.isInteger(m.keysEqual) ? `${m.keysEqual}/${m.keysCompared} keys·REAL DIFF ${m.realDiffs}·${m.bothSkipped} SKIPPED` : null;
    case "startup-single":
      return null;
    case "env-cleanup":
      return Number.isInteger(m.ok) ? `${m.ok}/${m.rounds} 轮（crash ${m.crash} / hang ${m.hang}）` : null;
    case "broker":
      return Number.isInteger(m.match) ? `${m.match}/${m.match + m.diff} MATCH` : null;
    case "e2e-fork":
      return m.pass === true ? `fork 链通过（${m.steps ?? "?"} 步）` : null;
    default:
      return null;
  }
}

/** 控制台保留的关键汇总行：各工具自带的总计 / 判定行，便于无人值守日志一眼看懂。 */
const KEY_LINES =
  /^(汇总|总计|用例收敛|里程碑收敛|COMPARE VERDICT|VERDICT|=== BROKER E2E SUMMARY|PE 基线门禁|导出面|输入×输出矩阵|\[e2e\] (?:PASS|FAIL))/u;

/** win97 指标里缺少的用例级 / 步级执行汇总字段（旧格式报告没有这些字段）。空数组 = 齐全。 */
export function win97CaseSummaryMissing(m) {
  const missing = [];
  for (const field of ["casesExecuted", "casesSkipped", "casesTotal", "stepsExecuted", "stepsSkipped", "stepsTotal"]) {
    if (!Number.isInteger(m[field])) missing.push(field);
  }
  return missing;
}

/**
 * 覆盖缺口（纯函数，回归测试直接喂入结果）。返回文案数组；空数组 = 覆盖完整。
 * 修复（W17 第 2 轮终验）：win97 原先只看导出级 m.skipped > 0，而探针把「两侧同跳过」记在用例级与步级
 * （verify-run1 arm64：casesExecuted 503/515、casesSkipped 12、stepsSkipped 57，报告却写覆盖率完整）。
 * 现在 win97 的 casesSkipped 或 stepsSkipped 任一大于 0 都计入缺口，并写明已执行用例数与跳过原因分类。
 * result.fixture.occluded 为真（夹具就位后采样点仍被遮挡）且步骤依赖采样点时另记一条夹具前置缺口。
 * 修复（W17 补验复核）：
 *   · 第 1 条：探针的 check 级 SKIPPED（夹具未成立而未执行的检查项）计入缺口——原先只数场景级 skipped，
 *     W14a 模态块 7 项硬检查消失后报告仍是「4/4 场景·200/200 checks·覆盖率: 完整」。
 *   · 第 2 条：记事本窗口没出现（fixture.missing === "notepad"）且步骤依赖采样点时记 fixture_missing 缺口。
 *   · 第 3 条：win97 报告缺用例级 / 步级执行汇总字段时按证据缺失计缺口（原先 Number(x ?? 0) 当作 0，旧格式报告 fail-open）。
 */
export function coverageGaps(result) {
  const m = result.metrics ?? {};
  const gaps = [];
  if (result.kind === "win97") {
    if (m.skipped > 0) gaps.push(`${m.match}/${m.total} MATCH，${m.skipped} 个导出两侧同跳过（SKIPPED）`);
    const casesSkipped = Math.max(m.casesSkipped ?? 0, m.caseRowsSkipped ?? 0);
    const stepsSkipped = Math.max(m.stepsSkipped ?? 0, m.stepRowsSkipped ?? 0);
    const parts = [];
    if (casesSkipped > 0) {
      const by = m.skippedByReason ?? {};
      // 这里的 ? 只是显示占位：汇总字段是否齐全由下面的 win97CaseSummaryMissing 判定（缺失即计缺口）
      parts.push(
        `win97 用例级 SKIPPED ${casesSkipped}/${m.casesTotal ?? "?"}（已执行 ${m.casesExecuted ?? "?"}：` +
          `真实元素夹具不成立 ${by.occluded ?? "?"} / 记事本窗口缺失 ${by.notepad ?? "?"} / 桌面事实不可得 ${by.livefact ?? "?"} / 动态实参不可得 ${by.dyn ?? "?"} / 其它 ${by.other ?? "?"}）`,
      );
    }
    if (stepsSkipped > 0) parts.push(`win97 步级 SKIPPED ${stepsSkipped}/${m.stepsTotal ?? "?"}（已执行 ${m.stepsExecuted ?? "?"}）`);
    if (parts.length > 0) gaps.push(parts.join("；"));
    if (m.masked > 0) gaps.push(`win97 有 ${m.masked} 项掩码实际生效，未逐值判定`);
    if (m.unchecked > 0) gaps.push(`win97 有 ${m.unchecked} 侧跨步判据未执行`);
    // fail-closed：汇总字段缺失时无法证明用例全部执行，按证据缺失计缺口（带 --require-full-coverage 即判失败）
    const missing = win97CaseSummaryMissing(m);
    if (missing.length > 0) {
      gaps.push(`win97 报告缺少执行汇总字段 [${missing.join("、")}]：无法证明用例全部执行，按证据缺失计`);
    }
    if (result.fixture?.occluded && result.needsSamplePoint !== false) {
      const fx = result.fixture;
      const top = fx.top ? `${fx.top.cls ?? "?"}（pid ${fx.top.pid ?? "-"}${fx.top.exe ? `，${fx.top.exe}` : ""}）` : "(无窗口)";
      // 遮挡者栈（Z 序自顶向下，最多 3 个）写进缺口文案：report.txt 的缺口行不经过「段前处理」控制台日志，
      // 只读报告的人也必须看到是谁遮住了采样点。
      const stack = (Array.isArray(fx.occluders) ? fx.occluders : [])
        .slice(0, 3)
        .map(
          (win) =>
            `${win.cls ?? "?"}（pid ${win.pid ?? "-"}${win.exe ? `，${win.exe}` : ""}${win.fixtureExplorer ? "，夹具资源管理器窗口" : ""}${win.topmost ? "，TOPMOST" : ""}）`,
        )
        .join(" > ");
      gaps.push(
        `夹具前置不成立（fixture_occluded）：记事本采样点 (${(fx.point ?? []).join(",")}) 被遮挡，最上层 ${top}` +
          `${stack ? `；遮挡者栈 ${stack}` : ""}；确定性置顶（${fx.method ?? "none"}）${fx.raised ?? 0} 次后复核未通过；` +
          `依赖真实记事本元素的用例不记 MATCH`,
      );
    }
    if (result.fixture?.missing === "notepad" && result.needsSamplePoint !== false) {
      // 验收器自己的桌面查询没找到记事本窗口：探针的采样点只取记事本（不回退到别的窗口），读采样点的用例无从执行。
      const waited = result.fixture.waited ?? {};
      gaps.push(
        `夹具缺失（fixture_missing）：记事本窗口未出现（桌面查询 ${result.fixture.reason ?? "wait.notepad=0"}；夹具计数 ` +
          `资源管理器 ${waited.explorer ?? "?"} / 最小化窗口 ${waited.iconic ?? "?"} / 记事本 ${waited.notepad ?? "?"}）；` +
          `依赖真实记事本元素的用例无从执行、不记 MATCH`,
      );
    }
  }
  if (result.kind === "parity" && m.skipped > 0) gaps.push(`parity 有 ${m.skipped} 项 SKIP`);
  if (result.kind === "startup-compare" && m.bothSkipped > 0) {
    gaps.push(`启动态有 ${m.bothSkipped} 键两侧同为 SKIPPED`);
  }
  if (result.kind === "probe") {
    const skippedChecks = Number.isInteger(m.skippedChecks) ? m.skippedChecks : 0;
    if (m.skipped > 0 || skippedChecks > 0) {
      const parts = [];
      if (m.skipped > 0) parts.push(`${m.skipped} 个场景 SKIPPED`);
      if (skippedChecks > 0) {
        const ids = Array.isArray(m.skippedCheckIds) ? m.skippedCheckIds.slice(0, 5) : [];
        parts.push(`${skippedChecks} 项检查 SKIPPED（夹具未成立而未执行的断言${ids.length > 0 ? `：${ids.join("；")}` : ""}）`);
      }
      gaps.push(`${m.pass}/${m.scenarios} 场景通过，${parts.join("；")}`);
    }
  }
  return gaps;
}

/**
 * 步骤的覆盖缺口：夹具诊断（采样点被遮挡 fixture_occluded、记事本窗口缺失 fixture_missing）只对读记事本采样点的步骤计缺口。
 * 只有 win97（W14 真实元素用例读 realWindowCenter，探针只从记事本窗口取点）依赖采样点；启动态 startup-single 同样拉起
 * 这组夹具但不读采样点。executeStep 与回归测试共用这一处判定，避免「日志说不计缺口、实际却计了」的不一致。
 */
export function stepCoverageGaps(step, metrics, fixture) {
  return coverageGaps({ kind: step.kind, metrics, fixture, needsSamplePoint: step.kind === "win97" });
}

/** 覆盖率汇总：任一步骤留下缺口即不完整。 */
export function collectCoverage(results) {
  const gaps = [];
  for (const result of results) {
    for (const text of result.coverageGaps ?? []) gaps.push({ arch: result.arch, id: result.id, text });
  }
  return { complete: gaps.length === 0, gaps };
}

/**
 * 终判（纯函数）：静态段、已执行真机域与致命错误决定通过与否；--require-full-coverage 时覆盖必须完整，
 * 不带该开关时覆盖缺口只在报告里如实标出（coverage.complete = false），不改变结论。
 */
export function decidePass({ staticPass, livePass, fatalCount, coverageComplete, requireFullCoverage }) {
  return staticPass && livePass && fatalCount === 0 && (!requireFullCoverage || coverageComplete === true);
}

/** 证据门（纯函数，回归测试直接喂入）：退出码 0 只是必要条件，没有留下可解析证据的步骤一律判「无证据」。 */
export function evidenceProblem(step, run, metrics, report) {
  const text = `${run.stdout}\n${run.stderr}`;
  if (text.trim() === "" && !report && !fs.existsSync(step.report ?? "")) {
    return SILENT_NOOP_HINT;
  }
  const need = (ok, what) =>
    ok ? null : `未取到${what}（exit=${run.status}，stdout ${run.stdout.length} 字节 / stderr ${run.stderr.length} 字节）`;
  switch (step.kind) {
    case "pe":
      return need(Number.isInteger(metrics.passed) && metrics.passed === metrics.total && metrics.total > 0, "PE --strict 的逐项报告");
    case "interface":
      return need(Number.isInteger(metrics.exports) && metrics.exports === metrics.expected, "导出面统计行");
    case "win97":
      return need(
        metrics.total === WIN97_EXPORTS && metrics.diff === 0 &&
        Number.isInteger(metrics.match) && Number.isInteger(metrics.skipped) && metrics.match + metrics.skipped === WIN97_EXPORTS &&
        metrics.casesExecuted > 0 && metrics.casesExecuted + metrics.casesSkipped === metrics.casesTotal &&
        metrics.stepsExecuted + metrics.stepsSkipped === metrics.stepsTotal &&
        metrics.rowsComplete === true && metrics.casesSkipped === metrics.caseRowsSkipped && metrics.stepsSkipped === metrics.stepRowsSkipped,
        "win97 报告 summary 与完整观测和掩码明细",
      );
    case "parity":
      // 目录大小按该步骤实际运行时的环境取（UIPI 模式来自环境变量）。
      const catalog = parityCatalogSize(step.id, { ...process.env, ...step.env });
      return need(
        Number.isInteger(metrics.match) && metrics.match > 0 && metrics.diff === 0 &&
        Number.isInteger(metrics.skipped) &&
        metrics.match + metrics.diff + metrics.skipped === catalog,
        `MATCH / DIFF / SKIP 统计行（目录 ${catalog} 项）`,
      );
    case "parity-matrix":
      // 比较器给出了原因（报告编码不对等）时写进证据门的文案：验收者看得出是报告的问题还是 addon 的差异。
      return need(
        metrics.diff === 0 && metrics.matrixComplete === true &&
        metrics.cells === PARITY_MATRIX_CELLS && metrics.expectedCells === PARITY_MATRIX_CELLS,
        metrics.matrixProblem
          ? `矩阵双侧 JSON 明细（目录 ${PARITY_MATRIX_CELLS} 格）：${metrics.matrixProblem}`
          : `矩阵双侧 JSON 明细（目录 ${PARITY_MATRIX_CELLS} 格）`,
      );
    case "probe": {
      const summaryProblem = need(
        Number.isInteger(metrics.scenarios) && metrics.fail === 0 && metrics.checksTotal > 0,
        "探针报告 summary",
      );
      if (summaryProblem) return summaryProblem;
      // 明细条数必须等于 summary.scenarios（W17 补验复核第 1 条）：check 级 SKIPPED 靠扫描明细得出，明细缺失时
      // 扫描结果恒为 0，等于默认「没有跳过」——这是 fail-open，按无证据处理。
      return metrics.scenarioRows === metrics.scenarios
        ? null
        : `探针报告 scenarios 明细与 summary.scenarios 不符（明细 ${metrics.scenarioRows} 条 / 汇总 ${metrics.scenarios} 条），无法核对 check 级 SKIPPED（exit=${run.status}）`;
    }
    case "startup-single":
      return need(Boolean(report?.calls), "启动态单侧报告（calls）");
    case "startup-compare":
      return need(
        metrics.startupRowsOk === true && metrics.compareOk === true && metrics.realDiffs === 0 &&
        Number.isInteger(metrics.keysEqual) && metrics.keysEqual >= STARTUP_MIN_KEYS &&
        metrics.effectiveCompared === metrics.keysEqual && metrics.keysEqual + metrics.bothSkipped === metrics.keysCompared,
        "启动态对照报告 summary",
      );
    case "env-cleanup":
      return need(
        Number.isInteger(metrics.ok) && metrics.ok === metrics.rounds && metrics.crash === 0 && metrics.hang === 0,
        "env-cleanup 报告（ours 轮次）",
      );
    case "broker": {
      const rows = report?.rows;
      const rowsOk = Array.isArray(rows) && rows.length === BROKER_METHODS &&
        new Set(rows.map((row) => row?.method)).size === BROKER_METHODS &&
        rows.every((row) => typeof row?.method === "string" && row.method.length > 0 && typeof row.match === "boolean") &&
        rows.filter((row) => row.match).length === metrics.match && rows.filter((row) => !row.match).length === metrics.diff;
      return need(
        Number.isInteger(metrics.match) && metrics.diff === 0 && metrics.match === BROKER_METHODS && rowsOk,
        `broker 端到端报告（应为 ${BROKER_METHODS}/${BROKER_METHODS} MATCH 且明细行数一致）`,
      );
    }
    case "e2e-fork":
      return need(metrics.pass === true && metrics.exitCode === 0, "fork 链的 __E2E_JSON__ 通过标记与 exitCode=0");
    default:
      return `未知步骤 kind=${String(step.kind)} 缺少证据门（fail-closed）`;
  }
}

async function executeStep(step, arch, ctx, seq) {
  console.log(`\n▶ [${arch}] 域 ${step.domain} ${step.id} — ${step.title}`);
  const beforeActions = await settle(ctx);
  if (step.resetBefore && ctx.opts.desktopReset) beforeActions.push(...desktopReset(ctx));
  let fixtureDiagnostic = null;
  if (step.fixturesUp && ctx.opts.fixtures) {
    beforeActions.push("夹具已拉起（记事本 / 最小化窗口 / 资源管理器窗口）");
    const fixture = await fixturesUp(ctx);
    beforeActions.push(...fixture.actions);
    fixtureDiagnostic = fixture.diagnostic;
    // 采样点只有 win97 的 W14 真实元素用例在读；启动态（域 8）步骤同样会拉起这组夹具，但遮挡 / 缺窗与它无关。
    // 文案必须与探针行为一致：两种诊断下读采样点的用例都是「跳过、不记 MATCH」，由 coverageGaps 计缺口。
    if (fixtureDiagnostic) {
      const usesSamplePoint = step.kind === "win97";
      beforeActions.push(
        fixtureDiagnostic.missing === "notepad"
          ? usesSamplePoint
            ? "→ 依赖真实记事本元素的用例无从执行、不记 MATCH（fixture_missing，计入覆盖缺口）"
            : "→ 本步骤不使用记事本采样点：记事本缺失只留档、不计覆盖缺口"
          : usesSamplePoint
            ? "→ 依赖真实记事本元素的用例将记 SKIPPED 并计入覆盖缺口（fixture_occluded），不会在别人的窗口上得出 MATCH"
            : "→ 本步骤不使用记事本采样点，遮挡不影响执行、不计覆盖缺口",
      );
    }
  }
  if (beforeActions.length > 0) log(`  段前处理：${beforeActions.join("；")}`);
  const logPath = path.join(ctx.archOutDir, `${String(seq).padStart(2, "0")}-${step.id}.log`);
  const cwd = step.cwd ?? PACKAGE_ROOT;
  const notepadPid = ctx.fixtures.last?.onTop && ctx.fixtures.last.topPid;
  const args = step.kind === "win97" && ctx.fixtures.pids.has(notepadPid)
    ? [...step.args, "--fixture-notepad-pid", String(notepadPid)] : step.args;
  const commands = step.rebuiltArgs ? [args, step.rebuiltArgs] : [args];
  const commandLine = commands.map((argv) => [ctx.electron, step.tool, ...argv].join(" ")).join("\n");
  // 两侧顺序采同一套桌面夹具；报告路径分开。任一宿主失败即停止该步骤。
  let run;
  for (const argv of commands) {
    const next = await runProcess(ctx.electron, [step.tool, ...argv], {
      cwd,
      env: baseEnv(step.env ?? {}),
      timeoutMs: ctx.stepTimeoutMs,
    });
    run = run ? {
      ...next,
      stdout: `${run.stdout}\n${next.stdout}`,
      stderr: `${run.stderr}\n${next.stderr}`,
      durationMs: run.durationMs + next.durationMs,
      truncatedBytes: run.truncatedBytes + next.truncatedBytes,
    } : next;
    if (run.status !== 0 || run.timedOut || run.spawnError) break;
  }
  const afterActions = [];
  if (step.fixturesDown) afterActions.push(...fixturesDown(ctx));
  fs.writeFileSync(
    logPath,
    [
      `# verify-win-alignment 真机步骤日志`,
      `arch=${arch} domain=${step.domain} id=${step.id}`,
      `command=${commandLine}`,
      `cwd=${cwd}`,
      `env=${JSON.stringify(step.env ?? {})}`,
      `exit=${run.status} timedOut=${run.timedOut} durationMs=${run.durationMs}`,
      ``,
      run.stdout,
      run.stderr ? `\n--- stderr ---\n${run.stderr}` : "",
      run.truncatedBytes > 0 ? `\n（输出超限，截断 ${run.truncatedBytes} 字节）` : "",
    ].join("\n"),
  );
  const { metrics, report } = extractMetrics(step, run);
  let ok = run.status === 0 && !run.timedOut && !run.spawnError;
  let error = run.spawnError ? String(run.spawnError.message) : run.timedOut ? "步骤超时，已结束整棵进程树" : null;
  // 退出码 0 只是必要条件：没有留下可解析证据的步骤一律判失败（见 evidenceProblem）。
  const problem = ok ? evidenceProblem(step, run, metrics, report) : null;
  if (problem) {
    ok = false;
    error = `无证据: ${problem}`;
  }
  for (const line of `${run.stdout}\n${run.stderr}`.split(/\r?\n/)) {
    if (KEY_LINES.test(line.trim())) console.log(`  ${line.trim().slice(0, 220)}`);
  }
  const text = summaryText({ kind: step.kind, metrics });
  console.log(
    `  ${ok ? "PASS" : "FAIL"} ${step.id}（${(run.durationMs / 1000).toFixed(1)}s，exit=${run.status}${run.timedOut ? "，已超时并结束进程树" : ""}${run.spawnError ? `，spawn 失败: ${run.spawnError.message}` : ""}${problem ? `，${problem}` : ""}）${text ? ` — ${text}` : ""}`,
  );
  if (!ok) {
    console.log(`  日志: ${logPath}`);
    // 矩阵步骤先列逐格 DIFF 明细（比较器给的，只描述形状），再给探针输出的末尾。
    for (const line of metrics.matrixDiffs ?? []) console.log(`  ${line}`);
    for (const line of tailLines(`${run.stdout}\n${run.stderr}`, 15)) console.log(`  | ${line}`);
  }
  if (afterActions.length > 0) log(`  段后处理：${afterActions.join("；")}`);
  return {
    domain: step.domain,
    id: step.id,
    title: step.title,
    kind: step.kind,
    arch,
    ok,
    exitCode: run.status,
    timedOut: run.timedOut,
    error,
    evidence: problem ? null : ok ? text ?? "通过" : null,
    durationMs: run.durationMs,
    command: commandLine,
    env: step.env ?? {},
    log: logPath,
    report: step.report ?? null,
    ...(step.rebuiltReport ? { rebuiltReport: step.rebuiltReport } : {}),
    metrics,
    // executeStep 的实际调用路径：夹具诊断（遮挡 / 记事本缺失）只对 win97 计缺口（判定集中在 stepCoverageGaps，回归测试直接覆盖）。
    coverageGaps: stepCoverageGaps(step, metrics, fixtureDiagnostic),
    needsSamplePoint: step.kind === "win97",
    // 依赖记事本采样点的步骤在夹具就位后仍被遮挡（occluded）、或记事本窗口没出现（missing: "notepad"）时为结构化诊断
    // （否则 null）；summary.json 据此显式标出。
    fixture: fixtureDiagnostic,
    beforeActions,
    afterActions,
  };
}

async function runLiveArch(arch, input, opts, base) {
  const archOutDir = path.join(opts.out, arch);
  fs.mkdirSync(archOutDir, { recursive: true });
  const ctx = { ...base, archOutDir, electron: input.electron, fixtures: { pids: new Map(), explorerHwnds: [], last: null } };
  const only = opts.only ? new RegExp(opts.only) : null;
  const plan = buildLivePlan(arch, input, { archOutDir, rounds: opts.rounds }).filter((step) => !only || only.test(step.id));
  const results = [];
  const cleanup = [];
  try {
    for (const step of plan) results.push(await executeStep(step, arch, ctx, results.length + 1));
  } finally {
    // 收尾：无论成败、无论中途哪一步抛错，都尽力清掉本架构拉起的夹具与残留进程，不留靶窗给下一位使用者。
    // 清理动作自身失败只记录为「<动作>失败: …」（由 main 计入致命错误，最终判失败），不能再抛出去掩盖
    // 原始失败原因。
    const attempt = async (label, action) => {
      try {
        cleanup.push(...(await action()));
      } catch (err) {
        cleanup.push(`${label}失败: ${err.message}`);
      }
    };
    const killFixtures = () => fixturesDown(ctx);
    await attempt("settle", () => settle(ctx));
    await attempt("fixtures", killFixtures);
    if (opts.desktopReset) await attempt("desktop-reset", () => desktopReset(ctx));
    await attempt("settle-final", () => settle(ctx));
  }
  return { results, cleanup };
}

// ───────────────────────────── 汇总与报表 ─────────────────────────────

/** 按域聚合真机结果：某域在某架构下全部步骤通过才算 pass；没有步骤的记 not-run。 */
export function aggregateDomains(results, archs) {
  return DOMAINS.map((domain) => {
    const steps = results.filter((result) => result.domain === domain.id);
    const perArch = {};
    for (const arch of archs) {
      const mine = steps.filter((result) => result.arch === arch);
      perArch[arch] = mine.length === 0 ? "not-run" : mine.every((result) => result.ok) ? "pass" : "fail";
    }
    const statuses = Object.values(perArch);
    const status = statuses.every((s) => s === "not-run")
      ? "not-run"
      : statuses.includes("fail")
        ? "fail"
        : statuses.includes("not-run")
          ? "partial"
          : "pass";
    return { id: domain.id, title: domain.title, perArch, status };
  });
}

function statusLabel(status) {
  return { pass: "PASS", fail: "FAIL", partial: "PARTIAL", "not-run": "—" }[status] ?? status;
}

function shortDigest(digest) {
  return digest ? `${digest.slice(0, 16)}…` : "缺失";
}

/**
 * 覆盖率的范围注记（纯函数）。--only 只跑子集时覆盖率行原样写「覆盖率: 完整（无 SKIPPED）」，读起来像 9 域完整
 * （W17 补验复核第 6 条）：补跑单步 win97 的报告与全量报告在这一行上无法区分。summary.planScope 由 main 写入
 * （only、各架构计划步数与已执行步数）；任一架构的已执行步数小于计划步数就写明「仅覆盖已执行步骤」。
 * 返回空串 = 计划内的步骤全部执行。
 */
export function coverageScopeNote(summary) {
  const scope = summary.planScope;
  if (!scope) return "";
  const archs = Array.isArray(summary.archs) ? summary.archs : [];
  const perArch = archs.map((arch) => ({ arch, planned: scope.planned?.[arch], executed: scope.executed?.[arch] ?? 0 }));
  const short = perArch.filter((item) => !Number.isInteger(item.planned) || item.executed < item.planned);
  if (short.length === 0) return "";
  const list = short.map((item) => `${item.arch} ${item.executed}/${Number.isInteger(item.planned) ? item.planned : "?"}`).join("、");
  return scope.only
    ? `；--only 生效：仅覆盖已执行步骤 ${list}，未执行步骤不在本结论内`
    : `；仅覆盖已执行步骤 ${list}（计划内步骤未全部执行）`;
}

export function renderReport(summary) {
  const archs = summary.archs;
  const lines = [];
  lines.push("");
  lines.push("=== Win32 CUA 9 域验收表 · verify-win-alignment ===");
  lines.push(
    `模式: ${summary.mode}   宿主进程: ${summary.host.platform}/${summary.host.arch} node ${summary.host.node}` +
      `${summary.host.electron ? `（electron ${summary.host.electron}）` : ""}` +
      (summary.sessionId === null || summary.sessionId === undefined ? "" : `   会话: ${summary.sessionId}`),
  );
  lines.push(`输出目录: ${summary.outDir}`);
  for (const arch of archs) {
    const input = summary.inputs[arch];
    lines.push(
      `[${arch}] 待测 ${input.rebuilt}${input.rebuiltIsRuntimeDefault ? "（入库定版）" : ""}  PE ${input.rebuiltMachine ?? "缺失"}  sha256 ${shortDigest(input.rebuiltSha256)}`,
    );
    lines.push(
      `[${arch}] 官方 ${input.orig ?? "（无：静态段不对照官方，真机段不可用）"}${input.origSha256 ? `  sha256 ${shortDigest(input.origSha256)}` : ""}`,
    );
    if (summary.liveEnabled || summary.mode === "dry-run") {
      lines.push(
        `[${arch}] 宿主 ${input.electron}（Machine ${input.electronMachine ?? "缺失"}${input.electronExplicit ? "" : "，按 PROBE_ELECTRON / ZCODE_ELECTRON_PATH / 仓内 electron 自动解析"}）`,
      );
    }
  }
  lines.push("");
  lines.push("静态段（跨平台）");
  for (const check of summary.staticChecks) {
    lines.push(`  ${pad(check.id, 22)} ${check.pass ? "PASS" : "FAIL"}  ${check.detail ?? ""}`);
    for (const item of check.items ?? []) {
      if (!item.ok) lines.push(`      ✗ ${item.text}`);
    }
    for (const failure of check.failures ?? []) lines.push(`      ✗ ${failure}`);
    if (check.hint) lines.push(`      提示: ${check.hint}`);
    for (const line of check.outputTail ?? []) lines.push(`      | ${line}`);
  }
  if (summary.liveEnabled) {
    const stepCol = 36;
    // win97 行多出「用例 已执行/总数」与跳过数，列宽随之放宽
    const archCol = 62;
    lines.push("");
    lines.push("真机段（9 域）");
    for (const domain of summary.domains) {
      lines.push(`  域 ${domain.id}  ${domain.title}  →  ${statusLabel(domain.status)}`);
      const steps = summary.liveResults.filter((result) => result.domain === domain.id);
      const ids = [...new Set(steps.map((result) => result.id))];
      for (const id of ids) {
        const cell = (arch) => {
          const mine = steps.filter((result) => result.id === id && result.arch === arch);
          if (mine.length === 0) return "—";
          const result = mine[0];
          const text = summaryText(result);
          // ◐ = 步骤自身通过，但有 SKIPPED（覆盖不完整）：不能与「全部执行并匹配」的 ✓ 混为一谈。
          const mark = !result.ok ? "✗" : (result.coverageGaps ?? []).length > 0 ? "◐" : "✓";
          return `${mark}${text ?? (result.exitCode === 0 ? "通过" : `exit=${result.exitCode}`)}`;
        };
        lines.push(`      ${pad(id, stepCol)}${pad(cell(archs[0]), archCol)}${archs[1] ? cell(archs[1]) : ""}`);
      }
      if (ids.length === 0) lines.push("      （未执行）");
    }
    lines.push("      图例：✓ 通过且无 SKIPPED   ◐ 步骤通过但有 SKIPPED（覆盖不完整）   ✗ 失败   — 未执行");
    lines.push("");
    // 覆盖率结论行：不完整时写明缺口条数；逐条缺口紧随其后（arch / 步骤 / 文案）。
    // 「完整」只针对已执行的步骤：--only 子集或有步骤没跑到时必须带范围注记，不能读成 9 域完整。
    const gapCount = summary.coverage.gaps.length;
    const scopeNote = coverageScopeNote(summary);
    lines.push(`覆盖率: ${summary.coverage.complete ? `完整（无 SKIPPED${scopeNote}）` : `不完整（${gapCount} 项缺口${scopeNote}）`}`);
    for (const gap of summary.coverage.gaps) lines.push(`  ⚠ [${gap.arch}] ${gap.id}: ${gap.text}`);
  }
  lines.push("");
  // 结论行带出覆盖率状态：不带 --require-full-coverage 时覆盖不完整不改变 PASS / FAIL，只读结论行的人也必须看得到。
  const coverageNote =
    summary.liveEnabled && !summary.coverage.complete
      ? `   覆盖率 不完整（${summary.coverage.gaps.length} 项缺口${summary.options?.requireFullCoverage ? "，--require-full-coverage 判失败" : "，未要求完整：仅标注"}）`
      : "";
  lines.push(
    `总结论: ${summary.pass ? "PASS" : "FAIL"}${coverageNote}   静态 ${summary.staticChecks.filter((c) => c.pass).length}/${summary.staticChecks.length} 通过` +
      (summary.liveEnabled
        ? `   真机域 ${archs
            .map((arch) => {
              const mine = summary.domains.filter((d) => d.perArch[arch] === "pass");
              const gate = summary.domains.find((d) => d.id === 0)?.perArch[arch] ?? "not-run";
              return `${arch} ${mine.filter((d) => d.id >= 1).length}/${DOMAINS.length - 1}（静态门禁复核 ${statusLabel(gate)}）`;
            })
            .join(" / ")}`
        : "") +
      (summary.fatal.length > 0 ? `   致命错误 ${summary.fatal.length} 项` : ""),
  );
  for (const message of summary.fatal) lines.push(`  ✗ ${message}`);
  lines.push("");
  return lines.join("\n");
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function describePlan(plan, arch) {
  console.log(`\n[${arch}] 真机计划（${plan.length} 步，仅列出不执行）:`);
  for (const step of plan) {
    console.log(`  域 ${step.domain}  ${pad(step.id, 36)} ${step.tool} ${step.args.join(" ")}`);
    if (step.rebuiltArgs) console.log(`  域 ${step.domain}  ${pad(step.id, 36)} ${step.tool} ${step.rebuiltArgs.join(" ")}`);
  }
}

/**
 * 域 9 的 fork 链步骤（tools/e2e-fork-win.cjs）在运行时 `await import("@drora/drora-cua/broker")`：按 Node 的
 * 包解析规则从本包目录逐级向上找 node_modules/@drora/drora-cua，并取其 exports["./broker"] 的 import 入口。
 * 解析不到就在预检阶段给出可操作的原因——留到真机段才失败只能得到一句 "Cannot find package"
 * （W17 终验第 1 轮实测：暂存闭包缺 packages/zcode-cua 与 node_modules 联接，两条 fork 步骤 95ms 即 FAIL）。
 */
export function resolveBrokerEntry(packageRoot) {
  let dir = path.resolve(packageRoot);
  for (;;) {
    const pkgDir = path.join(dir, "node_modules", "@drora", "drora-cua");
    const manifest = readJsonQuiet(path.join(pkgDir, "package.json"));
    if (manifest) {
      const target = manifest.exports?.["./broker"];
      const relative = typeof target === "string" ? target : (target?.import ?? target?.default ?? null);
      const entry = typeof relative === "string" ? path.join(pkgDir, relative) : null;
      return { pkgDir, entry, exists: Boolean(entry && fs.existsSync(entry)) };
    }
    const parent = path.dirname(dir);
    if (parent === dir) return { pkgDir: null, entry: null, exists: false };
    dir = parent;
  }
}

/** 真机段预检：全部在动手之前完成，任何一项不满足都不进入真机执行。 */
function preflightLive(inputs, archs, opts = {}) {
  const fatal = [];
  const warnings = [];
  if (process.platform !== "win32") {
    fatal.push(`真机段只能在 Windows 上运行（当前 ${process.platform}）；静态段可跨平台执行`);
    return { fatal, warnings, sessionId: null };
  }
  if (/^[\\/]{2}[^\\/]+[\\/]/.test(PACKAGE_ROOT)) {
    // 实测根因（W17）：Electron ELECTRON_RUN_AS_NODE=1 对 UNC 共享上的 .mjs 主脚本会静默退出 0
    // 且无任何输出/报告，所有下层探针脚本必须从本地盘副本运行。
    fatal.push(
      `当前工具位于 UNC 共享路径（${PACKAGE_ROOT}）：Electron 宿主会静默空跑 UNC 主脚本；` +
        `请先用 run-win-privileged-matrix.ps1 -StageFrom "${PACKAGE_ROOT}" -OutDir <本地盘目录> -StageOnly 暂存到本地后再运行`,
    );
  }
  // 域 9 的 fork 链步骤依赖 @drora/drora-cua/broker 可解析（见 resolveBrokerEntry）；--only 未选中时不预检。
  const only = opts.only ? new RegExp(opts.only) : null;
  const forkPlanned = buildLivePlan(archs[0], inputs[archs[0]], { archOutDir: "x", rounds: 20 }).some(
    (step) => step.id.startsWith("e2e-fork") && (!only || only.test(step.id)),
  );
  if (forkPlanned) {
    const broker = resolveBrokerEntry(PACKAGE_ROOT);
    if (!broker.exists) {
      fatal.push(
        `域 9 的 fork 链步骤需要 @drora/drora-cua/broker（tools/e2e-fork-win.cjs 运行时动态 import），从 ${PACKAGE_ROOT} 逐级向上` +
          `未解析到可用的 ./broker 入口（${broker.pkgDir ? `包目录 ${broker.pkgDir} 的 exports 或入口文件缺失` : "无 node_modules/@drora/drora-cua"}）。` +
          `请用 run-win-privileged-matrix.ps1 -StageFrom 暂存完整闭包（含 packages/zcode-cua 与 node_modules 联接）后从暂存副本运行，或用 --only 排除 e2e-fork 步骤`,
      );
    }
  }
  // 查询不到真实会话号时无法证明在交互桌面，预检必须阻断。
  const { sessionId, problem } = checkDesktopSession();
  if (problem) fatal.push(problem);
  for (const arch of archs) {
    const input = inputs[arch];
    if (!input.rebuiltExists) fatal.push(`[${arch}] 待测产物不存在: ${input.rebuilt}`);
    else if (readPeMachine(input.rebuilt) !== PE_MACHINE[arch]) {
      fatal.push(`[${arch}] 待测产物 PE Machine ${formatMachine(readPeMachine(input.rebuilt))} 与架构不符`);
    }
    if (!input.orig) fatal.push(`[${arch}] 缺官方参照物: 请传 --orig-${arch} <官方 ax_native.node>（声明路径 ${input.origDeclared ?? "无"}）`);
    else if (input.rebuiltExists) {
      const official = fs.statSync(input.orig, { bigint: true });
      const rebuilt = fs.statSync(input.rebuilt, { bigint: true });
      // 统一验收直接采双侧矩阵，必须和独立入口一样拒绝同一份产物自比。
      if (official.dev === rebuilt.dev && official.ino === rebuilt.ino) {
        fatal.push(`[${arch}] 官方参照物与待测产物指向同一份文件`);
      }
    }
    if (!fs.existsSync(input.electron)) {
      fatal.push(`[${arch}] 宿主可执行文件不存在: ${input.electron}`);
    } else {
      const machine = readPeMachine(input.electron);
      if (machine !== PE_MACHINE[arch]) {
        fatal.push(
          `[${arch}] 宿主 PE Machine ${formatMachine(machine)} 与目标架构不符（预期 0x${PE_MACHINE[arch].toString(16)}）: ${input.electron}${input.electronExplicit ? "" : "（自动解析所得，请显式传 --electron-" + arch + "）"}`,
        );
      }
    }
  }
  return { fatal, warnings, sessionId };
}

function reserveOutputDir(explicit, stamp) {
  if (!explicit) {
    fs.mkdirSync(DEFAULT_OUT_ROOT, { recursive: true });
    return fs.mkdtempSync(path.join(DEFAULT_OUT_ROOT, `${stamp}-`));
  }
  fs.mkdirSync(explicit, { recursive: true });
  if (fs.readdirSync(explicit).length > 0) throw new UsageError(`输出目录非空（已有结果或其他文件）：${explicit}，请指定新的 --out`);
  // 独占标记在报告产生前占位，同一目录的并行重跑也不能覆盖首次结果。
  fs.writeFileSync(path.join(explicit, ".verify-win-alignment"), "", { flag: "wx" });
  return explicit;
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    if (err instanceof UsageError) {
      console.error(`${err.message}\n\n${HELP}`);
      return 2;
    }
    throw err;
  }
  if (opts.help) {
    console.log(HELP);
    return 0;
  }
  const archs = opts.arch === "both" ? [...ARCHS] : [opts.arch];
  const inputs = resolveInputs(opts, archs);
  const liveEnabled = opts.live && !opts.dryRun;
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
  const outDir = opts.dryRun
    ? opts.out ?? path.join(DEFAULT_OUT_ROOT, stamp)
    : reserveOutputDir(opts.out, stamp);
  opts.out = outDir;
  const summary = {
    schemaVersion: 1,
    tool: "verify-win-alignment",
    mode: opts.dryRun ? "dry-run" : liveEnabled ? "static+live" : "static",
    startedAt: new Date().toISOString(),
    finishedAt: null,
    host: {
      platform: process.platform,
      arch: process.arch,
      node: process.versions.node,
      electron: process.versions.electron ?? null,
      execPath: process.execPath,
    },
    archs,
    outDir,
    inputs: describeInputs(inputs, archs),
    options: {
      rounds: opts.rounds,
      stepTimeoutMinutes: opts.stepTimeoutMinutes,
      settleSeconds: opts.settleSeconds,
      desktopReset: opts.desktopReset,
      fixtures: opts.fixtures,
      requireFullCoverage: opts.requireFullCoverage,
      only: opts.only ?? null,
    },
    staticChecks: [],
    liveEnabled,
    sessionId: null,
    liveResults: [],
    domains: [],
    cleanup: [],
    coverage: { complete: true, gaps: [] },
    // { only, planned: {arch: 计划步数}, executed: {arch: 已执行步数} }；覆盖率行的范围注记依据（见 coverageScopeNote）
    planScope: null,
    fatal: [],
    pass: false,
  };

  console.log("=== verify-win-alignment（Windows CUA 9 域验收）===");
  console.log(`模式: ${summary.mode}   架构: ${archs.join("+")}   输出: ${outDir}`);
  if (liveEnabled) {
    console.log(
      "⚠ 真机段仅限专用测试桌面：W12–W16 探针会向桌面注入真实输入并拉起 / 关闭记事本等夹具窗口；" +
        "段间清理只结束本次运行新出现的探针与夹具进程。",
    );
  }

  let pre = { fatal: [], warnings: [], sessionId: null };
  if (opts.live) {
    pre = preflightLive(inputs, archs, opts);
    summary.sessionId = pre.sessionId;
    for (const warning of pre.warnings) log(`⚠ ${warning}`);
    for (const message of pre.fatal) console.error(`✗ 预检失败: ${message}`);
  }

  if (opts.dryRun) {
    for (const arch of archs) {
      const only = opts.only ? new RegExp(opts.only) : null;
      const plan = buildLivePlan(arch, inputs[arch], { archOutDir: path.join(outDir, arch), rounds: opts.rounds }).filter(
        (step) => !only || only.test(step.id),
      );
      describePlan(plan, arch);
    }
    summary.fatal = pre.fatal;
    summary.finishedAt = new Date().toISOString();
    return pre.fatal.length > 0 ? 2 : 0;
  }

  if (opts.live && pre.fatal.length > 0) {
    summary.fatal = pre.fatal;
    summary.finishedAt = new Date().toISOString();
    writeJson(path.join(outDir, SUMMARY_FILE), summary);
    console.error(`\n真机段预检未通过，未执行任何检查。summary: ${path.join(outDir, SUMMARY_FILE)}`);
    return 2;
  }

  log("── 静态段 ──");
  summary.staticChecks = runStaticChecks(inputs, archs);
  for (const check of summary.staticChecks) {
    console.log(`  ${check.pass ? "PASS" : "FAIL"} ${pad(check.id, 22)} ${check.detail ?? ""}`);
    for (const item of check.items ?? []) {
      if (!item.ok) console.log(`      ✗ ${item.text}`);
    }
    for (const failure of check.failures ?? []) console.log(`      ✗ ${failure}`);
    if (check.hint) console.log(`      提示: ${check.hint}`);
    for (const line of check.outputTail ?? []) console.log(`      | ${line}`);
  }

  if (liveEnabled) {
    log("── 真机段 ──");
    // 基线只取一次：此后出现的探针 / 夹具进程与资源管理器窗口都归本次运行负责清理。
    const baselineProcesses = listProcesses();
    const base = {
      opts,
      matchers: probeProcessMatchers(PACKAGE_ROOT),
      stepTimeoutMs: opts.stepTimeoutMinutes * 60_000,
      settleMs: opts.settleSeconds * 1000,
      baselinePids: new Map(baselineProcesses.map((proc) => [proc.pid, proc.created])),
      baselineExplorerHwnds: new Set(
        listWindows()
          .filter((win) => win.cls === "CabinetWClass")
          .map((win) => win.h),
      ),
    };
    for (const arch of archs) {
      try {
        const { results, cleanup } = await runLiveArch(arch, inputs[arch], opts, base);
        summary.liveResults.push(...results);
        summary.cleanup.push({ arch, actions: cleanup });
        for (const entry of cleanup) {
          if (/失败: /u.test(entry)) summary.fatal.push(`[${arch}] 收尾清理 ${entry}`);
        }
      } catch (err) {
        summary.fatal.push(`[${arch}] 真机段编排中断: ${err.message}`);
        break;
      }
    }
    summary.domains = aggregateDomains(summary.liveResults, archs);
    summary.coverage = collectCoverage(summary.liveResults);
    // 计划步数 vs 已执行步数：--only 子集或编排中断时，报告的「覆盖率」只对已执行步骤成立，覆盖率行据此带范围注记。
    summary.planScope = {
      only: opts.only ?? null,
      planned: Object.fromEntries(
        archs.map((arch) => [arch, buildLivePlan(arch, inputs[arch], { archOutDir: path.join(outDir, arch), rounds: opts.rounds }).length]),
      ),
      executed: Object.fromEntries(archs.map((arch) => [arch, summary.liveResults.filter((result) => result.arch === arch).length])),
    };
  }

  const staticPass = summary.staticChecks.every((check) => check.pass);
  // --only 只跑子集时，未执行的域（not-run）不计入失败；执行过的域必须全部 pass。
  const livePass = liveEnabled
    ? summary.domains.filter((domain) => domain.status !== "not-run").every((domain) => domain.status === "pass")
    : true;
  summary.pass = decidePass({
    staticPass,
    livePass,
    fatalCount: summary.fatal.length,
    coverageComplete: summary.coverage.complete,
    requireFullCoverage: opts.requireFullCoverage,
  });
  summary.finishedAt = new Date().toISOString();
  summary.durationMs = Date.parse(summary.finishedAt) - Date.parse(summary.startedAt);

  fs.mkdirSync(outDir, { recursive: true });
  const report = renderReport(summary);
  writeJson(path.join(outDir, SUMMARY_FILE), summary);
  fs.writeFileSync(path.join(outDir, "report.txt"), `${report}\n`);
  console.log(report);
  console.log(`summary.json 与 report.txt 已写入: ${outDir}`);
  return summary.pass ? 0 : 1;
}

const isEntry = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isEntry) {
  main().then(
    (code) => process.exit(code),
    (err) => {
      console.error(`[verify-win-alignment] FATAL: ${err?.stack ?? err}`);
      process.exit(2);
    },
  );
}
