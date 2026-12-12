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
  // 「结果种类」整体比较（2026-12-12，台账 114 第二轮返修，第二次独立复核查出）：上一轮只把错误码转成字符串比较，
  // 下面四种差异都会判成 MATCH、随后夹具行记 SKIP、默认模式退出 0。用例直接调用比较函数，不再只做源码匹配。
  const { sameElementOutcome, elementOutcomeKind } = await parity();
  const axError = { ok: false, axError: "invalid_target" };
  assert.equal(elementOutcomeKind(null), "null");
  assert.equal(elementOutcomeKind(undefined), "undefined");
  assert.equal(elementOutcomeKind(axError), "axError");
  assert.equal(elementOutcomeKind({ axError: null }), "axError"); // 有 axError 键就算错误封套，不看真值
  assert.equal(elementOutcomeKind({ ref: "rt:1:2" }), "element");
  for (const [label, orig, rebuilt] of [
    ["缺 ok", axError, { axError: "invalid_target" }],
    ["错误码是数组", axError, { ok: false, axError: ["invalid_target"] }],
    ["ok 真假不同", axError, { ok: true, axError: "invalid_target" }],
    ["错误码不同", axError, { ok: false, axError: "ax_unavailable" }],
    ["null 对 undefined", null, undefined],
    ["封套对 null", axError, null],
    ["元素对封套", { ref: "rt:1:2" }, axError],
    ["多出一个键", axError, { ...axError, extra: 1 }],
    // 第三轮返修（2026-12-12，台账 114）：返回值整体序列化后逐字比较，键序也算差（只量不改的批次 r117 实测两侧键序相同）。
    ["键序不同", axError, { axError: "invalid_target", ok: false }],
  ]) {
    assert.equal(sameElementOutcome(orig, rebuilt), false, label);
    assert.equal(sameElementOutcome(rebuilt, orig), false, `${label}（反过来）`);
  }
  assert.equal(sameElementOutcome(null, null), true);
  assert.equal(sameElementOutcome(undefined, undefined), true);
  assert.equal(sameElementOutcome(axError, { ok: false, axError: "invalid_target" }), true);
  // 两侧都是元素时这一行只看种类，字段交给整体比较的夹具行。
  assert.equal(sameElementOutcome({ ref: "rt:1:2" }, { ref: "rt:9:9" }), true);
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

const win = (windowId, extra = {}) => ({
  windowId,
  ownerPid: 8,
  layer: 0,
  ownerBundleId: "synthetic.bundle",
  ownerName: null,
  ownerActive: false,
  acceptsLeftMouseDown: true,
  title: null,
  bounds: { x: 0, y: 0, width: 10, height: 10 },
  onScreen: true,
  ...extra,
});
const el = (extra = {}) => ({
  ref: "rt:3:0x1:Window:generation:7",
  role: "Edit",
  title: null,
  value: null,
  bounds: [0, 0, 1, 1],
  enabled: true,
  focused: false,
  editable: true,
  actions: [],
  ...extra,
});
test("B5 每一格比的是返回值本身：数值、字段、键序、顺序都算差；只给非法实参的格另钉期望值与形态", async () => {
  const { compareMatrixCell } = await matrix();
  const eq = (name, a, b) => compareMatrixCell(name, ret(a), ret(b));
  // 修复原因（2026-12-12，台账 114 第三轮返修，第三次独立复核查出）：这些格原先各有容忍点——光标 ±80 像素以内的差、
  // 应用列表只比 pid／bundle_id／aumid 与键名、抓窗探针只比 4 个字段并容忍 1 个对称瞬态差、元素只保证形态——官方与我方
  // 返回值不同照样过门。现在归一后整体序列化，逐字相等才算相等。
  assert.equal(eq("cursorPoint", { x: 1, y: 2 }, { x: 1, y: 2 }), true);
  assert.equal(eq("cursorPoint", { x: 1, y: 2 }, { x: 3, y: 4 }), false);
  assert.equal(eq("cursorPoint", { x: 1, y: 2 }, { x: 81, y: 2 }), false);
  assert.equal(eq("cursorPoint", { x: 1 }, { x: 1 }), false); // 形态断言：坐标必须有限
  assert.equal(eq("cursorPoint", null, null), false); // 没有可观测对象，不记成通过
  assert.equal(eq("displays", [{ id: 1, scale_factor: 1.5 }], [{ id: 1, scale_factor: 1.5 }]), true);
  assert.equal(eq("displays", [{ id: 1, scale_factor: 1.5 }], [{ id: 1, scale_factor: 1.51 }]), false);
  assert.equal(
    eq("displays", [{ id: 1, bounds: [0, 0, 10.4, 10] }], [{ id: 1, bounds: [0, 0, 10, 10] }]),
    false,
  );
  assert.equal(
    eq("displays", [{ id: 1, scale_factor: 1.5 }], [{ scale_factor: 1.5, id: 1 }]),
    false,
  ); // 键序
  assert.equal(eq("elementAtPoint", el(), el()), true);
  // 只归一 ref 的 generation 计数与 ptr 地址。
  assert.equal(eq("elementAtPoint", el(), el({ ref: "rt:3:0x1:Window:generation:8" })), true);
  // 降级路径的真实格式：ptr:<属主进程 pid>:<指针>:generation:<n>（%p 在 Windows 上是不带 0x 的大写十六进制）。
  assert.equal(
    eq(
      "elementAtPoint",
      el({ ref: "ptr:1234:00007FFA1B2C3D4E:generation:3" }),
      el({ ref: "ptr:1234:00007FFA9A8B7C6D:generation:4" }),
    ),
    true,
  );
  assert.equal(
    eq(
      "elementAtPoint",
      el({ ref: "ptr:5:0xABC:Window:generation:7" }),
      el({ ref: "ptr:5:0xDEF:Window:generation:9" }),
    ),
    true,
  );
  // 指针之后还有别的段时照样比：第一版的指针正则是贪婪的，这两种差异都会被抹平。
  assert.equal(
    eq(
      "elementAtPoint",
      el({ ref: "ptr:5:0xABC:Window:generation:7" }),
      el({ ref: "ptr:5:0xDEF:Edit:generation:7" }),
    ),
    false,
  );
  assert.equal(
    eq(
      "elementAtPoint",
      el({ ref: "ptr:1234:00007FFA1B2C3D4E:generation:3" }),
      el({ ref: "ptr:1234:00007FFA1B2C3D4E" }),
    ),
    false,
  );
  assert.equal(eq("elementAtPoint", el(), el({ ref: "rt:4:0x1:Window:generation:7" })), false);
  // 第三次独立复核第 3 条：夹具行原先只比键名、role、bounds 与 ref 形态，下面这些字段的回归都能过门。
  for (const [label, extra] of [
    ["value", { value: "SYNTHETIC" }],
    ["title", { title: "SYNTHETIC" }],
    ["enabled", { enabled: false }],
    ["focused", { focused: true }],
    ["editable", { editable: false }],
    ["actions", { actions: ["press"] }],
    ["has_menu", { has_menu: true }],
  ]) {
    assert.equal(eq("elementAtPoint", el(), el(extra)), false, label);
    assert.equal(eq("elementAtPoint", el(extra), el()), false, `${label}（反过来）`);
  }
  assert.equal(eq("elementAtPoint", { role: "Edit" }, { role: "Edit" }), false); // 形态断言
  assert.equal(eq("elementAtPoint", null, null), true);
  assert.equal(eq("elementAtPoint", { ok: false, axError: "invalid_target" }, { ok: false, axError: "invalid_target" }), true);
  assert.equal(eq("elementAtPoint", { ok: false, axError: "failure" }, { ok: false, axError: "failure" }), false); // 错误码断言
  assert.equal(eq("screenCaptureProbeWindows", [win(7)], [win(7)]), true);
  for (const [label, extra] of [
    ["title", { title: "SYNTHETIC", ownerName: "SYNTHETIC" }],
    ["ownerActive", { ownerActive: true }],
    ["bounds", { bounds: { x: 0, y: 0, width: 11, height: 10 } }],
    ["layer", { layer: 1 }],
    ["acceptsLeftMouseDown", { acceptsLeftMouseDown: false }],
    ["ownerBundleId", { ownerBundleId: "synthetic.other" }],
    ["ownerPid", { ownerPid: 9 }],
  ]) {
    assert.equal(eq("screenCaptureProbeWindows", [win(7)], [win(7, extra)]), false, label);
  }
  // W5 撤掉：两侧各有一个对方没有的窗口，原先容忍为「对称瞬态差」。
  assert.equal(eq("screenCaptureProbeWindows", [win(7), win(8)], [win(7), win(9)]), false);
  assert.equal(eq("screenCaptureProbeWindows", [win(7), win(8)], [win(8), win(7)]), false); // 顺序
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
  // 探针把返回值写成文本：undefined 写成 "undefined"、顶层 Buffer 写成 "Buffer(n)"，不是 JSON。undefined 按原样比；
  // Buffer 只记了字节数、内容无从比较，一律判不过（原先字节数相同就过门）；带期望值断言的导出两种都不接受。
  const raw = (name, a, b) =>
    compareMatrixCell(name, { thrown: false, value: a }, { thrown: false, value: b });
  assert.equal(raw("startupError", "undefined", "undefined"), true);
  assert.equal(raw("startupError", "undefined", "null"), false);
  assert.equal(raw("startupError", "Buffer(0)", "Buffer(0)"), false);
  assert.equal(raw("startupError", "Buffer(0)", "Buffer(1)"), false);
  assert.equal(raw("applicationIconPngAsync", "Buffer(0)", "Buffer(0)"), false);
  assert.equal(raw("applicationIconPngAsync", "undefined", "undefined"), false);
});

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
const underRunneradmin = app(505, "C:\\Users\\runneradmin\\AppData\\Local\\Programs\\app\\app.exe");

test("B5 应用列表严格恒等：runner 进程被漏掉、同一进程字段不同都判错；DIFF 明细只给 PID 与形状，不含原值", async () => {
  const { CI_RUNNER_NOISE_PATTERN } = await parity();
  const { compareMatrixCell, compareMatrixReports, readMatrixCatalog } = await matrix();
  const eq = (name, a, b) => compareMatrixCell(name, ret(a), ret(b));
  assert.ok(CI_RUNNER_NOISE_PATTERN.test(hostedAgent.bundle_id));
  assert.ok(CI_RUNNER_NOISE_PATTERN.test(underRunneradmin.bundle_id));
  assert.ok(!CI_RUNNER_NOISE_PATTERN.test(explorer.bundle_id));
  // 两侧完全相同（含 runner 进程）→ 相等；顺序不同也是差（2026-12-12，台账 114 第三轮返修：原先把投影排序后再比）。
  assert.equal(eq("listApplications", [explorer, hostedAgent], [explorer, hostedAgent]), true);
  assert.equal(eq("listApplications", [explorer, hostedAgent], [hostedAgent, explorer]), false);
  // 第三次独立复核第 2 条：投影只比 pid、bundle_id、aumid 与键名，下面三个字段的回归原先都能过门。
  for (const [label, extra] of [
    ["window_id", { window_id: 9999 }],
    ["active", { active: true }],
    ["name", { name: "SYNTHETIC NAME" }],
  ]) {
    assert.equal(eq("listApplications", [explorer], [{ ...explorer, ...extra }]), false, label);
  }
  // 修复原因（2026-12-12，台账 114 第二轮返修，第二次独立复核查出）：上一轮为了抗 runner 进出，把命中 runner 模式的条目
  // 从两侧都摘掉再比，下面这些真实差异都会放行（那条模式还匹配整个 runneradmin 账户目录）。现在严格恒等，不设豁免。
  assert.equal(eq("listApplications", [explorer, hostedAgent], [explorer]), false); // 我方漏掉一条 runner 进程
  assert.equal(eq("listApplications", [explorer, hostedAgent], [explorer, runnerListener]), false); // runner 进程换了
  assert.equal(eq("listApplications", [explorer, hostedAgent], [hostedAgent]), false); // 我方漏掉一个普通进程
  assert.equal(
    eq("listApplications", [explorer, runnerListener], [explorer, { ...runnerListener, aumid: "x" }]),
    false,
  );
  assert.equal(
    eq("listApplications", [explorer, runnerListener], [explorer, { ...runnerListener, extra: 1 }]),
    false,
  );
  assert.equal(eq("listApplications", [explorer, underRunneradmin], [explorer]), false);
  // 一侧是 null（非交互会话的启动态门禁）而另一侧不是 → 差；两侧都是 null → 相等。
  assert.equal(eq("listApplications", null, [explorer]), false);
  assert.equal(eq("listApplications", [explorer], null), false);
  assert.equal(eq("listApplications", null, null), true);
  // DIFF 明细只为归因：应用列表只给 PID、标出 runner 进程，其它格只描述形状。
  const catalog = readMatrixCatalog(
    'const matrix = {\n  listApplications: [["x"]],\n  cursorPoint: [["x"]],\n  readClipboardTextAsync: [["x"]],\n  readElement: [["x"]],\n};',
  );
  const report = (cells) =>
    Object.fromEntries(Object.entries(cells).map(([name, value]) => [name, { '["x"]': ret(value) }]));
  const details = (a, b) => {
    const { diffs, exitCode } = compareMatrixReports(report(a), report(b), catalog);
    assert.equal(exitCode, 1);
    return Object.fromEntries(diffs.map(({ fn, detail }) => [fn, detail]));
  };
  // 我方漏掉一条 runner 进程：明细把它标出来，并提示可能只是两次探测之间的进出（判定仍是 DIFF）。
  assert.equal(
    details({ listApplications: [explorer, hostedAgent] }, { listApplications: [explorer] }).listApplications,
    "仅官方=[202（runner 进程）] 仅我方=[]（严格恒等，不豁免；多出的只有 runner 进程，可能是两次探测之间的进出，重跑确认）",
  );
  // 同一个 PID 两侧行字段不同：只报「字段不同」与字段名，不算进程进出，也不附带「可能是进程进出」的提示
  //（第三次独立复核第 7 条：原先两句话会同时出现）。字段的原值（这里是可执行路径）不进明细。
  assert.equal(
    details({ listApplications: [explorer, runnerListener] }, { listApplications: [{ ...explorer, aumid: "x" }, runnerListener] })
      .listApplications,
    "仅官方=[] 仅我方=[]；同一进程两侧行字段不同=[101]（字段：aumid）（严格恒等，不豁免）",
  );
  const renamed = details(
    { listApplications: [explorer, hostedAgent] },
    { listApplications: [{ ...explorer, name: "SYNTHETIC NAME" }, hostedAgent] },
  ).listApplications;
  assert.equal(renamed, "仅官方=[] 仅我方=[]；同一进程两侧行字段不同=[101]（字段：name）（严格恒等，不豁免）");
  assert.equal(renamed.includes("SYNTHETIC"), false);
  const reordered = details(
    { listApplications: [explorer, hostedAgent] },
    { listApplications: [hostedAgent, explorer] },
  ).listApplications;
  assert.equal(reordered, "仅官方=[] 仅我方=[]；两侧条目相同但顺序不同（严格恒等，不豁免）");
  // 字段不同的是 runner 进程时：只报「字段不同」，不附带「可能是两次探测之间的进出」。
  const runnerChanged = details(
    { listApplications: [explorer, hostedAgent] },
    { listApplications: [explorer, { ...hostedAgent, aumid: "x" }] },
  ).listApplications;
  assert.equal(
    runnerChanged,
    "仅官方=[] 仅我方=[]；同一进程两侧行字段不同=[202]（字段：aumid）（严格恒等，不豁免）",
  );
  // 会话没有可用桌面时两侧 cursorPoint 都是 null：仍然判 DIFF（没有可观测对象，不记成通过或跳过）。
  const desktopless = details({ cursorPoint: null }, { cursorPoint: null });
  assert.equal(desktopless.cursorPoint, "两侧返回值相同，但不满足这一格的期望值断言");
  // 第二次独立复核第 3 条：明细原先复述原值，会把剪贴板文本、元素值、可执行路径写进 CI 日志。现在只描述形状。
  const secret = "SYNTHETIC-CLIPBOARD-CONTENT";
  const shapes = details(
    {
      cursorPoint: { x: 1, y: 2 },
      readClipboardTextAsync: { ok: true, text: secret },
      readElement: { role: "Edit", value: secret, title: secret, axError: null },
    },
    {
      cursorPoint: null,
      readClipboardTextAsync: { ok: true, text: "short" },
      readElement: null,
    },
  );
  // 明细给字段路径与形状：数字与布尔给原值，字符串只给长度。
  assert.equal(shapes.cursorPoint, "差异 1 处：官方 对象(2 键)／我方 null");
  assert.equal(shapes.readClipboardTextAsync, "差异 1 处：text（官方 字符串(27)／我方 字符串(5)）");
  assert.equal(shapes.readElement, "差异 1 处：官方 对象(4 键)／我方 null");
  // error／axError 键下形如错误码的值给原值（原生源码里的错误码都是小写字母、数字、下划线）；其它形态只给长度——
  // 畸形返回塞进这两个键的路径、带空格的句子不会进日志。
  const path = "C:\\Users\\synthetic\\secret-file.txt";
  const codes = details(
    { readElement: { axError: "invalid_target", error: path } },
    { readElement: { axError: "ax_unavailable", error: "unavailable" } },
  );
  assert.equal(
    codes.readElement,
    `差异 2 处：axError（官方 invalid_target／我方 ax_unavailable）、error（官方 字符串(${path.length})／我方 unavailable）`,
  );
  assert.equal(codes.readElement.includes("secret-file"), false);
  // 窗口列表按 windowId 对齐：给「仅官方」「仅我方」与字段不同的窗口及其字段名，标题只给长度。
  const { describeDiff } = await parity();
  assert.equal(
    describeDiff(
      [win(7, { title: "SYNTHETIC TITLE", ownerName: "SYNTHETIC TITLE" }), win(8)],
      [win(7, { title: "another title", ownerName: "another title" }), win(9)],
    ),
    "仅官方 windowId=[8] 仅我方 windowId=[9]；字段不同的窗口 [windowId 7：ownerName、title]",
  );
  assert.equal(
    describeDiff([win(8), win(7)], [win(7), win(8)]),
    "仅官方 windowId=[] 仅我方 windowId=[]；两侧条目相同但顺序不同",
  );
  assert.equal(describeDiff([win(7)], [win(7, { ownerActive: true })]), "仅官方 windowId=[] 仅我方 windowId=[]；字段不同的窗口 [windowId 7：ownerActive]");
  assert.equal(describeDiff([win(7)], [win(7)]), "");
  for (const detail of Object.values(shapes)) assert.equal(detail.includes(secret), false, detail);
  for (const detail of Object.values(details({ listApplications: [explorer, notepad] }, { listApplications: [explorer] }))) {
    assert.equal(/explorer\.exe|notepad\.exe|Windows/.test(detail), false, detail);
  }
  // 第二次独立复核第 7 条：应用列表里有非法条目（如 [null]）时原先明细抛 TypeError、遮住汇总；现在判差并写明哪一侧有几项。
  // 这一组只声明 listApplications 一格，断言「只有这一格判差」。
  const listOnly = readMatrixCatalog('const matrix = {\n  listApplications: [["x"]],\n};');
  for (const [a, b, expected] of [
    [[null], [explorer], "官方：1 项里有 1 项不是应用条目；我方：1 项里有 0 项不是应用条目"],
    [[explorer, null], [explorer], "官方：2 项里有 1 项不是应用条目；我方：1 项里有 0 项不是应用条目"],
    [[explorer], "oops", "官方：1 项里有 0 项不是应用条目；我方：字符串(4)"],
  ]) {
    const { diffs, exitCode } = compareMatrixReports(report({ listApplications: a }), report({ listApplications: b }), listOnly);
    assert.equal(exitCode, 1);
    assert.equal(diffs.length, 1);
    assert.equal(diffs[0].detail, expected);
  }
  // 缺格的一侧没有明细，判定不受影响。
  const missing = compareMatrixReports(report({ listApplications: [explorer] }), { cursorPoint: { '["x"]': ret(null) } }, catalog);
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

test("B7 工具冒烟的会话契约：探测失败即失败；非交互必须以官方文案逐字拒绝；交互必须返回数组", async () => {
  const { assertListApplicationsSessionContract } = await lifecycle();
  const reason =
    "requires a native AX/CGEvent backend that is not implemented in the Electron backend yet; SYNTHETIC REST";
  const official = new Error(`list_applications: ${reason}`);
  const contract = (interactive, outcome) =>
    assertListApplicationsSessionContract(interactive, outcome, reason);
  assert.equal(contract(true, { apps: [{ pid: 1 }] }), "interactive");
  // 修复原因（2026-12-12，台账 114 第二轮返修，第二次独立复核查出）：e2e-fork-win.cjs 只在 list_applications 抛异常的分支里
  // 核对「非交互必须按官方文案拒绝」；探测明确是 non-interactive 而调用返回了应用数组时，照样 pass:true。
  assert.throws(() => contract(false, { apps: [{ pid: 1 }] }), /非交互会话.*fail-closed 拒绝.*长度 1 的数组/);
  assert.throws(() => contract(false, { apps: [] }), /非交互会话.*fail-closed 拒绝.*长度 0 的数组/);
  assert.throws(() => contract(false, { apps: null }), /非交互会话.*fail-closed 拒绝.*实际返回了null/);
  assert.equal(contract(false, { error: official }), "non-interactive");
  // 第三轮返修（第三次独立复核查出）：探测失败返回 null 时纯函数原先接受数组——非交互会话若恰好探测失败，
  // 伪造的应用数组仍能通过。现在探测失败即判失败，不看调用结果。
  for (const outcome of [{ apps: [{ pid: 1 }] }, { apps: [] }, { error: official }, {}]) {
    assert.throws(() => contract(null, outcome), /会话探测失败/);
  }
  // 已探明非交互时，拒绝文案原先用 includes(前缀) 判断：夹带官方片段的其它异常也会被当成官方拒绝。现在必须逐字相同。
  for (const [label, error] of [
    ["后面多了一句", new Error(`list_applications: ${reason} extra`)],
    ["前面多了一段", new Error(`prefix list_applications: ${reason}`)],
    ["方法名不同", new Error(`list_windows: ${reason}`)],
    ["文案不是字符串", { message: undefined }],
  ]) {
    assert.throws(
      () => contract(false, { error }),
      /拒绝文案与官方 fail-closed 文案不逐字相同/,
      label,
    );
  }
  // 交互：不得抛异常，必须返回数组。错误信息只描述形状，不复述异常文案与应用清单。
  const failureText = "SYNTHETIC FAILURE TEXT";
  assert.throws(
    () => contract(true, { error: new Error(failureText) }),
    (error) => {
      assert.equal(
        error.message,
        `交互会话的 list_applications 抛出了异常（Error，文案 字符串(${failureText.length})）`,
      );
      assert.equal(error.message.includes("SYNTHETIC"), false);
      return true;
    },
  );
  assert.throws(() => contract(true, { apps: null }), /未返回数组：null/);
  assert.throws(() => contract(true, { apps: { ok: true } }), /未返回数组：object/);
  assert.throws(() => contract(true, {}), /未返回数组：undefined/);
  // 工具里两个分支都走这个纯函数；官方文案取自被 fork 的入口文件，探测结果先打进日志。
  const script = await source("../tools/e2e-fork-win.cjs");
  assert.match(
    script,
    /assertListApplicationsSessionContract\(\s*interactive,\s*outcome,\s*readFailClosedReason\(/,
  );
  assert.match(script, /step\(\s*`session-probe: isInteractiveSession=/);
  assert.doesNotMatch(script, /FAIL_CLOSED_REASON_PREFIX|message\.includes\(|failClosed\b|apps = undefined|apps !== undefined/);
  // 入口文件里的声明与源码里的常量一致，工具读的是入口文件里的那一份。
  const { readFailClosedReason } = (await import("../tools/e2e-fork-win.cjs")).default;
  const bundle = await source("../runtime/cua-helper/dist/windows-helper.js");
  const ts = await source("../src/broker/server/electronNativeBackendTypes.ts");
  const fromTs = /export var FAIL_CLOSED_REASON =\s*("(?:[^"\\]|\\.)*");/.exec(ts)?.[1];
  assert.ok(fromTs, "源码里找不到 FAIL_CLOSED_REASON");
  assert.equal(readFailClosedReason(bundle), JSON.parse(fromTs));
  assert.throws(() => readFailClosedReason("var OTHER = 1;\n"), /找不到 FAIL_CLOSED_REASON/);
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
