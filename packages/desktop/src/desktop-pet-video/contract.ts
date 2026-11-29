/**
 * desktop-pet-video 对外契约：调用方要想正确调用就必须知道的一切都写在这里；其余对外不可见。
 * 每个方法注释写清：前置/后置条件、幂等性、发出哪些事件、是否等待持久化。
 *
 * 2026-11-17 审计收口：脚手架占位（空 `DesktopPetVideoContract` 接口 + 全仓零引用的
 * `DesktopPetVideoId` 品牌类型）按 architecture-governance「模块承载行为后填实」要求替换为
 * 模块真实对外类型——与 CONTRACT.md「对外类型以 DesktopPetVideoPackPayload /
 * DesktopPetVideoRenderer 为准」一致，外加 Main 侧 serving 端口 `DesktopPetVideoPackServer`。
 * 两个实现入口（desktopPetVideoProtocol.ts / desktopPetPlayerVideo.ts）从本文件 import 并
 * 原位 re-export，外部调用方仍从实现入口取类型，既有 import 路径不变。
 */
import type {
  DesktopPetVideoConfiguration,
  DesktopPetVideoContentRect,
  DesktopPetVideoState,
} from "@drora/shared";

/**
 * 整包校验通过后的载荷（validateDesktopPetVideoPack 返回值主干，随桌面宠物配置持久化）：
 * clips 只携带包内相对路径与镜像标记（剪辑字节永不进 IPC，URL 由 Main 侧构造）；帧尺寸
 * 为全部剪辑共同的解码尺寸；contentRect 已由校验证明落在帧内。
 */
export interface DesktopPetVideoPackPayload {
  clips: Partial<Record<DesktopPetVideoState, { relativePath: string; mirror: boolean }>>;
  contentRect: DesktopPetVideoContentRect;
  videoWidth: number;
  videoHeight: number;
}

/**
 * drora-pet:// 协议服务端口（Main 侧）。登记先于服务：包根必须先经整包校验再登记，
 * 「已登记」是唯一服务判据。宠物窗口控制器在 dispose 时经 revokeAll 清空全部登记；
 * 设置页预览链路只登记、不触碰其它状态。启停语义与包级边界见协议文件注释。
 */
export interface DesktopPetVideoPackServer {
  /** 登记通过校验的包目录（realpath 在请求时再解析，容忍目录本身被替换）。 */
  notePackRoot(packId: string, directory: string | null): void;
  /**
   * 清空全部已登记包根，此后一切请求回落 404。2026-11-25 修复：此前这里是随宠物
   * 启停的 serving 门（activate(null) 全关），导致宠物关闭时设置页的视频包预览必然
   * 404，而精灵预览（内联数据）不受影响；服务判据改为「已登记即服务」后，本方法是
   * 唯一的整体停止手段，只由宠物控制器的 dispose 调用。
   */
  revokeAll(): void;
  /** 处理 drora-pet:// 请求；fail-closed：URL 异常、竞态删除、权限问题都按 404 处理。 */
  handle(request: { url: string }): Promise<Response>;
}

/**
 * 视频播放器端口（preload 侧，desktopPetPlayer.ts 持有）。状态选择（drag > hover >
 * greeting > mode）由 desktopPetPlayer.ts 的 sync 唯一驱动，本端口只决定「怎么画」；
 * idle 锚点未通过 configure 校验前 render/hit 不生效。
 */
export interface DesktopPetVideoRenderer {
  /** idle 锚点已通过解码与尺寸校验，render/hit 才生效。 */
  readonly ready: boolean;
  /**
   * 验证 idle 锚点（解码 + 尺寸与 manifest 一致）并在通过后接管视觉。与精灵路径同语义：
   * 当前代失败抛错（调用方 → ready=error），过期代返回 false 静默丢弃。
   */
  configure(config: DesktopPetVideoConfiguration): Promise<boolean>;
  /** 播放一个已选状态（render-key 变化后才会被调用）；同 URL 只对齐不重启。 */
  render(state: string, reducedMotion: boolean): void;
  /** 窗口隐藏时暂停、显示时恢复（由 desktopPetPlayer.ts 的 visibilitychange 驱动）。 */
  setHidden(hidden: boolean): void;
  /** pointer 事件时的像素命中；回读不可用时退化为 contentRect 缩放框。 */
  hit(point: { x: number; y: number }): boolean;
  /** 切回精灵配置时调用：作废在途加载并隐藏视频层。 */
  reset(): void;
  dispose(): void;
}
