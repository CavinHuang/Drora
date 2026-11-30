#!/usr/bin/env node
// 重生成上游准入快照。files 冻结集成树的 mode/blob，仍匹配的旧条目结转。
// historicalFiles 另冻结仍与官方历史条目或旧准入精确匹配的内容。
// 用法: node scripts/upstream/regenerate-architecture-snapshot.mjs [--upstream <sha>]
//       [--segment-base <集成基线>] [--previous-ref <段前提交>] [--tree <commit>] [--write]
// --tree 省略时使用 index，--write 省略时只报告。

import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { transformContent, mapRelPath, zoneOf } from "./transform-upstream-tree.mjs";

const execFileAsync = promisify(execFile);
const cwd = process.cwd();

const arg = (n) => {
  const i = process.argv.indexOf(`--${n}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const UPSTREAM = arg("upstream") ?? "v4.0.0";
const SEGMENT_BASE = arg("segment-base");
if (process.argv.includes("--segment-base") && (!SEGMENT_BASE || SEGMENT_BASE.startsWith("--"))) {
  throw new Error("--segment-base 缺少集成基线提交");
}
const PREVIOUS_REF = arg("previous-ref") ?? "HEAD";
if (PREVIOUS_REF.startsWith("--") || process.argv.at(-1) === "--previous-ref") {
  throw new Error("--previous-ref 缺少段前提交");
}
const TREE = arg("tree");
const WRITE = process.argv.includes("--write");
const SNAPSHOT_PATH = "scripts/architecture/upstream-snapshot.json";

// —— 与 transform-upstream-tree.mjs transformTree 的分类逻辑逐字对齐（未导出，原地复制；
// 源文件为唯一权威，改动须先改 specs/drora-rename.md 再同步两处）——
const BINARY_EXT = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".ico",
  ".icns",
  ".webp",
  ".avif",
  ".bmp",
  ".woff",
  ".woff2",
  ".ttf",
  ".otf",
  ".eot",
  ".node",
  ".dll",
  ".dylib",
  ".so",
  ".exe",
  ".bin",
  ".wasm",
  ".zip",
  ".gz",
  ".tgz",
  ".7z",
  ".tar",
  ".br",
  ".xz",
  ".mp4",
  ".webm",
  ".mov",
  ".mp3",
  ".wav",
  ".ogg",
  ".flac",
  ".aac",
  ".pdf",
  ".docx",
  ".xlsx",
  ".pptx",
  ".jar",
  ".class",
  ".pkl",
  ".onnx",
]);
function isTransformableText(buf, filename) {
  if (BINARY_EXT.has(path.extname(filename).toLowerCase())) return false;
  for (const b of buf.subarray(0, 4096)) if (b === 0) return false;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    return false;
  }
  return true;
}

const gitBlobSha = (buf) =>
  createHash("sha1").update(`blob ${buf.length}\0`).update(buf).digest("hex");

// 1) 上游树清单 → 转换树路径集 + 转换后内容的 git blob SHA（内容比对仅用于审计报告）
const lsTree = await execFileAsync("git", ["ls-tree", "-r", "-z", UPSTREAM], {
  cwd,
  maxBuffer: 256 * 1024 * 1024,
});
const upstreamEntries = [];
for (const record of lsTree.stdout.split("\0")) {
  if (!record) continue;
  const info = record.slice(0, record.indexOf("\t"));
  const rel = record.slice(record.indexOf("\t") + 1);
  const [mode, type, oid] = info.split(" ");
  // transformTree 只走 readdirSync 的 isFile；symlink/gitlink 不进转换树，保持一致跳过。
  if (type !== "blob" || mode === "120000") continue;
  upstreamEntries.push({ mode, oid, rel });
}

const converted = new Map(); // mappedPath -> { contentSha }
const needsRead = [];
const upstreamByPath = new Map();
for (const entry of upstreamEntries) {
  const zone = zoneOf(entry.rel);
  const binaryExt = BINARY_EXT.has(path.extname(entry.rel).toLowerCase());
  const mapped = zone === "cua-limited" ? entry.rel : mapRelPath(entry.rel);
  if (converted.has(mapped)) throw new Error(`转换路径冲突: ${mapped}`);
  upstreamByPath.set(entry.rel, { ...entry, mapped });
  if (zone === "verbatim" || binaryExt) converted.set(mapped, { contentSha: entry.oid });
  else {
    converted.set(mapped, {});
    needsRead.push({ ...entry, zone, mapped });
  }
}

const child = spawn("git", ["cat-file", "--batch"], { cwd, stdio: ["pipe", "pipe", "pipe"] });
const stdoutChunks = [];
let stdoutLen = 0;
let stderrText = "";
child.stdout.on("data", (c) => {
  stdoutChunks.push(c);
  stdoutLen += c.length;
});
child.stderr.on("data", (c) => {
  stderrText += c.toString("utf8");
});
const feed = needsRead.map((entry) => `${entry.oid}\n`).join("");
child.stdin.write(feed);
child.stdin.end();
await new Promise((resolve, reject) => {
  child.on("error", reject);
  child.on("close", (code, signal) =>
    code === 0
      ? resolve()
      : reject(new Error(`git cat-file --batch failed (${signal ?? code}): ${stderrText}`)),
  );
});
const stdoutBuf = Buffer.concat(stdoutChunks, stdoutLen);
let cursor = 0;
const oidToContent = new Map();
let parsedRecords = 0;
while (cursor < stdoutBuf.length) {
  const headerEnd = stdoutBuf.indexOf(0x0a, cursor);
  if (headerEnd < 0) break;
  const header = stdoutBuf.subarray(cursor, headerEnd).toString("utf8");
  cursor = headerEnd + 1;
  const [oid, type, sizeText] = header.split(" ");
  if (!oid || !type || type === "missing") throw new Error(`cat-file 缺对象: ${header}`);
  const size = Number(sizeText);
  const content = stdoutBuf.subarray(cursor, cursor + size);
  cursor += size + 1;
  oidToContent.set(oid, content);
  parsedRecords += 1;
}
// 请求行数=输出记录数；Map 以 oid 去重（空文件/相同内容多路径共享 blob）。
if (parsedRecords !== needsRead.length) {
  throw new Error(`blob 读取不完整: ${parsedRecords}/${needsRead.length}`);
}
for (const { oid, zone, mapped } of needsRead) {
  const buf = oidToContent.get(oid);
  let out;
  if (isTransformableText(buf, mapped)) {
    if (zone === "normal") out = Buffer.from(transformContent(buf.toString("utf8")), "utf8");
    else out = Buffer.from(buf.toString("utf8").replaceAll("@zcode/", "@drora/"), "utf8");
  } else {
    out = buf; // NUL/非 UTF-8 文本 → 逐字保留（与 transformTree 的 binary 分支一致）
  }
  converted.get(mapped).contentSha = gitBlobSha(out);
}

// 2) 本仓文件清单（index stage-0，或 --tree 指定提交树）
const indexEntries = new Map(); // path -> `mode blob`
if (TREE) {
  const { stdout } = await execFileAsync("git", ["ls-tree", "-r", "-z", TREE], {
    cwd,
    maxBuffer: 256 * 1024 * 1024,
  });
  for (const record of stdout.split("\0")) {
    if (!record) continue;
    const info = record.slice(0, record.indexOf("\t"));
    const file = record.slice(record.indexOf("\t") + 1);
    const [mode, , oid] = info.split(" ");
    indexEntries.set(file, `${mode} ${oid}`);
  }
} else {
  const { stdout } = await execFileAsync("git", ["ls-files", "--stage", "-z"], {
    cwd,
    maxBuffer: 256 * 1024 * 1024,
  });
  for (const record of stdout.split("\0")) {
    if (!record) continue;
    const separator = record.indexOf("\t");
    const file = record.slice(separator + 1);
    const [mode, blob, stage] = record.slice(0, separator).split(" ");
    if (stage !== "0") continue;
    indexEntries.set(file, `${mode} ${blob}`);
  }
}

// 3) files = 转换树路径 ∩ 本仓清单（本仓 blob）+ 上一代快照未改动条目结转
// apply 可能已将工作树中的快照写成冲突稿，必须从已提交的段前版本结转。
const { stdout: previousCommit } = await execFileAsync(
  "git",
  ["rev-parse", "--verify", "--end-of-options", `${PREVIOUS_REF}^{commit}`],
  { cwd },
);
const { stdout: previousJson } = await execFileAsync(
  "git",
  ["show", `${previousCommit.trim()}:${SNAPSHOT_PATH}`],
  { cwd, maxBuffer: 64 * 1024 * 1024 },
);
const previous = JSON.parse(previousJson);
const prevFiles = new Map(Object.entries(previous.files));
const files = Object.create(null);
const carryOver = [];
for (const [file, entry] of indexEntries) {
  if (converted.has(file)) files[file] = entry;
  else if (prevFiles.get(file) === entry) {
    files[file] = entry;
    carryOver.push(file);
  }
}

// 4) 以集成段实际起点与终点计算净新增，避免钉死上一轮提交或纳入段外自研路径。
const segAdded = new Set();
if (SEGMENT_BASE) {
  const { stdout: resolved } = await execFileAsync(
    "git",
    ["rev-parse", "--verify", "--end-of-options", `${SEGMENT_BASE}^{commit}`],
    { cwd },
  );
  const { stdout } = await execFileAsync(
    "git",
    [
      "diff",
      ...(TREE ? [] : ["--cached"]),
      "--no-renames",
      "--name-only",
      "-z",
      "--diff-filter=A",
      resolved.trim(),
      ...(TREE ? [TREE] : []),
      "--",
    ],
    { cwd, maxBuffer: 256 * 1024 * 1024 },
  );
  for (const file of stdout.split("\0")) if (file) segAdded.add(file);
}
const prevIntroduced = new Set(previous.introduced);
const introduced = Object.keys(files)
  .filter((file) => prevIntroduced.has(file) || segAdded.has(file))
  .sort();

// 官方的历史表独立于 files，能覆盖 introduced 之外的候选。只为已冻结且仍
// 精确匹配的内容迁移资格，避免把集成冲突裁决或本地修改写成官方历史文件。
let officialSnapshot = {};
if (upstreamByPath.has(SNAPSHOT_PATH)) {
  const { stdout } = await execFileAsync("git", ["show", `${UPSTREAM}:${SNAPSHOT_PATH}`], {
    cwd,
    maxBuffer: 64 * 1024 * 1024,
  });
  officialSnapshot = JSON.parse(stdout);
}
const historical = new Map();
for (const [file, entry] of Object.entries(previous.historicalFiles ?? {})) {
  if (indexEntries.get(file) === entry) historical.set(file, entry);
}
for (const [file, original] of Object.entries(officialSnapshot.historicalFiles ?? {})) {
  const entry = upstreamByPath.get(file);
  if (!entry || original !== `${entry.mode} ${entry.oid}`) continue;
  const translated = `${entry.mode} ${converted.get(entry.mapped).contentSha}`;
  if (indexEntries.get(entry.mapped) === translated) historical.set(entry.mapped, translated);
}
const historicalFiles = Object.fromEntries(
  [...historical.keys()].sort().map((file) => [file, historical.get(file)]),
);

// 5) D07 差异审计摘要：官方快照路径增删、introduced 增删、内容与转换树分叉的路径（仅报告）
const upstreamPathsAdded = [...converted.keys()].filter((f) => files[f] && !prevFiles.has(f));
const upstreamPathsDropped = [...prevFiles.keys()].filter(
  (f) => !converted.has(f) && !carryOver.includes(f),
);
const introducedAdded = introduced.filter((f) => !prevIntroduced.has(f));
const introducedDropped = [...prevIntroduced].filter((f) => !introduced.includes(f));
const divergent = Object.keys(files).filter(
  (f) => converted.has(f) && converted.get(f).contentSha !== files[f].split(" ")[1],
);

const summary = {
  upstream: UPSTREAM,
  index: TREE ?? "index",
  segmentBase: SEGMENT_BASE ?? null,
  previousRef: previousCommit.trim(),
  upstreamFiles: upstreamEntries.length,
  convertedPaths: converted.size,
  indexFiles: indexEntries.size,
  filesEntries: Object.keys(files).length,
  introducedEntries: introduced.length,
  historicalFilesEntries: historical.size,
  previous: { files: prevFiles.size, introduced: previous.introduced.length },
  diff: {
    upstreamPathsAdded: upstreamPathsAdded.length,
    upstreamPathsDropped: upstreamPathsDropped.length,
    carryOverFromPrevious: carryOver.length,
    introducedAdded: introducedAdded.length,
    introducedDropped: introducedDropped.length,
    contentDivergentFromConvertedUpstream: divergent.length,
  },
  carryOverFromPrevious: carryOver,
  upstreamPathsDroppedSample: upstreamPathsDropped.slice(0, 20),
  introducedDropped: introducedDropped,
  introducedAdded,
  // 段提交新增但未进白名单的路径（Drora 自研挂载点或上游已删路径）——这些是
  // unmanaged-new-file 可能继续命中的残留，需 architecture-policy 例外或模块登记承接。
  segAddedNotAdmitted: [...segAdded].filter((f) => !files[f]).sort(),
};
console.log(JSON.stringify(summary, null, 2));

if (WRITE) {
  // 显式排序键：JS 对象会把纯数字键前置，git 路径序不能直接当 JSON 键序。
  const sortedFiles = Object.fromEntries(
    Object.keys(files)
      .sort()
      .map((k) => [k, files[k]]),
  );
  const payload = { version: 1, files: sortedFiles, historicalFiles, introduced };
  await writeFile(path.join(cwd, SNAPSHOT_PATH), `${JSON.stringify(payload, null, 2)}\n`);
  console.log(`written: ${SNAPSHOT_PATH}`);
}
