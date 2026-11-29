// ax_native_shared.h —— [duotu19-步2] 多 TU 共享面（官方 5 TU + 过渡 waitstate
// ARC TU=第 6 TU）。本文件由 generate-mac-rebuilt.py 生成——改实现改生成器，
// 勿手编。内容=公共 include 块（各 TU 同文，纯声明零成本）+ 跨 TU 函数声明
//（定义在归属 TU）。C-ABI 面九枚=官方 _ghost_cursor_* T 符号同构（0x5d2a8/
// 0x5d66c/0x605c4/0x606c4/0x60a34/0x60b40/0x60b98/0x60c2c/0x6116c）。
#pragma once
#include <napi.h>
#include <uv.h>
#import <AppKit/AppKit.h>
#import <QuartzCore/QuartzCore.h>
#include <pthread.h>
#include <atomic>
#import <AppKit/NSEvent.h>
#import <AppKit/NSScreen.h>
#import <AppKit/NSWorkspace.h>
#import <AppKit/NSRunningApplication.h>
#import <AppKit/NSApplication.h>
#import <AppKit/NSBitmapImageRep.h>
#import <AppKit/NSGraphics.h>
#include <CoreGraphics/CoreGraphics.h>
#include <ApplicationServices/ApplicationServices.h>
#import <ImageIO/ImageIO.h>
#include <Security/Security.h>
#include <Carbon/Carbon.h>
#include <dlfcn.h>
#include <cstdlib>
#include <time.h>
#include <cmath>
#include <sys/socket.h>
#include <sys/un.h>
#include <sys/sysctl.h>
#include <bsm/libbsm.h>
#include <unistd.h>
#include <sys/ucred.h>
#include <algorithm>
#include <chrono>
#include <condition_variable>
#include <map>
#include <mutex>
#include <string>
#include <thread>
#include <tuple>
#include <unordered_map>
#include <unordered_set>
#include <vector>
#include <cerrno>
#include <csignal>

// —— ghost_cursor TU C-ABI 面（官方 T 符号逐枚同构）——
extern "C" bool ghost_cursor_enabled();
extern "C" std::string ghost_cursor_request_session();
extern "C" uint32_t ghost_cursor_window_id();
extern "C" void ghost_cursor_move_to(double x, double y);
extern "C" void ghost_cursor_move_to_target(double x, double y, int32_t kind, uint32_t j,
                                               bool trusted);
extern "C" void ghost_cursor_move_to_target_session(double x, double y, int32_t kind,
                                                    uint32_t j, bool trusted,
                                                    const char *session);
extern "C" void ghost_cursor_click_ripple(double x, double y);
extern "C" void ghost_cursor_click_ripple_target(double x, double y, int32_t kind,
                                                    uint32_t j, bool trusted);
extern "C" void ghost_cursor_click_ripple_target_session(double x, double y,
                                                            int32_t kind, uint32_t j,
                                                            bool trusted,
                                                            const char *session);
// —— pip TU C-ABI 面（主 TU PerformGlobalDrag down 前置门消费；官方 T 符号
// 0x838b4 同构）——[wenben24-batch24 G7] ——
extern "C" int64_t pip_prepare_synthetic_pointer_down(double x, double y);
// —— ghost TU AppKit 泵面（pip TU createPanelForVerifiedMode:/stop/PipStartLegacy/OnOK
// 消费；官方 T 符号 0x5ce90/0x5d058/0x5d124，定义在 ghost_cursor.mm）——[pip25-batch25] ——
extern "C" void ghost_ensure_nsapp(void);
extern "C" void ghost_appkit_pump_acquire(void);
extern "C" void ghost_appkit_pump_release(void);
// —— 主 TU 助手外联面（bg/pip TU 消费；官方形态=各 TU 自持局部 t——
// v2.1 基线登记形态差）——
bool CgWindowNameForId(int32_t windowId, std::string *out, double bounds[4]);
CGEventSourceRef CuaEventSource();
uint64_t ClockUptimeNanos();
bool BundleMatches(int32_t pid, const std::string &expected);
Napi::Value ResolveBool(const Napi::CallbackInfo &info, bool v);
extern "C" AXError _AXUIElementGetWindow(AXUIElementRef element, uint32_t *windowID);
int ButtonForString(const std::string &b);
bool PostPreparedToPid(int32_t pid, CGEventRef e);
bool PostToPidMouseEventMod(int32_t pid, CGEventType type, CGPoint pt, int button,
                            uint32_t flags);
bool ZCodePostKeyboardEventToWindow(CGEventRef e, int32_t pid, uint32_t windowId);  // [批次25 link25] bg TU 全局 T（官方同名 @0x525f8）
Napi::Array BoundsArray(Napi::Env env, const double b[4]);
extern bool g_cpsActivationDisabled;
Napi::Value Mac_setCpsActivationDisabled(const Napi::CallbackInfo &info);
// —— 注册 helper 面（Init 消费）——
void RegisterGhostCursor(Napi::Object exports);
void RegisterBackgroundInput(Napi::Object exports);
void RegisterPip(Napi::Object exports);
// —— window_event_mask TU 面（主 TU ScreenCaptureProbeWindows/ghost 域消费）——
bool CuaCopyWindowAcceptsLeftMouseDown(uint32_t windowId, bool *accepts);
// —— waitstate 过渡 ARC TU 桥（第 6 TU；官方无此 TU——解散归 face4 末域批）——
extern "C" void *_dengdai_waitstate_bridge[2];
#if defined(GONGREN_BLOCK_SELFTEST)
int gongren14_ghost_probe_family_selftest();  // [duotu19] 变体构建面
#endif
// [b21-f1-ns-migrate] PreparedMousePair 迁 bg TU 匿名 ns（消费面=bg Execute；
// 官方形态=bg TU 内 anon-ns t 形——本批落位，原 header 共享面退役）
