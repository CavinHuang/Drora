// L2：Highspeed 模型被强制入队时保留对话引用——本仓有意分歧的回归。
// 官方自 v3.15.1 起在「加速卡 + guide 回退入队」这条路径上不写 conversationQuotes（排队条目会丢
// 证据引文链）；本仓保留（提交 398785a4f 引入），登记见分歧台账 76 R17 与
// specs/obsidian-vault-phase2-true-extraction.md §12.1。fake 风格与 v4-native-queue.test.ts 一致。
import { describe, expect, it, vi } from "vitest";
import { SessionEventType } from "@drora/contracts";
import type { CommandEnvelope, QueueItem } from "@drora/shared/drora-protocol-v4";
import { V4CommandExecutor } from "../src/drora-protocol-v4/commands/executor.js";
import type {
  V4CommandCoreHost,
  V4SessionRecordView,
} from "../src/drora-protocol-v4/commands/types.js";

function makeApp(overrides: Record<string, unknown> = {}) {
  const runtimeOverrides = (overrides.runtime ?? {}) as Record<string, unknown>;
  const appOverrides = { ...overrides };
  delete appOverrides.runtime;
  let foregroundPromotionLeaseId: string | undefined;
  return {
    sessionId: "s1",
    sendInput: vi.fn().mockImplementation(async (_input, options) => {
      options?.onTurnStartedObserved?.({
        id: "event-queue-turn-started",
        type: SessionEventType.TurnStarted,
        payload: { messageId: "msg-event-queue-turn-started" },
      });
      return {
        completion: Promise.resolve({}),
        kind: "started_turn",
        turnId: "turn-1",
      };
    }),
    submitPrompt: vi.fn().mockResolvedValue({}),
    steerTurn: vi.fn().mockResolvedValue({}),
    readTarget: vi.fn().mockResolvedValue(null),
    getMode: vi.fn().mockReturnValue("plan"),
    setTarget: vi.fn().mockImplementation(async (input: { objective: string }) => ({
      targetID: "g1",
      objective: input.objective,
      status: "active",
    })),
    continueActiveTarget: vi.fn().mockResolvedValue(null),
    updateTargetStatus: vi.fn().mockResolvedValue(null),
    reserveQueueItem: vi.fn().mockResolvedValue(true),
    markQueueItemPromoting: vi.fn().mockResolvedValue(true),
    releaseQueueItemReservation: vi.fn().mockResolvedValue(true),
    removeQueueItem: vi.fn().mockResolvedValue(true),
    editQueueItem: vi.fn().mockResolvedValue("edited"),
    lockQueueItemEdit: vi.fn().mockResolvedValue("locked"),
    releaseQueueItemEdit: vi.fn().mockResolvedValue(true),
    reorderQueueItem: vi.fn().mockResolvedValue(true),
    setQueueAutoDrain: vi.fn().mockResolvedValue(undefined),
    setFollowupMode: vi.fn().mockResolvedValue(undefined),
    runtime: {
      acquireForegroundPromotionLease: vi.fn().mockImplementation(({ leaseId }) => {
        if (foregroundPromotionLeaseId && foregroundPromotionLeaseId !== leaseId) {
          return { kind: "conflict", leaseId: foregroundPromotionLeaseId };
        }
        foregroundPromotionLeaseId = leaseId;
        return { kind: "acquired", leaseId };
      }),
      getActiveForegroundExecutionId: vi.fn(() => undefined),
      releaseForegroundPromotionLease: vi.fn().mockImplementation((leaseId) => {
        if (foregroundPromotionLeaseId !== leaseId) return false;
        foregroundPromotionLeaseId = undefined;
        return true;
      }),
      stopActiveForegroundExecution: vi.fn().mockReturnValue({ kind: "idle" }),
      ...runtimeOverrides,
    },
    ...appOverrides,
  };
}

/**
 * 加速轮的协议原形：Selection 指向隐藏的加速卡内建 Provider（端点/能力来自 Provider Config），
 * 只有卡 JWT 与卡 ID 作为本次执行的动态鉴权随 modelExecution 下发。
 */
const ORDINARY_MODEL_SELECTION = {
  providerId: "builtin:bigmodel-coding-plan",
  modelId: "GLM-5.3",
};

const HIGHSPEED_MODEL_SELECTION = {
  providerId: "account:bigmodel-highspeed-card",
  modelId: "GLM-5.3",
};

const HIGHSPEED_MODEL_EXECUTION = {
  selectionScope: "execution" as const,
  requestAuth: {
    apiKey: "card-1-jwt",
    headers: { Authorization: "Bearer card-1-jwt", "X-Highspeed-Card-ID": "card-1" },
  },
  selectionFallback: {
    providerId: "account:bigmodel-highspeed-card",
    target: ORDINARY_MODEL_SELECTION,
    rules: [
      { reason: "highspeed_card_expired" as const, providerErrorCode: "3402" },
      { reason: "highspeed_request_failed" as const },
    ],
  },
};

const HIGHSPEED_QUEUED_EXECUTION = {
  modelSelection: HIGHSPEED_MODEL_SELECTION,
  modelExecution: HIGHSPEED_MODEL_EXECUTION,
};

function queueItem(overrides: Partial<QueueItem> = {}): QueueItem {
  return {
    sourceCommandId: "source-command-q1",
    queueItemId: "q-1",
    clientId: "mobile-client",
    kind: "sendText",
    text: "排队原文",
    modelSelection: {
      providerId: "provider-at-submit",
      modelId: "model-at-submit",
      options: { reasoningLevel: "high" },
    },
    mode: "plan",
    attachments: [{ ref: "/tmp/note.txt", fileName: "note.txt", mime: "text/plain", bytes: 9 }],
    delivery: { requested: "queue", admitted: "queue" },
    order: { admissionSeq: 7, queuePosition: 0 },
    steer: { state: "notRequested" },
    dispatch: { state: "queued" },
    admittedAt: 1234,
    ...overrides,
  };
}

function makeRecord(
  overrides: Partial<V4SessionRecordView> & { app?: ReturnType<typeof makeApp> } = {},
): V4SessionRecordView {
  return {
    app: (overrides.app ?? makeApp()) as unknown as V4SessionRecordView["app"],
    workspace: { workspacePath: "/w" },
    persistence: "immediate",
    ...overrides,
  } as V4SessionRecordView;
}

function makeHost(
  record: V4SessionRecordView,
  hostOverrides: Partial<V4CommandCoreHost> = {},
): V4CommandCoreHost & { legacyMutations: string[] } {
  const legacyMutations: string[] = [];
  return {
    getRecord: (id) => (id === "s1" ? record : undefined),
    afterLegacyStateMutation: async (_r, reason) => {
      legacyMutations.push(reason);
    },
    waitForProjectionEventCommit: async () => {},
    // 默认查得到完整权威 intent（sendQueuedNow 正路径）；各用例按需覆盖。
    getQueueItem: vi.fn().mockReturnValue(queueItem()),
    ...hostOverrides,
    legacyMutations,
  };
}

function envelope(type: string, payload: unknown): CommandEnvelope {
  return {
    type,
    payload,
    sessionId: "s1",
    commandId: "cmd-q1",
    baseRevision: 0,
  } as unknown as CommandEnvelope;
}

describe("Highspeed 强制入队保留对话引用（本仓有意分歧，台账 76 R17）", () => {
  it("guide 回退入队时 intent 带上 conversationQuotes 与官方回退原因码，加速材料不进准入", async () => {
    const app = makeApp({
      sendInput: vi.fn().mockResolvedValue({
        kind: "queued",
        pendingInputId: "pending-highspeed-quotes",
        queueLength: 1,
        turnId: "turn-1",
      }),
    });
    const record = makeRecord({ app });
    const host = makeHost(record, { getInputRoutingMode: () => "guide" });
    const conversationQuotes = [{ text: "original", senderName: "Ryan Bot", senderId: "app-bot" }];

    await new V4CommandExecutor(host).execute(
      envelope("sendText", {
        text: "引用回复",
        modelSelection: HIGHSPEED_MODEL_SELECTION,
        modelExecution: HIGHSPEED_MODEL_EXECUTION,
        conversationQuotes,
        mode: "build",
        planEnabled: false,
      }),
    );

    expect(app.sendInput).toHaveBeenCalledWith(
      { text: "引用回复" },
      expect.objectContaining({
        requireQueue: true,
        intent: expect.objectContaining({
          conversationQuotes,
          // 与官方同款：guide 回退入队的原因码必须是官方的 highspeed.requiresQueue。
          fallbackReasonCode: "highspeed.requiresQueue",
          requestedDelivery: "guide",
          admittedDelivery: "queue",
        }),
      }),
    );
    // 加速 Selection 与凭据只驻留 CLI 内存的暂存 bundle，不随排队 intent 进准入。
    const sendOptions = app.sendInput.mock.calls[0]?.[1];
    expect(sendOptions?.intent?.highspeed).toBeUndefined();
  });

  it("对照：普通模型走同一条 guide 入队路径时不带回退原因码", async () => {
    const app = makeApp({
      sendInput: vi.fn().mockResolvedValue({
        kind: "queued",
        pendingInputId: "pending-ordinary-quotes",
        queueLength: 1,
        turnId: "turn-1",
      }),
    });
    const record = makeRecord({ app });
    const host = makeHost(record, { getInputRoutingMode: () => "guide" });

    await new V4CommandExecutor(host).execute(
      envelope("sendText", {
        text: "引用回复",
        modelSelection: ORDINARY_MODEL_SELECTION,
        conversationQuotes: [{ text: "original", senderName: "Ryan Bot", senderId: "app-bot" }],
        mode: "build",
        planEnabled: false,
      }),
    );

    const sendOptions = app.sendInput.mock.calls[0]?.[1];
    expect(sendOptions?.intent).toEqual(
      expect.objectContaining({
        conversationQuotes: [{ text: "original", senderName: "Ryan Bot", senderId: "app-bot" }],
      }),
    );
    expect(sendOptions?.intent?.fallbackReasonCode).toBeUndefined();
  });
});
