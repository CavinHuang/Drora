import { DESKTOP_PET_CONTRACT, type DesktopPetVideoConfiguration } from "@drora/shared";
import { createDesktopPetPlayer } from "../../../../../desktop/src/preload/desktopPetPlayer.js";

// 视频动画包播放器浏览器验收夹具（specs/desktop-pet-video-packs.md 验收矩阵：
// loop-until/once-then-fallback 与 reduced motion 的 renderer E2E 形态、hidden-window
// pause 的浏览器侧旁证）。与 desktop-pet-player.fixture.ts（精灵 decode 竞态）成对互补。
//
// stub 边界：双缓冲 <video> 用「真实元素 + 实例级覆写」——src 拦截后不发生任何真实
// 资源加载/解码，微任务补发 loadeddata 与渲染器 waitPlayable 的换源时序同构；
// videoWidth/Height 恒等 manifest（渲染器以尺寸矛盾判损坏）；play/pause 计数 +
// 模拟 currentTime 使 reduced-motion「从非零归零」的静帧可断言。状态选择、render-key
// 不变量、双缓冲换源全部走真实 createDesktopPetPlayer 组合，只有解码被 stub。
//
// 分相导出的原因：reduced-motion 切换必须由 page.emulateMedia 驱动真实 matchMedia
// change 事件（浏览器管线，非夹具伪造），因此挂载/驱动/静帧/恢复各占一次 evaluate，
// 会话状态留在模块级（同一 module URL 复用同一实例），由 release 收尾还原全局面。

interface StubClipStats {
  playCount: number;
  pauseCount: number;
  paused: boolean;
  simulatedTime: number;
}

interface ClipSnapshot {
  src: string;
  loop: boolean;
  visible: boolean;
  paused: boolean;
  currentTime: number;
  playCount: number;
  pauseCount: number;
}

// stub 解码尺寸恒等于 manifest 的 videoWidth/Height（否则渲染器按损坏剪辑拒绝）。
const CLIP_WIDTH = 640;
const CLIP_HEIGHT = 360;
// 剪辑 URL 用契约形态（drora-pet://pack/ + encodeURIComponent 包 id：2026-11-25 起 pack id
// 落路径首段、authority 为固定 host）；stub 拦截后不触网。
const CLIP_BASE = `${DESKTOP_PET_CONTRACT.scheme}://pack/custom%3Adayu/anims`;
const IDLE_URL = `${CLIP_BASE}/idle.webm`;
const WAVINNG_URL = `${CLIP_BASE}/waving.webm`;

const stats = new WeakMap<HTMLVideoElement, StubClipStats>();
const stubbedElements: HTMLVideoElement[] = [];
let realCreateElement: typeof document.createElement | null = null;
let session: {
  player: ReturnType<typeof createDesktopPetPlayer>;
  art: HTMLElement;
} | null = null;

function stubClipElement(element: HTMLVideoElement): void {
  const clip: StubClipStats = { playCount: 0, pauseCount: 0, paused: true, simulatedTime: 0 };
  stats.set(element, clip);
  let currentSrc = "";
  // src 下沉为实例自身属性：拦截真实资源加载（协议 URL 在纯浏览器无 handler），微任务
  // 补发 loadeddata 供渲染器 waitPlayable 解析——「换源即懒加载 → 可播放才切」的
  // 双缓冲时序保持同构，只有解码被 stub。
  Object.defineProperty(element, "src", {
    configurable: true,
    get: () => currentSrc,
    set: (value: string) => {
      currentSrc = value;
      queueMicrotask(() => element.dispatchEvent(new Event("loadeddata")));
    },
  });
  Object.defineProperty(element, "videoWidth", { configurable: true, get: () => CLIP_WIDTH });
  Object.defineProperty(element, "videoHeight", { configurable: true, get: () => CLIP_HEIGHT });
  // currentTime 模拟随 play 前进（0.25s/次）；reduced 分支显式置 0，静帧证据=非零归零。
  Object.defineProperty(element, "currentTime", {
    configurable: true,
    get: () => clip.simulatedTime,
    set: (value: number) => {
      clip.simulatedTime = value;
    },
  });
  Object.defineProperty(element, "paused", {
    configurable: true,
    get: () => clip.paused,
  });
  element.play = async () => {
    clip.playCount += 1;
    clip.paused = false;
    clip.simulatedTime = 0.25 * clip.playCount;
  };
  element.pause = () => {
    clip.pauseCount += 1;
    clip.paused = true;
  };
}

function installElementStubs(): void {
  if (realCreateElement) return;
  realCreateElement = document.createElement.bind(document);
  const real = realCreateElement;
  const patched = (tagName: string, options?: ElementCreationOptions): HTMLElement => {
    const element = real(tagName, options);
    if (tagName === "video") {
      const clip = element as unknown as HTMLVideoElement;
      stubClipElement(clip);
      stubbedElements.push(clip);
    }
    return element;
  };
  document.createElement = patched as unknown as typeof document.createElement;
}

// 宏任务栅栏：渲染器换源链是微任务（stub loadeddata → await → activate），单次剪辑
// 播完回落（greeting 计时器）是 setTimeout(0) 宏任务——数个宏任务跳后全部确定性收敛，
// 不用固定墙钟延时掩盖时序。
async function settle(hops = 4): Promise<void> {
  for (let i = 0; i < hops; i += 1) await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

// 条件栅栏：emulateMedia 与渲染器 matchMedia change 事件任务之间的排队顺序不受本
// 夹具控制（实测两种顺序都会出现，固定跳数会偶发抢跑），只能按最终状态等条件落地；
// 超限抛错让失败可见，不静默放过。
async function waitFor(predicate: () => boolean, hops = 100): Promise<void> {
  for (let i = 0; i < hops; i += 1) {
    if (predicate()) return;
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
  throw new Error("desktop pet player video fixture: condition not reached");
}

function visibleStats(): StubClipStats {
  const element = stubbedElements[visibleIndex()]!;
  return stats.get(element)!;
}

function snapshotClips(): ClipSnapshot[] {
  return stubbedElements.map((element) => {
    const clip = stats.get(element)!;
    return {
      src: element.src,
      loop: element.loop,
      visible: element.style.visibility === "visible",
      paused: clip.paused,
      currentTime: element.currentTime,
      playCount: clip.playCount,
      pauseCount: clip.pauseCount,
    };
  });
}

function visibleIndex(): number {
  return stubbedElements.findIndex((element) => element.style.visibility === "visible");
}

function visibleSnapshot(): ClipSnapshot & { visibleIndex: number } {
  const index = visibleIndex();
  const clips = snapshotClips();
  return { visibleIndex: index, ...clips[index]! };
}

function videoConfiguration(): DesktopPetVideoConfiguration {
  return {
    id: DESKTOP_PET_CONTRACT.builtinVideoPackWireId,
    kind: DESKTOP_PET_CONTRACT.kind.video,
    badgeCorner: "top-end",
    // 四剪辑覆盖三条行为线：idle（循环锚点）、waving（首载 greeting 单次）、
    // running（循环）、review（终态单次 → ended 事件回落 idle）。
    clips: {
      idle: { url: IDLE_URL, mirror: false },
      waving: { url: WAVINNG_URL, mirror: false },
      running: { url: `${CLIP_BASE}/running.webm`, mirror: false },
      review: { url: `${CLIP_BASE}/review.webm`, mirror: false },
    },
    contentRect: { x: 60, y: 40, width: 462, height: 280 },
    videoWidth: CLIP_WIDTH,
    videoHeight: CLIP_HEIGHT,
    width: 112,
    height: 87,
  };
}

/** 相位 1：视频模式挂载（含首载 greeting waving 单次 → idle 回落的确定性收敛）。 */
export async function exercisePetPlayerVideoMount() {
  installElementStubs();
  session?.player.dispose();
  session?.art.remove();
  stubbedElements.length = 0;
  const art = document.createElement("div");
  art.id = "pet-video-fixture-art";
  // 预置精灵底图：视频配置接管成功路径必须清掉它（renderer.configure 的锚点通过分支）。
  art.style.backgroundImage = 'url("sprite.png")';
  document.body.appendChild(art);
  const player = createDesktopPetPlayer(art, () => {});
  session = { player, art };
  const applied = await player.configure(videoConfiguration());
  await settle();
  return {
    applied,
    artPosition: art.style.position,
    spriteBackgroundCleared: art.style.backgroundImage === "",
    clipCount: stubbedElements.length,
    visibleIndex: visibleIndex(),
    idleVisible: stubbedElements[visibleIndex()]?.src === IDLE_URL,
    clips: snapshotClips(),
  };
}

/** 相位 2：循环态（working→running）与单次态（completed→review→ended→idle 回落）。 */
export async function exercisePetPlayerVideoLifecycle() {
  const player = session?.player;
  if (!player) throw new Error("mount the player first");
  player.setMode("working");
  await settle();
  const running = visibleSnapshot();
  player.setMode("completed");
  await settle();
  const review = visibleSnapshot();
  // once 剪辑播完：真实 "ended" DOM 事件驱动 onEnded → 回落 idle 循环（驱动条件不变）。
  const element = stubbedElements[review.visibleIndex]!;
  element.dispatchEvent(new Event("ended"));
  await settle();
  const settledIdle = visibleSnapshot();
  // 回落后先把 mode 拉回 idle 再进入 reduced-motion 相位：renderer 的 once 回落是
  // 渲染层换源，player 的 render-key 仍停在 review——带着过期 key 切 reduced 会按
  // 派生状态重放 review。setMode("idle") 让 key 与画面一致（同 URL 走对齐分支、
  // 不重启），reduced 相位从干净的 idle 循环态出发（spec：once 回落在驱动条件保持
  // 期间有效）。
  player.setMode("idle");
  await settle();
  return { running, review, settledIdle, modeIdle: visibleSnapshot() };
}

/** 相位 3：emulateMedia reduce 之后的真实 matchMedia change → 静帧（暂停在首帧）。 */
export async function exercisePetPlayerVideoReduced() {
  // change 是异步任务，排队顺序不固定：按「当前缓冲暂停且时间归零」等对齐分支落地。
  await waitFor(() => {
    const clip = visibleStats();
    return clip.paused && clip.simulatedTime === 0;
  });
  const snapshot = visibleSnapshot();
  return { ...snapshot, stillSameBuffer: snapshot.src === IDLE_URL };
}

/** 相位 4：解除 reduce 后动画恢复（同剪辑对齐分支重启播放，不换源）。 */
export async function exercisePetPlayerVideoResumed() {
  await waitFor(() => {
    const clip = visibleStats();
    return !clip.paused && clip.simulatedTime > 0;
  });
  return visibleSnapshot();
}

/** 相位 5：会话收尾——dispose 清挂载元素、还原 document.createElement 全局面。 */
export function releasePetPlayerVideoSession() {
  const player = session?.player;
  const art = session?.art;
  player?.dispose();
  const artChildrenAfterDispose = art?.childElementCount ?? -1;
  art?.remove();
  session = null;
  const stubbedClipsReleased = stubbedElements.length;
  stubbedElements.length = 0;
  if (realCreateElement) {
    document.createElement = realCreateElement;
    realCreateElement = null;
  }
  return { artChildrenAfterDispose, stubbedClipsReleased };
}
