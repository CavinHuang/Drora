// oxlint-disable-file -- Computer Use 运行时入口（发行物中此入口一直为 fail-closed，
// 真实工具流走 MCP → helper broker；这里按 node-repl-host 的消费契约做语义还原：
// execute({ toolName, arguments }) → 以每次调用一条连接的方式与 Helper broker 交换，
// 连接/鉴权/协议封装复用 broker/client.ts 的 brokerExchange（per-call 连接语义）。
// G1 修复：socketPath 装配接入本仓 socket-path.ts 的官方同款 resolveBrokerSocketPath
// （依据见 createComputerUseRuntime 内注释）。
import { resolveBrokerSocketPath } from "./broker/socket-path.js";
// 官方 runtime 装配（dist server.js:121680-121788）：BrokerClient + 会话池 + 工具面。
// 上游开源仓无 zcode-cua 源（仅 zcode-cua-plugin 壳），工具面/BrokerClient 以本仓
// mcp/ 已还原件为准（其自身逐行锚定官方 dist，见各自文件头）。
import { BrokerClient } from "./mcp/client.js";
import { TOOL_DEF_BY_NAME, TOOL_REGISTRY_MAP, withActionPolicy } from "./mcp/tools.js";
import {
  AccessibilitySession,
  ActionSettler,
  InputHoldRegistry,
  KillSwitch,
  REMOVED_TOOL_GUIDANCE,
  cleanupStdioSession,
  currentAccessibilitySession,
} from "./mcp/session.js";
import { CUA_HELPER_INSTALL_VARIANT_ENV } from "./broker/helperConstants.js";
import { isCuaLocalDevelopmentRuntime } from "./broker/server/helperRuntimeTrustPolicy.js";
import { buildHelperOpenArgs, resolveLauncherPid, standaloneHelperCandidatePaths } from "./broker/server/helperLauncher.js";
import { createCuaHelperInstaller } from "./broker/server/helperInstaller.js";
import { brokerRuntimeDir } from "./broker/socketPath.js";
import { HELPER_ADDON_ENV, HELPER_DISABLE_MULTI_CURSOR_OVERLAY_ARG, HELPER_GHOST_CURSOR_OVERLAY_ARG, ZCODE_CUA_WIN_HELPER_RECIPE_ENV, cpsActivationDisableRequested, multiCursorOverlayDisableRequested } from "./broker/helperConstants.js";
import { join } from "node:path";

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
  /** cell 标题（badge 文案，官方 dist:121749-121750）。 */
  actionTitle?: string;
  /** 链路 trace（官方 dist:121751-121753）。 */
  trace?: { traceId?: string; spanId?: string; parentSpanId?: string };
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
// 读取与常量随之退役；BROKER_SOCKET_ENV（ZCODE_ 面，R1 级键迁移产物）保留——G1 起
// 其读取随官方装配收进 resolveBrokerSocketPath（socket-path.ts），本文件不再直读。

function readTrimmed(env: NodeJS.ProcessEnv, key: string): string | undefined {
  const raw = env[key];
  if (typeof raw !== "string") return undefined;
  return raw.trim().length > 0 ? raw : undefined;
}
// ---- 以下声明逐字还原自官方 4.0.0 引擎 bundle 的 runtime 模块（specs/cua-engine-alignment.md §四.2） ----
export function createComputerUseRuntime(options) {
  const env = options.env ?? process.env;
  const socketPath = options.brokerSocketPath ?? resolveBrokerSocketPath({ env });
  const broker = new BrokerClient({
    socketPath,
    operationHooks: sessionOperationHooks(),
    refreshMarkerPath: options.refreshMarkerPath,
    ensureBrokerAvailable: options.ensureBrokerAvailable ?? (() => ensureStandaloneHelperLaunched(socketPath, env))
  });
  const sessions = /* @__PURE__ */ new Map();
  let sessionAdmission = Promise.resolve();
  const sessionKeyFor = (context) => {
    const workspaceKey = context.workspaceKey?.trim() || context.workspaceIdentity?.trim() || context.workspacePath?.trim() || "__unknown_workspace__";
    return [workspaceKey, context.remoteSessionId?.trim() || "__local__", context.sessionId.trim()].join(
      "\0"
    );
  };
  const createSession = (context) => {
    const sessionKey = sessionKeyFor(context);
    const deps = {
      broker,
      session: new AccessibilitySession(),
      sessionKey,
      killSwitch: new KillSwitch(),
      inputHolds: new InputHoldRegistry(sessionKey),
      // settle 状态跟着 runtime session 走（§6.4/§6.5），不跟 Worker：模型代码换一次
      // Worker 不该把"刚点过这个 app"的记账清空。
      settler: new ActionSettler()
    };
    const handlers = /* @__PURE__ */ new Map();
    for (const name of TOOL_REGISTRY_MAP.keys()) {
      const toolName = name;
      const def = TOOL_DEF_BY_NAME.get(toolName);
      if (!def) throw new Error(`Computer Use runtime missing handler for ${toolName}`);
      handlers.set(toolName, withActionPolicy(toolName, def.buildHandler(deps), deps));
    }
    return { deps, handlers };
  };
  const sessionFor = async (context) => {
    const key = sessionKeyFor(context);
    const previousAdmission = sessionAdmission;
    let releaseAdmission = () => void 0;
    sessionAdmission = new Promise((resolve42) => {
      releaseAdmission = resolve42;
    });
    await previousAdmission;
    try {
      let session = sessions.get(key);
      if (!session) {
        if (sessions.size >= MAX_SESSION_COUNT) {
          const oldest = sessions.keys().next().value;
          if (oldest) {
            const evicted = sessions.get(oldest);
            sessions.delete(oldest);
            await cleanupStdioSession(evicted?.deps).catch(() => void 0);
          }
        }
        session = createSession(context);
        sessions.set(key, session);
      }
      return session;
    } finally {
      releaseAdmission();
    }
  };
  const requestMetaFor = (context) => ({
    runtime_scope: context.runtimeScope ?? "main",
    session_id: context.sessionId,
    ...context.actionTitle ? { title: context.actionTitle } : {},
    ...context.turnId ? { turn_id: context.turnId } : {},
    ...context.trace?.traceId ? { trace_id: context.trace.traceId } : {},
    ...context.trace?.spanId ? { span_id: context.trace.spanId } : {},
    ...context.trace?.parentSpanId ? { parent_span_id: context.trace.parentSpanId } : {},
    client_mode: context.clientMode ?? "desktop-continuous",
    delivery_kind: context.deliveryKind ?? context.clientMode ?? "desktop-continuous"
  });
  return {
    async execute(input22) {
      const session = await sessionFor(input22.context);
      const def = TOOL_REGISTRY_MAP.get(input22.toolName);
      const handler = session.handlers.get(input22.toolName);
      if (!def || !handler) {
        const replacement = REMOVED_TOOL_GUIDANCE[input22.toolName];
        throw new Error(
          `Unknown Computer Use tool: ${input22.toolName}.` + (replacement ? ` ${replacement}` : "")
        );
      }
      const parsed = def.schema.parse(input22.arguments ?? {});
      return await handler(parsed, {
        signal: input22.signal,
        _meta: { [REQUEST_CONTEXT_META_KEY]: requestMetaFor(input22.context) }
      });
    },
    async closeSession(context) {
      const key = sessionKeyFor(context);
      const session = sessions.get(key);
      if (!session) return;
      await cleanupStdioSession(session.deps);
      sessions.delete(key);
    },
    async dispose() {
      await Promise.all(
        [...sessions.values()].map(async (session) => {
          await cleanupStdioSession(session.deps).catch(() => void 0);
        })
      );
      sessions.clear();
    }
  };
}

var MAX_SESSION_COUNT = 128;

// 官方 runtime 模块自带的请求上下文 _meta 键（与 mcp/tools.ts 的同名常量同值，各自模块各一份）。
const REQUEST_CONTEXT_META_KEY = "com.zcode/request-context";

function sessionOperationHooks(fallback?) {
  return () => currentAccessibilitySession() ?? fallback;
}



// —— 官方懒启动链还原（证据：官方 ZCode.app 3.18.x dist server.js:121790-121846
// `ensureStandaloneHelperLaunched` / `launchHelperApp`，:121657-121670
// `helperLogDateStamp`/`helperLogDirectory`/`helperExitLogPathFor`，:83666-83673
// cps/multiCursor 判定；安装器/发射参数构造复用本仓已还原件
// helper-installer.ts createCuaHelperInstaller / helper-launcher.ts buildHelperOpenArgs·resolveLauncherPid·standaloneHelperCandidatePaths·XC / trust-policy.ts isCuaLocalDevelopmentRuntime）——



// 修复原因（P2-18，exit log 目录误用安装链 XC 根）：官方 0.6.5 切段 :44851-44865
// 日志目录链用的是独立的 resolveStandaloneInstallRoot（SAFE_VARIANT 形态），与安装链
// resolveCuaHelperInstallRoot（切段 :7229-7241，本仓还原件 helper-launcher.ts XC）是
// 两个函数：这里只读 ZCODE_CUA_HELPER_INSTALL_VARIANT 原始值，不做安装链的变体推断
// （isCuaLocalDevelopmentRuntime→dev-desktop / ZCODE_ENV=test→preview）。分支逐字对齐官方——未设 variant→
// baseRoot；SAFE_VARIANT 不过或 "."/".."→null（回落 brokerRuntimeDir）；dev-desktop→
// dev 子根；preview→preview 子根；其余→baseRoot。此前还原稿借用 XC，导致 dev runtime
// （ZCODE_CUA_HELPER_ALLOW_UNSIGNED_LOCAL=1）未显式设 variant 时 exit log 误落
// computer-use/dev/logs，官方落 computer-use/logs。ZCODE_HOME 与 variant 键保持官方
// 原名（仓内改名豁免仅 ZCODE_CUA_PERMISSION_BROKER_SOCKET/REFRESH_MARKER 两键）。
const SAFE_VARIANT = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u;
// ---- 以下声明逐字还原自官方 4.0.0 引擎 bundle 的 runtime 模块（specs/cua-engine-alignment.md §四.2） ----
function resolveStandaloneInstallRoot(env = process.env) {
  const zcodeHome = env.ZCODE_HOME?.trim() || (env.HOME?.trim() ? join(env.HOME.trim(), ".zcode") : null);
  if (!zcodeHome) return null;
  const baseRoot = join(zcodeHome, "computer-use");
  const rawVariant = env[CUA_HELPER_INSTALL_VARIANT_ENV]?.trim();
  if (!rawVariant) return baseRoot;
  if (!SAFE_VARIANT.test(rawVariant) || rawVariant === "." || rawVariant === "..") {
    return null;
  }
  return rawVariant === "dev-desktop" ? join(baseRoot, "dev") : (
    // 与 services 侧 resolveCuaHelperInstallRoot 同步（2026-08-21）：preview 独立子根，
    // 避免 Stable/Preview 并存时互相重装共享 Helper；standalone/stable 留 canonical root。
    rawVariant === "preview" ? join(baseRoot, "preview") : baseRoot
  );
}

function helperLogDateStamp(now = /* @__PURE__ */ new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function helperLogDirectory(env = process.env) {
  const root = resolveStandaloneInstallRoot(env);
  return root ? join(root, "logs") : brokerRuntimeDir(env);
}

function helperExitLogPathFor(socketPath, env = process.env, now = /* @__PURE__ */ new Date()) {
  void socketPath;
  return join(helperLogDirectory(env), `zcode-cua-helper-${helperLogDateStamp(now)}.jsonl`);
}

async function ensureStandaloneHelperLaunched(
  socketPath,
  env,
  options: { spawn?: typeof import("node:child_process").spawn } = {},
) {
  if (process.platform === "win32") {
    await ensureWindowsHelperForked(socketPath, env, options.spawn);
    return;
  }
  if (process.platform !== "darwin") return;
  const { existsSync: existsSync } = await import("node:fs");
  const bundledDevAppPath = env.ZCODE_CUA_BUNDLED_HELPER_APP_PATH?.trim();
  if (bundledDevAppPath && existsSync(bundledDevAppPath)) {
    const { createCuaHelperInstaller: createCuaHelperInstaller2 } = await import("./broker/server/helperInstaller.js");
    // Drora 有意分歧（route-a）：打包态 adhoc 分发（DRORA_CUA_HELPER_ADHOC_DISTRIBUTION=1）下，
    // agent 侧懒复活同样须透传 allowUnsignedDistribution 与随包构建身份，否则 ensureInstalled()
    // 在 ZCODE_RUNTIME_ENV=production 下按官方 TeamID 门验签必败（与 desktopCuaHelperInstaller／
    // services createDefaultCuaProductHelper 同口径）。
    const adhocDistribution = env.DRORA_CUA_HELPER_ADHOC_DISTRIBUTION === "1";
    const embeddedBuildId = env.DRORA_CUA_HELPER_EMBEDDED_BUILD_ID?.trim();
    const embeddedVersion = env.DRORA_CUA_HELPER_EMBEDDED_VERSION?.trim();
    const refreshed = await createCuaHelperInstaller2({
      env,
      bundledAppPath: bundledDevAppPath,
      ...embeddedBuildId ? { embeddedBuildId } : {},
      ...embeddedVersion ? { version: embeddedVersion } : {},
      ...adhocDistribution ? { allowUnsignedDistribution: true } : {}
    }).ensureInstalled();
    await launchHelperApp(refreshed, socketPath, env);
    return;
  }
  const candidates = standaloneHelperCandidatePaths(env);
  const appPath = candidates.find((candidate) => existsSync(candidate));
  if (!appPath) return;
  await launchHelperApp(appPath, socketPath, env);
}

async function launchHelperApp(appPath, socketPath, env) {
  const { execFile: execFile } = await import("node:child_process");
  const { promisify } = await import("node:util");
  const args = buildHelperOpenArgs(
    {
      appPath,
      socketPath,
      // 产品链一直无条件 true，没有任何设置项把关；这里对齐。
      pipMode: true,
      // ghost cursor 同为 8/17 设置面收敛后的产品恒开项（前产品路径 cuaHelperHost 的
      // ghostCursorOverlay: true），此前这条路径漏传，症状是「PiP 在、虚拟光标永不出现」。
      ghostCursorOverlay: true,
      // 按变体按天分文件，可发现；产品链仍用 <socket>.exit.log（见 spec 注释）。
      exitLogPath: helperExitLogPathFor(socketPath),
      // dev runtime 的 Helper 是开发签名（stable dev identity / adhoc），不带成对 escape 会被
      // helperMain 的 launcher 签名校验拒启动——起来即退，SDK 侧只见 broker_not_accepting
      // 重试全败（2026-09-10 链④事故）。与设置页的 escape 成对口径一致；产品链不受影响。
      // Drora 有意分歧（route-a）：打包态 adhoc 分发（DRORA_CUA_HELPER_ADHOC_DISTRIBUTION=1）下，
      // agent 侧懒复活与 CuaHelperHost.doStart／buildStandaloneCuaHelperLaunchArgs 同口径，
      // 必须成对带上逃生旗，否则 Helper 闲置自灭后 agent 懒复活必 exit(2)。
      ...isCuaLocalDevelopmentRuntime(env) || env.DRORA_CUA_HELPER_ADHOC_DISTRIBUTION === "1" ? { allowUnsignedLauncherLocalDev: true, allowExternalBrokerClientLocalDev: true } : {},
      // 实验开关（默认关）：键盘 bracket 收尾不投撤销记录。判定收在 helperConstants，
      // 因为这条懒启动路径与 cuaHelperHost 是两份并行实现（#29）—— 2026-09-15 我只改了后者，
      // dev 实际走的是这条，于是 argv 里根本没有该参数、实验静默不生效。用传入的 env 而不是
      // process.env：这条路径的 dev 判定（isCuaLocalDevelopmentRuntime）也用的是它。
      ...cpsActivationDisableRequested(env) ? { disableCpsActivation: true } : {},
      // 多 session 光标 kill switch（两条启动链都传，防第六次漏传；spec §4.9 L2）。
      ...multiCursorOverlayDisableRequested(env) ? { disableMultiCursorOverlay: true } : {}
    },
    // 安全性：pid 是调用方自报的，Helper 仍用原生 verifyProcessCodeSignature 按 identifier
    // pin（必须是 ZCode 主进程本体）校验它，伪造 pid 过不了门 —— 漏传不是"更安全"，只是让
    // 这道门必然失败。desktop 侧 desktopHostProcess 已注入 Electron main 的 pid，且该键不在
    // SANITIZED_RUNTIME_ENV_KEYS 里，会随 agent spawn 继承到这里。
    resolveLauncherPid(env) ?? void 0
  );
  await promisify(execFile)("/usr/bin/open", args, { timeout: 5e3 }).catch(() => {
  });
}

async function ensureWindowsHelperForked(socketPath, env, spawnImpl) {
  const raw = env[ZCODE_CUA_WIN_HELPER_RECIPE_ENV]?.trim();
  if (!raw) return;
  let recipe;
  try {
    recipe = JSON.parse(raw);
  } catch {
    return;
  }
  if (!recipe || typeof recipe !== "object") return;
  if (typeof recipe.command !== "string" || !recipe.command || typeof recipe.entryPath !== "string" || !recipe.entryPath || typeof recipe.root !== "string" || !recipe.root || typeof recipe.addonPath !== "string" || !recipe.addonPath || !recipe.commandEnv || typeof recipe.commandEnv !== "object" || !Number.isInteger(recipe.hostPid) || recipe.hostPid <= 0) {
    return;
  }
  const { spawn } = await import("node:child_process");
  const run = spawnImpl ?? spawn;
  const helperArgs = [
    recipe.entryPath,
    "--socket",
    socketPath,
    "--parent-pid",
    String(recipe.hostPid),
    HELPER_GHOST_CURSOR_OVERLAY_ARG
  ];
  if (multiCursorOverlayDisableRequested(env)) {
    helperArgs.push(HELPER_DISABLE_MULTI_CURSOR_OVERLAY_ARG);
  }
  try {
    const child = run(
      recipe.command,
      helperArgs,
      {
        cwd: recipe.root,
        detached: true,
        stdio: "ignore",
        env: {
          ...process.env,
          ...recipe.commandEnv,
          [HELPER_ADDON_ENV]: recipe.addonPath,
          ELECTRON_RUN_AS_NODE: "1"
        }
      }
    );
    child.once("error", () => {
    });
    child.unref();
  } catch {
  }
}
