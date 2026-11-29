import type {
  McpPort,
  McpConfigurationSnapshot,
  McpServerConfig,
  McpServerStatus,
  McpStdioServerConfig,
} from "@drora/contracts";
import {
  getCapturedDroraCuaBrokerCredentials,
  isDroraCuaMcpCommand,
  isDroraCuaMcpPackageArg,
  ZCODE_CUA_BROKER_SOCKET_ENV_KEY,
  ZCODE_CUA_NODE_REPL_HOST_ENV_KEY,
  ZCODE_CUA_OFFICIAL_PLUGIN_ID,
  ZCODE_CUA_PLUGIN_AUTHORITY_ENV_KEY,
  ZCODE_PLUGIN_ID_ENV_KEY,
} from "@drora/shared";

export { ZCODE_CUA_BROKER_SOCKET_ENV_KEY as ZCODE_CUA_BROKER_SOCKET_ENV } from "@drora/shared";
// 保留环境变量名供旧诊断脚本读取；迁移后的配置路径不会据此启动独立 CUA MCP。
export const ZCODE_CUA_BROKER_UNAVAILABLE_ENV = "ZCODE_CUA_PERMISSION_BROKER_UNAVAILABLE";
// CLI 入口会先清理 broker 凭据；shared node_repl 的可信配置随后从进程内捕获快照恢复它们。
function resolveDroraCuaBrokerSocket(): string | undefined {
  // captured 优先；运行时残留的 stale socket 不能覆盖可信快照。
  return (
    getCapturedDroraCuaBrokerCredentials().socket ||
    process.env[ZCODE_CUA_BROKER_SOCKET_ENV_KEY]?.trim()
  );
}

function resolveDroraCuaBrokerToken(): string | undefined {
  return undefined;
}

const NODE_REPL_SERVER_NAME = "node_repl";
const REFRESH_MARKER_ENV = "ZCODE_CUA_PERMISSION_BROKER_REFRESH_MARKER";

/**
 * Derive official CUA provenance from the in-memory plugin registry rather than
 * from serializable MCP fields. A user/project override replaces the config
 * object in `configuredServers`, so copied names, commands, and env values do
 * not inherit the bundled plugin's authority.
 */
export function resolveTrustedOfficialCuaServerNames(
  configuredServers: Record<string, McpServerConfig>,
  pluginServers: Record<string, McpServerConfig>,
): Set<string> {
  return new Set(
    Object.entries(pluginServers)
      .filter(
        ([name, config]) =>
          configuredServers[name] === config &&
          config.type === "stdio" &&
          config.env?.[ZCODE_PLUGIN_ID_ENV_KEY]?.trim().toLowerCase() ===
            ZCODE_CUA_OFFICIAL_PLUGIN_ID,
      )
      .map(([name]) => name),
  );
}

export async function listMcpServerStatuses(
  mcpPort: McpPort | undefined,
  servers: Record<string, McpServerConfig>,
  untrustedServerNames: ReadonlySet<string> = new Set(),
): Promise<Record<string, McpServerStatus>> {
  const liveStatuses = mcpPort ? await mcpPort.status() : {};
  const updatedAt = new Date().toISOString();
  const statuses: Record<string, McpServerStatus> = {};

  for (const [name, config] of Object.entries(servers)) {
    // 迁移后旧的 drora-cua MCP 只是历史配置，不再进入状态投影；CUA
    // 由 shared node_repl 承载，避免设置页继续把已删除的 server 显示为可用。
    if (isRetiredCuaMcpServer(name, config)) continue;
    const configuredStatus = getConfiguredServerStatus(name, config, untrustedServerNames);
    statuses[name] = liveStatuses[name] ?? {
      status: configuredStatus,
      transport: config.type,
      toolCount: 0,
      updatedAt,
    };
  }

  for (const [name, status] of Object.entries(liveStatuses)) {
    if (!(name in statuses) && !isRetiredCuaMcpServer(name, servers[name])) statuses[name] = status;
  }

  return statuses;
}

export function omitMcpServers(
  servers: Record<string, McpServerConfig>,
  omittedNames: ReadonlySet<string>,
  trustedOfficialCuaServerNames: ReadonlySet<string> = new Set(),
): Record<string, McpServerConfig> {
  const kept = Object.fromEntries(
    Object.entries(servers).filter(
      ([name, config]) => !omittedNames.has(name) && !isRetiredCuaMcpServer(name, config),
    ),
  );

  return injectDroraCuaBrokerMcpServers(
    kept,
    resolveDroraCuaBrokerSocket(),
    resolveDroraCuaBrokerToken(),
    trustedOfficialCuaServerNames,
  );
}

export function injectDroraCuaBrokerMcpServers(
  servers: Record<string, McpServerConfig>,
  socketPath: string | undefined,
  token: string | undefined = undefined,
  trustedOfficialCuaServerNames: ReadonlySet<string> = new Set(),
): Record<string, McpServerConfig> {
  const normalizedSocketPath = socketPath?.trim();
  const normalizedToken = token?.trim();

  let changed = false;
  const next: Record<string, McpServerConfig> = {};
  for (const [name, config] of Object.entries(servers)) {
    if (isRetiredCuaMcpServer(name, config)) {
      changed = true;
      continue;
    }
    if (
      name !== NODE_REPL_SERVER_NAME ||
      !normalizedSocketPath ||
      !trustedOfficialCuaServerNames.has(name)
    ) {
      next[name] = config;
      continue;
    }
    const injected = injectCuaCredentialsIntoNodeRepl(
      config,
      normalizedSocketPath,
      normalizedToken,
    );
    next[name] = injected;
    changed ||= injected !== config;
  }

  return changed ? next : servers;
}

function injectCuaCredentialsIntoNodeRepl(
  config: McpServerConfig,
  socketPath: string,
  token: string | undefined,
): McpServerConfig {
  if (config.type !== "stdio") return config;
  const captured = getCapturedDroraCuaBrokerCredentials();
  const pluginAuthority = captured.pluginAuthority;
  // 有意分歧登记（2026-11-18 审查勘误）：官方 HEc 盖章 REFRESH_MARKER 实为**条件注入**
  // （zcode.cjs 偏移 14488046：captured.refreshMarker||env 存在才注，CLI 全程零派生；
  // `${socket}.permission-refresh.json` 的 Hy 派生只在 host 侧产品 mint lane——此前
  // 注释引用报告 S11 把 host 侧 Hy 误归到 CLI HEc）。我方选择恒注入按稳定 socket 派生：
  // 行为终态与官方标准流一致（marker 写方 XU 锚 Helper live socket=托管 mint 路径，
  // 稳定路径上永不出文件→refreshGate 恒不设；官方 CLI 无 marker 时 gate 同样不设），
  // 但形态上有别于官方条件注入，故记为有意分歧而非官方形态。报告 S11 已同批勘误。
  // 修复原因（差异清单④）：此前仅在 captured.refreshMarker 或 env 存在时才条件注入，而我方
  // 两个 spawn lane（cuaAgentEnvironment 托管 lane 与 node.ts 懒 lane）从不生产该键 → 恒缺，
  // TCC 权限刷新窗口内客户端不知等待/作废认领，只会撞 ECONNREFUSED 走错误的懒重拉路径。
  // 派生值与 host 侧发布方同锚：helper-host 保传输重启时 publishCuaBrokerRefreshMarker
  // 写在 `${liveSocketPath}.permission-refresh.json`（zcode-cua refresh-marker.ts Bu），
  // agent env 的 socket 与 Helper 监听 socket 同为稳定路径后两侧一致。
  // captured/env 残留值仍优先（正常场景与派生值相同；防御快照来自显式注入的场景）。
  const refreshMarker =
    captured.refreshMarker ||
    process.env[REFRESH_MARKER_ENV]?.trim() ||
    `${socketPath}.permission-refresh.json`;
  return {
    ...config,
    env: {
      ...config.env,
      [ZCODE_CUA_BROKER_SOCKET_ENV_KEY]: socketPath,
      [REFRESH_MARKER_ENV]: refreshMarker,
      ...(pluginAuthority ? { [ZCODE_CUA_PLUGIN_AUTHORITY_ENV_KEY]: pluginAuthority } : {}),
      [ZCODE_CUA_NODE_REPL_HOST_ENV_KEY]: "1",
      [ZCODE_PLUGIN_ID_ENV_KEY]: ZCODE_CUA_OFFICIAL_PLUGIN_ID,
    },
  };
}

function isDroraCuaStdioServer(
  name: string,
  config: McpServerConfig,
): config is McpStdioServerConfig {
  if (config.type !== "stdio") return false;
  if (name === "computer-use") return true;
  // 内置 official drora-cua plugin 的 MCP server 走 __drora-plugin-host，command 是 Helper
  // (非 drora-cua)、args 是 [drora.cjs, __drora-plugin-host, server.js]（非 drora-cua package arg），
  // 上面的 name/command/args 三条都匹配不到。_plugin id 由 adapters resolver 权威写入 env
  // （manifest/user env 不可覆盖），用它识别 official plugin server。
  if (
    config.env?.[ZCODE_PLUGIN_ID_ENV_KEY]?.trim().toLowerCase() === ZCODE_CUA_OFFICIAL_PLUGIN_ID
  ) {
    return true;
  }
  // 判定与 desktop/services 共用 @drora/shared 的单一事实源，避免两条注入入口漂移。
  if (isDroraCuaMcpCommand(config.command)) return true;
  return (config.args ?? []).some(isDroraCuaMcpPackageArg);
}

function isRetiredCuaMcpServer(name: string, config: McpServerConfig | undefined): boolean {
  // node_repl is the single supported CUA host and may share the CUA plugin's
  // authority marker; all other CUA-shaped MCP entries are retired.
  return (
    name !== NODE_REPL_SERVER_NAME && config !== undefined && isDroraCuaStdioServer(name, config)
  );
}

function getConfiguredServerStatus(
  name: string,
  config: McpServerConfig,
  untrustedServerNames: ReadonlySet<string>,
): McpServerStatus["status"] {
  if (config.enabled === false) return "disabled";
  return untrustedServerNames.has(name) ? "untrusted" : "disconnected";
}

function getConfiguredServerError(
  name: string,
  config: McpServerConfig,
  untrustedServerNames: ReadonlySet<string>,
): string | undefined {
  if (config.enabled === false || !untrustedServerNames.has(name)) return undefined;
  return "Project MCP server requires explicit connection before use.";
}

/** 用户覆盖插件，宿主身份最后合并；首次加载和热更新共用。 */
export function resolveEffectiveMcpConfiguration(input: {
  enabled: boolean;
  servers: Record<string, McpServerConfig>;
  pluginServers?: Record<string, McpServerConfig>;
  explicit?: Partial<McpConfigurationSnapshot>;
  builtInServers?: Record<string, McpServerConfig>;
  computerUse?: boolean;
}): { configuredServers: Record<string, McpServerConfig>; mcp: McpConfigurationSnapshot } {
  const configured = {
    ...input.pluginServers,
    ...(input.explicit?.servers ?? input.servers),
    ...input.builtInServers,
  };
  const trusted = resolveTrustedOfficialCuaServerNames(configured, input.pluginServers ?? {});
  const bridgeNames = new Set(trusted);
  if (input.computerUse && configured.node_repl) bridgeNames.add("node_repl");
  return {
    configuredServers: configured,
    mcp: {
      enabled: input.explicit?.enabled ?? input.enabled,
      servers: omitMcpServers(configured, new Set(), bridgeNames),
      trustedOfficialCuaServerNames: [...trusted],
    },
  };
}
