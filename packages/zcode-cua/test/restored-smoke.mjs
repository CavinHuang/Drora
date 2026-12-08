#!/usr/bin/env node
// Computer Use 复原验收冒烟（无外部依赖，mock broker 内置）。
// 覆盖：broker 客户端、MCP 引擎、helper 侧模块、frame-contract 完整性门、
// pip-session 客户端、runtime 入口。运行：node packages/zcode-cua/test/restored-smoke.mjs
import { createServer } from "node:net";
import assert from "node:assert/strict";

const requireFullCoverage =
  process.argv.includes("--require-full-coverage") ||
  process.env.CUA_REQUIRE_FULL_COVERAGE === "1";
let passed = 0;
const failures = [];
const skipped = [];
const check = (name, ok) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}`);
  if (ok) passed += 1;
  else failures.push(name);
};

const broker = await import("@drora/drora-cua/broker");
const server = await import("@drora/drora-cua/broker/server");
const fc = await import("@drora/drora-cua/frame-contract");
const { createPipSessionClient } = await import("@drora/drora-cua/pip-session/node");
const root = await import("@drora/drora-cua");
const { createComputerUseRuntime } = root;
const { resolveBrokerSocketPath } = await import("@drora/drora-cua/broker/socketPath");
const { HELPER_APP_NAME } = await import("@drora/drora-cua/broker/helperConstants");

// —— 常量与契约 ——
check("HELPER_APP_NAME", HELPER_APP_NAME === "Drora Computer Use.app");
// 期望 bundle id 兜底随 Drora 常量树（2026-09-28 改名裁定漏网点修复，见
// src/broker/server/helperLocalDevAuthorization.ts（官方模块）；此处钉生产形态兜底与单一出处
// broker-helper-constants.js 一致）。
const { HELPER_BUNDLE_ID } = await import("@drora/drora-cua/broker/helperConstants");
const { resolveExpectedCuaHelperBundleId: expectedHelperBundleId } = await import("../broker/server/helperLocalDevAuthorization.js");
check(
  "HELPER_BUNDLE_ID（resolveExpectedCuaHelperBundleId 生产兜底单一出处）",
  HELPER_BUNDLE_ID === "dev.drora.cua-helper" &&
    expectedHelperBundleId({ ZCODE_RUNTIME_ENV: "production" }) === HELPER_BUNDLE_ID,
);
check("HELPER_ADDON_ENV", server.HELPER_ADDON_ENV === "ZCODE_CUA_HELPER_ADDON");
check(
  "WINDOWS_DEV_CONTROL_PROTOCOL",
  server.WINDOWS_DEV_CONTROL_PROTOCOL === "zcode-cua-windows-dev/v1",
);

// —— broker 客户端 / 协议 ——
check("isBrokerMethod", broker.isBrokerMethod("capture_app") && !broker.isBrokerMethod("nope"));
check(
  "isReadOnlyBrokerMethod",
  broker.isReadOnlyBrokerMethod("broker_info") && !broker.isReadOnlyBrokerMethod("click"),
);
check(
  "parseRequestLine",
  JSON.stringify(broker.parseRequestLine('{"id":1,"method":"click","params":{"a":1}}')) ===
    '{"id":1,"method":"click","params":{"a":1}}',
);
const s1 = broker.mintBrokerSocketPath({ dir: "/tmp" });
// win32 上铸造的是命名管道（WINDOWS_PIPE_PREFIX），POSIX 上是 broker-<hex>.sock；
// 测试断言需要兼顾两种原版形态，否则在 Windows 上误报。
check(
  "mintBrokerSocketPath unique",
  s1 !== broker.mintBrokerSocketPath({ dir: "/tmp" }) &&
    (process.platform === "win32"
      ? /^\\\\\.\\pipe\\zcode-cua-helper-[0-9a-f]{16}$/.test(s1)
      : /^broker-[0-9a-f]{16}\.sock$/.test(s1.split("/").pop())),
);
check(
  "resolveBrokerSocketPath(env)",
  resolveBrokerSocketPath({ env: { ZCODE_CUA_PERMISSION_BROKER_SOCKET: "/x/y.sock" } }) ===
    "/x/y.sock",
);

// —— helper 侧 server 面 ——
check(
  "isCuaLocalDevelopmentRuntime(dev)",
  server.isCuaLocalDevelopmentRuntime({ ZCODE_RUNTIME_ENV: "dev" }, true) === true,
);
check(
  "isCuaLocalDevelopmentRuntime(prod)",
  server.isCuaLocalDevelopmentRuntime({ ZCODE_RUNTIME_ENV: "production" }, true) === false,
);
check(
  "buildHelperOpenArgs",
  JSON.stringify(
    server.buildHelperOpenArgs({ appPath: "/tmp/App.app", socketPath: "/tmp/b.sock" }, 42),
  ).includes("--socket"),
);
check(
  "isPotentialZCodeCuaAgentMcpServer(plugin:)",
  server.isPotentialZCodeCuaAgentMcpServer({
    command: "node",
    args: [],
    name: "plugin:computer-use:computer-use",
    env: [{ name: "ZCODE_PLUGIN_ID", value: "computer-use@zcode-plugins-official" }],
  }) === true,
);
check(
  "ROLE_TO_KIND",
  server.ROLE_TO_KIND.Button === "button" && server.roleToKind("Menu") === "menuitem",
);
check(
  "injectPermissionBrokerConfig",
  (() => {
    const injected = server.injectPermissionBrokerConfig(
      { command: "node", args: ["srv.js", "--", "keep"] },
      { socketPath: "/tmp/s.sock" },
    );
    return (
      injected.args.includes("--permission-broker-socket") &&
      injected.env.ZCODE_CUA_PERMISSION_BROKER_SOCKET === "/tmp/s.sock" &&
      injected.args.at(-1) === "keep"
    );
  })(),
);
check(
  "omitUnbrokeredZCodeCuaAgentMcpServers",
  server.omitUnbrokeredZCodeCuaAgentMcpServers([
    { command: "/x/zcode-cua", args: [] },
    { command: "/x/keep" },
  ]).length === 1,
);
check(
  "cuaBrokerRefreshMarkerPath",
  server.cuaBrokerRefreshMarkerPath("/tmp/b.sock") === "/tmp/b.sock.permission-refresh.json",
);
check(
  "waitForCuaHelperStartup",
  (await server.waitForCuaHelperStartup(Promise.resolve("ok"), 100)) === "ok",
);
check(
  "isScreenCaptureProbeSuccess(严格契约)",
  server.isScreenCaptureProbeSuccess({ ok: true }) === false,
);
if (process.platform !== "win32" && process.platform !== "darwin") {
  // 原版 installer 的自动安装仅支持 macOS：非 darwin 平台构造时求值 plan 即抛
  // install_failed（发行物行为）。linux CI 上该面不可用，显式记入跳过。
  skipped.push("installer interface (platform not applicable on linux)");
  console.log("SKIPPED installer interface (linux: original throws install_failed by design)");
} else
  check(
    "installer interface",
    process.platform === "win32"
      ? // win32 上走 windows-helper-host 直拉路径，这里用注入 plan 验证同一接口面。
        typeof server.createCuaHelperInstaller({
          plan: {
            version: "0.0.0",
            platform: "darwin",
            arch: "arm64",
            platformKey: "darwin-arm64",
            installRoot: "/tmp/zcode-cua-helper",
            appPath: "/tmp/zcode-cua-helper/Drora Computer Use.app",
            source: { kind: "bundled", appPath: "/tmp/Drora Computer Use.app" },
            expectedBundleId: "dev.drora.cua-helper",
            expectedTeamIdentifier: "8A5X4JJ39T",
            expectedBuildId: "test",
            allowUnsignedLocalDev: true,
          },
        }).ensureInstalled === "function"
      : typeof server.createCuaHelperInstaller({
          env: { ...process.env, NODE_ENV: "development", ZCODE_RUNTIME_ENV: "development" },
        }).ensureInstalled === "function",
  );

// —— mock broker 全链路 ——
const socketPath = broker.mintBrokerSocketPath({ dir: "/tmp" });
const srv = createServer((c) => {
  let buf = "";
  c.on("data", (ch) => {
    buf += ch;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      if (!line.trim()) continue;
      const req = JSON.parse(line);
      if (req.method === "authenticate") c.write(JSON.stringify({ id: 0, ok: true }) + "\n");
      else if (req.method === "broker_info")
        c.write(
          JSON.stringify({
            id: req.id,
            ok: true,
            result: { bundle_id: "dev.drora.cua-helper", pid: 4242 },
          }) + "\n",
        );
      else if (req.method === "list_applications")
        c.write(
          JSON.stringify({
            id: req.id,
            ok: true,
            result: [
              { pid: 1, bundle_id: "demo.app", name: "Demo", active: false },
            ],
          }) + "\n",
        );
      else c.write(JSON.stringify({ id: req.id, ok: true, result: { state: "granted" } }) + "\n");
    }
  });
});
await new Promise((r) => srv.listen(socketPath, r));
const health = await broker.probeHelperHealth(socketPath, { timeoutMs: 2000 });
check("probeHelperHealth(mock)", health.bundleId === "dev.drora.cua-helper" && health.pid === 4242);
const callResult = await broker.callBrokerMethod({ socketPath, method: "broker_info" });
check("callBrokerMethod(mock)", callResult.pid === 4242);

// —— 健康探测超时 fail-closed ——
try {
  await broker.probeHelperHealth("/tmp/nonexistent-zcode-cua.sock", {
    timeoutMs: 300,
    pollIntervalMs: 50,
  });
  check("probe timeout fail-closed", false);
} catch (e) {
  check(
    "probe timeout → CuaHelperError(health_timeout)",
    broker.isCuaHelperError(e) && e.code === "health_timeout",
  );
}

// —— createComputerUseRuntime（真实实现；2026-11-18 起为官方工具面装配，
// fc669d174/66f39be85 对齐 dist:121680-121788：execute 经 TOOL_REGISTRY_MAP
// 映射+withActionPolicy，返回 MCP CallToolResult 形态）——
// permission_status 是 broker 只读方法而非工具（官方同输入亦拒），改用官方
// 14 工具面的 list_apps 验证工具名→broker 方法映射链；broker_info 直查走
// BrokerClient（claim 前置）。
const runtime = createComputerUseRuntime({
  brokerSocketPath: socketPath,
});
const rtList = await runtime.execute({
  toolName: "list_apps",
  arguments: {},
  context: { sessionId: "s", runtimeScope: "main", workspaceKey: "w" },
});
const rtHasStructuredItems = Array.isArray(rtList?.structuredContent?.items);
const rtHasTextContent = typeof rtList?.content?.[0]?.text === "string";
const rtItems = rtHasStructuredItems
  ? rtList.structuredContent.items
  : rtHasTextContent
    ? JSON.parse(rtList.content[0].text)
    : null;
check("runtime.execute → 工具面 → broker（list_apps→list_applications）", Array.isArray(rtItems));
check(
  "runtime 结果形态 = MCP CallToolResult（content 数组；_meta 为官方条件附加——mock 无 presentation 时键应缺失，dist:115255-115265）",
  Array.isArray(rtList?.content) && rtList?._meta?.["zcode.cua/app-associations-v1"] === undefined,
);
check(
  "未知工具名 → Unknown Computer Use tool + 官方文案",
  await runtime
    .execute({ toolName: "permission_status", arguments: {}, context: { sessionId: "s2", workspaceKey: "w" } })
    .then(() => false)
    .catch((e) => String(e?.message ?? "").startsWith("Unknown Computer Use tool: permission_status.")),
);
check(
  "runtime.closeSession/dispose",
  typeof runtime.closeSession === "function" && typeof runtime.dispose === "function",
);
await runtime.dispose();

// —— MCP 引擎（源码版） ——
check(
  "stdio 14 工具 MCP server 已退役（官方 0.6.5 唯一导出 createComputerUseRuntime，2026-11-18 终裁）",
  root.main === undefined && root.parseServerArgs === undefined,
);
check("createComputerUseRuntime 为函数导出", typeof root.createComputerUseRuntime === "function");

srv.close();
console.log(
  `\nSUMMARY restored-smoke: passed=${passed} failed=${failures.length} skipped=${skipped.length} coverageGaps=${skipped.length}`,
);
if (failures.length > 0) {
  console.error(`FAIL restored-smoke: ${failures.length} assertion(s) failed: ${failures.join(", ")}`);
  process.exit(1);
}
if (requireFullCoverage && skipped.length > 0) {
  console.error(`FAIL restored-smoke: strict mode rejects ${skipped.length} skipped check(s)`);
  process.exit(1);
}
console.log(skipped.length > 0 ? "\n断言通过（含平台跳过项）" : "\n全部断言通过 ✓");
process.exit(0);
