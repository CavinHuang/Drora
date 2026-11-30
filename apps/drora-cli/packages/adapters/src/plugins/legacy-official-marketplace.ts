/**
 * 官方市场 id 回官方（specs/plugin-marketplaces.md §16，分歧台账 91，2026-11-30）。
 *
 * 本仓曾把官方市场 id 改名为 drora-plugins-official，它随市场记录、安装记录、缓存目录、插件数据目录、
 * 用户与工作区配置、插件密钥落了盘。这里把已装数据一次性迁到官方 id zcode-plugins-official。
 *
 * 配置文件里 `plugins` 节的键归一在同目录 config/legacy-official-marketplace-config.ts（装载时执行）。
 *
 * 幂等、不取插件存储锁：挂在 ensureDefaultPluginMarketplaces 入口，那个函数既有持锁调用也有不持锁调用，
 * 这里再取锁会与持锁调用互相等待。每一步各自原子（目录 rename、文件写临时文件再 rename）；写文件前复读比对，
 * 读写之间被别人改写过就放弃本次、留给下次启动。任何一步失败都不抛出——迁移只做 best-effort，
 * 没迁到的旧键由读侧归一（@drora/shared 的 canonicalizePluginId）兜住。
 */
import {
  existsSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmdirSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { resolvePluginSecretsPath } from "../config/plugin-secrets.adapter.js";
import { canonicalizePluginIdKeys } from "../config/legacy-official-marketplace-config.js";
import {
  LEGACY_DRORA_OFFICIAL_MARKETPLACE_ID,
  ZCODE_OFFICIAL_PLUGIN_MARKETPLACE_ID,
  } from "@drora/shared";

const LEGACY_SUFFIX = `@${LEGACY_DRORA_OFFICIAL_MARKETPLACE_ID}`;
const KNOWN_MARKETPLACES_FILE = "known_marketplaces.json";
const INSTALLED_PLUGINS_FILE = "installed_plugins.json";
const MARKETPLACE_PARTITION_FILES = ["marketplace.json", "bundled-marketplace.json", "cdn-marketplace.json"];

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function replaceLegacyMarketplaceId(text: string): string {
  return text.replaceAll(LEGACY_DRORA_OFFICIAL_MARKETPLACE_ID, ZCODE_OFFICIAL_PLUGIN_MARKETPLACE_ID);
}

/** 把旧目录并进新目录：新目录没有的条目搬过去；两边都有的保留新的，内容相同的旧副本删掉，不同的留着；并完删掉空的旧目录。 */
function mergeDirectory(legacyPath: string, officialPath: string): void {
  if (!isDirectory(legacyPath)) return;
  if (!isDirectory(officialPath)) {
    try {
      renameSync(legacyPath, officialPath);
      return;
    } catch {
      // 并发迁移刚搬走，或新目录刚出现：按逐项合并处理。
    }
  }
  if (!isDirectory(officialPath)) return;
  for (const entry of readdirSync(legacyPath)) {
    const from = join(legacyPath, entry);
    const to = join(officialPath, entry);
    if (isDirectory(from)) {
      mergeDirectory(from, to);
      continue;
    }
    if (!existsSync(to)) {
      try {
        renameSync(from, to);
      } catch {
        // 已被并发迁移搬走。
      }
      continue;
    }
    try {
      if (readFileSync(from).equals(readFileSync(to))) unlinkSync(from);
    } catch {
      // 读不到或删不掉就留着旧副本：无害。
    }
  }
  try {
    rmdirSync(legacyPath);
  } catch {
    // 还有内容不同的旧副本留在旧目录里：无害，下次启动再试。
  }
}

/** 读—改—写：写临时文件后复读，原文件在读写之间被别人改过就放弃（返回 false）。 */
export function rewriteFileIfUnchanged(path: string, transform: (text: string) => string): boolean {
  let original: string;
  let mode: number;
  try {
    original = readFileSync(path, "utf8");
    mode = statSync(path).mode & 0o777;
  } catch {
    return false;
  }
  const migrated = transform(original);
  if (migrated === original) return false;
  const tempPath = `${path}.legacy-marketplace.${process.pid}.${Date.now()}.tmp`;
  try {
    writeFileSync(tempPath, migrated, { encoding: "utf8", mode });
    let current: string | undefined;
    try {
      current = readFileSync(path, "utf8");
    } catch {
      current = undefined;
    }
    if (current !== original) return false;
    renameSync(tempPath, path);
    return true;
  } catch {
    return false;
  } finally {
    try {
      unlinkSync(tempPath);
    } catch {
      // 已经 rename 走，或临时文件没写出来。
    }
  }
}

/** `known_marketplaces.json`：改名期的记录改成官方 id；与官方记录并存时留先出现的那条（保留它的 addedAt／lastUpdated）。 */
function migrateKnownMarketplacesText(text: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return text;
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.marketplaces)) {
    // 旧版的对象映射形态：键与记录 id 都在文本里，整体替换即可。
    return replaceLegacyMarketplaceId(text);
  }
  const records: unknown[] = [];
  let seenOfficial = false;
  let changed = false;
  for (const item of parsed.marketplaces as unknown[]) {
    if (!isRecord(item) || (item.id !== LEGACY_DRORA_OFFICIAL_MARKETPLACE_ID && item.id !== ZCODE_OFFICIAL_PLUGIN_MARKETPLACE_ID)) {
      records.push(item);
      continue;
    }
    if (seenOfficial) {
      changed = true;
      continue;
    }
    seenOfficial = true;
    if (item.id === LEGACY_DRORA_OFFICIAL_MARKETPLACE_ID) {
      changed = true;
      records.push({
        ...item,
        id: ZCODE_OFFICIAL_PLUGIN_MARKETPLACE_ID,
        ...(item.name === LEGACY_DRORA_OFFICIAL_MARKETPLACE_ID ? { name: ZCODE_OFFICIAL_PLUGIN_MARKETPLACE_ID } : {}),
      });
      continue;
    }
    records.push(item);
  }
  return changed ? `${JSON.stringify({ ...parsed, marketplaces: records }, null, 2)}\n` : text;
}

/** `plugin-secrets.json`：`user` 与 `workspaces[*]` 下的插件键归一。 */
function migratePluginSecretsText(text: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return text;
  }
  if (!isRecord(parsed)) return text;
  let next: Record<string, unknown> = { ...parsed };
  let changed = false;
  if (isRecord(parsed.user)) {
    const user = canonicalizePluginIdKeys(parsed.user);
    if (user) {
      next = { ...next, user };
      changed = true;
    }
  }
  if (isRecord(parsed.workspaces)) {
    const workspaces: Record<string, unknown> = {};
    let workspacesChanged = false;
    for (const [workspace, secrets] of Object.entries(parsed.workspaces)) {
      const migrated = isRecord(secrets) ? canonicalizePluginIdKeys(secrets) : undefined;
      if (migrated) {
        workspaces[workspace] = migrated;
        workspacesChanged = true;
      } else {
        workspaces[workspace] = secrets;
      }
    }
    if (workspacesChanged) {
      next = { ...next, workspaces };
      changed = true;
    }
  }
  return changed ? `${JSON.stringify(next, null, 2)}\n` : text;
}

function migrateDirectories(storageRoot: string): void {
  mergeDirectory(
    join(storageRoot, "cache", LEGACY_DRORA_OFFICIAL_MARKETPLACE_ID),
    join(storageRoot, "cache", ZCODE_OFFICIAL_PLUGIN_MARKETPLACE_ID),
  );
  mergeDirectory(
    join(storageRoot, "marketplaces", LEGACY_DRORA_OFFICIAL_MARKETPLACE_ID),
    join(storageRoot, "marketplaces", ZCODE_OFFICIAL_PLUGIN_MARKETPLACE_ID),
  );
  const dataRoot = join(storageRoot, "data");
  if (!isDirectory(dataRoot)) return;
  for (const entry of readdirSync(dataRoot)) {
    if (!entry.endsWith(LEGACY_SUFFIX)) continue;
    mergeDirectory(join(dataRoot, entry), join(dataRoot, `${entry.slice(0, -LEGACY_SUFFIX.length)}@${ZCODE_OFFICIAL_PLUGIN_MARKETPLACE_ID}`));
  }
}

function migrateFiles(storageRoot: string): void {
  const legacyMarketplaceDir = join(storageRoot, "marketplaces", LEGACY_DRORA_OFFICIAL_MARKETPLACE_ID);
  const officialMarketplaceDir = join(storageRoot, "marketplaces", ZCODE_OFFICIAL_PLUGIN_MARKETPLACE_ID);
  const marketplaceDir = isDirectory(officialMarketplaceDir) ? officialMarketplaceDir : legacyMarketplaceDir;
  // 先改写分区文件，再改写清单：bundled-marketplace.json 里的绝对 cachePath 指向新缓存目录，目录已在上一步迁好。
  for (const fileName of MARKETPLACE_PARTITION_FILES) {
    rewriteFileIfUnchanged(join(marketplaceDir, fileName), replaceLegacyMarketplaceId);
  }
  rewriteFileIfUnchanged(join(storageRoot, KNOWN_MARKETPLACES_FILE), migrateKnownMarketplacesText);
  rewriteFileIfUnchanged(join(storageRoot, INSTALLED_PLUGINS_FILE), replaceLegacyMarketplaceId);
  rewriteFileIfUnchanged(resolvePluginSecretsPath(storageRoot), migratePluginSecretsText);
}

/** 把 storageRoot 下改名期落盘的市场 id 迁到官方 id。幂等；任何一步失败都静默跳过。 */
export async function migrateLegacyOfficialMarketplaceStorage(storageRoot: string): Promise<void> {
  for (const step of [() => migrateDirectories(storageRoot), () => migrateFiles(storageRoot)]) {
    try {
      step();
    } catch {
      // 迁移是 best-effort：没迁到的旧键由读侧归一兜住，下次启动再试。
    }
  }
}
