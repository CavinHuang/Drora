/**
 * 官方市场 id 回官方（specs/plugin-marketplaces.md §16，分歧台账 91，2026-11-30）：配置文件侧的键归一。
 *
 * 用户级 `~/.drora/cli/config.json` 与工作区 `.drora/config.json` 的 `plugins` 节里，`enabledPlugins`／`options`／
 * `extraKnownMarketplaces` 的键和 `suppressedBuiltins` 的条目都是插件 id 或市场 id，改名期落盘的是
 * drora-plugins-official（插件密钥文件同理）。file-config adapter 装载时调用并写回；磁盘迁移在
 * plugins/legacy-official-marketplace.ts。
 */
import {
  LEGACY_DRORA_OFFICIAL_MARKETPLACE_ID,
  ZCODE_OFFICIAL_PLUGIN_MARKETPLACE_ID,
  canonicalizePluginId,
} from "@drora/shared";

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function canonicalizeMarketplaceId(marketplaceId: string): string {
  return marketplaceId === LEGACY_DRORA_OFFICIAL_MARKETPLACE_ID
    ? ZCODE_OFFICIAL_PLUGIN_MARKETPLACE_ID
    : marketplaceId;
}

/** 对象键按 canonical 插件 id 归一（传 canonicalize 可换成市场 id）：键改了才返回新对象；旧键与官方键并存时保留官方键的值。 */
export function canonicalizePluginIdKeys(
  record: Record<string, unknown>,
  canonicalize: (id: string) => string = canonicalizePluginId,
): Record<string, unknown> | undefined {
  const next: Record<string, unknown> = {};
  let changed = false;
  for (const [key, value] of Object.entries(record)) {
    const canonicalKey = canonicalize(key);
    if (canonicalKey !== key) changed = true;
    if (next[canonicalKey] === undefined || canonicalKey === key) next[canonicalKey] = value;
  }
  return changed ? next : undefined;
}

function canonicalizeIdList(list: unknown[]): unknown[] {
  return list.map((id) => (typeof id === "string" ? canonicalizePluginId(id) : id));
}

/** `plugins` 节里有要归一的键时返回带新 `plugins` 节的配置对象，否则返回 undefined。 */
export function migrateLegacyOfficialMarketplaceConfig(value: unknown): Record<string, unknown> | undefined {
  if (!isRecord(value) || !isRecord(value.plugins)) return undefined;
  const plugins = value.plugins;
  const nextPlugins: Record<string, unknown> = { ...plugins };
  let changed = false;
  for (const key of ["enabledPlugins", "options", "extraKnownMarketplaces"]) {
    const section = plugins[key];
    if (!isRecord(section)) continue;
    // extraKnownMarketplaces 的键是市场 id（没有 @ 后缀），其余是插件 id。
    const migrated = canonicalizePluginIdKeys(
      section,
      key === "extraKnownMarketplaces" ? canonicalizeMarketplaceId : canonicalizePluginId,
    );
    if (migrated) {
      nextPlugins[key] = migrated;
      changed = true;
    }
  }
  if (Array.isArray(plugins.suppressedBuiltins)) {
    const migrated = canonicalizeIdList(plugins.suppressedBuiltins);
    if (JSON.stringify(migrated) !== JSON.stringify(plugins.suppressedBuiltins)) {
      nextPlugins.suppressedBuiltins = migrated;
      changed = true;
    }
  }
  return changed ? { ...value, plugins: nextPlugins } : undefined;
}
