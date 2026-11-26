#!/usr/bin/env node
// 黄金校验（只读）：变换树（上游某版本经 transform 后的「期望 Drora 形态」）× 本仓某提交 全树逐件对账。
// 沿用 docs/upstream/zcode-v3.16.1-golden.md 的方法：全树比对，残差必须全部可归入「已记录的有意分歧」。
// 口径与 01 分类器一致：文本做 BOM 剥离 + CRLF→LF 后比较，二进制按字节。
//
// 用法：node golden-compare.mjs --tree <变换树目录> --ours-ref <git-ref> [--repo <cwd>] [--out-tsv <path>] [--require-executable <path> ...]
// 输出：SAME（逐件等价）/ DIFF（内容不同，附中段行数）/ UPSTREAM-ONLY（变换树有、本仓无）/ DRORA-ONLY（本仓有、变换树无）
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const getArg = (n) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const TREE = getArg("tree");
const OURS = getArg("ours-ref");
const REPO = getArg("repo") ?? process.cwd();
const OUT = getArg("out-tsv");
const executablePaths = args.flatMap((arg, index) => {
  if (arg !== "--require-executable") return [];
  const file = args[index + 1];
  if (!file || file.startsWith("--")) throw new Error("--require-executable 缺少路径");
  return [file];
});
if (!TREE || !OURS) {
  console.error(
    "用法: golden-compare.mjs --tree <dir> --ours-ref <ref> [--repo <cwd>] [--out-tsv <path>] [--require-executable <path> ...]",
  );
  process.exit(2);
}
const git = (argv, input) =>
  execFileSync("git", argv, { cwd: REPO, maxBuffer: 1024 * 1024 * 1024, input });

const walk = (dir, base = "") => {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = base ? `${base}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...walk(path.join(dir, e.name), rel));
    else out.push(rel);
  }
  return out;
};
const treeFiles = new Map(walk(TREE).map((r) => [r, path.join(TREE, r)]));

const ours = new Map();
for (const rec of git(["ls-tree", "-r", "-z", OURS]).toString("utf8").split("\0")) {
  if (!rec) continue;
  const t = rec.indexOf("\t");
  const [mode, type, oid] = rec.slice(0, t).split(" ");
  if (type === "blob") ours.set(rec.slice(t + 1), { mode, oid });
}
// 内容相同仍可能丢可执行位。指定路径额外从集成提交验 Git mode，兼容 core.filemode=false。
const modeErrors = executablePaths.flatMap((file) => {
  const mode = ours.get(file)?.mode ?? "缺失";
  if (!treeFiles.has(file)) return [`${file}: 变换树缺失`];
  if (mode !== "100755") return [`${file}: Git mode ${mode}，应为 100755`];
  return [];
});
if (modeErrors.length) {
  for (const error of modeErrors) console.error(error);
  process.exit(1);
}
const common = [...treeFiles.keys()].filter((p) => ours.has(p));
const blobs = new Map();
{
  const out = git(["cat-file", "--batch"], common.map((p) => ours.get(p).oid).join("\n") + "\n");
  let cur = 0;
  while (cur < out.length) {
    const nl = out.indexOf(0x0a, cur);
    const [oid, type, size] = out.subarray(cur, nl).toString("utf8").split(" ");
    const n = Number(size);
    if (type !== "missing") blobs.set(oid, out.subarray(nl + 1, nl + 1 + n));
    cur = nl + 1 + n + 1;
  }
}
const isTextBuf = (buf) => {
  for (const b of buf.subarray(0, 4096)) if (b === 0) return false;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(buf);
    return true;
  } catch {
    return false;
  }
};
const normText = (buf) => {
  let s = buf.toString("utf8");
  if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);
  return Buffer.from(s.replace(/\r\n/g, "\n").replace(/\r/g, "\n"), "utf8");
};
const same = (a, b) => {
  if (!Buffer.compare(a, b)) return true;
  if (isTextBuf(a) && isTextBuf(b)) return !Buffer.compare(normText(a), normText(b));
  return false;
};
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
let same_ = 0;
for (const p of common) {
  const t = fs.readFileSync(treeFiles.get(p));
  const o = blobs.get(ours.get(p).oid);
  if (same(t, o)) {
    same_++;
    continue;
  }
  rows.push(["DIFF", isTextBuf(t) && isTextBuf(o) ? midMax(t, o) : "bin", p]);
}
for (const p of treeFiles.keys()) if (!ours.has(p)) rows.push(["UPSTREAM-ONLY", 0, p]);
for (const p of ours.keys()) if (!treeFiles.has(p)) rows.push(["DRORA-ONLY", 0, p]);

const by = rows.reduce((m, r) => ((m[r[0]] = (m[r[0]] ?? 0) + 1), m), {});
const top2 = (p) => p.split("/").slice(0, 2).join("/");
const diffByArea = rows
  .filter((r) => r[0] === "DIFF")
  .reduce((m, r) => ((m[top2(r[2])] = (m[top2(r[2])] ?? 0) + 1), m), {});
console.log(
  JSON.stringify(
    {
      tree: TREE,
      ours: OURS,
      upstreamTreeFiles: treeFiles.size,
      oursFiles: ours.size,
      universe: new Set([...treeFiles.keys(), ...ours.keys()]).size,
      SAME: same_,
      ...by,
      equivalenceRate: `${((same_ / new Set([...treeFiles.keys(), ...ours.keys()]).size) * 100).toFixed(2)}%`,
      DIFFByAreaTop: Object.entries(diffByArea)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 15),
    },
    null,
    1,
  ),
);
if (OUT) {
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, rows.map((r) => r.join("\t")).join("\n") + "\n");
}
