# desktop-pet-video

一页以内。只写类型与测试表达不了的三样：模块存在的意图、不变量、与其它模块的交集在哪个 hook 点处理。

意图：桌宠「视频动画包」（specs/desktop-pet-video-packs.md）的 Main 侧协议/校验层与
preload 侧播放层。`desktopPetVideoProtocol.ts` 承载 `drora-pet://` 专属 scheme（常量
出处 `DESKTOP_PET_CONTRACT.scheme`）、手写最小 EBML 有界预检、整包校验（idle 锚点、
逐片/整包上限、realpath 双向包含）、内置 dayu 包解析与协议 handler；`desktopPetPlayerVideo.ts`
承载渲染分支——双缓冲 `<video>`、循环/回退链、contentRect 命中映射。纯逻辑不 import
electron；Electron 装配只发生在 `installDesktopPetVideoProtocol(protocol, server)` 入参。

不变量：

- 状态词汇唯一出处是 shared 契约 `DESKTOP_PET_VIDEO_STATES`；pack 不允许自造别名。
- 剪辑字节永不进 IPC：wire 载荷只携带 `drora-pet://pack/<packId>/<相对路径>` URL（Main
  构造，渲染端懒加载）。authority 是固定 host `pack`，pack id 只经路径首段承载——
  `drora-pet` 登记为 standard scheme，authority 按域名解析，把编码后的 id 放在 authority
  在 Chromium 里是 Invalid URL（2026-11-25 修复）。协议 handler 每响应按
  `maxVideoClipBytes` 封顶，穿越/symlink/查询串逃逸一律 404，无目录列举。
- 「已登记」是协议的唯一服务判据：登记只发生在包通过整包校验之后，桌面播放与设置页
  预览共用同一登记；服务不随桌面宠物开关变化（宠物关闭时预览照常可加载，与精灵预览
  一致），全部登记只在宠物控制器 dispose 时清空。
- 像素级命中依赖 CORS 干净的剪辑：scheme 登记 `corsEnabled`、handler 响应带
  `Access-Control-Allow-Origin: *`、播放器的 `<video>` 带 `crossorigin="anonymous"`
  （先于赋 src）。宠物浮层是 data: 文档、剪辑来自 drora-pet://pack，缺任何一项，帧画进
  canvas 读 alpha 就被同源策略拦住，命中退化为 contentRect 盒（2026-11-25 真机实证，
  由 scripts/desktop-pet-video-protocol-smoke.cjs 覆盖）。
- 状态选择（drag > hover > greeting > mode）由 `desktopPetPlayer.ts` 的 sync 唯一驱动；
  本模块只改变「怎么画」，同一投影不重启的不变量由 render-key/render 序号保证。
- idle 是回退锚点，恒为循环；`waving/failed/review` 播一轮后回落 idle 循环。

与其它模块的交集：装配（`resolvePetConfiguration`，desktop legacy）经
`validateDesktopPetVideoPack` 校验后以 `noteDesktopPetVideoPackRoot` 登记包根目录，
桌面播放与设置页预览走同一条装配链路；宠物控制器 dispose 时经
`revokeDesktopPetVideoPackRoots` 清空全部登记。对外类型以
`DesktopPetVideoPackPayload` / `DesktopPetVideoRenderer` 为准，入口即
`module.ts` `publicEntrypoints` 所列实现文件（2026-11-17 补登记
`desktopPetVideoGeometry.ts` 为第三入口，main/preload 深导入装配）
（见 module.ts `publicEntrypoints`）。
