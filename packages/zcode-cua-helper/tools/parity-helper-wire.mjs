#!/usr/bin/env node
// macOS Helper 动态对照（wire 层，spec：specs/mac-cua-helper-app-alignment.md §四.3 动态段）。
//
// 官方 4.2.0 Helper SEA 的 peer 门只放行 Team 8A5X4JJ39T 签名、且责任进程同样签名的对端——未签名的测试
// 进程无法质询它（发行形态硬边界，不是本仓能对齐的）。所以动态段分两段：
//   A. 启动门对照（两侧都跑）：官方 Helper 与本仓 Helper 用同一条产品发射向量拉起（--launcher-pid 1），
//      比对退出码、stderr 文案与 --exit-log JSONL 管道形态（品牌词归一）。
//   B. wire 矩阵（本仓 Helper）：D2/D3/D4/D7 由官方 SEA 提供期望；D1/D5/D6 尚未实现。
//      D4 探测只读方法存在性，另验证经审计的非只读空参拒绝。D7 使用独立租约目录。
//      Helper 须用允许 local-dev 发射旗的产品分发 profile 构建。探针会初始化原生后端，须在有人值守的 macOS 运行。
//
// 用法：node tools/parity-helper-wire.mjs [--official <.app>] [--ours <.app>] [--out DIR] [--json <文件>]
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { extractOfficialPayload, splitModules } from "./parity-helper-js.mjs";
import { OFFICIAL_REFERENCE, classifyOfficialFile, resolveOfficialReference } from "../../zcode-cua/tools/official-reference.mjs";

import { isReadOnlyBrokerMethod } from "../../zcode-cua/broker.js";
import { claimReportDir, coverageSummary, fullCoverage } from "../native/reverse/parity/parity-coverage.mjs";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const workspaceRoot = resolve(packageRoot, "../..");
const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
};
// 缺省官方 .app：登记表能钉版、且确实位于 .app 包内（<app>/Contents/MacOS/<可执行文件>）的那一份优先
// （持久参照目录 → 随包位置且哈希相符）；否则用随包位置——它随后同样要过 assertPinnedOfficial，漂移即失败。
// 本工具需要完整的 .app 布局（Info.plist、启动门），持久目录里的裸二进制用不上。
const MAC_HELPER_EXE = /\/Contents\/MacOS\/[^/]+$/u;
function defaultOfficialApp() {
  const reference = resolveOfficialReference("macHelper");
  if (reference.status === "pinned" && MAC_HELPER_EXE.test(reference.path)) return reference.path.replace(MAC_HELPER_EXE, "");
  return OFFICIAL_REFERENCE.macHelper.bundled.replace(MAC_HELPER_EXE, "");
}
const OFFICIAL_APP = opt("--official", defaultOfficialApp());
const OURS_APP = opt("--ours", join(packageRoot, "dist-cua-helper/Drora Computer Use.app"));


const results = [];
const brand = (s) => String(s).replace(/ZCode Computer Use/g, "<Helper>").replace(/Drora Computer Use/g, "<Helper>").replace(/"module":"zcode-cua-helper"/g, '"module":"<module>"');
const plist = (app, key) => execFileSync("/usr/bin/plutil", ["-extract", key, "raw", "-o", "-", join(app, "Contents", "Info.plist")], { encoding: "utf8" }).trim();
const exeOf = (app) => join(app, "Contents", "MacOS", plist(app, "CFBundleExecutable"));

function record(label, verdict, detail = {}) {
  results.push({ label, verdict, ...detail });
  console.log(`${verdict.padEnd(15)} ${label}${detail.note ? `  (${detail.note})` : ""}`);
}

// ---------- 官方 SEA 载荷：解析 wire 契约期望值 ----------
export function officialContract(payload) {
  const mods = splitModules(payload);
  const proto = mods.get("broker/brokerProtocol.js");
  const server = mods.get("broker/server/brokerServer.js");
  const main = mods.get("broker/server/helperMain.js");
  const coordinator = mods.get("broker/server/controllerCoordinator.js");
  const lease = mods.get("broker/server/controllerLease.js");
  const native = mods.get("broker/server/electronNativeBackend.js");
  const str = (re, src) => re.exec(src ?? "")?.[1];
  const messages = [...proto.matchAll(/code:\s*"invalid_request",\s*message:\s*"([^"]+)"/g)].map((m) => m[1]);
  const contract = {
    ipcVersion: Number(str(/CUA_BROKER_IPC_VERSION\s*=\s*(\d+)/, payload)),
    invalidRequestMessages: messages,
    versionMismatch: { code: "version_mismatch", message: str(/"version_mismatch",\s*`([^`]+)`/, server) },
    unknownMethod: {
      code: str(/"(method_not_found)",\s*`unknown broker method:/, proto),
      message: str(/"method_not_found",\s*`(unknown broker method:[^`]+)`/, proto),
    },
    peerAuthenticated: /authenticated:\s*true,\s*authRole:\s*"tool"/.test(server),
    brokerInfo: {
      api_version: str(/api_version:\s*"([^"]+)"/, native),
      framing: str(/framing:\s*"([^"]+)"/, native),
    },
    leaseIdleState: str(/state === "missing"\)\s*return \{ state: "([^"]+)" \}/, lease),
    takeover: /return \{\s*ok:\s*true,\s*controller:\s*publicOwner\(/.test(coordinator),
    launcherRefusal: str(/process\.stderr\.write\("([^"]*--launcher-pid did not verify[^"]*)\\n"\)/, main),
    // 方法表：官方 SEA broker/types.js 的 BROKER_METHODS 数组
    methods: (() => {
      const types = mods.get("broker/types.js") ?? "";
      const block = /var BROKER_METHODS = \[([\s\S]*?)\];/.exec(types)?.[1] ?? "";
      return [...block.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
    })(),
  };
  if (!Number.isSafeInteger(contract.ipcVersion) || messages.length !== 5 || !contract.methods.length
      || !contract.versionMismatch.message || !contract.unknownMethod.code || !contract.unknownMethod.message
      || !contract.launcherRefusal || !contract.peerAuthenticated || !contract.takeover || !contract.leaseIdleState
      || !Object.values(contract.brokerInfo).every(Boolean)) {
    throw new Error("官方 SEA wire 契约不完整，无法判定 D2/D3/D4/D7");
  }
  return contract;
}

// ---------- 段 A：启动门（两侧） ----------
function launchGate(app, exe, label, workDir) {
  const socketPath = join(workDir, `${label}.sock`);
  const exitLog = `${socketPath}.exit.log`;
  const version = plist(app, "CFBundleShortVersionString");
  const out = spawnSyncCapture(exe, ["--socket", socketPath, "--version", version, "--expected-app-bundle-path", app, "--exit-log", exitLog, "--launcher-pid", "1"], 15000);
  const logLines = existsSync(exitLog) ? readFileSync(exitLog, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
  // exit-log 的 timestamp / pid 是动态字段，比对前剔除（形态与文案保留）
  const normLog = logLines.map((r) => {
    const { timestamp: _timestamp, pid: _pid, ...rest } = r;
    return { ...rest, timestamp: "<ts>", pid: "<pid>" };
  });
  return { exitCode: out.status, stderr: brand(out.stderr.trim()), exitLog: normLog.map((r) => brand(JSON.stringify(r))), socketPath };
}
function spawnSyncCapture(exe, argv, timeoutMs) {
  const result = spawnSync(exe, argv, { encoding: "utf8", timeout: timeoutMs, stdio: ["ignore", "pipe", "pipe"], env: process.env });
  if (result.error) throw result.error;
  return result;
}

// ---------- 段 B：wire 矩阵（本仓 Helper） ----------
function startHelper(app, exe, workDir) {
  const socketPath = join(workDir, "wire.sock");
  const child = spawn(exe, [
    "--socket", socketPath, "--version", plist(app, "CFBundleShortVersionString"),
    "--expected-app-bundle-path", app, "--exit-log", `${socketPath}.exit.log`,
    "--launcher-pid", String(process.pid),
    "--allow-unsigned-launcher-local-dev", "--allow-external-broker-client-local-dev",
  ], {
    stdio: ["ignore", "pipe", "pipe"],
    // 生产租约目录是共享的；独立 XDG 目录消除进程扫描到发请求之间的抢占风险。
    env: { ...process.env, XDG_RUNTIME_DIR: workDir },
  });
  let output = "", spawnError;
  child.stdout.on("data", (d) => { output = (output + d).slice(-16384); });
  child.stderr.on("data", (d) => { output = (output + d).slice(-16384); });
  child.on("error", (error) => { spawnError = error; });
  const ready = new Promise((res, rej) => {
    const deadline = Date.now() + 30000;
    const poll = () => {
      if (spawnError) return rej(spawnError);
      if (child.exitCode !== null || child.signalCode !== null) return rej(new Error(`Helper 提前退出 code=${child.exitCode}, signal=${child.signalCode}`));
      if (output.includes('"ready":true') || /listening/.test(output)) return res(true);
      if (Date.now() > deadline) return rej(new Error("Helper 未就绪"));
      setTimeout(poll, 150);
    };
    poll();
  });
  const closed = new Promise((resolve) => child.once("close", resolve));
  const stop = async () => {
    child.kill("SIGTERM");
    const timer = setTimeout(() => child.kill("SIGKILL"), 800);
    try { await closed; } finally { clearTimeout(timer); }
  };
  return { child, socketPath, ready, stop };
}

function exchange(socketPath, lines, { expectLines = 1, timeoutMs = 4000 } = {}) {
  return new Promise((res) => {
    const socket = connect(socketPath);
    const received = [];
    let buf = "";
    let closed = false;
    const finish = () => {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      socket.destroy();
      res(received);
    };
    const timer = setTimeout(finish, timeoutMs);
    socket.on("connect", () => {
      for (const l of lines) socket.write(`${l}\n`);
    });
    socket.on("data", (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        received.push(buf.slice(0, i));
        buf = buf.slice(i + 1);
      }
      if (received.length >= expectLines) setTimeout(finish, 120);
    });
    socket.on("end", finish);
    socket.on("error", () => finish());
  });
}
export const parseReply = (s) => {
  try {
    return JSON.parse(s);
  } catch {
    return { raw: s };
  }
};

// D4 期望表：官方 4.2.0 Helper SEA 对空参 {} 的处理（macOS Helper）。只发送这些空参请求——它们在官方实现里
// 都在任何输入派发之前结束。表是逐方法取证后写下的显式期望；每条的前提片段由 verifyEmptyParamEvidence 在运行时
// 到官方 SEA 里核对，任何一条对不上即判「证据失效」并中止——不拿过期的期望去测我方。
// 取证要点（官方 SEA 原文）：
//   · 适配器把 macBackgroundInputRequired 固定为 platform === "darwin"，所以 macOS 上后台模式恒为真；
//   · 后台模式下无目标的全局键入（type_text / press_key）首句即被拒，不会到达任何输入派发；
//   · 缺参数类校验都发生在派发之前：permission_denied / element_unavailable / not_authorized；
//   · type_text_to_app 是例外：空文本是合法的「无事可做」，成功返回 null；仅当本机没有应用级键盘输入能力时
//     才以 not_authorized 拒绝。
const ELEMENT_REF_METHODS = [
  "element_press", "element_show_menu", "element_focus", "element_set_value",
  "element_perform_action", "element_select_text",
];
export const EMPTY_PARAM_EXPECT = Object.freeze({
  click: { reject: "permission_denied", via: "literal", needle: 'throw permissionDenied("click requires point {x, y} as numbers.");' },
  scroll: { reject: "permission_denied", via: "literal", needle: 'throw permissionDenied("scroll requires point {x, y} as numbers.");' },
  drag: { reject: "permission_denied", via: "literal", needle: 'throw permissionDenied("drag requires start {x, y} and end {x, y} as numbers.");' },
  type_text: { reject: "permission_denied", via: "targetless" },
  press_key: { reject: "permission_denied", via: "targetless" },
  press_key_to_app: { reject: "permission_denied", via: "literal", needle: 'throw permissionDenied("app-scoped keyboard input requires app_ref.");' },
  pip_session_event: { reject: "not_authorized", via: "presentation" },
  ...Object.fromEntries(ELEMENT_REF_METHODS.map((m) => [m, { reject: "element_unavailable", via: "element-ref" }])),
  // element_scroll 先校验方向，缺省方向抛 permission_denied，走不到元素 ref 解析。
  element_scroll: {
    reject: "permission_denied",
    via: "literal",
    needle: 'throw permissionDenied("element_scroll: direction must be one of up|down|left|right. action_sent=false."',
  },
  type_text_to_app: { noop: true, altReject: "not_authorized", via: "empty-text-noop" },
});

const escapeRe = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const countMatches = (payload, re) => (payload.match(re) ?? []).length;

// 逐条核对期望表的前提片段。返回期望表本身；任何一条对不上都抛错。
export function verifyEmptyParamEvidence(payload) {
  const need = (ok, what) => {
    if (!ok) throw new Error(`官方 SEA 与 D4 期望的源码证据不符：${what}`);
  };
  const once = (re, what) => need(countMatches(payload, re) === 1, what);
  once(/macBackgroundInputRequired: platform2 === "darwin"/g, "适配器的 macBackgroundInputRequired 不再恒为 darwin");
  once(/function refuseTargetlessMacGlobalInput\(method\) \{\s*throw permissionDenied\(/g, "refuseTargetlessMacGlobalInput 不再抛 permissionDenied");
  once(/function refFromParams\(registry2, params, method\) \{[\s\S]{0,260}?if \(!ref\) \{\s*throw elementUnavailable\(/g, "refFromParams 对空 token 不再抛 elementUnavailable");
  once(
    /if \(presentationMethod && conn\.authRole !== "presentation"\) \{\s*return errorResponse\(request\.id, "not_authorized", "PiP session methods require presentation authority"\);/g,
    "PiP 方法的 presentation 权限守卫变了",
  );
  for (const [method, exp] of Object.entries(EMPTY_PARAM_EXPECT)) {
    const m = escapeRe(method);
    if (exp.via === "targetless") {
      once(
        new RegExp(`${m}: (?:async )?\\(params\\) => \\{\\s*if \\(macBackgroundMode\\)\\s*refuseTargetlessMacGlobalInput\\("${m}"\\);`, "g"),
        `${method} 的首句不再是后台模式下的无目标拒绝`,
      );
    } else if (exp.via === "literal") {
      need(countMatches(payload, new RegExp(escapeRe(exp.needle), "g")) >= 1, `${method} 的缺参拒绝文案变了`);
    } else if (exp.via === "element-ref") {
      once(
        new RegExp(`methods\\.${m} = async \\(params\\) => \\{\\s*(?:const \\w+ = [^;]+;\\s*)?const ref = await refForAction\\(source, registry2, params, "${m}"\\);`, "g"),
        `${method} 不再先解析元素 ref`,
      );
    } else if (exp.via === "empty-text-noop") {
      once(
        new RegExp(
          `${m}: async \\(params\\) => \\{\\s*if \\(platform2 !== "win32" && typeof adapter\\.typeTextToApp !== "function"\\) \\{\\s*throw notAuthorized\\([^;]+;\\s*\\}\\s*const text = syntheticTextParam\\(params\\.text, "${m}"\\);\\s*if \\(!text\\)\\s*return null;`,
          "g",
        ),
        `${method} 对空文本不再成功返回 null`,
      );
    }
  }
  return EMPTY_PARAM_EXPECT;
}

// 非只读方法只在期望表里有条目时才探测（mode = "contract"）；其余不探测，如实记为缺口。
export function d4Probes(methods, expect = EMPTY_PARAM_EXPECT) {
  return methods.map((method) => ({
    method,
    mode: isReadOnlyBrokerMethod(method) ? "presence" : expect[method] ? "contract" : "excluded",
  }));
}
function hasResponse(reply, id) {
  if (reply?.id !== id) return false;
  if (reply.ok === true) return reply.error === undefined && Object.hasOwn(reply, "result");
  return reply.ok === false && typeof reply.error?.code === "string" && Boolean(reply.error.code)
    && typeof reply.error.message === "string" && Boolean(reply.error.message);
}
// 单条回复是否满足该方法对空参的期望。只读方法只要求「方法在、应答成形」；非只读方法按期望表：
// 要么成功返回 null（空文本无事可做），要么以指定错误码拒绝——错误码逐方法钉死，不再用一个宽松集合。
function meetsEmptyParamContract(reply, mode, exp) {
  const rejects = (code) => reply?.ok === false && reply.error?.code === code;
  if (mode === "presence") return true;
  if (exp.noop) return (reply?.ok === true && reply.result === null) || rejects(exp.altReject);
  return rejects(exp.reject);
}
export function summarizeD4(probes, exchanges, expect = EMPTY_PARAM_EXPECT) {
  const expected = probes.filter((p) => p.mode !== "excluded");
  const expectedByMethod = new Map(expected.map((p) => [p.method, p.mode]));
  const seen = new Set();
  const replies = exchanges.map(({ method, mode, id, reply }) => {
    const answered = expectedByMethod.get(method) === mode && !seen.has(method) && hasResponse(reply, id);
    if (answered) seen.add(method);
    const code = reply?.error?.code ?? null, message = reply?.error?.message ?? null;
    const found = code !== "method_not_found" && !/unknown broker method|broker backend does not implement/i.test(message ?? "");
    const matched = answered && found && meetsEmptyParamContract(reply, mode, expect[method]);
    return { method, mode, expected: mode === "presence" ? "presence" : describeExpectation(expect[method]), answered, matched, ok: reply?.ok ?? null, error: { code, message } };
  });
  const verdict = expected.length > 0 && seen.size === expected.length && replies.every((r) => r.matched) ? "MATCH" : "DIFF";
  return { verdict, expected: expected.length, probed: seen.size, replies };
}
const describeExpectation = (exp) =>
  exp.noop ? `ok:true result:null | reject ${exp.altReject}` : `reject ${exp.reject}`;

export function matchesReply(reply, expected) {
  if (!hasResponse(reply, expected.id) || reply.ok !== expected.ok) return false;
  if (!expected.ok) return Boolean(expected.error?.message)
    && reply.error.code === expected.error.code && reply.error.message === expected.error.message;
  if (!expected.result) return true;
  return Boolean(reply.result) && Object.entries(expected.result).every(([key, value]) => reply.result[key] === value);
}

export function d7SkipReason(processes, probePid, leaseState) {
  if (typeof processes !== "string" || !processes.trim() || !Number.isSafeInteger(probePid)) return "无法证明本机没有其他 Helper";
  let sawProbe = false;
  for (const line of processes.trim().split("\n")) {
    const row = /^\s*(\d+)\s+(.+)$/.exec(line);
    if (!row) return "本机进程清单不完整";
    if (Number(row[1]) === probePid) sawProbe = true;
    else if (/(?:^|[\s/])(?:Drora|ZCode) Computer Use(?:$|[\s/])/i.test(row[2])) {
      return "本机有其他存活的 Drora / ZCode Computer Use Helper";
    }
  }
  if (!sawProbe) return "进程清单未找到本次探针的 Helper";
  return leaseState === "idle" ? null : "独立控制器租约未证实空闲";
}

export const notImplemented = () => [
  ["D1", "身份声明握手"], ["D5", "参数校验矩阵"], ["D6", "控制器生命周期"],
].map(([id, scenario]) => ({ label: `${id} ${scenario}`, verdict: "not-implemented" }));

export function wireSummary(results, { strict = false, error = false } = {}) {
  const count = (verdict) => results.filter((r) => r.verdict === verdict).length;
  const match = count("MATCH"), diff = count("DIFF"), skip = count("SKIP");
  const gaps = skip + count("not-implemented") + count("not-probed");
  const coverage = coverageSummary("parity-helper-wire", { skipped: skip, coverageGaps: gaps, diff, error: Number(error) }, strict);
  return { ...coverage, match, skip, exitCode: Number(Boolean(coverage.exitCode || skip || !match)) };
}

export function binaryIdentity(file) {
  const path = file instanceof URL ? fileURLToPath(file) : resolve(file);
  return { path, sha256: createHash("sha256").update(readFileSync(path)).digest("hex") };
}

// 官方 Helper 必须是登记的官方 4.2.0 那一份（登记表 packages/zcode-cua/tools/official-reference.mjs）：
// 缺省的随包位置会随官方自动升级漂移（2026-12-07 本机已到 4.2.0），对着别的版本出的 MATCH / DIFF
// 都不是对 4.2.0 的结论。修复前只把官方件哈希记进报告、不核对。
export function assertPinnedOfficial(exe) {
  const reference = classifyOfficialFile("macHelper", exe);
  if (reference.status !== "pinned") throw new Error(`官方参照不可用——${reference.problem}`);
  return reference;
}

async function wireMatrix(app, exe, contract, workDir) {
  const helper = startHelper(app, exe, workDir);
  try {
    await helper.ready;
    const request = async (line, timeoutMs) => {
      const [reply] = await exchange(helper.socketPath, [line], { timeoutMs });
      return parseReply(reply ?? "");
    };
    const call = (id, method, params = {}) => request(JSON.stringify({ id, method, params }), 6000);
    const check = (label, reply, expected) => {
      const evidence = { id: reply?.id, ok: reply?.ok, error: reply?.error && { code: reply.error.code, message: reply.error.message } };
      if (expected.result && reply?.result) evidence.result = Object.fromEntries(Object.keys(expected.result).map((key) => [key, reply.result[key]]));
      record(label, matchesReply(reply, expected) ? "MATCH" : "DIFF", { reply: evidence, expected });
    };

    check("D2 broker_info 先于 authenticate", await call(1, "broker_info"), {
      id: 1, ok: contract.peerAuthenticated, result: contract.brokerInfo,
    });
    const badCases = [
      ["非法 JSON", "{not json", 0, 0],
      ["非对象（标量）", "42", 0, 1],
      ["数组（typeof object → 走 id 校验）", "[1,2,3]", 0, 2],
      ["坏 id", JSON.stringify({ id: -1, method: "ping" }), 0, 2],
      ["空 method", JSON.stringify({ id: 2, method: "" }), 2, 3],
      ["params 数组", JSON.stringify({ id: 3, method: "ping", params: [] }), 3, 4],
    ];
    for (const [label, line, id, messageIndex] of badCases) {
      check(`D3 ${label}`, await request(line), { id, ok: false, error: { code: "invalid_request", message: contract.invalidRequestMessages[messageIndex] } });
    }
    check("D3 ping", await call(4, "ping"), { id: 4, ok: true, result: { serverApiVersion: contract.ipcVersion } });
    const clientVersion = contract.ipcVersion + 1;
    check("D3 clientApiVersion 超前", await call(5, "authenticate", { clientApiVersion: clientVersion }), {
      id: 5, ok: false,
      error: { code: contract.versionMismatch.code, message: contract.versionMismatch.message
        .replaceAll("${CUA_BROKER_IPC_VERSION}", String(contract.ipcVersion)).replaceAll("${clientVersion}", String(clientVersion)) },
    });
    const unknown = "no_such_method";
    check("D3 未知方法", await call(6, unknown), {
      id: 6, ok: false,
      error: { code: contract.unknownMethod.code, message: contract.unknownMethod.message.replaceAll("${request.method}", unknown) },
    });

    // D7 必须在 D4 非只读请求之前，避免动作准入先拿到租约，导致只测到重入。
    const status = await call(7, "controller_status");
    const idle = matchesReply(status, { id: 7, ok: true, result: { state: contract.leaseIdleState } });
    const ps = spawnSync("/bin/ps", ["-axww", "-o", "pid=", "-o", "comm="], { encoding: "utf8", timeout: 5000 });
    const label = "D7 租约空闲时 controller_takeover 放行";
    const note = d7SkipReason(ps.status === 0 ? ps.stdout : null, helper.child.pid, idle ? "idle" : "unknown");
    if (note) record(label, "SKIP", { note });
    else {
      check(label, await call(8, "controller_takeover"), { id: 8, ok: contract.takeover, result: { ok: contract.takeover } });
    }

    const probes = d4Probes(contract.methods, contract.emptyParam);
    const responses = [];
    for (const probe of probes) {
      if (probe.mode === "excluded") {
        record(`D4 ${probe.method}`, "not-probed", { note: "空参不能保证不触发副作用，需专用夹具" });
        continue;
      }
      const id = 100 + responses.length;
      responses.push({ ...probe, id, reply: await call(id, probe.method) });
    }
    const { verdict, ...detail } = summarizeD4(probes, responses, contract.emptyParam);
    record("D4 只读存在性与非只读空参契约（官方 SEA 逐方法取证）", verdict, detail);
  } finally {
    await helper.stop();
  }
}

async function runProbes(report, workDir) {
  if (process.platform !== "darwin") {
    record("0 前置：macOS Helper 环境", "SKIP", { note: "非 darwin" });
    return;
  }
  const apps = { official: OFFICIAL_APP, ours: OURS_APP };
  for (const [side, app] of Object.entries(apps)) {
    const present = existsSync(join(app, "Contents", "Info.plist"));
    const exe = present ? exeOf(app) : null;
    if (exe && existsSync(exe)) report.binaries[side] = binaryIdentity(exe);
    else {
      report.binaries[side] = { path: exe, app: resolve(app), sha256: null };
      record(`0 前置：${side} Helper 产物`, "SKIP", { note: "Helper 产物不存在" });
    }
  }
  if (!report.binaries.official.sha256 || !report.binaries.ours.sha256) return;
  // 不是登记的官方 4.2.0 那一份 → 抛错（报告记 error、退出码非零），不拿它出结论。
  assertPinnedOfficial(report.binaries.official.path);
  report.binaries.official.pinned = true;
  const officialExe = report.binaries.official.path;
  const oursExe = report.binaries.ours.path;
  const payload = extractOfficialPayload(readFileSync(officialExe));
  const contract = officialContract(payload);
  // D4 期望表的前提逐条到官方 SEA 里核对；对不上即中止——不拿过期的期望去测我方。
  const emptyParam = verifyEmptyParamEvidence(payload);
  const off = launchGate(OFFICIAL_APP, officialExe, "official", workDir);
  const own = launchGate(OURS_APP, oursExe, "ours", workDir);
  const same = off.exitCode === 2 && own.exitCode === 2 && off.stderr === own.stderr
    && JSON.stringify(off.exitLog) === JSON.stringify(own.exitLog);
  record("A 启动门（--launcher-pid 1，两侧 fail-closed）", same ? "MATCH" : "DIFF", { official: off, ours: own });
  const expectedStderr = brand(contract.launcherRefusal).replace(/\\n$/, "");
  record("A 启动门拒绝文案＝官方 SEA 载荷原文", own.stderr === expectedStderr ? "MATCH" : "DIFF", { ours: own.stderr, expected: expectedStderr });
  const exitLogShape = own.exitLog.length === 1 ? JSON.parse(own.exitLog[0]) : {};
  const fields = ["timestamp", "level", "event", "module", "pid", "message"];
  record("A exit-log JSONL 管道", fields.every((k) => k in exitLogShape) && exitLogShape.event === "helper stderr" ? "MATCH" : "DIFF", { exitLog: exitLogShape });
  await wireMatrix(OURS_APP, oursExe, { ...contract, emptyParam }, workDir);
}

async function main() {
  const out = opt("--out");
  const json = opt("--json");
  if (out && json) throw new Error("--out 与 --json 只能指定一个");
  if (json && existsSync(json)) throw new Error(`报告文件已存在：${resolve(json)}`);
  const startedAt = new Date();
  const dir = claimReportDir({ workspaceRoot, tool: "parity-helper-wire", out, now: startedAt, pid: process.pid });
  const jsonOut = join(dir, "report.json");
  console.log(`报告：${jsonOut}`);
  const report = { startedAt: startedAt.toISOString(), path: jsonOut, binaries: {}, results };
  for (const item of notImplemented()) record(item.label, item.verdict);
  let workDir;
  try {
    workDir = mkdtempSync(join(tmpdir(), "cua-wire-"));
    await runProbes(report, workDir);
  } catch (error) {
    report.error = String(error?.message ?? error);
    console.error(report.error);
  } finally {
    if (workDir) {
      try { rmSync(workDir, { recursive: true, force: true }); }
      catch (error) { report.cleanupError = String(error?.message ?? error); }
    }
  }
  report.finishedAt = new Date().toISOString();
  report.summary = wireSummary(results, { strict: fullCoverage(), error: Boolean(report.error || report.cleanupError) });
  const body = `${JSON.stringify(report, null, 2)}\n`;
  writeFileSync(jsonOut, body, { flag: "wx" });
  if (json) {
    mkdirSync(dirname(resolve(json)), { recursive: true });
    writeFileSync(json, body, { flag: "wx" });
    console.log(`报告副本：${resolve(json)}`);
  }
  console.log(report.summary.line);
  console.log(`Helper 动态对照：MATCH ${report.summary.match} / DIFF ${report.summary.diff} / SKIP ${report.summary.skip}`);
  if (report.summary.exitCode) console.log("Helper 动态对照未通过");
  return report.summary.exitCode;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      console.error(error);
      console.log(wireSummary([], { error: true }).line);
      process.exitCode = 1;
    },
  );
}
