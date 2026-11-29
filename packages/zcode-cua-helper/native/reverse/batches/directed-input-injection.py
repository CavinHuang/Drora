#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""定向输入注入域补丁（批次3，2026-11-20）。

能力域：clickToWindow(Async)/moveToPid/moveToWindow(Async)/mouseDownToPid/
mouseDownToWindow(DetailedAsync)/mouseUpToPid/mouseUpToWindow(Async)/dragToPid/
dragToWindow(Async)/dragAsync(联动)/scrollToPid/scrollToWindow(Async)/pressKeyToPid(Verified)/
typeTextToPid(Verified)/holdKeyToPid(Verified)/beginBackgroundWindowInput(Detailed/Async)/
endBackgroundWindowInput(Async/DetailedAsync)——pid/窗口定向（CGEventPostToPid 系）与
Verified 变体（目标 bundle 校验）。

用法（整合工程师串行合入）：
  python3 batches/directed-input-injection.py [生成器路径]
  缺省路径 = 本脚本同级的 ../generate-mac-rebuilt.py。
每个锚先 assert 旧文本唯一存在再替换；锚缺失/不唯一 → 非零退出并打印锚名。
执行后需重跑 generate-mac-rebuilt.py 并 node-gyp 重建 addon。

锚文本基线：2026-11-20 生成器现状（批次1+2 已合入：AXChildren 根/epoch 租约/surfaces/
elementAtPoint 完整载荷/mainFlag 窗口 id 对比/pasteboard 同步 TypeError 桩/cancel 双布尔/
ghostInit true/click ax_error 协议/窗口负 layer 过滤）。
"""
import sys


def main() -> int:
    path = sys.argv[1] if len(sys.argv) > 1 else __file__.rsplit("/", 2)[0] + "/generate-mac-rebuilt.py"
    with open(path, encoding="utf-8") as f:
        src = f.read()
    applied = []

    def patch(anchor, old, new):
        nonlocal src
        cnt = src.count(old)
        if cnt != 1:
            print(f"ANCHOR-FAIL: {anchor} (count={cnt})", file=sys.stderr)
            sys.exit(2)
        src = src.replace(old, new, 1)
        applied.append(anchor)

    patch(
        # 整合冲突解决（2026-11-20 整合工程师）：批次1（global-input）已在本锚前插入
        # #include <thread>（holdKeyGlobal 的 std::this_thread::sleep_for 依赖），且
        # 生成器既有 std::tuple 用法（surfaces 行）要求保留 <tuple>——原替换文本会删除
        # 二者。等价合入=锚适配当前 <thread> 行，替换体保留 <thread>/<tuple> 并并入
        # dlfcn/condition_variable/mutex；<sys/un.h> 现状已在 sys/ucred.h 之前，去重。
        'includes',
        r'''#include <sys/ucred.h>
#include <algorithm>
#include <chrono>
#include <cmath>
#include <map>
#include <string>
#include <thread>
#include <tuple>
''',
        r'''#include <sys/ucred.h>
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
''',
    )
    patch(
        'infra-after-promisebool',
        r'''static Napi::Value PromiseBool(const Napi::CallbackInfo &info, bool v) {
  auto d = Napi::Promise::Deferred::New(info.Env());
  d.Resolve(Napi::Boolean::New(info.Env(), v));
  return d.Promise();
}
''',
        r'''static Napi::Value PromiseBool(const Napi::CallbackInfo &info, bool v) {
  auto d = Napi::Promise::Deferred::New(info.Env());
  d.Resolve(Napi::Boolean::New(info.Env(), v));
  return d.Promise();
}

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
static bool KeycodeForChar(char c, uint16_t &keycode, bool &needShift) {
  // [S] 字面量池 0xab2xx 按 kVK ANSI 键码序（a s d f h g z c v q w e r 2 3 4 6 5 …）；
  // x/y/t/1 等字面量疑被链接器与池外同串合并而缺席，按标准 kVK_ANSI_* 表补全 [I]。
  // 注意 'a' 的键码恰为 0——不可用 0 当失败哨兵，改 bool 返回。
  static const std::map<char, uint16_t> kChars = {
      {'a', 0},  {'s', 1},  {'d', 2},  {'f', 3},  {'h', 4},   {'g', 5},   {'z', 6},
      {'x', 7},  {'c', 8},  {'v', 9},  {'b', 11}, {'q', 12},  {'w', 13},  {'e', 14},
      {'r', 15}, {'y', 16}, {'t', 17}, {'1', 18}, {'2', 19},  {'3', 20},  {'4', 21},
      {'6', 22}, {'5', 23}, {'=', 24},  {'9', 25}, {'7', 26},  {'-', 27},  {'8', 28},
      {'0', 29}, {']', 30}, {'o', 31}, {'u', 32}, {'[', 33},  {'p', 34},  {'l', 35},
      {'j', 36}, {'\'', 37},{'k', 38}, {';', 39}, {'\\', 40}, {',', 43},  {'/', 44},
      {'n', 45}, {'m', 46}, {'.', 47},
  };
  needShift = false;
  if (c >= 'A' && c <= 'Z') {
    std::map<char, uint16_t>::const_iterator it = kChars.find((char)(c - 'A' + 'a'));
    if (it == kChars.end()) return false;
    needShift = true;  // [E] "A"/"B"/"Z"→true
    keycode = it->second;
    return true;
  }
  std::map<char, uint16_t>::const_iterator it = kChars.find(c);
  if (it == kChars.end()) return false;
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
  if (low == "cmd" || low == "command" || tok == "\xe2\x8c\x98") {
    isMod = true; modBit = kCGEventFlagMaskCommand; return true;
  }
  if (low == "option" || low == "alt") { isMod = true; modBit = kCGEventFlagMaskAlternate; return true; }
  if (low == "control" || low == "ctrl") { isMod = true; modBit = kCGEventFlagMaskControl; return true; }
  if (low == "shift") { isMod = true; modBit = kCGEventFlagMaskShift; return true; }
  static const std::map<std::string, uint16_t> kNames = {
      {"return", 36},    {"enter", 76},   {"escape", 53},   {"esc", 53},
      {"tab", 48},       {"space", 49},   {"`", 50},        {"backspace", 51},
      {"delete", 51},    {"capslock", 57},{"help", 114},    {"home", 115},
      {"pageup", 116},   {"forwarddelete", 117}, {"end", 119}, {"pagedown", 121},
      {"left", 123},     {"right", 124},  {"down", 125},    {"up", 126},
      {"f1", 122},       {"f2", 120},     {"f3", 99},       {"f4", 118},
      {"f5", 96},        {"f6", 97},      {"f7", 98},       {"f8", 100},
      {"f9", 101},       {"f10", 109},    {"f11", 103},     {"f12", 111},
      {"f13", 105},      {"f14", 107},    {"f15", 113},     {"f16", 106},
  };
  std::map<std::string, uint16_t>::const_iterator it = kNames.find(low);
  if (it != kNames.end()) { keycode = it->second; return true; }
  if (tok.size() == 1) {  // [E] 单字符；"!"/"é"/"中"→false
    uint16_t kc = 0;
    bool ns = false;
    if (KeycodeForChar(tok[0], kc, ns)) {
      keycode = kc;
      needShift = ns;
      return true;
    }
  }
  return false;
}
static bool ParseKeyChord(const std::string &text, uint16_t &keycode, uint32_t &mods,
                          bool &needShift) {
  // [S] ParseKeyChord(string)；[E] '+' 分割、token 前后空白 trim、空 token 跳过、
  // 修饰键任意数量/可重复/位置任意、非修饰键 token 至多 1 个、任一 token 不可解析→false、
  // 全空（""/"++"）→false（纯修饰 "cmd+shift"/"cmd+"→true）。
  keycode = 0; mods = 0; needShift = false;
  bool haveKey = false, anyToken = false;
  size_t start = 0;
  while (start <= text.size()) {
    size_t plus = text.find('+', start);
    std::string tok = text.substr(
        start, plus == std::string::npos ? std::string::npos : plus - start);
    size_t b = tok.find_first_not_of(" \t\r\n");
    if (b != std::string::npos) {
      size_t e = tok.find_last_not_of(" \t\r\n");
      tok = tok.substr(b, e - b + 1);
      bool isMod; uint32_t modBit; uint16_t kc; bool ns;
      if (!ParseKeyToken(tok, isMod, modBit, kc, ns)) return false;
      anyToken = true;
      if (isMod) {
        mods |= modBit;
      } else if (haveKey) {
        return false;
      } else {
        haveKey = true; keycode = kc; if (ns) needShift = true;
      }
    }
    if (plus == std::string::npos) break;
    start = plus + 1;
  }
  return anyToken;
}
static void (*CgSetWindowLocationSym())(CGEventRef, long long) {
  // [S] CGEventSetWindowLocation 在官方 dlsym 名单；此处 RTLD_DEFAULT 懒解析 [I]。
  static void (*fn)(CGEventRef, long long) = reinterpret_cast<void (*)(CGEventRef, long long)>(
      dlsym(RTLD_DEFAULT, "CGEventSetWindowLocation"));
  return fn;
}
static bool PostKeyEventToPid(int32_t pid, uint16_t keycode, uint32_t mods, bool needShift,
                              bool keyDown, uint32_t windowId) {
  // [S] PostKeyEventToPid(int,string,bool,u8,u32) 的行为面；[I] 修饰键并入事件 flags，
  // windowId!=0 时标注窗口位置（ParseOptionalKeyboardWindowId 的消费端）。
  CGEventRef e = CGEventCreateKeyboardEvent(CuaEventSource(), (CGKeyCode)keycode, keyDown);
  if (e == nullptr) return false;
  uint32_t flags = mods | (needShift ? (uint32_t)kCGEventFlagMaskShift : 0);
  if (flags != 0) CGEventSetFlags(e, (CGEventFlags)flags);
  if (windowId != 0) {
    void (*setLoc)(CGEventRef, long long) = CgSetWindowLocationSym();
    if (setLoc != nullptr) setLoc(e, (long long)windowId);
  }
  CGEventPostToPid((pid_t)pid, e);
  CFRelease(e);
  return true;
}
static bool PostUnicodeTextToPid(int32_t pid, const std::string &text, bool keyDown,
                                 uint32_t windowId) {
  // [E] 上限 1024（1024 字节→true / 1025→false）；[I] 其余同全局 PostUnicodeText 构造，
  // 改 CGEventPostToPid + 可选窗口位置；空串仍构造 0 长事件→true [E]。
  NSString *ns = [NSString stringWithUTF8String:text.c_str()];
  UniChar buf[1024] = {0};
  NSUInteger len = MIN([ns length], (NSUInteger)1023);
  [ns getCharacters:buf range:NSMakeRange(0, len)];
  CGEventRef e = CGEventCreateKeyboardEvent(CuaEventSource(), 0, keyDown);
  if (e == nullptr) return false;
  CGEventKeyboardSetUnicodeString(e, (UniCharCount)len, buf);
  if (windowId != 0) {
    void (*setLoc)(CGEventRef, long long) = CgSetWindowLocationSym();
    if (setLoc != nullptr) setLoc(e, (long long)windowId);
  }
  CGEventPostToPid((pid_t)pid, e);
  CFRelease(e);
  return true;
}
static bool PostToPidMouseEventMod(int32_t pid, CGEventType type, CGPoint pt, int button,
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
static uint32_t ModifiersForString(const std::string &s) {
  // [I] 修饰键串（drag/click 可选参数）：cmd/command/⌘、ctrl/control、alt/option、shift，
  // '+'、',' 或空格分隔。
  if (s.empty()) return 0;
  uint32_t flags = 0;
  std::string low;
  for (size_t i = 0; i < s.size(); i++) {
    unsigned char c = (unsigned char)s[i];
    low.push_back((char)(c >= 'A' && c <= 'Z' ? c - 'A' + 'a' : c));
  }
  size_t start = 0;
  while (start <= low.size()) {
    size_t sep = low.find_first_of("+, ", start);
    std::string tok = low.substr(
        start, sep == std::string::npos ? std::string::npos : sep - start);
    if (!tok.empty()) {
      if (tok == "cmd" || tok == "command" || tok == "\xe2\x8c\x98") flags |= kCGEventFlagMaskCommand;
      else if (tok == "ctrl" || tok == "control") flags |= kCGEventFlagMaskControl;
      else if (tok == "alt" || tok == "option") flags |= kCGEventFlagMaskAlternate;
      else if (tok == "shift") flags |= kCGEventFlagMaskShift;
    }
    if (sep == std::string::npos) break;
    start = sep + 1;
  }
  return flags;
}
static uint32_t ParseOptionalKeyboardWindowId(const Napi::CallbackInfo &info, size_t idx) {
  // [S] ParseOptionalKeyboardWindowId(info,size_t,u32&)；[E] 第 3 参缺省/非数→宽容
  // （typeTextToPid(NP,"hi","x")→true），数值 0=不定向。
  if (info.Length() > idx && info[idx].IsNumber()) {
    double v = info[idx].As<Napi::Number>().DoubleValue();
    if (v > 0 && v <= 4294969344.0) return (uint32_t)v;
  }
  return 0;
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
};
static std::mutex g_inputHoldMutex;               // [S] hold 注册表（Queue/Wait/Cancel 族）
static std::condition_variable g_inputHoldCv;     // [S] WaitForInputHold 的唤醒面
static std::vector<InputHoldEntry> g_inputHolds;  // [E] 单槽：挂起中至多 1 个
static bool g_inputQueueClosed = false;      // [E] cancelPendingInputHolds 首调后恒关
static bool g_anySessionCancelDone = false;  // [E] 仅首次 cancelInputHoldsForSession 触发取消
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
static int KeyboardVerifiedGateState() {
  // [E] 键盘 ToPid 族统一门（2026-11-20 对照）：关队列（cancelPendingInputHolds 首调）
  // → 1；挂起 hold → 2（非 Verified 族按 false，Verified 族按 cancelled/input_busy，
  // 均先于 bundle 校验；鼠标定向系不受影响）。
  std::lock_guard<std::mutex> lock(g_inputHoldMutex);
  if (g_inputQueueClosed) return 1;
  if (!g_inputHolds.empty()) return 2;
  return 0;
}
class HoldKeyToPidWorker : public Napi::AsyncWorker {
  // [S] QueueHoldKeyToPid(...)/WaitForInputHold(double,string) 的异步面；
  // [E] promise 在 duration 秒后 resolve true，被取消则立即 resolve false（实测 ~3ms）。
 public:
  HoldKeyToPidWorker(Napi::Env env, uint64_t id)
      : Napi::AsyncWorker(env), id_(id), deferred_(Napi::Promise::Deferred::New(env)) {}
  Napi::Promise Promise() { return deferred_.Promise(); }
  void Execute() override {
    std::unique_lock<std::mutex> lock(g_inputHoldMutex);
    InputHoldEntry *e = FindInputHoldLocked(id_);
    if (e == nullptr) {
      ok_ = false;
      return;
    }
    const InputHoldEntry copy = *e;
    // wait_until(带谓词)返回 true=谓词满足（被取消），false=到时。勿再取反。
    const bool cancelled = g_inputHoldCv.wait_until(lock, copy.deadline, [&] {
      InputHoldEntry *x = FindInputHoldLocked(id_);
      return x == nullptr || x->cancelled;
    });
    RemoveInputHoldLocked(id_);
    lock.unlock();
    ok_ = !cancelled;
    // [I] 取消路径同样补发 keyUp 防按键滞留（官方侧仅可观测 resolve false）。
    PostKeyEventToPid(copy.pid, copy.keycode, copy.mods, copy.needShift, false, copy.windowId);
  }
  void OnOK() override { deferred_.Resolve(Napi::Boolean::New(Env(), ok_)); }
  void OnError(const Napi::Error &err) override { deferred_.Reject(err.Value()); }

 private:
  uint64_t id_;
  bool ok_ = false;
  Napi::Promise::Deferred deferred_;
};
static Napi::Value QueueHoldKeyToPid(const Napi::CallbackInfo &info, int32_t pid,
                                     const std::string &text, double durationSeconds,
                                     uint32_t windowId) {
  // [S] QueueHoldKeyToPid(Env,int,string,double,string,bool,string,u32) 的行为面；
  // [E] 关队列→false；chord 非法→false；duration≤0 或 >30（秒，30 含/30.0001 不含，
  // 2026-11-20 fresh 进程对照）→false；单槽占用→false；
  // 有效→keydown 即投递，duration 秒后 resolve true / 取消 resolve false。
  {
    std::lock_guard<std::mutex> lock(g_inputHoldMutex);
    if (g_inputQueueClosed || !g_inputHolds.empty()) return PromiseBool(info, false);
  }
  uint16_t keycode = 0;
  uint32_t mods = 0;
  bool needShift = false;
  if (!ParseKeyChord(text, keycode, mods, needShift)) return PromiseBool(info, false);
  if (!(durationSeconds > 0 && durationSeconds <= 30.0)) return PromiseBool(info, false);
  if (!PostKeyEventToPid(pid, keycode, mods, needShift, true, windowId))
    return PromiseBool(info, false);
  InputHoldEntry h{};
  h.id = g_nextInputHoldId++;
  h.pid = pid;
  h.keycode = keycode;
  h.mods = mods;
  h.needShift = needShift;
  h.windowId = windowId;
  h.deadline = std::chrono::steady_clock::now() +
               std::chrono::duration_cast<std::chrono::steady_clock::duration>(
                   std::chrono::duration<double>(durationSeconds));
  h.cancelled = false;
  {
    std::lock_guard<std::mutex> lock(g_inputHoldMutex);
    if (g_inputQueueClosed || !g_inputHolds.empty()) {
      PostKeyEventToPid(pid, keycode, mods, needShift, false, windowId);
      return PromiseBool(info, false);
    }
    g_inputHolds.push_back(h);
  }
  HoldKeyToPidWorker *w = new HoldKeyToPidWorker(info.Env(), h.id);
  w->Queue();
  return w->Promise();
}
struct BackgroundInputSessionState {
  bool active = false;
  int32_t pid = 0;
  uint32_t windowId = 0;
  std::string bundle;
  int32_t originalFrontmostPid = 0;
  double originalCursor[2] = {0.0, 0.0};
};
static BackgroundInputSessionState g_bgInputSession;  // [S] BackgroundInputWorker 会话面
static std::mutex g_bgInputMutex;
static bool BgInputSessionMatches(int32_t pid, int32_t windowId) {
  // [I] Detailed 投递仅在活动会话命中 (pid,windowId) 时放行——[E] 真 pid+真 bundle+
  // 真 window 但无会话（mouseDownToWindowDetailedAsync[705,tenvideo,563,10,10,"left","extra"]
  // → invalid_target）的官方行为即由此解释。
  std::lock_guard<std::mutex> lock(g_bgInputMutex);
  return g_bgInputSession.active && g_bgInputSession.pid == pid &&
         g_bgInputSession.windowId == (uint32_t)windowId;
}
struct BackgroundInputSyms {
  bool resolved = false;
  void *slHandle = nullptr;
  void *asHandle = nullptr;
  void (*slEventPostToPid)(int32_t, CFTypeRef) = nullptr;
  void (*slEventSetIntegerField)(CFTypeRef, int, int64_t) = nullptr;
  void (*slpsPostEventRecordTo)(int32_t, CFTypeRef) = nullptr;
  void (*cgEventSetWindowLocation)(CGEventRef, int64_t) = nullptr;
  OSStatus (*getProcessForPID)(int32_t, ProcessSerialNumber *) = nullptr;
  std::vector<std::string> missing;
};
static BackgroundInputSyms &BgInputSyms() {
  // [S] dlopen 路径与 dlsym 名单逐字（字面量池：SkyLight / ApplicationServices 路径，
  // SLEventPostToPid / SLEventSetIntegerValueField / CGEventSetWindowLocation /
  // SLPSPostEventRecordTo / GetProcessForPID）；missing 上报顺序同池序。
  static BackgroundInputSyms s;
  if (s.resolved) return s;
  s.resolved = true;
  s.slHandle = dlopen("/System/Library/PrivateFrameworks/SkyLight.framework/SkyLight",
                      RTLD_LAZY | RTLD_LOCAL);
  s.asHandle = dlopen(
      "/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices",
      RTLD_LAZY | RTLD_LOCAL);
  if (s.slHandle != nullptr) {
    s.slEventPostToPid = reinterpret_cast<void (*)(int32_t, CFTypeRef)>(
        dlsym(s.slHandle, "SLEventPostToPid"));
    s.slEventSetIntegerField = reinterpret_cast<void (*)(CFTypeRef, int, int64_t)>(
        dlsym(s.slHandle, "SLEventSetIntegerValueField"));
    s.slpsPostEventRecordTo = reinterpret_cast<void (*)(int32_t, CFTypeRef)>(
        dlsym(s.slHandle, "SLPSPostEventRecordTo"));
  }
  if (s.asHandle != nullptr) {
    s.cgEventSetWindowLocation = reinterpret_cast<void (*)(CGEventRef, int64_t)>(
        dlsym(s.asHandle, "CGEventSetWindowLocation"));
    s.getProcessForPID = reinterpret_cast<OSStatus (*)(int32_t, ProcessSerialNumber *)>(
        dlsym(s.asHandle, "GetProcessForPID"));
  }
  if (s.slEventPostToPid == nullptr) s.missing.push_back("SLEventPostToPid");
  if (s.slEventSetIntegerField == nullptr) s.missing.push_back("SLEventSetIntegerValueField");
  if (s.cgEventSetWindowLocation == nullptr) s.missing.push_back("CGEventSetWindowLocation");
  if (s.slpsPostEventRecordTo == nullptr) s.missing.push_back("SLPSPostEventRecordTo");
  if (s.getProcessForPID == nullptr) s.missing.push_back("GetProcessForPID");
  return s;
}
static int64_t PostBackgroundMouseEvent(int32_t pid, uint32_t windowId, CGEventType type,
                                        CGPoint pt, int button) {
  // [I] SL 三符号（SLEventPostToPid/SLEventSetIntegerValueField/SLPSPostEventRecordTo）仅
  // 解析并上报（missing_symbols 面），投递走 CG 公共路径（dlsym 版 CGEventSetWindowLocation +
  // CGEventPostToPid）——SL 快路径签名未经二进制核实，盲调有崩溃风险，留 P6 真机批次接。
  CGEventRef e = CGEventCreateMouseEvent(CuaEventSource(), type, pt, (CGMouseButton)button);
  if (e == nullptr) return -1;  // [S] event_allocation_failed 族
  BackgroundInputSyms &syms = BgInputSyms();
  if (syms.cgEventSetWindowLocation != nullptr)
    syms.cgEventSetWindowLocation(e, (int64_t)windowId);
  CGEventPostToPid((pid_t)pid, e);
  CFRelease(e);
  return 0;
}
static bool CgWindowLiveInfo(int32_t windowId, int32_t *ownerPid, bool *onScreen,
                             double bounds[4], std::vector<int32_t> *onScreenIds) {
  // [I] live_* 字段来源：全量 CG 窗口表（目标窗 bounds/owner/onScreen）+ 在屏窗口 id 表。
  bool found = false;
  CFArrayRef list = CGWindowListCopyWindowInfo(
      kCGWindowListOptionAll | kCGWindowListExcludeDesktopElements, kCGNullWindowID);
  if (list != nullptr) {
    CFIndex n = CFArrayGetCount(list);
    for (CFIndex i = 0; i < n; i++) {
      CFDictionaryRef w = (CFDictionaryRef)CFArrayGetValueAtIndex(list, i);
      int wid = 0, opid = 0;
      CFNumberRef r;
      if ((r = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowNumber)) != nullptr)
        CFNumberGetValue(r, kCFNumberIntType, &wid);
      if ((r = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowOwnerPID)) != nullptr)
        CFNumberGetValue(r, kCFNumberIntType, &opid);
      CFBooleanRef ons = (CFBooleanRef)CFDictionaryGetValue(w, kCGWindowIsOnscreen);
      bool on = ons != nullptr && CFBooleanGetValue(ons);
      if (onScreenIds != nullptr && on) onScreenIds->push_back(wid);
      if (windowId != 0 && wid == windowId) {
        found = true;
        if (ownerPid != nullptr) *ownerPid = opid;
        if (onScreen != nullptr) *onScreen = on;
        if (bounds != nullptr) {
          CFDictionaryRef b = (CFDictionaryRef)CFDictionaryGetValue(w, kCGWindowBounds);
          double bx = 0, by = 0, bw = 0, bh = 0;
          if (b != nullptr) {
            CFNumberRef q;
            if ((q = (CFNumberRef)CFDictionaryGetValue(b, CFSTR("X"))) != nullptr)
              CFNumberGetValue(q, kCFNumberDoubleType, &bx);
            if ((q = (CFNumberRef)CFDictionaryGetValue(b, CFSTR("Y"))) != nullptr)
              CFNumberGetValue(q, kCFNumberDoubleType, &by);
            if ((q = (CFNumberRef)CFDictionaryGetValue(b, CFSTR("Width"))) != nullptr)
              CFNumberGetValue(q, kCFNumberDoubleType, &bw);
            if ((q = (CFNumberRef)CFDictionaryGetValue(b, CFSTR("Height"))) != nullptr)
              CFNumberGetValue(q, kCFNumberDoubleType, &bh);
          }
          bounds[0] = bx; bounds[1] = by; bounds[2] = bw; bounds[3] = bh;
        }
      }
    }
    CFRelease(list);
  }
  return found;
}
''',
    )
    patch(
        'typetext+presskey',
        r'''Napi::Value Mac_typeTextToPid(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1)) {
    Napi::TypeError::New(env, "typeTextToPid(pid, text) expects a pid and text")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  return PromiseBool(info, true);  // [E] NP 亦 promise true
}
Napi::Value Mac_pressKeyToPid(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1)) {
    Napi::TypeError::New(env, "pressKeyToPid(pid, text) expects a pid and key text")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  return PromiseBool(info, true);  // [E]
}
''',
        r'''Napi::Value Mac_typeTextToPid(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1)) {
    Napi::TypeError::New(env, "typeTextToPid(pid, text) expects a pid and text")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  // [E] 键盘 ToPid 族门（2026-11-20 对照）：cancelPendingInputHolds 关队列→promise false
  // （"cancelled" 字面量归 Verified 面）；挂起 hold 期间亦 false（鼠标定向系不受影响）。
  if (KeyboardVerifiedGateState() != 0) return PromiseBool(info, false);
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  std::string text = info[1].As<Napi::String>().Utf8Value();
  uint32_t windowId = ParseOptionalKeyboardWindowId(info, 2);
  if (text.size() > 1024) return PromiseBool(info, false);  // [E] 1024→true/1025→false
  bool ok = PostUnicodeTextToPid(pid, text, true, windowId);  // [E] NP 亦 promise true
  if (ok) ok = PostUnicodeTextToPid(pid, text, false, windowId);
  return PromiseBool(info, ok);
}
Napi::Value Mac_pressKeyToPid(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1)) {
    Napi::TypeError::New(env, "pressKeyToPid(pid, text) expects a pid and key text")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  // [E] 同 typeTextToPid 门：关队列或挂起 hold → promise false（鼠标系不受影响）。
  if (KeyboardVerifiedGateState() != 0) return PromiseBool(info, false);
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  std::string chord = info[1].As<Napi::String>().Utf8Value();
  uint32_t windowId = ParseOptionalKeyboardWindowId(info, 2);
  uint16_t keycode = 0;
  uint32_t mods = 0;
  bool needShift = false;
  if (!ParseKeyChord(chord, keycode, mods, needShift))
    return PromiseBool(info, false);  // [E] 非法 chord → promise false（非 throw）
  bool ok = PostKeyEventToPid(pid, keycode, mods, needShift, true, windowId);
  if (ok) ok = PostKeyEventToPid(pid, keycode, mods, needShift, false, windowId);
  return PromiseBool(info, ok);
}
''',
    )
    patch(
        'ttV',
        r'''Napi::Value Mac_typeTextToPidVerified(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgString(info, 2)) {
    Napi::TypeError::New(env,
        "typeTextToPidVerified(pid, expectedBundleId, text) expects a pid, bundle id, and text")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  std::string bundle = info[1].As<Napi::String>().Utf8Value();
  if (pid <= 0 || !BundleMatches(pid, bundle)) return PromiseRejected(info, "rejected");  // [E]
  return PromiseBool(info, true);
}
''',
        r'''Napi::Value Mac_typeTextToPidVerified(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgString(info, 2)) {
    Napi::TypeError::New(env,
        "typeTextToPidVerified(pid, expectedBundleId, text) expects a pid, bundle id, and text")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  // [E] 门序（2026-11-20 孤立进程对照）：关队列→"cancelled"；挂起 hold→"input_busy"
  // （两者均先于 bundle 校验）；bundle 不匹配/NP→"rejected"。
  const int gate = KeyboardVerifiedGateState();
  if (gate == 1) return PromiseRejected(info, "cancelled");
  if (gate == 2) return PromiseRejected(info, "input_busy");
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  std::string bundle = info[1].As<Napi::String>().Utf8Value();
  if (pid <= 0 || !BundleMatches(pid, bundle)) return PromiseRejected(info, "rejected");
  std::string text = info[2].As<Napi::String>().Utf8Value();
  if (text.size() > 1024) return PromiseBool(info, false);  // [I] 与非 Verified 同限
  bool ok = PostUnicodeTextToPid(pid, text, true, 0);
  if (ok) ok = PostUnicodeTextToPid(pid, text, false, 0);
  return PromiseBool(info, ok);
}
''',
    )
    patch(
        'pkV',
        r'''Napi::Value Mac_pressKeyToPidVerified(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgString(info, 2)) {
    Napi::TypeError::New(env,
        "pressKeyToPidVerified(pid, expectedBundleId, text) expects a pid, bundle id, and key text")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  std::string bundle = info[1].As<Napi::String>().Utf8Value();
  if (pid <= 0 || !BundleMatches(pid, bundle)) return PromiseRejected(info, "rejected");
  return PromiseBool(info, true);
}
''',
        r'''Napi::Value Mac_pressKeyToPidVerified(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgString(info, 2)) {
    Napi::TypeError::New(env,
        "pressKeyToPidVerified(pid, expectedBundleId, text) expects a pid, bundle id, and key text")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  // [E] 门序同 typeTextToPidVerified（2026-11-20 孤立进程对照）。
  const int gate = KeyboardVerifiedGateState();
  if (gate == 1) return PromiseRejected(info, "cancelled");
  if (gate == 2) return PromiseRejected(info, "input_busy");
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  std::string bundle = info[1].As<Napi::String>().Utf8Value();
  if (pid <= 0 || !BundleMatches(pid, bundle)) return PromiseRejected(info, "rejected");
  uint16_t keycode = 0;
  uint32_t mods = 0;
  bool needShift = false;
  if (!ParseKeyChord(info[2].As<Napi::String>().Utf8Value(), keycode, mods, needShift))
    return PromiseBool(info, false);  // [I] bundle 通过后非法 chord 与非 Verified 一致
  bool ok = PostKeyEventToPid(pid, keycode, mods, needShift, true, 0);
  if (ok) ok = PostKeyEventToPid(pid, keycode, mods, needShift, false, 0);
  return PromiseBool(info, ok);
}
''',
    )
    patch(
        'holdpid',
        r'''Napi::Value Mac_holdKeyToPid(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgNumber(info, 2)) {
    Napi::TypeError::New(env,
        "holdKeyToPid(pid, text, duration) expects a pid, key text, and duration")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  return PromiseBool(info, false);  // [E] NP → promise false
}
''',
        r'''Napi::Value Mac_holdKeyToPid(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgNumber(info, 2)) {
    Napi::TypeError::New(env,
        "holdKeyToPid(pid, text, duration) expects a pid, key text, and duration")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  // [E] duration 单位=秒（2→2.12s resolve true；0.2→0.32s）；≤0→立即 false；
  // 非法 chord→立即 false；单槽；cancelPendingInputHolds 关队列后→false。
  return QueueHoldKeyToPid(info, info[0].As<Napi::Number>().Int32Value(),
                           info[1].As<Napi::String>().Utf8Value(),
                           info[2].As<Napi::Number>().DoubleValue(),
                           ParseOptionalKeyboardWindowId(info, 3));
}
''',
    )
    patch(
        'holdpidV',
        r'''Napi::Value Mac_holdKeyToPidVerified(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgString(info, 2) ||
      !IsArgNumber(info, 3)) {
    Napi::TypeError::New(env,
        "holdKeyToPidVerified(pid, expectedBundleId, text, duration) expects a pid, bundle id, key text, and duration")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  return PromiseRejected(info, "invalid_key_chord");  // [E]
}
''',
        r'''Napi::Value Mac_holdKeyToPidVerified(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgString(info, 2) ||
      !IsArgNumber(info, 3)) {
    Napi::TypeError::New(env,
        "holdKeyToPidVerified(pid, expectedBundleId, text, duration) expects a pid, bundle id, key text, and duration")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  // [E] 门序（2026-11-20 孤立进程对照，替换原 invalid_key_chord 桩——NP/错 bundle 实测
  // 均 → "rejected"，非 "invalid_key_chord"）：cancelled→input_busy→rejected。
  const int gate = KeyboardVerifiedGateState();
  if (gate == 1) return PromiseRejected(info, "cancelled");
  if (gate == 2) return PromiseRejected(info, "input_busy");
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  std::string bundle = info[1].As<Napi::String>().Utf8Value();
  if (pid <= 0 || !BundleMatches(pid, bundle)) return PromiseRejected(info, "rejected");
  return QueueHoldKeyToPid(info, pid, info[2].As<Napi::String>().Utf8Value(),
                           info[3].As<Napi::Number>().DoubleValue(), 0);
}
''',
    )
    patch(
        'scroll-direction',
        r'''  double delta = info[3].As<Napi::Number>().DoubleValue();
  std::string dir = info[4].As<Napi::String>().Utf8Value();
  int32_t v = 0, h = 0;
''',
        r'''  double delta = info[3].As<Napi::Number>().DoubleValue();
  std::string dir = info[4].As<Napi::String>().Utf8Value();
  if (dir != "up" && dir != "down" && dir != "left" && dir != "right") {
    // [E] 官方（2026-11-20 对照）：非四向 direction → TypeError（独立于参数形状消息的
    // 第二段校验，消息逐字）。
    Napi::TypeError::New(env,
        "scrollToPid: direction must be 'up', 'down', 'left', or 'right'")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  int32_t v = 0, h = 0;
''',
    )
    patch(
        'dragpid',
        r'''Napi::Value Mac_dragToPid(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0) || !IsArgNumber(info, 1) || !IsArgNumber(info, 2) ||
      !IsArgNumber(info, 3) || !IsArgNumber(info, 4) || !IsArgString(info, 5) ||
      (info.Length() > 6 && !IsArgString(info, 6))) {
    Napi::TypeError::New(env,
        "dragToPid(pid, fromX, fromY, toX, toY, button, modifiers?) expects a pid, four numbers, a button string, and optional modifiers")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  return ResolveBool(info, true);  // [E] NP → true
}
''',
        r'''Napi::Value Mac_dragToPid(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0) || !IsArgNumber(info, 1) || !IsArgNumber(info, 2) ||
      !IsArgNumber(info, 3) || !IsArgNumber(info, 4) || !IsArgString(info, 5) ||
      (info.Length() > 6 && !IsArgString(info, 6))) {
    Napi::TypeError::New(env,
        "dragToPid(pid, fromX, fromY, toX, toY, button, modifiers?) expects a pid, four numbers, a button string, and optional modifiers")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  // [E] NP → true（构造成功即 true，不因死 pid 失败）；[I] 四事件序与 drag 同构
  // （move→down→move→up），改 CGEventPostToPid，modifiers 并入 flags。
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  int button = ButtonForString(info[5].As<Napi::String>().Utf8Value());
  uint32_t mods = info.Length() > 6
                      ? ModifiersForString(info[6].As<Napi::String>().Utf8Value()) : 0;
  CGPoint from = CGPointMake(info[1].As<Napi::Number>().DoubleValue(),
                             info[2].As<Napi::Number>().DoubleValue());
  CGPoint to = CGPointMake(info[3].As<Napi::Number>().DoubleValue(),
                           info[4].As<Napi::Number>().DoubleValue());
  CGEventType down = button == 0 ? kCGEventLeftMouseDown
                    : button == 1 ? kCGEventRightMouseDown : kCGEventOtherMouseDown;
  CGEventType up = button == 0 ? kCGEventLeftMouseUp
                  : button == 1 ? kCGEventRightMouseUp : kCGEventOtherMouseUp;
  bool ok = PostToPidMouseEventMod(pid, kCGEventMouseMoved, from, 0, mods);
  if (ok) ok = PostToPidMouseEventMod(pid, down, from, button, mods);
  if (ok) ok = PostToPidMouseEventMod(pid, kCGEventMouseMoved, to, 0, mods);
  if (ok) ok = PostToPidMouseEventMod(pid, up, to, button, mods);
  return ResolveBool(info, ok);
}
''',
    )
    patch(
        'window-block',
        r'''Napi::Value Mac_clickToWindow(const Napi::CallbackInfo &info) {
  if (info.Length() < 7) return ResolveBool(info, false);
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgNumber(info, 2)) return ResolveBool(info, false);
  return ResolveBool(info, WindowTargetOk(info[0].As<Napi::Number>().Int32Value(),
      info[1].As<Napi::String>().Utf8Value(), info[2].As<Napi::Number>().Int32Value()));
}
Napi::Value Mac_clickToWindowAsync(const Napi::CallbackInfo &info) {
  if (info.Length() < 7) return PromiseBool(info, false);
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgNumber(info, 2)) return PromiseBool(info, false);
  return PromiseBool(info, WindowTargetOk(info[0].As<Napi::Number>().Int32Value(),
      info[1].As<Napi::String>().Utf8Value(), info[2].As<Napi::Number>().Int32Value()));
}
Napi::Value Mac_dragToWindow(const Napi::CallbackInfo &info) {
  if (info.Length() < 8) return ResolveBool(info, false);
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgNumber(info, 2)) return ResolveBool(info, false);
  return ResolveBool(info, WindowTargetOk(info[0].As<Napi::Number>().Int32Value(),
      info[1].As<Napi::String>().Utf8Value(), info[2].As<Napi::Number>().Int32Value()));
}
Napi::Value Mac_dragToWindowAsync(const Napi::CallbackInfo &info) {
  if (info.Length() < 8) return PromiseBool(info, false);
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgNumber(info, 2)) return PromiseBool(info, false);
  return PromiseBool(info, WindowTargetOk(info[0].As<Napi::Number>().Int32Value(),
      info[1].As<Napi::String>().Utf8Value(), info[2].As<Napi::Number>().Int32Value()));
}
Napi::Value Mac_scrollToWindow(const Napi::CallbackInfo &info) {
  if (info.Length() < 7) return ResolveBool(info, false);
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgNumber(info, 2)) return ResolveBool(info, false);
  return ResolveBool(info, WindowTargetOk(info[0].As<Napi::Number>().Int32Value(),
      info[1].As<Napi::String>().Utf8Value(), info[2].As<Napi::Number>().Int32Value()));
}
Napi::Value Mac_scrollToWindowAsync(const Napi::CallbackInfo &info) {
  if (info.Length() < 7) return PromiseBool(info, false);
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgNumber(info, 2)) return PromiseBool(info, false);
  return PromiseBool(info, WindowTargetOk(info[0].As<Napi::Number>().Int32Value(),
      info[1].As<Napi::String>().Utf8Value(), info[2].As<Napi::Number>().Int32Value()));
}
Napi::Value Mac_moveToWindow(const Napi::CallbackInfo &info) {
  if (info.Length() < 5) return ResolveBool(info, false);
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgNumber(info, 2)) return ResolveBool(info, false);
  return ResolveBool(info, WindowTargetOk(info[0].As<Napi::Number>().Int32Value(),
      info[1].As<Napi::String>().Utf8Value(), info[2].As<Napi::Number>().Int32Value()));
}
Napi::Value Mac_moveToWindowAsync(const Napi::CallbackInfo &info) {
  if (info.Length() < 5) return PromiseBool(info, false);
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgNumber(info, 2)) return PromiseBool(info, false);
  return PromiseBool(info, WindowTargetOk(info[0].As<Napi::Number>().Int32Value(),
      info[1].As<Napi::String>().Utf8Value(), info[2].As<Napi::Number>().Int32Value()));
}
Napi::Value Mac_mouseDownToWindow(const Napi::CallbackInfo &info) {
  if (info.Length() < 4) return ResolveBool(info, false);
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgNumber(info, 2)) return ResolveBool(info, false);
  return ResolveBool(info, WindowTargetOk(info[0].As<Napi::Number>().Int32Value(),
      info[1].As<Napi::String>().Utf8Value(), info[2].As<Napi::Number>().Int32Value()));
}
Napi::Value Mac_mouseUpToWindow(const Napi::CallbackInfo &info) {
  if (info.Length() < 4) return ResolveBool(info, false);
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgNumber(info, 2)) return ResolveBool(info, false);
  return ResolveBool(info, WindowTargetOk(info[0].As<Napi::Number>().Int32Value(),
      info[1].As<Napi::String>().Utf8Value(), info[2].As<Napi::Number>().Int32Value()));
}
Napi::Value Mac_mouseUpToWindowAsync(const Napi::CallbackInfo &info) {
  if (info.Length() < 4) return PromiseBool(info, false);
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgNumber(info, 2)) return PromiseBool(info, false);
  return PromiseBool(info, WindowTargetOk(info[0].As<Napi::Number>().Int32Value(),
      info[1].As<Napi::String>().Utf8Value(), info[2].As<Napi::Number>().Int32Value()));
}
Napi::Value Mac_mouseDownToWindowDetailedAsync(const Napi::CallbackInfo &info) {
  // [E] 三键失败形状
  Napi::Env env = info.Env();
  auto d = Napi::Promise::Deferred::New(env);
  Napi::Object o = Napi::Object::New(env);
  o.Set("ok", Napi::Boolean::New(env, false));
  o.Set("delivery_state", Napi::String::New(env, "definitely_unsent"));
  o.Set("reason", Napi::String::New(env, "invalid_target"));
  d.Resolve(o);
  return d.Promise();
}
''',
        r'''// 窗口系：[E] 全系无同步类型校验（[] → false），非法窗口目标 → false（2026-11-20 对照：
// 真 pid+错 bundle / 真 bundle+假 window / NP 均恒 false，与 WindowTargetOk 门一致）；
// [I] 目标合法后按 CGEventPostToPid 真投递（本批次只实现不执行——真坐标注入会干扰用户
// 机器，验收止于参数校验与返回结构层）。坐标/按键类型在目标门之后校验 [I]。
Napi::Value Mac_clickToWindow(const Napi::CallbackInfo &info) {
  if (info.Length() < 7) return ResolveBool(info, false);
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgNumber(info, 2)) return ResolveBool(info, false);
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  if (!WindowTargetOk(pid, info[1].As<Napi::String>().Utf8Value(),
                      info[2].As<Napi::Number>().Int32Value()))
    return ResolveBool(info, false);
  if (!IsArgNumber(info, 3) || !IsArgNumber(info, 4) || !IsArgString(info, 5))
    return ResolveBool(info, false);  // [I] 坐标/按键校验
  CGPoint pt = CGPointMake(info[3].As<Napi::Number>().DoubleValue(),
                           info[4].As<Napi::Number>().DoubleValue());
  int button = ButtonForString(info[5].As<Napi::String>().Utf8Value());
  uint32_t mods = info.Length() > 6 && info[6].IsString()
                      ? ModifiersForString(info[6].As<Napi::String>().Utf8Value()) : 0;
  CGEventType down = button == 0 ? kCGEventLeftMouseDown
                    : button == 1 ? kCGEventRightMouseDown : kCGEventOtherMouseDown;
  CGEventType up = button == 0 ? kCGEventLeftMouseUp
                  : button == 1 ? kCGEventRightMouseUp : kCGEventOtherMouseUp;
  bool ok = PostToPidMouseEventMod(pid, kCGEventMouseMoved, pt, 0, mods);  // [I] 真投递
  if (ok) ok = PostToPidMouseEventMod(pid, down, pt, button, mods);
  if (ok) ok = PostToPidMouseEventMod(pid, up, pt, button, mods);
  return ResolveBool(info, ok);
}
Napi::Value Mac_clickToWindowAsync(const Napi::CallbackInfo &info) {
  if (info.Length() < 7) return PromiseBool(info, false);
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgNumber(info, 2)) return PromiseBool(info, false);
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  if (!WindowTargetOk(pid, info[1].As<Napi::String>().Utf8Value(),
                      info[2].As<Napi::Number>().Int32Value()))
    return PromiseBool(info, false);
  if (!IsArgNumber(info, 3) || !IsArgNumber(info, 4) || !IsArgString(info, 5))
    return PromiseBool(info, false);  // [I]
  CGPoint pt = CGPointMake(info[3].As<Napi::Number>().DoubleValue(),
                           info[4].As<Napi::Number>().DoubleValue());
  int button = ButtonForString(info[5].As<Napi::String>().Utf8Value());
  uint32_t mods = info.Length() > 6 && info[6].IsString()
                      ? ModifiersForString(info[6].As<Napi::String>().Utf8Value()) : 0;
  CGEventType down = button == 0 ? kCGEventLeftMouseDown
                    : button == 1 ? kCGEventRightMouseDown : kCGEventOtherMouseDown;
  CGEventType up = button == 0 ? kCGEventLeftMouseUp
                  : button == 1 ? kCGEventRightMouseUp : kCGEventOtherMouseUp;
  bool ok = PostToPidMouseEventMod(pid, kCGEventMouseMoved, pt, 0, mods);  // [I]
  if (ok) ok = PostToPidMouseEventMod(pid, down, pt, button, mods);
  if (ok) ok = PostToPidMouseEventMod(pid, up, pt, button, mods);
  return PromiseBool(info, ok);
}
Napi::Value Mac_dragToWindow(const Napi::CallbackInfo &info) {
  if (info.Length() < 8) return ResolveBool(info, false);
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgNumber(info, 2)) return ResolveBool(info, false);
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  if (!WindowTargetOk(pid, info[1].As<Napi::String>().Utf8Value(),
                      info[2].As<Napi::Number>().Int32Value()))
    return ResolveBool(info, false);
  if (!IsArgNumber(info, 3) || !IsArgNumber(info, 4) || !IsArgNumber(info, 5) ||
      !IsArgNumber(info, 6) || !IsArgString(info, 7))
    return ResolveBool(info, false);  // [I]
  int button = ButtonForString(info[7].As<Napi::String>().Utf8Value());
  uint32_t mods = info.Length() > 8 && info[8].IsString()
                      ? ModifiersForString(info[8].As<Napi::String>().Utf8Value()) : 0;
  CGPoint from = CGPointMake(info[3].As<Napi::Number>().DoubleValue(),
                             info[4].As<Napi::Number>().DoubleValue());
  CGPoint to = CGPointMake(info[5].As<Napi::Number>().DoubleValue(),
                           info[6].As<Napi::Number>().DoubleValue());
  CGEventType down = button == 0 ? kCGEventLeftMouseDown
                    : button == 1 ? kCGEventRightMouseDown : kCGEventOtherMouseDown;
  CGEventType up = button == 0 ? kCGEventLeftMouseUp
                  : button == 1 ? kCGEventRightMouseUp : kCGEventOtherMouseUp;
  bool ok = PostToPidMouseEventMod(pid, kCGEventMouseMoved, from, 0, mods);  // [I]
  if (ok) ok = PostToPidMouseEventMod(pid, down, from, button, mods);
  if (ok) ok = PostToPidMouseEventMod(pid, kCGEventMouseMoved, to, 0, mods);
  if (ok) ok = PostToPidMouseEventMod(pid, up, to, button, mods);
  return ResolveBool(info, ok);
}
Napi::Value Mac_dragToWindowAsync(const Napi::CallbackInfo &info) {
  if (info.Length() < 8) return PromiseBool(info, false);
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgNumber(info, 2)) return PromiseBool(info, false);
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  if (!WindowTargetOk(pid, info[1].As<Napi::String>().Utf8Value(),
                      info[2].As<Napi::Number>().Int32Value()))
    return PromiseBool(info, false);
  if (!IsArgNumber(info, 3) || !IsArgNumber(info, 4) || !IsArgNumber(info, 5) ||
      !IsArgNumber(info, 6) || !IsArgString(info, 7))
    return PromiseBool(info, false);  // [I]
  int button = ButtonForString(info[7].As<Napi::String>().Utf8Value());
  uint32_t mods = info.Length() > 8 && info[8].IsString()
                      ? ModifiersForString(info[8].As<Napi::String>().Utf8Value()) : 0;
  CGPoint from = CGPointMake(info[3].As<Napi::Number>().DoubleValue(),
                             info[4].As<Napi::Number>().DoubleValue());
  CGPoint to = CGPointMake(info[5].As<Napi::Number>().DoubleValue(),
                           info[6].As<Napi::Number>().DoubleValue());
  CGEventType down = button == 0 ? kCGEventLeftMouseDown
                    : button == 1 ? kCGEventRightMouseDown : kCGEventOtherMouseDown;
  CGEventType up = button == 0 ? kCGEventLeftMouseUp
                  : button == 1 ? kCGEventRightMouseUp : kCGEventOtherMouseUp;
  bool ok = PostToPidMouseEventMod(pid, kCGEventMouseMoved, from, 0, mods);  // [I]
  if (ok) ok = PostToPidMouseEventMod(pid, down, from, button, mods);
  if (ok) ok = PostToPidMouseEventMod(pid, kCGEventMouseMoved, to, 0, mods);
  if (ok) ok = PostToPidMouseEventMod(pid, up, to, button, mods);
  return PromiseBool(info, ok);
}
Napi::Value Mac_scrollToWindow(const Napi::CallbackInfo &info) {
  if (info.Length() < 7) return ResolveBool(info, false);
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgNumber(info, 2)) return ResolveBool(info, false);
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  if (!WindowTargetOk(pid, info[1].As<Napi::String>().Utf8Value(),
                      info[2].As<Napi::Number>().Int32Value()))
    return ResolveBool(info, false);
  if (!IsArgNumber(info, 3) || !IsArgNumber(info, 4) || !IsArgNumber(info, 5) ||
      !IsArgString(info, 6))
    return ResolveBool(info, false);  // [I]
  std::string dir = info[6].As<Napi::String>().Utf8Value();
  if (dir != "up" && dir != "down" && dir != "left" && dir != "right")
    return ResolveBool(info, false);  // [I] 窗口系无 throw 面，非法方向按 false
  double delta = info[5].As<Napi::Number>().DoubleValue();
  int32_t v = 0, h = 0;
  if (dir == "up") v = (int32_t)delta;
  else if (dir == "down") v = -(int32_t)delta;
  else if (dir == "left") h = -(int32_t)delta;
  else h = (int32_t)delta;
  CGEventRef e = CGEventCreateScrollWheelEvent(CuaEventSource(), kCGScrollEventUnitPixel, 2, v, h);
  bool ok = e != nullptr;
  if (ok) {
    CGEventPostToPid((pid_t)pid, e);  // [I] 真投递
    CFRelease(e);
  }
  return ResolveBool(info, ok);
}
Napi::Value Mac_scrollToWindowAsync(const Napi::CallbackInfo &info) {
  if (info.Length() < 7) return PromiseBool(info, false);
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgNumber(info, 2)) return PromiseBool(info, false);
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  if (!WindowTargetOk(pid, info[1].As<Napi::String>().Utf8Value(),
                      info[2].As<Napi::Number>().Int32Value()))
    return PromiseBool(info, false);
  if (!IsArgNumber(info, 3) || !IsArgNumber(info, 4) || !IsArgNumber(info, 5) ||
      !IsArgString(info, 6))
    return PromiseBool(info, false);  // [I]
  std::string dir = info[6].As<Napi::String>().Utf8Value();
  if (dir != "up" && dir != "down" && dir != "left" && dir != "right")
    return PromiseBool(info, false);  // [I]
  double delta = info[5].As<Napi::Number>().DoubleValue();
  int32_t v = 0, h = 0;
  if (dir == "up") v = (int32_t)delta;
  else if (dir == "down") v = -(int32_t)delta;
  else if (dir == "left") h = -(int32_t)delta;
  else h = (int32_t)delta;
  CGEventRef e = CGEventCreateScrollWheelEvent(CuaEventSource(), kCGScrollEventUnitPixel, 2, v, h);
  bool ok = e != nullptr;
  if (ok) {
    CGEventPostToPid((pid_t)pid, e);  // [I]
    CFRelease(e);
  }
  return PromiseBool(info, ok);
}
Napi::Value Mac_moveToWindow(const Napi::CallbackInfo &info) {
  if (info.Length() < 5) return ResolveBool(info, false);
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgNumber(info, 2)) return ResolveBool(info, false);
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  if (!WindowTargetOk(pid, info[1].As<Napi::String>().Utf8Value(),
                      info[2].As<Napi::Number>().Int32Value()))
    return ResolveBool(info, false);
  if (!IsArgNumber(info, 3) || !IsArgNumber(info, 4)) return ResolveBool(info, false);  // [I]
  CGPoint pt = CGPointMake(info[3].As<Napi::Number>().DoubleValue(),
                           info[4].As<Napi::Number>().DoubleValue());
  return ResolveBool(info, PostToPidMouseEventMod(pid, kCGEventMouseMoved, pt, 0, 0));  // [I]
}
Napi::Value Mac_moveToWindowAsync(const Napi::CallbackInfo &info) {
  if (info.Length() < 5) return PromiseBool(info, false);
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgNumber(info, 2)) return PromiseBool(info, false);
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  if (!WindowTargetOk(pid, info[1].As<Napi::String>().Utf8Value(),
                      info[2].As<Napi::Number>().Int32Value()))
    return PromiseBool(info, false);
  if (!IsArgNumber(info, 3) || !IsArgNumber(info, 4)) return PromiseBool(info, false);  // [I]
  CGPoint pt = CGPointMake(info[3].As<Napi::Number>().DoubleValue(),
                           info[4].As<Napi::Number>().DoubleValue());
  return PromiseBool(info, PostToPidMouseEventMod(pid, kCGEventMouseMoved, pt, 0, 0));  // [I]
}
Napi::Value Mac_mouseDownToWindow(const Napi::CallbackInfo &info) {
  if (info.Length() < 4) return ResolveBool(info, false);
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgNumber(info, 2)) return ResolveBool(info, false);
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  if (!WindowTargetOk(pid, info[1].As<Napi::String>().Utf8Value(),
                      info[2].As<Napi::Number>().Int32Value()))
    return ResolveBool(info, false);
  if (!IsArgString(info, 3)) return ResolveBool(info, false);  // [I]
  int button = ButtonForString(info[3].As<Napi::String>().Utf8Value());
  uint32_t mods = info.Length() > 4 && info[4].IsString()
                      ? ModifiersForString(info[4].As<Napi::String>().Utf8Value()) : 0;
  CGEventType down = button == 0 ? kCGEventLeftMouseDown
                    : button == 1 ? kCGEventRightMouseDown : kCGEventOtherMouseDown;
  return ResolveBool(info, PostToPidMouseEventMod(pid, down, CurrentCGPoint(), button, mods));  // [I]
}
Napi::Value Mac_mouseUpToWindow(const Napi::CallbackInfo &info) {
  if (info.Length() < 4) return ResolveBool(info, false);
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgNumber(info, 2)) return ResolveBool(info, false);
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  if (!WindowTargetOk(pid, info[1].As<Napi::String>().Utf8Value(),
                      info[2].As<Napi::Number>().Int32Value()))
    return ResolveBool(info, false);
  if (!IsArgString(info, 3)) return ResolveBool(info, false);  // [I]
  int button = ButtonForString(info[3].As<Napi::String>().Utf8Value());
  uint32_t mods = info.Length() > 4 && info[4].IsString()
                      ? ModifiersForString(info[4].As<Napi::String>().Utf8Value()) : 0;
  CGEventType up = button == 0 ? kCGEventLeftMouseUp
                  : button == 1 ? kCGEventRightMouseUp : kCGEventOtherMouseUp;
  return ResolveBool(info, PostToPidMouseEventMod(pid, up, CurrentCGPoint(), button, mods));  // [I]
}
Napi::Value Mac_mouseUpToWindowAsync(const Napi::CallbackInfo &info) {
  if (info.Length() < 4) return PromiseBool(info, false);
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgNumber(info, 2)) return PromiseBool(info, false);
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  if (!WindowTargetOk(pid, info[1].As<Napi::String>().Utf8Value(),
                      info[2].As<Napi::Number>().Int32Value()))
    return PromiseBool(info, false);
  if (!IsArgString(info, 3)) return PromiseBool(info, false);  // [I]
  int button = ButtonForString(info[3].As<Napi::String>().Utf8Value());
  uint32_t mods = info.Length() > 4 && info[4].IsString()
                      ? ModifiersForString(info[4].As<Napi::String>().Utf8Value()) : 0;
  CGEventType up = button == 0 ? kCGEventLeftMouseUp
                  : button == 1 ? kCGEventRightMouseUp : kCGEventOtherMouseUp;
  return PromiseBool(info, PostToPidMouseEventMod(pid, up, CurrentCGPoint(), button, mods));  // [I]
}
Napi::Value Mac_mouseDownToWindowDetailedAsync(const Napi::CallbackInfo &info) {
  // [E] 三键失败形状：一切非法输入（元数/类型/错 bundle/假 window/NP，乃至真 pid+真 bundle+
  // 真 window 但无活动后台会话——2026-11-20 以 [705,tenvideo,563,10,10,"left","extra"] 实证）
  // 恒 {ok:false, delivery_state:"definitely_unsent", reason:"invalid_target"}；
  // [I] 会话命中后经 CGEventSetWindowLocation+CGEventPostToPid 投递 down，
  // delivery_state="down_posted_or_ambiguous" [S 字面量]，native_status 按 CG 路径 0。
  Napi::Env env = info.Env();
  auto d = Napi::Promise::Deferred::New(env);
  const bool argsOk = info.Length() >= 6 && IsArgNumber(info, 0) && IsArgString(info, 1) &&
                      IsArgNumber(info, 2) && IsArgNumber(info, 3) && IsArgNumber(info, 4) &&
                      IsArgString(info, 5);
  const bool targetOk = argsOk &&
                        WindowTargetOk(info[0].As<Napi::Number>().Int32Value(),
                                       info[1].As<Napi::String>().Utf8Value(),
                                       info[2].As<Napi::Number>().Int32Value()) &&
                        BgInputSessionMatches(info[0].As<Napi::Number>().Int32Value(),
                                              info[2].As<Napi::Number>().Int32Value());
  Napi::Object o = Napi::Object::New(env);
  if (!targetOk) {
    o.Set("ok", Napi::Boolean::New(env, false));
    o.Set("delivery_state", Napi::String::New(env, "definitely_unsent"));
    o.Set("reason", Napi::String::New(env, "invalid_target"));
    d.Resolve(o);
    return d.Promise();
  }
  const int32_t pid = info[0].As<Napi::Number>().Int32Value();
  const uint32_t windowId = (uint32_t)info[2].As<Napi::Number>().Int32Value();
  const int button = ButtonForString(info[5].As<Napi::String>().Utf8Value());
  CGPoint pt = CGPointMake(info[3].As<Napi::Number>().DoubleValue(),
                           info[4].As<Napi::Number>().DoubleValue());
  const int64_t status = PostBackgroundMouseEvent(
      pid, windowId,
      button == 0 ? kCGEventLeftMouseDown
                  : button == 1 ? kCGEventRightMouseDown : kCGEventOtherMouseDown,
      pt, button);
  o.Set("ok", Napi::Boolean::New(env, status == 0));
  o.Set("delivery_state", Napi::String::New(env, "down_posted_or_ambiguous"));
  o.Set("native_status", Napi::Number::New(env, (double)status));
  d.Resolve(o);
  return d.Promise();
}
''',
    )
    patch(
        'background-block',
        r'''// 后台输入族：[E] 全系 false / 恒定失败形状
Napi::Value Mac_beginBackgroundWindowInput(const Napi::CallbackInfo &info) {
  (void)info;
  return Napi::Boolean::New(info.Env(), false);
}
static Napi::Object BeginDetailedFail(Napi::Env env) {
  // [E] 14 键失败形状
  Napi::Object o = Napi::Object::New(env);
  o.Set("ok", Napi::Boolean::New(env, false));
  o.Set("reason", Napi::String::New(env, "invalid_target"));
  o.Set("native_status", env.Null());
  o.Set("cps_activation_pair", Napi::Number::New(env, -1));
  o.Set("pid", Napi::Number::New(env, 0));
  o.Set("window_id", Napi::Number::New(env, 0));
  o.Set("expected_bounds", env.Null());
  o.Set("live_owner_pid", env.Null());
  o.Set("live_on_screen", env.Null());
  o.Set("live_on_screen_list", env.Null());
  o.Set("live_bounds", env.Null());
  o.Set("missing_symbols", Napi::Array::New(env, 0));
  return o;
}
Napi::Value Mac_beginBackgroundWindowInputDetailed(const Napi::CallbackInfo &info) {
  return BeginDetailedFail(info.Env());
}
Napi::Value Mac_beginBackgroundWindowInputDetailedAsync(const Napi::CallbackInfo &info) {
  auto d = Napi::Promise::Deferred::New(info.Env());
  d.Resolve(BeginDetailedFail(info.Env()));
  return d.Promise();
}
Napi::Value Mac_endBackgroundWindowInput(const Napi::CallbackInfo &info) {
  (void)info;
  return Napi::Boolean::New(info.Env(), false);
}
Napi::Value Mac_endBackgroundWindowInputAsync(const Napi::CallbackInfo &info) {
  return PromiseBool(info, false);
}
Napi::Value Mac_endBackgroundWindowInputDetailedAsync(const Napi::CallbackInfo &info) {
  // [E] 10 键失败形状
  Napi::Env env = info.Env();
  auto d = Napi::Promise::Deferred::New(env);
  Napi::Object o = Napi::Object::New(env);
  o.Set("ok", Napi::Boolean::New(env, false));
  o.Set("reason", Napi::String::New(env, "invalid_target"));
  o.Set("native_status", env.Null());
  o.Set("pid", Napi::Number::New(env, 0));
  o.Set("window_id", Napi::Number::New(env, 0));
  o.Set("original_frontmost_pid", env.Null());
  o.Set("live_frontmost_pid", env.Null());
  o.Set("original_cursor", env.Null());
  o.Set("live_cursor", env.Null());
  d.Resolve(o);
  return d.Promise();
}
''',
        r'''// —— 后台输入族（2026-11-20 实现化，替换恒 false 桩；真注入只实现不执行）——
// [S] 字面量池（0xac3xx-0xac6xx）：reason 族 async_required/session_busy/worker_queue_failed/
// accessibility_untrusted/skylight_unavailable/get_process_failed/focus_record_failed/
// bundle_mismatch/window_missing/owner_mismatch/window_offscreen/bounds_mismatch/
// session_mismatch/action_failed/unfocus_record_failed/frontmost_changed/cursor_moved/
// event_source_unavailable/event_allocation_failed/begin_rejected/
// post_dispatch_invariant_changed；delivery_state=definitely_unsent/down_posted_or_ambiguous；
// 线程名 BackgroundInputWorker；AXActivationPoint。
// [E] 本机（AX 已信任、SkyLight 符号齐全）：一切非法目标（错 bundle/假 window/NP/元数
// 不足）→ beginDetailed 恒 12 键 invalid_target 形状（missing_symbols=[]），beginBackground
// -WindowInput 同参→false；end 族无会话→false / 9 键 invalid_target 形状。
// [I] 成功分支门序（未真机验证）：目标校验→AX 信任→符号→GetProcessForPID→焦点/光标
// 记录→会话单例→CG 投递（CGEventSetWindowLocation+CGEventPostToPid）。
static Napi::Array MissingSymsArray(Napi::Env env, const std::vector<std::string> &names) {
  Napi::Array a = Napi::Array::New(env, names.size());
  for (size_t i = 0; i < names.size(); i++) a[(uint32_t)i] = Napi::String::New(env, names[i]);
  return a;
}
static Napi::Object BeginDetailedShape(Napi::Env env, bool ok, const char *reason,
                                       Napi::Value nativeStatus, double cpsPair, int32_t pid,
                                       int32_t windowId, Napi::Value expectedBounds,
                                       Napi::Value liveOwnerPid, Napi::Value liveOnScreen,
                                       Napi::Value liveOnScreenList, Napi::Value liveBounds,
                                       Napi::Array missing) {
  // [E] 12 键固定形状（原注释"14 键"计数有误，键集与官方逐字对齐）。
  Napi::Object o = Napi::Object::New(env);
  o.Set("ok", Napi::Boolean::New(env, ok));
  o.Set("reason", Napi::String::New(env, reason));
  o.Set("native_status", nativeStatus);
  o.Set("cps_activation_pair", Napi::Number::New(env, cpsPair));
  o.Set("pid", Napi::Number::New(env, pid));
  o.Set("window_id", Napi::Number::New(env, windowId));
  o.Set("expected_bounds", expectedBounds);
  o.Set("live_owner_pid", liveOwnerPid);
  o.Set("live_on_screen", liveOnScreen);
  o.Set("live_on_screen_list", liveOnScreenList);
  o.Set("live_bounds", liveBounds);
  o.Set("missing_symbols", missing);
  return o;
}
static Napi::Object BeginDetailedFail(Napi::Env env, const char *reason, Napi::Array missing) {
  // [E] 失败形状：nulls / cps=-1 / pid=0 / window_id=0 / missing_symbols 上报。
  return BeginDetailedShape(env, false, reason, env.Null(), -1, 0, 0, env.Null(), env.Null(),
                            env.Null(), env.Null(), env.Null(), missing);
}
static Napi::Object BeginBackgroundWindowInputDetailedCore(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  const bool argsOk =
      info.Length() >= 3 && IsArgNumber(info, 0) && IsArgString(info, 1) && IsArgNumber(info, 2);
  const int32_t pid = argsOk ? info[0].As<Napi::Number>().Int32Value() : 0;
  const int32_t windowId = argsOk ? info[2].As<Napi::Number>().Int32Value() : 0;
  const std::string bundle = argsOk ? info[1].As<Napi::String>().Utf8Value() : "";
  const Napi::Array noMissing = Napi::Array::New(env, 0);
  if (!argsOk || !WindowTargetOk(pid, bundle, windowId))
    return BeginDetailedFail(env, "invalid_target", noMissing);  // [E] 一切非法目标
  if (!AXIsProcessTrustedWithOptions(nullptr))
    return BeginDetailedFail(env, "accessibility_untrusted", noMissing);  // [S] reason
  BackgroundInputSyms &syms = BgInputSyms();
  if (!syms.missing.empty())
    return BeginDetailedFail(env, "skylight_unavailable",
                             MissingSymsArray(env, syms.missing));  // [S] missing_symbols 上报
  ProcessSerialNumber psn = {0, 0};
  if (syms.getProcessForPID == nullptr || syms.getProcessForPID(pid, &psn) != noErr)
    return BeginDetailedFail(env, "get_process_failed", noMissing);  // [S]
  NSRunningApplication *front = [NSWorkspace sharedWorkspace].frontmostApplication;
  if (front == nil) return BeginDetailedFail(env, "focus_record_failed", noMissing);  // [S]
  CGPoint cur = CurrentCGPoint();
  {
    std::lock_guard<std::mutex> lock(g_bgInputMutex);
    if (g_bgInputSession.active)
      return BeginDetailedFail(env, "session_busy", noMissing);  // [S] 会话单例
  }
  double lb[4] = {0, 0, 0, 0};
  int32_t ownerPid = 0;
  bool onScreen = false;
  std::vector<int32_t> onScreenIds;
  if (!CgWindowLiveInfo(windowId, &ownerPid, &onScreen, lb, &onScreenIds))
    return BeginDetailedFail(env, "window_missing", noMissing);  // [S]
  // [I] 投递点取窗中心（官方字面量含 AXActivationPoint，真值应取 AX 激活点，此处近似）。
  const int64_t status = PostBackgroundMouseEvent(
      pid, (uint32_t)windowId, kCGEventMouseMoved,
      CGPointMake(lb[0] + lb[2] / 2.0, lb[1] + lb[3] / 2.0), kCGMouseButtonLeft);
  if (status != 0) return BeginDetailedFail(env, "event_allocation_failed", noMissing);  // [S]
  {
    std::lock_guard<std::mutex> lock(g_bgInputMutex);
    g_bgInputSession.active = true;
    g_bgInputSession.pid = pid;
    g_bgInputSession.windowId = (uint32_t)windowId;
    g_bgInputSession.bundle = bundle;
    g_bgInputSession.originalFrontmostPid = front.processIdentifier;
    g_bgInputSession.originalCursor[0] = cur.x;
    g_bgInputSession.originalCursor[1] = cur.y;
  }
  const uint64_t psnBits = ((uint64_t)psn.highLongOfPSN << 32) | psn.lowLongOfPSN;
  Napi::Array expB = BoundsArray(env, lb);
  Napi::Array liveB = BoundsArray(env, lb);
  Napi::Array ids = Napi::Array::New(env, onScreenIds.size());
  for (size_t i = 0; i < onScreenIds.size(); i++)
    ids[(uint32_t)i] = Napi::Number::New(env, onScreenIds[i]);
  // [I] cps_activation_pair=目标 PSN 数值（GetProcessForPID 族证据），CPS 禁用时 -1。
  return BeginDetailedShape(env, true, "ok", Napi::Number::New(env, (double)status),
                            g_cpsActivationDisabled ? -1 : (double)psnBits, pid, windowId,
                            expB, Napi::Number::New(env, ownerPid),
                            Napi::Boolean::New(env, onScreen), ids, liveB, noMissing);
}
Napi::Value Mac_beginBackgroundWindowInput(const Napi::CallbackInfo &info) {
  return Napi::Boolean::New(
      info.Env(),
      BeginBackgroundWindowInputDetailedCore(info).Get("ok").As<Napi::Boolean>().Value());
}
Napi::Value Mac_beginBackgroundWindowInputDetailed(const Napi::CallbackInfo &info) {
  return BeginBackgroundWindowInputDetailedCore(info);
}
Napi::Value Mac_beginBackgroundWindowInputDetailedAsync(const Napi::CallbackInfo &info) {
  auto d = Napi::Promise::Deferred::New(info.Env());
  d.Resolve(BeginBackgroundWindowInputDetailedCore(info));
  return d.Promise();
}
static Napi::Object EndBackgroundWindowInputDetailedCore(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  std::lock_guard<std::mutex> lock(g_bgInputMutex);
  Napi::Object o = Napi::Object::New(env);
  if (!g_bgInputSession.active) {
    // [E] 无会话 → 9 键失败形状（pid:0 / window_id:0 / nulls / reason=invalid_target）
    o.Set("ok", Napi::Boolean::New(env, false));
    o.Set("reason", Napi::String::New(env, "invalid_target"));
    o.Set("native_status", env.Null());
    o.Set("pid", Napi::Number::New(env, 0));
    o.Set("window_id", Napi::Number::New(env, 0));
    o.Set("original_frontmost_pid", env.Null());
    o.Set("live_frontmost_pid", env.Null());
    o.Set("original_cursor", env.Null());
    o.Set("live_cursor", env.Null());
    return o;
  }
  // [S] session_mismatch 字面量；[I] 显式 pid 与会话不符时按其上报。
  if (info.Length() >= 1 && info[0].IsNumber() &&
      info[0].As<Napi::Number>().Int32Value() != g_bgInputSession.pid) {
    o.Set("ok", Napi::Boolean::New(env, false));
    o.Set("reason", Napi::String::New(env, "session_mismatch"));
    o.Set("native_status", env.Null());
    o.Set("pid", Napi::Number::New(env, g_bgInputSession.pid));
    o.Set("window_id", Napi::Number::New(env, g_bgInputSession.windowId));
    o.Set("original_frontmost_pid", Napi::Number::New(env, g_bgInputSession.originalFrontmostPid));
    o.Set("live_frontmost_pid", env.Null());
    o.Set("original_cursor", env.Null());
    o.Set("live_cursor", env.Null());
    g_bgInputSession.active = false;
    return o;
  }
  // [I] 会话命中：核对 frontmost/cursor（frontmost_changed / cursor_moved → ok:false [S]）
  const int32_t pid = g_bgInputSession.pid;
  const uint32_t windowId = g_bgInputSession.windowId;
  const int32_t origFront = g_bgInputSession.originalFrontmostPid;
  const double origCur[2] = {g_bgInputSession.originalCursor[0], g_bgInputSession.originalCursor[1]};
  g_bgInputSession.active = false;  // [I] end 即关闭会话
  NSRunningApplication *front = [NSWorkspace sharedWorkspace].frontmostApplication;
  const int32_t liveFront = front != nil ? front.processIdentifier : -1;
  CGPoint cur = CurrentCGPoint();
  Napi::Array origCurArr = Napi::Array::New(env, 2);
  origCurArr[(uint32_t)0] = Napi::Number::New(env, origCur[0]);
  origCurArr[(uint32_t)1] = Napi::Number::New(env, origCur[1]);
  Napi::Array liveCurArr = Napi::Array::New(env, 2);
  liveCurArr[(uint32_t)0] = Napi::Number::New(env, cur.x);
  liveCurArr[(uint32_t)1] = Napi::Number::New(env, cur.y);
  const bool frontChanged = liveFront != origFront;
  const bool cursorMoved = cur.x != origCur[0] || cur.y != origCur[1];
  o.Set("ok", Napi::Boolean::New(env, !frontChanged && !cursorMoved));
  o.Set("reason", Napi::String::New(env,
      frontChanged ? "frontmost_changed" : cursorMoved ? "cursor_moved" : "ok"));  // [S]
  o.Set("native_status", Napi::Number::New(env, 0));  // [I] CG 路径 0
  o.Set("pid", Napi::Number::New(env, pid));
  o.Set("window_id", Napi::Number::New(env, windowId));
  o.Set("original_frontmost_pid", Napi::Number::New(env, origFront));
  o.Set("live_frontmost_pid", Napi::Number::New(env, liveFront));
  o.Set("original_cursor", origCurArr);
  o.Set("live_cursor", liveCurArr);
  return o;
}
Napi::Value Mac_endBackgroundWindowInput(const Napi::CallbackInfo &info) {
  std::lock_guard<std::mutex> lock(g_bgInputMutex);
  const bool had = g_bgInputSession.active;
  g_bgInputSession.active = false;  // [E] 无会话→false；[I] 命中→true 并关闭
  return Napi::Boolean::New(info.Env(), had);
}
Napi::Value Mac_endBackgroundWindowInputAsync(const Napi::CallbackInfo &info) {
  std::lock_guard<std::mutex> lock(g_bgInputMutex);
  const bool had = g_bgInputSession.active;
  g_bgInputSession.active = false;
  return PromiseBool(info, had);
}
Napi::Value Mac_endBackgroundWindowInputDetailedAsync(const Napi::CallbackInfo &info) {
  auto d = Napi::Promise::Deferred::New(info.Env());
  d.Resolve(EndBackgroundWindowInputDetailedCore(info));
  return d.Promise();
}
''',
    )
    patch(
        'cancel-block',
        r'''Napi::Value Mac_cancelPendingInputHolds(const Napi::CallbackInfo &info) {
  // [E] 官方形态（2026-11-20 双 addon 对照）：无参=取消全部→true；带参=按条件取消，
  // 无匹配 hold 时 false。hold 注册表在 Helper 输入注入域（后续批次真实现）。
  if (info.Length() >= 1) return Napi::Boolean::New(info.Env(), false);
  return Napi::Boolean::New(info.Env(), true);
}
Napi::Value Mac_cancelInputHoldsForSession(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgString(info, 0)) {
    Napi::TypeError::New(env, "cancelInputHoldsForSession(sessionKey) expects a non-empty string")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  // [E] 官方形态（2026-11-20 对照）：合法 sessionKey → true（登记取消成功）。
  return Napi::Boolean::New(env, true);
}
''',
        r'''Napi::Value Mac_cancelPendingInputHolds(const Napi::CallbackInfo &info) {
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
  return Napi::Boolean::New(info.Env(), true);
}
Napi::Value Mac_cancelInputHoldsForSession(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgString(info, 0)) {
    Napi::TypeError::New(env, "cancelInputHoldsForSession(sessionKey) expects a non-empty string")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  // [E] 合法 key→恒 true（可重复，cs(a)/cs(b) 连调均 true）；进程内首次调用会顺带取消
  // 当前挂起的 hold（其 promise resolve false），后续调用不再触发（cs(c) 不取消其后创建
  // 的 hold——2026-11-20 对照）。会话归属细分语义未及真机验证，按首调一次性取消实现。
  {
    std::lock_guard<std::mutex> lock(g_inputHoldMutex);
    if (!g_anySessionCancelDone) {
      g_anySessionCancelDone = true;
      CancelAllInputHoldsLocked();
    }
  }
  return Napi::Boolean::New(env, true);
}
''',
    )
    with open(path, "w", encoding="utf-8") as f:
        f.write(src)
    print(f"patched: {path}")
    print(f"anchors({len(applied)}): " + ", ".join(applied))
    return 0


if __name__ == "__main__":
    sys.exit(main())
