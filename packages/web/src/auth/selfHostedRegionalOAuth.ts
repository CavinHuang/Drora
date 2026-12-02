import { DEFAULT_ZCODE_ENDPOINT_ORIGIN } from "@drora/shared";
import {
  pollRegionalOAuth,
  waitForRegionalPoll,
  type RegionalOAuthProvider,
} from "#src/auth/webRegionalOAuth.js";
import { DEFAULT_OFFICIAL_ZAI_CLIENT_ID } from "#src/auth/webZaiOAuthConfig.js";

const LOCAL_E2E_HOSTNAMES = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

/**
 * 判断当前是否走「自建域轮询官方回调」登录模式：
 * 官方 OAuth client_id 的回调白名单不含第三方自建域，在公网自建域上若改写
 * redirect_uri 会被授权站拒绝（Redirect URI not registered）。此时保留官方
 * authorize_url（redirect_uri 留在官方白名单内）在新标签页授权，原页轮询拿票。
 */
export function shouldUseSelfHostedPollingOAuth({
  currentOrigin,
  clientId,
  devReturnTo,
}: {
  currentOrigin: string;
  clientId: string;
  devReturnTo?: string;
}): boolean {
  if (devReturnTo || clientId !== DEFAULT_OFFICIAL_ZAI_CLIENT_ID) return false;
  let url: URL;
  try {
    url = new URL(currentOrigin);
  } catch {
    return false;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  if (url.origin === DEFAULT_ZCODE_ENDPOINT_ORIGIN) return false;
  if (LOCAL_E2E_HOSTNAMES.has(url.hostname)) return false;
  return true;
}

export interface SelfHostedPollingFlowInput {
  flowId: string;
  authorizeUrl: string;
  lifetimeMs: number;
  intervalMs: number;
  provider: RegionalOAuthProvider;
}

export async function runSelfHostedRegionalPollingLogin({
  flow,
  pollToken,
  signal,
  ownsAttempt,
  openAuthorizeUrl,
  onAuthorizeUrl,
}: {
  flow: SelfHostedPollingFlowInput;
  pollToken: string;
  signal: AbortSignal;
  ownsAttempt: () => boolean;
  openAuthorizeUrl: (url: string) => void;
  onAuthorizeUrl?: (url: string) => void;
}) {
  // 先回传链接供 UI 展示手动打开按钮（兼容手机浏览器拦截弹窗），再尝试打开新标签页
  onAuthorizeUrl?.(flow.authorizeUrl);
  openAuthorizeUrl(flow.authorizeUrl);

  const deadline = Date.now() + flow.lifetimeMs;
  while (Date.now() < deadline) {
    signal.throwIfAborted();
    if (!ownsAttempt()) throw new Error("OAuth session was superseded");
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) break;
    await waitForRegionalPoll(Math.min(flow.intervalMs, Math.max(200, remainingMs)), signal);
    if (!ownsAttempt()) throw new Error("OAuth session was superseded");
    try {
      const session = await pollRegionalOAuth(
        { flowId: flow.flowId, provider: flow.provider },
        pollToken,
        signal,
      );
      if (session) return session;
    } catch (error) {
      if (signal.aborted) throw error;
      // 服务端明确返回非 pending 的异常状态（如 failed/缺 token）时直接中止，瞬时网络抖动继续轮询
      if (error instanceof Error && error.message === "OAuth authorization did not complete") {
        throw error;
      }
    }
  }
  throw new Error("OAuth flow expired");
}
