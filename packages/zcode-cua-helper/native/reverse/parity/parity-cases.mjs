// R/B 层用例。registerCases(M) 把用例登记进矩阵（M.register）。
// 用例形态：{ id, tier, need, run(h, ctx), fresh, reset, observe, quietMs, settleMs }
//   h.raw(method,args)  原始结果 {v|thrown, ms, settled} | {hang} | {crash}
//   h.js(method,args)   解码值（抛错/卡死转 JS 异常，供控制流）
//   h.ev(method,args)   证据形态 ["v",typed,settled] | ["thrown",typed] | ["hang"] | ["crash",…]
//   need：none | bg（诱饵在前台、测试靶在后台）| front（测试靶在前台且光标在其 content 区内）
//         | bgcursor（诱饵在前台、光标预先移到测试靶滚动区中心）
// 安全：所有注入都指向自建受控测试靶；全局注入（*Global / clickAtPoint / drag / scrollAt / moveTo）
//   只在 need=front 下执行，且坐标全部取自测试靶自身锚点；诱饵在前台时任何泄漏到前台的事件
//   都会落进诱饵自己的日志（observe:"both"），不会落进用户的应用。
import { execFileSync } from "node:child_process";
import zlib from "node:zlib";
import { deser } from "./parity-typed.mjs";

const BUNDLE = "com.cua.paritytarget";
const LABELS = ["e2e-text", "e2e-btn", "e2e-check", "e2e-reset", "e2e-scroll", "e2e-hover", "e2e-log", "e2e-keylog", "e2e-state"];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const finderPid = () => {
  try {
    return Number(execFileSync("pgrep", ["-x", "Finder"], { encoding: "utf8" }).trim().split("\n")[0]) || 0;
  } catch {
    return 0;
  }
};
// 最小 PNG 生成（inspectPngContent 夹具）
function png(w, h, color, fill) {
  const ch = { 0: 1, 2: 3, 4: 2, 6: 4 }[color];
  const raw = Buffer.alloc((w * ch + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(fill, y * (w * ch + 1) + 1 + x * ch);
  const crcT = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcT[n] = c >>> 0;
  }
  const crc = (b) => {
    let c = 0xffffffff;
    for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = color;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

export function registerCases(M) {
  const C = () => M.ctx;
  const reg = (c) => M.register(c);
  const ev = (h, m, a = [], o) => h.ev(m, a, o);
  const P = () => C().pid, W = () => C().wid, DP = () => C().decoyPid, DW = () => C().decoyWid;
  const pt = (label, fx = 0.5, fy = 0.5) => C().pt(label, fx, fy);
  const cont = (fx = 0.5, fy = 0.5) => C().pt("content", fx, fy);
  // 坐标语义有歧义的函数（*ToWindow 家族等）一律用 safe()：夹进窗口自身的范围
  const sp = (label, fx, fy) => C().safe(C().pt(label, fx, fy));

  // ======================= R 层：测试靶真实读链 =======================
  const R = (id, run, extra = {}) => reg({ id: "R/" + id, tier: "R", fresh: true, reset: false, quiet: false, settleMs: 120, observe: false, run, ...extra });

  // —— captureApp 家族（整棵树 + 截图缓冲，缓冲做 sha/尺寸/像素级比较）——
  R("captureApp/pid+wid", (h) => ev(h, "captureApp", [P(), W()]));
  R("captureApp/pid", (h) => ev(h, "captureApp", [P()]));
  R("captureApp/pid+null+null", (h) => ev(h, "captureApp", [P(), null, null]));
  R("captureApp/pid+wid+{}", (h) => ev(h, "captureApp", [P(), W(), {}]));
  R("captureApp/decoy", (h) => ev(h, "captureApp", [DP(), DW()]));
  R("captureApp/pid+wrongWid", (h) => ev(h, "captureApp", [P(), 999999999]));
  R("captureApp/pid+decoyWid", (h) => ev(h, "captureApp", [P(), DW()]));
  R("captureAppAsync/pid+wid", (h) => ev(h, "captureAppAsync", [P(), W()], { asyncCapMs: 4000 }));
  R("captureAppAsync/pid", (h) => ev(h, "captureAppAsync", [P()], { asyncCapMs: 4000 }));
  R("captureAppDiagnostic/pid+wid", (h) => ev(h, "captureAppDiagnostic", [P(), W()]));
  R("captureAppDiagnostic/pid", (h) => ev(h, "captureAppDiagnostic", [P()]));
  R("captureAppDiagnostic/deadPid", (h) => ev(h, "captureAppDiagnostic", [999999999]));

  // —— 单窗口截图 / 图标（像素级）——
  R("captureWindowImage/wid", (h) => ev(h, "captureWindowImage", [W()]));
  R("captureWindowImage/wid+{}", (h) => ev(h, "captureWindowImage", [W(), {}]));
  R("captureWindowImage/decoyWid", (h) => ev(h, "captureWindowImage", [DW()]));
  R("captureWindowImageVerified/wid", (h) => ev(h, "captureWindowImageVerified", [W()]));
  R("captureWindowImageVerified/wid+{}", (h) => ev(h, "captureWindowImageVerified", [W(), {}]));
  R("captureWindowImageVerifiedAsync/wid", (h) => ev(h, "captureWindowImageVerifiedAsync", [W()], { asyncCapMs: 4000 }));
  R("applicationIconPngAsync/target", (h) => ev(h, "applicationIconPngAsync", [P()], { asyncCapMs: 4000 }));
  R("applicationIconPngAsync/decoy", (h) => ev(h, "applicationIconPngAsync", [DP()], { asyncCapMs: 4000 }));

  // —— 枚举 ——
  R("listWindows/pid", (h) => ev(h, "listWindows", [P()]));
  R("listWindows/decoyPid", (h) => ev(h, "listWindows", [DP()]));
  R("listWindows/deadPid", (h) => ev(h, "listWindows", [999999999]));
  R("listWindows/all", (h) => ev(h, "listWindows", []), { selfNoise: false });
  R("listApplications", (h) => ev(h, "listApplications", []), { selfNoise: false });
  R("applicationInfo/pid", (h) => ev(h, "applicationInfo", [P()]));
  R("applicationInfo/decoyPid", (h) => ev(h, "applicationInfo", [DP()]));
  R("applicationInfo/deadPid", (h) => ev(h, "applicationInfo", [999999999]));
  R("displays", (h) => ev(h, "displays", []));
  R("screenCaptureProbeWindows", (h) => ev(h, "screenCaptureProbeWindows", []), { selfNoise: false });
  R("cursorPoint/shape", async (h) => {
    const v = deser((await h.raw("cursorPoint")).v);
    return { isObj: !!v && typeof v === "object", keys: v ? Object.keys(v).sort() : null, types: v ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, typeof x])) : null };
  });
  R("screenCaptureStatus", (h) => ev(h, "screenCaptureStatus", []));
  R("probeAccessibilityStatus", (h) => ev(h, "probeAccessibilityStatus", []));
  R("probeAccessibility", (h) => ev(h, "probeAccessibility", []));
  R("isTrusted", (h) => ev(h, "isTrusted", []));

  // —— AX 元素读（每侧用自己 captureApp 得到的 ref；ref 形态只比前缀格式）——
  for (const label of LABELS) {
    R(`readElement/${label}`, async (h) => {
      const ref = await C().ref(h.tag, label);
      return { refShape: String(ref).replace(/\d+/g, "N"), el: await ev(h, "readElement", [ref]) };
    });
  }
  for (const label of ["e2e-text", "e2e-btn", "e2e-scroll", "e2e-log"]) {
    R(`getWindowId/${label}`, async (h) => ev(h, "getWindowId", [await C().ref(h.tag, label)]));
  }
  R("readElement/unknownRef", (h) => ev(h, "readElement", ["axh-999999"]));
  R("getWindowId/noargs", (h) => ev(h, "getWindowId", []));

  // —— 命中测试 ——
  for (const label of ["e2e-text", "e2e-btn", "e2e-check", "e2e-reset", "e2e-scroll", "content"]) {
    R(`elementAtPoint/${label}`, (h) => { const p = pt(label); return ev(h, "elementAtPoint", [p.x, p.y]); });
  }
  R("elementAtPoint/titlebar", (h) => { const [x, y] = C().window; return ev(h, "elementAtPoint", [x + 300, y + 14]); });
  R("elementAtPoint/decoy-content", (h) => ev(h, "elementAtPoint", [C().decoyWindow[0] + 300, C().decoyWindow[1] + 200]));
  R("elementAtPoint/offscreen", (h) => ev(h, "elementAtPoint", [-5000, -5000]));
  R("policyIdentityAtPoint/subject-content", (h) => { const p = pt("content"); return ev(h, "policyIdentityAtPoint", [p.x, p.y]); });
  R("policyIdentityAtPoint/subject-btn", (h) => { const p = pt("e2e-btn"); return ev(h, "policyIdentityAtPoint", [p.x, p.y]); });
  R("policyIdentityAtPoint/decoy-content", (h) => ev(h, "policyIdentityAtPoint", [C().decoyWindow[0] + 300, C().decoyWindow[1] + 200]));

  R("finder/captureApp", (h) => ev(h, "captureApp", [finderPid()]));
  R("finder/listWindows", (h) => ev(h, "listWindows", [finderPid()]));
  R("finder/applicationInfo", (h) => ev(h, "applicationInfo", [finderPid()]));

  // —— 权限 / 身份 ——
  R("readTccDbGranted/ScreenCapture+target", (h) => ev(h, "readTccDbGranted", ["kTCCServiceScreenCapture", BUNDLE]));
  R("readTccDbGranted/Accessibility+target", (h) => ev(h, "readTccDbGranted", ["kTCCServiceAccessibility", BUNDLE]));
  R("readTccDbGranted/noargs", (h) => ev(h, "readTccDbGranted", []));
  R("parentProcessPid", (h) => ev(h, "parentProcessPid", []));
  R("responsibleProcessPid/self", (h) => ev(h, "responsibleProcessPid", [h.pid]));
  R("responsibleProcessPid/target", (h) => ev(h, "responsibleProcessPid", [P()]));
  R("peerCodeSigningSummary/self", (h) => ev(h, "peerCodeSigningSummary", [h.pid]));
  R("peerCodeSigningSummary/target", (h) => ev(h, "peerCodeSigningSummary", [P()]));
  for (const [name, req] of [["identifier", `identifier "${BUNDLE}"`], ["anchor-apple", "anchor apple generic"], ["garbage", "x"], ["empty", ""]]) {
    R(`verifyProcessCodeSignature/${name}`, (h) => ev(h, "verifyProcessCodeSignature", [P(), req]));
  }
  R("verifyProcessCodeSignatureWithAuditToken/garbageBuf", (h) => ev(h, "verifyProcessCodeSignatureWithAuditToken", [Buffer.from("abc"), "anchor apple generic"]));
  R("verifyProcessCodeSignatureWithAuditToken/selfPidNumber", (h) => ev(h, "verifyProcessCodeSignatureWithAuditToken", [h.pid, "anchor apple generic"]));
  // 真实 audit token：经本侧 getPeerCredentials 取不到（需要 socket fd），见 Tier R2
  // —— 捕获纪元链 ——
  R("captureEpoch/chain", async (h) => {
    const s = await h.raw("captureApp", [P(), W()]);
    const epoch = deser(s.v)?.capture_epoch;
    return {
      epoch, ack: await ev(h, "ackCaptureEpoch", [P(), epoch]),
      ackAgain: await ev(h, "ackCaptureEpoch", [P(), epoch]),
      ackOther: await ev(h, "ackCaptureEpoch", [P(), epoch + 1]),
      ackDead: await ev(h, "ackCaptureEpoch", [999999999, 1]),
      release: await ev(h, "releaseCaptureEpoch", [P(), epoch]),
      ackAfterRelease: await ev(h, "ackCaptureEpoch", [P(), epoch]),
      releaseAgain: await ev(h, "releaseCaptureEpoch", [P(), epoch]),
    };
  });
  R("ackCaptureEpoch/noPriorCapture", (h) => ev(h, "ackCaptureEpoch", [P(), 1]));
  R("releaseCaptureEpoch/noPriorCapture", (h) => ev(h, "releaseCaptureEpoch", [P(), 1]));

  // —— 状态机（只读/禁用态）——
  R("activationGuard/sequence", async (h) => ({
    s0: await ev(h, "isFocusStealPrevented"),
    prevent: await ev(h, "preventActivation"),
    s1: await ev(h, "isFocusStealPrevented"),
    actGated: await ev(h, "activateWindow", [P(), BUNDLE, W()]),
    actAppGated: await ev(h, "activateApplication", [DP()]),
    reenable: await ev(h, "reenableActivation"),
    s2: await ev(h, "isFocusStealPrevented"),
  }));
  R("ghostState/initial", (h) => ev(h, "ghostState", []));
  R("ghostGeometrySelftest", (h) => ev(h, "ghostGeometrySelftest", []));
  R("ghostMotionSelftest", (h) => ev(h, "ghostMotionSelftest", []));
  R("ghostPaletteSelftest", (h) => ev(h, "ghostPaletteSelftest", []));
  R("pipState/initial", async (h) => ({
    running: await ev(h, "pipIsRunning", []), dismissed: await ev(h, "pipIsDismissed", []),
    ready: await ev(h, "pipIsInteractionReady", []), stack: await ev(h, "pipStackCount", []), lead: await ev(h, "pipGetLeadTarget", []),
  }));
  R("cancelPendingInputHolds/idle", (h) => ev(h, "cancelPendingInputHolds", []));
  R("cancelInputHoldsForSession/idle", (h) => ev(h, "cancelInputHoldsForSession", ["parity-s1"]));
  R("cancelInputHoldsForSession/empty", (h) => ev(h, "cancelInputHoldsForSession", [""]));
  R("cancelInputHoldsForSession/twice", async (h) => ({
    a: await ev(h, "cancelInputHoldsForSession", ["parity-s1"]), b: await ev(h, "cancelInputHoldsForSession", ["parity-s1"]),
    other: await ev(h, "cancelInputHoldsForSession", ["parity-s2"]),
  }));

  // —— PNG 检视夹具 ——
  const FIX = {
    rgba8: png(8, 8, 6, [10, 20, 30, 255]), rgb3x5: png(3, 5, 2, [200, 100, 50]), gray4x4: png(4, 4, 0, [77]),
    truncated: png(8, 8, 6, [10, 20, 30, 255]).subarray(0, 40), jpegMagic: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]),
    empty: Buffer.alloc(0), text: Buffer.from("not a png"),
  };
  for (const [name, buf] of Object.entries(FIX)) R(`inspectPngContent/${name}`, (h) => ev(h, "inspectPngContent", [buf]));

  // —— 全系统扫描：对每个在屏应用做 captureApp / listWindows（找出 AX 遍历/过滤面的差异；自噪音关）——
  R("sweep/apps", async (h) => {
    const apps = deser((await h.raw("listApplications", [], { stallMs: 8000 })).v) ?? [];
    const out = {};
    for (const a of apps.slice(0, 40)) {
      if (!a?.pid || a.pid === h.pid) continue;
      const wins = deser((await h.raw("listWindows", [a.pid], { stallMs: 8000 })).v);
      if (!Array.isArray(wins) || !wins.length) continue;
      const snap = await h.raw("captureApp", [a.pid], { stallMs: 8000 });
      const tree = deser(snap.v);
      // 只取结构骨架（role/子数/深度），不落 value/title 等用户内容
      const skel = (e, d = 0) => e ? { r: e.role, n: (e.children ?? []).length, d, c: d < 5 ? (e.children ?? []).slice(0, 12).map((x) => skel(x, d + 1)) : undefined } : null;
      out[a.bundle_id ?? a.name ?? String(a.pid)] = {
        wins: wins.length, n: tree?.elements?.length ?? null,
        skel: (tree?.elements ?? []).slice(0, 6).map((x) => skel(x)),
      };
    }
    return out;
  }, { selfNoise: false, timeoutMs: 60000, stallMs: 9000 });

  // —— 对端凭据与 audit token 的真实路径（本宿主内一对已连接 unix socket；对端=本进程）——
  // 返回值里 pid / audit token 字节每进程各不相同：只输出归一化事实（pid 是否等于自身、
  // token 长度与 pidval 结构、各校验的布尔结果、摘要里与本进程/靶 pid 相关的字段形态）。
  // （JSON.stringify 的 replacer 晚于 Buffer.toJSON 生效，故用递归克隆归一）
  const scrub = (v, pids) => {
    if (typeof v === "number") return pids.includes(v) ? "<pid>" : v;
    if (typeof v === "bigint") return String(v);
    if (typeof v === "string") return pids.reduce((r, p) => r.split(String(p)).join("<pid>"), v);
    if (v && (ArrayBuffer.isView(v) || Buffer.isBuffer(v))) return { __bytes: v.byteLength };
    if (Array.isArray(v)) return v.map((x) => scrub(x, pids));
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, scrub(x, pids)]));
    return v;
  };
  for (const which of ["client", "server"]) {
    R(`peer/getPeerCredentials/${which}`, async (h) => {
      const sp = await h.socketPair();
      if (!sp?.ok || sp[which + "Fd"] < 0) return { __caseError: "socketpair 不可得 " + JSON.stringify(sp) };
      const creds = await h.js("getPeerCredentials", [sp[which + "Fd"]]);
      const token = creds?.auditToken;
      const u32 = token && token.length >= 4 ? { le: token[0] | (token[1] << 8) | (token[2] << 16) | (token[3] << 24), be: (token[0] << 24) | (token[1] << 16) | (token[2] << 8) | token[3] } : null;
      const out = {
        credsShape: scrub(creds, [h.pid]), 
        pidIsSelf: creds?.pid === h.pid, uidIsNumber: typeof creds?.uid === "number",
        tokenCtor: token?.constructor?.name ?? null, tokenLen: token?.length ?? null,
        tokenPidvalIsSelf: u32 ? (u32.le === h.pid || u32.be === h.pid) : null,
      };
      if (token?.length) {
        out.verifyAnchor = scrub(await h.js("verifyProcessCodeSignatureWithAuditToken", [Buffer.from(token), "anchor apple generic"]).catch((e) => ({ __thrown: e.message })), [h.pid]);
        out.verifyIdentifier = scrub(await h.js("verifyProcessCodeSignatureWithAuditToken", [Buffer.from(token), 'identifier "com.cua.paritytarget"']).catch((e) => ({ __thrown: e.message })), [h.pid]);
        out.verifyGarbage = scrub(await h.js("verifyProcessCodeSignatureWithAuditToken", [Buffer.from(token), "x"]).catch((e) => ({ __thrown: e.message })), [h.pid]);
        out.verifyEmptyReq = scrub(await h.js("verifyProcessCodeSignatureWithAuditToken", [Buffer.from(token), ""]).catch((e) => ({ __thrown: e.message })), [h.pid]);
        out.summary = scrub(await h.js("peerCodeSigningSummary", [Buffer.from(token)]).catch((e) => ({ __thrown: e.message })), [h.pid]);
        out.verifyWrongType = scrub(await h.js("verifyProcessCodeSignatureWithAuditToken", [token, "anchor apple generic"]).catch((e) => ({ __thrown: e.message })), [h.pid]);
        out.verifyShortToken = scrub(await h.js("verifyProcessCodeSignatureWithAuditToken", [Buffer.from(token.subarray(0, 7)), "anchor apple generic"]).catch((e) => ({ __thrown: e.message })), [h.pid]);
      }
      out.deadFd = scrub(await h.js("getPeerCredentials", [sp[which + "Fd"] + 400]).catch((e) => ({ __thrown: e.message })), [h.pid]);
      out.closedType = scrub(await h.js("getPeerCredentials", [String(sp[which + "Fd"])]).catch((e) => ({ __thrown: e.message })), [h.pid]);
      return out;
    });
  }
  R("peer/verify-self-by-pid", async (h) => {
    const call = (args) => h.js("verifyProcessCodeSignature", args).then((v) => ({ v }), (e) => ({ __thrown: e.message }));
    return {
      anchor: await call([h.pid, "anchor apple generic"]),
      identifier: await call([h.pid, 'identifier "com.cua.paritytarget"']),
      garbage: await call([h.pid, "x"]), empty: await call([h.pid, ""]), noReq: await call([h.pid]),
      
    };
  });
  R("peer/summary-self", async (h) => scrub(await h.js("peerCodeSigningSummary", [h.pid]).catch((e) => ({ __thrown: e.message })), [h.pid]));

  // ======================= B 层：受控注入 =======================
  const Bq = (id, run, extra = {}) => reg({ id: "B/" + id, tier: "B", fresh: true, need: "bg", observe: "both", run, ...extra });
  const Fr = (id, run, extra = {}) => reg({ id: "B/" + id, tier: "B", fresh: true, need: "front", observe: "both", run, ...extra });
  const Bc = (id, run, extra = {}) => reg({ id: "B/" + id, tier: "B", fresh: true, need: "bgcursor", observe: "both", run, ...extra });

  // —— 键盘 ——
  // 不含 cmd+c/cmd+v/cmd+x（会读写用户剪贴板）、不含 f5（可能触发系统听写）、不含 cmd+tab/cmd+space 等系统级快捷键
  const CHORDS = ["a", "A", "shift+a", "cmd+a", "ctrl+a", "alt+a", "cmd+shift+a", "return", "tab", "escape", "delete", "forwarddelete",
    "home", "end", "pageup", "pagedown", "left", "right", "up", "down", "space", "cmd+left", "alt+left", "cmd+right"];
  for (const c of CHORDS) {
    Bq(`pressKeyToPid/${c}`, (h) => ev(h, "pressKeyToPid", [P(), c]));
    Bq(`pressKeyToPidVerified/${c}`, (h) => ev(h, "pressKeyToPidVerified", [P(), BUNDLE, c]));
    Fr(`pressKeyGlobal/${c}`, (h) => ev(h, "pressKeyGlobal", [c]));
  }
  Bq("pressKeyToPidVerified/wrongBundle", (h) => ev(h, "pressKeyToPidVerified", [P(), "com.other.bundle", "a"]));
  Bq("pressKeyToPidVerified/decoyBundlePidMismatch", (h) => ev(h, "pressKeyToPidVerified", [DP(), BUNDLE, "a"]));
  const TEXTS = ["hello", "你好", "a b", "line1\nline2", "tab\there", "emoji 😀", "  ", "abcabc", "'quote\"d", "\\back"];
  for (const t of TEXTS) {
    const tag = t.replace(/[^\w\u4e00-\u9fff]+/g, "_").slice(0, 14) || "x";
    Bq(`typeTextToPid/${tag}`, (h) => ev(h, "typeTextToPid", [P(), t]));
    Bq(`typeTextToPidVerified/${tag}`, (h) => ev(h, "typeTextToPidVerified", [P(), BUNDLE, t]));
    Fr(`typeTextGlobal/${tag}`, (h) => ev(h, "typeTextGlobal", [t]));
  }
  // shift 字符的键码路径（[批次25 typepace25b]）：官方 typeTextToPid 闭包对 shift 字符发真实 Shift(56) down/up
  // 包住字符，之后多睡 6ms；测试靶原始事件日志（e2e-rawlog）里能看到 flags kc56 的事件对与逐字符节拍。
  for (const [name, t] of [["shift_A", "A"], ["shift_eq_dash_plus", "=-+"], ["shift_quote_d", "'quote\"d"]]) {
    Bq(`typeTextToPid/${name}`, (h) => ev(h, "typeTextToPid", [P(), t]));
    Bq(`typeTextToPidVerified/${name}`, (h) => ev(h, "typeTextToPidVerified", [P(), BUNDLE, t]));
  }
  // 键码字符位图 0x2000ac2000002400 = {\n,\r,%,'*','+','-','/','='} 加数字 0–9；US 布局下其中真正带 shift 的只有
  // % 和 *（+ 解析到小键盘加号 kc69、带 fn 标志）。这两例才走到官方发 Shift(56) 键事件 + 6ms 的分支。
  for (const [name, t] of [["shift_pct_star", "%*"], ["shift_mixed", "a%b*c"]]) {
    Bq(`typeTextToPid/${name}`, (h) => ev(h, "typeTextToPid", [P(), t]));
    Bq(`typeTextToPidVerified/${name}`, (h) => ev(h, "typeTextToPidVerified", [P(), BUNDLE, t]));
  }
  Bq("typeTextToPidVerified/wrongBundle", (h) => ev(h, "typeTextToPidVerified", [P(), "com.other.bundle", "a"]));
  // 时长单位（2026-11-24 勘误）：ToPid 长按是「秒」——消费方 nodeAutomationAdapter.ts:806 传
  // duration3（holdKeyGlobal 同文件传 duration3*1e3），上限 30；全局长按是「毫秒」。
  // 旧用例对 ToPid 也用毫秒式数值（40/120/200…），全部超过 30 秒上限被两侧一致拒绝，
  // 真实长按路径（dur=0 除外）从未被测到。
  const tagS = (d) => String(d).replace(".", "p");
  const HOLDS_PID = [["a", 0], ["a", 0.04], ["shift", 0.12], ["return", 0.2], ["cmd", 0.15], ["a", 0.4], ["shift+a", 0.1], ["a", 1.5], ["a", 30.0001], ["a", -1]];
  for (const [c, d] of HOLDS_PID) {
    Bq(`holdKeyToPid/${c}/${tagS(d)}`, (h) => ev(h, "holdKeyToPid", [P(), c, d]), { timeoutMs: 20000 });
    Bq(`holdKeyToPidVerified/${c}/${tagS(d)}`, (h) => ev(h, "holdKeyToPidVerified", [P(), BUNDLE, c, d, "parity-s1"]), { timeoutMs: 20000 });
  }
  const HOLDS = [["a", 0], ["a", 40], ["shift", 120], ["return", 200], ["cmd", 150], ["a", 400]];
  for (const [c, d] of HOLDS) {
    Fr(`holdKeyGlobal/${c}/${d}`, (h) => ev(h, "holdKeyGlobal", [c, d, "parity-s1"]));
    Fr(`holdKeyGlobalAsync/${c}/${d}`, (h) => ev(h, "holdKeyGlobalAsync", [c, d, "parity-s1"], { asyncCapMs: 4000 }), { timeoutMs: 8000 });
  }
  // 和弦长按与并发（[批次25 holdasync25]）：官方同步/异步共用 HoldKeyChordGlobal——修饰键之间无逐键 pacing、
  // 全序列收尾 20ms、异步时长在 worker 按下之后才起算；并发序列由 InputWorker::Execute 的共用闸 try_lock 拒。
  for (const [fn, tag] of [["holdKeyGlobal", "holdKeyGlobal"], ["holdKeyGlobalAsync", "holdKeyGlobalAsync"]]) {
    Fr(`${tag}/cmd+shift/150`, (h) => ev(h, fn, ["cmd+shift", 150, "parity-s1"], { asyncCapMs: 4000 }), { timeoutMs: 8000 });
    Fr(`${tag}/cmd+a/150`, (h) => ev(h, fn, ["cmd+a", 150, "parity-s1"], { asyncCapMs: 4000 }), { timeoutMs: 8000 });
  }
  Fr("holdKeyGlobalAsync/overlap", async (h) => {
    // 异步 hold 在途（300ms）：+60ms 再起一个异步 hold、再过 40ms 起一个同步 hold——两者都应落定 false，
    // 事件日志里只有第一对 down/up（b、c 两个键不得出现）
    const p = h.raw("holdKeyGlobalAsync", ["a", 300, "parity-s1"], { asyncCapMs: 4500, stallMs: 6000 });
    await sleep(60);
    const p2 = h.raw("holdKeyGlobalAsync", ["b", 100, "parity-s1"], { asyncCapMs: 4500, stallMs: 6000 });
    await sleep(40);
    const sync = await ev(h, "holdKeyGlobal", ["c", 50, "parity-s1"]);
    return { first: h.evOf(await p), second: h.evOf(await p2), sync };
  }, { timeoutMs: 9000 });
  // 中途取消：异步 hold 起 1.5s，120ms 后取消，观测抬起时刻（dt）
  Fr("holdKeyGlobalAsync/cancel-midway", async (h) => {
    const p = h.raw("holdKeyGlobalAsync", ["a", 1500, "parity-s1"], { asyncCapMs: 4500, stallMs: 6000 });
    await sleep(120);
    const cancel = await ev(h, "cancelInputHoldsForSession", ["parity-s1"]);
    return { cancel, hold: h.evOf(await p) };
  }, { timeoutMs: 9000 });
  Fr("holdKeyGlobalAsync/cancelPendingHolds", async (h) => {
    const p = h.raw("holdKeyGlobalAsync", ["a", 1500, "parity-s1"], { asyncCapMs: 4500, stallMs: 6000 });
    await sleep(120);
    const cancel = await ev(h, "cancelPendingInputHolds", []);
    const cancel2 = await ev(h, "cancelPendingInputHolds", []);
    return { cancel, cancel2, hold: h.evOf(await p) };
  }, { timeoutMs: 9000 });
  // 真实签名：keyDownGlobal(key) / keyUpGlobal(key)——键名字符串（非修饰键数组）
  for (const k of ["shift", "cmd", "alt", "ctrl", "fn", "capslock", "a", "return", "cmd+shift", "", "hyper", "SHIFT"]) {
    Fr(`keyDownUpGlobal/${tagS(k) || "empty"}`, async (h) => ({ down: await ev(h, "keyDownGlobal", [k]), up: await ev(h, "keyUpGlobal", [k]) }));
  }
  Fr("keyDownUpGlobal/up-without-down", async (h) => ({ up: await ev(h, "keyUpGlobal", ["shift"]), down: await ev(h, "keyDownGlobal", ["shift"]), up2: await ev(h, "keyUpGlobal", ["shift"]) }));
  Fr("keyDownUpGlobal/mismatch", async (h) => ({ down: await ev(h, "keyDownGlobal", ["shift"]), up: await ev(h, "keyUpGlobal", ["cmd"]), up2: await ev(h, "keyUpGlobal", ["shift"]) }));
  Fr("keyDownUpGlobal/no-arg", async (h) => ({ down: await ev(h, "keyDownGlobal", []), up: await ev(h, "keyUpGlobal", []) }));
  Fr("keyDownUpGlobal/array-arg", async (h) => ({ down: await ev(h, "keyDownGlobal", [["shift"]]), up: await ev(h, "keyUpGlobal", [["shift"]]) }));
  Fr("keyDownUpGlobal/cmd+press+up", async (h) => ({
    down: await ev(h, "keyDownGlobal", ["cmd"]), press: await ev(h, "pressKeyGlobal", ["a"]), up: await ev(h, "keyUpGlobal", ["cmd"]),
  }));
  Fr("keyDownUpGlobal/shift+type+up", async (h) => ({
    down: await ev(h, "keyDownGlobal", ["shift"]), type: await ev(h, "typeTextGlobal", ["ab"]), up: await ev(h, "keyUpGlobal", ["shift"]),
  }));

  // —— 鼠标 / AX 动作（AX 动作每侧用自己的 ref）——
  const withRef = (label, fn) => async (h) => fn(h, await C().ref(h.tag, label));
  Bq("performAction/btn-AXPress", withRef("e2e-btn", (h, ref) => ev(h, "performAction", [ref, "AXPress"])));
  Bq("performAction/btn-AXPress-twice", withRef("e2e-btn", async (h, ref) => ({ a: await ev(h, "performAction", [ref, "AXPress"]), b: await ev(h, "performAction", [ref, "AXPress"]) })));
  Bq("performAction/btn-AXShowMenu", withRef("e2e-btn", (h, ref) => ev(h, "performAction", [ref, "AXShowMenu"])));
  Bq("performAction/btn-unknownAction", withRef("e2e-btn", (h, ref) => ev(h, "performAction", [ref, "AXNoSuchAction"])));
  Bq("performAction/btn-emptyAction", withRef("e2e-btn", (h, ref) => ev(h, "performAction", [ref, ""])));
  Bq("performAction/btn-front", withRef("e2e-btn", (h, ref) => ev(h, "performAction", [ref, "AXPress"])), { need: "front" });
  Bq("performAction/badRef", (h) => ev(h, "performAction", ["axh-999999", "AXPress"]));
  Bq("setValue/text", withRef("e2e-text", (h, ref) => ev(h, "setValue", [ref, "parity"])));
  Bq("setValue/text-empty", withRef("e2e-text", (h, ref) => ev(h, "setValue", [ref, ""])));
  Bq("setValue/text-unicode", withRef("e2e-text", (h, ref) => ev(h, "setValue", [ref, "你好😀\n"])));
  Bq("setValue/btn", withRef("e2e-btn", (h, ref) => ev(h, "setValue", [ref, "1"])));
  Bq("selectText/1-3", withRef("e2e-text", async (h, ref) => ({ set: await ev(h, "setValue", [ref, "hello world"]), sel: await ev(h, "selectText", [ref, 1, 3]) })));
  Bq("selectText/out-of-range", withRef("e2e-text", async (h, ref) => ({ set: await ev(h, "setValue", [ref, "abc"]), sel: await ev(h, "selectText", [ref, -5, 100]) })));
  Bq("setFocused/scroll-doc", withRef("e2e-scroll", (h, ref) => ev(h, "setFocused", [ref])));
  Bq("setFocused/btn", withRef("e2e-btn", (h, ref) => ev(h, "setFocused", [ref])));
  Bq("setFocused/text+type", withRef("e2e-text", async (h, ref) => ({ focus: await ev(h, "setFocused", [ref]), type: await ev(h, "typeTextToPid", [P(), "abc"]) })));
  Bq("setFocused/badRef", (h) => ev(h, "setFocused", ["axh-999999"]));

  // ══════════════════════════════════════════════════════════════════════════
  // 以下全部按「生成物源码里的真实签名」书写（接口声明 d.ts 与早期用例的形态是错的：
  // 那些用例双侧都在抛同一个 TypeError——"一致"但没测到真实路径）。
  //   clickAtPoint(x, y, button, clicks, mods?)        clickElementAtPoint(x, y, clicks?, wantShot?, format?, expectedOwnerPid?)
  //   scrollAt(x, y, delta, direction)                 scrollToPid(pid, x, y, delta, direction)
  //   drag(fx, fy, tx, ty, button, mods?)              dragAsync / dragToPid(pid, fx, fy, tx, ty, button, mods?) 同形
  //   后台窗口输入 Async 族：先过 ParseWindowTarget(pid, bundleId, windowId, [x,y,w,h])，再接各 op 实参
  //   *ToWindow 同步族（clickToWindow/dragToWindow/scrollToWindow/moveToWindow/begin|endBackgroundWindowInput…）是恒 false 的 legacy 拒绝
  // ══════════════════════════════════════════════════════════════════════════
  const btn = () => pt("e2e-btn"), chk = () => pt("e2e-check"), sv = () => pt("e2e-scroll");

  // —— 点击 ——
  for (const b of ["left", "middle"]) Fr(`clickAtPoint/${b}-content`, (h) => { const p = cont(); return ev(h, "clickAtPoint", [p.x, p.y, b, 1]); });
  Fr("clickAtPoint/left-btn", (h) => { const p = btn(); return ev(h, "clickAtPoint", [p.x, p.y, "left", 1]); });
  Fr("clickAtPoint/left-check", (h) => { const p = chk(); return ev(h, "clickAtPoint", [p.x, p.y, "left", 1]); });
  Fr("clickAtPoint/double-btn", (h) => { const p = btn(); return ev(h, "clickAtPoint", [p.x, p.y, "left", 2]); });
  Fr("clickAtPoint/triple-btn", (h) => { const p = btn(); return ev(h, "clickAtPoint", [p.x, p.y, "left", 3]); });
  Fr("clickAtPoint/double-text", (h) => { const p = pt("e2e-text"); return ev(h, "clickAtPoint", [p.x, p.y, "left", 2]); });
  Fr("clickAtPoint/left-shift", (h) => { const p = cont(); return ev(h, "clickAtPoint", [p.x, p.y, "left", 1, "shift"]); });
  Fr("clickAtPoint/left-cmd", (h) => { const p = cont(); return ev(h, "clickAtPoint", [p.x, p.y, "left", 1, "cmd"]); });
  Fr("clickAtPoint/left-cmd+shift", (h) => { const p = cont(); return ev(h, "clickAtPoint", [p.x, p.y, "left", 1, "cmd+shift"]); });
  Fr("clickAtPoint/left-alt", (h) => { const p = cont(); return ev(h, "clickAtPoint", [p.x, p.y, "left", 1, "alt"]); });
  Fr("clickAtPoint/left-ctrl", (h) => { const p = cont(); return ev(h, "clickAtPoint", [p.x, p.y, "left", 1, "ctrl"]); });
  Fr("clickAtPoint/btn-cmd-click", (h) => { const p = btn(); return ev(h, "clickAtPoint", [p.x, p.y, "left", 1, "cmd"]); });
  Fr("clickAtPoint/uppercase-button", (h) => { const p = cont(); return ev(h, "clickAtPoint", [p.x, p.y, "LEFT", 1]); });
  Fr("clickAtPoint/clicks-0", (h) => { const p = cont(); return ev(h, "clickAtPoint", [p.x, p.y, "left", 0]); });
  Fr("clickAtPoint/clicks-4", (h) => { const p = cont(); return ev(h, "clickAtPoint", [p.x, p.y, "left", 4]); });
  Fr("clickAtPoint/clicks-2.7", (h) => { const p = cont(); return ev(h, "clickAtPoint", [p.x, p.y, "left", 2.7]); });
  Fr("clickAtPoint/unknown-mod", (h) => { const p = cont(); return ev(h, "clickAtPoint", [p.x, p.y, "left", 1, "hyper"]); });
  Fr("clickAtPoint/negative-coord", (h) => ev(h, "clickAtPoint", [-5000, -5000, "left", 1]));
  Fr("clickAtPoint/frac-coord", (h) => { const p = cont(); return ev(h, "clickAtPoint", [p.x + 0.5, p.y + 0.25, "left", 1]); });
  // attended：右键让测试靶进入模态菜单跟踪，只在有人值守（--attended）时跑
  Fr("clickAtPoint/right-content+escape", async (h) => {
    const p = cont();
    const r = await ev(h, "clickAtPoint", [p.x, p.y, "right", 1]);
    await sleep(350);
    const esc = await ev(h, "pressKeyGlobal", ["escape"]);
    return { click: r, esc };
  }, { attended: true });
  for (const [name, args] of [["btn", () => [btn().x, btn().y]], ["btn-2", () => [btn().x, btn().y, 2]], ["check", () => [chk().x, chk().y]],
    ["content", () => [cont().x, cont().y]], ["btn-shot", () => [btn().x, btn().y, 1, true, "png"]], ["btn-shot-jpeg", () => [btn().x, btn().y, 1, true, "jpeg"]],
    ["btn-shot-webp", () => [btn().x, btn().y, 1, true, "webp"]], ["btn-expectedPid", () => [btn().x, btn().y, 1, false, "png", P()]],
    ["btn-wrongExpectedPid", () => [btn().x, btn().y, 1, false, "png", DP()]], ["btn-0", () => [btn().x, btn().y, 0]], ["btn-9", () => [btn().x, btn().y, 9]]]) {
    Fr(`clickElementAtPoint/${name}`, (h) => ev(h, "clickElementAtPoint", args()));
  }

  // —— 按下 / 抬起 ——
  // 真实签名（官方 TypeError 文案，parity/official-signatures.tsv）：mouseDownToPid(pid, button) / mouseUpToPid(pid, button)
  for (const b of ["left", "middle"]) Bc(`mouseDownUpToPid/${b}`, async (h) => ({ down: await ev(h, "mouseDownToPid", [P(), b]), up: await ev(h, "mouseUpToPid", [P(), b]) }));
  Bq("mouseDownUpToPid/right", async (h) => ({ down: await ev(h, "mouseDownToPid", [P(), "right"]), up: await ev(h, "mouseUpToPid", [P(), "right"]) }));
  Bc("mouseDownUpToPid/mismatch", async (h) => ({ down: await ev(h, "mouseDownToPid", [P(), "left"]), up: await ev(h, "mouseUpToPid", [P(), "right"]) }));
  Bq("mouseUpToPid/without-down", (h) => ev(h, "mouseUpToPid", [P(), "left"]));
  Bq("mouseDownToPid/bad-button", (h) => ev(h, "mouseDownToPid", [P(), "thumb"]));
  Bq("mouseDownToPid/uppercase", (h) => ev(h, "mouseDownToPid", [P(), "LEFT"]));
  Bq("mouseDownToPid/no-button", (h) => ev(h, "mouseDownToPid", [P()]));
  // 真实签名：mouseDown(button) / mouseUp(button)
  for (const b of ["left", "middle"]) Fr(`mouseDownUp/global-${b}`, async (h) => ({ down: await ev(h, "mouseDown", [b]), up: await ev(h, "mouseUp", [b]) }));
  Fr("mouseDownUp/up-without-down", async (h) => ({ up: await ev(h, "mouseUp", ["left"]), down: await ev(h, "mouseDown", ["left"]), up2: await ev(h, "mouseUp", ["left"]) }));
  Fr("mouseDownUp/mismatch", async (h) => ({ down: await ev(h, "mouseDown", ["left"]), up: await ev(h, "mouseUp", ["middle"]) }));
  // [批次25 mousestate25] 状态机（官方 0xbbe74：mouseDown("left") 占位 0→1→2；clickAtPoint / drag / scrollAt /
  // 空闲 moveTo 先 CAS 0→3；mouseUp("left") 仅状态 2 可发）：重复按下、按住期间的复合操作、点击后抬起、
  // 右键不受左键状态影响。返回值面已在锁屏态用 probe-mousestate 配对实测（27 行 0 差异）；这里加测试靶
  // 前台的真实事件（mouselog / cursorPoint）。
  Fr("mouseDownUp/double-down", async (h) => ({ down: await ev(h, "mouseDown", ["left"]), down2: await ev(h, "mouseDown", ["left"]), up: await ev(h, "mouseUp", ["left"]), up2: await ev(h, "mouseUp", ["left"]) }));
  Fr("mouseDownUp/click-while-held", async (h) => { const p = cont(0.5, 0.5); return { down: await ev(h, "mouseDown", ["left"]), click: await ev(h, "clickAtPoint", [p.x, p.y, "left", 1]), up: await ev(h, "mouseUp", ["left"]) }; });
  Fr("mouseDownUp/drag-while-held", async (h) => { const p = cont(0.3, 0.3); return { down: await ev(h, "mouseDown", ["left"]), drag: await ev(h, "drag", [p.x, p.y, p.x + 20, p.y + 20, "left"]), up: await ev(h, "mouseUp", ["left"]) }; });
  Fr("mouseDownUp/scroll-while-held", async (h) => { const p = cont(0.5, 0.5); return { down: await ev(h, "mouseDown", ["left"]), scroll: await ev(h, "scrollAt", [p.x, p.y, 3, "down"]), up: await ev(h, "mouseUp", ["left"]) }; });
  Fr("mouseDownUp/move-while-held", async (h) => { const p = cont(0.6, 0.4); return { down: await ev(h, "mouseDown", ["left"]), move: await ev(h, "moveTo", [p.x, p.y]), after: await ev(h, "cursorPoint"), up: await ev(h, "mouseUp", ["left"]) }; });
  Fr("mouseDownUp/up-after-click", async (h) => { const p = cont(0.5, 0.5); return { click: await ev(h, "clickAtPoint", [p.x, p.y, "left", 1]), up: await ev(h, "mouseUp", ["left"]) }; });
  Fr("mouseDownUp/right-while-left-held", async (h) => ({ down: await ev(h, "mouseDown", ["left"]), upRight: await ev(h, "mouseUp", ["right"]), upLeft: await ev(h, "mouseUp", ["left"]) }));
  // 同一把输入闸（官方 0xbbc00：InputWorker::Execute 与 TryRunSynchronousInputSequence / 全局键盘共用一把
  // mutex）：ToPid hold 在途时 drag / holdKeyGlobal → false，结束后恢复。
  Fr("dragDuringHold/subject", async (h) => { const p = cont(0.3, 0.7); const hold = ev(h, "holdKeyToPid", [P(), "shift", 0.4]); await sleep(80); const drag = await ev(h, "drag", [p.x, p.y, p.x + 20, p.y, "left"]); const hk = await ev(h, "holdKeyGlobal", ["shift", 20]); return { drag, hk, hold: await hold }; });
  Fr("mouse/bad-button", async (h) => ({ down: await ev(h, "mouseDown", ["thumb"]), up: await ev(h, "mouseUp", ["x"]) }));
  Fr("mouse/no-arg", async (h) => ({ down: await ev(h, "mouseDown", []), up: await ev(h, "mouseUp", []) }));
  Bq("mouseDownUpToPid/decoyPid", async (h) => ({ down: await ev(h, "mouseDownToPid", [DP(), "left"]), up: await ev(h, "mouseUpToPid", [DP(), "left"]) }));
  // legacy 同步族：恒 false 的拒绝（保留少量作为回归钉）
  Bq("legacy-reject/clickToWindow", (h) => { const p = sp("e2e-btn"); return ev(h, "clickToWindow", [W(), p.x, p.y]); });
  Bq("legacy-reject/beginBackgroundWindowInput", (h) => ev(h, "beginBackgroundWindowInput", [W()]));
  Bq("legacy-reject/mouseDownToWindow", (h) => { const p = sp("content"); return ev(h, "mouseDownToWindow", [W(), p.x, p.y]); });

  // —— 移动 ——
  // [批次26 仪器勘正] 全局移动之后立刻读 cursorPoint 是竞态：CGEventPost 是异步的，宿主进程对光标位置的认识要等
  // 窗口服务器把这次移动（以及此前别的进程做的移动，比如用例准备阶段的官方 moveTo）处理完才刷新。同一侧逐轮在
  // 「上上个位置 / 准备位 / 新位置」之间跳——B/moveTo/frac 的 stable 就是这么来的（官方首轮读到 hover-pad 留下的
  // (605,1250)、换序轮读到新位置 (553.5,261.5)；我方四次都读到准备位 (553,261)）。轮询到位置落在目标点再记；
  // 600ms 内到不了就记最后一次读数（真落不到目标点的差异照样能看见）。
  const settledPoint = async (h, want, ms = 600) => {
    const t0 = Date.now();
    let last = await h.js("cursorPoint");
    while (Date.now() - t0 < ms) {
      await sleep(10);
      last = await h.js("cursorPoint");
      if (Math.abs(last.x - want.x) < 0.01 && Math.abs(last.y - want.y) < 0.01) break;
    }
    return last;
  };
  Fr("moveTo/content", async (h) => { const p = cont(0.3, 0.3); const r = await ev(h, "moveTo", [p.x, p.y]); return { r, after: await settledPoint(h, p) }; });
  Fr("moveTo/hover-pad", async (h) => { const p = pt("e2e-hover"); const r = await ev(h, "moveTo", [p.x, p.y]); return { r, after: await settledPoint(h, p) }; });
  Fr("moveTo/frac", async (h) => { const p = cont(0.5, 0.5); const want = { x: p.x + 0.5, y: p.y + 0.5 }; const r = await ev(h, "moveTo", [want.x, want.y]); return { r, after: await settledPoint(h, want) }; });
  Bq("moveToPid/content", async (h) => { const p = cont(0.6, 0.6); const r = await ev(h, "moveToPid", [P(), p.x, p.y]); return { r, after: await ev(h, "cursorPoint") }; });
  Bq("moveToPid/hover-pad", async (h) => { const p = pt("e2e-hover"); const r = await ev(h, "moveToPid", [P(), p.x, p.y]); return { r, after: await ev(h, "cursorPoint") }; });
  Bq("moveToPid/frac", async (h) => { const p = cont(0.4, 0.4); const r = await ev(h, "moveToPid", [P(), p.x + 0.25, p.y + 0.75]); return { r, after: await ev(h, "cursorPoint") }; });
  Bq("moveToPid/decoy", async (h) => { const p = cont(0.4, 0.4); const r = await ev(h, "moveToPid", [DP(), p.x, p.y]); return { r, after: await ev(h, "cursorPoint") }; });

  // —— 拖拽（content 区空白列内的拖拽不选中任何东西，只看事件序列/落点/修饰）——
  const A = () => cont(0.35, 0.2), Bp = () => cont(0.8, 0.8);
  Fr("drag/content-left", (h) => { const a = A(), b = Bp(); return ev(h, "drag", [a.x, a.y, b.x, b.y, "left"]); });
  Fr("drag/content-left-shift", (h) => { const a = A(), b = Bp(); return ev(h, "drag", [a.x, a.y, b.x, b.y, "left", "shift"]); });
  Fr("drag/content-middle", (h) => { const a = A(), b = Bp(); return ev(h, "drag", [a.x, a.y, b.x, b.y, "middle"]); });
  Fr("drag/tiny", (h) => { const a = A(); return ev(h, "drag", [a.x, a.y, a.x + 2, a.y + 1, "left"]); });
  Fr("drag/reverse", (h) => { const a = A(), b = Bp(); return ev(h, "drag", [b.x, b.y, a.x, a.y, "left"]); });
  Fr("drag/same-point", (h) => { const a = A(); return ev(h, "drag", [a.x, a.y, a.x, a.y, "left"]); });
  Fr("drag/uppercase-button", (h) => { const a = A(), b = Bp(); return ev(h, "drag", [a.x, a.y, b.x, b.y, "LEFT"]); });
  Fr("drag/unknown-button", (h) => { const a = A(), b = Bp(); return ev(h, "drag", [a.x, a.y, b.x, b.y, "thumb"]); });
  Fr("dragAsync/content-left", (h) => { const a = A(), b = Bp(); return ev(h, "dragAsync", [a.x, a.y, b.x, b.y, "left"], { asyncCapMs: 4000 }); }, { timeoutMs: 8000 });
  Fr("dragAsync/content-middle", (h) => { const a = A(), b = Bp(); return ev(h, "dragAsync", [a.x, a.y, b.x, b.y, "middle"], { asyncCapMs: 4000 }); }, { timeoutMs: 8000 });
  Bq("dragToPid/content-left", (h) => { const a = A(), b = Bp(); return ev(h, "dragToPid", [P(), a.x, a.y, b.x, b.y, "left"]); });
  Bq("dragToPid/content-left-shift", (h) => { const a = A(), b = Bp(); return ev(h, "dragToPid", [P(), a.x, a.y, b.x, b.y, "left", "shift"]); });
  Bq("dragToPid/content-middle", (h) => { const a = A(), b = Bp(); return ev(h, "dragToPid", [P(), a.x, a.y, b.x, b.y, "middle"]); });
  Bq("dragToPid/pid0", (h) => { const a = A(), b = Bp(); return ev(h, "dragToPid", [0, a.x, a.y, b.x, b.y, "left"]); });
  Bq("dragToPid/unknown-button", (h) => { const a = A(), b = Bp(); return ev(h, "dragToPid", [P(), a.x, a.y, b.x, b.y, "thumb"]); });
  Bq("legacy-reject/dragToWindow", (h) => { const a = sp("content", 0.3, 0.2), b = sp("content", 0.8, 0.8); return ev(h, "dragToWindow", [W(), [[a.x, a.y], [b.x, b.y]]]); });

  // —— 滚动 ——
  for (const d of ["down", "up", "left", "right"]) {
    Fr(`scrollAt/${d}`, (h) => { const p = sv(); return ev(h, "scrollAt", [p.x, p.y, 3, d]); });
    Bq(`scrollToPid/${d}`, (h) => { const p = sv(); return ev(h, "scrollToPid", [P(), p.x, p.y, 3, d]); });
  }
  for (const [name, delta, d] of [["down-neg", -3, "down"], ["down-0", 0, "down"], ["down-1", 1, "down"], ["down-30", 30, "down"], ["down-300", 300, "down"], ["down-frac", 1.5, "down"], ["up-neg", -3, "up"], ["DOWN-upper", 3, "DOWN"], ["Down-mixed", 3, "Down"], ["down-spaces", 3, " down "], ["diagonal", 3, "downleft"]]) {
    Fr(`scrollAt/${name}`, (h) => { const p = sv(); return ev(h, "scrollAt", [p.x, p.y, delta, d]); });
  }
  Bq("scrollToPid/down-30", (h) => { const p = sv(); return ev(h, "scrollToPid", [P(), p.x, p.y, 30, "down"]); });
  Bq("scrollToPid/down-0", (h) => { const p = sv(); return ev(h, "scrollToPid", [P(), p.x, p.y, 0, "down"]); });
  Bq("scrollToPid/diagonal", (h) => { const p = sv(); return ev(h, "scrollToPid", [P(), p.x, p.y, 3, "downleft"]); });
  Bq("scrollToPid/outside-window", (h) => { const p = cont(); return ev(h, "scrollToPid", [P(), p.x, p.y, 3, "down"]); });
  Bq("legacy-reject/scrollToWindow", (h) => ev(h, "scrollToWindow", [W(), 0, -3]));

  // —— 后台窗口输入 Async 族（真实契约；诱饵在前台=测试靶在后台）——
  const B0 = () => C().window ?? [120, 40, 600, 432];
  const T = () => [P(), BUNDLE, W(), B0()];
  const cap = { asyncCapMs: 6000 };
  const sp2 = (label, fx, fy) => C().safe(C().pt(label, fx, fy));
  Bq("bg/beginDetailed", (h) => ev(h, "beginBackgroundWindowInputDetailed", [...T()]));
  Bq("bg/beginDetailedAsync", (h) => ev(h, "beginBackgroundWindowInputDetailedAsync", [...T()], cap), { timeoutMs: 10000 });
  Bq("bg/beginDetailed-detailed-true", (h) => ev(h, "beginBackgroundWindowInputDetailed", [...T(), true]));
  Bq("bg/beginDetailed-wrongBundle", (h) => ev(h, "beginBackgroundWindowInputDetailed", [P(), "com.other.bundle", W(), B0]));
  Bq("bg/beginDetailed-wrongWid", (h) => ev(h, "beginBackgroundWindowInputDetailed", [P(), BUNDLE, 999999999, B0]));
  Bq("bg/beginDetailed-decoyWid", (h) => ev(h, "beginBackgroundWindowInputDetailed", [P(), BUNDLE, DW(), B0]));
  Bq("bg/beginDetailed-staleBounds", (h) => ev(h, "beginBackgroundWindowInputDetailed", [P(), BUNDLE, W(), [B0[0] + 7, B0[1], B0[2], B0[3]]]));
  Bq("bg/beginDetailed-partialBounds", (h) => ev(h, "beginBackgroundWindowInputDetailed", [P(), BUNDLE, W(), [0, 0, 10, 10]]));
  Bq("bg/beginDetailed-badBounds", (h) => ev(h, "beginBackgroundWindowInputDetailed", [P(), BUNDLE, W(), [1, 2, 3]]));
  Bq("bg/beginDetailed-pid0", (h) => ev(h, "beginBackgroundWindowInputDetailed", [0, BUNDLE, W(), B0]));
  Bq("bg/beginTwice", async (h) => ({ a: await ev(h, "beginBackgroundWindowInputDetailed", [...T()]), b: await ev(h, "beginBackgroundWindowInputDetailed", [...T()]), end: await ev(h, "endBackgroundWindowInputAsync", [...T()], cap) }));
  Bq("bg/beginTwiceAsync", async (h) => ({ a: await ev(h, "beginBackgroundWindowInputDetailedAsync", [...T()], cap), b: await ev(h, "beginBackgroundWindowInputDetailedAsync", [...T()], cap), end: await ev(h, "endBackgroundWindowInputAsync", [...T()], cap) }), { timeoutMs: 20000 });
  const inSession = (id, op, extra = {}) => Bq(`bg/session-${id}`, async (h) => ({
    begin: await ev(h, "beginBackgroundWindowInputDetailedAsync", [...T()], cap), op: await op(h), end: await ev(h, "endBackgroundWindowInputDetailedAsync", [...T()], cap),
  }), { timeoutMs: 25000, ...extra });
  const noSession = (id, op, extra = {}) => Bq(`bg/noSession-${id}`, async (h) => ({ op: await op(h) }), { timeoutMs: 12000, ...extra });
  // [批次25 bgclick25 勘正] clickToWindowAsync 要 argc≥9（argv8=modifiers 串）；旧 clickOp 只给 8 个，两侧都在
  // invalid_target 上 resolve false、零事件，多击循环从没被跑到。op3-5 在 begin 会话内还会被会话门拒（session_busy），
  // 真正走到 BackgroundInputWorker::Execute 点击段的是「无会话 + 9 参」——多击节拍要看 noSession-click-double/triple。
  const clickOp = (fx, fy, b = "left", n = 1) => (h) => { const p = sp2("e2e-btn", fx, fy); return ev(h, "clickToWindowAsync", [...T(), p.x, p.y, b, n, ""], cap); };
  inSession("click-btn", clickOp(0.5, 0.5)); inSession("click-check", (h) => { const p = sp2("e2e-check"); return ev(h, "clickToWindowAsync", [...T(), p.x, p.y, "left", 1], cap); });
  inSession("click-double", clickOp(0.5, 0.5, "left", 2)); inSession("click-middle", clickOp(0.5, 0.5, "middle"));
  noSession("click-btn", clickOp(0.5, 0.5));
  noSession("click-double", clickOp(0.5, 0.5, "left", 2)); noSession("click-triple", clickOp(0.5, 0.5, "left", 3));
  inSession("move", (h) => { const p = sp2("content", 0.4, 0.4); return ev(h, "moveToWindowAsync", [...T(), p.x, p.y], cap); });
  inSession("move-detailed", (h) => { const p = sp2("content", 0.4, 0.4); return ev(h, "moveToWindowAsync", [...T(), p.x, p.y, true], cap); });
  inSession("scroll-down", (h) => { const p = sp2("e2e-scroll"); return ev(h, "scrollToWindowAsync", [...T(), p.x, p.y, 3, "down"], cap); });
  inSession("scroll-up", (h) => { const p = sp2("e2e-scroll"); return ev(h, "scrollToWindowAsync", [...T(), p.x, p.y, 3, "up"], cap); });
  inSession("drag", (h) => { const a = sp2("content", 0.3, 0.2), b = sp2("content", 0.8, 0.8); return ev(h, "dragToWindowAsync", [...T(), a.x, a.y, b.x, b.y, "left"], cap); });
  inSession("mouseDownUp", async (h) => {
    const p = sp2("content", 0.5, 0.5);
    return { down: await ev(h, "mouseDownToWindowDetailedAsync", [...T(), p.x, p.y, "left"], cap), up: await ev(h, "mouseUpToWindowAsync", [...T(), p.x, p.y, "left"], cap) };
  });
  noSession("mouseDownUp", async (h) => {
    const p = sp2("content", 0.5, 0.5);
    return { down: await ev(h, "mouseDownToWindowDetailedAsync", [...T(), p.x, p.y, "left"], cap), up: await ev(h, "mouseUpToWindowAsync", [...T(), p.x, p.y, "left"], cap) };
  });
  inSession("type", async (h) => ({ type: await ev(h, "typeTextToPid", [P(), "bg"]), press: await ev(h, "pressKeyToPid", [P(), "return"]) }));
  Bq("bg/endPlain-after-begin", async (h) => ({ begin: await ev(h, "beginBackgroundWindowInputDetailed", [...T()]), end: await ev(h, "endBackgroundWindowInputAsync", [...T()], cap) }), { timeoutMs: 12000 });
  Bq("bg/endDetailedFlag-after-begin", async (h) => ({ begin: await ev(h, "beginBackgroundWindowInputDetailed", [...T()]), end: await ev(h, "endBackgroundWindowInputAsync", [...T(), true], cap) }), { timeoutMs: 12000 });
  Bq("bg/end-without-begin", (h) => ev(h, "endBackgroundWindowInputAsync", [...T()], cap), { timeoutMs: 12000 });
  Bq("bg/endDetailed-without-begin", (h) => ev(h, "endBackgroundWindowInputDetailedAsync", [...T()], cap), { timeoutMs: 12000 });
  Bq("bg/end-wrongBundle-after-begin", async (h) => ({ begin: await ev(h, "beginBackgroundWindowInputDetailed", [...T()]), end: await ev(h, "endBackgroundWindowInputDetailedAsync", [P(), "com.other.bundle", W(), B0], cap) }), { timeoutMs: 12000 });
  Bq("bg/endTwice", async (h) => ({ begin: await ev(h, "beginBackgroundWindowInputDetailedAsync", [...T()], cap), a: await ev(h, "endBackgroundWindowInputDetailedAsync", [...T()], cap), b: await ev(h, "endBackgroundWindowInputDetailedAsync", [...T()], cap) }), { timeoutMs: 20000 });
  Bq("bg/click-badArgs", (h) => ev(h, "clickToWindowAsync", [...T(), "x", 1, "left", 1], cap), { timeoutMs: 12000 });
  Bq("bg/click-short", (h) => ev(h, "clickToWindowAsync", [...T(), 10, 10], cap), { timeoutMs: 12000 });
  Bq("bg/click-clicks-0", (h) => { const p = sp2("e2e-btn"); return ev(h, "clickToWindowAsync", [...T(), p.x, p.y, "left", 0], cap); }, { timeoutMs: 12000 });
  Bq("bg/click-unknown-button", (h) => { const p = sp2("e2e-btn"); return ev(h, "clickToWindowAsync", [...T(), p.x, p.y, "thumb", 1], cap); }, { timeoutMs: 12000 });
  Fr("bg-front/session-click", async (h) => ({ begin: await ev(h, "beginBackgroundWindowInputDetailedAsync", [...T()], cap), op: await clickOp(0.5, 0.5)(h), end: await ev(h, "endBackgroundWindowInputDetailedAsync", [...T()], cap) }), { timeoutMs: 25000 });

  // —— 应用管理（只作用于测试靶与诱饵）——
  Bq("activateApplication/subject", (h) => ev(h, "activateApplication", [P()]));
  Bq("activateApplication/decoy-again", (h) => ev(h, "activateApplication", [DP()]));
  Bq("activateWindow/subject", (h) => ev(h, "activateWindow", [P(), BUNDLE, W()]));
  Bq("activateWindow/wrongBundle", (h) => ev(h, "activateWindow", [P(), "com.other.bundle", W()]));
  Bq("activateWindow/wrongWid", (h) => ev(h, "activateWindow", [P(), BUNDLE, 999999999]));
  Bq("activateAppFrameSurface/target", (h) => ev(h, "activateAppFrameSurface", [{
    logicalPid: P(), logicalBundleId: BUNDLE, presentationWindowId: W(), actualOwnerPid: P(), actualOwnerBundleId: BUNDLE, actualWindowId: W(), surfaceKind: "open_panel",
  }]));
  Bq("activateAppFrameSurface/bogusWindow", (h) => ev(h, "activateAppFrameSurface", [{
    logicalPid: P(), logicalBundleId: BUNDLE, presentationWindowId: 2000000000, actualOwnerPid: P(), actualOwnerBundleId: BUNDLE, actualWindowId: 2000000000, surfaceKind: "open_panel",
  }]));
  Bq("terminateApplicationVerified/wrongBundle", async (h) => ({
    term: await ev(h, "terminateApplicationVerified", [DP(), "com.other.bundle"]), alive: await ev(h, "listWindows", [DP()]),
  }));
  Bq("openApplicationInBackground/running-target", (h) => ev(h, "openApplicationInBackground", [BUNDLE, null]));
  Bq("openApplicationInBackgroundAsync/running-target", (h) => ev(h, "openApplicationInBackgroundAsync", [BUNDLE, null], { asyncCapMs: 3000 }));
  Bq("openApplicationInBackground/no-such-app", (h) => ev(h, "openApplicationInBackground", ["com.cua.parity.nosuchapp", null]));
  // —— 真实启动/结束路径（对象=我自己的测试靶；用例结束后引擎检测到靶不在会自动重启）——
  const killAllTargets = async () => { for (const p of M.targetPids()) { try { process.kill(p, "SIGTERM"); } catch {} } await sleep(700); };
  Bq("launch/openApplicationInBackground-when-not-running", async (h) => {
    await killAllTargets();
    const before = M.targetPids().length;
    const r = await ev(h, "openApplicationInBackground", [BUNDLE, null]);
    await sleep(2500);
    const after = M.targetPids();
    const info = after[0] ? await h.js("applicationInfo", [after[0]]).catch((e) => ({ __thrown: e.message })) : null;
    return { before, r, launchedCount: after.length, appActive: info?.active ?? null, frontIsTarget: after[0] ? await M.frontIs(after[0]) : null };
  }, { need: "none", observe: false, timeoutMs: 20000 });
  Bq("launch/openApplicationInBackgroundAsync-when-not-running", async (h) => {
    await killAllTargets();
    const before = M.targetPids().length;
    const r = await ev(h, "openApplicationInBackgroundAsync", [BUNDLE, null], { asyncCapMs: 6000 });
    await sleep(2500);
    const after = M.targetPids();
    const info = after[0] ? await h.js("applicationInfo", [after[0]]).catch((e) => ({ __thrown: e.message })) : null;
    return { before, r, launchedCount: after.length, appActive: info?.active ?? null, frontIsTarget: after[0] ? await M.frontIs(after[0]) : null };
  }, { need: "none", observe: false, timeoutMs: 20000 });
  Bq("launch/openApplicationInBackground-by-name-when-not-running", async (h) => {
    await killAllTargets();
    const r = await ev(h, "openApplicationInBackground", ["", "CUA-Parity-Target"]);
    await sleep(2500);
    const after = M.targetPids();
    return { r, launchedCount: after.length, appActive: after[0] ? (await h.js("applicationInfo", [after[0]]).catch(() => ({})))?.active ?? null : null };
  }, { need: "none", observe: false, timeoutMs: 20000 });
  Bq("launch/openApplicationInBackground-when-already-running", async (h) => {
    const before = M.targetPids().length;
    const r = await ev(h, "openApplicationInBackground", [BUNDLE, null]);
    await sleep(1800);
    const after = M.targetPids();
    return { before, r, afterCount: after.length, sameSet: before === after.length };
  }, { need: "none", observe: false, timeoutMs: 20000 });
  Bq("terminate/verified-decoy", async (h) => {
    const aliveBefore = M.targetPids().includes(DP());
    const r = await ev(h, "terminateApplicationVerified", [DP(), BUNDLE]);
    await sleep(900);
    return { aliveBefore, r, aliveAfter: M.targetPids().includes(DP()) };
  }, { need: "none", observe: false, timeoutMs: 20000, restoreTargets: true });
  Bq("terminate/verified-subject-uppercaseBundle", async (h) => {
    const r = await ev(h, "terminateApplicationVerified", [P(), BUNDLE.toUpperCase()]);
    await sleep(600);
    return { r, subjectAlive: M.targetPids().includes(P()) };
  }, { need: "none", observe: false, timeoutMs: 20000, restoreTargets: true });
  Bq("terminate/verified-deadPid", (h) => ev(h, "terminateApplicationVerified", [999999999, BUNDLE]));
}
