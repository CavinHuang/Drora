# Drora 全量重命名 Spec（ZCode → Drora）

用户决策：全量重命名（品牌层 + CLI 命令名 + 包名 + 环境变量 + 数据目录 + 市场 id）。
2026-11-29 起收窄：环境变量键、外部契约键保持官方，见「对齐收窄」一节；数据目录同日按用户裁定全部回到 `.drora`（用户数据目录与项目内目录同名，台账 79）。本文件其余各节中与之冲突的表述以该节为准。
本 spec 是映射规则、豁免清单与验收口径的唯一权威。

## 替换规则（有序，全部文本文件）

| 序  | 规则                                                                                                                                                                                                        | 说明                                                                                                                                                                  |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0   | 占位保护 `cdn-zcode.z.ai`、`/zcode/official-plugin/`、`https://zcode.z.ai`、`zcode://oauth/callback`、bigmodel `appId: "zcode"` 与 URL 查询形态 `appId=zcode`（见 divergence-ledger 台账 6）及下列官方资源 | 外部 CDN 主机/路径与后端 API 端点是 z.ai 基础设施，改名即失效；OAuth 中转页白名单只认 `zcode://oauth/callback`，appId 是服务端注册值（对象形态与 URL 查询形态均豁免） |
| 1   | `@zcode/` → `@drora/`                                                                                                                                                                                       | 包 scope（import specifier 与 package.json 依赖/名称）                                                                                                                |
| 2   | （2026-11-29 退役）`ZCODE_*` 环境变量键与同前缀标识符保持官方                                                                                                                                              | 见下文「对齐收窄」：官方与第三方插件、技能脚本按官方键名读写；本仓自有功能的键仍用 `DRORA_` 前缀                                                                     |
| 3   | `.zcode` → `.drora`：数据目录（用户数据目录与项目内目录）、点文件与各类 `.zcode-…` 记号（前面不是标识符、`)`、`]`、`?`）、`.zcodeXxx`/`.zcode_xxx` 形态的内部属性名与日志作用域名、四处产品身份（Helper bundle id、远端服务 launchd 标签、Android 包名、`ai.z.zcode`）；`.zcode-plugin*` 保留；**前面是标识符、`)`、`]`、`?` 的点分名字保持官方**（`window.zcode`、`(window as W).zcode`、`_meta.zcode`、`engines.zcode`、`com.zcode/…`、`attributes.zcode.*`、`dev.zcode.app`、`cdn.zcode-ai.com` 等） | 见下文「对齐收窄」与台账 79：Drora 的数据一律进 `.drora`；跨边界的点分契约键不动 |
| 4   | `ZCode` → `Drora`                                                                                                                                                                                           | 品牌显示词（productName、UI 文案、文档）                                                                                                                              |
| 5   | `ZCODE` → `DRORA`，其后紧跟 `_` 的除外（规则 2 退役后由本条守住 `ZCODE_*`）                                                                                                                              | 剩余全大写                                                                                                                                                            |
| 6   | `Zcode` → `Drora`                                                                                                                                                                                           | 标题式变体（含标识符 normalizeDesktopZCodeEnv 等）                                                                                                                    |
| 7   | `z-code` → `drora`                                                                                                                                                                                          | 连字变体                                                                                                                                                              |
| 8   | `zcode` → `drora`                                                                                                                                                                                           | 兜底小写（命令名、路径、文件名、目录名引用）                                                                                                                          |

### 规则 0 官方资源与归档身份（v4.0.0）

- 预装文档工具（Python、LibreOffice、qpdf、pandoc、poppler）直接消费官方归档。完整保留对象路径 `cdn-zcode.z.ai/zcode/preinstalled-tools`；归档内的资源描述、约束路径、shim 和运行检查分别使用 `zcode-tool-resource.json`、`zcode/constraints.txt`、`zcode-python`、`zcode-soffice`、`zcode-python-ok`、`/__zcode_python_install__`。开源树无归档制作链。
- 官方域名 `cdn.zcode-ai.com`、`studio.zcode-ai.com`，官方图标对象目录 `/zcode/official-plugin/assets/zcode-guide/` 与 `/zcode/official-plugin/assets/zcode-site/`，以及官方配置对象 `cdn-zcode.z.ai/zcode/config/zcode-builtin.json` 原样保留。占位按完整对象路径先于主机和目录前缀，避免较短占位截断保护范围。
- 图标对象在插件声明里是**分开拼接**的：生产代码写成 `` `${OFFICIAL_PLUGIN_ASSETS_BASE_URL}/zcode-guide/icon.png` ``（前缀是常量，对象目录跟在后面），只保护完整对象路径时匹配不到这种写法，对象目录会被兜底规则改成 `drora-guide`、`drora-site`。占位必须同时覆盖分开拼接的尾巴 `zcode-guide/icon.png`、`zcode-site/icon.png`（2026-11-28 补：v4.0.0 落地后调查发现「Drora 使用指南」「Drora Site」两个内置插件的图标地址在官方 CDN 上是 404，官方对象在 `zcode-guide`、`zcode-site` 下）。
- **发往服务端、或被官方组件按名字匹配的字面量一律占位（2026-11-30，分歧台账 93；口径「保证服务可用，产品名是自己的」）**：
  - appId 的常量赋值形态 `const BIGMODEL_APP_ID = "zcode"` 与测试断言形态 `.get("appId"), "zcode"`（`APPID_ASSIGN_RE`／`APPID_ASSERT_RE`）——此前只罩了对象与查询两种形态。
  - 上游原文驼峰大小写的请求头 `X-ZCode-Session-Type`／`X-ZCode-Trace-ID`／`X-ZCode-Trace-Id`／`X-ZCode-Query-Source`／`X-ZCode-Agent`；模型请求的会话能力标签头 `x-zcode-session-features`／`X-ZCode-Session-Features`；官方命令端点的错误类别头 `X-ZCode-Official-Endpoint-Error`／`x-zcode-official-endpoint-error`。
  - 官方 CDN 上 CUA 插件图标的分开拼接尾巴 `/zcode-cua/icon.png`。
  - node_repl 宿主的管道名、worker 类别与进程标题 `zcode-node-repl-`，桥的注册表键 `zcode.node-repl.computer-use-bridge`，CUA 的 `_meta` 键前缀 `zcode.cua/`（还原区 producer 按官方名发出，读侧必须同名）。
  - 文档与策略说明里不带引号的扩展键写法 `zcode/nodeReplBrowserUse`、`zcode/nodeReplComputerUse`。
  - 占位按**先长后短**排：短占位先命中会把长字面量截成半形态（`zcode-cua@zcode-plugins-official` 必须排在 `zcode-plugins-official` 之前）。
  - 判法：把上游原文里含 `zcode`（不分大小写）的字符串字面量全量取出，逐个看转换器会不会改它的名、本仓现在用的是哪种形态；**正则里的 `\n` 传给 `git grep -E` 会被当成字母 `n`**，带 n 的字面量会整体漏掉（台账 77 的普查因此只查到 1,306 个，实际 7,507 个）。

## 对齐收窄：规则 2 退役、规则 3 只放过跨边界的点分名字（2026-11-29，台账 77、79）

用户口径：「所有服务相关的都是以 zcode 的为准，我们的改名只是改一些产品名，不会影响到服务和整个调用的过程」；四项处理方式由用户按建议裁定（「按照你的推荐进行，我们的目标是对齐 zcode 的实现」）。本仓直接使用官方插件市场，装进来的官方与第三方插件是未改名的——以下每一项都是它们或官方运行时按名字匹配的契约。

- **环境变量键与 `ZCODE_*` 标识符**：全部保持官方（规则 2 退役，规则 5 加 `_` 除外）。官方与第三方插件、技能脚本按 `ZCODE_*` 读写；不留 `DRORA_*` 别名。本仓自有功能（Agents Team、桌宠、知识库等）自己定义的键不受影响，仍是 `DRORA_` 前缀。
- **数据目录**：**所有 Drora 应用的数据都进 `.drora` 目录**（2026-11-29 用户裁定，原话「所有 drora 应用的数据都应该进.drora 目录」「应用目录应该保持我们自己 .drora」；台账 79）。用户数据目录是 `~/.drora`（含 `dataBaseDir` 下的 `.drora/v2`、`.drora/cli`、`.drora/server` 等，与同机官方安装隔离，既有数据不迁移）；项目内目录也是 `.drora/`（`.drora/agents`、`.drora/skills`、`.drora/commands`、`.drora/workflows`、`.drora/workflow-drafts`、`.drora/workflow-runs`、`.drora/config.json`、`.drora/AGENTS.md`、`.drora/workspace`），项目级 Hook 配置文件是工作区根的 `drora.json`；各类点文件与标记（`.drora-site.json`、`.drora-share*`、`.drora-runtime*`、E2E 的 `.drora-e2e*`）与 CSS 类名、日志作用域名随产品名走。本仓自有功能在项目里的目录（如 Agents Team 的 `.drora/team-artifacts`）与开发运行时 `.drora-runtime/` 同理，将来新增的本仓自有目录也取 `.drora`。规则 3 的判定在转换器里（`scripts/upstream/transform-upstream-tree.mjs` 的规则 3 注释）：不以标识符、`)`、`]`、`?` 开头的 `.zcode` 记号一律改名；前面是标识符或 `)`、`]`、`?` 的点分名字是属性访问、不是本仓数据，保持官方并罩住规则 8——`window.zcode` 全局桥、`_meta.zcode`/`data.zcode` 负载命名空间、`engines.zcode`、`com.zcode/…` 宿主身份键、`attributes.zcode.*` 遥测属性、`application/vnd.zcode.…` 内容类型、`dev.zcode.app`、`cdn.zcode-ai.com`。台账 77 曾把项目内目录恢复成官方 `.zcode/`（理由是「为 ZCode 配好的项目在本仓直接可用」），同日被这条裁定取代：目录名是产品身份，不是服务契约。台账 77 当天上午到这次改回之间，Drora 在各工作区里生成的 `.zcode/`（工作流、草稿、运行记录）不做自动迁移，需要的话手工改名；更早以前项目里的旧 `.zcode/` 目录同理。工作区文件搜索的忽略规则文件随规则 3 叫 `.droraignore`（仓库根同时保留 `.zcodeignore` 与 `.droraignore`，前者给把本仓当工作区的官方 ZCode 桌面端）。
- **工件链接协议**：`zcode-artifact://` 保持官方；读侧兼容旧会话里的 `drora-artifact://`（唯一一处有意分歧，在解析入口归一）。
- **`window.zcode` 全局桥**：恢复官方，且只此一个名字。执行时发现「主渲染器 preload 桥保持 `window.drora`、只把插件沙箱改回 `zcode`」不可机械成立：官方里主渲染器桥与插件沙箱别名同名，E2E 夹具的插件页、`execute` 回调和类型声明都用同一个 `window.zcode` 兼指两个窗口，按文件区分必然改错一部分。因此主渲染器桥一并恢复官方名（本仓自有代码与测试同步改用），不再保留 `window.drora`。
- **负载命名空间**：工具调用 `_meta.zcode.*`、工具结果 `data.zcode.error.*` 恢复官方命名空间，CLI 写侧与 UI 读侧同批改；UI 读侧对已存会话历史里的旧 `drora` 命名空间保留只读兼容。插件 manifest 的 `engines.zcode`、MCP 官方鉴权类型 `zcode_official`、宿主身份键 `com.zcode/official-mcp-auth`、`zcode/officialMcpServerRequestId`、三个浏览器桥键 `zcode/browserUse`、`zcode/toolSurface`、`zcode/browserTurnScreenshot`、远端握手类型 `zcode-hello`/`zcode-hello-ack` 一并恢复官方；「浏览器 responseMeta 键改名映射」一节作废。
- **验收**：转换器引擎回归逐条钉住上述形态；全仓不得残留上游代码派生的 `DRORA_*`、指向 `.zcode` 的数据目录与点文件、项目级 `zcode.json`、`drora-artifact://` 写入、`_meta.drora`/`data.drora.error` 写入、`drora_official`、`com.drora/official-mcp-auth`；typecheck、lint、CLI 与桌面测试、`verify:pre-push` 全过；旧会话（`drora-artifact://` 链接、`_meta.drora`/`data.drora.error` 负载）在 UI 仍可读。2026-11-29 复核（分歧台账 78 续二）：这条验收当时只核了「旧名字是否还出现」，没核契约两端；补核后发现三处断裂并已修复（自建 relay V2 部署链、桌面主进程遥测 define、工作区 Hook 信任 UAT 夹具）。此后验收口径加一条——**本仓自有代码、脚本与部署说明里引用上游契约的地方，注入方与读取方必须同名**；编译期 define 的 main 一侧由 `packages/desktop/test/desktopMainDefineContract.test.ts` 钉住。

## 改名桥接（规则 0 配套，2026-09-25；2026-11-30 作废）

~~官方插件市场源指向 z.ai 共享 CDN（规则 0 豁免的外部设施），其清单以原版名
`zcode-plugins-official` 发布；Drora 的 canonical 市场 id 为
`drora-plugins-official`。加载官方源时在
`adapters/src/plugins/marketplace.ts` 做改名桥接（manifest.name 与 raw.name
归一到 canonical；插件条目不含市场后缀，无需逐条改）。安全面：仅对固定
官方 CDN 源生效，清单经 HTTPS 取自官方基础设施。~~

**2026-11-30 起作废（分歧台账 91）**：官方市场 id 保持 `zcode-plugins-official`，与官方代码同文——它同时是
官方 CDN 清单里的名字与已装数据（市场记录、插件 id 后缀、缓存目录名）的键，改名只给上游同步添麻烦。本节描述的
桥接层已删除；改名期间落盘的数据由 `apps/drora-cli/packages/adapters/src/plugins/legacy-official-marketplace.ts`
一次性迁到官方 id（规格 `specs/plugin-marketplaces.md` §16）。`zcode-plugins-official` 列入规则 0 占位，
兜底规则 8 不再改它。

## 豁免区（内容逐字不动）

1. **apps/drora-cli/packages/zcode-cua-plugin/**：官方 computer-use 插件的核心载荷逐字保留——随 v4.0.0 落位的是 0.6.6：`scripts/computer-use-client.mjs`（node_repl SDK client）、`docs/computer-use.md`、`skills/computer-use/SKILL.md` 三份与官方发行物同字节；stdio 面已随台账 16 退役，不再有 `dist/mcp`。目录与包名不改；`scripts/` 下的 producer 联动工具、`package.json` 里的维护脚本与 `docs/producer-scripts.md` 是本仓维护面（台账 43，休眠，引用上游 zcode-cua 仓库名，一并豁免）。
2. **packages/zcode-cua/ 与 packages/zcode-cua-helper/**：还原权威区。仅替换其中
   `@zcode/` import specifier 与 package.json name 的 scope（@drora/zcode-cua 等），
   其余内容（broker/管道/身份字符串、dist/windows-helper.js 原版 bundle、逆向档案）逐字保留，
   保证与原版发行物的对齐测试（221 项 E2E、8 项 parity、restored-smoke）持续有效。
   **2026-09-28 修订（用户裁定：Helper 身份 Drora 化）**：自签名链落地后 Helper 的
   签名身份已归 Drora（specs/update-feed-github.md「macOS 发布签名身份」），用户可见
   身份仍叫 "ZCode Computer Use" 构成品牌撕裂（TCC 授权弹窗/活动监视器/设置页/
   安装路径/permission_status.grant_owner）。修订如下：
   - **改名面（Drora 化）**：`HELPER_APP_NAME` "ZCode Computer Use.app" →
     "Drora Computer Use.app"；`HELPER_DISPLAY_NAME` → "Drora Computer Use"；
     `DEV_HELPER_APP_NAME` → "Drora Computer Use Dev.app"；
     `HELPER_BUNDLE_ID` "dev.zcode.cua-helper" → "dev.drora.cua-helper"；
     `DEV_CUA_HELPER_BUNDLE_ID` → "dev.drora.cua-helper.dev"（两棵常量树
     helperConstants.ts / broker-helper-constants.js 为单一出处，散落字面量随常量走）。
     连带：buildId 前缀本就为 drora-\*；安装路径 ~/.drora/computer-use/<新 app 名>；
     TCC 授权主体随 bundle id 变更一次性重置（发布前执行，无存量授权损失）。
   - **保留逐字（官方锚点，非 Drora 身份）**：launcher 门钉扎 `dev.zcode.app` +
     TeamID `8A5X4JJ39T`（`HELPER_TEAM_ID`，官方发射门与严格链锚定的是官方发行物，
     改名即篡改还原语义）；`resources/cua-helper*/` 官方 staging/参照副本（含其
     "ZCode Computer Use.app" 原名与 bundle id）；上游仓库名/目录名
     （packages/zcode-cua\* 等）；dist/windows-helper.js 原版 bundle；
     parity 工具中「官方侧」路径与断言。
   - **原生内部符号不改名（2026-12-10 用户裁定，台账 115）**：编进原生插件
     `ax_native*.node` 的内部符号按官方二进制的名字写，不 Drora 化——ObjC 类名与
     元类名、ivar、选择器、C++ 符号。macOS 现状里 6 个类写成了 `Drora*`
     （`DroraPipController`、`DroraPipImageView`、`DroraPipCloseButtonView`、
     `DroraPipCompletionBadgeView`、`DroraOneShotStreamOutput`、`DroraCuaPasteDataProvider`），
     官方是 `ZcPipController`、`ZcPipImageView`、`ZcPipCloseButtonView`、
     `ZcPipCompletionBadgeView`、`ZCodeOneShotStreamOutput`、`ZCodeCuaPasteDataProvider`；
     改回的施工见 specs/mac-cua-helper-app-alignment.md 十二。这些名字不出进程、不进
     IPC、不上界面，改了只让二进制表面与官方平白多出差异（6 个类与 6 个元类的
     定义符号），还得给门禁开例外。它不属于上面的「改名面」：Helper 的 app 名、
     显示名、bundle id 仍是 Drora 的。本区本来就只做规则 1，带 `ZCode` 的两个类名
     不受规则 4 影响，转换器不需要改。验收：Mach-O 门禁里我方的外部定义符号集合
     与官方相同（多 0、缺 0）。
   - 验收：zcode-cua 全套测试（restored-smoke/embedded-build-id/mac-launch-contract/
     cua-tool-layer-smoke/adhoc-distribution-profile）+ parity（our 侧新名/orig 侧
     原名）+ win32 tsc/build 无损 + 签名打包真机首用链全绿。
3. **third-party/ 与 THIRD-PARTY-NOTICES.md**：来源出处记录（provenance），改名即篡改记录。
4. **docs/cua-restoration-manifest.md**：17-19 轮还原历史档案，保留原称谓。
5. **pnpm-lock.yaml**：不 sed，由 `pnpm install` 重生成。
6. **apps/drora-cli/packages/design-plugin/skills/design/design-resources/**
   （上游 `apps/zcode-cli/packages/design-plugin/skills/design/design-resources/`，
   v3.18.0 S3 段登记）：官方设计资产逐字 seed（361 件），溯源以 git blob sha256
   对上游 `refs/upstream-trees/v3.18.0` 校验，改名即虚假溯源 + hash 全失配
   （specs/upstream-v3.18.0-migration.md §5 D2）；NOTICE.md/LICENSE/SKILL.md 等
   出处与指令文本一并逐字。路径段（apps/zcode-cli→apps/drora-cli）仍走正常映射，
   豁免仅针对内容。

## 豁免区引发的兼容点

- `.zcode-plugin/` manifest 目录约定全仓库保留（含 cua seed），宿主发现逻辑零改动。
  （实现教训：兜底规则 `zcode→drora` 会越过第 3 条规则的 lookahead 改掉
  `.zcode-plugin`，本次已全仓回退该约定并 git mv 各插件 manifest 目录。）
- 目录 `packages/zcode-cua`、`packages/zcode-cua-helper`、`apps/zcode-cli/packages/
zcode-cua-plugin` 保留原名（与其豁免身份一致，CI/打包清单路径引用不变）。
- **OAuth 登录回调链路（重命名第 0 轮曾误改，2026-09 修复）**：登录授权地址由
  `buildDesktopOAuthRedirectUriFromEnv` 构造为官网中转页
  `https://<origin>/app/oauth/login?redirect=zcode://oauth/callback&app_version=...`，
  中转页对 `redirect` 参数做白名单校验。改名后浏览器授权完成会报
  "The sign-in callback URL is invalid"。对齐口径：
  - `packages/services/src/oauth/providers/configUtils.ts` 的
    `DESKTOP_OAUTH_CALLBACK_URI = "zcode://oauth/callback"`；
  - bigmodel provider `appId: "zcode"`（服务端注册值）；
  - 两个 provider 的静态 `redirectUri: "zcode://oauth/callback"`；
  - 桌面端注册 `zcode` + `drora` 双 scheme（`registerDeepLinkProtocol`、
    electron-builder `protocols.schemes`、Linux `MimeType`、dev 壳 Info.plist），
    `desktopDeepLinkUrl.ts` 对所有 deep-link 路由等价接受两个 scheme；
  - 验收：`packages/services/test/oauthDesktopCallbackContract.test.ts` 与
    `packages/desktop/test/desktopDeepLinkUrl.test.ts` 全绿。
- **还原区/wire 契约字面量双名（2026-10-21 补记，v3.16.1 合并审计
  docs/cua/producer 双名问题）**：文档与测试引用还原区/wire 契约字面量时保留
  原版名（如 `zcode-cua-action-receipt-v1`、`zcode-cua-pip-session-v2`），
  不随品牌归一化改名；如需品牌名并行展示，须同时给出原版字面量。
  依据：豁免区 2 的还原代码逐字保留这些身份字符串
  （`packages/zcode-cua/src/mcp/session.ts` 产出 receipt、
  `packages/zcode-cua/src/broker/server/region-constants.ts` /
  `packages/zcode-cua-helper/src/pip-session/contract.ts` /
  `packages/zcode-cua-helper/native/ax_native.d.ts` 定义 pip-session runtime id），
  文档/测试若改名会让读者按字面量 grep 扑空，或固化一个无生产者会产出的名字。
  2026-10-21 已回退 `docs/cua/producer/macos-app-frame-surface-provenance.md`、
  `docs/cua/producer/pip-session-coordinator-v2.md` 及
  `apps/drora-cli/packages/core` 两个测试文件中的 drora- 名字面量。
  验收：`git grep -n 'drora-cua-action-receipt\|drora-cua-pip-session' -- ':!specs/drora-rename.md'`
  零命中——排除本条目自身，否则 grep 模式文本会自噬命中本行（2026-10-21 按排除后
  口径实测通过）；转换脚本已把两个字面量列入
  PLACEHOLDERS 占位保护，上游同步后 diff `docs/cua/producer` 四文档确认契约
  字面量仍为 zcode- 原名。

## 目录/路径改名

- `apps/zcode-cli` → `apps/drora-cli`（workspace glob、CI、桌面打包清单、SEA 脚本同步）
- `packages/zcode-server-cli` → `packages/drora-server-cli`（根 typecheck 列表同步）
- `packages/shared/src/zcode-protocol` → `packages/shared/src/drora-protocol`
  （子路径导出与 import specifier 同步；AGENTS.md 指引同步）
- CLI 产物 `zcode.cjs` → `drora.cjs`；SEA 产物 `zcode-<os>-<arch>` → `drora-<os>-<arch>`
  （release 定位模式与 release-artifact-check.sh 同步）
- 桌面 productName `ZCode` → `Drora`（安装包名 Drora-0.0.1-\*、窗口标题、build-meta）
- 官方市场 id `zcode-plugins-official` **不改名**（2026-11-30 裁定，分歧台账 91；此前改成了 `drora-plugins-official`，
  已装数据的迁移见 `specs/plugin-marketplaces.md` §16）

## 验收

1. ~~除豁免区外，`git grep -i zcode` 零命中（外部保护 URL 除外）。~~ 2026-11-29 起作废：环境变量键、项目内目录、外部契约键、`window.zcode` 全局桥都保持官方，验收以「对齐收窄」一节末尾的条目为准。
2. `pnpm install` 重生成 lockfile 成功；`pnpm typecheck`、`pnpm lint` 通过。
3. CLI 闭包构建 + cli-app-server-smoke（drora.cjs）通过。
4. obsidian 插件测试（安全语义 + stdio E2E）通过。
5. CUA restored-smoke（mock broker）通过；addon-parity 留 CI 验证。
6. 本地 win-x64 打包产出 `Drora-0.0.1-win-x64.exe`。
7. 重打 v0.0.1 后 Release 资产为 Drora-_/drora-_ 命名且完整性门禁全 PASS。

## 浏览器 responseMeta 键改名映射（2026-09-26，批 5 审查补记）

> 2026-11-29 起作废：三个键按「对齐收窄」一节恢复官方 `zcode/` 前缀（台账 77）。以下为历史记录。

原版自身对浏览器桥 meta 键使用双前缀：`codex/browserUse`（@7523986 族）与
`zcode/browserTurnScreenshot`（@7470647 族）。本仓统一为 `drora/*`，三个键
（browserUse/toolSurface/browserTurnScreenshot）已提为 contracts 常量
（NODE*REPL*\*\_META_KEY，interfaces/mcp.port.ts），生产方（宿主 browser-bridge）
与消费方（core node-repl handler/session）引用同一常量。bundle parity 归一化
时 codex→drora 与 zcode→drora 都要映射。

## 归因 wire header 豁免（2026-09-26，批 3 provider 审查补记）

随每个模型请求发往 z.ai Coding Plan 网关的归因 header 是**服务端按名读取的 wire 契约**，
与规则 0 同族（后端是 z.ai 基础设施，改名即失效——main/subagent 归因与链路追踪读不到）：

- `x-zcode-trace-id`（三处消费：NodeHttpClientAdapter @2712432、provider endpoint
  routing @3710178、runner attribution @3938855）
- `x-zcode-session-type`（@3938855，main/subagent/other 来源区分）

实现位置：`adapters/src/model/runner-attribution.ts`（attribution）与
`adapters/src/http/index.ts`（通用 HTTP adapter 的 trace 透传）；debug 的
network-capture.ts 捕获列表同时认 zcode/drora 两种前缀。改名重放时这两个 header
名不得被 sweep 改写；`x-request-id`/`x-session-id`/`x-query-id` 未改名原样保留。
版本头 `X-ZCode-App-Version`（上游原文是驼峰 `ZCode`）：HTTP 头名大小写不敏感，但前缀不同
服务端就读不到。2026-11-29（分歧台账 76 R3）起全仓统一为官方驼峰——此前本仓写成 `X-Zcode-App-Version`、
站点插件被转换器改成了 `X-Drora-App-Version`（控制面缺这个头返回 3001）。User-Agent 与 `X-Title "Z Code@"`
的品牌取舍不在此次调整内。

## v3.15.1 外部契约豁免补记（2026-10-13）

以下属于规则 0 的外部契约例外，不参与兜底品牌替换；[完整性复核](../docs/upstream/zcode-v3.15.1-completeness-review.md) 已发现对应待修实现。本节明确目标规则，不表示实现已修复。

- 官方远端 CDN：`https://cdn.codegeex.cn/zcode/electron/releases` 和 `https://cdn-zcode.z.ai/zcode/electron/releases`，保留对象目录 `zcode/electron/releases`。Drora 自建发布根经已有显式配置和独立装配接入，不能仅改官方桶内的路径。
- 官方插件图标：`/zcode/official-plugin/assets/zcode-guide/icon.png` 原样保留；本地插件 ID/市场映射与远端图片对象 key 分开处理。
- 手机 HTTP 控制面的 `X-ZCode-Mobile-Connection-Id` 保留官方 header 名；大小写不敏感不能解释 ZCode/Drora 前缀不同。
- Webhook 默认 wire header 使用 `x-zcode-bot-secret`。已持久化的 Drora 旧别名兼容经独立 adapter 处理；用户配置的自定义出站 header 不进行全量重写，验密规则保持严格。
- **服务相关字面量总口径（2026-11-29，用户裁定，分歧台账 77）**：服务相关的一律以官方 ZCode 为准，改名只动面向用户显示的产品名，不能影响服务与整个调用过程。已据此补占位：插件 UI 扩展能力名 `zcode/surface`、`zcode/widgetState`、`zcode/resourceSubscribe`、`zcode/activity`、`zcode/isSkill`、`zcode/skillName`；MCP Apps 宿主名与插件 UI 宿主身份 `MCP_APPS_HOST_NAME`、`hostVersion`、`userAgent`；发往服务端的 `clientType: "zcode"`、API Key 名 `zcode-api-key`/`zcode-team-api-key`、`salesChannel ?? "zcode"`、MCP `clientName ?? "zcode"`（多行断言形态由正则 `MCP_CLIENT_INFO_RE` 保护）；云端 hero 通道 `zcode-cloud-hero-v1`。环境变量键、数据目录、`zcode-artifact://`、插件页全局桥与 `_meta` 命名空间待定范围。
- 2026-11-29 补占位（分歧台账 76「转换器缺口」）：CUA 插件真实包名 `@zcode/zcode-cua-plugin`（须先于短占位 `zcode-cua-plugin` 整体保护，否则规则 1 产出 `@drora/zcode-cua-plugin` 半形态）；z.ai 后端路由的裸段 `zcode-plan`；appId 的链式默认值 `env.X?.trim() || "zcode"`（此前只护了对象与查询两种形态）；驼峰版本头 `X-ZCode-App-Version`。`ZCODE_CUA_PERMISSION_BROKER_*`、`ZCODE_CUA_PLUGIN_ROOT`、`com/zcode/request-context` 一族随 CUA 在途改动落地后补占位并重放。
- 2026-11-29 再补两处占位（分歧台账 78 续二，逐行核对判定块时发现转换树自身不自洽）：① 工作区插件配置路径用例的 Windows 大写形态 `.ZCODE\\CONFIG.JSON`（`bootstrap/tests/plugins.test.ts`）——`isWorkspacePluginConfigPath` 对项目内 `.zcode` 不分大小写，规则 8 的大小写变体兜底会把它改成 `.DRORA`，转换树自己的用例就会挂；② 强更客户端配置的官方 CDN 对象目录 `cdn.zcode-ai.com/zcode/config/`（完整路径须先于短主机名 `cdn.zcode-ai.com` 占位，路径段改名即 404）。两条都只认这一处写法，同主机下的其它目录与其它大写目录名照常改名（引擎回归里有反例）。同批修掉规则 3 `USER_SEGMENT_PATH_RE` 的分支优先级缺陷：向前断言里的分支组没加括号，边界条件只绑在最后一个分支上，`.zcode/workspace-hook-…` 这类项目内路径曾被当成用户数据目录改了名；现在段名后必须是分隔符、行尾或非 ASCII 字符（全角标点后的仍改名），引擎回归里有正反例。

跨包契约键在 shared/contracts 定义一次，生产消费方引用同一出处；原始插件 seed、上游资产和 provenance 不经过品牌归一化。补齐批次与验收见 [后续合并方案](../docs/upstream/zcode-v3.15.1-followup-plan.md)。

## 首页空态水印品牌回归修复（2026-10-14）

v3.15.1 整合（780721e7）把上游 `ConversationDraftEmptyState` 的双变体结构原样搬回，覆盖了 eff2ee71 的品牌实现，产生两处回归：浅色 inline 路径为上游 Z 形水印几何（品牌泄漏，首页显示 ZCode 的 Z）；暗色 img 误指 `drora-mark.svg`（应用图标磁贴，风格错位）。`packages/ui/src/assets/Z.svg`（上游 Z 形辉光水印）随之成为零引用孤儿。

决策与修复：

- 首页空态水印双主题统一使用 D 形轮廓渐隐水印（`packages/desktop/assets/Drora-logo-outline-fade.svg` 原样内联于 `packages/ui/src/v4/ConversationDraftEmptyState.tsx`，源文件保留作单一出处）；`drora-mark.svg` 继续只承担应用图标/顶栏/侧栏角色。
- 删除 live 资产 `packages/ui/src/assets/Z.svg`（零引用、Z 形品牌泄漏风险；git 史可考）。它与 mobile-web `upstream/`、`recovered/` 还原产物中的同名痕迹无关，后者属豁免区不动。
- 对照说明：上游该组件为「浅色 Z inline + 暗色 Z.svg img」双变体；Drora 有意分歧为双主题 D 轮廓单变体，属品牌改名范畴，后续同步上游该文件时不得原样采纳 Z 形路径或 Z.svg 引用。如需暗色辉光专属版，须以 D glyph 按 Z.svg 工艺（辉光层+渐变）重新合成。
