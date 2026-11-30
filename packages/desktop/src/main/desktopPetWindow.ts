import { join } from "node:path";
import { BrowserWindow, ipcMain, protocol, screen } from "electron";
import {
  DESKTOP_PET_CONTRACT as C,
  PlatformChannels,
  desktopPetCommandSchema,
  type AppSettings,
  type DesktopPetAnyConfiguration,
  type Locale,
} from "@drora/shared";
import { resolvePetConfiguration } from "./desktopPetConfiguration.js";
import { registerDesktopPetSource } from "./desktopPetSource.js";
import { showDesktopPetMenu } from "./desktopPetMenu.js";
import { desktopPetOverlayContent } from "./desktopPetOverlayContent.js";
import { attachDesktopPetInteraction } from "./desktopPetNativeInteraction.js";
import { visiblePetPosition } from "./desktopPetLayout.js";
import {
  videoPetBodyOffset,
  videoPetBodySize,
  videoPetFrameSize,
} from "../desktop-pet-video/desktopPetVideoGeometry.js";
import { trayBoundsForPet } from "./desktopPetInteractionLayout.js";
import {
  installDesktopPetVideoProtocol,
  isDesktopPetVideoConfiguration,
  revokeDesktopPetVideoPackRoots,
} from "../desktop-pet-video/desktopPetVideoProtocol.js";
import type { createDesktopPetLibrary } from "./desktopPetLibrary.js";

/** Native presentation owner; accepted session/task state stays in the runtime. */
export function registerDesktopPetWindow(options: {
  settings: Partial<AppSettings>;
  library: ReturnType<typeof createDesktopPetLibrary>;
  locale(): Locale;
  isMainWindow(window: BrowserWindow): boolean;
  saveSettings(patch: Partial<AppSettings>): Promise<void>;
  logger: { warn: (...args: unknown[]) => void };
  getCursorPoint?(): { x: number; y: number };
}) {
  // drora-pet:// 专属协议（specs/desktop-pet-video-packs.md）：handler 只服务已登记
  // （已过整包校验）视频包根内的文件，「已登记」是唯一服务判据，不随宠物启停
  // （2026-11-25 修复，见 refreshConfiguration 停用分支注释）；privileged scheme 登记由
  // index.ts 的 registerLocalMediaPreviewScheme 附加列表统一完成（全进程仅一次）。
  installDesktopPetVideoProtocol(protocol);
  let settings = { ...options.settings };
  let pet: BrowserWindow | null = null;
  let tray: BrowserWindow | null = null;
  let configuration: DesktopPetAnyConfiguration | null = null;
  let interaction: ReturnType<typeof attachDesktopPetInteraction> | null = null;
  let disposed = false;
  let generation = 0;
  let ready = false;
  let trayReady = false;
  let wantsTray = false;
  let saveTimer: ReturnType<typeof setTimeout> | null = null;

  /** tray/拖拽锚点对齐 pet body：精灵模式 body 即窗口内容；视频模式按 contentRect 偏移。 */
  const trayAnchorBounds = (): Electron.Rectangle => {
    if (!pet || pet.isDestroyed()) return { x: 0, y: 0, width: 0, height: 0 };
    const bounds = pet.getBounds();
    const video =
      configuration && isDesktopPetVideoConfiguration(configuration) ? configuration : null;
    if (!video) return bounds;
    const geometry = {
      videoWidth: video.videoWidth,
      videoHeight: video.videoHeight,
      contentRect: video.contentRect,
      bodyWidth: video.width,
    };
    const offset = videoPetBodyOffset(geometry);
    const body = videoPetBodySize(geometry);
    // 视频模式是「帧盒」窗口模型（specs/desktop-pet-video-packs.md 几何节，与渲染侧
    // desktopPetVideoGeometry/desktopPetPlayerVideo 对齐）：窗口 = 整帧 + 16 边距、
    // preload 把 #pet 设为整帧盒、帧从窗口 8px 边距起铺 → body 原点 = 窗口 8px 边距 +
    // contentRect.{x,y} × scale，tray 贴靠 body 而不是帧背景区。
    // 评审修正（2026-11-16）：旧渲染侧把 #pet 当 body 盒并把帧反向偏移到 8−offset，
    // 与本锚点模型矛盾（tray 错位 offset、帧左/上被窗口裁切）；已统一到本帧盒模型。
    return {
      x: bounds.x + 8 + offset.x,
      y: bounds.y + 8 + offset.y,
      width: body.width,
      height: body.height,
    };
  };
  const positionTray = () => {
    if (!pet || pet.isDestroyed() || !tray || tray.isDestroyed()) return;
    const bounds = pet.getBounds();
    tray.setBounds(
      trayBoundsForPet(trayAnchorBounds(), screen.getDisplayMatching(bounds).workArea),
    );
  };
  const render = () => {
    const next = source.current();
    if (pet && !pet.isDestroyed() && ready)
      pet.webContents.send(PlatformChannels.DesktopPetRender, next);
    if (tray && !tray.isDestroyed() && trayReady) {
      tray.webContents.send(PlatformChannels.DesktopPetRender, next);
      if (wantsTray) {
        positionTray();
        tray.showInactive();
      } else tray.hide();
    }
  };
  const savePosition = () => {
    if (!pet || pet.isDestroyed()) return;
    const { x, y } = pet.getBounds();
    settings.desktopPetPosition = { x, y };
    positionTray();
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      void options
        .saveSettings({ desktopPetPosition: settings.desktopPetPosition })
        .catch((error) => options.logger.warn("[desktop-pet] position save failed", error));
    }, 250);
  };
  const createNative = (bounds: Electron.Rectangle, isTray: boolean) => {
    const created = new BrowserWindow({
      ...bounds,
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: "#00000000",
      // Windows 默认 thickFrame 会给透明无边框窗口保留不可见边框，125% 缩放时放大最小高度差异。
      thickFrame: false,
      hasShadow: false,
      skipTaskbar: true,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      alwaysOnTop: true,
      focusable: true,
      title: isTray ? "Drora — Pet activity" : "Drora — Pet",
      webPreferences: {
        preload: join(import.meta.dirname, "../preload/desktopPet.cjs"),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
      },
    });
    created.setAlwaysOnTop(true, "floating");
    created.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    created.webContents.on("will-navigate", (event) => event.preventDefault());
    return created;
  };
  const createTray = () => {
    if (!pet || pet.isDestroyed() || (tray && !tray.isDestroyed())) return;
    const created = createNative(
      trayBoundsForPet(trayAnchorBounds(), screen.getDisplayMatching(pet.getBounds()).workArea),
      true,
    );
    tray = created;
    trayReady = false;
    created.on("closed", () => {
      if (tray === created) {
        tray = null;
        trayReady = false;
      }
    });
    void created
      .loadURL(
        `data:text/html;charset=utf-8,${encodeURIComponent(desktopPetOverlayContent(options.locale(), true))}`,
      )
      .then(() => {
        if (tray !== created || created.isDestroyed() || disposed) return;
        trayReady = true;
        render();
      })
      .catch((error) => {
        options.logger.warn("[desktop-pet] tray load failed", error);
        if (!created.isDestroyed()) created.destroy();
      });
  };
  const toggleTray = () => {
    wantsTray = !wantsTray;
    if (wantsTray) createTray();
    render();
  };
  const closeWindows = () => {
    ready = false;
    interaction?.dispose();
    interaction = null;
    if (pet && !pet.isDestroyed()) {
      const { x, y } = pet.getBounds();
      settings.desktopPetPosition = { x, y };
      pet.destroy();
    }
    if (tray && !tray.isDestroyed()) tray.destroy();
    pet = null;
    tray = null;
    trayReady = false;
  };
  const refreshConfiguration = async () => {
    const version = ++generation;
    if (!settings.desktopPetEnabled || disposed) {
      wantsTray = false;
      // 宠物停用不撤销 drora-pet:// 的包根登记（2026-11-25 修复，specs 协议节）：设置页
      // 预览与桌面播放共用该协议，此前此处关门会让「宠物关闭时选角色看预览」必然 404
      // 并显示不可用占位，而精灵预览是内联数据不受影响。登记只来自已通过整包校验的
      // 包，保留登记不扩大可服务范围；全部登记在控制器 dispose 时清空。
      closeWindows();
      return;
    }
    const next = await resolvePetConfiguration(settings, options.library);
    if (version !== generation || disposed || !settings.desktopPetEnabled) return;
    configuration = next;
    const video = isDesktopPetVideoConfiguration(next) ? next : null;
    // 视频模式窗口承载整帧（视频尺寸 × scale，DIP）；精灵模式维持 body + 16 边距不变。
    const frame = video
      ? videoPetFrameSize({
          videoWidth: video.videoWidth,
          videoHeight: video.videoHeight,
          contentRect: video.contentRect,
          bodyWidth: video.width,
        })
      : null;
    const size = frame
      ? { width: frame.width + 16, height: frame.height + 16 }
      : { width: next.width + 16, height: next.height + 16 };
    // 视频包根的协议登记发生在装配内：desktopPetConfiguration.ts 的 assembleVideoConfiguration
    // 在整包校验通过后 noteDesktopPetVideoPackRoot（设置页预览链路走同一装配）。控制器
    // 不再另设随宠物启停的服务门（2026-11-25 修复，见上方停用分支注释）。
    const point = visiblePetPosition(
      settings.desktopPetPosition,
      screen.getAllDisplays().map((display) => display.workArea),
      screen.getPrimaryDisplay().workArea,
      size,
    );
    if (pet && !pet.isDestroyed()) {
      pet.setBounds({ ...point, ...size });
      if (ready) pet.webContents.send(C.channels.configure, next);
      render();
      return;
    }
    const created = createNative({ ...point, ...size }, false);
    pet = created;
    interaction = attachDesktopPetInteraction({
      window: created,
      onMove: savePosition,
      getCursorPoint: options.getCursorPoint,
    });
    created.on("move", savePosition);
    created.on("closed", () => {
      if (pet === created) {
        interaction?.dispose();
        interaction = null;
        pet = null;
        ready = false;
      }
    });
    try {
      await created.loadURL(
        `data:text/html;charset=utf-8,${encodeURIComponent(desktopPetOverlayContent(options.locale()))}`,
      );
      if (pet !== created || created.isDestroyed() || disposed || !settings.desktopPetEnabled)
        return;
      ready = true;
      created.webContents.send(C.channels.configure, configuration);
      created.showInactive();
      if (wantsTray) createTray();
      render();
    } catch (error) {
      options.logger.warn("[desktop-pet] document load failed", error);
      if (!created.isDestroyed()) created.destroy();
    }
  };
  const persist = async (patch: Partial<AppSettings>) => {
    await options.saveSettings(patch);
    settings = { ...settings, ...patch };
    await refreshConfiguration();
  };
  const onCommand = (event: Electron.IpcMainEvent, raw: unknown) => {
    const fromPet = pet && !pet.isDestroyed() && event.sender === pet.webContents;
    const fromTray = tray && !tray.isDestroyed() && event.sender === tray.webContents;
    if (!fromPet && !fromTray) return;
    const command = desktopPetCommandSchema.safeParse(raw);
    if (!command.success) return;
    const value = command.data;
    switch (value.action) {
      case "hit-test":
        if (fromPet) interaction?.setInteractive(value.interactive, value.captured);
        break;
      case "menu": {
        if (!fromPet || !pet) break;
        const current = pet;
        const version = generation;
        void showDesktopPetMenu({
          window: current,
          isCurrent: () => !disposed && pet === current && version === generation,
          settings,
          locale: options.locale(),
          library: options.library,
          toggleTray,
          persist,
          refresh: refreshConfiguration,
          warn: (error) => options.logger.warn("[desktop-pet] menu action failed", error),
        }).catch((error) => options.logger.warn("[desktop-pet] menu failed", error));
        break;
      }
      case "toggle-tray":
        toggleTray();
        break;
      case "open":
        if (source.open(value.target)) {
          wantsTray = false;
          render();
        }
        break;
      case "dismiss":
        source.dismiss(value.target, value.revision);
        break;
      case "badge-corner":
        if (fromPet)
          void persist({ desktopPetBadgeCorner: value.corner }).catch((error) =>
            options.logger.warn("[desktop-pet] badge save failed", error),
          );
        break;
    }
  };
  const source = registerDesktopPetSource({ isMainWindow: options.isMainWindow, onChange: render });
  ipcMain.on(C.channels.command, onCommand);
  void refreshConfiguration().catch((error) =>
    options.logger.warn("[desktop-pet] initialization failed", error),
  );
  return {
    refreshConfiguration,
    ownsWindow: (window: BrowserWindow) => window === pet || window === tray,
    updateSettings(patch: Partial<AppSettings>) {
      settings = { ...settings, ...patch };
      if (
        [
          "desktopPetEnabled",
          "desktopPetCharacter",
          "desktopPetSize",
          "desktopPetBadgeCorner",
        ].some((key) => key in patch)
      )
        void refreshConfiguration().catch((error) =>
          options.logger.warn("[desktop-pet] configuration failed", error),
        );
    },
    refreshLocale() {
      generation++;
      closeWindows();
      void refreshConfiguration().catch((error) =>
        options.logger.warn("[desktop-pet] locale failed", error),
      );
    },
    dispose() {
      disposed = true;
      generation++;
      // 控制器销毁即宠物子系统停用：清空 drora-pet:// 的全部包根登记并停止服务。登记只由
      // 宠物库装配写入，销毁后不应再有残留登记可被服务（生产环境控制器为全局单例，
      // 不存在并存实例被误清）。设置页若仍在预览，其预览链路会重新走装配校验并登记。
      revokeDesktopPetVideoPackRoots();
      if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
        void options
          .saveSettings({ desktopPetPosition: settings.desktopPetPosition })
          .catch((error) => options.logger.warn("[desktop-pet] final position save failed", error));
      }
      closeWindows();
      ipcMain.removeListener(C.channels.command, onCommand);
      source.dispose();
    },
  };
}
