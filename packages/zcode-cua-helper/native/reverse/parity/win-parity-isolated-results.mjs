import { stat } from "node:fs/promises";
import { resolve } from "node:path";
import process from "node:process";
import { isDeepStrictEqual } from "node:util";

export async function resolveAddonPaths(
  root,
  { platform = process.platform, arch = process.arch, env = process.env } = {},
) {
  if (platform !== "win32") throw new Error(`平台不支持：需要 Windows（当前 ${platform}）`);
  const official =
    env.AX_NATIVE_ORIG ?? (arch === "x64" && resolve(root, "baseline/official-4.2.0-win-x64.node"));
  const entries = [
    ["官方参照物", official ?? ""],
    [
      "重编译 addon",
      env.AX_NATIVE_REBUILT ?? resolve(root, "out", arch, "Release/ax_native_win.node"),
    ],
  ];
  const files = await Promise.all(
    entries.map(async ([label, candidate]) => {
      const path = candidate && resolve(candidate);
      const info = path && (await stat(path, { bigint: true }).catch(() => null));
      if (!info || !info.isFile())
        throw new Error(`${label}缺失：${path || "请设置 AX_NATIVE_ORIG"}`);
      return { path, info };
    }),
  );
  const [orig, rebuilt] = files;
  if (orig.info.dev === rebuilt.info.dev && orig.info.ino === rebuilt.info.ino) {
    throw new Error("官方参照物与重编译 addon 指向同一份文件");
  }
  return { orig: orig.path, rebuilt: rebuilt.path };
}

export function workerLaunch(addonPath, env = process.env) {
  // Windows 环境变量不区分大小写，也不能继承带预加载参数的 NODE_OPTIONS。
  const addonEnv = /^(?:AX_NATIVE_(?:ORIG|REBUILT)|(?:ZCODE|DRORA)_CUA_.*ADDON.*|NODE_OPTIONS)$/i;
  return {
    args: [addonPath],
    env: Object.fromEntries(Object.entries(env).filter(([key]) => !addonEnv.test(key))),
  };
}

export function expectedBoolean(orig, rebuilt, expected) {
  return typeof expected === "boolean" && orig === expected && rebuilt === expected;
}

// CI runner 自身的辅助进程会在两次枚举之间进出（W6 2026-11-15，CI run 43685502935：orig 与 rest 两次枚举之间，
// hosted-compute-agent 恰好在一侧消失），不是 addon 的能力差。能力套件与输入×输出矩阵共用这一条模式：命中的条目
// 从两侧集合里都摘掉再比，其余差维持恒等要求。按应用条目的可执行路径匹配。
export const CI_RUNNER_NOISE_PATTERN =
  /github[\\/]hostedcomputeagent|github-actions|[\\/]runneradmin[\\/]|[\\/]actions-runner[\\/]|runner\.(worker|service|listener)\.exe/i;

// 夹具检查的三种结局：两侧都有夹具就比较；两侧都没有记 SKIP（覆盖缺口，严格模式下非零退出）；只有一侧没有判 DIFF。
// 只缺一侧不是「夹具不可得」而是两侧行为不一致——桌面是两侧共用的，同一时刻同一坐标一侧取到元素、另一侧取不到，
// 或者一侧枚举得到窗口而另一侧枚举不到。
// 修复原因（2026-12-12，台账 114 返修，第一次独立复核查出）：此前任一侧缺夹具都记 SKIP，而 CI 的能力套件按默认模式
// 运行、SKIP 不计退出码——官方在同一坐标取到元素、我方返回 null 或 axError 时，4 条元素对齐检查全部记 SKIP，作业照样
// 退出 0。改写成显式 SKIP 之前的旧入口（if (ea && eb) 之外的键集合比较）对这种情形是判红的。
export function fixtureChecks(orig, rebuilt, checks) {
  const missing = [orig == null && "官方", rebuilt == null && "我方"].filter(Boolean);
  return Object.entries(checks).map(([name, compare]) => {
    if (!missing.length) return { name, status: compare(orig, rebuilt) ? "MATCH" : "DIFF" };
    return missing.length === 2
      ? { name, status: "SKIP", detail: "官方 / 我方 夹具不可得" }
      : { name, status: "DIFF", detail: `只有${missing[0]}一侧夹具不可得（两侧行为不一致）` };
  });
}

// elementAtPoint 这类「可能取不到」的返回值的四种结局。axError 键按有没有这个自有属性判，不看真值。
export function elementOutcomeKind(value) {
  if (value === null) return "null";
  if (value === undefined) return "undefined";
  return typeof value === "object" && Object.hasOwn(value, "axError") ? "axError" : "element";
}

// 「结果种类」一行：先比结局种类；错误封套与空值整体深比较，元素交给后面的夹具行比。
// 修复原因（2026-12-12，台账 114 第二轮返修，第二次独立复核查出）：上一轮的「结果种类」按真值取 axError、再把错误码
// 转成字符串比较——官方 {ok:false, axError:'invalid_target'} 对我方 {axError:'invalid_target'}（缺 ok）、字符串错误码对
// 数组错误码、ok:false 对 ok:true、null 对 undefined，都判成同一种结局，随后 4 条夹具行记 SKIP，默认门禁放行。
// 整体深比较与矩阵的 compareElement 同口径（键序不算差）。
export function sameElementOutcome(orig, rebuilt) {
  const kind = elementOutcomeKind(orig);
  if (kind !== elementOutcomeKind(rebuilt)) return false;
  return kind === "element" || isDeepStrictEqual(orig, rebuilt);
}

// 诊断输出只描述形状，不复述内容：字符串给长度（剪贴板文本、元素值、窗口标题、可执行路径都不进日志），数字与布尔给原值
//（坐标、边界、PID），数组给前几项与条数，对象按键递归；axError／error 是错误码，给原值（截 80 个字符）。
// 修复原因（2026-12-12，台账 114 第二轮返修，第二次独立复核查出）：矩阵的 DIFF 明细原先复述原值的前 160 个字符，
// 第 17 步的 listApplications 异常把两侧应用结果整个序列化——会把真实剪贴板内容和界面内容写进 CI 日志。
// 能力套件与矩阵共用这一处。
const CODE_KEYS = new Set(["axError", "error"]);
export function describeShape(value, key, depth = 0) {
  if (value === null) return "null";
  if (value === undefined) return "undefined";
  if (typeof value === "string") {
    return key !== undefined && CODE_KEYS.has(key) ? JSON.stringify(value.slice(0, 80)) : `字符串(${value.length})`;
  }
  if (typeof value !== "object") return String(value);
  if (Array.isArray(value)) {
    const head = value.slice(0, 3).map((item) => describeShape(item, undefined, depth + 1));
    return `[${head.join(", ")}${value.length > 3 ? `, …共 ${value.length} 项` : ""}]`;
  }
  if (depth > 3) return "对象";
  const names = Object.keys(value);
  const entries = names.slice(0, 16).map((name) => `${name}: ${describeShape(value[name], name, depth + 1)}`);
  return `{${entries.join(", ")}${names.length > 16 ? ", …" : ""}}`;
}

export function summarizeChecks(rows, strict) {
  const match = rows.filter((row) => row.status === "MATCH").length;
  const diff = rows.filter((row) => row.status === "DIFF").length;
  const skipped = rows.filter((row) => row.status === "SKIP").length;
  return {
    match,
    diff,
    skipped,
    exitCode: Number(
      !match || !!diff || (strict && !!skipped) || match + diff + skipped !== rows.length,
    ),
  };
}

// 目录大小——与目录同处维护，工具自检与统一验收器的证据门共用这一个出处。
//（S1 返修：验收器此前把 57 / 39 写死在另一个文件里，目录一变就对不上。）
// 口径（逐行清点 parity-native.mjs 的 compare）：
//   31 个单次检查 + 18 个非法调用校验 + UIPI 模式行 + 2 个 readElement 回环行 + 6 个夹具行；
//   UIPI 模式行：默认 self / bogus 共 2 行，high 另加 explorer / pid 4，medium 另加 High IL target。
//   31 里有 1 行是 elementAtPoint(10,10) 的「结果种类」（元素／带 axError 键的错误封套／null／undefined，封套整体比较），
//   2026-12-12 加（台账 114 返修）：两侧都带 axError 而错误码不同，原先会落进夹具行的 SKIP。
// 写路径全量：完整路径 42 行；夹具缺失的分支以 SKIP 行占位、行数不变，
// 只有「记事本靶窗始终未出现」会提前返回 1 行。
export const READ_ONLY_CATALOG_SIZE = Object.freeze({ default: 59, high: 61, medium: 60 });
export const FULL_CATALOG_SIZE = 42;

export function uipiCatalogKey(env = process.env) {
  return env.CUA_UIPI_MODE === "high" || env.CUA_UIPI_MODE === "medium" ? env.CUA_UIPI_MODE : "default";
}

// expected：该模式下应执行的行数（目录大小）。给了就必须对上——少了说明有检查项没跑到（静默缩水），
// 多了说明目录常量没跟上实现；两种情况都非零退出。
export function reportChecks(results, title, { expected } = {}) {
  const strict =
    process.argv.includes("--require-full-coverage") ||
    process.env.CUA_REQUIRE_FULL_COVERAGE === "1";
  const { match, diff, skipped } = summarizeChecks(results, strict);
  const catalogComplete = expected === undefined || results.length === expected;
  if (!catalogComplete) {
    console.error(`目录不完整：执行 ${results.length} 行，目录 ${expected} 项`);
  }
  console.log(`\n${title}：${match} MATCH / ${diff} DIFF / ${skipped} SKIP（覆盖缺口 ${skipped}）`);
  return Number(!match || !!diff || (strict && !!skipped) || !catalogComplete);
}

export function recordCheck(results, { name, status, detail }) {
  results.push({ name, status, detail });
  console.log(`${status.padEnd(5)} ${name}${detail && status !== "MATCH" ? `  → ${detail}` : ""}`);
}

export function findOwnedWindow(windows, pid) {
  // Win11 记事本可能转发给已有进程。只有启动句柄的 PID 才能登记和清理。
  if (!Number.isSafeInteger(pid) || pid <= 0) return undefined;
  return windows?.find(
    (window) =>
      window.ownerPid === pid && Number.isSafeInteger(window.windowId) && window.windowId > 0,
  );
}
