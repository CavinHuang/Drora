# 批次 sck-frame-stream 取证清单（SCK 帧流完整实现 · 2026-11-21）

官方样本：`~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node`
sha256 `a468e3b12c9ef60c7e7452ff75253d9d80a513c4ad2c3396f0ef941b5c27cb5d`（3.18.2，本批会话内复算核对）。
自建基线：`build/Release/ax_native_mac_rebuilt.node` 838,936B / 生成器 14,159 行。
取证手段：`otool -tV`（vmaddr=0/fileoff=0，vm 地址=文件偏移）+ `nm -p` + `otool -L`；
全部反汇编片段出自本批 `/tmp/sck-batch7/full_disasm.txt`（官方二进制全文反汇编）。

## 一、符号面（nm -p 对照，官方 ↔ Drora）

| 官方符号 | 地址 | Drora 对应 | 状态 |
| --- | --- | --- | --- |
| `-[ZCodeOneShotStreamOutput stream:didOutputSampleBuffer:ofType:]` | 0x13e8 | `-[DroraOneShotStreamOutput …ofType:]` | [E] 逐指令（cbz x4 型别门/块调用） |
| `-[ZCodeOneShotStreamOutput stream:didStopWithError:]` | 0x1450 | 同名 Drora | [E]（retain→errorHandler 块） |
| `frameHandler`/`setFrameHandler:`/`errorHandler`/`setErrorHandler:` | 0x14e4-0x1504 | @property (atomic,copy) 合成 | [S] objc_getProperty/setProperty_atomic_copy |
| `-[ZCodeOneShotStreamOutput .cxx_destruct]` | 0x150c | `-dealloc`（MRC 等价，序一致：先 errorHandler 后 frameHandler） | [S] 勘误补齐（旧稿缺释放面） |
| `CaptureWindowImageViaSC…`（含 shared_ptr<WorkerAdmissionLease> 参） | 0x3e5a4 | `DroraCaptureWindowImageViaSC…`（lease 参省略） | [E] 主体逐块；lease [I]（0xecec/0x14e04 两调用点均 null） |
| `…_block_invoke`（dispatch_async 体） | 0x3f4bc | 同名 | [E]（w2=0/x3=0 + SCShareableContent 直发） |
| `…_block_invoke_2`（内容完成块） | 0x3f634 | 同名 | [E] 身份匹配勘正（见三-2） |
| `CompleteWindowCapture` | 0x3fefc | `DroraCompleteWindowCapture` | [E] 布局勘正（见三-1） |
| `…_block_invoke_3`（帧块） | 0x4003c | 同名 | [E] 四键解析+投影+裁剪+stopCapture 链全量 |
| `…_block_invoke_4`（ret 空块） | 0x40384 | 编译器空块 | [S] |
| `…_block_invoke.478`（setErrorHandler: 块） | 0x40470 | 匿名块（.1130 族） | [E] 不读 error 参，一律 Complete(null) |
| `…_block_invoke.480`（startCapture 完成块） | 0x405c4 | 匿名块（.1133 族） | [E] error==nil 零动作（0x405d4 cbz x1） |
| `…_block_invoke.482`（stopCapture 空完成块） | 0x407bc | 匿名块（.1134 族） | [E] `ret`——全局空块（0xb538/0xb618 两字面量） |
| `__shared_ptr_emplace<WindowCaptureWaitState…>::__on_zero_shared`（析构） | 0x407f0 | WaitState 析构函数 | [E] 布局交叉定谳（见二） |
| `FrameInfoPositiveNumber` | 0x4089c | `DroraFrameInfoPositiveNumber` | [E] 位级决策表（见三-3） |
| `FrameInfoRect` | 0x409c8 | `DroraFrameInfoRect` | [E] |
| `CopyBgraImageFromSampleBuffer` | 0x40b50 | `DroraCopyBgraImageFromSampleBuffer` | [E] 拷贝语义（见三-4） |
| `ComputeFrameContentProjection` | 0x40cf0 | `DroraComputeFrameContentProjection`（canonical 前移） | [E] 双面共证（帧块面本批/pip 测试面批次 pip-test-hooks——公式独立同解互证） |
| `TestProjectionRect` | 0x43f1c | `DroraTestProjectionRect`（随 canonical 前移） | [S] |

ObjC 元数据面：`__OBJC_$_INSTANCE_METHODS/INSTANCE_VARIABLES/PROP_LIST/CLASS_RO/METACLASS_RO`、
`_OBJC_CLASS_$_/_OBJC_METACLASS_$_/_OBJC_IVAR_$._frameHandler/_errorHandler` 双侧齐备
（nm 实测 drilled .o）。块 copy/destroy helper 26 个（DroraWeakRef 经 objc_copyWeak 复刻官方
`___copy_helper_block_ea8_32w…` 调用序列）。

## 二、WindowCaptureWaitState 布局与"魔数"定谳（0x3e688 构造 × 0x407f0 析构交叉）

- operator new **0xd8=216B** = 0x18 `__shared_ptr_emplace` 控制块头 + 0xc0 对象。
- 对象偏移：mutex@+0x00 / cv@+0x40 / stage@+0x70 / image@+0x78 / rect@+0x80..0x9f /
  **stream@+0xa0、output@+0xa8**（0x3fbcc/0x3fbdc objc_storeStrong 写入；析构 0x4083c/0x40844
  objc_release 先 output 后 stream）/ lease shared_ptr@+0xb0（0x3e714 移入，Complete 0x3ff84 摘走）。
- **魔数核对结论**：0x32AAABA7@+0x18（=对象+0x00）与 0x3CB0B1BB@+0x58（=对象+0x40）为
  **pthread 签名常量**（0x3e6e4/0x3e6fc 构造期写入）——即 `std::mutex`/`std::condition_variable`
  构造签名（_PTHREAD_MUTEX_SIG/_PTHREAD_COND_SIG 族），非独立魔数字段；自建以同型成员自然复现，
  状态机（stage 首写者字节 0x3ff5c/0x3eafc 两写点均为直写 1）一致。

## 三、勘正清单（旧稿近似 → 官方定谳）

1. **CompleteWindowCapture 释放面勘正**：官方 0x3ff84 摘取并锁外释放的是 **+0xb0 lease
   shared_ptr**（异常路径析构 `shared_ptr<WorkerAdmissionLease>` 符号实证），**不触碰**
   stream/output 两槽（生命周期归 WaitState 析构）；旧稿误在 Complete 内释放两槽。
2. **身份匹配勘正**：官方 0x3f718 块捕获 flag（pid>0 无条件置 1；pid<=0 而 bundle 非空亦置 1）
   为门；flag==1 时 owningApplication 非空 + `processID==pid` + bundleNs 非空 +
   **`caseInsensitiveCompare:`**==NSOrderedSame（0x3f788 符号实证）+
   `LivePidMatchesExpectedBundle(pid,bundle)`（0x3f7ac，已有实现复用）；旧稿 isEqualToString
   为近似。outRect **前置清零勘正删除**——官方仅成功且 rect 非 Null 单点写入（0x3e8a0）。
3. **FrameInfoPositiveNumber 位级语义**：【勘误于批次 8·recheck7】原记「bits ∈
   [1, 2^63-1]（正 denormal/normal/+inf/正 NaN 过；±0/负/负 NaN 拒）——IEEE NaN 比较
   语义差异如实复刻」与机器解码矛盾，作废。ccmp 链决策表（0x40914-0x40940，nzcv=#2
   路径直解）= 通过 ⟺ `bits ∈ [1, 0x7FEFFFFFFFFFFFFF]`（正 denormal：GateB bits-1<
   2^52-1 LO 放行；正 normal 有限：x9≤0x3FE LO 直过；+0.0：sub 借位全 1→HS 拒；
   负域：cmn x8,#1 gt 假→nzcv=#2→GateB 恒拒；±inf/NaN：|bits|≥0x7FF0000000000000→
   x9=0x3FF→HS→拒）——与 0x40cf0 内 scale 门（0x40dd4-0x40e34，0x3fe/
   0xffffffffffffe 常量族）数学等价，非「更严」。实现判定上限（生成器
   DroraFrameInfoPositiveNumber：0x7FFFFFFFFFFFFFFF→0x7FF0000000000000）与
   sck-frame-stream.py 同源段由 batches/recheck7.py G1/B1 勘正；本批 copybgra_test
   决策表 7 例中「+inf/正 NaN 过」两断言随实现勘正（重放以 recheck7 修后为准）。
4. **CopyBgraImageFromSampleBuffer 拷贝语义**：官方 `CFDataCreate` 字节拷贝（0x40c4c）后即
   Unlock（0x40c5c）→ `CGDataProviderCreateWithCFData`；格式门 0x42475241=**'BGRA'**
   （0x40b88 movk 组装字节序 B,G,R,A；旧稿注释误标 'ARGB' 勘正，与 setPixelFormat 0x3f9d0
   同字面）+ `CMSampleBufferIsValid` 门 + bpr>=w*4 + bpr*h 64 位不溢出（umulh）+
   CGImageCreate(w,h,8,32,bpr,space,**0x2002**=ByteOrder32Little|AlphaFirst,decode=null,
   interpolate=false)；旧稿零拷贝 DataProvider 包装为近似。
5. **投影 canonical 前移（跨段去重）**：0x40cf0 同一官方函数在 pip-test-hooks 面已有实现
   （批次先例）——单一实现前移至本域（编译序在前），字段/参名保持原面
   （crop/pointer/scaleX/scaleY/outW/outH）；本批勘正其 scale 门 isfinite → 官方位级正有限门
   （负 scale 官方拒而 isfinite 放行为旧稿缺口，node 单测实证行为差）。
6. **帧块 stopCapture 链勘正**：两调用点（帧块 0x40298/主线程超时 0x3eb48）均为
   `stopCaptureWithCompletionHandler:`（空完成块 0x407bc）；旧稿裸 `stopCapture` 选择子勘正。
   超时路径序：锁内直写 stage=1 → retain stream（0x3eb00）→ 锁内摘两 handlers → 解锁
   （0x3eb2c）→ 锁外 stopCapture → release。

## 四、[I] 登记（行为验证受限/结构差异）

- **SCK 运行时整链不可端到端**（本机无屏录 TCC）：订阅管线（getShareableContent→filter→
  stream→addStreamOutput→startCapture）、didOutputSampleBuffer 真帧回调、stopCapture 真实
  停流、WaitState 超时/完成竞态运行时行为——均 [I]（代码按反汇编逐块完整写出，批次 5 同裁决）。
- **dlopen 桥 vs 官方直链**：官方 `otool -L` 实证直链 ScreenCaptureKit/CoreMedia/CoreVideo
  （三 LC_LOAD_DYLIB）；本仓 binding.gyp 未链，循 CVDisplayLink 桥先例 dlopen+dlsym（含
  SCK 导出的 SCStreamFrameInfo* CFStringRef **数据符号**经句柄取址解引用）。桥载入门
  （DroraCMBridgeLoad/DroraFrameInfoKeysLoad 失败 → 帧丢弃）为 [I] 增量分支。
- **lease 参省略**：官方签名含 `shared_ptr<WorkerAdmissionLease>`；两探针调用点（0xecec/
  0x14e04）均 null 入参——WaitState 槽保留恒空 shared_ptr 对齐布局与 Complete 摘取语义 [I]。
- **MRC 环境差异**：`__weak` 局部被 clang 禁用（诊断实证）→ 官方 objc_initWeak/copyWeak/
  loadWeakRetained/destroyWeak 调用序列以 DroraWeakRef（runtime C API）复刻；`.cxx_destruct`
  ↔ `-dealloc` 释放序等价。
- **非零 origin/真窗出参 rect 数值**：投影 outRect 依赖真帧 ContentRect/ScreenRect（TCC 门后），
  端到端数值 [I]；纯几何面经 projectFrameContentForTest 单测覆盖（下）。

## 五、验证记录（本批会话内执行）

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| 补丁演练（不改真生成器） | `python3 batches/sck-frame-stream.py /tmp/sck-batch7/drill/generate-mac-rebuilt.py` | `E1a/E1b/E2 字面锚 + E3 整域段锚 + E3b 去重锚 全中`（exit 0）；生成器 14,159→14,495 行 |
| 生成 | `python3 generate-mac-rebuilt.py`（drill 目录） | `136 exports, 136 implemented`（导出面不变） |
| 编译（node-gyp 同参） | `clang++ -x objective-c++ -c src/ax_native_mac.mm …`（24.14.0 头 + node-addon-api，-std=c++17 -fno-rtti -fno-exceptions -mmacosx-version-min=12.0） | 0 error；warning 计数基线 8 = 打补后 8（本域零新增） |
| 全量链接 | `node-gyp configure/build`（drill binding.gyp，仅 mac 目标） | `build/Release/ax_native_mac_rebuilt.node` 842,376B（基线 838,936B） |
| 符号对照 | `nm -p` 双侧 grep | 域符号 1:1（见一）；ObjC 元数据/IVAR/PROP_LIST 齐备 |
| node 直调（垃圾参安全） | drilled：`captureWindowImage("x",-1,{})` / `captureWindowImageVerified(null,999999,"png",-1)`；官方副本同参 | 双侧均 `null`，进程存活 |
| 投影纯逻辑单测（官方测试钩子面） | `ZCODE_CUA_LIVE_NATIVE=1 node`（drilled addon）`projectFrameContentForTest` 13 用例 | **13/13 PASS**（含负 scaleX/scaleY 官方位级门拒——isfinite 旧稿行为差实证；非零 origin crop=[5,10,350,250]/pointer=[5,8,350,250] 数值断言） |
| 帧转换纯逻辑单测（真实 CoreMedia 合成样本，无 TCC/不截屏） | `/tmp/sck-batch7/drill/copybgra_test`（提取生成物 CM 桥+FrameInfo+CopyBgra 段的独立 harness；CVPixelBufferCreate 4x4 BGRA/ARGB + CMSampleBufferCreateForImageBuffer） | **20/20 PASS**：BGRA 拷贝出图/字节级一致（含 bpr 对齐）/bpr 透传/拷贝独立于源变更/失效样本 null/ARGB 格式 null/PositiveNumber 决策表 7 例/FrameInfoRect 3 例 |
| 编译产 .o 符号抽查 | `nm -p ax_native_mac.o \| grep …` | `DroraCopyBgraImageFromSampleBuffer`/`DroraFrameInfoPositiveNumber`/`DroraFrameInfoRect`/`DroraComputeFrameContentProjection`/`DroraCompleteWindowCapture`/块 invoke 族全在 |

未验证项（如实登记）：SCK 真流端到端（TCC）、真机出参 rect 数值——见四 [I]。
macOS14 门（0x3e5f0 `__isPlatformVersionAtLeast(1,14,0,0)`）与 quality 0.55 链保持批次 6 已验形态，本批未触碰。

## 六、补丁内容（E1a/E1b/E2 字面锚 + E3 整域段锚 + E3b 去重锚）

- E1a：SCStream 桩 `stopCapture` → `stopCaptureWithCompletionHandler:`（选择子面定谳）。
- E1b：`PipSCKFrameworkLoaded` 保留 dlopen 句柄 `g_pipSCKHandle`（帧信息键数据符号 dlsym 用）。
- E2：`DroraOneShotStreamOutput` 块签名 `CGImageRef`→`DroraCMSampleBufferRef`（官方
  0x4003c x1=sample 透传定谳）+ `dealloc`（.cxx_destruct MRC 等价）+ 死代码面登记改为激活注记。
- E3：整域段重写——WaitState 全布局/Complete（lease 摘取）/CM 桥扩展（IsValid/
  AttachmentsArray/PixelFormatType）/SCK 帧信息五键 dlsym/FrameInfo 两解析器/CopyBgra 官方
  拷贝形态/投影 canonical（含 TestProjectionRect 前移）/主体（身份 flag 门/caseInsensitiveCompare/
  outRect 单点写入/超时 stopCapture 链/1920 ceil-截断-下限 1 缩放链逐条形态）。
- E3b：pip-test-hooks 面原投影定义段 → 引用注释（同一官方函数单一实现；使用处零改动）。
