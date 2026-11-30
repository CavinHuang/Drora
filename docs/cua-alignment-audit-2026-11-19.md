# CUA 对齐「审查的审查」报告（2026-11-19）

本文是 2026-11-19 CUA 对齐工作的第三轮记录：对第二轮报告《CUA 三插件全量对齐结果（2026-11-19）》（`docs/cua-full-alignment-2026-11-19.md`，下称「对齐报告」）的反查结论与其 §7 收口批做独立反查（「审查的审查」），并对确认成立的缺口落地修复（AUD-1～AUD-7）。全部条目转引自本轮四路审查、13 条反查抽验记录与 7 项修复记录；`path:line`、官方字节偏移、命令与退出码均随条目附注。只写事实，不作未取证推断。

## 0. 结果总览

| 维度 | 结果 |
| --- | --- |
| 反查抽验 | 13 条记录（P3 编号 6 项 + P2 编号 6 项 + 收口批 §7 第 4/5 条 1 项），**upheld×13、推翻×0** |
| 四路审查（R1/R2/R3/R4） | R1/R3/R4 共登记 13 项发现（medium 7 + low 6）；**R2 在本轮数据中无任何登记条目**（如实留白，见 §1） |
| 确认成立并修复 | medium×7 全部落地（AUD-1～AUD-7，done=true）；其中 AUD-2/AUD-3/AUD-4 核实时目标态已存在于工作区（由 AUD-1 并行批完成），按最小改动纪律零新增编辑并如实登记归因 |
| low 级记录 | 6 项，不修仅登记（§4） |
| 门禁 | P2 exit 0（p2Ok=true）、P3 exit 0（p3Ok=true）（§5） |
| 对前报告的回写 | AUD-6 对对齐报告 §7 条目 3 的构成勘误已写入该报告（「16 处→AUD-6 后 20 处」） |

## 1. 四路审查结论

本轮审查按 R1–R4 四路展开；结论条目与证据如下（详细证据在 §3/§4 对应条目内）。

### R1（对齐报告 P2/收口批代码面复核）

登记 3 项发现：

1. **（medium / omission）display/zoom 辅助家族死导出**：六 ToolDef 退役后 `packages/zcode-cua/src/mcp/session.ts` 的 composeZoom/mapZoomResult/ZOOM_ERR_BOTH/ZOOM_ERR_NEITHER/parseTopology/parseDisplay/capturedDisplay/publicDisplayList/displayTopologyFingerprint 全仓零消费、仅存定义+导出；`session.ts:2060-2062` 注释仍以「非元素 target 由 composeZoom 运行时校验兜住」解释 elementTargetArg 退役，该兜底路径已随 zoomTool 删除不可达，理由悬空。官方 0.6.3 与 0.6.5 切段对全部 7 名 rg 零命中；同批先例自相矛盾（waitNote/defaultSleep2 按零消费退役，本家族同性质却留下）。
2. **（medium / regression）session.d.ts 四导出名 declare 断裂**：手工删 declare 误伤 3 个在役符号（scrollNote、OFFICIAL_CUA_FRAME_INTEGRITY_META_KEY、typeViaAppOrFocus），新增导出 mouseButtonEnum 漏配 declare——4 个导出名在文件内无声明；tsc 6.0.2（--skipLibCheck false）复现 4 条 TS2304/TS2552；parity 门禁只校验导出面，恰为无门禁区。
3. **（low / doc-drift）台账 55 第三串 join 锚点漂移**：`specs/drora-divergence-ledger.md:797` 称三处 join 还原官方锚均为 server.js vendored 段，第三串 `"frame_id,height,media_type,sha256,version,width"` 在 server.js 零命中，实际锚在 glm/zcode.cjs@4187071（还原本身正确）。

**R1 结论**：收口批在退役六 ToolDef 时制造了同性质死导出遗漏；手工维护 d.ts 引入类型面断裂；台账存在锚点引用漂移。

### R2

本轮提供的审查数据中**无 R2 登记条目**，无可记述的发现与结论（如实留白，不虚构）。

### R3（独立复核，与 R1 部分同靶）

登记 4 项发现：

1. **（medium / omission）zoom 族四符号孤儿**：composeZoom/mapZoomResult/ZOOM_ERR_BOTH/ZOOM_ERR_NEITHER 零消费仍导出；官方双锚（0.6.5/0.6.3 切片、3.18.2 dist）零命中——与 R1 第 1 项同靶，独立复核坐实。
2. **（medium / omission）display 拓扑族五符号孤儿**：capturedDisplay/displayTopologyFingerprint/parseDisplay/parseTopology/publicDisplayList 传递性零消费；官方双锚零命中（含行为字面量 scale_factor）；注意 topology_fingerprint 字段的 frame/capture 消费链 live，不可连带删除——R1 第 1 项的同族扩展。
3. **（medium / regression）session.d.ts 双向失真**：tsc 再生成对照（repo 2101 行 vs 再生成 1966 行）证实误删 3 个 declare + 残留已退役六 ToolDef 的类型形状（displayActionTools 元素形状、observationToolsByName 联合中 openApplication/zoom 形状），与运行时 `displayActionTools = []` 直接矛盾；`node test/dts-export-parity.mjs` exit 0 实证门禁盲区——与 R1 第 2 项同靶并扩展形状残骸面与门禁盲区证据。
4. **（low / doc-drift）client.d.ts 手工维护而非 tsc 产物**：repo 版含 src 中不存在的 JSDoc（P2-13/P2-12）与单行化格式，currentPipToolRequestContext 返回类型与再生成结果存在 `| null` 差异，与 parity 脚本自述前提矛盾。

**R3 结论**：独立复核坐实 R1 两处 medium 缺口，扩展了 d.ts 失真面（形状残骸）与门禁盲区实证；client.d.ts 同为手工件。

### R4（文档/台账/报告登记面审查）

登记 6 项发现：

1. **（medium / omission）收口批键值同步漏网两文件**：`apps/drora-cli/packages/core/src/runtime/session-features/CONTRACT.md:23` 与 `architecture-policy.yaml:2143` 仍写四键 drora/ 旧值，不在三活文档清单亦不在豁免件，对齐报告 §7 条目 3「16 处同步+豁免登记」未覆盖，收口后全仓四键旧值未清零；并核对出 §6 条目 3 的 6 文件构成与 §7 豁免清单（pass27/28 误列）需勘误。
2. **（medium / doc-drift）app-associations 键名漂移**：活文档 `docs/cua/cua-tool-app-identity-summary.md:18/:38` 仍写 `_meta["drora.cua/app-associations-v1"]`，与代码权威值 `zcode.cua/app-associations-v1`（`packages/zcode-cua/host-display-contract.js:1`）不一致（运行时该旧键不存在，按文档 grep 代码不可达）；同族代码注释残留 `apps/drora-cli/packages/contracts/src/interfaces/mcp.port.ts:186`、`apps/drora-cli/packages/core/src/tool/executor/result-display.ts:421`。
3. **（low）对齐报告 §1.3 P3 #5 官方证据字节偏移 @4830240 失实**（实测 4830216/4830220，见 §4）。
4. **（low）drora-helper-locations.js 行数登记 36 失实，实测 35 行**（登记时点即误，非后续漂移）。
5. **（low）frame-contract 域行号随同日后续批次漂移未随批勘误**（665→669 行、:97→:101、join 三处 :58/:129/:531→:61/:132/:534）。
6. **（low）台账 50 dist 时点计数未随 19:38 重建更新**（5,513,576B→5,515,288B；字节锚 :18773 仍准）。

**R4 结论**：收口批键值同步存在漏网文件；对齐报告与台账存在多处行号/字节偏移/计数登记漂移（多为时点性，符号锚仍准）。

## 2. 反查抽验逐项 verdict（13 条：P3×6 + P2×6 + 收口批×1，全部 upheld）

抽验方法：对每项做官方锚亲读（`dd` 切官方 server.js / upstream 切段的字节偏移片段）、本仓位点复核、全仓残留 rg 扫描与测试断言核对。13 条全部 upheld；**推翻项为 0，故无双方证据对立条目可列**（如出现推翻项，须并列审查方与被审方双方证据——本轮无此情形）。

### 2.1 P3 面（对齐报告 §3.3 结论抽 6 项）

| 项 | 报告原判 | verdict | 要点 |
| --- | --- | --- | --- |
| P3-1 request-context 全链 | §3.3 identical | **upheld** | 读方 `apps/drora-cli/packages/node-repl-host/src/server.ts:398` `requestContextSchema.safeParse(meta?.["com.zcode/request-context"])`，官方锚亲读坐实（dd 切 server.js @4879860-4880260 同语句，fallback UNTRUSTED_SESSION_KEY 同在）；写方 `apps/drora-cli/packages/adapters/src/mcp/index.ts:2391` 无条件命名空间注入；测试断言（`adapters/tests/mcp-official-auth-stdio-meta.test.ts:191`、`mcp.test.ts:306/344`、`node-repl-host/test/bundle-smoke.test.ts:138/222`、`mcp-server.test.ts:50/762`）与 `headless-browser.e2e.test.ts:155` 注入全为官方键；`official-mcp-auth.ts:31-34` 注释口径已更新；rg 全仓代码/测试零 `com.drora/request-context`（命中均系 specs 销案注记 ledger:707 与历史记录文档） |
| P3-3 ZCODE_CUA_PLUGIN_ROOT env 键 | §3.3 identical | **upheld** | host `node-repl-host/src/server.ts:75` `process.env.ZCODE_CUA_PLUGIN_ROOT ?? pluginRoot`，官方锚亲读坐实（dd 切 @4870520-4870870 官方原文）；producer `bootstrap/src/app/built-in-node-repl.ts:46` 仅注入 ZCODE_CUA_PLUGIN_ROOT（DRORA_ 名仅存 :41 退役记档注释）；运行时代码零 DRORA_CUA_PLUGIN_ROOT 注入/读取；§7 第 7 条 dist 重建亦验证：`node-repl-host/dist/mcp/server.js`（19:38 构建，5.5MB）rg DRORA_ 键零命中、ZCODE_ 键 4 处 |
| P3-4 四 _meta 键（browserScreenshotContentIndices/nodeReplCuaApp/nodeReplBrowserUse/nodeReplComputerUse） | §3.3 residual→§7 第 3 条处置 | **upheld** | 四常量单点定义 `apps/drora-cli/packages/contracts/src/interfaces/mcp.port.ts:181/:192/:204/:211`，值均 zcode/ 前缀；官方四锚亲读坐实（dd 切 @4861180-4861700 连续段，四 var 声明值逐字相同）；消费方 `node-repl-host/src/result.ts:108-124/213` 全经 DRORA_MCP_* 常量引用，代码零手写 drora/ 值（rg exit 1）；§7 第 3 条活文档同步实测成立（`20-node-repl-call-ledger.md:14-16/114-118/153`、`cua-tool-app-identity-summary.md:25/39-40`、`session-features-header.md:114/123` 四键全部 zcode/ 前缀） |
| P3-6 browser broker win32 管道前缀 | §3.3 identical | **upheld** | `node-repl-host/src/call-ledger/browser-broker-proxy.ts:54-55` win32 `\\.\pipe\zcode-node-repl-browser-${randomUUID()}` / unix `znrb-${randomUUID()}.sock`，与官方锚亲读逐字面一致（dd 切 @4838650-4838990，仅打包器改名差异）；附带 bootstrap `node-repl-browser-broker.ts:99-100` `zcode-node-repl-${id}`/`znr-${id}` 与官方 zcode.cjs @14747657（函数 AOc）逐字一致；全仓代码零 drora-node-repl-browser 残留（rg exit 1）。微瑕披露见 §2.4 |
| P3-7 CUA broker win32 管道前缀 | §3.3 identical | **upheld** | `node-repl-host/src/cua-broker.ts:40-41` win32 `zcode-node-repl-cua-` / unix `znrc-`，与官方锚亲读逐字面一致（dd 切 @4848560-4848860）；全仓代码零 drora-node-repl-cua 残留；P3-6/P3-7 成对约束未触发（两处同批均已恢复官方字面） |
| P3-9 进程标题 zcode-node-repl-mcp | §3.3 identical | **upheld** | `node-repl-host/src/server.ts:65` `export const NODE_REPL_MCP_PROCESS_TITLE = "zcode-node-repl-mcp";`，官方锚亲读坐实（dd 切 @4870294-4870554，顺带互证 P3-8 WORKER_KIND 同字面）；消费点成对同步实测：desktop E2E multisession 测试 :23、`docs/mcp-stateless-node-repl.md:222`；代码零 drora-node-repl-mcp 残留。注：本轮一次 `rg -rn` 因 -r 替换标志误显 "n"，已用无标志 rg 复跑确认真实字面 |

### 2.2 P2 面（对齐报告 §3.2 结论抽 6 项）

| 项 | 报告原判 | verdict | 要点 |
| --- | --- | --- | --- |
| P2-1 会话粘滞显示面退役 | §3.2 identical | **upheld** | 四符号 selectedDisplayId/selectDisplay/selectedDisplay/clearSelectedDisplay 于 `packages/zcode-cua` src+mcp rg 零命中；孤立注释后无字段复现官方切段（`upstream/zcode-cua-0.6.5.index.js:39428-39431`，本仓 `session.ts:304-310` 同序+退役注释）；session clear()（:751-762）无 display 复位、frameRegistry.clear() 直连官方 emptyTreeWarmups.clear()；per-call 唯一通道 `client.ts:1151` `{ display_id: (options as any).displayId ?? null }` 与官方切段 :38546 同式（仅 TS 断言）。时序说明见 §2.4 |
| P2-6 encodeScreenshotRaw originalBytes 退役（任务文写 P2-7，报告编号 P2-6） | §3.2 identical | **upheld** | 本仓 `session.ts:3562-3600` 与官方切段 :41671-41707 亲读逐语句比对一致（maxEdge/quality/maxB64 缺省、computeAgentSize、等尺寸直通分支、encodeUnderBudget 解构、返回集恰六字段 agentBytes/mediaFormat:"jpeg"/geometry{original,agent}/finalQuality/shrinkTrail）；originalBytes 全 src/test/mcp 零命中，唯一残迹 :3568-3569 中文退役注释（非代码面） |
| P2-8 open_application file URL 窗口校验链退役 | §3.2 identical | **upheld** | 八符号（FILE_URL_WINDOW_VERIFY_ATTEMPTS/fileUrlWindowVerify 族/waitForFileUrlWindow 等）于 `packages/zcode-cua` 与 `apps/drora-cli/packages` 源码 rg 零命中（electronNativeBackend.ts 记档注释按「退役处留官方证据」纪律保留，报告已声明）；REMOVED_TOOL_GUIDANCE（`session.ts:6821-6824`）与官方切段 :44887-44890 逐字一致，恰 open_application 一项；startTargetAppDisplayLookup 保留系 P2-14 面（`client.ts:1335` 门为官方同式，与官方切段 :38705 对照一致），非 P2-8 残留。时序说明见 §2.4 |
| P2-11 keyboardRuntimeTools 收敛官方 8 项 | §3.2 identical | **upheld** | 本仓 `session.ts:6638-6651` 八项表与官方切段 :44184-44197 亲读逐字一致（KEYBOARD 4/SEMANTIC 1/PASTE 1/RUNTIME 2，条目/顺序/分区注释全同）；holdKeyTool/waitTool/readClipboardTool/writeClipboardTool 四 ToolDef 全 src/mcp 零命中（仅退役记档注释）；TOOL_DEF_BY_NAME（`tools.ts:122-127`）四数组合并与官方 :44198-44202 同构，实测 3+0+3+8=14 项＝官方，TOOL_NAMES 14。时序说明：反查时点 20 项（官方 14+R4.3 保留 6）已被收口批收敛至恰 14＝官方 |
| P2-13 client.ts callBroker pip_session_context 注入 | §3.2 identical | **upheld** | 本仓 `client.ts:1320-1333` 注入块与官方切段 :38693-38710 亲读逐 token 比对一致：callBroker 顶部 `const context = currentPipToolRequestContext(); if (context)` 无任何方法门，pip_session_context 恒注入 session_id，turn_id/actionTitle 条件展开；P2-13 施工前的 capture_app 方法门零残留 |
| P2-20 mcp/ 四件拆分+exports/build 链包形态 | §3.2 identical | **upheld** | `packages/zcode-cua/mcp/` 四件 .js+.d.ts 在场且为收口批后新鲜构建（19:38/19:37，退役符号零命中）；build 链 `package.json:60` `tsc -p tsconfig.json && esbuild src/mcp/{errors,client,session,tools}.ts --outdir=. --outbase=src && node test/dts-export-parity.mjs`；exports 面亲数 12 键无 ./mcp 入口；官方对照亲跑 `git ls-tree --name-only fec9759:packages/zcode-cua/` 得 29 文件平铺无 mcp/ 目录；顺带核实 dependencies `@modelcontextprotocol/sdk: ^1.27.1`（P2-22 官方 spec 形态） |

### 2.3 收口批（对齐报告 §7 第 4/5 条）

| 项 | verdict | 要点 |
| --- | --- | --- |
| 六 ToolDef 官方锚退役（session.ts 六 ToolDef + 六 schema + 辅助 resolveCapturedDisplay/parseScreenshotCaptureWindows + fileTarget/windowIds + waitNote/defaultSleep2 + observationTools 收敛 + listAppsSchema 复原） | **upheld** | 六 ToolDef 与六 schema 符号及两辅助于 `packages/zcode-cua/src` 无过滤 rg 零代码命中（仅退役记档注释）；fileTarget/windowIds/waitNote/defaultSleep2 全 src 零命中（`mcp/session.js:558-559` 的 windowIds2 系官方切段 :39613-39614 同源局部变量的打包改名，非残留）；observationTools=[listAppsTool, listWindowsTool, getAppStateTool]（`session.ts:4535`）与官方切段 :42361-42366 逐字一致、displayActionTools=[]（:4536）一致；listAppsSchema（:2797 `z.object({}).strict()`）与官方 :40189 等价复原（zod 别名差）；编译产物零退役符号（d.ts 系 19:37 tsc 再生）。微瑕：§7 所记「3741 注释更新」行号已随后续编辑漂移（收口注释现位于 :3611-3613/:4527-4528），属注释级行号引用、不影响行为面 |

### 2.4 抽验中的微瑕、时序与范围外披露（upheld 项附带事实）

1. **P3-6 微瑕（证据引用失实，行为无差）**：bootstrap `node-repl-browser-broker.ts:93` 注释引「@11882791 函数 kPi」，该偏移/函数名在官方 zcode.cjs 实测不复现（rg kPi 命中 5 处均非 socket 面；server.js 仅 4.88MB 容不下该偏移）；被引字面量本身官方在场（@14747657 函数 AOc）且本仓一致。
2. **P2-1 时序说明**：P2-1 施工态声明「screenshot 调用改回 deps.broker.screenshot({})」已被 §7 收口批 superseded——screenshot ToolDef 整体退役后 broker.screenshot 调用零命中，终态更贴官方（官方 0.6.5 无 screenshot 工具）。
3. **P2-8 时序说明**：P2-8 施工态声明「openApplicationTool 保留 R4.3 裸 ToolDef」已被 §7 收口批 superseded（openApplicationTool 现整体退役，官方同构零命中）。
4. **P3-1 范围外披露（未同步，建议后续处理）**：活文档 `docs/mcp-stateless-node-repl.md:165`、`apps/drora-cli/docs/design/v2/tool/20-node-repl-call-ledger.md:32`、`docs/cua/producer/subagent-runtime-scope-boundary.md:4`、`docs/cua/multi-session-cursor-overlay-spec.md:93` 仍写 `com.drora/request-context` 旧键——不在 P3-1 声明面（代码与测试）内，亦未被 §7 第 3 条活文档同步覆盖（该批仅 P3-4 四键 16 处）。
5. **P3-9 取证事故自纠**：一次 `rg -rn` 因 -r 替换标志误显 "n"，已用无标志 rg 复跑确认真实字面（不影响 verdict）。

## 3. 确认成立并修复的项（medium×7 → AUD-1～AUD-7，全部 done=true）

四路审查的 7 项 medium 发现全部确认成立并修复；每项的发现证据、修法、自查命令与退出码、未跑面如实记录如下。

### AUD-1（R1）：display/zoom 辅助家族死导出退役

- **发现**：见 §1 R1-1（session.ts:2490-2539、3055-3113、4330、4517 及导出行，镜像 mcp/session.d.ts；零消费证据、官方双锚零命中、waitNote/defaultSleep2 先例矛盾）。
- **修复**（files：`packages/zcode-cua/src/mcp/session.ts`、`mcp/session.js`、`mcp/session.d.ts`、`specs/drora-divergence-ledger.md`）：ask 列 9 名 + 同准则扫入 2 名常量（DEFAULT_JPEG_QUALITY/DEFAULT_MAX_EDGE，composeZoom 独占消费，不扫入即制造两个新死导出），共 **11 符号**退役（display 族四函数 + publicDisplayList + mapZoomResult + composeZoom 整函数 300 行 + ZOOM_ERR_BOTH/NEITHER + 两 DEFAULT_*），各留退役墓碑注释；:2060-2062 悬空注释改写为如实记录（现仅剩官方单层 superRefine(parseTarget)）；mcp/session.js + session.d.ts 按包内 G17 机制重建（pnpm build 首跑 dts-export-parity 正确拦下 stale d.ts 的 8 名 ghost，按脚本自述命令 tsc 再生成后通过）；台账 55 补记（ledger:797，含保留项说明：composeSourceCrop 截图发帧路径活消费保留；probeScreenshotSize/encodeUnderBudget/resolveTarget/issueFrame 等均别处活消费保留）。仓外核实：ui 包本地同名 parseDisplay 与 zcode-cua-helper 自有 displayTopologyFingerprint 为独立实现，无 zcode-cua 导入。
- **自查（实跑，exit 0）**：`source .zcode/toolchain-env.sh && pnpm --filter @drora/drora-cua typecheck`（首尾各一次）；`pnpm --filter @drora/drora-cua build`（dts-export-parity ✓）；`pnpm --filter @drora/drora-cua test` 全 7 套件（restored-smoke、embedded-build-id、mac-launch-contract、cua-tool-layer-smoke、tool-surface-065、lazy-discovery-bridge、dts-export-parity）。
- **未跑（如实）**：根级 pnpm typecheck/lint（ask 自查域限定为包 filter；session.ts 属还原区 oxlint 豁免目录）；node-repl-host typecheck（apps/drora-cli 子工作区，根 filter 不匹配，且仅消费未动的包根导出）。

### AUD-2（R1）：session.d.ts 四导出名 declare 断裂修复

- **发现**：见 §1 R1-2（4 个导出名无 declare、tsc 4 条报错复现、parity 门禁盲区）。
- **核实结论**：**该缺陷在当前工作区已不成立**——四处 declare 均已在文件内且形状与 src 一致（session.d.ts:750 scrollNote、:811-815 mouseButtonEnum、:1057 OFFICIAL_CUA_FRAME_INTEGRITY_META_KEY、:1600 typeViaAppOrFocus 六参新签名）；export 语句现位于 :1931，导出 273 名（审计快照 284 名/2101 行系已被后续演进取代的中间态）。**本任务零编辑（最小改动=0）**；修复动作非本任务完成，git 无法归因到具体批次，如实标注。
- **自查（实跑）**：导出↔declare 交叉校验脚本（273/273，缺失=0）；src↔d.ts 导出 parity（273=273 集合顺序全等）；dist 冒烟（CJS require 与 ESM import，四符号 typeof 全部非 undefined）；`node test/dts-export-parity.mjs` exit 0；tsc 6.0.2 复现（--skipLibCheck false）exit 0，原 4 条 TS2304/TS2552 全部消失（仅剩不带 --types node 时的环境性 TS2591/TS2503）；`source .zcode/toolchain-env.sh && pnpm --filter @drora/drora-cua typecheck` exit 0。

### AUD-3（R3）：zoom 族四符号退役收口 + :2060-2061 注释勘误

- **发现**：见 §1 R3-1（与 R1-1 同靶）。
- **核实结论**：目标已在工作区由并行 AUD-1 补记批次完成（ledger:797），覆盖面超出本项（四符号外加 DEFAULT_*、display 族共 11 符号）。**本任务零新增改动**（再改即重复）。独立取证：rg 四名仅命中退役注释与台账条目，src 导出块/镜像 session.js 导出尾/d.ts 导出语句三层零残留；官方零锚点自行重跑（0.6.5 切片 zoom 词仅 :41425-41426 Figma 文案两处；0.6.3「zoom: pass either region」0；3.18.2 dist 两条错误锚点串 0，zoom 词 5 处逐条核验全为 Figma instructions 与 browserViewportZoomOptions）；注释勘误在位并附官方证据行号（upstream :40168-40188/:40210/:40223/:40231）。
- **自查（实跑）**：`source .zcode/toolchain-env.sh && pnpm --filter @drora/drora-cua typecheck` exit 0；`node packages/zcode-cua/test/dts-export-parity.mjs` exit 0。注：ask 中行号（3055-3113/:4330/:6880 等）为退役前快照，行号已漂移，以符号名检索为准。

### AUD-4（R3）：display 拓扑族五符号退役

- **发现**：见 §1 R3-2（五符号传递性零消费、官方双锚零命中、topology_fingerprint live 链须保留）。
- **核实结论**：修法已完整存在于未提交工作区（由台账 55「AUD-1 补记」批执行并登记，ledger:797）。**本役零代码改动**，逐点独立取证：①退役完整性（五名仅存退役注释 src/mcp/session.ts:2493-2498、:4167-4177，编译产物零命中 exit 1，git diff 确认五定义+五导出均为删除行；余下命中均系台账文档、UI 模块自有 parseDisplay、zcode-cua-helper 独立实现）；②官方零命中复核自跑（0.6.5/0.6.3 切片 exit 1；官方 dist server.js scale_factor/list_displays/set_display/cursor_position 均 count=0）；③live 链未连带删除（src :1343-1344/:1401/:4493 三处在场，编译产物 :1064/:1105/:3599 在场，官方 dist topology_fingerprint 字节偏移实测全集含 ask 引用三锚；ask 列的 :3280/:3341-3343 位点在 composeZoom 体内，其删除属 zoom 族退役的独立决策，非 display 族连带误删）。
- **自查（实跑）**：`source .zcode/toolchain-env.sh && pnpm --filter @drora/drora-cua typecheck` exit 0（跑两次确认）。

### AUD-5（R3）：session.d.ts 双向失真——主缺陷已再生成收口，落地 declare 级 parity 门禁

- **发现**：见 §1 R3-3（误删 3 declare + 形状残骸 + 2101 vs 1966 行对照 + parity 门禁盲区实证）。
- **核实结论**：主缺陷在当前工作区已收口——`npx tsc -p tsconfig.json --declaration --emitDeclarationOnly --outDir /tmp/r3aud-aud5`（exit 0）再生成 1931 行，与工作区 mcp/session.d.ts diff 为空、逐字节一致；三 declare 已回归，六 ToolDef 形状残骸已清除（`displayActionTools: any[]`、`observationToolsByName: Map<any, any>`，与 src `displayActionTools = []` 一致）。
- **落地改动**（file：`packages/zcode-cua/test/dts-export-parity.mjs`）：按修法方向补 **declare 级对账**——收集 declare function/var/const/let/class/enum/namespace/type/interface（含多名字 var 语句拆分）及顶层 interface/type 名，export 列表逐名必须有 declare 背书，失败文案指向 tsc 再生命令；头部中文注释记录 AUD-5 事故证据。
- **自查（实跑）**：正向 `node test/dts-export-parity.mjs` exit 0（四文件 52/71/273/12 个 export 名全有 declare，零误报）；**反向突变测试**——临时删三条 declare 后运行 exit 1，报 undeclared: [OFFICIAL_CUA_FRAME_INTEGRITY_META_KEY, mouseButtonEnum, scrollNote]，随后 cmp 逐字节还原（实证门禁可抓原事故形态）；`source .zcode/toolchain-env.sh && pnpm --filter @drora/drora-cua typecheck` exit 0；`pnpm --filter @drora/drora-cua test` 全 7 脚本 exit 0；根 `pnpm lint` exit 0（817 warning 全为存量，grep 0 处涉及本文件）。
- **未做（如实）**：名字级对账抓不住形状级残骸；全覆盖需门禁内嵌 tsc 再生成 diff（加重每次运行且引入 tsc 版本格式耦合），按施工项指示（「考虑补 declare 级对账」）仅实施 declare 级，形状级漂移仍以再生成 diff 为准（本项已证当前工作区与再生成一致）。

### AUD-6（R4）：四键 drora/ 旧值漏网两文件补收口 + 台账/报告勘误

- **发现**：见 §1 R4-1（CONTRACT.md:23、architecture-policy.yaml:2143 漏网；§6 条目 3 构成与 §7 豁免清单需勘误）。
- **修复**（files：`apps/drora-cli/packages/core/src/runtime/session-features/CONTRACT.md`、`architecture-policy.yaml`、`specs/drora-divergence-ledger.md`、`docs/cua-full-alignment-2026-11-19.md`）：①CONTRACT.md:23 两键 drora/nodeReplBrowserUse、drora/nodeReplComputerUse → zcode/ 官方值；②architecture-policy.yaml:2143 同两键 → zcode/ 值并附勘误指针；③台账 55 新增「docs 键值同步漏网补收口（2026-11-19 AUD-6 补记）」（ledger:801）：两漏网文件补同步（依据 mcp.port.ts 四常量官方锚 @4861240/@4861341/@4861408/@4861483）+ 豁免清单勘误（pass27/28 误列，实测两目录四键 pattern 零命中；§6 条目 3 的 6 文件实构成=三活文档+CONTRACT.md+architecture-policy.yaml+2026-08-19 spec，报告自身另计；豁免件实为收口报告与 2026-08-19 spec 两件）；④对齐报告 §7 条目 3 追加 AUD-6 勘误补收口说明，结果栏改「16 处→AUD-6 后 20 处，全仓四键旧值仅剩台账登记与两历史件」。
- **自查（实跑）**：改后全仓 rg 复扫四键旧值仅剩 3 件且均为登记/历史性质（drora-divergence-ledger.md:778/801、2026-08-19 spec:149、收口报告自身历史记录/勘误文本）；`python3 yaml.safe_load architecture-policy.yaml` 解析通过（top keys=4）；`source .zcode/toolchain-env.sh && pnpm --filter @drora/drora-cua typecheck` exit 0。
- **未跑（如实）**：全仓 pnpm typecheck/lint（本项改 2 markdown + 1 yaml reason 字符串 + 1 报告行，不触 TS/JS 源，按最小改动纪律未扩面）。

### AUD-7（R4）：drora.cua/app-associations-v1 键名漂移勘误为权威值

- **发现**：见 §1 R4-2（活文档 :18/:38 与两代码注释写旧键，运行时不存在）。
- **修复**（files：`docs/cua/cua-tool-app-identity-summary.md`、`apps/drora-cli/packages/contracts/src/interfaces/mcp.port.ts`、`apps/drora-cli/packages/core/src/tool/executor/result-display.ts`）：取修法方向一（改值），4 处改动全为文档/注释、零行为变化——活文档 :18/:38 改 `zcode.cua/app-associations-v1`；mcp.port.ts:185-188 键名改官方值并按同文件既有勘误体例补中文括注（权威常量 host-display-contract.js 的 CUA_APP_ASSOCIATIONS_META_KEY，属 P3-4 四键勘误同族漏网）；result-display.ts:421 键名改官方值。豁免件 2026-08-19 spec 未动（3 处残留保留）。
- **自查（实跑）**：rg 复查旧键仅剩豁免件 3 处，新键在 4 个改点全部在场与权威侧同值；`source .zcode/toolchain-env.sh && pnpm --filter @drora/drora-cua typecheck` exit 0；apps/drora-cli 为独立 pnpm workspace（根 filter 报 No projects matched），在其目录内 `pnpm --filter @drora/contracts --filter @drora/core typecheck` → turbo Done 两包通过。
- **未跑（如实）**：lint 未运行（ask 自查仅指定 typecheck；改动不含 React 组件/hooks，hooks 专项不适用）。

### 修复项复核标注（recheckNote 原文转引）

| 修复项 | 复核标注 |
| --- | --- |
| AUD-1 display/zoom 辅助家族死导出退役 | residual |
| AUD-2 session.d.ts 四导出名 declare 断裂修复 | identical |
| AUD-3 zoom 族四符号退役收口+注释勘误 | identical |
| AUD-4 display 拓扑族五符号退役 | identical |
| AUD-5 session.d.ts 双向失真+declare 级 parity 门禁 | identical |
| AUD-6 四键漏网两文件补收口+台账/报告勘误 | residual |
| AUD-7 app-associations 键名漂移勘误 | identical |

## 4. low 级记录项（不修仅登记，共 6 项）

以下 6 项按 low 级登记，本轮不施工，仅记录事实与建议修法方向：

| # | 域 | 位置 | 事实 | 证据要点 | 建议修法（未施工） |
| --- | --- | --- | --- | --- | --- |
| L1 | R1 | `specs/drora-divergence-ledger.md:797`（台账 55 frame-contract 段） | 第三串 join 官方锚引用漂移：`"frame_id,height,media_type,sha256,version,width"` 在 server.js 零命中，实际锚在 glm/zcode.cjs@4187071（minified 消费侧 `Object.keys(a).sort().join(",")!==…`）；还原本身正确 | `rg -c 'frame_id,height,media_type…' server.js → 0 hits`；`rg -bo` zcode.cjs → 4187071；前两串确在 server.js@4593788/4862623，OFFICIAL_CUA_IMAGE_MAX_PIXELS@4861735 在场 | 台账 55 该句补注第三串锚点为 zcode.cjs@4187071 |
| L2 | R3 | `packages/zcode-cua/mcp/client.d.ts:216-225`（对照 `src/mcp/client.ts:1068-1095`） | client.d.ts 为手工维护而非 tsc 产物：repo 版含 src 中不存在的 JSDoc（P2-13/P2-12，src 为 // 行注释 tsc 不会写入）与单行化格式；currentPipToolRequestContext 返回类型与再生成结果存在 `\| null` 差异（推断差异待 tsc 版本核对）；tools.d.ts 与再生成版 diff 完全一致 | diff /tmp/r3audit/mcp/client.d.ts vs repo 版逐条列出上述差异；tools.js 与 HEAD 相同故 git status 无 M | 与 session.d.ts 同批用 tsc 重新生成统一产物来源；手工注释如需保留移入 src 的 JSDoc 位置 |
| L3 | R4 | `docs/cua-full-alignment-2026-11-19.md:64`（§1.3 P3 #5 官方证据列） | 字节偏移 @4830240 失实：实测官方 0.7.0 插件 bundle 与 app GLM bundle（同为 4,882,727B、该区字节一致）SOCKET 声明起点 4830216（var 口径）/4830220（无 var 口径）、TOKEN 4830303；与同报告 §3.3 P3-2 及台账 53 矛盾，@4830240 不对应任何匹配起点 | `rg -bo 'var NODE_REPL_BROWSER_BROKER_SOCKET_ENV = "ZCODE_NODE_REPL_BROWSER_BROKER_SOCKET";'` → 4830216；无 var 口径 → 4830220/4830303（app bundle 同偏移双证） | 报告勘误 @4830240→@4830220（或统一 var 口径 @4830216） |
| L4 | R4 | `specs/drora-divergence-ledger.md:769`（台账 52）、`docs/cua-full-alignment-2026-11-19.md:54`（§1.2 P2 #24） | 「drora-helper-locations.js（36 行）」行数失实：实测 35 行（HEAD 与工作区均 35、文件以换行结尾无歧义、自 780721e74 唯一版本即 35 行，登记时点即误） | `awk 'END{print NR}'`/`wc -l` 均 35；`tail -c 50 \| od -c` 显示以 `}\n` 结束；git log 仅一条 | 台账 52 与报告两处 36→35 勘误（符号锚无需动） |
| L5 | R4 | `specs/drora-divergence-ledger.md:743-744`（台账 49）、:797（台账 55 join bullet） | frame-contract 域行号随同日后续批次（G20 导出补齐+join 还原注释）漂移未随批勘误：「665 行」现 669 行、:744「本仓 :97」现 :101（净 +4）；台账 55 join 三处为手术前坐标，现 :61/:132/:534；其余符号锚仍准 | `wc -l frame-contract/index.js=669`；`sed -n '97p'` 为 '}'（isOfficialCuaImageRefText 在 :101）；`rg -F 'join(",")'` 命中 :61/:132/:534；:9/:16/:24/:28/:121/:634 锚实测仍命中 | 台账 49 补行号勘误，或按「手术改行号后失效」惯例下批统一校正 |
| L6 | R4 | `specs/drora-divergence-ledger.md:754`（台账 50 保护理由①） | 「dist/mcp/server.js（5,513,576B）」为收口前时点数据：§7 条目 7 的 19:38 重建后实测 5,515,288B；同句字节锚 :18773 vendored 注释与 require("express") 零残留实测仍准（时点性计数未更新，非符号失效） | `ls -l dist/mcp/server.js` → Nov 19 19:38、5,515,288B；`sed -n '18773p'` → `// ../../../../node_modules/express/lib/view.js`；`rg -c 'require\("express"\)'` 零命中 | 台账 50 补注「dist 19:38 重建后 5,515,288B，字节锚仍准」，或仅记录 |

## 5. 门禁真实结果

| 门禁 | 结果 | 数据依据 |
| --- | --- | --- |
| P2 门禁 | **exit 0** | 本轮数据 p2Ok=true；修复项指定 P2 自查命令 `source .zcode/toolchain-env.sh && pnpm --filter @drora/drora-cua typecheck` 在 AUD-1/AUD-2/AUD-3/AUD-4/AUD-6/AUD-7 均实跑 exit 0 |
| P3 门禁 | **exit 0** | 本轮数据 p3Ok=true（P3 面反查抽验 6 项全部 upheld，含 dist 19:38 重建实测） |

对齐报告 §7 末行同批记录的收口门禁（本轮抽验第 7 条与之互证）：`pnpm --filter @drora/drora-cua typecheck && build && test` exit 0；`pnpm -C apps/drora-cli/packages/node-repl-host typecheck && build && test` exit 0。

修复项实跑清单（按 AUD 项）：

- AUD-1：typecheck（×2）exit 0；build + dts-export-parity ✓；test 7 套件 exit 0。
- AUD-2：交叉校验/dist 冒烟/parity 门禁/tsc 6.0.2 复现/typecheck 全部 exit 0（零编辑）。
- AUD-3：typecheck exit 0；dts-export-parity exit 0（零新增改动）。
- AUD-4：typecheck exit 0（跑两次）（零代码改动）。
- AUD-5：tsc 再生成 exit 0 且与工作区 diff 为空；突变测试 exit 1 → 还原（cmp 逐字节）；typecheck exit 0；包 test 7 脚本 exit 0；根 `pnpm lint` exit 0（817 warning 全为存量）。
- AUD-6：全仓 rg 复扫（3 件残留均为登记/历史性质）；python3 yaml.safe_load 通过；typecheck exit 0。
- AUD-7：rg 复查（仅剩豁免件 3 处）；typecheck exit 0；apps/drora-cli 内 contracts+core typecheck turbo Done。

**未跑面（如实）**：根级全仓 pnpm typecheck/lint 在 AUD-1/AUD-6/AUD-7 未跑（AUD-5 跑过根 lint）；node-repl-host typecheck 在 AUD-1 未跑；AUD-7 lint 未跑；desktop E2E 浏览器验收面本轮抽验为静态断言核对、未运行（沿对齐报告 §6 条目 9 声明）。

## 6. 与前两轮报告的关系（审了什么、没审什么）

### 前两轮报告

1. **第一轮**：`docs/cua-alignment-round4-2026-11-18.md`（CUA 对齐第四轮扫描与收口报告）——六面扫描 36 条确认差距（G1–G36，high 3 / medium 16 / low 17）、K1/K2 欠账收口、台账分歧记录与门禁结果。
2. **第二轮**：`docs/cua-full-alignment-2026-11-19.md`（CUA 三插件全量对齐结果）——P1×5 / P2×24 / P3×15 差异清单（§1.2/§1.3）、§3 反查逐项结论（§3.2 P2 identical×23 / no-change×1 / residual×1；§3.3 P3 identical×9 / no-change×2 / residual×1）、§6 遗留 9 条、§7 收口批处置实录。

本轮（第三轮）即「审查的审查」：以第二轮报告为对象做独立反查与收口批复核，并修复确认成立的缺口。

### 本轮审了

1. **第二轮报告 §3.3 P3 结论抽 6 项**（P3-1/3/4/6/7/9）：每项官方锚亲读（dd 切官方 server.js / upstream 切段字节偏移）、本仓位点复核、全仓残留 rg、测试断言核对——全部 upheld。
2. **第二轮报告 §3.2 P2 结论抽 6 项**（P2-1/6/8/11/13/20）——全部 upheld（P2-20 顺带核实 P2-22 的 SDK spec 形态 `^1.27.1`；P2-11 抽验覆盖 waitNote/defaultSleep2 零消费面）。
3. **§7 收口批实录抽验**：第 3 条（四键活文档同步 16 处）、第 4/5 条（六 ToolDef + 六 schema + 辅助 + fileTarget/windowIds + waitNote/defaultSleep2 + observationTools 收敛 + listAppsSchema 复原）、第 7 条（dist 19:38 重建）——全部 upheld。
4. **官方包形态独立复跑**：`git ls-tree --name-only fec9759:packages/zcode-cua/` → 29 文件平铺、无 mcp/ 目录。
5. **收口批自身引入面的四路独立扫描**（R1/R3/R4）：死导出、d.ts 产物完整性（tsc 再生成对照 + parity 门禁盲区实证）、文档/台账键值与锚点漂移 → 7 项 medium 确认并修复（AUD-1～AUD-7）、6 项 low 登记。
6. **对第二轮报告的勘误回写**：AUD-6 对 §7 条目 3 的构成勘误与补收口说明已写入该报告（结果栏改「16 处→AUD-6 后 20 处」）。

### 本轮没审（未覆盖面，如实）

1. **第二轮报告 §3.2 其余 19 项 P2 结论**（P2-2/3/4/5/7/9/10/12/14/15/16/17/18/19/21/22/23/24/25）与 **§3.3 其余 6 项 P3 结论**（P3-2/5/8/10/11/12）未列入本轮抽验清单、零重验。部分间接涉及：P3-8 经 P3-9 抽验顺带互证（WORKER_KIND 同字面 @4870294-4870554）；P3-2 官方偏移经 R4 low 项核对出报告 @4830240 失实（§4 L3）；P2-22 spec 形态经 P2-20 顺带核实；P2-21 未重验，但其 join 还原的台账锚点被 R1 low 项核对出第三串漂移（§4 L1）。
2. **第一轮报告（round4 G1–G36/K1/K2）未做逐项反查**；仅间接涉及（其 R4.3 保留面已被第二轮 §7 第 4 条收敛，本轮抽验坐实该收敛成立）。
3. **P1 面整体无抽验记录**。
4. **P3-1 声明面外的活文档 4 处 `com.drora/request-context` 旧键未同步**（§2.4 第 4 条：docs/mcp-stateless-node-repl.md:165、20-node-repl-call-ledger.md:32、subagent-runtime-scope-boundary.md:4、multi-session-cursor-overlay-spec.md:93）——本轮仅披露、建议后续同步，未施工。
5. **low 6 项不修仅登记**（§4）；**形状级 d.ts 漂移无常驻门禁**（AUD-5 仅落地 declare 级对账，形状级仍以 tsc 再生成 diff 为准）。
6. **按修复项记录的未跑面**：根级全仓 typecheck/lint（AUD-1/AUD-6/AUD-7）、node-repl-host typecheck（AUD-1）、AUD-7 lint、desktop E2E 运行面（§5）。
7. **desktop-pet WIP 等无关本地改动未触碰**（各修复项均声明）。


## 8. 附记（2026-11-19 深夜）：开源源码级对照补验（用户指出后的第二证据源）

用户指出 upstream 开源仓（zai-org/ZCode，fec9759）含 node-repl-host 完整 TS 源码（apps/zcode-cli/packages/node-repl-host/，13 src+10 test）。本轮 P3 的权威证据此前为生产 dist（4.8MB bundle 字节锚），现补源码级 diff 双证：

- **src 14 文件 diff 共 187 行，逐块甄别 100% 落于三类，无行为级缺口**：①合法改名（import 路径 @zcode/→@drora/、常量名 ZCODE_MCP_*→DRORA_MCP_*（值为 P3-4 恢复的官方 zcode/* 串）、注释品牌词/包名提及）；②已登记有意分歧（server.ts `DRORA_PLUGIN_ROOT ?? …`＝P3-11 销案「单侧改读即断链」；socket/refreshMarker 双读 `ZCODE_… ?? DRORA_…`＝台账 17 env 双轨机制）；③历轮修复附带的中文依据注释（cua-broker.ts 管道前缀恢复注、readPrimaryAppIdentity/trace 类型放宽注）。
- **测试面 10=10 齐全**（含 call-ledger/ 子目录三件，此前 §0 统计口径漏子目录致「7」误数）。
- 交叉结论：生产 dist 对照（P3 全量轮+AUD 抽验）与开源源码对照**双证据源一致**。后续 node-repl-host 面对齐以开源源码为首选证据源（较 dist 反推更直接），dist 锚用于字段值/wire 面交叉验证。
