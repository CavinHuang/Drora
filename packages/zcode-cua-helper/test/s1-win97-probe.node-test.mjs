import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { runSpecCase, WIN97_SPECS } from "../native/reverse/probe-matrix-win97.mjs";
import { ser } from "../native/reverse/parity/parity-typed.mjs";
import * as probe from "../native/reverse/probe-matrix-win97.mjs";

const result = (value, kind = "sync_return") => ({ ok: true, kind, value: ser(value) });
const skip = { ok: false, kind: "skipped", reason: "fixture unavailable" };
const pair = (orig, rebuilt) => ({ orig, rebuilt });
const spec = (name) => WIN97_SPECS.find((entry) => entry.name === name);
const run = (name, tc, orig, rebuilt = orig) =>
  runSpecCase({ call: async () => pair(orig, rebuilt) }, spec(name), tc, "diff");

test("A1 窗口归属字段变化逐值判 DIFF", async () => {
  const entry = {
    pid: 12,
    name: "fixture",
    bundle_id: "fixture.exe",
    aumid: null,
    active: true,
    window_id: 101,
  };
  const tc = spec("applicationInfo").cases.find((c) => c.label === "explorer-pid");
  const engine = (rebuilt) => ({
    sequence: async () => pair({ steps: [result(entry)] }, { steps: [result(rebuilt)] }),
  });
  assert.equal(
    (await runSpecCase(engine(entry), spec("applicationInfo"), tc, "diff")).status,
    "MATCH",
  );
  for (const [key, value] of Object.entries({
    pid: 13,
    name: "other",
    bundle_id: "other.exe",
    aumid: "other!App",
    active: false,
    window_id: 102,
  })) {
    assert.equal(
      (await runSpecCase(engine({ ...entry, [key]: value }), spec("applicationInfo"), tc, "diff"))
        .status,
      "DIFF",
      key,
    );
  }
});

test("A1 实际掩码记录路径、原值和依据，缺键与同跳过不虚增", async () => {
  const tc = {
    label: "generation",
    compare: { volatileKeys: new Set(["window_generation", "producer_id"]) },
  };
  const row = await run(
    "applicationInfo",
    tc,
    result({ window_generation: 2 }),
    result({ window_generation: 3 }),
  );
  assert.equal(row.status, "MATCH");
  assert.equal(row.steps[0].masks.length, 1);
  assert.match(row.steps[0].masks[0].reason, /代数/);
  assert.deepEqual(row.steps[0].masks[0].official, ser(2));
  assert.deepEqual(row.steps[0].masks[0].rebuilt, ser(3));
  assert.deepEqual((await run("applicationInfo", tc, skip)).steps[0].masks, []);
});

test("A1 只归一合法 ref，标题内的 generation 字样和 ref 内的 PID 逐值", async () => {
  const tc = { label: "ref", compare: { normalizeDynamicStrings: true } };
  const value = { ref: "ptr:12:0xcafe:generation:1", title: "fixture:generation:1" };
  const sameTarget = { ...value, ref: "ptr:12:0xfade:generation:2" };
  const row = await run("applicationInfo", tc, result(value), result(sameTarget));
  assert.equal(row.status, "MATCH");
  assert.deepEqual(
    row.steps[0].masks.map((m) => m.path),
    ["$.ref"],
  );
  assert.equal(
    (
      await run(
        "applicationInfo",
        tc,
        result(value),
        result({ ...sameTarget, ref: "ptr:13:0xfade:generation:2" }),
      )
    ).status,
    "DIFF",
  );
  assert.equal(
    (
      await run(
        "applicationInfo",
        tc,
        result(value),
        result({ ...sameTarget, title: "fixture:generation:2" }),
      )
    ).status,
    "DIFF",
  );
});

const win = {
  acceptsLeftMouseDown: true,
  bounds: { x: 0, y: 0, width: 100, height: 100 },
  layer: 0,
  onScreen: true,
  ownerActive: true,
  ownerBundleId: "fixture.exe",
  ownerName: "fixture",
  ownerPid: 12,
  title: null,
  windowId: 101,
};
const app = {
  pid: 12,
  name: "fixture",
  bundle_id: "fixture.exe",
  aumid: null,
  active: true,
  window_id: 101,
};
const installed = {
  name: "fixture",
  aumid: null,
  target_path: "fixture.exe",
  arguments: null,
  description: null,
};

test("A2 六个导出核验逐值及双侧不变量", async () => {
  const samples = [
    [
      "displays",
      [{ id: 1, bounds: [0, 0, 100, 100], main: true, scale_factor: 1 }],
      [{ id: 1, bounds: [0, 0, 100, 100], main: true, scale_factor: 2 }],
      [],
    ],
    ["cursorPoint", { x: 10, y: 20 }, { x: 11, y: 20 }, { x: Infinity, y: 20 }],
    ["listApplications", [app], [{ ...app, window_id: 102 }], [{ pid: 12 }]],
    [
      "listInstalledApplicationsAsync",
      [installed],
      [{ ...installed, target_path: "other.exe" }],
      [{ name: "fixture" }],
      "promise_resolved",
    ],
    ["getForegroundRootWindowId", 101, 102, -1],
    ["screenCaptureProbeWindows", [win], [{ ...win, title: "changed" }], [{ ...win, bounds: [0] }]],
  ];
  for (const [name, good, different, invalid, kind] of samples) {
    const tc = spec(name).cases.find((c) => c.label === "default");
    assert.equal((await run(name, tc, result(good, kind))).status, "MATCH", name);
    assert.equal(
      (await run(name, tc, result(good, kind), result(different, kind))).status,
      "DIFF",
      name,
    );
    assert.equal((await run(name, tc, result(invalid, kind))).status, "DIFF", name);
    assert.equal((await run(name, tc, skip)).status, "SKIPPED", name);
  }
});

test("A2 Buffer 比字节长度并给出内容散列，相同长度仍计遮蔽", async () => {
  const tc = { label: "bytes", compare: { shapeOnlyBuffer: true } };
  const a = Buffer.from([1, 2, 3]);
  assert.equal((await run("displays", tc, result(a), result(Buffer.from([2])))).status, "DIFF");
  const row = await run("displays", tc, result(a), result(Buffer.from([2, 3, 4])));
  assert.equal(row.status, "MATCH");
  assert.deepEqual(row.steps[0].masks[0].official, {
    byteLength: 3,
    sha256: createHash("sha256").update(a).digest("hex"),
  });
});

test("A3 W10 成功路径使用共享窗夹具和完整状态序列", async () => {
  const names = [
    "listWindows",
    "launchApplicationAsync",
    "activateApplication",
    "activateApplicationByAumid",
    "activateWindow",
    "applicationInfoByAumid",
    "restoreForegroundWindow",
    "getForegroundRootWindowId",
    "getDispatchWindowId",
    "preventActivation",
    "reenableActivation",
    "isFocusStealPrevented",
  ];
  for (const name of names)
    assert.ok(
      spec(name).cases.some((c) => c.group === "W10-fixture"),
      name,
    );
  for (const name of [
    "launchApplicationAsync",
    "activateApplication",
    "activateApplicationByAumid",
    "activateWindow",
    "restoreForegroundWindow",
  ]) {
    assert.ok(
      spec(name).cases.some((c) => c.group === "W10-fixture" && c.sideEffect),
      name,
    );
  }
  const name = "isFocusStealPrevented";
  const tc = spec(name).cases.find((c) => c.group === "W10-fixture");
  const mock = (middle) => ({
    freshSequence: async (steps) => {
      assert.deepEqual(
        steps.map((s) => s.method),
        ["preventActivation", name, "reenableActivation", name],
      );
      const rows = { steps: [false, middle, true, false].map((v) => result(v)) };
      return pair(rows, rows);
    },
  });
  assert.equal(
    (await runSpecCase(mock(true), spec(name), tc, "diff", {}, { fixtureActions: true })).status,
    "MATCH",
  );
  assert.equal(
    (await runSpecCase(mock(false), spec(name), tc, "diff", {}, { fixtureActions: true })).status,
    "DIFF",
  );
  assert.equal((await runSpecCase({}, spec(name), tc, "diff")).status, "SKIPPED");
});

test("A3 记事本真 PID 入参和 HWND 结果可复核，缺窗不触发调用", async () => {
  const entry = spec("listWindows");
  const tc = entry.cases.find((c) => c.label === "notepadWindow");
  const fixture = {
    windows: [
      {
        h: 101,
        pid: 12,
        exe: "C:\\Synthetic\\notepad.exe",
        cls: "Notepad",
        w: 300,
        hh: 200,
        cloaked: 0,
        ex: 0,
      },
    ],
  };
  const mock = (h) => ({
    call: async (name, args) => {
      assert.equal(name, "listWindows");
      assert.deepEqual(args, [12]);
      const res = result([{ window_id: h, bounds: [0, 0, 300, 200] }]);
      return pair(res, res);
    },
  });
  const good = await runSpecCase(mock(101), entry, tc, "diff", fixture);
  assert.equal(good.status, "MATCH");
  assert.deepEqual(good.steps[0].args, [12]);
  assert.equal((await runSpecCase(mock(102), entry, tc, "diff", fixture)).status, "DIFF");
  assert.equal((await runSpecCase({}, entry, tc, "diff", { windows: [] })).status, "SKIPPED");
});

test("A4 singleExpect 逐侧执行，同错判 DIFF，步级优先，跳过留痕", async () => {
  const tc = { label: "expect", singleExpect: { kind: "sync_return", check: (v) => v === true } };
  const good = result(true);
  const bad = result(false);
  for (const [o, r, expected] of [
    [good, good, [true, true]],
    [bad, bad, [false, false]],
    [good, bad, [true, false]],
    [skip, skip, [null, null]],
  ]) {
    const row = await run("displays", tc, o, r);
    assert.equal(
      row.status,
      expected[0] === null ? "SKIPPED" : expected.every(Boolean) ? "MATCH" : "DIFF",
    );
    assert.deepEqual(
      [row.steps[0].expect.official.pass, row.steps[0].expect.rebuilt.pass],
      expected,
    );
  }
  const rows = { steps: [bad] };
  const step = { expect: { check: (v) => v === false } };
  const row = await runSpecCase(
    { sequence: async () => pair(rows, rows) },
    spec("displays"),
    { ...tc, steps: [step] },
    "diff",
  );
  assert.equal(row.status, "MATCH");
});

test("A5 MATCH 与 SKIPPED 落盘双侧观测，限长不影响原值判定", async () => {
  const tc = { label: "observed" };
  const matched = await run("displays", tc, result({ text: "fixture" }));
  assert.deepEqual(
    JSON.parse(JSON.stringify(matched)).steps[0].observations.official.value,
    ser({ text: "fixture" }),
  );
  assert.deepEqual(matched.steps[0].observations.official, matched.steps[0].observations.rebuilt);
  const prefix = "界".repeat(4_000);
  const a = prefix + "A";
  const different = await run("displays", tc, result(a), result(prefix + "B"));
  const { official, rebuilt } = different.steps[0].observations;
  assert.equal(different.status, "DIFF");
  assert.equal(
    official.value.sha256,
    createHash("sha256")
      .update(JSON.stringify(ser(a)))
      .digest("hex"),
  );
  assert.notEqual(official.value.sha256, rebuilt.value.sha256);
  assert.equal(official.value.byteLength, Buffer.byteLength(JSON.stringify(ser(a))));
  assert.equal(Buffer.from(official.value.prefixBase64, "base64").length, 256);
  assert.equal((await run("displays", tc, skip)).steps[0].observations.official.kind, "skipped");
});

test("A7 部分跳步不记 MATCH，严格退出码与 --no-fail 显著区分", async () => {
  const tc = {
    label: "partial",
    steps: [{}, {}],
    invariants: [{ label: "all steps", check: () => true }],
  };
  const rows = { steps: [result(true), skip] };
  const row = await runSpecCase(
    { sequence: async () => pair(rows, rows) },
    spec("displays"),
    tc,
    "diff",
  );
  assert.equal(row.status, "SKIPPED");
  assert.deepEqual(
    row.unchecked.map((x) => x.side),
    ["official", "rebuilt"],
  );
  const summary = { diff: 0, casesExecuted: 1, coverageGaps: 1 };
  assert.equal(probe.win97ExitCode(summary, true, {}), 0);
  assert.equal(probe.win97ExitCode(summary, true, { requireFullCoverage: true }), 1);
  assert.equal(probe.win97ExitCode(summary, true, { requireFullCoverage: true, noFail: true }), 0);
  assert.equal(
    probe.win97ExitCode({ ...summary, coverageGaps: 0 }, true, { requireFullCoverage: true }),
    0,
  );
  assert.equal(probe.win97ExitCode({ ...summary, diff: 1 }, true, {}), 1);
  const entry = new URL("../native/reverse/probe-matrix-win97.mjs", import.meta.url);
  const cli = spawnSync(
    process.execPath,
    [fileURLToPath(entry), "--check-catalog", "--require-full-coverage", "--no-fail"],
    { encoding: "utf8" },
  );
  assert.equal(cli.status, 0, cli.stderr);
  assert.match(cli.stderr, /结果不阻断/);
  assert.match(readFileSync(entry, "utf8"), /SKIPPED .*coverageGaps/);
});

test("A7 缺失调用载荷与两侧 missing 均不能判 MATCH", async () => {
  for (const res of [
    { kind: "sync_return", ok: true },
    { kind: "missing", ok: true },
    { kind: "promise_pending", ok: true },
  ]) {
    assert.equal((await run("displays", { label: "missing" }, res)).status, "DIFF");
  }
});
