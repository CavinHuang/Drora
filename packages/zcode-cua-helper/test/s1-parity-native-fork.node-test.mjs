// fork E2E 会话探测与隔离 worker 的用例（specs/win32-cua-4.0.0-native-alignment.md §14.1 第 13 条
// 「第四轮返修的口径」：探测只认布尔值——第四次独立复核第 6 条；报错与明细只给形状——第 7 条）。
// 不加载真实 addon、不起 Electron：探测用例以 process.execPath 当宿主、用临时目录里的合成 CommonJS
// addon 驱动真实的 spawnSync 链路；worker 用例用桩 child 直接驱动接线函数，不 fork 真子进程。
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const forkTool = async () => (await import("../tools/e2e-fork-win.cjs")).default;
const helper = async () =>
  (await import("../native/reverse/parity/win-parity-isolated-helper.cjs")).default;
const parityResults = () => import("../native/reverse/parity/win-parity-isolated-results.mjs");
const workerModule = () => import("../native/reverse/parity/win-parity-isolated-worker.mjs");

test("fork 会话探测只认布尔值：合成 addon 走真实 spawn 链路", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "s1-fork-probe-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const { probeInteractiveSession } = await forkTool();
  // 探测经 ELECTRON_RUN_AS_NODE=1 起宿主；这里宿主是 process.execPath（普通 node），该变量只被
  // Electron 识别、对 node 本身没有作用，所以合成链路跑的就是与真实 Electron 宿主相同的 spawn
  // 参数、探测脚本与解析代码，只是宿主二进制换成了 node。
  const cases = [
    ["() => true", true],
    ["() => false", false],
    ['() => "true"', null],
    ['() => "false"', null],
    ["() => 1", null],
    ["() => undefined", null],
    ["() => ({})", null],
    ["() => { throw new Error('probe sentinel'); }", null],
  ];
  for (const [index, [body, expected]] of cases.entries()) {
    const addon = join(dir, `addon-${index}.cjs`);
    await writeFile(addon, `"use strict";module.exports={isInteractiveSession:${body}};`);
    assert.equal(probeInteractiveSession(process.execPath, addon), expected, body);
  }
  // addon 没有 isInteractiveSession → 探测脚本输出 {"type":"missing"} → 探测失败。
  const bare = join(dir, "bare.cjs");
  await writeFile(bare, "module.exports={other:1};");
  assert.equal(probeInteractiveSession(process.execPath, bare), null, "missing function");
  // 宿主 require 失败（模块语法不完整）→ 无输出且退出非 0 → 探测失败。
  const broken = join(dir, "broken.cjs");
  await writeFile(broken, "module.exports={isInteractiveSession:()=>true");
  assert.equal(probeInteractiveSession(process.execPath, broken), null, "broken module");
});

test("探测输出解析：恰好一个 JSON 对象且 type 是 boolean 才算成功", async () => {
  const { parseSessionProbe } = await forkTool();
  const ok = [
    ['{"type":"boolean","value":true}', true],
    ['{"type":"boolean","value":false}', false],
    ['  {"type":"boolean","value":true}\n', true],
  ];
  for (const [sample, expected] of ok) {
    assert.equal(parseSessionProbe(sample), expected, sample);
  }
  const bad = [
    "", // 宿主输出为空
    "not-json", // 不是 JSON
    "true", // 裸布尔不是对象
    "null", // null 不是对象
    '[{"type":"boolean","value":true}]', // JSON 数组
    '{"type":"boolean","value":true} extra', // 输出后面混进了宿主的其它输出
    '{"type":"boolean","value":true}{"type":"boolean","value":true}', // 多份 JSON
    '{"type":"boolean"}', // 缺 value 键
    '{"type":"boolean","value":1}', // value 不是布尔
    // 类型标记说是布尔、值却是字符串或别的（手工构造或被改动的输出）：value 自己也必须是布尔——两道检查各自成立
    //（提交前变异检查补：去掉任何一道，另一道仍要拦住字符串 "true"）。
    '{"type":"boolean","value":"true"}',
    '{"type":"boolean","value":"false"}',
    '{"type":"boolean","value":null}',
    '{"type":"boolean","value":[true]}',
    '{"type":"boolean","value":"Boolean"}',
    '{"type":"string","value":true}', // type 不是 "boolean"：类型标记说了算，value 是布尔也不算成功
    '{"type":"number","value":false}',
    '{"type":"string","value":"true"}', // addon 返回字符串 "true"（第四次独立复核第 6 条）
    '{"type":"string","value":"false"}',
    '{"type":"number","value":1}',
    '{"type":"undefined"}',
    '{"type":"object","value":{}}',
    '{"type":"throws"}',
    '{"type":"missing"}',
  ];
  for (const sample of bad) {
    assert.equal(parseSessionProbe(sample), null, sample);
  }
});

test("list_applications 会话契约：逐字拒绝、异常只给形状、探测结果必须是布尔", async () => {
  const { assertListApplicationsSessionContract } = await helper();
  const official = "OFFICIAL-FAIL-CLOSED-REASON";
  const contract = (interactive, outcome) =>
    assertListApplicationsSessionContract(interactive, outcome, official);
  assert.equal(contract(true, { apps: [{ pid: 1 }] }), "interactive");
  // 非交互：拒绝文案逐字相同 → 走非交互契约。
  assert.equal(
    contract(false, { error: new Error(`list_applications: ${official}`) }),
    "non-interactive",
  );
  // 非交互：文案不同 → 抛出，且报错里只有两侧长度、不含任何一侧文案原文（哨兵验证）。
  assert.throws(
    () => contract(false, { error: new Error("list_applications: LEAKED-REJECT-TEXT") }),
    (error) => {
      assert.match(error.message, /不逐字相同/);
      assert.match(error.message, /字符串\(\d+\)/);
      assert.equal(error.message.includes("LEAKED-REJECT-TEXT"), false);
      assert.equal(error.message.includes("OFFICIAL-FAIL-CLOSED-REASON"), false);
      return true;
    },
  );
  // 非交互：异常文案里夹带了官方片段但不是逐字相同（前缀、后缀各一种）→ 仍然抛出（提交前变异检查补：
  // 判断回到 includes(官方文案) 时这两种都被当成官方拒绝）。
  for (const message of [
    `prefix list_applications: ${official}`,
    `list_applications: ${official} (extra)`,
    `${official}`,
  ]) {
    assert.throws(
      () => contract(false, { error: new Error(message) }),
      (error) => {
        assert.match(error.message, /不逐字相同/);
        assert.equal(error.message.includes("OFFICIAL-FAIL-CLOSED-REASON"), false);
        return true;
      },
      message,
    );
  }
  // 交互：调用抛异常 → 报错只给白名单种类与文案长度。白名单外的 name（子类名）写 Error，
  // 原 name 与文案都不出现（第四次独立复核第 7 条）。
  const leaked = new Error("INTERACTIVE-LEAK-TEXT");
  leaked.name = "LeakedKind";
  assert.throws(
    () => contract(true, { error: leaked }),
    (error) => {
      assert.equal(
        error.message,
        `交互会话的 list_applications 抛出了异常（Error，文案 字符串(${leaked.message.length})）`,
      );
      assert.equal(error.message.includes("INTERACTIVE-LEAK-TEXT"), false);
      assert.equal(error.message.includes("LeakedKind"), false);
      return true;
    },
  );
  // 白名单内的种类原样保留（种类本身是安全的字面量），文案仍只给长度。
  const typed = new TypeError("TYPE-LEAK-TEXT");
  assert.throws(
    () => contract(true, { error: typed }),
    (error) => {
      assert.match(error.message, /（TypeError，文案 字符串\(\d+\)）/);
      assert.equal(error.message.includes("TYPE-LEAK-TEXT"), false);
      return true;
    },
  );
  // 探测结果不是布尔（含 null＝探测失败）→ 按探测失败处理：抛出，会话契约无从判定。
  for (const bad of ["true", "false", 1, 0, null, undefined]) {
    assert.throws(() => contract(bad, { apps: [{ pid: 1 }] }), /会话探测失败/, String(bad));
  }
  assert.throws(() => contract(true, { apps: null }), /未返回数组：null/);
});

test("隔离 worker 的 send 回调、error 事件与 fatal 只给形状", async () => {
  const { attachWorker } = await workerModule();
  // send 回调：Node 的原始报错（可能带模块路径）必须经 describeError——只给种类与文案长度。
  const sender = Object.assign(new EventEmitter(), {
    send: (message, callback) => {
      callback(new Error("SEND-LEAK-TEXT with module path"));
      return true;
    },
  });
  const senderWorker = attachWorker(sender, "官方");
  await assert.rejects(senderWorker.call("probeAccessibility"), (error) => {
    assert.match(error.message, /官方 addon worker：/);
    assert.match(error.message, /文案 字符串\(\d+\)/);
    assert.equal(error.message.includes("SEND-LEAK-TEXT"), false);
    return true;
  });
  // error 事件：同样经 describeError。
  const errorStub = new EventEmitter();
  errorStub.send = () => true;
  const errorWorker = attachWorker(errorStub, "我方");
  errorStub.emit("error", new Error("ERROR-EVENT-LEAK-TEXT"));
  await assert.rejects(errorWorker.call("isTrusted"), (error) => {
    assert.match(error.message, /文案 字符串\(\d+\)/);
    assert.equal(error.message.includes("ERROR-EVENT-LEAK-TEXT"), false);
    return true;
  });
  // fatal：子进程送回原始 Error，父进程打印处经 describeError（文案不进日志）。
  const fatalStub = new EventEmitter();
  fatalStub.send = () => true;
  const fatalWorker = attachWorker(fatalStub, "官方");
  fatalStub.emit("message", { fatal: new Error("FATAL-LEAK-TEXT") });
  await assert.rejects(fatalWorker.call("listApplications"), (error) => {
    assert.match(error.message, /addon 不可加载：/);
    assert.match(error.message, /文案 字符串\(\d+\)/);
    assert.equal(error.message.includes("FATAL-LEAK-TEXT"), false);
    return true;
  });
  // fatal 带错误码：形如 Node 错误码（大写下划线）的照旧给出——排查 addon 加载失败靠它；文案仍只给长度。
  const codedStub = new EventEmitter();
  codedStub.send = () => true;
  const codedWorker = attachWorker(codedStub, "我方");
  codedStub.emit("message", {
    fatal: new Error("FATAL-LEAK-TEXT"),
    code: "ERR_DLOPEN_FAILED",
  });
  await assert.rejects(codedWorker.call("listApplications"), (error) => {
    assert.match(
      error.message,
      /我方 addon worker：addon 不可加载（ERR_DLOPEN_FAILED）：Error（文案 字符串\(\d+\)/,
    );
    assert.equal(error.message.includes("FATAL-LEAK-TEXT"), false);
    return true;
  });
  // fatal 的 name 在白名单外（子类名可能带模块路径或界面内容）：种类写 Error，原 name 不进日志；种类与文案长度
  // 仍是 describeError 的写法（提交前变异检查补：把 name 直接拼进去时，白名单内的种类看不出差别）。
  for (const [name, kind] of [
    ["LeakedFatalKind", "Error"],
    ["C:\\USERS\\PATH-LEAK-ERROR", "Error"],
    ["TypeError", "TypeError"],
  ]) {
    const namedStub = new EventEmitter();
    namedStub.send = () => true;
    const namedWorker = attachWorker(namedStub, "官方");
    const fatal = new Error("FATAL-LEAK-TEXT");
    fatal.name = name;
    namedStub.emit("message", { fatal });
    await assert.rejects(namedWorker.call("listApplications"), (error) => {
      assert.match(
        error.message,
        new RegExp(`^官方 addon worker：addon 不可加载：${kind}（文案 字符串\\(\\d+\\)，不进日志`),
      );
      assert.equal(error.message.includes("LeakedFatalKind"), false);
      assert.equal(error.message.includes("PATH-LEAK"), false);
      assert.equal(error.message.includes("FATAL-LEAK-TEXT"), false);
      return true;
    });
  }
  // 形如错误码之外的 code（可能带路径）不给。
  const oddStub = new EventEmitter();
  oddStub.send = () => true;
  const oddWorker = attachWorker(oddStub, "官方");
  oddStub.emit("message", { fatal: new Error("FATAL-LEAK-TEXT"), code: "C:\\USERS\\PATH-LEAK" });
  await assert.rejects(oddWorker.call("listApplications"), (error) => {
    assert.match(error.message, /addon 不可加载：Error（/);
    assert.equal(error.message.includes("PATH-LEAK"), false);
    return true;
  });
});

test("helper 的会话契约报错是工具自己的结论性报错：fork E2E 入口原样打印；ESM 一侧与 CommonJS 一侧共用同一份登记表", async (t) => {
  const { reportFailure } = await forkTool();
  const { assertListApplicationsSessionContract } = await helper();
  const results = await parityResults();
  // ESM（能力套件、矩阵、worker）与 CommonJS（fork E2E、helper）拿到的是同一组函数、同一个登记表。
  const cjs = createRequire(import.meta.url)(
    "../native/reverse/parity/win-parity-isolated-errors.cjs",
  );
  assert.equal(results.isSuiteError, cjs.isSuiteError);
  assert.equal(results.describeError, cjs.describeError);
  assert.equal(results.suiteError, cjs.suiteError);
  const lines = [];
  const originalConsoleError = console.error;
  const originalExitCode = process.exitCode;
  console.error = (...args) => lines.push(args.join(" "));
  t.after(() => {
    console.error = originalConsoleError;
    process.exitCode = originalExitCode;
  });
  // 修复原因（2026-12-12，台账 114 第四轮返修，施工方集成时改）：本轮第一版里 helper 的报错是普通 Error，
  // 入口经 describeError 只能打印「种类与文案长度」——会话契约为什么不成立反而看不到。
  for (const [interactive, outcome] of [
    [null, { apps: [] }],
    [false, { apps: [] }],
    [false, { error: new Error("list_applications: SENTINEL-REJECT-TEXT") }],
    [true, { error: new TypeError("SENTINEL-INTERACTIVE-TEXT") }],
    [true, { apps: null }],
  ]) {
    let thrown;
    try {
      assertListApplicationsSessionContract(interactive, outcome, "OFFICIAL-FAIL-CLOSED-REASON");
      assert.fail("应当抛出");
    } catch (error) {
      thrown = error;
    }
    assert.equal(results.isSuiteError(thrown), true, String(interactive));
    reportFailure(thrown);
    // 结论原样进日志；两侧的异常文案与官方文案原文都不出现。
    assert.equal(lines.at(-1), `[e2e] FAIL: ${thrown.message}`);
    assert.equal(lines.at(-1).includes("SENTINEL"), false);
    assert.equal(lines.at(-1).includes("OFFICIAL-FAIL-CLOSED-REASON"), false);
    assert.doesNotMatch(lines.at(-1), /不进日志/);
  }
  // 种类与错误码：白名单外的 name 写 Error；形如 Node 错误码的才返回，其余 undefined。
  assert.equal(results.errorKind(Object.assign(new Error("x"), { name: "LeakedKind" })), "Error");
  assert.equal(results.errorKind(new RangeError("x")), "RangeError");
  assert.equal(results.errorKind(undefined), "Error");
  assert.equal(results.errorCode("ERR_DLOPEN_FAILED"), "ERR_DLOPEN_FAILED");
  assert.equal(results.errorCode("MODULE_NOT_FOUND"), "MODULE_NOT_FOUND");
  assert.equal(results.errorCode("C:\\USERS\\PATH-LEAK"), undefined);
  assert.equal(results.errorCode("lower_case"), undefined);
  assert.equal(results.errorCode(undefined), undefined);
});

test("fork E2E 入口的 FAIL 输出：结论性报错原样，其它异常只给种类与长度", async (t) => {
  const { reportFailure } = await forkTool();
  const { suiteError } = await parityResults();
  const lines = [];
  const originalConsoleError = console.error;
  const originalExitCode = process.exitCode;
  console.error = (...args) => lines.push(args.join(" "));
  t.after(() => {
    console.error = originalConsoleError;
    process.exitCode = originalExitCode;
  });
  // 其它异常（文案可能带路径或模块名）：只给种类与文案长度。
  reportFailure(new Error("ENTRY-LEAK-TEXT"));
  assert.match(lines.at(-1), /\[e2e\] FAIL: Error（文案 字符串\(\d+\)/);
  assert.equal(lines.at(-1).includes("ENTRY-LEAK-TEXT"), false);
  // 工具自己的结论性报错（suiteError，内部登记识别）：文案原样。
  reportFailure(suiteError("结论性失败文案"));
  assert.equal(lines.at(-1), "[e2e] FAIL: 结论性失败文案");
  assert.equal(process.exitCode, 1);
});
