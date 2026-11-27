import {
  createLocalServices,
  getCredentialsFilePath,
  type DroraAgentCommandResolver,
} from "@drora/services/node";
import { createServerCredentialCipher } from "@drora/shared/credential-security";
import type { IChannel } from "@drora/rpc";
import {
  parseServiceAuthorityMode,
  DRORA_REMOTE_HTTP_PROXY_ENV_KEY,
  DRORA_REMOTE_NO_PROXY_ENV_KEY,
  DRORA_REMOTE_RUNTIME_NETWORK_AUTHORITY_ENV_KEY,
} from "@drora/shared";

export interface CreateStdioServicesOptions {
  topicResourceRelayChannel?: () => IChannel;
  env?: Record<string, string | undefined>;
  droraBuiltinProviderConfigFilePath: string;
  droraAgentCommandResolver?: DroraAgentCommandResolver;
}

export interface RemoteAgentNetworkOptions {
  httpProxy?: string;
  noProxy?: string;
}

export function resolveRemoteAgentNetworkFromEnv(
  env: Record<string, string | undefined>,
): RemoteAgentNetworkOptions | undefined {
  if (env[DRORA_REMOTE_RUNTIME_NETWORK_AUTHORITY_ENV_KEY]?.trim() !== "1") {
    return undefined;
  }
  return {
    httpProxy: env[DRORA_REMOTE_HTTP_PROXY_ENV_KEY]?.trim() || undefined,
    noProxy: env[DRORA_REMOTE_NO_PROXY_ENV_KEY]?.trim() || undefined,
  };
}

export async function createStdioServices(options: CreateStdioServicesOptions) {
  const env = options.env ?? process.env;
  const authorityModeParseResult = parseServiceAuthorityMode(env);
  const remoteAgentNetwork = resolveRemoteAgentNetworkFromEnv(env);
  // 旧 stdio 入口也必须在发布 ready 前验证存储，不能在同步到一半时才失败。
  // cipher 与 createLocalServices 内的凭据服务共用同一路径解析入口。
  const credentialCipherProvider = await createServerCredentialCipher({
    filePath: getCredentialsFilePath(),
    env,
  });
  // 远程 Desktop 的呈现能力必须从 stdio 入口收到的 authority mode 进入 Services 推导链。
  // 测试注入 resolver 只用于在 spawn 前观察最终命令，不改变生产默认 resolver。
  const services = createLocalServices({
    credentialCipherProvider,
    droraBuiltinProviderConfigFilePath: options.droraBuiltinProviderConfigFilePath,
    topicResourceRelayChannel: options.topicResourceRelayChannel,
    serviceAuthorityMode: authorityModeParseResult.mode,
    droraAgentCommandResolver: options.droraAgentCommandResolver,
    remoteAgentNetwork,
  });

  return {
    authorityModeParseResult,
    services,
  };
}
