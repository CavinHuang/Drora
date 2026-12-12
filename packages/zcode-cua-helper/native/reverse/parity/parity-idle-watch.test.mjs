#!/usr/bin/env node
// 空闲时钟监视器与「用户在场」判定的用例（node --test parity/parity-idle-watch.test.mjs）。
// 全部是纯函数，不开测试靶、不投任何事件。
// 背景（2026-11-26 00:0x）：用户回到机器前台打字，矩阵还在连跑 ToPid 用例——老判据「空闲 < 20s 且己方 20s 内没
// 投过」永远不成立，因为 ToPid 投递自己每几秒就把 HIDIdleTime 清零。
import test from "node:test";
import assert from "node:assert/strict";
import process from "node:process";
import { foreignIdleReset, attributeResetByTap, userPresent, withInputNote, parseHidIdleSec, hidIdleSec, hidIdleSecAsync, latestForeignTap } from "./parity-engine.mjs";

// 采样周期 1s。idle 单位 ms；时刻单位 ms。矩阵里的时刻都是 Date.now()（恒正），0 表示「从没发生过」——
// 用例沿用同一约定：以 T 为原点，NOW = 本次读数的墙钟，t(x) = NOW + x 毫秒。
const T = 1_700_000_000_000;
const NOW = T + 1000;
const t = (x) => NOW + x;
// 读耗时（lat）缺省 30ms：容差 = 250 + 本次读耗时 + 上次读耗时
const prev = (x, idleMs, latMs = 30) => ({ at: t(x), idleMs, latMs });
const reset = (p, idleMs, last, inFlight, latMs = 30) => foreignIdleReset(p, NOW, idleMs, latMs, last, inFlight);

test("没有输入：读数随墙钟增长，不算重置", () => {
  assert.equal(reset(prev(-1000, 600000), 601000, 0, 0), false);
  // 读数抖动 / 读耗时的容差：差 250ms 之内不算重置
  assert.equal(reset(prev(-1000, 600000), 600900, 0, 0), false);
  assert.equal(reset(prev(-1000, 600000), 601120, 0, 0), false);
  // 差 500ms 就是真被重置过
  assert.equal(reset(prev(-1000, 600000), 600500, 0, 0), true);
});

test("ioreg 这次读得慢：读数「凭空」变少不算重置（容差算上两次读耗时）", () => {
  // 上次读 30ms、这次读 400ms：读数会比预期少约 370ms。不含读耗时的 250ms 容差会误报成用户输入
  assert.equal(reset(prev(-1000, 600000), 600640, 0, 0, 400), false);
  // 真被重置（只剩 300ms）仍然判得出来
  assert.equal(reset(prev(-1000, 600000), 300, 0, 0, 400), true);
});

test("首次读数与读不到（NaN）不判定", () => {
  assert.equal(foreignIdleReset(null, NOW, 500, 30, 0, 0), false);
  assert.equal(reset(prev(-1000, 1000), NaN, 0, 0), false);
});

test("事故形态：己方 3.4s 前投过 ToPid，用户 0.5s 前打了字", () => {
  const lastSyntheticInputAt = t(-2900); // 己方 2.9s 前投的（上一次读数时时钟已走 2.9s）
  // 老判据在这里失效：空闲 0.5s < 20s，但「距己方投输入」3.9s ≤ 20s → 判成没人
  assert.equal(userPresent({ foreignInputAt: 0, lastSyntheticInputAt, idleSec: 0.5, now: NOW, quiet: 600 }), false);
  // 监视器：本次读数只剩 0.5s → 被重置；重置时刻既不在途、也不紧邻己方投输入 → 非本矩阵
  assert.equal(reset(prev(-1000, 2900), 500, lastSyntheticInputAt, 0), true);
  // 抓到之后：即使空闲秒数被己方后续投输入清零，安静满 quiet 秒之前都算在场
  assert.equal(userPresent({ foreignInputAt: NOW, lastSyntheticInputAt: t(3000), idleSec: 1, now: t(4000), quiet: 600 }), true);
  assert.equal(userPresent({ foreignInputAt: NOW, lastSyntheticInputAt: t(3000), idleSec: 299, now: t(600000), quiet: 600 }), false);
});

test("己方投输入（两次读数之间开始、已返回）造成的重置归己方", () => {
  // 上次读数之后 400ms 开始投、410ms 返回；读数从 7.0s 掉到 0.59s
  assert.equal(reset(prev(-1000, 7000), 590, t(410), 0), false);
  // python 同步投递：投递期间监视器不跑（4.5s 没读），读完只看到「上一次读数之后投过」
  assert.equal(foreignIdleReset({ at: t(-4500), idleMs: 20000, latMs: 30 }, NOW, 300, 30, t(-80), 0), false);
  // 读数比投输入时刻早一点点（读耗时）也归己方：150ms 容差
  assert.equal(foreignIdleReset({ at: t(-900), idleMs: 5000, latMs: 30 }, NOW, 200, 30, t(-30), 0), false);
});

test("在途的长 hold：事件落在两次读数之间，调用还没返回", () => {
  // 投输入 50ms 前开始（last = 投之前记的时刻），此刻在途；读数 0.2s → 0.5s
  assert.equal(reset(prev(-1000, 200), 500, t(-50), 1), false);
  // 同一形态但没有在途登记、也不紧邻投输入 → 非本矩阵
  assert.equal(reset(prev(-1000, 200), 500, t(-5000), 0), true);
});

test("异步调用返回时还没落定：宽限期内 worker 补投的也算己方", () => {
  // 上次读数在 1s 前，时钟从 5.0s 掉到 0.3s；投输入是 4s 前的事（超出 2.5s 窗口）
  const pend = (untilX) => foreignIdleReset({ at: t(-1000), idleMs: 5000, latMs: 30 }, NOW, 300, 30, t(-4000), 0, untilX == null ? 0 : t(untilX));
  assert.equal(pend(null), true); // 没有宽限 → 说不清，算用户
  assert.equal(pend(4000), false); // 调用返回时 settled=false、宽限还没到 → worker 补投的，算己方
  assert.equal(pend(-1), true); // 宽限刚过 → 算用户
});

test("调用返回后 worker 补发的事件（异步 hold / drag）", () => {
  // 返回于 0，事件落在 1.2s；上次读数 1.0s、本次 2.0s：距返回 2.0s ≤ 2.5s → 归己方
  assert.equal(foreignIdleReset({ at: t(1000), idleMs: 1000, latMs: 30 }, t(2000), 800, 30, t(0), 0), false);
  // 超过 2.5s 才补发的事件判成非本矩阵（已知局限：宁可停下等，也不在用户在场时接着跑）
  assert.equal(foreignIdleReset({ at: t(3000), idleMs: 3000, latMs: 30 }, t(4000), 700, 30, t(0), 0), true);
});

test("长时间没人用时的真实输入：两条判据都成立", () => {
  assert.equal(reset(prev(-1000, 180000), 400, t(-200000), 0), true);
  assert.equal(userPresent({ foreignInputAt: 0, lastSyntheticInputAt: t(-200000), idleSec: 0.4, now: NOW, quiet: 600 }), true);
});

test("没开监视器（没传 --min-idle / 锁屏态）时仍是老判据", () => {
  const base = { foreignInputAt: 0, quiet: 20 };
  assert.equal(userPresent({ ...base, lastSyntheticInputAt: t(-500), idleSec: 0.5, now: NOW }), false); // 己方刚投过
  assert.equal(userPresent({ ...base, lastSyntheticInputAt: t(-25000), idleSec: 3, now: NOW }), true); // 3s 前有输入、己方 25s 没投
  assert.equal(userPresent({ ...base, lastSyntheticInputAt: t(-90000), idleSec: 45, now: NOW }), false); // 空闲已过 20s
  assert.equal(userPresent({ ...base, lastSyntheticInputAt: 0, idleSec: 0.5, now: NOW }), true); // 本矩阵从没投过
});

// ---- 投输入登记包装（withInputNote）：矩阵里每条经宿主发合成输入的路径都走它 ----
// 假宿主：call 记下调用；alive / pid 用来验证其余属性以原句柄为 this 透传。
const fakeSide = (impl) => ({ calls: [], hostPid: 4242, alive() { return this.hostPid > 0; }, async call(method, args, o) { this.calls.push([method, args, o]); return impl ? impl(method) : { ok: method }; } });
const fakeMatrix = () => ({ lastSyntheticInputAt: 0, inputInFlight: 0, inputPendingUntil: 0, inputStarted() { this.lastSyntheticInputAt = 1; this.inputInFlight++; }, inputEnded() { this.lastSyntheticInputAt = 2; this.inputInFlight--; }, inputPending() { this.inputPendingUntil = 9; } });
// 与矩阵的 INPUT_METHODS 同形（取其片段）：全局族、ToPid 族、后台窗口输入族
const INPUT = /Global$|ToPid$|ToPidVerified$|BackgroundWindowInput/;

test("投输入方法：调用前登记、在途计数、返回后销账，结果原样返回", async () => {
  const side = fakeSide(), M = fakeMatrix(), h = withInputNote(side, INPUT, M);
  const seen = [];
  const r = await h.call("pressKeyToPid", [1, "a"], { stallMs: 5 });
  seen.push(M.inputInFlight);
  assert.deepEqual(r, { ok: "pressKeyToPid" });
  assert.deepEqual([M.inputInFlight, M.lastSyntheticInputAt], [0, 2]);
  assert.equal(seen[0], 0); // 返回后已销账
  assert.deepEqual(side.calls, [["pressKeyToPid", [1, "a"], { stallMs: 5 }]]);
});

test("在途期间 inputInFlight = 1（长 hold 的事件落在两次读数之间时靠它归己方）", async () => {
  const side = fakeSide((m) => m), M = fakeMatrix(), h = withInputNote(side, INPUT, M);
  let during;
  const slow = fakeSide(async () => { during = M.inputInFlight; return "done"; });
  await withInputNote(slow, INPUT, M).call("holdKeyToPid", [1, "a", 0.4]);
  assert.equal(during, 1);
});

test("异步调用返回 settled=false：另记宽限（后台输入族的定向投递 tap 看不到，只能靠它归因）", async () => {
  const pending = fakeSide(() => ({ settled: false })), M = fakeMatrix();
  const r = await withInputNote(pending, INPUT, M).call("beginBackgroundWindowInputDetailedAsync", [1], {});
  assert.deepEqual([r.settled, M.inputInFlight, M.inputPendingUntil], [false, 0, 9]);
  const done = fakeSide(() => ({ settled: true })), N = fakeMatrix();
  await withInputNote(done, INPUT, N).call("beginBackgroundWindowInputDetailedAsync", [1], {});
  assert.equal(N.inputPendingUntil, 0);
});

test("非投输入方法不登记", async () => {
  const side = fakeSide(), M = fakeMatrix();
  await withInputNote(side, INPUT, M).call("listWindows", [1]);
  assert.deepEqual([M.inputInFlight, M.lastSyntheticInputAt, side.calls.length], [0, 0, 1]);
});

test("调用抛错也销账（finally）", async () => {
  const side = fakeSide(() => { throw new Error("host died"); }), M = fakeMatrix();
  await assert.rejects(withInputNote(side, INPUT, M).call("typeTextToPid", [1, "x"]), /host died/);
  assert.equal(M.inputInFlight, 0);
});

test("其余属性与方法以原句柄为 this 透传", () => {
  const side = fakeSide(), h = withInputNote(side, INPUT, fakeMatrix());
  assert.equal(h.hostPid, 4242);
  assert.equal(h.alive(), true);
  side.hostPid = 0;
  assert.equal(h.alive(), false);
});

// ---- 事件 tap 归因（attributeResetByTap）：时间窗说不清的「时钟被清零」看事件流里是谁发的 ----
const ev = (ours, pid = 100) => ({ ours, pid });
test("b3-tail 事故形态：新宿主第一次处理调用时发的空事件 → 全是本矩阵进程 → 己方", () => {
  assert.equal(attributeResetByTap([ev(true, 39729)], { tapAlive: true, sinceHostLaunch: 2400 }), "ours");
  assert.equal(attributeResetByTap([ev(true, 41638), ev(true, 41639)], { tapAlive: true, sinceHostLaunch: 2400 }), "ours");
});
test("同一段时间里有硬件（源 pid 0）或别的进程的事件 → 用户", () => {
  assert.equal(attributeResetByTap([ev(false, 0)], { tapAlive: true }), "foreign");
  // 我们自己的空事件和用户的按键落在同一秒：不能被空事件掩护
  assert.equal(attributeResetByTap([ev(true, 41638), ev(false, 0)], { tapAlive: true }), "foreign");
});
test("tap 在工作却什么都没看到，而时钟确实被清了 → 说不清，按用户", () => {
  assert.equal(attributeResetByTap([], { tapAlive: true, sinceHostLaunch: 1000 }), "foreign");
});
test("没有 tap：退回「宿主刚重启的 4 秒内算己方」", () => {
  assert.equal(attributeResetByTap([], { tapAlive: false, sinceHostLaunch: 3900 }), "ours");
  assert.equal(attributeResetByTap([], { tapAlive: false, sinceHostLaunch: 4100 }), "foreign");
  assert.equal(attributeResetByTap([ev(true)], { tapAlive: false }), "foreign"); // 没有 tap 就没有「事件」可信
  assert.equal(attributeResetByTap([], { tapAlive: false }), "foreign");
});

// ---- HIDIdleTime 的读法（[批次26 仪器勘正] 监视器改异步读）----
// 背景：ioreg 一次 ~30ms。监视器原来在矩阵进程里同步读，每秒把事件循环堵住 ~30ms，落在窗口里的宿主回包要晚
// ≤30ms 才被看到，move-glide-sequence 的 40/120/300ms 采样点随之整体后移，被判成差两拍。
test("parseHidIdleSec：ioreg 输出里取 HIDIdleTime 纳秒转秒；取不到给 NaN", () => {
  const out = '+-o Root  <class IOHIDSystem, id 0x100000123, registered, initialized, active, busy 0 (0 ms), retain 31>\n'
    + '    "HIDIdleTime" = 18446744073709, "IOClass" = "IOHIDSystem", "IOMatchCategory" = "IOHIDSystem"';
  assert.equal(parseHidIdleSec(out), 18446744073709 / 1e9);
  assert.ok(Number.isNaN(parseHidIdleSec("")));
  assert.ok(Number.isNaN(parseHidIdleSec(undefined)));
  assert.ok(Number.isNaN(parseHidIdleSec("no such key")));
});
test("hidIdleSecAsync：与同步读解析同一条路径（macOS 读真实 ioreg 得到非负秒数；没有 ioreg 的平台返回 NaN，即 fail-closed 的输入；只读不投事件）", async () => {
  // 修复原因（2026-12-11，台账 114）：这条用例原先无条件断言读数有限，而读数来自 macOS 的 ioreg。它是台账 107（S1）
  // 加进 Helper 包 test 脚本的，而该脚本在 CI 的「Win32 addon rebuild + parity (x64)」作业里也执行——没有 ioreg 的
  // 平台上 ioreg 启动失败、被 hidIdleSecAsync 捕获后返回 NaN（实现里没有按平台的分支，NaN 就是从这条失败路径来的；
  // userPresent 对 NaN 按「用户在场」处理）。改成按平台断言两边的契约、不跳过：macOS 仍要求真实读数，其它平台要求
  // 如实返回 NaN。
  const a = await hidIdleSecAsync();
  if (process.platform === "darwin") assert.ok(Number.isFinite(a) && a >= 0);
  else assert.ok(Number.isNaN(a), `没有 ioreg 的平台上 hidIdleSecAsync 应当返回 NaN，实际是 ${a}`);
});
test("hidIdleSecAsync：读进行期间事件循环不被堵（注入一个挂起的异步读：读没返回之前定时器照常触发；两个平台都成立，不靠真实耗时）", async () => {
  // 修复原因（2026-12-12，台账 114 返修，第一次独立复核查出）：这条性质原先只用真实 ioreg 验——第一次读不到 6ms 就
  // 直接 return，Node 计为通过而时序断言根本没执行；失败那次的 Windows 日志里它 5.17ms 就「通过」了，离 6ms 的门槛
  // 不到 1ms。一旦超过 6ms，在没有 ioreg 的平台上读约 5ms 就失败返回，又会被时序误判。改成注入可控的读：结论只取决于
  // 事件循环的语义，与机器快慢、有没有 ioreg 无关。
  let release;
  let markStarted;
  let settled = false;
  const readStarted = new Promise((r) => { markStarted = r; });
  const pending = hidIdleSecAsync(() => {
    markStarted();
    return new Promise((r) => { release = r; });
  }).finally(() => { settled = true; });
  await readStarted;
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(settled, false, "读还挂着：读进行期间事件循环必须照常运转（定时器到期时读仍未返回）");
  release({ stdout: '"HIDIdleTime" = 1500000000, "IOClass" = "IOHIDSystem"' });
  assert.equal(await pending, 1.5);
  // 读失败（没有 ioreg 的平台上 execFile 启动失败走的就是这条路径）→ NaN，即 fail-closed 的输入
  assert.ok(Number.isNaN(await hidIdleSecAsync(() => Promise.reject(new Error("spawn ioreg ENOENT")))));
});
test("hidIdleSecAsync：默认执行器的读不在调用内同步完成（读的落定晚于同一同步段里排队的微任务；两个平台都执行，不靠耗时）", async () => {
  // 修复原因（2026-12-12，台账 114 第二轮返修，第二次独立复核查出）：上一条注入用例只证明注入的 Promise 挂起时事件循环
  // 能运转，不覆盖默认执行器——把实现换成同步读、同时保留注入口，它照样通过。这里不注入，让默认执行器真的去读：
  // macOS 上读真实 ioreg，没有 ioreg 的平台上走异步的启动失败。结论只取决于事件循环的语义：
  //   同步实现（execFileSync 包在 async 函数里）在调用返回时 Promise 已经落定，它的回调排在 marker 之前；
  //   异步实现要等事件循环往下走才会落定，marker 先。
  const seq = [];
  const read = hidIdleSecAsync().then(
    () => seq.push("settled"),
    () => seq.push("settled"),
  );
  await Promise.resolve().then(() => seq.push("marker"));
  await read;
  assert.equal(seq[0], "marker", `读在调用内就落定了（${seq.join(" → ")}）：默认执行器是同步的，会堵住事件循环`);
  assert.equal(seq.length, 2, `读没有落定（${seq.join(" → ")}）`);
});
// 换掉 child_process 的 execFile 与 execFileSync，再另加载一份 parity-engine.mjs（每次用不同的查询串，模块缓存才会把它当成
// 新实例：它的 execFileAsync 是在模块求值时由 execFile 现取的，同一个查询串第二次拿到的是上一次的实例），fn 跑完后恢复原状。
// execFileCustom(context, file, args) 顶替 promisify(execFile) 的返回值；execFileSync 被调到时记进 context.calls。
let engineInstances = 0;
async function withStubbedChildProcess(execFileCustom, fn) {
  const childProcess = (await import("node:child_process")).default;
  const { syncBuiltinESMExports } = await import("node:module");
  const { promisify } = await import("node:util");
  const context = { calls: [], pending: {} };
  const real = { execFile: childProcess.execFile, execFileSync: childProcess.execFileSync };
  Object.assign(childProcess, {
    execFile: Object.assign(() => { throw new Error("回调形态不应被直接调用"); }, {
      [promisify.custom]: (file, args) => execFileCustom(context, file, args),
    }),
    execFileSync: (file, args) => {
      context.calls.push(["execFileSync", file, ...args]);
      return '"HIDIdleTime" = 1500000000, "IOClass" = "IOHIDSystem"';
    },
  });
  syncBuiltinESMExports();
  try {
    const engine = await import(`./parity-engine.mjs?default-executor-contrast=${++engineInstances}`);
    return await fn(engine, context);
  } finally {
    Object.assign(childProcess, real);
    syncBuiltinESMExports();
  }
}
test("hidIdleSecAsync：默认执行器把读交给异步的 execFile，不碰同步接口（确定性对照：换掉 child_process 的两个接口后另加载一份引擎；两个平台都执行，不靠耗时）", async () => {
  // 修复原因（2026-12-12，台账 114 第三轮返修，第三次独立复核第 6 条）：上一条微任务断言只比 marker 与 Promise 完成回调的先后，
  // 「同步读再多包一层 await」的实现在它里面与异步实现分不出来（都是 marker 先）。这里不看时序，直接看默认执行器调了哪个接口。
  // 对照：「同步读再多包一层 await」的形态（async () => await execFileSync(...)）——读在调用内同步做完、返回的 Promise
  // 已经落定。微任务断言对它没有分辨力，同步接口被调到。
  const syncWrapped = ({ calls }, file, args) =>
    (async () => {
      calls.push(["execFileSync", file, ...args]);
      return '"HIDIdleTime" = 1500000000, "IOClass" = "IOHIDSystem"';
    })();
  const blind = await withStubbedChildProcess(syncWrapped, async (engine, { calls }) => {
    const seq = [];
    const read = engine.hidIdleSecAsync().then(
      () => seq.push("settled"),
      () => seq.push("settled"),
    );
    await Promise.resolve().then(() => seq.push("marker"));
    await read;
    return { seq, calls: [...calls] };
  });
  assert.deepEqual(blind.seq, ["marker", "settled"]);
  assert.deepEqual(blind.calls, [["execFileSync", "ioreg", "-c", "IOHIDSystem"]]);
  // 现在的实现：调用返回时已经把读交给异步的 execFile、结果还没有；同步接口一次也没调。
  const asyncRead = ({ calls, pending }, file, args) =>
    new Promise((resolve) => {
      calls.push(["execFile", file, ...args]);
      pending.resolve = resolve;
    });
  const actual = await withStubbedChildProcess(asyncRead, async (engine, { calls, pending }) => {
    let settled = false;
    const reading = engine.hidIdleSecAsync().finally(() => {
      settled = true;
    });
    const atReturn = [...calls];
    const settledAtReturn = settled;
    pending.resolve({ stdout: '"HIDIdleTime" = 1500000000, "IOClass" = "IOHIDSystem"' });
    return { atReturn, settledAtReturn, value: await reading, calls: [...calls] };
  });
  assert.deepEqual(actual.atReturn, [["execFile", "ioreg", "-c", "IOHIDSystem"]]);
  assert.equal(actual.settledAtReturn, false);
  assert.equal(actual.value, 1.5);
  assert.deepEqual(actual.calls, [["execFile", "ioreg", "-c", "IOHIDSystem"]]);
});
test("hidIdleSecAsync：真实 ioreg 读在途时事件循环照常运转（setImmediate 先于读返回；只在 macOS 跑，其它平台显式跳过）", async (ctx) => {
  if (process.platform !== "darwin") {
    ctx.skip(`没有 ioreg 的平台（当前 ${process.platform}）不跑真读时序断言；默认执行器不堵事件循环由上一条用例覆盖`);
    return;
  }
  // 修复原因（2026-12-12，台账 114 第一轮与第二轮返修）：更早的版本用 5ms 定时器，读不到 6ms 就直接 return（Node 计为
  // 通过、断言没执行）。第一轮改成显式跳过；第二次独立复核指出仍有速度误红——以「第一次读够慢」决定要不要断言，
  // 第一次读慢、第二次读快时照样会红。改比 setImmediate 与读返回的先后：有 immediate 在身时 Node 不会停在 poll 阶段，
  // 真实子进程要到后面几轮才会结束；只有子进程在事件循环第一次走到 check 阶段之前就结束，次序才反过来——这是对实测的解释，
  // 不是实验结论（2026-12-12 文档复核更正：原写「亚毫秒级」没有依据）。正常结束的子进程要多快才会反过来没有测到；
  // 实测（同日留档）正常结束的 /usr/bin/true（最短约 1.0 ms）与 ioreg（23–29 ms）各 80 次都没有反过来，启动失败的全部反过来。
  // 这条断言只在 macOS 有意义：命令不存在时启动失败落定得比 immediate 早。
  const seq = [];
  const read = hidIdleSecAsync().finally(() => seq.push("read"));
  const immediate = new Promise((r) => setImmediate(() => { seq.push("immediate"); r(); }));
  await Promise.all([read, immediate]);
  assert.deepEqual(seq, ["immediate", "read"]);
});

// ---- 第三版守卫（2026-11-26 下午）：前台层己方全局投输入掩护了空闲时钟，改用 tap 直接证据 ----
// 事故：用户回来打字，B-front 照样连跑 45 例（每例抢前台）。监视器的时间窗归因把这些重置都算给了本矩阵。
test("前台层形态：空闲 0.5s、己方 1s 前刚投过（老判据被掩护），tap 看到非本矩阵事件 → 用户在场", () => {
  assert.equal(userPresent({ foreignInputAt: 0, lastSyntheticInputAt: t(-1000), idleSec: 0.5, now: NOW, quiet: 60, foreignTapAt: t(-4000) }), true);
});
test("tap 只看到己方事件（或没在工作）→ 不算在场，交给老判据", () => {
  assert.equal(userPresent({ foreignInputAt: 0, lastSyntheticInputAt: t(-1000), idleSec: 0.5, now: NOW, quiet: 60, foreignTapAt: 0 }), false);
  assert.equal(latestForeignTap([{ at: 1, ours: true }, { at: 2, ours: true }], true), 0);
  assert.equal(latestForeignTap([{ at: 1, ours: false }], false), 0);
  assert.equal(latestForeignTap(undefined, true), 0);
});
test("非本矩阵事件之后安静满门槛 → 不在场；取最近一条", () => {
  assert.equal(userPresent({ foreignInputAt: 0, lastSyntheticInputAt: 0, idleSec: 500, now: NOW, quiet: 60, foreignTapAt: t(-61000) }), false);
  assert.equal(latestForeignTap([{ at: 5, ours: false }, { at: 9, ours: true }, { at: 7, ours: false }], true), 7);
});
