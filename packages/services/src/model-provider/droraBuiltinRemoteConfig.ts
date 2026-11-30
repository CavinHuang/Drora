import { downloadDroraBuiltinRelease, type DroraBuiltinDownloadResult } from "@drora/provider-node";
import type { ApiClient, DroraJwtTokenResolver } from "@drora/shared";

export interface FetchDroraBuiltinRemoteReleaseOptions {
  readonly apiClient: ApiClient;
  readonly endpointOrigin: string;
  readonly appVersion: string;
  readonly platform: string;
  readonly signal?: AbortSignal;
  readonly resolveDroraJwtToken?: DroraJwtTokenResolver;
  readonly reuseUrl?: string;
}

/** Services 仅注入既有网络装配；URL、预算与 Release 校验由 provider-node 唯一实现。 */
export async function fetchDroraBuiltinRemoteRelease(
  options: FetchDroraBuiltinRemoteReleaseOptions,
): Promise<DroraBuiltinDownloadResult> {
  return downloadDroraBuiltinRelease({
    endpointOrigin: options.endpointOrigin,
    appVersion: options.appVersion,
    platform: options.platform,
    signal: options.signal,
    resolveDroraJwtToken: options.resolveDroraJwtToken,
    request: (url, init) => options.apiClient.request(url, init),
    ...(options.reuseUrl ? { reuseUrl: options.reuseUrl } : {}),
  });
}
