# services-model-capabilities

一页以内。只写类型与测试表达不了的三样：模块存在的意图、不变量、与其它模块的交集在哪个 hook 点处理。

意图：模型能力档案 `~/.drora/v2/model_capabilities.json`（specs/model-capabilities.md §3/§4）的唯一所有者。
现行面只有图像生成一个条目（分歧台账 83：asr/tts 随语音自研实现撤销；更早的 decision-jev、embedding
随 knowledge 栈迁插件撤销）；apiKey 一律在官方供应商卡（provider_config），绝不进档案文件、不进
onDidChange 载荷、不进日志。

不变量：

- 契约单一出处：文件名、purpose 枚举、档案 zod schema、§13 迁移用的旧凭据键只在 `@drora/shared` 的
  `contracts/modelCapabilities.ts` 定义；本模块与消费方（UI 表单）引用同一常量。
- 写路径唯一：只有 `update(patch)`（文件锁内重读-合并-zod 校验-原子写盘 → onDidChange 广播）。
  多窗口 Host 并发 update 经共享文件锁不丢字段。
- 读 fail-closed：文件缺失 = 全默认；坏 JSON/坏 schema（含未来 schemaVersion）按内容确定性备份
  （`*.corrupt-<hash>.bak`）后降级全默认，绝不因档案损坏阻断初始化。已撤销用途在旧档案文件里的
  残留键由 zod 解析按未知键 strip。
- §13 迁移顺序不变式：v1 自含条目建卡成功、`migratedToProviderRef: true` 标记落盘成功后才删旧凭据键；
  建卡器缺席或失败时条目保持空路由形态（fail-closed 不出站），用户在 UI 重选供应商即恢复。
- 生效语义归消费方：本模块只广播事实，不主动通知任何消费方刷新。

与其它模块的交集：

- services（node.ts）：`createLocalServices` 接收并注册 `IModelCapabilitiesService`
  （通道 `model-capabilities`；desktop 本地 Host 唯一装配，未注入不注册）。
- shared（contracts/modelCapabilities.ts）：schema/常量所有权的另一半。
- UI：`useModelCapabilities` hook 经通道读快照/写 update。跨窗口写由「get 每次重读盘」兜底，
  onDidChange 仅覆盖本 Host 内变更。
