// 客户端签名（Coding Plan）shared 辅助层的还原校验（分歧台账 92、specs/request-security-edition.md §8.6）。
// 两部分：
//   1. 行为：凭证解析、请求重放化与签名头清理、握手响应与网关拒绝原因读取、可取消等待，按发行版读出的条件逐条断言。
//   2. 还原：本机装有登记的那一版官方发行包（OFFICIAL_BASELINE，随包位置或持久参照目录）时，把发行包对应切片里的字符串、数字、
//      正则字面量逐个在本仓源码里找得到（shared 辅助函数、CLI adapters 签名器、CLI telemetry 观测写入三段切片；函数名注解里的
//      导出名另按名核对）；没装就跳过——校验依赖发行包，行为断言不依赖。
//      压掉的标识符每版都变、__name 注解里的原名不变，切片按注解名定位（sliceByAnnotations）。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as clientSigning from "../src/request-security-edition/client-signing.js";
import {
  OFFICIAL_BASELINE,
  OFFICIAL_CLI_SHA256,
  missingBundleLiterals,
  nameAnnotations,
  readOfficialCli,
  sha256,
  sliceByAnnotations,
} from "./requestSecurityEditionLiterals.mjs";

const editionDir = new URL("../src/request-security-edition/", import.meta.url);
const cliEditionDir = new URL("../../../apps/drora-cli/packages/", import.meta.url);

// ---------- 1. 行为 ----------

const base64url = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");

test("parseClientSigningCredential：API Key 取点号两侧；项目访问令牌取 api_key 载荷；其余不认", () => {
  const { parseClientSigningCredential: parse } = clientSigning;
  assert.deepEqual(parse("key-id.secret-part"), {
    apiKeyId: "key-id",
    secret: "secret-part",
    credential: "key-id.secret-part",
    handshakeField: "apiKey",
  });
  // secret 两侧空白保留，只要求非空。
  assert.deepEqual(parse("key-id. secret "), {
    apiKeyId: "key-id",
    secret: " secret ",
    credential: "key-id. secret ",
    handshakeField: "apiKey",
  });

  const token = `${base64url({ alg: "HS256", typ: "JWT", sign_type: "SIGN" })}.${base64url({
    token_use: "project_access",
    api_key: "key-1",
  })}.c2ln`;
  assert.deepEqual(parse(token), {
    apiKeyId: "key-1",
    secret: token,
    credential: token,
    handshakeField: "accessToken",
  });
  // 头部算法不符、载荷用途不符、api_key 为空、签名段为空：都不认（三段式不再回落到 API Key 形态）。
  assert.equal(
    parse(
      `${base64url({ alg: "RS256", typ: "JWT", sign_type: "SIGN" })}.${base64url({ token_use: "project_access", api_key: "k" })}.sig`,
    ),
    undefined,
  );
  assert.equal(
    parse(`${base64url({ alg: "HS256", typ: "JWT", sign_type: "SIGN" })}.${base64url({ token_use: "refresh", api_key: "k" })}.sig`),
    undefined,
  );
  assert.equal(
    parse(`${base64url({ alg: "HS256", typ: "JWT", sign_type: "SIGN" })}.${base64url({ token_use: "project_access", api_key: "  " })}.sig`),
    undefined,
  );
  assert.equal(
    parse(`${base64url({ alg: "HS256", typ: "JWT", sign_type: "SIGN" })}.${base64url({ token_use: "project_access", api_key: "k" })}.`),
    undefined,
  );
  // 无点、点在开头、secret 为空、key id 为空白。
  assert.equal(parse("no-separator"), undefined);
  assert.equal(parse(".secret"), undefined);
  assert.equal(parse("key-id."), undefined);
  assert.equal(parse("  .secret"), undefined);
  // 两个点但不是令牌形态。
  assert.equal(parse("a.b.c"), undefined);
});

test("sanitizeClientSigningHeaders：只剥签名器自己管理的七个头，不分大小写", () => {
  const sanitized = clientSigning.sanitizeClientSigningHeaders({
    "x-client-ts": "1",
    "X-Client-Version": "v",
    "X-Client-Sig": "s",
    "X-Client-Nonce": "n",
    "X-Client-Pow": "p",
    "X-App-Id": "a",
    "X-Client-Sign-Verified": "y",
    Authorization: "Bearer k",
    "X-Session-Id": "sess",
  });
  assert.deepEqual([...sanitized.keys()].sort(), ["authorization", "x-session-id"]);
  assert.equal(sanitized.get("authorization"), "Bearer k");
});

test("makeReplayableSigningRequest：body 读成字节、信号取 init 或原 Request、timeoutMs 透传", async () => {
  const { makeReplayableSigningRequest: make } = clientSigning;
  const controller = new AbortController();
  const post = await make("https://example.com/v1/chat", {
    method: "POST",
    body: new TextEncoder().encode("hello"),
    headers: { "X-Client-Sig": "stale", "X-Request-Id": "r1" },
    signal: controller.signal,
    timeoutMs: 1500,
  });
  assert.equal(post.url, "https://example.com/v1/chat");
  assert.equal(post.method, "POST");
  assert.deepEqual([...post.body], [...new TextEncoder().encode("hello")]);
  assert.equal(post.headers.get("X-Client-Sig"), null);
  assert.equal(post.headers.get("X-Request-Id"), "r1");
  assert.equal(post.signal, controller.signal);
  assert.equal(post.timeoutMs, 1500);

  const get = await make("https://example.com/v1/models");
  assert.equal(get.method, "GET");
  assert.equal(get.body, undefined);
  assert.equal(get.timeoutMs, undefined);
  assert.ok(get.signal instanceof AbortSignal);

  const fromRequest = new Request("https://example.com/v1/chat", { method: "POST", body: "x", signal: controller.signal });
  const replayed = await make(fromRequest);
  // 信号取原 Request 自己的信号（Node 里 Request 构造时会给一个跟随传入信号的新信号）。
  assert.equal(replayed.signal, fromRequest.signal);
  assert.deepEqual([...replayed.body], [...new TextEncoder().encode("x")]);
});

test("buildSigningRequestInit：body 是副本、头换入、其余字段原样", async () => {
  const request = await clientSigning.makeReplayableSigningRequest("https://example.com/v1/chat", {
    method: "POST",
    body: new TextEncoder().encode("hello"),
    timeoutMs: 2000,
  });
  const headers = new Headers({ "X-Client-Sig": "new" });
  const init = clientSigning.buildSigningRequestInit(request, headers);
  assert.equal(init.headers, headers);
  assert.deepEqual([...init.body], [...request.body]);
  assert.notEqual(init.body, request.body);
  assert.equal(init.timeoutMs, 2000);
  assert.equal(init.method, "POST");
  assert.equal(init.signal, request.signal);
  const withoutBody = clientSigning.buildSigningRequestInit(
    await clientSigning.makeReplayableSigningRequest("https://example.com/v1/models"),
    headers,
  );
  assert.equal(withoutBody.body, undefined);
  assert.equal(withoutBody.timeoutMs, undefined);
});

test("握手响应与拒绝原因的读取", async () => {
  assert.deepEqual(await clientSigning.readClientSigningHandshakeResponse(new Response('{"code":200}')), { code: 200 });
  for (const body of ["[]", "null", '"x"', "123"]) {
    await assert.rejects(clientSigning.readClientSigningHandshakeResponse(new Response(body)), {
      message: "invalid response envelope",
    });
  }
  assert.equal(clientSigning.readClientSigningHandshakeReason("HANDSHAKE_DENIED"), "HANDSHAKE_DENIED");
  assert.equal(clientSigning.readClientSigningHandshakeReason("handshake_denied"), undefined);
  assert.equal(clientSigning.readClientSigningHandshakeReason("HANDSHAKE-DENIED"), undefined);
  assert.equal(clientSigning.readClientSigningHandshakeReason(42), undefined);

  const json = (status, body) => new Response(JSON.stringify(body), { status });
  assert.equal(
    await clientSigning.readRefreshableClientSignatureReason(json(401, { msg: "VERIFY_SIGNATURE_INVALID" })),
    "VERIFY_SIGNATURE_INVALID",
  );
  assert.equal(
    await clientSigning.readRefreshableClientSignatureReason(json(401, { data: { reason: "VERIFY_APIKEY_EXPIRED" } })),
    "VERIFY_APIKEY_EXPIRED",
  );
  assert.equal(await clientSigning.readRefreshableClientSignatureReason(json(401, { msg: "other" })), undefined);
  assert.equal(await clientSigning.readRefreshableClientSignatureReason(json(200, { msg: "VERIFY_SIGNATURE_INVALID" })), undefined);
  assert.equal(await clientSigning.readRefreshableClientSignatureReason(new Response("not json", { status: 401 })), undefined);
});

test("waitForSigningPromiseOrAbort：正常完成照常返回，请求先取消则按取消拒绝", async () => {
  const { waitForSigningPromiseOrAbort: wait } = clientSigning;
  assert.equal(await wait(Promise.resolve("value"), new AbortController().signal), "value");
  await assert.rejects(wait(Promise.reject(new Error("boom")), new AbortController().signal), /boom/u);

  const controller = new AbortController();
  const pending = wait(new Promise(() => {}), controller.signal);
  controller.abort();
  await assert.rejects(pending, { name: "AbortError" });
  const reasoned = new AbortController();
  reasoned.abort(new Error("cancelled"));
  await assert.rejects(wait(Promise.resolve(1), reasoned.signal), /cancelled/u);
});

// ---------- 2. 还原校验（依赖本机发行包；字面量比对工具在 requestSecurityEditionLiterals.mjs） ----------

test(`客户端签名三段切片与官方 ${OFFICIAL_BASELINE} 发行包逐字面量对得上`, async (t) => {
  const official = readOfficialCli();
  if (!official) return t.skip("官方发行包不在本机");
  assert.equal(sha256(official), OFFICIAL_CLI_SHA256);
  const code = official.toString("utf8");
  const read = (dir, file) => readFileSync(new URL(file, dir), "utf8");
  const exportedNames = (sources) =>
    new Set(sources.flatMap((source) => [...source.matchAll(/^export (?:async )?(?:function|class) (\w+)/gmu)].map((m) => m[1])));
  // zcode.cjs 的 __name 注解函数名是 r：只认 r(标识符,"名字")，免得把 this.sendUnsigned(o,"bypass") 这类调用当成注解。
  const namesOf = (slice) => [...slice.matchAll(/\br\([A-Za-z_$][\w$]*,"([^"]+)"\)/gu)].map((m) => m[1]);

  // 箭头函数的 __name 注解（首参不是标识符，去注解的正则不吃）会留下名字字面量，属产物形态差异。
  const arrowAnnotations = ["decode", "onAbort", "cleanup", "observer", "clearHandshake", "createExecution"];

  // shared：凭证与请求侧辅助函数。切片从第一个函数的定义头起到模块末尾的注解块，带上夹在中间的模块常量。
  const helperSlice = sliceByAnnotations(code, "parseClientSigningCredential", "asRecord", "client-signing helpers");
  const helperSource = read(editionDir, "client-signing.ts");
  const helperNames = new Set(nameAnnotations(helperSlice).filter((name) => !arrowAnnotations.includes(name)));
  assert.deepEqual(helperNames, exportedNames([helperSource]));
  assert.deepEqual(
    missingBundleLiterals({ bundle: helperSlice, sources: [helperSource], skipStrings: arrowAnnotations }),
    { strings: [], numbers: [], regexes: [] },
  );

  // CLI adapters：加密原语、签名器、观测存储与入口。
  const cliSlice = sliceByAnnotations(code, "createHandshakeSignature", "readHeader", "cli signing");
  const cliSources = ["client-request-signing-v4-crypto.ts", "client-request-signing-v4.ts", "request-observation-store.ts", "index.ts"].map(
    (file) => read(new URL("adapters/src/model/request-security-edition/", cliEditionDir), file),
  );
  // readHeader 与 toMissingApiKeyError 是入口模块的模块内函数（有原版名注解，不导出）。
  assert.deepEqual(new Set(namesOf(cliSlice)), new Set([...exportedNames(cliSources), "readHeader", "toMissingApiKeyError"]));
  assert.deepEqual(
    missingBundleLiterals({
      bundle: cliSlice,
      sources: cliSources,
      skipStrings: [...arrowAnnotations, "use strict"],
    }),
    { strings: [], numbers: [], regexes: [] },
  );

  // CLI telemetry：观测写入（单个函数：从它的定义头到它的注解）。
  const telemetrySlice = sliceByAnnotations(code, "recordRequestObservation", "recordRequestObservation", "telemetry");
  const telemetrySource = read(new URL("telemetry/src/request-security-edition/", cliEditionDir), "index.ts");
  assert.deepEqual(new Set(nameAnnotations(telemetrySlice)), new Set(["recordRequestObservation"]));
  assert.deepEqual(
    missingBundleLiterals({ bundle: telemetrySlice, sources: [telemetrySource], skipStrings: ["use strict"] }),
    { strings: [], numbers: [], regexes: [] },
  );
});
