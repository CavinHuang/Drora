import { describe, expect, it, vi } from "vitest";
import { createHash, createHmac, hkdfSync, webcrypto } from "node:crypto";
import type { RegistryProviderConfig } from "@drora/provider";
import {
  createModelRequestSecurityState,
  requiresClientRequestSigning,
} from "../src/model/request-security-edition/index.js";
import {
  ClientRequestSigningV4Error,
  ClientRequestSigningV4KeyCache,
  ClientRequestSigningV4Manager,
  ClientRequestSigningV4Signer,
} from "../src/model/request-security-edition/client-request-signing-v4.js";
import { RequestObservationStore } from "../src/model/request-security-edition/request-observation-store.js";
import { AiSdkModelAdapterError, isLocalProviderConfigurationError } from "../src/model/errors.js";
import type { Logger } from "@drora/contracts";

// 客户端签名（Coding Plan）的行为（specs/request-security-edition.md §8.6、分歧台账 92；凭据不合法的归一化见 §9，分歧台账 110）。
// 握手用本地桩 transport：桩按服务端的方式封装一把 Ed25519 私钥；测试侧用独立的 WebCrypto 调用核对
// 握手签名、请求签名与工作量证明，不经由被测的加密原语。
const BASE_URL = "https://open.bigmodel.cn/api/paas/v4";
const HANDSHAKE_URL = "https://open.bigmodel.cn/api/paas/c1f3a7e2/v2/client";
const API_KEY_ID = "key-id-123";
const API_KEY_SECRET = "secret-part";
const API_KEY = `${API_KEY_ID}.${API_KEY_SECRET}`;
const SIGNING_HEADERS = ["X-Client-Ts", "X-Client-Version", "X-Client-Sig", "X-Client-Nonce", "X-App-Id", "X-Client-Pow"];
const KDF_SALT = "WD_CLIENT_SIGN_KDF_SALT";
const CODING_PLAN = { type: "zhipu-account", mode: "individual-coding-plan" } as unknown as RegistryProviderConfig["access"];

type Transport = typeof globalThis.fetch;
type TransportInit = RequestInit & { timeoutMs?: number };
type HandshakeResponder = (init: TransportInit | undefined) => Promise<Response> | Response;
interface RecordedHandshake {
  method: string | undefined;
  headers: Headers;
  body: Record<string, unknown>;
  signal: AbortSignal | null | undefined;
}
interface RecordedBusiness {
  method: string;
  headers: Headers;
  body: Uint8Array | undefined;
  timeoutMs: number | undefined;
  signal: AbortSignal | null | undefined;
}
type BusinessReply = { status: number; body?: unknown } | "ok";

/** 测试侧独立派生：HKDF-SHA256，salt 与 info 同规格 §8.4。 */
function derive(secret: string, info: string): Buffer {
  return Buffer.from(hkdfSync("sha256", secret, KDF_SALT, info, 32));
}

async function createPrivateKeyFixture(apiKeyId: string, secret: string) {
  const pair = await webcrypto.subtle.generateKey("Ed25519", true, ["sign", "verify"]);
  const pkcs8 = Buffer.from(await webcrypto.subtle.exportKey("pkcs8", pair.privateKey)).toString("base64");
  const iv = webcrypto.getRandomValues(new Uint8Array(12));
  const aesKey = await webcrypto.subtle.importKey("raw", derive(secret, "ed25519_priv"), "AES-GCM", false, ["encrypt"]);
  const ciphertext = new Uint8Array(
    await webcrypto.subtle.encrypt(
      { additionalData: new TextEncoder().encode(apiKeyId), iv, name: "AES-GCM", tagLength: 128 },
      aesKey,
      new TextEncoder().encode(pkcs8),
    ),
  );
  return { ...pair, privateCipher: Buffer.concat([iv, ciphertext]).toString("base64") };
}

function envelope(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

/** 桩 transport：握手请求交给 responder，业务请求按 business 的顺序应答；两类请求都记录下来。 */
function createTransport(options: { handshake: HandshakeResponder; business?: BusinessReply[] }) {
  const handshakes: RecordedHandshake[] = [];
  const business: RecordedBusiness[] = [];
  const transport = vi.fn(async (input: Parameters<Transport>[0], init?: TransportInit): Promise<Response> => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url === HANDSHAKE_URL) {
      handshakes.push({
        method: init?.method,
        headers: new Headers(init?.headers),
        body: JSON.parse(String(init?.body)) as Record<string, unknown>,
        signal: init?.signal,
      });
      return options.handshake(init);
    }
    business.push({
      method: init?.method ?? "GET",
      headers: new Headers(init?.headers),
      body: init?.body instanceof Uint8Array ? init.body : undefined,
      timeoutMs: init?.timeoutMs,
      signal: init?.signal,
    });
    const reply = options.business?.[business.length - 1] ?? "ok";
    return reply === "ok" ? new Response("ok") : envelope(reply.status, reply.body);
  }) as unknown as Transport;
  return { transport, handshakes, business };
}

function createSigningPort(transport: Transport, logger?: Logger) {
  const execution = createModelRequestSecurityState().createExecution({ logger });
  const fetch = execution.protectTransport({
    providerId: "account:zai-coding-plan",
    providerConfig: { access: CODING_PLAN, baseURL: BASE_URL, apiKey: API_KEY, headers: { "X-ZCode-App-Version": "4.0.0" } },
    transport,
  });
  return { execution, fetch };
}

function businessInit(extra: Record<string, string> = {}): TransportInit {
  return {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${API_KEY}`,
      "X-Session-Id": "session-1",
      "X-Request-Id": "req-1",
      "X-Client-Sig": "stale-signature",
      "X-Client-Sign-Verified": "stale-verified",
      ...extra,
    },
    body: new TextEncoder().encode('{"model":"glm"}'),
    timeoutMs: 1234,
  };
}

function expectNoSigningHeaders(headers: Headers): void {
  for (const name of [...SIGNING_HEADERS, "X-Client-Sign-Verified"]) {
    expect(headers.has(name), name).toBe(false);
  }
}

const okHandshakeFor =
  (privateCipher: string): HandshakeResponder =>
  () =>
    envelope(200, { code: 200, data: { privateCipher } });

describe("requiresClientRequestSigning", () => {
  const access = (type: string, mode?: string) => ({ type, mode }) as unknown as RegistryProviderConfig["access"];

  it("Start Plan／闲时／高速模式不签；Coding Plan 的两种凭据、官方根域与两个历史主机名都签", () => {
    for (const mode of ["start-plan", "off-peak", "highspeed"]) {
      expect(requiresClientRequestSigning({ access: access("zhipu-account", mode), baseURL: BASE_URL })).toBe(false);
    }
    for (const mode of ["individual-coding-plan", "team-coding-plan"]) {
      expect(requiresClientRequestSigning({ access: access("zhipu-account", mode), baseURL: BASE_URL })).toBe(true);
      expect(requiresClientRequestSigning({ access: access("zhipu-account", mode), baseURL: "https://api.example.com" })).toBe(true);
    }
    expect(requiresClientRequestSigning({ access: access("zhipu-coding-plan-api-key"), baseURL: "https://api.example.com" })).toBe(true);
    expect(requiresClientRequestSigning({ access: access("api-key"), baseURL: "https://open.bigmodel.cn/api/paas/v4" })).toBe(true);
    expect(requiresClientRequestSigning({ access: access("api-key"), baseURL: "https://api.z.ai/api/paas/v4" })).toBe(true);
    expect(requiresClientRequestSigning({ access: access("api-key"), baseURL: "https://ZCode.ChatGLM.site/v1" })).toBe(true);
    expect(requiresClientRequestSigning({ access: access("api-key"), baseURL: "https://api.chatglm.site/v1" })).toBe(true);
    expect(requiresClientRequestSigning({ access: access("api-key"), baseURL: "https://api.example.com/v1" })).toBe(false);
    expect(requiresClientRequestSigning({ access: access("api-key"), baseURL: "not a url" })).toBe(false);
  });
});

describe("客户端签名：签名请求", () => {
  it("握手一次换私钥；两个请求都带签名头，旧签名头被剥掉；签名与工作量证明可独立验过", async () => {
    const fixture = await createPrivateKeyFixture(API_KEY_ID, API_KEY_SECRET);
    const { transport, handshakes, business } = createTransport({ handshake: okHandshakeFor(fixture.privateCipher) });
    const { execution, fetch } = createSigningPort(transport);

    const first = await fetch(`${BASE_URL}/chat`, businessInit());
    const second = await fetch(`${BASE_URL}/chat`, businessInit({ "X-Request-Id": "req-2" }));
    expect([first.status, second.status]).toEqual([200, 200]);

    // 握手：路径、方法、鉴权头与 body 字段；sig 与测试侧独立算的 HMAC 相等。
    expect(handshakes).toHaveLength(1);
    const handshake = handshakes[0]!;
    expect(handshake.method).toBe("POST");
    expect(handshake.headers.get("Authorization")).toBe(API_KEY);
    expect(handshake.headers.get("Content-Type")).toBe("application/json");
    expect(handshake.signal).toBeInstanceOf(AbortSignal);
    expect(Object.keys(handshake.body).sort()).toEqual(["apiKey", "nonce", "sig", "ts"]);
    expect(handshake.body.apiKey).toBe(API_KEY);
    expect(String(handshake.body.nonce)).toMatch(/^[0-9a-f]{32}$/u);
    expect(handshake.body.sig).toBe(
      createHmac("sha256", derive(API_KEY_SECRET, "getSignKey_hmac"))
        .update(`get_sign_key\n${API_KEY_ID}\n${handshake.body.ts}\n${handshake.body.nonce}`)
        .digest("base64"),
    );

    expect(business).toHaveLength(2);
    const request = business[0]!;
    expect(request.method).toBe("POST");
    expect(request.timeoutMs).toBe(1234);
    expect(request.signal).toBeInstanceOf(AbortSignal);
    expect(new TextDecoder().decode(request.body)).toBe('{"model":"glm"}');
    // 调用方带来的头保留；调用方预置的旧签名头被剥掉，换成新的 7 个。
    expect(request.headers.get("Authorization")).toBe(`Bearer ${API_KEY}`);
    expect(request.headers.get("X-Request-Id")).toBe("req-1");
    expect(request.headers.get("X-Client-Sign-Verified")).toBeNull();
    for (const name of SIGNING_HEADERS) expect(request.headers.has(name), name).toBe(true);
    expect(request.headers.get("X-Session-Id")).toBe("session-1");
    expect(request.headers.get("X-App-Id")).toBe("zcode");
    expect(request.headers.get("X-Client-Version")).toBe("4.0.0");
    expect(request.headers.get("X-Client-Sig")).not.toBe("stale-signature");

    // 请求签名：Ed25519(apiKeyId\nts\nclientVersion\nsessionId\nnonce)。
    const nonce = request.headers.get("X-Client-Nonce")!;
    expect(nonce).toMatch(/^[0-9a-f]{32}$/u);
    const signedMessage = `${API_KEY_ID}\n${request.headers.get("X-Client-Ts")}\n4.0.0\nsession-1\n${nonce}`;
    expect(
      await webcrypto.subtle.verify(
        "Ed25519",
        fixture.publicKey,
        Buffer.from(request.headers.get("X-Client-Sig")!, "base64"),
        new TextEncoder().encode(signedMessage),
      ),
    ).toBe(true);

    // 工作量证明：pow = 12 字节随机前缀 + 8 位计数，SHA-256("{n}\n{pow}") 的前 8 比特为 0。
    const pow = request.headers.get("X-Client-Pow")!;
    expect(pow).toMatch(/^[0-9a-f]{32}$/u);
    const seed = createHash("sha256")
      .update(`${API_KEY_ID}\nzcode\nsession-1\n${request.headers.get("X-Client-Ts")}`)
      .digest("hex")
      .slice(0, 32);
    expect(createHash("sha256").update(`${seed}\n${pow}`).digest()[0]).toBe(0);

    // 观测按请求 id 暂存，取走即清。
    expect(execution.take("req-1")).toEqual([{ kind: "signed_sent", signedAttempt: 1 }]);
    expect(execution.take("req-1")).toEqual([]);
    expect(execution.take("req-2")).toEqual([{ kind: "signed_sent", signedAttempt: 1 }]);
    expect(execution.take("unknown")).toEqual([]);
  });
});

describe("客户端签名：可放开的握手失败不签名照发", () => {
  const cases: Array<[string, HandshakeResponder, Record<string, unknown>]> = [
    ["HTTP 500", () => envelope(500, {}), { errorKind: "handshake-protocol", httpStatus: 500 }],
    ["网络错误", () => Promise.reject(new TypeError("fetch failed")), { errorKind: "handshake-network" }],
    ["业务 code 500", () => envelope(200, { code: 500 }), { errorKind: "handshake-server", businessCode: 500 }],
    [
      "业务码拒绝",
      () => envelope(200, { code: 403, msg: "HANDSHAKE_DENIED" }),
      { errorKind: "handshake-business", businessCode: 403, reason: "HANDSHAKE_DENIED" },
    ],
    ["拒绝原因不是 HANDSHAKE_ 形态时不进观测", () => envelope(200, { code: 403, msg: "denied" }), { errorKind: "handshake-business", businessCode: 403 }],
    ["缺 privateCipher", () => envelope(200, { code: 200, data: {} }), { errorKind: "handshake-protocol" }],
    ["JSON 无效", () => new Response("not json"), { errorKind: "handshake-protocol" }],
    ["私钥解不开", () => envelope(200, { code: 200, data: { privateCipher: "AAAAAAAAAAAAAAAAAAAAAA==" } }), { errorKind: "cryptography" }],
  ];

  for (const [label, handshake, expected] of cases) {
    it(label, async () => {
      const { transport, business } = createTransport({ handshake });
      const { execution, fetch } = createSigningPort(transport);
      const response = await fetch(`${BASE_URL}/chat`, businessInit());
      expect(response.status).toBe(200);
      expect(business).toHaveLength(1);
      expectNoSigningHeaders(business[0]!.headers);
      expect(business[0]!.headers.get("X-Session-Id")).toBe("session-1");
      const observations = execution.take("req-1");
      expect(observations.map((o) => o.kind)).toEqual(["handshake_failed", "unsigned_sent"]);
      expect(observations[0]).toMatchObject(expected);
      expect(observations[1]).toEqual({ kind: "unsigned_sent", reason: "handshake_failed" });
    });
  }

  it("握手超时（10 s）", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const { transport, handshakes, business } = createTransport({
        handshake: (init) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
          }),
      });
      const { execution, fetch } = createSigningPort(transport);
      const pending = fetch(`${BASE_URL}/chat`, businessInit());
      // 等握手请求真的发出去（超时计时器此后才挂上），再拨快时钟。
      await vi.waitFor(() => expect(handshakes).toHaveLength(1));
      expect(business).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(10_001);
      const response = await pending;
      expect(response.status).toBe(200);
      expectNoSigningHeaders(business[0]!.headers);
      expect(execution.take("req-1")).toMatchObject([
        { errorKind: "handshake-timeout", kind: "handshake_failed" },
        { reason: "handshake_failed", kind: "unsigned_sent" },
      ]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("客户端签名：配置错误让请求失败", () => {
  it("缺 X-Session-Id、非 HTTPS 都抛签名错误本身，且不发业务请求", async () => {
    const fixture = await createPrivateKeyFixture(API_KEY_ID, API_KEY_SECRET);
    const handshake = okHandshakeFor(fixture.privateCipher);

    const noSession = createTransport({ handshake });
    const noSessionFetch = createSigningPort(noSession.transport).fetch;
    const blankSession = businessInit({ "X-Session-Id": " " });
    await expect(noSessionFetch(`${BASE_URL}/chat`, blankSession)).rejects.toMatchObject({
      name: "ClientRequestSigningV4Error",
      kind: "invalid-config",
      message: "Client request signing requires X-Session-Id.",
    });
    expect(noSession.business).toHaveLength(0);
    // 握手先于会话头检查：私钥已经换到，请求在置签名头前才失败。
    expect(noSession.handshakes).toHaveLength(1);

    const insecure = createTransport({ handshake });
    const insecureExecution = createModelRequestSecurityState().createExecution({});
    const insecureFetch = insecureExecution.protectTransport({
      providerId: "account:zai-coding-plan",
      providerConfig: { access: CODING_PLAN, baseURL: "http://open.bigmodel.cn/api/paas/v4", apiKey: API_KEY },
      transport: insecure.transport,
    });
    await expect(insecureFetch("http://open.bigmodel.cn/api/paas/v4/chat", businessInit())).rejects.toMatchObject({
      name: "ClientRequestSigningV4Error",
      kind: "invalid-config",
      message: "Client signing handshake requires HTTPS.",
    });
  });

  it("API Key 形态不对：签名错误带 reason invalid_credential，经 protectTransport 换成本地 provider 配置错误", async () => {
    const fixture = await createPrivateKeyFixture(API_KEY_ID, API_KEY_SECRET);
    const badKey = createTransport({ handshake: okHandshakeFor(fixture.privateCipher) });
    const execution = createModelRequestSecurityState().createExecution({});
    const fetch = execution.protectTransport({
      providerId: "account:zai-coding-plan",
      providerConfig: { access: CODING_PLAN, baseURL: BASE_URL, apiKey: "no-separator" },
      transport: badKey.transport,
    });
    let thrown: unknown;
    try {
      await fetch(`${BASE_URL}/chat`, businessInit());
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(AiSdkModelAdapterError);
    expect(thrown).toMatchObject({
      name: "AiSdkModelAdapterError",
      code: "provider_not_configured",
      message: "Model provider is missing an API key, or the API key format is invalid. Check the API key in provider settings.",
    });
    expect((thrown as AiSdkModelAdapterError).context).toEqual({
      providerId: "account:zai-coding-plan",
      reason: "provider_not_configured",
      retryable: false,
      source: "runtime",
    });
    expect(isLocalProviderConfigurationError(thrown)).toBe(true);
    // 原来的签名错误留在 cause 上；这条配置错误不可放开，所以握手与业务请求都没发。
    expect((thrown as AiSdkModelAdapterError).cause).toMatchObject({
      name: "ClientRequestSigningV4Error",
      kind: "invalid-config",
      reason: "invalid_credential",
      failOpenEligible: false,
    });
    expect(badKey.business).toHaveLength(0);
    expect(badKey.handshakes).toHaveLength(0);
    expect(execution.take("req-1")).toEqual([{ errorKind: "invalid-config", kind: "request_failed_closed" }]);
  });

  it("签名器自己抛出的凭据错误带 reason invalid_credential", async () => {
    const { transport } = createTransport({ handshake: () => envelope(500, {}) });
    const signer = new ClientRequestSigningV4Signer(
      { apiKey: "no-separator", baseURL: BASE_URL, providerId: "p" },
      transport,
      {},
    );
    await expect(signer.request(`${BASE_URL}/chat`, businessInit())).rejects.toMatchObject({
      name: "ClientRequestSigningV4Error",
      kind: "invalid-config",
      reason: "invalid_credential",
    });
    expect(transport).not.toHaveBeenCalled();
  });

  it("签名 fetch 的其它失败原样抛出，不被换成配置错误", async () => {
    const fixture = await createPrivateKeyFixture(API_KEY_ID, API_KEY_SECRET);
    const failure = new TypeError("fetch failed");
    // 握手照常成功，业务请求由 transport 抛错。
    const transport = vi.fn(async (input: Parameters<Transport>[0], init?: TransportInit): Promise<Response> => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url === HANDSHAKE_URL) return okHandshakeFor(fixture.privateCipher)(init);
      throw failure;
    }) as unknown as Transport;
    const { fetch } = createSigningPort(transport);
    let thrown: unknown;
    try {
      await fetch(`${BASE_URL}/chat`, businessInit());
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBe(failure);
    expect(isLocalProviderConfigurationError(thrown)).toBe(false);
  });
});

describe("客户端签名：重握手与 BYPASS", () => {
  async function runRejection(reason: string) {
    const fixture = await createPrivateKeyFixture(API_KEY_ID, API_KEY_SECRET);
    const { transport, handshakes, business } = createTransport({
      handshake: okHandshakeFor(fixture.privateCipher),
      business: [{ status: 401, body: { msg: reason } }, { status: 401, body: { msg: reason } }],
    });
    const { execution, fetch } = createSigningPort(transport);
    const statuses: number[] = [];
    for (const requestId of ["req-1", "req-2", "req-3"]) {
      statuses.push((await fetch(`${BASE_URL}/chat`, businessInit({ "X-Request-Id": requestId }))).status);
    }
    return { statuses, handshakes, business, execution };
  }

  for (const reason of ["VERIFY_SIGNATURE_INVALID", "VERIFY_APIKEY_EXPIRED"]) {
    it(`${reason}：重握手重签一次，仍被拒就进入 BYPASS`, async () => {
      const { statuses, handshakes, business, execution } = await runRejection(reason);
      // 第 1 个请求：签名 → 401 → 重握手 → 再签名 → 仍 401 → 不签名照发，最终拿到 200。
      expect(statuses).toEqual([200, 200, 200]);
      expect(business.map((r) => r.headers.has("X-Client-Sig"))).toEqual([true, true, false, false, false]);
      expect(business[2]!.headers.get("X-Session-Id")).toBe("session-1");
      expect(handshakes).toHaveLength(2);
      expect(execution.take("req-1")).toEqual([
        { kind: "signed_sent", signedAttempt: 1 },
        { kind: "verify_rejected", reason, signedAttempt: 1 },
        { kind: "signed_sent", signedAttempt: 2 },
        { kind: "verify_rejected", reason, signedAttempt: 2 },
        { kind: "bypass_entered" },
        { kind: "unsigned_sent", reason: "verify_refresh_exhausted" },
      ]);
      expect(execution.take("req-2")).toEqual([{ kind: "unsigned_sent", reason: "bypass" }]);
      expect(execution.take("req-3")).toEqual([{ kind: "unsigned_sent", reason: "bypass" }]);
    });
  }

  it("401 的其它原因不触发重握手", async () => {
    const fixture = await createPrivateKeyFixture(API_KEY_ID, API_KEY_SECRET);
    const { transport, handshakes, business } = createTransport({
      handshake: okHandshakeFor(fixture.privateCipher),
      business: [{ status: 401, body: { msg: "token expired" } }],
    });
    const { execution, fetch } = createSigningPort(transport);
    const response = await fetch(`${BASE_URL}/chat`, businessInit());
    expect(response.status).toBe(401);
    expect(business).toHaveLength(1);
    expect(business[0]!.headers.has("X-Client-Sig")).toBe(true);
    expect(handshakes).toHaveLength(1);
    expect(execution.take("req-1")).toEqual([{ kind: "signed_sent", signedAttempt: 1 }]);
  });
});

describe("客户端签名：路由", () => {
  it("请求源与握手源不一致时不签名", async () => {
    const fixture = await createPrivateKeyFixture(API_KEY_ID, API_KEY_SECRET);
    const { transport, handshakes, business } = createTransport({ handshake: okHandshakeFor(fixture.privateCipher) });
    const { execution, fetch } = createSigningPort(transport);
    await fetch("https://other.example.com/v1/chat", businessInit());
    expect(handshakes).toHaveLength(0);
    expectNoSigningHeaders(business[0]!.headers);
    expect(execution.take("req-1")).toEqual([{ kind: "unsigned_sent", reason: "origin_mismatch" }]);
  });

  it("Start Plan 在官方根域下按访问模式跳过：transport 原样，每个 provider 只打一条日志", async () => {
    const base = createTransport({ handshake: () => envelope(500, {}) });
    const logger: Logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), child: vi.fn() };
    const execution = createModelRequestSecurityState().createExecution({ logger });
    const fetch = execution.protectTransport({
      providerId: "account:zai-start-plan",
      providerConfig: {
        access: { type: "zhipu-account", mode: "start-plan" } as unknown as RegistryProviderConfig["access"],
        baseURL: BASE_URL,
        apiKey: API_KEY,
      },
      transport: base.transport,
    });
    await fetch(`${BASE_URL}/chat`, businessInit());
    await fetch(`${BASE_URL}/chat`, businessInit({ "X-Request-Id": "req-2" }));
    expect(base.handshakes).toHaveLength(0);
    expect(base.business).toHaveLength(2);
    // transport 原样调用：调用方带来的头（包括测试预置的旧签名头）不经处理。
    expect(base.business[0]!.headers.get("X-Client-Sig")).toBe("stale-signature");
    expect(base.business[0]!.headers.get("X-Client-Sign-Verified")).toBe("stale-verified");
    expect(execution.take("req-1")).toEqual([{ kind: "unsigned_sent", reason: "access_mode" }]);
    expect(execution.take("req-2")).toEqual([{ kind: "unsigned_sent", reason: "access_mode" }]);
    expect(logger.info).toHaveBeenCalledTimes(1);
    expect(logger.info).toHaveBeenCalledWith(
      "Client request signing skipped by provider access mode",
      expect.objectContaining({
        event: "model.client_signing.unsigned_sent",
        providerId: "account:zai-start-plan",
        reason: "access_mode",
      }),
    );
  });

  it("第三方 baseURL 直接返回原 transport", () => {
    const { transport } = createTransport({ handshake: () => envelope(500, {}) });
    const execution = createModelRequestSecurityState().createExecution({});
    const fetch = execution.protectTransport({
      providerId: "custom",
      providerConfig: {
        access: { type: "api-key" } as unknown as RegistryProviderConfig["access"],
        baseURL: "https://api.example.com/v1",
        apiKey: "k.s",
      },
      transport,
    });
    expect(fetch).toBe(transport);
  });
});

describe("ClientRequestSigningV4Manager 与 KeyCache", () => {
  it("输入不变时复用签名器；API Key 变了就重建；dispose 后拒绝新请求", async () => {
    const fixture = await createPrivateKeyFixture(API_KEY_ID, API_KEY_SECRET);
    const other = await createPrivateKeyFixture("other-key", "other-secret");
    const { transport } = createTransport({
      handshake: (init) => {
        const { apiKey } = JSON.parse(String(init?.body)) as { apiKey: string };
        return okHandshakeFor(apiKey === API_KEY ? fixture.privateCipher : other.privateCipher)(init);
      },
    });
    const manager = new ClientRequestSigningV4Manager();
    const input = { apiKey: API_KEY, baseURL: BASE_URL, providerId: "p" };
    const fetch = manager.createFetch(input, transport);
    await fetch(`${BASE_URL}/chat`, businessInit());
    await fetch(`${BASE_URL}/chat`, businessInit());
    expect(transport).toHaveBeenCalledTimes(3); // 1 次握手 + 2 次业务请求
    const rotated = manager.createFetch({ ...input, apiKey: "other-key.other-secret" }, transport);
    await rotated(`${BASE_URL}/chat`, businessInit({ Authorization: "other-key.other-secret" }));
    expect(transport).toHaveBeenCalledTimes(5); // 换了 Key：重新握手
    manager.dispose("p");
    await expect(fetch(`${BASE_URL}/chat`, businessInit())).rejects.toMatchObject({ kind: "disposed" });
  });

  it("KeyCache 按 API Key 与握手源分开缓存", () => {
    const cache = new ClientRequestSigningV4KeyCache();
    const first = cache.resolve("k", "https://a.example.com/x");
    expect(cache.resolve("k", "https://a.example.com/y")).toBe(first);
    expect(cache.resolve("k", "https://b.example.com/x")).not.toBe(first);
    expect(cache.resolve("k2", "https://a.example.com/x")).not.toBe(first);
  });

  it("握手完成后 dispose：共享的密钥状态保留，独占的被清掉", async () => {
    const fixture = await createPrivateKeyFixture(API_KEY_ID, API_KEY_SECRET);
    const { transport } = createTransport({ handshake: okHandshakeFor(fixture.privateCipher) });
    const cache = new ClientRequestSigningV4KeyCache();
    const shared = new ClientRequestSigningV4Signer({ apiKey: API_KEY, baseURL: BASE_URL, providerId: "p" }, transport, {
      keyCache: cache,
    });
    await shared.request(`${BASE_URL}/chat`, businessInit());
    shared.dispose();
    expect(cache.resolve(API_KEY, HANDSHAKE_URL).privateKey).toBeDefined();

    const owned = new ClientRequestSigningV4Signer({ apiKey: API_KEY, baseURL: BASE_URL, providerId: "p" }, transport, {});
    await owned.request(`${BASE_URL}/chat`, businessInit());
    owned.dispose();
    expect((owned as unknown as { keyState: { privateKey?: CryptoKey } }).keyState.privateKey).toBeUndefined();
  });
});

describe("RequestObservationStore 与签名错误", () => {
  it("观测存储最多保留 64 个请求 id，取走即删", () => {
    const store = new RequestObservationStore();
    for (let index = 0; index < 65; index += 1) store.record(`r${index}`, { kind: "signed_sent" });
    expect(store.size).toBe(64);
    expect(store.take("r0")).toEqual([]);
    expect(store.take("r64")).toEqual([{ kind: "signed_sent" }]);
    expect(store.take("r64")).toEqual([]);
  });

  it("签名错误带 kind、可放开标记与业务字段", () => {
    const error = new ClientRequestSigningV4Error({
      kind: "handshake-network",
      message: "x",
      failOpenEligible: true,
      httpStatus: 502,
    });
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("ClientRequestSigningV4Error");
    expect(error.failOpenEligible).toBe(true);
    expect(error.httpStatus).toBe(502);
    expect(new ClientRequestSigningV4Error({ kind: "disposed", message: "y" }).failOpenEligible).toBe(false);
  });
});
