#!/usr/bin/env node
// ax_native.node 行为对齐矩阵（官方 vs 自建）。
// 用法：node parity-matrix.mjs [--official P] [--ours P] [--out DIR] [--tiers A,R,B,C]
//        [--only REGEX] [--max-arity N] [--isolate N] [--stall-ms N] [--keep-targets]
//        [--min-idle N]  开测试靶前等用户输入空闲 ≥N 秒（有人用机器时不打扰）；开跑后每秒盯空闲时钟，
//                       并看会话事件 tap（只监听）：抓到非本矩阵的输入就在下一例门口原地等（安静满 N 秒才
//                       继续，不丢已跑进度）。前台层用例自己每几秒发一次全局按键、会把空闲时钟掩护掉，
//                       所以以 tap 的事件源为准（源 pid 不是本矩阵进程 = 别人在用）
//        [--untrusted]  无信任宿主模式（只跑 A 层）：两侧宿主经 lldb 启动，拿不到辅助功能信任；
//                       --ours 须给干跑沙箱构建（batches/axgate25-batch25.md §一）
// 层：
//   A 参数电池 —— 136 导出全位置类型突变（只读导出全扫；副作用导出按契约表走保守电池）
//   R 真实读链 —— 受控测试靶上 captureApp 树/readElement/listWindows/截图/图标逐键对照
//   B 受控注入 —— 键盘/鼠标/拖拽/滚动/后台窗口输入，以测试靶自报的事件日志为观测面
//   C 显示面   —— ghost/PiP 真实开窗（默认不跑）
// 方法：两个宿主进程各承载一个 addon，锁步执行同一用例；差异用例自动做
//   ①换序复跑 ②官方-官方自噪音 ③我方-我方自噪音，分级 stable / order-sensitive / noisy。
// 安全：注入只落在自建的受控测试靶（CUA-Parity-Target）上；全局注入前逐次校验
//   测试靶在前台且光标在测试靶窗内；锁屏即停；不碰用户剪贴板（pasteboard 写路径不在矩阵内）。
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import crypto from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Side, lockState, frontPid, hidIdleSec, hidIdleSecAsync, foreignIdleReset, latestForeignTap, attributeResetByTap, userPresent, withInputNote, sleep, norm, classifyObs, pixelDiff, sha8 } from "./parity-engine.mjs";
import { blockedTier, claimReportDir, fullCoverage, hasIdleEvidence, interruptCase, matrixSummary, notExecuted, selectCases, summarizeBattery, summarizeCases } from "./parity-coverage.mjs";
import { recordReruns } from "./parity-attempts.mjs";
import { renderMatrixMd } from "./parity-report.mjs";
import { OFFICIAL_REFERENCE, classifyOfficialFile, resolveOfficialReference } from "../../../../zcode-cua/tools/official-reference.mjs";
import { ser, deser, Typed } from "./parity-typed.mjs";
import {
  GENERIC_EXPORTS, genericForms, curatedForms, runBatteryPair, isolateForm, compareForm, materializeSide, refLabelsOf, fallbackSig, EXCLUDED,
} from "./parity-battery.mjs";

const HERE = import.meta.dirname;
const PKG = path.resolve(HERE, "..", "..", ".."); // parity → reverse → native → 包根
const HOST = path.join(HERE, "parity-host.mjs");
const EXPECTED_PATH = path.join(PKG, "tools", "ax-native-expected.txt");
const TARGET_APP_DEFAULT = "/tmp/cua-parity/CUA-Parity-Target.app";
const SIG_DIR_DEFAULT = "/tmp/cua-parity";
// 缺省官方件：登记表能钉版的优先（持久参照目录 → 随包位置且哈希相符），都不是就用随包位置——
// 它随后必须过 requirePinnedOfficial，漂移即失败（过去这里写死 /Applications，随官方自动升级漂移）。
const OFFICIAL_DEFAULT = OFFICIAL_REFERENCE.macAddon.bundled;
const OURS_DEFAULT = path.join(PKG, "native", "ax_native_mac.node");
const BUNDLE = "com.cua.paritytarget";
const PROC = "cua-parity-target";

function defaultOfficialAddon() {
  const reference = resolveOfficialReference("macAddon");
  return reference.status === "pinned" ? reference.path : OFFICIAL_DEFAULT;
}

function parseArgs(argv) {
  const o = { official: defaultOfficialAddon(), ours: OURS_DEFAULT, out: undefined, tiers: "A,R,B", only: null, maxArity: 7, isolate: 60, stallMs: 3500, targetApp: TARGET_APP_DEFAULT, sigDir: SIG_DIR_DEFAULT, keepTargets: false, list: false, waitUnlock: false, waitMin: 240 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const v = () => argv[++i];
    if (a === "--official") o.official = path.resolve(v());
    else if (a === "--ours") o.ours = path.resolve(v());
    else if (a === "--out") o.out = path.resolve(v());
    else if (a === "--tiers") o.tiers = v();
    else if (a === "--only") o.only = new RegExp(v());
    else if (a === "--max-arity") o.maxArity = Number(v());
    else if (a === "--isolate") o.isolate = Number(v());
    else if (a === "--stall-ms") o.stallMs = Number(v());
    else if (a === "--target-app") o.targetApp = path.resolve(v());
    else if (a === "--sig-dir") o.sigDir = path.resolve(v());
    else if (a === "--keep-targets") o.keepTargets = true;
    else if (a === "--list") o.list = true;
    else if (a === "--a-kind") o.aKind = v(); // generic | curated | all（默认 all）
    else if (a === "--wait-unlock") o.waitUnlock = true; // 锁屏时轮询等待解锁（至多 --wait-min 分钟）后再开跑
    else if (a === "--wait-min") o.waitMin = Number(v());
    else if (a === "--attended") o.attended = true; // 有人值守：允许 attended 用例（如右键菜单）
    else if (a === "--ignore-lock") o.ignoreLock = true; // 仅调试引擎用：锁屏态也跑（结果不代表真实行为）
    else if (a === "--skip-global") o.skipGlobal = true; // 跳过 need=front 的全局注入用例（用户在用机器时先跑非全局部分）
    else if (a === "--only-global") o.onlyGlobal = true; // 只跑 need=front 的全局注入用例
    else if (a === "--no-targets") o.noTargets = true; // 不启动受控测试靶（只跑不依赖靶的用例，如 R/peer）
    else if (a === "--allow-locked") o.allowLocked = true; // 锁屏态也跑：观测走测试靶文件面（不经 AX），不可控前台
    else if (a === "--min-idle") o.minIdle = Number(v()); // 开测试靶前等待用户输入空闲达到 N 秒（至多 --wait-min 分钟）；超时按锁屏处理
    else if (a === "--require-full-coverage") continue;
    else if (a === "--untrusted") o.untrusted = true; // 无信任宿主模式（只跑 A 层）：两侧宿主经 lldb 启动（拿不到辅助功能信任）
    else throw new Error("unknown arg " + a);
  }
  o.tierList = o.tiers.split(",").filter(Boolean);
  if (!o.tierList.length || o.tierList.some((tier) => !["A", "R", "B", "C"].includes(tier))) throw new Error("--tiers 须包含 A/R/B/C");
  if (!Number.isSafeInteger(o.isolate) || o.isolate < 0) throw new Error("--isolate 须为非负整数");
  if (o.minIdle != null && (!Number.isFinite(o.minIdle) || o.minIdle < 0)) throw new Error("--min-idle 须为非负有限值");
  o.strict = fullCoverage(argv);
  return o;
}
const sha256 = (p) => crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");
const log = (...a) => console.error(`[${new Date().toISOString().slice(11, 19)}]`, ...a);
// [批次26 仪器勘正] 超时后一律 SIGKILL：execFileSync 默认只发 SIGTERM，子进程不理就永远不返回，矩阵主线程被同步调用
// 堵死——期间收到的 SIGTERM/SIGINT 也排不上（2026-11-26 有一次矩阵进程在被停后挂了 50 多分钟，只能 kill -9）。
const sh = (cmd, args, o = {}) => execFileSync(cmd, args, { encoding: "utf8", timeout: 15000, killSignal: "SIGKILL", ...o });

// 8×8 合法 RGBA PNG（契约表 $PNG 占位用）
function smallPng() {
  const w = 8, h = 8;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    raw[y * (w * 4 + 1)] = 0;
    raw.set([x * 30 & 255, y * 30 & 255, 128, 255], y * (w * 4 + 1) + 1 + x * 4);
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return crc ^ 0xffffffff;
}

class Matrix {
  constructor(cfg) {
    this.cfg = cfg;
    this.lastSyntheticInputAt = 0; // 最近一次经矩阵发全局合成事件的时刻（userActive 判据要排除自己）
    // 空闲时钟监视器（startIdleWatch）：抓到「无法归因于本矩阵」的 HIDIdleTime 重置时记下时刻；inputInFlight = 在途的投输入调用数
    this.foreignInputAt = 0;
    this.inputInFlight = 0;
    this.idleWatch = null;
    this.targetsClosedForUser = false; // 测试靶是因用户在场收起的（重开时不占「靶反复死亡」次数）
    this.simulatedForeignAt = 0; // 自检钩子 PARITY_FOREIGN_INPUT_AT 用过一次的标记
    this.tap = null; // 会话事件 tap 子进程（parity-idle-tap.py）
    this.tapEvents = []; // tap 看到的事件（环形，最近 400 条）
    this.tapAlive = false;
    this.tapOurs = 0; // 由 tap 证实为「本矩阵进程清的时钟」的次数
    this.tapStopping = false;
    this.hostLaunchedAt = 0; // 最近一次宿主重启完成的时刻
    this.inputPendingUntil = 0; // 没落定的异步投输入的宽限截止时刻
    this.lastOwnResetAt = 0; // 最近一次「证实是本矩阵清的空闲时钟」的时刻（老判据也要认它）
    this.report = { meta: { out: cfg.out }, keys: null, tiers: {}, fixtureGaps: [] };
    this.anchorFallbacks = new Set();
    this.refCache = {};
    this.vars = { off: [], our: [] };
    this.sides = {
      off: new Side("off", cfg.official, HOST, path.join(cfg.out, "host-off.err")),
      our: new Side("our", cfg.ours, HOST, path.join(cfg.out, "host-our.err")),
    };
    // 投输入登记的统一入口（withInputNote）：矩阵里所有经宿主发合成输入的路径——用例调用（makeHandle）、A 层电池、
    // 开跑前的光标准备、收尾的 cleanupGlobal——都拿 noteSides 调，空闲时钟监视器才认得哪些时钟重置是己方的。
    this.noteSides = {
      off: withInputNote(this.sides.off, INPUT_METHODS, this),
      our: withInputNote(this.sides.our, INPUT_METHODS, this),
    };
  }
  // ---------- 生命周期 ----------
  async restartAll() {
    await Promise.all([this.sides.off.restart(), this.sides.our.restart()]);
    this.refCache = {};
    this.vars = { off: [String(this.sides.off.hostPid)], our: [String(this.sides.our.hostPid)] };
    // 新宿主第一次处理调用时会往事件流发一个空事件、清空闲时钟（官方与我方都发）：记下重启时刻供空闲时钟监视器归因
    this.hostLaunchedAt = Date.now();
  }
  loadSigs() {
    this.sigs = {};
    this.sigFiles = [];
    for (const f of ["sig-core.json", "sig-input.json", "sig-cgp.json"]) {
      const p = path.join(this.cfg.sigDir, f);
      if (fs.existsSync(p)) {
        Object.assign(this.sigs, JSON.parse(fs.readFileSync(p, "utf8")));
        this.sigFiles.push(p);
      }
    }
  }
  targetPids() {
    try {
      return sh("pgrep", ["-x", PROC]).trim().split("\n").map(Number).filter(Boolean);
    } catch {
      return [];
    }
  }
  async launchTargets() {
    const app = this.cfg.targetApp;
    if (!fs.existsSync(app)) throw new Error("受控测试靶不存在：" + app + "（先 bash parity/target/build.sh）");
    for (const p of this.targetPids()) { try { process.kill(p, "SIGTERM"); } catch {} }
    await sleep(500);
    this.targetFiles = {};
    const launch = async (role, pos) => {
      const before = new Set(this.targetPids());
      const dir = path.join(this.cfg.out, "target-" + role);
      fs.mkdirSync(dir, { recursive: true });
      // v3.2 文件观测面：键盘/鼠标日志落盘、状态 JSON、reset.cmd 命令通道——不经 AX、不经任何 addon
      sh("open", ["-n", app, "--args", `--pos=${pos}`, `--dir=${dir}`, `--klog=${dir}/klog.txt`, `--mlog=${dir}/mlog.txt`, `--slog=${dir}/state.txt`, `--cmd=${dir}`, `--rlog=${dir}/rlog.txt`,
        // 调试仪器的旁路：给测试靶追加参数（如 --mts 记事件绝对时间戳）。只在人工取证时设置，会让日志对照出现差异。
        ...(process.env.PARITY_TARGET_EXTRA ?? "").split(" ").filter(Boolean)]);
      let pid = 0;
      for (let i = 0; i < 30 && !pid; i++) {
        await sleep(150);
        pid = this.targetPids().find((p) => !before.has(p)) ?? 0;
      }
      if (!pid) throw new Error("测试靶 " + role + " 未启动");
      this.targetFiles[pid] = { dir, klog: dir + "/klog.txt", mlog: dir + "/mlog.txt", state: dir + "/state.txt", rlog: dir + "/rlog.txt" };
      return pid;
    };
    // AppKit 原点在左下：subject 窗口左上角落在 CG (120,40)、decoy 落在 (800,40)。
    // *ToWindow 家族坐标语义（全局/窗内左上/窗内左下）在契约表出来前不确定——窗口贴左上后，
    // x∈[132,600]、y∈[72,432] 的点在三种解释下都落在 subject 自己的窗口内。
    this.subjectPid = await launch("subject", "120,968");
    this.decoyPid = await launch("decoy", "800,968");
    log("测试靶 subject pid=" + this.subjectPid + " decoy pid=" + this.decoyPid);
    // AX 可达 + 窗口号
    let lastA = null, lastB = null;
    for (let i = 0; i < 40; i++) {
      const a = await this.sides.off.call("listWindows", [this.subjectPid]);
      const b = await this.sides.off.call("listWindows", [this.decoyPid]);
      // 就绪判定只看「有 window_id 且标题是测试靶」：onscreen 的取值形态本身就是对照对象，
      // 官方对 AX 来源条目报 onscreen:false（窗口服务器实为在屏）——不能拿来当门。
      const ok = (w) => w?.window_id && (w.title === "CUA-Parity-Target" || String(w.text_preview ?? "").startsWith("CUA-Parity"));
      lastA = a; lastB = b;
      const wa = (deser(a.v) ?? []).find(ok);
      const wb = (deser(b.v) ?? []).find(ok);
      if (this.cfg.ignoreLock && i === 39) {
        // 调试模式：锁屏态下官方 listWindows 拿不到窗口号/边界（会话窗口被缩 0.9），按 pid 裸跑
        this.subjectWid = wa?.window_id ?? null;
        this.decoyWid = wb?.window_id ?? null;
        this.subjectBounds = wa?.bounds ?? [0, 0, 0, 0];
        this.decoyBounds = wb?.bounds ?? [0, 0, 0, 0];
        log("调试模式：锁屏态几何不可用 subjectWid=" + this.subjectWid + " decoyWid=" + this.decoyWid);
        break;
      }
      if (wa && wb) {
        this.subjectWid = wa.window_id;
        this.decoyWid = wb.window_id;
        this.subjectBounds = wa.bounds;
        this.decoyBounds = wb.bounds;
        break;
      }
      await sleep(200);
    }
    // 锁屏态 / 无信任宿主模式下官方 listWindows 经 AX 拿不到窗口号/边界：改用窗口服务器视图（winq）兜底
    if (!this.subjectWid && (this.cfg.ignoreLock || this.cfg.allowLocked || this.cfg.untrusted)) {
      const viaWinq = (pid) => (this.sysWindows(pid) ?? []).find((w) => w.name === "CUA-Parity-Target") ?? null;
      const wa = viaWinq(this.subjectPid), wb = viaWinq(this.decoyPid);
      if (wa && wb) {
        this.subjectWid = wa.wid; this.decoyWid = wb.wid;
        this.subjectBounds = [wa.x, wa.y, wa.w, wa.h]; this.decoyBounds = [wb.x, wb.y, wb.w, wb.h];
      }
      log("几何（窗口服务器视图）: subjectWid=" + this.subjectWid + " decoyWid=" + this.decoyWid + " bounds=" + JSON.stringify(this.subjectBounds));
    }
    if (!this.subjectWid && !this.cfg.ignoreLock && !this.cfg.allowLocked && !this.cfg.untrusted) throw new Error("测试靶窗口不可达（listWindows 无带 window_id 的测试靶窗口）last=" + JSON.stringify({ a: lastA, b: lastB }).slice(0, 900));
  }
  // 观测一律经官方侧（中立观测者）：按 AX label 取元素
  async snapshot(side = "off", pid = this.subjectPid, wid = this.subjectWid) {
    const r = await this.sides[side].call("captureApp", [pid, wid], { asyncCapMs: 800, stallMs: 8000 });
    if (r.thrown || r.hang || r.crash) return { elements: [], __err: r.thrown ?? r };
    return deser(r.v) ?? { elements: [] };
  }
  findLabel(snap, label) {
    const stack = [...(snap?.elements ?? [])];
    while (stack.length) {
      const e = stack.shift();
      if (e && (e.title === label || e.description === label || e.label === label || e.identifier === label)) return e;
      if (e?.children) stack.push(...e.children);
    }
    return null;
  }
  // 一次快照取全部 label 的 ref，再并行活读 AXValue（中立观测者=官方侧）
  // 测试靶文件面（v3.2）：e2e-keylog / e2e-log / e2e-state 直接读文件——不经 AX、不经任何 addon，
  // 锁屏态（AX 树不可用）下仍可观测。状态 JSON 整文件覆写，遇半截内容重读一次。
  readFileLabel(kind, pid) {
    const f = this.targetFiles?.[pid];
    if (!f) return undefined;
    const read = (p) => { try { return fs.readFileSync(p, "utf8"); } catch { return null; } };
    if (kind !== "e2e-state") {
      // 文件日志是追加写的：只取最后一个 "READY\n" 之后的那一段（= 本次重置以来的事件）
      const raw = read(f[kind === "e2e-rawlog" ? "rlog" : kind === "e2e-keylog" ? "klog" : "mlog"]);
      if (raw === null) return null;
      const idx = raw.lastIndexOf("\nREADY\n");
      let seg = idx >= 0 ? raw.slice(idx + 1) : raw;
      if (kind === "e2e-rawlog") {
        // 测试靶 v3.3 原始事件日志（sendEvent 收到的每个键盘类事件，含 flagsChanged——键日志只记
        // keyDown/keyUp，看不见修饰键事件本身，pressmod25 的教训）。行形 "#N <type> kc=K mods=M ts=<ms>
        // win=W"：绝对时间戳两侧必然不同 → 改写成相对上一事件的 " dt=<ms>"（首事件 -1），与键日志
        // 同形，引擎的 dt 抹除/时间类判定直接适用；窗口号与事件序列无关，去掉。
        let prev = null;
        seg = seg.split("\n").map((l) => {
          const m = /^#(\d+) (\S+) kc=(\d+) mods=(\d+) ts=(-?\d+)/.exec(l);
          if (!m) return l;
          const ts = Number(m[5]);  // 正则分组：1=#seq 2=type 3=kc 4=mods 5=ts
          const dt = prev === null ? -1 : ts - prev;
          prev = ts;
          return `#${m[1]} ${m[2]} kc=${m[3]} mods=${m[4]} dt=${dt}`;
        }).join("\n");
      }
      return seg.replace(/\n$/, "");
    }
    for (let i = 0; i < 2; i++) {
      const raw = read(f.state);
      if (raw === null) return null;
      try { return JSON.parse(raw); } catch { /* 半截 JSON：重读 */ }
    }
    return null;
  }
  async readLabels(labels, pid = this.subjectPid, wid = this.subjectWid) {
    const fileKinds = new Set(["e2e-keylog", "e2e-log", "e2e-state", "e2e-rawlog"]);
    if (this.targetFiles?.[pid] && labels.every((l) => fileKinds.has(l))) {
      const out = {};
      for (const l of labels) out[l] = this.readFileLabel(l, pid);
      return out;
    }
    const snap = await this.snapshot("off", pid, wid);
    const refs = labels.map((l) => this.findLabel(snap, l)?.ref);
    const rs = await Promise.all(refs.map((ref) => (typeof ref === "string" ? this.sides.off.call("readElement", [ref], { stallMs: 3000 }) : Promise.resolve(null))));
    const out = {};
    labels.forEach((l, i) => {
      const r = rs[i];
      out[l] = !r || r.thrown || r.hang || r.crash ? null : (deser(r.v)?.value ?? null);
    });
    return out;
  }
  async readLabel(label, pid = this.subjectPid, wid = this.subjectWid) {
    return (await this.readLabels([label], pid, wid))[label];
  }
  async buildCtx() {
    // 无信任宿主模式下 captureApp 返回 null（信任门），快照没有元素树
    const snap = (await this.snapshot("off")) ?? {};
    const anchors = {};
    const stack = [...(snap.elements ?? [])];
    const labels = ["e2e-text", "e2e-btn", "e2e-check", "e2e-reset", "e2e-scroll", "e2e-hover", "e2e-log", "e2e-keylog", "e2e-state"];
    while (stack.length) {
      const e = stack.shift();
      if (!e) continue;
      for (const l of labels) {
        if (!anchors[l] && (e.title === l || e.description === l || e.label === l || e.identifier === l)) anchors[l] = e;
      }
      if (e.children) stack.push(...e.children);
    }
    const [bx, by, bw, bh] = this.subjectBounds;
    const self = this;
    this.ctx = {
      pid: this.subjectPid, wid: this.subjectWid, decoyPid: this.decoyPid, decoyWid: this.decoyWid,
      bundle: BUNDLE, png: smallPng(), anchors, window: this.subjectBounds, decoyWindow: this.decoyBounds,
      sysWindows: (pid) => self.sysWindows(pid), shotWindow: (wid) => self.shotWindow(wid),
      outDir: self.cfg.out, winq: "/tmp/cua-parity/winq", targetApp: self.cfg.targetApp,
      // 用例自己经外部进程发了合成 HID 事件时调用：刷新「己方合成输入」时刻（用户是否在用机器的判据要排除自己）
      noteSyntheticInput: () => { self.lastSyntheticInputAt = Date.now(); },
      // "content" = 窗口右侧空白列（不含任何控件，且在坐标三义安全区内）；其余 label 取元素框内相对点
      pt(label, fx = 0.5, fy = 0.5) {
        if (label === "content") return { x: Math.round(505 + fx * 95), y: Math.round(162 + fy * 197) };
        const a = anchors[label];
        if (a && Array.isArray(a.bounds) && a.bounds.length === 4 && a.bounds.every(Number.isFinite)) {
          const [x, y, w, h] = a.bounds;
          return { x: Math.round(x + w * fx), y: Math.round(y + h * fy) };
        }
        self.anchorFallbacks.add(label);
        return { x: Math.round(bx + 12 + fx * (bw - 24)), y: Math.round(by + 40 + fy * (bh - 52)) };
      },
      // 坐标语义有歧义的函数：把点夹进窗口宽度（x≤598）与窗口高度（y≤430）内
      safe(p) { return { x: Math.min(Math.max(Math.round(p.x), 132), 598), y: Math.min(Math.max(Math.round(p.y), 72), 430) }; },
      // 同步读预取缓存（电池物化用）；异步版 ref() 缓存未命中时现取
      refSync(tag, label) {
        const r = self.refCache[tag + ":" + label];
        if (typeof r !== "string") throw new Error(`refSync(${tag},${label}) 未预取`);
        return r;
      },
      async ref(tag, label) {
        const key = tag + ":" + label;
        if (self.refCache[key]) return self.refCache[key];
        const s = await self.snapshot(tag);
        const el = self.findLabel(s, label);
        if (!el || typeof el.ref !== "string") throw new Error(`ref(${tag},${label}) 不可得`);
        self.refCache[key] = el.ref;
        return el.ref;
      },
    };
    if (this.cfg.untrusted) {
      // 无信任宿主拿不到 AX 元素引用（快照为 null）：引用类实参两侧统一给字面 "axh-1"
      //（各导出在未授权态对它的处理本身就是待测面）
      this.ctx.ref = async () => "axh-1";
      this.ctx.refSync = () => "axh-1";
    }
    log("锚点:", Object.entries(anchors).map(([k, v]) => `${k}=[${v.bounds}]`).join(" "));
  }
  // ---------- 投输入登记（withInputNote 回调；所有经宿主发合成输入的路径都走 noteSides） ----------
  inputStarted() {
    this.lastSyntheticInputAt = Date.now();
    this.inputInFlight++;
  }
  inputEnded() {
    this.lastSyntheticInputAt = Date.now();
    this.inputInFlight--;
  }
  // 异步调用返回时还没落定：worker 还在跑，之后几秒内的时钟重置都算己方
  inputPending() {
    this.inputPendingUntil = Date.now() + 8000;
  }
  // ---------- 空闲时钟监视器（2026-11-26）----------
  // 「用户是否在用机器」原判据 = HIDIdleTime < 20s 且这 20s 内矩阵自己没投过合成输入。ToPid 用例每几秒投一次，
  // 空闲时钟永远显示「刚有输入」，用户回到机器后判据一直不成立——2026-11-26 00:0x 用户在前台打字时矩阵又连跑了
  // 约 20 例（每例把诱饵窗激活到前台）。改为直接盯时钟：每秒读一次 HIDIdleTime，两次读数之间时钟被重置（读数没有
  // 随墙钟增长）而这段重置无法归因于本矩阵的投输入 → 记为 foreignInputAt（非本矩阵的输入，按用户在场处理）。
  // 归因于本矩阵的判定与容差见 parity-engine.mjs 的 foreignIdleReset（有用例）。
  startIdleWatch() {
    if (this.idleWatch) return;
    this.startTap();
    let prev = null;
    const startedAt = Date.now();
    const token = {};
    this.idleWatchToken = token;
    // 自检钩子：PARITY_FOREIGN_INPUT_AT=N（秒）= 开跑 N 秒后当作抓到一次非本矩阵输入，用来验证「收靶 → 原地等 →
    // 安静后重开续跑」这条路（配 --min-idle 20，半分钟内走完）。平时不设。
    const simulateAfter = Number(process.env.PARITY_FOREIGN_INPUT_AT ?? 0) * 1000;
    const tick = () => {
      const t0 = Date.now();
      // [批次26 仪器勘正] 异步读（见 parity-engine.mjs hidIdleSecAsync）：同步读每秒堵事件循环 ~30ms，
      // 会把落在窗口里的宿主回包推迟 ≤30ms，时间敏感用例的采样点随之整体后移。
      // 复现开关：PARITY_IDLE_WATCH_SYNC=1 走回同步读（用来重放「监视器堵事件循环 → 采样点后移」的假差异，平时不设）。
      (process.env.PARITY_IDLE_WATCH_SYNC ? Promise.resolve(hidIdleSec()) : hidIdleSecAsync()).then((sec) => {
        if (this.idleWatchToken !== token) return; // 已停（stopIdleWatch 之后才返回的读数不再续排）
        const idleMs = sec * 1000, now = Date.now(), latMs = now - t0;
        const last = this.lastSyntheticInputAt ?? 0;
        // 自检钩子（第三版守卫）：PARITY_FOREIGN_TAP_AT=N（秒）= 开跑 N 秒后往 tap 事件表里塞一条「非本矩阵」事件，用来
        // 验证「tap 看到别人 → 收靶 → 原地等 → 安静后重开续跑」这条路（配 --min-idle 20）。平时不设。
        const simTapAfter = Number(process.env.PARITY_FOREIGN_TAP_AT ?? 0) * 1000;
        if (simTapAfter && now - startedAt >= simTapAfter && this.simulatedTapAt !== startedAt) {
          this.simulatedTapAt = startedAt;
          this.tapEvents.push({ at: now, type: 0, pid: 0, state: 0, ours: false });
          log("【自检】PARITY_FOREIGN_TAP_AT：往 tap 事件表里塞一条非本矩阵事件");
        }
        if (simulateAfter && now - startedAt >= simulateAfter && this.simulatedForeignAt !== startedAt) {
          this.simulatedForeignAt = startedAt;
          this.foreignInputAt = now;
          log("【自检】PARITY_FOREIGN_INPUT_AT：模拟一次非本矩阵输入");
        } else if (foreignIdleReset(prev, now, idleMs, latMs, last, this.inputInFlight, this.inputPendingUntil)) {
          // 时间窗说不清（不在途、不紧邻登记过的投输入）：问事件 tap——这段时间里事件流中的事件是谁发的
          const win = this.tapEvents.filter((e) => e.at >= prev.at - 300 && e.at <= now + 100);
          const byTap = attributeResetByTap(win, {
            tapAlive: this.tapAlive, sinceHostLaunch: this.hostLaunchedAt ? now - this.hostLaunchedAt : null,
          });
          const foreign = win.filter((e) => !e.ours);
          if (byTap === "ours") {
            this.lastOwnResetAt = now;
            if (++this.tapOurs === 1 || this.tapOurs % 50 === 0) log(`空闲时钟被清零，事件 tap 证实是本矩阵进程发的（累计 ${this.tapOurs} 次；最近一次：宿主 pid ${win[win.length - 1]?.pid} 的类型 ${win[win.length - 1]?.type} 事件）`);
          } else {
            this.foreignInputAt = now;
            log(`检测到非本矩阵的输入（空闲时钟在最近 ${((now - prev.at) / 1000).toFixed(1)}s 内被重置；距己方上次投输入 ${((now - last) / 1000).toFixed(1)}s；事件 tap：非己方 ${foreign.length} 条${foreign.length ? `（类型 ${[...new Set(foreign.map((e) => e.type))].join("/")}，源 pid ${[...new Set(foreign.map((e) => e.pid))].join("/")})` : ""}、己方 ${win.length - foreign.length} 条${this.tapAlive ? "" : "，tap 不可用"}）——按用户在场处理`);
          }
        }
        prev = { at: now, idleMs, latMs };
        this.idleWatch = setTimeout(tick, 1000);
      });
    };
    this.idleWatch = setTimeout(tick, 1000);
  }
  stopIdleWatch() {
    if (this.idleWatch) clearTimeout(this.idleWatch);
    this.idleWatch = null;
    this.idleWatchToken = null;
    if (this.tap) { try { this.tap.kill("SIGTERM"); } catch {} this.tap = null; }
    this.tapAlive = false;
    this.tapStopping = true; // 收尾时停 tap 不算「不可用」（exit 回调别报）
  }
  // 会话事件 tap（parity-idle-tap.py，只监听）：每来一条事件记 { at, type, pid, state, ours }，供上面的归因用。
  // 拉不起来（没有权限 / 没有 pyobjc）也不影响矩阵，只是归因退回「宿主刚重启的 4 秒内算己方」。
  startTap() {
    const script = path.join(HERE, "parity-idle-tap.py");
    let child;
    try {
      child = spawn("python3", [script, String(process.pid)], { stdio: ["ignore", "pipe", "ignore"] });
    } catch {
      return;
    }
    this.tapEvents = [];
    this.tapAlive = false;
    let buf = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        if (line === "TAP-OK") { this.tapAlive = true; log("空闲时钟监视器：会话事件 tap 已就绪（只监听，不改事件）"); continue; }
        const m = /^EV (\d+) (\d+) (\d+) (\d+) ([01])$/.exec(line);
        if (m) this.tapEvents.push({ at: Number(m[1]), type: Number(m[2]), pid: Number(m[3]), state: Number(m[4]), ours: m[5] === "1" });
        if (this.tapEvents.length > 400) this.tapEvents.splice(0, 200);
      }
    });
    child.on("error", () => { this.tap = null; });
    child.on("exit", (code) => {
      this.tap = null;
      this.tapAlive = false;
      if (!this.tapStopping) log(`会话事件 tap 不可用（退出码 ${code}）——空闲时钟归因退回时间窗`);
    });
    this.tap = child;
  }
  // 用户在场：收起测试靶。之后用例循环看到「靶不在」会重开（targetsClosedForUser 让这次重开不占「靶反复死亡」的次数）。
  closeTargetsForUser() {
    const pids = this.targetPids();
    for (const p of pids) { try { process.kill(p, "SIGTERM"); } catch {} }
    if (pids.length) {
      this.targetsClosedForUser = true;
      log(`用户在场：已收起测试靶（${pids.length} 个）`);
    }
  }
  // ---------- 用例执行（R/B/C 共用） ----------
  makeHandle(tag, issues) {
    const side = this.noteSides[tag];
    const self = this;
    // 统一经一个入口：全局注入类方法调用前即时确认测试靶仍在前台（用户中途点了别处就不发）
    const call = async (method, args, o = {}) => {
      if (GLOBAL_METHODS.test(method) && !(await self.frontIs(self.subjectPid))) {
        issues.push(notExecuted("guard", method + " subject-not-front"));
        return { guard: "subject-not-front" };
      }
      // 投输入的调用会刷新系统 HIDIdleTime（全局 HID 事件与定向投递的 ToPid / ToWindow 族都是）——登记时刻由
      // withInputNote 代办（调用前、返回后各记一次；秒级 hold 的 up 事件落在末尾）。
      const r = await side.call(method, args, { asyncCapMs: o.asyncCapMs ?? 800, stallMs: o.stallMs ?? 6000 });
      // 即使用例捕获了 js() 异常并继续，仍保留未观测到的调用。
      if (r.crash) issues.push(notExecuted("crash", { method, ...r.crash }));
      else if (r.hang) issues.push(notExecuted("hang", method));
      else if (r.missing || r.settled === "pending") issues.push(notExecuted("skipped", method));
      return r;
    };
    return {
      tag,
      get pid() { return side.hostPid; },
      async raw(method, args = [], o = {}) { return call(method, args, o); },
      // 本宿主进程内的一对已连接 unix socket 的 fd（对端=本进程）：对端凭据/audit token 真实路径用
      async socketPair() { return side.rawReq({ op: "socketpair" }); },
      // 解码值；抛错/卡死/崩溃/被门拦下一律转成 JS 异常（供用例控制流）
      async js(method, args = [], o = {}) {
        const r = await call(method, args, o);
        if (r.guard) throw Object.assign(new Error(method + " guard:" + r.guard), { kind: "guard" });
        if (r.hang) throw Object.assign(new Error(method + " hang"), { kind: "hang" });
        if (r.crash) throw new Error(method + " crash " + JSON.stringify(r.crash));
        if (r.thrown) throw deser(r.thrown);
        if (r.settled === "pending" || r.missing) throw Object.assign(new Error(method + " pending/missing"), { kind: "skipped" });
        return deser(r.v);
      },
      // 证据形态（typed 对象包装，使差异路径可下钻到 .ret.value.<字段>）：
      //   ["obj","ev",[["kind","v|thrown|hang|crash|guard"],["value",<typed>],["settled","sync|resolved|rejected|pending"]]]
      evOf(r) {
        if (r.guard) return Typed.of(["obj", "ev", [["kind", ["str", "guard"]], ["value", ["str", r.guard]]]]);
        if (r.hang) return Typed.of(["obj", "ev", [["kind", ["str", "hang"]]]]);
        if (r.crash) return Typed.of(["obj", "ev", [["kind", ["str", "crash"]], ["value", ["str", String(r.crash.signal ?? r.crash.code ?? "?") + (r.crash.lastExit ? "←" + JSON.stringify(r.crash.lastExit) : "") + (r.crash.error ? "：" + r.crash.error : "")]]]]);
        return Typed.of(["obj", "ev", [["kind", ["str", r.thrown ? "thrown" : "v"]], ["value", Typed.of(r.thrown ?? r.v)], ["settled", ["str", r.settled ?? "sync"]]]]);
      },
      // 调用并取证据形态（用例组装证据用）
      async ev(method, args = [], o = {}) {
        return this.evOf(await call(method, args, o));
      },
    };
  }
  async withTimeout(p, ms, label) {
    let t;
    const timeout = new Promise((_, rej) => { t = setTimeout(() => rej(new Error("case timeout " + label)), ms); });
    try { return await Promise.race([p, timeout]); } finally { clearTimeout(t); }
  }
  // 跑一遍（order = 侧序）：每侧前重置、保证前置条件、执行、静置、中立观测
  async runOnce(c, order) {
    const obs = [];
    for (const tag of order) {
      this.anchorFallbacks.clear();
      // 终止类用例会关靶，每个侧和换序都必须从等价的活靶开始。
      if (c.restoreTargets && !this.targetsAlive()) { await this.launchTargets(); await this.buildCtx(); }
      if (c.fresh) await this.restartAll();
      const vars = this.vars[tag];
      let resetFallback = false;
      if (c.reset !== false) resetFallback = await this.ctxReset(c.need, tag);
      await this.ctxEnsure(c.need);
      const t0 = performance.now();
      let ret;
      const issues = [];
      try {
        ret = await this.withTimeout(Promise.resolve(c.run(this.makeHandle(tag, issues), this.ctx)), c.timeoutMs ?? 12000, c.id);
      } catch (e) {
        const message = String(e?.message ?? e).slice(0, 300);
        ret = e?.kind ? notExecuted(e.kind, message) : { __caseError: message };
      }
      const ms = Math.round(performance.now() - t0);
      const dead = Object.values(this.sides).find((side) => side.fatal || !side.alive());
      if (dead) {
        // 卡死由调用证据判级，其他宿主终止要保留错误，不能在重启时丢失。
        if (dead.lastExit?.reason !== "stall" || dead.fatal) {
          ret = { observed: ret, __caseError: `${dead.tag} host: ${JSON.stringify(dead.fatal ?? dead.lastExit)}` };
        }
        await this.restartAll();
      }
      if (c.quiet !== false) await this.quiet(c.quietMs ?? 500, c.quietMax ?? 2500);
      else await sleep(c.settleMs ?? 150);
      let view;
      if (c.observe === false) view = undefined;
      else view = await this.observe(c.observe ?? "subject");
      const fatal = Object.values(this.sides).find((side) => side.fatal);
      if (fatal) ret = { observed: ret, __caseError: `${fatal.tag} host: ${fatal.fatal.error}` };
      obs.push({ tag, ms, resetFallback, vars, anchorFallbacks: [...this.anchorFallbacks], ret: ser(ret), issues: ser(issues), ...(view ? { view } : {}) });
    }
    return obs;
  }
  targetsAlive() {
    const live = new Set(this.targetPids());
    return live.has(this.subjectPid) && live.has(this.decoyPid);
  }
  // 收尾卫生：补发修饰键/鼠标键抬起（防用例中途崩溃留下按住状态），只在会话解锁时经官方侧发
  async cleanupGlobal() {
    if (lockState() === "locked") return;
    for (const m of this.sides.off.alive() ? [this.noteSides.off] : []) {
      if (!m.alive()) continue;
      for (const mod of ["cmd", "shift", "alt", "ctrl"]) await m.call("keyUpGlobal", [[mod]], { asyncCapMs: 500, stallMs: 1500 });
      await m.call("mouseUp", [], { asyncCapMs: 500, stallMs: 1500 });
    }
  }
  // 等测试靶日志静默：连续 quietMs 内 state/keylog/mouselog 无变化
  async observe(which) {
    const read = async (pid, wid) => {
      const v = await this.readLabels(["e2e-state", "e2e-keylog", "e2e-log", "e2e-rawlog"], pid, wid);
      let st = v["e2e-state"];
      if (typeof st === "string") {
        try { st = JSON.parse(st); } catch { st = null; }
      }
      const observation = { state: st, keylog: v["e2e-keylog"], mouselog: v["e2e-log"], rawlog: v["e2e-rawlog"] };
      for (const [field, value] of Object.entries(observation)) {
        if (value == null) observation[field] = notExecuted("skipped", "缺少测试靶观测：" + field);
      }
      return observation;
    };
    if (which === "none") return undefined;
    const view = { front: frontPid(), subject: await read(this.subjectPid, this.subjectWid) };
    if (which === "both") view.decoy = await read(this.decoyPid, this.decoyWid);
    return ser(view);
  }
  // 等测试靶静默：三面（state/keylog/mouselog）连续 quietMs 无变化
  async quiet(quietMs, maxMs) {
    const t0 = performance.now();
    let last = "", stableSince = performance.now();
    while (performance.now() - t0 < maxMs) {
      const v = await this.readLabels(["e2e-keylog", "e2e-log", "e2e-state", "e2e-rawlog"]);
      const s = v["e2e-keylog"] + "\n" + v["e2e-log"] + "\n" + v["e2e-state"] + "\n" + v["e2e-rawlog"];
      if (s !== last) { last = s; stableSince = performance.now(); }
      if (performance.now() - stableSince >= quietMs) return;
      await sleep(80);
    }
  }
  // 重置由「被测侧自己」执行：此前用官方观测者侧做 AXPress，会让官方宿主里挂起一块
  // SyntheticFocusGuard 还原块而我方宿主没有——注入后官方经 AppKit 泵执行该块把测试靶拉前台、
  // 我方不会，造成 G6 的假差异。两侧各自执行重置，状态才等价。
  // 返回 true=被测侧重置失败、回退到官方观测者（本身就是 performAction 的行为差，观测里会带标记）。
  async ctxReset(need, tag = "off") {
    let fallback = false;
    // v3.2：重置优先走测试靶文件命令通道（两侧都不经 addon，彻底消除准备动作的不对称）
    if (this.targetFiles?.[this.subjectPid] && this.targetFiles?.[this.decoyPid]) {
      const writeCmd = (pid) => { try { fs.writeFileSync(this.targetFiles[pid].dir + "/reset.cmd", "reset"); return true; } catch { return false; } };
      if (writeCmd(this.subjectPid) && writeCmd(this.decoyPid)) {
        for (let i = 0; i < 20; i++) {
          await sleep(80);
          const ok = (pid) => !fs.existsSync(this.targetFiles[pid].dir + "/reset.cmd") && this.readFileLabel("e2e-keylog", pid) === "READY\n" && this.readFileLabel("e2e-log", pid) === "READY\n" && this.readFileLabel("e2e-rawlog", pid) === "READY\n";
          if (ok(this.subjectPid) && ok(this.decoyPid)) return false;
        }
      }
    }
    const press = async (side, pid, wid) => {
      const snap = await this.snapshot(side, pid, wid);
      const el = this.findLabel(snap, "e2e-reset");
      if (!el) return false;
      const r = await this.sides[side].call("performAction", [el.ref, "AXPress"], { stallMs: 3000 });
      return !(r.hang || r.crash || r.thrown || r.missing || r.settled === "pending");
    };
    for (const [pid, wid] of [[this.subjectPid, this.subjectWid], [this.decoyPid, this.decoyWid]]) {
      // 不用官方代替被测侧补做：重置失败仍入覆盖缺口。
      if (!(await press(tag, pid, wid))) fallback = true;
    }
    // 等 READY（最多 1.5s）；没等到也算回退
    let ready = false;
    for (let i = 0; i < 15; i++) {
      const v = await this.readLabels(["e2e-keylog", "e2e-log", "e2e-state"]);
      let st = v["e2e-state"];
      try { st = JSON.parse(st); } catch {}
      if (v["e2e-keylog"] === "READY" && v["e2e-log"] === "READY" && st?.text === "") { ready = true; break; }
      await sleep(100);
    }
    if (!ready) fallback = true;
    return fallback;
  }
  // —— 与 addon 无关的中立观测 ——
  // 窗口服务器视角：某 pid 名下全部窗口（层级/在屏/alpha/几何/名字）
  sysWindows(pid) {
    try {
      return JSON.parse(sh("/tmp/cua-parity/winq", [String(pid)], { timeout: 8000 }));
    } catch {
      return null;
    }
  }
  // 按窗口号中立截单窗（screencapture -l），返回 PNG Buffer
  shotWindow(wid) {
    const p = path.join(this.cfg.out, "shots", `sys-${wid}-${process.pid}-${Date.now()}.png`);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    try {
      sh("screencapture", ["-x", "-o", "-l", String(wid), p], { timeout: 8000 });
      return fs.readFileSync(p);
    } catch {
      return null;
    }
  }
  async frontIs(pid) {
    return frontPid() === pid;
  }
  async ctxEnsure(need) {
    if (!need || need === "none") return;
    const locked = lockState() === "locked";
    if (locked && !this.cfg.ignoreLock && !this.cfg.allowLocked) throw new Error("BLOCKED: screen locked");
    // 锁屏态前台不可控（loginwindow 占据）：定向/后台用例照跑，全局类用例由前台即时门拦下
    if (locked && need !== "front") {
      if (need === "bgcursor" || need === "bgcursor-btn") { try { const q = need === "bgcursor" ? this.ctx.pt("e2e-scroll") : this.ctx.pt("e2e-btn"); await this.noteSides.off.call("moveTo", [q.x, q.y], { stallMs: 3000 }); } catch {} }
      return;
    }
    const want = need === "front" ? this.subjectPid : this.decoyPid;
    for (let i = 0; i < 12; i++) {
      if (await this.frontIs(want)) {
        if (need === "bgcursor" || need === "bgcursor-btn") {
          // 诱饵在前台的前提下，把光标预先放到测试靶指定控件上（经官方 moveTo，属中立准备步骤）
          const q = need === "bgcursor" ? this.ctx.pt("e2e-scroll") : this.ctx.pt("e2e-btn");
          const cur = deser((await this.sides.off.call("cursorPoint")).v) ?? {};
          if (Math.abs(cur.x - q.x) > 1 || Math.abs(cur.y - q.y) > 1) {
            await this.noteSides.off.call("moveTo", [q.x, q.y], { stallMs: 3000 });
          }
          return;
        }
        if (need === "front") {
          // 光标必须已在测试靶 content 区内（全局点击/按键的落点保证）
          const p = await this.sides.off.call("cursorPoint");
          const { x, y } = deser(p.v) ?? {};
          const [bx, by, bw, bh] = this.subjectBounds;
          if (!(x >= bx + 12 && x <= bx + bw - 12 && y >= by + 40 && y <= by + bh - 12)) {
            const q = this.ctx.pt("content", 0.5, 0.5);
            await this.noteSides.off.call("moveTo", [q.x, q.y], { stallMs: 3000 });
          }
        }
        return;
      }
      await this.sides.off.call("activateApplication", [want], { stallMs: 4000 });
      await sleep(250);
    }
    throw new Error("BLOCKED: 无法让测试靶进入前台（用户正在使用其他应用？）");
  }
  // ---------- 报告 ----------
  writeReports() {
    const { out } = this.cfg;
    if (this.snapshotTier && this.activeTier) this.report.tiers[this.activeTier] = this.snapshotTier();
    this.report.summary = matrixSummary(this.report, this.cfg.strict);
    fs.writeFileSync(path.join(out, "report.json"), JSON.stringify(this.report, null, 1));
    fs.writeFileSync(path.join(out, "report.md"), renderMatrixMd(this.report));
  }
}

function userActive(M) {
  // 判定本体（pure）在 parity-engine.mjs 的 userPresent，有用例；这里只取当前读数。
  return userPresent({
    // 老判据里的「己方最近一次投输入」把「证实是己方清的时钟」也算上：否则新宿主的空事件、tap 证实不了的定向投递
    // 都会让「空闲 < 20s 且己方 20s 内没投过」成立（2026-11-26 自检里 beginDetailedAsync 就是这样被误停的）
    foreignInputAt: M.foreignInputAt, lastSyntheticInputAt: Math.max(M.lastSyntheticInputAt ?? 0, M.lastOwnResetAt ?? 0), idleSec: hidIdleSec(),
    // [第三版守卫] tap 直接证据：前台层己方全局投输入会把空闲时钟掩护掉，时间窗归因失效（2026-11-26 下午事故）。
    foreignTapAt: latestForeignTap(M.tapEvents, M.tapAlive),
    now: Date.now(), quiet: M.cfg.minIdle > 0 ? M.cfg.minIdle : 20,
  });
}
function userDiag(M) {
  const now = Date.now();
  const idle = hidIdleSec();
  const since = (t) => (t ? `${((now - t) / 1000).toFixed(0)}s` : "无");
  return `输入空闲 ${Number.isNaN(idle) ? "?" : idle.toFixed(1)}s，距己方合成输入 ${since(M.lastSyntheticInputAt)}，距非本矩阵输入 ${since(M.foreignInputAt)}，距 tap 看到的非本矩阵事件 ${since(latestForeignTap(M.tapEvents, M.tapAlive))}${M.tapAlive ? "" : "（tap 不在工作）"}`;
}
// --min-idle 模式下用户在场的处置统一在 runCases 的用例门口（2026-11-26 起：收起测试靶、原地等、安静满门槛后从当前
// 用例继续；此前只对「会激活测试靶或需要特定前台」的用例做即时跳过，ToPid 类用例把自己的投输入也算进空闲时钟，
// 用户回来后照样连跑）。
// 全局注入类导出（发全局 HID 事件，作用于前台应用/真实光标）：用例里每次调用前都要过「测试靶在前台」即时门
const GLOBAL_METHODS = /Global$|GlobalAsync$|^mouseDown$|^mouseUp$|^moveTo$|^drag$|^dragAsync$|^clickAtPoint$|^scrollAt$|^clickElementAtPoint$/;
// 往事件系统投输入的导出：上面这组，再加定向投递族（CGEventPostToPid / ToWindow 族同样会刷新系统 HIDIdleTime）。
// 只给全局注入登记时，解锁屏 B 层 ToPid 用例跑完第一例就把自己判成「用户在用机器」，连续 6 例跳过自动停
//（2026-11-25 b2-rest 首跑：pressKeyToPid/a 之后 idle=0.7s）。AX 动作类（performAction/setValue）不投 HID 事件，不列。
// 后台窗口输入族（begin/end…BackgroundWindowInput…、clickToWindowAsync 等）经 CGEventPostToPid 投递，同样清空闲时钟，
// 而且**会话事件 tap 看不到定向投递**——只能靠这里的登记归因（2026-11-26 夜 b3-tail 15 例误停的第二个来源）。
const INPUT_METHODS = /Global$|GlobalAsync$|ToPid$|ToPidVerified$|ToWindow$|ToWindowAsync$|ToWindowDetailedAsync$|BackgroundWindowInput|^mouseDown$|^mouseUp$|^moveTo$|^drag$|^dragAsync$|^clickAtPoint$|^scrollAt$|^clickElementAtPoint$/;

// --untrusted：无信任宿主里会弹系统授权对话框的导出不跑（对话框落在用户屏幕上，且会把「未授权」这个前提改掉）
const UNTRUSTED_EXCLUDED = {
  promptTrust: "未授权态下调用会弹「辅助功能」系统授权框",
  requestScreenCaptureAccess: "未授权态下调用会弹「屏幕录制」系统授权框",
};

// ---------- A 层 ----------
const aCatalog = () => fs.readFileSync(EXPECTED_PATH, "utf8").split("\n").map((s) => s.trim()).filter(Boolean);
function aFilter(cfg, name) {
  if (cfg.list) return "--list";
  if (cfg.only && !cfg.only.test("A/" + name)) return "--only";
  const generic = GENERIC_EXPORTS.includes(name);
  if (cfg.aKind === "curated" && generic || cfg.aKind === "generic" && !generic) return "--a-kind";
  if (cfg.noTargets && !generic) return "--no-targets";
}
async function tierA(M) {
  const exp = aCatalog();
  const exports_ = [];
  for (const name of exp) {
    const filter = aFilter(M.cfg, name);
    if (filter) { exports_.push({ name, status: "filtered", reasons: [filter] }); continue; }
    M.anchorFallbacks.clear();
    let forms, kind, sig = null;
    if (M.cfg.untrusted && UNTRUSTED_EXCLUDED[name]) {
      exports_.push({ name, status: "excluded", note: UNTRUSTED_EXCLUDED[name] });
      continue;
    }
    if (GENERIC_EXPORTS.includes(name)) {
      forms = genericForms(name, M.cfg.maxArity);
      kind = "generic";
    } else {
      if (EXCLUDED[name]) { exports_.push({ name, status: "excluded", note: EXCLUDED[name] }); continue; }
      sig = M.sigs[name] ?? fallbackSig(name);
      if (!sig) { exports_.push({ name, status: "no-sig" }); continue; }
      sig.__name = name;
      forms = curatedForms(sig, M.ctx, { hostileOnly: GLOBAL_METHODS.test(name) });
      kind = sig._fallback ? "curated-fallback" : "curated";
    }
    const t0 = Date.now();
    // ref 属于宿主进程内句柄表：每次重启后都要重新预取，物化才能同步取到
    const refLabels = sig ? refLabelsOf(sig) : [];
    const afterRestart = async () => { for (const l of refLabels) for (const tag of ["off", "our"]) await M.ctx.ref(tag, l); };
    // 电池里合法样本的 ToPid 调用会真的投输入：经 noteSides 调，空闲时钟监视器才认得是己方的
    const r = await runBatteryPair(M.noteSides, name, forms, {
      restartAll: () => M.restartAll(),
      afterRestart: kind !== "generic" ? afterRestart : undefined,
      materialize: kind !== "generic" ? materializeSide(M.ctx, (tag) => M.sides[tag]) : undefined,
      stallMs: M.cfg.stallMs, asyncCapMs: 800,
    });
    const diffs = [], specialList = [];
    let same = 0, timing = 0;
    const msOff = [], msOur = [];
    for (let i = 0; i < forms.length; i++) {
      const c = compareForm(r.res.off[i], r.res.our[i], r.special.off[i], r.special.our[i], M.vars.off, M.vars.our);
      if (r.res.off[i]?.ms != null) msOff.push(r.res.off[i].ms);
      if (r.res.our[i]?.ms != null) msOur.push(r.res.our[i].ms);
      const args = briefArgs(forms[i]);
      if (c.cls === "same") same++;
      else if (c.cls === "timing") { timing++; diffs.push({ i, args, ...c, kind: "timing" }); }
      else if (c.cls === "diff" || c.cls === "special-asym") diffs.push({ i, args, ...c });
      else specialList.push({ i, args, ...c });
      if (r.bad.includes(i)) {
        const off = r.streamSpecial.off[i], our = r.streamSpecial.our[i];
        const streamed = compareForm(r.streamResults.off[i], r.streamResults.our[i], off, our);
        specialList.push({ i, args, ...streamed, cls: "stream-" + streamed.cls, isolated: c.cls });
        if (streamed.cls === "special-asym" && c.cls !== "diff" && c.cls !== "special-asym") {
          diffs.push({ i, args, ...streamed, isolated: c.cls });
        }
      }
    }
    // 通用电池没有测试靶前提，不在隔离复核时额外启动窗口。
    if (kind !== "generic" && !M.targetsAlive()) { await M.launchTargets(); await M.buildCtx(); }
    // 差异隔离复核（每 form 一对全新宿主）：仍差=stable；消失=sequence
    const curated = kind !== "generic";
    const cand = diffs.filter((d) => d.kind !== "timing" && !d.isolated);
    const pickN = Math.min(M.cfg.isolate, cand.length);
    for (let k = 0; k < pickN; k++) {
      const d = cand[Math.floor((k * cand.length) / pickN)];
      let c2 = { cls: "iso-error" }, iso = {};
      try {
        iso = await isolateForm(M.sides, name, forms[d.i], {
          restartAll: () => M.restartAll(),
          afterRestart: curated ? afterRestart : undefined,
          materialize: curated ? materializeSide(M.ctx, (tag) => M.sides[tag]) : undefined,
        });
        c2 = compareForm(iso.a ?? {}, iso.b ?? {}, iso.sp?.off, iso.sp?.our, M.vars.off, M.vars.our);
      } catch (e) {
        c2 = { cls: "iso-error" };
        d.isolationError = String(e?.message ?? e).slice(0, 100);
      }
      d.isolated = c2.cls === "diff" ? "stable" : c2.cls;
      d.isolation = c2;
      if (c2.cls === "diff") { d.offIso = c2.off; d.ourIso = c2.our; }
    }
    for (const d of cand) if (!d.isolated) d.isolated = "not-checked";
    const e = {
      name, kind, params: sig ? sig.params.map((p) => p.kind).join(",") : "", forms: forms.length, same, diff: diffs.length, timing, special: specialList.length,
      msOff: med(msOff), msOur: med(msOur), passes: r.passes, bad: r.bad.length, elapsedMs: Date.now() - t0,
      diffs, specialList, anchorFallbacks: [...M.anchorFallbacks],
    };
    exports_.push(e);
    log(`A/${name} (${kind}) forms=${forms.length} same=${same} diff=${diffs.length} timing=${timing} special=${specialList.length} stable=${diffs.filter((d) => d.isolated === "stable").length} ${e.elapsedMs}ms`);
  }
  return summarizeBattery(exports_);
}
const med = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
function briefArgs(f) {
  return "[" + f.map((a) => {
    if (a && typeof a === "object" && typeof a.__ph === "string") return a.__ph;
    if (a === undefined) return "u";
    if (Number.isNaN(a)) return "NaN";
    if (a === Infinity) return "Inf";
    if (a === -Infinity) return "-Inf";
    if (Buffer.isBuffer(a)) return `B${a.length}`;
    if (typeof a === "function") return "fn";
    let s;
    try { s = JSON.stringify(a); } catch { s = "?"; }
    return (s ?? String(a)).slice(0, 40);
  }).join(",") + "]";
}

// ---------- 入口 ----------
// 官方 addon 必须是登记的官方 4.2.0 那一份（登记表 packages/zcode-cua/tools/official-reference.mjs）：
// 缺省的随包位置会随官方自动升级漂移，对着别的版本出的 stable / exact 都不是对 4.2.0 的结论。
// 修复前只把官方件哈希记进 meta、不核对。
export function requirePinnedOfficial(file) {
  const reference = classifyOfficialFile("macAddon", file);
  if (reference.status !== "pinned") throw new Error(`官方参照不可用——${reference.problem}`);
  return reference;
}

async function main() {
  const cfg = parseArgs(process.argv.slice(2));
  cfg.out = claimReportDir({ workspaceRoot: path.resolve(PKG, "../.."), tool: "parity-matrix", out: cfg.out, now: new Date(), pid: process.pid });
  log("报告目录:", cfg.out);
  const M = new Matrix(cfg);
  // 任何退出路径（含 FATAL）都不留宿主：包装启动时宿主挂在调试器进程组下，不收会变成孤儿
  process.on("exit", () => { for (const s of Object.values(M.sides)) { try { s.kill("exit"); } catch {} } });
  // 被 SIGTERM / SIGINT 结束（管线被停、Ctrl-C）时也要走收尾：默认动作不触发 exit 事件，会留下测试靶窗口、
  // 事件 tap 和 caffeinate -di（2026-11-26：手动停管线后两个 caffeinate 让屏幕亮了一夜）。
  for (const sig of ["SIGINT", "SIGTERM"]) {
    process.on(sig, () => {
      try { M.stopIdleWatch(); } catch {}
      try { if (targetsRequested && !cfg.keepTargets) for (const p of M.targetPids()) process.kill(p, "SIGTERM"); } catch {}
      M.report.error = `验收中断：${sig}`;
      try { M.writeReports(); } finally { process.exit(sig === "SIGINT" ? 130 : 143); }
    });
  }
  let caffeinate = null;
  let targetsRequested = false;
  const { registerCases } = await import("./parity-cases.mjs");
  const { registerDisplayCases } = await import("./parity-cases-c.mjs");
  M.register = (c) => M.cases.push(c);
  M.cases = [];
  registerCases(M);
  registerDisplayCases(M);
  const selections = Object.fromEntries(cfg.tierList.filter((tier) => tier !== "A").map((tier) => [
    tier, selectCases(M.cases.filter((c) => c.tier === tier), cfg),
  ]));
  if (cfg.list) {
    if (cfg.tierList.includes("A")) M.report.tiers.A = summarizeBattery(aCatalog().map((name) => ({ name, status: "filtered", reasons: ["--list"] })));
    for (const tier of ["R", "B", "C"]) {
      if (!cfg.tierList.includes(tier)) continue;
      const catalog = M.cases.filter((c) => c.tier === tier);
      M.report.tiers[tier] = summarizeCases([], selections[tier].filtered);
      console.log(`${tier} 层 ${catalog.length} 例`);
      if (process.env.PARITY_LIST_IDS) for (const c of catalog) console.log("  " + c.id);
    }
    M.writeReports();
    console.log(M.report.summary.line);
    return M.report.summary;
  }
  try {
    for (const p of [cfg.official, cfg.ours]) if (!fs.existsSync(p)) throw new Error("addon 不存在：" + p);
    if (cfg.untrusted) {
      // 无信任宿主：lldb 启动的进程拿不到辅助功能信任。只跑 A 层（R/B/C 的观测面依赖 AX/前台）。
      // 安全：--ours 必须给「干跑沙箱构建」（CGEventPost 被链接期拦截只记日志）——全局注入类在
      // A 层虽只跑校验面，但未授权态行为本身是待测对象，缺门时不得真的把事件发到 loginwindow。
      if (cfg.tierList.some((t) => t !== "A")) throw new Error("--untrusted 只支持 --tiers A");
      for (const s of Object.values(M.sides)) s.launcher = ["xcrun", "lldb", "--batch", "-o", "run", "--"];
      log("无信任宿主模式：两侧宿主经 lldb 启动（无辅助功能信任）；我方须为干跑沙箱构建");
    }
    requirePinnedOfficial(cfg.official);
    M.report.meta = {
      ts: new Date().toISOString(), out: cfg.out, lock: lockState(), official: cfg.official, ours: cfg.ours,
      officialPinned: true,
      officialSha: sha256(cfg.official), oursSha: sha256(cfg.ours),
      officialBytes: fs.statSync(cfg.official).size, oursBytes: fs.statSync(cfg.ours).size, tiers: cfg.tierList, argv: process.argv.slice(2),
      untrusted: !!cfg.untrusted,
    };
    log("会话:", M.report.meta.lock, " 官方", M.report.meta.officialBytes, "B 我方", M.report.meta.oursBytes, "B");
    await M.restartAll();
    if (cfg.untrusted) {
      // 前提自检：两侧宿主必须确实不受信，否则这一轮的标签是假的
      const tr = await Promise.all([M.sides.off.call("probeAccessibility", []), M.sides.our.call("probeAccessibility", [])]);
      if (deser(tr[0].v) !== false || deser(tr[1].v) !== false)
        throw new Error("--untrusted：宿主仍是受信任态 official=" + JSON.stringify(tr[0].v) + " ours=" + JSON.stringify(tr[1].v));
      log("无信任前提自检: probeAccessibility 官方=false 我方=false");
    }
    const curatedSelected = cfg.tierList.includes("A")
      && aCatalog().some((name) => !GENERIC_EXPORTS.includes(name) && !aFilter(cfg, name));
    if (curatedSelected) {
      M.loadSigs();
      for (const name of ["sig-core.json", "sig-input.json", "sig-cgp.json"]) {
        const p = path.join(cfg.sigDir, name);
        if (!M.sigFiles.includes(p)) M.report.fixtureGaps.push({ kind: "missing-signature-file", path: p });
      }
    } else { M.sigs = {}; M.sigFiles = []; }
    log("契约表:", M.sigFiles.map((p) => path.basename(p)).join(",") || "无", "条目", Object.keys(M.sigs).length);
    const [ko, ku] = await Promise.all([M.sides.off.keys(), M.sides.our.keys()]);
    M.report.keys = {
      off: ko, our: ku, sameOrder: JSON.stringify(ko) === JSON.stringify(ku),
      onlyOff: ko.filter((k) => !ku.includes(k)), onlyOur: ku.filter((k) => !ko.includes(k)),
    };
    log("导出面: 官方", ko.length, "我方", ku.length, "注册序", M.report.keys.sameOrder ? "一致" : "不一致");
    // 通用电池不依赖屏幕状态；其余（保守电池取测试靶锚点、R/B/C 层）都需要解锁且在屏
    const needTargets = !cfg.noTargets && (curatedSelected || Object.values(selections).some((tier) => tier.selected.length));
    if (selections.C?.selected.length && !fs.existsSync("/tmp/cua-parity/winq")) throw new Error("缺 /tmp/cua-parity/winq（C 层中立观测工具）");
    let screenOk = !needTargets;
    if (needTargets && (cfg.ignoreLock || cfg.allowLocked)) {
      M.report.fixtureGaps.push({ kind: cfg.allowLocked ? "--allow-locked" : "--ignore-lock" });
      log(cfg.allowLocked ? "锁屏态模式：观测走测试靶文件面，前台不可控（定向/后台用例有效，全局/几何相关用例不可信）" : "警告：--ignore-lock 调试模式，锁屏态下启动测试靶（几何失真，结果不代表真实行为）");
      screenOk = true;
      caffeinate = spawn("caffeinate", ["-di"]);
      caffeinate.on("error", () => {});
      process.on("exit", () => { try { caffeinate.kill("SIGTERM"); } catch {} }); // 任何退出路径都不留断言进程
      targetsRequested = true;
      await M.launchTargets();
      await M.buildCtx();
    } else if (needTargets) {
      // 锁屏门：可轮询等解锁；开跑期间持有 caffeinate -di 断言，防再次休眠转锁
      let st = lockState();
      for (let waited = 0; st === "locked" && cfg.waitUnlock && waited < cfg.waitMin * 60; waited += 10) {
        if (waited % 60 === 0) log("会话锁定中，等待解锁… " + lockState.why);
        await sleep(10000);
        st = lockState();
      }
      if (st === "unlocked") {
        // 刚解锁的几秒用户往往还在操作：再等 5 秒并二次确认仍是解锁态
        await sleep(5000);
        st = lockState();
      }
      // --min-idle：有人正在用机器时不打扰（测试靶窗口会出现在屏幕上，部分用例会短暂激活目标）
      let userBusy = false;
      if (st === "unlocked" && cfg.minIdle > 0) {
        let idle = hidIdleSec();
        for (let waited = 0; !hasIdleEvidence(idle, cfg.minIdle) && waited < cfg.waitMin * 60; waited += 10) {
          if (waited % 60 === 0) log(`机器在用（输入空闲 ${Number.isNaN(idle) ? "?" : idle.toFixed(0)}s < ${cfg.minIdle}s），等待…`);
          await sleep(10000);
          idle = hidIdleSec();
        }
        if (!hasIdleEvidence(idle, cfg.minIdle)) userBusy = true;
        st = lockState();
      }
      if (userBusy) {
        log("BLOCKED: 机器一直在用，依赖屏幕状态的层不跑（--min-idle " + cfg.minIdle + "s 等待超时）");
        M.report.meta.blockedByUser = "min-idle " + cfg.minIdle + "s 等待超时";
      } else if (st === "locked" && !cfg.allowLocked) {
        log("BLOCKED: 会话锁定，依赖屏幕状态的层不跑（" + lockState.why + "）");
        M.report.meta.blockedByLock = lockState.why;
      } else {
        screenOk = true;
        log("会话已解锁（" + lockState.why + "），持有 caffeinate -di 防休眠");
        caffeinate = spawn("caffeinate", ["-di"]);
        caffeinate.on("error", () => {});
        process.on("exit", () => { try { caffeinate.kill("SIGTERM"); } catch {} }); // 任何退出路径都不留断言进程
        M.startIdleWatch(); // 开测试靶之前就开始盯空闲时钟（用户此刻回来操作也要抓到）
        targetsRequested = true;
        await M.launchTargets();
        await M.buildCtx();
      }
    }
    const screenBlock = M.report.meta.blockedByUser ?? M.report.meta.blockedByLock;
    if (cfg.tierList.includes("A")) {
      log("=== A 层：参数电池 ===");
      M.report.tiers.A = screenOk || cfg.aKind === "generic" ? await tierA(M)
        : summarizeBattery(aCatalog().map((name) => {
          const filter = aFilter(cfg, name);
          return filter ? { name, status: "filtered", reasons: [filter] } : { name, status: "blocked", note: screenBlock };
        }));
      if (!screenOk) M.report.tiers.A.note = screenBlock;
    }
    for (const tier of ["R", "B", "C"]) {
      if (!cfg.tierList.includes(tier)) continue;
      const { selected, filtered } = selections[tier];
      if (!selected.length) {
        M.report.tiers[tier] = summarizeCases([], filtered);
        continue;
      }
      log(`=== ${tier} 层 ===`);
      if (screenOk && !cfg.noTargets && tier === "B") await M.cleanupGlobal();
      M.report.tiers[tier] = screenOk ? await runCases(M, tier, selected, filtered)
        : blockedTier(selected, filtered, screenBlock);
    }
  } catch (error) {
    M.report.error = String(error?.message ?? error);
    log("FATAL", error?.stack ?? error);
  } finally {
    M.stopIdleWatch();
    try { if (targetsRequested && M.targetPids().length) await M.cleanupGlobal(); } catch {}
    if (caffeinate) { try { caffeinate.kill("SIGTERM"); } catch {} }
    if (targetsRequested && !cfg.keepTargets) for (const p of M.targetPids()) { try { process.kill(p, "SIGTERM"); } catch {} }
    M.sides.off.kill("done"); M.sides.our.kill("done");
    M.writeReports();
  }
  log("报告:", path.join(cfg.out, "report.md"));
  console.log(M.report.summary.line);
  return M.report.summary;
}

// R/B/C 层执行：首跑 官方→我方，再换序复核；出现差异时看双侧自噪音。
// 观测包装成 typed 树 ["obj",null,[["ret",…],["view",…]]]，使归一化/分类比较/差异路径都可用。
const wrapObs = (o) => ["obj", null, [["ret", o.ret], ["view", o.view ?? ["u"]], ["issues", o.issues]]];
function pixelDiffs(a, b, p = "", out = []) {
  if (!Array.isArray(a) || !Array.isArray(b)) return out;
  if (a[0] === "buf" && b[0] === "buf") {
    const ba = Buffer.from(a[1], "base64"), bb = Buffer.from(b[1], "base64");
    out.push({ path: p, off: { len: ba.length, sha: sha8(ba) }, our: { len: bb.length, sha: sha8(bb) }, pixel: pixelDiff(ba, bb) });
    return out;
  }
  if (a[0] === "arr" && b[0] === "arr") a[1].forEach((x, i) => pixelDiffs(x, b[1][i], `${p}[${i}]`, out));
  if (a[0] === "obj" && b[0] === "obj") {
    const mb = new Map(b[2]);
    for (const [k, v] of a[2]) if (mb.has(k)) pixelDiffs(v, mb.get(k), `${p}.${k}`, out);
  }
  return out;
}
async function runCases(M, tier, cases, filtered) {
  const out = [];
  M.activeTier = tier;
  let completed = false;
  M.snapshotTier = () => summarizeCases(completed ? out : [
    ...out, ...cases.slice(out.length).map((c) => ({ id: c.id, verdict: "skipped", note: "运行中断" })),
  ], filtered, relaunches);
  const shotsDir = path.join(M.cfg.out, "shots");
  let blockedStreak = 0, relaunches = 0, prevId = "";
  try {
    for (const c of cases) {
      let first;
      // 用户在用机器的判据（userActive）：空闲时钟监视器抓到过非本矩阵的输入，或最近 20s 内有 HID 输入且矩阵自己
      // 没有投过合成输入（只看 HIDIdleTime 不行：经官方侧发的 moveTo / 全局注入 / ToPid 投递本身就是 HID 事件，
      // 会把空闲计数清零）。--min-idle 模式下对 R/B/C 每一例都判。
      const gated = M.cfg.minIdle > 0;
      if (gated && userActive(M)) {
        // 用户在场：先收起测试靶（两扇小窗不一直摆在用户屏幕上），再原地等——每 5s 复判，安静满门槛后重开测试靶、
        // 从本例继续，不丢已跑的进度（2026-11-26 之前是只对会激活测试靶的用例立刻跳过并自动停整套，重排后从头再跑）。
        // 等到 --wait-min 上限仍在用才跳过（连续跳过自动停，见下）。
        M.closeTargetsForUser();
        for (let waited = 0; waited < M.cfg.waitMin * 60 && userActive(M); waited += 5) {
          if (waited % 60 === 0) log(`${c.id} 等待：用户在场（${userDiag(M)}）`);
          await sleep(5000);
        }
      }
      if (gated && userActive(M)) {
        // 诊断信息一并落日志：输入空闲秒数、距矩阵自己上一次合成输入的秒数、距上一次非本矩阵输入的秒数
        const diag = userDiag(M);
        out.push({ id: c.id, verdict: "skipped", note: `USER-ACTIVE：用户在用机器，等待超时跳过（${diag}）` });
        log(`${c.id} SKIPPED（用户在用机器：${diag}）`);
        if (++blockedStreak >= 6) {
          for (const rest of cases.slice(cases.indexOf(c) + 1)) out.push({ id: rest.id, verdict: "skipped", note: "USER-ACTIVE：连续跳过自动停" });
          log(`连续 ${blockedStreak} 例因用户在用机器跳过，${tier} 层自动停`);
          break;
        }
        continue;
      }
      try {
        // 靶死亡（被某侧误杀/注入致崩）→ 重启一对靶并重建锚点，最多 3 次。用户在场时收起的靶不算死亡。
        if (!M.cfg.noTargets && !M.targetsAlive()) {
          const forUser = M.targetsClosedForUser;
          M.targetsClosedForUser = false;
          // 上一例是 launch/* 或 terminate/*：用例本身就会把靶关掉，靶不在是预期内的，不占「反复死亡」的次数
          //（2026-11-26 夜 b3-tail：连续四个 launch 用例用完 3 次额度，最后两例 terminate 被误记 BLOCKED）
          const expectedQuit = /\/(launch|terminate)\//.test(prevId);
          if (!forUser && !expectedQuit) relaunches++;
          if (relaunches > 3) throw new Error("BLOCKED: 测试靶反复死亡");
          log(forUser ? `用户已离开：重开测试靶，从 ${c.id} 继续`
            : expectedQuit ? `上一例（${prevId}）关掉了测试靶，重开后跑 ${c.id}`
            : `测试靶已不在（用例 ${c.id} 之前），第 ${relaunches} 次重启`);
          await M.launchTargets();
          await M.buildCtx();
        }
        prevId = c.id;
        first = await M.runOnce(c, ["off", "our"]);
        blockedStreak = 0;
      } catch (e) {
        const note = String(e?.message ?? e).slice(0, 200);
        out.push({ id: c.id, verdict: note.startsWith("BLOCKED:") ? "blocked" : "error", note });
        if (!M.sides.off.alive() || !M.sides.our.alive()) await M.restartAll();
        log(`${c.id} ${out.at(-1).verdict.toUpperCase()} ${note}`);
        // 连续阻塞 = 用户正在使用机器（抢不到前台/会话又锁了）：自动停，不再打扰
        if (/前台|locked/.test(String(e?.message)) && ++blockedStreak >= 6) {
          for (const rest of cases.slice(cases.indexOf(c) + 1)) out.push({ id: rest.id, verdict: "skipped", note: "USER-ACTIVE：连续阻塞自动停" });
          log(`连续 ${blockedStreak} 例阻塞，判定用户正在使用机器，${tier} 层自动停`);
          break;
        }
        continue;
      }
      // o = [槽0 观测, 槽1 观测]；像素差先在原始缓冲上算，再归一化落盘
      const pack = (o, attempt) => {
        const pix = pixelDiffs(wrapObs(o[0]), wrapObs(o[1]));
        let saved = 0;
        for (const d of pix) {
          if (d.pixel.decoded && (d.pixel.dimsDiff || d.pixel.ratio > 0) && saved < 8) {
            saved++;
            // 落盘供肉眼复核：仅差异截图
            fs.mkdirSync(shotsDir, { recursive: true });
            const base = path.join(shotsDir, c.id.replaceAll("/", "__").slice(0, 120) + `-${attempt}-${saved}`);
            const pick = (t) => {
              let x = t;
              for (const seg of d.path.split(".").filter((k) => k)) x = seg.startsWith("[") ? x[1][Number(seg.slice(1, -1))] : new Map(x[2]).get(seg);
              return Buffer.from(x[1], "base64");
            };
            try {
              fs.writeFileSync(base + "-off.png", pick(wrapObs(o[0])));
              fs.writeFileSync(base + "-our.png", pick(wrapObs(o[1])));
              d.savedAs = path.basename(base);
            } catch {}
          }
        }
        const a = wrapObs(o[0]), b = wrapObs(o[1]);
        return {
          pix, offMs: o[0].ms, ourMs: o[1].ms, offResetFallback: !!o[0].resetFallback, ourResetFallback: !!o[1].resetFallback,
          anchorFallbacks: [...new Set(o.flatMap((slot) => slot.anchorFallbacks))],
          off: norm(a, o[0].vars), our: norm(b, o[1].vars),
        };
      };
      const p0 = pack(first, "first");
      const c1 = classifyObs(p0.off, p0.our);
      const timingNote = Math.abs(p0.offMs - p0.ourMs) > 300 && Math.max(p0.offMs, p0.ourMs) > 3 * Math.min(p0.offMs, p0.ourMs) ? `耗时 官方 ${p0.offMs}ms / 我方 ${p0.ourMs}ms` : "";
      const rec = { id: c.id, cls: c1.cls, paths: c1.paths, first: p0, timingNote };
      out.push(rec);
      try {
        await recordReruns(rec, {
          userBack: () => gated && userActive(M),
          selfNoise: c.selfNoise !== false,
          run: async (order, attempt) => {
            const slots = await M.runOnce(c, order);
            return pack(attempt === "swapped" ? slots.reverse() : slots, attempt);
          },
        });
      } catch (error) {
        const note = "复跑阶段：" + String(error?.message ?? error).slice(0, 180);
        Object.assign(rec, interruptCase(rec, note, note.startsWith("复跑阶段：BLOCKED:") ? "blocked" : "error"));
        if (!M.sides.off.alive() || !M.sides.our.alive()) await M.restartAll();
      }
      log(`${c.id} ${rec.verdict} (${rec.cls}/${rec.clsSwapped ?? "未换序"}) ${rec.note ?? timingNote}`);
    }
    completed = true;
    if (!M.cfg.noTargets) await M.cleanupGlobal();
    return M.snapshotTier();
  } finally {
    M.report.tiers[tier] = M.snapshotTier();
    M.snapshotTier = null;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(
    (summary) => { process.exitCode = summary.exitCode; },
    (error) => {
      console.error("FATAL", error?.stack ?? error);
      console.log(matrixSummary({ tiers: {}, error: true }).line);
      process.exitCode = 1;
    },
  );
}
