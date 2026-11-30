import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createSessionId } from "@drora/contracts";
import { SQLITE_MIGRATIONS } from "../src/storage/session-store/migrations.js";

// 分歧台账 91（官方市场 id 回官方）：改名期存进会话历史的 @drora-plugins-official 引用在升级时改成官方后缀，
// 否则引用解析与图标投影按 id 匹配时认不出旧引用。
const MIGRATION_ID = "9004_official_marketplace_id";
const APPLIED_AT = 1_000;
const SESSION_ID = createSessionId("legacy-marketplace-id");

describe("官方市场 id 改写迁移（9004_official_marketplace_id）", () => {
  let root: string;
  let db: DatabaseSync;

  function migration() {
    const found = SQLITE_MIGRATIONS.find((item) => item.id === MIGRATION_ID);
    if (!found) throw new Error("migration not registered");
    return found;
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
    root = await mkdtemp(join(tmpdir(), "drora-legacy-marketplace-id-"));
    db = new DatabaseSync(join(root, "session.sqlite"));
    // 用例只关心消息体里的字符串，直接插消息行，不造完整的会话行。
    db.exec("pragma foreign_keys=off");
    db.exec("CREATE TABLE schema_migration(id TEXT PRIMARY KEY, checksum TEXT NOT NULL, app_version TEXT NOT NULL, time_applied INTEGER NOT NULL)");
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
  });

  afterEach(async () => {
    db.close();
    await rm(root, { recursive: true, force: true });
  });

  it("登记在迁移列表末尾，列清单与 9001 相同", () => {
    expect(SQLITE_MIGRATIONS.at(-1)?.id).toBe(MIGRATION_ID);
    expect(migration().touchedTables).toEqual(
      SQLITE_MIGRATIONS.find((item) => item.id === "9001_legacy_artifact_uri_scheme")!.touchedTables,
    );
    expect(migration().sql.match(/update \w+ set/gu)).toHaveLength(22);
  });

  it("用户消息里的插件引用、模型可见提示与工作流载荷里的旧后缀改成官方后缀，其它内容不动，重复执行无变化", () => {
    insertMessage("mention", {
      role: "user",
      parts: [
        {
          type: "file",
          filename: "Documents",
          url: "plugin://documents@drora-plugins-official",
        },
      ],
    }, 1);
    insertMessage("notice", { text: '- id: "pdf@drora-plugins-official"\n- id: "drora-cua@drora-plugins-official"' }, 2);
    insertMessage("official", { text: '- id: "pdf@zcode-plugins-official"' }, 3);
    insertMessage("unrelated", { text: "drora-plugins-official 没有 @" }, 4);
    insertMessage("other-marketplace", { text: "plugin://x@drora-vault" }, 5);

    db.exec(migration().sql);

    expect(JSON.parse(messageData("mention")).parts[0].url).toBe("plugin://documents@zcode-plugins-official");
    expect(JSON.parse(messageData("notice")).text).toBe(
      '- id: "pdf@zcode-plugins-official"\n- id: "computer-use@zcode-plugins-official"',
    );
    expect(JSON.parse(messageData("official")).text).toBe('- id: "pdf@zcode-plugins-official"');
    expect(JSON.parse(messageData("unrelated")).text).toBe("drora-plugins-official 没有 @");
    expect(JSON.parse(messageData("other-marketplace")).text).toBe("plugin://x@drora-vault");

    const once = messageData("notice");
    db.exec(migration().sql);
    expect(messageData("notice")).toBe(once);
  });
});
