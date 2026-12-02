#!/usr/bin/env node
/**
 * Windows CUA 原生插件「卸载清理 / 环境反复加载」探针（probe-win-env-cleanup.mjs，W11）。
 *
 * 目的：验证 napi_add_env_cleanup_hook 注册与 RAII 元素引用缓存在「环境反复创建与销毁」下零崩溃、零挂起
 * （蓝图 W11 验收：worker_threads 20 轮加载/卸载零崩溃）。两种隔离口径：
 *   - --isolation process（主判据）：每轮拉起一个全新的 ELECTRON_RUN_AS_NODE=1 子进程 require addon →
 *     调用一组导出（含一个异步导出）→ 自然退出（进程退出即 Node 环境销毁 → 触发 env cleanup hook）。
 *     常驻句柄（UIA 事件 / 线程 / 窗口）未清理会让进程无法退出 → 记 hang。
 *   - --isolation worker（双端对照）：同一进程内用 worker_threads 反复加载/卸载——每个 Worker 各自
 *     require addon → 调用同一组导出 → 自然退出（Worker 环境销毁触发 cleanup hook）。
 *     官方是否支持该口径不预设：以官方实测行为为准做双端对照（两侧崩溃/挂起轮数一致即视为对齐）。
 *
 * 每轮统计：ok / crash（进程或 Worker 非零退出、被信号终止）/ hang（单轮超过 --timeout-ms，默认 30000）。
 * 退出码：单跑 = 任一轮 crash 或 hang → 1；带 --compare-with <official.node> 时先跑官方再跑我方，
 * process 口径要求我方 0 crash / 0 hang，worker 口径要求我方的 crash / hang 轮数与官方一致（都不多于官方）。
 *
 * 用法：
 *   node probe-win-env-cleanup.mjs --addon <ax_native.node> --rounds 20 --isolation process|worker [--electron <exe>] [--out report.json] [--label <text>] [--timeout-ms 30000]
 *   node probe-win-env-cleanup.mjs --addon <ours.node> --compare-with <official.node> --rounds 20 --isolation process|worker [--electron <exe>] [--out report.json]
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { createRequire } from "node:module";
import { Worker, isMainThread, parentPort } from "node:worker_threads";
import { fileURLToPath } from "node:url";
import { resolveElectronHost, summarizeCallResult } from "./parity/win-parity-engine.mjs";
import { ser } from "./parity/parity-typed.mjs";

const SELF_PATH = fileURLToPath(import.meta.url);
const PROBE_VERSION = 1;

// 每轮调用的导出清单：覆盖启动态导出、进程查询、UIA 元素引用缓存的注册 → 取句柄 → 释放 全链路与一个异步导出。
// "self" 占位符在运行时替换为当前进程 pid；"$ref" / "$handle" 引用本轮前序调用的返回值。
const ROUND_CALLS = [
  { method: "startupError", args: [] },
  { method: "isInteractiveSession", args: [] },
  { method: "isTrusted", args: [] },
  { method: "probeAccessibility", args: [] },
  { method: "probeAccessibilityStatus", args: [] },
  { method: "dpiAwarenessInfo", args: [] },
  { method: "displays", args: [] },
  { method: "listApplications", args: [] },
  { method: "listWindows", args: [999999999] },
  { method: "processExecutablePath", args: ["self"] },
  { method: "isTargetElevated", args: ["self"] },
  { method: "applicationInfo", args: [999999999] },
  { method: "elementAtPoint", args: [10, 10], saveRef: true },
  { method: "readElement", args: ["$ref"] },
  { method: "winAxElementFromToken", args: ["$ref"], saveHandle: true },
  { method: "winAxElementRelease", args: ["$handle"] },
  { method: "captureApp", args: [999999999] },
  { method: "applicationIconPngAsync", args: [999999999], async: true },
];

function parseCliArgs(argv) {
  const opts = {
    addon: undefined,
    compareWith: undefined,
    electron: undefined,
    rounds: 20,
    isolation: "process",
    out: undefined,
    label: "",
    timeoutMs: 30000,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--addon") opts.addon = argv[++i];
    else if (a.startsWith("--addon=")) opts.addon = a.slice("--addon=".length);
    else if (a === "--compare-with") opts.compareWith = argv[++i];
    else if (a.startsWith("--compare-with=")) opts.compareWith = a.slice("--compare-with=".length);
    else if (a === "--electron") opts.electron = argv[++i];
    else if (a.startsWith("--electron=")) opts.electron = a.slice("--electron=".length);
    else if (a === "--rounds") opts.rounds = Number(argv[++i]) || 20;
    else if (a.startsWith("--rounds=")) opts.rounds = Number(a.slice("--rounds=".length)) || 20;
    else if (a === "--isolation") opts.isolation = String(argv[++i] ?? "");
    else if (a.startsWith("--isolation=")) opts.isolation = a.slice("--isolation=".length);
    else if (a === "--out") opts.out = argv[++i];
    else if (a.startsWith("--out=")) opts.out = a.slice("--out=".length);
    else if (a === "--label") opts.label = String(argv[++i] ?? "");
    else if (a.startsWith("--label=")) opts.label = a.slice("--label=".length);
    else if (a === "--timeout-ms") opts.timeoutMs = Number(argv[++i]) || 30000;
    else throw new Error(`未知参数: ${a}`);
  }
  return opts;
}

function resolveArg(placeholder, state) {
  if (placeholder === "self") return process.pid;
  if (placeholder === "$ref") return state.ref;
  if (placeholder === "$handle") return state.handle;
  return placeholder;
}

// 在「已 require addon 的当前环境」里执行一轮调用；任何导出抛错只记录不中断——本探针的判据是崩溃/挂起
async function runRoundCalls(addon) {
  const state = {};
  const results = [];
  const started = Date.now();
  for (const call of ROUND_CALLS) {
    const args = call.args.map((a) => resolveArg(a, state));
    const t0 = Date.now();
    const rec = { method: call.method };
    try {
      const fn = addon[call.method];
      if (typeof fn !== "function") throw new Error(`export missing: ${call.method}`);
      const ret = fn.apply(addon, args);
      if (ret && typeof ret.then === "function") {
        const v = await ret;
        rec.kind = "async_resolved";
        rec.summary = summarizeTypedBrief(ser(v));
        if (call.saveRef && v && typeof v.ref === "string") state.ref = v.ref;
        if (call.saveHandle && v && typeof v.element === "bigint") state.handle = v.element;
      } else {
        rec.kind = "return";
        rec.summary = summarizeTypedBrief(ser(ret));
        if (call.saveRef && ret && typeof ret.ref === "string") state.ref = ret.ref;
        if (call.saveHandle && ret && typeof ret.element === "bigint") state.handle = ret.element;
      }
    } catch (err) {
      rec.kind = "throw";
      rec.summary = `${err?.name ?? "Error"}: ${String(err?.message ?? err).slice(0, 160)}`;
    }
    rec.ms = Date.now() - t0;
    results.push(rec);
  }
  return {
    ok: true,
    calls: results,
    ms: Date.now() - started,
    threw: results.filter((r) => r.kind === "throw").length,
  };
}

function summarizeTypedBrief(t) {
  const s = summarizeCallResult({ kind: "sync_return", value: t });
  return s.length > 140 ? `${s.slice(0, 139)}…` : s;
}

function emit(obj) {
  // 立即落 stdout：子进程在环境销毁阶段崩溃时，已完成的轮次仍能被父进程读到
  process.stdout.write(`${JSON.stringify(obj)}\n`);
}

function loadAddon(addonPath) {
  return createRequire(import.meta.url)(path.resolve(addonPath));
}

// ---------------------------------------------------------------------------
// 子进程 / Worker 入口
// ---------------------------------------------------------------------------

async function childProcessRound(addonPath) {
  const addon = loadAddon(addonPath);
  const round = await runRoundCalls(addon);
  // 不调用 process.exit：必须让事件循环自然排空、Node 环境正常销毁，cleanup hook 才会真正执行
  emit({ type: "round", round });
}

async function childWorkerRounds(addonPath, rounds, timeoutMs) {
  for (let i = 0; i < rounds; i += 1) {
    const t0 = Date.now();
    // 每轮一个全新 Worker 环境：require → 调用 → 自然退出（环境销毁触发 napi_add_env_cleanup_hook）
    let round = null;
    const outcome = await new Promise((resolve) => {
      const worker = new Worker(SELF_PATH, { argv: ["--worker-round", path.resolve(addonPath)] });
      // Node 24 起 Worker 不再自动转发 stdout/stderr：手工转发到驱动进程的 stderr，供崩溃时留痕
      worker.stdout.on("data", (d) => process.stderr.write(`[worker.stdout] ${d}`));
      worker.stderr.on("data", (d) => process.stderr.write(`[worker.stderr] ${d}`));
      let settled = false;
      let exitCode = null;
      const done = (o) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(o);
      };
      const timer = setTimeout(() => {
        worker.terminate().catch(() => {});
        done({ status: "hang", exitCode: null });
      }, timeoutMs);
      worker.on("message", (m) => {
        if (m && Array.isArray(m.calls)) round = m;
      });
      // Worker 的脚本跑完并不等于环境已销毁：exit 事件才代表 cleanup hook 执行完毕。
      // 与 process 口径（exitCode === 0 && round）一致：退出码为 0 但没有本轮结果（addon 加载失败等）同样记 crash，
      // 否则 ERR_DLOPEN_FAILED / 缺 DLL / ABI 错配会被静默当成 ok
      worker.once("exit", (code) => {
        exitCode = code;
        done(
          code === 0 && round !== null
            ? { status: "ok", exitCode: code }
            : {
                status: "crash",
                exitCode: code,
                error: round !== null ? undefined : "worker exited without round result",
              },
        );
      });
      worker.once("error", (err) => {
        done({
          status: "crash",
          exitCode: exitCode,
          error: String(err?.message ?? err).slice(0, 200),
        });
      });
    });
    emit({ type: "round", index: i, outcome, round, ms: Date.now() - t0 });
  }
}

async function workerRoundEntry(addonPath) {
  const addon = loadAddon(addonPath);
  const round = await runRoundCalls(addon);
  // ES Module Worker 里没有 process.parentPort，必须用 node:worker_threads 导出的 parentPort
  parentPort.postMessage(round);
}

// ---------------------------------------------------------------------------
// 父进程：驱动一轮（process）或一组轮次（worker），解析逐轮结果
// ---------------------------------------------------------------------------

function runChild(electronPath, args, { timeoutMs, expectedRounds }) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const child = spawn(electronPath, [SELF_PATH, ...args], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    const rounds = [];
    let stderrTail = "";
    let buf = "";
    let timedOut = false;
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => {
      stderrTail += chunk;
      if (stderrTail.length > 4000) stderrTail = stderrTail.slice(-4000);
    });
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      buf += chunk;
      let idx;
      while ((idx = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (!line) continue;
        try {
          const msg = JSON.parse(line);
          if (msg.type === "round") rounds.push(msg);
        } catch {
          // 非 JSON 行（宿主告警等）忽略
        }
      }
    });
    const timer = setTimeout(
      () => {
        timedOut = true;
        try {
          child.kill("SIGKILL");
        } catch {
          // ignore
        }
      },
      timeoutMs * expectedRounds + 15000,
    );
    child.once("exit", (code, signal) => {
      clearTimeout(timer);
      resolve({
        exitCode: code,
        signal,
        timedOut,
        ms: Date.now() - t0,
        rounds,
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
        rounds,
        stderrTail: String(err?.message ?? err),
      });
    });
  });
}

function exitCodeOf(code, signal) {
  if (signal) return `signal:${signal}`;
  return code === null ? "null" : String(code);
}

async function runIsolation({ addonPath, electronPath, isolation, rounds, timeoutMs }) {
  const results = [];
  if (isolation === "process") {
    for (let i = 0; i < rounds; i += 1) {
      const r = await runChild(electronPath, ["--child-process-round", addonPath], {
        timeoutMs,
        expectedRounds: 1,
      });
      const round = r.rounds.find((x) => x.round);
      const status = r.timedOut ? "hang" : r.exitCode === 0 && round ? "ok" : "crash";
      results.push({
        index: i,
        status,
        ms: r.ms,
        exitCode: exitCodeOf(r.exitCode, r.signal),
        round: round ? round.round : null,
        stderrTail: status === "ok" ? undefined : r.stderrTail,
      });
    }
  } else {
    const r = await runChild(
      electronPath,
      ["--child-worker-rounds", addonPath, String(rounds), String(timeoutMs)],
      {
        timeoutMs,
        expectedRounds: rounds,
      },
    );
    for (let i = 0; i < rounds; i += 1) {
      const msg = r.rounds.find((x) => x.index === i);
      if (msg) {
        results.push({
          index: i,
          status: msg.outcome.status,
          ms: msg.ms,
          exitCode: msg.outcome.exitCode,
          error: msg.outcome.error,
          round: msg.round,
        });
      } else {
        // 驱动进程在本轮之前 / 之中崩溃或被超时终止：未上报的轮次按 crash / hang 记
        results.push({
          index: i,
          status: r.timedOut ? "hang" : "crash",
          ms: null,
          exitCode: exitCodeOf(r.exitCode, r.signal),
          stderrTail: r.stderrTail,
        });
      }
    }
  }
  const count = (status) => results.filter((x) => x.status === status).length;
  const durations = results.filter((x) => typeof x.ms === "number").map((x) => x.ms);
  // 没有拿到任何结果的失败轮数（addon 加载失败等）；一轮都没跑起来的侧不能参与「与官方对齐」的判定
  const noResultRounds = results.filter((x) => x.status !== "ok" && !x.round).length;
  return {
    isolation,
    rounds,
    ok: count("ok"),
    crash: count("crash"),
    hang: count("hang"),
    noResultRounds,
    loadFailure: count("ok") === 0 && noResultRounds === rounds,
    avgMs: durations.length
      ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length)
      : null,
    maxMs: durations.length ? Math.max(...durations) : null,
    threw: results.reduce((n, x) => n + (x.round?.threw ?? 0), 0),
    results,
  };
}

async function runSide(opts, addonPath, label) {
  const electronPath = resolveElectronHost(opts.electron);
  if (!fs.existsSync(addonPath)) {
    console.error(`addon 不存在: ${addonPath}`);
    process.exit(2);
  }
  const run = await runIsolation({
    addonPath,
    electronPath,
    isolation: opts.isolation,
    rounds: opts.rounds,
    timeoutMs: opts.timeoutMs,
  });
  return {
    probe: "probe-win-env-cleanup",
    probeVersion: PROBE_VERSION,
    startedAt: new Date().toISOString(),
    label,
    addon: path.resolve(addonPath),
    electron: electronPath,
    timeoutMs: opts.timeoutMs,
    ...run,
  };
}

function printSide(side) {
  console.log(
    `[${side.label}] isolation=${side.isolation} rounds=${side.rounds} ok=${side.ok} crash=${side.crash} hang=${side.hang} threw=${side.threw} avg=${side.avgMs}ms max=${side.maxMs}ms`,
  );
  console.log(`         addon=${side.addon}`);
  for (const r of side.results.filter((x) => x.status !== "ok").slice(0, 8)) {
    console.log(
      `         ! round#${r.index} ${r.status} exit=${r.exitCode}${r.error ? ` error=${r.error}` : ""}`,
    );
    if (r.stderrTail)
      console.log(`           stderr: ${r.stderrTail.replace(/\s+/g, " ").slice(0, 300)}`);
  }
  const bad = side.results.filter((x) => x.round?.threw);
  if (bad.length > 0) {
    const methods = new Set();
    for (const x of bad)
      for (const c of x.round.calls.filter((k) => k.kind === "throw")) methods.add(c.method);
    console.log(`         throws in: ${[...methods].join(", ")}`);
  }
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (!opts.addon || (opts.isolation !== "process" && opts.isolation !== "worker")) {
    console.error(
      "用法: node probe-win-env-cleanup.mjs --addon <ax_native.node> --rounds 20 --isolation process|worker [--electron <exe>] [--out report.json] [--compare-with <official.node>]",
    );
    process.exit(2);
  }
  const ours = await runSide(opts, opts.addon, opts.label || "ours");
  let official = null;
  if (opts.compareWith) official = await runSide(opts, opts.compareWith, "official");

  console.log(
    `\n=== env-cleanup (${opts.isolation}, ${opts.rounds} rounds, timeout ${opts.timeoutMs}ms) ===`,
  );
  if (official) printSide(official);
  printSide(ours);

  let aligned = true;
  let verdict;
  if (official) {
    if (opts.isolation === "process") {
      aligned = ours.crash === 0 && ours.hang === 0;
      verdict = aligned
        ? "PASS (process: ours 0 crash / 0 hang)"
        : "FAIL (process: ours must be 0 crash / 0 hang)";
    } else {
      // worker 口径以官方实测为准：官方自身崩溃的轮数不计入我方失败，但我方不得多于官方。
      // 但任一侧一轮都没拿到结果（loadFailure，如 --electron 宿主选错导致两侧都加载失败）时不得判 ALIGNED——
      // 「两边都 20 轮崩溃」不是对齐，是环境没跑起来
      aligned =
        ours.crash <= official.crash &&
        ours.hang <= official.hang &&
        !official.loadFailure &&
        !ours.loadFailure;
      const detail = `worker: official crash=${official.crash}/hang=${official.hang}/noResult=${official.noResultRounds}, ours crash=${ours.crash}/hang=${ours.hang}/noResult=${ours.noResultRounds}`;
      verdict = aligned
        ? `ALIGNED (${detail})`
        : official.loadFailure || ours.loadFailure
          ? `FAIL (一侧在任何一轮都没有拿到结果，不能判对齐; ${detail})`
          : `DIVERGED (${detail})`;
    }
  } else {
    aligned = ours.crash === 0 && ours.hang === 0;
    verdict = aligned ? "PASS (0 crash / 0 hang)" : `FAIL (crash=${ours.crash}, hang=${ours.hang})`;
  }
  console.log(`VERDICT: ${verdict}`);

  if (opts.out) {
    const outPath = path.resolve(opts.out);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(
      outPath,
      JSON.stringify(
        { summary: { isolation: opts.isolation, verdict, aligned }, official, ours },
        null,
        2,
      ),
    );
    console.log(`JSON 报告已写入: ${outPath}`);
  }
  process.exit(aligned ? 0 : 1);
}

// ---------------------------------------------------------------------------
// 入口分派：主线程（驱动） / process 口径子进程 / worker 口径驱动子进程 / Worker 线程
// ---------------------------------------------------------------------------
const workerIdx = process.argv.indexOf("--worker-round");
if (workerIdx >= 0 && !isMainThread) {
  // Worker 内不调用 process.exit：让 Worker 环境自然销毁，cleanup hook 才会真正执行。
  // 本轮失败（addon 加载失败 / 调用抛出未捕获异常）必须以非零退出码结束 Worker——只写 stderr 会让 Worker
  // 以退出码 0 结束，驱动进程就会把一轮加载失败当成 ok（假绿）。
  workerRoundEntry(process.argv[workerIdx + 1]).then(
    () => {},
    (err) => {
      process.stderr.write(
        `[env-cleanup worker] round failed: ${String(err?.stack ?? err).slice(0, 400)}\n`,
      );
      process.exitCode = 1;
    },
  );
} else {
  const cpIdx = process.argv.indexOf("--child-process-round");
  const cwIdx = process.argv.indexOf("--child-worker-rounds");
  const isEntry = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(SELF_PATH);
  if (cpIdx >= 0) {
    childProcessRound(process.argv[cpIdx + 1]).catch((err) => {
      process.stderr.write(`[env-cleanup child] ${String(err?.stack ?? err).slice(0, 400)}\n`);
      process.exitCode = 1;
    });
  } else if (cwIdx >= 0) {
    childWorkerRounds(
      process.argv[cwIdx + 1],
      Number(process.argv[cwIdx + 2]) || 20,
      Number(process.argv[cwIdx + 3]) || 30000,
    ).catch((err) => {
      process.stderr.write(`[env-cleanup child] ${String(err?.stack ?? err).slice(0, 400)}\n`);
      process.exitCode = 1;
    });
  } else if (isEntry) {
    main().catch((err) => {
      console.error("[probe-win-env-cleanup] FATAL:", err?.stack ?? err);
      process.exit(2);
    });
  }
}
