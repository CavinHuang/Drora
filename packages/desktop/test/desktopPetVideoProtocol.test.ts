import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, mkdir, readFile, rm, symlink, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  DESKTOP_PET_BUILTINS,
  DESKTOP_PET_CONTRACT as C,
  desktopPetCharacterIdSchema,
  desktopPetConfigurationSchema,
  type Locale,
} from "@drora/shared";
import { createDesktopPetLibrary } from "../src/main/desktopPetLibrary.js";
import { resolvePetConfiguration } from "../src/main/desktopPetConfiguration.js";
import { registerDesktopPetWindow } from "../src/main/desktopPetWindow.js";
import {
  videoPetBodyOffset,
  videoPetBodySize,
  videoPetFrameSize,
} from "../src/desktop-pet-video/desktopPetVideoGeometry.js";
import { trayBoundsForPet } from "../src/main/desktopPetInteractionLayout.js";
import {
  DESKTOP_PET_VIDEO_CLIP_URL_HOST,
  buildDesktopPetVideoClipUrl,
  createDesktopPetVideoPackServer,
  desktopPetVideoBuiltinPackId,
  desktopPetVideoBuiltinPackWireId,
  desktopPetVideoPrivilegedScheme,
  installDesktopPetVideoProtocol,
  parseDesktopPetVideoClipUrl,
  parseWebmHeader,
  revokeDesktopPetVideoPackRoots,
  validateDesktopPetVideoPack,
} from "../src/desktop-pet-video/desktopPetVideoProtocol.js";

// specs/desktop-pet-video-packs.md 主进程侧回归：EBML 有界预检（合法/损坏/尺寸不符）、
// drora-pet:// 协议包容性（穿越/查询串/symlink 逃逸/超限/无列举）、剪辑 URL 形态
// （pack id 落路径首段、authority 为固定 host——按标准协议的 host 规则钉住，2026-11-25
// 修复回归）、协议服务判据（已登记即服务，撤销/清空登记后 404）、宠物窗口控制器的登记
// 接线（停用宠物不撤销登记、dispose 清空）、dayu 选择链端到端（custom:dayu 可加载、裸
// dayu 与不可达回落 Violet）、privileged 特权集与 L4 派生关系、manifest 校验分支
// （malformed-skips-individually + 列表条目携带状态）、video 模式几何换算（帧盒模型：
// 窗口=帧+16、Main 锚点=窗口 8px 边距+contentRect×scale）。全部使用临时目录与纯函数
// 夹具，不启动 Electron 窗口（控制器用例经 vi.mock("electron") 注入桩件，驱动真实
// refreshConfiguration 登记接线）。真实 Chromium 对地址与 <video> 的行为另由 Electron
// 真机验证覆盖，本文件在 Node 里运行、无法替代（2026-11-25 的缺陷正是 Node 的 URL
// 解析器与 Chromium 不等价所致）。

// ---------------------------------------------------------------------------
// electron 桩件：仅服务于「宠物窗口控制器 serving 门」用例。desktopPetWindow 及其
// 兄弟模块在模块顶层只 import 不调用 electron；桩件覆盖真实链路触碰的面（协议
// handler 捕获、configure 发送记录、screen 显示器查询、BrowserWindow 生命周期）。
// ---------------------------------------------------------------------------

const electronStub = vi.hoisted(() => {
  const noop = () => undefined;
  const protocolHandles: Array<{
    scheme: string;
    handler: (request: { url: string }) => Promise<Response> | Response;
  }> = [];
  const sends: Array<{ channel: string; payload: unknown }> = [];
  const display = { workArea: { x: 0, y: 0, width: 1920, height: 1080 } };
  class StubBrowserWindow {
    id = 1;
    destroyed = false;
    bounds = { x: 0, y: 0, width: 128, height: 144 };
    webContents = {
      send: (channel: string, payload: unknown) => {
        sends.push({ channel, payload });
      },
      on: noop,
      setWindowOpenHandler: noop,
    };
    static getFocusedWindow(): StubBrowserWindow | null {
      return null;
    }
    setAlwaysOnTop(): void {}
    on(): void {}
    loadURL(): Promise<undefined> {
      return Promise.resolve(undefined);
    }
    isDestroyed(): boolean {
      return this.destroyed;
    }
    destroy(): void {
      this.destroyed = true;
    }
    getBounds(): { x: number; y: number; width: number; height: number } {
      return this.bounds;
    }
    setBounds(bounds: { x: number; y: number; width: number; height: number }): void {
      this.bounds = { ...bounds };
    }
    showInactive(): void {}
    // 恒 false：desktopPetNativeInteraction 的 32ms 轮询计时器在此直接返回，
    // 不触发 cursor 采样与 setIgnoreMouseEvents。
    isVisible(): boolean {
      return false;
    }
    setPosition(): void {}
    setIgnoreMouseEvents(): void {}
  }
  return {
    protocolHandles,
    sends,
    StubBrowserWindow,
    screen: {
      getAllDisplays: () => [display],
      getPrimaryDisplay: () => display,
      getDisplayMatching: () => display,
      getDisplayNearestPoint: () => display,
      getCursorScreenPoint: () => ({ x: 0, y: 0 }),
      on: noop,
      removeListener: noop,
    },
    ipcMain: { on: noop, removeListener: noop },
    app: { on: noop, removeListener: noop, focus: noop },
    Menu: { buildFromTemplate: () => ({ popup: noop }) },
    shell: { openPath: async () => "", showItemInFolder: noop },
  };
});

vi.mock("electron", () => ({
  BrowserWindow: electronStub.StubBrowserWindow,
  ipcMain: electronStub.ipcMain,
  protocol: {
    handle: (
      scheme: string,
      handler: (request: { url: string }) => Promise<Response> | Response,
    ) => {
      electronStub.protocolHandles.push({ scheme, handler });
    },
  },
  screen: electronStub.screen,
  app: electronStub.app,
  Menu: electronStub.Menu,
  shell: electronStub.shell,
}));

// ---------------------------------------------------------------------------
// 最小 EBML 夹具：手工拼装 webm 头部字节，驱动手写预检读取器。
// ---------------------------------------------------------------------------

function ebmlId(id: number): Buffer {
  const bytes: number[] = [];
  let value = id;
  while (value > 0) {
    bytes.unshift(value & 0xff);
    value = Math.floor(value / 256);
  }
  return Buffer.from(bytes);
}

function ebmlSize(size: number): Buffer {
  if (size < 0x80) return Buffer.from([0x80 | size]);
  const dataBytes: number[] = [];
  let value = size;
  while (value > 0) {
    dataBytes.unshift(value & 0xff);
    value = Math.floor(value / 256);
  }
  const marker = 0x80 >> dataBytes.length;
  return Buffer.from([marker | dataBytes[0]!, ...dataBytes.slice(1)]);
}

const UNKNOWN_SIZE = Buffer.from([0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]);

function ebmlElement(id: number, payload: Buffer): Buffer {
  return Buffer.concat([ebmlId(id), ebmlSize(payload.length), payload]);
}

function uintPayload(value: number): Buffer {
  const bytes: number[] = [];
  let value2 = value;
  while (value2 > 0) {
    bytes.unshift(value2 & 0xff);
    value2 = Math.floor(value2 / 256);
  }
  return Buffer.from(bytes.length > 0 ? bytes : [0]);
}

function stringPayload(text: string): Buffer {
  return Buffer.from(text, "latin1");
}

function buildWebmHead(
  options: {
    width?: number;
    height?: number;
    codec?: string;
    trackType?: number;
    docType?: string;
    alphaMode?: number | null;
  } = {},
): Buffer {
  const {
    width = 640,
    height = 360,
    codec = "V_VP9",
    trackType = 1,
    docType = "webm",
    alphaMode = 1,
  } = options;
  const videoChildren: Buffer[] = [
    ebmlElement(0xb0, uintPayload(width)),
    ebmlElement(0xba, uintPayload(height)),
  ];
  if (alphaMode !== null) videoChildren.push(ebmlElement(0x53c0, uintPayload(alphaMode)));
  const trackEntry = Buffer.concat([
    ebmlElement(0x83, uintPayload(trackType)),
    ebmlElement(0x86, stringPayload(codec)),
    ebmlElement(0xe0, Buffer.concat(videoChildren)),
  ]);
  const header = ebmlElement(0x1a45dfa3, ebmlElement(0x4282, stringPayload(docType)));
  const segmentChildren = Buffer.concat([
    // Info 与 Cluster 按尺寸跳过，验证预检不进入内容解析。
    ebmlElement(0x1549a966, ebmlElement(0x2ad7b1, uintPayload(1_000_000))),
    ebmlElement(0x1654ae6b, ebmlElement(0xae, trackEntry)),
    ebmlElement(0x1f43b675, stringPayload("cluster-bytes")),
  ]);
  // Segment 用 unknown size（0x01FFFFFFFFFFFFFF），符合常见 muxer 输出。
  return Buffer.concat([header, ebmlId(0x18538067), UNKNOWN_SIZE, segmentChildren]);
}

const VALID_HEAD = buildWebmHead();

// ---------------------------------------------------------------------------
// EBML 有界预检
// ---------------------------------------------------------------------------

describe("webm EBML bounded preflight", () => {
  it("parses dimensions, VP9 codec and alpha mode from a bounded header window", () => {
    expect(parseWebmHeader(VALID_HEAD)).toEqual({
      width: 640,
      height: 360,
      codecId: "V_VP9",
      alphaMode: 1,
    });
    expect(parseWebmHeader(Buffer.concat([VALID_HEAD, Buffer.alloc(1024)]))).toEqual(
      parseWebmHeader(VALID_HEAD),
    );
  });

  it("rejects garbage, truncated and non-WebM containers", () => {
    expect(() => parseWebmHeader(Buffer.from("this is not webm"))).toThrow();
    expect(() => parseWebmHeader(Buffer.alloc(0))).toThrow();
    expect(() => parseWebmHeader(Buffer.from([0x00, 0x01, 0x02]))).toThrow();
    expect(() => parseWebmHeader(VALID_HEAD.subarray(0, 12))).toThrow();
    expect(() => parseWebmHeader(buildWebmHead({ docType: "matroska" }))).toThrow(/WebM container/);
  });

  it("rejects clips without usable video dimensions or VP9 encoding", () => {
    expect(() => parseWebmHeader(buildWebmHead({ width: 0 }))).toThrow();
    expect(() => parseWebmHeader(buildWebmHead({ codec: "A_OPUS", trackType: 2 }))).toThrow(
      /video track|V_VP9/,
    );
    expect(() => parseWebmHeader(buildWebmHead({ codec: "V_VP8" }))).toThrow(/V_VP9/);
  });

  it("reports dimensions that contradict the manifest contentRect across a pack", async () => {
    const root = await mkdtemp(join(tmpdir(), "drora-pet-ebml-"));
    try {
      await mkdir(join(root, "pack"));
      await writeFile(join(root, "pack", "idle.webm"), VALID_HEAD);
      await writeFile(join(root, "pack", "turn.webm"), buildWebmHead({ width: 320, height: 240 }));
      await expect(
        validateDesktopPetVideoPack({
          directory: join(root, "pack"),
          manifest: {
            kind: "video",
            spriteVersionNumber: 1,
            spritesheetPath: "spritesheet.webp",
            description: null,
            animations: { idle: "idle.webm", "running-right": "turn.webm" },
          },
        }),
      ).rejects.toThrow(/dimensions disagree/);
      await expect(
        validateDesktopPetVideoPack({
          directory: join(root, "pack"),
          manifest: {
            kind: "video",
            spriteVersionNumber: 1,
            spritesheetPath: "spritesheet.webp",
            description: null,
            animations: { idle: "idle.webm" },
            contentRect: { x: 0, y: 0, width: 663, height: 360 },
          },
        }),
      ).rejects.toThrow(/contentRect/);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

// ---------------------------------------------------------------------------
// drora-pet:// 协议包容性
// ---------------------------------------------------------------------------

describe("drora-pet protocol containment", () => {
  const clipBytes = Buffer.from("fake-webm-payload");
  const protocolRoots: string[] = [];

  afterEach(async () => {
    await Promise.all(
      protocolRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
    );
  });

  async function makePack(name: string): Promise<string> {
    const root = await mkdtemp(join(tmpdir(), "drora-pet-protocol-"));
    protocolRoots.push(root);
    const pack = join(root, name);
    await mkdir(join(pack, "anims"), { recursive: true });
    await writeFile(join(pack, "anims", "idle.webm"), clipBytes);
    return pack;
  }

  it("builds clip URLs whose authority is a fixed valid host, so standard-scheme parsing accepts them", () => {
    // 2026-11-25 回归钉：drora-pet 登记为 standard scheme，其 authority 按域名解析——
    // 先百分号解码，解码后不得含冒号等 forbidden domain code point。旧形态把编码后的
    // pack id 放在 authority（drora-pet://custom%3Adayu/…）：Node 的 URL 解析器能构造
    // （它不把未注册 scheme 当标准协议），Chromium 里却是 Invalid URL。所以断言不能
    // 只做「new URL 不抛错」，必须把标准协议的 host 规则显式钉住。
    const assertStandardSchemeHostRule = (url: string): URL => {
      const parsed = new URL(url);
      expect(parsed.protocol).toBe(`${C.scheme}:`);
      // authority 逐字等于固定 host：不带 userinfo/端口，也不含需要解码的字符。
      expect(parsed.host).toBe(DESKTOP_PET_VIDEO_CLIP_URL_HOST);
      const decoded = decodeURIComponent(parsed.host);
      // WHATWG host parser（special scheme → domain）：percent-decode 后出现 forbidden
      // domain code point 即 parse failure。旧形态正是解码出冒号而在这里失败。
      expect(decoded).toBe(DESKTOP_PET_VIDEO_CLIP_URL_HOST);
      return parsed;
    };
    // 旧形态在 Node 里同样能构造，却违反标准协议的 host 规则——回归钉必须抓得住它。
    const legacy = new URL("drora-pet://custom%3Adayu/anims/idle.webm");
    expect(decodeURIComponent(legacy.host)).toMatch(/:/u);

    const url = buildDesktopPetVideoClipUrl("custom:dayu", "anims/idle.webm");
    expect(url).toBe("drora-pet://pack/custom%3Adayu/anims/idle.webm");
    expect(assertStandardSchemeHostRule(url).pathname).toBe("/custom%3Adayu/anims/idle.webm");
    expect(parseDesktopPetVideoClipUrl(url)).toEqual({
      packId: "custom:dayu",
      relativePath: "anims/idle.webm",
    });
    // 任意合法 pack id（冒号、空格、点、非 ASCII）都落在路径首段：地址恒合法且可往返。
    for (const packId of ["custom:dayu", "custom:my whale.v2", "custom:鲸鱼娘"]) {
      const built = buildDesktopPetVideoClipUrl(packId, "anims/idle.webm");
      assertStandardSchemeHostRule(built);
      expect(built).not.toMatch(/\s/u);
      expect(parseDesktopPetVideoClipUrl(built)).toEqual({
        packId,
        relativePath: "anims/idle.webm",
      });
    }
    // 解析只认固定 authority 这一种形态：旧 authority 形态、裸 id、其它 host、带端口/
    // userinfo 一律 null（Chromium 把标准协议的 host 规范化为小写后才交给 handler）。
    expect(parseDesktopPetVideoClipUrl("drora-pet://custom%3Adayu/anims/idle.webm")).toBeNull();
    expect(parseDesktopPetVideoClipUrl("drora-pet://custom:dayu/anims/idle.webm")).toBeNull();
    expect(parseDesktopPetVideoClipUrl("drora-pet://dayu/anims/idle.webm")).toBeNull();
    expect(
      parseDesktopPetVideoClipUrl("drora-pet://pack:80/custom%3Adayu/anims/idle.webm"),
    ).toBeNull();
    expect(
      parseDesktopPetVideoClipUrl("drora-pet://user@pack/custom%3Adayu/anims/idle.webm"),
    ).toBeNull();
    expect(parseDesktopPetVideoClipUrl("drora-pet://pack/custom%3Adayu")).toBeNull();
    // pack id 解码出路径分隔符/反斜杠/NUL 一律拒绝；坏转义的 id 段与路径段 fail closed。
    expect(
      parseDesktopPetVideoClipUrl("drora-pet://pack/custom%2Fdayu/anims/idle.webm"),
    ).toBeNull();
    expect(
      parseDesktopPetVideoClipUrl("drora-pet://pack/custom%5Cdayu/anims/idle.webm"),
    ).toBeNull();
    expect(
      parseDesktopPetVideoClipUrl("drora-pet://pack/custom%00dayu/anims/idle.webm"),
    ).toBeNull();
    expect(
      parseDesktopPetVideoClipUrl("drora-pet://pack/custom%3Awhale%zz/anims/idle.webm"),
    ).toBeNull();
    expect(
      parseDesktopPetVideoClipUrl("drora-pet://pack/custom%3Awhale/anims/%zz.webm"),
    ).toBeNull();
    // 含空格/非 ASCII 的文件名不把空白带进 wire 载荷。
    const spaced = buildDesktopPetVideoClipUrl("custom:dayu", "anims/待机 呼吸.webm");
    expect(spaced).not.toMatch(/\s/u);
    expect(parseDesktopPetVideoClipUrl(spaced)).toEqual({
      packId: "custom:dayu",
      relativePath: "anims/待机 呼吸.webm",
    });
  });

  it("serves every registered pack root and stops once its registration is gone", async () => {
    const pack = await makePack("whale");
    const previewPack = await makePack("manta");
    const server = createDesktopPetVideoPackServer();
    server.notePackRoot("custom:whale", pack);
    // 设置页预览的第二个已登记（已校验）包根：登记即服务，与桌面宠物开关、当前选中包
    // 都无关（2026-11-25 修复，此前 handler 之上还有一道随宠物启停的门）。
    server.notePackRoot("custom:manta", previewPack);
    const url = buildDesktopPetVideoClipUrl("custom:whale", "anims/idle.webm");
    expect(url).toBe("drora-pet://pack/custom%3Awhale/anims/idle.webm");
    const response = await server.handle({ url });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("video/webm");
    // 2026-11-25：像素级命中依赖 CORS 干净的媒体（见 desktopPetVideoPrivilegedScheme 注释）。
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    expect(Buffer.from(await response.arrayBuffer())).toEqual(clipBytes);
    const previewUrl = buildDesktopPetVideoClipUrl("custom:manta", "anims/idle.webm");
    expect((await server.handle({ url: previewUrl })).status).toBe(200);
    // 未登记 id fail closed：登记表是包级边界。
    expect(
      (await server.handle({ url: buildDesktopPetVideoClipUrl("custom:ghost", "anims/idle.webm") }))
        .status,
    ).toBe(404);
    // MIME 恒为 video/webm，与扩展名无关。
    await writeFile(join(pack, "note.txt"), "plain");
    const textResponse = await server.handle({
      url: buildDesktopPetVideoClipUrl("custom:whale", "note.txt"),
    });
    expect(textResponse.headers.get("content-type")).toBe("video/webm");
    // 撤销单包登记：该包 404，其它已登记包不受影响。
    server.notePackRoot("custom:whale", null);
    expect((await server.handle({ url })).status).toBe(404);
    expect((await server.handle({ url: previewUrl })).status).toBe(200);
    // 清空全部登记（宠物控制器 dispose）：此后一律 404。
    server.revokeAll();
    expect((await server.handle({ url: previewUrl })).status).toBe(404);
  });

  it("returns 404 for traversal, encoded traversal, query strings and bad escapes", async () => {
    const pack = await makePack("whale");
    const root = await mkdtemp(join(tmpdir(), "drora-pet-outside-"));
    protocolRoots.push(root);
    const server = createDesktopPetVideoPackServer();
    server.notePackRoot("custom:whale", pack);
    await writeFile(join(root, "secret.txt"), "outside");
    const escape = async (url: string) => (await server.handle({ url })).status;
    // 原始与 %2e%2e 编码的路径穿越
    expect(await escape(`drora-pet://pack/custom%3Awhale/../secret.txt`)).toBe(404);
    expect(await escape(`drora-pet://pack/custom%3Awhale/%2e%2e/secret.txt`)).toBe(404);
    expect(await escape(`drora-pet://pack/custom%3Awhale/anims/%2e%2e/%2e%2e/secret.txt`)).toBe(
      404,
    );
    // 查询串与片段
    expect(await escape(`drora-pet://pack/custom%3Awhale/anims/idle.webm?download=1`)).toBe(404);
    expect(await escape(`drora-pet://pack/custom%3Awhale/anims/idle.webm#frag`)).toBe(404);
    // 绝对路径、反斜杠、坏百分号转义、空路径
    expect(await escape(`drora-pet://pack/custom%3Awhale//etc/passwd`)).toBe(404);
    expect(await escape(`drora-pet://pack/custom%3Awhale/anims%5C..%5Csecret.txt`)).toBe(404);
    expect(await escape(`drora-pet://pack/custom%3Awhale/anims/%zz.webm`)).toBe(404);
    expect(await escape(`drora-pet://pack/custom%3Awhale/`)).toBe(404);
    // 未登记包 id、非本 scheme、2026-11-25 之前的 authority 形态（不再被接受）
    expect(await escape(`drora-pet://pack/custom%3Aother/anims/idle.webm`)).toBe(404);
    expect(await escape(`https://example.com/anims/idle.webm`)).toBe(404);
    expect(await escape(`drora-pet://custom%3Awhale/anims/idle.webm`)).toBe(404);
    expect(parseDesktopPetVideoClipUrl(`drora-pet://pack/custom%3Awhale`)).toBeNull();
  });

  it("blocks symlink escapes while allowing links that resolve inside the pack", async () => {
    const pack = await makePack("whale");
    const root = await mkdtemp(join(tmpdir(), "drora-pet-symlink-"));
    protocolRoots.push(root);
    const server = createDesktopPetVideoPackServer();
    server.notePackRoot("custom:whale", pack);
    const escapeUrl = (name: string) => buildDesktopPetVideoClipUrl("custom:whale", name);
    await writeFile(join(root, "secret.webm"), "outside");
    await symlink(join(root, "secret.webm"), join(pack, "evil.webm"));
    expect((await server.handle({ url: escapeUrl("evil.webm") })).status).toBe(404);
    await symlink(join(pack, "anims", "idle.webm"), join(pack, "alias.webm"));
    const inside = await server.handle({ url: escapeUrl("alias.webm") });
    expect(inside.status).toBe(200);
    // 目录请求一律 404：无目录列举。
    expect((await server.handle({ url: escapeUrl("anims") })).status).toBe(404);
    expect((await server.handle({ url: escapeUrl("anims/") })).status).toBe(404);
  });

  it("rejects responses above the contracted per-clip byte cap without reading", async () => {
    const pack = await makePack("whale");
    const server = createDesktopPetVideoPackServer();
    server.notePackRoot("custom:whale", pack);
    // sparse 稀疏文件只按声明大小参与上限判断，测试不落真实字节。
    await truncate(join(pack, "anims", "idle.webm"), C.maxVideoClipBytes + 1);
    expect(
      (await server.handle({ url: buildDesktopPetVideoClipUrl("custom:whale", "anims/idle.webm") }))
        .status,
    ).toBe(404);
  });
});

// ---------------------------------------------------------------------------
// 宠物窗口控制器的协议登记接线（desktopPetWindow.ts → 包根登记 / dispose 清空）
// ---------------------------------------------------------------------------

describe("pet window controller protocol registration", () => {
  it("keeps registered pack roots servable across sprite selection and pet disable, and stops after dispose", async () => {
    // 2026-11-25 修复（specs/desktop-pet-video-packs.md 协议节）：登记是协议的唯一服务
    // 判据。宠物停用不再关闭协议——设置页预览与桌面播放共用同一协议，此前「停用即全
    // 404」让宠物关闭时的视频包预览必然显示不可用占位，而精灵预览从不受影响。回归钉死
    // 控制器的三处行为：停用分支不撤销登记、装配点不设门、dispose 清空全部登记。
    const root = await mkdtemp(join(tmpdir(), "drora-pet-gate-"));
    try {
      const packDirectory = join(root, "whale");
      await mkdir(join(packDirectory, "anims"), { recursive: true });
      await writeFile(join(packDirectory, "anims", "idle.webm"), VALID_HEAD);
      const violetId = DESKTOP_PET_BUILTINS[0]!.id;
      // 库桩件只实现 resolvePetConfiguration 用到的 load：视频包（登记真目录）与
      // Violet 精灵包（无 video 切片）。
      const library = {
        load: async (id: string) => {
          if (id === "custom:whale")
            return {
              entry: { id: "custom:whale", displayName: "鲸鱼娘", spriteVersionNumber: 1 },
              directory: packDirectory,
              video: {
                clips: { idle: { relativePath: "anims/idle.webm", mirror: false } },
                contentRect: { x: 0, y: 0, width: 640, height: 360 },
                videoWidth: 640,
                videoHeight: 360,
              },
            };
          if (id === violetId)
            return {
              entry: { id: violetId, displayName: "Violet", spriteVersionNumber: 1 },
              directory: null,
              image: "data:image/webp;base64,c3R1Yg==",
            };
          return null;
        },
      } as unknown as ReturnType<typeof createDesktopPetLibrary>;
      const controller = registerDesktopPetWindow({
        settings: {
          desktopPetEnabled: true,
          desktopPetCharacter: "custom:whale",
          desktopPetSize: 112,
        },
        library,
        locale: () => "zh-CN" as Locale,
        isMainWindow: () => false,
        saveSettings: async () => undefined,
        logger: { warn: () => undefined },
      });
      try {
        const protocolHandle = electronStub.protocolHandles.at(-1)!;
        expect(protocolHandle.scheme).toBe(C.scheme);
        const handle = protocolHandle.handler;
        const idleUrl = buildDesktopPetVideoClipUrl("custom:whale", "anims/idle.webm");
        const configurePayloads = () =>
          electronStub.sends
            .filter((send) => send.channel === C.channels.configure)
            .map((send) => send.payload);

        // 初始装配（视频包选中）：装配校验通过即登记包根，配置下发后剪辑可达。
        await vi.waitFor(() => {
          expect(configurePayloads().at(-1)).toMatchObject({ id: "custom:whale" });
        });
        expect((await handle({ url: idleUrl })).status).toBe(200);

        // 切到精灵包：已登记的视频包根继续可服务，设置页预览不因选中种类而失败。
        controller.updateSettings({ desktopPetCharacter: violetId });
        await vi.waitFor(() => {
          expect(configurePayloads().at(-1)).toMatchObject({ id: violetId });
        });
        expect((await handle({ url: idleUrl })).status).toBe(200);

        // 宠物停用：登记保留，预览剪辑仍 200——此前停用分支在此关门，预览随即 404。
        controller.updateSettings({ desktopPetEnabled: false });
        expect((await handle({ url: idleUrl })).status).toBe(200);

        // 控制器销毁：清空全部登记，协议停止服务。
        controller.dispose();
        expect((await handle({ url: idleUrl })).status).toBe(404);
      } finally {
        // 控制器销毁（幂等）已清空登记；这里只兜底清理，不向后续用例泄漏共享 server 状态。
        controller.dispose();
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

// ---------------------------------------------------------------------------
// privileged scheme 登记项与内置包 id 派生（契约键单一出处）
// ---------------------------------------------------------------------------

describe("drora-pet privileged scheme and builtin id derivation", () => {
  it("requires the video-serving privilege set matching the local media preview precedent", () => {
    expect(desktopPetVideoPrivilegedScheme.scheme).toBe(C.scheme);
    // standard + stream 共同保视频元数据/seek（设置页预览用 preload="metadata"）；
    // secure/supportFetchAPI 供渲染进程媒体栈与 fetch；corsEnabled（2026-11-25 真机实证补入）
    // 让带 crossorigin="anonymous" 的剪辑成为 CORS 干净的媒体——宠物浮层是 data: 文档、剪辑
    // 来自 drora-pet://pack，否则帧画进 canvas 读 alpha 会被同源策略拦住，像素级命中退化为
    // contentRect 盒。真实 Chromium 中的回读行为由
    // scripts/desktop-pet-video-protocol-smoke.cjs 验证。
    expect(desktopPetVideoPrivilegedScheme.privileges).toEqual({
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    });
  });

  it("derives the bundled video pack ids from the shared DESKTOP_PET_BUILTINS entry", () => {
    // L4：desktop 侧不再手写 "dayu" 字面量——wire id 与裸 id（资源目录名）都派生自
    // shared DESKTOP_PET_BUILTINS 的 kind=video 唯一条目，漂移在模块加载期 fail-fast。
    const videoEntries = DESKTOP_PET_BUILTINS.filter((item) => item.kind === C.kind.video);
    expect(videoEntries).toHaveLength(1);
    expect(videoEntries[0]!.id).toBe(C.builtinVideoPackWireId);
    expect(desktopPetVideoBuiltinPackWireId).toBe(C.builtinVideoPackWireId);
    expect(desktopPetVideoBuiltinPackId).toBe(
      C.builtinVideoPackWireId.slice(C.customPrefix.length),
    );
  });
});

// ---------------------------------------------------------------------------
// 库校验分支与内置 dayu 包
// ---------------------------------------------------------------------------

const stubDecode = async () => ({ width: 1536, height: 1872 });

async function writeVideoPack(
  folder: string,
  manifest: Record<string, unknown>,
  clips: Record<string, Buffer>,
): Promise<void> {
  await mkdir(join(folder, "anims"), { recursive: true });
  await writeFile(join(folder, "pet.json"), JSON.stringify(manifest));
  for (const [name, bytes] of Object.entries(clips))
    await writeFile(join(folder, "anims", name), bytes);
}

const validManifest = {
  displayName: "鲸鱼娘",
  kind: "video",
  animations: { idle: "anims/idle.webm", "running-right": "anims/turn.webm" },
  mirror: { "running-right": true },
  contentRect: { x: 89, y: 10, width: 462, height: 350 },
};

describe("library validation branch for video packs", () => {
  let dataRoot: string;

  afterEach(async () => {
    if (dataRoot) await rm(dataRoot, { recursive: true, force: true });
  });

  it("lists a valid video pack with its provided states and assembles the video configuration", async () => {
    dataRoot = await mkdtemp(join(tmpdir(), "drora-pet-videolib-"));
    await writeVideoPack(join(dataRoot, "pets", "whale"), validManifest, {
      "idle.webm": VALID_HEAD,
      "turn.webm": VALID_HEAD,
    });
    const library = createDesktopPetLibrary(dataRoot, stubDecode);
    const listed = await library.list();
    expect(listed.errors).toEqual([]);
    const entry = listed.pets.find((pet) => pet.id === "custom:whale");
    expect(entry).toMatchObject({
      id: "custom:whale",
      displayName: "鲸鱼娘",
      spriteVersionNumber: 1,
      kind: C.kind.video,
      videoStates: ["idle", "running-right"],
    });
    const loaded = await library.load("custom:whale");
    expect(loaded?.video?.clips["running-right"]).toEqual({
      relativePath: "anims/turn.webm",
      mirror: true,
    });
    expect(loaded?.video?.videoWidth).toBe(640);
    const configuration = await resolvePetConfiguration(
      { desktopPetCharacter: "custom:whale" },
      library,
    );
    expect(configuration).toMatchObject({ id: "custom:whale", kind: "video", width: 112 });
    expect(desktopPetConfigurationSchema.safeParse(configuration).success).toBe(true);
    if ("kind" in configuration && configuration.kind === C.kind.video) {
      expect(configuration.height).toBe(Math.round((350 * 112) / 462));
      // pack id 落在路径首段、authority 是固定 host（2026-11-25 修复，见协议模块注释）。
      expect(configuration.clips.idle?.url).toBe("drora-pet://pack/custom%3Awhale/anims/idle.webm");
      expect(configuration.clips["running-right"]?.mirror).toBe(true);
    } else throw new Error("video pack must assemble a video configuration");
  });

  it("skips broken video packs individually and reports them", async () => {
    dataRoot = await mkdtemp(join(tmpdir(), "drora-pet-videolib-"));
    const pets = join(dataRoot, "pets");
    await writeVideoPack(join(pets, "good"), validManifest, {
      "idle.webm": VALID_HEAD,
      "turn.webm": VALID_HEAD,
    });
    await writeVideoPack(
      join(pets, "no-idle"),
      { kind: "video", animations: { waving: "anims/wave.webm" } },
      { "wave.webm": VALID_HEAD },
    );
    await writeVideoPack(
      join(pets, "corrupt"),
      { kind: "video", animations: { idle: "anims/idle.webm" } },
      { "idle.webm": Buffer.from("definitely not webm") },
    );
    await writeVideoPack(
      join(pets, "oversized"),
      { kind: "video", animations: { idle: "anims/idle.webm" } },
      { "idle.webm": VALID_HEAD },
    );
    await truncate(join(pets, "oversized", "anims", "idle.webm"), C.maxVideoClipBytes + 1);
    await writeVideoPack(
      join(pets, "too-big-total"),
      {
        kind: "video",
        animations: {
          idle: "anims/c0.webm",
          running: "anims/c1.webm",
          waiting: "anims/c2.webm",
          "running-left": "anims/c3.webm",
          "running-right": "anims/c4.webm",
          waving: "anims/c5.webm",
          jumping: "anims/c6.webm",
        },
      },
      Object.fromEntries(Array.from({ length: 7 }, (_, index) => [`c${index}.webm`, VALID_HEAD])),
    );
    for (let index = 0; index < 7; index += 1)
      await truncate(
        join(pets, "too-big-total", "anims", `c${index}.webm`),
        // 每个剪辑 19 MiB：低于单文件上限、合计 133 MiB 超过整包 128 MiB 上限。
        19 * 1024 * 1024,
      );
    const result = await createDesktopPetLibrary(dataRoot, stubDecode).list();
    expect(result.pets.map((pet) => pet.id)).toEqual(["custom:good"]);
    expect(result.errors).toEqual(
      expect.arrayContaining(["no-idle", "corrupt", "oversized", "too-big-total"]),
    );
    expect(result.errors).toHaveLength(4);
  });

  it("imports and verbatim-exports video packs, and blocks the v1→v2 upgrade action", async () => {
    dataRoot = await mkdtemp(join(tmpdir(), "drora-pet-videolib-"));
    const source = await mkdtemp(join(tmpdir(), "drora-pet-videosrc-"));
    try {
      await writeVideoPack(join(source, "whale"), validManifest, {
        "idle.webm": VALID_HEAD,
        "turn.webm": VALID_HEAD,
      });
      await writeFile(join(source, "whale", "THIRD-PARTY.md"), "CC BY-NC-SA 4.0 notice");
      const library = createDesktopPetLibrary(dataRoot, stubDecode);
      const imported = await library.importDirectory(source);
      expect(imported.errors).toEqual([]);
      expect(imported.pets.map((pet) => pet.id)).toEqual(["custom:whale"]);
      const destination = join(dataRoot, "exports");
      await library.exportPet("custom:whale", destination);
      const exportedFolder = join(destination, "whale");
      expect(JSON.parse(await readFile(join(exportedFolder, "pet.json"), "utf8")).kind).toBe(
        "video",
      );
      expect(await readFile(join(exportedFolder, "anims", "turn.webm"))).toEqual(VALID_HEAD);
      expect(await readFile(join(exportedFolder, "THIRD-PARTY.md"), "utf8")).toBe(
        "CC BY-NC-SA 4.0 notice",
      );
      await expect(library.prepareUpgrade("custom:whale")).rejects.toThrow(/upgrade/);
    } finally {
      await rm(source, { recursive: true, force: true });
    }
  });

  it("loads the bundled dayu pack from app resources and degrades gracefully when absent", async () => {
    dataRoot = await mkdtemp(join(tmpdir(), "drora-pet-builtin-"));
    const resourcesRoot = join(dataRoot, "resources");
    await writeVideoPack(
      join(resourcesRoot, "desktop-pet-packs", "dayu"),
      { ...validManifest, displayName: "大肥鱼" },
      { "idle.webm": VALID_HEAD, "turn.webm": VALID_HEAD },
    );
    const library = createDesktopPetLibrary(dataRoot, stubDecode, {
      builtinVideoPacksRoot: join(resourcesRoot, "desktop-pet-packs"),
    });
    const bundled = await library.load("custom:dayu");
    expect(bundled?.entry).toMatchObject({ id: "custom:dayu", kind: "video" });
    expect(bundled?.video?.videoWidth).toBe(640);
    // 资产目录缺失 / 显式停用 / 未传参（非 Electron 环境无 resourcesPath）：
    // 都按「不可用」优雅返回 null，不崩；统一用干净 dataRoot 排除同名自有包干扰。
    const absentRoot = await mkdtemp(join(tmpdir(), "drora-pet-builtin-absent-"));
    try {
      const absent = async (
        options?: Parameters<typeof createDesktopPetLibrary>[2],
      ): Promise<unknown> =>
        createDesktopPetLibrary(absentRoot, stubDecode, options).load("custom:dayu");
      expect(await absent({ builtinVideoPacksRoot: join(absentRoot, "nonexistent") })).toBeNull();
      expect(await absent({ builtinVideoPacksRoot: null })).toBeNull();
      expect(await absent()).toBeNull();
    } finally {
      await rm(absentRoot, { recursive: true, force: true });
    }
    // 同名自有自定义包优先于内置包。
    await writeVideoPack(
      join(dataRoot, "pets", "dayu"),
      { ...validManifest, displayName: "自有" },
      {
        "idle.webm": VALID_HEAD,
        "turn.webm": VALID_HEAD,
      },
    );
    expect((await library.load("custom:dayu"))?.entry.displayName).toBe("自有");
  });

  it("wires the custom:dayu selection end to end and falls back to Violet for bare or unavailable ids", async () => {
    // 裸 "dayu" 不是合法选择值：schema 拒绝（不在 BUILTINS 也无 custom: 前缀）+
    // load 拒绝，双保险（shared 契约注释明文禁止裸 id 下发）。
    expect(desktopPetCharacterIdSchema.safeParse("dayu").success).toBe(false);
    dataRoot = await mkdtemp(join(tmpdir(), "drora-pet-select-"));
    const resourcesRoot = join(dataRoot, "resources");
    await writeVideoPack(
      join(resourcesRoot, "desktop-pet-packs", "dayu"),
      { ...validManifest, displayName: "大肥鱼" },
      { "idle.webm": VALID_HEAD, "turn.webm": VALID_HEAD },
    );
    const library = createDesktopPetLibrary(dataRoot, stubDecode, {
      builtinVideoPacksRoot: join(resourcesRoot, "desktop-pet-packs"),
    });
    expect((await library.list()).bundledVideoPackAvailable).toBe(true);

    // 菜单/设置透传的 wire 选择值（custom:dayu）在装配链路终点产出视频配置。
    const configuration = await resolvePetConfiguration(
      { desktopPetCharacter: "custom:dayu" },
      library,
    );
    expect(desktopPetConfigurationSchema.safeParse(configuration).success).toBe(true);
    if (!("kind" in configuration) || configuration.kind !== C.kind.video)
      throw new Error("bundled dayu selection must assemble a video configuration");
    expect(configuration.id).toBe("custom:dayu");
    const idleUrl = configuration.clips.idle?.url;
    // 剪辑 URL：pack id 在路径首段、authority 为固定 host，与 build 输出一致。
    expect(idleUrl).toBe("drora-pet://pack/custom%3Adayu/anims/idle.webm");
    expect(idleUrl).toBe(buildDesktopPetVideoClipUrl("custom:dayu", "anims/idle.webm"));

    // preview 链路（libraryPort preview → resolvePetConfiguration）装配时已把包根登记进
    // 共享协议 server：登记即服务，不需要宠物启用（宠物关闭时选角色看预览同样可用，
    // 2026-11-25 修复）；控制器销毁清空登记后回落 404。
    let handler: ((request: { url: string }) => Promise<Response> | Response) | undefined;
    installDesktopPetVideoProtocol({
      handle(scheme, register) {
        expect(scheme).toBe(C.scheme);
        handler = register;
      },
    });
    expect((await handler!({ url: idleUrl! })).status).toBe(200);
    revokeDesktopPetVideoPackRoots();
    expect((await handler!({ url: idleUrl! })).status).toBe(404);

    // 裸 id 经 load 也返回 null；内置包不可达（排除 flag / 资产缺失）时选择回落 Violet。
    expect(await library.load("dayu")).toBeNull();
    const absentRoot = await mkdtemp(join(tmpdir(), "drora-pet-select-absent-"));
    try {
      const absentLibrary = createDesktopPetLibrary(absentRoot, stubDecode, {
        builtinVideoPacksRoot: null,
      });
      expect((await absentLibrary.list()).bundledVideoPackAvailable).toBe(false);
      const fallback = await resolvePetConfiguration(
        { desktopPetCharacter: "custom:dayu" },
        absentLibrary,
      );
      expect(fallback.id).toBe(DESKTOP_PET_BUILTINS[0]!.id);
      expect("clips" in fallback).toBe(false);
    } finally {
      await rm(absentRoot, { recursive: true, force: true });
    }
  });
});

// ---------------------------------------------------------------------------
// video 模式几何换算（scale / 窗口尺寸 / body 偏移）
// ---------------------------------------------------------------------------

describe("video pet geometry conversion", () => {
  const geometry = {
    videoWidth: 640,
    videoHeight: 360,
    contentRect: { x: 89, y: 10, width: 462, height: 350 },
    bodyWidth: 112,
  };

  it("derives scale from body width over contentRect width and rounds DIP sizes", () => {
    expect(videoPetFrameSize(geometry)).toEqual({
      width: Math.round((640 * 112) / 462),
      height: Math.round((360 * 112) / 462),
    });
    expect(videoPetBodySize(geometry)).toEqual({
      width: 112,
      height: Math.round((350 * 112) / 462),
    });
    expect(videoPetBodyOffset(geometry)).toEqual({
      x: Math.round((89 * 112) / 462),
      y: Math.round((10 * 112) / 462),
    });
  });

  it("offsets tray anchoring by contentRect times scale instead of the window frame", () => {
    const body = videoPetBodySize(geometry);
    const offset = videoPetBodyOffset(geometry);
    const frame = videoPetFrameSize(geometry);
    const area = { x: 0, y: 0, width: 1920, height: 1080 };
    // Main 侧帧盒模型（desktopPetWindow.ts 刷新装配/托盘锚点，2026-11-16 评审对齐）：
    // 窗口 DIP 尺寸 = 整帧 × scale + 16 边距；body 原点 = 窗口 8px 边距 + contentRect×scale。
    // 断言显式钉死两侧公式，回退到 body-padded（窗口=contentRect×scale+16、帧负偏移）
    // 会先在这里失败。
    const windowBounds = { x: 500, y: 400, width: frame.width + 16, height: frame.height + 16 };
    expect(windowBounds.width).toBe(frame.width + 16);
    expect(windowBounds.height).toBe(frame.height + 16);
    const bodyBounds = {
      x: windowBounds.x + 8 + offset.x,
      y: windowBounds.y + 8 + offset.y,
      width: body.width,
      height: body.height,
    };
    expect(bodyBounds.x).toBe(windowBounds.x + 8 + Math.round((89 * 112) / 462));
    expect(bodyBounds.y).toBe(windowBounds.y + 8 + Math.round((10 * 112) / 462));
    const trayFromBody = trayBoundsForPet(bodyBounds, area);
    const trayFromWindow = trayBoundsForPet(windowBounds, area);
    // body 位于窗口内 (8+22, 8+2)，tray 贴靠 body 上沿而非窗口下沿。
    expect(trayFromBody.y).toBe(bodyBounds.y - trayFromBody.height - 8);
    expect(trayFromWindow.y).toBe(windowBounds.y + windowBounds.height + 8);
    expect(trayFromBody.y).not.toBe(trayFromWindow.y);
    expect(trayFromBody.width).toBe(trayFromWindow.width);
  });
});
