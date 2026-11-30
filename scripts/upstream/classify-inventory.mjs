#!/usr/bin/env node
// 清单分类器（重建稿）：对上游 BASE→THEIRS 的全部变更路径，按「Drora 现状 × 变换基线 × 变换目标」逐文件定桶。
//
// 背景：v3.18.0 轮的逐文件分类器 classify-inventory.mjs 位于 D:\workspace\tmp\upstream-v3.18.0\，
// 不在仓库内（docs/upstream-v3.18.0-diff-2026-11-11/01-merge-inventory.md §0）。本文件按该文档
// §0「方法与口径」与 §1「10 桶 × 处置」的定义重建，输出同构的 6 列 TSV：
//   bucket  status  upstreamPath  droraPath  droraDivergeLines  upstreamChangeLines
// 并已用 v3.18.0 轮的输入（base=a9fe401ee / theirs=b95ebaffe / ours=4c9be763b）对已提交 TSV 做回归校验。
//
// 桶定义（01-merge-inventory.md §1）：
//   FAST-FORWARD  上游 M，Drora 与基线仅品牌差异（ours ≡ transform(base)，BOM 剥离 + CRLF→LF 后比较）
//   ALREADY       上游 M 但 Drora 现状已与目标变换后一致（ours ≡ transform(theirs)）
//   MOD-ABSENT    上游 M 但 Drora 已删除该文件
//   THREE-WAY     上游 M × Drora 真分叉
//   NEW-TEXT / NEW-VERBATIM / NEW-BINARY   上游 A 且 Drora 无对应（按 zone / 二进制细分）
//   NEW-CUA-LIMITED                        上游 A 落 cua-limited 还原权威区（重建稿新增桶；v3.18.0 轮为 0 行。
//                                          merge-dryrun 对该区一律判 zone-decision，不计入机械面）
//   NEW-COLLISION  上游 A 但 Drora 同路径已有文件（且内容不等）
//   DEL-FOLLOW    上游 D，Drora 侧仅品牌差异
//   DEL-KEEP      上游 D 但 Drora 侧有真分叉内容
//   DEL-ALREADY   上游 D 且 Drora 侧本就没有
// 行数口径：裁剪公共前后缀后「中段行数」取两侧最大（近似值，仅用于排序分层，非精确 diff 行数）。
//
// 用法：
//   node classify-inventory.mjs --base-ref <sha> --theirs-ref <sha> --base-dir <dir> --theirs-dir <dir> \
//        [--ours-ref HEAD] [--out-tsv <path>] [--out-md <path>] [--repo <cwd>]
// ours 一律读 git 对象（不读工作树），脏工作区不影响结果。

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { mapRelPath, zoneOf } from "./transform-upstream-tree.mjs";

const args = process.argv.slice(2);
const getArg = (n) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const BASE_REF = getArg("base-ref");
const THEIRS_REF = getArg("theirs-ref");
const baseDir = getArg("base-dir");
const theirsDir = getArg("theirs-dir");
const OURS_REF = getArg("ours-ref") ?? "HEAD";
const OUT_TSV = getArg("out-tsv");
const OUT_MD = getArg("out-md");
const repo = getArg("repo") ?? process.cwd();
for (const [k, v] of Object.entries({ BASE_REF, THEIRS_REF, baseDir, theirsDir, OUT_TSV })) {
  if (!v) {
    console.error(
      `用法: classify-inventory.mjs --base-ref <sha> --theirs-ref <sha> --base-dir <dir> --theirs-dir <dir> --out-tsv <path> [--ours-ref HEAD] [--out-md <path>]（缺 ${k}）`,
    );
    process.exit(2);
  }
}
if (fs.realpathSync(baseDir) === fs.realpathSync(theirsDir)) {
  console.error("拒绝执行：--base-dir 与 --theirs-dir 指向同一目录");
  process.exit(2);
}
const git = (argv, input) =>
  execFileSync("git", argv, { cwd: repo, maxBuffer: 1024 * 1024 * 1024, input }); // 不传 encoding → 返回 Buffer

// 上游变更清单（zcode 命名空间；-z 避免非 ASCII 路径被引号转义）
const raw = git(["diff", "--name-status", "--no-renames", "-z", BASE_REF, THEIRS_REF])
  .toString("utf8")
  .split("\0")
  .filter(Boolean);
const changes = [];
for (let i = 0; i < raw.length; i += 2) changes.push({ status: raw[i], upstreamPath: raw[i + 1] });

// ours：git 对象层
const oursTree = new Map();
for (const rec of git(["ls-tree", "-r", "-z", OURS_REF]).toString("utf8").split("\0")) {
  if (!rec) continue;
  const t = rec.indexOf("\t");
  const [, type, oid] = rec.slice(0, t).split(" ");
  if (type === "blob") oursTree.set(rec.slice(t + 1), oid);
}
const wanted = [
  ...new Set(
    changes
      .map((c) =>
        zoneOf(c.upstreamPath) === "cua-limited" ? c.upstreamPath : mapRelPath(c.upstreamPath),
      )
      .filter((p) => oursTree.has(p)),
  ),
];
const oursBlob = new Map();
if (wanted.length) {
  const out = git(["cat-file", "--batch"], wanted.map((p) => oursTree.get(p)).join("\n") + "\n");
  let cur = 0;
  while (cur < out.length) {
    const nl = out.indexOf(0x0a, cur);
    const [oid, type, size] = out.subarray(cur, nl).toString("utf8").split(" ");
    const n = Number(size);
    if (type !== "missing") oursBlob.set(oid, out.subarray(nl + 1, nl + 1 + n));
    cur = nl + 1 + n + 1;
  }
}

// A/M/D 各自只读必需的变换侧。此前缺失路径会被算进正常桶，掩盖损坏的输入树。
const requiredFile = (dir, rel) => fs.readFileSync(path.join(dir, rel));
// 与 merge-dryrun.mjs / 01 分类器同口径：BOM 剥离 + CRLF→LF；仅文本参与归一化比较。
const normText = (buf) => {
  let s = buf.toString("utf8");
  if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);
  return Buffer.from(s.replace(/\r\n/g, "\n").replace(/\r/g, "\n"), "utf8");
};
const isTextBuf = (buf) => {
  for (const b of buf.subarray(0, 4096)) if (b === 0) return false;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(buf);
    return true;
  } catch {
    return false;
  }
};
const sameBuf = (a, b) => {
  if (!a || !b) return false;
  if (!Buffer.compare(a, b)) return true;
  if (isTextBuf(a) && isTextBuf(b)) return !Buffer.compare(normText(a), normText(b));
  return false;
};
// 裁剪公共前后缀后的中段行数，取两侧最大（01-merge-inventory.md §0 近似口径）。
const midMax = (a, b) => {
  const la = normText(a).toString("utf8").split("\n");
  const lb = normText(b).toString("utf8").split("\n");
  const n = Math.min(la.length, lb.length);
  let p = 0;
  while (p < n && la[p] === lb[p]) p++;
  let s = 0;
  while (s < n - p && la[la.length - 1 - s] === lb[lb.length - 1 - s]) s++;
  return Math.max(la.length - p - s, lb.length - p - s);
};

const rows = [];
for (const { status, upstreamPath } of changes) {
  const zone = zoneOf(upstreamPath);
  const droraPath = zone === "cua-limited" ? upstreamPath : mapRelPath(upstreamPath);
  const theirs = status === "A" || status === "M" ? requiredFile(theirsDir, droraPath) : null;
  const base = status === "D" || status === "M" ? requiredFile(baseDir, droraPath) : null;
  const ours = oursTree.has(droraPath) ? (oursBlob.get(oursTree.get(droraPath)) ?? null) : null;
  let bucket = "";
  let diverge = 0;
  let upstream = 0;
  if (status === "M") {
    if (!ours) {
      bucket = "MOD-ABSENT";
      diverge = -1;
      upstream = midMax(base, theirs);
    } else if (sameBuf(ours, theirs)) {
      bucket = "ALREADY";
    } else if (sameBuf(ours, base)) {
      bucket = "FAST-FORWARD";
      upstream = midMax(base, theirs);
    } else {
      bucket = "THREE-WAY";
      diverge = midMax(ours, base);
      upstream = midMax(base, theirs);
    }
  } else if (status === "A") {
    diverge = -1;
    if (ours) bucket = sameBuf(ours, theirs) ? "ALREADY" : "NEW-COLLISION";
    else if (zone === "verbatim") bucket = "NEW-VERBATIM";
    else if (zone === "cua-limited")
      bucket = "NEW-CUA-LIMITED"; // 还原权威区新增：merge-dryrun 判 zone-decision，非机械面
    else if (!isTextBuf(theirs)) bucket = "NEW-BINARY";
    else bucket = "NEW-TEXT";
  } else if (status === "D") {
    if (!ours) bucket = "DEL-ALREADY";
    else if (sameBuf(ours, base)) bucket = "DEL-FOLLOW";
    else {
      bucket = "DEL-KEEP";
      diverge = midMax(ours, base);
    }
  } else {
    bucket = `UNHANDLED-${status}`;
    diverge = -1;
  }
  rows.push({ bucket, status, upstreamPath, droraPath, diverge, upstream, zone });
}

fs.mkdirSync(path.dirname(OUT_TSV), { recursive: true });
fs.writeFileSync(
  OUT_TSV,
  "bucket\tstatus\tupstreamPath\tdroraPath\tdroraDivergeLines\tupstreamChangeLines\n" +
    rows
      .map(
        (r) =>
          `${r.bucket}\t${r.status}\t${r.upstreamPath}\t${r.droraPath}\t${r.diverge}\t${r.upstream}`,
      )
      .join("\n") +
    "\n",
);
const count = (key) =>
  Object.fromEntries(
    [...rows.reduce((m, r) => m.set(r[key], (m.get(r[key]) ?? 0) + 1), new Map())].sort(
      (a, b) => b[1] - a[1],
    ),
  );
const byBucket = count("bucket");
const mechanical =
  (byBucket["FAST-FORWARD"] ?? 0) +
  (byBucket["NEW-TEXT"] ?? 0) +
  (byBucket["NEW-VERBATIM"] ?? 0) +
  (byBucket["NEW-BINARY"] ?? 0) +
  (byBucket["DEL-FOLLOW"] ?? 0) +
  (byBucket["ALREADY"] ?? 0) +
  (byBucket["DEL-ALREADY"] ?? 0);
const manual =
  (byBucket["THREE-WAY"] ?? 0) +
  (byBucket["DEL-KEEP"] ?? 0) +
  (byBucket["MOD-ABSENT"] ?? 0) +
  (byBucket["NEW-COLLISION"] ?? 0) +
  (byBucket["NEW-CUA-LIMITED"] ?? 0);
const tw = rows.filter((r) => r.bucket === "THREE-WAY");
const threeWayLayers = {
  hard_both_gt_100: 0,
  mid_diverge_le_100: 0,
  mid_upstream_le_20: 0,
  easy_diverge_le_10_upstream_le_50: 0,
  other: 0,
};
for (const { diverge, upstream } of tw) {
  if (diverge > 100 && upstream > 100) threeWayLayers.hard_both_gt_100++;
  else if (diverge <= 10 && upstream <= 50) threeWayLayers.easy_diverge_le_10_upstream_le_50++;
  else if (diverge <= 100) threeWayLayers.mid_diverge_le_100++;
  else if (upstream <= 20) threeWayLayers.mid_upstream_le_20++;
  else threeWayLayers.other++;
}
const summary = {
  base: BASE_REF,
  theirs: THEIRS_REF,
  ours: OURS_REF,
  total: rows.length,
  byStatus: count("status"),
  byBucket,
  mechanical,
  manual,
  threeWayLayers,
};
console.log(JSON.stringify(summary, null, 1));
if (OUT_MD) {
  const top = [...tw].sort((a, b) => b.diverge - a.diverge).slice(0, 40);
  fs.writeFileSync(
    OUT_MD,
    [
      `# 合并清单摘要（${THEIRS_REF.slice(0, 9)}）`,
      "",
      `- base=\`${BASE_REF}\` / theirs=\`${THEIRS_REF}\` / ours=\`${OURS_REF}\`（git 对象层）`,
      `- 变更总数 **${rows.length}**（M ${summary.byStatus.M ?? 0} / A ${summary.byStatus.A ?? 0} / D ${summary.byStatus.D ?? 0}，零 rename 配对口径）`,
      `- 机械面 ${mechanical} / 人工面 ${manual}`,
      "",
      "| 桶 | 数量 |",
      "|---|---|",
      ...Object.entries(byBucket).map(([k, v]) => `| ${k} | ${v} |`),
      "",
      "## THREE-WAY Top 40（Drora 分叉行 | 上游改动行 | Drora 路径）",
      "",
      "```",
      ...top.map((r) => `${r.diverge} | ${r.upstream} | ${r.droraPath}`),
      "```",
      "",
    ].join("\n"),
  );
}
