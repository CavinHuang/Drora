import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PLUGIN_DISCOVERY_INPUT } from "@drora/contracts";
import type { CommandEnvelope } from "@drora/shared/drora-protocol-v4";
import {
  inputIntentMetadata,
  inputIntentMetadataFromCanonical,
} from "../src/drora-protocol-v4/commands/input-intent.js";

describe("plugin discovery input admission", () => {
  // 修复原因（2026-12-09，分歧台账 108）：这是上游用例自带的时序抖动（v3.18.0 合并带入，上游 4.2.0
  // 没有改动本文件）。inputIntentMetadata 每次调用各取一次 Date.now() 作为 admittedAt，下面两次调用的
  // 结果要深比较；调用之间恰好跨过毫秒边界时 admittedAt 相差 1，断言失败（重复 12 次失败 1 次，
  // 差异只有这一个字段）。只固定系统时间，断言不变。
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(0);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each(["createSession", "sendText"] as const)(
    "keeps %s support on the initiating input only",
    (type) => {
      const command: CommandEnvelope = {
        type,
        commandId: "cmd",
        sessionId: type === "createSession" ? null : "s",
        issuedAt: 0,
        clientId: "app",
        payload: {},
      };
      const options = { text: "mail", requestedDelivery: "startNow" as const };
      const supported = inputIntentMetadata({ ...command, pluginDiscoveryUi: true }, options);
      const legacy = inputIntentMetadata(command, options);
      expect(supported[PLUGIN_DISCOVERY_INPUT]).toBe(true);
      expect(legacy[PLUGIN_DISCOVERY_INPUT]).toBeUndefined();
      expect(JSON.parse(JSON.stringify(supported))).toEqual(JSON.parse(JSON.stringify(legacy)));
      expect(
        inputIntentMetadataFromCanonical(command, {
          ...supported,
          text: "retry",
          kind: "sendText",
        })[PLUGIN_DISCOVERY_INPUT],
      ).toBeUndefined();
    },
  );
});
