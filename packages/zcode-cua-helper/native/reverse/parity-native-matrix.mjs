// 两侧分别运行 probe-matrix.mjs，按其调用目录逐格核对。
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { isDeepStrictEqual, promisify } from "node:util";
import { resolveAddonPaths, workerLaunch } from "./parity/win-parity-isolated-results.mjs";

const runFile = promisify(execFile);
const object = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const keys = (v) => Object.keys(v).sort();
const id = (v) => Number.isSafeInteger(v) && v > 0;
const textOrNull = (v) => v === null || typeof v === "string";
const rect = (v) =>
  Array.isArray(v) && v.length === 4 && v.every(Number.isFinite) && v[2] >= 0 && v[3] >= 0;
const app = (v) =>
  object(v) &&
  id(v.pid) &&
  id(v.window_id) &&
  typeof v.active === "boolean" &&
  ["bundle_id", "name", "aumid"].every((k) => textOrNull(v[k]));
const element = (v) =>
  object(v) &&
  /^(rt|ptr):\d+:.+:generation:\d+$/.test(v.ref ?? "") &&
  typeof v.role === "string" &&
  rect(v.bounds) &&
  typeof v.enabled === "boolean" &&
  typeof v.focused === "boolean" &&
  typeof v.editable === "boolean" &&
  Array.isArray(v.actions) &&
  v.actions.every((action) => typeof action === "string") &&
  textOrNull(v.title) &&
  textOrNull(v.value);
const probeWindow = (v) =>
  object(v) &&
  id(v.windowId) &&
  id(v.ownerPid) &&
  ["x", "y", "width", "height"].every((key) => Number.isFinite(v.bounds?.[key])) &&
  v.bounds.width > 0 &&
  v.bounds.height > 0 &&
  [0, 1].includes(v.layer) &&
  v.onScreen === true &&
  typeof v.acceptsLeftMouseDown === "boolean" &&
  typeof v.ownerActive === "boolean" &&
  textOrNull(v.ownerBundleId) &&
  textOrNull(v.title) &&
  v.ownerName === v.title;

export function readMatrixCatalog(source) {
  // 探针目录每行一个数组声明。解析失败就停止，避免探针和验收器各维护一份格清单。
  const declaration = source.match(/^const matrix = \{\r?\n([\s\S]*?)^\};/m)?.[1];
  const catalog = Object.create(null);
  for (const line of declaration?.trim().split(/\r?\n/) ?? []) {
    const row = /^\s*(\w+):\s*(\[.*\]),\s*$/.exec(line);
    if (!row || Object.hasOwn(catalog, row[1])) throw new Error("矩阵目录声明无法解析");
    const forms = JSON.parse(row[2]);
    const args = forms.map((form) => JSON.stringify(form));
    if (!forms.length || !forms.every(Array.isArray) || new Set(args).size !== args.length) {
      throw new Error(`矩阵目录存在空或重复调用形态：${row[1]}`);
    }
    catalog[row[1]] = args;
  }
  if (!Object.keys(catalog).length) throw new Error("矩阵目录声明为空或缺失");
  return catalog;
}

function compareWindowLists(a, b) {
  if (![a, b].every((rows) => Array.isArray(rows) && rows.every(probeWindow))) return false;
  const index = (rows) => new Map(rows.map((v) => [v.windowId, v]));
  const ai = index(a);
  const bi = index(b);
  if (ai.size !== a.length || bi.size !== b.length || a.length !== b.length) return false;
  const shared = a.filter((v) => bi.has(v.windowId));
  // 桌面枚举允许既有的一个对称瞬态差；若有窗，至少要观测到一个共享身份。
  if (a.length - shared.length > 1 || (a.length > 0 && !shared.length)) return false;
  return shared.every((v) => {
    const other = bi.get(v.windowId);
    return (
      isDeepStrictEqual(keys(v), keys(other)) &&
      isDeepStrictEqual(keys(v.bounds), keys(other.bounds)) &&
      v.ownerPid === other.ownerPid &&
      v.ownerBundleId === other.ownerBundleId &&
      v.layer === other.layer &&
      v.acceptsLeftMouseDown === other.acceptsLeftMouseDown
    );
  });
}

function compareAppLists(a, b) {
  if (a === null || b === null) return a === b; // 非交互会话启动态门禁。
  if (![a, b].every((rows) => Array.isArray(rows) && rows.every(app))) return false;
  const project = (rows) =>
    rows.map((v) => JSON.stringify([v.pid, v.bundle_id, v.aumid, keys(v)])).sort();
  return isDeepStrictEqual(project(a), project(b));
}

function compareElement(a, b) {
  if (a === null || b === null) return a === b;
  if (a?.axError || b?.axError) {
    return ["invalid_target", "ax_unavailable"].includes(a?.axError) && isDeepStrictEqual(a, b);
  }
  if (!element(a) || !element(b)) return false;
  const stable = (v) => ({
    ...v,
    ref: v.ref.replace(/:generation:\d+$/, ":generation:<n>").replace(/^(ptr:\d+:).*/, "$1<ptr>"),
  });
  return isDeepStrictEqual(stable(a), stable(b));
}

const dynamicChecks = {
  cursorPoint: (a, b) =>
    [a, b].every((p) => object(p) && Number.isFinite(p.x) && Number.isFinite(p.y)) &&
    isDeepStrictEqual(keys(a), keys(b)) &&
    Math.abs(a.x - b.x) <= 80 &&
    Math.abs(a.y - b.y) <= 80,
  listApplications: compareAppLists,
  listWindows: (a, b) =>
    (a === null && b === null) ||
    (Array.isArray(a) && a.length === 0 && Array.isArray(b) && b.length === 0), // 目录仅传非数字 PID。
  screenCaptureProbeWindows: compareWindowLists,
  readClipboardTextAsync: (a, b) =>
    object(a) &&
    isDeepStrictEqual(a, b) &&
    (a.ok === true
      ? keys(a).join() === "ok,text" && typeof a.text === "string"
      : a.ok === false &&
        keys(a).join() === "error,ok" &&
        typeof a.error === "string" &&
        a.error !== ""),
  elementAtPoint: compareElement,
  // 目录里的 PID/AUMID 全是缺省、类型错误或不存在的靶进程。
  activateApplicationByAumid: (a, b) => a === null && b === null,
  activateApplication: (a, b) => a === false && b === false,
  applicationIconPngAsync: (a, b) => a === null && b === null,
  captureApp: (a, b) => a === null && b === null,
  isTargetElevated: (a, b) => a === false && b === false,
};

export function compareMatrixCell(fn, orig, rebuilt) {
  if (![orig, rebuilt].every(object) || orig.thrown !== rebuilt.thrown) return false;
  if (orig.thrown === true) {
    return (
      typeof orig.name === "string" &&
      typeof orig.message === "string" &&
      isDeepStrictEqual(orig, rebuilt)
    );
  }
  if (
    orig.thrown !== false ||
    keys(orig).join() !== "thrown,value" ||
    keys(rebuilt).join() !== "thrown,value" ||
    typeof orig.value !== "string" ||
    typeof rebuilt.value !== "string"
  )
    return false;
  if (!Object.hasOwn(dynamicChecks, fn)) return isDeepStrictEqual(orig, rebuilt);
  try {
    return dynamicChecks[fn](JSON.parse(orig.value), JSON.parse(rebuilt.value));
  } catch {
    return false;
  }
}

export function compareMatrixReports(orig, rebuilt, catalog) {
  if (![orig, rebuilt].every(object)) throw new Error("矩阵报告格式错误");
  let cells = 0;
  let expected = 0;
  const diffs = [];
  for (const fn of new Set([
    ...Object.keys(catalog),
    ...Object.keys(orig),
    ...Object.keys(rebuilt),
  ])) {
    const declared = new Set(Object.hasOwn(catalog, fn) ? catalog[fn] : []);
    expected += declared.size;
    const forms = (r) => (object(r[fn]) ? keys(r[fn]).filter((k) => k !== "missing") : []);
    const a = forms(orig);
    const b = forms(rebuilt);
    const observed = new Set([...a, ...b]);
    cells += observed.size;
    for (const args of new Set([...declared, ...observed])) {
      if (
        !declared.has(args) ||
        !a.includes(args) ||
        !b.includes(args) ||
        !compareMatrixCell(fn, orig[fn]?.[args], rebuilt[fn]?.[args])
      )
        diffs.push({ fn, args });
    }
    if (!declared.size && !observed.size) diffs.push({ fn, args: "<未声明的导出>" });
    if (
      observed.size &&
      [orig, rebuilt].some((report) => Object.hasOwn(report[fn] ?? {}, "missing"))
    ) {
      diffs.push({ fn, args: "<报告同时包含 missing 和格值>" });
    }
  }
  return {
    cells,
    expected,
    diffs,
    exitCode: Number(!cells || cells !== expected || diffs.length > 0),
  };
}

async function main() {
  const paths = await resolveAddonPaths(import.meta.dirname);
  const probe = join(import.meta.dirname, "probe-matrix.mjs");
  const catalog = readMatrixCatalog(await readFile(probe, "utf8"));
  const dir = await mkdtemp(join(tmpdir(), "cua-parity-matrix-"));
  try {
    const run = async (side) => {
      const out = join(dir, `${side}.json`);
      const { args, env } = workerLaunch(paths[side]);
      try {
        await runFile(process.execPath, [probe, ...args, out], {
          env,
          windowsHide: true,
          timeout: 120000,
        });
      } catch (error) {
        throw new Error(
          `${side} addon 不可加载或矩阵探针失败（${error.code ?? error.signal ?? error.name}）`,
        );
      }
      return JSON.parse(await readFile(out, "utf8"));
    };
    const orig = await run("orig");
    const rebuilt = await run("rebuilt");
    const { cells, expected, diffs, exitCode } = compareMatrixReports(orig, rebuilt, catalog);
    for (const { fn, args } of diffs) console.log(`DIFF ${fn}${args}`);
    console.log(
      `\n输入×输出矩阵（${exitCode ? "失败" : "通过"}） (${cells} 格, 目录 ${expected} 格, 结构差异 ${diffs.length})`,
    );
    return exitCode;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  try {
    process.exitCode = await main();
  } catch (error) {
    console.error(`[parity-native-matrix] ${error.message}`);
    process.exitCode = 1;
  }
}
