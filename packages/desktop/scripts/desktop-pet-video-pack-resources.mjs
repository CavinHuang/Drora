/**
 * dayu 内置视频包的 electron-builder extraResources 投放决策。
 *
 * specs/desktop-pet-video-packs.md §Packaging：「bundled clips are staged into app
 * resources at build time」＋ §License NonCommercial：「if a Drora distribution is
 * commercial, the `dayu` pack must be excluded via the build flag」。
 *
 * 独立成文件的原因（Bugfix M4/M5）：electron-builder.config.js 的 extraResources 在模块
 * 求值期直读 process.env，测试无法注入开关验证「flag 关=有条目、flag 开=无 dayu」；抽出
 * 纯函数后构建侧传 process.env、desktopPetDayuBundle.test.ts 注入受控 env，两条路径共用
 * 同一份决策，不出现第二写入路径。
 *
 * 本文件保持纯 .mjs（plain node 可跑，不 import TS），与 generateDayuVideoPack.mjs 的
 * 契约镜像策略一致：env 键与投放目录在这里以本地常量镜像 shared 契约
 * （DESKTOP_PET_CONTRACT.excludeBundledVideoPackEnv / 协议侧
 * DESKTOP_PET_VIDEO_BUILTIN_PACKS_DIRECTORY），漂移由 desktopPetDayuBundle.test.ts
 * 断言逐字一致（单一出处的构建镜像守卫）。
 */

import path from "node:path";
// 资产目录相对路径单一出处：生成器已导出 ASSETS_RELATIVE_DIR（assets/desktop-pets-video），
// 打包镜像直接引用，不再复制字面量。
import { ASSETS_RELATIVE_DIR } from "./generateDayuVideoPack.mjs";

/**
 * NC 排除 env 键的构建镜像（契约单一出处：packages/shared/src/contracts/desktopPet.ts
 * 的 excludeBundledVideoPackEnv；协议侧运行时消费在
 * src/desktop-pet-video/desktopPetVideoProtocol.ts，两侧同键、语义一致：仅 === "1" 触发）。
 */
export const DESKTOP_PET_VIDEO_PACK_EXCLUDE_ENV = "DRORA_EXCLUDE_DESKTOP_PET_VIDEO_PACK";

/** 投放目标目录（协议侧 DESKTOP_PET_VIDEO_BUILTIN_PACKS_DIRECTORY 的构建镜像）。 */
export const DESKTOP_PET_VIDEO_PACK_TARGET_DIRECTORY = "desktop-pet-packs";

/**
 * 解析 dayu 内置视频包的 extraResources 条目。
 *
 * @param workspaceRoot 仓库根目录（extraResources 的 from 按仓库根解析）。
 * @param env 注入的环境变量读取（默认 process.env；测试传受控对象）。
 * @returns 0 或 1 个 extraResources 条目：flag 置 "1"（商业发行整体摘除 dayu，
 *   CC BY-NC-SA 4.0 NonCommercial 约束）时返回 []，运行时 resources 下无该目录 →
 *   内置包优雅不可用、选择回落 Violet；否则返回「assets/desktop-pets-video →
 *   resources/desktop-pet-packs」单条目，与协议侧
 *   process.resourcesPath/desktop-pet-packs 解析精确对应。
 */
export function resolveDesktopPetVideoPackExtraResources(workspaceRoot, env = process.env) {
  // 仅严格等于 "1" 触发排除，与协议侧 desktopPetVideoProtocol.ts 的运行时判定同语义，
  // 避免「构建排除了、运行时仍解析出根目录」之类的两侧漂移。
  if (env[DESKTOP_PET_VIDEO_PACK_EXCLUDE_ENV] === "1") return [];
  return [
    {
      from: path.resolve(workspaceRoot, "packages/desktop", ASSETS_RELATIVE_DIR),
      to: DESKTOP_PET_VIDEO_PACK_TARGET_DIRECTORY,
    },
  ];
}
