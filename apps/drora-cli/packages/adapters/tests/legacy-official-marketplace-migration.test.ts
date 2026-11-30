import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { canonicalizePluginId, pluginIdAliases } from "@drora/shared";
import { migrateLegacyOfficialMarketplaceConfig } from "../src/config/legacy-official-marketplace-config.js";
import {
  migrateLegacyOfficialMarketplaceStorage,
  rewriteFileIfUnchanged,
} from "../src/plugins/legacy-official-marketplace.js";
import { ensureDefaultPluginMarketplaces, loadKnownMarketplacesSync } from "../src/plugins/marketplace.js";

// 官方市场 id 回官方（specs/plugin-marketplaces.md §16，分歧台账 91）：改名期落盘的 drora-plugins-official
// 在升级后一次性迁到 zcode-plugins-official。
const LEGACY = "drora-plugins-official";
const OFFICIAL = "zcode-plugins-official";
const CDN_SOURCE = "https://cdn-zcode.z.ai/zcode/official-plugin/marketplace.json";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function writeJson(path: string, value: unknown): void {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8"));
}

function writeText(path: string, text: string): void {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, text);
}

/** 改名期的一个 storageRoot：缓存、市场分区、插件数据、两份清单与密钥文件都带旧 id。 */
function createLegacyStorage(): { root: string; storageRoot: string } {
  const root = mkdtempSync(join(tmpdir(), "drora-legacy-marketplace-"));
  roots.push(root);
  const storageRoot = join(root, "cli", "plugins");
  writeText(join(storageRoot, "cache", LEGACY, "documents", "1.0.0", "index.md"), "documents");
  writeText(join(storageRoot, "cache", LEGACY, ".seed-lock"), "lock");
  writeJson(join(storageRoot, "marketplaces", LEGACY, "marketplace.json"), {
    name: LEGACY,
    plugins: [{ name: "documents", source: "./cache/documents" }],
  });
  writeJson(join(storageRoot, "marketplaces", LEGACY, "bundled-marketplace.json"), {
    version: 1,
    manifest: {
      name: LEGACY,
      plugins: [{ name: "pdf", version: "1.0.0", cachePath: join(storageRoot, "cache", LEGACY, "pdf", "1.0.0") }],
    },
  });
  writeJson(join(storageRoot, "marketplaces", LEGACY, "cdn-marketplace.json"), { name: OFFICIAL, plugins: [] });
  writeJson(join(storageRoot, "data", `pdf@${LEGACY}`, "settings.json"), { keep: true });
  writeJson(join(storageRoot, "known_marketplaces.json"), {
    version: 1,
    marketplaces: [
      {
        id: LEGACY,
        source: { source: "url", url: CDN_SOURCE },
        name: LEGACY,
        description: "Official Drora plugins marketplace: built-in and community plugins for Drora.",
        addedAt: "2026-10-01T00:00:00.000Z",
        lastUpdated: "2026-10-02T00:00:00.000Z",
        pluginCount: 3,
      },
      {
        id: "claude-plugins-official",
        source: { source: "github", repo: "anthropics/claude-plugins-official" },
        name: "claude-plugins-official",
        description: "Claude Code official plugins",
        addedAt: "2026-10-01T00:00:00.000Z",
        pluginCount: 0,
      },
    ],
  });
  writeJson(join(storageRoot, "installed_plugins.json"), {
    version: 1,
    plugins: [
      {
        id: `documents@${LEGACY}`,
        name: "documents",
        marketplace: LEGACY,
        version: "1.0.0",
        installPath: join(storageRoot, "cache", LEGACY, "documents", "1.0.0"),
        installedAt: "2026-10-03T00:00:00.000Z",
        scope: "user",
        dependencies: [{ name: "pdf", marketplace: LEGACY }],
      },
    ],
  });
  writeJson(join(root, "cli", "plugin-secrets.json"), {
    version: 1,
    user: { [`documents@${LEGACY}`]: { token: "t" }, "other@inline": { k: 1 } },
    workspaces: { "/w": { [`pdf@${LEGACY}`]: { k: "v" }, [`drora-cua@${LEGACY}`]: { c: 2 } } },
  });
  return { root, storageRoot };
}

/** 整棵树的快照（相对路径 → 文本内容），用来断言幂等。 */
function snapshot(root: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (dir: string, prefix: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(join(dir, entry.name), rel);
      else out.set(rel, readFileSync(join(dir, entry.name), "utf8"));
    }
  };
  walk(root, "");
  return out;
}

describe("官方市场 id 回官方：存储迁移", () => {
  it("改名期的目录、清单与密钥全部迁到官方 id，旧目录删空，默认市场登记不再追加第二条", async () => {
    const { root, storageRoot } = createLegacyStorage();

    await ensureDefaultPluginMarketplaces(storageRoot);

    // 目录：缓存、市场分区、插件数据改名，旧目录不存在了。
    expect(readFileSync(join(storageRoot, "cache", OFFICIAL, "documents", "1.0.0", "index.md"), "utf8")).toBe("documents");
    expect(existsSync(join(storageRoot, "cache", OFFICIAL, ".seed-lock"))).toBe(true);
    expect(existsSync(join(storageRoot, "cache", LEGACY))).toBe(false);
    expect(existsSync(join(storageRoot, "marketplaces", OFFICIAL, "cdn-marketplace.json"))).toBe(true);
    expect(existsSync(join(storageRoot, "marketplaces", LEGACY))).toBe(false);
    expect(readJson(join(storageRoot, "data", `pdf@${OFFICIAL}`, "settings.json"))).toEqual({ keep: true });
    expect(existsSync(join(storageRoot, "data", `pdf@${LEGACY}`))).toBe(false);
    // 其它数据目录不动。
    expect(readdirSync(join(storageRoot, "data"))).toEqual([`pdf@${OFFICIAL}`]);

    // 市场记录：旧记录改成官方 id（保留 addedAt／lastUpdated），claude 记录原样，没有多出来的第三条。
    const known = loadKnownMarketplacesSync(storageRoot);
    expect(known.map((record) => record.id).sort()).toEqual(["claude-plugins-official", OFFICIAL]);
    const official = known.find((record) => record.id === OFFICIAL)!;
    expect(official.name).toBe(OFFICIAL);
    expect(official.addedAt).toBe("2026-10-01T00:00:00.000Z");
    expect(official.lastUpdated).toBe("2026-10-02T00:00:00.000Z");
    expect(official.pluginCount).toBe(3);

    // 分区文件：合并清单的名字与 bundled 清单里的绝对 cachePath 都指向新目录；CDN 清单本来就是官方名。
    const marketplaceDir = join(storageRoot, "marketplaces", OFFICIAL);
    expect(readJson(join(marketplaceDir, "marketplace.json"))).toEqual({
      name: OFFICIAL,
      plugins: [{ name: "documents", source: "./cache/documents" }],
    });
    expect(readJson(join(marketplaceDir, "bundled-marketplace.json"))).toEqual({
      version: 1,
      manifest: {
        name: OFFICIAL,
        plugins: [{ name: "pdf", version: "1.0.0", cachePath: join(storageRoot, "cache", OFFICIAL, "pdf", "1.0.0") }],
      },
    });
    expect(readJson(join(marketplaceDir, "cdn-marketplace.json"))).toEqual({ name: OFFICIAL, plugins: [] });

    // 安装记录：id、marketplace、installPath 与依赖限定符。
    expect(readJson(join(storageRoot, "installed_plugins.json"))).toEqual({
      version: 1,
      plugins: [
        {
          id: `documents@${OFFICIAL}`,
          name: "documents",
          marketplace: OFFICIAL,
          version: "1.0.0",
          installPath: join(storageRoot, "cache", OFFICIAL, "documents", "1.0.0"),
          installedAt: "2026-10-03T00:00:00.000Z",
          scope: "user",
          dependencies: [{ name: "pdf", marketplace: OFFICIAL }],
        },
      ],
    });

    // 密钥文件：user 与 workspaces 下的键归一，CUA 插件的本仓旧名折到 computer-use。
    expect(readJson(join(root, "cli", "plugin-secrets.json"))).toEqual({
      version: 1,
      user: { [`documents@${OFFICIAL}`]: { token: "t" }, "other@inline": { k: 1 } },
      workspaces: { "/w": { [`pdf@${OFFICIAL}`]: { k: "v" }, [`computer-use@${OFFICIAL}`]: { c: 2 } } },
    });

    // 幂等：整棵树再跑一遍逐字节不变。
    const once = snapshot(root);
    await migrateLegacyOfficialMarketplaceStorage(storageRoot);
    await ensureDefaultPluginMarketplaces(storageRoot);
    expect(snapshot(root)).toEqual(once);
  });

  it("新旧目录与新旧记录并存时：旧内容并入新目录（同名保留新的，内容相同的旧副本删掉），记录留先出现的那条", async () => {
    const { root, storageRoot } = createLegacyStorage();
    // 升级后的首次启动已经按官方 id 种了一份缓存，并追加了一条新的官方市场记录。
    writeText(join(storageRoot, "cache", OFFICIAL, "pdf", "1.0.0", "seed.md"), "seed");
    writeText(join(storageRoot, "cache", LEGACY, "pdf", "1.0.0", "seed.md"), "seed");
    writeText(join(storageRoot, "cache", LEGACY, "pdf", "1.0.0", "old-only.md"), "old");
    writeJson(join(storageRoot, "data", `pdf@${OFFICIAL}`, "settings.json"), { keep: "new" });
    const known = readJson(join(storageRoot, "known_marketplaces.json")) as { marketplaces: Array<Record<string, unknown>> };
    known.marketplaces.push({
      id: OFFICIAL,
      source: { source: "url", url: CDN_SOURCE },
      name: OFFICIAL,
      description: "fresh",
      addedAt: "2026-11-30T00:00:00.000Z",
      pluginCount: 0,
    });
    writeJson(join(storageRoot, "known_marketplaces.json"), known);

    await migrateLegacyOfficialMarketplaceStorage(storageRoot);

    expect(existsSync(join(storageRoot, "cache", OFFICIAL, "pdf", "1.0.0", "seed.md"))).toBe(true);
    expect(readFileSync(join(storageRoot, "cache", OFFICIAL, "pdf", "1.0.0", "seed.md"), "utf8")).toBe("seed");
    expect(existsSync(join(storageRoot, "cache", OFFICIAL, "pdf", "1.0.0", "old-only.md"))).toBe(true);
    expect(existsSync(join(storageRoot, "cache", OFFICIAL, "documents", "1.0.0", "index.md"))).toBe(true);
    expect(existsSync(join(storageRoot, "cache", LEGACY))).toBe(false);
    // 插件数据两边都有且内容不同：保留新的，旧的留在旧目录里不删。
    expect(readJson(join(storageRoot, "data", `pdf@${OFFICIAL}`, "settings.json"))).toEqual({ keep: "new" });
    expect(existsSync(join(storageRoot, "data", `pdf@${LEGACY}`, "settings.json"))).toBe(true);
    // 记录：留先出现的（改名过来的那条，带历史的 addedAt／lastUpdated），后追加的新记录不再重复。
    const records = loadKnownMarketplacesSync(storageRoot);
    expect(records.map((record) => record.id)).toEqual([OFFICIAL, "claude-plugins-official"]);
    expect(records[0]!.lastUpdated).toBe("2026-10-02T00:00:00.000Z");
    expect(root.length).toBeGreaterThan(0);
  });

  it("旧版对象映射形态的 known_marketplaces.json 与没有旧数据的全新目录都能跑", async () => {
    const { root, storageRoot } = createLegacyStorage();
    writeJson(join(storageRoot, "known_marketplaces.json"), {
      version: 1,
      marketplaces: { [LEGACY]: { id: LEGACY, source: { source: "url", url: CDN_SOURCE }, name: LEGACY, addedAt: "x", pluginCount: 0 } },
    });
    await migrateLegacyOfficialMarketplaceStorage(storageRoot);
    expect(loadKnownMarketplacesSync(storageRoot).map((record) => record.id)).toEqual([OFFICIAL]);

    const fresh = mkdtempSync(join(tmpdir(), "drora-fresh-marketplace-"));
    roots.push(fresh);
    await ensureDefaultPluginMarketplaces(fresh);
    expect(loadKnownMarketplacesSync(fresh).map((record) => record.id).sort()).toEqual([
      "claude-plugins-official",
      OFFICIAL,
    ]);
  });
});

describe("官方市场 id 回官方：写回与配置", () => {
  it("文件在读写之间被别人改写过时放弃写回", () => {
    const root = mkdtempSync(join(tmpdir(), "drora-legacy-rewrite-"));
    roots.push(root);
    const path = join(root, "file.json");
    writeFileSync(path, "a drora-plugins-official b\n");
    // transform 执行时（读与写之间）另一个写入者改了原文件。
    const written = rewriteFileIfUnchanged(path, (text) => {
      writeFileSync(path, "someone else\n");
      return text.replaceAll(LEGACY, OFFICIAL);
    });
    expect(written).toBe(false);
    expect(readFileSync(path, "utf8")).toBe("someone else\n");
    expect(readdirSync(root)).toEqual(["file.json"]);

    expect(rewriteFileIfUnchanged(path, (text) => text)).toBe(false);
    expect(rewriteFileIfUnchanged(path, (text) => `${text}!`)).toBe(true);
    expect(readFileSync(path, "utf8")).toBe("someone else\n!");
    expect(rewriteFileIfUnchanged(join(root, "missing.json"), (text) => text)).toBe(false);
  });

  it("配置文件的 plugins 节：四组键归一，旧键与官方键并存时保留官方键的值，没有旧键时返回 undefined", () => {
    const legacy = migrateLegacyOfficialMarketplaceConfig({
      storage: { dir: "~/.drora" },
      plugins: {
        enabledPlugins: { [`documents@${LEGACY}`]: true, [`pdf@${OFFICIAL}`]: true, [`pdf@${LEGACY}`]: false, other: true },
        suppressedBuiltins: [`drora-guide@${LEGACY}`, `drora-cua@${LEGACY}`, "visualize@inline"],
        options: { [`documents@${LEGACY}`]: { a: 1 }, [`drora-cua@${LEGACY}`]: { c: 2 } },
        extraKnownMarketplaces: { [LEGACY]: { source: { source: "url", url: "https://example.com/a.json" } }, custom: { source: { source: "url", url: "https://example.com/b.json" } } },
        visualizeDefaultOffMigrated: true,
      },
    });
    expect(legacy).toEqual({
      storage: { dir: "~/.drora" },
      plugins: {
        enabledPlugins: { [`documents@${OFFICIAL}`]: true, [`pdf@${OFFICIAL}`]: true, other: true },
        suppressedBuiltins: [`drora-guide@${OFFICIAL}`, `computer-use@${OFFICIAL}`, "visualize@inline"],
        options: { [`documents@${OFFICIAL}`]: { a: 1 }, [`computer-use@${OFFICIAL}`]: { c: 2 } },
        extraKnownMarketplaces: {
          [OFFICIAL]: { source: { source: "url", url: "https://example.com/a.json" } },
          custom: { source: { source: "url", url: "https://example.com/b.json" } },
        },
        visualizeDefaultOffMigrated: true,
      },
    });
    expect(
      migrateLegacyOfficialMarketplaceConfig({
        plugins: { enabledPlugins: { [`pdf@${OFFICIAL}`]: true, other: false }, suppressedBuiltins: ["x@inline"] },
      }),
    ).toBeUndefined();
    expect(migrateLegacyOfficialMarketplaceConfig({})).toBeUndefined();
    expect(migrateLegacyOfficialMarketplaceConfig(null)).toBeUndefined();
  });

  it("装载配置文件时把改名期的键写回磁盘，装载结果用的是归一后的对象", async () => {
    const root = mkdtempSync(join(tmpdir(), "drora-legacy-config-"));
    roots.push(root);
    const path = join(root, "config.json");
    writeJson(path, {
      storage: { dir: root },
      plugins: {
        enabledPlugins: { [`documents@${LEGACY}`]: true },
        extraKnownMarketplaces: { [LEGACY]: { source: { source: "url", url: "https://example.com/marketplace.json" } } },
      },
    });
    const { loadFileConfig } = await import("../src/config/file-config.adapter.js");
    const result = loadFileConfig(path);
    expect(result.diagnostics).toEqual([]);
    const persisted = readJson(path) as { plugins: Record<string, Record<string, unknown>> };
    expect(Object.keys(persisted.plugins.enabledPlugins)).toEqual([`documents@${OFFICIAL}`]);
    expect(Object.keys(persisted.plugins.extraKnownMarketplaces)).toEqual([OFFICIAL]);
    expect(result.config.plugins?.enabledPlugins).toEqual({ [`documents@${OFFICIAL}`]: true });
  });
});

describe("canonicalizePluginId 读侧归一", () => {
  it("本仓改名期的两个历史键与官方旧名都折到官方 id，其它 id 原样", () => {
    expect(canonicalizePluginId(`drora-cua@${LEGACY}`)).toBe(`computer-use@${OFFICIAL}`);
    expect(canonicalizePluginId("zcode-cua@zcode-plugins-official")).toBe(`computer-use@${OFFICIAL}`);
    expect(canonicalizePluginId(`computer-use@${LEGACY}`)).toBe(`computer-use@${OFFICIAL}`);
    expect(canonicalizePluginId(`documents@${LEGACY}`)).toBe(`documents@${OFFICIAL}`);
    expect(canonicalizePluginId("obsidian@drora-vault")).toBe("obsidian@drora-vault");
    expect(canonicalizePluginId(`x@${LEGACY}-extra`)).toBe(`x@${LEGACY}-extra`);
    expect(canonicalizePluginId(`computer-use@${OFFICIAL}`)).toBe(`computer-use@${OFFICIAL}`);
  });

  it("别名表：CUA 的三种历史写法都归到官方旧名与新名两个别名", () => {
    for (const id of [`computer-use@${OFFICIAL}`, `computer-use@${LEGACY}`, `drora-cua@${LEGACY}`, "zcode-cua@zcode-plugins-official"]) {
      expect(pluginIdAliases(id)).toEqual([`computer-use@${OFFICIAL}`, "zcode-cua@zcode-plugins-official"]);
    }
    expect(pluginIdAliases("other@inline")).toEqual(["other@inline"]);
  });
});
