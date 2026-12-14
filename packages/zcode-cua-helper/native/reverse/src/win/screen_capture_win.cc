// screen_capture_win.cc —— W12 WinRT Graphics.Capture（WGC）异步截图、复合截图与 STA 图标提取
//
// 对齐官方 ZCode 4.0.0 x64/arm64 反汇编锚点与 specs/win32-cua-4.0.0-native-alignment.md：
// 1. IsWgcCaptureRuntimeReady (0x18006fbf0) / isScreenCaptureSupported (0x18006fe00) /
//    screenCaptureStatus (0x18001d170)：!g_shutting_down → default 输入桌面 → 前台非锁屏 →
//    GraphicsCaptureSession::IsSupported() → IGraphicsCaptureItemInterop 激活工厂可用；
// 2. screenCaptureProbeWindows (0x1800228c0)：全量可见非 cloaked 非最小化顶层窗口（含 tool/popup），
//    空标题/空路径/空属主名输出 null、layer 按 WS_EX_TOPMOST 输出 1/0、
//    acceptsLeftMouseDown 按 (ex & (WS_EX_LAYERED|WS_EX_TRANSPARENT)) != (WS_EX_LAYERED|WS_EX_TRANSPARENT)；
// 3. ScreenCaptureWorker（MTA，SafeAsyncWorker）：captureMonitorPngAsync (0x18006fec0/0x18006f700) 与
//    captureWindowPngVerifiedAsync (0x180070060/0x18006f8c0)，Direct3D11CaptureFramePool::CreateFreeThreaded
//    + FrameArrived/Item.Closed + condition_variable::wait_until(2000ms) + 并发门禁 250ms("busy")；
//    纯 MapWgcHresultToError(0x180069b70) 覆盖 10 态错误码，WIC 失败直接返回 "encode_failed"（无回退）；
// 4. ScreenCaptureCompositeWorker（MTA，SafeAsyncWorker）：captureWindowPngCompositeAsync (0x1800703d0 /
//    0x18006ddf0 / 0x18006b470 / 0x18006c9d0)，严格参数校验（失败返回 Promise.resolve({ok:false,error:"invalid_target"})）、
//    root 强校验 + 逐 popup 截图/gaps 记录 + 截后复验("target_changed") + 预乘 alpha 合成 + WIC PNG；
//    popup 的 WGC item 创建失败（官方 check_hresult 抛出，Execute 捕获 0x18009cca8 按 MapHresult 映射）
//    → 整帧失败；取帧返回 false → gap("capture_failed")；root 取帧返回 false → capture_failed；
// 5. ApplicationIconWorker（STA，SafeAsyncWorker）：applicationIconPngAsync (0x1800451d0 / 0x180044600 /
//    0x180044300)，彻底移除 SHGetFileInfoW 与 WM_GETICON/GCLP_HICON/DrawIconEx 等非官方链路，
//    单路解析名（shell:AppsFolder\<AUMID> 或 小写 exe 路径）→ SHCreateItemFromParsingName →
//    IShellItemImageFactory::GetImage → WIC，SHELL32.dll 静态导入严格收敛为 2 项
//    （SHCreateItemFromParsingName + SHGetPropertyStoreForWindow）。

#include "ax_win_shared.h"

#include <d3d11.h>
#include <dxgi1_2.h>
#include <shobjidl_core.h>
#include <wincodec.h>

#include <winrt/Windows.Foundation.h>
#include <winrt/Windows.Graphics.Capture.h>
#include <winrt/Windows.Graphics.DirectX.Direct3D11.h>
#include <winrt/Windows.Graphics.DirectX.h>
#include <Windows.Graphics.Capture.Interop.h>
#include <Windows.Graphics.DirectX.Direct3D11.Interop.h>

#include <algorithm>
#include <atomic>
#include <chrono>
#include <climits>
#include <cmath>
#include <condition_variable>
#include <cstring>
#include <cwchar>
#include <cwctype>
#include <memory>
#include <mutex>
#include <new>

namespace ax_win {

// ============================================================================
// W12 跨 TU 公共纯函数：错误码名称 / HRESULT 映射 / WGC 就绪门禁
// ============================================================================

const char* WgcCaptureErrorName(WgcCaptureError err) noexcept {
  // 对齐官方 0x18006c430 跳转表与 windowsScreenCapture.ts 10 枚举字面量
  switch (err) {
    case WgcCaptureError::kUnsupported:
      return "unsupported";
    case WgcCaptureError::kUnavailable:
      return "unavailable";
    case WgcCaptureError::kBusy:
      return "busy";
    case WgcCaptureError::kTimeout:
      return "timeout";
    case WgcCaptureError::kInvalidTarget:
      return "invalid_target";
    case WgcCaptureError::kTargetChanged:
      return "target_changed";
    case WgcCaptureError::kTooLarge:
      return "too_large";
    case WgcCaptureError::kDeviceLost:
      return "device_lost";
    case WgcCaptureError::kCaptureFailed:
      return "capture_failed";
    case WgcCaptureError::kEncodeFailed:
      return "encode_failed";
    case WgcCaptureError::kNone:
    default:
      return "capture_failed";
  }
}

WgcCaptureError MapWgcHresultToError(HRESULT hr) noexcept {
  // 对齐官方 0x180069b70：DXGI_ERROR_DEVICE_{REMOVED,HUNG,RESET} (0x887A0005..7) → device_lost；
  // E_ACCESSDENIED (0x80070005) → unavailable；E_INVALIDARG (0x80070057) → invalid_target；其余 → capture_failed。
  if (hr == DXGI_ERROR_DEVICE_REMOVED || hr == DXGI_ERROR_DEVICE_HUNG ||
      hr == DXGI_ERROR_DEVICE_RESET) {
    return WgcCaptureError::kDeviceLost;
  }
  if (hr == E_ACCESSDENIED) {
    return WgcCaptureError::kUnavailable;
  }
  if (hr == E_INVALIDARG) {
    return WgcCaptureError::kInvalidTarget;
  }
  return WgcCaptureError::kCaptureFailed;
}

namespace {

struct FrameWaitState {
  std::mutex mutex;
  std::condition_variable cv;
  bool frame_arrived = false;
  bool closed = false;
};

// WGC 独立取消标志（官方 0x1800c6077，全 .text 仅由 cancelPendingInputHolds 0x180046650
// 在 0x1800466a9 置位，且仅被 WGC 就绪判定与取帧链路读取，不复用或写入 g_shutting_down，
// 以避免影响 W13 clipboard_win.cc 等其他模块）。
std::atomic<bool> g_wgc_cancelled{false};
std::mutex g_active_wait_mutex;
std::weak_ptr<FrameWaitState> g_active_wait_state;

bool IsWgcStopped() noexcept {
  return g_shutting_down.load(std::memory_order_acquire) ||
         g_wgc_cancelled.load(std::memory_order_acquire);
}

struct ActiveWaitGuard {
  explicit ActiveWaitGuard(const std::shared_ptr<FrameWaitState>& s) {
    std::lock_guard<std::mutex> lk(g_active_wait_mutex);
    g_active_wait_state = s;
  }
  ~ActiveWaitGuard() {
    std::lock_guard<std::mutex> lk(g_active_wait_mutex);
    g_active_wait_state.reset();
  }
  ActiveWaitGuard(const ActiveWaitGuard&) = delete;
  ActiveWaitGuard& operator=(const ActiveWaitGuard&) = delete;
};

}  // namespace

void CancelWgcCapture() {
  g_wgc_cancelled.store(true, std::memory_order_release);
  std::shared_ptr<FrameWaitState> active;
  {
    std::lock_guard<std::mutex> lk(g_active_wait_mutex);
    active = g_active_wait_state.lock();
  }
  if (active) {
    // 锁外再取 state->mutex，避免与 ActiveWaitGuard 产生嵌套锁序；持 state->mutex 再 notify_all 防止丢唤醒。
    std::lock_guard<std::mutex> slk(active->mutex);
    active->cv.notify_all();
  }
}

bool IsWgcCaptureRuntimeReady() noexcept {
  // 对齐官方 0x18006fbf0–0x18006fdf7：
  // 1) 非卸载态且未触发 WGC 取消标志（官方 0x1800c6077，由 cancelPendingInputHolds 0x1800466a9 置位）；
  // 2) 当前输入桌面为 "default"（Session 0 / UAC 安全桌面 / 屏保均返 false）；
  // 3) 前台窗口非空、pid 非 0 且非锁屏/登录进程；
  // 4) GraphicsCaptureSession::IsSupported() 为真；
  // 5) GraphicsCaptureItem 的 IGraphicsCaptureItemInterop 激活工厂可取得。
  // 注：不在此同步探测函数中调用 D3D11CreateDevice，避免每次 isScreenCaptureSupported/
  // screenCaptureStatus 轮询在 JS 主线程重复创建/销毁 GPU 设备，与官方 0x18006fbf0 完全一致。
  if (IsWgcStopped()) return false;
  if (!IsInputDesktopDefault()) return false;

  HWND fg = GetForegroundWindow();
  if (!fg) return false;
  DWORD fg_pid = 0;
  GetWindowThreadProcessId(fg, &fg_pid);
  if (fg_pid == 0 || IsLockScreenOrLogonProcess(fg_pid)) return false;

  try {
    if (!winrt::Windows::Graphics::Capture::GraphicsCaptureSession::IsSupported()) {
      return false;
    }
    auto interop =
        winrt::get_activation_factory<winrt::Windows::Graphics::Capture::GraphicsCaptureItem,
                                      IGraphicsCaptureItemInterop>();
    return static_cast<bool>(interop);
  } catch (...) {
    return false;
  }
}

namespace {

// ============================================================================
// 常量与并发门禁
// ============================================================================

constexpr int32_t kMaxCaptureDimension = 16384;          // 0x4000（官方 0x18006be70 / TS MAX_DIMENSION）
constexpr uint64_t kMaxCapturePixels = 33554432ULL;      // 0x2000000（TS MAX_PIXELS）
constexpr LONG kMaxProbeWindowDimension = 32768;         // 官方 0x1800228c0 xmm9=32768.0
constexpr uint32_t kMaxCompositePopups = 64;             // 官方 0x1800703d0 上限 0x40
constexpr SIZE_T kMaxIconPngBytes = 0x6000;              // 官方 0x180044300 图标 PNG 上限 24 KiB
constexpr double kMaxSafeInt = 9007199254740991.0;       // 2^53 - 1
constexpr double kMaxUint32 = 4294967295.0;              // 2^32 - 1
constexpr double kTwoPow64 = 18446744073709551616.0;       // 2^64（applicationIconPngAsync 首选窗口句柄上界，官方 0x1800afe18，win 规格 §17.8.2）
constexpr double kTwoPow63 = 9223372036854775808.0;         // 2^63（applicationIconPngAsync 首选窗口句柄的调整基准，官方 0x1800afe10）
constexpr double kMinInt32 = -2147483648.0;
constexpr double kMaxInt32 = 2147483647.0;

constexpr auto kCaptureGateTimeout = std::chrono::milliseconds(250);
constexpr auto kFrameWaitTimeout = std::chrono::milliseconds(2000);
constexpr auto kShutdownPollSlice = std::chrono::milliseconds(50);

// 并发门禁（对齐官方 0x1800c3ee0）：单机同时仅允许一个 WGC 截屏/复合任务，超时 250ms 返 "busy"
std::timed_mutex g_capture_gate;

// ============================================================================
// 基础 RAII / 几何 / 数值 / 路径辅助
// ============================================================================

class ScopedBitmap {
 public:
  explicit ScopedBitmap(HBITMAP bmp = nullptr) noexcept : bmp_(bmp) {}
  ~ScopedBitmap() { Reset(); }

  ScopedBitmap(const ScopedBitmap&) = delete;
  ScopedBitmap& operator=(const ScopedBitmap&) = delete;

  void Reset(HBITMAP bmp = nullptr) noexcept {
    if (bmp_) DeleteObject(bmp_);
    bmp_ = bmp;
  }

  HBITMAP Get() const noexcept { return bmp_; }
  explicit operator bool() const noexcept { return bmp_ != nullptr; }

 private:
  HBITMAP bmp_ = nullptr;
};

bool RectEquals(const RECT& a, const RECT& b) noexcept {
  return a.left == b.left && a.top == b.top && a.right == b.right && a.bottom == b.bottom;
}

bool CheckCaptureSizeValid(int32_t width, int32_t height, WgcCaptureError* out_err) noexcept {
  // 官方 0x18006b72a–0x18006bdd7：宽高任一 <= 0、任一 > 0x4000（16384）或像素数 > 0x2000000（33554432）
  // 均经同一路径记 7（too_large）并返回 false；不得把 <= 0 另记为 capture_failed。
  if (width <= 0 || height <= 0 || width > kMaxCaptureDimension ||
      height > kMaxCaptureDimension ||
      static_cast<uint64_t>(width) * static_cast<uint64_t>(height) > kMaxCapturePixels) {
    if (out_err) *out_err = WgcCaptureError::kTooLarge;
    return false;
  }
  return true;
}

bool ReadBoundedPositiveInt(const Napi::Value& v, double max_val, uint64_t* out) {
  // 对齐官方 0x18006fad0：有限正整数，0 < d <= max_val 且 floor(d) == d
  if (!v.IsNumber()) return false;
  const double d = v.As<Napi::Number>().DoubleValue();
  if (!std::isfinite(d) || d <= 0.0 || d > max_val || std::floor(d) != d) return false;
  *out = static_cast<uint64_t>(d);
  return true;
}

bool ParseBoundsTuple(const Napi::Value& v, RECT* out_rect) {
  // 对齐官方 0x18006be70：[x, y, w, h] 四元有限整数，int32 范围且 x+w/y+h 不溢出 int32，
  // 宽高严格 >0、<=16384 且总像素 <=33554432；输出 LTRB RECT。
  if (!out_rect || !v.IsArray()) return false;
  auto arr = v.As<Napi::Array>();
  if (arr.Length() != 4) return false;

  int64_t vals[4]{};
  for (uint32_t i = 0; i < 4; ++i) {
    Napi::Value item = arr.Get(i);
    if (!item.IsNumber()) return false;
    const double d = item.As<Napi::Number>().DoubleValue();
    if (!std::isfinite(d) || std::floor(d) != d || d < kMinInt32 || d > kMaxInt32) {
      return false;
    }
    vals[i] = static_cast<int64_t>(d);
  }

  const int64_t x = vals[0];
  const int64_t y = vals[1];
  const int64_t w = vals[2];
  const int64_t h = vals[3];
  if (w <= 0 || h <= 0) return false;
  if (w > kMaxCaptureDimension || h > kMaxCaptureDimension) return false;
  if (static_cast<uint64_t>(w) * static_cast<uint64_t>(h) > kMaxCapturePixels) return false;

  const int64_t right = x + w;
  const int64_t bottom = y + h;
  if (right < -2147483648LL || right > 2147483647LL || bottom < -2147483648LL ||
      bottom > 2147483647LL) {
    return false;
  }

  out_rect->left = static_cast<LONG>(x);
  out_rect->top = static_cast<LONG>(y);
  out_rect->right = static_cast<LONG>(right);
  out_rect->bottom = static_cast<LONG>(bottom);
  return true;
}

std::wstring CanonicalizePathForCompare(const std::wstring& path) {
  // 对齐官方 0x180068e20 逐分支：
  //  · 串长 >= 4 且首字符命中 {'\\', '?'}（0x180068e5f–0x180068e90：find_first_of 取首 4 字符内的首个命中，
  //    其字节偏移 < 2 即仅 0 号位）→ 擦除前 min(4, size) 个字符（剥离 \\?\ 设备前缀）；
  //  · '/' → '\\'（0x180068ee6）；
  //  · 逐字符 towlower（0x180068f27）。
  std::wstring s = path;
  if (s.size() >= 4 && (s[0] == L'\\' || s[0] == L'?')) {
    s.erase(0, 4);
  }
  for (wchar_t& ch : s) {
    if (ch == L'/') ch = L'\\';
    ch = static_cast<wchar_t>(std::towlower(static_cast<wint_t>(ch)));
  }
  return s;
}

Napi::Object CaptureFailureObj(Napi::Env env, WgcCaptureError err) {
  auto obj = Napi::Object::New(env);
  obj.Set("ok", Napi::Boolean::New(env, false));
  obj.Set("error", Napi::String::New(env, WgcCaptureErrorName(err)));
  return obj;
}

Napi::Value ResolveCaptureFailure(Napi::Env env, WgcCaptureError err) {
  // 对齐官方 0x18006c460：所有异步截图导出的参数/分配错误均返回已 resolve 的失败 Promise
  auto deferred = Napi::Promise::Deferred::New(env);
  deferred.Resolve(CaptureFailureObj(env, err));
  return deferred.Promise();
}

std::string Base64Encode(const uint8_t* data, size_t len) {
  static constexpr char kTbl[] =
      "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  std::string out;
  out.reserve(((len + 2u) / 3u) * 4u);
  for (size_t i = 0; i < len; i += 3u) {
    const uint32_t v = (static_cast<uint32_t>(data[i]) << 16) |
                       (i + 1u < len ? static_cast<uint32_t>(data[i + 1u]) << 8 : 0u) |
                       (i + 2u < len ? static_cast<uint32_t>(data[i + 2u]) : 0u);
    out.push_back(kTbl[(v >> 18) & 0x3Fu]);
    out.push_back(kTbl[(v >> 12) & 0x3Fu]);
    out.push_back(i + 1u < len ? kTbl[(v >> 6) & 0x3Fu] : '=');
    out.push_back(i + 2u < len ? kTbl[v & 0x3Fu] : '=');
  }
  return out;
}

// ============================================================================
// WIC PNG 编码（纯 WIC，删除旧存储块 PNG 回退；失败即报错 encode_failed）
// ============================================================================

std::optional<std::vector<uint8_t>> EncodePngWic(const uint8_t* bgra, size_t width, size_t height,
                                                 size_t stride) {
  if (!bgra || width == 0 || height == 0 ||
      width > static_cast<size_t>(kMaxCaptureDimension) ||
      height > static_cast<size_t>(kMaxCaptureDimension)) {
    return std::nullopt;
  }
  if (static_cast<uint64_t>(width) * static_cast<uint64_t>(height) > kMaxCapturePixels) {
    return std::nullopt;
  }
  const size_t min_stride = width * 4u;
  if (stride < min_stride || stride > static_cast<size_t>(UINT_MAX)) return std::nullopt;
  const size_t total_bytes = stride * height;
  if (total_bytes / height != stride || total_bytes > static_cast<size_t>(UINT_MAX)) {
    return std::nullopt;
  }

  ComPtr<IWICImagingFactory> factory;
  HRESULT hr = CoCreateInstance(CLSID_WICImagingFactory, nullptr, CLSCTX_INPROC_SERVER,
                                IID_PPV_ARGS(factory.Put()));
  if (FAILED(hr) || !factory) return std::nullopt;

  ComPtr<IStream> stream;
  if (FAILED(CreateStreamOnHGlobal(nullptr, TRUE, stream.Put())) || !stream) return std::nullopt;

  ComPtr<IWICBitmapEncoder> encoder;
  if (FAILED(factory->CreateEncoder(GUID_ContainerFormatPng, nullptr, encoder.Put())) || !encoder) {
    return std::nullopt;
  }
  if (FAILED(encoder->Initialize(stream.Get(), WICBitmapEncoderNoCache))) return std::nullopt;

  ComPtr<IWICBitmapFrameEncode> frame;
  if (FAILED(encoder->CreateNewFrame(frame.Put(), nullptr)) || !frame) return std::nullopt;
  if (FAILED(frame->Initialize(nullptr))) return std::nullopt;
  if (FAILED(frame->SetSize(static_cast<UINT>(width), static_cast<UINT>(height)))) {
    return std::nullopt;
  }

  WICPixelFormatGUID pf = GUID_WICPixelFormat32bppBGRA;
  if (FAILED(frame->SetPixelFormat(&pf))) return std::nullopt;
  if (!IsEqualGUID(pf, GUID_WICPixelFormat32bppBGRA)) return std::nullopt;

  if (FAILED(frame->WritePixels(static_cast<UINT>(height), static_cast<UINT>(stride),
                                static_cast<UINT>(total_bytes), const_cast<BYTE*>(bgra)))) {
    return std::nullopt;
  }
  if (FAILED(frame->Commit())) return std::nullopt;
  if (FAILED(encoder->Commit())) return std::nullopt;

  HGLOBAL hg = nullptr;
  if (FAILED(GetHGlobalFromStream(stream.Get(), &hg)) || !hg) return std::nullopt;
  // 对齐官方 0x18006a4e5：长度取 GlobalSize(HGLOBAL)，且须落在 [1, 0x80000000] 内。
  // 修复依据（W12 复核）：不得以 IStream::Stat 取代 GlobalSize——官方两个 PNG 编码器
  // （截图 0x18006a2f0 / 图标 0x180044300）均直接取 GlobalSize，二者在 HGLOBAL 分配粒度大于
  // 实际写入量时不相等，会让 data Buffer 长度 / Base64 串与官方逐值比对失配。
  const SIZE_T sz = GlobalSize(hg);
  if (sz == 0u || sz > 0x80000000u) return std::nullopt;

  const auto* ptr = static_cast<const uint8_t*>(GlobalLock(hg));
  if (!ptr) return std::nullopt;
  std::vector<uint8_t> out(ptr, ptr + sz);
  GlobalUnlock(hg);
  return out;
}

std::string EncodeHbitmapToPngBase64Wic(HBITMAP hbm) {
  // 对齐官方 0x180044300：CreateBitmapFromHBITMAP(nullptr, WICBitmapUseAlpha) → WriteSource → PNG，
  // GlobalSize 字节数须在 [1, 0x6000] 内，再转 Base64。
  if (!hbm) return {};

  ComPtr<IWICImagingFactory> factory;
  if (FAILED(CoCreateInstance(CLSID_WICImagingFactory, nullptr, CLSCTX_INPROC_SERVER,
                              IID_PPV_ARGS(factory.Put()))) ||
      !factory) {
    return {};
  }

  ComPtr<IWICBitmap> bitmap;
  if (FAILED(factory->CreateBitmapFromHBITMAP(hbm, nullptr, WICBitmapUseAlpha, bitmap.Put())) ||
      !bitmap) {
    return {};
  }

  ComPtr<IStream> stream;
  if (FAILED(CreateStreamOnHGlobal(nullptr, TRUE, stream.Put())) || !stream) return {};

  ComPtr<IWICBitmapEncoder> encoder;
  if (FAILED(factory->CreateEncoder(GUID_ContainerFormatPng, nullptr, encoder.Put())) || !encoder) {
    return {};
  }
  if (FAILED(encoder->Initialize(stream.Get(), WICBitmapEncoderNoCache))) return {};

  ComPtr<IWICBitmapFrameEncode> frame;
  if (FAILED(encoder->CreateNewFrame(frame.Put(), nullptr)) || !frame) return {};
  if (FAILED(frame->Initialize(nullptr))) return {};
  if (FAILED(frame->WriteSource(bitmap.Get(), nullptr))) return {};
  if (FAILED(frame->Commit())) return {};
  if (FAILED(encoder->Commit())) return {};

  HGLOBAL hg = nullptr;
  if (FAILED(GetHGlobalFromStream(stream.Get(), &hg)) || !hg) return {};
  const SIZE_T sz = GlobalSize(hg);
  if (sz == 0u || sz > kMaxIconPngBytes) return {};

  const auto* ptr = static_cast<const uint8_t*>(GlobalLock(hg));
  if (!ptr) return {};
  std::string b64 = Base64Encode(ptr, static_cast<size_t>(sz));
  GlobalUnlock(hg);
  return b64;
}

// ============================================================================
// WGC D3D11 设备封装与事件驱动帧捕获（CreateFreeThreaded + FrameArrived + Closed）
// ============================================================================

struct CaptureDevice {
  winrt::com_ptr<ID3D11Device> device;
  winrt::com_ptr<ID3D11DeviceContext> context;
  winrt::Windows::Graphics::DirectX::Direct3D11::IDirect3DDevice winrt_device{nullptr};

  void Reset() noexcept {
    // 收到 DXGI_ERROR_DEVICE_{REMOVED,HUNG,RESET} 时立即重置，确保不复用失活设备，
    // 且 worker 析构后零 D3D11 句柄残留。
    try {
      if (winrt_device) winrt_device.Close();
    } catch (...) {
    }
    winrt_device = nullptr;
    context = nullptr;
    device = nullptr;
  }

  ~CaptureDevice() { Reset(); }
};

struct CapturedBgraFrame {
  uint32_t width = 0;
  uint32_t height = 0;
  std::vector<uint8_t> bgra;  // 紧排 width * 4 * height 字节
};

bool CreateCaptureDevice(CaptureDevice* out_dev, WgcCaptureError* out_err) {
  // 对齐官方 0x180069bb0：HARDWARE 优先、WARP 回退，D3D11_CREATE_DEVICE_BGRA_SUPPORT (0x20)，
  // 特性级别 11_1/11_0/10_1/10_0；经 IDXGIDevice QI + d3d11!CreateDirect3D11DeviceFromDXGIDevice
  // 包装为 WinRT IDirect3DDevice（全程不依赖 dxgi.lib）。
  if (!out_dev || !out_err) return false;
  out_dev->Reset();

  static constexpr D3D_FEATURE_LEVEL kLevels[] = {
      D3D_FEATURE_LEVEL_11_1,
      D3D_FEATURE_LEVEL_11_0,
      D3D_FEATURE_LEVEL_10_1,
      D3D_FEATURE_LEVEL_10_0,
  };

  D3D_FEATURE_LEVEL chosen = D3D_FEATURE_LEVEL_11_0;
  HRESULT hr = D3D11CreateDevice(nullptr, D3D_DRIVER_TYPE_HARDWARE, nullptr,
                                 D3D11_CREATE_DEVICE_BGRA_SUPPORT, kLevels, 4, D3D11_SDK_VERSION,
                                 out_dev->device.put(), &chosen, out_dev->context.put());
  if (FAILED(hr) || !out_dev->device || !out_dev->context) {
    out_dev->Reset();
    hr = D3D11CreateDevice(nullptr, D3D_DRIVER_TYPE_WARP, nullptr, D3D11_CREATE_DEVICE_BGRA_SUPPORT,
                           kLevels, 4, D3D11_SDK_VERSION, out_dev->device.put(), &chosen,
                           out_dev->context.put());
    if (FAILED(hr) || !out_dev->device || !out_dev->context) {
      out_dev->Reset();
      *out_err = MapWgcHresultToError(hr);
      return false;
    }
  }

  winrt::com_ptr<IDXGIDevice> dxgi;
  hr = out_dev->device->QueryInterface(IID_PPV_ARGS(dxgi.put()));
  if (FAILED(hr) || !dxgi) {
    out_dev->Reset();
    *out_err = MapWgcHresultToError(hr);
    return false;
  }

  winrt::com_ptr<IInspectable> inspect;
  hr = CreateDirect3D11DeviceFromDXGIDevice(dxgi.get(), inspect.put());
  if (FAILED(hr) || !inspect) {
    out_dev->Reset();
    *out_err = MapWgcHresultToError(hr);
    return false;
  }

  try {
    out_dev->winrt_device =
        inspect.as<winrt::Windows::Graphics::DirectX::Direct3D11::IDirect3DDevice>();
  } catch (const winrt::hresult_error& e) {
    out_dev->Reset();
    *out_err = MapWgcHresultToError(static_cast<HRESULT>(e.code()));
    return false;
  }
  if (!out_dev->winrt_device) {
    out_dev->Reset();
    *out_err = WgcCaptureError::kCaptureFailed;
    return false;
  }
  return true;
}

// 把原生 COM/D3D 调用的失败 HRESULT 映射为截图错误码；命中 DXGI device_lost 时即刻重置任务内设备，
// 保证后续取帧不再复用失活设备，且任务退出零 D3D11 句柄残留。
// 注意（W12 复核）：只按 HRESULT 本身经纯函数 MapWgcHresultToError 映射——官方全映像 0 处调用
// ID3D11Device::GetDeviceRemovedReason（vtbl 槽 0x138），不得额外改写失败原因。
bool FailWithHresult(CaptureDevice* dev, HRESULT hr, WgcCaptureError* out_err) {
  const WgcCaptureError mapped = MapWgcHresultToError(hr);
  if (mapped == WgcCaptureError::kDeviceLost && dev) dev->Reset();
  if (out_err) *out_err = mapped;
  return false;
}

bool DownloadFrameToBgra(CaptureDevice* dev,
                         const winrt::Windows::Graphics::Capture::Direct3D11CaptureFrame& frame,
                         CapturedBgraFrame* out_frame, WgcCaptureError* out_err) {
  // 对齐官方 0x18006a5b0 / 0x18006a9c0：校验 ContentSize → 提取 ID3D11Texture2D → 暂存纹理
  // CopyResource → Map(READ) 逐行紧拷贝 → Unmap。
  // WinRT 调用（ContentSize / Surface / as<>）由 C++/WinRT check_hresult 直接抛 hresult_error 并穿出本函数
  // （官方 Execute 捕获后按 MapHresult 映射，见 0x18009cca8 / 0x18009d0ac）；仅原生 COM/D3D 调用的
  // 失败在此映射为错误码返回 false。输出宽高恒等于 ContentSize。
  if (!dev || !dev->device || !dev->context || !frame || !out_frame || !out_err) {
    if (out_err) *out_err = WgcCaptureError::kCaptureFailed;
    return false;
  }

  const auto content_size = frame.ContentSize();
  if (!CheckCaptureSizeValid(content_size.Width, content_size.Height, out_err)) {
    return false;
  }

  auto surface = frame.Surface();
  if (!surface) {
    *out_err = WgcCaptureError::kCaptureFailed;
    return false;
  }

  auto access =
      surface.as<::Windows::Graphics::DirectX::Direct3D11::IDirect3DDxgiInterfaceAccess>();
  winrt::com_ptr<ID3D11Texture2D> gpu_tex;
  HRESULT hr = access->GetInterface(__uuidof(ID3D11Texture2D),
                                    reinterpret_cast<void**>(gpu_tex.put()));
  if (FAILED(hr) || !gpu_tex) return FailWithHresult(dev, hr, out_err);

  D3D11_TEXTURE2D_DESC desc{};
  gpu_tex->GetDesc(&desc);
  const uint32_t copy_w = static_cast<uint32_t>(content_size.Width);
  const uint32_t copy_h = static_cast<uint32_t>(content_size.Height);
  // WGC 帧纹理恒不小于 ContentSize；若出现倒挂则属不可恢复的捕获异常，不得越界读取。
  if (desc.Width < copy_w || desc.Height < copy_h) {
    *out_err = WgcCaptureError::kCaptureFailed;
    return false;
  }

  D3D11_TEXTURE2D_DESC staging = desc;
  staging.Usage = D3D11_USAGE_STAGING;
  staging.BindFlags = 0;
  staging.CPUAccessFlags = D3D11_CPU_ACCESS_READ;
  staging.MiscFlags = 0;

  winrt::com_ptr<ID3D11Texture2D> cpu_tex;
  hr = dev->device->CreateTexture2D(&staging, nullptr, cpu_tex.put());
  if (FAILED(hr) || !cpu_tex) return FailWithHresult(dev, hr, out_err);

  dev->context->CopyResource(cpu_tex.get(), gpu_tex.get());

  D3D11_MAPPED_SUBRESOURCE mapped{};
  hr = dev->context->Map(cpu_tex.get(), 0, D3D11_MAP_READ, 0, &mapped);
  if (FAILED(hr) || !mapped.pData) return FailWithHresult(dev, hr, out_err);

  const size_t row_bytes = static_cast<size_t>(copy_w) * 4u;
  if (mapped.RowPitch < row_bytes) {
    dev->context->Unmap(cpu_tex.get(), 0);
    *out_err = WgcCaptureError::kCaptureFailed;
    return false;
  }

  std::vector<uint8_t> pixels(row_bytes * static_cast<size_t>(copy_h));
  const auto* src = static_cast<const uint8_t*>(mapped.pData);
  for (uint32_t y = 0; y < copy_h; ++y) {
    std::memcpy(pixels.data() + static_cast<size_t>(y) * row_bytes,
                src + static_cast<size_t>(y) * mapped.RowPitch, row_bytes);
  }
  dev->context->Unmap(cpu_tex.get(), 0);

  out_frame->width = copy_w;
  out_frame->height = copy_h;
  out_frame->bgra = std::move(pixels);
  return true;
}

// WGC 会话回收守卫：按「撤销 FrameArrived → 撤销 Item.Closed → 关闭会话 → 关闭帧池」顺序释放。
// 析构 noexcept 且吞掉 WinRT 异常，使取帧流程在正常返回与 hresult_error 穿出两条路径上都不泄漏事件订阅。
class WgcSessionGuard {
 public:
  explicit WgcSessionGuard(const winrt::Windows::Graphics::Capture::GraphicsCaptureItem& item)
      : item_(item) {}
  ~WgcSessionGuard() { Cleanup(); }

  WgcSessionGuard(const WgcSessionGuard&) = delete;
  WgcSessionGuard& operator=(const WgcSessionGuard&) = delete;

  void Cleanup() noexcept {
    if (cleaned_) return;
    cleaned_ = true;
    try {
      if (has_frame_token && pool) pool.FrameArrived(frame_token);
    } catch (...) {
    }
    try {
      if (has_closed_token && item_) item_.Closed(closed_token);
    } catch (...) {
    }
    try {
      if (session) session.Close();
    } catch (...) {
    }
    try {
      if (pool) pool.Close();
    } catch (...) {
    }
  }

  winrt::Windows::Graphics::Capture::Direct3D11CaptureFramePool pool{nullptr};
  winrt::Windows::Graphics::Capture::GraphicsCaptureSession session{nullptr};
  winrt::event_token frame_token{};
  winrt::event_token closed_token{};
  bool has_frame_token = false;
  bool has_closed_token = false;

 private:
  winrt::Windows::Graphics::Capture::GraphicsCaptureItem item_;
  bool cleaned_ = false;
};

bool CaptureItemToBgra(CaptureDevice* dev,
                       const winrt::Windows::Graphics::Capture::GraphicsCaptureItem& item,
                       CapturedBgraFrame* out_frame, WgcCaptureError* out_err) {
  // 对齐官方单路 0x18006b6c0 / 复合路 0x18006ad30：
  // 使用 Direct3D11CaptureFramePool::CreateFreeThreaded（引入 ole32!CoCreateFreeThreadedMarshaler），
  // 订阅 FrameArrived 与 Item.Closed 两个事件，以 condition_variable::wait_until(2000ms) 阻塞等待，
  // 彻底废除 W10 主线程 Sleep(15) 轮询；期间同时感知 g_shutting_down。
  //
  // 错误语义（与官方逐分支一致）：
  //  · 返回 false：Item.Size 非法、Item.Closed、g_shutting_down、2000ms 超时、无帧到期、原生 COM/D3D 失败
  //    ——单路以 *out_err 的具体码结算；复合路 root 记 capture_failed、popup 记 gap("capture_failed")；
  //  · 抛 hresult_error：全部 WinRT check_hresult 调用（CreateFreeThreaded / CreateCaptureSession /
  //    StartCapture / TryGetNextFrame / ContentSize / Surface / as<>）直接穿出，由 Execute 捕获后按
  //    MapHresult 映射（官方捕获 funclet 0x18009cca8 / 0x18009d0ac）。
  using namespace winrt::Windows::Graphics::Capture;
  using namespace winrt::Windows::Graphics::DirectX;

  if (!dev || !dev->winrt_device || !item || !out_frame || !out_err) {
    if (out_err) *out_err = WgcCaptureError::kCaptureFailed;
    return false;
  }

  WgcSessionGuard guard(item);
  const auto item_size = item.Size();
  if (!CheckCaptureSizeValid(item_size.Width, item_size.Height, out_err)) {
    return false;
  }

  auto state = std::make_shared<FrameWaitState>();
  ActiveWaitGuard active_wait(state);
  guard.pool = Direct3D11CaptureFramePool::CreateFreeThreaded(
      dev->winrt_device, DirectXPixelFormat::B8G8R8A8UIntNormalized, 2, item_size);

  guard.frame_token = guard.pool.FrameArrived(
      [state](const Direct3D11CaptureFramePool&, const winrt::Windows::Foundation::IInspectable&) {
        {
          std::lock_guard<std::mutex> lk(state->mutex);
          state->frame_arrived = true;
        }
        state->cv.notify_all();
      });
  guard.has_frame_token = true;

  guard.closed_token = item.Closed(
      [state](const GraphicsCaptureItem&, const winrt::Windows::Foundation::IInspectable&) {
        {
          std::lock_guard<std::mutex> lk(state->mutex);
          state->closed = true;
        }
        state->cv.notify_all();
      });
  guard.has_closed_token = true;

  guard.session = guard.pool.CreateCaptureSession(item);
  guard.session.StartCapture();

  const auto deadline = std::chrono::steady_clock::now() + kFrameWaitTimeout;

  for (;;) {
    {
      std::unique_lock<std::mutex> lk(state->mutex);
      while (!state->frame_arrived && !state->closed && !IsWgcStopped()) {
        const auto now = std::chrono::steady_clock::now();
        if (now >= deadline) {
          *out_err = WgcCaptureError::kTimeout;
          return false;
        }
        state->cv.wait_until(lk, std::min(deadline, now + kShutdownPollSlice));
      }
      if (state->closed) {
        *out_err = WgcCaptureError::kTargetChanged;
        return false;
      }
      if (IsWgcStopped()) {
        *out_err = WgcCaptureError::kUnavailable;
        return false;
      }
      state->frame_arrived = false;
    }

    Direct3D11CaptureFrame frame = guard.pool.TryGetNextFrame();
    if (!frame) {
      if (std::chrono::steady_clock::now() >= deadline) {
        *out_err = WgcCaptureError::kTimeout;
        return false;
      }
      continue;
    }

    return DownloadFrameToBgra(dev, frame, out_frame, out_err);
  }
}

bool CreateCaptureItemForWindow(HWND hwnd,
                                winrt::Windows::Graphics::Capture::GraphicsCaptureItem* out_item,
                                WgcCaptureError* out_err) {
  using winrt::Windows::Graphics::Capture::GraphicsCaptureItem;
  if (!hwnd || !out_item || !out_err) {
    if (out_err) *out_err = WgcCaptureError::kInvalidTarget;
    return false;
  }
  try {
    auto interop =
        winrt::get_activation_factory<GraphicsCaptureItem, IGraphicsCaptureItemInterop>();
    if (!interop) {
      *out_err = WgcCaptureError::kUnsupported;
      return false;
    }
    GraphicsCaptureItem item{nullptr};
    const HRESULT hr = interop->CreateForWindow(hwnd, winrt::guid_of<GraphicsCaptureItem>(),
                                                winrt::put_abi(item));
    if (FAILED(hr) || !item) {
      *out_err = MapWgcHresultToError(hr);
      return false;
    }
    *out_item = std::move(item);
    return true;
  } catch (const winrt::hresult_error& e) {
    *out_err = MapWgcHresultToError(static_cast<HRESULT>(e.code()));
    return false;
  }
}

bool CreateCaptureItemForMonitor(HMONITOR mon,
                                 winrt::Windows::Graphics::Capture::GraphicsCaptureItem* out_item,
                                 WgcCaptureError* out_err) {
  using winrt::Windows::Graphics::Capture::GraphicsCaptureItem;
  if (!mon || !out_item || !out_err) {
    if (out_err) *out_err = WgcCaptureError::kInvalidTarget;
    return false;
  }
  try {
    auto interop =
        winrt::get_activation_factory<GraphicsCaptureItem, IGraphicsCaptureItemInterop>();
    if (!interop) {
      *out_err = WgcCaptureError::kUnsupported;
      return false;
    }
    GraphicsCaptureItem item{nullptr};
    const HRESULT hr = interop->CreateForMonitor(mon, winrt::guid_of<GraphicsCaptureItem>(),
                                                 winrt::put_abi(item));
    if (FAILED(hr) || !item) {
      *out_err = MapWgcHresultToError(hr);
      return false;
    }
    *out_item = std::move(item);
    return true;
  } catch (const winrt::hresult_error& e) {
    *out_err = MapWgcHresultToError(static_cast<HRESULT>(e.code()));
    return false;
  }
}

// ============================================================================
// 目标强校验与显示器查找（官方 0x1800698c0 / 0x180069880）
// ============================================================================

struct ValidatedWindowInfo {
  uint64_t window_id = 0;
  DWORD pid = 0;
  std::wstring exe_path;
  RECT rect{};
};

bool ValidateRootWindow(uint64_t window_id, DWORD expected_pid,
                        const std::wstring& expected_bundle, const RECT* expected_rect,
                        ValidatedWindowInfo* out) {
  // 对齐官方 0x1800698c0：IsWindow → pid 非 0 且非自身进程 → 属主 pid 一致 →
  // !IsLockScreenOrLogonProcess(pid) → targetRid <= g_self_integrity_rid →
  // !IsIconic && IsWindowVisible → 规范化可执行路径匹配 → TryGetValidWindowRect 及可选矩形一致。
  if (!out || window_id == 0 || expected_pid == 0) return false;
  HWND hwnd = reinterpret_cast<HWND>(static_cast<uintptr_t>(window_id));
  if (!hwnd || !IsWindow(hwnd)) return false;
  if (expected_pid == GetCurrentProcessId()) return false;

  DWORD actual_pid = 0;
  GetWindowThreadProcessId(hwnd, &actual_pid);
  if (actual_pid != expected_pid) return false;
  if (IsLockScreenOrLogonProcess(expected_pid)) return false;

  ScopedHandle target_proc(
      OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, expected_pid));
  if (!target_proc) return false;
  DWORD target_rid = 0;
  if (!QueryProcessIntegrityRid(target_proc.Get(), &target_rid)) return false;

  DWORD self_rid = g_self_integrity_rid.load(std::memory_order_acquire);
  if (!g_self_integrity_queried.load(std::memory_order_acquire)) {
    if (!QueryProcessIntegrityRid(GetCurrentProcess(), &self_rid)) return false;
  }
  if (target_rid > self_rid) return false;

  if (IsIconic(hwnd) || !IsWindowVisible(hwnd)) return false;

  // 官方 0x180069a03–0x180069a84：映像路径为空 → 直接判否（je 0x180069a84 即 r14b=1 的失败标签）；
  // 非空时两串各自规范化（剥离 4 字符设备前缀、'/'→'\'、小写）后先比长度再 wcscmp，不等即判否。
  const std::wstring actual_path = QueryProcessImagePath(expected_pid);
  if (actual_path.empty() ||
      CanonicalizePathForCompare(expected_bundle) != CanonicalizePathForCompare(actual_path)) {
    return false;
  }

  RECT rect{};
  if (!TryGetValidWindowRect(hwnd, &rect)) return false;
  if (expected_rect && !RectEquals(rect, *expected_rect)) return false;

  out->window_id = window_id;
  out->pid = expected_pid;
  out->exe_path = actual_path;
  out->rect = rect;
  return true;
}

HMONITOR FindMonitorByBounds(const RECT& expected) {
  struct MonCtx {
    RECT expected;
    HMONITOR hit;
  } ctx{expected, nullptr};
  EnumDisplayMonitors(
      nullptr, nullptr,
      [](HMONITOR mon, HDC, LPRECT rect, LPARAM lp) -> BOOL {
        auto* c = reinterpret_cast<MonCtx*>(lp);
        if (rect && RectEquals(*rect, c->expected)) {
          c->hit = mon;
          return FALSE;
        }
        return TRUE;
      },
      reinterpret_cast<LPARAM>(&ctx));
  return ctx.hit;
}

// ============================================================================
// 复合截图：预乘 Alpha 合成（官方 0x18006b470）
// ============================================================================

void BlendPremultipliedOver(CapturedBgraFrame* canvas, const CapturedBgraFrame& popup,
                            const RECT& popup_rect, const RECT& root_rect) {
  if (!canvas || canvas->width == 0 || canvas->height == 0 || popup.width == 0 ||
      popup.height == 0) {
    return;
  }
  const int64_t dx = static_cast<int64_t>(popup_rect.left) - static_cast<int64_t>(root_rect.left);
  const int64_t dy = static_cast<int64_t>(popup_rect.top) - static_cast<int64_t>(root_rect.top);
  const int64_t popup_rect_w =
      static_cast<int64_t>(popup_rect.right) - static_cast<int64_t>(popup_rect.left);
  const int64_t popup_rect_h =
      static_cast<int64_t>(popup_rect.bottom) - static_cast<int64_t>(popup_rect.top);
  if (popup_rect_w <= 0 || popup_rect_h <= 0) return;

  const int64_t src_w = std::min<int64_t>(static_cast<int64_t>(popup.width), popup_rect_w);
  const int64_t src_h = std::min<int64_t>(static_cast<int64_t>(popup.height), popup_rect_h);
  const int64_t dst_x0 = std::max<int64_t>(0, dx);
  const int64_t dst_y0 = std::max<int64_t>(0, dy);
  const int64_t dst_x1 = std::min<int64_t>(static_cast<int64_t>(canvas->width), dx + src_w);
  const int64_t dst_y1 = std::min<int64_t>(static_cast<int64_t>(canvas->height), dy + src_h);
  if (dst_x0 >= dst_x1 || dst_y0 >= dst_y1) return;

  for (int64_t y = dst_y0; y < dst_y1; ++y) {
    const int64_t sy = y - dy;
    const uint8_t* src_row =
        popup.bgra.data() + static_cast<size_t>(sy) * static_cast<size_t>(popup.width) * 4u;
    uint8_t* dst_row =
        canvas->bgra.data() + static_cast<size_t>(y) * static_cast<size_t>(canvas->width) * 4u;
    for (int64_t x = dst_x0; x < dst_x1; ++x) {
      const int64_t sx = x - dx;
      const uint8_t* sp = src_row + static_cast<size_t>(sx) * 4u;
      uint8_t* dp = dst_row + static_cast<size_t>(x) * 4u;
      const uint32_t sa = sp[3];
      if (sa == 0u) continue;
      if (sa == 255u) {
        dp[0] = sp[0];
        dp[1] = sp[1];
        dp[2] = sp[2];
        dp[3] = 255u;
      } else {
        const uint32_t inv_a = 255u - sa;
        dp[0] = static_cast<uint8_t>(
            std::min<uint32_t>(255u, sp[0] + (static_cast<uint32_t>(dp[0]) * inv_a + 127u) / 255u));
        dp[1] = static_cast<uint8_t>(
            std::min<uint32_t>(255u, sp[1] + (static_cast<uint32_t>(dp[1]) * inv_a + 127u) / 255u));
        dp[2] = static_cast<uint8_t>(
            std::min<uint32_t>(255u, sp[2] + (static_cast<uint32_t>(dp[2]) * inv_a + 127u) / 255u));
        dp[3] = static_cast<uint8_t>(
            std::min<uint32_t>(255u, sa + (static_cast<uint32_t>(dp[3]) * inv_a + 127u) / 255u));
      }
    }
  }
}

// ============================================================================
// Worker #6：ScreenCaptureWorker（MTA，captureMonitorPngAsync / captureWindowPngVerifiedAsync）
// ============================================================================

class ScreenCaptureWorker final : public SafeAsyncWorker {
 public:
  enum class Mode { kMonitor, kWindow };

  // 工厂名刻意避开 CreateWindow / CreateMonitor 等 Win32 名字。修复依据（W12+W13 第 1 轮 CI 实证，
  // run 46959441368 x64/arm64 两轨相同）：winuser.h 的函数式宏 CreateWindow → CreateWindowA/W →
  // CreateWindowExA/W(0L, …) 共 11 参，原静态工厂 ScreenCaptureWorker::CreateWindow 的声明与调用两处均被
  // 宏展开，报 C4003 / C2059 / C2065 / C3536 共 10 错并中止后续 TU 编译；ForWindow / ForMonitor 经对
  // Windows SDK 10.0.26100 um/shared/ucrt/cppwinrt 全部 #define 宏名核对，均不在其中。
  static ScreenCaptureWorker* ForMonitor(Napi::Env env, const RECT& expected_bounds) {
    return new (std::nothrow)
        ScreenCaptureWorker(env, Mode::kMonitor, 0, 0, {}, expected_bounds, true);
  }

  static ScreenCaptureWorker* ForWindow(Napi::Env env, uint64_t window_id, DWORD pid,
                                        std::wstring expected_bundle, const RECT& expected_bounds,
                                        bool has_expected_bounds) {
    return new (std::nothrow) ScreenCaptureWorker(env, Mode::kWindow, window_id, pid,
                                                  std::move(expected_bundle), expected_bounds,
                                                  has_expected_bounds);
  }

  Napi::Promise Promise() const { return deferred_.Promise(); }

 protected:
  void ExecuteImpl() override {
    ScopedDpiAwareness dpi_guard;
    if (IsWgcStopped()) {
      error_ = WgcCaptureError::kUnavailable;
      return;
    }

    std::unique_lock<std::timed_mutex> gate_lock(g_capture_gate, std::defer_lock);
    if (!gate_lock.try_lock_for(kCaptureGateTimeout)) {
      error_ = WgcCaptureError::kBusy;
      return;
    }

    ScopedComInit com(COINIT_MULTITHREADED);
    if (!com.Succeeded()) {
      error_ = WgcCaptureError::kUnavailable;
      return;
    }

    if (!IsWgcCaptureRuntimeReady()) {
      error_ = WgcCaptureError::kUnsupported;
      return;
    }

    if (mode_ == Mode::kMonitor) {
      ExecuteMonitor();
    } else {
      ExecuteWindow();
    }
  }

  void OnWinrtError(const winrt::hresult_error& e) override {
    error_ = MapWgcHresultToError(static_cast<HRESULT>(e.code()));
    png_.clear();
  }

  void OnOK() override {
    Napi::Env env = Env();
    if (error_ != WgcCaptureError::kNone || png_.empty()) {
      deferred_.Resolve(CaptureFailureObj(
          env, error_ != WgcCaptureError::kNone ? error_ : WgcCaptureError::kCaptureFailed));
      return;
    }
    auto obj = Napi::Object::New(env);
    obj.Set("ok", Napi::Boolean::New(env, true));
    obj.Set("format", Napi::String::New(env, "png"));
    obj.Set("data", PngBuffer(env, png_));
    obj.Set("width", Napi::Number::New(env, static_cast<double>(width_)));
    obj.Set("height", Napi::Number::New(env, static_cast<double>(height_)));
    obj.Set("bounds", BoundsArray(env, bounds_rect_.left, bounds_rect_.top,
                                  bounds_rect_.right - bounds_rect_.left,
                                  bounds_rect_.bottom - bounds_rect_.top));
    deferred_.Resolve(obj);
  }

  void OnError(const Napi::Error&) override {
    deferred_.Resolve(CaptureFailureObj(Env(), WgcCaptureError::kCaptureFailed));
  }

 private:
  ScreenCaptureWorker(Napi::Env env, Mode mode, uint64_t window_id, DWORD pid,
                      std::wstring expected_bundle, const RECT& expected_bounds,
                      bool has_expected_bounds)
      : SafeAsyncWorker(env, "ScreenCaptureWorker"),
        deferred_(Napi::Promise::Deferred::New(env)),
        mode_(mode),
        window_id_(window_id),
        pid_(pid),
        expected_bundle_(std::move(expected_bundle)),
        expected_bounds_(expected_bounds),
        has_expected_bounds_(has_expected_bounds) {}

  void ExecuteMonitor() {
    HMONITOR mon = FindMonitorByBounds(expected_bounds_);
    if (!mon) {
      error_ = WgcCaptureError::kInvalidTarget;
      return;
    }

    // 顺序对齐官方 0x18006f700 → 0x18006b6c0：先创建捕获目标（interop->CreateForMonitor），再在取帧前创建
    // D3D11 设备——目标创建失败时不做无谓的设备创建，保证与官方相同的失败路径与耗时形态。
    winrt::Windows::Graphics::Capture::GraphicsCaptureItem item{nullptr};
    if (!CreateCaptureItemForMonitor(mon, &item, &error_)) return;

    CaptureDevice dev;
    if (!CreateCaptureDevice(&dev, &error_)) return;

    CapturedBgraFrame frame;
    if (!CaptureItemToBgra(&dev, item, &frame, &error_)) return;

    auto encoded = EncodePngWic(frame.bgra.data(), frame.width, frame.height,
                                static_cast<size_t>(frame.width) * 4u);
    if (!encoded || encoded->empty()) {
      error_ = WgcCaptureError::kEncodeFailed;
      return;
    }

    // 截后复验显示器句柄与矩形仍一致（官方 0x18006f700）
    if (IsWgcStopped() || FindMonitorByBounds(expected_bounds_) != mon) {
      error_ = WgcCaptureError::kTargetChanged;
      return;
    }

    width_ = frame.width;
    height_ = frame.height;
    bounds_rect_ = expected_bounds_;
    png_ = std::move(*encoded);
    error_ = WgcCaptureError::kNone;
  }

  void ExecuteWindow() {
    ValidatedWindowInfo before{};
    if (!ValidateRootWindow(window_id_, pid_, expected_bundle_,
                            has_expected_bounds_ ? &expected_bounds_ : nullptr, &before)) {
      error_ = WgcCaptureError::kInvalidTarget;
      return;
    }

    // 顺序对齐官方 0x18006f8c0 → 0x18006b6c0：先 CreateForWindow（官方 check_hresult，失败按 MapHresult 映射），
    // 再创建 D3D11 设备并取帧。
    HWND hwnd = reinterpret_cast<HWND>(static_cast<uintptr_t>(window_id_));
    winrt::Windows::Graphics::Capture::GraphicsCaptureItem item{nullptr};
    if (!CreateCaptureItemForWindow(hwnd, &item, &error_)) return;

    CaptureDevice dev;
    if (!CreateCaptureDevice(&dev, &error_)) return;

    CapturedBgraFrame frame;
    if (!CaptureItemToBgra(&dev, item, &frame, &error_)) return;

    auto encoded = EncodePngWic(frame.bgra.data(), frame.width, frame.height,
                                static_cast<size_t>(frame.width) * 4u);
    if (!encoded || encoded->empty()) {
      error_ = WgcCaptureError::kEncodeFailed;
      return;
    }

    // 截后复验窗口目标与矩形未变更（官方 0x18006f8c0）
    ValidatedWindowInfo after{};
    if (IsWgcStopped() ||
        !ValidateRootWindow(window_id_, pid_, expected_bundle_, &before.rect, &after) ||
        !RectEquals(after.rect, before.rect)) {
      error_ = WgcCaptureError::kTargetChanged;
      return;
    }

    width_ = frame.width;
    height_ = frame.height;
    bounds_rect_ = before.rect;
    png_ = std::move(*encoded);
    error_ = WgcCaptureError::kNone;
  }

  Napi::Promise::Deferred deferred_;
  Mode mode_ = Mode::kMonitor;
  uint64_t window_id_ = 0;
  DWORD pid_ = 0;
  std::wstring expected_bundle_;
  RECT expected_bounds_{};
  bool has_expected_bounds_ = false;

  WgcCaptureError error_ = WgcCaptureError::kNone;
  std::vector<uint8_t> png_;
  uint32_t width_ = 0;
  uint32_t height_ = 0;
  RECT bounds_rect_{};
};

// ============================================================================
// Worker #7：ScreenCaptureCompositeWorker（MTA，captureWindowPngCompositeAsync）
// ============================================================================

struct CompositePopupSpec {
  uint64_t window_id = 0;
  DWORD pid = 0;
  RECT expected_rect{};
};

struct CompositeCapturedMeta {
  uint64_t window_id = 0;
  DWORD pid = 0;
  std::string owner_bundle_id;
  RECT rect{};
};

struct CompositeGapEntry {
  uint64_t window_id = 0;
  const char* reason = "capture_failed";
};

class ScreenCaptureCompositeWorker final : public SafeAsyncWorker {
 public:
  ScreenCaptureCompositeWorker(Napi::Env env, uint64_t root_window_id, DWORD root_pid,
                               std::wstring root_bundle, const RECT& root_expected_rect,
                               std::vector<CompositePopupSpec> popups)
      : SafeAsyncWorker(env, "ScreenCaptureCompositeWorker"),
        deferred_(Napi::Promise::Deferred::New(env)),
        root_window_id_(root_window_id),
        root_pid_(root_pid),
        root_bundle_(std::move(root_bundle)),
        root_expected_rect_(root_expected_rect),
        popups_(std::move(popups)) {}

  Napi::Promise Promise() const { return deferred_.Promise(); }

 protected:
  void ExecuteImpl() override {
    ScopedDpiAwareness dpi_guard;
    if (IsWgcStopped()) {
      error_ = WgcCaptureError::kUnavailable;
      return;
    }

    std::unique_lock<std::timed_mutex> gate_lock(g_capture_gate, std::defer_lock);
    if (!gate_lock.try_lock_for(kCaptureGateTimeout)) {
      error_ = WgcCaptureError::kBusy;
      return;
    }

    ScopedComInit com(COINIT_MULTITHREADED);
    if (!com.Succeeded()) {
      error_ = WgcCaptureError::kUnavailable;
      return;
    }

    if (!IsWgcCaptureRuntimeReady()) {
      error_ = WgcCaptureError::kUnsupported;
      return;
    }

    ValidatedWindowInfo root_before{};
    if (!ValidateRootWindow(root_window_id_, root_pid_, root_bundle_, &root_expected_rect_,
                            &root_before)) {
      error_ = WgcCaptureError::kInvalidTarget;
      return;
    }

    CaptureDevice dev;
    if (!CreateCaptureDevice(&dev, &error_)) return;

    HWND root_hwnd = reinterpret_cast<HWND>(static_cast<uintptr_t>(root_window_id_));
    winrt::Windows::Graphics::Capture::GraphicsCaptureItem root_item{nullptr};
    if (!CreateCaptureItemForWindow(root_hwnd, &root_item, &error_)) return;

    // 官方 0x18006df18–0x18006df41：root 取帧返回 false 时一律记 9（capture_failed），不采用内部细分码；
    // WinRT 异常则由 SafeAsyncWorker 捕获后按 MapWgcHresultToError 映射为整帧错误
    // （官方 Execute 捕获 funclet 0x18009cca8：error = MapHresult(e.code())）。
    CapturedBgraFrame canvas;
    if (!CaptureItemToBgra(&dev, root_item, &canvas, &error_)) {
      error_ = WgcCaptureError::kCaptureFailed;
      return;
    }

    struct CapturedPopup {
      uint64_t window_id = 0;
      DWORD pid = 0;
      std::wstring exe_path;
      RECT rect{};
      CapturedBgraFrame frame;
    };
    std::vector<CapturedPopup> captured_popups;
    captured_popups.reserve(popups_.size());

    // 逐 popup 校验并捕获（官方 0x18006df90–0x18006e41c，循环内无 g_shutting_down 检查）：
    //  · IsWindow / 属主 pid / IsWindowVisible / IsIconic 任一不满足 → gap("invalid_target")（0x18006e390）；
    //  · TryGetValidWindowRect 失败或与期望矩形不符 → gap("target_changed")（0x18006e31c）；
    //  · WGC item 创建失败 → 整帧失败并按 MapWgcHresultToError 映射，不记 gap。修复依据（W12 复核阻断项）：
    //    官方 0x18006a020 对 interop->CreateForWindow 负 HRESULT 直接 check_hresult 抛出，复合循环
    //    0x18006e0ac 调用后无判空、无 gap 分支，异常穿出后由 Execute 捕获映射（E_INVALIDARG → invalid_target）；
    //    真机 w12-x64-smoke5.json 实证 contextMenu / altFMenu / findDialog 三类弹窗复合截图官方均返
    //    {ok:false,error:"invalid_target"}（键集仅 [ok,error]），故不得降级为 gap 后继续返 ok:true；
    //  · 取帧返回 false（Closed / 超时 / 卸载 / 原生 COM 失败等）→ gap("capture_failed")（0x18006e0ef），
    //    不区分内部错误码、不中止整次复合。
    for (const auto& spec : popups_) {
      HWND ph = reinterpret_cast<HWND>(static_cast<uintptr_t>(spec.window_id));
      DWORD actual_pid = 0;
      if (ph && IsWindow(ph)) {
        GetWindowThreadProcessId(ph, &actual_pid);
      }
      if (!ph || !IsWindow(ph) || actual_pid != spec.pid || !IsWindowVisible(ph) || IsIconic(ph)) {
        gaps_.push_back({spec.window_id, WgcCaptureErrorName(WgcCaptureError::kInvalidTarget)});
        continue;
      }

      RECT prect{};
      if (!TryGetValidWindowRect(ph, &prect) || !RectEquals(prect, spec.expected_rect)) {
        gaps_.push_back({spec.window_id, WgcCaptureErrorName(WgcCaptureError::kTargetChanged)});
        continue;
      }

      winrt::Windows::Graphics::Capture::GraphicsCaptureItem pitem{nullptr};
      WgcCaptureError perr = WgcCaptureError::kNone;
      if (!CreateCaptureItemForWindow(ph, &pitem, &perr)) {
        if (perr == WgcCaptureError::kDeviceLost) dev.Reset();
        error_ = perr;
        return;
      }

      CapturedBgraFrame pframe;
      if (!CaptureItemToBgra(&dev, pitem, &pframe, &perr)) {
        gaps_.push_back({spec.window_id, WgcCaptureErrorName(WgcCaptureError::kCaptureFailed)});
        continue;
      }

      CapturedPopup cp;
      cp.window_id = spec.window_id;
      cp.pid = spec.pid;
      cp.exe_path = QueryProcessImagePath(spec.pid);
      cp.rect = prect;
      cp.frame = std::move(pframe);
      captured_popups.push_back(std::move(cp));
    }

    // 截后统一复验 root 与所有已截 popup，任一漂移/关闭即整次返 "target_changed"（官方 0x18006ddf0）
    if (IsWgcStopped()) {
      error_ = WgcCaptureError::kTargetChanged;
      return;
    }
    ValidatedWindowInfo root_after{};
    if (!ValidateRootWindow(root_window_id_, root_pid_, root_bundle_, &root_before.rect,
                            &root_after) ||
        !RectEquals(root_after.rect, root_before.rect)) {
      error_ = WgcCaptureError::kTargetChanged;
      return;
    }
    for (const auto& cp : captured_popups) {
      if (IsWgcStopped()) {
        error_ = WgcCaptureError::kTargetChanged;
        return;
      }
      HWND ph = reinterpret_cast<HWND>(static_cast<uintptr_t>(cp.window_id));
      DWORD actual_pid = 0;
      if (ph && IsWindow(ph)) GetWindowThreadProcessId(ph, &actual_pid);
      RECT after_rect{};
      if (!ph || !IsWindow(ph) || actual_pid != cp.pid || !IsWindowVisible(ph) || IsIconic(ph) ||
          !TryGetValidWindowRect(ph, &after_rect) || !RectEquals(after_rect, cp.rect)) {
        error_ = WgcCaptureError::kTargetChanged;
        return;
      }
    }

    // 按偏移 (popup.left - root.left, popup.top - root.top) 预乘 alpha 叠绘到 root 画布
    for (const auto& cp : captured_popups) {
      BlendPremultipliedOver(&canvas, cp.frame, cp.rect, root_before.rect);
    }

    auto encoded = EncodePngWic(canvas.bgra.data(), canvas.width, canvas.height,
                                static_cast<size_t>(canvas.width) * 4u);
    if (!encoded || encoded->empty()) {
      error_ = WgcCaptureError::kEncodeFailed;
      return;
    }

    captured_.clear();
    captured_.reserve(1u + captured_popups.size());
    captured_.push_back(
        {root_before.window_id, root_before.pid, Narrow(root_before.exe_path), root_before.rect});
    for (const auto& cp : captured_popups) {
      captured_.push_back({cp.window_id, cp.pid, Narrow(cp.exe_path), cp.rect});
    }

    width_ = canvas.width;
    height_ = canvas.height;
    bounds_rect_ = root_before.rect;
    png_ = std::move(*encoded);
    error_ = WgcCaptureError::kNone;
  }

  void OnWinrtError(const winrt::hresult_error& e) override {
    error_ = MapWgcHresultToError(static_cast<HRESULT>(e.code()));
    png_.clear();
  }

  void OnOK() override {
    // 键集与顺序严格对齐官方 0x18006c9d0
    Napi::Env env = Env();
    if (error_ != WgcCaptureError::kNone || png_.empty()) {
      deferred_.Resolve(CaptureFailureObj(
          env, error_ != WgcCaptureError::kNone ? error_ : WgcCaptureError::kCaptureFailed));
      return;
    }

    auto obj = Napi::Object::New(env);
    obj.Set("ok", Napi::Boolean::New(env, true));
    obj.Set("format", Napi::String::New(env, "png"));
    obj.Set("data", PngBuffer(env, png_));
    obj.Set("width", Napi::Number::New(env, static_cast<double>(width_)));
    obj.Set("height", Napi::Number::New(env, static_cast<double>(height_)));
    obj.Set("bounds", BoundsArray(env, bounds_rect_.left, bounds_rect_.top,
                                  bounds_rect_.right - bounds_rect_.left,
                                  bounds_rect_.bottom - bounds_rect_.top));

    auto cap_arr = Napi::Array::New(env, captured_.size());
    for (size_t i = 0; i < captured_.size(); ++i) {
      const auto& c = captured_[i];
      auto entry = Napi::Object::New(env);
      entry.Set("window_id", Napi::Number::New(env, static_cast<double>(c.window_id)));
      entry.Set("pid", Napi::Number::New(env, static_cast<double>(c.pid)));
      entry.Set("owner_bundle_id", Napi::String::New(env, c.owner_bundle_id));
      entry.Set("bounds", BoundsArray(env, c.rect.left, c.rect.top, c.rect.right - c.rect.left,
                                      c.rect.bottom - c.rect.top));
      cap_arr.Set(static_cast<uint32_t>(i), entry);
    }
    obj.Set("captured", cap_arr);

    auto gap_arr = Napi::Array::New(env, gaps_.size());
    for (size_t i = 0; i < gaps_.size(); ++i) {
      const auto& g = gaps_[i];
      auto entry = Napi::Object::New(env);
      entry.Set("window_id", Napi::Number::New(env, static_cast<double>(g.window_id)));
      entry.Set("reason", Napi::String::New(env, g.reason));
      gap_arr.Set(static_cast<uint32_t>(i), entry);
    }
    obj.Set("gaps", gap_arr);

    deferred_.Resolve(obj);
  }

  void OnError(const Napi::Error&) override {
    deferred_.Resolve(CaptureFailureObj(Env(), WgcCaptureError::kCaptureFailed));
  }

 private:
  Napi::Promise::Deferred deferred_;
  uint64_t root_window_id_ = 0;
  DWORD root_pid_ = 0;
  std::wstring root_bundle_;
  RECT root_expected_rect_{};
  std::vector<CompositePopupSpec> popups_;

  WgcCaptureError error_ = WgcCaptureError::kNone;
  std::vector<uint8_t> png_;
  uint32_t width_ = 0;
  uint32_t height_ = 0;
  RECT bounds_rect_{};
  std::vector<CompositeCapturedMeta> captured_;
  std::vector<CompositeGapEntry> gaps_;
};

// ============================================================================
// Worker #8：ApplicationIconWorker（STA，SHCreateItemFromParsingName + IShellItemImageFactory）
// ============================================================================

std::string ExtractShellItemIconBase64(const std::wstring& parsing_name) {
  // 对齐官方 0x180044600：SHCreateItemFromParsingName → IShellItemImageFactory::GetImage(
  // {32, 32}, SIIGBF_ICONONLY | SIIGBF_BIGGERSIZEOK) → WIC PNG → Base64。
  if (parsing_name.empty()) return {};

  ComPtr<IShellItemImageFactory> factory;
  const HRESULT hr = SHCreateItemFromParsingName(parsing_name.c_str(), nullptr,
                                                 IID_PPV_ARGS(factory.Put()));
  if (FAILED(hr) || !factory) return {};

  HBITMAP raw_hbm = nullptr;
  const SIZE icon_size{32, 32};
  const SIIGBF flags = static_cast<SIIGBF>(SIIGBF_ICONONLY | SIIGBF_BIGGERSIZEOK);
  if (FAILED(factory->GetImage(icon_size, flags, &raw_hbm)) || !raw_hbm) return {};

  ScopedBitmap hbm(raw_hbm);
  return EncodeHbitmapToPngBase64Wic(hbm.Get());
}

// 官方 0x180044a92–0x180044b09：串长 >= 0x18 且末 24 个字符恰为 L"applicationframehost.exe"
// （官方先对整串 towlower 再做精确尾部比较；本函数的入参即为已小写的映像路径）。
constexpr wchar_t kFrameHostSuffix[] = L"applicationframehost.exe";
constexpr size_t kFrameHostSuffixLen = 24;

bool EndsWithApplicationFrameHost(const std::wstring& lower_path) {
  return lower_path.size() >= kFrameHostSuffixLen &&
         lower_path.compare(lower_path.size() - kFrameHostSuffixLen, kFrameHostSuffixLen,
                             kFrameHostSuffix) == 0;
}

class ApplicationIconWorker final : public SafeAsyncWorker {
 public:
  ApplicationIconWorker(Napi::Env env, DWORD pid, HWND preferred_hwnd)
      : SafeAsyncWorker(env, "ApplicationIconWorker"),
        deferred_(Napi::Promise::Deferred::New(env)),
        pid_(pid),
        preferred_hwnd_(preferred_hwnd) {}

  Napi::Promise Promise() const { return deferred_.Promise(); }

 protected:
  void ExecuteImpl() override {
    ScopedDpiAwareness dpi_guard;
    // 官方 0x180045020：仅挂线程 DPI 上下文后直接进入提取链（无并发闸门、无 g_shutting_down 判定）；
    // 0x18004465b 在链内 CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED) 并与 CoUninitialize 严格配对。
    ScopedComInit com(COINIT_APARTMENTTHREADED);
    if (!com.Succeeded()) return;

    // 1. 打包应用 AUMID（TryGetPackagedAumid → SHGetPropertyStoreForWindow）：首选窗口须属该 pid；
    //    仍为空时只取 EnumVisibleAppWindows(pid) 的首窗再试一次
    //    （官方 0x18004469c / 0x1800447f1，不遍历全部窗口）。
    std::wstring aumid;
    if (preferred_hwnd_) {
      DWORD owner = 0;
      GetWindowThreadProcessId(preferred_hwnd_, &owner);
      if (owner == pid_) {
        TryGetPackagedAumid(preferred_hwnd_, &aumid);
      }
    }
    if (aumid.empty()) {
      const std::vector<HWND> windows = EnumVisibleAppWindows(pid_);
      if (!windows.empty()) {
        TryGetPackagedAumid(windows.front(), &aumid);
      }
    }

    // 2. 解析名单路选择（官方 0x18004483e–0x180044c6a）：有 AUMID → shell:AppsFolder\<AUMID>；
    //    否则映像路径为空 → 无图标；否则以 applicationframehost.exe 结尾（UWP 壳宿主，未解析出 AUMID）
    //    → 无图标；否则 → 小写映像路径。全程仅此一次 SHCreateItemFromParsingName，无任何回退链。
    //
    //    修复依据（W12 复核重大项）：此前非 UWP 分支先走 WM_GETICON / GCLP_HICON → DrawIconEx → WIC，
    //    官方并无此链路——官方 x64 PE 导入表无任何 DrawIcon*；全映像 GetClassLongPtrW 仅 1 处
    //    （0x1800157bb，GCL_STYLE）；SendMessageTimeoutW 的 4 处调用均为 WM_GETTEXTLENGTH；
    //    该分支还会让窗口大图标（如资源管理器窗口的文件夹图标）覆盖 exe 图标，破坏 S6 像素逐值对齐。
    std::wstring lower_path = ProcessImagePathK32(pid_);
    for (wchar_t& ch : lower_path) {
      ch = static_cast<wchar_t>(std::towlower(static_cast<wint_t>(ch)));
    }

    std::wstring parsing_name;
    if (!aumid.empty()) {
      parsing_name = L"shell:AppsFolder\\";
      parsing_name += aumid;
    } else if (lower_path.empty()) {
      return;
    } else if (EndsWithApplicationFrameHost(lower_path)) {
      return;
    } else {
      parsing_name = lower_path;
    }

    // 3. SHCreateItemFromParsingName → IShellItemImageFactory::GetImage({32,32}, ICONONLY|BIGGERSIZEOK)
    //    → CreateBitmapFromHBITMAP(WICBitmapUseAlpha) + WriteSource → PNG（<= 0x6000）→ Base64
    base64_ = ExtractShellItemIconBase64(parsing_name);
  }

  void OnOK() override {
    Napi::Env env = Env();
    if (base64_.empty()) {
      deferred_.Resolve(env.Null());
    } else {
      deferred_.Resolve(Napi::String::New(env, base64_));
    }
  }

  void OnError(const Napi::Error&) override { deferred_.Resolve(Env().Null()); }

 private:
  Napi::Promise::Deferred deferred_;
  DWORD pid_ = 0;
  HWND preferred_hwnd_ = nullptr;
  std::string base64_;
};

}  // namespace

// ============================================================================
// 跨 TU 公共导出辅助函数
// ============================================================================

std::vector<uint8_t> EncodePng(const uint8_t* bgra, size_t width, size_t height, size_t stride) {
  // W12：仅走 WIC PNG 编码，彻底删除旧存储块 PNG 回退；失败返空由调用方映射 "encode_failed"。
  auto wic = EncodePngWic(bgra, width, height, stride);
  if (wic && !wic->empty()) return std::move(*wic);
  return {};
}

Napi::Value PngBuffer(Napi::Env env, const std::vector<uint8_t>& png) {
  return Napi::Buffer<uint8_t>::Copy(env, png.data(), png.size());
}

// ============================================================================
// 8 个 N-API 导出回调
// ============================================================================

Napi::Value CaptureWindowImage(const Napi::CallbackInfo& info) {
  // W12 蓝图未纳入该历史同步导出（官方 0x1800467d0 对无效句柄返回 null），保持返 null。
  return info.Env().Null();
}

Napi::Value CaptureMonitorPngAsync(const Napi::CallbackInfo& info) {
  // 对齐官方 0x18006fec0：expectedBounds 须为合法 [x,y,w,h]，失败返 Promise<{ok:false,error:"invalid_target"}>
  Napi::Env env = info.Env();
  RECT expected_bounds{};
  if (info.Length() < 1 || !ParseBoundsTuple(info[0], &expected_bounds)) {
    return ResolveCaptureFailure(env, WgcCaptureError::kInvalidTarget);
  }
  auto* worker = ScreenCaptureWorker::ForMonitor(env, expected_bounds);
  if (!worker) return ResolveCaptureFailure(env, WgcCaptureError::kUnavailable);
  auto promise = worker->Promise();
  worker->Queue();
  return promise;
}

Napi::Value CaptureWindowPngVerifiedAsync(const Napi::CallbackInfo& info) {
  // 对齐官方 0x180070060：(windowId, pid, expectedCanonicalBundleId, expectedBounds?)
  Napi::Env env = info.Env();
  if (info.Length() < 3) {
    return ResolveCaptureFailure(env, WgcCaptureError::kInvalidTarget);
  }

  uint64_t window_id = 0;
  uint64_t pid_u64 = 0;
  if (!ReadBoundedPositiveInt(info[0], kMaxSafeInt, &window_id) ||
      !ReadBoundedPositiveInt(info[1], kMaxUint32, &pid_u64) || !IsStr(info[2])) {
    return ResolveCaptureFailure(env, WgcCaptureError::kInvalidTarget);
  }
  const std::string bundle_utf8 = info[2].As<Napi::String>().Utf8Value();
  if (bundle_utf8.empty()) {
    return ResolveCaptureFailure(env, WgcCaptureError::kInvalidTarget);
  }

  RECT expected_bounds{};
  bool has_expected_bounds = false;
  if (info.Length() >= 4 && !info[3].IsUndefined() && !info[3].IsNull()) {
    if (!ParseBoundsTuple(info[3], &expected_bounds)) {
      return ResolveCaptureFailure(env, WgcCaptureError::kInvalidTarget);
    }
    has_expected_bounds = true;
  }

  auto* worker = ScreenCaptureWorker::ForWindow(
      env, window_id, static_cast<DWORD>(pid_u64), Widen(bundle_utf8), expected_bounds,
      has_expected_bounds);
  if (!worker) return ResolveCaptureFailure(env, WgcCaptureError::kUnavailable);
  auto promise = worker->Promise();
  worker->Queue();
  return promise;
}

Napi::Value CaptureWindowPngCompositeAsync(const Napi::CallbackInfo& info) {
  // 对齐官方 0x1800703d0：严格同步参数校验，任何字段缺失/越界/popups>64 均返
  // Promise.resolve({ok:false, error:"invalid_target"})。
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !info[0].IsObject()) {
    return ResolveCaptureFailure(env, WgcCaptureError::kInvalidTarget);
  }

  Napi::Object payload = info[0].As<Napi::Object>();
  Napi::Value root_v = payload.Get("root");
  Napi::Value popups_v = payload.Get("popups");
  if (!root_v.IsObject() || !popups_v.IsArray()) {
    return ResolveCaptureFailure(env, WgcCaptureError::kInvalidTarget);
  }

  Napi::Object root = root_v.As<Napi::Object>();
  uint64_t root_wid = 0;
  uint64_t root_pid_u64 = 0;
  Napi::Value bundle_v = root.Get("expectedCanonicalBundleId");
  RECT root_bounds{};
  if (!ReadBoundedPositiveInt(root.Get("windowId"), kMaxSafeInt, &root_wid) ||
      !ReadBoundedPositiveInt(root.Get("pid"), kMaxUint32, &root_pid_u64) || !IsStr(bundle_v) ||
      !ParseBoundsTuple(root.Get("expectedBounds"), &root_bounds)) {
    return ResolveCaptureFailure(env, WgcCaptureError::kInvalidTarget);
  }
  const std::string root_bundle_utf8 = bundle_v.As<Napi::String>().Utf8Value();
  if (root_bundle_utf8.empty()) {
    return ResolveCaptureFailure(env, WgcCaptureError::kInvalidTarget);
  }

  Napi::Array popups_arr = popups_v.As<Napi::Array>();
  const uint32_t popup_count = popups_arr.Length();
  if (popup_count > kMaxCompositePopups) {
    return ResolveCaptureFailure(env, WgcCaptureError::kInvalidTarget);
  }

  std::vector<CompositePopupSpec> popups;
  popups.reserve(popup_count);
  for (uint32_t i = 0; i < popup_count; ++i) {
    Napi::Value pv = popups_arr.Get(i);
    if (!pv.IsObject()) {
      return ResolveCaptureFailure(env, WgcCaptureError::kInvalidTarget);
    }
    Napi::Object po = pv.As<Napi::Object>();
    uint64_t p_wid = 0;
    uint64_t p_pid_u64 = 0;
    RECT p_bounds{};
    if (!ReadBoundedPositiveInt(po.Get("windowId"), kMaxSafeInt, &p_wid) ||
        !ReadBoundedPositiveInt(po.Get("pid"), kMaxUint32, &p_pid_u64) ||
        !ParseBoundsTuple(po.Get("expectedBounds"), &p_bounds)) {
      return ResolveCaptureFailure(env, WgcCaptureError::kInvalidTarget);
    }
    popups.push_back({p_wid, static_cast<DWORD>(p_pid_u64), p_bounds});
  }

  auto* worker = new (std::nothrow) ScreenCaptureCompositeWorker(
      env, root_wid, static_cast<DWORD>(root_pid_u64), Widen(root_bundle_utf8), root_bounds,
      std::move(popups));
  if (!worker) return ResolveCaptureFailure(env, WgcCaptureError::kUnavailable);
  auto promise = worker->Promise();
  worker->Queue();
  return promise;
}

Napi::Value IsScreenCaptureSupported(const Napi::CallbackInfo& info) {
  // 对齐官方 0x18006fe00：直返 IsWgcCaptureRuntimeReady()
  return Napi::Boolean::New(info.Env(), IsWgcCaptureRuntimeReady());
}

Napi::Value ScreenCaptureStatus(const Napi::CallbackInfo& info) {
  // 对齐官方 0x18001d170：就绪 → "granted"；否则 g_startup_ok ? "unknown" : "denied"
  Napi::Env env = info.Env();
  if (IsWgcCaptureRuntimeReady()) {
    return Napi::String::New(env, "granted");
  }
  return Napi::String::New(env,
                           g_startup_ok.load(std::memory_order_acquire) ? "unknown" : "denied");
}

Napi::Value ScreenCaptureProbeWindows(const Napi::CallbackInfo& info) {
  // 对齐官方 0x1800228c0：
  // 1) 线程 DPI 感知作用域（scope=="thread" 时生效）；
  // 2) 枚举全部可见、非 cloaked、非最小化顶层窗口（不过滤 WS_EX_TOOLWINDOW，以覆盖浮层/popup）；
  // 3) 校验 TryGetValidWindowRect 且 0 < w,h <= 32768；
  // 4) 空 title/ownerBundleId/ownerName 输出 null；layer 按 WS_EX_TOPMOST 输出 1/0；
  //    acceptsLeftMouseDown 按 (ex & (WS_EX_LAYERED|WS_EX_TRANSPARENT)) != (WS_EX_LAYERED|WS_EX_TRANSPARENT)；
  //    onScreen 固定输出 true。
  ScopedDpiAwareness dpi_guard;
  Napi::Env env = info.Env();

  std::vector<HWND> all_windows;
  EnumWindows(
      [](HWND hwnd, LPARAM lp) -> BOOL {
        if (hwnd) reinterpret_cast<std::vector<HWND>*>(lp)->push_back(hwnd);
        return TRUE;
      },
      reinterpret_cast<LPARAM>(&all_windows));

  DWORD fg_pid = 0;
  if (HWND fg = GetForegroundWindow()) {
    GetWindowThreadProcessId(fg, &fg_pid);
  }

  constexpr LONG_PTR kClickThroughMask = WS_EX_LAYERED | WS_EX_TRANSPARENT;

  auto arr = Napi::Array::New(env);
  uint32_t out_idx = 0;
  for (HWND hwnd : all_windows) {
    if (!IsWindowVisible(hwnd)) continue;
    int cloaked = 0;
    if (SUCCEEDED(DynamicDwmGetWindowAttribute(hwnd, kDwmwaCloaked, &cloaked, sizeof(cloaked))) &&
        cloaked != 0) {
      continue;
    }
    if (IsIconic(hwnd)) continue;

    DWORD pid = 0;
    GetWindowThreadProcessId(hwnd, &pid);
    if (pid == 0) continue;

    RECT r{};
    if (!TryGetValidWindowRect(hwnd, &r)) continue;
    const LONG w = r.right - r.left;
    const LONG h = r.bottom - r.top;
    if (w <= 0 || h <= 0 || w > kMaxProbeWindowDimension || h > kMaxProbeWindowDimension) {
      continue;
    }

    const std::wstring exe_path = ProcessImagePathK32(pid);
    const std::string owner_bundle = Narrow(exe_path);
    const std::wstring title_w = WindowTextOf(hwnd);
    const std::string title = Narrow(title_w);
    const LONG_PTR ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);

    // 官方 0x180022f92..0x18002306c 与 0x18002330e..0x18002336d 均读取同一栈槽 [rbp+0x110]（窗口标题）：
    // ownerName 与 title 同源，无标题窗输出 null，有标题窗输出窗口标题；不得使用 ExeShortName(exe_path)
    // （W12+W13 第 3 轮真机 win97 与 S7-status-probe 双架构实证）。
    auto obj = Napi::Object::New(env);
    obj.Set("windowId",
            Napi::Number::New(env, static_cast<double>(reinterpret_cast<uintptr_t>(hwnd))));
    obj.Set("ownerPid", Napi::Number::New(env, static_cast<double>(pid)));
    obj.Set("layer", Napi::Number::New(env, (ex_style & WS_EX_TOPMOST) != 0 ? 1.0 : 0.0));
    obj.Set("ownerBundleId",
            owner_bundle.empty() ? env.Null() : Napi::String::New(env, owner_bundle));
    obj.Set("ownerName", title.empty() ? env.Null() : Napi::String::New(env, title));
    obj.Set("ownerActive", Napi::Boolean::New(env, fg_pid != 0 && pid == fg_pid));
    obj.Set("acceptsLeftMouseDown",
            Napi::Boolean::New(env, (ex_style & kClickThroughMask) != kClickThroughMask));
    obj.Set("title", title.empty() ? env.Null() : Napi::String::New(env, title));
    obj.Set("bounds", BoundsObject(env, r.left, r.top, w, h));
    obj.Set("onScreen", Napi::Boolean::New(env, true));
    arr.Set(out_idx++, obj);
  }
  return arr;
}

Napi::Value ApplicationIconPngAsync(const Napi::CallbackInfo& info) {
  // 对齐官方 0x1800451d0：
  //  · argc < 1 或 typeof(arg0) !== "number" → 同步 null；
  //  · pid：有限、> 0、floor(pid) == pid，无上界，随后按 cvttsd2si → int64 → DWORD 截断
  //    （越界 double 取整型不定值 INT64_MIN），非法 → 同步 null；
  //  · arg1（首选窗口句柄）为 number 时：有限、0 < h <= 2^32，直接 cvttsd2si 截断（无整数性校验），
  //    否则 hwnd = 0；非 number 一律 hwnd = 0。
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !info[0].IsNumber()) {
    return env.Null();
  }
  const double pid_raw = info[0].As<Napi::Number>().DoubleValue();
  if (!std::isfinite(pid_raw) || pid_raw <= 0.0 || std::floor(pid_raw) != pid_raw) {
    return env.Null();
  }
  const int64_t pid_i64 = pid_raw < 9223372036854775808.0
                              ? static_cast<int64_t>(pid_raw)
                              : static_cast<int64_t>(-0x7fffffffffffffffLL - 1);
  const DWORD pid = static_cast<DWORD>(pid_i64);

  HWND preferred_hwnd = nullptr;
  if (info.Length() >= 2 && info[1].IsNumber()) {
    const double hwnd_raw = info[1].As<Napi::Number>().DoubleValue();
    if (std::isfinite(hwnd_raw) && hwnd_raw > 0.0 && hwnd_raw <= kTwoPow64) {
      // 官方 0x18004539b–0x1800453c7：cvttsd2si 之前先按 2^63 调整（与 ax_win_uia.cc 的 CheckedDoubleToHandle 同形；
      // 2^64 这一点官方得 0x8000000000000000，直接转 uint64_t 得不到同一个位模式）。
      int64_t adjust = 0;
      double v = hwnd_raw;
      if (v >= kTwoPow63) {
        v -= kTwoPow63;
        if (v < kTwoPow63) adjust = static_cast<int64_t>(0x8000000000000000ULL);
      }
      const int64_t base = (v >= -kTwoPow63 && v < kTwoPow63)
                               ? static_cast<int64_t>(v)
                               : static_cast<int64_t>(0x8000000000000000ULL);
      preferred_hwnd = reinterpret_cast<HWND>(static_cast<uintptr_t>(static_cast<uint64_t>(base + adjust)));
    }
  }

  auto* worker = new (std::nothrow) ApplicationIconWorker(env, pid, preferred_hwnd);
  if (!worker) return env.Null();
  auto promise = worker->Promise();
  worker->Queue();
  return promise;
}

}  // namespace ax_win
