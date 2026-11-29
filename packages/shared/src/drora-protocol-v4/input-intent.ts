import { genUiModelContextSchema } from "../gen-ui/contract.js";
import { conversationQuotesSchema } from "../conversationSelection.js";
import { botGroupInputSourceSchema } from "../bots.js";
// CLI admission 后的自包含输入事实。
// queue / guide / runtime / transcript 只能携带同一个 intent，不允许各层重建字段。
import { z } from "zod";
import { timestampSchema } from "./core.js";
import { attachmentRefSchema } from "./attachment-ref.js";
import { highspeedMessageMetaSchema } from "../highspeed.js";
import { modelSelectionSchema } from "../model-selection.js";
import { submissionModeSchema } from "./submission.js";
import { sharedContextRefSchema } from "./shared-context-ref.js";
import { VOICE_INPUT_SOURCE_KIND } from "../contracts/voice.js";

/**
 * 输入的结构化来源：插件、交互视图、会话或扩展代发时带上，落库后由卡片显示来源。
 * 缺省即用户亲自输入；会话与扩展来源由 Host 注入，不从正文推断，模型与工具不能设置。
 * 契约：apps/drora-cli/docs/design/v2/conversation-input-source.md。
 */
const pluginUiInputSourceSchema = z
  .object({
    kind: z.literal("pluginUi"),
    pluginId: z.string().min(1),
    toolCallId: z.string().min(1),
  })
  .strict();
/**
 * 扩展经 ctx.sessions.* 代发（docs/plugins/extension-host.md §17.8）。只由 Window Host 的扩展网关注入；
 * 旧 CLI 不认识它（sendText 整条拒绝、createSession.firstInput 静默剥掉），所以 Host 发送前必须确认
 * runtime/capabilities.extensionInputSource。pluginId 是扩展进程自报，只用于展示与归因。
 */
const extensionInputSourceSchema = z
  .object({
    kind: z.literal("extension"),
    pluginId: z.string().min(1),
  })
  .strict();
/**
 * 语音输入来源（specs/voice-agent-integration.md §2.2，additive）。kind 字面量引用
 * contracts/voice.ts 单一出处。`.strict()` 偏斜方向冻结为 CLI→renderer：旧 CLI 收到
 * `kind:"voice"` 会整条拒收 sendText，落地顺序必须 CLI 先行；灰度期内听写照常以纯文本
 * 发送（`conversationInputIntentSchema.source` 本就 optional），功能不受影响。
 * 不引入运行时探测/降级重发分支——桌面同仓同发 CLI，顺序门禁（PR 依赖声明）足够。
 */
export const voiceInputSourceSchema = z
  .object({
    kind: z.literal(VOICE_INPUT_SOURCE_KIND),
    /** BCP-47；听写发生时的 locale 快照（诊断面，不参与路由）。 */
    lang: z.string().min(1).max(35).optional(),
    /** 引擎标识；新增引擎 = additive 追加枚举成员，同样遵守 CLI 先行。
     *  §11 收编（2026-11-15）：official = 官方服务端 ASR 桥接（renderer 现零生产方，
     *  附录 C CLI-first 门禁维持，纯 schema 真值化）。 */
    engine: z.enum(["webSpeech", "remote", "official"]).optional(),
  })
  .strict();
export const conversationInputSourceSchema = z.discriminatedUnion("kind", [
  pluginUiInputSourceSchema,
  z
    .object({
      kind: z.literal("session"),
      sessionId: z.string().min(1),
      /**
       * 只读字段，仅服务改动前已持久化的数据（规格 0.13）。新数据不再写入它。
       *
       * 它曾是发送那一刻发起方的标题快照，而会话标题分三档（default / generated / custom）：
       * 跨会话发送多半发生在发起方第一轮进行中，此时还是 default 档——「标题」就是首条提示词
       * 原文。生成标题随后落定，快照却不回写，于是气泡永远显示一整段提示词。身份是 sessionId，
       * 标题是会变的派生展示字段，不该进持久化载荷。
       */
      title: z.string().optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("genUi"),
      path: z.string().min(1).max(4096),
      title: z.string().max(250).optional(),
    })
    .strict(),
  extensionInputSourceSchema,
  voiceInputSourceSchema,
]);
export type ConversationInputSource = z.infer<typeof conversationInputSourceSchema>;

export const conversationInputDeliverySchema = z
  .object({
    requested: z.enum(["auto", "startNow", "queue", "guide"]),
    admitted: z.enum(["startNow", "queue", "guide"]),
    fallbackReasonCode: z.string().optional(),
  })
  .strict();

export const conversationInputOrderSchema = z
  .object({
    admissionSeq: z.number().int().nonnegative(),
    queuePosition: z.number().int().nonnegative().optional(),
  })
  .strict();

export const conversationInputSteerSchema = z
  .object({
    state: z.enum(["notRequested", "submitting", "steering", "guided", "fellBack"]),
    reasonCode: z.string().optional(),
  })
  .strict();

export const conversationInputDispatchSchema = z
  .object({
    state: z.enum(["admitted", "queued", "reserved", "promoting", "drained"]),
    reservationId: z.string().optional(),
  })
  .strict();

export const conversationInputIntentSchema = z
  .object({
    inputOrigin: z.enum(["desktop", "mobile"]).optional(),
    botGroupSource: botGroupInputSourceSchema.optional(),
    conversationQuotes: conversationQuotesSchema.optional(),
    sourceCommandId: z.string().min(1),
    queueItemId: z.string().min(1),
    clientId: z.string().min(1),
    // compact 是可排队的维护意图；消费时走 compact lifecycle，不投影为 user row。
    kind: z.enum(["sendText", "sendGoalCommand", "compact"]),
    text: z.string(),
    attachments: z.array(attachmentRefSchema).default([]),
    // optional 只服务旧 snapshot hydration；新 admission 必须填入完整 Submission。
    modelSelection: modelSelectionSchema.optional(),
    mode: submissionModeSchema.optional(),
    planEnabled: z.boolean().optional(),
    genUiContext: genUiModelContextSchema.optional(),
    sharedContextRefs: z.array(sharedContextRefSchema).max(1).optional(),
    delivery: conversationInputDeliverySchema,
    order: conversationInputOrderSchema,
    steer: conversationInputSteerSchema,
    dispatch: conversationInputDispatchSchema,
    admittedAt: timestampSchema,
    highspeed: highspeedMessageMetaSchema.optional(),
    provenance: z
      .object({
        sourceCommandId: z.string().min(1),
        queueItemId: z.string().min(1).optional(),
        clientId: z.string().min(1).optional(),
      })
      .strict()
      .optional(),
    source: conversationInputSourceSchema.optional(),
  })
  .strict();

export type ConversationInputIntent = z.infer<typeof conversationInputIntentSchema>;
