# 批次 25 · PiP 手势处理器整函数还原 + 主动 tap + stop latch 单调计数

日期：2026-11-25。执行者：主会话。补丁：`batches/pipgesture25-batch25.py`（12 op，anchor replace，
`--check` 三态）。逐地址的官方证据在补丁 docstring 与各 op 行内注释，本文只列结论、修前修后与验证。

用户裁定（2026-11-25）：「一，按你的推荐来」——推荐是按官方整函数还原，含主动 tap。同批另一条裁定
「二，按官方的来」：`ghostMove(NaN,…)` 两侧同崩，保持同崩、不加守卫。

## 一、差距

`-[ZcPipController handleInteractionEventType:event:]`（官方 0x796c4，1,133 条）我方只有一部分：tap 是
`kCGEventTapOptionListenOnly`、掩码缺 `moved`、回调恒透传；没有合成握手的 matched 判定，也没有手势源记录
（官方 +0x578..+0x598：世代、底层窗、是否可信合成、源 pid、userData、匹配到的预约 userData）。官方建的是
主动 tap（`options=0`、掩码 `0x66`），只吞三类事件：① 本进程发出且 userData>0 的合成事件（PiP 握手）；
② 真实用户落在已提交面板上的 down 及其 dragged/up；③ 关闭热区上的真实 down。

stop latch（官方 0xbc6c0）全二进制 14 处访问都是 64 位，写入点全是 `ldaddal 1`；我方是 `uint8` 且两处
写「置 1」——第二次 stop 不改变值，捕获旧值的 `VerifiedPipStartWorker` 会漏检。

**推荐理由的勘正**：提这项时写的理由是「ListenOnly 恒透传 = 用户拖面板时点穿到底层窗口（功能缺陷）」。与实测
不符（§三之二）：事件落在面板窗口自身，不会跨窗。本补丁的价值是结构保真，不是修一个可见缺陷。

## 二、修改（12 op）

| op | 内容 |
|---|---|
| PG25-1 | ivar：`+0x16a` 手势期屏快照位、`+0x170` 屏族快照（0x400B）、`+0x570` 屏数、`+0x598` 匹配到的预约 userData |
| PG25-2 / 12 | `g_pipStopLatch` → `atomic<uint64_t>`；注释勘正 |
| PG25-3 | `PipDismissPanel` 官方形（主线程断言、键取 presentationWindowId、登记去重、stop latch +1、stop、出栈、日志） |
| PG25-4 | `handleInteractionEventType:event:` 整函数重写 + 主队列 stop 块助手 `PipStopAndRemoveIfStacked` |
| PG25-5 | `PipInteractionEventCallback` 把处理器返回值作为回调返回值（NULL = 吞） |
| PG25-6 | tap 创建：`kCGEventTapOptionDefault`、掩码补 `kCGEventMouseMoved` |
| PG25-7 | `applyQueuedInteractionForGeneration:visibilityEpoch:`：手势期取手势屏快照，否则取提交快照 |
| PG25-8 / 9 | `stopInteractionMonitor` 与排空截止块清 `+0x16a` / `+0x598` |
| PG25-10 / 11 | `PipStop` 与 0x907d0 站点：stop latch `fetch_add(1, acq_rel)` |

## 三、一处读反（已勘正）

up 支收尾官方是 `0x7a190 tbz w22(+0x169),#0 → 0x7a1e8`：**不在排空中**跳到 0x7a1e8——交接面非空则
`publishInteractionReleaseOwnershipAtPoint:…`、主队列 `refreshInteractionOwnershipSampleAfterDrag`，
状态与世代都不动；排空中才落空到 0x7a194（`+0x100=0`、世代 +1）。第一版把两支读反，等于每做完一次手势
就把交互监控退役。表现：一次拖拽后 `pipIsInteractionReady` 变 false、第二次拖拽不跟随，官方两处都是 true。

| 构建 | sha256 前缀 | 大小 | tap-foreign（我方） |
|---|---|---:|---|
| 读反版 | `11b9bf54` | 1,072,952B | `dragMoved` 40 ✓；`readyAfterDrag` **false**；`drag2Moved` **0**；`readyAfterDrag2` false |
| 勘正版 | `cd786a3e` | 1,072,952B | `dragMoved` 40 ✓；`readyAfterDrag` true；`drag2Moved` 40；`readyAfterDrag2` true |

官方两次都是：40 / true / 40 / true。勘正版调试日志也与官方逐行同形（见 §五）。

## 三之二、修前产物同用例对照

修前定版产物 `c3e96a8e`（备份 `/tmp/cua-parity/ax_native_mac.node.c3e96a8e`）跑同一套用例
（`/tmp/cua-parity/runs/tap-before2`，面板落在主屏）：三例同样全 `same`——

| 场景 | 官方 | 修前产物 `c3e96a8e` |
|---|---|---|
| 关闭热区真实点击 | running=false、底层靶无事件 | 同 |
| 真实拖拽 40pt / 第二次拖拽 | 40 / 40，底层靶无事件，监控始终就绪 | 同 |
| 面板外真实点击 | 透传到底层靶 down/up | 同 |
| 宿主 `clickAtPoint` 面板中心 | **false**，底层靶无事件，监控仍就绪 | 同 |

也就是说这三例分辨不出修前修后：旧稿靠面板自身视图接收事件并驱动拖拽，结果与官方相同。用例的作用是①把还原
稿钉在官方值上，②抓出读反的中间版。修前已有的缺口在用例够不到的分支里（§六第一行），这些只有 [S]。

面板中心那一步在主屏上两侧都是 false（副屏上两侧都是 true）：主屏上有通知中心的全屏覆盖窗压在面板之上，
握手采样确认不了「面板是该点最前窗口」，于是不接管。两侧同值，属环境相关行为，不是差异。

## 四、仪器勘正（验证过程中查出的五条，都记进用例注释）

tap 用例靠「垫在面板正下方的受控测试靶」观测吞/透传。第一版底层靶收不到任何事件，逐条查下来是仪器问题：

1. **`--pos` 只是请求值**：`NSWindow` 初始化会改写 frame。实测主屏 x∈[1150,1960] 整体左移 1120pt，越副屏
   右缘夹回；一次 y=1100 下移 832pt。几何必须从窗口服务器读回（等出场缩放动画走完，连续两次读数相同）。
2. **「面板外」点位在屏外**：PiP 默认位是副屏右上、贴屏幕右缘，「面板右缘 + 50」已超出 5120。改为在
   底层靶 content 内、离面板与边缘各留余量的竖条/横条里取点。
3. **首击不投递**：`open -g` 起的底层靶是非活跃 app，内容视图默认不接首击，两侧的「面板外点击」都记成空。
   测试靶 v3.5：`--plain` 下 `acceptsFirstMouse` 返回 true。
4. **层级**：底层靶 v3.4 用 `.floating`，与面板同层——被点击激活后同层排到面板之上，第二次拖面板就变成点在
   底层靶上。v3.5 降到 `.normal`，面板恒在其上。
5. **落点核验**：面板正下方实测是用户自己的窗口（当时是一个远程桌面应用的窗口）。`CGEventCreate(NULL)` 不带窗口字段
   91/92、pyobjc 没有可用的命中测试，改用窗口服务器 z 序：目标点除光标窗口外最前必须恰是指定 pid；最前是
   面板时第二层必须是底层靶。核验不过不投递（两侧同样记 `guard-skip`）。用例收尾把光标放回原处。

另有两处归桶伪差：`-0` 与 `0`、面板 1–3pt 抖动跨 5pt 桶线。改 10pt 桶并把 `-0` 归 0。

## 五、验证（勘正版 `cd786a3e`，2026-11-25 解锁空闲屏）

构建：generate --verify 7 TUs / 136 导出 / 0 占位；node-gyp rc=0、0 error；`parity/linkgate.mjs` 动态查找
符号 98（系统 98 / 内部 0）；`tools/probe-ax-native.mjs` 136 PROBE OK；`tools/check-ax-native-interface.mjs`
136 一致；`tools/check-native-link-integrity.mjs` 内部 0。

| 用例（`/tmp/cua-parity/runs/tap5`，两侧逐值 exact） | 官方 | 我方 |
|---|---|---|
| `tap-hotzone`：面板就绪后真实点击关闭热区 | 面板 running=false、底层靶无事件 | 同 |
| `tap-foreign` ①：真实拖拽 40pt | 面板位移 40、底层靶无事件、监控仍就绪 | 同 |
| `tap-foreign` ②：真实点击面板外 | 透传到底层靶 down/up | 同 |
| `tap-foreign` ③：第二次拖拽 | 面板再位移 40、底层靶无事件、监控仍就绪 | 同 |
| `tap-synthetic` ①：宿主 `clickAtPoint` 面板中心 | 返回 true、底层靶无事件、监控仍就绪 | 同 |
| `tap-synthetic` ②：宿主点面板外 | 返回 true、透传到底层靶 down/up | 同 |

结果：3 例全 `same`。`tap4`（仪器修好、归桶未修）三例语义已全同，两例因伪差判 `stable`。

`probe-pipdrag.cjs`（两轮真实拖拽 + 就绪时间线，`ZCODE_CUA_PIP_DEBUG=1`）：两侧就绪时间线全程 `T`，面板各
位移 −40；调试日志剔除时间戳/窗号/耗时/采样行后 13 行对 13 行逐行一致——两次手势都是
`promoted by pointer-down` → `drag apply wait≈183ms delta=(-40,0)` → `post-drag reseed … visible=1`。

## 六、诚实登记

- **修前产物在这三例上本就与官方同值**（§三之二）：本补丁没有可演示的用户可见修前缺陷。
- **只有 [S] 的路径**：面板上双击（`activateTargetForDoubleClick`）、tap 被用户输入/超时失活后的排空截止
  （-1/-2 两支）、合成握手被拒（REJECTED 两段诊断）、`leads`（事件窗口号为 0）、拖拽后的交接发布与归属
  刷新、跨屏。这些按反汇编还原，没有运行时对照。
- 主动 tap 需要辅助功能信任才能建；未授权态下 tap 不可建走的是既有的「主队列 fail」死信分支，本批未在
  未授权态复测 PiP。
