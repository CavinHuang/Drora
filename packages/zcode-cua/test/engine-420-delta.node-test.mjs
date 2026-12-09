#!/usr/bin/env node
// 官方 4.2.0 引擎增量的行为级回归（台账 109）。这些声明在逐声明对照
//（tools/parity-engine-js.mjs，锚 upstream/zcode-cua-0.6.6.r1-4.2.0.index.js）里已 EQUAL；这里钉住语义，
// 防止后续改动或退回 4.0.0 形态时静默丢失：
//   1) verifyCuaHelperBundle 的可执行文件架构校验按 canonicalizeCuaHelperArch 归一后比对。Intel Helper 的
//      Mach-O 读出 x86_64 / x86_64h，期望值是 x64；上游开源 4.2.0 已删除 services 侧等价的包装层，
//      归一只能来自引擎——少了它，Intel mac 的 Helper 会被判 verification_failed。
//   2) normalizeHelperArch 委托同一归一函数，未知架构仍 install_failed。
//   3) BrokerClient 的 claim / ensureBrokerForRetry 遇到 verification_failed 不再吞掉。
// 运行：node --test test/engine-420-delta.node-test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { CuaHelperError, isCuaHelperError } from "../broker/helperErrors.js";
import {
  canonicalizeCuaHelperArch,
  defaultCuaHelperVerifierDependencies,
  verifyCuaHelperBundle,
} from "../broker/server/helperVerifier.js";
import { normalizeHelperArch } from "../broker/server/helperInstaller.js";
import { BrokerClient } from "../mcp/client.js";

const BUNDLE_ID = "dev.drora.cua-helper";
const bundleInfo = {
  bundleId: BUNDLE_ID,
  version: "0.0.0-test",
  buildVersion: "0.0.0-test",
  executableName: "Drora Computer Use",
  buildId: "drora-test",
};

// 只替换与架构判定相关的依赖；local_dev_unsigned 路径不触达 codesign / Gatekeeper。
function verifyWithArchs(archs, planArch) {
  return verifyCuaHelperBundle(
    "/tmp/Drora Computer Use.app",
    {
      expectedBundleId: BUNDLE_ID,
      source: { kind: "bundled" },
      version: bundleInfo.version,
      expectedBuildId: bundleInfo.buildId,
      arch: planArch,
      allowUnsignedLocalDev: true,
    },
    {
      ...defaultCuaHelperVerifierDependencies,
      readBundleInfo: async () => bundleInfo,
      readExecutableArchs: async (executablePath) => {
        assert.equal(executablePath, "/tmp/Drora Computer Use.app/Contents/MacOS/Drora Computer Use");
        return archs;
      },
      inspectCodesignDetails: async () => ({ teamIdentifier: null, authorities: [], rawOutput: "", adHoc: true }),
    },
  );
}

test("canonicalizeCuaHelperArch：x64 族与 arm64 族归一，其余返回裁剪后的原值", () => {
  for (const raw of ["x64", "x86_64", "x86_64h", "amd64", " X86_64 "]) {
    assert.equal(canonicalizeCuaHelperArch(raw), "x64", raw);
  }
  for (const raw of ["arm64", "aarch64", " ARM64 "]) {
    assert.equal(canonicalizeCuaHelperArch(raw), "arm64", raw);
  }
  assert.equal(canonicalizeCuaHelperArch(" riscv64 "), "riscv64");
  assert.equal(canonicalizeCuaHelperArch(""), "");
});

test("verifyCuaHelperBundle：架构校验按归一后比对，Intel Helper 的 x86_64 对上 x64", async () => {
  for (const archs of [["x86_64"], ["x86_64h"], ["x86_64", "arm64"]]) {
    const result = await verifyWithArchs(archs, "x64");
    assert.equal(result.mode, "local_dev_unsigned");
    assert.equal(result.releaseEligible, false);
  }
  const universal = await verifyWithArchs(["x86_64", "arm64"], "arm64");
  assert.equal(universal.mode, "local_dev_unsigned");
});

test("verifyCuaHelperBundle：归一后仍不包含期望架构时照旧 verification_failed", async () => {
  await assert.rejects(verifyWithArchs(["x86_64"], "arm64"), (error) => {
    assert.ok(error instanceof CuaHelperError);
    assert.equal(error.code, "verification_failed");
    // 报错文案里的架构列表保持读出的原值，不做归一。
    assert.match(error.message, /executable archs \[x86_64\] do not include arm64/);
    return true;
  });
  await assert.rejects(verifyWithArchs(["arm64"], "x64"), /executable archs \[arm64\] do not include x64/);
  await assert.rejects(verifyWithArchs([], "x64"), /executable archs \[<none>\] do not include x64/);
});

test("normalizeHelperArch：委托归一函数，x86_64h 现在被接受，未知架构仍 install_failed", () => {
  assert.equal(normalizeHelperArch("arm64"), "arm64");
  assert.equal(normalizeHelperArch("aarch64"), "arm64");
  assert.equal(normalizeHelperArch("x86_64"), "x64");
  assert.equal(normalizeHelperArch("amd64"), "x64");
  assert.equal(normalizeHelperArch("x86_64h"), "x64");
  assert.equal(normalizeHelperArch(" X64 "), "x64");
  for (const raw of ["riscv64", "", "  "]) {
    assert.throws(
      () => normalizeHelperArch(raw),
      (error) =>
        error instanceof CuaHelperError &&
        error.code === "install_failed" &&
        error.message === `Unsupported Drora Computer Use arch: ${raw}`,
      raw,
    );
  }
});

test("isCuaHelperError：只认 CuaHelperError 实例", () => {
  assert.equal(isCuaHelperError(new CuaHelperError("verification_failed", "x")), true);
  assert.equal(isCuaHelperError(new Error("verification_failed")), false);
  assert.equal(isCuaHelperError({ code: "verification_failed" }), false);
  assert.equal(isCuaHelperError(null), false);
  assert.equal(isCuaHelperError(undefined), false);
});

function makeClient({ invokeError, ensureError } = {}) {
  const calls = { invoke: 0, ensure: 0 };
  const client = new BrokerClient({
    socketPath: "/tmp/engine-420-delta.sock",
    ensureBrokerAvailable: async () => {
      calls.ensure += 1;
      if (ensureError) throw ensureError;
    },
  });
  // claim 只经 broker_info 探测；这里把网络一层的 invoke 换成确定性结果。
  client.invoke = async () => {
    calls.invoke += 1;
    if (invokeError) throw invokeError;
    return {};
  };
  return { client, calls };
}

test("BrokerClient.claim：verification_failed 清掉 claimPromise 后重新抛出，下一次调用重试", async () => {
  const verification = new CuaHelperError("verification_failed", "helper bundle verification failed");
  const { client, calls } = makeClient({ invokeError: verification });
  await assert.rejects(client.claim(), (error) => error === verification);
  assert.equal(client.claimPromise, undefined);
  await assert.rejects(client.claim(), (error) => error === verification);
  assert.equal(calls.invoke, 2);
});

test("BrokerClient.claim：其它失败照旧吞掉并清掉 claimPromise", async () => {
  const { client, calls } = makeClient({ invokeError: new Error("socket hang up") });
  await assert.doesNotReject(client.claim());
  assert.equal(client.claimPromise, undefined);
  await assert.doesNotReject(client.claim());
  assert.equal(calls.invoke, 2);
});

test("BrokerClient.claim：成功后缓存，重复调用不再探测", async () => {
  const { client, calls } = makeClient();
  await client.claim();
  const cached = client.claimPromise;
  assert.ok(cached);
  await client.claim();
  assert.equal(client.claimPromise, cached);
  assert.equal(calls.invoke, 1);
});

test("BrokerClient.ensureBrokerForRetry：verification_failed 清零冷却后重新抛出，下一次调用立刻重试", async () => {
  const verification = new CuaHelperError("verification_failed", "helper bundle verification failed");
  const { client, calls } = makeClient({ ensureError: verification });
  await assert.rejects(client.ensureBrokerForRetry(), (error) => error === verification);
  assert.equal(client.ensureBrokerCooldownUntil, 0);
  await assert.rejects(client.ensureBrokerForRetry(), (error) => error === verification);
  assert.equal(calls.ensure, 2);
});

test("BrokerClient.ensureBrokerForRetry：其它失败照旧吞掉并返回 true，冷却期内不重复拉起", async () => {
  const { client, calls } = makeClient({ ensureError: new Error("launch failed") });
  assert.equal(await client.ensureBrokerForRetry(), true);
  assert.ok(client.ensureBrokerCooldownUntil > Date.now());
  assert.equal(await client.ensureBrokerForRetry(), true);
  assert.equal(calls.ensure, 1);
});

test("BrokerClient.ensureBrokerForRetry：没有拉起钩子时返回 false", async () => {
  const client = new BrokerClient({ socketPath: "/tmp/engine-420-delta.sock" });
  assert.equal(await client.ensureBrokerForRetry(), false);
});
