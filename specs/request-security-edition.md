# 请求安全版（request-security-edition）：按官方 4.0.0 发行版还原

> 裁定（2026-11-30，分歧台账 88）：「startplan 完全按照 zcode 实现」。
> 本规格登记官方「请求安全版」里 **Start Plan 请求校验（阿里云验证码）** 这条链的还原边界、状态所有者、阈值与验收；
> 取代台账 85「按开源树对齐＝纯删除」的结果（`specs/start-plan-captcha-verification.md` 的自研链仍退役，不恢复）。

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

### 2.2 留桩（有意分歧，待另行裁定）

| 模块                                                                                            | 发行版实现                                                                                                                                                                                | 为什么本次不动                                                                                                                                                                                                                                                                                      |
| ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CLI adapters `index.ts`（`createModelRequestSecurityState`）                                    | `OfficialRequestSecurity`：客户端签名管理器 `ClientRequestSigningV4Manager/Signer/KeyCache`（握手换 `privateCipher`、`X-Client-Ts/Version/Sig/Nonce/Pow`、`X-App-Id`、BYPASS、fail-open） | 官方 `requiresClientRequestSigning` 对 `zhipu-account` 的 `start-plan`／`off-peak`／`highspeed` **明确返回 false**——签名不作用于 Start Plan。对 Start Plan 请求，发行版只多一条「按访问模式跳过签名」的日志与一次观测记录，不改任何请求头。这是 Coding Plan 直连的能力，不在「startplan」裁定范围内 |
| CLI telemetry `index.ts`（`recordRequestObservation`）                                          | 把签名观测写成 `zcode.model_attempt.client_signing*` 遥测属性                                                                                                                             | 同上，属签名半边                                                                                                                                                                                                                                                                                    |
| desktop e2e helpers                                                                             | —                                                                                                                                                                                         | 不在任何发行产物里，无从还原                                                                                                                                                                                                                                                                        |
| ui `errors.ts` 的 `REQUEST_VERIFICATION_REJECTED_MESSAGE`、`isRequestVerificationTerminalError` | —                                                                                                                                                                                         | 开源树里只有 import、没有使用，被发行包 tree-shake，值不可恢复；保留桩值                                                                                                                                                                                                                            |

若日后裁定还原签名半边，入口仍在 `apps/drora-cli/packages/adapters/src/model/request-security-edition/index.ts` 与 `apps/drora-cli/packages/telemetry/src/request-security-edition/index.ts`，接线不变。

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

## 5. 证据（官方 4.0.0 发行包，字符偏移按 UTF-8 解码计）

| 文件                                                     | sha256           | 锚点                                                                                                                                                                                                                                                                                                                                                                   |
| -------------------------------------------------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Resources/glm/zcode.cjs`（15 849 173）                  | `0de95ddd…afe19` | 签名失败原因 `pdt` @1129648；`isRequestSecurityFailure` @1130697；敏感头 `mdt` @1130843；`readRequestVerificationConfig` @820386、初始化 `cOr` @821898；`isCaptchaRejection` @4249420；`CaptchaRequestRetry` 紧随；空流 3007 `hEn` @4250333；`recordRequestObservation` @14078920；`createModelRequestSecurityState` @3929563；`requiresClientRequestSigning` @3929664 |
| `app.asar!/out/host/chunk-GGRJLJH3.js`                   | `00400565…a179`  | 策略层同文：reason `PC` @637263 至 `isRequestVerificationMessage` @638572                                                                                                                                                                                                                                                                                              |
| `app.asar!/out/main/index.js`                            | `b8a0a139…0d63`  | URL 模式 `Su` @133741；`resource` @134231；`installCaptchaNetworkDiagnostics`、`decorateRequestSecurityLogArgs` @135861                                                                                                                                                                                                                                                |
| `app.asar!/out/renderer/assets/styles-D2WmIVpU.js`       | `409394dc…df81`  | 报错归属 @1347955–1348900；采集模块 @2787035–2813245；工作区桥 @6314064–6315389；对账断言 `Llr` @7024476；Root 挂载 @7036286                                                                                                                                                                                                                                           |
| `app.asar!/out/renderer/assets/IntlProvider-CWWc_lf7.js` | `006a92a3…8815`  | 文案 en-US @761、zh-CN @399542                                                                                                                                                                                                                                                                                                                                         |

renderer 产物不保留函数名（Vite 产物无 `keepNames`），局部名不可恢复；本仓的函数名、文件划分为还原时自拟，**常量、字段集、文案、阈值、分支与日志字符串逐项对原版**，由 `packages/ui/test/requestSecurityEditionRestoration.test.ts` 在本机对原版切片做常量集核对（缺发行包即跳过）。CLI 与 host 产物带 `keepNames`，函数名取原版。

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
