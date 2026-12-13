// clipboard_win.cc —— 剪贴板读写与常驻 ProvidedPaste 延迟渲染引擎（5 路 SafeAsyncWorker，6 导出）
//
// 官方 4.0.0 x64 锚点（逐函数反汇编核对，注释给出地址以便二次校验）：
//   · ClipboardReadWorker   Execute 0x1800054f0 / OnOK 0x180005830 / OnError 0x180005870
//   · ClipboardWriteWorker  Execute 0x180005980 / OnOK 0x180005f50 / OnError 0x180005f90
//   · ProvidedPaste         WndProc 0x1800068f0 / Owner 线程 0x180006da0 / 同步派发 0x180006f30 /
//     多格式快照 0x1800074d0 / 逐项还原 0x1800077a0 / 还原快照 0x1800078a0 / 接管任务 0x180008370 /
//     等待读取 0x180009880 / 结果封套 0x180009d30

#include "ax_win_shared.h"

#include <algorithm>
#include <atomic>
#include <chrono>
#include <climits>
#include <cmath>
#include <condition_variable>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <functional>
#include <memory>
#include <mutex>
#include <string>
#include <unordered_map>
#include <utility>
#include <vector>

namespace ax_win {
namespace {

// ============================================================================
// 一、常量与 RAII（数值均取自官方 4.0.0 x64 反汇编）
// ============================================================================

// —— 剪贴板文本读写 ——
constexpr size_t kClipTextMaxUnits = 0x800000;     // 8 MiB（0x180005663 / 0x180005a06，按 UTF-16 码元计）
constexpr size_t kClipScanLimitUnits = 0x800001;   // NUL 扫描窗口 min(size/2, 0x800001)（0x18000562e）
constexpr int kClipOpenAttempts = 8;               // 0x180005591：OpenClipboard 最多 8 次尝试
constexpr DWORD kClipOpenRetrySleepMs = 10;        // 0x180005596：失败间歇 10ms
constexpr auto kClipLockTimeout = std::chrono::milliseconds(250);  // 0x180005549 / 0x1800059b

// —— ProvidedPaste ——
constexpr wchar_t kPasteOwnerClassName[] = L"ZCodeCuaProvidedPasteOwner";  // 0x1800ac1e8
constexpr wchar_t kHtmlFormatName[] = L"HTML Format";                      // 0x1800ac230
// CF_HTML 头模板（0x1800ac250）：4 个偏移均定宽 10 位；正文不包裹 <html><body>，
// 仅以 StartFragment / EndFragment 注释夹住 UTF-8 原文。
constexpr char kCfHtmlHeaderFmt[] =
    "Version:0.9\r\nStartHTML:%010d\r\nEndHTML:%010d\r\nStartFragment:%010d\r\nEndFragment:%010d\r\n";
constexpr char kCfHtmlStartFragment[] = "<!--StartFragment-->";  // 0x1800ac2a8（20 字节）
constexpr char kCfHtmlEndFragment[] = "<!--EndFragment-->";      // 0x1800ac2c0（18 字节）
constexpr size_t kCfHtmlStartFragmentBytes = sizeof(kCfHtmlStartFragment) - 1;
constexpr size_t kCfHtmlEndFragmentBytes = sizeof(kCfHtmlEndFragment) - 1;
constexpr size_t kPasteSnapshotMaxBytes = 0x4000000;  // 快照累计上限 64 MiB（0x18000759c / 0x180007685）
constexpr UINT kPwmOwnerDispatch = WM_APP + 0x401;    // Owner 线程同步派发消息（0x180007339，0x8401）
constexpr int kOwnerDispatchWaitMs = 5000;            // 线程就绪等待（0x1800070e6）与任务完成等待（0x180007351）
constexpr int kFinishBudgetMs = 2000;                 // FinishWorker 超时预算（0x18000ab3c：now + 2e9 ns）
constexpr int kAwaitDefaultTimeoutMs = 2000;          // 0x18000a4ca
constexpr int kAwaitMaxTimeoutMs = 30000;             // 0x18000a6ce：(uint32)(t - 1) > 29999 → 取默认
constexpr int kAwaitDefaultGraceMs = 400;             // 0x18000a579
constexpr int kAwaitMaxGraceMs = 2000;                // 0x18000a6dc：与 2000 做无符号比较
constexpr int kAwaitDefaultMinHoldMs = 1200;          // 0x18000a628
constexpr int kAwaitMaxMinHoldMs = 5000;              // 0x18000a6e8

// 关闭已打开的剪贴板：Execute 内任一路径返回或抛出都保证 CloseClipboard。
class ScopedClipboardClose {
 public:
  explicit ScopedClipboardClose(bool opened) noexcept : opened_(opened) {}
  ~ScopedClipboardClose() {
    if (opened_) CloseClipboard();
  }
  ScopedClipboardClose(const ScopedClipboardClose&) = delete;
  ScopedClipboardClose& operator=(const ScopedClipboardClose&) = delete;

 private:
  bool opened_;
};

// GlobalLock / GlobalUnlock 配对。
class ScopedGlobalLock {
 public:
  explicit ScopedGlobalLock(HANDLE handle) noexcept
      : handle_(handle), ptr_(handle ? GlobalLock(handle) : nullptr) {}
  ~ScopedGlobalLock() { Reset(); }
  ScopedGlobalLock(const ScopedGlobalLock&) = delete;
  ScopedGlobalLock& operator=(const ScopedGlobalLock&) = delete;

  void* Get() const noexcept { return ptr_; }

  void Reset() noexcept {
    if (ptr_ != nullptr) {
      GlobalUnlock(handle_);
      ptr_ = nullptr;
    }
  }

 private:
  HANDLE handle_ = nullptr;
  void* ptr_ = nullptr;
};

// GlobalAlloc / GlobalFree 配对；Release() 交出所有权（SetClipboardData 成功后归系统所有）。
class ScopedGlobalFree {
 public:
  explicit ScopedGlobalFree(HANDLE handle = nullptr) noexcept : handle_(handle) {}
  ~ScopedGlobalFree() { Reset(); }
  ScopedGlobalFree(const ScopedGlobalFree&) = delete;
  ScopedGlobalFree& operator=(const ScopedGlobalFree&) = delete;

  HANDLE Get() const noexcept { return handle_; }

  HANDLE Release() noexcept {
    const HANDLE handle = handle_;
    handle_ = nullptr;
    return handle;
  }

  void Reset(HANDLE handle = nullptr) noexcept {
    if (handle_ != nullptr) GlobalFree(handle_);
    handle_ = handle;
  }

  explicit operator bool() const noexcept { return handle_ != nullptr; }

 private:
  HANDLE handle_ = nullptr;
};

// ============================================================================
// 二、剪贴板文本读写：ClipboardReadWorker / ClipboardWriteWorker
// ============================================================================

// 官方 5 态错误码（0x1800054d0 / 0x180005ed0 跳转表）：1 busy、2 unavailable、3 invalid_data、
// 4 too_large、5 write_failed；0 为成功，越界一律按 unavailable 结算。
enum class ClipCode : int {
  kOk = 0,
  kBusy = 1,
  kUnavailable = 2,
  kInvalidData = 3,
  kTooLarge = 4,
  kWriteFailed = 5,
};

const char* ClipCodeName(ClipCode code) {
  switch (code) {
    case ClipCode::kBusy:
      return "busy";
    case ClipCode::kInvalidData:
      return "invalid_data";
    case ClipCode::kTooLarge:
      return "too_large";
    case ClipCode::kWriteFailed:
      return "write_failed";
    case ClipCode::kOk:
    case ClipCode::kUnavailable:
    default:
      return "unavailable";
  }
}

// 进程内全部文本读写串行化（官方 0x1800c3c00）。
std::timed_mutex g_clipMutex;

// 打开剪贴板：最多 8 次尝试、失败间歇 10ms（官方 0x180005580 / 0x180008460）。
bool OpenClipboardWithRetries(HWND owner) {
  int attempts = 0;
  while (!OpenClipboard(owner)) {
    attempts++;
    if (attempts >= kClipOpenAttempts) return false;
    Sleep(kClipOpenRetrySleepMs);
  }
  return true;
}

// 读取 CF_UNICODETEXT（官方 0x1800055c5..0x180005743）。调用方已打开剪贴板。
ClipCode ReadUnicodeText(std::string* out) {
  // 无 CF_UNICODETEXT 不是错误：返回空串（官方 0x1800055c7）。
  if (!IsClipboardFormatAvailable(CF_UNICODETEXT)) {
    out->clear();
    return ClipCode::kOk;
  }
  HANDLE handle = GetClipboardData(CF_UNICODETEXT);
  if (!handle) return ClipCode::kInvalidData;
  const SIZE_T size = GlobalSize(handle);
  // 字节数须为不小于 2 的偶数（官方 0x180005600 / 0x18000560a）。
  if (size < sizeof(wchar_t) || (size & 1) != 0) return ClipCode::kInvalidData;
  ScopedGlobalLock locked(handle);
  if (locked.Get() == nullptr) return ClipCode::kInvalidData;
  const auto* units = static_cast<const wchar_t*>(locked.Get());
  const size_t unitCount = static_cast<size_t>(size) / sizeof(wchar_t);
  // NUL 扫描窗口 min(size/2, 0x800001)（官方 0x18000562e）：窗口内无 NUL 时，长度越界即 too_large，
  // 否则是未终止的坏数据。
  const size_t scanLimit = (std::min)(unitCount, kClipScanLimitUnits);
  size_t length = 0;
  while (length < scanLimit && units[length] != L'\0') length++;
  if (length == scanLimit) {
    return unitCount > kClipTextMaxUnits ? ClipCode::kTooLarge : ClipCode::kInvalidData;
  }
  if (length > kClipTextMaxUnits) return ClipCode::kTooLarge;
  if (length == 0) {
    out->clear();
    return ClipCode::kOk;
  }
  const int sourceLength = static_cast<int>(length);
  const int needed = WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, units, sourceLength, nullptr, 0,
                                          nullptr, nullptr);
  if (needed <= 0) return ClipCode::kInvalidData;
  out->assign(static_cast<size_t>(needed), '\0');
  const int written = WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, units, sourceLength, out->data(),
                                          needed, nullptr, nullptr);
  return written == needed ? ClipCode::kOk : ClipCode::kInvalidData;
}

// 严格 UTF-8 → UTF-16（官方 0x180005050）：MB_ERR_INVALID_CHARS，遇非法序列即失败。
bool Utf8ToWideStrict(const std::string& utf8, std::wstring* out) {
  if (utf8.empty()) {
    out->clear();
    return true;
  }
  if (utf8.size() > static_cast<size_t>(INT_MAX)) return false;
  const int sourceLength = static_cast<int>(utf8.size());
  const int needed =
      MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, utf8.data(), sourceLength, nullptr, 0);
  if (needed <= 0) return false;
  out->assign(static_cast<size_t>(needed), L'\0');
  const int written = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, utf8.data(), sourceLength,
                                          out->data(), needed);
  return written == needed;
}

// 读结果封套（官方 0x1800051b0）：键序 ok → text | error；成功不设 error、失败不设 text。
Napi::Object BuildReadResult(Napi::Env env, ClipCode code, const std::string& text) {
  Napi::Object result = Napi::Object::New(env);
  result.Set("ok", Napi::Boolean::New(env, code == ClipCode::kOk));
  if (code == ClipCode::kOk) {
    result.Set("text", Napi::String::New(env, text));
  } else {
    result.Set("error", Napi::String::New(env, ClipCodeName(code)));
  }
  return result;
}

// 写结果封套（官方 0x180005c20）：成功仅 {ok:true}（不含 text/error 键）；失败 {ok:false, error}。
Napi::Object BuildWriteResult(Napi::Env env, ClipCode code) {
  Napi::Object result = Napi::Object::New(env);
  result.Set("ok", Napi::Boolean::New(env, code == ClipCode::kOk));
  if (code != ClipCode::kOk) {
    result.Set("error", Napi::String::New(env, ClipCodeName(code)));
  }
  return result;
}

class ClipboardReadWorker : public SafeAsyncWorker {
 public:
  explicit ClipboardReadWorker(Napi::Env env)
      : SafeAsyncWorker(env, "ClipboardReadWorker"),
        deferred_(Napi::Promise::Deferred::New(env)) {}

  Napi::Promise Promise() const { return deferred_.Promise(); }

  void ExecuteImpl() override {
    ScopedDpiAwareness dpi_guard;
    // 官方 0x180005524：启动态门禁先于互斥量。
    if (!g_startup_ok.load(std::memory_order_acquire)) {
      code_ = ClipCode::kUnavailable;
      return;
    }
    // 官方 0x180005549 / 0x18000556e：全局串行化，250ms 抢不到锁即 busy。
    std::unique_lock<std::timed_mutex> clipLock(g_clipMutex, std::defer_lock);
    if (!clipLock.try_lock_for(kClipLockTimeout)) {
      code_ = ClipCode::kBusy;
      return;
    }
    // 官方 0x180005580：重试耗尽即 unavailable。
    if (!OpenClipboardWithRetries(nullptr)) {
      code_ = ClipCode::kUnavailable;
      return;
    }
    ScopedClipboardClose clipGuard(true);
    code_ = ReadUnicodeText(&text_);
  }

  void OnOK() override { deferred_.Resolve(BuildReadResult(Env(), code_, text_)); }

  // 官方 0x180005870：OnError 以码 2 结算，即 {ok:false, error:"unavailable"}。
  void OnError(const Napi::Error&) override {
    deferred_.Resolve(BuildReadResult(Env(), ClipCode::kUnavailable, std::string()));
  }

 private:
  Napi::Promise::Deferred deferred_;
  ClipCode code_ = ClipCode::kUnavailable;
  std::string text_;
};

class ClipboardWriteWorker : public SafeAsyncWorker {
 public:
  ClipboardWriteWorker(Napi::Env env, std::string text)
      : SafeAsyncWorker(env, "ClipboardWriteWorker"),
        deferred_(Napi::Promise::Deferred::New(env)),
        text_(std::move(text)) {}

  Napi::Promise Promise() const { return deferred_.Promise(); }

  void ExecuteImpl() override {
    ScopedDpiAwareness dpi_guard;
    // 官方 0x1800059b4：启动态门禁先于一切。
    if (!g_startup_ok.load(std::memory_order_acquire)) {
      code_ = ClipCode::kUnavailable;
      return;
    }
    // 官方 0x1800059e7：严格转换失败即 write_failed。
    std::wstring wide;
    if (!Utf8ToWideStrict(text_, &wide)) {
      code_ = ClipCode::kWriteFailed;
      return;
    }
    // 官方 0x180005a06：UTF-16 码元数上限 0x800000。
    if (wide.size() > kClipTextMaxUnits) {
      code_ = ClipCode::kTooLarge;
      return;
    }
    const size_t bytes = (wide.size() + 1) * sizeof(wchar_t);
    ScopedGlobalFree mem(GlobalAlloc(GMEM_MOVEABLE, bytes));
    if (!mem) {
      // 官方 0x180005a4d / 0x180005b75：分配或锁定失败时码值仍为初值 2（unavailable）。
      code_ = ClipCode::kUnavailable;
      return;
    }
    {
      ScopedGlobalLock locked(mem.Get());
      if (locked.Get() == nullptr) {
        code_ = ClipCode::kUnavailable;
        return;
      }
      std::memcpy(locked.Get(), wide.c_str(), bytes);
    }
    // 官方 0x180005aae：数据准备完成后才排队，250ms 抢不到锁即 busy。
    std::unique_lock<std::timed_mutex> clipLock(g_clipMutex, std::defer_lock);
    if (!clipLock.try_lock_for(kClipLockTimeout)) {
      code_ = ClipCode::kBusy;
      return;
    }
    // 官方 0x180005ad0：重试耗尽即 unavailable。
    if (!OpenClipboardWithRetries(nullptr)) {
      code_ = ClipCode::kUnavailable;
      return;
    }
    ScopedClipboardClose clipGuard(true);
    if (!EmptyClipboard()) {
      code_ = ClipCode::kWriteFailed;
      return;
    }
    // 所有权移交系统成功后不再释放；失败则收回并在作用域末尾释放（先 CloseClipboard 后 GlobalFree）。
    const HANDLE handle = mem.Release();
    if (!SetClipboardData(CF_UNICODETEXT, handle)) {
      mem.Reset(handle);
      code_ = ClipCode::kWriteFailed;
      return;
    }
    code_ = ClipCode::kOk;
    // 本仓写变更序号（官方二进制此路径不递增任何序号；该序号仅供后续写变更检测使用，无对外可观测差异）。
    MarkMutation();
  }

  void OnOK() override { deferred_.Resolve(BuildWriteResult(Env(), code_)); }

  // 官方 0x180005f90：OnError 以码 2 结算，即 {ok:false, error:"unavailable"}。
  void OnError(const Napi::Error&) override {
    deferred_.Resolve(BuildWriteResult(Env(), ClipCode::kUnavailable));
  }

 private:
  Napi::Promise::Deferred deferred_;
  ClipCode code_ = ClipCode::kUnavailable;
  std::string text_;
};

// ============================================================================
// 三、ProvidedPaste：令牌、载荷与快照
// ============================================================================

// 一个剪贴板格式及其字节流（官方 Entry 0x20 字节：format + vector<uint8_t>）。
struct PasteEntry {
  UINT format = 0;
  std::vector<uint8_t> bytes;
};

// 一次 ProvidedPaste 的全部状态。token id 从 1 起单调递增，同时登记在 Owner 窗口的 GWLP_USERDATA 上。
struct PasteToken {
  int64_t id = 0;
  DWORD expectedReaderPid = 0;        // 读者钉扎：0 表示不限制
  std::vector<PasteEntry> payload;    // 延迟提供的格式；begin 时构造，登记后只读
  std::vector<PasteEntry> snapshot;   // 接管前的多格式快照；仅 Owner 线程读写
  std::atomic<bool> acquired{false};  // 已成功接管剪贴板（仅 Owner 线程写）
  std::atomic<bool> finished{false};  // 终结标志（官方 0xd9，xchg 置位）；置位后一律拒绝渲染
  // 本仓扩展：接管失败回滚时快照还原未成功——保留窗口登记与令牌，留待下一轮 begin / 卸载钩子重试。
  std::atomic<bool> restorePending{false};
  std::mutex mtx;                     // 保护下列字段
  std::condition_variable cv;
  int reads = 0;                      // 通过核验并实际渲染的次数（官方 0xd0）
  // 官方 0xd4：全映像唯一写入点是 markDispatched 首次标记（0x180009630 `movl %r15d,0xd4`，r15d 初值 0，
  // 见 0x18000947c），awaitRead 仅在已派发时拷贝（0x18000992f）。WM_RENDERFORMAT 未派发拒返不递增该值
  //（拒返目标 0x180006d1f 仅解锁返回），故对外恒为 0。
  int readsBeforeDispatch = 0;
  int refusedReads = 0;               // 读者 pid 与钉扎不符而被拒（官方 0xdc）
  int unverifiedReads = 0;            // 无法确认读取方窗口而被拒（官方 0xe0）
  DWORD readerPid = 0;                // 最近一次通过核验的读者 pid（官方 0xe4）
  bool dispatched = false;            // 已 markDispatched（官方 0xd8）
  bool changed = false;               // WM_DESTROYCLIPBOARD：他人已接管剪贴板（官方 0xe8）
};

std::mutex g_pasteTokensMutex;
std::unordered_map<int64_t, std::shared_ptr<PasteToken>> g_pasteTokens;
int64_t g_pasteNextToken = 0;  // 官方 0x1800c3d40：从 0 起单调递增，首个 token 为 1

std::shared_ptr<PasteToken> LookupPasteToken(int64_t id) {
  std::lock_guard<std::mutex> lock(g_pasteTokensMutex);
  const auto it = g_pasteTokens.find(id);
  return it != g_pasteTokens.end() ? it->second : nullptr;
}

void ErasePasteToken(int64_t id) {
  std::lock_guard<std::mutex> lock(g_pasteTokensMutex);
  g_pasteTokens.erase(id);
}

void AppendBytes(std::vector<uint8_t>* dst, const void* data, size_t size) {
  const auto* first = static_cast<const uint8_t*>(data);
  dst->insert(dst->end(), first, first + size);
}

// CF_UNICODETEXT 载荷含结尾 NUL（官方 0x180007ff0）。
void AppendTextEntry(const std::wstring& text, std::vector<PasteEntry>* out) {
  PasteEntry entry;
  entry.format = static_cast<UINT>(CF_UNICODETEXT);
  // 正文之后补一个 wchar_t 的 NUL：总长 (n + 1) * 2。
  const size_t textBytes = text.size() * sizeof(wchar_t);
  constexpr wchar_t kWideNul = L'\0';
  entry.bytes.reserve(textBytes + sizeof(wchar_t));
  AppendBytes(&entry.bytes, text.data(), textBytes);
  AppendBytes(&entry.bytes, &kWideNul, sizeof(wchar_t));
  out->push_back(std::move(entry));
}

// CF_HTML 载荷（官方 0x180007b6c..0x180007e69）。
bool AppendHtmlEntry(const std::string& utf8, UINT htmlFormat, std::vector<PasteEntry>* out) {
  // 两段式：4 个偏移均定宽 10 位，先以 -1 占位量出头部长度，再以真实偏移重排，两次长度必然一致。
  char header[192];
  const int headerLength = std::snprintf(header, sizeof(header), kCfHtmlHeaderFmt, -1, -1, -1, -1);
  if (headerLength <= 0 || static_cast<size_t>(headerLength) >= sizeof(header)) return false;
  const size_t startFragment = static_cast<size_t>(headerLength) + kCfHtmlStartFragmentBytes;
  const size_t endFragment = startFragment + utf8.size();
  const size_t endHtml = endFragment + kCfHtmlEndFragmentBytes;
  if (endHtml > static_cast<size_t>(INT_MAX)) return false;
  // 占位顺序与模板字段一致（官方 0x180007c54..0x180007c62）：StartHTML, EndHTML, StartFragment, EndFragment。
  const int rewritten =
      std::snprintf(header, sizeof(header), kCfHtmlHeaderFmt, headerLength,
                    static_cast<int>(endHtml), static_cast<int>(startFragment),
                    static_cast<int>(endFragment));
  if (rewritten != headerLength) return false;
  PasteEntry entry;
  entry.format = htmlFormat;
  entry.bytes.reserve(endHtml);
  AppendBytes(&entry.bytes, header, static_cast<size_t>(headerLength));
  AppendBytes(&entry.bytes, kCfHtmlStartFragment, kCfHtmlStartFragmentBytes);
  AppendBytes(&entry.bytes, utf8.data(), utf8.size());
  AppendBytes(&entry.bytes, kCfHtmlEndFragment, kCfHtmlEndFragmentBytes);
  out->push_back(std::move(entry));
  return true;
}

// 构造延迟提供的格式集（官方 0x180007a30）：text / md 仅 CF_UNICODETEXT；html 追加 "HTML Format"。
bool BuildPayload(const std::string& utf8, const std::string& format, std::vector<PasteEntry>* out) {
  std::wstring wide;
  if (!Utf8ToWideStrict(utf8, &wide)) return false;
  AppendTextEntry(wide, out);
  if (format != "html") return true;
  const UINT htmlFormat = RegisterClipboardFormatW(kHtmlFormatName);
  if (htmlFormat == 0) return false;
  return AppendHtmlEntry(utf8, htmlFormat, out);
}

// 把一条载荷以 HGLOBAL 具体化并交给系统（官方 0x180006c5e / 0x180006a80）。调用方已打开剪贴板；
// 成功后所有权归系统。
bool MaterializeEntry(UINT format, const std::vector<uint8_t>& bytes) {
  if (bytes.empty()) return false;
  ScopedGlobalFree mem(GlobalAlloc(GMEM_MOVEABLE, bytes.size()));
  if (!mem) return false;
  {
    ScopedGlobalLock locked(mem.Get());
    if (locked.Get() == nullptr) return false;
    std::memcpy(locked.Get(), bytes.data(), bytes.size());
  }
  const HANDLE handle = mem.Release();
  if (!SetClipboardData(format, handle)) {
    mem.Reset(handle);
    return false;
  }
  return true;
}

// 多格式无损快照（官方 0x1800074d0）。调用方已打开剪贴板；累计超过 64 MiB 返回 false。
bool SnapshotClipboard(std::vector<PasteEntry>* out, size_t* totalBytes) {
  out->clear();
  *totalBytes = 0;
  // 官方 0x1800074d0：EnumClipboardFormats(0) 起枚举，返回 0 即结束（SDK 原型返回 int，显式收窄为 UINT）。
  for (UINT format = static_cast<UINT>(EnumClipboardFormats(0)); format != 0;
       format = static_cast<UINT>(EnumClipboardFormats(format))) {
    // 位图 / 调色板 / 旧式图元文件不是 HGLOBAL，且无法按字节原样重建：跳过（官方 0x180007547..0x18000755c）。
    if (format == static_cast<UINT>(CF_BITMAP) || format == static_cast<UINT>(CF_PALETTE) ||
        format == static_cast<UINT>(CF_METAFILEPICT)) {
      continue;
    }
    PasteEntry entry;
    entry.format = format;
    if (format == static_cast<UINT>(CF_ENHMETAFILE)) {
      // 增强型图元文件走两段式 GetEnhMetaFileBits 保存字节流（官方 0x18000756b..0x180007650）。
      const HENHMETAFILE metafile =
          static_cast<HENHMETAFILE>(GetClipboardData(static_cast<UINT>(CF_ENHMETAFILE)));
      if (!metafile) continue;
      const UINT size = GetEnhMetaFileBits(metafile, 0, nullptr);
      if (size == 0) continue;
      if (size > kPasteSnapshotMaxBytes || *totalBytes > kPasteSnapshotMaxBytes - size) return false;
      entry.bytes.assign(size, 0);
      if (GetEnhMetaFileBits(metafile, size, entry.bytes.data()) != size) continue;
    } else {
      HANDLE handle = GetClipboardData(format);
      if (!handle) continue;
      const SIZE_T size = GlobalSize(handle);
      if (size == 0) continue;
      if (size > kPasteSnapshotMaxBytes || *totalBytes > kPasteSnapshotMaxBytes - size) return false;
      ScopedGlobalLock locked(handle);
      if (locked.Get() == nullptr) continue;
      entry.bytes.assign(static_cast<size_t>(size), 0);
      std::memcpy(entry.bytes.data(), locked.Get(), static_cast<size_t>(size));
    }
    *totalBytes += entry.bytes.size();
    out->push_back(std::move(entry));
  }
  return true;
}

// 逐项还原（官方 0x1800077a0 + 0x1800077b9）。调用方已打开剪贴板：先清空再逐项写回。
bool RestoreEntries(const std::vector<PasteEntry>& entries) {
  if (!EmptyClipboard()) return false;
  for (const PasteEntry& entry : entries) {
    if (entry.format == static_cast<UINT>(CF_ENHMETAFILE)) {
      HENHMETAFILE metafile =
          SetEnhMetaFileBits(static_cast<UINT>(entry.bytes.size()), entry.bytes.data());
      if (!metafile) return false;
      // SetClipboardData 失败时所有权未移交，必须自删防泄漏（官方 0x18000780c）。
      if (!SetClipboardData(entry.format, metafile)) {
        DeleteEnhMetaFile(metafile);
        return false;
      }
    } else {
      ScopedGlobalFree mem(GlobalAlloc(GMEM_MOVEABLE, entry.bytes.size()));
      if (!mem) return false;
      {
        ScopedGlobalLock locked(mem.Get());
        if (locked.Get() == nullptr) return false;
        std::memcpy(locked.Get(), entry.bytes.data(), entry.bytes.size());
      }
      const HANDLE handle = mem.Release();
      if (!SetClipboardData(entry.format, handle)) {
        mem.Reset(handle);
        return false;
      }
    }
  }
  return true;
}

// ============================================================================
// 四、常驻 Owner 线程与同步派发
// ============================================================================

LRESULT CALLBACK ProvidedPasteWndProc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam);
void ProvidedPasteOwnerThreadEntry(uint64_t generation);
DWORD WINAPI ProvidedPasteOwnerThreadTrampoline(LPVOID param);

struct OwnerState {
  std::mutex mtx;
  std::condition_variable cv;
  HWND hwnd = nullptr;      // 常驻 Owner 消息窗；线程退出时置空
  // Owner 线程用 CreateThread 创建（官方 0x180007075 同此）；句柄放在这里只为关停时能等它结束（官方不存句柄）。
  // 不用 std::thread（2026-12-13，win 规格 §17.4）：全局可结合的 std::thread 会在进程退出的静态析构里调
  // std::terminate，而 process.exit() 不运行 env 清理钩子——Helper 的正常收尾正是 process.exit(0)，
  // 显式退出因此 0xC0000409。
  ScopedHandle thread;
  uint64_t generation = 0;  // 每次拉起 +1；线程例程只在本代仍是当前代时回写状态
  bool exited = false;      // 当前代线程已结束（或拉起失败）
};
OwnerState g_owner;
std::atomic<bool> g_ownerClassRegistered{false};
// 同线程重入标志（官方 0x180006f63 的 TLS）：已在 Owner 线程时内联执行，等待自身会死锁。
thread_local bool t_isPasteOwnerThread = false;

// Owner 线程任务状态（官方 0x180006f93..0x18000737b）：0 待执行 / 1 执行中 / 2 已完成 / 3 调用方已放弃。
// "完成"与"放弃"各由一次 CAS 唯一裁决：WndProc 赢得 1→2 即调用方必见完成；调用方赢得 →3 即
// WndProc 回滚，二者不可能同时成立。
constexpr int kOwnerTaskPending = 0;
constexpr int kOwnerTaskRunning = 1;
constexpr int kOwnerTaskCompleted = 2;
constexpr int kOwnerTaskAbandoned = 3;

// 任务体入参为任务状态的引用：接管任务在快照之后、清空剪贴板之前复核其仍为"执行中"
//（官方 0x1800084b0 `cmpl $0x1,(%r15)`），调用方已放弃则不得再动剪贴板。
using OwnerWork = std::function<void(std::atomic<int>& taskState)>;
using OwnerHook = std::function<void()>;

// Owner 线程任务（官方 0x18000713c 起的 0x90 字节 Task）。
struct OwnerTask {
  OwnerWork work;
  OwnerHook onAbandon;  // 工作已执行但调用方已超时放弃时，在 Owner 线程回滚
  ScopedHandle doneEvent;           // 官方 [0x80]：CreateEventW 自动复位事件
  std::atomic<int> state{0};
};

HWND OwnerWindowHandle() {
  std::lock_guard<std::mutex> lock(g_owner.mtx);
  return g_owner.hwnd;
}

// 拉起常驻 Owner 线程（首次调用时创建，此后复用；官方 0x180006ffd..0x1800070da）并等待窗口就绪。
bool EnsureOwnerThread(std::chrono::steady_clock::time_point deadline) {
  std::unique_lock<std::mutex> lock(g_owner.mtx);
  if (g_owner.exited) {
    // 上一实例已结束（或拉起失败）：等它真正结束、关掉句柄后允许重新拉起（等价于原先的 join）。
    if (g_owner.thread) {
      WaitForSingleObject(g_owner.thread.Get(), INFINITE);
      g_owner.thread.Reset();
    }
    g_owner.exited = false;
    g_owner.hwnd = nullptr;
  }
  if (!g_owner.thread) {
    g_owner.generation++;
    g_owner.thread.Reset(CreateThread(
        nullptr, 0, ProvidedPasteOwnerThreadTrampoline,
        reinterpret_cast<LPVOID>(static_cast<uintptr_t>(g_owner.generation)), 0, nullptr));
    if (!g_owner.thread) {
      // 拉起失败：原先 std::thread 的构造在这里抛 system_error；现在不抛，按「线程已结束」收尾，
      // 下面的就绪等待立即返回（官方在 CreateThread 失败时同样是等不到就绪事件）。
      g_owner.exited = true;
    }
  }
  if (g_owner.hwnd != nullptr) return true;
  // 官方 0x1800070e6：等待窗口就绪（WaitForSingleObject(hReady, 5000)），受调用方的整体预算约束。
  const bool ready = g_owner.cv.wait_until(lock, deadline,
                                           []() { return g_owner.hwnd != nullptr || g_owner.exited; });
  return ready && g_owner.hwnd != nullptr;
}

// 派发结果（本仓在官方布尔"是否完成"之上的细化，供调用方区分令牌收尾责任）：
//   kCompleted   任务已在 waitMs 内执行完毕（state == 2）；
//   kAbandoned   任务已开跑但调用方等待超时——令牌生命周期交由 Owner 线程的 onAbandon 回滚收尾；
//   kNotStarted  任务从未开跑（投递失败 / Owner 线程未就绪 / 等待超时时仍待执行，已被标记放弃并跳过）。
enum class OwnerDispatch { kNotStarted, kAbandoned, kCompleted };

// Owner 线程同步派发（官方 0x180006f30）：投递 WM_APP+0x401，并以任务自带的事件等待其完成。
// 超时即标记放弃（state → 3）：未开跑的任务将被跳过；已开跑的任务完成后由 onAbandon 回滚。
OwnerDispatch DispatchToOwner(OwnerWork work, OwnerHook onAbandon, int waitMs) {
  // 官方 0x180006f81：已在 Owner 线程时直接内联执行——等待自身完成会死锁。
  if (t_isPasteOwnerThread) {
    std::atomic<int> inlineState{kOwnerTaskRunning};
    try {
      work(inlineState);
    } catch (...) {
    }
    return OwnerDispatch::kCompleted;
  }
  const auto deadline = std::chrono::steady_clock::now() + std::chrono::milliseconds(waitMs);
  if (!EnsureOwnerThread(deadline)) return OwnerDispatch::kNotStarted;
  const HWND hwnd = OwnerWindowHandle();
  if (hwnd == nullptr) return OwnerDispatch::kNotStarted;
  auto task = std::make_shared<OwnerTask>();
  task->work = std::move(work);
  task->onAbandon = std::move(onAbandon);
  // 官方 0x180007248：CreateEventW(NULL, FALSE, FALSE, NULL)——自动复位事件。
  task->doneEvent.Reset(CreateEventW(nullptr, FALSE, FALSE, nullptr));
  if (!task->doneEvent) return OwnerDispatch::kNotStarted;
  // 两份引用：调用方 + 消息队列（官方 0x180007182 refcount = 2）。
  auto* queued = new std::shared_ptr<OwnerTask>(task);
  if (!PostMessageW(hwnd, kPwmOwnerDispatch, 0, reinterpret_cast<LPARAM>(queued))) {
    delete queued;
    return OwnerDispatch::kNotStarted;
  }
  const auto remaining = std::chrono::duration_cast<std::chrono::milliseconds>(
      deadline - std::chrono::steady_clock::now());
  const DWORD waitBudget = remaining.count() > 0 ? static_cast<DWORD>(remaining.count()) : 1u;
  WaitForSingleObject(task->doneEvent.Get(), waitBudget);
  // 官方 0x180007363..0x18000738c：以 state 的最终裁决判定完成；未完成则标记放弃（CAS → 3），
  // CAS 成功时 state 即被替换前的值（0 未开跑 / 1 执行中）。
  int state = task->state.load(std::memory_order_acquire);
  bool abandonedByCaller = false;
  while (state != kOwnerTaskCompleted && state != kOwnerTaskAbandoned) {
    if (task->state.compare_exchange_weak(state, kOwnerTaskAbandoned, std::memory_order_acq_rel)) {
      abandonedByCaller = true;
      break;
    }
  }
  if (state == kOwnerTaskCompleted) return OwnerDispatch::kCompleted;
  return abandonedByCaller && state == kOwnerTaskPending ? OwnerDispatch::kNotStarted
                                                         : OwnerDispatch::kAbandoned;
}

// Owner 线程例程（官方 0x180006da0）：注册窗口类、创建消息窗、常驻消息循环。
void ProvidedPasteOwnerThreadMain(uint64_t generation) {
  t_isPasteOwnerThread = true;
  // 官方 0x180006deb..0x180006e61：WNDCLASSW + RegisterClassW + CreateWindowExW(0, class, L"", 0, …)。
  HWND hwnd = nullptr;
  HINSTANCE instance = GetModuleHandleW(nullptr);
  if (instance != nullptr) {
    WNDCLASSW wc{};
    wc.lpfnWndProc = ProvidedPasteWndProc;
    wc.hInstance = instance;
    wc.lpszClassName = kPasteOwnerClassName;
    bool classReady = g_ownerClassRegistered.load(std::memory_order_acquire);
    if (!classReady) {
      // 进程级只注册一次；类名已存在（常驻线程被回收后重新拉起）视作成功。
      classReady = RegisterClassW(&wc) != 0 || GetLastError() == ERROR_CLASS_ALREADY_EXISTS;
      g_ownerClassRegistered.store(classReady, std::memory_order_release);
    }
    if (classReady) {
      hwnd = CreateWindowExW(0, kPasteOwnerClassName, L"", 0, 0, 0, 0, 0, nullptr, nullptr, instance,
                             nullptr);
    }
  }
  {
    std::lock_guard<std::mutex> lock(g_owner.mtx);
    if (g_owner.generation == generation) g_owner.hwnd = hwnd;
  }
  g_owner.cv.notify_all();
  if (hwnd != nullptr) {
    MSG msg{};
    for (BOOL got = GetMessageW(&msg, nullptr, 0, 0); got > 0; got = GetMessageW(&msg, nullptr, 0, 0)) {
      TranslateMessage(&msg);
      DispatchMessageW(&msg);
    }
    // GetMessage 返回 0（WM_QUIT）后窗口通常已由 WM_CLOSE → DestroyWindow 销毁，此处兜底（官方 0x180006ef2）。
    if (IsWindow(hwnd)) DestroyWindow(hwnd);
  }
  {
    std::lock_guard<std::mutex> lock(g_owner.mtx);
    if (g_owner.generation == generation) {
      g_owner.hwnd = nullptr;
      g_owner.exited = true;
    }
  }
  g_owner.cv.notify_all();
}

// CreateThread 的入口：代次经参数的指针宽度传入。线程体自己兜住全部异常，这里恒返回 0。
DWORD WINAPI ProvidedPasteOwnerThreadTrampoline(LPVOID param) {
  ProvidedPasteOwnerThreadEntry(
      static_cast<uint64_t>(reinterpret_cast<uintptr_t>(param)));
  return 0;
}

void ProvidedPasteOwnerThreadEntry(uint64_t generation) {
  try {
    ProvidedPasteOwnerThreadMain(generation);
  } catch (...) {
    // 线程例程不得让异常外泄（穿过 DispatchMessage 即 std::terminate）。
    std::lock_guard<std::mutex> lock(g_owner.mtx);
    if (g_owner.generation == generation) {
      g_owner.hwnd = nullptr;
      g_owner.exited = true;
    }
    g_owner.cv.notify_all();
  }
}

// ============================================================================
// 五、Owner 窗口过程与 Owner 线程任务体
// ============================================================================

// 取窗口上登记的 token（官方 0x1800066c0：GWLP_USERDATA 存 token id，经全局表取 shared_ptr）。
std::shared_ptr<PasteToken> TokenOfWindow(HWND hwnd) {
  const int64_t id = static_cast<int64_t>(GetWindowLongPtrW(hwnd, GWLP_USERDATA));
  return id != 0 ? LookupPasteToken(id) : nullptr;
}

bool RestoreSnapshotOnOwner(int64_t id);

// 派发消息（WM_APP+0x401，官方 0x180006942）：仅当任务仍待执行才运行；完成与放弃由 CAS 唯一裁决。
LRESULT HandleOwnerDispatch(LPARAM lParam) {
  std::unique_ptr<std::shared_ptr<OwnerTask>> queued(
      reinterpret_cast<std::shared_ptr<OwnerTask>*>(lParam));
  if (!queued) return 0;
  const std::shared_ptr<OwnerTask>& task = *queued;
  int expected = kOwnerTaskPending;
  if (task->state.compare_exchange_strong(expected, kOwnerTaskRunning, std::memory_order_acq_rel)) {
    try {
      // 官方 0x180006971：任务体入参为任务状态（&Task.state）的引用。
      task->work(task->state);
    } catch (...) {
      // 任务体异常不得穿过窗口过程；结果标志保持失败值，由调用方按失败收尾。
    }
    expected = kOwnerTaskRunning;
    if (!task->state.compare_exchange_strong(expected, kOwnerTaskCompleted, std::memory_order_acq_rel) &&
        task->onAbandon) {
      // 调用方已超时放弃：工作虽已执行但结果无人接收，交由 onAbandon 回滚。
      try {
        task->onAbandon();
      } catch (...) {
      }
    }
  }
  if (task->doneEvent) SetEvent(task->doneEvent.Get());
  return 0;
}

// WM_RENDERFORMAT（官方 0x180006b02）：四道硬门禁全部通过才渲染对应格式。
// 拒返路径一律不唤醒等待方（官方仅在 reads++ 之后 notify_all，见 0x180006ce8）。
LRESULT RenderProvidedFormat(HWND hwnd, UINT format) {
  const std::shared_ptr<PasteToken> tok = TokenOfWindow(hwnd);
  if (!tok) return 0;
  {
    std::lock_guard<std::mutex> lock(tok->mtx);
    // 门禁一（官方 0x180006b4a `cmpb $0,0xd8` → je 0x180006d1f）：未 markDispatched 一律静默拒返——
    // 不渲染载荷、不递增任何计数、不唤醒等待方（该跳转目标仅解锁并返回 0）。readsBeforeDispatch 的
    // 全映像唯一写入点是 markDispatched（0x180009630），未派发拒返不得递增，否则 awaitRead 的
    // readsBeforeDispatch 与官方 4.0.0 的恒 0 口径不一致。
    if (!tok->dispatched) return 0;
    // 门禁二（官方 0x180006b56）：已终结一律拒绝渲染。
    if (tok->finished.load(std::memory_order_acquire)) return 0;
  }
  // 门禁三（官方 0x180006b71 → 0x180006d00）：无法确认读取方窗口即无法核验读者身份，拒绝并计数。
  HWND opener = GetOpenClipboardWindow();
  if (opener == nullptr) {
    std::lock_guard<std::mutex> lock(tok->mtx);
    tok->unverifiedReads++;
    return 0;
  }
  DWORD readerPid = 0;
  GetWindowThreadProcessId(opener, &readerPid);
  {
    std::lock_guard<std::mutex> lock(tok->mtx);
    // 门禁四（官方 0x180006bb7）：读者钉扎——expectedReaderPid 非零且与实际读者不符即拒绝并计数。
    if (tok->expectedReaderPid != 0 && readerPid != tok->expectedReaderPid) {
      tok->refusedReads++;
      return 0;
    }
    tok->readerPid = readerPid;
  }
  // payload 在登记后只读，可无锁遍历。
  for (const PasteEntry& entry : tok->payload) {
    if (entry.format != format) continue;
    if (MaterializeEntry(format, entry.bytes)) {
      {
        std::lock_guard<std::mutex> lock(tok->mtx);
        tok->reads++;
      }
      tok->cv.notify_all();
    }
    return 0;
  }
  return 0;
}

// WM_RENDERALLFORMATS（官方 0x180006a1b）：窗口即将销毁等场合，由系统要求一次性具体化全部待提供格式。
// 官方此处不设终结门禁（仅校验窗口上登记的 token、OpenClipboard 与属主身份），逐条照搬。
LRESULT RenderAllProvidedFormats(HWND hwnd) {
  const std::shared_ptr<PasteToken> tok = TokenOfWindow(hwnd);
  if (tok && OpenClipboard(hwnd)) {
    if (GetClipboardOwner() == hwnd) {
      for (const PasteEntry& entry : tok->payload) {
        MaterializeEntry(entry.format, entry.bytes);
      }
    }
    CloseClipboard();
  }
  return 0;
}

LRESULT CALLBACK ProvidedPasteWndProc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam) {
  switch (msg) {
    case kPwmOwnerDispatch:
      return HandleOwnerDispatch(lParam);
    case WM_DESTROYCLIPBOARD: {
      // 官方 0x1800069b5：他人 EmptyClipboard 接管时置 changed 并唤醒等待方。
      const std::shared_ptr<PasteToken> tok = TokenOfWindow(hwnd);
      if (tok) {
        {
          std::lock_guard<std::mutex> lock(tok->mtx);
          tok->changed = true;
        }
        tok->cv.notify_all();
      }
      return 0;
    }
    case WM_RENDERFORMAT:
      return RenderProvidedFormat(hwnd, static_cast<UINT>(wParam));
    case WM_RENDERALLFORMATS:
      return RenderAllProvidedFormats(hwnd);
    case WM_DESTROY:
      // 本仓扩展（官方常驻线程永不退出）：WM_CLOSE → DefWindowProc 销毁窗口后终止消息循环，
      // 供 ShutdownProvidedPaste join 回收。
      PostQuitMessage(0);
      return 0;
    default:
      return DefWindowProcW(hwnd, msg, wParam, lParam);
  }
}

// 接管失败后的回滚（官方 0x1800085d9..0x180008632）：终结 token 并还原接管前快照。
// 调用方在 Owner 线程上且已打开剪贴板。
// 仅当还原成功才清除窗口登记并摘表——还原失败时保留（finished + 窗口登记），留待下一轮 begin 的
// "上一个已终结 token" 路径、finish 或卸载钩子重试，避免用户原剪贴板内容因一次瞬时分配失败而永久丢失。
void RollbackTakenOverToken(const std::shared_ptr<PasteToken>& tok, int64_t id, HWND hwnd) {
  tok->finished.store(true, std::memory_order_release);
  const LONG_PTR currentId = GetWindowLongPtrW(hwnd, GWLP_USERDATA);
  if (GetClipboardOwner() == hwnd && currentId == static_cast<LONG_PTR>(id)) {
    if (!RestoreEntries(tok->snapshot)) {
      tok->restorePending.store(true, std::memory_order_release);
      return;
    }
  }
  if (currentId == static_cast<LONG_PTR>(id)) SetWindowLongPtrW(hwnd, GWLP_USERDATA, 0);
  ErasePasteToken(id);
}

// 在 Owner 线程上执行接管（官方 0x180008370）。返回 true 表示已接管并登记延迟格式。
// taskState 为派发任务的状态：调用方（BeginWorker）在等待超时后将其置为"已放弃"，接管在快照之后、
// 清空剪贴板之前必须复核其仍为"执行中"（官方 0x1800084b0），否则不得再动剪贴板。
bool BeginOnOwner(const std::shared_ptr<PasteToken>& tok, int64_t id, std::atomic<int>& taskState) {
  const HWND hwnd = OwnerWindowHandle();
  if (hwnd == nullptr) return false;
  // 窗口上仍挂着上一轮 token：未结束则拒绝叠加；已结束但未回收（如回滚还原失败、Finish 派发超时）则先还原
  //（官方 0x1800083b5..0x1800083da）。
  const LONG_PTR previousId = GetWindowLongPtrW(hwnd, GWLP_USERDATA);
  if (previousId != 0) {
    const std::shared_ptr<PasteToken> previous = LookupPasteToken(previousId);
    if (previous) {
      if (!previous->finished.load(std::memory_order_acquire)) return false;
      if (!RestoreSnapshotOnOwner(previousId)) return false;
    }
  }
  // 官方 0x180008460：以 Owner 窗口身份打开，重试耗尽即失败。
  if (!OpenClipboardWithRetries(hwnd)) return false;
  ScopedClipboardClose clipGuard(true);
  // 先无损快照（超 64 MiB 放弃接管，剪贴板原样未动），再清空。
  size_t totalBytes = 0;
  if (!SnapshotClipboard(&tok->snapshot, &totalBytes)) return false;
  // 官方 0x1800084b0：调用方已放弃（任务状态不再是"执行中"）则在清空剪贴板之前止步。
  if (taskState.load(std::memory_order_acquire) != kOwnerTaskRunning) return false;
  if (!EmptyClipboard()) return false;
  SetWindowLongPtrW(hwnd, GWLP_USERDATA, static_cast<LONG_PTR>(id));
  for (const PasteEntry& entry : tok->payload) {
    // 官方 0x180008580：延迟注册——SetLastError(0) 后以 GetLastError == 0 且格式可用为成功判据
    //（SetClipboardData(fmt, NULL) 的返回值不代表成败）。
    SetLastError(0);
    SetClipboardData(entry.format, nullptr);
    if (GetLastError() != 0 || !IsClipboardFormatAvailable(entry.format)) {
      // 任一格式登记失败：立即回滚快照（官方 0x1800085d9）。
      RollbackTakenOverToken(tok, id, hwnd);
      return false;
    }
  }
  return true;
}

// 在 Owner 线程上还原快照并终结 token（官方 0x1800078a0）。
bool RestoreSnapshotOnOwner(int64_t id) {
  const std::shared_ptr<PasteToken> tok = LookupPasteToken(id);
  // 官方 0x1800078d2：未知 token 视作已完成。
  if (!tok) return true;
  tok->finished.store(true, std::memory_order_release);
  const HWND hwnd = OwnerWindowHandle();
  if (hwnd == nullptr) return false;
  if (!OpenClipboardWithRetries(hwnd)) return false;
  ScopedClipboardClose clipGuard(true);
  const LONG_PTR currentId = GetWindowLongPtrW(hwnd, GWLP_USERDATA);
  // 仅当本窗口仍是剪贴板属主、且窗口上挂的正是本 token 时才还原——外部程序已接管
  //（EmptyClipboard 令属主变更）时绝不覆写用户的新剪贴板。
  if (GetClipboardOwner() == hwnd && currentId == static_cast<LONG_PTR>(id)) {
    // 还原失败时保留窗口登记与 token，留待下一轮 begin 重试（官方 0x18000795d）。
    if (!RestoreEntries(tok->snapshot)) return false;
  }
  if (currentId == static_cast<LONG_PTR>(id)) SetWindowLongPtrW(hwnd, GWLP_USERDATA, 0);
  ErasePasteToken(id);
  return true;
}

// 接管任务已执行但调用方等待超时放弃：在 Owner 线程回滚（本仓对官方的防御性补充——官方在该竞态下
// 让剪贴板停留在无人认领的延迟提供态，令牌滞留全局表）。
// 窗口上登记的已不是本 token（快照后被"已放弃"复核拦下，从未接管）→ 仅摘表；
// 仍登记为本 token → 标记等待还原并立即尝试回滚，打不开剪贴板或还原失败则保留，留待重试。
void RollbackAbandonedBegin(const std::shared_ptr<PasteToken>& tok, int64_t id) {
  tok->finished.store(true, std::memory_order_release);
  const HWND hwnd = OwnerWindowHandle();
  if (hwnd == nullptr || GetWindowLongPtrW(hwnd, GWLP_USERDATA) != static_cast<LONG_PTR>(id)) {
    ErasePasteToken(id);
    return;
  }
  tok->restorePending.store(true, std::memory_order_release);
  if (OpenClipboardWithRetries(hwnd)) {
    ScopedClipboardClose clipGuard(true);
    RollbackTakenOverToken(tok, id, hwnd);
  }
}

// ============================================================================
// 六、3 路具名 SafeAsyncWorker：Begin / Read / Finish
// ============================================================================

// Begin 结果封套（官方 0x180008670 / 0x180009180）：键序 ok → error → token；token 为 0 即失败。
Napi::Object BuildBeginResult(Napi::Env env, int64_t token, const char* error) {
  Napi::Object result = Napi::Object::New(env);
  const bool ok = token != 0;
  result.Set("ok", Napi::Boolean::New(env, ok));
  result.Set("error", ok ? env.Null() : Napi::Value(Napi::String::New(env, error)));
  result.Set("token", Napi::Number::New(env, static_cast<double>(token)));
  return result;
}

class ProvidedPasteBeginWorker : public SafeAsyncWorker {
 public:
  ProvidedPasteBeginWorker(Napi::Env env, const std::shared_ptr<PasteToken>& token)
      : SafeAsyncWorker(env, "ProvidedPasteBeginWorker"),
        deferred_(Napi::Promise::Deferred::New(env)),
        token_(token) {}

  Napi::Promise Promise() const { return deferred_.Promise(); }

  void ExecuteImpl() override {
    ScopedDpiAwareness dpi_guard;
    // 卸载态不再接管：避免清理钩子 join 回收常驻线程之后又把它拉起来（官方常驻线程永不退出，无此问题）。
    if (g_shutting_down.load(std::memory_order_acquire)) return;
    const std::shared_ptr<PasteToken> tok = token_;
    int64_t id = 0;
    {
      // 官方 0x1800081a6：先登记 token（从 1 起单调递增），再派发 Owner 线程接管。
      std::lock_guard<std::mutex> lock(g_pasteTokensMutex);
      id = ++g_pasteNextToken;
      tok->id = id;
      g_pasteTokens.emplace(id, tok);
    }
    OwnerDispatch dispatch = OwnerDispatch::kNotStarted;
    try {
      dispatch = DispatchToOwner(
          [tok, id](std::atomic<int>& taskState) {
            if (BeginOnOwner(tok, id, taskState)) tok->acquired.store(true, std::memory_order_release);
          },
          [tok, id]() { RollbackAbandonedBegin(tok, id); },
          kOwnerDispatchWaitMs);
    } catch (...) {
      // 派发链路（建线程等）抛出：令牌尚未接管任何东西，直接摘表后交由基类转 OnError。
      ErasePasteToken(id);
      throw;
    }
    // 官方 0x1800082ae：仅派发成功且接管成功时才把 token 交给调用方。
    if (dispatch == OwnerDispatch::kCompleted && tok->acquired.load(std::memory_order_acquire)) {
      resultToken_ = id;
      return;
    }
    // 失败收尾（官方在 Worker 侧从不摘表，令牌滞留全局表；本仓按下述责任划分代为清理）：
    //   · 从未开跑：令牌未触碰剪贴板，直接摘表；
    //   · 已开跑未完成（调用方超时放弃）：交由 Owner 线程的 onAbandon 回滚收尾，不得在此并发摘表；
    //   · 已完成但失败：接管后回滚且快照还原失败的令牌（restorePending）仍挂在窗口上等待重试，必须保留；
    //     其余早退失败（打开 / 快照 / 清空）未触碰或已复原，摘表。
    if (dispatch == OwnerDispatch::kNotStarted ||
        (dispatch == OwnerDispatch::kCompleted && !tok->restorePending.load(std::memory_order_acquire))) {
      ErasePasteToken(id);
    }
  }

  // 官方 vtable 0x1800ae960：OnOK 与 OnError 是同一结算路径（token 为 0 即失败）。
  void OnOK() override { deferred_.Resolve(BuildBeginResult(Env(), resultToken_, "pasteboard_write_failed")); }

  void OnError(const Napi::Error&) override {
    deferred_.Resolve(BuildBeginResult(Env(), 0, "pasteboard_write_failed"));
  }

 private:
  Napi::Promise::Deferred deferred_;
  std::shared_ptr<PasteToken> token_;  // 导出内构造的令牌
  int64_t resultToken_ = 0;
};

class ProvidedPasteReadWorker : public SafeAsyncWorker {
 public:
  ProvidedPasteReadWorker(Napi::Env env, int64_t token, int timeoutMs, int graceMs, int minHoldMs)
      : SafeAsyncWorker(env, "ProvidedPasteReadWorker"),
        deferred_(Napi::Promise::Deferred::New(env)),
        token_(token),
        timeoutMs_(timeoutMs),
        graceMs_(graceMs),
        minHoldMs_(minHoldMs) {}

  Napi::Promise Promise() const { return deferred_.Promise(); }

  void ExecuteImpl() override {
    ScopedDpiAwareness dpi_guard;
    // holdMs 自本 Worker 开始执行起算（官方 0x180009bac）。
    const auto start = std::chrono::steady_clock::now();
    const std::shared_ptr<PasteToken> tok = LookupPasteToken(token_);
    // 官方 0x1800098dc..0x1800098ee：查表失败即 unknown_paste_token。查表（0x1800066c0）是纯
    // unordered_map 查找、不过滤终结标志——已终结但仍在表的令牌按已知处理，不在此提前判失效。
    if (!tok) {
      Fail("unknown_paste_token");
      return;
    }
    std::unique_lock<std::mutex> lock(tok->mtx);
    // 官方 0x180009927..0x180009936：readsBeforeDispatch 仅在已派发时拷贝（否则取 0），
    // 同一值兼作"首读"判据基线。
    if (tok->dispatched) readsBeforeDispatch_ = tok->readsBeforeDispatch;
    const int baseline = readsBeforeDispatch_;
    // 阶段一：等待首读（官方 0x180009980..0x180009a15）。只有 reads / changed 参与判据——拒返
    //（unverified / refused）既不唤醒也不计入返回包；终结标志同样不参与（官方无此分支）。
    const auto firstDeadline = start + std::chrono::milliseconds(timeoutMs_);
    const bool gotSignal = tok->cv.wait_until(
        lock, firstDeadline, [&]() { return tok->reads > baseline || tok->changed; });
    if (!gotSignal) {
      Fail("pasteboard_read_timed_out");
      return;
    }
    if (tok->changed) {
      Fail("pasteboard_changed_during_paste");
      return;
    }
    // 阶段二入口（官方 0x180009a29..0x180009a50）：首次观测到读取之后才拷贝 4 个计数——
    // 故拒返计数只在至少一次合法读取后才进入返回包。
    CaptureAtFirstRead(tok.get());
    const auto minDeadline = std::chrono::steady_clock::now() + std::chrono::milliseconds(minHoldMs_);
    int lastReads = tok->reads;
    // 滑动窗口（官方 0x180009a7c..0x180009b80）：deadline = max(firstRead + minHoldMs, now + graceMs)。
    // 修复（W12+W13 第 3 轮真机验收实证：S1/S3/S4 与 broker paste RPC 全线 promise_pending 超时）：
    // 此前直接调用无谓词 wait_until(lock, deadline) 且未在超时无新读取时 break，导致到期后回循环顶
    // 再次计算 now + graceMs_，当 graceMs_ > 0 且无 changed 事件时 deadline <= now 永假、陷入死循环。
    // 改为带谓词 wait_until，超时返回 false（无新读取也无变更）即刻 break（对应官方 0x180009b4d
    // `je 0x180009bac`），既防虚假唤醒误退出，又保证无新读取时按 deadline 准时结束。
    for (;;) {
      const auto now = std::chrono::steady_clock::now();
      const auto graceDeadline = now + std::chrono::milliseconds(graceMs_);
      const auto deadline = minDeadline > graceDeadline ? minDeadline : graceDeadline;
      if (deadline <= now) break;
      const bool woke = tok->cv.wait_until(
          lock, deadline, [&]() { return tok->reads > lastReads || tok->changed; });
      if (!woke) break;
      if (tok->changed) {
        Fail("pasteboard_changed_during_paste");
        return;
      }
      CaptureOnNewRead(tok.get());
      lastReads = tok->reads;
    }
    lock.unlock();
    holdMs_ = static_cast<int>(std::chrono::duration_cast<std::chrono::milliseconds>(
                                   std::chrono::steady_clock::now() - start)
                                   .count());
    // 退出复核（官方 0x180009be6..0x180009c38）：属主已不是 Owner 窗口即判变更。
    const HWND owner = GetClipboardOwner();
    const HWND ownerWindow = OwnerWindowHandle();
    if (ownerWindow == nullptr || owner != ownerWindow) {
      Fail("pasteboard_changed_during_paste");
      return;
    }
  }

  void OnOK() override { ResolveResult(error_.empty() ? nullptr : error_.c_str()); }

  // 官方 0x180009d00：OnError 以 "worker_error" 走同一封套。
  void OnError(const Napi::Error&) override { ResolveResult("worker_error"); }

 private:
  // 以下两个函数均在持有 tok->mtx 时调用。
  // 阶段二入口拷贝（官方 0x180009a29..0x180009a50）：reads / readerPid / refusedReads / unverifiedReads。
  void CaptureAtFirstRead(PasteToken* tok) {
    reads_ = tok->reads;
    readerPid_ = tok->readerPid;
    refusedReads_ = tok->refusedReads;
    unverifiedReads_ = tok->unverifiedReads;
  }

  // 观测到新读取后的重拷（官方 0x180009b58..0x180009b79）：仅 reads / refusedReads / unverifiedReads，
  // readerPid 保持首读时的读者 pid 不重拷。
  void CaptureOnNewRead(PasteToken* tok) {
    reads_ = tok->reads;
    refusedReads_ = tok->refusedReads;
    unverifiedReads_ = tok->unverifiedReads;
  }

  void Fail(const char* error) { error_ = error; }

  // 官方 0x180009d30：键序 ok, reads, readsBeforeDispatch, holdMs, readerPid, refusedReads,
  // unverifiedReads, error；成功时 error 为 null。
  void ResolveResult(const char* error) {
    Napi::Env env = Env();
    Napi::Object result = Napi::Object::New(env);
    const bool ok = error == nullptr;
    result.Set("ok", Napi::Boolean::New(env, ok));
    result.Set("reads", Napi::Number::New(env, static_cast<double>(reads_)));
    result.Set("readsBeforeDispatch", Napi::Number::New(env, static_cast<double>(readsBeforeDispatch_)));
    result.Set("holdMs", Napi::Number::New(env, static_cast<double>(holdMs_)));
    result.Set("readerPid", Napi::Number::New(env, static_cast<double>(readerPid_)));
    result.Set("refusedReads", Napi::Number::New(env, static_cast<double>(refusedReads_)));
    result.Set("unverifiedReads", Napi::Number::New(env, static_cast<double>(unverifiedReads_)));
    result.Set("error", ok ? env.Null() : Napi::Value(Napi::String::New(env, error)));
    deferred_.Resolve(result);
  }

  Napi::Promise::Deferred deferred_;
  int64_t token_ = 0;
  int timeoutMs_ = 0;
  int graceMs_ = 0;
  int minHoldMs_ = 0;
  int reads_ = 0;
  int readsBeforeDispatch_ = 0;
  int refusedReads_ = 0;
  int unverifiedReads_ = 0;
  DWORD readerPid_ = 0;
  int holdMs_ = 0;
  std::string error_;
};

class ProvidedPasteFinishWorker : public SafeAsyncWorker {
 public:
  ProvidedPasteFinishWorker(Napi::Env env, int64_t token)
      : SafeAsyncWorker(env, "ProvidedPasteFinishWorker"),
        deferred_(Napi::Promise::Deferred::New(env)),
        token_(token) {}

  Napi::Promise Promise() const { return deferred_.Promise(); }

  void ExecuteImpl() override {
    ScopedDpiAwareness dpi_guard;
    const std::shared_ptr<PasteToken> tok = LookupPasteToken(token_);
    // 官方 0x18000aadb..：未知 token 视作已完成。
    if (!tok) {
      restored_->store(true, std::memory_order_release);
      return;
    }
    // 官方 0x18000aaef：仅以 xchg 置终结标志，不持令牌锁、不唤醒条件变量——并发等待中的 ReadWorker
    // 不因 finish 提前结算，其后由还原时的 EmptyClipboard 经 WM_DESTROYCLIPBOARD 置 changed 再唤醒。
    tok->finished.store(true, std::memory_order_release);
    // 还原在 Owner 线程上执行（窗口登记 GWLP_USERDATA 与属主身份均属于该线程）。2000ms 预算内未完成
    // 即按未恢复结算；任务本体仍会在 Owner 线程上跑完。共享的原子标志不依赖本 Worker 存活。
    const std::shared_ptr<std::atomic<bool>> restored = restored_;
    const int64_t id = token_;
    const OwnerDispatch dispatch = DispatchToOwner(
        [restored, id](std::atomic<int>&) { restored->store(RestoreSnapshotOnOwner(id)); }, nullptr,
        kFinishBudgetMs);
    if (dispatch != OwnerDispatch::kCompleted) restored_->store(false, std::memory_order_release);
  }

  void OnOK() override { deferred_.Resolve(Napi::Boolean::New(Env(), restored_->load(std::memory_order_acquire))); }

  // 官方 0x18000ada0：OnError 以 false 结算（未确认恢复）。
  void OnError(const Napi::Error&) override { deferred_.Resolve(Napi::Boolean::New(Env(), false)); }

 private:
  Napi::Promise::Deferred deferred_;
  int64_t token_ = 0;
  std::shared_ptr<std::atomic<bool>> restored_ = std::make_shared<std::atomic<bool>>(false);
};

// 官方 cvttsd2si（32 位）：越界或 NaN 得 0x80000000，随后按无符号比较落入"取默认值"分支。
int TruncToInt32(double value) {
  if (std::isnan(value) || value <= -2147483649.0 || value >= 2147483648.0) return INT_MIN;
  return static_cast<int>(value);
}

// token 取值（官方 0x180009517）：非数按 0；越界 / NaN 得到的键值查表必失败，此处归一为 0。
int64_t TokenToInt64(const Napi::Value& value) {
  if (!IsNum(value)) return 0;
  const double number = value.As<Napi::Number>().DoubleValue();
  // 恰为 ±2^63 的浮点字面量：先写正值再加负号，避免把一元负号读成对无符号量取负。
  constexpr double kInt64MinExclusive = -(9223372036854775808.0);
  constexpr double kInt64MaxExclusive = 9223372036854775808.0;
  if (std::isnan(number) || number < kInt64MinExclusive || number >= kInt64MaxExclusive) {
    return 0;
  }
  return static_cast<int64_t>(number);
}

}  // namespace

// ============================================================================
// W11 env 清理钩子：终结全部在途 token（Owner/token 匹配时恢复剪贴板）并回收常驻 Owner 线程
// ============================================================================

void ShutdownProvidedPaste() {
  // 1) 逐个终结：置 finished → 在 Owner 线程还原快照（仅 Owner/token 匹配时）→ 摘表。
  std::vector<int64_t> pending;
  {
    std::lock_guard<std::mutex> lock(g_pasteTokensMutex);
    for (const auto& entry : g_pasteTokens) pending.push_back(entry.first);
  }
  for (const int64_t id : pending) {
    const std::shared_ptr<PasteToken> tok = LookupPasteToken(id);
    if (!tok) continue;
    {
      std::lock_guard<std::mutex> lock(tok->mtx);
      tok->finished.store(true, std::memory_order_release);
      // 卸载即在途令牌作废：同时置 changed，令仍在等待的 ReadWorker 立即按"粘贴期间剪贴板已变更"结算，
      // 不必等到自身超时。这与随后的还原路径一致——还原中的 EmptyClipboard 同样会经
      // WM_DESTROYCLIPBOARD 置 changed。先持锁写再 notify，避免唤醒丢失。
      tok->changed = true;
    }
    tok->cv.notify_all();
    try {
      // 任务体只捕获按值的 token id：还原可能在本函数返回之后才在 Owner 线程上完成。
      static_cast<void>(DispatchToOwner([id](std::atomic<int>&) { RestoreSnapshotOnOwner(id); }, nullptr,
                                        kFinishBudgetMs));
    } catch (...) {
      // 回收钩子不得抛出；还原失败的 token 由下方统一清表。
    }
  }
  {
    std::lock_guard<std::mutex> lock(g_pasteTokensMutex);
    g_pasteTokens.clear();
  }

  // 2) 回收常驻线程：WM_CLOSE → DefWindowProc 销毁窗口 → WM_DESTROY → PostQuitMessage → 消息循环退出。
  //    窗口归属 Owner 线程，必须经消息投递销毁，禁止跨线程 DestroyWindow。
  HWND closeTarget = nullptr;
  ScopedHandle ownerThread;
  uint64_t generation = 0;
  {
    std::lock_guard<std::mutex> lock(g_owner.mtx);
    closeTarget = g_owner.hwnd;
    ownerThread = std::move(g_owner.thread);
    generation = g_owner.generation;
  }
  if (closeTarget != nullptr) PostMessageW(closeTarget, WM_CLOSE, 0, 0);
  if (ownerThread) {
    if (t_isPasteOwnerThread) {
      // 清理钩子运行在 JS 线程，正常不会走到；若确在 Owner 线程上被调用则不能等自己：只关句柄
      // （等价于原先的 detach；关闭句柄不影响线程继续运行）。
      ownerThread.Reset();
    } else {
      bool exited = false;
      {
        std::unique_lock<std::mutex> lock(g_owner.mtx);
        exited = g_owner.cv.wait_for(lock, std::chrono::milliseconds(kOwnerDispatchWaitMs),
                                     []() { return g_owner.exited; });
      }
      if (exited) {
        // 它已置出退出标志，等它真正结束随即返回（等价于原先的 join）。
        WaitForSingleObject(ownerThread.Get(), INFINITE);
      } else {
        // Owner 线程被外部进程的剪贴板调用长期阻塞（极端情形）：只关句柄、不等待；线程随后自行退出，
        // 且因代次不匹配不会回写全局状态。
        ownerThread.Reset();
        std::lock_guard<std::mutex> lock(g_owner.mtx);
        if (g_owner.generation == generation) g_owner.hwnd = nullptr;
      }
    }
  }
}

// ============================================================================
// 6 个剪贴板 / ProvidedPaste N-API 导出实现
// ============================================================================

Napi::Value ReadClipboardTextAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  // 官方 0x180006190：不校验实参，直接排队 ClipboardReadWorker。
  auto* worker = new ClipboardReadWorker(env);
  Napi::Promise promise = worker->Promise();
  worker->Queue();
  return promise;
}

Napi::Value WriteClipboardTextAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  // 官方 0x1800062b3：实参个数必须恰为 1 且为 string。
  if (info.Length() != 1u || !IsStr(info[0])) {
    return TypeErrorThrow(env, "writeClipboardTextAsync(text) expects one string");
  }
  std::string text = info[0].As<Napi::String>().Utf8Value();
  auto* worker = new ClipboardWriteWorker(env, std::move(text));
  Napi::Promise promise = worker->Promise();
  worker->Queue();
  return promise;
}

Napi::Value PasteboardBeginProvidedPaste(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  // 官方 0x180008b3e：启动态门禁先于参数校验，失败同步返回失败对象（非 Promise）。
  if (!g_startup_ok.load(std::memory_order_acquire)) {
    return BuildBeginResult(env, 0, "pasteboard_write_failed");
  }
  // 官方 0x180008b68：至少两个 string 实参。
  if (info.Length() < 2 || !IsStr(info[0]) || !IsStr(info[1])) {
    return TypeErrorThrow(env, "pasteboardBeginProvidedPaste(text, format) expects two strings");
  }
  const std::string text = info[0].As<Napi::String>().Utf8Value();
  const std::string format = info[1].As<Napi::String>().Utf8Value();
  // 官方 0x180008c1c..0x180008fc2：非法 format 同步返回普通对象 {ok:false, error, token:0}（非 Promise）。
  if (format != "text" && format != "md" && format != "html") {
    return BuildBeginResult(env, 0, "unsupported_format");
  }
  DWORD expectedReaderPid = 0;
  if (info.Length() >= 3 && IsNum(info[2])) {
    // 官方 0x180008e3d：仅 0 < pid <= UINT32_MAX 时生效，按截断取低 32 位。
    const double readerPid = info[2].As<Napi::Number>().DoubleValue();
    if (readerPid > 0.0 && readerPid <= 4294967295.0) {
      expectedReaderPid = static_cast<DWORD>(static_cast<int64_t>(readerPid));
    }
  }
  std::shared_ptr<PasteToken> token = std::make_shared<PasteToken>();
  token->expectedReaderPid = expectedReaderPid;
  // 官方 0x180008e59：载荷在 JS 线程同步构造；构造失败同样同步返回失败对象。
  if (!BuildPayload(text, format, &token->payload)) {
    return BuildBeginResult(env, 0, "pasteboard_write_failed");
  }
  auto* worker = new ProvidedPasteBeginWorker(env, token);
  Napi::Promise promise = worker->Promise();
  worker->Queue();
  return promise;
}

Napi::Value PasteboardMarkProvidedPasteDispatched(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  // 官方 0x180009483：至少一个 number 实参。
  if (info.Length() < 1 || !IsNum(info[0])) {
    return TypeErrorThrow(env, "pasteboardMarkProvidedPasteDispatched(token) expects a token");
  }
  const std::shared_ptr<PasteToken> token = LookupPasteToken(TokenToInt64(info[0]));
  // 官方 0x18000955d：未知 token 同步返回布尔 false（非对象）。查表不过滤终结标志——仍登记在表的
  // token 即使已置终结也按已知处理并返回 true（随后由 WndProc 的终结门禁拒绝渲染）。
  if (!token) {
    return Napi::Boolean::New(env, false);
  }
  {
    std::lock_guard<std::mutex> lock(token->mtx);
    // 官方 0x180009628..0x180009637：仅首次标记生效，且同时把 readsBeforeDispatch 写为 0
    //（r15d 初值，全映像唯一写入点）；再次标记不重复写入。已登记 token 一律返回 true。
    if (!token->dispatched) {
      token->readsBeforeDispatch = 0;
      token->dispatched = true;
    }
  }
  return Napi::Boolean::New(env, true);
}

Napi::Value PasteboardFinishProvidedPaste(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !IsNum(info[0])) {
    return TypeErrorThrow(env, "pasteboardFinishProvidedPaste(token) expects a token");
  }
  auto* worker = new ProvidedPasteFinishWorker(env, TokenToInt64(info[0]));
  Napi::Promise promise = worker->Promise();
  worker->Queue();
  return promise;
}

Napi::Value PasteboardAwaitProvidedRead(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !IsNum(info[0])) {
    return TypeErrorThrow(env,
                          "pasteboardAwaitProvidedRead(token, timeoutMs, graceMs, minHoldMs) expects a token");
  }
  // 官方 0x18000a4ca..0x18000a6f4：三个可选时长仅在实参为 number 时取值；越界（含负数、NaN）
  // 一律回落默认值而非钳到边界：timeoutMs ∈ [1, 30000]、graceMs ∈ [0, 2000]、minHoldMs ∈ [0, 5000]。
  int timeoutMs = kAwaitDefaultTimeoutMs;
  if (info.Length() > 1 && IsNum(info[1])) {
    const int value = TruncToInt32(info[1].As<Napi::Number>().DoubleValue());
    if (static_cast<uint32_t>(static_cast<uint32_t>(value) - 1u) <=
        static_cast<uint32_t>(kAwaitMaxTimeoutMs - 1)) {
      timeoutMs = value;
    }
  }
  int graceMs = kAwaitDefaultGraceMs;
  if (info.Length() > 2 && IsNum(info[2])) {
    const int value = TruncToInt32(info[2].As<Napi::Number>().DoubleValue());
    if (static_cast<uint32_t>(value) <= static_cast<uint32_t>(kAwaitMaxGraceMs)) graceMs = value;
  }
  int minHoldMs = kAwaitDefaultMinHoldMs;
  if (info.Length() > 3 && IsNum(info[3])) {
    const int value = TruncToInt32(info[3].As<Napi::Number>().DoubleValue());
    if (static_cast<uint32_t>(value) <= static_cast<uint32_t>(kAwaitMaxMinHoldMs)) minHoldMs = value;
  }
  auto* worker = new ProvidedPasteReadWorker(env, TokenToInt64(info[0]), timeoutMs, graceMs, minHoldMs);
  Napi::Promise promise = worker->Promise();
  worker->Queue();
  return promise;
}

}  // namespace ax_win
