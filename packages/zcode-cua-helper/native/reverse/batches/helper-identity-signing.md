# Helper 身份签名族对照清单（helper-identity-signing，批次 5，2026-11-20）

域：helperMain/peerVerifier 身份门的 addon 侧对应面。补丁脚本
`batches/helper-identity-signing.py`（P0-P6，8 锚——勘误于批次 6：P7 已于批次 5
整合修订（2026-11-20）从补丁脚本移除，见 §二/§五.1）；演练全程在
`/tmp/cua-helper-identity-drill/` 独占副本（真生成器未动，行数 8007 基线 0 命中本域代码，
`python3 generate-mac-rebuilt.py --verify` 通过）。

## 一、官方取证（ax_native.node 1088928B；偏移=文件偏移=vmaddr）

### 1.1 函数与符号（nm -p）

| 符号 | 地址 | 层级 | 说明 |
| --- | --- | --- | --- |
| `PeerCodeSigningSummary(Napi::CallbackInfo const&)` | 0x27f8 | **T（全局）** | lambda 3$_0 @0x2da0 |
| `GetPeerCredentials`（_GLOBAL__N_1） | 0x5ca8 | t | |
| `VerifyProcessCodeSignature`（_GLOBAL__N_1） | 0x620c | t | |
| `VerifyProcessCodeSignatureWithAuditToken`（_GLOBAL__N_1） | 0x682c | t | |
| `IsCuaHelperGhostOverlay(int,int,int,bool)`（_GLOBAL__N_1） | 0x8fd78 | t | **有调用方**：CopyInteractiveWindowsAtPoint（0x77780）于 0x77888 `bl` 直调（勘误于批次 6；证据 batches/review-errata.md §1） |
| `OpenApplicationInBackground` / `…Async` | 0xf208 / 0x10010 | t | block invoke 0x412c8 / 0x414a8 |

U 导入（Security.framework）：`SecCodeCheckValidity`、`SecCodeCopyDesignatedRequirement`、
`SecCodeCopyGuestWithAttributes`、`SecCodeCopySelf`、`SecCodeCopySigningInformation`、
`SecRequirementCreateWithString`、`kSecCodeInfoIdentifier`、`kSecCodeInfoTeamIdentifier`。

### 1.2 逻辑链（otool -tV 反汇编读出）

- **getPeerCredentials(fd)**（0x5ca8）：argv[0] 非 number/null → null；
  `getsockopt(fd, 0, LOCAL_PEERTOKEN=6, &tok, &len=0x20)`（0x5e70）；失败或
  len≤0x1f → null；`audit_token_to_euid/to_pid`（0x5ea8/0x5ebc）；pid≤0 → null；
  返回 `{uid, pid, auditToken: Buffer(32)}`（键 0xa9eb2/0xa9eb6/0xa9eba，
  Buffer::Copy 0x60ac）。
- **peerCodeSigningSummary(buf)**（0x27f8）：argc≥1 且 argv[0] 为 Buffer
  （napi_is_buffer 0x2848；普通 Uint8Array → null）；byteLength<0x20 → null
  （0x2a44 cmp #0x1f）；CFDataCreate(0x20) → {kSecGuestAttributeAudit} guest →
  `SecCodeCopySigningInformation(code, 0x2, &info)`（0x2b04）→
  `{teamIdentifier, identifier}`（kSecCodeInfoTeamIdentifier/0xa974b →
  kSecCodeInfoIdentifier/0xa975a）；单键值非 CFString/缺失/CFStringGetCString
  （buf 0x200, UTF8）失败 → 键仍设置置 null（0x2e3c）。
- **verifyProcessCodeSignature(pid, requirement)**（0x620c）：argc≥2、argv[0]
  typeof number、argv[1] typeof string，否则 false；napi_get_value_int32 失败→0；
  **pid<2 或 requirement 空 → false（0x6550 cmp #2 b.lt）**；CFNumberCreate
  （kCFNumberIntType=9）→ {kSecGuestAttributePid} guest →
  SecRequirementCreateWithString → `SecCodeCheckValidity(code, 0, req)`。
- **verifyProcessCodeSignatureWithAuditToken(auditTokenBuffer, requirementString)**
  （0x682c）：**官方签名为 (buffer, string) 二参**——argc≥2（0x685c）、argv[0]
  napi_is_buffer==1（0x68c8）、argv[1] typeof string（0x6978）、byteLength≥0x20
  （0x6b44）、requirement 非空（0x6b50）；CFDataCreate(data,0x20) →
  {kSecGuestAttributeAudit} guest → SecRequirementCreateWithString(argv[1]) →
  `SecCodeCheckValidity(code, 0, req)`（0x6c48）。
- **IsCuaHelperGhostOverlay(pid, w1, w2, b)**（0x8fd78；**调用方=CopyInteractiveWindowsAtPoint**
  （0x77780）于 0x77888 `bl` 直调——勘误于批次 6：原记「无任何调用方（bl/b/adrp
  引用与数据段指针扫描全零）」为旧取证法漏直址 bl，otool 全量反汇编 grep 该符号名
  命中 0x77888 一处；证据 batches/review-errata.md §1）：
  门 pid≥1 / 第二参≥0x3e8 / 第三参==0 / 第四参非 0（0x8fdac-0x8fdc0）；
  `NSRunningApplication(pid).bundleIdentifier` 对 "dev.zcode.cua-helper"
  （cfstring 0xb6198）/“dev.zcode.cua-helper.dev”（0xb61b8）
  caseInsensitiveCompare==NSOrderedSame；pid==getpid() → false（活位点 0x8fe2c-0x8fe30
  ——勘误于批次 6：原引 0x8ffd4 为 miss 段死边 b.eq，见下方路径 B 勘误段）；
  8 槽 TTL 缓存 {int32 pid; bool ok; int64 deadline}（bss 0xbc5e8 起 0x10/槽，
  命中=pid 匹配且 deadline>now，TTL 5s=0x12a05f200ns 0x9022c）；miss 重验
  路径 A：`SecCodeCopySelf(0)`（0x8ffec）→ `SecCodeCopyDesignatedRequirement`
  （0x90008）→ {pid} guest → `SecCodeCheckValidity(code, 0x11, dr)`（0x900b4
  mov w1,#0x11——私有 flags 位组合，公开 SDK SecCSFlags 无 0x11 命名位）；A 失败
  → 路径 B：`SecRequirementCreateWithString('certificate leaf[subject.CN] =
  "zcode-cua-helper-dev"'（cfstring 0xb61d8 逐字）, 0)` →
  `SecCodeCheckValidity(code, 0, req)`（0x901e0）；写缓存槽优先 pid 匹配/过期槽，
  否则最早到期槽（0x90344 csel 链）。
  【勘误于批次 6·路径 B 摘除与可达性】批次 5 整合修订将本函数定义改由 dialog-surfaces
  批落地并接消费方（0x77888 调用点），路径 B（dev 证书串校验）按「0x8ffd4-0x8ffd8
  与既有 b.ne（0x8fe30）矛盾→不可达死码」判定**不复刻**。批次 6 raw-byte 复核：该
  判据只覆盖死边 b.eq 对（0x8ffd8/0x90120 永不命中——pid==self 已被 0x8fe30 排除），
  **漏 0x90108 `tbz w25,#0`（原始字节 0x36000079）活边**：A 失败即入 0x90114 路径 B
  块，dev 证书串校验（SecRequirementCreateWithString 0x901c4→SecCodeCheckValidity
  0x901e0）**可达**——「不可达死码」结论与反汇编矛盾，登记待 dialog-surfaces 域复核
  （证据 batches/review-errata.md §2——终判见次句）。【复核终判于批次 deadcode-review
  （2026-11-21），取代「待复核」态】otool 全函数交叉反汇编+全前驱枚举：0x90114
  共 2 前驱——0x8ffd8 `b.eq`（死边：0x8fe30 b.ne 支配矛盾，getpid 进程内不可变）
  与 0x90108 `tbz w25,#0`（活边：路径 A 任一步失败即入），路径 B **确证可达**；
  死边终版集合={0x8ffd8, 0x90120} 两个 getpid==pid 二查 b.eq。已按官方
  0x90114-0x9021c 逐块回补复刻（生成器 dialog-surfaces 段路径 B 块，
  batches/deadcode-review.py D1；官方串 0xb61d8 逐字保留）。终判证据链见
  batches/deadcode-review.md §2。
- **openApplicationInBackground(bundle, name)**（0xf208）：
  URLForApplicationWithBundleIdentifier 无条件调用（0xfb38）；url==nil 且 name
  非空 → `fullPathForApplication(name)` 回退（0xfbd0-0xfc28）；cfg=
  `[NSWorkspaceOpenConfiguration configuration]`（0xfc34 类方法——运行时
  respondsToSelector 实测=1）+ setActivates:NO（0xfc48）+
  **setAllowsRunningApplicationSubstitution:YES（0xfc54）**；completion block
  （0x412c8）err!=nil → NSLog `"[Computer Use][background-app-open]
  completion_error=%ld"`（0xaada8）；发起即返回 true（0xfc70）。
- **openApplicationInBackgroundAsync**（0x10010）：url 解析同 sync；无 url →
  同步 `ResolvedBoolPromise(env,false)`（0x10bb0）；TSF=
  `Napi::ThreadSafeFunction::New(env, fn, "zcode-cua-background-application-open"
  /*0xaae2a 逐字=async_resource_name 即 worker 标签*/, max_queue=1, initial=1)`
  （0x10b10-0x10b58）；cfg 同 sync（0x10c18/0x10c38）；completion block
  （0x414a8）once 门（ctx done 0x414dc，已置位直接退出）→ 结果
  `NonBlockingCall(BackgroundApplicationOpenResult*, $_18 转发)` → resolve
  `Boolean(!(app!=nil && err!=nil))`（0x41504-0x4150c
  cmp x19/app; ccmp x20/err,#0,#0,ne; cset eq 字节语义）→ tsf.Release()
  （0x41604）；err!=nil → NSLog（共用 0xaada8）。
- **activateAppFrameSurface JSON 键**（0xaaf1b-0xaaf89，surface 域主体）：入参键
  logicalPid/logicalBundleId/presentationWindowId/actualOwnerPid/actualOwnerBundleId/
  actualWindowId/surfaceKind 经 $\_2(int 键：正整数、floor 相等、上限
  logicalPid/actualOwnerPid=0x7fffffff 其余 uint64)/\$_3(string 键) 解析；任一失败或
  surfaceKind ∉ {open_panel,save_panel,attached_dialog}（0xaa467/0xaa47d/0xaa4bd）
  → invalid_target；诊断回写键 logical_pid/presentation_window_id/actual_owner_pid/
  actual_window_id/surface_kind（0xaaf89-0xaa621）。主体（LiveFrontmostPid→AX
  surface snapshot→focus 诊断族）属 surface 域批次，本域只取证键面。

## 二、补丁清单（batches/helper-identity-signing.py，assert 锚→替换/插入→写回）

| 锚 | 内容 |
| --- | --- |
| P0-includes | include 区 + `<bsm/libbsm.h>`（audit_token_to_euid/pid 唯一声明处，SDK grep 实证）+ `<unistd.h>`（getpid） |
| P1-getpeercredentials-peertoken | LOCAL_PEERCRED+LOCAL_PEERPID → LOCAL_PEERTOKEN(6) 路线，返回 {uid,pid,auditToken:Buffer32} |
| P2a-peer-summary-stub-remove | 匿名 ns 恒 null 桩删除 |
| P2b-peer-summary-global-impl | 全局作用域完整实现（对齐官方 T 符号层级；演练 nm 实证 T） |
| P3-verify-pid-lt-2 | `pid<=0` → `pid<2`（launchd 一并拒收） |
| P4-vpa-token-requirement | 旧 (pid,buffer) → 官方 (auditTokenBuffer, requirementString)，SecCodeCheckValidity(code,0,req) |
| P5-bg-open-sync | configuration 类方法+setAllowsRunningApplicationSubstitution:YES+name→fullPathForApplication 回退+completion NSLog |
| P6-bg-open-async-tsf | TSF（标签逐字 zcode-cua-background-application-open，max_queue=1）+ once 门 + completion 后 resolve Boolean(!(app&&err)) + Release；PromiseBool 前向声明 |
| P7-ghost-overlay-identity | 【勘误于批次 6】P7 已于批次 5 整合修订从本补丁脚本移除——IsCuaHelperGhostOverlay 定义改由 dialog-surfaces 批按官方 0x8fd78 落地并接消费方（CopyInteractiveWindowsAtPoint 0x77888 调用点）；dev requirement 回退（路径 B）按当时「不可达死码」判定不复刻——该判据漏 0x90108 tbz 活边（路径 B 实可达），见 §一.2 勘误段与 batches/review-errata.md §2/§3；【复核终判于批次
  deadcode-review（2026-11-21）】路径 B 终判=可达（0x90108 tbz 活边；死边仅
  0x8ffd8/0x90120 b.eq 对），dev 证书串回退已回补复刻（batches/deadcode-review.py
  D1 落生成器 dialog-surfaces 段） |

## 三、演练验证（本 ask 执行；命令+结果）

演练目录 `/tmp/cua-helper-identity-drill/`（fresh 生成器副本+data+binding.gyp，binding.gyp
include_dirs 副本地化 node_modules/node-addon-api 软链）：

1. `python3 batches/helper-identity-signing.py` → `applied 9/9 patches`（批时 P7 尚在；
   勘误于批次 6：P7 移除后现行脚本为 8 锚，重跑应 `applied 8/8`）。
2. `python3 generate-mac-rebuilt.py` → `136 exports, 136 implemented, 0 validators,
   0 placeholders`（src/ax_native_mac.mm 8281 行）。
3. `cd build && make Release/ax_native_mac_rebuilt.node` → SOLINK 成功
   （638408B；12 warnings 均既有告警，无本域新增）。
4. 符号（nm -p 产物）：`t __ZN12_GLOBAL__N_123IsCuaHelperGhostOverlayEiiib`
   （与官方符号名逐字一致）+ `T __Z26Mac_peerCodeSigningSummary…`（官方
   PeerCodeSigningSummary 同为 T）。【勘误于批次 6·nm 符号缺失】上句为本批演练时点
   （P7 尚在、`__attribute__((used))` 保符号）的状态；批次 5 整合修订移除 P7 后，现行
   产物（build/Release/ax_native_mac_rebuilt.node，2026-11-20 21:52）nm -p 已**无**
   IsCuaHelperGhostOverlay 符号（内联入 `t __ZL32PipCopyInteractiveWindowsAtPoint7CGPointjPyPj`
   @0x8208）；官方仍保有 `t __ZN12_GLOBAL__N_123IsCuaHelperGhostOverlayEiiib` @0x8fd78
   （独立函数体+独立 t 符号）。符号级差异登记见 batches/review-errata.md §3。
   （本勘误块曾因批次 6 复核插入事故重复两份，批次 7 micro-stray 去重为一份。）
5. 行为对照（`node /tmp/cua-helper-identity/probe-identity.mjs <addon>`，双 addon
   同输入；垃圾参 + socketpair 本进程自省 + pid 705/704/1 真读）：
   - 35 格探针（gpc/pcs/vps/vpa/bgasync/bgsync 全形态）：**34 格逐值一致**，
     唯一差异格 `gpc.fd` 为探针进程自身 pid/auditToken 内容（两次运行必然不同，
     结构 uid/pidMatch/token32B 完全一致）。
   - 改造前基线差格 3 组已闭合：`gpc.fd`（旧无 auditToken 键）、`pcs.self`
   （旧恒 null；现双方 `{"teamIdentifier":"HX7739G8FX","identifier":"node"}`）、
     `vps.1anchor`/`vps.self-pid1`（旧 pid=1 走真校验返回 true，现 false）。
   - pid 705（进程已不存在）：vps 705 anchor/devreq/badreq/empty → false 双侧
     一致；pid 704（存在，apple 签名）+ “anchor apple” → **true 双侧一致**
   （SecCodeCopyGuestWithAttributes/SecCodeCheckValidity 真签名验证路线对齐）；
     pid 1 → false 双侧一致（pid<2 门）。
   - `vpa.oldform`（pid,buffer 旧形态）官方/新自建均 false（官方首参非 Buffer 门）。
   - 真启动路径（真实打开应用）未演练——安全铁律（不产生真实应用启动副作用），
     逻辑面按官方字节形态对齐（P5/P6 注释登记偏移）。

## 四、Drora 映射与分歧登记

| 项 | 官方串/值 | 自建处理 |
| --- | --- | --- |
| bundleId 匹配串（GhostOverlay ②） | dev.zcode.cua-helper / .dev（0xb6198/0xb61b8） | 运行时比较值映射 `dev.drora.cua-helper` / `dev.drora.cua-helper.dev`（helperConstants CUA_HELPER_BUNDLE_IDS 契约）；官方串在注释 [S] 逐字保留 |
| 默认 SecRequirement（GhostOverlay ⑥） | `certificate leaf[subject.CN] = "zcode-cua-helper-dev"`（0xb61d8） | **官方串逐字保留**（域说明：官方串 [S] 保留在常量）；本仓 helper 签名证书 CN 不同则路径 B 不匹配——launcher 签名域定案前不映射，登记限制 2 |
| worker 标签（TSF 名） | zcode-cua-background-application-open（0xaae2a） | 逐字保留（诊断标签非身份匹配值，无 Drora 侧对应契约） |
| 分布式通知三变体 | dev.zcode.cua-helper.pip-frames/pip-input/pip-input-ownership | 批次 4 已 [S] 逐字（生成器 5226-5239） |
| dispatch queue 标签 | dev.zcode.cua-helper.window-capture-sample（0xaacb9，CaptureWindowImageViaSC block_invoke_2 0x3fb18 dispatch_queue_create） | 未接线：自建 verified 截帧走 SCScreenshotManager 定时器路线（批次 4 登记的 [I] 分歧），无持久 SCStream 队列；登记限制 4 |
| GhostOverlay flags 0x11 | SecCodeCheckValidity w1=0x11 | 数值直传 `(SecCSFlags)0x11`（公开 SDK SecCSFlags 命名位全在 1<<23 以上，0x11 低 5 位未公开命名——CSCommon.h 实证；不编造命名） |
| JSON 键 teamIdentifier/identifier/auditToken | 0xa974b/0xa975a/0xa9eba | 逐字（与 ax_native.d.ts:65-69/107-110 及 peerVerifier.ts 消费面一致） |

## 五、限制清单（limitations）

1. **IsCuaHelperGhostOverlay 有调用方（勘误于批次 6）**：官方 3.18.2 发行物内
   CopyInteractiveWindowsAtPoint（0x77780）于 0x77888 `bl` 直调（原记「无任何调用」
   为旧取证漏直址 bl，见 §一.2 勘误段）；批次 5 整合修订起定义与消费方接线由
   dialog-surfaces 批落地（生成器 1840-2040 行），本域 P7 已移除。参数语义第二参
   ≥0x3e8/第三参==0 的实参含义仍为 [I] 推定（dialog-surfaces 批按 CGWindow 字段
   命名 winId/sharingState，官方无名源）。
2. **路径 B dev 证书串（勘误于批次 6）**：官方路径 B 在 3.18.2 发行物内**可达**
   （0x90108 tbz 活边，见 §一.2 勘误段）——批次 5 整合修订以「不可达死码」判定自建
   不复刻，判定前提与反汇编矛盾，属待复核 [I] 分歧（登记 batches/review-errata.md §2）；
   本域 P7 已移除，函数体归属 dialog-surfaces 批。【复核终判于批次 deadcode-review
   （2026-11-21）】路径 B 已按官方 0x90114-0x9021c 逐块回补复刻（生成器
   dialog-surfaces 段路径 B 块，batches/deadcode-review.py D1）——官方串 0xb61d8
   逐字保留（本表 §四·默认 SecRequirement 契约不变：本仓 helper 签名证书 CN 不同
   则路径 B 不匹配，属 launcher 签名域定案前的既有登记态，非复刻缺口）。
3. **activateAppFrameSurface 主体未实现**：本域仅取证身份键面
   （logicalPid/logicalBundleId/actualOwnerPid/actualOwnerBundleId 等 7 入参键
   +5 诊断回写键+surfaceKind 三值枚举门），Mac_activateAppFrameSurface 仍为
   invalid_target 桩——主体（AX surface snapshot/focus 诊断族）属 surface 域
   （inventory-cleanup.md 登记表第 4/6 条联动）。
4. **window-capture-sample 队列标签未接线**：属官方持久 SCStream 截帧管线
   （CaptureWindowImageViaSC），自建走 SCScreenshotManager 定时截帧（批次 4 [I]
   分歧）；标签字符串常量在官方 0x3fb18 使用，自建无对应队列创建点。
5. **真启动路径未演练**：openApplicationInBackground(Async) 的真实打开应用路径
   （URLForApplication 命中后）不可演练（安全铁律：不真实打开应用）；已验证面=
   垃圾参/不存在 bundle 的 resolve false + 实现按官方反汇编字节形态对齐。
6. **openApplicationInBackgroundAsync TSF 双层结构简化**：官方为 Function::New
   （$_0 CallbackData）+ThreadSafeFinalize($_1)+NonBlockingCall($_18 空转发)
   三件套；自建为 fn wrapper + NonBlockingCall 转发 jsCb.Call——行为面等价
   （worker 标签/once 门/resolve 时机与值/max_queue=1 一致），内部 lambda 层级
   不做符号级复刻。
7. **pid 参数 0x7fffffff 上限**（ActivateAppFrameSurface $\_2，1.2 取证）未随本域
   实现（依赖限制 3 的主体批次）。
