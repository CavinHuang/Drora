import { z } from "zod";
import { browserBackendDescriptorSchema } from "./backend.js";
import { browserCommandSchema } from "./commands.js";
import { browserCommandResultSchema } from "./result.js";

// 官方对齐修复：env 键值恢复官方 ZCODE_ 名（2026-11-19，P3-2）。
// 证据：官方插件包 node-repl-host 0.7.0 dist/mcp/server.js 字节偏移 4830220
// `var NODE_REPL_BROWSER_BROKER_SOCKET_ENV = "ZCODE_NODE_REPL_BROWSER_BROKER_SOCKET";`
// 及 4830303 `var NODE_REPL_BROWSER_BROKER_TOKEN_ENV = "ZCODE_NODE_REPL_BROWSER_BROKER_TOKEN";`
// （源路径注释同为 src/browser-use/nodeReplBroker.ts；0.6.0 :5025642/:5025725、
// 0.6.1 :5575862/:5575945 同值）。消费方（bootstrap/node-repl-browser-broker.ts:82-83 注入、
// node-repl-host server.ts:353-366 读取并清除）全部经本常量引用，改值即全链生效；
// 市场上游 node-repl-host 插件（0.7.0 :4879093/:4879347）同读 ZCODE_ 名，恢复后可互操作。
// 属官方契约键面，非改名规则豁免项，登记 specs/drora-divergence-ledger.md 台账 53。
export const NODE_REPL_BROWSER_BROKER_SOCKET_ENV = "ZCODE_NODE_REPL_BROWSER_BROKER_SOCKET";
export const NODE_REPL_BROWSER_BROKER_TOKEN_ENV = "ZCODE_NODE_REPL_BROWSER_BROKER_TOKEN";

const requestBase = z.object({
  id: z.string().uuid(),
  runtimeScope: z.enum(["main", "subagent"]),
  token: z.string().min(32),
  sessionId: z.string().trim().min(1),
  turnId: z.string().trim().min(1).optional(),
  trace: z
    .object({
      traceId: z.string().trim().min(1),
      spanId: z.string().trim().min(1).optional(),
      parentSpanId: z.string().trim().min(1).optional(),
    })
    .strict()
    .optional(),
});

export const nodeReplBrowserBrokerRequestSchema = z.discriminatedUnion("op", [
  requestBase.extend({ op: z.literal("list") }).strict(),
  requestBase
    .extend({
      op: z.literal("execute"),
      browserId: z.string().trim().min(1),
      browserGeneration: z.number().int().nonnegative(),
      command: browserCommandSchema,
    })
    .strict(),
]);
export type NodeReplBrowserBrokerRequest = z.infer<typeof nodeReplBrowserBrokerRequestSchema>;

export const nodeReplBrowserBrokerResponseSchema = z.discriminatedUnion("ok", [
  z
    .object({
      id: z.string().uuid(),
      ok: z.literal(true),
      browsers: z.array(browserBackendDescriptorSchema).optional(),
      result: browserCommandResultSchema.optional(),
    })
    .strict(),
  z
    .object({
      id: z.string().uuid(),
      ok: z.literal(false),
      error: z.string().min(1),
    })
    .strict(),
]);
export type NodeReplBrowserBrokerResponse = z.infer<typeof nodeReplBrowserBrokerResponseSchema>;
