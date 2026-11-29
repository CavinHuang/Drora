// ============================================================================
// [arc-weme-batch21] 窗口事件掩码域 ARC TU（src/ax_native_mac_weme_arc.mm）——
// 由 generate-mac-rebuilt.py 生成（改实现改生成器，勿手编）。
// 本 TU 以 -fobjc-arc 编译（binding.gyp static_library 目标 ax_native_mac_weme_arc
// + 主目标依赖），承载官方 window_event_mask_macos.mm 域：
//   CuaCopyWindowAcceptsLeftMouseDown(unsigned int, bool*)（官方 T 符号
//   __Z33CuaCopyWindowAcceptsLeftMouseDownjPb@0x92a38：dlopen SkyLight →
//   dlsym SLSMainConnectionID/SLSGetWindowEventMask，mask bit1=kCGEventLeftMouseDown
//   事件位）+ WindowEventMask()（官方匿名 ns 符号 0x92b90 仅 λ 存留——本仓
//   SlState 函数局部静态为其内联承载，随域迁入）。
// 官方界址证据（[S] nm 地址序）：__GLOBAL__sub_I 界标 ax 0x522c8 / bg 0x5ccfc /
// ghost 0x70b9c / pip 0x92954 后首符号即本域两枚；weme 侧无 GLOBAL__sub_I
// （零全局构造器）——本 TU 同形（函数局部静态 __cxa_guard 惰性初始化，不经
// 全局 ctor，nm 无 __GLOBAL__sub_I_weme 面）。
// 域内内存管理语义审（[T]）：零 ObjC 对象、零手动引用计数（retain]/release]/
// autorelease] 逐面 grep=0）——-fobjc-arc 对纯 C++ 面为语义空操作；dlopen/
// dlsym/函数指针为 POSIX/C 面，无桥接（bridge）需求。本批=纯 TU 迁移翻旗，
// 域批零行为差。
// 跨 TU 所有权接口（混链期约定登记）：出参 bool *accepts 纯值语义，无 ObjC
// 对象移交/无所有权迁移——外部链接直调（非 dengdai 桥式数据槽），主 .mm 两
// 消费面（ScreenCaptureProbeWindows 经 Sl 薄壳 / ghost 域 acceptsLeftMouseDown
// 门直调）调用文本零改动。
// ============================================================================

#include <cstdint>
#include <dlfcn.h>

__attribute__((used)) bool CuaCopyWindowAcceptsLeftMouseDown(uint32_t windowId, bool *accepts) {
  if (accepts != nullptr) *accepts = false;
  if (windowId == 0) return false;
  static const struct SlState {
    int (*MainConnectionID)(void);
    // [arc-weme-batch21] 出参宽度勘正：SLSGetWindowEventMask 实写 4 字节（[T]
    // 探针 /tmp/batch21-weme/minirepro/probe_slwrite.mm 实测 changed=[16..19]；
    // 官方 0x92abc str wzr——4 字节槽+0x92ae4 ldrb/ubfx bit1 低字节读取 [S]）。
    // 旧稿 uint8_t mask=1 字节槽=SkyLight 越写 3 字节的潜伏栈污（单 TU 内联
    // 着色侥幸掩盖；TU 拆分后外联调用暴露——churn 复现 SIGSEGV/NSException
    // index==bounds 双形态，最小重现实测；4 字节槽后 churn 200 轮零崩 [T]）。
    int (*GetWindowEventMask)(int, uint32_t, uint32_t *);
    int connId;
    SlState() : MainConnectionID(nullptr), GetWindowEventMask(nullptr), connId(0) {
      void *h = dlopen("/System/Library/PrivateFrameworks/SkyLight.framework/SkyLight", 1 /*RTLD_LAZY*/);
      if (h != nullptr) {
        MainConnectionID = (int (*)(void))dlsym(h, "SLSMainConnectionID");
        GetWindowEventMask = (int (*)(int, uint32_t, uint32_t *))dlsym(h, "SLSGetWindowEventMask");
      }
      if (MainConnectionID != nullptr) connId = MainConnectionID();
    }
  } sl;
  if (sl.connId == 0 || sl.GetWindowEventMask == nullptr) return false;
  uint32_t mask = 0;  // [S] 官方 0x92abc str wzr 同款 4 字节槽（首写前清零语义同）
  if (sl.GetWindowEventMask(sl.connId, windowId, &mask) != 0) return false;
  if (accepts != nullptr) *accepts = ((mask >> 1) & 1) != 0;  // [S] 0x92ae4 ldrb+ubfx bit1
  return true;
}
