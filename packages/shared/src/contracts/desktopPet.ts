/** Drora-owned pet compatibility contract; keep filesystem/wire keys in one place. */
export const DESKTOP_PET_CONTRACT = {
  creationSkill: "create-pet",
  customPrefix: "custom:",
  directory: "pets",
  legacyDirectory: "avatars",
  manifest: "pet.json",
  legacyManifest: "avatar.json",
  spritesheet: "spritesheet.webp",
  // 视频动画包（specs/desktop-pet-video-packs.md）：`drora-pet://` 专属 scheme 与
  // pack 类型判别值。manifest 文件名沿用 pet.json，不做新键。
  scheme: "drora-pet",
  kind: {
    spritesheet: "spritesheet",
    video: "video",
  },
  // 内置视频包 dayu 的 wire 选择值（specs/desktop-pet-video-packs.md §Bundled video
  // built-in）：选择 UI（菜单/设置）透出该值，desktopPetLibrary.load 经它路由到内置包
  // 根目录。裸 "dayu" 不带 custom: 前缀、到不了内置包加载分支，禁止作为选择值下发。
  builtinVideoPackWireId: "custom:dayu",
  // NC 发行排除开关（specs/desktop-pet-video-packs.md §Packaging「build flag excludes
  // the dayu pack wholesale」）：置 1 时构建侧不投放 dayu 资产、运行时内置包不可达、
  // 选择 UI 不透出该条目。electron-builder.config.js 内的字面量为同一键的构建镜像，
  // 由 desktopPetDayuBundle.test.ts 守卫一致。
  excludeBundledVideoPackEnv: "DRORA_EXCLUDE_DESKTOP_PET_VIDEO_PACK",
  // dev 注入内置视频包资产根的仓库相对目录（specs/desktop-pet-video-packs.md §Packaging）：
  // dev 态由 drora-extensions/desktopPet.ts 经 join(appPath, 此常量) 指向 assets/desktop-pets-video；
  // 打包态由生成器镜像常量 ASSETS_RELATIVE_DIR 经 electron-builder extraResources 投放
  // resources/desktop-pet-packs。生成器是纯 .mjs 不能 import TS，镜像一致性由
  // desktopPetDayuBundle.test.ts 守卫（2026-11-17 契约收口，审计项 F3）。值固定 POSIX 斜杠形态，
  // 消费方必须经 path.join/path.resolve 归一，不得直接当平台路径字符串使用。
  videoPackAssetsDirectory: "assets/desktop-pets-video",
  animsDirectory: "anims",
  maxVideoClipBytes: 20 * 1024 * 1024,
  maxVideoClipsPerPack: 9,
  maxVideoPackBytes: 128 * 1024 * 1024,
  maxImageBytes: 20 * 1024 * 1024,
  maxActivities: 30,
  defaultSize: 112,
  minSize: 80,
  maxSize: 224,
  channels: {
    library: "drora:desktop-pet-library",
    configure: "drora:desktop-pet-configure",
    pointer: "drora:desktop-pet-pointer",
    command: "drora:desktop-pet-command",
  },
} as const;

export const DESKTOP_PET_BUILTINS = [
  {
    id: "violet",
    nameZh: "紫罗兰 · 小猫",
    nameEn: "Violet the cat",
    kind: DESKTOP_PET_CONTRACT.kind.spritesheet,
  },
  {
    id: "noir",
    nameZh: "夜墨 · 黑猫娘",
    nameEn: "Noir",
    kind: DESKTOP_PET_CONTRACT.kind.spritesheet,
  },
  {
    id: "snow",
    nameZh: "雪铃 · 白猫娘",
    nameEn: "Snow",
    kind: DESKTOP_PET_CONTRACT.kind.spritesheet,
  },
  {
    id: "ginger",
    nameZh: "杏桃 · 橘猫娘",
    nameEn: "Ginger",
    kind: DESKTOP_PET_CONTRACT.kind.spritesheet,
  },
  // 内置视频包 dayu（specs/desktop-pet-video-packs.md §Bundled video built-in，条目
  // 携带 kind）：wire 选择值 = builtinVideoPackWireId（"custom:dayu"），选择 UI 原样
  // 下发该值——裸 "dayu" 到不了 library 的内置包加载分支，会静默回落 Violet 且 radio
  // 仍显示选中。资产经 electron-builder 投放 app resources；不可达（开发态未打包 /
  // 排除 flag）时由 DesktopPetLibraryResult.bundledVideoPackAvailable 驱动 UI 隐藏。
  {
    id: DESKTOP_PET_CONTRACT.builtinVideoPackWireId,
    nameZh: "大肥鱼 · 鲸鱼娘",
    nameEn: "Dayu",
    kind: DESKTOP_PET_CONTRACT.kind.video,
  },
] as const;

export const DESKTOP_PET_CORNERS = ["top-start", "top-end", "bottom-start", "bottom-end"] as const;
/**
 * 视频包 v1 的唯一 wire 状态词汇（specs/desktop-pet-video-packs.md）：状态名即契约，
 * 不允许 pack 自造别名。顺序与 Codex 图集行序（specs/desktop-pet-codex-parity.md）一致，
 * idle 是回退锚点，必填。
 */
export const DESKTOP_PET_VIDEO_STATES = [
  "idle",
  "running-right",
  "running-left",
  "waving",
  "jumping",
  "failed",
  "waiting",
  "running",
  "review",
] as const;
export const DESKTOP_PET_ACTIVITY_PRIORITY = {
  attention: 0,
  error: 1,
  completed: 2,
  working: 3,
} as const;
