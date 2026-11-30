# SCK 与系统框架直链化 对照清单（批次 sck-framework-directlink · 2026-11-21）

域范围（批次 8 · 编译器/链接形态改动优先于源码改动）：官方 otool -L 实证三条 LC_LOAD_DYLIB
（ScreenCaptureKit/CoreMedia/CoreVideo——批次 7 已取证）对齐——binding.gyp 补链三框架 +
源码侧 dlopen/dlsym 桥全部改直链符号 + 死代码兜底面移除（官方纯直链无兜底）；
CFAbsoluteTimeGetCurrent 等 CF 系 dlsym 桥同批审视（审视结论：不存在，见 §五）。

- 官方 addon：`~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node`（sha256 a468e3b1…27cb5d，3.18.2 发行 bundle）
- 基线自建 addon：`packages/zcode-cua-helper/native/reverse/build/Release/ax_native_mac_rebuilt.node`（866,920B，生成器 14958 行基线，10 条 LC_LOAD_DYLIB）
- 演练产物：`/tmp/sck-framework-directlink-rehearsal/reverse/build/Release/ax_native_mac_rebuilt.node`（863,160B，13 条 LC_LOAD_DYLIB，0 error/15 警告全既有）
- 补丁脚本：`batches/sck-framework-directlink.py`（binding.gyp 1 锚 + 生成器 33 锚，残留断言 19 项，失败非零退出；pristine 副本二次应用与演练产物逐字节一致）
- 行为对照法：`node probe-matrix-v2.mjs <addon> <out.json> 650`（官方 6 连跑 + 补丁后 2 连跑 + 基线 2 连跑，进程隔离；真读目标 Finder pid 650——`ps axo pid,comm` 实证存活）
- 每行 [S]=官方二进制 strings/符号/otool 逐字；[E]=本 ask 实测（命令+结果在 §四）；[I]=按证据族推断

## 一、二进制取证（官方，[S]）

| 面 | 官方证据 |
| --- | --- |
| LC_LOAD_DYLIB 三框架 | `otool -L`：ScreenCaptureKit（compat 1.0.0 / current 1.0.0）、CoreMedia（1.0.0 / 3290.6.5）、CoreVideo（1.2.0 / 726.2.0）——三连出现于 QuartzCore 之后、libc++ 之前 |
| 域 U 符号 26 个 | `nm -u`：CMSampleBuffer 三（IsValid/GetImageBuffer/GetSampleAttachmentsArray）+ CVDisplayLink 六（CreateWithActiveCGDisplays/Release/SetCurrentCGDisplay/SetOutputCallback/Start/Stop）+ CVPixelBuffer 七（GetBaseAddress/GetBytesPerRow/GetHeight/GetPixelFormatType/GetWidth/LockBaseAddress/UnlockBaseAddress）+ `_OBJC_CLASS_$_` 五类（SCContentFilter/SCScreenshotManager/SCShareableContent/SCStream/SCStreamConfiguration）+ SCStreamFrameInfo 五常量（ContentRect/ContentScale/ScaleFactor/ScreenRect/Status） |
| 类引用面 | 官方**无** SCWindow/SCRunningApplication 类 ref（二者仅经 `owningApplication` 实例引用）——本仓同为实例 cast、不以类名发消息，U 集不含该二类 |
| SDK 原型核对 | SCStream.h:390 `typedef NSString * SCStreamFrameInfo`（常量即 NSString *const 数据符号，:395 extern）；SCShareableContent.h:162 `+ getShareableContentExcludingDesktopWindows:…`（**类方法**）；SCScreenshotManager.h:152 `+ captureImageWithFilter:…`（**类方法**，macOS 14.0 门在调用点运行时判）；CVPixelBuffer.h:350 `typedef CVImageBufferRef CVPixelBufferRef`（CV 函数可用 CVImageBufferRef 实参直调） |

## 二、实现说明（补丁内容）

- **binding.gyp**（+6 行）：mac 目标 OTHER_LDFLAGS 在 CoreGraphics 后追加 `-framework ScreenCaptureKit / CoreMedia / CoreVideo`（AppKit/ApplicationServices/CoreGraphics 等已链框架不动）。
- **CVDisplayLink 桥退役**：`PipLoadCoreVideoBridge` + 六函数指针 + `g_pipCVBridgeReady` 全删；`#include <CoreVideo/CVDisplayLink.h>` 保留，新增 `<CoreVideo/CVPixelBuffer.h>`、`<CoreMedia/CMSampleBuffer.h>`；startDisplayLinkLocked/stopDisplayLinkLocked 六调用点直调（回调 PipDisplayLinkCallback 签名与 CVDisplayLinkOutputCallback 逐参一致，免 cast）。
- **CoreMedia/CoreVideo 桥退役**：`g_pipCMBridge` 十函数指针 + `DroraCMBridgeLoad` 全删；CopyBgraImageFromSampleBuffer/帧块直调十符号；不透明 `DroraCMSampleBufferRef` typedef 退役，改用头文件真 `CMSampleBufferRef`（DroraOneShotStreamOutput ivar/属性/方法/块签名 6 处同改，ABI 同指针）。
- **SCK 桥退役 + 桩类晋升**：`PipSCKFrameworkLoaded`/`PipSCKAvailable`/`g_pipSCKLoaded`/`g_pipSCKHandle` 全删；七个 `DroraSCStubSC*` @interface+@implementation 桩晋升为 SCK 真名 @interface（**仅声明、无 @implementation**——类实体来自直链框架，`nm` 实证自建产物 SC* 类定义符号 0 个，无双 addon 类冲突）；SCShareableContent/SCScreenshotManager 两选择子按 SDK 定为 `+` 类方法；12 处 `NSClassFromString(@"SC…")` 动态查找改类名直发。
- **SCStreamFrameInfo 五常量直引用**：`DroraFrameInfoKeysLoad`/`g_pipFrameInfoKeys` dlsym 句柄解析桥退役，改 `extern "C" { extern NSString *const SCStreamFrameInfo…; }` 五声明（匿名 namespace 内 extern "C" 先例=本文件 objc_initWeak 块）。
- **死代码兜底移除（官方无兜底）**：派发块 SCK 加载门+类缺失回退（8223/8279 族）、startResolvedVerifiedWindow 门（11992）、captureVerifiedOnce 双门（12043）、PipSCKResolveSCWindow 门（12555）、worker OnOK filterCls 查找（12631）、CopyBgra/帧块桥载入门（8057/8343）。
- 净效果：生成器 14958 → 14775 行（+122/−305）；残留断言 19 项（DroraSCStub/PipSCK*/g_pipCM*/g_pipCV*/NSClassFromString(@"SC/三框架 dlopen 路径等全零残留）。Security/SkyLight/sqlite3/responsibility/CGWindowListCreateImage 等**他域** dlopen 桥不动（补丁后 .mm 尚余 8 条非本域 dlopen 路径）。

## 三、链接/符号形态对照（[E] 全本 ask 实测）

| 检查 | 结果 |
| --- | --- |
| otool -L 三框架 | ScreenCaptureKit（1.0.0/1.0.0）、CoreMedia（1.0.0/3290.6.5）、CoreVideo（1.2.0/726.2.0）——compat/current 与官方**逐字相同**；三连位置（CoreGraphics 后、libc++ 前）与官方相对序一致 |
| 域 U 符号 | 26/26 与官方 `nm -u` 集合 diff 为空（DOMAIN-U-SET-IDENTICAL）——"U 符号随直链涌现"达成 |
| SC* 定义符号 | 0 个（纯外部引用，无类实体发射；同进程双载官方+自建 136/136 导出面 identical） |
| codesign | `codesign -v` exit 0（链接后 ad-hoc 签名有效） |

## 四、行为回归（probe-matrix-v2 双 addon 对照，[E]）

命令：`node probe-matrix-v2.mjs <addon> <out.json> 650`（G1 垃圾参状态/查询 + G2 真读链 + G3 只读状态机 + G4 写域参数校验——无真实注入/截屏/剪贴板写）。
样本：官方 ×6（runs 1-6）、补丁后二进制 ×2（runs 4,5）、补丁前基线二进制 ×2（runs 1,2）。

| 检查 | 结果 |
| --- | --- |
| 官方自差集（15 对并集） | 4 条目：captureApp[650,null,null]（元素树计数）、elementAtPoint[400,300]、listApplications["x"]（运行 app 数）、clickElementAtPoint[1,2]（点主 pid 69852↔8786 摆动）——环境噪音 |
| **净差（补丁后 vs 基线，双方各自 2 连跑稳定）** | **0 条行为翻转**（全矩阵）——形态改动零行为回归，底线达成 |
| captureApp 逐叶对照（补丁后 vs 基线） | 0 叶差（"新值"旗标为自噪声条目上精确 JSON 组合从未被采样的伪信号；app.active=false 官方 6 连跑全同） |
| 预存分歧（非本批引入） | elementAtPoint(400,300)：官方→AXGroup（pid 69852=ZCode 自身窗口），基线与补丁后均 null——补丁前后一致，属 AX 读链域缺口，登记不属本域 |
| 同进程双载冒烟 | 官方+补丁后同 require：pipIsRunning/pipStackCount/ghostState/screenCaptureStatus 形态一致（isScreenCaptureSupported 双侧均 undefined，对称） |

## 五、审视项：CFAbsoluteTimeGetCurrent 等 CF 系 dlsym 桥

`grep -n "CFAbsoluteTimeGetCurrent" 生成器` → 仅 1 处注释（2517 行 CFTimeInterval 位模式叙述）；`.mm` 0 命中；无任何 CF 函数经 dlsym 解析（CoreFoundation 基线即 LC_LOAD_DYLIB 直链）。**无可改对象，无改动**。

## 六、编译演练（/tmp 独占目录全链）

```
cp generate-mac-rebuilt.py binding.gyp data/ → /tmp/sck-framework-directlink-rehearsal/reverse/
python3 batches/sck-framework-directlink.py generate-mac-rebuilt.py binding.gyp   # 1+33 锚全中
python3 generate-mac-rebuilt.py            # 136 exports, 136 implemented
node node-gyp.js configure && cd build && make ax_native_mac_rebuilt.node
  # 0 error；15 警告=既有族（unused-function×7/deprecated/reorder-ctor/sign-compare/receiver-expr×2/…）
  # 初版曾现 3 条 -Wobjc-method-access（桩晋升初稿将两类方法声明为 -），按 SDK 勘正为 + 后归零
```
win 目标未编（演练副本未拷 ax_native_win.cc，同先例只验 mac target）。binding.gyp include 演练期本地化（`../../../../node_modules/node-addon-api` → `node_modules/node-addon-api`），非补丁内容。

## 七、已知分歧与未验证项（limitations，如实）

1. **SCK 运行时链路不可端到端观测**（本机无屏幕录制 TCC，同批次 5/6/7 裁决）：直链形态以链接面（otool -L/compat 版本）、U 符号集、加载冒烟、probe 净差 0 验证；帧流行为仍按反汇编复刻标 [I]。
2. **最低加载版本实际升至 macOS 12.3**（ScreenCaptureKit 框架引入版）：LC_LOAD_DYLIB 硬依赖，12.0-12.2 系统上 addon 拒载——**官方同约束**（官方同样带此三条 load command），deployment target 12.0 不变；这是形态对齐的有意后果。
3. **官方 otool -L 尚余 Cocoa/Security/QuartzCore 未直链**——他域（Security 现行 dlopen 桥为批次 4 决策；Cocoa/QuartzCore 未处理），本域范围仅三框架，未越界。
4. elementAtPoint 预存分歧（§四）非本域引入，未修。
5. 真生成器/binding.gyp 本批未改动（演练于 /tmp 副本）；补丁应用后需重跑生成器再生 `src/ax_native_mac.mm` 并删 `build/` 重新 `node-gyp configure build`（gyp 改动需重新 configure）。
6. probe 官方值域采样 6 次：captureApp 精确 JSON 级组合空间未穷尽——以逐叶对照 + 基线翻转 0 为净差判据（见 §四）。
