// 还原自发行 bundle（官方 4.0.0）：Resources/glm/zcode.cjs（sha256 0de95ddd65d7712a3beeccc8ee6de53ea0ce96338eb427e52b2717ba2f3afe19）
// ClientRequestSigningV4Error @3920530、ClientRequestSigningV4KeyCache @3920911、ClientRequestSigningV4Manager @3921144、
// ClientRequestSigningV4Signer @3922223；createClientRequestSigningV4KeyState / resolveHandshakeUrl / signingError /
// isFailOpenEligible（名注解块 @3928821）；常量 @3920497（get_sign_key、握手路径、应用标识、超时、随机数长度、难度）。
// 开源树（a4b444514）没有这些类。类名与函数名取原版名注解，文件划分为还原时自拟。分歧台账 92、specs/request-security-edition.md §8。
// 官方 4.2.0 的增量（分歧台账 110、规格 §9.3）：常量 INVALID_CREDENTIAL_REASON 与 resolveCredential 抛错时带的 reason。
// 证据＝官方 4.2.0 zcode.cjs（sha256 cef22d5b7c8fd5dcc068a6638fe1c588b07c65a1e84b75565d5b221569357c9b）字节 @4122581
// `jka=8,oAn="invalid_credential",XY=class extends Error{`、throw 起点字节 @4130782
// `throw Lx("invalid-config","Client signing requires an API Key or Project Access Token.",{reason:oAn});`。
//
// Coding Plan 模型请求的客户端签名器：握手向服务端换一把 Ed25519 私钥并缓存，每个请求签名并附工作量证明；
// 网关判签名无效时重握手重签一次，再被拒就进入 BYPASS（本签名器内后续请求不再签名）。握手阶段的失败都可放开
// （不签名照发），配置错误与本地签名失败则让请求失败。
import {
  buildSigningRequestInit,
  makeReplayableSigningRequest,
  parseClientSigningCredential,
  readClientSigningHandshakeReason,
  readClientSigningHandshakeResponse,
  readRefreshableClientSignatureReason,
  sanitizeClientSigningHeaders,
  waitForSigningPromiseOrAbort,
  ZCODE_VERSION,
  type ClientSigningCredential,
  type ClientSigningHandshakeEnvelope,
  type ReplayableSigningRequest,
  type SigningRequestInit,
} from "@drora/shared";
import type { ModelRequestObservation } from "@drora/contracts";
import {
  createClientRequestProofOfWork,
  createHandshakeSignature,
  decryptSigningPrivateKey,
  randomHex,
  signBusinessMessage,
} from "./client-request-signing-v4-crypto.js";

const HANDSHAKE_ACTION = "get_sign_key";
const HANDSHAKE_PATH = "/api/paas/c1f3a7e2/v2/client";
/** 服务端注册的应用标识，随 X-App-Id 头发出，也参与工作量证明。 */
const SIGNING_APP_ID = "zcode";
const HANDSHAKE_TIMEOUT_MS = 1e4;
const NONCE_BYTES = 16;
const PROOF_OF_WORK_BITS = 8;
/** 凭据形态不合法（既不是 API Key 也不是项目访问令牌）时挂在 invalid-config 签名错误上的原因；入口层据此归一成「provider 未配置」。原版常量名被压掉，名字自拟。 */
export const INVALID_CREDENTIAL_REASON = "invalid_credential";

export class ClientRequestSigningV4Error extends Error {
  readonly kind: string;
  readonly failOpenEligible: boolean;
  readonly reason: string | undefined;
  readonly httpStatus: number | undefined;
  readonly businessCode: number | undefined;

  constructor(input: {
    message: string;
    cause?: unknown;
    kind: string;
    failOpenEligible?: boolean;
    reason?: string;
    httpStatus?: number;
    businessCode?: number;
  }) {
    super(input.message, input.cause === undefined ? undefined : { cause: input.cause });
    this.name = "ClientRequestSigningV4Error";
    this.kind = input.kind;
    this.failOpenEligible = input.failOpenEligible ?? false;
    this.reason = input.reason;
    this.httpStatus = input.httpStatus;
    this.businessCode = input.businessCode;
  }
}

export interface ClientRequestSigningV4KeyState {
  epoch: number;
  privateKey?: CryptoKey;
  handshakePromise?: Promise<CryptoKey>;
}

export function createClientRequestSigningV4KeyState(): ClientRequestSigningV4KeyState {
  return { epoch: 0 };
}

export function resolveHandshakeUrl(baseURL: string, allowInsecureHttp?: boolean): string {
  let url: URL;
  try {
    url = new URL(baseURL);
  } catch (error) {
    throw signingError("invalid-config", "Client signing requires a valid baseURL.", { cause: error });
  }
  if (url.protocol !== "https:" && !(allowInsecureHttp && url.protocol === "http:")) {
    throw signingError("invalid-config", "Client signing handshake requires HTTPS.");
  }
  return new URL(HANDSHAKE_PATH, url.origin).toString();
}

export function signingError(
  kind: string,
  message: string,
  options: {
    cause?: unknown;
    failOpenEligible?: boolean;
    reason?: string;
    httpStatus?: number;
    businessCode?: number;
  } = {},
): ClientRequestSigningV4Error {
  return new ClientRequestSigningV4Error({ kind, message, ...options });
}

export function isFailOpenEligible(error: unknown): boolean {
  return error instanceof ClientRequestSigningV4Error && error.failOpenEligible;
}

/** 按 API Key 与握手源缓存的密钥状态；进程内共享，所有模型执行用的是同一份。 */
export class ClientRequestSigningV4KeyCache {
  private readonly entries = new Map<string, Map<string, ClientRequestSigningV4KeyState>>();

  resolve(apiKey: string, handshakeUrl: string): ClientRequestSigningV4KeyState {
    let byOrigin = this.entries.get(apiKey);
    if (!byOrigin) {
      byOrigin = new Map();
      this.entries.set(apiKey, byOrigin);
    }
    const origin = new URL(handshakeUrl).origin;
    const existing = byOrigin.get(origin);
    if (existing) return existing;
    const keyState = createClientRequestSigningV4KeyState();
    byOrigin.set(origin, keyState);
    return keyState;
  }
}

export interface ClientSigningObservation extends ModelRequestObservation {
  kind:
    | "signed_sent"
    | "unsigned_sent"
    | "handshake_failed"
    | "verify_rejected"
    | "bypass_entered"
    | "request_failed_closed";
}

export interface ClientSigningObserverEvent {
  observation: ClientSigningObservation;
  providerId: string | undefined;
  requestId?: string | undefined;
  sessionId?: string | undefined;
}

export type ClientSigningObserver = (event: ClientSigningObserverEvent) => void;

export interface ClientRequestSigningV4CreateFetchInput {
  apiKey: string;
  baseURL: string;
  clientVersion?: string;
  providerId: string;
}

type Transport = typeof globalThis.fetch;

interface SignerScope {
  disposed: boolean;
  entry?: {
    apiKey: string;
    baseURL: string;
    clientVersion: string;
    signer: ClientRequestSigningV4Signer;
    transport: Transport;
  };
}

/** 每个 providerId 一个签名器作用域；输入或 transport 变了就换新的签名器。 */
export class ClientRequestSigningV4Manager {
  private readonly scopes = new Map<string, SignerScope>();
  private readonly allowInsecureHttp: boolean;
  private readonly keyCache: ClientRequestSigningV4KeyCache | undefined;
  private readonly observer: ClientSigningObserver | undefined;

  constructor(
    options: {
      allowInsecureHttp?: boolean;
      keyCache?: ClientRequestSigningV4KeyCache;
      observer?: ClientSigningObserver;
    } = {},
  ) {
    this.allowInsecureHttp = options.allowInsecureHttp ?? false;
    this.keyCache = options.keyCache;
    this.observer = options.observer;
  }

  createFetch(input: ClientRequestSigningV4CreateFetchInput, transport: Transport): Transport {
    const config = { ...input };
    let scope = this.scopes.get(config.providerId);
    if (!scope) {
      scope = { disposed: false };
      this.scopes.set(config.providerId, scope);
    }
    const current = scope;
    return async (requestInput, init) => {
      if (current.disposed) {
        throw signingError("disposed", "Client request signer has been disposed.");
      }
      return this.resolveSigner(current, config, transport).request(requestInput, init);
    };
  }

  dispose(providerId?: string): void {
    if (providerId) {
      const scope = this.scopes.get(providerId);
      if (scope) {
        scope.disposed = true;
        scope.entry?.signer.dispose();
      }
      this.scopes.delete(providerId);
      return;
    }
    for (const scope of this.scopes.values()) {
      scope.disposed = true;
      scope.entry?.signer.dispose();
    }
    this.scopes.clear();
  }

  private resolveSigner(
    scope: SignerScope,
    input: ClientRequestSigningV4CreateFetchInput,
    transport: Transport,
  ): ClientRequestSigningV4Signer {
    const clientVersion = input.clientVersion ?? ZCODE_VERSION;
    const entry = scope.entry;
    if (
      entry?.apiKey === input.apiKey &&
      entry.baseURL === input.baseURL &&
      entry.clientVersion === clientVersion &&
      entry.transport === transport
    ) {
      return entry.signer;
    }
    entry?.signer.dispose();
    const signer = new ClientRequestSigningV4Signer(input, transport, {
      allowInsecureHttp: this.allowInsecureHttp,
      keyCache: this.keyCache,
      observer: this.observer,
    });
    scope.entry = {
      apiKey: input.apiKey,
      baseURL: input.baseURL,
      clientVersion,
      signer,
      transport,
    };
    return signer;
  }
}

export class ClientRequestSigningV4Signer {
  private readonly apiKey: string;
  private readonly clientVersion: string;
  private credential: ClientSigningCredential | undefined;
  private readonly businessOrigin: string;
  private readonly handshakeUrl: string;
  private readonly keyState: ClientRequestSigningV4KeyState;
  private readonly ownsKeyState: boolean;
  private readonly transport: Transport;
  private readonly observer: ClientSigningObserver | undefined;
  private readonly providerId: string | undefined;
  private activeRequestCount = 0;
  private bypassSigning = false;
  private disposed = false;
  private disposeRequested = false;

  constructor(
    input: ClientRequestSigningV4CreateFetchInput,
    transport: Transport,
    options: {
      allowInsecureHttp?: boolean;
      keyCache?: ClientRequestSigningV4KeyCache;
      observer?: ClientSigningObserver;
    },
  ) {
    this.apiKey = input.apiKey;
    this.clientVersion = input.clientVersion?.trim() || ZCODE_VERSION;
    this.handshakeUrl = resolveHandshakeUrl(input.baseURL, options.allowInsecureHttp ?? false);
    this.businessOrigin = new URL(this.handshakeUrl).origin;
    this.keyState = options.keyCache?.resolve(this.apiKey, this.handshakeUrl) ?? createClientRequestSigningV4KeyState();
    this.ownsKeyState = !options.keyCache;
    this.transport = transport;
    this.observer = options.observer;
    this.providerId = input.providerId;
  }

  dispose(): void {
    if (this.disposeRequested || this.disposed) return;
    this.disposeRequested = true;
    if (!(this.activeRequestCount > 0)) this.finalizeDispose();
  }

  private beginRequest(): void {
    if (this.disposeRequested || this.disposed) {
      throw signingError("disposed", "Client request signer has been disposed.");
    }
    this.activeRequestCount += 1;
  }

  private endRequest(): void {
    this.activeRequestCount -= 1;
    if (this.activeRequestCount === 0 && this.disposeRequested) this.finalizeDispose();
  }

  private finalizeDispose(): void {
    this.disposed = true;
    if (this.ownsKeyState) {
      this.keyState.epoch += 1;
      this.keyState.privateKey = undefined;
      this.keyState.handshakePromise = undefined;
    }
  }

  async request(input: Parameters<typeof globalThis.fetch>[0], init?: RequestInit): Promise<Response> {
    this.beginRequest();
    let request: ReplayableSigningRequest | undefined;
    try {
      request = await makeReplayableSigningRequest(input, init);
      if (new URL(request.url).origin !== this.businessOrigin) {
        return await this.sendUnsigned(request, "origin_mismatch");
      }
      if (this.bypassSigning) return await this.sendUnsigned(request, "bypass");
      let privateKey = await this.getKeyOrSendUnsigned(request);
      if (privateKey instanceof Response) return privateKey;
      const first = await this.sendSigned(request, privateKey, 1);
      const rejection = await readRefreshableClientSignatureReason(first);
      if (!rejection) return first;
      this.observe(request, { kind: "verify_rejected", reason: rejection, signedAttempt: 1 });
      this.invalidatePrivateKey(privateKey);
      privateKey = await this.getKeyOrSendUnsigned(request);
      if (privateKey instanceof Response) return privateKey;
      const second = await this.sendSigned(request, privateKey, 2);
      const exhausted = await readRefreshableClientSignatureReason(second);
      if (exhausted) {
        this.observe(request, { kind: "verify_rejected", reason: exhausted, signedAttempt: 2 });
        this.invalidatePrivateKey(privateKey);
        this.bypassSigning = true;
        this.observe(request, { kind: "bypass_entered" });
        return await this.sendUnsigned(request, "verify_refresh_exhausted");
      }
      return second;
    } catch (error) {
      if (error instanceof ClientRequestSigningV4Error && !request?.signal?.aborted) {
        this.observe(request, { errorKind: error.kind, kind: "request_failed_closed" });
      }
      throw error;
    } finally {
      this.endRequest();
    }
  }

  private observe(request: ReplayableSigningRequest | undefined, observation: ClientSigningObservation): void {
    if (!this.observer) return;
    const requestId = request?.headers.get("x-request-id")?.trim() || undefined;
    const sessionId = request?.headers.get("x-session-id")?.trim() || undefined;
    try {
      this.observer({
        observation,
        providerId: this.providerId,
        ...(requestId ? { requestId } : {}),
        ...(sessionId ? { sessionId } : {}),
      });
    } catch {
      // 观测方异常不影响请求。
    }
  }

  private async getKeyOrSendUnsigned(request: ReplayableSigningRequest): Promise<CryptoKey | Response> {
    try {
      return await this.ensurePrivateKey(request);
    } catch (error) {
      if (isFailOpenEligible(error)) return this.sendUnsigned(request, "handshake_failed");
      throw error;
    }
  }

  private async sendSigned(
    request: ReplayableSigningRequest,
    privateKey: CryptoKey,
    signedAttempt: number,
  ): Promise<Response> {
    const credential = this.resolveCredential();
    const sessionId = request.headers.get("X-Session-Id")?.trim();
    if (!sessionId) throw signingError("invalid-config", "Client request signing requires X-Session-Id.");
    const headers = sanitizeClientSigningHeaders(request.headers);
    const ts = String(Date.now());
    const nonce = randomHex(NONCE_BYTES);
    let proof: string;
    try {
      proof = await createClientRequestProofOfWork({
        apiKeyId: credential.apiKeyId,
        appId: SIGNING_APP_ID,
        powBits: PROOF_OF_WORK_BITS,
        sessionId,
        signal: request.signal,
        ts,
      });
    } catch (error) {
      throw request.signal?.aborted
        ? error
        : signingError("cryptography", "Client request proof of work failed.", { cause: error });
    }
    let signature: string;
    try {
      signature = await signBusinessMessage(
        privateKey,
        `${credential.apiKeyId}
${ts}
${this.clientVersion}
${sessionId}
${nonce}`,
      );
    } catch (error) {
      throw signingError("cryptography", "Client request signing failed.", { cause: error });
    }
    headers.set("X-Client-Ts", ts);
    headers.set("X-Client-Version", this.clientVersion);
    headers.set("X-Client-Sig", signature);
    headers.set("X-Session-Id", sessionId);
    headers.set("X-Client-Nonce", nonce);
    headers.set("X-App-Id", SIGNING_APP_ID);
    headers.set("X-Client-Pow", proof);
    this.observe(request, { kind: "signed_sent", signedAttempt });
    return this.transport(request.url, buildSigningRequestInit(request, headers));
  }

  private sendUnsigned(request: ReplayableSigningRequest, reason: string): Promise<Response> {
    this.observe(request, { kind: "unsigned_sent", reason });
    return this.transport(
      request.url,
      buildSigningRequestInit(request, sanitizeClientSigningHeaders(request.headers)),
    );
  }

  private invalidatePrivateKey(privateKey: CryptoKey): void {
    if (this.keyState.privateKey === privateKey) {
      this.keyState.epoch += 1;
      this.keyState.privateKey = undefined;
      this.keyState.handshakePromise = undefined;
    }
  }

  private async ensurePrivateKey(request: ReplayableSigningRequest): Promise<CryptoKey> {
    const signal = request.signal;
    if (this.disposed) throw signingError("disposed", "Client request signer has been disposed.");
    if (this.keyState.privateKey) return this.keyState.privateKey;
    this.resolveCredential();
    if (this.keyState.handshakePromise) {
      return signal ? waitForSigningPromiseOrAbort(this.keyState.handshakePromise, signal) : this.keyState.handshakePromise;
    }
    const epoch = this.keyState.epoch;
    const handshake = this.performHandshake()
      .catch((error: unknown) => {
        if (error instanceof ClientRequestSigningV4Error) {
          this.observe(request, {
            errorKind: error.kind,
            kind: "handshake_failed",
            ...(error.httpStatus !== undefined ? { httpStatus: error.httpStatus } : {}),
            ...(error.businessCode !== undefined ? { businessCode: error.businessCode } : {}),
            ...(error.reason ? { reason: error.reason } : {}),
          });
        }
        throw error;
      })
      .then((privateKey) => {
        if ((this.ownsKeyState && this.disposed) || this.keyState.epoch !== epoch) {
          throw signingError("disposed", "Client request signer changed during handshake.");
        }
        this.keyState.privateKey = privateKey;
        return privateKey;
      });
    this.keyState.handshakePromise = handshake;
    const clearHandshake = () => {
      if (this.keyState.handshakePromise === handshake) this.keyState.handshakePromise = undefined;
    };
    handshake.then(clearHandshake, clearHandshake);
    return signal ? waitForSigningPromiseOrAbort(handshake, signal) : handshake;
  }

  private async performHandshake(): Promise<CryptoKey> {
    const credential = this.resolveCredential();
    const ts = String(Date.now());
    const nonce = randomHex(NONCE_BYTES);
    let signature: string;
    try {
      signature = await createHandshakeSignature(
        credential.secret,
        `${HANDSHAKE_ACTION}
${credential.apiKeyId}
${ts}
${nonce}`,
      );
    } catch (error) {
      throw signingError("cryptography", "Client signing handshake signature failed.", {
        cause: error,
        failOpenEligible: true,
      });
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), HANDSHAKE_TIMEOUT_MS);
    try {
      let response: Response;
      try {
        response = await this.transport(this.handshakeUrl, {
          body: JSON.stringify({ [credential.handshakeField]: credential.credential, nonce, sig: signature, ts }),
          headers: { Authorization: credential.credential, "Content-Type": "application/json" },
          method: "POST",
          redirect: "manual",
          signal: controller.signal,
        });
      } catch (error) {
        const timedOut = controller.signal.aborted;
        throw signingError(
          timedOut ? "handshake-timeout" : "handshake-network",
          timedOut ? "Client signing handshake timed out." : "Client signing handshake failed.",
          { cause: error, failOpenEligible: true },
        );
      }
      if (response.status !== 200) {
        throw signingError("handshake-protocol", "Client signing handshake HTTP status is invalid.", {
          failOpenEligible: true,
          httpStatus: response.status,
        });
      }
      let envelope: ClientSigningHandshakeEnvelope;
      try {
        envelope = await readClientSigningHandshakeResponse(response);
      } catch (error) {
        const timedOut = controller.signal.aborted;
        throw signingError(
          timedOut ? "handshake-timeout" : "handshake-protocol",
          timedOut ? "Client signing handshake timed out." : "Client signing handshake JSON is invalid.",
          { cause: error, failOpenEligible: true },
        );
      }
      clearTimeout(timer);
      if (envelope.code === 500) {
        throw signingError("handshake-server", "Client signing handshake reported code 500.", {
          businessCode: 500,
          failOpenEligible: true,
        });
      }
      if (envelope.code !== 200) {
        const reason = readClientSigningHandshakeReason(envelope.msg);
        throw signingError("handshake-business", "Client signing handshake was rejected.", {
          ...(typeof envelope.code === "number" ? { businessCode: envelope.code } : {}),
          failOpenEligible: true,
          reason,
        });
      }
      const privateCipher = envelope.data?.privateCipher;
      if (typeof privateCipher !== "string" || !privateCipher) {
        throw signingError("handshake-protocol", "Client signing handshake omitted privateCipher.", {
          failOpenEligible: true,
        });
      }
      try {
        return await decryptSigningPrivateKey(credential.apiKeyId, credential.secret, privateCipher);
      } catch (error) {
        throw signingError("cryptography", "Client signing private key is invalid.", {
          cause: error,
          failOpenEligible: true,
        });
      }
    } finally {
      clearTimeout(timer);
    }
  }

  private resolveCredential(): ClientSigningCredential {
    if (this.credential) return this.credential;
    const credential = parseClientSigningCredential(this.apiKey);
    if (!credential) {
      // 只有这一条配置错误带 reason：缺 X-Session-Id 与非 HTTPS 的两条不带（官方 4.2.0 同函数内对照，规格 §9.3）。
      throw signingError("invalid-config", "Client signing requires an API Key or Project Access Token.", {
        reason: INVALID_CREDENTIAL_REASON,
      });
    }
    this.credential = credential;
    return credential;
  }
}
