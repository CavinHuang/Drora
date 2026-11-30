import { ipcRenderer } from "electron";
import {
  DESKTOP_PET_CONTRACT as C,
  desktopPetPresentationSchema,
  PlatformChannels,
  desktopPetConfigurationSchema,
  desktopPetPointerSchema,
  type DesktopPetPresentation,
} from "@drora/shared";
import { createDesktopPetPlayer } from "./desktopPetPlayer.js";
import { attachPetPointer } from "./desktopPetPointer.js";
import { createDesktopPetTray } from "./desktopPetTray.js";
// 修复依据（2026-11-25 真机实证）：此前从主进程扩展入口 ../drora-extensions/desktopPet.js
// 取本函数。该入口 import 了 electron 的 app/BrowserWindow、@drora/services/node 与 main 侧
// 窗口/库，打包后预加载产物顶层留下 require("@drora/services/node")——沙箱化 preload 只能
// 加载 electron 的少量接口，脚本一加载即抛 module not found，动画/命中/拖拽逻辑全部未注册
// （自 2026-10-31 起精灵与视频宠物窗口因此都不可用）。改为直接依赖函数真正所在的纯函数
// 模块（只依赖 @drora/shared）。依赖边界由 desktopPetPreloadBoundary.test.ts 钉住。
import { desktopPetPersonaExpression } from "../drora-extensions/desktopPetPersonaExpression.js";
import { isDesktopPetVideoConfiguration } from "../desktop-pet-video/desktopPetPlayerVideo.js";
import { videoPetFrameSize } from "../desktop-pet-video/desktopPetVideoGeometry.js";

let current: DesktopPetPresentation = { mode: "idle", activeCount: 0, attentionCount: 0 };
let apply = () => {};
ipcRenderer.on(PlatformChannels.DesktopPetRender, (_event, raw: unknown) => {
  const value = desktopPetPresentationSchema.safeParse(raw);
  if (value.success) {
    current = value.data;
    apply();
  }
});

window.addEventListener("DOMContentLoaded", () => {
  const pet = document.getElementById("pet");
  if (!pet) {
    const render = createDesktopPetTray();
    apply = () => render(current);
    apply();
    return;
  }
  const art = document.getElementById("pet-art")!;
  const badge = document.getElementById("badge") as HTMLButtonElement;
  let pointer = { x: -1, y: -1 };
  let lastInteractive: boolean | null = null;
  let lastCaptured = false;
  let lastHover = false;
  const refreshHit = () => {
    const bounds = badge.getBoundingClientRect();
    const badgeHit =
      !badge.hidden &&
      pointer.x >= bounds.left &&
      pointer.x < bounds.right &&
      pointer.y >= bounds.top &&
      pointer.y < bounds.bottom;
    const spriteHit = player.hit(pointer);
    const captured = gestures.isCaptured();
    const active = spriteHit || badgeHit || captured;
    if (active !== lastInteractive || captured !== lastCaptured) {
      lastInteractive = active;
      lastCaptured = captured;
      ipcRenderer.send(C.channels.command, { action: "hit-test", interactive: active, captured });
    }
    const hovered = spriteHit && !badgeHit && !gestures.isDragging();
    // 跳跃会改变透明轮廓；悬停期间保留命中盒，避免同一静止鼠标导致 jumping/idle 来回抖动。
    const heldHover =
      lastHover &&
      !badgeHit &&
      pointer.x >= 8 &&
      pointer.x < pet.offsetWidth + 8 &&
      pointer.y >= 8 &&
      pointer.y < pet.offsetHeight + 8 &&
      !gestures.isDragging();
    const nextHover = hovered || heldHover;
    if (nextHover !== lastHover) {
      lastHover = nextHover;
      player.setHover(nextHover);
    }
  };
  const player = createDesktopPetPlayer(art, () => refreshHit());
  const gestures = attachPetPointer(pet, badge, (state) => {
    player.setDrag(state);
    refreshHit();
  });
  ipcRenderer.on(C.channels.configure, (_event, raw: unknown) => {
    const parsed = desktopPetConfigurationSchema.safeParse(raw);
    if (!parsed.success) return;
    const value = parsed.data;
    // 「帧盒」几何（specs/desktop-pet-video-packs.md 几何节，与 desktopPetWindow 的
    // tray/拖拽锚点模型对齐）：视频模式 #pet 承载整帧（videoPetFrameSize），body 原点
    // 自然落在窗口 8px 边距 + contentRect×scale；旧实现把 #pet 设为 body 尺寸并让帧
    // 反向偏移，帧左/上会被窗口裁掉且 Main 锚点指向空白。精灵模式帧即 body，尺寸不变。
    const video = isDesktopPetVideoConfiguration(value) ? value : null;
    const size = video
      ? videoPetFrameSize({
          videoWidth: video.videoWidth,
          videoHeight: video.videoHeight,
          contentRect: video.contentRect,
          bodyWidth: video.width,
        })
      : { width: value.width, height: value.height };
    pet.style.width = `${size.width}px`;
    pet.style.height = `${size.height}px`;
    badge.dataset.corner = value.badgeCorner;
    // 视频动画包（specs/desktop-pet-video-packs.md）与精灵共用一条 configure 通道：
    // 状态选择由播放器内同一表达式驱动，视频分支在 desktopPetPlayerVideo.ts 双缓冲
    // 渲染（incoming 可播放后才切换，避免闪帧）。idle 锚点解码/尺寸校验失败与图集
    // 损坏同语义（configure 抛错 → ready=error + 关闭命中），过期代际的迟到失败由
    // generation token 静默丢弃。
    void player
      .configure(value)
      .then((applied) => {
        if (!applied) return;
        pet.dataset.ready = "true";
        refreshHit();
      })
      .catch(() => {
        pet.dataset.ready = "error";
        ipcRenderer.send(C.channels.command, { action: "hit-test", interactive: false });
      });
  });
  ipcRenderer.on(C.channels.pointer, (_event, raw: unknown) => {
    const parsed = desktopPetPointerSchema.safeParse(raw);
    if (!parsed.success) return;
    pointer = parsed.data;
    player.setPointer(parsed.data);
    refreshHit();
  });
  apply = () => {
    const count = current.activities?.length ?? current.attentionCount + current.activeCount;
    const locale = document.documentElement.lang.startsWith("zh") ? "zh-CN" : "en-US";
    // P2 当前态表达（spec §11、PM58）：working=专注、attention=等待回应、error=遇到问题、
    // completed=中性结束（含中断，永不庆祝）；纯映射无失败计数与等待时长推断。
    const { label } = desktopPetPersonaExpression({ mode: current.mode, locale });
    badge.textContent = String(count);
    badge.dataset.mode = current.mode;
    badge.title = label;
    badge.setAttribute("aria-label", `${label} (${count})`);
    pet.title = current.preview ?? label;
    badge.hidden = count === 0;
    pet.dataset.mode = current.mode;
    player.setMode(current.mode);
    refreshHit();
  };
  window.addEventListener("unload", () => player.dispose(), { once: true });
  apply();
});
