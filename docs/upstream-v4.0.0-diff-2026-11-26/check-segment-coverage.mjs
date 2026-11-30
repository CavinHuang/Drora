#!/usr/bin/env node
// 验证清单的路径唯一性及分段覆盖；分配规则与合并预演共用。
import { readFileSync } from "node:fs";
import { loadSegmentRules } from "../../scripts/upstream/segment-rules.mjs";

const args = process.argv.slice(2);
const getArg = (name) => {
  const index = args.indexOf(`--${name}`);
  return index === -1 ? undefined : args[index + 1];
};
const inventory = getArg("inventory") ?? new URL("01-merge-inventory.tsv", import.meta.url);
const rules = getArg("rules") ?? new URL("03-segment-rules.json", import.meta.url);
const { ids, segmentOf } = loadSegmentRules(rules);
const lines = readFileSync(inventory, "utf8").trimEnd().split(/\r?\n/);
if (lines[0]?.startsWith("bucket\t")) lines.shift();
if (lines.length === 0) throw new Error("清单没有数据行");

const counts = new Map(ids.map((id) => [id, 0]));
const seen = new Set();
const errors = [];
let assigned = 0;
for (const line of lines) {
  const columns = line.split("\t");
  const [, , upstreamPath, mappedPath] = columns;
  if (columns.length !== 6 || !upstreamPath || !mappedPath) {
    errors.push(`清单行格式错误: ${line}`);
    continue;
  }
  if (seen.has(mappedPath)) {
    errors.push(`映射路径重复: ${mappedPath}`);
    continue;
  }
  seen.add(mappedPath);
  const segment = segmentOf(mappedPath);
  if (!segment) {
    errors.push(`未分配: ${mappedPath}`);
    continue;
  }
  counts.set(segment, counts.get(segment) + 1);
  assigned++;
}
console.log(`触达 ${lines.length}，已分配 ${assigned}，错误 ${errors.length}`);
for (const [segment, count] of counts) console.log(`  ${segment}: ${count}`);
if (errors.length) {
  for (const error of errors) console.error(error);
  process.exitCode = 1;
} else {
  console.log("COVERAGE OK: 全部变更路径唯一分配");
}
