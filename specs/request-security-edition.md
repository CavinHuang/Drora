# 请求安全版（request-security-edition）：按官方发行版还原（现行基线 4.2.0）

> 裁定一（2026-11-30，分歧台账 88）：「startplan 完全按照 zcode 实现」。
> 裁定二（2026-11-30，分歧台账 92）：「客户端签名这里应该跟随一下官方的实现，因为我们主要也是针对 coding 的用户」。
> 基线（2026-12-10，分歧台账 110）：对齐基线由官方 4.0.0 改为 4.2.0。§1–§8 的还原过程与证据出自官方 4.0.0（原文保留，作为还原当时的记录）；
> 对官方 4.2.0 的逐切片重核、4.0.0→4.2.0 的结构差分与据此补回的增量见 **§9**，现行证据表也在 §9。
> 本规格登记官方「请求安全版」里两条链的还原边界、状态所有者、阈值与验收：**Start Plan 请求校验（阿里云验证码）**（§2–§7）与
> **Coding Plan 客户端签名**（§8）；取代台账 85「按开源树对齐＝纯删除」的结果（`specs/start-plan-captcha-verification.md` 的自研链仍退役，不恢复）。

## 1. 官方形态：接线在开源树里，策略层是桩

官方开源树（a4b444514）把请求安全能力收敛成一组同路径的模块，目录名都叫 `request-security-edition`：

| 位置                | 文件                                                                                                                                    | 开源树内容                                                                                                                    |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| shared              | `policy.ts`、`verification-policy.ts`、`contract.ts`、`contract.example.ts`、`contract.test.ts`、`module.ts`、`index.ts`、`CONTRACT.md` | 策略函数全部恒返回空／假；`requestVerificationReasons = ["model-request"]`；`requestVerificationInteractionAvailable = false` |
| ui                  | `index.ts`、`claim.ts`、`errors.ts`、`messages.ts`、`parity.ts`                                                                         | 宿主组件与桥返回 null／空函数；报错归属恒空；文案只有 3007 一条                                                               |
| desktop main        | `index.ts`                                                                                                                              | 诊断安装空函数、日志装饰原样返回                                                                                              |
| CLI adapters        | `index.ts`、`recovery.ts`                                                                                                               | 传输保护恒等、重试零次                                                                                                        |
| CLI telemetry       | `index.ts`                                                                                                                              | 观测写入空函数                                                                                                                |
| desktop e2e helpers | `index.ts`                                                                                                                              | 夹具桩                                                                                                                        |

`CONTRACT.md` 原文：「发行策略提供请求安全校验能力，调用方通过既有公共入口消费」「发行替换保持契约兼容，具体能力可以不同；模块登记不改变已有运行时接线」。

**消费方全在开源树里**（Host 路由、账号请求认证服务、Coding Plan 订阅 provider、CLI 运行时请求头与重试、UI 报错横幅、营销领取 Plan、遥测对账，共约 45 个文件），它们只 import 这组模块的导出名。发行版（本机 `/Applications/ZCode.app` 4.0.0）在**同一组模块路径**下放的是真实现，所以消费方源码与开源树同文。

台账 85 的表述「官方开源树没有验证码实现」只对了一半：按 `captcha` 关键词全树搜索为零，是因为开源树用 `RequestVerification*` 命名这层端口；接线（Host 路由、配置读取、协议 reason、CLI 重试骨架）一直在。

## 2. 还原边界

### 2.1 本次还原（发行版真实现，逐常量对原版）

| 模块                                                                               | 发行版实现                                                                                                                                                                                                                | 行为                                                                                                                                                                   |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| shared `verification-policy.ts`                                                    | `readRequestVerificationConfig` 等 10 个函数                                                                                                                                                                              | reason 增 `captcha-retry`；`requestVerificationInteractionAvailable = true`；超时文案改为「Captcha verification request timed out. Please send your message again.」   |
| shared `policy.ts`                                                                 | `requestSecuritySensitiveHeaders`、`isRequestSecurityFailure`                                                                                                                                                             | 敏感头名单 `x-client-sig`／`x-client-pow`／`x-aliyun-captcha-verify-param`；安全失败＝签名失败原因或错误码 `VERIFY_APIKEY_EXPIRED`／`VERIFY_SIGNATURE_INVALID`／`3007` |
| CLI adapters `recovery.ts`                                                         | `CaptchaRequestRetry`（开源导出名 `RequestVerificationRetry`）、`isCaptchaRejection`（`isRequestVerificationRejection`）、`createZcodePlanCaptchaEmptyStreamBusinessError`（`createRequestVerificationEmptyStreamError`） | 3007 且 `accountAccess.mode === "start-plan"` 且请求支持 `refreshRuntimeHeadersBeforeAttempt` → 额外重试 1 次，先以 `captcha-retry` 为由                               |
| ui `errors.ts`、`messages.ts`、`parity.ts`、`claim.ts`、`index.ts` ＋ 采集内部模块 | 阿里云验证码采集（无感优先、必要时交互）、运行时请求头桥、报错归属、8 条文案                                                                                                                                              | 见 §3                                                                                                                                                                  |
| desktop main `index.ts`                                                            | `installCaptchaNetworkDiagnostics`、`decorateRequestSecurityLogArgs`、资源分类 `resource(url)`                                                                                                                            | 验证码相关网络请求的开始／完成／失败写 `[captcha-network]` 日志；`[captcha-diagnostics]` 日志参数补 `webContentsId`                                                    |
| shared `client-signing.ts`（台账 92 新增）                                         | `parseClientSigningCredential`、`waitForSigningPromiseOrAbort`、`makeReplayableSigningRequest`、`buildSigningRequestInit`、`sanitizeClientSigningHeaders`、`readClientSigningHandshakeResponse`、`readClientSigningHandshakeReason`、`readRefreshableClientSignatureReason`、`readClientSignatureFailureReason`、`asRecord`；常量与两份 zod schema | 凭证解析、握手响应与网关 401 原因读取、请求重放化与签名头清理，见 §8；`policy.ts` 改从本模块导入 `readClientSignatureFailureReason`（台账 88 曾把这个纯函数内联在 `policy.ts`） |
| CLI adapters `index.ts`＋`client-request-signing-v4.ts`＋`client-request-signing-v4-crypto.ts`＋`request-observation-store.ts`（台账 92） | `createModelRequestSecurityState`、`OfficialRequestSecurity`、`requiresClientRequestSigning`、`ClientRequestSigningV4Manager/Signer/KeyCache/Error`、WebCrypto 原语                                 | Coding Plan 模型请求的客户端签名（握手换私钥、签名头、重握手与 BYPASS、可放开失败不签名照发），见 §8                                                                                                                                  |
| CLI telemetry `index.ts`（台账 92）                                                | `recordRequestObservation`                                                                                                                                                                | 把签名观测写成 model attempt 的属性与事件，见 §8.4                                                                                                                                                                                   |

### 2.2 留桩（无从还原）

| 模块                                                                                            | 发行版实现 | 为什么留桩                                                                       |
| ----------------------------------------------------------------------------------------------- | ---------- | -------------------------------------------------------------------------------- |
| desktop e2e helpers                                                                             | —          | 不在任何发行产物里，无从还原                                                     |
| ui `errors.ts` 的 `REQUEST_VERIFICATION_REJECTED_MESSAGE`、`isRequestVerificationTerminalError` | —          | 开源树里只有 import、没有使用，被发行包 tree-shake，值不可恢复；保留桩值         |

各 `request-security-edition/` 目录的端口导出名与运行时接线不变。

## 3. Start Plan 请求校验链（所有者与事件顺序）

```
CLI 模型请求前
  requestProviderRuntimeHeaders(reason = model-request | captcha-retry)
    │
    ▼ Host（packages/services，开源树原文）
routeProviderRuntimeHeadersRequest
  requiresRequestVerification(accountAccess)?            ← shared verification-policy（本次还原）
    → readRequestVerificationConfig()                      bigmodelCodingPlanSubscriptionProvider.getRequestVerificationConfig
        = readValidatedRequestVerificationConfig(configs)   configs.captcha：enabled / skip_model_request / region / prefix / sceneId
    → 请求上挂 requestVerificationConfig
  accountRequestAuthService 存在 且 requiresRequestVerification(access, config)?
    是 → 事件 providerRuntimeHeaders.request 投递到该工作区的 renderer
    否 → respondAccountRequestAuthWithoutInteraction（不进 renderer）
    │
    ▼ renderer（packages/ui/src/request-security-edition，本次还原）
RequestSecurityWorkspaceBridge：每个工作区页签一条监听（按 workspace key 去重；rpcReady 才挂）
  respondProviderRuntimeHeadersRequest
    accountAccess 缺失 → providerSettingsService.getView() 补 effectiveConfig.access
    仅 access.type === "zhipu-account" && access.mode === "start-plan" 才采集
    config.enabled === false 或 config.skipModelRequest === true → headersApplied:true，头为空
    config 缺失或 region/prefix/sceneId 不全 → headersApplied:false，errorMessage「Captcha verification failed. Please try again.」
    其余 → 全局串行队列（一次只跑一个验证）
      → ensureController：装载阿里云 SDK（10s 排空进行中的初始化）→ initAliyunCaptcha
      → verify：等实例（10s）→ 触发延迟（距脚本装载不足 2s 补齐）→ startTracelessVerification()
                 无感未通过 → 回退按钮点击（交互滑块）；整体 120s 超时
      → respondProviderRuntimeHeaders({ headersApplied:true,
          runtimeProviderHeaders:{ "X-Aliyun-Captcha-Verify-Param", ["X-Aliyun-Captcha-Verify-Region"] } })
    同一 (workspaceKey, sessionId, requestId) 的重复投递合并到同一次应答；取消事件中止采集
    │
    ▼ CLI（apps/drora-cli/packages/adapters，开源树原文＋本次还原的 recovery）
allowRequestVerificationHeaders 只放行两个 X-Aliyun-Captcha-Verify-* 头 → 发请求
  网关 3007／「请完成安全验证」 → isRequestSecurityFailure → CaptchaRequestRetry.claim
    → reason = captcha-retry 再请求一次（extraAttempts = 1，只一次）
  openai-compatible 的 start-plan 响应：空流且请求带过验证码头 → 构造 3007（HTTP 403 / responseStatus 200）

手动领取 Plan（营销触点 claim_zcode_plan）
  prepareRequestVerificationClaim → 同一采集器（source = send_preflight）
  → claimManualPlan 请求头 = requestVerificationClaimHeaders(proof)
  useRequestVerificationPrewarm(横幅可见) → 页面可见时预热控制器（失败只记日志，点击时重试）
```

状态所有者（全部模块级单例，renderer 进程内）：

| 状态                                  | 含义                                                                                              | 生命周期                                                                                                   |
| ------------------------------------- | ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `scriptLoadPromise`／`scriptLoadedAt` | SDK 脚本装载                                                                                      | 进程内一次；失败即清空下次重试                                                                             |
| `controller`                          | SDK 实例控制器（含 `instancePromise`、宿主按钮、诊断）                                            | 配置键（region/prefix/sceneId/mode/language/logo）变化或超过 20 分钟即重置重建                             |
| `initializing`                        | 进行中的 SDK 初始化                                                                               | 最长等 10s（`Captcha initialization timed out. Please restart the app or reload the page and try again.`） |
| `pendingAttempt`                      | 等待 SDK 回调的验证尝试（`allowInteractive`、`awaitingDeferredSdkSuccess`、`handleDeferredFail`） | success/fail/超时/取消时清空                                                                               |
| `attemptInProgress`                   | 单飞标记                                                                                          | `Captcha verification is already in progress.`                                                             |
| 配置缓存                              | `getRequestVerificationConfig()` 结果                                                             | 60s；读失败按 null                                                                                         |
| 验证队列                              | 全局串行                                                                                          | 逐个放行                                                                                                   |
| 请求合并表                            | 运行时请求头请求                                                                                  | key = `workspaceIdentity ?? workspacePath :: sessionId :: requestId`                                       |
| `reporter`                            | ARMS 上报器（`setRequestSecurityReporter`，Root 挂/卸）                                           | 自定义事件 `aliyun_captcha_verification`（group `captcha`）                                                |

SDK 回调分支（`fail` 载荷，按 `verifyCode`）：`success && verifyResult` 或 `T006` ＝终态通过（fail 里带参也认）；`success && !verifyResult && (!code || F015)` ＝待升级（等延迟成功）；`F008` ＝重复提交（重置控制器后拒绝）。

## 4. 常量与阈值（逐项对原版）

| 常量           | 值                                                                                         | 出处                             |
| -------------- | ------------------------------------------------------------------------------------------ | -------------------------------- |
| reason 枚举    | `["model-request", "captcha-retry"]`                                                       | zcode.cjs `cOr`、host chunk `PC` |
| 验证码头白名单 | `X-Aliyun-Captcha-Verify-Param`、`X-Aliyun-Captcha-Verify-Region`（匹配不分大小写）        | zcode.cjs `aOr`、host chunk `aN` |
| 敏感头名单     | `x-client-sig`、`x-client-pow`、`x-aliyun-captcha-verify-param`                            | zcode.cjs `mdt`                  |
| 安全失败码     | `VERIFY_APIKEY_EXPIRED`、`VERIFY_SIGNATURE_INVALID`、`3007`                                | zcode.cjs `hdt`                  |
| 被拒文案判定   | 含「请完成安全验证」或 `/security verification/i`                                          | `isRequestVerificationMessage`   |
| 超时文案       | `Captcha verification request timed out. Please send your message again.`                  | `Hdn`                            |
| 不可用码       | `coding_plan_security_verification_required`                                               | `QEs`                            |
| SDK 脚本       | `https://o.alicdn.com/captcha-frontend/aliyunCaptcha/AliyunCaptcha.js`                     | renderer `Zzt`                   |
| 实例等待       | 10 000 ms                                                                                  | `rV`                             |
| 触发延迟       | 脚本装载后 2 000 ms                                                                        | `Qzt`                            |
| 验证超时       | 120 000 ms                                                                                 | `$zt`                            |
| 控制器新鲜期   | 1 200 000 ms（20 分钟）                                                                    | `bBt` 内 `12e5`                  |
| 配置缓存       | 60 000 ms                                                                                  | `qBt`                            |
| 诊断事件上限   | 每次尝试 32 条（`attempt.end` 不计）                                                       | `Xzt`                            |
| DOM            | `zcode-aliyun-captcha-container` / `-element` / `-button`（改名规则 8 → `drora-…`）        | `uBt`/`sV`/`cV`                  |
| 语言映射       | locale `zh-CN`→`cn`；其它非 `system`→`en`；`system` 看 `navigator.language` 是否 `zh` 开头 | `XBt`                            |
| main 网络诊断  | URL 模式 `https://*.alicdn.com/*`、`https://*.aliyuncs.com/*`；起始表上限 128、5 分钟过期  | main `Su`/`Cu`                   |

## 5. 证据（官方 4.0.0 发行包，字符偏移按 UTF-8 解码计；还原当时的记录，现行基线 4.2.0 的证据见 §9.1）

| 文件                                                     | sha256           | 锚点                                                                                                                                                                                                                                                                                                                                                                   |
| -------------------------------------------------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Resources/glm/zcode.cjs`（15 849 173）                  | `0de95ddd…afe19` | 签名失败原因 `pdt` @1129648；`isRequestSecurityFailure` @1130697；敏感头 `mdt` @1130843；`readRequestVerificationConfig` @820386、初始化 `cOr` @821898；`isCaptchaRejection` @4249420；`CaptchaRequestRetry` 紧随；空流 3007 `hEn` @4250333；`recordRequestObservation` @14078920；`createModelRequestSecurityState` @3929563；`requiresClientRequestSigning` @3929664 |
| `app.asar!/out/host/chunk-GGRJLJH3.js`                   | `00400565…a179`  | 策略层同文：reason `PC` @637263 至 `isRequestVerificationMessage` @638572                                                                                                                                                                                                                                                                                              |
| `app.asar!/out/main/index.js`                            | `b8a0a139…0d63`  | URL 模式 `Su` @133741；`resource` @134231；`installCaptchaNetworkDiagnostics`、`decorateRequestSecurityLogArgs` @135861                                                                                                                                                                                                                                                |
| `app.asar!/out/renderer/assets/styles-D2WmIVpU.js`       | `409394dc…df81`  | 报错归属 @1347955–1348900；采集模块 @2787035–2813245；工作区桥 @6314064–6315389；对账断言 `Llr` @7024476；Root 挂载 @7036286                                                                                                                                                                                                                                           |
| `app.asar!/out/renderer/assets/IntlProvider-CWWc_lf7.js` | `006a92a3…8815`  | 文案 en-US @761、zh-CN @399542                                                                                                                                                                                                                                                                                                                                         |

renderer 产物不保留函数名（Vite 产物无 `keepNames`），局部名不可恢复；本仓的函数名、文件划分为还原时自拟，**常量、字段集、文案、阈值、分支与日志字符串逐项对原版**，由 node 单测保留集里的三份还原校验在本机对原版切片做常量集核对（`packages/ui/test/requestSecurityEditionRestoration.node-test.mjs`、`packages/shared/test/requestSecurityEditionShared.node-test.mjs`、`packages/shared/test/requestSecurityClientSigning.node-test.mjs`；缺发行包即跳过，计入覆盖缺口）。CLI 与 host 产物带 `keepNames`，函数名取原版。

## 6. 改名规则的适用

还原件先按官方原文落稿，再过一遍 `scripts/upstream/transform-upstream-tree.mjs` 的 `transformContent`（规则唯一权威 `specs/drora-rename.md`）：消息 id `zcode.error.*` → `drora.error.*`、DOM id 与 storage key 的 `zcode-` → `drora-`、`@zcode/` → `@drora/`、品牌词 `ZCode` → `Drora`。外部契约原样：`X-Aliyun-Captcha-Verify-*`、SDK URL、`*.alicdn.com`／`*.aliyuncs.com`、`window.initAliyunCaptcha`／`AliyunCaptchaConfig`、`initAliyunCaptcha` 选项名（`SceneId`、`prefix`、`captchaLogoImg`…）。

## 7. 验收场景

1. shared 契约测试（官方 `contract.test.ts` 原文）在真实现上通过：`start-plan` 且未明确关闭／跳过 → 需要交互；其它模式 → 不需要。
2. `readValidatedRequestVerificationConfig`：`captcha` 非对象、`enabled`／`skip_model_request` 非 boolean、未关闭且 region/prefix/sceneId 任一非非空字符串 → 抛「Request verification configuration is invalid」；`skip_model_request` 映射为 `skipModelRequest`。
3. 头函数：`requestVerificationClaimHeaders` 只在有 `captchaRegion` 时带 Region 头；`allowRequestVerificationHeaders` 不分大小写放行并 trim；`withoutRequestVerificationHeaders` 剔除两类头。
4. CLI 重试：`start-plan` ＋ 3007 ＋ 可刷新 → `claim` 恰一次；已用、已取消、非 start-plan、非 3007、`blocked` → 不重试；`takeReason` 先 `captcha-retry` 后回到 `model-request`。
5. UI 纯函数：SDK fail 载荷分支（终态通过／待升级／重复提交／带参）、错误归类、配置可用性、语言映射、报错归属。
6. main：资源分类真值表（device_api／init_api／sdk_log／image／sdk_script／dynamic_js／dynamic_css／device_script／不匹配）。
7. 真机冒烟（本机 macOS，2026-11-30 实跑）：用仓库自带的 Electron 44 起一个真实渲染进程（`file://` 页面，与官方桌面端的装载方式同源），装入还原的 `aliyunCaptchaSdk`，取官方公开配置的 region/prefix/sceneId。预热与验证各跑通一遍：SDK 脚本装载（约 0.5 秒）→ `initAliyunCaptcha` → `getInstance`（实例带 `show` 与 `startTracelessVerification`）→ `startTracelessVerification()`；阿里云的设备指纹、初始化、verify 接口全部返回 200。服务端对这个自动化环境（没有真实用户会话）的无感判定回 `fail {verifyCode:"F001", verifyResult:false}`（疑似机器请求），模块按原版分支结束：只许无感时抛 `CaptchaInteractiveRequiredError`，随后一次无回调、45 秒超时；窗口可见与否结论相同；进程干净退出。**没有拿到通过的 `captchaVerifyParam`**。

未跑（如实登记）：真实用户会话下的无感验证通过（`T006`）并拿到参数；交互滑块的人工操作；真实 Start Plan 账号在网关拦截下的端到端请求（当前官方配置 `skip_model_request: true`，模型请求侧的链路被配置关闭）；Windows／Linux。

## 8. 客户端签名半边（Coding Plan；台账 92）

Start Plan 那条链还原后，CLI adapters 的 `createModelRequestSecurityState` 与 CLI telemetry 的 `recordRequestObservation` 仍是开源树的桩：模型请求不带客户端签名。官方发行版对 Coding Plan 的模型请求带签名（握手换一把 Ed25519 私钥，每个请求签名并附工作量证明）。用户裁定跟随官方实现——本仓的用户主要用 Coding Plan。

### 8.1 适用范围（`requiresClientRequestSigning`，zcode.cjs @3929664）

按 provider 的 `access` 与 `baseURL` 判定，命中即给模型请求的 transport 套上签名 fetch：

| 条件                                                                                               | 是否签名                                                 |
| -------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| `access.type === "zhipu-account"` 且 `mode` 为 `start-plan`／`off-peak`／`highspeed`              | 否（按访问模式跳过，记一条观测；每个 provider 打一条日志） |
| `access.type === "zhipu-coding-plan-api-key"`                                                     | 是                                                       |
| `access.type === "zhipu-account"` 且 `mode` 为 `individual-coding-plan`／`team-coding-plan`        | 是                                                       |
| `baseURL` 主机名落在官方 provider 族根域（`z.ai`、`bigmodel.cn`）下                                 | 是                                                       |
| `baseURL` 主机名是 `api.chatglm.site` 或 `zcode.chatglm.site`                                     | 是                                                       |
| 其它（第三方 baseURL）                                                                             | 否，transport 原样                                        |

需要签名但 `baseURL` 为空时不套签名 fetch。

### 8.2 状态所有者（进程级单例：`model-factory.ts` 的 `processRequestSecurityState`）

| 状态                                                     | 所有者                                               | 生命周期                                                                        |
| -------------------------------------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------- |
| 签名密钥缓存（API Key → 握手源 → 密钥状态）              | `ClientRequestSigningV4KeyCache`                     | 进程内常驻，所有模型执行共享                                                    |
| 签名器作用域（每个 providerId 一个）                     | `ClientRequestSigningV4Manager.scopes`               | API Key、baseURL、客户端版本、transport 任一变化即重建；`dispose` 后拒绝新请求 |
| Ed25519 私钥                                             | `Signer.keyState.privateKey`                         | 握手成功后缓存；网关判签名无效即作废并重握手                                    |
| 握手 in-flight Promise                                   | `keyState.handshakePromise`                          | 同一密钥状态的并发请求合并到同一次握手，完成即清                                |
| BYPASS 标记                                              | `Signer.bypassSigning`                               | 重握手后仍被拒即置位，本签名器内后续请求一律不签名                              |
| 签名观测队列（每个请求 id 一组，最多保留 64 个请求 id）   | `OfficialRequestSecurity.clientSigningObservations` | runner 在请求结束时 `take(requestId)` 取走并投递 telemetry                      |

### 8.3 事件顺序

```
模型请求（runner）→ requestSecurity.protectTransport({ providerId, providerConfig, transport })
  requiresClientRequestSigning(providerConfig)?
    否，且 baseURL 在官方根域下 → 记 unsigned_sent/access_mode → 原 transport
    否（第三方 baseURL）             → 原 transport
    是 → signingManager.createFetch({ apiKey, baseURL,
                                       clientVersion = headers["X-ZCode-App-Version"] ?? ZCODE_VERSION, providerId })
  签名 fetch(request)
    1 makeReplayableSigningRequest：body 读成字节；剥掉调用方带来的签名头
      （X-Client-Ts/Version/Sig/Nonce/Pow、X-App-Id、X-Client-Sign-Verified）
    2 请求源 ≠ 握手源              → unsigned_sent/origin_mismatch
    3 已 BYPASS                     → unsigned_sent/bypass
    4 取私钥（没有就握手，见下）；握手失败且可放开 → unsigned_sent/handshake_failed；否则抛错，请求失败
    5 sendSigned（第 1 次）：工作量证明 → Ed25519 签名 → 置 7 个头 → signed_sent
    6 响应 401 且原因是 VERIFY_SIGNATURE_INVALID／VERIFY_APIKEY_EXPIRED
                                     → verify_rejected → 作废私钥、重握手、sendSigned（第 2 次）
    7 仍被拒                        → verify_rejected(signedAttempt 2) → 作废私钥、置 BYPASS、bypass_entered
                                     → unsigned_sent/verify_refresh_exhausted
    异常：签名错误且请求未取消      → request_failed_closed 后原样抛出
  protectTransport 收尾（官方 4.2.0 起，§9.3）：签名 fetch 抛出的错误带 reason invalid_credential（凭据形态不合法）
                                     → 换成本地 provider 配置错误再抛（code provider_not_configured，runtime 归因）；
                                     其它错误原样抛出。不签名的两条分支不经过这层包装
  请求结束：runner-status take(requestId) → model_request_observation → telemetry recordRequestObservation

握手（performHandshake，10 s 超时）
  POST {baseURL 的源}/api/paas/c1f3a7e2/v2/client
    body { apiKey | accessToken: 凭证, nonce, sig, ts }，头 Authorization: 凭证
    sig = base64(HMAC-SHA256(key, "get_sign_key\n{apiKeyId}\n{ts}\n{nonce}"))
          key = HKDF-SHA256(凭证 secret, salt "WD_CLIENT_SIGN_KDF_SALT", info "getSignKey_hmac", 256 位)
  响应 code 200 → data.privateCipher = base64(iv 12 字节 ‖ AES-256-GCM 密文与 128 位 tag)
          key = HKDF-SHA256(secret, salt 同上, info "ed25519_priv", 256 位)，additionalData = apiKeyId
          明文是 base64 的 PKCS#8 Ed25519 私钥
  其它情况（HTTP 非 200、JSON 无效、code 500、其它 code 且 msg 形如 HANDSHAKE_*、缺 privateCipher、私钥解不开）
          全部可放开 → 本次请求不签名照发
签名串   base64(Ed25519("{apiKeyId}\n{ts}\n{clientVersion}\n{sessionId}\n{nonce}"))，nonce 是 16 字节随机数的十六进制
工作量证明 n = hex(SHA-256("{apiKeyId}\n{appId}\n{sessionId}\n{ts}")).slice(0, 32)，nonce = randomHex(12) + 8 位十六进制计数，
         取第一个让 SHA-256("{n}\n{nonce}") 的前 8 比特为 0 的计数
```

### 8.4 常量（逐项对原版）

| 常量           | 值                                                                                                           | 出处                  |
| -------------- | ------------------------------------------------------------------------------------------------------------ | --------------------- |
| 握手路径       | `/api/paas/c1f3a7e2/v2/client`                                                                               | `Fpa` @3920497        |
| 握手动作串     | `get_sign_key`                                                                                               | `Lpa`                 |
| 应用标识       | `X-App-Id: zcode`（服务端注册值，PoW 也参与）                                                                | `f0o`                 |
| 握手超时       | 10 000 ms                                                                                                    | `jpa`                 |
| 随机数长度     | 16 字节（握手 nonce 与请求 nonce）                                                                           | `m0o`                 |
| 工作量证明难度 | 8 比特                                                                                                       | `Bpa`                 |
| KDF            | HKDF-SHA256，salt `WD_CLIENT_SIGN_KDF_SALT`，info `getSignKey_hmac`／`ed25519_priv`，256 位                  | `p0o` @3919550        |
| 额外签名主机   | `api.chatglm.site`、`zcode.chatglm.site`                                                                     | `$pa` @3930215        |
| 清理的签名头   | `X-Client-Ts`、`X-Client-Version`、`X-Client-Sig`、`X-Client-Nonce`、`X-Client-Pow`、`X-App-Id`、`X-Client-Sign-Verified` | `S4s`                 |
| 握手原因形态   | `/^HANDSHAKE_[A-Z_]+$/`                                                                                      | `dBr`                 |
| 置入的签名头   | `X-Client-Ts`、`X-Client-Version`、`X-Client-Sig`、`X-Session-Id`、`X-Client-Nonce`、`X-App-Id`、`X-Client-Pow` | `sendSigned`          |
| 会话头         | `X-Session-Id`，缺失属配置错误（请求失败，不放开）                                                           | `sendSigned`          |
| 凭据不合法原因 | `invalid_credential`：挂在「凭据形态不合法」那条 `invalid-config` 签名错误的 `reason` 上（官方 4.2.0 新增，§9.3）   | `oAn` @4122523（4.2.0） |
| 缺 API Key 文案 | `Model provider is missing an API key, or the API key format is invalid. Check the API key in provider settings.`（官方 4.2.0 新增，§9.3） | `$ka` @4132453（4.2.0） |
| 观测上限       | 最多 64 个请求 id                                                                                            | `P_t` @3929170        |
| 遥测属性       | `drora.model_attempt.client_signing`（signed／unsigned／failed）、`…_unsigned_reason`、`…_error_kind`        | `wmi` @14078920       |
| 遥测事件       | `client_signing_handshake_failed`（business_code／error_kind／http_status／reason）、`client_signing_verify_rejected`（reason／signed_attempt）、`client_signing_bypass_entered` | `wmi` |

遥测属性前缀随改名规则 8（原版 `zcode.model_attempt.*`，与本仓其余 `drora.model_attempt.*` 属性同一处理）；`X-App-Id` 的值、握手路径、主机名是外部契约，原样。

### 8.5 证据（官方 4.0.0 发行包 `Resources/glm/zcode.cjs`，sha256 `0de95ddd…afe19`；还原当时的记录，现行基线见 §9.1）

| 锚点                                                                                     | 偏移                                     |
| ---------------------------------------------------------------------------------------- | ---------------------------------------- |
| 凭证解析与辅助函数 `parseClientSigningCredential` … `asRecord`（名注解块）               | @1127529（名注解块 @1130318）            |
| 加密原语 `createHandshakeSignature` … `base64ToBytes` 与 KDF 常量                        | @3917212–3919550                         |
| `ClientRequestSigningV4Error`／`KeyCache`／`Manager`／`Signer` 与常量                    | @3920497–3928951                         |
| `readRequestObservationId`、`RequestObservationStore`                                    | @3928976、@3929170                       |
| `createModelRequestSecurityState`、`requiresClientRequestSigning`、`readHeader`、`OfficialRequestSecurity` | @3929563、@3929664、@3930030、@3930311 |
| `recordRequestObservation`                                                               | @14078920                                |
| bootstrap 的进程级单例（`createModelAdapter`）                                            | @14594795                                |

函数名取原版名注解。文件划分是还原时自拟的，按懒加载包装推断出的原版模块边界：加密原语、签名器、观测存储、入口各一个模块；凭证与辅助函数在 shared（与 `ProjectAccessTokenClient` 相邻，`policy.ts` 依赖它）。

### 8.6 验收

8. `parseClientSigningCredential`：`id.secret` → `handshakeField: "apiKey"`；三段式 JWT 且头部 `alg HS256`／`typ JWT`／`sign_type SIGN`、载荷 `token_use project_access`、`api_key` 非空 → `handshakeField: "accessToken"`，`apiKeyId` 取 `api_key`；其它 → undefined。
9. `requiresClientRequestSigning` 真值表同 §8.1。
10. 签名请求（本地桩 transport）：握手请求的路径、body 字段与 `sig`（测试侧独立算 HMAC）相等；业务请求带 7 个签名头，调用方预置的签名头被剥掉，`X-Client-Sig` 能用对应公钥验过，`X-Client-Pow` 满足 8 比特难度。
11. 放开路径：握手 HTTP 500／网络错误／超时、业务 code 非 200、缺 `privateCipher`、私钥解不开 → 不签名照发并记 `handshake_failed`；源不一致、已 BYPASS、访问模式跳过同理。
12. 重握手与 BYPASS：第 1 次 401 `VERIFY_SIGNATURE_INVALID` → 重新握手 → 第 2 次仍 401 → 置 BYPASS，之后的请求不签名也不再握手；401 的其它原因不触发。
13. `take(requestId)` 取走观测并清空；`recordRequestObservation` 写出的属性与事件同 §8.4。
14. 还原校验（node 单测保留集自动发现）：发行包对应切片里的每个字符串、数字、正则字面量都在本仓源码里；切片里的函数名注解集合与本仓导出名集合相同。
15. 凭据形态不合法（官方 4.2.0 起，§9.3）：既不是 `id.secret` 也不是项目访问令牌的 API Key → 签名器抛 `invalid-config` 签名错误，`reason` 为 `invalid_credential`；经 `protectTransport` 后调用方拿到的是 `AiSdkModelAdapterError`：code `provider_not_configured`、文案同 §8.4「缺 API Key 文案」、`cause` 是那条签名错误、context 为 `{ providerId, reason: provider_not_configured, retryable: false, source: "runtime" }`，`isLocalProviderConfigurationError` 为真；不发握手与业务请求，观测照常记 `request_failed_closed`。
16. 同一层包装不改动其它失败：缺 `X-Session-Id`、非 HTTPS 的 `invalid-config` 签名错误（不带 `reason`）与 transport 自身的错误原样抛出；不签名的两条分支（第三方 baseURL、按访问模式跳过）返回的 fetch 与 4.0.0 相同。

未跑（如实登记）：真实 Coding Plan 账号的端到端（握手与网关验签）——签名链的行为只在本地桩上验证；Windows／Linux。

## 9. 对官方 4.2.0 的重核与增量（分歧台账 110）

基线改向 4.2.0 后，三份还原校验的参照物、切片锚点与条目哈希全部换到官方 4.2.0；只换哈希不够——4.2.0 的 CLI 包里压掉的标识符全变了，锚点要重新定位，字面量要重新逐段核，还要回答「官方 4.0.0→4.2.0 这几个模块改了什么」。方法与结论如下，一次性勘察脚本与输出留档在 `out/cua-repin-420/request-security/`（`out/` 不入库）。

### 9.1 参照物与切片锚点

| 文件 | sha256 | 切片锚点（字符偏移按 UTF-8 解码计） |
| ---- | ------ | ---------------------------------- |
| `Resources/glm/zcode.cjs`（16 107 431 B） | `cef22d5b…57c9b` | 按 `__name` 注解名定位（注解名保留原函数名，压掉的标识符每版都变）：`parseClientSigningCredential` 定义头 @1144483 → `asRecord` @1147631；`createHandshakeSignature` @4119198 → `readHeader` @4134621；`recordRequestObservation` @14316450–14317627；`readRequestVerificationConfig` @825339 → `requestVerificationDiagnostics` @827430；`isRequestSecurityFailure` @1147651–1147865；原因常量 @1146901、`readClientSignatureFailureReason` @1146602 → `asRecord`；`isCaptchaRejection` @4454371 → `createZcodePlanCaptchaEmptyStreamBusinessError` @4455571 |
| `app.asar`（387 979 866 B） | `0768f37c…6dd1b` | 整件钉值 |
| `app.asar!/out/renderer/assets/styles-Cwfo78n0.js`（7 322 185 B） | `10dceaee…ea1d` | 稳定文本形态（压掉的标识符写成 `\w+`）：验证码采集模块 @2859159–2885368；报错归属 @1341286–1342130；工作区桥 @6411968–6413252；对账断言 @7131598–7131844 |
| `app.asar!/out/renderer/assets/IntlProvider-Dl_W2UzI.js`（6 457 235 B） | `0059be18…6ebf` | 文案 en-US @764–1573、zh-CN @409112–409420（文本锚点，与 4.0.0 相同） |
| `app.asar!/out/main/index.js`（1 054 345 B） | `7cf487f1…7151` | URL 模式 @134398 → `[captcha-diagnostics]` 装饰 @136518 |
| `app.asar!/out/host/chunk-LKOZGWCO.js`（928 990 B） | `bc5d1076…ff01` | 策略层同文：`coding_plan_security_verification_required` @640378、`readRequestVerificationConfig` @640570、`isRequestVerificationMessage` @641757（只作证据，不在三份还原校验的切片里） |

参照的唯一出处是 `packages/zcode-cua/tools/official-reference.mjs` 的登记表 `OFFICIAL_REFERENCE`：上表的整件哈希、查找顺序（显式指定 → 环境键 → 持久参照目录 `~/zcode-ref/` → 随包位置）与「指定了却对不上」「不在本机」的判定都从登记表取，请求安全版的工具与测试不另抄字面量——`zcode.cjs` 是登记项 `macCliBundle`，`app.asar` 是 `macAppAsar`，表里三个 `app.asar!/…` 条目的路径与条目哈希登记在 `macAppAsar.entries`（`styles`／`intl`／`main`；整件钉住之后条目字节就是确定的，条目钉是第二道锁）。显式指定的路径给了空串、`null` 或非字符串直接报错、不回落到后面的位置（只有没传才算未指定）；环境键设成空串按「没设」处理。本机放着别的版本时登记表判为不可用（校验失败），不静默换件。

锚点规则（`packages/shared/test/requestSecurityEditionLiterals.mjs`）：切片起点在整件里必须恰好命中一次（命中零次或多次直接失败，不取第一个），终点取起点之后第一个命中；CLI 包的注解切片从带注解函数的定义头起、到其后的目标注解止，模块收尾的 `});` 与惰性初始化语句不带字面量、不在切片里。锚点本身不合法同样直接失败：空串锚点，以及能匹配空串的正则锚点（`^`、`$`、`(?=…)`、`(?:)`、`\b`，连同对空串不命中、命中时不吃字符的 `^(?=x)` 一类），起点与终点都拒绝——零宽命中切出来是空串，空切片没有字面量可比，下游算出的缺口是 0，看起来就像通过。

### 9.2 重核结果

锚点机制先在 4.0.0 包上验过等价：用新锚点切 4.0.0，与旧字符串锚点的切片逐字符相同（只差上述收尾的 `});`、`;iAs=!0});var Zdn=V(()=>{cOr()});` 一类不带字面量的尾巴，以及验证码模块终点多带的 37 个不含字面量的字符）。4.0.0 的参照取自已钉版的 Windows x64 安装包（`ZCode-4.0.0-win-x64.exe` 里的 `resources/glm/zcode.cjs` 与 `resources/app.asar`）：`zcode.cjs` sha256 `0de95ddd…afe19`，与 §8.5 还原时的出处是同一份；`app.asar` 里的 renderer、intl、main 三个条目与 §5 登记 mac 4.0.0 的三个哈希逐字节相同。

| 切片 | 4.2.0 字面量缺口 | 4.0.0 → 4.2.0 结构差分（标识符归一后逐 token 比） |
| ---- | ---------------- | ------------------------------------------------ |
| shared `client-signing.ts` 辅助函数（10 个导出名） | 0 | 相同 |
| CLI telemetry `recordRequestObservation` | 0 | 相同 |
| shared `verification-policy.ts`（9 个导出函数） | 0 | 相同 |
| shared `policy.ts` ＋ 签名失败原因读取 | 0 | 相同 |
| CLI `recovery.ts` | 0 | 相同 |
| renderer 验证码采集模块、报错归属、工作区桥、对账断言 | 0 | 相同（只有压掉的局部名不同） |
| 文案 en-US、zh-CN；desktop main | 0 | 相同 |
| CLI 签名入口与签名器（`index.ts`、`client-request-signing-v4*.ts`、`request-observation-store.ts`） | **2**（还原前）：`invalid_credential`、缺 API Key 文案；注解名多 `toMissingApiKeyError` | **有变化**，全部落在 §9.3 的三处 |

### 9.3 官方 4.0.0 → 4.2.0 的变化（据此补回的增量）

证据＝官方 4.2.0 `Resources/glm/zcode.cjs`（sha256 `cef22d5b7c8fd5dcc068a6638fe1c588b07c65a1e84b75565d5b221569357c9b`），偏移给字节偏移，括号里是按 UTF-8 解码的字符偏移。

1. 签名器模块新增常量 `invalid_credential`，位置在难度常量 `8` 之后、错误类之前——字节 @4122581（字符 @4122517；`oAn="invalid_credential"` 自身在 @4122587／字符 @4122523）：
   `jka=8,oAn="invalid_credential",XY=class extends Error{`
   还原到 `client-request-signing-v4.ts` 的 `INVALID_CREDENTIAL_REASON`（原版名被压掉，名字自拟）。
2. `resolveCredential` 在凭据形态不合法时抛的签名错误多带 `reason`——throw 起点字节 @4130782（字符 @4130718）：
   `throw Lx("invalid-config","Client signing requires an API Key or Project Access Token.",{reason:oAn});`
   签名器模块里另外三条 `invalid-config` 都不带 `reason`（偏移同为 throw 起点：baseURL 不合法 @4122061、非 HTTPS @4122194、缺 `X-Session-Id` @4126909；`invalid-config` 字面量自身各在 throw 起点之后 10 字节）；4.0.0 时这四条都不带（同一模块的对应位置 @3920069、@3920202、@3924893、@3928767）。
3. 入口模块新增文案常量与一个模块内函数，`protectTransport` 改写——
   文案，字节 @4132517（字符 @4132453，`$ka=` 的起点；字符串字面量自身 @4132521／字符 @4132457）：`$ka="Model provider is missing an API key, or the API key format is invalid. Check the API key in provider settings."`
   函数，字节 @4131756–4131896（141 字节；字符 @4131692–4131832）：
   `function qka(e,t){if(!(!(e instanceof XY)||e.reason!==oAn))return new G0(Zi.ProviderNotConfigured,$ka,{cause:e,context:ggo({providerId:t})})}`
   注解，字节 @4134617（字符 @4134553）：`r(qka,"toMissingApiKeyError")`
   `protectTransport`，字节 @4133007–4133395（字符 @4132943–4133331）：
   `protectTransport({providerId:t,providerConfig:n,transport:o}){if(!Wka(n))return Npt(n.baseURL)!==null?this.createAccessModeUnsignedFetch(t,o):o;if(!n.baseURL)return o;let i=this.signingManager.createFetch({apiKey:n.apiKey??"",baseURL:n.baseURL,clientVersion:Vka(n.headers,"X-ZCode-App-Version")??Ix,providerId:t},o);return async(a,c)=>{try{return await i(a,c)}catch(u){throw qka(u,t)??u}}}`
   被替换的 4.0.0 实现（`zcode.cjs` sha256 `0de95ddd…afe19`，字节 @3930706–3931000，295 字节；字符 @3930642–3930936）：
   `protectTransport({providerId:t,providerConfig:n,transport:o}){return qpa(n)?n.baseURL?this.signingManager.createFetch({apiKey:n.apiKey??"",baseURL:n.baseURL,clientVersion:Wpa(n.headers,"X-ZCode-App-Version")??hx,providerId:t},o):o:Yut(n.baseURL)!==null?this.createAccessModeUnsignedFetch(t,o):o}`
   判定树没变（不签名 → 是否官方根域 → 原样；签名 → 无 baseURL 原样 → 套签名 fetch），变的是签名 fetch 外面包了一层：抛出的错误若是带 `reason invalid_credential` 的签名错误，换成 `AiSdkModelAdapterError`（`ModelErrorCode.ProviderNotConfigured`、上面的文案、`cause` 为原错误、context 为 `createLocalProviderConfigurationErrorContext({ providerId })`，都在开源树 `apps/drora-cli/packages/adapters/src/model/errors.ts` 与 `@drora/contracts`），否则原样抛出。`qka` 在整件里只出现三次（定义、注解、`protectTransport` 里一次调用），与 `readHeader` 一样是模块内函数、不导出。

还原落位：`client-request-signing-v4.ts` 的常量与 `resolveCredential`；`index.ts` 的 `MISSING_API_KEY_MESSAGE`、`toMissingApiKeyError` 与 `protectTransport`。开源树（上游 v4.2.0）在这条目录下仍只有 `index.ts` 与 `recovery.ts` 的端口桩，签名器三个文件在开源树里没有，所以这三处只能从发行包还原。

### 9.4 验收

17. 三份还原校验对官方 4.2.0 全部通过（字面量缺口 0，注解名集合与导出名集合相同）；本机没有官方包时跳过并计入覆盖缺口。
18. §8.6 的 15、16 两条（`request-security-edition-signing.test.ts`）。
19. 切片工具自身的回归（`requestSecurityEditionShared.node-test.mjs`，不依赖发行包）：锚点零次、多次、空串、零宽在起点与终点各判失败，报错信息点名是哪一侧、哪种情形；正常用法（字符串锚点、带 `i`/`u` 标志的正则锚点、终点取起点之后第一个命中）与非空的注解切片照常可用。
20. 登记表是全仓唯一出处的回归（`packages/zcode-cua/test/official-reference.node-test.mjs`）：登记项共八项（含 `macCliBundle`），每项带 64 位十六进制的整件哈希；`macAppAsar.entries` 恰有 `styles`／`intl`／`main` 三个条目，路径指向 `out/` 下的 js；仓内没有第二份对照的 `macAppAsar`、`macServerJs`、`macCliBundle` 与这三个条目在这份测试里各有一个字面量钉值；显式指定的参照给了空串、空白串、`null` 或非字符串时抛错且不回落。请求安全版与 CUA 的各份测试只引用登记值。
