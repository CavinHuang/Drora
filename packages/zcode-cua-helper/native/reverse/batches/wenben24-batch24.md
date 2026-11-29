# wenben24-batch24.md——文本与拖拽对齐域批（批次 24·wenben，2026-11-23）

任务面：parity 台账 v2（`parity/parity-findings.md`）G7/G9 两项 stable 差距收口。改动面=
仅生成器 `generate-mac-rebuilt.py`（6 op；binding.gyp/产物/官方基准/parity 代码零改动）。
基线=shuru24-batch24.py 应用后的 repo 工作区态（本批锚集对该基线 6/6 唯一命中，
`--check` 实测通过；施工域=沙箱 `/tmp/batch24-wenben/`，repo 生产文件本会话零写）。

## 一、G9 typeTextToPid 字符丢失（emoji/代理对族）

### 现象（b-v2，/tmp/cua-parity/runs/b-v2）

| 面 | 官方 | 我方（批前） |
|---|---|---|
| `typeTextToPid(pid,"emoji 😀")` state.text | `"emoji 😀"` | `""` |
| keylog | 2 事件：`#1 keyDown kc=0 ch=[65,6D,6F,6A] mods=536870912` + `#2 keyUp ch=[61]` | `READY`（零事件） |
| `typeTextToPidVerified/emoji_`、`typeTextGlobal/emoji_` | exact | exact（两变体不受累=互证） |
| hello/你好/`'quote"d`/换行/制表/空格/反斜杠 | — | 全 exact（只有非 BMP 族丢） |

### 根因（我方侧，代码证据）

`QueueTypeTextToPid` λ（生成器 7552 起）内手写 u16→utf8 转换器**逐 UTF-16 code unit
独立编码**（CESU-8 形）：代理对 D83D DE00 → `ED A0 BD ED B8 80`（孤立代理，非法
UTF-8）→ `NSString stringWithUTF8String:` 返 nil → units=0 → 零注入零上屏且仍返 true
（整串含 ASCII 前缀一并丢失）。旧注释「u16→utf8 往返（JS 串合法 Unicode 下无损）」
为错误断言——NP 探针只测返回值 true，测不到上屏面；keylog 观测面修复后（b-v2）定谳。

### 官方取证（[S] 反汇编，ax_native.node 3.19.1）

- λ@0x46930（`QueueTypeTextToPid…3$_0clEv`）：0x46930-0x4693c `ldrh` 逐 UTF-16 unit；
  0x46904 `basic_string<char16_t>::push_back` 累批；0x469b0 批非空先行 flush；
  0x469bc/0x46c38 直调 `PostUnicodeTextToPid(int, const u16string&, uint)`@0x474e4。
  **官方全程 u16 直传，无任何 utf8 绕行。**
- `PostUnicodeTextToPid`@0x474e4：20 unit 分块（0x47544 `cmp #0x14`）——本仓
  jiaodian-batch15 已还原，无需动。

### 修复（4 op）

| # | 锚 | 改动 |
|---|---|---|
| G9-1 | `TypeTextToPidMixed` 函数头（NSString 解码 4 行） | 改 `TypeTextToPidMixedUnits(int32_t, const std::u16string&, uint32_t)` u16 直通核（循环体逐字面保留——`units[i]`/`units.size()` 对 u16string 同构） |
| G9-2 | 核函数尾批块尾 | 追加 utf8 桥形 `TypeTextToPidMixed(int, const std::string&, uint)`（NSString 解码→委托 u16 核；Verified 消费面行为逐字不变） |
| G9-3 | λ 内手编码器 15 行 | 退役（注释记录 CESU-8 缺陷面） |
| G9-4 | λ 调用点 + 旧注 | `return TypeTextToPidMixedUnits(pid, text, windowId)`；旧「往返无损」注勘误 |

副作用面：1024 上限（u16 unit 计）与 KeyboardVerifiedGateState 门序不动；孤立代理
（非法 JS 串）现按官方形逐 unit 透传（旧实现整串丢失）。

## 二、G7 dragAsync 节奏与真实性

### 现象（b-v2）

| 面 | 官方 | 我方（批前） |
|---|---|---|
| `.ret.value` / `.ret.settled` | `["pending"]` / `pending`（asyncCap 4000 截断，offMs=4010） | `true` / `resolved`（ourMs=292） |
| `.view.subject.mouselog` | `READY`（**零 down/dragged/up**） | 全 12 事件（down+10×dragged+up，逐点插值 20ms 档） |
| `B/drag/content`（同步） | 双侧事件序列逐点一致（noisy=dt 抖动） | 同左 |

**勘误（矛盾上报）**：任务简报表述「我方 292ms 返回 true 且靶零 dragged 事件（疑似
瞬移或不拖）」与 b-v2 记录**相反**——b-v2 里零事件/零节奏的是官方侧（pending +
mouselog=READY），我方有完整真实 dragged 序列。简报对「官方=慢节奏真拖」的推断
亦不成立：官方 4010ms 内未发出任何 down/dragged/up。

### 官方取证（[S] 反汇编 PerformGlobalDrag@0x4e59c，2,128B）

序：moved@from 投递（0x4e640-0x4e674）→ ghost 轨迹块（0x4e678，ghostTrail 门+
pipPrepare 形参仅选 dispatch_async/直调形态 0x4e680）→ **sleep 50,000,128ns**
（0x2faf080 @0x4e710）→ **buttonStr=="left" 门（0x4e728 size==4 + 0x4e738 "left"
字面比对；与 pipPrepare 形参无关）→ `pip_prepare_synthetic_pointer_down(fromX,fromY)`
@0x838b4（调用站 0x4eadc）** → down 构造（0x4e76c）→ 10×dragged（i/10 插值，每步
sleep 18,044,032ns=0x112a880）→ `WaitForCursorNear`@0x4edec（30ms 首睡+10ms 轮询、
100ms 预算、1.0px 容差；返回值丢弃=批次10 A1 登记维持）→ up → moved@to。

`pip_prepare_synthetic_pointer_down`@0x838b4（T 符号；本仓 pip_window.mm 已还原
6699 行）：
- 非有限坐标前置 **-1**（0x838cc-0x838ec，未派发直退）→ PerformGlobalDrag false
  收场（0x4eae4 `cmn x0,#0x1` → 0x4eaec w20=0）；
- `isMainThread` 真→块直调（0x8393c-0x83948 blr）；假→**`dispatch_sync`**
  （0x94674，otool -tvV 符号实证 `_dispatch_sync`）到主队列；
- 块体 0x83a00：锁内栈复制 controller 表 → `running` 门 →
  `prepareSyntheticPointerDownAtPoint:{x,y}`（0x83ab0）；无命中返回 **0**
  （0x83a60 `mov x0,#0`）→ 照常拖拽；token≥1 → down/up/dragged 事件
  `CGEventSetIntegerValueField(…,0x2a,token)`（0x4e7f4/0x4e7fc/0x4eb48 族）。

### 根因（宿主形态，pip_window.mm:497-509 先证 + 本批探针）

官方宿主=helper app（主 runloop 有泵）：off-main `dispatch_sync(main)` 可返回，
dragAsync 正常拖完。**node 宿主主线程跑 libuv、不 drain 主 dispatch 队列**：
dragAsync 经 InputWorker 线程落非主分支 → **悬置于 down 构造之前** → promise
pending + 靶零事件（=b-v2 官方观测逐项吻合）。同步 Drag 在 JS/主线程 → isMainThread
直调 → 快速通过（矩阵 same 维持）。单发探针实证（/tmp/batch24-wenben）：
官方 dragAsync 在纯 node 宿主 30s 仍 pending（asyncCap 30000）；对官方宿主自身做
6 轮 AX 活读（captureApp）不解塞。

### 修复（2 op）

| # | 锚 | 改动 |
|---|---|---|
| G7-1 | `PerformGlobalDrag` 形参 discard 行 + sleep/down 两行 | 消费 buttonStr：`"left"` 时 `isfinite(fromX/fromY)` 前置（=官方 -1 直退面）后调已还原的 pip C-ABI `pip_prepare_synthetic_pointer_down(fromX,fromY)`；注释记录官方编舞/宿主形态/登记项 |
| G7-2 | ax_native_shared.h 模板（ghost C-ABI 声明块后） | 补 `extern "C" bool pip_prepare_synthetic_pointer_down(double, double);` 跨 TU 声明（ghost C-ABI 面同构先例） |

效果：我方 dragAsync 与官方同形——node 宿主 pending+零事件（矩阵面对齐）；主线程
有泵宿主（helper app 形态）pip 门直调返回后照常执行**原 12 事件真实拖拽编舞**
（moved→50ms→down→10×18.044ms dragged→up→moved，编舞零改动）。同步 drag/
dragToPid/dragToWindow/dragToWindowAsync 不经此路径或走主线程，零影响。

### 登记与边界

1. **token→事件 field 42 载荷未承载**：本仓 pip C-ABI bool 形（true=面板接管）
   无 token 位面；官方 token≥1 时置 field 0x2a。无运行面板宿主（矩阵与常规部署）
   面 token≡0 不可区分；面板宿主面=登记承载差（pip 域所有物不跨域补写）。
2. **F4-b21「离主分支=不可达死码」注记失效**：dragAsync worker 使
   PipRunOnMainSync 离主分支可达，行为=官方同形（node 宿主悬置）。
3. **InputWorker 槽位占用**：node 宿主下卡死 worker 终身持有 g_inputWorkerGate；
   矩阵安全（B 层用例全 `fresh:true` 逐例换宿主；pass-1 exact 不触发换序/自噪音
   复跑；B 排序中 dragAsync 之后无 InputWorker 用例——holdKey 族 106-126 在前）。
   生产注意：无主线程泵的宿主 dragAsync("left") 将与官方同形悬置（真实部署宿主
   应为主 runloop 有泵形态）。
4. **官方 ClickAtPoint（0x1a874/0x1aa40）与 MouseDown（0x1d518）亦有 pip_prepare
   调用站**：均为同步导出（JS/主线程直调、无面板宿主返回 0）→ 任何矩阵面不可
   观测，本批不捎带补写（登记）。
5. 我方同步 left-drag 在 dragAsync worker 卡死后仍安全：主线程直调分支无自锁；
   right-drag 不进门（探针实证 drag(right) 于卡死后 260ms 真拖成功）。

## 三、施工与验证记录（沙箱 /tmp/batch24-wenben/）

| 步 | 结果 |
|---|---|
| repo 基线锚验（shuru24 后） | `wenben24-batch24.py generate-mac-rebuilt.py --check` =6/6 锚唯一命中，rc=0 |
| 沙箱结构 | packages 全级同构拷贝（zcode-cua-helper/native/reverse + 根 node-addon-api） |
| 生成 | `generate-mac-rebuilt.py` → 7 TU，136/136/0；`--verify` 7 文件 LF 规范化逐字节一致 |
| 构建 | node-gyp configure + `make ax_native_mac_rebuilt`：**0 error / 17 warning（全先在族：unused/sign-compare/deprecated/return-type-c-linkage，新代码零新告警）**；产物 1,058,120B |
| 导出面 | require 实测 **136 exports** |
| 幂等 | 沙箱二次 `--check` rc=0；重复应用 rc=3 |
| 单发 G9 探针（自开靶，坐标按靶实窗推导） | hello/emoji😀/'quote"d/你好/制表空格反斜杠 全部 keylogΔ=2（keyDown ch 首四单元 + keyUp ch=[61] mods=536870912），state.text 逐串上屏——与 b-v2 官方事件形态逐字段同 |
| 单发 G7 探针（自开靶） | 我方 dragAsync：8s 仍 pending、mouselog=READY（零事件）；宿主自身 6 轮 AX 活读不解塞；随后同步 drag(right) 260ms 真拖成功（rdown+菜单面事件落靶）——家族一致性实证 |
| 矩阵定点复跑 | `parity-matrix.mjs --tiers B --only 'B/(typeTextToPid/emoji_|typeTextToPid/_quote_d|typeTextToPid/hello|typeTextToPidVerified/emoji_|dragAsync/content|drag/content|dragToPid|dragToWindow)' --ours <沙箱产物>` → `/tmp/batch24-wenben/verify` |

矩阵复跑判定（10 例）：

| 用例 | 批前（b-v2） | 批后 |
|---|---|---|
| B/typeTextToPid/emoji_ | stable（text=""/keylog READY） | **same** |
| B/typeTextToPid/_quote_d | stable（G6 激活族路径） | **same** |
| B/typeTextToPidVerified/emoji_ | same | same |
| B/typeTextToPid/hello | noisy（G6 族） | stable——diff 路径仅 `.view.front`+decoy active/key（G6 激活语义域=激活专员在办；text/keylog 零差） |
| B/drag/content | noisy（dt 抖动双侧同序列） | noisy（同前，官方自噪族） |
| **B/dragAsync/content** | **stable（pending vs true / READY vs 12 事件）** | **same**（双侧 pending+READY+text=""） |
| B/drag/content-right | same | same |
| B/dragToPid/content | exact | same |
| B/dragToWindow/points | exact | same |
| B/dragToWindowAsync/points | exact | same |

会话干扰记录：并行域专员矩阵清扫两次击杀本批自开测试靶（pid 58256/60699），按
协调规程等待后重开独立 `--dir` 靶并核对 pid 归属复测；矩阵定点跑 10/10 无 blocked。

## 四、遗留

- G6 激活语义族（typeTextToPid/hello 的 front/decoy 路径）归激活语义专员，本批未动。
- 官方 ClickAtPoint/MouseDown 的 pip_prepare 调用站未承载（登记于二.4）。
- WaitForCursorNear 官方两调用点（PerformGlobalDrag 0x4ebe4/DragToPid 0x20a30）
  返回值丢弃面——批次10 A1 不追裁定维持（本批未捎带）。
