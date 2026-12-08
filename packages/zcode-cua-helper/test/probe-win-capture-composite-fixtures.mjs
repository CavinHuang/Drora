// 回归夹具（W12 验收口径）：probe-win-capture-composite.mjs 的 S2 合成图像与场景结果，供同目录
// probe-win-capture-composite-popup.node-test.mjs 与 probe-win-capture-composite-popup-review.node-test.mjs 共用。
// 这里只有夹具，没有用例；两个测试文件各自断言。
import zlib from "node:zlib";
import { compositeMetrics } from "../native/reverse/probe-win-capture-composite.mjs";

// ── 最小 PNG 编码器（RGBA8 / filter 0 / 单 IDAT）：只为让合成图像走探针自己的 decodePngRgba ──
const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const pngChunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};
const encodePng = ({ width, height, rgba }) => {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1)
    Buffer.from(rgba.buffer, y * width * 4, width * 4).copy(raw, y * (width * 4 + 1) + 1);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", zlib.deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
};
const pngB64Of = (image) => encodePng(image).toString("base64");

// 确定性纹理：每个像素取值不同，任何平移都能被像素度量识别
export const texture = (width, height) => {
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    rgba[i * 4] = (i * 37) & 255;
    rgba[i * 4 + 1] = (i * 91 + 7) & 255;
    rgba[i * 4 + 2] = (i * 13 + 200) & 255;
    rgba[i * 4 + 3] = 255;
  }
  return { width, height, rgba };
};
export const px = (image, x, y) => (y * image.width + x) * 4;

// ── S2 合成夹具：96×72 画布，弹窗矩形 [20, 12, 24, 16]（384 px，占画幅 5.6%） ──
export const KINDS = ["contextMenu", "altFMenu", "findDialog"];
export const ROOT_BOUNDS = [100, 100, 96, 72];
export const RECT = [20, 12, 24, 16];
export const RECT_AREA = RECT[2] * RECT[3];
export const PID = 4242;
export const EXE = "C:\\Windows\\System32\\notepad.exe";
export const ROOT_HWND = 1001;
export const base = texture(96, 72);

/**
 * 弹窗贴片：先照抄基线在矩形内的像素（这些像素对基线没有差异），再把前 diffPx 个像素异或 mask。
 * diffPx / 384 就是本侧的弹窗区基线差异占比；mask ≥ 0x40 保证异或后每通道差 ≥ 64。
 */
export const popupPatch = ({ diffPx = 25, mask = 0x80 } = {}) => {
  const patch = { width: RECT[2], height: RECT[3], rgba: new Uint8Array(RECT_AREA * 4) };
  for (let i = 0; i < RECT_AREA; i += 1) {
    const x = RECT[0] + (i % RECT[2]);
    const y = RECT[1] + Math.floor(i / RECT[2]);
    const o = px(base, x, y);
    patch.rgba.set(base.rgba.subarray(o, o + 4), i * 4);
    if (i < diffPx) {
      patch.rgba[i * 4] ^= mask;
      patch.rgba[i * 4 + 1] ^= mask;
      patch.rgba[i * 4 + 2] ^= mask;
    }
  }
  return patch;
};
/** 复合截图：基线 + 矩形内换成贴片像素。 */
export const compositeOf = (patch) => {
  const out = texture(96, 72);
  out.rgba.set(base.rgba);
  for (let y = 0; y < patch.height; y += 1) {
    out.rgba.set(
      patch.rgba.subarray(y * patch.width * 4, (y + 1) * patch.width * 4),
      px(out, RECT[0], RECT[1] + y),
    );
  }
  return out;
};
/** 把图像里从 (x, y) 起的前 n 个像素（行主序）各通道加 delta。 */
export const bump = (image, x, y, n, delta) => {
  for (let i = 0; i < n; i += 1) {
    const cx = x + (i % image.width);
    const cy = y + Math.floor(i / image.width);
    const o = px(image, cx, cy);
    image.rgba[o] = (image.rgba[o] + delta) & 255;
    image.rgba[o + 1] = (image.rgba[o + 1] + delta) & 255;
    image.rgba[o + 2] = (image.rgba[o + 2] + delta) & 255;
  }
  return image;
};
/**
 * 矩形外的每个像素漂移 ±3（不回绕）：不进矩形内的像素计数与平均绝对差；整幅门禁（容差 24）也看不见。
 */
export const driftOutside = (image) => {
  for (let o = 0; o < image.rgba.length; o += 4) {
    const x = Math.floor(o / 4) % image.width;
    const y = Math.floor(Math.floor(o / 4) / image.width);
    if (x >= RECT[0] && x < RECT[0] + RECT[2] && y >= RECT[1] && y < RECT[1] + RECT[3]) continue;
    for (let c = 0; c < 3; c += 1) image.rgba[o + c] += image.rgba[o + c] <= 240 ? 3 : -3;
  }
  return image;
};
/** 对矩形内每个像素的 RGB 各做一次变换（alpha 不动）：fn(通道值, 通道序号, 该像素首通道的偏移)。 */
export const mapRectRgb = (image, fn, [ox, oy] = [RECT[0], RECT[1]]) => {
  for (let y = 0; y < RECT[3]; y += 1) {
    for (let x = 0; x < RECT[2]; x += 1) {
      const o = px(image, ox + x, oy + y);
      for (let c = 0; c < 3; c += 1) image.rgba[o + c] = fn(image.rgba[o + c], c, o);
    }
  }
  return image;
};
/** 把矩形内每个像素的 alpha 置为 a（RGB 不动）；贴片大小等于矩形时原点传 [0, 0]。 */
export const setRectAlpha = (image, a, [ox, oy] = [RECT[0], RECT[1]]) => {
  for (let y = 0; y < RECT[3]; y += 1)
    for (let x = 0; x < RECT[2]; x += 1) image.rgba[px(image, ox + x, oy + y) + 3] = a;
  return image;
};
/** 我方弹窗区按 opacity 不透明度合成：B = opacity × 贴片像素 + (1 − opacity) × 基线像素（逐通道四舍五入）。 */
export const compositeAtOpacity = (opacity) => {
  const out = compositeOf(popupPatch({ diffPx: 25 }));
  for (let y = 0; y < RECT[3]; y += 1) {
    for (let x = 0; x < RECT[2]; x += 1) {
      const o = px(out, RECT[0] + x, RECT[1] + y);
      const b = px(base, RECT[0] + x, RECT[1] + y);
      for (let c = 0; c < 3; c += 1)
        out.rgba[o + c] = Math.round(opacity * out.rgba[o + c] + (1 - opacity) * base.rgba[b + c]);
    }
  }
  return out;
};

export const captureOk = (image, { captured = null } = {}) => ({
  kind: "promise_resolved",
  settledWithinTick: false,
  outcome: {
    ok: true,
    format: "png",
    width: image.width,
    height: image.height,
    bounds: null,
    keys: [
      "ok",
      "data",
      "width",
      "height",
      "format",
      ...(captured ? ["captured", "gaps"] : []),
    ].sort(),
    ...(captured ? { captured, gaps: [] } : {}),
  },
  decoded: { width: image.width, height: image.height },
  pngB64: pngB64Of(image),
});
export const captureFail = (error) => ({
  kind: "promise_resolved",
  settledWithinTick: false,
  outcome: { ok: false, error, keys: ["ok", "error"] },
});
export const STATE = { visible: true, iconic: false, alive: true };

/**
 * 一侧的 S2 场景结果（与 run() 的输出同形）。kindsSpec[kind]：
 *   patch(make)   该种弹窗的贴片（默认 popupPatch({ diffPx: 25 })）
 *   composite(make) 该种弹窗的复合截图（默认 compositeOf(贴片)）
 *   P(entry) / B(entry, hwnd)  替换整条抓图记录（例如改成失败返回）
 *   mutate(entry) metrics 算完之后再改记录（例如把 pngB64 弄坏）
 */
export const buildSide = (sideTag, kindsSpec = {}) => {
  const root = {
    windowId: ROOT_HWND,
    pid: PID,
    expectedCanonicalBundleId: EXE,
    expectedBounds: ROOT_BOUNDS,
  };
  const out = {
    root,
    A: captureOk(base),
    C0: captureOk(base, { captured: [{ window_id: ROOT_HWND, pid: PID }] }),
    kinds: [],
  };
  KINDS.forEach((kind, i) => {
    const spec = kindsSpec[kind] ?? {};
    const hwnd = (sideTag === "official" ? 2001 : 3001) + i;
    const popup = {
      h: hwnd,
      pid: PID,
      cls: "#32768",
      title: "",
      owner: 0,
      ownerIsRoot: false,
      exb: [120, 112, 24, 16],
      ex: 0,
    };
    const k = {
      kind,
      popup,
      stateOpen: STATE,
      surfaces: { kind: "sync_return", surfaceCount: 2, root: null, popup: null },
    };
    if (spec.setupFailed) {
      out.kinds.push({ ...k, setupFailed: spec.setupFailed, facts: null });
      return;
    }
    const patch = spec.patch?.(popupPatch) ?? popupPatch({ diffPx: 25 });
    const composite = spec.composite?.((p = patch) => compositeOf(p)) ?? compositeOf(patch);
    const captured = [
      { window_id: ROOT_HWND, pid: PID },
      { window_id: hwnd, pid: PID },
    ];
    k.P = spec.P?.(captureOk(patch)) ?? captureOk(patch);
    const compositeEntry = captureOk(composite, { captured });
    k.B = spec.B?.(compositeEntry, hwnd) ?? compositeEntry;
    k.stateAfterP = STATE;
    k.stateAfterB = STATE;
    k.stateClosed = { ...STATE, visible: false };
    k.metrics = compositeMetrics(k, root, popup, out.A);
    spec.mutate?.(k);
    out.kinds.push(k);
  });
  return out;
};
export const bothSides = (officialSpec = {}, rebuiltSpec = {}) => ({
  off: buildSide("official", officialSpec),
  reb: buildSide("rebuilt", rebuiltSpec),
});
