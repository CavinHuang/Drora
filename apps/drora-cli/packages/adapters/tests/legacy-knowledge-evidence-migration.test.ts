import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createSessionId } from "@drora/contracts";
import { conversationInputIntentSchema } from "@drora/shared/drora-protocol-v4";
import { SQLITE_MIGRATIONS } from "../src/storage/session-store/migrations.js";

// 分歧台账 80：旧 VaultView 的知识引用兼容面撤销后，输入意图 schema 不再认 evidenceRefs /
// evidenceReceiptId；旧版 Drora 存进会话库的这两个键必须在升级时摘掉，否则带旧键的排队项
// 在严格解析下恢复失败。
const MIGRATION_ID = "9003_strip_legacy_knowledge_evidence";
const APPLIED_ID = "9001_legacy_artifact_uri_scheme";
const TRIGGER_ID = "9002_artifact_uri_scheme_triggers";
const APPLIED_AT = 1_000;
const SESSION_ID = createSessionId("legacy-knowledge-evidence");

function validIntent() {
  return {
    sourceCommandId: "cmd-1",
    queueItemId: "q-1",
    clientId: "client-1",
    kind: "sendText" as const,
    text: "问库",
    delivery: { requested: "queue" as const, admitted: "queue" as const },
    order: { admissionSeq: 1, queuePosition: 1 },
    steer: { state: "notRequested" as const },
    dispatch: { state: "queued" as const },
    admittedAt: 1,
  };
}

describe("旧知识证据键清理迁移（9003_strip_legacy_knowledge_evidence）", () => {
  let root: string;
  let db: DatabaseSync;

  function migration() {
    const found = SQLITE_MIGRATIONS.find((item) => item.id === MIGRATION_ID);
    if (!found) throw new Error("migration not registered");
    return found;
  }

  function applyBefore() {
    for (const item of SQLITE_MIGRATIONS) {
      if (item.id === MIGRATION_ID) continue;
      if (db.prepare("SELECT 1 FROM schema_migration WHERE id=?").get(item.id)) continue;
      db.exec(item.sql);
      db.prepare("INSERT INTO schema_migration VALUES(?,?,?,?)").run(
        item.id,
        createHash("sha256").update(item.sql.trim()).digest("hex"),
        item.appVersion,
        APPLIED_AT,
      );
    }
  }

  function insertMessage(id: string, data: string) {
    db.prepare(
      "INSERT INTO message(id,session_id,time_created,time_updated,data,sequence) VALUES(?,?,?,?,?,?)",
    ).run(id, SESSION_ID, 11, 12, data, 1);
  }

  function stored(table: string, column: string, id: string): string {
    return String(db.prepare(`SELECT ${column} FROM ${table} WHERE id=?`).get(id)?.[column]);
  }

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "drora-legacy-knowledge-evidence-"));
    db = new DatabaseSync(join(root, "session.sqlite"));
    // 用例只关心列里的 JSON，直接插行，不造完整的会话行。
    db.exec("pragma foreign_keys=off");
    db.exec("CREATE TABLE schema_migration(id TEXT PRIMARY KEY, checksum TEXT NOT NULL, app_version TEXT NOT NULL, time_applied INTEGER NOT NULL)");
    applyBefore();
  });

  afterEach(async () => {
    db.close();
    await rm(root, { recursive: true, force: true });
  });

  it("登记在迁移列表末尾，列清单与 9001 相同", () => {
    const ids = SQLITE_MIGRATIONS.map((item) => item.id);
    // 9004（分歧台账 91 的官方市场 id 改写）接在后面；本条只钉 9003 排在 9002 之后。
    expect(ids.at(-2)).toBe(MIGRATION_ID);
    expect(ids.at(-1)).toBe("9004_official_marketplace_id");
    expect(ids.indexOf(MIGRATION_ID)).toBeGreaterThan(ids.indexOf(TRIGGER_ID));
    expect(migration().touchedTables).toEqual(
      SQLITE_MIGRATIONS.find((item) => item.id === APPLIED_ID)?.touchedTables,
    );
  });

  it("消息元数据与排队项里的旧键被摘掉，摘掉后能通过严格 schema 解析", () => {
    const intent = { ...validIntent(), evidenceRefs: [{ receiptId: "evr_A" }] };
    // 迁移前：带旧键的意图过不了严格解析，这就是必须迁移的原因。
    expect(conversationInputIntentSchema.safeParse(intent).success).toBe(false);

    insertMessage(
      "m1",
      JSON.stringify({ id: "m1", metadata: { conversationInputIntent: intent, other: 1 } }),
    );
    db.prepare(
      "INSERT INTO session_input(id,session_id,kind,delivery,payload,admitted_sequence,status,time_created,time_updated) VALUES(?,?,?,?,?,?,?,?,?)",
    ).run(
      "s1",
      SESSION_ID,
      "text",
      "queue",
      JSON.stringify({ input: "问库", intent, evidenceRefs: [{ receiptId: "evr_B" }] }),
      1,
      "admitted",
      11,
      12,
    );

    db.exec(migration().sql);

    const messageData = JSON.parse(stored("message", "data", "m1")) as {
      metadata: { conversationInputIntent: unknown; other: number };
    };
    expect(messageData).toEqual({
      id: "m1",
      metadata: { conversationInputIntent: validIntent(), other: 1 },
    });
    expect(conversationInputIntentSchema.safeParse(messageData.metadata.conversationInputIntent).success).toBe(true);
    const payload = JSON.parse(stored("session_input", "payload", "s1")) as {
      input: string;
      intent: unknown;
    };
    expect(payload).toEqual({ input: "问库", intent: validIntent() });
    expect(conversationInputIntentSchema.safeParse(payload.intent).success).toBe(true);
  });

  it("任意深度的 evidenceReceiptId 也摘掉，同一行多处一次清干净", () => {
    db.prepare(
      "INSERT INTO session_entry(id,session_id,type,time_created,time_updated,data) VALUES(?,?,?,?,?,?)",
    ).run(
      "e1",
      SESSION_ID,
      "snapshot",
      11,
      12,
      JSON.stringify({
        rows: [
          {
            quotes: [
              { path: "a.md", text: "A", evidenceReceiptId: "evr_A" },
              { path: "b.md", text: "B", evidenceReceiptId: "evr_B" },
            ],
          },
          { nested: { evidenceRefs: [{ receiptId: "evr_1" }, { receiptId: "evr_2" }] } },
        ],
      }),
    );

    db.exec(migration().sql);

    expect(JSON.parse(stored("session_entry", "data", "e1"))).toEqual({
      rows: [
        { quotes: [{ path: "a.md", text: "A" }, { path: "b.md", text: "B" }] },
        { nested: {} },
      ],
    });
  });

  it("字符串数组的 evidenceRefs、非法 JSON 与不含键的行不动，重复执行无变化", () => {
    // persona 学习候选的 evidenceRefs 是字符串数组，不是知识证据，必须原样保留。
    const untouched = {
      persona: { candidate: { evidenceRefs: ["messages[3]:0..64"] } },
      plain: { note: "evidenceRefs 在这里只是一个词" },
      bad: '{"evidenceRefs":[{"receiptId":"evr_b"',
      clean: { a: 1 },
    } as const;
    for (const [id, data] of Object.entries(untouched)) {
      insertMessage(id, typeof data === "string" ? data : JSON.stringify(data));
    }
    const before = Object.keys(untouched).map((id) => stored("message", "data", id));

    db.exec(migration().sql);
    expect(Object.keys(untouched).map((id) => stored("message", "data", id))).toEqual(before);

    insertMessage(
      "legacy",
      JSON.stringify({ intent: { ...validIntent(), evidenceRefs: [{ receiptId: "evr_X" }] } }),
    );
    db.exec(migration().sql);
    const once = stored("message", "data", "legacy");
    db.exec(migration().sql);
    expect(stored("message", "data", "legacy")).toBe(once);
    expect(JSON.parse(once)).toEqual({ intent: validIntent() });
  });
});
