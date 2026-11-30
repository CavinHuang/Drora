#!/usr/bin/env node
// 逐文件三方预演。默认读取工作树的 ours，--ours-ref 固定读取提交树。
// 变换树由 transform-upstream-tree.mjs 预先生成。本工具只写 --out 中的报告。

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mapRelPath, zoneOf } from "./transform-upstream-tree.mjs";
import { decisionOutcomes, mergeFile, readFileIfPresent, sameContent } from "./merge-common.mjs";
import { loadSegmentRules } from "./segment-rules.mjs";

const args = process.argv.slice(2);
const getArg = (name) => {
  const index = args.indexOf(`--${name}`);
  return index < 0 ? undefined : args[index + 1];
};
const defaults = path.join(os.tmpdir(), "upstream-v4");
const baseDir = fs.realpathSync(getArg("base-dir") ?? path.join(defaults, "base-transformed"));
const theirsDir = fs.realpathSync(
  getArg("theirs-dir") ?? path.join(defaults, "theirs-transformed"),
);
if (baseDir === theirsDir) throw new Error("base 和 theirs 不能使用同一棵变换树");
const outDir = getArg("out") ?? path.join(defaults, "dryrun");
const rulesFile =
  getArg("rules") ??
  fileURLToPath(
    new URL("../../docs/upstream-v4.0.0-diff-2026-11-26/03-segment-rules.json", import.meta.url),
  );
const { ids, segmentOf } = loadSegmentRules(rulesFile);

const git = (...argv) =>
  execFileSync("git", argv, {
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
const resolveCommit = (ref) =>
  git("rev-parse", "--verify", "--end-of-options", `${ref}^{commit}`).toString().trim();
const base = resolveCommit(getArg("base-ref") ?? "fec975905");
const target = resolveCommit(getArg("theirs-ref") ?? "v4.0.0");
if (base === target) throw new Error("base 和 theirs 提交相同");
const oursArg = getArg("ours-ref");
const ours = resolveCommit(oursArg ?? "HEAD");
// 枚举 ours 路径后再查 blob，避免把缺失路径与 git 对象读取失败混成同一种错误。
const oursPaths = oursArg
  ? new Set(git("ls-tree", "-r", "--name-only", "-z", ours).toString().split("\0"))
  : null;
const ourContent = (file) => {
  if (!oursArg) return readFileIfPresent(file);
  return oursPaths.has(file) ? git("cat-file", "blob", `${ours}:${file}`) : null;
};

const raw = git("diff", "--name-status", "--no-renames", "-z", base, target, "--")
  .toString()
  .split("\0");
raw.pop();
const results = [];
for (let index = 0; index < raw.length; index += 2) {
  const status = raw[index];
  const upstreamPath = raw[index + 1];
  const zone = zoneOf(upstreamPath);
  const droraPath = zone === "cua-limited" ? upstreamPath : mapRelPath(upstreamPath);
  const segment = segmentOf(droraPath) ?? "UNASSIGNED";
  const entry = { segment, status, upstreamPath, droraPath, zone, outcome: "", detail: "" };
  const theirFile = readFileIfPresent(path.join(theirsDir, droraPath));
  const baseFile = readFileIfPresent(path.join(baseDir, droraPath));

  if (status !== "D" && !theirFile) {
    entry.outcome = "missing-in-theirs";
  } else if (zone !== "normal") {
    entry.outcome = "zone-decision";
    entry.detail = zone;
  } else {
    const ourFile = ourContent(droraPath);
    if (status === "A") {
      if (!ourFile) entry.outcome = "new";
      else entry.outcome = sameContent(ourFile, theirFile) ? "already-present" : "new-collision";
    } else if (status === "D") {
      if (!ourFile) entry.outcome = "noop-delete";
      else
        entry.outcome = baseFile && sameContent(ourFile, baseFile) ? "delete" : "delete-decision";
    } else if (!ourFile) {
      entry.outcome = "theirs-modify-ours-deleted";
    } else if (baseFile && sameContent(ourFile, baseFile)) {
      entry.outcome = "take-theirs";
    } else if (baseFile && sameContent(theirFile, baseFile)) {
      entry.outcome = "keep-ours";
    } else if (!baseFile) {
      throw new Error(`变换基线缺失: ${droraPath}`);
    } else {
      const { hunks } = mergeFile(ourFile, baseFile, theirFile);
      entry.outcome = hunks > 0 ? "conflict" : "clean-merge";
      if (hunks > 0) entry.detail = String(hunks);
    }
  }
  results.push(entry);
}

fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, "inventory.json"), JSON.stringify(results, null, 1) + "\n");
const decisions = results.filter(
  (entry) => entry.outcome === "conflict" || decisionOutcomes.has(entry.outcome),
);
fs.writeFileSync(path.join(outDir, "conflicts.json"), JSON.stringify(decisions, null, 1) + "\n");

const bySegment = new Map();
for (const { segment, outcome } of results) {
  if (!bySegment.has(segment)) bySegment.set(segment, {});
  const counts = bySegment.get(segment);
  counts[outcome] = (counts[outcome] ?? 0) + 1;
}
for (const segment of [...ids, "UNASSIGNED"]) {
  if (bySegment.has(segment)) console.log(`${segment}: ${JSON.stringify(bySegment.get(segment))}`);
}
console.log(`需人工处理: ${decisions.length}（${outDir}/conflicts.json）`);
if (
  results.some(
    ({ segment, outcome }) => segment === "UNASSIGNED" || outcome === "missing-in-theirs",
  )
) {
  console.error("预演存在漏分段或缺失的目标文件");
  process.exitCode = 1;
}
