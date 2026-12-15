// input_hook_win.cc —— 全局输入注入（打标 SendInput / 按住追踪 / 操作关联门控）、低级输入钩子线程、
// PostMessage 5 路投递与 windowsOperationScene
//
// W15 输入底座逐分支对齐官方 4.0.0 x64 反汇编（地址随注释标注；arm64 同构）：
//   · dwExtraInfo 打标与 5 项分类计数（钩子回调零锁/零分配/零 IO）；
//   · 按住 VK / 鼠标键追踪表与可取消的 hold 状态机（WinBoolWorker，零 detach）；
//   · clickAtPoint / clickAtPointAsync 第 8 参操作关联证明与点击前门控（competing input 一律 fail-closed）；
//   · TypeTextOutcomeWorker 逐字符注入与截断进度 {ok, sent, total}。

#include "ax_win_shared.h"

#include <oleauto.h>

#include <atomic>
#include <cctype>
#include <chrono>
#include <climits>
#include <cmath>
#include <condition_variable>
#include <cstdint>
#include <cstdlib>
#include <functional>
#include <map>
#include <memory>
#include <mutex>
#include <optional>
#include <set>
#include <string>
#include <thread>
#include <unordered_map>
#include <vector>

namespace ax_win {

namespace {

std::optional<AxChord> ParseChord(const std::string& chord) {
  AxChord out;
  size_t i = 0;
  auto token = [&](std::string& t) {
    while (i < chord.size() && chord[i] == ' ') i++;
    size_t s = i;
    while (i < chord.size() && chord[i] != '+') i++;
    t = chord.substr(s, i - s);
    if (i < chord.size()) i++;
    return !t.empty();
  };
  std::string t;
  while (token(t)) {
    std::string lower = t;
    for (auto& c : lower) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
    if (lower == "ctrl") {
      out.modifiers.push_back(VK_CONTROL);
    } else if (lower == "alt") {
      out.modifiers.push_back(VK_MENU);
    } else if (lower == "shift") {
      out.modifiers.push_back(VK_SHIFT);
    } else if (lower == "meta" || lower == "cmd" || lower == "win") {
      out.modifiers.push_back(VK_LWIN);
    } else {
      WORD vk = 0;
      if (lower.size() == 1) {
        SHORT s = VkKeyScanW(static_cast<WCHAR>(static_cast<unsigned char>(t[0])));
        if (s == -1) return std::nullopt;
        vk = static_cast<WORD>(s & 0xFF);
      } else if (lower == "enter" || lower == "return") {
        vk = VK_RETURN;
      } else if (lower == "tab") {
        vk = VK_TAB;
      } else if (lower == "escape" || lower == "esc") {
        vk = VK_ESCAPE;
      } else if (lower == "space") {
        vk = VK_SPACE;
      } else if (lower == "backspace") {
        vk = VK_BACK;
      } else if (lower == "delete" || lower == "del") {
        vk = VK_DELETE;
      } else if (lower == "insert") {
        vk = VK_INSERT;
      } else if (lower == "home") {
        vk = VK_HOME;
      } else if (lower == "end") {
        vk = VK_END;
      } else if (lower == "pageup" || lower == "prior") {
        vk = VK_PRIOR;
      } else if (lower == "pagedown" || lower == "next") {
        vk = VK_NEXT;
      } else if (lower == "up" || lower == "arrowup") {
        vk = VK_UP;
      } else if (lower == "down" || lower == "arrowdown") {
        vk = VK_DOWN;
      } else if (lower == "left" || lower == "arrowleft") {
        vk = VK_LEFT;
      } else if (lower == "right" || lower == "arrowright") {
        vk = VK_RIGHT;
      } else if (lower.size() >= 2 && lower[0] == 'f') {
        int fn = std::atoi(lower.c_str() + 1);
        if (fn < 1 || fn > 24) return std::nullopt;
        vk = static_cast<WORD>(VK_F1 + (fn - 1));
      } else {
        return std::nullopt;
      }
      out.keys.push_back(vk);
    }
  }
  return out;
}

// 官方和弦是单一 vector<WORD>（ParseChord 0x180012230 仅一处 push_back，按 token 序收录修饰键与主键）。
// 本仓 AxChord 自 W11 起按「修饰键 / 主键」分列，这里还原为按下顺序：修饰键在前、主键在后。
std::vector<WORD> ChordVks(const AxChord& chord) {
  std::vector<WORD> vks;
  vks.reserve(chord.modifiers.size() + chord.keys.size());
  for (WORD vk : chord.modifiers) vks.push_back(vk);
  for (WORD vk : chord.keys) vks.push_back(vk);
  return vks;
}

// ============================================================================
// W15 输入底座：打标发送、按住追踪表、可取消等待
// ============================================================================

// 官方 SendTaggedInput 0x180012b20：复制调用方 INPUT 并逐个写入 dwExtraInfo = g_extra_info_tag
// （INPUT_MOUSE 写 mi.dwExtraInfo(+0x20)，INPUT_KEYBOARD 写 ki.dwExtraInfo(+0x18)），SendInput 后返回
// 「全部送达」。官方此处不触碰 g_mutation_sequence——变更序号只由 28 个「变更型导出」的入口蹦床
// 0x180050b70 每次调用 +1（真机实证：Session 0 被门禁直接返回 false 的 keyDownGlobal /
// typeTextGlobalAsync / clickAtPointAsync 调用同样计数）。本 TU 内这些导出因此一律在入口
// MarkMutation() 一次，内部发送一律走本函数：ax_win_state 的 SendTaggedInput 会在送达时再次计数，
// 会使关联门控 g_mutation_sequence == expected + 1 恒不成立（该函数自 W14 起已无调用方，此处仅说明不复用的原因）。
// ============================================================================
// W15 原生输入 → Ghost 光标叠加层回放端口（契约与官方锚点见 ax_win_shared.h 的 NativeInputReplay）
// 回调实现属 Ghost 域（ghost_cursor_win.cc 注册）；未注册时三个辅助函数均为空操作。
// ============================================================================

// 注册槽：无锁原子指针（MoveAbs 尾部在按住表锁内读取）。按契约 replay 指向静态存储期对象、运行期只替换
// 不注销，故读到替换前后的任一值都有效。
std::atomic<const NativeInputReplay*> g_native_input_replay{nullptr};

void ReplayTrackedMove(double x, double y) {
  const NativeInputReplay* replay = g_native_input_replay.load(std::memory_order_acquire);
  if (replay && replay->tracked_move) replay->tracked_move(x, y);
}

void ReplayAction(double x, double y, int32_t pid, uint32_t modifier_vk, const char* session_utf8) {
  const NativeInputReplay* replay = g_native_input_replay.load(std::memory_order_acquire);
  if (replay && replay->action) replay->action(x, y, pid, modifier_vk, session_utf8);
}

void ReplayPostMessage(double x, double y, DWORD pid, HWND window) {
  const NativeInputReplay* replay = g_native_input_replay.load(std::memory_order_acquire);
  if (replay && replay->post_message) {
    replay->post_message(x, y, static_cast<int32_t>(pid), static_cast<int64_t>(reinterpret_cast<intptr_t>(window)),
                         nullptr);
  }
}

bool SendTagged(UINT count, LPINPUT inputs) {
  if (count == 0) return true;
  const ULONG_PTR tag = g_extra_info_tag.load(std::memory_order_acquire);
  std::vector<INPUT> copy(inputs, inputs + count);
  for (INPUT& in : copy) {
    if (in.type == INPUT_MOUSE) {
      in.mi.dwExtraInfo = tag;
    } else if (in.type == INPUT_KEYBOARD) {
      in.ki.dwExtraInfo = tag;
    }
  }
  return SendInput(static_cast<UINT>(copy.size()), copy.data(), sizeof(INPUT)) == copy.size();
}

// 锁序约定（与官方一致，绝不反向嵌套）：g_send_serial_mutex → g_input_hold_table_mutex；
// g_send_serial_mutex → g_hold_state_mutex。cancelInputHoldsForSession 只取 g_hold_state_mutex，
// ReleaseAllHeld 只取 g_input_hold_table_mutex，二者均不在持锁期间等待。
// g_send_serial_mutex 一律 try-lock（std::try_to_lock）：官方对 0x1800c3ca0 的 6 个持有者——
// PressChord 0x1800135a6 / RunHoldKey 0x1800138a1 / PerformClick 0x18001bff0 / drag 0x18003ff79 /
// keyDownGlobal 0x180042bac / keyUpGlobal 0x180043131——调用的全是 _Mtx_trylock 桩 0x180076b78（栈上造
// {0,0} timespec 再进 _Mtx_dolock，零超时），失败分支为 xor bl,bl 或 napi_get_boolean(env,false) 即时返回；
// 阻塞式 _Mtx_lock 桩 0x180076b70 只用于按住表锁（MoveAbs 0x18001b6f9 / ClickOnce 0x18001bb59）与 hold 状态锁。
// 因此在途 hold（最长 30s）期间官方的 keyUp / keyDown / pressKey / hold / click / drag 立即 false 且不排队；
// 若改成阻塞等待，同步导出会让 Electron 主线程卡到 hold 结束（setFocused 回退点击同受影响），
// 异步 Worker 则会在 hold 结束后补做一次完整 hold 或一次迟到的点击。
std::mutex g_send_serial_mutex;          // 官方 0x1800c3ca0：发送串行化（6 个持有者全部 try-lock，见上）
std::mutex g_input_hold_table_mutex;     // 官方 0x1800c3cf0：保护两张按住表
std::set<WORD> g_tracked_vks;            // 官方 0x1800c6028：keyDown / hold / click 修饰键按下的 VK
std::set<DWORD> g_tracked_mouse_ups;     // 官方 0x1800c6010：待配对的鼠标 UP 标志（LEFTUP / RIGHTUP / MIDDLEUP）
std::atomic<bool> g_input_cancel_all{false};  // 官方 0x1800c6070：cancelPendingInputHolds 置位后粘滞，此后一切注入拒发
std::mutex g_hold_state_mutex;           // 官方 0x1800c3da0
std::condition_variable g_hold_wake_cv;  // 官方 0x1800c60e0：取消 / 关停时唤醒在途 hold
int g_active_hold_count = 0;             // 官方 0x1800c60d8：受 g_hold_state_mutex 保护
std::set<std::string> g_cancelled_sessions;  // 官方 0x1800c61c8：只增不删

bool IsSessionCancelledLocked(const std::string& session) {
  // 官方 0x1800043f0：空会话永不取消。
  return !session.empty() && g_cancelled_sessions.count(session) != 0;
}

bool HoldInterrupted() {
  return g_input_cancel_all.load(std::memory_order_acquire) ||
         g_shutting_down.load(std::memory_order_acquire);
}

// 官方 KeyDown 0x180012c80：锁表 → cancel_all 即拒 → 单条 INPUT_KEYBOARD{wVk = vk}（wScan / dwFlags 皆 0）
// 送达后把 vk 登记进按住表。
bool TrackKeyDown(WORD vk) {
  std::lock_guard<std::mutex> lock(g_input_hold_table_mutex);
  if (g_input_cancel_all.load(std::memory_order_acquire)) return false;
  INPUT in{};
  in.type = INPUT_KEYBOARD;
  in.ki.wVk = vk;
  if (!SendTagged(1, &in)) return false;
  g_tracked_vks.insert(vk);
  return true;
}

// 官方 KeyUp 0x180012e20：不受 cancel_all 约束（取消后仍须能抬键）；wScan 置 0。
bool TrackKeyUp(WORD vk) {
  std::lock_guard<std::mutex> lock(g_input_hold_table_mutex);
  INPUT in{};
  in.type = INPUT_KEYBOARD;
  in.ki.wVk = vk;
  in.ki.dwFlags = KEYEVENTF_KEYUP;
  if (!SendTagged(1, &in)) return false;
  g_tracked_vks.erase(vk);
  return true;
}

// 官方 0x180014150：仅把 'A'..'Z' 加 0x20 后精确匹配；空串按 left。
bool ParseMouseButton(const std::string& button, DWORD* down_flag, DWORD* up_flag) {
  std::string name;
  name.reserve(button.size());
  for (char raw : button) {
    const unsigned char c = static_cast<unsigned char>(raw);
    const unsigned char lowered =
        (c >= static_cast<unsigned char>('A') && c <= static_cast<unsigned char>('Z'))
            ? static_cast<unsigned char>(c + 0x20u)
            : c;
    name.push_back(static_cast<char>(lowered));
  }
  if (name.empty() || name == "left") {
    *down_flag = MOUSEEVENTF_LEFTDOWN;
    *up_flag = MOUSEEVENTF_LEFTUP;
    return true;
  }
  if (name == "right") {
    *down_flag = MOUSEEVENTF_RIGHTDOWN;
    *up_flag = MOUSEEVENTF_RIGHTUP;
    return true;
  }
  if (name == "middle") {
    *down_flag = MOUSEEVENTF_MIDDLEDOWN;
    *up_flag = MOUSEEVENTF_MIDDLEUP;
    return true;
  }
  return false;
}

// 官方 MouseDown 0x18001b800：锁表 → cancel_all 即拒 → DOWN 送达后把 UP 标志登记进表（中途被取消或进程
// 退出前由 ReleaseAllHeld 补发）。
bool TrackMouseDown(const std::string& button) {
  DWORD down_flag = 0;
  DWORD up_flag = 0;
  if (!ParseMouseButton(button, &down_flag, &up_flag)) return false;
  std::lock_guard<std::mutex> lock(g_input_hold_table_mutex);
  if (g_input_cancel_all.load(std::memory_order_acquire)) return false;
  INPUT in{};
  in.type = INPUT_MOUSE;
  in.mi.dwFlags = down_flag;
  if (!SendTagged(1, &in)) return false;
  g_tracked_mouse_ups.insert(up_flag);
  return true;
}

// 官方 MouseUp 0x18001b9b0：不受 cancel_all 约束。
bool TrackMouseUp(const std::string& button) {
  DWORD down_flag = 0;
  DWORD up_flag = 0;
  if (!ParseMouseButton(button, &down_flag, &up_flag)) return false;
  std::lock_guard<std::mutex> lock(g_input_hold_table_mutex);
  INPUT in{};
  in.type = INPUT_MOUSE;
  in.mi.dwFlags = up_flag;
  if (!SendTagged(1, &in)) return false;
  g_tracked_mouse_ups.erase(up_flag);
  return true;
}

// 官方 ReleaseAllHeld 0x180012f60：锁表内复制两张按住表，逐个补发带 tag 的 KEYUP（dwFlags=KEYEVENTF_KEYUP）/
// MOUSEUP，送达成功才从原表摘除（失败项留表，供后续再次兜底），结果取与（无按住即 true）。
bool ReleaseAllHeld() {
  std::lock_guard<std::mutex> lock(g_input_hold_table_mutex);
  const std::set<WORD> vks = g_tracked_vks;
  const std::set<DWORD> ups = g_tracked_mouse_ups;
  bool ok = true;
  for (WORD vk : vks) {
    INPUT in{};
    in.type = INPUT_KEYBOARD;
    in.ki.wVk = vk;
    in.ki.dwFlags = KEYEVENTF_KEYUP;
    if (SendTagged(1, &in)) {
      g_tracked_vks.erase(vk);
    } else {
      ok = false;
    }
  }
  for (DWORD up : ups) {
    INPUT in{};
    in.type = INPUT_MOUSE;
    in.mi.dwFlags = up;
    if (SendTagged(1, &in)) {
      g_tracked_mouse_ups.erase(up);
    } else {
      ok = false;
    }
  }
  return ok;
}

// 官方轮询等待（PerformClick 0x18001c168、drag 0x1800400c7）：GetTickCount64 计截止期、单次 Sleep <= 10ms，
// cancel_all 置位即提前返回（本仓追加 g_shutting_down，供最后一个 env 退出时及时收尾）。
void InputWait(DWORD ms) {
  const ULONGLONG deadline = GetTickCount64() + ms;
  for (;;) {
    if (HoldInterrupted()) return;
    const ULONGLONG now = GetTickCount64();
    if (now >= deadline) return;
    const ULONGLONG remaining = deadline - now;
    Sleep(static_cast<DWORD>(remaining > 10ull ? 10ull : remaining));
  }
}

struct TypeTextOutcome {
  int64_t sent = 0;
  int64_t total = 0;
};

// 官方 TypeTextCore 0x180013c50（typeTextGlobal 与 TypeTextOutcomeWorker::Execute 共用）：UTF-8 → UTF-16
// 码元逐个注入；'\r' / '\n' 发 VK_RETURN（wScan=MapVirtualKeyW），其余发 KEYEVENTF_UNICODE；紧随 '\r' 的
// '\n' 跳过且不计 sent（官方如此，故 "a\r\nb" 得 sent=4/total=4 而 "\r\n" 得 sent=1/total=2 → ok=false）；
// 非末字符发完 Sleep(回车 24ms / 其他 4ms)；SendInput 未全量送达即停（截断进度）。
TypeTextOutcome TypeTextCore(const std::string& utf8) {
  TypeTextOutcome out;
  if (utf8.empty()) return out;
  const int wlen = MultiByteToWideChar(CP_UTF8, 0, utf8.c_str(), -1, nullptr, 0);
  if (wlen <= 0) return out;
  std::wstring wide(static_cast<size_t>(wlen), L'\0');
  MultiByteToWideChar(CP_UTF8, 0, utf8.c_str(), -1, &wide[0], wlen);
  const int64_t count = static_cast<int64_t>(wlen) - 1;  // 去掉结尾 NUL：UTF-16 码元数
  if (count == 0) return out;
  bool prev_cr = false;
  for (int64_t i = 0; i < count; i++) {
    const wchar_t wch = wide[static_cast<size_t>(i)];
    if (wch == L'\n' && prev_cr) {
      prev_cr = false;
      continue;
    }
    const bool is_return = wch == L'\n' || wch == L'\r';
    prev_cr = wch == L'\r';
    INPUT pair[2]{};
    pair[0].type = INPUT_KEYBOARD;
    pair[1].type = INPUT_KEYBOARD;
    if (is_return) {
      const WORD scan = static_cast<WORD>(MapVirtualKeyW(VK_RETURN, MAPVK_VK_TO_VSC));
      pair[0].ki.wVk = VK_RETURN;
      pair[0].ki.wScan = scan;
      pair[1].ki.wVk = VK_RETURN;
      pair[1].ki.wScan = scan;
      pair[1].ki.dwFlags = KEYEVENTF_KEYUP;
    } else {
      pair[0].ki.wScan = static_cast<WORD>(wch);
      pair[0].ki.dwFlags = KEYEVENTF_UNICODE;
      pair[1].ki.wScan = static_cast<WORD>(wch);
      pair[1].ki.dwFlags = KEYEVENTF_UNICODE | KEYEVENTF_KEYUP;
    }
    if (!SendTagged(2, pair)) break;
    out.sent = i + 1;
    if (out.sent < count) Sleep(is_return ? 24u : 4u);
  }
  out.total = count;
  return out;
}

// 官方 NormalizePoint 0x180013f00：虚拟桌面坐标（round 后须落在虚拟桌面内）归一化到 0..65535
// （MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK 口径）。
bool NormalizePoint(double x, double y, int* out_x, int* out_y) {
  if (!out_x || !out_y) return false;
  if (!std::isfinite(x) || !std::isfinite(y)) return false;
  const double rx = std::round(x);
  const double ry = std::round(y);
  const double kMin = -2147483648.0;
  const double kMax = 2147483647.0;
  if (kMin > rx || rx > kMax || kMin > ry || ry > kMax) return false;
  const int px = static_cast<int>(rx);
  const int py = static_cast<int>(ry);
  const int vx = GetSystemMetrics(SM_XVIRTUALSCREEN);
  const int vy = GetSystemMetrics(SM_YVIRTUALSCREEN);
  const int vw = GetSystemMetrics(SM_CXVIRTUALSCREEN);
  const int vh = GetSystemMetrics(SM_CYVIRTUALSCREEN);
  if (vw <= 1 || vh <= 1) return false;
  if (px < vx || static_cast<double>(px) > static_cast<double>(vx) + static_cast<double>(vw) - 1.0 ||
      py < vy || static_cast<double>(py) > static_cast<double>(vy) + static_cast<double>(vh) - 1.0) {
    return false;
  }
  *out_x = static_cast<int>(((static_cast<double>(px) - static_cast<double>(vx)) * 65535.0) /
                                static_cast<double>(vw - 1) +
                            0.5);
  *out_y = static_cast<int>(((static_cast<double>(py) - static_cast<double>(vy)) * 65535.0) /
                                static_cast<double>(vh - 1) +
                            0.5);
  return true;
}

// 官方 MoveAbs 0x18001b6d0：锁表 → cancel_all 即拒 → 归一化 → 单条 MOUSEEVENTF_ABSOLUTE|MOVE|VIRTUALDESK →
// 送达成功后在表锁内以原始屏幕坐标回放到 Ghost 叠加层（0x18001b797：flagA || OverlayEnabledFromEnv() 时
// call 0x18005f0f0(x, y)，门控由回调实现方自查）。
bool MoveAbs(double x, double y) {
  std::lock_guard<std::mutex> lock(g_input_hold_table_mutex);
  if (g_input_cancel_all.load(std::memory_order_acquire)) return false;
  int nx = 0;
  int ny = 0;
  if (!NormalizePoint(x, y, &nx, &ny)) return false;
  INPUT in{};
  in.type = INPUT_MOUSE;
  in.mi.dx = nx;
  in.mi.dy = ny;
  in.mi.dwFlags = MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_MOVE | MOUSEEVENTF_VIRTUALDESK;
  if (!SendTagged(1, &in)) return false;
  ReplayTrackedMove(x, y);
  return true;
}

// ============================================================================
// 低级输入钩子线程（WH_MOUSE_LL / WH_KEYBOARD_LL）与回调分类计数
// ============================================================================

std::mutex g_hook_lifecycle_mutex;      // 串行化启动 / 停止（InitModule 与清理钩子可能并发）；线程入口发布钩子句柄时亦短暂持有
HANDLE g_hook_thread = nullptr;         // 官方 0x1800c60d0：线程句柄（模块持有，停止时关闭）
// 线程 id 的写入方是持 g_hook_lifecycle_mutex 的启动方（CreateThread 的 out 参数，先于 g_hook_thread 发布）；
// 清零有两处：线程自退（GetMessageW 返回 0 或 -1）时以 CAS 清掉自己的 id，停止方取走 id（exchange 为 0）后才投递。
// 官方由线程自写且从不清零：线程异常自退（GetMessageW 返回 -1）后残留一个可能已被系统回收复用的线程 id，
// 下一次停机就可能向陌生线程投 WM_QUIT。线程入口的发布阶段必经生命周期锁，其退出清零必然晚于启动方的写入。
std::atomic<DWORD> g_hook_thread_id{0};
// 钩子句柄槽：「谁以 compare_exchange / exchange 从槽里取走句柄，谁负责 UnhookWindowsHookEx」。
// 正常退出由线程自己取走；停止超时由停止方取走并摘钩，线程稍后醒来发现槽内已不是自己的句柄便什么都不做
// （不重复摘钩，也不会误清后继线程的 g_hooks_installed）。
std::atomic<HHOOK> g_mouse_hook{nullptr};
std::atomic<HHOOK> g_keyboard_hook{nullptr};
// 启动代次：每次启动 +1；停止方放弃一个超时仍未退出的线程时再 +1，使其后续动作自我作废。
std::atomic<uint64_t> g_hook_generation{0};
std::atomic<bool> g_extra_info_tag_initialized{false};
// 启动就绪信号（官方为 CreateEventW + SetEvent + WaitForSingleObject）：改用以 g_hook_lifecycle_mutex
// 为伴随锁的条件变量——启动方在该锁上等待（等待期间锁被释放，线程入口才能取锁发布句柄），就绪代次亦由该锁
// 保护，不另设 ready 互斥量，避免「等待只释放 ready 锁、却仍持有生命周期锁」把线程入口挡在发布之前。
// 就绪代次（0 = 尚无）防止被放弃的旧线程误唤醒新一次启动。
std::condition_variable g_hook_ready_cv;
uint64_t g_hook_ready_generation = 0;
// 停止进行中标志（持 g_hook_lifecycle_mutex 读写）：停止方取走线程句柄时置位，等待结束（含超时放弃）后清零。
// 停止方等待线程退出期间不持生命周期锁——线程入口的发布阶段需要该锁，若停止方持锁等待，二者会互等到超时
// （典型：就绪等待超时后立即关停）。线程入口在发布阶段见到本标志即视为已被放弃（不发布、不进消息循环，
// 直接退出），故停止总能及时收敛；启动方见到本标志则有界陪等停止结束，保证起 / 停串行。
bool g_hook_stopping = false;
std::condition_variable g_hook_stopped_cv;
// 有界等待（官方为 INFINITE；钩子线程在消息循环内被 WM_QUIT 立即唤醒，2s 仍未退出只可能是系统级卡死，
// 此时不得把宿主清理钩子无限挂起）。
constexpr DWORD kHookStartTimeoutMs = 2000;
constexpr DWORD kHookStopTimeoutMs = 2000;

bool HookGenerationStale(uint64_t generation) {
  return g_hook_generation.load(std::memory_order_acquire) != generation;
}

// 线程退出路径：先清自己的线程 id（仅当槽内仍是本线程 id），再仅当句柄槽内仍是本线程装入的句柄时，
// 才由本线程摘钩并清 g_hooks_installed。
void ReleaseOwnHooks(HHOOK mouse, HHOOK keyboard) {
  DWORD own_thread_id = GetCurrentThreadId();
  g_hook_thread_id.compare_exchange_strong(own_thread_id, 0, std::memory_order_acq_rel, std::memory_order_acquire);
  HHOOK slot = keyboard;
  const bool own_keyboard =
      keyboard != nullptr &&
      g_keyboard_hook.compare_exchange_strong(slot, nullptr, std::memory_order_acq_rel, std::memory_order_acquire);
  slot = mouse;
  const bool own_mouse =
      mouse != nullptr &&
      g_mouse_hook.compare_exchange_strong(slot, nullptr, std::memory_order_acq_rel, std::memory_order_acquire);
  if (own_keyboard) g_hooks_installed.store(false, std::memory_order_release);
  if (own_keyboard) UnhookWindowsHookEx(keyboard);
  if (own_mouse) UnhookWindowsHookEx(mouse);
}

// 官方 0x1800015e0：tag = pid ^ creation.dwLowDateTime ^ creation.dwHighDateTime ^ low32(&g_mutation_sequence)，
// 为 0 则置 1，零扩展至 ULONG_PTR 写入 g_extra_info_tag。tag 始终落在 32 位内，回调里的「截断 tag」
// 比较仅对非自身事件生效，故 truncated_tag 恒为 0（与官方一致，保留分支以对齐位级语义）。
void EnsureExtraInfoTag() {
  if (g_extra_info_tag_initialized.load(std::memory_order_acquire)) return;
  FILETIME creation{};
  FILETIME exit_time{};
  FILETIME kernel{};
  FILETIME user{};
  (void)GetProcessTimes(GetCurrentProcess(), &creation, &exit_time, &kernel, &user);
  const uint32_t tag32 = GetCurrentProcessId() ^ creation.dwLowDateTime ^ creation.dwHighDateTime ^
                         static_cast<uint32_t>(reinterpret_cast<uintptr_t>(&g_mutation_sequence));
  g_extra_info_tag.store(static_cast<ULONG_PTR>(tag32 != 0u ? tag32 : 1u), std::memory_order_release);
  g_extra_info_tag_initialized.store(true, std::memory_order_release);
}

// 官方 LowLevelMouseProc 0x1800128d0。回调运行在钩子线程的消息分发上下文，系统对低级钩子有超时
// （超时即静默摘钩），因此铁律：零锁、零分配、零 IO——只比较 dwExtraInfo、累加原子计数、尾调
// CallNextHookEx。分类：自身 tag → own；否则 external_input_sequence，再按 LLMHF_INJECTED 分
// other_injected / unmarked；非自身且 dwExtraInfo 等于 tag 的零扩展低 32 位 → truncated_tag。
LRESULT CALLBACK LowLevelMouseProc(int n_code, WPARAM w_param, LPARAM l_param) {
  if (n_code >= 0) {
    const auto* info = reinterpret_cast<const MSLLHOOKSTRUCT*>(l_param);
    const ULONG_PTR tag = g_extra_info_tag.load(std::memory_order_relaxed);
    const ULONG_PTR extra = static_cast<ULONG_PTR>(info->dwExtraInfo);
    if (extra == tag) {
      g_input_counter_own.fetch_add(1, std::memory_order_relaxed);
    } else {
      g_external_input_sequence.fetch_add(1, std::memory_order_relaxed);
      if ((info->flags & LLMHF_INJECTED) != 0) {
        g_input_counter_other_injected.fetch_add(1, std::memory_order_relaxed);
      } else {
        g_input_counter_unmarked.fetch_add(1, std::memory_order_relaxed);
      }
      if (extra == static_cast<ULONG_PTR>(static_cast<uint32_t>(tag))) {
        g_input_counter_truncated_tag.fetch_add(1, std::memory_order_relaxed);
      }
    }
  }
  return CallNextHookEx(nullptr, n_code, w_param, l_param);
}

// 官方 LowLevelKeyboardProc 0x180012940：自身 tag 不计；其余一律 external_input_sequence（官方不按
// LLKHF_INJECTED 细分键盘，亦不计 own）。
LRESULT CALLBACK LowLevelKeyboardProc(int n_code, WPARAM w_param, LPARAM l_param) {
  if (n_code >= 0) {
    const auto* info = reinterpret_cast<const KBDLLHOOKSTRUCT*>(l_param);
    if (static_cast<ULONG_PTR>(info->dwExtraInfo) != g_extra_info_tag.load(std::memory_order_relaxed)) {
      g_external_input_sequence.fetch_add(1, std::memory_order_relaxed);
    }
  }
  return CallNextHookEx(nullptr, n_code, w_param, l_param);
}

// 官方钩子线程 0x180012970：PeekMessageW(PM_NOREMOVE) 预建消息队列 → GetModuleHandleExW(FROM_ADDRESS|
// UNCHANGED_REFCOUNT, 钩子过程地址) 取模块 → 双挂 WH_MOUSE_LL / WH_KEYBOARD_LL → 双成置 g_hooks_installed →
// 唤醒启动方 → GetMessage 循环；退出时清线程 id 与标志并摘自己的钩。param 为启动代次（见 g_hook_generation）。
DWORD WINAPI InputHookThreadProc(LPVOID param) {
  const uint64_t generation = static_cast<uint64_t>(reinterpret_cast<uintptr_t>(param));
  MSG msg{};
  // 预建消息队列：PostThreadMessageW 要求目标队列已存在，此后停止方的 WM_QUIT 不会因「队列未建」丢失。
  PeekMessageW(&msg, nullptr, 0, 0, PM_NOREMOVE);
  HMODULE module = nullptr;
  GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT,
                     reinterpret_cast<LPCWSTR>(&LowLevelMouseProc), &module);
  HHOOK mouse = nullptr;
  HHOOK keyboard = nullptr;
  // 挂钩在生命周期锁外进行：SetWindowsHookExW 若卡住，不得连带卡住启动方的就绪等待与停止方（二者都需该锁）。
  // 此处只是优化性预检；正确性由下面锁内的复查保证。
  if (!HookGenerationStale(generation) && !g_shutting_down.load(std::memory_order_acquire)) {
    mouse = SetWindowsHookExW(WH_MOUSE_LL, LowLevelMouseProc, module, 0);
    keyboard = SetWindowsHookExW(WH_KEYBOARD_LL, LowLevelKeyboardProc, module, 0);
  }
  bool abandoned = false;
  {
    // 与启动方 / 停止方串行化的唯一临界区（只做纯内存操作）。「已放弃」= 启动代次不符（停止方超时作废）、
    // 或已有停止方取走本线程句柄正在等它退出、或模块已进入关停。被放弃的线程不得触碰任何共享槽位
    // （可能已被后继线程占用）；其句柄从未发布，由本线程自行摘除。
    std::lock_guard<std::mutex> lifecycle_lock(g_hook_lifecycle_mutex);
    abandoned =
        HookGenerationStale(generation) || g_hook_stopping || g_shutting_down.load(std::memory_order_acquire);
    if (!abandoned) {
      g_mouse_hook.store(mouse, std::memory_order_release);
      g_keyboard_hook.store(keyboard, std::memory_order_release);
      g_hooks_installed.store(mouse != nullptr && keyboard != nullptr, std::memory_order_release);
      g_hook_ready_generation = generation;
    }
  }
  if (abandoned) {
    if (keyboard) UnhookWindowsHookEx(keyboard);
    if (mouse) UnhookWindowsHookEx(mouse);
    return 0;
  }
  g_hook_ready_cv.notify_all();
  while (GetMessageW(&msg, nullptr, 0, 0) > 0) {
    TranslateMessage(&msg);
    DispatchMessageW(&msg);
  }
  // GetMessageW 返回 0（WM_QUIT）或 -1（出错）均到此：仅当句柄槽内仍是自己的句柄时才摘钩、清标志。
  ReleaseOwnHooks(mouse, keyboard);
  return 0;
}

// {ok:false, error:"<code>"}：官方 5 个 PostMessage* 导出入口的同步拒绝对象
// （Click 0x18003e471 / Key、Scroll、Drag 经 0x180038380 / Char 0x180036fc0）。
Napi::Object PmError(Napi::Env env, const char* err) {
  auto obj = Napi::Object::New(env);
  obj.Set("ok", Napi::Boolean::New(env, false));
  obj.Set("error", Napi::String::New(env, err));
  return obj;
}

// ============================================================================
// PostMessage 5 路公共设施（W14b，逐分支对齐官方 4.0.0 x64 反汇编）
// ============================================================================

// —— 官方 .rdata 错误码字面量（0x1800ac920..0x1800aca48）——
constexpr char kPmInvalidTarget[] = "invalid_target";
constexpr char kPmRefused[] = "refused";
constexpr char kPmInvalidCoordinates[] = "invalid_coordinates";
constexpr char kPmInvalidButton[] = "invalid_button";
constexpr char kPmInvalidChord[] = "invalid_chord";
constexpr char kPmInvalidDirection[] = "invalid_direction";
constexpr char kPmInvalidAmount[] = "invalid_amount";
constexpr char kPmEmptyText[] = "empty_text";
constexpr char kPmScreenToClientFailed[] = "screen_to_client_failed";
constexpr char kPmOutOfRange[] = "out_of_range";
constexpr char kPmFocusMissing[] = "focus_missing";
constexpr char kPmMenuHitMismatch[] = "menu_hit_mismatch";
constexpr char kPmForeignChild[] = "foreign_child";
constexpr char kPmFailed[] = "failed";
constexpr char kPmPossiblyFailed[] = "possibly_failed";
constexpr char kPmPossiblyFailedTargetChanged[] = "possibly_failed_target_changed";
constexpr char kPmWorkerFailed[] = "worker_failed";

// Worker 线程内的投递结论（官方 run 函数的 {bool ok; std::string error} 返回结构）。
struct PostOutcome {
  bool ok = false;
  std::string error;
};

// 官方 OnOK（Click 0x180016690、Char/Scroll 0x180017cd0、Key 0x180019160、Drag 0x18001b200）：
// Promise 以普通对象结算——ok 取执行结论，error 仅在非空时挂载；绝不 reject。
Napi::Object BuildPostOutcomeObject(Napi::Env env, const PostOutcome& outcome) {
  auto obj = Napi::Object::New(env);
  obj.Set("ok", Napi::Boolean::New(env, outcome.ok));
  if (!outcome.error.empty()) {
    obj.Set("error", Napi::String::New(env, outcome.error));
  }
  return obj;
}

// —— 入口同步校验（官方 Key 0x180037e8a..0x180037f22、Scroll 0x18003887d..0x180038918 同构）——
// 数值形态：有限（指数位 != 0x7ff）、整值（取整后自等）、> 0、<= upper；常量 0x1800afe18 = 2^64，
// 0x1800afe00 = 2^32-1。
constexpr double kPmMaxWindowId = 18446744073709551616.0;
constexpr double kPmMaxPid = 4294967295.0;

bool PmIdInRange(double v, double upper) {
  return std::isfinite(v) && std::trunc(v) == v && v > 0.0 && v <= upper;
}

// 官方 cvttsd2si + 2^63 修正（0x180037f41..0x180037f6b）的语义等价实现：避免 C++ 对越界 double
// 直接转 uint64 的未定义行为（windowId == 2^64 时官方结果为 0）。
uint64_t PmU64OfIntegral(double v) {
  const double kTwoPow63 = 9223372036854775808.0;
  if (v >= kTwoPow63) {
    const double low = v - kTwoPow63;
    return low >= kTwoPow63 ? 0u : (static_cast<uint64_t>(low) | 0x8000000000000000ull);
  }
  return static_cast<uint64_t>(v);
}

HWND PmHwndOf(double window_id) {
  return reinterpret_cast<HWND>(static_cast<uintptr_t>(PmU64OfIntegral(window_id)));
}

DWORD PmPidOf(double pid) { return static_cast<DWORD>(PmU64OfIntegral(pid)); }

// 修复：Win32 GetWindowThreadProcessId 返回值为线程 ID（TID），进程 ID（PID）通过第二出参返回。
DWORD PmWindowPid(HWND hwnd) {
  DWORD pid = 0;
  GetWindowThreadProcessId(hwnd, &pid);
  return pid;
}

// Key / Char / Scroll / Drag 入口（Key 0x180037f95..0x180037ffc）：句柄非空、IsWindow、属主 pid 一致、
// 可见，且 exstyle & (WS_EX_NOACTIVATE|WS_EX_TOOLWINDOW) != WS_EX_TOOLWINDOW（纯工具窗拒投）。
bool PmTargetEntryValid(HWND hwnd, DWORD pid) {
  if (!hwnd || !IsWindow(hwnd)) return false;
  if (PmWindowPid(hwnd) != pid) return false;
  if (!IsWindowVisible(hwnd)) return false;
  const LONG_PTR ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
  return (static_cast<ULONG_PTR>(ex) & (WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW)) != WS_EX_TOOLWINDOW;
}

// Click 入口（0x18003e113..0x18003e16f）：句柄非空、IsWindow、属主 pid 一致、可见，且必须自身即根窗口；
// 无 exstyle 约束。
bool PmClickTargetEntryValid(HWND hwnd, DWORD pid) {
  if (!hwnd || !IsWindow(hwnd)) return false;
  if (PmWindowPid(hwnd) != pid) return false;
  if (!IsWindowVisible(hwnd)) return false;
  return GetAncestor(hwnd, GA_ROOT) == hwnd;
}

// Worker 线程内的目标复验（各 run 函数入口与收尾，如 0x18001537c..0x1800153b5、0x180015b20..0x180015b5c）：
// 仅要求句柄非空、IsWindow、属主 pid 一致。
bool PmTargetAlive(HWND hwnd, DWORD pid) {
  return hwnd && IsWindow(hwnd) && PmWindowPid(hwnd) == pid;
}

// 官方 UIPI 相对提权门禁（0x1800153bb..0x180015451）：取窗口属主 pid → OpenProcess(
// PROCESS_QUERY_LIMITED_INFORMATION) 读目标完整性 RID，再读自身 RID；任一步失败或 targetRid > selfRid
// 即 refused（UIPI：低完整性进程向更高完整性窗口投递会被系统静默丢弃）。
// 自身 RID 优先复用 W11 的 g_self_integrity_rid（InitModule 已读取），未读到时按官方现读自身令牌。
bool PmUipiRefused(DWORD pid) {
  DWORD self_rid = g_self_integrity_rid.load(std::memory_order_acquire);
  if (!g_self_integrity_queried.load(std::memory_order_acquire) &&
      !QueryProcessIntegrityRid(GetCurrentProcess(), &self_rid)) {
    return true;
  }
  DWORD target_rid = 0;
  return !QueryPidIntegrityRid(pid, &target_rid) || target_rid > self_rid;
}

// —— per-window 串行队列（官方 0x180015040 / 0x1800151d0）——
// 以目标根 HWND 为键的进程级登记表：全局互斥量保护查表，队列内 mutex + 条件变量 + busy 标志实现
// 「同一窗口同一时刻只有一个投递在途」，避免并发消息交错；登记项不随窗口销毁回收（官方同）。
struct PmWindowQueue {
  std::mutex mutex;
  std::condition_variable wake;
  bool busy = false;
};

std::mutex g_pm_queue_mutex;
std::unordered_map<HWND, std::shared_ptr<PmWindowQueue>> g_pm_queues;

std::shared_ptr<PmWindowQueue> AcquirePmWindowQueue(HWND root) {
  std::lock_guard<std::mutex> lock(g_pm_queue_mutex);
  std::shared_ptr<PmWindowQueue>& slot = g_pm_queues[root];
  if (!slot) slot = std::make_shared<PmWindowQueue>();
  return slot;
}

class ScopedPmWindowQueue {
 public:
  explicit ScopedPmWindowQueue(HWND hwnd)
      : queue_(AcquirePmWindowQueue(hwnd ? GetAncestor(hwnd, GA_ROOT) : nullptr)) {
    std::unique_lock<std::mutex> lock(queue_->mutex);
    queue_->wake.wait(lock, [this] { return !queue_->busy; });
    queue_->busy = true;
  }
  ~ScopedPmWindowQueue() {
    {
      std::lock_guard<std::mutex> lock(queue_->mutex);
      queue_->busy = false;
    }
    queue_->wake.notify_all();
  }
  ScopedPmWindowQueue(const ScopedPmWindowQueue&) = delete;
  ScopedPmWindowQueue& operator=(const ScopedPmWindowQueue&) = delete;

 private:
  std::shared_ptr<PmWindowQueue> queue_;
};

// 官方等待形态（如 0x180015a53..0x180015a9d）：以 GetTickCount64 轮询、单次 Sleep <= 10ms，
// cancel_all 粘滞标志（官方 0x1800c6070，W15 落为 g_input_cancel_all）置位即提前返回；
// 本仓追加 g_shutting_down，最后一个 env 退出时同样不再久睡。
void PmWait(DWORD ms) {
  const ULONGLONG deadline = GetTickCount64() + ms;
  for (;;) {
    if (HoldInterrupted()) return;
    const ULONGLONG now = GetTickCount64();
    if (now >= deadline) return;
    const ULONGLONG remaining = deadline - now;
    Sleep(static_cast<DWORD>(remaining > 10 ? 10 : remaining));
  }
}

// 官方各 run 函数逐条 PostMessageW 并以返回值驱动 sentCount 状态机。W15 起变更序号改为在 5 个导出
// 入口各 MarkMutation() 一次（对齐官方蹦床 0x180050b70 的每调用 +1）：g_mutation_sequence 现已被
// clickAtPoint 关联门控（g_mutation_sequence == proof + 1）与 windowsOperationScene 读取，逐条送达
// 计数会使同一进程内的序号口径与官方偏离；官方此处的送达记录是光标叠加层回放而非序号。
bool PmPost(HWND target, UINT msg, WPARAM wp, LPARAM lp) {
  return PostMessageW(target, msg, wp, lp) != FALSE;
}

LPARAM PmMakeLParam(LONG x, LONG y) {
  const UINT low_x = static_cast<UINT16>(x);
  const UINT low_y = static_cast<UINT16>(y);
  return static_cast<LPARAM>((low_y << 16) | low_x);
}

bool PmInInt16Range(LONG v) {
  return (static_cast<uint32_t>(v) + 0x8000u) <= 0xffffu;
}

// 官方坐标取整与范围校验（Click 0x180015457..0x1800154d6、Drag 0x18001a136..0x18001a238）：
// round 后须落在 [INT32_MIN, INT32_MAX]。
bool PmRoundCoord(double v, LONG* out) {
  if (!std::isfinite(v)) return false;
  const double r = std::round(v);
  if (r < -2147483648.0 || r > 2147483647.0) return false;
  *out = static_cast<LONG>(r);
  return true;
}

// 投递收尾复验（Click 0x180015b20、Char 0x18001778d、Key 0x180018aaf、Scroll 0x180019944、
// Drag 0x18001aa20）：消息已全部送达后目标失效 → ok:true + possibly_failed_target_changed。
PostOutcome PmFinish(PostOutcome out, HWND hwnd, DWORD pid) {
  out.ok = true;
  if (!PmTargetAlive(hwnd, pid)) out.error = kPmPossiblyFailedTargetChanged;
  return out;
}

// 官方 0x180016c00：枚举 hwnd 全部子孙的线程 id，逐线程 GetGUIThreadInfo 取 hwndFocus，仅接受
// 「是 hwnd 本身或其后代」的焦点窗，取树深最大者（同深取先到者）；无焦点窗返回 nullptr。
struct PmChildThreadIds {
  std::vector<DWORD> tids;
};

BOOL CALLBACK PmCollectChildThreadIds(HWND child, LPARAM lp) {
  auto* ctx = reinterpret_cast<PmChildThreadIds*>(lp);
  ctx->tids.push_back(GetWindowThreadProcessId(child, nullptr));
  return TRUE;
}

HWND FindFocusTarget(HWND hwnd) {
  if (!hwnd || !IsWindow(hwnd)) return nullptr;
  PmChildThreadIds ctx;
  ctx.tids.push_back(GetWindowThreadProcessId(hwnd, nullptr));
  EnumChildWindows(hwnd, PmCollectChildThreadIds, reinterpret_cast<LPARAM>(&ctx));
  HWND best = nullptr;
  int best_depth = -1;
  for (DWORD tid : ctx.tids) {
    GUITHREADINFO gti{};
    gti.cbSize = sizeof(gti);
    if (!GetGUIThreadInfo(tid, &gti)) continue;
    const HWND focus = gti.hwndFocus;
    if (!focus) continue;
    if (focus != hwnd && !IsChild(hwnd, focus)) continue;
    int depth = 0;
    HWND cur = focus;
    while (cur != hwnd && depth < 0x40) {
      depth++;
      cur = GetAncestor(cur, GA_PARENT);
      if (!cur) break;
    }
    if (depth > best_depth) {
      best_depth = depth;
      best = focus;
    }
  }
  return best;
}

// 官方 0x1800144f0：自根窗口起沿 ChildWindowFromPointEx 逐层下探（最多 16 层）解析点击落点子窗。
// 任一层 ScreenToClient 失败 → screen_to_client_failed；客户区坐标越出 int16 → out_of_range；
// 命中非根窗口后代（外来子窗）→ foreign_child。
bool ResolveClickTarget(HWND root, POINT pt, HWND* out_target, POINT* out_client,
                        std::string* out_error) {
  HWND cur = root;
  if (!ScreenToClient(cur, &pt)) {
    *out_error = kPmScreenToClientFailed;
    return false;
  }
  if (!PmInInt16Range(pt.x) || !PmInInt16Range(pt.y)) {
    *out_error = kPmOutOfRange;
    return false;
  }
  for (int depth = 0; depth < 16; depth++) {
    const HWND child = ChildWindowFromPointEx(
        cur, pt, CWP_SKIPINVISIBLE | CWP_SKIPDISABLED | CWP_SKIPTRANSPARENT);
    if (!child || child == cur) break;
    if (!IsChild(root, child)) {
      *out_error = kPmForeignChild;
      return false;
    }
    if (!ScreenToClient(child, &pt)) {
      *out_error = kPmScreenToClientFailed;
      return false;
    }
    if (!PmInInt16Range(pt.x) || !PmInInt16Range(pt.y)) {
      *out_error = kPmOutOfRange;
      return false;
    }
    cur = child;
  }
  *out_target = cur;
  *out_client = pt;
  return true;
}

// 官方 0x1800146a0：按钮名小写化后精确匹配 left / right / middle；空串按 left；其余 invalid_button。
struct PmMouseButton {
  UINT down = 0;
  UINT up = 0;
  UINT dbl_clk = 0;
  WPARAM wparam = 0;
};

bool ParsePmMouseButton(const std::string& button, PmMouseButton* out) {
  std::string name;
  name.reserve(button.size());
  for (char raw : button) {
    const unsigned char c = static_cast<unsigned char>(raw);
    // 官方仅把 'A'..'Z' 加 0x20（0x180014734..0x180014741），其余字节原样保留。
    const unsigned char lowered =
        (c >= static_cast<unsigned char>('A') && c <= static_cast<unsigned char>('Z'))
            ? static_cast<unsigned char>(c + 0x20u)
            : c;
    name.push_back(static_cast<char>(lowered));
  }
  if (name.empty() || name == "left") {
    *out = {WM_LBUTTONDOWN, WM_LBUTTONUP, WM_LBUTTONDBLCLK, MK_LBUTTON};
    return true;
  }
  if (name == "right") {
    *out = {WM_RBUTTONDOWN, WM_RBUTTONUP, WM_RBUTTONDBLCLK, MK_RBUTTON};
    return true;
  }
  if (name == "middle") {
    *out = {WM_MBUTTONDOWN, WM_MBUTTONUP, WM_MBUTTONDBLCLK, MK_MBUTTON};
    return true;
  }
  return false;
}

// 官方原生菜单弹窗判定（0x180014a50 / 0x180014d50 / Click run 0x1800157f2）：以 OBJID_CLIENT（-4）调用
// GetMenuBarInfo 且 hMenu 为有效菜单（修复：误用 OBJID_MENU(-3) 会将带顶部菜单栏的经典 Win32 窗如记事本
// 错判为菜单宿主，引发跳过护盾/menu_hit_mismatch/屏幕坐标错投）。
bool PmHasNativeMenuBar(HWND hwnd) {
  MENUBARINFO mbi{};
  mbi.cbSize = sizeof(mbi);
  return GetMenuBarInfo(hwnd, static_cast<LONG>(OBJID_CLIENT), 0, &mbi) && mbi.hMenu &&
                 IsMenu(mbi.hMenu);
}

// 官方 0x18000b8f0：菜单元素按 RuntimeId 在 hwnd 子树内可被定位，即菜单确属该窗口。
bool PmMenuElementBelongsToWindow(IUIAutomation* uia, HWND hwnd, IUIAutomationElement* menu_el) {
  SAFEARRAY* runtime_id = nullptr;
  if (FAILED(menu_el->GetRuntimeId(&runtime_id)) || !runtime_id) return false;
  bool same = false;
  VARIANT var{};
  var.vt = VT_ARRAY | VT_I4;
  var.parray = runtime_id;
  ComPtr<IUIAutomationCondition> cond;
  ComPtr<IUIAutomationElement> win_el;
  ComPtr<IUIAutomationElement> found;
  if (SUCCEEDED(uia->CreatePropertyCondition(UIA_RuntimeIdPropertyId, var, cond.Put())) && cond) {
    if (SUCCEEDED(uia->ElementFromHandle(hwnd, win_el.Put())) && win_el) {
      if (SUCCEEDED(win_el->FindFirst(TreeScope_Subtree, cond.Get(), found.Put())) && found) {
        BOOL equal = FALSE;
        if (SUCCEEDED(uia->CompareElements(found.Get(), menu_el, &equal))) same = equal != FALSE;
      }
    }
  }
  SafeArrayDestroy(runtime_id);
  return same;
}

// 官方 0x180014ad0（0x180014c9c..0x180014cbc）：根元素 ControlType 为 MenuBar / Menu 即菜单宿主；为
// Group / Pane 时在后代中查第一个 MenuBar|Menu 元素，要求 root_rect 非空且与 menu_rect 相等（EqualRect），
// 并确属该窗口（修复：此前误写成 menu_rect 严格内缩且 !EqualRect，与官方语义相反）。
bool PmIsMenuLikeElement(IUIAutomation* uia, HWND hwnd, IUIAutomationElement* el) {
  CONTROLTYPEID type = 0;
  if (FAILED(el->get_CurrentControlType(&type))) return false;
  if (type == UIA_MenuBarControlTypeId || type == UIA_MenuControlTypeId) return true;
  if (type != UIA_PaneControlTypeId && type != UIA_GroupControlTypeId) return false;
  ComPtr<IUIAutomationCondition> menu_bar_cond;
  ComPtr<IUIAutomationCondition> menu_cond;
  ComPtr<IUIAutomationCondition> or_cond;
  ComPtr<IUIAutomationElement> menu_el;
  bool result = false;
  VARIANT bar_var{};
  bar_var.vt = VT_I4;
  bar_var.lVal = UIA_MenuBarControlTypeId;
  VARIANT menu_var{};
  menu_var.vt = VT_I4;
  menu_var.lVal = UIA_MenuControlTypeId;
  if (SUCCEEDED(uia->CreatePropertyCondition(UIA_ControlTypePropertyId, bar_var, menu_bar_cond.Put())) &&
      menu_bar_cond &&
      SUCCEEDED(uia->CreatePropertyCondition(UIA_ControlTypePropertyId, menu_var, menu_cond.Put())) &&
      menu_cond &&
      SUCCEEDED(uia->CreateOrCondition(menu_bar_cond.Get(), menu_cond.Get(), or_cond.Put())) && or_cond &&
      SUCCEEDED(el->FindFirst(TreeScope_Descendants, or_cond.Get(), menu_el.Put())) && menu_el) {
    RECT root_rect{};
    RECT menu_rect{};
    if (SUCCEEDED(el->get_CurrentBoundingRectangle(&root_rect)) &&
        SUCCEEDED(menu_el->get_CurrentBoundingRectangle(&menu_rect)) && root_rect.right > root_rect.left &&
        root_rect.bottom > root_rect.top && EqualRect(&root_rect, &menu_rect) != FALSE) {
      result = PmMenuElementBelongsToWindow(uia, hwnd, menu_el.Get());
    }
  }
  return result;
}

// 官方 0x180014d50（Click 入口同步预判，结论随 Worker 入队）：原生菜单栏窗口，或 UIA 暴露菜单栏的
// 菜单宿主窗口。此类窗口的后台点击以屏幕坐标投递并须逐击校验 WindowFromPoint（menu_hit_mismatch），
// 且不挂焦点护盾（菜单宿主依赖真实命中，禁用/NOACTIVATE 会破坏其命中路由）。
bool PmIsMenuHostWindow(HWND hwnd) {
  if (!hwnd) return false;
  if (PmHasNativeMenuBar(hwnd)) return true;
  const ComPtr<IUIAutomation> uia = AcquireUia();
  if (!uia) return false;
  ComPtr<IUIAutomationElement> el;
  if (FAILED(uia->ElementFromHandle(hwnd, el.Put())) || !el) return false;
  return PmIsMenuLikeElement(uia.Get(), hwnd, el.Get());
}

// ============================================================================
// W15 点击门控与 PerformClick（官方 ClickOnce 0x18001bb00 / PerformClick 0x18001bf20 /
// ValidateGate 0x18001c3f0）
// ============================================================================

// 第 8 参操作关联证明（官方 ClickTask 内嵌，+0x70..+0xef）。host_window_id == 0 表示调用方未提供证明。
// 偏移取自官方解析器 0x1800403d0 的写入点（mov [r14+0x70]..）。
struct ClickProof {
  int64_t host_window_id = 0;            // task+0x70
  uint32_t host_pid = 0;                 // task+0x78
  uint32_t host_tid = 0;                 // task+0x7c
  int64_t mutation_sequence = 0;         // task+0x80
  int64_t external_input_sequence = 0;   // task+0x88
  std::string host_start;                // task+0x90
  std::string menu_start;                // task+0xb0
  std::string producer_id;               // task+0xd0
};

struct ClickTask {
  double x = 0.0;                        // +0x08
  double y = 0.0;                        // +0x10
  std::string button;                    // +0x18
  int clicks = 0;                        // +0x30（0x180040a6f mov [r14+0x30],r12d）
  std::vector<WORD> modifiers;           // +0x38：官方和弦是单一 vector<WORD>（token 序）
  int32_t pid = 0;                       // +0x50（0x180040a83）
  int64_t window = 0;                    // +0x58（0x180040a8b）
  bool menu_flag = false;                // +0x60（0x180040a93 置初值，0x180040c9d 以菜单宿主判定覆写）
  // 官方 task+0x68（0x180040cae / 0x1800414bc）：第 6 参窗口为菜单宿主时取 FindMenuForegroundHostWindow；
  // 第 8 参在场时置 menu_flag = true 并改写为 proof.host_window_id。
  int64_t host_window_id = 0;            // +0x68
  ClickProof proof;                      // +0x70
  std::string session;                   // +0xf0（仅光标叠加层会话回放使用）
};

bool IsCloakedWindow(HWND hwnd) {
  // 官方 0x18000d470：DWMWA_CLOAKED 非零即视为 cloaked（UWP 后台窗 / 虚拟桌面隐藏窗）。
  int cloaked = 0;
  return SUCCEEDED(DynamicDwmGetWindowAttribute(hwnd, kDwmwaCloaked, &cloaked, sizeof(cloaked))) &&
         cloaked != 0;
}

// 官方 0x18001c46f..0x18001c4d9 / 0x18001c889..0x18001c8e9：OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION)
// 取目标进程完整性 RID，与自身（GetCurrentProcess）比较，目标严格大于自身即拒绝（UIPI 会静默丢弃
// 低完整性进程向更高完整性窗口的输入）。任一查询失败同样拒绝。
bool IntegrityAllowsTarget(DWORD pid) {
  DWORD target_rid = 0;
  DWORD self_rid = 0;
  return QueryPidIntegrityRid(pid, &target_rid) &&
         QueryProcessIntegrityRid(GetCurrentProcess(), &self_rid) && target_rid <= self_rid;
}

// 官方 0x18001c440..0x18001c516（第 6 参窗口为空时）：须有前台窗口且其进程非 0、完整性放行；
// 给定 pid 时再次读取前台窗口，其进程须与之一致（前台为空按 0 比较，必然不等）。
bool ForegroundGateNoWindow(int32_t expected_pid) {
  const HWND foreground = GetForegroundWindow();
  if (!foreground) return false;
  DWORD foreground_pid = 0;
  GetWindowThreadProcessId(foreground, &foreground_pid);
  if (foreground_pid == 0) return false;
  if (!IntegrityAllowsTarget(foreground_pid)) return false;
  if (expected_pid != 0) {
    DWORD now_pid = 0;
    const HWND now = GetForegroundWindow();
    if (now) GetWindowThreadProcessId(now, &now_pid);
    if (static_cast<int32_t>(now_pid) != expected_pid) return false;
  }
  return true;
}

struct ClickGateContext {
  int64_t window = 0;              // +0x00：&window
  int32_t pid = 0;                 // +0x08：&pid
  double x = 0.0;                  // +0x10：&x
  double y = 0.0;                  // +0x18：&y
  const ClickProof* proof = nullptr;  // +0x20
  bool menu_flag = false;          // +0x28：&menu_flag
  int64_t host_window_id = 0;      // +0x30：&host_window_id
  RECT rect{};                     // +0x38：进入发送前的窗口矩形快照
};

// 官方 ValidateGate 0x18001c3f0——点击前门控，任何一项不符即 fail-closed：
//   · 第 6 参窗口为空：仅走 ForegroundGateNoWindow；
//   · 关联判定（证明的 host_window_id 非空时）：该宿主窗当前 (pid, tid) 须等于证明的 (host_pid,
//     host_tid)；证明的 host_start / menu_start / producer_id 须分别等于「宿主进程创建 FILETIME 十进制串」
//     「第 6 参 pid 的创建 FILETIME 串」「本进程 producer_id」；钩子已挂装；g_mutation_sequence ==
//     proof.mutation_sequence + 1（+1 即本次调用自身的入口计数）；g_external_input_sequence 未变；
//   · 提供了证明（host_window_id != 0）却未通过关联 → 直接拒绝（期间出现外部/竞争输入）；
//   · 前台一致性：前台根窗即目标；或菜单链（menu_flag 且 host_window_id 非空）下前台根窗等于关联宿主
//     ——已关联时直接放行，未关联时还须 FindMenuForegroundHostWindow(目标) 仍指向该宿主（0x18001c7bc）；
//   · 目标窗口存活、属主 pid 一致、非最小化、未被 cloak、属主 pid 非 0、完整性放行、前台一致；
//   · (round(x), round(y)) 的 WindowFromPoint 根窗即目标，且窗口矩形自快照后未变（EqualRect）。
bool ValidateClickGate(const ClickGateContext& c) {
  if (c.window == 0) return ForegroundGateNoWindow(c.pid);
  const HWND target = reinterpret_cast<HWND>(static_cast<uintptr_t>(c.window));
  const HWND foreground = GetForegroundWindow();
  if (!std::isfinite(c.x) || !std::isfinite(c.y)) return false;
  const double rx = std::round(c.x);
  const double ry = std::round(c.y);
  if (rx < -2147483648.0 || rx > 2147483647.0 || ry < -2147483648.0 || ry > 2147483647.0) return false;
  const ClickProof& proof = *c.proof;
  DWORD host_pid = 0;
  DWORD host_tid = 0;
  if (proof.host_window_id != 0) {
    host_tid = GetWindowThreadProcessId(
        reinterpret_cast<HWND>(static_cast<uintptr_t>(proof.host_window_id)), &host_pid);
  }
  bool associated = false;
  if (proof.host_window_id != 0 && host_pid == proof.host_pid && host_tid == proof.host_tid &&
      QueryProcessStartTime(host_pid) == proof.host_start &&
      QueryProcessStartTime(static_cast<DWORD>(c.pid)) == proof.menu_start &&
      GetProducerId() == proof.producer_id && g_hooks_installed.load(std::memory_order_acquire) &&
      g_mutation_sequence.load(std::memory_order_acquire) ==
          static_cast<uint64_t>(proof.mutation_sequence + 1) &&
      g_external_input_sequence.load(std::memory_order_acquire) ==
          static_cast<uint64_t>(proof.external_input_sequence)) {
    associated = true;
  }
  if (proof.host_window_id != 0 && !associated) return false;
  bool foreground_ok = false;
  if (foreground) {
    if (GetAncestor(foreground, GA_ROOT) == target) {
      foreground_ok = true;
    } else if (c.menu_flag && c.host_window_id != 0) {
      const HWND host = reinterpret_cast<HWND>(static_cast<uintptr_t>(c.host_window_id));
      // 官方 0x18001c7bc：已关联（证明校验通过）时跳过宿主反查；未关联时必须反查一致。
      if (associated || FindMenuForegroundHostWindow(target) == host) {
        if (GetAncestor(foreground, GA_ROOT) == host) {
          foreground_ok = true;
        }
      }
    }
  }
  if (!target || !IsWindow(target)) return false;
  DWORD owner_pid = 0;
  GetWindowThreadProcessId(target, &owner_pid);
  if (static_cast<int32_t>(owner_pid) != c.pid) return false;
  if (IsIconic(target)) return false;
  if (IsCloakedWindow(target)) return false;
  if (owner_pid == 0) return false;
  if (!IntegrityAllowsTarget(owner_pid)) return false;
  if (!foreground_ok) return false;
  POINT pt{};
  pt.x = static_cast<LONG>(rx);
  pt.y = static_cast<LONG>(ry);
  const HWND hit = WindowFromPoint(pt);
  if (!hit) return false;
  if (GetAncestor(hit, GA_ROOT) != target) return false;
  RECT now{};
  if (!GetWindowRect(target, &now)) return false;
  return EqualRect(&now, &c.rect) != FALSE;
}

// 官方 ClickOnce 0x18001bb00：锁表 → cancel_all 即拒 → 坐标归一化 → round 后须落在 int32 内 →
// 以 SetMessageExtraInfo(tag) 包夹 SetCursorPos（使系统排队的鼠标消息携带 tag）→ 单批 INPUT[3]
// {绝对归一化移动 0xC001, DOWN, UP}；UP 标志先登记进按住表、送达后摘除，批次未全量送达则单独补发
// 一条 UP 再判定（仍失败则留在表中，由 ReleaseAllHeld 兜底）。
bool ClickOnce(double x, double y, DWORD down_flag, DWORD up_flag) {
  std::lock_guard<std::mutex> lock(g_input_hold_table_mutex);
  if (g_input_cancel_all.load(std::memory_order_acquire)) return false;
  int nx = 0;
  int ny = 0;
  if (!NormalizePoint(x, y, &nx, &ny)) return false;
  const double rx = std::round(x);
  const double ry = std::round(y);
  if (rx < -2147483648.0 || rx > 2147483647.0 || ry < -2147483648.0 || ry > 2147483647.0) return false;
  const int ix = static_cast<int>(rx);
  const int iy = static_cast<int>(ry);
  const ULONG_PTR previous = static_cast<ULONG_PTR>(
      SetMessageExtraInfo(static_cast<LPARAM>(g_extra_info_tag.load(std::memory_order_acquire))));
  const BOOL moved = SetCursorPos(ix, iy);
  SetMessageExtraInfo(static_cast<LPARAM>(previous));
  if (!moved) return false;
  INPUT inputs[3]{};
  for (INPUT& in : inputs) in.type = INPUT_MOUSE;
  inputs[0].mi.dx = nx;
  inputs[0].mi.dy = ny;
  inputs[0].mi.dwFlags = MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_MOVE | MOUSEEVENTF_VIRTUALDESK;
  inputs[1].mi.dwFlags = down_flag;
  inputs[2].mi.dwFlags = up_flag;
  g_tracked_mouse_ups.insert(up_flag);
  if (SendTagged(3, inputs)) {
    g_tracked_mouse_ups.erase(up_flag);
    return true;
  }
  INPUT release{};
  release.type = INPUT_MOUSE;
  release.mi.dwFlags = up_flag;
  if (SendTagged(1, &release)) {
    g_tracked_mouse_ups.erase(up_flag);
    return true;
  }
  return false;
}

// 抬键守卫：无论正常返回还是异常（如 bad_alloc），已按下的修饰键都按逆序抬起并汇总结果
// （官方 PerformClick / PressChord / RunHoldKey 逆序 KeyUp 取与的统一形态）。
class ModifierReleaseGuard {
 public:
  explicit ModifierReleaseGuard(std::vector<WORD>* pressed) : pressed_(pressed) {}
  ~ModifierReleaseGuard() { Release(); }
  ModifierReleaseGuard(const ModifierReleaseGuard&) = delete;
  ModifierReleaseGuard& operator=(const ModifierReleaseGuard&) = delete;

  // 解除守卫：已按下的键保持按下（keyDownGlobal 成功路径），由 keyUpGlobal / 取消 / env 清理负责释放。
  void Disarm() { released_ = true; }

  bool Release() {
    if (released_) return all_up_;
    released_ = true;
    for (auto it = pressed_->rbegin(); it != pressed_->rend(); ++it) {
      if (!TrackKeyUp(*it)) all_up_ = false;
    }
    return all_up_;
  }

 private:
  std::vector<WORD>* pressed_;
  bool all_up_ = true;
  bool released_ = false;
};

// 官方 PerformClick 0x18001bf20：发送串行锁全程持有；修饰键按序按下、逆序抬起；每击前重验门控；
// 节拍 5ms（有修饰键时）/ 击间 80ms / 收尾 120ms（均以 GetTickCount64 轮询，cancel_all 即中断）；
// 结束后把光标送回原位。返回「全部击中且修饰键全部抬起」。
// 发送串行锁为 try-lock（0x18001bff0 → 0x180076b78）：GetCursorPos 与击数夹取在锁前完成，锁被在途
// hold / 点击 / 拖动占用时立即返回 false、不排队、不迟到补做。
// 官方在成功后另做光标叠加层回放（0x18005f8e0 / 0x18005fd70，受 flagA || ZCODE_CUA_CURSOR_OVERLAY 门控），
// 本仓经 NativeInputReplay 端口转发（见 ax_win_shared.h）；session 形参仅此使用。
bool PerformClick(double x, double y, const std::string& button, int clicks,
                  const std::vector<WORD>& modifiers, int32_t pid, int64_t window, bool menu_flag,
                  int64_t host_window_id, const ClickProof* proof, const std::string* session) {
  DWORD down_flag = 0;
  DWORD up_flag = 0;
  if (!ParseMouseButton(button, &down_flag, &up_flag)) return false;
  if (g_input_cancel_all.load(std::memory_order_acquire)) return false;
  POINT origin{};
  const BOOL has_origin = GetCursorPos(&origin);
  const int count = clicks < 1 ? 1 : (clicks > 3 ? 3 : clicks);
  std::unique_lock<std::mutex> send_lock(g_send_serial_mutex, std::try_to_lock);
  if (!send_lock.owns_lock()) return false;
  ClickProof empty_proof;
  ClickGateContext context;
  context.window = window;
  context.pid = pid;
  context.x = x;
  context.y = y;
  context.proof = proof ? proof : &empty_proof;
  context.menu_flag = menu_flag;
  context.host_window_id = host_window_id;
  if (window != 0) {
    if (!GetWindowRect(reinterpret_cast<HWND>(static_cast<uintptr_t>(window)), &context.rect)) return false;
  }
  if (!ValidateClickGate(context)) return false;
  std::vector<WORD> pressed;
  pressed.reserve(modifiers.size());
  ModifierReleaseGuard release_guard(&pressed);
  bool ok = true;
  for (WORD vk : modifiers) {
    if (!TrackKeyDown(vk)) {
      ok = false;
      break;
    }
    pressed.push_back(vk);
  }
  if (ok) {
    if (!pressed.empty()) InputWait(5);
    for (int i = 0; i < count; i++) {
      if (i > 0) InputWait(80);
      if (!ValidateClickGate(context)) {
        ok = false;
        break;
      }
      ok = ClickOnce(x, y, down_flag, up_flag);
      if (!ok) break;
    }
  }
  const bool all_up = release_guard.Release();
  InputWait(120);
  // 官方 0x18001c30e：全部击中且修饰键全部抬起后、光标归位之前回放动作（仍在发送串行锁内）。
  // 会话非空走 0x18005fd70(x, y, pid, modifier_vk, session)，否则 0x18005f8e0(x, y, pid, modifier_vk, 1)；
  // modifier_vk = 10（无修饰键）或最后按下的修饰键 VK（0x18001c0fa mov edi,0xa / 循环内 movzx edi,[rbx]）。
  if (ok && all_up) {
    ReplayAction(x, y, pid, modifiers.empty() ? 10u : static_cast<uint32_t>(modifiers.back()),
                 session && !session->empty() ? session->c_str() : nullptr);
  }
  if (has_origin) SetCursorPos(origin.x, origin.y);
  return ok && all_up;
}

// 官方 0x1800403d0：实参形态（< 4 参或前 4 参类型不符）→ 抛 TypeError "clickAtPoint(x, y, button,
// clicks, modifiers?) expects two numbers, a button string, a click count, and an optional modifiers
// chord" 并返回 false；其余校验（坐标 / 击数 / 和弦 / 句柄与 pid 配对 / 第 8 参证明字段类型）不符
// 一律不抛、仅返回 false，调用方同步返回 false。
bool ParseClickArgs(Napi::Env env, const Napi::CallbackInfo& info, ClickTask* task) {
  const size_t length = info.Length();
  if (length < 4 || !IsNum(info[0]) || !IsNum(info[1]) || !IsStr(info[2]) || !IsNum(info[3])) {
    TypeErrorThrow(env,
                   "clickAtPoint(x, y, button, clicks, modifiers?) expects two numbers, a button "
                   "string, a click count, and an optional modifiers chord");
    return false;
  }
  task->x = info[0].As<Napi::Number>().DoubleValue();
  task->y = info[1].As<Napi::Number>().DoubleValue();
  task->button = info[2].As<Napi::String>().Utf8Value();
  const double clicks = info[3].As<Napi::Number>().DoubleValue();
  if (!std::isfinite(task->x) || !std::isfinite(task->y) || !std::isfinite(clicks)) return false;
  if (std::trunc(clicks) != clicks || clicks < 1.0 || clicks > 3.0) return false;
  task->clicks = static_cast<int>(clicks);
  // 第 5 参仅当为字符串时参与（非字符串忽略）。官方 0x180040745 `cmp qword [rbp+0xa0],0 ; je 0x1800407b7`：
  // 空串直接跳过和弦解析、视为无修饰键继续点击；非空串解析失败（nullopt）或得到空键序列才 false
  // （0x18004079f `cmp rbx,r15` 比较的是解析结果的 begin/end）。Win11 arm64 真机实证：
  // clickAtPoint(x, y, "left", 1, "") → true，(" ", "shift+bogus") → false。
  if (length >= 5 && IsStr(info[4])) {
    const std::string chord_text = info[4].As<Napi::String>().Utf8Value();
    if (!chord_text.empty()) {
      const std::optional<AxChord> chord = ParseChord(chord_text);
      if (!chord) return false;
      task->modifiers = ChordVks(*chord);
      if (task->modifiers.empty()) return false;
    }
  }
  if (length >= 6 && IsNum(info[5])) task->pid = info[5].As<Napi::Number>().Int32Value();
  if (length >= 7 && IsNum(info[6])) task->window = info[6].As<Napi::Number>().Int64Value();
  // 给了窗口却没给 pid → 无法校验属主，拒绝。
  if (task->window != 0 && task->pid == 0) return false;
  if (task->window != 0) {
    const HWND hwnd = reinterpret_cast<HWND>(static_cast<uintptr_t>(task->window));
    task->menu_flag = PmIsMenuHostWindow(hwnd);
    if (task->menu_flag) {
      task->host_window_id = static_cast<int64_t>(
          reinterpret_cast<uintptr_t>(FindMenuForegroundHostWindow(hwnd)));
    }
  }
  if (length < 8) return true;
  // 第 8 参操作关联证明（官方 0x180040d6e..0x1800414b3）：仅当为对象或函数时才解析——官方 0x180040cd6..
  // 0x180040ceb 对「既非 napi_object 也非 napi_function」的取值 jne 0x1800414c0，而 0x1800414c0 正是
  // argc < 8 的汇合点（mov bl,1 → true）：即按「未传证明」继续点击，不是 false（真机 x64+arm64 与
  // win97 目录 association-non-object-ignored 均为 true / Promise<true>）。解析时 5 个数值键与 3 个字符串键
  // 逐一做 typeof 校验，任一不符 → false（0x1800407b0）。
  const Napi::Value association = info[7];
  if (!association.IsObject() && !association.IsFunction()) return true;
  const Napi::Object assoc = association.As<Napi::Object>();
  static const char* const kNumberKeys[5] = {"host_window_id", "host_pid", "host_tid",
                                              "mutation_sequence", "external_input_sequence"};
  static const char* const kStringKeys[3] = {"host_start", "menu_start", "producer_id"};
  for (const char* key : kNumberKeys) {
    if (!assoc.Get(key).IsNumber()) return false;
  }
  for (const char* key : kStringKeys) {
    if (!assoc.Get(key).IsString()) return false;
  }
  ClickProof& proof = task->proof;
  proof.host_window_id = assoc.Get("host_window_id").As<Napi::Number>().Int64Value();
  proof.host_pid = assoc.Get("host_pid").As<Napi::Number>().Uint32Value();
  proof.host_tid = assoc.Get("host_tid").As<Napi::Number>().Uint32Value();
  proof.host_start = assoc.Get("host_start").As<Napi::String>().Utf8Value();
  proof.menu_start = assoc.Get("menu_start").As<Napi::String>().Utf8Value();
  proof.mutation_sequence = assoc.Get("mutation_sequence").As<Napi::Number>().Int64Value();
  proof.external_input_sequence = assoc.Get("external_input_sequence").As<Napi::Number>().Int64Value();
  proof.producer_id = assoc.Get("producer_id").As<Napi::String>().Utf8Value();
  task->menu_flag = true;
  task->host_window_id = proof.host_window_id;
  return true;
}

// ============================================================================
// 按住状态机（官方 PressChord 0x180013560 / RunHoldKey 0x180013780 / WaitForHold 0x180004480）
// ============================================================================

// 活跃 hold 计数守卫（官方 g_active_hold_count 0x1800c60d8 受 g_hold_state_mutex 保护）。
class ActiveHoldGuard {
 public:
  ActiveHoldGuard() {
    std::lock_guard<std::mutex> lock(g_hold_state_mutex);
    ++g_active_hold_count;
  }
  ~ActiveHoldGuard() {
    std::lock_guard<std::mutex> lock(g_hold_state_mutex);
    --g_active_hold_count;
  }
  ActiveHoldGuard(const ActiveHoldGuard&) = delete;
  ActiveHoldGuard& operator=(const ActiveHoldGuard&) = delete;
};

// 官方 WaitForHold 0x180004480：持 g_hold_state_mutex 以 steady_clock 截止期等待 g_hold_wake_cv；
// 每轮先查「会话已取消 / cancel_all」→ false；到期后复查一次 → true。时长夹到 [0, 30000]，故 0 时长
// 立即成功（真机与反汇编一致：holdKeyGlobal("shift", 0) 在干净进程里返回 true）。
// 本仓追加 g_shutting_down 作为中断条件：最后一个 env 退出时在途 hold 须立刻收尾，不得拖住清理钩子。
bool WaitForHold(int duration_ms, const std::string& session) {
  const auto interrupted = [&]() {
    return IsSessionCancelledLocked(session) ||
           g_input_cancel_all.load(std::memory_order_acquire) ||
           g_shutting_down.load(std::memory_order_acquire);
  };
  std::unique_lock<std::mutex> lock(g_hold_state_mutex);
  if (interrupted()) return false;
  const int ms = duration_ms < 0 ? 0 : (duration_ms > 30000 ? 30000 : duration_ms);
  const std::chrono::steady_clock::time_point deadline =
      std::chrono::steady_clock::now() + std::chrono::milliseconds(ms);
  for (;;) {
    if (interrupted()) return false;
    const auto now = std::chrono::steady_clock::now();
    if (deadline > now) {
      g_hold_wake_cv.wait_for(lock, std::chrono::duration_cast<std::chrono::milliseconds>(deadline - now));
      continue;
    }
    if (interrupted()) return false;
    return true;
  }
}

// 官方 RunHoldKey 0x180013780：空和弦 / cancel_all / 会话已取消 → false；对发送串行锁 try-lock（0x1800138a1
// 调 _Mtx_trylock 桩 0x180076b78，失败 `xor bl,bl` 即返 false，绝不排队）；成功后才取 g_hold_state_mutex
// 令活跃计数 +1（0x1800138c2）；逐键 KeyDown（任一失败即进入抬键）；全部按下才等待；逆序 KeyUp 取与；
// 计数 -1；返回「等待完整 && 全部抬起」。
bool RunHoldKey(const std::vector<WORD>& vks, int duration_ms, const std::string& session) {
  if (vks.empty()) return false;
  if (g_input_cancel_all.load(std::memory_order_acquire)) return false;
  {
    std::lock_guard<std::mutex> lock(g_hold_state_mutex);
    if (IsSessionCancelledLocked(session)) return false;
  }
  std::unique_lock<std::mutex> send_lock(g_send_serial_mutex, std::try_to_lock);
  if (!send_lock.owns_lock()) return false;
  ActiveHoldGuard active_guard;
  std::vector<WORD> pressed;
  pressed.reserve(vks.size());
  ModifierReleaseGuard release_guard(&pressed);
  bool all_down = true;
  for (WORD vk : vks) {
    if (!TrackKeyDown(vk)) {
      all_down = false;
      break;
    }
    pressed.push_back(vk);
  }
  bool completed = false;
  if (all_down && pressed.size() == vks.size()) completed = WaitForHold(duration_ms, session);
  const bool all_up = release_guard.Release();
  return completed && all_up;
}

// 官方 PressChord 0x180013560：空和弦 / cancel_all → false；对发送串行锁 try-lock（0x1800135a6 →
// 0x180076b78，失败即 false，绝不排队）成功后全按下、逆序全抬起。
bool PressChord(const std::vector<WORD>& vks) {
  if (vks.empty()) return false;
  if (g_input_cancel_all.load(std::memory_order_acquire)) return false;
  std::unique_lock<std::mutex> send_lock(g_send_serial_mutex, std::try_to_lock);
  if (!send_lock.owns_lock()) return false;
  std::vector<WORD> pressed;
  pressed.reserve(vks.size());
  ModifierReleaseGuard release_guard(&pressed);
  bool all_down = true;
  for (WORD vk : vks) {
    if (!TrackKeyDown(vk)) {
      all_down = false;
      break;
    }
    pressed.push_back(vk);
  }
  if (pressed.size() != vks.size()) all_down = false;
  const bool all_up = release_guard.Release();
  return all_down && all_up;
}

// ============================================================================
// W15 具名 Worker（SafeAsyncWorker 第 21 / 22 号；官方 WinBoolWorker 0x180043a10 /
// TypeTextOutcomeWorker 0x1800423c0）
// ============================================================================

// 以 value 立即结算的 Promise（官方 0x1800462d0：空和弦 / 已 cancel_all 的 holdKeyGlobalAsync 返回
// Promise.resolve(false)）。
Napi::Promise ResolvedPromise(Napi::Env env, const Napi::Value& value) {
  Napi::Promise::Deferred deferred = Napi::Promise::Deferred::New(env);
  deferred.Resolve(value);
  return deferred.Promise();
}

// holdKeyGlobalAsync 与 clickAtPointAsync 共用：后台执行返回 bool 的任务；OnOK 以该布尔结算 Promise
// （0x180043b70），OnError 以 false 结算（0x180043c20）——绝不 reject。
class WinBoolWorker final : public SafeAsyncWorker {
 public:
  WinBoolWorker(Napi::Env env, std::function<bool()> task)
      : SafeAsyncWorker(env, "WinBoolWorker"),
        task_(std::move(task)),
        deferred_(Napi::Promise::Deferred::New(env)) {}

  Napi::Promise Promise() const { return deferred_.Promise(); }

  void OnOK() override { deferred_.Resolve(Napi::Boolean::New(Env(), result_)); }

  void OnError(const Napi::Error&) override { deferred_.Resolve(Napi::Boolean::New(Env(), false)); }

 protected:
  void ExecuteImpl() override {
    ScopedDpiAwareness dpi_guard;
    result_ = task_();
  }

 private:
  std::function<bool()> task_;
  bool result_ = false;
  Napi::Promise::Deferred deferred_;
};

// typeTextGlobalAsync 专用：后台逐字符注入并回报 {ok, sent, total}；ok = total != 0 && sent == total
// （空文本 → false，0x180041da0）；出错以 {} 结算（0x1800420c0）。
class TypeTextOutcomeWorker final : public SafeAsyncWorker {
 public:
  TypeTextOutcomeWorker(Napi::Env env, std::string text)
      : SafeAsyncWorker(env, "TypeTextOutcomeWorker"),
        text_(std::move(text)),
        deferred_(Napi::Promise::Deferred::New(env)) {}

  Napi::Promise Promise() const { return deferred_.Promise(); }

  void OnOK() override {
    Napi::Env env = Env();
    Napi::Object result = Napi::Object::New(env);
    result.Set("ok", Napi::Boolean::New(env, outcome_.total != 0 && outcome_.sent == outcome_.total));
    result.Set("sent", Napi::Number::New(env, static_cast<double>(outcome_.sent)));
    result.Set("total", Napi::Number::New(env, static_cast<double>(outcome_.total)));
    deferred_.Resolve(result);
  }

  void OnError(const Napi::Error&) override { deferred_.Resolve(Napi::Object::New(Env())); }

 protected:
  void ExecuteImpl() override {
    ScopedDpiAwareness dpi_guard;
    outcome_ = TypeTextCore(text_);
  }

 private:
  std::string text_;
  TypeTextOutcome outcome_;
  Napi::Promise::Deferred deferred_;
};

// 官方 BuildEntry 0x18002a960：windowsOperationScene 的窗口条目。键序 window_id / pid / tid /
// root_window_id / owner_window_id / bundle_id / window_generation / visible / bounds / process_start_time /
// decorative；非窗口句柄返回空对象；process_start_time 仅在 OpenProcess + GetProcessTimes 成功时写入。
Napi::Object SceneWindowEntry(Napi::Env env, HWND hwnd) {
  Napi::Object obj = Napi::Object::New(env);
  if (!IsWindow(hwnd)) return obj;
  DWORD pid = 0;
  const DWORD tid = GetWindowThreadProcessId(hwnd, &pid);
  const HWND root = static_cast<HWND>(GetAncestor(hwnd, GA_ROOT));
  const HWND owner = GetWindow(hwnd, GW_OWNER);
  obj.Set("window_id",
          Napi::Number::New(env, static_cast<double>(reinterpret_cast<uintptr_t>(hwnd))));
  obj.Set("pid", Napi::Number::New(env, static_cast<double>(pid)));
  obj.Set("tid", Napi::Number::New(env, static_cast<double>(tid)));
  obj.Set("root_window_id", Napi::Number::New(env, static_cast<double>(reinterpret_cast<uintptr_t>(root))));
  obj.Set("owner_window_id",
          Napi::Number::New(env, static_cast<double>(reinterpret_cast<uintptr_t>(owner))));
  obj.Set("bundle_id", Napi::String::New(env, Narrow(ProcessImagePathK32(pid))));
  obj.Set("window_generation",
          Napi::Number::New(env, static_cast<double>(QueryWindowIdentityGeneration(hwnd))));
  // 官方 0x18002af8a..0x18002afad：可见 = IsWindowVisible && !IsIconic && !cloaked。
  bool visible = false;
  if (IsWindowVisible(hwnd) && !IsIconic(hwnd) && !IsCloakedWindow(hwnd)) visible = true;
  obj.Set("visible", Napi::Boolean::New(env, visible));
  RECT rect{};
  GetWindowRect(hwnd, &rect);
  obj.Set("bounds",
          BoundsArray(env, rect.left, rect.top, rect.right - rect.left, rect.bottom - rect.top));
  {
    ScopedHandle process(OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid));
    if (process) {
      FILETIME creation{};
      FILETIME exit_time{};
      FILETIME kernel{};
      FILETIME user{};
      if (GetProcessTimes(process.Get(), &creation, &exit_time, &kernel, &user)) {
        const uint64_t started =
            (static_cast<uint64_t>(creation.dwHighDateTime) << 32) | creation.dwLowDateTime;
        obj.Set("process_start_time", Napi::String::New(env, std::to_string(started)));
      }
    }
  }
  // 官方 0x18002b4ef..0x18002b642：系统装饰类名 → true；弹出菜单 / 经典对话框类 → false；
  // 线程焦点落在本窗内 → false；否则 WS_EX_LAYERED|WS_EX_TRANSPARENT（0x80020，0x18002b62f
  // `and esi,0x80020` 后全等比较）同时置位才视为装饰窗。
  wchar_t class_name[64]{};
  const int class_len = GetClassNameW(hwnd, class_name, 64);
  const std::wstring class_str(class_len > 0 ? class_name : L"",
                                 class_len > 0 ? static_cast<size_t>(class_len) : 0u);
  bool decorative = false;
  if (IsSystemSurfaceClass(class_str)) {
    decorative = true;
  } else if (class_str != L"#32768" && class_str != L"#32770" && !HasFocusedDescendantInWindow(hwnd)) {
    const LONG ex_style = GetWindowLongW(hwnd, GWL_EXSTYLE);
    decorative = (ex_style & 0x80020) == 0x80020;
  }
  obj.Set("decorative", Napi::Boolean::New(env, decorative));
  return obj;
}

}  // namespace

// ============================================================================
// 跨 TU 契约：低级输入钩子线程启停、按住释放、前台回退点击
// ============================================================================

void InitInputMonitorHooks() {
  EnsureExtraInfoTag();
  // 官方在模块入口无条件起线程（0x180047fb2；Session 0 / 启动失败态亦挂装成功，monitor_ready=true）。本仓与
  // 之对齐、不设启动态门禁：WH_*_LL 钩子按会话 / 桌面隔离，Session 0 的钩子线程只挂在无输入的桌面，不进入
  // 交互会话的输入链路；各全局输入导出在 Session 0 仍由自身的启动态门禁同步返回 false（与官方同）。仅保留
  // 「正在关停则不起」。
  if (g_shutting_down.load(std::memory_order_acquire)) return;
  std::unique_lock<std::mutex> lifecycle_lock(g_hook_lifecycle_mutex);
  // 停止进行中：陪等其结束（有界；停止方等待期间不持本锁，故不会与之互等）后再启动，保证起 / 停串行。
  if (g_hook_stopping) {
    g_hook_stopped_cv.wait_for(lifecycle_lock, std::chrono::milliseconds(kHookStopTimeoutMs),
                               [] { return !g_hook_stopping; });
    if (g_hook_stopping) return;
  }
  if (g_hook_thread) return;
  const uint64_t generation = g_hook_generation.fetch_add(1, std::memory_order_acq_rel) + 1;
  g_hook_ready_generation = 0;
  DWORD thread_id = 0;
  HANDLE thread = CreateThread(nullptr, 0, InputHookThreadProc,
                               reinterpret_cast<LPVOID>(static_cast<uintptr_t>(generation)), 0, &thread_id);
  if (!thread) return;
  // 线程 id 由启动方在发布句柄之前写入：停止方只要取到句柄，读到的就一定是这个线程的 id。
  g_hook_thread_id.store(thread_id, std::memory_order_release);
  g_hook_thread = thread;
  // 官方 WaitForSingleObject(event, INFINITE)；本仓在生命周期锁上有界等待就绪（等待期间该锁被释放，
  // 线程入口方能取锁发布句柄），避免挂装卡死阻塞模块初始化。
  g_hook_ready_cv.wait_for(lifecycle_lock, std::chrono::milliseconds(kHookStartTimeoutMs),
                           [&] { return g_hook_ready_generation == generation; });
}

void ShutdownInputMonitorHooks() {
  HANDLE thread = nullptr;
  DWORD thread_id = 0;
  {
    std::unique_lock<std::mutex> lifecycle_lock(g_hook_lifecycle_mutex);
    thread = g_hook_thread;
    if (!thread) {
      // 没有线程可停：若另一停止方正陪等其线程退出，则陪等到它结束（有界），保证返回时确已停止。
      if (g_hook_stopping) {
        g_hook_stopped_cv.wait_for(lifecycle_lock, std::chrono::milliseconds(kHookStopTimeoutMs),
                                   [] { return !g_hook_stopping; });
      }
      return;
    }
    // 取走句柄（先置空：后到的停止方 / 启动方不会再用到它）并标记停止进行中。
    g_hook_thread = nullptr;
    g_hook_stopping = true;
    // 取走线程 id（exchange 为 0）：每个 id 至多被投递一次；线程自退时已自行清零，此处读到 0 即不投递。
    thread_id = g_hook_thread_id.exchange(0, std::memory_order_acq_rel);
  }
  // 仅向仍在运行的线程投递：线程已退出而 id 尚未被其清零的窄窗内，不得向可能已被系统回收复用的 id 投 WM_QUIT。
  if (thread_id != 0 && WaitForSingleObject(thread, 0) != WAIT_OBJECT_0) PostThreadMessageW(thread_id, WM_QUIT, 0, 0);
  // 官方 WaitForSingleObject(thread, INFINITE)；本仓有界等待，且等待期间不持生命周期锁——线程入口的发布阶段
  // 需要该锁，其见到 g_hook_stopping 即不发布、直接退出，故即便 WM_QUIT 因队列未建而丢失也能及时收敛。
  const bool exited = WaitForSingleObject(thread, kHookStopTimeoutMs) == WAIT_OBJECT_0;
  {
    std::lock_guard<std::mutex> lifecycle_lock(g_hook_lifecycle_mutex);
    if (!exited) {
      // 超时兜底（系统级卡死）：启动代次再 +1 使该线程的后续动作自我作废（它若还卡在入口，锁内复查见到代次
      // 不符即自行摘钩退出、不触碰任何共享槽位），清 g_hooks_installed，并由停止方 exchange 取走两钩句柄各摘
      // 一次——保证不再有钩子回调进入本模块，且清理钩子不被无限挂起。
      g_hook_generation.fetch_add(1, std::memory_order_acq_rel);
      g_hooks_installed.store(false, std::memory_order_release);
      if (HHOOK hook = g_mouse_hook.exchange(nullptr, std::memory_order_acq_rel)) UnhookWindowsHookEx(hook);
      if (HHOOK hook = g_keyboard_hook.exchange(nullptr, std::memory_order_acq_rel)) {
        UnhookWindowsHookEx(hook);
      }
    }
    g_hook_stopping = false;
  }
  g_hook_stopped_cv.notify_all();
  CloseHandle(thread);
}

void ShutdownInputHolds() {
  // 调用方已置 g_shutting_down：唤醒在途 hold（WaitForHold 以其为中断条件），有界排空让 Worker
  // 先行抬键，再补发仍滞留在按住表中的 KEYUP / MOUSEUP。
  g_hold_wake_cv.notify_all();
  const ULONGLONG deadline = GetTickCount64() + 100;
  for (;;) {
    {
      std::lock_guard<std::mutex> lock(g_hold_state_mutex);
      if (g_active_hold_count <= 0) break;
    }
    if (GetTickCount64() >= deadline) break;
    Sleep(5);
    g_hold_wake_cv.notify_all();
  }
  ReleaseAllHeld();
}

// W11 遗留契约（ax_win_shared.h 声明）：W15 起 holdKeyGlobalAsync 改走 RunHoldKey 追踪表，不再经此登记；
// 保留实现以兼容既有声明，语义改为直接对 W15 按住表操作。
uint64_t RegisterHeldChord(const AxChord& chord) {
  const uint64_t id = g_held_chord_seq.fetch_add(1, std::memory_order_acq_rel) + 1;
  std::lock_guard<std::mutex> lock(g_held_chords_mutex);
  g_held_chords[id] = chord;
  return id;
}

void ReleaseHeldChord(uint64_t hold_id) {
  // 仅当登记仍在时才发送 KEYUP：清理钩子已代为释放的按住不得重复释放。
  AxChord chord;
  {
    std::lock_guard<std::mutex> lock(g_held_chords_mutex);
    const auto it = g_held_chords.find(hold_id);
    if (it == g_held_chords.end()) return;
    chord = it->second;
    g_held_chords.erase(it);
  }
  for (auto it = chord.keys.rbegin(); it != chord.keys.rend(); ++it) TrackKeyUp(*it);
  for (auto it = chord.modifiers.rbegin(); it != chord.modifiers.rend(); ++it) TrackKeyUp(*it);
}

void SetNativeInputReplay(const NativeInputReplay* replay) noexcept {
  g_native_input_replay.store(replay, std::memory_order_release);
}

// 两个 UIA 工作类成功之后的回放（回官方：台账 116 第六块，win 规格 §17.7.1 第 5 条；分派在 ax_win_uia.cc）。
// 走上面同一张端口表：类型 3 的两个入口（0x18005f8e0／0x18005fd70）本仓合在 action 一个成员里，靠会话串
// 是否为空区分；类型 2（0x18005f640）是端口表新加的成员，未注册时为空操作。
void ReplayWorkerAction(double x, double y, int32_t pid, const char* session_utf8) {
  ReplayAction(x, y, pid, 0u, session_utf8);
}

void ReplayWorkerTrackedMoveRipple(double x, double y) {
  const NativeInputReplay* replay = g_native_input_replay.load(std::memory_order_acquire);
  if (replay && replay->tracked_move_ripple) replay->tracked_move_ripple(x, y);
}

// setFocused 尾部回退点击（官方 0x18003ca20）：PerformClick(x, y, "left", 1, 空修饰, pid 0, window 0,
// menu_flag 0, host 0, 空 proof, session null)——第 6 参窗口为空，走 ForegroundGateNoWindow(0)。
bool PerformForegroundClick(double x, double y) {
  static const std::vector<WORD> kNoModifiers;
  return PerformClick(x, y, std::string("left"), 1, kNoModifiers, 0, 0, false, 0, nullptr, nullptr);
}

// ============================================================================
// 全局鼠标 / 键盘 / 焦点策略导出
//
// 统一形态（官方 x64 反汇编实证）：
//   · 14 个「变更型导出」经入口蹦床 0x180050b70 注册，每次调用 g_mutation_sequence +1（含被门禁/校验
//     直接返回的调用），故本 TU 的这些导出一律先 MarkMutation()；
//   · 启动态门禁（g_uia && g_startup_ok）先于实参校验，未就绪同步返回 false（Promise 型导出亦同步返回
//     false，不返回 Promise）；
//   · 实参形态不符 → TypeError；其余非法取值 → false。
// ============================================================================

Napi::Value MoveTo(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  MarkMutation();
  if (!IsUiaReady()) return Napi::Boolean::New(env, false);
  // 官方 0x18003e890：< 2 参或任一非 number → TypeError；非有限 → false；结果取 MoveAbs。
  if (info.Length() < 2 || !IsNum(info[0]) || !IsNum(info[1])) {
    return TypeErrorThrow(env, "moveTo(x, y) expects two finite numbers");
  }
  const double x = info[0].As<Napi::Number>().DoubleValue();
  const double y = info[1].As<Napi::Number>().DoubleValue();
  if (!std::isfinite(x) || !std::isfinite(y)) return Napi::Boolean::New(env, false);
  return Napi::Boolean::New(env, MoveAbs(x, y));
}

Napi::Value MouseDown(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  MarkMutation();
  if (!IsUiaReady()) return Napi::Boolean::New(env, false);
  if (info.Length() < 1 || !IsStr(info[0])) {
    return TypeErrorThrow(env, "mouseDown(button) expects a button string");
  }
  return Napi::Boolean::New(env, TrackMouseDown(info[0].As<Napi::String>().Utf8Value()));
}

Napi::Value MouseUp(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  MarkMutation();
  if (!IsUiaReady()) return Napi::Boolean::New(env, false);
  if (info.Length() < 1 || !IsStr(info[0])) {
    return TypeErrorThrow(env, "mouseUp(button) expects a button string");
  }
  return Napi::Boolean::New(env, TrackMouseUp(info[0].As<Napi::String>().Utf8Value()));
}

Napi::Value Drag(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  MarkMutation();
  if (!IsUiaReady()) return Napi::Boolean::New(env, false);
  // 官方 0x18003fb60：< 5 参或前 4 参非 number / 第 5 参非 string → TypeError；非有限坐标 → false；
  // 未知按钮 → false。
  if (info.Length() < 5 || !IsNum(info[0]) || !IsNum(info[1]) || !IsNum(info[2]) || !IsNum(info[3]) ||
      !IsStr(info[4])) {
    return TypeErrorThrow(env,
                          "drag(fromX, fromY, toX, toY, button) expects four numbers and a button");
  }
  const double from_x = info[0].As<Napi::Number>().DoubleValue();
  const double from_y = info[1].As<Napi::Number>().DoubleValue();
  const double to_x = info[2].As<Napi::Number>().DoubleValue();
  const double to_y = info[3].As<Napi::Number>().DoubleValue();
  if (!std::isfinite(from_x) || !std::isfinite(from_y) || !std::isfinite(to_x) || !std::isfinite(to_y)) {
    return Napi::Boolean::New(env, false);
  }
  const std::string button = info[4].As<Napi::String>().Utf8Value();
  DWORD down_flag = 0;
  DWORD up_flag = 0;
  if (!ParseMouseButton(button, &down_flag, &up_flag)) return Napi::Boolean::New(env, false);
  // 官方 0x18004001b..0x180040132：发送串行锁内——记住光标 → MoveAbs(起点) → MouseDown → 12 个等分插值
  // 移动（r15d 自 1 起、`cmp r15d,0xc ; jg` 收尾，即 t = 1/12..12/12，末点恰为终点）→ 若已按下则
  // MouseUp → 成功时等 40ms → 光标归位；返回 ok && up_ok。Win11 arm64 真机以 input_monitor_counters.own
  // 实测一次 drag 共 15 条鼠标输入（1 起点 + 1 DOWN + 12 插值 + 1 UP）。
  POINT origin{};
  const BOOL has_origin = GetCursorPos(&origin);
  // 发送串行锁为 try-lock（0x18003ff79 → 0x180076b78）：被在途 hold / 点击 / 拖动占用时同步返回 false、不排队。
  std::unique_lock<std::mutex> send_lock(g_send_serial_mutex, std::try_to_lock);
  if (!send_lock.owns_lock()) return Napi::Boolean::New(env, false);
  bool ok = MoveAbs(from_x, from_y);
  bool down_ok = false;
  if (ok) {
    down_ok = TrackMouseDown(button);
    ok = down_ok;
  }
  if (ok) {
    for (int step = 1; step <= 12 && ok; step++) {
      const double t = static_cast<double>(step) / 12.0;
      ok = MoveAbs(from_x + (to_x - from_x) * t, from_y + (to_y - from_y) * t);
    }
  }
  bool up_ok = true;
  if (down_ok) up_ok = TrackMouseUp(button);
  if (ok && up_ok) InputWait(40);
  if (has_origin) SetCursorPos(origin.x, origin.y);
  return Napi::Boolean::New(env, ok && up_ok);
}

Napi::Value ScrollAt(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  MarkMutation();
  if (!IsUiaReady()) return Napi::Boolean::New(env, false);
  if (info.Length() < 4 || !IsNum(info[0]) || !IsNum(info[1]) || !IsNum(info[2]) || !IsStr(info[3])) {
    return TypeErrorThrow(
        env, "scrollAt(x, y, delta, direction) expects three numbers and a direction");
  }
  const double x = info[0].As<Napi::Number>().DoubleValue();
  const double y = info[1].As<Napi::Number>().DoubleValue();
  const double delta = info[2].As<Napi::Number>().DoubleValue();
  const std::string direction = info[3].As<Napi::String>().Utf8Value();
  // 官方 0x18003ef1f..0x18003ef7a：x / y / delta 任一非有限 → false；delta 须为整数且 0 <= delta <= 100。
  if (!std::isfinite(x) || !std::isfinite(y) || !std::isfinite(delta)) {
    return Napi::Boolean::New(env, false);
  }
  if (std::round(delta) != delta || delta < 0.0 || delta > 100.0) {
    return Napi::Boolean::New(env, false);
  }
  // 官方 0x18003efa6..0x18003f081：方向仅接受 up / down / left / right，其余直接 false（不移动光标）。
  const bool wheel = direction == "up" || direction == "down";
  const bool positive = direction == "up" || direction == "right";
  if (!wheel && direction != "left" && direction != "right") return Napi::Boolean::New(env, false);
  if (!MoveAbs(x, y)) return Napi::Boolean::New(env, false);
  const int notches = static_cast<int>(delta);
  if (notches == 0) return Napi::Boolean::New(env, true);
  // 官方 0x18003f15a..0x18003f20c：up / down 发 WHEEL，left / right 发 HWHEEL；up / right 为 +120·n，
  // down / left 为 −120·n。
  INPUT in{};
  in.type = INPUT_MOUSE;
  in.mi.dwFlags = wheel ? MOUSEEVENTF_WHEEL : MOUSEEVENTF_HWHEEL;
  // mouseData 为 DWORD：负向滚动以 2 的补码位型写入（与官方对 -120·n 的 int 写法位型一致）。
  in.mi.mouseData = static_cast<DWORD>(positive ? notches * 120 : -notches * 120);
  std::lock_guard<std::mutex> lock(g_input_hold_table_mutex);
  if (g_input_cancel_all.load(std::memory_order_acquire)) return Napi::Boolean::New(env, false);
  return Napi::Boolean::New(env, SendTagged(1, &in));
}

// 公共入口：门禁 → 实参解析 → 执行；任一步失败同步返回 false（形态不符时抛出的 TypeError 处于 pending 态，
// 返回值不再有意义，与官方 napi_get_boolean(false) 的兜底返回一致）。
Napi::Value ClickAtPoint(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  MarkMutation();
  if (!IsUiaReady()) return Napi::Boolean::New(env, false);
  ClickTask task;
  if (!ParseClickArgs(env, info, &task)) return Napi::Boolean::New(env, false);
  return Napi::Boolean::New(env, PerformClick(task.x, task.y, task.button, task.clicks, task.modifiers,
                                              task.pid, task.window, task.menu_flag, task.host_window_id,
                                              &task.proof, nullptr));
}

Napi::Value ClickAtPointAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  MarkMutation();
  if (!IsUiaReady()) return Napi::Boolean::New(env, false);
  ClickTask task;
  if (!ParseClickArgs(env, info, &task)) return Napi::Boolean::New(env, false);
  task.session.clear();
  // 官方 0x180045743..：任务按值拷入 WinBoolWorker（thunk 0x1800551e0 → PerformClick），Promise<boolean>。
  auto* worker = new WinBoolWorker(env, [task]() {
    return PerformClick(task.x, task.y, task.button, task.clicks, task.modifiers, task.pid, task.window,
                        task.menu_flag, task.host_window_id, &task.proof, &task.session);
  });
  Napi::Promise promise = worker->Promise();
  worker->Queue();
  return promise;
}

Napi::Value TypeTextGlobal(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  MarkMutation();
  if (!IsUiaReady()) return Napi::Boolean::New(env, false);
  if (info.Length() < 1 || !IsStr(info[0])) {
    return TypeErrorThrow(env, "typeTextGlobal(text) expects a string");
  }
  // 官方 0x180041b0f..0x180041b1d：total != 0 && sent == total——空文本返回 false。
  const TypeTextOutcome outcome = TypeTextCore(info[0].As<Napi::String>().Utf8Value());
  return Napi::Boolean::New(env, outcome.total != 0 && outcome.sent == outcome.total);
}

Napi::Value TypeTextGlobalAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  MarkMutation();
  if (!IsUiaReady()) return Napi::Boolean::New(env, false);
  if (info.Length() < 1 || !IsStr(info[0])) {
    return TypeErrorThrow(env, "typeTextGlobalAsync(text) expects a string");
  }
  auto* worker = new TypeTextOutcomeWorker(env, info[0].As<Napi::String>().Utf8Value());
  Napi::Promise promise = worker->Promise();
  worker->Queue();
  return promise;
}

Napi::Value PressKeyGlobal(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  MarkMutation();
  if (!IsUiaReady()) return Napi::Boolean::New(env, false);
  if (info.Length() < 1 || !IsStr(info[0])) {
    return TypeErrorThrow(env, "pressKeyGlobal(text) expects a key chord string");
  }
  const std::optional<AxChord> chord = ParseChord(info[0].As<Napi::String>().Utf8Value());
  const std::vector<WORD> vks = chord ? ChordVks(*chord) : std::vector<WORD>();
  if (vks.empty()) return Napi::Boolean::New(env, false);
  return Napi::Boolean::New(env, PressChord(vks));
}

Napi::Value KeyDownGlobal(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  MarkMutation();
  if (!IsUiaReady()) return Napi::Boolean::New(env, false);
  if (info.Length() < 1 || !IsStr(info[0])) {
    return TypeErrorThrow(env, "keyDownGlobal(text) expects a key chord string");
  }
  const std::optional<AxChord> chord = ParseChord(info[0].As<Napi::String>().Utf8Value());
  const std::vector<WORD> vks = chord ? ChordVks(*chord) : std::vector<WORD>();
  if (vks.empty()) return Napi::Boolean::New(env, false);
  if (g_input_cancel_all.load(std::memory_order_acquire)) return Napi::Boolean::New(env, false);
  // 官方 0x180042b9d..0x180042d34：对发送串行锁 try-lock（0x180042bac → 0x180076b78，失败即
  // napi_get_boolean(false)，不排队）成功后在锁内逐键 KeyDown；任一失败即逆序抬起已按下键并返回 false。
  std::unique_lock<std::mutex> send_lock(g_send_serial_mutex, std::try_to_lock);
  if (!send_lock.owns_lock()) return Napi::Boolean::New(env, false);
  std::vector<WORD> pressed;
  pressed.reserve(vks.size());
  ModifierReleaseGuard release_guard(&pressed);
  bool ok = true;
  for (WORD vk : vks) {
    if (!TrackKeyDown(vk)) {
      ok = false;
      break;
    }
    pressed.push_back(vk);
  }
  // 成功：按键保持按下并留在按住表（keyUpGlobal / 取消 / env 清理负责释放）；失败：逆序抬起已按下键。
  if (ok) {
    release_guard.Disarm();
  } else {
    release_guard.Release();
  }
  return Napi::Boolean::New(env, ok);
}

Napi::Value KeyUpGlobal(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  MarkMutation();
  if (!IsUiaReady()) return Napi::Boolean::New(env, false);
  if (info.Length() < 1 || !IsStr(info[0])) {
    return TypeErrorThrow(env, "keyUpGlobal(text) expects a key chord string");
  }
  const std::optional<AxChord> chord = ParseChord(info[0].As<Napi::String>().Utf8Value());
  const std::vector<WORD> vks = chord ? ChordVks(*chord) : std::vector<WORD>();
  if (vks.empty()) return Napi::Boolean::New(env, false);
  // 官方 0x180043122..：不受 cancel_all 约束；对发送串行锁 try-lock（0x180043131 → 0x180076b78，失败即
  // false）成功后在锁内自末尾向前 KeyUp，结果取与。
  std::unique_lock<std::mutex> send_lock(g_send_serial_mutex, std::try_to_lock);
  if (!send_lock.owns_lock()) return Napi::Boolean::New(env, false);
  bool ok = true;
  for (auto it = vks.rbegin(); it != vks.rend(); ++it) {
    if (!TrackKeyUp(*it)) ok = false;
  }
  return Napi::Boolean::New(env, ok);
}

namespace {

// 官方 holdKeyGlobal / holdKeyGlobalAsync 共用的实参校验（0x180043420 / 0x180045b00）：
// < 2 参 → TypeError；第 1 参非 string → TypeError；第 2 参非 number → TypeError；
// 可选第 3 参仅当为 string 时作为会话名（否则视为无会话）；时长须有限且 0 <= ms <= 30000。
// 返回 false 仅表示实参形态不符（TypeError 已 pending）；时长越界经 *duration_valid = false 上报——
// 同步导出据此同步返回 false，异步导出须据此返回 Promise.resolve(false)（官方 0x180045d6e /
// 0x180045d79 / 0x180045d87 三处比较全部跳 0x18004604b → 0x1800462d0，而非 napi_get_boolean；
// Win11 arm64 真机实证 holdKeyGlobalAsync("shift", -1 / 30001 / NaN) 均结算为 Promise<false>）。
bool ParseHoldArgs(Napi::Env env, const Napi::CallbackInfo& info, std::vector<WORD>* vks,
                   int* duration_ms, bool* duration_valid, std::string* session, const char* message) {
  const size_t length = info.Length();
  if (length < 2 || !IsStr(info[0]) || !IsNum(info[1])) {
    TypeErrorThrow(env, message);
    return false;
  }
  if (length >= 3 && IsStr(info[2])) *session = info[2].As<Napi::String>().Utf8Value();
  const double duration = info[1].As<Napi::Number>().DoubleValue();
  *duration_valid = std::isfinite(duration) && duration >= 0.0 && duration <= 30000.0;
  *duration_ms = *duration_valid ? static_cast<int>(duration) : 0;
  const std::optional<AxChord> chord = ParseChord(info[0].As<Napi::String>().Utf8Value());
  *vks = chord ? ChordVks(*chord) : std::vector<WORD>();
  return true;
}

}  // namespace

Napi::Value HoldKeyGlobal(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  MarkMutation();
  if (!IsUiaReady()) return Napi::Boolean::New(env, false);
  std::vector<WORD> vks;
  int duration_ms = 0;
  bool duration_valid = false;
  std::string session;
  if (!ParseHoldArgs(env, info, &vks, &duration_ms, &duration_valid, &session,
                     "holdKeyGlobal(text, durationMs) expects a key chord and a duration")) {
    return Napi::Boolean::New(env, false);
  }
  if (!duration_valid || vks.empty()) return Napi::Boolean::New(env, false);
  return Napi::Boolean::New(env, RunHoldKey(vks, duration_ms, session));
}

Napi::Value HoldKeyGlobalAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  MarkMutation();
  if (!IsUiaReady()) return Napi::Boolean::New(env, false);
  std::vector<WORD> vks;
  int duration_ms = 0;
  bool duration_valid = false;
  std::string session;
  if (!ParseHoldArgs(env, info, &vks, &duration_ms, &duration_valid, &session,
                     "holdKeyGlobalAsync(text, durationMs) expects a key chord and a duration")) {
    return Napi::Boolean::New(env, false);
  }
  // 官方 0x18004604b / 0x180045db3 / 0x180045e31：时长越界、空和弦或已 cancel_all 一律
  // Promise.resolve(false)；否则 WinBoolWorker(thunk 0x1800550e0 → RunHoldKey) → Promise<boolean>，
  // 绝不 reject。
  if (!duration_valid) return ResolvedPromise(env, Napi::Boolean::New(env, false));
  if (vks.empty()) return ResolvedPromise(env, Napi::Boolean::New(env, false));
  if (g_input_cancel_all.load(std::memory_order_acquire)) {
    return ResolvedPromise(env, Napi::Boolean::New(env, false));
  }
  auto* worker =
      new WinBoolWorker(env, [vks, duration_ms, session]() { return RunHoldKey(vks, duration_ms, session); });
  Napi::Promise promise = worker->Promise();
  worker->Queue();
  return promise;
}

bool InputCancelAllLatched() {
  // cancel_all 粘滞标志（官方 x64 0x1800c6070、arm64 0x1800e3e90）的只读访问：RestoreForegroundWindow 第二轮之前的等待
  // 遇到它置位就不再等（官方 0x1800473a0）。只读、不改。
  return g_input_cancel_all.load(std::memory_order_acquire);
}

Napi::Value PreventActivation(const Napi::CallbackInfo& info) {
  std::lock_guard<std::mutex> lock(g_focus_mutex);
  g_prevent_activation = true;
  return Napi::Boolean::New(info.Env(), false);
}

Napi::Value ReenableActivation(const Napi::CallbackInfo& info) {
  std::lock_guard<std::mutex> lock(g_focus_mutex);
  g_prevent_activation = false;
  return Napi::Boolean::New(info.Env(), true);
}

Napi::Value IsFocusStealPrevented(const Napi::CallbackInfo& info) {
  std::lock_guard<std::mutex> lock(g_focus_mutex);
  (void)g_prevent_activation;
  return Napi::Boolean::New(info.Env(), false);
}

Napi::Value CancelPendingInputHolds(const Napi::CallbackInfo& info) {
  // 官方 0x180046650（无门禁，不看实参）：
  //   ① 锁按住表置 cancel_all（粘滞，此后一切注入拒发）；② 置 WGC 取消标志 0x1800c6077（Win11 Session 1
  //   实测调用后 isScreenCaptureSupported / screenCaptureStatus 立即翻转为 false / "unknown"）；
  //   ③ 摘除低级钩子线程（此后本进程 monitor_ready 恒 false）；④ 唤醒两个条件变量；⑤ ReleaseAllHeld 并
  //   以其结果作为返回值（无滞留按键即 true）。
  {
    std::lock_guard<std::mutex> lock(g_input_hold_table_mutex);
    g_input_cancel_all.store(true, std::memory_order_release);
  }
  // W12 独立取消入口（g_wgc_cancelled），W15 落地后仍须保留。
  ax_win::CancelWgcCapture();
  ShutdownInputMonitorHooks();
  g_hold_wake_cv.notify_all();
  return Napi::Boolean::New(info.Env(), ReleaseAllHeld());
}

Napi::Value CancelInputHoldsForSession(const Napi::CallbackInfo& info) {
  // 官方 0x180046450（无门禁）：无参 / 非字符串 / 空串 → false；会话名登记进只增不删的取消集合，
  // 返回「是否为新登记」（重复取消同一会话 → false），并唤醒在途 hold。
  if (info.Length() < 1 || !IsStr(info[0])) return Napi::Boolean::New(info.Env(), false);
  const std::string session = info[0].As<Napi::String>().Utf8Value();
  if (session.empty()) return Napi::Boolean::New(info.Env(), false);
  bool inserted = false;
  {
    std::lock_guard<std::mutex> lock(g_hold_state_mutex);
    inserted = g_cancelled_sessions.insert(session).second;
  }
  g_hold_wake_cv.notify_all();
  return Napi::Boolean::New(info.Env(), inserted);
}

Napi::Value HasActiveInputHolds(const Napi::CallbackInfo& info) {
  // 官方 0x180013b30（无门禁）：活跃 hold 计数 > 0。
  std::lock_guard<std::mutex> lock(g_hold_state_mutex);
  return Napi::Boolean::New(info.Env(), g_active_hold_count > 0);
}

// ============================================================================
// PostMessage 5 路后台投递导出（W14b）
//
// 官方形态（x64 反汇编实证）：5 个导出入口在入队前完成全部同步校验，拒绝时**同步返回**普通值——
// 启动态未就绪 → false（布尔）；实参形态不符 → TypeError；Click 的数值越界 → false；其余句柄/数值/
// 文本/数量/坐标非法 → {ok:false, error}。仅当校验全部通过才构造具名 AsyncWorker 并返回 Promise，
// Worker 以 {ok, error?} 结算（绝不 reject），异常由 SafeAsyncWorker 隔离后经 OnError 结算为
// {ok:false, error:"worker_failed"}。
// ============================================================================

namespace {

// 5 个 Worker 的公共骨架：持 Promise::Deferred，OnOK 以执行结论结算，OnError 结算 worker_failed
// （官方 Click 0x1800168a0 / Char、Scroll 0x180017ee0 / Key 0x180019370 / Drag 0x18001b410）。
class PostMessageWorkerBase : public SafeAsyncWorker {
 public:
  PostMessageWorkerBase(Napi::Env env, const char* resource_name)
      : SafeAsyncWorker(env, resource_name), deferred_(Napi::Promise::Deferred::New(env)) {}

  Napi::Promise Promise() const { return deferred_.Promise(); }

  void OnOK() override { deferred_.Resolve(BuildPostOutcomeObject(Env(), outcome_)); }

  void OnError(const Napi::Error&) override { deferred_.Resolve(PmError(Env(), kPmWorkerFailed)); }

 protected:
  PostOutcome outcome_;

 private:
  Napi::Promise::Deferred deferred_;
};

// —— Click ——
struct PmClickArgs {
  HWND hwnd = nullptr;
  DWORD pid = 0;
  double x = 0.0;
  double y = 0.0;
  std::string button;
  int clicks = 0;
  bool menu_host = false;
};

// 官方 0x180015b62..0x180015f6b：后台点击把目标根窗顶到了前台、而投递前前台并非它时，最多两轮把
// 前台还原为投递前窗口——目标线程与自身不同且可 AttachThreadInput 时附着后 SetForegroundWindow 再解附，
// 否则直接 SetForegroundWindow。
void PmRestoreForeground(HWND root, HWND foreground_before) {
  const HWND current_root = GetAncestor(root, GA_ROOT);
  const HWND target_root = current_root ? current_root : root;
  if (!foreground_before || foreground_before == target_root) return;
  if (GetForegroundWindow() != target_root) return;
  const DWORD self_tid = GetCurrentThreadId();
  for (int attempt = 0; attempt < 2; attempt++) {
    // 第二轮前等 12ms（0x180015ba0..0x180015bec），给首轮 SetForegroundWindow 生效时间。
    if (attempt > 0) PmWait(12);
    const HWND current = GetForegroundWindow();
    DWORD current_tid = current ? GetWindowThreadProcessId(current, nullptr) : self_tid;
    if (current_tid != 0 && current_tid != self_tid &&
        AttachThreadInput(self_tid, current_tid, TRUE)) {
      SetForegroundWindow(foreground_before);
      AttachThreadInput(self_tid, current_tid, FALSE);
      continue;
    }
    SetForegroundWindow(foreground_before);
  }
}

// 官方 PostMessageClickWorker::Execute（0x180015280）。
PostOutcome RunPostMessageClick(const PmClickArgs& args) {
  PostOutcome out;
  ScopedPmWindowQueue queue(args.hwnd);
  if (!PmTargetAlive(args.hwnd, args.pid)) {
    out.error = kPmInvalidTarget;
    return out;
  }
  if (PmUipiRefused(PmWindowPid(args.hwnd))) {
    out.error = kPmRefused;
    return out;
  }
  POINT screen{};
  if (!PmRoundCoord(args.x, &screen.x) || !PmRoundCoord(args.y, &screen.y)) {
    out.error = kPmInvalidCoordinates;
    return out;
  }
  // 菜单宿主守卫（0x1800154df..0x180015518）：须可见，且屏幕落点 WindowFromPoint 的根窗口即目标。
  const auto menu_hit_mismatch = [&]() {
    if (!IsWindowVisible(args.hwnd)) return true;
    const HWND hit = WindowFromPoint(screen);
    return !hit || GetAncestor(hit, GA_ROOT) != args.hwnd;
  };
  if (args.menu_host && menu_hit_mismatch()) {
    out.error = kPmMenuHitMismatch;
    return out;
  }
  HWND target = nullptr;
  POINT client{};
  if (!ResolveClickTarget(args.hwnd, screen, &target, &client, &out.error)) return out;
  PmMouseButton mb{};
  if (!ParsePmMouseButton(args.button, &mb)) {
    out.error = kPmInvalidButton;
    return out;
  }
  // 双层防抢焦护盾：官方对普通窗口同时挂 WS_EX_NOACTIVATE 层（0x180073db0）与强制 EnableWindow 层
  // （0x180074240，force=true），菜单宿主窗口不挂。
  ScopedBackgroundFocusShield focus_shield(args.menu_host ? nullptr : args.hwnd, true);
  const HWND foreground_before = GetForegroundWindow();
  // 官方 0x1800157ad..0x1800157c9：clicks >= 2 且落点窗口类具备 CS_DBLCLKS 时，奇数击改发 WM_xBUTTONDBLCLK。
  const bool double_click =
      args.clicks >= 2 && (GetClassLongPtrW(target, GCL_STYLE) & CS_DBLCLKS) != 0;
  // 菜单宿主且确有原生菜单栏时以屏幕坐标投递（菜单栏属非客户区），否则用落点子窗客户区坐标。
  const POINT pos = (args.menu_host && PmHasNativeMenuBar(args.hwnd)) ? screen : client;
  const LPARAM lp = PmMakeLParam(pos.x, pos.y);
  if (!PmPost(target, WM_MOUSEMOVE, 0, lp)) {
    out.error = kPmFailed;
    return out;
  }
  int sent = 0;
  for (int i = 0; i < args.clicks; i++) {
    // 每击前重验（0x180015973..0x1800159f6）：目标失效或落点已不再命中 → 按已送达击数结算。
    if (args.menu_host &&
        (!PmTargetAlive(args.hwnd, args.pid) || !IsWindowVisible(args.hwnd) || menu_hit_mismatch())) {
      out.ok = sent > 0;
      out.error = sent > 0 ? kPmPossiblyFailedTargetChanged : kPmMenuHitMismatch;
      return out;
    }
    const UINT msg = (double_click && (i % 2 == 1)) ? mb.dbl_clk : mb.down;
    if (!PmPost(target, msg, mb.wparam, lp)) {
      out.ok = sent > 0;
      out.error = sent > 0 ? kPmPossiblyFailed : kPmFailed;
      return out;
    }
    PmWait(35);
    if (!PmPost(target, mb.up, 0, lp)) {
      out.ok = true;
      out.error = kPmPossiblyFailed;
      ReplayPostMessage(args.x, args.y, args.pid, args.hwnd);  // 官方 0x180015d66
      return out;
    }
    sent++;
  }
  PmWait(50);
  if (!PmTargetAlive(args.hwnd, args.pid)) {
    out.ok = true;
    out.error = kPmPossiblyFailedTargetChanged;
    ReplayPostMessage(args.x, args.y, args.pid, args.hwnd);  // 官方 0x18001611d
    return out;
  }
  PmRestoreForeground(args.hwnd, foreground_before);
  out.ok = true;
  ReplayPostMessage(args.x, args.y, args.pid, args.hwnd);  // 官方 0x180015f9c
  return out;
}

class PostMessageClickWorker final : public PostMessageWorkerBase {
 public:
  PostMessageClickWorker(Napi::Env env, PmClickArgs args)
      : PostMessageWorkerBase(env, "PostMessageClickWorker"), args_(std::move(args)) {}

 protected:
  void ExecuteImpl() override {
    ScopedDpiAwareness dpi_guard;
    outcome_ = RunPostMessageClick(args_);
  }

 private:
  PmClickArgs args_;
};

// —— Key ——
constexpr WORD kPmVkRangeFirst = 0x21;
constexpr WORD kPmVkRangeHigh = 0x90;
constexpr uint64_t kPmExtMaskModifier = 0x8000000000018ffull;  // 官方 0x1800185d2 / 0x18001a1d
constexpr uint64_t kPmExtMaskMain = 0x8000000000038ffull;      // 官方 0x180018653 / 0x1800188d0
constexpr uint32_t kPmExtMaskHighRange = 0x280001u;           // 官方 0x1800185f3 / 0x1800186b3

// 官方扩展键判定：低段 (vk - 0x21) <= 0x3b 查位图，高段 (vk - 0x90) <= 0x15 查位图（均按 16 位无符号比较）。
bool PmIsExtendedKey(WORD vk, uint64_t low_mask) {
  const uint32_t low_index = static_cast<uint16_t>(vk - kPmVkRangeFirst);
  if (low_index <= 0x3b && ((low_mask >> low_index) & 1u) != 0) return true;
  const uint32_t high_index = static_cast<uint16_t>(vk - kPmVkRangeHigh);
  return high_index <= 0x15 && ((kPmExtMaskHighRange >> high_index) & 1u) != 0;
}

// 官方 WM_KEYDOWN lParam：1 | (扫描码 << 16) | (扩展键 ? 1<<24 : 0)；WM_KEYUP 再或 0xC0000000。
// 不补发 WM_CHAR——记事本 Edit 自行把回车翻译为换行，补发会造成双换行（W9b 实证）。
LPARAM PmKeyDownLParam(WORD vk, bool modifier_phase) {
  const UINT scan = MapVirtualKeyW(vk, MAPVK_VK_TO_VSC);
  const bool extended = (modifier_phase && vk == VK_DELETE) ||
                        PmIsExtendedKey(vk, modifier_phase ? kPmExtMaskModifier : kPmExtMaskMain);
  return (static_cast<LPARAM>(static_cast<UINT>(scan) << 16)) |
         static_cast<LPARAM>(extended ? 0x01000001u : 0x00000001u);
}

LPARAM PmKeyUpLParam(WORD vk, bool modifier_phase) {
  return PmKeyDownLParam(vk, modifier_phase) | static_cast<LPARAM>(0xC0000000u);
}

struct PmKeyArgs {
  HWND hwnd = nullptr;
  DWORD pid = 0;
  std::string chord;
};

// 官方 PostMessageKeyWorker::Execute（0x1800181a0）。
PostOutcome RunPostMessageKey(const PmKeyArgs& args) {
  PostOutcome out;
  ScopedPmWindowQueue queue(args.hwnd);
  if (!PmTargetAlive(args.hwnd, args.pid)) {
    out.error = kPmInvalidTarget;
    return out;
  }
  if (PmUipiRefused(PmWindowPid(args.hwnd))) {
    out.error = kPmRefused;
    return out;
  }
  // 官方 0x180012230 + 0x18001836c..0x1800183cb：和弦按 '+' 拆 token 逐个转 VK，任一 token 非法即作废；
  // 且必须包含至少一个非修饰主键——纯修饰键和弦（如 "shift"、"ctrl+shift"）在官方 r15==r14 直接跳
  // 0x180018d5b 返回 invalid_chord（修复：此前把修饰键提升为主键导致 win97 与官方基线失配）。
  const std::optional<AxChord> parsed = ParseChord(args.chord);
  if (!parsed || parsed->keys.empty()) {
    out.error = kPmInvalidChord;
    return out;
  }
  // 官方 0x18001835b..0x18001845f：主键取最后一个非修饰键，修饰键按原序先按下后逆序释放。
  const WORD main_vk = parsed->keys.back();
  const std::vector<WORD>& mods = parsed->modifiers;
  // 含 Alt（VK_MENU / VK_LMENU / VK_RMENU）时改发 WM_SYSKEYDOWN / WM_SYSKEYUP（0x180018465..0x1800184ad）。
  bool has_alt = false;
  for (WORD vk : mods) {
    if (vk == VK_MENU || vk == VK_LMENU || vk == VK_RMENU) has_alt = true;
  }
  const UINT down_msg = has_alt ? WM_SYSKEYDOWN : WM_KEYDOWN;
  const UINT up_msg = has_alt ? WM_SYSKEYUP : WM_KEYUP;
  // 官方 0x1800184bb → 0x180073db0：仅挂 Layer 1（WS_EX_NOACTIVATE），不挂 Layer 2 EnableWindow。
  ScopedBackgroundFocusShield focus_shield(args.hwnd, false, false);
  const HWND target = FindFocusTarget(args.hwnd);
  if (!target) {
    out.error = kPmFocusMissing;
    return out;
  }
  bool sent = false;
  for (WORD vk : mods) {
    if (!PmPost(target, down_msg, vk, PmKeyDownLParam(vk, true))) {
      out.ok = sent;
      out.error = sent ? kPmPossiblyFailed : kPmFailed;
      return out;
    }
    sent = true;
  }
  if (!PmPost(target, down_msg, main_vk, PmKeyDownLParam(main_vk, false))) {
    out.ok = sent;
    out.error = sent ? kPmPossiblyFailed : kPmFailed;
    return out;
  }
  PmWait(4);
  if (!PmPost(target, up_msg, main_vk, PmKeyUpLParam(main_vk, false))) {
    out.ok = true;
    out.error = kPmPossiblyFailed;
    return out;
  }
  for (auto it = mods.rbegin(); it != mods.rend(); ++it) {
    if (!PmPost(target, up_msg, *it, PmKeyUpLParam(*it, true))) {
      out.ok = true;
      out.error = kPmPossiblyFailed;
      return out;
    }
  }
  PmWait(40);
  return PmFinish(out, args.hwnd, args.pid);
}

class PostMessageKeyWorker final : public PostMessageWorkerBase {
 public:
  PostMessageKeyWorker(Napi::Env env, PmKeyArgs args)
      : PostMessageWorkerBase(env, "PostMessageKeyWorker"), args_(std::move(args)) {}

 protected:
  void ExecuteImpl() override {
    ScopedDpiAwareness dpi_guard;
    outcome_ = RunPostMessageKey(args_);
  }

 private:
  PmKeyArgs args_;
};

// —— Char ——
struct PmCharArgs {
  HWND hwnd = nullptr;
  DWORD pid = 0;
  std::string text;
  HWND element_host = nullptr;
};

// 官方 PostMessageCharWorker::Execute（0x180016e20）。
PostOutcome RunPostMessageChar(const PmCharArgs& args) {
  PostOutcome out;
  if (args.text.empty()) {
    out.error = kPmEmptyText;
    return out;
  }
  ScopedPmWindowQueue queue(args.hwnd);
  if (!PmTargetAlive(args.hwnd, args.pid)) {
    out.error = kPmInvalidTarget;
    return out;
  }
  if (PmUipiRefused(PmWindowPid(args.hwnd))) {
    out.error = kPmRefused;
    return out;
  }
  // 官方 0x180017021..0x18001714a：MultiByteToWideChar(CP_UTF8) 两段式转换，失败 → failed。
  if (args.text.size() > static_cast<size_t>(INT_MAX)) {
    out.error = kPmFailed;
    return out;
  }
  const int utf8_len = static_cast<int>(args.text.size());
  const int wide_len = MultiByteToWideChar(CP_UTF8, 0, args.text.data(), utf8_len, nullptr, 0);
  if (wide_len <= 0) {
    out.error = kPmFailed;
    return out;
  }
  std::wstring wide(static_cast<size_t>(wide_len), L'\0');
  MultiByteToWideChar(CP_UTF8, 0, args.text.data(), utf8_len, wide.data(), wide_len);
  // 官方 0x180017186 → 0x180073db0：仅挂 Layer 1（WS_EX_NOACTIVATE），不挂 Layer 2 EnableWindow。
  ScopedBackgroundFocusShield focus_shield(args.hwnd, false, false);
  // 目标取焦点子窗；无焦点窗时回落到 elementRef 元素宿主窗口（0x18001718c..0x1800171af）。
  HWND target = FindFocusTarget(args.hwnd);
  if (!target) target = args.element_host;
  if (!target) {
    out.error = kPmFocusMissing;
    return out;
  }
  // 官方 0x180017320..0x1800174a2：普通字符发 WM_CHAR(ch, 1)；'\r' / '\n' 改发回车键
  // WM_KEYDOWN(VK_RETURN, 1) → 4ms → WM_KEYUP(VK_RETURN, 0xC0000001)（不发 WM_CHAR(13)），
  // 紧随 '\r' 之后的 '\n' 跳过（CRLF 记一次回车）；遇内嵌 NUL 即停。
  bool sent = false;
  bool prev_cr = false;
  for (wchar_t ch : wide) {
    if (ch == L'\0') break;
    if (ch == L'\n' && prev_cr) {
      prev_cr = false;
      continue;
    }
    prev_cr = ch == L'\r';
    if (ch == L'\r' || ch == L'\n') {
      if (!PmPost(target, WM_KEYDOWN, VK_RETURN, 1)) {
        out.ok = sent;
        out.error = sent ? kPmPossiblyFailed : kPmFailed;
        return out;
      }
      PmWait(4);
      if (!PmPost(target, WM_KEYUP, VK_RETURN, static_cast<LPARAM>(0xC0000001u))) {
        out.ok = sent;
        out.error = sent ? kPmPossiblyFailed : kPmFailed;
        return out;
      }
      sent = true;
      PmWait(24);
    } else {
      if (!PmPost(target, WM_CHAR, static_cast<WPARAM>(ch), 1)) {
        out.ok = sent;
        out.error = sent ? kPmPossiblyFailed : kPmFailed;
        return out;
      }
      sent = true;
      PmWait(4);
    }
  }
  PmWait(40);
  return PmFinish(out, args.hwnd, args.pid);
}

class PostMessageCharWorker final : public PostMessageWorkerBase {
 public:
  PostMessageCharWorker(Napi::Env env, PmCharArgs args)
      : PostMessageWorkerBase(env, "PostMessageCharWorker"), args_(std::move(args)) {}

 protected:
  void ExecuteImpl() override {
    ScopedDpiAwareness dpi_guard;
    outcome_ = RunPostMessageChar(args_);
  }

 private:
  PmCharArgs args_;
};

// —— Scroll ——
struct PmScrollArgs {
  HWND hwnd = nullptr;
  DWORD pid = 0;
  std::string direction;
  int amount = 0;
};

// 官方 PostMessageScrollWorker::Execute（0x180019620）。
PostOutcome RunPostMessageScroll(const PmScrollArgs& args) {
  PostOutcome out;
  ScopedPmWindowQueue queue(args.hwnd);
  if (!PmTargetAlive(args.hwnd, args.pid)) {
    out.error = kPmInvalidTarget;
    return out;
  }
  if (PmUipiRefused(PmWindowPid(args.hwnd))) {
    out.error = kPmRefused;
    return out;
  }
  // 官方 0x1800197c6..0x180019866：方向区分大小写精确匹配；行级滚动直接投给传入窗口。
  UINT msg = 0;
  WPARAM wp = 0;
  if (args.direction == "up") {
    msg = WM_VSCROLL;
    wp = SB_LINEUP;
  } else if (args.direction == "down") {
    msg = WM_VSCROLL;
    wp = SB_LINEDOWN;
  } else if (args.direction == "left") {
    msg = WM_HSCROLL;
    wp = SB_LINELEFT;
  } else if (args.direction == "right") {
    msg = WM_HSCROLL;
    wp = SB_LINERIGHT;
  } else {
    out.error = kPmInvalidDirection;
    return out;
  }
  // 官方 0x180019876 → 0x180073db0：仅挂 Layer 1（WS_EX_NOACTIVATE），不挂 Layer 2 EnableWindow。
  ScopedBackgroundFocusShield focus_shield(args.hwnd, false, false);
  bool sent = false;
  for (int i = 0; i < args.amount; i++) {
    if (i > 0) PmWait(30);
    if (!PmPost(args.hwnd, msg, wp, 0)) {
      out.ok = sent;
      out.error = sent ? kPmPossiblyFailed : kPmFailed;
      return out;
    }
    sent = true;
  }
  PmWait(50);
  return PmFinish(out, args.hwnd, args.pid);
}

class PostMessageScrollWorker final : public PostMessageWorkerBase {
 public:
  PostMessageScrollWorker(Napi::Env env, PmScrollArgs args)
      : PostMessageWorkerBase(env, "PostMessageScrollWorker"), args_(std::move(args)) {}

 protected:
  void ExecuteImpl() override {
    ScopedDpiAwareness dpi_guard;
    outcome_ = RunPostMessageScroll(args_);
  }

 private:
  PmScrollArgs args_;
};

// —— Drag ——
struct PmDragArgs {
  HWND hwnd = nullptr;
  DWORD pid = 0;
  double from_x = 0.0;
  double from_y = 0.0;
  double to_x = 0.0;
  double to_y = 0.0;
};

// 官方 PostMessageDragWorker::Execute（0x180019f40）。恒为左键拖拽。
PostOutcome RunPostMessageDrag(const PmDragArgs& args) {
  PostOutcome out;
  ScopedPmWindowQueue queue(args.hwnd);
  if (!PmTargetAlive(args.hwnd, args.pid)) {
    out.error = kPmInvalidTarget;
    return out;
  }
  if (PmUipiRefused(PmWindowPid(args.hwnd))) {
    out.error = kPmRefused;
    return out;
  }
  POINT from{};
  POINT to{};
  if (!PmRoundCoord(args.from_x, &from.x) || !PmRoundCoord(args.from_y, &from.y) ||
      !PmRoundCoord(args.to_x, &to.x) || !PmRoundCoord(args.to_y, &to.y)) {
    out.error = kPmInvalidCoordinates;
    return out;
  }
  HWND target = nullptr;
  POINT client_from{};
  if (!ResolveClickTarget(args.hwnd, from, &target, &client_from, &out.error)) return out;
  POINT client_to = to;
  // 官方 0x18001a38b..0x18001a3d2：终点换算到同一落点子窗，失败或越出 int16 → out_of_range。
  if (!ScreenToClient(target, &client_to) || !PmInInt16Range(client_to.x) ||
      !PmInInt16Range(client_to.y)) {
    out.error = kPmOutOfRange;
    return out;
  }
  PmMouseButton mb{};
  if (!ParsePmMouseButton("left", &mb)) {
    out.error = kPmInvalidButton;
    return out;
  }
  // 官方 0x18001a513 → 0x180073db0：仅挂 Layer 1（WS_EX_NOACTIVATE），不挂 Layer 2 EnableWindow。
  ScopedBackgroundFocusShield focus_shield(args.hwnd, false, false);
  const LPARAM lp_from = PmMakeLParam(client_from.x, client_from.y);
  const LPARAM lp_to = PmMakeLParam(client_to.x, client_to.y);
  if (!PmPost(target, WM_MOUSEMOVE, 0, lp_from)) {
    out.error = kPmFailed;
    return out;
  }
  if (!PmPost(target, mb.down, mb.wparam, lp_from)) {
    out.ok = true;
    out.error = kPmPossiblyFailed;
    return out;
  }
  PmWait(35);
  // 官方 0x18001a750..0x18001a8ec：12 步线性插值，每步坐标 = 起点 + round((终点 - 起点) * step / 12)
  // （按落点子窗客户区坐标计算），步间 25ms。
  constexpr int kDragSteps = 12;
  for (int step = 1; step <= kDragSteps; step++) {
    const double t = static_cast<double>(step) / static_cast<double>(kDragSteps);
    const LONG x = static_cast<LONG>(static_cast<double>(client_from.x) +
                                     std::round(static_cast<double>(client_to.x - client_from.x) * t));
    const LONG y = static_cast<LONG>(static_cast<double>(client_from.y) +
                                     std::round(static_cast<double>(client_to.y - client_from.y) * t));
    if (!PmPost(target, WM_MOUSEMOVE, mb.wparam, PmMakeLParam(x, y))) {
      out.ok = true;
      out.error = kPmPossiblyFailed;
      return out;
    }
    // 官方 0x18001a816：每个插值点送达后以屏幕坐标（未取整的插值，t = step / 12）回放到 Ghost 叠加层，再等 25ms。
    ReplayPostMessage(args.from_x + (args.to_x - args.from_x) * t,
                      args.from_y + (args.to_y - args.from_y) * t, args.pid, args.hwnd);
    PmWait(25);
  }
  if (!PmPost(target, mb.up, 0, lp_to)) {
    out.ok = true;
    out.error = kPmPossiblyFailed;
    return out;
  }
  PmWait(50);
  return PmFinish(out, args.hwnd, args.pid);
}

class PostMessageDragWorker final : public PostMessageWorkerBase {
 public:
  PostMessageDragWorker(Napi::Env env, PmDragArgs args)
      : PostMessageWorkerBase(env, "PostMessageDragWorker"), args_(std::move(args)) {}

 protected:
  void ExecuteImpl() override {
    ScopedDpiAwareness dpi_guard;
    outcome_ = RunPostMessageDrag(args_);
  }

 private:
  PmDragArgs args_;
};

}  // namespace

Napi::Value PostMessageClickAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  MarkMutation();  // 变更型导出：官方蹦床 0x180050b70 每次调用 +1（含被门禁返回的调用）
  // 官方 0x18003db49：启动态门禁（g_uia && g_startup_ok）先于实参校验，未就绪同步返回 false。
  if (!IsUiaReady()) return Napi::Boolean::New(env, false);
  if (info.Length() < 6 || !IsNum(info[0]) || !IsNum(info[1]) || !IsNum(info[2]) || !IsNum(info[3]) ||
      !IsStr(info[4]) || !IsNum(info[5])) {
    return TypeErrorThrow(env,
                          "postMessageClickAsync(windowId, pid, x, y, button, clicks) expects "
                          "numbers, a button string, and a click count");
  }
  const double window_id = info[0].As<Napi::Number>().DoubleValue();
  const double pid_value = info[1].As<Napi::Number>().DoubleValue();
  PmClickArgs args;
  args.x = info[2].As<Napi::Number>().DoubleValue();
  args.y = info[3].As<Napi::Number>().DoubleValue();
  args.button = info[4].As<Napi::String>().Utf8Value();
  const double clicks = info[5].As<Napi::Number>().DoubleValue();
  // 官方 0x18003deab..0x18003dfd8：windowId / pid 须为合法标识；x、y 仅须有限；clicks 须为 1..3 的整值，
  // 任一不满足同步返回 false（而非 invalid_target 对象）。
  if (!PmIdInRange(window_id, kPmMaxWindowId) || !PmIdInRange(pid_value, kPmMaxPid) ||
      !std::isfinite(args.x) || !std::isfinite(args.y) || !std::isfinite(clicks) ||
      std::trunc(clicks) != clicks || clicks < 1.0 || clicks > 3.0) {
    return Napi::Boolean::New(env, false);
  }
  args.hwnd = PmHwndOf(window_id);
  args.pid = PmPidOf(pid_value);
  args.clicks = static_cast<int>(clicks);
  if (!PmClickTargetEntryValid(args.hwnd, args.pid)) return PmError(env, kPmInvalidTarget);
  args.menu_host = PmIsMenuHostWindow(args.hwnd);
  auto* worker = new PostMessageClickWorker(env, std::move(args));
  Napi::Promise promise = worker->Promise();
  worker->Queue();
  return promise;
}

Napi::Value PostMessageKeyAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  MarkMutation();  // 变更型导出：官方蹦床 0x180050b70 每次调用 +1（含被门禁返回的调用）
  if (!IsUiaReady()) return Napi::Boolean::New(env, false);
  if (info.Length() < 3 || !IsNum(info[0]) || !IsNum(info[1]) || !IsStr(info[2])) {
    return TypeErrorThrow(env,
                          "postMessageKeyAsync(windowId, pid, chord) expects numbers and a string");
  }
  const double window_id = info[0].As<Napi::Number>().DoubleValue();
  const double pid_value = info[1].As<Napi::Number>().DoubleValue();
  // 官方 0x180037e8a..0x180037f22：标识非法同步返回 invalid_target 对象。
  if (!PmIdInRange(window_id, kPmMaxWindowId) || !PmIdInRange(pid_value, kPmMaxPid)) {
    return PmError(env, kPmInvalidTarget);
  }
  PmKeyArgs args;
  args.hwnd = PmHwndOf(window_id);
  args.pid = PmPidOf(pid_value);
  if (!PmTargetEntryValid(args.hwnd, args.pid)) return PmError(env, kPmInvalidTarget);
  args.chord = info[2].As<Napi::String>().Utf8Value();
  auto* worker = new PostMessageKeyWorker(env, std::move(args));
  Napi::Promise promise = worker->Promise();
  worker->Queue();
  return promise;
}

Napi::Value PostMessageCharAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  MarkMutation();  // 变更型导出：官方蹦床 0x180050b70 每次调用 +1（含被门禁返回的调用）
  if (!IsUiaReady()) return Napi::Boolean::New(env, false);
  if (info.Length() < 3 || !IsNum(info[0]) || !IsNum(info[1]) || !IsStr(info[2])) {
    return TypeErrorThrow(env,
                          "postMessageCharAsync(windowId, pid, text, elementRef?) expects "
                          "numbers and strings");
  }
  const double window_id = info[0].As<Napi::Number>().DoubleValue();
  const double pid_value = info[1].As<Napi::Number>().DoubleValue();
  PmCharArgs args;
  args.text = info[2].As<Napi::String>().Utf8Value();
  std::string element_ref;
  // 官方 0x180036d4b..0x180036ddd：第 4 参存在且为 string 才作为 elementRef，其余（含 undefined）忽略。
  if (info.Length() >= 4 && info[3].IsString()) {
    element_ref = info[3].As<Napi::String>().Utf8Value();
  }
  if (!PmIdInRange(window_id, kPmMaxWindowId) || !PmIdInRange(pid_value, kPmMaxPid)) {
    return PmError(env, kPmInvalidTarget);
  }
  // 官方 0x180036e84..0x1800370f9：空文本同步返回 empty_text 对象。
  if (args.text.empty()) return PmError(env, kPmEmptyText);
  args.hwnd = PmHwndOf(window_id);
  args.pid = PmPidOf(pid_value);
  // 官方 0x180037178..0x1800371d7：elementRef 解析出的元素取 NativeWindowHandle，须是有效窗口且为目标
  // 窗口后代才作为无焦点时的回落宿主；解析失败静默忽略。
  if (!element_ref.empty()) {
    const ComPtr<IUIAutomationElement> element(ResolveElementByRefString(element_ref));
    if (element) {
      UIA_HWND native = nullptr;
      if (SUCCEEDED(element->get_CurrentNativeWindowHandle(&native)) && native &&
          IsWindow(static_cast<HWND>(native)) && IsChild(args.hwnd, static_cast<HWND>(native))) {
        args.element_host = static_cast<HWND>(native);
      }
    }
  }
  if (!PmTargetEntryValid(args.hwnd, args.pid)) return PmError(env, kPmInvalidTarget);
  auto* worker = new PostMessageCharWorker(env, std::move(args));
  Napi::Promise promise = worker->Promise();
  worker->Queue();
  return promise;
}

Napi::Value PostMessageScrollAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  MarkMutation();  // 变更型导出：官方蹦床 0x180050b70 每次调用 +1（含被门禁返回的调用）
  if (!IsUiaReady()) return Napi::Boolean::New(env, false);
  if (info.Length() < 4 || !IsNum(info[0]) || !IsNum(info[1]) || !IsStr(info[2]) || !IsNum(info[3])) {
    return TypeErrorThrow(env,
                          "postMessageScrollAsync(windowId, pid, direction, amount) expects "
                          "numbers, a direction string, and an amount");
  }
  const double window_id = info[0].As<Napi::Number>().DoubleValue();
  const double pid_value = info[1].As<Napi::Number>().DoubleValue();
  PmScrollArgs args;
  args.direction = info[2].As<Napi::String>().Utf8Value();
  const double amount = info[3].As<Napi::Number>().DoubleValue();
  if (!PmIdInRange(window_id, kPmMaxWindowId) || !PmIdInRange(pid_value, kPmMaxPid)) {
    return PmError(env, kPmInvalidTarget);
  }
  // 官方 0x18003891e..0x180038bbe：amount 须为 1..100 的整值，否则同步返回 invalid_amount 对象。
  if (!std::isfinite(amount) || std::trunc(amount) != amount || amount < 1.0 || amount > 100.0) {
    return PmError(env, kPmInvalidAmount);
  }
  args.hwnd = PmHwndOf(window_id);
  args.pid = PmPidOf(pid_value);
  args.amount = static_cast<int>(amount);
  if (!PmTargetEntryValid(args.hwnd, args.pid)) return PmError(env, kPmInvalidTarget);
  auto* worker = new PostMessageScrollWorker(env, std::move(args));
  Napi::Promise promise = worker->Promise();
  worker->Queue();
  return promise;
}

Napi::Value PostMessageDragAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  MarkMutation();  // 变更型导出：官方蹦床 0x180050b70 每次调用 +1（含被门禁返回的调用）
  if (!IsUiaReady()) return Napi::Boolean::New(env, false);
  if (info.Length() < 6 || !IsNum(info[0]) || !IsNum(info[1]) || !IsNum(info[2]) || !IsNum(info[3]) ||
      !IsNum(info[4]) || !IsNum(info[5])) {
    return TypeErrorThrow(env,
                          "postMessageDragAsync(windowId, pid, fromX, fromY, toX, toY) expects "
                          "numbers");
  }
  const double window_id = info[0].As<Napi::Number>().DoubleValue();
  const double pid_value = info[1].As<Napi::Number>().DoubleValue();
  PmDragArgs args;
  args.from_x = info[2].As<Napi::Number>().DoubleValue();
  args.from_y = info[3].As<Napi::Number>().DoubleValue();
  args.to_x = info[4].As<Napi::Number>().DoubleValue();
  args.to_y = info[5].As<Napi::Number>().DoubleValue();
  if (!PmIdInRange(window_id, kPmMaxWindowId) || !PmIdInRange(pid_value, kPmMaxPid)) {
    return PmError(env, kPmInvalidTarget);
  }
  // 官方 0x1800394db..0x18003980c：四个坐标仅须有限，否则同步返回 invalid_coordinates 对象。
  if (!std::isfinite(args.from_x) || !std::isfinite(args.from_y) || !std::isfinite(args.to_x) ||
      !std::isfinite(args.to_y)) {
    return PmError(env, kPmInvalidCoordinates);
  }
  args.hwnd = PmHwndOf(window_id);
  args.pid = PmPidOf(pid_value);
  if (!PmTargetEntryValid(args.hwnd, args.pid)) return PmError(env, kPmInvalidTarget);
  auto* worker = new PostMessageDragWorker(env, std::move(args));
  Napi::Promise promise = worker->Promise();
  worker->Queue();
  return promise;
}

// ============================================================================
// windowsOperationScene 导出（官方 0x18002b7f0；非变更型导出，不计 mutation）
//
// 实参（官方 0x18002b83c..0x18002bd65）：< 2 参或前两参非 number → null；root / host 取 Int64。
// 目标窗口三选一：
//   · 不足 3 参：target 即 host（第 2 参），不做任何解析；
//   · 坐标形：≥ 5 参且第 4、5 参（x, y）为 number、有限且落在 int32 → ResolveClickTarget(root, x, y)，
//     失败 → null，命中的子窗即 target；
//   · 元素形：≥ 3 参且第 3 参为 BigInt（裸 IUIAutomationElement*），lossless 且非 0，且 g_uia 就绪：
//     AddRef 后沿 RawViewWalker 上溯 ≤ 64 层取首个非空 CurrentNativeWindowHandle；
//   · ≥ 3 参但第 3 参非 BigInt → null。官方在未取到原生子窗时回落元素缓存的菜单关联反查
//     （本仓无该缓存 → null，有意分歧，见 spec §11）。
// 主校验：IsWindow(root)、GetAncestor(root, GA_ROOT) == root、IsWindow(target)、
// target == root || IsChild(root, target)，任一不符 → null。
// 键序：root / host / producer_id / monitor_ready / mutation_sequence / external_input_sequence /
// input_monitor_counters{own, other_injected, unmarked, truncated_tag} / input{active, focus, capture,
// menu_owner} / root_input{…} / input_roots / windows[]。
// ============================================================================

namespace {

// 官方 0x18002c983..0x18002d33a：GetGUIThreadInfo(tid) 的四个句柄以 double 写入 target，非零句柄同时
// 登记 input_roots[to_string(hwnd)] = double(GetAncestor(hwnd, GA_ROOT))；查询失败时四键皆为 0。
void FillSceneInput(Napi::Env env, DWORD thread_id, Napi::Object target, Napi::Object input_roots) {
  GUITHREADINFO thread_info{};
  thread_info.cbSize = static_cast<DWORD>(sizeof(GUITHREADINFO));  // x64 / arm64 均为 0x48
  HWND handles[4] = {};
  if (GetGUIThreadInfo(thread_id, &thread_info)) {
    handles[0] = thread_info.hwndActive;
    handles[1] = thread_info.hwndFocus;
    handles[2] = thread_info.hwndCapture;
    handles[3] = thread_info.hwndMenuOwner;
  }
  static const char* const kKeys[4] = {"active", "focus", "capture", "menu_owner"};
  for (int i = 0; i < 4; i++) {
    target.Set(kKeys[i],
               Napi::Number::New(env, static_cast<double>(reinterpret_cast<uintptr_t>(handles[i]))));
    if (!handles[i]) continue;
    const HWND root = static_cast<HWND>(GetAncestor(handles[i], GA_ROOT));
    input_roots.Set(std::to_string(reinterpret_cast<uintptr_t>(handles[i])),
                    Napi::Number::New(env, static_cast<double>(reinterpret_cast<uintptr_t>(root))));
  }
}

// 官方 0x18002be5d..0x18002bf33：元素形目标的解析。AddRef 后沿 RawViewWalker 上溯 ≤ 64 层取首个非空
// CurrentNativeWindowHandle；逐层释放旧元素，结束时释放当前元素与 walker。
HWND SceneNativeWindowOfElement(uint64_t token) {
  ComPtr<IUIAutomation> uia = AcquireUia();
  if (!uia) return nullptr;
  IUIAutomationElement* element =
      reinterpret_cast<IUIAutomationElement*>(static_cast<uintptr_t>(token));
  if (!element) return nullptr;
  IUIAutomationTreeWalker* walker_raw = nullptr;
  if (FAILED(uia->get_RawViewWalker(&walker_raw)) || !walker_raw) return nullptr;
  ComPtr<IUIAutomationTreeWalker> walker(walker_raw);  // 接管 get_RawViewWalker 交出的引用
  element->AddRef();
  HWND found = nullptr;
  for (int level = 0; level < 64; level++) {
    UIA_HWND native_handle = nullptr;
    if (SUCCEEDED(element->get_CurrentNativeWindowHandle(&native_handle)) && native_handle) {
      // 真实 Windows SDK 的 UIA_HWND 是 void*（UIAutomationClient.h：typedef void *UIA_HWND），不是 HWND 的别名：
      // 隐式转换在 MSVC 下报 C2440（CI 首编即在此失败），须与本文件 PostMessage 导出的 element 分支 /
      // ax_win_uia.cc FindNativeHwnd 一致显式转换。
      found = static_cast<HWND>(native_handle);
      break;
    }
    IUIAutomationElement* parent_raw = nullptr;
    if (FAILED(walker->GetParentElement(element, &parent_raw)) || !parent_raw) break;
    element->Release();
    element = parent_raw;
  }
  if (element) element->Release();
  return found;
}

}  // namespace

Napi::Value WindowsOperationScene(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  const size_t length = info.Length();
  if (length < 2 || !IsNum(info[0]) || !IsNum(info[1])) return env.Null();
  const int64_t root_value = info[0].As<Napi::Number>().Int64Value();
  const int64_t host_value = info[1].As<Napi::Number>().Int64Value();
  const HWND root = reinterpret_cast<HWND>(static_cast<uintptr_t>(root_value));
  HWND target = reinterpret_cast<HWND>(static_cast<uintptr_t>(host_value));

  if (length >= 5 && IsNum(info[3]) && IsNum(info[4])) {
    const double x = info[3].As<Napi::Number>().DoubleValue();
    const double y = info[4].As<Napi::Number>().DoubleValue();
    if (!std::isfinite(x) || !std::isfinite(y) || x < -2147483648.0 || x > 2147483647.0 ||
        y < -2147483648.0 || y > 2147483647.0) {
      return env.Null();
    }
    POINT point{};
    point.x = static_cast<LONG>(x);
    point.y = static_cast<LONG>(y);
    POINT client{};
    std::string error;
    if (!ResolveClickTarget(root, point, &target, &client, &error)) return env.Null();
  } else if (length >= 3) {
    // 官方 0x18002bd2e..0x18002bd65：≥ 3 参时第 3 参必须是 BigInt 且 UIA 单例就绪，否则 null
    // （就绪判定在 SceneNativeWindowOfElement 内经 AcquireUia 完成）。
    if (!info[2].IsBigInt()) return env.Null();
    bool lossless = false;
    const uint64_t token = info[2].As<Napi::BigInt>().Uint64Value(&lossless);
    if (!lossless || token == 0) return env.Null();
    target = SceneNativeWindowOfElement(token);
    if (!target) return env.Null();  // 官方回落元素缓存菜单反查，本仓无该缓存
  }

  // 官方 0x18002bff4..0x18002c044 主校验。
  if (!IsWindow(root)) return env.Null();
  if (static_cast<HWND>(GetAncestor(root, GA_ROOT)) != root) return env.Null();
  if (!IsWindow(target)) return env.Null();
  if (target != root && !IsChild(root, target)) return env.Null();

  DWORD target_pid = 0;
  const DWORD target_tid = GetWindowThreadProcessId(target, &target_pid);

  Napi::Object scene = Napi::Object::New(env);
  scene.Set("root", SceneWindowEntry(env, root));
  scene.Set("host", SceneWindowEntry(env, target));
  scene.Set("producer_id", Napi::String::New(env, GetProducerId()));
  scene.Set("monitor_ready", Napi::Boolean::New(env, g_hooks_installed.load(std::memory_order_acquire)));
  scene.Set("mutation_sequence",
            Napi::Number::New(env, static_cast<double>(g_mutation_sequence.load(std::memory_order_acquire))));
  scene.Set("external_input_sequence",
            Napi::Number::New(env, static_cast<double>(g_external_input_sequence.load(std::memory_order_acquire))));

  Napi::Object counters = Napi::Object::New(env);
  counters.Set("own", Napi::Number::New(env, static_cast<double>(
      g_input_counter_own.load(std::memory_order_acquire))));
  counters.Set("other_injected", Napi::Number::New(env, static_cast<double>(
      g_input_counter_other_injected.load(std::memory_order_acquire))));
  counters.Set("unmarked", Napi::Number::New(env, static_cast<double>(
      g_input_counter_unmarked.load(std::memory_order_acquire))));
  counters.Set("truncated_tag", Napi::Number::New(env, static_cast<double>(
      g_input_counter_truncated_tag.load(std::memory_order_acquire))));
  scene.Set("input_monitor_counters", counters);

  Napi::Object input = Napi::Object::New(env);
  Napi::Object root_input = Napi::Object::New(env);
  Napi::Object input_roots = Napi::Object::New(env);
  FillSceneInput(env, target_tid, input, input_roots);
  scene.Set("input", input);
  FillSceneInput(env, GetWindowThreadProcessId(root, nullptr), root_input, input_roots);
  scene.Set("root_input", root_input);
  scene.Set("input_roots", input_roots);

  // 官方 0x18002d460..0x18002d4de：EnumWindows 收集全部顶层窗口后，保留「与目标同 pid 且同 tid」
  // 或「即 root」者，按枚举顺序写入 windows。
  struct SceneEnumContext {
    DWORD pid;
    DWORD tid;
    HWND root;
    std::vector<HWND> matches;
  } context{target_pid, target_tid, root, {}};
  EnumWindows(
      [](HWND hwnd, LPARAM param) -> BOOL {
        auto* ctx = reinterpret_cast<SceneEnumContext*>(param);
        DWORD pid = 0;
        const DWORD tid = GetWindowThreadProcessId(hwnd, &pid);
        if ((pid == ctx->pid && tid == ctx->tid) || hwnd == ctx->root) ctx->matches.push_back(hwnd);
        return TRUE;
      },
      reinterpret_cast<LPARAM>(&context));
  Napi::Array windows = Napi::Array::New(env);
  for (size_t i = 0; i < context.matches.size(); i++) {
    windows.Set(static_cast<uint32_t>(i), SceneWindowEntry(env, context.matches[i]));
  }
  scene.Set("windows", windows);
  return scene;
}

}  // namespace ax_win
