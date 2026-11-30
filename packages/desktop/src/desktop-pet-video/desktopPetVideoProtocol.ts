import { copyFile, mkdir, open, readdir, readFile, realpath, stat } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import {
  DESKTOP_PET_BUILTINS,
  DESKTOP_PET_CONTRACT as C,
  DESKTOP_PET_VIDEO_STATES,
  desktopPetVideoContentRectFits,
  type DesktopPetAnyConfiguration,
  type DesktopPetManifest,
  type DesktopPetVideoConfiguration,
  type DesktopPetVideoContentRect,
  type DesktopPetVideoState,
} from "@drora/shared";
// 对外契约类型单一出处（2026-11-17 审计收口）：定义移入 contract.ts，本文件消费并
// 原位 re-export，外部调用方 import 路径不变。
import type { DesktopPetVideoPackPayload, DesktopPetVideoPackServer } from "./contract.js";

/**
 * 视频动画包的 Main 侧专属模块（specs/desktop-pet-video-packs.md）：`drora-pet://`
 * 协议 handler、手写最小 EBML 有界预检、整包校验与内置 dayu 包解析。不 import
 * electron——Electron 装配只发生在 installDesktopPetVideoProtocol 的入参上，逻辑层
 * 全部是可纯函数测试的（不依赖 Node 之外的全局）。
 */

/** scheme 名引用 shared 契约常量，禁止手写字面量（AGENTS.md 契约键单一出处）。 */
const SCHEME_PREFIX = `${C.scheme}://`;

/**
 * privileged scheme 登记项。交给 index.ts 的 registerLocalMediaPreviewScheme 附加列表
 * （registerSchemesAsPrivileged 全进程只能调用一次，见 localMediaPreviewProtocol.ts）。
 * 特权集对齐 localMediaPreviewProtocol.ts 的先例：缺 standard 时 Chromium 不按标准 URL
 * 处理文件尾读取，视频元数据与 seek（设置页预览用 preload="metadata"）受损，standard +
 * stream 共同保视频 Range 播放；secure/supportFetchAPI 供渲染进程媒体栈与 fetch 使用。
 *
 * standard 的代价（2026-11-25 真机实证，此前本注释的前提是错的）：标准协议的 authority
 * 按「域名」解析而不是 opaque host——先做百分号解码再做域名校验，解码后出现冒号即
 * Invalid URL。所以 pack id 绝不能进 authority：2026-11-16 的 encodeAuthority 形态
 * （drora-pet://custom%3Adayu/…）在 Chromium 里整条地址非法，<video> 报
 * MEDIA_ERR_SRC_NOT_SUPPORTED、请求到不了 handler。当时用来验证的 Node URL 解析器
 * 不把未注册 scheme 当标准协议，其「可解析」结论对 Chromium 不成立。现行形态见
 * buildDesktopPetVideoClipUrl。
 *
 * corsEnabled（2026-11-25 真机实证补入）：宠物浮层是 data: 文档，视频来自
 * drora-pet://pack，两者跨源。播放器把视频帧画进 canvas 读 alpha 做像素级命中，跨源媒体
 * 会污染画布（getImageData 抛 SecurityError），命中只能退化为 contentRect 盒——帧内的
 * 透明区域随之不再让鼠标穿透。媒体元素带 crossorigin="anonymous"、scheme 登记
 * corsEnabled、handler 响应带 Access-Control-Allow-Origin 三者齐备，画布回读才合法。
 * 先例：drora-html 同样登记为 cors scheme。
 */
export const desktopPetVideoPrivilegedScheme = {
  scheme: C.scheme,
  privileges: {
    standard: true,
    secure: true,
    supportFetchAPI: true,
    corsEnabled: true,
    stream: true,
  },
};

// ---------------------------------------------------------------------------
// 配置 URL：drora-pet://pack/<packId>/<相对路径>
// ---------------------------------------------------------------------------

/**
 * 剪辑 URL 的固定 authority：纯 ASCII 字母，不含任何需要编码的字符，在标准协议的
 * 域名解析下恒合法。pack id 只经路径段承载（见 buildDesktopPetVideoClipUrl）。
 */
export const DESKTOP_PET_VIDEO_CLIP_URL_HOST = "pack";

/**
 * 形态 drora-pet://pack/<encodeURIComponent(pack id)>/<逐段编码的相对路径>。
 * 修复依据（2026-11-25）：drora-pet 登记为 standard scheme，authority 按域名解析——先
 * 百分号解码、解码后不得含冒号等 forbidden domain code point。旧形态把编码后的 pack id
 * 放在 authority（drora-pet://custom%3Adayu/…），在 Chromium 里是 Invalid URL；改放
 * 路径段后 `%3A` 等编码合法，任意 pack id（含冒号、空格、非 ASCII）都能构造出有效
 * 地址。含空格/非 ASCII 的文件名同样不会把空白带进 wire 载荷。
 */
export function buildDesktopPetVideoClipUrl(packId: string, relativePath: string): string {
  const encodedPackId = encodeURIComponent(packId);
  const encodedPath = relativePath
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  return `${SCHEME_PREFIX}${DESKTOP_PET_VIDEO_CLIP_URL_HOST}/${encodedPackId}/${encodedPath}`;
}

export interface DesktopPetVideoClipUrlParts {
  packId: string;
  relativePath: string;
}

/**
 * 手工拆串而非 new URL()：解析规则只认一种形态（固定 authority + 路径首段 pack id），
 * 不给其它写法留通道。authority 必须逐字等于固定 host（带端口、带 userinfo、大小写
 * 不同的写法一律拒绝——Chromium 会把标准协议的 host 规范化为小写后才交给 handler）。
 * pack id 与路径段各自 decodeURIComponent（坏百分号转义一律 null → 404）；pack id
 * 解码后不得含路径分隔符、反斜杠与 NUL。查询串/片段在 wire 上出现即拒绝（spec：查询串
 * 逃逸一律拒绝）；路径解码后再拒绝 `.`/`..` 段、反斜杠与 NUL，防 %2e%2e 二次逃逸。
 * 解析通过只说明地址形态合法，pack id 仍要过已登记包根表，未登记 id fail-closed 404。
 */
export function parseDesktopPetVideoClipUrl(url: string): DesktopPetVideoClipUrlParts | null {
  const authorityPrefix = `${SCHEME_PREFIX}${DESKTOP_PET_VIDEO_CLIP_URL_HOST}/`;
  if (!url.startsWith(authorityPrefix)) return null;
  const rest = url.slice(authorityPrefix.length);
  if (!rest || rest.includes("?") || rest.includes("#")) return null;
  const separator = rest.indexOf("/");
  if (separator <= 0) return null;
  let packId: string;
  try {
    packId = decodeURIComponent(rest.slice(0, separator));
  } catch {
    return null;
  }
  if (!packId || packId.includes("/") || packId.includes("\\") || packId.includes("\0"))
    return null;
  const rawPath = rest.slice(separator + 1);
  if (!rawPath) return null;
  let relativePath: string;
  try {
    relativePath = decodeURIComponent(rawPath);
  } catch {
    return null;
  }
  if (
    !relativePath ||
    relativePath.startsWith("/") ||
    relativePath.includes("\\") ||
    relativePath.includes("\0")
  )
    return null;
  if (relativePath.split("/").some((segment) => segment === "." || segment === "..")) return null;
  return { packId, relativePath };
}

export function isDesktopPetVideoConfiguration(
  value: DesktopPetAnyConfiguration,
): value is DesktopPetVideoConfiguration {
  return "kind" in value && value.kind === C.kind.video;
}

// ---------------------------------------------------------------------------
// EBML 有界预检：手写最小读取，无第三方依赖（specs/desktop-pet-video-packs.md）。
// ---------------------------------------------------------------------------

const EBML_ID = {
  ebmlHeader: 0x1a45dfa3,
  docType: 0x4282,
  segment: 0x18538067,
  info: 0x1549a966,
  tracks: 0x1654ae6b,
  trackEntry: 0xae,
  trackType: 0x83,
  codecId: 0x86,
  video: 0xe0,
  pixelWidth: 0xb0,
  pixelHeight: 0xba,
  alphaMode: 0x53c0,
  void: 0xec,
  crc32: 0xbf,
} as const;

const VP9_CODEC_ID = "V_VP9";
/** 单剪辑头部预检窗口：EBML 头、Segment/Tracks 元数据都在文件头部，256 KiB 有界足够。 */
export const DESKTOP_PET_VIDEO_HEADER_WINDOW_BYTES = 256 * 1024;

export interface DesktopPetVideoClipHeader {
  width: number;
  height: number;
  codecId: string;
  /** Matroska 不强制记录 alpha；缺省时由渲染端解码做权威校验，预检不据此拒绝。 */
  alphaMode: number | null;
}

interface EbmlVint {
  value: number;
  length: number;
  unknownSize: boolean;
}

function readEbmlId(buffer: Buffer, offset: number): { id: number; length: number } | null {
  if (offset >= buffer.length) return null;
  const first = buffer[offset]!;
  if (first === 0) return null;
  let length = 1;
  let mask = 0x80;
  while ((first & mask) === 0) {
    mask >>= 1;
    length += 1;
    if (length > 4) return null;
  }
  if (offset + length > buffer.length) return null;
  let id = first;
  for (let index = 1; index < length; index += 1) id = id * 256 + buffer[offset + index]!;
  return { id, length };
}

function readEbmlSize(buffer: Buffer, offset: number): EbmlVint | null {
  if (offset >= buffer.length) return null;
  const first = buffer[offset]!;
  if (first === 0) return null;
  let length = 1;
  let marker = 0x80;
  while ((first & marker) === 0) {
    marker >>= 1;
    length += 1;
    if (length > 8) return null;
  }
  if (offset + length > buffer.length) return null;
  let value = first & (marker - 1);
  for (let index = 1; index < length; index += 1) value = value * 256 + buffer[offset + index]!;
  // unknown size：该长度下数据位全 1。长度 8 的 2^56-1 超出安全整数，需逐字节比对。
  let unknownSize = value === 2 ** (7 * length) - 1;
  if (length === 8) {
    unknownSize = first === 0x01;
    for (let index = 1; index < length; index += 1)
      unknownSize = unknownSize && buffer[offset + index] === 0xff;
  }
  // unknown 或超出安全整数的声明尺寸都不用于精确跳转：payload 统一钳制到父元素边界，
  // 解析按窗口推进，所需的头字段仍能从起始位置读到。
  return { value, length, unknownSize: unknownSize || value > Number.MAX_SAFE_INTEGER };
}

interface EbmlElement {
  id: number;
  dataStart: number;
  /** unknown size 元素的 payload 视为延伸到 parentEnd（有界窗口内保守处理）。 */
  dataSize: number;
  end: number;
}

function readEbmlElement(buffer: Buffer, offset: number, parentEnd: number): EbmlElement | null {
  const id = readEbmlId(buffer, offset);
  if (!id) return null;
  const size = readEbmlSize(buffer, offset + id.length);
  if (!size) return null;
  const dataStart = offset + id.length + size.length;
  const dataSize = size.unknownSize
    ? parentEnd - dataStart
    : Math.min(size.value, parentEnd - dataStart);
  if (dataSize < 0) return null;
  return { id: id.id, dataStart, dataSize, end: dataStart + dataSize };
}

function readEbmlUint(buffer: Buffer, element: EbmlElement): number | null {
  if (element.dataSize === 0 || element.dataSize > 8) return null;
  let value = 0;
  for (let index = 0; index < element.dataSize; index += 1)
    value = value * 256 + buffer[element.dataStart + index]!;
  return value;
}

function readEbmlString(buffer: Buffer, element: EbmlElement): string {
  return buffer.toString("latin1", element.dataStart, element.end);
}

interface CollectedVideoTrack {
  width: number;
  height: number;
  codecId: string | null;
  alphaMode: number | null;
}

function collectVideoTrack(
  buffer: Buffer,
  bounds: { start: number; end: number },
): CollectedVideoTrack | null {
  let trackType: number | null = null;
  let codecId: string | null = null;
  let width = 0;
  let height = 0;
  let alphaMode: number | null = null;
  let cursor = bounds.start;
  while (cursor < bounds.end) {
    const element = readEbmlElement(buffer, cursor, bounds.end);
    if (!element) return null;
    if (element.id === EBML_ID.trackType) trackType = readEbmlUint(buffer, element);
    else if (element.id === EBML_ID.codecId && element.dataSize > 0)
      codecId = readEbmlString(buffer, element);
    else if (element.id === EBML_ID.video) {
      let videoCursor = element.dataStart;
      while (videoCursor < element.end) {
        const field = readEbmlElement(buffer, videoCursor, element.end);
        if (!field) break;
        if (field.id === EBML_ID.pixelWidth) width = readEbmlUint(buffer, field) ?? 0;
        else if (field.id === EBML_ID.pixelHeight) height = readEbmlUint(buffer, field) ?? 0;
        else if (field.id === EBML_ID.alphaMode) alphaMode = readEbmlUint(buffer, field);
        videoCursor = field.end;
      }
    }
    cursor = element.end;
  }
  // 只认 TrackType=1 的视频轨道；缺 TrackType 或音频轨道一律不作为尺寸来源。
  if (trackType !== 1 || !codecId || width <= 0 || height <= 0) return null;
  return { width, height, codecId, alphaMode };
}

/**
 * 从有界窗口字节解析 WebM 头：要求 webm DocType、TrackType=1、VP9 CodecID 与正数
 * 像素尺寸；集群/附件等元素按尺寸跳过，不进入内容解析。任何畸形输入都抛错。
 */
export function parseWebmHeader(bytes: Buffer): DesktopPetVideoClipHeader {
  const header = readEbmlElement(bytes, 0, bytes.length);
  if (!header || header.id !== EBML_ID.ebmlHeader)
    throw new Error("Video clip does not start with an EBML header");
  let docType: string | null = null;
  let cursor = header.dataStart;
  while (cursor < header.end) {
    const field = readEbmlElement(bytes, cursor, header.end);
    if (!field) throw new Error("Video clip EBML header is truncated");
    if (field.id === EBML_ID.docType && field.dataSize > 0) docType = readEbmlString(bytes, field);
    cursor = field.end;
  }
  if (docType !== "webm")
    throw new Error("Video clip must live in a WebM container (DocType webm)");
  let offset = header.end;
  let segment: EbmlElement | null = null;
  while (offset < bytes.length) {
    const element = readEbmlElement(bytes, offset, bytes.length);
    if (!element) throw new Error("Video clip EBML top level is truncated");
    if (element.id === EBML_ID.void || element.id === EBML_ID.crc32) {
      offset = element.end;
      continue;
    }
    if (element.id === EBML_ID.segment) {
      segment = element;
      break;
    }
    throw new Error("Video clip EBML expects a Segment element");
  }
  if (!segment) throw new Error("Video clip EBML has no Segment element");
  let collected: CollectedVideoTrack | null = null;
  cursor = segment.dataStart;
  while (cursor < segment.end) {
    const element = readEbmlElement(bytes, cursor, segment.end);
    if (!element) throw new Error("Video clip EBML Segment is truncated");
    if (element.id === EBML_ID.tracks) {
      let trackCursor = element.dataStart;
      while (trackCursor < element.end) {
        const trackEntry = readEbmlElement(bytes, trackCursor, element.end);
        if (!trackEntry) throw new Error("Video clip EBML Tracks element is truncated");
        if (trackEntry.id === EBML_ID.trackEntry) {
          const track = collectVideoTrack(bytes, {
            start: trackEntry.dataStart,
            end: trackEntry.end,
          });
          if (track && !collected) collected = track;
        }
        trackCursor = trackEntry.end;
      }
    }
    if (
      collected &&
      collected.codecId === VP9_CODEC_ID &&
      collected.width > 0 &&
      collected.height > 0
    )
      return {
        width: collected.width,
        height: collected.height,
        codecId: collected.codecId,
        alphaMode: collected.alphaMode,
      };
    cursor = element.end;
  }
  if (!collected) throw new Error("Video clip EBML carries no video track dimensions");
  throw new Error(`Video clip must encode ${VP9_CODEC_ID} video`);
}

/** 打开文件读取有界头部窗口后做 EBML 预检；调用方需已按 stat 校验单文件大小上限。 */
export async function preflightDesktopPetVideoClipFile(
  path: string,
  fileSize: number,
): Promise<DesktopPetVideoClipHeader> {
  const handle = await open(path, "r");
  try {
    const windowLength = Math.min(DESKTOP_PET_VIDEO_HEADER_WINDOW_BYTES, fileSize);
    const bytes = Buffer.alloc(windowLength);
    let read = 0;
    while (read < windowLength) {
      const { bytesRead } = await handle.read(bytes, read, windowLength - read, read);
      if (bytesRead <= 0) break;
      read += bytesRead;
    }
    return parseWebmHeader(bytes.subarray(0, read));
  } finally {
    await handle.close();
  }
}

// ---------------------------------------------------------------------------
// 整包校验：尺寸/编码、逐文件与整包大小上限、剪辑数上限、idle 必填。
// ---------------------------------------------------------------------------

/**
 * 契约类型出处迁移（2026-11-17 审计收口）：`DesktopPetVideoPackPayload` 与下文
 * `DesktopPetVideoPackServer` 的定义移入 contract.ts（模块对外契约单一出处），
 * 这里 re-export 保持两个实现入口的对外类型面不变。
 */
export type { DesktopPetVideoPackPayload, DesktopPetVideoPackServer };

export interface DesktopPetVideoPackEntryExtras {
  kind: typeof C.kind.video;
  /** 该包实际提供了哪些状态（fallback 链展示用）；idle 恒在。 */
  videoStates: DesktopPetVideoState[];
}

export interface DesktopPetVideoPackDescriptor extends DesktopPetVideoPackPayload {
  providedStates: DesktopPetVideoState[];
  updatedAt: number;
}

function isInsideDirectory(root: string, path: string): boolean {
  const child = relative(root, path);
  return child !== "" && child !== ".." && !child.startsWith(`..${sep}`) && !isAbsolute(child);
}

/** realpath 双向证明文件位于包目录内；穿越或 symlink 逃逸一律抛错（上层按坏包跳过）。 */
export async function resolveContainedVideoPackFile(
  root: string,
  relativePath: string,
): Promise<string> {
  const candidate = resolve(root, relativePath);
  if (!isInsideDirectory(root, candidate))
    throw new Error("Video clip path escapes its pack directory");
  const [realRoot, realFile] = await Promise.all([realpath(root), realpath(candidate)]);
  if (!isInsideDirectory(realRoot, realFile))
    throw new Error("Video clip symlink escapes its pack directory");
  return realFile;
}

/** 有界遍历包目录累计 apparent size（sparse 文件按声明大小计），用于整包上限。 */
export async function sumDesktopPetVideoPackBytes(root: string): Promise<number> {
  let total = 0;
  let files = 0;
  const walk = async (directory: string, depth: number): Promise<void> => {
    if (depth > 8) throw new Error("Video pack nesting exceeds the bounded walk depth");
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const child = join(directory, entry.name);
      if (entry.isDirectory()) {
        await walk(child, depth + 1);
      } else if (entry.isFile()) {
        files += 1;
        if (files > 512) throw new Error("Video pack exceeds the bounded walk file count");
        total += (await stat(child)).size;
        if (total > C.maxVideoPackBytes) return;
      }
    }
  };
  await walk(root, 0);
  return total;
}

export interface DesktopPetVideoPackValidationInput {
  /** realpath 解析后的包目录。 */
  directory: string;
  /** 已通过 desktopPetManifestSchema 解析的清单。 */
  manifest: DesktopPetManifest;
  manifestUpdatedAt?: number;
}

/**
 * video 包校验路径：idle 必填（fallback 锚点）、剪辑数上限、逐文件大小上限、EBML
 * 有界预检（webm + VP9 + 正数尺寸）、跨剪辑尺寸一致、contentRect 落在帧内、整包
 * 大小上限。任何一步失败都抛错，由库按 malformed-skips-individually 上报并跳过。
 */
export async function validateDesktopPetVideoPack(
  input: DesktopPetVideoPackValidationInput,
): Promise<DesktopPetVideoPackDescriptor> {
  const animations = input.manifest.animations;
  if (!animations?.idle) throw new Error("A video pack must map the idle state to its clip");
  const states = DESKTOP_PET_VIDEO_STATES.filter((state) => animations[state] !== undefined);
  // strictObject 的九键形状已在 schema 层封顶；这里按 spec 显式复核剪辑数上限。
  if (states.length > C.maxVideoClipsPerPack)
    throw new Error("A video pack may carry at most maxVideoClipsPerPack clips");
  const clips: DesktopPetVideoPackPayload["clips"] = {};
  let videoWidth = 0;
  let videoHeight = 0;
  let updatedAt = input.manifestUpdatedAt ?? 0;
  for (const state of states) {
    const relativePath = animations[state]!;
    const file = await resolveContainedVideoPackFile(input.directory, relativePath);
    const fileStat = await stat(file);
    if (!fileStat.isFile()) throw new Error("A video clip must be a regular file");
    if (fileStat.size > C.maxVideoClipBytes)
      throw new Error("Video clip exceeds maxVideoClipBytes");
    const header = await preflightDesktopPetVideoClipFile(file, fileStat.size);
    if (videoWidth === 0) {
      videoWidth = header.width;
      videoHeight = header.height;
    } else if (header.width !== videoWidth || header.height !== videoHeight) {
      // 配置只携带一组帧尺寸，跨剪辑尺寸互相矛盾无法装配，按坏包拒绝。
      throw new Error("Video clip dimensions disagree across the pack");
    }
    clips[state] = { relativePath, mirror: input.manifest.mirror?.[state] === true };
    updatedAt = Math.max(updatedAt, fileStat.mtimeMs);
  }
  const contentRect: DesktopPetVideoContentRect = input.manifest.contentRect ?? {
    x: 0,
    y: 0,
    width: videoWidth,
    height: videoHeight,
  };
  if (!desktopPetVideoContentRectFits(contentRect, videoWidth, videoHeight))
    throw new Error("Video pack contentRect does not fit the decoded frame dimensions");
  if ((await sumDesktopPetVideoPackBytes(input.directory)) > C.maxVideoPackBytes)
    throw new Error("Video pack exceeds maxVideoPackBytes");
  return {
    clips,
    contentRect,
    videoWidth,
    videoHeight,
    providedStates: states,
    updatedAt,
  };
}

/** 视频包导入/导出：逐文件有界原样拷贝（清单与署名文件随目录整体迁移），不聚合字节。 */
export async function copyDesktopPetVideoPackFiles(
  sourceDirectory: string,
  targetDirectory: string,
): Promise<void> {
  let files = 0;
  let total = 0;
  const walk = async (directory: string, relativeBase: string, depth: number): Promise<void> => {
    if (depth > 8) throw new Error("Video pack nesting exceeds the bounded copy depth");
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const childTarget = relativeBase ? `${relativeBase}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        await mkdir(join(targetDirectory, childTarget), { recursive: true });
        await walk(join(directory, entry.name), childTarget, depth + 1);
      } else if (entry.isFile()) {
        files += 1;
        if (files > 512) throw new Error("Video pack exceeds the bounded copy file count");
        const size = (await stat(join(directory, entry.name))).size;
        total += size;
        if (total > C.maxVideoPackBytes)
          throw new Error("Video pack exceeds maxVideoPackBytes during copy");
        await copyFile(join(directory, entry.name), join(targetDirectory, childTarget));
      }
    }
  };
  await walk(sourceDirectory, "", 0);
}

// ---------------------------------------------------------------------------
// drora-pet:// 协议 handler：服务任意已登记（已校验）视频包根，登记是唯一服务判据。
// ---------------------------------------------------------------------------

const notFound = () => new Response(null, { status: 404 });

/**
 * 修复依据（2026-11-25，specs/desktop-pet-video-packs.md 协议节）：此前 handler 之上还有
 * 一道随宠物启停的 serving 门（停用宠物 → activate(null) → 一切请求 404）。设置页预览与
 * 桌面播放走同一协议，宠物关闭时选角色，视频包预览必然 404 并显示「不可用」占位，而
 * 精灵预览是内联数据、从不受开关影响。登记只发生在包通过整包校验之后（manifest
 * schema、EBML 预检、大小上限、realpath 包容），可服务范围不超出已校验范围，故判据
 * 收敛为「已登记即服务」；全部登记在宠物控制器 dispose 时经 revokeAll 清空。
 */
export function createDesktopPetVideoPackServer(): DesktopPetVideoPackServer {
  const roots = new Map<string, string>();
  return {
    notePackRoot(packId, directory) {
      if (directory === null) {
        roots.delete(packId);
        return;
      }
      // 登记表有界：宠物库同时有效选择只会指向一个包，8 个足以覆盖预览与切换窗口。
      while (roots.size >= 8) {
        const oldest = roots.keys().next().value;
        if (oldest === undefined) break;
        roots.delete(oldest);
      }
      roots.set(packId, resolve(directory));
    },
    revokeAll() {
      roots.clear();
    },
    async handle(request) {
      try {
        const parts = parseDesktopPetVideoClipUrl(request.url);
        if (!parts) return notFound();
        // 未登记 id fail closed：登记表是包级边界，已登记包根都经过整包校验，放行面不
        // 超出校验面。
        const root = roots.get(parts.packId);
        if (!root) return notFound();
        const realRoot = await realpath(root);
        const candidate = resolve(root, parts.relativePath);
        if (!isInsideDirectory(root, candidate)) return notFound();
        const realFile = await realpath(candidate);
        if (!isInsideDirectory(realRoot, realFile)) return notFound();
        const fileStat = await stat(realFile);
        // 目录请求一律 404：无目录列举（spec：no listing）。
        if (!fileStat.isFile()) return notFound();
        if (fileStat.size > C.maxVideoClipBytes) return notFound();
        const bytes = await readFile(realFile);
        if (bytes.byteLength > C.maxVideoClipBytes) return notFound();
        // MIME 恒为 video/webm（spec：MIME is always video/webm），与扩展名无关。
        // 修复依据（2026-11-25 真机实证）：播放器的像素级命中要把视频帧画进 canvas 读
        // alpha，而宠物浮层是 data: 文档、视频来自 drora-pet://pack，跨源媒体会污染画布
        // （getImageData 抛 SecurityError），命中只能退化为 contentRect 盒，帧内透明区域
        // 不再让鼠标穿透。配合 scheme 的 corsEnabled 特权与 <video crossorigin="anonymous">，
        // 带此响应头的媒体是 CORS 干净的、可以回读。只放行不带凭据的任意源：剪辑是包内
        // 的静态文件，不携带用户数据；不以 CORS 模式请求的消费者（设置页预览）不受影响。
        return new Response(bytes, {
          headers: {
            "content-type": "video/webm",
            "content-length": String(bytes.byteLength),
            "access-control-allow-origin": "*",
          },
        });
      } catch {
        // fail closed：URL 异常、竞态删除、权限问题都按 404 处理，不泄漏文件系统差异。
        return notFound();
      }
    },
  };
}

const sharedPackServer = createDesktopPetVideoPackServer();
const installedProtocols = new WeakSet<object>();

export function noteDesktopPetVideoPackRoot(packId: string, directory: string | null): void {
  sharedPackServer.notePackRoot(packId, directory);
}

/** 清空全部已登记包根并停止服务（宠物控制器 dispose 时调用）。 */
export function revokeDesktopPetVideoPackRoots(): void {
  sharedPackServer.revokeAll();
}

/** 幂等安装；protocol 来自 electron，由桌面装配方（desktopPetWindow）传入。 */
export function installDesktopPetVideoProtocol(
  protocol: {
    handle(
      scheme: string,
      handler: (request: { url: string }) => Promise<Response> | Response,
    ): void;
  },
  server: DesktopPetVideoPackServer = sharedPackServer,
): void {
  if (installedProtocols.has(protocol)) return;
  protocol.handle(C.scheme, (request) => server.handle(request));
  installedProtocols.add(protocol);
}

// ---------------------------------------------------------------------------
// 内置视频包（dayu）：资产由打包阶段投放到 app resources，缺失时优雅返回不存在。
// ---------------------------------------------------------------------------

/**
 * 内置视频包条目的单一出处是 shared DESKTOP_PET_BUILTINS：kind=video 的唯一条目，
 * 且其 id 必须等于契约 C.builtinVideoPackWireId。此前 desktop 侧手写 "dayu" 字面量
 * 靠漂移守卫测试事后对齐（契约键单一出处规则的张力），现改为模块加载期派生 + 校验，
 * 契约漂移（条目缺失/换名/多视频条目错位）直接 fail-fast，不再静默错目录。
 */
const bundledVideoBuiltinEntry = DESKTOP_PET_BUILTINS.find((item) => item.kind === C.kind.video);
if (!bundledVideoBuiltinEntry || bundledVideoBuiltinEntry.id !== C.builtinVideoPackWireId)
  throw new Error(
    "DESKTOP_PET_BUILTINS must carry exactly the bundled video pack entry (builtinVideoPackWireId)",
  );
/**
 * wire 上的 id 形态：派生自 shared DESKTOP_PET_BUILTINS 的视频条目 id（契约注释明文
 * 该值 === DESKTOP_PET_CONTRACT.builtinVideoPackWireId，选择 UI 原样下发）。
 */
export const desktopPetVideoBuiltinPackWireId = bundledVideoBuiltinEntry.id;
/**
 * spec 稳定 id（specs/desktop-pet-video-packs.md §Bundled video built-in）＝wire id
 * 去掉 custom: 前缀的目录名（app resources 下 desktop-pet-packs/<该目录名>）。
 * 自有同名自定义包优先，内置包只作回退。
 */
export const desktopPetVideoBuiltinPackId = desktopPetVideoBuiltinPackWireId.slice(
  C.customPrefix.length,
);
/** 内置视频包在 app resources 下的目录名（打包阶段 extraResources 投放约定）。 */
export const DESKTOP_PET_VIDEO_BUILTIN_PACKS_DIRECTORY = "desktop-pet-packs";

/**
 * 解析内置视频包根目录：显式传参优先（测试注入）；未传时用 process.resourcesPath
 * （非 Electron 环境 undefined → null，加载路径优雅返回不存在，不崩）。
 * NC 排除 flag（specs §Packaging：DRORA_EXCLUDE_DESKTOP_PET_VIDEO_PACK=1，键的单一
 * 出处在 shared 契约）默认解析一律返回 null——整包摘除不得被运行形态绕过；显式传参
 * （测试注入）不受 flag 影响以保证守卫测试可独立验证。
 */
export function resolveDesktopPetBuiltinVideoPackRoot(explicitRoot?: string | null): string | null {
  if (explicitRoot !== undefined) return explicitRoot;
  if (process.env[C.excludeBundledVideoPackEnv] === "1") return null;
  const resourcesPath = (
    process as NodeJS.Process & { resourcesPath?: string }
  ).resourcesPath?.trim();
  return resourcesPath ? join(resourcesPath, DESKTOP_PET_VIDEO_BUILTIN_PACKS_DIRECTORY) : null;
}
