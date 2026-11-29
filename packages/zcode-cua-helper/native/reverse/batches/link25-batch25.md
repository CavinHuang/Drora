# link25 链接完整性修复批（批次 25，2026-11-23）——link25-batch25.md

## 一、怎么发现的
扩展矩阵（parity/，按生成物源码里的真实签名重写的 B 层）首次让「合法形态」的 `dragToPid` 与后台输入 Async 族真正跑起来，抓到我方两条**稳定崩溃**路径（官方正常）：
- `B/dragToPid/content-left|shift|middle`：`dragToPid(pid, x1,y1,x2,y2, button)` → SIGSEGV，`pc = 0x0`。
- `B/bg/session-mouseDownUp`：后台会话内 `mouseDownToWindowDetailedAsync` 之后的 `mouseUpToWindowAsync` → libuv-worker 线程 SIGSEGV，`pc = 0x0`。

之前的 B 层用例实参形态取自接口声明（d.ts），与真实签名不符（`dragToPid` 缺第 6 位 button、后台族缺 ParseWindowTarget 四参），双侧都在同一个 TypeError/`invalid_target` 上「一致」——崩溃路径从未被执行。

## 二、根因（[S] nm -m 实证）
`pc = 0` = 调用了运行时为 NULL 的符号。lldb 必须用「正常启动 → 附加」的方式取证（lldb 启动的进程拿不到辅助功能信任，`begin` 直接 `accessibility_untrusted`）：

```
xcrun lldb --batch -p <pid> -o continue -k "register read lr" -k "bt 20" -k detach -k quit
  drag:     lr = … ax_native_mac.node`(anonymous namespace)::DragToPid(…) + 1408 at ax_macos.mm:7908
  mouseup:  lr = … BackgroundInputWorker::Execute() + 196 [inlined] RunMouseUp() + 76
```
两处返回地址都落在调 `PostToPidMouseEventMod` 的 `bl` 上。`nm -m` 对照：

```
00000000000090d0 (__TEXT,__text) external __Z22PostToPidMouseEventModi11CGEventType7CGPointij     ← 定义：…, uint32_t modFlags
                 (undefined) external __Z22PostToPidMouseEventModi11CGEventType7CGPointiy         ← 调用方引用：…, uint64_t flags（共享头声明）
                 (undefined) external __ZN12_GLOBAL__N_134ZCodePostKeyboardEventToWindowImplEP9__CGEventij
```

1. 共享头 `ax_native_shared.h` 声明 `PostToPidMouseEventMod(…, uint64_t flags)`，定义是 `(…, uint32_t modFlags)`：C++ 名修饰不同（`j` vs `y`）→ 两个符号；调用方引用的那个从未定义，被 node addon 常规的 `-undefined dynamic_lookup` 静默放行，运行时 dlsym 查不到 → NULL。
2. `ZCodePostKeyboardEventToWindowImpl`：`ax_macos.mm` 里只有带 `static` 的前向声明（位于匿名 ns 内），没有定义；真定义是 `background_input_macos.mm` 匿名 ns 内的局部符号（`t`，跨 TU 不可见）→ 调用点引用一个未定义的外部符号。窗口定向键盘路径（`PostKeyEventToPid` 在 windowId≠0 时）一旦走到即调 NULL。

对照：官方产物「dynamically looked up」的内部 `__Z` 符号数 = **0**；我方修前 = 2。

## 三、修改（batches/link25-batch25.py，7 op）
| op | 位置 | 修改 |
|---|---|---|
| L25-1 | 共享头发射段 | `uint64_t flags` → `uint32_t flags`（与定义一致） |
| L25-1b | 共享头发射段 | 补声明 `bool ZCodePostKeyboardEventToWindow(CGEventRef, int32_t, uint32_t);` |
| L25-2 | ax_macos.mm | 悬空的 `static` 前向声明 → 说明注释 |
| L25-3..6 | ax_macos.mm | 5 个调用点 `ZCodePostKeyboardEventToWindowImpl(…)` → `ZCodePostKeyboardEventToWindow(…)`（bg TU 匿名 ns 闭合后的全局 T 包装；官方同名符号 @0x525f8） |

试错记录（供后来者）：给匿名 ns 内的定义去 `static`、再加 `__attribute__((used))` 都不行——匿名 ns 成员发射为局部符号（`t`），跨 TU 引用仍解析不到；正解是走已有的全局 T 包装。

## 四、验证
- `generate-mac-rebuilt.py --verify`：7 文件门全绿，136 导出。
- 构建：make rc=0、0 error，产物 1,057,864B。
- 链接门禁 `parity/linkgate.mjs`：动态查找符号 100（系统 98 / 内部 **2**）→ 98（系统 98 / 内部 **0**）。
- 崩溃复现（lldb 附加，受控测试靶）：`dragToPid` → `true`、存活；`mouseUp` 路径同符号，随 dragToPid 一并修复（矩阵复测见批次 25 整合轮）。
- PiP 的显示链 NULL 队列崩溃是另一根因（采集队列晚于 CVDisplayLinkStart 初始化），归 pip25 域。

## 五、新增门禁
`parity/linkgate.mjs <.node>`：`nm -m` 里不得有「dynamically looked up」的内部 `__Z` 符号（系统符号 CA*/Sec*/TIS*/audit_token_*/kCA* 等属正常形态，官方亦有 73 个）。建议并入 mac 产物验收链（待整合轮落位）。

## 六、诚实登记
- 本批只修链接完整性，不改任何注入事件的编舞/门序；`dragToPid` 与官方的事件级差异由 input25 域对照。
- `native/ax_native_mac.node` 与 sha 常量在批次 25 整合轮统一升。
