// 桌宠视频包 E2E 候选共享夹具（specs/desktop-pet-video-packs.md 验收矩阵）。
// 只承载窗口寻址、状态快照、协议探针与设置页导航；业务断言在各个 spec 内。
// 运行方式（单条候选）：
// DRORA_E2E_MANUAL_REVIEW=1 pnpm --filter @drora/desktop test:e2e -- \
//   --spec './test/e2e/pets/desktop-pet-video/manual-review/pending/<case>.test.ts'
// 说明：完整套件是 Windows 分片（scripts/run-windows-e2e-shards.mjs），本目录候选
// 不进正式集合（e2e-formal-spec-selection.mjs 硬排除 /manual-review/ 路径）。
import {
  TID_SETTINGS_BACK_BUTTON,
  TID_SETTINGS_PAGE,
  TID_SETTINGS_SECTION_NAV,
  TID_TASK_SETTINGS_BUTTON,
  testId,
} from "@drora/shared/test-ids";
import {
  clickTestIdByDom,
  clickTestIdByWebDriver,
  pinE2ELocale,
  quitElectronAppGracefully,
  seedSettings,
  waitForDefaultWorkspaceReady,
} from "#e2e/helpers/desktop-app";
import { sel } from "#e2e/helpers/selectors";
import {
  buildDesktopPetVideoClipUrl,
  desktopPetVideoBuiltinPackWireId,
} from "#src/desktop-pet-video/desktopPetVideoProtocol.js";

/** 宠物窗口标题（desktopPetWindow.ts createNative 的 title 事实）。 */
export const PET_WINDOW_TITLE = "Drora — Pet";
/** DesktopPetSettingsRow 的 UI 字面量（packages/ui/src/settings/DesktopPetSettingsRow.tsx）。 */
export const DESKTOP_PET_ENABLED_TEST_ID = "desktop-pet-enabled";
export const DESKTOP_PET_CHARACTER_TEST_ID = "desktop-pet-character";
export const DESKTOP_PET_PREVIEW_TEST_ID = "desktop-pet-preview";
export const DESKTOP_PET_PREVIEW_UNAVAILABLE_TEST_ID = "desktop-pet-preview-unavailable";

/**
 * 内置 dayu 包 idle 剪辑的 wire URL：与 desktopPetConfiguration.assembleVideoConfiguration
 * 用同一 buildDesktopPetVideoClipUrl 构造（契约键单一出处），不手写编码形态。
 */
export const DAYU_IDLE_CLIP_URL = buildDesktopPetVideoClipUrl(
  desktopPetVideoBuiltinPackWireId,
  "anims/idle.webm",
);

export interface DesktopPetVideoSnapshot {
  /** pet.dataset.ready（"true" = 播放器接管完成；"error" = 当前代配置失败）。 */
  ready: string | null;
  /** art.dataset.petId：只有精灵分支写入（desktopPetPlayer.ts），video 分支不写。 */
  petId: string | null;
  /** 宠物窗口 renderer 的 Page Visibility（desktopPetPlayer.ts 的 visibilitychange 驱动源）。 */
  hidden: boolean;
  reducedMotion: boolean;
  /** 双缓冲 <video> 列表；visible 恒为 0（精灵）或 1（视频）。 */
  videos: Array<{
    visible: boolean;
    paused: boolean;
    currentTime: number;
    videoWidth: number;
    videoHeight: number;
    src: string;
  }>;
}

export function visibleVideos(snapshot: DesktopPetVideoSnapshot): number {
  return snapshot.videos.filter((video) => video.visible).length;
}

export function activeVideo(
  snapshot: DesktopPetVideoSnapshot,
): DesktopPetVideoSnapshot["videos"][number] | null {
  return snapshot.videos.find((video) => video.visible) ?? null;
}

/**
 * 以 body[data-pet-document="pet"] 标记定位宠物窗口（desktopPetOverlayContent.ts 的
 * 文档事实），与 production-pet.test.mjs 的定位一致。找到后 WebDriver 上下文已停在
 * 宠物窗口；调用方在 finally 里 restoreWindow(original)。
 */
export async function switchToPetWindow(timeoutMs = 30000): Promise<string> {
  const original = await browser.getWindowHandle();
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const handles = await browser.getWindowHandles().catch(() => [] as string[]);
    for (const handle of handles) {
      await browser.switchToWindow(handle);
      const marker = await browser
        .execute(() => document.body?.getAttribute("data-pet-document") ?? null)
        .catch(() => null);
      if (marker === "pet") return original;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  await browser.switchToWindow(original);
  throw new Error("未找到宠物窗口（body[data-pet-document=pet]）");
}

export async function restoreWindow(handle: string): Promise<void> {
  await browser.switchToWindow(handle);
}

/** 采集宠物窗口 renderer 状态快照；调用方必须已切到宠物窗口上下文。 */
export async function collectPetWindowState(): Promise<DesktopPetVideoSnapshot> {
  return await browser.execute(() => {
    const pet = document.getElementById("pet");
    const art = document.getElementById("pet-art");
    const clips = art ? Array.from(art.querySelectorAll("video")) : [];
    return {
      ready: pet?.dataset.ready ?? null,
      petId: art?.dataset.petId ?? null,
      hidden: document.hidden,
      reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      videos: clips.map((video) => ({
        visible: getComputedStyle(video).visibility !== "hidden",
        paused: video.paused,
        currentTime: video.currentTime,
        videoWidth: video.videoWidth,
        videoHeight: video.videoHeight,
        src: video.currentSrc || video.src,
      })),
    };
  });
}

export async function waitForPetWindowState(
  label: string,
  predicate: (snapshot: DesktopPetVideoSnapshot) => boolean,
  timeoutMs = 30000,
): Promise<DesktopPetVideoSnapshot> {
  // 用数组承载轮询快照：闭包内的 let 赋值不会被 TS 流分析跟踪，读回时会收窄成 null。
  const snapshots: DesktopPetVideoSnapshot[] = [];
  await browser.waitUntil(
    async () => {
      const snapshot = await collectPetWindowState();
      snapshots.push(snapshot);
      return predicate(snapshot);
    },
    {
      timeout: timeoutMs,
      timeoutMsg: `宠物窗口未进入「${label}」状态；最后快照 ${JSON.stringify(
        snapshots[snapshots.length - 1] ?? null,
      )}`,
    },
  );
  return snapshots[snapshots.length - 1]!;
}

/**
 * 经 Main 真实链路隐藏/显示宠物窗口（desktopPetWindow 的 BrowserWindow.hide/showInactive）。
 * 隐藏触发 renderer visibilitychange → desktopPetPlayer.setHidden → 视频暂停。
 * 函数体在 Main 进程反序列化执行，标题以参数传入（闭包不跨进程）。
 */
export async function setPetWindowVisible(visible: boolean): Promise<void> {
  const result = await browser.electron.execute(
    (electron, title: string, next: boolean) => {
      const petWindow = electron.BrowserWindow.getAllWindows().find((win) => win.title === title);
      if (!petWindow) throw new Error(`找不到标题为 ${title} 的宠物窗口`);
      if (next) petWindow.showInactive();
      else petWindow.hide();
      return petWindow.isVisible();
    },
    PET_WINDOW_TITLE,
    visible,
  );
  if (result !== visible) throw new Error(`宠物窗口 isVisible()=${result}，期望 ${visible}`);
}

/**
 * 主窗口内的媒体探针：用与设置页预览同一通道（<video> 媒体加载）探测 drora-pet://
 * 字节可达性。包根已登记（通过整包校验）→ loadedmetadata + 真实帧尺寸；未登记、
 * 控制器已销毁或地址非法 → 协议 404 / 媒体源错误 → error。登记即服务，不随桌面
 * 宠物开关变化（2026-11-25 修复）。返回 "error" | "timeout" | "loaded:<w>x<h>"。
 * 主窗口无 CSP 限制（设置页预览本身就跑在这里），探针与预览走同一放行面。
 */
export async function probeDesktopPetClipUrl(url: string): Promise<string> {
  return await browser.execute(async (clipUrl: string) => {
    const video = document.createElement("video");
    video.muted = true;
    video.preload = "metadata";
    document.body.appendChild(video);
    let timer = 0;
    const outcome = await new Promise<string>((resolve) => {
      const finish = (value: string) => {
        window.clearTimeout(timer);
        video.remove();
        resolve(value);
      };
      timer = window.setTimeout(() => finish("timeout"), 8000);
      video.addEventListener(
        "loadedmetadata",
        () => finish(`loaded:${video.videoWidth}x${video.videoHeight}`),
        { once: true },
      );
      video.addEventListener("error", () => finish("error"), { once: true });
      video.src = clipUrl;
    });
    return outcome;
  }, url);
}

/** 设置页预览同款 IPC：manageDesktopPets({ action: "preview", id })（useDesktopPetLibrary.ts 的预览入口）。 */
export interface DesktopPetPreviewRpcResult {
  preview?: {
    id?: string;
    kind?: string;
    clips?: Partial<Record<string, { url?: string; mirror?: boolean }>>;
    image?: string;
    width?: number;
    height?: number;
  };
}

export async function callDesktopPetPreviewRpc(id: string): Promise<DesktopPetPreviewRpcResult> {
  // WebDriver 会把返回对象的 error 字段当协议错误；页面内序列化后在测试端还原。
  const serialized = await browser.execute(async (characterId: string) => {
    const bridge = (
      window as Window & { drora?: { manageDesktopPets?: (request: unknown) => Promise<unknown> } }
    ).drora;
    if (!bridge?.manageDesktopPets) throw new Error("主窗口 preload 未暴露 manageDesktopPets");
    return JSON.stringify(await bridge.manageDesktopPets({ action: "preview", id: characterId }));
  }, id);
  return JSON.parse(serialized) as DesktopPetPreviewRpcResult;
}

/** 设置页 → general 分区 → 桌宠行已渲染；已在页内时直接返回（幂等）。 */
export async function ensureDesktopPetSettingsRowOpen(): Promise<void> {
  const row = $(`[data-testid="${DESKTOP_PET_ENABLED_TEST_ID}"]`);
  if (await row.isDisplayed().catch(() => false)) return;
  await clickTestIdByDom(TID_TASK_SETTINGS_BUTTON, { timeout: 20000 });
  await $(sel(TID_SETTINGS_PAGE)).waitForDisplayed({ timeout: 20000 });
  await clickTestIdByDom(testId(TID_SETTINGS_SECTION_NAV, "general"), { timeout: 20000 });
  await $(`[data-testid="${DESKTOP_PET_ENABLED_TEST_ID}"]`).waitForDisplayed({ timeout: 20000 });
}

export async function backToWorkspaceIfSettingsOpen(): Promise<void> {
  const back = $(sel(TID_SETTINGS_BACK_BUTTON));
  if (await back.isDisplayed().catch(() => false)) await back.click();
}

/** 选择下拉里按可见文本点选条目（en-US 固定后 dayu 条目显示 "Dayu"）。 */
export async function selectDesktopPetCharacterByLabel(label: string): Promise<void> {
  // Radix Select trigger 依赖 pointerdown 手势，必须走真实 WebDriver 指针链。
  await clickTestIdByWebDriver(DESKTOP_PET_CHARACTER_TEST_ID, { timeout: 20000 });
  await browser.waitUntil(async () => (await $$('[role="option"]').length) > 0, {
    timeout: 10000,
    timeoutMsg: "桌宠选择下拉没有展开",
  });
  for (const option of await $$('[role="option"]')) {
    if ((await option.getText()).trim() === label) {
      await option.click();
      return;
    }
  }
  throw new Error(`桌宠选择下拉里没有「${label}」选项`);
}

/**
 * 启动期设置注入：退出当前 app → 写 setting.json → reloadSession 让 Main 以种子
 * 设置冷启动（settings-client-language-header.test.ts CLH-01 的同一模式）。
 */
export async function launchWithSettings(
  settings: Parameters<typeof seedSettings>[0],
  locale: Parameters<typeof pinE2ELocale>[0] = "en-US",
): Promise<void> {
  await quitElectronAppGracefully();
  await seedSettings(settings);
  await browser.reloadSession();
  await waitForDefaultWorkspaceReady(30000);
  await pinE2ELocale(locale);
}
