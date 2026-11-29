// Drora 还原 CUA 的 spawn 适配；独立持有每个 Helper 的启动/撤销状态。
import { randomBytes } from "node:crypto";
import { createServiceLogger } from "#src/logger/serviceLogger.js";
import {
  BROKER_SOCKET_ENV,
  clearCuaProductHelperAgentEnvUnavailable,
  hasCuaProductHelperAgentEnvUnavailable,
  isCuaHelperError,
  markCuaProductHelperAgentEnvUnavailable,
  resolveBrokerSocketPath,
  waitForCuaHelperStartup,
  type CuaHelperHost,
  type CuaHelperTransportHandle,
} from "#src/cua-permission-broker/index.js";
import { getStableCuaPipeName } from "#src/cua-permission-broker/stableCuaTransport.js";
import { ZCODE_CUA_PLUGIN_AUTHORITY_ENV_KEY, DRORA_CUA_BROKER_TOKEN_ENV_KEY } from "@drora/shared";

const CUA_PRODUCT_HELPER_AGENT_ENV_RETRY_MS = 30_000;

const CUA_HELPER_HEALTH_TIMEOUT_MS = 30_000;

const CUA_PRODUCT_HELPER_SPAWN_READY_DEADLINE_MS = 1_000;

/**
 * 官方稳定 lane 的 agent env（报告 S08 + C2 判定，docs/cua-official-flow-report.md:251/:503-505）：
 * 官方 resolveSpawnEnv 在 CUA 启用（darwin/win32）时无条件注入
 * `ZCODE_CUA_PERMISSION_BROKER_SOCKET=resolveBrokerSocketPath()`（host env 覆盖或默认
 * `<runtimeDir>/broker.sock`；win32=host 进程内 memoize 管道 getStableCuaPipeName，即
 * 官方 dm()/QA()）+ `ZCODE_CUA_PLUGIN_AUTHORITY=randomBytes(16).hex`（每 spawn 新铸），
 * 不以托管 Helper 健康为门；host 管理的 mint 随机路径仅供产品 resolver（uMe）lane
 * 与权限刷新 lane 使用。托管 Helper 死亡后 agent 内 SDK（runtime ensureBrokerAvailable）
 * 在同一条稳定 socket 上懒复活，不再落到随 Helper 一起死掉的 mint 路径上
 * （差异清单②③修复）。BROKER_UNAVAILABLE 键的官方写方仅 win32 recipe 解析失败
 * 分支（C1 判定 :497-499，位于 node.ts 懒 lane），本文件不再写该键。
 */
function stableCuaAgentEnv(): Record<string, string> {
  return {
    [BROKER_SOCKET_ENV]:
      process.platform === "win32" ? getStableCuaPipeName() : resolveBrokerSocketPath(),
    [ZCODE_CUA_PLUGIN_AUTHORITY_ENV_KEY]: randomBytes(16).toString("hex"),
  };
}

const cuaProductHelperAgentEnvRetryAt = new WeakMap<Pick<CuaHelperHost, "start">, number>();

const cuaProductHelperTrackedStart = new WeakMap<Pick<CuaHelperHost, "start">, Promise<unknown>>();

const cuaProductHelperReservedSpawns = new WeakSet<Pick<CuaHelperHost, "start">>();

const cuaProductHelperTransportSpawns = new WeakSet<Pick<CuaHelperHost, "start">>();

function trackCuaProductHelperStartup(
  host: Pick<CuaHelperHost, "start">,
  startup: Promise<unknown>,
): void {
  if (cuaProductHelperTrackedStart.get(host) === startup) return;
  cuaProductHelperTrackedStart.set(host, startup);
  void startup.then(
    () => {
      cuaProductHelperAgentEnvRetryAt.delete(host);
      cuaProductHelperReservedSpawns.delete(host);
      cuaProductHelperTransportSpawns.delete(host);
      if (cuaProductHelperTrackedStart.get(host) === startup) {
        cuaProductHelperTrackedStart.delete(host);
      }
    },
    () => {
      // The caller may already have timed out while the shared 30s startup continued. Its eventual
      // failure must still establish backoff; otherwise every new task immediately repeats install/
      // launch/health work during a persistent failure.
      cuaProductHelperAgentEnvRetryAt.set(host, Date.now() + CUA_PRODUCT_HELPER_AGENT_ENV_RETRY_MS);
      if (cuaProductHelperReservedSpawns.delete(host)) {
        // 有 Agent 拿着预留 tuple 而 Helper 最终没起来 → 仅标记后续 spawn fail-closed，
        // 不反向销毁已有 Agent。
        markCuaProductHelperAgentEnvUnavailable(host);
      }
      if (cuaProductHelperTransportSpawns.delete(host)) {
        markCuaProductHelperAgentEnvUnavailable(host);
      }
      if (cuaProductHelperTrackedStart.get(host) === startup) {
        cuaProductHelperTrackedStart.delete(host);
      }
    },
  );
}

export async function buildCuaProductHelperAgentEnv(
  host:
    | (Pick<CuaHelperHost, "start"> &
        Partial<
          Pick<
            CuaHelperHost,
            "running" | "checkHealth" | "reservedTransport"
          > & {
            waitForTransport(timeoutMs?: number): Promise<CuaHelperTransportHandle>;
          }
        >)
    | undefined,
  logger = createServiceLogger("cua-product-helper"),
): Promise<Record<string, string>> {
  if (!host) return {};
  if (hasCuaProductHelperAgentEnvUnavailable(host)) {
    // marker 可能已过时：权限授予或后台冷启动完成后，Helper 已恢复，但内置插件尚未加载，
    // 没有新的 resolver 调用来清理 marker。历史上这会让第二次打开应用仍显示 0 tools。
    // 只做一次有界短探针：健康时清 marker（恢复产品 resolver lane 的 admission）。
    // agent env 本身不依赖 marker——官方稳定 lane 不以托管 Helper 健康为门
    // （见 stableCuaAgentEnv 注释），两侧互不阻塞。
    // 此处和 reconcileRecoveredHelper 都只收敛后续 spawn 的 admission，不回收已有 Agent。
    if (host.running && host.checkHealth) {
      try {
        await host.checkHealth(CUA_PRODUCT_HELPER_SPAWN_READY_DEADLINE_MS);
        clearCuaProductHelperAgentEnvUnavailable(host);
      } catch {
        // helper 仍在恢复（冷启动 / 轮换在途）——不阻塞，交给下一次 demand boundary。
      }
    }
    if (hasCuaProductHelperAgentEnvUnavailable(host)) {
      // 官方同场景（托管 Helper 恢复在途）仍注入稳定 socket，由 agent 内 SDK 懒复活
      // （差异清单③：fail-closed 到 BROKER_UNAVAILABLE 键曾让冷启动窗口 spawn 的
      // agent 全程 CUA 不可用直到下一次 spawn）。
      return stableCuaAgentEnv();
    }
  }
  const retryAt = cuaProductHelperAgentEnvRetryAt.get(host);
  // 非阻塞设计（用户硬约束）：spawn 绝不卡在冷启动上。warm helper（host.running）走快速
  // checkHealth（1s 上限，健康 helper 毫秒级返回；只有病态 helper 才吃满，可接受）；cold helper
  // 已有安全预留时立即返回，否则走有界 1s deadline race。resolver 会在后续 request boundary
  // 收敛后续 spawn admission；agent env 恒为稳定 socket（官方 S08 无健康门），托管 Helper
  // 未就绪时由 agent 内 SDK 在稳定 socket 上懒复活，冷启动窗口 spawn 的 agent 不再全程不可用。
  // 绝不从后台 completion 异步打断首个 session，也绝不让 spawn 等 10s。
  //
  // confused-deputy 防线保持：agent env 恒带 broker socket 凭据（稳定路径 + 每 spawn
  // authority），CLI 捕获后按可信链盖章——CLI 全局配置里存在 drora-cua 时，agent 不会按
  // 原始无 broker 凭据启动 MCP 子进程绕过 Helper broker（Python MCP 成为 TCC 执行主体的
  // 路径仍被关死）；此前 fail-closed 到 BROKER_UNAVAILABLE（无 socket）反而不是官方形态
  // （官方键写面仅 win32 recipe 失败分支，C1）。
  try {
    if (host.running && host.checkHealth) {
      // start() intentionally returns an existing handle without probing. The health probe here
      // only heals the product-resolver admission state; the agent env no longer carries the
      // host tuple (official stable lane), so a stale tuple can no longer leak into spawns.
      await host.checkHealth(1000);
      // A successful resolver rotation may have recovered the same host while an earlier spawn
      // failure left a retry marker. Healthy live credentials always supersede stale backoff.
      cuaProductHelperAgentEnvRetryAt.delete(host);
      if (hasCuaProductHelperAgentEnvUnavailable(host)) {
        return stableCuaAgentEnv();
      }
    } else if (retryAt && Date.now() < retryAt) {
      // 退避窗口只收敛托管 Helper 的重复拉起；agent env 仍按官方形态注入稳定 socket。
      return stableCuaAgentEnv();
    }
    const startup = host.start();
    trackCuaProductHelperStartup(host, startup);
    if (host.waitForTransport) {
      // Windows named pipes cannot reserve/rename a final socket. The Helper sends
      // transport_ready once the pipe is bound; the bounded wait below still drives
      // the shared startup (native/UIA initialization) and admission bookkeeping.
      await waitForCuaHelperStartup(
        host.waitForTransport(CUA_PRODUCT_HELPER_SPAWN_READY_DEADLINE_MS),
        CUA_PRODUCT_HELPER_SPAWN_READY_DEADLINE_MS,
      );
      if (hasCuaProductHelperAgentEnvUnavailable(host)) {
        return stableCuaAgentEnv();
      }
      cuaProductHelperTransportSpawns.add(host);
      cuaProductHelperAgentEnvRetryAt.delete(host);
      // agent env 不再透传 transport tuple：官方稳定 lane 在 win32 注入 host 进程内
      // memoize 的稳定管道 getStableCuaPipeName()（与托管 Helper 监听管同名，实测
      // resolveSpawnEnv [fl]=QA()，差异清单②）；token 注入面已随 R10 退役。
      return stableCuaAgentEnv();
    }
    // 预留 tuple 只用于准入记账（reservedSpawns 让共享 startup 最终失败时能标记
    // resolver lane 的 unavailable）；agent env 恒为稳定 socket（差异清单②），
    // 不再透传 reserved.socketPath（随 Helper 死亡的 mint 路径）。
    const reserved = host.reservedTransport;
    if (reserved && !hasCuaProductHelperAgentEnvUnavailable(host)) {
      cuaProductHelperReservedSpawns.add(host);
      cuaProductHelperAgentEnvRetryAt.delete(host);
      return stableCuaAgentEnv();
    }
    // 有界 deadline race：cold launch 没在 1s 内 ready 时走 catch 收敛记账。waitForCuaHelperStartup
    // 超时抛 caller_timeout（被下面 catch 当作"后台仍在跑"，不额外设 retryAt）。
    await waitForCuaHelperStartup(startup, CUA_PRODUCT_HELPER_SPAWN_READY_DEADLINE_MS);
    // Another concurrent spawn may have timed out while this caller was waiting on the shared
    // startup. The admission marker only gates the product resolver lane now; the agent env
    // stays on the official stable socket in every state.
    if (hasCuaProductHelperAgentEnvUnavailable(host)) {
      return stableCuaAgentEnv();
    }
    cuaProductHelperAgentEnvRetryAt.delete(host);
    return stableCuaAgentEnv();
  } catch (error) {
    // caller_timeout 仅表示共享的 30s startup 仍在后台运行；trackCuaProductHelperStartup 会在其
    // 真正失败时建立 backoff。这里提前退避会让已经 ready 的 Helper 仍被后续 Agent 错误禁用。
    const isCallerTimeout = isCuaHelperError(error) && error.code === "caller_timeout";
    if (isCallerTimeout) {
      // 冷启动 rendezvous 记账：Helper 还在起，host 已占住 final socket 并预留 tuple。
      // agent env 已不依赖该 tuple（官方稳定 lane）；此处 reservedSpawns 只保证共享
      // startup 最终失败时能标记 resolver lane 的 unavailable（不回收已有 Agent）。
      const reserved = host.reservedTransport;
      if (reserved && !hasCuaProductHelperAgentEnvUnavailable(host)) {
        cuaProductHelperReservedSpawns.add(host);
        cuaProductHelperAgentEnvRetryAt.delete(host);
        return stableCuaAgentEnv();
      }
    }
    // 以下记账只收敛产品 resolver lane 的 admission（uMe 链 stamping）；agent env 恒为
    // 稳定 socket——官方同场景仍注入并由 agent 内 SDK 懒复活（差异清单③），冷启动窗口
    // spawn 的 agent 不再全程 CUA 不可用。
    markCuaProductHelperAgentEnvUnavailable(host);
    if (!isCallerTimeout) {
      cuaProductHelperAgentEnvRetryAt.set(host, Date.now() + CUA_PRODUCT_HELPER_AGENT_ENV_RETRY_MS);
    }
    logger.warn(
      undefined,
      `Computer Use Helper startup did not complete for this agent spawn; product MCP admission stays gated while the agent keeps the stable broker socket env for SDK lazy revival (${cuaHelperStartErrorDetail(error)})`,
    );
    return stableCuaAgentEnv();
  }
}

function cuaHelperStartErrorDetail(error: unknown): string {
  return isCuaHelperError(error)
    ? `${error.code}: ${error.message}`
    : error instanceof Error
      ? error.message
      : String(error);
}
