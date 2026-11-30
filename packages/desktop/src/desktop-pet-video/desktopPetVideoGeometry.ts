// ---------------------------------------------------------------------------
// 视频动画包几何（specs/desktop-pet-video-packs.md）：scale = 配置宽度 ÷
// contentRect.width（DIP 每视频像素）；窗口 DIP 尺寸 = 视频尺寸 × scale；徽章/拖拽
// 锚点/tray 按 contentRect.{x,y} × scale 偏移。contentRect 尺寸由 schema 保证 ≥1，
// 不做静默兜底。返回值取整到窗口系统接受的整数 DIP。
// 自 main/desktopPetLayout.ts 移入本模块（2026-11-16 评审对齐）：窗口模型是「帧盒」
// ——窗口 = 帧 + 16 边距、body 原点 = 8px 边距 + contentRect×scale；Main 的 tray/拖拽
// 锚点与 preload 的 #pet 尺寸、渲染器几何必须共用同一出处，避免两侧各持一个模型。
// Point 以结构形状内联（{x,y}），不反向依赖 desktop legacy 模块。
// ---------------------------------------------------------------------------

interface Point {
  x: number;
  y: number;
}

/** 视频包的帧与 body（contentRect）几何输入，尺寸单位均为视频像素。 */
export interface VideoPetGeometry {
  videoWidth: number;
  videoHeight: number;
  contentRect: Point & { width: number; height: number };
  /** 尺寸设置作用在 pet body 宽度（80–224 DIP），与精灵语义一致。 */
  bodyWidth: number;
}

export function videoPetScale(geometry: VideoPetGeometry): number {
  return geometry.bodyWidth / geometry.contentRect.width;
}

export function videoPetFrameSize(geometry: VideoPetGeometry): { width: number; height: number } {
  const scale = videoPetScale(geometry);
  return {
    width: Math.round(geometry.videoWidth * scale),
    height: Math.round(geometry.videoHeight * scale),
  };
}

export function videoPetBodyOffset(geometry: VideoPetGeometry): Point {
  const scale = videoPetScale(geometry);
  return {
    x: Math.round(geometry.contentRect.x * scale),
    y: Math.round(geometry.contentRect.y * scale),
  };
}

export function videoPetBodySize(geometry: VideoPetGeometry): { width: number; height: number } {
  const scale = videoPetScale(geometry);
  return {
    width: Math.round(geometry.contentRect.width * scale),
    height: Math.round(geometry.contentRect.height * scale),
  };
}
