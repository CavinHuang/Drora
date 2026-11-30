import { readFileSync } from "node:fs";

export function loadSegmentRules(file) {
  const { segments, exceptions = [] } = JSON.parse(readFileSync(file, "utf8"));
  if (!Array.isArray(segments) || segments.length === 0 || !Array.isArray(exceptions)) {
    throw new Error("规则需要非空 segments 和 exceptions 数组");
  }
  const ids = segments.map(({ id }) => id);
  const known = new Set(ids);
  if (known.size !== ids.length || ids.some((id) => !/^S[1-9]$/.test(id))) {
    throw new Error("规则含重复或非法段号");
  }
  const byPrecedence = (entries) => {
    const seen = new Set();
    for (const { prefix, segment } of entries) {
      if (typeof prefix !== "string" || !prefix || seen.has(prefix) || !known.has(segment)) {
        throw new Error(`重复或非法段规则: ${prefix} -> ${segment}`);
      }
      seen.add(prefix);
    }
    return entries.sort((a, b) => b.prefix.length - a.prefix.length);
  };
  const prefixes = segments.flatMap(({ id, prefixes: entries = [] }) =>
    entries.map((prefix) => ({ prefix, segment: id })),
  );
  const ranked = [...byPrecedence(exceptions), ...byPrecedence(prefixes)];
  return {
    ids,
    segmentOf: (name) => ranked.find(({ prefix }) => name.startsWith(prefix))?.segment,
  };
}
