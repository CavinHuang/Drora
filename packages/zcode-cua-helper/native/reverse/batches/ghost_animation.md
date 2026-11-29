# ghost 动画引擎域 —— 官方形态对照清单（2026-11-20）

取证对象：官方 `~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node`
（1,088,928 字节）vs 自建 `build/Release/ax_native_mac_rebuilt.node`。
方法：otool -tV 反汇编 `ghost_motion` 符号族全量 + `__const` 常量表字节直读
（adrp/ldr 指令手工解码复核）；行为对照=node 直调双 addon 时间轴探针
（/tmp/ghost-anim-probe，3-8ms 细采样，含 1e-13 级逐 tick 拟合与 17 位自检常量
零差验证）。补丁=本目录 `ghost_animation.py`（16 点锚替换，/tmp/ghost-animation-verify
副本演练：打补丁→重生成→node-gyp 编译→全套对照通过后定稿）。

## 0. 二进制符号/反汇编取证（[S] 层，地址=arm64 vaddr）

ghost_motion 符号族（nm 全量，源文件 `.../src/native/ghost_cursor.o`）：

| 符号 | 地址 | 解码结论 |
| --- | --- | --- |
| `CubicBezier::Make` | 0x70c48 | 存 4 控制点；弧长=Σ_{i=1..32}|B(min(i/32,1))−B(min((i−1)/32,1))| 参数均匀 32 段折线（imm 0x3FA0…=1/32、种子 i32 对 (1,2)@0xa5168、+4/lane×8 拍） |
| `CubicBezier::PointAt` | 0x70dd8 | t 钳 [0,1] 标准三次贝塞尔 |
| `CubicBezier::TangentAt` | 0x70e38 | 3(1−t)²(P1−P0)+6(1−t)t(P2−P1)+3t²(P3−P2) |
| `CubicBezier::HeadingAt` | 0x70e9c | atan2(切向 y, 切向 x) |
| `CubicBezier::SampleAtDistance` | 0x70f1c | u=clamp(d/弧长) 线性映射（非真实弧长重参数化）；弧长≤0 退化 pos=P3、heading=HeadingAt(0) |
| `BuildMotionBezier` | 0x71070 | dist=max(1,|Δ|)；n=单位法向；m=dist×0.25；t=(bias+1)/2；P1=from+Δ×0.3+n×(1−0.5t)m；P2=to−Δ×0.3+n×(0.5+0.5t)m |
| `SpeedAtFraction` | 0x7126c | f 钳 [0,1]；base=f<0.5?300:200；v=base+(900−base)·16f²(1−f)²；下限 base |
| `GlideSecondsPerPoint` | 0x712cc | 256 段中点法 ∫₀¹ df/speed（(i+0.5)/256、÷256） |
| `CursorMotion::MoveTo` | 0x7135c | 内联建贝塞尔+弧长；moving=1、progress=0、timeScale=maxGlide>0?max(natural/0.8,1):1（fmaxnm）、settling=0、第 3 参→+0xb8 |
| `CursorMotion::SnapTo` | 0x71654 | pos=(x,y)、heading=h、hasPos=1、moving→0、progress/timeScale=(0,1)（常量对 0xa5050）、settling=0 |
| `CursorMotion::Tick` | 0x71688 | 详见 §1 |
| `GhostMotionSelftest` | 0x6b3b8 | 自检场景（1/60 步进 tick、每 6 拍采样）——17 位常量验证锚 |
| `BeginDirectFeedback` | 0x63674 | ghostMove 管线（ghostMove NAPI= `b GhostShow` 统一入口：≥2 数字走本函数） |
| `BeginTrackedFeedback` | 0x6071c | ghostMoveTarget 管线（同 SnapTo/MoveTo 对 0x60854/0x6088c） |
| `PumpNSRunLoop` / `PumpNSRunLoopTimer` / `EnsureAppKitPump` / `StartAppKitPumpTimer` | 0x6dd18/0x6de38/0x5cefc/0x5d0c8 | 泵=**libuv**：uv_prepare（每次 loop 迭代排 NSApp 事件，≤64 件/次）+ uv_timer_start(cb, timeout=0, repeat=16ms)+uv_unref；timer 回调=每组（moving‖settling）Tick(**dt=0.016 常量**) + AttachGroupToScreen/UpdateGroupLayout；运行位短路（已启动不重启） |
| `HideGroup` | 0x62cac | 内含 uv_timer_stop ×2 → hide 冻结动画 |

`__const` 常量表 0xa50a0（MotionParams 全局，逐字段直读）：
handleA=0.3 / handleB=0.3 / curveAmount=0.25 / curveBias=0 / settleK=0.72 /
vmax=900 / base1=300 / base2=200 / maxGlide=0.8 / +0x48=44.0（后随涟漪时长表
(0.02,36)(0.024,29)(0.03,23)(0.038,18)(0.048,14)(0.06,10)(0.075,7)(0.095,…)，
属涟漪视觉域，本批未消费）。settle 弹簧：fmov #-20 与 imm 0xC079000000000000
（=−400.0，负整数补码编码）→ a=−14.4·v−288·x。终止阈值对 0xa5170=(2.0, 0.3)
——与行为实测不符（见限制清单 1）。MoveTo/SnapTo 第 3 参 imm
0xC002D97C7F3321D2=−3π/4=−2.356194490192345。

## 1. 状态机与数学总模型（[S]+[E] 交叉锁定）

**CursorMotion 布局**：+0x00 hasPos、+0x08 pos、+0x18 heading、+0x20 贝塞尔
（至 +0x68 内含 +0x40 弧长）、+0x68 moving、+0x70 progress（已走弧长 px）、
+0x78 timeScale、+0x80 settling、+0x88/+0x98/+0xa8 弹簧 delta/vel/base、
+0xb8 baseHeading。GhostGroup+0x50 起内嵌 → 组字段 +0xb8=moving、+0xd0=settling
（即泵 tick 条件=ghostState `animating` 的语义源）。

**Tick(dt)**（0x71688）：
- moving：L=max(弧长,1)；f=clamp(progress/L)；progress+=dt·timeScale·speed(f)；
  到达（progress≥L）：pos=贝塞尔终点（精确目标）、settling=1、弹簧 base=终点、
  delta=0、**初速 v0=speed(f)×0.5**（d9×d8(0.5)，不含 timeScale）沿
  (cos h, sin h)，h=终点切向角；未到：SampleAtDistance(progress) 取位。
- settling：h=dt/4，4 子步半隐式欧拉（a=−14.4·v−288·x；先更 v、再以新 v 更
  delta）；pos=base+delta；heading:=baseHeading；阈值内（见限制 1）回锚
  base、settling=0。

**管线**（move/moveTarget/ripple 成功路径）：EnsureInit → !hasPos→SnapTo(seed,
−3π/4)（seed=target−(140,140)+frame±2，批次3 四证）→ MoveTo(target, −3π/4) →
StartPumpTimer。既有位置再 move 不重置（`tbnz` 短路 SnapTo）→ 从当前位再滑。
hide → uv_timer_stop → 冻结（moving 保持 1）；再 move → 泵重启从冻结位续滑。

**17 位常量验证**（官方 ghostMotionSelftest 输出 vs 本引擎 Python 重算）：
- glideShortNatural=0.42968594716600361（chord 200：L=210.46110235648996×
  GPP）——**逐位零差**
- glideLongNatural=8.5937189433200736、glideLongScale=10.742148679150091
  （=natural/0.8，fmaxnm）——**逐位零差**
- glideLongElapsed=0.7999999999999996=96×(1/120) 浮点累加——**逐位零差**

## 2. 官方行为实测（时间轴，[E]）

| 场景 | 官方观测 |
| --- | --- |
| move(1000,800) 曲线 | 即读 (860,660)（seed）→ 逐 16ms 台阶收敛 → 274.6ms x=955.35 → ~443ms 到达 (1000,800) 精确 → **过冲** 1003.19 → 回摆 999.28 → 回弹 → 904ms 精确 (1000,800) 且 animating→false。全程 56 个 distinct 位置，确定性（复跑逐位同值） |
| move(618,514)（微距） | 3 拍到达；过冲 10.3px（v0=spd(f_last)·0.5≈438.6）；40 个弹簧拍后 716ms 精确终止 |
| moveTarget(1000,800,1,0) | 同管线滑翔（50ms 读数与 move 曲线 tick4 逐位一致）；shown 保持 false；收敛 (1000,800) |
| move 后 100ms hide | 位置冻结于 870.3574194994359,691.2950105415937（=曲线上该拍值逐位）、animating 仍 true；再 move(300,300) → 精确收敛、shown 重显 |
| 滑翔中二次 move | 即读=当前位（不重置）；二次滑翔从当前位起；终态精确 |
| 长期 idle（11s） | idleAlpha/occlusionAlpha/feedbackAlpha 恒 1、shown 恒 true（探针环境无衰减） |

## 3. 实现映射（补丁 16 点，全部进生成器 5g/5h 段）

1. `#include <uv.h>`（泵用）。
2. 引擎块：GmVec2/GmCubicBezier（Make 弧长 32 段）/GmMotionParams（0xa50a0 全表）
   /GmSpeedAtFraction/GmGlideSecondsPerPoint/GmCursorMotion（SnapTo/MoveTo/Tick
   逐指令复刻，含 settle 弹簧与到达转场）。
3-4. GhostGroup 删 animating/hasXY/x/y 字段 → 内嵌 `GmCursorMotion motion`。
5. GhostPlaceDefaultShown：静态放置 → GhostMotionBeginGlide（显形态字段不变）。
6. moveTarget 种子块 → 同管线（shown=false 等形态字段不变）。
7. ghostHide += GhostStopPumpTimer。
8-10. animating/x/y 读数改 motion 派生（组与顶层同源）。
11-12. 四处 animating=false 赋值删除；EnsureInit 位置重置=motion 归零。
13. 泵块：uv_timer(0,16)+uv_unref、StartPumpTimer（运行位短路）/StopPumpTimer、
   GhostMotionBeginGlide（seed+SnapTo+MoveTo+StartPumpTimer）。
14. move/ripple 调用点传 env。15. 头注释补 5h。16. 残留校验。

## 4. 验收记录（/tmp/ghost-animation-verify 演练，2026-11-20）

| 检查 | 命令（摘要） | 结果 |
| --- | --- | --- |
| 补丁锚命中 | `python3 batches/ghost_animation.py /tmp/ghost-animation-verify/generate-mac-rebuilt.py` | 16 点全中（A11=4 处、A14=2 处），退出 0；重复应用=退出 2 |
| 重生成 | `python3 generate-mac-rebuilt.py` | 136 exports/136 implemented/0 placeholders |
| 编译 | node-gyp configure+build（ax_native_mac_rebuilt） | 成功；5 条警告=批次3 前 3 条（43/53/63 行 unused）+2 条他域既有（866 elements 变量、4403 PiP ctor 序），均不在本补丁段 |
| 滑翔曲线 | probe3.mjs 3ms 细采样双 addon | 官方 56 值；自建捕获 55/56（漏采=采样相位）且**全部值按序逐位命中官方序列（<1e-9）**；调试输出证实自建发射全部 56 值（第 54 拍 (1000.104083198,800.024019200) 与官方逐位同、vmag=2.940942926 处终止） |
| 确定性 | 自建复跑两次 distinct 序列 | 逐位相同 |
| moveTarget/hide/抢占/微距 | probe1/2/4 双 addon | 终态/冻结位**逐位相等**（hide 冻结 870.3574194994359 双侧同）；中途读数差≤1 拍（16ms 相位） |
| hide→move 恢复 | probe4.mjs | 双侧全等（冻结位/续滑终态 (300,300)/shown/alphas） |
| 长期 idle | probe3.mjs idle 11s | 双侧 alphas 恒 1、终态全等 |
| 压力 | 5×move 间隔 120ms | 终态双侧全等 (700,500,anim:false,gen:2)；自检三件套 JSON 长度 1347/207/901 双侧同 |
| 批次3 回归 | ghost-parity.mjs（70 点） | **eq=70 FAIL=0 animOnly=0** |
| 批次3 时域 | ghost-probe2.mjs 深比较 | **DIFF=0**（批次3 为 5 处收敛差异——本次归零） |
| 批次3 其余 | ghost-probe.mjs / probe8 / probe9 / probe10×11 段 | 全部零差异/逐段全等 |

## 5. 限制清单（如实）

1. **settle 终止阈值静态/行为矛盾**：二进制常量 0xa5170=(2.0,0.3) 且
   fcmgt/zip/xtn/and/tbz 指令链手工解码复核无疑，但三场景（56/35/45 步）行为
   实测把有效速度阈值钉在 (2.94, 3.61]（终止拍 |vel|∈{2.941,2.844,2.454}、
   前拍∈{4.133,4.639,3.610}；T=3.0 时 45 步场景全序列 1.1e-13 逐位复现，
   T=2.0/4.0 各差一拍）。实现取行为值 3.0 并在代码注明；静态读数无法调和的
   原因未明（候选：比较操作数另有未被识别的缩放/另有第二终止点未定位）。
   T∈(2.94,3.61] 内取值在全部已观测场景行为不可区分。
2. **首拍相位差 ~1 拍**：自建 uv_timer timeout=0 首拍即发（~8ms 可见），官方
   首拍可见于 ~16-24ms（疑 uv_prepare 的 NSApp 排空拖慢 loop 迭代）。未复刻
   uv_prepare（自建无 NSApp 事件可排）；影响=墙钟相位 ±16ms，位置序列本身
   逐位一致；探针 3-8ms 采样下偶尔漏采一档中间值（55/56 捕获）。
3. **idle 衰减未实现**：官方探针环境 11s 内三 alpha 恒 1（BeginGroupIdleFade
   疑需真实窗口/渲染激活）；双侧行为一致故不实现，真机渲染路径待 P6。
4. **渲染层未实现**：AttachGroupToScreen/UpdateGroupLayout/ApplyGroupAlpha 的
   NSWindow/CALayer 路径自建无窗口省略（ghostState 不可观测差）；涟漪时长表
   (0.02,36)…(0.095,…) 未消费（涟漪视觉域，ripples 计数已对齐）。
5. **FMA 舍入**：自建 C++ 编译器默认 -ffp-contract 与官方逐指令舍入可能微差；
   实测全部捕获值 <1e-9 一致，未见影响。
6. turnEnd/removeSession 对泵与动画的作用未单独取证（状态形态已由批次3 套件
   覆盖全等）。
