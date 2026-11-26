import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export function readFileIfPresent(file) {
  try {
    return fs.readFileSync(file);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return null;
  }
}

function normalizeText(buffer) {
  if (buffer.subarray(0, 4096).includes(0)) return buffer;
  let content;
  try {
    content = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    return buffer;
  }
  return Buffer.from(content.replace(/\r\n?/g, "\n"), "utf8");
}

export const sameContent = (a, b) => a.equals(b) || normalizeText(a).equals(normalizeText(b));

export function mergeFile(ours, base, theirs) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "upstream-merge-"));
  try {
    const files = ["ours", "base", "theirs"].map((name) => path.join(tmp, name));
    // 与预演共用归一化和错误判定，避免 CRLF 触发整文件假冲突或 Git 故障被认成干净合并。
    for (const [index, buffer] of [ours, base, theirs].entries()) {
      fs.writeFileSync(files[index], normalizeText(buffer));
    }
    try {
      const content = execFileSync(
        "git",
        ["merge-file", "-L", "ours", "-L", "base", "-L", "theirs", "-p", ...files],
        { maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] },
      );
      return { content, hunks: 0 };
    } catch (error) {
      const hunks = (error.stdout?.toString("utf8").match(/^<<<<<<< ours$/gm) ?? []).length;
      if (error.status > 0 && error.status <= 127 && hunks > 0) {
        return { content: error.stdout, hunks };
      }
      throw error;
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

export const decisionOutcomes = new Set([
  "zone-decision",
  "delete-decision",
  "theirs-modify-ours-deleted",
  "new-collision",
  "already-present",
]);
