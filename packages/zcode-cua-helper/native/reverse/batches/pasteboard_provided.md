# pasteboard 提供式粘贴域 对照清单（批次：pasteboard_provided）

- 函数范围：`pasteboardBeginProvidedPaste` / `pasteboardAwaitProvidedRead` / `pasteboardMarkProvidedPasteDispatched` / `pasteboardFinishProvidedPaste`——NSPasteboard 懒提供（provided paste）协议四函数。
- 官方 addon：`~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node`（1088928B，sha 与既往批次同源）。
- 自建产物：本批 `/tmp` 演练重建（`/tmp/pp-rb/build/Release/ax_native_mac_rebuilt.node`，补丁脚本对生成器副本应用后 `python3 generate-mac-rebuilt.py` + node-gyp 产出；136/136 导出、0 占位）。
- 取证时间：2026-11-20；取证手段：python3 字节扫描（strings/符号）、node 直调官方 addon 探针（垃圾参 24 行 + 合法 token 全流程）、`/tmp/pp-pump`（临时 CFRunLoop 泵辅 addon，用于 bare node 下驱动主队列）。
- 补丁脚本：`batches/pasteboard_provided.py`（单修改点：整体替换生成器内 pasteboard 四函数桩块）。
- 剪贴板保护：取证前后全量备份/恢复 `NSPasteboardItem`（用户原内容=1×`public.file-url`，存档 `/tmp/pp-clip-full.bin`，探针域内用 sentinel 复原）。

## 一、二进制取证（[S] strings/symbols 逐字；偏移=官方 .node 文件内绝对偏移）

| 字面量/符号 | 偏移 | 结论 |
| --- | --- | --- |
| `pasteboardBeginProvidedPaste(text, format) expects two strings` | 0xabe9b | begin 的 TypeError 文案 |
| `text` / `html` / `unsupported_format` / `pasteboard_write_failed` / `token` / `net.daringfireball.markdown` | 0xabeda-0xabf18 | begin 族：合法 format 只有 text/html；错误码两枚；token 结果键；markdown UTI 防御分支 |
| `pasteboardAwaitProvidedRead(token, timeoutMs, graceMs) expects a token` | 0xabf34 | await 的 TypeError 文案 |
| `unknown_paste_token` / `pasteboard_read_timed_out` / `pasteboard_changed_during_paste` | 0xabf7b-0xabfa9 | await 错误码三枚 |
| `reads` / `readsBeforeDispatch` / `holdMs` | 0xabfc9-0xabfe3 | await 结果键（JSON 序即键序） |
| `pasteboardMarkProvidedPasteDispatched(token) expects a token` | 0xabfea | mark 的 TypeError 文案 |
| `pasteboardFinishProvidedPaste(token) expects a token` | 0xac027 | finish 的 TypeError 文案 |
| 符号 `ZCodeCuaPasteDataProvider`（`_OBJC_CLASS_$_`/`_OBJC_METACLASS_$_`）+ `pasteboard:item:provideDataForType:` + `pasteboardFinishedWithDataProvider:` + `token`/`setToken:` + `TQ,N,V_token` + `_OBJC_IVAR_$_ZCodeCuaPasteDataProvider._token` | — | ObjC 数据提供者类：实现 `NSPasteboardItemDataProvider`，token 为 uint64 属性 |
| 符号 `ProvidedPasteSession` + `unordered_map<unsigned long long, shared_ptr<ProvidedPasteSession>>` + `LookupProvidedPaste(unsigned long long)` | — | 会话注册表（uint64 token → shared_ptr 会话） |
| 符号 `ProvidedPasteReadWorker`（`Execute`/`OnOK`/`OnError`/`Resolve`，`:Napi::AsyncWorker`） | — | await 由 AsyncWorker 驱动（Promise resolve 语义） |
| 符号 `RestorePasteboardItems(NSPasteboard*, NSArray<NSDictionary<NSString*,NSData*>*>*)` | — | finish 恢复原内容；备份形状=逐 item 的 type→data 字典数组 |
| 符号 `RunOnMainThreadSync<…PasteboardBeginProvidedPaste…/…ProvidedPasteReadWorker7ExecuteEv…/…PasteboardFinishProvidedPaste…>` + `dispatch_source_create/set_timer/time` + `pasteboardItems`/`setDataProvider:forTypes:` 选择器 | — | 主队列同步原语 + 定时器族 + 懒提供写入路径 |

## 二、官方行为形态（[E] node 直调，2026-11-20）

### 1. 垃圾参（Phase A，24 行全录）

- `begin()` / `begin('a')` / `begin('a',1)` / `begin(1,'text')` / `begin(null,'text')` → THROWN `TypeError "pasteboardBeginProvidedPaste(text, format) expects two strings"`
- `await()` / `await('x')` / `await('x',1,1)` → THROWN `TypeError "pasteboardAwaitProvidedRead(token, timeoutMs, graceMs) expects a token"`
- `mark()` / `mark('x')` → THROWN `TypeError "pasteboardMarkProvidedPasteDispatched(token) expects a token"`
- `finish()` / `finish('x')` → THROWN `TypeError "pasteboardFinishProvidedPaste(token) expects a token"`
- `mark(999/0/-1/1.7)` → SYNC `false`；`finish(999/0/-1/1.7)` → SYNC `true`
- `await(999/0/-1/1.7, …)` → PROMISE RESOLVED `{"ok":false,"reads":0,"readsBeforeDispatch":0,"holdMs":0,"error":"unknown_paste_token"}`（数字 token 一律 Promise、resolve 不 reject；键序 ok→reads→readsBeforeDispatch→holdMs→error）

### 2. 真 token 流（剪贴板已备份；消费读=异步 pbpaste + `/tmp/pp-pump` 泵主队列）

| 场景 | 官方返回（逐字） | 备注 |
| --- | --- | --- |
| `begin("…","text")` | `{"ok":true,"error":null,"token":1}`（进程首调 token=1，number） | 写入懒项，`item.types=["public.utf8-plain-text"]`（swift 元数据转储） |
| `begin("…","html")` | `{"ok":true,"error":null,"token":2}` | `item.types=["public.utf8-plain-text","public.html"]`（顺序即此） |
| `begin("…","markdown")` / `begin("…","xxx")` | `{"ok":false,"error":"unsupported_format","token":0}` | 失败不触碰剪贴板（旧懒项仍在，pbpaste 仍挂） |
| `mark(token)`（读前/读后/重复） | `true`（幂等） | |
| `mark(数字未知/已 finish)` | `false` | |
| `await(token,4000,400)`+消费读 | `{"ok":true,"reads":1,"readsBeforeDispatch":0,"holdMs":1540,"error":null}` | holdMs≈读到达+grace（P1/P2/P3/P5/realflow3 五组一致：holdMs-读时刻≈grace）；resolve 后剪贴板**不**恢复（仍是 payload） |
| `await` 无显式消费（P1，(600,200)+泵） | `{"ok":true,"reads":1,"readsBeforeDispatch":0,"holdMs":1332,"error":null}` | reads:1 来自系统快照读（clipboardd）；读晚于 deadline 800ms 到达仍成功 → **pumped 宿主墙钟超时被挂起** |
| 同 token 二次 `await` | `{"ok":false,"reads":0,"readsBeforeDispatch":2,"holdMs":0,"error":"pasteboard_changed_during_paste"}` | readsBeforeDispatch=mark 时刻累计读数（此处 2）；reads 归零 |
| `await`+外部 pbcopy 改内容（P3） | `{"ok":true,"reads":1,"readsBeforeDispatch":0,"holdMs":1713,"error":null}` | 被替换项的快照读取计为读 → 成功形态 |
| bare node（无泵）`await(token,400,100)` | `{"ok":false,"reads":0,"readsBeforeDispatch":0,"holdMs":0,"error":"pasteboard_read_timed_out"}`，elapsed≈406ms | **超时不加 grace、worker 不依赖主线程**；进程干净退出 |
| `finish(token)`（有效） | `true`，且剪贴板恢复 begin 前内容（sentinel `ORIG-SENTINEL-0605` 复现） | RestorePasteboardItems 生效 |
| `finish(数字)`（任意，含未知/重复） | 恒 `true` | |
| finish 后 `await(token,…)` | `{"ok":false,…,0,0,0,"error":"unknown_paste_token"}` | 会话已注销 |
| finish 后 `mark(token)` | `false` | |
| mark 先于读（P5） | await 结果 `readsBeforeDispatch:0` | 快照在 mark 时刻取 |
| 同步 pbpaste 读懒项 | **挂死**（提供者回调无法送达非泵主线程） | 官方真懒提供（非急写）的直接证据 |

## 三、实现（生成器新段，逐函数）

- `ZCodeCuaPasteDataProvider`（ObjC，全局作用域——本段内临时闭/重开匿名 namespace）：`token`（uint64 assign 属性，镜像官方 `_token` ivar）+ 两协议方法。`pasteboard:item:provideDataForType:` → `LookupProvidedPaste(token)` 计读并回原文（html 模式 string 类型回原文不剥离 [E]；markdown UTI 同原文 [I] 防御分支）；`pasteboardFinishedWithDataProvider:` 吞通知 [I]。
- `ProvidedPasteSession`：text/types/savedItems（MRC 下 CFRetain/CFRelease 管理）/provider/changeCountBaseline/readsTotal(atomic)/readsBeforeDispatch/dispatched/awaitedOnce；注册表 `unordered_map<uint64_t,shared_ptr<…>>` + `LookupProvidedPaste`。
- `ProvidedPasteReadWorker : Napi::AsyncWorker`：Execute 轮询（15ms）——`readsTotal`（atomic，主线程回调递增）+ `changeCount` 直读（NSPasteboard 线程安全）+ `ProbeMainPumped`（25ms 限时主队列可达性探测，pumped 即挂起墙钟超时 [I]，依据=官方 P1 读晚于 deadline 仍成功 vs bare node 406ms 超时）；成功=读后 grace 无新读；超时（仅不可泵）=cc 偏离基线报 `pasteboard_changed_during_paste` 否则 `pasteboard_read_timed_out`；二次 await=`awaitedOnce` → changed 形态。OnOK 按官方键序组对象并 resolve。
- `begin`：双串校验（TypeError 逐字）→ format 映射（text→[String]；html→[String,HTML]；否则 `{ok:false,error:"unsupported_format",token:0}` 不触碰剪贴板）→ 主线程（inline/dispatch_sync）物化保存原 items → `clearContents`+`NSPasteboardItem`+`setDataProvider:forTypes:`+`writeObjects`（失败→`pasteboard_write_failed`）→ 注册表登记 → `{ok:true,error:null,token:N}`（键序 ok,error,token）。
- `finish`：数字校验（TypeError 逐字）→ 有效会话恢复原 items 并注销 → 恒 `true`。
- `markDispatched`：数字校验 → 有效会话快照 `readsBeforeDispatch=readsTotal`、置 dispatched → `true`；未知/已注销 → `false`。
- `await`：数字校验（TypeError 逐字）→ 未知 token 立即 resolve 零值对象（`unknown_paste_token`）→ 否则建 worker 入队返回 Promise。

## 四、逐条行为对照（[E] node 直调双 addon 同输入；rebuilt=/tmp 演练产物）

| # | 输入/场景 | 官方 | rebuilt | 判定 |
| --- | --- | --- | --- | --- |
| 1 | 垃圾参 24 行（见二.1） | 见上 | 逐字相同（含 TypeError 文案/false/true/unknown_paste_token 全零对象） | ✅ |
| 2 | `begin(text)` / `begin(html)` | `{ok:true,error:null,token:1/2}` | 同 | ✅ |
| 3 | `begin(markdown)` / `begin(xxx)` | `{ok:false,error:"unsupported_format",token:0}` | 同 | ✅ |
| 4 | item.types（text） | `["public.utf8-plain-text"]` | 同 | ✅ |
| 5 | item.types（html） | `["public.utf8-plain-text","public.html"]` | 同（顺序一致） | ✅ |
| 6 | 懒提供（同步 pbpaste） | 挂死（timeout 击杀） | 挂死（同） | ✅ |
| 7 | html 模式 string 回供 | 原文 `"<b>bold</b> &amp; plain"` | 同 | ✅ |
| 8 | await+消费读（P2） | `{ok:true,reads:1,rbd:0,holdMs:1540,error:null}` | `{ok:true,reads:1,rbd:0,holdMs:620,error:null}`（holdMs 为时序值，形态同） | ✅ |
| 9 | await 无消费+泵（P1） | `{ok:true,reads:1,rbd:0,holdMs:1332,error:null}` | `{ok:true,reads:1,rbd:0,holdMs:674,error:null}` | ✅ |
| 10 | 二次 await | `{ok:false,reads:0,rbd:2,holdMs:0,error:"pasteboard_changed_during_paste"}` | `{ok:false,reads:0,rbd:1,holdMs:0,…}`（rbd=该环境 mark 时实际读数，机制同） | ✅ |
| 11 | 外部 pbcopy（P3） | `{ok:true,reads:1,rbd:0,holdMs:1713,error:null}` | `{ok:true,reads:1,rbd:0,holdMs:752,error:null}` | ✅ |
| 12 | finish+恢复（P4） | `true`+sentinel 复原+再 finish `true`+await `unknown_paste_token`+mark `false` | 逐行同 | ✅ |
| 13 | mark 先于读（P5） | `{ok:true,reads:1,rbd:0,…}` | 同 | ✅ |
| 14 | bare node await(400,100) | `pasteboard_read_timed_out` @406ms | `pasteboard_read_timed_out` @408ms（零值对象同形） | ✅ |
| 15 | mark 幂等 / finish 恒 true | `true`/`true` | 同 | ✅ |
| 16 | 连续两次 begin（无泵） | 官方 realflow3 同序列无死锁 | 无死锁（in-process 物化自身懒项短路） | ✅ |

## 五、未验证项与推断（如实登记）

- `pasteboard_write_failed`（[S] 在列）：无法在本机构造 writeObjects 失败，未实测；实现按字符串族保留分支 [I]。
- pumped 宿主「永无读」的终态：官方无法构造（系统快照读总在 ~1s 内到达）；本实现按证据族选择「可泵即挂起墙钟超时」[I]。
- holdMs 数值：双方语义一致（≈读到达+grace 的保持时长），绝对毫秒受环境调度影响不对齐（官方另有 ~300-900ms 内部 settle 开销），非形态差异。
- `await`/`mark`/`finish` 对浮点 token（如 1.7）：双方都按整数截断入注册表查询；官方在会话存在时的浮点命中行为未单独探针（两侧机制相同）。
- 真实输入注入（Cmd+V 派发到目标 app）按禁令未执行；读取检测以 pbpaste 消费读等价驱动。
- 已知 [S] `net.daringfireball.markdown` 未出现在任何 item.types 转储（text/html 两模式均无）→ 实现为 provider 防御分支 [I]。
