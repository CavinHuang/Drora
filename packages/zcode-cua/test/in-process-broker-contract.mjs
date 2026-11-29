#!/usr/bin/env node
// S9 契约回归（裁定 D1，2026-11-27 收窄：只落契约与端口，引擎未装配）：
// ./broker/in-process 与 ./broker/socketPath 子路径解析、IN_PROCESS_BROKER_SOCKET /
// BROKER_SOCKET_ENV 值域（值保 ZCODE_ 前缀，台账 53）、与 shared runtimeEnv 同值、
// package.json exports/版本、未注册引擎 fail-closed、注册后透传。
// 运行：node packages/zcode-cua/test/in-process-broker-contract.mjs
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const failures = [];
const check = (name, ok) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}`);
  if (!ok) failures.push(name);
};

// —— 两个子路径都能解析（package.json exports 自引用） ——
const inProcess = await import("@drora/drora-cua/broker/in-process");
const socketPath = await import("@drora/drora-cua/broker/socketPath");
check(
  "./broker/in-process 子路径解析（入口与引擎端口两函数导出）",
  typeof inProcess.startInProcessComputerUseBroker === "function" &&
    typeof inProcess.registerInProcessComputerUseBrokerEngine === "function",
);
check(
  "./broker/socketPath 子路径解析（四导出：BROKER_SOCKET_ENV/IN_PROCESS_BROKER_SOCKET/mint/resolve）",
  typeof socketPath.BROKER_SOCKET_ENV === "string" &&
    typeof socketPath.IN_PROCESS_BROKER_SOCKET === "string" &&
    typeof socketPath.mintBrokerSocketPath === "function" &&
    typeof socketPath.resolveBrokerSocketPath === "function",
);

// —— 契约值域 ——
check(
  "IN_PROCESS_BROKER_SOCKET === in-process",
  socketPath.IN_PROCESS_BROKER_SOCKET === "in-process",
);
check(
  "BROKER_SOCKET_ENV === ZCODE_CUA_PERMISSION_BROKER_SOCKET（值保 ZCODE_ 前缀，台账 53）",
  socketPath.BROKER_SOCKET_ENV === "ZCODE_CUA_PERMISSION_BROKER_SOCKET",
);
// 与 shared 常量同值：按台账口径读源码文本比对，不做跨包 import。
// 修复原因（2026-11-29，分歧台账 78 续二）：台账 77 起环境变量键保持官方名，shared/runtimeEnv.ts 的常量是
// ZCODE_CUA_IN_PROCESS_BROKER_SOCKET；这里仍按 DRORA_ 名取，正则匹配不到，本脚本自那之后一直红。
const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const runtimeEnvSource = readFileSync(
  join(repoRoot, "packages", "shared", "src", "runtimeEnv.ts"),
  "utf8",
);
const sharedMatch = runtimeEnvSource.match(/ZCODE_CUA_IN_PROCESS_BROKER_SOCKET\s*=\s*"([^"]+)"/);
check(
  "与 shared/runtimeEnv.ts ZCODE_CUA_IN_PROCESS_BROKER_SOCKET 同值",
  sharedMatch !== null && sharedMatch[1] === socketPath.IN_PROCESS_BROKER_SOCKET,
);

// —— package.json：exports 条目照上游写（指向本包产物布局），版本随上游 0.6.6 ——
const pkg = JSON.parse(
  readFileSync(join(repoRoot, "packages", "zcode-cua", "package.json"), "utf8"),
);
check(
  "exports ./broker/in-process 条目照上游（types/import 指向本包产物布局）",
  JSON.stringify(pkg.exports["./broker/in-process"]) ===
    JSON.stringify({ types: "./broker-in-process.d.ts", import: "./broker-in-process.js" }),
);
check("版本随上游升 0.6.6", pkg.version === "0.6.6");

// —— 类型面：产物 d.ts 两接口、函数签名与引擎端口在位 ——
const inProcessDts = readFileSync(
  join(repoRoot, "packages", "zcode-cua", "broker-in-process.d.ts"),
  "utf8",
);
check(
  "broker-in-process.d.ts 类型面（两接口 + 签名 + 引擎端口）",
  inProcessDts.includes("interface StartInProcessComputerUseBrokerOptions") &&
    inProcessDts.includes("interface InProcessComputerUseBroker") &&
    inProcessDts.includes("function startInProcessComputerUseBroker") &&
    inProcessDts.includes("interface InProcessComputerUseBrokerEngine") &&
    inProcessDts.includes("function registerInProcessComputerUseBrokerEngine"),
);

// —— 未注册引擎：以 code unavailable 拒绝（fail-closed；必须在注册断言之前执行） ——
let unregisteredRejection = null;
try {
  await inProcess.startInProcessComputerUseBroker({
    socketPath: "/tmp/in-process-contract.sock",
  });
} catch (error) {
  unregisteredRejection = error;
}
check(
  "未注册引擎 → CuaHelperError(code unavailable)",
  unregisteredRejection !== null &&
    unregisteredRejection.name === "CuaHelperError" &&
    unregisteredRejection.code === "unavailable",
);

// —— 注册后：透传 options（同一引用）并返回引擎结果 ——
const engineMarker = Symbol("in-process-engine-result");
let receivedOptions;
let callCount = 0;
inProcess.registerInProcessComputerUseBrokerEngine({
  async start(options) {
    callCount += 1;
    receivedOptions = options;
    return engineMarker;
  },
});
const brokerOptions = {
  socketPath: "/tmp/in-process-contract.sock",
  addonPath: "/tmp/ax_native.node",
};
const engineResult = await inProcess.startInProcessComputerUseBroker(brokerOptions);
check("注册后透传 options（同一引用）", callCount === 1 && receivedOptions === brokerOptions);
check("注册后返回引擎结果", engineResult === engineMarker);

if (failures.length > 0) {
  console.error(`\n${failures.length} 项失败：${failures.join("、")}`);
  process.exit(1);
}
console.log("\n全部断言通过 ✓");
process.exit(0);
