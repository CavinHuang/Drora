#!/usr/bin/env node
/**
 * Windows CUA Helper 23 项完整命名管道端到端双端对照（官方 4.0.0 vs 我方自建）。
 *
 * 迁自真机验收脚本，已清除全部私有机器硬编码路径，统一通过 CLI 参数或环境变量指定：
 *   --orig-addon <path>      官方 ax_native.node（回退 AX_NATIVE_ORIG → 仓内 native/reverse/baseline/official-4.0.0-win-x64.node）
 *   --rebuilt-addon <path>   我方定版产物（回退 AX_NATIVE_REBUILT → 位置参数 argv[2] → runtime/cua-helper/build/Release/
 *                            {win32-arm64/,}ax_native.node（按 process.arch）→ native/reverse/out/<arch>/Release →
 *                            native/reverse/build/Release 的 ax_native_win.node）
 *   --orig-helper <path>     官方 windows-helper.js（回退 ZCODE_ORIG_HELPER_ENTRY → 由 orig-addon 推导 → 仓内 runtime/cua-helper/dist/windows-helper.js）
 *   --rebuilt-helper <path>  我方 windows-helper.js（回退 ZCODE_REBUILT_HELPER_ENTRY → 仓内 runtime/cua-helper/dist/windows-helper.js）
 *   --electron <path>        Electron 宿主 exe（回退 PROBE_ELECTRON / ZCODE_ELECTRON_PATH → 仓内 electron.exe → process.execPath）
 *   --json-out <path>        可选：输出结构化 JSON 对照报告
 */

"use strict";

const { spawn, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const TOOL_DIR = __dirname;
const PKG_DIR = path.resolve(TOOL_DIR, "..");
const REPO_ROOT = path.resolve(PKG_DIR, "..", "..");
const DEFAULT_ELECTRON = path.join(REPO_ROOT, "node_modules", "electron", "dist", "electron.exe");
const DEFAULT_REPO_HELPER = path.join(PKG_DIR, "runtime", "cua-helper", "dist", "windows-helper.js");
// W17：官方参照物入库副本从 build/Release/ax_native.node 迁至专属非运行目录——旧位置会被
// helperAddonLoader 的 in-tree 上溯误载（把官方旧版当成我方 dev 回退），迁出后此处的默认回退路径
// 同步更新（与 ci.yml AX_NATIVE_ORIG 同源）。
const DEFAULT_ORIG_ADDON = path.join(
  PKG_DIR,
  "native",
  "reverse",
  "baseline",
  "official-4.0.0-win-x64.node",
);
// W17：我方定版产物的仓内唯一落位是 runtime/cua-helper（x64=build/Release/ax_native.node，
// arm64=build/Release/win32-arm64/ax_native.node），路径口径与 tools/e2e-fork-win.cjs 同源：
// runtime/cua-helper/package.json 的 droraCuaRuntime.windows.nativeAddonsByArch?.[process.arch] ?? nativeAddon。
const RUNTIME_ROOT = path.join(PKG_DIR, "runtime", "cua-helper");
const DEFAULT_RUNTIME_ADDON_REL_BY_ARCH = {
  x64: "build/Release/ax_native.node",
  arm64: "build/Release/win32-arm64/ax_native.node",
};

/** 契约里的相对产物路径必须是规范相对路径（非绝对、无空段/./..），否则视为不可用。 */
function isCanonicalRelativeAddonPath(value) {
  if (typeof value !== "string" || value.length === 0 || path.isAbsolute(value)) return false;
  return !value
    .split(/[\\/]+/)
    .some((segment) => segment === "" || segment === "." || segment === "..");
}

/** 读取 runtime/cua-helper 契约里与当前 process.arch 匹配的定版产物相对路径；契约不可读时回退固定布局。 */
function defaultRuntimeAddonRel() {
  let contract;
  try {
    contract = JSON.parse(fs.readFileSync(path.join(RUNTIME_ROOT, "package.json"), "utf8"))
      .droraCuaRuntime?.windows;
  } catch {
    contract = undefined;
  }
  const rel = contract?.nativeAddonsByArch?.[process.arch] ?? contract?.nativeAddon;
  if (isCanonicalRelativeAddonPath(rel)) return rel;
  return DEFAULT_RUNTIME_ADDON_REL_BY_ARCH[process.arch] ?? DEFAULT_RUNTIME_ADDON_REL_BY_ARCH.x64;
}

/** 我方 addon 的默认回退候选：runtime 定版（按架构）→ out/<arch>/Release 归档 → 本地单架构旧落位。 */
function defaultRebuiltAddonCandidates() {
  return [
    path.join(RUNTIME_ROOT, defaultRuntimeAddonRel()),
    path.join(PKG_DIR, "native", "reverse", "out", process.arch, "Release", "ax_native_win.node"),
    path.join(PKG_DIR, "native", "reverse", "build", "Release", "ax_native_win.node"),
  ];
}

function parseCli(argv) {
  const opts = {
    origAddon: undefined,
    rebuiltAddon: undefined,
    origHelper: undefined,
    rebuiltHelper: undefined,
    electron: undefined,
    jsonOut: undefined,
    positional: [],
  };
  const take = (flag, i) => {
    const eq = `${flag}=`;
    if (argv[i] === flag) return { value: argv[i + 1], next: i + 1 };
    if (argv[i].startsWith(eq)) return { value: argv[i].slice(eq.length), next: i };
    return null;
  };
  for (let i = 0; i < argv.length; i += 1) {
    let m;
    if ((m = take("--orig-addon", i))) { opts.origAddon = m.value; i = m.next; continue; }
    if ((m = take("--rebuilt-addon", i))) { opts.rebuiltAddon = m.value; i = m.next; continue; }
    if ((m = take("--orig-helper", i))) { opts.origHelper = m.value; i = m.next; continue; }
    if ((m = take("--rebuilt-helper", i))) { opts.rebuiltHelper = m.value; i = m.next; continue; }
    if ((m = take("--electron", i))) { opts.electron = m.value; i = m.next; continue; }
    if ((m = take("--json-out", i))) { opts.jsonOut = m.value; i = m.next; continue; }
    if (!argv[i].startsWith("--")) opts.positional.push(argv[i]);
    else throw new Error(`未知参数: ${argv[i]}`);
  }
  return opts;
}

function firstExisting(candidates) {
  for (const c of candidates) {
    if (!c) continue;
    const resolved = path.resolve(c);
    if (fs.existsSync(resolved)) return resolved;
  }
  return null;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const j = (v) => {
  const s = JSON.stringify(v, (_k, val) => {
    if (typeof val === "string" && val.length > 90) {
      return `${val.slice(0, 32)}...(len=${val.length})`;
    }
    return val;
  });
  return s && s.length > 320 ? `${s.slice(0, 320)}...` : s;
};

/**
 * 通过隔离的 ELECTRON_RUN_AS_NODE 子进程探测受控记事本的顶层窗口 ID，
 * 避免在标准 node CLI 进程中直接 require Electron 44 ABI 的原生插件失败。
 */
function lookupWindowIdViaElectron(electronHost, addonPath, pid) {
  const script =
    "const a=require(process.argv[1]);" +
    "const pid=Number(process.argv[2]);" +
    "const wins=a.listWindows(pid)||[];" +
    "const wid=wins[0]?.window_id ?? null;" +
    "process.stdout.write(JSON.stringify({wid, count:wins.length}));";
  const res = spawnSync(electronHost, ["-e", script, addonPath, String(pid)], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
    encoding: "utf8",
    timeout: 15000,
    windowsHide: true,
  });
  if (res.status !== 0) return null;
  try {
    const parsed = JSON.parse((res.stdout || "").trim());
    return parsed.wid ?? null;
  } catch {
    return null;
  }
}

async function runHelperScenario(label, electronHost, helperEntry, addonPath, pid, wid) {
  const pipe = `\\\\.\\pipe\\zcode-e2e-${label}-${randomUUID().slice(0, 8)}`;
  const child = spawn(
    electronHost,
    [helperEntry, "--socket", pipe, "--parent-pid", String(process.pid)],
    {
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: "1",
        ZCODE_CUA_DEV_MODE: "1",
        ZCODE_CUA_NATIVE_ADDON: addonPath,
        ZCODE_CUA_HELPER_ADDON: addonPath,
      },
      stdio: ["ignore", "pipe", "pipe", "ipc"],
      windowsHide: true,
    },
  );
  let ready = false;
  let stderr = "";
  child.stderr.on("data", (d) => {
    stderr += d.toString();
    if (stderr.length > 4000) stderr = stderr.slice(-4000);
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`${label} ready timeout; stderr=${stderr.slice(0, 300)}`)),
      20000,
    );
    const onReady = () => {
      if (ready) return;
      ready = true;
      clearTimeout(timer);
      resolve();
    };
    child.on("message", (msg) => {
      if (msg && msg.type === "ready") onReady();
    });
    let buf = "";
    child.stdout.on("data", (d) => {
      buf += d.toString();
      if (buf.includes('"type":"ready"')) onReady();
    });
    child.once("exit", (c) => {
      if (!ready) {
        clearTimeout(timer);
        reject(new Error(`${label} exit ${c}: ${stderr.slice(0, 300)}`));
      }
    });
  });

  const sock = net.createConnection(pipe);
  await new Promise((res, rej) => {
    sock.once("connect", res);
    sock.once("error", rej);
  });
  let buf = "";
  let reqSeq = 0;
  const pending = new Map();
  sock.on("data", (chunk) => {
    buf += chunk.toString();
    let idx;
    while ((idx = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      const cb = pending.get(msg.id);
      if (cb) {
        pending.delete(msg.id);
        cb(msg);
      }
    }
  });
  const call = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++reqSeq;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`${label} rpc ${method} timeout`));
      }, 30000);
      pending.set(id, (msg) => {
        clearTimeout(timer);
        resolve(msg);
      });
      sock.write(JSON.stringify({ id, method, params }) + "\n");
    });

  const out = {};
  try {
    out.authenticate = await call("authenticate", { clientApiVersion: 3, role: "tool" });
    out.permission_status = await call("permission_status", {});
    out.input_permission_status = await call("input_permission_status", {});
    out.screen_capture_status = await call("screen_capture_status", {});
    out.supports_accessibility = await call("supports_accessibility", {});
    out.list_applications = await call("list_applications", {});
    out.application_info = await call("application_info", { app_ref: { pid } });
    out.list_windows = await call("list_windows", { app_ref: { pid } });
    out.capture_app_no_shot = await call("capture_app", {
      app_ref: { pid, window_id: wid },
      include_screenshot: false,
    });
    out.capture_app_with_shot = await call("capture_app", {
      app_ref: { pid, window_id: wid },
      include_screenshot: true,
    });
    // 使用本次观测产出的真实 element native token
    const edit = (
      out.capture_app_with_shot?.result?.elements ||
      out.capture_app_no_shot?.result?.elements ||
      []
    ).find((e) => e.editable || /edit/i.test(e.role));
    if (edit && edit.native) {
      out.read_element = await call("read_element", { native: edit.native });
      out.element_focus = await call("element_focus", { native: edit.native });
      out.element_set_value = await call("element_set_value", {
        native: edit.native,
        value: `e2e-${label}`,
      });
      out.read_after_set = await call("read_element", { native: edit.native });
      out.element_select_text = await call("element_select_text", {
        native: edit.native,
        range: [0, 3],
      });
      out.element_scroll = await call("element_scroll", {
        native: edit.native,
        direction: "down",
        amount: 1,
      });
      out.paste = await call("paste", {
        app_ref: { pid, window_id: wid },
        text: ` pasted-${label}`,
      });
      out.read_after_paste = await call("read_element", { native: edit.native });
    }
    const winB = out.capture_app_no_shot?.result?.window?.bounds;
    if (winB) {
      const cx = Math.round(winB[0] + winB[2] / 2);
      const cy = Math.round(winB[1] + winB[3] / 2);
      out.element_at_point = await call("element_at_point", { x: cx, y: cy });
      out.click = await call("click", { point: { x: cx, y: cy }, app_ref: { pid, window_id: wid } });
      out.type_text = await call("type_text", { text: "!", app_ref: { pid, window_id: wid } });
      out.press_key = await call("press_key", { text: "enter", app_ref: { pid, window_id: wid } });
      if (edit && edit.native) {
        out.read_after_type = await call("read_element", { native: edit.native });
      }
    }
  } finally {
    sock.end();
    const exited = new Promise((r) => child.once("exit", (code) => r(code)));
    try {
      if (child.connected) {
        child.send({ protocol: "zcode-cua-windows-dev/v1", type: "shutdown" });
      }
    } catch {
      // ignore
    }
    const code = await Promise.race([exited, sleep(5000).then(() => null)]);
    if (code === null) {
      try {
        child.kill();
      } catch {
        // ignore
      }
    }
  }
  return out;
}

async function main() {
  const opts = parseCli(process.argv.slice(2));
  const electronHost = firstExisting([
    opts.electron,
    process.env.PROBE_ELECTRON,
    process.env.ZCODE_ELECTRON_PATH,
    DEFAULT_ELECTRON,
    process.execPath,
  ]);
  const origAddon = firstExisting([
    opts.origAddon,
    process.env.AX_NATIVE_ORIG,
    DEFAULT_ORIG_ADDON,
  ]);
  const rebuiltAddon = firstExisting([
    opts.rebuiltAddon,
    opts.positional[0],
    process.env.AX_NATIVE_REBUILT,
    ...defaultRebuiltAddonCandidates(),
  ]);
  const derivedOrigHelper = origAddon
    ? path.resolve(path.dirname(origAddon), "..", "..", "dist", "windows-helper.js")
    : null;
  const origHelper = firstExisting([
    opts.origHelper,
    process.env.ZCODE_ORIG_HELPER_ENTRY,
    derivedOrigHelper,
    DEFAULT_REPO_HELPER,
  ]);
  const rebuiltHelper = firstExisting([
    opts.rebuiltHelper,
    process.env.ZCODE_REBUILT_HELPER_ENTRY,
    DEFAULT_REPO_HELPER,
  ]);

  for (const [label, p] of [
    ["electron", electronHost],
    ["orig-addon", origAddon],
    ["rebuilt-addon", rebuiltAddon],
    ["orig-helper", origHelper],
    ["rebuilt-helper", rebuiltHelper],
  ]) {
    if (!p || !fs.existsSync(p)) {
      console.error(`[BROKER FULL E2E] 缺少必要路径 (${label}): ${p ?? "<unset>"}`);
      process.exit(2);
    }
  }

  const np = spawn("notepad.exe", [], { detached: true, stdio: "ignore" });
  np.unref();
  const pid = np.pid;
  let wid = null;
  for (let i = 0; i < 15 && !wid; i += 1) {
    await sleep(300);
    wid = lookupWindowIdViaElectron(electronHost, origAddon, pid);
  }
  console.log(
    `[BROKER FULL E2E] host=${path.basename(electronHost)} notepad pid=${pid} wid=${wid}\n` +
      `  origAddon    = ${origAddon}\n` +
      `  rebuiltAddon = ${rebuiltAddon}\n` +
      `  origHelper   = ${origHelper}\n` +
      `  rebuiltHelper= ${rebuiltHelper}\n`,
  );

  let o;
  let r;
  try {
    o = await runHelperScenario("orig", electronHost, origHelper, origAddon, pid, wid);
    r = await runHelperScenario("rest", electronHost, rebuiltHelper, rebuiltAddon, pid, wid);
  } finally {
    try {
      process.kill(pid);
    } catch {
      // ignore
    }
  }

  const summarize = (k, v) => {
    if (!v) return "MISSING";
    if (!v.ok) return `ERR(${v.error?.code}: ${String(v.error?.message || "").slice(0, 110)})`;
    const res = v.result;
    if (k === "list_applications") {
      return `OK(count=${Array.isArray(res) ? res.length : res?.applications?.length})`;
    }
    if (k === "list_windows") {
      return `OK(count=${Array.isArray(res) ? res.length : res?.windows?.length}, first=${j(Array.isArray(res) ? res[0] : res?.windows?.[0])})`;
    }
    if (k === "capture_app_no_shot") {
      return `OK(app=${res?.app?.name}, els=${res?.elements?.length}, win=${j(res?.window?.bounds)})`;
    }
    if (k === "capture_app_with_shot") {
      const sh = res?.screenshot;
      const b64 =
        sh?.data_base64 || sh?.base64 || sh?.png_base64 || (typeof sh === "string" ? sh : null);
      return `OK(app=${res?.app?.name}, shotKeys=${sh ? Object.keys(sh).join(",") : "null"}, b64Len=${b64?.length ?? 0}, err=${res?.screenshot_error ?? null})`;
    }
    if (k.startsWith("read_")) return `OK(value=${JSON.stringify(res?.value)})`;
    return `OK(${j(res)})`;
  };

  let match = 0;
  let diff = 0;
  const rows = [];
  for (const k of Object.keys(o)) {
    const os = summarize(k, o[k]);
    const rs = summarize(k, r[k]);
    const sameOk = Boolean(o[k]?.ok) === Boolean(r[k]?.ok);
    const sameShot =
      k !== "capture_app_with_shot" ||
      Boolean(o[k]?.result?.screenshot) === Boolean(r[k]?.result?.screenshot);
    const sameApps =
      k !== "list_applications" ||
      (Array.isArray(o[k]?.result) &&
        Array.isArray(r[k]?.result) &&
        o[k].result.length === r[k].result.length);
    const ok = sameOk && sameShot && sameApps;
    if (ok) match += 1;
    else diff += 1;
    rows.push({ method: k, match: ok, orig: os, rebuilt: rs });
    console.log(`${ok ? "MATCH" : "DIFF "} ${k}`);
    console.log(`   ORIG: ${os}`);
    console.log(`   REST: ${rs}`);
  }
  console.log(`\n=== BROKER E2E SUMMARY: ${match} MATCH / ${diff} DIFF ===`);

  if (opts.jsonOut) {
    const outPath = path.resolve(opts.jsonOut);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(
      outPath,
      JSON.stringify(
        {
          electronHost,
          origAddon,
          rebuiltAddon,
          origHelper,
          rebuiltHelper,
          match,
          diff,
          rows,
        },
        null,
        2,
      ),
    );
  }
  process.exit(diff === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error("[BROKER FULL E2E] FATAL:", err && err.stack ? err.stack : err);
  process.exit(2);
});
