#!/usr/bin/env node
/**
 * Windows CUA Helper 23 项完整命名管道端到端双端对照（官方 4.0.0 vs 我方自建）。
 *
 * 迁自真机验收脚本，已清除全部私有机器硬编码路径，统一通过 CLI 参数或环境变量指定：
 *   --orig-addon <path>      官方 ax_native.node（回退 AX_NATIVE_ORIG → 仓内 native/reverse/baseline/official-4.0.0-win-x64.node）
 *   --rebuilt-addon <path>   我方定版产物（回退 AX_NATIVE_REBUILT → 位置参数 argv[2] → runtime/cua-helper/build/Release/
 *                            {win32-arm64/,}ax_native.node（按 process.arch）→ native/reverse/out/<arch>/Release →
 *                            native/reverse/build/Release 的 ax_native_win.node）
 *   --orig-helper <path>     官方 windows-helper.js（回退 ZCODE_ORIG_HELPER_ENTRY → 由 orig-addon 推导；缺失即失败）
 *   --rebuilt-helper <path>  我方 windows-helper.js（回退 ZCODE_REBUILT_HELPER_ENTRY → 仓内 runtime/cua-helper/dist/windows-helper.js）
 *   --electron <path>        Electron 宿主 exe（回退 PROBE_ELECTRON / ZCODE_ELECTRON_PATH → 仓内 electron.exe → process.execPath）
 *   --json-out <path>        可选：输出结构化 JSON 对照报告
 */

"use strict";

const { spawn, spawnSync } = require("node:child_process");
const fs = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { isDeepStrictEqual } = require("node:util");
const { setTimeout: delay } = require("node:timers/promises");
const {
  recordHelperControl,
  shutdownHelper,
  watchHelperExit,
} = require("../native/reverse/parity/win-parity-isolated-helper.cjs");
const net = require("node:net");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const TOOL_DIR = __dirname;
const PKG_DIR = path.resolve(TOOL_DIR, "..");
const REPO_ROOT = path.resolve(PKG_DIR, "..", "..");
const DEFAULT_ELECTRON = path.join(REPO_ROOT, "node_modules", "electron", "dist", "electron.exe");
const DEFAULT_REPO_HELPER = path.join(
  PKG_DIR,
  "runtime",
  "cua-helper",
  "dist",
  "windows-helper.js",
);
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
async function defaultRuntimeAddonRel() {
  let contract;
  try {
    contract = JSON.parse(await fs.readFile(path.join(RUNTIME_ROOT, "package.json"), "utf8"))
      .droraCuaRuntime?.windows;
  } catch {
    contract = undefined;
  }
  const rel = contract?.nativeAddonsByArch?.[process.arch] ?? contract?.nativeAddon;
  if (isCanonicalRelativeAddonPath(rel)) return rel;
  return DEFAULT_RUNTIME_ADDON_REL_BY_ARCH[process.arch] ?? DEFAULT_RUNTIME_ADDON_REL_BY_ARCH.x64;
}

/** 我方 addon 的默认回退候选：runtime 定版（按架构）→ out/<arch>/Release 归档 → 本地单架构旧落位。 */
async function defaultRebuiltAddonCandidates() {
  return [
    path.join(RUNTIME_ROOT, await defaultRuntimeAddonRel()),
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
    if ((m = take("--orig-addon", i))) {
      opts.origAddon = m.value;
      i = m.next;
      continue;
    }
    if ((m = take("--rebuilt-addon", i))) {
      opts.rebuiltAddon = m.value;
      i = m.next;
      continue;
    }
    if ((m = take("--orig-helper", i))) {
      opts.origHelper = m.value;
      i = m.next;
      continue;
    }
    if ((m = take("--rebuilt-helper", i))) {
      opts.rebuiltHelper = m.value;
      i = m.next;
      continue;
    }
    if ((m = take("--electron", i))) {
      opts.electron = m.value;
      i = m.next;
      continue;
    }
    if ((m = take("--json-out", i))) {
      opts.jsonOut = m.value;
      i = m.next;
      continue;
    }
    if (!argv[i].startsWith("--")) opts.positional.push(argv[i]);
    else throw new Error(`未知参数: ${argv[i]}`);
  }
  return opts;
}

async function firstExisting(candidates) {
  for (const candidate of candidates) {
    if (!candidate) continue;
    const resolved = path.resolve(candidate);
    const info = await fs.stat(resolved, { bigint: true }).catch(() => null);
    if (info?.isFile()) return { path: resolved, info };
  }
  return null;
}

function sameFile(a, b) {
  return a && b && a.info.dev === b.info.dev && a.info.ino === b.info.ino;
}

async function resolveBrokerPaths(opts, env = process.env) {
  const origAddon = await firstExisting([
    opts.origAddon ?? env.AX_NATIVE_ORIG ?? DEFAULT_ORIG_ADDON,
  ]);
  const derivedOrigHelper =
    origAddon &&
    path.resolve(path.dirname(origAddon.path), "..", "..", "dist", "windows-helper.js");
  const candidates = {
    electron: await firstExisting([
      opts.electron,
      env.PROBE_ELECTRON,
      env.ZCODE_ELECTRON_PATH,
      DEFAULT_ELECTRON,
      process.execPath,
    ]),
    origAddon,
    rebuiltAddon: await firstExisting([
      opts.rebuiltAddon ?? opts.positional?.[0] ?? env.AX_NATIVE_REBUILT,
      ...(await defaultRebuiltAddonCandidates()),
    ]),
    // 入库官方 addon 不携带 Helper；只能显式指定或从官方发行物的 build/Release 向上推导。
    origHelper: await firstExisting([
      opts.origHelper ?? env.ZCODE_ORIG_HELPER_ENTRY ?? derivedOrigHelper,
    ]),
    rebuiltHelper: await firstExisting([
      opts.rebuiltHelper ?? env.ZCODE_REBUILT_HELPER_ENTRY ?? DEFAULT_REPO_HELPER,
    ]),
  };
  for (const [key, entry] of Object.entries(candidates)) {
    const label = key.replace(/[A-Z]/g, (char) => "-" + char.toLowerCase());
    if (!entry) throw new Error("缺少必要路径 (" + label + ")");
  }
  if (
    sameFile(origAddon, candidates.rebuiltAddon) ||
    sameFile(candidates.origHelper, candidates.rebuiltHelper) ||
    sameFile(candidates.origHelper, await firstExisting([DEFAULT_REPO_HELPER]))
  ) {
    throw new Error("官方与我方输入指向同一份文件");
  }
  return Object.fromEntries(Object.entries(candidates).map(([key, entry]) => [key, entry.path]));
}

/**
 * 通过隔离的 ELECTRON_RUN_AS_NODE 子进程探测受控记事本的顶层窗口 ID，
 * 避免在标准 node CLI 进程中直接 require Electron 44 ABI 的原生插件失败。
 */
function lookupWindowIdViaElectron(electronHost, addonPath, pid, fixtureName) {
  const script =
    "const a=require(process.argv[1]);" +
    "const pid=Number(process.argv[2]);" +
    "const wins=a.listWindows(pid)||[];" +
    "const wid=wins.find(w=>w.title?.includes(process.argv[3]))?.window_id ?? null;" +
    "process.stdout.write(JSON.stringify({wid, count:wins.length}));";
  const res = spawnSync(electronHost, ["-e", script, addonPath, String(pid), fixtureName], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
    encoding: "utf8",
    timeout: 15000,
    windowsHide: true,
  });
  if (res.status !== 0) return null;
  try {
    const parsed = JSON.parse((res.stdout || "").trim());
    return Number.isSafeInteger(parsed.wid) && parsed.wid > 0 ? parsed.wid : null;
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
  const lifecycle = watchHelperExit(child);
  const messages = [];
  child.on("message", (msg) => recordHelperControl(messages, msg));
  child.stdout.resume();
  child.stderr.resume();
  let sock;
  const out = {};
  let failure;
  let exit;
  try {
    const deadline = Date.now() + 20000;
    while (!messages.includes("ready")) {
      if (lifecycle.observed() || messages.includes("error")) throw new Error("Helper 就绪前失败");
      if (Date.now() >= deadline) throw new Error("Helper ready 超时");
      await delay(50);
    }
    if (
      !messages.includes("transport_ready") ||
      messages.indexOf("transport_ready") > messages.indexOf("ready")
    ) {
      throw new Error("Helper IPC 缺少有序的就绪证据");
    }

    sock = net.createConnection(pipe);
    let socketError;
    sock.on("error", (error) => {
      socketError = error;
    });
    sock.setTimeout(30000, () => sock.destroy(new Error("broker socket 超时")));
    await new Promise((resolve, reject) => {
      sock.once("connect", resolve);
      sock.once("error", reject);
    });
    sock.setEncoding("utf8");
    let buf = "";
    let reqSeq = 0;
    const pending = new Map();
    sock.on("data", (chunk) => {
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
          sock.destroy(new Error("broker 回复不是 JSON"));
          return;
        }
        pending.get(msg?.id)?.(msg);
      }
    });
    sock.on("close", () => {
      for (const complete of pending.values()) complete(undefined);
    });
    const call = (method, params = {}) =>
      new Promise((resolve, reject) => {
        if (sock.destroyed) {
          reject(new Error("broker socket 已关闭"));
          return;
        }
        const id = ++reqSeq;
        const timer = setTimeout(() => complete(undefined), 30000);
        const complete = (msg) => {
          clearTimeout(timer);
          pending.delete(id);
          if (msg) resolve(msg);
          else
            reject(
              new Error("broker " + method + " 无应答：" + (socketError?.code ?? "超时或连接关闭")),
            );
        };
        pending.set(id, complete);
        sock.write(JSON.stringify({ id, method, params }) + "\n");
      });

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
    const capture = out.capture_app_no_shot?.result;
    if (!captureTargets(capture, { pid, wid })) throw new Error("采集未证明命中自建记事本");
    const edit = capture.elements.find(
      (e) => ownsElement(e, pid) && (e.editable || /edit/i.test(e.role)),
    );
    if (edit && ownsElement(edit, pid)) {
      out.read_element = await call("read_element", { native: edit.native });
      out.element_focus = await call("element_focus", { native: edit.native });
      out.element_set_value = await call("element_set_value", {
        native: edit.native,
        value: SET_TEXT,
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
        text: PASTE_TEXT,
      });
      out.read_after_paste = await call("read_element", { native: edit.native });
    }
    const winB = out.capture_app_no_shot?.result?.window?.bounds;
    if (winB) {
      const cx = Math.round(winB[0] + winB[2] / 2);
      const cy = Math.round(winB[1] + winB[3] / 2);
      out.element_at_point = await call("element_at_point", { x: cx, y: cy });
      // 坐标采样被其它窗挡住时，不向未知窗口发输入。
      if (!ownsElement(out.element_at_point?.result, pid))
        throw new Error("采样点未命中自建记事本");
      out.click = await call("click", {
        point: { x: cx, y: cy },
        app_ref: { pid, window_id: wid },
      });
      out.type_text = await call("type_text", { text: "!", app_ref: { pid, window_id: wid } });
      out.press_key = await call("press_key", { text: "enter", app_ref: { pid, window_id: wid } });
      if (edit && ownsElement(edit, pid)) {
        out.read_after_type = await call("read_element", { native: edit.native });
      }
    }
  } catch (error) {
    failure = error.message;
  } finally {
    sock?.destroy();
    exit = await shutdownHelper(child, lifecycle, 5000);
  }
  return { out, failure, exit, helperPid: child.pid };
}

function ownsElement(element, pid) {
  // broker 对外的 native 是不透明 token；属主由独立的 owner_pid 字段提供。
  return (
    Number.isSafeInteger(pid) &&
    element?.owner_pid === pid &&
    typeof element.native === "string" &&
    element.native.length > 0
  );
}

async function runWithNotepad(label, electronHost, helper, addon, parentDir) {
  const dir = path.join(parentDir, label);
  const fixtureName = path.basename(parentDir);
  const fixturePath = path.join(dir, fixtureName + ".txt");
  await fs.mkdir(dir);
  await fs.writeFile(fixturePath, "");
  const child = spawn("notepad.exe", [fixturePath], { stdio: "ignore", windowsHide: false });
  const lifecycle = watchHelperExit(child);
  const pid = child.pid;
  let wid;
  let result;
  let cleaned = true;
  try {
    for (let i = 0; i < 15 && !wid && !lifecycle.observed(); i += 1) {
      wid = lookupWindowIdViaElectron(electronHost, addon, pid, fixtureName);
      if (!wid) await delay(300);
    }
    if (!wid || lifecycle.observed()) {
      result = { fixture: { pid, wid }, out: {}, exit: null, failure: "自建记事本未出现专用靶窗" };
    } else {
      const scenario = await runHelperScenario(label, electronHost, helper, addon, pid, wid);
      const bounds = scenario.out.capture_app_no_shot?.result?.window?.bounds;
      result = { ...scenario, fixture: { pid, wid, bounds, helperPid: scenario.helperPid } };
    }
  } finally {
    // Win11 可能把打开请求转交已有实例，只清理当前 spawn 句柄。
    if (child.pid && !lifecycle.observed()) {
      const timer = new AbortController();
      try {
        child.kill();
        cleaned = Boolean(
          await Promise.race([lifecycle.ended, delay(5000, null, { signal: timer.signal })]),
        );
      } finally {
        timer.abort();
      }
    }
  }
  if (!cleaned) throw new Error("自建记事本未退出");
  return result;
}

const SET_TEXT = "e2e-fixture";
const PASTE_TEXT = " pasted-fixture";

const METHODS = [
  "authenticate",
  "permission_status",
  "input_permission_status",
  "screen_capture_status",
  "supports_accessibility",
  "list_applications",
  "application_info",
  "list_windows",
  "capture_app_no_shot",
  "capture_app_with_shot",
  "read_element",
  "element_focus",
  "element_set_value",
  "read_after_set",
  "element_select_text",
  "element_scroll",
  "paste",
  "read_after_paste",
  "element_at_point",
  "click",
  "type_text",
  "press_key",
  "read_after_type",
];

function screenshotPayload(key) {
  return ["data", "data_base64", "base64", "png_base64"].includes(key);
}

function pngSummary(value) {
  const png = Buffer.from(value, "base64");
  if (
    png.length < 24 ||
    png.readBigUInt64BE(0) !== 0x89504e470d0a1a0an ||
    png.toString("ascii", 12, 16) !== "IHDR" ||
    !png.readUInt32BE(16) ||
    !png.readUInt32BE(20)
  ) {
    return "invalid PNG";
  }
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

function normalizeBrokerReply(method, reply, fixture = {}) {
  if (!reply) return null;
  const { pid, wid, bounds, helperPid } = fixture;
  const visit = (value, key, parent) => {
    if (
      key === "bounds" &&
      Array.isArray(value) &&
      value.length === 4 &&
      value.every(Number.isFinite) &&
      bounds?.length === 4 &&
      bounds.every(Number.isFinite)
    ) {
      return [value[0] - bounds[0], value[1] - bounds[1], value[2], value[3]];
    }
    if (Array.isArray(value)) return value.map((item) => visit(item, "", key));
    if (value !== null && typeof value === "object") {
      return Object.fromEntries(
        Object.entries(value).map(([field, item]) => [field, visit(item, field, key)]),
      );
    }
    if (["pid", "target_pid", "owner_pid"].includes(key) && value === pid && pid != null)
      return "<fixture-pid>";
    if (key === "pid" && value === helperPid && helperPid != null) return "<helper-pid>";
    if (
      [
        "window_id",
        "target_window_id",
        "actual_window_id",
        "presentation_window_id",
        "root_window_id",
      ].includes(key) &&
      value === wid &&
      wid != null
    )
      return "<fixture-window>";
    if (parent === "screenshot" && typeof value === "string" && screenshotPayload(key))
      return pngSummary(value);
    if (typeof value !== "string") return value;
    if (method === "permission_status") {
      if (
        ["bundle_id", "grant_owner"].includes(key) &&
        ["dev.zcode.cua-helper", "dev.drora.cua-helper"].includes(value)
      )
        return "<helper-bundle>";
      if (key === "display_name" && ["ZCode Computer Use", "Drora Computer Use"].includes(value))
        return "<helper-display-name>";
    }
    if (method === "list_applications" && ["name", "title"].includes(key))
      return "<application-title>";
    if (key === "native" && value.length > 0) return "<native-token>";
    return value;
  };
  if (reply.ok === false) return { ok: reply.ok, error: { code: reply.error?.code } };
  const result = visit(reply.result, "", "");
  if (method === "list_applications" && Array.isArray(result)) {
    result.sort(
      (a, b) =>
        String(a?.pid).localeCompare(String(b?.pid)) ||
        String(a?.bundle_id).localeCompare(String(b?.bundle_id)) ||
        String(a?.aumid).localeCompare(String(b?.aumid)),
    );
  }
  return { ok: reply.ok, result };
}

function captureTargets(result, { pid, wid }) {
  return (
    Number.isSafeInteger(pid) &&
    Number.isSafeInteger(wid) &&
    result?.app?.pid === pid &&
    result?.window?.window_id === wid &&
    Array.isArray(result.elements) &&
    result.elements.length > 0
  );
}

function hasBrokerEvidence(method, result, fixture = {}) {
  if (method === "authenticate") return result?.authenticated === true;
  if (method === "application_info") return fixture.pid != null && result?.pid === fixture.pid;
  if (method === "list_applications")
    return (
      fixture.pid != null && Array.isArray(result) && result.some((app) => app?.pid === fixture.pid)
    );
  if (method === "list_windows")
    return (
      fixture.wid != null &&
      Array.isArray(result) &&
      result.some((window) => window?.window_id === fixture.wid)
    );
  if (method.startsWith("capture_app_")) return captureTargets(result, fixture);
  if (method === "read_element") return result != null && Object.hasOwn(result, "value");
  if (method === "read_after_set") return result?.value === SET_TEXT;
  if (method === "read_after_paste" || method === "read_after_type") {
    const value = result?.value;
    return (
      typeof value === "string" &&
      value.includes(SET_TEXT) &&
      value.includes(PASTE_TEXT) &&
      (method !== "read_after_type" || (value.includes("!") && value.endsWith("\n")))
    );
  }
  if (method === "element_at_point") return ownsElement(result, fixture.pid);
  return true;
}

function compareBrokerRows(orig, rebuilt, fixtures) {
  const methods = new Set([...METHODS, ...Object.keys(orig), ...Object.keys(rebuilt)]);
  return Array.from(methods, (method) => {
    const a = orig[method];
    const b = rebuilt[method];
    const oa = normalizeBrokerReply(method, a, fixtures.orig);
    const rb = normalizeBrokerReply(method, b, fixtures.rebuilt);
    const screenshot = oa?.result?.screenshot;
    const usableScreenshot =
      method !== "capture_app_with_shot" ||
      (screenshot?.format === "png" &&
        Object.entries(screenshot).some(
          ([key, value]) => screenshotPayload(key) && value?.width > 0 && value?.height > 0,
        ));
    const hasResult = a && b && Object.hasOwn(a, "result") && Object.hasOwn(b, "result");
    const sameResponse = a != null && b != null && isDeepStrictEqual(oa, rb);
    const same =
      hasResult &&
      METHODS.includes(method) &&
      a.ok === true &&
      b.ok === true &&
      usableScreenshot &&
      hasBrokerEvidence(method, a.result, fixtures.orig) &&
      hasBrokerEvidence(method, b.result, fixtures.rebuilt) &&
      sameResponse;
    const status = same ? "MATCH" : !a && !b && METHODS.includes(method) ? "SKIP" : "DIFF";
    return { method, status, match: status === "MATCH", sameResponse, orig: oa, rebuilt: rb };
  });
}

function reportReply(method, reply, fixture, raw = reply) {
  // 报告保留受控靶窗的原始字段。全桌面列表的标题/映像路径、截图像素及错误文案可能带真实用户数据。
  if (!reply) return null;
  const foreignElement =
    method === "element_at_point" && reply.ok === true && !ownsElement(raw.result, fixture?.pid);
  const foreignCapture =
    method.startsWith("capture_app_") &&
    reply.ok === true &&
    !captureTargets(raw.result, fixture ?? {});
  return JSON.parse(
    JSON.stringify(reply, function (key, value) {
      if (key === "result" && (foreignElement || foreignCapture))
        return "<redacted: target identity unverified>";
      if (key === "screenshot" && typeof value === "string") return { base64Length: value.length };
      if (
        method === "list_applications" &&
        ["name", "title", "bundle_id", "aumid"].includes(key) &&
        typeof value === "string"
      )
        return "<redacted>";
      if (key === "message" && typeof value === "string" && "code" in this) return "<redacted>";
      if (screenshotPayload(key) && typeof value === "string" && this.format)
        return { base64Length: value.length };
      return value;
    }),
  );
}

async function main() {
  if (process.platform !== "win32") throw new Error("平台不支持：需要 Windows");
  const opts = parseCli(process.argv.slice(2));
  const { electron, origAddon, rebuiltAddon, origHelper, rebuiltHelper } =
    await resolveBrokerPaths(opts);
  const dir = await fs.mkdtemp(path.join(tmpdir(), "cua-broker-"));
  let orig;
  let rebuilt;
  try {
    orig = await runWithNotepad("orig", electron, origHelper, origAddon, dir);
    rebuilt = await runWithNotepad("rebuilt", electron, rebuiltHelper, rebuiltAddon, dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
  const rows = compareBrokerRows(orig.out, rebuilt.out, {
    orig: orig.fixture,
    rebuilt: rebuilt.fixture,
  }).map((row) => ({
    ...row,
    // 仍在报告保留双侧原始身份与结果字段，终端仅打印判级，避免桌面数据进入日志。
    raw: {
      orig: reportReply(row.method, orig.out[row.method], orig.fixture),
      rebuilt: reportReply(row.method, rebuilt.out[row.method], rebuilt.fixture),
    },
    orig: reportReply(row.method, row.orig, orig.fixture, orig.out[row.method]),
    rebuilt: reportReply(row.method, row.rebuilt, rebuilt.fixture, rebuilt.out[row.method]),
  }));
  const match = rows.filter((row) => row.status === "MATCH").length;
  const diff = rows.filter((row) => row.status === "DIFF").length;
  const skipped = rows.length - match - diff;
  const exit = { orig: orig.exit, rebuilt: rebuilt.exit };
  const failures = { orig: orig.failure ?? null, rebuilt: rebuilt.failure ?? null };
  const pass =
    match === METHODS.length &&
    diff === 0 &&
    skipped === 0 &&
    !failures.orig &&
    !failures.rebuilt &&
    exit.orig?.pass === true &&
    exit.rebuilt?.pass === true;
  for (const row of rows) console.log(row.status + " " + row.method);
  for (const [side, status] of Object.entries(exit))
    console.log(side + " shutdown: " + JSON.stringify(status));
  for (const [side, failure] of Object.entries(failures)) {
    if (failure) console.error(side + " " + failure);
  }
  console.log(
    "\n=== BROKER E2E SUMMARY: " + match + " MATCH / " + diff + " DIFF / " + skipped + " SKIP ===",
  );

  if (opts.jsonOut) {
    const outPath = path.resolve(opts.jsonOut);
    await fs.mkdir(path.dirname(outPath), { recursive: true });
    await fs.writeFile(
      outPath,
      JSON.stringify(
        {
          electronHost: electron,
          origAddon,
          rebuiltAddon,
          origHelper,
          rebuiltHelper,
          match,
          diff,
          skipped,
          rows,
          exit,
          failures,
          pass,
        },
        null,
        2,
      ),
    );
  }
  return pass ? 0 : 1;
}

module.exports = { resolveBrokerPaths, compareBrokerRows, normalizeBrokerReply };

if (require.main === module) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      console.error("[BROKER FULL E2E] FATAL:", error.message);
      process.exitCode = 2;
    },
  );
}
