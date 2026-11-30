// 还原自发行 bundle（官方 4.0.0）：Resources/glm/zcode.cjs（sha256 0de95ddd65d7712a3beeccc8ee6de53ea0ce96338eb427e52b2717ba2f3afe19）
// createHandshakeSignature @3917212、decryptSigningPrivateKey @3917458、signBusinessMessage @3917949、
// createClientRequestProofOfWork @3918076、randomHex @3918662、hasLeadingZeroBits @3918790、deriveBytes @3918945、
// encodeUtf8 @3919157、bytesToBase64 @3919207、bytesToHex @3919288、base64ToBytes @3919368；KDF 常量 @3919550。
// 开源树（a4b444514）没有这些函数。函数名取原版名注解，文件划分为还原时自拟。分歧台账 92、specs/request-security-edition.md §8。
//
// 客户端签名用的 WebCrypto 原语：握手签名（HKDF 派生的 HMAC）、解出服务端下发的 Ed25519 私钥（HKDF 派生的 AES-GCM）、
// 请求签名与工作量证明。派生密钥与签名用完即清零。

const CLIENT_SIGNING_KDF_SALT = "WD_CLIENT_SIGN_KDF_SALT";
const ED25519_PRIVATE_KEY_INFO = "ed25519_priv";
const GET_SIGN_KEY_HMAC_INFO = "getSignKey_hmac";

export async function createHandshakeSignature(secret: string, message: string): Promise<string> {
  const key = await deriveBytes(secret, GET_SIGN_KEY_HMAC_INFO);
  try {
    const hmacKey = await crypto.subtle.importKey("raw", key, { hash: "SHA-256", name: "HMAC" }, false, [
      "sign",
    ]);
    const signature = new Uint8Array(await crypto.subtle.sign("HMAC", hmacKey, encodeUtf8(message)));
    try {
      return bytesToBase64(signature);
    } finally {
      signature.fill(0);
    }
  } finally {
    key.fill(0);
  }
}

/** `privateCipher` = base64(iv 12 字节 ‖ AES-256-GCM 密文与 128 位 tag)，明文是 base64 的 PKCS#8 Ed25519 私钥。 */
export async function decryptSigningPrivateKey(
  apiKeyId: string,
  secret: string,
  privateCipher: string,
): Promise<CryptoKey> {
  let key: Uint8Array<ArrayBuffer> | undefined;
  let plaintext: Uint8Array<ArrayBuffer> | undefined;
  let pkcs8: Uint8Array<ArrayBuffer> | undefined;
  try {
    const cipher = base64ToBytes(privateCipher);
    if (cipher.byteLength <= 12 + 128 / 8) throw new Error("privateCipher is too short");
    key = await deriveBytes(secret, ED25519_PRIVATE_KEY_INFO);
    const aesKey = await crypto.subtle.importKey("raw", key, "AES-GCM", false, ["decrypt"]);
    plaintext = new Uint8Array(
      await crypto.subtle.decrypt(
        { additionalData: encodeUtf8(apiKeyId), iv: cipher.slice(0, 12), name: "AES-GCM", tagLength: 128 },
        aesKey,
        cipher.slice(12),
      ),
    );
    pkcs8 = base64ToBytes(new TextDecoder().decode(plaintext));
    return await crypto.subtle.importKey("pkcs8", pkcs8, "Ed25519", false, ["sign"]);
  } finally {
    key?.fill(0);
    plaintext?.fill(0);
    pkcs8?.fill(0);
  }
}

export async function signBusinessMessage(privateKey: CryptoKey, message: string): Promise<string> {
  const signature = new Uint8Array(await crypto.subtle.sign("Ed25519", privateKey, encodeUtf8(message)));
  try {
    return bytesToBase64(signature);
  } finally {
    signature.fill(0);
  }
}

export interface ClientRequestProofOfWorkInput {
  apiKeyId: string;
  appId: string;
  sessionId: string;
  ts: string;
  powBits: number;
  signal?: AbortSignal;
}

/** 找一个让 SHA-256("{n}\n{nonce}") 前 powBits 位为 0 的 nonce：12 字节随机前缀加 8 位十六进制计数。 */
export async function createClientRequestProofOfWork(
  input: ClientRequestProofOfWorkInput,
): Promise<string> {
  if (!Number.isInteger(input.powBits) || input.powBits < 0 || input.powBits > 32) {
    throw new Error("powBits must be an integer between 0 and 32");
  }
  input.signal?.throwIfAborted();
  const seed = new Uint8Array(
    await crypto.subtle.digest(
      "SHA-256",
      encodeUtf8(`${input.apiKeyId}
${input.appId}
${input.sessionId}
${input.ts}`),
    ),
  );
  const digest = bytesToHex(seed).slice(0, 32);
  const prefix = randomHex(12);
  for (let counter = 0; counter <= 4294967295; counter += 1) {
    input.signal?.throwIfAborted();
    const nonce = `${prefix}${counter.toString(16).padStart(8, "0")}`;
    const hash = new Uint8Array(
      await crypto.subtle.digest(
        "SHA-256",
        encodeUtf8(`${digest}
${nonce}`),
      ),
    );
    if (hasLeadingZeroBits(hash, input.powBits)) return nonce;
  }
  throw new Error("Unable to solve client request proof of work");
}

export function randomHex(byteLength: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function hasLeadingZeroBits(bytes: Uint8Array, bits: number): boolean {
  const fullBytes = Math.floor(bits / 8);
  for (let index = 0; index < fullBytes; index += 1) if (bytes[index] !== 0) return false;
  const remaining = bits % 8;
  if (remaining === 0) return true;
  const mask = (255 << (8 - remaining)) & 255;
  return ((bytes[fullBytes] ?? 255) & mask) === 0;
}

/** HKDF-SHA256，salt 是固定常量，256 位输出。 */
export async function deriveBytes(secret: string, info: string): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey("raw", encodeUtf8(secret), "HKDF", false, ["deriveBits"]);
  return new Uint8Array(
    await crypto.subtle.deriveBits(
      { hash: "SHA-256", info: encodeUtf8(info), name: "HKDF", salt: encodeUtf8(CLIENT_SIGNING_KDF_SALT) },
      key,
      256,
    ),
  );
}

export function encodeUtf8(value: string): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(value);
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function base64ToBytes(value: string): Uint8Array<ArrayBuffer> {
  if (!value || value.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) {
    throw new Error("invalid base64");
  }
  const binary = atob(value);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
