/**
 * 模型能力条目的 baseUrlOverride 校验（实现审查 S1「baseUrl 无 https 强制」）。
 *
 * https 强制；localhost/127.0.0.1/[::1]/ *.localhost 明文例外（自托管 OpenAI 兼容网关
 * 场景）。空串返回 ok（条目「未配置」语义由调用方的非空判定负责，此处只校验形态）。
 * UI 层对将保存的明文非本机地址阻止写入并渲染行内警告（明文外发是静默风险）。
 * 原属语音接入（voiceVendorBaseUrl.ts），随分歧台账 83 撤销语音后迁到本模块，
 * 图像生成条目表单仍在用。
 */

export interface CapabilityBaseUrlValidation {
  ok: boolean;
  /** ok=false 时的拒绝原因（UI 警告 i18n 键选择用）。 */
  reason?: "insecure-remote" | "unparseable";
}

function isLoopishHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/gu, "").toLowerCase();
  return (
    host === "localhost" || host === "127.0.0.1" || host === "::1" || host.endsWith(".localhost")
  );
}

export function validateCapabilityBaseUrl(
  baseUrl: string | null | undefined,
): CapabilityBaseUrlValidation {
  const trimmed = baseUrl?.trim() ?? "";
  if (trimmed.length === 0) {
    return { ok: true };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: "unparseable" };
  }
  if (parsed.protocol === "https:") {
    return { ok: true };
  }
  if (parsed.protocol === "http:" && isLoopishHost(parsed.hostname)) {
    return { ok: true };
  }
  return { ok: false, reason: "insecure-remote" };
}
