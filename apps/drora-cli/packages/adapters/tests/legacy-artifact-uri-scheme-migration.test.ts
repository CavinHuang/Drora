import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createSessionId } from "@drora/contracts";
import { SQLITE_MIGRATIONS } from "../src/storage/session-store/migrations.js";

// 分歧台账 77「工件链接协议」：协议回官方 zcode-artifact:// 后，旧版 Drora 存进会话库的
// drora-artifact:// 引用必须在升级时改写，否则按会话永久删除的引用扫描与触发器看不见它们。
const LEGACY_ID = "9001_legacy_artifact_uri_scheme";
const TRIGGER_ID = "9002_artifact_uri_scheme_triggers";
const APPLIED_AT = 1_000;
const SESSION_ID = createSessionId("legacy-artifact-scheme");

describe("旧工件链接协议改写迁移（9001_legacy_artifact_uri_scheme）", () => {
  let root: string;
  let db: DatabaseSync;

  function migration() {
    const found = SQLITE_MIGRATIONS.find((item) => item.id === LEGACY_ID);
    if (!found) throw new Error("migration not registered");
    return found;
  }

  function applyBefore() {
    for (const item of SQLITE_MIGRATIONS) {
      if (item.id === LEGACY_ID || item.id === TRIGGER_ID) continue;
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

  function insertMessage(id: string, data: unknown, sequence: number) {
    db.prepare(
      "INSERT INTO message(id,session_id,time_created,time_updated,data,sequence) VALUES(?,?,?,?,?,?)",
    ).run(id, SESSION_ID, 11, 12, JSON.stringify(data), sequence);
  }

  function messageData(id: string) {
    return String(db.prepare("SELECT data FROM message WHERE id=?").get(id)?.data);
  }

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "drora-legacy-artifact-"));
    db = new DatabaseSync(join(root, "session.sqlite"));
    // 用例只关心消息体里的字符串，直接插消息行，不造完整的会话行。
    db.exec("pragma foreign_keys=off");
    db.exec("CREATE TABLE schema_migration(id TEXT PRIMARY KEY, checksum TEXT NOT NULL, app_version TEXT NOT NULL, time_applied INTEGER NOT NULL)");
    applyBefore();
  });

  afterEach(async () => {
    db.close();
    await rm(root, { recursive: true, force: true });
  });

  it("登记在迁移列表末尾，且排在官方编号迁移之后", () => {
    const ids = SQLITE_MIGRATIONS.map((item) => item.id);
    // 9003（分歧台账 80 的旧知识证据键清理）与 9004（分歧台账 91 的官方市场 id）接在后面；本条只钉 9001/9002 的相对顺序。
    expect(ids.at(-1)).toBe("9004_official_marketplace_id");
    expect(ids.at(-2)).toBe("9003_strip_legacy_knowledge_evidence");
    expect(ids.at(-3)).toBe(TRIGGER_ID);
    expect(ids.at(-4)).toBe(LEGACY_ID);
    expect(ids.indexOf(LEGACY_ID)).toBeGreaterThan(ids.indexOf("0026_dwf_run_parent_session_index"));
    for (const [index, id] of ids.entries()) {
      expect(id).toMatch(/^\d{4}_[a-z0-9_]+$/);
      if (index > 0) expect(Number(id.slice(0, 4))).toBeGreaterThan(Number(ids[index - 1]!.slice(0, 4)));
    }
    expect(migration().touchedTables).toContain("message");
  });

  it("把旧写法整体改成官方写法，官方写法与其他内容不动，重复执行无变化", () => {
    insertMessage("legacy", {
      role: "assistant",
      parts: [{ type: "file", url: "drora-artifact://ses_source/att-1" }],
    }, 1);
    insertMessage("official", {
      role: "assistant",
      parts: [{ type: "file", url: "zcode-artifact://ses_source/att-2" }],
    }, 2);
    insertMessage("unrelated", { role: "user", text: "drora-artifact 不是链接" }, 3);

    db.exec(migration().sql);

    expect(JSON.parse(messageData("legacy")).parts[0].url).toBe("zcode-artifact://ses_source/att-1");
    expect(JSON.parse(messageData("official")).parts[0].url).toBe("zcode-artifact://ses_source/att-2");
    expect(JSON.parse(messageData("unrelated")).text).toBe("drora-artifact 不是链接");

    const once = messageData("legacy");
    db.exec(migration().sql);
    expect(messageData("legacy")).toBe(once);
  });

  it("改写后的引用能被官方的引用扫描命中", () => {
    insertMessage("legacy", { url: "drora-artifact://ses_other/att-9" }, 1);
    db.exec(migration().sql);
    const hit = db
      .prepare(
        "select id from message where instr(data,'zcode-artifact://ses_other/')>0",
      )
      .all();
    expect(hit).toHaveLength(1);
  });

  it("已发布的 0025 保持旧写法不动，9002 把引用触发器重建为官方写法", () => {
    const published = SQLITE_MIGRATIONS.find((item) => item.id === "0025_session_permanent_deletion");
    expect(published?.sql).toContain("'drora-artifact://' || session_id || '/'");
    expect(published?.sql).not.toContain("zcode-artifact://");
    const triggers = db
      .prepare("select name, sql from sqlite_schema where type='trigger' and name like 'session_purge_reference_%'")
      .all() as Array<{ name: string; sql: string }>;
    expect(triggers).toHaveLength(44);
    // 0025 刚建好时是旧写法；9002 之后全部换成官方写法
    expect(triggers.every((row) => row.sql.includes("'drora-artifact://' || session_id || '/'"))).toBe(true);
    db.exec(SQLITE_MIGRATIONS.find((item) => item.id === TRIGGER_ID)!.sql);
    const rebuilt = db
      .prepare("select name, sql from sqlite_schema where type='trigger' and name like 'session_purge_reference_%'")
      .all() as Array<{ name: string; sql: string }>;
    expect(rebuilt).toHaveLength(44);
    expect(rebuilt.every((row) => row.sql.includes("'zcode-artifact://' || session_id || '/'"))).toBe(true);
  });
});
