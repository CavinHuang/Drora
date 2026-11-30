/**
 * PiP session 事件（Helper wire 面）：createPipSessionClient().send() 的入参类型。
 *
 * 还原自官方 0.6.5 bundle：upstream/zcode-cua-0.6.5.index.js:44688-44726 的
 * pipSessionEventSchema——discriminatedUnion("kind") 四成员、全部 .strict()：
 *   focus-changed   { revision, sourceWindowId, sessionId(nullable) }，无 sequenceNumber/eventId
 *   turn-started    { sessionId, turnId, sequenceNumber, eventId }
 *   turn-ended      { sessionId, turnId, sequenceNumber, eventId, outcome }
 *   session-closed  { sessionId, sequenceNumber, eventId }，无 turnId
 * 运行时镜像见 src/broker/server/windows-helper-host.ts 的 Wh schema（send() 逐字段
 * Wh.parse），类型上多出的 kind 或可缺的必填字段都会在运行时被 Wh.parse 拒绝，
 * 因此此处字段集必须与官方 schema 逐字段一致。
 *
 * 桌面 sideband 事件联合（turn-started/turn-completed/turn-failed/tool-scheduled/
 * tool-started/session-closed 六 kind、基座 eventId+sequenceNumber+sessionId+
 * timestamp 必填、tool-scheduled 带 toolName+computerUse、无 turn-ended/focus-changed，
 * 官方 zcode.cjs 字节偏移 868140 区）不属本类型，由 @drora/shared 的
 * DroraComputerUseOperationEvent（drora-protocol）单独承载。
 */
export type PipSessionEvent =
  | {
      kind: "focus-changed";
      revision: number;
      sourceWindowId: string;
      sessionId: string | null;
    }
  | {
      kind: "turn-started";
      sessionId: string;
      turnId: string;
      sequenceNumber: number;
      eventId: string;
    }
  | {
      kind: "turn-ended";
      sessionId: string;
      turnId: string;
      sequenceNumber: number;
      eventId: string;
      outcome: "completed" | "failed";
    }
  | {
      kind: "session-closed";
      sessionId: string;
      sequenceNumber: number;
      eventId: string;
    };
