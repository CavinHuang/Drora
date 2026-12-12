// 对齐矩阵引擎核心：双宿主（一进程一 addon）、卡死/崩溃定位、归一化、分类比较、PNG 像素比较。
// 纯工具层，不含用例。用例见 parity-battery.mjs（A 层）与 parity-cases-*.mjs（R/B/C 层）。
import { spawn, execFileSync, execFile } from "node:child_process";
import { promisify } from "node:util";
import { createInterface } from "node:readline";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import zlib from "node:zlib";
import { ser, deser, brief, Typed } from "./parity-typed.mjs";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const sha8 = (buf) => crypto.createHash("sha256").update(buf).digest("hex").slice(0, 12);

// ---------- 系统事实 ----------
// 锁屏判定两路并查：CGSSessionScreenIsLocked 在「显示器休眠转登录窗」形态下可能为 nil，
// 但此时前台应用是 loginwindow、会话窗口被窗口服务器缩到 0.9 显示——只认一路会误判为已解锁。
// 返回 "unlocked" | "locked"；lockState.why 给出判定依据。
export function lockState() {
  let cg = "nil";
  try {
    cg = execFileSync(
      "python3",
      ["-c", "import Quartz;print(Quartz.CGSessionCopyCurrentDictionary().get('CGSSessionScreenIsLocked'))"],
      { encoding: "utf8", timeout: 5000, killSignal: "SIGKILL" },
    ).trim();
  } catch {
    cg = "err";
  }
  const name = frontName();
  const locked = cg === "True" || name === "loginwindow";
  lockState.why = `CGSSessionScreenIsLocked=${cg} front=${name}`;
  return locked ? "locked" : "unlocked";
}
// 用户输入空闲秒数（IOHIDSystem HIDIdleTime，纳秒）。NaN = 取不到。
// 用途：有人正在用机器时不开测试靶、不跑会抢前台的用例（performAction 的合成焦点守卫会短暂激活目标）。
// HIDIdleTime 读数的解析（同步、异步两条读法共用；用例见 parity-idle-watch.test.mjs）。NaN = 取不到。
export function parseHidIdleSec(out) {
  const m = /"HIDIdleTime" = (\d+)/.exec(String(out ?? ""));
  return m ? Number(m[1]) / 1e9 : NaN;
}
export function hidIdleSec() {
  try {
    return parseHidIdleSec(execFileSync("ioreg", ["-c", "IOHIDSystem"], { encoding: "utf8", timeout: 3000, killSignal: "SIGKILL" }));
  } catch {
    return NaN;
  }
}
const execFileAsync = promisify(execFile);
// [批次26 仪器勘正] 非阻塞读法，空闲时钟监视器专用。ioreg 一次要 ~30ms：监视器原来在矩阵进程里同步读，每秒把
// 事件循环堵住 ~30ms，恰好落在这段窗口里的宿主回包要晚 ≤30ms 才被看到——用例里以回包为起点的采样点整体后移，
// move-glide-sequence 的 40/120/300ms 采样因此被判成差两拍（官方十次观测都没撞上、我方四次里撞了三次，
// 纯属 setInterval 相位）。用例门口的同步读保留（两例之间，不影响计时）。
// run 是执行命令的异步函数，默认 execFile；空闲时钟监视器不传。留出注入口是为了用例：要验证的是「读进行期间事件
// 循环不被堵」，靠真实 ioreg 的耗时来验只在读足够慢时才有分辨力（2026-12-12，台账 114 返修，用例见
// parity-idle-watch.test.mjs；注入口不覆盖默认执行器，默认执行器另有不靠耗时的用例——台账 114 第二轮返修）。
export async function hidIdleSecAsync(run = execFileAsync) {
  try {
    const { stdout } = await run("ioreg", ["-c", "IOHIDSystem"], { timeout: 3000, encoding: "utf8", killSignal: "SIGKILL" });
    return parseHidIdleSec(stdout);
  } catch {
    return NaN;
  }
}
// 空闲时钟监视器的纯判定（parity-matrix.mjs startIdleWatch 每秒调一次；用例见 parity-idle-watch.test.mjs）。
// prev = 上一次读数 { at: 读数返回时的墙钟 ms, idleMs: HIDIdleTime ms, latMs: 那次读的耗时 }；now / idleMs / latMs =
// 本次读数与耗时；last = 本矩阵最近一次投输入的时刻（投之前、返回之后各记一次）；inFlight = 在途的投输入调用数。
// 返回 true = 两次读数之间时钟被重置（读数没有随墙钟增长），且这次重置无法归因于本矩阵 → 当作用户输入。
// 容差里要算上两次读的耗时：读数值对应的是 spawn 到返回之间的某一刻，这次读比上次慢 300ms 的话，读数就会
//「凭空」少 300ms——不算进去会在 ioreg 偶尔变慢时误报用户回来。
// 为什么不能只看空闲秒数：ToPid / 全局投递本身就是 HID 事件，会把 HIDIdleTime 清零——ToPid 用例每几秒投一次，
// 空闲秒数永远只有几秒，「空闲 < 20s 且己方 20s 内没投过」的老判据在用户回到机器后一直不成立
//（2026-11-26 00:0x 用户在前台打字，矩阵又连跑了约 20 例，每例把诱饵窗激活到前台）。
export function foreignIdleReset(prev, now, idleMs, latMs, last, inFlight, pendingUntil = 0) {
  if (!prev || Number.isNaN(idleMs)) return false;
  const expected = prev.idleMs + (now - prev.at);
  if (!(idleMs < expected - (250 + latMs + (prev.latMs ?? 0)))) return false;
  // 归因于本矩阵的四种情形：调用在途；上一次读数之后才开始过投输入（含 python 同步投递——spawnSync 期间监视器
  // 本来就不跑，读完一次就看到重置）；投输入刚结束不久（worker 在调用返回后补发的事件）；异步调用返回时还没落定
  //（pendingUntil，worker 还在跑）。
  return !(inFlight > 0 || last >= prev.at - 150 || now - last <= 2500 || now <= pendingUntil);
}
// 空闲时钟被重置、时间窗归因（foreignIdleReset）说不清时，用会话事件 tap 看到的事件来归因（纯判定）。
// events = 这一小段时间里 tap 看到的事件 [{ ours }]；tapAlive = tap 在工作；sinceHostLaunch = 距最近一次宿主重启的毫秒。
// 返回 "ours"（算本矩阵）或 "foreign"（算用户输入）。
// 为什么要这一层：带 fresh 的用例每跑一侧就重启一对宿主，新宿主第一次处理调用时会往事件流发一个空事件
//（类型 0）把空闲时钟清零，官方和我方宿主都发——时间窗归因说不清它是谁（2026-11-26 夜里 b3-tail 15 例被误停）。
// 空事件的源 pid 就是宿主自己的 pid，tap 一看便知。tap 不可用时只能退回「宿主刚重启的 4 秒内算己方」。
export function attributeResetByTap(events, { tapAlive, sinceHostLaunch } = {}) {
  if (tapAlive) {
    // 全是本矩阵进程发的 → 己方；有别人的（硬件事件的源 pid 是 0）→ 用户；tap 什么都没看到而时钟确实被清了 →
    // 说不清，按用户处理（宁可停下等）。
    if (events.length && events.every((e) => e.ours)) return "ours";
    return "foreign";
  }
  return sinceHostLaunch != null && sinceHostLaunch <= 4000 ? "ours" : "foreign";
}
// 「用户在场」的纯判定（parity-matrix.mjs 的 userActive）。foreignInputAt = 监视器最近一次抓到非本矩阵输入的时刻；
// lastSyntheticInputAt = 本矩阵最近一次投输入的时刻；quiet = 抓到之后要求连续安静的秒数（矩阵传 minIdle，与整套
// 开跑的门槛一致）。抓到之后只认「安静满 quiet 秒」——不能再退回空闲秒数：期间本矩阵若又投过输入，空闲秒数会被清零，
// 但人可能还在。没抓到（或已安静满 quiet 秒）才用老判据：空闲 < 20s 且这 20s 内本矩阵没投过输入。
// 会话事件 tap 里最近一条「非本矩阵」事件的时间；tap 不在工作（或没有事件）→ 0。
// 第三版守卫（2026-11-26 下午）：前台层（B-front）用例每几秒就由矩阵自己发一次全局按键，空闲时钟一直被己方输入
// 清零，监视器的时间窗归因把用户的输入也归给了本矩阵——用户回来打字，矩阵照样连跑了 45 例抢前台（与第一版
// 事故同一盲区，只是换了一层）。tap 是直接的证据：事件源 pid 不是本矩阵进程（硬件是 0、远程控制类是其自身 pid）
// 就是别人在发事件，不看空闲时钟。
export function latestForeignTap(events, tapAlive) {
  if (!tapAlive || !Array.isArray(events)) return 0;
  let t = 0;
  for (const e of events) if (e && !e.ours && Number.isFinite(e.at)) t = Math.max(t, e.at);
  return t;
}
export function userPresent({ foreignInputAt, lastSyntheticInputAt, idleSec, now, quiet, idleWindow = 20, foreignTapAt = 0 }) {
  if (foreignTapAt > 0 && (now - foreignTapAt) / 1000 < quiet) return true; // tap 看到过别人的事件，且还没安静满门槛
  if (foreignInputAt > 0 && (now - foreignInputAt) / 1000 < quiet) return true; // 0 = 没抓到过
  // idleSec 为 NaN / 非有限值时 fail-closed：无法证实系统空闲，必须按用户在场处理，与入口门口径一致。
  if (!Number.isFinite(idleSec)) return true;
  if (!(idleSec < idleWindow)) return false;
  // 本矩阵从没投过输入时 lastSyntheticInputAt = 0：按「很久以前」处理
  const sinceOurs = lastSyntheticInputAt > 0 ? (now - lastSyntheticInputAt) / 1000 : Infinity;
  return sinceOurs > idleWindow;
}
// 给宿主句柄包一层「投输入登记」：名字命中 inputRegex 的方法，调用前记一次时刻、在途期间计数，返回后再记一次
//（note.inputStarted / note.inputEnded）。矩阵里所有经宿主发合成输入的路径——用例调用（makeHandle）、A 层电池
// （直接拿句柄调）、开跑前的光标准备、收尾的 cleanupGlobal——都必须走它，否则空闲时钟监视器会把这次时钟重置
// 当成用户回来。其余属性原样透传（方法以原句柄为 this）。
export function withInputNote(side, inputRegex, note) {
  return new Proxy(side, {
    get(target, prop) {
      if (prop !== "call") return Reflect.get(target, prop, target);
      return async (method, args, o) => {
        const input = inputRegex.test(method);
        if (input) note.inputStarted();
        let r;
        try {
          r = await target.call(method, args, o);
        } finally {
          if (input) note.inputEnded();
        }
        // 异步调用等到上限还没落定（settled=false）：worker 还在跑，之后还会投——另记一段宽限（note.inputPending）
        if (input && r && r.settled === false) note.inputPending();
        return r;
      };
    },
  });
}
export function frontPid() {
  try {
    const asn = execFileSync("lsappinfo", ["front"], { encoding: "utf8", timeout: 3000, killSignal: "SIGKILL" }).trim();
    if (!asn) return 0;
    const info = execFileSync("lsappinfo", ["info", "-only", "pid", asn], { encoding: "utf8", timeout: 3000, killSignal: "SIGKILL" });
    const m = /(\d+)\s*$/.exec(info.trim());
    return m ? Number(m[1]) : 0;
  } catch {
    return -1;
  }
}
export function frontName() {
  try {
    const asn = execFileSync("lsappinfo", ["front"], { encoding: "utf8", timeout: 3000, killSignal: "SIGKILL" }).trim();
    if (!asn) return "?";
    const info = execFileSync("lsappinfo", ["info", "-only", "name", asn], { encoding: "utf8", timeout: 3000, killSignal: "SIGKILL" });
    // 输出形如 "LSDisplayName"="loginwindow"
    return info.trim().split("=").pop().replace(/^"|"$/g, "").trim();
  } catch {
    return "?";
  }
}

// ---------- 归一化 ----------
// 只做三类无损化简：Buffer→(字节数,sha,尺寸)；AX 句柄号→N；本侧宿主/引擎 pid 字面→占位。
// 其余一律逐字比较（此前把 elements/count/bounds 当噪音滤掉的教训：宁可多报，不可漏报）。
const RE_HANDLE = /\baxh-\d+\b/g;
export function norm(t, vars) {
  if (!Array.isArray(t)) return t;
  switch (t[0]) {
    case "buf": {
      if (typeof t[1] === "number") return t; // 已归一化 [buf,字节数,sha,尺寸]（幂等：diffTree 会再归一化一次）
      const b = Buffer.from(t[1], "base64");
      return ["buf", b.length, sha8(b), pngDims(b)];
    }
    case "ta": {
      if (typeof t[3] === "string") return t;
      const b = Buffer.from(t[2], "base64");
      return ["ta", t[1], b.length, sha8(b)];
    }
    case "ab": {
      if (typeof t[1] === "number") return t;
      // 同长度的 ArrayBuffer 可能携带不同证据，和 TypedArray 一样按字节比较。
      const b = Buffer.from(t[1], "base64");
      return ["ab", b.length, crypto.createHash("sha256").update(b).digest("hex")];
    }
    case "str": return ["str", substVars(t[1], vars)];
    case "arr": return ["arr", t[1].map((x) => norm(x, vars))];
    case "obj": return ["obj", t[1], t[2].map(([k, v]) => [k, norm(v, vars)])];
    case "err": return ["err", t[1], substVars(t[2], vars), t[3].map(([k, v]) => [k, norm(v, vars)])];
    case "map": return ["map", t[1].map(([k, v]) => [norm(k, vars), norm(v, vars)])];
    case "set": return ["set", t[1].map((x) => norm(x, vars))];
    default: return t;
  }
}
function substVars(s, vars) {
  let r = s.replace(RE_HANDLE, "axh-N");
  if (vars) for (const p of vars) if (p) r = r.split(String(p)).join("<pid>");
  return r;
}

// ---------- PNG ----------
export function pngDims(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 24 || buf.readUInt32BE(0) !== 0x89504e47) return null;
  const chunks = [];
  let off = 8;
  while (off + 12 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString("latin1", off + 4, off + 8);
    chunks.push(type);
    if (type === "IHDR") {
      return { w: buf.readUInt32BE(off + 8), h: buf.readUInt32BE(off + 12), depth: buf[off + 16], color: buf[off + 17], interlace: buf[off + 20], chunks };
    }
    off += 12 + len;
  }
  return { chunks };
}
// 最小 PNG 解码（非隔行、8 位、灰度/RGB/±alpha）；不支持返回 null
export function decodePng(buf) {
  const d = pngDims(buf);
  if (!d || d.interlace !== 0 || d.depth !== 8 || ![0, 2, 4, 6].includes(d.color)) return null;
  const ch = { 0: 1, 2: 3, 4: 2, 6: 4 }[d.color];
  let off = 8;
  const idat = [];
  while (off + 12 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString("latin1", off + 4, off + 8);
    if (type === "IDAT") idat.push(buf.subarray(off + 8, off + 8 + len));
    off += 12 + len;
  }
  let raw;
  try {
    raw = zlib.inflateSync(Buffer.concat(idat));
  } catch {
    return null;
  }
  const stride = d.w * ch;
  if (raw.length < (stride + 1) * d.h) return null;
  const out = Buffer.alloc(stride * d.h);
  for (let y = 0; y < d.h; y++) {
    const ft = raw[y * (stride + 1)];
    const rs = y * (stride + 1) + 1;
    const cs = y * stride;
    const ps = cs - stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? out[cs + x - ch] : 0;
      const b = y > 0 ? out[ps + x] : 0;
      const c = x >= ch && y > 0 ? out[ps + x - ch] : 0;
      let v = raw[rs + x];
      if (ft === 1) v += a;
      else if (ft === 2) v += b;
      else if (ft === 3) v += (a + b) >> 1;
      else if (ft === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[cs + x] = v & 255;
    }
  }
  return { w: d.w, h: d.h, ch, data: out };
}
// 像素级比较（任意通道差 > tol 记为不同像素）；尺寸不同直接报 dimsDiff
export function pixelDiff(pngA, pngB, tol = 8) {
  const a = decodePng(pngA), b = decodePng(pngB);
  if (!a || !b) return { decoded: false };
  if (a.w !== b.w || a.h !== b.h) return { decoded: true, dimsDiff: true, a: [a.w, a.h, a.ch], b: [b.w, b.h, b.ch] };
  const px = a.w * a.h;
  let diffPx = 0, maxD = 0, sumD = 0, first = null;
  const ch = Math.min(a.ch, b.ch);
  for (let i = 0; i < px; i++) {
    let m = 0;
    for (let c = 0; c < ch; c++) {
      if (ch === 4 && c === 3) continue; // alpha 不比
      const d = Math.abs(a.data[i * a.ch + c] - b.data[i * b.ch + c]);
      if (d > m) m = d;
    }
    if (m > tol) {
      diffPx++; sumD += m; if (m > maxD) maxD = m;
      if (!first) first = [i % a.w, Math.floor(i / a.w)];
    }
  }
  return { decoded: true, w: a.w, h: a.h, ch: [a.ch, b.ch], diffPx, totalPx: px, ratio: +(diffPx / px).toFixed(5), maxD, meanD: diffPx ? +(sumD / diffPx).toFixed(2) : 0, first };
}

// ---------- 比较与分类 ----------
const TIME_KEY = /(^|[_.])(ms|millis|elapsed\w*|duration\w*|timestamp|ts|updatedAt|createdAt|capturedAt|startedAt|endedAt|finishedAt|takenAt|at)$/i;
export function sameNorm(a, b, varsA, varsB) {
  return JSON.stringify(norm(a, varsA)) === JSON.stringify(norm(b, varsB));
}
// typed 树深差：返回差异路径列表（至多 limit 条）
export function diffTree(a, b, p = "", out = [], limit = 60, varsA, varsB) {
  if (out.length >= limit) return out;
  const ja = JSON.stringify(norm(a, varsA)), jb = JSON.stringify(norm(b, varsB));
  if (ja === jb) return out;
  if (Array.isArray(a) && Array.isArray(b) && a[0] === b[0]) {
    switch (a[0]) {
      case "arr": {
        const n = Math.max(a[1].length, b[1].length);
        for (let i = 0; i < n && out.length < limit; i++) {
          if (i >= a[1].length || i >= b[1].length) out.push({ path: `${p}[${i}]`, kind: "len", a: i < a[1].length ? brief(a[1][i], 80) : "<absent>", b: i < b[1].length ? brief(b[1][i], 80) : "<absent>" });
          else diffTree(a[1][i], b[1][i], `${p}[${i}]`, out, limit, varsA, varsB);
        }
        return out;
      }
      case "obj": {
        if (a[1] !== b[1]) out.push({ path: p + ".<ctor>", kind: "value", a: String(a[1]), b: String(b[1]) });
        const ma = new Map(a[2]), mb = new Map(b[2]);
        const keys = [...new Set([...a[2].map((e) => e[0]), ...b[2].map((e) => e[0])])];
        for (const k of keys) {
          if (out.length >= limit) break;
          // Map.get 取到的是「值」本身（此前误当成 [k,v] 条目取 [1]，导致嵌套差异路径恒为空）
          const va = ma.get(k), vb = mb.get(k);
          if (va === undefined || vb === undefined) {
            out.push({ path: `${p}.${k}`, kind: "key", a: va === undefined ? "<absent>" : brief(va, 80), b: vb === undefined ? "<absent>" : brief(vb, 80) });
            continue;
          }
          diffTree(va, vb, `${p}.${k}`, out, limit, varsA, varsB);
        }
        return out;
      }
      case "err":
        if (a[1] !== b[1]) out.push({ path: p + ".<name>", kind: "value", a: a[1], b: b[1] });
        diffTree(["str", a[2]], ["str", b[2]], p + ".<message>", out, limit, varsA, varsB);
        diffTree(["obj", null, a[3]], ["obj", null, b[3]], p, out, limit, varsA, varsB);
        return out;
      case "map": case "set": case "ta": case "buf":
        out.push({ path: p, kind: "value", a: brief(a, 160), b: brief(b, 160) });
        return out;
      default:
        out.push({ path: p, kind: "value", a: brief(a, 160), b: brief(b, 160) });
        return out;
    }
  }
  out.push({ path: p, kind: "kind", a: brief(a, 160), b: brief(b, 160) });
  return out;
}
// 路径是否时间类（键名判定 + 两值均为数/ISO 串）；日志串的 dt= 差异由 classifyObs 另判
export function isTimePath(pathItem) {
  const last = pathItem.path.split(/[.\[]/).filter(Boolean).pop() ?? "";
  return TIME_KEY.test(last);
}
// 树中可混入已序列化的原生调用证据。普通的 thrown 是被测返回值，宿主和用例自身的错误另计。
export function evidenceStatus(tree) {
  if (!Array.isArray(tree)) return undefined;
  let children;
  if (tree[0] === "obj") {
    const fields = new Map(tree[2]);
    const kind = fields.get("__parityUnexecuted")?.[1] ?? fields.get("kind")?.[1];
    if (fields.has("__caseError") || kind === "crash" || kind === "error") return "error";
    if (kind === "guard") return "blocked";
    if (kind === "hang" || kind === "skipped" || fields.get("settled")?.[1] === "pending") return "unexecuted";
    children = [...fields.values()];
  } else if (tree[0] === "arr" || tree[0] === "set") children = tree[1];
  else if (tree[0] === "map") children = tree[1].flat();
  else if (tree[0] === "err") children = tree[3].map(([, value]) => value);
  else if (["pending", "missing", "deep", "threw"].includes(tree[0])) return "unexecuted";
  else return undefined;
  const statuses = new Set(children.map(evidenceStatus));
  return ["error", "blocked", "unexecuted"].find((status) => statuses.has(status));
}

// 观测值分类比较：exact / order-only / timing-only / value
export function classifyObs(a, b, varsA, varsB) {
  const na = norm(a, varsA), nb = norm(b, varsB);
  const off = evidenceStatus(na), our = evidenceStatus(nb);
  const equal = JSON.stringify(na) === JSON.stringify(nb);
  const paths = equal ? [] : diffTree(na, nb, "", [], 80);
  if (off === "error" || our === "error") return { cls: "error", paths };
  if (off || our) {
    // 双侧门禁相同仍是覆盖缺口；单侧未执行至少保留这条不对称。
    return { cls: off === our ? off : "value", paths };
  }
  if (equal) return { cls: "exact", paths };
  if (paths.length && paths.every((x) => x.kind === "order")) return { cls: "order-only", paths };
  // 键序差（同键集、仅顺序不同）
  const ka = JSON.stringify(sortKeys(na)), kb = JSON.stringify(sortKeys(nb));
  if (ka === kb) return { cls: "order-only", paths };
  // 时间类：所有差异路径都是时间键
  if (paths.length && paths.every(isTimePath)) return { cls: "timing-only", paths };
  // 日志 dt= 抹除后相等 → timing-only
  if (stripTime(na) === stripTime(nb)) return { cls: "timing-only", paths };
  return { cls: "value", paths };
}
// ---------- 判级辅助（parity-matrix.mjs runCases 用；用例见 parity-verdict.test.mjs）----------
// 取归一化观测树里某个差异路径上的节点。路径是 diffTree 的格式：".ret.panels[0].png"。
export function nodeAt(tree, p) {
  let x = tree;
  for (const tok of String(p).match(/[^.[\]]+|\[-?\d+\]/g) ?? []) {
    if (!Array.isArray(x)) return undefined;
    if (tok[0] === "[") {
      if (x[0] !== "arr") return undefined;
      x = x[1][Number(tok.slice(1, -1))];
    } else {
      if (x[0] !== "obj") return undefined;
      x = new Map(x[2]).get(tok);
    }
  }
  return x;
}
const valueKey = (n) => (n === undefined ? undefined : Array.isArray(n) && n[0] === "buf" ? `buf:${n[1]}:${n[2]}` : JSON.stringify(n));
// 两侧在首跑与换序轮里互换了取值：每条差异路径上 官方首跑值 == 我方换序轮值、我方首跑值 == 官方换序轮值。
// 这说明每个侧自己都会产出这两个值，差异不归属于侧别——按噪音，不能判 stable。
// 背景（2026-11-26）：screencapture 对解码像素相同（容差内）的面板会给出两种 PNG 编码，stack-two-groups 首跑
// off=A/our=B、换序 off=B/our=A，两轮都是值差；两个自噪音轮又恰好各自一致，被判成 stable。
export function crossSideSwap(paths, off0, our0, off1, our1) {
  if (!paths?.length) return false;
  let seen = 0;
  for (const d of paths) {
    const a0 = valueKey(nodeAt(off0, d.path)), b0 = valueKey(nodeAt(our0, d.path));
    const a1 = valueKey(nodeAt(off1, d.path)), b1 = valueKey(nodeAt(our1, d.path));
    if (a0 === undefined || b0 === undefined || a1 === undefined || b1 === undefined) return false;
    if (a0 === b0) continue; // 这条路径首跑其实相等（差异清单被截断等），不算证据
    if (!(a0 === b1 && b0 === a1)) return false;
    seen++;
  }
  return seen > 0;
}
// 首跑的每条差异路径，是否都能被「某一侧自己在首跑与换序轮之间的变化」解释。parity-matrix.mjs runCases 用：
// offFlip / ourFlip = classifyObs(首跑, 换序) 同一侧自比的差异路径集合（官方一组、我方一组）。
// 全部被解释 → 首跑看到的不是「两侧之间的稳定差异」，而是某一侧自己逐轮在变（且自噪音两轮恰好没撞上）。
// 背景（2026-11-26 傍晚）：scrollAt/down 首跑官方读到 scroll=0 + 滚轮落在旧光标位置，其余三轮官方与我方四次
// 完全同形；首跑 value、换序 timing-only，自噪音两轮各自一致 → 被判 stable。
// 只放行「全部路径都被解释」的：还有一条路径两侧稳定地不同，就仍然是稳定差异（不能让一条噪声路径盖住真差异）。
export function sideFlipExplains(firstPaths, offFlipPaths, ourFlipPaths) {
  if (!Array.isArray(firstPaths) || firstPaths.length === 0) return false;
  const flipped = new Set([...(offFlipPaths ?? []), ...(ourFlipPaths ?? [])]);
  return firstPaths.every((d) => flipped.has(typeof d === "string" ? d : d?.path));
}
function sortKeys(t) {
  if (!Array.isArray(t)) return JSON.stringify(t);
  switch (t[0]) {
    case "arr": return "[" + t[1].map(sortKeys).join(",") + "]";
    case "obj": return "{" + t[2].map(([k, v]) => JSON.stringify(k) + ":" + sortKeys(v)).sort().join(",") + "}";
    case "err": return "E" + t[1] + t[2] + sortKeys(["obj", null, t[3]]);
    default: return JSON.stringify(norm(t));
  }
}
// 前瞻必须兼容 JSON 转义形态：keylog 字符串里的 "\n" 序列化成字面反斜杠+n，
// \s 匹配不到会把纯毫秒抖动误判成 value（终验 25 例 stable 的教训）
const RE_DT = / dt=-?\d+(?=[\\\s"]|$)/g;
const RE_MSLINE = /(^|[,"\\\s])(ms|elapsedMs|durationMs|timestamp|ts)=\d+(\.\d+)?(?=[,"\\\s]|$)/g;
function stripTime(t) {
  try {
    return JSON.stringify(t).replace(RE_DT, " dt=T").replace(RE_MSLINE, "$1$2=T");
  } catch {
    return "x" + Math.random();
  }
}

// ---------- 宿主侧 ----------
export class Side {
  constructor(tag, addonPath, hostPath, stderrPath) {
    this.tag = tag; // "off" | "our"
    this.addonPath = addonPath;
    this.hostPath = hostPath;
    this.stderrPath = stderrPath;
    this.child = null;
    this.seq = 0;
    this.pending = new Map();
    this.hostPid = 0;
    this.generation = 0;
    this.kills = 0; // 本侧被引擎按卡死/崩溃处理过的次数
    this.launcher = null; // 宿主启动包装（argv 前缀），如 ["xcrun","lldb","--batch","-o","run","--"]；null=直接 node
    this.nodePid = 0; // 宿主 node 进程真实 pid（经包装启动时 ≠ child.pid，取自宿主 ready 行）
    this.inPath = null; // 包装启动时的请求入口 FIFO（调试器不给被调试进程转发 stdin）
    this.inFd = null;
  }
  alive() {
    return !!this.child && this.child.exitCode === null && this.child.signalCode === null;
  }
  async start() {
    if (this.alive()) return;
    this.generation++;
    this.fatal = null;
    this.lastExit = null;
    const errFd = fs.openSync(this.stderrPath, "a");
    const spawnOpts = {
      stdio: ["pipe", "pipe", errFd], // 宿主 stderr 落盘（native 侧日志/uncaughtException 取证）
      cwd: path.dirname(this.hostPath),
    };
    let extraEnv = {};
    if (this.launcher?.length) {
      // 包装启动：stdin 走 FIFO（宿主读 PARITY_HOST_IN），stdout 仍经调试器继承到我们的管道
      if (this.inFd != null) { try { fs.closeSync(this.inFd); } catch {} this.inFd = null; }
      this.inPath = path.join(os.tmpdir(), `parity-host-in-${process.pid}-${this.tag}-${Date.now()}.fifo`);
      try { fs.rmSync(this.inPath, { force: true }); } catch {}
      execFileSync("mkfifo", ["-m", "600", this.inPath]);
      extraEnv = { PARITY_HOST_IN: this.inPath };
    }
    const child = this.launcher?.length
      ? spawn(this.launcher[0], [...this.launcher.slice(1), process.execPath, this.hostPath, this.addonPath], { ...spawnOpts, stdio: ["ignore", "pipe", errFd], env: { ...process.env, ...extraEnv }, detached: true }) // 自成进程组：连调试器及其子进程（debugserver/被调试进程）一起收
      : spawn(process.execPath, [this.hostPath, this.addonPath], spawnOpts);
    fs.closeSync(errFd); // spawn 已在子进程内复制 fd，父进程侧可关
    this.nodePid = 0;
    this.hostPid = child.pid;
    this.child = child;
    this.child.on("exit", (code, signal) => {
      // 上一代迟到的 exit 不得覆盖现在的宿主状态，或结算新一代的 pending。
      if (this.child !== child) return;
      this.lastExit = { code, signal, at: Date.now(), reason: this.lastExit?.reason };
      for (const p of this.pending.values()) p.exit?.({ code, signal });
      this.pending.clear();
    });
    const rl = createInterface({ input: this.child.stdout });
    rl.on("line", (line) => { if (this.child === child) this.onLine(line); });
    // 包装启动（lldb）多 1–2 秒：就绪上限放宽
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`${this.tag} host ready timeout`)), this.launcher ? 20000 : 10000);
      this.pending.set(0, { line: (m) => { clearTimeout(t); if (m && Number.isInteger(m.pid)) { this.nodePid = m.pid; this.hostPid = m.pid; } if (this.inPath) { try { this.inFd = fs.openSync(this.inPath, "w"); } catch (e) { clearTimeout(t); reject(new Error(`${this.tag} host input fifo open failed: ${e?.message ?? e}`)); return; } } resolve(); }, exit: (x) => { clearTimeout(t); reject(new Error(`${this.tag} host died at start ${JSON.stringify(x)}`)); } });
    });
  }
  onLine(line) {
    if (!line.startsWith('{"id":')) return; // 宿主/原生侧的杂散输出不入协议
    let m;
    try {
      m = JSON.parse(line);
    } catch {
      return;
    }
    if (m.id === 0 && m.op === "fatal") {
      this.fatal = { code: 1, error: m.error };
      for (const pending of this.pending.values()) pending.exit?.(this.fatal);
      this.pending.clear();
      return;
    }
    if (m.id === 0) { this.pending.get(0)?.line?.(m); return; }
    const p = this.pending.get(m.id);
    if (p) p.line?.(m);
  }
  send(msg) {
    const line = JSON.stringify(msg) + "\n";
    if (this.inFd != null) fs.writeSync(this.inFd, line);
    else this.child.stdin.write(line);
  }
  kill(reason = "manual") {
    if (this.alive()) {
      this.lastExit = { reason };
      this.kills++;
      try {
        if (this.launcher?.length) process.kill(-this.child.pid, "SIGKILL"); // 整组：调试器 + debugserver + 被调试进程
        else this.child.kill("SIGKILL");
      } catch {}
    }
    if (this.nodePid) { // 包装启动时 child=lldb，被 SIGKILL 后 node 宿主可能成为孤儿：一并清掉
      try { process.kill(this.nodePid, "SIGKILL"); } catch {}
      this.nodePid = 0;
    }
    if (this.inFd != null) {
      try { fs.closeSync(this.inFd); } catch {}
      this.inFd = null;
    }
    if (this.inPath) {
      try { fs.rmSync(this.inPath, { force: true }); } catch {}
      this.inPath = null;
    }
    this.child = null;
    for (const p of this.pending.values()) p.exit?.({ code: null, signal: "SIGKILL", reason });
    this.pending.clear();
  }
  async restart() {
    this.kill("restart");
    await sleep(60);
    await this.start();
  }
  call(method, args = [], { asyncCapMs = 800, stallMs = 6000 } = {}) {
    if (this.fatal) return Promise.resolve({ crash: this.fatal });
    if (!this.alive()) return Promise.resolve({ crash: { code: null, signal: "dead", lastExit: this.lastExit ?? null } });
    const id = ++this.seq;
    return new Promise((resolve) => {
      let done = false;
      const fin = (r) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        this.pending.delete(id);
        resolve(r);
      };
      const timer = setTimeout(() => {
        fin({ hang: true, stallMs });
        this.kill("stall");
      }, stallMs);
      this.pending.set(id, {
        line: (m) => fin({ v: Typed.of(m.v), thrown: Typed.of(m.thrown), ms: m.ms, settled: m.settled, missing: m.missing }),
        exit: (x) => fin({ crash: x }),
      });
      this.send({ id, op: "call", method, args: args.map((x) => ser(x)), asyncCapMs });
    });
  }
  // 流式电池：逐 form 应答；卡死/崩溃时返回卡在第几个下标（todo 序）
  stream(method, forms, { asyncCapMs = 800, stallMs = 3000 } = {}) {
    const id = ++this.seq;
    return new Promise((resolve) => {
      const n = forms.length;
      const results = new Array(n).fill(null);
      let got = 0, done = false;
      const stuckIdx = () => { for (let i = 0; i < n; i++) if (results[i] === null) return i; return -1; };
      let timer = null;
      const finish = (extra) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        this.pending.delete(id);
        resolve({ results, got, stuck: stuckIdx(), ...extra });
      };
      const bump = () => {
        clearTimeout(timer);
        timer = setTimeout(() => { finish({ stall: true }); this.kill("stall"); }, stallMs);
      };
      bump();
      if (this.fatal) return finish({ exit: this.fatal });
      if (!this.alive()) return finish({ exit: { code: null, signal: "dead" } });
      this.pending.set(id, {
        line: (m) => {
          if (m.i === undefined || m.i < 0 || m.i >= n) return;
          results[m.i] = { v: Typed.of(m.v), thrown: Typed.of(m.thrown), ms: m.ms, settled: m.settled, missing: m.missing };
          got++;
          bump();
          if (got === n) finish({});
        },
        exit: (x) => finish({ exit: x }),
      });
      this.send({ id, op: "batch", method, forms: forms.map((x) => ser(x)), asyncCapMs });
    });
  }
  // 通用请求（socketpair 等宿主能力）
  rawReq(msg, timeoutMs = 5000) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { this.pending.delete(id); reject(new Error("rawReq timeout " + msg.op)); }, timeoutMs);
      this.pending.set(id, { line: (m) => { clearTimeout(t); resolve(m); }, exit: (x) => { clearTimeout(t); reject(new Error("rawReq exit " + JSON.stringify(x))); } });
      this.send({ id, ...msg });
    });
  }
  // keys：导出名按注册序
  async keys() {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error("keys timeout")), 5000);
      this.pending.set(id, { line: (m) => { clearTimeout(t); resolve(deser(m.v)); }, exit: (x) => { clearTimeout(t); reject(new Error("keys exit " + JSON.stringify(x))); } });
      this.send({ id, op: "keys" });
    });
  }
}
