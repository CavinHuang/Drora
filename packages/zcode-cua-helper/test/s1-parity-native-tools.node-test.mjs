import assert from "node:assert/strict";
import { readFile, mkdir, mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

const reverse = "../native/reverse/";
const parity = () => import(reverse + "parity/win-parity-isolated-results.mjs");
const matrix = () => import(reverse + "parity-native-matrix.mjs");
const broker = async () => (await import("../tools/win-broker-full-e2e.cjs")).default;
const lifecycle = async () =>
  (await import(reverse + "parity/win-parity-isolated-helper.cjs")).default;
const source = (file) => readFile(new URL(file, import.meta.url), "utf8");

test("B1 只读入口不在宿主 require 两份 addon，且不引用旧机器路径", async () => {
  const script = await source(reverse + "parity-native.mjs");
  assert.doesNotMatch(script, /const (?:orig|rest) = req\(/);
  assert.doesNotMatch(script, /D:\/software|\.\.\/\.\.\/\.\.\/build\/Release/);
});

test("B1 官方参照物缺失时必须非零，显式路径失效不回退", async (t) => {
  const { resolveAddonPaths } = await parity();
  const dir = await mkdtemp(join(tmpdir(), "s1-paths-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const orig = join(dir, "official.node");
  const rebuilt = join(dir, "rebuilt.node");
  await writeFile(rebuilt, "synthetic rebuilt");
  const options = {
    platform: "win32",
    arch: "x64",
    env: { AX_NATIVE_ORIG: orig, AX_NATIVE_REBUILT: rebuilt },
  };
  await assert.rejects(resolveAddonPaths(dir, options), /官方参照物.*缺失/);
  await writeFile(orig, "synthetic official");
  assert.deepEqual(await resolveAddonPaths(dir, options), { orig, rebuilt });

  const defaults = {
    orig: join(dir, "baseline", "official-4.2.0-win-x64.node"),
    rebuilt: join(dir, "out", "x64", "Release", "ax_native_win.node"),
  };
  for (const file of Object.values(defaults)) {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, "synthetic path fixture");
  }
  assert.deepEqual(await resolveAddonPaths(dir, { ...options, env: {} }), defaults);
  options.env.AX_NATIVE_ORIG = join(dir, "missing.node");
  await assert.rejects(resolveAddonPaths(dir, options), /官方参照物.*缺失/);
  options.env.AX_NATIVE_ORIG = rebuilt;
  await assert.rejects(resolveAddonPaths(dir, options), /同一份/);
  await assert.rejects(resolveAddonPaths(dir, { ...options, platform: "darwin" }), /平台不支持/);
});

test("B1 隔离进程参数与环境只保留本侧路径", async () => {
  const { workerLaunch } = await parity();
  const env = {
    ax_native_orig: "orig",
    AX_NATIVE_REBUILT: "rebuilt",
    ZCODE_CUA_HELPER_ADDON: "rebuilt",
    NODE_OPTIONS: "--require=orig",
    KEEP: "yes",
  };
  assert.deepEqual(workerLaunch("orig", env), { args: ["orig"], env: { KEEP: "yes" } });
  assert.deepEqual(workerLaunch("rebuilt", env), { args: ["rebuilt"], env: { KEEP: "yes" } });
});

test("B2 两个布尔值类型相同也必须判错值，双方同错亦失败", async () => {
  const script = await source(reverse + "parity-native.mjs");
  assert.doesNotMatch(script, /ea === eb \|\| typeof ea === typeof eb/);
  const { expectedBoolean } = await parity();
  assert.equal(expectedBoolean(false, false, false), true);
  assert.equal(expectedBoolean(false, true, false), false);
  assert.equal(expectedBoolean(true, true, false), false);
  assert.equal(expectedBoolean(undefined, undefined, false), false);
  assert.equal(expectedBoolean(true, true, true), true);
});

test("B3 缺夹具显式入表：双侧都缺记 SKIP，只有一侧缺判 DIFF（默认模式也非零）", async () => {
  const script = await source(reverse + "parity-native.mjs");
  assert.doesNotMatch(script, /if \(a\.length && b\.length\)|if \(ea && eb\)/);
  // 结果种类（元素／带错误码的 axError／null）单独成行，先于夹具行比较。
  assert.match(script, /check\(\s*"elementAtPoint\(10,10\) outcome"/);
  const { fixtureChecks, summarizeChecks } = await parity();
  const checks = { role: (a, b) => a.role === b.role, bounds: () => true, ref: () => true };
  const bothMissing = fixtureChecks(null, null, checks);
  assert.deepEqual(
    bothMissing.map(({ status }) => status),
    ["SKIP", "SKIP", "SKIP"],
  );
  // 官方取到元素、我方返回 null 或 axError（或反过来）：两侧共用同一个桌面，只缺一侧是行为不一致，不是夹具不可得。
  // 修复原因（2026-12-12，台账 114 返修，第一次独立复核查出）：此前记 SKIP，CI 默认模式下 SKIP 不计退出码，单侧
  // 功能回归能过门；这条用例当时还把「默认模式退出 0」钉成了预期。
  const oneSided = [
    ...fixtureChecks({ role: "Edit" }, null, checks),
    ...fixtureChecks(null, { role: "Edit" }, checks),
  ];
  assert.ok(oneSided.every(({ status }) => status === "DIFF"), JSON.stringify(oneSided));
  assert.equal(summarizeChecks(oneSided, false).exitCode, 1);
  assert.equal(summarizeChecks(oneSided, true).exitCode, 1);
  const rows = fixtureChecks({ role: "Edit" }, { role: "Edit" }, checks).concat(bothMissing);
  assert.deepEqual(summarizeChecks(rows, true), { match: 3, diff: 0, skipped: 3, exitCode: 1 });
  assert.equal(summarizeChecks(rows, false).exitCode, 0);
  const mismatch = fixtureChecks({ role: "Edit" }, { role: "Window" }, checks);
  assert.equal(mismatch[0].status, "DIFF");
  assert.equal(summarizeChecks(mismatch, false).exitCode, 1);
});

test("B4 写路径将跳过入表、移除单侧兜底、只接受自建 PID", async () => {
  const script = await source(reverse + "parity-native-full.mjs");
  assert.doesNotMatch(
    script,
    /console\.log\("SKIP|shape \(fallback\)|process\.kill\(npPid\)|\/Notepad\|记事本\//,
  );
  const { findOwnedWindow } = await parity();
  const outsider = { ownerPid: 7, windowId: 70, title: "Notepad" };
  const bad = { ownerPid: 8, windowId: 0 };
  const owned = { ownerPid: 8, windowId: 80 };
  assert.equal(findOwnedWindow([outsider, bad, owned], 8), owned);
  assert.equal(findOwnedWindow([outsider, bad], 8), undefined);
  assert.equal(findOwnedWindow([{ windowId: 1 }], undefined), undefined);
});

const ret = (value) => ({ thrown: false, value: JSON.stringify(value) });
const cell = { f: { "[]": ret(false) } };
test("B5 矩阵按目录验格数，零格、漏格、双缺失均非零", async () => {
  const script = await source(reverse + "parity-native-matrix.mjs");
  assert.doesNotMatch(script, /123 格|\.matrix-[ab]\.json/);
  const { readMatrixCatalog, compareMatrixReports } = await matrix();
  const catalog = readMatrixCatalog("const matrix = {\n  f: [[]],\n};");
  assert.throws(() => readMatrixCatalog("const matrix = {};"), /目录/);
  assert.equal(compareMatrixReports(cell, cell, catalog).exitCode, 0);
  assert.equal(compareMatrixReports({}, {}, catalog).exitCode, 1);
  assert.equal(
    compareMatrixReports({ f: { missing: true } }, { f: { missing: true } }, catalog).exitCode,
    1,
  );
  assert.equal(compareMatrixReports(cell, {}, catalog).diffs.length, 1);
  const extra = { ...cell, g: { "[]": ret(false) } };
  assert.equal(compareMatrixReports(cell, extra, catalog).diffs.length, 1);
  assert.equal(compareMatrixReports(extra, cell, catalog).diffs.length, 1);
  const actual = readMatrixCatalog(await source(reverse + "probe-matrix.mjs"));
  assert.ok(Object.keys(actual).length > 1 && actual.elementAtPoint.includes("[1,2]"));
});

test("B5 动态格验证数值域、字段和稳定值而非容器类型", async () => {
  const { compareMatrixCell } = await matrix();
  const eq = (name, a, b) => compareMatrixCell(name, ret(a), ret(b));
  assert.equal(eq("cursorPoint", { x: 1, y: 2 }, { x: 3, y: 4 }), true);
  assert.equal(eq("cursorPoint", { x: 1 }, { x: 1 }), false);
  assert.equal(eq("cursorPoint", { x: 1, y: 2 }, { x: 300, y: 2 }), false);
  assert.equal(eq("elementAtPoint", { role: "Edit" }, { role: "Edit" }), false);
  assert.equal(eq("isTargetElevated", true, true), false);
  assert.equal(eq("isTargetElevated", false, false), true);
  assert.equal(eq("activateApplication", true, true), false);
  assert.equal(eq("activateApplicationByAumid", null, null), true);
  assert.equal(eq("listWindows", [], []), true);
  assert.equal(eq("listWindows", [{}], [{}]), false);
  assert.equal(eq("captureApp", {}, {}), false);
  assert.equal(
    eq("readClipboardTextAsync", { ok: true, text: "synthetic" }, { ok: true, text: "different" }),
    false,
  );
  assert.equal(
    eq("listApplications", [{ pid: 1, active: true }], [{ pid: 1, active: true }]),
    false,
  );
  assert.equal(eq("screenCaptureProbeWindows", [{ bounds: {} }], [{ bounds: {} }]), false);
  assert.equal(
    compareMatrixCell(
      "applicationIconPngAsync",
      { thrown: false, value: "Buffer(0)" },
      { thrown: false, value: "Buffer(0)" },
    ),
    false,
  );
});

test("B5 应用列表不计 CI runner 自身的进程，其余进出仍判错；DIFF 带两侧明细", async () => {
  const { CI_RUNNER_NOISE_PATTERN } = await parity();
  const { compareMatrixCell, compareMatrixReports, readMatrixCatalog } = await matrix();
  const eq = (name, a, b) => compareMatrixCell(name, ret(a), ret(b));
  const app = (pid, bundle_id) => ({
    pid,
    bundle_id,
    name: null,
    aumid: null,
    window_id: pid + 1000,
    active: false,
  });
  const explorer = app(101, "C:\\Windows\\explorer.exe");
  const hostedAgent = app(202, "D:\\a\\GitHub\\HostedComputeAgent\\hosted-compute-agent");
  const runnerListener = app(303, "C:\\actions-runner\\bin\\Runner.Listener.exe");
  const notepad = app(404, "C:\\Windows\\notepad.exe");
  assert.ok(CI_RUNNER_NOISE_PATTERN.test(hostedAgent.bundle_id));
  assert.ok(CI_RUNNER_NOISE_PATTERN.test(runnerListener.bundle_id));
  assert.ok(!CI_RUNNER_NOISE_PATTERN.test(explorer.bundle_id));
  // 修复原因（2026-12-12，台账 114 返修）：两个探针串行运行，runner 自己的辅助进程在两次枚举之间进出；
  // 原先要求投影完全相等，会把这类进出判成 DIFF（能力套件早有豁免，矩阵没有）。
  assert.equal(eq("listApplications", [explorer, hostedAgent], [explorer, runnerListener]), true);
  // 不是 runner 噪声的进程照旧：多出、缺少、字段不同都是差。
  assert.equal(eq("listApplications", [explorer, hostedAgent], [explorer, notepad]), false);
  assert.equal(eq("listApplications", [explorer, hostedAgent], [runnerListener]), false);
  assert.equal(
    eq("listApplications", [explorer, hostedAgent], [{ ...explorer, aumid: "x" }, runnerListener]),
    false,
  );
  // 一侧是 null（非交互会话的启动态门禁）而另一侧不是 → 差；两侧都是 null → 相等。
  assert.equal(eq("listApplications", null, [explorer]), false);
  assert.equal(eq("listApplications", [explorer], null), false);
  assert.equal(eq("listApplications", null, null), true);
  // DIFF 明细只为归因：应用列表给出两侧各自多出的条目（去掉 runner 噪声），其它格给出两侧原值。
  const catalog = readMatrixCatalog('const matrix = {\n  listApplications: [["x"]],\n  cursorPoint: [["x"]],\n};');
  const report = (list, cursor) => ({
    listApplications: { '["x"]': ret(list) },
    cursorPoint: { '["x"]': ret(cursor) },
  });
  const { diffs, exitCode } = compareMatrixReports(
    report([explorer, hostedAgent], null),
    report([explorer, runnerListener, notepad], null),
    catalog,
  );
  assert.equal(exitCode, 1);
  assert.deepEqual(
    diffs.map(({ fn }) => fn).sort(),
    ["cursorPoint", "listApplications"],
  );
  assert.equal(diffs.find(({ fn }) => fn === "listApplications").detail, "仅官方=[] 仅我方=[404:C:\\Windows\\notepad.exe]（已去掉 runner 噪声）");
  // 会话没有可用桌面时两侧 cursorPoint 都是 null：仍然判 DIFF（没有可观测对象，不记成通过或跳过），明细让原因一眼可见。
  assert.equal(diffs.find(({ fn }) => fn === "cursorPoint").detail, "orig=null rest=null");
  // 同一个进程在两侧行字段不同：它同时出现在两侧的「多出」里，明细点明是字段差而不是进程进出。
  const fieldDiff = compareMatrixReports(
    report([explorer, hostedAgent], { x: 1, y: 2 }),
    report([{ ...explorer, aumid: "Microsoft.Windows.Explorer" }, runnerListener], { x: 1, y: 2 }),
    catalog,
  );
  assert.equal(fieldDiff.diffs.length, 1);
  assert.equal(
    fieldDiff.diffs[0].detail,
    "仅官方=[101:C:\\Windows\\explorer.exe] 仅我方=[101:C:\\Windows\\explorer.exe]；同一进程两侧行字段不同=[101:C:\\Windows\\explorer.exe]（已去掉 runner 噪声）",
  );
  // 缺格的一侧没有明细，判定不受影响。
  const missing = compareMatrixReports(report([explorer], null), { cursorPoint: { '["x"]': ret(null) } }, catalog);
  assert.equal(missing.exitCode, 1);
  assert.equal(missing.diffs.find(({ fn }) => fn === "listApplications").detail, "");
});

test("B6 官方侧不得回退成我方件", async () => {
  const script = await source("../tools/win-broker-full-e2e.cjs");
  assert.doesNotMatch(
    script,
    /const origHelper = firstExisting\([\s\S]*?DEFAULT_REPO_HELPER,\s*\]\)/,
  );
  const { resolveBrokerPaths } = await broker();
  const dir = await mkdtemp(join(tmpdir(), "s1-broker-"));
  const opts = Object.fromEntries(
    ["electron", "origAddon", "rebuiltAddon", "rebuiltHelper"].map((k) => [k, join(dir, k)]),
  );
  try {
    await Promise.all(Object.values(opts).map((p) => writeFile(p, "synthetic")));
    await assert.rejects(resolveBrokerPaths(opts, {}), /orig-helper/);
    await assert.rejects(
      resolveBrokerPaths({ ...opts, origHelper: opts.rebuiltHelper }, {}),
      /同一份/,
    );
    const origHelper = join(dir, "origHelper");
    await writeFile(origHelper, "synthetic official");
    assert.equal((await resolveBrokerPaths({ ...opts, origHelper }, {})).origHelper, origHelper);
  } finally {
    await rm(dir, { force: true, recursive: true });
  }
});

test("B6 broker 覆盖清单对称，比较错误码、结果键和稳定值", async () => {
  const script = await source("../tools/win-broker-full-e2e.cjs");
  assert.doesNotMatch(script, /const sameOk = Boolean/);
  const { compareBrokerRows, normalizeBrokerReply } = await broker();
  const ok = (result) => ({ id: 1, ok: true, result });
  const err = (code) => ({ id: 1, ok: false, error: { code } });
  const orig = { read_element: ok({ value: "same", pid: 1 }), paste: err("a") };
  const rebuilt = { read_element: ok({ value: "same", pid: 2 }), paste: err("b"), click: ok({}) };
  const rows = compareBrokerRows(orig, rebuilt, { orig: { pid: 1 }, rebuilt: { pid: 2 } });
  const row = (method) => rows.find((r) => r.method === method);
  assert.equal(row("read_element").match, true);
  assert.equal(row("paste").match, false);
  assert.equal(row("click").match, false);
  assert.equal(row("press_key").status, "SKIP");
  assert.equal(
    compareBrokerRows({ paste: err("a") }, { paste: err("a") }, {}).find(
      (r) => r.method === "paste",
    ).match,
    false,
  );
  for (const result of [{ value: "overspill", pid: 2 }, { pid: 2 }]) {
    assert.equal(
      compareBrokerRows(
        orig,
        { read_element: ok(result) },
        { orig: { pid: 1 }, rebuilt: { pid: 2 } },
      )[rows.findIndex((r) => r.method === "read_element")].match,
      false,
    );
  }
  assert.notDeepEqual(
    normalizeBrokerReply("paste", err("a")),
    normalizeBrokerReply("paste", err("b")),
  );
});

test("B7 shutdown 仅 IPC 控制证据且必须自然 exit 0", async () => {
  const script = await source("../tools/e2e-fork-win.cjs");
  assert.doesNotMatch(script, /recordControl\(JSON.parse\(line\)\)|shutdown 控制消息（stdin/);
  const { recordHelperControl, shutdownEvidence } = await lifecycle();
  const protocol = "zcode-cua-windows-dev/v1";
  const messages = [];
  assert.equal(recordHelperControl(messages, { protocol: "other", type: "ready" }), false);
  assert.equal(recordHelperControl(messages, { protocol, type: "transport_ready" }), true);
  assert.equal(recordHelperControl(messages, { protocol, type: "transport_ready" }), false);
  assert.equal(recordHelperControl(messages, { protocol, type: "ready" }), true);
  assert.deepEqual(messages, ["transport_ready", "ready"]);
  assert.deepEqual(shutdownEvidence(true, { code: 0, signal: null }), {
    code: 0,
    signal: null,
    natural: true,
    pass: true,
  });
  for (const evidence of [
    shutdownEvidence(false, { code: 0, signal: null }),
    shutdownEvidence(true, null),
    shutdownEvidence(true, { code: 1, signal: null }),
    shutdownEvidence(true, { code: null, signal: "SIGKILL" }),
  ]) {
    assert.equal(evidence.pass, false);
  }
});

test("B1 入口处理参照物缺失，返回退出码 1", async () => {
  const { main } = await import(reverse + "parity-native.mjs");
  const errors = [];
  assert.equal(
    await main({ platform: "win32", env: { AX_NATIVE_ORIG: "" } }, (error) => errors.push(error)),
    1,
  );
  assert.match(errors[0], /官方参照物.*缺失/);
});

test("B5 有格值也不能掩盖报告里的 missing 标记", async () => {
  const { compareMatrixReports } = await matrix();
  const mixed = { f: { ...cell.f, missing: true } };
  assert.equal(compareMatrixReports(mixed, mixed, { f: ["[]"] }).exitCode, 1);
});

test("B6 同一空成功封套不能冒充认证、靶窗采集或写后回读", async () => {
  const { compareBrokerRows } = await broker();
  const ok = (result) => ({ ok: true, result });
  const a = {
    authenticate: ok({ authenticated: false }),
    application_info: ok({ pid: 1 }),
    list_applications: ok([]),
    list_windows: ok([]),
    capture_app_no_shot: ok({}),
    read_after_set: ok({ value: "old" }),
    read_after_paste: ok({ value: "e2e-fixture" }),
    read_after_type: ok({ value: " pasted-fixturee2e-fixture" }),
  };
  const rows = compareBrokerRows(a, a, { orig: { pid: 1, wid: 2 }, rebuilt: { pid: 1, wid: 2 } });
  for (const method of [
    "authenticate",
    "list_applications",
    "list_windows",
    "capture_app_no_shot",
    "read_after_set",
    "read_after_paste",
    "read_after_type",
  ]) {
    assert.equal(rows.find((r) => r.method === method).match, false, method);
  }
  const valid = {
    ...a,
    authenticate: ok({ authenticated: true }),
    read_after_set: ok({ value: "e2e-fixture" }),
  };
  const matches = compareBrokerRows(valid, valid, {})
    .filter((r) => r.match)
    .map((r) => r.method);
  assert.ok(matches.includes("authenticate") && matches.includes("read_after_set"));
});

test("B7 IPC send 同步异常仍记录失败和实际退出，清理不能记成自然退出", async () => {
  const { EventEmitter } = await import("node:events");
  const { watchHelperExit, shutdownHelper } = await lifecycle();
  const child = Object.assign(new EventEmitter(), {
    connected: true,
    send() {
      throw new Error("IPC 已断开");
    },
    kill(signal) {
      this.emit("exit", null, signal);
    },
  });
  const exit = await shutdownHelper(child, watchHelperExit(child), 50);
  assert.deepEqual(exit, { code: null, signal: "SIGKILL", natural: false, pass: false });
});

test("B6 仅归一化属于本侧靶窗的投递句柄和窗口原点", async () => {
  const { compareBrokerRows } = await broker();
  const window = (pid, wid, x, y) => ({
    ok: true,
    result: {
      dispatch_surface: { owner_pid: pid, actual_window_id: wid, presentation_window_id: wid },
      bounds: [x + 5, y + 10, 20, 30],
      target_verification_status: "matched",
    },
  });
  const a = { click: window(11, 21, 5, 10) };
  const b = { click: window(12, 22, 15, 20) };
  const fixtures = {
    orig: { pid: 11, wid: 21, bounds: [5, 10, 80, 80] },
    rebuilt: { pid: 12, wid: 22, bounds: [15, 20, 80, 80] },
  };
  const compare = () => compareBrokerRows(a, b, fixtures).find((r) => r.method === "click").match;
  assert.equal(compare(), true);
  b.click.result.dispatch_surface.actual_window_id = 23;
  assert.equal(compare(), false);
});

test("B6 两侧都有截图也必须具备 PNG 尺寸，记录归一保留差异", async () => {
  const { compareBrokerRows } = await broker();
  const shot = (pid, wid, width) => {
    const data = Buffer.alloc(24);
    data.writeBigUInt64BE(0x89504e470d0a1a0an, 0);
    data.write("IHDR", 12, "ascii");
    data.writeUInt32BE(width, 16);
    data.writeUInt32BE(60, 20);
    return {
      ok: true,
      result: {
        app: { pid },
        window: { window_id: wid },
        elements: [{}],
        screenshot: { format: "png", data: data.toString("base64") },
      },
    };
  };
  const a = { capture_app_with_shot: shot(11, 21, 80) };
  const fixtures = { orig: { pid: 11, wid: 21 }, rebuilt: { pid: 12, wid: 22 } };
  const compare = (width) =>
    compareBrokerRows(a, { capture_app_with_shot: shot(12, 22, width) }, fixtures).find(
      (r) => r.method === "capture_app_with_shot",
    ).match;
  assert.equal(compare(80), true);
  assert.equal(compare(0), false);
  assert.equal(compare(81), false);
});
