import {
  DESKTOP_PET_BUILTINS,
  DESKTOP_PET_CONTRACT,
  DESKTOP_PET_CORNERS,
  desktopPetConfigurationSchema,
  type AppSettings,
  type DesktopPetAnyConfiguration,
  type DesktopPetVideoConfiguration,
  type DesktopPetVideoState,
} from "@drora/shared";
import { codexPetTracks } from "../shared/desktopPetAnimation.js";
import type { createDesktopPetLibrary } from "./desktopPetLibrary.js";
import { videoPetBodySize } from "../desktop-pet-video/desktopPetVideoGeometry.js";
import {
  buildDesktopPetVideoClipUrl,
  noteDesktopPetVideoPackRoot,
  type DesktopPetVideoPackPayload,
} from "../desktop-pet-video/desktopPetVideoProtocol.js";

/** 视频包装配所需的库载荷切片（结构化类型，避免从库模块导出内部 LoadedPet）。 */
interface LoadedVideoPack {
  entry: { id: string };
  directory: string | null;
  video: DesktopPetVideoPackPayload;
}

/**
 * 装配 renderer 配置。All characters are validated packs；kind=video 的包走视频变体
 * （clips 映射 + contentRect + 帧尺寸，走同一 configure IPC 通道，载荷符合 shared 的
 * video schema）；装配失败与图集解码失败同一语义——回落标准 Violet 精灵包。
 */
export async function resolvePetConfiguration(
  settings: Partial<AppSettings>,
  library: ReturnType<typeof createDesktopPetLibrary>,
): Promise<DesktopPetAnyConfiguration> {
  const fallback = DESKTOP_PET_BUILTINS[0].id;
  const width = Math.round(
    Math.max(
      DESKTOP_PET_CONTRACT.minSize,
      Math.min(
        settings.desktopPetSize ?? DESKTOP_PET_CONTRACT.defaultSize,
        DESKTOP_PET_CONTRACT.maxSize,
      ),
    ),
  );
  const badgeCorner = settings.desktopPetBadgeCorner ?? DESKTOP_PET_CORNERS[1];
  const requested = await library.load(settings.desktopPetCharacter ?? fallback);
  // LoadedPet 用可选字段 video 表达「精灵包 | 视频包」，而 LoadedVideoPack 是装配侧的
  // 视频切片（video 必填）。TS 对对象属性的真值守卫不改变对象属性声明类型，须以局部
  // 变量承接收窄结果，再展开重建为「载荷已确认存在」的切片传入，不放宽装配侧签名。
  const requestedVideo = requested?.video;
  if (requested && requestedVideo) {
    try {
      return assembleVideoConfiguration(
        { ...requested, video: requestedVideo },
        width,
        badgeCorner,
      );
    } catch {
      // 坏视频包（契约自检失败等）不替换现有展示也不产生无效载荷，按不可用回落 Violet。
    }
  }
  const pack = requested && !requested.video ? requested : await library.load(fallback);
  if (!pack) throw new Error("Default Codex pet pack is unavailable");
  return {
    id: pack.entry.id,
    image: pack.image,
    columns: 8,
    rows: pack.entry.spriteVersionNumber === 1 ? 9 : 11,
    width,
    height: Math.ceil((width * 208) / 192),
    spriteVersionNumber: pack.entry.spriteVersionNumber,
    badgeCorner,
    tracks: codexPetTracks(),
  };
}

/**
 * kind=video 装配：state → { url: drora-pet://pack/<包id>/<相对路径>, mirror }；尺寸设置
 * 作用在 body（contentRect）宽度（80–224 DIP，与精灵一致），整帧按 scale 计算。
 * 装配后按 shared 契约自检（idle 锚点、contentRect 落帧内、高宽上限），并把校验过的
 * 包目录登记给 drora-pet:// 协议。「已登记」是协议的唯一服务判据（2026-11-25 修复：
 * 不再随宠物启停设门，宠物关闭时设置页预览照常可加载）；登记只在本次校验通过后发生，
 * 桌面播放与设置页预览共用同一条装配链路。
 */
function assembleVideoConfiguration(
  pack: LoadedVideoPack,
  width: number,
  badgeCorner: DesktopPetVideoConfiguration["badgeCorner"],
): DesktopPetVideoConfiguration {
  const video = pack.video;
  if (!pack.directory) throw new Error("Video pack descriptor is incomplete");
  const body = videoPetBodySize({
    videoWidth: video.videoWidth,
    videoHeight: video.videoHeight,
    contentRect: video.contentRect,
    bodyWidth: width,
  });
  const clips: DesktopPetVideoConfiguration["clips"] = {};
  for (const state of Object.keys(video.clips) as DesktopPetVideoState[]) {
    const clip = video.clips[state]!;
    clips[state] = {
      url: buildDesktopPetVideoClipUrl(pack.entry.id, clip.relativePath),
      mirror: clip.mirror,
    };
  }
  const candidate: DesktopPetVideoConfiguration = {
    id: pack.entry.id,
    kind: DESKTOP_PET_CONTRACT.kind.video,
    badgeCorner,
    clips,
    contentRect: video.contentRect,
    videoWidth: video.videoWidth,
    videoHeight: video.videoHeight,
    width,
    height: body.height,
  };
  desktopPetConfigurationSchema.parse(candidate);
  noteDesktopPetVideoPackRoot(pack.entry.id, pack.directory);
  return candidate;
}
