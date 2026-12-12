// 矩阵工具的端到端用例：两份合成 addon 驱动真实的「起探针 → 写报告 → 读取 → 逐格比较」
//（native/reverse/parity-native-matrix.mjs 的 main，以及统一验收器走的「落盘报告原样交给 compareMatrixReports」）。
// 不加载真实 addon：探针按路径 require 的是普通 CommonJS 文件。
// 修复原因（2026-12-12，台账 114 第四轮返修，第四次独立复核第 3、4 条）：旧编码的报告按 JSON 文本比较，
// 多一个值为 undefined 的键会被抹平、抓窗 windowId 重复会被放过；这里让这几类差异经真实的报告文件走一遍，
// 证明新编码与逐格期望表在整条链路上成立。合成 addon 必须整份符合逐格期望表，否则「两份相同」的那一轮就过不了——
// 这同时说明期望表与一份按源码作答的实现逐格相容。
// 与 s1-parity-native-matrix.node-test.mjs、s1-parity-native-matrix-expectations.node-test.mjs 按主题分文件
//（测试文件 max-lines 的 800 行上限）。
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const reverse = "../native/reverse/";
const matrix = () => import(reverse + "parity-native-matrix.mjs");
const codec = () => import(reverse + "parity/win-parity-value-codec.mjs");
const parity = () => import(reverse + "parity/win-parity-isolated-results.mjs");
const PROBE = fileURLToPath(new URL(reverse + "probe-matrix.mjs", import.meta.url));
const runFile = promisify(execFile);

// 合成 addon 的全部导出：按源码的「门禁 → 实参校验」顺序作答——实参形态不符抛 TypeError，其余按逐格期望表返回
//（就绪状态恒为 UIA 就绪、交互会话）。variant 让「我方」的一份在某几个导出上偏离，用来验证报告经真实探针写出之后
// 比较工具抓得住。
const behaviour = (variant) => {
  const typeError = (message) => new TypeError(message);
  const number = (value) => typeof value === "number";
  const entry = () => ({
    pid: 101,
    bundle_id: "C:\\Windows\\explorer.exe",
    name: null,
    aumid: null,
    window_id: 1101,
    active: false,
  });
  const element = () => ({
    ref: "rt:3:1-2:generation:7",
    role: "List",
    title: null,
    value: null,
    bounds: [0, 0, 10, 10],
    enabled: true,
    focused: false,
    editable: false,
    actions: [],
    has_menu: false,
    ownerPid: 3,
  });
  const reject = async () => {
    throw typeError("bad arguments");
  };
  return {
    activateApplication: async () => false,
    activateApplicationByAumid: async () => null,
    applicationIconPngAsync: async () => null,
    applicationInfo: async (pid) => {
      if (!number(pid)) throw typeError("number expected");
      return null;
    },
    applicationInfoByAumid: async (aumid) => {
      if (typeof aumid !== "string") throw typeError("string expected");
      return null;
    },
    cancelInputHoldsForSession: async (session) => typeof session === "string",
    cancelPendingInputHolds: async () => true,
    captureApp: async (pid) => {
      if (!number(pid)) throw typeError("number expected");
      return null;
    },
    captureMonitorPngAsync: async () => ({ ok: false, error: "invalid_target" }),
    captureWindowImage: async () => null,
    captureWindowPngVerifiedAsync: async () => ({ ok: false, error: "invalid_target" }),
    // 不足 4 参抛 TypeError；clicks < 1 返回 false；末形态走到 PerformClick 时 cancel_all 已置位，返回 false。
    clickAtPoint: async (...args) => {
      if (args.length < 4 || typeof args[2] !== "string") throw typeError("bad arguments");
      return false;
    },
    cursorPoint: async () => ({ x: 1, y: 2 }),
    displays: async () => {
      const list = [{ id: 1, bounds: [0, 0, 10, 10], main: true, scale_factor: 1.5 }];
      if (variant === "scale") list[0].scale_factor = -1;
      return list;
    },
    dpiAwarenessInfo: async () => ({ awareness: 2, per_monitor_v2: true, scope: "thread" }),
    drag: reject,
    elementAtPoint: async (x, y) => {
      if (!number(x) || !number(y)) throw typeError("number expected");
      return element();
    },
    holdKeyGlobal: async (...args) => {
      if (args.length !== 2 || !number(args[1])) throw typeError("bad arguments");
      return false;
    },
    holdKeyGlobalAsync: reject,
    isFocusStealPrevented: async () => false,
    isInteractiveSession: async () => true,
    isScreenCaptureSupported: async () => false,
    isTargetElevated: async () => false,
    isTrusted: async () => true,
    keyDownGlobal: reject,
    keyUpGlobal: reject,
    listApplications: async () => {
      const list = [entry()];
      // 第四次独立复核第 3 条的第一个反例：多一个值为 undefined 的自有键（旧编码的 JSON 文本会把它丢掉）。
      if (variant === "undefined-key") list[0].extra = undefined;
      return list;
    },
    listWindows: async () => [],
    mouseDown: reject,
    mouseUp: reject,
    moveTo: reject,
    performAction: async (ref, action) => ({
      ok: false,
      axError: action === "press" ? "invalid_element" : "illegal_argument",
    }),
    // 非 string 抛 TypeError；空字符串解析不出按键，返回 false。
    pressKeyGlobal: async (...args) => {
      if (typeof args[0] !== "string") throw typeError("bad arguments");
      return args[0] !== "";
    },
    preventActivation: async () => false,
    probeAccessibility: async () => true,
    probeAccessibilityStatus: async () => ({ ok: true, axError: null }),
    processExecutablePath: async () => null,
    readClipboardTextAsync: async () => ({ ok: true, text: "SYNTHETIC-CLIPBOARD-CONTENT" }),
    readElement: async (ref) => {
      if (typeof ref !== "string") throw typeError("string expected");
      return element();
    },
    reenableActivation: async () => true,
    screenCaptureProbeWindows: async () => {
      const window = {
        windowId: 7,
        ownerPid: 101,
        layer: 0,
        ownerBundleId: "C:\\Windows\\explorer.exe",
        ownerName: "SYNTHETIC-WINDOW-TITLE",
        ownerActive: false,
        acceptsLeftMouseDown: true,
        title: "SYNTHETIC-WINDOW-TITLE",
        bounds: { x: 0, y: 0, width: 10, height: 10 },
        onScreen: true,
      };
      // 第四次独立复核第 4 条：抓窗 windowId 重复。
      return variant === "duplicate-window" ? [window, window] : [window];
    },
    screenCaptureStatus: async () => "unknown",
    scrollAt: reject,
    selectText: async () => ({ ok: false, axError: "illegal_argument" }),
    setFocused: async () => ({ ok: false, axError: "illegal_argument" }),
    setValue: async () => ({ ok: false, axError: "illegal_argument" }),
    startupError: async () => null,
    // 非 string 抛 TypeError；空文本发送数不等于总数，返回 false。
    typeTextGlobal: async (...args) => {
      if (typeof args[0] !== "string") throw typeError("bad arguments");
      return args[0] !== "";
    },
    writeClipboardTextAsync: async (text) => {
      if (typeof text !== "string") throw typeError("string expected");
      return { ok: true };
    },
  };
};

// 搭台：临时目录里放行为模块与合成 addon。addon(variant) 给出探针可以 require 的路径；
// probeReport(variant) 用真探针（另起一个 Node 进程）跑一遍目录，把落盘的报告原样读回来——统一验收器
//（tools/verify-win-alignment.mjs）就是这么拿到两侧报告的。
const stage = async (t, prefix) => {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const behaviours = join(dir, "behaviour.cjs");
  await writeFile(behaviours, `module.exports = ${behaviour.toString()};`);
  const addon = async (variant) => {
    const path = join(dir, `${variant}.cjs`);
    await writeFile(
      path,
      `module.exports = require(${JSON.stringify(behaviours)})(${JSON.stringify(variant)});`,
    );
    return path;
  };
  const { workerLaunch } = await parity();
  const probeReport = async (variant) => {
    const path = await addon(variant);
    const out = join(dir, `${variant}.json`);
    const { args, env } = workerLaunch(path);
    await runFile(process.execPath, [PROBE, ...args, out], { env, windowsHide: true });
    return JSON.parse(await readFile(out, "utf8"));
  };
  return { addon, probeReport };
};

test("B5 端到端：真探针写出的报告经读取与比较——两份相同的合成 addon 通过；我方多一个值为 undefined 的键、抓窗 windowId 重复、scale_factor 为负都判 DIFF，明细不带原文", async (t) => {
  const { addon } = await stage(t, "s1-matrix-e2e-");
  const orig = await addon("orig");
  const run = async (variant) => {
    const { main } = await matrix();
    const lines = [];
    const original = console.log;
    console.log = (line) => lines.push(String(line));
    try {
      const code = await main(
        {
          platform: "win32",
          env: { AX_NATIVE_ORIG: orig, AX_NATIVE_REBUILT: await addon(variant) },
        },
        (error) => lines.push(String(error)),
      );
      return { code, lines };
    } finally {
      console.log = original;
    }
  };
  const same = await run("same");
  assert.equal(same.code, 0, same.lines.join("\n"));
  assert.ok(same.lines.at(-1).startsWith("\n输入×输出矩阵（通过） ("), same.lines.at(-1));
  assert.equal(
    same.lines.some((line) => line.startsWith("DIFF")),
    false,
  );
  for (const [variant, name, expectation] of [
    ["undefined-key", "listApplications", "字段：extra"],
    ["duplicate-window", "screenCaptureProbeWindows", "[1] windowId 重复"],
    ["scale", "displays", "[0] scale_factor 应是有限的正数"],
  ]) {
    const { code, lines } = await run(variant);
    assert.equal(code, 1, `${variant}：${lines.join("\n")}`);
    const diffs = lines.filter((line) => line.startsWith("DIFF"));
    assert.equal(diffs.length, 1, `${variant}：${diffs.join("\n")}`);
    assert.ok(diffs[0].startsWith(`DIFF ${name}`), `${variant}：${diffs[0]}`);
    assert.ok(diffs[0].includes(expectation), `${variant}：${diffs[0]}`);
    // 明细不带原文：合成 addon 返回的窗口标题、可执行路径、剪贴板文本都不进输出。
    for (const secret of [
      "SYNTHETIC-WINDOW-TITLE",
      "explorer.exe",
      "SYNTHETIC-CLIPBOARD-CONTENT",
    ]) {
      assert.equal(lines.join("\n").includes(secret), false, `${variant}：${secret}`);
    }
  }
  // 参照物缺失：入口报结论性文案（不带路径），退出码 1。
  const { main } = await matrix();
  const errors = [];
  assert.equal(
    await main({ platform: "win32", env: { AX_NATIVE_ORIG: "" } }, (error) => errors.push(error)),
    1,
  );
  assert.match(errors[0], /官方参照物.*缺失/);
});

test("B5 验收器路径：真探针落盘的报告原样交给 compareMatrixReports——$encoding 不算未声明的导出，哪一侧缺了标记就拒绝并点明", async (t) => {
  const { probeReport } = await stage(t, "s1-matrix-e2e-verifier-");
  const [orig, rebuilt] = await Promise.all([probeReport("orig"), probeReport("scale")]);
  const { compareMatrixReports, readMatrixCatalog } = await matrix();
  const { isSuiteError } = await parity();
  const catalog = readMatrixCatalog(await readFile(PROBE, "utf8"));
  // 修复原因（2026-12-12，台账 114 第四轮返修，提交前的包内全量测试）：编码校验原先只在 main 读文件的
  // readMatrixReport 里，验收器这条路绕过了它——标记键被当成「未声明的导出」多出 1 条差异，旧编码的报告则被当成
  // 普通字符串去比。
  assert.deepEqual(compareMatrixReports(orig, orig, catalog), {
    cells: 123,
    expected: 123,
    diffs: [],
    exitCode: 0,
  });
  // 我方的 scale_factor 为负：恰好 1 格 DIFF，明细与 main 打印的是同一份。
  const compared = compareMatrixReports(orig, rebuilt, catalog);
  assert.equal(compared.diffs.length, 1, JSON.stringify(compared.diffs));
  assert.equal(compared.diffs[0].fn, "displays");
  assert.ok(
    compared.diffs[0].detail.endsWith("我方期望不满足：[0] scale_factor 应是有限的正数"),
    compared.diffs[0].detail,
  );
  assert.equal(compared.exitCode, 1);
  // 哪一侧缺了标记就拒绝，报错点明那一侧（验收器把这段文案写进证据门，不再只剩「未取到矩阵双侧 JSON 明细」）。
  const { ENCODING_KEY, REPORT_ENCODING } = await codec();
  assert.equal(orig[ENCODING_KEY], REPORT_ENCODING);
  const strip = (report) =>
    Object.fromEntries(Object.entries(report).filter(([key]) => key !== ENCODING_KEY));
  for (const [side, a, b] of [
    ["官方", strip(orig), rebuilt],
    ["我方", orig, strip(rebuilt)],
  ]) {
    assert.throws(
      () => compareMatrixReports(a, b, catalog),
      (error) =>
        isSuiteError(error) &&
        error.message.startsWith(`${side}矩阵报告的编码不是 ${REPORT_ENCODING}`),
      side,
    );
  }
});
