# 杂散收口（stray-closeup）——取证与对照清单（批次 6，2026-11-21）

官方样本：`~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node`
（1,088,928 B，sha256 `a468e3b1…`，3.18.2 发行物）。自建基线：
`build/Release/ax_native_mac_rebuilt.node`（批次 5 后 744,184 B/生成器 11949 行）→
本批后 770,536 B/生成器 12694 行（净增 745 行）。补丁：`batches/stray-closeup.py`
（17 锚块，assert 唯一→替换→写回）；全链演练 `/tmp/stray-closeup-verify/`（fresh
基线→17/17 全中→与开发副本 diff 为零→生成 136 exports→编译 0 错→对照同结果）。

证据标注：[S]=strings/反汇编逐字（含地址）；[E]=双 addon 探针/活体采样实测（本批，
2026-11-21）；[I]=按证据族推断。

---

## 1. 域 ①：activateAppFrameSurface 主体（官方 0x11e24-0x12ae4 全量）

替换 invalid_target 桩为官方全量状态机。流程逐段（全部 [S] 反汇编）：

| 段 | 地址 | 语义 |
| --- | --- | --- |
| 预设 | 0x11e54-0x11f3c | 先建结果对象设 ok=false/reason="invalid_target"，一切失败路径直接返回预设 |
| 参数门 | 0x11f80-0x12074 | argv[0] 必须 object，否则 TypeError（0xaaee9 逐字文案） |
| 七键解析 | 0x12174-0x12230 | $_2cl(0x4207c) int 门：正整数/floor 相等/上限（logicalPid·actualOwnerPid=0x7fffffff，窗号类=uint64 域 2^64-2^32）；$_3cl(0x422a0) string 门：非空且长度≤0x1000（0x423b4 cmp #0x1,lsl#12）；任一失败→预设返回 |
| 枚举门 | 0x12234-0x1226c | surfaceKind ∈ {open_panel, save_panel, attached_dialog}（0xaa467/0xaa47d/0xaa4bd） |
| 诊断回写 | 0x12270-0x122f0 | 5 键：logical_pid/presentation_window_id/actual_owner_pid/actual_window_id/surface_kind |
| 前台记录 | 0x122f4-0x12317 | LiveFrontmostPid()>=1 → foreground_pid_before（<1 不发键） |
| 信任门 | 0x12318-0x1234c | FreshAXIsTrusted()（0x27978=AXIsProcessTrustedWithOptions({prompt:false})）假→reason=not_trusted（0xaabef） |
| 防抢门 | 0x12320-0x12348 | g_preventActivation 字节（0xbbe71，PreventActivation 0xefec 置位）==1→reason=focus_prevented（0xaafbc） |
| 身份门 | 0x12370-0x12384 | LivePidMatchesExpectedBundle（0x31528：pid>=1+bundle 非空+NSRunningApplication 活+caseInsensitiveCompare==Same）双检查（logical/actualOwner），任一假→identity_mismatch（0xaafcc） |
| app 解析 | 0x1238c-0x12468 | AXUIElementCreateApplication(logicalPid) null→identity_mismatch |
| 呈现窗 | 0x12398-0x124a4 | timeout=0x29B92700ns=700ms；CopyRequestedSurfaceById(app,presentationWid,logicalPid,now+700ms) null→presentation_unavailable（0xaafde） |
| 表面快照 | 0x123e0 | CollectRelatedSurfaceSnapshots(el, logicalPid, presentationWid, now+700ms, nullptr) |
| lineage 门 | 0x123f0-0x124b8 | $_0(0x4262c)=any surface 四元组（actual_window_id+presentation_window_id+owner_pid+surface_kind）全等请求 && (surfaceKind!=attached_dialog \|\| $_1(0x42724)=any surface{presentation_window_id 相等且 surface_kind∈open_panel\|save_panel（"open_pan"/"save_pan"+"el" 字面内联 0x42734-0x4275c）})；不满足→lineage_unverified（0xaaff7） |
| 二次核身 | 0x124c0-0x1254c | CopyRequestedSurfaceById 再解析（null→surface_unavailable 0xab00a）→AXUIElementGetPid==actualOwnerPid→_AXUIElementGetWindow==actualWindowId→NSRunningApplication(actualOwnerPid) 活（fail 分別 surface_unavailable/identity_mismatch） |
| 激活 | 0x12688-0x126a4 | AXUIElementCreateApplication(actualOwnerPid)→[app2 activateWithOptions:2] |
| 前台轮询 | 0x126a8-0x126d8 | ≤30×10ms：LiveFrontmostPid()==logicalPid 停；LivePidMatches 失败断→focus_mismatch（0xab033） |
| 焦点动作链 | 0x1275c-0x127c4 | PerformAction(surfaceEl,"AXRaise" 0xb5af8)→SetAttr(AXMain,true)→SetAttr(AXFocused,true)→SetAttr(app2,AXMainWindow,surfaceEl)→SetAttr(app2,AXFocusedWindow,surfaceEl)→activateWithOptions:2 |
| 稳定轮询 | 0x127c8-0x12898 | ≤30×10ms：双 LivePidMatches（失配断定失败）；front==logicalPid 且 owner isActive；CopyFocusedWindowId(app2)（0x2cca0：AXFocusedWindow→_AXUIElementGetWindow 打包 bit32 错误位+低 32 wid）有窗→低 32==actualWindowId 即成；无窗→CopyBoolAttr(surfaceEl,AXFocused,false) 真即成 |
| 结果 | 0x128a4-0x12960 | 成功→foreground_pid_after(>=1)/focused_window_id/ok=true/reason=activated（0xab054）；失败→foreground_pid_after(>=1)/focus_mismatch |

[E] 对照（compare-stray.mjs，垃圾参+身份面；激活路径不演练——安全铁律不抢真焦点）：
noarg/num/str 抛 TypeError 同文案；emptyObj/partial/badKind/zeroPid 全 invalid_target
同形；deadPid(705)/livePidFakeBundle(Finder 650+假 bundle)→identity_mismatch+诊断
5 键（foreground_pid_before 剔除比较，实测双侧均有）+键序逐字同。

**【批次 deadcode-review 复核补记（2026-11-21）——官方函数尾 0x12964-0x12ae4 终判】**
上表流程止于 0x12960（`b 0x12578` 返回），与「官方 0x11e24-0x12ae4 全量」之间的
尾段终判：0x12964（objc_release x26 + `mov w24,#1` → `b 0x128a8`）=**活块**——
稳定轮询确认成功的唯一汇入点（前驱 0x12874 `b` / 0x12880 `b.eq`：CopyFocused-
WindowId 低 32==actualWindowId，或 AXFocused 回退真），已等价复刻为 activatedOk=
true 分支；0x12974-0x12ae4 = **C++ EH landing pads + 析构清理链**（分支岛/
Napi::Error·TypeError 析构/_Unwind_Resume/std::string·vector operator delete）
——函数内无任何正常控制流分支源（唯一前驱为 EH pads 间互跳 b 岛，仅经 unwinder
按 LSDA 进入），正常执行不可达，属编译器生成异常面；重建以 RAII（std::string/
vector 析构+CFRelease 显式管理）等价覆盖其清理语义，维持不逐块复刻。前驱枚举与
控制流证据见 batches/deadcode-review.md §4.2。

## 2. 域 ②：window-capture-sample 队列标签接线

[S] 官方一次性截窗管线 CaptureWindowImageViaSC（0x3e5a4 主体 + block_invoke_2
0x3f634-0x3fce8）：
- macOS>=14.0 门（0x3e5f0 __isPlatformVersionAtLeast(1,14,0,0)）；WindowCaptureWaitState
  堆构造（0x3e688，0xd8B）；SCShareableContent 异步枚举（global queue 0x19）。
- block_invoke_2：windows 枚举 windowID 命中；身份门（字节置位时 owningApplication
  pid+bundle caseInsensitiveCompare+LivePidMatches 复核 0x3f7a4）；未命中→
  CompleteWindowCapture(null, CGRectNull)（0x3f7fc）。
- SCContentFilter initWithDesktopIndependentWindow:（0x3f8c0）→SCStreamConfiguration
  setIgnoreShadowsSingleWindow:1（0x3f8e8）→contentRect aspect-fit ≤1920 min1
  （0x3f970-0x3f9b4）→setWidth/Height→setPixelFormat:'ARGB'（0x42475241）→
  setQueueDepth:1。
- **ZCodeOneShotStreamOutput**（本仓 DroraOneShotStreamOutput，批次 4 死代码）alloc
  init→[SCStream alloc] initWithFilter:configuration:delegate:（delegate=OneShot 实例
  0x3fa14）→setFrameHandler:/setErrorHandler:（栈块 weak 捕获）→
  **dispatch_queue_create("dev.zcode.cua-helper.window-capture-sample"（0xaacb9 逐字,
  0x3fb14-0x3fb20）, 0)**→addStreamOutput:type:0:sampleHandlerQueue:error:（0x3fb44）→
  startCaptureWithCompletionHandler:（0x3fc38）。

实现：`DroraCaptureWindowImageViaSC`（SC stub 动态类同型调用+信号量 one-shot 首帧+
stopCapture）；队列标签接进该管线（批次 helper-identity-signing.md 限制 4 的登记项
本批闭合——死代码 DroraOneShotStreamOutput 获得实例化路径）。stub 补
setIgnoreShadowsSingleWindow:/setPixelFormat:（DroraSCStubSCStreamConfiguration）。

> **【批次 6 整合裁定（2026-11-21）】** 本域 §2 的 S6 独立实现块（锚 #16）在整合
> 序（pip-methods-final 先合）下与本批冲突：pip-methods-final §④ 已在生成器同名
> 函数 `DroraCaptureWindowImageViaSC`（0x3e5a4 全量证据链：macOS 14 门+WaitState
> 魔数+首写者胜+CoreMedia/CoreVideo dlsym 桥+同队列标签 0xaacb9）落地且更全，
> 故 S6 块**弃用不并入**（防同函数双定义）；锚 #15 相应收敛为仅补 stub 实现（声明
> 已由 pip 批先落，重复声明=编译错）。域效果（OneShot 活化+队列标签接线）由
> pip-methods-final §④ 承担，本域不损失验收面。
真截窗不演练（安全铁律）；导出面 captureWindowImage 保持 [E] 恒 null 面（官方
CaptureWindowImage 0x149a4 的 NAPI 参数序未逐参取证，不编造接线）——登记限制 3。
> 【勘误于批次 7·micro-stray】本段「参数序未取证、不编造接线」已过时：后续批已按
> [E] 0x14e04 逐参取证并落地接线（现行生成器 Mac_captureWindowImage =
> dlsym CGWindowListCreateImage 主路径 + DroraCaptureWindowImageViaSC(windowId,
> 5.0, 0, "", &rect) 回落），探针恒 null 面=本进程无屏幕录制 TCC 的回落形态，
> 非未接线。限制 3 同步勘误（见 §7）。

## 3. 域 ③⑤：last_ax_operation 诊断状态机 + operation/phase 序列化面

### 3.1 数据结构 [S]

- `AxCaptureDiagnosticState`（BeginCaptureDiagnostic 0x3bf58 反汇编，0x20=32B，
  __shared_ptr_emplace）：+0x00 int32 pid / +0x04 int32 window_id / +0x08 int64
  started / +0x10 int64 deadline / +0x18 uint8 phase / +0x19 uint8 lastOperation /
  +0x1c int32 nodesVisited。
- 全局表：mutex(0xbbc40) + unordered_map<uint64,shared_ptr>（key=windowId\|pid<<32，
  0x3bfd0/0x3c05c orr 组键）；已存在键=替换（0x3c430 释放旧值）。
- TLV：g_active_capture_diagnostic（描述符 0xbbe38）；生命周期：Begin 于
  CaptureAppAsync 0xba98（worker 入队前）；End 于 worker 完成 0x3ca28/分配失败
  0xbc18（EndCaptureDiagnostic 0x3c668=erase）。

### 3.2 名表 [S]（逐字解自 0xb4bd8/0xb4b58 指针表）

- AxCaptureOperationName（0x3cf40：cmp #0x1f 表查，>31→"unknown" 0xaa789）32 项：
  0 none / 1 capture_mutex_wait / 2 trust_probe / 3 process_identity /
  4 create_application / 5 cg_window_scan / 6 set_attribute:AXManualAccessibility /
  7 set_attribute:AXEnhancedUserInterface / 8 copy_attribute:AXRole /
  9 copy_attribute:AXSubrole / 10 AXTitle / 11 AXDescription / 12 AXTitleUIElement /
  13 AXHelp / 14 AXIdentifier / 15 AXValue / 16 AXPosition / 17 AXSize / 18 AXEnabled /
  19 AXFocused / 20 AXMain / 21 AXChildren / 22 AXFocusedWindow / 23 AXMainWindow /
  24 AXWindows / 25 AXParent / 26 AXMenuBar / 27 copy_action_names /
  28 copy_multiple_attribute_values / 29 is_attribute_settable:AXValue /
  30 get_window_id / 31 app_snapshot。
- AxCapturePhaseName（0x3cf1c：cmp #0xf 表查，>15→"unknown"）16 项：admitted /
  worker_started / capture_lock / accessibility_check / identity_check /
  application_create / cg_window_scan / accessibility_warm / window_resolve /
  window_stabilize / window_metadata / tree_traversal / menu_traversal /
  final_identity_check / app_snapshot / native_complete。
- **tag=28**（copy_multiple_attribute_values）= CollectElementSnapshot 批读入口写码
  （0x34b50 mov w9,#0x1c），同点 nodes_visited 原子 ldsetal or-1（0x34b44）。

### 3.3 全部官方写点接线表（TLV 扫描全量 22 组 [S]）

| 写点 | 官方地址 | phase/op | 重建接线位 |
| --- | --- | --- | --- |
| Warm 入口×2 | 0x2bfc8/0x2c01c 前 | op 6/7 | WarmAccessibilityTree 两 SetAttribute 前 |
| AXValue 单读 | 0x2d5ec/0x3d2a8 | op 15 | BuildTreeNode 回退 value 段 |
| CopyPoint/CopySize | 0x2d768/0x2d834 | op 16/17 | bounds 段（批读槽位等价） |
| AXMain | 0x2ddf4 | op 20 | BuildCaptureApp mainFlag 段 |
| 快照入口 | 0x2e6cc-0x2e6f0 | phase 2+op 1 | BuildCaptureApp deadline 闸后 |
| trust probe | 0x2e7f4/0x2e7fc | phase 3+op 2 | 同上（互斥段后） |
| process_identity | 0x2e870/0x2e878 | phase 4+op 3 | NSRunningApplication 解析后 |
| create_application | 0x2e90c/0x2e914 | phase 5+op 4 | AXUIElementCreateApplication 前 |
| cg_window_scan | 0x2e984 | op 5 | CgBestLayer0WindowForPid 前 |
| accessibility_warm | 0x2ea68 | phase 7 | WarmAccessibilityTree 调用前 |
| focused 种子×2 | 0x31cd0/0x320c4 | op 22 | AxCopyRequestedSurfaceById seedAttr（0x17/0x18 同族） |
| menu_traversal | 0x324ac-0x324c8 | phase 0xc | BuildCaptureApp menubar 段入口 |
| get_window_id | 0x336ac | op 30 | AxCopyPipPresentationWindowId 父链 |
| 批读入口 | 0x34b2c-0x34b54 | op 28+nodes++ | BuildTreeNode 批读调用前 |
| AXWindows | 0x3797c | op 24 | AxCopyWindowById |
| AXRole | 0x37c74 | op 8 | IsPipSurfaceContainer |
| copy_action_names | 0x393f8 | op 27 | （actions 面——树层恒空未接线，限制 6） |
| worker_started | 0x3cb4c-0x3cb6c | phase 1 | Mac_captureAppAsync TLV 挂载后 |
| final_identity | 0x2f61c/0x2f624 | phase 0xd+op 3 | BuildCaptureApp 尾部释放前 |

### 3.4 captureAppDiagnostic（0xbdd8 全量 [S]+[E]）

参数门：argv[0] 必须 number（有限/>0/≤2147483647.9375 位型/floor 相等→int32 pid）；
第二参可选（undefined/null→0；否则必须 number+≤18446744069414584320.0 位型/floor→
uint32 windowId）；key 查表 miss→null；命中 7 键（0xc254-0xc3ec）：pid /
window_id（int32，0→null 键值 0x2c2b4）/ phase（名）/ last_ax_operation（名，
**0xc33c-0xc35c**）/ nodes_visited / elapsed_ms（(now-started)ns÷1e6 负截 0——官方
smulh magic 0x431bde82d7b634db+bic）/ deadline_exceeded（now>=deadline）。

[E] 活体（官方，captureAppAsync(650) 运行中采样）：
- 7 键实测 `{"pid":650,"window_id":null,"phase":"admitted","last_ax_operation":
  "none","nodes_visited":0,"elapsed_ms":0,"deadline_exceeded":false}`——键序与
  window_id null 形态与本重建序列化逐字同构。
- phase/op 推进序列（pid 1204 大树采样）admitted→accessibility_check|trust_probe→
  identity_check|process_identity→application_create|create_application→
  cg_window_scan——与重建接线序逐项一致。
- promise resolve 后查询→null（End 移除）——重建同步 resolve 后同形（一致面）。

## 4. 域 ④：逐属性 deadline 闸 22 处（CollectElementSnapshot [S]）

官方 CollectElementSnapshot（0x34978-0x35f00）逐属性消费段前置 now()<deadline 闸
（22 处，跳过形态=字段省略/默认值）：入口 0x349dc（整节点放弃）/ role 0x34bc0 /
subrole 0x34cac / title 主步 0x34e30 / desc 0x350ac / titleUI 链 0x352a0 / help
0x35418 / ident 0x3553c / value 0x3564c / position 0x5780 / size 0x5808 / enabled
0x59b0 / focused 0x5a3c / selected 0x5ac8 / children 0x5b50 / settable 0x5d40。
（另 BuildElement 0x3db64 AXValue 闸 1 处=readElement 路径；WarmAccessibilityTree
0x2bfb8/0x2c008 2 处=既有。）重建在 BuildTreeNode 各字段段前逐位设闸（segXxxOk
布尔+跳过形态：标量默认值/字段省略/零界 bounds），替换原「入口/循环/递归三处
结构性闸」近似；OKButton 段闸（0x34fa4）未接线（官方 OKButton 消费面本重建未
实现，dialog-surfaces.md 限制 4 联动）。

## 5. 域 ⑥：LimitSnapshotText 巨文本账本（0x322a0 全函数 [S]）

- 语义：budget 非空→allow=min(*budget,limit)（csel lo 0x322bc）→cur≤allow 原长；
  否则截断位回退 UTF-8 续字节（检查 s[want]（0x3231c ldrb [x9,x8]），续字节则
  want-- 循环至非续字节或 0）→resize(want)→**\*budget -= 新 size**（0x323ac-0x323b4，
  可下穿 0 无钳制）。无 budget→纯 limit 截断（0x32348 同款回退）。
- 账本：快照级 0x400000（4,194,304B，CollectCaptureAppSnapshot 0x2ebb0
  mov w8,#0x400000→sp+0xb0，贯穿传 CollectElementSnapshot 末参）。
- 逐字段 limit：role/subrole/title/desc/ident/help/titleUI 链文本=0x4000（16384，
  0x34ca0/0x34d64/0x34f08/0x35164/0x35508/0x3562c/0x353d8）；AXValue=**0x40000**
  （262144，0x35720）；app/窗口 title 3 处 0x4000（0x2ebe8 cg-only/0x2ec78/0x2ecac）。
- iTerm2 AXTextArea 巨文本 50165B：50165<0x40000 且账本充足→官方输出**全文**（批次
  5 [E]；本批前重建无截断同全文，本批补齐官方截断机制后正常窗文本（远小于阈值）
  行为不变——[E] 回归 43 SAME）；>0x40000/账本燃尽场景按官方逐位回退。

## 6. 双 addon 行为对照（[E]，2026-11-21 本批演练）

命令链：`python3 batches/stray-closeup.py`（17/17 全中）→`python3
generate-mac-rebuilt.py`（136 exports/136 implemented）→`node-gyp configure &&
cd build && make ax_native_mac_rebuilt`（770,536B，0 error）→`node
compare-stray.mjs <rebuilt> 650 1204`（垃圾参全家+真读 Finder 650+ZCode renderer
1204 大树）。结果 **SAME=43 / DIFF=1**：

- DIFF 唯一项 `captureApp.Finder.window.bounds`：off=[0,0,1512,982] vs reb=
  [0,0,1512,33]——**既有差异非本批回归**（本批改动前基线二进制 744KB 同输出
  [0,0,1512,33]；本机 Finder 当前形态 root=AX menubar 上下文，官方取桌面窗界）。
  同 pid elsLen=10/wid=21/键序/布尔键全 SAME。
- aafs 全家（9 形态×2 键序）、captureAppDiagnostic 参数门（14 形态）、
  captureAppAsync 垃圾参（3）、Finder 窗段键序+标量、bigText>4000 探测（双侧无）
  全 SAME。

## 7. 限制与未验证项（limitations）

1. **activateAppFrameSurface 激活路径未演练**（安全铁律：不真实抢焦点/AXRaise 真
   窗）：[E] 覆盖至 identity_mismatch（死 pid 705/活 pid+假 bundle）；surface_
   unavailable/lineage_unverified/activated/focus_mismatch 分支按 [S] 反汇编形态
   实现（0x124c0-0x12960），待授权对话框样本后回归。
2. **诊断查询窗口差异**：官方 captureAppAsync 异步 worker 存活期可查非 null；
   本重建同步 resolve（批次既有 [I] 分工），窗口=0——promise resolve 后双侧均
   null（一致面）。7 键形态/phase·op 推进序与官方活体逐项同构（§3.4）。
3. **captureWindowImage 导出面未接 ViaSC**：官方 CaptureWindowImage 0x149a4 的
   NAPI 参数序未逐参取证（0x14b20-0x14e04 多段 typeof 解析未解完），保持 [E]
   恒 null 面；ViaSC 管线+队列标签已实现并活化 DroraOneShotStreamOutput（§2），
   导出接线待参数序取证批次。
   【勘误于批次 7·micro-stray】本条批时状态已失效：参数序已由后续批取证
   （0x14e04 调用参数逐个——windowId/timeout=5.0/pid=0/bundle=""/rect 出参），
   现行生成器 Mac_captureWindowImage 已接 CGWindowListCreateImage dlsym 主路径
   + ViaSC 回落；探针恒 null =无 TCC 授权回落形态（非未接线）。
4. **真截窗不演练**（安全铁律：不截真实屏幕）：ViaSC 按 [S] 字节形态对齐，
   [E] 面=未授权/类缺失回落。
5. **bounds 既有差异**（§6）：非本批引入（基线同形），根因=本机 Finder 无窗形态
   下 root 解析分歧，属 dialog-surfaces/capture_details 域既有登记项。
6. **copy_action_names（op 27）写点未接线**：树层 actions 恒空（readElement 路径
   官方 BuildElement 0x393f8 同码位属元素域），待 actions 面批次。
7. **巨文本 >0x40000 真样本未取得**：iTerm2 未运行（不真实启动应用）；
   ZCode/Finder 当前无 >4000B 文本字段（bigText 探测双侧无）。截断逻辑按官方
   逐位复刻（含 UTF-8 回退+账本递减），正常窗文本 [E] 回归无差。
8. **官方中后段 phase 序未采样到**（window_resolve~native_complete）：本机 app
   worker 过快，采样仅至 cg_window_scan；写点按官方地址逐位接线（§3.3 表）。

## 8. 演练可复现命令序列

```bash
mkdir /tmp/stray-closeup-verify && cd <repo>/packages/zcode-cua-helper/native/reverse
cp -R generate-mac-rebuilt.py binding.gyp data src batches /tmp/stray-closeup-verify/
cp batches/stray-closeup.py <本批新文件所在>/ /tmp/stray-closeup-verify/batches/
cd /tmp/stray-closeup-verify
python3 batches/stray-closeup.py generate-mac-rebuilt.py   # 17/17 全中
python3 generate-mac-rebuilt.py                            # 136 exports
# binding.gyp include 本地化（"../../../../node_modules/node-addon-api"→
# "node_modules/node-addon-api"）+ cp -R <repo>/node_modules/node-addon-api . 后：
node-gyp configure && cd build && make ax_native_mac_rebuilt
node ../compare-stray.mjs ../build/Release/ax_native_mac_rebuilt.node 650 1204
```
