# 批次 26 · 后台窗口输入的会话占用门范围勘正（G39）

日期：2026-11-26。执行者：主会话。补丁：`batches/bgsess26-batch26.py`（4 op，anchor replace，`--check` 三态）。
逐地址的官方证据在补丁 docstring 与 op 行内注释，本文只列发现过程、修前修后与验证。

## 一、怎么发现的

定版 18e940d0 的解锁屏复验：b3-front 146 例、b3-rest 已跑 150 例、b3-tail 已判 40 例，全部 stable 0。余下 15 例
（首轮被「用户在场」监视器误停的那批，见 `parity-findings.md` 口径修正六）在 04:13 重跑，判出定版上第一个 stable：
`bg/session-mouseDownUp`——异步 begin 建立会话后，在会话内调 `mouseDownToWindowDetailedAsync`。

| 用例 | 官方 | 我方修前（18e940d0） |
|---|---|---|
| `bg/session-mouseDownUp` 的 down | `{ok:false, delivery_state:"definitely_unsent", reason:"session_busy"}` | `{ok:false, delivery_state:"definitely_unsent", reason:"invalid_target"}` |

两侧四轮各自确定，换序仍在。无会话的 `noSession-mouseDownUp` 两侧都是 `invalid_target`，所以差别只在「会话已占用」
这一支。这条用例在首轮 b3-rest / b3-tail 里一直没跑到（先是用户回来被跳过，后被监视器误停）。

## 二、差距与官方证据

`QueueBackgroundInput@0x55ad4` 在 `ParseWindowTarget` 之后有一道会话占用门：

```
55b84: tbz  w0, #0, 0x55bb8          ; 解析失败位 → reject lambda "invalid_target"
55b88: sub  w8, w20, #0x3            ; w8 = op - 3
55b8c: cmn  w8, #0x3                 ; 与 -3 比较（等价 cmp w8, #0xFFFFFFFD）
55b90: b.hi 0x55c70                  ; 无符号「大于」才跳过：op - 3 ∈ {-2, -1}，即 op ∈ {1, 2}
55b94: adrp/add x8 → 0xbc1a1         ; 会话 engaged 字节
55b9c: .long 0x38bfc108              ; ldaprb w8, [x8]（llvm-objdump 不解码；lldb 复核为纯读）
55ba0: tbz  w8, #0, 0x55c6c          ; 未占用 → 继续
55ba4–0x55bb0: reject lambda "session_busy"
```

op 编号：0 begin、1 end、2 endDetailed、3 click、4 move、5 scroll、6 drag、7 mouseDownDetailed、8 mouseUp。
门对 op0 与 op3–8 生效，只有 op1、op2（end 族）跳过。

旧稿把 `sub/cmn/b.hi` 这条范围判断读成「op ≥ 3」，又只给 click / move / scroll 三个 op 设了门：

- op7（mouseDown）、op6（drag）、op8（mouseUp）在会话内进了 worker。op7 在 worker 的目标检查上以
  `invalid_target` 失败；op6、op8 两侧都落 `false`，值面看不出。
- op0（begin）的第二次调用原先由 worker 内 `BeginFocusLocked` 的门 2（0x5a314）拒绝，值面与入口 lambda 相同。

## 三、修改（4 op）

| op | 内容 |
|---|---|
| BS26-1 | `QueueBackgroundInput` 骨架头注：门范围表述勘正 |
| BS26-2 | 会话占用门：`op ∈ {click, move, scroll}` → `op ∉ {end, endDetailed}` |
| BS26-3 / 4 | `BgInputSessionEngaged` 及其上方注释里的「op3-5」勘正 |

op0 的第二次 begin 随之从 worker 内拒绝改为入口拒绝，与官方同位。

## 四、验证

产物 5db2f04d…（1,072,344B，136 导出；同源两次链接的 LC_UUID 不同，sha 不逐字节可复现），
`native/ax_native_mac.node` 已换装，`build-cua-helper-app.mjs` sha 基线升第九十五轮。

| 构建 | 用例 | 结果 |
|---|---|---|
| 18e940d0（修前） | `bg/session-mouseDownUp` | **stable**：官方 `session_busy`、我方 `invalid_target` |
| 5db2f04d（修后） | `bg/session-mouseDownUp` | same |
| 5db2f04d（修后） | 后台输入族 24 例（`session-*`、`noSession-*`、`beginTwice*`、`beginDetailedAsync`、`end*`，解锁屏空闲） | same 22 / order-sensitive 1（`beginDetailedAsync`）/ noisy 1（`session-type`，timing-only）/ **stable 0**；监视器误判 0 |

门禁（5db2f04d）：生成器 `--verify` 7 文件门全绿、31 个补丁哨兵；`check:native-interface` 136 一致；
`check-native-link-integrity` 动态查找符号 98 个（系统 98 / 内部 0）；包测试 rc=0；verify:mac rc=0（跳过 1 段：
双 broker parity harness 漂移，未处置）；`pnpm lint` rc=0（817 条既有警告）；`pnpm typecheck` rc=0。

全量解锁屏复验（b3-rest 全量 / r3-all / c3-all / a3-all / b3-front）在 5db2f04d 上由管线 when-idle8 排队，结果另记。

## 五、诚实登记

- op6、op8 修的是路径（不再进 worker），值面两侧本来就都是 `false`，没有可见变化。
- op0 第二次 begin 的 promise 现在入口即落定（与官方同位），值面相同（`beginTwiceAsync` same），落定时机没有单独计时。
- 未授权态 A 层没有在 5db2f04d 上重跑：本次改动只在会话已占用时可达，未授权态下 begin 过不了
  `accessibility_untrusted` 门、会话不会占用。这是推断，没有实跑。
- 生成器里另一处「op3-5」旧注（对 0x55b9c 误读的史料注）保留原文。
