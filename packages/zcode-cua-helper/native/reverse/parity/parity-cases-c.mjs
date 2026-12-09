// C 层：Ghost 光标 / PiP 面板的真实显示面。
// 与 A/B 层的区别：这里的观测面主要是「显示结果」——除返回值与 ghostState/pip* 状态外，
// 用两件与 addon 无关的中立观测：
//   ① 窗口服务器视图 ctx.sysWindows(pid)：该宿主名下全部窗口的层级/在屏/alpha/几何/名字
//   ② 按窗口号中立截图 ctx.shotWindow(wid)（screencapture -l）：覆盖层/面板的真实像素
// 另有 ghost 自己的 ghostRenderPng（把图层树渲染成 PNG）做光标精灵的像素级对照。
// 每例 fresh（新宿主=无残留窗口），need=bg（诱饵在前台）；截图缓冲由引擎自动做像素差。
import { notExecuted } from "./parity-coverage.mjs";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const B = "com.cua.paritytarget";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const GEOM = (w) => ({ layer: w.layer, onscreen: w.onscreen, alpha: w.alpha, x: w.x, y: w.y, w: w.w, h: w.h, name: w.name });

export function registerDisplayCases(M) {
  const C = () => M.ctx;
  const reg = (c) => M.register(c);
  const ev = (h, m, a = [], o) => h.ev(m, a, o);
  const P = () => C().pid, W = () => C().wid, DP = () => C().decoyPid;
  const cont = (fx = 0.5, fy = 0.5) => C().pt("content", fx, fy);
  const cap = { asyncCapMs: 8000 };
  const G = (id, run, extra = {}) => reg({ id: "C/" + id, tier: "C", fresh: true, need: "bg", observe: "subject", timeoutMs: 40000, ...extra, run });
  const syswin = (h) => (C().sysWindows(h.pid) ?? []).map(GEOM);

  // =============================== Ghost ===============================
  const st = (h) => ev(h, "ghostState");
  const render = async (h, w, hgt, group = "default") => {
    const p = path.join(C().outDir, `ghost-${h.tag}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.png`);
    const r = await h.raw("ghostRenderPng", [p, w, hgt, group], { stallMs: 8000 });
    let png = null;
    try { png = fs.readFileSync(p); } catch {}
    try { fs.unlinkSync(p); } catch {}
    return { ok: h.evOf(r), png };
  };
  // [批次26 仪器勘正] 按拍采样。滑行是 56 拍的定长序列，拍的时刻随宿主事件循环的节奏浮动（空闲宿主里实测拍距
  // 16–18ms 不等、开头与中段还不一样），按墙钟在动画中段采样会落在某一拍的边上，差一拍被当成差异：600ms
  //（show-after-move-then-hide，第 34/35 拍）、120ms（move-glide-sequence、clickRipple，第 7/8 拍）都撞过，
  // 每一侧自己逐轮都在翻。改成「轮询到第 n 个不同位置」再读——位置序列两侧按位模式相同（G48 之后核过），同一拍
  // 必然可比。cur = { changes, last, x, y } 跨调用累计（第 1 个不同位置 = 起点）；解码值用 h.js（ev 返回的是 typed
  // 证据信封，不能直接取字段）；带 3s 上限，滑行没起来时不至于挂死用例。
  const untilBeat = async (h, n, cur = { changes: 0, last: null, x: undefined, y: undefined }) => {
    const t0 = Date.now();
    while (cur.changes < n && Date.now() - t0 < 3000) {
      const s = await h.js("ghostState");
      const key = s.x + "," + s.y;
      if (key !== cur.last) { cur.changes++; cur.last = key; cur.x = s.x; cur.y = s.y; }
    }
    return cur;
  };
  // 等动画（滑行 + 到达后的弹簧）停：所有组 animating 都为假即返回，同样带 3s 上限。滑行本身要 ~0.9–1.0s，
  // 调用方先 sleep 再调，别在动画还没起来的空当里读到「假」。
  const untilSettled = async (h) => {
    const t0 = Date.now();
    for (;;) {
      const s = await h.js("ghostState");
      if (Object.values(s.groups ?? {}).every((g) => g?.animating === false) || Date.now() - t0 > 3000) return;
      await sleep(5);
    }
  };
  // 「移动后等停」的统一写法：原先各例写死 sleep(1000)，弹簧期偶尔还没走完就采样，位置随采样时刻变。
  const settle = async (h) => { await sleep(600); await untilSettled(h); };
  G("ghost/state-fresh", async (h) => ({ state: await st(h), syswin: syswin(h) }));
  G("ghost/init", async (h) => ({ init: await ev(h, "ghostInit"), state: await st(h), syswin: syswin(h) }));
  G("ghost/init-twice", async (h) => ({ a: await ev(h, "ghostInit"), b: await ev(h, "ghostInit"), c: await ev(h, "ghostInit", [{}]), state: await st(h), syswin: syswin(h) }));
  G("ghost/move", async (h) => {
    const p = cont();
    await ev(h, "ghostInit");
    const r = await ev(h, "ghostMove", [p.x, p.y]);
    await settle(h);
    return { r, state: await st(h), syswin: syswin(h), png: await render(h, 96, 96) };
  });
  G("ghost/move-glide-sequence", async (h) => {
    const p = cont(0.3, 0.3);
    await ev(h, "ghostInit");
    const r = await ev(h, "ghostMove", [p.x, p.y]);
    const out = { r };
    // 第 3 / 8 / 18 个不同位置 = 逐拍探针（probe-ghostseq17.cjs）编号的第 2 / 7 / 17 拍；末尾等动画停再采样。
    const cur = await untilBeat(h, 1);
    for (const n of [3, 8, 18]) {
      await untilBeat(h, n, cur);
      out["n" + n] = { state: await st(h), png: await render(h, 64, 64) };
    }
    await untilSettled(h);
    out.end = { state: await st(h), png: await render(h, 64, 64) };
    return out;
  });
  G("ghost/move-second-display", async (h) => {
    await ev(h, "ghostInit");
    const r = await ev(h, "ghostMove", [2560 + 300, 300]);
    await settle(h);
    return { r, state: await st(h), syswin: syswin(h) };
  });
  G("ghost/move-frac", async (h) => {
    const p = cont();
    await ev(h, "ghostInit");
    const r = await ev(h, "ghostMove", [p.x + 0.5, p.y + 0.25]);
    await settle(h);
    return { r, state: await st(h), png: await render(h, 96, 96) };
  });
  G("ghost/move-twice", async (h) => {
    await ev(h, "ghostInit");
    const a = await ev(h, "ghostMove", [cont(0.3, 0.3).x, cont(0.3, 0.3).y]);
    await sleep(400);
    const b = await ev(h, "ghostMove", [cont(0.7, 0.7).x, cont(0.7, 0.7).y]);
    await settle(h);
    return { a, b, state: await st(h), png: await render(h, 96, 96) };
  });
  G("ghost/clickRipple", async (h) => {
    const p = cont();
    await ev(h, "ghostInit");
    const r = await ev(h, "ghostClickRipple", [p.x, p.y]);
    // [批次26 仪器勘正] 原来按墙钟 120ms / 370ms 采：120ms 落在第 7/8 拍边上（两侧各自逐轮在翻）；370ms 处涟漪
    // 环可能已被移走（动画 0.4s、移除块 0.5s，官方自己两轮都不一样）。改成按拍取第一张（第 9 个不同位置），
    // 第二张等移除块之后（≥0.6s）——两张都与相位无关。
    const cur = await untilBeat(h, 1);
    await untilBeat(h, 9, cur);
    const s1 = await st(h), png1 = await render(h, 128, 128);
    await sleep(600);
    const png2 = await render(h, 128, 128);
    await untilSettled(h); // 末态等弹簧停（原按墙钟 970ms 采，位置还在弹簧期里随时刻变）
    return { r, stateAtBeat: s1, pngAtBeat: png1, pngAfterRipple: png2, stateEnd: await st(h), syswin: syswin(h) };
  });
  G("ghost/moveTarget", async (h) => {
    const p = cont();
    await ev(h, "ghostInit");
    const r = await ev(h, "ghostMoveTarget", [p.x, p.y, 1, 0]);
    await settle(h);
    return { r, state: await st(h), syswin: syswin(h), png: await render(h, 96, 96) };
  });
  G("ghost/moveTarget-after-move", async (h) => {
    const p = cont();
    await ev(h, "ghostInit");
    await ev(h, "ghostMove", [p.x, p.y]);
    await sleep(500);
    const r = await ev(h, "ghostMoveTarget", [p.x + 20, p.y + 10, 1, 0]);
    await settle(h);
    return { r, state: await st(h), png: await render(h, 96, 96) };
  });
  G("ghost/showFocusRect", async (h) => {
    const p = cont();
    await ev(h, "ghostInit");
    const r = await ev(h, "ghostShowFocusRect", [p.x - 40, p.y - 20, 80, 40]);
    await sleep(350);
    return { r, state: await st(h), syswin: syswin(h), png: await render(h, 200, 120) };
  });
  G("ghost/show-fresh", async (h) => { const r = await ev(h, "ghostShow"); await sleep(400); return { r, state: await st(h), syswin: syswin(h) }; });
  G("ghost/show-after-init", async (h) => { await ev(h, "ghostInit"); const r = await ev(h, "ghostShow"); await sleep(400); return { r, state: await st(h), syswin: syswin(h) }; });
  G("ghost/show-after-move-then-hide", async (h) => {
    const p = cont();
    await ev(h, "ghostInit");
    await ev(h, "ghostMove", [p.x, p.y]);
    // [批次26 仪器勘正] 原来等 600ms 就读 stateShown，正好在第 34/35 拍边上（c28：官方 34/35/35、我方 35/34/35/34，
    // 首跑与换序轮各差一次就被判 stable）。先等动画停（位置=目标点、逐位相同）再 show / hide。
    await sleep(600);
    await untilSettled(h);
    const show = await ev(h, "ghostShow");
    const s1 = await st(h);
    const hide = await ev(h, "ghostHide");
    await sleep(300);
    return { show, stateShown: s1, hide, stateHidden: await st(h), syswin: syswin(h) };
  });
  G("ghost/hide-fresh", async (h) => ({ r: await ev(h, "ghostHide"), state: await st(h), syswin: syswin(h) }));
  G("ghost/hide-after-move", async (h) => {
    const p = cont();
    await ev(h, "ghostInit");
    await ev(h, "ghostMove", [p.x, p.y]);
    // [批次26 仪器勘正] 这条用例最初按墙钟采样（回包后 600ms 发 ghostHide），c26-all 判 stable：官方停在第 35 拍、
    // 我方第 36 拍。空闲宿主重放、带轮询重放两侧都同拍，独立驱动里复现不出稳定差——后来查明是矩阵空闲时钟
    // 监视器的同步 ioreg 把回包推迟了 ≤30ms（parity-findings 口径修正八），以回包为起点的采样点整体后移，
    // 与 addon 无关。用例本身也改成不依赖墙钟相位：轮询到第 12 个不同位置后立刻隐藏（此刻离下一拍 ≥10ms），
    // 冻结位置应当恰为触发那一拍。本例对照的是「隐藏后位置冻结、不再走」这个行为本身（修 G44 之前我方隐藏后
    // 还会再走 18 拍，这个形态下照样能抓到）。
    const cur = await untilBeat(h, 1);
    await untilBeat(h, 12, cur);
    const trigger = { x: cur.x, y: cur.y };
    const hide = await ev(h, "ghostHide");
    const sHidden = await h.js("ghostState");
    // 对照面只放与「触发落在哪一拍」无关的事实：冻结位置是否恰为触发那一拍、隐藏后还走不走、隐藏后的可见性状态。
    // 位置数值本身取决于轮询数到的第 12 个不同位置是哪一拍（轮询偶尔会漏掉一拍——3 轮 12 次观测里出现过一次
    // 我方数到第 13 拍），放进对照会把这种漏拍当成差异；逐拍位置由 move-glide-sequence 按拍对照。
    const flags = (s) => ({ shown: s.shown, idleAlpha: s.idleAlpha, occlusionAlpha: s.occlusionAlpha, animating: s.groups?.default?.animating });
    let changesAfter = 0;
    let lastKey = sHidden.x + "," + sHidden.y;
    const tEnd = Date.now() + 300;
    while (Date.now() < tEnd) {
      const s = await h.js("ghostState");
      const key = s.x + "," + s.y;
      if (key !== lastKey) { changesAfter++; lastKey = key; }
    }
    const end = await h.js("ghostState");
    return {
      hide,
      frozenEqualsTrigger: sHidden.x === trigger.x && sHidden.y === trigger.y,
      changesAfter,
      hidden: flags(sHidden),
      end: { ...flags(end), positionUnchanged: end.x === sHidden.x && end.y === sHidden.y },
      syswin: syswin(h),
    };
  });
  G("ghost/enabled-gate", async (h) => {
    await ev(h, "ghostSetEnabled", [true]);
    const on = await ev(h, "ghostBeginAction", [2, "parity-s1", "parity click"]);
    const s1 = await st(h);
    await ev(h, "ghostSetEnabled", [false]);
    const off = await ev(h, "ghostBeginAction", [2, "parity-s2", "second"]);
    const s2 = await st(h);
    return { on, stateOn: s1, off, stateOff: s2, e1: await ev(h, "ghostEndAction", ["parity-s1"]), e2: await ev(h, "ghostEndAction", ["parity-s2"]), end: await st(h) };
  });
  G("ghost/enabled-gate-off-first", async (h) => {
    const off = await ev(h, "ghostBeginAction", [2, "parity-s1", "click"]);
    return { off, state: await st(h), syswin: syswin(h) };
  });
  G("ghost/beginActionWithTitle", async (h) => {
    const on = await ev(h, "ghostBeginActionWithTitle", [2, "parity-s1", "parity title"]);
    const s1 = await st(h);
    const png = await render(h, 128, 128, "parity-s1");
    const end = await ev(h, "ghostEndAction", ["parity-s1"]);
    return { on, stateBegin: s1, png, end, stateEnd: await st(h) };
  });
  G("ghost/beginAction-with-move", async (h) => {
    const p = cont();
    const on = await ev(h, "ghostBeginActionWithTitle", [2, "parity-s1", "parity title"]);
    const mv = await ev(h, "ghostMoveTarget", [p.x, p.y, 1, 0]);
    // [批次26 仪器勘正] 光标滑行是 56 拍的定长序列（到终点约 0.9–1.0s），逐拍时刻两侧各有 ±1 拍抖动
    // （同侧连跑 4 轮，最后一拍时刻差 −9.4～+9.3ms）。原先 900ms 采样落在动画尾部，会因差一拍被判成差异；
    // 改成等动画停（settle）再采样，状态才是确定的。
    await settle(h);
    const png = await render(h, 160, 160, "parity-s1");
    const turn = await ev(h, "ghostSessionTurnEnd", ["parity-s1"]);
    const png2 = await render(h, 160, 160, "parity-s1");
    const rm = await ev(h, "ghostRemoveSession", ["parity-s1"]);
    return { on, mv, png, turn, png2, rm, state: await st(h), syswin: syswin(h) };
  });
  G("ghost/action-kinds", async (h) => {
    const out = {};
    for (const k of [0, 1, 2, 3, 7, -1]) {
      const key = "parity-k" + k;
      out["on" + k] = await ev(h, "ghostBeginActionWithTitle", [k, key, "t" + k]);
      out["state" + k] = await st(h);
      out["png" + k] = await render(h, 96, 96, key);
      out["end" + k] = await ev(h, "ghostEndAction", [key]);
    }
    return out;
  });
  G("ghost/multi-cursor", async (h) => {
    await ev(h, "ghostInit");
    const s0 = await st(h);
    const f = await ev(h, "ghostSetMultiCursorEnabled", [false]);
    const on = await ev(h, "ghostBeginActionWithTitle", [2, "parity-s1", "a"]);
    const s1 = await st(h);
    const t = await ev(h, "ghostSetMultiCursorEnabled", [true]);
    const on2 = await ev(h, "ghostBeginActionWithTitle", [2, "parity-s2", "b"]);
    const on3 = await ev(h, "ghostBeginActionWithTitle", [2, "parity-s3", "c"]);
    const s2 = await st(h);
    return { state0: s0, f, on, state1: s1, t, on2, on3, state2: s2, syswin: syswin(h) };
  });
  G("ghost/request-session", async (h) => {
    const p = cont();
    await ev(h, "ghostInit");
    const set = await ev(h, "ghostSetRequestSession", ["parity-s1"]);
    const fr = await ev(h, "ghostShowFocusRect", [p.x - 40, p.y - 20, 80, 40]);
    const png = await render(h, 200, 120, "parity-s1");
    const clr = await ev(h, "ghostSetRequestSession", [null]);
    const fr2 = await ev(h, "ghostShowFocusRect", [p.x - 40, p.y - 20, 80, 40]);
    return { set, fr, png, clr, fr2, png2: await render(h, 200, 120), state: await st(h) };
  });
  G("ghost/controller-status", async (h) => {
    const a = await ev(h, "ghostSetControllerStatus", ["parity-controller"]);
    const s1 = await st(h);
    const b = await ev(h, "ghostSetControllerStatus", [null]);
    const s2 = await st(h);
    const c = await ev(h, "ghostSetControllerStatus", [""]);
    return { a, stateA: s1, b, stateB: s2, c, stateC: await st(h), bad: await ev(h, "ghostSetControllerStatus", [5]) };
  });
  G("ghost/set-capture", async (h) => {
    await ev(h, "ghostInit");
    const a = await ev(h, "ghostSetCapture", [true]);
    const s1 = await st(h), w1 = syswin(h);
    const b = await ev(h, "ghostSetCapture", [false]);
    return { a, stateA: s1, syswinA: w1, b, stateB: await st(h), bad: await ev(h, "ghostSetCapture", ["yes"]) };
  });
  G("ghost/render-no-init", async (h) => ({ state: await st(h), png: await render(h, 64, 64) }));
  G("ghost/render-bad-args", async (h) => {
    const p = cont();
    await ev(h, "ghostInit");
    await ev(h, "ghostMove", [p.x, p.y]);
    await sleep(500);
    return { oversize: await render(h, 20000, 20000), zero: await render(h, 0, 0), neg: await render(h, -4, 8), noGroup: await render(h, 64, 64, "nope"), state: await st(h) };
  });
  G("ghost/turn-end-remove-fresh", async (h) => ({
    turn: await ev(h, "ghostSessionTurnEnd", ["parity-s1"]), rm: await ev(h, "ghostRemoveSession", ["parity-s1"]),
    end: await ev(h, "ghostEndAction", ["parity-s1"]), state: await st(h), syswin: syswin(h),
  }));

  // =============================== PiP ===============================
  const pipState = async (h) => ({
    running: await ev(h, "pipIsRunning"), dismissed: await ev(h, "pipIsDismissed"), ready: await ev(h, "pipIsInteractionReady"),
    stack: await ev(h, "pipStackCount"), lead: await ev(h, "pipGetLeadTarget"),
  });
  // 启动后找出宿主名下新出现的窗口（=PiP 面板），逐个中立截图
  const panels = async (h, before, waitMs = 1200) => {
    await sleep(waitMs);
    const after = C().sysWindows(h.pid) ?? [];
    const bset = new Set((before ?? []).map((w) => w.wid));
    const out = [];
    for (const w of after.filter((x) => !bset.has(x.wid)).slice(0, 4)) {
      out.push({ ...GEOM(w), png: C().shotWindow(w.wid) });
    }
    return { panels: out, syswin: after.map(GEOM) };
  };
  // 官方 pipStart 有 enabled 门（默认关）：本组用例先 pipSetEnabled(true)，才走真实的建面板路径；
  // 门本身由 pip/enabled-gate、pip/start-*-noEnable 单独对照
  const pipCase = (id, startArgs, extra = {}) => Q(id, async (h) => {
    const before = C().sysWindows(h.pid);
    const enable = extra.noEnable ? await ev(h, "pipIsRunning") : await ev(h, "pipSetEnabled", [true]);
    const r = await ev(h, extra.method ?? "pipStart", startArgs(), extra.method && extra.method.endsWith("Async") ? cap : {});
    const o = await panels(h, before);
    const s = await pipState(h);
    const stop = await ev(h, "pipStop");
    await sleep(400);
    return { enable, r, ...o, state: s, stop, after: await pipState(h), syswinAfter: syswin(h) };
  });
  function Q(id, run, extra = {}) { return G("pip/" + id, run, { timeoutMs: 60000, ...extra }); }
  // 未开门直接启动（门语义）
  pipCase("start-legacy-noEnable", () => [W(), 320, 230], { noEnable: true });
  pipCase("start-verified-noEnable", () => [W(), P(), B, 320, 230], { method: "pipStartVerified", noEnable: true });
  Q("state-fresh", async (h) => ({ state: await pipState(h), syswin: syswin(h) }));
  pipCase("start-legacy", () => [W(), 320, 230]);
  pipCase("start-legacy-default-size", () => [W()]);
  pipCase("start-legacy-large", () => [W(), 800, 576]);
  pipCase("start-legacy-tiny", () => [W(), 24, 18]);
  pipCase("start-legacy-zero", () => [W(), 0, 0]);
  pipCase("start-legacy-huge", () => [W(), 1920, 1080]);
  pipCase("start-legacy-huge2", () => [W(), 2000, 1200]);
  pipCase("start-legacy-frac", () => [W(), 320.7, 230.2]);
  pipCase("start-legacy-negative", () => [W(), -320, -230]);
  pipCase("start-legacy-group", () => [W(), 320, 230, "parity-g1"]);
  pipCase("start-legacy-decoy", () => [DW(), 320, 230]);
  pipCase("start-legacy-deadWid", () => [999999999, 320, 230]);
  pipCase("start-legacy-wid0", () => [0, 320, 230]);
  pipCase("start-verified", () => [W(), P(), B, 320, 230], { method: "pipStartVerified" });
  pipCase("start-verified-default-size", () => [W(), P(), B], { method: "pipStartVerified" });
  pipCase("start-verified-async", () => [W(), P(), B, 320, 230], { method: "pipStartVerifiedAsync" });
  pipCase("start-verified-wrongBundle", () => [W(), P(), "com.other.bundle", 320, 230], { method: "pipStartVerified" });
  pipCase("start-verified-wrongBundleCase", () => [W(), P(), B.toUpperCase(), 320, 230], { method: "pipStartVerified" });
  pipCase("start-verified-wrongPid", () => [W(), DP(), B, 320, 230], { method: "pipStartVerified" });
  pipCase("start-verified-pid0", () => [W(), 0, B, 320, 230], { method: "pipStartVerified" });
  pipCase("start-verified-deadWid", () => [999999999, P(), B, 320, 230], { method: "pipStartVerified" });
  pipCase("start-verified-emptyBundle", () => [W(), P(), "", 320, 230], { method: "pipStartVerified" });
  pipCase("start-composite-async", () => [W(), W(), P(), B, 320, 230], { method: "pipStartVerifiedCompositeAsync" });
  pipCase("start-composite-group", () => [W(), W(), P(), B, 320, 230, "parity-g1"], { method: "pipStartVerifiedCompositeAsync" });
  pipCase("start-composite-mismatchWid", () => [DW(), W(), P(), B, 320, 230], { method: "pipStartVerifiedCompositeAsync" });
  Q("dismiss-flow", async (h) => {
    const enable = await ev(h, "pipSetEnabled", [true]);
    const before = C().sysWindows(h.pid);
    const a = await ev(h, "pipStart", [W(), 320, 230]);
    const s1 = await pipState(h);
    const d = await ev(h, "pipDismiss");
    const s2 = await pipState(h);
    const o1 = await panels(h, before, 600);
    const b = await ev(h, "pipStart", [W(), 320, 230]);
    const s3 = await pipState(h);
    const clr = await ev(h, "pipClearDismissed");
    const s4 = await pipState(h);
    const c = await ev(h, "pipStart", [W(), 320, 230]);
    const o2 = await panels(h, before, 1000);
    return { enable, a, stateA: s1, d, stateD: s2, afterDismiss: o1, b, stateB: s3, clr, stateClr: s4, c, afterClear: o2, stop: await ev(h, "pipStop") };
  });
  Q("dismiss-fresh", async (h) => ({ d: await ev(h, "pipDismiss"), state: await pipState(h), clr: await ev(h, "pipClearDismissed"), state2: await pipState(h) }));
  Q("enabled-gate", async (h) => {
    const f = await ev(h, "pipSetEnabled", [false]);
    const a = await ev(h, "pipStart", [W(), 320, 230]);
    const s1 = await pipState(h);
    const t = await ev(h, "pipSetEnabled", [true]);
    const before = C().sysWindows(h.pid);
    const b = await ev(h, "pipStart", [W(), 320, 230]);
    const o = await panels(h, before);
    return { f, a, stateA: s1, t, b, ...o, stateB: await pipState(h), stop: await ev(h, "pipStop"), bad: await ev(h, "pipSetEnabled", ["yes"]) };
  });
  Q("stack-two-groups", async (h) => {
    const enable = await ev(h, "pipSetEnabled", [true]);
    const before = C().sysWindows(h.pid);
    const a = await ev(h, "pipStart", [W(), 320, 230, "parity-g1"]);
    const s1 = await pipState(h);
    const b = await ev(h, "pipStart", [W(), 320, 230, "parity-g2"]);
    const o1 = await panels(h, before, 1000);
    const s2 = await pipState(h);
    const act = await ev(h, "pipSetActiveGroup", ["parity-g2"]);
    const s3 = await pipState(h);
    const frz = await ev(h, "pipFreezeGroup", ["parity-g1"]);
    const tc = await ev(h, "pipTaskCompleted", ["parity-g2", true]);
    const o2 = await panels(h, before, 700);
    const tc2 = await ev(h, "pipTaskCompleted", ["parity-g2", false]);
    const o3 = await panels(h, before, 700);
    const turn = await ev(h, "pipBeginTurn", ["parity-g2"]);
    const stt = await ev(h, "pipStopTarget", [W(), P(), B]);
    const s4 = await pipState(h);
    return { enable, a, stateA: s1, b, stack: o1, stateB: s2, act, stateAct: s3, frz, tc, afterCompleted: o2, tc2, afterFailed: o3, turn, stt, stateStopTarget: s4, stop: await ev(h, "pipStop"), after: await pipState(h) };
  });
  Q("stop-target-noMatch", async (h) => {
    const enable = await ev(h, "pipSetEnabled", [true]);
    const a = await ev(h, "pipStart", [W(), 320, 230]);
    const stt = await ev(h, "pipStopTarget", [W(), P(), "com.other.bundle"]);
    const stt2 = await ev(h, "pipStopTarget", [DW(), P(), B]);
    return { enable, a, stt, stt2, state: await pipState(h), stop: await ev(h, "pipStop") };
  });
  Q("stop-twice", async (h) => ({ enable: await ev(h, "pipSetEnabled", [true]), a: await ev(h, "pipStart", [W(), 320, 230]), s1: await ev(h, "pipStop"), s2: await ev(h, "pipStop"), state: await pipState(h) }));
  Q("stop-fresh", async (h) => ({ s: await ev(h, "pipStop"), state: await pipState(h) }));
  Q("group-ops-noPanel", async (h) => ({
    act: await ev(h, "pipSetActiveGroup", ["nope"]), frz: await ev(h, "pipFreezeGroup", ["nope"]), turn: await ev(h, "pipBeginTurn", ["nope"]),
    tc: await ev(h, "pipTaskCompleted", ["nope", true]), state: await pipState(h),
  }));
  Q("bad-args", async (h) => ({
    act: await ev(h, "pipSetActiveGroup", []), frz: await ev(h, "pipFreezeGroup", [5]), turn: await ev(h, "pipBeginTurn", [null]),
    tc: await ev(h, "pipTaskCompleted", ["g", "yes"]), tc2: await ev(h, "pipTaskCompleted", ["g"]), stt: await ev(h, "pipStopTarget", ["x"]),
    stt2: await ev(h, "pipStopTarget", [W()]), stt3: await ev(h, "pipStopTarget", [W(), P()]),
  }));
  Q("interaction-ready-timeline", async (h) => {
    const enable = await ev(h, "pipSetEnabled", [true]);
    const before = C().sysWindows(h.pid);
    const a = await ev(h, "pipStart", [W(), 320, 230]);
    const out = { enable, a };
    let t = 0;
    for (const at of [0, 300, 1000, 2500]) { await sleep(at - t); t = at; out["ready" + at] = await ev(h, "pipIsInteractionReady"); out["stack" + at] = await ev(h, "pipStackCount"); }
    out.o = await panels(h, before, 0);
    out.state = await pipState(h);
    out.stop = await ev(h, "pipStop");
    return out;
  });

  // =============================== PiP 交互 tap 语义（[批次25 pipgesture25]） ===============================
  // 官方 startInteractionMonitor 建的是主动 tap（options=0、掩码 0x66），回调 handleInteractionEventType:
  // 只吞三类：本进程发出且 userData>0 的合成事件（握手）、真实用户落在已提交面板上的 down 及其 dragged/up、
  // 关闭热区上的真实 down；其余透传。观测办法：在 PiP 面板正下方先垫一个受控测试靶（underlay，鼠标日志落盘），
  // 吞掉与否看它的鼠标日志；面板是否被拖走看窗口服务器几何。即使被测侧回归成透传，点击也只落在测试靶上。
  // 「真实用户」= 外部进程（python3）发的全局事件（源 pid≠宿主、userData=0）；「合成握手」= 宿主自己调 clickAtPoint。
  // 垫底靶与 PiP 面板同为 floating 层（后建者在上），所以顺序是：起面板读默认几何 → 停 → 垫底靶（open -g，不抢
  // 前台）→ 再起面板。几何一律记相对第一次的位移（两侧面板默认位置若不同会在 tap-hotzone.abs 单独暴露）。
  const PY_POST = [
    "import sys, json, time",
    "import Quartz",
    "evs = json.loads(sys.argv[1])",
    "src = Quartz.CGEventSourceCreate(Quartz.kCGEventSourceStateHIDSystemState)",
    'kinds = {"down": Quartz.kCGEventLeftMouseDown, "up": Quartz.kCGEventLeftMouseUp, "drag": Quartz.kCGEventLeftMouseDragged, "move": Quartz.kCGEventMouseMoved}',
    "for kind, x, y in evs:",
    "    Quartz.CGEventPost(Quartz.kCGHIDEventTap, Quartz.CGEventCreateMouseEvent(src, kinds[kind], (x, y), 0))",
    "    time.sleep(0.03)",
  ].join("\n");
  // 窗口服务器在屏窗口表 = 前→后 z 序。2026-11-25 实测两条，决定了下面的仪器形态：
  //   ① PiP 默认位是副屏右上、贴屏幕右缘——「面板右侧 50pt」在屏外；NSWindow 初始化还会改写 --pos 的 frame。
  //      所以几何一律从窗口服务器读回，不按请求值推算。
  //   ② 面板正下方是用户自己的窗口。每一次投递前核验落点：最前接收窗口必须恰是指定 pid；最前是面板
  //      （宿主进程）时第二层必须是垫底靶——即使被测侧点穿，也只落在测试靶上。核验不过就不投递（两侧同样记
  //      guard-skip）。光标窗口（Window Server，层级 2147483600+）不接点击，剔除。
  const PY_WL = [
    "import Quartz, json",
    "wl = Quartz.CGWindowListCopyWindowInfo(Quartz.kCGWindowListOptionOnScreenOnly | Quartz.kCGWindowListExcludeDesktopElements, Quartz.kCGNullWindowID)",
    "out = []",
    "for w in wl:",
    "    b = w.get('kCGWindowBounds', {})",
    "    out.append([w.get('kCGWindowNumber'), w.get('kCGWindowOwnerPID'), w.get('kCGWindowLayer', 0), b.get('X', 0), b.get('Y', 0), b.get('Width', 0), b.get('Height', 0), w.get('kCGWindowOwnerName', '')])",
    "err, ids, n = Quartz.CGGetActiveDisplayList(16, None, None)",
    "disp = []",
    "for i in range(n):",
    "    b = Quartz.CGDisplayBounds(ids[i])",
    "    disp.append([b.origin.x, b.origin.y, b.size.width, b.size.height])",
    "print(json.dumps({'wins': out, 'disp': disp}))",
  ].join("\n");
  const NC_OWNER = /^(通知中心|Notification Center)$/;
  const winList = () => {
    const raw = JSON.parse(execFileSync("python3", ["-c", PY_WL], { encoding: "utf8", timeout: 8000 }));
    const all = raw.wins.map(([wid, pid, layer, x, y, w, h, owner]) => ({ wid, pid, layer, x, y, w, h, owner }));
    // 通知中心常驻一张全屏隐形覆盖窗（层级 21，盖住菜单栏所在屏），它下面的窗口照常收点击（用户平时就在它
    // 下面操作）。只在它确实是通知中心进程唯一的在屏窗口（没有任何横幅）且整屏覆盖时剔除；否则一律保留——
    // 宁可判核验失败不投递，也不往可能的横幅上点。
    const nc = all.filter((w) => NC_OWNER.test(w.owner ?? ""));
    const sole = nc.length === 1 ? nc[0] : null;
    const coversDisplay = sole && raw.disp.some(([dx, dy, dw, dh]) => sole.x <= dx && sole.y <= dy && sole.x + sole.w >= dx + dw && sole.y + sole.h >= dy + dh);
    return all.filter((w) => w.layer < 2147483600 && !(sole && coversDisplay && w.wid === sole.wid));
  };
  const stackAt = (pt, wl = winList()) => wl.filter((w) => w.x <= pt.x && pt.x < w.x + w.w && w.y <= pt.y && pt.y < w.y + w.h);
  const zGuard = (pt, topPid, underPid, wl = winList()) => {
    const st = stackAt(pt, wl);
    const ok = st.length > 0 && st[0].pid === topPid && (st[0].pid === underPid || (st.length > 1 && st[1].pid === underPid));
    return ok ? null : { pt, stack: st.slice(0, 3).map((w) => [w.pid, w.layer]) };
  };
  const posted = (r) => String(r).startsWith("posted");
  const postEvents = (evs, topPid, underPid) => {
    const wl = winList();
    for (const [, x, y] of evs) { const g = zGuard({ x, y }, topPid, underPid, wl); if (g) return notExecuted("guard", g); }
    C().noteSyntheticInput();  // 外部进程发的也是合成 HID 事件：登记，否则后续用例的「用户在用」判据会误报
    const r = spawnSync("python3", ["-c", PY_POST, JSON.stringify(evs)], { encoding: "utf8", timeout: 20000 });
    return r.status === 0 ? "posted:" + evs.length : notExecuted("error", "post-fail:" + r.status + ":" + (r.stderr ?? "").slice(-160));
  };
  const PY_CURSOR = [
    "import Quartz, json, sys",
    "if len(sys.argv) > 1: Quartz.CGWarpMouseCursorPosition(tuple(json.loads(sys.argv[1])))",
    "l = Quartz.CGEventGetLocation(Quartz.CGEventCreate(None))",
    "print(json.dumps([l.x, l.y]))",
  ].join("\n");
  // 取光标位；带参则先把光标放回该处再读（用例收尾：别把用户的光标留在测试靶上）
  const cursor = (restoreTo) => {
    // 光标回位也登记成己方动作：CGWarpMouseCursorPosition 不发事件，但它是否刷新空闲时钟没有实测过；
    // 不登记的话万一刷新，空闲时钟监视器会把它当成用户回来（parity-matrix.mjs startIdleWatch）。
    if (restoreTo) C().noteSyntheticInput();
    return JSON.parse(execFileSync("python3", ["-c", PY_CURSOR, ...(restoreTo ? [JSON.stringify(restoreTo)] : [])], { encoding: "utf8", timeout: 8000 }));
  };
  const pyInt = (code) => Number(execFileSync("python3", ["-c", code], { encoding: "utf8", timeout: 8000 }).trim());
  const targetPids = () => (spawnSync("pgrep", ["-x", "cua-parity-target"], { encoding: "utf8" }).stdout ?? "").split("\n").filter(Boolean).map(Number);
  const panelOf = (now, before) => {
    const bset = new Set((before ?? []).map((w) => w.wid));
    const cands = (now ?? []).filter((w) => !bset.has(w.wid) && w.onscreen).sort((a, b) => b.w * b.h - a.w * a.h);
    return cands[0] ? GEOM(cands[0]) : null;
  };
  const KIND_RE = / (down|up|dragged|moved|rdown|rup|odown|oup) btn=(\d+) clicks=(\d+)/;
  const nap = (ms) => spawnSync(process.execPath, ["-e", `setTimeout(()=>0,${ms})`]);
  const launchUnderlay = (h, cgX, cgY) => {
    // 测试靶 --pos 是 AppKit 坐标下的 contentRect 原点（左下），content 600×400。--pos 只是请求值：NSWindow
    // 初始化会改写 frame（越屏幕右缘夹回等），真实几何从窗口服务器读回，并等出场缩放动画走完（连续两次读数相同）
    const dir = path.join(C().outDir, `underlay-${h.tag}`);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    const H = pyInt("import Quartz;print(Quartz.CGDisplayBounds(Quartz.CGMainDisplayID()).size.height)");
    const before = new Set(targetPids());
    execFileSync("open", ["-n", "-g", C().targetApp, "--args", "--plain", `--pos=${Math.round(cgX)},${Math.round(H - cgY - 400)}`,
        `--dir=${dir}`, `--mlog=${dir}/mlog.txt`]);
    let pid = 0;
    for (let i = 0; i < 40 && !pid; i++) { nap(150); pid = targetPids().find((p) => !before.has(p)) ?? 0; }
    const mlog = dir + "/mlog.txt";
    for (let i = 0; i < 40; i++) { try { if (fs.readFileSync(mlog, "utf8").includes("READY")) break; } catch {} nap(150); }
    let win = null, prev = null;
    for (let i = 0; i < 20 && !win; i++) {
      const now = winList().find((w) => w.pid === pid) ?? null;
      if (now && prev && ["x", "y", "w", "h"].every((k) => now[k] === prev[k])) win = now;
      else { prev = now; nap(150); }
    }
    return {
      pid, dir, win,
      // content 区 = 窗口 frame 去掉顶部标题栏
      content: win ? { x: win.x, y: win.y + (win.h - 400), w: win.w, h: 400 } : null,
      // 只留事件种类 + 键 + 点击数（坐标与 dt 不进对照：两侧面板绝对位置可能不同）
      kinds: () => { try { return fs.readFileSync(mlog, "utf8").split("\n").filter((l) => KIND_RE.test(l)).map((l) => { const m = KIND_RE.exec(l); return `${m[1]} b${m[2]} c${m[3]}`; }); } catch { return ["<no-mlog>"]; } },
    };
  };
  const waitReady = async (h, ms = 4000) => {
    let ready = false;
    for (let t = 0; t < ms / 100 && !ready; t++) { await sleep(100); ready = (await h.js("pipIsInteractionReady")) === true; }  // ev() 给的是带类型的证据，取值要走 js()
    return ready;
  };
  const tapSetup = async (h) => {
    const cur0 = cursor();
    const enable = await ev(h, "pipSetEnabled", [true]);
    const b0 = C().sysWindows(h.pid) ?? [];
    const a1 = await ev(h, "pipStart", [W(), 320, 230]);
    await sleep(1200);
    const first = panelOf(C().sysWindows(h.pid) ?? [], b0);
    await ev(h, "pipStop");
    await sleep(600);
    let fail = null, under = null, content = null, guard = null;
    if (!first || first.w < 24 || first.h < 24) fail = "panel-not-found";
    else {
      under = launchUnderlay(h, first.x - 60, first.y - 60);
      if (!under.pid || !under.content) {
        fail = under.pid ? "underlay-window-unstable" : "underlay-not-started";
        if (under.pid) { try { process.kill(under.pid, "SIGTERM"); } catch {} }
      } else content = under.content;
    }
    let a2 = null, ready = false, panel = null, b1 = [];
    if (!fail) {
      b1 = C().sysWindows(h.pid) ?? [];
      a2 = await ev(h, "pipStart", [W(), 320, 230]);
      ready = await waitReady(h);
      panel = panelOf(C().sysWindows(h.pid) ?? [], b1);
      // 面板中心处的 z 序必须是「面板在最前、垫底靶紧随其后」，否则本例一次都不投递
      guard = panel ? zGuard(center(panel), h.pid, under.pid) : null;
    }
    return { enable, a1, a2, ready, under, first, panel, b1, content, guard, cur0, fail, underKinds0: under ? under.kinds() : [] };
  };
  // 三例共用的开场：任一前置不满足 → 停面板、收垫底靶、放回光标，返回带 fail 的记录（两侧同样 fail 即 same）
  const tapBegin = async (h) => {
    const s = await tapSetup(h);
    if (!s.fail && s.panel && !s.guard) return s;
    const fail = s.fail ?? (s.guard ? "zguard" : "panel-missing");
    let stop = null; try { stop = await ev(h, "pipStop"); } catch {}
    try { if (s.under?.pid) process.kill(s.under.pid, "SIGTERM"); } catch {}
    cursor(s.cur0);
    return { out: true, enable: s.enable, a1: s.a1, a2: s.a2, ready: s.ready, fail, guard: s.guard, content: s.content,
      abs: s.first ? { x: s.first.x, y: s.first.y, w: s.first.w, h: s.first.h } : null, syswin: (C().sysWindows(h.pid) ?? []).map(GEOM), stop };
  };
  // 位移按 10pt 归桶：面板每次出现的位置两侧自身就有 ±1–3pt 抖动（非确定性，5pt 桶会被 2.5pt 的门槛切开），
  // 拖拽位移（20/40pt）才是语义量。末尾 +0 把 -0 归成 0，否则 JSON 里 "-0" 与 "0" 成假差异。
  const bkt = (v) => Math.round(v / 10) * 10 + 0;
  const rel = (p, base) => (p && base ? { dx: bkt(p.x - base.x), dy: bkt(p.y - base.y) } : "panel-gone");
  const center = (p) => ({ x: p.x + Math.round(p.w / 2), y: p.y + Math.round(p.h / 2) });
  // 面板外、垫底靶 content 内，离面板与 content 边缘各留足余量：优先面板左侧竖条，其次面板下方横条
  const outside = (p, c) => {
    if (!p || !c) return null;
    const cands = [];
    if (p.x - c.x >= 60) cands.push({ x: Math.round((c.x + p.x) / 2), y: p.y + Math.round(p.h / 2) });
    if (c.y + c.h - (p.y + p.h) >= 60) cands.push({ x: p.x + 40, y: Math.round((p.y + p.h + c.y + c.h) / 2) });
    if (c.x + c.w - (p.x + p.w) >= 60) cands.push({ x: Math.round((p.x + p.w + c.x + c.w) / 2), y: p.y + Math.round(p.h / 2) });
    return cands[0] ?? null;
  };
  Q("tap-hotzone", async (h) => {
    const s = await tapBegin(h);
    if (s.out) return s;
    try {
      const p = s.panel;
      const hot = { x: p.x + p.w - 8, y: p.y + 8 };  // 关闭热区：已发布面右上 28×28pt
      const post = postEvents([["down", hot.x, hot.y], ["up", hot.x, hot.y]], h.pid, s.under.pid);
      if (!posted(post)) return { enable: s.enable, a1: s.a1, a2: s.a2, ready: s.ready, abs: { x: s.first.x, y: s.first.y, w: s.first.w, h: s.first.h }, post, stop: await ev(h, "pipStop") };
      await sleep(1500);
      const after = C().sysWindows(h.pid) ?? [];
      return {
        enable: s.enable, a1: s.a1, a2: s.a2, ready: s.ready, abs: { x: s.first.x, y: s.first.y, w: s.first.w, h: s.first.h },
        panelRel: rel(p, s.first), underRel: { dx: bkt(s.content.x - p.x), dy: bkt(s.content.y - p.y), w: s.content.w, h: s.content.h }, post,
        running: await h.js("pipIsRunning"), readyAfter: await h.js("pipIsInteractionReady"),
        panelGone: !panelOf(after, s.b1), underKinds: s.under.kinds().slice(s.underKinds0.length), stop: await ev(h, "pipStop"),
      };
    } finally { try { process.kill(s.under.pid, "SIGTERM"); } catch {} cursor(s.cur0); }
  });
  Q("tap-foreign", async (h) => {
    const s = await tapBegin(h);
    if (s.out) return s;
    try {
      const p = s.panel, U = s.under.pid, c = center(p), n0 = s.underKinds0.length;
      const head = { enable: s.enable, ready: s.ready, panelRel0: rel(p, s.first), underRel: { dx: bkt(s.content.x - p.x), dy: bkt(s.content.y - p.y), w: s.content.w, h: s.content.h } };
      // ① 真实用户在面板上按下并拖 40pt：面板应随之移动，垫底靶收不到任何鼠标事件
      const dragPost = postEvents([["down", c.x, c.y], ["drag", c.x + 10, c.y], ["drag", c.x + 20, c.y], ["drag", c.x + 30, c.y], ["drag", c.x + 40, c.y], ["up", c.x + 40, c.y]], h.pid, U);
      if (!posted(dragPost)) return { ...head, dragPost, stop: await ev(h, "pipStop") };
      await sleep(1200);
      const p3 = panelOf(C().sysWindows(h.pid) ?? [], s.b1);
      const k1 = s.under.kinds().slice(n0);
      const readyAfterDrag = await h.js("pipIsInteractionReady");
      // ② 真实用户点面板之外（垫底靶 content 内）：应透传，垫底靶收到 down/up
      const n1 = s.under.kinds().length;
      const o = outside(p, s.content);
      const clickPost = o ? postEvents([["down", o.x, o.y], ["up", o.x, o.y]], U, U) : "no-outside-point";
      let k2 = [], p4 = null;
      if (posted(clickPost)) { await sleep(700); k2 = s.under.kinds().slice(n1); p4 = panelOf(C().sysWindows(h.pid) ?? [], s.b1); }
      // ③ 第二次真实用户拖拽（面板已移到新位置）：看手势结束后交互监控是否仍接管下一次手势
      const n2 = s.under.kinds().length;
      const c2 = center(p4 ?? p3);
      const dragPost2 = posted(clickPost) ? postEvents([["down", c2.x, c2.y], ["drag", c2.x + 20, c2.y], ["drag", c2.x + 40, c2.y], ["up", c2.x + 40, c2.y]], h.pid, U) : notExecuted("skipped", "第二次拖拽前的点击未投递");
      let p5 = null, k3 = [];
      if (posted(dragPost2)) { await sleep(1200); p5 = panelOf(C().sysWindows(h.pid) ?? [], s.b1); k3 = s.under.kinds().slice(n2); }
      return {
        ...head, dragPost, dragMoved: rel(p3, p), leakedOnDrag: k1, readyAfterDrag,
        clickPost, outsideKinds: k2, panelAfterOutside: p4 ? rel(p4, p3) : notExecuted("skipped", "未观测到点击后的面板"),
        dragPost2, drag2Moved: p5 ? rel(p5, p4 ?? p3) : notExecuted("skipped", "未观测到第二次拖拽后的面板"), leakedOnDrag2: k3, readyAfterDrag2: await h.js("pipIsInteractionReady"), stop: await ev(h, "pipStop"),
      };
    } finally { try { process.kill(s.under.pid, "SIGTERM"); } catch {} cursor(s.cur0); }
  });
  Q("tap-synthetic", async (h) => {
    const s = await tapBegin(h);
    if (s.out) return s;
    try {
      const p = s.panel, U = s.under.pid, c = center(p), o = outside(p, s.content), n0 = s.underKinds0.length;
      const act = await h.js("activateApplication", [P()]);  // 起面板/停面板会改前台：全局注入前把测试靶拉回前台
      await sleep(400);
      // ① 宿主自己（合成握手）点面板中心：clickAtPoint 应 true；事件带令牌被 tap 吞掉，垫底靶收不到
      const g1 = zGuard(c, h.pid, U);
      const r1 = g1 ? notExecuted("guard", g1) : await ev(h, "clickAtPoint", [c.x, c.y, "left", 1]);
      await sleep(900);
      const k1 = s.under.kinds().slice(n0);
      const p3 = panelOf(C().sysWindows(h.pid) ?? [], s.b1);
      const readyAfterSynthetic = await h.js("pipIsInteractionReady");
      // ② 宿主点面板之外：握手不接管（prepare 返回 0），事件 userData=0 → 走真实用户路径 → 透传到垫底靶
      const n1 = s.under.kinds().length;
      const g2 = o ? zGuard(o, U, U) : { pt: null, stack: "no-outside-point" };
      const r2 = g2 ? notExecuted("guard", g2) : await ev(h, "clickAtPoint", [o.x, o.y, "left", 1]);
      await sleep(900);
      const k2 = s.under.kinds().slice(n1);
      return {
        enable: s.enable, ready: s.ready, act, panelRel0: rel(p, s.first), underRel: { dx: bkt(s.content.x - p.x), dy: bkt(s.content.y - p.y), w: s.content.w, h: s.content.h },
        onPanel: r1, leakedOnSynthetic: k1, panelAfter: rel(p3, p), readyAfterSynthetic,
        offPanel: r2, outsideKinds: k2, stop: await ev(h, "pipStop"),
      };
    } finally { try { process.kill(s.under.pid, "SIGTERM"); } catch {} cursor(s.cur0); }
  }, { need: "front" });
}
