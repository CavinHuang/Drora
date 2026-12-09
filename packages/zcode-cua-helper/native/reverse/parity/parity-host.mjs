#!/usr/bin/env node
// 对齐矩阵宿主（worker）：一个进程只承载一个 addon，stdin/stdout 走 NDJSON 行协议。
// 进程隔离的理由：生产形态里一个 Helper 只承载一个 addon；双 addon 同进程会有全局
// 状态/通知中心/类名的交叉污染，且一方段错误会带走另一方。对照引擎起两个宿主锁步驱动。
//
// 协议（→ 请求，← 应答）：
//   → {"id":1,"op":"call","method":"displays","args":[<typed>...],"asyncCapMs":800}
//   ← {"id":1,"ok":true,"v":<typed>,"ms":3}                         同步返回
//   ← {"id":1,"ok":true,"thrown":<typed>,"ms":1}                     同步抛出
//   ← {"id":1,"ok":true,"v":<typed>,"ms":120,"settled":"resolved"}    promise 落定（rejected 时给 thrown）
//   ← {"id":1,"ok":true,"v":["pending"],"settled":"pending"}         promise 超过 asyncCapMs 未落定
//   ← {"id":1,"ok":true,"v":["missing"],"missing":true}              导出名不存在
//   → {"id":2,"op":"batch","method":"captureApp","forms":[[<typed>...],...],"asyncCapMs":800}
//   ← {"id":2,"i":0,...}  逐 form 一行流式应答（宿主卡死时引擎据此知道是哪个 form 在飞）
//   → {"id":3,"op":"keys"}        ← {"id":3,"ok":true,"v":<typed>}（导出名按注册序）
//   → {"id":4,"op":"ping"}        ← {"id":4,"ok":true}
// 用法：node parity-host.mjs <addon 绝对路径>
import { createRequire } from "node:module";
import process from "node:process";
import { createInterface } from "node:readline";
import fs from "node:fs";
import net from "node:net";
import { performance } from "node:perf_hooks";
import { ser, deser } from "./parity-typed.mjs";

const addonPath = process.argv[2];
if (!addonPath) {
  process.stderr.write("usage: parity-host.mjs <addon-path>\n");
  process.exit(2);
}
const addon = createRequire(import.meta.url)(addonPath);
const out = (o) => process.stdout.write(JSON.stringify(o) + "\n");
const ms = (t0) => Math.round((performance.now() - t0) * 10) / 10;

// 生产宿主会因异步未捕获错误退出；把终止证据先写给引擎，避免被误判为超时。
function fatal(kind, error) {
  const message = `${kind}: ${String(error?.message ?? error).slice(0, 240)}`;
  try {
    fs.writeSync(1, JSON.stringify({ id: 0, op: "fatal", error: message }) + "\n");
    fs.writeSync(2, "[host] " + message + "\n");
  } finally {
    process.exit(1);
  }
}
process.on("unhandledRejection", (error) => fatal("unhandledRejection", error));
process.on("uncaughtException", (error) => fatal("uncaughtException", error));

function doCall(method, args, asyncCapMs, reply) {
  const f = addon[method];
  if (typeof f !== "function") {
    reply({ ok: true, v: ["missing"], missing: true, ms: 0 });
    return;
  }
  const t0 = performance.now();
  let r;
  try {
    r = f.apply(addon, args);
  } catch (e) {
    reply({ ok: true, thrown: ser(e), ms: ms(t0) });
    return;
  }
  if (r && typeof r.then === "function") {
    let done = false;
    const fin = (o) => {
      if (!done) {
        done = true;
        reply(o);
      }
    };
    const timer = setTimeout(
      () => fin({ ok: true, v: ["pending"], settled: "pending", ms: asyncCapMs }),
      asyncCapMs,
    );
    r.then(
      (v) => {
        clearTimeout(timer);
        fin({ ok: true, v: ser(v), ms: ms(t0), settled: "resolved" });
      },
      (e) => {
        clearTimeout(timer);
        fin({ ok: true, thrown: ser(e), ms: ms(t0), settled: "rejected" });
      },
    );
    return;
  }
  reply({ ok: true, v: ser(r), ms: ms(t0) });
}

// 一次调用一个 Promise：同步调用在执行器内即落定；promise 调用在落定或 asyncCapMs 到点时落定
// （未落定的 promise 留在后台，其结果丢弃）。同步调用卡死 = 永不落定，由引擎按卡死处理。
function callOne(method, rawArgs, asyncCapMs) {
  return new Promise((resolve) => {
    doCall(method, rawArgs ?? [], asyncCapMs, resolve);
  });
}

// batch 顺序执行：逐 form 流式应答，顺序即下标序
async function doBatch(method, forms, asyncCapMs, id) {
  for (let i = 0; i < forms.length; i++) {
    const o = await callOne(method, forms[i].map(deser), asyncCapMs);
    out({ id, i, ...o });
  }
}

// 经 lldb 等调试器包装启动时，宿主拿不到引擎写进 stdin 的请求（调试器给被调试进程的 stdin 不是
// 引擎那根管道）。此时由 PARITY_HOST_IN 指定一个 FIFO 当请求入口：读端用 O_RDWR 打开
//（自带一个写端，不会在没有写者时读到 EOF）。
const inPath = process.env.PARITY_HOST_IN;
const rl = createInterface({ input: inPath ? fs.createReadStream(inPath, { fd: fs.openSync(inPath, "r+") }) : process.stdin });
rl.on("line", (line) => {
  let req;
  try {
    req = JSON.parse(line);
  } catch {
    process.stderr.write("[host] bad request line\n");
    return;
  }
  const { id, op } = req;
  if (op === "ping") return out({ id, ok: true });
  if (op === "keys") return out({ id, ok: true, v: ser(Object.keys(addon)) });
  // socketpair：在本宿主进程内建一对已连接的 unix socket（服务端已 accept），回两侧 fd。
  // 供 getPeerCredentials / audit token 链的真实路径对照（Node 无 socketpair API，用 UDS 等价）。
  if (op === "socketpair") {
    const sockPath = `/tmp/cua-parity/sp-${process.pid}-${Date.now()}.sock`;
    let serverSide = null;
    const server = net.createServer((c) => { serverSide = c; });
    server.on("error", (e) => out({ id, ok: false, error: String(e?.message ?? e) }));
    server.listen(sockPath, () => {
      const client = net.connect(sockPath);
      client.on("connect", () => {
        const wait = () => {
          if (!serverSide) return setTimeout(wait, 10);
          out({ id, ok: true, clientFd: client._handle?.fd ?? -1, serverFd: serverSide._handle?.fd ?? -1, path: sockPath });
        };
        wait();
      });
      client.on("error", (e) => out({ id, ok: false, error: String(e?.message ?? e) }));
    });
    return;
  }
  if (op === "call") {
    doCall(req.method, (req.args ?? []).map(deser), req.asyncCapMs ?? 800, (o) => out({ id, ...o }));
    return;
  }
  if (op === "batch") {
    doBatch(req.method, req.forms ?? [], req.asyncCapMs ?? 800, id).catch((error) => fatal("batch", error));
    return;
  }
  out({ id, ok: false, error: "unknown op " + op });
});
rl.on("close", () => process.exit(0));
out({ id: 0, op: "ready", ok: true, pid: process.pid }); // pid：经 lldb 等包装启动时引擎拿不到真实宿主 pid，由这里上报
