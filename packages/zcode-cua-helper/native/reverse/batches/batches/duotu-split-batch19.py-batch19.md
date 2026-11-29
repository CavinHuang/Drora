# 多 TU 拆分域（批次 19 duotu-split，灰度三步，2026-11-22）——duotu-split-batch19.py-batch19.md

补丁=同目录 `duotu-split-batch19.py-batch19.py`（三锚：生成器 writer 尾区整替 +
`import re` 增补 + binding.gyp 主目标 sources；anchor+--check+--rollback 可逆）。
repo 生产文件由整合员统一应用；沙箱演练=本会话 `/tmp/batch19-duotu`（镜像深度
`packages/zcode-cua-helper/native/reverse`，node_modules 经仓库根 symlink 解析
binding.gyp 相对 include）。

## 一、改动面清单

| 目标 | 批前（现状基线，本会话实测） | 批后 |
|---|---|---|
| `generate-mac-rebuilt.py` writer | 双 writer（:21703-21704 dst/out+dst_arc/out_arc）+双文件 --verify 门（:21734-21744） | `_duotu_split(out)` 标记切分 → 6 产物文件（4 官方名 TU+header+waitstate ARC TU）；`--verify`=N 文件循环比对门（6 文件，含 waitstate——原双文件门语义全量保留） |
| 生成产物 | `src/ax_native_mac.mm`（单域 1,192,998B）+`src/ax_native_mac_waitstate_arc.mm` | `src/ax_macos.mm`+`src/background_input_macos.mm`+`src/ghost_cursor.mm`+`src/pip_window.mm`+`src/ax_native_shared.h`+waitstate ARC TU（旧 `ax_native_mac.mm` 生成时退役 unlink） |
| `binding.gyp` | 三 target（win+waitstate_arc 静态库+rebuilt 单 source） | rebuilt 主目标 4 source（官方名 TU）+waitstate_arc 依赖不变（win target 不动） |
| C-ABI 缝 | 0 枚（`nm` 我方 `_ghost_*` 仅 `_background_input_ms_since_focus_end_for_pid` 1 枚 C 面） | **9 枚 materialize**：`_ghost_cursor_{enabled,request_session,window_id,move_to,move_to_target,move_to_target_session,click_ripple,click_ripple_target,click_ripple_target_session}` 全 T（官方同构名，nm 终态 9/9 在位，official-only missing 0 命中） |
| TU 归属落位 | 全部单 TU | PublishGhostMove/Click→background_input TU（官方 0x5c884/0x5cc74）；OptionalGhostTarget*/PublishGhost*ForTarget 回主 TU ax_macos（官方 0x4dd74/0x4dfa4/0x4e3ec/0x3e530，c2-deep 前置声明 static 形态复原）；ghost 域模板钉扎面（vector<GhostScreenWindow> 0x6eba4/__split_buffer<GhostProbeEntry> 0x6ff18/vector<GhostProbeEntry> 0x6ff7c/vector<GhostWindowOwner> 0x6ff88/GhostGroup 家族 0x5de6c/0x5e6d0/0x70134）自 kz15/muban2/muban13 块迁 ghost TU；gongren14 ghost 族（GhostVisibilityProbe）拆 ghost TU（`#if defined(GONGREN_BLOCK_SELFTEST)` 守卫声明外调，产面零代码） |

### 跨 TU 共享面（src/ax_native_shared.h，生成物）
公共 include 块（各 TU 同文，纯声明零成本）+ C-ABI 9 枚 extern "C" 声明 +
注册 helper 面（RegisterGhostCursor/RegisterBackgroundInput/RegisterPip）+
waitstate 桥声明（`_dengdai_waitstate_bridge`）+ 主 TU 助手外联面
（CgWindowNameForId/CuaEventSource/ClockUptimeNanos/BundleMatches/ResolveBool/
ResolvedBoolPromise/LivePidMatchesExpectedBundle/LiveFrontmostPid/ReadFrontmostPid/
PointToJs/FrontmostPid/CursorPoint/ButtonForString/ModifierFlags/PostPreparedToPid/
PostToPidMouseEventMod/BoundsArray/Mac_setCpsActivationDisabled/
_AXUIElementGetWindow/g_cpsActivationDisabled）+ 共享类型 PreparedMousePair。
**主 TU 助手外联面实现=「A 段物理提升」**：anon ns 内去 static 仍内部链接
（dlopen flat-namespace 实测 `_g_cpsActivationDisabled` 缺失）——定义自匿名
ns 段切出重插 A 段闭合后（提升区带 `[duotu19-步2]` 注）。官方形态=各 TU 自持
局部 t 形——本批先以外联 C++ 面承载，v2.1 基线登记形态差（收敛面移交
face3 SDK 钉扎后）。

### TU 边界（官方归属证据=本会话 nm 双侧地址区间实测）
官方 `__GLOBAL__sub_I` 4 枚地址=分区界：ax_macos [0x13e8,0x522c8)、
bg_input [0x522c8,0x5ccfc)、ghost [0x5ccfc,0x70b9c)、pip [0x70b9c,0x92954)、
window_event_mask（0x92a38 CuaCopy+0x92b90 WindowEventMask λ，无 sub_I）。
我方切分按域段标记+官方归属回迁（TestProjectionRect/FrameContentProjection/
ComputeFrameContentProjection 官方 0x43f1c/0x40cf0 落 ax_macos 回主 TU；
PeerCodeSigningSummary 0x27f8 回主 TU；PipLiveNativeTestHooksEnabled def 回主 TU
（pip TU 用私有微助手同文副本，per-call getenv 语义双侧一致））。
已知组成分歧（登记，非门禁面）：5i-1 的 FrontmostPid/PointToJs/CursorPoint
官方落 bg_input，我方物理留主 TU（经 header 外联消费）；bg span 内 ax 键盘/
drag 族（0x17898/0x1c598/0x1edd4 官方落 ax_macos）两子段留主 TU——Init 直注
15 键零跨 TU NAPI 引用。

## 二、【受阻登记】window_event_mask_macos TU 迁移（diags 1-9）

**硬约束背景**：官方 4 枚 `__GLOBAL__sub_I` 无 window_event_mask_macos.mm——
该 TU 不得产生静态初始化器（5≠4 禁）。
**受阻事实**：CuaCopyWindowAcceptsLeftMouseDown（该 TU 官方唯一实体，0x92a38 T）
定义置于任何独立 .o（本会话九变体实测：主目标内独立 source/静态库 target/
任意链接序（首/末）/含/不含 Sl 壳/极简 include/去 `used` 旗/消费面随迁（编译
级联弃））均触发 `ScreenCaptureProbeWindows` 内 `napi_set_named_property`
SEGV：EXC_BAD_ACCESS KERN_INVALID_ADDRESS 0x2b8，帧=napi→V8
Map::TransitionToDataProperty←Set<Napi::Boolean>←ScreenCaptureProbeWindows+0x7ac
（crash report 存档 `~/Library/Logs/DiagnosticReports/node-2026-11-22-18*.ips`）。
**对照实证**：同码留主 TU（diag-2/diag-6）实测无恙；wem.o 独立链接（wemtest.c
直调 CuaCopy(1604)）实测亦无恙（ret=1）。根因未及定位=[I] 工具链面移交。
**本批处置**：CuaCopy+Sl 壳留主 TU 承载（官方归属面登记分歧）；硬约束以
「window_event_mask 无实体=无初始化器」形态满足——终态 `__GLOBAL__sub_I`
恰 4 枚且与官方**逐字一致**（nm 实测：ax_macos.mm/background_input_macos.mm/
ghost_cursor.mm/pip_window.mm）。第 6 TU waitstate_arc 过渡保持（官方无此 TU，
无 sub_I；其 TU 边界 ours-extra 逐枚归因见 §四 v2.1 登记；解散归 face4 末域批）。

## 三、行为等价验证（沙箱 /tmp/batch19-duotu，全本会话实跑）

| 门 | 命令（实跑） | 结果 |
|---|---|---|
| 构建 | `node-gyp configure`+`make -C build ax_native_mac_rebuilt` | 0 error，SOLINK 产物 971,432B（终态重建后同） |
| 导出双源 | 生成器自报+`require(...)` Object.keys | **136/136**（136 exports, 136 implemented, 0 placeholders；N 文件门=6 文件 verify OK） |
| 生成幂等 | `generate-mac-rebuilt.py --verify`（生成两跑） | 6 文件 LF 规范化逐字节一致（含 waitstate ARC TU——原半个门未丢） |
| 探针同刻三重证伪 | `node probe-matrix-v2.mjs <repo 产物|沙箱产物> 650` 背靠背双跑×3 轮 | 键集双侧零不对称；值差仅 `G2/captureApp`（Finder 桌面图标 bounds 漂移）——**对照实证**：repo 产物自比（bF3 vs bF4）同差同键=纯环境噪声；其余全键净差 0。步 1 中间态曾全键净差 0（同刻首轮） |
| __GLOBAL__sub_I 对帐 | `nm -arch arm64 \| grep __GLOBAL__sub_I` | 我方 4 枚=官方 4 枚**逐字同名**（步 1 中间态=2 枚含 `__GLOBAL__sub_I_ghost_cursor.mm` 对官方 1 枚✓） |
| C-ABI 对帐 | `nm \| grep ' T _ghost_cursor'` | 9/9；`grep -c ' _ghost_cursor_enabled' missing.txt`=0（全命中） |
| E2E 受控 26 例 | `node /tmp/batch19-duotu/run-e2e-26.mjs <addon>`（批次 9 形态复原：自开 cua-e2e-target 测试窗+AXLabel 定位 findElement+注入读回；键盘 22（/tmp/kb-e2e-run.mjs 原案逐字）+鼠标/AX 4（/tmp/final-e2e.mjs 原案）；无剪贴板用例） | 解锁后实跑：**24/26 SAME**；2 DIFF（P2-press-return/P12-press-escape，官方 true/我方 false，双侧读回同空）。**双盲 A/B**：repo 批前产物同跑=**同 24/26+同 2 DIFF 清单**（复跑稳定）→ 本批 E2E 零回归；2 枚=先在缺口（本会话环境形态下官方-我方差，登记移交输入域；批次 9 的 26/26 记录为彼时会话态）。绝不碰用户窗口/剪贴板 ✓ |
| 幂等/回滚全周期 | 见 §五 | check0/apply0/reapply3/check0/rollback0/reapply0 |

## 四、canon v2/v2.1 双基线登记（步 3）

- **nmdiff19（canon v2.1）**=冻结件 `/tmp/batch15-inventory/nmdiff15.mjs`（6,451B
  本会话在位实测）面内拷贝+两点扩展：①`__GLOBAL__sub_I` 文件名族归一
  （`__GLOBAL__sub_I_.*\.mm`→`__GLOBAL__sub_I_MM`，防御性——本批双侧文件名
  逐字一致时为空操作）；②byref `.NNN` 序号归一开关 `--byref-norm`（默认关，
  `.\d{2,4}$`→`.NNN`，仅供 face3 SDK 钉扎后的逼近迭代度量——byref16 §三禁令
  维持：禁垫 688 假块）。输出目录 `--out` 参数化（默认 /tmp/batch19-duotu，
  不覆写冻结件）。工具=沙箱资产 `/tmp/batch19-duotu/nmdiff19.mjs`（非 repo 件）。
- **双基线实测**（官方基准只读）：
  - 批前（v2 冻结口径，账簿 151 豁免态）：official-only 179/48,908B、ours-extra 230/62,848B；
  - **批后终态**：v2 与 v2.1 同数（文件名逐字一致+无 byref 交错=扩展空操作实证）：
    **official-only 205/80,516B、ours-extra 301/89,340B**。
  - 可比性登记：+26 official-side=外联提升后官方 t 形对应面显形+bg/pip 域组成
    分歧（frontmost/point 族官方 bg 侧 t 实体仍缺）；+71 extra=外联 C++ 面
    （官方自持 t 形差）+TU 级重发射面。c-abi 桶 46→37（本批 9 枚回收）、
    multiTU 桶 10 枚中 sub_I 族回收（`__GLOBAL__sub_I_ax_native_mac.mm` extra
    消失）。v2.1 基线=后续面（c-abi 余 37+外联面形态收敛）施工起点。
- **byref 6 枚落点**（.689/.690/.723/.724/.731/.732，一次性构建实测）：终态
  产物 `nm | grep Block_byref`=**0 枚**（extra 侧同 0）——未做逼近（按任务书
  移交 face3 SDK 钉扎之后；`--byref-norm` 开关本批实测为空操作面）。

## 五、补丁演练（全周期实跑，idem 沙箱=/tmp/batch19-duotu/idem）

```
--check（批前）     → check OK: 批前形态（双锚就绪，未应用）  exit 0
apply               → applied: writer+N 文件门+import re+4 source  exit 0
二次应用            → 已应用（证人 [DUOTU19-APPLIED] 在位）    exit 3
--check（批后）     → check OK: 证人在位，双目标批后形态       exit 0
--rollback          → 回批前形态+清退拆分产物；generate 实跑=
                      「generated …ax_native_mac.mm + ARC TU…」双 writer 形态
                      +双文件 --verify 绿（回退终点=评审纠正后的真实形态✓）    exit 0
reapply             → exit 0；生成 6 TU+--verify 绿+构建 0 error+136 导出+4 sub_I
```

## 六、回滚说明

`--rollback` 双锚（GEN_OLD/GEN_NEW+IMP+GYP）反向应用；生成器回双 writer/三
target/双文件 --verify 现状；`src/` 拆分产物（4 TU+header）清退、旧
`ax_native_mac.mm` 由回退后生成器重建。产物回 960,776B（sha 8faae0a6… 钉扎
`packages/zcode-cua-helper/build-cua-helper-app.mjs` :480-486 区本会话实测在位
——repo 产物本批未动，整合员应用重构建后重钉）。

## 七、边界与移交（如实）

1. window_event_mask TU 受阻（§二）——工具链面根因移交，复现/对照资产在
   /tmp/batch19-duotu（xp1/w1/w2/w3/reverse diag 系列+wemtest.c）。
2. 主 TU 助手外联面形态差（T vs 官方 t）+bg/pip 域组成分歧（§一）——face3
   SDK 钉扎后收敛面（per-TU 自持副本化）。
3. E2E 2 枚先在缺口（P2/P12，双盲 A/B 实证非本批引入）——输入域登记。
4. canon v2.1 基线（205/301）=后续 c-abi 余 37 枚+形态收敛的度量起点。
5. 沙箱构建 sha 与 repo 产物不同（镜像路径 DWARF 嵌入差，尺寸门不受影响——
   探针/导出/行为门为准）。
