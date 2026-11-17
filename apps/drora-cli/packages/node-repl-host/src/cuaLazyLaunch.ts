import { createConnection } from "node:net";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { spawn } from "node:child_process";

/**
 * node-repl CUA 懒启动（2026-11-17 dev CUA 全断终局收尾）。
 *
 * 背景：node-repl 的 CUA runtime 是纯客户端（createComputerUseRuntime 直连 broker
 * socket），Helper idle 自眠/自灭后 socket 无人监听，调用恒报「starting up, not
 * accepting connections」直到 cell 超时。上游同构（node-repl-host 上游也只连不拉），
 * 官方靠 agent 会话内 zcode-cua 切段（drora-cua MCP）的 ensureBrokerForRetry 懒启动
 * 维持 Helper 存活；但 node_repl 的 computer use skill 用法（agent.computerUse.*）
 * 不经过切段调用，Helper 死后无人重拉。
 *
 * 修复：runtime 已有的 ensureBrokerAvailable 钩子（zcode-cua runtime.ts，每次
 * execute 前调用）在此接线——探活 socket，不活则用「设置页 standalone 发射同款」
 * 直发 Helper（open -n -g + escape argv；2026-11-17 手动同款直发实测可完整服务
 * list_applications 等真实调用）。Helper 安装由 host 侧安装器负责（本模块不安装，
 * 未安装时探活失败如实上抛——与官方 fail 语义一致）。
 */

const PROBE_TIMEOUT_MS = 800;
const RELAUNCH_PROBE_BUDGET_MS = 8_000;
const RELAUNCH_PROBE_INTERVAL_MS = 300;

/** 解析 Helper 安装位置：ZCODE_HOME（host 已注入全进程树）+ 变体目录。 */
function resolveInstalledHelperAppPath(env: NodeJS.ProcessEnv): string | null {
  const home = env.ZCODE_HOME?.trim() || env.DRORA_HOME?.trim();
  if (!home) return null;
  const devVariant = env.DRORA_CUA_HELPER_INSTALL_VARIANT?.trim() === "dev-desktop";
  const root = devVariant ? join(home, "computer-use", "dev") : join(home, "computer-use");
  const appName = devVariant ? "Drora Computer Use Dev.app" : "Drora Computer Use.app";
  const appPath = join(root, appName);
  return existsSync(join(appPath, "Contents", "MacOS")) ? appPath : null;
}

function probeSocketAlive(socketPath: string, timeoutMs = PROBE_TIMEOUT_MS): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = createConnection(socketPath);
    const finish = (alive: boolean) => {
      socket.destroy();
      resolve(alive);
    };
    socket.setTimeout(timeoutMs, () => finish(false));
    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
  });
}

/** open -n -g 直发 Helper 监听指定 socket；fire-and-forget（成败由后续探活判定）。 */
function launchHelperOnSocket(appPath: string, socketPath: string, env: NodeJS.ProcessEnv): void {
  const devEscape =
    env.ZCODE_CUA_HELPER_ALLOW_UNSIGNED_LOCAL?.trim() === "1" ||
    env.DRORA_CUA_HELPER_ALLOW_UNSIGNED_LOCAL?.trim() === "1";
  const args = ["-n", "-g", appPath, "--args", "--socket", socketPath];
  if (devEscape) args.push("--allow-external-broker-client-local-dev");
  // open 即返即退；Helper 由 LaunchServices 拉起（ppid=1，无 launcher 门）。
  const child = spawn("/usr/bin/open", args, { stdio: "ignore", detached: true });
  child.unref();
}

/**
 * ensureBrokerAvailable 实现：socket 活则直过；不活则直发 Helper 并在预算内探活。
 * 并发串行（同 socket 在途发射共享），不向调用方泄漏 rejection 之外的中间态。
 */
const inFlight = new Map<string, Promise<void>>();

export function ensureCuaBrokerAvailable(env: NodeJS.ProcessEnv): Promise<void> {
  const socketPath = env.ZCODE_CUA_PERMISSION_BROKER_SOCKET?.trim();
  if (!socketPath) return Promise.resolve();
  const existing = inFlight.get(socketPath);
  if (existing) return existing;
  const task = (async () => {
    if (await probeSocketAlive(socketPath)) return;
    const appPath = resolveInstalledHelperAppPath(env);
    if (!appPath) return; // 未安装：如实放行，runtime 随后按 unavailable 上抛
    launchHelperOnSocket(appPath, socketPath, env);
    const deadline = Date.now() + RELAUNCH_PROBE_BUDGET_MS;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, RELAUNCH_PROBE_INTERVAL_MS));
      if (await probeSocketAlive(socketPath)) return;
    }
    // 预算内未就绪：放行（runtime 连接错误如实传播——与切段「not-ready 可重试」语义一致）
  })().finally(() => {
    inFlight.delete(socketPath);
  });
  inFlight.set(socketPath, task);
  return task;
}
