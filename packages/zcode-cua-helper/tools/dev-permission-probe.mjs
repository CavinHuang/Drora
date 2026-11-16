#!/usr/bin/env node
// Dev Helper 功能探测（一次性验证工具）：拉起 dev 变体 Helper（隔离 socket）→
// broker_info → permission_status，输出辅助功能/屏幕录制两项真实授权状态。
//
// 用途（2026-11-16）：设置页徽章的功能探测需首个真实会话才执行；本脚本让
// 「验证 Dev Helper 实际控制与截图能力」不依赖会话，一条命令可复现。
// 协议形态对齐 packages/zcode-cua/src/broker/client.ts brokerExchange
// （newline-delimited JSON，authenticate 握手先行）与 helper-host.ts
// queryPermissionStatus（READ_ONLY 白名单方法 permission_status，免 token）。
import { spawn } from "node:child_process";
import { createConnection } from "node:net";
import { rmSync } from "node:fs";
import { join, resolve } from "node:path";

const uid = process.getuid();
const runtimeDir = process.env.DRORA_DEV_CUA_RUNTIME_DIR ?? `/tmp/zcode-cua-${uid}-droradev`;
const socketPath = process.env.DRORA_DEV_CUA_BROKER_SOCKET ?? join(runtimeDir, "zcode-cua", "broker.sock");
const helperApp = resolve(
  import.meta.dirname,
  "..",
  "dist-cua-helper",
  "Drora Computer Use Dev.app",
);
const helperExe = join(helperApp, "Contents", "MacOS", "Drora Computer Use");

// 前置清理：残留稳定 socket 会让 helper 启动走「已占用」分支。
rmSync(socketPath, { force: true });

const helper = spawn(
  helperExe,
  [
    "--socket",
    socketPath,
    // R10 peer verdict：连接方需通过代码签名 peer 校验；裸 node 探针无签名，
    // 需显式携带 dev 逃生门参数（同 uid 外部 peer 放行；构建折叠
    // allowUnsignedLauncherLocalDev=true 为前置，发行构建折叠 false 时本参数无效）。
    "--allow-external-broker-client-local-dev",
  ],
  {
    stdio: ["ignore", "ignore", "inherit"],
  },
);
const shutdown = () => {
  helper.kill("SIGTERM");
};
process.on("exit", shutdown);
process.on("SIGINT", () => process.exit(130));

const exchange = (method, params = {}, timeoutMs = 5000) =>
  new Promise((resolvePromise, rejectPromise) => {
    const socket = createConnection(socketPath);
    let buffered = "";
    let settled = false;
    const finish = (run) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      run();
    };
    socket.on("close", () => finish(() => rejectPromise(new Error("connection closed before reply"))));
    socket.on("error", (error) => finish(() => rejectPromise(new Error(error.message))));
    socket.setTimeout(timeoutMs, () => finish(() => rejectPromise(new Error("timeout"))));
    socket.setEncoding("utf8");
    socket.on("connect", () => {
      socket.write(`${JSON.stringify({ id: 0, method: "authenticate", params: {} })}\n`);
    });
    socket.on("data", (chunk) => {
      buffered += chunk;
      for (let newlineAt = buffered.indexOf("\n"); newlineAt >= 0; newlineAt = buffered.indexOf("\n")) {
        const line = buffered.slice(0, newlineAt);
        buffered = buffered.slice(newlineAt + 1);
        if (!line.trim()) continue;
        let parsed;
        try {
          parsed = JSON.parse(line);
        } catch {
          continue;
        }
        if (parsed.id === 0) {
          // authenticate 回包：ok 即发目标方法。
          socket.write(`${JSON.stringify({ id: 1, method, params })}\n`);
          continue;
        }
        if (parsed.id === 1) {
          finish(() => resolvePromise(parsed));
          return;
        }
      }
    });
  });

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// 等 broker 就绪（轮询 broker_info，10s 上限）。
let brokerInfo = null;
let lastError = null;
for (let i = 0; i < 40; i += 1) {
  await wait(250);
  try {
    const response = await exchange("broker_info", {}, 1500);
    if (response.ok === true) {
      brokerInfo = response.result ?? {};
      break;
    }
    lastError = response.error ?? "broker_info not ok";
  } catch (error) {
    lastError = error.message;
  }
}
if (!brokerInfo) {
  console.error(`[dev-permission-probe] broker 未就绪：${lastError}`);
  shutdown();
  process.exit(1);
}
console.log(
  `[dev-permission-probe] broker 就绪 bundle_id=${brokerInfo.bundle_id} pid=${brokerInfo.pid}`,
);

const response = await exchange("permission_status", {}, 5000);
if (response.ok !== true) {
  console.error(`[dev-permission-probe] permission_status 失败：${JSON.stringify(response.error)}`);
  shutdown();
  process.exit(1);
}
console.log("[dev-permission-probe] permission_status:", JSON.stringify(response.result, null, 2));
shutdown();
