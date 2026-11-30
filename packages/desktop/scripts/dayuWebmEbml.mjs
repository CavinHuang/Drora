/**
 * dayu 生成器的 WebM/EBML 工具域（自 generateDayuVideoPack.mjs 拆出）。
 * 拆分原因：oxlint max-lines=800（skipBlankLines+skipComments）对单文件强制生效；
 * EBML 解析与合成夹具是自包含纯函数域，拆出后主流程保持不变。契约镜像常量仍留在
 * generateDayuVideoPack.mjs（漂移守卫测试不变），validateClipBytes 的上限改为调用方
 * 显式传入，避免在两个文件里各留一份镜像值。
 */

// ---------------------------------------------------------------------------
// 手写最小 EBML 头预检：只读容器/轨道元数据，不解析 Cluster 内容。
// ---------------------------------------------------------------------------

const EBML_ID = {
  ebmlHeader: 0x1a45dfa3,
  docType: 0x4282,
  segment: 0x18538067,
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
};

const VP9_CODEC_ID = "V_VP9";

function readEbmlId(buffer, offset) {
  if (offset >= buffer.length) return null;
  const first = buffer[offset];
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
  for (let index = 1; index < length; index += 1) id = id * 256 + buffer[offset + index];
  return { id, length };
}

function readEbmlSize(buffer, offset) {
  if (offset >= buffer.length) return null;
  const first = buffer[offset];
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
  for (let index = 1; index < length; index += 1) value = value * 256 + buffer[offset + index];
  let unknownSize = value === 2 ** (7 * length) - 1;
  if (length === 8) {
    unknownSize = first === 0x01;
    for (let index = 1; index < length; index += 1)
      unknownSize = unknownSize && buffer[offset + index] === 0xff;
  }
  return { value, length, unknownSize: unknownSize || value > Number.MAX_SAFE_INTEGER };
}

function readEbmlElement(buffer, offset, parentEnd) {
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

function readEbmlUint(buffer, element) {
  if (element.dataSize === 0 || element.dataSize > 8) return null;
  let value = 0;
  for (let index = 0; index < element.dataSize; index += 1)
    value = value * 256 + buffer[element.dataStart + index];
  return value;
}

function readEbmlString(buffer, element) {
  return buffer.toString("latin1", element.dataStart, element.end);
}

/** 收集单个 TrackEntry 里的视频轨道字段；非视频轨道返回 null。 */
function collectVideoTrack(buffer, start, end) {
  let trackType = null;
  let codecId = null;
  let width = 0;
  let height = 0;
  let alphaMode = null;
  let cursor = start;
  while (cursor < end) {
    const element = readEbmlElement(buffer, cursor, end);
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
  if (trackType !== 1 || !codecId || width <= 0 || height <= 0) return null;
  return { width, height, codecId, alphaMode };
}

/**
 * 从完整字节解析 WebM 头（生成侧持有全量字节；运行时 Main 侧另有 256 KiB 有界窗口版）。
 * 要求：DocType=webm、TrackType=1、CodecID=V_VP9、正数像素尺寸；AlphaMode 缺省返回
 * null（Matroska 不强制，最终以渲染端解码为权威）。
 */
export function parseWebmHeaderMinimal(bytes) {
  const header = readEbmlElement(bytes, 0, bytes.length);
  if (!header || header.id !== EBML_ID.ebmlHeader)
    throw new Error("clip does not start with an EBML header");
  let docType = null;
  let cursor = header.dataStart;
  while (cursor < header.end) {
    const field = readEbmlElement(bytes, cursor, header.end);
    if (!field) throw new Error("EBML header is truncated");
    if (field.id === EBML_ID.docType && field.dataSize > 0) docType = readEbmlString(bytes, field);
    cursor = field.end;
  }
  if (docType !== "webm") throw new Error(`DocType must be "webm", got ${JSON.stringify(docType)}`);
  let offset = header.end;
  let segment = null;
  while (offset < bytes.length) {
    const element = readEbmlElement(bytes, offset, bytes.length);
    if (!element) throw new Error("EBML top level is truncated");
    if (element.id === EBML_ID.void || element.id === EBML_ID.crc32) {
      offset = element.end;
      continue;
    }
    if (element.id === EBML_ID.segment) {
      segment = element;
      break;
    }
    throw new Error("EBML expects a Segment element");
  }
  if (!segment) throw new Error("EBML has no Segment element");
  let collected = null;
  cursor = segment.dataStart;
  while (cursor < segment.end) {
    const element = readEbmlElement(bytes, cursor, segment.end);
    if (!element) throw new Error("EBML Segment is truncated");
    if (element.id === EBML_ID.tracks) {
      let trackCursor = element.dataStart;
      while (trackCursor < element.end) {
        const trackEntry = readEbmlElement(bytes, trackCursor, element.end);
        if (!trackEntry) throw new Error("EBML Tracks element is truncated");
        if (trackEntry.id === EBML_ID.trackEntry) {
          const track = collectVideoTrack(bytes, trackEntry.dataStart, trackEntry.end);
          if (track && !collected) collected = track;
        }
        trackCursor = trackEntry.end;
      }
    }
    if (collected && collected.codecId === VP9_CODEC_ID) return { docType, ...collected };
    cursor = element.end;
  }
  if (!collected) throw new Error("EBML carries no video track dimensions");
  throw new Error(`CodecID must be ${VP9_CODEC_ID}, got ${JSON.stringify(collected.codecId)}`);
}

/**
 * 单剪辑校验：大小上限 + EBML 头（webm/VP9/正数尺寸）。打包门禁比运行时预检更严：
 * 要求 AlphaMode=1（渲染端解码仍是权威；连 flag 都缺的片打包侧直接拒收）。
 * maxClipBytes 由调用方显式传入（契约镜像单一出处留在 generateDayuVideoPack.mjs）。
 */
export function validateClipBytes(bytes, { maxClipBytes } = {}) {
  if (!maxClipBytes) throw new Error("validateClipBytes requires an explicit maxClipBytes");
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) throw new Error("clip bytes are empty");
  if (bytes.length > maxClipBytes)
    throw new Error(`clip is ${bytes.length} bytes, over the ${maxClipBytes} byte cap`);
  const header = parseWebmHeaderMinimal(bytes);
  if (header.alphaMode !== 1) throw new Error(`clip AlphaMode must be 1, got ${header.alphaMode}`);
  return header;
}

// ---------------------------------------------------------------------------
// 合成 WebM 夹具：手工 EBML 字节，测试无需网络与真实素材。
// ---------------------------------------------------------------------------

function ebmlIdBytes(id) {
  if (id <= 0xff) return Buffer.from([id]);
  if (id <= 0xffff) return Buffer.from([(id >> 8) & 0xff, id & 0xff]);
  if (id <= 0xffffff) return Buffer.from([(id >> 16) & 0xff, (id >> 8) & 0xff, id & 0xff]);
  return Buffer.from([(id >>> 24) & 0xff, (id >> 16) & 0xff, (id >> 8) & 0xff, id & 0xff]);
}

/** EBML vint 数据尺寸编码：n 字节承载 7n 位；1 字节只到 126（127 是 unknown-size 保留值）。 */
function ebmlSizeBytes(value) {
  if (value < 0x7f) return Buffer.from([0x80 | value]);
  let n = 2;
  while (value > 2 ** (7 * n) - 1 && n < 8) n += 1;
  const bytes = Buffer.alloc(n);
  for (let i = 1; i < n; i += 1) bytes[n - i] = Math.floor(value / 256 ** (i - 1)) & 0xff;
  bytes[0] = ((0x80 >> (n - 1)) | Math.floor(value / 256 ** (n - 1))) & 0xff;
  return bytes;
}

function ebmlUintBytes(value) {
  const raw = [];
  let rest = value;
  do {
    raw.unshift(rest & 0xff);
    rest = Math.floor(rest / 256);
  } while (rest > 0);
  return Buffer.from(raw);
}

function ebmlElement(id, payload) {
  return Buffer.concat([ebmlIdBytes(id), ebmlSizeBytes(payload.length), payload]);
}

function ebmlStringElement(id, text) {
  return ebmlElement(id, Buffer.from(text, "latin1"));
}

/**
 * 最小合法 WebM（只有头部元数据，无 Cluster）：可被本脚本与 Main 侧 parseWebmHeader
 * 读取。字段可注入非法值驱动拒绝路径。
 */
export function createSyntheticWebmClip({
  docType = "webm",
  codecId = VP9_CODEC_ID,
  trackType = 1,
  width = 640,
  height = 360,
  alphaMode = 1,
  includeVideoElement = true,
  includeSegment = true,
  includeEbmlHeader = true,
} = {}) {
  const videoFields = [];
  if (includeVideoElement) {
    videoFields.push(
      ebmlElement(EBML_ID.pixelWidth, ebmlUintBytes(width)),
      ebmlElement(EBML_ID.pixelHeight, ebmlUintBytes(height)),
    );
    if (alphaMode !== null)
      videoFields.push(ebmlElement(EBML_ID.alphaMode, ebmlUintBytes(alphaMode)));
  }
  const trackEntry = ebmlElement(
    EBML_ID.trackEntry,
    Buffer.concat([
      ebmlElement(EBML_ID.trackType, ebmlUintBytes(trackType)),
      ebmlStringElement(EBML_ID.codecId, codecId),
      ebmlElement(EBML_ID.video, Buffer.concat(videoFields)),
    ]),
  );
  const tracks = ebmlElement(EBML_ID.tracks, trackEntry);
  const segment = includeSegment ? ebmlElement(EBML_ID.segment, tracks) : tracks;
  const ebmlHeader = includeEbmlHeader
    ? ebmlElement(
        EBML_ID.ebmlHeader,
        Buffer.concat([
          ebmlElement(0x4286, ebmlUintBytes(1)),
          ebmlElement(0x42f7, ebmlUintBytes(1)),
          ebmlElement(0x42f2, ebmlUintBytes(4)),
          ebmlElement(0x42f3, ebmlUintBytes(8)),
          ebmlStringElement(EBML_ID.docType, docType),
          ebmlElement(0x4287, ebmlUintBytes(4)),
          ebmlElement(0x4285, ebmlUintBytes(4)),
        ]),
      )
    : Buffer.alloc(0);
  return Buffer.concat([ebmlHeader, segment]);
}
