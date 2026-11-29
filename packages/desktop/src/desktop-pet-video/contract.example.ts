/**
 * desktop-pet-video 标准调用示例：agent 靠模仿写代码，这里放的就是该模仿的那份。
 * 2026-11-17 审计收口：占位示例替换为模块真实驱动链——Main 侧「校验 → 登记」（包根先
 * 经整包校验再登记，登记即服务），preload 侧「configure 校验 idle 锚点 → render 播放」
 * （desktopPetPlayer.ts 的播放循环）。剪辑字节永不进 IPC，渲染端一律经 drora-pet:// URL
 * 懒加载（CONTRACT.md 不变量）。
 */
import type { DesktopPetVideoConfiguration } from "@drora/shared";
import type { DesktopPetVideoPackServer, DesktopPetVideoRenderer } from "./contract.js";
import { desktopPetVideoBuiltinPackWireId } from "./desktopPetVideoProtocol.js";

/**
 * Main 侧装配顺序：包根先经 validateDesktopPetVideoPack 整包校验，再登记；登记即服务，
 * 不随桌面宠物开关变化（2026-11-25 修复：此前停用宠物会 activate(null) 全关，导致宠物
 * 关闭时设置页的视频包预览必然 404，而精灵预览不受影响）。全部登记只在宠物控制器
 * dispose 时清空（revokeDesktopPetVideoPackRoots）。
 */
export function exampleServeVideoPack(server: DesktopPetVideoPackServer, packRoot: string): void {
  // 包 id 用 shared DESKTOP_PET_BUILTINS 派生的 wire id（契约键单一出处），自定义包
  // 则是用户选择的 `custom:<id>` 原文。
  server.notePackRoot(desktopPetVideoBuiltinPackWireId, packRoot);
}

/**
 * preload 侧播放：configure 校验 idle 锚点（解码 + 尺寸与 manifest 一致）通过后才
 * 接管视觉；当前代损坏抛错（调用方转 error 态），过期代返回 false 静默弃权。
 * render 由 desktopPetPlayer.ts 的 sync 在 render-key 变化后驱动，同 URL 只对齐不重启。
 */
export async function examplePlayVideoPet(
  renderer: DesktopPetVideoRenderer,
  config: DesktopPetVideoConfiguration,
  reducedMotion: boolean,
): Promise<void> {
  if (!(await renderer.configure(config))) return;
  renderer.render("idle", reducedMotion);
}
