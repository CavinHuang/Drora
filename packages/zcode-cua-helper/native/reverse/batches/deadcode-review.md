# 死码判定复核与回补（deadcode-review）——终判与对照清单（批次 7，2026-11-21）

域：批次 5/6 摘除的两个「不可达死码」判定复核——①IsCuaHelperGhostOverlay 路径 B
（P7 dev requirement，0x8ffd4 邻域；helper-identity-signing.md 与 dialog-surfaces.md
两份 md 读法矛盾）②activateAppFrameSurface 相关死码判定。全部结论以 otool 交叉
反汇编全前驱枚举+控制流终判；可达者回补实现，不可达者写终版依据登记。

官方样本：`~/.zcode/computer-use/ZCode Computer Use.app/Contents/
Resources/ax_native.node`。自建基线：真生成器 14159 行/产物 838,936B（本批**未动**——
生成器补丁随 `batches/deadcode-review.py` 交付，/tmp 独占目录全链演练）。

证据标注：[S]=反汇编/字节逐字（含地址与命令）；[E]=双 addon 探针实测（本批）；
[I]=按证据族推断（不可安全构造的运行态）。

## 0. 基准复核（本 ask 实跑命令+输出）

```
$ shasum -a 256 "<official>"
a468e3b12c9ef60c7e7452ff75253d9d80a513c4ad2c3396f0ef941b5c27cb5d
$ otool -tV "<official>" > /tmp/deadcode-review/official_tv.txt   # 151,131 行全量
$ nm -p "<official>" | sort | awk '$1>="0000000000011e00" && $1<="0000000000012c00"'
0000000000011e24 t __ZN12_GLOBAL__N_123ActivateAppFrameSurfaceERKN4Napi12CallbackInfoE
0000000000012ae4 t __ZN12_GLOBAL__N_128TerminateApplicationVerifiedERKN4Napi12CallbackInfoE
```

sha 与批次 6 review-errata.md §0 基准一致（3.18.2 发行物）；ActivateAppFrameSurface
官方函数体=0x11e24-0x12ae4（nm 界定）。

## 1. 结论总表

| 项 | 判定对象 | 终判 | 处置 |
| --- | --- | --- | --- |
| ① | 路径 B dev DR 串回退（0x90114-0x9021c） | **可达**（活边 0x90108 tbz） | 回补复刻（D1）；两份当事 md 勘正统一（D3/D4 已落地） |
| ①附 | 死边终版集合 | 仅 {0x8ffd8, 0x90120} 两个 getpid==pid 二查 b.eq | 维持不复刻（终版依据 §2） |
| ②a | activateAppFrameSurface 门控 focus_prevented（0x12320-0x12348；residual-sweep.md §10.4 原判「不可达」） | **可达**（原判前提已被批次 6 S5 推翻；门已实现） | 登记勘正（D5 随补丁交付，未直接落地） |
| ②b | 官方函数尾 0x12964-0x12ae4（stray-closeup.md §1 流程表止于 0x12960 与「全量复刻 0x11e24-0x12ae4」之间的尾段） | 0x12964=**活块**（已等价复刻）；0x12974-0x12ae4=**C++ EH landing pads，正常控制流不可达** | 维持不逐块复刻（终版依据登记 D6 随补丁交付） |

**如实声明（②项指认）**：全仓穷尽检索（batches/*.md+*.py 全文、生成器全文、
`git diff HEAD -- generate-mac-rebuilt.py`（删除侧 603 行无 activateAppFrameSurface
命中）、批次 6 五份产出、/tmp 演练目录）**未检得**批次 6 对 activateAppFrameSurface
相关死码段的「摘除」记录（批次 6 唯一摘除=stray-closeup S6 块弃用，属 window-capture
域且非可达性判定）。本域按「activateAppFrameSurface 相关不可达判定」的语料全集处置：
仅存在两处——②a（residual-sweep.md §10.4 注册在案）与②b（未注册但「全量」断言与
流程表覆盖面之间实际存在的排除段），均已终判登记。若 ask 所指另有其段，需工作流
指认（见限制 8）。

## 2. 项①终判：路径 B 可达（全前驱枚举+控制流+raw bytes）

### 2.1 0x90114（路径 B 块头）全前驱枚举 [S]

`awk '/^000000000008fd78/,/^0000000000090600/' /tmp/deadcode-review/official_tv.txt`
全函数切片逐边枚举，0x90114 的前驱恰为 2 个：

| 前驱 | 指令 | 判定 |
| --- | --- | --- |
| 0x8ffd8 | `b.eq 0x90114`（0x8ffd0 bl _getpid；0x8ffd4 cmp w0,w22） | **死边**：到达 0x8ffd0 的唯一通路先经 0x8fe30 `b.ne 0x8fe8c`（pid≠self 必真才放行），getpid() 进程内不可变 → 二查 pid==getpid() 与支配谓词矛盾，永不命中 |
| 0x90108 | `tbz w25,#0x0, 0x90114` | **活边**：路径 A 任一步失败（w25=0）即入 |

w25 在 0x90108 前的全部写点 [S]：0x8fff0/0x90010/0x900a0/0x900d0/0x900d8
`mov w25,#0`（CopySelf/CopyDR/CopyGuest/CFNumberCreate/CFDictionaryCreate 失败）
与 0x900bc-0x900c0 `cmp w0,#0x0; cset w25,eq`（SecCodeCheckValidity(guest,
**0x11**,dr) 结果——errSecSuccess 才置 1）。即：**路径 A 失败（含真签名校验不过）
→ 路径 B 必然执行**，dev DR 串校验链（0x901c4 SecRequirementCreateWithString →
0x901e0 SecCodeCheckValidity(guest,**0**,req)）可达。

### 2.2 raw bytes 直读（排除反汇编器误读）[S]

```
python3 struct 直读官方二进制：
0x8fe30 → 0x540002e1 = b.ne（cond=0001）→ 目标 0x8fe8c
0x8ffd8 → 0x540009e0 = b.eq（cond=0000）→ 目标 0x90114（imm19=79 → +0x13c）
0x90108 → 0x36000079 = tbz w25,#0, imm14=3 → 目标 0x90114
0x90120 → 0x54000700 = b.eq（cond=0000）→ 目标 0x90200（死边，同 2.1 支配矛盾）
```

（0x8ffd8 目标以 otool 行 `000000000008ffd8 b.eq 0x90114` 为准——本批自制解码器
首版 7-bit 立即数截断曾误印 0x8ff14，imm19=79×4=0x13c 复核后与 otool 一致。）

### 2.3 路径 B 消费串验证 [S]

```
python3 字节扫描（cfstring 结构体 {isa,flags,ptr,len} 直解）：
cfstring@0xb61d8: ptr=0xaebdc len=53 → 'certificate leaf[subject.CN] = "zcode-cua-helper-dev"'
cfstring@0xb6198: len=20 → 'dev.zcode.cua-helper'
cfstring@0xb61b8: len=24 → 'dev.zcode.cua-helper.dev'
```

与批次 5 记录逐字一致（helper-identity-signing.md §一.2/§四）。

### 2.4 终判结论

路径 B **可达**；「不可达死码」判定（dialog-surfaces.md §7 原判、生成器
generate-mac-rebuilt.py:2124-2126 原注释、:6721 整合注记「①」）作废——原判据
（「0x8ffd4-0x8ffd8 与既有 b.ne 矛盾」）只覆盖死边 b.eq 前驱、漏 0x90108 tbz
活边前驱，与批次 6 review-errata.md §2 的 raw-byte 复核结论一致并经本批全前驱
枚举终证。两份当事 md 已统一为终版依据（§6.3）。

## 3. 项①回补：D1/D2（随 `batches/deadcode-review.py` 交付，真生成器未动）

### 3.1 D1a/D1b——生成器 dialog-surfaces 段（IsCuaHelperGhostOverlay，生成器 2115-2215 行域）

D1a 替换原「不可达死码，不复刻 [I]」注释（generate-mac-rebuilt.py:2124-2126）为
终判依据（活边/死边集合/回补指针）；D1b 在路径 A `do{}while(false)` 块后、缓存写
回块前插入路径 B，逐块对照：

| 官方地址 | 官方指令 | 回补实现（.mm 2175-2235 行域） |
| --- | --- | --- |
| 0x90108 | tbz w25,#0 → 0x90114 | `if (!verdict) {`（路径 A 任一失败） |
| 0x90118-0x90120 | 二查 getpid==pid b.eq 0x90200 | 不复刻（死边，注释登记） |
| 0x90134-0x90144 | CFNumberCreate(alloc, **9**=kCFNumberIntType, &pid)；null→0x90200 | `CFNumberCreate(kCFAllocatorDefault, kCFNumberIntType, &pid)`；null → break |
| 0x90150-0x90184 | {kSecGuestAttributePid: pidNum} CFDictionaryCreate；null→0x90208 | attrs2 同构；null → 跳过内层 |
| 0x9019c | SecCodeCopyGuestWithAttributes(**NULL**, attrs, 0, &guest) | fnCopyGuest2(nullptr, attrs2, 0, &guest2)（dlsym 第六符号补解析 SecRequirementCreateWithString） |
| 0x901c4 | SecRequirementCreateWithString(cfstring 0xb61d8, **0**, &req) | CFStringCreateWithCString(官方串逐字) → fnReqCreate(reqStr, 0, &req) |
| 0x901e0-0x901e8 | SecCodeCheckValidity(guest, **0**, req)；cset w25,eq | `verdict = (fnCheckValidity2(guest2, 0, req) == 0)` |
| 0x901ec/0x901f4/0x9020c/0x90214-0x9021c | req/attrs/pidNum/guest 释放序 | 同序 CFRelease（reqStr 运行串增释） |
| 0x90220-0x903c4 | 缓存写回（既有） | 复用既有缓存块（无改动） |

契约：官方串逐字保留不映射 Drora（helper-identity-signing.md §四·默认
SecRequirement——本仓 helper 签名证书 CN 不同则路径 B 不匹配，launcher 签名域
定案前维持官方串）。[I] 官方静态链接 Security；本仓 dlopen 补解析第六符号，
dlopen/dlsym 失败面与官方 CFNumberCreate/CFDictionaryCreate 失败面同构（verdict=
false 落缓存）。

### 3.2 D2——生成器整合注记勘正（:6717-6724 邻域）

「①路径 B …不可达死码…不复刻」补记终判推翻与回补指针；「②bundle 双名单官方串
逐字」维持。

## 4. 项②终判：activateAppFrameSurface 相关

### 4.1 ②a 门控 focus_prevented（0x12320-0x12348）可达——residual-sweep.md §10.4 勘正 [S]

```
0000000000012318 bl FreshAXIsTrusted
000000000001231c tbz w0,#0, 0x1234c        ; 不信 → not_trusted
0000000000012320 adrp x8 …(0xbb000)
0000000000012324 ldrb w8, [x8,#0xe71]      ; g_preventActivation 字节 0xbbe71
0000000000012328 cmp w8,#0x1
000000000001232c b.ne 0x12368              ; 未置位 → 身份门
0000000000012330-0x12348 reason="focus_prevented"（0xaafbc）→ 0x12448 返回
```

终判：**可达**。原判（residual-sweep.md §10.4「不可达：需合法 target 字段方可过其
字段校验，字段名未反汇编恢复；本批未改其桩」）前提已被批次 6 stray-closeup S5 推翻
——七键（0x12174-0x12230：logicalPid 0xaaf1b/logicalBundleId 0xaaf26/
presentationWindowId 0xaaf36/actualOwnerPid 0xaaf4b/actualOwnerBundleId 0xaaf5a/
actualWindowId 0xaaf6e/surfaceKind 0xaaf7d，本批 otool 复核逐键命中）已恢复并实现
解析门；门控本体已落地（生成器 S5 段 `g_focusStealPrevented` 分支）。可达构造=
preventActivation() 置位后以合法七键 target 调用（PreventActivation 0xefec 置 1/
0xbbe71 字节读写点=批次 residual-sweep §5 全字节扫描）。真机授权面方可越过
not_trusted 观测（未授权探针环境先止步）——[I] 未演练（安全铁律不真实抢焦点）。
「本批未改其桩」为批时状态（现桩已由 stray-closeup 全量替换）。

### 4.2 ②b 官方函数尾 0x12964-0x12ae4 前驱枚举 [S]

python3 全函数分支目标枚举（/tmp/deadcode-review/aafs.txt，818 指令行）：

- **0x12964**（`objc_release x26`+`mov w24,#1`+`b 0x128a8`）——前驱 2：0x12874
  `b` / 0x12880 `b.eq`（稳定轮询内 0x12878 `ldr w8,[sp,#0x3c]` actualWindowId 与
  CopyFocusedWindowId 低 32 位相等，或 0x12870 AXFocused 回退真）=**活块**，成功
  序列化入口；已等价复刻为重建 `activatedOk=true` 分支（`b 0x128a8` 跳过 0x128a4
  `mov x19,x25`，w19 保持 logicalPid——见 §5.4 等价论证）。
- **0x12974-0x12ae4**——函数内无任何正常控制流分支源：枚举的全部前驱为 EH pads
  间互跳 b 岛（0x12974-0x129d8 → 0x129a4/0x129b8/0x129bc/0x129d8/0x129dc/0x12a40）
  与 Napi::Error/TypeError 析构+_Unwind_Resume 序列（0x12a04-0x12ae0）、
  std::string/vector operator delete 清理链（0x129dc-0x12a8c）——仅经 unwinder 按
  LSDA 进入，**正常执行不可达**，属编译器生成异常清理面；重建以 RAII（std::string/
  vector 析构+CFRelease 显式管理）等价覆盖清理语义。维持不逐块复刻，终版依据随
  D6 登记 stray-closeup.md §1（消除「0x11e24-0x12ae4 全量」断言与流程表止于
  0x12960 之间的覆盖面落差）。

## 5. 附带交叉复核发现（S5 寄存器归位——登记非本域补丁，留给 stray/surface 域）

本批为终判②重读了 ActivateAppFrameSurface 全函数反汇编，顺带核出批次 6 S5
实现的寄存器归位分歧（均为官方 [S]，重建现值见 generate-mac-rebuilt.py S5 段）：

1. **二次解析窗号**：官方 0x124c0 `ldr w1,[sp,#0x3c]`=**actualWindowId**
   （[sp+0x3c] 由 0x1227c-0x12280 从七键解析槽 sp+0x90 载入）——重建用
   presentationWindowId（0x123a8 首解析才用 [sp+0x40]=presentationWindowId）。
   attached_dialog 场景二次解析会落在不同元素上（呈现窗≠实际面板窗时行为分歧）。
2. **二次核身 NSRunningApplication 归位**：官方 0x1252c `mov x2,x19`=
   **logicalPid**（x19←0x12270 `ldr w19,[sp,#0xa8]` 逻辑 pid 槽，函数内无再赋值
   直至 0x128a4）——重建用 actualOwnerPid。
3. **稳定轮询 owner 活性归位**：官方 0x12804 `mov x2,x19`=**logicalPid** 的
   NSRunningApplication（isTerminated/isActive 均查逻辑 pid 应用）——重建查
   actualOwnerPid 应用。
4. **成功路径 foreground_pid_after**：官方 0x128c4 `str w19`（=logicalPid，无
   ≥1 门）vs 重建 `if (front>=1) Set(front)`——**等价无差**：官方成功必经
   0x1285c-0x12868（front==logicalPid）门，front==logicalPid≥1 恒成立，值与
   发键条件均一致。
5. （注记）路径 A/B CFNumberCreate 官方均 `mov w1,#0x9`（kCFNumberIntType，
   0x90034/0x9013c）；重建路径 A 既有代码用 kCFNumberSInt32Type(3)——位宽等价
   同值 CFNumber，无行为差，登记不改。

## 6. 演练与落地（本 ask 实跑命令+结果）

### 6.1 全链演练（/tmp 独占目录）

```
$ rm -rf /tmp/deadcode-review-drill && mkdir -p …/drill
$ cp -R generate-mac-rebuilt.py binding.gyp data src batches /tmp/deadcode-review-drill/
$ python3 generate-mac-rebuilt.py --verify
verify OK: … LF 规范化后逐字节一致（778828 bytes, 136 exports）     # 打补丁前基线
$ python3 batches/deadcode-review.py --root /tmp/deadcode-review-drill
generator: applied 3/3 / mds: applied 9 total patches（当时真 md 未落地，全 9 中）
$ python3 generate-mac-rebuilt.py
generated …src/ax_native_mac.mm: 136 exports, 136 implemented, 0 validators, 0 placeholders
$（binding.gyp include 本地化+node-addon-api 拷入后）
$ node-gyp configure && cd build && make ax_native_mac_rebuilt
SOLINK OK（838,824B；20 warnings 全既有，无一落在路径 B 块 .mm 2175-2235 行域）
$ node probe-deadcode.mjs <official> <rebuilt> 650     # 双 addon 垃圾参+活 pid
13 格全 SAME（aafs 7 形态含 presentation_unavailable 真走 identity 门 +
captureApp/captureAppDiagnostic 垃圾参 + captureApp(650 Finder) 顶层键集 + 导出 136）
total DIFF=0
```

终版脚本复验（drill2/drill3）：fresh 基线 verify OK → 3/3 生成器补丁 → 生成 .mm
sha `776b6c09…` 与已构建探针版逐字节一致（生成器面零漂移，构建与探针证据沿用）；
`--only-generator` 独立路径 3/3 同 sha。

### 6.2 防重护栏（本批实证过的风险与修复）

D3a 首版 new 以锚原文为前缀 → 已落地文件上重跑会**静默二次写回**（本批真实落地
复核中触发并即时修复：T+T 去重+锚前缀破除）；终版 md 补丁=锚 0 命中且应用探针
在场→跳过、非 0/1→非零退出。生成器补丁维持严格锚（已应用副本重跑=ANCHOR FAIL
exit 1，与 review-errata E1 同款纪律）。终态复验：

```
$ python3 batches/deadcode-review.py --only-mds helper-identity-signing.md,dialog-surfaces.md
md skip (already applied) ×4 / mds: applied 0 total patches / exit 0
```

### 6.3 真实落地状态

| 对象 | 状态 |
| --- | --- |
| helper-identity-signing.md（§一.2:76-83 终判段 / §二 P7 行:124 / §五.2:191-195） | **已落地**（4 处 D3a/D3b/D3c 勘正，两份当事 md 矛盾消除） |
| dialog-surfaces.md（§7:137-150 终判+原判存档作废） | **已落地**（D4） |
| 生成器 D1a/D1b/D2（路径 B 回补+两处注记勘正） | **未落地真生成器**——随 patchFile 交付（`python3 batches/deadcode-review.py` 默认 root 即合入；锚按真生成器 14159 行基线断言） |
| residual-sweep.md §10.4（D5）/ stray-closeup.md §1（D6） | 随补丁脚本交付**未直接落地**（非两份当事 md；演练目录已验证可干净应用） |

真生成器/src/ax_native_mac.mm/build 产物 mtime 与字节数未变（10:16/10:17/838,936B）。

## 7. 限制清单（limitations，如实）

1. **路径 B 运行时行为 [I] 未演练**：需真实外部 helper pid（bundle 命中双名单+
   pid≠self）且路径 A 失败的签名态方可观测路径 B 分支——不可安全构造（与
   review-errata.md §9.3 同因）；已验证面=静态逐块对齐+编译+垃圾参/身份门真走
  （presentation_unavailable 形态 [E] 双侧同形）+全链无回归（DIFF=0）。
2. **②a 真机授权面 [I]**：focus_prevented 可达构造在未授权探针环境止步
   not_trusted，不真实抢焦点（安全铁律）；可达性为静态控制流终判。
3. **生成器补丁未落真生成器**：D1/D2 随 patchFile 交付（工作流合入序注意：
   本批锚基于真生成器 14159 行基线，先于/后于其他批次生成器补丁合入需按各自
   锚文本复核唯一性）。
4. **§5 三处 S5 寄存器归位分歧未修**：属 stray-closeup/surface 域补丁面（本域
   只读登记）；其中二次解析窗号（①）在 attached_dialog 场景有真实行为差。
5. **D5/D6 未直接落地**：residual-sweep.md/stray-closeup.md 非本域两份当事 md，
   勘正随补丁脚本交付；若工作流不合入，终版依据以本 md §4 为准。
6. **helper-identity-signing.py 尾注与生成器现行注释仍载旧判定**：批次 6 已登记
   「非本域权限」；生成器侧由 D1a/D2 随补丁勘正，.py 尾注仍待其所属域同步（登记
   不变）。
7. **8 槽缓存并列最旧平局序 [I]**：沿 dialog-surfaces 批既有登记，本批未触及。
8. **②项指认存疑**：见 §1 如实声明——若 ask 所指「批次 6 摘除段」另有其段
   （非 §4 两处），需工作流指认 md/行号或地址后补判。
