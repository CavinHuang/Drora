
#include <napi.h>
#include <uv.h>  // 5h ghost 泵：uv_timer 16ms 驱动 Tick（官方 PumpNSRunLoopTimer 同构）[S]
#import <AppKit/AppKit.h>  // PiP 段 ObjC 类（NSPanel/NSImageView/NSBezierPath）
#import <QuartzCore/QuartzCore.h>  // [批次 ghost-render] 5g 渲染栈（CAShapeLayer/
// CATextLayer/CATransaction/CABasicAnimation/CAAnimationGroup；binding.gyp 补链）
#include <pthread.h>  // （历史保留）主线程判定原用 pthread_main_np；2026-11-21 不追清单再审①/③ 全量换官方
// [NSThread isMainThread] 形态（官方 0x8366c 类引用 + 0x83670 objc_msgSend$isMainThread，U 集无 _pthread_main_np）——语义等价
// （均判宿主主 pthread），U 集去 _pthread_main_np、补 _NSThread。
#include <atomic>  // PiP 帧投递限流计数
#import <AppKit/NSEvent.h>
#import <AppKit/NSScreen.h>
#import <AppKit/NSWorkspace.h>
#import <AppKit/NSRunningApplication.h>
#import <AppKit/NSApplication.h>
#import <AppKit/NSBitmapImageRep.h>
#import <AppKit/NSGraphics.h>
#include <CoreGraphics/CoreGraphics.h>
#include <ApplicationServices/ApplicationServices.h>
#import <ImageIO/ImageIO.h>  // CGImageSource/Destination（misc-review 批 [S]）
#include <Security/Security.h>
#include <Carbon/Carbon.h>
#include <dlfcn.h>  // TCC.db 直读域：dlopen/dlsym 弱解析 libsqlite3（官方同款）[S]
#include <cstdlib>  // TCC.db 直读域：getenv("HOME") 拼用户库路径（官方 0x19150）[S]
#include <time.h>  // clock_gettime_nsec_np：官方 EnforceActiveState 逐事件时间戳模式
#include <cmath>  // readElement 域：std::isfinite（官方 0xd7ac 有限坐标门）[S]
#include <sys/socket.h>
#include <sys/un.h>
#include <sys/sysctl.h>  // micro-stray S8：kinfo_proc/KERN_PROC（官方 ParentProcessPid 0x1fe8 sysctl）[S]
#include <bsm/libbsm.h>  // Helper 身份签名族：audit_token_to_euid/to_pid 唯一声明处（官方 0x5ea8/0x5ebc）
#include <unistd.h>  // Helper 身份签名族：getpid 本进程短路（官方 IsCuaHelperGhostOverlay 0x8fe28/0x8ffd4）
#include <sys/ucred.h>
#include <dlfcn.h>
#include <algorithm>
#include <chrono>
#include <cmath>
#include <condition_variable>
#include <map>
#include <mutex>
#include <string>
#include <thread>
#include <tuple>
#include <unordered_map>
#include <unordered_set>
#include <vector>
#include <errno.h>
#include <signal.h>

#include "ax_native_shared.h"  // [duotu19] 跨 TU 共享面

// ax_native ax_macos 语义重建源文件（[duotu19-步2] 官方 5 TU 同构主 TU——5a 注册+
// 校验面 / 5b 只读+行为域 / 5c AX+capture 族 / 5d 动作域+ToPid/Verified / 5e displays
// 门控 / 5h pasteboard / 5i 窗口分类与对话框面 / 5j env 门；ghost/bg-input/pip/
// window-event-mask 四域已拆独立 TU，共享面见 ax_native_shared.h）。
// parity 锚=官方 3.17.2 ax_native.node sha256 b169b8dc…ceaea。本文件由
// generate-mac-rebuilt.py 生成——改实现改生成器，勿手编（manifest 七十轮事故教训）。

namespace {

Napi::Value NotImplemented(const Napi::CallbackInfo &info, const char *name) {
  Napi::Error::New(info.Env(), std::string("ax_native_mac(rebuilt) method not yet restored: ") + name)
      .ThrowAsJavaScriptException();
  return info.Env().Undefined();
}

bool IsArgNumber(const Napi::CallbackInfo &info, size_t i) { return info[i].IsNumber(); }
bool IsArgString(const Napi::CallbackInfo &info, size_t i) { return info[i].IsString(); }
bool IsArgObject(const Napi::CallbackInfo &info, size_t i) { return info[i].IsObject(); }
bool IsArgBool(const Napi::CallbackInfo &info, size_t i) { return info[i].IsBoolean(); }
bool IsArgStringNonEmpty(const Napi::CallbackInfo &info, size_t i) {
  return info[i].IsString() && info[i].As<Napi::String>().Utf8Value().size() > 0;
}
bool IsArgStringOrNull(const Napi::CallbackInfo &info, size_t i) {
  return info[i].IsNull() || info[i].IsString();
}

// —— AX 工具层 ——
static CGFloat MainScreenHeight() { return [NSScreen mainScreen].frame.size.height; }
// [E] 坐标系：官方输出=CG 全局（主屏左上原点）；AX frame=AppKit（左下）→ y 翻转。
static void CgFlipBounds(double x, double y, double w, double h, double out[4]) {
  out[0] = x; out[1] = MainScreenHeight() - (y + h); out[2] = w; out[3] = h;
}
// [批次25 axread25] [S] 官方 bounds 分量取整两形态（BoundsArray@0x2d97c 与 BuildElement
// 0x3d3dc-0x3d684 内联体逐指令同款）：
//  坐标 x/y（0x2da18-0x2da58）：|位型|>DBL_MAX（NaN/Inf）→0；否则上钳 INT32_MAX（fcmp gt +
//  fcsel）、下钳 INT32_MIN（fmaxnm）→ fcvtzs w（向零截断、int32 饱和）。
//  尺寸 w/h（0x2db7c-0x2dbc0）：位型判 v>0 且有限（负值/±0/NaN/Inf → 0）→ min(v, INT32_MAX)
//  → fcvtzs w。
static int32_t AxBoundCoordToInt(double v) {
  if (!std::isfinite(v)) return 0;
  if (v > 2147483647.0) v = 2147483647.0;
  if (v < -2147483648.0) v = -2147483648.0;
  return (int32_t)v;
}
static int32_t AxBoundExtentToInt(double v) {
  if (!(v > 0.0) || !std::isfinite(v)) return 0;
  if (v > 2147483647.0) v = 2147483647.0;
  return (int32_t)v;
}
static void AxBoundsToIntInPlace(double b[4]) {
  b[0] = (double)AxBoundCoordToInt(b[0]);
  b[1] = (double)AxBoundCoordToInt(b[1]);
  b[2] = (double)AxBoundExtentToInt(b[2]);
  b[3] = (double)AxBoundExtentToInt(b[3]);
}
static bool AxCopyAttr(AXUIElementRef el, CFStringRef attr, CFTypeRef *out) {
  if (el == nullptr || out == nullptr) return false;
  *out = nullptr;
  return AXUIElementCopyAttributeValue(el, attr, out) == kAXErrorSuccess && *out != nullptr;
}
static std::string CFStringToStd(CFStringRef s) {
  // [S] 官方 CFStringToStd@0x2b774 全函数逐块（批次 7 micro-stray S2，补 U 符号
  // _CFStringGetBytes；旧实现 CFStringGetCStringPtr/CFStringGetCString 双段改官方
  // 单段形态）：
  //  null → 空串（0x2b790 cbz → SSO 空返回）；
  //  len=CFStringGetLength（0x2b79c），len 钳 0x40000=262144（0x2b7a0-0x2b7a8
  //  csel lt——超长输入按官方截断）；
  //  maxBytes=CFStringGetMaximumSizeForEncoding(len,UTF8)（0x2b7b8）同钳 0x40000
  //  （0x2b7bc-0x2b7c0 csel）；≤1 → 空串（0x2b7c4 cmp #0x1 csinc——0/1 字节无内容）；
  //  缓冲：maxBytes<0x18 走 SSO 23B（0x2b7cc b.ge 0x2b800 分岔），否则堆
  //  (maxBytes|7)+1（0x2b800-0x2b814 csinc——libc++ 容量推荐式，worst-case 字节
  //  数全覆盖不截断多字节；2026-11-20 iTerm AXTextArea 50165B 全文行为保持）；
  //  CFStringGetBytes(s, range(0,len), UTF8, lossByte=0, false, buf, cap, &used)
  //  （0x2b858-0x2b874 六参逐寄存器）；resize(used>0?used:0)（0x2b87c-0x2b888
  //  bic x1,x8,x8,asr#63——负/0 归 0）。
  if (s == nullptr) return "";
  const CFIndex len = CFStringGetLength(s);
  const CFIndex clampedLen = len < 0x40000 ? len : 0x40000;  // [S] 0x2b7a4 csel
  if (clampedLen <= 0) return "";
  const CFIndex maxBytes = CFStringGetMaximumSizeForEncoding(clampedLen, kCFStringEncodingUTF8);
  const CFIndex byteCapRaw = maxBytes < 0x40000 ? maxBytes : 0x40000;  // [S] 0x2b7bc csel
  if (byteCapRaw <= 1) return "";  // [S] 0x2b7c4 csinc（≤1 字节 → 空）
  std::string out((size_t)((byteCapRaw | 7) + 1), '\0');  // [S] 0x2b800 容量式
  CFIndex used = 0;
  CFStringGetBytes(s, CFRangeMake(0, clampedLen), kCFStringEncodingUTF8, 0, false,
                   (UInt8 *)&out[0], (CFIndex)out.size(), &used);  // [S] 0x2b874
  out.resize(used > 0 ? (size_t)used : 0);  // [S] 0x2b87c bic
  return out;
}
// 返回 attr 是否存在（区分 unsupported → 字段省略语义）
static inline void DroraDiagSetOp(uint8_t op);  // [批次25 axread25] 前向声明（定义在 AxCaptureDiagnosticState 段，晚于本段）
// [批次25 axread25] [S] 官方 CopyStringAttr@0x2d47c 入口按属性名写诊断 op（CFEqual×7 链
// 0x2d4a8-0x2d5e4：AXRole=8/AXSubrole=9/AXTitle=0xa/AXDescription=0xb/AXHelp=0xd/
// AXIdentifier=0xe/AXValue=0xf，其余属性不写；写点 strb [state+0x19] 0x2d608）——
// captureAppDiagnostic.lastOperation 在逐属性回退路径上的码位来源（旧稿缺：回退路径
// 读超时后 lastOperation 停留在前一码位）。
static inline void AxDiagOpForStringAttr(CFStringRef attr) {
  int op = 0;
  if (CFEqual(attr, CFSTR("AXRole"))) op = 8;
  else if (CFEqual(attr, CFSTR("AXSubrole"))) op = 9;
  else if (CFEqual(attr, CFSTR("AXTitle"))) op = 0xa;
  else if (CFEqual(attr, CFSTR("AXDescription"))) op = 0xb;
  else if (CFEqual(attr, CFSTR("AXHelp"))) op = 0xd;
  else if (CFEqual(attr, CFSTR("AXIdentifier"))) op = 0xe;
  else if (CFEqual(attr, CFSTR("AXValue"))) op = 0xf;
  else return;
  DroraDiagSetOp((uint8_t)op);
}
// [批次25 axread25] [S] 官方 CopyBoolAttr@0x2dd74-0x2de10：AXEnabled=0x12 / AXFocused=0x13 /
// AXMain=0x14，其余属性不写。
static inline void AxDiagOpForBoolAttr(CFStringRef attr) {
  if (CFEqual(attr, CFSTR("AXEnabled"))) DroraDiagSetOp(0x12);
  else if (CFEqual(attr, CFSTR("AXFocused"))) DroraDiagSetOp(0x13);
  else if (CFEqual(attr, CFSTR("AXMain"))) DroraDiagSetOp(0x14);
}
static bool CopyStringAttr(AXUIElementRef el, CFStringRef attr, std::string &out) {  // C1SYM12：官方 CopyStringAttr(..., STR&) 引用出参形态
  AxDiagOpForStringAttr(attr);  // [批次25 axread25] [S] 0x2d49c-0x2d608
  CFTypeRef v = nullptr;
  if (!AxCopyAttr(el, attr, &v)) return false;
  const bool isStr = CFGetTypeID(v) == CFStringGetTypeID();
  if (isStr) out = CFStringToStd((CFStringRef)v);  // [S] 0x2d644-0x2d670：仅 CFString 写出参（C1SYM12 引用出参）
  CFRelease(v);
  return isStr;  // [批次25 axread25] [S] 0x2d640 cset：非 CFString 的成功值=返回 false 且出参不动（旧稿 true+空串）
}
// [E] 2026-11-21 受控 E2E（ax-actions 批⑧）：官方 pressFocusDiagnostics 的
// elementFocused/elementSelected 系属性读失败→-1（退化元素实测），非 0。
namespace {  // —— C1SYM12：官方 __ZN12_GLOBAL__N_112_GLOBAL__N_115ReadBoolAttrTri 双层匿名 ns 形态 ——
__attribute__((noinline)) static int ReadBoolAttrTri(AXUIElementRef el, CFStringRef attr) {  // [批次25 axread25] 官方 0x42eac 独立 t 符号（瘦身后在 -O3 下被全内联消隐，钉住外联发射）
  CFTypeRef v = nullptr;
  if (!AxCopyAttr(el, attr, &v)) return -1;
  // [批次25 axread25] [S] 官方 ReadBoolAttrTri@0x42eac：err/值空/非 CFBoolean → -1
  //（0x42f14 mov w19,#-1），CFBoolean → 0/1；无 CFNumber 分支（旧稿有且非布尔返回 0）。
  int r = -1;
  if (CFGetTypeID(v) == CFBooleanGetTypeID()) r = CFBooleanGetValue((CFBooleanRef)v) ? 1 : 0;
  CFRelease(v);
  return r;
}
}  // namespace（S3a-ReadBoolAttrTri）
// [b21-f3-C4] 官方 __ZN12_GLOBAL__N_120CopyOptionalBoolAttrEPK13__AXUIElementPK10__CFString
// @0x3932c（164B）宿主内联提取件（collect 段 selected 槽 0x35ae0-0x35b4c 原内联体
// 上移；[S] 官方 0x3932c 出参 null 预置→0x39340-0x3934c AXUIElementCopyAttributeValue
// （attr 形参）→CFGetTypeID==CFBooleanGetTypeID 门→CFBooleanGetValue→CFRelease；
// 仅成功读取且 CFBoolean 槽发键——非 CFBoolean 成功值=发 false 键（本仓旧内联
// 同语义）；返回 {has,value} 二元（官方 w0 单寄存器承载同族值面））。
struct OptionalBool {
  bool has;
  bool value;
};
__attribute__((used))  // [b21-f3-C4] 防 -Os 内联消除（collect selected 槽单点消费）
static OptionalBool CopyOptionalBoolAttr(AXUIElementRef el, CFStringRef attr) {
  OptionalBool r{false, false};
  CFTypeRef v = nullptr;
  // [批次25 axread25] [S] 0x39340-0x39344：官方函数体不读形参 attr，恒读 "AXSelected"
  //（cfstring@0xb5a18）；现有两个调用点均传 AXSelected，值面不变。
  (void)attr;
  if (AxCopyAttr(el, CFSTR("AXSelected"), &v)) {
    const bool isBool = CFGetTypeID(v) == CFBooleanGetTypeID();
    if (isBool) r.value = CFBooleanGetValue((CFBooleanRef)v);
    CFRelease(v);
    r.has = isBool;  // [批次25 axread25] [S] 0x3937c b.ne→0x393ac：非 CFBoolean 成功值 has=false（旧稿恒 true）
  }
  return r;
}
static bool CopyBoolAttr(AXUIElementRef el, CFStringRef attr, bool dflt) {
  AxDiagOpForBoolAttr(attr);  // [批次25 axread25] [S] 0x2dd74-0x2de10
  CFTypeRef v = nullptr;
  if (!AxCopyAttr(el, attr, &v)) return dflt;
  bool r = dflt;
  if (CFGetTypeID(v) == CFBooleanGetTypeID()) r = CFBooleanGetValue((CFBooleanRef)v);
  CFRelease(v);
  return r;  // [批次25 axread25] [S] 0x2de44 b.ne→0x2de58：仅 CFBoolean 取值，其余（含 CFNumber）回落缺省——旧稿多一条 CFNumber 分支
}
// [T] CopyPoint@0x2d748（204B）/CopySize@0x2d814：官方单属性出参形——
// AXUIElementCopyAttributeValue 单读 → CFGetTypeID==AXValueGetTypeID 类型门 →
// AXValueGetType==CGPoint(1)/CGSize(2) 枚举门 → AXValueGetValue 写出参
//（0x2d798-0x2d7e8 逐站；失败出参不动返 false）。
__attribute__((noinline)) static bool CopyPoint(AXUIElementRef el, CGPoint &out) {
  DroraDiagSetOp(0x10);  // [批次25 axread25] [S] 0x2d764-0x2d780：copy_attribute:AXPosition
  CFTypeRef v = nullptr;
  if (el == nullptr || !AxCopyAttr(el, kAXPositionAttribute, &v) || v == nullptr) return false;
  bool ok = false;
  if (CFGetTypeID(v) == AXValueGetTypeID() && AXValueGetType((AXValueRef)v) == kAXValueTypeCGPoint)
    ok = AXValueGetValue((AXValueRef)v, kAXValueTypeCGPoint, &out);
  CFRelease(v);
  return ok;
}
__attribute__((noinline)) static bool CopySize(AXUIElementRef el, CGSize &out) {
  DroraDiagSetOp(0x11);  // [批次25 axread25] [S] 0x2d830-0x2d84c：copy_attribute:AXSize
  CFTypeRef v = nullptr;
  if (el == nullptr || !AxCopyAttr(el, kAXSizeAttribute, &v) || v == nullptr) return false;
  bool ok = false;
  if (CFGetTypeID(v) == AXValueGetTypeID() && AXValueGetType((AXValueRef)v) == kAXValueTypeCGSize)
    ok = AXValueGetValue((AXValueRef)v, kAXValueTypeCGSize, &out);
  CFRelease(v);
  return ok;
}
static bool AxFrameAttr(AXUIElementRef el, double b[4]) {
  // [E] AX 原始 frame 即官方输出坐标（左上原点；menubar {0,0,2560,30}→[0,0,2560,30]，
  // 关于本机 {0,1440,0,0}→[0,1440,0,0]，实测无翻转）。cursorPoint 的翻转仅 NSEvent 路径。
  // [kuaizhao-batch14] 形态 rider：AxFrameAttr 一对二（CopyPoint/CopySize 官方
  // 出参形承载）；读序保持 pos→（成功才）size，输出契约不变（任一失败全零）。
  CGPoint p{}; CGSize sz{};
  const bool okP = CopyPoint(el, p);
  const bool okS = okP ? CopySize(el, sz) : false;
  if (!okP || !okS) { b[0] = b[1] = b[2] = b[3] = 0; return false; }
  b[0] = p.x; b[1] = p.y; b[2] = sz.width; b[3] = sz.height;
  return true;
}
static bool AxEditableValue(AXUIElementRef el) {
  // [E] AXEditable 属性读 err-25205；官方 editable=AXUIElementIsAttributeSettable(AXValue)（搜索框 true）
  Boolean settable = false;
  return el != nullptr &&
         AXUIElementIsAttributeSettable(el, kAXValueAttribute, &settable) == kAXErrorSuccess &&
         settable;
}
static std::string AxTitleOrDescription(AXUIElementRef el) {
  // [E] 官方 title 解析链（逐节点实测反推）：
  //  ① AXTitle 非空（空串=缺失，继续回退——AXMenuItem ""+ident "_NS:1101" → ident 胜出）
  //  ② AXMenu 专属：AXParent 的标题（Apple 菜单→"Apple"、访达菜单→"访达"、服务→"服务"）
  //  ③ AXDescription 非空（桌面组→"桌面"、AXTable→"搜索结果"）
  //  ④ AXIdentifier 非空（menubar "_NS:1088"、空 title 菜单项 "_NS:1101"）
  //  ⑤ ""（Apple 菜单分隔项 title:"" 且无 ident/desc）
  std::string t;
  if (CopyStringAttr(el, kAXTitleAttribute, t) && !t.empty()) return t;
  std::string role = CopyStringAttr(el, kAXRoleAttribute, t) ? t : "";
  if (role == "AXMenu") {
    AXUIElementRef parent = nullptr;
    if (AxCopyAttr(el, kAXParentAttribute, (CFTypeRef *)&parent) && parent != nullptr) {
      std::string pt;
      if (CopyStringAttr(parent, kAXTitleAttribute, pt) && !pt.empty()) {
        CFRelease(parent);
        return pt;
      }
      CFRelease(parent);
    }
  }
  if (CopyStringAttr(el, kAXDescriptionAttribute, t) && !t.empty()) return t;
  if (CopyStringAttr(el, kAXIdentifierAttribute, t) && !t.empty()) return t;
  return "";
}
[[maybe_unused]] static std::string AxTitleOrDescForPreview(AXUIElementRef el) {
  // preview 链不用 Identifier（[E] preview 实测字节一致不含 _NS 杂项）
  // A5 批次10：旧 BuildTextPreview 消费链已换官方 CollectWindowTextPreview
  // 模型（hunk7），本函数暂无消费者——保留形态防 unused-function 告警。
  std::string t;
  if (CopyStringAttr(el, kAXTitleAttribute, t)) return t;
  if (CopyStringAttr(el, kAXDescriptionAttribute, t)) return t;
  return "";
}
static int32_t AxPidOf(AXUIElementRef el) {
  int32_t pid = -1;
  if (el != nullptr) AXUIElementGetPid(el, &pid);
  return pid;
}
// [T] CopyActions@0x393d0（496B）：官方形 vector<string> 返回 + size_t* 计数位
//（CFArrayGetCount 后 csel min(count,64) 截断门 0x39440 cmp #0x40）。
static void LimitSnapshotText(std::string &s, size_t limit, size_t *budget);  // [批次25 axread25] 前向声明（定义在 LimitSnapshotText 段，晚于本段）
// [批次25 axread25] [S] 官方 CopyActions@0x393d0 全函数：入口诊断 op=0x1b
//（copy_action_names，0x393f4-0x39410）；逐项 CFString 类型门（0x3947c-0x39490，非
// CFString 项跳过不收）→ CFStringToStd → LimitSnapshotText(0x400, visited)
//（0x394ac/0x39528）；visited 非空时即文本账本指针——账本为 0 即止（0x394dc-0x394e0）
// 且每项按串长递减；上限 min(count,64)（0x39444 csel）。旧稿无类型门/Limit，
// visited 为弃置形态位。
__attribute__((noinline)) static std::vector<std::string> CopyActions(AXUIElementRef el,
                                                                     size_t *visited) {
  DroraDiagSetOp(0x1b);
  std::vector<std::string> names;
  CFArrayRef arr = nullptr;
  if (el != nullptr && AXUIElementCopyActionNames(el, &arr) == kAXErrorSuccess && arr != nullptr) {
    const CFIndex n = CFArrayGetCount(arr);
    for (CFIndex i = 0; i < n && i < 64; i++) {  // [S] 官方截断门
      if (visited != nullptr && *visited == 0) break;  // [S] 0x394dc 账本燃尽即止
      const void *item = CFArrayGetValueAtIndex(arr, i);
      if (item == nullptr || CFGetTypeID(item) != CFStringGetTypeID()) continue;  // [S] 0x39480-0x39490
      std::string name = CFStringToStd((CFStringRef)item);
      LimitSnapshotText(name, 0x400, visited);  // [S] 0x394ac/0x39528
      names.push_back(std::move(name));
    }
    CFRelease(arr);
  }
  return names;
}
static Napi::Array AxActionNamesArray(Napi::Env env, AXUIElementRef el) {
  std::vector<std::string> names = CopyActions(el, nullptr);
  Napi::Array arr = Napi::Array::New(env, (uint32_t)names.size());
  for (size_t i = 0; i < names.size(); i++)
    napi_set_element(env, arr, (uint32_t)i, Napi::String::New(env, names[i]));
  return arr;
}
// —— readElement/elementAtPoint 共享单元素载荷构造（官方 BuildElement 无 children 路径复刻）——
// [S] 官方 BuildElement@0x3cf64：readElement@0xd1a0 与 elementAtPoint@0xd934 均以
// w4=0（无 children）调用同一构造器；键序 ref,role,subrole?,title?|description?,
// value?,bounds,enabled,focused,selected?,selected_text_range?,actions,editable,
// ownerPid。逐键条件字节级取证：subrole/title 读成功即发（含空串，无非空门）
// 0x3d158/0x3d1dc；title←AXTitle 失败才读 AXDescription 发 description（互斥
// 0x3d1dc cbz 分支）；value=CoerceAxValueToString（0x2e2ec）；enabled=
// CopyBoolAttr(AXEnabled,true)（0x3d6f0 mov w2,#1）；focused 默认 false
// （0x3d768 mov w2,#0）；selected 三态 CopyOptionalBoolAttr(AXSelected)
// （0x3932c，非 CFBoolean 亦省键）；selected_text_range 仅 AXSelectedTextRange
// 读成功且 AXValue CFRange 解析成功才发（0x3d858-0x3d8ac 失败完全省键）；
// actions 恒发（≤64 项）；editable 忽略错误码只看 out（0x3da70 ldrb）。
// [E] 2026-11-20 双 addon 对照（Finder 721 全树 25 角色各 3 样本 + QQLive 705
// menubar 段）验证：旧实现 title 恒发（fallback 链取 desc/identifier）、
// selected_text_range 恒 [0,0]、enabled 读失败默认 false、description 非空门
// 全部与官方分歧（721 采样 149 处键差异归因于这四条）。
static bool CoerceAxValueToString(CFTypeRef v, std::string &out) {  // C1SYM12：官方 CoerceAxValueToString(void const*, STR&) 引用出参形态
  // [S] 官方 CoerceAxValueToString@0x2e270 逐分支复刻：CFString→UTF8 原串；
  // CFNumber→double，NaN/Inf（位域>DBL_MAX 检查 0x2e30c/0x2e318）或超出
  // [-2^63,2^63]（fcmp/fccmp 链）或 trunc(d)!=d（frintz 0x2e31c+fccmp 0x2e338）
  // → "%g"，否则 "%lld"；CFBoolean→"true"/"false"（0x2e354-0x2e37c）；其它类型
  // false（0x2e384 省键）。[E] 整数路径（"0"/"224"/"1"）与 Finder 721
  // AXValueIndicator/AXScrollBar/AXSplitter/AXRadioButton 官方输出一致；
  // %g/true/false 分支无本机样本，按反汇编复刻。
  if (v == nullptr) return false;
  if (CFGetTypeID(v) == CFStringGetTypeID()) {
    out = CFStringToStd((CFStringRef)v);  // C1SYM12：引用出参
    return true;
  }
  if (CFGetTypeID(v) == CFNumberGetTypeID()) {
    double d = 0;
    CFNumberGetValue((CFNumberRef)v, kCFNumberDoubleType, &d);
    double t = (double)(long long)d;
    char buf[64];
    if (d == d && d >= -9223372036854775808.0 && d < 9223372036854775808.0 && d == t) {
      snprintf(buf, sizeof(buf), "%lld", (long long)d);
    } else {
      snprintf(buf, sizeof(buf), "%g", d);
    }
    out = buf;  // C1SYM12：引用出参
    return true;
  }
  if (CFGetTypeID(v) == CFBooleanGetTypeID()) {
    out = CFBooleanGetValue((CFBooleanRef)v) ? "true" : "false";  // C1SYM12：引用出参
    return true;
  }
  return false;
}
// [kuaizhao-batch14] 官方面 BuildElement@0x3cf64（4,792B 独立 t 符号；调用面
// CopyStringAttr×4/CopyBoolAttr×2/CopyPoint/CopySize/CoerceAxValueToString/
// CopyOptionalBoolAttr/CopyActions/StoreToken——单元素独立内联链，不调
// CollectElementSnapshot/ElementSnapshotToNapi，readElement@0xd1a0 与
// elementAtPoint@0xd934 均 w4=0 调用）。int/int*/int/time_point/AXUIElementRef
// 为形态位（行为面=既有 [E] 逐键验证载荷不动）。
static std::string StoreToken(AXUIElementRef el, int pidCtx, std::optional<uint64_t> token);  // [批次25 axread25] 前向声明（定义在句柄注册表段，晚于本函数）
__attribute__((noinline)) static Napi::Object BuildElement(
    Napi::Env env, AXUIElementRef el, int kind, int *registered, int withChildren,
    const std::string &ref, std::chrono::steady_clock::time_point deadline,
    AXUIElementRef extra) {
  (void)registered; (void)withChildren; (void)deadline; (void)extra;
  const int pid = kind;  // [批次25 axread25] [S] 官方第 3 参 int=pid：ownerPid 来源（0x3dae0 ldr w1,[sp,#0x14]）
                        // 与 ref 为空时 StoreToken 的 pid 实参（0x3d054 ldr w2,[sp,#0x14]）
  Napi::Object o = Napi::Object::New(env);
  std::string s;
  // [E] 官方 StoreToken 幂等回传原 token（readElement(axh-N) 响应 ref==axh-N
  // 双连调实测稳定）；elementAtPoint 命中新注册后回新号
  // [批次25 axread25] [S] 0x3d014-0x3d060：ref 非空原样回传；ref 为空 → StoreToken(el, pid)
  // 新注册（旧稿恒原样回传，注册由调用方 ElementAtPoint 自行完成且 pid 实参传 0）。
  std::string refOut = ref;
  if (refOut.empty()) refOut = StoreToken(el, pid, std::optional<uint64_t>());
  o.Set("ref", Napi::String::New(env, refOut));
  // role 恒发；读失败空串（官方 BuildElement 无省键分支——readElement 入口已挡
  // role 失败返回 null，elementAtPoint 命中元素读失败则发 ""）
  o.Set("role", Napi::String::New(env, CopyStringAttr(el, kAXRoleAttribute, s) ? s : ""));
  if (CopyStringAttr(el, kAXSubroleAttribute, s)) o.Set("subrole", Napi::String::New(env, s));
  // [S] title/description 互斥（0x3d1dc cbz→0x3d220）：AXTitle 读成功即发 title
  // （含空串——Finder AXButton title="" 带键实测），失败才读 AXDescription 发
  // description（含空串——Finder AXImage desc="" 带键实测）；都失败都省键
  if (CopyStringAttr(el, kAXTitleAttribute, s)) {
    o.Set("title", Napi::String::New(env, s));
  } else if (CopyStringAttr(el, kAXDescriptionAttribute, s)) {
    o.Set("description", Napi::String::New(env, s));
  }
  DroraDiagSetOp(0xf);  // [批次25 axread25] [S] 0x3d2a4-0x3d2c0：AXValue 读前 op=0xf（copy_attribute:AXValue）
  CFTypeRef v = nullptr;
  if (AxCopyAttr(el, kAXValueAttribute, &v)) {
    std::string coerced;
    if (CoerceAxValueToString(v, coerced)) o.Set("value", Napi::String::New(env, coerced));
  }
  if (v != nullptr) CFRelease(v);
  double b[4] = {0, 0, 0, 0};  // [S] bounds 恒发；Position/Size 读失败分量 0
  AxFrameAttr(el, b);
  // [批次25 axread25] [S] 0x3d3dc-0x3d68c：四分量经 vf_number<int>（napi int32）发出——
  // x/y 非有限→0、钳 [INT32_MIN,INT32_MAX]；w/h ≤0 或非有限→0、上钳 INT32_MAX；均向零
  // 截断（BoundsArray@0x2d97c 同款两形态）。旧稿发 double 原值（小数帧 12.5 vs 官方 12）。
  AxBoundsToIntInPlace(b);
  o.Set("bounds", BoundsArray(env, b));
  // [S] enabled 恒发；AXEnabled 读失败默认 true（0x3d6f0 mov w2,#1）
  o.Set("enabled", Napi::Boolean::New(env, CopyBoolAttr(el, kAXEnabledAttribute, true)));
  o.Set("focused", Napi::Boolean::New(env, CopyBoolAttr(el, kAXFocusedAttribute, false)));
  // [S] selected 三态（CopyOptionalBoolAttr@0x3932c）：读失败/null/非 CFBoolean
  // 均省键（AXCell/AXRow/AXMenuItem/AXTextField 发 false、AXButton/AXGroup 等省键实测）
  // [批次25 axread25] [S] 0x3d7d8 改经 CopyOptionalBoolAttr 承载（官方调用面；语义同：仅成功
  // 读取的 CFBoolean 发键）。
  {
    const OptionalBool sel = CopyOptionalBoolAttr(el, kAXSelectedAttribute);
    if (sel.has) o.Set("selected", Napi::Boolean::New(env, sel.value));
  }
  // [S] selected_text_range 条件发（0x3d848-0x3dc24）：AXSelectedTextRange 读成功
  // 且值类型为 AXValue(CFTypeID 门) 且 AXValueGetType==kAXValueTypeCFRange(4) 且
  // AXValueGetValue 成功才发 [loc,len]；任一失败完全省键（AXMenu/AXSplitter/
  // AXMenuItem/AXStaticText/AXTextField 发 [0,0] 实测、AXButton/AXCell 等省键）
  CFTypeRef rangeV = nullptr;
  if (AxCopyAttr(el, kAXSelectedTextRangeAttribute, &rangeV) && rangeV != nullptr &&
      CFGetTypeID(rangeV) == AXValueGetTypeID()) {
    AXValueRef rv = (AXValueRef)rangeV;
    if (AXValueGetType(rv) == kAXValueTypeCFRange) {
      CFRange cr{};
      if (AXValueGetValue(rv, kAXValueTypeCFRange, &cr)) {
        Napi::Array rng = Napi::Array::New(env, 2);
        rng[(uint32_t)0] = Napi::Number::New(env, (double)cr.location);
        rng[(uint32_t)1] = Napi::Number::New(env, (double)cr.length);
        o.Set("selected_text_range", rng);
      }
    }
  }
  if (rangeV != nullptr) CFRelease(rangeV);
  o.Set("actions", AxActionNamesArray(env, el));  // 恒发（含空数组）
  // [S] editable：Boolean out；忽略 IsAttributeSettable 错误码只读 out（0x3da6c
  // bl 后 0x3da70 ldrb 直接取结果，无错误分支）
  Boolean settable = false;
  AXUIElementIsAttributeSettable(el, kAXValueAttribute, &settable);
  o.Set("editable", Napi::Boolean::New(env, settable != false));
  o.Set("ownerPid", (double)(pid));  // [批次25 axread25] [S] 0x3dae0：第 3 参 pid（readElement=句柄表
                                       // Entry.pid / elementAtPoint=命中元素 pid），非 GetPid 现查
  return o;
}
// CG 窗口名查询（未授权屏录时 kCGWindowName 缺失 → null）
// [T] CopyDictionaryString@0x2b5c4（120B）：CFDictionaryRef+CFStringRef 键 →
// std::string& 出参（值非 CFString 返 false 不写出参）。
__attribute__((noinline)) static bool CopyDictionaryString(CFDictionaryRef dict,
                                                          CFStringRef key,
                                                          std::string &out) {
  if (dict == nullptr || key == nullptr) return false;
  CFTypeRef v = CFDictionaryGetValue(dict, key);
  if (v == nullptr || CFGetTypeID(v) != CFStringGetTypeID()) return false;
  out = CFStringToStd((CFStringRef)v);
  return true;
}

// [S+二进制] CgFirstWindowIdForPid 已删（2026-11-20 采集细节收口域）：唯一调用点
//（window_id 兜底）勘误为 CG 候选 id（官方 0x2efcc→0x2efd4），"CG 全列表首个
// 属主窗" 规则在反汇编中不存在（旧 [E] 样本 window_id=434 与 layer-0 最大候选
// 恰同窗，无法区分两规则——见 batches/capture_details.md §6）。
// [S+二进制] CG 候选窗（FindBestCGWindowForPid 0x3174c 反汇编逐条复刻，2026-11-20
// 采集细节收口域勘误；旧版仅「layer==0 面积最大」为形态近似）：
//  硬门（任一不满足即弃）：owner==pid（SInt64 对比 0x318e0）→ layer==0
//  （0x3192c cbnz 非 0 即弃）→ windowId>=1（0x31970 cmp #0x1）→ bounds 字典可解析
//  （CGRectMakeWithDictionaryRepresentation 0x319b8）→ width>=2.0 且 height>=2.0
//  （0x319dc/0x319e4 fcmp #2.0）且 width*height>=4.0（0x319f0 fcmp #4.0）。
//  BetterDisplay 1236 的 1×1 帮助窗 [0,981,1,1] 由此被官方拒收（cg_window_id=0
//  → window_id=null/surfaces=[]）；旧版无最小尺寸门误收 9043（实测差异根因）。
//  计分：score = 面积 + (onscreen ? 1e12 : 0)（0x31a34 movk 组合 0x426D1A94A2000000
//  = 1000000000000.0；d11=0 offscreen 无加分）——onscreen 恒压 offscreen（旧 [E]
//  三样本 QQLive→158/Safari→8673/Finder 佐证→6356 在新规则下不变：均为唯一
//  过门候选）；严格大于才替换（0x31a54 cset le + tbnz 跳过存储），并列保首个。
//  onscreen 非 CFBoolean 视为 false（0x31a4c w28=0，不弃候选）。
// [b21-f3-C5] 官方 __ZN12_GLOBAL__N_122FindBestCGWindowForPidEiRNS_17CGWindowCandidateE
// @0x3174c：CgBestLayer0WindowForPid(pid,&id,bounds[4],&onscreen) 四出参形退役——
// 定义迁至 CGWindowCandidate 结构体后（形参类型完整位；调用点 0x3369 直改）。

// —— axh-N 句柄注册表（[E] append-only；跨 capture 保活）——
// [kuaizhao15-batch15] 官方形重建（TSV B-c2 深水域+snapshot 型实例 4 行）：
// unordered_map<string, Entry>@0xbc008（桶）+mutex 0xbbb80+u64 计数器 0xbbe90。
// [S] Entry 布局（hash 节点 value@node+0x28）：element(+0x00，0x3a748/0x333d4
// CFRelease 位)/pid(+0x08 int，0x3a730 ldr w8 匹配位)/deadline(+0x10 8B，
// 0x3a73c ldr x8 匹配位)。
// [S] 官方 StoreToken@0x38620：全局 u64 计数器在表 mutex 内自增 + CFRetain(el)，
// token = "axh-" + std::to_string(计数)（0x3864 to_stringEy + 0x38678
// insert(0,"axh-")）。[S] 过期清理面（官方 find@0x39634/erase@0x37e6c 成对——
// StoreToken 体内 0x38df8/0x38f98+0x38e28/0x38fbc、0x314d8/0x333e0/0x3a754 三处
// 遍历清理：pid 匹配且 deadline 已过 → CFRelease(element)+erase）：本重建
// Entry.deadline 填 time_point::max（永不过期——[E] append-only 跨轮保活行为面
// 零变化），清理循环真实执行但恒空转，find/erase 链保真实可达。
struct Entry {
  AXUIElementRef element = nullptr;  // +0x00（[S] 0x3a748 CFRelease 位）
  int pid = 0;                       // +0x08（[S] 0x3a730 匹配位）
  std::chrono::steady_clock::time_point deadline{  // +0x10（[S] 0x3a73c 匹配位）
      std::chrono::steady_clock::time_point::max()};
};
static std::mutex g_axRefLock;  // [S] 0xbbb80（ResolveRef 0x42b38 同锁）
static std::unordered_map<std::string, Entry> g_axRefMap;  // [S] 0xbc008
static uint64_t g_axRefCounter = 0;  // [S] 0xbbe90 u64 计数器
// [d3-structs-batch22] 官方 per-pid token 记账表（bss 0xbc098，dtor thunk
// 0x1720）：StoreToken 写+裁剪真实路径承载（见 StoreToken 体）——纯记账
// （官方唯一触点=StoreToken，无读者），注册表 g_axRefMap 本体不动。
static std::unordered_map<int32_t, std::vector<std::string>> g_tokensByPid;
static std::string AxhRef(uint64_t idx) { return "axh-" + std::to_string(idx); }
// [T] StoreToken@0x38608（3,248B）：(el, int, optional<uint64>) → "axh-N"——
// 互斥锁内过期清理+全局计数器自增（0x38654-0x3865c ldr/add/str）+ to_stringEy
// （0x38664）+ insert(0,"axh-")（0x38678）+ CFRetain(el)（0x38648）。int/optional
// 参为形态位；deadline 恒 max → 清理恒空转，axh-N 序列与官方计数器一比一不变
// （[E] 二连调实测维持）。
__attribute__((noinline)) static std::string StoreToken(AXUIElementRef el, int pidCtx,
                                                        std::optional<uint64_t> token) {
  (void)token;  // 形态位（注册表语义差登记）
  if (el == nullptr) return std::string();
  std::string key;
  {
    std::lock_guard<std::mutex> lock(g_axRefLock);  // [S] 0xbbb80
    const auto now = std::chrono::steady_clock::now();
    for (auto it = g_axRefMap.begin(); it != g_axRefMap.end();) {
      if (it->second.pid == pidCtx && it->second.deadline < now) {  // [S] 0x3a730/0x3a73c
        if (it->second.element != nullptr) CFRelease(it->second.element);  // [S] 0x3a748
        it = g_axRefMap.erase(it);  // [S] 0x3a754（返回下一迭代器续扫）
      } else {
        ++it;
      }
    }
    g_axRefCounter += 1;  // [S] 0x38654-0x3865c
    key = AxhRef(g_axRefCounter);
    CFRetain(el);  // [S] 0x38648（锁内，官方同位）
    g_axRefMap.emplace(key, Entry{el, pidCtx,
                                  std::chrono::steady_clock::time_point::max()});
    // [d3-structs-batch22] 官方记账写+裁剪（0x38c6c emplace pid→vector+0x38ca4
    // push_back token；0x39178 remove 超限节点——size 面比 0x400 @0x38f00）。
    // axh-N 序列与过期清理行为面零变化（本表无读者）。
    g_tokensByPid[pidCtx].push_back(key);
    for (auto ti = g_tokensByPid.begin(); ti != g_tokensByPid.end();) {
      if (ti->second.size() * sizeof(std::string) > 0x400) ti = g_tokensByPid.erase(ti);
      else ++ti;
    }
  }
  return key;
}
// [S] 官方 ResolveRef@0x42a00（528B）：(CallbackInfo const&, RetainedAxElement&)
// → bool——argv null/argc==0→false（0x42a14/0x42a28）；napi_typeof(argv[0])
// 失败→Napi::Error::New(env)+Throw（0x42a44-0x42a64）；!=string(4)→false
// （0x42a8c）；String::Utf8Value（0x42b20-0x42b2c）→表 mutex lock（0x42b38）→
// unordered_map<string,Entry>::find（0x42b40）→命中：CFRetain(entry.element)
// （0x42b58）+旧 out.element 非空先 CFRelease（0x42b68-0x42b70）+换装（0x42b74）
// →unlock→true；未命中 unlock→false。RetainedAxElement=ResolveRef [x19] 单槽
// 读写（{AXUIElementRef}）。[kuaizhao15] 旧 AxhResolve（"axh-" 前缀+范围门
// scaffolding，ours-extra 596B）退役——行为等价：表内恒 axh-N 键，非 axh 形
// ref 双侧同 false；未注册/越界同 miss-false（[E] 未注册 ref→null 维持）。
struct RetainedAxElement {
  AXUIElementRef element = nullptr;  // [S] 0x42b74 str x21,[x19]
};
__attribute__((used))  // [kuaizhao15] 官方独立 t 0x42a00；防 dead-strip/内联
static bool ResolveRef(const Napi::CallbackInfo &info, RetainedAxElement &out) {
  if (info.Length() < 1) return false;  // [S] 0x42a20-0x42a28 argc==0 门
  const Napi::Env env = info.Env();
  napi_valuetype vt = napi_undefined;
  if (napi_typeof(env, info[0], &vt) != napi_ok) {  // [S] 0x42a3c
    Napi::Error::New(env).ThrowAsJavaScriptException();  // [S] 0x42a48-0x42a54
    return false;
  }
  if (vt != napi_string) return false;  // [S] 0x42a84-0x42a8c cmp #0x4
  const std::string key = Napi::String(env, info[0]).Utf8Value();  // [S] 0x42b20-0x42b2c
  std::lock_guard<std::mutex> lock(g_axRefLock);  // [S] 0x42b38（RAII=双 unlock 点 0x42b64/0x42b8c）
  const auto it = g_axRefMap.find(key);  // [S] 0x42b40（官方独立 t 0x39634）
  const bool found = it != g_axRefMap.end();  // [S] 0x42b44-0x42b48
  if (found) {
    AXUIElementRef got = it->second.element;  // [S] 0x42b50 ldr x21,[x0,#0x28]
    CFRetain(got);  // [S] 0x42b58
    if (out.element != nullptr) CFRelease(out.element);  // [S] 0x42b68-0x42b70
    out.element = got;  // [S] 0x42b74
  }
  return found;
}

// —— 5b 只读域（[E]=2026-11-09 新进程探针，官方同环境返回值）——
Napi::Value CursorPoint(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  // [批次25 cursor25] [S] CursorPoint@0x1a018-0x1a060：CGEventCreate(NULL) → CGEventGetLocation → {x,y}
  //（CG 系，直接返回）；建成失败回 CGPointZero（GOT 0xb4008 bind _CGPointZero）。
  // 旧稿 [NSEvent mouseLocation] 按主屏高度翻 y（AppKit 系）。
  CGPoint p = CGPointZero;
  CGEventRef e = CGEventCreate(NULL);
  if (e != nullptr) {
    p = CGEventGetLocation(e);
    CFRelease(e);
  }
  Napi::Object r = Napi::Object::New(env);
  r.Set("x", (double)(p.x));
  r.Set("y", (double)(p.y));
  return r;
}
Napi::Value IsTrusted(const Napi::CallbackInfo &info) {
  return Napi::Boolean::New(info.Env(), AXIsProcessTrustedWithOptions(nullptr));
}
Napi::Value ProbeAccessibility(const Napi::CallbackInfo &info) {
  return Napi::Boolean::New(info.Env(), AXIsProcessTrustedWithOptions(nullptr));
}
// [批次25 axgate25] [S] 0x5c78 ProbeAccessibilityStatus（12 条）= 尾调
// AxOutcome(info.Env(), RunAccessibilityProbe() & 1, (AXError)(r >> 32))；旧稿
// 只回 AXIsProcessTrustedWithOptions(nullptr)（axError 恒 null）——未授权态官方
// {ok:false,axError:"api_disabled"}、授权态走真实 AX 探针，[E] lldb 无信任宿主实证。
static uint64_t RunAccessibilityProbe();  // 官方位定义在 HoldKeyGlobalAsync 域后 / Drag 域前（b22d1-A）
__attribute__((noinline)) static Napi::Object AxOutcome(Napi::Env env, bool ok, AXError e);
Napi::Value ProbeAccessibilityStatus(const Napi::CallbackInfo &info) {
  const uint64_t r = RunAccessibilityProbe();
  return AxOutcome(info.Env(), (r & 1ull) != 0, (AXError)(uint32_t)(r >> 32));
}
// [批次 c4-assets-batch12] [S] 0x18c04-0x18c38/0x18d38-0x18d6c：官方经
// dlsym(RTLD_DEFAULT, "CGPreflightScreenCaptureAccess"/"CGRequestScreenCaptureAccess")
// 软链（静态 fnptr + __cxa_guard；全二进制无 U 符号、字面量各一 0xab540/0xab56e）。
// 本仓原直调链出双 U——按官方形态改写（探针输出不变）。
static bool (*DroraPreflightScreenCaptureAccess(void))(void) {
  static bool (*fn)(void) = nullptr;
  static std::once_flag once;
  std::call_once(once, [] {
    fn = reinterpret_cast<bool (*)(void)>(
        dlsym(RTLD_DEFAULT, "CGPreflightScreenCaptureAccess"));
  });
  return fn;
}
Napi::Value ScreenCaptureStatus(const Napi::CallbackInfo &info) {
  bool (*fn)(void) = DroraPreflightScreenCaptureAccess();
  bool granted = fn != nullptr && fn();
  return Napi::String::New(info.Env(), granted ? "granted" : "denied");
}
}  // namespace —— C1SYM12 批：ParentProcessPid/ResponsibleProcessPid 官方全局 T 形态 ——
Napi::Value ParentProcessPid(const Napi::CallbackInfo &info) {
  // [S] 官方 ParentProcessPid@0x1f??-0x200c 全量（批次 7 micro-stray S8，补 U
  // _sysctl；旧实现恒 -1 桩）：
  //  argv[0] 取 int32（≤0/缺 → 直接 -1 返回，0x1fa8 ldr/cmp/b.le 0x202c）；
  //  mib={CTL_KERN(1), KERN_PROC(14), KERN_PROC_PID(1), pid}（字面对 0xa4e60
  //  {1,14} 原始字节 01000000 0e000000 + 0x1fc0 stp {1,pid}；namelen=4）；
  //  oldp=648B kinfo_proc（0x288 sizeof）——sysctl 失败（0x1fec cbnz）或返回
  //  0 字节（0x1ff0 cbz）→ -1（0x208c fmov d0,#-1）；成功 → kp_proc.p_ppid
  //  （0x1ff8 ldr s0 [sp,#0x270] 槽位 sign-extend）→ napi_create_double。
  // [E] 无参面双侧 -1 保持一致（v2 矩阵 parentProcessPid [[]] 格）。
  if (info.Length() < 1 || !info[0].IsNumber())
    return Napi::Number::New(info.Env(), -1);
  const int32_t pid = info[0].As<Napi::Number>().Int32Value();  // [I] w8 32 位域
  if (pid <= 0) return Napi::Number::New(info.Env(), -1);       // [S] 0x1fac b.le
  int mib[4] = {CTL_KERN, KERN_PROC, KERN_PROC_PID, pid};
  struct kinfo_proc kp;
  size_t kpLen = sizeof(kp);  // [S] 0x288
  if (sysctl(mib, 4, &kp, &kpLen, nullptr, 0) != 0 || kpLen == 0)
    return Napi::Number::New(info.Env(), -1);  // [S] 0x1fec/0x1ff0 → 0x208c
  // [S] 0x1ff8：官方读 kinfo_proc 偏移 0x270 的 4 字节 pid 槽（sign-extend）=
  // 本 SDK kp_eproc.e_ppid（父 pid 文档位）
  return Napi::Number::New(info.Env(), (double)(int32_t)kp.kp_eproc.e_ppid);
}
Napi::Value ResponsibleProcessPid(const Napi::CallbackInfo &info) {
  // [S] 官方独有 cstring responsibility_get_pid_responsible_for_pid = libresponsibility
  // 私有符号 dlsym 名（2026-11-20 盘点：自建 cstring/源码子串 0 命中，恒 -1 探针桩；
  // 官方配套 dlsym 导入路径）。弱解析模式同 TCC.db 域 libsqlite3（dlopen 显式路径
  // + RTLD_DEFAULT 双探）。[E] 无参/非数字 → -1（v2 矩阵探针格双侧一致保持）；
  // [I] 生产语义 (pid)：责任进程 pid；符号不可用/查询失败/pid<1 → -1（签名按
  // WebKit 同名声明 int(int) 族）。libresponsibility 无公开头文件，不引入链式依赖。
  if (!IsArgNumber(info, 0)) return Napi::Number::New(info.Env(), -1);
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  if (pid < 1) return Napi::Number::New(info.Env(), -1);
  static int (*g_respPid)(pid_t) = nullptr;
  static bool g_respResolved = false;
  if (!g_respResolved) {
    void *h = dlopen("/usr/lib/system/libresponsibility.dylib", RTLD_LAZY | RTLD_LOCAL);
    if (h != nullptr)
      g_respPid = (int (*)(pid_t))dlsym(h, "responsibility_get_pid_responsible_for_pid");
    if (g_respPid == nullptr)
      g_respPid = (int (*)(pid_t))dlsym(
          RTLD_DEFAULT, "responsibility_get_pid_responsible_for_pid");
    g_respResolved = true;
  }
  if (g_respPid == nullptr) return Napi::Number::New(info.Env(), -1);
  return Napi::Number::New(info.Env(), g_respPid((pid_t)pid));
}
namespace {  // —— C1SYM12 批：重开匿名 namespace（GetPeerCredentials 官方为匿名 ns t）——
Napi::Value GetPeerCredentials(const Napi::CallbackInfo &info) {
  // [S] 官方 0x5ca8 GetPeerCredentials：getsockopt(fd, 0/*SOL_LOCAL*/,
  // LOCAL_PEERTOKEN=6, &tok, &len=0x20)（0x5e70 mov w8,#0x20 / mov w2,#6）——
  // audit_token_t 32 字节整体取回；调用失败或 len≤0x1f → null（0x5e8c cbnz /
  // 0x5e94 cmp #0x1f b.ls）。audit_token_to_euid/audit_token_to_pid（0x5ea8/0x5ebc）
  // 派生 uid/pid；pid≤0 → null（0x5ec0 b.le）。键序 uid(0xa9eb2)/pid(0xa9eb6)/
  // auditToken(0xa9eba)=Buffer::Copy(&tok,0x20)（0x60ac）。
  // 旧实现 LOCAL_PEERCRED+LOCAL_PEERPID 无 auditToken 键——双 addon socketpair
  // 实测官方返回 32 字节 token（probe gpc.fd），peerVerifier 契约要求 auditToken
  // （ax_native.d.ts:65-69 / peerVerifier.ts:31），v1 差格闭合。
  // [E] 无参/非数字 → null（探针形态双侧一致保持；fd<0 由 getsockopt 失败兜）。
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0)) return env.Null();
  int fd = info[0].As<Napi::Number>().Int32Value();
#ifndef LOCAL_PEERTOKEN
#define LOCAL_PEERTOKEN 0x006  // macOS 10.11.6+；旧 SDK 头未导出
#endif
  audit_token_t tok;
  socklen_t len = sizeof(tok);  // [S] 0x20
  memset(&tok, 0, sizeof(tok));
  if (getsockopt(fd, 0 /* SOL_LOCAL */, LOCAL_PEERTOKEN, &tok, &len) != 0 || len <= 0x1f)
    return env.Null();
  uid_t peerUid = audit_token_to_euid(tok);
  pid_t peerPid = audit_token_to_pid(tok);
  if (peerPid <= 0) return env.Null();  // [S] pid≤0 → 整体 null（JS 侧 fail-closed）
  Napi::Object o = Napi::Object::New(env);
  o.Set("uid", (double)((double)peerUid));
  o.Set("pid", (double)((double)peerPid));
  o.Set("auditToken",
        Napi::Buffer<uint8_t>::Copy(env, (const uint8_t *)&tok, sizeof(tok)));
  return o;
}
// peerCodeSigningSummary 实现挪至 5f 段前全局作用域（官方为 T 链接符号
// PeerCodeSigningSummary 0x27f8，非匿名 ns t——GetPeerCredentials/Verify 族才是
// 匿名 ns t 符号；层级差异 2026-11-20 nm -p 取证）。注册绑定 c_ident 名不变。
// [E] 2026-11-20 PiP 实现化：PipIsRunning/PipGetStackCount 整体挪至 5f PiP 段
//（ObjC @interface/@implementation 不能出现在匿名 namespace 内，而这两个函数需要
// 访问 5f 段全局作用域的面板栈状态函数；仅前向声明会因作用域不同产生未定义内部符号，
// node-2026-11-20-120457.ips 崩溃实证）——

// —— 5b 行为域：listApplications / applicationInfo ——
// [S] 前置声明：官方 LiveFrontmostPid@0x288d8 的已复刻件（5i-1 段
// ReadFrontmostPid，批次 7 micro-stray S1）——本域（A5 批次10）消费点
//（listApplications 0x7004/BuildCaptureApp=CollectAppSnapshot 0x32f4c/
// FillAppInfo 0x29a28/policyIdentityAtPoint 经 FillAppInfo）在其定义之前；
// WarmAccessibilityTree@0x2bf88/WaitForChildrenStableUntil@0x2d320（capture
// 域已复刻件，定义在后段）——listWindows 读链前置段（官方 0x9de0/0x9e00）
// 在本段消费。
static int32_t LiveFrontmostPid();  // xuming-batch13：官方 LiveFrontmostPid@0x288d8（单层匿名 ns——外层声明、定义在 5i-1 段；嵌套 ns 内声明会产生不同 mangling 的未定义内部符号——上方 ips 崩溃注释同族先例）
namespace {  // —— C1SYM12：官方双层匿名 ns ——
static int32_t ReadFrontmostPid();  // 嵌套 ns NSWorkspace-only（官方 0x42d54 同体；符号面保留）
}  // namespace
static bool WarmAccessibilityTree(AXUIElementRef axapp, int32_t pid,
                                  std::chrono::steady_clock::time_point deadline);
static void WaitForChildrenStableUntil(AXUIElementRef win,
                                       std::chrono::steady_clock::time_point deadline);
Napi::Value ListApplications(const Napi::CallbackInfo &info) {
  // [S] 官方 0x6f5c：NSWorkspace.runningApplications 原序（无排序）逐 app 过滤——
  // activationPolicy==Regular（0x70d4）、!isTerminated（0x70dc）、pid>=1（0x70ec）、
  // kill(pid,0)==0 或 errno==EPERM（0x70f8-0x710c，ESRCH 死进程剔除）、
  // hash_set<int> pid 去重（0x7128）。旧实现按 pid 升序 sort 与官方自然序不符
  // （[E] 同进程交替 6 连对照，v1 listApplications["x"] 残差格）。
  Napi::Env env = info.Env();
  Napi::Array arr = Napi::Array::New(env, 0);
  uint32_t i = 0;
  std::unordered_set<int32_t> seenPids;
  // [S] A5 批次10：官方 ListApplications 0x7004 循环前 LiveFrontmostPid()
  // 单次求值；逐项 active=(item.pid==frontPid)（0x74d8/0x7b74 两路径 cset
  // eq）——旧 app.active 属性读为近似。
  const int32_t frontPid = LiveFrontmostPid();
  for (NSRunningApplication *app in [NSWorkspace sharedWorkspace].runningApplications) {
    if (app.activationPolicy != NSApplicationActivationPolicyRegular) continue;
    if (app.terminated) continue;
    int32_t pid = static_cast<int32_t>(app.processIdentifier);
    if (pid < 1) continue;
    if (kill(pid, 0) != 0 && errno != EPERM) continue;  // [S] ESRCH 死进程剔除
    // [批次25 axread25] [S] 0x7128 emplace 的 inserted 位（w1）在 0x712c 即被 add x1 覆写、
    // 无任何测试——本段只登记不去重（runningApplications 本无重复 pid，行为面不变；
    // 旧稿 .second 为假即跳）。
    seenPids.insert(pid);
    // [批次25 axread25] [S] 条目四键（0x71a8-0x7578）：键序 pid/name/bundle_id/active；
    // name/bundle_id 在 NSString 为 nil 时发 napi null（0x727c/0x73c8 napi_get_null
    // ——旧稿发空串）；active=frontPid>0 && pid==frontPid（0x74b4 cmp #0/cset gt +
    // 0x74d8 cset eq）。
    Napi::Object o = Napi::Object::New(env);
    o.Set("pid", (double)(pid));
    o.Set("name", app.localizedName != nil
                      ? (Napi::Value)Napi::String::New(env, app.localizedName.UTF8String)
                      : (Napi::Value)env.Null());
    o.Set("bundle_id", app.bundleIdentifier != nil
                           ? (Napi::Value)Napi::String::New(env, app.bundleIdentifier.UTF8String)
                           : (Napi::Value)env.Null());
    o.Set("active", Napi::Boolean::New(env, frontPid > 0 && pid == frontPid));
    arr[i++] = o;
  }
  // [批次25 axread25] [S][官方死段·未补] 0x7608-0x7c6c 另有第二段：CGWindowListCopyWindowInfo
  //（mov w0,#0x11 = OnScreenOnly|ExcludeDesktopElements, 0）逐窗取 kCGWindowOwnerPID →
  // seen 查找 → runningApplicationWithProcessIdentifier: → isTerminated/pid<1/kill/
  // activationPolicy 门 → 同形条目续排。但 0x77bc 发送前 x1 没有任何置位指令（最近写点
  // 0x76c8 mov w1,#0x4 是 CFNumberGetValue 的类型实参，其后到发送点之间无写）——实参是
  // 寄存器残留值。[E] 本机探针（同型调用 CFNumberGetValue(v, SInt64, &out) 后读 x1）：
  // 16 个窗口属主数值的残留恒为 4，pid 4 非存活应用 → 查找恒 nil → 第二段恒不产出条目
  //（与矩阵 R/listApplications exact 相符）。按有效行为不补该段——补「按意图传属主 pid」
  // 的实现在官方恒空转处反而可能多列条目；其它系统版本若残留值不同，需以该版本 [E] 重建。
  return arr;
}
Napi::Value ApplicationInfo(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0)) {
    Napi::TypeError::New(env, "applicationInfo(pid) expects a pid").ThrowAsJavaScriptException();
    return env.Undefined();
  }
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  NSRunningApplication *app = [NSRunningApplication runningApplicationWithProcessIdentifier:pid];
  if (app == nil) return env.Null();
  Napi::Object o = Napi::Object::New(env);
  o.Set("pid", (double)(pid));
  // [S] A5 批次10 FillAppInfo@0x295d0 形态（第一消费点 0x827c）：bundle/name
  // nil→napi null（0x2967c/0x29714 cbz→get_null——旧空串近似）；
  // active=LiveFrontmostPid()==pid（0x29a28 cset eq，非 app.active）。
  o.Set("bundle_id", app.bundleIdentifier != nil
                    ? (Napi::Value)Napi::String::New(env, app.bundleIdentifier.UTF8String)
                    : (Napi::Value)env.Null());
  o.Set("name", app.localizedName != nil
              ? (Napi::Value)Napi::String::New(env, app.localizedName.UTF8String)
              : (Napi::Value)env.Null());
  o.Set("active", Napi::Boolean::New(env, LiveFrontmostPid() == pid));  // [S] 0x29a28
  return o;
}

// [S+二进制] A5 批次10 全量重写（官方 CollectWindowTextPreview@0x2de78
// 反汇编）：递归子树文本收集——入口四门（收集串数>7 即 vector 计数≥8 停
// 0x2deb0 cmp #0x7 b.ls / depth>30 停 0x2dedc cmp #0x1e / *budget<1 停
// 0x2dee8 / now>=deadline 停 0x2df00）；AXChildren 读（0xb56d8，错/空即
// 返）；逐 child（AXUIElement 类型门）：AXTitle（0x2e008 CopyStringAttr，
// 读成功且非空收）→AXValue（0x2e06c CopyAttributeValue+
// CoerceAxValueToString 0x2e084，成功且非空收）→AXDescription（0x2e0dc
// CopyStringAttr，同门）→递归 child（0x2e184，depth+1）。调用点
// ListWindows 0xa294：budget 初值 0x190=400（0xa268）、deadline=now+5s
//（0xa27c 0x4C40B400ns）、depth=0。旧 BuildTextPreview（DFS 全树 400 节点
// AXTitle 收集+"_NS" 前缀过滤+词元 50 码点+" …"）为 0.6.5 世代 [E] 模型，
// 3.18.2 官方已换本模型（探针矩阵恒测 listWindows("x") 从未对照活链——
// 本批 [E] 首次活靶对照坐实分叉）。
static void CollectWindowTextPreview(
    AXUIElementRef el, std::vector<std::string> &out, int32_t *budget, int32_t depth,
    std::chrono::steady_clock::time_point deadline) {
  if (out.size() > 7) return;   // [S] 0x2deb0（count≤7 继续）
  if (depth > 30) return;       // [S] 0x2dedc
  if (*budget < 1) return;      // [S] 0x2dee8
  if (std::chrono::steady_clock::now() >= deadline) return;  // [S] 0x2df00
  CFTypeRef kids = nullptr;
  if (!AxCopyAttr(el, kAXChildrenAttribute, &kids) || kids == nullptr) return;
  if (CFGetTypeID(kids) == CFArrayGetTypeID()) {
    CFIndex n = CFArrayGetCount((CFArrayRef)kids);
    for (CFIndex i = 0; i < n; i++) {
      const void *k = CFArrayGetValueAtIndex((CFArrayRef)kids, i);
      if (k == nullptr || CFGetTypeID(k) != AXUIElementGetTypeID()) continue;
      AXUIElementRef c = (AXUIElementRef)k;
      (*budget)--;  // [S] 0x2dfe8-0x2dff0：budget 按 child 节点递减（非按串）
      std::string t;
      // [S] 首非空链（0x2e008-0x2e170 控制流汇合实证）：title 读成功且
      // 非空→push 后快/慢两路 emplace 均汇 0x2e170 递归 Setup——跳过 value/
      // desc 块；仅 title 失败或空串才落 value（0x2e02c），value 不可用才落
      // desc（0x2e0b8）；三属性各带非空门（0x2e028/0x2e0ac/0x2e100）。
      if (out.size() <= 7 && CopyStringAttr(c, kAXTitleAttribute, t) && !t.empty()) {
        out.push_back(t);
      } else {
        CFTypeRef v = nullptr;
        std::string cv;
        const bool valueOk = AxCopyAttr(c, kAXValueAttribute, &v) && v != nullptr &&
                             CoerceAxValueToString(v, cv) && !cv.empty();
        if (v != nullptr) CFRelease(v);
        if (out.size() <= 7 && valueOk) {
          out.push_back(cv);
        } else if (out.size() <= 7 &&
                   CopyStringAttr(c, kAXDescriptionAttribute, t) && !t.empty()) {
          out.push_back(t);
        }
      }
      CollectWindowTextPreview(c, out, budget, depth + 1, deadline);  // [S] 0x2e184
    }
  }
  CFRelease(kids);
}
// [S] A5 批次10 拼装形态（ListWindows 0xa2a0-0xa520）：词元以 " " 连接
//（0xa2cc，首词无前导空格）；码点计数达 50（0x32，0xa354——续字节
// (b&0xc0)==0x80 不计 0xa34c）即在该码点边界截断并追加 "…"（0xa444
// "\342\200\246" 直附，无前导空格——旧 " …" 形态勘误）；空串整体省键
//（0xa4f8 cbz x8 跳过 set）。
static std::string BuildWindowPreviewText(const std::vector<std::string> &texts) {
  std::string joined;
  for (const auto &s : texts) {
    if (!joined.empty()) joined += " ";
    joined += s;
  }
  size_t cnt = 0, bi = 0;
  for (; bi < joined.size(); bi++) {
    if ((joined[bi] & 0xc0) != 0x80) {
      cnt++;
      if (cnt > 50) break;  // [S] 第 51 码点字节位=截断点（50 码点边界）
    }
  }
  if (bi < joined.size()) {
    while (bi > 0 && (joined[bi] & 0xc0) == 0x80) bi--;  // UTF-8 边界回退
    joined.resize(bi);
    joined += "…";
  }
  return joined;
}
// [S] A5 批次10 CG 候选向量（官方 CopyCGWindowsForPid@0x2c5cc 全函数）：
// CGWindowListCopyWindowInfo(0, kCGNullWindowID)（0x2c604 mov w0,#0/w1,#0
//——无 OptionAll/ExcludeDesktop 位，含桌面属主窗）；逐 dict：类型门→
// kCGWindowOwnerPID CFNumber==pid（0x2c71c）→kCGWindowNumber CFNumber 且
// id>=1（0x2c7b0）→kCGWindowBounds dict→CGRectMakeWithDictionaryRepresentation
// 成功（0x2c800，CGRectZero 预置 0x2c7e8）→kCGWindowLayer==0（0x2c768）→
// 宽>=0（0x2c820 fcmp b.mi）、
// 高>=0（0x2c828）、宽*高>=4.0（0x2c830 fmul+fcmp d10=4.0 0x2c690——与
// FindBestCGWindowForPid 同款面积硬门）→kCGWindowName CFString（0x2c670 键）→
// CFStringToStd（缺省空串，0x2c878）→kCGWindowIsOnscreen CFBoolean 取字节
//（0x2c91c-0x2c940，缺省 false）。候选结构 0x50B：+0x00 id/+0x08 bounds/
// +0x28 name(24B string)/+0x40 onscreen 字节。
struct CGWindowCandidate {
  uint32_t id;
  CGRect bounds;
  std::string name;
  bool onscreen;
};
// [b21-f3-C5] 官方 __ZN12_GLOBAL__N_122FindBestCGWindowForPidEiRNS_17CGWindowCandidateE
// @0x3174c（1116B）签名改形：旧四出参形并入 CGWindowCandidate&（+0x00 id/
// +0x08 bounds/+0x40 onscreen；name 槽官方另有 kCGWindowName 读取面，本仓旧形
// 未读——值面零改动纪律维持不读，行为面终裁留桶）。体=旧体逐行零改动。
__attribute__((used))  // [b21-f3-C5] 防 -Os 内联消除（capture 级联单点消费）
static bool FindBestCGWindowForPid(int32_t pid, CGWindowCandidate &cand) {
  cand.id = 0;
  cand.onscreen = false;
  CFArrayRef list = CGWindowListCopyWindowInfo(kCGWindowListOptionAll, kCGNullWindowID);
  if (list == nullptr) return false;
  double bestScore = -1.0;  // [S] d12 初值 -1.0（0x3180c）
  bool found = false;
  CFIndex ln = CFArrayGetCount(list);
  for (CFIndex i = 0; i < ln; i++) {
    CFDictionaryRef w = (CFDictionaryRef)CFArrayGetValueAtIndex(list, i);
    int ownerPid = 0, wid = 0, layer = 0;
    CFNumberRef q;
    if ((q = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowOwnerPID)) != nullptr) CFNumberGetValue(q, kCFNumberIntType, &ownerPid);
    if (ownerPid != pid) continue;
    if ((q = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowLayer)) != nullptr) CFNumberGetValue(q, kCFNumberIntType, &layer);
    if (layer != 0) continue;  // [S] 0x3192c：layer 非 0 即弃
    if ((q = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowNumber)) != nullptr) CFNumberGetValue(q, kCFNumberIntType, &wid);
    if (wid < 1) continue;  // [S] 0x31970：windowId >= 1
    CFDictionaryRef bd = (CFDictionaryRef)CFDictionaryGetValue(w, kCGWindowBounds);
    double v[4] = {0, 0, 0, 0};
    if (bd != nullptr) {
      if ((q = (CFNumberRef)CFDictionaryGetValue(bd, CFSTR("X"))) != nullptr) CFNumberGetValue(q, kCFNumberDoubleType, &v[0]);
      if ((q = (CFNumberRef)CFDictionaryGetValue(bd, CFSTR("Y"))) != nullptr) CFNumberGetValue(q, kCFNumberDoubleType, &v[1]);
      if ((q = (CFNumberRef)CFDictionaryGetValue(bd, CFSTR("Width"))) != nullptr) CFNumberGetValue(q, kCFNumberDoubleType, &v[2]);
      if ((q = (CFNumberRef)CFDictionaryGetValue(bd, CFSTR("Height"))) != nullptr) CFNumberGetValue(q, kCFNumberDoubleType, &v[3]);
    }
    if (v[2] < 2.0 || v[3] < 2.0) continue;  // [S] 0x319dc/0x319e4 fcmp #2.0
    double area = v[2] * v[3];
    if (area < 4.0) continue;  // [S] 0x319f0 fcmp #4.0
    bool onscr = false;
    CFTypeRef onscrRef = CFDictionaryGetValue(w, kCGWindowIsOnscreen);
    if (onscrRef != nullptr && CFGetTypeID(onscrRef) == CFBooleanGetTypeID())
      onscr = CFBooleanGetValue((CFBooleanRef)onscrRef);
    double score = area + (onscr ? 1e12 : 0.0);  // [S] 0x31a44 fcsel + 0x31a50 fadd
    if (found && score <= bestScore) continue;  // [S] 0x31a54 并列保首个（严格大于才替换）
    bestScore = score;
    found = true;
    cand.id = (uint32_t)wid;  // [b21-f3-C5] 出参并入候选槽（+0x00 id）
    memcpy(&cand.bounds, v, sizeof(double) * 4);  // +0x08 bounds
    cand.onscreen = onscr;  // +0x40 onscreen
  }
  CFRelease(list);
  return found;
}

// [S] _AXUIElementGetWindow 前置声明（正式声明在 capture 段后；listWindows
// 主体在本段消费——与生成器既有前置形态一致，重复声明兼容）。
extern "C" AXError _AXUIElementGetWindow(AXUIElementRef element, uint32_t *windowID);
// [S] CopyFocusedWindowId@0x2cca0 已复刻件（定义在后段）前置声明——
// listWindows 消费（0x9ef8 调用点/0xa7b4 消费点）。
static uint64_t CopyFocusedWindowId(AXUIElementRef app);
static std::vector<CGWindowCandidate> CopyCGWindowsForPid(int32_t pid) {
  // [b21-f3-C6] 官方 __ZN12_GLOBAL__N_119CopyCGWindowsForPidEi@0x2c5cc（1748B）
  // 返回形提取：vector<CGWindowCandidate> sret（[S] 0x2c5fc-0x2c600 向量头三槽
  // 预零+0x2cb70 __throw_length_error 族 push_back 链）；过滤+解析全量上移。
  std::vector<CGWindowCandidate> out;
  CFArrayRef list = CGWindowListCopyWindowInfo(0, kCGNullWindowID);  // [S] 0x2c604
  if (list == nullptr) return out;
  const CFIndex count = CFArrayGetCount(list);
  for (CFIndex i = 0; i < count; i++) {
    CFTypeRef d = CFArrayGetValueAtIndex(list, i);
    if (d == nullptr || CFGetTypeID(d) != CFDictionaryGetTypeID()) continue;
    CFDictionaryRef dict = (CFDictionaryRef)d;
    CFTypeRef v = CFDictionaryGetValue(dict, kCGWindowOwnerPID);
    int32_t ownerPid = 0;
    if (v == nullptr || CFGetTypeID(v) != CFNumberGetTypeID() ||
        !CFNumberGetValue((CFNumberRef)v, kCFNumberSInt32Type, &ownerPid) ||
        ownerPid != pid)
      continue;  // [S] 0x2c71c
    // [S] 0x2c728-0x2c768：kCGWindowLayer（键 x24@0x2c644）CFNumber 读取，
    // 值非 0 即弃（0x2c764 ldr+0x2c768 cbnz）——Finder 桌面窗 layer=
    // -2147483603、ZCode 悬浮提示 layer=3/103 族由此排除（[E] cgdump 实测）。
    v = CFDictionaryGetValue(dict, kCGWindowLayer);
    int32_t layer = 0;
    if (v == nullptr || CFGetTypeID(v) != CFNumberGetTypeID() ||
        !CFNumberGetValue((CFNumberRef)v, kCFNumberSInt32Type, &layer) || layer != 0)
      continue;
    v = CFDictionaryGetValue(dict, kCGWindowNumber);
    int32_t wid = 0;
    if (v == nullptr || CFGetTypeID(v) != CFNumberGetTypeID() ||
        !CFNumberGetValue((CFNumberRef)v, kCFNumberSInt32Type, &wid) || wid < 1)
      continue;  // [S] 0x2c7b0
    v = CFDictionaryGetValue(dict, kCGWindowBounds);
    CGRect b = CGRectZero;
    if (v == nullptr || CFGetTypeID(v) != CFDictionaryGetTypeID() ||
        !CGRectMakeWithDictionaryRepresentation((CFDictionaryRef)v, &b))
      continue;  // [S] 0x2c7fc tbz
    const double w = CGRectGetWidth(b), h = CGRectGetHeight(b);
    if (w < 0.0 || h < 0.0 || w * h < 4.0) continue;  // [S] 0x2c820-0x2c838
    CGWindowCandidate cand;
    cand.id = (uint32_t)wid;
    cand.bounds = b;
    cand.onscreen = false;
    v = CFDictionaryGetValue(dict, kCGWindowName);
    if (v != nullptr && CFGetTypeID(v) == CFStringGetTypeID())
      cand.name = CFStringToStd((CFStringRef)v);  // [S] 0x2c878 CFStringToStd
    v = CFDictionaryGetValue(dict, kCGWindowIsOnscreen);
    if (v != nullptr && CFGetTypeID(v) == CFBooleanGetTypeID())
      cand.onscreen = CFBooleanGetValue((CFBooleanRef)v);  // [S] 0x2c92c
    out.push_back(std::move(cand));  // [b21-f3-C6] sret 向量直推（值序零改动）
  }
  CFRelease(list);
  return out;
}
__attribute__((used))  // [b21-f3-C6] 旧出参形消费面保留（listWindows 直改官方形；used 防内联消除薄壳）
static void AxCopyCGWindowsForPid(int32_t pid, std::vector<CGWindowCandidate> *out) {
  *out = CopyCGWindowsForPid(pid);
}

// —— listWindows：[E] AX 聚焦窗首项（window_id:null + text_preview）+ CG 窗口项 ——
Napi::Value ListWindows(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  // [批次26 lwimplicit26] [S] 0x9cec-0x9d48：官方入口没有显式类型守卫。napi_get_value_int32 失败时
  // Napi::Error::New(env).ThrowAsJavaScriptException()（包住 napi 的隐式 TypeError「A number was
  // expected」）之后 mov w19,#0; b 0x9d4c **跳回函数体继续执行**（pid 取 0）：下面的信任检查、建 AX
  // 元素、warm、1.5s 稳定等待照跑，异常挂起到函数返回时才抛出。node-addon-api 在
  // NAPI_DISABLE_CPP_EXCEPTIONS 下的 Int32Value() 就是这个形态（表达式返回缺省值 0，函数不返回）。
  // 旧稿加了显式守卫直接返回：缺参首调 0ms，官方约 1.6s（warm 键 "missing:0" 的首拍等待）。
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  // [S+二进制] A5 批次10 前置段（官方 0x9d9c-0x9e04）：
  // ①AXIsProcessTrustedWithOptions({prompt:false}) 门（0x9d9c，不信任→整体
  // napi null——旧实现无门恒返数组）；②CreateApplication+denormal 0.3f 位
  // 模式超时（0x9dc4-0x9dd4，官方 fmov s0,w8 五站点之二）；③
  // WarmAccessibilityTree(app,pid,INT64_MAX)（0x9de0-0x9de4，deadline 传
  // x2=#0x7fffffffffffffff）首拍返 true；④首拍→WaitForChildrenStableUntil
  //（app 元素, now+1.5s）（0x9dec-0x9e00：0x59682F00ns=1.5s；capture 链同
  // 函数传选中窗，此处传 app 元素——[I] app AXChildren 计数稳定语义同款）。
  {
    const void *optKeys[1] = {kAXTrustedCheckOptionPrompt};
    const void *optVals[1] = {kCFBooleanFalse};
    CFDictionaryRef opts = CFDictionaryCreate(kCFAllocatorDefault, optKeys, optVals, 1,
                                              &kCFTypeDictionaryKeyCallBacks,
                                              &kCFTypeDictionaryValueCallBacks);
    bool trusted = opts != nullptr ? AXIsProcessTrustedWithOptions(opts) : false;
    if (opts != nullptr) CFRelease(opts);
    if (!trusted) return env.Null();
  }
  AXUIElementRef axapp = AXUIElementCreateApplication(pid);
  if (axapp == nullptr) return env.Null();  // [S] 0x9dc0 cbz → 0x9e80 null
  {
    uint64_t timeoutBits = 0x000000003E99999AULL;
    double timeoutVal;
    memcpy(&timeoutVal, &timeoutBits, sizeof(timeoutVal));
    AXUIElementSetMessagingTimeout(axapp, timeoutVal);
  }
  if (WarmAccessibilityTree(axapp, pid, std::chrono::steady_clock::time_point::max()))
    WaitForChildrenStableUntil(
        axapp, std::chrono::steady_clock::now() +
                   std::chrono::nanoseconds(1500000000LL));  // [S] 1.5s
  Napi::Array arr = Napi::Array::New(env, 0);
  uint32_t out = 0;
  // [S] CG 候选先行（0x9ef0 CopyCGWindowsForPid→候选向量）+CopyFocusedWindowId
  //（0x9ef8 packed：成功=1<<32|focusedWid、失败=0——AX 条目 focused 消费于
  // 0xa7b4-0xa7e4；CG 条目恒 false 0xadf0 mov w1,#0）。
  const uint64_t focusedPacked = CopyFocusedWindowId(axapp);
  std::vector<CGWindowCandidate> cands = CopyCGWindowsForPid(pid);  // [b21-f3-C6] 官方形直调（0x9ef0）
  // [S+二进制] AXWindows 逐项展开（0x9f18 读+0x9f38 类型门+0x9fac 循环）：
  // 读失败/空/非数组→整段跳过直入 CG 段（0x9f30/0x9f68→0xaa28）。
  std::vector<uint32_t> seenIds;
  CFTypeRef winsArr = nullptr;
  if (AxCopyAttr(axapp, CFSTR("AXWindows"), &winsArr) && winsArr != nullptr &&
      CFGetTypeID(winsArr) == CFArrayGetTypeID()) {
    CFIndex n = CFArrayGetCount((CFArrayRef)winsArr);
    for (CFIndex i = 0; i < n; i++) {
      const void *k = CFArrayGetValueAtIndex((CFArrayRef)winsArr, i);
      if (k == nullptr || CFGetTypeID(k) != AXUIElementGetTypeID()) continue;
      AXUIElementRef w = (AXUIElementRef)k;
      Napi::Object o = Napi::Object::New(env);
      o.Set("index", (double)((double)out));
      // [S] title=CopyStringAttr(AXTitle)（0xa0b4）：读成功→String（含空串）；
      // 失败→Null（0xa0fc get_null）
      std::string t;
      if (CopyStringAttr(w, kAXTitleAttribute, t))
        o.Set("title", Napi::String::New(env, t));
      else
        o.Set("title", env.Null());
      // [S] subrole=CopyStringAttr(AXSubrole)（0xa1bc）：读成功且非空才发键
      //（0xa1dc 空串 cbz→0xa244 省键）；失败同省
      std::string sr;
      const bool hasSubrole = CopyStringAttr(w, kAXSubroleAttribute, sr) && !sr.empty();
      if (hasSubrole) o.Set("subrole", Napi::String::New(env, sr));
      // [S] 0xa244-0xa258：subrole 串非空（size 字节 csel 后 cbnz x8）→跳过
      // text_preview 直入 bounds（0xa570）——AXStandardWindow 窗口（Finder
      // 主窗/ZCode 窗）官方恒无 preview、无 subrole 的桌面窗恒有的根因
      //（[E] 双靶 4 轮交替实证）。
      if (!hasSubrole) {
        // [S] text_preview（0xa294 CollectWindowTextPreview→0xa2a0-0xa520
        // 拼装）：budget=400/deadline=now+5s/depth=0；空串省键（0xa4f8）
        std::vector<std::string> texts;
        int32_t budget = 400;
        CollectWindowTextPreview(w, texts, &budget, 0,
                                  std::chrono::steady_clock::now() +
                                      std::chrono::nanoseconds(5000000000LL));
        const std::string preview = BuildWindowPreviewText(texts);
        if (!preview.empty()) o.Set("text_preview", Napi::String::New(env, preview));
      }
      // [S] bounds=CopyPoint(AXPosition)+CopySize(AXSize)→BoundsArray（0xa580/
      // 0xa590/0xa5dc——官方 BoundsArray@0x2d97c 逐分量 fcvtzs 取整）
      double b[4];
      AxFrameAttr(w, b);
      AxBoundsToIntInPlace(b);  // [批次25 axread25] [S] BoundsArray@0x2d97c 两形态取整
      o.Set("bounds", BoundsArray(env, b));
      // [S] window_id=_AXUIElementGetWindow（0xa644）：err==0 且 id!=0→Number
      //（0xa658 vf_numberIj）；否则 Null（0xa698）
      uint32_t wid = 0;
      if (_AXUIElementGetWindow(w, &wid) == kAXErrorSuccess && wid != 0)
        o.Set("window_id", (double)((double)wid));
      else
        o.Set("window_id", env.Null());
      // [S] main=CopyBoolAttr(AXMain,false)（0xa744 cfstring 0xb5758）；focused
      //（0xa7b4-0xa7e4）=CopyFocusedWindowId（0x9ef8 packed，bit32=成功位）成功
      // 且条目 wid!=0 → focused=(wid==packed 低 32 位)；packed 失败或 wid==0 →
      // 回落 CopyBoolAttr(w,AXFocused,false)（0xa7dc cfstring 0xb5778）。
      o.Set("main", Napi::Boolean::New(env, CopyBoolAttr(w, CFSTR("AXMain"), false)));
      bool focusedFlag;
      if ((focusedPacked & (1ULL << 32)) != 0 && wid != 0)
        focusedFlag = (uint32_t)(focusedPacked & 0xffffffffULL) == wid;
      else
        focusedFlag = CopyBoolAttr(w, CFSTR("AXFocused"), false);
      o.Set("focused", Napi::Boolean::New(env, focusedFlag));
      // [S] onscreen（0xa84c-0xa888）：id==0→true（0xa850 cbz→0xa880 mov #1）；
      // 候选向量线性扫（步长 0x50）命中→候选 onscreen 字节（+0x40）；无→false
      bool onscreen = false;
      if (wid == 0) {
        onscreen = true;
      } else {
        for (const auto &c : cands) {
          if (c.id == wid) {
            onscreen = c.onscreen;
            break;
          }
        }
      }
      o.Set("onscreen", Napi::Boolean::New(env, onscreen));
      arr[out++] = o;
      // [S] seen 登记（0xa95c：GetWindow 失败→continue 不登记；成功→push）
      uint32_t wid2 = 0;
      if (_AXUIElementGetWindow(w, &wid2) == kAXErrorSuccess) seenIds.push_back(wid2);
    }
  }
  if (winsArr != nullptr) CFRelease(winsArr);
  // [S+二进制] CG-only 候选合并段（0xaa60-0xaf0c）：seen 内 id 跳过
  //（0xaa78-0xaa88 比对）；条目=index/title（name 空串→Null 0xabe0）/bounds
  //（BoundsArray 取整）/window_id（恒有 Number）/main=false（0xad80 mov
  // w1,#0）/focused=false（0xadf0 mov w1,#0）/onscreen=候选字节
  for (const auto &c : cands) {
    if (std::find(seenIds.begin(), seenIds.end(), c.id) != seenIds.end()) continue;
    Napi::Object o = Napi::Object::New(env);
    o.Set("index", (double)((double)out));
    o.Set("title", c.name.empty() ? (Napi::Value)env.Null()
                                    : (Napi::Value)Napi::String::New(env, c.name));
    double b[4] = {c.bounds.origin.x, c.bounds.origin.y, c.bounds.size.width,
                   c.bounds.size.height};
    AxBoundsToIntInPlace(b);  // [批次25 axread25] [S] 0xaca4 BoundsArray 两形态取整
    o.Set("bounds", BoundsArray(env, b));
    o.Set("window_id", (double)((double)c.id));
    o.Set("main", Napi::Boolean::New(env, false));
    o.Set("focused", Napi::Boolean::New(env, false));
    o.Set("onscreen", Napi::Boolean::New(env, c.onscreen));
    arr[out++] = o;
  }
  CFRelease(axapp);
  return arr;
}

// —— 5c AX/capture 族 ——
// hit-test 门控：[E] 未授权屏录环境 elementAtPoint(700,400) 恒 null（AX 已 trusted 仍空）
static bool AxHitTest(double x, double y, int32_t *outPid,
                      AXUIElementRef *outEl = nullptr) {  // 6 批 P7：可选元素出参
  AXUIElementRef sys = AXUIElementCreateSystemWide();
  if (sys == nullptr) return false;
  // [批次25 scgate25] [S] 0xea50-0xea60：命中测试前把系统级元素的消息超时设为 0.3s
  //（无响应的应用上官方 0.3s 即回 no_element，旧稿走 AX 全局默认超时）
  AXUIElementSetMessagingTimeout(sys, 0.3f);
  AXUIElementRef el = nullptr;
  bool ok = AXUIElementCopyElementAtPosition(sys, (float)x, (float)y, &el) == kAXErrorSuccess &&
            el != nullptr;
  CFRelease(sys);
  if (!ok) return false;
  if (outPid != nullptr) {
    *outPid = -1;
    AXUIElementGetPid(el, outPid);
  }
  if (outEl != nullptr) {
    *outEl = el;  // 调用者接管释放（ClickElementAtPoint 守卫域消费）
  } else {
    CFRelease(el);
  }
  return true;
}
// [S] 批次14 输入拆分：官方 CopyAppFocusedElement(__AXUIElement const*)@
// 0x316d8（116B）——app 焦点元素副作用读：null 门（0x316d8 cbz→ret null）→
// AXUIElementCopyAttributeValue(app,"AXFocusedElement" cfstring@0xb5898)→
// CFGetTypeID==AXUIElementGetTypeID 门（0x31718-0x31730，异型→CFRelease+null）→
// 返回元素（调用方释放）。本仓预热块（0xd8a8-0xd8e8 消费面）拆形承载
//（kAXFocusedUIElementAttribute 常量即 "AXFocusedElement" 同串）。
// [整合员重对位] 定义体与 kuaizhao-batch14 rider（先入：__attribute__((noinline))
// 官方形@0x316d8+自有消费面）重定义冲突——此处降为前向声明（顶层 const 不入
// mangling，声明匹配成立），SH01 消费面经声明先行调用 kuaizhao 定义体。
static AXUIElementRef CopyAppFocusedElement(const AXUIElementRef app);
// [S] 批次14 输入拆分：官方 (anon)(anon)::ReadAxFocusedApplicationPid()@0x42df4
//（184B，双层匿名 ns）——AXUIElementCreateSystemWide→null→-1（0x42e90）→
// CopyAttributeValue(kAXFocusedApplication cfstring@0xb5ab8)→type 门（0x42e38-
// 0x42e48）→AXUIElementGetPid（0x42e58；err!=0→-1 csinv 0x42e64）；全失败路径
// -1；双 CFRelease。消费面=PerformAction press 诊断双读（批次12 0x134a0 段）。
namespace {  // 单层=外层匿名 ns（85 行起）+本层=官方双层 __ZN12_GLOBAL__N_112_GLOBAL__N_1
static int32_t __attribute__((used)) ReadAxFocusedApplicationPid() {
  AXUIElementRef sys = AXUIElementCreateSystemWide();
  if (sys == nullptr) return -1;  // [S] 0x42e90 w20=-1
  int32_t pid = -1;
  AXUIElementRef focused = nullptr;
  if (AXUIElementCopyAttributeValue(sys, kAXFocusedApplicationAttribute,
                                    (CFTypeRef *)&focused) == kAXErrorSuccess &&
      focused != nullptr) {
    if (CFGetTypeID(focused) == AXUIElementGetTypeID()) {  // [S] 0x42e38-0x42e48
      if (AXUIElementGetPid(focused, &pid) != kAXErrorSuccess) pid = -1;  // [S] csinv
    }
    CFRelease(focused);
  }
  CFRelease(sys);
  return pid;
}
}  // namespace（批次14-ReadAxFocusedApplicationPid 双层匿名 ns 形态）
Napi::Value ElementAtPoint(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0) || !IsArgNumber(info, 1)) {
    Napi::TypeError::New(env, "elementAtPoint(x, y) expects global point coordinates")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  double x = info[0].As<Napi::Number>().DoubleValue();
  double y = info[1].As<Napi::Number>().DoubleValue();
  // [S] 官方 0xd7ac-0xd7d0：非有限坐标 TypeError（NaN/Inf 位域门）。
  // [E] 官方 (NaN,400)/(Infinity,400) 实测 TypeError "elementAtPoint coordinates
  // must be finite"（旧实现 (NaN,400) 误返回载荷）
  if (!std::isfinite(x) || !std::isfinite(y)) {
    Napi::TypeError::New(env, "elementAtPoint coordinates must be finite")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  // [S] 官方门控=AXIsProcessTrustedWithOptions({kAXTrustedCheckOptionPrompt:false})
  // （0xd81c-0xd838），非屏录授权检查。[E] 本机屏录未授权（CGPreflight…=false）
  // 环境官方 elementAtPoint(700,400)/(0,0)/(100,30) 实测均返回完整载荷——旧
  // 「未授权屏录恒 null」屏录门控结论作废，改为 AX trusted 门
  {
    const void *optKeys[1] = {kAXTrustedCheckOptionPrompt};
    const void *optVals[1] = {kCFBooleanFalse};
    CFDictionaryRef opts = CFDictionaryCreate(kCFAllocatorDefault, optKeys, optVals, 1,
                                              &kCFTypeDictionaryKeyCallBacks,
                                              &kCFTypeDictionaryValueCallBacks);
    bool trusted = opts != nullptr ? AXIsProcessTrustedWithOptions(opts) : false;
    if (opts != nullptr) CFRelease(opts);
    if (!trusted) return env.Null();
  }
  AXUIElementRef sys = AXUIElementCreateSystemWide();
  if (sys == nullptr) return env.Null();
  // [S+二进制] A5 批次10 逐位勘误（官方 0xd848-0xd850：mov w8,#0x999a;
  // movk #0x3e99,lsl#16; fmov s0,w8——float 0.3f 位模式写 S 寄存器使 d0
  // 高 32 位清零）：CFTimeInterval(double) 实收非规格化 0x000000003E99999A
  // ≈6.9e-39（树路径 0x2e928 同款，capture_details 勘误×2 先例）。旧实数
  // 0.3f 非逐位——慢速 hit-test（巨树冷启动 >0.3s）实数版超时 null、官方
  // denormal 版成功的可观测分叉（elementAtPoint null 缺口第二分叉源）。
  {
    uint64_t timeoutBits = 0x000000003E99999AULL;
    double timeoutVal;
    memcpy(&timeoutVal, &timeoutBits, sizeof(timeoutVal));
    AXUIElementSetMessagingTimeout(sys, timeoutVal);
  }
  AXUIElementRef hit = nullptr;
  AXError he = AXUIElementCopyElementAtPosition(sys, (float)x, (float)y, &hit);
  CFRelease(sys);
  if (he != kAXErrorSuccess || hit == nullptr) return env.Null();
  // [S] 0xd894-0xd8a4：GetPid 失败或 pid<=0 → null
  int32_t pid = -1;
  if (AXUIElementGetPid(hit, &pid) != kAXErrorSuccess || pid <= 0) {
    CFRelease(hit);
    return env.Null();
  }
  // [批次25 axread25] [S] 官方命中后预热块（0xd8a8-0xd8e8）两段：
  // ① CreateApplication(pid) 非空 → WarmAccessibilityTree(app, pid, INT64_MAX)
  //   （0xd8bc mov x2,#0x7fffffffffffffff；返回值不消费）→ 释放。旧稿未复刻——官方
  //   该件为两属性置位+launch-key 缓存（非递归树遍历），其返回的「首拍」位决定后续
  //   captureApp 是否执行 WaitForChildrenStableUntil，缺失会令 elementAtPoint 之后的
  //   captureApp 仍按首拍等待。
  // ② now() → CreateApplication(pid) → CopyAppFocusedElement(app)（焦点元素保留至
  //   BuildElement 之后）→ BuildElement(env, hit, pid, &flag=1, 0, ref="", deadline,
  //   focused)：ref 为空由 BuildElement 内 StoreToken(hit, pid) 新注册。
  // 尾序（0xd950-0xd96c）：释放 hit → focused → app。
  {
    AXUIElementRef warmApp = AXUIElementCreateApplication(pid);
    if (warmApp != nullptr) {
      (void)WarmAccessibilityTree(warmApp, pid, std::chrono::steady_clock::time_point::max());
      CFRelease(warmApp);
    }
  }
  // [S] A5 批次10 勘误删除（官方 StoreToken@0x38608 无上限：mutex
  // 0xb80→CFRetain→u64 计数器 0xbb000+0xe90 无限自增，无任何界检查）：
  // 旧 g_axhCap=1000 门在累计注册超 1000 后令 elementAtPoint 恒 null——
  // 批次 8 登记的 elementAtPoint(400,300) ZCode 窗官方 AXGroup/我方 null
  // 行为缺口的确定根因（[E] 本批复现：Finder 650 四连拍 cum=834 双侧
  // AXGroup，round4 cum=1112 起我方 null/官方照常；官方 1390 注册照常、
  // elements 域 run6 首 ref=axh-4346 同证无上限）。树路径已换逐段预算
  //（elements 域），本点为该门最后残留。
  const std::chrono::steady_clock::time_point deadline =
      std::chrono::steady_clock::now() + std::chrono::nanoseconds(0x100002A05F200LL);  // [S] 0xd90c-0xd920
  AXUIElementRef app = AXUIElementCreateApplication(pid);
  AXUIElementRef focusedEl = app != nullptr ? CopyAppFocusedElement(app) : nullptr;
  Napi::Object result =
      BuildElement(env, hit, pid, nullptr, 0, std::string(), deadline, focusedEl);
  CFRelease(hit);
  if (focusedEl != nullptr) CFRelease(focusedEl);
  if (app != nullptr) CFRelease(app);
  return result;
}
static bool AxTrustedNoPrompt();  // [批次25 axgate25] 前向声明（定义在下方；截图家族/本函数位于定义点之前）
Napi::Value PolicyIdentityAtPoint(const Napi::CallbackInfo &info) {
  // [S+二进制] A5 批次10 全量复刻（官方 PolicyIdentityAtPoint@0xdba4）：
  // 参数门（number，0xdbec typeof）→finite 门（0xe088-0xe0a4，串 0xe090
  // 逐字；[E] 官方 (NaN,400) TypeError，旧实现误返 {pid} 载荷）→
  // AXIsProcessTrustedWithOptions({prompt:false}) 门（0xdf64-0xdfb8；旧
  // CGPreflightScreenCaptureAccess 屏录门为无二进制依据近似，按官方勘正——
  // elementAtPoint 0xd81c 同款门先例）→systemWide+denormal 超时（0xdfcc-
  // 0xdfe8）→CopyElementAtPosition→GetPid 失败/pid<=0→null（0xe024-
  // 0xe040）→NSRunningApplication miss→null（0xe044-0xe05c→0xe16c）→
  // FillAppInfo@0x295d0 载荷（0xe060-0xe080）{pid,bundle_id,name,active}。
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0) || !IsArgNumber(info, 1)) {
    Napi::TypeError::New(env, "policyIdentityAtPoint(x, y) expects global point coordinates")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  if (!AxTrustedNoPrompt()) return env.Null();  // [批次25 axgate25] [E] 未授权态官方 null
  const double px = info[0].As<Napi::Number>().DoubleValue();
  const double py = info[1].As<Napi::Number>().DoubleValue();
  if (!std::isfinite(px) || !std::isfinite(py)) {  // [S] 0xe088 位域门
    Napi::TypeError::New(env, "policyIdentityAtPoint coordinates must be finite")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  {
    const void *optKeys[1] = {kAXTrustedCheckOptionPrompt};
    const void *optVals[1] = {kCFBooleanFalse};
    CFDictionaryRef opts = CFDictionaryCreate(kCFAllocatorDefault, optKeys, optVals, 1,
                                              &kCFTypeDictionaryKeyCallBacks,
                                              &kCFTypeDictionaryValueCallBacks);
    bool trusted = opts != nullptr ? AXIsProcessTrustedWithOptions(opts) : false;
    if (opts != nullptr) CFRelease(opts);
    if (!trusted) return env.Null();  // [S] 0xdfb4 cbnz → 0xe134 null
  }
  AXUIElementRef sys = AXUIElementCreateSystemWide();
  if (sys == nullptr) return env.Null();  // [S] 0xdfd4 cbz → 0xe140
  {
    // [S] 0xdfd8-0xdfe8：denormal 0.3f 位模式（fmov s0,w8——与 elementAtPoint
    // 0xd848/树路径 0x2e928 同款三站点之一）
    uint64_t timeoutBits = 0x000000003E99999AULL;
    double timeoutVal;
    memcpy(&timeoutVal, &timeoutBits, sizeof(timeoutVal));
    AXUIElementSetMessagingTimeout(sys, timeoutVal);
  }
  AXUIElementRef hit = nullptr;
  AXError he = AXUIElementCopyElementAtPosition(sys, (float)px, (float)py, &hit);
  CFRelease(sys);
  if (he != kAXErrorSuccess || hit == nullptr) return env.Null();  // [S] 0xe010
  int32_t pid = -1;
  const bool pidOk =
      AXUIElementGetPid(hit, &pid) == kAXErrorSuccess && pid > 0;  // [S] 0xe024-0xe040
  CFRelease(hit);
  if (!pidOk) return env.Null();
  NSRunningApplication *app = [NSRunningApplication runningApplicationWithProcessIdentifier:pid];
  if (app == nil) return env.Null();  // [S] 0xe05c cbz → 0xe16c Env::Null
  Napi::Object r = Napi::Object::New(env);
  r.Set("pid", (double)(pid));
  r.Set("bundle_id", app.bundleIdentifier != nil
                    ? (Napi::Value)Napi::String::New(env, app.bundleIdentifier.UTF8String)
                    : (Napi::Value)env.Null());
  r.Set("name", app.localizedName != nil
              ? (Napi::Value)Napi::String::New(env, app.localizedName.UTF8String)
              : (Napi::Value)env.Null());
  r.Set("active", Napi::Boolean::New(env, LiveFrontmostPid() == pid));
  return r;
}

// —— [S+二进制] AX 批量读取面（官方 CollectElementSnapshot 批读形态，2026-11-20
// 反汇编取证，ax_native.node 0.6.5）——
// 属性数组：官方懒建全局（0x3641c __cxa_guard 门 + 0xb43b0 指针表 → 0x36478
// CFArrayCreate(默认分配器, 15 指针, #0xf, kCFTypeArrayCallBacks)）15 属性定序：
//  0 AXRole / 1 AXSubrole / 2 AXTitle / 3 AXDescription / 4 AXValue /
//  5 AXPosition / 6 AXSize / 7 AXEnabled / 8 AXFocused / 9 AXSelected /
//  10 AXActionNames / 11 AXChildren / 12 AXTitleUIElement / 13 AXHelp /
//  14 AXIdentifier（AxBatchRead::children 槽 0xb=AXChildren / ::titleUIElement
// 槽 0xc=AXTitleUIElement 双符号实证；AXActionNames 仅为官方批读定序成员，树层
// 载荷不消费）
// 调用点 0x34b80：AXUIElementCopyMultipleAttributeValues(el, attrs, 0, &out)——
// options=0（mov w2,#0x0），批读前记 tag=28（AxCaptureOperation
// copy_multiple_attribute_values，tag 字符串表 0xb4bd8 起第 28 项 0xaaa13）。
// 验证门 0x34b8c-0x34bbc：err!=0 || out==null || CFArrayGetCount(out)!=15 →
// CFRelease 弃批（0x34c58），整节点回退逐属性单读（官方 CopyStringAttr/
// CopyBoolAttr/CopyPoint/CopySize/CopyOptionalBoolAttr 回退同型）。
// 槽语义（SDK AXUIElement.h:226 + 官方逐属性提取闸 0x34be4-0x35c64）：槽
// null=属性不支持；CFError=读取失败；kCFNull/类型不符=按不可用处理（各提取器
// 自带类型门）。性能：Finder 721 全树逐属性 ~3628ms → 官方批读 ~838ms（批次4）。
static CFArrayRef g_axBatchAttrs = nullptr;
static CFArrayRef AxBatchAttrs() {
  if (g_axBatchAttrs == nullptr) {
    const CFStringRef kNames[15] = {
        kAXRoleAttribute, kAXSubroleAttribute, kAXTitleAttribute, kAXDescriptionAttribute,
        kAXValueAttribute, kAXPositionAttribute, kAXSizeAttribute, kAXEnabledAttribute,
        kAXFocusedAttribute, kAXSelectedAttribute, CFSTR("AXActionNames"),
        kAXChildrenAttribute, kAXTitleUIElementAttribute, kAXHelpAttribute,
        kAXIdentifierAttribute};
    g_axBatchAttrs = CFArrayCreate(kCFAllocatorDefault, (const void **)kNames, 15,
                                   &kCFTypeArrayCallBacks);
  }
  return g_axBatchAttrs;
}
// 槽取值（官方 CFArrayGetValueAtIndex 直取，无边界门——验证门已保 count==15）
static CFTypeRef AxBatchSlot(CFArrayRef vals, CFIndex idx) {
  if (vals == nullptr || idx < 0 || idx >= CFArrayGetCount(vals)) return nullptr;
  return CFArrayGetValueAtIndex(vals, idx);
}
// 字符串槽（官方 0x34be4-0x34c54 形态：null/CFError/非 CFString → 不可用）
static bool AxBatchString(CFArrayRef vals, CFIndex idx, std::string *out) {
  CFTypeRef v = AxBatchSlot(vals, idx);
  if (v == nullptr || CFGetTypeID(v) == CFErrorGetTypeID() ||
      CFGetTypeID(v) != CFStringGetTypeID())
    return false;
  if (out != nullptr) *out = CFStringToStd((CFStringRef)v);
  return true;
}
// 布尔槽（官方 0x359c8-0x35a38 形态：CFBoolean 取值，其余含 null/CFError 取默认）
static bool AxBatchBool(CFArrayRef vals, CFIndex idx, bool dflt) {
  CFTypeRef v = AxBatchSlot(vals, idx);
  if (v != nullptr && CFGetTypeID(v) != CFErrorGetTypeID() &&
      CFGetTypeID(v) == CFBooleanGetTypeID())
    return CFBooleanGetValue((CFBooleanRef)v);
  return dflt;
}
// 可选布尔槽（官方 0x35ae0-0x35b4c / CopyOptionalBoolAttr 0x3932c 同构：仅
// CFBoolean 槽返回 true 且出值，其余不发键）
static bool AxBatchOptionalBool(CFArrayRef vals, CFIndex idx, bool *out) {
  CFTypeRef v = AxBatchSlot(vals, idx);
  if (v != nullptr && CFGetTypeID(v) != CFErrorGetTypeID() &&
      CFGetTypeID(v) == CFBooleanGetTypeID()) {
    if (out != nullptr) *out = CFBooleanGetValue((CFBooleanRef)v);
    return true;
  }
  return false;
}
// AXValue 点槽（官方 0x35798-0x357f8：CFGetTypeID==AXValueGetTypeID 门 +
// AXValueGetType==kAXValueTypeCGPoint 枚举门 → AXValueGetValue(w1=#0x1)）
static bool AxBatchPoint(CFArrayRef vals, CFIndex idx, CGPoint *out) {
  CFTypeRef v = AxBatchSlot(vals, idx);
  if (v == nullptr || CFGetTypeID(v) == CFErrorGetTypeID() ||
      CFGetTypeID(v) != AXValueGetTypeID() || AXValueGetType((AXValueRef)v) != kAXValueTypeCGPoint)
    return false;
  return AXValueGetValue((AXValueRef)v, kAXValueTypeCGPoint, out);
}
// AXValue 尺寸槽（官方 0x35820-0x35880：同上门 + kAXValueTypeCGSize(w1=#0x2)）
static bool AxBatchSize(CFArrayRef vals, CFIndex idx, CGSize *out) {
  CFTypeRef v = AxBatchSlot(vals, idx);
  if (v == nullptr || CFGetTypeID(v) == CFErrorGetTypeID() ||
      CFGetTypeID(v) != AXValueGetTypeID() || AXValueGetType((AXValueRef)v) != kAXValueTypeCGSize)
    return false;
  return AXValueGetValue((AXValueRef)v, kAXValueTypeCGSize, out);
}
// children 槽（官方 AxBatchRead::children 0x395c0：槽 0xb，null/CFError 门 +
// CFArrayGetTypeID 门，非数组返回 null）
static CFArrayRef AxBatchChildrenArray(CFArrayRef vals);  // 前置（类成员体引用）
// [T] AxBatchRead 槽访问器@0x392b8（titleUIElement() const，116B）/
// @0x395c0（children() const，116B）——官方批读结果类面；本重建以 CFArrayRef
// 包装类承载，访问器 noinline 独立发射。
class AxBatchRead {
  CFArrayRef vals_;
public:
  explicit AxBatchRead(CFArrayRef vals) : vals_(vals) {}
  __attribute__((noinline)) AXUIElementRef titleUIElement() const;  // 槽 0xc（官方 0x392b8）
  __attribute__((noinline)) CFArrayRef children() const;            // 槽 0xb（官方 0x395c0）
};
AXUIElementRef AxBatchRead::titleUIElement() const {
  CFTypeRef v = AxBatchSlot(vals_, 12);
  if (v == nullptr || CFGetTypeID(v) == CFErrorGetTypeID() ||
      CFGetTypeID(v) != AXUIElementGetTypeID())
    return nullptr;
  return (AXUIElementRef)v;
}
CFArrayRef AxBatchRead::children() const { return AxBatchChildrenArray(vals_); }
static CFArrayRef AxBatchChildrenArray(CFArrayRef vals) {
  CFTypeRef v = AxBatchSlot(vals, 11);
  if (v == nullptr || CFGetTypeID(v) == CFErrorGetTypeID() ||
      CFGetTypeID(v) != CFArrayGetTypeID())
    return nullptr;
  return (CFArrayRef)v;
}
// titleUIElement 槽（官方 AxBatchRead::titleUIElement 0x392b8：槽 0xc，
// null/CFError 门 + AXUIElementGetTypeID 门；槽所有权归批读数组，调用方勿释放）
// capture 树节点（[E] 键序/条件字段：actions 恒空数组、selected 按角色省略、
// default_action 恒 false、children 仅父节点出现；value 数字串化；subrole 在 title 前）
// depth/budget（官方 CollectElementSnapshot 0x35d88 反汇编，2026-11-20）：
//  - depth > 29 不再收集 children（窗口 children 起始 depth=1 深展开；menubar item
//    传 30 恒叶子；i==2 关闭菜单传 29 只展开一层——官方 els 实测 menubar item 无
//    children 键、"文件"AXMenu 恰好一层 directKids）；
//  - budget 为官方逐段预算指针（窗口段/menubar 段各 1000，0x2f2d0/0x2f1d4 均mov #0x3e8，
//    互不共享），每收一个节点 -1、<1 即停；ref 注册表 g_axRefMap 仍跨段跨轮增长（官方
//    二连调实测 run2 首个 ref=axh-228 且 readElement 有效）。
extern "C" AXError _AXUIElementGetWindow(AXUIElementRef element, uint32_t *windowID);  // [S] 前置（正式声明在后，重复声明兼容）
// —— 杂散收口 S1：AX 捕获诊断状态机（官方 AxCaptureDiagnosticState 全链，2026-11-21）——
// [S] 官方结构（BeginCaptureDiagnostic 0x3bf58 反汇编，对象 0x20=32B，__shared_ptr_
// emplace 控制块 0x18）：+0x00 int32 pid / +0x04 int32 window_id / +0x08 int64
// started(steady_clock ns) / +0x10 int64 deadline / +0x18 uint8 phase /
// +0x19 uint8 lastOperation / +0x1c int32 nodesVisited。全局表 = mutex(0xbbc40)
// + unordered_map<uint64 key, shared_ptr<State>>（key=windowId | pid<<32，0x3bfd0
// orr 组键）。写入方为 thread_local g_active_capture_diagnostic（TLV 描述符
// 0xbbe38，全二进制 16 处写点，逐点见 stray-closeup.md §3）；唯一暴露面 =
// captureAppDiagnostic（0xbdd8）。生命周期：Begin 于 CaptureAppAsync 0xba98
//（worker 入队前）；End 于 worker 完成 0x3ca28 或 worker 分配失败 0xbc18。
struct AxCaptureDiagnosticState {
  int32_t pid = 0;
  int32_t windowId = 0;
  int64_t startedNs = 0;
  int64_t deadlineNs = 0;
  uint8_t phase = 0;
  uint8_t lastOperation = 0;
  int32_t nodesVisited = 0;
};
static std::mutex g_axDiagMutex;
static std::unordered_map<uint64_t, std::shared_ptr<AxCaptureDiagnosticState>> g_axDiagTable;
static thread_local std::shared_ptr<AxCaptureDiagnosticState> g_active_capture_diagnostic;
// [S] AxCaptureOperationName 表 @0xb4bd8（32 项 char*，>31 → "unknown" 0xaa789）
// —— 名串逐字（0xaa6e7-0xac80a）：
// [b21-f3-B1] 官方形参类型签名改形：匿名 ns 枚举 AxCaptureOperation（官方
// ENS_18AxCaptureOperationE 载体；值域=官方 op 表 0..31）。Drora 前缀退役。
enum AxCaptureOperation { kAxCaptureOperationBound = 32 };  // 值域哨兵
__attribute__((used))  // [b21-f3-B1] 防 -Os 内联消除（ghostState 单点消费）
static const char *AxCaptureOperationName(AxCaptureOperation op) {
  static const char *const kNames[32] = {
      "none",                              // 0x0
      "capture_mutex_wait",                // 0x1
      "trust_probe",                       // 0x2
      "process_identity",                  // 0x3
      "create_application",                // 0x4
      "cg_window_scan",                    // 0x5
      "set_attribute:AXManualAccessibility",  // 0x6
      "set_attribute:AXEnhancedUserInterface",  // 0x7
      "copy_attribute:AXRole",             // 0x8
      "copy_attribute:AXSubrole",          // 0x9
      "copy_attribute:AXTitle",            // 0xa
      "copy_attribute:AXDescription",      // 0xb
      "copy_attribute:AXTitleUIElement",   // 0xc
      "copy_attribute:AXHelp",             // 0xd
      "copy_attribute:AXIdentifier",       // 0xe
      "copy_attribute:AXValue",            // 0xf
      "copy_attribute:AXPosition",         // 0x10
      "copy_attribute:AXSize",             // 0x11
      "copy_attribute:AXEnabled",          // 0x12
      "copy_attribute:AXFocused",          // 0x13
      "copy_attribute:AXMain",             // 0x14
      "copy_attribute:AXChildren",         // 0x15
      "copy_attribute:AXFocusedWindow",    // 0x16
      "copy_attribute:AXMainWindow",       // 0x17
      "copy_attribute:AXWindows",          // 0x18
      "copy_attribute:AXParent",           // 0x19
      "copy_attribute:AXMenuBar",          // 0x1a
      "copy_action_names",                 // 0x1b
      "copy_multiple_attribute_values",    // 0x1c（批读入口 tag=28）
      "is_attribute_settable:AXValue",     // 0x1d
      "get_window_id",                     // 0x1e
      "app_snapshot",                      // 0x1f
  };
  const int v = (int)op;  // [b21-f3-B1] 枚举形参内比较（值域/返回零改动）
  if (v < 0 || v > 31) return "unknown";
  return kNames[v];
}
// [b21-f3-C1] 官方 __ZN12_GLOBAL__N_119CopyDictionaryInt64EPK14__CFDictionaryPK10__CFStringRx
// 0x28b18 宿主逻辑提取件（InspectPngContent w/h 读点原内联体上移；[S] 官方
// 0x28b28 CFDictionaryGetValue→0x28b2c CFGetTypeID CFNumber 门→CFNumberGetValue
// SInt64 三步同构；返回=bool，出参 Rx=long long&）。
static bool CopyDictionaryInt64(CFDictionaryRef dict, CFStringRef key, long long &out) {
  CFNumberRef n = (CFNumberRef)CFDictionaryGetValue(dict, key);
  if (n == nullptr) return false;
  return CFNumberGetValue(n, kCFNumberSInt64Type, &out);
}
// [S] AxCapturePhaseName 表 @0xb4b58（16 项，>15 → "unknown"）——官方二进制仅
// 3 个 phase 写点（TLV 扫描全量）：1=worker_started（Execute 0x3cb6c）、
// 2=capture_lock（CollectCaptureAppSnapshot 入口 0x2e6e8）、0xc=menu_traversal
//（CollectMenuBarElements 0x324c8）；0=admitted 为 Begin 零初始化缺省。
// [b21-f3-A'1] 官方形参类型复合迁移：匿名 ns 枚举 AxCapturePhase（官方 mangled
// 形参 ENS_14AxCapturePhaseE 的类型载体；枚举值域=官方 phase 表 0..15，
// kAxCapturePhaseBound=哨兵）。函数名 Drora 前缀退役→官方 AxCapturePhaseName。
enum AxCapturePhase { kAxCapturePhaseBound = 16 };  // 值域哨兵（枚举底 int，mangling 不含底层型）
__attribute__((used))  // [b21-f3-A'1] 防 -Os 内联消除（ghostState 单点消费）
static const char *AxCapturePhaseName(AxCapturePhase ph) {
  static const char *const kNames[16] = {
      "admitted", "worker_started", "capture_lock", "accessibility_check",
      "identity_check", "application_create", "cg_window_scan", "accessibility_warm",
      "window_resolve", "window_stabilize", "window_metadata", "tree_traversal",
      "menu_traversal", "final_identity_check", "app_snapshot", "native_complete",
  };
  const int v = (int)ph;  // [b21-f3-A'1] 枚举形参内比较（值域/返回零改动）
  if (v < 0 || v > 15) return "unknown";
  return kNames[v];
}
// [S] BeginCaptureDiagnostic 0x3bf58：新建 State{pid,windowId,started=now,deadline}，
// 加锁按 key 替换旧条目（已存在 → 旧 shared_ptr 释放后覆盖，0x3c430 分支）并返回。
__attribute__((noinline)) static std::shared_ptr<AxCaptureDiagnosticState> BeginCaptureDiagnostic(
    int32_t pid, uint32_t windowId, std::chrono::steady_clock::time_point deadline) {
  auto st = std::make_shared<AxCaptureDiagnosticState>();
  st->pid = pid;
  st->windowId = (int32_t)windowId;
  st->startedNs = std::chrono::duration_cast<std::chrono::nanoseconds>(
      std::chrono::steady_clock::now().time_since_epoch()).count();
  st->deadlineNs = std::chrono::duration_cast<std::chrono::nanoseconds>(
      deadline.time_since_epoch()).count();
  const uint64_t key = (uint64_t)(uint32_t)pid << 32 | (uint64_t)windowId;
  std::lock_guard<std::mutex> lock(g_axDiagMutex);
  g_axDiagTable[key] = st;  // [S] 已存在键=替换（官方 0x3c430 释放旧值后存新）
  return st;
}
// [S] EndCaptureDiagnostic 0x3c668：按 State 内 pid/windowId 组 key 从表 erase。
static void EndCaptureDiagnostic(const std::shared_ptr<AxCaptureDiagnosticState> &st) {
  if (st == nullptr) return;
  const uint64_t key = (uint64_t)(uint32_t)st->pid << 32 | (uint64_t)(uint32_t)st->windowId;
  std::lock_guard<std::mutex> lock(g_axDiagMutex);
  g_axDiagTable.erase(key);
}
// [S] TLV 写点等价（官方每写点 inline：TLV init → 非空 → strb [state+0x18/0x19]，
// 如 WarmAccessibilityTree 0x2bfc8 op=6 / 0x2c01c op=7；空指针静默跳过）
static inline void DroraDiagSetPhase(uint8_t ph) {
  auto st = g_active_capture_diagnostic;  // 读 thread_local 拷贝（官方 ldr 后判空）
  if (st != nullptr) st->phase = ph;
}
static inline void DroraDiagSetOp(uint8_t op) {
  auto st = g_active_capture_diagnostic;
  if (st != nullptr) st->lastOperation = op;
}
// [S] nodes_visited 递增（CollectElementSnapshot 0x34b44 add x9,x8,#0x1c +
// ldsetal 原子 or-1）：每元素快照 +1。
static inline void DroraDiagNoteNode() {
  auto st = g_active_capture_diagnostic;
  if (st != nullptr) __sync_fetch_and_add(&st->nodesVisited, 1);
}

// —— 杂散收口 S6：LimitSnapshotText（官方 0x322a0 全函数，2026-11-21）——
// [S] 语义（0x322a0-0x323d0 逐位）：budget 非空 → allow=min(*budget,limit)
//（0x322b8 csel lo）→ 截断位回退 UTF-8 续字节（&0xc0)==0x80 循环，0x3231c/
// 0x32358 两形态：budget 从头部、无 budget 从尾部）→ resize(want) →
// budget 模式 *budget -= 新 size（0x323ac-0x323b4）。无 budget → 纯 limit 截断。
// 官方调用面：快照级账本初值 0x400000（CollectCaptureAppSnapshot 0x2ebb0
// mov w8,#0x400000 → sp+0xb0，贯穿传 CollectElementSnapshot 末参 budget）；
// 逐字段 limit：role/subrole/title/desc/ident/help/titleUI 链=0x4000（16384，
// 0x34ca0/0x34d64/0x34f08/0x35164/0x353d8/0x35508/0x3562c），AXValue=0x40000
//（262144，0x35720）。iTerm2 AXTextArea 巨文本 50165 < 0x40000 且账本充足 →
// 官方输出全文（[E] 批次 5 实测）；超限/账本燃尽才截断——本重建此前无任何截断，
// 巨文本>0x40000 场景与官方撕裂，本函数收口。
static void LimitSnapshotText(std::string &s, size_t limit, size_t *budget) {
  const size_t cur = s.size();
  if (budget != nullptr) {
    const size_t allow = *budget < limit ? *budget : limit;  // [S] min csel 0x322bc
    if (cur <= allow) {  // [S] 0x322c8 b.lo 反向：cur<allow 走截断；≤ 走原长
      s.resize(cur);
    } else {
      // [S] 0x3231c：检查 s[want]（截断位本身），续字节则回退 want 到非续字节
      // 或 0（0x3232c subs b.ne 循环；燃尽 0x32334 → 截 0）
      size_t want = allow;
      while (want > 0 && (s[want] & 0xc0) == 0x80) want--;
      s.resize(want);
    }
    *budget -= s.size();  // [S] 账本递减（0x323ac-0x323b4，可下穿 0 无钳制）
  } else {
    if (cur <= limit) {
      s.resize(cur);
    } else {
      size_t want = limit;  // [S] 无账本分支 0x32358 同款回退
      while (want > 0 && (s[want] & 0xc0) == 0x80) want--;
      s.resize(want);
    }
  }
}

// —— 杂散收口 S1：activateAppFrameSurface 依赖 helpers（官方反汇编，2026-11-21）——
// [S] LivePidMatchesExpectedBundle(int, const std::string&) 0x31528：pid<1 或
// bundle 串空 → false；NSRunningApplication(pid) null/isTerminated/bundleIdentifier
// null → false；NSString(UTF8 bytes) caseInsensitiveCompare(bundleIdentifier)==
// NSOrderedSame → true。autoreleasePool 包裹（0x31558 push / 0x3161c pop）。
__attribute__((used))  // [b21-f1] 防 -O3 内联消隐（官方 0x31528 独立发射在位）
static bool LivePidMatchesExpectedBundle(int32_t pid, const std::string &expectedBundle) {
  if (pid < 1 || expectedBundle.empty()) return false;
  @autoreleasepool {
    NSRunningApplication *app =
        [NSRunningApplication runningApplicationWithProcessIdentifier:pid];
    if (app == nil || app.isTerminated) return false;
    NSString *liveBundle = app.bundleIdentifier;
    if (liveBundle == nil) return false;
    NSString *expected = [[NSString alloc] initWithBytes:expectedBundle.data()
                                                  length:expectedBundle.size()
                                                encoding:NSUTF8StringEncoding];
    if (expected == nil) return false;
    const NSComparisonResult r = [liveBundle caseInsensitiveCompare:expected];
    return r == NSOrderedSame;
  }
}
// [S] FreshAXIsTrusted 0x27978：AXIsProcessTrustedWithOptions(
// {kAXTrustedCheckOptionPrompt: kCFBooleanFalse})——每次现查不弹窗。
static bool FreshAXIsTrusted() {
  const void *keys[] = {kAXTrustedCheckOptionPrompt};
  const void *vals[] = {kCFBooleanFalse};
  CFDictionaryRef opts = CFDictionaryCreate(kCFAllocatorDefault, keys, vals, 1,
                                            &kCFTypeDictionaryKeyCallBacks,
                                            &kCFTypeDictionaryValueCallBacks);
  const bool trusted = AXIsProcessTrustedWithOptions(opts);
  if (opts != nullptr) CFRelease(opts);
  return trusted;
}
// [S] CopyFocusedWindowId 0x2cca0：AXFocusedWindow 读 → AXUIElement 类型门 →
// _AXUIElementGetWindow → 打包 (err==0 ? 1<<32|wid : 0)；bit32=错误位，
// 低 32 位=窗口号（消费方 0x1286c tbnz #0x20 判错、比较低 32 与 actualWindowId）。
static uint64_t CopyFocusedWindowId(AXUIElementRef app) {
  CFTypeRef v = nullptr;
  if (AXUIElementCopyAttributeValue(app, CFSTR("AXFocusedWindow"), &v) != kAXErrorSuccess ||
      v == nullptr)
    return 0;
  uint64_t out = 0;
  if (CFGetTypeID(v) == AXUIElementGetTypeID()) {
    uint32_t wid = 0;
    if (_AXUIElementGetWindow((AXUIElementRef)v, &wid) == kAXErrorSuccess)
      out = (uint64_t)1 << 32 | (uint64_t)wid;
  }
  CFRelease(v);
  return out;
}

// ============================================================================
// [kuaizhao-batch14] 快照值类型——官方布局逐字段复原（[T] 编译期断言钉扎）
// 依据：AxElementSnapshotData D2 dtor@0x3a56c（children 逆序析构循环步长
// 0x110=sizeof；actions vector<string> 步长 0x18；4×optional<string> engage 位
// 0x48/0x68/0x88/0xa8）+ ElementSnapshotToNapi@0x3ae20 逐字段读点
// （0x00 ref/0x18 role/0x30 subrole/0x50 title/0x70 description/0x90 value/
// 0xb0 bounds(array<int,4>→SnapshotBoundsToNapi)/0xc0 enabled/0xc1 focused/
// 0xc2+0xc3 selected(optional<bool>)/0xc4 default_action/0xc5 editable/
// 0xc8 actions(vector<string> 步长 0x18 逐项 set_element)/0xe0 ownerPid(int)/
// 0xe8 children(vector<AxElementSnapshotData> 步长 0x110 递归 ToNapi)/
// 0x100+0x104 children_total(optional<int>)/0x108+0x10c children_offset
//（0x3b85c 键字面实测）。sizeof=0x110 全账闭合（0xc6/0xc7/0xe4 与尾注 0 平台
// 填充位无读写点）。
// AxAppSnapshotData 依据：move-assign@0x33018（0x00 32bit 整拷 + 两段
// optional<string> 24B 搬移 engage 位 0x20/0x40 + 0x48 单字节拷）+ D1
// dtor@0x331c0（两 optional 逆序释放）；字段名 0x08=bundleIdentifier/
// 0x28=localizedName 按我方批次10 [S] 注（CollectCaptureAppSnapshot 填充点
// 0x2cbc/0x2e0c）与 CaptureSnapshotToNapi app 块键序（bundle_id 先于 name，
// active 直读 +0x48）。
// ============================================================================
struct AxElementSnapshotData {
  std::string ref;                    // 0x00（StoreToken 产物）
  std::string role;                   // 0x18
  std::optional<std::string> subrole;       // 0x30（engage 0x48）
  std::optional<std::string> title;         // 0x50（engage 0x68）
  std::optional<std::string> description;   // 0x70（engage 0x88）
  std::optional<std::string> value;         // 0x90（engage 0xa8）
  std::array<int, 4> bounds;          // 0xb0
  bool enabled = true;                // 0xc0
  bool focused = false;               // 0xc1
  std::optional<bool> selected;       // 0xc2/0xc3
  bool default_action = false;        // 0xc4
  bool editable = false;              // 0xc5
  std::vector<std::string> actions;   // 0xc8（步长 0x18=string）
  int owner_pid = -1;                 // 0xe0
  std::vector<AxElementSnapshotData> children;  // 0xe8（步长 0x110=自类型）
  std::optional<int> children_total;  // 0x100（engage 0x104）
  std::optional<int> children_offset; // 0x108（engage 0x10c）
};
static_assert(sizeof(AxElementSnapshotData) == 0x110, "official sizeof via D2@0x3a56c children-loop stride");
static_assert(offsetof(AxElementSnapshotData, role) == 0x18, "official 0x18 (ToNapi 0x3af08)");
static_assert(offsetof(AxElementSnapshotData, subrole) == 0x30, "official 0x30 (ToNapi 0x3af78 engage 0x48)");
static_assert(offsetof(AxElementSnapshotData, title) == 0x50, "official 0x50 (ToNapi 0x3afe8 engage 0x68)");
static_assert(offsetof(AxElementSnapshotData, description) == 0x70, "official 0x70 (ToNapi 0x3b058 engage 0x88)");
static_assert(offsetof(AxElementSnapshotData, value) == 0x90, "official 0x90 (ToNapi 0x3b0c8 engage 0xa8)");
static_assert(offsetof(AxElementSnapshotData, bounds) == 0xb0, "official 0xb0 (SnapshotBoundsToNapi 调用点 0x3b12c)");
static_assert(offsetof(AxElementSnapshotData, enabled) == 0xc0, "official 0xc0 (ToNapi 0x3b190)");
static_assert(offsetof(AxElementSnapshotData, focused) == 0xc1, "official 0xc1 (ToNapi 0x3b1f4)");
static_assert(offsetof(AxElementSnapshotData, selected) == 0xc2, "official 0xc2/0xc3 (ToNapi 0x3b258/0x3b264)");
static_assert(offsetof(AxElementSnapshotData, default_action) == 0xc4, "official 0xc4 (ToNapi 0x3b2c8)");
static_assert(offsetof(AxElementSnapshotData, editable) == 0xc5, "official 0xc5 (ToNapi 0x3b328)");
static_assert(offsetof(AxElementSnapshotData, actions) == 0xc8, "official 0xc8 (ToNapi 0x3b3f4 步长 0x18)");
static_assert(offsetof(AxElementSnapshotData, owner_pid) == 0xe0, "official 0xe0 (ToNapi 0x3b390 vf_numberIi)");
static_assert(offsetof(AxElementSnapshotData, children) == 0xe8, "official 0xe8 (ToNapi 0x3b580 步长 0x110)");
static_assert(offsetof(AxElementSnapshotData, children_total) == 0x100, "official 0x100/0x104 (ToNapi 0x3b714/0x3b720)");
static_assert(offsetof(AxElementSnapshotData, children_offset) == 0x108, "official 0x108/0x10c (ToNapi 0x3b85c)");

// [T] SnapshotBoundsToNapi@0x3abe8：array<int,4>→Number::From(int)×4 逐位
//（vf_numberIi）；官方独立 t 符号（3248B 计量=0x3ae20 头前排序差，实际 568B
// 桶面）。
__attribute__((noinline)) static Napi::Array SnapshotBoundsToNapi(Napi::Env env, const std::array<int, 4> &b) {
  Napi::Array a = Napi::Array::New(env, 4);
  for (int i = 0; i < 4; i++) a[(uint32_t)i] = Napi::Number::New(env, b[(size_t)i]);
  return a;
}

// [T] ElementSnapshotToNapi@0x3ae20 键序逐站：ref,role,subrole?,title?,
// description?,value?,bounds,enabled,focused,selected?,default_action,editable,
// ownerPid,actions,children(非空才发),children_total?,children_offset?。
// children 空向量省键（官方 0x3b584 b.eq 0x3b714 直跳 total 段）；actions 恒发
//（含空数组）；ownerPid vf_numberIi。noinline=官方独立 t 符号形态（0x3ae20）。
__attribute__((noinline)) static Napi::Object ElementSnapshotToNapi(
    Napi::Env env, const AxElementSnapshotData &d) {
  Napi::Object o = Napi::Object::New(env);
  o.Set("ref", Napi::String::New(env, d.ref));
  o.Set("role", Napi::String::New(env, d.role));
  if (d.subrole.has_value()) o.Set("subrole", Napi::String::New(env, *d.subrole));
  if (d.title.has_value()) o.Set("title", Napi::String::New(env, *d.title));
  if (d.description.has_value()) o.Set("description", Napi::String::New(env, *d.description));
  if (d.value.has_value()) o.Set("value", Napi::String::New(env, *d.value));
  o.Set("bounds", SnapshotBoundsToNapi(env, d.bounds));
  o.Set("enabled", Napi::Boolean::New(env, d.enabled));
  o.Set("focused", Napi::Boolean::New(env, d.focused));
  if (d.selected.has_value()) o.Set("selected", Napi::Boolean::New(env, *d.selected));
  o.Set("default_action", Napi::Boolean::New(env, d.default_action));
  o.Set("editable", Napi::Boolean::New(env, d.editable));
  o.Set("ownerPid", (double)(d.owner_pid));
  o.Set("actions", [&] {
    Napi::Array arr = Napi::Array::New(env, (uint32_t)d.actions.size());
    for (size_t i = 0; i < d.actions.size(); i++)
      napi_set_element(env, arr, (uint32_t)i, Napi::String::New(env, d.actions[i]));
    return (Napi::Value)arr;
  }());
  if (!d.children.empty()) {
    Napi::Array kids = Napi::Array::New(env, (uint32_t)d.children.size());
    for (size_t i = 0; i < d.children.size(); i++)
      kids[(uint32_t)i] = ElementSnapshotToNapi(env, d.children[i]);
    o.Set("children", kids);
  }
  if (d.children_total.has_value()) o.Set("children_total", (double)(*d.children_total));
  if (d.children_offset.has_value()) o.Set("children_offset", (double)(*d.children_offset));
  return o;
}

// ============================================================================
// [kuaizhao-batch14→15 终裁] std-type-missing：optional<CGWindowCandidate>::
// operator=（官方 0x31ba8，176B，mangling aSB8nn200100IRKS2_vEE=双模板参
// <const T&, void> 旧 libc++ 形）——批次15 本域复测（2026-11-22）：CommandLineTools
// SDK libc++ optional:733-738 声明形=template<class _Up=value_type,
// enable_if_t<...,int>=0>（第二参非类型 int）——任何实例化路径 mangling 恒
// <U,(int)0>=Li0EE≠官方 vEE；显式实例化单测（未 odr-use 被编译器弃置）与自然
// 使用单测（noinline 包装内全内联，零独立符号）双证。唯一收敛路径=换 Xcode 26.2
// SDK libc++ 头（工具链头版本差，全批基线钉扎 CommandLineTools，禁扰动全局面）。
// 176B/1 枚=结构性不可达豁免（nmdiff15 v2 逐枚账实登，非施工满配）。
// [kuaizhao-batch14] CollectElementSnapshot@0x34978——BuildTreeNode（采集/预算/
// 序列化交织）拆分为官方 Collect→Data→ToNapi 三段的第一段。
// [T] 官方签名（mangling 逐参）：(el, int, int*, int, time_point, uint64, size_t*,
// AXUIElementRef, AXUIElementRef)——入口闸 0x349b8/0x349c0 cbz el/registered，
// 0x349c4-0x349cc ldr w8,[x3]; cmp #1; b.lt = *budget>=1 门（与我方 *budget<1
// 等价），0x349dc now()>=deadline 闸，sret=0x110（AxElementSnapshotData 返回值）
// ；StoreToken(el,w2,optional{x6}) 调用点 0x34a64（我方 append-only 注册表
// AxhRef 一比一，见 499 行注）；递归点 0x361f0（w4=depth+1、x3/x7 共享指针、
// x6 直通）；nodes_visited 原子写 0x34b44。我方 textBudget 账本沿 thread_local
// 指针承载（官方 x7/sp+0xb0 槽位语义未定谳 [I]，账本行为面=批次10 [E] 既有）。
// ============================================================================
static thread_local size_t *g_snapTextLedger = nullptr;
__attribute__((noinline)) static AxElementSnapshotData CollectElementSnapshot(
    AXUIElementRef el, int pidCtx, int *budget, int depth,
    std::chrono::steady_clock::time_point deadline, uint64_t token,
    size_t *nodesVisited, AXUIElementRef outDefaultButton, AXUIElementRef outTitleUi) {
  // [批次25 axread25] [S] pidCtx 即官方第 2 参 int pid：StoreToken 注册 ctx（0x34a58
  // ldr w2,[sp,#0x4c]）、owner_pid 回落值（0x34aa8-0x34aac csel）与递归透传（0x361dc
  // ldr w2,[sp,#0x4c]）——旧稿弃置且调用方恒传 0（句柄表 Entry.pid 全为 0）。
  (void)token;     // 形态位：官方透传 StoreToken(optional 值)（我方自增计数同构）
  // [批次25 axread25] [S] outDefaultButton 即官方栈参 AXUIElementRef（0x34ab4 ldr x8,[x29,#0x10]）：
  // 窗口段传选中窗/应用元素的 AXDefaultButton（0x2f2ec-0x2f388），菜单栏段传空
  //（0x325d8/0x3279c str xzr）；本节点与之 CFEqual 即 default_action=true。
  (void)outTitleUi;        // 形态位：官方 titleUI 外移槽（同上，元素域未消费）
  size_t *textBudget = g_snapTextLedger;
  // [批次25 axread25] [S] 官方 x7 文本账本指针门（每段文本读前置：指针空或 *ptr==0 即跳过该
  // 属性——0x34cbc/0x34cc8/0x34e5c/0x350b8/0x352ac/0x35424/0x35548/0x35674 同型）；旧稿
  // 无门，账本燃尽后仍「读成功」并经 Limit 截成空串。函数头注「官方 x7/sp+0xb0
  // 槽位语义未定谳 [I]」自本批定谳：x7 即快照级文本账本指针（调用点 0x2f480
  // add x7,sp,#0xb0、递归 0x361ec mov x7,x21；初值 0x2ebb0 mov #0x400000）。
  const auto textBudgetOk = [textBudget]() -> bool {
    return textBudget != nullptr && *textBudget != 0;
  };
  AxElementSnapshotData d;
  // [E] 不去重：桌面组重复 app 副本亦入树；预算门替换原 g_axhCap 全局门（旧门在
  // 第二次 capture 即恒 false，与官方"第二轮自 axh-N+1 续"实测相悖）
  if (el == nullptr || budget == nullptr || *budget < 1) return d;
  // [S+二进制] deadline 入口闸（CollectElementSnapshot 0x349dc now()>=deadline →
  // 整节点放弃）。
  if (std::chrono::steady_clock::now() >= deadline) return d;
  // [S+二进制] 杂散收口 S2：批读入口诊断写点（官方 0x34b2c-0x34b54：TLV 写
  // op=0x1c copy_multiple_attribute_values + nodes_visited 原子 ldsetal or-1）
  DroraDiagSetOp(0x1c);
  DroraDiagNoteNode();
  if (nodesVisited != nullptr) (*nodesVisited)++;
  (*budget)--;
  d.ref = StoreToken(el, pidCtx, std::optional<uint64_t>(token));  // [T] 0x34a64 调用形
  // [S+二进制] AX 批量读取面（官方 CollectElementSnapshot 形态，2026-11-20）：
  // 每节点单 IPC AXUIElementCopyMultipleAttributeValues(el, 15属性, 0, &axVals)
  //（官方调用点 0x34b80，前置 tag=28 copy_multiple_attribute_values）；验证门
  // 0x34b8c-0x34bbc：err!=0 || axVals==null || CFArrayGetCount!=15 → CFRelease
  // 弃批，整节点回退逐属性单读（官方 CopyStringAttr/CopyBoolAttr/CopyPoint/
  // CopySize/CopyOptionalBoolAttr 回退同型）。性能：Finder 721 全树逐属性
  // ~3628ms vs 官方批读 ~838ms（批次4 实证，本改造对齐官方批读形态）。
  CFArrayRef axVals = nullptr;
  const bool axBatchOk =
      AXUIElementCopyMultipleAttributeValues(el, AxBatchAttrs(), 0, &axVals) == kAXErrorSuccess &&
      axVals != nullptr && CFArrayGetCount(axVals) == 15;
  std::string s;
  // [S+二进制] 杂散收口 S2 逐属性闸+文本账本（官方 22 处 now 闸逐段前置 +
  // LimitSnapshotText 8 调用点，2026-11-21）：role 段闸 0x34bc0 / subrole 0x34cac /
  // title 主步 0x34e30 / desc 0x350ac / titleUI 链 0x352a0 / help 0x35418 /
  // ident 0x3553c / value 0x3564c / position 0x5780 / size 0x5808 / enabled
  // 0x59b0 / focused 0x5a3c / selected 0x5ac8 / children 0x5b50（既有结构闸）/
  // settable 0x5d40（editable 段同位）。Limit：role/subrole/title/desc/ident/
  // help/titleUI 链文本=0x4000（官方 0x34ca0/0x34d64/0x34f08/0x35164/0x35508/
  // 0x3562c/0x353d8）；AXValue=0x40000（0x35720）。
  const bool segRoleOk = std::chrono::steady_clock::now() < deadline;  // [S] 0x34bc0
  // [S] role/subrole 槽 0/1（官方 0x34be4/0x34ccc 同型）
  std::string roleStr;
  const bool roleOk = segRoleOk &&
                      (axBatchOk ? AxBatchString(axVals, 0, &roleStr)
                                 : CopyStringAttr(el, kAXRoleAttribute, roleStr));
  if (roleOk) LimitSnapshotText(roleStr, 0x4000, textBudget);  // [S] 0x34ca0
  // [T] role=官方 plain string（ToNapi 0x3af08 无 null 分支）——读失败存空串
  d.role = roleOk ? roleStr : std::string();
  std::string subroleStr;
  const bool segSubroleOk = std::chrono::steady_clock::now() < deadline;  // [S] 0x34cac
  const bool subroleOk = segSubroleOk &&
                         (axBatchOk ? AxBatchString(axVals, 1, &subroleStr)
                                    : CopyStringAttr(el, kAXSubroleAttribute, subroleStr));
  if (subroleOk) LimitSnapshotText(subroleStr, 0x4000, textBudget);  // [S] 0x34d64
  if (subroleOk && !subroleStr.empty()) d.subrole = subroleStr;
  // [E] 官方空 title 省略键（Finder els[0..2] AXSplitGroup/AXStaticText/AXGroup 均无
  // title 键；ZCode els[0] AXGroup 有 title="ZCode"）——此前恒 Set 空串与官方不符
  // [E] 树节点 title 链（2026-11-20 全 JSON 对照勘误；readElement 等路径仍走独立
  // 链）：Finder AXCell（title/desc 全缺）titleUI 文本子元素 AXValue="最近使用"=官方
  // title；AXGroup "_NS:51"（返回/前进组）官方 title="返回/前进"——titleUI 先于
  // identifier；title 读成功即 engage（含空串），回退链各步非空才写。
  // [批次25 axread25] [S] default_action 置位三源：①本节点与栈参默认按钮 CFEqual（0x34ab4-
  // 0x34ac8；参数空即假）②role=="AXDefaultButton"（0x34de0-0x34e18）③role=="AXButton"
  // 且 AXIdentifier=="OKButton"（0x34f58-0x3507c）。旧稿恒 false（"置位路径未重建"）。
  bool isDefaultButton = false;
  if (outDefaultButton != nullptr) isDefaultButton = CFEqual(el, outDefaultButton) != false;
  if (roleOk && roleStr == "AXDefaultButton") isDefaultButton = true;
  { std::string cur;
    // [批次25 axread25] [S] 官方 title 解析序（0x34e1c-0x35640）：①AXTitle（槽 2，0x34e74/
    // 0x34ef4）读成功即 engage（含空串）→ ②AXDescription 独立采集（0x350ac-0x351b4）→
    // ③title 空且 description 非空 → title=description（0x351fc-0x35288）→ ④titleUI：
    // 先 AXValue（0x35360）后 AXTitle（0x353ac），非空才写 → ⑤AXHelp（0x354dc）→
    // ⑥AXIdentifier（0x35600），④~⑥ 各带 now 闸+账本闸、非空才写并即时结束。
    // 官方体内无 AXParent 读（"AXParent" cfstring 仅现于 0x33574-0x33c28 父链函数）
    // ——旧稿 ②AXMenu 取父标题、④先 Title 后 Value、⑤Identifier 先于 ⑥Help 三处勘正。
    const auto titleResolved = [&d]() -> bool {
      return d.title.has_value() && !d.title->empty();
    };
    const bool titleReadOk =
        std::chrono::steady_clock::now() < deadline && textBudgetOk() &&  // [S] 0x34e30/0x34e5c
        (axBatchOk ? AxBatchString(axVals, 2, &cur)
                   : CopyStringAttr(el, kAXTitleAttribute, cur));  // ①
    if (titleReadOk) { LimitSnapshotText(cur, 0x4000, textBudget); d.title = cur; }  // [S] 0x34f08
    if (roleOk && roleStr == "AXButton" && std::chrono::steady_clock::now() < deadline) {
      std::string ident;
      if (axBatchOk ? AxBatchString(axVals, 14, &ident)
                    : CopyStringAttr(el, kAXIdentifierAttribute, ident)) {  // [S] 0x34fdc/0x3505c
        if (ident == "OKButton") isDefaultButton = true;  // [S] 0x35068-0x3507c
      }
    }
    // ② description：读成功即 engage（含空串——ZCode 91805 els[0] description="" 带键实证）
    std::string descStr;
    const bool descReadOk =
        std::chrono::steady_clock::now() < deadline && textBudgetOk() &&  // [S] 0x350ac/0x350b8
        (axBatchOk ? AxBatchString(axVals, 3, &descStr)
                   : CopyStringAttr(el, kAXDescriptionAttribute, descStr));  // [S] 0x350d0/0x35150
    if (descReadOk) { LimitSnapshotText(descStr, 0x4000, textBudget); d.description = descStr; }  // [S] 0x35164
    if (!titleResolved() && descReadOk && !descStr.empty()) d.title = descStr;  // ③ [S] 0x351fc-0x35288
    if (!titleResolved() && std::chrono::steady_clock::now() < deadline && textBudgetOk()) {  // ④ [S] 0x352a0-0x352b4
      AXUIElementRef tuEl = nullptr;
      bool tuOwned = false;  // 批读槽所有权归 axVals（官方 AxBatchRead 访问器不加引用）
      if (axBatchOk) {
        AxBatchRead batchRead(axVals);
        tuEl = batchRead.titleUIElement();
      } else {
        DroraDiagSetOp(0xc);  // [S] 0x352d4-0x352e4：copy_attribute:AXTitleUIElement
        AXUIElementRef t = nullptr;
        if (AxCopyAttr(el, kAXTitleUIElementAttribute, (CFTypeRef *)&t) && t != nullptr) {
          if (CFGetTypeID(t) == AXUIElementGetTypeID()) {
            tuEl = t;
            tuOwned = true;
          } else {
            CFRelease(t);
          }
        }
      }
      if (tuEl != nullptr) {
        std::string ts;
        bool got = CopyStringAttr(tuEl, kAXValueAttribute, ts) && !ts.empty();  // [S] 0x35360 先 AXValue
        if (!got) {
          ts.clear();
          got = CopyStringAttr(tuEl, kAXTitleAttribute, ts) && !ts.empty();  // [S] 0x353ac 后 AXTitle
        }
        if (got) { LimitSnapshotText(ts, 0x4000, textBudget); d.title = ts; }  // [S] 0x353cc-0x353e4
        if (tuOwned) CFRelease(tuEl);
      }
    }
    // ⑤ AXHelp → ⑥ AXIdentifier（各带 now 闸+账本闸，非空才写）
    const auto readTextSlot = [&](CFIndex slot, CFStringRef attr, std::string &out) -> bool {
      return std::chrono::steady_clock::now() < deadline && textBudgetOk() &&
             (axBatchOk ? AxBatchString(axVals, slot, &out) : CopyStringAttr(el, attr, out));
    };
    if (!titleResolved()) {  // [S] 0x35418-0x35514
      std::string hs;
      if (readTextSlot(13, kAXHelpAttribute, hs) && !hs.empty()) {
        LimitSnapshotText(hs, 0x4000, textBudget);
        d.title = hs;
      }
    }
    if (!titleResolved()) {  // [S] 0x3553c-0x35638
      std::string is;
      if (readTextSlot(14, kAXIdentifierAttribute, is) && !is.empty()) {
        LimitSnapshotText(is, 0x4000, textBudget);
        d.title = is;
      }
    }
  }
  // [S+二进制] value 槽 4（官方 0x3568c-0x35728：槽 null/CFError →
  // CoerceAxValueToString(null)=false 无键；其余槽值过 Coerce 三形态
  // CFString/CFNumber/CFBoolean，其他类型（kCFNull/AXValue 等）无键——
  // CoerceAxValueToString 0x2e270 反汇编）。杂散收口 S2：value 段闸 0x3564c +
  // Coerce 后 LimitSnapshotText(0x40000)（官方 0x35720——iTerm2 AXTextArea 巨文本
  // 50165B 全文（<0x40000 且账本充足），超限截断+UTF-8 边界回退）。
  const bool segValueOk = std::chrono::steady_clock::now() < deadline;  // [S] 0x3564c
  if (segValueOk && textBudgetOk() && axBatchOk) {  // [批次25 axread25] [S] 0x35674-0x35680 账本门
    CFTypeRef bv = AxBatchSlot(axVals, 4);
    if (bv != nullptr && CFGetTypeID(bv) != CFErrorGetTypeID()) {
      if (CFGetTypeID(bv) == CFStringGetTypeID()) {
        std::string vs = CFStringToStd((CFStringRef)bv);
        LimitSnapshotText(vs, 0x40000, textBudget);  // [S] 0x35720
        d.value = vs;
      } else if (CFGetTypeID(bv) == CFNumberGetTypeID()) {
        double dnum = 0; CFNumberGetValue((CFNumberRef)bv, kCFNumberDoubleType, &dnum);
        // [S/勘误 2026-11-21 不追清单再审①] 对齐官方 CoerceAxValueToString
        // （0x2e2e4-0x2e3ac）与自建同名承载 CoerceAxValueToString 的 %lld/%g 双
        // 形态：旧稿 to_string(long)/to_string(double) 整值同文、非整值
        // "5.500000" 与官方 "%g"→"5.5" 分歧（文本级真分歧，本批修正）；U 集去
        // __ZNSt3__19to_stringEl（官方全二进制仅 Ei@0x2c0b8/Ed@0x2c264/
        // Ej@0x32a60/Ey@0x38664 四用点，无 El/Ex）。
        double t = (double)(long long)dnum;
        char numBuf[64];
        if (dnum == dnum && dnum >= -9223372036854775808.0 && dnum < 9223372036854775808.0 && dnum == t) {
          snprintf(numBuf, sizeof(numBuf), "%lld", (long long)dnum);
        } else {
          snprintf(numBuf, sizeof(numBuf), "%g", dnum);
        }
        std::string vs(numBuf);
        LimitSnapshotText(vs, 0x40000, textBudget);
        d.value = vs;
      } else if (CFGetTypeID(bv) == CFBooleanGetTypeID()) {
        // [E] CFBoolean 串化（Finder AXTabButton AXValue=true → 官方 value:"true"）
        d.value = CFBooleanGetValue((CFBooleanRef)bv) ? "true" : "false";
      }
    }
  } else if (segValueOk && textBudgetOk()) {  // [批次25 axread25] [S] 0x356b8 账本门
    DroraDiagSetOp(0xf);  // [S] AXValue 单读写点（BuildElement 0x3d2a8 同码）
    CFTypeRef v = nullptr;
    if (AxCopyAttr(el, kAXValueAttribute, &v)) {
      if (CFGetTypeID(v) == CFStringGetTypeID()) {
        std::string vs = CFStringToStd((CFStringRef)v);
        LimitSnapshotText(vs, 0x40000, textBudget);
        d.value = vs;
      } else if (CFGetTypeID(v) == CFNumberGetTypeID()) {
        double dnum = 0; CFNumberGetValue((CFNumberRef)v, kCFNumberDoubleType, &dnum);
        // [S/勘误 2026-11-21 不追清单再审①] 对齐官方 CoerceAxValueToString
        // （0x2e2e4-0x2e3ac）与自建同名承载 CoerceAxValueToString 的 %lld/%g 双
        // 形态：旧稿 to_string(long)/to_string(double) 整值同文、非整值
        // "5.500000" 与官方 "%g"→"5.5" 分歧（文本级真分歧，本批修正）；U 集去
        // __ZNSt3__19to_stringEl（官方全二进制仅 Ei@0x2c0b8/Ed@0x2c264/
        // Ej@0x32a60/Ey@0x38664 四用点，无 El/Ex）。
        double t = (double)(long long)dnum;
        char numBuf[64];
        if (dnum == dnum && dnum >= -9223372036854775808.0 && dnum < 9223372036854775808.0 && dnum == t) {
          snprintf(numBuf, sizeof(numBuf), "%lld", (long long)dnum);
        } else {
          snprintf(numBuf, sizeof(numBuf), "%g", dnum);
        }
        std::string vs(numBuf);
        LimitSnapshotText(vs, 0x40000, textBudget);
        d.value = vs;
      } else if (CFGetTypeID(v) == CFBooleanGetTypeID()) {
        // [E] CFBoolean 串化（Finder AXTabButton AXValue=true → 官方 value:"true"）
        d.value = CFBooleanGetValue((CFBooleanRef)v) ? "true" : "false";
      }
    }
    if (v != nullptr) { CFRelease(v); v = nullptr; }
  }
  // [S+二进制] bounds 槽 5/6 独立提取（官方 0x35798-0x357f8/0x35820-0x35880：
  // AXValueGetTypeID 类型门 + AXValueGetType==kAXValueTypeCGPoint(1)/
  // kAXValueTypeCGSize(2) 枚举门 → AXValueGetValue；失败分量保持 {0,0}，
  // position/size 成败互不牵连——官方批读形态；回退路径仍 AxFrameAttr 双读门）
  double b[4];
  const bool segBoundsOk = std::chrono::steady_clock::now() < deadline;  // [S] position/size 段闸 0x5780/0x5808
  if (segBoundsOk && axBatchOk) {
    CGPoint bp{}; CGSize bsz{};
    AxBatchPoint(axVals, 5, &bp);
    AxBatchSize(axVals, 6, &bsz);
    b[0] = bp.x; b[1] = bp.y; b[2] = bsz.width; b[3] = bsz.height;
  } else if (segBoundsOk) {
    AxFrameAttr(el, b);
  } else {
    b[0] = b[1] = b[2] = b[3] = 0;  // 闸跳过保持零界（官方 CopyPoint/CopySize 失败同形）
  }
  // [E] 官方 bounds 经 fcvtzs 向零截断（Finder 侧边栏 623.5→623、iTerm 分隔 794.5→794；
  // 官方窗口段 0x2ee70/0x2f0cc fcvtzs 同款）
  AxBoundsToIntInPlace(b);  // [批次25 axread25] [S] 0x358bc-0x3599c 两形态取整（x/y 钳位、w/h ≤0→0）
  d.bounds = {(int)b[0], (int)b[1], (int)b[2], (int)b[3]};  // [T] array<int,4>@0xb0（截断后同值）
  // [S] enabled/focused 槽 7/8（官方 0x359c8-0x35a38/0x35a50-0x35ac4：CFBoolean
  // 取值，其余默认——enabled 默认 true（AXColumn 读失败落默认分支，与原
  // AxEnabledFlag 特判同果）、focused 默认 false）。杂散收口 S2 段闸 0x59b0/0x5a3c
  //（闸跳过 → 各自默认值）。
  const bool segEnabledOk = std::chrono::steady_clock::now() < deadline;  // [S] 0x59b0
  const bool segFocusedOk = std::chrono::steady_clock::now() < deadline;  // [S] 0x5a3c
  d.enabled = !segEnabledOk ? true : axBatchOk ? AxBatchBool(axVals, 7, true)
                                                : CopyBoolAttr(el, kAXEnabledAttribute, true);  // [批次25 axread25] [S] 0x35a2c
  d.focused = !segFocusedOk ? false : axBatchOk ? AxBatchBool(axVals, 8, false)
                                                : CopyBoolAttr(el, kAXFocusedAttribute, false);  // [批次25 axread25] [S] 0x35ab8
  // [S] selected 槽 9（官方 0x35ae0-0x35b4c CopyOptionalBoolAttr 同构：仅
  // CFBoolean 槽发键，null/CFError/kCFNull/类型不符省略）—— unsupported → 省略键
  // 杂散收口 S2 段闸 0x5ac8（闸跳过 → 省略键）
  const bool segSelectedOk = std::chrono::steady_clock::now() < deadline;  // [S] 0x5ac8
  if (segSelectedOk && axBatchOk) {
    bool sv = false;
    if (AxBatchOptionalBool(axVals, 9, &sv)) d.selected = sv;
  } else if (segSelectedOk) {
    // [b21-f3-C4] 提取件承载（成功读取即发键、CFBoolean 取值、失败省键——旧内联零差）
    OptionalBool sel = CopyOptionalBoolAttr(el, kAXSelectedAttribute);
    if (sel.has) d.selected = sel.value;
  }
  d.default_action = isDefaultButton;  // [批次25 axread25] [S] 三源置位见 title 段首注
  // [批次25 axread25] [S] actions（0x35b50-0x35d68；旧稿恒空向量）：批读路径取槽 10
  // "AXActionNames"——非 AX 属性名，批读槽恒为 CFError/非 CFArray → 实际恒空（[E] 树层
  // actions 恒空的成因）；回退路径 CopyActions(el, 账本) 真收。段前置 now 闸（0x35b50）。
  if (std::chrono::steady_clock::now() < deadline) {
    if (axBatchOk) {
      CFTypeRef actsV = AxBatchSlot(axVals, 10);
      if (actsV != nullptr && CFGetTypeID(actsV) != CFErrorGetTypeID() &&
          CFGetTypeID(actsV) == CFArrayGetTypeID()) {
        CFArrayRef acts = (CFArrayRef)actsV;
        const CFIndex an = CFArrayGetCount(acts);
        for (CFIndex ai = 0; ai < an && ai < 64; ai++) {  // [S] 0x35bbc min(count,64)
          CFTypeRef act = CFArrayGetValueAtIndex(acts, ai);
          if (act == nullptr || CFGetTypeID(act) != CFStringGetTypeID()) continue;  // [S] 0x35c04-0x35c14
          std::string name = CFStringToStd((CFStringRef)act);
          LimitSnapshotText(name, 0x400, nullptr);  // [S] 0x35c30（visited 恒空）
          d.actions.push_back(std::move(name));
        }
      }
    } else {
      d.actions = CopyActions(el, textBudget);  // [S] 0x35c60（visited=账本指针）
    }
  }
  const bool segSettableOk = std::chrono::steady_clock::now() < deadline;  // [S] 0x5d40
  if (segSettableOk) DroraDiagSetOp(0x1d);  // [S] is_attribute_settable:AXValue
  d.editable = !segSettableOk ? false : AxEditableValue(el);
  {  // [批次25 axread25] [S] 0x34a8c-0x34aac：GetPid(el) 成功且值>0 取该值，否则回落第 2 参 pid
    int32_t elPid = 0;
    d.owner_pid = (AXUIElementGetPid(el, &elPid) == kAXErrorSuccess && elPid > 0) ? elPid : pidCtx;
  }
  // actions 树层恒空（[E]）——d.actions 保持空向量（真 actions 走 readElement）
  // children（官方 CollectElementSnapshot 0x35ff4-0x36230 反汇编 + Finder AXOutline
  // children_total=435/收 64 实测，2026-11-20）：
  //  ① depth>29 → 不收集（无 children 键）；
  //  ② n=count(AXChildren)；n>=65 → 读 AXVisibleChildren（官方 0x36050 cmp #0x41），
  //    为数组且 count>=1 且 count<n → 换窗：收集全量 visible，offset=visible[0] 在原
  //    children 中的下标（官方 0x360d4-0x360f0 CFEqual 线性查找，未命中记 0）；
  //  ③ 未换窗：n>500 → 收 0 个（官方 0x3612c cmp #0x1f4 分支 csel→xzr）；否则收 min(n,64)；
  //  ④ 截断时（收数<n）附 children_total=n / children_offset=offset（官方键序在
  //    children 之后；Finder 全树 869 节点仅 1 个截断节点带此二键）。
  // [S] children 来源：批读槽 0xb（官方 AxBatchRead::children 0x395c0，调用点
  //  0x35db8）；回退单读 AxCopyAttr(AXChildren)（官方 0x36008 同型）。AXVisibleChildren
  //  恒独立单读（官方 0x3607c，不在批读 15 属性内）
  uint32_t kc = 0;  // 已收集 children 计数（与 d.children.size() 同步）
  bool truncated = false;  // 截断元数据（仅截断节点出现 children_total/offset）
  int32_t kidsTotal = 0, kidsOffset = 0;
  CFTypeRef v = nullptr;  // 回退路径 children 原值（尾部释放；批读槽归 axVals 所有）
  CFArrayRef list = nullptr;
  if (depth <= 29 && std::chrono::steady_clock::now() < deadline) {
    if (axBatchOk) {
      list = AxBatchRead(axVals).children();
    } else if (AxCopyAttr(el, kAXChildrenAttribute, &v) &&
               CFGetTypeID(v) == CFArrayGetTypeID()) {
      list = (CFArrayRef)v;
    }
  }
  if (list != nullptr) {
    CFIndex n = CFArrayGetCount(list);
    CFArrayRef visList = nullptr;
    CFIndex take = 0, offset = 0;
    bool swapped = false;
    if (n >= 65) {
      CFTypeRef vis = nullptr;
      if (AxCopyAttr(el, kAXVisibleChildrenAttribute, &vis) && vis != nullptr &&
          CFGetTypeID(vis) == CFArrayGetTypeID() &&
          CFArrayGetCount((CFArrayRef)vis) >= 1 && CFArrayGetCount((CFArrayRef)vis) < n) {
        const void *v0 = CFArrayGetValueAtIndex((CFArrayRef)vis, 0);
        for (CFIndex j = 0; j < n; j++) {
          if (CFEqual(v0, CFArrayGetValueAtIndex(list, j))) { offset = j; break; }
        }
        visList = (CFArrayRef)vis;
        swapped = true;
      }
      if (visList == nullptr && vis != nullptr) CFRelease(vis);
    }
    if (swapped) take = CFArrayGetCount(visList);
    else if (n > 500) take = 0;
    else take = (n < 64) ? n : 64;
    CFArrayRef finalList = swapped ? visList : list;
    for (CFIndex j = 0; j < take; j++) {
      if (std::chrono::steady_clock::now() >= deadline) break;  // [S] 循环闸（快照级 0x2f434 同款）
      AxElementSnapshotData childData = CollectElementSnapshot(
          (AXUIElementRef)CFArrayGetValueAtIndex(finalList, j), pidCtx, budget, depth + 1,  // [批次25 axread25] [S] 0x361dc pid 透传
          deadline, 0, nodesVisited, outDefaultButton, outTitleUi);
      if (childData.ref.empty()) break;  // 采集门失败（等价旧 bool false：门失败恒无 ref）
      kc++;
      d.children.push_back(std::move(childData));
    }
    if (visList != nullptr) CFRelease((CFTypeRef)visList);
    if (take < n) {  // 截断元数据（仅截断节点出现）
      truncated = true;
      kidsTotal = (int32_t)n;
      kidsOffset = (int32_t)(swapped ? offset : 0);
    }
  }
  if (v != nullptr) CFRelease(v);  // 批读槽不在此释放（归 axVals）
  // children 键非空才发（官方 0x3b584 b.eq 0x3b714 空向量跳键；数据面=d.children）
  // [E] 截断元数据键序在 children 之后（官方 Finder AXOutline 键序实测）
  if (truncated) {
    d.children_total = kidsTotal;
    d.children_offset = kidsOffset;
  }
  if (axVals != nullptr) CFRelease(axVals);  // [S] 批读数组节点级释放（官方 0x34c58/出口同型）
  return d;
}

// [S] AXUIElementGetWindow 的私有符号形态（官方 symbols 同名；AppKit/Safari 广泛使用的
// 内部出口）：AXUIElementRef → CGWindowID。mainFlag 等窗口同一性判定走窗口 id 数值
// 对比（CFEqual 对半失效引用直接解引用崩，core dump 实证 2026-11-20）。
extern "C" AXError _AXUIElementGetWindow(AXUIElementRef element, uint32_t *windowID);
// —— capture epoch 模型（2026-11-20 residual-sweep 批次按官方 0.6.5 反汇编+探针重写）——
// 官方结构 [S]（ax_native.node 符号表：MarkCaptureEpochDelivered(int, unsigned long long)、
// DiscardCaptureEpoch(int, unsigned long long)、CaptureEpochGuard::Commit()；反汇编
// 0x30f08 / 0x33244 / 0x3a6ec）：
//   一把 mutex；unordered_map<int32_t, vector<uint64_t>>（每 pid 已发 epoch 窗口）；
//   vector<pair<int32_t,uint64_t>>（已确认 delivered FIFO）；每 pid 独立计数器。
// 行为语义 [E]（epoch-semantics/2 双 addon 探针，2026-11-20 官方侧逐条实测）：
//   ack(pid, epoch)：epoch 在该 pid 已发窗口内 → true（幂等，重复 ack 恒 true，
//   S1 三连 ack 全 true；跨代旧 epoch 仍 true，S2/S3——v2 残差格
//   ack_first_after_second 官方=true 旧自建=false 即此）；窗口外（未发放/已裁剪）→
//   false（S6：未来值/0/-1 均 false）。
//   release(pid, epoch)：从已发窗口一次性移除；命中 true，移除后同 epoch ack 必
//   false（S4）；对旧世代 epoch 同样可 release（release(i1) 旧代 → true）。
//   Commit：发放 push 后窗口超 4 条裁为末 4 条（[S] 0x3350 cmp #0x21：字节数≥33 即
//   5 条触发；[E] T1：连发 6 个后 ack 前两代 → false）。
//   delivered FIFO 超 32 条（[S] 0x311f8 cmp #0x201 字节：33 条×16B≥513 触发）弹出
//   最旧确认并同步移出已发窗口——该路径被 4 条已发窗口先行 gating，NAPI 面不可单独
//   观测（T3 34 连发实测前 30 个 ack false 均因窗口），按反汇编照抄保形态。
//   per-pid 计数从 1 起（[E] S5：pid A 序列 10,11,12 与 pid B 序列 1,2 并行不串号；
//   T2：release 清空窗口后下一 epoch 续号 7 而非回 1——计数器独立于窗口表）。
//   死 pid capture 不消耗序号（[E]：dead-pid null 后首个 live epoch 仍为 1）。
// 修复原因：旧「单租约覆盖」模型 ack 幂等/旧代/重复确认全误报 false，且计数器全局
// 而非 per-pid（v2 残差格 ack_first_after_second 官方=true 旧自建=false 即其一面）。
static std::mutex g_epochMu;
static std::unordered_map<int32_t, std::vector<uint64_t>> g_epochIssuedByPid;
static std::unordered_map<int32_t, uint64_t> g_epochNextByPid;
static std::vector<std::pair<int32_t, uint64_t>> g_epochDelivered;
// capture 成功路径发放 epoch：per-pid 计数 +push 已发窗口 + 末 4 裁剪（=官方 Commit）。
// [b21-f3-C2] 官方 __ZN12_GLOBAL__N_117CaptureEpochGuard6CommitEv@0x33244 形态提取：
// 发放体上移入 CaptureEpochGuard::Commit()（[S] 0x33260-0x33268 读 guard +0x0 pid/
// +0x8 epoch 两字段后入发放链——本仓 epoch 字段=发放回写位，构造期 0 占位）。
// EpochIssueForPid 免除名中间层退役（唯一消费点 0x3649 改走 guard.Commit()）。
struct CaptureEpochGuard {
  int32_t pid;
  uint64_t epoch;  // [S] 官方 +0x8（本仓=Commit 返回值回写位，体内不读）
  uint64_t Commit();
};
uint64_t CaptureEpochGuard::Commit() {
  std::lock_guard<std::mutex> lk(g_epochMu);
  uint64_t e = ++g_epochNextByPid[pid];  // 默认 0 → 前置自增首个为 1（[E] 官方首调=1）
  std::vector<uint64_t> &w = g_epochIssuedByPid[pid];
  w.push_back(e);
  if (w.size() * sizeof(uint64_t) >= 0x21) w.erase(w.begin(), w.end() - 4);  // [S] 0x3350
  return e;
}
// ack：确认幂等入 FIFO（=官方 MarkCaptureEpochDelivered 0x30f08）。
static bool MarkCaptureEpochDelivered(int32_t pid, uint64_t epoch) {
  std::lock_guard<std::mutex> lk(g_epochMu);
  auto it = g_epochIssuedByPid.find(pid);
  if (it == g_epochIssuedByPid.end()) return false;
  std::vector<uint64_t> &w = it->second;
  if (std::find(w.begin(), w.end(), epoch) == w.end()) return false;
  bool found = false;
  for (const auto &p : g_epochDelivered)
    if (p.first == pid && p.second == epoch) { found = true; break; }
  if (!found) g_epochDelivered.push_back({pid, epoch});
  while (g_epochDelivered.size() * 16 >= 0x201) {  // [S] 0x311f8：>32 条弹出最旧确认
    std::pair<int32_t, uint64_t> front = g_epochDelivered.front();
    g_epochDelivered.erase(g_epochDelivered.begin());
    auto it2 = g_epochIssuedByPid.find(front.first);
    if (it2 != g_epochIssuedByPid.end()) {
      auto &w2 = it2->second;
      auto pos = std::find(w2.begin(), w2.end(), front.second);
      if (pos != w2.end()) w2.erase(pos);
      if (w2.empty()) g_epochIssuedByPid.erase(it2);
    }
  }
  return true;
}
// release：已发窗口一次性移除 + delivered FIFO 同步摘除（=官方 DiscardCaptureEpoch
// 0x3a6ec：先清 Entry 元素缓存、再 epoch 表移除、末段 0x3a9ac 扫 delivered 摘同对）。
static bool DiscardCaptureEpoch(int32_t pid, uint64_t epoch) {
  std::lock_guard<std::mutex> lk(g_epochMu);
  bool removed = false;
  auto it = g_epochIssuedByPid.find(pid);
  if (it != g_epochIssuedByPid.end()) {
    auto &w = it->second;
    auto pos = std::find(w.begin(), w.end(), epoch);
    if (pos != w.end()) {
      w.erase(pos);
      removed = true;
    }
    if (w.empty()) g_epochIssuedByPid.erase(it);  // [S] 0x3a970 __hash_table::remove
  }
  for (auto dit = g_epochDelivered.begin(); dit != g_epochDelivered.end(); ++dit)
    if (dit->first == pid && dit->second == epoch) { g_epochDelivered.erase(dit); break; }
  return removed;
}
// [S+二进制] WarmAccessibilityTree 复刻（0x2bf88 反汇编，2026-11-20）：入口
// deadline 闸（0x2bfb8）→ AXManualAccessibility=true（0x2c004，cfstring 0xb5698）
// → 闸（0x2c008）→ AXEnhancedUserInterface=true（0x2c02c，cfstring 0xb56b8）→
// 构 launch-key=bundleIdentifier+":"+to_string(launchDate.timeIntervalSince1970)
//（无 app 时 "missing:"+to_string(pid)，0x2c0b0；to_string(double) 6 位小数）→
// 全局 mutex（0xbbb80）下查 unordered_map<int,string>（0xbc0c0，键=pid）：无记录
// 或串变化 → true 并覆写；同串（同一次启动已 warm）→ false（0x2c41c cset ne）。
// true=「本次 app 启动的首拍」——调用方以此决定是否 WaitForChildrenStableUntil。
static std::mutex g_warmMutex;
static std::unordered_map<int32_t, std::string> g_warmLaunchKeyByPid;
static bool WarmAccessibilityTree(AXUIElementRef axapp, int32_t pid,
                                  std::chrono::steady_clock::time_point deadline) {
  if (std::chrono::steady_clock::now() >= deadline) return false;
  DroraDiagSetOp(6);  // [S] 杂散收口：set_attribute:AXManualAccessibility（官方 0x2bfc8）
  AXUIElementSetAttributeValue(axapp, CFSTR("AXManualAccessibility"), kCFBooleanTrue);
  if (std::chrono::steady_clock::now() >= deadline) return false;
  DroraDiagSetOp(7);  // [S] set_attribute:AXEnhancedUserInterface（官方 0x2c01c 前置写点）
  AXUIElementSetAttributeValue(axapp, CFSTR("AXEnhancedUserInterface"), kCFBooleanTrue);
  std::string key;
  NSRunningApplication *ra = [NSRunningApplication runningApplicationWithProcessIdentifier:pid];
  if (ra == nil) {
    key = "missing:" + std::to_string(pid);
  } else {
    NSString *bid = [ra bundleIdentifier];
    NSDate *ld = [ra launchDate];
    key = std::string(bid != nil ? bid.UTF8String : "") + ":" +
          std::to_string(ld != nil ? [ld timeIntervalSince1970] : 0.0);
  }
  std::lock_guard<std::mutex> lk(g_warmMutex);
  auto it = g_warmLaunchKeyByPid.find(pid);
  const bool changed = it == g_warmLaunchKeyByPid.end() || it->second != key;
  g_warmLaunchKeyByPid[pid] = key;
  return changed;
}

// [S+二进制] WaitForChildrenStableUntil 复刻（0x2d320 反汇编）：60ms
//（0x3938700ns，w24=0x393<<16|0x8700 = 60,000,000）轮询选中窗 AXChildren 计数
//（错误/非数组记 0，0x2d3e8/0x2d3f4）；连续第二次同非零计数（rounds>0，
// 0x2d414 b.gt 0x2d450）即稳定返回；每轮睡前再查 now()>=deadline（0x2d424）。
// 病理 app（BetterDisplay 1236：children 读 6s 默认超时恒败）两轮即燃尽 12s
// deadline → 后续 children/menubar/bounds 段全被闸跳过 → els=0 →
// ax-window-empty-tree（官方同 pid 12032ms/els=0 实测同形态）。
static void WaitForChildrenStableUntil(AXUIElementRef win,
                                       std::chrono::steady_clock::time_point deadline) {
  int64_t prev = -1;
  int32_t rounds = 0;
  while (std::chrono::steady_clock::now() < deadline) {  // [S] 0x2d348 入口闸
    int64_t count = 0;
    CFTypeRef arr = nullptr;
    if (AXUIElementCopyAttributeValue(win, CFSTR("AXChildren"), &arr) == kAXErrorSuccess &&
        arr != nullptr) {
      if (CFGetTypeID(arr) == CFArrayGetTypeID()) count = (int64_t)CFArrayGetCount((CFArrayRef)arr);
      CFRelease(arr);
    }
    if (count >= 1 && count == prev) {
      if (rounds > 0) return;  // [S] 稳定出口（连续第二次同计数）
      rounds = rounds + 1;
    }
    if (std::chrono::steady_clock::now() >= deadline) return;  // [S] 睡前闸
    std::this_thread::sleep_for(std::chrono::nanoseconds(0x3938700));  // [S] 60ms
    prev = count;
  }
}

// [S+二进制] LogEmptyCaptureDiagnostics 复刻（0x32910 反汇编 + 格式串 0xb5978
// 逐字，2026-11-20 采集细节收口域）：
//  - 现场探测 AXFocusedWindow / AXMainWindow（0x32954/0x3296c 两连
//    ProbeAxWindowAttribute：error=读取错误码；has_element=读取成功且值非空；
//    window_id=_AXUIElementGetWindow 成功值、失败记 0）；
//  - AXWindows 探测（0x32984）：error；数组则 count=元素数、逐 AXUIElement 项
//    _AXUIElementGetWindow 成功且 id!=0 才计入，"," 连接（0x32a4c
//    push_back(0x2c)）；读取失败/非数组 count=-1（0x329a0 默认 x21=-1）；
//  - ax_window_ids 全空输出字面 "<none>"（0xaa407），非空两侧无尖括号（格式串
//    ax_window_ids=%s 逐字——旧实现 <..> 包裹为勘误项）；
//  - cg_window_id/cg_onscreen 由调用方传 CG 候选（无候选传 0/false，官方
//    cand==null 走 0x32abc w22=0/w24=0 缺省）；
//  - children_error/children_count 由触发方传值：cg-only 路径官方硬编码
//    -25212/-1（0x2f234 mov w6,#-0x627c / mov x7,#-1），空树路径传实测；
//  - NSLog 侧官方 0xb5998 "[Computer Use][capture-app-empty] %@"；此处 fprintf
//    stderr 等价输出（批次3 先例）。out 非空时写回（官方 snapshot+0xf0 →
//    root 尾键 empty_capture_diagnostics）。
// [b21-f3-C3] 官方 __ZN12_GLOBAL__N_122ProbeAxWindowAttributeEPK13__AXUIElementPK10__CFString
// @0x37de4（136B）宿主 λ 提取件：LogEmptyCaptureDiagnostics 内 probeWindow λ 体
// 上移为匿名 ns 具名函数（[S] 官方 0x37df4-0x37e08 AXUIElementCopyAttributeValue+
// 出参 null 预置、0x37e1c-0x37e2c CFGetTypeID==AXUIElementGetTypeID 类型门、
// 0x37e40-0x37e44 _AXUIElementGetWindow 成功取 wid、0x37e50 CFRelease；
// 0x37e54-0x37e5c 返回 x0={err|isAX<<32}+w1=wid——本仓 ProbeAxWindow 结构体
// 承载同三值 {err, has, wid}；PK 形参=AXUIElementRef typedef 自带 const）。
struct ProbeAxWindow {
  int32_t err;
  bool has;
  int32_t wid;
};
__attribute__((used))  // [b21-f3-C3] 防 -Os 内联消除（probeWindow 薄壳单点委托）
static ProbeAxWindow ProbeAxWindowAttribute(AXUIElementRef el, CFStringRef attr) {
  ProbeAxWindow r{(int32_t)kAXErrorFailure, false, 0};
  AXUIElementRef w = nullptr;
  AXError e = AXUIElementCopyAttributeValue(el, attr, (CFTypeRef *)&w);
  r.err = (int32_t)e;
  if (e == kAXErrorSuccess && w != nullptr && CFGetTypeID(w) == AXUIElementGetTypeID()) {
    r.has = true;
    uint32_t id2 = 0;
    if (_AXUIElementGetWindow(w, &id2) == kAXErrorSuccess) r.wid = (int32_t)id2;
  }
  if (w != nullptr) CFRelease(w);
  return r;
}
// [T] LogEmptyCaptureDiagnostics@0x32910（832B）官方签名（el, int, uint,
// CGWindowCandidate const*, char const*, uint, AXError, long, string*）——
// 参4 候选指针（nullptr=无 CG 候选；id/onscreen 出自候选字段），参7 AXError
//（children_error=-25212=kAXErrorCannotComplete 同码位）。
static void LogEmptyCaptureDiagnostics(AXUIElementRef axapp, int pid, uint32_t requestedWindowId,
                                       const CGWindowCandidate *cg, const char *reason,
                                       uint32_t selectedWindowId, AXError childrenError,
                                       long childrenCount, std::string *out) {
  const uint32_t cgWindowId = cg != nullptr ? cg->id : 0;
  const bool cgOnscreen = cg != nullptr ? cg->onscreen : false;
  const int32_t childrenErr = (int32_t)childrenError;
  if (axapp == nullptr || reason == nullptr) return;
  // [b21-f3-C3] λ 改薄壳（出参三指针旧调用面保持；体=提取件委托）
  auto probeWindow = [](AXUIElementRef app, CFStringRef attr,
                        int32_t *err, bool *has, int32_t *wid) {
    ProbeAxWindow r = ProbeAxWindowAttribute(app, attr);
    *err = r.err; *has = r.has; *wid = r.wid;
  };
  int32_t ferr = 0, fwid = 0, merr = 0, mwid = 0;
  bool fhas = false, mhas = false;
  probeWindow(axapp, kAXFocusedWindowAttribute, &ferr, &fhas, &fwid);
  probeWindow(axapp, kAXMainWindowAttribute, &merr, &mhas, &mwid);
  int32_t werr = 0;
  int64_t wcount = -1;
  std::string ids;
  CFTypeRef winsArr = nullptr;
  AXError we = AXUIElementCopyAttributeValue(axapp, CFSTR("AXWindows"), &winsArr);
  werr = (int32_t)we;
  if (we == kAXErrorSuccess && winsArr != nullptr && CFGetTypeID(winsArr) == CFArrayGetTypeID()) {
    CFIndex wn = CFArrayGetCount((CFArrayRef)winsArr);
    wcount = (int64_t)wn;
    for (CFIndex i = 0; i < wn; i++) {
      const void *k = CFArrayGetValueAtIndex((CFArrayRef)winsArr, i);
      if (k == nullptr || CFGetTypeID(k) != AXUIElementGetTypeID()) continue;
      uint32_t wid2 = 0;
      if (_AXUIElementGetWindow((AXUIElementRef)k, &wid2) == kAXErrorSuccess && wid2 != 0) {
        if (!ids.empty()) ids += ",";
        ids += std::to_string(wid2);
      }
    }
  }
  if (winsArr != nullptr) CFRelease(winsArr);
  // [S/① 2026-11-21 不追清单再审] 官方本函数经 [NSString stringWithFormat:]
  // （0x32b4c）组串（wid 串另走 to_stringEj@0x32a60 push_back 逗号拼接）；计数
  // 字段换 snprintf "%lld" 文本全同承载（含负值 wcount=-1/childrenCount=-25212
  // 族），U 集去 __ZNSt3__19to_stringEx。
  // [批次 c4-assets-batch12] [S] 官方 [NSString stringWithFormat:]（0x32b4c）+
  // 格式串 cfstring 0xb5978（cstring 0xaa2e7 逐字）组串；NSLog 面 0xb5998
  // "[Computer Use][capture-app-empty] %@"（0xaa40e 逐字）——官方机制承载
  //（文本与旧 fprintf 拼接全同：%ld 计数含负值、%s 原样、<none> 回落）。
  NSString *msg = [NSString stringWithFormat:
      @"%s pid=%d requested_window_id=%u cg_window_id=%u cg_onscreen=%d "
      @"selected_window_id=%u focused_error=%d focused_has_element=%d "
      @"focused_window_id=%u main_error=%d main_has_element=%d main_window_id=%u "
      @"windows_error=%d windows_count=%ld ax_window_ids=%s children_error=%d "
      @"children_count=%ld",
      reason, pid, (unsigned)requestedWindowId, (unsigned)cgWindowId,
      cgOnscreen ? 1 : 0, (unsigned)selectedWindowId, ferr, fhas ? 1 : 0,
      (unsigned)fwid, merr, mhas ? 1 : 0, (unsigned)mwid, werr, (long)wcount,
      ids.empty() ? "<none>" : ids.c_str(), childrenErr, (long)childrenCount];
  NSLog(@"[Computer Use][capture-app-empty] %@", msg);
  if (out != nullptr) *out = msg.UTF8String != nullptr ? std::string(msg.UTF8String) : std::string();
}


#include <unistd.h>   // 5i：getpid（IsCuaHelperGhostOverlay 自身 pid 比较 / CopyInteractiveWindowsAtPoint ghost 窗特例）
#include <cstdint>   // 5i：INT64_MAX（ghost overlay 判定缓存最旧槽扫描）
// —— 5i 窗口分类与对话框面（批次5，2026-11-20 官方 0.6.5 ax_native.node 反汇编取证）——
// 官方符号（nm -p 本地符号）：IsPipSurfaceContainer 0x37c58 / CopyWindowById 0x37938 /
// CopyRequestedSurfaceById 0x31c58（入队 λ 0x37ad8）/ CopyPipPresentationWindowId
// 0x33454 / CollectRelatedSurfaceSnapshots 0x337b0 / AxSurfaceSnapshotData（vector
// 拷贝/析构 0x34834/0x348ec/0x385a4）/ CopyInteractiveWindowsAtPoint 0x77780 /
// IsCuaHelperGhostOverlay 0x8fd78 / ghost_cursor_window_id 0x605c4。
// 诊断通道说明：官方上述函数经 thread_local g_active_capture_diagnostic（TLV 描述符
// 0xbbe38）写 AxCaptureDiagnosticState+0x19 的 last_ax_operation 操作码（本域函数
// 实测码位：IsPipSurfaceContainer=8 / CopyWindowById 窗遍历=0x1e=30 / CopyWindowById
// AXWindows 读=0x18=24 / CopyRequestedSurfaceById 0x16/0x17/0x18/0x1e/0x15 /
// CopyPoint=0x10=16 / CopyPipPresentationWindowId=0x1e/0x19=25）。该状态仅由
// captureAppDiagnostic（授权面，0xc350 键 last_ax_operation）暴露；本重建该导出
// 恒 null（capture 细节域 [E] 实测），写码不可观测——故复刻逻辑不建状态机，
// 码位全文记录于 batches/dialog-surfaces.md 供后续诊断域取用。
struct AxSurfaceSnapshotData {
  uint32_t actual_window_id;        // +0x00（0x33eec stp w9 首槽）
  uint32_t presentation_window_id;  // +0x04（0x33eec w11=[sp+0x1c] 锚定窗 id）
  std::string surface_kind;         // +0x08（SSO 字面 "window"/"open_panel"/... 0x33e98）
  std::string relation;             // +0x20（"presentation_root"/"ax_descendant" 0x33ec0/0x3413c）
  uint32_t owner_pid;               // +0x38（0x33ed8 [sp+0x88]）
  int32_t bounds[4];                // +0x3c x/y/w/h（fcvtzs 饱和，0x3411c-0x34124）
};

// ============================================================================
// [kuaizhao-batch14] AxAppSnapshotData/AxCaptureSnapshotData——主链三段切分
// （Collect→Data→ToNapi）值类型第二段。
// [T] AxAppSnapshotData：sizeof=0x50（move@0x33018/D1@0x331c0）——0x00 int32
// （32bit 整拷 0x33028-0x3302c）+0x08/0x28 两段 optional<string>（SSO 位
// 0x1f/0x3f、engage 0x20/0x40）+0x48 bool（active，CaptureSnapshotToNapi
// 0x2fd14 直读）。字段名=批次10 [S] 注（0x2cbc/0x2e0c 填充点+app 块键序）。
// ============================================================================
struct AxAppSnapshotData {
  int pid = -1;                              // 0x00
  std::optional<std::string> bundleIdentifier;  // 0x08（engage 0x20）
  std::optional<std::string> localizedName;     // 0x28（engage 0x40）
  bool active = false;                       // 0x48
};
static_assert(sizeof(AxAppSnapshotData) == 0x50, "official sizeof via move@0x33018/dtor@0x331c0");
static_assert(offsetof(AxAppSnapshotData, bundleIdentifier) == 0x08, "official 0x08 (SSO 0x1f/engage 0x20)");
static_assert(offsetof(AxAppSnapshotData, localizedName) == 0x28, "official 0x28 (SSO 0x3f/engage 0x40)");
static_assert(offsetof(AxAppSnapshotData, active) == 0x48, "official 0x48 (CaptureSnapshotToNapi 0x2fd14)");

// [T] AxAppSnapshotData::operator=(AxAppSnapshotData&&)@0x33018（424B）——
// 真实使用=collect 侧 d.app=CollectAppSnapshot(...) 右值赋值；单 TU -O3 弱副本
// 内联丢弃，按 muban-batch13 ④ 取地址 odr-use 机制强制外联发射。
__attribute__((used)) static auto g_axAppSnapshotDataMoveAssign =
    static_cast<AxAppSnapshotData &(AxAppSnapshotData::*)(AxAppSnapshotData &&) noexcept>(
        &AxAppSnapshotData::operator=);

// [T] CollectAppSnapshot@0x32c50（int, size_t*）→AxAppSnapshotData：objc 三取
//（0x32cac-0x32d28 retainAutoreleasedReturnValue 链）。
__attribute__((noinline)) static AxAppSnapshotData CollectAppSnapshot(int pid,
                                                                     size_t *nodesVisited) {
  (void)nodesVisited;  // 形态位（官方计数语义无二进制细证）
  AxAppSnapshotData d;
  d.pid = pid;
  NSRunningApplication *app = [NSRunningApplication runningApplicationWithProcessIdentifier:pid];
  if (app != nil) {
    if (app.bundleIdentifier != nil) d.bundleIdentifier = app.bundleIdentifier.UTF8String;
    if (app.localizedName != nil) d.localizedName = app.localizedName.UTF8String;
  }
  return d;
}

// [T] FillAppInfo@0x295d0（Env, Object, int）：pid（vf_numberIi 0x29604/键
// 0x29610）→bundle_id/name（函数内自取 NSRunningApplication——0x29674-0x296ac
// 三 retainAutoreleasedReturnValue 链；nil → napi_get_null 0x296d0/0x29724，
// 非 nil → String::New(char const*) 0x296bc）。与 CollectAppSnapshot 分立双取
// =官方同构（采集面/序列化面各自 objc 取值）。
__attribute__((noinline)) static void FillAppInfo(Napi::Env env, Napi::Object obj, int pid) {
  obj.Set("pid", (double)(pid));
  NSRunningApplication *app = [NSRunningApplication runningApplicationWithProcessIdentifier:pid];
  if (app == nil) {
    obj.Set("bundle_id", env.Null());
    obj.Set("name", env.Null());
    return;
  }
  obj.Set("bundle_id", app.bundleIdentifier != nil
                           ? (Napi::Value)Napi::String::New(env, app.bundleIdentifier.UTF8String)
                           : (Napi::Value)env.Null());
  obj.Set("name", app.localizedName != nil
                      ? (Napi::Value)Napi::String::New(env, app.localizedName.UTF8String)
                      : (Napi::Value)env.Null());
}

// AxCaptureSnapshotData：官方容器（CaptureSnapshotToNapi@0x2f9e8 消费）——布局
// 无反汇编细证（[I]），字段集=我方 capture 链产出面；窗口 bounds 保 double
//（cg-only 回落路径无 fcvtzs 截断，元素 bounds 才是官方 array<int,4>）。
struct AxCaptureSnapshotData {
  bool nullSnapshot = true;  // 超时/级联3无候选/bundle 门失败 → null 快照（0x2ea20 等）
  AxAppSnapshotData app;
  bool windowTitleOk = false;  // title 键非空门（nameOk && !empty）
  std::string windowTitle;
  double windowBounds[4] = {0, 0, 0, 0};
  bool hasWindowId = false;
  int32_t windowId = 0;
  int32_t presentationWid = 0;
  bool mainFlag = false;
  bool focusedFlag = false;
  bool windowIdFallback = false;
  std::string emptyReason;
  std::vector<AxElementSnapshotData> elements;
  std::vector<AxSurfaceSnapshotData> surfaces;
  uint64_t captureEpoch = 0;
  std::string emptyDiag;
};

// [T] CaptureSnapshotToNapi@0x2f9e8（Env, AxCaptureSnapshotData const&）：键序
// app→window{title,bounds,window_id,presentation_window_id,main,focused,
// window_id_fallback?,empty_capture_reason?}→elements→surfaces→capture_epoch→
// empty_capture_diagnostics?（0x30afc 逐字；本重建键序=批次10 [E] 定谳序）。
__attribute__((noinline)) static Napi::Value CaptureSnapshotToNapi(
    Napi::Env env, const AxCaptureSnapshotData &d) {
  if (d.nullSnapshot) return env.Null();
  Napi::Object r = Napi::Object::New(env);
  Napi::Object appObj = Napi::Object::New(env);
  FillAppInfo(env, appObj, d.app.pid);
  appObj.Set("active", Napi::Boolean::New(env, d.app.active));
  r.Set("app", appObj);
  Napi::Object wobj = Napi::Object::New(env);
  wobj.Set("title", d.windowTitleOk ? (Napi::Value)Napi::String::New(env, d.windowTitle)
                                    : (Napi::Value)env.Null());
  wobj.Set("bounds", BoundsArray(env, d.windowBounds));
  if (d.hasWindowId) {
    wobj.Set("window_id", (double)(d.windowId));
    wobj.Set("presentation_window_id", (double)(d.presentationWid));
  } else {
    wobj.Set("window_id", env.Null());
    wobj.Set("presentation_window_id", env.Null());
  }
  wobj.Set("main", Napi::Boolean::New(env, d.mainFlag));
  wobj.Set("focused", Napi::Boolean::New(env, d.focusedFlag));
  if (d.windowIdFallback) wobj.Set("window_id_fallback", Napi::Boolean::New(env, true));
  if (!d.emptyReason.empty())
    wobj.Set("empty_capture_reason", Napi::String::New(env, d.emptyReason));
  r.Set("window", wobj);
  Napi::Array els = Napi::Array::New(env, (uint32_t)d.elements.size());
  for (size_t i = 0; i < d.elements.size(); i++)
    els[(uint32_t)i] = ElementSnapshotToNapi(env, d.elements[i]);
  r.Set("elements", els);
  {
    Napi::Array surfacesArr = Napi::Array::New(env, (uint32_t)d.surfaces.size());
    for (size_t si = 0; si < d.surfaces.size(); si++) {
      const AxSurfaceSnapshotData &sd = d.surfaces[si];
      Napi::Object so = Napi::Object::New(env);
      so.Set("actual_window_id", (double)((double)sd.actual_window_id));
      so.Set("presentation_window_id", (double)((double)sd.presentation_window_id));
      so.Set("surface_kind", Napi::String::New(env, sd.surface_kind));
      so.Set("relation", Napi::String::New(env, sd.relation));
      so.Set("owner_pid", (double)((double)sd.owner_pid));
      const double sb[4] = {(double)sd.bounds[0], (double)sd.bounds[1], (double)sd.bounds[2],
                            (double)sd.bounds[3]};
      so.Set("bounds", BoundsArray(env, sb));
      surfacesArr[(uint32_t)si] = so;
    }
    r.Set("surfaces", surfacesArr);
  }
  r.Set("capture_epoch", (double)((double)d.captureEpoch));
  if (!d.emptyDiag.empty())
    r.Set("empty_capture_diagnostics", Napi::String::New(env, d.emptyDiag));
  return r;
}
// [S+二进制] IsPipSurfaceContainer（0x37c58 全函数）：AXRole 属性读（cfstring
// 0xb55f8 逐字 "AXRole"）为 CFString 时对 4 角色 CFEqual 链——AXWindow(0xb58d8)/
// AXSheet(0xb58f8)/AXDialog(0xb5918)/AXPopover(0xb5938)，任一命中即容器。
static bool IsPipSurfaceContainer(AXUIElementRef el) {
  DroraDiagSetOp(8);  // [S] 杂散收口：AXRole 读点（官方 0x37c74 TLV 写点）
  if (el == nullptr) return false;
  CFTypeRef roleVal = nullptr;
  if (AXUIElementCopyAttributeValue(el, CFSTR("AXRole"), &roleVal) != kAXErrorSuccess ||
      roleVal == nullptr || CFGetTypeID(roleVal) != CFStringGetTypeID()) {
    if (roleVal != nullptr) CFRelease(roleVal);
    return false;
  }
  CFStringRef role = (CFStringRef)roleVal;
  const bool isContainer = CFEqual(role, CFSTR("AXWindow")) || CFEqual(role, CFSTR("AXSheet")) ||
                           CFEqual(role, CFSTR("AXDialog")) || CFEqual(role, CFSTR("AXPopover"));
  CFRelease(roleVal);
  return isContainer;
}
// [S+二进制] CopyPoint（0x2d748）/CopySize（0x2d814）同构：AXPosition/AXSize 属性
// → AXValueGetTypeID 类型校验 → AXValueGetType==kAXValueCGPointType(1)/
// kAXValueCGSizeType(2) → AXValueGetValue 布尔化。
static bool AxCopyPointAXValue(AXUIElementRef el, CGPoint *out) {
  CFTypeRef v = nullptr;
  if (el == nullptr || out == nullptr ||
      AXUIElementCopyAttributeValue(el, kAXPositionAttribute, &v) != kAXErrorSuccess || v == nullptr) {
    if (v != nullptr) CFRelease(v);
    return false;
  }
  bool ok = false;
  if (CFGetTypeID(v) == AXValueGetTypeID() && AXValueGetType((AXValueRef)v) == kAXValueTypeCGPoint)
    ok = AXValueGetValue((AXValueRef)v, kAXValueTypeCGPoint, out) != false;
  CFRelease(v);
  return ok;
}
static bool AxCopySizeAXValue(AXUIElementRef el, CGSize *out) {
  CFTypeRef v = nullptr;
  if (el == nullptr || out == nullptr ||
      AXUIElementCopyAttributeValue(el, kAXSizeAttribute, &v) != kAXErrorSuccess || v == nullptr) {
    if (v != nullptr) CFRelease(v);
    return false;
  }
  bool ok = false;
  if (CFGetTypeID(v) == AXValueGetTypeID() && AXValueGetType((AXValueRef)v) == kAXValueTypeCGSize)
    ok = AXValueGetValue((AXValueRef)v, kAXValueTypeCGSize, out) != false;
  CFRelease(v);
  return ok;
}
// [S+二进制] fcvtzs 饱和语义（官方 0x33ef0-0x33f1c/0x34084-0x340a4 双侧夹逼：
// 上界 2^31-1、下界 -2^31、NaN→0）：表面 bounds int 化。
static int32_t AxSaturateToInt32(double v) {
  if (v != v) return 0;                              // NaN → 0（官方 fmaxnm 链）
  if (v >= 2147483647.0) return 2147483647;           // +2^31-1 饱和
  if (v <= -2147483648.0) return -2147483647 - 1;     // -2^31 饱和
  return (int32_t)v;
}
// [S+二进制] CopyWindowById（0x37938）：AXWindows 线性扫描，逐元素 deadline 闸
//（0x379fc）+类型校验+_AXUIElementGetWindow==id（0x37a5c）→ CFRetain 返回。
// [T] CopyBestWindow@0x32094（524B）：(app, deadline) → AXMain 读（闸 0x320b0）
// → 类型门 → 失败回落 AXWindows[0]（闸 0x3219c，count>=1 + 类型门）——级联
// 选窗承载（原内联于 collect 级联段，AX 调用序列逐站原位）。
__attribute__((noinline)) static AXUIElementRef CopyBestWindow(
    AXUIElementRef app, std::chrono::steady_clock::time_point deadline) {
  // [批次25 axread25] [S] 官方 CopyBestWindow@0x32094 全函数三级联（各步前置 now>=deadline →
  // null 闸 0x320b0/0x3212c/0x3219c；诊断 op 写点 0x320dc=0x16 / 0x32140=0x17 /
  // 0x321b4=0x18）：①AXFocusedWindow（0x320e8）→ ②AXMainWindow（0x3214c）——两步均为
  // 成功+非空+AXUIElement 类型门（异型释放置空 0x3211c/0x3218c）命中即返；③AXWindows
  //（0x321bc）须 CFArray 且 count>=1，取 [0] 类型门通过 → CFRetain（0x32238）→
  // 释放数组返回（0x32260-0x32270）。旧稿缺 ①（由调用方内联承载且无类型门）与三个诊断 op。
  if (std::chrono::steady_clock::now() >= deadline) return nullptr;  // [S] 级联闸 0x320b0
  DroraDiagSetOp(0x16);  // [S] 0x320dc
  {
    CFTypeRef v = nullptr;  // ① AXFocusedWindow（0x320e8；成功+非空+类型门，异型释放置空 0x3211c）
    if (AXUIElementCopyAttributeValue(app, CFSTR("AXFocusedWindow"), &v) == kAXErrorSuccess &&
        v != nullptr) {
      if (CFGetTypeID(v) == AXUIElementGetTypeID()) return (AXUIElementRef)v;
      CFRelease(v);
    }
  }
  if (std::chrono::steady_clock::now() >= deadline) return nullptr;  // [S] 级联闸 0x3212c
  DroraDiagSetOp(0x17);  // [S] 0x32140
  {
    CFTypeRef v = nullptr;  // ② AXMainWindow（0x3214c；同门，异型释放置空 0x3218c）
    if (AXUIElementCopyAttributeValue(app, CFSTR("AXMainWindow"), &v) == kAXErrorSuccess &&
        v != nullptr) {
      if (CFGetTypeID(v) == AXUIElementGetTypeID()) return (AXUIElementRef)v;
      CFRelease(v);
    }
  }
  if (std::chrono::steady_clock::now() >= deadline) return nullptr;  // [S] 级联闸 0x3219c
  DroraDiagSetOp(0x18);  // [S] 0x321b4
  CFTypeRef winsArr = nullptr;
  AXUIElementRef hit = nullptr;
  if (AXUIElementCopyAttributeValue(app, CFSTR("AXWindows"), &winsArr) == kAXErrorSuccess &&
      winsArr != nullptr && CFGetTypeID(winsArr) == CFArrayGetTypeID() &&
      CFArrayGetCount((CFArrayRef)winsArr) >= 1) {
    const void *k0 = CFArrayGetValueAtIndex((CFArrayRef)winsArr, 0);
    if (k0 != nullptr && CFGetTypeID(k0) == AXUIElementGetTypeID()) {
      CFRetain(k0);
      hit = (AXUIElementRef)k0;
    }
  }
  if (winsArr != nullptr) CFRelease(winsArr);
  return hit;
}
__attribute__((noinline)) static AXUIElementRef CopyWindowById(AXUIElementRef app, uint32_t windowId,
                                       std::chrono::steady_clock::time_point deadline) {
  if (app == nullptr || windowId == 0) return nullptr;
  if (std::chrono::steady_clock::now() >= deadline) return nullptr;
  DroraDiagSetOp(0x18);  // [S] 杂散收口：AXWindows 读点（官方 0x3797c TLV 写点）
  AXUIElementRef found = nullptr;
  CFTypeRef wins = nullptr;
  if (AXUIElementCopyAttributeValue(app, CFSTR("AXWindows"), &wins) == kAXErrorSuccess &&
      wins != nullptr && CFGetTypeID(wins) == CFArrayGetTypeID()) {
    CFArrayRef arr = (CFArrayRef)wins;
    CFIndex n = CFArrayGetCount(arr);
    for (CFIndex i = 0; i < n && found == nullptr; i++) {
      if (std::chrono::steady_clock::now() >= deadline) break;
      const void *k = CFArrayGetValueAtIndex(arr, i);
      if (k == nullptr || CFGetTypeID(k) != AXUIElementGetTypeID()) continue;
      uint32_t wid = 0;
      if (_AXUIElementGetWindow((AXUIElementRef)k, &wid) == kAXErrorSuccess && wid == windowId) {
        CFRetain((AXUIElementRef)k);
        found = (AXUIElementRef)k;
      }
    }
  }
  if (wins != nullptr) CFRelease(wins);
  return found;
}
// [S+二进制] 入队候选（官方 λ $_2cl 0x37ad8，CopyAttributeValue +1 所有权消费）：
// AXUIElement 类型 + GetPid 成功且 pid>=1 + 队列 CFEqual 去重 + 队列<64（0x37b7c
// cmp #0x40）→ push {el,depth}；否则 CFRelease 丢弃。
static void AxEnqueueSurfaceCandidate(AXUIElementRef el, int32_t depth,
                                      std::vector<std::pair<AXUIElementRef, int32_t>> *queue) {
  if (el == nullptr) return;
  if (CFGetTypeID(el) != AXUIElementGetTypeID()) { CFRelease(el); return; }
  int32_t pid = 0;
  if (AXUIElementGetPid(el, &pid) != kAXErrorSuccess || pid < 1) { CFRelease(el); return; }
  for (const auto &p : *queue) {
    if (CFEqual(p.first, el)) { CFRelease(el); return; }
  }
  if (queue->size() >= 64) { CFRelease(el); return; }
  queue->push_back({el, depth});
}
// [S+二进制] CopyRequestedSurfaceById（0x31c58）：请求窗 id 解析（对话框内窗号
// 亦可达）。四前门（0x31c94-0x31ca4）：i(请求 id)>=1 / j(pid)!=0 / app 非空 /
// 直查未命中——任一翻转即返直查结果。BFS：种子 AXFocusedWindow(0x31cd4 门 0x16)
// →AXMainWindow(0x31d34 门 0x17)→AXWindows[≤0x400]（0x31dcc cmp #0x400，逐项
// CFRetain+入队 λ depth=0）；逐队列项（迭代≤63=0x3e，0x31fc0）：_AXUIElementGetWindow
// ==i(0x31eb4) → CFRetain 返回；depth<=7 时 AXChildren（0x31ecc 门 0x15）逐子
// ≤0x3ff（0x31f3c）+逐子 deadline 闸（0x31f44）+IsPipSurfaceContainer 通道 →
// CFRetain+入队 depth+1。出口统一排空队列（0x31ff4-0x32020）。
static AXUIElementRef CopyRequestedSurfaceById(AXUIElementRef app, uint32_t requestedWindowId,
                                                 int32_t pidGate,
                                                 std::chrono::steady_clock::time_point deadline) {
  AXUIElementRef direct = CopyWindowById(app, requestedWindowId, deadline);
  if ((int32_t)requestedWindowId < 1 || pidGate == 0 || app == nullptr || direct != nullptr)
    return direct;
  std::vector<std::pair<AXUIElementRef, int32_t>> queue;
  auto seedAttr = [&](CFStringRef attr) __attribute__((always_inline)) {
    // [S] 杂散收口：种子属性读点 op=0x16/0x17/0x18（官方 CopyRequestedSurfaceById
    // 0x31cd0 focused 种子=0x16；dialog-surfaces.md §8 同族码位）
    if (attr == kAXFocusedWindowAttribute) DroraDiagSetOp(0x16);
    else if (attr == kAXMainWindowAttribute) DroraDiagSetOp(0x17);
    else DroraDiagSetOp(0x18);
    CFTypeRef v = nullptr;
    if (AXUIElementCopyAttributeValue(app, attr, &v) == kAXErrorSuccess && v != nullptr &&
        CFGetTypeID(v) == AXUIElementGetTypeID()) {
      CFRetain(v);  // 入队 λ 消费 +1（类型不符路径由 λ 释放）
      AxEnqueueSurfaceCandidate((AXUIElementRef)v, 0, &queue);
    } else if (v != nullptr) {
      CFRelease(v);
    }
  };
  // [bibao-batch17] 官方 λ 序=($_0 种子读/$_1 均内联消隐)/$_2 入队收集器
  // clEPKvm@0x37ad8（384B 独立发射；调用点 0x31d30 种子/0x31d7c+0x31e3c
  // AXWindows 逐项/0x31f9c 子项 depth+1——λ 体内 GetPid>=1 门+CFEqual 去重
  // 0x37b28-0x37b70）。本仓既有入队语义=AxEnqueueSurfaceCandidate 直推
  //（无 pid 门/无去重）——行为零改变纪律下 enqueue λ 透传原 helper（值面
  // 分歧 [E] 登记）；λ#1 形态官方内联不可考，以 deadline 闸谓词占位对齐
  // 序号（trivial 单调用点，-O3 内联=不发射，nm 验证）。种子路径官方经 λ#2
  // 入队——本仓 seedAttr 保持直推 helper（enqueue 透传同效，行为不变）。
  auto withinDeadline = [&deadline]() {
    return std::chrono::steady_clock::now() < deadline;
  };
  auto enqueue = [&queue](const void *el, unsigned long depth)
      __attribute__((noinline)) {
    AxEnqueueSurfaceCandidate((AXUIElementRef)el, (int32_t)depth, &queue);
  };
  if (withinDeadline()) {
    seedAttr(kAXFocusedWindowAttribute);
    seedAttr(kAXMainWindowAttribute);
    CFTypeRef wins = nullptr;
    if (AXUIElementCopyAttributeValue(app, CFSTR("AXWindows"), &wins) == kAXErrorSuccess &&
        wins != nullptr && CFGetTypeID(wins) == CFArrayGetTypeID()) {
      CFArrayRef arr = (CFArrayRef)wins;
      CFIndex n = CFArrayGetCount(arr);
      for (CFIndex i = 0; i < n; i++) {
        if (i >= 0x400) break;  // [S] 0x31df4 cmp #0x400 b.hs
        const void *k = CFArrayGetValueAtIndex(arr, i);
        if (k == nullptr || CFGetTypeID(k) != AXUIElementGetTypeID()) continue;
        CFRetain((AXUIElementRef)k);
        enqueue(k, 0);  // [S] 调用点 0x31d7c/0x31e3c 族（AXWindows 逐项 depth=0）
      }
    }
    if (wins != nullptr) CFRelease(wins);
  }
  AXUIElementRef result = nullptr;
  for (size_t idx = 0; result == nullptr && idx <= 62 && idx < queue.size(); idx++) {
    AXUIElementRef el = queue[idx].first;
    int32_t depth = queue[idx].second;
    if (!withinDeadline()) break;
    uint32_t wid = 0;
    if (_AXUIElementGetWindow(el, &wid) == kAXErrorSuccess && wid == requestedWindowId) {
      CFRetain(el);
      result = el;
      break;
    }
    if (depth <= 7) {
      CFTypeRef children = nullptr;
      if (AXUIElementCopyAttributeValue(el, kAXChildrenAttribute, &children) == kAXErrorSuccess &&
          children != nullptr && CFGetTypeID(children) == CFArrayGetTypeID()) {
        CFArrayRef arr = (CFArrayRef)children;
        CFIndex n = CFArrayGetCount(arr);
        for (CFIndex j = 0; j < n; j++) {
          if (j >= 0x3ff) break;                                        // [S] 0x31f3c
          if (std::chrono::steady_clock::now() >= deadline) break;      // [S] 0x31f44
          const void *k = CFArrayGetValueAtIndex(arr, j);
          if (k == nullptr || CFGetTypeID(k) != AXUIElementGetTypeID()) continue;
          if (!IsPipSurfaceContainer((AXUIElementRef)k)) continue;
          CFRetain((AXUIElementRef)k);
          enqueue(k, (unsigned long)(depth + 1));  // [S] 调用点 0x31f9c（depth+1）
        }
      }
      if (children != nullptr) CFRelease(children);
    }
  }
  for (const auto &p : queue) CFRelease(p.first);
  return result;
}
// [S+二进制] CopyPipPresentationWindowId（0x33454）：macOS≥14.2（0x3480
// __isPlatformVersionAtLeast(1,14,2,0)）走父链上行——种子 + 至多 8 个父节点
//（0x3354c cmp x21,#0x8 出口），逐节点 GetPid>=1 门；pid==ownerPid 且
// _AXUIElementGetWindow 成功非零 → 记为候选（不 break，逐级向上覆盖 0x33544——
// 取最高宿主窗）；CFEqual 防环（0x335a4）+ 逐级 deadline 闸。旧系统回落对 el
// 直读 _AXUIElementGetWindow。返回打包（0x33734-0x33740）：bit32=成功位，
// 低 32=(wid&0xff)|((wid>>8)<<8)（重构即 wid 原值）。
static uint64_t CopyPipPresentationWindowId(AXUIElementRef el, int32_t ownerPid,
                                              std::chrono::steady_clock::time_point deadline) {
  bool ok = false;
  uint32_t wid = 0;
  if (@available(macOS 14.2, *)) {
    if (el != nullptr) {
      std::vector<AXUIElementRef> visited;
      CFRetain(el);
      visited.push_back(el);
      int32_t parentsPushed = 0;
      while (parentsPushed < 8) {
        if (std::chrono::steady_clock::now() >= deadline) break;
        AXUIElementRef cur = visited.back();
        int32_t curPid = 0;
        if (AXUIElementGetPid(cur, &curPid) == kAXErrorSuccess && curPid >= 1) {
          uint32_t curWid = 0;
          if (curPid == ownerPid &&
              (DroraDiagSetOp(0x1e),  // [S] 杂散收口：get_window_id（官方 0x336ac）
               true) &&
              _AXUIElementGetWindow(cur, &curWid) == kAXErrorSuccess && curWid != 0) {
            wid = curWid;   // 命中不 break：最高宿主覆盖（0x33540-0x33548）
            ok = true;
          }
        } else {
          break;  // pid 门失败即止（0x33504 b.lt 出口）
        }
        CFTypeRef pv = nullptr;
        if (AXUIElementCopyAttributeValue(cur, CFSTR("AXParent"), &pv) != kAXErrorSuccess ||
            pv == nullptr || CFGetTypeID(pv) != AXUIElementGetTypeID()) {
          if (pv != nullptr) CFRelease(pv);
          break;
        }
        AXUIElementRef parent = (AXUIElementRef)pv;
        bool looped = false;
        for (AXUIElementRef v : visited) {
          if (CFEqual(v, parent)) { looped = true; break; }
        }
        if (looped) { CFRelease(parent); break; }
        visited.push_back(parent);  // +1 由 CopyAttributeValue 持有
        parentsPushed++;
      }
      for (AXUIElementRef v : visited) CFRelease(v);
    }
  } else if (el != nullptr) {
    uint32_t w = 0;
    AXError e = _AXUIElementGetWindow(el, &w);
    if (e == kAXErrorSuccess) { ok = (w != 0); wid = ok ? w : 0; }
  }
  const uint64_t packed =
      ((uint64_t)(ok ? 1 : 0) << 32) | (uint64_t)((wid & 0xffu) | ((wid >> 8) << 8));
  return packed;
}
// [S+二进制] CollectRelatedSurfaceSnapshots（0x337b0 全函数）：窗口表面分类学。
//  前门（0x337dc-0x337e8）：i(pid)>=1 / j(锚定窗 id)!=0；
//  锚定（10 层展开 0x33818-0x33c78）：父链上行找 _AXUIElementGetWindow==j 的节点
//   作 BFS 根（游标 +1 转移）；超时/读失败/走尽 → 释放游标、CFRetain 原元素回落
//   （0x33c78-0x33c84）；
//  BFS（迭代读位≤63=0x3e 0x34064；队列≤64=0x40 0x33f5c）逐项：
//   - outDefaultButton 未填时读 AXDefaultButton（0x33cc4-0x33d28，AXUIElement
//     类型才写 *out，所有权移交调用方）；
//   - GetPid>=1 + GetWindow 非零 + seen 窗号去重（0x33dcc-0x33e04）+
//     CopyPoint 成功 + CopySize 成功且 w>0 且 h>0（0x33e0c-0x33e4c）→ 发射：
//     actual=wid / presentation=j / kind="window" / relation=(wid==j?
//     "presentation_root":"ax_descendant")（0x34128 csel）/ owner=pid / bounds
//     饱和 int；分类级联（0x3415c-0x34338）：AXIdentifier=="open-panel"→
//     "open_panel" / =="save-panel"→"save_panel" / AXRole=="AXPopover"→"popover" /
//     NSRunningApplication(pid).bundleIdentifier caseInsensitiveCompare==
//     "com.apple.appkit.xpc.openAndSavePanelService"→"open_panel" / AXRole∈
//     {AXSheet,AXDialog}→"attached_dialog"；发射后 seen 追加 wid（0x34568）；
//   - depth<=7（0x33d54）AXChildren 逐子：类型+IsPipSurfaceContainer+队列 CFEqual
//     去重 → CFRetain 入队 depth+1。
//  出口排空队列（0x34668-0x3469c）。[E] 无对话框样本（Finder/iTerm 单表面）时
//  输出=旧版单 window 表面同形——本函数为对话案权威实现，dialog/popover/open_panel/
//  save_panel/attached_dialog 形态为 [S+二进制] 构造器级实现（样本待真机对话框补 [I]）。
static std::vector<AxSurfaceSnapshotData> CollectRelatedSurfaceSnapshots(
    const __AXUIElement *el, int pidGate, unsigned int windowId,
    std::chrono::steady_clock::time_point deadline, const __AXUIElement **outDefaultButton) {
  std::vector<AxSurfaceSnapshotData> surfaces;
  if (pidGate < 1 || windowId == 0) return surfaces;  // [S] 0x337dc/0x337e8 入口双门
  // 锚定 + BFS 根所有权（见上注：任意出口根持 +1）
  AXUIElementRef elRef = const_cast<AXUIElementRef>(el);  // [kuaizhao15] 官方第 1 参 __AXUIElement const*；AX 调用面非 const 桥（读语义）
  AXUIElementRef rootEl = nullptr;
  {
    AXUIElementRef cur = elRef;
    CFRetain(cur);
    bool entryOwned = true;  // cur 的 +1 是否仍是入口那笔
    bool anchored = false;
    for (int level = 0; level < 10; level++) {
      if (std::chrono::steady_clock::now() >= deadline) break;
      uint32_t wid = 0;
      if (_AXUIElementGetWindow(cur, &wid) == kAXErrorSuccess && (int32_t)wid == windowId) {
        anchored = true;
        break;
      }
      AXUIElementRef parent = nullptr;
      if (AXUIElementCopyAttributeValue(cur, CFSTR("AXParent"), (CFTypeRef *)&parent) !=
              kAXErrorSuccess ||
          parent == nullptr || CFGetTypeID(parent) != AXUIElementGetTypeID()) {
        if (parent != nullptr) CFRelease(parent);
        break;
      }
      CFRelease(cur);
      entryOwned = false;
      cur = parent;
    }
    if (anchored) {
      rootEl = cur;
    } else {
      if (!entryOwned) {
        CFRelease(cur);  // 链尾释放（0x33c7c）
        CFRetain(el);    // 原元素复原 +1（0x33c84）
      }
      rootEl = el;
    }
  }
  std::vector<std::pair<AXUIElementRef, int32_t>> queue;
  queue.push_back({rootEl, 0});
  std::vector<uint32_t> seenWindowIds;
  for (size_t idx = 0; idx <= 62 && idx < queue.size(); idx++) {
    if (std::chrono::steady_clock::now() >= deadline) break;
    AXUIElementRef node = queue[idx].first;
    const int32_t depth = queue[idx].second;
    if (outDefaultButton != nullptr && *outDefaultButton == nullptr) {
      CFTypeRef btn = nullptr;
      if (AXUIElementCopyAttributeValue(node, CFSTR("AXDefaultButton"), &btn) == kAXErrorSuccess &&
          btn != nullptr && CFGetTypeID(btn) == AXUIElementGetTypeID()) {
        *outDefaultButton = (AXUIElementRef)btn;  // +1 移交调用方（官方不释放）
      } else if (btn != nullptr) {
        CFRelease(btn);
      }
    }
    int32_t nodePid = 0;
    uint32_t wid = 0;
    if (AXUIElementGetPid(node, &nodePid) == kAXErrorSuccess && nodePid >= 1 &&
        _AXUIElementGetWindow(node, &wid) == kAXErrorSuccess && wid != 0) {
      bool seen = false;
      for (uint32_t s : seenWindowIds) {
        if (s == wid) { seen = true; break; }
      }
      CGPoint pos = CGPointZero;
      CGSize size = CGSizeZero;
      if (!seen && AxCopyPointAXValue(node, &pos) && AxCopySizeAXValue(node, &size) &&
          size.width > 0 && size.height > 0) {
        std::string roleS, identS;
        const bool roleOk = CopyStringAttr(node, kAXRoleAttribute, roleS);
        const bool identOk = CopyStringAttr(node, kAXIdentifierAttribute, identS);
        (void)roleOk;
        (void)identOk;
        AxSurfaceSnapshotData d;
        d.actual_window_id = wid;
        d.presentation_window_id = (uint32_t)windowId;
        d.surface_kind = "window";
        d.relation = ((int32_t)wid == windowId) ? "presentation_root" : "ax_descendant";
        d.owner_pid = (uint32_t)nodePid;
        d.bounds[0] = AxSaturateToInt32(pos.x);
        d.bounds[1] = AxSaturateToInt32(pos.y);
        d.bounds[2] = AxSaturateToInt32(size.width);
        d.bounds[3] = AxSaturateToInt32(size.height);
        // 分类级联（键序证据：0x342ec/0x34324/0x34318/0x342f8/0x342e4/0x34300）
        if (identS == "open-panel") {
          d.surface_kind = "open_panel";
        } else if (identS == "save-panel") {
          d.surface_kind = "save_panel";
        } else if (roleS == "AXPopover") {
          d.surface_kind = "popover";
        } else {
          NSRunningApplication *app =
              [NSRunningApplication runningApplicationWithProcessIdentifier:nodePid];
          NSString *bundle = app.bundleIdentifier;
          if (bundle != nil &&
              [bundle caseInsensitiveCompare:@"com.apple.appkit.xpc.openAndSavePanelService"] ==
                  NSOrderedSame) {
            d.surface_kind = "open_panel";
          } else if (roleS == "AXSheet" || roleS == "AXDialog") {
            d.surface_kind = "attached_dialog";
          }
        }
        surfaces.push_back(std::move(d));
        seenWindowIds.push_back(wid);
      }
    }
    if (depth <= 7) {
      CFTypeRef children = nullptr;
      if (AxCopyAttr(node, kAXChildrenAttribute, &children) && children != nullptr &&
          CFGetTypeID(children) == CFArrayGetTypeID()) {
        CFArrayRef arr = (CFArrayRef)children;
        const CFIndex n = CFArrayGetCount(arr);
        for (CFIndex j = 0; j < n; j++) {
          if (queue.size() >= 64) break;  // [S] 0x33f5c cmp #0x40
          const void *k = CFArrayGetValueAtIndex(arr, j);
          if (k == nullptr || CFGetTypeID(k) != AXUIElementGetTypeID()) continue;
          if (!IsPipSurfaceContainer((AXUIElementRef)k)) continue;
          bool inQueue = false;
          for (const auto &p : queue) {
            if (CFEqual(p.first, k)) { inQueue = true; break; }
          }
          if (inQueue) continue;
          CFRetain((AXUIElementRef)k);
          queue.push_back({(AXUIElementRef)k, depth + 1});
        }
      }
      if (children != nullptr) CFRelease(children);
    }
  }
  for (const auto &p : queue) CFRelease(p.first);
  return surfaces;
}
// [S+二进制] ghost_cursor_window_id（0x605c4）：官方读全局会话表（0xbc2a0
// screens vector）首元素 +0x4c 的 NSWindow windowNumber；空表恒 0（cbz 分支）。
// [批次 ghost-render] 定义移至 5g 渲染栈段（读 g_ghostScreens 真值）；
// 本处保留声明供 5i 窗口分类（ghost 光标特例）与 PiP 域 stub 调用。
// [S+二进制] IsCuaHelperGhostOverlay（0x8fd78）：四参门（pid>=1 / winId>=1000 /
// sharing==0 / fullyOnDisplay，0x8fdac-0x8fdc0）+ bundle 双名单
//（dev.zcode.cua-helper / dev.zcode.cua-helper.dev，caseInsensitiveCompare，
// 0x8fe08/0x8fe1c）+ 自身 pid 恒 false（0x8fe2c-0x8fe30）；外部 helper pid 走
// 8 槽判定缓存（互斥锁 0xbcd70；槽 {pid,verdict,expiry}，TTL=0x12A05F200ns=5s，
// 0x9022c-0x902c0 槽选择：pid 命中或过期槽），miss 时 SecCode 校验：自身 DR
//（SecCodeCopySelf→SecCodeCopyDesignatedRequirement）+ pid guest
//（SecCodeCopyGuestWithAttributes(kSecGuestAttributePid)）+ SecCodeCheckValidity
//（flags=0x11 kSecCSCheckAllArchitectures）==errSecSuccess（0x8ffcc-0x900bc）。
// ——【批次 deadcode-review 终判回补（2026-11-21）】官方路径 B（dev 证书串回退校验，
// 0x90114-0x9021c）可达，原「不可达死码」判据作废：该判据只枚举了 0x8ffd8 死边
// b.eq 前驱，漏 0x90108 `tbz w25,#0`（原始字节 0x36000079）活边——路径 A 任一步
// 失败（SecCodeCopySelf/SecCodeCopyDesignatedRequirement/CFNumberCreate/
// CFDictionaryCreate/SecCodeCopyGuestWithAttributes 失败或 SecCodeCheckValidity
// (guest,0x11,dr)!=errSecSuccess，0x900c0 cset w25=0）即入路径 B 块。死边终版
// 集合={0x8ffd8, 0x90120}（二者同为 getpid==pid 二查的 b.eq，0x8fe30 b.ne 支配
// 矛盾——本函数到达该区已保证 pid!=getpid()，getpid 进程内不可变）。终判证据链
// 与全前驱枚举见 batches/deadcode-review.md §2；路径 B 已按官方逐块回补（下）。
// SecCode 五符号经 dlopen Security 解析（binding.gyp 未链该框架——批次4
// CoreVideo/libsqlite3 同款零构建面改动先例）；kSecGuestAttributePid 常量同 dlsym。
[[maybe_unused]] __attribute__((used)) static bool IsCuaHelperGhostOverlay(int32_t pid, int32_t winId,
                                                     int32_t sharingState, bool fullyOnDisplay) {
  if (pid < 1 || winId < 1000 || sharingState != 0 || !fullyOnDisplay) return false;
  NSString *bundle = nil;
  @autoreleasepool {
    NSRunningApplication *app =
        [NSRunningApplication runningApplicationWithProcessIdentifier:pid];
    bundle = app.bundleIdentifier;
    if (bundle == nil) return false;
    if ([bundle caseInsensitiveCompare:@"dev.zcode.cua-helper"] != NSOrderedSame &&
        [bundle caseInsensitiveCompare:@"dev.zcode.cua-helper.dev"] != NSOrderedSame)
      return false;
  }
  if (getpid() == pid) return false;  // 自身窗口非外部 ghost overlay
  struct GhostOverlayCacheSlot {
    int32_t pid;
    uint8_t verdict;
    int64_t expiryNs;
  };
  static GhostOverlayCacheSlot cache[8];  // [S] 8 槽（0x3350c-0x33708 线性扫描族）
  static std::mutex cacheMutex;
  const int64_t nowNs =
      std::chrono::duration_cast<std::chrono::nanoseconds>(
          std::chrono::steady_clock::now().time_since_epoch()).count();
  const int64_t expiry = nowNs + 5000000000LL;  // [S] 0x9022c movk 链 = 0x12A05F200
  {
    std::lock_guard<std::mutex> lock(cacheMutex);
    for (const auto &slot : cache) {
      if (slot.pid == pid && slot.expiryNs > nowNs) return slot.verdict != 0;
    }
  }
  // miss → SecCode DR 校验（dlopen Security；类型见 <Security/Security.h> 已含）
  bool verdict = false;
  do {
    void *sec = dlopen("/System/Library/Frameworks/Security.framework/Security", RTLD_LAZY);
    if (sec == nullptr) break;
    auto fnCopySelf = (OSStatus(*)(uint32_t, SecCodeRef *))dlsym(sec, "SecCodeCopySelf");
    auto fnCopyDR =
        (OSStatus(*)(SecCodeRef, uint32_t, SecRequirementRef *))dlsym(
            sec, "SecCodeCopyDesignatedRequirement");
    auto fnCopyGuest = (OSStatus(*)(SecCodeRef, CFDictionaryRef, uint32_t, SecCodeRef *))dlsym(
        sec, "SecCodeCopyGuestWithAttributes");
    auto fnCheckValidity =
        (OSStatus(*)(SecCodeRef, uint32_t, SecRequirementRef))dlsym(sec, "SecCodeCheckValidity");
    auto kGuestAttrPid = (const void **)dlsym(sec, "kSecGuestAttributePid");
    if (fnCopySelf == nullptr || fnCopyDR == nullptr || fnCopyGuest == nullptr ||
        fnCheckValidity == nullptr || kGuestAttrPid == nullptr || *kGuestAttrPid == nullptr)
      break;
    SecCodeRef self = nullptr;
    SecRequirementRef dr = nullptr;
    if (fnCopySelf(0, &self) != 0 || self == nullptr) break;
    if (fnCopyDR(self, 0, &dr) != 0 || dr == nullptr) break;
    CFNumberRef pidNum = CFNumberCreate(kCFAllocatorDefault, kCFNumberSInt32Type, &pid);
    if (pidNum == nullptr) break;
    const void *keys[1] = {*kGuestAttrPid};
    const void *vals[1] = {pidNum};
    CFDictionaryRef attrs = CFDictionaryCreate(
        kCFAllocatorDefault, keys, vals, 1, &kCFTypeDictionaryKeyCallBacks,
        &kCFTypeDictionaryValueCallBacks);
    if (attrs != nullptr) {
      SecCodeRef guest = nullptr;
      if (fnCopyGuest(nullptr, attrs, 0, &guest) == 0 && guest != nullptr) {
        verdict = (fnCheckValidity(guest, 0x11 /* kSecCSCheckAllArchitectures */, dr) == 0);
        CFRelease(guest);
      }
      CFRelease(attrs);
    }
    CFRelease(pidNum);
    if (dr != nullptr) CFRelease(dr);
    if (self != nullptr) CFRelease(self);
  } while (false);
  // ——[S+二进制] 路径 B：dev 证书串回退校验（官方 0x90114-0x9021c 逐块回补，
  // 批次 deadcode-review 2026-11-21）。官方入口=0x90108 tbz w25,#0（路径 A 任一
  // 失败，verdict=false）→ 0x90114 块；0x90118-0x90120 二查 getpid==pid 的
  // b.eq 0x90200 为死边（0x8fe30 已排除 pid==self），等价实现不复刻二查。
  // 链序：0x90134 CFNumberCreate(kCFAllocatorDefault, kCFNumberIntType=9 /*官方
  // 0x9013c mov w1,#0x9*/, &pid) → 0x90150-0x90184 {kSecGuestAttributePid:
  // pidNum} CFDictionaryCreate → 0x9019c SecCodeCopyGuestWithAttributes(NULL,
  // attrs, 0, &guest) → 0x901c4 SecRequirementCreateWithString('certificate
  // leaf[subject.CN] = "zcode-cua-helper-dev"'（cfstring 0xb61d8 逐字，53B
  // ASCII，python3 字节复核见 deadcode-review.md §2.3）, 0, &req) → 0x901e0
  // SecCodeCheckValidity(guest, 0 /*非路径 A 的 0x11*/, req)==errSecSuccess →
  // verdict；任一步失败 verdict 保持 false（官方 mov w25,#0 失败面）。
  // 串映射契约：官方串逐字保留不映射 Drora（helper-identity-signing.md §四·
  // 默认 SecRequirement——本仓 helper 签名证书 CN 不同则路径 B 不匹配，launcher
  // 签名域定案前维持官方串）。
  // [I] 官方静态链接 Security 框架；本仓 dlopen 补解析 SecRequirementCreateWith-
  // String 第六符号——dlopen/dlsym 失败面与官方 CFNumberCreate/CFDictionaryCreate
  // 失败面同构（verdict=false 落缓存）。
  if (!verdict) {
    do {
      void *sec = dlopen("/System/Library/Frameworks/Security.framework/Security", RTLD_LAZY);
      if (sec == nullptr) break;
      auto fnCopyGuest2 = (OSStatus(*)(SecCodeRef, CFDictionaryRef, uint32_t,
                                       SecCodeRef *))dlsym(sec, "SecCodeCopyGuestWithAttributes");
      auto fnCheckValidity2 = (OSStatus(*)(SecCodeRef, uint32_t,
                                           SecRequirementRef))dlsym(sec, "SecCodeCheckValidity");
      auto fnReqCreate = (OSStatus(*)(CFStringRef, uint32_t,
                                      SecRequirementRef *))dlsym(sec, "SecRequirementCreateWithString");
      auto kGuestAttrPid2 = (const void **)dlsym(sec, "kSecGuestAttributePid");
      if (fnCopyGuest2 == nullptr || fnCheckValidity2 == nullptr || fnReqCreate == nullptr ||
          kGuestAttrPid2 == nullptr || *kGuestAttrPid2 == nullptr)
        break;
      CFNumberRef pidNum = CFNumberCreate(kCFAllocatorDefault, kCFNumberIntType, &pid);
      if (pidNum == nullptr) break;  // [S] 0x9014c cbz → 0x90200（verdict=0 落缓存）
      CFDictionaryRef attrs2 = nullptr;
      {
        const void *keys2[1] = {*kGuestAttrPid2};
        const void *vals2[1] = {pidNum};
        attrs2 = CFDictionaryCreate(kCFAllocatorDefault, keys2, vals2, 1,
                                    &kCFTypeDictionaryKeyCallBacks,
                                    &kCFTypeDictionaryValueCallBacks);  // [S] 0x90180
      }
      if (attrs2 != nullptr) {
        SecCodeRef guest2 = nullptr;
        if (fnCopyGuest2(nullptr, attrs2, 0, &guest2) == 0 && guest2 != nullptr) {  // [S] 0x9019c
          CFStringRef reqStr = CFStringCreateWithCString(
              kCFAllocatorDefault,
              "certificate leaf[subject.CN] = \"zcode-cua-helper-dev\"",  // [S] 0xb61d8 逐字
              kCFStringEncodingUTF8);
          if (reqStr != nullptr) {
            SecRequirementRef req = nullptr;
            if (fnReqCreate(reqStr, 0, &req) == 0 && req != nullptr) {  // [S] 0x901c4
              verdict = (fnCheckValidity2(guest2, 0, req) == 0);  // [S] 0x901e0-0x901e8 cset
              CFRelease(req);  // [S] 0x901ec
            }
            CFRelease(reqStr);
          }
          CFRelease(guest2);  // [S] 0x90214-0x9021c（成功/失败均释放）
        }
        CFRelease(attrs2);  // [S] 0x901f4
      }
      CFRelease(pidNum);  // [S] 0x9020c
    } while (false);
  }
  {
    std::lock_guard<std::mutex> lock(cacheMutex);
    // 槽选择：pid 命中 > 首个过期 > 最旧（[I] 并列最旧的精确选择序未逐槽取证）
    int slotIdx = -1;
    int64_t oldest = INT64_MAX;
    int oldestIdx = 0;
    for (int i = 0; i < 8; i++) {
      if (cache[i].pid == pid) { slotIdx = i; break; }
      if (cache[i].expiryNs <= nowNs && slotIdx < 0) slotIdx = i;
      if (cache[i].expiryNs < oldest) { oldest = cache[i].expiryNs; oldestIdx = i; }
    }
    if (slotIdx < 0) slotIdx = oldestIdx;
    cache[slotIdx] = {pid, (uint8_t)(verdict ? 1 : 0), expiry};
  }
  return verdict;
}  // [b21-f3-A3] used 发射收口（所在域本为匿名 ns——不包裹直挂 used；消费面 0x3163 调用文本零改动）
// [S+二进制] CopyInteractiveWindowsAtPoint（0x77780 全函数）：WindowServer 点位
// 交互窗扫描。ownWindowId==0 → 0（0x377ac）；CGWindowListCopyWindowInfo(
// kCGWindowListOptionOnScreenOnly|kCGWindowListExcludeDesktop=0x11, kCGNullWindowID)
//（0x377bc mov w0,#0x11）；空表/无元素 → 0。逐窗（前后序）：
//  - kCGWindowNumber int32 读 ok 且 >=1（0x3797c-0x37990）；
//  - kCGWindowBounds → CGRectMakeWithDictionaryRepresentation + 非 null/非空 +
//    CGRectContainsPoint(bounds, point)（0x37998-0x379dc）；
//  - kCGWindowAlpha float64 读 ok 且有限（0x379e0-0x37a20 的位型 isfinite 链）；
//  - ==own → 记 own=winId，continue（0x377a24-0x377a40）；
//  - kCGWindowOwnerPID/Layer/SharingState 可缺读（缺省 0/0/-1，0x778ec-0x778f4）；
//  - fullyOnDisplay：CGGetActiveDisplayList(32) 任一屏含 point 且含窗矩形
//   （0x77a90-0x77b34）；
//  - layer>=0x14(20) 且 ownerName 为 "Dock"/"Window Server"（CFStringCompare，
//    0xb6158/0xb6178）且 fullyOnDisplay → continue（系统 chrome 剔除）；
//  - 自 pid 窗且 winId==ghost_cursor_window_id() 且 sharing==0 且 layer<=999
//    （ccmp 链 0x77bc0-0x77bd4）→ 视作常规交互窗（走 overlay 判定）；
//  - IsCuaHelperGhostOverlay(ownerPid, winId, sharing, fullyOnDisplay) 为真 →
//    记入 topInteractive 跟踪（0x77894，返回值不消费）；为假（首个非覆盖真窗）
//    → 终止扫描，打包 (ownFound ? winId<<32 : 0) | (ownFound ? own : winId)
//   （0x77c28-0x77c40）。
// 返回消费方（ZcPipController copyInitialHitSurface 0x7c4a4）：低 32=own 窗在
// 点位可命中性（==入参才 hit-testable），高 32=背后首个真窗 id（windowserver_
// frontmost 诊断）。[I] 消费面（pip 交互测试面板域）未实现——本函数为权威静态件。
[[maybe_unused]] static uint64_t AxCopyInteractiveWindowsAtPoint(CGPoint point, uint32_t ownWindowId) {
  if (ownWindowId == 0) return 0;
  CFArrayRef list = CGWindowListCopyWindowInfo(0x11, kCGNullWindowID);
  if (list == nullptr) return 0;
  const CFIndex count = CFArrayGetCount(list);
  if (count < 1) {
    CFRelease(list);
    return 0;
  }
  uint32_t own = 0;
  uint32_t topInteractive = 0;  // [S] 首个命中窗跟踪（0x77894-0x778ac；返回值不消费）
  uint64_t frontPacked = 0;
  for (CFIndex i = 0; i < count; i++) {
    CFDictionaryRef dict = (CFDictionaryRef)CFArrayGetValueAtIndex(list, i);
    if (dict == nullptr || CFGetTypeID(dict) != CFDictionaryGetTypeID()) continue;
    int32_t winId = 0;
    int32_t ownerPid = 0;
    int32_t layer = 0;
    int32_t sharing = -1;
    double alpha = 1.0;
    CGRect bounds = CGRectZero;
    CFTypeRef v = CFDictionaryGetValue(dict, kCGWindowNumber);
    if (v == nullptr || !CFNumberGetValue((CFNumberRef)v, kCFNumberSInt32Type, &winId) || winId < 1)
      continue;
    v = CFDictionaryGetValue(dict, kCGWindowBounds);
    if (v == nullptr || !CGRectMakeWithDictionaryRepresentation((CFDictionaryRef)v, &bounds))
      continue;
    if (CGRectIsNull(bounds) || CGRectIsEmpty(bounds) || !CGRectContainsPoint(bounds, point))
      continue;
    v = CFDictionaryGetValue(dict, kCGWindowAlpha);
    if (v != nullptr) {
      if (!CFNumberGetValue((CFNumberRef)v, kCFNumberFloat64Type, &alpha) ||
          !(alpha == alpha && alpha < HUGE_VAL && alpha > -HUGE_VAL))
        continue;  // [S] isfinite 门（NaN/Inf 剔除）
    }
    if ((uint32_t)winId == ownWindowId) {
      own = (uint32_t)winId;
      continue;
    }
    v = CFDictionaryGetValue(dict, kCGWindowOwnerPID);
    if (v != nullptr) CFNumberGetValue((CFNumberRef)v, kCFNumberSInt32Type, &ownerPid);
    v = CFDictionaryGetValue(dict, kCGWindowLayer);
    if (v != nullptr) CFNumberGetValue((CFNumberRef)v, kCFNumberSInt32Type, &layer);
    v = CFDictionaryGetValue(dict, kCGWindowSharingState);
    if (v != nullptr) CFNumberGetValue((CFNumberRef)v, kCFNumberSInt32Type, &sharing);
    bool fullyOnDisplay = false;
    {
      uint32_t displays[32];
      uint32_t dcount = 0;
      if (CGGetActiveDisplayList(32, displays, &dcount) == kCGErrorSuccess && dcount > 0) {
        for (uint32_t d = 0; d < dcount; d++) {
          const CGRect db = CGDisplayBounds(displays[d]);
          if (CGRectContainsPoint(db, point) && CGRectContainsRect(db, bounds)) {
            fullyOnDisplay = true;
            break;
          }
        }
      }
    }
    if (layer >= 20) {
      CFTypeRef nameV = CFDictionaryGetValue(dict, kCGWindowOwnerName);
      if (nameV != nullptr && CFGetTypeID(nameV) == CFStringGetTypeID()) {
        CFStringRef name = (CFStringRef)nameV;
        if ((CFStringCompare(name, CFSTR("Dock"), 0) == kCFCompareEqualTo ||
             CFStringCompare(name, CFSTR("Window Server"), 0) == kCFCompareEqualTo) &&
            fullyOnDisplay)
          continue;
      }
    }
    // ghost 光标窗特例（0x77ba0-0x77bd4 ccmp 链）：自 pid + ghost 窗号 +
    // sharing==0 + layer<=999 → 照走 overlay 判定（非该组合亦同走 overlay 判定——
    // csel 仅在 ghost 窗+layer>999 时旁路 overlay 判定直入常规跟踪 [I] 语义边角）
    const uint32_t ghostWid = ghost_cursor_window_id();
    const bool ghostCursorWindow =
        ghostWid != 0 && (uint32_t)winId == ghostWid && sharing == 0 && layer <= 999 &&
        ownerPid == (int32_t)getpid();
    if (ghostCursorWindow || IsCuaHelperGhostOverlay(ownerPid, winId, sharing, fullyOnDisplay)) {
      if (own == 0 && topInteractive == 0) topInteractive = (uint32_t)winId;
      continue;
    }
    // 首个非 overlay 真窗：终止并打包（0x77c28-0x77c40）
    if (own != 0) {
      frontPacked = (uint64_t)(uint32_t)winId << 32;
    } else {
      own = (uint32_t)winId;  // own 未命中时低 32 位=该真窗（csel w23,w23,w22,eq 分支）
    }
    break;
  }
  CFRelease(list);
  return frontPacked | (uint64_t)own;
}

// [S+二进制] per-pid 捕获互斥表（批次 7 micro-stray S3，官方 CollectCaptureAppSnapshot
// 0x2e6f8-0x2e7bc）：全局 mutex（0xbb000+0xb80）护 unordered_map<int32_t,
// shared_ptr<timed_mutex>>（0xbc000+0x70）；键缺失即 make_shared（0x2e728
// __emplace_unique_key_args / 0x2e738-0x2e760 0x90 控制块+timed_mutex ctor）。
// 官方符号表配套 t 符号：unordered_map<int,shared_ptr<timed_mutex>>::~unordered_map
// @0x1688、try_lock_until<steady_clock> 实例化 @0x37314、__shared_ptr_emplace dtor
// 族 @0x372d0-0x37310（全局表析构链）。本重建 capture 链单线程同步执行——恒即得锁，
// 行为面不变 [I]；符号/结构面按官方符号表补。
static std::mutex g_captureMutexTableLock;                      // [S] 0xbb000+0xb80
static std::unordered_map<int32_t, std::shared_ptr<std::timed_mutex>>
    g_captureMutexByPid;                                        // [S] 0xbc000+0x70

// [kuaizhao-batch14] 主链切分第一段：CollectCaptureAppSnapshot@0x2e660（5,000B）
// 官方签名 (int, string const&, time_point, unsigned)——本重建参位映射 pid/
// expectedBundle/deadline/requestedWindowId（[I] 官方参2/参4 实义未定谳，形态位
// 承载既有值；deadline 由调用方计算=官方形态）。序列化面整体移出至
// CaptureSnapshotToNapi；AX 读序/诊断打点/释放点原位不动。
// [S] 官方 CollectMenuBarElements@0x32458（1,208B；mangling 8 参）：
// (const __AXUIElement*, int, int*, time_point, ull, size_t*, AxCaptureSnapshotData*,
//  const __AXUIElement*)——budget/out null 双门（0x32478/0x32480）→入口 deadline 闸
// （0x3249c-0x324a4）→诊断 TLV 写点（0x324ac-0x324d4 phase=0xc）→el.AXMenuBar→
// AX 元素型门（0x32504-0x32514）→AXChildren→数组型门（0x32554-0x32564）→逐
// item：budget<1 出（0x32598）/deadline 闸（0x325a4）/AX 型门（0x325c4-0x325d4）
// →CollectElementSnapshot(depth=30)（0x325fc；有效位 [sp+0x2a0]==1 → out->
// elements push_back(move)（+0x98），有效位假不 push 继续 children 段）→item.
// AXChildren 逐子：budget<1/deadline 闸（0x32698/0x326a4）→AX 型门→role==
// "AXMenu"（CopyStringAttr 0x326fc+"AXMenu" 字面 0xaa2e0 比较 0x32710）→
// CopyPoint/CopySize（0x32720-0x32734）可见门（pOK&&w>0&&h>0，0x32738-0x32758）
// →i==2 或可见（0x32760 cmp x28,#0x2）→CollectElementSnapshot(depth=可见?1:29)
// （0x32798 csinc w4：sizeOk→1、否则 29）→有效→push_back；无效（w25=5）中止本
// item 菜单子项（0x327ec）→kidsArr/items/menubar 三级释放（0x327f4-0x3282c）。
// 第 8 参官方体内未观测使用（形态位）。[kuaizhao15] 自 CollectCaptureAppSnapshot
// 内联段提取，三处按 [S] 体对齐（有效位假不 push 继续而非 break/内层 budget+
// deadline 闸/CopyPoint+CopySize 承载可见门——旧 AxFrameAttr x>0&&w>0 形态差，
// 行为对齐官方 w>0&&h>0）。
__attribute__((noinline)) static void CollectMenuBarElements(
    const __AXUIElement *app, int pidCtx, int *budget,
    std::chrono::steady_clock::time_point deadline, uint64_t token,
    size_t *nodesVisited, AxCaptureSnapshotData *out, const __AXUIElement *aux) {
  (void)aux;  // 形态位（官方第 8 参未观测使用）
  if (budget == nullptr || out == nullptr) return;  // [S] 0x32478/0x32480
  if (std::chrono::steady_clock::now() >= deadline) return;  // [S] 0x3249c-0x324a4
  AXUIElementRef axapp = const_cast<AXUIElementRef>(app);  // AX 调用面非 const 桥（读语义）
  DroraDiagSetPhase(0xc);  // [S] 0x324ac-0x324c8 TLV phase=0xc menu_traversal
  AXUIElementRef menubar = nullptr;
  if (AxCopyAttr(axapp, kAXMenuBarAttribute, (CFTypeRef *)&menubar) && menubar != nullptr &&
      CFGetTypeID(menubar) == AXUIElementGetTypeID()) {
    CFTypeRef items = nullptr;
    if (AxCopyAttr(menubar, kAXChildrenAttribute, &items) && items != nullptr &&
        CFGetTypeID(items) == CFArrayGetTypeID()) {
      CFIndex n = CFArrayGetCount((CFArrayRef)items);
      for (CFIndex i = 0; i < n; i++) {
        if (*budget < 1) break;  // [S] 0x32598
        if (std::chrono::steady_clock::now() >= deadline) break;  // [S] 0x325a4
        const void *k = CFArrayGetValueAtIndex((CFArrayRef)items, i);
        if (k == nullptr || CFGetTypeID(k) != AXUIElementGetTypeID()) continue;
        AXUIElementRef item = (AXUIElementRef)k;
        AxElementSnapshotData itemData = CollectElementSnapshot(
            item, pidCtx, budget, 30, deadline, token, nodesVisited, nullptr, nullptr);
        if (!itemData.ref.empty())  // [S] 有效位 [sp+0x2a0]==1 → push（假不 push 继续）
          out->elements.push_back(std::move(itemData));
        CFTypeRef kidsArr = nullptr;
        if (AxCopyAttr(item, kAXChildrenAttribute, &kidsArr) && kidsArr != nullptr &&
            CFGetTypeID(kidsArr) == CFArrayGetTypeID()) {
          CFIndex kn = CFArrayGetCount((CFArrayRef)kidsArr);
          for (CFIndex j = 0; j < kn; j++) {
            if (*budget < 1) break;  // [S] 0x32698
            if (std::chrono::steady_clock::now() >= deadline) break;  // [S] 0x326a4
            const void *c = CFArrayGetValueAtIndex((CFArrayRef)kidsArr, j);
            if (c == nullptr || CFGetTypeID(c) != AXUIElementGetTypeID()) continue;
            AXUIElementRef mc = (AXUIElementRef)c;
            std::string mrole;
            if (!CopyStringAttr(mc, kAXRoleAttribute, mrole) || mrole != "AXMenu")
              continue;  // [S] 0x326fc-0x32714（字面 "AXMenu"@0xaa2e0）
            CGPoint mpos = CGPointZero;  // [S] 0x326dc-0x326ec 零置+CopyPoint/CopySize
            CGSize msize = CGSizeZero;
            const bool pOK = CopyPoint(mc, mpos);   // [S] 0x32720 w25 承载
            const bool sOK = CopySize(mc, msize);   // [S] 0x32730 无条件读（pOK 不短路）
            const bool menuVisible =
                pOK && sOK && msize.width > 0 && msize.height > 0;  // [S] 0x32734-0x32758
            if (i != 2 && !menuVisible) continue;  // [S] 0x32760 cmp x28,#0x2
            AxElementSnapshotData menuData = CollectElementSnapshot(
                mc, pidCtx, budget, menuVisible ? 1 : 29, deadline, token, nodesVisited,
                nullptr, nullptr);  // [S] 0x32798 csinc：sizeOk→1、否则 29
            if (menuData.ref.empty()) break;  // [S] w25=5 中止本 item 菜单子项（0x327ec）
            out->elements.push_back(std::move(menuData));
          }
        }
        if (kidsArr != nullptr) CFRelease(kidsArr);
      }
    }
    if (items != nullptr) CFRelease(items);
    CFRelease(menubar);
  } else if (menubar != nullptr) {
    CFRelease(menubar);
  }
}

__attribute__((noinline)) static AxCaptureSnapshotData CollectCaptureAppSnapshot(
    int32_t pid, const std::string &expectedBundle,
    std::chrono::steady_clock::time_point deadline, unsigned requestedWindowId) {
  AxCaptureSnapshotData d;
  // [S+二进制] 官方 deadline 停机闸常量（CaptureApp 0xb4b8 / CaptureAppAsync
  // 0xba18 同款 mov #0x7800; movk #0xcb41,lsl#16; movk #0x2,lsl#32 =
  // 0x2CB417800ns = 12s）：deadline = steady_clock::now()+12s，贯穿级联选窗/
  // els children 读/children 循环/menubar 段/mainFlag+focused 段——官方在逐属性
  // 读取前均有 now()>=deadline 跳过闸（CollectCaptureAppSnapshot 入口 0x2e6bc
  // 超时直接产出 null snapshot；CollectElementSnapshot 共 20 处闸）。
  if (std::chrono::steady_clock::now() >= deadline) return d;  // [S] 入口闸 0x2e6bc
  // [S+二进制] 杂散收口 S3：快照入口诊断写点（官方 CollectCaptureAppSnapshot
  // 0x2e6cc-0x2e6f0 TLV 块：phase=2 capture_lock + op=1 capture_mutex_wait——
  // 随后取 per-pid 捕获互斥（官方 unordered_map<int,shared_ptr<timed_mutex>>
  // 0xbc070；本重建 capture 链同步执行无并发 worker，互斥面不建，写码保留形态）。
  DroraDiagSetPhase(2);
  DroraDiagSetOp(1);
  // [S+二进制] micro-stray S3：per-pid 捕获互斥获取（官方 0x2e6f8-0x2e7e4）——
  // 表锁内 emplace/缺省建（0x2e728/0x2e738-0x2e760），表锁即释（0x2e7bc unlock）；
  // unique_lock.try_lock_until(deadline)（0x2e7cc bl t 0x37314——steady_clock
  // 纳秒实例化）失败 → 0x2ea20 超时空快照路径；成功后 now()≥deadline 复验（0x2e7dc
  // cmp b.ge 0x2ea20）同走超时。官方 unique_lock 构造=引用互斥而不持有（defer_lock
  // 形态——否则 try_lock_until 自死锁 "already locked"）；空互斥引用 → libc++
  // unique_lock::try_lock_until 抛 system_error(EPERM,"unique_lock::try_lock_until:
  // references null mutex")（0x2f7c8 __throw_system_error——官方防御位，make_shared
  // 失败不可达 [I]；本仓 -fno-exceptions 下同位为 abort）。
  // 持有至全部出口（官方 unlock 4 点 0x2f72c/0x2f89c/0x2f950/0x2f9a8——本重建以
  // unique_lock RAII 析构同形覆盖全部 return）。
  std::shared_ptr<std::timed_mutex> capMutex;
  {
    std::lock_guard<std::mutex> tbl(g_captureMutexTableLock);  // [S] 0x2e700 lock
    std::shared_ptr<std::timed_mutex> &slot = g_captureMutexByPid[pid];
    if (slot == nullptr) slot = std::make_shared<std::timed_mutex>();  // [S] 0x2e738
    capMutex = slot;
  }  // [S] 0x2e7bc 表锁 unlock
  std::unique_lock<std::timed_mutex> captureLock;  // [S] 0x2e7c0 cbz x19 → 空锁防御位
  if (capMutex != nullptr)
    captureLock = std::unique_lock<std::timed_mutex>(*capMutex, std::defer_lock);
  if (!captureLock.try_lock_until(deadline) ||  // [S] 0x2e7cc；空锁同官方 system_error 位
      std::chrono::steady_clock::now() >= deadline)
    return d;  // [S] 0x2ea20/0x2e7e4 超时 → null 快照（与入口闸同形）
  // [S] 杂散收口 S3 补齐：phase=3 accessibility_check + op=2 trust_probe（官方
  // 0x2e7f4/0x2e7fc——捕获互斥段后的信任探测位）
  DroraDiagSetPhase(3);
  DroraDiagSetOp(2);
  // [批次25 axread25] [S] 0x2e800-0x2e860 信任探测：AXIsProcessTrustedWithOptions({prompt:false})
  // 假 → 0x2ea34 空快照（*out=null）。导出层 AxTrustedNoPrompt 门（axgate25）已在更前处
  // 拦截同一状态，此处为官方函数体内的同位门。
  if (!AxTrustedNoPrompt()) return d;
  // [批次25 axread25] [S] 0x2e87c-0x2e8a0 早期身份门：expectedBundle 非空且
  // LivePidMatchesExpectedBundle 假 → 0x2ea34 空快照（早于 CreateApplication）。旧稿
  // 只有尾部身份门——终值同为 null，但多走完整采集。
  if (!expectedBundle.empty() && !LivePidMatchesExpectedBundle(pid, expectedBundle)) return d;
  // [S] 快照级文本账本（官方 0x2ebb0 mov w8,#0x400000 → sp+0xb0，贯穿传
  // CollectElementSnapshot 末参 budget——4,194,304B，逐字段 Limit 递减）
  size_t textBudget = 0x400000;
  // [kuaizhao-batch14] 树采集文本账本改沿 thread_local 指针承载（官方
  // CollectElementSnapshot 签名无账本参，x7/sp+0xb0 槽位语义未定谳 [I]）；
  // 采集全程在本函数调用线程内同步完成，线程内后继采集入口重置——无跨线程
  // 可达的悬挂读。
  g_snapTextLedger = &textBudget;
  size_t nodesVisited = 0;  // [T] 官方 x7 nodes_visited（0x34b44 原子写同位）
  NSRunningApplication *app = [NSRunningApplication runningApplicationWithProcessIdentifier:pid];
  if (app == nil) return d;  // [E] 非法/不存在 pid → null
  // [S] phase=4 identity_check + op=3 process_identity（0x2e870/0x2e878）
  DroraDiagSetPhase(4);
  DroraDiagSetOp(3);
  // [S] phase=5 application_create + op=4 create_application（0x2e90c/0x2e914）
  DroraDiagSetPhase(5);
  DroraDiagSetOp(4);
  AXUIElementRef axapp = AXUIElementCreateApplication(pid);
  if (axapp == nullptr) return d;
  // [S]+[I] AXManualAccessibility（官方二进制 strings ×2，2026-11-20 取证）：对目标 app
  // 打开手动无障碍再读树——官方在受限调用方环境（无 per-app trust）仍能取深树的本源
  // （双 addon 同环境对照：官方 12 元素/AXSplitGroup 根 vs 旧实现 1 元素/AXWindow 根）。
  // 幂等可写；失败静默。官方与第二发 AXEnhancedUserInterface=true 同在
  // WarmAccessibilityTree（0x2c004/0x2c02c，cfstring 0xb5698/0xb56b8 逐字）——
  // 见下方复刻函数（含 launch-key 缓存与「首拍」布尔）。
  // [S+二进制] AXUIElementSetMessagingTimeout 逐位复刻（2026-11-20 勘误×2）：官方
  // 4 处调用点（0x2e928 等）均为 mov w8,#0x999a; movk w8,#0x3e99,lsl#16;
  // fmov s0,w8——float 0.3f 位模式写入 s0（写 S 寄存器使 d0 高 32 位清零），
  // CFTimeInterval(double) 实收位模式 0x000000003E99999A 的非规格化小数
  // ≈6.9e-39（官方按 float 原型声明该参数所致；另有 0.75 位点 0x27c90 同型）。
  // 此前 6.0 为无二进制依据的 [I] 推断；实数 0.3 亦非逐位同值——实测对照
  // （BetterDisplay 1236）：官方 12032ms（12s deadline 闸真触发：慢属性燃尽
  // 超时 → els=0 → ax-window-empty-tree），实数 0.3 版仅 49ms 且 menubar 读取
  // 成功（els=5）→ 必须逐位复刻方能同形态。
  {
    uint64_t timeoutBits = 0x000000003E99999AULL;
    double timeoutVal;
    memcpy(&timeoutVal, &timeoutBits, sizeof(timeoutVal));
    AXUIElementSetMessagingTimeout(axapp, timeoutVal);
  }
  // [S] CG 候选先行（官方 FindBestCGWindowForPid 0x2e990 无条件先行，产出
  // CGWindowCandidate{id,bounds,name,onscreen}）：服务 window_id 兜底（0x2efcc
  // GetWindow 失败→候选 id 0x2efd4）与 cg-only 空窗回落段（0x2ebbc 无 AX 窗时）。
  int32_t cgWindowId = 0;
  double cgB[4] = {0, 0, 0, 0};
  bool cgOn = false;
  DroraDiagSetPhase(6);  // [批次25 axread25] [S] 0x2e97c cg_window_scan
  DroraDiagSetOp(5);  // [S] cg_window_scan（官方 0x2e984）
  // [b21-f3-C5] 调用点重排：官方 FindBestCGWindowForPid(pid, cand&) 直填候选——
  // cgB/cgOn/cgWindowId 三局部变量自候选回填（下游消费面零改动）。
  CGWindowCandidate cgCand{};
  const bool cgHas = FindBestCGWindowForPid(pid, cgCand);
  cgWindowId = (int32_t)cgCand.id;
  memcpy(cgB, &cgCand.bounds, sizeof(double) * 4);
  cgOn = cgCand.onscreen;
  // [T] 官方 FindBestCGWindowForPid→LogEmpty 连带形：候选经 optional
  // <CGWindowCandidate> 承载（optional<CGWindowCandidate>::operator= lvalue 赋值
  // =std-type-missing 清单项的自然发射位）；级联3 无候选保持 nullopt（nullptr）。
  std::optional<CGWindowCandidate> cgCandidate;
  if (cgHas) {
    // [d3-structs-batch22] 官方 0x31ba8 特化形：const lvalue 赋值（_U=const
    // CGWindowCandidate&→mangling IRKS2_vEE=官方逐字；非 const 左值为 RS2_ 异名）。
    const CGWindowCandidate &cgConst = cgCand;
    cgCandidate = cgConst;
  }
  // [S] 官方在 CG 候选后、选窗级联前调 WarmAccessibilityTree（0x2ea78→0x2bf88）：
  // 发 ManualAccessibility/EnhancedUserInterface 两属性 + 查 launch-key 缓存，返回
  // 「本次 app 启动是否首拍」——级联得窗后仅首拍执行 WaitForChildrenStableUntil
  //（0x2eb4c：warm==0 或 elsWin==null 跳过）。
  DroraDiagSetPhase(7);  // [S] accessibility_warm（官方 0x2ea68）
  const bool warmChanged = WarmAccessibilityTree(axapp, pid, deadline);
  DroraDiagSetPhase(8);  // [批次25 axread25] [S] 0x2ea94 window_resolve
  // [E] focused 生命周期勘误（2026-11-20 crash report 实证，本域崩点根因）：
  // 旧版在 root=children[0] 命中时提前 CFRelease(focused)，而 mainFlag 段
  // _AXUIElementGetWindow(focused,&fw) 仍复用该指针——els 全集多收兄弟子树带来
  // 额外堆分配，使已释放 chunk 被复用 → CFGetTypeID(garbage) 在 __CF_IS_OBJC
  // SIGTRAP（node-2026-11-20-114403.ips：_AXUIElementGetWindow→_AXUIElementValidate
  // →CFGetTypeID→__CF_IS_OBJC）。单根版同路径二连调亦崩（-120951.ips 同栈）。
  // 修复：focused 延迟到函数尾释放；axapp 同样延迟（menubar 段还要用）。
  // [批次25 axread25] [S] 选窗级联整体由 CopyBestWindow(axapp, deadline) 承载（官方 0x2eb34
  // 调用形：AXFocusedWindow→AXMainWindow→AXWindows[0]）——旧稿在调用方内联读
  // AXFocusedWindow（无 AXUIElement 类型门）后再调无 focused 级的 CopyBestWindow。
  // —— els 源窗级联（CopyBestWindow 0x32094 反汇编勘误，2026-11-20）——
  //  级联1：AXFocusedWindow（Finder 721/ZCode 91805；0x320f4 直读即返）；
  //  级联2：focused 无值 → AXMainWindow（0x32158）→ 仍无值 → AXWindows[0]
  //    （0x32214 首个类型校验通过元素；count==0 不取）。每步前有 now()>=deadline
  //    停机闸（0x320b0/0x3212c/0x3219c）。官方窗口选择全程无 CG 匹配——旧「CG
  //    layer-0 面积最大候选 id 匹配」系 iTerm 69857 单样本巧合（该窗恰为
  //    AXWindows[0] 且 CG 面积最大）；CGWindowCandidate 仅服务 window_id 兜底
  //    与 cg-only 回落段；
  //  级联3（QQLive 705/Safari 45219）：AXWindows 亦空 → els=menubar-only +
  //    empty_capture_reason=cg-only-no-ax-window + surfaces=[]（无 CG 候选时
  //    官方整体返回 null——0x2ebbc cbz→0x2ecec）。
  AXUIElementRef elsWin = nullptr;
  // [S+二进制] 5i 请求窗解析前置（官方 0x2ea9c-0x2eb18）：requestedWindowId 非零
  // 先走 CopyRequestedSurfaceById（CopyRequestedSurfaceById，官方 0x31c58）——
  // AXWindows 直查 + focused/main/AXWindows 种子的对话框 BFS。命中即跳过下方级联
  //（0x2eab8-0x2eac0）；未命中 window_id_fallback=true（0x2eb14 mov w28,#1 →
  // snapshot+0xd0 → NAPI 布尔键 window_id_fallback）后照走级联。
  bool windowIdFallback = false;
  if (requestedWindowId != 0) {
    elsWin = CopyRequestedSurfaceById(axapp, requestedWindowId, pid, deadline);
    if (elsWin == nullptr) windowIdFallback = true;
  }
  if (elsWin == nullptr) {
    elsWin = CopyBestWindow(axapp, deadline);  // [S] 官方 0x2eb34 调用形（+1 引用，尾统一释放）
  }
  if (elsWin == nullptr && !cgHas) {
    // [S] 无 AX 窗且无 CG 候选 → 官方整体 null（0x2ebbc cbz [sp+0x34] → 0x2ecec
    // *out=null）：不再产出 menubar-only 快照（此时 focused 亦必为 null，无需释放）
    CFRelease(axapp);
    return d;
  }
  if (elsWin != nullptr && warmChanged) {
    // [S] 首拍（或 app 重启后首拍）等待选中窗子树稳定（0x2eb68→0x2d320）：60ms
    //  轮询 AXChildren 计数至连续两次同非零值或 12s deadline 燃尽——病理 app
    //（BetterDisplay 1236 children 读恒失败）在此燃尽 12s，后续段全被 deadline
    //  闸跳过 → els=0 → ax-window-empty-tree（官方同 pid 12032ms 实测同形态）。
    DroraDiagSetPhase(9);  // [批次25 axread25] [S] 0x2eb64 window_stabilize
    WaitForChildrenStableUntil(elsWin, deadline);
  }
  uint32_t ec = 0;  // [kuaizhao-batch14] els 面转 d.elements 数据段（ToNapi 统一序列化）
  // [S+二进制] 官方逐段预算：窗口段/menubar 段各 1000（CollectCaptureAppSnapshot
  // 0x2f2d0 str #0x3e8→[sp+0x54] 窗口段；0x2f1d4→[sp+0x98] menubar 段），互不共享
  int winBudget = 1000;   // [T] 官方 Pi（int*）节点预算
  int mbBudget = 1000;
  AXUIElementRef root = nullptr;  // 缺省回落聚焦窗
  // [E] els=聚焦窗 children 全集（官方 0x2f3bc-0x2f494 逐 child CollectElementSnapshot
  // w4=1 深展开；批次1"12 顶层"勘误：窗口 children 仅 3，余 9 为 menubar 段）。
  // 根=children[0]（窗口 bounds/回落语义保持）。
  // [批次25 axread25] [S] 0x2f2ec-0x2f388 默认按钮解析：先选中窗 AXDefaultButton，为空再取应用
  // 元素 AXDefaultButton（各带 now<deadline 闸）；类型门 AXUIElementGetTypeID（异型释放
  // 置空）；产出经 CollectElementSnapshot 第 9 参透传给窗口段全部节点——节点与之
  // CFEqual 即 default_action=true。旧稿恒传 nullptr（"置位路径未重建"）。
  AXUIElementRef defaultButton = nullptr;
  if (elsWin != nullptr && std::chrono::steady_clock::now() < deadline) {
    CFTypeRef v = nullptr;  // 先取选中窗 AXDefaultButton（0x2f2ec-0x2f324）
    if (AXUIElementCopyAttributeValue(elsWin, CFSTR("AXDefaultButton"), &v) == kAXErrorSuccess &&
        v != nullptr) {
      if (CFGetTypeID(v) == AXUIElementGetTypeID()) {
        defaultButton = (AXUIElementRef)v;
      } else {
        CFRelease(v);
      }
    }
    if (defaultButton == nullptr && std::chrono::steady_clock::now() < deadline) {
      v = nullptr;  // 为空再取应用元素 AXDefaultButton（0x2f344-0x2f388）
      if (AXUIElementCopyAttributeValue(axapp, CFSTR("AXDefaultButton"), &v) == kAXErrorSuccess &&
          v != nullptr) {
        if (CFGetTypeID(v) == AXUIElementGetTypeID()) {
          defaultButton = (AXUIElementRef)v;
        } else {
          CFRelease(v);
        }
      }
    }
  }
  int32_t childrenErr = 0;     // [S] ax-window-empty-tree 触发时 children_error 实测值
  int64_t childrenCount = -1;  // [S] 官方 0x2f4e4 失败记 -1；成功记 AXChildren 数组 count
  if (elsWin != nullptr) {
    DroraDiagSetPhase(0xb);  // [批次25 axread25] [S] 0x2f39c tree_traversal（els children 读前）
    DroraDiagSetOp(0x15);    // [S] 0x2f3a8 copy_attribute:AXChildren
    CFTypeRef contents = nullptr;
    // [S] children 读前置闸（官方 0x2f2e0 now()>=deadline 跳过读）；读取失败/非数组
    // 记 children_error=-25212（官方循环出口 0x2f4ec mov w28,#-0x627c；AxCopyAttr
    // 布尔包装无错误码，kAXErrorCannotComplete 映射 [I]）
    const bool childrenReadOk = std::chrono::steady_clock::now() < deadline &&
        AxCopyAttr(elsWin, kAXChildrenAttribute, &contents) &&
        contents != nullptr && CFGetTypeID(contents) == CFArrayGetTypeID();
    if (childrenReadOk) {
      CFIndex n = CFArrayGetCount((CFArrayRef)contents);
      childrenCount = (int64_t)n;
      for (CFIndex i = 0; i < n; i++) {
        if (std::chrono::steady_clock::now() >= deadline) break;  // [S] 循环闸 0x2f434
        const void *k = CFArrayGetValueAtIndex((CFArrayRef)contents, i);
        if (k == nullptr || k == kCFNull || CFGetTypeID(k) != AXUIElementGetTypeID()) continue;
        if (root == nullptr) { root = (AXUIElementRef)k; CFRetain(root); }
        AxElementSnapshotData nodeData = CollectElementSnapshot(
            (AXUIElementRef)k, pid, &winBudget, 1, deadline, 0, &nodesVisited, defaultButton,
            nullptr);  // [批次25 axread25] [S] 0x2f488-0x2f494：x2=pid、栈参[0]=默认按钮
        if (nodeData.ref.empty()) break;
        d.elements.push_back(std::move(nodeData)); ec++;
      }
    } else {
      childrenErr = -25212;
    }
    if (contents != nullptr) CFRelease(contents);
    if (root == nullptr) { root = elsWin; CFRetain(root); }
  }
  // —— menubar 段（官方 CollectMenuBarElements@0x32458 独立函数，1,208B）——
  // [kuaizhao15] 内联段整体提取为官方形独立函数（签名/逐门对齐；见函数头注）。
  CollectMenuBarElements(axapp, pid, &mbBudget, deadline, 0, &nodesVisited, &d, nullptr);  // [批次25 axread25] [S] 0x2f1ec/0x2f524：x1=pid
  ec = (int32_t)d.elements.size();  // [kuaizhao15] ec=els 累计 push 数（窗口段+menubar 段，语义不变）
  // [S+二进制] 空窗/空树诊断已收敛至 LogEmptyCaptureDiagnostics（0x32910 复刻，
  // 见函数头注）：官方在两触发点现场探测 focused/main/windows，不再于快照主体
  // 预存；axapp 延至诊断探测后于函数尾释放（官方 0x2f244/0x2f608 尾部单点释放）。
  // [kuaizhao-batch14] app 块=CollectAppSnapshot 采集（objc 取值同点）；
  // nil bundle/name → optional 未 engage → FillAppInfo 发 null（官方 0x296d0
  // napi_get_null 形；旧稿发 ""——运行时 bundle 恒非 nil，探针不可观测，登记）。
  d.app = CollectAppSnapshot(pid, &nodesVisited);
  // [S] A5 批次10：官方 app 块由 CollectAppSnapshot@0x32c50 填
  // AxAppSnapshotData{bundleIdentifier(0x2cbc)/localizedName(0x2e0c)/
  // active=LiveFrontmostPid()==pid(0x32f4c-0x32f58 cset eq)}（worker 采集时
  // 刻求值，非 NSRunningApplication.active——序列化面 CaptureSnapshotToNapi
  // 0x2fd14 "active" 键直读 +0x48 字节）。
  d.app.active = LiveFrontmostPid() == pid;  // [S] 求值时点保持（原序列化位）
  // window 段：window_id=_AXWindowID；title 来源见下方快照账本段注（[批次25 axread25] 勘正）
  std::string wname;
  double b[4] = {0, 0, 0, 0};
  int32_t windowId = 0;
  int32_t rawSelWinId = 0;  // [S] _AXUIElementGetWindow 原始值（focused 对比用，官方 sp+0x6c 语义无 CG 兜底）
  bool cgOnscreen = false;
  if (elsWin != nullptr) {
    DroraDiagSetPhase(0xa);  // [批次25 axread25] [S] 0x2ec2c window_metadata（仅 AX 窗路径）
    // [S+二进制] duqu24-batch24 G8 勘误：官方 window.bounds=选中窗自身 AX frame
    //（CopyPoint/CopySize@0x2eccc/0x2ed00 作用于 elsWin=sp+0x38，非 children[0]
    // root；有效位 pointOK&&sizeOK&&width>0=0x2ed28-0x2ed44 w28）。AX 无效 →
    // CG 候选 bounds（0x2edd0-0x2ee2c csel cgHas 支=候选+0x08），无候选=
    //[0xb4018] 所指 32B 零矩（FindBestCGWindowForPid 0x319a4 同源——
    // BetterDisplay 1236 官方 [0,0,0,0]）。窄窗特殊支（门 0x2ed68-0x2edc8、
    // 体 0x2f774）：cgHas && requestedWindowId==0（w25）&& 候选.onscreen
    //（[sp+0x100]=候选+0x40）&& 候选宽>=96（0x2edac）且高>=64（0x2edc8）时：
    // AX 高<64（0x2f788）或 AX 无效 → 整块改用 CG 候选（bounds+windowId=
    // candidate.id 直取 0x2ef78-0x2ef88，跳过 _AXUIElementGetWindow）。旧
    //「root=children[0] frame+windowId 反查 CgWindowNameForId bounds 覆盖」
    // 系形态近似（[E] iTerm 69857 样本 AXWindow frame 恰等 CG bounds 两规则
    // 不可分；Finder 无窗桌面 AX frame [0,0,5120,1440] 被反查 CG 5199=
    //[2560,0,2560,30] 菜单栏背板窗覆盖=G8 stable 根因），勘误删除。bounds 读
    // deadline 闸维持（0x2eccc/0x2ed00 各有 now()>=deadline 跳过闸，超时零界）。
    bool specialCgTake = false;  // [S] 官方 [sp+0x18] 特殊支旗（0x2f7b4=1/0x2f798=0）
    {
      CGPoint bp = CGPointZero;  // [S] 0x2ecc0-0x2ecc4 出参零置
      CGSize bs = CGSizeZero;
      const bool pOK = std::chrono::steady_clock::now() < deadline && CopyPoint(elsWin, bp);  // [S] 0x2eccc 闸+0x2ece0
      const bool sOK = std::chrono::steady_clock::now() < deadline && CopySize(elsWin, bs);   // [S] 0x2ed00 闸+0x2ed14
      const bool axValid = pOK && sOK && bs.width > 0.0;  // [S] 0x2ed28-0x2ed44 宽>0 门
      bool useAx = axValid;
      if (cgHas && requestedWindowId == 0 && cgOn && cgB[2] >= 96.0 && cgB[3] >= 64.0) {
        // [S] 0x2ed68（w25==0）+0x2ed88（onscreen）+0x2edac/0x2edc8（96/64）
        if (!(axValid && bs.height >= 64.0)) {  // [S] 0x2f788 fcmp #64.0
          useAx = false;
          specialCgTake = true;
        }
      }
      if (useAx) {
        b[0] = bp.x;
        b[1] = bp.y;
        b[2] = bs.width;
        b[3] = bs.height;
      } else if (cgHas) {
        memcpy(b, cgB, sizeof(double) * 4);  // [S] 0x2edd0-0x2ee2c csel 候选支
      }
    }
    if (specialCgTake) {
      windowId = cgWindowId;  // [S] 0x2ef78-0x2ef88：候选 id 直取（0x2efd4 同源，跳过 _AXUIElementGetWindow）
    } else {
    // [S+二进制] 官方对选中窗直接 _AXUIElementGetWindow（0x2efb8）；失败回落 CG 候选
    // id（0x2efcc cgHas → 0x2efd4 str [x21+0x80]=[sp+0xc0]），无候选保持 0（0x2f574
    // 路径不写 window_id 字段）——旧 "CG 全列表首个 pid 窗"（CgFirstWindowIdForPid）
    // 为无二进制依据的形态近似，勘误删除（旧 [E] 样本 window_id=434 与 layer-0 最大
    // 候选在该样本恰同窗，无法区分两规则）。
    DroraDiagSetOp(0x1e);  // [批次25 axread25] [S] 0x2efac get_window_id
    uint32_t fwid = 0;
    if (std::chrono::steady_clock::now() < deadline &&
        _AXUIElementGetWindow(elsWin, &fwid) == kAXErrorSuccess && fwid != 0) {
      windowId = (int32_t)fwid;
      rawSelWinId = (int32_t)fwid;
    } else if (cgHas) {
      windowId = cgWindowId;
    }
    }
    AxBoundsToIntInPlace(b);  // [批次25 axread25] [S] 0x2f0ac-0x2f1b4 两形态取整
  } else {
    // [S] 无 AX 窗回落（官方 0x2ebbc→0x2ebf8）：window 块整体取先行 CG 候选
    // （FindBestCGWindowForPid 产物：id/bounds/onscreen；实测三样本选中者均为
    // layer==0 中面积最大——QQLive→158 [405,-296,1745,1090]、Safari→8673 [0,482,500,500]；
    // menubar 条 [0,0,1512,33] 恒不中选）。bounds 原样输出（负 y 不翻转）。
    // 无候选路径已在级联段整体返回 null。[I] 候选并列/onscreen 加权规则样本不足。
    windowId = cgWindowId;
    memcpy(b, cgB, sizeof(double) * 4);
    AxBoundsToIntInPlace(b);  // [批次25 axread25] [S] 官方取整段（0x2f0ac-0x2f1b4）在选源之后，cg-only 同过
    cgOnscreen = cgOn;
  }
  // [S+二进制] 5i 对话框面接线（官方 0x2efe4-0x2f038）：presentation_window_id 先
  // 经 CopyPipPresentationWindowId（0x33454）——父链上行取 pid==app pid 的最高宿主
  // 窗（PiP 呈现窗语义）；错误位（bit32）回落 window_id（0x2f004 ldr [x8+0x80]）。
  // 随后 CollectRelatedSurfaceSnapshots（0x337b0）产真实 surfaces（AXDefaultButton
  // out 持有至函数尾释放——官方所有权移交 CollectElementSnapshot 末参，本重建
  // 元素域未消费该参数，见 batches/dialog-surfaces.md 限制 4）。
  int32_t presentationWid = windowId;
  const __AXUIElement *surfaceDefaultButton = nullptr;  // [kuaizhao15] 官方第 5 参 __AXUIElement const**
  if (elsWin != nullptr) {
    const uint64_t packed = CopyPipPresentationWindowId(elsWin, pid, deadline);
    if ((packed & (1ULL << 32)) != 0) presentationWid = (int32_t)(packed & 0xffffffffULL);
    d.surfaces = CollectRelatedSurfaceSnapshots(elsWin, pid, (unsigned int)presentationWid,
                                                  deadline, &surfaceDefaultButton);
  }
  // [批次25 axread25] [S] 窗口 title 来源：有 AX 窗时=选中窗 AXTitle（0x2ec5c CopyStringAttr，
  // 前置 now<deadline 闸 0x2ec48；读失败不 engage → 序列化 null（0x2fdb0），读成功含空串
  // 即发（0x2fdbc-0x2fdf4））→ LimitSnapshotText(0x4000, 快照账本)（0x2ec78）；无 AX 窗
  //（cg-only）=先行 CG 候选名非空才 Limit（0x2ebc4-0x2ebe8）并发（0x2ebec）。旧稿两路径
  // 恒取 CG 窗口名 kCGWindowName（未授权屏录恒 null；旧注把 0x2ec5c 误读为 CG 名——
  // 官方 AX 窗路径不读 CG 名）。
  bool nameOk = false;
  if (elsWin != nullptr) {
    nameOk = std::chrono::steady_clock::now() < deadline &&
             CopyStringAttr(elsWin, kAXTitleAttribute, wname);
  } else {
    nameOk = windowId != 0 && CgWindowNameForId(windowId, &wname, nullptr) && !wname.empty();
  }
  if (nameOk) LimitSnapshotText(wname, 0x4000, &textBudget);
  d.windowTitleOk = nameOk;
  d.windowTitle = wname;
  memcpy(d.windowBounds, b, sizeof(double) * 4);
  d.hasWindowId = windowId != 0;
  d.windowId = windowId;
  d.presentationWid = elsWin != nullptr ? presentationWid : windowId;
  // [S+二进制] mainFlag/focused 官方实义切换（0x2f050-0x2f0a4 反汇编，2026-11-20）：
  //  main = CopyBoolAttr(选中窗, "AXMain", false) 直读（0x2f05c adrp/add 0x758 →
  //  cfstring 0xb5758 逐字 "AXMain"；0x2f06c bl CopyBoolAttr(x28=选中窗, attr,
  //  w2=0) → [snapshot+0x90]）。CopyBoolAttr 即 CopyBoolAttr 同构（读失败回落缺省）。
  //  旧「AXMainWindow id 对比 focused id」为上域形态近似（常态同值：聚焦窗通常亦
  //  main——多窗 app 聚焦非主窗时两者分歧），本轮按域指令切换官方实义。
  //  focused = (选中窗原始 id == CopyFocusedWindowId(app))（0x2f088-0x2f0a0：
  //  CopyFocusedWindowId 0x2cca0 = AXFocusedWindow→_AXUIElementGetWindow；id==0
  //  （cbz w8 跳过）或读取错（返回值 bit32 置位）→ false）。对比用 rawSelWinId
  //  （官方 sp+0x6c 原始 AX id，无 CG 兜底）。两读各有 now()>=deadline 跳过闸
  //  （超时保持 false 缺省）。切换后双 addon 对照见 batches/capture_details.md。
  bool mainFlag = false;
  bool focusedFlag = false;
  if (elsWin != nullptr && std::chrono::steady_clock::now() < deadline) {
    DroraDiagSetOp(0x14);  // [S] AXMain 读点（官方 0x2ddf4）
    mainFlag = CopyBoolAttr(elsWin, CFSTR("AXMain"), false);
    if (std::chrono::steady_clock::now() < deadline) {
      // [批次25 axread25] [S] 0x2f08c-0x2f0a8：focused = CopyFocusedWindowId(app)（AXFocusedWindow
      // → _AXUIElementGetWindow，bit32=成功位）成功且 rawSelWinId!=0 时为 (wid==rawSelWinId)；
      // 否则回落 0x2f2b0：CopyBoolAttr(选中窗, "AXFocused", false)。旧稿无回落恒 false。
      const uint64_t packed = CopyFocusedWindowId(axapp);
      if ((packed & (1ULL << 32)) != 0 && rawSelWinId != 0)
        focusedFlag = (uint32_t)(packed & 0xffffffffULL) == (uint32_t)rawSelWinId;
      else
        focusedFlag = CopyBoolAttr(elsWin, CFSTR("AXFocused"), false);  // [S] 0x2f2c0
    }
  }
  d.mainFlag = mainFlag;
  d.focusedFlag = focusedFlag;  // [S] id 对比实义（级联1 与旧 focusedOk 同值）
  // [S+二进制] window_id_fallback 条件布尔键（官方 0x301d8-0x3020c：snapshot+0xd0
  // ==1 才发，键序在 focused 后 empty_capture_reason 前；置位条件=请求窗解析未命中
  // 走级联回落，0x2eb14）。[I] 官方 0x2eacc 侧 [x29-0xa0]==1 分支的 w28 未定义
  // （无前置写点，判定不可达死码），回落键仅由未命中路径置位。
  d.windowIdFallback = windowIdFallback;
  // [S+二进制] empty_capture_reason 双触发（0x2f204/0x2f548 两处 assign；键序在
  // focused 之后——CaptureSnapshotToNapi 0x302dc 非空才发键）：
  //  触发A cg-only-no-ax-window（[S] 0xaa225 逐字）：无 AX 窗（级联3）；
  //  触发B ax-window-empty-tree（[S] 0xaa24a 逐字）：AX 窗在手但 els 全空
  //  （窗口 children+menubar 均无产出；官方 els 向量 begin==end 判定 0x2f534）。
  if (elsWin == nullptr) d.emptyReason = "cg-only-no-ax-window";
  else if (ec == 0) d.emptyReason = "ax-window-empty-tree";
  // [E] surfaces 窗口表面拓扑（2026-11-20 官方样本取证）：焦点窗呈现为 presentation_root
  // surface；Helper 侧 axReadOnly 以 actual_window_id 匹配回填 window 表
  //（actual/presentation_window_id 分离是多表面场景（Electron/浏览器）的基础）。
  // [I] 同 pid 多窗的其余 surface relation 语义样本不足（官方样本仅 1 surface），暂只
  // 报焦点窗；多窗场景待真机补充。windowId 缺失（CG 查询失败）时保持空数组。
  // [S+二进制] 5i surfaces 真实化（官方 CaptureSnapshotToNapi 0x30554-0x307b0）：
  // 键序 actual_window_id / presentation_window_id / surface_kind / relation /
  // owner_pid / bounds（array<int,4> → SnapshotBoundsToNapi）；级联3（cg-only）
  // 官方 [snap+0xb0] 恒空向量 → 空数组同形（pid 705/45219 [E] 样本）。旧版
  // 「单 window 假表面」为无对话框样本下的形态近似，勘误删除——真表面含
  // attached_dialog/popover/open_panel/save_panel 分类（AxCollect* 构造器级实现）。
  // [S+二进制] A5 批次10 尾段重排（官方 CollectCaptureAppSnapshot 出口序）：
  // 诊断打点（0x2f23c 触发A/0x2f5ac+0x2f604 触发B 双打点）→phase 0xd+op3
  //（0x2f618-0x2f624，仅正常路径）→bundle 身份门（0x2f628-0x2f64c/触发A
  // 0x2f248-0x2f26c）→phase 0xe+op 0x1f（0x2f654-0x2f664）→CollectAppSnapshot
  //（app 块，已在上方序列化位承载）→CaptureEpochGuard::Commit（0x2f298
  // 触发A/0x2f694 正常）→phase 0xf（0x2f6a0 仅正常路径）。键序 capture_epoch
  // 先于 empty_capture_diagnostics（CaptureSnapshotToNapi 0x30afc 逐字）。
  if (!d.emptyReason.empty()) {
    LogEmptyCaptureDiagnostics(axapp, pid, 0, cgCandidate ? &*cgCandidate : nullptr,
                               d.emptyReason.c_str(), elsWin != nullptr ? windowId : 0,
                               (AXError)(elsWin != nullptr ? childrenErr : -25212),
                               elsWin != nullptr ? childrenCount : (int64_t)-1, &d.emptyDiag);
    // [S] 触发B 双打点（0x2f5b0-0x2f604）：els 向量 begin==end 复检在两调间
    // 无变更恒真 → 第二次 LogEmpty 携 out=nullptr 仅日志（同串 stderr 两行）。
    if (d.emptyReason == "ax-window-empty-tree")
      LogEmptyCaptureDiagnostics(axapp, pid, 0, cgCandidate ? &*cgCandidate : nullptr,
                                 d.emptyReason.c_str(), elsWin != nullptr ? windowId : 0,
                                 (AXError)(elsWin != nullptr ? childrenErr : -25212),
                                 elsWin != nullptr ? childrenCount : (int64_t)-1, nullptr);
  }
  if (elsWin != nullptr) {  // [S] cg-only 路径无 0xd/3 写点
    DroraDiagSetPhase(0xd);
    DroraDiagSetOp(3);
  }
  // [S] bundle 身份门（两路径同门）：expectedBundle 非空且活进程 bundle 不符
  // →整体 null（正常 0x2f648 cbz w0→0x2f6b0 *out=null；cg-only 0x2f26c
  // tbz→0x2f2a8 *out=null——epoch 不提交）。sync CaptureApp 恒传空串。
  if (!expectedBundle.empty() && !LivePidMatchesExpectedBundle(pid, expectedBundle)) {
    CFRelease(axapp);
    if (surfaceDefaultButton != nullptr) CFRelease(surfaceDefaultButton);
    if (root != nullptr) CFRelease(root);
    if (elsWin != nullptr) CFRelease(elsWin);
    if (defaultButton != nullptr) CFRelease(defaultButton);  // [批次25 axread25]
    return d;  // [S] bundle 门失败 → null（d.nullSnapshot 保持 true）
  }
  if (elsWin != nullptr) {  // [S] 0x2f654-0x2f664
    DroraDiagSetPhase(0xe);
    DroraDiagSetOp(0x1f);
  }
  CaptureEpochGuard f3EpochGuard{pid, 0};  // [b21-f3-C2] 官方 guard 形（[S] 触发A 0x2f298/正常 0x2f694 调用面）
  d.captureEpoch = f3EpochGuard.Commit();
  if (elsWin != nullptr) DroraDiagSetPhase(0xf);  // [S] 0x2f6a0 native_complete
  // epoch 发放已并入上方 EpochIssueForPid（旧「单租约覆盖」登记删除：官方为 per-pid
  // 已发窗口语义，见模型注释；[E] 2026-11-20 双 addon 探针勘误）。
  CFRelease(axapp);  // [S] 官方单 app 元素贯穿全程、尾部单点释放（0x2f244/0x2f608）；诊断探测后方可释放
  if (surfaceDefaultButton != nullptr) CFRelease(surfaceDefaultButton);  // [S] 5i AXDefaultButton out 所有权（官方移交元素快照末参，本重建未消费→尾释放防漏）
  if (root != nullptr) CFRelease(root);  // 级联3 无 root
  if (elsWin != nullptr) CFRelease(elsWin);  // 选窗级联产物（CopyBestWindow +1 引用）
  if (defaultButton != nullptr) CFRelease(defaultButton);  // [批次25 axread25] [S] 0x2f4fc-0x2f504
  d.nullSnapshot = false;
  return d;
}

Napi::Value CaptureApp(const Napi::CallbackInfo &info) {
  // [E] 无类型校验：非法参数/不存在 pid → null
  if (info.Length() < 1 || !info[0].IsNumber()) return info.Env().Null();
  if (!AxTrustedNoPrompt()) return info.Env().Null();  // [批次25 axgate25] [E] 未授权态官方 null
  // [S+二进制] 5i 第二可选参数 requestedWindowId（官方 CaptureApp 0xb424-0xb69c）：
  // argc>=2 且 typeof arg1=="number" → double→uint32（fcvtzu，NaN/负/越界(>=2^32)→0）
  //；否则 0（旧单参形态不变）。
  uint32_t reqWid = 0;
  if (info.Length() >= 2 && info[1].IsNumber()) {
    const double d = info[1].As<Napi::Number>().DoubleValue();
    // [S] A5 批次10 收紧（官方 0xb628-0xb69c）：整数（frintm==d）且
    // 0≤d≤4294967295.9375（0x41EFFFFFFFFE00000 位型上限）才取——旧
    // d<4294967296.0 截断接受 (4294967040,2^32) 非整数与官方 wid=0 分叉。
    if (d == d && d >= 0.0 && std::floor(d) == d && d <= 4294967295.9375)
      reqWid = (uint32_t)d;
  }
  const int32_t pid = info[0].As<Napi::Number>().Int32Value();
  AxCaptureSnapshotData snap = CollectCaptureAppSnapshot(
      pid, std::string(), std::chrono::steady_clock::now() + std::chrono::seconds(12), reqWid);
  Napi::Value result = CaptureSnapshotToNapi(info.Env(), snap);
  // [S] A5 批次10：官方 sync CaptureApp 0xb510-0xb518——快照序列化成功即
  // MarkCaptureEpochDelivered(pid, snapshot+0xc8)，同步面自动确认（async
  // OnOK 无此调用）。ack 幂等语义下与官方逐值一致（[E] epoch-semantics
  // S1 重复 ack 恒 true）。sync 恒传空 bundle（0xb4c4 无解析）。
  if (result.IsObject()) {
    Napi::Value ev = result.As<Napi::Object>().Get("capture_epoch");
    if (ev.IsNumber()) MarkCaptureEpochDelivered(pid, (uint64_t)ev.As<Napi::Number>().DoubleValue());
  }
  return result;
}
class CaptureAppWorker : public Napi::AsyncWorker {
 public:
  // [S][gongren-batch14] 官方 ctor@0x3c4dc 签名（Env,int,string,time_point,
  // shared_ptr<AxCaptureDiagnosticState>,uint）；ResourceName "generic"（0x3c514）。
  __attribute__((used)) CaptureAppWorker(
      Napi::Env env, int32_t pid, std::string bundle,
      std::chrono::steady_clock::time_point deadline,
      std::shared_ptr<AxCaptureDiagnosticState> diag, uint32_t flags)
      : Napi::AsyncWorker(env), deferred_(Napi::Promise::Deferred::New(env)),
        pid_(pid), bundle_(std::move(bundle)), deadline_(deadline), flags_(flags),
        diag_(std::move(diag)) {}
  Napi::Value Promise() { return deferred_.Promise(); }
  Napi::Value TakeResult() { return result_; }
  void Execute() override {
    // [S] 0x3cb3c autoreleasepool → 0x3cb6c phase=1 worker_started（TLV diag）
    @autoreleasepool {
      DroraDiagSetPhase(1);
      // 整合员重对位·gongren-batch14 §九/kuaizhao-batch14 §十三.3] kuaizhao
      // 三段切分已落地：BuildCaptureApp 拆为 CollectCaptureAppSnapshot+
      // CaptureSnapshotToNapi——Execute=采集段（官方 snapshot ptr@+0xc0 布局，
      // 成员 snapshot_ 承载），序列化移 OnOK（值序 collect→serialize→gate 与
      // kuaizhao 批后文本逐值同面）。
      // [kuaizhao15-batch15] snapshot_ 改 unique_ptr<AxCaptureSnapshotData>
      //（官方 ptr@+0xc0 形态；reset 外联站族 0xb584/0xb6f4/0xb720/0xb768/
      // 0x2f6d4/0x2f8e4——本仓 Execute 一站 reset(new ...) 移交采集产物）。
      snapshot_.reset(new AxCaptureSnapshotData(
          CollectCaptureAppSnapshot(pid_, bundle_, deadline_, flags_)));
    }
  }
  void OnOK() override {
    result_ = snapshot_ != nullptr  // [kuaizhao15] unique_ptr 解引（null 防御位）
                  ? CaptureSnapshotToNapi(Env(), *snapshot_)
                  : (Napi::Value)Env().Null();  // kuaizhao 序列化段
    // [S] 0x3cbec-0x3cc4c OnOK 超期丢弃：快照非空且 now>=deadline →
    // DiscardCaptureEpoch+丢弃 resolve null（A5 批次10 面）
    if (!result_.IsNull() && std::chrono::steady_clock::now() >= deadline_) {
      Napi::Value ev = result_.As<Napi::Object>().Get("capture_epoch");
      if (ev.IsNumber()) DiscardCaptureEpoch(pid_, (uint64_t)ev.As<Napi::Number>().DoubleValue());
      result_ = Env().Null();
    }
  }
  void OnError(const Napi::Error &) override { result_ = Env().Null(); }

 private:
  Napi::Promise::Deferred deferred_;
  int32_t pid_ = 0;
  std::string bundle_;
  std::chrono::steady_clock::time_point deadline_{};
  uint32_t flags_ = 0;
  std::shared_ptr<AxCaptureDiagnosticState> diag_;
  std::unique_ptr<AxCaptureSnapshotData> snapshot_;  // [S] 官方 snapshot ptr@+0xc0（kuaizhao15 unique_ptr 形对齐）
  Napi::Value result_;
};
Napi::Value CaptureAppAsync(const Napi::CallbackInfo &info) {
  // [S+二进制] A5 批次10 全参数面+准入面复刻（官方 CaptureAppAsync
  // 0xb79c-0xbca8 反汇编）。
  Napi::Env env = info.Env();
  auto deferred = Napi::Promise::Deferred::New(env);
  // [S][gongren-batch14] 官方 CaptureAppAsync(...)::$_0::operator()() const
  //（0x3bc78，392B）：各早退门的 resolve-null λ（create_promise+resolve null）——
  // 旧稿内联 resolve 形态差，本批 λ 化（函数首 λ=$0 序；值面同 resolve null）。
  auto resolveNull = [&deferred, env]() { deferred.Resolve(env.Null()); };
  // [S] info[0] 必须 number（0xb7ec typeof）；否则官方 λ 早退。
  if (info.Length() < 1 || !info[0].IsNumber()) { resolveNull(); return deferred.Promise(); }
  if (!AxTrustedNoPrompt()) { resolveNull(); return deferred.Promise(); }  // [批次25 axgate25] [E] 未授权态官方 resolve null
  const int32_t pid = info[0].As<Napi::Number>().Int32Value();
  // [S] info[1]=bundle 串位（0xb968-0xbba8）：present 且非 undefined/null →
  // 必须 IsString（0xbb7c），非串走 0xbc68 lambda resolve null（非
  // TypeError）；Utf8Value→std::string 移交 worker（旧实现误把 info[1]
  // 当 windowId——官方 sync 面才是 info[1]=wid）。
  std::string bundle;
  if (info.Length() >= 2 && !info[1].IsUndefined() && !info[1].IsNull()) {
    if (!info[1].IsString()) { resolveNull(); return deferred.Promise(); }
    bundle = info[1].As<Napi::String>().Utf8Value();
  }
  // [S] info[2]=windowId（0xb9b8-0xbca8）：present 且非 undefined/null →
  // 必须 number；有限+>0（0xbc94 fcmp #0.0 b.ls 拒 0/负）+整数（frintm==d）
  // +≤4294967295.9375（0x41EFFFFFFFFE00000 位型，b.gt 拒）→fcvtzu；任一
  // 不过走 0xbc0c lambda resolve null。
  uint32_t reqWid = 0;
  if (info.Length() >= 3 && !info[2].IsUndefined() && !info[2].IsNull()) {
    if (!info[2].IsNumber()) { resolveNull(); return deferred.Promise(); }
    const double d = info[2].As<Napi::Number>().DoubleValue();
    if (!(d == d) || d <= 0.0 || std::floor(d) != d || d > 4294967295.9375) {
      deferred.Resolve(env.Null());
      return deferred.Promise();
    }
    reqWid = (uint32_t)d;
  }
  // [S] 在途准入门（0xba04-0xba48）：全局 u64 原子计数（官方 0xbb000+0xe60）
  // >15 即早退（b.hi→lambda resolve null）；CAS 自增；worker 析构 0xca44
  // 原子减一。本重建同步链在途恒 ≤1（计数无行为面），按官方形态承载。
  static std::atomic<uint64_t> g_captureAdmission{0};
  uint64_t adm = g_captureAdmission.load(std::memory_order_relaxed);
  if (adm > 15) { resolveNull(); return deferred.Promise(); }
  while (!g_captureAdmission.compare_exchange_weak(adm, adm + 1,
                                                   std::memory_order_relaxed)) {
    if (adm > 15) { resolveNull(); return deferred.Promise(); }
  }
  struct DroraAdmissionTicket {
    std::atomic<uint64_t> &c;
    ~DroraAdmissionTicket() { c.fetch_sub(1, std::memory_order_relaxed); }
  } admissionTicket{g_captureAdmission};  // [S] worker D1 0xca44 减一
  // [S] deadline=now+12s（0xba18 同款 0x2CB417800ns）——Begin 诊断/采集/
  // OnOK 超期判定共用（本重建 BuildCaptureApp 内部自算 12s，外层闸以入口
  // 时刻为基准，毫秒级偏差不影响超期形态）。
  const auto deadline = std::chrono::steady_clock::now() + std::chrono::seconds(12);
  // [S+二进制] 杂散收口 S4：诊断生命周期接线（官方 CaptureAppAsync 0xba98
  // BeginCaptureDiagnostic(pid, windowId, deadline) 先于 worker 创建；worker
  // Execute 入口 phase=1 worker_started（0x3cb4c-0x3cb6c，TLV 挂载 0x3cb48-
  // 0x3cb60）；完成/分配失败 EndCaptureDiagnostic（0x3ca28/0xbc18）从表移除）。
  // 本重建同步 resolve：Begin→TLV 挂载→phase=1→BuildCaptureApp→End→TLV
  // 卸载→resolve——promise resolve 后查询恒 null 与官方一致（官方异步 worker
  // 存活窗口内可查非 null，见 stray-closeup.md 限制）。
  auto diag = BeginCaptureDiagnostic(pid, reqWid, deadline);
  g_active_capture_diagnostic = diag;
  // [S] micro-stray S6：官方 worker 创建=operator new(std::nothrow)（U 符号
  // __ZnwmRKSt9nothrow_t/__ZSt7nothrow 16 站点族之 CaptureAppAsync 侧）；分配
  // 失败（0xbc18）→ EndCaptureDiagnostic + 计数减 + resolve null。本重建同步链
  // 以 nothrow 工作项承载同款分配契约（trivial POD，失败面不可构造 [I]）。
  struct DroraCaptureWorkItem {
    int32_t pid;
    uint32_t wid;
    std::string bundle;
  } *work = new (std::nothrow) DroraCaptureWorkItem{pid, reqWid, std::move(bundle)};
  if (work == nullptr) {  // [S] 0xbc18 分配失败面
    EndCaptureDiagnostic(diag);
    g_active_capture_diagnostic = nullptr;
    deferred.Resolve(env.Null());
    return deferred.Promise();
  }
  // [S][gongren-batch14] 官方 CaptureAppWorker（0xbb08 构造点）类级重建：成员布局
  // ctor@0x3c4dc（[T] 逐偏移）——pid(int)@+0x80/bundle string@+0x88/deadline@+0xa0/
  // flags(uint)@+0xa8（windowId 载荷 [I]）/diag shared_ptr@+0xb0/snapshot ptr@+0xc0。
  // Execute@0x3cb24：autoreleasepool → phase=1（TLV diag，0x3cb48-0x3cb6c）→
  // CollectCaptureAppSnapshot(pid,bundle,deadline,flags)（kuaizhao 域移交）——本仓
  // BuildCaptureApp 同步承载（采集/序列化交织=C1 §四 4a 登记形态差）。
  // OnOK@0x3cbc8：now<deadline 且快照非空 → CaptureSnapshotToNapi（kuaizhao 域）→
  // resolve；超期 → DiscardCaptureEpoch+resolve null（A5 批次10 面）。
  // 驱动形态：同步直驱（本仓既有登记等价面——同步 resolve，promise resolve 后
  // 诊断查询恒 null）；官方异步 worker 存活窗口差异维持 stray-closeup.md 登记。
  Napi::Value result;
  {
    CaptureAppWorker worker(env, work->pid, work->bundle, deadline, diag, work->wid);
    worker.Execute();
    worker.OnOK();
    result = worker.TakeResult();
  }
  delete work;
  EndCaptureDiagnostic(diag);
  g_active_capture_diagnostic = nullptr;
  deferred.Resolve(result);
  return deferred.Promise();
}
Napi::Value CaptureAppDiagnostic(const Napi::CallbackInfo &info) {
  // [S+二进制] 杂散收口 S4：官方 CaptureAppDiagnostic 0xbdd8 全量复刻：
  // argv[0] 必须 number（argc==0/非 number/napi 失败 → null）；数值卫兵：有限、
  // >0、≤2147483647.9375（0x41dfffffffffc000 位型）、floor 相等 → int32 pid；
  // 第二参可选：undefined/null → 0，否则必须 number（非 number → null）+同款
  // 卫兵（上限 18446744069414584320.0=2^64-2^32 位型）→ uint32 windowId；
  // key=windowId|pid<<32 查全局表，miss → null；命中 7 键序列化（0xc254-0xc3ec）：
  // pid / window_id（int32；0 → null 键值）/ phase（AxCapturePhaseName）/
  // last_ax_operation（AxCaptureOperationName）/ nodes_visited / elapsed_ms
  //（(now-started)ns÷1e6，负截 0——官方 smulh magic 0x431bde82d7b634db 链+bic）/
  // deadline_exceeded（now>=deadline）。
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !info[0].IsNumber()) return env.Null();
  if (!AxTrustedNoPrompt()) return env.Null();  // [批次25 axgate25] [E] 未授权态官方 null
  const double d = info[0].As<Napi::Number>().DoubleValue();
  if (!(d == d) || d <= 0.0 || d > 2147483647.9375 || std::floor(d) != d)
    return env.Null();  // [S] NaN/≤0/越界/非整数门（0xbfcc-0xbff0）
  const int32_t pid = (int32_t)d;
  uint32_t windowId = 0;
  if (info.Length() >= 2 && !info[1].IsUndefined() && !info[1].IsNull()) {
    if (!info[1].IsNumber()) return env.Null();  // [S] 0xc234 非 number → null
    const double d2 = info[1].As<Napi::Number>().DoubleValue();
    if (!(d2 == d2) || d2 <= 0.0 || d2 > 18446744069414584320.0 || std::floor(d2) != d2)
      return env.Null();  // [S] 0xc2c8-0xc2ec
    windowId = (uint32_t)d2;  // [S] fcvtzu w19
  }
  std::shared_ptr<AxCaptureDiagnosticState> st;
  {
    const uint64_t key = (uint64_t)(uint32_t)pid << 32 | (uint64_t)windowId;
    std::lock_guard<std::mutex> lock(g_axDiagMutex);
    const auto it = g_axDiagTable.find(key);
    if (it == g_axDiagTable.end()) return env.Null();  // [S] miss → null（0xc170）
    st = it->second;
  }
  const int64_t nowNs = std::chrono::duration_cast<std::chrono::nanoseconds>(
      std::chrono::steady_clock::now().time_since_epoch()).count();
  Napi::Object o = Napi::Object::New(env);
  o.Set("pid", (double)((double)st->pid));
  if (st->windowId != 0) o.Set("window_id", (double)((double)(uint32_t)st->windowId));
  else o.Set("window_id", env.Null());  // [S] 0x2c2b4 cbz → Null
  o.Set("phase", Napi::String::New(env, AxCapturePhaseName((AxCapturePhase)st->phase)));  // [S] 0xc318（[b21-f3-A'1] 枚举形参适配 cast）
  o.Set("last_ax_operation", Napi::String::New(env, AxCaptureOperationName((AxCaptureOperation)st->lastOperation)));  // [S] 0xc33c-0xc35c（[b21-f3-B1] 枚举形参适配 cast）
  o.Set("nodes_visited", (double)((double)(uint32_t)st->nodesVisited));
  const int64_t elapsedNs = nowNs - st->startedNs;
  o.Set("elapsed_ms", (double)(elapsedNs > 0 ? (double)elapsedNs / 1e6 : 0.0));
  o.Set("deadline_exceeded", Napi::Boolean::New(env, nowNs >= st->deadlineNs));
  return o;
}
// [批次 pip-methods-final] 官方 CaptureWindowImage worker（0x14c38 起；Execute 段
// 0x14d80-0x14e60）同步形态复刻：argc<3 → quality=0.6（[S] 立即数
// 0x3fe3333333333333）；format=arg1 Utf8Value（缺省空串→EncodeImageData png 分支
// [S] misc-review 0x2b00c 族）；主路径=惰性 dlsym CGWindowListCreateImage（官方
// __cxa_guard 0x14f80 + dlsym 0x14f94；CGRectNull+option 0x8 kCGWindowListOption
// IncludingWindow+imageOption 1 kCGWindowImageBoundsIgnoreFraming 0x14dc8）；
// 符号缺失（未来 macOS 移除）或返 null（本机无 TCC 屏录授权）→
// CaptureWindowImageViaSC(windowId,5.0,0,"",&rect)（[E] 0x14e04 调用参数逐个：
// fmov d0,#5.0/w1=0/空串/nullptr lease）→ EncodeImageData→EncodedImageToNapi
// （A3 批 [S] 0x14e6c：成功={format,data} 对象；失败/encode 超限=null）。探针
//（2026-11-21 双 addon 8 形态）：垃圾参/不存在 wid 全 null 无 TypeError——参数面
// 从宽（非 number wid→0→两链皆 null）。[I] 成功分支（自属窗）本机不可观测对照。
// [S] A3 批官方 EncodedImageData（0x2b00c sret 布局）：bool ok@0x00 +
// std::string format@0x08 + std::string data@0x20（析构 0x2b4d8 双 string）。
struct EncodedImageData {
  bool ok = false;
  std::string format;  // "png" | "jpeg"（0x2b2f8 csel）
  std::string data;    // base64
};
static EncodedImageData EncodeImageData(CGImageRef image, const std::string &format,
                                        double quality);  // 前向（misc-review 段定义）
static Napi::Value EncodedImageToNapi(Napi::Env env, const EncodedImageData &d);
static Napi::Value EncodeImage(Napi::Env env, CGImageRef image, const std::string &format,
                               double quality);
// [S][gongren-batch14] 官方 (anonymous namespace)::WorkerAdmissionLease——verified
// capture 准入令牌（captureWindowImageVerifiedAsync 入口 0x157b4-0x15818 构造：
// 0xbbe68 全局门+0xee6b 标志族 → shared_ptr<WorkerAdmissionLease>(new ...) 0x4310c
// C1/100B 形；经 VWCWorker ctor 参移入 worker+0xc8 → CaptureWindowImageViaSCE 参
// → WaitState+0xb0 槽）。两探针调用点均 null 入参 [I]（sck-frame-stream 登记），
// 本仓同 null 传递；字段语义未溯（[I]——admission 计数族），最小承载。
// [S][jiaodian-batch15] 官方 admission 令牌构造逐指令（0x157f4-0x15818）：
// __ZnwmRKSt9nothrow_t(w0=#0x10=16B) → cbz null → str x20,[x1]（x20=&0xbbe68
// 全局门）→ strb wzr,[x1,#0x8] → bl shared_ptr<WAL>(T*)@0x4310c（100B，异常
// 清理件=unique_ptr<WAL>::~unique_ptr@0x432f4 outline 发射）。布局 16B：
// +0x0 门指针位面、+0x8 bool 字节；字段消费面未溯（[I]），仅位面承载。
static std::atomic<uint64_t> g_walAdmissionGate{0};  // [I] 官方 0xbbe68 CAS 门（限 2 并发，jiaodian-batch15 起接 fetch_add 位面）
struct WorkerAdmissionLease {
  void *gate = nullptr;  // [I] 官方 +0x0=&0xbbe68（存址位面，消费未溯）
  bool flag = false;     // [I] 官方 +0x8 构造置 0
};
}  // namespace（jiaodian-batch15 临时闭合——std 成员特化 enclosing ns 规则；
   // 匿名 ns 多次开合同一 ns，下方重开后续声明不受影响）
// [S][jiaodian-batch15] 显式特化强制发射：官方 unique_ptr<WAL>::~unique_ptr()
// @0x432f4（120B）——官方 shared_ptr raw ctor@0x4310c 的 landing pad 清理件
//（0x4315c-0x4316c bl，栈槽 unique_ptr 形；本 SDK raw ctor 实现已去 RAII 形该
// 清理面不可达，hold 站 dtor 亦被 -O3 内联消隐）。特化体=主实现 reset() 值面
// 等价，mangled 同实例名；noinline+used 独立发射。特化必须先于首次实例化使用
//（[temp.expl.spec]/6——置于本类型唯一 use 站 VerifyAsync hold 之前；晚置
// clang 静默走主模板内联，沙箱实测 0 发射）。
template <>
__attribute__((noinline, used))
std::unique_ptr<WorkerAdmissionLease, std::default_delete<WorkerAdmissionLease>>::~unique_ptr() {
  reset();
}
namespace {  // （jiaodian-batch15 重开——匿名 ns 合并同体）
// [dengdai-batch16] 捕获等待域（WindowCaptureWaitState/VerifiedWindowWaitState
// 四块宿主+专属支持面）迁往 ARC TU src/ax_native_mac_waitstate_arc.mm
//（-fobjc-arc 编译——官方 ea8_32w/s 捕获形态+a 旗在 MRC 声明级不可达（批次15
// 36 枚旗门先例），本域以独立 TU 破门；主 .mm 保持 MRC 与 631-error 迁移面不动）。
// 调用面以同名宏桥接（零新函数符号）：桥本体=extern "C" 数据符号，在 ARC TU
// 定义（数据符号不入 canon t/T 口径）。
extern "C" extern void *_dengdai_waitstate_bridge[2];
#define CaptureWindowImageViaSC(windowId, timeoutSeconds, pid, bundle, lease, outRect) \
  ((CGImageRef (*)(uint32_t, double, int32_t, std::string, \
                   std::shared_ptr<WorkerAdmissionLease>, CGRect *)) \
   _dengdai_waitstate_bridge[0])((windowId), (timeoutSeconds), (pid), (bundle), (lease), \
                                 (outRect))
Napi::Value CaptureWindowImage(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  uint32_t windowId = 0;
  if (info.Length() >= 1 && info[0].IsNumber()) {
    const double d = info[0].As<Napi::Number>().DoubleValue();
    if (d == d && d >= 0.0 && d < 4294967296.0) windowId = (uint32_t)d;  // [I] 截断窗从宽
  }
  std::string format = "png";  // [S] A3 批 0x14c18-0x14c28：缺省 SSO 串 "png"
  if (info.Length() >= 2 && info[1].IsString())
    format = info[1].As<Napi::String>().Utf8Value();
  double quality = 0.6;  // [批次25 jpegq25] [S] 0x14d90-0x14d98 立即数 0x3fe3333333333333 = 0.6（旧稿 0.55 誊错）
  if (info.Length() >= 3 && info[2].IsNumber())
    quality = info[2].As<Napi::Number>().DoubleValue();
  static CGImageRef (*cgWindowListCreateImage)(CGRect, CGWindowListOption, CGWindowID,
                                               CGWindowImageOption) = nullptr;
  static bool cgResolved = false;  // [E] __cxa_guard 惰性解析同构（0x14f88）
  if (!cgResolved) {
    cgResolved = true;
    cgWindowListCreateImage =
        (CGImageRef (*)(CGRect, CGWindowListOption, CGWindowID, CGWindowImageOption))dlsym(
            RTLD_DEFAULT, "CGWindowListCreateImage");
  }
  CGImageRef image = nullptr;
  if (cgWindowListCreateImage != nullptr)
    image = cgWindowListCreateImage(CGRectNull, kCGWindowListOptionIncludingWindow,
                                    (CGWindowID)windowId, kCGWindowImageBoundsIgnoreFraming);
  if (image == nullptr) {
    CGRect rect = CGRectNull;
    image = CaptureWindowImageViaSC(windowId, 5.0, 0, std::string(), nullptr, &rect);  // [E] 0x14e04（lease=null [I]）
  }
  if (image == nullptr) return env.Null();  // [S] 0x14ec0 napi_get_null
  // [S] A3 批 0x14e50-0x14e6c：EncodeImageData→EncodedImageToNapi——成功=
  // {format:"png"|"jpeg", data:"<base64>"} 对象；ok=false（含 12MiB 超限）=null。
  // 旧实现折叠为 base64 字符串=形态差（成功分支 TCC 内，探针环境双侧恒 null 故
  // 历史对照未暴露）。
  const EncodedImageData encoded = EncodeImageData(image, format, quality);
  const Napi::Value out = EncodedImageToNapi(env, encoded);
  CGImageRelease(image);
  return out;
}
Napi::Value CaptureWindowImageVerified(const Napi::CallbackInfo &info) {
  // [S] A3 批官方 CaptureWindowImageVerified@0x150f4：入口无条件 napi_get_null
  // （无参数域）——null 桩即官方全量形态。
  (void)info;
  return info.Env().Null();
}
// [S][gongren-batch14] 官方 (anonymous namespace)::VerifiedWindowCaptureWorker 类级
// 重建（A3 批登记移交项收口）。布局（ctor@0x43170 ldr/str 反推，[T] 逐偏移）：
//   +0x00 vtable / +0x68 env / +0x70..0x77 deferred（AsyncWorker 基类面）
//   +0x80 windowId(w) / +0x84 pid(w)
//   +0x88..0x9f expectedBundle string / +0xa0..0xb7 presentation string
//   +0xb8 scale(double) / +0xc0 deadline(time_point i64)
//   +0xc8..0xd7 lease shared_ptr<WorkerAdmissionLease>（移入）
//   +0xe0 encoded.ok(u8) / +0xe8..0xff encoded.format string / +0x100..0x117 encoded.data
//   +0x118..0x137 rect CGRect（ctor 写 CGRectNull 0x43294）
// Execute@0x43504（536B）：autoreleasepool → remaining=deadline-now ≤0 → 零事件 →
// CaptureWindowImageViaSCE(windowId, remaining/1e9, pid, expectedBundle 副本,
// lease 副本, &rect)（0x43594）→ now<deadline 且 image 非空 → EncodeImageData
// （image, presentation, scale）（0x435e4）→ encoded 移入 → CGImageRelease+清槽
// （0x436cc-0x436d4）。
// OnOK@0x4371c（1784B）：now<deadline 且 encoded.ok 且 rect 非 Null →
// EncodedImageToNapi → IsObject → bounds=[x,y,w,h] 四元素数组 napi_set_element×4
// （0x43864-0x43b44）→ v.Set("bounds",arr)（0x43c70）→ resolve(v)；否则 resolve
// null（0x43770 napi_get_null）。
// 入口 0x1519c（本函数）：argc≥3 且 arg0/1/2 number、arg3 string（0x15398 cmp#4）
// 全过才建 worker；任一校验失败=ResolvedNullPromise。admission 门 0x157b4
// （0xbbe68 全局+0xee6b 标志族）→ shared_ptr<WorkerAdmissionLease>(new)（0x15818
// C1 形）→ worker ctor（0x158ac）。探针环境无 TCC：SCK 取流空窗 → worker 链
// 恒 resolve(null)（A3 [E] 面维持）。
class VerifiedWindowCaptureWorker : public Napi::AsyncWorker {
 public:
  __attribute__((used)) VerifiedWindowCaptureWorker(
      Napi::Env env, uint32_t windowId, int32_t pid, std::string expectedBundle,
      std::string presentation, double scale,
      std::chrono::steady_clock::time_point deadline,
      std::shared_ptr<WorkerAdmissionLease> lease)
      : Napi::AsyncWorker(env), deferred_(Napi::Promise::Deferred::New(env)),
        windowId_(windowId), pid_(pid), expectedBundle_(std::move(expectedBundle)),
        presentation_(std::move(presentation)), scale_(scale), deadline_(deadline),
        lease_(std::move(lease)), rect_(CGRectNull) {}
  Napi::Value Promise() { return deferred_.Promise(); }
  void Execute() override {
    @autoreleasepool {
      // [S] 0x43528-0x43534：remaining=deadline-now ≤0 → 零事件返回
      const auto now = std::chrono::steady_clock::now();
      const auto remainingNs =
          std::chrono::duration_cast<std::chrono::nanoseconds>(deadline_ - now).count();
      if (remainingNs <= 0) return;
      const double timeoutSeconds = (double)remainingNs / 1e9;  // [S] 0x4356c fdiv
      // [S] 0x43594：expectedBundle/lease 均为副本入参（块外栈拷贝后传值）
      image_ = CaptureWindowImageViaSC(windowId_, timeoutSeconds, pid_, expectedBundle_,
                                       lease_, &rect_);
      // [S] 0x435bc-0x435d0：now<deadline 且 image 非空 → 编码
      if (image_ != nullptr && std::chrono::steady_clock::now() < deadline_) {
        encoded_ = EncodeImageData(image_, presentation_, scale_);  // [S] 0x435e4
      }
      // [S] 0x436cc-0x436d4：CGImageRelease+槽清零
      if (image_ != nullptr) CGImageRelease(image_);
      image_ = nullptr;
    }
  }
  void OnOK() override {
    Napi::Env env = Env();
    // [S] 0x43734-0x43760：deadline/encoded.ok/rect 非 Null 三门
    if (std::chrono::steady_clock::now() >= deadline_ || !encoded_.ok ||
        CGRectIsNull(rect_)) {
      deferred_.Resolve(env.Null());  // [S] 0x43770
      return;
    }
    Napi::Value v = EncodedImageToNapi(env, encoded_);  // [S] 0x43840
    if (!v.IsObject()) {  // [S] 0x4384c tbz → 0x43920 null resolve
      deferred_.Resolve(env.Null());
      return;
    }
    // [S] 0x43864-0x43b44：bounds 四元素数组 + v.Set("bounds")
    Napi::Array arr = Napi::Array::New(env, 4);
    arr[(uint32_t)0] = Napi::Number::New(env, rect_.origin.x);
    arr[(uint32_t)1] = Napi::Number::New(env, rect_.origin.y);
    arr[(uint32_t)2] = Napi::Number::New(env, rect_.size.width);
    arr[(uint32_t)3] = Napi::Number::New(env, rect_.size.height);
    v.As<Napi::Object>().Set("bounds", arr);  // [S] 0x43c70 "bounds"
    deferred_.Resolve(v);
  }
  void OnError(const Napi::Error &) override {
    deferred_.Resolve(Env().Null());  // [S] worker 失败面 resolve null（A3 批 [E]）
  }

 private:
  Napi::Promise::Deferred deferred_;
  uint32_t windowId_ = 0;
  int32_t pid_ = 0;
  std::string expectedBundle_;
  std::string presentation_;
  double scale_ = 0;
  std::chrono::steady_clock::time_point deadline_{};
  std::shared_ptr<WorkerAdmissionLease> lease_;
  EncodedImageData encoded_{false, std::string(), std::string()};
  CGRect rect_ = CGRectNull;
  CGImageRef image_ = nullptr;
};
// [S][jiaodian-batch15] ResolvedNullPromise(Napi::Env)@0x42f90（380B）逐指令：
// Deferred::New（napi_create_promise 0x42fb4）→ resolve(null)（napi_get_null_value
// 0x94908 + napi_resolve_deferred 0x94a04——0x43044 mov x2,#0 null 位）；napi 调用
// 失败面 Error::New+Throw（0x42fc4/0x4300c）。官方 admission 段 0x157e0 bl 消费；
// 旧内联形态（Deferred::New+Resolve(env.Null()) 两站）提升为官方独立函数面。
static Napi::Value ResolvedNullPromise(Napi::Env env) {
  auto deferred = Napi::Promise::Deferred::New(env);
  deferred.Resolve(env.Null());
  return deferred.Promise();
}
Napi::Value CaptureWindowImageVerifiedAsync(const Napi::CallbackInfo &info) {
  // [S] A3 批官方 0x1519c：argc≥3 且 arg0/1/2 typeof=number、arg3 typeof=string
  // （0x15398 cmp#4）全过才建 VerifiedWindowCaptureWorker；任一校验失败=
  // ResolvedNullPromise。探针环境无 TCC → worker 链恒 resolve(null)（[E] 面维持）。
  // 参数面（[I] 位序）：windowId/pid/scale 三 number + format string（presentation
  // 缺省 "png" 同步面族；超时 5s=CaptureWindowImageViaSC 缺省界）。
  Napi::Env env = info.Env();
  if (info.Length() < 3 || !info[0].IsNumber() || !info[1].IsNumber() ||
      !info[2].IsNumber() || (info.Length() >= 4 && !info[3].IsString())) {
    // [jiaodian-batch15] 官方 0x153xx 校验失败同走 ResolvedNullPromise@0x42f90
    return ResolvedNullPromise(env);
  }
  const uint32_t windowId = (uint32_t)info[0].As<Napi::Number>().DoubleValue();
  const int32_t pid = info[1].As<Napi::Number>().Int32Value();
  const double scale = info[2].As<Napi::Number>().DoubleValue();
  std::string presentation = "png";
  if (info.Length() >= 4) presentation = info[3].As<Napi::String>().Utf8Value();
  // [S] 0x157b4-0x15818：admission 令牌——官方 new (std::nothrow) WorkerAdmissionLease
  // [jiaodian-batch15] 16B（gate=&门/flag=0）后以裸指针构造 shared_ptr（0x15818 bl
  // shared_ptr<WAL>(T*)@0x4310c；控制块 __znwm(0x20) 异常路径落地
  // unique_ptr<WAL>::~unique_ptr@0x432f4）；nothrow null 同传（cbz 0x15808 直构）。
  // [jiaodian-batch15] 官方 raw-ctor 路径证据链回写：0x15818 bl shared_ptr<WAL>(T*)
  // @0x4310c（landing pad 0x4315c-0x4316c bl unique_ptr<WAL>::~unique_ptr@0x432f4——
  // libc++ raw ctor 内部 unwind 清理件）；控制块 __shared_ptr_pointer deleter 型=
  // shared_ptr<WAL>::__shared_ptr_default_delete（nm 0x4336c/0x43370/0x43384/0x433d4
  // 四枚在位实证——unique_ptr&& 转换形态 deleter=default_delete 型经实验证伪已回退）。
  // 本站 pragma optimize off：官方 0x1519c-0x15954 大函数上下文使 raw ctor 控制块
  // 分配不可内联而独立发射；本仓 VerifyAsync 体量小、-O3 全内联致 0x4310c/0x432f4
  // 两实例消隐，pragma 局部复刻官方外联决策（仅本函数，不注水不重复代码）。
  // [S][jiaodian-batch15] admission 段官方逐指令还原（0x15794-0x15818）：
  // ① CAS 限流门（0x15798-0x157dc）：门值>1（0x157a0 cmp x8,#1+b.hi）或
  //    fetch_add 后 ≥2（0x157d8 cmp #2/b.lo 循环界）→ ResolvedNullPromise
  //    （0x157e0-0x157f0）——verified capture 并发上限 2；
  // ② new(std::nothrow) WAL{gate=&门, flag=0}（0x157f4-0x15810，16B）；
  // ③ shared_ptr<WAL>(T*) raw-ctor（0x15818 bl @0x4310c；控制块 deleter 型=
  //    __shared_ptr_default_delete——nm 0x4336c 族）；官方 raw ctor 内部
  //    unique_ptr RAII hold（landing pad 0x4315c-0x4316c bl unique_ptr dtor
  //    @0x432f4）以调用站 hold 复刻：构造抛异常 → hold 析构 delete fresh
  //    （官方 unwind 同语义），正常 → release 移交。
  uint64_t expected = g_walAdmissionGate.load(std::memory_order_relaxed);
  if (expected > 1) return ResolvedNullPromise(env);  // [S] 0x157a4
  while (!g_walAdmissionGate.compare_exchange_weak(
      expected, expected + 1, std::memory_order_relaxed)) {
    if (expected >= 2) return ResolvedNullPromise(env);  // [S] 0x157d8
  }
  WorkerAdmissionLease *fresh = new (std::nothrow) WorkerAdmissionLease();
  if (fresh != nullptr) {
    fresh->gate = &g_walAdmissionGate;
    fresh->flag = false;
  }
  std::unique_ptr<WorkerAdmissionLease> hold(fresh);  // [S] 官方 raw ctor 内 RAII 形
  std::shared_ptr<WorkerAdmissionLease> lease(fresh);
  (void)hold.release();
  auto *worker = new VerifiedWindowCaptureWorker(
      env, windowId, pid, std::string(), std::move(presentation), scale,
      std::chrono::steady_clock::now() + std::chrono::seconds(5), std::move(lease));
  worker->Queue();
  return worker->Promise();
}

// readElement：[S] 官方 ReadElement@0xcf20 复刻。入口序：参数非 string→null
// （[E] readElement(123)/readElement()/readElement("") 实测均返回 null 非抛错）；
// 句柄表 miss→null（[E] axh-99999→null）；AXRole 读失败→null（0xd108 tbz→
// 0xd238 get_null）。随后官方副作用块（0xd120-0xd170：AXUIElementGetPid→
// CreateApplication→读 AXFocusedUIElement→类型检查 AXUIElementGetTypeID→释放，
// 结果不进载荷，用于远端属性同步预热），最后走 BuildElement
// （官方 BuildElement w4=0 无 children 路径，deadline=now+5s 仅树模式使用）。
// [T] CopyAppFocusedElement@0x316d8（116B）：AXFocusedUIElement 读 + 类型门
//（AXUIElementGetTypeID）→ 返回（ReadElement 0xd120-0xd170 预热块承载；
// 结果不进载荷，用于远端属性同步预热）。
__attribute__((noinline)) static AXUIElementRef CopyAppFocusedElement(AXUIElementRef app) {
  if (app == nullptr) return nullptr;
  CFTypeRef focused = nullptr;
  if (AxCopyAttr(app, kAXFocusedUIElementAttribute, (CFTypeRef *)&focused) && focused != nullptr &&
      CFGetTypeID(focused) == AXUIElementGetTypeID())
    return (AXUIElementRef)focused;  // 调用方释放
  if (focused != nullptr) CFRelease(focused);
  return nullptr;
}
// [批次25 axread25] [S] 0xd0d4：句柄表条目 pid（官方 find 命中后 ldr w21,[node+0x30]）；
// 表项在 ResolveRef 与本读之间不会消失（deadline 恒 max，过期清理恒空转）。
static int32_t AxEntryPidOf(const Napi::Value &ref) {
  const std::string key = ref.As<Napi::String>().Utf8Value();
  std::lock_guard<std::mutex> lock(g_axRefLock);
  const auto it = g_axRefMap.find(key);
  return it != g_axRefMap.end() ? it->second.pid : 0;
}
Napi::Value ReadElement(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !info[0].IsString()) return env.Null();  // [E] 非 string→null
  // [kuaizhao15] 官方形 ResolveRef（0x42a00）承载（argv/typeof/find 三门同源；
  // 行为等价见函数头注）。
  RetainedAxElement axRef;
  if (!ResolveRef(info, axRef)) return env.Null();  // [E] 未注册/越界 ref→null
  AXUIElementRef el = axRef.element;
  // [批次25 axread25] [S] 0xd0d4 ldr w21,[entry+0x30]：pid 取句柄表 Entry.pid（非
  // AXUIElementGetPid(el) 现查）——作 BuildElement 第 3 参（ownerPid 来源）与焦点元素
  // 预热的 CreateApplication 实参。
  const int32_t pid = AxEntryPidOf(info[0]);
  const std::string ref = info[0].As<Napi::String>().Utf8Value();  // 回传原 ref（BuildElement 第 6 参）
  std::string s;
  if (!CopyStringAttr(el, kAXRoleAttribute, s)) return env.Null();  // [S] role 失败→null
  // [批次25 axread25] [S] 0xd11c-0xd178 预热块：CreateApplication(pid)（null 跳过读）→ 读
  // "AXFocusedUIElement" → 类型门 AXUIElementGetTypeID（异型释放置空）→ 焦点元素作为第 8
  // 参传 BuildElement（官方 BuildElement 体内不读 x7）→ 返回后释放（0xd1a8-0xd1b4）→
  // app 元素释放（0xd1bc）。deadline=now+0x100002A05F200ns（0xd178-0xd190 逐位；注册
  // 计数为 1 时 BuildElement 不读 deadline）。旧稿：GetPid 现查 + pid>0 门 + 预热后
  // 立即释放 + now+5s。
  AXUIElementRef app = AXUIElementCreateApplication(pid);
  AXUIElementRef focusedEl = app != nullptr ? CopyAppFocusedElement(app) : nullptr;
  Napi::Object result = BuildElement(
      env, el, pid, nullptr, 0, ref,
      std::chrono::steady_clock::now() + std::chrono::nanoseconds(0x100002A05F200LL), focusedEl);
  if (focusedEl != nullptr) CFRelease(focusedEl);
  if (app != nullptr) CFRelease(app);
  return result;
}
static const char *AxErrName(AXError e) {
  switch (e) {
    case kAXErrorSuccess: return nullptr;
    case kAXErrorFailure: return "failure";
    case kAXErrorIllegalArgument: return "illegal_argument";
    case kAXErrorInvalidUIElement: return "invalid_element";
    case kAXErrorInvalidUIElementObserver: return "invalid_observer";
    case kAXErrorCannotComplete: return "cannot_complete";
    case kAXErrorAttributeUnsupported: return "attribute_unsupported";
    case kAXErrorActionUnsupported: return "action_unsupported";
    case kAXErrorNotificationUnsupported: return "notification_unsupported";
    case kAXErrorNotImplemented: return "not_implemented";
    // [S] misc-review 批：官方表无 notification_registered/notification_not_registered
    // 两用例（0xa9e35 邻域 13 名+failure），两错误码走 default "failure"。
    case kAXErrorAPIDisabled: return "api_disabled";
    case kAXErrorNoValue: return "no_value";
    // [S] misc-review 批：官方表（strings 0xa9e35 邻域）逐字为 parameterized_unsupported
    case kAXErrorParameterizedAttributeUnsupported: return "parameterized_unsupported";
    // [S] misc-review 批：官方表逐字为 precision
    case kAXErrorNotEnoughPrecision: return "precision";
    default: return "failure";
  }
}
// [T] AxOutcome@0x2805c（Env, bool, AXError）：ok（vf_numberIi 0x280e4）+
// axError（错误名表 0x28154-0x28270：failure/illegal_argument/invalid_element/
// invalid_observer/no_value/action_unsupported/cannot_complete/
// parameterized_unsupported/notification_unsupported/not_implemented/
// attribute_unsupported/api_disabled/precision——AxErrName 同表）。
__attribute__((noinline)) static Napi::Object AxOutcome(Napi::Env env, bool ok, AXError e) {
  Napi::Object o = Napi::Object::New(env);
  o.Set("ok", Napi::Boolean::New(env, ok));
  const char *n = AxErrName(e);
  o.Set("axError", n == nullptr ? (Napi::Value)env.Null() : (Napi::Value)Napi::String::New(env, n));
  return o;
}
static Napi::Object AxResultObj(Napi::Env env, AXError e) {  // 旧面薄壳（调用点 5 处）
  return AxOutcome(env, e == kAXErrorSuccess, e);
}
// AxResultLenient 已退役（2026-11-21 ax-actions 批⑦）：该模式唯一依据为
// 2026-11-10 "AXGroup 设值/选择 attribute_unsupported→ok:true"（bf872a6c0，无留档
// 探针）；2026-11-21 受控 E2E 官方 setValue/selectText 同错误码实测 ok:false，
// 两调用点已改 AxResultObj。若解锁后真元素复验恢复宽容面，须以新证据重建。

// —— 5i-1 合成焦点守卫族（2026-11-20 焦点域批次，逐指令还原）——
// [S] 官方符号族（nm）：SyntheticFocusGuard::ctor@0x3edf4（int pid,
// PressFocusDiagnostics*）+ ctor 两 block_invoke@0x3f128/0x3f224 +
// FocusGuardRestoreFrontmost@0x3f334 + FrontmostPid@0x5aee4；
// 构造点：PerformAction@0x134f8（AXPress 诊断面）与 ClickElementAtPoint@0xeba0
//（elements 域消费，本仓由 performAction 接入）。
// 全局布局（__data 0xbb0e70 族字节核实）：+0x0 active 字节、+0x8 observer token、
// +0x48 generation 计数（uint64）；g_originalFrontmostPid 独立 int32@0xbbb00。
static int32_t g_guardOriginalFrontmostPid = -1;  // [S] block_invoke_2 尾写 -1 复位
static uint8_t g_guardActive = 0;                 // [S] 0xbb0e70 字节
static id g_guardObserver = nil;                  // [S] 0xbb0e78（MRC 手工持有）
static uint64_t g_guardGeneration = 0;            // [S] 0xbb0eb8 计数
// [S] LiveFrontmostPid@0x288d8 全函数（批次 7 micro-stray S1 补 Carbon 主路径，
// 官方双腿）：GetFrontProcess(&psn)（0x288f8）≠noErr → NSWorkspace 回落；==noErr →
// GetProcessPID(&psn,&pid)（0x2894c）≠noErr 或 pid≤0（0x28958 cmp/b.le）→ 同回落；
// 否则直返 Carbon pid（0x28960）。回落段=sharedWorkspace.frontmostApplication
// （0x28900-0x28978，retainAutoreleasedReturnValue 链；nil→0）。旧实现仅 NSWorkspace
// 单腿——U 符号 _GetFrontProcess/_GetProcessPID 按官方符号表补。常态下两腿同值
// （Carbon 前台 PSN 与 frontmostApplication 一致），[E] 差异面不可构造。
// [xuming-batch13] 官方三读分立取证：FrontmostPid@0x5aee4 与嵌套
// (anon)(anon)::ReadFrontmostPid@0x42d54 均为 NSWorkspace-only 同体（0x42d6c-
// 0x42d9c sharedWorkspace/frontmostApplication/processIdentifier 链）；
// LiveFrontmostPid@0x288d8=Carbon GetFrontProcess 主路径+NSWorkspace 回落。
// 本仓原将 LiveFrontmostPid 函数体置于嵌套 ReadFrontmostPid 名下（批次 7 复刻+
// C1 形态收敛的交叉承载），本批按官方分立：LiveFrontmostPid（单层匿名 ns，
// Carbon 双腿=旧 ReadFrontmostPid 体，消费面值不变）+ 嵌套 ReadFrontmostPid
// （NSWorkspace-only 官方同体；本仓消费面已走 LiveFrontmostPid，符号面保留）。
__attribute__((used))  // [b21-f1] 防 -O3 内联消隐（官方 0x288d8 独立发射在位）
static int32_t LiveFrontmostPid() {
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
  ProcessSerialNumber psn = {0, 0};
  int32_t carbonPid = 0;
  if (GetFrontProcess(&psn) == noErr &&           // [S] 0x288f8（cbz w0 → 主路径）
      GetProcessPID(&psn, &carbonPid) == noErr && // [S] 0x2894c（cbnz w0 → 回落）
      carbonPid > 0)                              // [S] 0x28958（b.le → 回落）
    return carbonPid;                             // [S] 0x28960 主路径直返
#pragma clang diagnostic pop
  @autoreleasepool {                              // [S] 0x28900 回落腿
    NSRunningApplication *front = NSWorkspace.sharedWorkspace.frontmostApplication;
    return front == nil ? 0 : front.processIdentifier;
  }
}
namespace {  // —— C1SYM12：官方 __ZN12_GLOBAL__N_112_GLOBAL__N_116ReadFrontmostPid 双层匿名 ns 形态 ——
__attribute__((used))  // xuming-batch13：官方嵌套 ReadFrontmostPid@0x42d54=NSWorkspace-only 同体（消费面走 LiveFrontmostPid；符号面保留官方形）
static int32_t ReadFrontmostPid() {
  @autoreleasepool {
    NSRunningApplication *front = NSWorkspace.sharedWorkspace.frontmostApplication;
    return front == nil ? 0 : front.processIdentifier;
  }
}
}  // namespace（S3c-ReadFrontmostPid-def）
// [xuming-batch13] 官方 PointToJs(Napi::Env, CGPoint)@0x5af58 形态（begin/end
// 焦点结果的 [x,y] 数组序列化共用件——原内联两处逐字相同）。
__attribute__((used))  // [b21-f1] 防 -O3 内联消隐（官方 0x5af58 独立发射在位——主 TU 原位回迁后与 bg 副本同名 join）
static Napi::Array PointToJs(Napi::Env env, CGPoint pt) {
  Napi::Array a = Napi::Array::New(env, 2);
  a[(uint32_t)0] = Napi::Number::New(env, pt.x);
  a[(uint32_t)1] = Napi::Number::New(env, pt.y);
  return a;
}
// [S] 批次 10 A2：FrontmostPid@0x5aee4（autoreleasepool+NSWorkspace
// frontmostApplication，nil→0）——BeginFocusLockedDetailed(0x5a7c8)/
// EndFocusLocked(0x5ad1c)/EnforceActiveState(0x5b03c 内联同型) 三消费点，
// 与 LiveFrontmostPid(0x288d8，Carbon GetFrontProcess 主路径) 分立。
__attribute__((used))  // xuming-batch13：防 -Os 内联消除定义；官方 FrontmostPid()@0x5aee4（NSWorkspace frontmostApplication，nil→0）
static int32_t FrontmostPid() {
  @autoreleasepool {
    NSRunningApplication *front = NSWorkspace.sharedWorkspace.frontmostApplication;
    return front == nil ? 0 : front.processIdentifier;  // [S] 0x5af40 mov w21,#0
  }
}
// [S] 批次 10 A2：CursorPoint@0x5af94——CGEventCreate(NULL)+CGEventGetLocation+
// CFRelease（null→CGPointZero 回落 0xb4008）；begin origCursor(0x5a7d0)与
// end liveCursor(0x5ad2c-0x5ad50)同源（CG 全局坐标，非 NSEvent 翻转近似）。
__attribute__((used))  // xuming-batch13：防 -Os 内联消除定义；官方 CursorPoint()@0x5af94 无参重载（与 NAPI CursorPoint(CallbackInfo) 并存=官方同款重载对）
static CGPoint CursorPoint() {  // xuming-batch13：官方 CursorPoint()@0x5af94 无参重载（与 NAPI CursorPoint(CallbackInfo) 并存=官方同款重载对）
  CGEventRef e = CGEventCreate(nullptr);
  if (e == nullptr) return CGPointZero;  // [S] 0x5afe0 回落
  const CGPoint pt = CGEventGetLocation(e);
  CFRelease(e);
  return pt;
}
// [S] FocusGuardRestoreFrontmost@0x3f334：origPid<1 直返；runningApplications
// 原序扫描命中 pid → activateWithOptions:0（x2=#0x0，非 IgnoringOtherApps）后 break。
namespace {  // —— C1SYM12：官方 __ZN12_GLOBAL__N_112_GLOBAL__N_126FocusGuardRestoreFrontmost 双层匿名 ns 形态 ——
static void FocusGuardRestoreFrontmost() {
  const int32_t orig = g_guardOriginalFrontmostPid;
  if (orig < 1) return;
  for (NSRunningApplication *app in NSWorkspace.sharedWorkspace.runningApplications) {
    if (app.processIdentifier == orig) {
      [app activateWithOptions:0];
      break;
    }
  }
}
}  // namespace（S3d-FocusGuardRestoreFrontmost）
// [S] SyntheticFocusGuard 逐指令还原（消费面=PerformAction 的 PressFocusDiagnostics：
// diag+0x1 engaged 字节、diag+0x18 focusSetStatus 串指针——成功 NULL）。
// [S] 批次14 输入拆分（任务④）：类名去 Drora 前缀对齐官方（nmdiff 消歧条目
// DroraSyntheticFocusGuard→SyntheticFocusGuard 自此双名归一）；诊断聚合参
// PressFocusDiagnostics 按官方双层匿名 ns 形态重建（ctor 官方签名 (int,
// PressFocusDiagnostics*)@0x3edf4，第二参缺省——make_unique<int&> 单参站
// ClickElementAtPoint 0x3e4d8、双参站 PerformAction 0x42f34 同源）。
// [S][jiaodian-batch15] ns 层级勘误：官方 nm 实测 ctor 形参
// PNS_12_GLOBAL__N_121PressFocusDiagnosticsE=单层匿名 ns（旧双层形态致 ctor
// C1@0x3edf4 与 make_unique 双参站 0x42f34 两面 mangled 差 12_GLOBAL__N_1 一层，
// 批次15 双侧 nm 复核改单层归一）。
namespace {
struct PressFocusDiagnostics {
  bool *engaged;            // [S] diag+0x1 engaged 字节面
  const char **focusSetStatus;  // [S] diag+0x18 状态串指针面
};
}  // namespace（jiaodian-batch15-PressFocusDiagnostics 单层匿名 ns 形态）
class SyntheticFocusGuard {
 public:
  SyntheticFocusGuard(int32_t pid, PressFocusDiagnostics *diag = nullptr) {
    bool *engaged = diag != nullptr ? diag->engaged : nullptr;
    const char **focusSetStatus = diag != nullptr ? diag->focusSetStatus : nullptr;
    // 0x3ee0c：pid<1 整体 no-op（diag 不动）。
    if (pid < 1) return;
    int32_t originalFront = -1;
    bool alreadyFront = false;
    @autoreleasepool {
      NSRunningApplication *front = NSWorkspace.sharedWorkspace.frontmostApplication;
      if (front != nil) {
        if (front.processIdentifier == pid) alreadyFront = true;  // 0x3ee58
        else originalFront = front.processIdentifier;             // 0x3ee60
      }  // front==nil → originalFront 保持 -1（0x3ee70）
    }
    // 0x3f084：目标已前台 → 守卫整体 no-op（无 AX set/无观测/无超时还原）。
    if (alreadyFront) return;
    // 0x3ee74-0x3eec8：系统级 AXFocusedApplication 置目标（合成焦点）。
    AXError err = kAXErrorCannotComplete;  // -25204：双元素分配失败路径（0x3eec0）
    AXUIElementRef sys = AXUIElementCreateSystemWide();
    AXUIElementRef app = AXUIElementCreateApplication(pid);
    if (sys != nullptr && app != nullptr) {
      // [S] cfstring@0xb5ab8 字节反解=AXFocusedApplication（20 字节含 NUL）。
      err = AXUIElementSetAttributeValue(sys, CFSTR("AXFocusedApplication"), app);
      CFRelease(sys);
    } else if (sys != nullptr) {
      CFRelease(sys);
    }
    if (app != nullptr) CFRelease(app);
    // 0x3eed0-0x3efa8：诊断面（15 案 AXError→名跳转表，与 AxErrName 同表）。
    if (engaged != nullptr) *engaged = true;
    if (focusSetStatus != nullptr)
      *focusSetStatus = AxErrName(err);  // 成功 → nullptr（0x3ef14 x8=0）
    // 0x3efac-0x3efcc：全局发布 + generation 自增。
    g_guardOriginalFrontmostPid = originalFront;
    g_guardActive = 1;
    const uint64_t gen = ++g_guardGeneration;
    // 0x3efd4-0x3f030：观测者单次注册（token 存全局，旧 token 先释放）。
    if (g_guardObserver == nil) {
      g_guardObserver = [[NSNotificationCenter defaultCenter]
          addObserverForName:NSWorkspaceDidActivateApplicationNotification
                      object:nil
                         queue:nil
                  usingBlock:^(NSNotification *note) {
                    // [S] block_invoke_1@0x3f128：守卫激活期他应用激活 → 立即还原
                    //（还原目标自身激活放行；0x3f190 app==nil 直返）。
                    if (g_guardActive != 1) return;
                    NSRunningApplication *activated =
                        note.userInfo[NSWorkspaceApplicationKey];
                    if (activated == nil) return;
                    if (activated.processIdentifier == g_guardOriginalFrontmostPid) return;
                    FocusGuardRestoreFrontmost();
                  }];
      CFRetain((CFTypeRef)g_guardObserver);  // MRC：addObserver 返回 autoreleased
    }
    // [S] 0x14dc9380ns=350ms；dispatch_after 主队列；代际校验 block_invoke_2@0x3f224。
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 350 * NSEC_PER_MSEC),
                   dispatch_get_main_queue(), ^{
      if (gen != g_guardGeneration) return;  // 已被新守卫接管
      g_guardActive = 0;
      if (g_guardObserver != nil) {
        [[NSNotificationCenter defaultCenter] removeObserver:g_guardObserver];
        CFRelease((CFTypeRef)g_guardObserver);
        g_guardObserver = nil;
      }
      // [S] 0x3f294-0x3f2e8：origFront>0 → AXFocusedApplication 还原原前台应用。
      const int32_t orig = g_guardOriginalFrontmostPid;
      AXUIElementRef sys2 = AXUIElementCreateSystemWide();
      if (orig > 0) {
        AXUIElementRef app2 = AXUIElementCreateApplication(orig);
        if (sys2 != nullptr && app2 != nullptr) {
          AXUIElementSetAttributeValue(sys2, CFSTR("AXFocusedApplication"), app2);
          CFRelease(app2);
        }
        if (sys2 != nullptr) CFRelease(sys2);
      } else if (sys2 != nullptr) {
        CFRelease(sys2);
      }
      FocusGuardRestoreFrontmost();
      g_guardOriginalFrontmostPid = -1;
    });
  }
};

// [S][shuangcan-batch16] 批次14 登记→批次16 收口：官方 make_unique<SyntheticFocusGuard,
// int, PressFocusDiagnostics*>@0x42f34（92B）——PerformAction 站同形 prvalue 调用
//（推导形与官方 mangled 一致）在单 TU -O3 下弱定义内联消除不独立发射；jiaodian
// -batch15 #14 报 missing=0 系假绿（其验收未做双侧 mangled 名 join）。本批修法=
// 机制①取地址 odr-use 发射锚（先例 kuaizhao15 kz15_um_find/kz15_up_reset）：used
// 常量持函数地址，数据重定位保活强制弱定义外联发射；机制②noinline 薄包装弃——
// 包装器无法精确落在官方名上，发射即净增 ours-extra。显式实例化路（jiaodian 批15
// 实验诊断 "does not refer to a function template"）不经，取地址显式模板实参直接
// 命名特化，绕开该诊断。锚本体为数据符号（非 t/T），不入 canon 度量面。
namespace { namespace shuangcan {
__attribute__((used)) std::unique_ptr<SyntheticFocusGuard> (*const sc16_mu_guard2)(
    int &&, PressFocusDiagnostics *&&) =
    &std::make_unique<SyntheticFocusGuard, int, PressFocusDiagnostics *>;
} }

Napi::Value SetFocused(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  AXUIElementRef el = nullptr;
  RetainedAxElement axRef;  // [kuaizhao15] 官方形 ResolveRef 输出槽
  if (info.Length() < 1 || !info[0].IsString() || !ResolveRef(info, axRef)) {
    Napi::Object o = Napi::Object::New(env);
    o.Set("ok", Napi::Boolean::New(env, false));
    o.Set("axError", Napi::String::New(env, "invalid_element"));
    return o;
  }
  el = axRef.element;
  AXError e = AXUIElementSetAttributeValue(el, kAXFocusedAttribute, kCFBooleanTrue);
  return AxResultObj(env, e);
}
// [批次25 axread25] [S] 0x13478 直调 C-ABI T 符号（定义在 background_input TU，官方 0x52580）
extern "C" int64_t background_input_ms_since_focus_end_for_pid(int32_t pid);
Napi::Value PerformAction(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  AXUIElementRef el = nullptr;
  RetainedAxElement axRef;  // [kuaizhao15] 官方形 ResolveRef 输出槽
  if (!ResolveRef(info, axRef)) {
    Napi::Object o = Napi::Object::New(env);
    o.Set("ok", Napi::Boolean::New(env, false));
    o.Set("axError", Napi::String::New(env, "invalid_element"));
    return o;
  }
  // [批次25 axread25] [S] 0x131a4-0x13258：ResolveRef 之后 argc<2 / argv[1] 为空或非 string
  // → "illegal_argument"（旧稿并入 invalid_element）。
  if (info.Length() < 2 || !info[1].IsString()) {
    Napi::Object o = Napi::Object::New(env);
    o.Set("ok", Napi::Boolean::New(env, false));
    o.Set("axError", Napi::String::New(env, "illegal_argument"));
    return o;
  }
  el = axRef.element;
  std::string action = info[1].As<Napi::String>().Utf8Value();
  CFStringRef a = CFStringCreateWithCString(nullptr, action.c_str(), kCFStringEncodingUTF8);
  const bool isPress = CFStringCompare(a, CFSTR("AXPress"), 0) == kCFCompareEqualTo;  // [S] 0x13410/0x1341c
  // [批次25 axread25] [S] 官方 AXPress 诊断+守卫块整体前置于 AXUIElementPerformAction 之前
  //（0x1345c-0x13514 → 0x1351c now → 0x1352c press）；旧稿 press 先行、守卫后建——合成
  // 焦点（AXFocusedApplication 置目标）对本次 press 不生效。pid<1（0x13464 b.lt →
  // 0x13428）或非 AXPress：无守卫、无 pressFocusDiagnostics 键（x19=0 → 0x13d74 cbz
  // 跳过诊断对象）。
  // 诊断读值时序（[S]）：msSinceKeyboardEnd=background_input_ms_since_focus_end_for_pid
  //（pid）（0x13478；旧稿恒 -1）；frontmostPid=ReadFrontmostPid()（0x13484）；
  // axFocusedPidBefore（0x13490）/appFrontmostBefore（0x134b4）/elementFocusedBefore
  //（0x134cc）/elementSelectedBefore（0x134e4）→ make_unique<SyntheticFocusGuard>
  //（0x134f8；ctor@0x3edf4：pid<1 或目标已前台 → no-op，否则 AXFocusedApplication 置
  // 目标 + NSWorkspace 激活观测 + 350ms 超时还原）→ axFocusedPidAfterSet（0x13500）/
  // appFrontmostAfterSet（0x13514）→ press → pressMs（0x135a4）→ axFocusedPidAfterPress
  //（0x135c4 复读；旧稿复用 AfterSet）/ appFrontmostAfterPress（0x135d4-0x13634）/
  // elementSelectedAfterPress（0x13644-0x136a0）→ 释放 app 元素（0x136ac）。
  bool hasDiag = false;  // [S] [sp+0x10] 预置 1（0x13470）= 诊断有效位
  bool guardEngaged = false;
  const char *focusSetStatus = nullptr;
  int32_t targetPid = AxPidOf(el), frontmost = 0;
  int32_t focusedPidBefore = -1, focusedPidAfterSet = -1, focusedPidAfterPress = -1;
  int axFrontBefore = -1, axFrontAfterSet = -1, axFrontAfterPress = -1;
  int elFocusedBefore = -1, elSelectedBefore = -1, elSelectedAfterPress = -1;
  double msSinceKeyboardEnd = 0, pressMs = 0;
  AXUIElementRef frontAppEl = nullptr;
  std::unique_ptr<SyntheticFocusGuard> guard;
  if (isPress && targetPid >= 1) {
    hasDiag = true;
    msSinceKeyboardEnd = (double)background_input_ms_since_focus_end_for_pid(targetPid);
    frontmost = ReadFrontmostPid();
    focusedPidBefore = ReadAxFocusedApplicationPid();
    frontAppEl = AXUIElementCreateApplication(targetPid);  // [S] 0x134a0（失败 → nullptr，三态读得 -1）
    axFrontBefore = ReadBoolAttrTri(frontAppEl, CFSTR("AXFrontmost"));
    elFocusedBefore = ReadBoolAttrTri(el, kAXFocusedAttribute);
    elSelectedBefore = ReadBoolAttrTri(el, kAXSelectedAttribute);
    // [S] 官方 make_unique<SyntheticFocusGuard, int, PressFocusDiagnostics*> 双参站
    //（0x42f34；显式模板实参形——推导形在单 TU -O3 下内联消除不独立发射）。
    PressFocusDiagnostics diag{&guardEngaged, &focusSetStatus};
    guard = std::make_unique<SyntheticFocusGuard, int, PressFocusDiagnostics *>(
        (int)targetPid, &diag);
    focusedPidAfterSet = ReadAxFocusedApplicationPid();
    axFrontAfterSet = ReadBoolAttrTri(frontAppEl, CFSTR("AXFrontmost"));
  }
  const auto t0 = std::chrono::steady_clock::now();  // [S] 0x1351c
  AXError e = AXUIElementPerformAction(el, a);       // [S] 0x1352c
  CFRelease(a);
  Napi::Object o = AxResultObj(env, e);
  if (hasDiag) {
    pressMs = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
    focusedPidAfterPress = ReadAxFocusedApplicationPid();
    axFrontAfterPress = ReadBoolAttrTri(frontAppEl, CFSTR("AXFrontmost"));
    elSelectedAfterPress = ReadBoolAttrTri(el, kAXSelectedAttribute);
    Napi::Object d = Napi::Object::New(env);
    d.Set("guardEngaged", Napi::Boolean::New(env, guardEngaged));
    d.Set("frontmostPid", (double)(frontmost));
    d.Set("axFocusedPidBefore", (double)(focusedPidBefore));
    d.Set("axFocusedPidAfterSet", (double)(focusedPidAfterSet));
    d.Set("axFocusedPidAfterPress", (double)(focusedPidAfterPress));
    // [S] diag+0x18：AxErrName(AXFocusedApplication set 结果)，成功 → null。
    d.Set("focusSetStatus", focusSetStatus != nullptr
                                ? (Napi::Value)Napi::String::New(env, focusSetStatus)
                                : (Napi::Value)env.Null());
    d.Set("appFrontmostBefore", (double)(axFrontBefore));
    d.Set("appFrontmostAfterSet", (double)(axFrontAfterSet));
    d.Set("appFrontmostAfterPress", (double)(axFrontAfterPress));
    d.Set("elementFocusedBefore", (double)(elFocusedBefore));
    d.Set("elementSelectedBefore", (double)(elSelectedBefore));
    d.Set("elementSelectedAfterPress", (double)(elSelectedAfterPress));
    d.Set("msSinceKeyboardEnd", (double)(msSinceKeyboardEnd));
    d.Set("pressMs", (double)(pressMs));
    o.Set("pressFocusDiagnostics", d);
  }
  if (frontAppEl != nullptr) CFRelease(frontAppEl);  // [S] 0x136a4-0x136ac
  return o;
}
Napi::Value SelectText(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  AXUIElementRef el = nullptr;
  RetainedAxElement axRef;  // [kuaizhao15] 官方形 ResolveRef 输出槽
  if (!ResolveRef(info, axRef)) {
    Napi::Object o = Napi::Object::New(env);
    o.Set("ok", Napi::Boolean::New(env, false));
    o.Set("axError", Napi::String::New(env, "invalid_element"));
    return o;
  }
  el = axRef.element;
  // [批次25 axread25] [S] 0x14370-0x144c8：ResolveRef 之后 argc<3 / argv[1]、argv[2] 任一非
  // number → "illegal_argument"（旧稿并入 invalid_element）。
  if (info.Length() < 3 || !info[1].IsNumber() || !info[2].IsNumber()) {
    Napi::Object o = Napi::Object::New(env);
    o.Set("ok", Napi::Boolean::New(env, false));
    o.Set("axError", Napi::String::New(env, "illegal_argument"));
    return o;
  }
  // [批次25 axread25] [S] 0x14574-0x14720 范围校验（napi_get_value_double 取值，旧稿无）：
  // loc/len 均须有限（0x14694-0x146c8）、整值（frintz==d，0x146cc/0x146e0）、len 不为负
  //（0x146d8 fcmp #0.0 b.mi）、各自 ≤INT32_MAX（0x41dffffffc00000=2147483647.0）且
  // loc+len ≤INT32_MAX（0x14700/0x1470c/0x14714 三比较 b.gt）→ 违者 "illegal_argument"。
  const double locD = info[1].As<Napi::Number>().DoubleValue();
  const double lenD = info[2].As<Napi::Number>().DoubleValue();
  const bool rangeOk = std::isfinite(locD) && std::isfinite(lenD) &&
                       std::trunc(locD) == locD && std::trunc(lenD) == lenD &&
                       !(lenD < 0.0) && !(locD > 2147483647.0) && !(lenD > 2147483647.0) &&
                       !(locD + lenD > 2147483647.0);
  if (!rangeOk) {
    Napi::Object o = Napi::Object::New(env);
    o.Set("ok", Napi::Boolean::New(env, false));
    o.Set("axError", Napi::String::New(env, "illegal_argument"));
    return o;
  }
  CFRange r = CFRangeMake((CFIndex)(long long)locD, (CFIndex)(long long)lenD);
  AXValueRef v = AXValueCreate(kAXValueTypeCFRange, &r);
  AXError e = v != nullptr ? AXUIElementSetAttributeValue(el, kAXSelectedTextRangeAttribute, v)
                           : kAXErrorIllegalArgument;
  if (v != nullptr) CFRelease(v);
  // [E] 2026-11-21 受控 E2E（ax-actions 批⑦）：selectText(退化 ref,0,0)→
  // {ok:false,axError:"attribute_unsupported"}——严格 ok，Lenient 退役。
  return AxResultObj(env, e);
}
Napi::Value SetValue(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  AXUIElementRef el = nullptr;
  RetainedAxElement axRef;  // [kuaizhao15] 官方形 ResolveRef 输出槽
  if (!ResolveRef(info, axRef)) {
    Napi::Object o = Napi::Object::New(env);
    o.Set("ok", Napi::Boolean::New(env, false));
    o.Set("axError", Napi::String::New(env, "invalid_element"));
    return o;
  }
  // [批次25 axread25] [S] 0x13f20-0x13fd4：ResolveRef 之后 argc<2 / argv[1] 为空或非 string
  // → "illegal_argument"（旧稿并入 invalid_element）。
  if (info.Length() < 2 || !info[1].IsString()) {
    Napi::Object o = Napi::Object::New(env);
    o.Set("ok", Napi::Boolean::New(env, false));
    o.Set("axError", Napi::String::New(env, "illegal_argument"));
    return o;
  }
  el = axRef.element;
  std::string val = info[1].As<Napi::String>().Utf8Value();
  CFStringRef v = CFStringCreateWithCString(nullptr, val.c_str(), kCFStringEncodingUTF8);
  AXError e = AXUIElementSetAttributeValue(el, kAXValueAttribute, v);
  CFRelease(v);
  // [E] 2026-11-21 受控 E2E（ax-actions 批⑦）：setValue(退化 ref,"x")→
  // {ok:false,axError:"attribute_unsupported"}——严格 ok（成功面 {ok:true,axError:null}
  // 由 AxResultObj 同构给出）。2026-11-10 "AXGroup 设值→true" 旧观察与本条冲突且无
  // 留档探针，登记解锁后复验项。
  return AxResultObj(env, e);
}
// [批次 c2-deep-batch12] 发布链前置声明（[duotu19-步2] 定义按官方 TU 归属回
// 主 TU ax_macos（0x4dd74/0x4dfa4/0x4e3ec/0x3e530 实测）——注入路径 5 钩子
// 消费：moveTo/scrollAt/clickAtPoint/clickElementAtPoint/worker Execute）
static void PublishGhostMoveForTarget(double x, double y, int32_t kind, uint32_t j);
static void PublishGhostClickForTarget(double x, double y, int32_t kind, uint32_t j);
static int32_t OptionalGhostTargetPid(const Napi::CallbackInfo &info, size_t idx);
static uint32_t OptionalGhostTargetWindowId(const Napi::CallbackInfo &info, size_t idx);
// [S] PublishGhostMoveForTarget@0x4e3ec / PublishGhostClickForTarget@0x3e530：
// ghost_cursor_enabled（=GhostCursorOverlayEnabled 尾跳 0x5d2a8）门 → kind≥1
// 尾跳 _target（trusted=false）否则无目标形（0x4e41c cmp w20,#1/b.lt）。
static void PublishGhostMoveForTarget(double x, double y, int32_t kind, uint32_t j) {
  if (!ghost_cursor_enabled()) return;
  if (kind >= 1) ghost_cursor_move_to_target(x, y, kind, j, false);
  else ghost_cursor_move_to(x, y);
}
static void PublishGhostClickForTarget(double x, double y, int32_t kind, uint32_t j) {
  if (!ghost_cursor_enabled()) return;
  if (kind >= 1) ghost_cursor_click_ripple_target(x, y, kind, j, false);
  else ghost_cursor_click_ripple(x, y);
}
// [S] OptionalGhostTargetPid@0x4dd74 / OptionalGhostTargetWindowId@0x4dfa4：
// argc≤idx 或 argv[idx] 空 → 0；非 number → 0（0x4de14 typeof 门）；windowId
// 补 (0,2^32) 整值域（ParseWindowTarget 0x53c00 同族窗检 [I]——下游 j!=0 与
// flags 打包自然折回）。
static int32_t OptionalGhostTargetPid(const Napi::CallbackInfo &info, size_t idx) {
  if (info.Length() <= idx || !info[idx].IsNumber()) return 0;
  return info[idx].As<Napi::Number>().Int32Value();
}
static uint32_t OptionalGhostTargetWindowId(const Napi::CallbackInfo &info, size_t idx) {
  if (info.Length() <= idx || !info[idx].IsNumber()) return 0;
  const double v = info[idx].As<Napi::Number>().DoubleValue();
  if (v != v || v <= 0.0 || v > 4294967295.0 || std::floor(v) != v) return 0;
  return (uint32_t)v;
}
// [批次 c2-deep-batch12] BackgroundInputWorker 队列面（定义在焦点域后）：
// op 枚举 + QueueBackgroundInput + ghost 采样访问面（官方 0x562e0/
// 0x562f0 ghost_cursor_enabled/request_session——跨域前置声明）。
Napi::Value ClickElementAtPoint(const Napi::CallbackInfo &info) {
  // [S] 校验文案逐字；[E] 未授权屏录 → {ok:false,method:"no_element",pid:0}
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0) || !IsArgNumber(info, 1) ||
      (info.Length() > 2 && !IsArgNumber(info, 2))) {
    Napi::TypeError::New(env,
        "clickElementAtPoint(x, y, clickCount?) expects x, y, optional clickCount")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  // [E] 层2 值校验：clickElementAtPoint(1,2,5) → TypeError "requires finite
  // coordinates and 1..3 clicks"（尾段逐字；前缀按 clickAtPoint 同族
  // "clickAtPoint requires finite coordinates and 1..3 clicks" 推断 [I]）；
  // 先于 CGPreflightScreenCaptureAccess 门（旧自建同参返回
  // {ok:false,method:"ax_error"} 不抛 = 盘点差格）。clickCount 缺省合法
  //（[E] (1,2) 返回对象不抛 → 默认 1 [I]）；区间校验同 clickAtPoint 层2a，
  // 非整数不另拦（[I]）。
  {
    double ccx = info[0].As<Napi::Number>().DoubleValue();
    double ccy = info[1].As<Napi::Number>().DoubleValue();
    double clicks = info.Length() > 2 ? info[2].As<Napi::Number>().DoubleValue() : 1;
    if (!std::isfinite(ccx) || !std::isfinite(ccy) || clicks < 1 || clicks > 3) {
      Napi::TypeError::New(env,
          "clickElementAtPoint requires finite coordinates and 1..3 clicks")
          .ThrowAsJavaScriptException();
      return env.Undefined();
    }
  }
  // [S] A3 批 0xe920-0xe924/0xe9b8-0xe9cc：坐标校验后 FreshAXIsTrusted() 假 →
  // 仅覆写 method 键为 "not_trusted"（对象已预填 ok=false/pid=0——0xe548-0xe648
  // 无条件预填 no_element 形状），早退形状={ok:false,method:"not_trusted",pid:0}。
  // 探针环境 AX 受信任不可达，[I] 形态按预填+覆写指令序还原。
  if (!FreshAXIsTrusted()) {
    Napi::Object t = Napi::Object::New(env);
    t.Set("ok", Napi::Boolean::New(env, false));
    t.Set("method", Napi::String::New(env, "not_trusted"));
    t.Set("pid", (double)(0));
    return t;
  }
  // [S] A3 批 0xe928-0xea44（参数域完译，FreshAXIsTrusted 真分支内）：argc>3 且
  // arg3 为 boolean → wantScreenshot（0xe948 IsBoolean/0xe964 Boolean::Value；
  // 非 boolean/缺省=false）；argc≥5 且 arg4 为 string → 截图格式 Utf8Value
  // （0xea2c），否则字面 "png"（0xea34-0xea38 SSO 构造 0xa9f8d）。
  bool wantScreenshot = false;
  if (info.Length() > 3 && info[3].IsBoolean())
    wantScreenshot = info[3].As<Napi::Boolean>().Value();
  std::string shotFormat = "png";
  if (info.Length() > 4 && info[4].IsString())
    shotFormat = info[4].As<Napi::String>().Utf8Value();
  // [批次25 scgate25] 旧稿在此有「屏录预检未授权 → no_element」门。[S] 官方 ClickElementAtPoint@0xe288
  // 没有屏录预检（整个官方二进制里预检只有 ScreenCaptureStatus 一个调用方）；未授权屏录只影响
  // 后面的截图段（拿不到图 → 不设 screenshot 键）。
  Napi::Object o = Napi::Object::New(env);
  // [S] 0xea44-0xea4c：AXUIElementCreateSystemWide() == null → method="no_system_wide"
  // 早退（官方系统元素分配失败门；探针不可达 [I]）
  {
    AXUIElementRef probeSys = AXUIElementCreateSystemWide();
    if (probeSys == nullptr) {
      Napi::Object s = Napi::Object::New(env);
      s.Set("ok", Napi::Boolean::New(env, false));
      s.Set("method", Napi::String::New(env, "no_system_wide"));
      s.Set("pid", (double)(0));
      return s;
    }
    CFRelease(probeSys);
  }
  int32_t pid = -1;  // [I] 授权路径：窗口解析 + AX hit-test + 点击
  AXUIElementRef el = nullptr;
  if (!AxHitTest(info[0].As<Napi::Number>().DoubleValue(), info[1].As<Napi::Number>().DoubleValue(),
                 &pid, &el) ||
      pid < 0 || el == nullptr) {
    o.Set("ok", Napi::Boolean::New(env, false));
    o.Set("method", Napi::String::New(env, "no_element"));
    o.Set("pid", (double)(0));
    return o;
  }

  // [S] 批次12 0xead4-0xeb2c：argc≥6 且 arg5 为 number 的 pid 守卫——arg5≥1 且
  // 命中 pid≥1 且 arg5 != 命中 pid → {ok:false, method:"wrong_owner"} 早退
  //（0xeb30 ok=false + 0xeb54 method；探针面无 arg5 → 不可达 [I]）
  if (info.Length() > 5 && info[5].IsNumber()) {
    int32_t expectedOwnerPid = info[5].As<Napi::Number>().Int32Value();
    if (expectedOwnerPid >= 1 && pid >= 1 && pid != expectedOwnerPid) {
      Napi::Object w = Napi::Object::New(env);
      w.Set("ok", Napi::Boolean::New(env, false));
      w.Set("method", Napi::String::New(env, "wrong_owner"));
      w.Set("pid", (double)((double)pid));
      return w;
    }
  }
  // [S] 2026-11-21 批次 6 ④：ClickElementAtPoint@0xe288 第二守卫构造点 0xeba0——
  // clicks≥1 时 make_unique<SyntheticFocusGuard>（0x3e4d8 int& 实例化，官方函数
  // 局部 cacheMutex 族见批次 5i-1），守卫域内 AXUIElementPerformAction(el,
  // @"Press") × clicks（0xebd8-0xebf4：fcvtzs d10→w23 计数、subs 循环、任一非
  // kAXErrorSuccess 即失败 0xec00），0xec08 释放守卫后 PublishGhostClick。
  // 守卫类=DroraSyntheticFocusGuard（5i-1 逐指令复刻；第一消费点 PerformAction
  // 0x134f8 已接，本批接入登记遗留的第二点）。
  int clicks = info.Length() > 2 ? (int)info[2].As<Napi::Number>().DoubleValue() : 1;
  bool pressed = false;
  {
    // [S] 批次14：官方 make_unique<SyntheticFocusGuard, int&> 单参站（0x3e4d8
    // 实例化——clicks≥1 守卫无诊断面，ctor 缺省参 nullptr；旧栈形诊断写出未
    // 消费，diag=nullptr 同值面）。
    std::unique_ptr<SyntheticFocusGuard> guard =
        std::make_unique<SyntheticFocusGuard, int&>(pid);
    pressed = true;
    for (int i = 0; i < clicks && pressed; i++)
      pressed = AXUIElementPerformAction(el, kAXPressAction) == kAXErrorSuccess;
  }
  // [S] 0xea94/0xeac4+0xec24（批次 c2-deep-batch12）：守卫释放后
  // PublishGhostClickForTarget(x, y, AXUIElementGetPid(el),
  // _AXUIElementGetWindow(AXWindow))——元素归属 pid/window 为 kind/j。
  if (pressed) {
    int32_t elPid = 0;
    uint32_t elWid = 0;
    if (AXUIElementGetPid(el, &elPid) == kAXErrorSuccess) {
      AXUIElementRef elWin = nullptr;
      if (AXUIElementCopyAttributeValue(el, CFSTR("AXWindow"), (CFTypeRef *)&elWin) ==
              kAXErrorSuccess &&
          elWin != nullptr) {
        _AXUIElementGetWindow(elWin, &elWid);
        CFRelease(elWin);
      }
      PublishGhostClickForTarget(
          info[0].As<Napi::Number>().DoubleValue(),
          info[1].As<Napi::Number>().DoubleValue(), elPid, elWid);
    }
  }
  // [S] A3 批 0xec28-0xed60：press 循环后（0xec14 cbz w22——press 失败同落
  // 0xec28，即 press 失败仍补截图）cbz w21=wantScreenshot 才整段执行——补截被点
  // 元素窗口：AXUIElementCopyAttributeValue(el, @"AXWindow")（0xec40）→
  // CFGetTypeID==AXUIElementGetTypeID（0xec54-0xec64）→_AXUIElementGetWindow
  // （0xec74；wid=0 跳过）→__cxa_guard 惰性 dlsym CGWindowListCreateImage
  // （"CGWindowListCreateImage" 0xedc1e；CGRectNull, option=0x8 IncludingWindow,
  // imageOption=1 IgnoreFraming；0xec84-0xecbc）；返 null →
  // CaptureWindowImageViaSC(wid, 5.0, pid=0, "", 空 lease, rect=nullptr)
  // （0xecc8-0xecec，x4=#0x0）；得图 → EncodeImage(env, cg, shotFormat, 0.6)
  // （0xed10-0xed28，0x3fe3333333333333）→ 非-null 才 Set("screenshot", v)
  // （0xed34-0xed4c，IsNull 先判）→ CGImageRelease（0xed50）。CFRelease(win)
  // （0xed58/0xed5c）后 CFRelease(el)（0xed64），最终 ok/method 覆写在
  // 0xed7c/0xeda8——screenshot 键插入序在 ok/method/pid 之前（预填键覆写不
  // 改序）。
  if (wantScreenshot) {
    AXUIElementRef win = nullptr;
    if (AXUIElementCopyAttributeValue(el, CFSTR("AXWindow"), (CFTypeRef *)&win) ==
            kAXErrorSuccess &&
        win != nullptr) {
      if (CFGetTypeID(win) == AXUIElementGetTypeID()) {
        uint32_t wid = 0;
        if (_AXUIElementGetWindow(win, &wid) == kAXErrorSuccess && wid != 0) {
          static CGImageRef (*cgWindowListCreateImage)(CGRect, CGWindowListOption,
                                                       CGWindowID, CGWindowImageOption) =
              nullptr;
          static bool cgResolved = false;  // [S] 0xec84 __cxa_guard + 0xedcc dlsym
          if (!cgResolved) {
            cgResolved = true;
            cgWindowListCreateImage =
                (CGImageRef (*)(CGRect, CGWindowListOption, CGWindowID,
                                CGWindowImageOption))dlsym(RTLD_DEFAULT,
                                                           "CGWindowListCreateImage");
          }
          CGImageRef shot = cgWindowListCreateImage != nullptr
                                ? cgWindowListCreateImage(CGRectNull,
                                                          kCGWindowListOptionIncludingWindow,
                                                          (CGWindowID)wid,
                                                          kCGWindowImageBoundsIgnoreFraming)
                                : nullptr;
          if (shot == nullptr)  // [S] 0xece8 x4=#0x0（rect 出参空指针）
            shot = CaptureWindowImageViaSC(wid, 5.0, 0, std::string(), nullptr, nullptr);
          if (shot != nullptr) {
            // [批次25 jpegq25] [S] 0xed10-0xed18 立即数 0x3fe3333333333333 = 0.6（旧稿 0.55 誊错；
            // [E] 量化表对照：0.6 与官方截图逐值相同）
            const Napi::Value shotVal = EncodeImage(env, shot, shotFormat, 0.6);
            if (!shotVal.IsNull()) o.Set("screenshot", shotVal);  // [S] 键序在 ok/method 前
            CGImageRelease(shot);
          }
        }
      }
      CFRelease(win);
    }
  }
  CFRelease(el);
  // [E] 授权环境对象形态（2026-11-21 双 addon 对照）：AXPress 全成功 →
  // {ok:true, method:"ax_press", pid}（键序 ok→method→pid=官方插入序实测；
  // 该对照点已停用——真实 AXPress 属注入，后续对照只用 TypeError/无 TCC 面）；
  // hit 命中但 Press 失败 → method:"ax_error" 形态维持（2026-11-20 探针）。
  // screenshot 键仅 arg3===true 时可能存在（press 失败亦补截图=官方 0xec14
  // press-fail 落 0xec28 同门；本机样本官方缺省调用无此键）。
  o.Set("ok", Napi::Boolean::New(env, pressed));
  o.Set("method", Napi::String::New(env, pressed ? "ax_press" : "ax_error"));
  o.Set("pid", (double)(pid));
  return o;
}

// —— 5d 动作域（CGEvent 注入）——
static CGPoint CurrentCGPoint() {
  NSPoint loc = [NSEvent mouseLocation];
  CGFloat h = [NSScreen mainScreen].frame.size.height;
  return CGPointMake(loc.x, h - loc.y);
}
static bool IsValidButton(const std::string &b) { return b == "left" || b == "right" || b == "middle"; }
// —— [批次25 mousestate25] 全局合成鼠标状态机（官方 _MergedGlobals.1555：+4 = 状态字
// 0xbbe74，+0x124 = 点击/令牌 0xbbf98；MouseDown/MouseUp/ClickAtPoint/MoveTo/ScrollAt/
// PerformGlobalDrag 六函数共 19 处访问）。状态字：0 空闲；1 mouseDown("left") 已占位尚未
// 投递；2 左键由我方按住（moveTo 此时发 LeftMouseDragged、mouseUp("left") 仅此态可发）；
// 3 复合操作进行中（clickAtPoint / drag / scrollAt / moveTo 空闲支先 CAS 0→3，收尾写回 0）。
// [E] B/mouseDownUp/up-without-down：官方 mouseUp("left") 无对应 mouseDown → false，旧稿照发。
extern "C" bool ghost_cursor_enabled(void);
extern "C" bool ghost_cursor_get_position(double *outX, double *outY);
extern "C" void ghost_cursor_move_to_current_target(double x, double y);
extern "C" void ghost_cursor_move_to(double x, double y);
extern "C" void ghost_cursor_move_to_target(double x, double y, int32_t kind, uint32_t j,
                                            bool trusted);
static bool ResolveMouseButton(const std::string &buttonStr, CGEventType &downType,
                               CGEventType &upType, CGEventType &dragType,
                               CGMouseButton &button);
static std::atomic<int32_t> g_syntheticMouseState{0};
static std::atomic<int64_t> g_syntheticMouseClick{0};
// [S] OtherMouse 系（down 25 / up 26 / dragged 27）才显式置 buttonNumber（cmp type-0x19≤2 门）。
static bool IsOtherMouseType(CGEventType t) { return (uint32_t)((int)t - 0x19) <= 2; }
static bool CasSyntheticMouseState(int32_t expected, int32_t desired) {
  return g_syntheticMouseState.compare_exchange_strong(expected, desired,
                                                       std::memory_order_acq_rel,
                                                       std::memory_order_acquire);
}
static void ResetSyntheticMouseState() {
  g_syntheticMouseClick.store(0, std::memory_order_release);  // [S] stlr xzr,[+0x124]
  g_syntheticMouseState.store(0, std::memory_order_release);  // [S] stlr wzr,[+4]
}
// [S] MouseDown 0x1d2dc-0x1d364 / MouseUp 0x1da24-0x1adac：取光标位——ghost_cursor_get_position
// 优先；失败回 CGEventCreate(NULL)→CGEventGetLocation；再失败 {0,0}。
// 旧稿 [NSEvent mouseLocation] 按主屏高度翻 y（AppKit 系），官方无此路径。
static CGPoint SyntheticPointerLocation() {
  double x = 0.0, y = 0.0;
  if (ghost_cursor_get_position(&x, &y)) return CGPointMake(x, y);
  CGEventRef e = CGEventCreate(NULL);
  if (e == nullptr) return CGPointZero;
  const CGPoint p = CGEventGetLocation(e);
  CFRelease(e);
  return p;
}
// [S] 六函数共用的投递原语：OtherMouse 系置 buttonNumber(field 3)，令牌 ≥1 置
// kCGEventSourceUserData(field 42)，CGEventPost(kCGHIDEventTap)。flags 由调用方按需先置。
static bool PostSyntheticMouseButtonEvent(CGEventSourceRef src, CGEventType type, CGPoint pt,
                                          CGMouseButton button, int64_t userData) {
  CGEventRef e = CGEventCreateMouseEvent(src, type, pt, button);
  if (e == nullptr) return false;
  if (IsOtherMouseType(type))
    CGEventSetIntegerValueField(e, kCGMouseEventButtonNumber, (int64_t)button);
  if (userData >= 1) CGEventSetIntegerValueField(e, kCGEventSourceUserData, userData);
  CGEventPost(kCGHIDEventTap, e);
  CFRelease(e);
  return true;
}
// [批次25 topidmouse25] [S] MouseDownToPid 0x21204-0x21264 / MouseUpToPid 0x21958-0x219b4：取当前光标位
// （CG 系）——CGEventCreate(NULL)→CGEventGetLocation，失败 {0,0}。不问 ghost（与 MouseDown/MouseUp 的
// SyntheticPointerLocation 不同）。旧稿 [NSEvent mouseLocation] 按主屏高度翻 y（AppKit 系）。
static CGPoint CurrentCursorLocation() {
  CGEventRef e = CGEventCreate(NULL);
  if (e == nullptr) return CGPointZero;
  const CGPoint p = CGEventGetLocation(e);
  CFRelease(e);
  return p;
}
// [批次25 srcstate25] 勘正：官方这些函数每次调用自建的是 CombinedSessionState(0) 源——紧邻 bl CGEventSourceCreate
// 的都是 mov w0,#0x0（ClickAtPoint 0x1a82c、MoveTo 0x1b26c/0x1b414、ScrollAt 0x1bb4c、MouseDown 0x1d3a4、
// MouseUp 0x1dae4、MouseDownToPid 0x2126c、MouseUpToPid 0x219c0、MoveToPid 0x1e3d4、ScrollToPid 0x1eb74、
// DragToPid 0x1f418、PerformGlobalDrag 0x4e620）。mousestate25 / topidmouse25 / cursor25 把 0 读成了
// HIDSystemState(1)（CoreGraphics：Private=-1、CombinedSessionState=0、HIDSystemState=1），本批改回。
// [S] ToPid 鼠标投递原语：自建 CombinedSessionState（0） 事件源（失败 false）→ CreateMouseEvent（失败 false）→
// OtherMouse 系置 buttonNumber(field 3) → CGEventPostToPid → ghost 开启 →
// ghost_cursor_move_to_target(x,y,pid,0,NO) → 返回「事件建成」。不带 userData（官方三函数均无）。
static bool PostSyntheticMouseButtonEventToPid(int32_t pid, CGEventType type, CGPoint pt,
                                               CGMouseButton button) {
  CGEventSourceRef src = CGEventSourceCreate(kCGEventSourceStateCombinedSessionState);
  if (src == nullptr) return false;
  CGEventRef e = CGEventCreateMouseEvent(src, type, pt, button);
  const bool ok = e != nullptr;
  if (e != nullptr) {
    if (IsOtherMouseType(type))
      CGEventSetIntegerValueField(e, kCGMouseEventButtonNumber, (int64_t)button);
    CGEventPostToPid((pid_t)pid, e);
    CFRelease(e);
    if (ghost_cursor_enabled()) ghost_cursor_move_to_target(pt.x, pt.y, pid, 0, false);
  }
  CFRelease(src);
  return ok;
}
// [S] PerformGlobalDrag 0x4e680-0x4e70c / 块 0x4eec4：ghost 开启时，pid≥1 →
// ghost_cursor_move_to_target(x,y,pid,windowId,false)，否则 ghost_cursor_move_to(x,y)。
// ghostAsync（官方 w7=1，DragAsync 闭包）→ dispatch_async(main)；w7=0（同步 Drag）→ 当前线程直调。
static void UpdateGhostDuringDrag(double x, double y, bool ghostAsync, int32_t pid,
                                  uint32_t windowId) {
  void (^update)(void) = ^{
    if (!ghost_cursor_enabled()) return;
    if (pid >= 1)
      ghost_cursor_move_to_target(x, y, pid, windowId, false);
    else
      ghost_cursor_move_to(x, y);
  };
  if (ghostAsync)
    dispatch_async(dispatch_get_main_queue(), update);
  else
    update();
}
// [S] WaitForCursorNear@0x4edec（54 条；int/int/double 三参为内联常量）：先睡 30ms
// （0x01c9c380）→ 死线 = now+100ms（0x05f5e100）→ 循环：过死线即返；CGEventCreate(NULL) 取
// 当前光标位（建成失败睡 10ms 续轮）；|px-x|≤1 且 |py-y|≤1 即返；否则睡 10ms（0x00989680）。
static void WaitForCursorNear(double x, double y) {
  std::this_thread::sleep_for(std::chrono::nanoseconds(30000000));
  const auto deadline = std::chrono::steady_clock::now() + std::chrono::nanoseconds(100000000);
  while (std::chrono::steady_clock::now() < deadline) {
    CGEventRef e = CGEventCreate(NULL);
    if (e == nullptr) {
      std::this_thread::sleep_for(std::chrono::nanoseconds(10000000));
      if (std::chrono::steady_clock::now() >= deadline) return;
      continue;
    }
    const CGPoint p = CGEventGetLocation(e);
    CFRelease(e);
    if (std::fabs(p.x - x) <= 1.0 && std::fabs(p.y - y) <= 1.0) return;
    std::this_thread::sleep_for(std::chrono::nanoseconds(10000000));
  }
}
static bool PostMouseEvent(CGEventType type, CGPoint pt, int button, CGEventFlags flags = 0,
                           int clickState = 0) {
  CGEventRef e = CGEventCreateMouseEvent(CuaEventSource(), type, pt, (CGMouseButton)button);
  if (e == nullptr) return false;
  if (flags != 0) CGEventSetFlags(e, flags);  // [S] 官方导入 CGEventSetFlags（修饰 flags 注入路径）
  // [S] 2026-11-21 批次 7（鼠标 E2E）：OtherMouse 系（type 25/26/27）官方显式置
  // kCGMouseEventButtonNumber(field3)=button（clickAtPoint 0x1a94c-0x1a98c 双事件；
  // PerformGlobalDrag 0x4e7d0/0x4e8ac、dragToPid 0x1f4dc 族同形——cmp type-0x19≤2 门）。
  if (type == kCGEventOtherMouseDown || type == kCGEventOtherMouseUp ||
      type == kCGEventOtherMouseDragged)
    CGEventSetIntegerValueField(e, kCGMouseEventButtonNumber, (int64_t)button);
  // [S] 批次 7：clickState≥1 时置 kCGMouseEventClickState(field1)——官方 clickAtPoint
  // 每对 down/up 置 i=1..clicks（0x1a9b8-0x1a9d4 首对、0x1ab24-0x1ab40 循环对）；
  // drag 族官方不置（无 field1 调用点）。受控 E2E：无此字段 AppKit clickCount=0、
  // doubleClick 不选词；置后 clickCount=1,2 选词命中（batches/mouse-interaction.md #3）。
  if (clickState >= 1) CGEventSetIntegerValueField(e, kCGMouseEventClickState, (int64_t)clickState);
  CGEventPost(kCGHIDEventTap, e);
  CFRelease(e);
  return true;
}
// [S] 官方时间戳模式（_CGEventSetTimestamp 为真实导入符号；EnforceActiveState@0x5b73c/
// 0x5bbb0/0x5bbe0/0x5bc04 等 5 处同型）：每事件投递前
// CGEventSetTimestamp(e, clock_gettime_nsec_np(8))（mov w0,#0x8=CLOCK_UPTIME_RAW，纳秒）
// 再 CGEventPostToPid(pid,e)。焦点域批次（5i）已接入消费：DroraEnforceActiveState
// 基事件与合成点击 down/up 三投递点逐事件取时（与官方逐点对齐）。
// [I] 修饰段→CG flags：官方键名簇 [S]（0xab3a4 起连续字符串）含 cmd/command/option/alt/
// control/ctrl/shift 六名，clickAtPoint/drag 的 modifiers 字符串按 '+' 分段解析；未知名→false。
static bool ModifierSegFlags(const std::string &seg, CGEventFlags *f) {
  if (seg == "cmd" || seg == "command") { *f |= kCGEventFlagMaskCommand; return true; }
  if (seg == "option" || seg == "alt") { *f |= kCGEventFlagMaskAlternate; return true; }
  if (seg == "control" || seg == "ctrl") { *f |= kCGEventFlagMaskControl; return true; }
  if (seg == "shift") { *f |= kCGEventFlagMaskShift; return true; }
  return false;
}
// [I] 鼠标 modifiers 和弦：全部段必须是修饰名；失败时调用方按无修饰处理（不拦截点击本体）。
static bool ParseModifierChord(const std::string &s, CGEventFlags *flags) {
  CGEventFlags f = 0;
  size_t start = 0;
  while (true) {
    size_t plus = s.find('+', start);
    std::string seg = s.substr(start, plus == std::string::npos ? std::string::npos : plus - start);
    if (!ModifierSegFlags(seg, &f)) return false;
    if (plus == std::string::npos) break;
    start = plus + 1;
  }
  *flags = f;
  return true;
}
// [S] 官方 ModifierFlags(const string&)@0x5c464（background_input_macos.mm）逐指令还原：
// 对整个串做子串搜索（memchr 首字符+逐字节比对），命中即 OR 位——cmd|command→0x100000、
// shift→0x20000、opt|alt→0x80000、ctrl|control→0x40000（mov w19,#0x100000 / orr #0x20000 /
// orr #0x80000 / orr #0x40000；与 SDK CGEventTypes.h 的 NX_*/kCGEventFlagMask* 宏值一致，
// 本机头文件已核）。大小写敏感（无 tolower）、无 '+' 分段语义、永不失败（0=无修饰）。
// [E] clickAtPoint(1,2,"zzz",1,"cmd+x+y+垃圾")/42 不因 modifiers 抛错（层2b 按钮错）——
// modifiers 解析不产生用户可见拒绝面；flags 值属 CGEventFlagBandit 不可观测面，按 [S] 复刻。
__attribute__((used))  // [b21-f1] 防 -O3 内联消隐（官方 0x5c464 独立发射在位——主 TU 原位回迁后与 bg 副本同名 join）
static uint64_t ModifierFlags(const std::string &s) {
  uint64_t f = 0;
  if (s.find("cmd") != std::string::npos || s.find("command") != std::string::npos)
    f |= kCGEventFlagMaskCommand;
  if (s.find("shift") != std::string::npos) f |= kCGEventFlagMaskShift;
  if (s.find("opt") != std::string::npos || s.find("alt") != std::string::npos)
    f |= kCGEventFlagMaskAlternate;
  if (s.find("ctrl") != std::string::npos || s.find("control") != std::string::npos)
    f |= kCGEventFlagMaskControl;
  return f;
}
// [批次25 mods25] ClickAtPoint / Drag 位于 ParseModifierFlags 定义点（下方 ToPid 段）之前，先行声明。
static uint32_t ParseModifierFlags(const std::string &s);
Napi::Value MoveTo(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0) || !IsArgNumber(info, 1)) {
    Napi::TypeError::New(env, "moveTo(x, y) expects two numbers").ThrowAsJavaScriptException();
    return env.Undefined();
  }
  double x = info[0].As<Napi::Number>().DoubleValue();
  double y = info[1].As<Napi::Number>().DoubleValue();
  // [E] 二段校验：官方 moveTo(NaN,NaN)/(Infinity,1) → TypeError（[S] 同文案逐字）。
  if (!std::isfinite(x) || !std::isfinite(y)) {
    Napi::TypeError::New(env, "moveTo coordinates must be finite").ThrowAsJavaScriptException();
    return env.Undefined();
  }
  if (!AxTrustedNoPrompt()) return Napi::Boolean::New(env, false);  // [批次25 axgate25] [E] 未授权态官方 false（[S] 数值校验之后、枚举校验之前）
  // [批次25 mousestate25] [S] 官方 MoveTo@0x1ade8 后段（0x1b248-0x1b474）按状态字分三支：
  //   状态 2（左键由 mouseDown("left") 按住）→ 发 LeftMouseDragged(6)@(x,y)，令牌 ≥1 置 userData
  //     （0x1b260-0x1b2e0），状态不变；
  //   状态 0 → CAS 0→3（失败 false）→ 幽灵光标开启：只 PublishGhostMoveForTarget、不发真实事件、
  //     清状态返 true（0x1b3b4-0x1b3dc）；关闭：自建 CombinedSessionState（0） 源发 MouseMoved(5)@(x,y)，
  //     清状态返「事件建成」（0x1b414-0x1b470）；
  //   状态 1/3（按下占位中 / 复合操作进行中）→ false（0x1b3e4）。
  // [E] 旧稿恒发 LeftMouseDragged(6)——批次 7 为修「hover 不动」把 type5 改成 type6，真因是共享
  // CombinedSessionState 事件源；官方空闲支是 type5 + 每次自建 CombinedSessionState（0） 源。
  // [S] 0x1b1c8/0x1b1d8（批次 c2-deep-batch12）：可选目标参 idx 2/3 解析，投递后
  // PublishGhostMoveForTarget 发布。
  const int32_t gKind = OptionalGhostTargetPid(info, 2);
  const uint32_t gJ = OptionalGhostTargetWindowId(info, 3);
  const int32_t state = g_syntheticMouseState.load(std::memory_order_acquire);
  if (state == 2) {
    const int64_t click = g_syntheticMouseClick.load(std::memory_order_acquire);
    CGEventSourceRef src = CGEventSourceCreate(kCGEventSourceStateCombinedSessionState);
    if (src == nullptr) return Napi::Boolean::New(env, false);  // [S] 0x1b404（状态不变）
    const bool dragged = PostSyntheticMouseButtonEvent(src, kCGEventLeftMouseDragged,
                                                       CGPointMake(x, y), kCGMouseButtonLeft, click);
    CFRelease(src);
    if (dragged) PublishGhostMoveForTarget(x, y, gKind, gJ);  // [S] 0x1b2d8
    return Napi::Boolean::New(env, dragged);
  }
  if (state != 0) return Napi::Boolean::New(env, false);  // [S] 0x1b3e4
  if (!CasSyntheticMouseState(0, 3)) return Napi::Boolean::New(env, false);  // [S] 0x1b3a4-0x1b3f4
  if (ghost_cursor_enabled()) {
    PublishGhostMoveForTarget(x, y, gKind, gJ);
    g_syntheticMouseState.store(0, std::memory_order_release);
    return Napi::Boolean::New(env, true);
  }
  CGEventSourceRef src = CGEventSourceCreate(kCGEventSourceStateCombinedSessionState);
  if (src == nullptr) {
    g_syntheticMouseState.store(0, std::memory_order_release);  // [S] 0x1b4b0
    return Napi::Boolean::New(env, false);
  }
  CGEventRef mv = CGEventCreateMouseEvent(src, kCGEventMouseMoved, CGPointMake(x, y),
                                          kCGMouseButtonLeft);  // [S] 0x1b424 mov w1,#0x5
  const bool ok = mv != nullptr;
  if (mv != nullptr) {
    CGEventPost(kCGHIDEventTap, mv);
    CFRelease(mv);
  }
  CFRelease(src);
  g_syntheticMouseState.store(0, std::memory_order_release);
  return Napi::Boolean::New(env, ok);
}
// —— preventActivation 门控（residual-sweep 2026-11-20 新取证域）——
// [S] 0xbb000+0xe71 全字节读写点扫描：PreventActivation(0xefec 置1)/
// ReenableActivation(0xf0a4 清0)/IsFocusStealPrevented(0xf170 直读) +
// 12 个输入/激活函数读取点。校验前门控 [E]（gated typeTextGlobal(42)→false 不抛）：
// clickAtPoint/scrollAt/drag/dragAsync/typeTextGlobal/pressKeyGlobal/holdKeyGlobal/
// holdKeyGlobalAsync/keyDownGlobal/keyUpGlobal；校验后门控 [E]（gated
// activateApplication("x") 仍抛 TypeError、activateWindow(705,"x",158)→false）：
// activateApplication/activateWindow。同步面命中 → Boolean false；async 面 →
// resolved-false promise（[S] 0x1c624 b ResolvedBoolPromise）。v1 残差格
// typeTextGlobal[""]（A=false B=true）的真根因即本门控（官方矩阵序 preventActivation
// 先于 typeTextGlobal 生效）。标注：官方空文本非门控态为 true（fresh 探针），生成器
// 旧注释「官方 ("") → true」在该前提（未门控）下成立，保留其空串走完整 post 路径行为。
static bool g_focusStealPrevented = false;
// [S] 0xbb000+0xe72 输入 hold 取消锁存（官方 CancelPendingInputHolds 0x261e4 读+写；
// typeTextGlobal +0x33c / pressKeyGlobal +0x310 / keyDown/keyUpGlobal +0x308 校验后读取
// → 恒 false；[E] cph-probe：cancel 后 ttg("")=false，reenableActivation 不清）。
// 定义前移至此（首个消费点 TypeTextGlobal 在下方，原定义行由下方锚删除）。
static bool g_inputQueueClosed = false;
// —— misc-review 批（2026-11-20）全局键盘四面官方双门 [S] ——
// 共享输入 mutex（0xbb000+0xc00）与 0xe72 读取锁（0xbc0）：typeTextGlobal@0x21f04 /
// pressKeyGlobal@0x22664 / keyDownGlobal@0x26590 / keyUpGlobal@0x26a78 均
// try_lock(0xc00) 失败→false（0x21f08 cbz→0x221bc w25=0 路径），成功后在 0xbc0
// 锁内读 0xe72（0x21f0c-0x21f2c），投递完解锁（0x22200）；InputWorker::Execute@0x47ab4
// 同把 try_lock（失败→error "input_busy"），持锁跑完整投递循环（chunk 间
// this_thread::sleep_for 0x7a1200=8ms）。
// [E] 复核（2026-11-20 misc-review 探针，官方侧）：typeTextToPid(999999,'x'×1024)
// worker 实测在途 ~520ms 期间 typeTextGlobal(42) 密集采样 216+ 次恒抛 TypeError
// （无 gate-false）；holdKeyToPid(999999,'a',3s) 挂起期间同测恒 throw——该门在 JS
// 单线程可观测面内不暴露（竞态窗口仅工作线程真实持锁投递时存在，安全探针面（死 pid）
// 不可达）。本实现为结构对齐：同线程调用无竞争，行为零变化（演练探针复验）。
static std::mutex g_inputStateMutex;  // [S] 0xbc0：0xe72 读取锁（官方锁序）
static std::mutex g_inputPostMutex;   // [S] 0xc00：投递串行 try_lock 在途门
// [S] 官方四面在 string 校验后、长度/和弦检查前读
// AXIsProcessTrustedWithOptions({kAXTrustedCheckOptionPrompt:false})，不信任→false
// （typeTextGlobal@0x21cc4-0x21d28；pressKey@0x22648 / keyDown@0x26574 /
// keyUp@0x26a5c 同构）。探针环境受信任不可观测；未信任环境（TCC 拒绝）为真实行为差。
static bool AxTrustedNoPrompt() {
  const void *keys[1] = {kAXTrustedCheckOptionPrompt};
  const void *vals[1] = {kCFBooleanFalse};
  CFDictionaryRef opts = CFDictionaryCreate(kCFAllocatorDefault, keys, vals, 1,
                                            &kCFTypeDictionaryKeyCallBacks,
                                            &kCFTypeDictionaryValueCallBacks);
  bool trusted = opts != nullptr && AXIsProcessTrustedWithOptions(opts);
  if (opts != nullptr) CFRelease(opts);
  return trusted;
}
static std::string LowerTrim(std::string s);  // [批次25 glob25] 定义在 MouseUp 之后；ClickAtPoint 位于定义点之前
Napi::Value ClickAtPoint(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (g_focusStealPrevented) return Napi::Boolean::New(env, false);  // [S]+[E] 前置于校验
  // [E] 层1 元数/类型：[]/[1]/[1,2]/[1,2,3]/[1,2,3,4] 同文案抛；modifiers 第5参官方不做
  // 类型校验（v1 矩阵 [1,2,"left",1,42] → true 不抛），故此处不再检查 IsString。
  if (!IsArgNumber(info, 0) || !IsArgNumber(info, 1) || !IsArgString(info, 2) ||
      !IsArgNumber(info, 3)) {
    Napi::TypeError::New(env,
        "clickAtPoint(x, y, button, clicks, modifiers?) expects two numbers, a button string, "
        "a click count, and an optional modifiers string")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  double x = info[0].As<Napi::Number>().DoubleValue();
  double y = info[1].As<Napi::Number>().DoubleValue();
  std::string buttonStr = info[2].As<Napi::String>().Utf8Value();
  // [批次25 glob25] [S] 官方 Utf8Value 后先过 LowerTrim（转小写 + 去首尾空白）再 ResolveMouseButton
  // ——[E] clickAtPoint(…,"LEFT") / drag(…,"LEFT") 官方 true，我方修前 TypeError。
  buttonStr = LowerTrim(buttonStr);
  double clicksD = info[3].As<Napi::Number>().DoubleValue();
  // [E] 层2a 有限坐标+整数 1..3 clicks：(1,2,"left",0)/(NaN,2,"left",1)/(1,2,"left",4)
  // 均抛；(NaN,2,"zzz",0) 证明层2a 先于层2b；(1,2,"zzz",1.5)/(1,2,"zzz",2.5) 亦此层文案
  // （2026-11-20 双addon探针：官方 1.5 抛 "clickAtPoint requires finite coordinates and
  // 1..3 clicks" 而非按钮错）——文案无 integer 字样但含整数校验。
  if (!std::isfinite(x) || !std::isfinite(y) || clicksD < 1 || clicksD > 3 ||
      clicksD != std::floor(clicksD)) {
    Napi::TypeError::New(env, "clickAtPoint requires finite coordinates and 1..3 clicks")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  if (!AxTrustedNoPrompt()) return Napi::Boolean::New(env, false);  // [批次25 axgate25] [E] 未授权态官方 false（[S] 数值校验之后、枚举校验之前）
  // [E] 层2b 按钮枚举：(1,2,"zzz",1) 抛。
  if (!IsValidButton(buttonStr)) {
    Napi::TypeError::New(env, "clickAtPoint: button must be 'left', 'right', or 'middle'")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  // [S] 官方 flags 解析序（ClickAtPoint 0x1a7a0-0x1a80c，批次 7 micro-stray S4）：
  //  ParseModifierFlags(第5参)（0x1a7a0，本仓 ModifierFlags=0x5c464 同构子串
  //  搜索）结果非零 → 直接用解析位（0x1a7a8 cbnz 短路）；结果为 0 时二分：
  //  第5参串非空（0x1a7ac-0x1a7c0 size 判）→ 恒 0 不回落（0x1a7c4 mov x23,#0）；
  //  第5参缺/空串 → 取实况修饰键 CGEventSourceFlagsState(0)&0x9e0000（0x1a800-0x1a80c
  //  ——kCGEventSourceStateCombinedSessionState，0x9e0000=fn|cmd|alt|ctrl|shift 五位
  //  掩码，U 符号 _CGEventSourceFlagsState 补）。注入保真：无 modifiers 参时点击
  //  事件携带用户实况按住的修饰键（每个 down/up 事件 SetFlags，非零时 0x1a92c
  //  cbz 跳过——PostMouseEvent flags!=0 门同形）。
  CGEventFlags flags = 0;
  {
    const bool hasModArg = info.Length() > 4 && info[4].IsString();
    const std::string modStr =
        hasModArg ? info[4].As<Napi::String>().Utf8Value() : std::string();
    // [批次25 mods25] [S] 0x1a7a0：官方用 ParseModifierFlags（'+' 分段、大小写不敏感、别名归一），
    // 不是子串搜索的 ModifierFlags。缺席时 modStr 为空 → 解析为 0 → 走实况回落。
    const uint64_t parsed = ParseModifierFlags(modStr);
    if (parsed != 0)
      flags = (CGEventFlags)parsed;  // [S] 0x1a7a4+0x1a7a8 非零短路
    else if (modStr.empty())
      flags = (CGEventFlags)(CGEventSourceFlagsState(
          (CGEventSourceStateID)kCGEventSourceStateCombinedSessionState) & 0x9e0000);  // [S] 0x1a80c（w0=0）
    // else：非空串解析为 0 → 恒 0（0x1a7c4）
  }
  CGPoint pt = CGPointMake(x, y);
  const int button = ButtonForString(buttonStr);
  const CGEventType downType = button == 0 ? kCGEventLeftMouseDown
                           : button == 1 ? kCGEventRightMouseDown : kCGEventOtherMouseDown;
  const CGEventType upType = button == 0 ? kCGEventLeftMouseUp
                         : button == 1 ? kCGEventRightMouseUp : kCGEventOtherMouseUp;
  const bool isLeft = buttonStr == "left";
  const int clicks = (int)clicksD;  // [E] 层2a 已含整数校验，截断仅为类型收敛
  // [批次25 mousestate25] [S] 官方 ClickAtPoint@0x1a810-0x1ac3c 核心：CAS 状态 0→3（失败 false，
  // 0x1a824）→ 每次调用自建 CombinedSessionState（0） 事件源（失败清状态 false，0x1a830-0x1a8c0）→ 每一对
  // down/up：left 先 pip_prepare_synthetic_pointer_down（-1 → false，0x1a86c-0x1a888）→ 两事件都
  // 建成才继续（0x1a8d4-0x1a92c）→ flags 非零才 SetFlags → OtherMouse 系置 buttonNumber →
  // 令牌 ≥1 置 userData(field 42) → clickState(field 1)=i → 投递 → 尾随：flags 非零才发
  // moved@pt(flags=0)（建成失败整体 false，0x1abb4-0x1abfc）→ 首对事件建成才发布幽灵点击
  //（官方 [sp+0x14]，0x1a844-0x1a8e8）→ 清令牌/状态字。
  // 旧稿用共享 CombinedSessionState 事件源、无状态机、不置令牌、尾随 moved 仅在成功时发。
  if (!CasSyntheticMouseState(0, 3)) return Napi::Boolean::New(env, false);
  bool ok = true;
  bool firstPairCreated = false;
  CGEventSourceRef src = CGEventSourceCreate(kCGEventSourceStateCombinedSessionState);
  if (src == nullptr) {
    ResetSyntheticMouseState();
    return Napi::Boolean::New(env, false);
  }
  for (int i = 1; i <= clicks && ok; i++) {
    int64_t token = 0;
    if (isLeft) {
      token = pip_prepare_synthetic_pointer_down(x, y);
      if (token == -1) {
        ok = false;
        break;
      }
    }
    CGEventRef down = CGEventCreateMouseEvent(src, downType, pt, (CGMouseButton)button);
    CGEventRef up = CGEventCreateMouseEvent(src, upType, pt, (CGMouseButton)button);
    if (down == nullptr || up == nullptr) {
      if (down != nullptr) CFRelease(down);
      if (up != nullptr) CFRelease(up);
      ok = false;
      break;
    }
    if (flags != 0) {
      CGEventSetFlags(down, flags);
      CGEventSetFlags(up, flags);
    }
    if (IsOtherMouseType(downType))
      CGEventSetIntegerValueField(down, kCGMouseEventButtonNumber, (int64_t)button);
    if (IsOtherMouseType(upType))
      CGEventSetIntegerValueField(up, kCGMouseEventButtonNumber, (int64_t)button);
    if (token >= 1) {
      CGEventSetIntegerValueField(down, kCGEventSourceUserData, token);
      CGEventSetIntegerValueField(up, kCGEventSourceUserData, token);
    }
    // [S] 批次 7：每对 down/up 置 clickState=i（首对 0x1a9b8-0x1a9d4、循环对 0x1ab24-0x1ab40）。
    CGEventSetIntegerValueField(down, kCGMouseEventClickState, (int64_t)i);
    CGEventSetIntegerValueField(up, kCGMouseEventClickState, (int64_t)i);
    CGEventPost(kCGHIDEventTap, down);
    CGEventPost(kCGHIDEventTap, up);
    CFRelease(down);
    CFRelease(up);
    if (i == 1) firstPairCreated = true;
  }
  if (flags != 0) {  // [S] 0x1abb4 cbz x23：flags 非零才尾随 moved@pt 并置 flags=0
    CGEventRef mv = CGEventCreateMouseEvent(src, kCGEventMouseMoved, pt, kCGMouseButtonLeft);
    if (mv == nullptr) {
      ok = false;
    } else {
      CGEventSetFlags(mv, 0);
      CGEventPost(kCGHIDEventTap, mv);
      CFRelease(mv);
    }
  }
  // [S] 0x1ac00-0x1ac14：投递成功位门（首对事件建成）后 PublishGhostClickForTarget
  //（可选目标参 idx 5/6，批次 c2-deep-batch12）。
  if (firstPairCreated)
    PublishGhostClickForTarget(x, y, OptionalGhostTargetPid(info, 5),
                               OptionalGhostTargetWindowId(info, 6));
  CFRelease(src);
  ResetSyntheticMouseState();  // [S] 0x1ac20-0x1ac30
  return Napi::Boolean::New(env, ok);
}
Napi::Value MouseDown(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgString(info, 0)) {
    Napi::TypeError::New(env, "mouseDown(button) expects a button string").ThrowAsJavaScriptException();
    return env.Undefined();
  }
  if (!AxTrustedNoPrompt()) return Napi::Boolean::New(env, false);  // [批次25 axgate25] [E] 未授权态官方 false（[S] 0x1d040-0x1d068：数值校验之后、枚举校验之前）
  std::string b = info[0].As<Napi::String>().Utf8Value();
  // [批次25 glob25] [S] 官方 Utf8Value 后先过 LowerTrim（转小写 + 去首尾空白）再 ResolveMouseButton
  // ——[E] clickAtPoint(…,"LEFT") / drag(…,"LEFT") 官方 true，我方修前 TypeError。
  b = LowerTrim(b);
  CGEventType downType = kCGEventLeftMouseDown, upType = kCGEventLeftMouseUp,
               dragType = kCGEventLeftMouseDragged;
  CGMouseButton btn = kCGMouseButtonLeft;
  // [E] 二段按钮枚举：官方 ("zzz") → TypeError（[S] 0x1d224-0x1d294 同文案逐字）。
  if (!ResolveMouseButton(b, downType, upType, dragType, btn)) {
    Napi::TypeError::New(env, "mouseDown: button must be 'left', 'right', or 'middle'")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  const bool isLeft = b == "left";  // [S] 0x1d228-0x1d2d4
  // [批次25 mousestate25] [S] left：CAS 状态 0→1（失败 false，0x1d32c-0x1d354）；其它按钮不占位。
  bool acquired = false;
  if (isLeft) {
    acquired = CasSyntheticMouseState(0, 1);
    if (!acquired) return Napi::Boolean::New(env, false);
  }
  const CGPoint p = SyntheticPointerLocation();
  int64_t click = 0;
  if (isLeft) {
    // [S] 0x1d510-0x1d538：PiP 合成指针握手；-1 → 已占位则回滚状态、不发事件。
    click = pip_prepare_synthetic_pointer_down(p.x, p.y);
    if (click == -1) {
      if (acquired) g_syntheticMouseState.store(0, std::memory_order_release);
      return Napi::Boolean::New(env, false);
    }
  }
  CGEventSourceRef src = CGEventSourceCreate(kCGEventSourceStateCombinedSessionState);  // [S] 0x1d3a8
  if (src == nullptr) {
    if (acquired) g_syntheticMouseState.store(0, std::memory_order_release);  // [S] 0x1d4ec-0x1d4f8
    return Napi::Boolean::New(env, false);
  }
  const bool ok = PostSyntheticMouseButtonEvent(src, downType, p, btn, click);
  if (ok) {
    // [S] 0x1d424-0x1d434：ghost 开启 → ghost_cursor_move_to_current_target。
    if (ghost_cursor_enabled()) ghost_cursor_move_to_current_target(p.x, p.y);
    // [S] 0x1d438-0x1d462：left → 令牌入 0xbbf98、状态=2。
    if (isLeft) {
      g_syntheticMouseClick.store(click, std::memory_order_release);
      g_syntheticMouseState.store(2, std::memory_order_release);
    }
  }
  CFRelease(src);
  // [S] 0x1d46c-0x1d488：事件建成失败且已占位 → 清令牌/状态字。
  if (!ok && acquired) ResetSyntheticMouseState();
  return Napi::Boolean::New(env, ok);
}
Napi::Value MouseUp(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgString(info, 0)) {
    Napi::TypeError::New(env, "mouseUp(button) expects a button string").ThrowAsJavaScriptException();
    return env.Undefined();
  }
  std::string b = info[0].As<Napi::String>().Utf8Value();
  // [批次25 glob25] [S] 官方 Utf8Value 后先过 LowerTrim（转小写 + 去首尾空白）再 ResolveMouseButton
  // ——[E] clickAtPoint(…,"LEFT") / drag(…,"LEFT") 官方 true，我方修前 TypeError。
  b = LowerTrim(b);
  CGEventType downType = kCGEventLeftMouseDown, upType = kCGEventLeftMouseUp,
               dragType = kCGEventLeftMouseDragged;
  CGMouseButton btn = kCGMouseButtonLeft;
  // [E] 二段按钮枚举：官方 ("zzz") → TypeError（[S] 0x1d8c8-0x1d940 同文案逐字）。
  if (!ResolveMouseButton(b, downType, upType, dragType, btn)) {
    Napi::TypeError::New(env, "mouseUp: button must be 'left', 'right', or 'middle'")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  const bool isLeft = b == "left";
  // [批次25 mousestate25] [S] 官方 MouseUp 两支互斥：left → 状态字须为 2，否则 false
  //（0x1d978-0x1d988，**不查 AX 信任**——左键只可能经已过信任门的 mouseDown 进入状态 2）；
  // 非 left → AXIsProcessTrustedWithOptions（0x1d9c0-0x1da20），不查状态字。
  // [E] B/mouseDownUp/up-without-down：无对应 mouseDown 的 mouseUp("left") 官方 false，旧稿照发。
  if (isLeft) {
    if (g_syntheticMouseState.load(std::memory_order_acquire) != 2)
      return Napi::Boolean::New(env, false);
  } else if (!AxTrustedNoPrompt()) {
    return Napi::Boolean::New(env, false);
  }
  const CGPoint p = SyntheticPointerLocation();
  // [S] 0x1dbc8-0x1dbd4：left 取 0xbbf98 令牌随事件带走；其它按钮 0。
  const int64_t click = isLeft ? g_syntheticMouseClick.load(std::memory_order_acquire) : 0;
  CGEventSourceRef src = CGEventSourceCreate(kCGEventSourceStateCombinedSessionState);  // [S] 0x1dae4
  if (src == nullptr) return Napi::Boolean::New(env, false);  // [S] 0x1db9c（状态不变）
  const bool ok = PostSyntheticMouseButtonEvent(src, upType, p, btn, click);
  if (ok) {
    if (ghost_cursor_enabled()) ghost_cursor_move_to_current_target(p.x, p.y);  // [S] 0x1db64-0x1db74
    // [S] 0x1dc20-0x1dc30：left → 0xbbf98 清零、状态=0。
    if (isLeft) ResetSyntheticMouseState();
  }
  CFRelease(src);
  return Napi::Boolean::New(env, ok);  // [S] 0x1dc34-0x1dc48：返回「事件建成」；建成失败状态不变
}
// [S] 官方 LowerTrim(string)（nm 符号 __ZN12_GLOBAL__N_19LowerTrimE…；ScrollAt@
// 0x1b980 调用点：Utf8Value 后先 LowerTrim 再 eq "up"/"down"/"left"/"right"）——
// direction 解析前转小写+去首尾空白。[E] 同族 scrollToPid(NP,1,2,3,"UP")→promise true
// （2026-11-20 双addon探针）；ASCII 手写转换避免 locale 头依赖。
static std::string LowerTrim(std::string s) {  // C1SYM12：官方 LowerTrim(STR) 按值（体返回局部拷贝，形态对齐）
  size_t b = 0, e = s.size();
  while (b < e && (s[b] == ' ' || s[b] == '\t' || s[b] == '\r' || s[b] == '\n')) b++;
  while (e > b && (s[e - 1] == ' ' || s[e - 1] == '\t' || s[e - 1] == '\r' || s[e - 1] == '\n')) e--;
  std::string out;
  out.reserve(e - b);
  for (size_t i = b; i < e; i++) {
    char c = s[i];
    out.push_back((char)(c >= 'A' && c <= 'Z' ? c - 'A' + 'a' : c));
  }
  // [S] 批次24 输入时序（G1）：官方 LowerTrim@0x48c58 尾段别名归一化
  // （0x48e04-0x490f0 逐字比较+SSO 直写）：cmd/⌘→command（0x49070 写 7B
  // "command"；⌘ 比较点 0x48e98 半字 0x8ce2+字节 0x98）、return→enter（0x490ac
  // 写 5B；比较点 0x48e18 w11=0x75746572 "retu"+0x48e28 w10=0x6e72 "rn"）、
  // escape→esc（0x490e0 写 3B；0x48e50 "esca"+0x48e58 "pe"）、option→alt
  // （0x48ff4 写 3B "alt"）、control→ctrl（0x48f48 尾调串构造，字面 0xab2e2）。
  // 根因（G1）：旧实现仅小写+trim，ParseKeyChord 终键 token 裸名入列，ToPid
  // 终键 up 走官方键名 thin 形（PostKeyEventToPid@0x49d5c 直查 84 表——0x49d90
  // bl KeycodeForKey 无再归一化）："return"/"escape" 不在表 → up 缺发、序列
  // false（矩阵 B/pressKeyToPid/return|escape：官方 keyDown+keyUp kc=36/53
  // 成对 ret=true；我方仅 keyDown ret=false）。消费端 ParseKeyToken 自带同款
  // 幂等归一化（批次6 ⑤ return→enter 段保留），历批解析面零变化；ScrollAt/
  // ScrollToPid 四向名（up/down/left/right）无别名交叠，值面不变。
  if (out == "cmd" || out == "\xe2\x8c\x98") out = "command";
  else if (out == "return") out = "enter";
  else if (out == "escape") out = "esc";
  else if (out == "option") out = "alt";
  else if (out == "control") out = "ctrl";
  return out;
}
Napi::Value ScrollAt(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (g_focusStealPrevented) return Napi::Boolean::New(env, false);  // [S] 0x1b5cc 前置门控
  if (!IsArgNumber(info, 0) || !IsArgNumber(info, 1) || !IsArgNumber(info, 2) ||
      !IsArgString(info, 3)) {
    Napi::TypeError::New(env,
        "scrollAt(x, y, delta, direction) expects x, y, delta, and a direction string")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  double x = info[0].As<Napi::Number>().DoubleValue();
  double y = info[1].As<Napi::Number>().DoubleValue();
  double delta = info[2].As<Napi::Number>().DoubleValue();
  // [S] 官方 ScrollAt@0x1b974-0x1b9c8：Utf8Value 后经 LowerTrim（转小写+trim）再 eq 四向
  // ——大小写/首尾空白宽容；[E] 同族 scrollToPid(NP,1,2,3,"UP")→true。
  std::string dir = LowerTrim(info[3].As<Napi::String>().Utf8Value());
  // [E] 层2a 有限坐标+整数 delta 1..100：(1,2,0,"up")/(1,2,101,"up")/(NaN,2,0,"zzz") 均此错；
  // NaN/Inf 经区间比较同归此支（文案 integer 字样→非整数亦抛）。
  if (!std::isfinite(x) || !std::isfinite(y) || delta < 1 || delta > 100 ||
      delta != std::floor(delta)) {
    Napi::TypeError::New(env,
        "scrollAt requires finite coordinates and an integer delta from 1 to 100")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  if (!AxTrustedNoPrompt()) return Napi::Boolean::New(env, false);  // [批次25 axgate25] [E] 未授权态官方 false（[S] 数值校验之后、枚举校验之前）
  // [E] 层2b 方向枚举：(1,2,3,"zzz") 此错（层2a 之后）。
  if (dir != "up" && dir != "down" && dir != "left" && dir != "right") {
    Napi::TypeError::New(env, "scrollAt: direction must be 'up', 'down', 'left', or 'right'")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  int32_t v = 0, h = 0;
  if (dir == "up") v = (int32_t)delta;
  else if (dir == "down") v = -(int32_t)delta;
  else if (dir == "left") h = -(int32_t)delta;
  else h = (int32_t)delta;
  // [批次25 mousestate25] [S] 官方 ScrollAt@0x1bb30-0x1bc08：CAS 状态 0→3（失败 false，0x1bb44）
  // → 自建 CombinedSessionState（0） 事件源（失败清状态 false，0x1bc0c）→ mouseMoved(5)@(x,y)（建成失败软跳过，
  // 0x1bb78）→ CGEventCreateScrollWheelEvent2(src, Pixel, 2, v, h, 0) 投递（建成后才发布幽灵移动，
  // 0x1bbd8 在 cbz 之内）→ 清状态，返回「滚轮事件建成」。
  // [E] 旧稿对滚轮事件多调一次 CGEventSetLocation（官方本函数无此调用，0x1bb90-0x1bba8 直入
  // Event2 六参；落点完全由前置 move 承载），且无状态机、用共享事件源。
  if (!CasSyntheticMouseState(0, 3)) return Napi::Boolean::New(env, false);
  CGEventSourceRef src = CGEventSourceCreate(kCGEventSourceStateCombinedSessionState);
  if (src == nullptr) {
    g_syntheticMouseState.store(0, std::memory_order_release);
    return Napi::Boolean::New(env, false);
  }
  CGEventRef mv = CGEventCreateMouseEvent(src, kCGEventMouseMoved, CGPointMake(x, y),
                                          kCGMouseButtonLeft);
  if (mv != nullptr) {
    CGEventPost(kCGHIDEventTap, mv);
    CFRelease(mv);
  }
  // [S] 2026-11-21 批次 6 ②：官方 scroll 面（0x1bba8）用非 variadic
  // CGEventCreateScrollWheelEvent2(src, kCGScrollEventUnitPixel, 2, v, h, 0)（六参；wheel3 恒 0）。
  CGEventRef e = CGEventCreateScrollWheelEvent2(src, kCGScrollEventUnitPixel, 2, v, h, 0);
  if (e != nullptr) {
    CGEventPost(kCGHIDEventTap, e);
    CFRelease(e);
    // [S] 0x1b99c/0x1b9ac+0x1bbd8（批次 c2-deep-batch12）：可选目标参 idx 4/5，
    // 滚轮投递后 PublishGhostMoveForTarget 发布。
    PublishGhostMoveForTarget(x, y, OptionalGhostTargetPid(info, 4),
                              OptionalGhostTargetWindowId(info, 5));
  }
  CFRelease(src);
  g_syntheticMouseState.store(0, std::memory_order_release);
  return Napi::Boolean::New(env, e != nullptr);
}
// —— ⑤ text 上限单位收口（2026-11-20）——
// [S] 官方上限比较对象是 UTF-16 code units：TypeTextGlobal@0x21eb8 bl Utf16Value →
// 0x21ec4 ldr x8,[sp,#0x18]（u16string size）→ 0x21ec8 cmp x8,#0x401；
// QueueTypeTextToPid@0x44880 ldr x8,[x2,#8]（u16string size）→ 0x44884 cmp x8,#0x401。
// [E] typeTextToPid(NP, é×600)（1200B/600u16）→true、中×700→true、😀×500→true、
// 😀×513（1026u16）→false（2026-11-20 双addon探针，NP 死 pid 无接收者）。
static size_t Utf16LengthOfUtf8(const std::string &s) {
  size_t units = 0;
  for (size_t i = 0; i < s.size();) {
    unsigned char c = (unsigned char)s[i];
    size_t len = c < 0x80 ? 1 : (c & 0xE0) == 0xC0 ? 2 : (c & 0xF0) == 0xE0 ? 3
               : (c & 0xF8) == 0xF0 ? 4 : 1;
    if (i + len > s.size()) len = 1;
    units += len == 4 ? 2 : 1;  // 增补平面（U+10000..）为代理对 2 units，其余 1
    i += len;
  }
  return units;
}
// —— keyboard-e2e 批（2026-11-21）：全局键盘系切官方 ParseKeyChord 解析族 ——
// [S] 官方 PressKeyGlobal@0x225ac（首查在 AX 信任门 0x22648 前）/#2@0x22700（在途
// 锁内）、KeyDownGlobal@0x264d8、KeyUpGlobal@0x269c0、HoldKeyGlobal@0x252f4、
// HoldKeyGlobalAsync@0x25998 一律 bl ParseKeyChord(string)（token vector 族）；
// PostKeyEventGlobal@0x4f21c=KeycodeForKey→CGEventSourceCreate→Create→无条件
// SetFlags→CGEventPost（kCGHIDEventTap），无 unicode 兜底。旧推断族
// PostUnicodeText/KeyNameToCode/CharToAnsiCode/ResolveKeyChord/PostKeyEvent 退役。
// 解析器定义在 ToPid 段（下方），此处前置声明（默认实参保留在定义处）。
static bool ParseKeyToken(const std::string &tok, bool &isMod, uint32_t &modBit,
                          uint16_t &keycode, bool &needShift);
static bool ParseKeyChord(const std::string &text, uint16_t &keycode, uint32_t &mods,
                          bool &needShift,
                          std::vector<std::pair<std::string, uint32_t>> *modTokensOut,
                          std::string *finalKeyOut);
// [S] 键码名事件（官方 PostKeyEventGlobal@0x4f21c 等价）：ParseKeyToken 归一化名
// →键码，Create+无条件 SetFlags+Post(kCGHIDEventTap)；名不可解析→false 不注入。
static bool PostKeyEventGlobal(const std::string &name, bool keyDown,
                                     CGEventFlags flags) {
  bool isMod = false; uint32_t modBit = 0; uint16_t kc = 0; bool ns = false;
  if (!ParseKeyToken(name, isMod, modBit, kc, ns)) return false;
  CGEventRef e = CGEventCreateKeyboardEvent(CuaEventSource(), (CGKeyCode)kc, keyDown);
  if (e == nullptr) return false;
  CGEventSetFlags(e, flags);  // [S] 官方无条件 SetFlags（0x4f258）
  CGEventPost(kCGHIDEventTap, e);
  CFRelease(e);
  return true;
}
// [S] 全局和弦完整序列（官方 PressKeyGlobal 0x228bc-0x22bac）：前向逐修饰 down
// （acc 累进）→终键 down/up（全量 acc）→20ms（0x2294c）→倒序修饰 up（acc 递减）
// →20ms（0x22a08）。pacing=0x1312d00ns=20ms（0x22940 movk 复核）。
static bool PostKeyChordGlobal(
    const std::vector<std::pair<std::string, uint32_t>> &modTokens,
    const std::string &finalKey) {
  // [批次25 glob25] [S] PressKeyGlobal@0x2236c 两分支（同 ToPid 闭包 0x49410 的形）：
  //   有终键：修饰键只并入 flags，不发修饰键本身的事件——终键 down / up（flags=全部修饰键累进）
  //          → 20ms（0x2294c）→ 收尾。
  //   纯修饰：前向 down（flags 累进，0x228bc）→ 倒序 up（flags 递减，0x229e4）→ 20ms（0x22a08）；
  //          两段之间没有 sleep。
  // [E] pressKeyGlobal("shift+a") 官方 [a↓ shift][a↑ shift]；我方修前多发 [shift↓]…[shift↑]。
  uint64_t acc = 0;
  for (const auto &mt : modTokens) acc |= mt.second;
  bool ok = true;
  if (!finalKey.empty()) {
    if (!PostKeyEventGlobal(finalKey, true, (CGEventFlags)acc)) ok = false;
    if (!PostKeyEventGlobal(finalKey, false, (CGEventFlags)acc)) ok = false;
    std::this_thread::sleep_for(std::chrono::nanoseconds(20000000));  // [S] 0x2294c
    return ok;
  }
  acc = 0;
  for (const auto &mt : modTokens) {
    acc |= mt.second;
    if (!PostKeyEventGlobal(mt.first, true, (CGEventFlags)acc)) ok = false;
  }
  for (auto it = modTokens.rbegin(); it != modTokens.rend(); ++it) {
    acc &= ~(uint64_t)it->second;
    if (!PostKeyEventGlobal(it->first, false, (CGEventFlags)acc)) ok = false;
  }
  std::this_thread::sleep_for(std::chrono::nanoseconds(20000000));  // [S] 0x22a08
  return ok;
}
// [S] 半序列（官方 PostChordHalfGlobal@0x51d78，KeyDownGlobal/KeyUpGlobal 消费）：
// 前向逐修饰（acc 累进）→终键，均按 half 注入；无尾部 sleep。[批次25 holdasync25] 勘正：0x51d50 全函数与其
// 两个包装 KeyDownGlobal@0x264d8 / KeyUpGlobal@0x2679c 均无任何 sleep / 时钟调用（旧稿尾部 20ms 没有证据地址）。
static bool PostChordHalfGlobal(
    const std::vector<std::pair<std::string, uint32_t>> &modTokens,
    const std::string &finalKey, bool keyDown);
// [S] 批次14 输入拆分：官方 PostChordHalfGlobal(string const&, bool)@0x51d50
//（1,240B）键串半序列形——内部 ParseKeyChord→逐 token 注入 half（KeyDownGlobal/
// KeyUpGlobal 消费面 0x269c0/0x26a78 后调用站）；本仓 3 参 token 流形为解析后
// 值参承载，本批补官方键串形薄壳（解析纯函数，二次解析同果）。
static bool __attribute__((used)) PostChordHalfGlobal(const std::string &chord,
                                                      bool half) {
  uint16_t keycode = 0;
  uint32_t mods = 0;
  bool needShift = false;
  std::vector<std::pair<std::string, uint32_t>> modTokens;
  std::string finalKey;
  if (!ParseKeyChord(chord, keycode, mods, needShift, &modTokens, &finalKey))
    return false;
  return PostChordHalfGlobal(modTokens, finalKey, half);
}
static bool PostChordHalfGlobal(
    const std::vector<std::pair<std::string, uint32_t>> &modTokens,
    const std::string &finalKey, bool keyDown) {
  // [批次25 glob25] [S] PostChordHalfGlobal@0x51d50：
  //   按下半段（w19=1）：前向 acc |= f → PostKeyEventGlobal(m, true, acc) 0x51f30 → 终键 down。
  //   抬起半段（w19=0）：终键 up（flags = 全部修饰键 OR，0x51eb8–0x51ecc）0x51fac → 倒序
  //     total &= ~f → PostKeyEventGlobal(m, false, total) 0x51fe0–0x51ff8。
  //   旧稿两段同一个循环（前向、恒累进），抬起事件带着「自己那一位」。
  // [E] keyUpGlobal("cmd+shift") 官方 [shift↑ cmd][cmd↑ 0]，我方修前 [cmd↑ cmd][shift↑ cmd|shift]。
  uint64_t total = 0;
  for (const auto &mt : modTokens) total |= mt.second;
  bool ok = true;
  if (keyDown) {
    uint64_t acc = 0;
    for (const auto &mt : modTokens) {
      acc |= mt.second;
      if (!PostKeyEventGlobal(mt.first, true, (CGEventFlags)acc)) ok = false;
    }
    if (!finalKey.empty() && !PostKeyEventGlobal(finalKey, true, (CGEventFlags)acc)) ok = false;
  } else {
    if (!finalKey.empty() && !PostKeyEventGlobal(finalKey, false, (CGEventFlags)total)) ok = false;
    for (auto it = modTokens.rbegin(); it != modTokens.rend(); ++it) {
      total &= ~(uint64_t)it->second;
      if (!PostKeyEventGlobal(it->first, false, (CGEventFlags)total)) ok = false;
    }
  }
  // [批次25 holdasync25] 官方此处直接返回（0x520dc-0x52124 释放并返回 ok）。旧稿多一句尾部 20ms，使
  // keyDownGlobal→keyUpGlobal 之间官方 9–15ms、我方 25–36ms（b2-front 四轮实测十例同向）。
  return ok;
}
// [S] 全局 unicode 批（官方 TypeTextGlobal 0x22108-0x221b4）：单批 down+up 两事件，
// 各自 SetUnicodeString+显式 SetFlags(0)（0x22150-0x22178 w1=#0x0），投递后 8ms（0x221a4-0x221b4：
// 0x1200 | 0x7a<<16 = 8,000,000ns）。[批次25 typepace25b] 勘正：旧注写「批间 20ms」，20ms 的 0x1312d00 是
// PressKeyGlobal 0x2294c/0x22a08 的立即数，这里誊错了。
static bool PostUnicodeChunkGlobal(const uint16_t *units, size_t n) {
  if (n == 0) return true;
  CGEventRef down = CGEventCreateKeyboardEvent(CuaEventSource(), 0, true);
  CGEventRef up = CGEventCreateKeyboardEvent(CuaEventSource(), 0, false);
  if (down == nullptr || up == nullptr) {
    if (down != nullptr) CFRelease(down);
    if (up != nullptr) CFRelease(up);
    return false;
  }
  CGEventKeyboardSetUnicodeString(down, (UniCharCount)n, units);
  CGEventKeyboardSetUnicodeString(up, (UniCharCount)n, units);
  CGEventSetFlags(down, (CGEventFlags)0);
  CGEventSetFlags(up, (CGEventFlags)0);
  CGEventPost(kCGHIDEventTap, down);
  CGEventPost(kCGHIDEventTap, up);
  CFRelease(down);
  CFRelease(up);
  std::this_thread::sleep_for(std::chrono::nanoseconds(0x7a1200));  // [S] 0x221b4 = 8ms（批次25 typepace25b：旧稿 20ms）
  return true;
}
Napi::Value TypeTextGlobal(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (g_focusStealPrevented) return Napi::Boolean::New(env, false);  // [S] 0x21c18 前置门控
  if (!IsArgString(info, 0)) {
    Napi::TypeError::New(env, "typeTextGlobal(text) expects a string").ThrowAsJavaScriptException();
    return env.Undefined();
  }
  // [E] 勘误（residual-sweep 2026-11-20）：v1 矩阵 typeTextGlobal[""] 官方=false 并非
  // 过时样本，真根因二连：① preventActivation 门控态恒 false（官方 0x21c18 前置；
  // 矩阵序 prevent→reenable 已失效非此因）② cancelPendingInputHolds（矩阵序先于本函数）
  // 置 0xbb000+0xe72 取消锁存，本函数 +0x33c（校验后）读 bit0 → 恒 false，
  // reenableActivation 不清（cph-probe 实测）。未锁存未门控态空文本 → true
  // （[S] 0x221cc 空 length 路径 w25=1；fresh 进程实测）。
  if (!AxTrustedNoPrompt()) return Napi::Boolean::New(env, false);  // [S] 0x21cc4 AX 信任门（misc-review 批）
  std::string text = info[0].As<Napi::String>().Utf8Value();
  // [E] 超限→false 不抛不注入（2026-11-20 双addon探针：官方 typeTextGlobal(a×1025)
  // →false）；[S] 检查点先于事件构造（0x21ec8 cmp #0x401 先于 0x21f34 CGEventSourceCreate），
  // 上限按 UTF-16 units。
  if (Utf16LengthOfUtf8(text) > 1024) return Napi::Boolean::New(env, false);
  // [S] misc-review 批：try_lock(0xc00) 在途门（0x21f04；失败→false 0x221bc）→
  // 0xbc0 锁内读 0xe72（0x21f0c-0x21f2c）→ 投递 → 解锁（0x22200）。0xe72 读取由
  // 校验后前移至此（官方序：长度→try_lock→e72；两 false 路径不可区分，观测等价）。
  if (!g_inputPostMutex.try_lock()) return Napi::Boolean::New(env, false);
  bool ok;
  {
    std::lock_guard<std::mutex> stLock(g_inputStateMutex);
    ok = !g_inputQueueClosed;
  }
  if (ok) {
    // [S] keyboard-e2e D2：官方 TypeTextGlobal@0x21f34-0x221b4 逐 UTF-16 单元混合
    // 路径。bitmap 0x2600={\t(9),\n(10),\r(13)}（0x21fa8 cmp #0xd + 0x21fb0 and
    // 0x2600）：\t→"tab"（0x22010/0x22018 "enter"/"tab" 字面量 csel）、\n/\r→
    // "enter" 键码 tap（PostKeyEventGlobal down+up 0x22054/0x22068，flags=0），
    // \r\n 相邻合并为单次（0x21fe4-0x21ffc cinc x22）；键码单元出现时 pending 批
    // 先行 flush；批满 20 units flush（0x220d0 cmp #0x13）；每批=unicode down+up
    // 两事件（SetUnicodeString+显式 SetFlags(0)）+投递后 8ms（0x221b4）。
    // [批次25 typepace25b] [S] tab/enter 键码 tap（0x22054 down / 0x22068 up）之后同样固定 8ms
    //（0x22078-0x22088，无条件）；旧稿缺这一处，且把块后的 8ms 誊成 20ms。
    // 旧整串单事件对≤255 units：>255 静默截断（官方全量插入）+ \t/\n 走 unicode
    // 字符串（tab 键码=焦点移动 vs \t 字符插入；enter 键码=提交编辑）。
    NSString *whole = [NSString stringWithUTF8String:text.c_str()];
    std::vector<uint16_t> units((size_t)[whole length]);
    if ([whole length] > 0)
      [whole getCharacters:units.data() range:NSMakeRange(0, [whole length])];
    std::vector<uint16_t> pending;
    for (size_t i = 0; i < units.size() && ok; i++) {
      uint16_t ch = units[i];
      if (ch == 9 || ch == 10 || ch == 13) {
        if (!pending.empty()) {
          ok = PostUnicodeChunkGlobal(pending.data(), pending.size());
          pending.clear();
          if (!ok) break;
        }
        const char *name = ch == 9 ? "tab" : "enter";
        if (ch == 13 && i + 1 < units.size() && units[i + 1] == 10) i++;  // [S] \r\n 合并
        ok = PostKeyEventGlobal(name, true, (CGEventFlags)0) &&
             PostKeyEventGlobal(name, false, (CGEventFlags)0) && ok;
        std::this_thread::sleep_for(std::chrono::nanoseconds(0x7a1200));  // [S] 0x22078-0x22088 = 8ms（无条件）
      } else {
        pending.push_back(ch);
        if (pending.size() == 20) {
          ok = PostUnicodeChunkGlobal(pending.data(), pending.size());
          pending.clear();
        }
      }
    }
    if (ok && !pending.empty()) ok = PostUnicodeChunkGlobal(pending.data(), pending.size());
  }
  g_inputPostMutex.unlock();
  return Napi::Boolean::New(env, ok);
}
Napi::Value PressKeyGlobal(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (g_focusStealPrevented) return Napi::Boolean::New(env, false);  // [S] 0x2239c 前置门控
  if (!IsArgString(info, 0)) {
    Napi::TypeError::New(env, "pressKeyGlobal(text) expects a key text").ThrowAsJavaScriptException();
    return env.Undefined();
  }
  std::string key = info[0].As<Napi::String>().Utf8Value();
  // [E] 官方 ("") → false（ParseKeyChord 空表 anyToken=false 等价承载）。
  // [S] keyboard-e2e D1：官方解析先行（ParseKeyChord#1@0x225ac 在 AX 信任门 0x22648
  // 之前）；PostKeyEventGlobal@0x4f21c 纯键码无 unicode 兜底——单字符非表名（é 等）
  // 官方 false，旧自建 unicode 兜底注入=分歧。注入序列=PostKeyChordGlobal（前向
  // 修饰 down→终键 down/up→倒序修饰 up，20ms 双 pacing）。
  uint16_t keycode = 0;
  uint32_t mods = 0;
  bool needShift = false;
  std::vector<std::pair<std::string, uint32_t>> modTokens;
  std::string finalKey;
  if (!ParseKeyChord(key, keycode, mods, needShift, &modTokens, &finalKey))
    return Napi::Boolean::New(env, false);
  if (!AxTrustedNoPrompt()) return Napi::Boolean::New(env, false);  // [S] 0x22648 AX 信任门（misc-review 批）
  if (!g_inputPostMutex.try_lock()) return Napi::Boolean::New(env, false);  // [S] 0x22664 在途门（misc-review 批）
  bool ok;
  {
    std::lock_guard<std::mutex> stLock(g_inputStateMutex);
    ok = !g_inputQueueClosed;  // [S] 0xe72 校验后锁存（0xbc0 锁内读，官方锁序）
  }
  if (ok) ok = PostKeyChordGlobal(modTokens, finalKey);
  g_inputPostMutex.unlock();
  return Napi::Boolean::New(env, ok);
}
Napi::Value KeyDownGlobal(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (g_focusStealPrevented) return Napi::Boolean::New(env, false);  // [S] 0x262cc 前置门控
  if (!IsArgString(info, 0)) {
    Napi::TypeError::New(env, "keyDownGlobal(key) expects a key string").ThrowAsJavaScriptException();
    return env.Undefined();
  }
  std::string key = info[0].As<Napi::String>().Utf8Value();
  // [S] keyboard-e2e D1：官方 KeyDownGlobal@0x264d8 bl ParseKeyChord（0x269c0 为
  // KeyUpGlobal 同族）→ PostChordHalfGlobal@0x51d78（前向修饰+终键按 half 注入，
  // acc 累进 flags）；纯键码无 unicode 兜底。
  uint16_t keycode = 0;
  uint32_t mods = 0;
  bool needShift = false;
  std::vector<std::pair<std::string, uint32_t>> modTokens;
  std::string finalKey;
  if (!ParseKeyChord(key, keycode, mods, needShift, &modTokens, &finalKey))
    return Napi::Boolean::New(env, false);
  if (g_inputQueueClosed) return Napi::Boolean::New(env, false);  // [S] 0xe72 校验后锁存
  if (!AxTrustedNoPrompt()) return Napi::Boolean::New(env, false);  // [S] 0x26574 AX 信任门（misc-review 批）
  if (!g_inputPostMutex.try_lock()) return Napi::Boolean::New(env, false);  // [S] 0x26590 在途门
  const bool ok = PostChordHalfGlobal(key, true);  // [S] 批次14：官方键串形（0x269c0 后调用站）
  g_inputPostMutex.unlock();
  return Napi::Boolean::New(env, ok);
}
Napi::Value KeyUpGlobal(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (g_focusStealPrevented) return Napi::Boolean::New(env, false);  // [S] 0x267b4 前置门控
  if (!IsArgString(info, 0)) {
    Napi::TypeError::New(env, "keyUpGlobal(key) expects a key string").ThrowAsJavaScriptException();
    return env.Undefined();
  }
  std::string key = info[0].As<Napi::String>().Utf8Value();
  // [S] keyboard-e2e D1：与 keyDownGlobal 对称（KeyUpGlobal@0x269c0 ParseKeyChord →
  // PostChordHalfGlobal half=false）。
  uint16_t keycode = 0;
  uint32_t mods = 0;
  bool needShift = false;
  std::vector<std::pair<std::string, uint32_t>> modTokens;
  std::string finalKey;
  if (!ParseKeyChord(key, keycode, mods, needShift, &modTokens, &finalKey))
    return Napi::Boolean::New(env, false);
  if (g_inputQueueClosed) return Napi::Boolean::New(env, false);  // [S] 0xe72 校验后锁存
  if (!AxTrustedNoPrompt()) return Napi::Boolean::New(env, false);  // [S] 0x26a5c AX 信任门（misc-review 批）
  if (!g_inputPostMutex.try_lock()) return Napi::Boolean::New(env, false);  // [S] 0x26a78 在途门
  const bool ok = PostChordHalfGlobal(key, false);  // [S] 批次14：官方键串形
  g_inputPostMutex.unlock();
  return Napi::Boolean::New(env, ok);
}

// —— 5d-2 ToPid / Verified / 窗口系 / 后台输入 / 激活域 ——
// [E] moveToPid(NP,…)→true、dragToPid(NP,…)→true、scrollToPid(NP,…)→true（构造成功即 true，
// 不存在 pid 不投递）；typeTextToPid/pressKeyToPid(NP,…)→promise true；
// holdKeyToPid(NP,…)→promise false。
static bool PostToPidMouseEvent(int32_t pid, CGEventType type, CGPoint pt, int button) {
  if (pid <= 0) return true;  // [E] 官方对不存在 pid 仍 true（不投递）
  CGEventRef e = CGEventCreateMouseEvent(CuaEventSource(), type, pt, (CGMouseButton)button);
  if (e == nullptr) return false;
  CGEventPostToPid((pid_t)pid, e);
  CFRelease(e);
  return true;
}
Napi::Value ActivateApplication(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0)) {
    Napi::TypeError::New(env, "activateApplication(pid) expects a number pid").ThrowAsJavaScriptException();
    return env.Undefined();
  }
  // [S] 0x110bc 校验后门控（[E] gated activateApplication("x") 仍抛 TypeError、(42)→false
  // 不激活）：命中直接 false。
  if (g_focusStealPrevented) return Napi::Boolean::New(env, false);
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  NSRunningApplication *app = pid > 0 ? [NSRunningApplication runningApplicationWithProcessIdentifier:pid] : nil;
  if (app == nil) return Napi::Boolean::New(env, false);  // [E] 0/NP → false
  [app activateWithOptions:NSApplicationActivateIgnoringOtherApps];  // [I] 真激活
  return Napi::Boolean::New(env, true);
}
// [jihuo24-batch24] [S] 窗口解析复用既有 CopyWindowById（0x37938 逐指令
// 还原=读链域在位：AXWindows 单趟扫描+逐项 deadline 闸+类型门+
// _AXUIElementGetWindow 比对+CFRetain 命中；含 0x3797c DroraDiagSetOp(0x18)
// 探针点）。本批 ActivateWindow 重写为消费方。
Napi::Value ActivateWindow(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgNumber(info, 2)) {
    Napi::TypeError::New(env,
        "activateWindow(pid, expectedBundleId, windowId) expects number,string,number")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  // [S] 0x11698 校验后门控（[E] gated activateWindow(705,"x",158) → false 不激活）。
  if (g_focusStealPrevented) return Napi::Boolean::New(env, false);
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  std::string bundle = info[1].As<Napi::String>().Utf8Value();
  // [jihuo24-batch24] [S] 0x1196c-0x11974：windowId 经 napi_get_value_double
  //（非 Int32）——DoubleValue 承载。
  const double windowIdD = info[2].As<Napi::Number>().DoubleValue();
  // [S] 0x119c4-0x11a20 校验链（任一失败 → 0x11afc false）：pid>=1（0x119c4
  // b.lt）；isfinite(windowId)（0x119e4 |x|<Inf 位型）；windowId<=4294967295.0
  //（0x119fc 常量 0x41efffffffFE0000=2^32-1）；windowId>0.0（0x11a10 b.ls）；
  // floor(windowId)==windowId（0x11a18 frintm——非整数值拒绝）。bundle cstr
  // 非空检查（0x119f4 cbz x9）为 std::string 不变量恒过 [I]。
  if (pid < 1) return Napi::Boolean::New(env, false);
  if (!(std::isfinite(windowIdD) && windowIdD <= 4294967295.0 && windowIdD > 0.0 &&
        std::floor(windowIdD) == windowIdD))
    return Napi::Boolean::New(env, false);
  // [S] 0x11a2c：LivePidMatchesExpectedBundle（case-insensitive+isTerminated
  // 活性面；旧 BundleMatches 大小写敏感+无活性=G5 过松根因之一）。
  if (!AxTrustedNoPrompt()) return Napi::Boolean::New(env, false);  // [批次25 axgate25] [E] 未授权态官方 false（[S] 数值校验之后、枚举校验之前）
  if (!LivePidMatchesExpectedBundle(pid, bundle)) return Napi::Boolean::New(env, false);
  // [S] 0x11a38：AXUIElementCreateApplication——null → false（0x11b78）。
  AXUIElementRef app = AXUIElementCreateApplication(pid);
  if (app == nullptr) return Napi::Boolean::New(env, false);
  // [S] 0x11a44-0x11a60：fcvtzu windowId + now+500ms（0x1dcd6500ns）期限
  // CopyWindowById——解析不到该 pid 的 AX 窗口 → CFRelease 后 false（0x11b88）
  //（G5 wrongWid 拒绝面本体）。
  const uint32_t wid = (uint32_t)windowIdD;
  const std::chrono::steady_clock::time_point deadline =
      std::chrono::steady_clock::now() + std::chrono::nanoseconds(500000000);
  AXUIElementRef win = CopyWindowById(app, wid, deadline);
  if (win == nullptr) {
    CFRelease(app);
    return Napi::Boolean::New(env, false);
  }
  // [S] 0x11a6c-0x11ab4：AXRaise（PerformAction 0xb5af8）+ AXMain（0xb5758）/
  // AXFocused（0xb5778）=kCFBooleanTrue 双 Set 后 CFRelease(win)。
  AXUIElementPerformAction(win, CFSTR("AXRaise"));
  AXUIElementSetAttributeValue(win, CFSTR("AXMain"), kCFBooleanTrue);
  AXUIElementSetAttributeValue(win, CFSTR("AXFocused"), kCFBooleanTrue);
  CFRelease(win);
  // [S] 0x11abc-0x11ae0：NSRunningApplication 缺失/isTerminated → CFRelease
  // 后 false（激活不发生）。
  @autoreleasepool {
    NSRunningApplication *ra = [NSRunningApplication runningApplicationWithProcessIdentifier:pid];
    if (ra == nil || ra.isTerminated) {
      CFRelease(app);
      return Napi::Boolean::New(env, false);
    }
    // [S] 0x11ba4-0x11bac：activateWithOptions:2（NSApplicationActivateIgnoring
    // OtherApps——w2=#0x2 实录）。
    [ra activateWithOptions:NSApplicationActivateIgnoringOtherApps];
    // [S] 0x11bb0-0x11c94 确认环 ≤20×10ms（w28=0x14 起，usleep 0x2710）：每轮
    // LivePidMatchesExpectedBundle（失配 → 0x11c68 false）+ 新取 RA2（nil/
    // isTerminated → active=0，否则 isActive，0x11bcc-0x11c0c）+
    // AXFocusedWindow（0xb56f8）读值 _AXUIElementGetWindow 取 got（0x11c10-
    // 0x11c38，err/null → got 保持 0）；got==wid 且 active → CFRelease 后
    // true（0x11c94）；20 轮未确认 → false。
    for (int i = 0; i < 20; i++) {
      if (!LivePidMatchesExpectedBundle(pid, bundle)) break;
      NSRunningApplication *ra2 = [NSRunningApplication runningApplicationWithProcessIdentifier:pid];
      const bool active = (ra2 != nil && !ra2.isTerminated) && ra2.isActive;
      uint32_t got = 0;
      CFTypeRef v = nullptr;
      if (AXUIElementCopyAttributeValue(app, CFSTR("AXFocusedWindow"), &v) == kAXErrorSuccess &&
          v != nullptr) {
        _AXUIElementGetWindow((AXUIElementRef)v, &got);
        CFRelease(v);
      }
      if (got == wid && active) {
        CFRelease(app);
        return Napi::Boolean::New(env, true);
      }
      usleep(10000);  // [S] 0x2710=10ms
    }
  }
  CFRelease(app);
  return Napi::Boolean::New(env, false);
}
Napi::Value TerminateApplicationVerified(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1)) {
    Napi::TypeError::New(env,
        "terminateApplicationVerified(pid, expectedBundleId) expects a pid and bundle id")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  std::string bundle = info[1].As<Napi::String>().Utf8Value();
  NSRunningApplication *app = pid > 0 ? [NSRunningApplication runningApplicationWithProcessIdentifier:pid] : nil;
  if (app == nil || !BundleMatches(pid, bundle)) return Napi::Boolean::New(env, false);
  // [S] 批次 10 勘误：官方 0x12ff4 发送 forceTerminate（字面量 0xa6c83）并以
  // 其 BOOL 返回值直上 JS（0x12ff8-0x13000：x1←w0 → Napi::Boolean::New）；
  // 旧 [app terminate]+恒 true 失真（terminate 为礼貌请求，沙盒/后台应用
  // 可拒；forceTerminate 强收）。
  return Napi::Boolean::New(env, [app forceTerminate] != NO);
}
// —— 5i-9 后台开应用（2026-11-20 焦点域批次重写，OpenApplicationInBackground@
// 0xf208 / Async@0x10010 逐指令；旧实现仅 bundle 路径+alloc init 配置，四处失真）——
// ResolvedBoolPromise 定义在下方键盘域（2551 行区），此处先行声明供 Async 早退路径复用。
// [S] 批次14 输入拆分：官方 __ZL19ResolvedBoolPromiseN4Napi3EnvEb（0x862e8，
// 388B）=文件级 static（__ZL 前缀，非匿名 ns）——声明/定义均移出匿名 ns。
}  // namespace（批次14 块尾——[b22-d2] ResolvedBoolPromise 双副本收口：下方重开块承载）
namespace {  // —— 批次14：重开匿名 namespace ——
// [E] ax-actions 批⑤：QueueHoldKeyToPid（verifiedResolve 分支）先于定义点使用。
Napi::Value ResolvedBoolPromise(Napi::Env env, bool v);  // [b22-d2] 官方双副本形态 ax 侧前置声明（定义在本块尾=同 TU 无名 ns 同体；官方=anon ns 副本@0x41328+pip TU __ZL19 副本@0x862e8——header 外联面摘除，F1 H1 先例）
static Napi::Value ResolvedInputOutcomePromise(Napi::Env env, bool ok, const char *error);  // [b21-f3-B2] 官方 __ZN12_GLOBAL__N_127ResolvedInputOutcomePromiseEN4Napi3EnvEbPKc@0x458c0 签名改形（bool 参=官方形参面；本仓错误 resolve 承载恒 false，值面零改动）
// 公共前置门（0xfa0c-0xfa74，双函数同型）：双空 → false；任一串 >4096 字节 → false
//（cmp size, #0x1000——先于一切 NSWorkspace 调用）；URL 解析（0xfaf8-0xfc28）：
// bundleId 非空 → URLForApplicationWithBundleIdentifier:；否则 name 非空 →
// fullPathForApplication: → fileURLWithPath:；配置（0xfc2c-0xfc54）：
// [NSWorkspaceOpenConfiguration configuration] 工厂 + setActivates:NO +
// setAllowsRunningApplicationSubstitution:YES。
static bool BgAppOpenResolveUrl(const std::string &bundle, const std::string &name,
                                NSURL **outUrl) {
  *outUrl = nil;
  @autoreleasepool {
    NSWorkspace *ws = NSWorkspace.sharedWorkspace;
    if (!bundle.empty()) {
      NSString *bid = [NSString stringWithUTF8String:bundle.c_str()];
      *outUrl = [ws URLForApplicationWithBundleIdentifier:bid];  // [S] 0xfb38
    } else if (!name.empty()) {
      NSString *nm = [NSString stringWithUTF8String:name.c_str()];
      NSString *full = [ws fullPathForApplication:nm];           // [S] 0xfbe8
      if (full == nil) return false;                             // [S] 0xfbf8 → false
      *outUrl = [NSURL fileURLWithPath:full];                    // [S] 0xfc08
    }
  }
  return *outUrl != nil;
}
static NSWorkspaceOpenConfiguration *BgAppOpenMakeConfig() {
  NSWorkspaceOpenConfiguration *cfg = [NSWorkspaceOpenConfiguration configuration];
  cfg.activates = NO;                          // [S] 0xfc48 setActivates:NO
  cfg.allowsRunningApplicationSubstitution = YES;  // [S] 0xfc54 set...Substitution:YES
  return cfg;
}
Napi::Value OpenApplicationInBackground(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (info.Length() < 2 || !IsArgStringOrNull(info, 0) || !IsArgStringOrNull(info, 1)) {
    Napi::TypeError::New(env,
        "openApplicationInBackground(bundleId, name) expects strings or null")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  std::string bundle = info[0].IsString() ? info[0].As<Napi::String>().Utf8Value() : "";
  std::string name = info[1].IsString() ? info[1].As<Napi::String>().Utf8Value() : "";
  if (bundle.empty() && name.empty())
    return Napi::Boolean::New(env, false);  // [S] 0xfa34 双空门
  if (bundle.size() > 4096 || name.size() > 4096)
    return Napi::Boolean::New(env, false);  // [S] 0xfa28/0xfa6c 4096 字节门
  NSURL *url = nil;
  if (!BgAppOpenResolveUrl(bundle, name, &url))
    return Napi::Boolean::New(env, false);  // [E] 无此 bundle/name → false
  NSWorkspaceOpenConfiguration *cfg = BgAppOpenMakeConfig();
  // [S] 完成块@0x412c8：error != nil → NSLog 逐字（cfstring@0xb5ad8 反解）
  // "[Computer Use][background-app-open] completion_error=%ld"，实参 [error code]。
  [[NSWorkspace sharedWorkspace]
      openApplicationAtURL:url
              configuration:cfg
        completionHandler:^(NSRunningApplication *app, NSError *error) {
          (void)app;
          if (error != nil)
            NSLog(@"[Computer Use][background-app-open] completion_error=%ld",
                  (long)[error code]);
        }];
  return Napi::Boolean::New(env, true);
}
// [batch18-f1] ①T 参出函数域入 TU 匿名 ns：官方 $_18 族模板实参 mangled
// N12_GLOBAL__N_131BackgroundApplicationOpenResult（0x41cc0-0x41d20 实读）——
// 旧稿函数域形（ZN...OpenApplicationInBackgroundAsyncERKN4Napi12CallbackInfoEE31
// BackgroundApplicationOpenResult）=extra 0x649a8-0x64a18 族（$_16）根因。
// ③改名联动：DroraBgOpenWorkItem（extra 0x641f8 dtor，std::string 双字段非平凡
// 析构=官方 24B 平凡 POD 不符）退役，本 TU 级 POD 承载官方结果结构
// {ok@0,code@8,pid@0x10}（0x41504/0x41518/0x41524 写点+new(nothrow) 0x18 实读）。
struct BackgroundApplicationOpenResult { bool ok; int64_t code; int32_t pid; };
Napi::Value OpenApplicationInBackgroundAsync(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (info.Length() < 2 || !IsArgStringOrNull(info, 0) || !IsArgStringOrNull(info, 1)) {
    Napi::TypeError::New(env,
        "openApplicationInBackgroundAsync(bundleId, name) expects strings or null")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  std::string bundle = info[0].IsString() ? info[0].As<Napi::String>().Utf8Value() : "";
  std::string name = info[1].IsString() ? info[1].As<Napi::String>().Utf8Value() : "";
  if (bundle.empty() && name.empty()) return ResolvedBoolPromise(info.Env(), false);  // [S] 0x10bb0
  if (bundle.size() > 4096 || name.size() > 4096)
    return ResolvedBoolPromise(info.Env(), false);  // [S] 0x1088c ResolvedBoolPromise(env,false)
  // [batch18-f1] 官方主函数体序（0x10010-0x10d44 反汇编）：url 解析先于 nothrow
  // new（0x1097c-0x109e4 → 0x109f4）；url 失败 → ResolvedBoolPromise（0x10bc8
  // bl 0x41328 实读，非 d.Resolve）。旧稿 bgWork（extra 0x641f8 dtor 根因）退役：
  // 官方主函数体 nothrow new = 堆 Deferred{env,deferred,promise} 24B（napi.h:1481
  // -1484 三字段布局实读；0x109f4 new(nothrow) 0x18+0x10a04 env 存+0x10a10
  // napi_create_promise 三参 0x94824 stub 实读），失败 → ResolvedBoolPromise
  //（0x10bac）。
  NSURL *url = nil;
  if (!BgAppOpenResolveUrl(bundle, name, &url))
    return ResolvedBoolPromise(info.Env(), false);  // [S] 0x10bc8
  Napi::Promise::Deferred *d = new (std::nothrow) Napi::Promise::Deferred(env);
  if (d == nullptr) return ResolvedBoolPromise(info.Env(), false);  // [S] 0x10bac
  // [S][gongren-batch14] 官方 CallbackData<$_0,void> 形（0x41980/0x419c0）：New
  // 回调返回 void（node-addon-api Callable 重载的 void 特化）——旧稿 Value 返回
  // 产生 CallbackData<$_0,Napi::Value> 形态差；行为面等价（wrapper 返 nullptr=
  // undefined 同值）。函数内序护栏（bibao17 §一.2）：$_0=jsCb、$_1=finalizer。
  Napi::Function jsCb = Napi::Function::New(env, [](const Napi::CallbackInfo &) -> void {
  });
  // [S][batch18-f1] 官方 finalizer λ$_1=[d](Napi::Env){delete d;}：0x41770 Wrapper
  // 反汇编（cbz x1 早退+ldr [data+8]→bl __ZdlPv 删 d+tail 删 data）；TSFN 终结时
  // 释放堆 Deferred——ThreadSafeFinalize 16B {nullptr,λ$_1{d}}（0x10b04-0x10b0c
  // stp xzr,x25 实读）。旧稿空 finalizer 零捕获形在堆 Deferred 引入后=泄漏面。
  Napi::ThreadSafeFunction tsfn = Napi::ThreadSafeFunction::New(
      env, jsCb, Napi::String::New(env, "zcode-cua-background-application-open"),
      0, 1, [d](Napi::Env) { delete d; });
  auto done = std::make_shared<std::atomic<bool>>(false);
  NSWorkspaceOpenConfiguration *cfg = BgAppOpenMakeConfig();  // [S] 官方序：done(0x10be8)→cfg(0x10c18)
  [[NSWorkspace sharedWorkspace]
      openApplicationAtURL:url
              configuration:cfg
        completionHandler:^(NSRunningApplication *app, NSError *error) {
          bool expected = false;
          if (!done->compare_exchange_strong(expected, true)) return;  // [S] 0x414e4 单次门
          // [S] 结果堆分配（官方 new(nothrow) 0x18 @0x414f4，无预清零=非值初始化）；
          // 失败面（cbz 0x414fc）→ NonBlockingCall 单参重载（napi-inl.h:6000-6002
          // CallbackWrapper 直构自用户 λ）=plain $_17 族（0x41b58-0x41bb4，vtable
          // 0xb4728@0x41544 实读）——λ$_17 单指针捕获 d（0x4154c stp x8,x23），
          // 体=napi_get_boolean(env,0)（0x41bd4）+napi_resolve_deferred(d->_env,
          // d->_deferred)（0x41c44）→Resolve(false)。成功面 → NonBlockingCall
          // <BackgroundApplicationOpenResult,$_18> 双参重载（napi-inl.h:6006-6011
          // wrapper λ=TU 匿名 ns T）=$_18 族（0x41cc0-0x41d20，vtable 0xb4770@
          // 0x415a8 实读），__func 捕获 {r,λ$_18{d}}（0x415ac/0x415b0）。
          BackgroundApplicationOpenResult *r =
              new (std::nothrow) BackgroundApplicationOpenResult;
          if (r == nullptr) {
            tsfn.NonBlockingCall([d](Napi::Env e, Napi::Function) {
              d->Resolve(Napi::Boolean::New(e, false));  // [S] 0x41bd4/0x41c44
            });
          } else {
            r->ok = app != nil && error == nil;        // [S] 0x41504-0x41510
            r->code = error != nil ? (int64_t)[error code] : 0;  // [S] 0x41518
            r->pid = app != nil ? app.processIdentifier : 0;     // [S] 0x41524
            // [S] 0x41d20-0x41ef0 wrapper 内联面（官方值面定谳）：ok&&pid>=1 →
            // Number(pid)（napi_create_double 0x41d8c，ucvtf w8 int32→double）；
            // ok&&pid<1（b.lt 0x41d78 有符号门）→ true（napi_get_boolean(env,1)
            // 0x41e5c）；!ok → NSLog（code!=0 门 0x41d44，格式=同步版 0xb5ad8 同
            // 串，%ld 实参 64 位 code）+false（0x41df4）。旧稿「Resolve(bool(ok))
            // 单值面」系把 λ17 侧 0x41bd4 误读为整体 CallJS 面——本批勘误。
            if (tsfn.NonBlockingCall(r, [d](Napi::Env e, Napi::Function,
                                            BackgroundApplicationOpenResult *res) {
                  if (res->ok) {
                    if (res->pid >= 1)
                      d->Resolve(Napi::Number::New(e, (double)res->pid));
                    else
                      d->Resolve(Napi::Boolean::New(e, true));
                  } else {
                    if (res->code != 0)
                      NSLog(@"[Computer Use][background-app-open] completion_error=%ld",
                            (long)res->code);
                    d->Resolve(Napi::Boolean::New(e, false));
                  }
                  delete res;  // [S] 0x41ed8（JS 线程面释放）
                }) != napi_ok)
              delete r;  // [S] 0x415f8 入队失败面 delete r（官方防泄漏对）
          }
          tsfn.Release();  // [S] 0x41600/0x41628（恰一次，双路汇合 0x41634）
        }];
  return d->Promise();  // [S] 0x10d10 返回对 {d->_env@0x00, d->_promise@0x10}
}

// [BATCH18-F1-OPENAPP-APPLIED]
Napi::Value PreventActivation(const Napi::CallbackInfo &info) {
  g_focusStealPrevented = true;  // [I] helperMain 后台模式消费
  (void)info;
  return Napi::Boolean::New(info.Env(), true);
}
Napi::Value ReenableActivation(const Napi::CallbackInfo &info) {
  g_focusStealPrevented = false;
  return Napi::Boolean::New(info.Env(), true);
}
Napi::Value IsFocusStealPrevented(const Napi::CallbackInfo &info) {
  return Napi::Boolean::New(info.Env(), g_focusStealPrevented);
}
Napi::Value MoveToPid(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0) || !IsArgNumber(info, 1) || !IsArgNumber(info, 2)) {
    Napi::TypeError::New(env, "moveToPid(pid, x, y) expects a pid and two numbers")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  // [E] 层2 值校验：moveToPid(0,1,2) → TypeError（第二层存在，双 addon 实测）；
  // 演练探针证实文案逐字："moveToPid requires a positive pid and finite
  // coordinates"（官方独有 cstring moveToPid requires 族，前缀推断获证实）。
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  double mx = info[1].As<Napi::Number>().DoubleValue();
  double my = info[2].As<Napi::Number>().DoubleValue();
  if (pid < 1 || !std::isfinite(mx) || !std::isfinite(my)) {
    Napi::TypeError::New(env,
        "moveToPid requires a positive pid and finite coordinates")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  if (!AxTrustedNoPrompt()) return Napi::Boolean::New(env, false);  // [批次25 axgate25] [E] 未授权态官方 false（[S] 数值校验之后、枚举校验之前）
  // [批次25 topidmouse25] [S] MoveToPid 0x1e310-0x1e424：ghost 开启 → 只移幽灵（pid 为目标）、不向 pid
  // 投递、true（0x1e318-0x1e340）；否则 MouseMoved(5)@(x,y) 经自建 CombinedSessionState（0） 源投到 pid。
  // 旧稿恒投递、用共享 CombinedSessionState 源、不吃 ghost。
  if (ghost_cursor_enabled()) {
    ghost_cursor_move_to_target(mx, my, pid, 0, false);
    return Napi::Boolean::New(env, true);
  }
  return ResolveBool(info, PostSyntheticMouseButtonEventToPid(
                              pid, kCGEventMouseMoved, CGPointMake(mx, my), kCGMouseButtonLeft));
}
Napi::Value MouseDownToPid(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1)) {
    Napi::TypeError::New(env, "mouseDownToPid(pid, button) expects a pid and a button string")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  // [E] 层2 值校验（2026-11-20 双 addon 实测）：mouseDownToPid(0,"left") →
  // TypeError "mouseDownToPid requires a positive pid"（逐字）；
  // mouseDownToPid(42,"side") → button must be 族（尾段实测；前缀按 mouseDown
  // 同族 "mouseDown: button must be 'left', 'right', or 'middle'" 推断 [I]）。
  // pid 门先于 button 门（同 clickAtPoint 层2a→层2b 序，global-input 批次证据）。
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  std::string bstr = info[1].As<Napi::String>().Utf8Value();
  // [批次25 glob25] [S] 官方 Utf8Value 后先过 LowerTrim（转小写 + 去首尾空白）再 ResolveMouseButton
  // ——[E] clickAtPoint(…,"LEFT") / drag(…,"LEFT") 官方 true，我方修前 TypeError。
  bstr = LowerTrim(bstr);
  if (pid < 1) {
    Napi::TypeError::New(env, "mouseDownToPid requires a positive pid")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  if (!AxTrustedNoPrompt()) return Napi::Boolean::New(env, false);  // [批次25 axgate25] [E] 未授权态官方 false（[S] 数值校验之后、枚举校验之前）
  if (!IsValidButton(bstr)) {
    Napi::TypeError::New(env,
        "mouseDownToPid: button must be 'left', 'right', or 'middle'")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  int button = ButtonForString(bstr);
  CGEventType type = button == 0 ? kCGEventLeftMouseDown
                    : button == 1 ? kCGEventRightMouseDown : kCGEventOtherMouseDown;
  return ResolveBool(info, PostSyntheticMouseButtonEventToPid(pid, type, CurrentCursorLocation(), (CGMouseButton)button));
}
Napi::Value MouseUpToPid(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1)) {
    Napi::TypeError::New(env, "mouseUpToPid(pid, button) expects a pid and a button string")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  // [E] 层2 值校验（同 mouseDownToPid 族对称）：官方独有 cstring
  // "mouseUpToPid requires a positive pid"（requires 族成员）+ button must be 族；
  // 2026-11-20 演练双 addon 探针（/tmp/cua-gap-adjudication/probe-gap.mjs）：
  // mouseUpToPid(0,"left") 双侧 TypeError "mouseUpToPid requires a positive pid"
  // 逐字一致——对称推断获官方实测证实。
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  std::string bstr = info[1].As<Napi::String>().Utf8Value();
  // [批次25 glob25] [S] 官方 Utf8Value 后先过 LowerTrim（转小写 + 去首尾空白）再 ResolveMouseButton
  // ——[E] clickAtPoint(…,"LEFT") / drag(…,"LEFT") 官方 true，我方修前 TypeError。
  bstr = LowerTrim(bstr);
  if (pid < 1) {
    Napi::TypeError::New(env, "mouseUpToPid requires a positive pid")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  if (!AxTrustedNoPrompt()) return Napi::Boolean::New(env, false);  // [批次25 axgate25] [E] 未授权态官方 false（[S] 数值校验之后、枚举校验之前）
  if (!IsValidButton(bstr)) {
    Napi::TypeError::New(env,
        "mouseUpToPid: button must be 'left', 'right', or 'middle'")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  int button = ButtonForString(bstr);
  CGEventType type = button == 0 ? kCGEventLeftMouseUp
                  : button == 1 ? kCGEventRightMouseUp : kCGEventOtherMouseUp;
  return ResolveBool(info, PostSyntheticMouseButtonEventToPid(pid, type, CurrentCursorLocation(), (CGMouseButton)button));
}
Napi::Value ScrollToPid(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0) || !IsArgNumber(info, 1) || !IsArgNumber(info, 2) ||
      !IsArgNumber(info, 3) || !IsArgString(info, 4)) {
    Napi::TypeError::New(env,
        "scrollToPid(pid, x, y, delta, direction) expects a pid, x, y, delta, and a direction string")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  // [S] 官方 ScrollToPid@0x1e574 族：direction 经 LowerTrim（转小写+trim）后比较——
  // [E] (NP,1,2,3,"UP")/(NP,1,2,3,"Up") → promise true（2026-11-20 双addon探针，NP 死
  // pid 无接收者）；层2a 先于 direction（[E] (NP,1,2,1.5,"zzz") → delta 文案非 direction）。
  double delta = info[3].As<Napi::Number>().DoubleValue();
  std::string dir = LowerTrim(info[4].As<Napi::String>().Utf8Value());
  double sx = info[1].As<Napi::Number>().DoubleValue();
  double sy = info[2].As<Napi::Number>().DoubleValue();
  int32_t spid = info[0].As<Napi::Number>().Int32Value();
  // [E] (NP,1,2,1.5,"up")/(NP,1,2,0,"up") → 此文案 TypeError；[S] 文案逐字
  // （字面量池 0xabb47 起 "scrollToPid requires a positive pid, finite coordinates,
  // and an integer delta from 1 to 100"）；整数校验同 ScrollAt 的 frintz 模式（0x1b944）。
  if (spid < 1 || !std::isfinite(sx) || !std::isfinite(sy) || delta < 1 || delta > 100 ||
      delta != std::floor(delta)) {
    Napi::TypeError::New(env,
        "scrollToPid requires a positive pid, finite coordinates, and an integer delta from 1 to 100")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  if (!AxTrustedNoPrompt()) return Napi::Boolean::New(env, false);  // [批次25 axgate25] [E] 未授权态官方 false（[S] 数值校验之后、枚举校验之前）
  if (dir != "up" && dir != "down" && dir != "left" && dir != "right") {
    // [E] 官方（2026-11-20 对照）：非四向 direction（LowerTrim 后）→ TypeError
    //（独立于参数形状消息的第二段校验，消息逐字）。
    Napi::TypeError::New(env,
        "scrollToPid: direction must be 'up', 'down', 'left', or 'right'")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  int32_t v = 0, h = 0;
  if (dir == "up") v = (int32_t)delta;
  else if (dir == "down") v = -(int32_t)delta;
  else if (dir == "left") h = -(int32_t)delta;
  else if (dir == "right") h = (int32_t)delta;
  // [S] 2026-11-21 批次 7：官方 scrollToPid 先 PostToPid mouseMoved(5)@(x,y)
  //（0x1eb88-0x1ebac：CreateMouseEvent(5,pt,0)+CGEventPostToPid；创建失败 cbz 软跳过
  // 0x1eba0——省略 move、滚轮照发）——pid 定向滚动的落点定位由此承载。受控 E2E：
  // 旧实现无前置 move 时滚轮事件无定位、不落于 scroll 视图（bar 不动），
  // 官方/补丁后落于视图（batches/mouse-interaction.md #10）。
  // [批次25 cursor25] [S] ScrollToPid 0x1eb74-0x1ec18：自建 CombinedSessionState（0） 事件源（失败 false，0x1ec2c）→
  // mouseMoved(5)@(x,y) 投到 pid（建成失败软跳过，0x1eba0）→ 滚轮 Pixel / 2 / v / h / 0 投到 pid
  //（0x1ebd0-0x1ebec）→ ghost 开启 → ghost_cursor_move_to_target(x,y,pid,0,NO)（0x1ebf0-0x1ec0c）→
  // 返回「滚轮事件建成」。旧稿用共享 CombinedSessionState 源、不吃 ghost，并带一条 pid<0 时全局
  // CGEventPost 的死分支（pid<1 已在值校验抛 TypeError，不可达；官方本函数无 CGEventPost）。
  CGEventSourceRef src = CGEventSourceCreate(kCGEventSourceStateCombinedSessionState);
  if (src == nullptr) return Napi::Boolean::New(env, false);
  CGEventRef mv = CGEventCreateMouseEvent(src, kCGEventMouseMoved, CGPointMake(sx, sy),
                                          kCGMouseButtonLeft);
  if (mv != nullptr) {
    CGEventPostToPid((pid_t)spid, mv);
    CFRelease(mv);
  }
  CGEventRef e = CGEventCreateScrollWheelEvent2(src, kCGScrollEventUnitPixel, 2, v, h, 0);
  if (e != nullptr) {
    CGEventPostToPid((pid_t)spid, e);
    CFRelease(e);
    if (ghost_cursor_enabled()) ghost_cursor_move_to_target(sx, sy, spid, 0, false);
  }
  CFRelease(src);
  return ResolveBool(info, e != nullptr);
}
// [b22-d2] 官方双副本形态收口：ax TU 匿名 ns 副本
// __ZN12_GLOBAL__N_119ResolvedBoolPromiseEN4Napi3EnvEb@0x41328（本定义移入
// 匿名 ns；旧 extern __Z19 形退役，pip TU __ZL19 副本随 pip_window.mm 落地）。
// 体内零改动。
Napi::Value __attribute__((used)) ResolvedBoolPromise(Napi::Env env, bool v) {  // C1SYM12：形参形态对齐（info.Env() → env，零行为差）
  auto d = Napi::Promise::Deferred::New(env);
  d.Resolve(Napi::Boolean::New(env, v));
  return d.Promise();
}
// [b22-d2] 官方 __ZN12_GLOBAL__N_117WaitForCursorNearEddiid@0x4edec（216B）used
// 发射（零调用方=零行为面，b21-f3 B5/C10 先例）：sleep 30ms（0x4ee14-0x4ee24，
// duration 30000000ns）→ 预算 now+100ms（0x5f5e100）→ CGEventCreate(nullptr)
// 轮询（0x4ee6c cbz→重睡 10ms=0x989680）→ CGEventGetLocation→CFRelease→
// |x-tx|、|y-ty| 均 ≤1.0（d12=1.0 常量 0x4ee90-0x4eea0 fabd/fccmp 链）即返。
// int/int/double 三形参官方体零读点（哑参=mangling 载体）；官方两调用点
//（DragToPid 0x20a30/PerformGlobalDrag 0x4ebe4）返回值均被丢弃——批次10 A1
// 不追裁定维持（本仓批次7 编舞复刻无拖尾等待=登记承载差，不捎带改线）。
static void __attribute__((used)) WaitForCursorNear(double tx, double ty, int unused1, int unused2, double unusedTol) {
  (void)unused1; (void)unused2; (void)unusedTol;
  std::this_thread::sleep_for(std::chrono::nanoseconds(30000000));
  const auto deadline = std::chrono::steady_clock::now() + std::chrono::nanoseconds(100000000);
  while (std::chrono::steady_clock::now() < deadline) {
    CGEventRef ev = CGEventCreate(nullptr);
    if (ev == nullptr) {
      std::this_thread::sleep_for(std::chrono::nanoseconds(10000000));
      continue;
    }
    CGPoint loc = CGEventGetLocation(ev);
    CFRelease(ev);
    if (std::fabs(loc.x - tx) <= 1.0 && std::fabs(loc.y - ty) <= 1.0) return;
    std::this_thread::sleep_for(std::chrono::nanoseconds(10000000));
  }
}
}  // namespace（批次14 块尾——[b22-d2] ResolvedBoolPromise/WaitForCursorNear 官方匿名 ns 形承载）
namespace {  // —— 批次14：重开匿名 namespace ——

// —— 5d-2k 定向键盘注入基础设施（2026-11-20 实现化，替换 promise 桩）——
// [S] 官方 .node 符号族（python3 字符串/符号计数）：
//   PostKeyEventToPid(int,string,bool,u8,u32)、PostKeyEventGlobal(string,bool,u8)、
//   KeycodeForKey(string,u16&)、KeycodeForChar(u16,u16&,bool&,unordered_map<u16,pair<u16,bool>>)、
//   ParseKeyChord(string)、QueueHoldKeyToPid(Env,int,string,double,string,bool,string,u32)、
//   QueuePressKeyToPid(Env,int,string,string,bool,u32)、WaitForInputHold(double,string)、
//   InputHoldCancelledForSession(string)、ParseOptionalKeyboardWindowId(info,size_t,u32&)、
//   TryRunSynchronousInputSequence<lambda>(bool&&)。
// [E] 行为矩阵（官方 0.6.5 孤立进程探针，NP=999999999 死 pid，事件无接收者不触达真实进程）：
//   chord："cmd+c"/"cmd+"/"+a"/"a+"/"cmd + c"/"CMD+c"/"Cmd+C"/"⌘"/"⌘+c"/"cmd+⌘"/"cmd+cmd"/
//   "ctrl+alt+delete"/"cmd+shift+a"/"cmd+a+shift"/"a+shift"→true；"AA"/"a+b"/"cmd+c+v"/
//   "++"/"!"/"é"/"中"/"f20"/"notakeyz"/""/"⌘c"(无分隔符)→false；f1-f16→true；
//   大写单字母→true（shift 位）；text ≤1024 字节→true、≥1025→false、空串→true、
//   第 3 参非数宽容；hold duration 单位=秒（2→2.12s true、0.2→0.32s），≤0 或非法
//   chord→立即 false，单槽（挂起中第二个 hold 立即 false），cancelPendingInputHolds
//   首调后关队列（hold/键盘 ToPid→false，Verified→"cancelled"，鼠标定向系不受影响）。
// —— 6 批（2026-11-21）键盘布局感知：官方 KeyboardLayoutKeymap() 复刻 ——
// [S] 官方无独立符号（整体内联于 QueueTypeTextToPid@0x44840；函数名由
// nm __ZZN12_GLOBAL__N_120KeyboardLayoutKeymapEvE10cacheMutex@0xbbb08 证实）：
// 返回 shared_ptr<const unordered_map<u16,pair<u16,bool>>>（缓存指针 0xbbfa0/
// 控制块 0xbbfa8——0x44f04-0x44f34 旧块 __release_weak 交接；InputSourceID
// 缓存串 0xbbfe0）。currentId=LayoutInputSource→kTISPropertyInputSourceID→
// CFStringGetCString→std::string（0x44900-0x44b4c）；lock 后比对，未命中重建：
// autoreleasepool 内 TISCopyCurrentKeyboardLayoutInputSource →
// TISGetInputSourceProperty(kTISPropertyUnicodeKeyLayoutData) → CFDataGetBytePtr
// （0x44bec-0x44c18），keycode 0..0x7f（0x44c40 cmp #0x7f）双轮 {modifier=0,
// shiftKeyMask=0x200}：UCKeyTranslate(layout, keycode, kUCKeyActionDisplay=3,
// modifier, LMGetKbdType(), 0, &deadState, max=4, &produced, buf)
// （0x44c98-0x44cc4 逐寄存器）；err!=0/produced==0 跳过（0x44cc8/0x44cd0），
// ch=buf[0] 已在表不覆盖（先 keycode 优先、base 优先，0x44cdc-0x44e60 内联
// find），emplace(ch,(keycode,shift))。失败路径（source/layout 缺）产出空表
// 仍缓存并更新 SourceID（0x44e64-0x44f6c）。本实现以 mutex+值缓存等价承载
// （shared_ptr 交换语义 JS 不可观测）。
static std::shared_ptr<const std::unordered_map<uint16_t, std::pair<uint16_t, bool>>> KeyboardLayoutKeymap() {
  static std::mutex s_cacheMutex;      // [S] 0xbbb08
  // [d3-structs-batch22] 官方选型迁移：静态值缓存 → shared_ptr<const umap> 快照
  // （官方缓存指针 0xbbfa0+控制块 0xbbfa8；重建=局部表构建后 make_shared<const
  // umap>（官方 0x45f4c emplace 族+0x45e20/0x45e7c/0x45ec4/0x45ed8 dtor 族）
  // +旧快照释放。快照交换语义 JS 不可观测（旧注登记）；读者持不可变快照=
  // 官方并发模型，值面/时序面不变。
  static std::shared_ptr<const std::unordered_map<uint16_t, std::pair<uint16_t, bool>>> s_cached;
  static std::string s_cachedSourceId;  // [S] 0xbbfe0
  std::string sourceId;  // [S] kTISPropertyInputSourceID（0x44a1c literal pool 0xb4298）
  @autoreleasepool {
    TISInputSourceRef src = TISCopyCurrentKeyboardLayoutInputSource();
    if (src != nullptr) {
      CFTypeRef sid = TISGetInputSourceProperty(src, kTISPropertyInputSourceID);
      if (sid != nullptr && CFGetTypeID(sid) == CFStringGetTypeID()) {
        char buf[64];
        if (CFStringGetCString((CFStringRef)sid, buf, sizeof(buf), kCFStringEncodingUTF8))
          sourceId = buf;  // [S] strlen+SSO 构造 0x44aa0-0x44b4c
      }
      CFRelease(src);  // [S] currentId 源 0x44a94
    }
  }
  std::lock_guard<std::mutex> lock(s_cacheMutex);
  if (s_cached != nullptr && !s_cachedSourceId.empty() && s_cachedSourceId == sourceId)
    return s_cached;  // [S] memcmp 快路径 0x44b70-0x44bd0
  std::unordered_map<uint16_t, std::pair<uint16_t, bool>> fresh;
  @autoreleasepool {
    TISInputSourceRef src = TISCopyCurrentKeyboardLayoutInputSource();
    if (src != nullptr) {
      CFDataRef layoutData =
          (CFDataRef)TISGetInputSourceProperty(src, kTISPropertyUnicodeKeyLayoutData);
      if (layoutData != nullptr) {  // [S] 0x44c10 cbz → 空表仍缓存
        const UInt8 *layout = CFDataGetBytePtr(layoutData);  // [S] 0x44c14
        for (uint16_t keycode = 0; keycode < 0x80; keycode++) {
          for (int shift = 0; shift < 2; shift++) {
            UniChar buf[4] = {0};
            UniCharCount produced = 0;
            UInt32 deadState = 0;
            OSStatus st = UCKeyTranslate((const UCKeyboardLayout *)layout,
                                         keycode, 3 /*kUCKeyActionDisplay*/,
                                         shift ? 0x200 /*shiftKeyMask*/ : 0,
                                         LMGetKbdType(), 0, &deadState, 4, &produced, buf);
            if (st != 0 || produced == 0) continue;
            if (fresh.count(buf[0]) == 0)  // [S] 先到先得（keycode 升序=base 优先）
              fresh.emplace(buf[0], std::make_pair(keycode, shift != 0));
          }
        }
      }
      CFRelease(src);  // [S] 0x44e64
    }
  }
  s_cached = std::make_shared<const std::unordered_map<uint16_t, std::pair<uint16_t, bool>>>(std::move(fresh));
  s_cachedSourceId = sourceId;  // [S] 0x44f6c
  return s_cached;
}
// [S] 官方 KeycodeForChar(u16,u16&,bool&,const unordered_map<u16,pair<u16,bool>>&)@0x46d54：
// 先查布局 map（命中 0x46e90：keycode=[node+0x12]、needShift=[node+0x14]→true）；
// miss 且 ch∈[0x9,0x7e]（0x46e44 sub #0x9/cmp #0x75）走 ASCII fallback 跳转表
// （0xa4eae 0x76 项 python 全解码 2026-11-21）：\t→48、\n/\r→36(0x46eb4)、
// ' '→49、'`'→50、小写/数字/基础标点=旧 kChars 值（与 0.6.5 线一致，批次 5
// 修正表已吻合）、A-Z→+0x20 递归（0x46e68，递归返回值写回 needShift 0x46e7c）、
// shift 标点族各带 needShift=1（共享尾 0x474c8 strb #1）：
//   !→18 "→39 #→20 $→21 %→23 &→26 (→25 )→29 *→28 +→24 :→41 <→43 >→47
//   ?→44 @→19 ^→22 _→27 {→33 |→42 }→30 ~→50
// 其余控制字符（0x0b/0x0c/0x0e-0x1f）false（0x46e80 直 ret）；>0x7e false。
static bool KeycodeForChar(uint16_t c, uint16_t &keycode, bool &needShift,
                           const std::unordered_map<uint16_t, std::pair<uint16_t, bool>> &keymap) {
  std::unordered_map<uint16_t, std::pair<uint16_t, bool>>::const_iterator it = keymap.find(c);
  if (it != keymap.end()) {  // [S] 0x46d6c-0x46dbc 内联 hash find
    keycode = it->second.first;
    needShift = it->second.second;
    return true;
  }
  needShift = false;  // [S] 入口清零 0x46d68
  if (c >= 'A' && c <= 'Z') {  // [S] 0x46e68 add #0x20 递归
    bool r = KeycodeForChar((uint16_t)(c - 'A' + 'a'), keycode, needShift, keymap);
    needShift = r;  // [S] 0x46e7c strb w0,[x19]：递归返回值覆盖 needShift（大写恒 shift 位）
    return r;
  }
  if (c < 0x9 || c > 0x7e) return false;  // [S] 0x46e44-0x46e4c
  switch (c) {
    case '\t': keycode = 48; return true;              // [S] 0x471f0
    case '\n': case '\r': keycode = 36; return true;  // [S] 0x46eb4（kVK_Return）
    case ' ': keycode = 49; return true;
    case '`': keycode = 50; return true;
    // shift 标点族（共享尾 0x474c8：strh 键码 + strb #1 → needShift）
    case '!': keycode = 18; needShift = true; return true;
    case '@': keycode = 19; needShift = true; return true;
    case '#': keycode = 20; needShift = true; return true;
    case '$': keycode = 21; needShift = true; return true;
    case '%': keycode = 23; needShift = true; return true;
    case '^': keycode = 22; needShift = true; return true;
    case '&': keycode = 26; needShift = true; return true;
    case '*': keycode = 28; needShift = true; return true;
    case '(': keycode = 25; needShift = true; return true;
    case ')': keycode = 29; needShift = true; return true;
    case '_': keycode = 27; needShift = true; return true;
    case '+': keycode = 24; needShift = true; return true;
    case ':': keycode = 41; needShift = true; return true;
    case '<': keycode = 43; needShift = true; return true;
    case '>': keycode = 47; needShift = true; return true;
    case '?': keycode = 44; needShift = true; return true;
    case '{': keycode = 33; needShift = true; return true;
    case '}': keycode = 30; needShift = true; return true;
    case '|': keycode = 42; needShift = true; return true;
    case '~': keycode = 50; needShift = true; return true;
    case '"': keycode = 39; needShift = true; return true;
    // 基础面（0.6.5 线 kChars 值与 3.18.2 fallback 表逐值一致——跳转表逐 case 核对）
    case 'a': keycode = 0; return true;
    case 's': keycode = 1; return true;
    case 'd': keycode = 2; return true;
    case 'f': keycode = 3; return true;
    case 'h': keycode = 4; return true;
    case 'g': keycode = 5; return true;
    case 'z': keycode = 6; return true;
    case 'x': keycode = 7; return true;
    case 'c': keycode = 8; return true;
    case 'v': keycode = 9; return true;
    case 'b': keycode = 11; return true;
    case 'q': keycode = 12; return true;
    case 'w': keycode = 13; return true;
    case 'e': keycode = 14; return true;
    case 'r': keycode = 15; return true;
    case 'y': keycode = 16; return true;
    case 't': keycode = 17; return true;
    case '1': keycode = 18; return true;
    case '2': keycode = 19; return true;
    case '3': keycode = 20; return true;
    case '4': keycode = 21; return true;
    case '6': keycode = 22; return true;
    case '5': keycode = 23; return true;
    case '=': keycode = 24; return true;
    case '9': keycode = 25; return true;
    case '7': keycode = 26; return true;
    case '-': keycode = 27; return true;
    case '8': keycode = 28; return true;
    case '0': keycode = 29; return true;
    case ']': keycode = 30; return true;
    case 'o': keycode = 31; return true;
    case 'u': keycode = 32; return true;
    case '[': keycode = 33; return true;
    case 'i': keycode = 34; return true;
    case 'p': keycode = 35; return true;
    case 'l': keycode = 37; return true;
    case 'j': keycode = 38; return true;
    case '\'': keycode = 39; return true;
    case 'k': keycode = 40; return true;
    case ';': keycode = 41; return true;
    case '\\': keycode = 42; return true;
    case ',': keycode = 43; return true;
    case '/': keycode = 44; return true;
    case 'n': keycode = 45; return true;
    case 'm': keycode = 46; return true;
    case '.': keycode = 47; return true;
    default: return false;  // 0x0b/0x0c/0x0e-0x1f 控制字符（0x46e80）
  }
}
// —— 批次14 输入拆分（shuru）：官方「解析后值参 helper」三拆自 ParseKeyToken ——
// [S] 官方 ModifierFlag(string const&, unsigned long long&)@0x49be0（380B）：
// 四修饰名命中写出位掩码返 true；未命中不写出参返 false（0x49d38 无 store 实证：
// command→0x100000（0x49d10）、shift→0x20000（0x49d48）、ctrl→0x40000（0x49d40）、
// alt→0x80000（0x49cd4）；双形式 cmd/control/option 由归一化收敛后命中）。
static bool __attribute__((used)) ModifierFlag(const std::string &token, uint64_t &modBit) {  // used：单判定站点 -O3 内联消除防御（xuming C1SYM12 同款工程形态）
  if (token == "command") { modBit = kCGEventFlagMaskCommand; return true; }
  if (token == "alt") { modBit = kCGEventFlagMaskAlternate; return true; }
  if (token == "ctrl") { modBit = kCGEventFlagMaskControl; return true; }
  if (token == "shift") { modBit = kCGEventFlagMaskShift; return true; }
  return false;
}
// [S] 官方 KeycodeForKey(string const&, unsigned short&)@0x49e04（3,612B，
// stp x28,x27,[sp,#-0x40]! 序）——84 项静态表查名出参键码（批次6 P3 表体原样
// 迁入；command/shift/alt/ctrl 四修饰名同表：官方纯修饰 chord 终键路径 0x497c4
// 同源消费）；未命中返 false 不写出参。
static bool KeycodeForKey(const std::string &key, uint16_t &keycode) {
  // [d3-structs-batch22] 官方选型迁移：std::map → unordered_map<string,uint16>
  // initializer_list 静态表（官方 0x4b300 ctor/0x4b374 dtor/0x4b3dc __hash_table
  // dtor——函数局部静态首调建+atexit thunk）。表体=官方 84 项逐项同（本会话
  // 官方 pair-ctor 扫描全量恢复+字长族 N∈{2..10,14} 双侧集合同对拍；含
  // a=0/delete=51/backspace=51 别名位）；find 语义同（键唯一，值面零变化）。
  static const std::unordered_map<std::string, uint16_t> kNames = {
      {"a", 0},    {"s", 1},    {"d", 2},    {"f", 3},    {"h", 4},
      {"g", 5},    {"z", 6},    {"x", 7},    {"c", 8},    {"v", 9},
      {"b", 11},   {"q", 12},   {"w", 13},   {"e", 14},   {"r", 15},
      {"y", 16},   {"t", 17},   {"1", 18},   {"2", 19},   {"3", 20},
      {"4", 21},   {"6", 22},   {"5", 23},   {"=", 24},   {"9", 25},
      {"7", 26},   {"-", 27},   {"8", 28},   {"0", 29},   {"]", 30},
      {"o", 31},   {"u", 32},   {"[", 33},   {"i", 34},   {"p", 35},
      {"enter", 36},
      {"l", 37},   {"j", 38},   {"'", 39},   {"k", 40},   {";", 41},
      {"\\", 42},   {",", 43},   {"/", 44},   {"n", 45},   {"m", 46},
      {".", 47},
      {"tab", 48}, {"space", 49}, {"`", 50},  {"backspace", 51}, {"delete", 51},
      {"esc", 53}, {"command", 55}, {"shift", 56}, {"capslock", 57}, {"alt", 58},
      {"ctrl", 59},
      {"f5", 96},  {"f6", 97},  {"f7", 98},  {"f3", 99},  {"f8", 100},
      {"f9", 101}, {"f11", 103}, {"f13", 105}, {"f16", 106}, {"f14", 107},
      {"f10", 109}, {"f12", 111},
      {"f15", 113}, {"help", 114}, {"home", 115}, {"pageup", 116},
      {"forwarddelete", 117}, {"f4", 118}, {"end", 119}, {"f2", 120},
      {"pagedown", 121}, {"f1", 122}, {"left", 123}, {"right", 124},
      {"down", 125}, {"up", 126},
  };
  auto it = kNames.find(key);
  if (it == kNames.end()) return false;
  keycode = it->second;
  return true;
}
static bool ParseKeyToken(const std::string &tok, bool &isMod, uint32_t &modBit,
                          uint16_t &keycode, bool &needShift) {
  // [S] token 字面量：cmd ⌘ command option alt control ctrl shift return enter escape esc
  // tab space ` backspace delete capslock f1-f16 help home pageup forwarddelete end
  // pagedown left right down up；[E] 大小写不敏感（CMD+c/Cmd+C→true）。
  isMod = false; modBit = 0; keycode = 0; needShift = false;
  std::string low;
  low.reserve(tok.size());
  for (size_t i = 0; i < tok.size(); i++) {
    char c = tok[i];
    low.push_back((char)((c >= 'A' && c <= 'Z') ? c - 'A' + 'a' : c));
  }
  // [S] 2026-11-21 批次 6 ⑤：官方 LowerTrim@0x48c58 = lower+trim+别名归一化
  // （逐指令 0x48e04-0x48f44）：cmd/⌘→command（0x49070 SSO 写 7 字节）、
  // return→enter（0x490ac 写 5 字节）、escape→esc（0x490e0 写 3 字节）、
  // option→alt（0x48ff4）、control→"ctrl"（0x48f48 literal 串构造）。
  // 批次 4 遗留疑问（'return'/'escape' 不在 KeycodeForKey map 但 [E] 有效）
  // 就此闭合：归一化后以 'enter'(36)/'esc'(53) 命中 84 项静态表。
  if (low == "cmd" || tok == "\xe2\x8c\x98") low = "command";
  else if (low == "return") low = "enter";
  else if (low == "escape") low = "esc";
  else if (low == "option") low = "alt";
  else if (low == "control") low = "ctrl";
  // [S] 官方 ModifierFlag@0x49be0：command→0x100000、alt→0x80000（0x49cac len3
  // "alt"）、ctrl→0x40000（0x49c88 len4）、shift→0x20000（0x49c58 len5）；双形式
  // （cmd/control/option）由归一化收敛后命中。
  // [E] 2026-11-21 受控 E2E（ax-actions 批⑥）：官方 shift+a→"A"/option+a→"å"（单字
  // 符）；旧实现修饰 token 不设 keycode（留 0=kVK_ANSI_A），PostKeyChordOfficial 的
  // 修饰键 down 事件实际携带 'a' 键码+修饰 flags → 受控窗幽灵插入（self shift+a→
  // "AA"、shift+b→"AB"、option+a→"åå"）。官方纯修饰 chord 路径 0x497c4 查
  // KeycodeForKey 表发键码——本表已含 command=55/shift=56/alt=58/ctrl=59，此处同源
  // 设置。ParseKeyChord 对修饰 token 不消费 keycode（仅 modBit），返回面不受影响。
  // [S] 批次14 输入拆分：修饰/键码判定改调官方形 helper（ModifierFlag@0x49be0 /
  // KeycodeForKey@0x49e04，行为面=批次6 P3 逐值不变——四修饰名同在 84 表：
  // command=55/alt=58/ctrl=59/shift=56）。
  uint64_t modBit64 = 0;
  if (ModifierFlag(low, modBit64)) {
    isMod = true;
    modBit = (uint32_t)modBit64;
    KeycodeForKey(low, keycode);  // 表含四修饰名，返回值恒 true（键位同旧硬编码）
    return true;
  }
  // [S] 官方单字符键由上表单字符条目承载（"A"→lower→"a"→0，无 shift 位——
  // KeycodeForKey 无 shift 出参，[E] "A"→true 注入裸键位）；单字符 fallback
  // 分支（旧 KeycodeForChar(char) 调用）删除，未知名一律 false。
  return KeycodeForKey(low, keycode);
}
// [S] 批次14 输入拆分：官方 ParseKeyChord(string const&)@0x48884（892B）→
// vector<string> 值返形——'+' 分割（0x48920 find '+'）→LowerTrim（0x489e0）→
// 空 token 跳过（0x48a00 cbnz 长度零→continue）→"none" 跳过不入列（0x48a2c
// len4 w10=0x656e6f6e 逐字，归一化后比对）→push_back；token 计数 >8 整体清空
// 返回（0x48a88 cmp #0x8→0x48a90 置空退出）；空串直接空表（0x48b14）。
// 别名归一化（cmd→command 等）在消费端 ParseKeyToken 幂等完成，token 值面
// 与官方差一档归一化层级、解析结果逐值同（见 6 参组合形注释）。
static std::vector<std::string> __attribute__((used)) ParseKeyChord(const std::string &text) {  // used：组合形全内联防御
  std::vector<std::string> tokens;
  size_t start = 0;
  size_t tokenCount = 0;  // [S] 0x48a88 cmp #0x8：>8 token 整体空表
  while (start <= text.size()) {
    size_t plus = text.find('+', start);
    std::string tok = text.substr(
        start, plus == std::string::npos ? std::string::npos : plus - start);
    tok = LowerTrim(tok);
    if (!tok.empty() && tok != "none") {
      if (++tokenCount > 8) {
        tokens.clear();
        return tokens;
      }
      tokens.push_back(tok);
    }
    if (plus == std::string::npos) break;
    start = plus + 1;
  }
  return tokens;
}
static bool ParseKeyChord(const std::string &text, uint16_t &keycode, uint32_t &mods,
                          bool &needShift,
                          std::vector<std::pair<std::string, uint32_t>> *modTokensOut = nullptr,
                          std::string *finalKeyOut = nullptr) {
  // [S] ParseKeyChord(string)；[E] '+' 分割、token 前后空白 trim、空 token 跳过、
  // 修饰键任意数量/可重复/位置任意、非修饰键 token 至多 1 个、任一 token 不可解析→false、
  // 全空（""/"++"）→false（纯修饰 "cmd+shift"/"cmd+"→true）。
  // [S] micro-stray S5 可选出参：官方 ParseKeyChord 返回 token vector（0x48884），
  // 组合在 QueuePressKeyToPid lambda（0x49410）——本重建以 modTokensOut/finalKeyOut
  // 承载同款逐 token 序（token 经 LowerTrim 小写化入列，别名归一化由消费端
  // ParseKeyToken 幂等完成——历批 [E] 解析面逐值不变）。
  // [S] 批次14：分割/trim/none/8 上限下沉官方 1 参形（上方），组合形仅做逐
  // token 判定。上游 token 大小写不敏感面：官方在 LowerTrim 内小写化，
  // "CMD+NONE" 旧自建→false（NONE 未小写比对）系与官方的边缘分歧，随本批
  // 拆分收敛为官方形（NONE→none 跳过）。
  keycode = 0; mods = 0; needShift = false;
  bool haveKey = false, anyToken = false;
  const std::vector<std::string> tokens = ParseKeyChord(text);
  for (const std::string &tok : tokens) {
    bool isMod; uint32_t modBit; uint16_t kc; bool ns;
    if (!ParseKeyToken(tok, isMod, modBit, kc, ns)) return false;
    anyToken = true;
    if (isMod) {
      mods |= modBit;
      if (modTokensOut != nullptr) modTokensOut->emplace_back(tok, modBit);  // [S] S5
    } else if (haveKey) {
      return false;
    } else {
      haveKey = true; keycode = kc; if (ns) needShift = true;
      if (finalKeyOut != nullptr) *finalKeyOut = tok;  // [S] S5
    }
  }
  return anyToken;
}
// [S] 键盘窗口路径前置声明（实现在 BgInputSyms 之后，依赖 SL 符号表）。
// 官方 PostKeyEventToPid@0x49dc8 在 windowId!=0 时调全局符号
// ZCodePostKeyboardEventToWindow(e,pid,windowId)@0x525f8——旧实现以
// (e, int64 windowId) 调 dlsym 版 CGEventSetWindowLocation 与官方调用形态
// (e, double x, double y)（0x5cc04 fmov d0/d1）不符，本批次弃用该路径。
// [批次25 link25] 键盘窗口路径跨 TU 走共享头的 ZCodePostKeyboardEventToWindow（bg TU 全局 T 符号，
// 官方同名）——此前这里是仅有前向声明、无定义的 static（真定义是 bg TU 匿名 ns 内的局部符号，
// 跨 TU 不可见）→ 未定义符号被 -undefined dynamic_lookup 放行 → 运行时调 NULL。
// [批次25 typepace25b] 自建 PostKeyEventToPid 键码重载（shift 并进事件 flags）退役：唯一调用点是 typeTextToPid
// 闭包的键码字符段，该段已改官方逐事件形。官方同址 0x49d5c 是键名 thin 形（下方保留）。
// [S] 批次14 输入拆分：官方 PostKeyEventToPid(int, string const&, bool,
// unsigned long long, unsigned int)@0x49d5c（168B）键名 thin 形——KeycodeForKey
// 出参键码（0x49d90 bl；失败 0x49d94 cbz→返 false 不建事件）→
// CGEventCreateKeyboardEvent(NULL,kc,down)（0x49d9c mov x0,#0x0——NULL 源）→
// 无条件 CGEventSetFlags(mods)（0x49db0，mods=0 亦 Set）→windowId!=0 走
// ZCodePostKeyboardEventToWindow(e,pid,wid) 直返其果（0x49dc8，无回退——回退
// 在该全局函数体内），否则 CGEventPostToPid 后返 1（0x49ddc/0x49de0 w19=1）；
// CFRelease 后返。官方消费点=QueuePressKeyToPid $_0 终键 up
// （0x498b4 PostKeyEventToPid(pid,key,down=false,acc,wid)）——本仓以
// PostKeyChordToPidUp 终键 up 站对位接入（键码/flags/投递路径与
// PostKeyChordOneToPid 逐值同：finalKey 已归一化，KeycodeForKey 表命中同键位）。
static bool __attribute__((used)) PostKeyEventToPid(int32_t pid, const std::string &key, bool keyDown,
                              uint64_t mods, uint32_t windowId) {  // used：单调用站点内联防御
  uint16_t kc = 0;
  if (!KeycodeForKey(key, kc)) return false;  // [S] 0x49d94
  CGEventRef e = CGEventCreateKeyboardEvent(nullptr, (CGKeyCode)kc, keyDown);
  if (e == nullptr) return false;  // [S] 0x49da8
  CGEventSetFlags(e, (CGEventFlags)mods);  // [S] 0x49db0 无条件
  bool sent = true;
  if (windowId != 0)
    sent = ZCodePostKeyboardEventToWindow(e, pid, windowId);  // [S] 0x49dc8 直返其果
  else
    CGEventPostToPid((pid_t)pid, e);  // [S] 0x49ddc（void 返回，恒视为送达）
  CFRelease(e);
  return sent;
}
// [S+二进制] micro-stray S5：官方 QueuePressKeyToPid lambda（0x49410-0x49a68）逐块。
// [批次25 pressmod25 勘误] 旧注把「纯修饰和弦」分支的序列写成了全部分支。token 先分进
// mods / keys 两个表（ModifierFlag 0x49514-0x495bc）；keys 多于 1 个 → false（0x495e0）。
//  有终键（keys 恰 1 个，0x49604-0x49880）：修饰键只经 ModifierFlag 累进成 acc，不发修饰键
//    本身的事件 → 终键 keyDown（SetFlags acc，0x49744-0x49824）→ 终键 keyUp（同 flags，
//    0x49828-0x4985c）→ 尾部 20ms（0x49880，0x1312d00ns）。
//  纯修饰（keys 空，0x4963c-0x49a0c）：
//   ① 前向 down：逐修饰 token——ModifierFlag→f、KeycodeForKey→kc（0x49698/0x4969c），
//     CGEventCreateKeyboardEvent(NULL,kc,down=true)（0x496ac w2=1），flags 累进
//     （acc|=f 后 SetFlags(acc)，0x496b8 orr + 0x496c4 SetFlags）；windowId!=0 走
//     ZCodePostKeyboardEventToWindow(e,pid,wid)（0x496d4）否则 CGEventPostToPid(pid,e)
//     （0x496ec）→CFRelease；token 入 pressed 列（0x49700）。任一步失败整体 false。
//   ② 倒序 up：pressed 自尾向前（0x49968 ldr/sub #0x18 反向游标）——acc &= ~f
//     （0x4999c bic）后 keyUp 带剩余 flags（0x499c0 SetFlags(x21)）→ post → release。
//   ③ 尾部 20ms pacing（0x49a0c sleep 0x1312d00ns=20ms）。
//  [E] 测试靶原始事件日志（v3.3 --rlog，2026-11-24）：cmd+a → [a↓ cmd][a↑ cmd]；
//  cmd+shift → [cmd↓][shift↓][shift↑][cmd↑]；各事件间隔 0ms。hold 路径
//  （PostKeyChordToPidDown/Up，官方 hold lambda 0x4ca50）两种情况都发修饰键事件，两侧同。
// 注意：KeycodeForKey 无 shift 出参（批次 6 P3）——本序列不带 needShift 位。
static bool PostKeyChordOneToPid(int32_t pid, const std::string &tok, uint64_t flags,
                                bool keyDown, uint32_t windowId) {
  bool isMod = false; uint32_t modBit = 0; uint16_t kc = 0; bool ns = false;
  if (!ParseKeyToken(tok, isMod, modBit, kc, ns)) return false;  // [S] 0x4969c cbz
  CGEventRef e = CGEventCreateKeyboardEvent(nullptr, (CGKeyCode)kc, keyDown);
  if (e == nullptr) return false;  // [S] 0x496b4 cbz
  CGEventSetFlags(e, (CGEventFlags)flags);  // [S] 0x496c4（官方无条件 SetFlags）
  bool sent = true;
  if (windowId != 0)
    sent = ZCodePostKeyboardEventToWindow(e, pid, windowId);  // [S] 0x496d4
  else
    CGEventPostToPid((pid_t)pid, e);  // [S] 0x496ec（void 返回，恒视为送达）
  CFRelease(e);  // [S] 0x496f4
  return sent;
}
// [S] keyboard-e2e D4：down 半段（前向修饰 down 累进+终键 down）——官方 hold
// lambda $_0（0x4cad0-0x4cfe0）同构，pressKeyToPid 序列前半复用。
static bool PostKeyChordToPidDown(
    int32_t pid, const std::vector<std::pair<std::string, uint32_t>> &modTokens,
    const std::string &finalKey, uint32_t windowId) {
  uint64_t acc = 0;
  for (const auto &mt : modTokens) {  // ① 前向 down（累进）
    acc |= mt.second;                 // [S] 0x496b8 orr（含本位后 SetFlags）
    if (!PostKeyChordOneToPid(pid, mt.first, acc, true, windowId)) return false;
  }
  if (!finalKey.empty()) {  // ② 终键 down（全量 flags）
    if (!PostKeyChordOneToPid(pid, finalKey, acc, true, windowId)) return false;
  }
  return true;
}
// [S] keyboard-e2e D4：up 半段（终键 up 全量 acc+倒序修饰 up 递减）——官方 hold
// 结束/取消释放路径与 pressKeyToPid 序列后半同构。
static bool PostKeyChordToPidUp(
    int32_t pid, const std::vector<std::pair<std::string, uint32_t>> &modTokens,
    const std::string &finalKey, uint32_t windowId) {
  uint64_t acc = 0;
  for (const auto &mt : modTokens) acc |= mt.second;
  bool ok = true;
  if (!finalKey.empty())
    // [S] 批次14：终键 up 改走官方键名 thin 形（0x498b4 调用站对位；与
    // PostKeyChordOneToPid 逐值等价——见上方 PostKeyEventToPid 注释）。
    ok = PostKeyEventToPid(pid, finalKey, false, acc, windowId);
  for (auto it = modTokens.rbegin(); it != modTokens.rend(); ++it) {  // ③ 倒序 up（递减）
    acc &= ~(uint64_t)it->second;  // [S] 0x4999c bic（先摘位再 SetFlags）
    if (!PostKeyChordOneToPid(pid, it->first, acc, false, windowId)) ok = false;
  }
  return ok;
}
static bool PostKeyChordOfficial(
    int32_t pid, const std::vector<std::pair<std::string, uint32_t>> &modTokens,
    const std::string &finalKey, uint32_t windowId) {
  // [批次25 pressmod25] [S] 0x495fc cmp #0x18 按 keys 个数分两支；[E] 见上方勘误注。
  uint64_t acc = 0;
  for (const auto &mt : modTokens) acc |= mt.second;
  bool ok = true;
  if (!finalKey.empty()) {
    // 有终键：修饰键只并入 flags，不发修饰键本身的事件
    if (!PostKeyChordOneToPid(pid, finalKey, acc, true, windowId)) return false;
    ok = PostKeyEventToPid(pid, finalKey, false, acc, windowId);
  } else {
    // 纯修饰：前向修饰键 down（flags 累进）→ 倒序 up（flags 递减）
    if (!PostKeyChordToPidDown(pid, modTokens, finalKey, windowId)) return false;
    ok = PostKeyChordToPidUp(pid, modTokens, finalKey, windowId);
  }
  std::this_thread::sleep_for(std::chrono::nanoseconds(20000000));  // 尾部 0x1312d00ns
  return ok;
}
// [S][jiaodian-batch15] 签名+事件对官方归一：PostUnicodeTextToPid(int, const
// u16string&, uint)@0x474e4（628B）。逐指令：入参即 UTF-16 串，按 20 code units
// 分块（0x47544 cmp #0x14）；每块构造 down+up 两键盘事件（CGEventCreateKeyboard
// Event(NULL,0,true/false)——0x47558/0x4756c source=NULL 非 CuaEventSource）；
// 两事件各 CGEventKeyboardSetUnicodeString（0x475a4/0x475b4）；windowId!=0 →
// ZCodePostKeyboardEventToWindow 两投（0x475d0/0x475e4，任一 false 释放后返
// false——down 失败 up 不投）；windowId==0 → CGEventPostToPid×2（0x476cc/
// 0x476d8）；块间 sleep 0x7a1200ns=7,905,280（0x4750c w26 常量，两分支同
// 0x47604/0x476f0）；空串直返 true（0x47708——0 长事件不构造）；任一事件
// null → 释放已建返 false（0x47710-0x47734）。旧 char 版（string,bool keyDown,
// windowId）+两次调用 down/up 对为本仓异形承载（extra 0x6e960 一面），本批
// 退役归一；值面差异同批对齐（source/空串/成对投递）。
static bool PostUnicodeTextToPid(int32_t pid, const std::u16string &text,
                                 uint32_t windowId) {
  const size_t total = text.size();
  const char16_t *data = text.c_str();
  for (size_t off = 0; off < total; off += 20) {
    const size_t len = total - off < 20 ? total - off : 20;
    CGEventRef down = CGEventCreateKeyboardEvent(nullptr, 0, true);
    CGEventRef up = CGEventCreateKeyboardEvent(nullptr, 0, false);
    if (down == nullptr || up == nullptr) {
      if (down != nullptr) CFRelease(down);
      if (up != nullptr) CFRelease(up);
      return false;
    }
    CGEventKeyboardSetUnicodeString(down, (UniCharCount)len, (const UniChar *)(data + off));
    CGEventKeyboardSetUnicodeString(up, (UniCharCount)len, (const UniChar *)(data + off));
    bool ok = true;
    if (windowId != 0) {
      ok = ZCodePostKeyboardEventToWindow(down, pid, windowId) &&
           ZCodePostKeyboardEventToWindow(up, pid, windowId);
    } else {
      CGEventPostToPid((pid_t)pid, down);
      CGEventPostToPid((pid_t)pid, up);
    }
    CFRelease(down);
    CFRelease(up);
    if (!ok) return false;
    std::this_thread::sleep_for(std::chrono::nanoseconds(0x7a1200));  // [S] 0x4750c
  }
  return true;
}
static uint32_t ParseModifierFlags(const std::string &s) {
  // [S] 批次10 A1（F6）：官方 dragToPid（0x1f410）/窗口系 modifiers 经
  // ParseModifierFlags@0x4e334 = ParseKeyChord（'+' 分割+token trim+LowerTrim 别名
  // 归一）逐 token ModifierFlag@0x49be0：alt/opt→0x80000、ctrl→0x40000、shift→
  // 0x20000、command→0x100000；未知名忽略、永不失败。旧实现 ',/空格' 额外分隔+
  // 无 trim 系捷径（flags 值面不变，NP 不可区分，保真对齐）。
  if (s.empty()) return 0;
  uint32_t flags = 0;
  std::string low;
  for (size_t i = 0; i < s.size(); i++) {
    unsigned char c = (unsigned char)s[i];
    low.push_back((char)(c >= 'A' && c <= 'Z' ? c - 'A' + 'a' : c));
  }
  size_t start = 0;
  while (start <= low.size()) {
    size_t sep = low.find('+', start);
    std::string tok = low.substr(
        start, sep == std::string::npos ? std::string::npos : sep - start);
    size_t b = tok.find_first_not_of(" \t");
    size_t e = tok.find_last_not_of(" \t");
    if (b != std::string::npos) {
      tok = tok.substr(b, e - b + 1);
      // LowerTrim 别名归一（批次6 ⑤：cmd/⌘→command、option→alt、control→ctrl）
      if (tok == "cmd" || tok == "\xe2\x8c\x98") tok = "command";
      else if (tok == "option") tok = "alt";
      else if (tok == "control") tok = "ctrl";
      if (tok == "command") flags |= kCGEventFlagMaskCommand;
      else if (tok == "ctrl") flags |= kCGEventFlagMaskControl;
      else if (tok == "alt" || tok == "opt") flags |= kCGEventFlagMaskAlternate;
      else if (tok == "shift") flags |= kCGEventFlagMaskShift;
    }
    if (sep == std::string::npos) break;
    start = sep + 1;
  }
  return flags;
}
// [S] 批次14 输入拆分：官方 ParseOptionalKeyboardWindowId(Napi::CallbackInfo
// const&, size_t, unsigned int&)@0x4d930（1,092B）出参形——本仓值返形改官方
// 出参形为承载本体，值返形降为薄壳（[E] 第 3 参缺省/非数→宽容、数值 0=不定向
// 逐值不变；v∈(0,4294969344.0] 门=官方 0x4da5x 段界值）。
static bool __attribute__((used)) ParseOptionalKeyboardWindowId(
    const Napi::CallbackInfo &info, size_t idx, uint32_t &windowId) {  // used：薄壳内联防御
  // [批次25 kbdwrap25] [S] 官方 0x4d930（bool 返回）：实参缺席 / undefined / null → true（windowId=0）；
  // 在场则必须是 [1, 2^32-1] 的整数 → windowId；否则 false。Verified 面据此回 invalid_target
  //（[E] type/press 第 4 参、hold 第 6 参：0 / 1.5 / -1 / NaN / Inf / 2^32 / 非数值 → invalid_target，
  // 1 与 2^32-1 放行）；plain 面忽略返回值、windowId 保持 0（[E] 死 pid 各形态均 true）。
  windowId = 0;
  if (info.Length() <= idx) return true;
  if (info[idx].IsUndefined() || info[idx].IsNull()) return true;
  if (!info[idx].IsNumber()) return false;
  const double v = info[idx].As<Napi::Number>().DoubleValue();
  if (!(v >= 1.0 && v <= 4294967295.0 && std::floor(v) == v)) return false;
  windowId = (uint32_t)v;
  return true;
}
static uint32_t ParseOptionalKeyboardWindowId(const Napi::CallbackInfo &info, size_t idx) {
  uint32_t windowId = 0;
  ParseOptionalKeyboardWindowId(info, idx, windowId);
  return windowId;
}
struct InputHoldEntry {
  uint64_t id;
  int32_t pid;
  uint16_t keycode;
  uint32_t mods;
  bool needShift;
  uint32_t windowId;
  std::chrono::steady_clock::time_point deadline;
  bool cancelled;
  // [S] 批次14：官方 hold 注册表含会话键（WaitForInputHold/InputHoldCancelled
  // ForSession 按 session 匹配；plain/verified 调用面恒传空串——空串面官方
  // 0x4c438 直接 false，行为面不变）。
  std::string session;
  // keyboard-e2e D4：和弦流承载（官方 hold 逐 token 键码事件，单 keycode+flags
  // 不再是全部信息）
  std::vector<std::pair<std::string, uint32_t>> modTokens;
  std::string finalKey;
};
static std::mutex g_inputHoldMutex;               // [S] hold 注册表（Queue/Wait/Cancel 族）
static std::condition_variable g_inputHoldCv;     // [S] WaitForInputHold 的唤醒面
static std::vector<InputHoldEntry> g_inputHolds;  // [E] 单槽：挂起中至多 1 个
// （g_inputQueueClosed 定义已前移至 preventActivation 门控注释块——消费点上移所致）
// [S] 批次24 输入时序（G2）：官方无「任一 cs 首调全局取消」位——cs 仅向会话
// 取消集（0xbc0e8）emplace（0x26060），不置 0xbbe72 字节、不扫注册表；旧
// g_anySessionCancelDone 并集承载（InputHoldCancelledForSession/WaitForInputHold/
// TryRunSynchronousInputSequence 三消费点）随本批退役。
// [d3-structs-batch22] 官方取消会话集（全局 unordered_set<string>@bss 0xbc0e8，
// dtor thunk 0x189c）：cancelInputHoldsForSession emplace（官方 0x26060），
// InputHoldCancelledForSession/WaitForInputHold 谓词 find（官方 0x4c448 族）
// ——会话归属取消的官方第一承载面。
static std::unordered_set<std::string> g_cancelledHoldSessions;
static uint64_t g_nextInputHoldId = 1;
static InputHoldEntry *FindInputHoldLocked(uint64_t id) {
  for (auto &h : g_inputHolds)
    if (h.id == id) return &h;
  return nullptr;
}
static void RemoveInputHoldLocked(uint64_t id) {
  for (auto it = g_inputHolds.begin(); it != g_inputHolds.end(); ++it)
    if (it->id == id) {
      g_inputHolds.erase(it);
      return;
    }
}
static void CancelAllInputHoldsLocked() {
  for (auto &h : g_inputHolds) h.cancelled = true;
  g_inputHoldCv.notify_all();
}
// [S] 批次14 输入拆分：官方 InputHoldCancelledForSession(string const&)@0x4c3f4
// （156B）——锁状态 mutex→取消字节（0x4c418 tbz 0xe72）置位→true；空 session→
// false（0x4c438 cbz）；注册表 session 命中→true（0x4c448 __hash_table find）。
// [S] 批次24 输入时序（G2）：0xe72 字节仅 cancelPendingInputHolds 置位
// （0x261ec strb #1），cs 不触碰——旧 g_inputQueueClosed‖g_anySessionCancelDone
// 并集超集面退役，字节面=g_inputQueueClosed 单承载（官方 1:1）。
static bool __attribute__((used)) InputHoldCancelledForSession(const std::string &session) {
  std::lock_guard<std::mutex> lock(g_inputHoldMutex);
  if (g_inputQueueClosed) return true;  // [S] 0x4c418 字节面（批次24：单承载）
  if (session.empty()) return false;                              // [S] 0x4c438
  // [d3-structs-batch22] 官方 0x4c448=取消会话集 find（0xbc0e8 unordered_set）
  // ——旧 pending 线性扫描承载退役，sticky 会话取消=官方语义（[E] cs 行为面）。
  if (g_cancelledHoldSessions.find(session) != g_cancelledHoldSessions.end()) return true;
  return false;
}
// [S] 批次14 输入拆分：官方 WaitForInputHold(double, string const&)@0x4d318
// （1,012B）——deadline=now+d·1e9；谓词=InputHoldCancelledForSession(session)
// 语义（锁内内联同判，官方 0x4bed4 QueueHoldKeyToPid 亦内联同段）；出口再看
// 取消位，未取消→true。P19（批次10 A1 F1）：d==0→deadline 已过→立即出→未取消
// →true（0x4d658-0x4d6d4 cset eq 段）。本仓以 cv wait_until 谓词形承载官方
// 1ms 粒度轮询（时序等价面，resolve 值/时点逐值同——[E] 批次10 hold 族矩阵）。
static bool __attribute__((used)) WaitForInputHold(double durationSeconds,
                                                  const std::string &session) {
  const std::chrono::steady_clock::time_point deadline =
      std::chrono::steady_clock::now() +
      std::chrono::duration_cast<std::chrono::steady_clock::duration>(
          std::chrono::duration<double>(durationSeconds));
  std::unique_lock<std::mutex> lock(g_inputHoldMutex);
  const auto cancelledNow = [&]() -> bool {
    if (g_inputQueueClosed) return true;  // [S] 0xe72 字节面（批次24：单承载）
    if (session.empty()) return false;
    if (g_cancelledHoldSessions.find(session) != g_cancelledHoldSessions.end())
      return true;  // [d3-structs-batch22] 官方取消会话集 find（0x4c448 同判谓词）
    return false;
  };
  g_inputHoldCv.wait_until(lock, deadline, cancelledNow);
  return !cancelledNow();  // [S] 出口再看 cancel
}
static int KeyboardVerifiedGateState() {
  // [E] 键盘 ToPid 族统一门（2026-11-20 对照）：关队列（cancelPendingInputHolds 首调）
  // → 1；挂起 hold → 2（非 Verified 族按 false，Verified 族按 cancelled/input_busy，
  // 均先于 bundle 校验；鼠标定向系不受影响）。
  std::lock_guard<std::mutex> lock(g_inputHoldMutex);
  if (g_inputQueueClosed) return 1;
  if (!g_inputHolds.empty()) return 2;
  return 0;
}
// [S][gongren-batch14] 官方 InputWorker 类级重建（旧承载=HoldKeyToPidWorker+
// HoldKeyGlobalAsyncWorker 两类，a1-batch10「二对一登记族」就此收口本域两站点；
// 其余三官方构造站点 0x1ccf4/0x4522c/0x48690=Queue*ToPid λ 承载，shuru 域移交）。
// 布局（ctor@0x45bc8 ldr/str 反推，[T] 逐偏移）：
//   +0x00 vtable / +0x68 env / +0x70..0x77 deferred（AsyncWorker 基类面）
//   +0x80..0x97 perform function<bool()>（libc++ SBO，管理器@+0x98）
//   +0xa0 verified(u8) / +0xa1 ok(u8) / +0xa8..0xbf error string
//   +0xc0 deadline(time_point i64)
//   +0xc8..0xdf failureProbe function<bool()>（SBO，管理器@+0xe0）
//   +0xe8 int 参（=ghost 动作 kind；OnOK 0x47bec kind!=0 → end_action——
//   [jihuo24-batch24] 收溯，gongren-batch14 旧 [I] 就此销案） /
//   +0xf0..0x107 session string（end_action 实参）
// Execute@0x47a90（324B）：deadline 首查（ldr x20,[+0xc0]→now cmp b.ge →
// "input_expired" 0x47b10）→ 单槽 mutex(0xbbc00) try_lock 失败 → "input_busy"
// （0x47b30）→ 第二锁(0xbbbc0) 下读 cancel 字节(0xbbe72)（本仓并入 failureProbe
// 判别，输出面同形——预查仅提前 cancelled 定谳，登记）→ perform()（+0x98 空则
// __throw_bad_function_call 0x47bb8；本仓闭包恒非空）→ 失败时 failureProbe()
// （+0xe0 空则跳过 0x47b6c cbz）区分 "rejected"/"cancelled"（0x47b74 csel）→
// 单槽解锁（0x47ba4）。
// [jihuo24-batch24] [S] 注入包装 ghost 动作三连 + InputWorker::OnOK
// end_action（G6 激活语义对齐）。官方位点：QueueTypeTextToPid 0x4501c-0x45034
//（begin kind=1）/ QueuePressKeyToPid 0x484c0-0x484d4（kind=2）/
// QueueHoldKeyToPid 0x4bfd0-0x4bfe8（kind=1）——enabled() 为真才 begin
//（0x484c4 cbz w0 三连跳过；request_session 仍无条件取 0x484d8 传 worker）；
// InputWorker ctor w6 实录：type=1（0x4522c）/press=2（0x48690）/hold=1
//（0x4c140）、global/drag=0（0x25bf8/0x1ccf4——不收口）；OnOK 0x47bec-0x47c04：
// kind(+0xe8)!=0 即 ghost_cursor_end_action_session(+0xf0 session)——不受
// enabled 门。机制（探针 P1-P8，/tmp/batch24-jihuo/probe2；sample 实录
// probe4）：end_action → 组缺 → EnsureGhostInit → NSApp finishLaunching +
// EnsureAppKitPump（uv_prepare 挂 default loop 排空 NSRunLoop=泵启动点）→
// 泵排空主派发队列时，宿主此前 performAction(AXPress) 残留 SyntheticFocusGuard
// 的 350ms dispatch_after 还原块（无泵期间挂起，静置期不自行触发——probe3
// 时间线）执行 → FocusGuardRestoreFrontmost 以 activateWithOptions:0 激活
// 守卫原前台 pid。矩阵 B 层官方 ToPid 注入后 subject active/key=1（官方=中立
// AXPress 观测者+注入者同宿主，ctxReset 装甲与泵启动同进程）即此机制；
// P1 单宿主序列定量复现、P2/P3/P4 阴性对照。跨 TU 直调 ghost C-ABI（外部
// 链接直调先例=bg 域采样面）。
extern "C" bool ghost_cursor_enabled(void);
extern "C" std::string ghost_cursor_request_session();
extern "C" void ghost_cursor_begin_action_session(int32_t kind, const char *session);
extern "C" void ghost_cursor_end_action_session(const char *session);
static void GhostInputActionBegin(int32_t kind) {
  if (!ghost_cursor_enabled()) return;  // [S] 0x484c4 enabled 门
  ghost_cursor_begin_action_session(kind, ghost_cursor_request_session().c_str());
}
// [S][gongren-batch14] Execute 单槽门全局（官方 0xbbc00 mutex 对）。
// [批次25 mousestate25] [S] 官方 InputWorker::Execute（0x47ab0-0x47ab4 → 0xbbc00）与
// TryRunSynchronousInputSequence（0x4e48c → 0xbbc00）/ typeTextGlobal（0x21f0c 起）/ pressKeyGlobal /
// keyDownGlobal / keyUpGlobal 的 try_lock 是**同一把** mutex（_MergedGlobals+184）。旧稿拆成
// g_inputPostMutex 与 g_inputWorkerGate 两把——「ToPid worker 在途时 drag()/全局键盘函数」两侧
// 互不排斥；官方均 false。本批并回一把（引用别名，Execute 调用点不动）。
static std::mutex &g_inputWorkerGate = g_inputPostMutex;
// [批次25 kbdwrap25] [S] 在途 InputWorker 槽计数（官方 0xbbee8，uint64）：五个建 worker 的包装点在
// 创建前先判「>7 → input_busy」再 casal 自增（QueueTypeTextToPid 0x44fa4-0x44ff8 /
// QueuePressKeyToPid 0x48444 / QueueHoldKeyToPid 0x4bf50 / HoldKeyGlobalAsync 0x25a10 /
// DragAsync 0x1cbd4）；nothrow new 失败回滚自减；~InputWorker（0x478a4）自减（为 0 不减）。
// 即至多 8 个 InputWorker 同时存活，第 9 个起在包装点同步拒绝、不建 worker、不发 ghost begin
//（[E] 同一 tick 连发 12 个 typeTextToPid：官方第 9-12 个在同步循环后的第一轮微任务落定，
// 第 2-8 个经 worker try_lock；我方修前 11 个全经 worker）。旧稿登记为「会话槽计数门
// 不承载」——非 ghost 会话域所有物，本批闭合。读写都在 JS 线程（包装点创建、OnOK 后析构），
// 无跨线程竞争；atomic 取 casal 的 acq-rel 语义。
static std::atomic<uint64_t> g_inputWorkerSlots{0};
static bool InputWorkerSlotAcquire() {  // false = 已有 ≥8 个在途 worker
  uint64_t cur = g_inputWorkerSlots.load(std::memory_order_relaxed);
  while (cur <= 7) {
    const uint64_t next = cur + 1;
    if (g_inputWorkerSlots.compare_exchange_weak(cur, next, std::memory_order_acq_rel)) return true;
  }
  return false;
}
static void InputWorkerSlotRelease() {
  uint64_t cur = g_inputWorkerSlots.load(std::memory_order_relaxed);
  while (cur != 0 &&
         !g_inputWorkerSlots.compare_exchange_weak(cur, cur - 1, std::memory_order_acq_rel)) {
  }
}
class InputWorker : public Napi::AsyncWorker {
 public:
  InputWorker(Napi::Env env, std::function<bool()> perform, bool verified,
              std::chrono::steady_clock::time_point workerDeadline,
              std::function<bool()> failureProbe, int slot, std::string session)
      : Napi::AsyncWorker(env), perform_(std::move(perform)), verified_(verified),
        workerDeadline_(workerDeadline), failureProbe_(std::move(failureProbe)),
        slot_(slot), session_(std::move(session)),
        deferred_(Napi::Promise::Deferred::New(env)) {}
  Napi::Promise Promise() { return deferred_.Promise(); }
  // [批次25 kbdwrap25] [S] ~InputWorker@0x478a4：在途槽计数自减（为 0 不减）
  ~InputWorker() override { InputWorkerSlotRelease(); }
  void Execute() override {
    // [S] 0x47aa0-0x47b2c：worker 启动期限首查（now+2s 硬顶）。
    if (std::chrono::steady_clock::now() >= workerDeadline_) {
      ok_ = false;
      error_ = "input_expired";
      return;
    }
    // [S] 0x47ab0-0x47b4c：worker 级单槽门（try_lock → "input_busy"）——队列级
    // 单槽门（HoldKey 两站点既有）之上的官方第二道串行化，真并发才可达
    //（探针面单发不可达）。
    // [批次25 kbdwrap25] RAII 持闸：Execute 的每条出口（含下方关队列复查的早退）都释放闸。
    // [S] 0x47ab0-0x47b4c：worker 级单槽门（try_lock → "input_busy"）——队列级
    // 单槽门之上的官方串行化，真并发才可达。旧形裸 try_lock + 函数尾 unlock：插入早退
    // 分支时漏解锁会让闸永久锁死（之后所有 worker input_busy），三步重叠序列探针
    //（/tmp/cua-parity/probe-slotleak2.cjs busyHold）实测抓到后改 RAII。
    std::unique_lock<std::mutex> gate(g_inputWorkerGate, std::try_to_lock);
    if (!gate.owns_lock()) {
      ok_ = false;
      error_ = "input_busy";
      return;
    }
    // [S] 0x47ac0-0x47b0c：取闸后在 0xbc0 锁内复查关队列字节（0xe72）==1 →
    // "cancelled"、不执行闭包（所有 InputWorker 同门；press/hold 的 Verified 关队列
    // "cancelled" 即此来源）。被拒的 worker 不会登记 hold 条目。
    {
      std::lock_guard<std::mutex> lock(g_inputHoldMutex);
      if (g_inputQueueClosed) {
        ok_ = false;
        error_ = "cancelled";
        return;
      }
    }
    // [S] 0x47b50-0x47bb4：perform 闭包（down→wait→up 全序列，官方 $_0 形）；
    // 失败经 failureProbe（官方 $_1 形）区分 rejected/cancelled。
    ok_ = perform_ ? perform_() : false;
    if (!ok_) {
      const char *e = "rejected";
      if (failureProbe_ && failureProbe_()) e = "cancelled";
      error_ = e;
    }
  }
  // [E] 2026-11-21 受控 E2E（ax-actions 批⑤）：Verified hold 完成→{ok:true,error:null}，
  // 被取消 →{ok:false,error:"cancelled"}；非 Verified 保持 bool（批次3 官方对照）。
  // OnOK@0x47bd4（972B）双形态开关=+0xa0（verified）。
  void OnOK() override {
    // [jihuo24-batch24] [S] 0x47bec-0x47c04：+0xe8 kind 非 0 →
    // ghost_cursor_end_action_session(+0xf0 session c_str)——注入完成回调
    // 收口 ghost 动作（G6 机制注见 g_inputWorkerGate 上方 jihuo24 块）。
    // 官方 kind：hold ToPid=1/type=1/press=2、global/drag=0 不收口——本仓
    // slot=1 仅 hold ToPid 站点，global/drag 既有 0 不动。
    if (slot_ != 0) ghost_cursor_end_action_session(session_.c_str());
    if (!verified_) {
      deferred_.Resolve(Napi::Boolean::New(Env(), ok_));
      return;
    }
    Napi::Object o = Napi::Object::New(Env());
    o.Set("ok", Napi::Boolean::New(Env(), ok_));
    o.Set("error", ok_ ? (Napi::Value)Env().Null()
                       : (Napi::Value)Napi::String::New(Env(), error_.c_str()));
    deferred_.Resolve(o);
  }
  void OnError(const Napi::Error &err) override { deferred_.Reject(err.Value()); }

 private:
  std::function<bool()> perform_;
  bool verified_ = false;
  bool ok_ = false;
  std::string error_ = "rejected";
  std::chrono::steady_clock::time_point workerDeadline_;
  std::function<bool()> failureProbe_;
  int slot_ = 0;
  std::string session_;
  Napi::Promise::Deferred deferred_;
};
// [E] 2026-11-21 受控 E2E（ax-actions 批④⑤）：verifiedResolve=true 供
// HoldKeyToPidVerified——内部早退/chord 拒绝面改 {ok:false,error:...}
//（chord→rejected、关队列→cancelled、单槽→input_busy；与外层门同字面量）。
// 整合注记（第七十九轮合入）：keyboard-e2e D4 已将 down/up 改为和弦 token 流
//（modTokens/finalKey），本锚仅追加 verified 分支，D4 机制原样保留。
// —— 批次14 输入拆分（shuru）：官方值参形 QueueHoldKeyToPid ——
// [S] 官方 QueueHoldKeyToPid(Napi::Env, int, string, double, string, bool, string,
// uint32_t)@0x4bc28（1,996B）——NAPI 包装（holdKeyToPid/HoldKeyToPidVerified）留
// 形参解析+外层门，本函数承载队列门序+双闭包 worker 构造（$_0 ctor@0x4c074→
// $_1 ctor@0x4c0ec→InputWorker ctor@0x4c140 (env,fn,verified,deadline,fn,1,
// session)；$_0 值捕 pid/key/duration/session/verified/bundle/windowId 六族
// 0x4c010-0x4c068，$_1 值捕 session 0x4c0d8）。行为面=[E] 历批锁定（批次10 A1
// F1/F5、keyboard-e2e D4、ax-actions 批④⑤）逐值不变：解析在队列侧一次完成
//（官方 $_0 内二次 ParseKeyChord 的等价承载——解析纯函数，双跑同果），
// worker 序列同构。h 会话键入注册表（官方 hold 注册表含 session；本仓调用面
// 恒空串——InputHoldCancelledForSession 空串面 0x4c438 直接 false）。
// [批次25 kbworker25] [S] 官方 Queue{TypeText,PressKey,HoldKey}ToPid 的 $_0 闭包一律经
// InputWorker（QueueTypeTextToPid ctor@0x4522c、QueuePressKeyToPid 同形；OnOK@0x47bd4 按
// kind≠0 收口 ghost 动作）。本仓此前仅 hold 站点经 worker，type/press 闭包在 JS 线程同步
// 直调——JS 线程被整段打字阻塞，且重叠的键盘操作排队后放行。worker 级单槽门
//（InputWorker::Execute try_lock→"input_busy"）给出官方的可观测语义：[E] probe-busy2
//（2026-11-24）打字进行中连发：pressKeyToPid→false、Verified→{ok:false,error:"input_busy"}、
// holdKeyToPid→false；scrollToPid 不受影响。
static Napi::Value QueueKeyboardInputWorker(Napi::Env env, std::function<bool()> perform,
                                            bool verified, int slot,
                                            std::function<bool()> failureProbe = nullptr) {
  // [批次25 kbdwrap25] [S] 包装点在途槽门（QueueTypeTextToPid 0x44fa4-0x4500c / QueuePressKeyToPid
  // 0x48444-0x484a8）：已有 ≥8 个在途 InputWorker → 不建 worker，verified →
  // {ok:false,error:"input_busy"}、否则 promise false；nothrow new 失败 → 槽回滚 +
  // 非 verified promise false / verified "worker_error"（0x451bc-0x451f4）。
  if (!InputWorkerSlotAcquire())
    return verified ? ResolvedInputOutcomePromise(env, false, "input_busy")
                    : ResolvedBoolPromise(env, false);
  InputWorker *w = new (std::nothrow) InputWorker(env, std::move(perform), verified,
                                                   std::chrono::steady_clock::now() +
                                                       std::chrono::nanoseconds(2000000000),
                                                   std::move(failureProbe), slot,
                                                   ghost_cursor_request_session());
  if (w == nullptr) {
    InputWorkerSlotRelease();
    return verified ? ResolvedInputOutcomePromise(env, false, "worker_error")
                    : ResolvedBoolPromise(env, false);
  }
  w->Queue();
  return w->Promise();
}
// [批次25 kbdwrap25] [S] 官方 QueueHoldKeyToPid 0x4bed4-0x4bf0c 的会话取消集查（锁内 find）
static bool HoldSessionCancelled(const std::string &session) {
  std::lock_guard<std::mutex> lock(g_inputHoldMutex);
  return !session.empty() && g_cancelledHoldSessions.find(session) != g_cancelledHoldSessions.end();
}
// [批次25 kbdwrap25] [S] 官方包装点只判 ParseKeyChord(string) 的 token vector 是否为空
//（Press 0x482bc / Hold 0x4bc84 调用点各取 begin/end 比对）；本仓 1 参 token 形与 6 参组合形
// 重载，取地址消歧。
static std::vector<std::string> KeyChordTokens(const std::string &text) {
  static std::vector<std::string> (&parse)(const std::string &) = ParseKeyChord;
  return parse(text);
}
static Napi::Value QueueHoldKeyToPid(Napi::Env env, int32_t pid, std::string key,
                                     double durationSeconds, std::string session,
                                     bool verifiedResolve, std::string bundle,
                                     uint32_t windowId) {
  // [批次25 kbdwrap25] [S] 官方 QueueHoldKeyToPid@0x4bc28 门序（plain 与 Verified 同一包装）：
  //   ParseKeyChord 失败（0x4bc84）或 duration∉[0,30]（0x4bcc4-0x4bd44）→ invalid_key_chord / false
  //   pid<1（0x4bd94）或 verified 且 bundle 空（0x4bda0）           → invalid_target / false
  //   AX 信任门（0x4be28-0x4be8c）                                 → rejected / false
  //   0xbc0 锁内：关队列字节 0xe72==1（0x4bea0）→ cancelled / false；
  //              会话在取消集（0x4bed4-0x4bf0c hash find）→ cancelled / false
  //   在途 worker 槽 >7（0x4bf50）                                 → input_busy / false
  //   ghost begin(kind=1)（0x4bfd0）→ nothrow new InputWorker（失败 0x4c09c：槽回滚 +
  //   false / verified "worker_error"）
  // 闭包 $_0（0x4ca50，取闸之后）：AX 复查（0x4cad8）→ verified LivePidMatchesExpectedBundle
  //（0x4cb04）→ 重解析和弦（0x4cb20）→ 锁内取消集复查（0x4cb38-0x4cba0）→ down→等待→up。
  // 包装层不登记 hold 条目、没有「已有 hold → 拒绝」的门：官方没有 hold 注册表，取消靠
  // 关队列字节 + 会话取消集，重叠 hold 在 worker 的 try_lock 上被拒。旧稿在包装点登记
  // 条目并带两道「注册表非空 → 拒绝」门——被 try_lock 拒掉的 hold 条目永远留在注册表里，
  // 之后所有 holdKeyToPid 恒 false（[E] probe-holdstale：打字在途时调一次 hold 后，官方
  // 下一次 hold true、我方 false）。本仓保留注册表（cancelInputHoldsForSession 的条目面），
  // 但登记移进闭包（取闸之后），投递失败即摘除。
  const auto reject = [&](const char *err) -> Napi::Value {
    return verifiedResolve ? ResolvedInputOutcomePromise(env, false, err)
                           : ResolvedBoolPromise(env, false);
  };
  // 包装层只看 token 列表是否为空 + duration 域；逐 token 解析在闭包里（不可解析的键名
  // 官方报 rejected 而非 invalid_key_chord，[E] probe-holdv "notakeyz" 五行）。
  if (KeyChordTokens(key).empty() || !(durationSeconds >= 0 && durationSeconds <= 30.0))
    return reject("invalid_key_chord");
  if (pid < 1 || (verifiedResolve && bundle.empty())) return reject("invalid_target");
  if (!AxTrustedNoPrompt()) return reject("rejected");
  if (KeyboardVerifiedGateState() == 1 || HoldSessionCancelled(session)) return reject("cancelled");
  // [buhuo-batch15] $_0 捕获集对齐官方 0x4c010-0x4c068 值捕七族
  //（pid/key/duration/session/verified/bundle/windowId）——三 string 值捕使 function<bool()>
  // 转换构造 C1@0x4c490 体积越过内联阈（官方 168B 独立发射——本仓实测三档捕获集均未触发
  // 独立发射，C1 形态登记内联阈门，见台账）。和弦在闭包内解析（官方同位 0x4cb20）。
  const std::string holdKey = key;
  const std::string holdSession = session;
  const std::string holdBundle = bundle;
  auto perform = [pid, key, durationSeconds, holdSession, verifiedResolve, holdBundle,
                  windowId]() -> bool {
    if (!AxTrustedNoPrompt()) return false;  // [S] 0x4cad8 worker 内复查
    if (verifiedResolve && !LivePidMatchesExpectedBundle(pid, holdBundle)) return false;  // [S] 0x4cb04
    // [S] 0x4cb20：闭包内重解析（官方 token vector + ModifierFlag/KeycodeForKey 逐 token）
    uint16_t keycode = 0;
    uint32_t mods = 0;
    bool needShift = false;
    std::vector<std::pair<std::string, uint32_t>> modTokens;
    std::string finalKey;
    if (!ParseKeyChord(key, keycode, mods, needShift, &modTokens, &finalKey)) return false;
    const std::vector<std::pair<std::string, uint32_t>> &holdTokens = modTokens;
    const std::string &holdFinalKey = finalKey;
    // [S] 批次24 输入时序（G2）：官方 hold λ（0x4cad0-0x4cfe0）down 前取消门
    //（0xe72 字节 + 会话集）——cs 后同会话新 hold 拒发事件，归 "cancelled"。
    if (InputHoldCancelledForSession(holdSession)) return false;
    InputHoldEntry h{};
    h.pid = pid;
    h.keycode = keycode;
    h.mods = mods;
    h.needShift = needShift;
    h.windowId = windowId;
    h.session = holdSession;
    h.modTokens = holdTokens;
    h.finalKey = holdFinalKey;
    // [批次25 holdpidtail25] 截止时刻挪到 down 投递之后计算（见下方取得注册表锁处；官方 WaitForInputHold 在
    // down 之后取 now，0x4d3a4）。旧稿在这里（down 之前）就算好，首次调用时冷的 down 路径会把按住时长吃短。
    h.cancelled = false;
    {
      std::lock_guard<std::mutex> lock(g_inputHoldMutex);
      if (g_inputQueueClosed) return false;
      h.id = g_nextInputHoldId++;
      g_inputHolds.push_back(h);
    }
    const uint64_t holdId = h.id;
    if (!PostKeyChordToPidDown(pid, holdTokens, holdFinalKey, windowId)) {
      std::lock_guard<std::mutex> lock(g_inputHoldMutex);
      RemoveInputHoldLocked(holdId);  // 投递失败即摘除，不留条目
      return false;
    }
    std::unique_lock<std::mutex> lock(g_inputHoldMutex);
    InputHoldEntry *e = FindInputHoldLocked(holdId);
    if (e == nullptr) return false;
    // [批次25 holdpidtail25] [S] 0x4d3a4：down 投递之后才取 now + d。每进程只调一次 holdKeyToPid(a,0.04s) 的目标
    // 实测按住时长 官方 40–47ms、我方修前 31–38ms（截止时刻早算，被冷 down 路径吃掉几毫秒）。
    e->deadline = std::chrono::steady_clock::now() +
                  std::chrono::duration_cast<std::chrono::steady_clock::duration>(
                      std::chrono::duration<double>(durationSeconds));
    const InputHoldEntry copy = *e;
    // wait_until(带谓词)返回 true=谓词满足（被取消），false=到时。勿再取反。
    const bool cancelled = g_inputHoldCv.wait_until(lock, copy.deadline, [&] {
      InputHoldEntry *x = FindInputHoldLocked(holdId);
      return x == nullptr || x->cancelled;
    });
    RemoveInputHoldLocked(holdId);
    lock.unlock();
    // [S] keyboard-e2e D4：释放=和弦 up 半段（终键 up 全量 acc+倒序修饰 up）——
    // 官方 hold lambda $_1/结束路径（0x51174/0x511de 同构 ToPid 面）；取消路径同样释放防滞留。
    PostKeyChordToPidUp(copy.pid, copy.modTokens, copy.finalKey, copy.windowId);
    // [批次25 holdpidtail25] [S] 0x4cfdc-0x4cfec：释放之后固定 sleep 0x1312d00ns = 20ms 再返回（等待成功与被取消
    // 两条路径在 0x4cfdc 汇合，都睡）。旧稿没有这一段：holdKeyToPid 的 promise 在抬键后立即落定，比官方早约
    // 20ms——连发 15 次 holdKeyToPid(a,0.04s) 的稳态调用总时长 官方 66–70ms、我方修前 41–46ms（目标实测的
    // 按住时长两侧同分布）。
    std::this_thread::sleep_for(std::chrono::nanoseconds(20000000));
    return !cancelled;
  };
  // [buhuo-batch15] $_1（官方 0x4d894，C1@0x4c538 独立发射）= InputHoldCancelledForSession@0x4c3f4：
  // 闭包失败时会话/关队列已取消 → "cancelled"，否则 "rejected"（bundle 不符）。
  auto failureProbe = [holdSession]() -> bool { return InputHoldCancelledForSession(holdSession); };
  // [jihuo24-batch24] [S] 包装 ghost 三连 0x4bfd0-0x4bfe8（enabled → begin(kind=1)；ctor w6=1）
  // ——end_action 由 InputWorker::OnOK（slot=1）在 hold 完成时刻收口（官方同位点）。
  GhostInputActionBegin(1);
  return QueueKeyboardInputWorker(env, perform, verifiedResolve, 1, failureProbe);
}
// [S][jiaodian-batch15] 类型名归一：官方 nm 侧会话类型=(anonymous namespace)::
// [S] keyboard-e2e D5：官方 TypeTextToPidVerified@0x17898 调同一
// QueueTypeTextToPid(env,pid,u16text,bundle,verified,windowId)——Verified 与非
// Verified 共用混合注入队列；旧自建 Verified 纯 PostUnicodeTextToPid 对=分歧
//（键码单元保真：数字/位图字符走真实键码 down/up）。
// [wenben24-batch24 G9] u16 直通核（官方 λ@0x46930 形：入参即 UTF-16 单元序，
// pending 批→PostUnicodeTextToPid(int,const u16string&,uint)@0x474e4 直传，无
// utf8 绕行）。旧 TypeTextToPidMixed 的 u16→utf8 手编码器逐 code unit 独立编码
// （CESU-8），代理对产非法 UTF-8 → NSString nil → 零单元零上屏（b-v2
// B/typeTextToPid/emoji_ 我方 keylog=READY、text=""；Verified/Global 走
// Utf16Value 合法 UTF-8 不受累=exact 互证）——本批退役，utf8 桥形见下。
static bool TypeTextToPidMixedUnits(int32_t pid, const std::u16string &units,
                                    uint32_t windowId) {
  const uint64_t kKeycodeBitmap = 0x2000ac2000002400ULL;  // [S] 0x4696c-0x46974 逐字
  std::vector<uint16_t> pending;
  bool ok = true;
  for (size_t i = 0; i < units.size() && ok; i++) {
    uint16_t ch = units[i];
    bool digit = ch >= 0x30 && ch <= 0x39;  // [S] 0x46948
    bool bitmap = ch <= 0x3d && ((kKeycodeBitmap >> ch) & 1ULL) != 0;  // [S] 0x46960/0x46978
    uint16_t kc = 0;
    bool shift = false;
    if ((!digit && !bitmap) ||
        !KeycodeForChar(ch, kc, shift, *KeyboardLayoutKeymap())) {  // [S] 0x46994 miss→批（[d3-structs-batch22] shared_ptr 快照解引用）
      pending.push_back(ch);
      continue;
    }
    if (!pending.empty()) {  // [S] 0x469b0 批非空先行 flush
      // [jiaodian-batch15] u16 直传单调用（官方函数内部成对 down/up——旧双调用
      // keyDown 对退役，UTF8 往返无损面等价）
      ok = PostUnicodeTextToPid(pid, std::u16string(pending.begin(), pending.end()),
                                windowId);
      pending.clear();
      if (!ok) break;
    }
    // [批次25 typepace25b] [S] 0x469d8-0x46c00 官方逐事件形（w22=shift 位、w24=键码、w23=逐事件结果；
    // 投递两路：windowId≠0 → ZCodePostKeyboardEventToWindow 直返其果，否则 CGEventPostToPid 记成功）：
    //   shift 字符：Shift(56) down（SetFlags 0x20000，0x469e8-0x46a24）→ 字符 down（shift 时才 SetFlags
    //     0x20000：0x46abc；非 shift 字符不 Set，0x46a5c 直投）→ 字符 up（同，0x46b10）→ Shift up（SetFlags 0，
    //     0x46b98）→ 6ms（0x5b8d80，0x46be8）→ 8ms（0x7a1200，0x46bfc）。
    //   非 shift 字符：字符 down/up → 8ms。
    // 建事件失败 w23=0 但继续走完后面的 sleep；两段 sleep 无条件。旧稿把 shift 并进字符事件 flags、不发 Shift
    // 键事件、只睡 8ms（typepace25 只对到 0x46bec 一处）。typepace25 记的 typeTextToPid("=-+") 相邻字符 down
    // 间隔 15/5ms = shift 字符 6+8ms 与非 shift 字符 8ms，对得上。
    {
      bool sent = true;
      const auto deliver = [&](CGEventRef e) -> bool {
        if (windowId != 0) return ZCodePostKeyboardEventToWindow(e, pid, windowId);
        CGEventPostToPid((pid_t)pid, e);
        return true;
      };
      const auto tap = [&](uint16_t keyCode, bool down, bool setFlags, CGEventFlags flags) -> void {
        CGEventRef e = CGEventCreateKeyboardEvent(nullptr, keyCode, down);
        if (e == nullptr) {
          sent = false;
          return;
        }
        if (setFlags) CGEventSetFlags(e, flags);
        if (!deliver(e)) sent = false;
        CFRelease(e);
      };
      if (shift) tap(56, true, true, (CGEventFlags)0x20000);
      tap(kc, true, shift, (CGEventFlags)0x20000);
      tap(kc, false, shift, (CGEventFlags)0x20000);
      if (shift) {
        tap(56, false, true, (CGEventFlags)0);
        std::this_thread::sleep_for(std::chrono::nanoseconds(0x5b8d80));  // [S] 0x46be8 = 6ms
      }
      std::this_thread::sleep_for(std::chrono::nanoseconds(0x7a1200));  // [S] 0x46bfc = 8ms（含最后一个字符）
      ok = ok && sent;
    }
  }
  if (ok && !pending.empty()) {
    // [jiaodian-batch15] 尾批同上：u16 直传单调用
    ok = PostUnicodeTextToPid(pid, std::u16string(pending.begin(), pending.end()),
                              windowId);
  }
  return ok;
}
// [wenben24-batch24 G9] utf8 桥形（Verified 消费面 TypeTextToPidMixed 原行为
// 保留）：Verified 入口 Utf8Value() 产合法 UTF-8（代理对已合并），NSString 解码
// UTF-16 单元后委托 u16 核（b-v2 B/typeTextToPidVerified/emoji_ exact 维持）。
static Napi::Value QueueTypeTextToPid(Napi::Env env, int32_t pid,
                                      std::u16string text, std::string bundle,
                                      bool verified, uint32_t windowId);
Napi::Value TypeTextToPid(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1)) {
    Napi::TypeError::New(env, "typeTextToPid(pid, text) expects a pid and text")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  // [E] 键盘 ToPid 族门（2026-11-20 对照）：cancelPendingInputHolds 关队列→promise false
  // （"cancelled" 字面量归 Verified 面）；挂起 hold 期间亦 false（鼠标定向系不受影响）。
  // [S] 批次14 输入拆分：官方 QueueTypeTextToPid(Napi::Env, int, u16string,
  // string, bool, uint32_t)@0x44840（3,316B）值参形——官方 wrapper 以 Utf16Value
  // 取 u16 串（[S] 0x44880 x2=u16string），$_0 闭包（0x46930 逐 code unit 序，
  // 1,200B）经 InputWorker；本仓闭包同步直调承载（行为面=[E] 批次6 [E] 矩阵）。
  return QueueTypeTextToPid(info.Env(), info[0].As<Napi::Number>().Int32Value(),
                            info[1].As<Napi::String>().Utf16Value(), std::string(),
                            false, ParseOptionalKeyboardWindowId(info, 2));
}
static Napi::Value __attribute__((used)) QueueTypeTextToPid(
    Napi::Env env, int32_t pid, std::u16string text, std::string bundle,
    bool verified, uint32_t windowId) {  // used：单调用站点内联防御
  // [批次25 kbdwrap25] [S] 官方 QueueTypeTextToPid@0x44840 门序（plain 与 Verified 走同一包装，仅落定面不同）：
  //   u16 长度 >1024（0x44884）                    → text_too_long / false
  //   pid<1（0x448b4）或 bundle 空（0x448c4）      → invalid_target / false
  //   AX 信任门（0x44964-0x449d0）                → rejected / false
  //   关队列取消字节（0x449d4-0x44a00 ldaprb×3）   → cancelled / false
  //   键位表缓存键比对 + 逐 UTF-16 单元键码预解析（0x44a04-0x44f9c）
  //   在途 worker 槽 >7（0x44fa4，QueueKeyboardInputWorker 内）→ input_busy / false
  //   ghost begin(kind=1)（0x4501c）→ nothrow new InputWorker
  // 闭包 $_0（0x4680c，取闸之后执行）：AX 复查（0x46888）→ verified 时
  // LivePidMatchesExpectedBundle（0x468bc）→ 逐 UTF-16 单元投递（0x46930 起，
  // TypeTextToPidMixedUnits 承载）。bundle 比对在取闸之后——「别的输入在途 + bundle 不符」
  // 官方落 input_busy 而非 rejected（[E] probe-holdv）。旧稿把 Verified 的门复制在 NAPI
  // 函数里且顺序不同，见本批 docstring。
  // 长度上限按 UTF-16 code units（[E] a×1024→true / a×1025→false / 😀×512→true /
  // 😀×513（1026u16）→false；[S] 0x44884 cmp #0x401 比较的是 u16string size）。
  const auto reject = [&](const char *err) -> Napi::Value {
    return verified ? ResolvedInputOutcomePromise(env, false, err) : ResolvedBoolPromise(env, false);
  };
  if (text.size() > 1024) return reject("text_too_long");
  // bundle 空检查只对 Verified（官方 0x448bc cbz w20：plain 直接进 AX 门；plain 的 bundle 恒空串）
  if (pid < 1 || (verified && bundle.empty())) return reject("invalid_target");
  if (!AxTrustedNoPrompt()) return reject("rejected");
  if (KeyboardVerifiedGateState() == 1) return reject("cancelled");
  std::function<bool()> perform = [pid, text, bundle, verified, windowId]() -> bool {
    if (!AxTrustedNoPrompt()) return false;  // [S] 0x46888 worker 内复查
    if (verified && !LivePidMatchesExpectedBundle(pid, bundle)) return false;  // [S] 0x468bc
    return TypeTextToPidMixedUnits(pid, text, windowId);
  };
  // [jihuo24-batch24] [S] 包装 ghost 三连 0x4501c-0x45034（enabled → begin(kind=1)；ctor w6=1）
  // + OnOK 0x47c04 end_action（注入完成时刻收口）。
  GhostInputActionBegin(1);
  return QueueKeyboardInputWorker(env, perform, verified, 1,
                                  []() -> bool { return KeyboardVerifiedGateState() == 1; });
}
// [S] 批次14 输入拆分：官方 QueuePressKeyToPid(Napi::Env, int, string, string,
// bool, uint32_t)@0x48264——$_0 闭包（官方 0x49410=前向修饰 down 累进→终键
// down→20ms pacing→终键 up（0x498b4 PostKeyEventToPid 键名形）→倒序修饰 up，
// 2,000B）经 InputWorker 异步执行；本仓以闭包同步直调承载（行为面=[E] 批次3-7
// 锁定：NP 死 pid 全 true/非法 chord promise false/受控窗序列——resolve 值与
// await 语义逐值同，投递序列同构 PostKeyChordOfficial）。
static Napi::Value __attribute__((used)) QueuePressKeyToPid(
    Napi::Env env, int32_t pid, std::string chord, std::string bundle, bool verified,
    uint32_t windowId) {  // used：单调用站点内联防御
  // [批次25 kbdwrap25] [S] 官方 QueuePressKeyToPid@0x48264 门序（plain 与 Verified 同一包装）：
  //   ParseKeyChord 失败（0x482b4）           → invalid_key_chord / false
  //   pid<1（0x48300）或 bundle 空（0x48310） → invalid_target / false
  //   AX 信任门（0x483d8-0x4843c）            → rejected / false
  //   在途 worker 槽 >7（0x48440）            → input_busy / false
  //   ghost begin(kind=2)（0x484c0）→ nothrow new InputWorker
  //（包装层无关队列检查：关队列的 "cancelled" 由 InputWorker::Execute 取闸后复查给出。）
  // 闭包 $_0（0x49410，取闸之后）：AX 复查（0x49488）→ verified LivePidMatchesExpectedBundle
  //（0x494bc）→ 重解析和弦（0x494d4）→ 逐修饰键序列投递（前向修饰 down 累进→终键 down→
  // 20ms pacing→终键 up→倒序修饰 up，PostKeyChordOfficial 承载）。
  const auto reject = [&](const char *err) -> Napi::Value {
    return verified ? ResolvedInputOutcomePromise(env, false, err) : ResolvedBoolPromise(env, false);
  };
  // 包装层只看 token 列表是否为空（官方 ParseKeyChord(string)@0x48884 返回 token vector，
  // 调用点 0x482bc 取 begin/end 比对）；逐 token 解析在闭包里——不可解析的键名（如
  // "notakeyz"）官方报 rejected 而非 invalid_key_chord（[E] probe-holdv）。
  if (KeyChordTokens(chord).empty()) return reject("invalid_key_chord");  // plain → promise false（非 throw）
  // bundle 空检查只对 Verified（官方 0x48308 cbz w20：plain 直接进 AX 门）
  if (pid < 1 || (verified && bundle.empty())) return reject("invalid_target");
  if (!AxTrustedNoPrompt()) return reject("rejected");
  std::function<bool()> perform = [pid, chord, bundle, verified, windowId]() -> bool {
    if (!AxTrustedNoPrompt()) return false;  // [S] 0x49488 worker 内复查
    if (verified && !LivePidMatchesExpectedBundle(pid, bundle)) return false;  // [S] 0x494bc
    uint16_t keycode = 0;
    uint32_t mods = 0;
    bool needShift = false;
    std::vector<std::pair<std::string, uint32_t>> modTokens;  // [S] micro-stray S5
    std::string finalKey;
    if (!ParseKeyChord(chord, keycode, mods, needShift, &modTokens, &finalKey)) return false;
    // [S] micro-stray S5：官方逐修饰键序列（0x49410 lambda）——单事件 flags 位承载。
    return PostKeyChordOfficial(pid, modTokens, finalKey, windowId);
  };
  // [jihuo24-batch24] [S] 包装 ghost 三连 0x484c0-0x484d4（enabled → begin(kind=2)；ctor w6=2）
  // + OnOK end_action（注入完成时刻收口）。官方包装层无 failureProbe（nm 仅 $_0）：闭包失败 → rejected。
  GhostInputActionBegin(2);
  return QueueKeyboardInputWorker(env, perform, verified, 2);
}
Napi::Value PressKeyToPid(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1)) {
    Napi::TypeError::New(env, "pressKeyToPid(pid, text) expects a pid and key text")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  // [S] 批次14 输入拆分：官方 QueuePressKeyToPid(Napi::Env, int, string, string,
  // bool, uint32_t)@0x48264（1,568B）值参形——$_0 闭包（0x49410 逐修饰键序列，
  // 2,000B）std::function 承载；本仓同步面 [E] 锁定（批次3-7 NP/受控窗矩阵），
  // 闭包直调等价承载（bundle/verified 位本调用面未启用——官方 wrapper 传递面）。
  return QueuePressKeyToPid(info.Env(), info[0].As<Napi::Number>().Int32Value(),
                            info[1].As<Napi::String>().Utf8Value(), std::string(),
                            false, ParseOptionalKeyboardWindowId(info, 2));
}
// [T] AxOutcomeFromError@0x42c30（Env, char const*）：ok=false（vf_numberIb
// 0x42c94）+ error=参串——PromiseRejected 拒绝面对象构造官方形。
__attribute__((noinline)) static Napi::Object AxOutcomeFromError(Napi::Env env,
                                                                 const char *error) {
  Napi::Object o = Napi::Object::New(env);
  o.Set("ok", Napi::Boolean::New(env, false));
  o.Set("error", Napi::String::New(env, error));
  return o;
}
static Napi::Value ResolvedInputOutcomePromise(Napi::Env env, bool ok, const char *error) {
  // [S] 批次14：官方 ResolvedInputOutcomePromise(Env, bool, char const*) 形的
  // 本仓承载（{ok:false,error:...} resolve 面 [E] 锁定）；info 形改薄壳。
  // [b21-f3-B2] 签名改形挂 bool 形参（官方 0x458c0 ABI w2 位）；本仓错误
  // resolve 承载面恒 false，AxOutcomeFromError 值面零改动。
  (void)ok;
  auto d = Napi::Promise::Deferred::New(env);
  d.Resolve(AxOutcomeFromError(env, error));
  return d.Promise();
}
// [E] 2026-11-21 受控 E2E（ax-actions 批①）：Verified 三族成功面=对象
// {ok:true,error:null}（真 bundle 真投递实测；批次3 NP 探针只覆盖拒绝面）。
// 投递构造失败（不可观测路径）error 取池字面量 "error" [I]。
static Napi::Value PromiseVerified(const Napi::CallbackInfo &info, bool ok,
                                   const char *err = nullptr) {
  Napi::Env env = info.Env();
  auto d = Napi::Promise::Deferred::New(env);
  Napi::Object o = Napi::Object::New(env);
  o.Set("ok", Napi::Boolean::New(env, ok));
  o.Set("error", err != nullptr ? (Napi::Value)Napi::String::New(env, err)
                                : (Napi::Value)env.Null());
  d.Resolve(o);
  return d.Promise();
}
Napi::Value TypeTextToPidVerified(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgString(info, 2)) {
    Napi::TypeError::New(env,
        "typeTextToPidVerified(pid, expectedBundleId, text) expects a pid, bundle id, and text")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  // [批次25 kbdwrap25] [S] 官方 TypeTextToPidVerified@0x173a0 = 四参类型校验 + int32 pid（0x176d8）
  // + bundle Utf8Value（0x177ac）+ text Utf16Value（0x17834）+ 可选第 4 参窗口号
  //（0x17848 ParseOptionalKeyboardWindowId(info,3)，在场且非法 → invalid_target 0x178c4）
  // 后直调 QueueTypeTextToPid(verified=true)（0x17898）——全部门在包装里。
  // [E] 成功面 {ok:true,error:null}（ax-actions 批①：对象非 bool）。
  uint32_t windowId = 0;
  if (!ParseOptionalKeyboardWindowId(info, 3, windowId))
    return ResolvedInputOutcomePromise(env, false, "invalid_target");
  return QueueTypeTextToPid(info.Env(), info[0].As<Napi::Number>().Int32Value(),
                            info[2].As<Napi::String>().Utf16Value(),
                            info[1].As<Napi::String>().Utf8Value(), true, windowId);
}
Napi::Value PressKeyToPidVerified(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgString(info, 2)) {
    Napi::TypeError::New(env,
        "pressKeyToPidVerified(pid, expectedBundleId, text) expects a pid, bundle id, and key text")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  // [批次25 kbdwrap25] [S] 官方 PressKeyToPidVerified = 四参类型校验 + 可选第 4 参窗口号（在场且非法 →
  // invalid_target）后直调 QueuePressKeyToPid(verified=true)——invalid_key_chord / invalid_target /
  // rejected / input_busy 的先后在包装里。
  // [E] 成功面 {ok:true,error:null}（批①：对象非 bool）。
  uint32_t windowId = 0;
  if (!ParseOptionalKeyboardWindowId(info, 3, windowId))
    return ResolvedInputOutcomePromise(env, false, "invalid_target");
  return QueuePressKeyToPid(info.Env(), info[0].As<Napi::Number>().Int32Value(),
                            info[2].As<Napi::String>().Utf8Value(),
                            info[1].As<Napi::String>().Utf8Value(), true, windowId);
}
static bool HoldKeyChordGlobal(const std::string &key, double durationMs,
                               const std::string &session);
template <typename InputSequence>
static bool TryRunSynchronousInputSequence(InputSequence &&sequence);
Napi::Value HoldKeyGlobal(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (g_focusStealPrevented) return Napi::Boolean::New(env, false);  // [S] 0x24f70 前置门控
  if (!IsArgString(info, 0) || !IsArgNumber(info, 1)) {
    Napi::TypeError::New(env,
        "holdKeyGlobal(text, durationMs) expects a key text and a duration in milliseconds")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  double durationMs = info[1].As<Napi::Number>().DoubleValue();
  // [E] 官方 ("a",-1) → false：负时长在注入前拒绝；NaN 同归 false（NaN>=0 不成立）[I]。
  if (!(durationMs >= 0)) return Napi::Boolean::New(env, false);
  std::string key = info[0].As<Napi::String>().Utf8Value();
  // [S] 批次24 输入时序（G2）：官方 wrapper 读可选第 3 参会话键（0x2502c
  // argc≥2 门+string 校验）传入 λ→HoldKeyChordGlobal 第 3 参（取消谓词消费面
  // 0x50e00/0x51004/0x5111c find）；旧空串丢弃面退役。
  std::string session = IsArgString(info, 2) ? info[2].As<Napi::String>().Utf8Value()
                                             : std::string();
  // [S] keyboard-e2e D1/D4：官方 HoldKeyGlobal@0x252f4 ParseKeyChord →
  // FreshAXIsTrusted@0x25354 → TryRunSynchronousInputSequence<lambda>@0x2536c（在途
  // 互斥+队列门内同步执行）。lambda=逐 token 键码事件流（0x4cad0-0x4cfe0 同构：
  // ModifierFlag/KeycodeForKey→Create→SetFlags→Post，20ms pacing 0x4cfdc-0x4cfe0）：
  // 前向修饰 down（acc 累进）→终键 down→保持 durationMs→终键 up（全量 acc）→
  // 倒序修饰 up（acc 递减）。
  // [S] 批次14 输入拆分：官方拆分形落地——wrapper 留门序+解析先行，序列体入
  // HoldKeyChordGlobal(string const&, double, string const&)@0x50d60（1,596B），
  // $_0 闭包经 TryRunSynchronousInputSequence<$_0>（0x50c5c，260B）执行（官方
  // 0x2536c 调用站同构）。行为面=[E] keyboard-e2e D1/D4 锁定逐值不变。
  uint16_t keycode = 0;
  uint32_t mods = 0;
  bool needShift = false;
  std::vector<std::pair<std::string, uint32_t>> modTokens;
  std::string finalKey;
  if (!ParseKeyChord(key, keycode, mods, needShift, &modTokens, &finalKey))
    return Napi::Boolean::New(env, false);
  if (!AxTrustedNoPrompt()) return Napi::Boolean::New(env, false);
  // [S] 官方调用形=右值闭包直传（模板参推导 λ 本体）。
  const bool ok = TryRunSynchronousInputSequence(
      [key, durationMs, session]() -> bool {
        // 官方 $_0 形：闭包薄壳调 HoldKeyChordGlobal（批次24 起会话键透传）。
        return HoldKeyChordGlobal(key, durationMs, session);
      });
  return Napi::Boolean::New(env, ok);
}
// [S] 批次24 输入时序（G10b/G2）：官方 HoldKeyChordGlobal@0x50d60 全序列重排
// 对齐（逐块反汇编 0x50d60-0x513a0）：
//  ① 入口取消门（0x50db4-0x50e14：锁→0xe72 字节→会话集 find）；
//  ② 前向修饰 down：每个 down 前同门复查（0x50fd0-0x5101c），PostKeyEventGlobal
//     acc 累进（0x51048），down 成功才入 pressed 向量（0x51050 push 族）——
//     无逐键 pacing；
//  ③ 终键 down（0x51164-0x51178，前置同门复查 0x510dc-0x51130），后入 pressed
//    （0x5117c-0x51184）；
//  ④ 时长等待=WaitForInputHold(d, session)（0x51190 bl——字节+会话集可取消
//     谓词；dur=0 立即过：[E] B/holdKeyGlobal/a/0 官方 keyUp dt=0、/a/40 dt=40、
//     /return/200 dt=202——down 与 up 间无任何固定 pacing）；
//  ⑤ 释放=pressed 反向游标 up（0x511a8-0x511ec，csinv 0x511c8——修饰摘位/
//     终键保 acc），无逐键 pacing；
//  ⑥ 全序列尾单点 20ms（0x511f0-0x51200 sleep 0x1312d00ns）；
//  ⑦ 返回=down 族 AND wait AND up 族（0x511e0 and 链）。
// 旧差异（G10b 根因）：终键 down 后 20ms pacing（dt=21/64/228 三用例实证）+
// 修饰 down/up 逐键 pacing+失败释放全量 modTokens（官方仅 pressed 面）——本批
// 收口。会话参（G2）：官方第 3 参消费于①②③门与④等待；旧「同步 hold 直
// sleep 不消费」注释勘误（[E] 批次10 A1 F1 系 [0,30] 闭区间+官方等待可取消面）。
static bool __attribute__((used)) HoldKeyChordGlobal(const std::string &key,
                                                     double durationMs,
                                                     const std::string &session) {
  uint16_t keycode = 0;
  uint32_t mods = 0;
  bool needShift = false;
  std::vector<std::pair<std::string, uint32_t>> modTokens;
  std::string finalKey;
  if (!ParseKeyChord(key, keycode, mods, needShift, &modTokens, &finalKey)) return false;
  if (InputHoldCancelledForSession(session)) return false;  // [S] ① 0x50db4 入口门
  bool ok = true;
  uint64_t acc = 0;
  std::vector<std::pair<std::string, uint32_t>> pressed;  // [S] ② 官方 pressed 向量
  for (const auto &mt : modTokens) {
    if (InputHoldCancelledForSession(session)) { ok = false; break; }  // [S] ② 0x50fd0 复查
    acc |= mt.second;
    if (!PostKeyEventGlobal(mt.first, true, (CGEventFlags)acc)) { ok = false; break; }
    pressed.push_back(mt);
  }
  if (ok && !finalKey.empty()) {
    if (InputHoldCancelledForSession(session)) ok = false;  // [S] ③ 0x510dc 终键前复查
    else if (PostKeyEventGlobal(finalKey, true, (CGEventFlags)acc))
      pressed.push_back({finalKey, 0});
    else ok = false;
  }
  if (ok) {
    // [S] ④ 官方 0x51190 WaitForInputHold(d, session)（参单位秒，本调用面 ms
    // /1000.0 等价）——可取消等待，出口未取消→true。
    ok = WaitForInputHold(durationMs / 1000.0, session);
    for (auto it = pressed.rbegin(); it != pressed.rend(); ++it) {  // [S] ⑤ 反向释放
      if (it->second != 0) acc &= ~(uint64_t)it->second;  // [S] csinv：修饰摘位，终键（位 0）保 acc
      if (!PostKeyEventGlobal(it->first, false, (CGEventFlags)acc)) ok = false;
    }
  } else {
    // down 半途失败：仅释放已按下面（官方 pressed 反向，0x4995c 段语义）。
    for (auto it = pressed.rbegin(); it != pressed.rend(); ++it) {
      if (it->second != 0) acc &= ~(uint64_t)it->second;
      PostKeyEventGlobal(it->first, false, (CGEventFlags)acc);
    }
  }
  std::this_thread::sleep_for(std::chrono::nanoseconds(20000000));  // [S] ⑥ 尾部单点 20ms（0x511f0）
  return ok;  // [S] ⑦ AND 链（0x511e0）
}
// [S] 批次14 输入拆分：官方 TryRunSynchronousInputSequence<λ>(λ&&)@0x50c5c
//（HoldKeyGlobal $_0 实例，260B）/0x4e460（Drag $_0 实例，316B）——
// g_inputPostMutex.try_lock 失败→false（0x4e494 cbz→0x4e4c4 w19=0）；锁
// g_inputHoldMutex 读取消字节（0x4e4a4-0x4e4b8，字节 0xe72=官方关队列/全量取消
// 共用面——批次24 起本仓 g_inputQueueClosed 单承载=官方字节 1:1；会话取消面
// 由闭包内 HoldKeyChordGlobal 入口门承载）→已取消→解锁返 false；否则运行
// 闭包→解锁→返闭包果（0x4e548 bl 序）。
template <typename InputSequence>
static bool TryRunSynchronousInputSequence(InputSequence &&sequence) {
  if (!g_inputPostMutex.try_lock()) return false;  // [S] 0x4e494
  bool rejected = false;
  {
    std::lock_guard<std::mutex> lock(g_inputHoldMutex);
    rejected = g_inputQueueClosed;  // [S] 0xe72 字节面（批次24：单承载）
  }
  bool ok = false;
  if (!rejected) ok = std::forward<InputSequence>(sequence)();  // [S] 0x4e548
  g_inputPostMutex.unlock();
  return ok;
}
// [批次25 holdasync25] [S] 官方 HoldKeyGlobalAsync@0x25524-0x25c08（逐段）：解析（0x25998 ParseKeyChord）与
// 时长校验先于信任门 → FreshAXIsTrusted@0x259f8 → InputHoldCancelledForSession@0x25a04（任一失败 → promise
// false，0x25a8c/0x25b28）→ 在途 InputWorker 槽计数 >7 → promise false（0x25a10-0x25a44）→ 0x25ad4 nothrow
// new(0x108) 建 std::function 包装 → 捕获 key / session（0x25b38/0x25b68 两次 string 拷贝）→ 0x25bc0
// steady_clock::now()+0x77359400（2s）→ 0x25bf8 InputWorker(env, fn, false, deadline, fn, 0, session) → Queue。
// 闭包 operator()@0x516ec-0x51728 全文：d0=捕获的毫秒时长（[x0+0x20]）÷1000.0 → 尾调 HoldKeyChordGlobal
// (key, d 秒, session)。即同步与异步共用同一个 HoldKeyChordGlobal（入口取消门 → down → 0x51190
// WaitForInputHold（函数内取 now+d）→ up → 0x511f0 收尾 20ms），时长在 worker 按下之后才起算。
// 旧稿另写了一段异步序列（gongren-batch14 形），2026-11-25 解锁屏 b2-front 四轮实测三处偏离：
//   ① 截止点在包装函数入队前取 now+d → 实际按住时长被 worker 排队延迟吃掉（a/40 官方 44–45ms 我方
//      34–36ms；shift/120 125 vs 119；return/200 205 vs 195；a/400 409 vs 394；同步路径无此差）；
//   ② 每个修饰键 down/up 后各睡 20ms（官方无逐键 pacing）；
//   ③ 缺收尾 20ms。
// 另：旧稿包装点的「单槽」拒绝（g_globalHoldActive → 立即 false）官方没有——并发序列由 InputWorker::Execute
// 的共用闸 try_lock 拒（input_busy → 非 Verified 落定 false），可观测面相同。取消不再经自建全局槽标志：
// HoldKeyChordGlobal 内 WaitForInputHold 的谓词读关队列字节 / 会话取消集（CancelPendingInputHolds /
// CancelInputHoldsForSession 既有的写入与 notify）。
// failureProbe：官方 Execute $_1 位 cbz 跳过形——全局面非 Verified，错误分类不可观测，传空 function。
Napi::Value HoldKeyGlobalAsync(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  // [S] 0x25558 前置门控 → resolved-false promise（[E] gated holdKeyGlobalAsync([]) →
  // promise false，旧 TypeError）
  if (g_focusStealPrevented) return ResolvedBoolPromise(info.Env(), false);
  if (!IsArgString(info, 0) || !IsArgNumber(info, 1)) {
    Napi::TypeError::New(env,
        "holdKeyGlobalAsync(text, durationMs) expects a key text and a duration in milliseconds")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  std::string key = info[0].As<Napi::String>().Utf8Value();
  double durationMs = info[1].As<Napi::Number>().DoubleValue();
  std::string session = IsArgString(info, 2) ? info[2].As<Napi::String>().Utf8Value()
                                             : std::string();
  uint16_t keycode = 0;
  uint32_t mods = 0;
  bool needShift = false;
  std::vector<std::pair<std::string, uint32_t>> modTokens;
  std::string finalKey;
  // [S] 官方序：解析（0x25998）与时长校验先于信任门；任一失败 → promise false
  //（0x25a8c/0x25b28 两点 ResolvedBoolPromise(false)）。
  if (!(durationMs >= 0) ||
      !ParseKeyChord(key, keycode, mods, needShift, &modTokens, &finalKey))
    return ResolvedBoolPromise(info.Env(), false);
  if (!AxTrustedNoPrompt()) return ResolvedBoolPromise(info.Env(), false);
  // [S] 批次24 输入时序（G2）：官方 0x25a04 入口 InputHoldCancelledForSession
  // 早退（0x25a8c/0x25b28 两点 promise false）——队列已关/会话已取消 → false。
  if (InputHoldCancelledForSession(session))
    return ResolvedBoolPromise(info.Env(), false);
  // [批次25 kbdwrap25] [S] 包装点在途槽门（HoldKeyGlobalAsync 0x25a10-0x25a44，InputHoldCancelledForSession
  // 之后）：已有 ≥8 个在途 InputWorker → promise false；nothrow new 失败 → 槽回滚 + promise false
  //（0x25b00-0x25b28）。
  if (!InputWorkerSlotAcquire()) return ResolvedBoolPromise(env, false);
  // [批次25 holdasync25] [S] 0x516ec-0x51728：闭包只做一件事——尾调 HoldKeyChordGlobal。本函数面收毫秒
  //（官方闭包先 ÷1000 再调入参为秒的同名函数，等价）；时长在闭包内的 WaitForInputHold 起算。
  InputWorker *w = new (std::nothrow) InputWorker(
      env, [key, durationMs, session]() -> bool {
        return HoldKeyChordGlobal(key, durationMs, session);
      },
      false,
      std::chrono::steady_clock::now() + std::chrono::nanoseconds(2000000000),  // [S] 0x25bc0
      std::function<bool()>(), 0, session);
  if (w == nullptr) {
    InputWorkerSlotRelease();
    return ResolvedBoolPromise(env, false);
  }
  w->Queue();
  return w->Promise();
}
Napi::Value HoldKeyToPid(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgNumber(info, 2)) {
    Napi::TypeError::New(env,
        "holdKeyToPid(pid, text, duration) expects a pid, key text, and duration")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  // [E] duration 单位=秒（2→2.12s resolve true；0.2→0.32s）；<0/NaN/>30→立即
  // false；==0→入队后立即 down+up resolve true（批次10 A1 F1/P19：官方 [0,30] 闭
  // 区间+WaitForInputHold(0) 返 1；旧注释"≤0→false"系 2026-11-20 单源误记，勘误）；
  // 非法 chord→立即 false；单槽；cancelPendingInputHolds 关队列后→false。
  // [S] 批次14：官方值参形（Env,int,string,double,string,bool,string,u32）——
  // plain 面会话/bundle 恒空串（官方同款空参传递面）。
  return QueueHoldKeyToPid(info.Env(), info[0].As<Napi::Number>().Int32Value(),
                           info[1].As<Napi::String>().Utf8Value(),
                           info[2].As<Napi::Number>().DoubleValue(), std::string(),
                           false, std::string(), ParseOptionalKeyboardWindowId(info, 3));
}
Napi::Value HoldKeyToPidVerified(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgString(info, 2) ||
      !IsArgNumber(info, 3)) {
    Napi::TypeError::New(env,
        "holdKeyToPidVerified(pid, expectedBundleId, text, duration) expects a pid, bundle id, key text, and duration")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  // [批次25 kbdwrap25] [S] 官方 HoldKeyToPidVerified@0x181e0 = 四参类型校验 + int32 pid + bundle/key
  // Utf8Value + duration double（0x187a4）+ 可选第 5 参会话键（0x187f8 argc≥5 且 IsString →
  // Utf8Value，否则空串）+ 可选第 6 参窗口号（0x18854 ParseOptionalKeyboardWindowId(info,5)，
  // 在场且非法 → invalid_target）后直调 QueueHoldKeyToPid(verified=true)（0x188c0）——全部门在
  // 包装里。旧稿在 NAPI 函数里复制了一层门（关队列/在途门先于 pid<1、bundle 比对在取闸之前、
  // 非法和弦报 rejected）。
  // [E] 成功面 {ok:true,error:null}；duration==0 过门后经 worker down→WaitForInputHold(0)→up
  //（官方 [0,30] 闭区间；dur<0 或 >30 → invalid_key_chord）。
  // [S] 批次24（G2）：会话键透传（官方第 5 参面）——cs(会话) 可取消本 hold。
  std::string session = IsArgString(info, 4) ? info[4].As<Napi::String>().Utf8Value()
                                             : std::string();
  uint32_t windowId = 0;
  if (!ParseOptionalKeyboardWindowId(info, 5, windowId))
    return ResolvedInputOutcomePromise(env, false, "invalid_target");
  return QueueHoldKeyToPid(info.Env(), info[0].As<Napi::Number>().Int32Value(),
                           info[2].As<Napi::String>().Utf8Value(),
                           info[3].As<Napi::Number>().DoubleValue(), session,
                           /*verifiedResolve=*/true,
                           info[1].As<Napi::String>().Utf8Value(), windowId);
}
// [S] 批次14 输入拆分：官方 ResolveMouseButton(string const&, CGEventType&,
// CGEventType&, CGEventType&, CGMouseButton&)@0x4e1d4（352B；0x5c304 第二副本=
// 多 TU 同形发射）——left→down=1/up=2/drag=6/button=0（0x4e2b8 段）、right→
// down=3/up=4/drag=7/button=1（0x4e27c str 序）、middle→OtherMouseDown(25)/
// OtherMouseUp(26)/OtherMouseDragged(27)/button=2（len6 分支 0x4e2e4）；未知名
// 返 false 不写出参（0x4e304 mov x0,#0 无 store）。本仓三路映射（批次7 复刻）
// 自 Drag/DragToPid 内联形拆出。
static bool __attribute__((used)) ResolveMouseButton(const std::string &buttonStr,
                                                    CGEventType &downType,
                                                    CGEventType &upType,
                                                    CGEventType &dragType,
                                                    CGMouseButton &button) {
  if (buttonStr == "left") {
    downType = kCGEventLeftMouseDown;   // 1
    upType = kCGEventLeftMouseUp;       // 2
    dragType = kCGEventLeftMouseDragged;  // 6
    button = kCGMouseButtonLeft;        // 0
    return true;
  }
  if (buttonStr == "right") {
    downType = kCGEventRightMouseDown;    // 3
    upType = kCGEventRightMouseUp;        // 4
    dragType = kCGEventRightMouseDragged; // 7
    button = kCGMouseButtonRight;         // 1
    return true;
  }
  if (buttonStr == "middle") {
    downType = kCGEventOtherMouseDown;    // 25
    upType = kCGEventOtherMouseUp;        // 26
    dragType = kCGEventOtherMouseDragged; // 27
    button = kCGMouseButtonCenter;        // 2
    return true;
  }
  return false;
}
// [批次25 mousestate25] [S] 官方 PerformGlobalDrag@0x4e59c（533 条）逐段还原：
//   CAS 状态 0→3（任意按钮；失败即 false，0x4e5e4-0x4e5ec）→ 自建 CombinedSessionState（0） 事件源（失败清
//   状态 false，0x4e628→0x4edb0）→ moved(5)@from 投递（建成失败：睡 50ms 后收场 false，0x4e6d0）
//   → ghostTrail 时幽灵移动（x7=1 走 dispatch_async(main)，否则 ghost 开启时直调，0x4e680-0x4e70c）
//   → 睡 50ms（0x02faf080）→ left 先 pip_prepare_synthetic_pointer_down(from)（-1 → false，
//   0x4ead4-0x4eaec）→ 预建 down@from/up@from（任一失败 → false，0x4e7a4-0x4e7ac）→ flags 非零才
//   SetFlags → OtherMouse 系置 buttonNumber → 令牌 ≥1 置 userData(field 42) → 投递 down → i=1..10：
//   dragged@from+i/10·Δ，每步后睡 18ms（0x0112a880），ghostTrail 同步幽灵 → 10 步走完
//   WaitForCursorNear(to)（0x4ebe4）→ up 事件 CGEventSetLocation(to) 后投递（中途建成失败则 up 落
//   在最后成功点且整体 false）→ flags 非零时尾随 moved@(to) flags=0（建成失败 false）→ 走完且
//   ghostTrail 时幽灵移动到 to → 清令牌/状态字（0x4edb0-0x4edb8）。返回 = 10 步是否走完。
//   调用方：Drag@0x1bdb0 经 TryRunSynchronousInputSequence@0x4e460（w6=闸内取 ghost_cursor_enabled()，
//   w7=0）；DragAsync 闭包 0x4f1b4（w7=1）。pid/windowId = 第 6/7 参幽灵目标。
// [E] 旧稿每步 18.044032ms、首睡 50.000832ms（官方 18.000000 / 50.000000），尾随 moved 无条件发
// （官方仅 flags≠0），无 WaitForCursorNear、无状态机、不置令牌、ghost 轨迹与幽灵目标参全部丢弃。
static bool __attribute__((used)) PerformGlobalDrag(
    double fromX, double fromY, double toX, double toY,
    const std::string &buttonStr, CGEventType downType, CGEventType upType,
    CGEventType dragType, CGMouseButton button, uint64_t flags,
    bool ghostTrail, bool ghostAsync, int32_t pid, uint32_t windowId) {
  if (!CasSyntheticMouseState(0, 3)) return false;
  bool ok = false;
  int64_t click = 0;
  CGEventSourceRef src = CGEventSourceCreate(kCGEventSourceStateCombinedSessionState);
  if (src == nullptr) {
    ResetSyntheticMouseState();
    return false;
  }
  const CGPoint from = CGPointMake(fromX, fromY);
  const CGPoint to = CGPointMake(toX, toY);
  // 尾随 moved(5)：flags=0、button=0（0x4ec40-0x4ec50）。
  const auto postTrailingMove = [&](CGPoint p) -> bool {
    CGEventRef mv = CGEventCreateMouseEvent(src, kCGEventMouseMoved, p, kCGMouseButtonLeft);
    if (mv == nullptr) return false;
    CGEventSetFlags(mv, 0);
    CGEventPost(kCGHIDEventTap, mv);
    CFRelease(mv);
    return true;
  };
  bool finished = false;  // 10 步是否走完（官方 w23）
  bool last = false;      // 是否已到过 from 或某个插值点（官方 d12/d13 的有效位）
  CGPoint lastPoint = from;
  CGEventRef moved = CGEventCreateMouseEvent(src, kCGEventMouseMoved, from, button);
  if (moved == nullptr) {
    std::this_thread::sleep_for(std::chrono::nanoseconds(50000000));  // [S] 0x4e6d0
  } else {
    CGEventPost(kCGHIDEventTap, moved);
    CFRelease(moved);
    last = true;
    if (ghostTrail) UpdateGhostDuringDrag(fromX, fromY, ghostAsync, pid, windowId);
    std::this_thread::sleep_for(std::chrono::nanoseconds(50000000));  // [S] 0x4e710
    bool aborted = false;
    if (buttonStr == "left") {  // [S] 0x4e71c-0x4e768
      click = pip_prepare_synthetic_pointer_down(fromX, fromY);
      if (click == -1) aborted = true;  // [S] 0x4eae4-0x4eaec
    }
    if (!aborted) {
      CGEventRef down = CGEventCreateMouseEvent(src, downType, from, button);
      CGEventRef up = CGEventCreateMouseEvent(src, upType, from, button);
      if (down == nullptr || up == nullptr) {
        if (down != nullptr) CFRelease(down);
        if (up != nullptr) CFRelease(up);
      } else {
        if (flags != 0) {
          CGEventSetFlags(down, (CGEventFlags)flags);
          CGEventSetFlags(up, (CGEventFlags)flags);
        }
        if (IsOtherMouseType(downType))
          CGEventSetIntegerValueField(down, kCGMouseEventButtonNumber, (int64_t)button);
        if (IsOtherMouseType(upType))
          CGEventSetIntegerValueField(up, kCGMouseEventButtonNumber, (int64_t)button);
        if (click >= 1) {
          CGEventSetIntegerValueField(down, kCGEventSourceUserData, click);
          CGEventSetIntegerValueField(up, kCGEventSourceUserData, click);
        }
        CGEventPost(kCGHIDEventTap, down);
        CFRelease(down);
        const double dx = toX - fromX;
        const double dy = toY - fromY;
        finished = true;
        for (int i = 1; i <= 10; i++) {
          const double t = (double)i / 10.0;
          const CGPoint p = CGPointMake((CGFloat)(fromX + dx * t), (CGFloat)(fromY + dy * t));
          CGEventRef drag = CGEventCreateMouseEvent(src, dragType, p, button);
          if (drag == nullptr) {
            finished = false;
            break;
          }
          if (flags != 0) CGEventSetFlags(drag, (CGEventFlags)flags);
          if (IsOtherMouseType(dragType))
            CGEventSetIntegerValueField(drag, kCGMouseEventButtonNumber, (int64_t)button);
          if (click >= 1) CGEventSetIntegerValueField(drag, kCGEventSourceUserData, click);
          CGEventPost(kCGHIDEventTap, drag);
          CFRelease(drag);
          lastPoint = p;
          if (ghostTrail) UpdateGhostDuringDrag(p.x, p.y, ghostAsync, pid, windowId);
          std::this_thread::sleep_for(std::chrono::nanoseconds(18000000));  // [S] 0x4e96c
        }
        if (finished) {
          WaitForCursorNear(toX, toY);  // [S] 0x4ebe4
          lastPoint = to;
        }
        // [S] 0x4ebf4-0x4ec10：up 事件改址到最后成功点（走完即 to）后投递。
        CGEventSetLocation(up, lastPoint);
        CGEventPost(kCGHIDEventTap, up);
        CFRelease(up);
      }
    }
  }
  // [S] 0x4ec14-0x4ecbc：flags 非零 → 尾随 moved@（走完取 to，否则取最后成功点）flags=0；
  // 官方此支在未走完时同样收场 false（0x4ecb8 tbz w23）。
  if (flags != 0) postTrailingMove(finished ? to : lastPoint);
  ok = finished;
  if (finished && ghostTrail) UpdateGhostDuringDrag(toX, toY, ghostAsync, pid, windowId);  // [S] 0x4ec6c-0x4ecfc
  CFRelease(src);
  ResetSyntheticMouseState();  // [S] 0x4edb0-0x4edb8
  return ok;
}
// [b22d1-A] RunAccessibilityProbe 回迁 ax TU 官方位（宿主官方 0x27a28：
// HoldKeyGlobalAsync 0x25524 域后/Drag 域前；λ $_0 官方 0x27e70）。原 waitstate
// ARC TU 载体=b19 gu-cabi 编号隔离措施（防主 TU $_17/$_18 连带位移），批次 19
// 5-TU 拆分后隔离使命完成，按官方 TU 归属回位。
__attribute__((used))
// [批次25 axgate25] [S] 官方 RunAccessibilityProbe@0x27a28（274 条）+ 候选 λ $_0::operator()
// 0x27e70（117 条）逐段还原；旧稿=应用项谓词零调用承载 [I]（b22d1），本批换官方形并由
// ProbeAccessibilityStatus 消费。候选 pid（int32 向量）= 前台应用 → 首个 Finder
//（com.apple.finder，命中即止）→ activationPolicy==Regular 的应用（循环头 size()>4 即止）；
// λ：nil / isTerminated / pid<1 / pid==getpid / size()>4 任一 → 不入，std::find 已有 → 不入。
// 探针：AXUIElementCreateApplication（null → 跳过）→ SetMessagingTimeout(0.75f) →
// CopyAttributeValue("AXRole")：err!=0 或值 null → 不成功；CFGetTypeID==CFStringGetTypeID 且
// CFEqual "AXApplication" → 成功；释放值 → SetMessagingTimeout(0.3f) 复位 → 释放元素。
// 成功 → (0<<32)|1；err==cannot_complete → 即止；否则记 err（err==0 → attribute_unsupported）
// 继续下一个（末次胜出）。返回 (err<<32)|ok；无候选 → (failure<<32)|0。未授权态逐个
// -25211 → {"ok":false,"axError":"api_disabled"}（[E] lldb 无信任宿主）。
static uint64_t RunAccessibilityProbe() {
  std::vector<int32_t> pids;
  auto add = [&pids](NSRunningApplication *app) __attribute__((noinline)) -> void {
    if (app != nil && ![app isTerminated] && [app processIdentifier] >= 1 &&
        [app processIdentifier] != getpid() && pids.size() <= 4) {
      const int32_t pid = [app processIdentifier];
      if (std::find(pids.begin(), pids.end(), pid) == pids.end()) pids.push_back(pid);
    }
  };
  NSWorkspace *ws = [NSWorkspace sharedWorkspace];
  add([ws frontmostApplication]);
  for (NSRunningApplication *app in [ws runningApplications]) {
    if ([[app bundleIdentifier] isEqualToString:@"com.apple.finder"]) {
      add(app);
      break;
    }
  }
  for (NSRunningApplication *app in [ws runningApplications]) {
    if (pids.size() > 4) break;
    if ([app activationPolicy] != NSApplicationActivationPolicyRegular) continue;
    add(app);
  }
  int32_t err = kAXErrorFailure;
  bool ok = false;
  if (pids.empty()) return ((uint64_t)(uint32_t)err) << 32;
  for (int32_t pid : pids) {
    AXUIElementRef el = AXUIElementCreateApplication(pid);
    if (el == nullptr) continue;
    AXUIElementSetMessagingTimeout(el, 0.75f);
    CFTypeRef value = nullptr;
    const AXError e = AXUIElementCopyAttributeValue(el, CFSTR("AXRole"), &value);
    bool roleOk = false;
    if (e == kAXErrorSuccess && value != nullptr && CFGetTypeID(value) == CFStringGetTypeID())
      roleOk = CFEqual(value, CFSTR("AXApplication"));
    if (value != nullptr) CFRelease(value);
    AXUIElementSetMessagingTimeout(el, 0.3f);
    CFRelease(el);
    if (roleOk) {
      ok = true;
      err = 0;
      break;
    }
    if (e == kAXErrorCannotComplete) {
      err = kAXErrorCannotComplete;
      break;
    }
    err = e == kAXErrorSuccess ? kAXErrorAttributeUnsupported : e;
  }
  return ((uint64_t)(uint32_t)err << 32) | (ok ? 1ull : 0ull);
}
Napi::Value Drag(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (g_focusStealPrevented) return Napi::Boolean::New(env, false);  // [S] 0x1bdd4 前置门控
  // [E] 层1 元数/类型（[]/[1,2,3]/[1,2,3,4]/[1,2,3,4,42] 同文案抛）；modifiers 第6参与
  // clickAtPoint 同族（官方对该可选参不做类型校验，[I] 按同消息族推断），故不检查。
  if (!IsArgNumber(info, 0) || !IsArgNumber(info, 1) || !IsArgNumber(info, 2) ||
      !IsArgNumber(info, 3) || !IsArgString(info, 4)) {
    Napi::TypeError::New(env,
        "drag(fromX, fromY, toX, toY, button, modifiers?) expects four numbers, a button string, and optional modifiers")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  double fx = info[0].As<Napi::Number>().DoubleValue();
  double fy = info[1].As<Napi::Number>().DoubleValue();
  double tx = info[2].As<Napi::Number>().DoubleValue();
  double ty = info[3].As<Napi::Number>().DoubleValue();
  std::string buttonStr = info[4].As<Napi::String>().Utf8Value();
  // [批次25 glob25] [S] 官方 Utf8Value 后先过 LowerTrim（转小写 + 去首尾空白）再 ResolveMouseButton
  // ——[E] clickAtPoint(…,"LEFT") / drag(…,"LEFT") 官方 true，我方修前 TypeError。
  buttonStr = LowerTrim(buttonStr);
  // [E] 层2a 四坐标有限：(NaN,2,3,4,"zzz") → 此错先于按钮错。
  if (!std::isfinite(fx) || !std::isfinite(fy) || !std::isfinite(tx) || !std::isfinite(ty)) {
    Napi::TypeError::New(env, "drag coordinates must be finite").ThrowAsJavaScriptException();
    return env.Undefined();
  }
  if (!AxTrustedNoPrompt()) return Napi::Boolean::New(env, false);  // [批次25 axgate25] [E] 未授权态官方 false（[S] 数值校验之后、枚举校验之前）
  // [E] 层2b 按钮枚举：(1,2,3,4,"zzz") 抛。
  if (!IsValidButton(buttonStr)) {
    Napi::TypeError::New(env, "drag: button must be \'left\', \'right\', or \'middle\'")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  // [批次25 mods25] [S] 官方 Drag@0x1c350：ParseModifierFlags(第 6 参)；解析为 0 且串为空（缺席/空串）
  // → 取实况修饰键 CGEventSourceFlagsState(CombinedSessionState) & 0x9e0000（0x1c374-0x1c384，五位
  //= fn|cmd|alt|ctrl|shift）；非空串解析为 0 → 恒 0。旧稿用子串搜索的 ModifierFlags 且不回落实况。
  std::string dragMods;
  if (info.Length() > 5 && info[5].IsString())
    dragMods = info[5].As<Napi::String>().Utf8Value();
  uint64_t flags = ParseModifierFlags(dragMods);
  if (flags == 0 && dragMods.empty())
    flags = CGEventSourceFlagsState((CGEventSourceStateID)kCGEventSourceStateCombinedSessionState) &
            0x9e0000;
  // [S] 批次14 输入拆分：官方 Drag@0x1b... 解析→ResolveMouseButton→$_0 闭包经
  // TryRunSynchronousInputSequence<Drag$_0>（0x4e460，316B：在途互斥+取消字节门
  // 内执行；闭包 0x4e4cc 载出六捕获值调 PerformGlobalDrag，w6=ghost 开关
  // _ghost_cursor_enabled、w7=0）。行为面=[E] 批次7 矩阵锁定
  //（NP 死 pid/受控窗编舞逐值同）。
  CGEventType down = kCGEventLeftMouseDown, up = kCGEventLeftMouseUp,
              dragType = kCGEventLeftMouseDragged;
  CGMouseButton button = kCGMouseButtonLeft;
  if (!ResolveMouseButton(buttonStr, down, up, dragType, button)) {
    Napi::TypeError::New(env, "drag: button must be \'left\', \'right\', or \'middle\'")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  // [S] 官方调用形=右值闭包直传（模板参推导 λ 本体——IRK 引用包装形态差规避）。
  // [批次25 mousestate25] [S] 0x1c318/0x1c328：第 6/7 参 = 幽灵目标 pid/windowId（随闭包捕获，
  // TryRun 0x4e50c-0x4e518 载出）；0x4e504 在闸内取 ghost_cursor_enabled() 作 ghostTrail（w6），
  // w7=0 = 幽灵同步形态。旧稿两 bool 与 pid/windowId 恒 false/0/0。
  const int32_t ghostPid = OptionalGhostTargetPid(info, 6);
  const uint32_t ghostWindowId = OptionalGhostTargetWindowId(info, 7);
  const bool ok = TryRunSynchronousInputSequence(
      [fx, fy, tx, ty, buttonStr, down, up, dragType, button, flags, ghostPid, ghostWindowId]() -> bool {
        return PerformGlobalDrag(fx, fy, tx, ty, buttonStr, down, up, dragType, button, flags,
                                 ghost_cursor_enabled(), /*ghostAsync=*/false, ghostPid, ghostWindowId);
      });
  return ResolveBool(info, ok);
}
Napi::Value DragAsync(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  // [S] 0x1c5d8 前置门控 → ResolvedBoolPromise(env,false)（[E] gated dragAsync([]) →
  // promise false，旧 TypeError）
  if (g_focusStealPrevented) return ResolvedBoolPromise(info.Env(), false);
  if (info.Length() < 5) {  // [E] 仅元数校验同步抛；类型在 worker 侧（"x"→promise false）
    Napi::TypeError::New(env,
        "dragAsync(fromX, fromY, toX, toY, button, modifiers?) expects four numbers, a button string, and optional modifiers")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  if (!AxTrustedNoPrompt()) return ResolvedBoolPromise(env, false);  // [批次25 axgate25] [E] 未授权态官方 promise false
  bool ok = IsArgNumber(info, 0) && IsArgNumber(info, 1) && IsArgNumber(info, 2) &&
            IsArgNumber(info, 3) && IsArgString(info, 4) &&
            IsValidButton(info[4].As<Napi::String>().Utf8Value());
  if (!ok) return ResolvedBoolPromise(info.Env(), false);  // [E] [1,2,3,4,"x"] → promise false
  // [S][batch18-F2] 官方 DragAsync@0x1c598 成功路径（0x1cb04-0x1cd2c 实录）：
  // 细解析 → λ $_0 → std::function<bool()> C1 转换 → nothrow new InputWorker →
  // Queue → worker promise。
  const double fx = info[0].As<Napi::Number>().DoubleValue();
  const double fy = info[1].As<Napi::Number>().DoubleValue();
  const double tx = info[2].As<Napi::Number>().DoubleValue();
  const double ty = info[3].As<Napi::Number>().DoubleValue();
  // [批次25 glob25] [S] 官方 Utf8Value 后先过 LowerTrim（转小写 + 去首尾空白）再 ResolveMouseButton
  // ——[E] clickAtPoint(…,"LEFT") / drag(…,"LEFT") 官方 true，我方修前 TypeError。
  const std::string buttonStr = LowerTrim(info[4].As<Napi::String>().Utf8Value());
  CGEventType down = kCGEventLeftMouseDown, up = kCGEventLeftMouseUp,
              dragType = kCGEventLeftMouseDragged;
  CGMouseButton button = kCGMouseButtonLeft;
  // [S] 0x1cb40 ResolveMouseButton(str,down,up,drag,button) 假 → 0x1cb80
  // ResolvedBoolPromise(env,false)。
  if (!ResolveMouseButton(buttonStr, down, up, dragType, button))
    return ResolvedBoolPromise(env, false);
  // [S] 0x1cb48 FreshAXIsTrusted 假 → 同 promise false（只读 API）。
  if (!FreshAXIsTrusted()) return ResolvedBoolPromise(env, false);
  // [批次25 mods25] [S] 0x1cb54 ParseModifierFlags(第 6 参)；解析为 0 且串空 → 实况修饰键
  // CGEventSourceFlagsState(0)&0x9e0000（0x1cbbc-0x1cbc8）；非空串解析为 0 → 恒 0。旧注「行为
  // 分歧登记」项本批闭合。
  std::string dragMods;
  if (info.Length() > 5 && info[5].IsString())
    dragMods = info[5].As<Napi::String>().Utf8Value();
  uint64_t flags = ParseModifierFlags(dragMods);
  if (flags == 0 && dragMods.empty())
    flags = CGEventSourceFlagsState((CGEventSourceStateID)kCGEventSourceStateCombinedSessionState) &
            0x9e0000;
  // [S] 0x1cb14/0x1cb24 ghost 目标 pid（第6参）/windowId（第7参）。
  const int32_t ghostPid = OptionalGhostTargetPid(info, 6);
  const uint32_t ghostWindowId = OptionalGhostTargetWindowId(info, 7);
  // [S] 0x1cbcc _ghost_cursor_enabled 采样值捕获（官方 λ+0x50 位，strb w24）。
  // 本仓 ghost_cursor_enabled=同面读 g_ghostEnabled（恒 false 承载
  // ＝sync Drag λ 注释同律，ghost 域所有物不跨域补写）。
  const bool ghostEnabled = ghost_cursor_enabled();
  // [S][batch18-F2] 官方 λ $_0＝函数体直系（编号=函数内序，本函数唯一 λ）：
  // C1@0x4ef30 捕获集 13 字段/92B 逐位（4×double[+0x00..0x1f]+string 值捕
  // [+0x20..0x37]+down/up/dragType/button[+0x38..0x47]+flags u64[+0x48]+ghost
  // 采样 bool[+0x50]+pid i32[+0x54]+windowId u32[+0x58]）；体＝PerformGlobalDrag
  // 直调（官方 clEv@0x4f1b4 载出 13 值+w7=pipPrepare 恒 1——与 sync Drag w7=0
  // 异位为官方实录，非笔误）。
  // [E] 0x1cbd8-0x1cc08 会话槽计数门（[0xbb+0xee8] casal 8 槽上限，>7 →
  // ResolvedBoolPromise(false)）不承载——ghost 会话域所有物，登记行为分歧。
  auto perform = [fx, fy, tx, ty, buttonStr, down, up, dragType, button, flags,
                  ghostEnabled, ghostPid, ghostWindowId]() -> bool {
    return PerformGlobalDrag(fx, fy, tx, ty, buttonStr, down, up, dragType,
                             button, flags, ghostEnabled, /*ghostAsync=*/true,  // [批次25 mousestate25] 官方 w7=1：幽灵走 dispatch_async(main)
                             ghostPid, ghostWindowId);
  };
  // [S] 0x1cc20 nothrow new(0x108=264B) 失败 → 0x1cc58 promise false；
  // ctor 参=0x1ccf4 实录 (env,fn,verified=false[w3=0],now+2s[0x77359400ns],
  // 空 failureProbe[x5 空对象],slot=0[w6=0],空 session[x7 全零串])。
  // lvalue 传递（拷贝转换路径）＝QHK 0x4c490 C1 形态对位同源。
  // [批次25 kbdwrap25] [S] 0x1cbd4-0x1cc0c 在途槽门（旧注「会话槽计数门不承载」项闭合）：已有 ≥8 个
  // 在途 InputWorker → promise false；否则 casal 自增后再建 worker。
  if (!InputWorkerSlotAcquire()) return ResolvedBoolPromise(env, false);
  InputWorker *w = new (std::nothrow)
      InputWorker(env, perform, /*verified=*/false,
                  std::chrono::steady_clock::now() +
                      std::chrono::nanoseconds(2000000000),
                  std::function<bool()>(), /*slot=*/0, std::string());
  // [批次25 kbdwrap25] [S] 0x1cc58：nothrow new 失败 → 槽回滚 + promise false
  if (w == nullptr) {
    InputWorkerSlotRelease();
    return ResolvedBoolPromise(env, false);
  }
  w->Queue();
  return w->Promise();
}
Napi::Value DragToPid(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0) || !IsArgNumber(info, 1) || !IsArgNumber(info, 2) ||
      !IsArgNumber(info, 3) || !IsArgNumber(info, 4) || !IsArgString(info, 5) ||
      (info.Length() > 6 && !IsArgString(info, 6))) {
    Napi::TypeError::New(env,
        "dragToPid(pid, fromX, fromY, toX, toY, button, modifiers?) expects a pid, four numbers, a button string, and optional modifiers")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  // [E] 层2 值校验：dragToPid(0,1,2,3,4,"left") → TypeError "requires a positive
  // pid and finite coordinates"（尾段逐字；前缀 [I] 同族）；pid 与四坐标合并一条
  // 消息（与 scrollToPid 分列式不同，盘点实测文案即此）。
  {
    int32_t dpid = info[0].As<Napi::Number>().Int32Value();
    double c[4] = {info[1].As<Napi::Number>().DoubleValue(),
                   info[2].As<Napi::Number>().DoubleValue(),
                   info[3].As<Napi::Number>().DoubleValue(),
                   info[4].As<Napi::Number>().DoubleValue()};
    if (dpid < 1 || !std::isfinite(c[0]) || !std::isfinite(c[1]) ||
        !std::isfinite(c[2]) || !std::isfinite(c[3])) {
      Napi::TypeError::New(env,
          "dragToPid requires a positive pid and finite coordinates")
          .ThrowAsJavaScriptException();
      return env.Undefined();
    }
    if (!AxTrustedNoPrompt()) return Napi::Boolean::New(env, false);  // [批次25 axgate25] [E] 未授权态官方 false（[S] 数值校验之后、枚举校验之前）
  }
  // [S] 批次10 A1（F2）：官方 DragToPid@0x1f404 ResolveMouseButton 失败 → 0x1faec
  // TypeError（逐字）："dragToPid: button must be 'left', 'right', or 'middle'"，
  // 门序=p pid/坐标层2 之后（[E] (0,1,2,3,4,"zzz")→pid 错先抛、(NP,…,"zzz")→本错）。
  // 旧自建无按钮门（未知名静默映射 middle 继续投递）。
  // [批次25 glob25] [S] 官方 Utf8Value 后先过 LowerTrim（转小写 + 去首尾空白）再 ResolveMouseButton
  // ——[E] clickAtPoint(…,"LEFT") / drag(…,"LEFT") 官方 true，我方修前 TypeError。
  const std::string dbtn = LowerTrim(info[5].As<Napi::String>().Utf8Value());
  if (!IsValidButton(dbtn)) {
    Napi::TypeError::New(env,
        "dragToPid: button must be 'left', 'right', or 'middle'")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  // [E] NP → true（构造成功即 true，不因死 pid 失败）。
  // [S] 2026-11-21 批次 7：官方 dragToPid（0x1f41c-0x1f898+）编舞逐指令复刻——
  //   PostToPid moved(5)@from（0x1f430 w1=#0x5）→ sleep 50.000832ms（0x2faf080ns，0x1f480）
  //   → down@from（SetFlags 0x1f4c8/field3-Other 0x1f4dc；无 clickState/field0x2a）
  //   → i=1..10 dragged@from+(to-from)*i/10（fmadd 0x1f520/0x1f5cc/0x1f660 族；
  //     每步后 sleep 18.044032ms=0x112a880ns，0x1f5a4）→ up@to。
  //   官方另有 FreshAXIsTrusted 前置门（0x1f250）——探针环境受信任不可观测，登记。
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  int button = ButtonForString(dbtn);
  uint32_t mods = info.Length() > 6
                      ? ParseModifierFlags(info[6].As<Napi::String>().Utf8Value()) : 0;
  CGPoint from = CGPointMake(info[1].As<Napi::Number>().DoubleValue(),
                             info[2].As<Napi::Number>().DoubleValue());
  CGPoint to = CGPointMake(info[3].As<Napi::Number>().DoubleValue(),
                           info[4].As<Napi::Number>().DoubleValue());
  CGEventType down = button == 0 ? kCGEventLeftMouseDown
                    : button == 1 ? kCGEventRightMouseDown : kCGEventOtherMouseDown;
  CGEventType up = button == 0 ? kCGEventLeftMouseUp
                  : button == 1 ? kCGEventRightMouseUp : kCGEventOtherMouseUp;
  CGEventType dragType = button == 0 ? kCGEventLeftMouseDragged
                       : button == 1 ? kCGEventRightMouseDragged : kCGEventOtherMouseDragged;
  bool ok = PostToPidMouseEventMod(pid, kCGEventMouseMoved, from, 0, mods);
  if (ok) {
    std::this_thread::sleep_for(std::chrono::nanoseconds(50000832));
    ok = PostToPidMouseEventMod(pid, down, from, button, mods);
    for (int i = 1; i <= 10 && ok; i++) {
      double t = (double)i / 10.0;
      ok = PostToPidMouseEventMod(pid, dragType,
          CGPointMake((CGFloat)(from.x + (to.x - from.x) * t),
                      (CGFloat)(from.y + (to.y - from.y) * t)), button, mods);
      std::this_thread::sleep_for(std::chrono::nanoseconds(18044032));
    }
    if (ok) ok = PostToPidMouseEventMod(pid, up, to, button, mods);
  }
  return ResolveBool(info, ok);
}
Napi::Value CancelPendingInputHolds(const Napi::CallbackInfo &info) {
  // [E] 官方形态（2026-11-20 孤立进程对照，修正前批"带参恒 false"的误判——该形态系
  // 同进程先无参调用过一次所致）：进程内首次调用（带参与否无关）→ true，并
  // (a) 取消全部挂起 hold（其 promise 立即 resolve false，实测 ~3ms）
  // (b) 永久关闭键盘 hold 队列：此后 holdKeyToPid→false、typeText/pressKeyToPid→
  // promise false、Verified 三氏→{ok:false,error:"cancelled"}；moveToPid 等鼠标定向系
  // 不受影响。后续任何调用→false。
  {
    std::lock_guard<std::mutex> lock(g_inputHoldMutex);
    if (g_inputQueueClosed) return Napi::Boolean::New(info.Env(), false);
    g_inputQueueClosed = true;
    CancelAllInputHoldsLocked();
  }
  // [S] 批次24 输入时序（G3）：官方字节置位后 cv notify_all（0x261ec strb #1
  // →0x261fc notify）——在途 hold（含全局异步槽：等待谓词读 0xbbe72 字节）醒
  // 来提前 up 并以 false 落定（[E] B/holdKeyGlobalAsync/cancelPendingHolds 官方
  // hold=false、keyUp dt=114）。旧实现漏全局异步槽 → 我方等满 1500ms 以 true
  // 落定（G3 差距）。[批次25 holdasync25] 全局异步 hold 自本批起经 HoldKeyChordGlobal 的
  // WaitForInputHold 谓词读同一字节（官方 1ms 轮询读字节同义；cancel-midway 会话路径 dt≈112/114 双侧
  // 同档互证），自建全局槽取消标志退役。
  return Napi::Boolean::New(info.Env(), true);
}
Napi::Value CancelInputHoldsForSessionNapi(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgString(info, 0)) {
    Napi::TypeError::New(env, "cancelInputHoldsForSession(sessionKey) expects a non-empty string")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  // [S] 批次24 输入时序（G2）：官方 CancelInputHoldsForSessionNapi@0x25e4c
  // 语义收口——非字符串/缺参 TypeError（0x25e68/0x25ed4，字面 0xac105 逐字
  // 同款）；空串 0x26084 直返 false（不 emplace、不取消）；非空 0x26044-
  // 0x2607c：lock(0xbbbc0)→__emplace_unique_key_args（0x26060，取消集
  // 0xbc0e8）→unlock→cv notify_all（0x2607c）→返回 pair.second（首次 true/
  // 同 key 重复 false/异 key 各自首调 true——[E] R/cancelInputHoldsForSession/
  // twice 官方 a=true,b=false,other=true）。取消作用面=同会话在途 hold 经等待
  // 谓词醒来（官方 WaitForInputHold 1ms 轮询 InputHoldCancelledForSession；
  // 本仓注册表条目标记+notify 等价承载——cancel-midway
  // dt≈114 双侧同档互证）。旧「恒 true+首调全局取消所有 hold（含异会话）」
  // 双差距（空串 true、二次 true）随本批收口；官方无任何跨会话取消路径。
  const std::string session = info[0].As<Napi::String>().Utf8Value();
  if (session.empty()) return Napi::Boolean::New(env, false);
  bool inserted = false;
  {
    std::lock_guard<std::mutex> lock(g_inputHoldMutex);
    // [d3-structs-batch22] 官方 0x26060：会话入取消集（0xbc0e8 emplace）——
    // 后续同会话 hold/wait 谓词命中面。具名左值插入=官方 JRKS6_ const& 形
    // （右值临时形为 JS6_E 异名——[T] nm 对拍，官方 0x5172c 同特化复用）。
    inserted = g_cancelledHoldSessions.insert(session).second;
    if (inserted) {
      for (InputHoldEntry &h : g_inputHolds)
        if (h.session == session) h.cancelled = true;  // 同会话注册表条目（官方谓词轮询面）
      g_inputHoldCv.notify_all();  // [S] 0x2607c 官方尾 notify_all（等待谓词唤醒面）
    }
  }
  // [批次25 holdasync25] 全局异步 hold 的会话取消经 HoldKeyChordGlobal 内 WaitForInputHold 谓词
  //（上方取消集），自建全局槽退役。
  return Napi::Boolean::New(env, inserted);
}
Napi::Value GetWindowId(const Napi::CallbackInfo &info) {
  // [S+二进制] duqu24-batch24 G4：官方 GetWindowId@0x147fc（424B，下一符号
  // CaptureWindowImage@0x149a4）全量复刻——
  // ResolveRef(info,&ref)（0x1481c→0x42a00）：argc==0/非 string/未注册 →
  // false → napi_get_null（0x14850/0x14878）返 null；命中 →
  // _AXUIElementGetWindow(ref.element,&fwid)（0x14834）+0x1483c-0x14844 双门
  //（err==0 且 ccmp fwid==0）：err==0 && fwid!=0 → napi_create_double(env,
  // (double)fwid)（0x148d0 ucvtf→0x148dc）；否则同 null。尾部 CFRelease
  // (ref.element)（0x1493c-0x14940，ResolveRef 的 CFRetain 保留引用，全出口
  // 路径；miss 路径槽零置不释放）。旧桩「不读参数恒 null」退役：解锁态官方
  // 对有效 ref 返真实 window id（[E] full-unlocked R/getWindowId/e2e-* 四例
  // 官方 5468 vs 我方 null，stable——G4 根因收口）。
  Napi::Env env = info.Env();
  RetainedAxElement axRef;  // [S] sp+0x10 单槽（0x14814 零置）
  if (!ResolveRef(info, axRef)) return env.Null();
  uint32_t fwid = 0;  // [S] sp+0xc
  if (_AXUIElementGetWindow(axRef.element, &fwid) == kAXErrorSuccess && fwid != 0) {
    Napi::Value r = Napi::Number::New(env, (double)fwid);  // [S] 0x148d0-0x148dc
    CFRelease(axRef.element);  // [S] 0x1493c-0x14940 保留引用释放
    return r;
  }
  CFRelease(axRef.element);  // [S] 同点释放（err!=0 或 fwid==0 路径）
  return env.Null();         // [S] 0x14848-0x14850 napi_get_null
}
Napi::Value ActivateAppFrameSurface(const Napi::CallbackInfo &info) {
  // [S+二进制] 杂散收口 S5：官方 ActivateAppFrameSurface 0x11e24-0x12ae4 全量
  // 复刻（批次 5 仅身份键面+枚举门，本批主体）。流程逐段（地址锚）：
  //  0x11e54-0x11f3c 先建结果对象并预设 ok=false/reason=invalid_target（任一失败
  //  路径直接返回该预设对象）；
  //  0x11f80-0x12074 argv[0] 必须 object（argc==0/非 object → TypeError
  //  "activateAppFrameSurface(target) expects an object" 0xaaee9 逐字）；
  //  0x12174-0x12230 七键解析（$_2cl int 0x4207c：正整数/floor 相等/上限
  //  logicalPid·actualOwnerPid=0x7fffffff、presentationWindowId·actualWindowId=
  //  uint64；$_3cl string 0x422a0：非空/长度≤0x1000），任一失败 → 预设返回；
  //  0x12234-0x1226c surfaceKind ∈ {open_panel,save_panel,attached_dialog}
  //（0xaa467/0xaa47d/0xaa4bd 逐字）否则 → 预设返回；
  //  0x12270-0x122f0 诊断回写 5 键 logical_pid/presentation_window_id/
  //  actual_owner_pid/actual_window_id/surface_kind；
  //  0x122f4-0x12317 LiveFrontmostPid()>=1 → foreground_pid_before；
  //  0x12318-0x12368 FreshAXIsTrusted() 假 → reason=not_trusted（0xaabef）；
  //  g_preventActivation（0xbbe71，官方 PreventActivation 0xefec 置位）==1 →
  //  reason=focus_prevented（0xaafbc）；
  //  0x12370-0x12384 LivePidMatchesExpectedBundle(logicalPid,logicalBundleId)
  //  与 (actualOwnerPid,actualOwnerBundleId) 双检查，任一假 → identity_mismatch
  //（0xaafcc）；
  //  0x1238c-0x12468 AXUIElementCreateApplication(logicalPid) null →
  //  identity_mismatch；
  //  0x12398-0x124a4 timeout=0x29B92700ns=700ms；CopyRequestedSurfaceById(app,
  //  presentationWindowId, logicalPid, now+700ms) null → presentation_unavailable
  //（0xaafde）；
  //  0x123e0 CollectRelatedSurfaceSnapshots(el, logicalPid, presentationWindowId,
  //  now+700ms, nullptr)；
  //  0x123f0-0x124b8 lineage 门：$_0（0x4262c）= any surface{actual_window_id/
  //  presentation_window_id/owner_pid/surface_kind 四元组全等请求} &&（surfaceKind
  //  != attached_dialog || $_1（0x42724）= any surface{presentation_window_id 相等
  //  且 surface_kind ∈ open_panel|save_panel（字面内联 "open_pan"+"el"/"save_pan"
  //  +"el"）}）；不满足 → lineage_unverified（0xaaff7）；
  //  0x124c0-0x12524 激活前二次解析+核身：CopyRequestedSurfaceById 再解析（null →
  //  surface_unavailable 0xab00a）→ AXUIElementGetPid==actualOwnerPid →
  //  _AXUIElementGetWindow==actualWindowId（任一失配 → surface_unavailable）；
  //  0x12524-0x1254c NSRunningApplication(actualOwnerPid) null/isTerminated →
  //  identity_mismatch；
  //  0x12688-0x126a4 AXUIElementCreateApplication(actualOwnerPid) → app2，
  //  [app2 activateWithOptions:2]（NSApplicationActivateAllWindows=1|Regular=2 组合
  //  官方传 2）；
  //  0x126a8-0x126d8 前台轮询 ≤30×10ms：LiveFrontmostPid()==logicalPid 即停；
  //  LivePidMatches(logicalPid) 失败即断（→ focus_mismatch 0xab033）；
  //  0x1275c-0x127c4 焦点动作链：AXUIElementPerformAction(surfaceEl, AXRaise
  //（0xb5af8）) → SetAttr(surfaceEl, AXMain, true) → SetAttr(surfaceEl, AXFocused,
  //  true) → SetAttr(app2, AXMainWindow, surfaceEl) → SetAttr(app2, AXFocusedWindow,
  //  surfaceEl) → [app2 activateWithOptions:2]；
  //  0x127c8-0x12898 稳定轮询 ≤30×10ms：双 LivePidMatches（任一假 → 断定失败）；
  //  NSRunningApplication(actualOwnerPid) 活跃；front==logicalPid 且 isActive；
  //  CopyFocusedWindowId(app2)（bit32=错误位）：有窗 → 低 32 位==actualWindowId
  //  即成；无窗 → CopyBoolAttr(surfaceEl, AXFocused, false) 真即成；
  //  0x128a4-0x12960 成功 → foreground_pid_after(≥1)/focused_window_id/
  //  ok=true/reason=activated（0xab054）；失败 → foreground_pid_after(≥1)/
  //  reason=focus_mismatch。
  Napi::Env env = info.Env();
  Napi::Object o = Napi::Object::New(env);  // [S] 预设（0x11eb4-0x11f3c）
  o.Set("ok", Napi::Boolean::New(env, false));
  o.Set("reason", Napi::String::New(env, "invalid_target"));
  if (info.Length() < 1 || !info[0].IsObject()) {
    Napi::TypeError::New(env, "activateAppFrameSurface(target) expects an object")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  Napi::Object target = info[0].As<Napi::Object>();
  // [S] 七键解析（$_2cl/$_3cl 门同构：正整数/floor/上限；string 非空）
  int64_t logicalPid = 0, presentationWindowId = 0, actualOwnerPid = 0, actualWindowId = 0;
  std::string logicalBundleId, actualOwnerBundleId, surfaceKind;
  bool parseOk = true;
  // [kuaizhao-batch14] λ 序位对齐官方（$_0=四元组谓词/$_1=panel 谓词 先于 $_2/$_3
  // parse λ 声明）+ std::any_of<__wrap_iter<AxSurfaceSnapshotData const*>, $_0/$_1>
  //（官方 0x4262c/0x42724 两实例；cbegin/cend=const 迭代器形）。
  auto quadMatches = [actualWindowId, presentationWindowId, actualOwnerPid,
                      surfaceKind](const AxSurfaceSnapshotData &sd) -> bool {
    return sd.actual_window_id == (uint32_t)actualWindowId &&
           sd.presentation_window_id == (uint32_t)presentationWindowId &&
           sd.owner_pid == (int32_t)actualOwnerPid && sd.surface_kind == surfaceKind;
  };
  auto panelForPresentation = [presentationWindowId](const AxSurfaceSnapshotData &sd) -> bool {
    return sd.presentation_window_id == (uint32_t)presentationWindowId &&
           (sd.surface_kind == "open_panel" || sd.surface_kind == "save_panel");
  };
  // [buhuo-batch15] λ闭包形参列对齐官方 $_2clEPKcxPx@0x4207c（第二参
  // long long；旧 double 形参列异编码 clEPKcdPx）。行为面不变：窗号上限
  // 2^64-2^32 经 uint64 转换后与旧 double 字面 18446744069414584320.0 逐位
  // 相同（2 的幂可精确表示），pid 上限 0x7fffffff 同域。
  auto parseIntKey = [&](const char *key, int64_t maxV, int64_t *out) -> bool {
    // [S] 上限：logicalPid/actualOwnerPid=0x7fffffff；窗号类=uint64 域（2^64-2^32
    // 位型上限——JS number floor 值域 2^53 内不可达，等价不约束）
    Napi::Value v = target.Get(key);
    if (!v.IsNumber()) return false;
    const double d = v.As<Napi::Number>().DoubleValue();
    if (!(d == d) || d <= 0.0 || d > (double)(uint64_t)maxV || std::floor(d) != d)
      return false;
    *out = (int64_t)d;
    return true;
  };
  auto parseStringKey = [&](const char *key, std::string *out) -> bool {
    Napi::Value v = target.Get(key);
    if (!v.IsString()) return false;
    *out = v.As<Napi::String>().Utf8Value();
    return !out->empty() && out->size() <= 0x1000;  // [S] 0x423b4 长度门
  };
  parseOk = parseIntKey("logicalPid", 0x7fffffff, &logicalPid) &&
            parseStringKey("logicalBundleId", &logicalBundleId) &&
            parseIntKey("presentationWindowId",
                        (int64_t)(uint64_t)18446744069414584320ULL,
                        &presentationWindowId) &&
            parseIntKey("actualOwnerPid", 0x7fffffff, &actualOwnerPid) &&
            parseStringKey("actualOwnerBundleId", &actualOwnerBundleId) &&
            parseIntKey("actualWindowId",
                        (int64_t)(uint64_t)18446744069414584320ULL, &actualWindowId) &&
            parseStringKey("surfaceKind", &surfaceKind);
  if (!parseOk) return o;  // [S] 任一失败 → 预设 invalid_target（0x12448）
  if (surfaceKind != "open_panel" && surfaceKind != "save_panel" &&
      surfaceKind != "attached_dialog")
    return o;  // [S] 枚举门（0x12234-0x1226c）
  // [S] 诊断回写 5 键（0x12270-0x122f0）
  o.Set("logical_pid", (double)((double)logicalPid));
  o.Set("presentation_window_id", (double)((double)(uint32_t)presentationWindowId));
  o.Set("actual_owner_pid", (double)((double)actualOwnerPid));
  o.Set("actual_window_id", (double)((double)(uint32_t)actualWindowId));
  o.Set("surface_kind", Napi::String::New(env, surfaceKind));
  const int32_t before = LiveFrontmostPid();
  if (before >= 1) o.Set("foreground_pid_before", (double)(before));  // [S] 0x122f4
  if (!FreshAXIsTrusted()) {
    o.Set("reason", Napi::String::New(env, "not_trusted"));
    return o;  // [S] 0x1234c
  }
  if (g_focusStealPrevented) {  // [S] 官方 PreventActivation 0xefec 置位字节（本仓既有门控变量）
    o.Set("reason", Napi::String::New(env, "focus_prevented"));
    return o;  // [S] 0x12320-0x12348（PreventActivation 门控字节）
  }
  if (!LivePidMatchesExpectedBundle((int32_t)logicalPid, logicalBundleId) ||
      !LivePidMatchesExpectedBundle((int32_t)actualOwnerPid, actualOwnerBundleId)) {
    o.Set("reason", Napi::String::New(env, "identity_mismatch"));
    return o;  // [S] 0x12430
  }
  AXUIElementRef app = AXUIElementCreateApplication((int32_t)logicalPid);
  if (app == nullptr) {
    o.Set("reason", Napi::String::New(env, "identity_mismatch"));
    return o;  // [S] 0x12468
  }
  const auto deadline700 = std::chrono::steady_clock::now() + std::chrono::nanoseconds(700000000);  // [S] 0x29B92700
  AXUIElementRef surfaceEl = CopyRequestedSurfaceById(app, (uint32_t)presentationWindowId,
                                                        (int32_t)logicalPid, deadline700);
  if (surfaceEl == nullptr) {
    CFRelease(app);
    o.Set("reason", Napi::String::New(env, "presentation_unavailable"));
    return o;  // [S] 0x12484
  }
  std::vector<AxSurfaceSnapshotData> surfaces = CollectRelatedSurfaceSnapshots(
      surfaceEl, (uint32_t)logicalPid, (uint32_t)presentationWindowId, deadline700, nullptr);
  // [S] $_0/$_1 lineage 谓词（0x4262c/0x42724 逐位）
  // [kuaizhao-batch14] lineage 谓词 any_of 化（官方 $_0/$_1 消费沿：
  // std::any_of(surfaces.cbegin(), surfaces.cend(), λ) 两实例——0x4262c/0x42724）
  const bool lineageQuad =
      std::any_of(surfaces.cbegin(), surfaces.cend(), quadMatches);
  const bool hasPanelForPresentation =
      std::any_of(surfaces.cbegin(), surfaces.cend(), panelForPresentation);
  CFRelease(surfaceEl);
  const bool canActivate =
      lineageQuad && (surfaceKind != "attached_dialog" || hasPanelForPresentation);
  if (!canActivate) {
    o.Set("reason", Napi::String::New(env, "lineage_unverified"));
    return o;  // [S] 0x1258c
  }
  // [S] 激活前二次解析+核身（0x124c0-0x1254c）
  AXUIElementRef surfaceEl2 = CopyRequestedSurfaceById(app, (uint32_t)presentationWindowId,
                                                         (int32_t)logicalPid, deadline700);
  AXUIElementRef app2 = nullptr;
  bool verified = false;
  NSRunningApplication *ownerApp = [NSRunningApplication
      runningApplicationWithProcessIdentifier:(int32_t)actualOwnerPid];
  int32_t ownerPid2 = 0;
  uint32_t ownerWin2 = 0;
  if (surfaceEl2 != nullptr &&
      AXUIElementGetPid(surfaceEl2, &ownerPid2) == kAXErrorSuccess && ownerPid2 == (int32_t)actualOwnerPid &&
      _AXUIElementGetWindow(surfaceEl2, &ownerWin2) == kAXErrorSuccess &&
      ownerWin2 == (uint32_t)actualWindowId &&
      ownerApp != nil && !ownerApp.isTerminated) {
    app2 = AXUIElementCreateApplication((int32_t)actualOwnerPid);  // [S] 0x1268c
    verified = app2 != nullptr;
  }
  if (!verified) {
    if (surfaceEl2 != nullptr) CFRelease(surfaceEl2);
    CFRelease(app);
    o.Set("reason", Napi::String::New(env,
        (surfaceEl2 != nullptr && ownerApp != nil && !ownerApp.isTerminated)
            ? "surface_unavailable" : "identity_mismatch"));  // [S] 0x125b0/0x12730 二分
    return o;
  }
  // [S] 前台轮询 ≤30×10ms（0x126a8-0x126d8）
  [(__bridge id)app2 activateWithOptions:2];
  int32_t front = 0;
  bool frontReached = false;
  for (int i = 0; i < 30; i++) {
    front = LiveFrontmostPid();
    if (front == (int32_t)logicalPid) { frontReached = true; break; }
    if (!LivePidMatchesExpectedBundle((int32_t)logicalPid, logicalBundleId)) break;
    usleep(10000);
  }
  bool activatedOk = false;
  if (frontReached) {
    // [S] 焦点动作链（0x1275c-0x127c4）
    AXUIElementPerformAction(surfaceEl2, CFSTR("AXRaise"));
    AXUIElementSetAttributeValue(surfaceEl2, CFSTR("AXMain"), kCFBooleanTrue);
    AXUIElementSetAttributeValue(surfaceEl2, CFSTR("AXFocused"), kCFBooleanTrue);
    AXUIElementSetAttributeValue(app2, CFSTR("AXMainWindow"), surfaceEl2);
    AXUIElementSetAttributeValue(app2, CFSTR("AXFocusedWindow"), surfaceEl2);
    [(__bridge id)app2 activateWithOptions:2];
    // [S] 稳定轮询 ≤30×10ms（0x127c8-0x12898）
    for (int i = 0; i < 30; i++) {
      if (!LivePidMatchesExpectedBundle((int32_t)logicalPid, logicalBundleId) ||
          !LivePidMatchesExpectedBundle((int32_t)actualOwnerPid, actualOwnerBundleId))
        break;  // [S] 双身份失配断定失败
      NSRunningApplication *live = [NSRunningApplication
          runningApplicationWithProcessIdentifier:(int32_t)actualOwnerPid];
      if (live == nil || live.isTerminated) { usleep(10000); continue; }
      const int32_t f2 = LiveFrontmostPid();
      const uint64_t fw = CopyFocusedWindowId(app2);
      bool stable = false;
      if (f2 == (int32_t)logicalPid && live.isActive) {  // [S] csel 门：前台==logicalPid 且 isActive
        if ((fw >> 32) != 0) stable = (uint32_t)fw == (uint32_t)actualWindowId;
        else stable = CopyBoolAttr(surfaceEl2, CFSTR("AXFocused"), false);
      }
      if (stable) { activatedOk = true; front = f2; break; }
      usleep(10000);
    }
  }
  CFRelease(app2);
  CFRelease(surfaceEl2);
  CFRelease(app);
  // [S] 结果序列化（0x128a4-0x12960）
  if (activatedOk) {
    if (front >= 1) o.Set("foreground_pid_after", (double)(front));
    o.Set("focused_window_id", (double)((double)(uint32_t)actualWindowId));
    o.Set("ok", Napi::Boolean::New(env, true));
    o.Set("reason", Napi::String::New(env, "activated"));
  } else {
    if (front >= 1) o.Set("foreground_pid_after", (double)(front));
    o.Set("reason", Napi::String::New(env, "focus_mismatch"));
  }
  return o;
}

// —— 5e displays 枚举（DisplayInfo 契约形状）——
// [批次25 displays25 勘误] 旧稿在函数首有屏录预检门（旧注「[E] denied→[]」）。[S] 官方
// Displays@0x19908 函数体内没有任何权限门：只有 CGGetActiveDisplayList 失败才回空数组。
// [E] lldb 无信任宿主里屏录预检为 denied，官方照常返回两块屏、我方修前返回 []。
Napi::Value Displays(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  uint32_t ids[16] = {0};
  uint32_t count = 0;
  if (CGGetActiveDisplayList(16, ids, &count) != kCGErrorSuccess) return Napi::Array::New(env, 0);
  Napi::Array arr = Napi::Array::New(env, count);
  for (uint32_t i = 0; i < count; i++) {
    CGRect rb = CGDisplayBounds(ids[i]);
    Napi::Object o = Napi::Object::New(env);
    o.Set("id", (double)((double)ids[i]));
    Napi::Array b = Napi::Array::New(env, 4);
    b[(uint32_t)0] = Napi::Number::New(env, rb.origin.x);
    b[(uint32_t)1] = Napi::Number::New(env, rb.origin.y);
    b[(uint32_t)2] = Napi::Number::New(env, rb.size.width);
    b[(uint32_t)3] = Napi::Number::New(env, rb.size.height);
    o.Set("bounds", b);
    o.Set("main", Napi::Boolean::New(env, CGDisplayIsMain(ids[i]) == 1));
    // [S] 官方 0x19e2c-0x19e4c：scale = CGDisplayPixelsWide(id)/bounds.width；width≤0
    // 不除保持 1.0；结果非 >0（含 NaN/Inf）回 1.0（fcsel gt）。[E] 本机 Retina
    // 3024x1964 实测官方=1（PixelsWide 给逻辑宽 1512），旧硬编码 2.0 为 v1 残差格。
    double scale = 1.0;
    if (rb.size.width > 0) scale = (double)CGDisplayPixelsWide(ids[i]) / rb.size.width;
    if (!(scale > 0)) scale = 1.0;
    o.Set("scale_factor", (double)(scale));
    arr[i] = o;
  }
  return arr;
}

// —— 5h pasteboard 提供式粘贴（批次 pasteboard_provided，2026-11-20 实现化：替换
// 同步 TypeError 桩）。官方结构 [S] 符号（ax_native.node strings/symbol 表）：
//   ZCodeCuaPasteDataProvider(:NSObject<NSPasteboardItemDataProvider>，token 属性
//   TQ=uint64、ivar _token、实例方法 pasteboard:item:provideDataForType: 与
//   pasteboardFinishedWithDataProvider:)、ProvidedPasteSession 会话体（注册表
//   unordered_map<uint64_t,shared_ptr<ProvidedPasteSession>>，LookupProvidedPaste(uint64_t)）、
//   ProvidedPasteReadWorker(:Napi::AsyncWorker，Execute/OnOK/OnError)、
//   RestorePasteboardItems(NSPasteboard*,NSArray<NSDictionary<NSString*,NSData*>*>*)。
// 行为形态 [E] 2026-11-20 官方 node 直调探针（垃圾参 TypeError 逐字、合法 token 全流程、
// finish 后剪贴板恢复 begin 前快照——sentinel 实测）。
struct ProvidedPasteSession;  // 完整定义在下方重开的匿名 namespace 内
NSData *ProvidedPasteServeData(uint64_t token, NSString *type);
}  // —— pasteboard 域临时闭合匿名 namespace：ObjC 类与新增头文件须全局作用域，下方重开 ——
#include <atomic>
#include <memory>
#include <thread>
#include <dispatch/dispatch.h>
#include <unistd.h>  // pip-test-hooks：usleep（官方 0x7e3fc）+ getpid（0x7d208）
#include <pthread.h>
#import <AppKit/NSPasteboard.h>
#import <AppKit/NSPasteboardItem.h>

@interface DroraCuaPasteDataProvider : NSObject <NSPasteboardItemDataProvider>
@property (nonatomic, assign) uint64_t token;  // [S] 官方属性编码 TQ,N,V_token（uint64）+ _token ivar
@end
@implementation DroraCuaPasteDataProvider
// [S] 官方实例方法符号逐字：
// -[ZCodeCuaPasteDataProvider pasteboard:item:provideDataForType:]
- (void)pasteboard:(NSPasteboard *)pasteboard item:(NSPasteboardItem *)item
    provideDataForType:(NSPasteboardType)type {
  (void)pasteboard;
  NSData *d = ProvidedPasteServeData(self.token, (NSString *)type);
  if (d != nil) [item setData:d forType:type];
}
// [S] -[ZCodeCuaPasteDataProvider pasteboardFinishedWithDataProvider:]；
// 会话生命周期归 token 注册表管理，此处仅吞通知 [I]
- (void)pasteboardFinishedWithDataProvider:(NSPasteboard *)pasteboard { (void)pasteboard; }
@end

namespace {  // —— 重开匿名 namespace（与本文件上方无名命名空间合并）——

// 会话体：懒提供载荷 + 原剪贴板物化快照 + 读计数/派发标记。注册表只在 JS 线程读写
// （worker_threads 每隔离独立 addon 实例，无跨线程写）[I]。
struct ProvidedPasteSession {
  // [S] 官方会话布局（批次11 B2 定谳 0x232e8-0x23304）：+0x0=type→NSData 字典
  // （storeStrong——begin 期 dataUsingEncoding:NSUTF8 一次性编码入库）、+0x8=
  // types=[dict allKeys]（供 setDataProvider:forTypes: 0x4f950）。text 原串
  // 不再单独保存（供数=按请求类型查字典，String/HTML/md 三键同值=UTF8 原文，
  // 与旧按次重编码逐字节等价）。
  NSDictionary<NSString *, NSData *> *dataMap = nil;
  NSArray<NSString *> *types = nil;  // [E] text→[String]；html→[String,HTML]（allKeys 序与 item.types 转储同序）
  NSArray<NSDictionary<NSString *, NSData *> *> *savedItems = nil;  // begin 前剪贴板物化快照
  DroraCuaPasteDataProvider *provider = nil;
  NSInteger changeCountBaseline = 0;             // 写入后 changeCount（超时分支对照 [I]）
  std::chrono::steady_clock::time_point beginAt{};
  std::atomic<uint32_t> readsTotal{0};           // provideDataForType 累计计数
  uint32_t readsBeforeDispatch = 0;              // markDispatched 时刻 readsTotal 快照 [E]
  std::atomic<bool> dispatched{false};
  std::atomic<bool> awaitedOnce{false};          // 已成功等待过的会话再 await → changed [E]
  ~ProvidedPasteSession() {  // 本文件 MRC（binding.gyp 未开 ARC）：注册表/会话持有 +1（CFRetain）
    if (dataMap) CFRelease((CFTypeRef)dataMap);
    if (types) CFRelease((CFTypeRef)types);
    if (savedItems) CFRelease((CFTypeRef)savedItems);
    if (provider) CFRelease((CFTypeRef)provider);
  }
};
static std::unordered_map<uint64_t, std::shared_ptr<ProvidedPasteSession>> g_providedPastes;
static uint64_t g_pasteToken = 0;  // [E] token 从 1 递增（官方进程首调 token:1，uint64 [S]）
__attribute__((used))  // [b21-f3-A1] 官方 __ZN12_GLOBAL__N_119LookupProvidedPasteEy@0x1b80 t 发射（-Os 全内联消除→used 保留定义；四消费点 ProvidedPasteServeData/Begin/Finish/Cancel 调用文本零改动，零行为差）
static std::shared_ptr<ProvidedPasteSession> LookupProvidedPaste(uint64_t token) {
  // [S] 官方同名义符号 __ZN12_GLOBAL__N_119LookupProvidedPasteEy
  auto it = g_providedPastes.find(token);
  return it == g_providedPastes.end() ? nullptr : it->second;
}
NSData *ProvidedPasteServeData(uint64_t token, NSString *type) {
  // 主线程回调（剪贴板服务拉取懒数据）：计读并按请求类型查 begin 期字典
  // （[S] 官方 provideDataForType → 会话 +0x0 字典查找；入库数据=dataUsingEncoding:
  // NSUTF8StringEncoding 0x231e8 一次性编码，String/HTML/md 三键同值=原文 UTF8
  // 字节——[E] html 模式 string 类型回原文实测由该结构天然承载）。
  auto s = LookupProvidedPaste(token);
  if (s == nullptr) return nil;
  s->readsTotal.fetch_add(1, std::memory_order_relaxed);
  return s->dataMap[type];
}
template <typename F> static void RunOnMainThreadSync(F &&f) {
  // [S] 官方 BeginProvidedPaste/finish 的 block_invoke 均经 RunOnMainThreadSync 走主队列；
  // 本函数只在 JS 线程调用（bare node 主线程即 JS 线程 → 内联执行，官方 begin 同样可用 [E]）。
  if ([NSThread isMainThread]) { f(); return; }
  dispatch_sync(dispatch_get_main_queue(), ^{ f(); });
}
static bool ProbeMainPumped(double waitMs) {
  // 主队列可泵性探测（限时等待，只测可达性、不承担剪贴板读取）。pumped 宿主（Electron
  // 主进程等）→ true；bare node 主线程不泵主队列 → 恒 false。[E] 官方 bare node 探针：
  // await(400,100) 在 ~406ms settle 为 pasteboard_read_timed_out——worker 的超时判定不依赖
  // 主线程；而 pumped 宿主里读晚于 timeoutMs 到达仍成功（P1：deadline 800ms、读 1132ms、
  // holdMs 1332=读+grace）→ 官方在可观测（pumped）环境挂起墙钟超时。[I] 按两族证据推断。
  if ([NSThread isMainThread]) return true;
  auto flag = std::make_shared<bool>(false);
  std::shared_ptr<bool> keeper = flag;  // block 捕 shared_ptr 副本：晚到执行亦安全
  dispatch_async(dispatch_get_main_queue(), ^{ *keeper = true; });
  const auto deadline = std::chrono::steady_clock::now() +
                        std::chrono::microseconds((int64_t)(waitMs * 1000.0));
  while (std::chrono::steady_clock::now() < deadline) {
    if (*flag) return true;
    std::this_thread::sleep_for(std::chrono::milliseconds(2));
  }
  return *flag;
}
static void RestorePasteboardItems(NSPasteboard *pb,
                                   NSArray<NSDictionary<NSString *, NSData *> *> *items) {
  // [S] 官方同名义符号 RestorePasteboardItems；
  // [E] finish 后实测剪贴板恢复 begin 前内容（ORIG-SENTINEL 复现验证）
  if (items == nil || items.count == 0) { [pb clearContents]; return; }
  NSMutableArray *objs = [NSMutableArray arrayWithCapacity:items.count];
  for (NSDictionary<NSString *, NSData *> *d in items) {
    NSPasteboardItem *it = [[NSPasteboardItem alloc] init];
    for (NSString *t in d) [it setData:d[t] forType:(NSPasteboardType)t];
    [objs addObject:it];
  }
  [pb clearContents];
  [pb writeObjects:objs];
}
// [S] 官方 __ZN12_GLOBAL__N_123ProvidedPasteReadWorker（Napi::AsyncWorker 子类：
// Execute/OnOK/OnError/Resolve block_invoke 证明主队列等待语义）
class ProvidedPasteReadWorker : public Napi::AsyncWorker {
 public:
  ProvidedPasteReadWorker(Napi::Env env, std::shared_ptr<ProvidedPasteSession> session)
      : Napi::AsyncWorker(env), deferred_(Napi::Promise::Deferred::New(env)),
        session_(std::move(session)) {}
  Napi::Promise Promise() const { return deferred_.Promise(); }
  double timeoutMs_ = 5000;  // [I] 缺省值（官方默认未证，探针均显式传参）
  double graceMs_ = 250;     // [I] 同上
  void Execute() override {
    readsBase_ = session_->readsTotal.load();
    if (session_->awaitedOnce.exchange(true)) {
      // [E] 已等待会话的复等待（2026-11-20 官方双 await 实测）：
      // {ok:false,reads:0,readsBeforeDispatch:N,holdMs:0,error:"pasteboard_changed_during_paste"}
      readsBeforeDispatch_ = session_->readsBeforeDispatch;
      error_ = "pasteboard_changed_during_paste";
      return;
    }
    bool readSeen = false;
    bool mainPumped = false;  // 一旦探测到主队列可泵即挂起墙钟超时（见 ProbeMainPumped）
    std::chrono::steady_clock::time_point lastRead{};
    uint32_t lastCount = readsBase_;
    const auto start = std::chrono::steady_clock::now();
    for (;;) {
      if (!mainPumped && ProbeMainPumped(25)) mainPumped = true;
      // changeCount 直读（NSPasteboard 线程安全）——worker 不经主队列即可观测，
      // bare node 也能在 timeoutMs 内 settle（官方 406ms 形态 [E]）
      const NSInteger cc = [NSPasteboard generalPasteboard].changeCount;
      const auto now = std::chrono::steady_clock::now();
      const double el = std::chrono::duration<double, std::milli>(now - start).count();
      const uint32_t r = session_->readsTotal.load();
      if (r > lastCount) { lastCount = r; lastRead = now; readSeen = true; }
      if (readSeen &&
          el >= std::chrono::duration<double, std::milli>(lastRead - start).count() + graceMs_) {
        // [E] 读到达且 grace 内无新读 →
        // {ok:true,reads:Δ,readsBeforeDispatch:D,holdMs:H,error:null}（键序即官方 JSON 序；
        // holdMs≈读到达+grace——官方 P1/P2/P3/P5 实测一致）
        ok_ = true;
        reads_ = lastCount - readsBase_;
        readsBeforeDispatch_ = session_->readsBeforeDispatch;
        holdMs_ = el;
        return;
      }
      if (!readSeen && !mainPumped && el >= timeoutMs_) {
        // [E] bare node（主队列不可泵）超时：~timeoutMs 即 settle（官方 406ms，不加 grace）；
        // 错误选择 [I]：changeCount 已偏离基线优先报 changed，否则 read_timed_out
        readsBeforeDispatch_ = session_->readsBeforeDispatch;
        error_ = (cc != session_->changeCountBaseline) ? "pasteboard_changed_during_paste"
                                                       : "pasteboard_read_timed_out";
        return;
      }
      std::this_thread::sleep_for(std::chrono::milliseconds(15));
    }
  }
  // [S][gongren-batch14] 官方分解（0x50574/0x505a4）：OnOK 与 OnError 均尾跳
  // ProvidedPasteReadWorker::Resolve()（单点 settle 面，OnOK/OnError 同一收敛口
  // ——旧稿 OnError 走 reject，官方两路皆 resolve；本仓 Execute 从不 SetError，
  // OnError 不可达=值面无差）。Resolve=序列化+settle（0x50614：ok@+0x98 →
  // reads@+0x9c → …键序 ok,reads,readsBeforeDispatch,holdMs,error）。
  void OnOK() override { Resolve(); }
  void OnError(const Napi::Error &e) override { Resolve(); }
  void Resolve() { deferred_.Resolve(BuildResult(Env())); }

 private:
  Napi::Object BuildResult(Napi::Env env) const {
    // [E] 键序=官方 JSON 序即插入序：ok, reads, readsBeforeDispatch, holdMs, error
    Napi::Object o = Napi::Object::New(env);
    o.Set("ok", Napi::Boolean::New(env, ok_));
    o.Set("reads", (double)((double)reads_));
    o.Set("readsBeforeDispatch", (double)((double)readsBeforeDispatch_));
    o.Set("holdMs", (double)(holdMs_));
    o.Set("error", ok_ ? env.Null() : Napi::String::New(env, error_));
    return o;
  }
  Napi::Promise::Deferred deferred_;
  std::shared_ptr<ProvidedPasteSession> session_;
  bool ok_ = false;
  uint32_t reads_ = 0, readsBeforeDispatch_ = 0, readsBase_ = 0;
  double holdMs_ = 0;
  std::string error_;
};
Napi::Value PasteboardBeginProvidedPaste(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  // [S] TypeError 文案逐字；[E] 缺参/单参/任一非串均抛同一条（含 null）
  if (!IsArgString(info, 0) || !IsArgString(info, 1)) {
    Napi::TypeError::New(env, "pasteboardBeginProvidedPaste(text, format) expects two strings")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  const std::string text = info[0].As<Napi::String>().Utf8Value();
  const std::string fmt = info[1].As<Napi::String>().Utf8Value();
  // [S] 0x23060-0x230c8 合法格式集三枚（std::string 逐字符立即数比对）：
  // "text"（4 字符 0x6574/0x7478）、"html"（4 字符 0x7468/0x6c6d）、"md"
  // （2 字符 0x646d）——md → net.daringfireball.markdown UTI（cfstring
  // 0xb5b38，块内 0x232b8 入库）。批次10 探针只测过 "markdown"/"xxx"
  // （均 unsupported_format [E] 同），"md" 系盲区——旧实现误拒（真行为缺失，
  // 本批收口）；其余串 unsupported_format，失败不触碰剪贴板。
  const bool fmtText = (fmt == "text");
  const bool fmtHtml = (fmt == "html");
  const bool fmtMd = (fmt == "md");
  // [bibao-batch17] 官方 λ 序：$_0=RunOnMainThreadSync 写块载体（先定义后调用）
  // /$_1=结果构造 makeResult——引用捕获需名字先可见，状态变量前置声明（官方
  // 源码形；nil/0 初值在格式门前无 API 调用=行为时点不变）。
  NSString *textStr = nil;
  NSData *data = nil;
  NSMutableDictionary<NSString *, NSData *> *dataMap = nil;
  NSArray<NSString *> *types = nil;
  std::shared_ptr<ProvidedPasteSession> session;
  uint64_t token = 0;
  bool written = false;
  // [bibao-batch17] λ $_0（RunOnMainThreadSync 载体，体=原内联块逐字，捕获 [&] 同）。
  auto writeBlock = [&]() {
    NSPasteboard *pb = [NSPasteboard generalPasteboard];
    // [E] finish/失败恢复原内容：先物化保存现 items（[S] savedItems 形状
    // NSArray<NSDictionary<NSString*,NSData*>*>——RestorePasteboardItems 签名；
    // 官方写块内逐 item dataForType 收集 0x4f76c-0x4f8c8 同构）
    NSMutableArray<NSDictionary<NSString *, NSData *> *> *saved = [NSMutableArray array];
    for (NSPasteboardItem *it in pb.pasteboardItems) {
      NSMutableDictionary<NSString *, NSData *> *d = [NSMutableDictionary dictionary];
      for (NSString *t in it.types) {
        NSData *x = [it dataForType:(NSPasteboardType)t];
        if (x != nil) d[t] = x;
      }
      [saved addObject:d];
    }
    session->savedItems = saved;
    CFRetain((CFTypeRef)saved);
    // [S] objc_msgSend 选择器：clearContents/setDataProvider:forTypes:/writeObjects
    // （官方逐字）。[S] 0x4f950 setDataProvider 返回 BOOL 官方检查（0x4f954 cbz →
    // 0x4f9d4 失败尾）；writeObjects 同检（0x4f984→0x4f994 cbz）——失败路径
    // 0x4f9d4-0x4f9f4 RestorePasteboardItems 恢复 begin 前内容。
    [pb clearContents];
    NSPasteboardItem *item = [[NSPasteboardItem alloc] init];
    DroraCuaPasteDataProvider *prov = [[DroraCuaPasteDataProvider alloc] init];
    prov.token = token;
    if ([item setDataProvider:prov forTypes:types] != NO &&
        [pb writeObjects:@[item]] != NO) {
      session->provider = prov;  // item 保留 provider；本会话持自己的 +1
      session->changeCountBaseline = pb.changeCount;  // [S] 0x4f9b4
      written = true;
    } else {
      // [shouwei20] ARC：失败路径 prov 局部强引用作用域尾释放（原 [prov release]）
      RestorePasteboardItems(pb, saved);  // [S] 0x4f9f4
    }
  };
  // [bibao-batch17] 官方 λ $_1clEbPKcy@0x4f2a0（848B 独立发射；调用点
  // 0x230e0 (false,"unsupported_format",0)/0x23364 (false,"pasteboard_write_failed",0)/
  // 0x238e0 (true,nullptr,token)/0x239ec (false,"pasteboard_write_failed",0)）——
  // 键序 ok,error,token（napi_create_object+set_named_property 0x4f2d8-0x4f4f4 实录；
  // error 三元 error?String:Null）。行为面=原内联构造逐字（键序/键值/null 形态不变）。
  auto makeResult = [&info](bool ok, const char *error, unsigned long long token)
      __attribute__((noinline)) -> Napi::Value {
    Napi::Env env = info.Env();
    Napi::Object o = Napi::Object::New(env);
    o.Set("ok", Napi::Boolean::New(env, ok));
    o.Set("error", error != nullptr ? (Napi::Value)Napi::String::New(env, error)
                                    : (Napi::Value)env.Null());
    o.Set("token", (double)token);
    return o;
  };
  // [E] 失败形态 {ok:false,error:…,token:0}（键序 ok,error,token）
  if (!fmtText && !fmtHtml && !fmtMd) {
    return makeResult(false, "unsupported_format", 0);  // [S] 调用点 0x230e0
  }
  // [S] 会话构建（官方在调用线程内联完成，0x231a8-0x2330c）：文本 →
  // [NSString stringWithUTF8String:]（0x231cc）→ [str dataUsingEncoding:4]
  // （=NSUTF8StringEncoding，0x231e8——A3 移交登记的 dataUsingEncoding 消费点）
  // 一次性编码 → NSMutableDictionary（0x23204）入库 NSPasteboardTypeString
  // （0x23224）；html 追加 NSPasteboardTypeHTML（0x3284）、md 追加
  // net.daringfireball.markdown（0x32b8）→ types=[dict allKeys]（0x232ec-0x23304
  // ——A3 移交登记的 allKeys 消费点）。nil 链任一失败 → pasteboard_write_failed
  // （0x231dc/0x231f8 → 0x23350）。
  textStr = [NSString stringWithUTF8String:text.c_str()];
  data = textStr != nil ? [textStr dataUsingEncoding:NSUTF8StringEncoding] : nil;
  if (data != nil) {
    dataMap = [NSMutableDictionary dictionary];  // [S] 0x23204
    dataMap[NSPasteboardTypeString] = data;      // [S] 0x23224
    if (fmtHtml) {
      dataMap[NSPasteboardTypeHTML] = data;      // [S] 0x3284
    } else if (fmtMd) {
      dataMap[@"net.daringfireball.markdown"] = data;  // [S] 0x32b8（cfstring 0xb5b38）
    }
    types = [dataMap allKeys];                   // [S] 0x232ec（[E] text→[String]、
    // html→[String,HTML] 与官方 item.types 转储同序——同键同 Foundation allKeys）
  }
  if (dataMap == nil) {
    return makeResult(false, "pasteboard_write_failed", 0);  // [S] 调用点 0x23364
  }
  session = std::make_shared<ProvidedPasteSession>();
  session->beginAt = std::chrono::steady_clock::now();
  token = ++g_pasteToken;  // [S] 0x2318c-0x231a4 计数器互斥自增（成功路径才烧号=原时点）
  session->dataMap = dataMap;  // [S] 会话 +0x0 字典（storeStrong 0x232e8）
  CFRetain((CFTypeRef)dataMap);
  session->types = types;
  CFRetain((CFTypeRef)types);
  // [S] 注册表先登记（0x23318-0x237c4）再写剪贴板（0x237d0+ 写块）——写块内
  // 剪贴板服务首轮拉取即可命中会话；写失败回滚（注销 0x238f0+ + 恢复原内容）。
  g_providedPastes[token] = session;
  RunOnMainThreadSync(std::move(writeBlock));  // [b22d1-D] 官方按值形 IZ（旧 lvalue 传参=IRZ 引用形名面差；写后无第二引用点，move 语义零行为差）
  if (!written) {
    // [S] pasteboard_write_failed：注册表注销（0x238f0+）+ 结果对象（0x238e0）
    g_providedPastes.erase(token);
    return makeResult(false, "pasteboard_write_failed", 0);  // [S] 调用点 0x239ec
  }
  return makeResult(true, nullptr, (unsigned long long)token);  // [S] 调用点 0x238e0
  // [E] {ok:true,error:null,token:N}（键序不变）
}
Napi::Value PasteboardFinishProvidedPaste(const Napi::CallbackInfo &info) {
  // [S] TypeError 文案逐字；[E] 非数字抛；任意数字恒 true——finish(999)/finish(0)/
  // finish(-1)/finish(1.7) 全 true（官方探针）；有效会话额外恢复原剪贴板并注销 token
  if (info.Length() < 1 || !info[0].IsNumber()) {
    Napi::TypeError::New(info.Env(), "pasteboardFinishProvidedPaste(token) expects a token")
        .ThrowAsJavaScriptException();
    return info.Env().Undefined();
  }
  const uint64_t token = (uint64_t)info[0].As<Napi::Number>().Int64Value();
  auto session = LookupProvidedPaste(token);
  if (session != nullptr) {
    NSArray<NSDictionary<NSString *, NSData *> *> *saved = session->savedItems;
    RunOnMainThreadSync([&] {
      RestorePasteboardItems([NSPasteboard generalPasteboard], saved);  // [E] 恢复 begin 前内容
    });
    g_providedPastes.erase(token);  // 之后同 token 的 await/mark → unknown_paste_token/false [E]
  }
  return Napi::Boolean::New(info.Env(), true);
}
Napi::Value PasteboardMarkProvidedPasteDispatched(const Napi::CallbackInfo &info) {
  // [S] TypeError 文案逐字；[E] 非数字抛；有效 token→true（幂等，重复 mark 仍 true）；
  // 未知/已 finish 的数字 token→false（不抛）
  if (info.Length() < 1 || !info[0].IsNumber()) {
    Napi::TypeError::New(info.Env(), "pasteboardMarkProvidedPasteDispatched(token) expects a token")
        .ThrowAsJavaScriptException();
    return info.Env().Undefined();
  }
  const uint64_t token = (uint64_t)info[0].As<Napi::Number>().Int64Value();
  auto session = LookupProvidedPaste(token);
  if (session == nullptr) return Napi::Boolean::New(info.Env(), false);
  // [E] readsBeforeDispatch=mark 时刻累计读数（mark 先于读 → 0；读后 mark → 读数）
  session->readsBeforeDispatch = session->readsTotal.load();
  session->dispatched.store(true);
  return Napi::Boolean::New(info.Env(), true);
}
Napi::Value PasteboardAwaitProvidedRead(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  // [S] TypeError 文案逐字；[E] 非数字 token 抛（含字符串）；数字 token 一律返回
  // Promise（resolve 不 reject——含错误态）
  if (info.Length() < 1 || !info[0].IsNumber()) {
    Napi::TypeError::New(env, "pasteboardAwaitProvidedRead(token, timeoutMs, graceMs) expects a token")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  const uint64_t token = (uint64_t)info[0].As<Napi::Number>().Int64Value();
  double timeoutMs = 5000, graceMs = 250;  // [I] 缺省（官方默认未证，探针均显式传参）
  if (info.Length() > 1 && info[1].IsNumber()) timeoutMs = info[1].As<Napi::Number>().DoubleValue();
  if (info.Length() > 2 && info[2].IsNumber()) graceMs = info[2].As<Napi::Number>().DoubleValue();
  Napi::Promise::Deferred deferred = Napi::Promise::Deferred::New(env);
  auto session = LookupProvidedPaste(token);
  if (session == nullptr) {
    // [E] 立即 resolve（不经 worker、无需主队列——bare node 无泵亦即时返回）：
    // {ok:false,reads:0,readsBeforeDispatch:0,holdMs:0,error:"unknown_paste_token"}
    Napi::Object o = Napi::Object::New(env);
    o.Set("ok", Napi::Boolean::New(env, false));
    o.Set("reads", (double)(0));
    o.Set("readsBeforeDispatch", (double)(0));
    o.Set("holdMs", (double)(0));
    o.Set("error", Napi::String::New(env, "unknown_paste_token"));
    deferred.Resolve(o);
    return deferred.Promise();
  }
  // [S] ProvidedPasteReadWorker(Napi::AsyncWorker) 驱动等待；[E] bare node 主线程不泵
  // 主队列时与官方同样不 settle（官方 realflow 探针同环境挂起复现）
  auto *worker = new ProvidedPasteReadWorker(env, std::move(session));
  worker->timeoutMs_ = timeoutMs;
  worker->graceMs_ = graceMs;
  worker->Queue();
  return worker->Promise();
}

// —— 杂项族 ——
Napi::Value PromptTrust(const Napi::CallbackInfo &info) {
  // 生产语义=打开辅助功能系统设置；返回当前信任态。[E] 探针环境 → true
  NSURL *url = [NSURL URLWithString:
      @"x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility"];
  [[NSWorkspace sharedWorkspace] openURL:url];
  return Napi::Boolean::New(info.Env(), AXIsProcessTrustedWithOptions(nullptr));
}
Napi::Value RequestScreenCaptureAccess(const Napi::CallbackInfo &info) {
  (void)info;
  // [S] 0x18d38-0x18d6c dlsym 软链（字面量 "CGRequestScreenCaptureAccess" 0xab56e）
  static bool (*fn)(bool) = nullptr;
  static std::once_flag once;
  std::call_once(once, [] {
    fn = reinterpret_cast<bool (*)(bool)>(
        dlsym(RTLD_DEFAULT, "CGRequestScreenCaptureAccess"));
  });
  if (fn != nullptr) fn(false);  // [I] 生产触发系统请求流
  return Napi::Boolean::New(info.Env(), true);  // [E]
}
Napi::Value ReadTccDbGranted(const Napi::CallbackInfo &info) {
  // TCC.db 直读（2026-11-20 实现化，替换 CGPreflightScreenCaptureAccess 桩——该桩把
  // 调用方进程（如 Terminal）自身的屏录授权当结果返回，与官方"查指定 (service,client)
  // 的 TCC 记录"语义不同）。官方形态 [S]/[E]（反汇编 0x18db0-0x1954c + node 直调实测）：
  //   readTccDbGranted(service, client)：argc<2 或任一参数非 string → 不抛 TypeError、
  //   直接 false（0x18dd0 cmp #0x2 / napi_typeof==4 逐参校验，失败统一 get_boolean(0)）；
  //   [E] 实测 no-args/number/null/undefined/单参 → 全部 false，无一抛错。
  //   库解析：dlopen("/usr/lib/libsqlite3.dylib") + dlsym 七符号
  //   open_v2/prepare_v2/bind_text/step/column_int/finalize/close，任一缺失 → false
  //   （[S] strings 0xab597 起；[E] 0x19118-0x1914c 逐指针判空）。
  //   查询序：先用户库 getenv("HOME")（NULL→""，0x19150-0x19168 csel 空串兜底）+
  //   "/Library/Application Support/com.apple.TCC/TCC.db"，未 granted 再查系统库同后缀
  //   绝对路径（0x193f0 直接以该字面量为路径）；两库同跑官方 SQL
  //   "SELECT auth_value FROM access WHERE service=?1 AND client=?2 AND auth_value=2
  //    LIMIT 1"，bind_text(?1=service, ?2=client)，granted ⇔ step()==100(SQLITE_ROW)
  //   （0x193b8 cmp #0x64 cset eq）；denied 记录(auth_value=0) 被 WHERE 过滤不命中 →
  //   false [E]（wpsoffice 探针）。column_int 官方虽 dlsym 但结果不参与判定。
  //   无 CGPreflight 回落——本函数反汇编无任何 CG 调用，任何失败即 false（官方在无
  //   Helper 授权环境实测返回 false）。JS 调用方语义=client 传 Helper 自身 bundle id
  //   [I]（域注意事项：官方 addon 内嵌 sqlite 即为查 Helper 自身授权）。
  Napi::Env env = info.Env();
  if (info.Length() < 2 || !info[0].IsString() || !info[1].IsString()) {
    return Napi::Boolean::New(env, false);
  }
  const std::string service = info[0].As<Napi::String>().Utf8Value();
  const std::string client = info[1].As<Napi::String>().Utf8Value();
  // [S] 官方 sqlite3 符号族（strings 逐字），dlsym 弱解析等价官方 0xbbf18 起指针表。
  // 函数局部 static 缓存：并发竞争写入同值无害（dlopen/dlsym 幂等且线程安全）。
  struct TccSqlite {
    void *lib;
    int (*open_v2)(const char *, void **, int, const char *);
    int (*prepare_v2)(void *, const char *, int, void **, const char **);
    int (*bind_text)(void *, int, const char *, int, void (*)(void *));
    int (*step)(void *);
    int (*column_int)(void *, int);
    int (*finalize)(void *);
    int (*close)(void *);
  };
  static TccSqlite s{};
  if (s.lib == nullptr) {
    TccSqlite t{};
    t.lib = dlopen("/usr/lib/libsqlite3.dylib", RTLD_LAZY | RTLD_LOCAL);
    if (t.lib != nullptr) {
      t.open_v2 = (int (*)(const char *, void **, int, const char *))dlsym(t.lib, "sqlite3_open_v2");
      t.prepare_v2 = (int (*)(void *, const char *, int, void **, const char **))dlsym(t.lib, "sqlite3_prepare_v2");
      t.bind_text = (int (*)(void *, int, const char *, int, void (*)(void *)))dlsym(t.lib, "sqlite3_bind_text");
      t.step = (int (*)(void *))dlsym(t.lib, "sqlite3_step");
      t.column_int = (int (*)(void *, int))dlsym(t.lib, "sqlite3_column_int");
      t.finalize = (int (*)(void *))dlsym(t.lib, "sqlite3_finalize");
      t.close = (int (*)(void *))dlsym(t.lib, "sqlite3_close");
    }
    if (t.lib == nullptr || t.open_v2 == nullptr || t.prepare_v2 == nullptr ||
        t.bind_text == nullptr || t.step == nullptr || t.column_int == nullptr ||
        t.finalize == nullptr || t.close == nullptr) {
      return Napi::Boolean::New(env, false);  // [E] 解析失败 → false，不回落不缓存
    }
    s = t;
  }
  // 单库查询：open 失败（含库文件缺失/不可读）→ false；prepare 失败 → false；
  // step 命中行（WHERE 已限定 auth_value=2）→ true。bind 返回值官方不检查，同款忽略。
  auto queryGranted = [&](const char *path) -> bool {
    void *db = nullptr;
    if (s.open_v2(path, &db, 1 /*SQLITE_OPEN_READONLY（官方 0x192ec mov w2,#1）*/,
                  nullptr) != 0 || db == nullptr) {
      if (db != nullptr) s.close(db);
      return false;
    }
    bool granted = false;
    void *stmt = nullptr;
    if (s.prepare_v2(db, "SELECT auth_value FROM access WHERE service=?1 AND client=?2 AND auth_value=2 LIMIT 1",
                     -1, &stmt, nullptr) == 0 && stmt != nullptr) {
      s.bind_text(stmt, 1, service.c_str(), -1, nullptr);
      s.bind_text(stmt, 2, client.c_str(), -1, nullptr);
      granted = (s.step(stmt) == 100 /*SQLITE_ROW（官方 0x193b8 cmp #0x64）*/);
      s.finalize(stmt);
    }
    s.close(db);
    return granted;
  };
  const char *home = getenv("HOME");
  const std::string userDb =
      std::string(home != nullptr ? home : "") + "/Library/Application Support/com.apple.TCC/TCC.db";
  bool granted = queryGranted(userDb.c_str());
  if (!granted) granted = queryGranted("/Library/Application Support/com.apple.TCC/TCC.db");
  return Napi::Boolean::New(env, granted);
}
Napi::Value AckCaptureEpoch(const Napi::CallbackInfo &info) {
  // 官方 AckCaptureEpoch 参数域 [S]（0xc548-0xc978 反汇编，2026-11-20）：Length≥2 且
  // arg0/arg1 均 napi_number 否则 false（不抛）；pid 有限、∈(0, INT32_MAX]（0x41DF_
  // FFFFFFC00000=2147483647.0）、整值（frintz==x）；epoch 有限、∈(0, 2^53-1]
  // （0x433FFFFFFFFFFFFF）、整值；fcvtzs/fcvtzu 截断后 MarkCaptureEpochDelivered。
  if (info.Length() < 2 || !info[0].IsNumber() || !info[1].IsNumber()) {
    return Napi::Boolean::New(info.Env(), false);
  }
  const double pidD = info[0].As<Napi::Number>().DoubleValue();
  const double epD = info[1].As<Napi::Number>().DoubleValue();
  if (!std::isfinite(pidD) || pidD <= 0 || pidD > 2147483647.0 || std::trunc(pidD) != pidD)
    return Napi::Boolean::New(info.Env(), false);
  if (!std::isfinite(epD) || epD <= 0 || epD > 9007199254740991.0 || std::trunc(epD) != epD)
    return Napi::Boolean::New(info.Env(), false);
  return Napi::Boolean::New(info.Env(), MarkCaptureEpochDelivered((int32_t)pidD, (uint64_t)epD));
}
Napi::Value ReleaseCaptureEpoch(const Napi::CallbackInfo &info) {
  // 官方 ReleaseCaptureEpoch 与 ack 完全同参数域（[S] 0xca34-0xce60 同校验链常量逐同），
  // 但返回值不同：ack 透传 MarkCaptureEpochDelivered 布尔（0xc96c mov x1,x0），release
  // 调 DiscardCaptureEpoch 后恒 mov w1,#1（0xce5c）——参数合法即恒 true，无论是否
  // 真有可弃置项（[E] 无任何 capture 的进程 release(999999999,1) → true；
  // release(2147483647,1) → true；非法参数（pid 0/负/非整等）才 false）。
  if (info.Length() < 2 || !info[0].IsNumber() || !info[1].IsNumber()) {
    return Napi::Boolean::New(info.Env(), false);
  }
  const double pidD = info[0].As<Napi::Number>().DoubleValue();
  const double epD = info[1].As<Napi::Number>().DoubleValue();
  if (!std::isfinite(pidD) || pidD <= 0 || pidD > 2147483647.0 || std::trunc(pidD) != pidD)
    return Napi::Boolean::New(info.Env(), false);
  if (!std::isfinite(epD) || epD <= 0 || epD > 9007199254740991.0 || std::trunc(epD) != epD)
    return Napi::Boolean::New(info.Env(), false);
  DiscardCaptureEpoch((int32_t)pidD, (uint64_t)epD);  // 状态面照做（已发窗口+delivered 移除）
  return Napi::Boolean::New(info.Env(), true);  // [S]+[E] 返回面恒 true
}
// 【整合修订 2026-11-20】原批次 helper-identity-signing P7 的 IsCuaHelperGhostOverlay
// 重复定义已摘除：批次 dialog-surfaces（合入序在后）已按同一官方符号 0x8fd78
// （__ZN12_GLOBAL__N_123IsCuaHelperGhostOverlayEiiib）落地带消费方接线的定义
// （CopyInteractiveWindowsAtPoint 0x77888 调用点），且其复核修正了本批 P7 的两处
// 读法——①路径 B dev 证书串校验为不可达死码（0x8ffd4-0x8ffd8 到达条件与既有
// b.ne 矛盾，不复刻）；②bundle 双名单用官方串逐字（dev.zcode.cua-helper/.dev
// [S] cfstring 0xb6198/0xb61b8），不做运行时 Drora 串映射。保留两定义会构成
// 重定义编译错误。
// 【批次 deadcode-review 终判修订（2026-11-21）】上「①」读法已被复核推翻：路径
// B 经 0x90108 tbz 活边可达（死边终版集合仅 0x8ffd8/0x90120 两个 getpid==pid
// 二查 b.eq），dev 证书串回退校验已按官方 0x90114-0x9021c 逐块回补复刻（见
// IsCuaHelperGhostOverlay 路径 B 段与 batches/deadcode-review.md §2/§3）；
// 「②」（bundle 双名单官方串逐字）维持。
Napi::Value InspectPngContent(const Napi::CallbackInfo &info) {
  // —— misc-review 批（2026-11-20）全量实现，替换 null 桩 ——
  // [S] 官方 InspectPngContent@0x8fe4 反汇编：TypedArray 门（napi_is_typedarray，
  // 0x903c；非 TA/缺参→null）；类型须 uint8(1)/uint16(2)（0x9218 sub#1+cmp#2+b.hs）；
  // 元素数∈[33,0x4000000]（0x9228-0x9238 负偏移窗 (len-0x4000001) vs -0x3ffffe1 无符号
  // 比较：len≤32 或 ≥0x4000001→null）→ CFDataCreate→CGImageSourceCreateWithData
  // （0x93ec，null→null）→ CGImageSourceGetType 须==public.png（0x94bc-0x94d0 CFEqual，
  // 非 PNG 图像→null）→ GetCount==1（0x94d8）→ CopyPropertiesAtIndex 取
  // kCGImagePropertyPixelWidth/Height（CopyDictionaryInt64，0x9500-0x9530；失败或
  // w/h∉[1,0x20001)→null）→ w>(0x4000000/h)→null（0x956c udiv 整除比较，像素量上限）
  // → 缩略图 options 4 键（Always=true/MaxPixelSize=64(SInt64)/WithTransform=true/
  // ShouldCacheImmediately=true，0x9588-0x9614）→ CreateThumbnailAtIndex（null→null）
  // → 缩略图 W/H∉[1,64]→null（0x9698/0x96a8 cmn 窗检查）→ RGBA8888 位图（0x4001=
  // 32Big|PremultipliedLast，bpr=W*4，0x96c0-0x96f4）+ BlendMode Copy(0x11)（0x970c）
  // + 插值 Low(1)（0x9718）直接渲染进缓冲采样。
  // 逐像素（0x9838-0x98e8）：A<16 跳过；反预乘 c'=(c*255+A/2)/A（udiv 链 0x9854-0x9868）
  // 再 min(c',255)（0x986c csel）；色桶 key=r5g5b5（(r<<7)&0x7c00|(g>>3)<<5|(b>>3)，
  // 0x98b0-0x98bc）入 unordered_map<uint16,uint32>；min/max 逐通道（初值 255/0，仅可见
  // 像素）；distinct=size、dominant=最大桶（csinc 链 0x9820-0x9828）。
  // 结果 11 键（官方 Set 顺序 0x994c-0x9adc）：width/height(double)、sampleWidth/
  // sampleHeight(double)、sampledPixelCount(double)、visiblePixelCount(uint)、
  // distinctColorBucketCount(double=size_t→f64)、dominantColorPixelCount(uint)、
  // maxChannelRange(uint；visible==0→0)、minVisibleChannel/maxVisibleChannel(double；
  // visible==0→0)。
  // [E] 2026-11-20 官方 node 直调探针（自建测试图，misc-review.md 附全量）：
  // red1x1{1,1,1,1,1,1,1,0,0,255} / transparent{visible:0,dominant:0,...0} /
  // alpha100{min:10,max:31} / alpha15（A=15<16→visible:0）/ w33 / grad64（distinct
  // 1536,dominant 4,range 252）/ two100x50（缩略 64x32）/ grad200x100（64x32）逐字段
  // 一致；jpeg/w131073/overpx/garbage32/garbage33/非 TA/uint16 非 PNG/noarg→null。
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !info[0].IsTypedArray()) return env.Null();  // [S] 0x901c-0x9040
  napi_typedarray_type tat = napi_int8_array;
  size_t elems = 0;
  void *data = nullptr;
  if (napi_get_typedarray_info(env, info[0], &tat, &elems, &data, nullptr, nullptr) != napi_ok)
    return env.Null();
  if (tat != napi_uint8_array && tat != napi_uint16_array) return env.Null();  // [S] 0x9218
  if (elems < 33 || elems > 0x4000000) return env.Null();  // [S] 0x9228-0x9238
  const size_t bytes = elems * (tat == napi_uint8_array ? 1 : 2);
  CFDataRef cf = CFDataCreate(kCFAllocatorDefault, (const UInt8 *)data, (CFIndex)bytes);
  if (cf == nullptr) return env.Null();
  CGImageSourceRef imgSrc = CGImageSourceCreateWithData(cf, nullptr);
  CFRelease(cf);
  if (imgSrc == nullptr) return env.Null();  // [S] 0x93ec-0x93fc
  CFStringRef srcType = CGImageSourceGetType(imgSrc);
  bool ok = srcType != nullptr &&
            CFStringCompare(srcType, CFSTR("public.png"), 0) == kCFCompareEqualTo;  // [S] 0x94bc
  if (ok) ok = CGImageSourceGetCount(imgSrc) == 1;  // [S] 0x94d8
  int64_t w = 0, h = 0;
  CFDictionaryRef props = nullptr;
  if (ok) {
    props = CGImageSourceCopyPropertiesAtIndex(imgSrc, 0, nullptr);
    ok = props != nullptr;  // [S] 0x94fc
  }
  if (ok) {  // [b21-f3-C1] 提取件承载（短路序/键序零改动：w 先 h 后）
    ok = CopyDictionaryInt64(props, kCGImagePropertyPixelWidth, w) &&
         CopyDictionaryInt64(props, kCGImagePropertyPixelHeight, h);
  }
  if (ok) ok = w >= 1 && h >= 1 && w < 0x20001 && h < 0x20001 &&
               !(w > (int64_t)(0x4000000u / (uint64_t)h));  // [S] 0x9538-0x9578
  CGImageRef thumb = nullptr;
  if (ok) {
    int64_t maxPx = 64;
    CFNumberRef maxNum = CFNumberCreate(kCFAllocatorDefault, kCFNumberSInt64Type, &maxPx);
    const void *optKeys[4] = {kCGImageSourceCreateThumbnailFromImageAlways,
                              kCGImageSourceThumbnailMaxPixelSize,
                              kCGImageSourceCreateThumbnailWithTransform,
                              kCGImageSourceShouldCacheImmediately};
    const void *optVals[4] = {kCFBooleanTrue, maxNum, kCFBooleanTrue, kCFBooleanTrue};
    CFDictionaryRef opts = CFDictionaryCreate(kCFAllocatorDefault, optKeys, optVals, 4,
                                              &kCFTypeDictionaryKeyCallBacks,
                                              &kCFTypeDictionaryValueCallBacks);
    if (opts != nullptr) {
      thumb = CGImageSourceCreateThumbnailAtIndex(imgSrc, 0, opts);  // [S] 0x962c
      CFRelease(opts);
    }
    if (maxNum != nullptr) CFRelease(maxNum);
  }
  if (props != nullptr) CFRelease(props);
  CFRelease(imgSrc);
  if (thumb == nullptr) return env.Null();
  const size_t tw = CGImageGetWidth(thumb), thh = CGImageGetHeight(thumb);
  if (tw < 1 || tw > 64 || thh < 1 || thh > 64) {  // [S] 0x9698/0x96a8
    CFRelease(thumb);
    return env.Null();
  }
  const size_t bpr = tw * 4;
  std::vector<uint8_t> buf(bpr * thh, 0u);  // [d3-structs-batch22] 官方 fill 形（0x96bc strb wzr 零槽+0x96c8 两参 ctor）——单参形为旧承载，填充值 0 值面同
  CGColorSpaceRef cs = CGColorSpaceCreateDeviceRGB();
  CGContextRef ctx = cs != nullptr ? CGBitmapContextCreate(buf.data(), tw, thh, 8, (size_t)bpr,
                                    cs, kCGImageAlphaPremultipliedLast | kCGImageByteOrder32Big)
                                   : nullptr;  // [S] 0x4001 位图信息
  if (cs != nullptr) CGColorSpaceRelease(cs);
  if (ctx == nullptr) {
    CFRelease(thumb);
    return env.Null();
  }
  CGContextSetBlendMode(ctx, kCGBlendModeCopy);                // [S] 0x970c w1=0x11
  CGContextSetInterpolationQuality(ctx, kCGInterpolationLow);  // [S] 0x9718 w1=1
  CGContextDrawImage(ctx, CGRectMake(0, 0, (CGFloat)tw, (CGFloat)thh), thumb);
  CGContextRelease(ctx);
  CFRelease(thumb);
  uint32_t visible = 0, dominant = 0;
  uint8_t minR = 255, minG = 255, minB = 255, maxR = 0, maxG = 0, maxB = 0;
  std::unordered_map<uint16_t, uint32_t> buckets;
  const size_t n = tw * thh;
  for (size_t i = 0; i < n; i++) {
    const uint8_t *px = buf.data() + i * 4;
    const uint8_t a = px[3];
    if (a < 16) continue;  // [S] 0x9844 cmp #0x10 b.lo
    visible++;
    const uint32_t half = (uint32_t)a >> 1;
    const auto unpre = [&](uint8_t c) -> uint8_t {
      const uint32_t v = ((uint32_t)c * 255u + half) / a;  // [S] (c*255+A/2)/A
      return v > 255 ? 255 : (uint8_t)v;                    // [S] min(c',255)
    };
    const uint8_t r = unpre(px[0]), g = unpre(px[1]), b = unpre(px[2]);
    if (r < minR) minR = r;
    if (g < minG) minG = g;
    if (b < minB) minB = b;
    if (r > maxR) maxR = r;
    if (g > maxG) maxG = g;
    if (b > maxB) maxB = b;
    const uint16_t key =
        (uint16_t)(((r << 7) & 0x7c00) | ((g >> 3) << 5) | (b >> 3));  // [S] r5g5b5
    uint32_t &cnt = buckets[key];
    cnt++;
    if (cnt > dominant) dominant = cnt;  // [S] csinc 最大桶
  }
  Napi::Object r = Napi::Object::New(env);
  r.Set("width", (double)((double)w));
  r.Set("height", (double)((double)h));
  r.Set("sampleWidth", (double)((double)tw));
  r.Set("sampleHeight", (double)((double)thh));
  r.Set("sampledPixelCount", (double)((double)n));
  r.Set("visiblePixelCount", (double)((double)visible));
  r.Set("distinctColorBucketCount", (double)((double)buckets.size()));
  r.Set("dominantColorPixelCount", (double)((double)dominant));
  const uint32_t range = visible == 0
      ? 0u
      : (uint32_t)std::max({(int)maxR - (int)minR, (int)maxG - (int)minG, (int)maxB - (int)minB});
  r.Set("maxChannelRange", (double)((double)range));
  r.Set("minVisibleChannel",
      (double)(visible == 0 ? 0.0 : (double)std::min({(int)minR, (int)minG, (int)minB})));
  r.Set("maxVisibleChannel",
      (double)(visible == 0 ? 0.0 : (double)std::max({(int)maxR, (int)maxG, (int)maxB})));
  return r;
}
// [S] 官方 CuaCopyWindowAcceptsLeftMouseDown（0x92a38 + 0x92b90 lambda）：
//   dlopen("/System/Library/PrivateFrameworks/SkyLight.framework/SkyLight", RTLD_LAZY)
//   → dlsym SLSMainConnectionID / SLSGetWindowEventMask；connID=0、符号缺失或调用
//   出错 → false；成功取返回 mask 的 bit1（kCGEventLeftMouseDown 事件位）。
//   [E] 程序坞窗（layer 20）官方 false，旧层号启发式误 true（v1 残差格）。
// [xuming-batch13] 官方 CuaCopyWindowAcceptsLeftMouseDown(unsigned int, bool*)@
// 0x92a38（全局 T）：dlopen SkyLight→SLSMainConnectionID/SLSGetWindowEventMask；
// connID=0/符号缺失/调用出错 → 返回 false（不写出参）；成功写 mask bit1、
// 返回 true。本仓原 SlWindowAcceptsLeftMouseDown 融合两层（失败⇒false=拒收），
// 本批按官方拆分；Sl 薄壳保持旧值面（CuaCopy 失败⇒false），消费点零变化。
} // namespace  // [muban2-batch14] CuaCopy 移出匿名 ns（官方 __Z33… T 形全局符号@0x92a38；零行为改动）
// [arc-weme-batch21] CuaCopyWindowAcceptsLeftMouseDown 定义迁往 weme ARC TU
// （src/ax_native_mac_weme_arc.mm——binding.gyp static_library 目标
// ax_native_mac_weme_arc，-fobjc-arc+主目标依赖）。官方 weme TU 界址
// （__GLOBAL__sub_I 界标定谳）：pip ctor 0x92954 后首符号即本函数 T@0x92a38
// +WindowEventMask()::$0 t@0x92b90，weme 侧无 GLOBAL__sub_I（零全局构造器）——
// 本域同形（SlState 函数局部静态=官方 WindowEventMask() 内联承载，随域迁入，
// 不经全局 ctor）。域内零 ObjC 对象/零手动引用计数（retain/release/autorelease
// 逐面 grep=0）——ARC 旗对纯 C++ 面为语义空操作。主 .mm 消费面（Sl 薄壳+ghost
// 域直调）经 extern 声明链接，调用文本零改动。
extern bool CuaCopyWindowAcceptsLeftMouseDown(uint32_t windowId, bool *accepts);
namespace {  // [muban2-batch14] 重开匿名 ns（Sl 壳与后续符号保持旧域归属）
static bool SlWindowAcceptsLeftMouseDown(uint32_t windowId) {
  bool accepts = false;  // xuming-batch13：旧值面（CuaCopy 失败⇒false=拒收，融合承载登记维持）
  return CuaCopyWindowAcceptsLeftMouseDown(windowId, &accepts) && accepts;
}
Napi::Value ScreenCaptureProbeWindows(const Napi::CallbackInfo &info) {
  // [S] 官方 0x87a0-0x8f00 反汇编 + [E] cgdump 同机原始 CG 表对照（2026-11-20）：
  //   枚举 mask=0x11（OnScreenOnly|ExcludeDesktopElements；0x8820 mov w0,#0x11）——旧仅
  //   0x1 多列 backstop/wallpaper 桌面元素窗（负层）。
  //   逐窗过滤：ownerPID≥1（0x8974 cmp#1）/windowId≥1（0x89f8 cmp#1）/kCGWindowIsOnscreen
  //   键存在且 CFBoolean/kCGWindowAlpha>0（0x8a7c fcmp#0.0 b.ls；[E] BetterDisplay 1x1
  //   alpha=0 窗官方排除）/bounds 键在且 CGRectMakeWithDictionaryRepresentation 成功、
  //   宽高有限且∈(0,32768]（0x8b18 #0x40e0000000000000=32768.0，分支向 [I]）。
  //   title：kCGWindowName 存在且非空才落串，否则 null（[E] win 9127 名长 0：官方
  //   null，旧实现出 ""）。
  Napi::Env env = info.Env();
  CFArrayRef list = CGWindowListCopyWindowInfo(
      kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements, kCGNullWindowID);
  Napi::Array arr = Napi::Array::New(env, 0);
  uint32_t out = 0;
  if (list != nullptr) {
    CFIndex n = CFArrayGetCount(list);
    for (CFIndex i = 0; i < n; i++) {
      CFDictionaryRef w = (CFDictionaryRef)CFArrayGetValueAtIndex(list, i);
      int wid = 0, ownerPid = 0, layer = 0;
      double alpha = 0;
      CFNumberRef r;
      if ((r = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowNumber)) != nullptr &&
          CFGetTypeID(r) == CFNumberGetTypeID())
        CFNumberGetValue(r, kCFNumberIntType, &wid);
      if ((r = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowOwnerPID)) != nullptr &&
          CFGetTypeID(r) == CFNumberGetTypeID())
        CFNumberGetValue(r, kCFNumberIntType, &ownerPid);
      if ((r = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowLayer)) != nullptr &&
          CFGetTypeID(r) == CFNumberGetTypeID())
        CFNumberGetValue(r, kCFNumberIntType, &layer);
      if ((r = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowAlpha)) != nullptr &&
          CFGetTypeID(r) == CFNumberGetTypeID())
        CFNumberGetValue(r, kCFNumberDoubleType, &alpha);
      if (wid < 1 || ownerPid < 1 || !(alpha > 0.0)) continue;  // [S] 0x8974/0x89f8/0x8a7c
      CFTypeRef onscreenRef = CFDictionaryGetValue(w, kCGWindowIsOnscreen);
      if (onscreenRef == nullptr || CFGetTypeID(onscreenRef) != CFBooleanGetTypeID()) continue;
      bool onscreen = CFBooleanGetValue((CFBooleanRef)onscreenRef);
      CFDictionaryRef b = (CFDictionaryRef)CFDictionaryGetValue(w, kCGWindowBounds);
      CGRect rect = CGRectNull;
      if (b == nullptr || !CGRectMakeWithDictionaryRepresentation(b, &rect)) continue;
      double bw = CGRectGetWidth(rect), bh = CGRectGetHeight(rect);
      if (!std::isfinite(bw) || !std::isfinite(bh) || bw <= 0 || bh <= 0 ||
          bw > 32768.0 || bh > 32768.0)
        continue;  // [I] 0x8af4-0x8b3c NaN+区间检查，分支向按字节序推定
      NSRunningApplication *app = [NSRunningApplication runningApplicationWithProcessIdentifier:ownerPid];
      CFStringRef ownerName = (CFStringRef)CFDictionaryGetValue(w, kCGWindowOwnerName);
      CFStringRef name = (CFStringRef)CFDictionaryGetValue(w, kCGWindowName);
      Napi::Object o = Napi::Object::New(env);
      o.Set("windowId", (double)(wid));
      o.Set("ownerPid", (double)(ownerPid));
      o.Set("layer", (double)(layer));
      o.Set("ownerBundleId", app.bundleIdentifier ? (Napi::Value)Napi::String::New(env, app.bundleIdentifier.UTF8String) : (Napi::Value)env.Null());
      o.Set("ownerName", ownerName != nullptr ? (Napi::Value)Napi::String::New(env, CFStringToStd(ownerName)) : (app.localizedName ? (Napi::Value)Napi::String::New(env, app.localizedName.UTF8String) : (Napi::Value)env.Null()));
      o.Set("ownerActive", Napi::Boolean::New(env, app.active));
      o.Set("title", (name != nullptr && CFGetTypeID(name) == CFStringGetTypeID() &&
                      CFStringGetLength(name) > 0)
                        ? (Napi::Value)Napi::String::New(env, CFStringToStd(name))
                        : (Napi::Value)env.Null());
      Napi::Object bo = Napi::Object::New(env);
      bo.Set("x", (double)(rect.origin.x));
      bo.Set("y", (double)(rect.origin.y));
      bo.Set("width", (double)(bw));
      bo.Set("height", (double)(bh));
      o.Set("bounds", bo);
      o.Set("onScreen", Napi::Boolean::New(env, onscreen));
      o.Set("acceptsLeftMouseDown", Napi::Boolean::New(env, SlWindowAcceptsLeftMouseDown((uint32_t)wid)));
      arr[out++] = o;
    }
    CFRelease(list);
  }
  return arr;
}
static bool VerifyCodeSignatureForPid(int32_t pid, const std::string &requirement) {
  // 生产件：SecRequirement 校验（launcher 身份门 helperMain/peerVerifier 消费）。
  // [S] 官方 0x6550 cmp w8,#0x2; b.lt——pid<2 即 false（pid=1 launchd 一并拒收）；
  // 旧建 pid<=0 门在 pid=1 走真校验（vps.1anchor 双 addon 实测官方 false/旧建 true
  // 差格，2026-11-20 /tmp/cua-helper-identity 探针）。requirement 空串同官方
  // （0x656c std::string 空 → false）。
  if (pid < 2 || requirement.empty()) return false;
  CFStringRef reqStr = CFStringCreateWithCString(nullptr, requirement.c_str(), kCFStringEncodingUTF8);
  SecRequirementRef req = nullptr;
  bool ok = reqStr != nullptr &&
            SecRequirementCreateWithString(reqStr, kSecCSDefaultFlags, &req) == errSecSuccess;
  if (reqStr != nullptr) CFRelease(reqStr);
  if (!ok) return false;
  CFNumberRef pidNum = CFNumberCreate(nullptr, kCFNumberIntType, &pid);
  CFMutableDictionaryRef attrs = CFDictionaryCreateMutable(nullptr, 1, nullptr, nullptr);
  CFDictionaryAddValue(attrs, kSecGuestAttributePid, pidNum);
  SecCodeRef code = nullptr;
  ok = SecCodeCopyGuestWithAttributes(nullptr, attrs, kSecCSDefaultFlags, &code) == errSecSuccess;
  CFRelease(attrs);
  CFRelease(pidNum);
  if (ok) ok = SecCodeCheckValidity(code, kSecCSDefaultFlags, req) == errSecSuccess;
  if (code != nullptr) CFRelease(code);
  CFRelease(req);
  return ok;
}
Napi::Value VerifyProcessCodeSignature(const Napi::CallbackInfo &info) {
  // [E] 单参/非数字/0 → false；真签名 (pid, requirement)
  if (info.Length() < 2 || !IsArgNumber(info, 0) || !IsArgString(info, 1))
    return Napi::Boolean::New(info.Env(), false);
  return Napi::Boolean::New(info.Env(), VerifyCodeSignatureForPid(
      info[0].As<Napi::Number>().Int32Value(), info[1].As<Napi::String>().Utf8Value()));
}
Napi::Value VerifyProcessCodeSignatureWithAuditToken(const Napi::CallbackInfo &info) {
  // [S] 官方 0x682c：签名 (auditTokenBuffer, requirementString) 二参——非旧建
  // (pid, buffer)。门序：argc≥2（0x685c）→ argv[0] 必须 Buffer（napi_is_buffer
  // 0x687c，cmp #1 b.ne → false——旧形态 (number,buffer) 首参非 Buffer 恒 false，
  // [E] vpa.oldform 探针官方 false）→ argv[1] 必须 string（typeof==4 0x6978）→
  // TypedArrayOf<uint8_t> byteLength<0x20 → false（0x6b44 cmp #0x20 b.lo）→
  // requirement 空串 → false（0x6b50-0x6b60 std::string 空）→ CFDataCreate(data,0x20)
  // （0x6b78）→ {kSecGuestAttributeAudit} guest code → CFStringCreateWithCString(
  // requirement, UTF8) + SecRequirementCreateWithString(reqStr, 0, &req)（0x6c2c）→
  // SecCodeCheckValidity(code, 0, req)（0x6c48——flags=0，无 IsCuaHelperGhostOverlay
  // 自省路径的 0x11）。契约对齐 ax_native.d.ts:107-110 与 helperMain.ts:883
  // nativeVerifyCodeSigWithAudit(auditToken, peerTeamRequirement) 实调形态。
  Napi::Env env = info.Env();
  if (info.Length() < 2 || !info[0].IsBuffer() || !info[1].IsString())
    return Napi::Boolean::New(env, false);
  Napi::Buffer<uint8_t> buf = info[0].As<Napi::Buffer<uint8_t>>();
  std::string requirement = info[1].As<Napi::String>().Utf8Value();
  if (buf.Length() < sizeof(audit_token_t) || requirement.empty())
    return Napi::Boolean::New(env, false);
  audit_token_t tok;
  memcpy(&tok, buf.Data(), sizeof(tok));
  CFDataRef tokData = CFDataCreate(nullptr, (const UInt8 *)&tok, sizeof(tok));
  if (tokData == nullptr) return Napi::Boolean::New(env, false);
  CFMutableDictionaryRef attrs = CFDictionaryCreateMutable(
      nullptr, 1, &kCFTypeDictionaryKeyCallBacks, &kCFTypeDictionaryValueCallBacks);
  if (attrs == nullptr) {
    CFRelease(tokData);
    return Napi::Boolean::New(env, false);
  }
  CFDictionaryAddValue(attrs, kSecGuestAttributeAudit, tokData);
  SecCodeRef code = nullptr;
  bool ok = SecCodeCopyGuestWithAttributes(nullptr, attrs, kSecCSDefaultFlags, &code) == errSecSuccess &&
            code != nullptr;
  CFRelease(attrs);
  if (ok) {
    CFStringRef reqStr = CFStringCreateWithCString(nullptr, requirement.c_str(), kCFStringEncodingUTF8);
    if (reqStr != nullptr) {
      SecRequirementRef req = nullptr;
      if (SecRequirementCreateWithString(reqStr, kSecCSDefaultFlags, &req) == errSecSuccess &&
          req != nullptr) {
        ok = SecCodeCheckValidity(code, kSecCSDefaultFlags, req) == errSecSuccess;
        CFRelease(req);
      } else {
        ok = false;
      }
      CFRelease(reqStr);
    } else {
      ok = false;
    }
  }
  if (code != nullptr) CFRelease(code);
  CFRelease(tokData);
  return Napi::Boolean::New(env, ok);
}
// —— misc-review 批（2026-11-20）：EncodeImageData/AxBase64Encode（[S] 0x2b00c 起）——
// [S] EncodeImageData(CGImage,string,double)：宽/高任一 0→空；scale=min(1920.0/
// max(w,h),1)（0x2b080 mov 0x409e000000000000=1920.0；fdiv；fminnm 1.0）→ floor 后
// max(1,·)（csinc）；与原尺寸一致→CGImageRetain 直用，否则 RGBA（0x4001，bpr=w*4）
// 位图重采样（插值 High(3)，0x2b10c）→CGBitmapContextCreateImage；格式 "jpeg"/"jpg"
// （0x2b194 逐字节 0x6765706a / 0x2b1e4 rev 比较 0x6a706700）→public.jpeg +
// kCGImageDestinationLossyCompressionQuality=quality（0x2b244-0x2b28c），否则（含
// "png"）→public.png（0xb5000+0x638/0x658 两 cfstring）；CGImageDestination
// CreateWithData→AddImage→Finalize（0x2b2a0-0x2b2d4）；长度>0xc00<<12（12MiB）→失败
// （0x2b2e4）；尾段 base64（字母表 0xa9fb1，'='=0x3d 补位，3 字节组移位 2/4/6）。
static std::string AxBase64Encode(const uint8_t *data, size_t len) {
  static const char kAlpha[] =
      "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  std::string out;
  out.reserve(((len + 2) / 3) * 4);
  for (size_t i = 0; i < len; i += 3) {
    uint32_t v = (uint32_t)data[i] << 16;
    if (i + 1 < len) v |= (uint32_t)data[i + 1] << 8;
    if (i + 2 < len) v |= (uint32_t)data[i + 2];
    out.push_back(kAlpha[(v >> 18) & 63]);
    out.push_back(kAlpha[(v >> 12) & 63]);
    out.push_back(i + 1 < len ? kAlpha[(v >> 6) & 63] : '=');
    out.push_back(i + 2 < len ? kAlpha[v & 63] : '=');
  }
  return out;
}
// [S] A3 批：EncodedImageData 结构定义已前移至 captureWindowImage 前向声明处
// （本函数族按官方 sret 消费序列 0x2b2ec-0x2b44c 填充：ok 位、format 标签
// "png"/"jpeg"（0x2b2f8 csel 0xa9f8d/0xa9f91）、base64 data（字母表 0xa9fb1，
// '=' 补位））。
static EncodedImageData EncodeImageData(CGImageRef image, const std::string &format,
                                        double quality) {
  EncodedImageData result;
  if (image == nullptr) return result;
  const size_t w = CGImageGetWidth(image), h = CGImageGetHeight(image);
  if (w == 0 || h == 0) return result;  // [S] 0x2b06c/0x2b070
  double scale = 1920.0 / (double)(w > h ? w : h);
  if (scale > 1.0) scale = 1.0;
  const size_t sw = (size_t)std::max(1.0, std::floor(scale * (double)w));
  const size_t sh = (size_t)std::max(1.0, std::floor(scale * (double)h));
  CGImageRef enc = nullptr;
  if (sw == w && sh == h) {
    enc = CGImageRetain(image);  // [S] 0x2b148 一致尺寸直用
  } else {
    CGColorSpaceRef cs = CGColorSpaceCreateDeviceRGB();
    CGContextRef ctx = cs != nullptr
        ? CGBitmapContextCreate(nullptr, sw, sh, 8, sw * 4, cs,
                                kCGImageAlphaPremultipliedLast | kCGImageByteOrder32Big)
        : nullptr;
    if (cs != nullptr) CGColorSpaceRelease(cs);
    if (ctx != nullptr) {
      CGContextSetInterpolationQuality(ctx, kCGInterpolationHigh);
      CGContextDrawImage(ctx, CGRectMake(0, 0, (CGFloat)sw, (CGFloat)sh), image);
      enc = CGBitmapContextCreateImage(ctx);
      CGContextRelease(ctx);
    }
  }
  if (enc == nullptr) return result;
  const bool lossy = format == "jpeg" || format == "jpg";  // [S] 0x2b194/0x2b1e4
  CFMutableDataRef data = CFDataCreateMutable(kCFAllocatorDefault, 0);
  if (data != nullptr) {
    CGImageDestinationRef dest = CGImageDestinationCreateWithData(
        data, lossy ? CFSTR("public.jpeg") : CFSTR("public.png"), 1, nullptr);
    if (dest != nullptr) {
      CFDictionaryRef props = nullptr;
      if (lossy) {
        const void *k[1] = {kCGImageDestinationLossyCompressionQuality};
        const void *v[1] = {CFNumberCreate(kCFAllocatorDefault, kCFNumberDoubleType, &quality)};
        if (v[0] != nullptr) {
          props = CFDictionaryCreate(kCFAllocatorDefault, k, v, 1,
                                     &kCFTypeDictionaryKeyCallBacks,
                                     &kCFTypeDictionaryValueCallBacks);
          CFRelease((CFTypeRef)v[0]);
        }
      }
      CGImageDestinationAddImage(dest, enc, props);
      if (props != nullptr) CFRelease(props);
      if (CGImageDestinationFinalize(dest)) {
        const CFIndex len = CFDataGetLength(data);
        if (len <= (CFIndex)0xc00 << 12) {  // [S] 0x2b2e4 cmp #0xc00,lsl#12 仅上界
          const UInt8 *p = CFDataGetBytePtr(data);
          // [S] 0x2b2ec-0x2b310：ok=true + format 标签（lossy→"jpeg" 否则 "png"，
          // assign 目标=出参 +0x08）；base64 局部串 move 至 +0x20（0x2b438-0x2b44c）
          result.ok = true;
          result.format = lossy ? "jpeg" : "png";
          result.data = AxBase64Encode(p, (size_t)len);
        }
      }
      CFRelease(dest);
    }
    CFRelease(data);
  }
  CGImageRelease(enc);
  return result;
}
// [S] A3 批 EncodedImageToNapi@0x410b4：ok 位（+0x00 bit0）clear → napi_get_null；
// set → napi_create_object + set "format"（0xaad2d）后 "data"（0xaad34），值为
// vf_utf8_string::From(各 string 成员)。EncodeImage@0x3ec94 = EncodeImageData →
// EncodedImageToNapi 直通 + 析构（无独立逻辑）。
static Napi::Value EncodedImageToNapi(Napi::Env env, const EncodedImageData &d) {
  if (!d.ok) return env.Null();
  Napi::Object o = Napi::Object::New(env);
  o.Set("format", Napi::String::New(env, d.format));
  o.Set("data", Napi::String::New(env, d.data));
  return o;
}
static Napi::Value EncodeImage(Napi::Env env, CGImageRef image, const std::string &format,
                               double quality) {
  const EncodedImageData d = EncodeImageData(image, format, quality);
  return EncodedImageToNapi(env, d);
}
// [S] A3 批 ApplicationIconWorker 官方类形态复原（0x29d6c 析构/0x29f80 Execute/
// 0x2a29c OnOK/0x2a480 OnError + vtable 0xb42d8）：真 AsyncWorker（基类 ctor
// resource name="ApplicationIconWorker" 0xa8f29；0x856c nothrow new 0xa0=160B），
// 成员 pid@+0x80 + 结果 string@+0x88。Execute 全链在 autorelease pool 内
//（0x29fa4 push）：pid→NSRunningApplication→bundleURL.path（nil→空结果）→
// iconForFile:→CGImageForProposedRect(32x32)→RGBA8888 32x32（bpr=128，0x4001）
// +插值 High(3)→CGBitmapContextCreateImage→EncodeImageData(img,"png",1.0)
//（SSO "png" 0x2a100，d0=1.0 0x2a110）。
// [S] 0x2a124-0x2a1e4 结果准入：ok 且 base64 长度≤0x8000（0x2a1c4 cmp #8,lsl#12
// =32768，b.hi 弃）才落结果串，超限/失败→空串。OnOK：空→resolve null
//（0x2a2b0 cbz→0x2a34c napi_get_null）；非空→create_string_utf8(data,len)。
// OnError：resolve null（0x2a4a0）。[E] misc-review 2026-11-20 官方探针：
// Finder(721)→string len 2508；Dock(716)→2384；pid 705（无 bundle）/0/999999→null。
class ApplicationIconWorker : public Napi::AsyncWorker {
 public:
  ApplicationIconWorker(Napi::Env env, int32_t pidArg)
      : Napi::AsyncWorker(env, "ApplicationIconWorker"),
        deferred(Napi::Promise::Deferred::New(env)), pid(pidArg) {}
  Napi::Promise Promise() const { return deferred.Promise(); }
  void Execute() override {
    @autoreleasepool {
      NSRunningApplication *app =
          pid > 0 ? [NSRunningApplication runningApplicationWithProcessIdentifier:pid] : nil;
      NSString *bundlePath = app.bundleURL.path;
      if (bundlePath == nil) return;  // 空结果→OnOK null
      NSImage *icon = [[NSWorkspace sharedWorkspace] iconForFile:bundlePath];
      if (icon == nil) return;
      CGRect proposed = CGRectMake(0, 0, 32, 32);
      CGImageRef cg = [icon CGImageForProposedRect:&proposed context:nil hints:nil];
      if (cg == nullptr) return;
      CGColorSpaceRef cs = CGColorSpaceCreateDeviceRGB();
      CGContextRef ctx =
          cs != nullptr ? CGBitmapContextCreate(nullptr, 32, 32, 8, 128, cs,
                                                kCGImageAlphaPremultipliedLast |
                                                    kCGImageByteOrder32Big)
                        : nullptr;
      CGImageRef scaled = nullptr;
      if (ctx != nullptr) {
        CGContextSetInterpolationQuality(ctx, kCGInterpolationHigh);
        CGContextDrawImage(ctx, CGRectMake(0, 0, 32, 32), cg);
        scaled = CGBitmapContextCreateImage(ctx);
        CGContextRelease(ctx);
      }
      if (cs != nullptr) CGColorSpaceRelease(cs);
      if (scaled != nullptr) {
        const EncodedImageData d = EncodeImageData(scaled, "png", 1.0);
        CGImageRelease(scaled);
        if (d.ok && d.data.size() <= 0x8000) result = d.data;  // [S] 32768 上限
      }
    }
  }
  void OnOK() override {
    if (result.empty()) {
      deferred.Resolve(Env().Null());
      return;
    }
    deferred.Resolve(Napi::String::New(Env(), result));
  }
  void OnError(const Napi::Error &e) override {
    (void)e;
    deferred.Resolve(Env().Null());
  }

 private:
  Napi::Promise::Deferred deferred;
  int32_t pid;
  std::string result;
};
Napi::Value ApplicationIconPngAsync(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !IsArgNumber(info, 0)) {
    Napi::TypeError::New(env, "applicationIconPngAsync(pid) expects a pid")
        .ThrowAsJavaScriptException();
    return env.Null();  // [S] 0x8450 napi_get_null（挂起异常下 JS 不可观测）
  }
  const int32_t pid = info[0].As<Napi::Number>().Int32Value();
  // [S] micro-stray S6 + A3 批 0x856c/0x8678：nothrow new(0xa0) 建 worker；
  // 分配失败→napi_get_null（非 promise）。
  ApplicationIconWorker *worker = new (std::nothrow) ApplicationIconWorker(env, pid);
  if (worker == nullptr) return env.Null();
  Napi::Promise promise = worker->Promise();
  worker->Queue();
  return promise;
}

}  // namespace —— [duotu19-步2] 主 TU 匿名 ns 闭合（原 5f 域界注释随 pip 域迁出）

// [duotu19-步2] 跨 TU 外联面提升区（A 段内定义物理迁出——anon ns 内
// 去 static 仍内部链接，dlopen flat-namespace 实测缺失；官方形态=各 TU 自持 t 形，
// v2.1 基线登记形态差）
bool g_cpsActivationDisabled = false;
Napi::Value Mac_setCpsActivationDisabled(const Napi::CallbackInfo &info) {
  if (!IsArgBool(info, 0)) return Napi::Boolean::New(info.Env(), false);  // [E]
  g_cpsActivationDisabled = info[0].As<Napi::Boolean>().Value();
  return Napi::Boolean::New(info.Env(), true);
}

Napi::Value ResolveBool(const Napi::CallbackInfo &info, bool v) {
  return Napi::Boolean::New(info.Env(), v);
}

uint64_t ClockUptimeNanos() {
  return clock_gettime_nsec_np((clockid_t)8);
}

CGEventSourceRef CuaEventSource() {
  static CGEventSourceRef src = CGEventSourceCreate(kCGEventSourceStateCombinedSessionState);
  return src;
}

bool CgWindowNameForId(int32_t windowId, std::string *out, double bounds[4]) {
  CFArrayRef list = CGWindowListCopyWindowInfo(kCGWindowListOptionAll, kCGNullWindowID);
  bool found = false;
  if (list != nullptr) {
    CFIndex n = CFArrayGetCount(list);
    for (CFIndex i = 0; i < n && !found; i++) {
      CFDictionaryRef w = (CFDictionaryRef)CFArrayGetValueAtIndex(list, i);
      int wid = 0;
      CFNumberRef r = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowNumber);
      if (r == nullptr || !CFNumberGetValue(r, kCFNumberIntType, &wid) || wid != windowId) continue;
      found = true;
      if (out != nullptr) CopyDictionaryString(w, kCGWindowName, *out);  // [T] 0x2b5c4
      CFDictionaryRef b = (CFDictionaryRef)CFDictionaryGetValue(w, kCGWindowBounds);
      if (b != nullptr && bounds != nullptr) {
        double v[4] = {0, 0, 0, 0};
        CFNumberRef q;
        if ((q = (CFNumberRef)CFDictionaryGetValue(b, CFSTR("X"))) != nullptr) CFNumberGetValue(q, kCFNumberDoubleType, &v[0]);
        if ((q = (CFNumberRef)CFDictionaryGetValue(b, CFSTR("Y"))) != nullptr) CFNumberGetValue(q, kCFNumberDoubleType, &v[1]);
        if ((q = (CFNumberRef)CFDictionaryGetValue(b, CFSTR("Width"))) != nullptr) CFNumberGetValue(q, kCFNumberDoubleType, &v[2]);
        if ((q = (CFNumberRef)CFDictionaryGetValue(b, CFSTR("Height"))) != nullptr) CFNumberGetValue(q, kCFNumberDoubleType, &v[3]);
        memcpy(bounds, v, sizeof(double) * 4);
      }
    }
    CFRelease(list);
  }
  return found;
}

bool BundleMatches(int32_t pid, const std::string &expected) {
  NSRunningApplication *app = [NSRunningApplication runningApplicationWithProcessIdentifier:pid];
  if (app == nil || app.bundleIdentifier == nil) return false;
  return expected == app.bundleIdentifier.UTF8String;
}

int ButtonForString(const std::string &b) {
  if (b == "left") return kCGMouseButtonLeft;
  if (b == "right") return kCGMouseButtonRight;
  return kCGMouseButtonCenter;
}

bool PostPreparedToPid(int32_t pid, CGEventRef e) {
  // [S] 已 Prepare 的事件直接投递（官方 BackgroundInputWorker 对 pair.down/pair.up 逐个
  // 走 SkyLightPostToWindow；本仓通用窗口路径 CGEventPostToPid，Detailed 路径
  // PostBackgroundMouseEvent）。[E] pid<=0（NP 死 pid）不投递仍 true。
  if (e == nullptr) return false;
  if (pid > 0) CGEventPostToPid((pid_t)pid, e);
  return true;
}

bool PostToPidMouseEventMod(int32_t pid, CGEventType type, CGPoint pt, int button,
                                   uint32_t modFlags) {
  // [I] PostToPidMouseEvent 的带修饰键版（drag/click 窗口系与 dragToPid 消费）。
  if (pid <= 0) return true;  // [E] NP 不投递仍 true
  CGEventRef e = CGEventCreateMouseEvent(CuaEventSource(), type, pt, (CGMouseButton)button);
  if (e == nullptr) return false;
  if (modFlags != 0) CGEventSetFlags(e, (CGEventFlags)modFlags);
  CGEventPostToPid((pid_t)pid, e);
  CFRelease(e);
  return true;
}

Napi::Array BoundsArray(Napi::Env env, const double b[4]) {
  Napi::Array a = Napi::Array::New(env, 4);
  a[(uint32_t)0] = Napi::Number::New(env, b[0]);
  a[(uint32_t)1] = Napi::Number::New(env, b[1]);
  a[(uint32_t)2] = Napi::Number::New(env, b[2]);
  a[(uint32_t)3] = Napi::Number::New(env, b[3]);
  return a;
}


// [duotu19-步2] 官方 0x43f1c/0x40cf0/0x27f8 归属回迁（FrameContentProjection+
// TestProjectionRect+ComputeFrameContentProjection+PeerCodeSigningSummary
// 自 5f 段随主 TU 消费面落位 ax_macos）
// —— Helper 身份签名族：peer 代码签名摘要（官方全局符号 PeerCodeSigningSummary
// 0x27f8 + lambda 3$_0 0x2da0；peerVerifier describePeer 消费）——
// [S] 官方链：argc≥1 且 argv[0] 为 Buffer（napi_is_buffer 0x2848——普通 Uint8Array
// 非 Buffer → null，[E] pcs.u8_32 探针官方 null）→ TypedArrayOf<uint8_t>（ElementType
// 超 uint8 → null）→ byteLength<0x20 → null（0x2a44 cmp #0x1f b.ls——audit_token_t
// 32B 门）→ CFDataCreate(data,0x20) → CFDictionaryCreate{kSecGuestAttributeAudit} →
// SecCodeCopyGuestWithAttributes(nullptr,attrs,0,&code)（0x2ae8）→
// SecCodeCopySigningInformation(code, 0x2/*kSecCSSigningInformation*/, &info)
// （0x2b00 mov w1,#2）→ JS 对象两键：kSecCodeInfoTeamIdentifier→"teamIdentifier"
// （0xa974b）、kSecCodeInfoIdentifier→"identifier"（0xa975a）；单键值经
// CFStringGetCString(buf 0x200, kCFStringEncodingUTF8)——值缺失/非 CFString/转换失败
// → 该键仍设置但置 null（0x2e3c napi_get_null + napi_set_named_property 兜底）。
// [E] 双 addon socketpair 自省实测：官方 {teamIdentifier:"HX7739G8FX",
// identifier:"node"}（本机 node 开发者签名）；31 字节垃圾 Buffer → null（pcs.b31）；
// 32 字节垃圾 Buffer → null（guest code 解析失败，pcs.b32）。旧建恒 null 桩差格闭合。
Napi::Value PeerCodeSigningSummary(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !info[0].IsBuffer()) return env.Null();
  Napi::Buffer<uint8_t> buf = info[0].As<Napi::Buffer<uint8_t>>();
  if (buf.Length() < 0x20) return env.Null();
  audit_token_t tok;
  memcpy(&tok, buf.Data(), sizeof(tok));
  CFDataRef tokData = CFDataCreate(nullptr, (const UInt8 *)&tok, sizeof(tok));
  if (tokData == nullptr) return env.Null();
  CFMutableDictionaryRef attrs = CFDictionaryCreateMutable(
      nullptr, 1, &kCFTypeDictionaryKeyCallBacks, &kCFTypeDictionaryValueCallBacks);
  if (attrs == nullptr) {
    CFRelease(tokData);
    return env.Null();
  }
  CFDictionaryAddValue(attrs, kSecGuestAttributeAudit, tokData);
  SecCodeRef code = nullptr;
  if (SecCodeCopyGuestWithAttributes(nullptr, attrs, kSecCSDefaultFlags, &code) != errSecSuccess ||
      code == nullptr) {
    CFRelease(attrs);
    CFRelease(tokData);
    return env.Null();
  }
  CFDictionaryRef sigInfo = nullptr;
  Napi::Value result = env.Null();
  if (SecCodeCopySigningInformation(code, kSecCSSigningInformation, &sigInfo) == errSecSuccess &&
      sigInfo != nullptr) {
    // [bibao-batch17] 官方 λ $_0clEPK10__CFStringPKc@0x2da0（420B 独立发射；
    // 调用点 0x2b4c (kSecCodeInfoTeamIdentifier,"teamIdentifier")/0x2b68
    // (kSecCodeInfoIdentifier,"identifier")——捕获 [sigInfo,o,env] 三引用，
    // CFDictionaryGetValue+类型门+CFStringGetCString(0x200)/UTF8，失败键置 null）。
    // 体=原 kEntries 循环体逐字；两调用序=原循环序（行为零改变）。
    Napi::Object o = Napi::Object::New(env);
    auto readKey = [&sigInfo, &o, &env](CFStringRef key, const char *jsKey)
        __attribute__((noinline)) {
      CFTypeRef v = CFDictionaryGetValue(sigInfo, key);
      char cbuf[0x200];  // [S] 0x2e00 mov w2,#0x200
      if (v != nullptr && CFGetTypeID(v) == CFStringGetTypeID() &&
          CFStringGetCString((CFStringRef)v, cbuf, sizeof(cbuf), kCFStringEncodingUTF8))
        o.Set(jsKey, Napi::String::New(env, cbuf));
      else
        o.Set(jsKey, env.Null());  // [S] 0x2e3c：值不可得 → 键置 null（不跳过）
    };
    readKey(kSecCodeInfoTeamIdentifier, "teamIdentifier");  // [S] 调用点 0x2b4c
    readKey(kSecCodeInfoIdentifier, "identifier");          // [S] 调用点 0x2b68
    result = o;
    CFRelease(sigInfo);
  }
  CFRelease(code);
  CFRelease(attrs);
  CFRelease(tokData);
  return result;
}

// [S][E] FrameContentProjection 布局（0x41090-0x410ac 写出序）：crop@+0x00 /
// pointer@+0x20 / scaleX@+0x40 / scaleY@+0x48 / outW@+0x50 / outH@+0x58（0x60 字节）。
// 【跨段去重（批次 sck-frame-stream）：本结构/函数原定义于 pip-test-hooks 面
// （projectFrameContentForTest 0x15c0c 消费）——同一官方函数 0x40cf0 单一实现，
// 定义前移至本域（编译序在前）；字段/参名保持原面（crop/pointer/scaleX/scaleY/
// outW/outH；content=ContentRect、frame=ScreenRect、scaleX=contentScale、
// scaleY=scaleFactor），pip 面原段改为引用注释。本批勘正：原 isfinite scale 门
// → 官方位级正有限门（0x40dd4-0x40e34 ccmp 链：±0/负/±inf/NaN 拒、正 denormal
// 过——负 scale 官方拒而 isfinite 放行为旧稿缺口）】
struct FrameContentProjection {
  CGRect crop, pointer;
  double scaleX, scaleY;  // [E] 出参 +0x40
  uint64_t outW, outH;    // [E] 出参 +0x50/+0x58
};
// [E] 0x43f1c TestProjectionRect：值非空 → IsArray → length==4 → 四元素 typeof
// number + 有限（0x440c4 |v|<inf 位级检查）→ [x,y,w,h] → CGRect；任一不过 false
// （pip-test-hooks 面原定义随 E3b 去重段并入——编译序前置）
namespace {  // [b21-f1-ns-migrate] 官方 0x43f1c 匿名 ns 形（ax TU）
static bool TestProjectionRect(const Napi::Value &v, CGRect *out) {
  if (out == nullptr) return false;
  if (!v.IsArray()) return false;
  Napi::Array arr = v.As<Napi::Array>();
  if (arr.Length() != 4) return false;
  double c[4];
  for (uint32_t i = 0; i < 4; ++i) {
    Napi::Value e = arr[i];
    if (!e.IsNumber()) return false;
    double d = e.As<Napi::Number>().DoubleValue();
    if (!std::isfinite(d)) return false;
    c[i] = d;
  }
  *out = CGRectMake(c[0], c[1], c[2], c[3]);
  return true;
}
}  // namespace [b21-f1-ns-migrate]（TestProjectionRect）
// [S][E] ComputeFrameContentProjection（0x40cf0）(content, frame, outW, outH,
// scaleX, scaleY, out*) → bool 逐条（帧块面与 pip 测试面共证）：
//   out 空 → false（0x40cf0）；content Null/Empty → false（0x40d44/0x40d5c）；
//   frame Null/Empty → false（0x40d74/0x40dd0）；outW/outH 零 → false（0x40dc8/
//   0x40dcc）；scaleX/scaleY 位级正有限（0x40dd4-0x40e34）；wsW=frame.w*scaleX /
//   wsH=frame.h*scaleX（两维均乘 scaleX [S] 原样，0x40e38-0x40e68 有限门）；
//   |content.wh − frame.wh*scaleX| ≤ max(2, frame.wh*scaleX*0.02)（0x40e6c-0x40eb0
//   ——0x3f947ae147ae147b=0.02 容差，fmaxnm 下限 2.0）；scaled=content×scaleY
//   非 Null/空/有限拒（0x40eb8-0x40f48）；scaled ⊆ CGRectInset((0,0,outW,outH),
//   -1,-1)（0x40f4c-0x40f78 内嵌 1px 包含检）；isect=Integral(scaled)∩(0,0,outW,
//   outH) Null/Empty 拒（0x40f84-0x40fb4）；pointer=frame.origin+(isect.origin/
//   scaleY−content.origin)*ratio、size=ratio*(isect.size/scaleY)，ratio=frame.wh/
//   content.wh（0x40fb8-0x40fe4）Null/Empty/有限拒（0x4000c-0x4088）；写出返回 true。
// [dengdai-batch16] noinline：帧块迁 ARC TU 后本 .mm 副本仅剩
// projectFrameContentForTest 单调用点——防 -O3 单点内联消隐（官方 0x40cf0
// 独立发射在位）。
__attribute__((noinline)) static bool ComputeFrameContentProjection(CGRect content, CGRect frame,
                                               unsigned long outW, unsigned long outH,
                                               double scaleX, double scaleY,
                                               FrameContentProjection *out) {
  if (out == nullptr) return false;  // [E] 0x40cf0 cbz x2
  if (CGRectIsNull(content) || CGRectIsEmpty(content)) return false;  // 0x40d44-0x40d60
  if (CGRectIsNull(frame) || CGRectIsEmpty(frame)) return false;      // 0x40d74/0x40dd0
  if (outW == 0 || outH == 0) return false;  // [E] 0x40dc8/0x40dcc
  // [E] 0x40dd4-0x40e34 位级正有限（±0/负/±inf/NaN 拒，正 denormal 过——旧稿
  // isfinite 为近似，本批对齐官方 ccmp 链决策表）
  const double scales[2] = {scaleX, scaleY};
  for (int i = 0; i < 2; i++) {
    uint64_t bits = 0;
    memcpy(&bits, &scales[i], sizeof(bits));
    if (bits == 0 || bits >= 0x8000000000000000ull) return false;
    if ((bits & 0x7ff0000000000000ull) == 0x7ff0000000000000ull) return false;
  }
  const double wsW = frame.size.width * scaleX;   // [E] 0x40e38（两维均乘 scaleX [S] 原样）
  const double wsH = frame.size.height * scaleX;  // [E] 0x40e40
  if (!std::isfinite(wsW) || !std::isfinite(wsH)) return false;  // [E] 0x40e48-0x40e68
  const double tolW = wsW * 0.02, tolH = wsH * 0.02;  // [S] 0.02=0x3f947ae147ae147b
  if (fabs(content.size.width - wsW) > (tolW > 2.0 ? tolW : 2.0)) return false;  // 0x40e8c
  if (fabs(content.size.height - wsH) > (tolH > 2.0 ? tolH : 2.0)) return false;  // 0x40ea8
  const CGRect scaled = CGRectMake(content.origin.x * scaleY, content.origin.y * scaleY,
                                   content.size.width * scaleY,
                                   content.size.height * scaleY);  // [E] 0x40eb8-0x40ec8
  if (CGRectIsNull(scaled) || CGRectIsEmpty(scaled)) return false;  // [E] 0x40ed0/0x40ee0
  {
    const double c[4] = {scaled.origin.x, scaled.origin.y, scaled.size.width,
                         scaled.size.height};
    for (int i = 0; i < 4; i++) {
      if (!std::isfinite(c[i])) return false;  // [E] 0x40eec-0x40f48 四元有限
    }
  }
  const CGRect viewport = CGRectMake(0, 0, (double)outW, (double)outH);  // 0x40f4c
  if (!CGRectContainsRect(CGRectInset(viewport, -1.0, -1.0), scaled)) return false;  // 0x40f68
  const CGRect isect = CGRectIntersection(CGRectIntegral(scaled), viewport);  // 0x40f7c
  if (CGRectIsNull(isect) || CGRectIsEmpty(isect)) return false;  // [E] 0x40fa0/0x40fb4
  const double ratioW = frame.size.width / content.size.width;    // [E] 0x40fb8
  const double ratioH = frame.size.height / content.size.height;  // [E] 0x40fbc
  const double px =
      frame.origin.x + (isect.origin.x / scaleY - content.origin.x) * ratioW;  // 0x40fc0
  const double py =
      frame.origin.y + (isect.origin.y / scaleY - content.origin.y) * ratioH;  // 0x40fd4
  const double pw = ratioW * (isect.size.width / scaleY);   // [E] 0x40fe4
  const double ph = ratioH * (isect.size.height / scaleY);  // [E] 0x40ff0
  const CGRect pointer = CGRectMake(px, py, pw, ph);
  if (CGRectIsNull(pointer) || CGRectIsEmpty(pointer)) return false;  // 0x4000c/0x401024
  if (!std::isfinite(px) || !std::isfinite(py) || !std::isfinite(pw) || !std::isfinite(ph))
    return false;  // [E] 0x4030-0x4088
  out->crop = isect;
  out->pointer = pointer;
  out->scaleX = scaleX;
  out->scaleY = scaleY;
  out->outW = outW;
  out->outH = outH;
  return true;  // [E] 0x410a8
}

namespace {  // —— C1SYM12：官方 (anonymous namespace)::BoundsToJs(Napi::Env, CGRect) 匿名 ns 形态 ——
// [bibao-batch17] noinline 增补：rectToJs λ（ProjectFrameContentForTest 载体）成为
// 唯一显式调用点后 -O3 将本函数内联进 λ 体致独立发射消隐（官方 0x55660 在位）
// ——noinline 保外联发射，行为零改变（纯编译形态）。
__attribute__((noinline)) static Napi::Array BoundsToJs(Napi::Env env, CGRect r) {
  Napi::Array a = Napi::Array::New(env, 4);
  a.Set((uint32_t)0, Napi::Number::New(env, r.origin.x));
  a.Set((uint32_t)1, Napi::Number::New(env, r.origin.y));
  a.Set((uint32_t)2, Napi::Number::New(env, r.size.width));
  a.Set((uint32_t)3, Napi::Number::New(env, r.size.height));
  return a;
}
}  // namespace（S5a-BoundsToJs）
// [S] projectFrameContentForTest（0x15c0c）：info.Length()!=6 → Null；两矩形
// TestProjectionRect；info[2..4] typeof number（缺参=undefined→Null）；info[5]
// IsNumber；info[2]/[3] 有限+≥1+整数（frintm）→ outW/outH；info[4]/[5]=scaleX/
// scaleY；Compute 过 → Object{crop:[…], pointer:[…]}（[S] 键名 0xab1d7/0xab1dc）。
namespace {  // —— C1SYM12：官方 (anonymous namespace)::ProjectFrameContentForTest 匿名 ns 形态 ——
Napi::Value ProjectFrameContentForTest(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (info.Length() != 6) return env.Null();  // [E] 0x15c3c cmp #6
  CGRect content = CGRectNull;
  if (!TestProjectionRect(info[0], &content)) return env.Null();  // [E] 0x15c70
  CGRect frame = CGRectNull;
  if (!TestProjectionRect(info[1], &frame)) return env.Null();  // [E] 0x15c9c
  for (uint32_t i = 2; i <= 4; ++i) {
    Napi::Value v = info.Length() > i ? info[i] : env.Undefined();
    if (!v.IsNumber()) return env.Null();  // [E] 0x15de0/0x15ec0/0x15f70 typeof==3
  }
  if (!info[5].IsNumber()) return env.Null();  // [E] 0x15f9c IsNumber
  double wD = info[2].As<Napi::Number>().DoubleValue();
  double hD = info[3].As<Napi::Number>().DoubleValue();
  if (!std::isfinite(wD) || !std::isfinite(hD)) return env.Null();  // [E] 0x15ff0-0x160a4
  if (!(wD >= 1.0) || !(hD >= 1.0)) return env.Null();  // [E] 0x160a8-0x160b8 fcmp 1.0
  if (std::floor(wD) != wD || std::floor(hD) != hD) return env.Null();  // [E] 0x160bc-0x160d0 frintm
  uint64_t outW = (uint64_t)wD, outH = (uint64_t)hD;  // [E] 0x160fc/0x16100 fcvtzu
  double scaleX = info[4].As<Napi::Number>().DoubleValue();  // [E] 0x16118
  double scaleY = info[5].As<Napi::Number>().DoubleValue();  // [E] 0x16134
  FrameContentProjection proj;
  if (!ComputeFrameContentProjection(content, frame, outW, outH, scaleX, scaleY,
                                          &proj))
    return env.Null();  // [E] 0x16168
  // [bibao-batch17] 官方 λ $_0clE6CGRect@0x44388（652B 独立发射；调用点
  // 0x16188 crop/0x161b0 pointer——napi_create_array_with_length(4)+逐元
  // napi_create_double 实录）。体=BoundsToJs 同语义 CGRect→Array[4]；行为零改变
  //（透传原 helper，noinline=官方两调用点不内联形态的等价面）。
  auto rectToJs = [&env](CGRect r) __attribute__((noinline)) -> Napi::Array {
    return BoundsToJs(env, r);
  };
  Napi::Object out = Napi::Object::New(env);       // [E] 0x16174
  out.Set("crop", rectToJs(proj.crop));             // [S] "crop" 0xab1d7
  out.Set("pointer", rectToJs(proj.pointer));       // [S] "pointer" 0xab1dc
  return out;
}
}  // namespace（S5d-ProjectFrameContentForTest 回填闭合）

// —— 5j env 门 + LIVE_NATIVE 测试钩子面（misc-review 批 2026-11-20）——
// [S] Init@0x41cc 与 RegisterPip@0x8e274 读 ZCODE_CUA_LIVE_NATIVE；
// GhostCursorOverlayEnabled@0x5d324 读 ZCODE_CUA_CURSOR_OVERLAY；
// RebuildScreenWindows@0x6e438 读 ZCODE_CUA_GHOST_CAPTURE（该面无 JS 可观测差，
// 登记不实现，见 batches/misc-review.md）；PipLog 读 ZCODE_CUA_PIP_DEBUG
// （pip-frame-stream 批已接）。
// [E] 官方探针（misc-review.md）：LIVE_NATIVE 值=="1"（精确；true/on/0/""/2 均 136
// 基面）→ 导出 136→152（+16 PiP 钩子）；CURSOR_OVERLAY ∈ [S] A3 批
// GhostCursorOverlayEnabled@0x5d2ac：值串拷入 std::string 逐字符 __tolower
// （0x5d3c8-0x5d3d8）后按长度分支比较 {"1","on","true","auto","always"}（len1
// '1' 0x5d490/len2 "on" 0x6e6f 0x5d510/len4 "true" 0x65757274 与 "auto" 0x6f747561
// 0x5d4a0-0x5d4b4/len6 "always" 0x5d534-0x5d538）。[E] A3 批双 addon 16 值探针：
// auto/always/TRUE/On/AUTO 官方均 true（旧集合 {"1","true","on"} 漏 auto/always）；
// yes/2/X1/x/" 1"/""/1x 双侧 false → ghostState().enabled 预置 true（ghostInit
// 前即真）。
static bool AxEnvFlag(const char *name) {
  const char *v = getenv(name);
  if (v == nullptr) return false;
  const char *kTruthies[] = {"1", "true", "auto", "on", "always"};
  for (const char *t : kTruthies) {
    const char *a = v, *b = t;
    while (*a != '\0' && *b != '\0') {
      char ca = *a, cb = *b;
      if (ca >= 'A' && ca <= 'Z') ca = (char)(ca - 'A' + 'a');
      if (cb >= 'A' && cb <= 'Z') cb = (char)(cb - 'A' + 'a');
      if (ca != cb) break;
      a++; b++;
    }
    if (*a == '\0' && *b == '\0') return true;
  }
  return false;
}
// [duotu19-步2] PipLive 门 def 回迁主 TU（Init 消费；RegisterPip 侧=pip TU
// 私有微助手同文副本，per-call getenv 语义双侧一致）
// ===== PiP 测试钩子 NAPI 包装（批次 pip-test-hooks；ZCODE_CUA_LIVE_NATIVE=="1"
// 门下注册——官方 RegisterPip 0x8e270-0x8e290 getenv+"1" 精确比对 [E] + Init
// 0x41c8-0x42f8 projectFrameContentForTest 同门 [E]；基线 136 导出面不变）=====
static bool PipLiveNativeTestHooksEnabled() {
  // [E] 官方 std::string(env)=="1"（0x8e280 cmp '1' + 0x8e290 len==1）；
  // 官方为 Init 时锁存（__DATA 字节 0xbc672 族），本仓每次读取 getenv [I]
  const char *v = getenv("ZCODE_CUA_LIVE_NATIVE");
  return v != nullptr && v[0] == '1' && v[1] == '\0';
}

// 【整合修订 2026-11-20】原 AxEnvIs1（"1"-精确 env 检查）删除：LIVE_NATIVE 门
// 统一走批次 pip-test-hooks 的 PipLiveNativeTestHooksEnabled()（0x8e280 cmp '1' +
// 0x8e290 len==1 官方逐字证据，语义同 "1"-精确）——单一门避免双重注册与未用
// 静态函数告警。CURSOR_OVERLAY 门保留 AxEnvFlag（{"1","true","on"} 忽略大小写）。
namespace {  // —— C1SYM12 批：重开匿名 namespace（尾段注释区）——
#ifdef ZCODE_CUA_SNAPSHOT_SELFTEST
// ============================================================================
// [kuaizhao-batch14] 装载路径自测钩子（任务 6）：默认构造 AxElementSnapshotData/
// AxAppSnapshotData → ElementSnapshotToNapi/FillAppInfo 空数据/默认值序列化自检。
// 不触 AX 真句柄（纯值类型+序列化装载路径）；仅自测宏构建暴露（+1 导出
// snapshotSelfTest），产面 136 导出门不受影响。
// 期望面（[T] 官方布局推导）：ref/role 空串恒发；subrole/title/description/value/
// selected/children/children_total/children_offset 省键；bounds=[0,0,0,0]；
// enabled=true（成员默认）/focused=false/default_action=false/editable=false；
// owner_pid=-1；actions=[]；app 块 pid=-1、bundle_id/name=null。
// ============================================================================
Napi::Value SnapshotSelfTest(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  AxElementSnapshotData ed;
  Napi::Object o = ElementSnapshotToNapi(env, ed);
  AxAppSnapshotData ad;
  Napi::Object appObj = Napi::Object::New(env);
  FillAppInfo(env, appObj, ad.pid);
  o.Set("selftest_app", appObj);
  return o;
}
#endif

}  // namespace

// ============================================================================
// [kuaizhao15-batch15] snapshot 域模板发射第三批（本域 8 行型实例收口）：
// 机制=muban-batch13 ②（已隐式实例化成员的显式实例化——外联兜底）+④（非模板
// inline 成员取地址 odr-use）。宿主=本批真实使用：unordered_map<string,Entry>
// find/erase（ResolveRef/StoreToken）+unique_ptr<hash_node,HND> dtor（erase 内
// __node_holder）；vector<GhostWindowOwner>::__throw_length_error 与
// __split_buffer<GhostProbeEntry> dtor（GhostVisibilityProbe/ScheduleVisibility-
// Probe 真实 push_back/扩容路径）；unique_ptr<AxCaptureSnapshotData>::reset 取
// 地址（CaptureAppWorker::Execute 真实 reset 调用；reset 非模板成员不可显式
// 实例化）。零行为改变：仅符号发射形态。
// ============================================================================
typedef std::__1::basic_string<char, std::__1::char_traits<char>, std::__1::allocator<char>> kz15_stds;
typedef std::__1::pair<const kz15_stds, Entry> kz15_PSE;
typedef std::__1::unordered_map<kz15_stds, Entry, std::__1::hash<kz15_stds>,
                                std::__1::equal_to<kz15_stds>,
                                std::__1::allocator<kz15_PSE>> kz15_UM;
namespace { namespace kz15b {
// 取地址 odr-use（muban2-batch14 机制①）：find/erase 已真实使用（ResolveRef/
// StoreToken）但单 TU -O3 内联后弱副本遭弃——数据重定位保活强制外联发射。
__attribute__((used)) kz15_UM::iterator (kz15_UM::*const kz15_um_find)(kz15_stds const&) = &kz15_UM::find;
__attribute__((used)) kz15_UM::iterator (kz15_UM::*const kz15_um_erase)(kz15_UM::iterator) = &kz15_UM::erase;
}}
typedef std::__1::__hash_value_type<kz15_stds, Entry> kz15_HV;
typedef std::__1::__hash_node<kz15_HV, void *> kz15_HN;
typedef std::__1::__hash_node_destructor<std::__1::allocator<kz15_HN>> kz15_HND;
template std::__1::unique_ptr<kz15_HN, kz15_HND>::~unique_ptr();
// [kz15-ceiling] __split_buffer<GhostProbeEntry>::~__split_buffer（官方
// 0x6ff18/100B）：dtor 本体 _LIBCPP_HIDE_FROM_ABI（libc++ __split_buffer:112
// 实证）——显式实例化/noinline 直调锚/push_back(GhostProbeEntry&&) 地址 odr-use
// +显式实例化四路实测皆内联弃置（push_back 虽外联但 slow path 内 dtor 仍内联；
// 且官方无独立 push_back t——发射它=净增 ours-extra，同撤）。单 TU vs 官方
// 多 TU 弱符号外联+ld 去重模型的结构性残差（muban-batch13 块头注同源）。
// 100B/1 枚=工具链天花板豁免登记。
namespace { namespace kz15 {
__attribute__((used)) void (std::__1::unique_ptr<AxCaptureSnapshotData, std::__1::default_delete<AxCaptureSnapshotData>>::*const kz15_up_reset)(
    AxCaptureSnapshotData *) =
    &std::__1::unique_ptr<AxCaptureSnapshotData, std::__1::default_delete<AxCaptureSnapshotData>>::reset;
}}

// ============================================================================
// [muban2-batch14] 模板发射第二批（maybe-landable 取地址 odr-use + private 显式实例化）
// 机制（muban2-batch14.md §一，全部本会话实验实证）：
//   ① 取地址 odr-use（匿名 ns 内 __attribute__((used)) 常指针表）——数据重定位防
//      优化器丢弃（probe10 边界的绕过路径），对未使用类型家族亦保活；
//   ② private 成员（__do_rehash/__on_zero_shared(__weak)/__throw_length_error）
//      只能显式实例化（显式实例化不做访问检查；取地址做访问检查不可达）；
//   ③ __hash_table 直拼类型注意两点：节点参为 __hash_node<HV, void*>（allocator
//      void_pointer；与 void 同编码 Pv）；__unordered_map_hasher<K,Cp,_Hash,_Pred,b>
//      与 __unordered_map_equal<K,Cp,_Pred,_Hash,b> 参数序故意互换（libc++ 源实证），
//      equal 第 4 参=裸 hash<K>（非 hasher 包装器——真实 unordered_map 探针对拍定谳）；
//   ④ remove 返回 __node_holder（unique_ptr<node,__hash_node_destructor>）且
//      noexcept——用 decltype 推导免手拼。
// 零行为改变：仅符号发射形态，无任何调用点/数据结构改动。
namespace {
namespace muban2 {
using std::__1::basic_string;
using std::__1::allocator;
using std::__1::pair;
using std::__1::tuple;
using std::__1::vector;
using std::__1::hash;
using std::__1::equal_to;
using std::__1::shared_ptr;
using std::__1::unique_ptr;
using std::__1::default_delete;
using std::__1::optional;
typedef basic_string<char, std::__1::char_traits<char>, allocator<char>> stds;

// —— 家族 1：unordered_map<int, vector<string>> 表（官方 0x39d84/0x3a148/0x3a2e8）——
typedef std::__1::__hash_value_type<int, vector<stds, allocator<stds>>> HV_ivs;
typedef std::__1::__unordered_map_hasher<int, HV_ivs, hash<int>, equal_to<int>, true> H_ivs;
typedef std::__1::__unordered_map_equal<int, HV_ivs, equal_to<int>, hash<int>, true> E_ivs;
typedef std::__1::__hash_table<HV_ivs, H_ivs, E_ivs, allocator<HV_ivs>> HT_ivs;
typedef std::__1::__hash_node<HV_ivs, void*> *NI_ivs;
__attribute__((used)) pair<std::__1::__hash_iterator<NI_ivs>, bool>
(HT_ivs::*const m2_ivs_emplace)(int const&, std::__1::piecewise_construct_t const&, tuple<int const&>&&, tuple<>&&)
    = &HT_ivs::__emplace_unique_key_args<int, std::__1::piecewise_construct_t const&, tuple<int const&>, tuple<>>;
typedef decltype(std::declval<HT_ivs&>().remove(std::declval<std::__1::__hash_const_iterator<NI_ivs>>())) NH_ivs;
__attribute__((used)) NH_ivs
(HT_ivs::*const m2_ivs_remove)(std::__1::__hash_const_iterator<NI_ivs>) noexcept
    = &HT_ivs::remove;

// —— @0x3c8d4 shared_ptr<AxCaptureDiagnosticState>::operator=（类型在位，我方已使用）——
__attribute__((used)) shared_ptr<AxCaptureDiagnosticState>&
(shared_ptr<AxCaptureDiagnosticState>::*const m2_acd_assign)(shared_ptr<AxCaptureDiagnosticState> const&)
    = &shared_ptr<AxCaptureDiagnosticState>::operator=;

// —— [d3-structs-batch22] optional<CGWindowCandidate>::operator=<const&>（官方 0x31ba8）——
// 真实使用位=CollectCaptureAppSnapshot 候选 const lvalue 赋值（本批选型修正）；
// libc++ 26.2 声明形=类型参 enable_if_t（vEE 与官方同 mangling——kuaizhao15
// #12 CommandLineTools Li0EE 天花板随 batch20 SDK 钉扎解除，[T] scratch 对拍）。
// HIDE_FROM_ABI 内联消隐→取地址 odr-use 保活（机制①同一特化，非死实例）。
__attribute__((used)) optional<CGWindowCandidate>&
(optional<CGWindowCandidate>::*const d3_cgc_assign)(CGWindowCandidate const&)
    = &optional<CGWindowCandidate>::operator=<const CGWindowCandidate&>;

// —— 家族 2：__shared_ptr_emplace<const unordered_map<ushort,pair<ushort,bool>>>——
// （allocator 参须非 const——allocator<const T> 触发 libc++ static_assert，探针实证）
typedef std::__1::unordered_map<unsigned short, pair<unsigned short, bool>,
    hash<unsigned short>, equal_to<unsigned short>,
    allocator<pair<unsigned short const, pair<unsigned short, bool>>>> UM_tpb_nc;
typedef const UM_tpb_nc UM_tpb;
typedef std::__1::__shared_ptr_emplace<UM_tpb, allocator<UM_tpb_nc>> SPE_tpb;
typedef std::__1::__hash_value_type<unsigned short, pair<unsigned short, bool>> HV_tpb;
typedef std::__1::__unordered_map_hasher<unsigned short, HV_tpb, hash<unsigned short>, equal_to<unsigned short>, true> H_tpb;
typedef std::__1::__unordered_map_equal<unsigned short, HV_tpb, equal_to<unsigned short>, hash<unsigned short>, true> E_tpb;
typedef std::__1::__hash_table<HV_tpb, H_tpb, E_tpb, allocator<HV_tpb>> HT_tpb;
typedef std::__1::__hash_node<HV_tpb, void*> *NI_tpb;
__attribute__((used)) pair<std::__1::__hash_iterator<NI_tpb>, bool>
(HT_tpb::*const m2_tpb_emplace)(unsigned short const&, std::__1::piecewise_construct_t const&, tuple<unsigned short const&>&&, tuple<>&&)
    = &HT_tpb::__emplace_unique_key_args<unsigned short, std::__1::piecewise_construct_t const&, tuple<unsigned short const&>, tuple<>>;

// —— 家族 3：unordered_map<string,ushort> 表（官方 0x4b444/0x4ba78）——
typedef std::__1::__hash_value_type<stds, unsigned short> HV_su;
typedef std::__1::__unordered_map_hasher<stds, HV_su, hash<stds>, equal_to<stds>, true> H_su;
typedef std::__1::__unordered_map_equal<stds, HV_su, equal_to<stds>, hash<stds>, true> E_su;
typedef std::__1::__hash_table<HV_su, H_su, E_su, allocator<HV_su>> HT_su;
typedef std::__1::__hash_node<HV_su, void*> *NI_su;
__attribute__((used)) pair<std::__1::__hash_iterator<NI_su>, bool>
(HT_su::*const m2_su_emplace)(stds const&, pair<stds const, unsigned short> const&)
    = &HT_su::__emplace_unique_key_args<stds, pair<stds const, unsigned short> const&>;
__attribute__((used)) std::__1::__hash_const_iterator<NI_su>
(HT_su::*const m2_su_find)(stds const&) const
    = &HT_su::find<stds>;

// —— @0x4c640/@0x5172c：unordered_set<string> 表（__hash_table 直形，无包装器）——
typedef std::__1::__hash_table<stds, hash<stds>, equal_to<stds>, allocator<stds>> HT_ss;
typedef std::__1::__hash_node<stds, void*> *NI_ss;
__attribute__((used)) std::__1::__hash_iterator<NI_ss>
(HT_ss::*const m2_ss_find)(stds const&)
    = &HT_ss::find<stds>;
__attribute__((used)) pair<std::__1::__hash_iterator<NI_ss>, bool>
(HT_ss::*const m2_ss_emplace)(stds const&, stds const&)
    = &HT_ss::__emplace_unique_key_args<stds, stds const&>;

// —— @0x4fe38：__hash_table<ull, shared_ptr<ProvidedPasteSession>>::erase（表在位）——
typedef std::__1::__hash_value_type<unsigned long long, shared_ptr<ProvidedPasteSession>> HV_pp;
typedef std::__1::__unordered_map_hasher<unsigned long long, HV_pp, hash<unsigned long long>, equal_to<unsigned long long>, true> H_pp;
typedef std::__1::__unordered_map_equal<unsigned long long, HV_pp, equal_to<unsigned long long>, hash<unsigned long long>, true> E_pp;
typedef std::__1::__hash_table<HV_pp, H_pp, E_pp, allocator<HV_pp>> HT_pp;
typedef std::__1::__hash_node<HV_pp, void*> *NI_pp;
__attribute__((used)) std::__1::__hash_iterator<NI_pp>
(HT_pp::*const m2_pp_erase)(std::__1::__hash_const_iterator<NI_pp>)
    = &HT_pp::erase;


// —— @0x397e8 remove<wrap_iter<string*>,string>（自由函数模板，取地址）——
typedef std::__1::__wrap_iter<stds*> WI_str;
__attribute__((used)) WI_str (*const m2_remove)(WI_str, WI_str, stds const&)
    = &std::__1::remove<WI_str, stds>;

// —— tuple 十参键序记录向量（官方 0x8d98c）——
typedef tuple<unsigned int, unsigned int, unsigned int, int, stds, bool, stds, bool, bool, bool> Tu10;
typedef vector<Tu10, allocator<Tu10>> VTu10;
__attribute__((used)) Tu10& (VTu10::*const m2_tu_emplace)(
    unsigned int&&, unsigned int&&, unsigned int&&, int&&, stds&&, bool&&, stds&&, bool&&, bool&&, bool&&)
    = &VTu10::emplace_back<unsigned int, unsigned int, unsigned int, int, stds, bool, stds, bool, bool, bool>;
}
}

// —— [muban2-batch14] Napi 头模板外联补发（官方 t 逐项；显式实例化，batch13 §三.C 同款）——
// （MaybeOrValue<bool> 无异常下即 bool 别名——batch13 Set<std::string> 先例）
template bool Napi::Object::Set<bool>(char const*, bool const&) const;
template bool Napi::Object::Set<int>(char const*, int const&) const;
template bool Napi::Object::Set<unsigned int>(char const*, unsigned int const&) const;
template bool Napi::Object::Set<double>(char const*, double const&) const;
template bool Napi::Object::Set<char const*>(char const*, char const* const&) const;
template bool Napi::Object::Set<char[9]>(char const*, char const (&)[9]) const;
template bool Napi::Object::Set<char[10]>(char const*, char const (&)[10]) const;
template bool Napi::Object::Set<char[12]>(char const*, char const (&)[12]) const;
template bool Napi::Object::Set<char[15]>(char const*, char const (&)[15]) const;
template bool Napi::Object::Set<char[16]>(char const*, char const (&)[16]) const;
template bool Napi::Object::Set<char[18]>(char const*, char const (&)[18]) const;
template bool Napi::Object::Set<char[19]>(char const*, char const (&)[19]) const;
template bool Napi::Object::Set<char[20]>(char const*, char const (&)[20]) const;
template bool Napi::Object::Set<char[25]>(char const*, char const (&)[25]) const;
template bool Napi::Object::Set<Napi::Object>(char const*, Napi::Object const&) const;
template bool Napi::Object::Set<Napi::Object>(unsigned int, Napi::Object const&) const;

// —— [muban2-batch14] private 成员：显式实例化（不做访问检查；取地址做访问检查不可达）——
// （HT_*/SPE_tpb/VTu10/UPG 为上方匿名 ns 内 muban2 的 typedef，经 using 声明于全局
//  可达——嵌套具名 ns 不随匿名 ns 隐式提升，须显式 using——batch13 §三.B 纪律同款）
using muban2::HT_ivs; using muban2::HT_su; using muban2::HT_ss; using muban2::SPE_tpb;
using muban2::VTu10;
template void HT_ivs::__do_rehash<true>(unsigned long);
template void HT_su::__do_rehash<true>(unsigned long);
template void HT_ss::__do_rehash<true>(unsigned long);
template void SPE_tpb::__on_zero_shared();
template void SPE_tpb::__on_zero_shared_weak();
template void VTu10::__throw_length_error();
// ============================================================================
// [muban-batch13] 模板外联形态实验块（std/Napi 显式实例化 + 强制外联发射）
// 依据：官方 5 .mm 多 TU 编译，多数 TU 以无 C++ 异常形态编译——libc++ ODR tag
// nn200100 实证=_LIBCPP_EXCEPTIONS_SIG 'n'（[S] SDK libc++ __config:477-484；
// stdexcept:242 无异常路径为 abort 桩），多数头模板成员以 linkonce_odr 弱符号
// 外联发射、ld 去重后留 t；我方单 TU -O3 全内联后未引用弱副本被丢弃。本块按
// 官方 nm t/T 差集逐符号强制同形外联发射，机制与实测边界：
//   ① -U__cpp_exceptions（binding.gyp OTHER_CFLAGS）——ODR tag 对齐 nn200100，
//      abort 桩内联进成员体使成员独立发射=官方同形（自由 __throw_* 不外泄）；
//   ② 成员级显式实例化（须在包围 std 的命名空间=全局作用域；显式实例化不做
//      访问检查，private 冷路径成员亦可）。实测可靠发射面=我方源码已使用（已
//      隐式实例化）的成员；未使用成员的弱副本仍被优化器丢弃（probe10 实证：
//      operator= 孤立可编译零发射）——未使用项登记天花板不硬凑。
//   ③ C1 构造 odr-use：used 全局对象初始化调用（GlobalOpt 不能折叠带分配的
//      vector(size_type,value_type&) 构造）。析构 D1 由我方真实全局的 atexit
//      注册自然收敛（round1/2 对照实测），不额外注水。
//   ④ 非模板 inline 头函数（Napi::Value::IsX 等）取地址 odr-use。
// 零行为改变：仅符号发射形态，所有路径与调用点不动。逐项证据级见 muban-batch13.md。
// ============================================================================

// —— ② 成员级显式实例化（std；匿名 ns 类型经匿名 ns 隐式 using 于全局可达）——
template void std::__1::vector<unsigned int, std::__1::allocator<unsigned int>>::push_back(unsigned int const&);
template void std::__1::vector<unsigned int, std::__1::allocator<unsigned int>>::__throw_length_error();
template void std::__1::vector<int, std::__1::allocator<int>>::__throw_length_error();
template void std::__1::vector<unsigned long long, std::__1::allocator<unsigned long long>>::__throw_length_error();
template void std::__1::vector<unsigned char, std::__1::allocator<unsigned char>>::__throw_length_error();
template void std::__1::vector<std::__1::basic_string<char, std::__1::char_traits<char>, std::__1::allocator<char>>, std::__1::allocator<std::__1::basic_string<char, std::__1::char_traits<char>, std::__1::allocator<char>>>>::push_back(std::__1::basic_string<char, std::__1::char_traits<char>, std::__1::allocator<char>> const&);
template void std::__1::vector<std::__1::basic_string<char, std::__1::char_traits<char>, std::__1::allocator<char>>, std::__1::allocator<std::__1::basic_string<char, std::__1::char_traits<char>, std::__1::allocator<char>>>>::push_back(std::__1::basic_string<char, std::__1::char_traits<char>, std::__1::allocator<char>>&&);
template void std::__1::vector<std::__1::basic_string<char, std::__1::char_traits<char>, std::__1::allocator<char>>, std::__1::allocator<std::__1::basic_string<char, std::__1::char_traits<char>, std::__1::allocator<char>>>>::__throw_length_error();
template void std::__1::vector<std::__1::pair<int, unsigned long long>, std::__1::allocator<std::__1::pair<int, unsigned long long>>>::__throw_length_error();
template void std::__1::vector<AxSurfaceSnapshotData, std::__1::allocator<AxSurfaceSnapshotData>>::__throw_length_error();
template void std::__1::basic_string<char, std::__1::char_traits<char>, std::__1::allocator<char>>::__throw_length_error();
template void std::__1::basic_string<char, std::__1::char_traits<char>, std::__1::allocator<char>>::__throw_out_of_range();
template void std::__1::basic_string<char16_t, std::__1::char_traits<char16_t>, std::__1::allocator<char16_t>>::__init_copy_ctor_external(char16_t const*, unsigned long);
// [muban-batch13 ceiling] basic_string<char16_t>::__shrink_or_extend：真实构建经 node-gyp make 用 /usr/bin/c++ → CommandLineTools SDK libc++（string 头无此成员，grep 实证）；xcrun Xcode 26.2 SDK 有——工具链 libc++ 头版本差，单 TU 不可收敛。
template void std::__1::basic_string<char16_t, std::__1::char_traits<char16_t>, std::__1::allocator<char16_t>>::__throw_length_error();
template std::__1::basic_string<char16_t, std::__1::char_traits<char16_t>, std::__1::allocator<char16_t>>& std::__1::basic_string<char16_t, std::__1::char_traits<char16_t>, std::__1::allocator<char16_t>>::append(unsigned long, char16_t);
template void std::__1::basic_string<char16_t, std::__1::char_traits<char16_t>, std::__1::allocator<char16_t>>::push_back(char16_t);
template std::__1::pair<std::__1::__hash_iterator<std::__1::__hash_node<int, void*>*>, bool>
std::__1::__hash_table<int, std::__1::hash<int>, std::__1::equal_to<int>, std::__1::allocator<int>>::__emplace_unique_key_args<int, int>(int const&, int&&);

// [muban-batch13 ceiling·构造 C1-only 强制两难] vector<unsigned char>(size_type,
// const value_type&) C1（官方 C1B8nn200100EmRKh）实测三路皆弃（round1-3）：
//   (a) used 全局对象 (0,(unsigned char)0)——C1 收敛但伴发官方没有的
//       ~vector<unsigned char> D1 atexit 发射（+1 ours-extra 净换净，弃）；
//   (b) (0,0) 常量形——重载解析错选单参版（round1 实测 C1Em 误发射）；
//   (c) 单元素 volatile 键 map 注入——+16 extras +20.8KB 动态初始化机器（round2 弃）。
// 另：默认构造空容器全局被 -O3 GlobalOpt 零折叠（'b' 段无动态注册→D1 不发射），
// 但可达容器析构已由我方真实全局的 atexit 注册自然收敛（round1=428 与 round2
// 注入后同数实证）——不注水。

// —— [muban-batch13] Napi 头模板外联（官方 t 逐项；模板成员显式实例化）——
template bool Napi::Object::Set<std::__1::basic_string<char, std::__1::char_traits<char>, std::__1::allocator<char>>>(
    char const*, std::__1::basic_string<char, std::__1::char_traits<char>, std::__1::allocator<char>> const&) const;
template Napi::Number Napi::details::vf_number<double>::From(napi_env__*, double);
template Napi::Number Napi::details::vf_number<int>::From(napi_env__*, int);
template Napi::Number Napi::details::vf_number<unsigned char>::From(napi_env__*, unsigned char);
template Napi::Number Napi::details::vf_number<unsigned int>::From(napi_env__*, unsigned int);
namespace { namespace muban13b {
// —— ④ 非模板 inline 头成员取地址 odr-use（官方 t 逐项）——
// __murmur2_or_cityhash 为部分特化类成员，成员级显式实例化不可用（round1 编译
// 实证），取地址 odr-use 发射（官方 __ZNSt3__121__murmur2_or_cityhashImLm64EEclB8nn200100EPKvm）。
__attribute__((used)) unsigned long (std::__1::__murmur2_or_cityhash<unsigned long, 64ul>::*const c13_murmur)(void const*, unsigned long) const = &std::__1::__murmur2_or_cityhash<unsigned long, 64ul>::operator();
__attribute__((used)) void (*const c13_tbfc)() = &std::__1::__throw_bad_function_call;
__attribute__((used)) Napi::Error (*const c13_err_new)(napi_env__*, std::__1::basic_string<char, std::__1::char_traits<char>, std::__1::allocator<char>> const&) = &Napi::Error::New;
__attribute__((used)) Napi::String (*const c13_str_new)(napi_env__*, std::__1::basic_string<char, std::__1::char_traits<char>, std::__1::allocator<char>> const&) = &Napi::String::New;
__attribute__((used)) std::__1::basic_string<char16_t, std::__1::char_traits<char16_t>, std::__1::allocator<char16_t>> (Napi::String::*const c13_u16)() const = &Napi::String::Utf16Value;
__attribute__((used)) bool (Napi::Value::*const c13_is_undef)() const = &Napi::Value::IsUndefined;
__attribute__((used)) bool (Napi::Value::*const c13_is_null)() const = &Napi::Value::IsNull;
__attribute__((used)) bool (Napi::Value::*const c13_is_num)() const = &Napi::Value::IsNumber;
__attribute__((used)) bool (Napi::Value::*const c13_is_obj)() const = &Napi::Value::IsObject;
__attribute__((used)) bool (Napi::Value::*const c13_is_str)() const = &Napi::Value::IsString;
__attribute__((used)) bool (Napi::Value::*const c13_is_bool)() const = &Napi::Value::IsBoolean;
__attribute__((used)) Napi::Boolean (*const c13_vf_bool)(napi_env__*, bool) = &Napi::details::vf_number<bool>::From;
__attribute__((used)) Napi::String (*const c13_vf_u8s)(napi_env__*, std::__1::basic_string<char, std::__1::char_traits<char>, std::__1::allocator<char>> const&) = &Napi::details::vf_utf8_string::From;
}}

// ============================================================================
// [gongren-batch14] 块管道自测钩子（三件套之二）——仅 GONGREN_BLOCK_SELFTEST
// 宏定义时编译（变体构建演练用），产面构建（无该宏）预处理后零代码零符号。
// 验证面：按值捕获 wait-state 族（weak_ptr/shared_ptr+string/GhostVisibilityProbe/
// VerifiedFallbackWindowQueryResult/VerifiedWindowWaitState/ghost-move pt→串序）
// 的 Block_copy/Block_release 往返——直接触发编译器自生成 ___copy_helper_block/
// ___destroy_helper_block 执行路径（构造/拷贝/析构三事件）。配合 ASan 变体
// （-fsanitize=address）验证无双重释放/悬垂（三件套之三）。不触真实窗口/
// 剪贴板/AX 会话（纯对象生命周期）。
// ============================================================================
#if defined(GONGREN_BLOCK_SELFTEST)
#include <Block.h>
#include <stdio.h>
namespace {
struct GongrenBlockSelftest {
  static int roundtrip(void (^b)(), void (^invoke)()) {
    if (b == nullptr) return 1;
    void (^heap)() = (void (^)())Block_copy((const void *)b);  // 触发 copy helper
    if (heap == nullptr) return 2;
    invoke();
    heap();  // 堆副本调用（捕获对象存活）
    Block_release(heap);  // 触发 destroy helper
    return 0;
  }
  static int weakFamily() {  // WCWS 弱引用族（helper e8_32c63_ZTSN 形）
    auto wait = std::make_shared<WindowCaptureWaitState>();
    std::weak_ptr<WindowCaptureWaitState> weakWait(wait);
    void (^b)() = ^{ (void)weakWait.lock(); };
    int rc = roundtrip(b, ^{ (void)weakWait; });
    Block_release(b);
    wait.reset();  // 源亡——块内弱引用副本析构面（destroy 安全性）
    return rc;
  }
  static int sharedStringFamily() {  // WCWS 强引用+串族（s40c66+56c66 形）
    auto wait = std::make_shared<WindowCaptureWaitState>();
    std::string s = "gongren-selftest-string";
    void (^b)() = ^{ (void)wait; (void)s.c_str(); };
    int rc = roundtrip(b, ^{ (void)wait; });
    Block_release(b);
    return rc;
  }
  static int ghostProbeFamily() {  // [duotu19] GhostVisibilityProbe 已拆
    // ghost_cursor TU——经 header 守卫声明外调（变体构建面，产面零代码）。
    return gongren14_ghost_probe_family_selftest();
  }
  static int fallbackQueryFamily() {  // VerifiedFallbackWindowQueryResult（c77 形）
    auto state = std::make_shared<VerifiedFallbackWindowQueryResult>();
    void (^b)() = ^{ std::lock_guard<std::mutex> g(state->mutex); (void)state->done; };
    int rc = roundtrip(b, ^{ (void)state; });
    Block_release(b);
    return rc;
  }
  static int verifiedWaitFamily() {  // VerifiedWindowWaitState（o40c51 形）
    auto wait = std::make_shared<VerifiedWindowWaitState>();
    NSString *bundleNs = [NSString stringWithUTF8String:"com.selftest.bundle"];
    void (^b)() = ^{ (void)bundleNs; std::lock_guard<std::mutex> g(wait->mutex); (void)wait->done; };
    int rc = roundtrip(b, ^{ (void)wait; });
    Block_release(b);
    return rc;
  }
  static int ghostMoveOrderFamily() {  // PublishGhostMove 块布局（pt→串捕获序，48c67 形）
    const CGPoint pt = CGPointMake(1.5, 2.5);
    const std::string copy("gongren-selftest-move");
    const int32_t kind = 650;
    const uint32_t j = 7;
    void (^b)() = ^{
      const double x = pt.x, y = pt.y;  // pt 首用序（官方 0x5ca64 布局同构）
      const char *cs = copy.empty() ? nullptr : copy.c_str();
      (void)x; (void)y; (void)cs; (void)kind; (void)j;
    };
    int rc = roundtrip(b, ^{ (void)copy; });
    Block_release(b);
    return rc;
  }
  static int runAll() {
    int rc = 0;
    rc += weakFamily();
    rc += sharedStringFamily();
    rc += ghostProbeFamily();
    rc += fallbackQueryFamily();
    rc += verifiedWaitFamily();
    rc += ghostMoveOrderFamily();
    if (rc != 0) fprintf(stderr, "gongren-block-selftest: FAILED rc=%d\n", rc);
    else fprintf(stderr, "gongren-block-selftest: OK (6 families)\n");
    return rc;
  }
};
}  // namespace
#define GONGREN_BLOCK_SELFTEST_RUN() \
  do { (void)GongrenBlockSelftest::runAll(); } while (0)
#if defined(GONGREN_BLOCK_SELFTEST_STANDALONE)
// 独立驱动形态：构造器直跑（ASan 变体宿主=node 时拦截器死锁的环境限制，
// 以 stub main 链接的独立可执行承载三件套之三）。
__attribute__((constructor)) static void GongrenBlockSelftestStandalone() {
  const int rc = GongrenBlockSelftest::runAll();
  _exit(rc == 0 ? 0 : 3);
}
#endif
#else
#define GONGREN_BLOCK_SELFTEST_RUN() do { } while (0)
#endif

Napi::Object Init(Napi::Env env, Napi::Object exports) {
  GONGREN_BLOCK_SELFTEST_RUN();
  // [duotu19] CURSOR_OVERLAY env 预置挪 RegisterGhostCursor 前言
  // （ghost TU 自持 g_ghostEnabled——主 TU 不再外联访问 ghost 状态数据；
  // Init 内无 JS 执行窗口，赋值时点位移无可观测差）。
  exports.Set("isTrusted", Napi::Function::New(env, IsTrusted, "isTrusted"));
  exports.Set("probeAccessibility", Napi::Function::New(env, ProbeAccessibility, "probeAccessibility"));
  exports.Set("probeAccessibilityStatus", Napi::Function::New(env, ProbeAccessibilityStatus, "probeAccessibilityStatus"));
  exports.Set("getPeerCredentials", Napi::Function::New(env, GetPeerCredentials, "getPeerCredentials"));
  exports.Set("verifyProcessCodeSignature", Napi::Function::New(env, VerifyProcessCodeSignature, "verifyProcessCodeSignature"));
  exports.Set("verifyProcessCodeSignatureWithAuditToken", Napi::Function::New(env, VerifyProcessCodeSignatureWithAuditToken, "verifyProcessCodeSignatureWithAuditToken"));
  exports.Set("parentProcessPid", Napi::Function::New(env, ParentProcessPid, "parentProcessPid"));
  exports.Set("responsibleProcessPid", Napi::Function::New(env, ResponsibleProcessPid, "responsibleProcessPid"));
  exports.Set("peerCodeSigningSummary", Napi::Function::New(env, PeerCodeSigningSummary, "peerCodeSigningSummary"));
  exports.Set("promptTrust", Napi::Function::New(env, PromptTrust, "promptTrust"));
  exports.Set("listApplications", Napi::Function::New(env, ListApplications, "listApplications"));
  exports.Set("applicationInfo", Napi::Function::New(env, ApplicationInfo, "applicationInfo"));
  exports.Set("applicationIconPngAsync", Napi::Function::New(env, ApplicationIconPngAsync, "applicationIconPngAsync"));
  exports.Set("screenCaptureProbeWindows", Napi::Function::New(env, ScreenCaptureProbeWindows, "screenCaptureProbeWindows"));
  exports.Set("inspectPngContent", Napi::Function::New(env, InspectPngContent, "inspectPngContent"));
  exports.Set("listWindows", Napi::Function::New(env, ListWindows, "listWindows"));
  exports.Set("captureApp", Napi::Function::New(env, CaptureApp, "captureApp"));
  exports.Set("captureAppAsync", Napi::Function::New(env, CaptureAppAsync, "captureAppAsync"));
  exports.Set("captureAppDiagnostic", Napi::Function::New(env, CaptureAppDiagnostic, "captureAppDiagnostic"));
  exports.Set("ackCaptureEpoch", Napi::Function::New(env, AckCaptureEpoch, "ackCaptureEpoch"));
  exports.Set("releaseCaptureEpoch", Napi::Function::New(env, ReleaseCaptureEpoch, "releaseCaptureEpoch"));
  exports.Set("readElement", Napi::Function::New(env, ReadElement, "readElement"));
  exports.Set("elementAtPoint", Napi::Function::New(env, ElementAtPoint, "elementAtPoint"));
  exports.Set("policyIdentityAtPoint", Napi::Function::New(env, PolicyIdentityAtPoint, "policyIdentityAtPoint"));
  exports.Set("clickElementAtPoint", Napi::Function::New(env, ClickElementAtPoint, "clickElementAtPoint"));
  exports.Set("preventActivation", Napi::Function::New(env, PreventActivation, "preventActivation"));
  exports.Set("reenableActivation", Napi::Function::New(env, ReenableActivation, "reenableActivation"));
  exports.Set("isFocusStealPrevented", Napi::Function::New(env, IsFocusStealPrevented, "isFocusStealPrevented"));
  exports.Set("openApplicationInBackground", Napi::Function::New(env, OpenApplicationInBackground, "openApplicationInBackground"));
  exports.Set("openApplicationInBackgroundAsync", Napi::Function::New(env, OpenApplicationInBackgroundAsync, "openApplicationInBackgroundAsync"));
  exports.Set("activateApplication", Napi::Function::New(env, ActivateApplication, "activateApplication"));
  exports.Set("activateWindow", Napi::Function::New(env, ActivateWindow, "activateWindow"));
  exports.Set("activateAppFrameSurface", Napi::Function::New(env, ActivateAppFrameSurface, "activateAppFrameSurface"));
  exports.Set("terminateApplicationVerified", Napi::Function::New(env, TerminateApplicationVerified, "terminateApplicationVerified"));
  exports.Set("performAction", Napi::Function::New(env, PerformAction, "performAction"));
  exports.Set("setValue", Napi::Function::New(env, SetValue, "setValue"));
  exports.Set("setFocused", Napi::Function::New(env, SetFocused, "setFocused"));
  exports.Set("selectText", Napi::Function::New(env, SelectText, "selectText"));
  exports.Set("getWindowId", Napi::Function::New(env, GetWindowId, "getWindowId"));
  exports.Set("captureWindowImage", Napi::Function::New(env, CaptureWindowImage, "captureWindowImage"));
  exports.Set("captureWindowImageVerified", Napi::Function::New(env, CaptureWindowImageVerified, "captureWindowImageVerified"));
  exports.Set("captureWindowImageVerifiedAsync", Napi::Function::New(env, CaptureWindowImageVerifiedAsync, "captureWindowImageVerifiedAsync"));
  if (PipLiveNativeTestHooksEnabled()) {
    exports.Set("projectFrameContentForTest", Napi::Function::New(env, static_cast<Napi::Value (*)(const Napi::CallbackInfo &)>(&ProjectFrameContentForTest), "projectFrameContentForTest"));
  }
  exports.Set("typeTextToPid", Napi::Function::New(env, TypeTextToPid, "typeTextToPid"));
  exports.Set("pressKeyToPid", Napi::Function::New(env, PressKeyToPid, "pressKeyToPid"));
  exports.Set("holdKeyToPid", Napi::Function::New(env, HoldKeyToPid, "holdKeyToPid"));
  exports.Set("typeTextToPidVerified", Napi::Function::New(env, TypeTextToPidVerified, "typeTextToPidVerified"));
  exports.Set("pressKeyToPidVerified", Napi::Function::New(env, PressKeyToPidVerified, "pressKeyToPidVerified"));
  exports.Set("holdKeyToPidVerified", Napi::Function::New(env, HoldKeyToPidVerified, "holdKeyToPidVerified"));
  exports.Set("screenCaptureStatus", Napi::Function::New(env, ScreenCaptureStatus, "screenCaptureStatus"));
  exports.Set("requestScreenCaptureAccess", Napi::Function::New(env, RequestScreenCaptureAccess, "requestScreenCaptureAccess"));
  exports.Set("readTccDbGranted", Napi::Function::New(env, ReadTccDbGranted, "readTccDbGranted"));
  exports.Set("displays", Napi::Function::New(env, Displays, "displays"));
  exports.Set("cursorPoint", Napi::Function::New(env, static_cast<Napi::Value (*)(const Napi::CallbackInfo &)>(&CursorPoint), "cursorPoint"));
  exports.Set("clickAtPoint", Napi::Function::New(env, ClickAtPoint, "clickAtPoint"));
  exports.Set("moveTo", Napi::Function::New(env, MoveTo, "moveTo"));
  exports.Set("scrollAt", Napi::Function::New(env, ScrollAt, "scrollAt"));
  exports.Set("drag", Napi::Function::New(env, Drag, "drag"));
  exports.Set("dragAsync", Napi::Function::New(env, DragAsync, "dragAsync"));
  exports.Set("mouseDown", Napi::Function::New(env, MouseDown, "mouseDown"));
  exports.Set("mouseUp", Napi::Function::New(env, MouseUp, "mouseUp"));
  exports.Set("moveToPid", Napi::Function::New(env, MoveToPid, "moveToPid"));
  exports.Set("scrollToPid", Napi::Function::New(env, ScrollToPid, "scrollToPid"));
  exports.Set("dragToPid", Napi::Function::New(env, DragToPid, "dragToPid"));
  exports.Set("mouseDownToPid", Napi::Function::New(env, MouseDownToPid, "mouseDownToPid"));
  exports.Set("mouseUpToPid", Napi::Function::New(env, MouseUpToPid, "mouseUpToPid"));
  exports.Set("typeTextGlobal", Napi::Function::New(env, TypeTextGlobal, "typeTextGlobal"));
  exports.Set("pressKeyGlobal", Napi::Function::New(env, PressKeyGlobal, "pressKeyGlobal"));
  exports.Set("pasteboardBeginProvidedPaste", Napi::Function::New(env, PasteboardBeginProvidedPaste, "pasteboardBeginProvidedPaste"));
  exports.Set("pasteboardAwaitProvidedRead", Napi::Function::New(env, PasteboardAwaitProvidedRead, "pasteboardAwaitProvidedRead"));
  exports.Set("pasteboardMarkProvidedPasteDispatched", Napi::Function::New(env, PasteboardMarkProvidedPasteDispatched, "pasteboardMarkProvidedPasteDispatched"));
  exports.Set("pasteboardFinishProvidedPaste", Napi::Function::New(env, PasteboardFinishProvidedPaste, "pasteboardFinishProvidedPaste"));
  exports.Set("holdKeyGlobal", Napi::Function::New(env, HoldKeyGlobal, "holdKeyGlobal"));
  exports.Set("holdKeyGlobalAsync", Napi::Function::New(env, HoldKeyGlobalAsync, "holdKeyGlobalAsync"));
  exports.Set("cancelInputHoldsForSession", Napi::Function::New(env, CancelInputHoldsForSessionNapi, "cancelInputHoldsForSession"));
  exports.Set("cancelPendingInputHolds", Napi::Function::New(env, CancelPendingInputHolds, "cancelPendingInputHolds"));
  exports.Set("keyDownGlobal", Napi::Function::New(env, KeyDownGlobal, "keyDownGlobal"));
  exports.Set("keyUpGlobal", Napi::Function::New(env, KeyUpGlobal, "keyUpGlobal"));
#ifdef ZCODE_CUA_SNAPSHOT_SELFTEST
  // [kuaizhao-batch14] 装载路径自测钩子：默认构造 Ax*SnapshotData →
  // ElementSnapshotToNapi/FillAppInfo 空数据/默认值序列化（不触 AX 真句柄）；
  // 仅自测宏构建暴露（+1 导出），产面 136 导出门不受影响。
  exports.Set("snapshotSelfTest", Napi::Function::New(env, SnapshotSelfTest, "snapshotSelfTest"));
#endif
  RegisterBackgroundInput(exports);
  RegisterGhostCursor(exports);
  RegisterPip(exports);
  return exports;
}

NODE_API_MODULE(ax_native, Init)
