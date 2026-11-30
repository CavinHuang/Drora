import { describe, expect, it } from "vitest";
import type { Attributes } from "@opentelemetry/api";
import { recordRequestObservation } from "../src/request-security-edition/index.js";
import type { RequestObservationTarget } from "../src/request-observation-target.js";

// 客户端签名的观测怎么写进 model attempt（specs/request-security-edition.md §8.4、§8.6，分歧台账 92）。
// 签名结果写成属性，握手失败、验签被拒、进入 BYPASS 写成事件；取值先过 telemetry 的清洗函数。

function createWriter() {
  const attributes: Record<string, unknown> = {};
  const events: Array<{ name: string; attributes: Attributes | undefined }> = [];
  const writer: RequestObservationTarget = {
    setAttribute: (name, value) => {
      attributes[name] = value;
    },
    addEvent: (name, attributes) => {
      events.push({ name, attributes });
    },
  };
  return { writer, attributes, events };
}

const SIGNING = "drora.model_attempt.client_signing";

describe("recordRequestObservation", () => {
  it("签名结果写成属性：signed／unsigned（带原因）／failed（带错误类别），原因与类别按枚举清洗", () => {
    const signed = createWriter();
    recordRequestObservation(signed.writer, { kind: "signed_sent", signedAttempt: 1 });
    expect(signed.attributes).toEqual({ [SIGNING]: "signed" });
    expect(signed.events).toEqual([]);

    const unsigned = createWriter();
    recordRequestObservation(unsigned.writer, { kind: "unsigned_sent", reason: " Access_Mode " });
    expect(unsigned.attributes).toEqual({
      [SIGNING]: "unsigned",
      [`${SIGNING}_unsigned_reason`]: "access_mode",
    });
    expect(unsigned.events).toEqual([]);

    // 形态不合法的原因不进属性。
    const invalidReason = createWriter();
    recordRequestObservation(invalidReason.writer, { kind: "unsigned_sent", reason: "bad reason!" });
    expect(invalidReason.attributes[`${SIGNING}_unsigned_reason`]).toBeUndefined();

    const failed = createWriter();
    recordRequestObservation(failed.writer, { kind: "request_failed_closed", errorKind: "Invalid-Config" });
    expect(failed.attributes).toEqual({
      [SIGNING]: "failed",
      [`${SIGNING}_error_kind`]: "invalid-config",
    });
  });

  it("握手失败、验签被拒、进入 BYPASS 写成事件；业务码与状态码只认整数，原因只认标识符形态", () => {
    const writer = createWriter();
    recordRequestObservation(writer.writer, {
      kind: "handshake_failed",
      businessCode: 403,
      errorKind: "handshake-business",
      httpStatus: 500,
      reason: "HANDSHAKE_DENIED",
    });
    expect(writer.events).toEqual([
      {
        name: "client_signing_handshake_failed",
        attributes: {
          business_code: 403,
          error_kind: "handshake-business",
          http_status: 500,
          reason: "HANDSHAKE_DENIED",
        },
      },
    ]);
    expect(writer.attributes).toEqual({});

    const dropped = createWriter();
    recordRequestObservation(dropped.writer, {
      kind: "handshake_failed",
      businessCode: 1.5,
      httpStatus: "500",
      reason: "not an identifier!",
    });
    expect(dropped.events[0]?.attributes).toEqual({
      business_code: undefined,
      error_kind: undefined,
      http_status: undefined,
      reason: undefined,
    });

    const rejected = createWriter();
    recordRequestObservation(rejected.writer, { kind: "verify_rejected", reason: "VERIFY_SIGNATURE_INVALID", signedAttempt: 2 });
    expect(rejected.events).toEqual([
      {
        name: "client_signing_verify_rejected",
        attributes: { reason: "VERIFY_SIGNATURE_INVALID", signed_attempt: 2 },
      },
    ]);

    const bypass = createWriter();
    recordRequestObservation(bypass.writer, { kind: "bypass_entered" });
    expect(bypass.events).toEqual([{ name: "client_signing_bypass_entered", attributes: undefined }]);
  });

  it("未知 kind 不写任何东西", () => {
    const writer = createWriter();
    recordRequestObservation(writer.writer, { kind: "something_else" });
    expect(writer.attributes).toEqual({});
    expect(writer.events).toEqual([]);
  });
});
