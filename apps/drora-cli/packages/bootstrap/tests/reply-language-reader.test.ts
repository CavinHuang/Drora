import { expect, it, vi } from "vitest";
// 大型工厂模块在准备阶段加载，避免转换开销占用端口行为用例的超时预算。
import { createWorkspaceDroraApp } from "../src/drora-protocol/workspace-model-runtime.js";
import {
  ProtocolRequestError,
  type DroraProtocolAgentServerContext,
} from "../src/drora-protocol/server-types.js";
import type { DroraAppOptions } from "../src/app/types.js";
import { DRORA_REPLY_LANGUAGE_REQUEST_TIMEOUT_MS, droraProtocolMethods } from "@drora/shared";

const workspace = {
  workspacePath: "/work",
  workspaceIdentity: "local:/work",
  workspaceKey: "local:/work",
};
const input = { sessionId: "session", traceContext: { traceId: "test-trace" } };

async function readerWith(requestClient: ReturnType<typeof vi.fn>) {
  const createDroraApp = vi.fn(async (_options: Omit<DroraAppOptions, "providerRegistry">) => ({}));
  await createWorkspaceDroraApp(
    {
      deps: { createDroraApp },
      requestClient,
      notify: vi.fn(),
    } as unknown as DroraProtocolAgentServerContext,
    workspace,
    {},
  );
  return createDroraApp.mock.calls[0]![0].readReplyLanguage!;
}

it("reads the Host reply language with a dedicated bounded request", async () => {
  const requestClient = vi.fn(async () => ({ language: "Português (Brasil)" }));
  const read = await readerWith(requestClient);
  const controller = new AbortController();
  await expect(read({ ...input, signal: controller.signal })).resolves.toBe("Português (Brasil)");
  expect(requestClient).toHaveBeenCalledWith(
    droraProtocolMethods.sessionReadReplyLanguage,
    { sessionId: "session" },
    expect.anything(),
    expect.objectContaining({
      signal: controller.signal,
      timeoutMs: DRORA_REPLY_LANGUAGE_REQUEST_TIMEOUT_MS,
    }),
  );
});

it("passes an unset reply language through as null", async () => {
  const read = await readerWith(vi.fn(async () => ({ language: null })));
  await expect(read(input)).resolves.toBeNull();
});

it("leaves request failures to the runtime, which skips the announcement", async () => {
  const failure = new ProtocolRequestError(-32601, "Method not found");
  const read = await readerWith(
    vi.fn(async () => {
      throw failure;
    }),
  );
  await expect(read(input)).rejects.toBe(failure);
});
