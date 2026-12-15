// S2b 第一批（台账 117、win 规格 §18.2.2）：验收器按架构取值的四族参数都要落到选项表各自的键上。
// 背景：parseArgs 的 setValue 直接拿正则捕获组当选项表的键，--orig-helper-x64／--orig-helper-arm64 的捕获组是
// orig-helper，而键是驼峰的 origHelper，一传就 TypeError（退出码 2，什么检查都不执行）。这两个参数自提交
// 98210a426 起写在 HELP 里，但从没有能用过。四层：parseArgs → resolveInputs → buildLivePlan（broker-e2e 带
// --orig-helper）→ 命令行入口。
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { buildLivePlan, parseArgs, resolveInputs } from "../tools/verify-win-alignment.mjs";

const PKG_DIR = fileURLToPath(new URL("..", import.meta.url));
const ENTRY = path.join(PKG_DIR, "tools", "verify-win-alignment.mjs");
const ARCHS = ["x64", "arm64"];

function makeHelpers(root) {
  const helper = (arch) => path.join(root, `${arch}-helper.js`);
  for (const arch of ARCHS) fs.writeFileSync(helper(arch), "// official helper\n");
  return helper;
}

test("parseArgs：四族按架构取值的参数各落各的键，取值是绝对路径", () => {
  const opts = parseArgs([
    "--orig-x64",
    "o64.node",
    "--orig-arm64",
    "oa.node",
    "--rebuilt-x64",
    "r64.node",
    "--rebuilt-arm64",
    "ra.node",
    "--electron-x64",
    "e64.exe",
    "--electron-arm64",
    "ea.exe",
    "--orig-helper-x64",
    "oh64.js",
    "--orig-helper-arm64",
    "oha.js",
  ]);
  const abs = (name) => path.resolve(name);
  assert.deepEqual(opts.orig, { x64: abs("o64.node"), arm64: abs("oa.node") });
  assert.deepEqual(opts.rebuilt, { x64: abs("r64.node"), arm64: abs("ra.node") });
  assert.deepEqual(opts.electron, { x64: abs("e64.exe"), arm64: abs("ea.exe") });
  assert.deepEqual(opts.origHelper, { x64: abs("oh64.js"), arm64: abs("oha.js") });
  // 没有传的族保持为空对象。
  assert.deepEqual(parseArgs(["--arch=x64"]).origHelper, {});
});

test("resolveInputs：显式传入的官方 Helper JS 进 origHelper，并进 broker-e2e 步骤的参数", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "s2b1-verifier-args-"));
  try {
    const helper = makeHelpers(tmp);
    const opts = parseArgs([
      "--orig-helper-x64",
      helper("x64"),
      "--orig-helper-arm64",
      helper("arm64"),
    ]);
    const inputs = resolveInputs(opts, ARCHS);
    for (const arch of ARCHS) assert.equal(inputs[arch].origHelper, helper(arch));
    const plan = buildLivePlan("arm64", inputs.arm64, {
      archOutDir: path.join(tmp, "out"),
      rounds: 20,
    });
    const broker = plan.find((step) => step.id === "broker-e2e");
    assert.ok(broker, "计划里有 broker-e2e 步骤");
    const at = broker.args.indexOf("--orig-helper");
    assert.ok(at >= 0, "broker-e2e 带 --orig-helper");
    assert.equal(broker.args[at + 1], helper("arm64"));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("命令行入口：--orig-helper-x64／--orig-helper-arm64 不再在解析入参时崩溃，显式传入的非官方文件被钉版检查拒绝", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "s2b1-verifier-args-"));
  try {
    const helper = makeHelpers(tmp);
    const run = spawnSync(
      process.execPath,
      [
        ENTRY,
        "--static-only",
        "--arch=x64",
        "--orig-helper-x64",
        helper("x64"),
        "--orig-helper-arm64",
        helper("arm64"),
        "--out",
        path.join(tmp, "out"),
      ],
      { encoding: "utf8", timeout: 120_000 },
    );
    // 修复前：退出码 2、stderr 是 FATAL TypeError（参数根本没进选项表）。
    assert.doesNotMatch(run.stderr, /FATAL/);
    assert.notEqual(run.status, 2, `仍在解析入参时崩溃\n${run.stdout}\n${run.stderr}`);
    // 这里传入的是临时目录里的占位文件，不是登记的那一份官方 Helper JS：钉版检查必须拒绝它（退出码 1），
    // 并点名传入的文件——证明两个参数被解析并真的用上了。
    assert.equal(run.status, 1, run.stdout + run.stderr);
    assert.match(run.stdout, /官方参照未钉版/);
    assert.ok(run.stdout.includes(helper("x64")), "文案要点名 --orig-helper-x64 传入的文件");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
