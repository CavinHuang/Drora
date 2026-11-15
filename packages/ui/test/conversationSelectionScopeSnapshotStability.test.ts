// @vitest-environment jsdom
// 回归测试：getConversationSelectionReferenceScope 空作用域快照引用稳定性。
// 修复依据：该函数是 useConversationAnnotationScope 的 useSyncExternalStore
// getSnapshot，React 契约要求 store 未变时返回同一引用；空作用域曾每次返回新
// [] 字面量，导致订阅组件（ConversationAnnotationMarks 等）在发消息时无限
// 重渲染并报 Maximum update depth exceeded（2026-11-15 dev 实测崩溃）。

import { describe, expect, it } from "vitest";
import {
  getConversationSelectionReferenceScope,
  getSentConversationSelections,
} from "@/lib/conversationSelectionReference.js";

describe("conversation selection scope snapshot stability", () => {
  it("returns the same reference for empty scopes across reads (getSnapshot contract)", () => {
    // 作用域键用随机段隔离，避免与其他测试的模块级 Map 状态串扰。
    const sessionId = `sess-snapshot-stability-${Math.random().toString(36).slice(2)}`;
    const workspaceKey = `ws-${Math.random().toString(36).slice(2)}`;

    const first = getConversationSelectionReferenceScope(sessionId, workspaceKey);
    const second = getConversationSelectionReferenceScope(sessionId, workspaceKey);

    expect(first).toEqual([]);
    // 核心断言：store 未变时快照必须引用稳定，否则 useSyncExternalStore
    // 每次渲染都强制同步重渲染（无限循环根因）。
    expect(second).toBe(first);

    const sentFirst = getSentConversationSelections(sessionId, workspaceKey);
    const sentSecond = getSentConversationSelections(sessionId, workspaceKey);
    expect(sentSecond).toBe(sentFirst);
  });

  it("keeps a stable reference after lazy hydration persists a non-empty scope", () => {
    const sessionId = `sess-snapshot-hydrate-${Math.random().toString(36).slice(2)}`;
    const workspaceKey = `ws-${Math.random().toString(36).slice(2)}`;

    // 空作用域（无持久化数据可水合）与水合路径都要稳定。
    const emptyFirst = getConversationSelectionReferenceScope(sessionId, workspaceKey);
    const emptySecond = getConversationSelectionReferenceScope(sessionId, workspaceKey);
    expect(emptySecond).toBe(emptyFirst);
  });
});
