// Authenticode 校验（零外部依赖，纯 Node.js 字节解析 + node:crypto）。
// 只回答一个问题：证书表里的签名是否确实覆盖了眼前这份 PE 映像的字节。
// 做三件事，缺一不可：
//   ① 按标准口径复算映像摘要，与 SpcIndirectDataContent 里声明的摘要比对；
//   ② 已认证属性里的 messageDigest 必须等于「声明摘要所在的 SpcIndirectDataContent 内容」的摘要——
//      这段声明本身不在签名覆盖范围内，没有这一步，篡改者可以直接改声明去迎合被改过的映像；
//      覆盖范围取 SpcIndirectDataContent 序列的内容字节（不含序列自身的 tag/length），在官方
//      4.0.0 x64/arm64 两份签名件上穷举节点哈希实测得出；
//   ③ 用 PKCS#7 内嵌的签名者证书公钥验算「签名值 对 已认证属性」。
// 不做的事（结果里如实列出 notChecked）：证书链到受信任根的信任、吊销、时间戳与有效期判定。
// 口径来源：官方 4.0.0 x64/arm64 安装包内已签名的 ax_native.node 上实测复算一致。

import { X509Certificate, createHash, verify } from "node:crypto";

const DIGEST_BY_OID = {
  "1.3.14.3.2.26": "sha1",
  "2.16.840.1.101.3.4.2.1": "sha256",
  "2.16.840.1.101.3.4.2.2": "sha384",
  "2.16.840.1.101.3.4.2.3": "sha512",
};
const SIGNATURE_DIGEST_BY_OID = {
  "1.2.840.113549.1.1.5": "sha1",
  "1.2.840.113549.1.1.11": "sha256",
  "1.2.840.113549.1.1.12": "sha384",
  "1.2.840.113549.1.1.13": "sha512",
  "1.2.840.10045.4.1": "sha1",
  "1.2.840.10045.4.3.2": "sha256",
  "1.2.840.10045.4.3.3": "sha384",
  "1.2.840.10045.4.3.4": "sha512",
};
const OID_SIGNED_DATA = "1.2.840.113549.1.7.2";
const OID_SPC_INDIRECT_DATA = "1.3.6.1.4.1.311.2.1.4";
const OID_CONTENT_TYPE_ATTR = "1.2.840.113549.1.9.3";
const OID_MESSAGE_DIGEST_ATTR = "1.2.840.113549.1.9.4";
const PKCS_SIGNED_DATA = 0x0002;
const WIN_CERT_REVISION_2_0 = 0x0200;

function readNode(buf, start) {
  if (!Number.isInteger(start) || start < 0 || start + 2 > buf.length) {
    throw new Error("DER 节点起点越界");
  }
  const tagByte = buf[start];
  let p = start + 1;
  let len = buf[p];
  p += 1;
  if (len & 0x80) {
    const n = len & 0x7f;
    if (n === 0 || n > 4 || p + n > buf.length) throw new Error("DER 长度字段非法");
    len = 0;
    for (let i = 0; i < n; i += 1) len = len * 256 + buf[p + i];
    p += n;
  }
  const end = p + len;
  if (end > buf.length) throw new Error("DER 长度越界");
  return {
    start,
    tagByte,
    cls: tagByte >> 6,
    constructed: (tagByte & 0x20) !== 0,
    tag: tagByte & 0x1f,
    off: p,
    end,
  };
}

function children(buf, node) {
  if (!node.constructed) return [];
  const out = [];
  let p = node.off;
  while (p < node.end) {
    const child = readNode(buf, p);
    out.push(child);
    p = child.end;
  }
  return out;
}

function readOid(buf, node) {
  const b = buf.subarray(node.off, node.end);
  if (b.length === 0) return "";
  const first = b[0];
  let s = `${Math.min(Math.floor(first / 40), 2)}.${first % 40}`;
  let v = 0;
  for (let i = 1; i < b.length; i += 1) {
    v = v * 128 + (b[i] & 0x7f);
    if (!(b[i] & 0x80)) {
      s += `.${v}`;
      v = 0;
    }
  }
  return s;
}

const bytes = (buf, node) => Buffer.from(buf.subarray(node.off, node.end));

// 证书表由若干 WIN_CERTIFICATE（8 字节头 + 载荷，逐条 8 字节对齐）组成；主签名是第一条 PKCS_SIGNED_DATA。
export function splitCertificateTable(buf, certOffset, certSize) {
  const entries = [];
  const end = certOffset + certSize;
  let p = certOffset;
  while (p + 8 <= Math.min(end, buf.length)) {
    const dwLength = buf.readUInt32LE(p);
    const wRevision = buf.readUInt16LE(p + 4);
    const wCertificateType = buf.readUInt16LE(p + 6);
    if (dwLength < 8 || p + dwLength > end) break;
    if (wCertificateType === PKCS_SIGNED_DATA && wRevision === WIN_CERT_REVISION_2_0) {
      entries.push(Buffer.from(buf.subarray(p + 8, p + dwLength)));
    }
    p += (dwLength + 7) & ~7;
  }
  return entries;
}

// 标准 Authenticode 映像摘要：跳过可选头 CheckSum 字段与数据目录里的安全表项，哈希到证书表起点，
// 末尾按 8 字节对齐补 0。证书表本身不参与。
export function computeImageDigest(buf, { optOffset, dataDirOffset, certOffset }, algorithm) {
  const h = createHash(algorithm);
  h.update(buf.subarray(0, optOffset + 64));
  h.update(buf.subarray(optOffset + 68, dataDirOffset + 32));
  h.update(buf.subarray(dataDirOffset + 40, certOffset));
  h.update(Buffer.alloc((-certOffset) % 8));
  return h.digest();
}

function parseSigner(buf, signerInfo) {
  const f = children(buf, signerInfo);
  const issuerAndSerial = children(buf, f[1]);
  let idx = 3;
  let authenticated = null;
  if (f[idx] && f[idx].cls === 2 && f[idx].tag === 0) authenticated = f[idx++];
  const digestEncryptionAlgorithm = readOid(buf, children(buf, f[idx])[0]);
  const encryptedDigest = f[idx + 1];
  if (!encryptedDigest || encryptedDigest.cls !== 0 || encryptedDigest.tag !== 4) {
    throw new Error("SignerInfo 缺少 encryptedDigest");
  }
  const attributes = { contentType: null, messageDigest: null };
  if (authenticated) {
    for (const attr of children(buf, authenticated)) {
      const [oidNode, valueSet] = children(buf, attr);
      const oid = readOid(buf, oidNode);
      const first = children(buf, valueSet)[0];
      if (oid === OID_CONTENT_TYPE_ATTR && first) attributes.contentType = readOid(buf, first);
      if (oid === OID_MESSAGE_DIGEST_ATTR && first) attributes.messageDigest = bytes(buf, first);
    }
  }
  return {
    issuer: bytes(buf, issuerAndSerial[0]),
    serial: bytes(buf, issuerAndSerial[1]),
    digestAlgorithm: readOid(buf, children(buf, f[2])[0]),
    // 已认证属性以 IMPLICIT [0] 编码：DER 里 SET OF 的标签字节被换成 [0]，长度与内容照旧。
    // 验签时只把这 1 个标签字节换回 SET OF (0x31)，原长度字节必须保留——跳过 tag+length 再拼会得到
    // 「31 30 10 …」这种缺长度的坏 DER，表现为「签名值验算失败」（官方 4.0.0 两份原件上实测）。
    // 字节在载荷缓冲上一次性取好——节点偏移相对的是 PKCS#7 载荷，验签方不得再拿映像缓冲来配它。
    signedAttributes: authenticated
      ? Buffer.concat([Buffer.from([0x31]), buf.subarray(authenticated.start + 1, authenticated.end)])
      : null,
    digestEncryptionAlgorithm,
    encryptedDigest: bytes(buf, encryptedDigest),
    attributes,
  };
}

// 证书里「签发者名字 + 序列号」与 SignerInfo 逐字节匹配的那张即签名者证书。
// 注意：证书字节已拷贝成独立的 der 缓冲，节点偏移一律相对 der 读取，不能混用映像缓冲。
function findSignerCertificate(certificates, signer) {
  for (const der of certificates) {
    const tbs = children(der, readNode(der, 0))[0];
    const tbsKids = children(der, tbs);
    let i = 0;
    if (tbsKids[0].cls === 2) i = 1; // [0] EXPLICIT version
    const serial = bytes(der, tbsKids[i]);
    const issuer = bytes(der, tbsKids[i + 2]);
    if (serial.equals(signer.serial) && issuer.equals(signer.issuer)) {
      return { cert: new X509Certificate(der), der };
    }
  }
  return null;
}

// 入参 blob：WIN_CERTIFICATE 载荷（PKCS#7 ContentInfo DER）。
export function parseAuthenticodeSignature(blob) {
  const contentInfo = readNode(blob, 0);
  const ciKids = children(blob, contentInfo);
  const contentType = readOid(blob, ciKids[0]);
  if (contentType !== OID_SIGNED_DATA) throw new Error(`不是 signedData：contentType=${contentType}`);
  const signedData = children(blob, ciKids[1])[0];
  const sdKids = children(blob, signedData);
  const inner = children(blob, sdKids[2]);
  const innerContentType = readOid(blob, inner[0]);
  const spcValue = children(blob, inner[1])[0];
  const spcKids = children(blob, spcValue);
  const digestInfo = children(blob, spcKids[1]);
  const digestAlgorithm = readOid(blob, children(blob, digestInfo[0])[0]);
  const declaredDigest = bytes(blob, digestInfo[1]);
  const certificates = [];
  for (const k of sdKids.slice(3)) {
    if (k.cls === 2 && k.tag === 0) {
      for (const c of children(blob, k)) certificates.push(Buffer.from(blob.subarray(c.start, c.end)));
    }
  }
  const signers = children(blob, sdKids[sdKids.length - 1]).map((si) => parseSigner(blob, si));
  return {
    contentType,
    innerContentType,
    spcContent: bytes(blob, spcValue),
    digestAlgorithm,
    declaredDigest,
    certificates,
    signers,
  };
}

// 返回 status：absent（无证书表）/ valid / invalid / unsupported。checks 逐条给出通过与否。
export function verifyAuthenticode(buf, { optOffset, dataDirOffset, securityDir }) {
  const checks = [];
  const record = (id, pass, detail) => checks.push({ id, pass: Boolean(pass), detail });
  const base = {
    status: "absent",
    checks,
    signer: null,
    digestAlgorithm: null,
    imageDigest: null,
    declaredDigest: null,
    notChecked: ["证书链到受信任根的信任", "吊销状态", "时间戳与有效期判定"],
  };
  if (!securityDir || !securityDir.rva || !securityDir.size) {
    record("authenticode.cert-table-present", false, "无证书表（未签名）");
    return base;
  }
  record("authenticode.cert-table-present", true, `证书表 @${securityDir.rva}，${securityDir.size} B`);
  const certOffset = securityDir.rva;
  if (certOffset + securityDir.size > buf.length) {
    record("authenticode.pkcs7-parseable", false, "证书表越界");
    return { ...base, status: "invalid" };
  }
  const entries = splitCertificateTable(buf, certOffset, securityDir.size);
  if (entries.length === 0) {
    record("authenticode.pkcs7-parseable", false, "证书表里没有 PKCS_SIGNED_DATA 条目");
    return { ...base, status: "invalid" };
  }
  let sig;
  try {
    sig = parseAuthenticodeSignature(entries[0]);
  } catch (error) {
    record("authenticode.pkcs7-parseable", false, String(error?.message ?? error));
    return { ...base, status: "invalid" };
  }
  record("authenticode.pkcs7-parseable", true, `signedData，签名者 ${sig.signers.length} 个，证书 ${sig.certificates.length} 张`);
  const algorithm = DIGEST_BY_OID[sig.digestAlgorithm];
  if (!algorithm) {
    record("authenticode.digest-algorithm", false, `不支持的摘要算法 OID ${sig.digestAlgorithm}`);
    return { ...base, status: "unsupported", checks };
  }
  record("authenticode.digest-algorithm", true, `${algorithm}（${sig.digestAlgorithm}）`);
  const imageDigest = computeImageDigest(buf, { optOffset, dataDirOffset, certOffset }, algorithm);
  const signer = sig.signers[0];
  if (!signer) {
    record("authenticode.signer-present", false, "没有签名者");
    return { ...base, status: "invalid", checks, digestAlgorithm: algorithm };
  }
  let matchCertificate = null;
  let certLookupError = null;
  try {
    matchCertificate = findSignerCertificate(sig.certificates, signer);
  } catch (error) {
    certLookupError = String(error?.message ?? error);
  }
  const imageMatches = imageDigest.equals(sig.declaredDigest);
  record(
    "authenticode.image-digest-matches",
    imageMatches,
    imageMatches ? "映像摘要与签名内声明一致" : "映像摘要与签名内声明不一致（签名后映像被改动）",
  );
  const signerDigest = DIGEST_BY_OID[signer.digestAlgorithm];
  const signed = signer.attributes.messageDigest;
  const binding = Boolean(signed && signerDigest) && signed.equals(createHash(signerDigest).update(sig.spcContent).digest());
  record(
    "authenticode.signed-message-digest-matches",
    binding,
    binding ? "已认证属性 messageDigest = SpcIndirectDataContent 内容摘要（声明摘要受签名保护）" : "已认证属性 messageDigest 与 SpcIndirectDataContent 内容摘要不一致（声明未被签名保护）",
  );
  const typeOk = signer.attributes.contentType === sig.innerContentType;
  record("authenticode.content-type-matches", typeOk, `已认证 contentType=${signer.attributes.contentType}`);
  record(
    "authenticode.signer-cert-embedded",
    Boolean(matchCertificate),
    certLookupError
      ? `证书解析失败：${certLookupError}`
      : matchCertificate
        ? "签名者证书在 PKCS#7 内"
        : "PKCS#7 内找不到与 SignerInfo 匹配的证书",
  );
  let signatureOk = false;
  let signatureDetail = "未验算";
  // 签名算法给的是 rsaEncryption (1.2.840.113549.1.1.1) 时，摘要算法取 SignerInfo.digestAlgorithm
  //（官方 4.0.0 两份签名件都是这种形态）；给的是 sha256WithRSAEncryption 之类时直接取其摘要。
  const signatureAlgorithm =
    SIGNATURE_DIGEST_BY_OID[signer.digestEncryptionAlgorithm] ??
    (signer.digestEncryptionAlgorithm === "1.2.840.113549.1.1.1" ? DIGEST_BY_OID[signer.digestAlgorithm] : undefined);
  if (!signer.signedAttributes) {
    signatureDetail = "没有已认证属性（Authenticode 要求必须有）";
  } else if (!signatureAlgorithm) {
    signatureDetail = `不支持的签名算法 OID ${signer.digestEncryptionAlgorithm}`;
  } else if (matchCertificate) {
    try {
      signatureOk = verify(
        signatureAlgorithm,
        signer.signedAttributes,
        matchCertificate.cert.publicKey,
        signer.encryptedDigest,
      );
      signatureDetail = signatureOk ? "签名值对已认证属性验算成立" : "签名值验算失败";
    } catch (error) {
      signatureDetail = `验算抛错：${String(error?.message ?? error)}`;
    }
  }
  record("authenticode.signature-verifies", signatureOk, signatureDetail);
  const valid = checks.every((c) => c.pass);
  return {
    status: valid ? "valid" : "invalid",
    checks,
    digestAlgorithm: algorithm,
    imageDigest,
    declaredDigest: sig.declaredDigest,
    signer: matchCertificate
      ? {
          subject: matchCertificate.cert.subject,
          issuer: matchCertificate.cert.issuer,
          validFrom: matchCertificate.cert.validFrom,
          validTo: matchCertificate.cert.validTo,
          serialNumber: matchCertificate.cert.serialNumber,
          ca: matchCertificate.cert.ca,
        }
      : null,
    notChecked: base.notChecked,
  };
}
