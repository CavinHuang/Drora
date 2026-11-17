// oxlint-disable-file -- Computer Use 运行时入口（发行物中此入口一直为 fail-closed，
// 真实工具流走 MCP → helper broker；这里按 node-repl-host 的消费契约做语义还原：
// execute({ toolName, arguments }) → 以每次调用一条连接的方式与 Helper broker 交换，
// 连接/鉴权/协议封装复用 broker/client.ts 的 brokerExchange（per-call 连接语义）。
import { BrokerError, BROKER_SOCKET_ENV, brokerExchange } from "./broker/client.js";

// node-repl-host(src/cua-broker.ts、server.ts)按名导入这两个类型;开源剥离的
// 占位 d.ts 未携带,这里以命名导出补齐消费契约。
export interface ComputerUseRuntimeContext {
  sessionId?: string;
  runtimeScope?: string;
  workspaceKey?: string;
  workspacePath?: string;
  workspaceIdentity?: string;
  remoteSessionId?: string;
  turnId?: string;
  clientMode?: string;
  deliveryKind?: string;
}

export interface ComputerUseRuntime {
  execute(input: {
    toolName: string;
    arguments?: unknown;
    context?: ComputerUseRuntimeContext;
    signal?: AbortSignal;
  }): Promise<unknown>;
  closeSession(context?: ComputerUseRuntimeContext): Promise<void>;
  dispose(): Promise<void>;
}

interface RuntimeContextLike extends ComputerUseRuntimeContext {
  sessionId?: string;
  runtimeScope?: string;
  workspaceKey?: string;
  workspacePath?: string;
  workspaceIdentity?: string;
  remoteSessionId?: string;
  turnId?: string;
  clientMode?: string;
  deliveryKind?: string;
}

interface RuntimeOptionsLike {
  brokerSocketPath?: string;
  refreshMarkerPath?: string;
  ensureBrokerAvailable?: () => Promise<void>;
  env?: NodeJS.ProcessEnv;
}

// R10（2026-11-10，manifest 七十七轮）：token env 死读清理——官方 0.6.5 全线零 token
// （切段 upstream/zcode-cua-0.6.5.index.js:44889-44896 createComputerUseRuntime 无
// token 读；:37522/:37551-37556 authenticate 载荷仅 clientApiVersion+身份字段），
// ZCODE_CUA_PERMISSION_BROKER_TOKEN / DRORA_CUA_PERMISSION_BROKER_TOKEN 两键的
// 读取与常量随之退役；BROKER_SOCKET_ENV（ZCODE_ 面，R1 级键迁移产物）保留。

function readTrimmed(env: NodeJS.ProcessEnv, key: string): string | undefined {
  const raw = env[key];
  if (typeof raw !== "string") return undefined;
  return raw.trim().length > 0 ? raw : undefined;
}

export function createComputerUseRuntime(options: RuntimeOptionsLike = {}): {
  execute(input: {
    toolName: string;
    arguments?: unknown;
    context?: RuntimeContextLike;
    signal?: AbortSignal;
  }): Promise<unknown>;
  closeSession(_context?: RuntimeContextLike): Promise<void>;
  dispose(): Promise<void>;
} {
  const env = options.env ?? process.env;
  const socketPath = options.brokerSocketPath ?? readTrimmed(env, BROKER_SOCKET_ENV);
  // 官方 BrokerClient 懒启动兜底（还原自官方 ZCode.app 3.18.x 实物 dist
  // glm/packages/node-repl-host/dist/mcp/server.js:121687：
  // `ensureBrokerAvailable: options.ensureBrokerAvailable ?? (() =>
  //  ensureStandaloneHelperLaunched(socketPath, env))`——Helper idle 自眠/退出后，
  // 下一次调用前由 runtime 自身把 Helper 直发拉起（见下方实现注释）。
  const ensureBroker =
    options.ensureBrokerAvailable ?? (() => ensureStandaloneHelperLaunched(socketPath, env));
  // 官方 warmup 重试参数（dist :113991-113993 DEFAULT_WARMUP_DEADLINE=2s /
  // BACKOFF_BASE=150ms / BACKOFF_CAP=750ms；:115285 ENSURE_BROKER_COOLDOWN_MS=5s）。
  const WARMUP_DEADLINE_MS = 2_000;
  const BACKOFF_BASE_MS = 150;
  const BACKOFF_CAP_MS = 750;
  const ENSURE_COOLDOWN_MS = 5_000;
  const OUTER_DEADLINE_MS = 30_000;
  let ensureCooldownUntil = 0;
  /** 官方 ensureBrokerForRetry（dist :115473-115487）：5s 冷却内只真正拉起一次（重复 open
   *  会被 LaunchServices 单实例 flock 拒掉）；冷却期返回 true 让重试环延窗（拉起已在途）。 */
  const ensureBrokerForRetry = async (): Promise<boolean> => {
    const now = Date.now();
    if (now < ensureCooldownUntil) return true;
    ensureCooldownUntil = now + ENSURE_COOLDOWN_MS;
    try {
      await ensureBroker();
    } catch {
      // 官方：钩子自身失败吞掉，重试环给出真实连接错误。
    }
    return true;
  };
  /** 连接建立失败（not-sent 类）：ENOENT/ECONNREFUSED——官方 callWithWarmupRetry 只对这类
   *  broker_unavailable 重试；「已发送未应答」（closed before reply）按 possibly_sent 不重试。 */
  const isConnectNotSentError = (message: string): boolean =>
    message.includes("ENOENT") || message.includes("ECONNREFUSED");

  return {
    async execute(input: {
      toolName: string;
      arguments?: unknown;
      context?: RuntimeContextLike;
      signal?: AbortSignal;
    }): Promise<unknown> {
      if (!socketPath) {
        throw new BrokerError("Computer Use broker socket is not configured for this session.", {
          code: "unavailable",
        });
      }
      if (input.signal?.aborted) {
        throw new BrokerError("Computer Use request was aborted.", { code: "cancelled" });
      }
      // 官方 callWithWarmupRetry 语义还原（dist :114970-115045）：调用失败于连接建立
      // （not-sent）时——先过冷却地拉起 Helper（onUnavailable；launchInFlight 后重试
      // 窗展到外层 deadline，覆盖 Helper 冷启动），指数退避（150ms×2^n 上限 750ms）
      // 后重试；无拉起或窗口耗尽时按原错误上抛。
      const startedAt = Date.now();
      const absoluteDeadline = startedAt + OUTER_DEADLINE_MS;
      let launchInFlight = false;
      let attempt = 0;
      for (;;) {
        try {
          // R10：brokerExchange 的 authenticate 不再携带 token（官方 0.6.5 authenticate
          // 载荷仅 clientApiVersion+身份字段，切段 :37551-37556）；空参数 authenticate
          // 由 Helper 侧 peer 身份模型置位为 tool 角色——per-call 连接即完成 Helper 认领。
          const result = (await brokerExchange({
            socketPath,
            method: input.toolName,
            params: (input.arguments ?? {}) as Record<string, unknown>,
          })) as {
            ok?: boolean;
            result?: unknown;
            error?: { code?: string; message?: string };
          };
          if (result && result.ok === false) {
            // 透传 Helper 的错误码与消息（method_not_found / not_authorized / ...）
            const code = result.error?.code ?? "broker_error";
            const message = result.error?.message ?? "Computer Use broker call failed.";
            throw new BrokerError(message, { code });
          }
          return (result as { result?: unknown })?.result ?? null;
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          if (error instanceof BrokerError || !isConnectNotSentError(message)) {
            throw error;
          }
          attempt += 1;
          const now = Date.now();
          if (now >= absoluteDeadline) throw error;
          const launched = await ensureBrokerForRetry();
          launchInFlight = launchInFlight || launched;
          const stopAt = launchInFlight
            ? absoluteDeadline
            : Math.min(absoluteDeadline, startedAt + WARMUP_DEADLINE_MS);
          const remaining = stopAt - Date.now();
          if (remaining <= 0) throw error;
          const raw = BACKOFF_BASE_MS * Math.pow(2, attempt - 1);
          await new Promise((resolveSleep) =>
            setTimeout(resolveSleep, Math.max(0, Math.min(raw, BACKOFF_CAP_MS, remaining))),
          );
          if (Date.now() >= stopAt) throw error;
        }
      }
    },
    async closeSession(_context?: RuntimeContextLike): Promise<void> {
      // 会话资源由 Helper 侧按连接生命周期回收；宿主每调用一连接，无驻留状态。
    },
    async dispose(): Promise<void> {},
  };
}

// —— 官方懒启动链还原（证据：官方 ZCode.app 3.18.x dist server.js:121790-121846
// `ensureStandaloneHelperLaunched` / `launchHelperApp`，:121657-121670
// `helperLogDateStamp`/`helperLogDirectory`/`helperExitLogPathFor`，:83666-83673
// cps/multiCursor 判定；安装器/发射参数构造复用本仓已还原件
// helper-installer.ts qu / helper-launcher.ts JC·Gre·Wz·XC / trust-policy.ts bn）——

function cpsActivationDisableRequested(env: NodeJS.ProcessEnv): boolean {
  const raw = env.ZCODE_CUA_DISABLE_CPS_ACTIVATION?.trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "on" || raw === "yes";
}

function multiCursorOverlayDisableRequested(env: NodeJS.ProcessEnv): boolean {
  const raw = env.ZCODE_CUA_DISABLE_MULTI_CURSOR_OVERLAY?.trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "on" || raw === "yes";
}

function helperLogDateStamp(now: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

async function helperExitLogPathFor(_socketPath: string, env: NodeJS.ProcessEnv): Promise<string> {
  const { join } = await import("node:path");
  const { brokerRuntimeDir } = await import("./broker/socket-path.js");
  const { XC: resolveCuaHelperInstallRoot } = await import("./broker/server/helper-launcher.js");
  const root = resolveCuaHelperInstallRoot(env);
  const dir = root ? join(root, "logs") : brokerRuntimeDir(env);
  return join(dir, `zcode-cua-helper-${helperLogDateStamp(new Date())}.jsonl`);
}

/**
 * Helper 懒启动（官方 ensureStandaloneHelperLaunched 语义还原）：
 * - win32：官方走 ensureWindowsHelperForked（recipe fork）——本仓 win32 链由 services
 *   侧托管（windowsDevHelperHost），此处对齐保留边界（mac 战役范围；win 对齐归 W1-W3）。
 * - darwin：官方顺序——① env 注入的 bundled dev app 存在时经安装器幂等刷新后发射；
 *   ② 否则 standalone 安装候选（安装根 + 变体名）首个存在者直接发射。
 * 未安装（无候选）时静默返回：后续 brokerExchange 连接失败按 unavailable 如实上抛
 * （官方同款 fail 语义）。
 */
async function ensureStandaloneHelperLaunched(
  socketPath: string | undefined,
  env: NodeJS.ProcessEnv,
): Promise<void> {
  if (process.platform === "win32") return;
  if (process.platform !== "darwin") return;
  if (!socketPath) return;
  const { existsSync } = await import("node:fs");
  const bundledDevAppPath = env.ZCODE_CUA_BUNDLED_HELPER_APP_PATH?.trim();
  if (bundledDevAppPath && existsSync(bundledDevAppPath)) {
    const { qu } = await import("./broker/server/helper-installer.js");
    const refreshed = await qu({ env, bundledAppPath: bundledDevAppPath }).ensureInstalled();
    await launchHelperApp(refreshed, socketPath, env);
    return;
  }
  const { Wz } = await import("./broker/server/helper-launcher.js");
  const candidates = Wz(env);
  const appPath = candidates.find((candidate) => existsSync(candidate));
  if (!appPath) return;
  await launchHelperApp(appPath, socketPath, env);
}

/** 直发 Helper（官方 launchHelperApp 逐语义还原：JC 构造 + open 5s，失败静默交后续连接错误）。 */
async function bnAlias(env: NodeJS.ProcessEnv): Promise<boolean> {
  const { bn } = await import("./broker/server/trust-policy.js");
  return bn(env);
}

async function launchHelperApp(
  appPath: string,
  socketPath: string,
  env: NodeJS.ProcessEnv,
): Promise<void> {
  const { execFile } = await import("node:child_process");
  const { promisify } = await import("node:util");
  const { JC, Gre } = await import("./broker/server/helper-launcher.js");
  const args = JC(
    {
      appPath,
      socketPath,
      // 官方 121819-121823：产品链恒开项（PiP / ghost cursor）与按天分文件 exit log。
      pipMode: true,
      ghostCursorOverlay: true,
      exitLogPath: await helperExitLogPathFor(socketPath, env),
      // 官方 121826-121829：dev runtime（bn）的 Helper 是开发签名，不带成对 escape
      // 会被 launcher 签名校验拒启动（2026-09-10 链④事故，官方注释原文）。
      ...(await bnAlias(env)
        ? { allowUnsignedLauncherLocalDev: true, allowExternalBrokerClientLocalDev: true }
        : {}),
      // 官方 121830-121836：实验开关按 env 透传（判定收在 helperConstants）。
      ...(cpsActivationDisableRequested(env) ? { disableCpsActivation: true } : {}),
      ...(multiCursorOverlayDisableRequested(env) ? { disableMultiCursorOverlay: true } : {}),
    },
    // 官方 121838-121842：launcher pid 由 desktop 注入（ZCODE_CUA_LAUNCHER_PID），
    // Helper 侧原生签名校验按 identifier pin；漏传只是让该门失败，缺省回落本进程。
    Gre(env) ?? undefined,
  );
  await promisify(execFile)("/usr/bin/open", args, { timeout: 5000 }).catch(() => {});
}
