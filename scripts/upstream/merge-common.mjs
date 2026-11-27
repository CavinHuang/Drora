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
  // 修复原因（2026-11-27，v4.0.0 合并的 S5 预演实测）：重跑预演时，前面的段已经把 theirs 落位的路径
  // 会以 ours==theirs≠base 走到这里。git merge-file 对含 NUL 字节的文件（测试夹具里嵌 NUL 很常见）
  // 一律按二进制拒绝并返回 255，此前整个预演就此中止
  // （apps/drora-cli/packages/bootstrap/tests/workflow-git-world-read-real.test.ts）。
  // ours 与 theirs 相同就没有可合并的分歧，直接保留。
  if (sameContent(ours, theirs)) return { content: ours, hunks: 0 };
  // 真正的二进制三方分歧 git 合并不了：给出明确错误，而不是把 git 的 255 当成未知故障透传。
  for (const [side, buffer] of [["ours", ours], ["base", base], ["theirs", theirs]]) {
    if (buffer.includes(0)) {
      throw new Error(`二进制文件无法三方合并，需要人工裁决（${side} 一侧含 NUL 字节）`);
    }
  }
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
