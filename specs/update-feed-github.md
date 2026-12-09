# 自动更新源切换 GitHub Release Spec

## 背景

强制升级门控移除后（见 specs/force-update-gate-removal.md），常规自动更新仍走
上游 manifest provider（`zcode.z.ai` 的 client/configs 下发更新清单）。Drora 的
更新源应为本仓库的 GitHub Release：安装包与 `latest*.yml` 通道清单已由 CI 产出。

## 决策

- electron-builder `publish` 从 generic 占位切换为
  `{ provider: "github", owner: "CavinHuang", repo: "Drora" }`；打包产物内嵌的
  `app-update.yml` 由此生成，electron-updater 内置 GitHub provider 直接消费。
- 删除桌面主进程的服务端 manifest provider（`manifestUpdateProvider.ts`、
  `applyManifestUpdateProvider`、`ZCODE_UPDATE_FEED_URL`/`--drora-update-feed-url`
  dev 覆盖链、`deviceMid`/`resolveEndpointOrigin` 更新遥测参数）。
- 通道清单双架构合并：两个桌面构建位的 latest*.yml 各自只含本架构资产；
  非 arm64 构建位改名 `latest-*-x64.yml`上传，release job 合并回单一`latest.yml`/`latest-mac.yml`（electron-updater 按 `files[].url` 的架构后缀
  选择下载资产），保证 x64/arm64 自动更新都可用。

## 不变量

- 更新检查的用户入口（菜单"检查更新"、启动轮询、下载/安装流程）不变。
- Preview/dev 构建不检查更新（`canUseAutoUpdaterInCurrentRuntime`）不变。
- Release 资产集合不变（latest\*.yml 仍各只有一份，内容为双架构合并）。

## 验收

1. `pnpm typecheck`、`pnpm lint` 回基线；desktop 构建成功。
2. 打包产物内 `app-update.yml` 为 github provider（owner=CavinHuang, repo=Drora）。
3. Release 的 latest\*.yml 含双架构 `files` 条目且 sha512 与资产一致。

---

## macOS 发布签名身份（2026-09-27 用户裁定：自签名过渡）

### 背景

ad-hoc 签名使 Squirrel.Mac 自动更新在结构上不可用。macOS 更新链路的最后一环由
原生 Squirrel.Mac 完成「解压 → 以 host 的 designated requirement 校验更新包
签名 → 换身 → 重启」；ad-hoc host 的 requirement 锚定**单一构建的 cdhash**
（`identifier "dev.drora.app" and cdhash H"<当前构建>"`），任何不同构建——
包括内容完全正确的新版本——校验必然失败。实测（0.0.2 → 0.0.3）两次显式
quitAndInstall 与一次后台 staging 均报
`SQRLCodeSignatureErrorDomain code -1`（"code failed to satisfy specified
code requirement(s)"）。链路其余环节（manifest 检查、下载/差分、状态机、
退出准备）均正常，仅此一环被堵。

### 决策

- 采用**自签名 Code Signing 证书**（CN 稳定、代码签名 EKU、导入 login
  keychain 并信任）作为过渡发布身份。构建经既有
  `CSC_NAME`（或 `APPLE_SIGNING_IDENTITY`）+ `ZCODE_ENABLE_MAC_SIGN=1`
  通道启用，electron-builder 以真实身份签名并自动跳过路线 A 的 afterSign
  adhoc 重签，无需新接线。
- requirement 随之从 cdhash 锚变为证书锚
  （`identifier ... and certificate leaf[subject.CN] = "<CN>"`），跨构建
  稳定：同证书签名的所有后续版本校验必过，自动更新链自续。
- **范围界定**：本决策只覆盖桌面 app 主体的自更新链与主 app TCC 持久化
  （TCC 授权主体随证书稳定，更新后不再重授）。CUA Helper 的官方严格链
  （Developer ID + TeamID `8A5X4JJ39T` 锚）不因自签名恢复，
  路线 A（specs/mac-cua-helper-app-alignment.md §七.0a）保持不变；
  自有 Developer ID + 公证仍为待定终态（§七.2）。
- **过渡代价（一次性，如实）**：现网 ad-hoc 已装包（≤ 0.0.3）的
  requirement 锚死 adhoc cdhash，对任何重签名版本校验必败——该批用户须
  **手动安装首个自签名版本一次**，此后自动更新自续。证书日后更换将重演
  同样的手动过渡；证书有效期即更新链寿命（到期前须以新证书重签存量基座）。

### 不变量

- 打包产物集合、publish（github provider）、通道清单双架构合并策略不变。
- 无证书环境（`ZCODE_ENABLE_MAC_SIGN` 未置）默认构建仍走路线 A adhoc。

### 验收

1. `security find-identity -v -p codesigning` 列出有效自签名身份。
2. 签名包 `codesign -d -r-` 的 designated requirement 为证书锚
   （含 `certificate leaf`），非 cdhash 锚。
3. Squirrel 等价校验：以第一构建的 requirement 校验第二构建
   （`codesign --verify -R=<第一构建 requirement> <第二构建>`）通过。

### 实施记录（2026-09-27）

- 证书：CN=`Drora Desktop Signing`，O=Drora，RSA-3072，有效期
  2026-09-27 → 2036-09-24，`extendedKeyUsage=codeSigning`；经
  `openssl pkcs12 -export -legacy`（macOS `security` 不认 OpenSSL 3 默认的
  AES-256 p12 MAC，导入报 "MAC verification failed"）导入 login keychain，
  `security add-trusted-cert -p codeSign` 信任。私钥仅存本机钥匙串。
- 本地验证全部通过：`find-identity -v` 列出身份；测试签名 DR 为
  `certificate root = H"8287008F…"`（证书本体 SHA-1，跨构建稳定）；
  不同内容双构建 Squirrel 等价校验（`codesign -v -R=`）PASS。
- 构建接线：既有 `CSC_NAME` + `ZCODE_ENABLE_MAC_SIGN=1` 通道直接生效，
  无需改 electron-builder 配置（afterSign adhoc 分支按既有开关自动跳过）。
  注意：该开关**只**切换 app 主体的签名身份，不改变 CUA Helper 分发路线——
  路线 A 折叠（`CUA_HELPER_ALLOW_UNSIGNED_LAUNCHER=1`）默认恒生效，
  仅 `DRORA_CUA_HELPER_STRICT_CHAIN=1`（Developer ID 终态 + v2 整体还原）
  关闭（specs/mac-cua-helper-app-alignment.md §七.0a/§七.2）。
- CI：release.yml 新增可选签名段——配置
  `MAC_SIGNING_CERT_P12_BASE64` / `MAC_SIGNING_CERT_PASSWORD` 两个 secret
  后，mac 构建位导入 p12 至临时 keychain 并以
  `CSC_NAME="Drora Desktop Signing" ZCODE_ENABLE_MAC_SIGN=1` 签名；
  secret 留空时维持无签名/路线 A adhoc 现状，行为不变。

### 上线步骤（签名链切换，一次性）

1. 把 p12（连同密码）配置为仓库 secrets `MAC_SIGNING_CERT_P12_BASE64` /
   `MAC_SIGNING_CERT_PASSWORD`（本机导出：
   `security export -k login.keychain-db -t secs -f pkcs12 -o drora.p12`，
   GUI 亦可）。
2. 打 tag 走 release.yml（或本地 `CSC_NAME` + `ZCODE_ENABLE_MAC_SIGN=1`
   构建后手工发布），产出重签名安装包与 latest-mac.yml。
3. 所有 ad-hoc 存量用户（含本机 0.0.2）**手动下载安装该重签名版本一次**
   ——旧包的 requirement 锚死 adhoc cdhash，对重签名版本校验必败，这是
   唯一一次手动过渡；此后自动更新自续。
4. 证书更换/过期（2036 前需滚动）将重演步骤 3 的手动过渡；换机构建需先
   导出 p12 并在目标机导入 + 信任。

---

## macOS quitAndInstall 失败恢复（2026-09-27）

### 背景

安装器失败发生在退出准备完成之后：`quitAndInstallUpdate` 先执行
`onBeforeQuitAndInstall`（回收 host/agent、`markForceQuit`、
`hasPreparedAppQuit=true`），再把控制权交给 electron-updater。macOS 上
Squirrel 的安装任务异步执行，失败经 `error` 事件迟到（实测 ~9s），
且只走常规失败收敛（清 ready 回 idle、静默广播）。应用就此停留在
「该退未退、资源已回收」的半退出态：更新入口消失、后续点击静默 no-op、
遗留退化幽灵窗口（实测 0×33），用户视角即「点了没反应」。

### 决策

- `initAutoUpdater` 新增 `onQuitAndInstallFailed(error)` 回调。**仅当
  用户已显式请求 quitAndInstall 之后** electron-updater 在退出前上报
  error 时触发（一次性；重复 error 不重复触发）。
- desktop main 接线：`dialog.showErrorBox`（原生弹窗，不依赖 renderer
  存活）按当前 locale 告知「更新安装失败、应用将退出」，用户确认后
  `exitPreparedApp("auto-update-install-failed")` 完成退出。
- 不选「回滚退出准备」：`prepareAppQuit` 的清理不可逆（cron 调度器置空、
  telemetry 已停、forceQuit 已标记），半存活态比干净退出更危险；
  干净退出后用户重开即恢复（更新仍会被再次发现与下载）。

### 不变量

- 后台 staging 失败（无 quitAndInstall 请求）行为不变：静默收敛、不打断
  用户（官方形态同构，正常签名环境几乎不触发）。
- 退出准备先行于安装器的时序不变（Windows resources/glm 文件锁约束）。
- dev 态 relaunch fallback 分支不触发本回调。

### 验收

1. 单测：请求安装后收到 error → 恰好一次触发回调且常规收敛不再改写状态；
   未请求安装时 error 不触发回调。
2. `pnpm typecheck`、`pnpm lint` 回基线。

---

## 上游 v4.2.0 更新器合并适配（2026-12-09）

### 背景

上游 v4.2.0 重构了更新器的安装入口（`autoUpdater.ts` +205 / −35 行）：

- Windows 打包版的安装包验签从下载回调挪到安装入口。`quitAndInstallUpdate` 在退出准备之前，用随包的原生查询器（`resources/windows-update-signature/`）验证 NSIS 实际会启动的文件；原生查询没有可用结果时，才对同一个包用 Windows 默认信任策略试一次。验签结果通过 `update-downloaded` 状态上的 `installVerification`（`verifying` / `invalid` / `unavailable`）暴露给界面。
- `onBeforeQuitAndInstall` 可以返回 `false`，表示这次推迟安装（数据目录迁移或退出确认在进行），已下载的包保留；新增 `onInstallVerificationFailed` 回调。
- 修复更新源回滚后 pending 包的死循环：待安装状态是从持久化的版本说明恢复出来的时候，安装前先向更新源确认。仍提供则命中缓存，已回滚则撤掉提示并清除 pending。

### 决策（随 D3 / D5，台账既有裁定；登记在 `specs/upstream-v4.2.0-migration.md` 裁定表 D3、D10、D12）

- 以上游 4.2.0 的 `autoUpdater.ts` 为基准，发行通道仍是 GitHub Release（打包产物的 `app-update.yml` 为 `provider: github`）。manifest provider、JWT Bearer 鉴权、`deviceMid` / `resolveEndpointOrigin` 遥测参数、启动参数覆盖更新源这一条链继续不回接；`InitAutoUpdaterOptions` 上残留的三个可选字段保持上游形状（无传参方）。
- 本仓的安装失败恢复（`onQuitAndInstallFailed` → `createAutoUpdateInstallRecovery`）保留在原位：`markInstallRequested()` 仍紧跟在 `autoUpdater.quitAndInstall()` 之前。上游新增的早退路径（验签失败、推迟安装、安装目标变化）都在它之前返回，不会误触发。
- 冒烟夹具随通道适配，断言不变：
  - `auto-update-source-security-smoke.mjs`：按台账 27 的 D5 语义（场景全部期望 trusted、鉴权断言 8×null、夹具不传 manifest 链选项）。台账 27 的平台修复④（重设 `updateConfigPath`）随上游重写验签流程而删除。
  - `auto-update-rollback-pending-smoke.mjs`（上游 4.2.0 新增）：更新源地址写进夹具的 `app-update.yml`，夹具调用不传 manifest 链选项，包请求按路径判定；macOS 上把更新缓存指到场景目录内。

### 不变量

- 更新检查的用户入口、启动轮询、下载流程不变；`autoInstallOnAppQuit = false`、所有平台只允许显式安装入口接管不变。
- 任何启动参数、环境变量、后端 origin 都不能改写更新源（D5 通道安全不变量）；登录态不进更新通道。
- Windows 打包版的安装包必须带有效的 Authenticode 签名，验签在安装入口做；验签不过时 IPC 明确拒绝，不返回成功 ACK。

### 验收（2026-12-09 实测；逐次日志留档在集成工作区 `out/upstream-v4.2/gates/S5/`，不入库）

1. `test:auto-update-source-security-smoke` 三变体 25 PASS（8 个场景 × 3，NSIS 变体多 1 个上游新场景 `packaged-fallback-invalid`），重复 10 次全过。
2. `test:auto-update-rollback-pending-smoke` 4 个场景全过，重复 10 次全过。
3. `test:auto-update-ca-constraints-smoke` 34 / 34、`test:project-token-retry-after-smoke` 6 / 6、`test:auto-update-install-reentry-smoke` 通过，各重复 3 次全过。
   `test:installer-nsh-smoke` 只在 Windows 运行，本机跳过。
4. 没有验证的部分：Windows 真机上的安装入口验签（原生查询器与 PowerShell 后备）、真实的 GitHub Release 升级。`auto-update-network-smoke.mjs` 在本机 macOS 上既有失败（`pss-sha256` 场景），与本次适配无关：它的输入自合并前 `d313c45bd` 逐字节未改，原因没有查实。
5. 通道偏好在 GitHub 通道下的实际效果（S5 独立复核的提示，合并前就是这样）：设置里的「接收预览更新」（`receivePreviewUpdates`）只影响应用侧的通道分桶——跳过的版本按 stable / preview 分别记录、更新状态里显示的通道名、清单结果带的通道与期望不符时丢弃。GitHub provider 没有被设置 `allowPrerelease` 或 `channel`（全仓没有赋值处），electron-updater 6.8.10 的默认是只取正式版 Release，只有当前运行的版本自身带预发布段时才自动放开；所以这个开关现在不会让用户切到预览版。要支持真正的预览通道，需要在 provider 上接 `allowPrerelease` / `channel`，并用正式 Release 的元数据验收后再声明支持。本机的 generic 冒烟验证不了这一项。
6. S5 返修（2026-12-09，第二轮独立复核后）：`autoUpdater.ts`、冒烟脚本与更新通道配置在返修里都没有改动，更新器冒烟没有重跑，沿用上面的结果。补齐的留档在 `out/upstream-v4.2/gates/S5/fix/`：`auto-update-network-smoke.mjs` 两次运行的 `result.json` 与离线复算（按冒烟同一组断言逐条复算，只有 `pss-sha256` 一条不符，34 个边界里其余 33 个一致）。判定为既有失败的依据是被测输入逐字节未改、Electron 版本未变；没有在合并前的提交上实跑。
