#!/usr/bin/env node
// macOS Helper 动态对照（wire 层，spec：specs/mac-cua-helper-app-alignment.md §四.3 动态段）。
//
// 官方 4.0.0 Helper SEA 的 peer 门只放行 Team 8A5X4JJ39T 签名、且责任进程同样签名的对端——未签名的测试
// 进程无法质询它（发行形态硬边界，不是本仓能对齐的）。所以动态段分两段：
//   A. 启动门对照（两侧都跑）：官方 Helper 与本仓 Helper 用同一条产品发射向量拉起（--launcher-pid 1），
//      比对退出码、stderr 文案与 --exit-log JSONL 管道形态（品牌词归一）。
//   B. wire 矩阵（只跑本仓 Helper）：协议层 D1–D7 场景，期望值**从官方 SEA 载荷解析**（不是手写）——
//      parseRequestLine 的 invalid_request 文案、IPC 版本、方法表、版本不匹配文案、claim window 关闭文案。
//      本仓 Helper 须是产品分发 profile（CUA_HELPER_ALLOW_UNSIGNED_LAUNCHER=1）构建，逃生旗才放行未签名进程。
// 只读安全面：不注入输入、不激活应用、不弹 TCC。判级 MATCH / DIFF / SKIP(原因)。
//
// 用法：node tools/parity-helper-wire.mjs [--official <.app>] [--ours <.app>] [--json <文件>]
import { spawn, execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { extractOfficialPayload, splitModules, DEFAULT_OFFICIAL_HELPER } from "./parity-helper-js.mjs";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const workspaceRoot = resolve(packageRoot, "../..");
const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
};
const OFFICIAL_APP = opt("--official", "/Applications/ZCode.app/Contents/Resources/cua-helper/ZCode Computer Use.app");
const OURS_APP = opt("--ours", join(packageRoot, "dist-cua-helper/Drora Computer Use.app"));
const jsonOut = opt("--json", join(workspaceRoot, "out/parity-helper-wire/report.json"));

const results = [];
const brand = (s) => String(s).replace(/ZCode Computer Use/g, "<Helper>").replace(/Drora Computer Use/g, "<Helper>").replace(/"module":"zcode-cua-helper"/g, '"module":"<module>"');
const plist = (app, key) => execFileSync("/usr/bin/plutil", ["-extract", key, "raw", "-o", "-", join(app, "Contents", "Info.plist")], { encoding: "utf8" }).trim();
const exeOf = (app) => join(app, "Contents", "MacOS", plist(app, "CFBundleExecutable"));

function record(label, verdict, detail = {}) {
  results.push({ label, verdict, ...detail });
  console.log(`${verdict.padEnd(6)} ${label}${detail.note ? `  (${detail.note})` : ""}`);
}

// ---------- 官方 SEA 载荷：解析 wire 契约期望值 ----------
function officialContract(app) {
  const payload = extractOfficialPayload(readFileSync(join(app, "Contents", "MacOS", plist(app, "CFBundleExecutable"))));
  const mods = splitModules(payload);
  const proto = mods.get("broker/brokerProtocol.js");
  const server = mods.get("broker/server/brokerServer.js");
  const main = mods.get("broker/server/helperMain.js");
  const str = (re, src, fallback) => (re.exec(src) ?? [])[1] ?? fallback;
  const messages = [...proto.matchAll(/code:\s*"invalid_request",\s*message:\s*"([^"]+)"/g)].map((m) => m[1]);
  const contract = {
    ipcVersion: Number(str(/CUA_BROKER_IPC_VERSION\s*=\s*(\d+)/, payload, "NaN")),
    invalidRequestMessages: messages,
    versionMismatch: { code: "version_mismatch", message: str(/"version_mismatch",\s*`([^`]+)`/, server, "") },
    claimClosed: { code: "not_authorized", message: str(/"not_authorized",\s*"([^"]+)"/, server, "") },
    launcherRefusal: str(/process\.stderr\.write\("([^"]*--launcher-pid did not verify[^"]*)\\n"\)/, main, ""),
    // 方法表：官方 SEA broker/types.js 的 BROKER_METHODS 数组
    methods: (() => {
      const types = mods.get("broker/types.js") ?? "";
      const block = /var BROKER_METHODS = \[([\s\S]*?)\];/.exec(types)?.[1] ?? "";
      return [...block.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
    })(),
  };
  return contract;
}

// ---------- 段 A：启动门（两侧） ----------
function launchGate(app, label, workDir) {
  const exe = exeOf(app);
  const socketPath = join(workDir, `${label}.sock`);
  const exitLog = `${socketPath}.exit.log`;
  const version = plist(app, "CFBundleShortVersionString");
  const out = spawnSyncCapture(exe, ["--socket", socketPath, "--version", version, "--expected-app-bundle-path", app, "--exit-log", exitLog, "--launcher-pid", "1"], 15000);
  const logLines = existsSync(exitLog) ? readFileSync(exitLog, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
  // exit-log 的 timestamp / pid 是动态字段，比对前剔除（形态与文案保留）
  const normLog = logLines.map((r) => {
    const { timestamp, pid, ...rest } = r;
    return { ...rest, timestamp: "<ts>", pid: "<pid>" };
  });
  return { exitCode: out.status, stderr: brand(out.stderr.trim()), exitLog: normLog.map((r) => brand(JSON.stringify(r))), socketPath };
}
function spawnSyncCapture(exe, argv, timeoutMs) {
  try {
    const stdout = execFileSync(exe, argv, { encoding: "utf8", timeout: timeoutMs, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env } });
    return { status: 0, stdout, stderr: "" };
  } catch (error) {
    return { status: error.status, stdout: String(error.stdout ?? ""), stderr: String(error.stderr ?? "") };
  }
}

// ---------- 段 B：wire 矩阵（本仓 Helper） ----------
function startHelper(app, workDir) {
  const exe = exeOf(app);
  const socketPath = join(workDir, "wire.sock");
  const child = spawn(exe, [
    "--socket", socketPath, "--version", plist(app, "CFBundleShortVersionString"),
    "--expected-app-bundle-path", app, "--exit-log", `${socketPath}.exit.log`,
    "--launcher-pid", String(process.pid),
    "--allow-unsigned-launcher-local-dev", "--allow-external-broker-client-local-dev",
  ], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env } });
  let stderr = "";
  child.stderr.on("data", (d) => (stderr += d));
  const ready = new Promise((res, rej) => {
    const deadline = Date.now() + 30000;
    const poll = () => {
      if (stderr.includes('"ready":true') || /listening/.test(stderr)) return res(true);
      if (child.exitCode !== null) return rej(new Error(`Helper 提前退出 code=${child.exitCode}\n${stderr}`));
      if (Date.now() > deadline) return rej(new Error(`Helper 未就绪\n${stderr}`));
      setTimeout(poll, 150);
    };
    poll();
  });
  return { child, socketPath, ready, stop: () => { child.kill("SIGTERM"); setTimeout(() => child.exitCode === null && child.kill("SIGKILL"), 800); } };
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
      res({ lines: received, closedByServer: socket.destroyed && received.length >= 0 && gotEnd });
    };
    let gotEnd = false;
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
    socket.on("end", () => { gotEnd = true; finish(); });
    socket.on("error", () => finish());
  });
}
const parse = (s) => {
  try {
    return JSON.parse(s);
  } catch {
    return { raw: s };
  }
};

async function wireMatrix(app, contract, workDir) {
  const helper = startHelper(app, workDir);
  await helper.ready;
  try {
    const sock = helper.socketPath;
    const norm = (r) => {
      const o = { ...r };
      // 构建身份与动态字段不参与比对
      delete o.pid;
      return JSON.parse(brand(JSON.stringify(o)));
    };
    // D2 认证前业务方法：官方连接建立即放行（broker_info 是 claim 信号）
    {
      const r = await exchange(sock, [JSON.stringify({ id: 1, method: "broker_info", params: {} })]);
      const reply = parse(r.lines[0] ?? "");
      record("D2 broker_info 先于 authenticate", reply?.ok === true ? "MATCH" : "DIFF", { reply: norm(reply) });
    }
    // D3 协议层：4 条 invalid_request 文案逐条按官方载荷期望值断言
    const badCases = [
      ["非法 JSON", "{not json", contract.invalidRequestMessages[0]],
      ["非对象（标量）", "42", contract.invalidRequestMessages[1]],
      ["数组（typeof object → 走 id 校验）", "[1,2,3]", contract.invalidRequestMessages[2]],
      ["坏 id", JSON.stringify({ id: -1, method: "ping" }), contract.invalidRequestMessages[2]],
      ["空 method", JSON.stringify({ id: 2, method: "" }), contract.invalidRequestMessages[3]],
      ["params 数组", JSON.stringify({ id: 3, method: "ping", params: [] }), contract.invalidRequestMessages[4]],
    ];
    for (const [label, line, expectedMessage] of badCases) {
      const r = await exchange(sock, [line]);
      const reply = parse(r.lines[0] ?? "");
      const ok = reply?.ok === false && reply?.error?.code === "invalid_request" && reply?.error?.message === expectedMessage;
      record(`D3 ${label}`, ok ? "MATCH" : "DIFF", { reply: norm(reply), expected: expectedMessage });
    }
    // D3 ping / 版本超前
    {
      const r = await exchange(sock, [JSON.stringify({ id: 4, method: "ping" })]);
      const reply = parse(r.lines[0] ?? "");
      record("D3 ping", reply?.ok === true ? "MATCH" : "DIFF", { reply: norm(reply) });
    }
    {
      const r = await exchange(sock, [JSON.stringify({ id: 5, method: "authenticate", params: { clientApiVersion: contract.ipcVersion + 1 } })]);
      const reply = parse(r.lines[0] ?? "");
      const expectedMessage = contract.versionMismatch.message.replace(/\$\{CUA_BROKER_IPC_VERSION\}/g, String(contract.ipcVersion)).replace(/\$\{clientVersion\}/g, String(contract.ipcVersion + 1));
      const ok = reply?.ok === false && reply?.error?.code === "version_mismatch" && reply?.error?.message === expectedMessage;
      record("D3 clientApiVersion 超前", ok ? "MATCH" : "DIFF", { reply: norm(reply), expected: expectedMessage });
    }
    // D3 未知方法
    {
      const r = await exchange(sock, [JSON.stringify({ id: 6, method: "no_such_method", params: {} })]);
      const reply = parse(r.lines[0] ?? "");
      record("D3 未知方法", reply?.ok === false ? "MATCH" : "DIFF", { reply: norm(reply) });
    }
    // D4 方法表：官方 SEA broker/types.js 的 BROKER_METHODS 逐个以空参请求——只读方法应得到 ok 或参数校验错，
    // 绝不能是「未知方法」；有副作用／阻塞的方法（request_access、controller_*、paste、prevent/reenable_activation、
    // pip_*、hold_*、cancel_input_holds）不发，只验其名字在官方方法表里。
    {
      const sideEffect = new Set(["request_access", "controller_takeover", "controller_stop", "paste", "prevent_activation", "reenable_activation", "pip_start", "pip_stop", "pip_clear_dismissed", "hold_key", "hold_key_to_app", "cancel_input_holds"]);
      const unknownCode = (() => {
        const r = null;
        return r;
      })();
      let missing = [];
      let mismatches = [];
      let id = 100;
      for (const m of contract.methods) {
        if (sideEffect.has(m)) continue;
        const r = await exchange(sock, [JSON.stringify({ id: id += 1, method: m, params: {} })], { timeoutMs: 6000 });
        const reply = parse(r.lines[0] ?? "");
        const code = reply?.error?.code ?? "";
        if (code === "method_not_found" || /unknown broker method/i.test(reply?.error?.message ?? "")) missing.push(m);
        else mismatches.push({ m, ok: reply?.ok, code });
      }
      record(`D4 方法表（官方 ${contract.methods.length} 项；只读 ${contract.methods.length - sideEffect.size} 项空参逐一应答，无一未知方法）`, contract.methods.length > 0 && missing.length === 0 ? "MATCH" : "DIFF", { missing, probed: mismatches.length });
    }
    // D7 fail-closed：未认证连接请求受限方法（controller_takeover）须被拒
    {
      const r = await exchange(sock, [JSON.stringify({ id: 8, method: "controller_takeover", params: {} })]);
      const reply = parse(r.lines[0] ?? "");
      record("D7 未认证 controller_takeover 被拒", reply?.ok === false ? "MATCH" : "DIFF", { reply: norm(reply) });
    }
  } finally {
    helper.stop();
  }
}

async function main() {
  if (process.platform !== "darwin") {
    console.log("[SKIP] 非 darwin，无 Helper 可跑");
    return 0;
  }
  const workDir = mkdtempSync(join(tmpdir(), "cua-wire-"));
  const report = { startedAt: new Date().toISOString(), results };
  let exitCode = 0;
  try {
    if (!existsSync(join(OURS_APP, "Contents", "Info.plist"))) {
      record("0 前置：本仓 Helper 产物存在", "SKIP", { note: `本仓 Helper 产物不存在：${OURS_APP}` });
      console.log(`SKIPPED 本仓 Helper 产物不存在：${OURS_APP}（先按 verify:mac 的口径构建）`);
      exitCode = 1;
      return exitCode;
    }
    const haveOfficial = existsSync(join(OFFICIAL_APP, "Contents", "Info.plist"));
    let contract = null;
    if (haveOfficial) {
      contract = officialContract(OFFICIAL_APP);
      console.log(`官方 SEA wire 契约：IPC v${contract.ipcVersion}，invalid_request 文案 ${contract.invalidRequestMessages.length} 条，方法表 ${contract.methods.length} 项`);
      // A. 启动门两侧对照
      const o = launchGate(OFFICIAL_APP, "official", workDir);
      const r = launchGate(OURS_APP, "ours", workDir);
      const same = o.exitCode === r.exitCode && o.stderr === r.stderr && JSON.stringify(o.exitLog) === JSON.stringify(r.exitLog) && o.exitCode === 2;
      record("A 启动门（--launcher-pid 1，两侧 fail-closed）", same ? "MATCH" : "DIFF", { official: { exitCode: o.exitCode, stderr: o.stderr, exitLog: o.exitLog.length }, ours: { exitCode: r.exitCode, stderr: r.stderr, exitLog: r.exitLog.length } });
      const expectedStderr = brand(contract.launcherRefusal).replace(/\\n$/, "");
      record("A 启动门拒绝文案＝官方 SEA 载荷原文", r.stderr === expectedStderr ? "MATCH" : "DIFF", { ours: r.stderr, expected: expectedStderr });
      const exitLogShape = r.exitLog.length === 1 ? JSON.parse(r.exitLog[0]) : {};
      record("A exit-log JSONL 管道（timestamp/level/event/module/pid/message）", ["timestamp", "level", "event", "module", "pid", "message"].every((k) => k in exitLogShape) && exitLogShape.event === "helper stderr" ? "MATCH" : "DIFF", { exitLog: exitLogShape });
    } else {
      record("A 启动门（--launcher-pid 1，两侧 fail-closed）", "SKIP", { note: "本机没有官方 Helper 发行包" });
    }
    // B. wire 矩阵（本仓 Helper）
    try {
      await wireMatrix(OURS_APP, contract ?? fallbackContract(), workDir);
    } catch (error) {
      record("B wire 矩阵", "SKIP", { note: String(error?.message ?? error).split("\n")[0] });
    }
  } finally {
    rmSync(workDir, { recursive: true, force: true });
    report.finishedAt = new Date().toISOString();
    const diff = results.filter((r) => r.verdict === "DIFF").length;
    const skip = results.filter((r) => r.verdict === "SKIP").length;
    const match = results.filter((r) => r.verdict === "MATCH").length;
    report.summary = { match, diff, skip };
    mkdirSync(dirname(jsonOut), { recursive: true });
    writeFileSync(jsonOut, `${JSON.stringify(report, null, 2)}\n`);
    console.log(`\n报告：${jsonOut}`);
    console.log(`Helper 动态对照：MATCH ${match} / DIFF ${diff} / SKIP ${skip}`);
    if (diff > 0 || skip > 0 || match === 0) {
      console.log(diff > 0 ? "Helper 动态对照未通过（存在 DIFF）" : "Helper 动态对照未通过（存在 SKIP 或 0 MATCH）");
      exitCode = 1;
    } else {
      console.log("Helper 动态对照通过 ✓");
    }
  }
  return exitCode;
}

// 没有官方发行包时（CI）的回退期望值：与官方 4.0.0 SEA 载荷同值，仅作冒烟
function fallbackContract() {
  return {
    ipcVersion: 5,
    invalidRequestMessages: ["request is not valid JSON", "request must be a JSON object", "request.id must be a non-negative safe integer", "request.method must be a non-empty string", "request.params must be an object"],
    versionMismatch: { code: "version_mismatch", message: "Computer Use broker IPC version ${CUA_BROKER_IPC_VERSION} is older than the client's ${clientVersion}; upgrade ZCode/Helper and retry" },
    claimClosed: { code: "not_authorized", message: "broker startup claim window has closed" },
    launcherRefusal: "ZCode Computer Use broker: --launcher-pid did not verify as a code-signed ZCode process (needs a native verifyProcessCodeSignature build and a launcher matching the ZCode signing requirement); refusing to start.\\n",
    methods: [],
  };
}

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
