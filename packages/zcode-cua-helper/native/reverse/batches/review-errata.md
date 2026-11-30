# review-errata 复核文档勘误清单（批次 6，2026-11-21）

域：批次 5 复核发现的文档级问题逐一勘误。**只改 `batches/*.md`（9 份）**，不改生成器与
任何 `.py/.mm/.node`（`review-errata.py` 为本域补丁脚本，不触碰真生成器）。每处勘误在
目标 md 内附「勘误于批次 6」标记；正确证据（otool 输出片段/shasum/nm）汇总于本清单。

- 补丁脚本：`batches/review-errata.py`（23 锚，assert 锚→替换/插入→写回，失败非零退出
  打印锚名；前置门=官方二进制 sha256 必须等于 3.18.2 发行物）
- 演练：`/tmp/cua-review-errata-docdrill/` 独占副本（10 份目标 md 拷贝→打补丁→diff 复核）

## 0. 基准复核（本 ask 实跑命令+输出）

```
$ shasum -a 256 "~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node"
a468e3b12c9ef60c7e7452ff75253d9d80a513c4ad2c3396f0ef941b5c27cb5d  …（1088928B）
$ plutil -p "…/ZCode Computer Use.app/Contents/Info.plist" | grep -i version
  "CFBundleIdentifier" => "dev.zcode.cua-helper"
  "CFBundleShortVersionString" => "3.18.2"
```

旧引 `b169b8dc…ceaea` / `3.17.2` / `0.6.5`（发行轴）全部勘误为 `a468e3b1…27cb5d` / `3.18.2`
（批次 5 复核已证伪旧 sha；版本 0.6.5 为插件轴误标，发行物版本实为 3.18.2）。

## 1. 勘误：IsCuaHelperGhostOverlay 有调用方（bl 0x77888）

helper-identity-signing.md 原记「官方二进制内无任何调用方（bl/b/adrp 引用与数据段 8 字节
指针扫描全零，命中仅符号表记录）」——为旧取证法漏直址 bl（批次 5 教训同源：adrp 扫描漏
直址 bl 调用）。正确证据（本 ask 实跑 `otool -tV` 全量反汇编后 grep 符号名）：

```
$ otool -tV "<official>" > /tmp/official_tv.txt
$ grep -n "^0000000000077888" /tmp/official_tv.txt
121954:0000000000077888	bl	__ZN12_GLOBAL__N_123IsCuaHelperGhostOverlayEiiib
```

调用方函数（bl 所在函数头，官方符号）：

```
__ZN12_GLOBAL__N_129CopyInteractiveWindowsAtPointE7CGPointj:   ; 0x77780 起
0000000000077780	sub	sp, sp, #0x1b0
…
00000000000777c4	bl	0x94188 ; symbol stub for: _CGWindowListCopyWindowInfo   ; (0x11, 0)
…
0000000000077880	ldur	w0, [x29, #-0x90]     ; ownerPid（kCGWindowOwnerPID 槽）
0000000000077884	mov	x3, x23               ; fullyOnDisplay 形参
0000000000077888	bl	__ZN12_GLOBAL__N_123IsCuaHelperGhostOverlayEiiib
000000000007788c	ldur	w22, [x29, #-0x8c]
0000000000077890	cbz	w0, 0x77c28           ; 非 ghost overlay → 跳过特例分支
```

（注：上块 `;` 尾注中 ownerPid/fullyOnDisplay/特例分支语义为推断标注 [I]，非 otool 原文；
`bl`/`sub`/`cbz` 指令行本身为 otool 原样。）

全二进制该符号名 bl 直调仅此一处；消费方=窗口枚举（CopyInteractiveWindowsAtPoint，
CGWindowListCopyWindowInfo(0x11,0) 线性扫描族）。勘误落点：§1.1 表行、§1.2 bullet 头、
§五.1 限制项（helper-identity-signing.md）。

## 2. 勘误：路径 B 摘除与其「不可达死码」判定前提与反汇编矛盾

事实链（本 ask 实跑）：

1. 批次 5 整合修订（2026-11-20）已从 `batches/helper-identity-signing.py` **移除 P7**（现行
   PATCHES=8：P0/P1/P2a/P2b/P3/P4/P5/P6，`grep -n '^        "P'` 实数），理由记录于该 .py
   尾注：「dialog-surfaces（合入序在后）已按同一官方符号 0x8fd78 落地带消费方接线的定义
   （CopyInteractiveWindowsAtPoint 0x77888 调用点），并复核修正两处读法——①路径 B dev
   证书串校验为不可达死码（0x8ffd4-0x8ffd8 与既有 b.ne 矛盾，不复刻）」。
2. 现行生成器对应注释（generate-mac-rebuilt.py ~1852-1855）同判「不可达死码，不复刻 [I]」。
3. **批次 6 raw-byte 复核：该判据不完整**。`0x8ffd4-0x8ffd8` 的 `b.eq 0x90114` 确为死边
   （pid==self 已被早期 `0x8fe30 b.ne 0x8fe8c` 排除，本函数内所有到达 0x8ffd0 的路径都
   已通过 bundle 匹配+pid≠self），但 0x90114 块（路径 B）还有第二个入口且是**活边**：

```
$ otool -tV（IsCuaHelperGhostOverlay 0x8fd78 函数体切片，关键边）：
000000000008fe28	bl	0x94710 ; symbol stub for: _getpid        ; 早期自身检查
000000000008fe2c	cmp	w0, w22
000000000008fe30	b.ne	0x8fe8c      ; pid≠self → 缓存检查；相等 → 0x8fe34 返 false
…
000000000008ffd0	bl	0x94710 ; symbol stub for: _getpid        ; miss 段二查
000000000008ffd4	cmp	w0, w22
000000000008ffd8	b.eq	0x90114      ; 死边（前提 pid==self 已被 0x8fe30 排除）
…
00000000000900bc	cmp	w0, #0x0                        ; 路径 A：SecCodeCheckValidity 结果
00000000000900c0	cset	w25, eq                         ; w25=1 成功 / 0 失败
…
0000000000090108	tbz	w25, #0x0, 0x90114   ; 活边：A 失败 → 路径 B 块
000000000009010c	mov	w25, #0x1                       ; A 成功 → true，跳过路径 B
0000000000090110	b	0x90220
0000000000090114	str	w22, [sp, #0x28]                 ; 路径 B 块入口
0000000000090118	bl	0x94710 ; symbol stub for: _getpid
000000000009011c	cmp	w0, w22
0000000000090120	b.eq	0x90200                         ; 死边（同上）
…（CFNumberCreate(pid)→{kSecGuestAttributePid} 字典→SecCodeCopyGuestWithAttributes）
00000000000901b4	adrp	x0, 38 ; 0xb6000
00000000000901b8	add	x0, x0, #0x1d8                   ; cfstring 0xb61d8
00000000000901c4	bl	0x942cc ; symbol stub for: _SecRequirementCreateWithString
00000000000901e0	bl	0x94290 ; symbol stub for: _SecCodeCheckValidity   ; (guest, 0, req)
```

0x90108 原始字节验证（python3 struct 直读，排除反汇编器误读）：

```
0x8fe30 → 0x540002e1 = b.ne（cond=0001）
0x8ffd8 → 0x540009e0 = b.eq（cond=0000）
0x90108 → 0x36000079 = tbz w25, #0, imm14=3 → 目标 0x90108+3*4=0x90114
0x90120 → 0x54000700 = b.eq（cond=0000）
```

结论（如实登记）：死边仅 0x8ffd8/0x90120 的 b.eq 对；**dev 证书串校验（0x90124-0x901fc）
经 0x90108 tbz 活边可达**（bundle 匹配+pid≠self+缓存 miss+路径 A 失败即触发）。「不可达
死码」结论与反汇编矛盾。本域只改 md：helper-identity-signing.md §1.2 追加勘误段（getpid
活位点 0x8fe2c-0x8fe30 勘正+路径 B 可达性）、§二 P7 行、§五.2；生成器与 helper-identity-
signing.py 尾注的该判定**未触碰**（非本域权限），登记待 dialog-surfaces 域复核改判。

## 3. 勘误：nm 符号缺失（现行自建产物无 IsCuaHelperGhostOverlay 符号）

helper-identity-signing.md §三.4 原记演练 nm 产物有 `t __ZN12_GLOBAL__N_123IsCuaHelperGhostOverlayEiiib`
（与官方符号名逐字一致）——为批时状态（P7 `__attribute__((used))` 保符号）。P7 移除后现行
产物（build/Release/ax_native_mac_rebuilt.node，2026-11-20 21:52，744184B）：

```
$ nm -p build/Release/ax_native_mac_rebuilt.node | grep -i "IsCuaHelperGhostOverlay"
（0 命中）
$ nm -p build/Release/ax_native_mac_rebuilt.node | grep -i "InteractiveWindows"
0000000000008208 t __ZL32PipCopyInteractiveWindowsAtPoint7CGPointjPyPj   ; 内联消费体
$ nm -p "<official>" | grep -i "IsCuaHelperGhostOverlay"
000000000008fd78 t __ZN12_GLOBAL__N_123IsCuaHelperGhostOverlayEiiib      ; 官方独立函数体在
```

即：官方保有独立 t 符号（0x8fd78 函数体由 0x77888 bl 直调），自建同体被内联进
PipCopyInteractiveWindowsAtPoint（符号名亦非匿名 ns 形态）。符号级差异随 P7 摘除产生，
在 §三.4 追加勘误段登记（peerCodeSigningSummary 侧不受影响：自建 `T __Z26Mac_peerCodeSigningSummary…`
@0x139c 仍在，层级与官方 T 一致）。

## 4. 勘误：基准 sha/版本全批（b169b8dc→a468e3b1；3.17.2/0.6.5→3.18.2）

grep 全批 `batches/*.md` 命中 9 处（4 处旧 sha、5 处旧版本轴），逐一替换并附「勘误于批次 6」：

| 文件 | 原引 | 勘正为 |
| --- | --- | --- |
| focus-guard-bg-worker.md:3 | sha256 b169b8dc…ceaea | a468e3b1…27cb5d，3.18.2 发行物 |
| residual-sweep.md:3-4 | 0.6.5 + sha256 b169b8dc…ceaea 线 | 3.18.2 发行物 + a468e3b1…27cb5d 线 |
| misc-review.md:5 | sha256 b169b8dc…ceaea，3.17.2 线 | a468e3b1…27cb5d，3.18.2 发行物 |
| pip-overlay.md:7 | sha 对齐 3.17.2 parity 锚 | a468e3b1…27cb5d，3.18.2 发行物 |
| pip-controller-runtime.md:9 | 0.6.5 发行 bundle | 3.18.2 发行 bundle + a468e3b1…27cb5d |
| pip-frame-stream.md:9 | a468e3b1…，0.6.5 发行 bundle | a468e3b1…27cb5d，3.18.2（sha 原引已对） |
| capture_details.md:4 | 0.6.5，arm64 | 3.18.2 发行物，arm64 |
| ax-batch-read.md:7 | ax_native.node 0.6.5 | 3.18.2 发行物 |
| directed-input-injection.md:7 | 1.1MB，0.6.5 真实现 | 1.1MB，3.18.2 发行物真实现 |

helper-identity-signing.md 的「官方 0.6.5 二进制」随 §五.1 勘误一并改为「3.18.2 发行物」。
勘误后验证（本 ask 实跑）：`grep -rn "b169b8dc\|3\.17\.2" batches/*.md` 与 `grep -rn "0\.6\.5"
batches/*.md` 的剩余命中**全部**位于「勘误于批次 6」标记内引用（「原引/原记 …为旧基准」）
或本清单自身的对照表——**活跃引用 0 命中**（`grep … | grep -cv "勘误于批次 6\|原引\|原记\|
review-errata.md"` = 0）。

## 5. 勘误：队列标签分歧登记（pip-controller-runtime.md §四 新增第 14 条）

官方字节扫描（python3，本 ask 实跑）：

```
b'dev.zcode.cua-helper.pip-frames'          → 0xacdad（1 处）
b'dev.zcode.cua-helper.pip-input'           → 0xacdcd（1 处；§一 monitor 行 sample 实测队列名）
b'dev.zcode.cua-helper.pip-input-ownership' → 0xacdec（1 处）
b'pip-monitor'                              → 0 命中（官方无此串）
```

自建（generate-mac-rebuilt.py:8629）：`dispatch_queue_create("dev.zcode.cua-helper.pip-monitor", …)`。
原 md §四 未登记该分歧（md:49 仅一句「`dev.zcode.cua-helper.pip-monitor`（官方 pip-input
队列同构）」）——按批次 5 复核要求补进 §四 作正式分歧登记（诊断面标签 [I]，未映射）。

## 6. 勘误：pip 方法计数 114→116（pip-controller-runtime.md:20/:79）

```
$ nm -p "<official>" | grep -oE "(-|\+)\[ZcPipController [^]]+\](_block_invoke.*)?$" \
    | grep -v "_block_invoke" | sort -u | wc -l
116
```

原记 114 为漏计（全部为 `-` 实例方法选择子）。批时「余 10 全为对方域」为当时状态；批次 6
现测双方现行产物 comm（DroraPipController 符号名归一后）：

```
$ comm -23 <(官方 116) <(自建 145)   → -[ZcPipController init]
                                       -[ZcPipController moveInteractionTestPanelToPoint:]
                                       -[ZcPipController showTaskCompletionBadge]
```

即 simulate×6 与 startInteractionTestPanelWidth:height: 等已由 pip-test-hooks 批（2026-11-20
21:41）落地，现行自建 145 法、官方独有差集=3。两处计数勘误均附「勘误于批次 6」标记。

## 7. 勘误：residual-sweep.md 陈旧句（EpochIssueForPid 已在）

原句「真生成器未被本批改动（仍含旧 `g_captureLeaseByPid` 8 处，补丁由 residual-sweep.py
落地）」为批时状态，现已失效：

```
$ grep -c "g_captureLeaseByPid" generate-mac-rebuilt.py      → 0
$ grep -n "EpochIssueForPid\|EpochMarkDelivered\|EpochDiscard" generate-mac-rebuilt.py
1235:static uint64_t EpochIssueForPid(int32_t pid) {
1244:static bool EpochMarkDelivered(int32_t pid, uint64_t epoch) {
1269:static bool EpochDiscard(int32_t pid, uint64_t epoch) {
（消费点 2414/5832；2432 注释「旧『单租约覆盖』登记删除」）
```

勘误为：补丁已落地真生成器（三函数已在，旧模型 0 命中），原句以「」引文形式保留在
勘误标记内以存史。

## 8. 演练与落地验证（本 ask 实跑）

1. `/tmp/cua-review-errata-docdrill/` 独占副本（10 份目标 md 拷贝）：
   `python3 batches/review-errata.py --root /tmp/cua-review-errata-docdrill`
   → `applied 23/23 patches`，exit 0；diff 逐块复核渲染（表格行单行、列表项续行缩进）。
2. 幂等/锚纪律复验：对已打补丁副本重跑 → `ANCHOR-FAIL E1-helper-table-no-caller:
   旧文本出现 0 次`，exit 2。
3. 真实落地：`python3 batches/review-errata.py`（无 --root，默认 batches/）→ 23/23，exit 0。
4. 落地后复验：`grep -c "勘误于批次 6"` 逐份=预期（helper-identity-signing 10 /
   pip-controller-runtime 4 / residual-sweep 2 / 其余六份各 1）；旧基准活跃引用 0 命中
   （判据见 §4）；生成器与真 .mm 未动（generate-mac-rebuilt.py mtime 仍为 2026-11-20
   21:51，src/ax_native_mac.mm 同；本域新增仅 batches/review-errata.py 与本清单）。

## 9. 限制（limitations，如实）

1. **「不可达死码」判定的纠正只落 md**：generate-mac-rebuilt.py 注释与 helper-identity-
   signing.py 尾注仍载该判定（含「0x8ffd4-0x8ffd8 与既有 b.ne 矛盾」判据）——改 .py/生成器
   非本域权限（域指令：只改 batches/*.md），登记待 dialog-surfaces 域复核改判后同步。
2. **114 漏计的两法名不可追溯**：原 114 的差集工具/输出未随 md 存档，无法复原当时漏了哪
   2 法；本清单只登记总数勘正（116）与现行差集（官方独有 3），不猜测漏项。
3. **路径 B 可达性为静态控制流结论**：0x90108 tbz 活边+死边对判定基于 raw-byte 解码与
   全前驱枚举（0x90114 仅 2 个前驱），未做运行时插桩（需真实外部 helper pid+使路径 A
   失败的签名态，不可安全构造）。
4. **helper-identity-signing.md §三 演练数字（8281 行/638408B/12 warnings 等）未重跑**：
   为批时演练记录，本批仅勘误其中已知失真点（9/9→现行 8 锚、nm 符号缺失）。
5. `pip-frame-stream.md` 的 sha 原引已对（a468e3b1…），本批只勘正其版本轴（0.6.5→3.18.2）。
