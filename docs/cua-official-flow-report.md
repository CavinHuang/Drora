# 官方 ZCode CUA（Computer Use）端到端流程汇编报告

> 交付物：把四份模块取证材料（桌面宿主侧 / 会话切段侧 / node-repl 桥侧 / Helper 生命周期侧）合成一份端到端官方 CUA 流程。
> 取证版本锚点：ZCode.app 3.18.2（app.asar + Helper SEA）、zcode-cua 0.6.5（切段，段边界 [3090498,4795888)）、node-repl-host 0.7.0（glm/packages/node-repl-host/dist/mcp/server.js，123938 行）、官方插件 computer-use@zcode-plugins-official 0.6.5。
> 证据责任声明：本报告全部 `path:line`、二进制字节偏移（off≈N）、运行痕迹均转引自四份取证材料所载 source；本次汇编未做新增取证，行号/偏移的准确性责任在原材料。四份材料交叉后的冲突单列第 4 节「矛盾待核」，未能闭合的问题汇总在附录 A。

---

## 1. 端到端时序图（文字版）

调用链按真实时序排列：**用户说用电脑控制 → skill → agent 写码 → 桥 → socket → Helper → 权限/帧协议 → 结果回传**。分两段：装配期（A，App/进程启动时发生一次）与运行期（R，用户每次请求发生）。装配期先把 Helper 拉起并把凭据铺到 agent 进程树；运行期是用户一句话到屏幕动作再到结果回模型的完整闭环。Helper 可能中途 idle 自眠，因此运行期还含懒启动复活链（S24）。

```text
━━━━━━━━ 装配期 A（App 启动 → Helper 就绪 → agent 进程树带上凭据）━━━━━━━━

用户启动 ZCode.app（Electron main，darwin）
 │
 ├─ S01 main.buildHostProcessEnv(pa) 组装 host 进程 env
 │      写 ZCODE_CUA_LAUNCHER_PID=<main pid>（仅 darwin）、
 │         ZCODE_CUA_BUNDLED_HELPER_APP_PATH=<resources>/cua-helper/ZCode Computer Use.app、
 │         ZCODE_CUA_HELPER_INSTALL_VARIANT（preview 包注入 "preview"）、ZCODE_RUNTIME_ENV；
 │      显式 delete ZCODE_CUA_HELPER_ALLOW_UNSIGNED_LOCAL（防 dev shell 污染）
 │      → main.spawnHostProcess fork host（utilityProcess）
 │
 ├─ S02 host 进程初始化：reapOrphanedHelpers(C9) 一次性 SIGTERM 孤儿 Helper（杀前重新枚举复核防 pid 复用）
 │      → createDefaultCuaProductHelper 组装 installer / CuaHelperHost /
 │        createCuaProductMcpServerResolver({hasActiveTurn})
 │
 ├─ S03 host.CuaHelperHost.doStart 冷启动发射（产品 lane，mint socket）：
 │      helperInstaller.ensureInstalled()（下载 zip/检疫/codesign/buildId 校验/120s 租约锁/meta 落盘）
 │      → mintBrokerSocketPath(Xu) = <runtimeDir>/broker-<16hex>.sock（24h 过期清扫）
 │      → createTransportReservation（.host-reservation 哨兵 + <socket>.pending 双文件防抢占）
 │      → buildHelperOpenArgs(zN)：--socket/--version/--exit-log/--launcher-pid(OMe)/
 │        --ghost-cursor-overlay/--pip-mode 恒开 + guard 对（deadline+cancel sentinel）
 │      → openHelperApp($Me)：assertHelperUnchangedBeforeLaunch →
 │        execFile('/usr/bin/open', ['-n','-g',app,'--args',…], 白名单 env, 10s)
 │
 ├─ S04 Helper main 启动门：--permission-request/--permission-preflight 一次性模式检查（有则 stdout JSON 后退出）
 │      → socketPath = --socket ?? env ZCODE_CUA_PERMISSION_BROKER_SOCKET ?? resolveBrokerSocketPath()
 │        （全无则 exit 2："ZCode Computer Use requires --socket <path> (or …)"）
 │      → shouldCancelCuaHelperBrokerLaunch 守卫复检环（deadline 到期/sentinel 存在/畸形守卫 → 静默取消）
 │
 ├─ S05 Helper socket 安全校验与单实例锁：
 │      mkdir(dir,0700) → assertCurrentUserOwner → unlinkStaleSocketIfSafe
 │      → open(<socket>.lock,'wx',0600) 写 pid（O_EXCL+pid 探活判死锁，非 flock）
 │
 ├─ S06 Helper launcher 签名门与监听：
 │      --launcher-pid 给定 → native.verifyProcessCodeSignature(pid,
 │        "anchor apple generic and (identifier dev.zcode.app|dev.zcode.app.preview) and OU=8A5X4JJ39T")
 │        失败 exit 2 → startLauncherLivenessWatchdog（5s 轮询）
 │      → beforeListen=brokerLaunchAllowed 复检 → listen → chmod socket 0600
 │      → stdout {ready:true, socket}；启动 startup-claim watchdog（90s，见 S25）
 │
 ├─ S07 host 健康验证链（对 mint socket）：
 │      probeHelperHealth(D)：连 socket → authenticate{id:0} → broker_info{bundle_id,pid}
 │      → bundle id 比对（≠expected → terminateHelperPid + unexpected_bundle_id）
 │      → verifyLiveProcessIdentity(t7)：lsof 属主唯一=lsof→codesign 要求串(lNe)→宿主路径在 <app>/Contents/MacOS 下→属主复核
 │      → 清 guard → reservation.publish()（.pending rename 成正式名）
 │      → handle{socketPath, launchSocketPath, pluginAuthority(r7=randomBytes(32)), helperAppPath, bundleId, pid}
 │
 ├─ S08 agent spawn env 注入（host.resolveSpawnEnv，CUA 启用且 darwin/win32 时）：
 │      【稳定 socket lane（agent 进程树实际消费）】
 │        ZCODE_CUA_PERMISSION_BROKER_SOCKET = resolveBrokerSocketPath()（默认 <runtimeDir>/broker.sock；
 │          win32=getStableCuaPipeName() 管道）
 │        ZCODE_CUA_PLUGIN_AUTHORITY = randomBytes(16).hex（每 spawn 新铸，与 S07 的 32B handle authority 是两个 mint 点）
 │      【产品 mint socket lane（并行存在）】
 │        $I=isAuthorizedOfficialZCodeCuaPluginServer 判定受权官方插件 server（env 有官方 ZCODE_PLUGIN_ID
 │        且 ZCODE_CUA_PLUGIN_AUTHORITY==handle authority）→ uMe 给该 server 盖 --permission-broker-socket
 │        参数 + env socket/marker（mint 路径）；无受权 server 时 IQ 全部剥离并标记 env unavailable
 │
 ├─ S09 CLI（zcode.cjs）随 agent 启动：uoe 清洗 env → captureZCodeCuaBrokerCredentials(jSr)
 │      捕获 ZCODE_CUA_PERMISSION_BROKER_SOCKET / ZCODE_CUA_PLUGIN_AUTHORITY /
 │      ZCODE_CUA_PERMISSION_BROKER_REFRESH_MARKER 快照
 │
 ├─ S10 CLI 注册 node_repl MCP server：
 │      qIi=resolveBuiltInNodeReplMcpServers（browser-use 或 computer-use 插件启用 + node-repl-host 存在）
 │      → qbi=createBundledMcpRuntimeConfig：stdio，command=process.execPath，
 │        args=[…officialPluginHostPrefixArgs, <node-repl-host root>/dist/mcp/server.js]
 │        （SEA 态=['__zcode-plugin-host']，否则 [...execArgv, resolve(argv[1]), '__zcode-plugin-host']）
 │        env：ELECTRON_RUN_AS_NODE=1 + ZCODE_PLUGIN_ROOT + ZCODE_CUA_PLUGIN_ROOT；server 名恒 node_repl
 │      连接时 VEc → HEc=injectCuaCredentialsIntoNodeRepl 向受信集盖章五键（见 S11）
 │      + KMt=isRetiredCuaMcpServer 退役一切非 node_repl 的旧 CUA server
 │
 ├─ S11 凭据盖章与启动门（HEc 五键 → node_repl server env）：
 │      ZCODE_CUA_PERMISSION_BROKER_SOCKET / _REFRESH_MARKER（值=socket+'.permission-refresh.json'，Hy）/
 │      ZCODE_CUA_PLUGIN_AUTHORITY / ZCODE_CUA_NODE_REPL_HOST="1" / ZCODE_PLUGIN_ID="computer-use@zcode-plugins-official"
 │      门：r0s=assertCapturedBrokerLaunchIsAuthorized——带 broker 凭据启动时必须
 │          ZCODE_PLUGIN_ID=官方插件且 ZCODE_CUA_NODE_REPL_HOST==='1'，否则拒绝（防凭据流向非受信 server）；
 │          plugin:computer-use:computer-use 过期 authority 由 pRt 比对捕获值判 untrusted
 │
 └─ S12 node_repl server main()（server.js:123865 起）：
        computerUseRuntime = captureComputerUseRuntimeFromEnvironment()
          （读 env.ZCODE_CUA_PERMISSION_BROKER_SOCKET?.trim()，空 → undefined，CUA 整体不可用，不铸 socket）
        → createComputerUseRuntime：BrokerClient{socketPath, refreshMarkerPath,
          ensureBrokerAvailable ?? ()=>ensureStandaloneHelperLaunched(socketPath,env)}
        → createNodeReplMcpRuntime：ledger=createNodeReplCallLedger()
          + cuaBroker=createNodeReplCuaBroker（监听 znrc-<uuid>.sock，unref）
        → MCP 工具面只注册一个工具 js（jsInputSchema{code,timeout_ms<=120000,title<=120}）

━━━━━━━━ 运行期 R（用户一句话 → 屏幕动作 → 结果回模型）━━━━━━━━

R1  用户：「帮我用电脑控制 …」
    → computer-use skill（~/.zcode/cli/plugins/cache/zcode-plugins-official/computer-use/0.6.5/skills/computer-use/SKILL.md，
      0.6.5 文档面=14 工具）指导模型在 node_repl 的 js 工具里写 JS 代码
    → 模型代码经插件 SDK 面 cua.computer（scripts/computer-use-client.mjs，BRIDGE_SYMBOL）取桥
R2  模型发 MCP 帧 tools/call{name:'js', arguments:{code, timeout_ms, title}}
    （携带 _meta['com.zcode/request-context']：session/turn/workspace/runtime_scope/client_mode 等）
R3  node_repl 主线程：requestMetaFor 提取上下文 → ledger.open(callMeta) 签发 per-call token（randomBytes(32) hex）
    → executeJsInWorker：workerData{code, requestMeta, cuaBroker:{socketPath:<znrc 路径>, token}}
       （Worker 只拿二次桥地址+本次 token，不接触 Helper 原始 socket）
R4  Worker：createInProcessNodeReplExecutor → NodeReplSession
    → injectedGlobals[Symbol.for("zcode.node-repl.computer-use-bridge")] = bridge
R5  模型代码 bridge.call(method,input)：
    assertAvailable（generation 失配/subagent/无 broker 三拒）→ sendCuaBrokerRequest
    → 连 znrc socket，单帧 {id:uuid, token, method, input}\n（请求上限 1MiB，AbortSignal 竞速，响应上限 32MiB）
R6  主线程 znrc broker handleSocket：
    ledger.resolve(token) 鉴权（失败即 not authorized）→ requestContext() 从账本条目重建会话上下文
    （不采信 Worker 发来的任何 context——防 parentPort 冒充，MR !3207 CR-01）→ subagent 兜底再拒
    → facts.computerUse=true 记账 → runtime.execute({toolName, arguments, context, signal})
R7  runtime.execute：TOOL_DEF_BY_NAME/TOOL_REGISTRY_MAP 逐工具 buildHandler + withActionPolicy：
    子代理请求直接拒 → killSwitch.ensureRunning（豁免 request_access/stop_computer_control）
    → controllerLease.ensure（busy 软错 controller_busy）→ runWithSession(AsyncLocalStorage)
    → 动作前 settler.wait（T1 输入成功后 settler.defer）
R8  BrokerClient.call：先 claim()——一次性 broker_info 探针（成功缓存幂等、失败清缓存重试），
    成功即解除 Helper 90s startup-claim watchdog（BUG-1：watchdog 只认 broker_info，不认 authenticate）
    → operationHooks()（仅 win32 给 action 注 windows_operation_context）→ invoke()
R9  invoke()：computeAbsoluteDeadline（RPC cap 45s + hold 展宽[0,30]s，与外层 timeoutMs 取 min；
    缺省 read=5s/action=30s）→ refreshGate.waitUntilClear（marker 栅栏，观察到即作废 claim）
    → 新建 PermissionBrokerClient（每调用一条新连接）：
       connect → defaultPeerCredentialChecker（socket 属主=euid 或 root、非世界可写；win32 管道命名空间；
       dev 逃逸需 ZCODE_CUA_BROKER_ALLOW_ANY_PEER + ZCODE_CUA_ALLOW_DEV_BROKER 双开）
       → 首帧 authenticate{id:0, params:{clientApiVersion:3}} → 业务帧{id 从 1 单调递增}
R10 Helper 连接级三道门（handleConnection → verifyPeer）：
    ① fd→native.getPeerCredentials{uid,pid,auditToken}；② uid≠当前 uid 拒；
    ③ auditToken→verifyProcessCodeSignatureWithAuditToken(OU=8A5X4JJ39T) +
      resolveResponsibleOrParentPid（responsible 优先、退 parent）父进程签名双道门
    → handleAuthenticate：clientApiVersion>3 → version_mismatch（closeAfterWrite）；
      否则 parseConnectionIdentity{client_type, workspace_key, session_id…} → markConnectionAuthenticated(role=tool)
      （role=presentation 需 peerVerdict 经 peerPresentationEligible，普通 agent 链不授予）
R11 Helper dispatchRequest：parseRequestLine（换行 JSON 帧，行上限 16MiB，id 非负安全整数/method/params 校验）
    → READ_ONLY_BROKER_METHODS（19 个，免仲裁）判定 → admitControllerAction（controller lease 仲裁）
    → 后端 handler → AX native（ax_native.node）/PiP/ghost cursor 执行真实点击/读取
    （只读方法默认 15s 软超时 code=timeout；未知方法 method_not_found）
R12 响应帧 {id, ok:true, result} 经 broker socket 回客户端 → invoke 返回
    → callBroker 外围（PiP session context/hold_key 与全局 action 队列互斥）收尾
R13 结果回传：znrc 回帧 {id, ok:true, result} → Worker bridge assertActive（再查一代内核）
    → id 匹配 + ok===true + result 非空 三重校验 → responseMeta merge 回 session → JS cell 拿到结果
    → tools/call finally ledger.close(token) 作废 → MCP 工具结果（content text）→ 模型继续对话
R14 失败面/懒启动复活链（Helper 已 idle 自眠或未起时）：
    broker 不可达 → PermissionBrokerError{code=broker_unavailable, details.request_delivery_state}
    ├─ not_sent → callWithWarmupRetry（warmup 2s 窗/退避 150ms×2^n 封顶 750ms）
    │    → onUnavailable=ensureBrokerForRetry（ENSURE_BROKER_COOLDOWN_MS=5s 冷却内只真正拉起一次，
    │      冷却期返回 true 展窗到绝对 deadline）→ ensureStandaloneHelperLaunched：
    │        win32 读 ZCODE_CUA_WIN_HELPER_RECIPE detached fork；darwin 走 bundled 安装器或
    │        standaloneHelperCandidatePaths（~/.zcode/computer-use[/dev|/preview]/…app）首个存在者
    │        → launchHelperApp（/usr/bin/open 同一 socket 路径，复用 buildHelperOpenArgs，
    │           pipMode+ghostCursorOverlay 恒 true，launcher-pid=resolveLauncherPid(env)）
    │    → 重试至绝对期限；下一轮 R9 连接成功 → 回到 R12 正常回传
    └─ possibly_sent → broker_response_ambiguous（retryable=false，禁止自动重放——动作可能已被执行）
    对外统一 CUA_NOT_READY 信封 {kind, reasonCode, retryable, message, details}：
    broker_not_accepting(starting up…)/permission_refresh_in_progress/permission_refresh_invalid/broker_response_ambiguous
R15 生命周期与轮换（横切 R 全程）：
    · startup-claim watchdog 90s：只有成功服务且 flush 回客户端的 broker_info 响应才解除（claim 窗口关闭后
      broker_info 改报 not_authorized）；超时 → "[helper-exit] trigger=startup-claim-timeout" → exit(0)
    · idle 自眠 300s：仅 launcherPid===null（standalone/设置页拉起）时挂接；零连接满 300s → exit(0)
    · launcher-liveness watchdog 5s：launcherPid 存在时管生命周期，launcher 死 → graceful shutdown
    · TCC 权限刷新：host fQ=publishCuaBrokerRefreshMarker 原子写 marker（{schema:1,kind:permission_refresh,
      deadlineEpochMs}，缺省 30s 上限 120s）→ SDK refreshGate 在重试环里等 marker 清空并作废 claim
      → host 保传输重启 Helper（beginTransportPreservingRestart）→ completeRefreshMarkerAfterTransportRetired 删标记
    · 终止：runTerminationSequence SIGTERM 等 1s→SIGKILL 再 1s（权限刷新场景只 SIGTERM）；
      signalHelperIfStillOwned 发信号前重读 pid 证据防 pid 复用；stderr → --exit-log（按天 jsonl，7 天修剪）
```

---

## 2. 环节证据表

每环节给出：触发/时序、关键符号、证据位置（材料内 source 原文转引）、关键语义、交接物（下一环节的输入）。`app.asar→…` 为解包产物路径，`off≈N` 为 Helper 二进制字节偏移，`切段:N` 为 zcode-cua 0.6.5 切段文件行号。

### 装配期（S01–S12）

#### S01 Electron main 组装 host env 并 fork host

| 项 | 内容 |
|---|---|
| 符号 | `buildHostProcessEnv (pa)`、`spawnHostProcess`、`resolvePackagedCuaHelperAppPath`、`createDesktopCuaHelperInstaller` |
| 证据 | app.asar 解包 `/tmp/zcode-forensics/app/out/main/index.js:7`（pa）、`:659`（spawnHostProcess）；开源对照 `git show upstream/main:packages/desktop/src/main/desktopHostProcess.ts:290`、`desktopRuntimeEnv.ts:514-593`、`desktopCuaHelperInstaller.ts:31-60`；launcher pid 注入偏移 `glm/zcode.cjs` 无关，实为 app.asar 偏移 321882251（仅 darwin，String(process.pid)，据会话切段侧） |
| 语义 | packaged main 写 `ZCODE_CUA_BUNDLED_HELPER_APP_PATH=<resources>/cua-helper/ZCode Computer Use.app`、preview 包注入 `ZCODE_CUA_HELPER_INSTALL_VARIANT=preview`、`ZCODE_RUNTIME_ENV`（不下发 NODE_ENV）；显式 `delete ZCODE_CUA_HELPER_ALLOW_UNSIGNED_LOCAL`（防开发者 shell 污染 signed app 的 Helper 选择） |
| 交接物 | host 进程 env → S02/S03 的安装与发射；`ZCODE_CUA_LAUNCHER_PID` 经 env 继承链最终到达 S03/S24 的 `--launcher-pid` |

#### S02 host 进程初始化：孤儿收割 + 产品 Helper 组装

| 项 | 内容 |
|---|---|
| 符号 | `reapOrphanedHelpers (C9)`、`rowLooksLikeHelperProcess (y9)`、`createDefaultCuaProductHelper`、`createCanonicalCuaHelperInstaller`、`createCuaProductMcpServerResolver (w7)` |
| 证据 | 桌面宿主侧材料 stage 1（行为转述；app.asar out/host/index.js）；开源对照 `desktopCuaHelperInstaller.ts:38-60` |
| 语义 | darwin 上进程内一次性 reapOrphanedHelpers（SIGTERM 孤儿 Helper，杀前重新枚举复核防 pid 复用）；解析随包 Helper 路径；`resolveCuaHelperInstallPlan` 仅 darwin，packaged 必须内嵌 build id（常量 `pipeline-337296-2681f4af`，与 Helper Info.plist `ZCodeCUAHelperBuildId`、`glm/packages/node-repl-host/dist/build-identity.json` 三处一致）与随包 app 路径否则拒绝安装；期望 team id `8A5X4JJ39T`（dev 可 env 覆盖）；安装根 `$ZCODE_HOME(默认~/.zcode)/computer-use[/dev|/preview]` |
| 交接物 | `{helperInstaller, bundledHelperAppPath, expectedBundleId, healthTimeoutMs=30000, ghostCursorOverlay=true, pipMode:true}` 交给 CuaHelperHost（S03） |

#### S03 Helper 安装与冷启动发射（产品 lane，mint socket）

| 项 | 内容 |
|---|---|
| 符号 | `doStart (u7)`、`mintBrokerSocketPath (Xu)`、`brokerRuntimeDir (Qu)`、`pruneStaleBrokerSockets (cMe)`、`createTransportReservation`、`buildHelperOpenArgs (zN)`、`openHelperApp ($Me)`、`sanitizeHelperLaunchEnv (t9)`、`createLaunchServicesLauncher (e9)`、`assertHelperUnchangedBeforeLaunch` |
| 证据 | app.asar `out/host/index.js:110`（zN/$Me/OMe/t9/jMe/zMe/e9 常量区）、`:108`（vQ/SQ/dm/Xu/Qu/cMe）、`:120`（doStart/u7）；`out/host/chunk-N4BDK3A6.js:64`（main env 白名单 JI）；官方 Helper 发射向量客户端对照 node-repl-host dist `server.js:83950-84005`（buildHelperOpenArgs）、`:121815-121846`（launchHelperApp）；开源 `packages/zcode-cua/broker-server.js:195` 为空壳 stub（完整实现仅在 app bundle 与 Helper SEA） |
| 语义 | socket=mint 随机 `broker-<randomBytes(8).hex>.sock`（darwin 于 `/tmp/zcode-cua-<uid>`，XDG_RUNTIME_DIR 优先），24h 过期清扫；`.host-reservation`+`<socket>.pending` 双文件防抢占；发射向量：`['-n','-g',app,'--args','--socket',path,('--version',v)?,('--expected-app-bundle-path',p)?,('--controller-variant',variant)?,('--disable-cps-activation','1')?,('--disable-multi-cursor-overlay','1')?,(guard 校验后 '--broker-launch-deadline-epoch-ms',ms,'--broker-launch-cancel-file',file),'--exit-log',exitLog\|\|socket+'.exit.log',('--launcher-pid',pid)?,('--allow-unsigned-launcher-local-dev')?(dev),('--allow-external-broker-client-local-dev')?(dev),('--ghost-cursor-overlay')?,('--background-mode')?,('--pip-mode')?,('--pip-live-probe')?,('--ghost-cursor-capture')?]`；open 前 fs 快照比对，launch env 白名单仅 HOME/TMPDIR/TMP/TEMP/USER/LOGNAME/SHELL/TERM/LANG/LC_*/__CF_USER_TEXT_ENCODING/ZCODE_CUA_PIP_DEBUG 且强制 PATH=/usr/bin:/bin:/usr/sbin:/sbin；guard 文件 deadline=now+healthTimeout+5s slack |
| 交接物 | argv + 白名单 env 经 LaunchServices → Helper（S04）；guard 由 Helper beforeListen 消费，sentinel 正则 `^\.broker-launch-cancel-<uuid>\.sentinel$` |

#### S04 Helper main 启动门与特殊模式

| 项 | 内容 |
|---|---|
| 符号 | `main`、`isAccessibilityPermissionRequestMode`、`isScreenRecordingPermissionRequestMode`、`isScreenRecordingPreflightMode`、`shouldCancelHelperPermissionRequest`、`resolveHelperRuntimeVersion`、`shouldCancelCuaHelperBrokerLaunch`、`isSafeCuaHelperBrokerLaunchGuard` |
| 证据 | 官方 Helper 二进制（`/Applications/ZCode.app/Contents/Resources/cua-helper/ZCode Computer Use.app/Contents/MacOS/ZCode Computer Use`）off≈86532980-85338949（权限模式）、off≈86553306-86554947（socket/version/bundle path 解析）、off≈85317985-85321439（launch guard）；客户端 guard 铸造 dist:83830-83990、我仓还原 `packages/zcode-cua/src/broker/server/helper-launcher.ts:118-257` |
| 语义 | 最先检查一次性授权模式（`--permission-request accessibility\|screen_recording`→native 提权→stdout JSON→退出；`--permission-preflight`+result-file 落盘）；socketPath=`--socket` ?? env `ZCODE_CUA_PERMISSION_BROKER_SOCKET` ?? `resolveBrokerSocketPath()`，全无 stderr `"ZCode Computer Use requires --socket <path> (or ZCODE_CUA_PERMISSION_BROKER_SOCKET)"` + exit 2；guard 复检环：单边/重复/不安全守卫一律按取消（静默 return），sentinel 须 realpath 于 socket 目录 `.launch-cancel/`；客户端拒绝铸造窗口 >300000ms 的守卫并安排 deadline+5s sentinel 清理 |
| 交接物 | `{socketPath, version(SEA 内嵌 3.18.2 优先), expectedAppBundlePath, 能力位}` → S05；`--background-mode`→`native.preventActivation()`、`--pip-live-probe`→Helper 自置 `ZCODE_CUA_LIVE_NATIVE=1` |

#### S05 Helper socket 安全校验与单实例锁

| 项 | 内容 |
|---|---|
| 符号 | `ensureSocketDirectory`、`assertCurrentUserOwner`、`unlinkStaleSocketIfSafe`、`canConnectToExistingSocket`、`lockHolderIsDead`、`useSocketLock` |
| 证据 | 官方 Helper 二进制 off≈85221747-85233073；运行痕迹 `/tmp/zcode-cua-502/` 目录清单（228 份 mint 形态 exit log，据 Helper 生命周期侧） |
| 语义 | `mkdir(dirname,0700)`→stat→属主非当前 uid 抛 `"refusing to use broker path not owned by current user"`→chmod 0700；单实例 `open(<socket>.lock,'wx',0600)` 写 pid，EEXIST→`kill(pid,0)` 探活（ESRCH/不可解析视为死锁残留→unlink 重试一次），仍活抛 `"another Computer Use Helper instance already holds the broker lock"`——O_EXCL 锁文件+pid 探活实现，非 flock(2)；残留 socket 删除前属主复查、非 socket 节点拒绝（`"refusing to remove non-socket broker path"`）、200ms 探活可连则抛 `"permission broker socket is already in use"`；listen 后 chmod socket 0600 |
| 交接物 | `<socketPath>`+`<socketPath>.lock` → net server listening；stdout `{ready:true, socket}` |

#### S06 Helper launcher 签名门与监听就绪

| 项 | 内容 |
|---|---|
| 符号 | `isLauncherTrustedZCode`、`parseLauncherPid`、`resolveZCodeLauncherCodeRequirement`、`startLauncherLivenessWatchdog`、`isUnsignedLauncherLocalDevAllowed`、`isUnauthenticatedLocalDevAllowed`、`isExternalBrokerClientLocalDevAllowed`、`helperLocalDevAuthorization` |
| 证据 | 官方 Helper 二进制 off≈86557084-86558603（launcher 校验）、off≈85660141-85660423（dev 授权）、off≈85324911 区（requirement 构造）、off≈86547672 起（watchdog）；运行痕迹 `/tmp/zcode-cua-502`（212 条 `"--launcher-pid did not verify as a code-signed ZCode process"` 拒启） |
| 语义 | `--launcher-pid` 给定且非 dev 逃逸时：requirement=`anchor apple generic and (identifier "dev.zcode.app" or identifier "dev.zcode.app.preview") and certificate leaf[subject.OU] = "8A5X4JJ39T"`（dev runtime 可 `ZCODE_CUA_LAUNCHER_BUNDLE_ID`/`ZCODE_CUA_HELPER_TEAM_ID` 覆盖，值须 `^[A-Za-z0-9.-]+$`），`native.verifyProcessCodeSignature` 不过即 exit 2。dev 逃逸矩阵：三条逃逸全部要求 SEA 内嵌 `allowUnsignedLauncherLocalDev`+授权主体 kind=zcode_helper（bundle_id 与签名标识双命中）；官方发布 SEA 内嵌 false → 三逃逸不可达（我仓 dev SEA 为 true，见附录 B） |
| 交接物 | 通过后 runHelper；该 pid 同交 5s launcher-liveness watchdog（EPERM 视为活），launcher 死→graceful shutdown |

#### S07 host 健康验证链与 transport 发布

| 项 | 内容 |
|---|---|
| 符号 | `probeHelperHealth (D)`、`brokerExchange (M)`、`verifyLiveProcessIdentity (t7)`、`resolveCuaHelperLiveCodeRequirement (lNe)`、`mintRandomSecret (r7)`、`resolveDevBrokerCredentialsFilePath (wNe)`、`reservation.publish()` |
| 证据 | app.asar `out/host/index.js:119-120`（t7/lNe/doStart 内联 bundle id 比对）、`out/host/chunk-NTRLNFQR.js:6`（M/D/H probeHelperHealth/brokerExchange）；dev 凭据落盘 i7 |
| 语义 | 轮询探活（5s 总/100ms 间隔/1s 单试）：连 unix socket 先发 `{id:0,method:'authenticate',params:{}}`（Helper code-signature peer 门）再发 `broker_info` 取 result.bundle_id+pid；bundleId≠expected（默认 `dev.zcode.cua-helper`）→terminate+unexpected_bundle_id；live 身份核验：lsof 解析 socket 属主唯一且==reportedPid → codesign 要求串（`anchor apple generic and identifier "dev.zcode.cua-helper" and certificate leaf[subject.OU]="8A5X4JJ39T"`；adhoc dev 仅允许 `dev.zcode.cua-helper.dev`）→ 进程宿主路径在 `<app>/Contents/MacOS` 之下 → 复核 socket 属主未变；全过清 guard、publish `.pending`→正式名；handle 含 32B pluginAuthority；dev 开 `ZCODE_CUA_DEV_EXPOSE_BROKER` 时写 `$ZCODE_HOME/computer-use/run/broker-credentials.json` |
| 交接物 | `handle{socketPath, launchSocketPath, pluginAuthority, helperAppPath, bundleId, pid}` → S08 产品 lane 鉴权/注入；注意 host probe 的 authenticate 载荷为 `params:{}`，与 SDK 客户端恒带 `clientApiVersion:3` 不同（两实现差异，见 S20 注） |

#### S08 agent spawn env 注入（稳定 socket lane + 产品 mint lane）

| 项 | 内容 |
|---|---|
| 符号 | `resolveSpawnEnv`、`resolveBrokerSocketPath (dm)`、`getStableCuaPipeName (QA)`、`createCuaProductMcpServerResolver (w7)`、`isAuthorizedOfficialZCodeCuaPluginServer ($I)`、`injectPermissionBrokerAgentMcpServer (uMe)`、`injectPermissionBrokerConfig (kQ)`、`omitUnbrokeredZCodeCuaAgentMcpServers (IQ)`、`markCuaProductHelperAgentEnvUnavailable (rw)` |
| 证据 | app.asar `out/host/index.js:511`（resolveSpawnEnv）、`:107-108`（Hy/fQ/kQ/uMe/$I/tp/NN/IQ/pMe）、`:120`（w7）；env 白名单 `out/main/chunk-N4BDK3A6.js:64`（JI）、`out/host/chunk-IEBWXNOE.js:64`（WR/TW） |
| 语义 | 【稳定 lane】CUA 启用且 darwin/win32 时写 agent env：`ZCODE_CUA_PERMISSION_BROKER_SOCKET=resolveBrokerSocketPath()`（host env 覆盖或默认 `<runtimeDir>/broker.sock`；win32=进程内 memoize 管道）+ `ZCODE_CUA_PLUGIN_AUTHORITY=randomBytes(16).hex`（每 spawn 新铸）。【产品 lane】对 agent MCP 列表 resolveMcpServers：$I 要求 server env 既有官方 `ZCODE_PLUGIN_ID` 又有 `ZCODE_CUA_PLUGIN_AUTHORITY==handle authority`，uMe 才盖 `--permission-broker-socket` 参数+env socket/marker（mint 路径）；无受权 server 时 IQ 全剥离。SDK 首调懒启动把 Helper 拉在同一条稳定 socket 上（node-repl-host `dist/mcp/server.js:121687`：socketPath=options.brokerSocketPath??resolveBrokerSocketPath({env})）。⚠ 两 lane 的 socket 值表述在四份材料间有冲突，见 C2/C4 |
| 交接物 | agent 进程 env（socket/authority/marker 派生值/launcher pid）→ S09 CLI 捕获 |

#### S09 CLI 启动：env 清洗与凭据捕获

| 项 | 内容 |
|---|---|
| 符号 | `captureZCodeCuaBrokerCredentials (jSr)`、`resolveZCodeCuaBrokerSocket (WEc)`、`isZCodeCuaInternalFeatureEnabled (tpe)` |
| 证据 | `glm/zcode.cjs` 偏移 ~497628/500051（jSr/捕获，两份材料分别给出 ~497628 与 ~500051 两个偏移，均为捕获族）；开源对照 `apps/zcode-cli/packages/bootstrap/src/mcp-config.ts:105-201`、`core/src/runtime/methods/mcp.ts:48` |
| 语义 | CLI 启动即清洗 env 并捕获 socket+`ZCODE_CUA_PLUGIN_AUTHORITY`+marker 为进程内快照；`ZCODE_CUA_PRODUCT_HELPER` gate（0/false/off 关）；历史 token 键 `ZCODE_CUA_PERMISSION_BROKER_TOKEN` 白名单残留但 `resolveZCodeCuaBrokerToken()` 恒 undefined（token 认证模型已换代，见 S20） |
| 交接物 | 捕获快照 → S11 HEc 盖章；`ZCODE_CUA_LAUNCHER_PID` 不在 SANITIZED_RUNTIME_ENV_KEYS，随 env 继承到 node-repl-host 进程供 S24 resolveLauncherPid(env) 使用 |

#### S10 CLI 注册 node_repl MCP server（__zcode-plugin-host 自代理）

| 项 | 内容 |
|---|---|
| 符号 | `qIi(resolveBuiltInNodeReplMcpServers)`、`qbi(createBundledMcpRuntimeConfig)`、`OMt(officialPluginHostPrefixArgs)`、`u0e("__zcode-plugin-host")`、`qMe(isPluginHostInvocation)`、`cot(runPluginHostCommand)`、`KMt(isRetiredCuaMcpServer)` |
| 证据 | `/Applications/ZCode.app/Contents/Resources/glm/zcode.cjs` 偏移 14750666（qIi）、14446713（qbi）、504253（__zcode-plugin-host）、~507400（runPluginHostCommand）；`glm/packages/node-repl-host/dist/mcp/server.js:1-123938`；插件 cache `~/.zcode/cli/plugins/cache/zcode-plugins-official/computer-use/0.6.5/{package.json,.zcode-plugin/plugin.json}` |
| 语义 | browser-use 或 computer-use 任一插件启用且 node-repl-host 存在时构造 stdio server 配置：command=process.execPath，args=[…prefix, server.js 绝对路径]，env 含 `ELECTRON_RUN_AS_NODE=1`、`ZCODE_PLUGIN_ROOT`、`ZCODE_CUA_PLUGIN_ROOT`，timeoutMs=6e5，isolation="workspace"，protocolVersion="2026-07-28"，server 名恒 `node_repl`。SEA 态 prefixArgs=`["__zcode-plugin-host"]`（CLI 以自代理方式 import server.js 并调其 main()）；旧 CUA 直连 server（名 computer-use 或 env 官方 ZCODE_PLUGIN_ID）判 retired 剔除。插件 manifest 只有 skills 键无 mcpServers（package.json 自述 "execution is provided by the shared node_repl host"） |
| 交接物 | stdio MCP server 配置 + 插件 rootPath env → S11 补凭据 → agent MCP 连接器 |

#### S11 凭据盖章与启动门（五键）

| 项 | 内容 |
|---|---|
| 符号 | `injectCuaCredentialsIntoNodeRepl (HEc)`、`injectZCodeCuaBrokerMcpServers (VEc)`、`isRetiredCuaMcpServer (KMt)`、`resolveZCodeCuaBrokerRefreshMarkerPath (Hy)`、`assertCapturedBrokerLaunchIsAuthorized (r0s)`、`pRt`（过期 authority 比对） |
| 证据 | `glm/zcode.cjs` 偏移 ~14488228/13355103（HEc 一族；另一份材料给出 14486900-14489100 区间）；`__zcode-plugin-host` 门 ~507400；开源对照 `bootstrap/src/app/built-in-node-repl.ts:27-56` |
| 语义 | 连接 MCP 时对受信集（stdio 且 env.ZCODE_PLUGIN_ID=官方 id，或 builtin node_repl）盖章五键：SOCKET、REFRESH_MARKER（**勘误 2026-11-18：官方 HEc 为条件注入**——captured.refreshMarker||env 存在才注（zcode.cjs 偏移 14488046），CLI 全程零派生；值恒 `${socket}.permission-refresh.json` 的 Hy 派生只在 host 侧产品 mint lane，原文误将其归到 CLI HEc）、PLUGIN_AUTHORITY、`ZCODE_CUA_NODE_REPL_HOST="1"`、`ZCODE_PLUGIN_ID="computer-use@zcode-plugins-official"`。启动门 r0s：带 broker 凭据启动 plugin-host 时必须 `ZCODE_PLUGIN_ID=官方插件` 且 `ZCODE_CUA_NODE_REPL_HOST==='1'`，否则报错 `"Captured ZCode CUA broker credentials may only launch the trusted shared node_repl host"`；plugin:computer-use:computer-use 形态的过期 authority 由 pRt 比对捕获值判 untrusted |
| 交接物 | 五键 env → node_repl 子进程（S12） |

#### S12 node_repl main()：runtime 捕获与 znrc broker 装配

| 项 | 内容 |
|---|---|
| 符号 | `main`、`captureComputerUseRuntimeFromEnvironment`、`createComputerUseRuntime`、`createNodeReplMcpRuntime`、`createNodeReplCuaBroker`、`createNodeReplCallLedger`、`BrokerClient` |
| 证据 | `dist/mcp/server.js:123908-123915`（捕获；调用点 :123865、缺省回退 :123696）、`:121680-121779`（createComputerUseRuntime）、`:123692-123698`（runtime 装配）、`:123107-123140`（createNodeReplCuaBroker）；切段对照 `upstream/zcode-cua-0.6.5.index.js:44889-44897`、`:6811-6843`、`:38495-38610` |
| 语义 | `env.ZCODE_CUA_PERMISSION_BROKER_SOCKET?.trim()` 空→返回 undefined（CUA 整体不可用，不铸 socket；上游注释：Worker env 继承自 process.env 会拿空值，故主线程先捕获、Worker 只收二次 token）。BrokerClient 字段：warmup=resolveWarmupConfig()（DEFAULT_WARMUP_DEADLINE=2s、BACKOFF_BASE=150ms、BACKOFF_CAP=750ms、RPC_DEADLINE_CAP=45s）、claimPromise（broker_info 认领缓存）、refreshGate/refreshCheck、ensureBrokerCooldownUntil；`ensureBrokerAvailable ?? (()=>ensureStandaloneHelperLaunched(socketPath,env))`。session 池 key=[workspaceKey\|\|workspaceIdentity\|\|workspacePath, remoteSessionId\|\|__local__, sessionId] 用 \0 连接，池上限 128；znrc broker 监听 POSIX `$TMPDIR/znrc-<uuid>.sock` 或 win32 `\\.\pipe\zcode-node-repl-cua-<uuid>`，unref |
| 交接物 | 单工具 js 的 MCP server + cuaRuntime + ledger + znrc socket，等待 R2 |

### 运行期（S13–S25）

#### S13 用户意图 → skill → 模型写码

| 项 | 内容 |
|---|---|
| 符号 | skill 文档面 `TOOL_NAMES`、SDK 面 `cua.computer`、`BRIDGE_SYMBOL`、`setupComputerUseRuntime` |
| 证据 | skill：`~/.zcode/cli/plugins/cache/zcode-plugins-official/computer-use/0.6.5/skills/computer-use/SKILL.md`（本会话技能清单可见该路径；0.6.5 文档面 14 工具，切段:40407-40428）；SDK：`scripts/computer-use-client.mjs:27`（BRIDGE_SYMBOL=Symbol.for("zcode.node-repl.computer-use-bridge")）、`:891-940`（setupComputerUseRuntime，NOT_READY 客户端重试：仅 retryable、possibly_sent 绝不重放） |
| 语义 | 用户说"用电脑控制…"→skill 指导模型调 node_repl 的 js 工具写 JS；代码经 `cua.computer` SDK 面消费 Symbol.for 桥。「30 工具」是 0.6.3 时期 SKILL.md 文档面（docs/cua-restoration-manifest.md:68），0.6.5 注册面与文档面均为 14（observation 3+pointer 3+keyboard 4+semantic 1+paste 1+runtime 2：list_apps/list_windows/get_app_state/left_click/scroll/left_click_drag/type/set_value/select_text/key/perform_action/paste/request_access/stop_computer_control） |
| 交接物 | MCP tools/call 帧 `{name:'js', arguments:{code, timeout_ms, title}}` + `_meta['com.zcode/request-context']` → S14 |

#### S14 tools/call 处理：requestMeta + ledger 签发 + Worker 派发

| 项 | 内容 |
|---|---|
| 符号 | `requestMetaFor`、`createNodeReplCallLedger`、`ledger.open/close`、`executeJsInWorker` |
| 证据 | `dist/mcp/server.js:122809-122829`（ledger）、`:123746-123793`（open/close 生命周期）、`:123804-123811`（workerData）、`:44955-44964`（切段 requestMetaFor） |
| 语义 | 主线程提取 requestMeta（session_id/turn_id/trace_id/span_id/parent_span_id/client_mode/delivery_kind，缺省 desktop-continuous）；`ledger.open(callMeta)` 签发 randomBytes(32) hex token，tools/call finally 里 `close()` 作废；`executeJsInWorker` 把 `{code, kind, requestMeta, syncTimeoutMs, cuaBroker:{socketPath:<znrc>, token}, browserBroker:{…}}` 塞 workerData——Worker 只拿到二次桥地址+本次 token，不接触 Helper 原始 socket |
| 交接物 | workerData → S15 Worker |

#### S15 Worker：NodeReplSession + Symbol.for 桥注入

| 项 | 内容 |
|---|---|
| 符号 | `isWorkerCallData`、`createInProcessNodeReplExecutor`、`NodeReplSession`、`injectedGlobals`、`createComputerUseBridgeGlobals`、`NODE_REPL_CUA_BRIDGE_SYMBOL` |
| 证据 | `dist/mcp/server.js:123649-123669`（bridge globals）、`:123018-123050`（injectedGlobals 注入）、`:123884-123906`（Worker 入口） |
| 语义 | Worker 建 NodeReplSession，injectedGlobals 注入 `{[Symbol.for("zcode.node-repl.computer-use-bridge")]: bridge}`；bridge 提供 `{documentationRoot, assertAvailable, call(method,input)}`——CUA capability 的唯一入口；generation 失配（kernel reset 后 binding stale）/runtime_scope=subagent/无 broker 时 assertAvailable 硬拒 |
| 交接物 | JS cell 内可调的 bridge → S16 |

#### S16 模型代码 bridge.call → znrc 帧发送

| 项 | 内容 |
|---|---|
| 符号 | `bridge.call`、`assertAvailable`、`sendCuaBrokerRequest` |
| 证据 | `dist/mcp/server.js:123052-123089`（sendCuaBrokerRequest）、`:123020-123051`（bridge） |
| 语义 | 单连接单帧 `{id: randomUUID, token, method, input}\n`（请求上限 MAX_REQUEST_BYTES2=1MiB），AbortSignal 竞速，响应上限 32MiB；成功后 assertActive 再查一代内核，responseMeta merge 回 session |
| 交接物 | znrc socket 帧 → S17 |

#### S17 znrc broker：token 鉴权 + 上下文重建 + runtime.execute

| 项 | 内容 |
|---|---|
| 符号 | `handleSocket2`、`ledger.resolve`、`requestContext`、`readPrimaryAppIdentity` |
| 证据 | `dist/mcp/server.js:123142-123190`（handleSocket2）、`:123192-123240`（requestContext）、`:123107-123140`（broker） |
| 语义 | 每连接读一行 JSON；`ledger.resolve(payload.token)` 鉴权失败抛 not authorized；会话上下文一律从账本条目的 requestMeta 重建（缺 session_id/workspaceKey 抛错），**不采信 Worker 发来的任何 context**（上游 MR !3207 评审 CR-01：防 worker_threads.parentPort 冒充）；subagent 兜底再拒；`entry.facts.computerUse=true` 在鉴权后、subagent 检查前记（拒绝也算尝试）；随后 `runtime.execute({toolName: payload.method, arguments: payload.input, context, signal})` 直接适配进内部 MCP handler；回帧 `{id, ok:true, result}` 或 `{id: requestId??null, ok:false, error: message}` |
| 交接物 | execute 调用 → S18 |

#### S18 runtime 会话与工具策略层（withActionPolicy）

| 项 | 内容 |
|---|---|
| 符号 | `withActionPolicy`、`KillSwitch`、`InputHoldRegistry`、`ActionSettler`、`sessionOperationHooks`、`runWithSession`、`KILL_SWITCH_EXEMPT`、`cleanupStdioSession`、`cancelHeldKeys`、`TOOL_REGISTRY_MAP`、`createSession`、`REMOVED_TOOL_GUIDANCE` |
| 证据 | `dist/mcp/server.js:117284-117360`（withActionPolicy）、`:115737-115814`（KillSwitch/InputHoldRegistry）、`:115624-115730`（ActionSettler）、`:117264-117267`（豁免面）、`:119909-119936`（cleanupStdioSession）；切段:40407-40428/40460-40560/44198/44887-44990 |
| 语义 | 子代理请求直接拒（SUBAGENT_COMPUTER_USE_UNAVAILABLE）；非豁免工具（豁免=request_access+stop_computer_control）先 `killSwitch.ensureRunning()`（stop_computer_control 置位后所有 CUA 工具硬拒 ControlStopped）；`controllerLease.ensure`（busy 软错 controller_busy）；`runWithSession`（AsyncLocalStorage）+`runWithPipToolRequestContext`+broker cancel signal；动作前 `settler.wait(settleKey)`（T1 输入成功后 defer，deadline=now+300ms 只推不退；settleObservation 300ms 快路径+指纹两次一致/5s 上限）；不可用异常折叠为 CUA_NOT_READY envelope；未知工具名回 REMOVED_TOOL_GUIDANCE（open_application 已删） |
| 交接物 | 受控 handler 调用 → S19 BrokerClient.call |

#### S19 BrokerClient.call：claim 认领

| 项 | 内容 |
|---|---|
| 符号 | `call`、`claim`、`claimPromise`、`resolveWarmupConfig`、`PermissionBrokerRefreshGate` |
| 证据 | `dist/mcp/server.js:115286-115390`（claim :115352-115378；构造器 :115317-115332）；切段:38583-38601 |
| 语义 | `call()` 先 `await this.claim()`——一次性 broker_info 探针（成功缓存、失败吞掉并清缓存重试），成功即解除 Helper 90s startup-claim watchdog（BUG-1 修复注释：watchdog 仅认成功服务且 flush 的 broker_info 响应，不认 authenticate；否则外部拉起的 Helper 90s 自灭）；refreshGate.waitUntilClear 返回 true（观察到 marker）即 `claimPromise=undefined` 作废认领 |
| 交接物 | 认领完成后 → invoke（S20） |

#### S20 per-call 连接：peer 预检 + authenticate 帧 + 业务帧

| 项 | 内容 |
|---|---|
| 符号 | `invoke`、`computeAbsoluteDeadline`、`boundedHoldDuration`、`businessResponseTimeout`、`PermissionBrokerClient`、`defaultPeerCredentialChecker`、`callBroker`、`callWithWarmupRetry`、`ensureBrokerForRetry`、`CUA_BROKER_IPC_VERSION` |
| 证据 | `dist/mcp/server.js:115391-115505`（invoke :115420-115468；ensureBrokerForRetry :115470-115481）、`:114970-115060`（callWithWarmupRetry）、`:114963-114969`（computeAbsoluteDeadline）、`:113988-113993`（常量）、`:114288-114420`（wire 客户端）；切段:38174-38251/38618-38687/37380-37437/37544-37560 |
| 语义 | timeoutMs 缺省 read=5s/action=30s；绝对期限=now+RPC cap 45s+hold 展宽（hold_key/hold_key_to_app duration 夹 [0,30]s）与外层取 min；重试窗=min(warmup 2s, timeoutMs)；每次调用新建 PermissionBrokerClient：connect 后先 `peerChecker.verifySocketPeer`（socket 属主=euid 或 root 且非世界可写；win32 管道须 `\\.\pipe\zcode-cua-helper-` 命名空间；逃逸需双 dev env）再发首帧 `authenticate{id:0, params:{clientApiVersion:3, …authenticateParams}}`（node_repl 链不传身份字段，载荷仅 clientApiVersion）；业务帧 id 从 1 单调递增；delivery state not_sent→possibly_sent 分类，socketPath 从错误文案脱敏为 `<socket>`。注：host probe（S07）authenticate 载荷为 `params:{}`，为另一实现的差异 |
| 交接物 | broker socket 帧 → S21/S22；`CUA_BROKER_IPC_VERSION=3`（Helper off≈85211775 与切段:37437 双侧一致） |

#### S21 Helper 连接级 peer 验证三道门 + 身份/角色解析

| 项 | 内容 |
|---|---|
| 符号 | `createPeerVerifier`、`resolveCuaPeerTeamRequirement`、`resolvePinnedTeamId`、`resolveResponsibleOrParentPid`、`verifyPeerCodeSignature`、`peerCodeSigningSummary`、`handleAuthenticate`、`parseConnectionIdentity`、`markConnectionAuthenticated`、`peerPresentationEligible` |
| 证据 | 官方 Helper 二进制 off≈85656184-85660102（createPeerVerifier）、off≈85324911-85326500（requirement/presentation）、off≈85211775（IPC 版本）、off≈85213322（parseConnectionIdentity）、off≈85240262-85243052（handleAuthenticate） |
| 语义 | 每条新连接（acceptingRequests=false 直接 destroy）：① fd→native.getPeerCredentials{uid,pid,auditToken}，取不到拒（`"peer credentials unavailable; rejecting"`）；② uid≠当前 uid 拒；③ dev 放行分支（仅 --allow-external-broker-client-local-dev 且 SEA policy 允许）免签直放；④ auditToken→verifyProcessCodeSignatureWithAuditToken（OU=8A5X4JJ39T，dev 可 TEAM_ID 覆盖）；⑤ resolveResponsibleOrParentPid（responsible 优先退 parent）须 >1 且≠自身且父进程签名通过（LaunchServices 归责链与 TCC 一致的双道门）。authenticate：clientApiVersion 为安全整数且 >3 → version_mismatch（附 closeAfterWrite）；否则解析身份 {client_type∈{zcode_cua_mcp,legacy,anonymous} 缺省 legacy, workspace_key, session_id, thread_id, connection_id→credentialId}，markConnectionAuthenticated(role=tool\|presentation)；presentation 角色仅 peerVerdict 经 peerPresentationEligible（identifier∈{dev.zcode.app,dev.zcode.app.preview} 或双逃逸或血缘链含 launcherPid）授予；未认证先行业务请求→not_authorized `"broker requires authenticate as the first request"`；presentation 连接调工具方法或 tool 连接调 pip_session_* → not_authorized |
| 交接物 | conn.authenticated/identity/connectionId(randomBytes(8).hex，日志 callId 前缀) → S22 |

#### S22 帧协议、controller 仲裁与原生执行

| 项 | 内容 |
|---|---|
| 符号 | `parseRequestLine`、`dispatchRequest`、`errorResponse`、`errorResponseFromException`、BrokerError 工厂族、`READ_ONLY_BROKER_METHODS`、`BROKER_METHODS(43)`、`isReadOnlyBrokerMethod`、`isPipSessionBrokerMethod`、`admitControllerAction`、`createBrokerInfo` |
| 证据 | 官方 Helper 二进制 off≈85208843-85211775（parseRequestLine/ok/errorResponse）、off≈85242028（dispatchRequest）、off≈85183157-85187831（BrokerError/方法表）、off≈86548021 区（createBrokerInfo）；客户端 dist:114100 区（MAX_FRAME_BYTES/hold 展宽） |
| 语义 | 换行分隔 JSON 帧：请求 {id:非负安全整数, method, params}，响应 {id, ok:true, result} 或 {id, ok:false, error:{code, message, details?}}；服务端行上限 16MiB（DEFAULT_MAX_LINE_BYTES），只读方法默认 15s 软超时（code=timeout）；客户端帧上限 64MiB。READ_ONLY 19 方法（broker_info/controller_status/request_access/input_permission_status/screen_capture_status/screen_capture_probe/supports_accessibility/permission_status/list_applications/application_info/list_windows/capture_app/element_at_point/read_element/is_focus_steal_prevented/pip_is_running/pip_clear_dismissed/pip_session_handshake）免 controller 仲裁；全方法 43（v3.1 从 49 删 6 个 pip_live_probe_* 留墓碑注释）；非只读、非 controller_takeover/stop 先过 admitControllerAction（controller lease——与 S18 客户端侧 lease 呼应的两级仲裁）。BrokerError 细分码：permission_denied/not_authorized/controller_busy/element_unavailable/not_settable/not_selectable/action_unavailable/foreground_required/launch_failed；未知方法 method_not_found。broker_info 返回 {bundle_id, display_name, permission_mode:"product", version, platform, authorization_subject?}。实际动作经 ax_native.node（AX 树，元素上限 ZCODE_CUA_MAX_ELEMENTS）/PiP/ghost cursor 执行 |
| 交接物 | 响应帧 {id, ok, result} → S23 |

#### S23 结果回传链

| 项 | 内容 |
|---|---|
| 符号 | `handleSocket2` 回帧、`assertActive`、`sendCuaBrokerRequest` 校验、`toMcpRunResult`、`acceptWindowsOperationResult` |
| 证据 | `dist/mcp/server.js:123142-123190`（回帧）、`:123052-123089`（三重校验）；win32 结果剥离见切段 invoke 描述（win32 注 windows_operation_context、回包剥离 evidence/associations 内部字段） |
| 语义 | Helper 响应帧 → 客户端 invoke 返回 → callBroker 外围收尾（PiP session context/hold_key 与全局 action 队列互斥）→ znrc 回帧 {id, ok:true, result} → Worker bridge assertActive（再查一代内核）→ id 匹配+ok===true+result 非空 三重校验 → responseMeta merge → JS cell 返回值 → tools/call finally ledger.close(token) → MCP 工具结果 content → 模型。facts（computerUse/cuaApps）由主线程账本独写，`toMcpRunResult(run, call.facts)` 收尾 |
| 交接物 | 模型可见的工具结果 → 下一轮对话 |

#### S24 失败面：warmup 重试环 + 懒启动复活 + CUA_NOT_READY 信封

| 项 | 内容 |
|---|---|
| 符号 | `callWithWarmupRetry`、`computeAbsoluteDeadline`、`ensureBrokerForRetry`、`ENSURE_BROKER_COOLDOWN_MS`、`ensureStandaloneHelperLaunched`、`launchHelperApp`、`buildHelperOpenArgs`、`ensureWindowsHelperForked`、`resolveLauncherPid`、`standaloneHelperCandidatePaths`、`notReadyResultForException`、`REASON_BROKER_NOT_ACCEPTING`、`PermissionBrokerError` |
| 证据 | `dist/mcp/server.js:113994-114140`（reason 常量与文案）、`:114970`（重试环）、`:115285-115500`（cooldown）、`:121686-121687`（默认钩子）、`:121790-121893`（懒启动/launchHelperApp :121812-121850/ensureWindowsHelperForked :121852-121893）、`:83950-84032`（buildHelperOpenArgs）、`:114017-114082`+`:117339-117343`（CUA_NOT_READY 信封）；切段:38180-38251/38652-38687/45000-45106/7152-7246；运行证据 /tmp/zcode-cua-502 的 mint exit log 与 idle/claim-timeout 痕迹 |
| 语义 | 仅对 code=broker_unavailable 且 request_delivery_state=not_sent（possibly_sent 立即重抛绝不重放——防重复点击/输入）重试：attempt++ → onUnavailable()（返回 true 记 launchInFlight）→ refreshCheck（marker 栅栏）→ stopAt = refreshObserved\|\|launchInFlight ? 绝对期限 : min(绝对期限, 2s) → 指数退避 150ms×2^(n-1) 封顶 750ms。ensureBrokerForRetry：5s 冷却内只真正拉起一次（LaunchServices 单实例 flock 重复 open 纯浪费），冷却期返回 true 展窗；钩子异常吞掉由重试环给出真实错误。ensureStandaloneHelperLaunched：win32 读 ZCODE_CUA_WIN_HELPER_RECIPE JSON{command,entryPath,root,addonPath,commandEnv,hostPid}（缺字段静默放弃）detached spawn（env 注 ZCODE_CUA_HELPER_ADDON+ELECTRON_RUN_AS_NODE=1）；darwin 有 ZCODE_CUA_BUNDLED_HELPER_APP_PATH 走安装器 ensureInstalled 后懒启动，否则候选 `~/.zcode/computer-use[/dev\|/preview]/…app` 首个存在者；launchHelperApp 复用 buildHelperOpenArgs（pipMode+ghostCursorOverlay 恒 true；dev runtime 成对补 --allow-unsigned-launcher-local-dev/--allow-external-broker-client-local-dev；--launcher-pid=resolveLauncherPid(env) 读 ZCODE_CUA_LAUNCHER_PID 缺省 process.pid；exit-log 按天 jsonl）。CUA_NOT_READY 四类 reasonCode：broker_not_accepting（"starting up … Retry the same tool call after a brief wait"，retryable=true）/broker_response_ambiguous（retryable=false 禁自动重放）/permission_refresh_in_progress（true）/permission_refresh_invalid（false）；另有 caller_timeout/restart_deferred_active_turn 可重试 |
| 交接物 | Helper 进程（监听同一 socketPath）→ 重试环下一轮连接成功 → 回 S23 正常回传 |

#### S25 生命周期与轮换（横切）

| 项 | 内容 |
|---|---|
| 符号 | `DEFAULT_STARTUP_CLAIM_TTL_MS=90000`、`markClientClaimed`、`reserveClientClaimWrite`、`settleClientClaimWrite`、`onStartupClaimTimeout`、`idleExit`、`noteActivity`、`scheduleIdleCheck`、`startLauncherLivenessWatchdog`、`terminateHelperPid`、`runTerminationSequence`、`signalHelperIfStillOwned`、`readHelperPidEvidence`、`restartAfterPermissionGrant (k)`、`beginTransportPreservingRestart`、`readLiveHelperTuple (P)`、`helperTupleChanged (C)`、`reconcileRecoveredHelper (_)`、`publishCuaBrokerRefreshMarker (fQ)`、`completeRefreshMarkerAfterTransportRetired`、`launchStandaloneCuaHelperForStatus`、`pruneHelperLogs` |
| 证据 | app.asar `out/host/index.js:120`（stop/terminate/restart 族）、`:113`（C9）、`:116`（j9）；官方 Helper 二进制 off≈86547672-86548021（claim watchdog）、off≈85218388-85219353（claim write 仲裁）、off≈85238230-85239000（claim-window-closed 文案）、off≈85215354-85226000（idle）、off≈86541193-86548984（exit-log shim/prune）；运行痕迹 `~/.zcode/computer-use/logs/zcode-cua-helper-2026-11-17.jsonl`（claim-timeout 全链）与 `/tmp/zcode-cua-502`（228 份 tally：212 拒启+12 SIGTERM+claim-timeout+idle）；开源对照 `packages/services/src/node.ts:1116-1204、1975-2048` |
| 语义 | **claim**：90s watchdog，解除条件=第一个成功服务且真正 flush 回客户端的 broker_info 响应（authenticate 只触发独立信号不解锁）；超时 `"ZCode Computer Use was not claimed within 90000ms; self-terminating to avoid an orphaned permission subject"` → stopEventually("startup-claim-timeout")（此后 broker_info 改报 not_authorized "broker startup claim window has closed"）→ exit(0)。**idle**：仅 launcherPid===null 挂接 idleExit{timeoutMs:3e5, pollMs:1s, reason:"idle_timeout_reached"}，busy=connections>0\|\|now-idleSince<timeout，零连接满 300s exit(0)；noteActivity 实际调用点 3 处（连接建/关/ping），官方客户端每调用一条连接故行为等价。**launcher-liveness**：5s kill(pid,0)（EPERM 视为活），launcher 死→graceful shutdown（terminal drain+cancel native holds+释放 Electron pointer hold）。**host 侧终止**：terminateHelperPid 单飞（同 pid 串行），SIGTERM 等 1s→仍活且允许 SIGKILL 再等 1s（权限刷新场景 allowSigkill=false）；signalHelperIfStillOwned 发信号前重读 pid 证据（state unknown/helper/unrelated，pid 已不像 Helper 则跳过告警防 pid 复用）。**权限刷新**：restartAfterPermissionGrant 按 grant id 串行（记忆 64 条），保传输重启复用旧 socket+发布 refresh marker，旧 transport 退役后删标记，start() 幂等收尾。**恢复**：markCuaProductHelperAgentEnvUnavailable（pendingGeneration 记账）/reconcileRecoveredHelper 循环复核 readLiveHelperTuple。**日志**：SIGTERM/SIGINT→`"<sig> received…"→"drain complete → process.exit(0)"`，graceful 上限 8s；exit-log shim JSON 行转记录，7 天修剪。设置页 launchStandaloneCuaHelperForStatus：稳定 socket、不带 --launcher-pid/--pip-mode、exit-log=.settings.exit.log、必带 --ghost-cursor-overlay |
| 交接物 | 生命周期事件 → S24 复活链与 S07/S08 host 探活/注入 |

---

## 3. contractKeys 总表（去重合并）

四份材料的契约键去重合并。「冲突」列指向第 4 节矛盾编号。写入方/读取方为材料原文转引；`()` 内为材料使用的混淆符号名。

### 3.1 env 键（跨进程契约）

| 键 | 写入方 | 读取方 | 关键语义 | 冲突 |
|---|---|---|---|---|
| `ZCODE_CUA_PERMISSION_BROKER_SOCKET` | host resolveSpawnEnv（agent env）；CLI HEc（node_repl server env）；host uMe（受权 plugin server env，产品 lane） | Helper main（--socket fallback）；node_repl captureComputerUseRuntimeFromEnvironment（server.js:123909）；客户端 resolveBrokerSocketPath；defaultPeerCredentialChecker | Helper broker socket 路径；缺失即整个 CUA runtime 不构造 | **C2、C4** |
| `ZCODE_CUA_PERMISSION_BROKER_REFRESH_MARKER` | env：host kQ/uMe + CLI HEc（官方条件注入；Hy 恒派生仅 host mint lane——勘误 2026-11-18）；文件本体：host fQ（JSON {schema:1,kind:permission_refresh,deadlineEpochMs}，缺省 30s 上限 120s，tmp 0600 wx+rename，完成后删除） | BrokerClient PermissionBrokerRefreshGate（切段:38520-38532；server.js:123913） | TCC 权限刷新期间 SDK 等 Helper 轮换的门闩；观察到即作废 claim、重试展窗到绝对期限 | — |
| `ZCODE_CUA_PLUGIN_AUTHORITY` | host resolveSpawnEnv（每 spawn randomBytes(16).hex）；host handle 另有 r7=randomBytes(32).hex（两个 mint 点）；CLI HEc 盖章 | CLI pRt 比对过期 authority；host $I 比对 handle authority；plugin-host r0s 门 | 证明 broker 配置出自可信 bootstrap/host 而非用户配置 | — |
| `ZCODE_CUA_NODE_REPL_HOST` | CLI HEc（值恒 "1"） | CLI plugin-host r0s=assertCapturedBrokerLaunchIsAuthorized | node_repl 宿主标志+凭据移交授权门：带 broker 凭据时必须 ZCODE_PLUGIN_ID=官方插件且本键="1" | — |
| `ZCODE_PLUGIN_ID` | CLI 插件适配器权威写入 server env（v[oO]=t.loaded.id，官方插件另带 ELECTRON_RUN_AS_NODE=1）；CLI HEc 注入 "computer-use@zcode-plugins-official"；插件 manifest 重写器 z$n | host tp/NN/$I；CLI ZMt/GEc/pRt/KMt；模板变量替换 VNs | MCP server 插件归属声明：凭据注入白名单与旧 CUA server 退役判定 | — |
| `ZCODE_CUA_LAUNCHER_PID` | desktop main spawnHostProcess（仅 darwin，String(process.pid)，app.asar 偏移 321882251） | resolveLauncherPid（host OMe / dist:83942-83950 / 切段:7152-7159，>1 整数否则 process.pid）→ --launcher-pid argv；不在 SANITIZED_RUNTIME_ENV_KEYS 随 spawn 继承 | Helper 托管链宿主锚点+签名校验对象；Helper 据此启用 launcher-liveness watchdog 而非 idle 自退 | — |
| `ZCODE_CUA_BUNDLED_HELPER_APP_PATH` | desktop main buildHostProcessEnv（packaged=<resources>/cua-helper/…app；dev+allow-unsigned=env 覆盖或 dev app） | host rfe（安装器 bundled 源）；ensureStandaloneHelperLaunched（server.js:121797；我仓 runtime.js:160） | 存在即走 ensureInstalled 后懒启动（dev 捆绑 .app 刷新链） | — |
| `ZCODE_CUA_HELPER_INSTALL_VARIANT` | desktop main（preview 包注入 "preview"）；用户/dev 显式设置 | host $N/xf→Yy 安装根；doStart --controller-variant；Helper 侧同名逻辑（切段:7218-7229） | stable/preview/dev-desktop/standalone → 安装根子目录 …/computer-use[/dev\|/preview]；缺省 dev runtime→dev-desktop、ZCODE_ENV=test→preview、否则 stable；未知值 null 禁用 | — |
| `ZCODE_CUA_HELPER_ALLOW_UNSIGNED_LOCAL` | 用户/dev shell（packaged main 显式 delete 不写） | hl/isDevMode(MMe)/um/launcher args KI+GI；安装器遇 bundledAppPath 亦删该键 | 本地无签名 Helper 开发逃生门（1/true/on） | — |
| `ZCODE_CUA_HELPER_BUNDLE_ID` | dev 环境（packaged 不消费） | ob/Ra resolveExpectedCuaHelperBundleId（仅 dev runtime） | dev 期望 bundle id 覆盖（打包态恒 dev.zcode.cua-helper；dev+allow-unsigned=dev.zcode.cua-helper.dev） | — |
| `ZCODE_CUA_HELPER_TEAM_ID` | dev 环境 | PDe 期望 team、lNe codesign requirement、Helper resolveZCodeLauncherCodeRequirement/resolvePinnedTeamId（均仅 dev runtime） | dev 覆盖 Team id（默认 8A5X4JJ39T；值须 ^[A-Za-z0-9.-]+$） | — |
| `ZCODE_CUA_LAUNCHER_BUNDLE_ID` | dev 环境（Helper 侧） | Helper helperVerifier（launcher requirement/presentation peer 白名单） | dev 覆盖 launcher identifier（默认 dev.zcode.app\|dev.zcode.app.preview） | — |
| `ZCODE_CUA_PRODUCT_HELPER` | 用户环境（缺省启用） | host M8e/CLI tpe isZCodeCuaInternalFeatureEnabled | 产品 Helper 总开关（0/false/off 关） | — |
| `ZCODE_CUA_DEV_MODE` | dev 环境 | zI/PW isCuaDevModeRequested（切段:6798-6801）→ MMe/hl isExplicitLocalDevOptIn | dev 模式请求（等价 allow-unsigned 门） | — |
| `ZCODE_CUA_DEV_EXPOSE_BROKER` | 用户 dev 环境 | host i7 检测后落盘 `$ZCODE_HOME/computer-use/run/broker-credentials.json`；外部 dev 工具读 | dev 导出 broker 凭据文件 | — |
| `ZCODE_CUA_PERMISSION_BROKER_UNAVAILABLE` | **桌面宿主侧**：host resolveSpawnEnv（win32 recipe 解析失败分支写 "broker_unavailable: …"）；**Helper 侧**：rg 官方 Helper/dev Helper/node-repl dist 均 0 命中，认定仅我仓还原存在 | CLI 诊断（保留 ZCODE_CUA_BROKER_UNAVAILABLE_ENV） | broker 不可用降级标记（win32） | **C1** |
| `ZCODE_CUA_WIN_HELPER_RECIPE` | host resolveSpawnEnv（win32） | ensureWindowsHelperForked（切段:45091-45106；dist:121839-121858） | Windows helper fork 配方 JSON{command,entryPath,root,addonPath,commandEnv,hostPid}；缺字段静默放弃 | — |
| `ZCODE_CUA_HELPER_DOWNLOAD_URL/_BASE_URL/_TIMEOUT_MS/_MAX_DOWNLOAD_BYTES` | 用户/内网环境 | PDe/LDe/$De/SDe 下载器（切段:7497-7592 内网 base 拼装） | Helper zip 下载覆盖（默认 30s/200MB；URL 拼 `<deps>/zcode-cua-helper-<ver>[-/<buildId>]`） | — |
| `ZCODE_CUA_DISABLE_CPS_ACTIVATION` / `ZCODE_CUA_DISABLE_MULTI_CURSOR_OVERLAY` | 用户环境 | KQ/GQ（host）→ buildHelperOpenArgs 对应 argv（值参 1）；cpsActivationDisableRequested server.js:83666 / multiCursorOverlayDisableRequested :83670；切段:6877/6881 | 键盘 bracket 收尾/多光标 overlay kill 开关（1/true/on/yes） | — |
| `ZCODE_CUA_PIP_DEBUG` | 用户环境（经 t9 白名单） | Helper（PiP 调试） | 唯一进入 Helper launch env 白名单的 ZCODE 键 | — |
| `ZCODE_CUA_PACKAGE_SPEC` | （探测旧式 server 配置；plugin 适配器） | host tp/lQ resolvesToZCodeCuaPackage | plugin server 的 zcode-cua 包规格探测键 | — |
| `ZCODE_CUA_PERMISSION_BROKER_TOKEN` | 无（stamped 值恒 undefined；resolveZCodeCuaBrokerToken() 已删） | 白名单 JI/WR/TW/FSr/Dgs 保留；0.6.5 切段 grep 零命中，无实际消费者 | 历史死键：R10 认证模型换代（authenticate 恒 clientApiVersion:3+身份字段）后 token 语义退役 | — |
| `ZCODE_CUA_HELPER_ADDON` | Helper SEA entry 自写 `<app>/Resources/ax_native.node`；win32 fork env 注入（切段:45095） | Helper SEA loadRealNativeAddon；win fork 链 | ax_native.node 原生插件路径 | — |
| `ZCODE_CUA_LIVE_NATIVE` | Helper main（--pip-live-probe 时自置 "1"） | Helper native 层 | PiP live probe 模式标记 | — |
| `ZCODE_PLUGIN_ROOT` / `ZCODE_CUA_PLUGIN_ROOT` | CLI resolveBuiltInNodeReplMcpServers（按启用注入，值=插件 rootPath） | node_repl host 与 computer-use-client SDK（docs 根解析 server.js:123607-123610；sharp require base 切段:40624/40627） | 官方 CUA/browser-use 插件根路径 | — |
| `ZCODE_CUA_HELPER_VERSION` / `ZCODE_CUA_HELPER_BUILD_ID` | 构建期嵌入或 dev 环境 | resolveCuaHelperRuntimeVersion/resolveExpectedCuaHelperBuildId（server.js:84445-84457）；切段:6943 内嵌 pin | Helper 版本/build id 期望（非 dev 缺 buildId 拒绝安装） | **C3** |
| `ZCODE_CUA_BROKER_ALLOW_ANY_PEER` + `ZCODE_CUA_ALLOW_DEV_BROKER` | 开发/测试环境 | defaultPeerCredentialChecker（切段:37380-37422；dist:114173-114180） | 客户端 socket 属主/世界可写预检双逃逸（两键同真才生效；win32 恒要求 zcode-cua-helper 命名管）；**仅客户端，Helper 不读（二进制 0 命中）** | — |
| `ZCODE_CUA_HELPER_ALLOW_UNAUTHENTICATED_LOCAL` | 开发环境 | isUnauthenticatedLocalDevAllowed（Helper off≈85660141） | dev runtime 下完全免认证 broker；仍受 SEA policy+授权主体门 | — |
| `ZCODE_RUNTIME_ENV` / `ZCODE_HOME` / `ZCODE_ENV` / `NODE_ENV` / `__ZCODE_LOCAL_DEVELOPMENT_RUNTIME__` | main buildHostProcessEnv（ZCODE_RUNTIME_ENV/ZCODE_ENV，不下发 NODE_ENV）；用户（ZCODE_HOME） | ue/Wr、pm/No、$N/xf（host/main）；isCuaLocalDevelopmentRuntime 切段:6975-6977、dist:83600 区 | dev 门与安装基座：dev 判定=编译期 define \|\| NODE_ENV!=production 且 ZCODE_RUNTIME_ENV!=production；ZCODE_ENV=test→preview 变体 | — |
| `XDG_RUNTIME_DIR` / `LOCALAPPDATA` / `HOME` | 用户/宿主环境 | brokerRuntimeDir（切段:6825-6843）：$XDG_RUNTIME_DIR/zcode-cua \| %LOCALAPPDATA%/zcode/cua-broker \| darwin /tmp/zcode-cua-<uid> \| ~/.zcode/cua-broker | socket 目录解析 | — |
| `ZCODE_CUA_MAX_ELEMENTS` / `ZCODE_CUA_ELEMENT_CLICK_EVENT_FIRST` / `ZCODE_ALLOW_HOST_SHARP` / `ZCODE_DEBUG` / `INTRANET_MACHINE_HOST` / `ZCODE_DEPS_BASE_URL` / `ZCODE_TARGET_OS` / `ZCODE_TARGET_ARCH` / `ELECTRON_RUN_AS_NODE` | 用户/宿主/构建 | 切段:41087（AX 元素上限）/42698（点击事件优先实验）/40628（cwd sharp）/7489（vendor env）/7497-7592（内网下载）；ELECTRON_RUN_AS_NODE 由 CLI server env 与 win32 fork env 写 '1' | 实验开关、资源上限与内网资产下载参数族 | — |

### 3.2 argv 契约（发射向量 → Helper）

| 参数 | 语义 |
|---|---|
| `--socket <path>` | 必发；缺失且 env 全无则 exit 2 |
| `--version <v>` | 版本覆盖；SEA 内嵌 runtimePolicy.version（3.18.2）优先，SEA 内实际不可达 |
| `--expected-app-bundle-path <p>` | 刚验签的安装 bundle 绝对路径（realpath 消 /var 别名），授权主体诊断与 controllerOwner.helperPath |
| `--controller-variant <stable\|preview\|dev-desktop\|standalone>` | 非法值回落 "standalone" |
| `--disable-cps-activation 1` / `--disable-multi-cursor-overlay` | 值参 1/true/on/yes；native setCpsActivationDisabled/ghostSetMultiCursorEnabled |
| `--broker-launch-deadline-epoch-ms <ms>` + `--broker-launch-cancel-file <path>` | 启动守卫对；sentinel 须匹配 `^\.broker-launch-cancel-<uuidv4>\.sentinel$` 且 realpath 于 socket 目录 .launch-cancel/；到期/存在/畸形/单边/重复/不安全一律按取消 |
| `--exit-log <path>` | 缺省 `${socketPath}.exit.log`；产品链改 logs/zcode-cua-helper-YYYY-MM-DD.jsonl（7 天修剪） |
| `--launcher-pid <pid>` | 产品模式强制 native 签名校验，失败 exit 2；附 5s launcher-liveness watchdog；null 时改 300s idle 自退 |
| `--allow-unsigned-launcher-local-dev` / `--allow-external-broker-client-local-dev` | dev 成对逃逸（前者不连带打开后者）；发布 SEA 内嵌 false 不可达 |
| `--ghost-cursor-overlay` / `--ghost-cursor-capture` / `--pip-mode` / `--background-mode` / `--pip-live-probe` | 能力开关；产品/懒启动链 ghost+pip 恒开 |
| `--startup-ttl-ms <ms>` | 可选覆盖认领 TTL（官方发射向量未见此参） |
| `--permission-request [accessibility\|screen_recording]` / `--permission-preflight screen_recording` + result-file / deadline / cancel-file | 一次性授权模式（stdout JSON 后退出）；发射方未取证（附录 A） |
| `--parent-pid <hostPid>` | **仅 win32 fork 链**（mac Helper 二进制 0 命中） |

### 3.3 文件工件与进程内契约（非 env）

| 工件/契约 | 语义 |
|---|---|
| `broker-<16hex>.sock`（mint）/ `broker.sock`（稳定） | 双轨 socket：host 产品 lane 每启动 mint（24h 清扫）；agent/SDK lane 稳定路径（冲突见 C2） |
| `<socket>.lock` | O_EXCL 单实例锁（0600 写 pid，ESRCH 判死锁持有者） |
| `<socket>.pending` / `.host-reservation` | transport reservation 双文件防抢占；publish 时 rename |
| `.launch-cancel/.broker-launch-cancel-<uuid>.sentinel` | 启动守卫哨兵；deadline+5s 自动清理 |
| `<socket>.exit.log` / `logs/zcode-cua-helper-YYYY-MM-DD.jsonl` / `.settings.exit.log` | Helper stderr 落盘（设置页链专用后缀） |
| `.zcode-cua-helper-install.lock` / `.zcode-cua-helper-meta.json` | 安装租约锁（120s）/ 安装元数据（provider/version/buildId/platform/source/bundleId/displayName/teamIdentifier/verificationMode/releaseEligible） |
| `run/broker-credentials.json` | dev 导出凭据（ZCODE_CUA_DEV_EXPOSE_BROKER） |
| `znrc-<uuid>.sock` / `\\.\pipe\zcode-node-repl-cua-<uuid>` | 进程内二次桥 socket（node_repl 主线程↔Worker），per-call token 鉴权 |
| `workerData.cuaBroker = {socketPath, token}` | Worker 只拿二次桥地址+本次 token；token 随 tools/call finally close() 作废 |
| `Symbol.for("zcode.node-repl.computer-use-bridge")` | Worker 内 CUA capability 唯一入口（documentationRoot/assertAvailable/call） |
| `CUA_NOT_READY 信封 {kind, reasonCode, retryable, message, details}` | starting up/refresh in progress/ambiguous(禁重放)/invalid 四类可重试协议（content 文本回传，不带 isError） |
| `__zcode-plugin-host`（argv 标记） | CLI 自代理拉起插件 MCP server 的复用执行方式（import server.js 调 main()，env ELECTRON_RUN_AS_NODE=1） |
| `_meta['com.zcode/request-context']` / `_meta['zcode.cua/app-associations-v1']` | tools/call 请求上下文（session/turn/workspace/runtime_scope/client_mode/delivery_kind）与 cuaApps 事实来源 |
| `build-identity.json {cuaHelperBuildId}` | node-repl-host 发行配对 pin（与 host 常量 MN、Helper plist 三处一致；运行期读取方未定位，附录 A） |

---

## 4. 矛盾待核（四份材料交叉冲突）

以下为四份材料对同一环节给出互相矛盾陈述的位置。每条给出双方原文出处与建议核验动作。

### C1 `ZCODE_CUA_PERMISSION_BROKER_UNAVAILABLE`：官方是否存有写方

- **Helper 生命周期侧**（contractKeys + unconfirmed）：该键在官方 Helper 二进制、dev Helper 二进制、node-repl-host 0.7.0 dist 中 rg 均 0 命中，"仅存在于我仓还原 packages/zcode-cua/src/broker/socket-path.ts:102"，结论"来源存疑/我仓独有"。
- **桌面宿主侧**（contractKeys）：明确给出官方写方——app.asar host 的 `resolveSpawnEnv` 在 win32 broker recipe 解析失败分支写该键（值 `"broker_unavailable: …"`）；reader 为 CLI 诊断（保留环境变量名 `ZCODE_CUA_BROKER_UNAVAILABLE_ENV`）。
- **判定**：两份材料取证对象不同——Helper 侧的 rg 范围不含 app.asar host 段，其"仅我仓独有"结论至少需收窄为"Helper/客户端产物内无该键"；宿主侧证据表明官方 host bundle 存在该键写方（win32 降级分支）。
- **待核**：对官方 app.asar host 段（resolveSpawnEnv win32 分支）直接 rg 验证；确认我仓 socket-path.ts:102 是否还原自该分支。

### C2 agent 进程树拿到的 broker socket：稳定 `broker.sock` 还是 host mint 随机路径

- **桌面宿主侧**（stage「agent spawn env 注入链」）：明确"官方给 agent 进程树的 broker socket 是稳定路径"——resolveSpawnEnv 写 `ZCODE_CUA_PERMISSION_BROKER_SOCKET=resolveBrokerSocketPath()`（默认 `<runtimeDir>/broker.sock`），并强调"Helper 监听路径与 agent env 注入路径同为稳定 broker.sock（host 管理的随机 mint 路径仅供 host 产品的 uMe lane 与权限刷新 lane 用）"。
- **Helper 生命周期侧**（stage「stable socket vs mint 哈希 socket」handoff）："env ZCODE_CUA_PERMISSION_BROKER_SOCKET（**mint 路径**）由 desktop host 注入 agent env → node-repl/CLI 与 Helper --socket 同源"。
- **判定**：两者直接冲突。旁证：宿主侧给出 SDK 懒启动把 Helper 拉到稳定 socket 的机制链（server.js:121687 socketPath=options.brokerSocketPath??resolveBrokerSocketPath({env})）；Helper 侧运行痕迹（228 份 mint exit log）证明 desktop 产品链自身频繁用 mint socket 拉起，但该痕迹未区分 agent env 注入值。
- **待核**：实测运行期 agent/node_repl 子进程的 env 值，并核对 resolveSpawnEnv 在 darwin/win32 的分支取值，确认是否存在平台或版本差异。

### C3 Helper buildId：切段内嵌 pin 与发行三处 pin 不一致

- **会话切段侧**（unconfirmed）：切段:6943 内嵌 `ZCODE_CUA_HELPER_BUILD_ID="pipeline-326130-a2d1ba73"`。
- **桌面宿主侧**（stage 1）：本机 3.18.2 桌面期望 buildId=`"pipeline-337296-2681f4af"`，与 Helper Info.plist `ZCodeCUAHelperBuildId`、`glm/packages/node-repl-host/dist/build-identity.json` 三处一致。
- **判定**：同一契约值在官方两处产物中不同（切段 0.6.5 内嵌 pin vs 3.18.2 发行三处 pin）。切段侧已注"切段自己的 installer（仅 ZCODE_CUA_BUNDLED_HELPER_APP_PATH 分支）如何处理该差异未验证"。
- **待核**：确认切段 installer 遇 buildId 不匹配时拒装还是降级；梳理两个 buildId 对应的版本时间线（0.6.5 切段与 3.18.2 桌面的发行配对关系）。

### C4 win32 稳定管道名：`zcode-cua-helper-<hex>` vs `zcode-cua-helper-default`

- **桌面宿主侧**（stage「agent spawn env 注入链」）：win32 分支 `resolveBrokerSocketPath()=getStableCuaPipeName()`，进程内 memoize 的 `\\.\pipe\zcode-cua-helper-<hex>`。
- **Helper 生命周期侧**（stage「stable socket vs mint」）：客户端 dist `resolveBrokerSocketPath` 的 win32 fallback 为 `\\.\pipe\zcode-cua-helper-default`；且客户端校验正则 `^\\\.\\pipe\\zcode-cua-helper-(?:[0-9a-f]{8,}|default)$` 同时接受两种形态。
- **判定**：两处"稳定"win32 管道名不同。可能为不同函数（host 的 getStableCuaPipeName 每进程 hex vs 客户端 dist 的机器级 default），运行时因 env 已注入而不触发分歧；但静态表述不一致。
- **待核**：并排核对两函数实现，确认各自稳定语义（进程级/机器级）与调用优先级。

> 附注（非矛盾，仅记录差异）：host 健康探针（S07）的 authenticate 载荷为 `params:{}`，SDK 客户端（S20）恒带 `{clientApiVersion:3}`——两实现不同源，Helper 侧 handleAuthenticate 对缺失 clientApiVersion 亦放行（仅拒 >3），故不构成行为冲突。

---

## 5. 附录 A：unconfirmed 汇总（四份去重）

以下为四份材料各自声明未闭合的问题，去重合并；标注「⟲ 已被他份材料补全」者表示另一份材料提供了部分证据，但原始取证仍未由本汇编复验。

### A.1 官方机制未闭合

1. `glm/packages/node-repl-host/dist/build-identity.json` 的**运行期读取方未定位**——值与 host 常量 MN、Helper plist 三处一致，推测由插件构建/version-coherence 脚本消费（宿主侧）。
2. `ZCODE_CUA_HELPER_VERSION`、`ZCODE_CUA_BROKER_ALLOW_ANY_PEER`、`ZCODE_CUA_ALLOW_DEV_BROKER`、`ZCODE_CUA_HELPER_ADDON`（作为外部 env 覆盖）四个字面量各只在 bundle 出现 1-2 次，未逐一追完整写/读对（宿主侧）。⟲ 其中 BROKER_ALLOW_ANY_PEER/ALLOW_DEV_BROKER 的读方已由切段/Helper 侧给出（defaultPeerCredentialChecker），HELPER_ADDON 读方已由 Helper 侧给出（loadRealNativeAddon/win32 fork）。
3. Windows 链（WindowsCuaHelperHost/WindowsCuaChildLifecycle、resolveWindowsCuaRuntime、win32 recipe 细节）只核对签名与常量层，未逐行取证、未在 Windows 实机运行验证（宿主侧 + Helper 侧）。
4. 桌面 CuaHelperHost.start() 的**初始触发调用方**（设置页/会话启动哪一步调用）未追踪；托管态 Helper 意外退出后桌面侧重启触发器（restartPreservingTransport 调用点）未逐一取证——只确认机制存在与 TCC 授权刷新路径（切段侧）。
5. `--startup-ttl-ms`、`--permission-request-*` 族的**发射方**未在证据范围内出现发射代码，只有 Helper 侧解析与客户端侧检查（Helper 侧）。⟲ `--broker-launch-*` 守卫对的发射方已由宿主侧 buildHelperOpenArgs(zN) 证据补全。
6. desktop 产品链发射 Helper 时是否传 authenticateParams（workspace_key/client_type 身份字段）未直接取证（Helper 侧）。⟲ 宿主侧 stage 3 给出 host probe 的 authenticate 载荷为 `params:{}`（空），部分补全。
7. mint 哈希 socket 的铸造方（desktop host 代码）未直接取证，结论基于我仓还原实现 + 228 份 mint exit log 间接证据（Helper 侧）。⟲ 宿主侧 stage 2 给出 app.asar doStart/mintBrokerSocketPath(Xu) 证据，部分补全。
8. `ZCODE_CUA_PERMISSION_BROKER_REFRESH_MARKER` 的写入方此前只从 dist 注释推断（桥侧）。⟲ 宿主侧已给出 fQ=publishCuaBrokerRefreshMarker 的完整行为（原子写、deadline 1-120s 缺省 30s、完成后删除），补全。

### A.2 实物/实例未找到

9. 旧插件声明式 CUA MCP server（desktop 注入目标名 `plugin:computer-use:computer-use`，zcode.cjs 常量 l8）的**manifest 实物未找到**：当前 cache 与 glm 包内 plugin.json 均无 mcpServers 键（切段侧）。
10. desktop 产品 lane（uMe/$I）在当前发行配置中的**实际消费实例未证实**：官方 cua 插件 manifest 只声明 skills 无 MCP server，node_repl 由 CLI 注册走稳定 socket lane；机制完整存在但 shipping 配置里未见带 authority 的 plugin server 实例（宿主侧，与 9 呼应）。
11. 是否曾存在注册 30 工具的官方 runtime 版本未在本机实物找到——0.6.5 注册面 14 工具，30 是 0.6.3 时期 SKILL.md 文档面口径（切段侧）。
12. `ZCODE_CUA_PERMISSION_BROKER_TOKEN`：官方 allowlist（WR/FSr）仍保留该键但 0.6.5 切段零读取；官方是否有其它非切段消费者未排查（切段侧）。

### A.3 版本/归属待辨

13. 切段内嵌 buildId `pipeline-326130-a2d1ba73` 与本机 3.18.2 三处 `pipeline-337296-2681f4af` 不一致的处理行为未验证（切段侧；即 C3）。
14. `/tmp/zcode-cua-502` 中 07:10/07:15 两条 `trigger=startup-claim-timeout` 记录无法归属官方或 dev Helper（两者文案逐字相同，dev 仅多 catch 分支，单条日志不可分辨）（Helper 侧）。
15. `ZCODE_CUA_PERMISSION_BROKER_UNAVAILABLE` 键来源（官方 0.6.5 桌面 bundle 独有 vs 还原稿自增）未取证原版 bundle 无法定论（Helper 侧；即 C1）。
16. dist server.js:23733 处 `// src/server.ts` bundle-origin 注释（早于 zcode-cua 块）归属哪个依赖包未确认（桥侧）。
17. dist 内中文注释引用的 spec 编号（§6.4/§6.5、§4.9 L2）与事故日期（2026-09-10）未逐提交对照出处（桥侧）。
18. `ensureWindowsHelperForked` 所需 HELPER_ADDON_ENV / HELPER_GHOST_CURSOR_OVERLAY_ARG 等常量字面量值来自闭源段（:83687/:83720 附近），只确认存在与用途，未逐字摘录（桥侧）。

### A.4 我仓侧待核（涉及还原对齐）

19. dev Helper 的 SEA 产物二进制身份三处（SEA 常量/dev bundle id/自签证书）此前依据 runbook+policy 代码分支，非 dev 二进制直接实测（宿主侧）。⟲ Helper 生命周期侧后来对 dev 二进制（~/.drora/computer-use/dev/Drora Computer Use Dev.app）做了实测（allowUnsignedLauncherLocalDev=true、idleExit 无条件挂接、minify 构建等），补全。
20. 我仓 runtime.js 直发 brokerExchange 不带 `clientApiVersion:3` 且无 claim() 前置（注释自称"per-call 连接即完成认领"与官方 BUG-1 注释相悖——对无 launcherPid 的 standalone Helper 该路径不解除 90s 看门狗）、业务帧固定 id:1、外层 30s 界为自加——两条客户端路径并存（Helper 侧「我仓客户端链」stage，详见附录 B）。
21. 官方 Helper 二进制 idle 注释声称"业务请求也刷新活动时刻"，但 noteActivity 实际调用点仅 3 处（连接建/关/ping）；因官方客户端每调用新建连接行为上等价——按代码为准记录，未在其他版本验证（Helper 侧）。

---

## 6. 附录 B：官方 vs 我仓还原关键差异速查（转引 Helper 生命周期侧）

| 面 | 官方 | 我仓 dev/还原 |
|---|---|---|
| Helper 常量树 | "ZCode Computer Use.app"、dev.zcode.cua-helper / .dev 两个 bundle id、Team 8A5X4JJ39T 正式签名 | "Drora Computer Use(.app/Dev.app)"、stable 与 dev 同为 dev.drora.cua-helper.dev、ad-hoc 签名、buildId local-dev；launcher 锚 dev.zcode.app 与 OU 原样保留 |
| SEA 内嵌 policy | allowUnsignedLauncherLocalDev=false（三逃逸不可达） | dev SEA=true（三条 dev 逃逸可达） |
| idle 自眠挂接 | 仅 launcherPid===null；onIdleExit 文案 "[helper-exit] \<reason\> at \<ISO\>" | 无条件挂接；文案带 "trigger=…launcherPid="（运行痕迹可分辨） |
| claim-timeout 分支 | 仅 .then 链 | .catch 额外调 onStartupClaimTimeout |
| 构建 | SEA 保留可读 bundler 输出 | minify 构建 |
| node-repl 客户端 | BrokerClient.call 前置 claim()；authenticate 恒带 clientApiVersion:3；requestId 单调递增 | runtime.js 直发 brokerExchange（authenticate 载荷 authenticateParams??{}、无 claim、id 固定 1、外层 30s 界自加）；src/mcp/client.ts:1079-1174 另有完整 claim() 还原，两条路径并存 |
| 契约不变面 | argv 全集、"requires --socket"文案（产品名替换）、claim TTL 9e4、claim=broker_info 语义、"claim window has closed"、单实例锁文案、属主校验、IPC v3 与 version_mismatch 文案逐字保留 | 同左 |
| 我仓独有键 | （官方性存疑，见 C1） | ZCODE_CUA_PERMISSION_BROKER_UNAVAILABLE（socket-path.ts:102）；切段内 DRORA_ 前缀改名（切段:6807/6853） |

---

*汇编自四份模块取证材料（桌面宿主侧 / 会话切段侧 / node-repl 桥侧 / Helper 生命周期侧），环节总数 25（装配期 S01–S12 + 运行期 S13–S25），矛盾待核 4 项（C1–C4），unconfirmed 去重后 21 项（附录 A）。*
