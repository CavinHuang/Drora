import { z } from "zod";
import {
  DESKTOP_PET_CONTRACT,
  DESKTOP_PET_BUILTINS,
  DESKTOP_PET_CORNERS,
  DESKTOP_PET_VIDEO_STATES,
} from "./contracts/desktopPet.js";

export const desktopPetCharacterIdSchema = z
  .string()
  .max(160)
  .refine(
    (value) =>
      DESKTOP_PET_BUILTINS.some((pet) => pet.id === value) ||
      (value.startsWith(DESKTOP_PET_CONTRACT.customPrefix) &&
        /^[^/\\\p{Cc}]+$/u.test(value.slice(DESKTOP_PET_CONTRACT.customPrefix.length)) &&
        ![".", ".."].includes(value.slice(DESKTOP_PET_CONTRACT.customPrefix.length))),
  );
export const desktopPetSizeSchema = z
  .number()
  .int()
  .min(DESKTOP_PET_CONTRACT.minSize)
  .max(DESKTOP_PET_CONTRACT.maxSize);
export const desktopPetCornerSchema = z.enum(DESKTOP_PET_CORNERS);

/** 视频包 v1 的状态词汇与几何形状（specs/desktop-pet-video-packs.md），additive 扩展。 */
export type DesktopPetPackKind =
  (typeof DESKTOP_PET_CONTRACT)["kind"][keyof (typeof DESKTOP_PET_CONTRACT)["kind"]];
export type DesktopPetVideoState = (typeof DESKTOP_PET_VIDEO_STATES)[number];

/** 剪辑相对路径：仅拒绝绝对路径与 `..` 逃逸片段；realpath 包容性由库阶段负责。 */
const desktopPetVideoClipPathSchema = z
  .string()
  .trim()
  .min(1)
  .max(256)
  .refine(
    (value) =>
      !value.startsWith("/") &&
      !/^[A-Za-z]:[\\/]/u.test(value) &&
      !value.split(/[\\/]+/u).includes(".."),
    { message: "Video clip paths must be relative and stay inside the pack directory" },
  );

const desktopPetVideoAnimationsShape = {
  idle: desktopPetVideoClipPathSchema.optional(),
  "running-right": desktopPetVideoClipPathSchema.optional(),
  "running-left": desktopPetVideoClipPathSchema.optional(),
  waving: desktopPetVideoClipPathSchema.optional(),
  jumping: desktopPetVideoClipPathSchema.optional(),
  failed: desktopPetVideoClipPathSchema.optional(),
  waiting: desktopPetVideoClipPathSchema.optional(),
  running: desktopPetVideoClipPathSchema.optional(),
  review: desktopPetVideoClipPathSchema.optional(),
} as const;

/**
 * 状态名 → 剪辑相对路径映射。strictObject 使未知状态名直接被拒（v1 只有共享
 * Codex 状态词汇）；对象键天然唯一，idle 必填作为回退锚点。
 */
export const desktopPetVideoAnimationsSchema = z
  .strictObject(desktopPetVideoAnimationsShape)
  .refine((value) => value.idle !== undefined, {
    message: "A video pack must map the idle state to its fallback clip",
  });
export type DesktopPetVideoAnimations = z.infer<typeof desktopPetVideoAnimationsSchema>;

export const desktopPetVideoContentRectSchema = z.object({
  x: z.number().int().min(0),
  y: z.number().int().min(0),
  width: z.number().int().min(1),
  height: z.number().int().min(1),
});
export type DesktopPetVideoContentRect = z.infer<typeof desktopPetVideoContentRectSchema>;

/** contentRect 是否完整落在视频帧内；帧尺寸在 EBML 预检/解码后才可知，故为独立函数。 */
export function desktopPetVideoContentRectFits(
  rect: DesktopPetVideoContentRect,
  videoWidth: number,
  videoHeight: number,
): boolean {
  return rect.x + rect.width <= videoWidth && rect.y + rect.height <= videoHeight;
}

const desktopPetVideoMirrorShape = {
  idle: z.boolean().optional(),
  "running-right": z.boolean().optional(),
  "running-left": z.boolean().optional(),
  waving: z.boolean().optional(),
  jumping: z.boolean().optional(),
  failed: z.boolean().optional(),
  waiting: z.boolean().optional(),
  running: z.boolean().optional(),
  review: z.boolean().optional(),
} as const;

export const desktopPetVideoMirrorSchema = z.strictObject(desktopPetVideoMirrorShape);
export type DesktopPetVideoMirror = z.infer<typeof desktopPetVideoMirrorSchema>;

/**
 * manifest 解析为单一对象而不是判别 union：spritesheet 缺省 kind 的解析输出必须
 * 保持今天完全相同的形状（还原的 builtin packs 字面量与库代码读取
 * spritesheetPath/spriteVersionNumber）。因此 spritesheetPath/spriteVersionNumber
 * 先以 optional 承接、superRefine 里仍能区分「显式携带」与「缺省」，最后 transform
 * 再补默认值——refine 先于 transform 执行，kind=video 显式写 spritesheetPath 会被拒。
 */
export const desktopPetManifestSchema = z
  .object({
    id: z.string().trim().min(1).optional(),
    displayName: z.string().trim().min(1).optional(),
    description: z
      .string()
      .nullish()
      .transform((value) => value?.trim() || null),
    spriteVersionNumber: z.union([z.literal(1), z.literal(2)]).optional(),
    spritesheetPath: z.string().trim().min(1).optional(),
    kind: z
      .enum([DESKTOP_PET_CONTRACT.kind.spritesheet, DESKTOP_PET_CONTRACT.kind.video])
      .optional(),
    animations: desktopPetVideoAnimationsSchema.optional(),
    contentRect: desktopPetVideoContentRectSchema.optional(),
    mirror: desktopPetVideoMirrorSchema.optional(),
  })
  .superRefine((value, ctx) => {
    const kind = value.kind ?? DESKTOP_PET_CONTRACT.kind.spritesheet;
    if (kind !== DESKTOP_PET_CONTRACT.kind.video) return;
    if (!value.animations) {
      ctx.addIssue({
        code: "custom",
        path: ["animations"],
        message: "A video pack manifest must map animations",
      });
    }
    if (value.mirror && value.animations) {
      for (const key of Object.keys(value.mirror)) {
        if (!(key in value.animations)) {
          ctx.addIssue({
            code: "custom",
            path: ["mirror", key],
            message: "mirror targets a state without an animations clip",
          });
        }
      }
    }
    if (value.spritesheetPath !== undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["spritesheetPath"],
        message: "spritesheetPath conflicts with kind video; clips replace the spritesheet",
      });
    }
  })
  .transform((value) => ({
    ...value,
    spriteVersionNumber: value.spriteVersionNumber ?? 1,
    // kind=video 的输出里该字段只是解析形状的惰性残留：上游已被 superRefine 禁止显式声明。
    spritesheetPath: value.spritesheetPath ?? DESKTOP_PET_CONTRACT.spritesheet,
  }));
export type DesktopPetManifest = z.infer<typeof desktopPetManifestSchema>;

/** kind 缺省等价于 spritesheet；消费方统一经此函数解析，不各自写 `?? "spritesheet"`。 */
export function desktopPetManifestKind(
  manifest: Pick<DesktopPetManifest, "kind">,
): DesktopPetPackKind {
  return manifest.kind ?? DESKTOP_PET_CONTRACT.kind.spritesheet;
}

export const desktopPetTargetSchema = z.object({
  workspacePath: z.string().min(1),
  workspaceIdentity: z.string().min(1).optional(),
  remoteSessionId: z.string().min(1).optional(),
  sessionId: z.string().min(1),
});
export type DesktopPetTarget = z.infer<typeof desktopPetTargetSchema>;
export function desktopPetTargetKey(target: DesktopPetTarget): string {
  return JSON.stringify([
    target.workspaceIdentity?.trim() || target.workspacePath,
    target.remoteSessionId,
    target.sessionId,
  ]);
}

export const desktopPetActivitySchema = z.object({
  target: desktopPetTargetSchema,
  title: z.string().max(160),
  mode: z.enum(["working", "attention", "completed", "error"]),
  preview: z.string().max(120).optional(),
  revision: z.number().finite(),
});
export type DesktopPetActivity = z.infer<typeof desktopPetActivitySchema>;

export const desktopPetPresentationSchema = z.object({
  mode: z.enum(["idle", "working", "attention", "completed", "error"]),
  activeCount: z.number().int().nonnegative().max(999),
  attentionCount: z.number().int().nonnegative().max(999),
  preview: z.string().max(120).optional(),
  target: desktopPetTargetSchema.optional(),
  activities: z.array(desktopPetActivitySchema).max(DESKTOP_PET_CONTRACT.maxActivities).optional(),
});
export type DesktopPetPresentation = z.infer<typeof desktopPetPresentationSchema>;

export const desktopPetDragSchema = z.object({
  phase: z.enum(["start", "move", "end", "cancel"]),
  altKey: z.boolean().optional(),
});
export type DesktopPetDrag = z.infer<typeof desktopPetDragSchema>;

export interface DesktopPetLibraryEntry {
  id: string;
  displayName: string;
  description: string | null;
  spriteVersionNumber: 1 | 2;
  /**
   * 包类型判别（additive，specs/desktop-pet-video-packs.md）：库条目透传 manifest 的
   * kind；spritesheet 包缺省（undefined），保持既有条目形状不变。视频包条目的
   * spriteVersionNumber 只是解析占位（恒 1），不能单凭它判断可升级——设置页必须按
   * kind 跳过视频包的 v1→v2 升级入口（spec：「The v1→v2 upgrade action does not
   * apply to video packs」），否则会对视频包渲染必然失败的升级按钮。
   */
  kind?: DesktopPetPackKind;
  updatedAt: number;
}
/** 视频包预览只引用剪辑 URL，不内联字节（预览载荷有界）。 */
export interface DesktopPetVideoPreviewConfiguration {
  id: string;
  clips: Partial<Record<DesktopPetVideoState, DesktopPetVideoClipSource>>;
  contentRect: DesktopPetVideoContentRect;
  videoWidth: number;
  videoHeight: number;
  width: number;
  height: number;
}
export type DesktopPetPreviewConfiguration =
  | Pick<DesktopPetConfiguration, "id" | "image" | "columns" | "rows" | "width" | "height">
  | DesktopPetVideoPreviewConfiguration;
export interface DesktopPetLibraryResult {
  directoryPath: string;
  pets: DesktopPetLibraryEntry[];
  errors: string[];
  cancelled?: boolean;
  upgrade?: { id: string; directoryPath: string };
  preview?: DesktopPetPreviewConfiguration;
  /**
   * 内置视频包（dayu）在当前运行形态是否可达：打包资产存在且未被排除 flag 关闭时为
   * true。选择 UI 据此隐藏 BUILTINS 的视频条目——条目可见但不可达会让 radio 显示
   * 选中而实际静默回落 Violet。缺省（旧结果对象）按「未知」处理，UI 不据此隐藏。
   */
  bundledVideoPackAvailable?: boolean;
}
export const desktopPetLibraryRequestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("list") }),
  z.object({ action: z.literal("refresh") }),
  z.object({ action: z.literal("import-directory") }),
  z.object({ action: z.literal("import-image") }),
  z.object({ action: z.literal("open-folder") }),
  z.object({ action: z.literal("create-template") }),
  z.object({ action: z.literal("delete"), id: desktopPetCharacterIdSchema }),
  z.object({ action: z.literal("export"), id: desktopPetCharacterIdSchema }),
  z.object({ action: z.literal("preview"), id: desktopPetCharacterIdSchema }),
  z.object({ action: z.literal("prepare-upgrade"), id: desktopPetCharacterIdSchema }),
]);
export type DesktopPetLibraryRequest = z.infer<typeof desktopPetLibraryRequestSchema>;

export interface DesktopPetSpriteFrame {
  column: number;
  row: number;
  durationMs: number;
}
export interface DesktopPetAnimationTrack {
  state: string;
  frames: DesktopPetSpriteFrame[];
  loopStart: number | null;
}
export interface DesktopPetConfiguration {
  id: string;
  image: string;
  columns: 8;
  rows: 9 | 11;
  width: number;
  height: number;
  spriteVersionNumber: 1 | 2;
  badgeCorner: (typeof DESKTOP_PET_CORNERS)[number];
  tracks: DesktopPetAnimationTrack[];
}

export interface DesktopPetVideoClipSource {
  url: string;
  mirror: boolean;
}

/** 剪辑 URL 走 drora-pet:// 专属 scheme（single source），无空白；字节永不进 IPC。 */
const desktopPetVideoClipSourceSchema = z.object({
  url: z
    .string()
    .startsWith(`${DESKTOP_PET_CONTRACT.scheme}://`)
    .max(2048)
    .refine((value) => !/\s/u.test(value), {
      message: "Video clip URLs must not contain whitespace",
    }),
  mirror: z.boolean(),
});

const desktopPetVideoClipsSchema = z
  .strictObject({
    idle: desktopPetVideoClipSourceSchema.optional(),
    "running-right": desktopPetVideoClipSourceSchema.optional(),
    "running-left": desktopPetVideoClipSourceSchema.optional(),
    waving: desktopPetVideoClipSourceSchema.optional(),
    jumping: desktopPetVideoClipSourceSchema.optional(),
    failed: desktopPetVideoClipSourceSchema.optional(),
    waiting: desktopPetVideoClipSourceSchema.optional(),
    running: desktopPetVideoClipSourceSchema.optional(),
    review: desktopPetVideoClipSourceSchema.optional(),
  })
  .refine((value) => value.idle !== undefined, {
    message: "A video configuration must carry the idle clip fallback anchor",
  })
  .refine((value) => Object.keys(value).length <= DESKTOP_PET_CONTRACT.maxVideoClipsPerPack, {
    message: "A video pack may carry at most maxVideoClipsPerPack clips",
  });

/** `z.optional(z.never())` 标记：字段缺席/undefined 放行、携带值即拒——保证两类必填字段互斥，同时不收紧其余未知键的既有容忍。 */
const forbidden = () => z.optional(z.never());

const desktopPetSpriteConfigurationSchema = z
  .object({
    id: desktopPetCharacterIdSchema,
    image: z
      .string()
      .max(30 * 1024 * 1024)
      .regex(/^data:image\/(?:png|webp);base64,[A-Za-z0-9+/=]+$/u),
    columns: z.literal(8),
    rows: z.union([z.literal(9), z.literal(11)]),
    width: desktopPetSizeSchema,
    height: z.number().int().min(1).max(448),
    spriteVersionNumber: z.union([z.literal(1), z.literal(2)]),
    badgeCorner: desktopPetCornerSchema,
    tracks: z
      .array(
        z
          .object({
            state: z.string().max(32),
            frames: z
              .array(
                z.object({
                  column: z.number().int().min(0).max(15),
                  row: z.number().int().min(0).max(31),
                  durationMs: z.number().positive().max(60000),
                }),
              )
              .min(1)
              .max(100),
            loopStart: z.number().int().nonnegative().nullable(),
          })
          .refine((track) => track.loopStart == null || track.loopStart < track.frames.length),
      )
      .min(1)
      .max(32),
    kind: z.literal(DESKTOP_PET_CONTRACT.kind.spritesheet).optional(),
    clips: forbidden(),
    contentRect: forbidden(),
    videoWidth: forbidden(),
    videoHeight: forbidden(),
  })
  .refine(
    (value) =>
      value.rows === (value.spriteVersionNumber === 1 ? 9 : 11) &&
      value.tracks.every((track) =>
        track.frames.every((frame) => frame.row < value.rows && frame.column < value.columns),
      ),
  );

export interface DesktopPetVideoConfiguration {
  id: string;
  kind: "video";
  badgeCorner: (typeof DESKTOP_PET_CORNERS)[number];
  clips: Partial<Record<DesktopPetVideoState, DesktopPetVideoClipSource>>;
  contentRect: DesktopPetVideoContentRect;
  videoWidth: number;
  videoHeight: number;
  width: number;
  height: number;
}

const desktopPetVideoConfigurationSchema = z
  .object({
    id: desktopPetCharacterIdSchema,
    kind: z.literal(DESKTOP_PET_CONTRACT.kind.video),
    badgeCorner: desktopPetCornerSchema,
    clips: desktopPetVideoClipsSchema,
    contentRect: desktopPetVideoContentRectSchema,
    // 16384 是防畸形数值的宽松上限；权威尺寸核验在 EBML 预检与解码校验，不在此处。
    videoWidth: z.number().int().min(1).max(16384),
    videoHeight: z.number().int().min(1).max(16384),
    width: desktopPetSizeSchema,
    height: z.number().int().min(1).max(448),
    image: forbidden(),
    columns: forbidden(),
    rows: forbidden(),
    spriteVersionNumber: forbidden(),
    tracks: forbidden(),
  })
  .refine(
    (value) =>
      desktopPetVideoContentRectFits(value.contentRect, value.videoWidth, value.videoHeight),
    {
      message: "contentRect must fall inside the video frame dimensions",
    },
  );

/** 判别字段 kind：sprite 缺省（今日行为不变），video 显式携带；互斥由两侧 forbidden 标记保证。 */
export const desktopPetConfigurationSchema = z.union([
  desktopPetSpriteConfigurationSchema,
  desktopPetVideoConfigurationSchema,
]);
export type DesktopPetAnyConfiguration = DesktopPetConfiguration | DesktopPetVideoConfiguration;
export const desktopPetPointerSchema = z.object({ x: z.number().finite(), y: z.number().finite() });
export const desktopPetCommandSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("menu") }),
  z.object({ action: z.literal("toggle-tray") }),
  z.object({ action: z.literal("open"), target: desktopPetTargetSchema }),
  z.object({
    action: z.literal("dismiss"),
    target: desktopPetTargetSchema,
    revision: z.number().finite(),
  }),
  z.object({ action: z.literal("badge-corner"), corner: desktopPetCornerSchema }),
  z.object({
    action: z.literal("hit-test"),
    interactive: z.boolean(),
    captured: z.boolean().optional(),
  }),
]);
