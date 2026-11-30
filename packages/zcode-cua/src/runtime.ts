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
import {
  REQUEST_CONTEXT_META_KEY,
  TOOL_DEF_BY_NAME,
  TOOL_REGISTRY_MAP,
  withActionPolicy,
} from "./mcp/tools.js";
import {
  AccessibilitySession,
  ActionSettler,
  InputHoldRegistry,
  KillSwitch,
  REMOVED_TOOL_GUIDANCE,
  cleanupStdioSession,
  currentAccessibilitySession,
} from "./mcp/session.js";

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

// 修复原因（2026-11-28，落地上游 v4.0.0）：返回类型按上游 index.d.ts 的声明取公开接口 ComputerUseRuntime
// （上游原文：`export declare function createComputerUseRuntime(options?): ComputerUseRuntime;`，其 closeSession 的
// context 可选）。上游 v4.0.0 的 node-repl-host（src/server.ts 的 createInProcessComputerUseRuntime）按公开接口把
// 可能为 undefined 的 context 透传进来；这里的返回类型若收窄成必选，CLI typecheck 报 TS2345。
// 下方实现里的 closeSession 仍是官方形态（形参必选、无空守卫），context 缺失时照官方在 sessionKeyFor 处 TypeError。
export function createComputerUseRuntime(options: RuntimeOptionsLike = {}): ComputerUseRuntime {
  // 官方 dist server.js:121680-121788 逐句还原（2026-11-18 重写）：
  // 此前还原稿为 brokerExchange 直发链（单连接一帧、无会话/工具面），导致 SDK 工具名
  // 直发 Helper method_not_found（left_click 等非同名工具）、CUA_NOT_READY 信封不折叠、
  // cuaApps 投影断链——官方 runtime 恰恰经 withActionPolicy 走完整工具面（:121714）。
  const env = options.env ?? process.env;
  // 修复原因（G1，socketPath 装配缺官方默认路径回落）：官方 dist server.js:121682-121683
  // （切段 upstream/zcode-cua-0.6.5.index.js:44892）为
  // `const socketPath = options.brokerSocketPath ?? resolveBrokerSocketPath({ env });`
  // ——env 键缺失时回落固定默认 socket，永不为空（官方 resolveBrokerSocketPath 原文，
  // 字节偏移 @3353104 / 切段 :6811-6824：env 显式值 → win32
  // `\\.\pipe\zcode-cua-helper-default` → options.dir/broker.sock →
  // brokerRuntimeDir(env)/broker.sock；BROKER_SOCKET_FILENAME/WINDOWS_NAMED_PIPE_PREFIX
  // 见官方 :83644-83645）。此前还原稿只读 env 键，缺失时 socketPath 为 undefined，
  // 连带 execute 入口自造官方不存在的 unavailable 守卫与构造侧 `socketPath ?? ""`。
  // 本仓逐句同款还原件 src/broker/socket-path.ts:90-99（含 win32 管道 default 与
  // brokerRuntimeDir/broker.sock 回落），此处接入。
  const socketPath = options.brokerSocketPath ?? resolveBrokerSocketPath({ env });
  // :121683-121688 BrokerClient 装配（懒启动兜底 = ensureStandaloneHelperLaunched，
  // 官方 :121687；ensure/cooldown/warmup/claim 全套在 mcp/client.ts 已还原件内）。
  const broker = new BrokerClient({
    // G1：官方 :44893-44894 直接传 socketPath（装配后恒为 string），无 `?? ""` 兜底。
    socketPath,
    operationHooks: sessionOperationHooks(),
    refreshMarkerPath: options.refreshMarkerPath,
    ensureBrokerAvailable:
      options.ensureBrokerAvailable ?? (() => ensureStandaloneHelperLaunched(socketPath, env)),
  });
  // :121689-121695 会话池（MAX_SESSION_COUNT=128 逐出 + admission 串行准入）。
  const sessions = new Map<string, ReturnType<typeof createSession>>();
  // 官方 dist:121678：具名常量（此前还原稿内联字面量）。
  const MAX_SESSION_COUNT = 128;
  let sessionAdmission = Promise.resolve();
  // :121691-121696 sessionKey：[workspaceKey, remoteSessionId||__local__, sessionId]。
  const sessionKeyFor = (context: RuntimeContextLike) => {
    const workspaceKey =
      context.workspaceKey?.trim() ||
      context.workspaceIdentity?.trim() ||
      context.workspacePath?.trim() ||
      "__unknown_workspace__";
    // 修复原因（G3，sessionId 自加兜底属还原错误）：官方 dist server.js:121694
    // （切段 upstream/zcode-cua-0.6.5.index.js:44903 同款原文）第三段直取
    // `context.sessionId.trim()`，无 `?? "__unknown__"`、无 `|| "__unknown__"` 兜底；
    // 官方全文下划线常量仅 "__unknown_workspace__"（:121693）与 "__local__"（:121694），
    // 无 "__unknown__"。自加兜底会把空串/缺失 sessionId 静默折叠成 "__unknown__" 会话，
    // 而官方空串即键空段、缺失即 TypeError 失败，此处回归官方直取。
    return [workspaceKey, context.remoteSessionId?.trim() || "__local__", context.sessionId.trim()].join("\0");
  };
  // :121697-121717 createSession：deps 五件套（broker/session/killSwitch/inputHolds/settler）
  // + handlers（TOOL_REGISTRY_MAP 全表 × TOOL_DEF_BY_NAME.buildHandler × withActionPolicy）。
  const createSession = (context: RuntimeContextLike) => {
    const sessionKey = sessionKeyFor(context);
    const deps = {
      broker,
      session: new AccessibilitySession(),
      sessionKey,
      killSwitch: new KillSwitch(),
      inputHolds: new InputHoldRegistry(sessionKey),
      // settle 状态跟 runtime session 走不跟 Worker：模型代码换一次 Worker 不该把
      // 「刚点过这个 app」的记账清空（官方 :121705-121707 注释原文语义）。
      settler: new ActionSettler(),
    };
    const handlers = new Map();
    for (const name of TOOL_REGISTRY_MAP.keys()) {
      const toolName = name as string;
      const def = TOOL_DEF_BY_NAME.get(toolName);
      if (!def) throw new Error(`Computer Use runtime missing handler for ${toolName}`);
      handlers.set(toolName, withActionPolicy(toolName, (def as any).buildHandler(deps), deps));
    }
    return { deps, handlers };
  };
  // :121718-121745 sessionFor：admission 串行（官方逐出最旧与 cleanup 语义）。
  const sessionFor = async (context: RuntimeContextLike) => {
    const key = sessionKeyFor(context);
    const previousAdmission = sessionAdmission;
    let releaseAdmission = () => void 0 as void;
    sessionAdmission = new Promise<void>((resolve) => {
      releaseAdmission = resolve;
    });
    await previousAdmission;
    try {
      const existing = sessions.get(key);
      if (existing) return existing;
      // 官方 dist:121724-121738：逐出在建前、以 >=MAX_SESSION_COUNT 判定（稳态
      // 上限 ≤128）；此前还原稿建后再以 >128 逐出（边界 129 才逐），按官方形态修正。
      if (sessions.size >= MAX_SESSION_COUNT) {
        const oldestKey = sessions.keys().next().value;
        if (oldestKey !== undefined) {
          const evicted = sessions.get(oldestKey);
          sessions.delete(oldestKey);
          if (evicted) await cleanupStdioSession(evicted.deps, undefined).catch(() => void 0);
        }
      }
      const session = createSession(context);
      sessions.set(key, session);
      return session;
    } finally {
      releaseAdmission();
    }
  };
  // :121742-121752 requestMetaFor：runtime context → 工具面 request-context meta。
  const requestMetaFor = (context: RuntimeContextLike) => ({
    runtime_scope: context.runtimeScope ?? "main",
    session_id: context.sessionId,
    ...(context.actionTitle ? { title: context.actionTitle } : {}),
    ...(context.turnId ? { turn_id: context.turnId } : {}),
    ...(context.trace?.traceId ? { trace_id: context.trace.traceId } : {}),
    ...(context.trace?.spanId ? { span_id: context.trace.spanId } : {}),
    ...(context.trace?.parentSpanId ? { parent_span_id: context.trace.parentSpanId } : {}),
    client_mode: context.clientMode ?? "desktop-continuous",
    delivery_kind: context.deliveryKind ?? context.clientMode ?? "desktop-continuous",
  });
  // 官方 dist:116588-116590 sessionOperationHooks：operationHooks 取当前 ALS 会话。
  function sessionOperationHooks(fallback?: unknown) {
    // 官方 dist:116588-116590：可带 fallback（无当前会话时回落）；runtime 装配
    // 不传（与官方一致），保留形参以还原官方签名。
    return () => currentAccessibilitySession() ?? fallback;
  }
  return {
    // :121754-121766 execute：会话 → 工具表 → schema.parse → handler（含 REMOVED 指引）。
    async execute(input: {
      toolName: string;
      arguments?: unknown;
      context?: RuntimeContextLike;
      signal?: AbortSignal;
    }): Promise<unknown> {
      // G1：官方 execute（dist server.js:121756-121758 / 切段 :44967-44968）直接
      // `sessionFor(input22.context)`，无 socketPath 守卫——装配后 socketPath 恒非空，
      // 且 "broker socket is not configured" 在官方全文零命中；自造 unavailable 守卫已移除。
      // G2：官方 execute 无 signal.aborted 入口预检——signal 原样透传 handler
      // （dist server.js:121768-121770 `signal: input22.signal` / 切段
      // upstream/zcode-cua-0.6.5.index.js:44979），"request was aborted"
      // 在官方 dist 全文零命中（:48621 的 aborted 检查属 MCP SDK 通用层 SdkError，
      // 非 CUA runtime 面）；自造 BrokerError("Computer Use request was aborted.",
      // code cancelled) 拒绝信封已移除，取消语义交由 handler/broker 链处理。
      // 修复原因（G3，缺省 context 自加兜底属还原错误）：官方 dist server.js:121756
      // （切段 upstream/zcode-cua-0.6.5.index.js:44968）直接 `sessionFor(input22.context)`，
      // 无 `?? { sessionId: "__unknown__" }` 兜底——context 缺失时官方在 sessionKeyFor
      // 即 TypeError 失败；自加兜底会让无身份调用静默建成 "__unknown__" 会话而非失败，
      // 此处删除兜底、context 原样直传（requestMetaFor 同官方 :44980 直取 input.context）。
      const session = await sessionFor(input.context);
      const def = TOOL_REGISTRY_MAP.get(input.toolName) as any;
      const handler = session.handlers.get(input.toolName);
      if (!def || !handler) {
        const replacement = (REMOVED_TOOL_GUIDANCE as Record<string, string>)[input.toolName];
        throw new Error(
          `Unknown Computer Use tool: ${input.toolName}.` + (replacement ? ` ${replacement}` : ""),
        );
      }
      const parsed = def.schema.parse(input.arguments ?? {});
      return await handler(parsed, {
        signal: input.signal,
        _meta: { [REQUEST_CONTEXT_META_KEY]: requestMetaFor(input.context) },
      });
    },
    // :121767-121773 closeSession：单会话清理（killSwitch/inputHolds/settler 状态随 deps 回收）。
    // 修复原因（P2-17，context 空守卫属自加还原错误）：官方 dist server.js:121767-121773
    // （切段 upstream/zcode-cua-0.6.5.index.js:44983-44986）closeSession 直接
    // `const key = sessionKeyFor(context);`，仅有 session 存在性检查 `if (!session) return;`，
    // 无 `if (!context) return;` 空守卫——context 缺失时官方在 sessionKeyFor 即
    // TypeError 失败而非静默 no-op。此处删除自加守卫并把形参收窄为必选，回归官方直取。
    // （2026-11-28 落地上游 v4.0.0 时：上方 createComputerUseRuntime 的返回类型声明改回公开接口
    // ComputerUseRuntime，与上游 index.d.ts 的声明一致——否则 node-repl-host 的进程内运行时包装
    // 过不了 CLI typecheck；本实现的必选形态不变。）
    async closeSession(context: RuntimeContextLike): Promise<void> {
      const key = sessionKeyFor(context);
      const session = sessions.get(key);
      if (!session) return;
      await cleanupStdioSession(session.deps, undefined);
      sessions.delete(key);
    },
    // :121774-121786 dispose：全池清理，失败逐会话吞掉。
    async dispose(): Promise<void> {
      await Promise.all(
        [...sessions.values()].map(async (session) => {
          await cleanupStdioSession(session.deps, undefined).catch(() => void 0);
        }),
      );
      sessions.clear();
    },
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

// 修复原因（P2-18，exit log 目录误用安装链 XC 根）：官方 0.6.5 切段 :44851-44865
// 日志目录链用的是独立的 resolveStandaloneInstallRoot（SAFE_VARIANT 形态），与安装链
// resolveCuaHelperInstallRoot（切段 :7229-7241，本仓还原件 helper-launcher.ts XC）是
// 两个函数：这里只读 ZCODE_CUA_HELPER_INSTALL_VARIANT 原始值，不做安装链的变体推断
// （bn→dev-desktop / ZCODE_ENV=test→preview）。分支逐字对齐官方——未设 variant→
// baseRoot；SAFE_VARIANT 不过或 "."/".."→null（回落 brokerRuntimeDir）；dev-desktop→
// dev 子根；preview→preview 子根；其余→baseRoot。此前还原稿借用 XC，导致 dev runtime
// （ZCODE_CUA_HELPER_ALLOW_UNSIGNED_LOCAL=1）未显式设 variant 时 exit log 误落
// computer-use/dev/logs，官方落 computer-use/logs。ZCODE_HOME 与 variant 键保持官方
// 原名（仓内改名豁免仅 ZCODE_CUA_PERMISSION_BROKER_SOCKET/REFRESH_MARKER 两键）。
const SAFE_VARIANT = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u;

async function resolveStandaloneInstallRoot(
  env: NodeJS.ProcessEnv = process.env,
): Promise<string | null> {
  const { join } = await import("node:path");
  const { HELPER_INSTALL_VARIANT_ENV } = await import("./broker/server/helper-launcher.js");
  const zcodeHome =
    env.ZCODE_HOME?.trim() || (env.HOME?.trim() ? join(env.HOME.trim(), ".zcode") : null);
  if (!zcodeHome) return null;
  const baseRoot = join(zcodeHome, "computer-use");
  const rawVariant = env[HELPER_INSTALL_VARIANT_ENV]?.trim();
  if (!rawVariant) return baseRoot;
  if (!SAFE_VARIANT.test(rawVariant) || rawVariant === "." || rawVariant === "..") {
    return null;
  }
  return rawVariant === "dev-desktop"
    ? join(baseRoot, "dev")
    : // 与 services 侧 resolveCuaHelperInstallRoot 同步（2026-08-21）：preview 独立子根，
      // 避免 Stable/Preview 并存时互相重装共享 Helper；standalone/stable 留 canonical root。
      rawVariant === "preview"
      ? join(baseRoot, "preview")
      : baseRoot;
}

function helperLogDateStamp(now: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

// 官方 :44873-44875：root ? join(root, "logs") : brokerRuntimeDir(env)。
async function helperLogDirectory(env: NodeJS.ProcessEnv = process.env): Promise<string> {
  const { join } = await import("node:path");
  const { brokerRuntimeDir } = await import("./broker/socket-path.js");
  const root = await resolveStandaloneInstallRoot(env);
  return root ? join(root, "logs") : brokerRuntimeDir(env);
}

// 官方 :44877-44880 helperExitLogPathFor(socketPath, env = process.env)：void socketPath，
// join(helperLogDirectory(env), `zcode-cua-helper-<date>.jsonl`)。本仓因惰性 import 保持
// async；调用点回落官方单参形态（:45035 `exitLogPath: helperExitLogPathFor(socketPath)`，
// 读宿主 process.env——与 test/lazy-discovery-bridge.mjs 对照组注释同款语义）。
async function helperExitLogPathFor(
  _socketPath: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<string> {
  void _socketPath;
  const { join } = await import("node:path");
  return join(
    await helperLogDirectory(env),
    `zcode-cua-helper-${helperLogDateStamp(new Date())}.jsonl`,
  );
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
  socketPath: string,
  env: NodeJS.ProcessEnv,
): Promise<void> {
  if (process.platform === "win32") return;
  if (process.platform !== "darwin") return;
  // P2-19 对齐修复：官方切段 upstream/zcode-cua-0.6.5.index.js:45000-45005 函数头仅有
  // 平台判定（win32 fork 后 return / 非 darwin return），随后直接 import("node:fs")，
  // 全函数无任何 socketPath 空检查；且装配点（本文件 :115，官方 :44892 同款）
  // `brokerSocketPath ?? resolveBrokerSocketPath({ env })` 恒返回 string（本仓还原件
  // socket-path.ts:90-99 四条返回路径均为 string）。此前还原稿自加的
  // `if (!socketPath) return;` 属死代码守卫，按官方删除，形参同步收窄为 string。
  const { existsSync } = await import("node:fs");
  const bundledDevAppPath = env.ZCODE_CUA_BUNDLED_HELPER_APP_PATH?.trim();
  if (bundledDevAppPath && existsSync(bundledDevAppPath)) {
    const { qu } = await import("./broker/server/helper-installer.js");
    // 修复原因（懒启动链 buildId 失配，差异①）：官方 dist server.js:121790-121846
    // ensureStandaloneHelperLaunched 调安装器时同样只传 {env, bundledAppPath} 不传
    // embeddedBuildId——官方可行是因为其 Helper 三处 pin（切段:6943 内嵌常量、
    // build-identity.json、Info.plist）同族同值（实测均 pipeline-337296-2681f4af），
    // 安装计划缺省回落 WC 钉扎即正确配对。本仓 Helper 是自建产物
    // （build-cua-helper-app.mjs:54 helperBuildId 缺省 "local-dev"，:212 写入 plist
    // ZCodeCUAHelperBuildId），缺省回落 WC 常量（refresh-marker.ts:31，
    // 0.6.6 起为官方钉扎 "pipeline-346289-60f20117"，0.6.5 时为
    // "pipeline-326130-a2d1ba73"）必与自建身份失配——Dh 校验
    // （helper-verifier.ts:42-46 buildId 比对先于 :59 allowUnsignedLocalDev 旁路，
    // 行序核实）恒抛 verification_failed，被 ensureBrokerForRetry 吞掉后 Helper 永远
    // 拉不起来。对齐托管线先例（services/src/node.ts:1185-1187
    // readEmbeddedCuaHelperBuildIdentityFromEnv）：从 env 读
    // DRORA_CUA_HELPER_EMBEDDED_BUILD_ID（desktop main 从随包 Info.plist 读出随
    // host env 下发，desktopRuntimeEnv.ts:646-647）；env 缺席时回落 build 脚本同源
    // 缺省 "local-dev"，与自建 Helper 身份同族配对。
    const embeddedBuildId = readTrimmed(env, "DRORA_CUA_HELPER_EMBEDDED_BUILD_ID") ?? "local-dev";
    const refreshed = await qu({
      env,
      bundledAppPath: bundledDevAppPath,
      embeddedBuildId,
    }).ensureInstalled();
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
      // P2-18：回落官方单参形态（:45035）——exit log 目录读宿主 process.env。
      exitLogPath: await helperExitLogPathFor(socketPath),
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
