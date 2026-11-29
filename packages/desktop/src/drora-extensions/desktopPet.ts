import { app, BrowserWindow } from "electron";
import { join } from "node:path";
import {
  DESKTOP_PET_CONTRACT,
  PlatformChannels,
  type AppSettings,
  type Locale,
} from "@drora/shared";
import { getDroraDataRootDir } from "@drora/services/node";
import { registerDesktopPetWindow } from "../main/desktopPetWindow.js";
import { createDesktopPetLibrary } from "../main/desktopPetLibrary.js";
import { decodeDesktopPetImage } from "../main/desktopPetImageDecoder.js";
import { registerDesktopPetLibraryPort } from "../main/desktopPetLibraryPort.js";

/** 宠物由独立控制器持有；官方 Main 只转发设置和生命周期，不持有任务事实。 */
export function createDroraDesktopPetExtension(dependencies: {
  getLocale(): Locale;
  isMainWindow(window: BrowserWindow): boolean;
  updateSettings(patch: Partial<AppSettings>): Promise<void>;
  logger: { warn: (...args: unknown[]) => void };
}) {
  let controller: ReturnType<typeof registerDesktopPetWindow> | null = null;
  let libraryPort: ReturnType<typeof registerDesktopPetLibraryPort> | null = null;
  let currentSettings: Partial<AppSettings> = {};
  const saveSettings = async (patch: Partial<AppSettings>) => {
    await dependencies.updateSettings(patch);
    currentSettings = { ...currentSettings, ...patch };
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed() && dependencies.isMainWindow(window))
        window.webContents.send(PlatformChannels.SettingsChanged);
    }
  };
  return {
    initialize(settings: Partial<AppSettings> | null | undefined) {
      if (controller) return;
      currentSettings = { ...settings };
      const library = createDesktopPetLibrary(getDroraDataRootDir(), decodeDesktopPetImage, {
        // 开发态显式注入仓库内置视频包资产根（specs/desktop-pet-video-packs.md §Packaging）：
        // 打包态留空走 process.resourcesPath/desktop-pet-packs（electron-builder extraResources
        // 投放）；dev 的 resourcesPath 下没有该目录，不注入会让 dayu 在开发环境永远不可达。
        // electron dev 的 app.getAppPath() 即 packages/desktop（scripts/dev.mjs 以
        // spawn(electron, ["."], { cwd: packages/desktop }) 启动；macOS Dev 壳可执行
        // 文件名仍为 Electron，app.isPackaged 按 basename≠"electron" 判定，dev 下恒
        // false）。此处不做目录存在性判断（不猜测不兜底）：资产缺失时注入路径上的
        // pet.json 探测失败 → bundledVideoPackAvailable=false，load 亦按不可用返回
        // null（desktopPetLibrary.ts 内置包回退分支）→ 选择回落 Violet，优雅不可用。
        builtinVideoPacksRoot: app.isPackaged
          ? undefined
          : // 2026-11-17 契约收口（审计项 F3）：资产根目录改引
            // DESKTOP_PET_CONTRACT.videoPackAssetsDirectory，不再手写
            // join("assets", "desktop-pets-video") 与生成器 ASSETS_RELATIVE_DIR 重复；
            // 生成器是纯 .mjs 不能 import TS，其镜像一致性由
            // desktopPetDayuBundle.test.ts 的漂移守卫锚定。
            join(app.getAppPath(), DESKTOP_PET_CONTRACT.videoPackAssetsDirectory),
      });
      controller = registerDesktopPetWindow({
        settings: currentSettings,
        library,
        locale: dependencies.getLocale,
        isMainWindow: dependencies.isMainWindow,
        saveSettings,
        logger: dependencies.logger,
      });
      libraryPort = registerDesktopPetLibraryPort({
        library,
        isMainWindow: dependencies.isMainWindow,
        onChanged: async () => {
          await controller?.refreshConfiguration();
        },
        onDelete: async (id) => {
          if (currentSettings.desktopPetCharacter === id) {
            const patch = { desktopPetCharacter: "violet" };
            await saveSettings(patch);
            controller?.updateSettings(patch);
          } else await controller?.refreshConfiguration();
        },
      });
    },
    updateSettings(patch: Partial<AppSettings>) {
      currentSettings = { ...currentSettings, ...patch };
      controller?.updateSettings(patch);
    },
    ownsWindow(window: BrowserWindow) {
      return controller?.ownsWindow(window) ?? false;
    },
    refreshLocale() {
      controller?.refreshLocale();
    },
    dispose() {
      libraryPort?.dispose();
      controller?.dispose();
    },
  };
}

// P2 桌宠当前态表达映射（spec §11、PM18/58）：纯函数、无庆祝语义、completed 恒中性结束。
export {
  desktopPetPersonaExpression,
  type DesktopPetPersonaExpression,
} from "./desktopPetPersonaExpression.js";
