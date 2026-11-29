# 双参站回归域台账（批次 16，2026-11-22）——shuangcan-batch16

任务=施工4·双参站回归：修复批次15 jiaodian #14 假绿——官方 0x42f34（92B）
`make_unique<SyntheticFocusGuard, int, PressFocusDiagnostics*, 0>` 双参站弱定义外联
发射，official-only −1，不新增任何 ours-extra。1 op（SC16-A）。

## 一、假绿根因与差距面（本会话全实测）

- 官方 PerformAction@0x13168 内 `0x134f8 bl __ZNSt3__111make_uniqueB8nn200100…Ji
  PNS1_12_GLOBAL__N_121PressFocusDiagnosticsEELi0EE…`（otool -tV 本会话实录，
  /tmp/batch16-shuangcan-off-tv.txt:18571）。
- 我方 PerformAction@0x39500 内 `0x39838 bl __ZN12_GLOBAL__N_119SyntheticFocusGuard
  C1EiPNS_12_GLOBAL__N_121PressFocusDiagnosticsE`——make_unique 在调用站内联消除，
  bl 直连 ctor（otool -tV 本会话实录）。
- 生成器 :4594-4596 显式模板实参形已在位（jiaodian-batch15 #14 已施）——推导形
  与官方 mangled 一致，缺的只是**独立发射**；其验收未做双侧 mangled 名 join，
  报 missing=0 系假绿。
- make_unique 族：官方 3（GhostGroup/`<int&>`/`<int,PFD*>`）vs 我方 2（缺双参站）。
- SDK 头实证（Xcode 26.2 `__memory/unique_ptr.h:765-768`）：
  `template <class _Tp, class... _Args, enable_if_t<!is_array<_Tp>::value, int> = 0>
  inline _LIBCPP_HIDE_FROM_ABI unique_ptr<_Tp> make_unique(_Args&&...)`——尾随
  非类型参 `=0` 即 mangled `Li0E`，与官方名同形（我方单参站 `<int&>` 已在位同证）。

## 二、修法取舍（任务书二选一，实测取①）

| 修法 | 裁定 | 依据 |
|---|---|---|
| ① 取地址 odr-use 发射锚（采用） | `__attribute__((used))` 常量持 `&std::make_unique<SyntheticFocusGuard, int, PressFocusDiagnostics*>`，数据重定位保活强制弱定义外联发射 | 先例 kuaizhao15 kz15_um_find/kz15_up_reset 同机制；沙箱实测站 t 符号独立发射 |
| ② noinline 薄包装 | 弃 | 包装器无法精确落在官方名上，发射即净增 ours-extra（任务书预设排除条件） |

显式实例化路不经（jiaodian 批15 实验诊断 "does not refer to a function template"，
其 .md #14 登记）——取地址经显式模板实参直接**命名特化**，绕开该诊断。
锚落点=SFG 类定义后原批次14 登记 comments 处（IMPL 内，类型均可见，名字查找
与 PerformAction 站同域同结果）。

## 三、逐枚甄别表（1 枚）

| # | 官方符号（地址/字节） | 处置 | 证据 | 沙箱实测终态 |
|---|---|---|---|---|
| 1 | make_unique<(anon)::SyntheticFocusGuard, int, (anon)::(anon)::PressFocusDiagnostics*, 0>(int&&, PFD*&&) 0x42f34/92B | 机制①发射锚：`namespace { namespace shuangcan { __attribute__((used)) std::unique_ptr<SyntheticFocusGuard> (*const sc16_mu_guard2)(int&&, PressFocusDiagnostics*&&) = &std::make_unique<SyntheticFocusGuard, int, PressFocusDiagnostics *>; } }` | [S] 双侧调用形态/SDK 头（§一）；[T] 修后全链（§四） | **missing=0**（双侧完整 mangled 名 join 实测） |

## 四、完整链重测（沙箱 /tmp/batch16-shuangcan，修前→修后，全本会话实测）

1. 修前基线复测（nmdiff15.mjs v2 未改，仅输出路径重定向）：
   official-only **188 枚/49,704B**；ours-extra **237 枚/62,812B**——与任务书
   给定基线一致（未被并行域前移）。
2. 构建：python3 generate-mac-rebuilt.py 自报 **136 exports/136 implemented/
   0 placeholders** → node-gyp configure → make Release/ax_native_mac_rebuilt.node
   （0 error，23 条既有样式 warning）→ `node -e require(...)` 实测
   **Object.keys=136**。
3. 双侧 nm mangled 名 join（完整名逐字节，非 demangle 归一）：
   官方 0x42f34 t ↔ 我方 **0x2c18 t**——join=1，该名 official-only **→0**。
4. make_unique 族：双侧各 3 枚，严格 mangled 排序 diff **rc=0**（GhostGroup/
   `<int&>`/`<int,PFD*>` 同形同序）。
5. 尺寸：我方站 0x2c18→下一符号 0x2c74（PostChordHalfGlobal）=**92B**；官方
   0x42f34→0x42f90（ResolvedNullPromise）=**92B**——同尺寸。
6. canon v2 全量：official-only **188/49,704B → 187/49,612B**（−1 枚=本枚，
   −92B；std-template 面 56→55）；ours-extra **237/62,812B → 237/62,812B**。
   missing 逐行 diff=恰删 1 行（目标枚），零新增名；extra **canon 名级 diff
   rc=0 且 mangled 多重集级 diff rc=0**——0 净增 0 消失。
7. PerformAction 旧形态实录（新产物 otool -tV）：`0x39894 bl
   SyntheticFocusGuardC1Ei…` **保持**——单 TU -O3 调用站内联决策非符号面，
   不受锚影响；新站 0x2c18 **零 bl 调用者**，纯锚数据重定位保活（锚变量
   `__ZN12_GLOBAL__N_112_GLOBAL__N_19shuangcan14sc16_mu_guard2E`，s @0x90390，
   数据符号不入 canon t/T 度量面）。官方为多 TU 弱符号外联+ld 去重模型，调用
   形态差=单 TU 结构性（muban-batch13 块头注同源），符号面已归一。
8. 我方 t/T 总数 1190→1191（+1=本站，即 extra 零变动的另一面：新符号落入
   join 侧不进 extra 集）。

## 五、安全与行为验证

- 零行为改变：锚为常量数据重定位（取地址，不调用）；PerformAction 调用站
  指令序列未动（§四.7 旧形态保持）；136 导出面不变（require 实测同值）。
- 不真实注入/不碰剪贴板/不画窗截屏：本域无任何新执行路径；require 验收仅
  装载计数（批次15 同法）。

## 六、锚清单（shuangcan-batch16.py，1 op 按序唯一）

SC16-A-mu-guard2-anchor：SFG 类定义后批次14 登记 comments（4 行）→批次16
收口 comments+shuangcan ns 锚（used 函数指针常量，显式模板实参命名特化）。

## 七、演练记录（2026-11-22，/tmp/batch16-shuangcan/drill）

1. repo 生成器原件副本 → `python3 shuangcan-batch16.py g.py` → applied 1/1（rc=0）。
2. 与沙箱施工态生成器 `diff -q` **空**（逐字节一致，rc=0）。
3. 重复应用退 **3**；`--check` 已应用退 **0**；`--check` 未应用（repo 原件，
   锚 1/1 全命中）退 **0**。
4. drill 副本 generate 输出（补 data/ 与 src/ 后）与沙箱施工态输出 sha256
   **同值**：`3087294df85e01b1489e87f89e7cb9cb97e949fa224639d049fbc25809271820`，
   自报 136/136/0。

## 八、移交登记

- 整合员：合入本域（1 op 纯文本替换，锚带 4 行上下文）后升第八十六轮 sha
  钉扎；official-only 预期 **187**（本域 −1）；ours-extra 预期 **237** 不变。
- 并行域先合入致基线前移时：重验 `--check`（SC16-A 锚文本若被触碰即失配
  退 2）+ 复测本域枚仍双侧 join（nm 完整 mangled 名）即放行；本 op 不与
  jiaodian/kuaizhao15 域锚重叠（落点为批次14 登记 comments 原文，未被前批
  op 触碰）。
- 生成器改动均在沙箱副本施工，repo 生成器未触碰（本批两交付物=唯一写入：
  batches/shuangcan-batch16.py + 同名 .md）。
