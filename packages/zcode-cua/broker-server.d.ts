import type { CuaPermissionRestartOptions, CuaPermissionRestartResult } from "./broker.d.ts";

export declare const HELPER_ADDON_ENV: string;
export declare const WINDOWS_DEV_CONTROL_PROTOCOL: string;

export interface HelperLaunchSpec {
  [key: string]: unknown;
}

export declare function buildHelperOpenArgs(spec: HelperLaunchSpec, launcherPid?: number): string[];

export declare function isCuaLocalDevelopmentRuntime(
  env?: NodeJS.ProcessEnv,
  compiledLocalDevelopmentRuntime?: boolean,
): boolean;

export interface HelperPermissionSubjectIdentity {
  appPath: string;
  executablePath: string;
  displayName: string;
  bundleId: string;
  [key: string]: unknown;
}

export declare function resolveHelperPermissionSubjectIdentity(
  appPath: string,
): Promise<HelperPermissionSubjectIdentity>;

export interface CuaHelperVerifierDependencies {
  readExecutableArchs: (executablePath: string) => Promise<string[]>;
  [key: string]: unknown;
}

// 公共调用方依赖上下文类型；unknown 曾使日志回调在开源类型检查中失去参数类型。
export interface BrokerLogger {
  debug: (traceId: string | undefined, ...args: unknown[]) => void;
  info: (traceId: string | undefined, ...args: unknown[]) => void;
  warn: (traceId: string | undefined, ...args: unknown[]) => void;
  error: (traceId: string | undefined, ...args: unknown[]) => void;
}

export interface CuaHelperInstallerOptions {
  env?: NodeJS.ProcessEnv;
  logger?: BrokerLogger;
  bundledAppPath?: string;
  /** bundled .app Info.plist 的 ZCodeCUAHelperBuildId（桌面包装层注入，spec §六） */
  embeddedBuildId?: string;
  /** bundled .app Info.plist 的 CFBundleShortVersionString（bundled 源跳过版本比对，仅影响 meta 展示） */
  version?: string;
  /** 路线 A 分发 profile：允许 adhoc/自签 helper 走 local_dev_unsigned 校验 */
  allowUnsignedDistribution?: boolean;
  plan?: unknown;
  dependencies?: Partial<CuaHelperVerifierDependencies>;
}

export interface CuaHelperInstaller {
  ensureInstalled(): Promise<string>;
  verifyInstalled(appPath: string, options?: unknown): Promise<void>;
}

export declare function createCuaHelperInstaller(
  options?: CuaHelperInstallerOptions,
): CuaHelperInstaller;

export declare const defaultCuaHelperVerifierDependencies: CuaHelperVerifierDependencies;

export declare function cuaBrokerRefreshMarkerPath(socketPath: string): string | undefined;
export interface CuaBrokerRefreshMarkerHandle {
  path: string;
}
export declare function publishCuaBrokerRefreshMarker(
  socketPath: string,
  options?: { deadlineMs?: number; now?: () => number },
): Promise<CuaBrokerRefreshMarkerHandle>;

export interface HelperNativeAddon {
  [key: string]: unknown;
}

export declare function loadRealNativeAddon(options?: unknown): HelperNativeAddon;
export declare function resolvePackagedNativeAddonPath(options?: unknown): string | undefined;
export declare function resolveInTreeAddonPath(options?: unknown): string | undefined;

export interface AxReadOnlySource {
  [key: string]: unknown;
}

export declare function createAxReadOnlyMethods(
  source: AxReadOnlySource,
  registry?: unknown,
  options?: unknown,
): Record<string, unknown>;
export declare const ROLE_TO_KIND: Readonly<Record<string, string>>;
export declare function roleToKind(role: string): string | undefined;

export declare class CuaHelperLifecycleManager<Managed> {
  constructor(dispose?: (managed: Managed) => Promise<void> | void);
  acquire(options: {
    isAdmitted?: () => boolean;
    shouldRetainCurrent?: (current: Managed) => boolean;
    create: () => Managed | undefined;
  }): Promise<Managed | undefined>;
  peek(): Managed | undefined;
  readonly disposed: boolean;
  dispose(managed?: Managed): Promise<void>;
}

export interface CuaProductMcpServerResolverContext {
  workspacePath?: string;
  workspaceIdentity?: string;
  [key: string]: unknown;
}

export interface CuaHelperTransportHandle {
  socketPath: string;
  pluginAuthority: string;
  [key: string]: unknown;
}

export interface CuaPermissionStatusQueryReport {
  grant_owner: string | null;
  owner?: { display_name?: string | null } | null;
  accessibility: "granted" | "stale" | "denied" | "unknown";
  accessibility_probe?: { ok: boolean; classification?: string };
  screen_recording: "granted" | "denied" | "unknown";
  screen_capture_probe?: { ok: boolean; classification?: string };
  [key: string]: unknown;
}

export interface CuaProductHelperHost {
  readonly running: boolean;
  readonly socketPath: string | null;
  readonly pluginAuthority: string | null;
  start(): Promise<CuaHelperHandle>;
  stop(): Promise<void>;
  restart(): Promise<CuaHelperHandle>;
  restartAfterCurrentStart(): Promise<CuaHelperHandle>;
  restartAfterCurrentStartPreservingTransport?(
    restartOptions?: CuaHelperTransportRestartOptions,
  ): Promise<CuaHelperTransportRestartResult>;
  waitForTransport?(timeoutMs?: number): Promise<CuaHelperTransportHandle>;
  checkHealth(timeoutMs?: number): Promise<import("./broker.d.ts").HelperHealth>;
}

export type ManagedCuaProductHelperHost = CuaProductHelperHost;

// G19：CuaHelperHost 运行时是 class 值导出（broker/server/index.js:22
// `export { CuaHelperHost … } from "./helper-host.js"`，构造器见 src/broker/server/
// helper-host.ts:508），此前仅 interface 为类型-only 声明、不能作值使用（new/instanceof）。
// 改为 declare class 同时提供值面与类型面；成员自 CuaProductHelperHost 展平
// （implements），形状与原 interface 保持一致，既有 type 用法不变。
export declare class CuaHelperHost implements CuaProductHelperHost {
  readonly running: boolean;
  readonly socketPath: string | null;
  readonly pluginAuthority: string | null;
  readonly reservedTransport: CuaHelperTransportHandle | undefined;
  constructor(options: unknown);
  start(): Promise<CuaHelperHandle>;
  stop(): Promise<void>;
  restart(): Promise<CuaHelperHandle>;
  restartAfterCurrentStart(): Promise<CuaHelperHandle>;
  restartAfterCurrentStartPreservingTransport?(
    restartOptions?: CuaHelperTransportRestartOptions,
  ): Promise<CuaHelperTransportRestartResult>;
  waitForTransport(timeoutMs?: number): Promise<CuaHelperTransportHandle>;
  checkHealth(timeoutMs?: number): Promise<import("./broker.d.ts").HelperHealth>;
  queryScreenCaptureProbe(): Promise<{ ok: boolean; reason?: string }>;
  queryScreenRecordingPreflight(): Promise<"granted" | "denied" | "unknown" | undefined>;
  queryPermissionStatus(): Promise<CuaPermissionStatusQueryReport>;
}

export interface CuaHelperTransportRestartOptions {
  beforeFreshStart?: () => void;
  [key: string]: unknown;
}

export interface CuaHelperTransportRestartResult {
  handle: CuaHelperHandle;
  reused: boolean;
}

export interface CuaHelperHandle {
  socketPath: string;
  launchSocketPath?: string;
  pluginAuthority: string;
  helperAppPath?: string;
  bundleId?: string | null;
  pid?: number | null;
  [key: string]: unknown;
}

export interface CuaProductMcpServerConfigLike {
  [key: string]: unknown;
}

export interface CuaProductMcpServerResolver {
  resolveMcpServers<T>(
    servers: T[] | undefined,
    context?: CuaProductMcpServerResolverContext,
  ): Promise<T[] | undefined>;
  restart(): Promise<void>;
  restartAfterPermissionGrant(onboardingSessionId?: string): Promise<void>;
}

// CuaProductHelperWorkspaceRegistry 契约声明已随死面退役（官方 0.6.3/0.6.5/3.18.2 均无
// 该类、本仓零消费者，用户终裁），证据与时间线见 specs/drora-divergence-ledger.md。

export interface CreateProductCuaHelperHostOptions {
  logger?: unknown;
  env?: NodeJS.ProcessEnv;
  helperInstaller?: CuaHelperInstaller;
  bundledHelperAppPath?: string;
  healthTimeoutMs?: number;
  [key: string]: unknown;
}

export declare function createProductCuaHelperHost(
  options?: CreateProductCuaHelperHostOptions,
): CuaHelperHost;

export declare function createCuaProductMcpServerResolver(
  host: CuaProductHelperHost,
  options?: { hasActiveTurn?: () => boolean },
): CuaProductMcpServerResolver;

export interface IsOfficialCuaPluginEnabledForWorkspaceOptions {
  env?: NodeJS.ProcessEnv;
  workingDirectory?: string;
  [key: string]: unknown;
}

export declare function isOfficialCuaPluginEnabledForWorkspace(
  options?: IsOfficialCuaPluginEnabledForWorkspaceOptions,
): boolean;

export declare function waitForCuaHelperStartup<T>(
  startup: Promise<T>,
  deadlineMs?: number,
): Promise<T>;

export declare function isPotentialZCodeCuaAgentMcpServer(server: unknown): boolean;

export interface CuaScreenCaptureProbeResult {
  ok: boolean;
  reason?: string;
}

export declare function isScreenCaptureProbeSuccess(
  probe: CuaScreenCaptureProbeResult | undefined,
): boolean;

export declare function markCuaProductHelperAgentEnvUnavailable(
  host: Pick<CuaHelperHost, "start">,
): void;
export declare function hasCuaProductHelperAgentEnvUnavailable(
  host: Pick<CuaHelperHost, "start">,
): boolean;
export declare function clearCuaProductHelperAgentEnvUnavailable(
  host: Pick<CuaHelperHost, "start">,
): void;

export declare function reapOrphanedHelpers(options: {
  logger?: unknown;
  env?: NodeJS.ProcessEnv;
}): Promise<void>;

export interface HelperPermissionRequestResult {
  ok: boolean;
  reason?: string;
}

export declare function requestHelperAccessibilityPermissionViaLaunchServices(
  options?: unknown,
): Promise<HelperPermissionRequestResult>;

export declare function requestHelperScreenRecordingPermissionViaLaunchServices(
  options?: unknown,
): Promise<HelperPermissionRequestResult>;

export type { CuaPermissionRestartOptions, CuaPermissionRestartResult };
export declare function resolveHelperAppName(env?: NodeJS.ProcessEnv): string;
export declare function resolveCuaHelperInstallRoot(env?: NodeJS.ProcessEnv): string | null;
export declare function standaloneHelperCandidatePaths(env?: NodeJS.ProcessEnv): string[];
// agent MCP server 的权限 broker 配置注入；JS 实现经 broker-server.js 的
// `export * from "./broker/server/index.js"` 转出（src/broker/server/index.ts:51），
// 此前缺声明使 TS 消费方拿不到类型（对齐上游 v3.18.2 桩 d.ts）。
export declare function injectPermissionBrokerAgentMcpServers<T>(
  servers: T[] | undefined,
  options: unknown,
): T[] | undefined;
// G19：以下 3 名同样经 broker/server/index.js:29 从 permission-broker-config.js 转出
// （sz→injectPermissionBrokerConfig、ZC→isAuthorizedOfficialZCodeCuaPluginServer、
// dz→omitUnbrokeredZCodeCuaAgentMcpServers；node import @drora/drora-cua/broker/server
// 实测含全部 3 名，test/restored-smoke.mjs:97-116 在用），此前缺声明使 TS 消费方
// 经 "./broker/server" 子路径 import 无类型。签名按实现语义手写：
// injectPermissionBrokerConfig 按 options.socketPath 注入
// --permission-broker-socket 参数与对应 env（permission-broker-config.js:15-30）；
// isAuthorizedOfficialZCodeCuaPluginServer 判定官方授权插件 server（:86-94）；
// omitUnbrokeredZCodeCuaAgentMcpServers 过滤未注入 broker 配置的官方 CUA
// agent server（:99-104）。
export declare function injectPermissionBrokerConfig<T>(
  server: T,
  options: { socketPath: string; [key: string]: unknown },
): T;
export declare function isAuthorizedOfficialZCodeCuaPluginServer(server: unknown): boolean;
export declare function omitUnbrokeredZCodeCuaAgentMcpServers<T>(
  servers: T[] | undefined,
): T[] | undefined;
