// screen_capture_win.cc —— WinRT Graphics.Capture 截图、WIC PNG 编码、复合截图与图标提取

#include "ax_win_shared.h"

#include <d3d11.h>
#include <dxgi1_2.h>
#include <shellapi.h>
#include <wincodec.h>

#include <winrt/Windows.Foundation.h>
#include <winrt/Windows.Graphics.Capture.h>
#include <winrt/Windows.Graphics.DirectX.Direct3D11.h>
#include <winrt/Windows.Graphics.DirectX.h>
#include <Windows.Graphics.Capture.Interop.h>
#include <Windows.Graphics.DirectX.Direct3D11.Interop.h>

#include <cstring>
#include <cwchar>

namespace ax_win {

namespace {

uint32_t Crc32Update(uint32_t crc, const uint8_t* data, size_t len) {
  static uint32_t table[256];
  static bool init = false;
  if (!init) {
    for (uint32_t n = 0; n < 256; n++) {
      uint32_t c = n;
      for (int k = 0; k < 8; k++) c = (c & 1) ? 0xEDB88320u ^ (c >> 1) : c >> 1;
      table[n] = c;
    }
    init = true;
  }
  crc ^= 0xFFFFFFFFu;
  for (size_t i = 0; i < len; i++) crc = table[(crc ^ data[i]) & 0xFF] ^ (crc >> 8);
  return crc ^ 0xFFFFFFFFu;
}

void Be32(uint8_t* p, uint32_t v) {
  p[0] = static_cast<uint8_t>(v >> 24);
  p[1] = static_cast<uint8_t>(v >> 16);
  p[2] = static_cast<uint8_t>(v >> 8);
  p[3] = static_cast<uint8_t>(v);
}

uint32_t Adler32(const uint8_t* data, size_t len) {
  uint32_t a = 1;
  uint32_t b = 0;
  for (size_t i = 0; i < len; i++) {
    a = (a + data[i]) % 65521;
    b = (b + a) % 65521;
  }
  return (b << 16) | a;
}

std::optional<std::vector<uint8_t>> EncodePngWic(const uint8_t* bgra, size_t width, size_t height,
                                                 size_t stride) {
  if (!bgra || width == 0 || height == 0 || width > 16384 || height > 16384) return std::nullopt;
  IWICImagingFactory* factory = nullptr;
  HRESULT hr = CoCreateInstance(CLSID_WICImagingFactory, nullptr, CLSCTX_INPROC_SERVER,
                                IID_PPV_ARGS(&factory));
  if (hr == CO_E_NOTINITIALIZED) {
    (void)CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    hr = CoCreateInstance(CLSID_WICImagingFactory, nullptr, CLSCTX_INPROC_SERVER,
                          IID_PPV_ARGS(&factory));
  }
  if (FAILED(hr) || !factory) return std::nullopt;

  IStream* stream = nullptr;
  IWICBitmapEncoder* encoder = nullptr;
  IWICBitmapFrameEncode* frame = nullptr;
  std::optional<std::vector<uint8_t>> result;
  do {
    if (FAILED(CreateStreamOnHGlobal(nullptr, TRUE, &stream)) || !stream) break;
    if (FAILED(factory->CreateEncoder(GUID_ContainerFormatPng, nullptr, &encoder)) || !encoder) {
      break;
    }
    if (FAILED(encoder->Initialize(stream, WICBitmapEncoderNoCache))) break;
    if (FAILED(encoder->CreateNewFrame(&frame, nullptr)) || !frame) break;
    if (FAILED(frame->Initialize(nullptr))) break;
    if (FAILED(frame->SetSize(static_cast<UINT>(width), static_cast<UINT>(height)))) break;
    WICPixelFormatGUID pf = GUID_WICPixelFormat32bppBGRA;
    if (FAILED(frame->SetPixelFormat(&pf))) break;
    if (!IsEqualGUID(pf, GUID_WICPixelFormat32bppBGRA)) break;
    if (FAILED(frame->WritePixels(static_cast<UINT>(height), static_cast<UINT>(stride),
                                  static_cast<UINT>(stride * height),
                                  const_cast<BYTE*>(bgra)))) {
      break;
    }
    if (FAILED(frame->Commit())) break;
    if (FAILED(encoder->Commit())) break;
    HGLOBAL hg = nullptr;
    if (FAILED(GetHGlobalFromStream(stream, &hg)) || !hg) break;
    STATSTG st{};
    SIZE_T sz = SUCCEEDED(stream->Stat(&st, STATFLAG_NONAME))
                    ? static_cast<SIZE_T>(st.cbSize.QuadPart)
                    : GlobalSize(hg);
    if (sz > 8) {
      if (const auto* ptr = static_cast<const uint8_t*>(GlobalLock(hg))) {
        result.emplace(ptr, ptr + sz);
        GlobalUnlock(hg);
      }
    }
  } while (false);

  if (frame) frame->Release();
  if (encoder) encoder->Release();
  if (stream) stream->Release();
  factory->Release();
  return result;
}

bool g_winrt_ready = false;

bool EnsureWinrtApartment() {
  if (!g_winrt_ready) {
    try {
      winrt::init_apartment(winrt::apartment_type::single_threaded);
      g_winrt_ready = true;
    } catch (const winrt::hresult_error& e) {
      // Electron / UIA 已在主线程初始化 COM apartment 时抛 RPC_E_CHANGED_MODE，
      // 当前线程已有合法套间，WGC 可直接工作。
      g_winrt_ready = (static_cast<HRESULT>(e.code()) == RPC_E_CHANGED_MODE);
    } catch (...) {
      g_winrt_ready = false;
    }
  }
  return g_winrt_ready;
}

std::optional<std::vector<uint8_t>> CaptureViaGraphicsCapture(HWND hwnd, HMONITOR mon) {
  using namespace winrt::Windows::Graphics::Capture;
  using namespace winrt::Windows::Graphics::DirectX::Direct3D11;
  using namespace winrt::Windows::Graphics::DirectX;
  try {
    if (!EnsureWinrtApartment()) return std::nullopt;
    auto interop =
        winrt::get_activation_factory<GraphicsCaptureItem, IGraphicsCaptureItemInterop>();
    GraphicsCaptureItem item{nullptr};
    if (hwnd) {
      winrt::check_hresult(
          interop->CreateForWindow(hwnd, winrt::guid_of<GraphicsCaptureItem>(), winrt::put_abi(item)));
    } else {
      winrt::check_hresult(interop->CreateForMonitor(mon, winrt::guid_of<GraphicsCaptureItem>(),
                                                     winrt::put_abi(item)));
    }

    ID3D11Device* d3d_raw = nullptr;
    UINT flags = D3D11_CREATE_DEVICE_BGRA_SUPPORT;
    if (FAILED(D3D11CreateDevice(nullptr, D3D_DRIVER_TYPE_HARDWARE, nullptr, flags, nullptr, 0,
                                 D3D11_SDK_VERSION, &d3d_raw, nullptr, nullptr))) {
      if (FAILED(D3D11CreateDevice(nullptr, D3D_DRIVER_TYPE_WARP, nullptr, flags, nullptr, 0,
                                   D3D11_SDK_VERSION, &d3d_raw, nullptr, nullptr))) {
        return std::nullopt;
      }
    }
    winrt::com_ptr<ID3D11Device> device;
    device.attach(d3d_raw);
    winrt::com_ptr<IDXGIDevice> dxgi;
    winrt::check_hresult(device->QueryInterface(dxgi.put()));
    winrt::com_ptr<IInspectable> inspect;
    winrt::check_hresult(CreateDirect3D11DeviceFromDXGIDevice(dxgi.get(), inspect.put()));
    IDirect3DDevice winrt_device = inspect.as<IDirect3DDevice>();

    auto size = item.Size();
    Direct3D11CaptureFramePool pool = Direct3D11CaptureFramePool::Create(
        winrt_device, DirectXPixelFormat::B8G8R8A8UIntNormalized, 1, size);
    auto session = pool.CreateCaptureSession(item);
    session.StartCapture();

    Direct3D11CaptureFrame frame{nullptr};
    for (int i = 0; i < 40 && !frame; i++) {
      frame = pool.TryGetNextFrame();
      if (!frame) Sleep(15);
    }
    if (!frame) {
      pool.Close();
      return std::nullopt;
    }

    auto surface = frame.Surface();
    winrt::com_ptr<ID3D11Texture2D> tex;
    {
      auto access =
          surface.as<::Windows::Graphics::DirectX::Direct3D11::IDirect3DDxgiInterfaceAccess>();
      winrt::check_hresult(
          access->GetInterface(__uuidof(ID3D11Texture2D), reinterpret_cast<void**>(tex.put())));
    }
    D3D11_TEXTURE2D_DESC desc{};
    tex->GetDesc(&desc);
    ID3D11DeviceContext* ctx = nullptr;
    device->GetImmediateContext(&ctx);
    D3D11_TEXTURE2D_DESC staging = desc;
    staging.Usage = D3D11_USAGE_STAGING;
    staging.BindFlags = 0;
    staging.CPUAccessFlags = D3D11_CPU_ACCESS_READ;
    staging.MiscFlags = 0;
    ID3D11Texture2D* cpu_tex = nullptr;
    if (FAILED(device->CreateTexture2D(&staging, nullptr, &cpu_tex))) {
      ctx->Release();
      pool.Close();
      return std::nullopt;
    }
    ctx->CopyResource(cpu_tex, tex.get());
    D3D11_MAPPED_SUBRESOURCE mapped{};
    if (FAILED(ctx->Map(cpu_tex, 0, D3D11_MAP_READ, 0, &mapped))) {
      cpu_tex->Release();
      ctx->Release();
      pool.Close();
      return std::nullopt;
    }
    auto png = EncodePng(static_cast<const uint8_t*>(mapped.pData), desc.Width, desc.Height,
                         mapped.RowPitch);
    ctx->Unmap(cpu_tex, 0);
    cpu_tex->Release();
    ctx->Release();
    pool.Close();
    return png;
  } catch (...) {
    return std::nullopt;
  }
}

std::string Base64Encode(const std::vector<uint8_t>& data) {
  static const char kTbl[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  std::string out;
  out.reserve(((data.size() + 2) / 3) * 4);
  size_t i = 0;
  while (i + 3 <= data.size()) {
    uint32_t v = (static_cast<uint32_t>(data[i]) << 16) |
                 (static_cast<uint32_t>(data[i + 1]) << 8) | data[i + 2];
    out.push_back(kTbl[(v >> 18) & 63]);
    out.push_back(kTbl[(v >> 12) & 63]);
    out.push_back(kTbl[(v >> 6) & 63]);
    out.push_back(kTbl[v & 63]);
    i += 3;
  }
  if (i < data.size()) {
    uint32_t v = static_cast<uint32_t>(data[i]) << 16;
    if (i + 1 < data.size()) v |= static_cast<uint32_t>(data[i + 1]) << 8;
    out.push_back(kTbl[(v >> 18) & 63]);
    out.push_back(kTbl[(v >> 12) & 63]);
    out.push_back(i + 1 < data.size() ? kTbl[(v >> 6) & 63] : '=');
    out.push_back('=');
  }
  return out;
}

std::optional<std::string> ExtractIconBase64Png(DWORD pid, HWND preferredHwnd) {
  HICON hicon = nullptr;
  bool owned = false;
  HWND hwnd = (preferredHwnd && IsWindow(preferredHwnd)) ? preferredHwnd : nullptr;
  if (!hwnd) {
    auto wins = EnumTopWindows(false);
    for (const auto& w : wins) {
      if (w.pid == pid) {
        hwnd = w.hwnd;
        break;
      }
    }
  }
  if (hwnd) {
    DWORD_PTR res = 0;
    if (SendMessageTimeoutW(hwnd, WM_GETICON, ICON_BIG, 0, SMTO_ABORTIFHUNG, 100, &res) && res) {
      hicon = reinterpret_cast<HICON>(res);
    }
    if (!hicon &&
        SendMessageTimeoutW(hwnd, WM_GETICON, ICON_SMALL2, 0, SMTO_ABORTIFHUNG, 100, &res) && res) {
      hicon = reinterpret_cast<HICON>(res);
    }
    if (!hicon) hicon = reinterpret_cast<HICON>(GetClassLongPtrW(hwnd, GCLP_HICON));
    if (!hicon) hicon = reinterpret_cast<HICON>(GetClassLongPtrW(hwnd, GCLP_HICONSM));
  }
  if (!hicon) {
    std::wstring exe = QueryProcessImagePath(pid);
    if (!exe.empty()) {
      SHFILEINFOW sfi{};
      if (SHGetFileInfoW(exe.c_str(), 0, &sfi, sizeof(sfi), SHGFI_ICON | SHGFI_LARGEICON) &&
          sfi.hIcon) {
        hicon = sfi.hIcon;
        owned = true;
      }
    }
  }
  if (!hicon) return std::nullopt;

  constexpr int kSize = 32;
  BITMAPINFO bmi{};
  bmi.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
  bmi.bmiHeader.biWidth = kSize;
  bmi.bmiHeader.biHeight = -kSize;
  bmi.bmiHeader.biPlanes = 1;
  bmi.bmiHeader.biBitCount = 32;
  bmi.bmiHeader.biCompression = BI_RGB;

  void* bits = nullptr;
  HDC screenDc = GetDC(nullptr);
  HDC memDc = CreateCompatibleDC(screenDc);
  HBITMAP dib = CreateDIBSection(memDc, &bmi, DIB_RGB_COLORS, &bits, nullptr, 0);
  std::optional<std::string> encoded;
  if (dib && bits) {
    std::memset(bits, 0, static_cast<size_t>(kSize) * kSize * 4);
    HGDIOBJ oldBmp = SelectObject(memDc, dib);
    if (DrawIconEx(memDc, 0, 0, hicon, kSize, kSize, 0, nullptr, DI_NORMAL)) {
      auto* px = static_cast<uint8_t*>(bits);
      bool anyAlpha = false;
      for (int i = 0; i < kSize * kSize; i++) {
        if (px[i * 4 + 3] != 0) {
          anyAlpha = true;
          break;
        }
      }
      if (!anyAlpha) {
        for (int i = 0; i < kSize * kSize; i++) {
          if (px[i * 4] | px[i * 4 + 1] | px[i * 4 + 2]) px[i * 4 + 3] = 255;
        }
      }
      auto png = EncodePng(px, kSize, kSize, static_cast<size_t>(kSize) * 4);
      encoded = Base64Encode(png);
    }
    SelectObject(memDc, oldBmp);
  }
  if (dib) DeleteObject(dib);
  if (memDc) DeleteDC(memDc);
  if (screenDc) ReleaseDC(nullptr, screenDc);
  if (owned) DestroyIcon(hicon);
  return encoded;
}

Napi::Object CaptureFailureObj(Napi::Env env, const char* code) {
  auto err = Napi::Object::New(env);
  err.Set("ok", Napi::Boolean::New(env, false));
  err.Set("error", Napi::String::New(env, code));
  return err;
}

bool ParseBoundsTuple(Napi::Value val, LONG out[4]) {
  if (!val.IsArray()) return false;
  auto arr = val.As<Napi::Array>();
  if (arr.Length() != 4) return false;
  for (uint32_t i = 0; i < 4; i++) {
    Napi::Value v = arr.Get(i);
    if (!IsNum(v)) return false;
    double d = v.As<Napi::Number>().DoubleValue();
    if (!std::isfinite(d)) return false;
    out[i] = static_cast<LONG>(std::llround(d));
  }
  return out[2] > 0 && out[3] > 0;
}

Napi::Object CaptureSuccessObj(Napi::Env env, const std::vector<uint8_t>& png, LONG bx, LONG by,
                               LONG bw, LONG bh) {
  uint32_t pw = static_cast<uint32_t>(bw);
  uint32_t ph = static_cast<uint32_t>(bh);
  if (png.size() >= 24) {
    pw = (static_cast<uint32_t>(png[16]) << 24) | (static_cast<uint32_t>(png[17]) << 16) |
         (static_cast<uint32_t>(png[18]) << 8) | png[19];
    ph = (static_cast<uint32_t>(png[20]) << 24) | (static_cast<uint32_t>(png[21]) << 16) |
         (static_cast<uint32_t>(png[22]) << 8) | png[23];
  }
  auto ok = Napi::Object::New(env);
  ok.Set("ok", Napi::Boolean::New(env, true));
  ok.Set("format", Napi::String::New(env, "png"));
  ok.Set("data", PngBuffer(env, png));
  ok.Set("width", Napi::Number::New(env, static_cast<double>(pw)));
  ok.Set("height", Napi::Number::New(env, static_cast<double>(ph)));
  ok.Set("bounds", BoundsArray(env, bx, by, bw, bh));
  return ok;
}

}  // namespace

// ============================================================================
// 跨 TU PNG 工具实现
// ============================================================================

std::vector<uint8_t> EncodePng(const uint8_t* bgra, size_t width, size_t height, size_t stride) {
  if (auto wic = EncodePngWic(bgra, width, height, stride); wic && !wic->empty()) return *wic;
  std::vector<uint8_t> raw;
  raw.reserve((width * 4 + 1) * height);
  for (size_t y = 0; y < height; y++) {
    raw.push_back(0);
    const uint8_t* row = bgra + y * stride;
    for (size_t x = 0; x < width; x++) {
      raw.push_back(row[x * 4 + 2]);
      raw.push_back(row[x * 4 + 1]);
      raw.push_back(row[x * 4 + 0]);
      raw.push_back(row[x * 4 + 3]);
    }
  }
  std::vector<uint8_t> z;
  z.push_back(0x78);
  z.push_back(0x01);
  size_t pos = 0;
  while (pos < raw.size()) {
    size_t chunk = raw.size() - pos > 65535 ? 65535 : raw.size() - pos;
    bool last = (pos + chunk) == raw.size();
    z.push_back(last ? 1 : 0);
    z.push_back(static_cast<uint8_t>(chunk & 0xFF));
    z.push_back(static_cast<uint8_t>(chunk >> 8));
    z.push_back(static_cast<uint8_t>(~chunk & 0xFF));
    z.push_back(static_cast<uint8_t>((~chunk >> 8) & 0xFF));
    z.insert(z.end(), raw.begin() + static_cast<std::ptrdiff_t>(pos),
             raw.begin() + static_cast<std::ptrdiff_t>(pos + chunk));
    pos += chunk;
  }
  uint32_t adler = Adler32(raw.data(), raw.size());
  uint8_t ad[4]{};
  Be32(ad, adler);
  z.insert(z.end(), ad, ad + 4);

  std::vector<uint8_t> out;
  const uint8_t sig[8] = {137, 80, 78, 71, 13, 10, 26, 10};
  out.insert(out.end(), sig, sig + 8);
  auto chunk = [&](const char* type, const std::vector<uint8_t>& data) {
    uint8_t len[4]{};
    Be32(len, static_cast<uint32_t>(data.size()));
    out.insert(out.end(), len, len + 4);
    std::vector<uint8_t> body(type, type + 4);
    body.insert(body.end(), data.begin(), data.end());
    out.insert(out.end(), body.begin(), body.begin() + 4);
    out.insert(out.end(), data.begin(), data.end());
    uint32_t crc = Crc32Update(0, body.data(), body.size());
    uint8_t cb[4]{};
    Be32(cb, crc);
    out.insert(out.end(), cb, cb + 4);
  };
  std::vector<uint8_t> ihdr(13, 0);
  Be32(ihdr.data(), static_cast<uint32_t>(width));
  Be32(ihdr.data() + 4, static_cast<uint32_t>(height));
  ihdr[8] = 8;
  ihdr[9] = 6;
  chunk("IHDR", ihdr);
  chunk("IDAT", z);
  chunk("IEND", {});
  return out;
}

Napi::Value PngBuffer(Napi::Env env, const std::vector<uint8_t>& png) {
  return Napi::Buffer<uint8_t>::Copy(env, png.data(), png.size());
}

// ============================================================================
// 8 个截屏与图标 N-API 导出实现
// ============================================================================

Napi::Value CaptureWindowImage(const Napi::CallbackInfo& info) {
  return info.Env().Null();
}

Napi::Value CaptureWindowPngVerifiedAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  auto deferred = Napi::Promise::Deferred::New(env);
  if (info.Length() < 3 || !IsNum(info[0]) || !IsNum(info[1]) || !IsStr(info[2])) {
    deferred.Resolve(CaptureFailureObj(env, "invalid_target"));
    return deferred.Promise();
  }
  double rawWid = info[0].As<Napi::Number>().DoubleValue();
  double rawPid = info[1].As<Napi::Number>().DoubleValue();
  std::wstring expectedBundle = Widen(info[2].As<Napi::String>().Utf8Value());
  if (!std::isfinite(rawWid) || rawWid <= 0.0 || !std::isfinite(rawPid) || rawPid <= 0.0 ||
      expectedBundle.empty()) {
    deferred.Resolve(CaptureFailureObj(env, "invalid_target"));
    return deferred.Promise();
  }
  HWND hwnd = reinterpret_cast<HWND>(static_cast<uintptr_t>(static_cast<int64_t>(rawWid)));
  DWORD wantPid = static_cast<DWORD>(rawPid);
  if (!hwnd || !IsWindow(hwnd) || !IsWindowVisible(hwnd) || IsIconic(hwnd)) {
    deferred.Resolve(CaptureFailureObj(env, "invalid_target"));
    return deferred.Promise();
  }
  DWORD actualPid = 0;
  GetWindowThreadProcessId(hwnd, &actualPid);
  std::wstring actualExe = QueryProcessImagePath(actualPid);
  if (actualPid != wantPid || actualExe.empty() ||
      _wcsicmp(actualExe.c_str(), expectedBundle.c_str()) != 0) {
    deferred.Resolve(CaptureFailureObj(env, "invalid_target"));
    return deferred.Promise();
  }
  RECT r = GetExtendedWindowRect(hwnd);
  LONG bw = r.right - r.left;
  LONG bh = r.bottom - r.top;
  if (bw <= 0 || bh <= 0) {
    deferred.Resolve(CaptureFailureObj(env, "invalid_target"));
    return deferred.Promise();
  }
  if (info.Length() >= 4 && !info[3].IsUndefined() && !info[3].IsNull()) {
    LONG exp[4]{};
    if (!ParseBoundsTuple(info[3], exp) || exp[0] != r.left || exp[1] != r.top || exp[2] != bw ||
        exp[3] != bh) {
      deferred.Resolve(CaptureFailureObj(env, "invalid_target"));
      return deferred.Promise();
    }
  }
  auto png = CaptureViaGraphicsCapture(hwnd, nullptr);
  if (!png || png->empty()) {
    deferred.Resolve(CaptureFailureObj(env, "invalid_target"));
    return deferred.Promise();
  }
  DWORD afterPid = 0;
  GetWindowThreadProcessId(hwnd, &afterPid);
  if (!IsWindow(hwnd) || afterPid != wantPid) {
    deferred.Resolve(CaptureFailureObj(env, "target_changed"));
    return deferred.Promise();
  }
  deferred.Resolve(CaptureSuccessObj(env, *png, r.left, r.top, bw, bh));
  return deferred.Promise();
}

Napi::Value CaptureMonitorPngAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  auto deferred = Napi::Promise::Deferred::New(env);
  LONG want[4]{};
  if (info.Length() < 1 || !ParseBoundsTuple(info[0], want)) {
    deferred.Resolve(CaptureFailureObj(env, "invalid_target"));
    return deferred.Promise();
  }
  struct MonCtx {
    LONG want[4];
    HMONITOR hit;
  } ctx{{want[0], want[1], want[2], want[3]}, nullptr};

  EnumDisplayMonitors(
      nullptr, nullptr,
      [](HMONITOR mon, HDC, LPRECT rect, LPARAM lp) -> BOOL {
        auto* c = reinterpret_cast<MonCtx*>(lp);
        if (rect->left == c->want[0] && rect->top == c->want[1] &&
            (rect->right - rect->left) == c->want[2] &&
            (rect->bottom - rect->top) == c->want[3]) {
          c->hit = mon;
          return FALSE;
        }
        return TRUE;
      },
      reinterpret_cast<LPARAM>(&ctx));

  if (!ctx.hit) {
    deferred.Resolve(CaptureFailureObj(env, "invalid_target"));
    return deferred.Promise();
  }
  auto png = CaptureViaGraphicsCapture(nullptr, ctx.hit);
  if (!png || png->empty()) {
    deferred.Resolve(CaptureFailureObj(env, "invalid_target"));
    return deferred.Promise();
  }
  deferred.Resolve(CaptureSuccessObj(env, *png, want[0], want[1], want[2], want[3]));
  return deferred.Promise();
}

Napi::Value CaptureWindowPngCompositeAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  auto deferred = Napi::Promise::Deferred::New(env);
  auto fail = [&]() { deferred.Resolve(CaptureFailureObj(env, "invalid_target")); };

  if (info.Length() < 1 || !info[0].IsObject()) {
    fail();
    return deferred.Promise();
  }
  Napi::Object payload = info[0].As<Napi::Object>();
  Napi::Value rootV = payload.Get("root");
  if (!rootV.IsObject()) {
    fail();
    return deferred.Promise();
  }
  Napi::Object root = rootV.As<Napi::Object>();
  Napi::Value widV = root.Get("windowId");
  if (!widV.IsNumber()) {
    fail();
    return deferred.Promise();
  }
  HWND hwnd = reinterpret_cast<HWND>(
      static_cast<uintptr_t>(static_cast<int64_t>(widV.As<Napi::Number>().DoubleValue())));
  if (!hwnd || !IsWindow(hwnd)) {
    fail();
    return deferred.Promise();
  }
  Napi::Value boundsV = root.Get("expectedBounds");
  bool boundsOk = false;
  if (boundsV.IsArray() && boundsV.As<Napi::Array>().Length() == 4) {
    auto arr = boundsV.As<Napi::Array>();
    bool allNum = true;
    double bv[4]{};
    for (uint32_t i = 0; i < 4; i++) {
      Napi::Value e = arr.Get(i);
      if (!e.IsNumber()) {
        allNum = false;
        break;
      }
      bv[i] = e.As<Napi::Number>().DoubleValue();
    }
    if (allNum) {
      RECT r = GetExtendedWindowRect(hwnd);
      boundsOk = bv[0] == r.left && bv[1] == r.top && bv[2] == (r.right - r.left) &&
                 bv[3] == (r.bottom - r.top);
    }
  }
  Napi::Value pidV = root.Get("pid");
  DWORD wantPid = pidV.IsNumber() ? static_cast<DWORD>(pidV.As<Napi::Number>().Uint32Value()) : 0;
  DWORD realPid = 0;
  GetWindowThreadProcessId(hwnd, &realPid);
  if (!boundsOk || (wantPid && realPid != wantPid)) {
    fail();
    return deferred.Promise();
  }
  auto png = CaptureViaGraphicsCapture(hwnd, nullptr);
  if (!png) {
    fail();
    return deferred.Promise();
  }

  RECT r = GetExtendedWindowRect(hwnd);
  auto obj = Napi::Object::New(env);
  obj.Set("ok", Napi::Boolean::New(env, true));
  obj.Set("format", Napi::String::New(env, "png"));
  obj.Set("data", PngBuffer(env, *png));
  obj.Set("width", Napi::Number::New(env, static_cast<double>(r.right - r.left)));
  obj.Set("height", Napi::Number::New(env, static_cast<double>(r.bottom - r.top)));
  obj.Set("bounds", BoundsArray(env, r.left, r.top, r.right - r.left, r.bottom - r.top));

  auto captured = Napi::Array::New(env, 1);
  auto rootEntry = Napi::Object::New(env);
  rootEntry.Set("window_id",
                Napi::Number::New(env, static_cast<double>(reinterpret_cast<uintptr_t>(hwnd))));
  rootEntry.Set("pid", Napi::Number::New(env, static_cast<double>(realPid)));
  rootEntry.Set("owner_bundle_id", Napi::String::New(env, Narrow(QueryProcessImagePath(realPid))));
  rootEntry.Set("bounds", BoundsArray(env, r.left, r.top, r.right - r.left, r.bottom - r.top));
  captured.Set(uint32_t{0}, rootEntry);

  obj.Set("captured", captured);
  obj.Set("gaps", Napi::Array::New(env, 0));
  deferred.Resolve(obj);
  return deferred.Promise();
}

Napi::Value IsScreenCaptureSupported(const Napi::CallbackInfo& info) {
  // W11 只接入启动态联动：启动失败（Session 0 / COM 套间冲突 / 非 default 桌面）时官方 WGC
  // 运行时同样不可就绪 → false。完整的 IsWgcCaptureRuntimeReady 门禁留 W12。
  Napi::Env env = info.Env();
  if (!g_startup_ok.load(std::memory_order_acquire)) return Napi::Boolean::New(env, false);
  return Napi::Boolean::New(env, info.Length() == 0);
}

Napi::Value ScreenCaptureStatus(const Napi::CallbackInfo& info) {
  // 官方 0x18001d170 三分支：WGC 就绪 → "granted"；未就绪时 g_startup_ok ? "unknown" : "denied"。
  // W11 仅落地启动态分支（Session 0 实证 "denied"），WGC 就绪判定留 W12。
  Napi::Env env = info.Env();
  if (!g_startup_ok.load(std::memory_order_acquire)) return Napi::String::New(env, "denied");
  return Napi::String::New(env, info.Length() == 0 ? "granted" : "unknown");
}

Napi::Value ScreenCaptureProbeWindows(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  auto windows = EnumTopWindows(true);
  DWORD fg_pid = 0;
  GetWindowThreadProcessId(GetForegroundWindow(), &fg_pid);
  auto arr = Napi::Array::New(env, windows.size());
  for (size_t i = 0; i < windows.size(); i++) {
    auto& w = windows[i];
    auto obj = Napi::Object::New(env);
    obj.Set("windowId",
            Napi::Number::New(env, static_cast<double>(reinterpret_cast<uintptr_t>(w.hwnd))));
    obj.Set("ownerPid", Napi::Number::New(env, static_cast<double>(w.pid)));
    obj.Set("layer", Napi::Number::New(env, 0));
    obj.Set("ownerBundleId", Napi::String::New(env, Narrow(w.exe_path)));
    obj.Set("ownerName", Napi::String::New(env, ExeShortName(w.exe_path)));
    obj.Set("ownerActive", Napi::Boolean::New(env, w.pid == fg_pid));
    LONG_PTR exStyle = GetWindowLongPtrW(w.hwnd, GWL_EXSTYLE);
    obj.Set("acceptsLeftMouseDown",
            Napi::Boolean::New(env, (exStyle & WS_EX_TRANSPARENT) == 0));
    obj.Set("title", Napi::String::New(env, Narrow(w.title)));
    obj.Set("bounds", BoundsObject(env, w.rect.left, w.rect.top, w.rect.right - w.rect.left,
                                   w.rect.bottom - w.rect.top));
    bool on_screen = w.rect.right > 0 && w.rect.bottom > 0 &&
                     w.rect.left < GetSystemMetrics(SM_CXSCREEN) &&
                     w.rect.top < GetSystemMetrics(SM_CYSCREEN);
    obj.Set("onScreen", Napi::Boolean::New(env, on_screen));
    arr.Set(static_cast<uint32_t>(i), obj);
  }
  return arr;
}

Napi::Value ApplicationIconPngAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  auto deferred = Napi::Promise::Deferred::New(env);
  if (info.Length() < 1 || !IsNum(info[0])) {
    deferred.Resolve(env.Null());
    return deferred.Promise();
  }
  double rawPid = info[0].As<Napi::Number>().DoubleValue();
  if (!std::isfinite(rawPid) || rawPid <= 0.0 || rawPid > 4294967295.0) {
    deferred.Resolve(env.Null());
    return deferred.Promise();
  }
  HWND preferredHwnd = nullptr;
  if (info.Length() >= 2 && IsNum(info[1])) {
    double rawHwnd = info[1].As<Napi::Number>().DoubleValue();
    if (std::isfinite(rawHwnd) && rawHwnd > 0.0) {
      preferredHwnd = reinterpret_cast<HWND>(static_cast<uintptr_t>(static_cast<int64_t>(rawHwnd)));
    }
  }
  auto b64 = ExtractIconBase64Png(static_cast<DWORD>(rawPid), preferredHwnd);
  if (!b64 || b64->empty()) {
    deferred.Resolve(env.Null());
  } else {
    deferred.Resolve(Napi::String::New(env, *b64));
  }
  return deferred.Promise();
}

}  // namespace ax_win
