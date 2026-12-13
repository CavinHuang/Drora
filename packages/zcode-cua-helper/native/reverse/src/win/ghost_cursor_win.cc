// ghost_cursor_win.cc —— Ghost 光标覆盖窗与全部 16 个 Ghost N-API 导出（W16 官方 4.0.0 x64 精确对齐）
//
// 本 TU 是全工程唯一引入 <dwmapi.h> 并静态调用 DwmFlush() 的位置，
// 保证最终 PE 导入表中 dwmapi.dll 严格仅导入 DwmFlush（绝不静态导入 DwmGetWindowAttribute），
// 且使用 RegisterClassW（绝不使用 RegisterClassExW）。
//
// 官方 4.0.0 x64 反汇编锚点（ax_native.node, ImageBase 0x180000000）：
// - OverlayEnabled: 0x180059a10 | EnqueueCommand: 0x18005a110 | MonitorEnumProc: 0x18005a340
// - BlendPixel: 0x18005a530 | FillPolygonAA: 0x18005a750 | StrokePolylineAA: 0x18005ab50
// - EnsureSurface: 0x18005b210 | Present: 0x18005b3b0 | DrawGroupCursor: 0x18005b530
// - RenderGlyph: 0x18005bbb0 | GetGlyph: 0x18005bd50 | DrawGroupBadge: 0x18005bf00
// - DrawBadgeText: 0x18005c4a0 | RebuildBadge: 0x18005c9e0 | CheckGroupOcclusion: 0x18005cf40
// - RaiseOverlay: 0x18005d140 | RenderFrame: 0x18005d1b0 | BeginMove: 0x18005db90
// - ProcessCommands: 0x18005dde0 | WndProc: 0x18005e770 | ThreadProc: 0x18005eb30
// - EnsureGhostInit: 0x18005ee70 | CursorMotion::MoveTo/Tick: 0x1800660b0 / 0x180066580
// - StableSessionIndex: 0x180066b60 | SessionStrokeForFill: 0x180066cb0
// - BuildCursorArtPath: 0x1800673e0 | FindMonitorForPoint: 0x180067850

#include "ax_win_shared.h"
#include "ghost_palette_generated.h"

#include <dwmapi.h>

#include <algorithm>
#include <array>
#include <atomic>
#include <cctype>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <deque>
#include <memory>
#include <mutex>
#include <string>
#include <thread>
#include <unordered_map>
#include <vector>

namespace ax_win {

namespace {

constexpr wchar_t kGhostWindowClass[] = L"ZcodeGhostCursorOverlay";
constexpr wchar_t kGhostWindowTitle[] = L"Zcode Ghost Cursor";
constexpr UINT kWmGhostWake = WM_APP + 1;
constexpr UINT_PTR kGhostTimerId = 1;
constexpr DWORD kGhostExStyle = 0x080800A0u;  // WS_EX_NOACTIVATE | WS_EX_LAYERED | WS_EX_TOOLWINDOW | WS_EX_TRANSPARENT
constexpr DWORD kDefaultFillColorRef = 0xFFFF8C1Fu;  // COLORREF(R=31, G=140, B=255) = #1F8CFF
constexpr double kPi = 3.14159265358979323846;
constexpr double kBaseHeading = -0.75 * kPi;  // -3*pi/4
constexpr double kVisibleThreshold = 1.0 / 256.0;  // ~0.00390625
constexpr double kIdleFadeSec = 0.18;
constexpr double kRippleDurationSec = 0.4;
constexpr uint64_t kLeaseMs = 20000;

struct Vec2 {
  double x = 0.0;
  double y = 0.0;
};

struct MonitorInfo {
  double x = 0.0;
  double y = 0.0;
  double w = 0.0;
  double h = 0.0;
  double scale = 1.0;
  bool disabled = false;
  HMONITOR hmon = nullptr;
};

struct CubicBezier {
  Vec2 p0{};
  Vec2 p1{};
  Vec2 p2{};
  Vec2 p3{};

  Vec2 Eval(double t) const {
    const double u = 1.0 - t;
    const double u2 = u * u;
    const double t2 = t * t;
    const double b0 = u2 * u;
    const double b1 = 3.0 * u2 * t;
    const double b2 = 3.0 * u * t2;
    const double b3 = t2 * t;
    return {
        b0 * p0.x + b1 * p1.x + b2 * p2.x + b3 * p3.x,
        b0 * p0.y + b1 * p1.y + b2 * p2.y + b3 * p3.y,
    };
  }

  Vec2 Tangent(double t) const {
    const double u = 1.0 - t;
    const double a = 3.0 * u * u;
    const double b = 6.0 * u * t;
    const double c = 3.0 * t * t;
    return {
        a * (p1.x - p0.x) + b * (p2.x - p1.x) + c * (p3.x - p2.x),
        a * (p1.y - p0.y) + b * (p2.y - p1.y) + c * (p3.y - p2.y),
    };
  }
};

struct MotionParams {
  double handle0 = 0.3;
  double handle1 = 0.3;
  double curveAmount = 0.25;
  double curveBias = 0.125;
  double settleK = 0.72;
  double vmax = 900.0;
  double baseEarly = 300.0;
  double baseLate = 200.0;
  double maxDuration = 0.8;
};

struct CursorMotion {
  bool placed = false;
  double x = 0.0;
  double y = 0.0;
  double heading = kBaseHeading;
  CubicBezier bezier{};
  double arcLen = 0.0;
  bool moving = false;
  double progress = 0.0;
  double timeScale = 1.0;
  bool settling = false;
  Vec2 springDelta{};
  Vec2 vel{};
  Vec2 base{};
};

struct GlyphInfo {
  int w = 0;
  int h = 0;
  int originX = 0;
  int originY = 0;
  int cellIncX = 0;
  int pitch = 0;
  std::vector<uint8_t> bits;
};

struct GlyphKey {
  wchar_t ch = 0;
  int scaleKey = 2;
  bool operator==(const GlyphKey& o) const { return ch == o.ch && scaleKey == o.scaleKey; }
};

struct GlyphKeyHash {
  size_t operator()(const GlyphKey& k) const {
    return (static_cast<size_t>(k.ch) << 16) ^ static_cast<size_t>(k.scaleKey);
  }
};

struct GhostGroup {
  std::string key;
  bool multi = false;
  CursorMotion motion{};
  double idleAlpha = 0.0;
  double occlusionAlpha = 1.0;
  bool shown = false;
  int targetKind = 0;  // 0=none, 1=pending latch, 2=pid, 3=hwnd
  DWORD ownerPid = 0;
  HWND ownerHwnd = nullptr;
  bool occlEnabled = false;
  uint64_t leaseMs = 0;
  bool pendingRipple = false;
  int selfMisses = 0;
  double rippleX = 0.0;
  double rippleY = 0.0;
  double pulse = -2.5;
  int actionKind = 0;
  std::string badgeUtf8;
  double badgeW = 0.0;
  double badgeH = 0.0;
  double badgeScale = 1.0;
  std::wstring badgeWide;
  double inkX = 0.0;
};

enum class CommandType : int {
  kMove0 = 0,
  kMove1 = 1,
  kMoveTracked2 = 2,
  kMoveTracked3 = 3,
  kTurnEnd = 4,
  kRemoveSession = 5,
  kBeginAction = 6,
  kEndAction = 7,
  kUpdateBadge = 8,
  kSetEnabled = 9,
  kSetMultiCursorEnabled = 10,
  kSetCapture = 11,
};

struct GhostCommand {
  CommandType type = CommandType::kMove0;
  std::string session;
  std::string title;
  double x = 0.0;
  double y = 0.0;
  DWORD pid = 0;
  HWND hwnd = nullptr;
  bool hasTarget = false;
  int kind = 0;
  bool flag = false;
};

// 全局状态（与官方布局语义一致）
std::mutex g_stateMutex;
std::mutex g_queueMutex;
std::mutex g_threadMutex;

std::thread g_overlayThread;
std::atomic<bool> g_threadLaunched{false};
std::atomic<bool> g_forceEnabled{false};
std::atomic<bool> g_multiCursorEnabled{true};
std::atomic<int64_t> g_displayGeneration{1};
std::atomic<HWND> g_overlayHwnd{nullptr};
// 受控回收请求：ShutdownGhostOverlay 置位；UI 线程建窗后与消息循环前检查，保证即使 WM_CLOSE 投递早于
// 窗口创建（或投递失败）join() 也能确定返回（零 detach 口径下不得存在无法收敛的线程）。
std::atomic<bool> g_overlayQuitRequested{false};

std::string g_requestSession;
std::deque<GhostCommand> g_commandQueue;
std::vector<std::unique_ptr<GhostGroup>> g_groups;
std::vector<std::string> g_removedSessions;

// 仅在 UI 线程访问的 GDI / 渲染状态
HDC g_memDc = nullptr;
HBITMAP g_dibBmp = nullptr;
// SelectObject 把 DIB 选入 g_memDc 时被替换出来的原对象：位图仍被选入 DC 时 DeleteObject 会失败（返回 0），
// 因此释放前必须先把它选回去（见 ReleaseSurface 的修复说明）。
HGDIOBJ g_oldDibObject = nullptr;
uint8_t* g_dibBits = nullptr;
int g_bmpW = 0;
int g_bmpH = 0;
int g_virtX = 0;
int g_virtY = 0;
int g_virtW = 0;
int g_virtH = 0;
bool g_prevDirtyValid = false;
RECT g_prevDirty{0, 0, 0, 0};
UINT_PTR g_timerId = 0;
UINT g_timerInterval = 0;
uint64_t g_lastTickMs = 0;
std::unordered_map<GlyphKey, GlyphInfo, GlyphKeyHash> g_glyphCache;

uint64_t NowMs() { return static_cast<uint64_t>(GetTickCount64()); }

// 官方二进制以 cvttsd2si 把坐标截断为 32 位整数：源为 NaN/±Inf 或越界时得到「整数不定值」0x80000000。
// C++ 的 static_cast<int>(double) 对这类输入是未定义行为，这里显式复现同一结果，使非有限坐标
// （ghostMove(NaN, …) 之类）走确定的空矩形路径而不是 UB。
int32_t TruncToInt32(double v) noexcept {
  if (!(v > -2147483649.0 && v < 2147483648.0)) {
    return INT32_MIN;
  }
  return static_cast<int32_t>(v);
}

// 官方 0x180059a10：读环境变量 ZCODE_CUA_CURSOR_OVERLAY。官方把它拷成 std::string 后逐字节 tolower
// （0x180059ab5–0x180059ac6），再比长度与内容：1、true、no、auto、always 之一才开（0x180059aea–0x180059b6c）。
// 回官方（台账 116 第六块，win 规格 §17.7.1 第 11 条）：原先注释写「精确大小写匹配」，实现是大小写敏感的
// 精确比较，而且比的是 on 而不是 no——TRUE／True／NO 原先关、官方开，on 原先开、官方关。
bool OverlayEnabledFromEnv() {
  char* raw = nullptr;
  size_t len = 0;
  if (_dupenv_s(&raw, &len, "ZCODE_CUA_CURSOR_OVERLAY") != 0 || raw == nullptr) {
    return false;
  }
  std::string val(raw);
  std::free(raw);
  for (char& ch : val) {
    ch = static_cast<char>(std::tolower(static_cast<unsigned char>(ch)));
  }
  return val == "1" || val == "true" || val == "no" || val == "auto" || val == "always";
}

bool IsOverlayEnabled() {
  return g_forceEnabled.load(std::memory_order_relaxed) || OverlayEnabledFromEnv();
}

// 官方 0x180066b60：StableSessionIndex（尾数/单字母/FNV-1a 32-bit 取模 11）
int StableSessionIndex(const std::string& key) {
  constexpr int kN = static_cast<int>(ghost_palette::kPaletteSize);
  if (key.empty()) return 0;

  // 查找最后一个分隔符 '-', '_', '.'
  size_t sep = key.find_last_of("-_.");
  if (sep != std::string::npos && sep + 1 < key.size()) {
    const std::string tail = key.substr(sep + 1);
    bool allDigits = true;
    for (char c : tail) {
      if (c < '0' || c > '9') {
        allDigits = false;
        break;
      }
    }
    if (allDigits && !tail.empty()) {
      unsigned long long n = 0;
      for (char c : tail) {
        n = n * 10ull + static_cast<unsigned long long>(c - '0');
        if (n > 1000000000ull) break;
      }
      if (n >= 1) {
        return static_cast<int>((n - 1ull) % static_cast<unsigned long long>(kN));
      }
    }
    if (tail.size() == 1) {
      const char c = tail[0];
      if (c >= 'a' && c <= 'z') return (c - 'a') % kN;
      if (c >= 'A' && c <= 'Z') return (c - 'A') % kN;
    }
  }

  uint32_t h = ghost_palette::kFnv1aOffsetBasis;
  for (char raw : key) {
    h ^= static_cast<uint32_t>(static_cast<unsigned char>(raw));
    h *= ghost_palette::kFnv1aPrime;
  }
  return static_cast<int>(h % static_cast<uint32_t>(kN));
}

DWORD PaletteColorRefAt(int idx) {
  const int n = static_cast<int>(ghost_palette::kPaletteSize);
  const int m = ((idx % n) + n) % n;
  const auto& rgb = ghost_palette::kPaletteRgb[static_cast<size_t>(m)];
  return 0xFF000000u | (static_cast<DWORD>(rgb.b) << 16) | (static_cast<DWORD>(rgb.g) << 8) |
         static_cast<DWORD>(rgb.r);
}

DWORD FillColorForGroup(const GhostGroup& g) {
  if (!g.multi || g.key == "default") {
    return kDefaultFillColorRef;
  }
  return PaletteColorRefAt(StableSessionIndex(g.key));
}

// 官方 0x180066cb0：RGB -> HSL, L *= 0.55 -> RGB (COLORREF 0xFFBBGGRR)
DWORD SessionStrokeForFill(DWORD colorRef) {
  const double r = static_cast<double>(colorRef & 0xFFu) / 255.0;
  const double g = static_cast<double>((colorRef >> 8) & 0xFFu) / 255.0;
  const double b = static_cast<double>((colorRef >> 16) & 0xFFu) / 255.0;

  const double cmax = (std::max)(r, (std::max)(g, b));
  const double cmin = (std::min)(r, (std::min)(g, b));
  const double delta = cmax - cmin;

  double h = 0.0;
  double s = 0.0;
  double l = 0.5 * (cmax + cmin);
  if (delta > 1e-9) {
    s = (l < 0.5) ? (delta / (cmax + cmin)) : (delta / (2.0 - cmax - cmin));
    if (cmax == r) {
      h = (g - b) / delta + (g < b ? 6.0 : 0.0);
    } else if (cmax == g) {
      h = (b - r) / delta + 2.0;
    } else {
      h = (r - g) / delta + 4.0;
    }
    h /= 6.0;
  }

  l *= 0.55;

  auto hue2rgb = [](double p, double q, double t) -> double {
    if (t < 0.0) t += 1.0;
    if (t > 1.0) t -= 1.0;
    if (t < 1.0 / 6.0) return p + (q - p) * 6.0 * t;
    if (t < 0.5) return q;
    if (t < 2.0 / 3.0) return p + (q - p) * (2.0 / 3.0 - t) * 6.0;
    return p;
  };

  double nr = l, ng = l, nb = l;
  if (s > 1e-9) {
    const double q = (l < 0.5) ? (l * (1.0 + s)) : (l + s - l * s);
    const double p = 2.0 * l - q;
    nr = hue2rgb(p, q, h + 1.0 / 3.0);
    ng = hue2rgb(p, q, h);
    nb = hue2rgb(p, q, h - 1.0 / 3.0);
  }

  const auto toByte = [](double v) -> uint8_t {
    const double c = (std::max)(0.0, (std::min)(1.0, v));
    return static_cast<uint8_t>(std::lround(c * 255.0));
  };
  return 0xFF000000u | (static_cast<DWORD>(toByte(nb)) << 16) |
         (static_cast<DWORD>(toByte(ng)) << 8) | static_cast<DWORD>(toByte(nr));
}

// 官方 0x1800670e0：裁剪徽章标题首尾空白与控制字符
std::string SanitizeBadgeTitle(const std::string& raw) {
  std::string out;
  out.reserve(raw.size());
  for (char ch : raw) {
    const unsigned char c = static_cast<unsigned char>(ch);
    if (c < 0x20u || c == 0x7Fu) {
      out.push_back(' ');
    } else {
      out.push_back(ch);
    }
  }
  size_t s = 0;
  while (s < out.size() && out[s] == ' ') ++s;
  size_t e = out.size();
  while (e > s && out[e - 1] == ' ') --e;
  return out.substr(s, e - s);
}

// 官方 0x180059bf0：解析当前有效会话 key（调用前须持有 g_stateMutex）
std::string ResolveSessionLocked(const char* explicitSession) {
  if (!g_multiCursorEnabled.load(std::memory_order_relaxed)) {
    return "default";
  }
  if (explicitSession && explicitSession[0] != '\0') {
    return std::string(explicitSession);
  }
  if (!g_requestSession.empty()) {
    return g_requestSession;
  }
  return "default";
}

GhostGroup* FindGroupLocked(const std::string& key) {
  for (auto& g : g_groups) {
    if (g && g->key == key) return g.get();
  }
  return nullptr;
}

GhostGroup* GetOrCreateGroupLocked(const std::string& key) {
  if (key.empty()) return nullptr;
  for (const auto& removed : g_removedSessions) {
    if (removed == key) return nullptr;
  }
  if (auto* existing = FindGroupLocked(key)) return existing;
  auto g = std::make_unique<GhostGroup>();
  g->key = key;
  g->multi = (key != "default");
  GhostGroup* ptr = g.get();
  g_groups.push_back(std::move(g));
  return ptr;
}

// 官方 0x18005a340：枚举显示器与 DPI 缩放
BOOL CALLBACK MonitorEnumCallback(HMONITOR hMon, HDC, LPRECT, LPARAM lParam) {
  auto* list = reinterpret_cast<std::vector<MonitorInfo>*>(lParam);
  MONITORINFO mi{};
  mi.cbSize = sizeof(mi);
  if (!GetMonitorInfoW(hMon, &mi)) return TRUE;

  MonitorInfo info{};
  info.x = static_cast<double>(mi.rcMonitor.left);
  info.y = static_cast<double>(mi.rcMonitor.top);
  info.w = static_cast<double>(mi.rcMonitor.right - mi.rcMonitor.left);
  info.h = static_cast<double>(mi.rcMonitor.bottom - mi.rcMonitor.top);
  info.hmon = hMon;

  double scale = 1.0;
  HDC screenDc = GetDC(nullptr);
  if (screenDc) {
    const int dpiX = GetDeviceCaps(screenDc, LOGPIXELSX);
    ReleaseDC(nullptr, screenDc);
    if (dpiX > 0) {
      scale = static_cast<double>(dpiX) / 96.0;
    }
  }
  info.scale = (std::max)(1.0, scale);
  list->push_back(info);
  return TRUE;
}

std::vector<MonitorInfo> EnumMonitors() {
  std::vector<MonitorInfo> list;
  EnumDisplayMonitors(nullptr, nullptr, MonitorEnumCallback, reinterpret_cast<LPARAM>(&list));
  return list;
}

// 官方 0x180067850：按点查找包含或最近的显示器索引
int FindMonitorForPoint(const std::vector<MonitorInfo>& monitors, double x, double y) {
  for (size_t i = 0; i < monitors.size(); ++i) {
    const auto& m = monitors[i];
    if (m.disabled) continue;
    if (x >= m.x && x < m.x + m.w && y >= m.y && y < m.y + m.h) {
      return static_cast<int>(i);
    }
  }
  int best = -1;
  double bestDist2 = 1e300;
  for (size_t i = 0; i < monitors.size(); ++i) {
    const auto& m = monitors[i];
    if (m.disabled) continue;
    const double dx = (std::max)(0.0, (std::max)(m.x - x, x - (m.x + m.w)));
    const double dy = (std::max)(0.0, (std::max)(m.y - y, y - (m.y + m.h)));
    const double d2 = dx * dx + dy * dy;
    if (d2 < bestDist2) {
      bestDist2 = d2;
      best = static_cast<int>(i);
    }
  }
  return best;
}

double ScaleForPoint(const std::vector<MonitorInfo>& monitors, double x, double y) {
  const int idx = FindMonitorForPoint(monitors, x, y);
  if (idx >= 0 && static_cast<size_t>(idx) < monitors.size()) {
    return monitors[static_cast<size_t>(idx)].scale;
  }
  return 1.0;
}

// 官方 0x1800660b0：钟形速度曲线 + 32 段弧长 + 贝塞尔轨迹规划
double BellSpeed(double f, const MotionParams& p) {
  const double base = (f < 0.5) ? p.baseEarly : p.baseLate;
  const double bell = 16.0 * f * f * (1.0 - f) * (1.0 - f);
  return base + (p.vmax - base) * bell;
}

// 官方 0x18005dc13..0x18005dcc7 + 0x180067a10：首次落位的种子坐标。目标点所在显示器已知时把
// (x-144, y-144) 夹进该显示器 [x+1, x+w-1]×[y+1, y+h-1]；若夹完仍落在目标 8px 内则改用 (x+144, y+144)；
// 显示器未知（idx<0）时为 (max(2, x-144), max(2, y-144))。种子只决定首段贝塞尔的起点。
void SeedMotionPosition(CursorMotion& m, const std::vector<MonitorInfo>& monitors, double tx, double ty) {
  double sx = (std::max)(2.0, tx - 144.0);
  double sy = (std::max)(2.0, ty - 144.0);
  const int idx = FindMonitorForPoint(monitors, tx, ty);
  if (idx >= 0) {
    sx = tx - 144.0;
    sy = ty - 144.0;
    const MonitorInfo& mon = monitors[static_cast<size_t>(idx)];
    if (mon.w > 4.0 && mon.h > 4.0) {
      const double left = mon.x + 1.0;
      const double top = mon.y + 1.0;
      const double right = mon.x + mon.w - 1.0;
      const double bottom = mon.y + mon.h - 1.0;
      double cx = (left > sx) ? left : (std::min)(right, sx);
      double cy = (top > sy) ? top : (std::min)(bottom, sy);
      if (!(std::abs(cx - tx) >= 8.0) && !(std::abs(cy - ty) >= 8.0)) {
        const double rx = tx + 144.0;
        const double ry = ty + 144.0;
        cx = (left > rx) ? left : (std::min)(right, rx);
        cy = (top > ry) ? top : (std::min)(bottom, ry);
      }
      sx = cx;
      sy = cy;
    }
  }
  m.x = sx;
  m.y = sy;
  m.heading = kBaseHeading;
  m.placed = true;
  m.moving = false;
  m.progress = 0.0;
  m.timeScale = 1.0;
  m.settling = false;
}

void MotionMoveTo(CursorMotion& m, double tx, double ty, const MotionParams& p) {
  const Vec2 from{m.x, m.y};
  const Vec2 to{tx, ty};
  const double dx = to.x - from.x;
  const double dy = to.y - from.y;
  const double dist = std::hypot(dx, dy);

  if (dist < 0.5) {
    m.x = tx;
    m.y = ty;
    m.moving = false;
    m.settling = false;
    m.progress = 1.0;
    return;
  }

  const double nx = -dy / dist;
  const double ny = dx / dist;
  const double mag = (std::max)(1.0, dist) * p.curveAmount;
  const double tBias = 0.5 * (p.curveBias + 1.0);  // 0.5625

  m.bezier.p0 = from;
  m.bezier.p1 = {
      from.x + p.handle0 * dx + nx * (1.0 - 0.5 * tBias) * mag,
      from.y + p.handle0 * dy + ny * (1.0 - 0.5 * tBias) * mag,
  };
  m.bezier.p2 = {
      to.x - p.handle1 * dx + nx * 0.5 * (1.0 + tBias) * mag,
      to.y - p.handle1 * dy + ny * 0.5 * (1.0 + tBias) * mag,
  };
  m.bezier.p3 = to;

  // 32 段折线弧长估计
  double arc = 0.0;
  Vec2 prev = m.bezier.p0;
  for (int i = 1; i <= 32; ++i) {
    Vec2 cur = m.bezier.Eval(static_cast<double>(i) / 32.0);
    arc += std::hypot(cur.x - prev.x, cur.y - prev.y);
    prev = cur;
  }
  m.arcLen = (std::max)(1.0, arc);

  // 256 点自然耗时积分
  double natural = 0.0;
  for (int i = 0; i < 256; ++i) {
    const double f = (static_cast<double>(i) + 0.5) / 256.0;
    natural += (1.0 / BellSpeed(f, p)) / 256.0;
  }
  m.timeScale = (std::max)(1.0, (natural * m.arcLen) / p.maxDuration);
  m.progress = 0.0;
  m.moving = true;
  m.settling = false;
  m.base = to;
  m.springDelta = {0.0, 0.0};
  m.vel = {0.0, 0.0};
}

// 官方 0x180066580：推进贝塞尔滑行与 4 子步弹簧落定
void MotionTick(CursorMotion& m, double dt) {
  static const MotionParams kParams{};
  if (m.moving) {
    const double spd = BellSpeed(m.progress, kParams) * m.timeScale;
    const double dp = (spd * dt) / (std::max)(1.0, m.arcLen);
    m.progress += dp;
    if (m.progress >= 1.0) {
      m.progress = 1.0;
      m.moving = false;
      m.x = m.bezier.p3.x;
      m.y = m.bezier.p3.y;
      Vec2 tan = m.bezier.Tangent(1.0);
      const double tlen = std::hypot(tan.x, tan.y);
      if (tlen > 1e-6) {
        m.heading = std::atan2(tan.y, tan.x);
        const double v0 = spd * 0.5 * kParams.settleK;
        m.vel = {(tan.x / tlen) * v0, (tan.y / tlen) * v0};
      } else {
        m.vel = {0.0, 0.0};
      }
      m.base = m.bezier.p3;
      m.springDelta = {0.0, 0.0};
      m.settling = true;
    } else {
      Vec2 pos = m.bezier.Eval(m.progress);
      m.x = pos.x;
      m.y = pos.y;
      Vec2 tan = m.bezier.Tangent(m.progress);
      if (std::hypot(tan.x, tan.y) > 1e-6) {
        m.heading = std::atan2(tan.y, tan.x);
      }
    }
  } else if (m.settling) {
    const double h = dt * 0.25;
    for (int i = 0; i < 4; ++i) {
      const double ax = -288.0 * m.springDelta.x - 14.4 * m.vel.x;
      const double ay = -288.0 * m.springDelta.y - 14.4 * m.vel.y;
      m.vel.x += ax * h;
      m.vel.y += ay * h;
      m.springDelta.x += m.vel.x * h;
      m.springDelta.y += m.vel.y * h;
    }
    m.x = m.base.x + m.springDelta.x;
    m.y = m.base.y + m.springDelta.y;
    if (std::hypot(m.springDelta.x, m.springDelta.y) < 0.3 &&
        std::hypot(m.vel.x, m.vel.y) < 2.0) {
      m.settling = false;
      m.springDelta = {0.0, 0.0};
      m.vel = {0.0, 0.0};
      m.x = m.base.x;
      m.y = m.base.y;
    }
  }
}

// ============================================================================
// 像素渲染原语（仅在 UI 线程调用）
// ============================================================================

// 官方 0x18005a530：预乘 BGRA over 混合
inline void BlendPixel(int x, int y, uint8_t r, uint8_t g, uint8_t b, double alpha) {
  if (!g_dibBits || x < 0 || y < 0 || x >= g_bmpW || y >= g_bmpH || alpha <= 0.0) return;
  const double a = (std::min)(1.0, alpha);
  uint8_t* dst = g_dibBits + (static_cast<size_t>(y) * static_cast<size_t>(g_bmpW) + static_cast<size_t>(x)) * 4u;
  const double invA = 1.0 - a;
  const double outB = static_cast<double>(b) * a + static_cast<double>(dst[0]) * invA;
  const double outG = static_cast<double>(g) * a + static_cast<double>(dst[1]) * invA;
  const double outR = static_cast<double>(r) * a + static_cast<double>(dst[2]) * invA;
  const double outA = 255.0 * a + static_cast<double>(dst[3]) * invA;
  dst[0] = static_cast<uint8_t>((std::min)(255.0, (std::max)(0.0, outB)));
  dst[1] = static_cast<uint8_t>((std::min)(255.0, (std::max)(0.0, outG)));
  dst[2] = static_cast<uint8_t>((std::min)(255.0, (std::max)(0.0, outR)));
  dst[3] = static_cast<uint8_t>((std::min)(255.0, (std::max)(0.0, outA)));
}

// 官方 0x18005a750：扫描线多边形填充
void FillPolygonAA(const std::vector<Vec2>& pts, uint8_t r, uint8_t g, uint8_t b, double alpha) {
  if (pts.size() < 3 || !g_dibBits || alpha <= 0.0) return;
  double minY = pts[0].y, maxY = pts[0].y;
  for (const auto& p : pts) {
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const int y0 = (std::max)(0, static_cast<int>(std::floor(minY)));
  const int y1 = (std::min)(g_bmpH - 1, static_cast<int>(std::ceil(maxY)));
  std::vector<double> xs;
  xs.reserve(16);

  for (int y = y0; y <= y1; ++y) {
    const double sy = static_cast<double>(y) + 0.5;
    xs.clear();
    const size_t n = pts.size();
    for (size_t i = 0; i < n; ++i) {
      const Vec2& a = pts[i];
      const Vec2& c = pts[(i + 1) % n];
      if ((a.y <= sy && c.y > sy) || (c.y <= sy && a.y > sy)) {
        const double t = (sy - a.y) / (c.y - a.y);
        xs.push_back(a.x + t * (c.x - a.x));
      }
    }
    std::sort(xs.begin(), xs.end());
    for (size_t i = 0; i + 1 < xs.size(); i += 2) {
      const int x0 = (std::max)(0, static_cast<int>(std::floor(xs[i])));
      const int x1 = (std::min)(g_bmpW - 1, static_cast<int>(std::ceil(xs[i + 1])));
      for (int x = x0; x <= x1; ++x) {
        const double px = static_cast<double>(x) + 0.5;
        if (px >= xs[i] && px <= xs[i + 1]) {
          BlendPixel(x, y, r, g, b, alpha);
        }
      }
    }
  }
}

// 官方 0x18005ab50：抗锯齿折线描边（0.5px 步进圆盘印章 + 局部覆盖率缓冲）
void StrokePolylineAA(const std::vector<Vec2>& pts, bool closed, double width, uint8_t r, uint8_t g,
                      uint8_t b, double alpha) {
  if (pts.size() < 2 || !g_dibBits || alpha <= 0.0 || width <= 0.0) return;
  const double halfW = 0.5 * width;
  const double pad = halfW + 1.5;

  double minX = pts[0].x, maxX = pts[0].x, minY = pts[0].y, maxY = pts[0].y;
  for (const auto& p : pts) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const int bx0 = (std::max)(0, static_cast<int>(std::floor(minX - pad)));
  const int by0 = (std::max)(0, static_cast<int>(std::floor(minY - pad)));
  const int bx1 = (std::min)(g_bmpW - 1, static_cast<int>(std::ceil(maxX + pad)));
  const int by1 = (std::min)(g_bmpH - 1, static_cast<int>(std::ceil(maxY + pad)));
  if (bx1 < bx0 || by1 < by0) return;

  const int bw = bx1 - bx0 + 1;
  const int bh = by1 - by0 + 1;
  thread_local std::vector<float> covBuf;
  covBuf.assign(static_cast<size_t>(bw) * static_cast<size_t>(bh), 0.0f);

  const size_t segCount = closed ? pts.size() : (pts.size() - 1);
  for (size_t i = 0; i < segCount; ++i) {
    const Vec2& a = pts[i];
    const Vec2& c = pts[(i + 1) % pts.size()];
    const double segLen = std::hypot(c.x - a.x, c.y - a.y);
    const int steps = (std::max)(1, static_cast<int>(std::ceil(segLen * 2.0)));
    for (int s = 0; s <= steps; ++s) {
      const double t = static_cast<double>(s) / static_cast<double>(steps);
      const double sx = a.x + (c.x - a.x) * t;
      const double sy = a.y + (c.y - a.y) * t;
      const int px0 = (std::max)(bx0, static_cast<int>(std::floor(sx - pad)));
      const int py0 = (std::max)(by0, static_cast<int>(std::floor(sy - pad)));
      const int px1 = (std::min)(bx1, static_cast<int>(std::ceil(sx + pad)));
      const int py1 = (std::min)(by1, static_cast<int>(std::ceil(sy + pad)));
      for (int py = py0; py <= py1; ++py) {
        const double dy = (static_cast<double>(py) + 0.5) - sy;
        for (int px = px0; px <= px1; ++px) {
          const double dx = (static_cast<double>(px) + 0.5) - sx;
          const double dist = std::hypot(dx, dy);
          const double cov = (std::max)(0.0, (std::min)(1.0, halfW + 0.5 - dist));
          if (cov > 0.0) {
            float& cell = covBuf[static_cast<size_t>(py - by0) * static_cast<size_t>(bw) +
                                 static_cast<size_t>(px - bx0)];
            if (static_cast<float>(cov) > cell) cell = static_cast<float>(cov);
          }
        }
      }
    }
  }

  for (int py = by0; py <= by1; ++py) {
    for (int px = bx0; px <= bx1; ++px) {
      const float c = covBuf[static_cast<size_t>(py - by0) * static_cast<size_t>(bw) +
                             static_cast<size_t>(px - bx0)];
      if (c > 0.0f) {
        BlendPixel(px, py, r, g, b, alpha * static_cast<double>(c));
      }
    }
  }
}

// 官方 0x1800673e0：8 节点三次贝塞尔矢量光标轮廓（96 点，基准偏移 (55,30)，缩放 0.328125）
const std::vector<Vec2>& GetCursorArtPath() {
  static const std::vector<Vec2> kPath = []() {
    struct Node {
      double x, y, inDx, inDy, outDx, outDy;
    };
    static constexpr Node kNodes[8] = {
        {55.0, 30.0, 0.0, 0.0, -7.0, -2.0},
        {43.0, 41.0, -1.0, -8.0, 0.0, 0.0},
        {64.0, 98.0, 0.0, 0.0, 3.0, 8.0},
        {77.0, 99.0, -4.0, 7.0, 0.0, 0.0},
        {86.0, 79.0, 0.0, 0.0, 2.0, -4.0},
        {95.0, 70.0, -4.0, 2.0, 0.0, 0.0},
        {108.0, 63.0, 0.0, 0.0, 7.0, -4.0},
        {107.0, 50.0, 7.0, 3.0, 0.0, 0.0},
    };
    std::vector<Vec2> out;
    out.reserve(96);
    for (int i = 0; i < 8; ++i) {
      const Node& a = kNodes[i];
      const Node& b = kNodes[(i + 1) % 8];
      CubicBezier seg{
          {a.x, a.y},
          {a.x + a.outDx, a.y + a.outDy},
          {b.x + b.inDx, b.y + b.inDy},
          {b.x, b.y},
      };
      for (int j = 0; j < 12; ++j) {
        const double t = static_cast<double>(j) / 12.0;
        Vec2 p = seg.Eval(t);
        out.push_back({(p.x - 55.0) * 0.328125, (p.y - 30.0) * 0.328125});
      }
    }
    return out;
  }();
  return kPath;
}

// 官方 0x18005b530：绘制矢量光标（8 层光晕 + 填充 + 白描边 + 点击涟漪）
void DrawGroupCursor(const GhostGroup& g, double scale, double alpha) {
  const auto& art = GetCursorArtPath();
  const double cx = g.motion.x - static_cast<double>(g_virtX);
  const double cy = g.motion.y - static_cast<double>(g_virtY);
  const double angle = -(g.motion.heading + 0.75 * kPi);
  const double ca = std::cos(angle);
  const double sa = std::sin(angle);

  std::vector<Vec2> xformed;
  xformed.reserve(art.size());
  for (const auto& p : art) {
    const double sx = p.x * scale;
    const double sy = p.y * scale;
    xformed.push_back({cx + sx * ca - sy * sa, cy + sx * sa + sy * ca});
  }

  const DWORD fillRef = FillColorForGroup(g);
  const uint8_t fr = static_cast<uint8_t>(fillRef & 0xFFu);
  const uint8_t fg = static_cast<uint8_t>((fillRef >> 8) & 0xFFu);
  const uint8_t fb = static_cast<uint8_t>((fillRef >> 16) & 0xFFu);

  // 8 层光晕（官方 0x1800aba60）
  struct GlowLayer {
    double width;
    double alpha;
  };
  static constexpr GlowLayer kGlow[8] = {
      {44.0, 0.020}, {36.0, 0.024}, {29.0, 0.030}, {23.0, 0.038},
      {18.0, 0.048}, {14.0, 0.060}, {10.0, 0.075}, {7.0, 0.095},
  };
  for (const auto& gl : kGlow) {
    StrokePolylineAA(xformed, true, (gl.width * scale) / 3.0, fr, fg, fb, alpha * gl.alpha);
  }

  FillPolygonAA(xformed, fr, fg, fb, alpha);
  StrokePolylineAA(xformed, true, scale * 1.640625, 255, 255, 255, alpha);

  // 点击涟漪环（官方 0x18005b530 尾部：radius=(pulse*36+6)*scale, thickness=2*scale, alpha*(1-pulse)*0.8）
  if (g.pulse >= 0.0 && g.pulse < 1.0) {
    const double rx = g.rippleX - static_cast<double>(g_virtX);
    const double ry = g.rippleY - static_cast<double>(g_virtY);
    const double radius = (g.pulse * 36.0 + 6.0) * scale;
    const double ringA = alpha * (1.0 - g.pulse) * 0.8;
    const double thick = 2.0 * scale;
    constexpr int kSegs = 48;
    std::vector<Vec2> ring;
    ring.reserve(kSegs);
    for (int i = 0; i < kSegs; ++i) {
      const double a = (2.0 * kPi * static_cast<double>(i)) / static_cast<double>(kSegs);
      ring.push_back({rx + std::cos(a) * radius, ry + std::sin(a) * radius});
    }
    StrokePolylineAA(ring, true, thick, fr, fg, fb, ringA);
  }
}

// 官方 0x18005bbb0 / 0x18005bd50：65 级灰度字形渲染与缓存（GGO_GRAY8_BITMAP）
const GlyphInfo& GetOrRenderGlyph(HDC hdc, wchar_t ch, double scale) {
  const GlyphKey key{ch, static_cast<int>(scale * 2.0)};
  auto it = g_glyphCache.find(key);
  if (it != g_glyphCache.end()) return it->second;

  GlyphInfo info{};
  GLYPHMETRICS gm{};
  MAT2 mat{};
  mat.eM11.value = 1;
  mat.eM22.value = 1;

  DWORD bufSize = GetGlyphOutlineW(hdc, static_cast<UINT>(ch), GGO_GRAY8_BITMAP, &gm, 0, nullptr, &mat);
  if (bufSize == GDI_ERROR) {
    GetGlyphOutlineW(hdc, static_cast<UINT>(ch), GGO_METRICS, &gm, 0, nullptr, &mat);
    info.cellIncX = gm.gmCellIncX;
  } else {
    info.w = static_cast<int>(gm.gmBlackBoxX);
    info.h = static_cast<int>(gm.gmBlackBoxY);
    info.originX = gm.gmptGlyphOrigin.x;
    info.originY = gm.gmptGlyphOrigin.y;
    info.cellIncX = gm.gmCellIncX;
    info.pitch = (info.w + 3) & ~3;
    if (bufSize > 0) {
      info.bits.resize(bufSize, 0);
      if (GetGlyphOutlineW(hdc, static_cast<UINT>(ch), GGO_GRAY8_BITMAP, &gm, bufSize, info.bits.data(),
                           &mat) == GDI_ERROR) {
        info.bits.clear();
      }
    }
  }

  auto [insIt, _] = g_glyphCache.emplace(key, std::move(info));
  return insIt->second;
}

HFONT CreateBadgeFont(double scale) {
  const int height = -static_cast<int>(11.5 * scale + 0.5);
  return CreateFontW(height, 0, 0, 0, FW_NORMAL, FALSE, FALSE, FALSE, DEFAULT_CHARSET,
                     OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS, ANTIALIASED_QUALITY,
                     DEFAULT_PITCH | FF_DONTCARE, L"Microsoft YaHei UI");
}

// 官方 0x18005c9e0：测量徽章文本并按 [55, 188]*scale 截断加省略号 U+2026
void RebuildBadge(GhostGroup& g, double scale) {
  g.badgeScale = scale;
  g.badgeWide.clear();
  g.badgeW = 0.0;
  g.badgeH = 0.0;
  g.inkX = 0.0;
  if (g.badgeUtf8.empty()) return;

  const int wlen = MultiByteToWideChar(CP_UTF8, 0, g.badgeUtf8.c_str(), -1, nullptr, 0);
  if (wlen <= 1) return;
  std::wstring full(static_cast<size_t>(wlen - 1), L'\0');
  MultiByteToWideChar(CP_UTF8, 0, g.badgeUtf8.c_str(), -1, full.data(), wlen - 1);

  HDC screenDc = GetDC(nullptr);
  if (!screenDc) return;
  HFONT font = CreateBadgeFont(scale);
  HGDIOBJ oldFont = font ? SelectObject(screenDc, font) : nullptr;

  const double maxInkW = 168.0 * scale;
  const GlyphInfo& ell = GetOrRenderGlyph(screenDc, L'\u2026', scale);
  const double ellAdv = static_cast<double>((std::max)(ell.cellIncX, ell.w));

  double pen = 0.0;
  double minInk = 1e9;
  double maxInk = 0.0;
  std::wstring fitted;
  for (size_t i = 0; i < full.size(); ++i) {
    const GlyphInfo& gi = GetOrRenderGlyph(screenDc, full[i], scale);
    const double nextPen = pen + static_cast<double>(gi.cellIncX);
    if (i + 1 < full.size() && nextPen + ellAdv > maxInkW) {
      fitted.push_back(L'\u2026');
      const double inkRight = pen + static_cast<double>(ell.originX + ell.w);
      if (inkRight > maxInk) maxInk = inkRight;
      pen += ellAdv;
      break;
    }
    if (nextPen > maxInkW) {
      fitted.push_back(L'\u2026');
      pen += ellAdv;
      break;
    }
    fitted.push_back(full[i]);
    if (gi.w > 0) {
      const double l = pen + static_cast<double>(gi.originX);
      const double r = l + static_cast<double>(gi.w);
      if (l < minInk) minInk = l;
      if (r > maxInk) maxInk = r;
    }
    pen = nextPen;
  }

  if (oldFont) SelectObject(screenDc, oldFont);
  if (font) DeleteObject(font);
  ReleaseDC(nullptr, screenDc);

  const double inkW = (minInk < maxInk) ? (maxInk - minInk) : pen;
  g.badgeWide = std::move(fitted);
  g.inkX = (minInk < 1e8) ? minInk : 0.0;
  g.badgeW = (std::max)(55.0 * scale, (std::min)(188.0 * scale, 20.0 * scale + inkW));
  g.badgeH = 30.0 * scale;
}

// 官方 0x18005bf00 + 0x18005c4a0：绘制徽章胶囊与 65 级抗锯齿字形
void DrawGroupBadge(const GhostGroup& g, double scale, double alpha) {
  if (g.badgeWide.empty() || g.badgeW <= 0.0 || g.badgeH <= 0.0 || !g_dibBits) return;

  const double bx = g.motion.x - static_cast<double>(g_virtX);
  const double by = g.motion.y - static_cast<double>(g_virtY);
  const double halfW = 0.5 * g.badgeW;
  const double halfH = 0.5 * g.badgeH;
  const double margin = 2.0 * scale;

  double cx = (std::max)(halfW + margin, (std::min)(static_cast<double>(g_bmpW) - halfW - margin, bx));
  double cy = by + 45.0 * scale;
  if (cy + halfH > static_cast<double>(g_bmpH) - margin) {
    cy = by - 45.0 * scale;
  }
  cy = (std::max)(halfH + margin, (std::min)(static_cast<double>(g_bmpH) - halfH - margin, cy));

  const DWORD fillRef = FillColorForGroup(g);
  const DWORD strokeRef = SessionStrokeForFill(fillRef);
  const uint8_t fr = static_cast<uint8_t>(fillRef & 0xFFu);
  const uint8_t fg = static_cast<uint8_t>((fillRef >> 8) & 0xFFu);
  const uint8_t fb = static_cast<uint8_t>((fillRef >> 16) & 0xFFu);
  const uint8_t sr = static_cast<uint8_t>(strokeRef & 0xFFu);
  const uint8_t sg = static_cast<uint8_t>((strokeRef >> 8) & 0xFFu);
  const uint8_t sb = static_cast<uint8_t>((strokeRef >> 16) & 0xFFu);

  // 水平胶囊 SDF（半径 halfH，半段长 max(0, halfW - halfH)）
  const double segHalf = (std::max)(0.0, halfW - halfH);
  const double radius = halfH;
  const int x0 = (std::max)(0, static_cast<int>(std::floor(cx - halfW - 2.0)));
  const int x1 = (std::min)(g_bmpW - 1, static_cast<int>(std::ceil(cx + halfW + 2.0)));
  const int y0 = (std::max)(0, static_cast<int>(std::floor(cy - halfH - 2.0)));
  const int y1 = (std::min)(g_bmpH - 1, static_cast<int>(std::ceil(cy + halfH + 2.0)));

  for (int py = y0; py <= y1; ++py) {
    const double dy = (static_cast<double>(py) + 0.5) - cy;
    for (int px = x0; px <= x1; ++px) {
      const double dx = std::abs((static_cast<double>(px) + 0.5) - cx) - segHalf;
      const double qx = (std::max)(dx, 0.0);
      const double sdf = std::hypot(qx, dy) - radius;
      if (sdf < 0.5) {
        const double fillCov = (std::max)(0.0, (std::min)(1.0, 0.5 - sdf));
        if (fillCov > 0.0) {
          BlendPixel(px, py, fr, fg, fb, alpha * 0.92 * fillCov);
        }
        const double borderDist = std::abs(sdf + 0.5 * scale);
        const double borderCov = (std::max)(0.0, (std::min)(1.0, 0.5 * scale + 0.5 - borderDist));
        if (borderCov > 0.0) {
          BlendPixel(px, py, sr, sg, sb, alpha * 0.90 * borderCov);
        }
      }
    }
  }

  // 绘制 65 级抗锯齿字形（GetTextMetricsW + GetGlyphOutlineW）
  HDC textDc = g_memDc ? g_memDc : GetDC(nullptr);
  if (!textDc) return;
  const bool releaseDc = (textDc != g_memDc);
  HFONT font = CreateBadgeFont(scale);
  HGDIOBJ oldFont = font ? SelectObject(textDc, font) : nullptr;

  TEXTMETRICW tm{};
  GetTextMetricsW(textDc, &tm);
  const double lineH = static_cast<double>(tm.tmAscent + tm.tmDescent);
  const double top = cy - halfH;
  const double baseline = top + 0.5 * (g.badgeH - lineH) + static_cast<double>(tm.tmAscent) + scale;
  double penX = cx - halfW + 10.0 * scale - g.inkX;

  const int clipX0 = (std::max)(0, static_cast<int>(std::floor(cx - halfW + 1.0)));
  const int clipX1 = (std::min)(g_bmpW - 1, static_cast<int>(std::ceil(cx + halfW - 1.0)));
  const int clipY0 = (std::max)(0, static_cast<int>(std::floor(cy - halfH + 1.0)));
  const int clipY1 = (std::min)(g_bmpH - 1, static_cast<int>(std::ceil(cy + halfH - 1.0)));

  for (wchar_t ch : g.badgeWide) {
    const GlyphInfo& gi = GetOrRenderGlyph(textDc, ch, scale);
    if (!gi.bits.empty() && gi.w > 0 && gi.h > 0 && gi.pitch > 0) {
      const int gx0 = static_cast<int>(std::floor(penX)) + gi.originX;
      const int gy0 = static_cast<int>(std::floor(baseline)) - gi.originY;
      for (int row = 0; row < gi.h; ++row) {
        const int py = gy0 + row;
        if (py < clipY0 || py > clipY1) continue;
        for (int col = 0; col < gi.w; ++col) {
          const int px = gx0 + col;
          if (px < clipX0 || px > clipX1) continue;
          const size_t idx = static_cast<size_t>(row) * static_cast<size_t>(gi.pitch) + static_cast<size_t>(col);
          if (idx >= gi.bits.size()) continue;
          const uint8_t v = gi.bits[idx];
          if (v > 0) {
            BlendPixel(px, py, 255, 255, 255, alpha * (static_cast<double>(v) / 64.0));
          }
        }
      }
    }
    penX += static_cast<double>(gi.cellIncX);
  }

  if (oldFont) SelectObject(textDc, oldFont);
  if (font) DeleteObject(font);
  if (releaseDc) ReleaseDC(nullptr, textDc);
}

// ============================================================================
// DIBSection 与 UpdateLayeredWindowIndirect 合成（仅在 UI 线程调用）
// ============================================================================

void ReleaseSurface() {
  // 修复（复核轮 2 minor）：位图仍被选入内存 DC 时 Win32 DeleteObject 返回 0，释放前须先把原位图选回。
  if (g_memDc && g_oldDibObject) {
    SelectObject(g_memDc, g_oldDibObject);
    g_oldDibObject = nullptr;
  }
  if (g_dibBmp) {
    DeleteObject(g_dibBmp);
    g_dibBmp = nullptr;
  }
  if (g_memDc) {
    DeleteDC(g_memDc);
    g_memDc = nullptr;
  }
  g_dibBits = nullptr;
  g_bmpW = 0;
  g_bmpH = 0;
}

// 官方 0x18005b210：按需创建 32-bit Top-Down Premultiplied BGRA DIBSection
bool EnsureSurface() {
  if (g_virtW <= 0 || g_virtH <= 0) return false;
  if (g_memDc && g_dibBmp && g_dibBits && g_bmpW == g_virtW && g_bmpH == g_virtH) {
    return true;
  }
  ReleaseSurface();

  HDC screenDc = GetDC(nullptr);
  if (!screenDc) return false;
  HDC memDc = CreateCompatibleDC(screenDc);
  if (!memDc) {
    ReleaseDC(nullptr, screenDc);
    return false;
  }

  BITMAPINFO bmi{};
  bmi.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
  bmi.bmiHeader.biWidth = g_virtW;
  bmi.bmiHeader.biHeight = -g_virtH;  // Top-Down
  bmi.bmiHeader.biPlanes = 1;
  bmi.bmiHeader.biBitCount = 32;
  bmi.bmiHeader.biCompression = BI_RGB;

  void* bits = nullptr;
  HBITMAP bmp = CreateDIBSection(memDc, &bmi, DIB_RGB_COLORS, &bits, nullptr, 0);
  ReleaseDC(nullptr, screenDc);

  if (!bmp || !bits) {
    if (bmp) DeleteObject(bmp);
    DeleteDC(memDc);
    return false;
  }

  g_oldDibObject = SelectObject(memDc, bmp);
  g_memDc = memDc;
  g_dibBmp = bmp;
  g_dibBits = static_cast<uint8_t*>(bits);
  g_bmpW = g_virtW;
  g_bmpH = g_virtH;
  std::memset(g_dibBits, 0, static_cast<size_t>(g_bmpW) * static_cast<size_t>(g_bmpH) * 4u);
  return true;
}

// 官方 0x18005b3b0：脏矩形裁剪并调用 UpdateLayeredWindowIndirect；返回是否提交成功
bool PresentSurface(const RECT* dirtyRect) {
  HWND hwnd = g_overlayHwnd.load(std::memory_order_acquire);
  if (!hwnd || !g_memDc || !g_dibBits || g_bmpW <= 0 || g_bmpH <= 0) return false;

  RECT fullRect{0, 0, g_bmpW, g_bmpH};
  RECT clipped = fullRect;
  const RECT* prcDirty = nullptr;
  if (dirtyRect) {
    if (!IntersectRect(&clipped, dirtyRect, &fullRect)) {
      return false;
    }
    if (!EqualRect(&clipped, &fullRect)) {
      prcDirty = &clipped;
    }
  }

  HDC screenDc = GetDC(nullptr);
  if (!screenDc) return false;

  POINT ptDst{g_virtX, g_virtY};
  SIZE sizeWnd{g_bmpW, g_bmpH};
  POINT ptSrc{0, 0};
  BLENDFUNCTION blend{};
  blend.BlendOp = AC_SRC_OVER;
  blend.BlendFlags = 0;
  blend.SourceConstantAlpha = 255;
  blend.AlphaFormat = AC_SRC_ALPHA;

  UPDATELAYEREDWINDOWINFO ulwi{};
  ulwi.cbSize = sizeof(UPDATELAYEREDWINDOWINFO);
  ulwi.hdcDst = screenDc;
  ulwi.pptDst = &ptDst;
  ulwi.psize = &sizeWnd;
  ulwi.hdcSrc = g_memDc;
  ulwi.pptSrc = &ptSrc;
  ulwi.crKey = 0;
  ulwi.pblend = &blend;
  ulwi.dwFlags = ULW_ALPHA;
  ulwi.prcDirty = prcDirty;

  const BOOL ok = UpdateLayeredWindowIndirect(hwnd, &ulwi);
  ReleaseDC(nullptr, screenDc);
  return ok != FALSE;
}

// 官方 0x18005d140：置顶-取消置顶维持 Z 序而不抢焦
void RaiseOverlay() {
  HWND hwnd = g_overlayHwnd.load(std::memory_order_acquire);
  if (!hwnd) return;
  constexpr UINT kFlags = SWP_NOSIZE | SWP_NOMOVE | SWP_NOACTIVATE | SWP_NOOWNERZORDER;  // 0x213
  SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, kFlags);
  SetWindowPos(hwnd, HWND_NOTOPMOST, 0, 0, 0, 0, kFlags);
}

// ============================================================================
// 遮挡检测、命令处理与帧渲染（仅在 UI 线程调用）
// ============================================================================

// 官方 0x18005cf40：WindowFromPoint + GA_ROOT + PID/HWND 锁存
// 精确对齐官方四路结果：
//  1) 坐标不大于 -1e17（官方 comisd/jb：有序且 -1e17 >= 坐标）时回落到组当前坐标 g.motion.x/y；
//     NaN 不回落（jb 对 unordered 同样跳转），随后 cvttsd2si 得到 0x80000000，本实现以 TruncToInt32 复现；
//  2) WindowFromPoint 返回 NULL（空命中）：selfMisses++，达到 3 时置 occlusionAlpha = 0；
//  3) 命中的顶层窗是覆盖窗自身（自命中）：仅 selfMisses++，不改动 occlusionAlpha（0x18005cfc2）；
//  4) 命中外部窗：kind==1 锁存 pid/hwnd 并升为 kind=2、occlusionAlpha=1、selfMisses=0；
//     kind==2/3 命中（0x18005d058 → 0x18005d011 载入 1.0）则 occlusionAlpha=1、selfMisses=0；
//     未命中则置 shown=false、pendingRipple=false，并经 0x18005d060 `xorps xmm0,xmm0` 后跳到
//     0x18005d019 存入 +0xf0，即 occlusionAlpha=0.0、selfMisses=0。
void CheckGroupOcclusionLocked(GhostGroup& g, double x, double y) {
  if (!g.occlEnabled || g.targetKind == 0 || !g.motion.placed) return;

  constexpr double kFallbackThreshold = -1e17;  // 官方 0x1800afe48
  const double px = (kFallbackThreshold >= x) ? g.motion.x : x;
  const double py = (kFallbackThreshold >= y) ? g.motion.y : y;
  POINT pt{static_cast<LONG>(TruncToInt32(px)), static_cast<LONG>(TruncToInt32(py))};

  HWND hit = WindowFromPoint(pt);
  if (!hit) {
    ++g.selfMisses;
    if (g.selfMisses >= 3) {
      g.occlusionAlpha = 0.0;
    }
    return;
  }

  const HWND root = GetAncestor(hit, GA_ROOT);
  const HWND selfHwnd = g_overlayHwnd.load(std::memory_order_acquire);
  if (root == selfHwnd) {
    ++g.selfMisses;
    return;
  }

  DWORD pid = 0;
  GetWindowThreadProcessId(root, &pid);

  if (g.targetKind == 1) {
    g.ownerPid = pid;
    g.ownerHwnd = root;
    g.targetKind = 2;
    g.selfMisses = 0;
    g.occlusionAlpha = 1.0;
    return;
  }

  bool matched = false;
  if (g.targetKind == 2) {
    matched = (pid == g.ownerPid);
  } else if (g.targetKind == 3) {
    matched = (root == g.ownerHwnd);
  }

  if (matched) {
    g.occlusionAlpha = 1.0;
  } else {
    g.shown = false;
    g.pendingRipple = false;
    g.occlusionAlpha = 0.0;
  }
  g.selfMisses = 0;
}

void CheckAllOcclusions() {
  constexpr double kFallbackCoord = -1e18;  // 官方 0x1800afe50
  std::lock_guard<std::mutex> lock(g_stateMutex);
  for (auto& g : g_groups) {
    if (g && g->occlEnabled && g->targetKind != 0) {
      CheckGroupOcclusionLocked(*g, kFallbackCoord, kFallbackCoord);
    }
  }
}

// 官方 0x18005db90：发起移动与租约续期
// 注意：本函数不直接改写 occlusionAlpha；仅当 targetKind != 0 时由 CheckGroupOcclusionLocked 判定，
// 故 targetKind == 0（如 ghostMove / kMove0）对 ghostHide 已清零 occlusionAlpha 的既有组保持粘滞隐藏。
void BeginMoveLocked(GhostGroup& g, const std::vector<MonitorInfo>& monitors, double tx, double ty,
                     int targetKind, DWORD pid, HWND hwnd, bool withRipple) {
  static const MotionParams kParams{};
  if (!g.motion.placed) {
    SeedMotionPosition(g.motion, monitors, tx, ty);
  }
  MotionMoveTo(g.motion, tx, ty, kParams);
  g.occlEnabled = true;
  g.idleAlpha = 1.0;
  g.targetKind = targetKind;
  g.ownerPid = pid;
  g.ownerHwnd = hwnd;
  g.leaseMs = NowMs() + kLeaseMs;
  if (withRipple) {
    g.pendingRipple = true;
  }
  CheckGroupOcclusionLocked(g, tx, ty);
  g.selfMisses = 0;
  if (g.pendingRipple && g.occlusionAlpha > 0.0) {
    g.rippleX = tx;
    g.rippleY = ty;
    g.pendingRipple = false;
    g.pulse = 0.0;
  }
}

// 官方 0x18005dde0：消费 12 类命令队列
void ProcessCommands() {
  std::deque<GhostCommand> batch;
  {
    std::lock_guard<std::mutex> qlock(g_queueMutex);
    batch.swap(g_commandQueue);
  }
  if (batch.empty()) return;

  std::vector<MonitorInfo> monitors;
  bool monitorsLoaded = false;
  auto getMonitors = [&]() -> const std::vector<MonitorInfo>& {
    if (!monitorsLoaded) {
      monitors = EnumMonitors();
      monitorsLoaded = true;
    }
    return monitors;
  };

  for (const auto& cmd : batch) {
    switch (cmd.type) {
      case CommandType::kMove0:
      case CommandType::kMove1: {
        std::lock_guard<std::mutex> lock(g_stateMutex);
        if (auto* g = GetOrCreateGroupLocked(cmd.session)) {
          // 官方 0x18005dfda..0x18005e050：
          //  type 0 → kind=0（无遮挡目标，不触碰既有组的 occlusionAlpha）
          //  type 1 → pid==0 则 kind=1（待锁存）；pid!=0 且 hasTarget&&hwnd!=null 则 kind=3(hwnd)；
          //           否则 kind=2(pid, hwnd=null)。均不带涟漪。
          int targetKind = 0;
          DWORD pid = 0;
          HWND hwnd = nullptr;
          if (cmd.type == CommandType::kMove1) {
            pid = cmd.pid;
            if (pid == 0) {
              targetKind = 1;
            } else if (cmd.hasTarget && cmd.hwnd != nullptr) {
              targetKind = 3;
              hwnd = cmd.hwnd;
            } else {
              targetKind = 2;
            }
          }
          BeginMoveLocked(*g, getMonitors(), cmd.x, cmd.y, targetKind, pid, hwnd, false);
        }
        break;
      }
      case CommandType::kMoveTracked2:
      case CommandType::kMoveTracked3: {
        std::lock_guard<std::mutex> lock(g_stateMutex);
        if (auto* g = GetOrCreateGroupLocked(cmd.session)) {
          // 修复（复核轮 2 blocking）：对齐官方 ProcessCommands 0x18005e13c..0x18005e18c：
          //  type 2（ghostShow/ghostMove/ghostClickRipple）→ kind=0（不重锁 occlusionAlpha，使 ghostHide
          //    对既有组保持粘滞隐藏，也不触发 80ms 遮挡轮询）；
          //  type 3（原生点击动作回放 0x18005f8e0/0x18005fd70）→ kind = (pid != 0 ? 2 : 1)，传 pid、hwnd=null。
          // 两者均带涟漪（withRipple=true）。
          int targetKind = 0;
          DWORD pid = 0;
          if (cmd.type == CommandType::kMoveTracked3) {
            pid = cmd.pid;
            targetKind = (pid != 0) ? 2 : 1;
          }
          BeginMoveLocked(*g, getMonitors(), cmd.x, cmd.y, targetKind, pid, nullptr, true);
        }
        break;
      }
      case CommandType::kTurnEnd: {
        std::lock_guard<std::mutex> lock(g_stateMutex);
        auto* g = FindGroupLocked(cmd.session);
        if (!g) break;
        if (g->key == "default") {
          bool anyMultiVisible = false;
          for (const auto& other : g_groups) {
            if (other && other->multi && (other->occlusionAlpha * other->idleAlpha) > kVisibleThreshold) {
              anyMultiVisible = true;
              break;
            }
          }
          if (anyMultiVisible) break;
        }
        g->idleAlpha = 0.0;
        g->occlusionAlpha = 0.0;
        g->occlEnabled = false;
        g->shown = false;
        g->pendingRipple = false;
        g->pulse = -2.5;
        g->targetKind = 0;
        g->ownerHwnd = nullptr;
        break;
      }
      case CommandType::kRemoveSession: {
        if (cmd.session.empty() || cmd.session == "default") break;
        std::lock_guard<std::mutex> lock(g_stateMutex);
        if (std::find(g_removedSessions.begin(), g_removedSessions.end(), cmd.session) ==
            g_removedSessions.end()) {
          g_removedSessions.push_back(cmd.session);
        }
        g_groups.erase(std::remove_if(g_groups.begin(), g_groups.end(),
                                      [&](const std::unique_ptr<GhostGroup>& p) {
                                        return p && p->key == cmd.session;
                                      }),
                       g_groups.end());
        break;
      }
      case CommandType::kBeginAction: {
        std::lock_guard<std::mutex> lock(g_stateMutex);
        if (auto* g = GetOrCreateGroupLocked(cmd.session)) {
          g->actionKind = (cmd.kind == 1) ? 1 : 2;
          g->occlEnabled = true;
          g->idleAlpha = 1.0;
          g->leaseMs = NowMs() + kLeaseMs;
          if (!cmd.title.empty() && cmd.title != g->badgeUtf8) {
            g->badgeUtf8 = cmd.title;
            const double sc = ScaleForPoint(getMonitors(), g->motion.x, g->motion.y);
            RebuildBadge(*g, sc);
          }
          if (cmd.kind == 2) {
            g->actionKind = 0;
          } else if (cmd.kind == 1 && g->shown) {
            g->rippleX = g->motion.x;
            g->rippleY = g->motion.y;
            g->pulse = 0.0;
          }
        }
        break;
      }
      case CommandType::kEndAction: {
        std::lock_guard<std::mutex> lock(g_stateMutex);
        if (auto* g = FindGroupLocked(cmd.session)) {
          g->actionKind = 0;
        }
        break;
      }
      case CommandType::kUpdateBadge: {
        std::lock_guard<std::mutex> lock(g_stateMutex);
        if (auto* g = GetOrCreateGroupLocked(cmd.session)) {
          if (!cmd.title.empty() && cmd.title != g->badgeUtf8) {
            g->badgeUtf8 = cmd.title;
            const double sc = ScaleForPoint(getMonitors(), g->motion.x, g->motion.y);
            RebuildBadge(*g, sc);
          }
        }
        break;
      }
      case CommandType::kSetEnabled: {
        g_forceEnabled.store(cmd.flag, std::memory_order_relaxed);
        break;
      }
      case CommandType::kSetMultiCursorEnabled: {
        g_multiCursorEnabled.store(cmd.flag, std::memory_order_relaxed);
        break;
      }
      case CommandType::kSetCapture: {
        HWND hwnd = g_overlayHwnd.load(std::memory_order_acquire);
        if (hwnd) {
          // 修复极性：官方 ProcessCommands case 11（0x18005e6b4..0x18005e6c0）
          // movzbl eax,[r14+0x70]; neg al; sbb edx,edx; and edx,0x11 -> flag=true 为 WDA_EXCLUDEFROMCAPTURE(0x11)，false 为 WDA_NONE(0)
          SetWindowDisplayAffinity(hwnd, cmd.flag ? WDA_EXCLUDEFROMCAPTURE : WDA_NONE);
          // 官方 0x18005dde0 case 11：连续两次 DwmFlush 确保 DWM 合成器提交亲和度变更
          DwmFlush();
          DwmFlush();
        }
        break;
      }
    }
  }
}

// 官方 0x18005d1b0：推进动画/淡出/涟漪、合成脏矩形、空闲释放 DIB/DC
void RenderFrame(double dt) {
  const uint64_t now = NowMs();
  const auto monitors = EnumMonitors();

  RECT curDirty{INT32_MAX, INT32_MAX, INT32_MIN, INT32_MIN};
  bool anyVisible = false;
  bool anyAnimating = false;

  std::lock_guard<std::mutex> lock(g_stateMutex);

  for (auto& gPtr : g_groups) {
    if (!gPtr) continue;
    GhostGroup& g = *gPtr;

    // 官方 0x18005d320..0x18005d372：仅当 occlEnabled && leaseMs <= now 时按 180ms 衰减 idleAlpha，
    // 归零时关闭 occlEnabled 与 pendingRipple；未超时阶段保持 BeginMove/BeginAction 置入的 idleAlpha。
    if (g.occlEnabled && g.leaseMs <= now) {
      g.idleAlpha = (std::max)(0.0, g.idleAlpha - dt / kIdleFadeSec);
      if (g.idleAlpha <= 0.0) {
        g.occlEnabled = false;
        g.pendingRipple = false;
      }
    }

    if (g.motion.moving || g.motion.settling) {
      MotionTick(g.motion, dt);
    }

    if (g.pulse >= 0.0) {
      g.pulse += dt / kRippleDurationSec;
      if (g.pulse >= 1.0) {
        g.pulse = -2.5;
      }
    }

    const double alpha = g.idleAlpha * g.occlusionAlpha;
    g.shown = (alpha > kVisibleThreshold);
    if (g.shown) anyVisible = true;
    if (g.motion.moving || g.motion.settling || g.pulse >= 0.0) {
      anyAnimating = true;
    }
  }

  // 官方 0x18005d45b..0x18005da86：无可见组且无在途动画时清屏一次并释放 DIB/DC。
  if (!anyVisible && !anyAnimating) {
    if (g_dibBits && g_bmpW > 0 && g_bmpH > 0) {
      std::memset(g_dibBits, 0, static_cast<size_t>(g_bmpW) * static_cast<size_t>(g_bmpH) * 4u);
      RECT full{0, 0, g_bmpW, g_bmpH};
      if (!PresentSurface(&full)) {
        return;
      }
      ReleaseSurface();
    }
    g_prevDirtyValid = false;
    return;
  }

  if (!EnsureSurface()) return;

  for (auto& gPtr : g_groups) {
    if (!gPtr) continue;
    GhostGroup& g = *gPtr;
    const double alpha = g.idleAlpha * g.occlusionAlpha;
    if (!(alpha > kVisibleThreshold) || !g.motion.placed) continue;

    const double sc = ScaleForPoint(monitors, g.motion.x, g.motion.y);
    // 官方 0x18005d564..0x18005d57e：scale 变化超过 0.25 时重建徽章
    if (!g.badgeUtf8.empty() && std::abs(g.badgeScale - sc) > 0.25) {
      RebuildBadge(g, sc);
    }

    const double lx = g.motion.x - static_cast<double>(g_virtX);
    const double ly = g.motion.y - static_cast<double>(g_virtY);
    // 官方 0x18005d5b2..0x18005d5dd：光标自身 pad = 32*sc + 8，以截断取整（TruncToInt32 复现 cvttsd2si）
    const int32_t cursorPad = TruncToInt32(32.0 * sc + 8.0);
    const int32_t ix = TruncToInt32(lx);
    const int32_t iy = TruncToInt32(ly);
    int32_t left = ix - cursorPad;
    int32_t top = iy - cursorPad;
    int32_t right = ix + cursorPad;
    int32_t bottom = iy + cursorPad;

    // 官方 0x18005d5e0..0x18005d64d：活跃涟漪 pad = 48*sc + 2（以 rippleX/Y 为中心）
    if (g.pulse >= 0.0) {
      const int32_t rPad = TruncToInt32(48.0 * sc + 2.0);
      const int32_t rx = TruncToInt32(g.rippleX - static_cast<double>(g_virtX));
      const int32_t ry = TruncToInt32(g.rippleY - static_cast<double>(g_virtY));
      left = (std::min)(left, rx - rPad);
      top = (std::min)(top, ry - rPad);
      right = (std::max)(right, rx + rPad);
      bottom = (std::max)(bottom, ry + rPad);
    }

    if (g.badgeW > 0.0) {
      const double margin = 2.0 * sc;
      const double halfW = 0.5 * g.badgeW;
      const double halfH = 0.5 * g.badgeH;
      double cy = ly + 45.0 * sc;
      if (cy + halfH > static_cast<double>(g_bmpH) - margin) {
        cy = ly - 45.0 * sc;
      }
      const double minCx = halfW + margin;
      const double maxCx = static_cast<double>(g_bmpW) - margin - halfW;
      const double cx = (minCx > lx) ? minCx : ((lx > maxCx) ? maxCx : lx);
      const double minCy = halfH + margin;
      const double maxCy = static_cast<double>(g_bmpH) - margin - halfH;
      cy = (minCy > cy) ? minCy : ((cy > maxCy) ? maxCy : cy);
      const int32_t bPad = TruncToInt32(8.0 * sc + 2.0);
      left = (std::min)(left, TruncToInt32(cx - halfW) - bPad);
      top = (std::min)(top, TruncToInt32(cy - halfH) - bPad);
      right = (std::max)(right, TruncToInt32(cx + halfW) + bPad);
      bottom = (std::max)(bottom, TruncToInt32(cy + halfH) + bPad);
    }

    if (left < curDirty.left) curDirty.left = left;
    if (top < curDirty.top) curDirty.top = top;
    if (right > curDirty.right) curDirty.right = right;
    if (bottom > curDirty.bottom) curDirty.bottom = bottom;
  }

  RECT fullRect{0, 0, g_bmpW, g_bmpH};
  IntersectRect(&curDirty, &curDirty, &fullRect);
  RECT presentDirty = curDirty;
  if (g_prevDirtyValid) {
    UnionRect(&presentDirty, &presentDirty, &g_prevDirty);
  }
  if (IsRectEmpty(&presentDirty)) return;

  RECT clearRect{};
  if (IntersectRect(&clearRect, &presentDirty, &fullRect) && !IsRectEmpty(&clearRect)) {
    const size_t rowBytes = static_cast<size_t>(clearRect.right - clearRect.left) * 4u;
    for (LONG y = clearRect.top; y < clearRect.bottom; ++y) {
      uint8_t* dst = g_dibBits + (static_cast<size_t>(y) * static_cast<size_t>(g_bmpW) +
                                  static_cast<size_t>(clearRect.left)) * 4u;
      std::memset(dst, 0, rowBytes);
    }
  }

  for (const auto& gPtr : g_groups) {
    if (!gPtr) continue;
    const double alpha = gPtr->idleAlpha * gPtr->occlusionAlpha;
    if (!(alpha > kVisibleThreshold) || !gPtr->motion.placed) continue;
    const double sc = ScaleForPoint(monitors, gPtr->motion.x, gPtr->motion.y);
    DrawGroupCursor(*gPtr, sc, alpha);
    DrawGroupBadge(*gPtr, sc, alpha);
  }

  if (PresentSurface(&presentDirty)) {
    g_prevDirty = curDirty;
    g_prevDirtyValid = !IsRectEmpty(&curDirty);
  }
}

// 官方 0x18005e7cc：三级定时器（8ms 动画 / 80ms 遮挡轮询 / 250ms 空闲）
void HandleTimer(HWND hwnd) {
  const uint64_t now = NowMs();
  double dt = 1.0 / 1024.0;
  if (g_lastTickMs != 0 && now >= g_lastTickMs) {
    dt = (std::max)(0.0, (std::min)(0.04, static_cast<double>(now - g_lastTickMs) / 1000.0));
  }
  g_lastTickMs = now;

  ProcessCommands();

  bool anyAnim = false;
  bool anyOccl = false;
  {
    std::lock_guard<std::mutex> lock(g_stateMutex);
    for (const auto& g : g_groups) {
      if (!g) continue;
      if (g->motion.moving || g->motion.settling || g->pulse >= 0.0) {
        anyAnim = true;
      }
      if (g->occlEnabled && g->targetKind != 0) {
        anyOccl = true;
      }
    }
  }

  const UINT desired = anyAnim ? 8u : (anyOccl ? 80u : 250u);
  if (desired != g_timerInterval) {
    if (g_timerId != 0) {
      KillTimer(hwnd, g_timerId);
    }
    g_timerId = SetTimer(hwnd, kGhostTimerId, desired, nullptr);
    g_timerInterval = desired;
  }

  if (desired == 80u) {
    RaiseOverlay();
    CheckAllOcclusions();
  }

  RenderFrame(dt);
}

// 官方 0x18005e770：覆盖窗消息处理
LRESULT CALLBACK GhostOverlayWndProc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam) {
  switch (msg) {
    case WM_CLOSE:
      DestroyWindow(hwnd);
      return 0;
    case WM_DESTROY:
      if (g_timerId != 0) {
        KillTimer(hwnd, g_timerId);
        g_timerId = 0;
      }
      g_timerInterval = 0;
      ReleaseSurface();
      g_glyphCache.clear();
      PostQuitMessage(0);
      return 0;
    case WM_DISPLAYCHANGE: {
      g_virtX = GetSystemMetrics(SM_XVIRTUALSCREEN);
      g_virtY = GetSystemMetrics(SM_YVIRTUALSCREEN);
      g_virtW = GetSystemMetrics(SM_CXVIRTUALSCREEN);
      g_virtH = GetSystemMetrics(SM_CYVIRTUALSCREEN);
      g_displayGeneration.fetch_add(1, std::memory_order_relaxed);
      if (g_dibBits && g_bmpW > 0 && g_bmpH > 0) {
        std::memset(g_dibBits, 0, static_cast<size_t>(g_bmpW) * static_cast<size_t>(g_bmpH) * 4u);
        PresentSurface(nullptr);
      }
      g_prevDirtyValid = false;
      ReleaseSurface();
      SetWindowPos(hwnd, HWND_NOTOPMOST, g_virtX, g_virtY, g_virtW, g_virtH,
                   SWP_NOACTIVATE | SWP_NOZORDER);  // 0x14 / 0x30
      return 0;
    }
    case WM_TIMER:
      if (wParam == kGhostTimerId) {
        HandleTimer(hwnd);
        return 0;
      }
      break;
    case kWmGhostWake:
      // 官方 0x18005e770：WM_APP+1 仅用于唤醒 GetMessageW，实际消费在 WM_TIMER 中完成
      return 0;
    default:
      break;
  }
  return DefWindowProcW(hwnd, msg, wParam, lParam);
}

// 官方 0x18005eb30：覆盖窗 UI 线程（顶层异常隔离，防止 /EHsc 下 std::terminate 宿主）
void OverlayThreadProc() {
  try {
    // 动态调用 PMv2 线程 DPI 感知，严禁静态链接 Shcore
    if (HMODULE user32 = GetModuleHandleW(L"user32.dll")) {
      using SetThreadDpiFn = DPI_AWARENESS_CONTEXT(WINAPI*)(DPI_AWARENESS_CONTEXT);
      auto fn = reinterpret_cast<SetThreadDpiFn>(
          GetProcAddress(user32, "SetThreadDpiAwarenessContext"));
      if (fn) {
        fn(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
      }
    }

    HINSTANCE hInst = GetModuleHandleW(nullptr);
    WNDCLASSW wc{};
    wc.lpfnWndProc = GhostOverlayWndProc;
    wc.hInstance = hInst;
    wc.lpszClassName = kGhostWindowClass;
    // 严格使用 RegisterClassW（PE --stage=w16 门禁禁止 RegisterClassExW）
    RegisterClassW(&wc);

    g_virtX = GetSystemMetrics(SM_XVIRTUALSCREEN);
    g_virtY = GetSystemMetrics(SM_YVIRTUALSCREEN);
    g_virtW = GetSystemMetrics(SM_CXVIRTUALSCREEN);
    g_virtH = GetSystemMetrics(SM_CYVIRTUALSCREEN);

    HWND hwnd = CreateWindowExW(kGhostExStyle, kGhostWindowClass, kGhostWindowTitle, WS_POPUP,
                                g_virtX, g_virtY, g_virtW, g_virtH, nullptr, nullptr, hInst, nullptr);
    if (!hwnd) {
      const DWORD err = GetLastError();
      std::fprintf(stderr, "[cua-ghost] CreateWindowExW failed err=%lu virt=%ld,%ld %ldx%ld\n",
                   static_cast<unsigned long>(err), static_cast<long>(g_virtX),
                   static_cast<long>(g_virtY), static_cast<long>(g_virtW),
                   static_cast<long>(g_virtH));
      g_threadLaunched.store(false, std::memory_order_release);
      return;
    }

    g_overlayHwnd.store(hwnd, std::memory_order_release);
    if (g_overlayQuitRequested.load(std::memory_order_acquire)) {
      DestroyWindow(hwnd);
    } else {
      g_lastTickMs = 0;
      g_timerId = SetTimer(hwnd, kGhostTimerId, 250u, nullptr);
      g_timerInterval = 250u;

      if (EnsureSurface()) {
        PresentSurface(nullptr);
      }
      ShowWindow(hwnd, SW_SHOWNOACTIVATE);
      RaiseOverlay();

      MSG msg{};
      while (GetMessageW(&msg, nullptr, 0, 0) > 0) {
        TranslateMessage(&msg);
        DispatchMessageW(&msg);
      }
    }
  } catch (...) {
    // 隔离标准库异常（如 bad_alloc / length_error），避免跨线程边界触发 std::terminate
  }

  ReleaseSurface();
  g_glyphCache.clear();
  g_overlayHwnd.store(nullptr, std::memory_order_release);
  g_threadLaunched.store(false, std::memory_order_release);
}

void RegisterNativeInputReplayOnce() noexcept;

// 官方 0x18005ee70：有界 100×10ms 启动等待（std::thread 构造异常隔离）
void EnsureGhostInit() {
  RegisterNativeInputReplayOnce();
  std::lock_guard<std::mutex> lock(g_threadMutex);
  if (g_threadLaunched.load(std::memory_order_acquire)) {
    return;
  }
  if (g_overlayThread.joinable()) {
    g_overlayThread.join();
  }
  g_overlayQuitRequested.store(false, std::memory_order_release);
  g_overlayHwnd.store(nullptr, std::memory_order_release);
  g_threadLaunched.store(true, std::memory_order_release);
  try {
    g_overlayThread = std::thread(OverlayThreadProc);
  } catch (...) {
    g_threadLaunched.store(false, std::memory_order_release);
    return;
  }

  for (int i = 0; i < 100; ++i) {
    if (g_overlayHwnd.load(std::memory_order_acquire) != nullptr ||
        !g_threadLaunched.load(std::memory_order_acquire)) {
      break;
    }
    Sleep(10);
  }
}

// 官方 0x18005a110：入队并 PostMessageW(WM_APP+1) 唤醒
void EnqueueCommand(GhostCommand cmd) {
  if (!g_threadLaunched.load(std::memory_order_acquire)) return;
  {
    std::lock_guard<std::mutex> qlock(g_queueMutex);
    g_commandQueue.push_back(std::move(cmd));
  }
  if (HWND hwnd = g_overlayHwnd.load(std::memory_order_acquire)) {
    PostMessageW(hwnd, kWmGhostWake, 0, 0);
  }
}

// ============================================================================
// W15 原生输入 → Ghost 叠加层回放回调（经 ax_win::SetNativeInputReplay 注册）
// 注意：回调在 input_hook_win.cc 的锁内调用，严禁回调任何 input_hook_win.cc 导出。
// ============================================================================

// 官方 0x18005f0f0：MoveAbs 尾部回放 → kMove0（无 target、无涟漪）
void ReplayTrackedMoveImpl(double x, double y) {
  if (!IsOverlayEnabled()) return;
  EnsureGhostInit();
  std::string session;
  {
    std::lock_guard<std::mutex> lock(g_stateMutex);
    session = ResolveSessionLocked(nullptr);
  }
  GhostCommand cmd{};
  cmd.type = CommandType::kMove0;
  cmd.session = std::move(session);
  cmd.x = x;
  cmd.y = y;
  EnqueueCommand(std::move(cmd));
}

// 官方 0x18005f640：命中测试与 elementPatternCall 两个工作类成功之后「会话、hwnd、pid 都没有」的那一支
// （0x18002ff75、0x180031719）→ kMoveTracked2（无目标、带涟漪）。与 0x18005f0f0 只差命令类型
// （0x18005f788 mov dword ptr [rbp - 0x30], 0x2）。回官方：台账 116 第六块。
void ReplayTrackedMoveRippleImpl(double x, double y) {
  if (!IsOverlayEnabled()) return;
  EnsureGhostInit();
  std::string session;
  {
    std::lock_guard<std::mutex> lock(g_stateMutex);
    session = ResolveSessionLocked(nullptr);
  }
  GhostCommand cmd{};
  cmd.type = CommandType::kMoveTracked2;
  cmd.session = std::move(session);
  cmd.x = x;
  cmd.y = y;
  EnqueueCommand(std::move(cmd));
}

// 官方 0x18005f8e0 / 0x18005fd70：PerformClick 尾部回放 → kMoveTracked3（带 pid 与涟漪）
void ReplayActionImpl(double x, double y, int32_t pid, uint32_t modifier_vk,
                      const char* session_utf8) {
  (void)modifier_vk;
  if (!IsOverlayEnabled()) return;
  EnsureGhostInit();
  std::string session;
  {
    std::lock_guard<std::mutex> lock(g_stateMutex);
    session = ResolveSessionLocked((session_utf8 && session_utf8[0] != '\0') ? session_utf8 : nullptr);
  }
  GhostCommand cmd{};
  cmd.type = CommandType::kMoveTracked3;
  cmd.session = std::move(session);
  cmd.x = x;
  cmd.y = y;
  cmd.pid = static_cast<DWORD>(pid);
  EnqueueCommand(std::move(cmd));
}

// 官方 0x18005f390 / 0x18005fba0 / 0x18005f0f0：PostMessage 点击/拖动回放 → kMove1（无涟漪）
void ReplayPostMessageImpl(double x, double y, int32_t pid, int64_t window,
                           const char* session_utf8) {
  if (!IsOverlayEnabled()) return;
  EnsureGhostInit();
  std::string session;
  {
    std::lock_guard<std::mutex> lock(g_stateMutex);
    session = ResolveSessionLocked((session_utf8 && session_utf8[0] != '\0') ? session_utf8 : nullptr);
  }
  GhostCommand cmd{};
  if (pid == 0 && window == 0 && !(session_utf8 && session_utf8[0] != '\0')) {
    cmd.type = CommandType::kMove0;
  } else {
    cmd.type = CommandType::kMove1;
    cmd.pid = static_cast<DWORD>(pid);
    cmd.hwnd = reinterpret_cast<HWND>(static_cast<intptr_t>(window));
    cmd.hasTarget = (window != 0);
  }
  cmd.session = std::move(session);
  cmd.x = x;
  cmd.y = y;
  EnqueueCommand(std::move(cmd));
}

const NativeInputReplay kNativeInputReplayTable{
    &ReplayTrackedMoveImpl,
    &ReplayActionImpl,
    &ReplayPostMessageImpl,
    &ReplayTrackedMoveRippleImpl,  // 0x18005f640（类型 2），回官方：台账 116 第六块
};

void RegisterNativeInputReplayOnce() noexcept {
  static std::atomic<bool> registered{false};
  if (!registered.exchange(true, std::memory_order_acq_rel)) {
    SetNativeInputReplay(&kNativeInputReplayTable);
  }
}

// 模块加载期即完成静态存储期函数表注册（运行期不注销），确保首次 moveTo/clickAtPoint
// 在调用 ghostInit() 之前即可触发原生输入回放。
struct GhostReplayAutoRegister {
  GhostReplayAutoRegister() noexcept { RegisterNativeInputReplayOnce(); }
} g_ghostReplayAutoRegister;

Napi::Object MakeRgbObject(Napi::Env env, DWORD colorRef) {
  Napi::Object obj = Napi::Object::New(env);
  obj.Set("r", Napi::Number::New(env, static_cast<double>(colorRef & 0xFFu)));
  obj.Set("g", Napi::Number::New(env, static_cast<double>((colorRef >> 8) & 0xFFu)));
  obj.Set("b", Napi::Number::New(env, static_cast<double>((colorRef >> 16) & 0xFFu)));
  return obj;
}

std::string FormatFillHex(DWORD colorRef) {
  char buf[16]{};
  std::snprintf(buf, sizeof(buf), "#%02X%02X%02X", static_cast<unsigned>(colorRef & 0xFFu),
                static_cast<unsigned>((colorRef >> 8) & 0xFFu),
                static_cast<unsigned>((colorRef >> 16) & 0xFFu));
  return std::string(buf);
}

}  // namespace

// 受控回收（由 ax_win_module.cc TeardownGlobalResources 调用；幂等、未初始化安全、严禁 detach）
// 依据：UI 线程仅运行 GetMessageW/DispatchMessageW，不调用 SendMessage 或 COM，WM_CLOSE -> DestroyWindow -> PostQuitMessage(0) 可确定退出。
void ShutdownGhostOverlay() {
  std::lock_guard<std::mutex> lock(g_threadMutex);
  g_overlayQuitRequested.store(true, std::memory_order_release);
  if (HWND hwnd = g_overlayHwnd.load(std::memory_order_acquire)) {
    PostMessageW(hwnd, WM_CLOSE, 0, 0);
  }
  if (g_overlayThread.joinable() && std::this_thread::get_id() != g_overlayThread.get_id()) {
    g_overlayThread.join();
  }
  g_overlayHwnd.store(nullptr, std::memory_order_release);
  g_threadLaunched.store(false, std::memory_order_release);
}

// 1. ghostInit() -> boolean (官方 0x180060df0)
Napi::Value GhostInit(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (IsOverlayEnabled()) {
    EnsureGhostInit();
  }
  return Napi::Boolean::New(env, g_overlayHwnd.load(std::memory_order_acquire) != nullptr);
}

// 2/4/5. ghostShow / ghostMove / ghostClickRipple（官方 0x180060ed0，三者共用同一函数体）
Napi::Value GhostShow(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 2 || !info[0].IsNumber() || !info[1].IsNumber()) {
    return Napi::Boolean::New(env, false);
  }
  const double x = info[0].As<Napi::Number>().DoubleValue();
  const double y = info[1].As<Napi::Number>().DoubleValue();
  std::string optSession;
  if (info.Length() >= 3 && info[2].IsString()) {
    optSession = info[2].As<Napi::String>().Utf8Value();
  }

  // 修复会话清空时序：官方 0x180060fcb..0x180061021 在启用门控之前即持 g_stateMutex
  // 无条件将 g_requestSession 赋值为可选第 3 参（缺省/非字符串则清空回 ""，使后续落位 default 组）
  {
    std::lock_guard<std::mutex> lock(g_stateMutex);
    g_requestSession = optSession;
  }

  if (IsOverlayEnabled()) {
    EnsureGhostInit();
    std::string session;
    {
      std::lock_guard<std::mutex> lock(g_stateMutex);
      session = ResolveSessionLocked(nullptr);
    }
    GhostCommand cmd{};
    cmd.type = CommandType::kMoveTracked2;
    cmd.session = std::move(session);
    cmd.x = x;
    cmd.y = y;
    EnqueueCommand(std::move(cmd));
  }
  return Napi::Boolean::New(env, true);
}

Napi::Value GhostMove(const Napi::CallbackInfo& info) { return GhostShow(info); }

Napi::Value GhostClickRipple(const Napi::CallbackInfo& info) { return GhostShow(info); }

// 3. ghostHide() -> boolean (官方 0x180061270)
Napi::Value GhostHide(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  std::lock_guard<std::mutex> lock(g_stateMutex);
  for (auto& g : g_groups) {
    if (!g) continue;
    g->idleAlpha = 0.0;
    g->occlusionAlpha = 0.0;
    g->occlEnabled = false;
    g->shown = false;
    g->pendingRipple = false;
    g->pulse = -2.5;
    g->targetKind = 0;
    g->ownerHwnd = nullptr;
  }
  return Napi::Boolean::New(env, true);
}

// 6. ghostBeginAction(kind, [session]) -> boolean (官方 0x180063310)
Napi::Value GhostBeginAction(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !info[0].IsNumber()) {
    return Napi::Boolean::New(env, false);
  }
  const int32_t kind = info[0].As<Napi::Number>().Int32Value();
  std::string sessionArg;
  if (info.Length() > 1 && info[1].IsString()) {
    sessionArg = info[1].As<Napi::String>().Utf8Value();
  }

  if (IsOverlayEnabled()) {
    EnsureGhostInit();
    std::string session;
    {
      std::lock_guard<std::mutex> lock(g_stateMutex);
      session = ResolveSessionLocked(sessionArg.empty() ? nullptr : sessionArg.c_str());
    }
    GhostCommand cmd{};
    cmd.type = CommandType::kBeginAction;
    cmd.session = std::move(session);
    cmd.kind = kind;
    EnqueueCommand(std::move(cmd));
  }
  return Napi::Boolean::New(env, true);
}

// 7. ghostBeginActionWithTitle(kind, session, title) -> boolean (官方 0x180062fa0 -> 0x180060520)
Napi::Value GhostBeginActionWithTitle(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 3 || !info[0].IsNumber() || !info[1].IsString() || !info[2].IsString()) {
    return Napi::Boolean::New(env, false);
  }
  const std::string session = info[1].As<Napi::String>().Utf8Value();
  const std::string title = info[2].As<Napi::String>().Utf8Value();

  if (!session.empty() && !title.empty() && session != "default" &&
      g_multiCursorEnabled.load(std::memory_order_relaxed) && IsOverlayEnabled()) {
    EnsureGhostInit();
    GhostCommand cmd{};
    cmd.type = CommandType::kUpdateBadge;
    cmd.session = session;
    cmd.title = SanitizeBadgeTitle(title);
    EnqueueCommand(std::move(cmd));
  }
  return Napi::Boolean::New(env, true);
}

// 8. ghostEndAction([session]) -> boolean (官方 0x1800635c0 -> 0x180060240)
Napi::Value GhostEndAction(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  std::string sessionArg;
  if (info.Length() > 0 && info[0].IsString()) {
    sessionArg = info[0].As<Napi::String>().Utf8Value();
  }

  std::string session;
  {
    std::lock_guard<std::mutex> lock(g_stateMutex);
    session = ResolveSessionLocked(sessionArg.empty() ? nullptr : sessionArg.c_str());
  }
  GhostCommand cmd{};
  cmd.type = CommandType::kEndAction;
  cmd.session = std::move(session);
  EnqueueCommand(std::move(cmd));
  return Napi::Boolean::New(env, true);
}

// 9. ghostSetEnabled(bool) -> boolean (官方 0x180062430，同步写标志不启动线程)
Napi::Value GhostSetEnabled(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !info[0].IsBoolean()) {
    return Napi::Boolean::New(env, false);
  }
  g_forceEnabled.store(info[0].As<Napi::Boolean>().Value(), std::memory_order_relaxed);
  return Napi::Boolean::New(env, true);
}

// 10. ghostSetMultiCursorEnabled(bool) -> boolean (官方 0x1800625c0)
Napi::Value GhostSetMultiCursorEnabled(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !info[0].IsBoolean()) {
    return Napi::Boolean::New(env, false);
  }
  GhostCommand cmd{};
  cmd.type = CommandType::kSetMultiCursorEnabled;
  cmd.flag = info[0].As<Napi::Boolean>().Value();
  EnqueueCommand(std::move(cmd));
  return Napi::Boolean::New(env, true);
}

// 11. ghostSetCapture(bool) -> boolean (官方 0x180062810)
Napi::Value GhostSetCapture(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !info[0].IsBoolean()) {
    return Napi::Boolean::New(env, false);
  }
  GhostCommand cmd{};
  cmd.type = CommandType::kSetCapture;
  cmd.flag = info[0].As<Napi::Boolean>().Value();
  EnqueueCommand(std::move(cmd));
  return Napi::Boolean::New(env, true);
}

// 12. ghostSetRequestSession(string | null) -> boolean (官方 0x180062a60)
Napi::Value GhostSetRequestSession(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || (!info[0].IsString() && !info[0].IsNull())) {
    return Napi::Boolean::New(env, false);
  }
  std::lock_guard<std::mutex> lock(g_stateMutex);
  if (info[0].IsNull()) {
    g_requestSession.clear();
  } else {
    g_requestSession = info[0].As<Napi::String>().Utf8Value();
  }
  return Napi::Boolean::New(env, true);
}

// 官方 0x18005f010：取当前的请求会话串。官方每次调用先上锁（0x1800c3e10，与 ghostSetRequestSession 同一把），
// 保证线程局部的串存在，再把全局串（0x1800c3eb8）赋给它（0x18005f09c）并返回它的 c_str()。这里在 Ghost 的
// 状态锁里拷一份返回。调用方是 hitTestInvokeAtPointAsync 与 elementPatternCallAsync 的入口，各在入队之前取
// 一次（回官方：台账 116 第六块，win 规格 §17.7.1 第 4 条）。
std::string GhostGetRequestSession() {
  std::lock_guard<std::mutex> lock(g_stateMutex);
  return g_requestSession;
}

// 13. ghostSessionTurnEnd(string) -> boolean (官方 0x180062ce0)
Napi::Value GhostSessionTurnEnd(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !info[0].IsString()) {
    return Napi::Boolean::New(env, false);
  }
  const std::string session = info[0].As<Napi::String>().Utf8Value();
  if (!session.empty() && g_multiCursorEnabled.load(std::memory_order_relaxed)) {
    GhostCommand cmd{};
    cmd.type = CommandType::kTurnEnd;
    cmd.session = session;
    EnqueueCommand(std::move(cmd));
  }
  return Napi::Boolean::New(env, true);
}

// 14. ghostRemoveSession(string) -> boolean (官方 0x180062e40)
Napi::Value GhostRemoveSession(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !info[0].IsString()) {
    return Napi::Boolean::New(env, false);
  }
  const std::string session = info[0].As<Napi::String>().Utf8Value();
  if (!session.empty() && session != "default" &&
      g_multiCursorEnabled.load(std::memory_order_relaxed)) {
    GhostCommand cmd{};
    cmd.type = CommandType::kRemoveSession;
    cmd.session = session;
    EnqueueCommand(std::move(cmd));
  }
  return Napi::Boolean::New(env, true);
}

// 15. ghostState() -> object (官方 0x1800613f0，8 顶层键 + groups 每组 9/11 键)
Napi::Value GhostState(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  Napi::Object out = Napi::Object::New(env);

  std::lock_guard<std::mutex> lock(g_stateMutex);
  bool anyShown = false;
  Napi::Object groupsObj = Napi::Object::New(env);
  for (const auto& gPtr : g_groups) {
    if (!gPtr) continue;
    const GhostGroup& g = *gPtr;
    if (g.shown) anyShown = true;

    Napi::Object go = Napi::Object::New(env);
    go.Set("multi", Napi::Boolean::New(env, g.multi));
    go.Set("shown", Napi::Boolean::New(env, g.shown));
    go.Set("idleAlpha", Napi::Number::New(env, g.idleAlpha));
    go.Set("occlusionAlpha", Napi::Number::New(env, g.occlusionAlpha));
    go.Set("feedbackAlpha", Napi::Number::New(env, g.occlusionAlpha * g.idleAlpha));
    go.Set("placed", Napi::Boolean::New(env, g.motion.placed));
    go.Set("animating", Napi::Boolean::New(env, g.motion.moving || g.motion.settling));
    go.Set("badgeText", Napi::String::New(env, g.badgeUtf8));
    if (g.motion.placed) {
      go.Set("x", Napi::Number::New(env, g.motion.x));
      go.Set("y", Napi::Number::New(env, g.motion.y));
    }
    go.Set("fillHex", Napi::String::New(env, FormatFillHex(FillColorForGroup(g))));
    groupsObj.Set(g.key, go);
  }

  out.Set("ready", Napi::Boolean::New(env, g_overlayHwnd.load(std::memory_order_acquire) != nullptr));
  out.Set("enabled", Napi::Boolean::New(env, IsOverlayEnabled()));
  out.Set("shown", Napi::Boolean::New(env, anyShown));
  out.Set("ripples", Napi::Number::New(env, 0.0));
  out.Set("multiCursorEnabled",
          Napi::Boolean::New(env, g_multiCursorEnabled.load(std::memory_order_relaxed)));
  out.Set("sessionCount", Napi::Number::New(env, static_cast<double>(g_groups.size())));
  out.Set("displayGeneration",
          Napi::Number::New(env, static_cast<double>(g_displayGeneration.load(std::memory_order_relaxed))));
  out.Set("groups", groupsObj);
  return out;
}

// 16. ghostPaletteSelftest() -> { palette: { "0".."10": {r,g,b} }, samples: { default, "agent-3" } }
// 官方 0x180063760 + 0x180063b90
Napi::Value GhostPaletteSelftest(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  Napi::Object out = Napi::Object::New(env);

  Napi::Object palette = Napi::Object::New(env);
  for (uint32_t i = 0; i < static_cast<uint32_t>(ghost_palette::kPaletteSize); ++i) {
    palette.Set(i, MakeRgbObject(env, PaletteColorRefAt(static_cast<int>(i))));
  }
  out.Set("palette", palette);

  Napi::Object samples = Napi::Object::New(env);
  samples.Set("default", MakeRgbObject(env, kDefaultFillColorRef));
  samples.Set("agent-3", MakeRgbObject(env, PaletteColorRefAt(StableSessionIndex("agent-3"))));
  out.Set("samples", samples);
  return out;
}

}  // namespace ax_win
