import { describe, expect, it } from "vitest";
import { validateCapabilityBaseUrl } from "./capabilityBaseUrl.js";

/**
 * 能力条目 baseUrl 校验守护：https 强制 + localhost/127.0.0.1/[::1]/*.localhost 明文例外
 * （自托管 OpenAI 兼容网关场景）；空串 ok（「未配置」语义归调用方的非空判定）。
 */
describe("validateCapabilityBaseUrl", () => {
  it("accepts https URLs", () => {
    expect(validateCapabilityBaseUrl("https://api.siliconflow.cn/v1").ok).toBe(true);
    expect(validateCapabilityBaseUrl("https://localhost/v1").ok).toBe(true);
  });

  it("allows plain http only for loopback hosts (自托管网关明文例外)", () => {
    expect(validateCapabilityBaseUrl("http://localhost:8080/v1").ok).toBe(true);
    expect(validateCapabilityBaseUrl("http://127.0.0.1:9800").ok).toBe(true);
    expect(validateCapabilityBaseUrl("http://[::1]:9800").ok).toBe(true);
    expect(validateCapabilityBaseUrl("http://my-gateway.localhost/v1").ok).toBe(true);
  });

  it("rejects plain http for non-loopback hosts (明文远程 → insecure-remote)", () => {
    const result = validateCapabilityBaseUrl("http://api.example.com/v1");
    expect(result).toEqual({ ok: false, reason: "insecure-remote" });
  });

  it("rejects unparseable values (unparseable)", () => {
    expect(validateCapabilityBaseUrl("api.example.com/v1")).toEqual({
      ok: false,
      reason: "unparseable",
    });
    expect(validateCapabilityBaseUrl("not a url")).toEqual({ ok: false, reason: "unparseable" });
  });

  it("treats empty/blank as ok (档未配置语义由三元非空判定负责)", () => {
    expect(validateCapabilityBaseUrl("").ok).toBe(true);
    expect(validateCapabilityBaseUrl("   ").ok).toBe(true);
    expect(validateCapabilityBaseUrl(null).ok).toBe(true);
  });
});
