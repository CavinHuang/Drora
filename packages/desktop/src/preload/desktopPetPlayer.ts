import type { DesktopPetAnyConfiguration, DesktopPetSpriteFrame } from "@drora/shared";
import { petLookFrame } from "../shared/desktopPetAnimation.js";
import {
  createBrowserDesktopPetVideoHost,
  createDesktopPetVideoRenderer,
  isDesktopPetVideoConfiguration,
  type DesktopPetVideoArtSurface,
} from "../desktop-pet-video/desktopPetPlayerVideo.js";

const modes = {
  idle: "idle",
  working: "running",
  attention: "waiting",
  completed: "review",
  error: "failed",
} as const;

/** DOM animation owns no task state. Identical projections never restart a track. */
export function createDesktopPetPlayer(art: HTMLElement, changed: () => void) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });
  let config: DesktopPetAnyConfiguration | null = null;
  let image: HTMLImageElement | null = null;
  let alpha: Uint8ClampedArray | null = null;
  let mode: keyof typeof modes = "idle";
  let hover = false;
  let drag: string | null = null;
  let pointer: { x: number; y: number } | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let greetingTimer: ReturnType<typeof setTimeout> | null = null;
  let greeting = false;
  // 已消费的单次状态及其驱动 mode（spec：once-then-fallback 播一轮后保持 idle）。
  // 渲染层在单次剪辑播完一轮时经 onOnceSettled 通知；驱动条件（mode）离开消费时点
  // 即失效——completed→working→completed 的新一轮完成必须重放 review。hover/drag
  // 等瞬态覆盖不解除消费，否则取消悬停时会重放（修复的正是这条缝隙）。
  let consumedOnce: { state: string; mode: keyof typeof modes } | null = null;
  let key = "";
  let generation = 0;
  let disposed = false;
  const stop = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  // —— 视频动画包分支（specs/desktop-pet-video-packs.md）：渲染交给新模块的双缓冲
  // <video>；下方 selectState 表达式是状态选择唯一出处，视频只改变「怎么画」，
  // 不改变「哪个状态」（spec：Mode derivation is unchanged）。——
  // 真实 <video> 元素结构上满足视频模块的收窄元素接口（DesktopPetVideoClipElement 的
  // 全部成员都在 HTMLVideoElement 上），但收窄接口不含 DOM Node 成员，过不了
  // HTMLElement 泛型 appendChild/removeChild 的 `T extends Node` 约束检查。浏览器装配点
  // 做一次显式结构适配（与宿主回读 drawImage 的 CanvasImageSource 适配同一手法）；
  // 测试夹具注入的桩 art 不经此路径，不受影响。
  const videoSurface: DesktopPetVideoArtSurface = {
    style: art.style,
    appendChild: (child) => {
      art.appendChild(child as unknown as HTMLVideoElement);
    },
    removeChild: (child) => {
      art.removeChild(child as unknown as HTMLVideoElement);
    },
  };
  const videoRenderer = createDesktopPetVideoRenderer(
    videoSurface,
    createBrowserDesktopPetVideoHost(),
    changed,
    {
      // 问候一轮时长取自 waving 剪辑元数据（精灵路径对轨道时长求和，同语义不同来源）。
      onClipTiming: (url, durationMs) => {
        const video = config != null && isDesktopPetVideoConfiguration(config) ? config : null;
        if (!greeting || disposed || !video || video.clips.waving?.url !== url) return;
        if (greetingTimer) clearTimeout(greetingTimer);
        greetingTimer = setTimeout(
          () => {
            greeting = false;
            sync();
          },
          Number.isFinite(durationMs) && durationMs > 0 ? durationMs : 0,
        );
      },
      onClipFailed: (url) => {
        const video = config != null && isDesktopPetVideoConfiguration(config) ? config : null;
        if (!greeting || disposed || !video || video.clips.waving?.url !== url) return;
        if (greetingTimer) clearTimeout(greetingTimer);
        greetingTimer = null;
        greeting = false;
        sync();
      },
      onOnceSettled: (state) => {
        if (!disposed) consumedOnce = { state, mode };
      },
    },
  );
  const selectState = (): string =>
    drag ?? (hover ? "jumping" : greeting && mode === "idle" ? "waving" : modes[mode]);
  const draw = (frame: DesktopPetSpriteFrame) => {
    // draw 只服务精灵路径（视频分支由 videoRenderer 接管）；按 kind 收窄保证类型不变。
    if (!config || !image || isDesktopPetVideoConfiguration(config)) return;
    art.style.backgroundPosition = `${config.columns <= 1 ? 0 : (frame.column / (config.columns - 1)) * 100}% ${config.rows <= 1 ? 0 : (frame.row / (config.rows - 1)) * 100}%`;
    art.dataset.row = String(frame.row);
    art.dataset.column = String(frame.column);
    if (context) {
      const width = image.naturalWidth / config.columns;
      const height = image.naturalHeight / config.rows;
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.drawImage(
        image,
        frame.column * width,
        frame.row * height,
        width,
        height,
        0,
        0,
        canvas.width,
        canvas.height,
      );
      alpha = context.getImageData(0, 0, canvas.width, canvas.height).data;
    }
    changed();
  };
  const sync = () => {
    if (!config || disposed) return;
    if (isDesktopPetVideoConfiguration(config)) {
      // 视频分支复用同一状态选择表达式与 render-key 不变量：key 未变直接返回，
      // 同一投影不重启播放；reduced 参与 key，切换偏好时经 render 重进（首帧静态）。
      // v2 look poses 不适用于视频包（spec），pointer 追踪在该分支天然无效果。
      if (!videoRenderer.ready) return;
      // 驱动条件（mode）已离开消费时点 → 消费记录失效（新驱动周期要能重放）；
      // hover/drag 等瞬态覆盖不动记录。
      if (consumedOnce && consumedOnce.mode !== mode) consumedOnce = null;
      const videoStateRaw = selectState();
      // 已消费的单次状态在同驱动条件下抑制为 idle：渲染层已回落 idle，这里若仍派生
      // once 状态名，任何改变 render-key 的无关输入（hover 往返、reduced 切换）都会
      // 经 render() 重放该剪辑——违背 spec「驱动条件保持期间保持 idle 不重放」。
      const videoState = consumedOnce?.state === videoStateRaw ? "idle" : videoStateRaw;
      const videoKey = `video:${videoState}:${reduced.matches}:animation`;
      if (videoKey === key) return;
      key = videoKey;
      stop();
      art.dataset.state = videoStateRaw; // dataset 保持语义状态，与精灵分支同口径
      videoRenderer.render(videoState, reduced.matches);
      return;
    }
    if (!image) return;
    const state = selectState();
    const look =
      !reduced.matches && !drag && ["idle", "running", "waving"].includes(state) && pointer
        ? petLookFrame(
            { x: 8, y: 8, width: config.width, height: config.height },
            pointer,
            config.spriteVersionNumber,
          )
        : null;
    const nextKey = `${state}:${reduced.matches}:${look ? `${look.row}:${look.column}` : "animation"}`;
    if (nextKey === key) return;
    key = nextKey;
    stop();
    art.dataset.state = state;
    if (look) {
      draw(look);
      return;
    }
    const track =
      config.tracks.find((track) => track.state === state) ??
      config.tracks.find((track) => track.state === "idle");
    if (!track?.frames.length) return;
    let index = 0;
    const animationKey = key;
    const tick = () => {
      if (disposed || !config || key !== animationKey) return;
      const frame = track.frames[index];
      if (!frame) return;
      draw(frame);
      if (key !== animationKey) return;
      if (reduced.matches) return;
      const next = index + 1 < track.frames.length ? index + 1 : track.loopStart;
      if (next == null) return;
      timer = setTimeout(() => {
        index = next;
        tick();
      }, frame.durationMs);
    };
    tick();
  };
  reduced.addEventListener("change", sync);
  // 窗口隐藏时暂停、显示时恢复（Electron 隐藏 BrowserWindow 会触发 visibilitychange）。
  const onVisibility = () => videoRenderer.setHidden(document.hidden);
  document.addEventListener("visibilitychange", onVisibility);
  videoRenderer.setHidden(document.hidden);
  return {
    async configure(value: DesktopPetAnyConfiguration) {
      if (isDesktopPetVideoConfiguration(value)) {
        const token = ++generation;
        // 不在 await 前调用 stop()：idle 锚点解码失败时旧精灵动画必须继续播（key 未变，
        // sync 的 render-key 早退不会重启 tick 链，await 前杀掉会冻结到下次投影变化），
        // 与精灵→精灵路径「解码期间旧动画照常、失败后不受影响」的 stale-decode 纪律一致
        // （specs/desktop-pet-video-packs.md：坏剪辑不得顶替当前画面）；成功接管路径由
        // 下方 sync() 的视频分支内 stop() 停掉精灵 tick。
        // idle 锚点解码/尺寸校验失败与图集损坏同语义：当前代抛错（→ ready=error），
        // 过期代静默 false；成功前不接管视觉，旧画面保留到锚点就绪。
        const applied = await videoRenderer.configure(value);
        if (disposed || token !== generation) return false;
        if (!applied) return false;
        const first = config == null;
        config = value;
        key = "";
        consumedOnce = null; // 新配置从零记账（旧包的消费记录不得泄漏到新包）
        if (first && mode === "idle") greeting = value.clips.waving != null;
        sync();
        return true;
      }
      const token = ++generation;
      // 精灵配置接管：作废在途视频换源并隐藏视频层；不动背景图，旧精灵保持可见直到新图解码完成。
      videoRenderer.reset();
      const loaded = new Image();
      loaded.src = value.image;
      try {
        await loaded.decode();
      } catch (error) {
        // 旧图集的异步失败可能晚于新图集成功；它不再拥有配置，不能破坏新图的命中状态。
        if (disposed || token !== generation) return false;
        throw error;
      }
      if (disposed || token !== generation) return false;
      // 解码成功后才替换图集，防止导入损坏图片时留下看不见却挡鼠标的窗口。
      const first = config == null;
      config = value;
      image = loaded;
      key = "";
      canvas.width = Math.round(loaded.naturalWidth / value.columns);
      canvas.height = Math.round(loaded.naturalHeight / value.rows);
      art.style.backgroundImage = `url("${value.image}")`;
      art.style.backgroundSize = `${value.columns * 100}% ${value.rows * 100}%`;
      art.dataset.petId = value.id;
      if (first && mode === "idle") {
        const wave = value.tracks.find((track) => track.state === "waving");
        const duration =
          wave?.frames
            .slice(0, wave.loopStart ?? wave.frames.length)
            .reduce((sum, frame) => sum + frame.durationMs, 0) ?? 0;
        greeting = duration > 0;
        greetingTimer = setTimeout(() => {
          greeting = false;
          sync();
        }, duration);
      }
      sync();
      return true;
    },
    setMode(value: keyof typeof modes) {
      mode = value;
      if (value !== "idle") greeting = false;
      sync();
    },
    setHover(value: boolean) {
      hover = value;
      sync();
    },
    setDrag(value: string | null) {
      drag = value;
      sync();
    },
    setPointer(value: { x: number; y: number }) {
      pointer = value;
      sync();
    },
    hit(point: { x: number; y: number }): boolean {
      if (!config) return false;
      if (isDesktopPetVideoConfiguration(config)) return videoRenderer.hit(point);
      if (!alpha) return false;
      const x = Math.floor(((point.x - 8) / config.width) * canvas.width);
      const y = Math.floor(((point.y - 8) / config.height) * canvas.height);
      return (
        x >= 0 &&
        y >= 0 &&
        x < canvas.width &&
        y < canvas.height &&
        (alpha[(y * canvas.width + x) * 4 + 3] ?? 0) > 8
      );
    },
    dispose() {
      disposed = true;
      generation++;
      stop();
      if (greetingTimer) clearTimeout(greetingTimer);
      reduced.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", onVisibility);
      videoRenderer.dispose();
    },
  };
}
