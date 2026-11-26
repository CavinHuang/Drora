#!/usr/bin/env node
// 应用一段清单。--dry 只生成报告；--require-decisions 在第一笔工作树写入前校验决策齐备。
// decisions JSON: { "<droraPath>": "take-theirs" | "keep-ours" | "delete" | "skip", ... }

import fs from "node:fs";
import path from "node:path";
import { decisionOutcomes, mergeFile, readFileIfPresent } from "./merge-common.mjs";

const args = process.argv.slice(2);
const getArg = (name) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 && !args[index + 1]?.startsWith("--") ? args[index + 1] : undefined;
};
const segment = getArg("segment");
const baseArg = getArg("base-dir");
const theirsArg = getArg("theirs-dir");
const inventoryPath = getArg("inventory");
if (!/^S[1-9]$/.test(segment ?? "") || !inventoryPath || !baseArg || !theirsArg) {
  console.error(
    "用法: apply-segment.mjs --segment S1 --inventory <json> --base-dir <dir> --theirs-dir <dir> [--dry] [--decisions <json>] [--report <json>]",
  );
  process.exit(2);
}
const baseDir = fs.realpathSync(baseArg);
const theirsDir = fs.realpathSync(theirsArg);
if (baseDir === theirsDir) throw new Error("base 和 theirs 不能使用同一棵变换树");

const dry = args.includes("--dry");
const requireDecisions = args.includes("--require-decisions");
const decisionsPath = getArg("decisions");
const reportPath =
  getArg("report") ?? path.join(path.dirname(inventoryPath), `apply-${segment}.json`);
const items = JSON.parse(fs.readFileSync(inventoryPath, "utf8")).filter(
  (item) => item.segment === segment,
);
const decisions = decisionsPath ? JSON.parse(fs.readFileSync(decisionsPath, "utf8")) : {};
const report = { conflicts: [], conflictPaths: [], decisions: [], errors: [] };
const counts = {
  "take-theirs": 0,
  new: 0,
  "clean-merge": 0,
  delete: 0,
  "noop-delete": 0,
  "keep-ours": 0,
  decision: 0,
  conflict: 0,
};
const allowed = new Set(["take-theirs", "keep-ours", "delete", "skip"]);
const byPath = new Map(items.map((item) => [item.droraPath, item]));

// 统一预检显式决策。旧代码把任意 truthy 值当跳过，还会在 dry 下执行显式写操作。
if (!decisions || typeof decisions !== "object" || Array.isArray(decisions)) {
  report.errors.push("决策表必须是路径到决策值的 JSON 对象");
} else {
  for (const [file, value] of Object.entries(decisions)) {
    if (!byPath.has(file)) report.errors.push(`决策包含段外路径: ${file}`);
    if (!allowed.has(value)) report.errors.push(`未知决策值 ${JSON.stringify(value)}: ${file}`);
  }
  if (requireDecisions) {
    for (const { droraPath, outcome } of items) {
      if (decisionOutcomes.has(outcome) && !Object.hasOwn(decisions, droraPath)) {
        report.errors.push(`缺少决策: ${droraPath} [${outcome}]`);
      }
    }
  }
}
for (const file of byPath.keys()) {
  if (
    typeof file !== "string" ||
    file.includes("\\") ||
    path.isAbsolute(file) ||
    file.split("/").some((part) => !part || part === "." || part === ".." || part === ".git")
  ) {
    report.errors.push(`非法工作树路径: ${file}`);
  }
}

function write(file, content, modeSource) {
  if (dry) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  if (modeSource && process.platform !== "win32") {
    fs.chmodSync(file, fs.statSync(modeSource).mode & 0o111 ? 0o755 : 0o644);
  }
}

if (report.errors.length === 0) {
  for (const { droraPath: file, outcome } of items) {
    try {
      const decision = Object.hasOwn(decisions, file) ? decisions[file] : undefined;
      if (decision) report.decisions.push(`${file} -> ${decision}`);
      const action = decision ?? outcome;
      const targetFile = path.join(theirsDir, file);
      switch (action) {
        case "take-theirs":
        case "new": {
          const target = readFileIfPresent(targetFile);
          if (!target) throw new Error(`theirs 缺失: ${file}`);
          write(file, target, targetFile);
          counts[action]++;
          break;
        }
        case "delete":
          if (!dry) fs.rmSync(file, { force: true });
          counts.delete++;
          break;
        case "keep-ours":
        case "noop-delete":
          counts[action]++;
          break;
        case "clean-merge":
        case "conflict": {
          const baseFile = path.join(baseDir, file);
          const ours = readFileIfPresent(file);
          const base = readFileIfPresent(baseFile);
          const theirs = readFileIfPresent(targetFile);
          if (!ours || !base || !theirs) throw new Error(`三方内容缺失: ${file}`);
          const { content, hunks } = mergeFile(ours, base, theirs);
          const modeChanged =
            (fs.statSync(baseFile).mode & 0o111) !== (fs.statSync(targetFile).mode & 0o111);
          write(file, content, modeChanged ? targetFile : undefined);
          if (hunks > 0) {
            counts.conflict++;
            report.conflicts.push(`${file} (${hunks} hunks)`);
            report.conflictPaths.push(file);
          } else {
            counts["clean-merge"]++;
          }
          break;
        }
        default:
          if (action !== "skip" && !decisionOutcomes.has(action))
            throw new Error(`未知结局 ${action}`);
          counts.decision++;
          if (!decision) report.decisions.push(`${file} [${outcome}]`);
      }
    } catch (error) {
      report.errors.push(`${file}: ${error.message}`);
    }
  }
}

fs.mkdirSync(path.dirname(reportPath), { recursive: true });
fs.writeFileSync(reportPath, JSON.stringify(report, null, 1) + "\n");
console.log(
  `[${segment}] ${dry ? "(dry) " : ""}` +
    Object.entries({ ...counts, error: report.errors.length })
      .map(([key, value]) => `${key}=${value}`)
      .join(" "),
);
for (const error of report.errors) console.error(error);
if (report.errors.length > 0) process.exitCode = 1;
