# 批次 19 gu-cabi：C-ABI gU 宿主双导出面——extern "C" 46 枚 T 导出+PublishGhostMove+λ-nohost 收口（2026-11-22）

补丁脚本=同目录 `gu-cabi-batch19.py`（anchor+--check；生成器 4 ops+证人锚 8、
包装配 1 op+证人锚 2）。本批=架构迁移批（单 TU/MRC/宿主形态豁免面推翻重审）：
46 枚 helper-exe 直调面 T 导出按官方 TU 家族归属发射（31 ghost+15 pip，本会话
双源实测：`nm -gp` 官方与 exemption-ledger.tsv c-abi 桶均 31+15=46，官方全 T、
我方 0）+PublishGhostMove 外联+λ-nohost 2 枚收口。**repo 生产文件本批未触碰**
（git 状态与批前一致——生成器/binding.gyp/.node 的 M 为批 18 前遗留），由整合员
统一应用本补丁。

## 一、改动面清单（补丁 4 ops + 包装配 1 op）

| Op | 文件 | 改动 | 锚 |
| --- | --- | --- | --- |
| GU1 | generate-mac-rebuilt.py | 注入 `CABI_ZONES` 常量（主 TU C-ABI 发射区源文本：31 ghost+15 pip extern "C" + 泵计数全局） | `parts = [_render_ghost(IMPL)]`（唯一） |
| GU2 | generate-mac-rebuilt.py | `parts.append(CABI_ZONES)` 挂 parts 链尾=主 TU 最后代码位（NODE_API_MODULE 之后） | `parts.append("  return exports;\n}\n\nNODE_API_MODULE(ax_native, Init)")`（唯一） |
| GU3 | generate-mac-rebuilt.py | `PublishGhostMove` 加 `__attribute__((used))` 外联（调用点零变） | PublishGhostMove 定义行（唯一） |
| GU4 | generate-mac-rebuilt.py | `DENGDAI16_ARC_BLOCK`（ARC TU）尾部追加 λ-nohost 宿主收口 2 枚 | `extern "C" void *_dengdai_waitstate_bridge[2] = {…};\n"""`（唯一） |
| GU4' | build-cua-helper-app.mjs（可选第 2 目标） | SHA-256 钉扎升第八十九轮（演练定版值，见 §五） | 第八十八轮钉扎行（唯一） |
| — | binding.gyp | **零触碰**（证人核帐：46 名不在 -unexported_symbol 清单、主目标无 -fobjc-arc 变化；extern "C" 默认可见性=T 导出无需 gyp 改动） | grep ghost_/pip_ 计 0 |

### 函数体形态（b1 §六.5 官方 0x83644→0x83650 实证为模板）

- **43 枚 PipRunOnMainSync 转发形**：零捕获（零参 bool getter/只触全局态动作）
  =**全局块三指令尾跳**（`adrp x0/add x0/b __ZL16PipRunOnMainSync…`——与官方
  pip_is_running 逐指令同形，沙箱 otool 双侧并排实证）；带参=捕获栈块（官方
  _pip_start 0x83310 `stp w0,w1,[sp,#0x20]+str w2` 块布局同族）。内层逐面板
  PipRunOnMainSync 折叠为外层单块直调（主线程已由外层门保证，官方单块同构）。
- **3 枚直读形**：`ghost_cursor_window_id`/`ghost_cursor_request_session`/
  `pip_stack_count`——PipRunOnMainSync 返回位面=bool 不承载 u32/cstr/size_t，
  官方此 3 枚亦直读直算体（0x605c4 十指令/0x5d66c 四指令/0x8446c 十九行）。
- **形态差登记（[E]，不硬改）**：官方 ghost 域 26 枚直体（如 _ghost_cursor_
  move_to 0x606c4 直调 BeginTrackedFeedback，不经主线程门）——本批统一主线程
  门=helper 宿主语义承载（node 宿主不可达面，构造上行为零变；直体逐枚复刻留
  后续批）。汇总实测（otool 46 枚逐枚）：我方 12 尾跳+30 栈块+4 直读 vs 官方
  3 尾跳+1 栈块（_pip_start）+42 直体。

### 签名逐枚取证（官方反汇编寄存器实录，节选关键位）

- `_ghost_cursor_move_to_target`（0x60a34）：w0=kind/w1=j/w2=trusted/d0=x/d1=y
  （0x60a70-0x60a98 打包实录：kind<1→flags=1 清零族、j<0→0 csel、trusted&&j!=0
  →flags=3——与 GhostPackTarget 同式）；session 变体 x3=cstr（0x60c2c）。
- `_ghost_cursor_begin_action_session_impl`（0x5d688）：w0=kind(int)/x1=session/
  x2=title（生成器 19226 [S] 注既有）；我方 C-ABI int→本仓 impl double 位面
  无损转换（md §G 既有登记）。
- `_pip_get_lead_target`（0x85098）：x0/x1/x2/cap 四出参逐 cbz→锁内 front→
  running 门→actualWindowId==0 回 windowId→snprintf(bundle,cap,"%s")→bool。
- `_pip_stop_target`（0x84118）：w0=wid/w1=pid/x2=bundle（块体 0x8421c=a2 批
  [E] 逐条，受害者循环官方单块承载）。
- `_pip_start`（0x83310 块体 0x90738）：enabled/dismissed/测试位三门→wid 捕获
  @+0x20→legacy 停替面；w1/w2=width/height 映射 [I]（helperMain startComposite
  参数序旁证）。

### 发射位=主 TU 链尾（λ 闭型 TU 级计数器敏感性，本会话实测定谳）

域内插入（pip 域尾/ghost 域尾）与主 TU 链尾插入**均**使 OpenApp block-literal
$_17/$_18 族（batch18-F1 收口面 14 枚）连带位移 +2（=本批 2 枚新 λ 闭型）——
λ 闭型编号对「新增 λ 计数」敏感而非仅源序位。故 λ-nohost 2 枚改发射于
**ARC waitstate TU**（独立计数器，该 TU 现存 λ 闭型=0 实测）：
- `__ZZN12_GLOBAL__N_115WindowEventMaskEvENK3$_0clEv`（官方 t 0x92b90/112B）
- `__ZZN12_GLOBAL__N_121RunAccessibilityProbeEvENK3$_0clEP20NSRunningApplication`
  （官方 t 0x27e70/468B）
发射机制=bibao17 noinline-λ 先例（宿主 `used` 外联+λ operator() `noinline`
防内联消隐+`+λ` 地址入 used 槽=ODR-use；/tmp/batch19-gucabi lamtest{1-4}.mm
四实验定型：used-λ 属性随宿主消隐不发射、纯调用体被 DCE——used 槽+noinline
唯一稳定）。face1 拆分时按官方 TU 归属迁位（WindowEventMask→pip_window/
RunAccessibilityProbe→早 TU）并重算编号+canon 基线（任务书既定口径变化面）。

## 二、行为等价论证（构造上零变）

node 宿主无任何 46 导出的调用方（nm 双侧交叉核对：repo .node 中 46 名=0 在位）；
napi 136 导出面零触碰（NAMES/注册链零改动）；λ/used 均为不可达死路面。可达路径
指令流不变的直接证据：probe-matrix-v2 全量 119 格 D(new,base) 差集 4 格全数
=同刻自噪格（§五）；受控 E2E 终态/语义事件逐例一致（§五）。

## 三、逐枚 46 导出→本仓实现转发映射手（摘要）

ghost 域 29 枚转发+2 直读：move/click 六形→GhostCursorMoveTo 族（18832-18881
同链）；begin_action 四形→ghost_cursor_begin_action_session_impl（19236，官方
拆分形态 xuming-batch13）；end_action=官方 NULL 会话 no-op 原形（0x61658 两指令）；
end_action_session/update_badge/session_turn_ended/remove_session→napi 同源逻辑
（19333/19499/19515）；enabled/is_ready/multi_session/get_position→全局态/组表
（+0x48/+0x50 官方组偏移=本仓 screenIdx/motion.hasPos 同位）；show_focus_rect
（4 double，d0-d3 实录）→napi 19363 同体（env 位换官方无参 StartAppKitPumpTimer
()0x61e68 形）；ensure_nsapp/pump_acquire/pump_release→官方 0x5ce90/0x5d058/
0x5d124 形（泵计数 [I] 简化位登记）。pip 域 14 枚转发+1 直读：napi PipStop/
PipStopTarget/PipBeginTurn/PipTaskCompleted/PipFreezeGroup/PipSetActiveGroup/
PipIsInteractionReady/PipClearDismissed/PipSetEnabled 同源；is_running/
is_dismissed→PipIsRunningState/锁内 dismissed 直读；start→PipStartPanel legacy；
get_lead_target/prepare_synthetic→四出参/握手方法（14982）官方块体实录形。
[I] 登记位：set_capture 官方屏遍历 setSharingType: 本批已承载（17711 同形先例）；
pump_release 组淡出阈值扫描（0x5d15c-0x5d204）省略；window_id 组→窗归属承载
（GhostScreenWindow.windowNumber +0x4c 同位注）；λ 体 468B 未逐指令复刻。

## 四、λ/PublishGhostMove 副作用如实登记（canon 两面）

| 符号 | 官方 | 本批效果 |
| --- | --- | --- |
| `__ZN12_GLOBAL__N_116PublishGhostMoveE…` | t 0x5c884/324B | used 外联→official-only −1 |
| `__ZZN…RunAccessibilityProbeEvENK3$_0clEP20NSRunningApplication` | t 0x27e70/468B | 发射→official-only −1（λ 体=最小同义承载 [I]） |
| `__ZZN…WindowEventMaskEvENK3$_0clEv` | t 0x92b90/112B | 发射→official-only −1（官方死码形复刻） |
| `__ZN12_GLOBAL__N_121RunAccessibilityProbeEv`（宿主） | t 0x27a28/1096B | 连带外联→official-only −1（壳体，1096B 体未复刻 [I]——「随宿主收口发射」的连带面） |
| `__ZN12_GLOBAL__N_115WindowEventMaskEv`（宿主） | **无** | 连带外联→ours-extra +1（发射机制成本） |
| `…$_08__invokeE…` 转发对 2 枚 | 无 | ours-extra +2（+λ 指针转换伴生） |

## 五、演练记录（沙箱 /tmp/batch19-gucabi，全部本会话实跑）

沙箱=root/packages/zcode-cua-helper/native/reverse 全新拷贝（repo 生成器+
binding.gyp+src 双 TU+node_modules 符号链接）；`python3 gu-cabi-batch19.py`应用
4/4 ops+证人 8/8 → `generate-mac-rebuilt.py`（136 exports/136 implemented/
0 placeholders）→ node-gyp configure+make（mac 目标）。

| 门禁 | 命令（实测） | 结果 |
| --- | --- | --- |
| 46/46 T 全量对帐 | `nm -gp` 逐枚 grep 46 名（tsv c-abi 桶全列） | **46/46 全 T，0 MISSING/0 NOT-T** |
| T 计数四口径（同刻双侧） | `nm -gp awk '$2=="T"'`/`grep -c " T "`/`nm awk`/`awk '$2=="T"{print $3}' grep -c '^_[A-Za-z]'` | 官方 **139/139/139/49**、repo 基线 **85/85/85/3**、新产物 **131/131/131/49**——单下划线 C 面 T=**49=49 与官方对平**；残差 8=C++ mangled T 面（ghost_motion/Register 族，非本批任务面）。评审所引 82 本会话未复现（85 四口径一致），如实登记 |
| 136 导出不变 | `node -e "Object.keys(require(新.node))"`+`--verify` | exports=**136**；verify 双文件绿（主 1,220,174B/ARC 48,783B） |
| otool 46 枚逐枚 | 逐枚分类脚本（/tmp/audit46b.sh） | 12 尾跳+30 栈块+4 直读=46/46；三 getter 与官方**逐指令同形**（`adrp/add/b __ZL16PipRunOnMainSync…`并排实证） |
| 零冲突 nm join | old/new 全名 comm+uniq -d | 旧名消失=0、重复名=0、gyp 内 46 名=0 |
| canon v2（nmdiff15 冻结件） | `node nmdiff15.mjs 官方 新产物` | official-only **151→101**（−46 c-abi−1 PublishGhostMove−1 RunAcc 宿主−2 λ；std-template 45→31=OpenApp $_17/$_18 族复位 ✓）、ours-extra **222→225**（+1 宿主+2 __invoke）；faces host-cabi 46→0、lambda-clone 2→0 |
| probe-matrix-v2 同刻三重 | 119 格×{new,base,official}+双自噪轮（Finder pid 650） | D(new,base)=4 格**全数⊆自噪并集**（new/new 1 格+base/base 4 格同族锁屏活读抖动）；A(new,off)=5 格**⊆**B(base,off)=6 格（A\B=0）——净新增差 **0** |
| 受控 E2E（/tmp/axact-e2e 锁屏兼容通道，目标=com.drora.axact-e2e2 自开测试窗+state.log 读回） | `SELF_ADDON=新 node e2e.mjs official\|self`+probe1/axdegen{,2}/k5 双侧 | K1-K12 终态+语义事件逐例一致（返回契约 11/12；K4 返回 ok:false=**新≡base 同值**=本会话环境先在差非本批所致——官方侧本会话 ok:true；K1/K11 log 差=批次 9 已登记的采样 DUMP 行噪声，终态逐字节同）；probe1 门序双侧全等（pid 归一）；axdegen/axdegen2 退化面全等（tree_count 16→17=目标窗初建瞬态，官方复跑=17 同值）；k5 六终态同 |
| 构建面 | make 全量 | 0 error/**24 warning=基线 24 逐类同集**（曾现 +12=多重转义 '\\0' 多字符常量，根治后回落） |
| 二次应用幂等 | 双跑补丁+重生成 cmp | 重跑 exit **3**、--check exit **0**、重生成主/ARC .mm **逐字节一致**；全新 repo 生成器再应用=演练生成器 cmp **逐字节一致** |
| 产物 | — | 991,864B（repo 960,776→+31,088）；sha256=**05b5cabc3d315ac959eec7a808334276bb88123ae5457acbe4f02b4b4434a68f**（施工沙箱定版；整合员重建如异（adhoc 签名 ±32B 已知族）须重钉——包装配 op 内已注明） |

## 六、回滚说明

- **生成器**：GU1/GU2 同锚成对（删除 `CABI_ZONES = …` 常量行与
  `parts.append(CABI_ZONES)` 行即整体摘除 46 导出发射区）；GU3 删 used 属性行；
  GU4 删 ARC TU λ 块（`#include <dlfcn.h>` 起）。全部独立锚、无共享文本。
- **包装配**：还原第八十九轮注释+钉扎行至第八十八轮值
  `8faae0a624e010f619585090e6a26b1ddf6daacd56c8e69d0acbc0b556e77291`。
- **binding.gyp**：零触碰无需回滚。回滚后 T 回 85、canon 回 151/222 基线。

## 七、遗留与如实登记

1. 交付物路径按仓库既有批补丁惯例落 `batches/gu-cabi-batch19.py|.md`（任务书
   模板串 `batches/batches/gu-cabi-batch19.py-batch19.py` 判为键名拼接瑕疵，
   键=gu-cabi——批次 10-18 同构先例）。
2. λ 体与 RunAccessibilityProbe 宿主壳体未逐指令复刻（[I] §四）；pump_release
   阈值扫描省略（[I]）——均死路面，face1/后续域批可续。
3. face1 拆分批责任面：C-ABI 区按域迁 ghost_cursor.mm/pip_window.mm+λ 迁
   pip/早 TU+全部 λ 闭型编号重算+canon 基线重算（λ 计数器 TU 级敏感性见 §一）。
4. 残差 official-only 101（host-other 55/std-template 31/napi-template 10/
   host-focus-input 5）与 ours-extra 225=非本批任务面，账簿面移交整合员对账。
5. E2E 目标 app（/tmp/axact-e2e/T2.app）会话中自然退出一次，已原位重启
   （com.drora.axact-e2e2 同包）；锁屏态（CGSSessionScreenIsLocked=1）沿批次 9
   锁屏兼容通道（state.log 读回）——真元素 AX 面仍 [I] 待解锁。
