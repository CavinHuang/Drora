import {
  DESKTOP_PET_CONTRACT,
  type DesktopPetAnyConfiguration,
  type DesktopPetVideoClipSource,
  type DesktopPetVideoConfiguration,
  type DesktopPetVideoState,
} from "@drora/shared";
// 对外契约类型单一出处（2026-11-17 审计收口）：播放器端口定义移入 contract.ts，
// 本文件消费并原位 re-export，外部调用方 import 路径不变。
import type { DesktopPetVideoRenderer } from "./contract.js";

// 视频动画包播放分支（specs/desktop-pet-video-packs.md「State semantics and playback」
// 与「Hit testing, geometry and protocol」）。本文件为 Drora 自研新增模块：双缓冲
// <video> 渲染 + 纯逻辑（循环分类/回退链/命中映射）。状态选择（drag > hover >
// greeting > mode）由 desktopPetPlayer.ts 的 sync 唯一驱动——视频只改变「怎么画」，
// 不改变「哪个状态」；同一投影不重启的不变量仍由 render-key 机制保证，本模块内的
// 换源只发生在 render-key 变化之后。

/** 循环到驱动条件变化的状态（spec 状态表）；waving/failed/review 播一轮后回落 idle。 */
const DESKTOP_PET_VIDEO_LOOP_STATES: ReadonlySet<string> = new Set([
  "idle",
  "running",
  "waiting",
  "running-left",
  "running-right",
  "jumping",
]);

/**
 * 配置 kind 判别。手写的 DesktopPetConfiguration 接口不声明 kind 字段（该字段只
 * 存在于 schema 输出类型），故不能直接访问 `.kind`，用 `in` 收窄 + 契约常量比较。
 */
export function isDesktopPetVideoConfiguration(
  value: DesktopPetAnyConfiguration,
): value is DesktopPetVideoConfiguration {
  return "kind" in value && value.kind === DESKTOP_PET_CONTRACT.kind.video;
}

export function isDesktopPetVideoLoopState(state: string): boolean {
  return DESKTOP_PET_VIDEO_LOOP_STATES.has(state);
}

export interface DesktopPetVideoClipResolution {
  source: DesktopPetVideoClipSource;
  /** true = 请求状态缺剪辑，静默回退到 idle 锚点（spec 回退链 requested state → idle clip）。 */
  fallback: boolean;
}

export function resolveDesktopPetVideoClip(
  clips: Partial<Record<DesktopPetVideoState, DesktopPetVideoClipSource>>,
  state: string,
): DesktopPetVideoClipResolution | null {
  const table = clips as Record<string, DesktopPetVideoClipSource | undefined>;
  const requested = table[state];
  if (requested) return { source: requested, fallback: false };
  const idle = table.idle;
  return idle ? { source: idle, fallback: true } : null;
}

/** overlay 文档 #pet 固定 8px 内边距（desktopPetOverlayContent.ts）；精灵命中使用同一常量。 */
const PET_INSET_PX = 8;

export type DesktopPetVideoHitPoint = { x: number; y: number };

/**
 * 窗口 DIP 坐标 → 当前帧视频像素采样点。「帧盒」模型（与 applyGeometry/desktopPetWindow
 * 锚点一致）：#pet = 整帧盒（视频尺寸 × scale）从窗口 8px 内边距起铺，命中点先除
 * scale 映回视频像素；mirror 剪辑按 scaleX(-1) 整帧翻转渲染，采样 x 再翻转到原始帧
 * 位置。落点在帧盒外或 body（contentRect）背景区时返回 null（透明穿透）——帧背景是
 * 不可见宠物区，淡灰残底 alpha 低于命中阈值，显式排除与 box 回退语义一致。
 */
export function desktopPetVideoHitPoint(
  point: { x: number; y: number },
  config: Pick<
    DesktopPetVideoConfiguration,
    "width" | "height" | "contentRect" | "videoWidth" | "videoHeight"
  >,
  mirror: boolean,
): DesktopPetVideoHitPoint | null {
  const scale = config.width / config.contentRect.width;
  const frameX = (point.x - PET_INSET_PX) / scale;
  const frameY = (point.y - PET_INSET_PX) / scale;
  if (frameX < 0 || frameY < 0 || frameX >= config.videoWidth || frameY >= config.videoHeight)
    return null;
  const rect = config.contentRect;
  if (
    frameX < rect.x ||
    frameY < rect.y ||
    frameX >= rect.x + rect.width ||
    frameY >= rect.y + rect.height
  )
    return null;
  const x = Math.min(Math.max(Math.floor(frameX), 0), config.videoWidth - 1);
  const y = Math.min(Math.max(Math.floor(frameY), 0), config.videoHeight - 1);
  return { x: mirror ? config.videoWidth - 1 - x : x, y };
}

// —— DOM 边界：以下接口把真实 <video>/canvas 收窄为播放器实际用到的成员，
// 测试以夹具桩注入（createBrowserDesktopPetVideoHost 为浏览器宿主实现）。 ——

export interface DesktopPetVideoClipElement {
  src: string;
  loop: boolean;
  muted: boolean;
  /**
   * 取 "anonymous" 时媒体以 CORS 模式加载；像素级命中依赖它是 CORS 干净的（见
   * createDesktopPetVideoRenderer）。类型跟随 HTMLVideoElement.crossOrigin（未设置时为 null）。
   */
  crossOrigin: string | null;
  playsInline: boolean;
  preload: string;
  videoWidth: number;
  videoHeight: number;
  duration: number;
  currentTime: number;
  paused: boolean;
  ended: boolean;
  style: {
    position: string;
    left: string;
    top: string;
    width: string;
    height: string;
    transform: string;
    visibility: string;
  };
  play(): Promise<void>;
  pause(): void;
  addEventListener(type: "loadeddata" | "ended" | "error", listener: () => void): void;
  removeEventListener(type: "loadeddata" | "ended" | "error", listener: () => void): void;
}

/** 命中回读：把剪辑当前帧画进离屏画布并读单点 alpha；画布被污染等场景直接抛错。 */
export interface DesktopPetVideoReadback {
  resize(width: number, height: number): void;
  alphaAt(element: DesktopPetVideoClipElement, x: number, y: number): number;
}

export interface DesktopPetVideoHost {
  createClipElement(): DesktopPetVideoClipElement;
  /** 返回 null = 回读不可用，命中退化为 contentRect 缩放框。 */
  createReadback(): DesktopPetVideoReadback | null;
}

export interface DesktopPetVideoArtSurface {
  style: { position: string; backgroundImage: string };
  appendChild(child: DesktopPetVideoClipElement): unknown;
  removeChild(child: DesktopPetVideoClipElement): unknown;
}

export interface DesktopPetVideoRendererHooks {
  /** 剪辑元数据就绪（时长已知）；问候计时取 waving 一轮时长，与精灵路径同语义。 */
  onClipTiming?(url: string, durationMs: number): void;
  /** 剪辑解码失败且已按回退链处理（用于问候等需要感知剪辑存活的 selection 侧逻辑）。 */
  onClipFailed?(url: string): void;
  /**
   * 单次状态（waving/failed/review）播完一轮：即使渲染层回落被跳过（同 URL 回落、
   * idle 缺失），也必须通知——selection 层据此记录消费，同驱动条件下不再重派生
   * 该状态（specs/desktop-pet-video-packs.md：once-then-fallback 保持 idle 不重放）。
   */
  onOnceSettled?(state: string): void;
}

export interface DesktopPetVideoPlan {
  state: string;
  url: string;
  mirror: boolean;
  loop: boolean;
  reduced: boolean;
  fallback: boolean;
}

/**
 * 契约类型出处迁移（2026-11-17 审计收口）：`DesktopPetVideoRenderer` 的定义移入
 * contract.ts（模块对外契约单一出处，与 CONTRACT.md「对外类型以 DesktopPetVideoPackPayload /
 * DesktopPetVideoRenderer 为准」一致），这里 re-export 保持实现入口的对外类型面不变。
 */
export type { DesktopPetVideoRenderer };

export function createDesktopPetVideoRenderer(
  art: DesktopPetVideoArtSurface,
  host: DesktopPetVideoHost,
  changed: () => void,
  hooks: DesktopPetVideoRendererHooks = {},
): DesktopPetVideoRenderer {
  const elements = [host.createClipElement(), host.createClipElement()];
  for (const element of elements) {
    element.muted = true; // v1 忽略剪辑音频（spec Clip requirements）
    // 修复依据（2026-11-25 真机实证）：宠物浮层是 data: 文档、剪辑来自 drora-pet://pack，
    // 跨源媒体画进 canvas 后 getImageData 抛 SecurityError（画布被污染），hit() 只能退化为
    // contentRect 盒——帧内透明区域不再让鼠标穿透。带 crossorigin="anonymous" 的媒体经
    // CORS 检查通过后是「源干净」的，可以回读；handler 相应返回
    // Access-Control-Allow-Origin: *，scheme 登记 corsEnabled。必须在赋 src 之前设置。
    element.crossOrigin = "anonymous";
    element.playsInline = true;
    element.preload = "auto";
    element.style.position = "absolute";
    element.style.visibility = "hidden";
  }
  for (const element of elements) art.appendChild(element);
  const readback = host.createReadback();

  let config: DesktopPetVideoConfiguration | null = null;
  let ready = false;
  let active = 0;
  let current: DesktopPetVideoPlan | null = null;
  // 配置代（与精灵路径的 generation 同一纪律）：configure/reset/dispose 各自推进。
  let generation = 0;
  // 渲染序：换源/回退在 await 之后凭序号弃权——迟到的解码完成/失败静默丢弃，
  // 不得顶替新渲染或新配置的画面，也不得破坏新配置的命中。
  let renderSeq = 0;
  let hidden = false;
  let readbackBroken = false;
  const failedUrls = new Set<string>();

  const planFor = (state: string, reducedMotion: boolean): DesktopPetVideoPlan | null => {
    if (!config) return null;
    const resolution = resolveDesktopPetVideoClip(config.clips, state);
    if (!resolution) return null;
    return {
      state,
      url: resolution.source.url,
      mirror: resolution.source.mirror,
      // 回退落到 idle 锚点时按循环剪辑处理（终态 settle/悬停 no-op 保持 idle 循环）。
      loop: isDesktopPetVideoLoopState(state) || resolution.source.url === config.clips.idle?.url,
      reduced: reducedMotion,
      fallback: resolution.fallback,
    };
  };

  const applyGeometry = () => {
    if (!config) return;
    // 「帧盒」模型（specs/desktop-pet-video-packs.md 几何节，2026-11-16 评审对齐）：
    // preload 把 #pet 设为整帧盒（videoPetFrameSize），窗口 = 帧 + 16 边距，帧从窗口
    // 8px 边距起铺 → body（contentRect 区域）原点自然落在 8 + contentRect×scale，与
    // desktopPetWindow 的 tray/拖拽锚点公式一致。旧实现把 #pet 当 body 盒并把帧反向
    // 偏移到 8−offset，会裁掉帧左/上并让 Main 锚点指向空白——两侧必须同持一个模型。
    const scale = config.width / config.contentRect.width;
    for (const element of elements) {
      element.style.left = "0px";
      element.style.top = "0px";
      element.style.width = `${config.videoWidth * scale}px`;
      element.style.height = `${config.videoHeight * scale}px`;
    }
    readback?.resize(config.videoWidth, config.videoHeight);
  };

  const waitPlayable = (element: DesktopPetVideoClipElement): Promise<void> =>
    new Promise((resolve, reject) => {
      function cleanup() {
        element.removeEventListener("loadeddata", onReady);
        element.removeEventListener("error", onError);
      }
      const onReady = () => {
        cleanup();
        resolve();
      };
      const onError = () => {
        cleanup();
        reject(new Error("desktop pet video clip failed to load or decode"));
      };
      element.addEventListener("loadeddata", onReady);
      element.addEventListener("error", onError);
    });

  const applyPlayback = (element: DesktopPetVideoClipElement, plan: DesktopPetVideoPlan): void => {
    if (plan.reduced) {
      // prefers-reduced-motion：显示首帧静态（spec Reduced motion 节）。
      element.currentTime = 0;
      element.pause();
      return;
    }
    if (hidden) {
      element.pause(); // 窗口隐藏期冻结当前帧，显示时经 setHidden 恢复。
      return;
    }
    void element.play().catch(() => {});
  };

  const activate = (
    element: DesktopPetVideoClipElement,
    standby: DesktopPetVideoClipElement,
    plan: DesktopPetVideoPlan,
  ): void => {
    standby.pause();
    element.style.visibility = "visible";
    standby.style.visibility = "hidden";
    element.style.transform = plan.mirror ? "scaleX(-1)" : "none";
    element.loop = plan.loop;
    current = plan;
    applyPlayback(element, plan);
    changed(); // 可见画面变更 → 重新评估命中（与精灵 draw 之后同一点）
    hooks.onClipTiming?.(plan.url, element.duration);
  };

  // onFailure ↔ swap 互为递归（解码失败 → 回退链续走 idle → 再失败即停在当前画面），
  // 用函数声明保证互相引用不依赖声明顺序。
  async function swap(plan: DesktopPetVideoPlan, seq: number): Promise<void> {
    const incoming = elements[active ^ 1]!;
    incoming.src = plan.url; // 换源即懒加载（spec：剪辑按 URL 引用，字节不过 IPC）
    try {
      await waitPlayable(incoming); // incoming 可播放（首帧可用）后才切换，避免闪帧
    } catch {
      onFailure(plan, seq);
      return;
    }
    if (seq !== renderSeq || !config) return;
    if (incoming.videoWidth !== config.videoWidth || incoming.videoHeight !== config.videoHeight) {
      // 解码尺寸与 manifest 矛盾 = 损坏剪辑（spec：同损坏图片处理，不得顶替当前画面）。
      onFailure(plan, seq);
      return;
    }
    active ^= 1;
    activate(elements[active]!, elements[active ^ 1]!, plan);
  }

  function onFailure(plan: DesktopPetVideoPlan, seq: number): void {
    if (seq !== renderSeq || !config) return;
    failedUrls.add(plan.url);
    hooks.onClipFailed?.(plan.url);
    if (plan.url === config.clips.idle?.url) return; // idle 锚点失败：保留当前画面，静默
    const idle = planFor("idle", plan.reduced);
    if (!idle || failedUrls.has(idle.url)) return;
    // 回退链续走 idle（同一渲染序号，弃权语义一致）。
    void swap(idle, seq);
  }

  // 单次剪辑（waving/failed/review）播完一轮 → 回落 idle 循环，驱动条件不变。
  // 回落目标与已播剪辑同 URL（pack 把单次状态映射到 idle 剪辑）时跳过：那等于重启自身。
  const onEnded = (element: DesktopPetVideoClipElement): void => {
    if (!ready || !current || elements[active] !== element) return;
    if (current.loop || current.reduced || hidden) return;
    // 一轮已消费：先于回落通知 selection 层——回落被跳过的分支（同 URL 回落、idle
    // 缺失/失败）同样算消费，player 层凭此抑制后续同状态重派生，否则 render-key 仍持
    // 单次状态名，任何无关 sync（hover 往返、偏好切换）都会重放该剪辑。
    hooks.onOnceSettled?.(current.state);
    const idle = planFor("idle", current.reduced);
    if (!idle || failedUrls.has(idle.url) || idle.url === current.url) return;
    void swap(idle, renderSeq);
  };
  for (const element of elements) element.addEventListener("ended", () => onEnded(element));

  return {
    get ready() {
      return ready;
    },
    async configure(value) {
      const token = ++generation;
      renderSeq++;
      failedUrls.clear();
      readbackBroken = false;
      ready = false;
      current = null;
      config = value;
      applyGeometry(); // 在隐藏元素上预置几何，无视觉影响
      const idle = value.clips.idle;
      if (!idle) {
        if (token !== generation) return false;
        throw new Error("desktop pet video configuration is missing the idle anchor");
      }
      const probe = elements[active ^ 1]!;
      probe.src = idle.url;
      try {
        await waitPlayable(probe);
      } catch (error) {
        failedUrls.add(idle.url);
        if (token !== generation) return false;
        // 与精灵图集解码失败同语义：当前配置损坏上抛 → ready=error + 关闭命中。
        throw error;
      }
      if (token !== generation) return false;
      if (probe.videoWidth !== value.videoWidth || probe.videoHeight !== value.videoHeight) {
        failedUrls.add(idle.url);
        if (token !== generation) return false;
        throw new Error("desktop pet video clip dimensions contradict the manifest");
      }
      // 锚点验证通过才接管视觉：清除精灵底图，避免透过视频透明区露出旧图。
      art.style.position = "relative";
      art.style.backgroundImage = "";
      ready = true;
      active ^= 1;
      activate(elements[active]!, elements[active ^ 1]!, {
        state: "idle",
        url: idle.url,
        mirror: idle.mirror,
        loop: true,
        reduced: false,
        fallback: false,
      });
      return true;
    },
    render(state, reducedMotion) {
      if (!ready || !config) return;
      const seq = ++renderSeq;
      const plan = planFor(state, reducedMotion);
      if (!plan) return;
      if (current && plan.url === current.url) {
        // 同一剪辑重复请求（含缺剪辑回退到正在播放的 idle，如悬停缺 jumping 的视觉
        // no-op）：不换源、不重启，仅对齐 loop/mirror/播放节奏。
        const element = elements[active]!;
        element.loop = plan.loop;
        element.style.transform = plan.mirror ? "scaleX(-1)" : "none";
        current = plan;
        applyPlayback(element, plan);
        return;
      }
      void swap(plan, seq);
    },
    setHidden(value) {
      hidden = value;
      if (!ready) return;
      const element = elements[active]!;
      if (hidden) {
        element.pause();
        return;
      }
      const plan = current;
      if (!plan || plan.reduced) return;
      if (element.ended && !plan.loop) {
        // 隐藏期被打断的单次剪辑：显示恢复时补走「播完回落 idle」链，而非重启。
        onEnded(element);
        return;
      }
      void element.play().catch(() => {});
    },
    hit(point) {
      if (!config || !ready) return false;
      const sample = desktopPetVideoHitPoint(point, config, current?.mirror ?? false);
      if (!sample) return false;
      if (!readback || readbackBroken) return true; // contentRect 缩放框退化
      try {
        // alpha 阈值与精灵命中一致（>8 视为实体像素）。
        return readback.alphaAt(elements[active]!, sample.x, sample.y) > 8;
      } catch {
        // 回读不可用（如画布被污染）：本配置生命周期内退化为缩放框，不再逐事件重试。
        readbackBroken = true;
        return true;
      }
    },
    reset() {
      generation++;
      renderSeq++;
      config = null;
      ready = false;
      current = null;
      failedUrls.clear();
      readbackBroken = false;
      for (const element of elements) {
        element.pause();
        element.style.visibility = "hidden";
        element.style.transform = "none";
      }
      // 不清 background-image：精灵换配置期间旧画面保持可见，直到新图解码完成。
      art.style.position = "";
    },
    dispose() {
      generation++;
      renderSeq++;
      config = null;
      ready = false;
      current = null;
      for (const element of elements) {
        element.pause();
        element.style.visibility = "hidden";
        art.removeChild(element);
      }
    },
  };
}

/** 浏览器宿主：真实 <video> 元素与 willReadFrequently 离屏画布回读。 */
export function createBrowserDesktopPetVideoHost(): DesktopPetVideoHost {
  return {
    createClipElement() {
      return document.createElement("video");
    },
    createReadback() {
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) return null;
      return {
        resize(width, height) {
          if (canvas.width !== width) canvas.width = width;
          if (canvas.height !== height) canvas.height = height;
        },
        alphaAt(element, x, y) {
          // CSS transform（mirror）不进入 drawImage，镜像采样已在 hitPoint 映射中处理。
          context.drawImage(element as unknown as CanvasImageSource, 0, 0);
          return context.getImageData(x, y, 1, 1).data[3] ?? 0;
        },
      };
    },
  };
}
