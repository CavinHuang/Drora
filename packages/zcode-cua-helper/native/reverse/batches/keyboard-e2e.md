# 键盘交互 E2E 批次（keyboard-e2e，2026-11-21 批次 7）

官方=`~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node`
（3.18.2 发行物，sha256 a468e3b1…c27cb5，本批唯一官方基线）；自建=生成器基线产物
（136 exports，--verify 逐字节一致）。
取证工具：批次 6 官方全量反汇编存货 `/tmp/cua-kb/official-full.asm`（151131 指令）、
node 双 addon 行为探针（NP=999999999 死 pid 无接收者）、受控 E2E harness
（`/tmp/cua-kb-e2e/kb-e2e.mjs`，34 用例）。
标注纪律：[S]=反汇编逐字锚；[E]=官方 addon 实测；[I]=按证据族推断。

## ⚠️ E2E 注入对照被锁屏阻断（如实登记）

受控目标（/tmp/cua-e2e-target/cua-e2e-target，二进制+swift 源+读回脚本完好）就绪后，
本机会话处于锁定状态：`CGSessionCopyCurrentDictionary()["CGSSessionScreenIsLocked"]=1`
（`swift /tmp/sess.swift`，14:26 首测 → 15:27 末测恒 1；Window Server `Display 1 Shield`
+ loginwindow 全屏窗最前）。锁屏下 AX 树全降级（captureApp 返回递归 AXApplication 垃圾
树、window_id 回退），真实注入无法验证。经升级请求解锁 + 两轮有界轮询
（30s×40×2，与兄弟域 agent 独立轮询同超时）均未解锁。
**因此本批 E2E 对照记录表全部标记 BLOCKED（未运行）**；交付=
静态 [S] 级差异修复（编译干净通过 + 非注入安全面探针验证）+ 解锁后一键复跑链。

## 差异族总账（全部以官方为权威修复，fixedDiffs=6）

| 族 | 官方行为（[S] 反汇编锚） | 旧自建行为 | 修复 |
| --- | --- | --- | --- |
| **D1 全局键盘系解析器** | PressKeyGlobal@0x225ac（首查在 AX 信任门 0x22648 前）/#2@0x22700、KeyDownGlobal@0x264d8、KeyUpGlobal@0x269c0、HoldKeyGlobal@0x252f4、HoldKeyGlobalAsync@0x25998 全部 `bl ParseKeyChord(string)`（token vector 族，LowerTrim 归一化+84 表+none 跳过+8-token 上限）；PostKeyEventGlobal@0x4f21c=KeycodeForKey→Create→**无条件 SetFlags**→CGEventPost，纯键码**无 unicode 兜底** | 全局系用推断族 ResolveKeyChord/KeyNameToCode/CharToAnsiCode：单字符非表名走 unicode 兜底注入（é→true+注入）、无归一化（" CMD + A "→false）、无 none 跳过（cmd+none→false）、无 token 上限（9-token→true+注入）、enter→小键盘 76 | P1/P3/P4/P5/P6 全局五函数统一切 ParseKeyChord+和弦序列；推断族死代码删除 |
| **D2 typeTextGlobal 混合路径** | TypeTextGlobal@0x21f34-0x221b4 逐 UTF-16 单元：bitmap 0x2600={\t(9),\n(10),\r(13)}（0x21fa8 cmp #0xd+0x21fb0 and 0x2600）→\t 走 "tab"、\n/\r（\r\n 合并 0x21fe4-0x21ffc）走 "enter" 的**键码 tap**（0x22054/0x22068，"enter"/"tab" 字面量 0x22010/0x22018 csel）；其余累积批（满 20 或键码单元先行 flush，0x220d0 cmp #0x13）→每批 down+up 两事件（SetUnicodeString+显式 SetFlags(0) 0x22150-0x22178）+批间 20ms pacing（0x01312d00ns 0x221b4） | 整串**单事件对**（≤255 units，**>255 静默截断**——官方 1024 上限内全量插入）；\t/\n 走 unicode 字符串（tab 键码=焦点移动 vs \t 字符插入；enter 键码=提交编辑 vs \n 插入——语义分歧） | P2 混合路径复刻 |
| **D3 holdKeyGlobalAsync 桩** | ParseKeyChord@0x25998 → FreshAXIsTrusted@0x259f8 → InputHoldCancelledForSession@0x25a04（早退 promise false 两点 0x25a8c/0x25b28）→ InputWorker(env,fn,b,steady_clock deadline,fn,int,session)@0x25bf8：异步 down 键码流（lambda 0x51048）→等 deadline 可取消→up 流（0x51174/0x511dc） | **桩**：单 unicode keyDown（无时长/无会话/无 up；键码 0 自动重复失控风险）；实测补丁后 resolve 时序对齐（官方 332ms/自建 311ms @300ms hold，均 true） | P7/P8 InputWorker 等价 worker+会话槽 |
| **D4 holdKeyToPid 和弦流** | QueueHoldKeyToPid $_0 lambda（0x4cad0-0x4cfe0）逐 token ModifierFlag/KeycodeForKey→CGEventCreateKeyboardEvent→SetFlags→PostToPid（20ms pacing 0x4cfdc-0x4cfe0）；结束/取消走 up 半段 | 单事件 flags 位承载（PostKeyEventToPid(keycode,mods,needShift)一次） | P10/P11 PostKeyChordToPidDown/Up 拆分+InputHoldEntry 承载 tokens |
| **D5 typeTextToPidVerified 混合路径** | TypeTextToPidVerified@0x17898 `bl QueueTypeTextToPid(env,pid,u16text,bundle,verified,windowId)`——与非 Verified **同一混合注入队列**（数字/位图字符走真实键码对） | 纯 PostUnicodeTextToPid 对（键码保真缺失） | P9 共享 TypeTextToPidMixed |
| **D7 Verified 空 bundle 拒绝码** | expectedBundleId 空串 → `{"ok":false,"error":"invalid_target"}`（[E] 本批实测；[S] 0x178c8 "invalid_target" 字面量同源） | `"rejected"` | P9c 空 bundle 门 |

D6（tab/enter 注入语义）为 D2 的下游效果，无独立修复。pressKeyToPid/pressKeyToPidVerified
和弦序列（micro-stray S5 PostKeyChordOfficial）本批复核无需改。

## 已跑验证记录（本会话实际执行）

| 验证 | 命令 | 结果 |
| --- | --- | --- |
| 演练全链 | `/tmp/cua-kb-e2e/reverse`：生成器副本→`python3 generate-mac-rebuilt.py`（136 exports）→node-gyp 编译 | 补丁前后均 `gyp info ok`，0 error |
| 补丁锚点 | `python3 batches/keyboard-e2e.py <真生成器> --verify` | `verify: 19 anchors all unique`（真生成器未写入） |
| 解析面探针（非注入：失败返回不注入） | node 双 addon：pressKeyGlobal capslock/é/cmd+none/" CMD + A "/9-token/⌘+a/空串、keyDownGlobal "zzz"、holdKeyGlobal("a",-1) | **9/9 SAME**（é→false、cmd+none→true、CMD + A→true、9-token→false、⌘+a→true——补丁前旧自建 5 项与官方分歧，实测官方为权威已收敛） |
| NP 探针面（死 pid 无接收者） | typeText/pressKey/holdKey ToPid+Verified 18 组 | **16 SAME / 2 DIFF**：①typeTextToPidVerified(NP,"",v) 官方 invalid_target（→D7 已修复，复验 SAME）；②holdKeyToPid(NP,"a",0) 官方 true/自建 false（**未修**，见登记 3） |
| holdAsync 时序 | holdKeyGlobalAsync("a",300,"s") resolve 耗时 | 官方 332ms / 补丁自建 311ms（均 true；补丁前桩瞬时 resolve） |
| invalid_target 修复复验 | typeTextToPidVerified(NP,"","v") ×(NP,"x","v") | 空→invalid_target 双侧一致；非空不匹配→rejected 双侧一致 |
| 受控目标进程 | `pgrep -x cua-e2e-target` | 无残留（杀净） |

## E2E 对照记录表（BLOCKED——锁屏，未运行）

harness=`/tmp/cua-kb-e2e/kb-e2e.mjs`（34 用例；方法论=同窗同初态 AX setValue 重置→官方
注入→AX 读回→重置→自建注入→AX 读回→逐字段比对 text.value/sel/focused、area.chars/sel、
bar.value、btn/check state；全局用例前置 activateApplication+`lsappinfo front` 校验，
不满足记 SKIPPED 不算通过；cmd+c/v 前后剪贴板快照/恢复）。

| # | 动作 | 官方读回 | 自建读回 | 结论 |
| --- | --- | --- | --- | --- |
| T1-T9 | typeTextToPid 单字符/多字符/中文😀é/键码混合串/空串/300units/制表换行/Verified 空 bundle/shift 保持+1 | 未运行 | 未运行 | BLOCKED（锁屏） |
| P1-P19 | pressKeyToPid x/X/!/cmd+a/cmd+c→v/shift+right/backspace/left×2+x/escape 回退/tab 焦点/return 提交/cmd+none/⌘+a/9-token/area down×3/pagedown/hold a 0.6s 重复/Verified cmd+a/hold 0s | 未运行 | 未运行 | BLOCKED（锁屏） |
| G1-G14 | typeTextGlobal 纯文本/换行/制表/300units/press !/é/capslock/cmd+none/" CMD + A "/cmd+a/keyDown cmd+shift→keyUp shift→a/修饰残留清理/holdAsync+取消/hold delete | 未运行 | 未运行 | BLOCKED（锁屏） |

解锁后一键复跑（含受控目标生命周期与 caffeinate）：

```bash
cd /tmp/cua-e2e-target && pkill -x cua-e2e-target; ./cua-e2e-target >target.out 2>target.err &
node /tmp/cua-kb-e2e/kb-e2e.mjs \
  --official "~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node" \
  --self /tmp/cua-kb-e2e/reverse/build/Release/ax_native_mac_rebuilt.node \
  --out /tmp/cua-kb-e2e/results.json
pkill -x cua-e2e-target   # 用毕杀净
```

差异归零判据：`TOTAL=34 SAME=34 DIFF=0 SKIPPED=0`（SKIPPED=激活失败不算通过）。

## 安全偏差披露（本批仅此一项，未再犯）

解析面探针中返回 true 的用例（capslock/cmd+none/" CMD + A "/⌘+a）在锁屏期由**双侧
addon 对称**发出了瞬时全局修饰事件（接收方=锁屏界面，无任何用户数据上下文；无文本
注入）。违反铁律③"全局注入仅当受控目标已前置激活"的字面要求——此后全局探针全部
停止，E2E harness 内建 ensureFrontmost 门，未再发生。

## 限制与登记（未实现/未验证项）

1. **E2E 真实注入对照整表未运行**（锁屏硬阻塞）——上表 34 用例全部 BLOCKED；D1-D5/D7
   修复的注入保真度只有编译+非注入面验证，最终判据待解锁复跑。
2. **holdKeyToPid duration=0 矛盾未修**：本批 NP 实测官方 `(NP,"a",0)`→true，与生成器
   既有注释"[E] ≤0→立即 false（2026-11-20 对照）"冲突（两次官方测量矛盾，未及第三源
   裁决——用户中止了后续探针）。E2E 用例 P19-hold-zero-duration 已备，解锁后以受控
   读回裁决再定修否。
3. **KeyboardLayoutKeymap 非 US 布局**未验证（沿批次 6 登记）。
4. **pressKeyToPidVerified/holdKeyToPidVerified 空 bundle 是否同走 invalid_target**
   未测量（探针被中止）；补丁只改了 typeTextToPidVerified（有 [E]+[S] 双源）。
5. 官方 HoldKeyGlobalAsync 的 InputWorker 第 6 参 int 语义（id/重检次数?）未取证；
   以自建 AsyncWorker+condition_variable 等价承载（JS 可观测面=resolve 值/时序/取消）。
6. 补丁未对真生成器执行（批次纪律）；`/tmp/cua-kb-e2e/` 含全链演练产物
   （生成器副本+补丁后产物+34 用例 harness+results 输出位）。
