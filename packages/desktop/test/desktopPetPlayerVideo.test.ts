import { describe, expect, it, vi } from "vitest";
import type { DesktopPetConfiguration, DesktopPetVideoConfiguration } from "@drora/shared";
import { createDesktopPetPlayer } from "../src/preload/desktopPetPlayer.js";
import {
  createDesktopPetVideoRenderer,
  desktopPetVideoHitPoint,
  isDesktopPetVideoLoopState,
  resolveDesktopPetVideoClip,
  type DesktopPetVideoClipElement,
  type DesktopPetVideoHost,
  type DesktopPetVideoReadback,
} from "../src/desktop-pet-video/desktopPetPlayerVideo.js";

// specs/desktop-pet-video-packs.md 播放器回归：循环/单次回落、回退链、不重启不变量、
// mirror、reduced motion、隐藏暂停/恢复、迟到解码失败丢弃、contentRect 命中映射与
// 帧盒几何（applyGeometry）。末段为 desktopPetPlayer.ts 的视频 configure 交接回归
// （失败不冻结旧精灵动画），以最小 DOM 全局桩驱动真实播放器模块。
// 真实 DOM 的 <video>/canvas 以夹具桩替代（本文件在 drora vitest 清单工程内运行，
// 与 desktopPetVideoPackContract.test.ts 同一 runner；断言只落在注入桩与新模块导出的
// 纯逻辑上，不做真实媒体解码）。

const URLS = {
  idle: "drora-pet://pack/anims/idle.webm",
  running: "drora-pet://pack/anims/work.webm",
  "running-right": "drora-pet://pack/anims/turn.webm",
  waving: "drora-pet://pack/anims/wave.webm",
  failed: "drora-pet://pack/anims/fail.webm",
  review: "drora-pet://pack/anims/review.webm",
} as const;

const CONTENT_RECT = { x: 89, y: 10, width: 462, height: 350 };

const baseConfig = (): DesktopPetVideoConfiguration => ({
  id: "custom:dayu",
  kind: "video",
  badgeCorner: "top-start",
  clips: {
    idle: { url: URLS.idle, mirror: false },
    running: { url: URLS.running, mirror: false },
    "running-right": { url: URLS["running-right"], mirror: true },
    waving: { url: URLS.waving, mirror: false },
    failed: { url: URLS.failed, mirror: false },
  },
  contentRect: CONTENT_RECT,
  videoWidth: 640,
  videoHeight: 360,
  width: 112,
  height: 85,
});

/** 等待 swap/onFailure 微任务链落定（渲染器内无定时器，纯微任务驱动）。 */
const settle = async () => {
  for (let i = 0; i < 8; i += 1) await Promise.resolve();
};

class ClipElementFixture implements DesktopPetVideoClipElement {
  private readonly listeners = new Map<string, Set<() => void>>();
  private rawSrc = "";
  readonly style = {
    position: "",
    left: "",
    top: "",
    width: "",
    height: "",
    transform: "",
    visibility: "",
  };
  loop = false;
  muted = false;
  crossOrigin = "";
  playsInline = false;
  preload = "";
  videoWidth = 0;
  videoHeight = 0;
  duration = 0;
  currentTime = 0;
  paused = true;
  ended = false;
  playCalls = 0;
  srcAssignments = 0;

  get src(): string {
    return this.rawSrc;
  }

  set src(value: string) {
    this.rawSrc = value;
    this.srcAssignments += 1;
    this.ended = false; // 换源重置播放状态（对齐 HTMLMediaElement）
  }

  play(): Promise<void> {
    this.playCalls += 1;
    this.paused = false;
    this.ended = false;
    return Promise.resolve();
  }

  pause(): void {
    this.paused = true;
  }

  addEventListener(type: "loadeddata" | "ended" | "error", listener: () => void): void {
    const set = this.listeners.get(type) ?? new Set<() => void>();
    set.add(listener);
    this.listeners.set(type, set);
  }

  removeEventListener(type: "loadeddata" | "ended" | "error", listener: () => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  emit(type: "loadeddata" | "ended" | "error"): void {
    if (type === "ended") this.ended = true;
    for (const listener of this.listeners.get(type) ?? []) listener();
  }
}

function artFixture() {
  const children: ClipElementFixture[] = [];
  return {
    children,
    style: { position: "", backgroundImage: "" },
    appendChild(child: ClipElementFixture): void {
      children.push(child);
    },
    removeChild(child: ClipElementFixture): void {
      const index = children.indexOf(child);
      if (index >= 0) children.splice(index, 1);
    },
  };
}

function readbackFixture(alpha: (x: number, y: number) => number) {
  const reads: Array<{ x: number; y: number }> = [];
  const readback: DesktopPetVideoReadback = {
    resize() {},
    alphaAt(_element, x, y) {
      reads.push({ x, y });
      return alpha(x, y);
    },
  };
  return { readback, reads };
}

function hostFixture(readback: DesktopPetVideoReadback | null): DesktopPetVideoHost & {
  elements: ClipElementFixture[];
} {
  const elements: ClipElementFixture[] = [];
  return {
    elements,
    createClipElement(): ClipElementFixture {
      const element = new ClipElementFixture();
      elements.push(element);
      return element;
    },
    createReadback: () => readback,
  };
}

async function setup(
  options: {
    clips?: DesktopPetVideoConfiguration["clips"];
    readback?: DesktopPetVideoReadback | null;
  } = {},
) {
  const art = artFixture();
  const readback =
    options.readback === undefined ? readbackFixture(() => 255).readback : options.readback;
  const host = hostFixture(readback);
  const renderer = createDesktopPetVideoRenderer(art, host, () => {}, {});
  const config: DesktopPetVideoConfiguration = {
    ...baseConfig(),
    clips: options.clips ?? baseConfig().clips,
  };
  const pending = renderer.configure(config);
  const probe = host.elements[1]!;
  probe.videoWidth = config.videoWidth;
  probe.videoHeight = config.videoHeight;
  probe.duration = 4;
  probe.emit("loadeddata");
  expect(await pending).toBe(true);
  return { art, host, renderer, config, elements: host.elements };
}

/** 让 standby 元素完成一次合法解码（尺寸与 manifest 一致）。 */
function acceptClip(element: ClipElementFixture, duration = 6): void {
  element.videoWidth = 640;
  element.videoHeight = 360;
  element.duration = duration;
}

describe("desktop pet video renderer media mode", () => {
  it("loads clips in CORS mode so frame readback stays origin-clean", () => {
    // 2026-11-25 真机实证：宠物浮层是 data: 文档、剪辑来自 drora-pet://pack，跨源媒体画进
    // canvas 后 getImageData 抛 SecurityError，像素级命中只能退化为 contentRect 盒。剪辑
    // 元素必须带 crossorigin="anonymous"，且先于赋 src 设定；配合 scheme 的 corsEnabled
    // 特权与 handler 的 Access-Control-Allow-Origin，帧才是可回读的。真实 Chromium 中的
    // 回读结果由 scripts/desktop-pet-video-protocol-smoke.cjs 验证。
    const art = artFixture();
    const host = hostFixture(null);
    const renderer = createDesktopPetVideoRenderer(art, host, () => {}, {});
    try {
      expect(host.elements).toHaveLength(2);
      for (const element of host.elements) {
        expect(element.crossOrigin).toBe("anonymous");
        expect(element.src).toBe("");
      }
    } finally {
      renderer.dispose();
    }
  });
});

describe("desktop pet video pure logic", () => {
  it("classifies loop-until-condition states vs once-then-fallback states", () => {
    for (const state of ["idle", "running", "waiting", "running-left", "running-right", "jumping"])
      expect(isDesktopPetVideoLoopState(state)).toBe(true);
    for (const state of ["waving", "failed", "review"])
      expect(isDesktopPetVideoLoopState(state)).toBe(false);
  });

  it("resolves the fallback chain requested state → idle → null", () => {
    const clips = baseConfig().clips;
    expect(resolveDesktopPetVideoClip(clips, "running")).toEqual({
      source: clips.running,
      fallback: false,
    });
    expect(resolveDesktopPetVideoClip(clips, "jumping")).toEqual({
      source: clips.idle,
      fallback: true,
    });
    expect(resolveDesktopPetVideoClip({}, "idle")).toBeNull();
  });

  it("maps window points through the frame box model and mirrors sample x", () => {
    const config = baseConfig();
    const scale = config.width / config.contentRect.width;
    const frameWidth = Math.round(config.videoWidth * scale);
    const frameHeight = Math.round(config.videoHeight * scale);
    // 「帧盒」模型（与 desktopPetWindow 锚点/preload #pet 尺寸一致）：#pet = 整帧盒
    // （videoPetFrameSize，窗口 = 帧 + 16）从窗口 8px 内边距起铺，命中点除 scale 映回
    // 视频像素。56/42 DIP → 231 / 173.25 像素，落在 contentRect 内。
    expect(desktopPetVideoHitPoint({ x: 8 + 56, y: 8 + 42 }, config, false)).toEqual({
      x: 231,
      y: 173,
    });
    // mirror 剪辑整帧 scaleX(-1) 渲染：采样 x 翻转，y 不变。
    expect(desktopPetVideoHitPoint({ x: 8 + 56, y: 8 + 42 }, config, true)).toEqual({
      x: 408,
      y: 173,
    });
    // 帧盒外（含 8px 内边距）透明穿透。
    expect(desktopPetVideoHitPoint({ x: 7, y: 50 }, config, false)).toBeNull();
    expect(desktopPetVideoHitPoint({ x: 8 + frameWidth, y: 8 + 42 }, config, false)).toBeNull();
    expect(
      desktopPetVideoHitPoint({ x: 8 + 56, y: 8 + frameHeight + 2 }, config, false),
    ).toBeNull();
    expect(desktopPetVideoHitPoint({ x: 50, y: 7 }, config, false)).toBeNull();
    // 帧内但 body（contentRect）外的背景区：不可见宠物区透明穿透。
    expect(desktopPetVideoHitPoint({ x: 8 + 12, y: 8 + 42 }, config, false)).toBeNull();
  });
});

describe("desktop pet video renderer (stubbed double buffer)", () => {
  it("swaps sources only after the incoming clip is playable and never reloads the same projection", async () => {
    const { elements, renderer, config } = await setup();
    const idle = elements[1]!;
    const running = elements[0]!;
    // 帧盒几何钉死（specs/desktop-pet-video-packs.md 几何节，2026-11-16 评审对齐）：
    // applyGeometry 把帧铺满 #pet——left/top=0、尺寸 = 视频尺寸 × scale（videoPetFrameSize）。
    // body 原点由 preload 的 8px 窗口边距 + contentRect×scale 给出（desktopPetWindow 锚点
    // 同公式），渲染侧不得再反向偏移帧位置，否则帧左/上会被窗口裁掉且 tray 锚点指向空白。
    const scale = config.width / config.contentRect.width;
    for (const element of [idle, running]) {
      expect(element.style.left).toBe("0px");
      expect(element.style.top).toBe("0px");
      expect(element.style.width).toBe(`${config.videoWidth * scale}px`);
      expect(element.style.height).toBe(`${config.videoHeight * scale}px`);
    }
    // configure 已让 idle 锚点在首帧就绪后开播；同一投影（同 URL）重复 render：
    // 不换源、不打断播放进度。
    expect(idle.playCalls).toBe(1);
    idle.currentTime = 1.5;
    renderer.render("idle", false);
    renderer.render("idle", false);
    expect(idle.srcAssignments).toBe(1);
    expect(idle.currentTime).toBe(1.5);
    // 状态变化：换源到 standby，可播放后才切换。
    renderer.render("running", false);
    expect(running.src).toBe(URLS.running);
    expect(running.style.visibility).toBe("hidden");
    expect(idle.style.visibility).toBe("visible");
    acceptClip(running);
    running.emit("loadeddata");
    await settle();
    expect(running.style.visibility).toBe("visible");
    expect(idle.style.visibility).toBe("hidden");
    expect(running.paused).toBe(false);
    expect(running.loop).toBe(true); // running 是循环状态
    // 换源完成后再重复同一投影：不触发新的 src 赋值。
    const assignments = running.srcAssignments;
    renderer.render("running", false);
    expect(running.srcAssignments).toBe(assignments);
  });

  it("plays once states a single cycle then falls back to the looping idle clip", async () => {
    const { elements, renderer } = await setup();
    renderer.render("failed", false);
    const failed = elements[0]!;
    acceptClip(failed, 3);
    failed.emit("loadeddata");
    await settle();
    expect(elements[0]!.src).toBe(URLS.failed);
    expect(failed.loop).toBe(false);
    failed.emit("ended");
    const idle = elements[1]!;
    idle.emit("loadeddata"); // 尺寸已在 configure 阶段设置
    await settle();
    expect(idle.style.visibility).toBe("visible");
    expect(failed.style.visibility).toBe("hidden");
    expect(idle.loop).toBe(true);
    expect(idle.paused).toBe(false);
  });

  it("keeps playing idle without a reload when missing drag/hover clips fall back", async () => {
    const clips = { idle: { url: URLS.idle, mirror: false } };
    const { elements, renderer } = await setup({ clips });
    const idle = elements[1]!;
    renderer.render("idle", false);
    expect(idle.paused).toBe(false);
    const assignments = idle.srcAssignments;
    renderer.render("jumping", false); // 缺 jumping → idle 回退 = 悬停视觉 no-op
    renderer.render("running-left", false); // 缺拖拽方向剪辑 → idle 回退
    expect(idle.srcAssignments).toBe(assignments);
    expect(idle.paused).toBe(false);
    expect(elements[0]!.srcAssignments).toBe(0);
  });

  it("falls back silently to idle when a requested clip fails to decode", async () => {
    const { elements, renderer } = await setup();
    renderer.render("waving", false);
    const incoming = elements[0]!;
    expect(incoming.src).toBe(URLS.waving);
    incoming.emit("error");
    await settle();
    expect(incoming.src).toBe(URLS.idle); // 同一 standby 元素续走回退链
    acceptClip(incoming);
    incoming.emit("loadeddata");
    await settle();
    expect(incoming.style.visibility).toBe("visible");
    expect(incoming.loop).toBe(true);
    expect(elements[1]!.style.visibility).toBe("hidden");
  });

  it("treats a decoded-dimension contradiction like a corrupt clip", async () => {
    const { elements, renderer } = await setup();
    renderer.render("waving", false);
    const incoming = elements[0]!;
    incoming.emit("loadeddata"); // fixture 默认 videoWidth/Height = 0，与 manifest 矛盾
    await settle();
    expect(incoming.style.visibility).toBe("hidden"); // 损坏剪辑不得顶替当前画面
    expect(elements[1]!.style.visibility).toBe("visible"); // idle 保持
  });

  it("drops late swaps from superseded renders and stale configure completions", async () => {
    const { config, elements, renderer } = await setup();
    // 迟到换源：waving 在途时新 render 接管同一 standby，waving 的解码完成被序号弃权。
    renderer.render("waving", false);
    const standby = elements[0]!;
    renderer.render("running", false);
    expect(standby.src).toBe(URLS.running);
    acceptClip(standby);
    standby.emit("loadeddata"); // waving 与 running 的等待同时被唤醒
    await settle();
    expect(standby.style.visibility).toBe("visible");
    expect(standby.loop).toBe(true);
    // 迟到配置：旧 configure 的探测完成被 generation 丢弃，新配置不受影响且命中可用。
    const stalePending = renderer.configure(config);
    const freshConfig = baseConfig();
    const freshPending = renderer.configure(freshConfig);
    const probe = elements[1]!;
    acceptClip(probe, 4);
    probe.emit("loadeddata");
    expect(await stalePending).toBe(false);
    expect(await freshPending).toBe(true);
    expect(renderer.ready).toBe(true);
    expect(renderer.hit({ x: 8 + 56, y: 8 + 42 })).toBe(true);
  });

  it("rejects the current configure when the idle anchor fails to decode", async () => {
    const art = artFixture();
    const host = hostFixture(readbackFixture(() => 255).readback);
    const renderer = createDesktopPetVideoRenderer(art, host, () => {}, {});
    // 失败路径的接管纪律（与 desktopPetPlayer.ts 的 stale-decode 约定配套）：configure
    // 失败不得触碰精灵底图（art.style）与可见层——旧精灵画面必须原样保留、动画继续。
    art.style.backgroundImage = "data:image/webp;base64,AAAA";
    const pending = renderer.configure(baseConfig());
    host.elements[1]!.emit("error"); // idle 锚点解码失败（当前代）
    await expect(pending).rejects.toThrow(/failed to load or decode/u);
    expect(renderer.ready).toBe(false);
    expect(renderer.hit({ x: 8 + 56, y: 8 + 42 })).toBe(false);
    expect(art.style.backgroundImage).toBe("data:image/webp;base64,AAAA"); // 底图未被清
    expect(art.style.position).toBe(""); // 未接管布局
    for (const element of host.elements) expect(element.style.visibility).toBe("hidden");
  });

  it("renders reduced motion as a paused first frame", async () => {
    const { elements, renderer } = await setup();
    renderer.render("running", true);
    const incoming = elements[0]!;
    acceptClip(incoming);
    incoming.emit("loadeddata");
    await settle();
    expect(incoming.style.visibility).toBe("visible");
    expect(incoming.paused).toBe(true);
    expect(incoming.currentTime).toBe(0);
    expect(incoming.playCalls).toBe(0);
  });

  it("renders mirror clips with scaleX(-1) and flips hit sampling", async () => {
    const art = artFixture();
    const { readback, reads } = readbackFixture(() => 255);
    const host = hostFixture(readback);
    const renderer = createDesktopPetVideoRenderer(art, host, () => {}, {});
    const pending = renderer.configure(baseConfig());
    const probe = host.elements[1]!;
    acceptClip(probe, 4);
    probe.emit("loadeddata");
    expect(await pending).toBe(true);
    renderer.render("running-right", false);
    const incoming = host.elements[0]!;
    acceptClip(incoming);
    incoming.emit("loadeddata");
    await settle();
    expect(incoming.style.transform).toBe("scaleX(-1)");
    expect(incoming.loop).toBe(true);
    expect(renderer.hit({ x: 8 + 56, y: 8 + 42 })).toBe(true);
    expect(reads[reads.length - 1]).toEqual({ x: 408, y: 173 }); // 帧内 x=231 经 mirror 翻转 640−1−231
  });

  it("pauses while the pet window is hidden, resumes when shown and settles ended once clips", async () => {
    const { elements, renderer } = await setup();
    renderer.render("running", false);
    const running = elements[0]!;
    acceptClip(running);
    running.emit("loadeddata");
    await settle();
    expect(running.paused).toBe(false);
    renderer.setHidden(true);
    expect(running.paused).toBe(true);
    renderer.setHidden(false);
    expect(running.paused).toBe(false);
    // 隐藏期结束的单次剪辑：显示恢复时补走「播完回落 idle」链，而不是重启单次剪辑。
    renderer.render("failed", false);
    const failed = elements[1]!;
    acceptClip(failed, 3);
    failed.emit("loadeddata");
    await settle();
    renderer.setHidden(true);
    failed.emit("ended");
    await settle();
    expect(failed.paused).toBe(true);
    expect(elements[0]!.style.visibility).toBe("hidden"); // 隐藏期不换面
    renderer.setHidden(false);
    await settle();
    const idle = elements[0]!;
    idle.emit("loadeddata");
    await settle();
    expect(idle.style.visibility).toBe("visible");
    expect(idle.loop).toBe(true);
    expect(failed.style.visibility).toBe("hidden");
  });

  it("degrades hit testing to the scaled contentRect box when readback is unavailable", async () => {
    const { renderer } = await setup({ readback: null });
    // 帧盒模型：命中 = 帧内且 body（contentRect）区（8px 内边距后除 scale 映回帧）。
    expect(renderer.hit({ x: 8 + 56, y: 8 + 42 })).toBe(true);
    expect(renderer.hit({ x: 8 + 130, y: 8 + 85 })).toBe(true);
    expect(renderer.hit({ x: 7, y: 50 })).toBe(false);
    expect(renderer.hit({ x: 8 + 12, y: 8 + 42 })).toBe(false); // 帧内 body 外背景区
    // body 右沿外（551 像素 × scale ≈ 133.6 DIP → 窗口 8+135 起越出 body 盒）。
    expect(renderer.hit({ x: 8 + 135, y: 8 + 42 })).toBe(false);
  });

  it("stops retrying a poisoned readback and keeps the box fallback", async () => {
    let calls = 0;
    const poisoned: DesktopPetVideoReadback = {
      resize() {},
      alphaAt() {
        calls += 1;
        throw new Error("tainted canvas");
      },
    };
    const { renderer } = await setup({ readback: poisoned });
    expect(renderer.hit({ x: 8 + 56, y: 8 + 42 })).toBe(true);
    expect(renderer.hit({ x: 8 + 56, y: 8 + 42 })).toBe(true);
    expect(calls).toBe(1); // 首次抛错后本配置生命周期内不再逐事件重试
  });

  it("hides the video layer when a sprite configuration takes over via reset", async () => {
    const { art, elements, renderer } = await setup();
    renderer.reset();
    expect(renderer.ready).toBe(false);
    for (const element of elements) {
      expect(element.style.visibility).toBe("hidden");
      expect(element.paused).toBe(true);
    }
    expect(art.style.position).toBe("");
    expect(renderer.hit({ x: 8 + 56, y: 8 + 42 })).toBe(false);
  });

  it("removes its clip elements on dispose", async () => {
    const { art, elements, renderer } = await setup();
    renderer.dispose();
    expect(art.children).toHaveLength(0);
    for (const element of elements) expect(element.paused).toBe(true);
  });
});

describe("desktop pet player video configure handoff (stubbed DOM globals)", () => {
  // L2 回归（specs/desktop-pet-video-packs.md「stale decode failure does not kill newer
  // config or hit-testing」）：视频 configure 在 idle 锚点解码失败时不得冻结旧精灵动画。
  // desktopPetPlayer.ts 的 stale-decode 纪律：stop() 只允许发生在解码成功后的接管路径
  // （sync() 视频分支内），await 前杀掉精灵定时器会把旧动画冻结到下次投影变化。
  // createDesktopPetPlayer 面向真实 DOM（matchMedia/document/Image），以最小全局桩注入；
  // <video> 桩复用本文件的 ClipElementFixture，canvas 桩只覆盖播放器实际调用的成员。
  function installDomStubs() {
    const videos: ClipElementFixture[] = [];
    const makeCanvas = () => ({
      width: 0,
      height: 0,
      getContext: () => ({
        clearRect: () => {},
        drawImage: () => {},
        getImageData: () => ({ data: new Uint8ClampedArray(4) }),
      }),
    });
    vi.stubGlobal("document", {
      hidden: false,
      addEventListener: () => {},
      removeEventListener: () => {},
      createElement: (tag: string) => {
        if (tag === "canvas") return makeCanvas();
        const video = new ClipElementFixture();
        videos.push(video);
        return video;
      },
    });
    vi.stubGlobal("matchMedia", () => ({
      matches: false,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    class ImageFixture {
      src = "";
      naturalWidth = 256;
      naturalHeight = 288;
      decode(): Promise<void> {
        return Promise.resolve();
      }
    }
    vi.stubGlobal("Image", ImageFixture);
    return videos;
  }

  const spriteConfig = (): DesktopPetConfiguration => ({
    id: "violet",
    image: "data:image/webp;base64,AAAA",
    columns: 8,
    rows: 9,
    width: 112,
    height: 126,
    spriteVersionNumber: 1,
    badgeCorner: "top-start",
    tracks: [
      {
        state: "idle",
        frames: [
          { column: 0, row: 0, durationMs: 16 },
          { column: 1, row: 0, durationMs: 16 },
          { column: 2, row: 0, durationMs: 16 },
        ],
        loopStart: 0,
      },
    ],
  });

  it("keeps the sprite animation alive when a video configure fails and stops it only after a successful takeover", async () => {
    vi.useFakeTimers();
    const videos = installDomStubs();
    const art = {
      style: {
        backgroundPosition: "",
        backgroundImage: "",
        backgroundSize: "",
        position: "",
      } as Record<string, string>,
      dataset: {} as Record<string, string>,
      appendChild: () => {},
      removeChild: () => {},
    };
    let changedCalls = 0;
    const player = createDesktopPetPlayer(art as unknown as HTMLElement, () => {
      changedCalls += 1;
    });
    try {
      // 精灵动画先行：configure 成功后 tick 链按帧推进（draw → changed → setTimeout）。
      await player.configure(spriteConfig());
      expect(changedCalls).toBeGreaterThan(0);
      vi.advanceTimersByTime(16);
      const ticking = changedCalls;
      vi.advanceTimersByTime(16);
      expect(changedCalls).toBe(ticking + 1);

      // 失败路径：idle 锚点解码失败 → configure 上抛，但旧精灵必须继续动画、
      // 视觉不被视频层接管（修复前 stop() 在 await 前执行，tick 链被杀 → 画面冻结）。
      const failing = player.configure(baseConfig());
      videos[1]!.emit("error"); // configure 探测元 = 构造期第二个 <video>
      await expect(failing).rejects.toThrow(/failed to load or decode/u);
      expect(art.style.backgroundImage).toBe(`url("${spriteConfig().image}")`); // 精灵底图保留
      for (const video of videos) expect(video.style.visibility).toBe("hidden");
      const afterFailure = changedCalls;
      vi.advanceTimersByTime(32);
      expect(changedCalls).toBe(afterFailure + 2); // 两个帧周期内动画持续推进

      // 成功接管路径：解码通过才清精灵底图、显示视频层，并由 sync() 视频分支 stop()
      // 精灵 tick——此后帧时钟推进不再产生任何绘制。
      const applying = player.configure(baseConfig());
      const probe = videos[1]!;
      probe.videoWidth = 640;
      probe.videoHeight = 360;
      probe.duration = 4;
      probe.emit("loadeddata");
      expect(await applying).toBe(true);
      expect(art.style.backgroundImage).toBe("");
      expect(probe.style.visibility).toBe("visible");
      const afterTakeover = changedCalls;
      vi.advanceTimersByTime(1000);
      expect(changedCalls).toBe(afterTakeover);
    } finally {
      player.dispose();
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it("does not replay a consumed once clip while its driving mode persists", async () => {
    // once 重放缝隙回归（验收对齐批发现）：单次剪辑 ended→idle 回落在渲染层，
    // player 层 render-key 仍持 once 状态名——同 mode 下任何改变 key 的无关输入
    // （hover 往返）都会经 render() 重放该剪辑。修复后：onOnceSettled 记录消费，
    // 同 mode 重派生抑制为 idle；驱动条件离开再回归（新一轮完成）必须重放。
    vi.useFakeTimers();
    const videos = installDomStubs();
    const art = {
      style: {
        backgroundPosition: "",
        backgroundImage: "",
        backgroundSize: "",
        position: "",
      } as Record<string, string>,
      dataset: {} as Record<string, string>,
      appendChild: () => {},
      removeChild: () => {},
    };
    const player = createDesktopPetPlayer(art as unknown as HTMLElement, () => {});
    try {
      // 播放器构造期才创建两个 <video> 桩：尺寸在构造后补齐（configure 探测与
      // 每次 swap 的尺寸校验都要用）。
      for (const video of videos) {
        video.videoWidth = 640;
        video.videoHeight = 360;
        video.duration = 4;
      }
      const config = baseConfig();
      // review 拥有独立剪辑（mode=completed 映射）；重放缝隙只在单次状态 ≠ idle
      // 剪辑时显现——同 URL 映射走 render() 对齐分支，天然不重播。
      const withReview = {
        ...config,
        clips: { ...config.clips, review: { url: URLS.review, mirror: false } },
      };
      const applying = player.configure(withReview);
      videos[1]!.emit("loadeddata"); // configure 的 idle 锚点探测元
      expect(await applying).toBe(true);
      await settle();
      // 首载问候 waving 换源（element0），加载完成后激活。
      videos[0]!.emit("loadeddata");
      await settle();
      // completed → review 换源（element1，探测已用过一次，这里第二次赋值）。
      player.setMode("completed");
      videos[1]!.emit("loadeddata");
      await settle();
      const reviewEl = videos.find((v) => v.src === URLS.review);
      if (!reviewEl) throw new Error("review element missing");
      reviewEl.emit("ended"); // 一轮播完 → 渲染层回落 idle（换源到另一元素）
      await settle();
      const idleEl = videos.find((v) => v.src === URLS.idle);
      if (!idleEl) throw new Error("idle fallback element missing");
      idleEl.emit("loadeddata"); // 回落换源同样要过「可播放」门，否则 swap 悬挂
      await settle();
      const reviewAt = reviewEl.srcAssignments;
      const idleAt = idleEl.srcAssignments;

      // 同 mode 下 hover 往返 + 无关 sync（pointer）：不得重放 review、不得再换 idle 源
      //（hover 缺 jumping 剪辑回退 idle、取消悬停被消费抑制为 idle，均走对齐分支）。
      player.setHover(true);
      await settle();
      player.setHover(false);
      await settle();
      player.setPointer({ x: 40, y: 40 });
      await settle();
      expect(reviewEl.srcAssignments).toBe(reviewAt);
      expect(idleEl.srcAssignments).toBe(idleAt);
      // dataset 保持语义状态（与精灵分支同口径），抑制只作用于渲染层选择。
      expect(art.dataset.state).toBe("review");

      // 驱动条件离开再回归（completed→working→completed 的新一轮完成）：必须重放。
      player.setMode("working");
      videos.find((v) => v.src === URLS.running)!.emit("loadeddata");
      await settle();
      player.setMode("completed");
      videos.find((v) => v.src === URLS.review)!.emit("loadeddata");
      await settle();
      expect(videos.some((v) => v.src === URLS.review)).toBe(true);
    } finally {
      player.dispose();
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
});
