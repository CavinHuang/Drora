#!/usr/bin/env node
/**
 * Windows CUA 原生插件「退出状态矩阵」探针（probe-win-exit-states.mjs；win 规格 §17.4.4 第 2 条，台账 116 第三块）。
 *
 * Helper 的正常收尾是 process.exit(0)，这条路径不运行 env 清理钩子。本探针让插件的某个状态留在进程里
 * （元素缓存非空／ProvidedPaste 接管未收尾／Ghost 覆盖窗线程在跑），再显式退出或让事件循环自然走完，看退出码。
 * 一进程一格；被测插件从不卸载，退出前不做任何清理调用。
 *
 * 每格的结局只有四种，状态没有真正到达的格子永远不算通过：
 *   ok      退出码 0，且报告证明状态到达了
 *   crash   状态到达了，退出码非 0（或被信号终止）
 *   hang    超过 --timeout-ms 没有退出
 *   invalid 状态没有到达（靶窗没起来、ghostInit 返回 false、接管失败…）、没有报告、或子进程加载的不是指定文件
 *
 * 退出码：0＝本方没有「多出来的」崩溃（不带参照件时＝每一格都是 ok）；1＝有本仓多出来的 crash 或 hang；
 *        2＝有 invalid（矩阵没有跑全，不能判通过）或参数错。
 * --record-only 只记录不判（跑修复前的件时用）：除 invalid 外退出码为 0。
 *
 * 宿主（以 ELECTRON_RUN_AS_NODE=1 起子进程的那个 Electron）按这个顺序取第一个存在的：--electron、环境变量
 * PROBE_ELECTRON、环境变量 ZCODE_ELECTRON_PATH、仓库根的 node_modules/electron/dist/electron.exe
 * （与 tools/e2e-fork-win.cjs 的缺省 command 同源）。都没有就报错退出；本探针自己就是 Electron 起的例外
 * （宿主就是它）。JSON 报告的 summary.probeSha256 是本探针文件自己的 sha256。
 *
 * 用法：
 *   node probe-win-exit-states.mjs --addon <ax_native.node> [--electron <exe>] [--out report.json] [--reports-dir <dir>]
 *        [--only load,windows,atpoint,ghostinit,ghost,ghosthide,paste,all] [--timeout-ms 30000] [--label <text>]
 *        [--record-only] [--compare-with <official.node>]
 * --compare-with 先跑参照件、再跑本方，本方的格逐格对照参照件的同一格（win 规格 §17.4.4 第 2 条）：
 * 本方崩的格，只有参照件同一格也崩、且退出码相同，才不计失败——官方自己也崩的格（启动过 Ghost 覆盖窗线程后
 * 显式退出是 0xC0000409），对齐的要求是相同；参照件不崩而本方崩、崩的退出码不同、挂起、状态没到达，一律失败。
 */

import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const SELF_PATH = fileURLToPath(import.meta.url);
const PROBE_NAME = "probe-win-exit-states";
// 3：修掉一处误判——ghosthide 两格「收尾时光标已收起」被当成没有到达（见 reachGhostState）。
const PROBE_VERSION = 3;
export const CHILD_MARK = `${PROBE_NAME}/child`;
export const STATES = [
  "load",
  "windows",
  "atpoint",
  "ghostinit",
  "ghost",
  "ghosthide",
  "paste",
  "all",
];
export const EXIT_KINDS = ["exit", "natural"];
const STATE_SET = new Set(STATES);

export function parseCliArgs(argv) {
  const opts = {
    addon: undefined,
    compareWith: undefined,
    electron: undefined,
    out: undefined,
    reportsDir: undefined,
    only: "",
    timeoutMs: 30000,
    label: "",
    recordOnly: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    const value = (name) => {
      const v = argv[i + 1];
      if (v === undefined || v.startsWith("--")) throw new Error(`参数 ${name} 缺少取值`);
      i += 1;
      return v;
    };
    if (a === "--addon") opts.addon = value(a);
    else if (a === "--compare-with") opts.compareWith = value(a);
    else if (a === "--electron") opts.electron = value(a);
    else if (a === "--out") opts.out = value(a);
    else if (a === "--reports-dir") opts.reportsDir = value(a);
    else if (a === "--only") opts.only = value(a);
    else if (a === "--timeout-ms") opts.timeoutMs = Number(value(a)) || 0;
    else if (a === "--label") opts.label = value(a);
    else if (a === "--record-only") opts.recordOnly = true;
    else throw new Error(`未知参数: ${a}`);
  }
  if (!opts.addon) throw new Error("缺少 --addon");
  if (!(opts.timeoutMs > 0)) throw new Error("--timeout-ms 必须是正整数");
  return opts;
}

// 全部格子：状态 × 退出方式。--only 只挑状态，两种退出方式都跑。
export function buildCases(only) {
  const wanted = only
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const unknown = wanted.filter((s) => !STATE_SET.has(s));
  if (unknown.length > 0) throw new Error(`--only 里有未知状态: ${unknown.join(", ")}`);
  const states = wanted.length > 0 ? STATES.filter((s) => wanted.includes(s)) : [...STATES];
  const cases = [];
  for (const state of states) for (const exitKind of EXIT_KINDS) cases.push({ state, exitKind });
  return cases;
}

// 每一格实际要让哪些状态活着："all" 展开成 atpoint＋ghost＋paste。
export const expandState = (state) => (state === "all" ? ["atpoint", "ghost", "paste"] : [state]);

// 只看子进程报告里的原始事实，判断这一格要求的状态是否真的到达了。
export function judgeReached(states, reached) {
  const problems = [];
  if (reached?.load?.ok !== true) problems.push("插件没有加载成功");
  const target = reached?.target;
  const hasTargetWindow =
    target?.ok === true && Array.isArray(target.windows) && target.windows.length > 0;
  if (states.includes("windows") && !hasTargetWindow) problems.push("靶窗没有起来");
  if (states.includes("atpoint")) {
    if (!hasTargetWindow) problems.push("靶窗没有起来，元素网格扫描做不了");
    const point = reached?.atpoint;
    if (point?.ok !== true || !(point.count >= 1))
      problems.push("elementAtPoint 没有登记到靶窗进程的任何元素");
  }
  const ghostKind = states.find((s) => s === "ghostinit" || s === "ghost" || s === "ghosthide");
  if (ghostKind) {
    const ghost = reached?.ghost;
    if (ghost?.ok !== true)
      problems.push(`Ghost 覆盖窗线程没有就绪（${ghost?.error ?? "没有记录"}）`);
    else if (ghost.ready !== true) problems.push("ghostState().ready 不是 true");
    if (ghostKind !== "ghostinit" && ghost?.shown !== true)
      problems.push("ghostState().shown 不是 true：光标没有显示");
    if (ghostKind === "ghosthide" && ghost?.hidden !== true)
      problems.push("ghostHide 之后光标仍在显示");
  }
  if (states.includes("paste")) {
    const paste = reached?.paste;
    if (paste?.ok !== true)
      problems.push(`ProvidedPaste 没有接管成功（${paste?.error ?? "没有记录"}）`);
  }
  return { ok: problems.length === 0, problems };
}

// 一格的结局。report 是子进程写的报告（没有就是 null）；expectedSha 是父进程对插件文件算的 sha256。
export function classifyCell({ exitCode, signal, timedOut, report, expectedSha, states }) {
  if (timedOut) return { status: "hang", why: "超过时限没有退出" };
  if (report === null || report === undefined)
    return {
      status: "invalid",
      why: "没有报告：插件没有加载成功，或在让状态到达的过程中进程就退出了",
    };
  if (report.probe !== CHILD_MARK) return { status: "invalid", why: "报告不是本探针的子进程写的" };
  if (expectedSha && report.addonSha256 !== expectedSha)
    return {
      status: "invalid",
      why: `子进程加载的不是指定的插件文件（sha256 ${report.addonSha256}）`,
    };
  const judged = judgeReached(states, report.reached);
  if (!judged.ok)
    return { status: "invalid", why: `状态没有真正到达：${judged.problems.join("；")}` };
  if (signal) return { status: "crash", why: `被信号 ${signal} 终止` };
  if (exitCode === 0) return { status: "ok", why: "" };
  const hex =
    typeof exitCode === "number"
      ? `0x${(exitCode >>> 0).toString(16).toUpperCase().padStart(8, "0")}`
      : "";
  return { status: "crash", why: `退出码 ${exitCode}${hex ? `（${hex}）` : ""}` };
}

// 本仓的每一格对照参照件的同一格定性（返回与 oursCells 等长、同序的数组）：
//   same   本仓崩，参照件同一格也崩、且退出码（或终止信号）相同——参照件自己也崩的格，对齐的要求是相同
//   better 参照件崩，本仓是 ok
//   worse  本仓崩，而参照件这一格不崩、崩的退出码不同，或者没有对照
// 挂起与状态没到达的格不参与对照：那永远是本仓自己的问题。referenceCells 为 null 表示没有参照件。
export function relateCells(oursCells, referenceCells) {
  const reference = new Map((referenceCells ?? []).map((c) => [c.name, c]));
  const exitKey = (c) => (c.signal ? `signal:${c.signal}` : `code:${c.exitCode}`);
  return oursCells.map((cell) => {
    const ref = reference.get(cell.name);
    if (cell.status === "crash")
      return ref?.status === "crash" && exitKey(ref) === exitKey(cell) ? "same" : "worse";
    if (cell.status === "ok" && ref?.status === "crash") return "better";
    return null;
  });
}

// relations 是 relateCells 的结果；不带参照件跑时不传（undefined），那时崩的格全都算本仓多出来的。
export function decideVerdict(counts, { recordOnly, relations }) {
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const compared = relations !== undefined;
  const same = compared ? relations.filter((r) => r === "same").length : 0;
  const better = compared ? relations.filter((r) => r === "better").length : 0;
  // same 只会出现在本仓崩的格上，所以不会多过 counts.crash。
  const worse = counts.crash - same;
  const extra = compared
    ? `；对照参照件：本仓崩而参照件同格同退出码 ${same} 格，参照件崩而本仓不崩 ${better} 格，本仓多出来的 ${worse} 格`
    : "";
  const detail = `${total} 格：ok=${counts.ok} crash=${counts.crash} hang=${counts.hang} invalid=${counts.invalid}${extra}`;
  if (recordOnly) return { exitCode: counts.invalid > 0 ? 2 : 0, text: `RECORD-ONLY（${detail}）` };
  if (counts.invalid > 0)
    return {
      exitCode: 2,
      text: `INVALID（${detail}；有格子状态没有到达，矩阵没有跑全，不能判通过）`,
    };
  if (total === 0) return { exitCode: 2, text: "INVALID（一格都没有跑）" };
  if (worse > 0 || counts.hang > 0) return { exitCode: 1, text: `FAIL（${detail}）` };
  return { exitCode: 0, text: `PASS（${detail}）` };
}

const emptyCounts = () => ({ ok: 0, crash: 0, hang: 0, invalid: 0 });

// 让 Ghost 覆盖窗线程到达这一格要求的状态，返回写进报告的记录；judgeReached 只看这个记录。两个函数必须对得上：
//   ready／enabled  收尾时 ghostState() 的值；
//   shown           「光标显示过」——ghost 看收尾时的 shown；ghosthide 收尾时光标已经收起，看收起之前那一次读到的值
//                   （探针第 2 版在这里记了收尾时的值，ghosthide 两格被误判成没有到达，官方与被测件同样中招）；
//   hidden          ghostHide 调用成功，且收尾时不再显示。
// addon 是插件对象（用例里换成假的）；target／displays 用来定光标显示的位置；pause 是等待，用例里换成不等待的。
export async function reachGhostState(
  addon,
  ghostKind,
  { target, displays, attempt },
  pause = sleep,
) {
  const ghost = { ok: false };
  ghost.setEnabled = await attempt("ghostSetEnabled", () => addon.ghostSetEnabled(true));
  ghost.init = await attempt("ghostInit", () => addon.ghostInit());
  await pause(500);
  // ghosthide 这一格要求「显示过再收起」，所以也要显示；ghostinit 不显示。
  if (ghostKind !== "ghostinit") {
    const main = Array.isArray(displays) ? displays.find((d) => d && d.main) : null;
    const bounds = target ? target.win.bounds : main ? main.bounds : [0, 0, 1920, 1080];
    ghost.show = await attempt("ghostShow", () =>
      addon.ghostShow(Math.round(bounds[0] + bounds[2] / 2), Math.round(bounds[1] + bounds[3] / 2)),
    );
    await pause(600);
    ghost.shownBeforeHide =
      (await attempt("ghostState.shown", () => addon.ghostState()))?.shown === true;
  }
  if (ghostKind === "ghosthide") {
    ghost.hide = await attempt("ghostHide", () => addon.ghostHide());
    await pause(600);
  }
  const final = await attempt("ghostState", () => {
    const s = addon.ghostState();
    return s && typeof s === "object" ? { ready: s.ready, enabled: s.enabled, shown: s.shown } : s;
  });
  ghost.ready = final?.ready === true;
  ghost.enabled = final?.enabled === true;
  ghost.shown = ghostKind === "ghosthide" ? ghost.shownBeforeHide === true : final?.shown === true;
  ghost.hidden = ghostKind === "ghosthide" && ghost.hide === true && final?.shown === false;
  ghost.ok = ghost.setEnabled === true && ghost.init === true;
  if (!ghost.ok) ghost.error = `ghostSetEnabled=${ghost.setEnabled}，ghostInit=${ghost.init}`;
  return ghost;
}

// ---------------------------------------------------------------------------
// 子进程：让状态到达、写报告、再退出
// ---------------------------------------------------------------------------

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const errText = (e) =>
  String(e && typeof e === "object" && "message" in e ? e.message : e).slice(0, 300);
export const sha256OfFile = (file) =>
  createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const loadAddon = (addonPath) => createRequire(import.meta.url)(path.resolve(addonPath));

// 靶窗：依次试候选程序，直到某个进程名下出现一个够大的可见窗口。都不行返回 null。
async function openTarget(addon, step) {
  const listWindows = (pid) => addon.listWindows(pid);
  for (const exe of ["charmap.exe", "notepad.exe"]) {
    let child = null;
    const launched = await new Promise((resolve) => {
      try {
        child = spawn(exe, [], { stdio: "ignore" });
      } catch {
        resolve(false);
        return;
      }
      child.once("spawn", () => resolve(true));
      child.once("error", () => resolve(false));
    });
    if (!launched) {
      step(`target.${exe}`, { spawned: false });
      continue;
    }
    const windows = await waitForWindows(listWindows, child.pid, 40);
    const win =
      Array.isArray(windows) &&
      windows.find(
        (w) =>
          w && Array.isArray(w.bounds) && w.bounds[2] > 100 && w.bounds[3] > 100 && !w.minimized,
      );
    if (win) return { child, exe, pid: child.pid, win, windows };
    step(`target.${exe}`, { spawned: true, window: false, windows: windows ?? null });
    await closeTarget({ child, pid: child.pid });
  }
  return null;
}

function waitForWindows(listWindows, pid, attempts) {
  return (async () => {
    let list = null;
    for (let i = 0; i < attempts; i += 1) {
      await sleep(250);
      try {
        list = listWindows(pid);
      } catch {
        list = null;
      }
      if (Array.isArray(list) && list.length > 0) return list;
    }
    return list;
  })();
}

async function closeTarget(target) {
  if (!target) return;
  try {
    execFileSync("taskkill", ["/PID", String(target.pid), "/F"], { stdio: "ignore" });
  } catch {
    /* 已经不在了 */
  }
  // 等 spawned 的进程对象发出 exit：它的句柄不关，自然退出那一格的事件循环走不完。
  await new Promise((resolve) => {
    const timer = setTimeout(resolve, 3000);
    target.child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

async function childCell(addonPath, state, exitKind, reportPath) {
  const states = expandState(state);
  const report = {
    probe: CHILD_MARK,
    probeVersion: PROBE_VERSION,
    state,
    states,
    exitKind,
    startedAt: new Date().toISOString(),
    addon: path.resolve(addonPath),
    addonSha256: sha256OfFile(addonPath),
    pid: process.pid,
    steps: [],
    reached: {},
  };
  const step = (name, value) => {
    report.steps.push({ name, value: value === undefined ? null : value });
  };
  const attempt = async (name, fn) => {
    try {
      const v = await fn();
      step(name, v === undefined ? null : v);
      return v;
    } catch (e) {
      step(name, { thrown: errText(e) });
      return undefined;
    }
  };
  let target = null;
  try {
    const addon = loadAddon(addonPath);
    report.reached.load = { ok: true, exports: Object.keys(addon).length };
    step("load", { exports: Object.keys(addon).length });
    await attempt("dpiAwarenessInfo", () => addon.dpiAwarenessInfo());
    const displays = await attempt("displays", () => addon.displays());

    // 需要靶窗的状态：windows（只列窗口）、atpoint（元素网格扫描）。all 里含 atpoint。
    if (states.includes("windows") || states.includes("atpoint")) {
      target = await openTarget(addon, step);
      if (target) {
        report.reached.target = {
          ok: true,
          exe: target.exe,
          pid: target.pid,
          windows: target.windows,
        };
        step("target", { window_id: target.win.window_id, bounds: target.win.bounds });
      } else {
        report.reached.target = { ok: false };
        step("target", null);
      }
    }

    if (target && states.includes("atpoint")) {
      const [x, y, w, h] = target.win.bounds;
      let registered = 0;
      for (let yy = y + 6; yy < y + h - 4; yy += 20) {
        for (let xx = x + 6; xx < x + w - 4; xx += 20) {
          let el = null;
          try {
            el = addon.elementAtPoint(xx, yy);
          } catch {
            el = null;
          }
          if (
            el &&
            typeof el === "object" &&
            typeof el.ref === "string" &&
            el.ref.split(":")[1] === String(target.pid)
          )
            registered += 1;
        }
      }
      report.reached.atpoint = { ok: registered >= 1, count: registered };
      step("grid", { count: registered });
    }

    const ghostKind = states.find((s) => s === "ghostinit" || s === "ghost" || s === "ghosthide");
    if (ghostKind)
      report.reached.ghost = await reachGhostState(addon, ghostKind, { target, displays, attempt });

    if (states.includes("paste")) {
      const paste = await attempt("paste", async () => {
        const v = addon.pasteboardBeginProvidedPaste(`${PROBE_NAME} 探针`, "text");
        const r = v && typeof v.then === "function" ? await v : v;
        return r && typeof r === "object"
          ? { ok: r.ok, error: r.error ?? null, token: r.token }
          : r;
      });
      await sleep(400);
      const ok = paste?.ok === true;
      report.reached.paste = {
        ok,
        token: paste?.token ?? null,
        error: ok ? null : String(paste?.error ?? paste),
      };
    }
  } catch (e) {
    step("child.threw", { thrown: errText(e), stack: String(e?.stack ?? "").slice(0, 600) });
  } finally {
    await closeTarget(target);
  }

  report.stateOk = judgeReached(states, report.reached).ok;
  report.finishedAt = new Date().toISOString();
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 1));
  if (exitKind === "exit") {
    // Helper 的正常收尾：drain complete → process.exit(0)。这里不卸载插件、不做任何清理调用。
    process.exit(0);
  }
  // natural：直接返回，让事件循环自己走完（env 清理钩子在这条路径上才会运行）。
}

async function childClipboardRead(addonPath, reportPath) {
  const addon = loadAddon(addonPath);
  const backup = await addon.readClipboardTextAsync();
  fs.writeFileSync(reportPath, JSON.stringify({ probe: CHILD_MARK, backup }) + "\n");
  process.exit(0);
}

async function childClipboardWrite(addonPath, textPath, reportPath) {
  const addon = loadAddon(addonPath);
  const written = await addon.writeClipboardTextAsync(fs.readFileSync(textPath, "utf8"));
  fs.writeFileSync(reportPath, JSON.stringify({ probe: CHILD_MARK, written }) + "\n");
  process.exit(0);
}

// ---------------------------------------------------------------------------
// 父进程：逐格拉起子进程、读报告、判结局
// ---------------------------------------------------------------------------

function runHost(hostPath, args, timeoutMs) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const child = spawn(hostPath, [SELF_PATH, ...args], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
      stdio: ["ignore", "ignore", "pipe"],
      windowsHide: true,
    });
    let stderrTail = "";
    let timedOut = false;
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => {
      stderrTail += chunk;
      if (stderrTail.length > 4000) stderrTail = stderrTail.slice(-4000);
    });
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill();
      } catch {
        /* ignore */
      }
    }, timeoutMs);
    child.once("exit", (code, signal) => {
      clearTimeout(timer);
      resolve({
        exitCode: code,
        signal,
        timedOut,
        ms: Date.now() - t0,
        stderrTail: stderrTail.slice(-1200),
      });
    });
    child.once("error", (err) => {
      clearTimeout(timer);
      resolve({
        exitCode: null,
        signal: null,
        timedOut: false,
        ms: Date.now() - t0,
        stderrTail: String(err?.message ?? err),
      });
    });
  });
}

const readJson = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
};

// paste／all 会接管剪贴板且不收尾：先备份文本，跑完写回。备份不到文本就不覆盖，如实记录。
async function guardClipboard(hostPath, addonPath, workDir, needed) {
  const result = { needed, backup: null, restored: null };
  if (!needed) return result;
  const read = path.join(workDir, "clipboard-backup.json");
  await runHost(hostPath, ["--child-clipboard-read", addonPath, read], 20000);
  const backup = readJson(read);
  result.backup = backup?.ok === true && typeof backup.text === "string" ? backup.text : null;
  return result;
}

async function restoreClipboard(hostPath, addonPath, workDir, guard) {
  if (!guard.needed || guard.backup === null) return;
  const textPath = path.join(workDir, "clipboard-restore.txt");
  const out = path.join(workDir, "clipboard-restore.json");
  fs.writeFileSync(textPath, guard.backup);
  await runHost(hostPath, ["--child-clipboard-write", addonPath, textPath, out], 20000);
  guard.restored = readJson(out)?.ok === true;
}

async function runSide({ hostPath, addonPath, label, cases, timeoutMs, workDir, reportsDir }) {
  if (!fs.existsSync(addonPath)) throw new Error(`插件不存在: ${addonPath}`);
  const expectedSha = sha256OfFile(addonPath);
  const needClipboard = cases.some((c) => expandState(c.state).includes("paste"));
  const guard = await guardClipboard(hostPath, addonPath, workDir, needClipboard);
  const cells = [];
  try {
    for (const kase of cases) {
      const name = `${kase.state}-${kase.exitKind}`;
      const reportPath = path.join(workDir, `${label}-${name}.json`);
      fs.rmSync(reportPath, { force: true });
      const run = await runHost(
        hostPath,
        ["--child", addonPath, kase.state, kase.exitKind, reportPath],
        timeoutMs,
      );
      const report = readJson(reportPath);
      const verdict = classifyCell({
        exitCode: run.exitCode,
        signal: run.signal,
        timedOut: run.timedOut,
        report,
        expectedSha,
        states: expandState(kase.state),
      });
      const stderrTail =
        verdict.status === "ok" ? undefined : run.stderrTail.replace(/\s+/g, " ").slice(-600);
      if (reportsDir && report) {
        fs.mkdirSync(reportsDir, { recursive: true });
        fs.writeFileSync(
          path.join(reportsDir, `${label}-${name}.json`),
          JSON.stringify(report, null, 1),
        );
      }
      cells.push({
        name,
        ...kase,
        status: verdict.status,
        why: verdict.why,
        exitCode: run.exitCode,
        ms: run.ms,
        stderrTail,
        report,
      });
    }
  } finally {
    await restoreClipboard(hostPath, addonPath, workDir, guard);
  }
  const counts = emptyCounts();
  for (const cell of cells) counts[cell.status] += 1;
  return {
    label,
    addon: path.resolve(addonPath),
    addonSha256: expectedSha,
    host: hostPath,
    timeoutMs,
    counts,
    clipboard: { needed: guard.needed, backedUp: guard.backup !== null, restored: guard.restored },
    cells,
  };
}

function printSide(side) {
  console.log(`--- ${side.label}：sha256=${side.addonSha256}`);
  console.log(`    addon=${side.addon}`);
  console.log(`    host=${side.host}`);
  const width = Math.max(...side.cells.map((c) => c.name.length), 8);
  for (const cell of side.cells) {
    const code = cell.signal ? `signal:${cell.signal}` : String(cell.exitCode);
    console.log(
      `    ${cell.name.padEnd(width)}  ${cell.status.padEnd(7)}  exit=${code.padEnd(12)} ${String(cell.ms).padStart(6)}ms  ${cell.why}`,
    );
  }
  const c = side.counts;
  console.log(
    `    合计：${side.cells.length} 格，ok=${c.ok} crash=${c.crash} hang=${c.hang} invalid=${c.invalid}；剪贴板：${
      side.clipboard.needed
        ? side.clipboard.backedUp
          ? side.clipboard.restored
            ? "备份了文本并已写回"
            : "备份了文本，但写回失败"
          : "没有备份到文本（没有覆盖恢复）"
        : "不涉及"
    }`,
  );
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  const hostPath = resolveElectronHost(opts.electron);
  const cases = buildCases(opts.only);
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), `${PROBE_NAME}-`));
  let sides;
  try {
    sides = [];
    if (opts.compareWith)
      sides.push(
        await runSide({
          hostPath,
          addonPath: opts.compareWith,
          label: "reference",
          cases,
          timeoutMs: opts.timeoutMs,
          workDir,
          reportsDir: opts.reportsDir,
        }),
      );
    sides.push(
      await runSide({
        hostPath,
        addonPath: opts.addon,
        label: opts.label || "ours",
        cases,
        timeoutMs: opts.timeoutMs,
        workDir,
        reportsDir: opts.reportsDir,
      }),
    );
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
  const ours = sides[sides.length - 1];
  const reference = sides.length > 1 ? sides[0] : null;
  console.log(`\n=== exit-state matrix（${cases.length} 格，超时 ${opts.timeoutMs}ms）===`);
  for (const side of sides) printSide(side);
  const relations = reference ? relateCells(ours.cells, reference.cells) : undefined;
  const summary = { same: 0, better: 0, worse: 0 };
  if (relations) {
    // 逐格对照只列两边不一样的、或者本仓不是 ok 的格；逐格的 relation 也写进本仓的格与 JSON 报告。
    const refByName = new Map(reference.cells.map((c) => [c.name, c]));
    console.log(`--- 对照（本仓=${ours.label}，参照件=${reference.label}）`);
    for (const [i, cell] of ours.cells.entries()) {
      cell.relation = relations[i];
      if (relations[i]) summary[relations[i]] += 1;
      const ref = refByName.get(cell.name);
      if (relations[i] === "same" || relations[i] === "better" || cell.status !== "ok")
        console.log(
          `    ${cell.name.padEnd(14)}  本仓 ${cell.status.padEnd(7)} 参照件 ${(ref?.status ?? "没有这一格").padEnd(7)} ${relations[i] ?? ""}`,
        );
    }
  }
  const verdict = decideVerdict(ours.counts, { recordOnly: opts.recordOnly, relations });
  console.log(`VERDICT: ${verdict.text}`);
  if (opts.out) {
    const outPath = path.resolve(opts.out);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(
      outPath,
      JSON.stringify(
        {
          summary: {
            probe: PROBE_NAME,
            probeVersion: PROBE_VERSION,
            probeSha256: sha256OfFile(SELF_PATH),
            verdict: verdict.text,
            exitCode: verdict.exitCode,
            compared: Boolean(reference),
            relations: relations ? { ...summary } : null,
          },
          cases,
          reference,
          ours,
        },
        null,
        2,
      ),
    );
    console.log(`JSON 报告已写入: ${outPath}`);
  }
  return verdict.exitCode;
}

// ---------------------------------------------------------------------------
// 宿主的确定
// ---------------------------------------------------------------------------
// 缺省宿主与 tools/e2e-fork-win.cjs 的缺省 command 同源：仓库根的 node_modules/electron/dist/electron.exe。CI 用普通 node
// 启动本探针、不带 --electron；插件按 Electron 的 ABI 编译，普通 node 加载不了，所以不能退到「启动本探针的那个进程」
// （2026-12-13 更正：首提就是这么退的，CI 上 16 格都会是 invalid）。
// reverse → native → 包目录 → packages → 仓库根：四层。
export const DEFAULT_ELECTRON_HOST = path.resolve(
  path.dirname(SELF_PATH),
  "..",
  "..",
  "..",
  "..",
  "node_modules",
  "electron",
  "dist",
  "electron.exe",
);

export function resolveElectronHost(explicitPath, deps = {}) {
  const env = deps.env ?? process.env;
  const exists = deps.exists ?? fs.existsSync;
  const execPath = deps.execPath ?? process.execPath;
  const isElectron = deps.isElectron ?? Boolean(process.versions.electron);
  if (explicitPath) {
    const resolved = path.resolve(explicitPath);
    // 显式指定的宿主不存在就报错：悄悄换用别的宿主，会让人以为跑的是自己指定的那一个。
    if (!exists(resolved)) throw new Error(`找不到 --electron 指定的宿主：${resolved}`);
    return resolved;
  }
  for (const candidate of [env.PROBE_ELECTRON, env.ZCODE_ELECTRON_PATH, DEFAULT_ELECTRON_HOST]) {
    if (!candidate) continue;
    const resolved = path.resolve(candidate);
    if (exists(resolved)) return resolved;
  }
  // 本探针自己就是 Electron 起的（ELECTRON_RUN_AS_NODE=1）时，宿主就是它；否则一个都没有，报错而不是拿普通 node 去试。
  if (isElectron) return execPath;
  throw new Error(
    `找不到 Electron 宿主：仓库里没有 ${DEFAULT_ELECTRON_HOST}。请带 --electron <electron.exe>，或设置 PROBE_ELECTRON`,
  );
}

// ---------------------------------------------------------------------------
// 入口分派：主线程（驱动）／各种子进程
// ---------------------------------------------------------------------------
const childIdx = process.argv.indexOf("--child");
const readIdx = process.argv.indexOf("--child-clipboard-read");
const writeIdx = process.argv.indexOf("--child-clipboard-write");
// 子进程也是以本文件为入口拉起的（argv[1] 就是它），所以先看子进程标记，再看是不是驱动入口。
const isEntry = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(SELF_PATH);
const fail = (tag) => (err) => {
  process.stderr.write(`[${PROBE_NAME} ${tag}] ${String(err?.stack ?? err).slice(0, 600)}\n`);
  process.exitCode = 1;
};
if (childIdx >= 0) {
  childCell(
    process.argv[childIdx + 1],
    process.argv[childIdx + 2],
    process.argv[childIdx + 3],
    process.argv[childIdx + 4],
  ).catch(fail("child"));
} else if (readIdx >= 0) {
  childClipboardRead(process.argv[readIdx + 1], process.argv[readIdx + 2]).catch(
    fail("clipboard-read"),
  );
} else if (writeIdx >= 0 && !isEntry) {
  childClipboardWrite(
    process.argv[writeIdx + 1],
    process.argv[writeIdx + 2],
    process.argv[writeIdx + 3],
  ).catch(fail("clipboard-write"));
} else if (isEntry) {
  main()
    .then((code) => process.exit(code))
    .catch((err) => {
      console.error(`[${PROBE_NAME}] FATAL:`, err?.stack ?? err);
      process.exit(2);
    });
}
