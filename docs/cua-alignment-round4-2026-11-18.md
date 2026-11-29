# CUA 对齐第四轮扫描与收口报告（2026-11-18）

> 交付物：本轮（第四轮）CUA 对齐的六面扫描结论表、36 条确认差距（位置 + 官方证据 + 处置结果）、台账分歧记录（含判定依据）、K1/K2 两项欠账收口结果、门禁真实结果。只记录本轮事实。
> 取证版本锚点：zcode-cua 0.6.5 切段（`packages/zcode-cua/upstream/zcode-cua-0.6.5.index.js`）与 0.6.3 切段、官方 node-repl-host `dist/mcp/server.js`、官方桌面宿主资产（/Applications/ZCode.app 3.18.2 app.asar 与提取的 out/host/index.js、/Applications/ZCode_副本.app 3.11.2 asar）、官方 zcode.cjs（桌面 sideband 区）；逐条锚点见第 2 节各项「官方证据」。
> 证据责任声明：本报告为结果汇编，全部 `path:line`、二进制字节偏移、命令与运行结论均转引自本轮扫描与施工记录（含门禁记录）；本次撰写未做新增取证，行号/偏移的准确性责任在原记录。

---

## 1. 六面扫描结论表

| 扫描面                   | 候选 | 确认差距 | 有意分歧 | 排除 |
| ------------------------ | ---- | -------- | -------- | ---- |
| broker 进程生命周期      | 9    | 9        | 0        | 0    |
| broker 安装与变体        | 3    | 3        | 0        | 0    |
| broker 权限与协议        | 7    | 7        | 0        | 0    |
| node-repl 装配面         | 3    | 3        | 0        | 0    |
| session 状态缓存与死机制 | 8    | 8        | 0        | 0    |
| 出口与构建产物面         | 6    | 6        | 0        | 0    |
| **合计**                 | **36** | **36** | **0**  | **0** |

- 严重度分布（按 36 条确认差距计）：high 3（G7/G8/G9，均在 session 状态缓存与死机制面）、medium 16、low 17。
- 36 条确认差距与施工项 G1–G36 一一对应（按扫描记录顺序），全部 done=true；本轮唯一未收口施工项为 K2（见第 4 节）。

## 2. 确认差距与处置明细（G1–G36）

### 2.1 node-repl 装配面（3 条 · medium 3）

#### G1 · socketPath 装配缺官方默认路径回落（medium）

- **位置**：`packages/zcode-cua/src/runtime.ts:101、104-105、203-207`
- **差距**：官方 env 键缺失时回落固定默认 socket（win32 管道 default / brokerRuntimeDir/broker.sock）恒不为空；我方为 undefined，并在 execute 入口抛官方不存在的拒绝文案 `"Computer Use broker socket is not configured for this session."`（code unavailable），连带 BrokerClient 构造用 `socketPath ?? ""`。本仓 `socket-path.ts` 已有逐句同款 resolveBrokerSocketPath 还原件但 runtime 未接入。
- **官方证据**：官方 dist server.js:121682-121683 `const socketPath = options.brokerSocketPath ?? resolveBrokerSocketPath({ env });`；官方 resolveBrokerSocketPath（字节偏移 @3353104）原文：

```js
const explicit = env[BROKER_SOCKET_ENV];
if (typeof explicit === "string" && explicit.trim().length > 0) { return explicit; }
if (process3.platform === "win32") { return `${WINDOWS_NAMED_PIPE_PREFIX}default`; }
if (options.dir) { return join2(options.dir, BROKER_SOCKET_FILENAME); }
return join2(brokerRuntimeDir(env), BROKER_SOCKET_FILENAME);
```

  :83644-83645 `BROKER_SOCKET_FILENAME = "broker.sock"; WINDOWS_NAMED_PIPE_PREFIX = "\\\\.\\pipe\\zcode-cua-helper-"`；官方 execute :121756-121758 直接 `const session = await sessionFor(input22.context);` 无 socketPath 守卫；rg 全文 "broker socket is not configured" 零命中。
- **处置结果**：✅ 已修复。runtime.ts 装配行改用本仓 `socket-path.ts` 的 `resolveBrokerSocketPath`（env 显式值→win32 管道 default→options.dir→brokerRuntimeDir/broker.sock，恒非空），移除 execute 入口自造 unavailable 守卫与 BrokerClient 构造的 `socketPath ?? ""`；编译产物 `runtime.js` 同步重生成（改动前实测与 tsc 输出逐字节一致）。自查 typecheck 通过。改动文件：`src/runtime.ts`、`runtime.js`。

#### G2 · execute 入口自加 signal.aborted 预检（medium）

- **位置**：`packages/zcode-cua/src/runtime.ts:208-210`
- **差距**：我方在 execute 入口自加 signal.aborted 预检，抛官方 CUA 面不存在的拒绝信封 `"Computer Use request was aborted."`（code cancelled）；官方无入口预检，signal 原样透传 handler 由工具链内部取消语义处理。
- **官方证据**：官方 dist server.js:121756-121766 `async execute(input22) { const session = await sessionFor(input22.context); ... const parsed = def.schema.parse(input22.arguments ?? {}); return await handler(parsed, { signal: input22.signal, _meta: { [REQUEST_CONTEXT_META_KEY2]: requestMetaFor(input22.context) } }); }` 无 aborted 预检；rg 全文 "request was aborted" 零命中（:48621 的 aborted 检查属 MCP SDK 通用层 SdkError，非 CUA runtime 面）。
- **处置结果**：✅ 已修复。删除 execute 入口的 signal.aborted 预检及其专用 BrokerError 导入（该导入在 `src/runtime.ts` 全文仅此一处使用），signal 按官方原样透传 handler，删除处以中文注释附官方证据；用 tsc 重生成编译镜像 `runtime.js`（temp 目录取证后单文件覆盖，未触碰工作区其他未提交改动）。自查 `source .zcode/toolchain-env.sh && pnpm --filter @drora/drora-cua typecheck` → tsc --noEmit 退出码 0。改动文件：`src/runtime.ts`、`runtime.js`。

#### G3 · context/sessionKey 自加 "__unknown__" 兜底常量（medium）

- **位置**：`packages/zcode-cua/src/runtime.ts:211、123`
- **差距**：缺省 context 兜 `{ sessionId: "__unknown__" }`，sessionKey 第三段 `(context.sessionId ?? "__unknown__").trim() || "__unknown__"`；官方两处直取——context 缺失时官方在 sessionKeyFor 即 TypeError，sessionId 为空串时键第三段就是空串，官方不存在 "__unknown__" 字面量；我方使无身份调用静默建成 "__unknown__" 会话而非失败。
- **官方证据**：官方 dist server.js:121694 `return [workspaceKey, context.remoteSessionId?.trim() || "__local__", context.sessionId.trim()].join("\0");`（sessionId 无兜底）；:121756 `await sessionFor(input22.context)`（context 无兜底）；证据一切片 `upstream/zcode-cua-0.6.5.index.js:44903` 同款原文；官方下划线常量仅 `"__unknown_workspace__"`（:121693）与 `"__local__"`（:121694），全文无 `"__unknown__"`。
- **处置结果**：✅ 已修复。取证核实官方切片 :44903（第三段直取 context.sessionId.trim()）、:44968/:44980（sessionFor/requestMetaFor 直传 input.context），且 grep 证明官方 0.6.3/0.6.5 两切片全文无 "__unknown__" 字面量；随后移除两处自加兜底——`src/runtime.ts:144` 改回官方直取 `context.sessionId.trim()`，`src/runtime.ts:238/250` 删除 `input.context ?? { sessionId: "__unknown__" }` 改为原样直传，均附中文修复注释（G3+官方证据）；重建 `runtime.js`（build 前后 md5 对比确认全部产物仅 runtime.js 变化）。自查：typecheck 通过（exit 0）；运行时验证 context 缺失现按官方形态 TypeError 失败、空串 sessionId 不再折叠为 "__unknown__"；包测试 3 处失败均为既有问题（embedded-build-id/mac-launch-contract：本机 Helper app bundle id dev.drora.cua-helper.dev ≠ 预期 dev.drora.cua-helper；tool-surface-065：HEAD 提交 e11a32ef4 已退役 src/mcp/server.ts 而 ENOENT），restored-smoke/cua-tool-layer-smoke/lazy-discovery-bridge 通过。改动文件：`src/runtime.ts`、`runtime.js`。

### 2.2 broker 安装与变体（3 条 · medium 1 / low 2）

#### G4 · normalizeHelperBuildId 正则把下划线还原成字母 z（medium）

- **位置**：`packages/zcode-cua/src/broker/server/helper-installer.ts:712`
- **差距**：buildId 正则字符类把官方的下划线 `_` 还原成了字面字母 `z`（`[A-Za-z0-9.z-]`），含下划线的 buildId（dev 态 ZCODE_CUA_HELPER_BUILD_ID 覆盖或桌面注入的 embeddedBuildId）会被拒为 install_failed，而同函数错误文案仍宣称允许 "underscores"；编译产物 `broker/server/helper-installer.js:510` 同步带病。主链钉扎值 pipeline-326130-a2d1ba73 不含下划线故不受影响。
- **官方证据**：`upstream/zcode-cua-0.6.5.index.js:8136` `if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u.test(buildId)) {`；官方 host（asar 提取自 /Applications/ZCode.app 3.18.2，out/host/index.js 字节 ~888240）`function WDe(e){let t=e?.trim();if(!t)return null;if(!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u.test(t))throw new rt("install_failed","ZCODE_CUA_HELPER_BUILD_ID must use 1-128 ASCII letters, digits, dots, underscores, or hyphens");return t}`。实跑验证：node 对 `abc_def`/`x_y` 官方 regex true、我方 regex false。
- **处置结果**：✅ 已修复。正则字符类由 `[A-Za-z0-9.z-]` 改回官方 `[A-Za-z0-9._-]`，源码附中文修复注释载官方双证据（切片 :8136 + 官方 host 字节偏移 888239 的 WDe），并用包同款 tsc 选项单文件重编 `broker/server/helper-installer.js`（产物 diff 仅含目标行与注释）。自查 typecheck 通过（exit=0），产物运行时验证 `abc_def`/`x_y`/`pipeline-326130-a2d1ba73`/`a.b-c` 全过、`_lead`/`bad space` 仍拒 install_failed、空值返 null。改动文件：`src/broker/server/helper-installer.ts`、`broker/server/helper-installer.js`。

#### G5 · 官方 helperInstaller 死导出 compareHelperVersions 未还原（low）

- **位置**：`packages/zcode-cua/src/broker/server/helper-installer.ts:68-1015`（模块导出面整体）
- **差距**：官方 helperInstaller 模块导出 compareHelperVersions（split /[.+-]/、parseInt 失败填 0、逐段数值比较的版本比较纯函数），我方还原稿未落该函数；官方侧无任何调用点（仅定义+模块导出映射），属死导出面差异，无行为影响。
- **官方证据**：`upstream/zcode-cua-0.6.5.index.js:7545` `compareHelperVersions: () => compareHelperVersions,`；:8236-8250 函数定义（`v.trim().split(/[.+-]/u).map(part=>{const n=Number.parseInt(part,10);return Number.isFinite(n)?n:0})` 逐段比较缺省 0）。官方 node-repl-host server.js 导出映射与定义同样仅三处、无调用。官方 dist 顶层唯一导出为 createComputerUseRuntime（切片尾行），故该差异不触达公共面。
- **处置结果**：✅ 已修复（选择方案 A 补还原而非台账登记"官方死导出不还原"）。按官方模块顺序逐字插入官方 compareHelperVersions 纯函数（15 行）+ 中文证据注释（切段 :7545/:8236-8250；server.js 实测字节 3251203/3251232/3276315——施工记录注明：任务描述引用的 3379597/3379626/3404709 与库内两份官方 server.js 实测不符，落在 zod 区，实质结论不变：官方仅 3 处出现、零调用点）；pnpm build 再生包根编译产物。typecheck EXIT=0；运行时冒烟 9 例中 7 例直接符合、2 例（+build.5/-beta.1）系我方测试预期误按 semver 写错，实际返回与官方逐字函数体一致（官方算法将 +/- 亦作分隔符、非数字段填 0）。无 export * 转发、测试仅引用 mod.qu，新增导出不外溢公共面。**须知会**：构建后 `mcp/errors.js` 从快照中的 WIP 修改态回到与 HEAD 一致（其 src 从未改动、当前 dist==当前 src 规范构建==HEAD），工作区有并行 worker 同时活动，无法区分系并行还原还是本次构建覆盖陈旧产物，原内容不可恢复。改动文件：`src/broker/server/helper-installer.ts`、`broker/server/helper-installer.js`。

#### G6 · 多出 CuaProductHelperWorkspaceRegistry 导出（low）

- **位置**：`packages/zcode-cua/src/broker/server/product-helper-host.ts:338-362`（经 `src/broker/server/index.ts:39` 导出为 CuaProductHelperWorkspaceRegistry）
- **差距**：我方多出 CuaProductHelperWorkspaceRegistry（targetsByWorkspaceKey Map + setEnabled/snapshot/pruneDisabled）导出，该类在本仓 src/services/desktop 零消费者。
- **官方证据**：扫描时可得的全部官方证据均无对应物——0.6.3/0.6.5 切段、官方 3.18.2 host out/host/index.js（asar 提取）、node-repl-host server.js 对 `pruneDisabled`/`targetsByWorkspaceKey` 双键零命中，其同位能力为字节 ~2105900 `Jt=i(te=>$E(process.env)||k7({env:process.env,workingDirectory:te?.workspacePath}),"isCuaEnabledForContext")`（纯配置文件判定，无 setEnabled 注册表）；对齐目标 3.17.2 的官方 host 资产不在本环境（/Applications/ZCode.app 已升 3.18.2），无法终验。【2026-11-19 基线澄清：对齐目标即 3.18.2，前句 3.18.2 双键零命中即为权威终验，该顾虑解除。】
- **处置结果**：✅ 已修复（用户终裁方向 (a)：按死面退役）。施工中自行取证发现任务前提矛盾：本环境 `/Applications/ZCode_副本.app`=3.11.2 官方 asar out/host/index.js 字节 957172 **存在** CuaProductHelperWorkspaceRegistry（比我方 Vh 多 revision+recycleUntilStable 两成员）；0.6.3/0.6.5 切片与 3.18.2 host/asar/node-repl-host 双键零命中；3.17.2 资产确认不在环境。按施工纪律升级后获用户终裁：删 Vh 类体与 `index.ts:39` 出口、`broker-server.d.ts` 契约声明、`broker/server/index.d.ts` 与 `product-helper-host.d.ts` 手维护镜像，均留中文注释注明依据；pnpm build 重生成 `broker/server/*.js`；台账新增第 46 条（见第 3 节）。自查：typecheck exit 0；活面残留 grep（export var Vh / Vh as CuaProductHelperWorkspaceRegistry / class 与 declare var Vh 声明）零命中。包测试 6 项中 restored-smoke/cua-tool-layer-smoke/lazy-discovery-bridge 过；embedded-build-id 与 tool-surface-065 在干净 HEAD 基线同样失败；mac-launch-contract 在真实工作区 stash 掉本次全部 7 文件后仍失败（本机 dev bundle id 不符），在 /tmp 干净 worktree 加全部 WIP+本次文件则通过——三处失败均与本次改动无关，如实上报。改动文件：`src/broker/server/product-helper-host.ts`、`src/broker/server/index.ts`、`broker-server.d.ts`、`broker/server/index.d.ts`、`broker/server/product-helper-host.d.ts`、`broker/server/product-helper-host.js`、`broker/server/index.js`、`specs/drora-divergence-ledger.md`。

### 2.3 session 状态缓存与死机制（8 条 · high 3 / medium 3 / low 2）

#### G7 · AccessibilitySession 缺官方 windows-operation 证据状态机（high）

- **位置**：`packages/zcode-cua/src/mcp/session.ts:275-652`（AccessibilitySession 全类）；消费方 `packages/zcode-cua/src/mcp/client.ts:1217、1223`
- **差距**：AccessibilitySession 整体缺失官方 windows-operation 证据状态机（windowsOperationGeneration/Pending/Associations 与 windowsOperationContext/acceptWindowsOperationResult 两方法），clear() 也缺对应复位；client.ts:1217 在 win32 分支直接调 `session?.windowsOperationContext(params,…)`，方法不存在时是 TypeError 而非可选链跳过，win32 上每次 broker 调用都会抛错，windows_operation_evidence/associations 证据链（存续、跨代判定、菜单关联证明）完全不存在。
- **官方证据**：切片 :39372-39374 `windowsOperationGeneration = 0; windowsOperationPending; windowsOperationAssociations = [];`；:39375 `windowsOperationContext(params, mutation) {`（组 windows_operation_context：session_id/session_generation/root_window_id/presentation_window_id/independent_root/pending/associations/operation_surface_ids）；:39403 `acceptWindowsOperationResult(context, result)`；:39739-39741 clear() 内三行复位；:38621 `const context = process.platform === "win32" ? session?.windowsOperationContext(params, opts.kind === "action") : void 0;`。
- **处置结果**：✅ 已修复。把三字段、两方法（token 级等同官方，脚本比对 IDENTICAL，仅 oxfmt 排版的尾逗号与优先级分组括号差异）与 clear() 三行复位还原进 AccessibilitySession（`session.ts:282-284/339-425/750-752`，均附中文注释与切片证据），依赖的 frame_surfaces/independent_candidates 已在库（session.ts:3789-3790）；`client.ts:1219-1221` 补方法级可选链 `?.`（官方 :38621 无 ?.，此为任务点名的双保险，与既有 1223 行形态一致）；重建编译产物。自查：typecheck 通过；`pnpm lint` exit 0（两改动文件单查 0 warning 0 error）；运行时冒烟全部断言通过（同代寄存/跨代丢弃/非空 associations 清 pending/clear 复位后旧 context 判跨代/缺方法时可选链跳过不抛 TypeError）。如实报告：`pnpm fmt:check` 全仓基线失败 210 文件（均在 specs/zcode-cua-helper 等，非本次文件）；包测试 3 失败均为既有原因（同 G3 所列）。改动文件：`src/mcp/session.ts`、`src/mcp/client.ts`、`mcp/session.js`、`mcp/client.js`。

#### G8 · capture_app 摄取字段集落后官方 0.6.5（high）

- **位置**：`packages/zcode-cua/src/mcp/session.ts:1061-1107`（ingestCaptureAppResult 的 window2/state 装配）；死 spread :3787、:3788、:3792
- **差距**：不解析/不存 window 的 modal_blocker、independent_root、presentation_independent_root、actual_owner_pid(+actual_owner_bundle_id)，也不存 state.frame_surfaces、independent_candidates、decorative_summaries、screenshot_composition，publicAppState 里三处对应 spread 因永无数据成为死代码；自家 helper 已按 0.6.5 产出这些字段（win.ts:308-312、:945），形成生产者对齐、消费者丢弃。
- **官方证据**：切片 :40971-40986 `const frameSurfaces = parseAppFrameObservationSurfaces(raw.frame_surfaces); const independentCandidates = parseAppFrameIndependentCandidates(raw.independent_candidates); const decorativeSummaries = parseAppFrameDecorativeSummaries(raw.decorative_summaries); const state = { … …frameSurfaces ? { frame_surfaces: frameSurfaces } : {}, …independentCandidates ? { independent_candidates: independentCandidates } : {}, …decorativeSummaries ? { decorative_summaries: decorativeSummaries } : {}, // Windows D1 合成像素来源… …raw.screenshot_composition ? { screenshot_composition: raw.screenshot_composition } : {} }`；窗口侧 :40952-40955 `...raw.window.modal_blocker ? { modal_blocker: raw.window.modal_blocker } : {}, ...raw.window.independent_root ? { independent_root: true } : {}, ...raw.window.presentation_independent_root ? { presentation_independent_root: true } : {}, ...raw.window.actual_owner_pid ? { actual_owner_pid: raw.window.actual_owner_pid, actual_owner_bundle_id: raw.window.actual_owner_bundle_id ?? null } : {}`；三个 parser 定义于 :40705-40810。
- **处置结果**：✅ 已修复。ingestCaptureAppResult 的 window2 头部补官方 :40952-40955 四组可选字段，state 补 :40971-40986 三个 parser 调用与四个可选键；新增 :40705-40727/:40770-40792/:40793-40810 三个 parser 及依赖 :40696-40698 asSurfaceRelation、:40699-40704 asBounds4；并按官方证据 :40674-40683 把共用的 asSurfaceKind 从 5 种补齐为 9 种。publicAppState 三处原死 spread（:3899/:3900/:3904）未改——与官方 :41990-41991/:42004 一致（官方有意不投影 decorative_summaries），现在有数据流入自然复活。编译镜像用 `pnpm --filter @drora/drora-cua build` 再生。自查：typecheck PASS（exit 0）；restored-smoke 全 PASS、cua-tool-layer-smoke PASS、lazy-discovery-bridge ALL PASS；既有三处失败同前；`pnpm lint` exit 0（session.ts 单文件 0 警告 0 错误）；编译产物实测四窗口字段+四 state 键全部落库、owned_popup/owner_chain 观察面被接受、非法组按官方语义整组丢弃。改动文件：`src/mcp/session.ts`、`mcp/session.js`、`mcp/client.js`、`mcp/errors.js`、`mcp/tools.js`（后两者为 build 再生联动）。

#### G9 · surface 分类法停在旧代（kind 5/relation 2）（high）

- **位置**：`packages/zcode-cua/src/mcp/session.ts:818-826`（asSurfaceKind）、:856（relation 白名单）、:845-878（parseAppFrameSurfaceSet surface 记录）、:935-943（asSurfaceKind2）
- **差距**：kind 白名单 5 种（缺 owned_popup/menu_popup/child_window），relation 白名单 2 种（缺 owner_chain/menu_thread_parent/uia_ancestor/parent_chain/operation_association），surface 记录不解析 operation_association proof 与 owner_tid/window_generation/producer_id/process_start_time 增强字段；helper 侧契约（zcode-cua-helper/src/lib/app-frame-surfaces.ts）已是 8 kind/7 relation 并会发出新值，我方 parseAppFrameSurfaceSet 对新 relation 返回 void 0 → capture_surfaces 被判 malformed → non_actionable_reason="capture_surfaces_unavailable"，win32 弹窗/菜单上的像素帧被错误 fail-closed（官方接受为 actionable），window.surface_kind 也会把新 kind 兜底成 "window"。
- **官方证据**：切片 :40674-40692 `var SURFACE_KINDS = ["window","attached_dialog","open_panel","save_panel","popover","owned_popup","menu_popup","child_window"]; var SURFACE_RELATIONS = ["presentation_root","ax_descendant","owner_chain","menu_thread_parent","uia_ancestor","parent_chain","operation_association"];`；:40741-40751 surface 记录增 `const association = surface.operation_association === void 0 ? void 0 : parseWindowsMenuAssociation(surface.operation_association);`（relation==="operation_association" 时强制 candidate 一致）及 `...surface.owner_tid … window_generation … producer_id … process_start_time`（后者 `/^\d+$/u` 校验）。
- **处置结果**：✅ 已修复。取证核实（官方两表、parseWindowsMenuAssociation/validTarget、surface 记录、asSurfaceKind2、`?? "window"` 兜底；helper 契约已发新值；工作区前序施工已把 asSurfaceKind/asSurfaceRelation 补到 8/7）后最小改动三处：①在 asSurfaceKind 前按官方顺序还原 parseWindowsMenuAssociation+validTarget（proof 内 process_start_time 正则照抄无 u 的 /^\d+$/）；②parseAppFrameSurfaceSet surface 记录改用 asSurfaceRelation/asBounds4 并解析 operation_association proof（relation=operation_association 强制 candidate window_id/pid 一致、proof 不可解析判废），补 owner_tid/window_generation/producer_id/process_start_time 四个可选字段校验与条件展开（正则照抄官方带 u）；③asSurfaceKind2 由 5 kind 补齐为 8 kind（window.surface_kind 的 `?? "window"` 兜底本身即官方 :40964 行为，修表后仅兜真正非法值）。随后 build 重新生成 `mcp/session.js`（构建前后 git status 一致，未波及其它产物）。自查：typecheck 通过；运行时验证脚本 import 编译产物 33/33 断言通过（7 relation 全收、8 kind 全收、身份字段透传/缺省不落键、非法值判废、proof candidate 不一致判废、asSurfaceKind2 兜底）；包级 smoke 三过、既有三失败同前。改动文件：`src/mcp/session.ts`、`mcp/session.js`。

#### G10 · list_windows 工具描述是旧文案（medium）

- **位置**：`packages/zcode-cua/src/mcp/session.ts:4490`（listWindowsTool description；施工时实际位于 :4871-4875，行号漂移按内容定位）
- **差距**：字段清单缺 onscreen，缺「onscreen=false 是 CoreGraphics 残留窗口、不可见不可操作、选目标时应跳过」整段指引，也缺「index 是本响应行号而非元素索引」一句；数据面 handler 两边一致（helper 已产 onscreen，axReadOnly.ts:790），纯模型面契约文案滞后。
- **官方证据**：切片 :42297 `description: "List an application's windows: index, window_id, title, bounds, main, focused, onscreen. … \`onscreen\` is false for a window CoreGraphics still owns after the application closed its real windows: that row is neither visible nor operable, so skip it when choosing a target. An occluded or minimized window stays operable and stays true. \`index\` is this response's row position, not an element index. …"`。
- **处置结果**：✅ 已修复（src）。description 整段替换为官方 :42297 原文（sed 提取两侧字符串 diff 验证 BYTE-IDENTICAL），并在其上加中文勘误注释引用官方切片行号。自查 typecheck 通过（exit 0）。**未做**：编译产物 `mcp/session.js` 未由本工项重建（pnpm build 的 tsc 会全包重生成所有已检入产物，工作区有大量并行工项的未提交改动，为免覆盖/竞态留给收口时集中重建）；据 G11 施工记录，其后续重建 session.js 时已将该 list_windows onscreen 勘误同步到 dist。改动文件：`src/mcp/session.ts`。

#### G11 · list_apps 描述把 Windows bundle_id 说成 "Windows AUMID"（medium）

- **位置**：`packages/zcode-cua/src/mcp/session.ts:4319`（listAppsTool description；施工时行号漂移至 4704，改后描述在 4709）
- **差距**：官方 0.6.5 为 "Windows executable path"；同文件 get_app_state 描述（与官方逐字一致）用的就是 executable path，内部不一致佐证这是滞后还原而非有意分歧；台账零登记（specs 全文无 AUMID 工具文案记录）。
- **官方证据**：切片 :42281 `description: "List running applications only: name, bundle_id (macOS bundle id / Windows executable path / often empty on Linux), pid, active. …"`。
- **处置结果**：✅ 已修复。按官方 :42282（紧邻 :42281，内容逐字核对）把 "Windows AUMID" 修正为 "Windows executable path"，附中文证据注释（0.6.3:34568 滞后还原 + 同文件 get_app_state:4903 已与官方一致 + specs 台账零登记均经核实）；dist `mcp/session.js` 用包 build 的同款 esbuild 步骤再生成，与改前备份 diff 仅两处：本修正 + 同步一项已存在于 src 的未提交 list_windows onscreen 勘误（另一工项）到 dist，其余逐字节一致。自查 typecheck 通过（exit 0）。**范围外未动**：open_application :4728 "(AUMID for UWP)" 在两份官方 index 切片中均不存在，建议扫描员另行甄别。改动文件：`src/mcp/session.ts`、`mcp/session.js`。

#### G12 · 帧恢复/拒绝文案指向已退役的 screenshot/zoom 工具（medium）

- **位置**：`packages/zcode-cua/src/mcp/session.ts:228`（FrameRegistry.resolveLatestForAction 拒绝文案）、:262（recoveryMessage）
- **差距**：文案教模型 "call screenshot, zoom, or get_app_state"，但 screenshot 与 zoom 已随 R4.3 不进 14 工具面，模型照指引调用会得到 Unknown tool；这两条是坐标动作无权威帧/TTL 过期/墓碑时的主要恢复路径文案。
- **官方证据**：切片 :39153 `"no actionable frame is available in this transport; call get_app_state with include_screenshot=true before using image coordinates"`；:39187 `recoveryMessage … return \`frame_id "${frame_id}" is ${reason.replaceAll("_", " ")}; call get_app_state with include_screenshot=true again, then resubmit x/y chosen from the new raster; frame binding is internal\`;`。
- **处置结果**：✅ 已修复。核实官方 :39153/:39187（另核对官方 resolve() 各分支均与我方一致、分歧仅此两处）后将两处恢复指引改为官方「call get_app_state with include_screenshot=true」措辞并附中文证据注释，再用包内同款 esbuild 命令重建 `mcp/session.js`（快照 diff 证实增量仅两处文案）。自查 typecheck 通过（exit 0）；`node test/restored-smoke.mjs` 全部断言通过（exit 0）；全仓 grep 确认旧文案无残留、未触碰 desktop-pet 等无关 WIP 文件。改动文件：`src/mcp/session.ts`、`mcp/session.js`。

#### G13 · 三个 toolError 变体缺 stripDeliveryForModelText 包裹（low）

- **位置**：`packages/zcode-cua/src/mcp/session.ts:3656-3659`（toolError）、:4894-4898（toolError2）、:6042-6045（toolError3）
- **差距**：structuredContent 对 details 直接 spread，官方同位三处都包一层 stripDeliveryForModelText（剥 delivery 键）；当前已知 details 形态只带 request_delivery_state（两个实现都不剥它），行为暂等价，但错误通道字段集契约与官方不同：一旦 details 携带 delivery 键（如回执记录混入），我方会把投递元数据泄给模型。
- **官方证据**：切片 :41766-41771 `function toolError(text, details) { return details === void 0 ? … : { isError: true, content: [textBlock(text)], structuredContent: { ...stripDeliveryForModelText(details) } }; }`；:42376-42381 与 :43350-43357 的 toolError2/toolError3 同样包裹 stripDeliveryForModelText。
- **处置结果**：✅ 已修复。三个 toolError 变体的 structuredContent details spread 均外包 stripDeliveryForModelText，各附中文注释引用官方 dist 行号（helper 本体我方已在 :3640 还原，只是没接线）；typecheck 通过。改动文件：`src/mcp/session.ts`（施工记录未载编译产物重建）。

#### G14 · paste 描述结尾与 SKILL_REF2 分隔符为空格（low）

- **位置**：`packages/zcode-cua/src/mcp/session.ts:7079`（pasteTool description 结尾；实际位置 :7505，任务写的 7079 为扫描偏移）
- **差距**：我方结尾是 `…). ' + SKILL_REF2`（空格分隔），官方是换行；其余 14 工具描述含 SKILL_REF 拼接均逐字一致，仅此处分隔符不同。
- **官方证据**：切片 :44141 `… Example: paste(text="line one\nline two", app_ref={"pid":1234}).\n\` + SKILL_REF2,`（模板字面量实际换行）。
- **处置结果**：✅ 已修复。核实官方切片 :44138-44143（模板字面量真实换行）后将 paste 描述结尾分隔符由空格改为换行，附中文证据注释，并同步编译产物 `mcp/session.js` 同一 hunk（与 esbuild 输出逐字节一致）；自查 typecheck 通过，未动其他工作区改动。改动文件：`src/mcp/session.ts`、`mcp/session.js`。

### 2.4 出口与构建产物面（6 条 · medium 3 / low 3）

#### G15 · host-display-contract.js 导出阈值 16K ≠ 官方 384K（medium）

- **位置**：`packages/zcode-cua/host-display-contract.js:3`
- **差距**：导出契约常量 CUA_APP_ASSOCIATIONS_MAX_META_BYTES = 16 * 1024，官方两代（0.6.3/0.6.5）均为 384 * 1024——阈值差 24 倍；本仓真实运行时门（`src/mcp/client.ts:835`）是正确的 384*1024，仅这个导出产物带错值，消费方一旦经 ./host-display-contract 取用即与官方预算门分叉。
- **官方证据**：官方 0.6.5 切片 :38287-38288 `var CUA_APP_ASSOCIATIONS_META_KEY = "zcode.cua/app-associations-v1";` / `var CUA_APP_ASSOCIATIONS_MAX_META_BYTES = 384 * 1024;`（0.6.3 切片 :30466-30467 同值）；官方 server.js 字节偏移 4500293 与 4848390 两处 vendored 模块（后者带注释 `// ../../../../packages/zcode-cua/dist/presentation/host-display-contract.js`）均为 `var CUA_APP_ASSOCIATIONS_MAX_META_BYTES = 384 * 1024;`；官方用法（切片 :38436）`if (Buffer.byteLength(JSON.stringify({ schemaVersion: 1, items: projected }), "utf8") <= CUA_APP_ASSOCIATIONS_MAX_META_BYTES)`。
- **处置结果**：✅ 已修复。`host-display-contract.js:3` 由 16 * 1024 改回官方值 384 * 1024，附中文注释写明修复依据（官方两代切片、官方用法 :38436、本仓运行时门 src/mcp/client.ts:835）；typecheck 通过。改动文件：`host-display-contract.js`。

#### G16 · PipSessionEvent 类型两头都不符（medium）

- **位置**：`packages/zcode-cua/pip-session.d.ts:1-33`
- **差距**：①对照官方 Helper wire schema（4 kind、.strict()、sequenceNumber/eventId 在 turn-started/turn-ended/session-closed 必填），我方混入官方不存在的 kind（turn-completed/turn-failed/tool-scheduled/tool-started 与 turn-ended 同列一个成员）、sequenceNumber/eventId 全部可选化、session-closed 多出 turnId?、focus-changed 多出 sequenceNumber?/eventId?——按此类型合法的事件经 createPipSessionClient().send() 会被运行时 Wh.parse 拒绝（`src/broker/server/windows-helper-host.ts:701` 已逐字段镜像官方 4-kind schema）；②对照官方桌面 sideband 联合（zcode.cjs @868140，六 kind、基座 eventId+sequenceNumber+sessionId+timestamp 必填、tool-scheduled 带 toolName+computerUse），我方又缺 timestamp/toolName/computerUse 字段且多出 sideband 不存在的 turn-ended——即该类型两头都不是，services/desktop 五处消费方（cuaPipSessionService、cuaOperationTurnTracker、droraAgentService、cuaPipFocusRouter）都吃这个错面。
- **官方证据**：官方 0.6.5 切片 :44688-44726：

```js
var pipSessionEventSchema = external_exports3.discriminatedUnion("kind", [
  external_exports3.object({ kind: external_exports3.literal("focus-changed"), revision: sequenceSchema, sourceWindowId: identifierSchema, sessionId: identifierSchema.nullable() }).strict(),
  external_exports3.object({ kind: external_exports3.literal("turn-started"), sessionId: identifierSchema, turnId: identifierSchema, sequenceNumber: sequenceSchema, eventId: identifierSchema }).strict(),
  external_exports3.object({ kind: external_exports3.literal("turn-ended"), ... outcome: external_exports3.enum(["completed", "failed"]) }).strict(),
  external_exports3.object({ kind: external_exports3.literal("session-closed"), sessionId: identifierSchema, sequenceNumber: sequenceSchema, eventId: identifierSchema }).strict()
]);
```

  官方桌面 sideband（zcode.cjs 字节偏移 868140 区）：`T_e=m.object({eventId:hn,sequenceNumber:m.number().int().nonnegative(),sessionId:hn,timestamp:dO,...}).strict(),Xks=T_e.extend({kind:m.literal("turn-started"),turnId:hn}),Qks=T_e.extend({kind:m.literal("turn-completed"),turnId:hn}),exs=T_e.extend({kind:m.literal("turn-failed"),turnId:hn}),txs=T_e.extend({kind:m.literal("tool-scheduled"),turnId:hn,toolCallId:hn,toolName:hn,computerUse:m.literal(!0).optional()}),nxs=T_e.extend({kind:m.literal("tool-started"),turnId:hn.optional(),toolCallId:hn,toolName:hn.optional()}),rxs=T_e.extend({kind:m.literal("session-closed")}),oxs=m.discriminatedUnion("kind",[Xks,Qks,exs,txs,n...`（无 turn-ended、无 focus-changed，基座四字段必填）。
- **处置结果**：✅ 已修复。把 PipSessionEvent 收敛为官方 Helper wire 4-kind 必选字段联合（对照 :44688-44726，与本仓 Wh schema 逐字段一致），去掉官方不存在的 4 个 sideband kind、恢复 sequenceNumber/eventId/outcome 必填、删 focus-changed 的 sequenceNumber?/eventId? 与 session-closed 的 turnId?；sideband 面不新建重复类型，注释指明其官方锚点与既有载体 @drora/shared DroraComputerUseOperationEvent。改动文件：`pip-session.d.ts`。

#### G17 · mcp/session.d.ts 与 mcp/tools.d.ts 从未随 src 再生成（medium）

- **位置**：`packages/zcode-cua/mcp/session.d.ts:1` 与 `packages/zcode-cua/mcp/tools.d.ts:1`
- **差距**：两份 d.ts 从未随 src 再生成（文件日期 09-24，src/mcp 最后改动 11-18）：session.d.ts 仍声明 24 个运行时已不存在的名字（台账 45 退役的 mouse 三工具 Schema/Tool 与指针持有锁族 createPointerHoldGuard/defaultLockPath/globalPointerHoldGuard/processIsAlive/releaseHeldPointer、MOUSE_DOWN_NOTE/MOUSE_UP_NOTE/MOVE_NOTE，官方 2026-09 折叠的 doubleClick/middleClick/rightClick/tripleClick Schema/Tool，以及 GLOBAL_SCREEN_COORDINATE_CONTRACT/synthesizeLabel），同时漏声明 18 个现行导出（ActionSettler、REMOVED_TOOL_GUIDANCE、pasteSchema/pasteTool、currentAccessibilitySession、publicAppState、settlerForSession 等）；tools.d.ts 仍声明台账 16 退役的 withKillSwitchPreflight、漏声明 withActionPolicy——该目录唯一类型面与真实产物（session.js 324 个导出）漂移 42+2 处。
- **官方证据**：官方 0.6.5 切片 :40215-40217 原文（官方 dist 自带中文注释，证明四工具官方已删）：`// 2026-09 折叠：double_click / triple_click / right_click / middle_click 四个工具已删除，` `// 它们相对 left_click 的唯一区别就是这两个固定 profile 值。工具层承载它们，` `// SDK 层暴露为 click(target, { mouseButton, clickCount })。`；官方切片 :40383/:44139 证明 paste 为官方 0.6.5 真工具（`var pasteSchema = ...`、`name: "paste",`）而我方 d.ts 漏列；台账 45/16（specs/drora-divergence-ledger.md）裁定 mouse 三工具与 withKillSwitchPreflight 随官方已删除形态退役，运行时 mcp/session.js、mcp/tools.js 实测（node import 列键）已无这些名字。
- **处置结果**：✅ 已修复。用 `tsc -p tsconfig.json --declaration --emitDeclarationOnly` 从当前 src/mcp/session.ts、tools.ts 重新生成两份 d.ts（session 删 24 个幽灵名/补 18 个现行名后 324=324 运行时键、tools 删 withKillSwitchPreflight/补 withActionPolicy 后 12=12，node import 实测 ghost/missing 均为 0），并新增 `test/dts-export-parity.mjs`（入口清单自动取自 build 脚本、逐文件对账 d.ts export 列表 vs js 运行时导出）挂入 build 后与 test 链防再漂移；typecheck 与该对账检查均通过。改动文件：`mcp/session.d.ts`、`mcp/tools.d.ts`、`test/dts-export-parity.mjs`、`package.json`。

#### G18 · 根 frame-contract.d.ts 三处签名与实现漂移（low）

- **位置**：`packages/zcode-cua/frame-contract.d.ts:10-11,19,30-32`
- **差距**：parseOfficialCuaImageRef 声明 (text: string) => { authority: string } | undefined，实现是 (block: unknown) => OfficialFrameImageRef | null | undefined（`src/frame-contract/index.ts:145`，入参是 content block，传 string 恒得 undefined）；readRasterEnvelopeIdentity 声明返回 { algorithm: string }，实现返回 { mimeType, width, height, orientation? }；OfficialCuaFrameAttestation 仅 { kind: string } 漏 frameId/mediaType/width/height/sha256 五字段；且漏声明运行时已导出的官方常量 OFFICIAL_CUA_FRAME_REJECTIONS_META_KEY（目录级 frame-contract/index.d.ts 同漏）。
- **官方证据**：官方 zcode.cjs 字节偏移 4178438 区原文（两键值均官方，REJECTIONS 键我方运行时已导出但 d.ts 缺席）：`ySe="zcode.cua/official-frame-integrity-v1",cIn="zcode.cua/frame-integrity-rejections-v1";`；官方 server.js 字节偏移 4646070：`var OFFICIAL_CUA_FRAME_INTEGRITY_META_KEY = "zcode.cua/official-frame-integrity-v1";`；我方运行时实测（node import ./frame-contract.js）导出 12 键含 OFFICIAL_CUA_FRAME_REJECTIONS_META_KEY，实现签名见 `src/frame-contract/index.ts:145/:318/:625-632`。
- **处置结果**：✅ 已修复。以目录级 frame-contract/index.d.ts 为基准重写根 frame-contract.d.ts（修两处签名、补 attestation 五字段、补 REJECTIONS 常量声明），并在目录级 index.d.ts 同步补上缺失的 REJECTIONS 常量声明；zcode-cua typecheck、严格模式消费者 tsc 及三个下游 CLI 包 typecheck 全部通过。改动文件：`frame-contract.d.ts`、`frame-contract/index.d.ts`。

#### G19 · broker/broker-server 两份公共 d.ts 漏声明运行时导出（low）

- **位置**：`packages/zcode-cua/broker.d.ts:1-94` 与 `packages/zcode-cua/broker-server.d.ts:1-286`
- **差距**：broker 面 6 名（brokerExchange、BrokerAuthRejectedError、delay、brokerRuntimeDir、pruneStaleBrokerSockets、isWindowsNamedPipePath），broker/server 面 3 名（injectPermissionBrokerConfig、isAuthorizedOfficialZCodeCuaPluginServer、omitUnbrokeredZCodeCuaAgentMcpServers——smoke 测试 test/restored-smoke.mjs:97-116 在用）漏声明；另有 CuaHelperHost 运行时是 class 值导出而 d.ts 仅 interface（类型-only 声明，不能作值使用）；TS 消费方经子路径 import 这些名字将无类型。
- **官方证据**：生成链自洽判据（官方 package.json 闭源不可得）：`broker/index.js:2` 原文 `export { BrokerAuthRejectedError, BrokerError, BROKER_SOCKET_ENV, BROKER_UNAVAILABLE_ENV, CuaHelperError, brokerExchange, delay, ... }`；`broker/socket-path.js:24/:52/:69` 导出 pruneStaleBrokerSockets/brokerRuntimeDir/isWindowsNamedPipePath；`broker/server/index.js:26` 原文 `export { ga as isPotentialZCodeCuaAgentMcpServer, sz as injectPermissionBrokerConfig, cz as injectPermissionBrokerAgentMcpServers, ZC as isAuthorizedOfficialZCodeCuaPluginServer, dz as omitUnbrokeredZCodeCuaAgentMcpServers, } from "./permission-broker-config.js";`；node import 实测 @drora/drora-cua/broker 31 键、/broker/server 37 键（施工复测为 36 键，以实测为准，见处置）。
- **处置结果**：✅ 已修复。自行取证 node import 实测 /broker 31 键、/broker/server 36 键（任务引扫描记录为 37，与实测不符，以实测为准并逐名对账覆盖全部 36 键）；随后在两份手写契约桩 d.ts 中补齐：broker.d.ts 新增 BrokerAuthRejectedError（declare class）、BrokerExchangeArgs 接口+delay+brokerExchange、pruneStaleBrokerSockets/brokerRuntimeDir/isWindowsNamedPipePath 共 6 名（签名对齐 tsc 产物 broker/client.d.ts:17/:26/:27-35 与 broker/socket-path.d.ts:7/:15/:16）；broker-server.d.ts 将 CuaHelperHost 由 interface 改为 declare class（形状与原接口一致，同时提供值面 new/instanceof 与类型面），并新增 3 名；每处附中文注释写明 G19 证据与修复依据。自查：typecheck exit 0（该包 skipLibCheck:true 且 include 仅 src，不覆盖根级 d.ts，故另做消费方验证——临时 scratch TS 以 --strict --skipLibCheck false 编译 10 名值+类型用法及全部 31+36 运行时键解构导入均通过后删除；tsc -b packages/services 与 packages/desktop/tsconfig.main.json 均通过，desktop 首跑报错源于 gitignored 的陈旧 tsconfig.app-navigation.tsbuildinfo 缓存，删除后干净通过，与 zcode-cua 无关；pnpm lint exit 0；运行时导出面复测 31/36 键不变）。**范围外未动**：CallBrokerMethodArgs/ProbeHelperHealthOptions 缺运行时实际读取的 token 成员（broker/index.js:4/:37），属既有声明的成员级缺口，不在 G19 命名清单内。改动文件：`broker.d.ts`、`broker-server.d.ts`。

#### G20 · OFFICIAL_CUA_IMAGE_MAX_PIXELS 缺席导出面（low）

- **位置**：`packages/zcode-cua/src/frame-contract/index.ts:17`（导出面 `packages/zcode-cua/frame-contract.js`）
- **差距**：官方 frame-contract/constants.js 模块具名导出的 OFFICIAL_CUA_IMAGE_MAX_PIXELS = 16 * 1024 * 1024 未进入我方 ./frame-contract 公共出口——值以私有常量 MAX_RASTER_PIXELS = 16777216 存在（同值），但官方家族的具名常量在导出面缺席；仓内暂无消费方（node-repl-host/result.ts 只用 isOfficialCuaImageRefText）。
- **官方证据**：官方 server.js 字节偏移 4861607 vendored 模块原文：`// ../../../../packages/zcode-cua/dist/frame-contract/constants.js` `var OFFICIAL_CUA_IMAGE_INLINE_BASE64_BYTES = 200 * 1024;` `var OFFICIAL_CUA_IMAGE_MAX_PIXELS = 16 * 1024 * 1024;`（我方 INLINE_BASE64 已导出且同值 200*1024，MAX_PIXELS 名缺席；官方 model-content.js 另有 OFFICIAL_CUA_FRAME_MAX_BASE64_BYTES = 200*1024，见 zcode.cjs 字节偏移 4189938 区 `hL="official_cua_frame_v1",Hpa=200*1024;`）。
- **处置结果**：✅ 已修复。将私有常量 MAX_RASTER_PIXELS 以官方名 OFFICIAL_CUA_IMAGE_MAX_PIXELS=16*1024*1024 具名导出并供像素校验直接引用（值 16777216 不变），同步补齐两份手维护 d.ts 与 tsc 产物，并把该键钉入 frame-contract-artifact 测试的 REQUIRED_EXPORTS。改动文件：`src/frame-contract/index.ts`、`frame-contract/index.js`、`frame-contract/index.d.ts`、`frame-contract.d.ts`、`apps/drora-cli/packages/core/tests/frame-contract-artifact.test.ts`。

### 2.5 broker 进程生命周期（9 条 · medium 2 / low 7）

#### G21 · Helper exit-log stderr 格式化器换行不一致（medium）

- **位置**：`packages/zcode-cua/src/broker/server/orphan-reaper.ts:594-596`（split）与 632-634（join）；编译件 `broker/server/orphan-reaper.js` 同样
- **差距**：Helper exit-log stderr 格式化器 oie：我方按两个换行分行（e.split(`\n\n`)）、每条 JSONL 记录后拼两个换行，官方按单个换行 split 与 join——单换行分隔的 stderr 无法逐行解析，`[scope]` 插值正则只能命中块首，exit-log JSONL 事件边界与官方不一致。
- **官方证据**：官方桌面 main bundle /Applications/ZCode.app/Contents/Resources/app.asar（3.18.2）字节偏移 ≈318299500（函数 VOe helperLogLines，`i(VOe,"helperLogLines")` @318300528）原文：`n="";for(let r of e.split(`\n`)){let o=r.trim(` 与尾部 `n+=`${JSON.stringify(s)}\n`}`——split 与 join 均为单个换行。
- **处置结果**：✅ 已修复。oie 的 stderr split 分隔与每条 JSONL 拼接尾换行由两个换行改回单个换行，逐字对齐官方 helperLogLines（自行取证：官方 asar 偏移 318299933-318299936 字节 60 0A 60 29 = e.split(`\n`)，偏移 318300509-318300511 字节 0A 60 7D = JSONL 单换行结尾），源码与编译件各附中文证据注释；typecheck 通过，编译件冒烟验证单换行 stderr 可逐行解析。改动文件：`src/broker/server/orphan-reaper.ts`、`broker/server/orphan-reaper.js`。

#### G22 · Mach-O cpu map 缺 arm64e.x1 条目（medium）

- **位置**：`packages/zcode-cua/src/broker/server/helper-launcher.ts:52-64`（xre cpu-subtype map）；编译件 `broker/server/helper-launcher.js:23-25` 同样
- **差距**：缺官方条目 `["16777228:12","arm64e.x1"]`——arm64e.x1 切片（macOS 27 系统二进制）会渲染成 unknown(0xaarch,0xc)，供给安装校验的 arch 名与官方不符。
- **官方证据**：`upstream/zcode-cua-0.6.5.index.js:7094-7095`：`// macOS 27 系统二进制新增的切片；otool 显示为 E.X1，lipo -archs 报 arm64e.x1。\n ["16777228:12", "arm64e.x1"],`（位于 arm64e 与 arm64_32 之间）；官方 app.asar @≈318271150 同条并存：`["16777228:2","arm64e"],["16777228:12","arm64e.x1"],["33554444:1","arm64_32"]`。
- **处置结果**：✅ 已修复。在 xre 的 arm64e 与 arm64_32 之间补回官方条目 `["16777228:12","arm64e.x1"]`（源文件与编译件同步，附中文还原修复注释并引用官方证据 :7094-7095），typecheck 通过且运行时冒烟确认 gz(16777228,12) 渲染为 arm64e.x1。改动文件：`src/broker/server/helper-launcher.ts`、`broker/server/helper-launcher.js`。

#### G23 · launch-cancel 哨兵内容多一个换行（low）

- **位置**：`packages/zcode-cua/src/broker/server/helper-launcher.ts:228-231`（Tz sentinel 写入）；编译件同
- **差距**：取消哨兵文件内容为 `canceled\n\n`（两个换行），官方为 `canceled\n`（一个换行）——落盘字节不一致。
- **官方证据**：官方 app.asar 字节偏移 318275152-380 处 publishCuaHelperBrokerLaunchCancellation（HQ）原文：`kMe(t.cancelFilePath,`canceled\n`,{encoding:"utf8",mode:384,flag:"wx"})`（\n 为单个实际换行字符）。
- **处置结果**：✅ 已修复。自行取证从本机官方 app.asar 字节偏移 318275029 读到原文，Python repr 确认 canceled 后恰为单个换行字节；将 Tz 哨兵模板字面量 `canceled\n\n` 改回 `canceled\n`，src 与编译镜像两文件同步并附官方证据中文注释；改后字节级比对与官方一致，typecheck 通过（exit 0）。改动文件：`src/broker/server/helper-launcher.ts`、`broker/server/helper-launcher.js`。

#### G24 · broker-credentials.json 尾部多一个换行（low）

- **位置**：`packages/zcode-cua/src/broker/server/helper-host.ts:350-352`（zW broker-credentials.json 写入）；编译件 `broker/server/helper-host.js` 同
- **差距**：ZCODE_CUA_DEV_EXPOSE_BROKER 落盘的 broker-credentials.json 内容尾部为两个换行，官方为一个换行。
- **官方证据**：官方 app.asar 字节偏移 ≈318326330（writeDevBrokerCredentialsFile i7）原文：`socketPath},o=`${JSON.stringify(r)}\n`,s=`${t}.${process.pid}.tmp``（\n 为单个实际换行字符）。
- **处置结果**：✅ 已修复。自行取证确认官方 app.asar 字节偏移 318326254 确为 `${JSON.stringify(r)}`+单个换行，随后在 src 与编译件两处模板字面量各删去一个多余空行（改回单换行）并加中文证据注释，typecheck 通过且 tsc 临时重编译输出同步。改动文件：`src/broker/server/helper-host.ts`、`broker/server/helper-host.js`。

#### G25 · LaunchServices 超时文案多一个换行（low）

- **位置**：`packages/zcode-cua/src/broker/server/helper-launcher.ts:522-529`（ioe 超时文案）；编译件同
- **差距**：超时用户可见错误文案中 `${r}` 与 'LaunchServices timed out after' 之间为两个换行，官方为一个换行（其余长文案逐字一致）。
- **官方证据**：官方 app.asar 字节偏移 318280435（formatLaunchServicesErrorMessage ZMe）原文：`return HMe(t,n)?`${r}\nLaunchServices timed out after ${tb}ms while dispa`（\n 为单个实际换行字符）。
- **处置结果**：✅ 已修复。已核实官方证据（@318280435，${r} 与 LaunchServices timed out after 之间实测恰为单个 0x0A 字节），将 src 与编译件两处 ioe 超时文案的双换行改回单换行，并按文件内既有先例附中文还原修复注释（含字节偏移证据）；运行时验证生成的错误消息为 2 行结构与官方一致，typecheck 通过。改动文件：`src/broker/server/helper-launcher.ts`、`broker/server/helper-launcher.js`。

#### G26 · lsof 失败错误消息 stderr 前缀多一个换行（low）

- **位置**：`packages/zcode-cua/src/broker/server/helper-host.ts:86-95`（DW lsof 失败错误消息）；编译件同
- **差距**：错误消息里 stderr 前缀为 `\n\n${a}`，官方为 `\n${a}`。
- **官方证据**：官方 app.asar 字节偏移 ≈318320470（listUnixSocketOwnerPids Q9，`i(Q9,"listUnixSocketOwnerPids")` @≈318320790）原文：`failed: ${o.message}${a?`\n${a}`:""}`（内层模板仅一个换行，且无尾随换行）。
- **处置结果**：✅ 已修复。独立取证确认官方 app.asar（全文件唯一出现）偏移 318320951 原文为 `failed: ${o.message}${a?`\n${a}`:""}`，我方 src 与编译件的内层模板均为 `\n\n${a}`（多一个空行）；将两处改回单换行 `\n${a}` 并附含字节偏移证据的中文修复注释；typecheck 通过，脚本逐字符比对两文件模板与官方 codepoint 完全一致。改动文件：`src/broker/server/helper-host.ts`、`broker/server/helper-host.js`。

#### G27 · codesign --hosting 输出拼接多一个换行（low）

- **位置**：`packages/zcode-cua/src/broker/server/helper-host.ts:112-116`（yse.readProcessHostingPaths 的 stdout/stderr 拼接）；编译件同
- **差距**：codesign --hosting 输出拼接为 `${t}\n\n${n}`，官方为 `${t}\n${n}`（后续 split+trim+isAbsolute 过滤使其功能等价，但字面与官方不一致）。
- **官方证据**：官方 app.asar 字节偏移 ≈318321260（cNe.verifyProcessCodeSignature 邻近 readProcessHostingPaths）原文：`return`${t}\n${n}`.split(/\r?\n/u).map(r=>r.trim())`。
- **处置结果**：✅ 已修复。已核实官方证据（偏移 318321298 处 cNe.readProcessHostingPaths，return 语句位于 318321394，单换行），将 src 与编译件两处拼接由 `${t}\n\n${n}` 改回 `${t}\n${n}`，并按仓库惯例附中文注释；全仓 grep 确认仅此两处副本；自查 `source .zcode/toolchain-env.sh && pnpm --filter @drora/drora-cua typecheck` 通过（tsc --noEmit 无错误）。改动文件：`src/broker/server/helper-host.ts`、`broker/server/helper-host.js`。

#### G28 · fat 头截断拒绝文案 'relative header' ≠ 官方 'fat header'（low）

- **位置**：`packages/zcode-cua/src/broker/server/helper-launcher.ts:86-89`（Ore fat 头截断拒绝文案）；编译件 `broker/server/helper-launcher.js:40` 同
- **差距**：错误文案用词为 'relative header declares'，官方为 'fat header declares'（其余参数与字节计算一致）。
- **官方证据**：`upstream/zcode-cua-0.6.5.index.js:7034`：`not a Mach-O file: fat header declares ${count} slices (needs ${needed} bytes, have ${header.length})`。
- **处置结果**：✅ 已修复。取证确认官方文案（其余参数 l=count/p=32|20/u=8+l·p 与官方逐项一致），将 `src/broker/server/helper-launcher.ts:98` 与编译件 `broker/server/helper-launcher.js:49` 的 'relative header' 改为 'fat header'，并按还原修复规范附中文注释（含官方证据行号）；编译件经 tsc 临时目录重发射 diff 证明与编译器输出逐字节一致；typecheck 通过（exit 0）。加跑 `node test/mac-launch-contract.mjs` 失败于 broker_info identity（dev.drora.cua-helper.dev ≠ dev.drora.cua-helper，test/mac-launch-contract.mjs:156），经旧文案还原复跑证明为既有环境/工作区问题，与本次改动无关，未越权处理。改动文件：`src/broker/server/helper-launcher.ts`、`broker/server/helper-launcher.js`。

#### G29 · disableMultiCursorOverlay 判定 env 来源分叉（low）

- **位置**：`packages/zcode-cua/src/broker/server/helper-host.ts:652-656`（doStart 发射向量的 disableMultiCursorOverlay 条件）
- **差距**：multi-cursor overlay 诊断开关的判定传入 this.options.env，官方 doStart 调 GQ()（默认 process.env）；同向量内 disableCpsActivation 我方 xz() 无参（与官方 KQ() 一致），唯独此项 env 来源分叉（生产同源，测试可分叉）。
- **官方证据**：官方 app.asar 字节偏移 ≈318333100（CuaHelperHost w0 doStart）原文：`...KQ()?{disableCpsActivation:!0}:{},...GQ()?{disableMultiCursorOverlay:!0}:{}`——GQ 定义：`function GQ(e=process.env){let t=e.ZCODE_CUA_DISABLE_MULTI_CURSOR_OVERLAY?...}`（无参调用即 process.env）。
- **处置结果**：✅ 已修复。已核实官方 app.asar 证据（偏移 318332646 doStart 向量、偏移 318276034 GQ 定义）后，将 `helper-host.ts:656` 的 disableMultiCursorOverlayRequested(this.options.env) 改为无参调用（默认 process.env），与官方 GQ() 及同向量 xz()/KQ() 对齐，并附中文注释记录官方字节偏移依据；typecheck 通过（tsc --noEmit 退出码 0 无错误）。改动文件：`src/broker/server/helper-host.ts`（施工记录未载编译产物重建）。

### 2.6 broker 权限与协议（7 条 · medium 4 / low 3）

#### G30 · PermissionBrokerClient clientApiVersion=2 ≠ 官方 3（medium）

- **位置**：`packages/zcode-cua/src/broker/server/permission-broker-client.ts:294`（编译镜像 `packages/zcode-cua/broker/server/permission-broker-client.js:236` 同值）
- **差距**：SDK PermissionBrokerClient 还原稿（及随包编译的 dist）首帧 authenticate 携带 clientApiVersion:2，官方 0.6.5 恒为 3（Helper 仅拒 >3，2 能被接受，但 wire 字段值与官方不符）。
- **官方证据**：`zcode-cua-0.6.5.index.js:37437` `var CUA_BROKER_IPC_VERSION = 3;`，:37551-37552 `const authParams = {\n      clientApiVersion: CUA_BROKER_IPC_VERSION,\n      ...this.authenticateParams\n    };`；node-repl-host `dist/mcp/server.js:114227` `var CUA_BROKER_IPC_VERSION = 3;`（Helper SEA ipcVersion.js 同值 3；helper handleAuthenticate 仅拒 >3，2 会被放行，故为 wire 字段偏差而非断裂）。另 0.6.3 切片 :29617 为 2，说明草稿停在 0.6.3 代；win32-cua-0.6.5-implementation-design.md 断层#1 已把该断代登记为 W1 批待修（win 侧）。
- **处置结果**：✅ 已修复。自行取证复核 :37437（=3）与 :37551-37552、0.6.3:29617（=2）、node-repl-host server.js 经 grep 实际定位 :108973（任务给的 :114227 行号因 WIP 偏移，内容确认为 =3，本就正确无需改动）、Helper `brokerServer.ts:803-828` 仅拒 >3（client 3 可过门）；源码草稿与编译镜像同步把 clientApiVersion: 2 改为 3，两处均附中文注释写明修复原因与官方证据（含 win 侧 vendored 0.6.3 helper 不随本处单点先升、见 win32 设计文档 W1 批）；win 侧 vendored helper 及其余工作区未提交改动一律未触碰。自查全部通过：node --check dist 文件 SYNTAX OK；grep 全包无残留 clientApiVersion: 2；`source .zcode/toolchain-env.sh && pnpm --filter @drora/drora-cua typecheck` 通过；node import dist 模块成功（40 个导出）。未跑包级 test 套件（任务仅要求 typecheck）。改动文件：`src/broker/server/permission-broker-client.ts`、`broker/server/permission-broker-client.js`。

#### G31 · defaultAssessGatekeeper 缺 syspolicy_check 优先分支（medium）

- **位置**：`packages/zcode-cua/src/broker/server/helper-verifier.ts:134-136`
- **差距**：还原缺 syspolicy_check 优先分支：官方在 /usr/bin/syspolicy_check 存在时先跑 `syspolicy_check distribution <app>`，仅不存在时才回落 spctl -a -vv -t exec；我方恒走 spctl。
- **官方证据**：`zcode-cua-0.6.5.index.js:7387-7402`（另 0.6.3:8092-8096 同构）：

```js
async function defaultAssessGatekeeper(appPath) {
  if (existsSync2(MACOS_SYSTEM_COMMANDS.syspolicyCheck)) {
    await execFileText(MACOS_SYSTEM_COMMANDS.syspolicyCheck, [
      "distribution",
      appPath
    ]);
    return;
  }
  await execFileText(MACOS_SYSTEM_COMMANDS.spctl, ["-a","-vv","-t","exec",appPath]);
}
```

  桌面宿主 out/host/index.js @~859.6k（eOe=defaultAssessGatekeeper）同分支：`if(KMe(hr.syspolicyCheck)){await vi(hr.syspolicyCheck,["distribution",e]);return}await vi(hr.spctl,["-a","-vv","-t","exec",e])`。
- **处置结果**：✅ 已修复。取证确认 0.6.5/0.6.3 切片确有该分支、dn.syspolicyCheck 已在 region-constants.ts:21 就位且 existsSync 已导入，然后在 moe（即 defaultAssessGatekeeper）中补回该分支：existsSync(dn.syspolicyCheck) 时先 execFileText(syspolicyCheck,["distribution",appPath]) 后 return，否则回落 spctl -a -vv -t exec，附中文注释注明修复原因与官方证据行号；自查 typecheck 通过（exit 0）。注：任务所引桌面宿主 out/host/index.js @~859.6k 未在本仓找到（现有 packages/desktop/out/host/index.js 为 195k 自建产物），该项次级佐证未复核，但主证据官方切片均已直接读取确认。改动文件：`src/broker/server/helper-verifier.ts`（施工记录未载编译产物重建）。

#### G32 · 归一化阶段列表停在 0.6.3 camelCase 形态（medium）

- **位置**：`packages/zcode-cua/src/broker/server/helper-verifier.ts:152-159`
- **差距**：六项全为驼峰且末项作 "flattenLinksIntoMarkdownText"，官方 0.6.5 已改名 kebab-case UNPORTED_NORMALIZATION_STAGES 且末项为 "flatten-links-into-text"。
- **官方证据**：`zcode-cua-0.6.5.index.js:44558-44564`：

```js
var UNPORTED_NORMALIZATION_STAGES = Object.freeze([
  "associate-title-elements",
  "flatten-into-selectable-ancestor",
  "prune-empty-disabled-elements",
  "merge-single-item-groups",
  "flatten-repetitive-static-text",
  "flatten-links-into-text"
]);
```

  （Helper SEA targeting/treeNormalization.js 与桌面宿主 YTt 同表）；我方 camelCase 形仅存在于 0.6.3 切片 :36881-36888（`UNPORTED_CODEX_STAGES`，末项 "flattenLinksIntoMarkdownText"），0.6.5 与 SEA 全文零命中 camelCase 名。
- **处置结果**：✅ 已修复。按官方 0.6.5 将 UNPORTED 阶段表六项刷新为 kebab-case（末项 flatten-links-into-text），src 与 dist 两处同块同步并附中文修复注释引用 0.6.5.index.js:44558-44564 与 0.6.3:36881-36888 证据；保留导出名 jKe（零消费方，官方名已写入注释）；zcode-cua-helper/src/targeting/treeNormalization.ts 的 SEA 旧驼峰副本超出 G32 范围未动；自查 typecheck 通过。改动文件：`src/broker/server/helper-verifier.ts`、`broker/server/helper-verifier.js`。

#### G33 · 键和弦合法键集合多 meta/super/win 三键（medium）

- **位置**：`packages/zcode-cua/src/broker/server/helper-verifier.ts:185-187`（cqe 集合整体 164-208）
- **差距**：多了官方没有的 "meta"/"super"/"win" 三项（插在 command 与 shift 之间），0.6.5 官方 BROKER_KEY_CHORD_KEYS 无这三键——还原稿会放行官方拒绝的和弦。
- **官方证据**：`zcode-cua-0.6.5.index.js:44574-44610` `var BROKER_KEY_CHORD_KEYS = /* @__PURE__ */ new Set([..."abcdefghijklmnopqrstuvwxyz0123456789"...,"esc","command","shift","capslock",...])`——"command" 后直连 "shift"，无 meta/super/win（SEA electronInputHandlers.js 与桌面宿主 Bxt 同集）；0.6.3 切片 :32525-32540 的旧集才含 meta/super/win（且还有 escape/cmd/opt/option/control，我方为两代混合形态）。
- **处置结果**：✅ 已修复。删除 cqe（官方 BROKER_KEY_CHORD_KEYS 对应还原）中混入的 "meta"/"super"/"win" 三键并附还原修复注释（证据 :44574-44610，command:44596 直连 shift:44597；0.6.3:32525-32540 旧集才含三键），同步镜像改 checked-in 编译产物 `broker/server/helper-verifier.js`；typecheck 通过，与官方集合逐键比对 85/85 零差。改动文件：`src/broker/server/helper-verifier.ts`、`broker/server/helper-verifier.js`。

#### G34 · inspectCodesignDetails rawOutput 拼接多一个空行（low）

- **位置**：`packages/zcode-cua/src/broker/server/helper-verifier.ts:120-123`
- **差距**：我方 `${stdout}\n\n${stderr}`，官方为单换行 `${stdout}\n${stderr}`（TeamIdentifier/Authority/adHoc 正则均为行锚定，行为等价但返回字段内容与官方不一致）。
- **官方证据**：`zcode-cua-0.6.5.index.js:7371-7377` `async function defaultInspectCodesignDetails(appPath) { const { stdout, stderr } = await execFileText(MACOS_SYSTEM_COMMANDS.codesign, ["-dv","--verbose=4",appPath]); const rawOutput = `${stdout}\n${stderr}`; }`（单换行）；桌面宿主 QMe 同为 `${t}\n${n}`。
- **处置结果**：✅ 已修复。自行取证核实后将 foe（defaultInspectCodesignDetails 还原稿）的 rawOutput 模板由双换行改回官方单换行，并附中文注释写明修复原因与官方证据（:7371-7377，const rawOutput 行字节偏移 286423，od 字节级确认二者之间恰一个 \n）；typecheck 通过。改动文件：`src/broker/server/helper-verifier.ts`（施工记录未载编译产物重建）。

#### G35 · PiP 会话客户端残留第十五轮 presentationToken 可选参（low）

- **位置**：`packages/zcode-cua/src/broker/server/windows-helper-host.ts:620`（公开类型面 `packages/zcode-cua/pip-session-node.d.ts` 的 presentationToken 选项）
- **差距**：createPipSessionClient 仍保留第十五轮 presentationToken 可选参并在 authenticate 时附加 token 字段，而 R10 已裁定 token 模型整体退役、官方 0.6.5 恒只发 role:"presentation"；services 侧消费者与 helper-host 已同步退役，仅此草稿与 pip-session/node 公开类型面（presentationToken?: string）残留。
- **官方证据**：桌面宿主 out/host/index.js @952535 `function z7(e){let t=new aw(e.socketPath,{authenticateParams:{role:"presentation"},timeoutMs:e.timeoutMs??3e3,peerChecker:e.peerChecker}),...`——无 token 通道；仓内佐证：`helper-host.ts:44` 注「R10：token getter 随 token 模型退役移除（官方 0.6.5 零 token）」、services/cuaPipSessionService.ts「切段客户端恒发 role:'presentation'，无需（也不再接受）presentationToken 传参」。
- **处置结果**：✅ 已修复。按 R10 退役清除：S$ 草稿 token 分支与 pip-session/node 入口 presentationToken 选项删除，authenticateParams 恒为 {role:"presentation"}，对齐官方 z7 切片（官方 app.asar 提取 out/host/index.js 2,436,953 字节 @952535 逐字核实无 token 通道）；已重编译产物并全绿自查。改动文件：`src/broker/server/windows-helper-host.ts`、`broker/server/windows-helper-host.js`、`pip-session-node.d.ts`、`pip-session-node.js`。

#### G36 · open -W 拉起 Helper 未净化 env（low）

- **位置**：`packages/zcode-cua/src/broker/server/helper-permission-request.ts:65`
- **差距**：open -W 拉起 Helper 时把进程 env 原样传给 execFile，官方所有 LaunchServices 发射（preflight/openHelperApp）都先经白名单净化（HOME/TMPDIR/…/__CF_USER_TEXT_ENCODING + PATH 固定值）；注意官方 app 内无 --permission-request 模式的宿主侧调用方（只有 helper 侧模式实现与 --permission-preflight lane），且本模块当前被 server/index.ts 的 fail-closed 桩遮蔽未接线。
- **官方证据**：桌面宿主 out/host/index.js @853941 `var jMe=new Set(["HOME","TMPDIR","TMP","TEMP","USER","LOGNAME","SHELL","TERM","LANG","LC_ALL","LC_CTYPE","__CF_USER_TEXT_ENCODING","ZCODE_CUA_PIP_DEBUG"]);`，@853672 preflight QQ 以 `t.launchOpen(DMe(...),t9(void 0),o,a)` 传净化 env，openHelperApp $Me 亦 `t9(e.env)`；官方 app 全量检索无 --permission-request 宿主侧调用方（该模式仅 Helper 侧实现，宿主面本仓 broker/server/index.ts:125-141 以 fail-closed 桩遮蔽本模块）。
- **处置结果**：✅ 已修复。open -W 拉起 Helper 的 execFile 改传 Uz(env)（helper-launcher.ts:488 还原的官方 t9 白名单净化：HOME/TMPDIR/TMP/TEMP/USER/LOGNAME/SHELL/TERM/LANG/LC_ALL/LC_CTYPE/__CF_USER_TEXT_ENCODING/ZCODE_CUA_PIP_DEBUG + LC_* 前缀 + PATH 固定 "/usr/bin:/bin:/usr/sbin:/sbin"），仅发射边界净化、sentinel 目录解析仍用原始 env，并同步重编译了 committed 产物；模块仍按任务说明保持被 index.ts:126-142 fail-closed 桩遮蔽未接线。改动文件：`src/broker/server/helper-permission-request.ts`、`broker/server/helper-permission-request.js`。

## 3. 台账分歧记录（含判定依据）

**扫描口径**：本轮六面扫描 36 项候选全部经官方证据比对确认为还原差距（confirmed 36），有意分歧 0 条、排除 0 条（intentionalDiv 为空）。判定依据：每条候选均有切段行号 / 官方 bundle 字节偏移 / 官方 host 资产 / 运行实测四类官方证据之一支撑「我方与官方不一致且我方无台账登记」，无一命中有意分歧的裁定条件，故本轮扫描未新增 intentional 台账条目。

**本轮新增台账登记（1 条，随 G6 落地）**：

- `specs/drora-divergence-ledger.md` 第 46 条：CuaProductHelperWorkspaceRegistry 按死面退役。判定依据（完整四证据源时间线，均载于台账）：
  1. 0.6.3 / 0.6.5 切段：`pruneDisabled` / `targetsByWorkspaceKey` 双键零命中；
  2. 官方 3.18.2 host（asar 提取 out/host/index.js）与 node-repl-host server.js：双键零命中，同位能力为配置文件判定 `isCuaEnabledForContext`（`$E(process.env)||k7({env:process.env,workingDirectory:…})`），无 setEnabled 注册表；
  3. 本环境 `/Applications/ZCode_副本.app`=3.11.2 官方 asar out/host/index.js 字节 957172 **存在**该类（比我方 Vh 多 revision+recycleUntilStable 两成员）——与扫描任务前提矛盾，施工中自行取证后按施工纪律升级；
  4. 对齐目标 3.17.2 的官方 host 资产不在本环境，无法终验其当时是否存在。【2026-11-19 基线澄清：对齐目标即 3.18.2，第 3 点的 3.18.2 双键零命中即为权威终验，顾虑解除。】
  获用户终裁方向 (a) 按死面退役（该类在本仓 src/services/desktop 零消费者）；同时登记 3.18.2 isCuaEnabledForContext 同位能力待查观察（仅登记不施工）。

**待裁定项（本轮未登记结论，由 K2 上报）**：

- mcp/ 四个 d.ts 整体退役（对齐官方 0.6.5 无 mcp/）或保留并同步符号漂移。判定依据：保留派（镜像旧官方发布形态、WIP 仍在同步）与删除派（官方 0.6.5 包已无 mcp/、零读者——exports 无 ./mcp/*、包内 typecheck include:[src] 走源文件、runtime.d.ts 自包含）依据并存，按「无据不删」转待裁定，本轮未删未同步（详见第 4 节 K2）。同轮 G17 已另行将 session.d.ts/tools.d.ts 按当前 src 再生成并新增 dts-export-parity 对账门禁（见 2.4 G17），但「mcp/ d.ts 是否整体随官方退役」的裁定问题仍在。

**本轮引用的既有台账佐证（未新增登记）**：

- G17 修复依据引用台账 45/16（`specs/drora-divergence-ledger.md`）：mouse 三工具 Schema/Tool 族与 withKillSwitchPreflight 随官方已删除形态退役；
- G11 佐证 specs 全文无 AUMID 工具文案记录（台账零登记），支持「滞后还原而非有意分歧」判定；
- G35 佐证 R10 裁定（token 模型整体退役、官方 0.6.5 恒只发 role:"presentation"）。

## 4. K1/K2 欠账收口结果

### K1 · supersededStateIds 机制复活审查 —— ✅ 已收口（done=true）

- **处置**：取证确认官方 0.6.5 状态缓存类整体无 supersededStateIds 机制（切片 :39421-39456 字段表、:39504-39530 remember/get/has、:39545-39555 官方墓碑注释即任务所指 dist≈116294-116345、:39574-39617 三个查询方法、:39738-39747 clear 均无该机制；grep 全切片无 superseded 字面量），且官方注释明言残留孤立注释属「被移除机制的残留」——据此删除还原稿复活的整套机制（Set 字段、remember/get/has/lastStateId/lastStateIdFor/latestStateForAppRef/clear 的引用、isSuperseded/markMutationDispatched/consumeReferencedState 三方法，repo 内无任何调用方），在原 Set 位置与 requiresRefresh 上方各留中文注释注明切片行号依据并还原官方墓碑文本。
- **改动文件**：`packages/zcode-cua/src/mcp/session.ts`、`packages/zcode-cua/mcp/session.js`、`packages/zcode-cua/mcp/session.d.ts`。
- **验证**：typecheck 通过；build 已同步 mcp/session.js；mcp/session.d.ts 因 tsconfig declaration:false 不随 build 再生，手工同步删除 10 行陈旧声明。附带跑包内测试：restored-smoke / cua-tool-layer-smoke / lazy-discovery-bridge 通过；tool-surface-065（读已退役的 src/mcp/server.ts，HEAD e11a32ef4 删除）与 embedded-build-id / mac-launch-contract（本机 dev helper bundle id dev.drora.cua-helper.dev ≠ dev.drora.cua-helper）为预先存在失败，与本次改动无关（已逐项核实）。

### K2 · pip-session / mcp d.ts 幻影排查 —— ⏸ 未收口，转待裁定（done=false）

- **① pip-session 面（无需改动）**：pip-session.js / pip-session-node.js 及配套 d.ts 非幻影——纯官方 upstream main（fec9759:packages/zcode-cua/）清单同款存在，pip-session.js「export {};」与 pip-session.d.ts 官方字节级一致（官方包为无 src 预构建形态），且有活消费方（`desktop/src/main/cuaPipFocusRouter.ts:1` 类型导入、`test/restored-smoke.mjs:17` 导入 ./pip-session/node）与 exports 条目，保留原样。
- **② mcp/session.d.ts（转待裁定）**：不在生成链（tsconfig declaration:false，build 实测零触碰任何 d.ts），为手维护镜像且零读者（exports 无 ./mcp/*、包内 typecheck include:[src] 走源文件、runtime.d.ts 自包含），与 src 漂移（K2 记录：tools.d.ts 差 1 对——src withActionPolicy vs d.ts 旧名 withKillSwitchPreflight；session.d.ts 缺 18 多 23）。保留派（镜像旧官方发布形态、WIP 仍在同步）与删除派（官方 0.6.5 包已无 mcp/、零读者）依据并存，按「无据不删」转待裁定项上报，本工项未删未同步。
- **验证**：build 前快照 vs 重跑后 `diff -rq` 零差异（产物自洽，WIP mcp/session.js 即当前 src 的 esbuild 产物）；typecheck 通过。
- **待裁定**：mcp/ 四个 d.ts 整体退役（对齐官方 0.6.5 无 mcp/）或保留并同步 42 个符号漂移。
- **注**：同轮 G17 施工已将 session.d.ts / tools.d.ts 按当前 src 再生成并新增 dts-export-parity 对账门禁（其记录为 session 删 24 补 18、tools 删 1 补 1，与 K2 记录的「缺 18 多 23」系两条并行施工记录、计数口径未在本轮数据内对账）；整体退役与否仍待裁定。

## 5. 门禁真实结果

| 门禁     | 结果   | 说明                                                       |
| -------- | ------ | ---------------------------------------------------------- |
| 主门禁   | ✅ 通过 | 本轮记录 mainGatePassed=true，无失败尾部输出（mainGateTail 为空） |
| 宿主门禁 | ✅ 通过 | 本轮记录 hostNote="通过"                                    |

（两条结果均转引自本轮门禁记录，本次撰写未复跑。）

## 6. 如实上报与遗留观察项

以下均转引自本轮各施工记录，未在本轮数据内闭环：

1. **既有失败（多批施工一致复核，与本轮改动无关）**：
   - `embedded-build-id` / `mac-launch-contract`：本机已装 dev helper app bundle id `dev.drora.cua-helper.dev` ≠ 期望 `dev.drora.cua-helper`（机器态；G6 记录：mac-launch-contract 在 /tmp 干净 worktree 加全部 WIP+本次文件则通过）；
   - `tool-surface-065`：HEAD e11a32ef4 已删除 src/mcp/server.ts 而 test:39 仍读该文件（ENOENT）。
2. **G5 须知会**：构建后 `mcp/errors.js` 从快照中的 WIP 修改态回到与 HEAD 一致（其 src 从未改动、当前 dist==当前 src 规范构建==HEAD）；工作区有并行 worker 同时活动，无法区分系并行还原还是本次构建覆盖陈旧产物，原内容不可恢复。
3. **编译产物同步缺口（记录层面）**：G13、G29、G31、G34 四条施工记录仅登记 src 改动与 typecheck 通过，未载各自编译产物重建；同面后续工项有重建记录（G11/G12 之于 mcp/session.js、G32/G33 之于 broker/server/helper-verifier.js），但是否涵盖上述前序 src 改动，本轮数据未载明。G10 记录明确注明其 dist 未自行重建（避免覆盖并行工项），据 G11 记录其重建已将 list_windows onscreen 勘误同步至 dist。
4. **G30 win 侧联动**：win 侧 vendored 0.6.3 helper（服务端=2，仅拒 >2，client 3 可过门）未随本处单点先升，需按 win32 设计文档断层#1 与 W1 换装三件套一揽子处理（修复注释已载）；该工项未跑包级 test 套件（任务仅要求 typecheck）。
5. **G31 次级佐证未复核**：任务所引桌面宿主 out/host/index.js @~859.6k 未在本仓找到（现有 packages/desktop/out/host/index.js 为 195k 自建产物）；主证据官方 0.6.5/0.6.3 切片已直接读取确认。
6. **G11 范围外**：open_application :4728 "(AUMID for UWP)" 在两份官方 index 切片中均不存在，建议扫描员另行甄别。
7. **G19 范围外**：CallBrokerMethodArgs/ProbeHelperHealthOptions 缺运行时实际读取的 token 成员（broker/index.js:4/:37）属既有声明的成员级缺口，不在 G19 命名清单内。
8. **G32 范围外**：zcode-cua-helper/src/targeting/treeNormalization.ts 的 SEA 旧驼峰副本未动。
9. **G7**：`pnpm fmt:check` 全仓基线失败 210 文件（均在 specs/zcode-cua-helper 等，非本次改动文件）。
10. **G6 观察项**：3.18.2 isCuaEnabledForContext 同位能力仅登记台账待查观察（仅登记不施工）。
11. **K2 待裁定**：见第 4 节。
