// 还原自发行 bundle（官方 4.0.0）：Resources/glm/zcode.cjs（sha256 0de95ddd65d7712a3beeccc8ee6de53ea0ce96338eb427e52b2717ba2f3afe19）
// parseClientSigningCredential @1127529、waitForSigningPromiseOrAbort @1128044、makeReplayableSigningRequest @1128417、
// buildSigningRequestInit @1128936、sanitizeClientSigningHeaders @1129249、readClientSigningHandshakeResponse @1129324、
// readClientSigningHandshakeReason @1129465、readRefreshableClientSignatureReason @1129547、readClientSignatureFailureReason @1129648、
// asRecord @1129834；常量与项目访问令牌 JWT 的两份 schema @1129947 起（名注解块 @1130318）。
// 开源树（a4b444514）没有这个模块：同目录的 policy.ts 在开源树里是不依赖它的桩。函数名取原版名注解，
// 文件划分为还原时自拟。分歧台账 92、specs/request-security-edition.md §8。
//
// 客户端签名（Coding Plan）的凭证与请求侧辅助函数：解析 API Key／项目访问令牌、把请求读成可重放的形态并清掉
// 旧的签名头、读握手响应与网关的签名拒绝原因。握手与签名本体在 CLI adapters 的 client-request-signing-v4.ts。
import { z } from "zod";

const VERIFY_SIGNATURE_INVALID = "VERIFY_SIGNATURE_INVALID";
const VERIFY_APIKEY_EXPIRED = "VERIFY_APIKEY_EXPIRED";
/** 签名器自己管理的头：发请求前先从调用方带来的头里剥掉，避免沿用旧签名。 */
const CLIENT_SIGNING_HEADERS = [
  "X-Client-Ts",
  "X-Client-Version",
  "X-Client-Sig",
  "X-Client-Nonce",
  "X-Client-Pow",
  "X-App-Id",
  "X-Client-Sign-Verified",
];
const PROJECT_ACCESS_TOKEN_HEADER_SCHEMA = z.object({
  alg: z.literal("HS256"),
  typ: z.literal("JWT"),
  sign_type: z.literal("SIGN"),
});
const PROJECT_ACCESS_TOKEN_PAYLOAD_SCHEMA = z.object({
  token_use: z.literal("project_access"),
  api_key: z.string().refine((value) => value.trim().length > 0),
});

export interface ClientSigningCredential {
  apiKeyId: string;
  secret: string;
  credential: string;
  /** 握手请求体里放凭证的字段名：API Key 用 apiKey，项目访问令牌用 accessToken。 */
  handshakeField: "apiKey" | "accessToken";
}

/** API Key（`id.secret`）或项目访问令牌（JWT，`api_key` 载荷是 key id；整串既是凭证也是派生密钥的种子）。 */
export function parseClientSigningCredential(apiKey: string): ClientSigningCredential | undefined {
  const segments = apiKey.split(".");
  if (segments.length === 3 && segments[2]) {
    // 长度已是 3，解构默认值只为满足类型检查。
    const [header = "", payload = ""] = segments;
    try {
      const decode = (segment: string): unknown =>
        JSON.parse(
          new TextDecoder().decode(
            Uint8Array.from(
              atob(segment.replace(/-/g, "+").replace(/_/g, "/")),
              (char) => char.charCodeAt(0),
            ),
          ),
        );
      PROJECT_ACCESS_TOKEN_HEADER_SCHEMA.parse(decode(header));
      return {
        apiKeyId: PROJECT_ACCESS_TOKEN_PAYLOAD_SCHEMA.parse(decode(payload)).api_key,
        secret: apiKey,
        credential: apiKey,
        handshakeField: "accessToken",
      };
    } catch {
      return undefined;
    }
  }
  const separator = apiKey.indexOf(".");
  if (
    !(
      separator <= 0 ||
      separator !== apiKey.lastIndexOf(".") ||
      !apiKey.slice(0, separator).trim() ||
      !apiKey.slice(separator + 1).trim()
    )
  ) {
    return {
      apiKeyId: apiKey.slice(0, separator),
      secret: apiKey.slice(separator + 1),
      credential: apiKey,
      handshakeField: "apiKey",
    };
  }
  return undefined;
}

/** 等一个共享的 Promise，但请求先被取消时按取消拒绝，不再等它。 */
export function waitForSigningPromiseOrAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return signal.aborted
    ? Promise.reject(signal.reason ?? new DOMException("The operation was aborted.", "AbortError"))
    : new Promise<T>((resolve, reject) => {
        function cleanup(): void {
          signal.removeEventListener("abort", onAbort);
        }
        function onAbort(): void {
          cleanup();
          reject(signal.reason ?? new DOMException("The operation was aborted.", "AbortError"));
        }
        signal.addEventListener("abort", onAbort, { once: true });
        promise.then(
          (value) => {
            cleanup();
            resolve(value);
          },
          (error) => {
            cleanup();
            reject(error);
          },
        );
      });
}

/** 模型 transport 的 init 可带请求级超时 timeoutMs，签名器原样透传。 */
export interface SigningRequestInit extends RequestInit {
  timeoutMs?: number;
}

export interface ReplayableSigningRequest {
  url: string;
  method: string;
  headers: Headers;
  body?: Uint8Array;
  cache: RequestInit["cache"];
  credentials: RequestInit["credentials"];
  integrity: string;
  keepalive: boolean;
  mode: RequestInit["mode"];
  redirect: RequestInit["redirect"];
  referrer: string;
  referrerPolicy: RequestInit["referrerPolicy"];
  signal: AbortSignal;
  timeoutMs?: number;
}

/** 把请求读成可重放的形态：body 读成字节，头里剥掉旧的签名头，信号取 init 的或原 Request 的。 */
export async function makeReplayableSigningRequest(
  input: Parameters<typeof globalThis.fetch>[0],
  init?: SigningRequestInit,
): Promise<ReplayableSigningRequest> {
  const request = new Request(input, init);
  const body =
    request.method === "GET" || request.method === "HEAD" ? undefined : new Uint8Array(await request.arrayBuffer());
  return {
    ...(body ? { body } : {}),
    cache: request.cache,
    credentials: request.credentials,
    headers: sanitizeClientSigningHeaders(request.headers),
    integrity: request.integrity,
    keepalive: request.keepalive,
    method: request.method,
    mode: request.mode,
    redirect: request.redirect,
    referrer: request.referrer,
    referrerPolicy: request.referrerPolicy,
    signal:
      (init?.signal !== undefined ? init.signal : input instanceof Request ? input.signal : undefined) ??
      new AbortController().signal,
    ...(init?.timeoutMs ? { timeoutMs: init.timeoutMs } : {}),
    url: request.url,
  };
}

export function buildSigningRequestInit(
  request: ReplayableSigningRequest,
  headers: Headers,
): SigningRequestInit {
  return {
    ...(request.body ? { body: request.body.slice() } : {}),
    cache: request.cache,
    credentials: request.credentials,
    headers,
    integrity: request.integrity,
    keepalive: request.keepalive,
    method: request.method,
    mode: request.mode,
    redirect: request.redirect,
    referrer: request.referrer,
    referrerPolicy: request.referrerPolicy,
    signal: request.signal,
    ...(request.timeoutMs ? { timeoutMs: request.timeoutMs } : {}),
  };
}

export function sanitizeClientSigningHeaders(headers: RequestInit["headers"]): Headers {
  const sanitized = new Headers(headers);
  for (const name of CLIENT_SIGNING_HEADERS) sanitized.delete(name);
  return sanitized;
}

export interface ClientSigningHandshakeEnvelope {
  code?: unknown;
  msg?: unknown;
  data?: { privateCipher?: unknown } | null;
  [field: string]: unknown;
}

export async function readClientSigningHandshakeResponse(
  response: Response,
): Promise<ClientSigningHandshakeEnvelope> {
  const envelope = await response.json();
  if (!envelope || typeof envelope !== "object" || Array.isArray(envelope)) {
    throw new Error("invalid response envelope");
  }
  return envelope as ClientSigningHandshakeEnvelope;
}

/** 握手被业务码拒绝时的原因只认 `HANDSHAKE_*` 形态，其余不进观测。 */
export function readClientSigningHandshakeReason(msg: unknown): string | undefined {
  return typeof msg === "string" && /^HANDSHAKE_[A-Z_]+$/.test(msg) ? msg : undefined;
}

/** 网关 401 且原因是签名失效／Key 过期时返回该原因，签名器据此换私钥重签。 */
export async function readRefreshableClientSignatureReason(
  response: Response,
): Promise<string | undefined> {
  if (response.status === 401) {
    try {
      const body: unknown = await response.clone().json();
      return readClientSignatureFailureReason(body);
    } catch {
      return undefined;
    }
  }
  return undefined;
}

export function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/** 响应体里是否写明签名失效或 Key 过期（msg／reason／data.reason／error.reason／error.message 五处任一）。 */
export function readClientSignatureFailureReason(body: unknown): string | undefined {
  const envelope = asRecord(body);
  if (!envelope) return undefined;
  const data = asRecord(envelope.data);
  const error = asRecord(envelope.error);
  const reason = [envelope.msg, envelope.reason, data?.reason, error?.reason, error?.message].find(
    (candidate) => candidate === VERIFY_SIGNATURE_INVALID || candidate === VERIFY_APIKEY_EXPIRED,
  );
  return typeof reason === "string" ? reason : undefined;
}
