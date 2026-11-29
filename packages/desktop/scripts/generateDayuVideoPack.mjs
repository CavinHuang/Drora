#!/usr/bin/env node
/**
 * 内置视频动画包「dayu（大肥鱼）」生成器。
 *
 * specs/desktop-pet-video-packs.md §Bundled video built-in：从上游 dsh-pet 的 pinned
 * commit 拉取九状态剪辑，逐片做手写最小 EBML 有界预检（WebM + VP9 + AlphaMode + 正数
 * 尺寸），用 Electron（与产品渲染同源的 Chromium 解码栈）实测 alpha 内容边界得到
 * contentRect，产出 pet.json / anims/*.webm / THIRD-PARTY.md / provenance.json。
 *
 * 用法（在 packages/desktop 下）：
 *   node scripts/generateDayuVideoPack.mjs --dry-run          # 只做计划与既有资产校验，不写
 *   node scripts/generateDayuVideoPack.mjs                    # 拉取并生成 assets/desktop-pets-video/dayu
 *   node scripts/generateDayuVideoPack.mjs --skip-alpha-probe # Electron 不可用时兜底：整帧 contentRect
 *
 * 契约常量出处说明：本脚本是纯 .mjs（plain node 可跑，不 import TS），maxVideoClipBytes /
 * maxVideoClipsPerPack / maxVideoPackBytes / 状态词汇在这里以本地常量镜像 shared 契约；
 * packages/desktop/test/desktopPetDayuBundle.test.ts 负责断言镜像值与 @drora/shared
 * 完全一致（单一出处的漂移守卫放测试，脚本保持无构建依赖）。
 *
 * 素材许可：dsh-pet 代码 MIT，其「大肥鱼」角色素材按 Drora spec 定为 CC BY-NC-SA 4.0
 * （署名-非商业-相同方式共享）；剪辑按字节原样打包（不重编码），THIRD-PARTY.md 随包署名。
 */

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import path from "node:path";
import process from "node:process";
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
// EBML 解析/合成夹具域（自本文件拆出；契约镜像上限由调用方显式传入，保持单一出处）。
import { validateClipBytes } from "./dayuWebmEbml.mjs";

// ---------------------------------------------------------------------------
// 固定来源与状态映射（specs/desktop-pet-video-packs.md 的九状态表，逐字对应）
// ---------------------------------------------------------------------------

export const SOURCE_REPO_URL = "https://github.com/PC2005-cloud/dsh-pet";
/** 打包固定 commit：生成时必须与来源字节一一对应，provenance.json / THIRD-PARTY.md 落盘。 */
export const PINNED_COMMIT = "572cf0ff68e7ffbe76afe4ba5fd8ae99ec7e0733";
export const UPSTREAM_CLIP_DIRECTORY = "dsh-pet/assets/webm";
/** 本机研究用稀疏克隆（git blob:none，按需懒取 blob）；目录缺失或 HEAD 不符时走网络。 */
export const DEFAULT_CLONE_DIR = "/tmp/dsh-pet-study";
export const DAYU_PACK_ID = "dayu";
/** 仓库侧产物目录：electron-builder 侧按 assets/desktop-pets-video → resources/desktop-pet-packs 镜像。 */
export const ASSETS_RELATIVE_DIR = path.join("assets", "desktop-pets-video");

/**
 * 与 shared 契约镜像的上限与状态词汇（漂移由 desktopPetDayuBundle.test.ts 守卫）。
 * 对应 DESKTOP_PET_CONTRACT 与 DESKTOP_PET_VIDEO_STATES——值必须逐字一致。
 */
export const SCRIPT_CONTRACT_MIRROR = {
  animsDirectory: "anims",
  maxVideoClipBytes: 20 * 1024 * 1024,
  maxVideoClipsPerPack: 9,
  maxVideoPackBytes: 128 * 1024 * 1024,
  videoStates: [
    "idle",
    "running-right",
    "running-left",
    "waving",
    "jumping",
    "failed",
    "waiting",
    "running",
    "review",
  ],
};

/** manifest 元数据（与 DESKTOP_PET_BUILTINS 的 dayu 条目同源；漂移由测试守卫）。 */
export const DAYU_PACK_META = {
  id: DAYU_PACK_ID,
  displayName: "大肥鱼 · 鲸鱼娘",
  nameEn: "Dayu",
};

/**
 * 九状态 → 上游剪辑映射。running-right 复用 running-left 的同一文件 + mirror:true
 * （视频包不在像素里烘焙方向，渲染时 scaleX(-1)，specs/desktop-pet-video-packs.md）。
 * packFile 是打包后的 ASCII 文件名（state 命名），upstream 是仓库内中文名。
 */
export const STATE_SOURCES = [
  { state: "idle", upstream: "待机呼吸休闲", packFile: "idle.webm", mirror: false },
  { state: "running", upstream: "工作状态-忙碌点按", packFile: "running.webm", mirror: false },
  { state: "waiting", upstream: "工作状态-原地踱步张望", packFile: "waiting.webm", mirror: false },
  { state: "review", upstream: "工作状态-雀跃庆祝", packFile: "review.webm", mirror: false },
  { state: "failed", upstream: "工作状态-垂头叹气冒汗", packFile: "failed.webm", mirror: false },
  { state: "waving", upstream: "点击回应-元气挥手", packFile: "waving.webm", mirror: false },
  { state: "jumping", upstream: "点击回应-开心跃动", packFile: "jumping.webm", mirror: false },
  { state: "running-left", upstream: "原地左转奔跑", packFile: "running-left.webm", mirror: false },
  { state: "running-right", upstream: "原地左转奔跑", packFile: "running-left.webm", mirror: true },
];

/** 上游去重后的唯一剪辑（9 状态 8 文件）。 */
export const UNIQUE_CLIPS = [...new Map(STATE_SOURCES.map((s) => [s.packFile, s.upstream]))].map(
  ([packFile, upstream]) => ({ packFile, upstream }),
);

/** Electron 实测 alpha 边界使用的阈值：背景淡灰矩形实测 alpha 1–7，阈值 8 稳定排除。 */
export const ALPHA_BBOX_THRESHOLD = 8;
/** 每片抽样帧数：循环动画的极值覆盖与测量耗时折中（provenance 落盘）。 */
export const ALPHA_PROBE_SAMPLES = 16;

// ---------------------------------------------------------------------------
// manifest / THIRD-PARTY.md / provenance 组装
// ---------------------------------------------------------------------------

const LICENSE_TITLE = "CC BY-NC-SA 4.0 (Attribution-NonCommercial-ShareAlike 4.0 International)";
const LICENSE_URL = "https://creativecommons.org/licenses/by-nc-sa/4.0/";

/** manifest description 里的短署名（settings 行展示该字段，spec：attribution user-visible）。 */
export function buildManifestDescription(commit) {
  return (
    `大肥鱼 whale-girl assets © dsh-pet asset authors, ${LICENSE_TITLE}; ` +
    `source ${SOURCE_REPO_URL} @ ${commit.slice(0, 12)}`
  );
}

/**
 * 组装 pet.json（kind video）：idle 锚点 + 状态映射 + pack 级 contentRect + mirror。
 * animations 由调用方按实际存在的剪辑传入。
 */
export function buildPackManifest({
  animations,
  contentRect,
  description,
  displayName = DAYU_PACK_META.displayName,
  id = DAYU_PACK_META.id,
}) {
  const manifest = {
    kind: "video",
    id,
    displayName,
    description,
    animations,
    mirror: Object.fromEntries(
      STATE_SOURCES.filter((s) => s.mirror && animations[s.state] !== undefined).map((s) => [
        s.state,
        true,
      ]),
    ),
    contentRect,
  };
  if (Object.keys(manifest.mirror).length === 0) delete manifest.mirror;
  return manifest;
}

/** 组装 pack 级 contentRect = 各片实测 bbox 的并集（整数，钳在帧内由调用方校验）。 */
export function unionContentRect(rects) {
  if (!Array.isArray(rects) || rects.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const rect of rects) {
    if (!rect) continue;
    minX = Math.min(minX, rect.x);
    minY = Math.min(minY, rect.y);
    maxX = Math.max(maxX, rect.x + rect.width);
    maxY = Math.max(maxY, rect.y + rect.height);
  }
  if (!Number.isFinite(minX)) return null;
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/** contentRect 是否完整落在帧内且为正（与 shared desktopPetVideoContentRectFits 同义）。 */
export function contentRectFits(rect, videoWidth, videoHeight) {
  return (
    rect.x >= 0 &&
    rect.y >= 0 &&
    rect.width >= 1 &&
    rect.height >= 1 &&
    rect.x + rect.width <= videoWidth &&
    rect.y + rect.height <= videoHeight
  );
}

/** THIRD-PARTY.md 全文：来源、pinned commit、许可要点、重编码视同衍生、逐片清单。 */
export function buildThirdPartyNotice({ commit, clips, generatedAt }) {
  const lines = [];
  lines.push("# Third-party notices — dayu (大肥鱼) bundled video pack");
  lines.push("");
  lines.push("Bundled clips for the `dayu` desktop pet video pack.");
  lines.push("");
  lines.push("## Source");
  lines.push("");
  lines.push(`- Repository: ${SOURCE_REPO_URL}`);
  lines.push(`- Pinned commit: \`${commit}\``);
  lines.push(
    `- Asset directory: \`${UPSTREAM_CLIP_DIRECTORY}/\` (per-clip provenance in \`provenance.json\`)`,
  );
  lines.push(`- Generated: ${generatedAt}`);
  lines.push("");
  lines.push("## License");
  lines.push("");
  lines.push(`The whale-girl (大肥鱼) character clips are licensed **${LICENSE_TITLE}**`);
  lines.push(`(${LICENSE_URL}) by the original dsh-pet asset authors. Upstream states the`);
  lines.push("same terms in its README: code is MIT, the media assets are non-commercial,");
  lines.push("and public redistribution of the assets or derivatives requires attribution");
  lines.push(`to ${SOURCE_REPO_URL}.`);
  lines.push("");
  lines.push("Key terms:");
  lines.push("");
  lines.push("1. **Attribution** — this notice file and the pack manifest description credit");
  lines.push("   the source; do not remove them when redistributing the pack.");
  lines.push("2. **NonCommercial** — the clips may not be used commercially. A commercial");
  lines.push("   Drora distribution must exclude this pack wholesale by setting the");
  lines.push("   `DRORA_EXCLUDE_DESKTOP_PET_VIDEO_PACK=1` build flag (see");
  lines.push("   specs/desktop-pet-video-packs.md §Packaging); without it the pack is");
  lines.push("   staged into app resources at build time.");
  lines.push("3. **ShareAlike** — modifications of these clips must be released under");
  lines.push("   CC BY-NC-SA 4.0 as well. **Re-encoding or transcoding to meet clip bounds");
  lines.push("   counts as modification** and stays covered by this notice.");
  lines.push("");
  lines.push("## Bundled clips");
  lines.push("");
  lines.push("The clips below ship byte-for-byte as published upstream (no re-encode),");
  lines.push("sha256 recorded in `provenance.json`:");
  lines.push("");
  lines.push("| Pack file | Upstream clip | Bytes |");
  lines.push("| --- | --- | --- |");
  for (const clip of clips) {
    lines.push(`| \`anims/${clip.packFile}\` | ${clip.upstream} | ${clip.bytes} |`);
  }
  lines.push("");
  lines.push("Known rendering note: the clips carry a faint (alpha ≤ 7/255) background");
  lines.push("rectangle upstream ships with; Chromium compositing keeps it invisible.");
  lines.push("");
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// 来源解析：本机稀疏克隆（懒取 blob）→ raw.githubusercontent → gh api
// ---------------------------------------------------------------------------

function runCommand(command, args, { timeoutMs = 30_000, binary = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    const chunks = [];
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`${command} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    child.stdout.on("data", (chunk) => chunks.push(chunk));
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      const stdout = Buffer.concat(chunks);
      if (code === 0) resolve(binary ? stdout : stdout.toString("utf8"));
      else reject(new Error(`${command} exited ${code}: ${stderr.trim().slice(0, 400)}`));
    });
  });
}

async function cloneHead(cloneDir) {
  try {
    return (await runCommand("git", ["-C", cloneDir, "rev-parse", "HEAD"])).trim();
  } catch {
    return null;
  }
}

/** pinned commit 的 webm 目录树（blob sha）；不带 -l——blob:none 克隆上 -l 会触发全树 blob 拉取。 */
async function listTreeFromClone(cloneDir) {
  const out = await runCommand("git", [
    "-C",
    cloneDir,
    "ls-tree",
    "-rz",
    PINNED_COMMIT,
    UPSTREAM_CLIP_DIRECTORY,
  ]);
  const entries = new Map();
  for (const record of out.split("\0")) {
    if (!record) continue;
    const match = /^(\d+)\s+blob\s+([0-9a-f]{40})\t(.+)$/s.exec(record);
    if (match) entries.set(match[3], { blob: match[2] });
  }
  return entries;
}

/** 单个 blob 的字节数（ls-tree -l 按路径懒取，只拉这一条）。 */
async function blobSizeFromClone(cloneDir, upstreamName) {
  const out = await runCommand(
    "git",
    [
      "-C",
      cloneDir,
      "ls-tree",
      "-l",
      PINNED_COMMIT,
      "--",
      `${UPSTREAM_CLIP_DIRECTORY}/${upstreamName}.webm`,
    ],
    { timeoutMs: 60_000 },
  );
  const match = /^\d+\s+blob\s+[0-9a-f]{40}\s+(\d+)\t/m.exec(out);
  return match ? Number(match[1]) : null;
}

async function fetchClipFromClone(cloneDir, upstreamName) {
  const tree = await listTreeFromClone(cloneDir);
  const entry = tree.get(`${UPSTREAM_CLIP_DIRECTORY}/${upstreamName}.webm`);
  if (!entry) throw new Error(`clip ${upstreamName}.webm not in pinned tree`);
  // 串行执行：blob:none 克隆里 cat-file 与 ls-tree -l 都可能触发按需 fetch，并发的
  // 两把 git 锁会互踩（fetch/lock 竞争），先取字节再问尺寸。
  // Bugfix：runCommand(command, args, options) 是三参签名，此前把命令数组整体传进
  // command、选项对象传进 args，spawn 收到数组 command 会同步抛 ERR_INVALID_ARG_TYPE，
  // fetch 链第三级（raw → gh api → clone）成为死路；改为字符串命令 + 参数数组。
  const bytes = await runCommand("git", ["-C", cloneDir, "cat-file", "blob", entry.blob], {
    binary: true,
    timeoutMs: 120_000,
  });
  const declaredSize = await blobSizeFromClone(cloneDir, upstreamName);
  return { bytes, via: `clone:${cloneDir}`, declaredSize };
}

async function fetchClipFromRaw(upstreamName) {
  const url = `${SOURCE_REPO_URL.replace("github.com", "raw.githubusercontent.com")}/${PINNED_COMMIT}/${[UPSTREAM_CLIP_DIRECTORY, `${upstreamName}.webm`].map(encodeURIComponent).join("/")}`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`raw fetch ${response.status} for ${upstreamName}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  return { bytes, via: "raw.githubusercontent.com", declaredSize: bytes.length };
}

async function fetchClipFromGhApi(upstreamName) {
  const apiPath = `repos/PC2005-cloud/dsh-pet/contents/${[UPSTREAM_CLIP_DIRECTORY, `${upstreamName}.webm`].map(encodeURIComponent).join("/")}?ref=${PINNED_COMMIT}`;
  const out = await runCommand("gh", ["api", apiPath, "--jq", ".content"], {
    timeoutMs: 120_000,
  });
  const bytes = Buffer.from(out.replace(/\s/g, ""), "base64");
  if (bytes.length === 0) throw new Error(`gh api returned no bytes for ${upstreamName}`);
  return { bytes, via: "gh api contents", declaredSize: bytes.length };
}

/** 逐片取字节：raw → gh api → 克隆，首个成功者胜出；全失败抛错走降级。
 *  raw 优先：本机 blob:none 克隆的首次懒取 cat-file 实测可能返回截断字节（与并发懒取
 *  互踩），声明尺寸交叉校验虽能拒收，但 raw 直接全量下载更稳；克隆只作网络兜底。 */
async function fetchClip(cloneDir, upstreamName, sources) {
  const attempts = [];
  const chain = [];
  if (sources.raw) chain.push(["raw", () => fetchClipFromRaw(upstreamName)]);
  if (sources.gh) chain.push(["gh api", () => fetchClipFromGhApi(upstreamName)]);
  if (sources.clone) chain.push(["clone", () => fetchClipFromClone(cloneDir, upstreamName)]);
  for (const [name, attempt] of chain) {
    try {
      return await attempt();
    } catch (error) {
      attempts.push(`${name}: ${error.message}`);
    }
  }
  throw new Error(`all sources failed for ${upstreamName}\n  ${attempts.join("\n  ")}`);
}

// ---------------------------------------------------------------------------
// Electron alpha 实测：contentRect 与 alpha 证据（与产品渲染同源的 Chromium 解码栈）
// ---------------------------------------------------------------------------

async function resolveElectronBinary(repoRoot) {
  try {
    const require = createRequire(path.join(repoRoot, "package.json"));
    const binary = require("electron");
    if (typeof binary === "string" && existsSync(binary)) return binary;
  } catch {
    /* electron 未安装 */
  }
  return null;
}

/**
 * 生成探针页 + Electron 运行器；返回每片的 union alpha bbox（阈值 ALPHA_BBOX_THRESHOLD）
 * 与 alpha 统计。任何一片失败或超时都按「实测不可用」处理（调用方回退整帧），不抛异常。
 */
async function measureAlphaBounds(electronBinary, clipPaths, { samples }) {
  const workDir = await mkdtemp(path.join(tmpdir(), "drora-dayu-probe-"));
  const runner = path.join(workDir, "probe-main.cjs");
  const page = path.join(workDir, "probe.html");
  const runnerSource = `const { app, BrowserWindow } = require("electron");
app.whenReady().then(() => {
  const win = new BrowserWindow({ show: false });
  let done = false;
  win.webContents.on("console-message", (_e, _l, message) => {
    if (message.startsWith("RES ")) console.log(message);
    if (message === "RES-DONE") { done = true; app.quit(); }
  });
  win.loadFile(${JSON.stringify(page)});
  setTimeout(() => { if (!done) { console.log("PROBE-TIMEOUT"); app.quit(); } }, 150000);
});`;
  const pageSource = `<!doctype html><html><body><video id=v muted preload=auto></video><script>
const CLIPS = ${JSON.stringify(clipPaths)};
const THRESHOLD = ${ALPHA_BBOX_THRESHOLD};
const SAMPLES = ${samples};
const v = document.getElementById("v");
const withTimeout = (promise, ms) => Promise.race([
  promise,
  new Promise((resolve) => setTimeout(() => resolve("timeout"), ms)),
]);
(async () => {
  for (const clip of CLIPS) {
    try {
      v.src = "file://" + clip;
      const load = await withTimeout(
        new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error("decode failed")); }),
        10000,
      );
      if (load === "timeout") throw new Error("video load timed out");
      await new Promise((r) => setTimeout(r, 30));
      const dur = v.duration || 1;
      let box = null;
      let transparent = 0, faintAlpha = 0, opaque = 0;
      for (let s = 0; s < SAMPLES; s++) {
        const t = Math.max(0.01, Math.min(dur - 0.05, (dur * s) / SAMPLES + 0.02));
        const seeked = await withTimeout(
          new Promise((res) => { v.onseeked = res; if (v.currentTime !== t) v.currentTime = t; else res(); }),
          5000,
        );
        if (seeked === "timeout") throw new Error("seek timed out at " + t);
        await new Promise((r) => setTimeout(r, 20));
        const c = document.createElement("canvas");
        c.width = v.videoWidth; c.height = v.videoHeight;
        const ctx = c.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(v, 0, 0);
        const d = ctx.getImageData(0, 0, c.width, c.height).data;
        let minX = c.width, minY = c.height, maxX = -1, maxY = -1;
        for (let y = 0; y < c.height; y++) {
          for (let x = 0; x < c.width; x++) {
            const a = d[(y * c.width + x) * 4 + 3];
            if (a === 0) transparent++;
            else if (a < THRESHOLD) faintAlpha++;
            else if (a === 255) opaque++;
            if (a > THRESHOLD) {
              if (x < minX) minX = x; if (x > maxX) maxX = x;
              if (y < minY) minY = y; if (y > maxY) maxY = y;
            }
          }
        }
        if (maxX >= 0) {
          const next = { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
          box = box ? { x: Math.min(box.x, next.x), y: Math.min(box.y, next.y),
            w: Math.max(box.x + box.w, next.x + next.w) - Math.min(box.x, next.x),
            h: Math.max(box.y + box.h, next.y + next.h) - Math.min(box.y, next.y) } : next;
        }
      }
      console.log("RES " + JSON.stringify({ clip: clip.split("/").pop(), box, transparent, faintAlpha, opaque }));
    } catch (error) {
      console.log("RES " + JSON.stringify({ clip: clip.split("/").pop(), error: String(error && error.message || error) }));
    }
  }
  console.log("RES-DONE");
})();
</script></body></html>`;
  await writeFile(runner, runnerSource);
  await writeFile(page, pageSource);
  const byName = new Map();
  try {
    await new Promise((resolve) => {
      const child = spawn(electronBinary, [runner], { stdio: ["ignore", "pipe", "pipe"] });
      let buffer = "";
      child.stdout.on("data", (chunk) => {
        buffer += chunk;
        for (const line of buffer.split("\n")) {
          if (!line.startsWith("RES ")) continue;
          try {
            const payload = JSON.parse(line.slice(4));
            if (payload.clip) byName.set(payload.clip, payload);
          } catch {
            /* 半行忽略，等下一块拼齐 */
          }
        }
        buffer = buffer.slice(buffer.lastIndexOf("\n") + 1);
      });
      child.on("error", () => resolve());
      child.on("close", () => resolve());
    });
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
  return byName;
}

// ---------------------------------------------------------------------------
// 资产校验（--dry-run 与生成后的回读复用）
// ---------------------------------------------------------------------------

/** 校验 dayu 资产目录；返回问题清单（空数组 = 通过）。 */
export async function auditPackDirectory(packDir, { commit = PINNED_COMMIT } = {}) {
  const problems = [];
  const manifestPath = path.join(packDir, "pet.json");
  if (!existsSync(manifestPath)) {
    problems.push("pet.json missing");
    return problems;
  }
  let manifest;
  try {
    manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  } catch (error) {
    problems.push(`pet.json is not valid JSON: ${error.message}`);
    return problems;
  }
  if (manifest.kind !== "video") problems.push("pet.json kind must be video");
  if (!manifest.animations?.idle) problems.push("pet.json animations.idle anchor missing");
  for (const source of STATE_SOURCES) {
    const rel = manifest.animations?.[source.state];
    if (!rel) {
      problems.push(`${source.state}: state missing from animations`);
      continue;
    }
    if (rel.includes("..") || rel.startsWith("/")) {
      problems.push(`${source.state}: clip path escapes the pack (${rel})`);
      continue;
    }
    const file = path.join(packDir, rel);
    if (!existsSync(file)) {
      problems.push(`${source.state}: clip file missing (${rel})`);
      continue;
    }
    const bytes = await readFile(file);
    if (bytes.length > SCRIPT_CONTRACT_MIRROR.maxVideoClipBytes)
      problems.push(`${source.state}: clip over maxVideoClipBytes`);
    try {
      const header = validateClipBytes(bytes, {
        maxClipBytes: SCRIPT_CONTRACT_MIRROR.maxVideoClipBytes,
      });
      if (header.width <= 0 || header.height <= 0) problems.push(`${source.state}: bad dimensions`);
    } catch (error) {
      problems.push(`${source.state}: ${error.message}`);
    }
  }
  const animsDir = path.join(packDir, SCRIPT_CONTRACT_MIRROR.animsDirectory);
  if (existsSync(animsDir)) {
    let total = 0;
    for (const name of await readdir(animsDir)) {
      total += (await stat(path.join(animsDir, name))).size;
    }
    if (total > SCRIPT_CONTRACT_MIRROR.maxVideoPackBytes)
      problems.push("pack over maxVideoPackBytes");
  }
  const notice = path.join(packDir, "THIRD-PARTY.md");
  if (!existsSync(notice)) problems.push("THIRD-PARTY.md missing");
  else {
    const text = await readFile(notice, "utf8");
    if (!text.includes(commit)) problems.push("THIRD-PARTY.md does not carry the pinned commit");
    if (!text.includes("CC BY-NC-SA 4.0"))
      problems.push("THIRD-PARTY.md lacks the CC BY-NC-SA 4.0 notice");
  }
  return problems;
}

// ---------------------------------------------------------------------------
// 主流程
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const options = {
    dryRun: argv.includes("--dry-run"),
    skipAlphaProbe: argv.includes("--skip-alpha-probe"),
    cloneDir: DEFAULT_CLONE_DIR,
    samples: ALPHA_PROBE_SAMPLES,
  };
  const cloneIndex = argv.indexOf("--clone-dir");
  if (cloneIndex >= 0 && argv[cloneIndex + 1]) options.cloneDir = argv[cloneIndex + 1];
  const samplesIndex = argv.indexOf("--samples");
  if (samplesIndex >= 0 && Number(argv[samplesIndex + 1]) > 0)
    options.samples = Number(argv[samplesIndex + 1]);
  return options;
}

function isMainModule() {
  try {
    return import.meta.url === pathToFileURL(process.argv[1]).href;
  } catch {
    return false;
  }
}

export async function main(argv = process.argv.slice(2)) {
  const options = parseArgs(argv);
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const desktopRoot = path.resolve(scriptDir, "..");
  const repoRoot = path.resolve(desktopRoot, "..", "..");
  const assetsRoot = path.join(desktopRoot, ASSETS_RELATIVE_DIR);
  const packDir = path.join(assetsRoot, DAYU_PACK_ID);

  console.log(`[dayu] source ${SOURCE_REPO_URL} @ ${PINNED_COMMIT}`);

  // --dry-run：只做计划与既有资产体检，不下载全量、不写任何文件。
  if (options.dryRun) {
    const head = await cloneHead(options.cloneDir);
    const cloneUsable = head === PINNED_COMMIT;
    console.log(
      `[dayu] clone ${options.cloneDir}: ${
        cloneUsable
          ? "HEAD matches pinned commit"
          : head
            ? `HEAD ${head.slice(0, 12)} != pinned`
            : "absent (network fallback: raw.githubusercontent / gh api)"
      }`,
    );
    let tree = null;
    if (cloneUsable) tree = await listTreeFromClone(options.cloneDir);
    for (const clip of UNIQUE_CLIPS) {
      const fileName = `${clip.upstream}.webm`;
      const treeEntry = tree?.get(`${UPSTREAM_CLIP_DIRECTORY}/${fileName}`);
      if (!cloneUsable || !treeEntry) {
        console.log(`[dayu]   ${clip.packFile}  <- ${fileName} (source: network)`);
        continue;
      }
      const size = await blobSizeFromClone(options.cloneDir, clip.upstream);
      const sizeNote = size === null ? "size unavailable" : `${Math.round(size / 1024)} KiB`;
      const capNote =
        size !== null && size > SCRIPT_CONTRACT_MIRROR.maxVideoClipBytes ? " OVER CAP" : "";
      const shaNote = treeEntry.blob.slice(0, 8);
      console.log(
        `[dayu]   ${clip.packFile}  <- ${fileName} (${sizeNote}, blob ${shaNote})${capNote}`,
      );
    }
    if (existsSync(packDir)) {
      const problems = await auditPackDirectory(packDir);
      console.log(
        problems.length
          ? `[dayu] existing assets AUDIT FAILED (${problems.length}):\n         - ${problems.join("\n         - ")}`
          : "[dayu] existing assets audit passed",
      );
    } else {
      console.log("[dayu] existing assets: none (dry run only)");
    }
    return { dryRun: true, problems: [] };
  }

  // 生成模式：先备齐并校验全部字节，再原子落盘，失败不留半成品。
  const staging = path.join(assetsRoot, `.dayu-staging-${process.pid}`);
  try {
    await rm(staging, { recursive: true, force: true });
    const generatedAt = new Date().toISOString();
    const head = await cloneHead(options.cloneDir);
    const sources = { clone: head === PINNED_COMMIT, raw: true, gh: true };
    const fetched = new Map();
    for (const clip of UNIQUE_CLIPS) {
      const result = await fetchClip(options.cloneDir, clip.upstream, sources);
      const header = validateClipBytes(result.bytes, {
        maxClipBytes: SCRIPT_CONTRACT_MIRROR.maxVideoClipBytes,
      });
      if (result.declaredSize && result.declaredSize !== result.bytes.length)
        throw new Error(
          `size mismatch for ${clip.upstream}: declared ${result.declaredSize}, got ${result.bytes.length}`,
        );
      fetched.set(clip.packFile, {
        ...result,
        header,
        sha256: createHash("sha256").update(result.bytes).digest("hex"),
      });
      console.log(
        `[dayu] fetched ${clip.upstream}.webm via ${result.via}: ${Math.round(result.bytes.length / 1024)} KiB, ` +
          `${header.width}x${header.height} VP9 AlphaMode=${header.alphaMode}`,
      );
    }
    const dimensionSignatures = [
      ...new Set([...fetched.values()].map((c) => `${c.header.width}x${c.header.height}`)),
    ];
    if (dimensionSignatures.length !== 1)
      throw new Error(
        `clip dimensions disagree across the pack: ${dimensionSignatures.join(", ")}`,
      );
    const [videoWidth, videoHeight] = dimensionSignatures[0].split("x").map(Number);

    // contentRect：Electron alpha 实测优先；不可用时整帧兜底并如实记录。
    let contentRect = null;
    let contentRectProvenance;
    let alphaEvidence = "ebml-AlphaMode-flag";
    if (!options.skipAlphaProbe) {
      const electronBinary = await resolveElectronBinary(repoRoot);
      if (electronBinary) {
        console.log("[dayu] measuring alpha bounds with Electron (Chromium decode):");
        const probeDir = await mkdtemp(path.join(tmpdir(), "drora-dayu-fetch-"));
        try {
          for (const [packFile, clip] of fetched) {
            await writeFile(path.join(probeDir, packFile), clip.bytes);
          }
          const measured = await measureAlphaBounds(
            electronBinary,
            [...fetched.keys()].map((packFile) => path.join(probeDir, packFile)),
            { samples: options.samples },
          );
          const boxes = [];
          const missing = [];
          for (const [packFile] of fetched) {
            const result = measured.get(packFile);
            if (!result || result.error || !result.box) {
              missing.push(`${packFile}: ${result?.error ?? "no probe result"}`);
              continue;
            }
            if (result.transparent === 0 && result.faintAlpha === 0)
              missing.push(`${packFile}: decoded frame shows no alpha at all`);
            boxes.push({
              x: result.box.x,
              y: result.box.y,
              width: result.box.w,
              height: result.box.h,
            });
            console.log(
              `[dayu]   ${packFile}: bbox {x:${result.box.x}, y:${result.box.y}, w:${result.box.w}, h:${result.box.h}} alpha(transparent=${result.transparent}, faint=${result.faintAlpha}, opaque=${result.opaque})`,
            );
          }
          if (missing.length > 0)
            console.log(
              `[dayu] alpha probe incomplete:\n         - ${missing.join("\n         - ")}`,
            );
          const union = unionContentRect(boxes);
          if (missing.length === 0 && union && contentRectFits(union, videoWidth, videoHeight)) {
            contentRect = union;
            contentRectProvenance = {
              method: "electron-chromium-alpha-union",
              threshold: ALPHA_BBOX_THRESHOLD,
              samplesPerClip: options.samples,
              clipsMeasured: boxes.length,
            };
            alphaEvidence = "electron-chromium-decode";
          }
        } finally {
          await rm(probeDir, { recursive: true, force: true });
        }
      } else {
        console.log("[dayu] electron binary not found; falling back to full-frame contentRect");
      }
    }
    if (!contentRect) {
      contentRect = { x: 0, y: 0, width: videoWidth, height: videoHeight };
      contentRectProvenance = {
        method: "full-frame-fallback",
        reason:
          "alpha probe unavailable (electron missing or probe failed); spec default is full frame",
      };
    }

    // 组装 manifest、第三方声明与 provenance。
    const animations = Object.fromEntries(
      STATE_SOURCES.map((s) => [s.state, `${SCRIPT_CONTRACT_MIRROR.animsDirectory}/${s.packFile}`]),
    );
    const manifest = buildPackManifest({
      animations,
      contentRect,
      description: buildManifestDescription(PINNED_COMMIT),
    });
    const clipRecords = UNIQUE_CLIPS.map((clip) => {
      const entry = fetched.get(clip.packFile);
      return {
        states: STATE_SOURCES.filter((s) => s.packFile === clip.packFile).map((s) => s.state),
        packFile: clip.packFile,
        upstream: `${UPSTREAM_CLIP_DIRECTORY}/${clip.upstream}.webm`,
        bytes: entry.bytes.length,
        sha256: entry.sha256,
        width: entry.header.width,
        height: entry.header.height,
        alphaMode: entry.header.alphaMode,
        via: entry.via,
      };
    });
    const totalBytes = clipRecords.reduce((sum, clip) => sum + clip.bytes, 0);
    if (totalBytes > SCRIPT_CONTRACT_MIRROR.maxVideoPackBytes)
      throw new Error(`pack total ${totalBytes} bytes is over maxVideoPackBytes`);
    const provenance = {
      packId: DAYU_PACK_ID,
      source: {
        repository: SOURCE_REPO_URL,
        commit: PINNED_COMMIT,
        directory: UPSTREAM_CLIP_DIRECTORY,
      },
      generatedAt,
      license: { name: LICENSE_TITLE, url: LICENSE_URL, redistributionNotice: "THIRD-PARTY.md" },
      clips: clipRecords,
      videoWidth,
      videoHeight,
      contentRect,
      contentRectProvenance,
      alphaEvidence,
      states: Object.fromEntries(
        STATE_SOURCES.map((s) => [s.state, { packFile: s.packFile, mirror: s.mirror }]),
      ),
      notes: [
        "Clips ship byte-for-byte as published upstream; no re-encode.",
        "dsh-pet CSS reference stage width is 462px (its display default); contentRect here is measured from decoded alpha, not from the stage size.",
        "Upstream clips decode with a faint background rectangle (alpha 1-7/255) in Chromium; pixel hit tests should threshold above ALPHA_BBOX_THRESHOLD=8.",
      ],
    };

    // 原子落盘：staging → 校验回读 → 换名，任何一步失败都不留半成品。
    await mkdir(path.join(staging, SCRIPT_CONTRACT_MIRROR.animsDirectory), { recursive: true });
    for (const [packFile, clip] of fetched) {
      await writeFile(
        path.join(staging, SCRIPT_CONTRACT_MIRROR.animsDirectory, packFile),
        clip.bytes,
      );
    }
    await writeFile(path.join(staging, "pet.json"), `${JSON.stringify(manifest, null, 2)}\n`);
    await writeFile(
      path.join(staging, "THIRD-PARTY.md"),
      buildThirdPartyNotice({ commit: PINNED_COMMIT, clips: clipRecords, generatedAt }),
    );
    await writeFile(
      path.join(staging, "provenance.json"),
      `${JSON.stringify(provenance, null, 2)}\n`,
    );

    const audit = await auditPackDirectory(staging);
    if (audit.length > 0)
      throw new Error(`staged pack failed self-audit:\n  - ${audit.join("\n  - ")}`);
    await rm(packDir, { recursive: true, force: true });
    await cpDir(staging, packDir);
    await rm(staging, { recursive: true, force: true });
    console.log(
      `[dayu] pack written to ${path.relative(repoRoot, packDir)}: ${STATE_SOURCES.length} states / ${clipRecords.length} clips, ` +
        `contentRect {x:${contentRect.x}, y:${contentRect.y}, w:${contentRect.width}, h:${contentRect.height}} (${contentRectProvenance.method}), ` +
        `total ${Math.round(totalBytes / 1024)} KiB`,
    );
    return { dryRun: false, packDir, contentRect, totalBytes };
  } catch (error) {
    console.error(`[dayu] generation FAILED: ${error.message}`);
    console.error("[dayu] no assets were left behind; real pack marked blocked");
    await rm(staging, { recursive: true, force: true });
    return { dryRun: false, blocked: true, reason: error.message };
  }
}

async function cpDir(source, target) {
  await mkdir(target, { recursive: true });
  for (const entry of await readdir(source, { withFileTypes: true })) {
    const from = path.join(source, entry.name);
    const to = path.join(target, entry.name);
    if (entry.isDirectory()) await cpDir(from, to);
    else await writeFile(to, await readFile(from));
  }
}

if (isMainModule()) {
  main().then(
    (result) => {
      if (result?.blocked) process.exitCode = 1;
    },
    (error) => {
      console.error(`[dayu] fatal: ${error?.stack ?? error}`);
      process.exitCode = 1;
    },
  );
}
