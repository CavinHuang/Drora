/**
 * desktop-pet-video 模块清单（architecture-governance managed 模块）。
 * 层：adapters。修改 requires 时同步更新 architecture-policy.yaml（检查器会校验两者一致）。
 */
export const desktopPetVideoModule = {
  id: "desktop-pet-video",
  requires: ["shared"],
  provides: ["desktop-pet-video"],
  // 公开入口三个文件：协议/校验/内置包装配（protocol）、播放器渲染分支（player）、
  // 帧/内容区几何（geometry）。geometry 于 2026-11-17 审计补登记：它已被 main×2
  // （desktopPetConfiguration/desktopPetWindow）+ preload×1（desktopPet）深导入，
  // 此前未在声明入口面内，而 arch check 对 unmanaged 调用方不检 deep-import（盲区），
  // 依赖实际存在却无声明；与 architecture-policy.yaml 同步更新（检查器校验两处一致）。
  // index.ts 不存在，生成脚手架的默认入口未使用。
  publicEntrypoints: [
    "desktopPetVideoProtocol.ts",
    "desktopPetPlayerVideo.ts",
    "desktopPetVideoGeometry.ts",
  ],
} as const;
