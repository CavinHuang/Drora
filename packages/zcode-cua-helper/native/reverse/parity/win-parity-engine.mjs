#!/usr/bin/env node
/**
 * Windows CUA 原生插件双独立进程对照引擎（ELECTRON_RUN_AS_NODE=1 隔离宿主）。
 *
 * 设计依据：
 *   Windows 上 SetProcessDpiAwarenessContext、COM 套间（MTA/STA）、WH_MOUSE_LL /
 *   WH_KEYBOARD_LL 钩子、Ghost 窗口类（ZcodeGhostCursorOverlay）与 ProvidedPaste
 *   常驻 Owner 窗均为进程级全局状态。若在同一进程内同时 require 官方与我方两个
 *   ax_native.node，先加载方会抢占进程级资源并污染后加载方（台账 98 实证）。
 *   本引擎分别为官方与我方各自拉起独立的 ELECTRON_RUN_AS_NODE=1 子进程，经
 *   stdin/stdout NDJSON + parity-typed 类型保真编解码驱动逐函数调用与状态序列。
 *
 * 模块同时承担两个角色：
 *   1. 作为 ES Module 被 probe-matrix-win97.mjs 等上层脚本 import（导出
 *      resolveElectronHost、WinParityHost、WinParityEngine、compareCallResults）；
 *   2. 传入 --worker <addonPath> 时作为单 addon 隔离宿主进程运行。
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { createRequire } from "node:module";
import { createInterface } from "node:readline";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { ser, deser } from "./parity-typed.mjs";

const SELF_PATH = fileURLToPath(import.meta.url);
const REPO_ROOT = path.resolve(path.dirname(SELF_PATH), "../../../../..");
const DEFAULT_ELECTRON_WIN = path.join(REPO_ROOT, "node_modules", "electron", "dist", "electron.exe");

/**
 * 解析运行 Windows Electron 44.7.0 ABI 原生插件的宿主可执行文件路径。
 * 优先级：显式参数 > PROBE_ELECTRON > ZCODE_ELECTRON_PATH > 仓内 electron.exe > process.execPath。
 */
export function resolveElectronHost(explicitPath) {
  const candidates = [
    explicitPath,
    process.env.PROBE_ELECTRON,
    process.env.ZCODE_ELECTRON_PATH,
    DEFAULT_ELECTRON_WIN,
    process.execPath,
  ].filter(Boolean);
  for (const c of candidates) {
    const resolved = path.resolve(c);
    if (fs.existsSync(resolved)) return resolved;
  }
  return process.execPath;
}

/**
 * 面向 Win32 原生插件调用与断言的递归反序列化器：
 *   macOS 共用的 parity-typed.mjs:93 将 ["big", s] 还原为字符串，会导致 Win32 C++
 *   插件（winAxElementRelease / elementPatternCallAsync / elementValueReadAsync /
 *   setValueReadbackAsync 等）的 IsBigInt() 校验误抛 TypeError。
 *   本函数在不改动 parity-typed.mjs 的前提下将 ["big", s] 还原为真实 BigInt(s)，
 *   并对 arr / obj / map / set / err 递归处理，其余基础类型复用 parity-typed.mjs 的 deser。
 */
export function deserValue(t) {
  if (!Array.isArray(t)) return t;
  switch (t[0]) {
    case "big":
      return BigInt(t[1]);
    case "arr":
      return t[1].map(deserValue);
    case "map":
      return new Map(t[1].map(([k, x]) => [deserValue(k), deserValue(x)]));
    case "set":
      return new Set(t[1].map(deserValue));
    case "err": {
      const e = new Error(t[2]);
      e.name = t[1];
      for (const [k, x] of t[3]) {
        try {
          e[k] = deserValue(x);
        } catch {
          // 忽略只读属性
        }
      }
      return e;
    }
    case "obj": {
      const o = {};
      for (const [k, x] of t[2]) o[k] = deserValue(x);
      return o;
    }
    default:
      return deser(t);
  }
}

// =============================================================================
// 1. Worker 子进程模式（ELECTRON_RUN_AS_NODE=1 <electron> win-parity-engine.mjs --worker <addon>）
// =============================================================================

function runWorkerMode(addonPath) {
  const resolvedAddon = path.resolve(addonPath);
  const out = (msg) => process.stdout.write(JSON.stringify(msg) + "\n");
  const elapsed = (t0) => Math.round((performance.now() - t0) * 10) / 10;

  let addon;
  try {
    const req = createRequire(import.meta.url);
    addon = req(resolvedAddon);
  } catch (err) {
    out({
      type: "boot_error",
      error: String(err?.message ?? err),
      stack: String(err?.stack ?? "").slice(0, 600),
    });
    process.exit(2);
  }

  process.on("unhandledRejection", (err) => {
    process.stderr.write(`[win-parity-worker] unhandledRejection: ${String(err?.message ?? err).slice(0, 240)}\n`);
  });
  process.on("uncaughtException", (err) => {
    process.stderr.write(`[win-parity-worker] uncaughtException: ${String(err?.stack ?? err).slice(0, 400)}\n`);
  });

  function invokeMethod(method, rawArgs, asyncCapMs) {
    return new Promise((resolve) => {
      const fn = addon[method];
      if (typeof fn !== "function") {
        resolve({
          ok: true,
          missing: true,
          kind: "missing",
          value: ["missing"],
          ms: 0,
        });
        return;
      }
      const args = (rawArgs ?? []).map(deserValue);
      const t0 = performance.now();
      let ret;
      try {
        ret = fn.apply(addon, args);
      } catch (err) {
        resolve({
          ok: true,
          kind: "sync_throw",
          thrown: ser(err),
          ms: elapsed(t0),
        });
        return;
      }
      if (ret && typeof ret.then === "function") {
        let settled = false;
        const done = (payload) => {
          if (settled) return;
          settled = true;
          resolve(payload);
        };
        const timer = setTimeout(() => {
          done({
            ok: true,
            kind: "promise_pending",
            value: ["pending"],
            ms: asyncCapMs,
          });
        }, asyncCapMs);
        ret.then(
          (v) => {
            clearTimeout(timer);
            done({
              ok: true,
              kind: "promise_resolved",
              value: ser(v),
              ms: elapsed(t0),
            });
          },
          (err) => {
            clearTimeout(timer);
            done({
              ok: true,
              kind: "promise_rejected",
              thrown: ser(err),
              ms: elapsed(t0),
            });
          },
        );
        return;
      }
      resolve({
        ok: true,
        kind: "sync_return",
        value: ser(ret),
        ms: elapsed(t0),
      });
    });
  }

  // 支持在同一进程内按步引用前序调用结果的微型状态序列（如 beginProvidedPaste -> mark -> await -> finish
  // 或 elementAtPoint -> winAxElementFromToken -> elementValueReadAsync -> winAxElementRelease）。
  function resolveRefArg(arg, stepResults) {
    if (arg && typeof arg === "object" && !Array.isArray(arg) && typeof arg.$step === "number") {
      let cur = stepResults[arg.$step];
      if (arg.$path) {
        for (const seg of String(arg.$path).split(".")) {
          if (cur == null) return undefined;
          cur = cur[seg];
        }
      }
      return ser(cur);
    }
    return arg;
  }

  async function runSequence(steps, defaultCapMs) {
    const results = [];
    const rawValues = [];
    for (const step of steps) {
      const args = (step.args ?? []).map((a) => resolveRefArg(a, rawValues));
      const res = await invokeMethod(step.method, args, step.asyncCapMs ?? defaultCapMs);
      results.push({ label: step.label ?? step.method, method: step.method, ...res });
      rawValues.push(res.value !== undefined ? deserValue(res.value) : undefined);
    }
    return results;
  }

  out({ type: "ready", pid: process.pid, arch: process.arch, addon: resolvedAddon });

  const rl = createInterface({ input: process.stdin });
  rl.on("line", async (line) => {
    if (!line.trim()) return;
    let req;
    try {
      req = JSON.parse(line);
    } catch {
      process.stderr.write("[win-parity-worker] invalid JSON request\n");
      return;
    }
    const { id, op } = req;
    if (op === "ping") {
      out({ id, ok: true, pid: process.pid });
      return;
    }
    if (op === "keys") {
      const rawKeys = Object.keys(addon);
      const types = {};
      for (const k of rawKeys) types[k] = typeof addon[k];
      out({ id, ok: true, keys: rawKeys, sortedKeys: [...rawKeys].sort(), types });
      return;
    }
    if (op === "call") {
      const res = await invokeMethod(req.method, req.args, req.asyncCapMs ?? 5000);
      out({ id, ...res });
      return;
    }
    if (op === "sequence") {
      const results = await runSequence(req.steps ?? [], req.asyncCapMs ?? 5000);
      out({ id, ok: true, steps: results });
      return;
    }
    if (op === "shutdown") {
      out({ id, ok: true });
      process.exit(0);
    }
    out({ id, ok: false, error: `unknown op: ${String(op)}` });
  });
}

// =============================================================================
// 2. Host 进程代理（父进程管理单个 ELECTRON_RUN_AS_NODE=1 隔离宿主）
// =============================================================================

export class WinParityHost {
  constructor({ label, addonPath, electronPath, env = {}, defaultTimeoutMs = 15000 }) {
    this.label = label;
    this.addonPath = path.resolve(addonPath);
    this.electronPath = resolveElectronHost(electronPath);
    this.extraEnv = env;
    this.defaultTimeoutMs = defaultTimeoutMs;
    this.child = null;
    this.reqId = 0;
    this.pending = new Map();
    this.stderrTail = "";
    this.ready = false;
    this.bootError = null;
  }

  async start() {
    if (this.child && this.ready) return;
    if (!fs.existsSync(this.addonPath)) {
      throw new Error(`[${this.label}] addon 不存在: ${this.addonPath}`);
    }
    this.stderrTail = "";
    this.bootError = null;
    this.ready = false;

    const child = spawn(this.electronPath, [SELF_PATH, "--worker", this.addonPath], {
      env: {
        ...process.env,
        ...this.extraEnv,
        ELECTRON_RUN_AS_NODE: "1",
      },
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    this.child = child;

    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => {
      this.stderrTail += chunk;
      if (this.stderrTail.length > 4000) this.stderrTail = this.stderrTail.slice(-4000);
    });

    await new Promise((resolve, reject) => {
      const bootTimer = setTimeout(() => {
        this.close();
        reject(new Error(`[${this.label}] worker 启动超时; stderr=${this.stderrTail.slice(-400)}`));
      }, this.defaultTimeoutMs);

      let buf = "";
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (chunk) => {
        buf += chunk;
        let idx;
        while ((idx = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, idx).trim();
          buf = buf.slice(idx + 1);
          if (!line) continue;
          let msg;
          try {
            msg = JSON.parse(line);
          } catch {
            continue;
          }
          if (!this.ready) {
            if (msg.type === "ready") {
              this.ready = true;
              clearTimeout(bootTimer);
              resolve();
              continue;
            }
            if (msg.type === "boot_error") {
              this.bootError = msg.error;
              clearTimeout(bootTimer);
              reject(new Error(`[${this.label}] addon 加载失败: ${msg.error}`));
              continue;
            }
          }
          if (typeof msg.id === "number") {
            const waiter = this.pending.get(msg.id);
            if (waiter) {
              this.pending.delete(msg.id);
              clearTimeout(waiter.timer);
              waiter.resolve(msg);
            }
          }
        }
      });

      child.once("exit", (code, signal) => {
        const reason = `worker exited (code=${code}, signal=${signal ?? "none"})`;
        if (!this.ready) {
          clearTimeout(bootTimer);
          reject(new Error(`[${this.label}] ${reason}; stderr=${this.stderrTail.slice(-400)}`));
        }
        this.ready = false;
        this.child = null;
        for (const [id, waiter] of this.pending.entries()) {
          clearTimeout(waiter.timer);
          waiter.resolve({
            id,
            ok: false,
            crashed: true,
            kind: "crashed",
            error: reason,
            stderr: this.stderrTail.slice(-400),
          });
        }
        this.pending.clear();
      });
    });
  }

  async _send(payload, timeoutMs = this.defaultTimeoutMs) {
    if (!this.child || !this.ready) {
      await this.start();
    }
    const id = ++this.reqId;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        resolve({
          id,
          ok: false,
          timeout: true,
          kind: "timeout",
          error: `host timeout after ${timeoutMs}ms`,
        });
      }, timeoutMs);
      this.pending.set(id, { resolve, timer });
      try {
        this.child.stdin.write(JSON.stringify({ id, ...payload }) + "\n");
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        resolve({
          id,
          ok: false,
          crashed: true,
          kind: "crashed",
          error: String(err?.message ?? err),
        });
      }
    });
  }

  async ping() {
    return this._send({ op: "ping" }, 5000);
  }

  async keys() {
    return this._send({ op: "keys" }, 5000);
  }

  async call(method, args = [], opts = {}) {
    const asyncCapMs = opts.asyncCapMs ?? 5000;
    const timeoutMs = opts.timeoutMs ?? Math.max(asyncCapMs + 3000, this.defaultTimeoutMs);
    const res = await this._send(
      { op: "call", method, args: args.map((a) => ser(a)), asyncCapMs },
      timeoutMs,
    );
    if (res.timeout || res.crashed) {
      await this.restart().catch(() => {});
    }
    return res;
  }

  async sequence(steps, opts = {}) {
    const asyncCapMs = opts.asyncCapMs ?? 5000;
    const timeoutMs = opts.timeoutMs ?? Math.max(steps.length * asyncCapMs + 5000, this.defaultTimeoutMs);
    const encodedSteps = steps.map((s) => ({
      label: s.label,
      method: s.method,
      asyncCapMs: s.asyncCapMs,
      args: (s.args ?? []).map((a) =>
        a && typeof a === "object" && !Array.isArray(a) && typeof a.$step === "number" ? a : ser(a),
      ),
    }));
    const res = await this._send({ op: "sequence", steps: encodedSteps, asyncCapMs }, timeoutMs);
    if (res.timeout || res.crashed) {
      await this.restart().catch(() => {});
    }
    return res;
  }

  async restart() {
    await this.close();
    await this.start();
  }

  async close() {
    const child = this.child;
    this.child = null;
    this.ready = false;
    for (const waiter of this.pending.values()) {
      clearTimeout(waiter.timer);
    }
    this.pending.clear();
    if (!child) return;
    try {
      child.stdin.write(JSON.stringify({ id: ++this.reqId, op: "shutdown" }) + "\n");
    } catch {
      // ignore
    }
    await new Promise((resolve) => {
      const t = setTimeout(() => {
        try {
          child.kill("SIGKILL");
        } catch {
          // ignore
        }
        resolve();
      }, 1000);
      child.once("exit", () => {
        clearTimeout(t);
        resolve();
      });
    });
  }
}

// =============================================================================
// 3. 双端对照引擎（同时管理 orig + rebuilt 两个隔离进程，或单端 rebuilt）
// =============================================================================

export class WinParityEngine {
  constructor({ mode = "diff", origPath, rebuiltPath, electronPath, env = {}, defaultTimeoutMs = 15000 }) {
    this.mode = mode;
    this.origPath = origPath ? path.resolve(origPath) : null;
    this.rebuiltPath = path.resolve(rebuiltPath);
    this.electronPath = resolveElectronHost(electronPath);
    this.env = env;
    this.defaultTimeoutMs = defaultTimeoutMs;
    this.origHost =
      mode === "diff"
        ? new WinParityHost({
            label: "official",
            addonPath: this.origPath,
            electronPath: this.electronPath,
            env,
            defaultTimeoutMs,
          })
        : null;
    this.rebuiltHost = new WinParityHost({
      label: "rebuilt",
      addonPath: this.rebuiltPath,
      electronPath: this.electronPath,
      env,
      defaultTimeoutMs,
    });
  }

  async start() {
    if (this.origHost) await this.origHost.start();
    await this.rebuiltHost.start();
  }

  async keys() {
    const orig = this.origHost ? await this.origHost.keys() : null;
    const rebuilt = await this.rebuiltHost.keys();
    return { orig, rebuilt };
  }

  async call(method, args = [], opts = {}) {
    if (opts.fresh) {
      return this.freshCall(method, args, opts);
    }
    const orig = this.origHost ? await this.origHost.call(method, args, opts) : null;
    const rebuilt = await this.rebuiltHost.call(method, args, opts);
    return { orig, rebuilt };
  }

  /**
   * 为进程级一次性状态（如 dpiAwarenessInfo / startupError / ghostInit）拉起一次性干净子进程，
   * 彻底杜绝前序用例遗留状态污染。
   */
  async freshCall(method, args = [], opts = {}) {
    const runOne = async (label, addonPath) => {
      const host = new WinParityHost({
        label: `${label}-fresh`,
        addonPath,
        electronPath: this.electronPath,
        env: { ...this.env, ...(opts.env ?? {}) },
        defaultTimeoutMs: opts.timeoutMs ?? this.defaultTimeoutMs,
      });
      try {
        await host.start();
        return await host.call(method, args, opts);
      } catch (err) {
        return { ok: false, crashed: true, kind: "crashed", error: String(err?.message ?? err) };
      } finally {
        await host.close();
      }
    };
    const orig = this.origHost ? await runOne("official", this.origPath) : null;
    const rebuilt = await runOne("rebuilt", this.rebuiltPath);
    return { orig, rebuilt };
  }

  async sequence(steps, opts = {}) {
    const orig = this.origHost ? await this.origHost.sequence(steps, opts) : null;
    const rebuilt = await this.rebuiltHost.sequence(steps, opts);
    return { orig, rebuilt };
  }

  async close() {
    if (this.origHost) await this.origHost.close();
    await this.rebuiltHost.close();
  }
}

// =============================================================================
// 4. 类型保真比对器（输出明确 MATCH / DIFF 原因，拒绝模糊吞差）
// =============================================================================

export function summarizeTyped(t) {
  if (!Array.isArray(t)) return String(t);
  switch (t[0]) {
    case "u":
      return "undefined";
    case "n":
      return "null";
    case "b":
      return String(t[1]);
    case "num":
      return String(t[1]);
    case "str":
      return JSON.stringify(t[1].length > 80 ? t[1].slice(0, 77) + "..." : t[1]);
    case "big":
      return `${t[1]}n`;
    case "buf":
      return `Buffer(${Math.floor((t[1].length * 3) / 4)})`;
    case "err":
      return `${t[1]}: ${t[2]}`;
    case "arr":
      return `Array(${t[1].length})`;
    case "obj": {
      const keys = t[2].map(([k]) => k);
      const preview = keys.slice(0, 6).join(",");
      return `{${preview}${keys.length > 6 ? `,+${keys.length - 6}` : ""}}`;
    }
    case "missing":
      return "<MISSING>";
    case "pending":
      return "<PENDING>";
    default:
      return JSON.stringify(t).slice(0, 80);
  }
}

export function summarizeCallResult(res) {
  if (!res) return "<none>";
  if (res.kind === "missing") return "MISSING_EXPORT";
  if (res.kind === "crashed") return `CRASHED(${res.error ?? "exit"})`;
  if (res.kind === "timeout") return `TIMEOUT(${res.error ?? ""})`;
  if (res.kind === "sync_throw") return `THROW(${summarizeTyped(res.thrown)})`;
  if (res.kind === "promise_rejected") return `REJECT(${summarizeTyped(res.thrown)})`;
  if (res.kind === "promise_pending") return `PENDING(${res.ms}ms)`;
  if (res.kind === "promise_resolved") return `Promise<${summarizeTyped(res.value)}>`;
  return summarizeTyped(res.value);
}

function normalizeTyped(t, opts = {}) {
  if (!Array.isArray(t)) return t;
  const tag = t[0];
  if (tag === "buf" && opts.shapeOnlyBuffer) return ["buf", "<bytes>"];
  if (tag === "big" && opts.normalizeBigInt) return ["big", "<bigint>"];
  if (tag === "str") {
    let s = t[1];
    if (opts.normalizeDynamicStrings) {
      s = s.replace(/:generation:\d+/g, ":generation:<n>");
      s = s.replace(/^ptr:\d+:[0-9a-fA-F]+$/, "ptr:<pid>:<ptr>");
      s = s.replace(/^rt:\d+:[\w-]+$/, "rt:<pid>:<id>");
      if (/^\d+:\d+$/.test(s)) s = "<pid>:<filetime>";
    }
    return ["str", s];
  }
  if (tag === "arr") {
    if (opts.shapeOnlyArray) {
      const sample = t[1].length > 0 ? normalizeTyped(t[1][0], opts) : null;
      return ["arr_shape", t[1].length > 0 ? "nonempty" : "empty", sample];
    }
    return ["arr", t[1].map((item) => normalizeTyped(item, opts))];
  }
  if (tag === "obj") {
    const entries = t[2]
      .map(([k, v]) => {
        if (opts.volatileKeys?.has(k)) {
          return [k, ["volatile", Array.isArray(v) ? v[0] : typeof v]];
        }
        return [k, normalizeTyped(v, opts)];
      })
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return ["obj", t[1], entries];
  }
  return t;
}

export function compareCallResults(origRes, rebuiltRes, opts = {}) {
  if (!origRes || !rebuiltRes) {
    return { match: false, reason: "missing_result" };
  }
  if (origRes.kind === "missing" || rebuiltRes.kind === "missing") {
    if (origRes.kind === rebuiltRes.kind) return { match: true, reason: "both_missing" };
    return { match: false, reason: `export_presence_mismatch (orig=${origRes.kind}, rebuilt=${rebuiltRes.kind})` };
  }
  if (origRes.kind === "crashed" || rebuiltRes.kind === "crashed") {
    return { match: false, reason: `host_crashed (orig=${origRes.kind}, rebuilt=${rebuiltRes.kind})` };
  }
  if (origRes.kind === "timeout" || rebuiltRes.kind === "timeout") {
    return { match: false, reason: `host_timeout (orig=${origRes.kind}, rebuilt=${rebuiltRes.kind})` };
  }
  // 同步 vs Promise 返回形态必须 100% 一致（蓝图红线：如 holdKeyGlobalAsync 必须返回 Promise）
  if (origRes.kind !== rebuiltRes.kind) {
    return {
      match: false,
      reason: `return_kind_mismatch (orig=${origRes.kind}, rebuilt=${rebuiltRes.kind})`,
    };
  }
  if (origRes.kind === "sync_throw" || origRes.kind === "promise_rejected") {
    const oe = origRes.thrown;
    const re = rebuiltRes.thrown;
    const oName = Array.isArray(oe) && oe[0] === "err" ? oe[1] : String(oe);
    const rName = Array.isArray(re) && re[0] === "err" ? re[1] : String(re);
    const oMsg = Array.isArray(oe) && oe[0] === "err" ? oe[2] : "";
    const rMsg = Array.isArray(re) && re[0] === "err" ? re[2] : "";
    if (oName !== rName) {
      return { match: false, reason: `error_type_mismatch (orig=${oName}, rebuilt=${rName})` };
    }
    if (oMsg !== rMsg) {
      return {
        match: false,
        reason: `error_message_mismatch (orig=${JSON.stringify(oMsg)}, rebuilt=${JSON.stringify(rMsg)})`,
      };
    }
    return { match: true, reason: "match" };
  }

  if (opts.compareMode === "type_only") {
    const ot = Array.isArray(origRes.value) ? origRes.value[0] : typeof origRes.value;
    const rt = Array.isArray(rebuiltRes.value) ? rebuiltRes.value[0] : typeof rebuiltRes.value;
    if (ot !== rt) {
      return { match: false, reason: `value_type_mismatch (orig=${ot}, rebuilt=${rt})` };
    }
    return { match: true, reason: "match(type)" };
  }

  if (opts.compareMode === "keys_only") {
    const getKeys = (v) =>
      Array.isArray(v) && v[0] === "obj" ? v[2].map(([k]) => k).sort() : null;
    const ok = getKeys(origRes.value);
    const rk = getKeys(rebuiltRes.value);
    if (!ok || !rk) {
      const exact = JSON.stringify(origRes.value) === JSON.stringify(rebuiltRes.value);
      return exact
        ? { match: true, reason: "match" }
        : {
            match: false,
            reason: `value_mismatch (orig=${summarizeTyped(origRes.value)}, rebuilt=${summarizeTyped(rebuiltRes.value)})`,
          };
    }
    const missing = ok.filter((k) => !rk.includes(k));
    const extra = rk.filter((k) => !ok.includes(k));
    if (missing.length || extra.length) {
      return {
        match: false,
        reason: `object_keys_mismatch (missing=[${missing.join(",")}], extra=[${extra.join(",")}])`,
      };
    }
    return { match: true, reason: "match(keys)" };
  }

  const normOrig = normalizeTyped(origRes.value, opts);
  const normRebuilt = normalizeTyped(rebuiltRes.value, opts);
  if (JSON.stringify(normOrig) !== JSON.stringify(normRebuilt)) {
    return {
      match: false,
      reason: `value_mismatch (orig=${summarizeTyped(origRes.value)}, rebuilt=${summarizeTyped(rebuiltRes.value)})`,
    };
  }
  return { match: true, reason: "match" };
}

// 若以 --worker 启动，则进入隔离宿主循环
const workerIdx = process.argv.indexOf("--worker");
if (workerIdx >= 0) {
  const addonArg = process.argv[workerIdx + 1];
  if (!addonArg) {
    process.stderr.write("usage: win-parity-engine.mjs --worker <addonPath>\n");
    process.exit(2);
  }
  runWorkerMode(addonArg);
}
