// clipboard_win.cc —— 剪贴板读写与 ProvidedPaste 延迟渲染引擎（3 路 SafeAsyncWorker）

#include "ax_win_shared.h"

#include <chrono>
#include <condition_variable>
#include <cstring>
#include <map>
#include <memory>
#include <thread>

namespace ax_win {

namespace {

struct PasteToken {
  bool active = true;
  bool dispatched = false;
  bool hadText = false;
  std::wstring savedText;
  std::wstring payloadText;
  std::wstring payloadFormat;
  DWORD expectedReaderPid = 0;
  HWND ownerHwnd = nullptr;
  std::thread pumpThread;
  int reads = 0;
  int readsBeforeDispatch = 0;
  DWORD readerPid = 0;
  int refusedReads = 0;
  int unverifiedReads = 0;
  ULONGLONG startTick = 0;
  ULONGLONG lastReadTick = 0;
  std::mutex mtx;
  std::condition_variable cv;
};

std::map<int, std::shared_ptr<PasteToken>> g_pasteTokens;
std::mutex g_pasteMutex;
int g_pasteNextToken = 0;
UINT g_htmlFormat = 0;
std::atomic<bool> g_pasteClassRegistered{false};

std::string BuildCfHtml(const std::string& utf8Html) {
  const std::string headerTmpl =
      "Version:0.9\r\nStartHTML:0000000000\r\nEndHTML:0000000000\r\n"
      "StartFragment:0000000000\r\nEndFragment:0000000000\r\n";
  const std::string pre = "<html><body><!--StartFragment-->";
  const std::string post = "<!--EndFragment--></body></html>";
  size_t startHtml = headerTmpl.size();
  size_t startFrag = startHtml + pre.size();
  size_t endFrag = startFrag + utf8Html.size();
  size_t endHtml = endFrag + post.size();
  char hdr[160]{};
  std::snprintf(hdr, sizeof(hdr),
                "Version:0.9\r\nStartHTML:%010zu\r\nEndHTML:%010zu\r\n"
                "StartFragment:%010zu\r\nEndFragment:%010zu\r\n",
                startHtml, endHtml, startFrag, endFrag);
  return std::string(hdr) + pre + utf8Html + post;
}

LRESULT CALLBACK ProvidedPasteWndProc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam) {
  auto* tok = reinterpret_cast<PasteToken*>(GetWindowLongPtrW(hwnd, GWLP_USERDATA));
  if (msg == WM_NCCREATE) {
    auto* cs = reinterpret_cast<CREATESTRUCTW*>(lParam);
    SetWindowLongPtrW(hwnd, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(cs->lpCreateParams));
    return TRUE;
  }
  if (msg == WM_RENDERFORMAT && tok) {
    UINT fmt = static_cast<UINT>(wParam);
    HWND opener = GetOpenClipboardWindow();
    DWORD rpid = 0;
    if (opener) GetWindowThreadProcessId(opener, &rpid);
    // 同进程在接管态读取剪贴板时不得渲染（对齐官方 invalid_data 探针）
    if (rpid == GetCurrentProcessId()) return 0;
    std::lock_guard<std::mutex> lk(tok->mtx);
    if (!tok->active) return 0;
    if (tok->expectedReaderPid > 0 && rpid != 0 && rpid != tok->expectedReaderPid) {
      tok->refusedReads++;
      tok->cv.notify_all();
      return 0;
    }
    bool supplied = false;
    if (fmt == CF_UNICODETEXT) {
      SIZE_T bytes = (tok->payloadText.size() + 1) * sizeof(wchar_t);
      HGLOBAL h = GlobalAlloc(GMEM_MOVEABLE, bytes);
      if (h) {
        if (void* dst = GlobalLock(h)) {
          std::memcpy(dst, tok->payloadText.c_str(), bytes);
          GlobalUnlock(h);
          if (SetClipboardData(CF_UNICODETEXT, h)) {
            supplied = true;
          } else {
            GlobalFree(h);
          }
        } else {
          GlobalFree(h);
        }
      }
    } else if (g_htmlFormat && fmt == g_htmlFormat && tok->payloadFormat == L"html") {
      std::string cf = BuildCfHtml(Narrow(tok->payloadText));
      HGLOBAL h = GlobalAlloc(GMEM_MOVEABLE, cf.size() + 1);
      if (h) {
        if (void* dst = GlobalLock(h)) {
          std::memcpy(dst, cf.c_str(), cf.size() + 1);
          GlobalUnlock(h);
          if (SetClipboardData(g_htmlFormat, h)) {
            supplied = true;
          } else {
            GlobalFree(h);
          }
        } else {
          GlobalFree(h);
        }
      }
    }
    if (supplied) {
      tok->reads++;
      if (!tok->dispatched) tok->readsBeforeDispatch++;
      if (rpid != 0) {
        tok->readerPid = rpid;
      } else {
        tok->unverifiedReads++;
      }
      tok->lastReadTick = GetTickCount64();
      tok->cv.notify_all();
    }
    return 0;
  }
  if (msg == WM_RENDERALLFORMATS) return 0;
  if (msg == WM_DESTROY) {
    PostQuitMessage(0);
    return 0;
  }
  return DefWindowProcW(hwnd, msg, wParam, lParam);
}

bool StartProvidedPasteOwner(const std::shared_ptr<PasteToken>& tok) {
  if (!g_pasteClassRegistered.exchange(true)) {
    WNDCLASSEXW wc{};
    wc.cbSize = sizeof(wc);
    wc.lpfnWndProc = ProvidedPasteWndProc;
    wc.hInstance = GetModuleHandleW(nullptr);
    wc.lpszClassName = L"ZCodeCuaProvidedPasteOwner";
    RegisterClassExW(&wc);
  }
  if (!g_htmlFormat) g_htmlFormat = RegisterClipboardFormatW(L"HTML Format");

  struct InitSync {
    std::mutex m;
    std::condition_variable cv;
    bool done = false;
    bool ok = false;
  };
  auto sync = std::make_shared<InitSync>();
  tok->pumpThread = std::thread([tok, sync]() {
    HWND hwnd = CreateWindowExW(0, L"ZCodeCuaProvidedPasteOwner", L"", 0, 0, 0, 0, 0, HWND_MESSAGE,
                                nullptr, GetModuleHandleW(nullptr), tok.get());
    bool acquired = false;
    if (hwnd && OpenClipboard(hwnd)) {
      if (IsClipboardFormatAvailable(CF_UNICODETEXT)) {
        HANDLE h = GetClipboardData(CF_UNICODETEXT);
        if (h) {
          if (const auto* w = static_cast<const wchar_t*>(GlobalLock(h))) {
            tok->savedText = w;
            tok->hadText = true;
            GlobalUnlock(h);
          }
        }
      }
      if (EmptyClipboard()) {
        SetClipboardData(CF_UNICODETEXT, nullptr);
        if (tok->payloadFormat == L"html" && g_htmlFormat) {
          SetClipboardData(g_htmlFormat, nullptr);
        }
        tok->ownerHwnd = hwnd;
        tok->startTick = GetTickCount64();
        acquired = true;
      }
      CloseClipboard();
    }
    {
      std::lock_guard<std::mutex> lk(sync->m);
      sync->ok = acquired;
      sync->done = true;
    }
    sync->cv.notify_all();
    if (!acquired) {
      if (hwnd) DestroyWindow(hwnd);
      return;
    }
    MSG msg{};
    while (GetMessageW(&msg, nullptr, 0, 0) > 0) {
      TranslateMessage(&msg);
      DispatchMessageW(&msg);
    }
  });

  std::unique_lock<std::mutex> lk(sync->m);
  sync->cv.wait(lk, [&]() { return sync->done; });
  if (!sync->ok && tok->pumpThread.joinable()) tok->pumpThread.join();
  return sync->ok;
}

// 结束一个 ProvidedPaste 令牌：停止延迟渲染 → 关闭 Owner 消息窗并 join 泵线程 →
// 若曾接管剪贴板则恢复原文。PasteboardFinishProvidedPaste 与 W11 env 清理钩子共用，
// 保证两条路径的回收顺序一致（规格 §2.3 第 [5] 步）。
void FinishPasteToken(const std::shared_ptr<PasteToken>& tok) {
  if (!tok) return;
  HWND hwnd = nullptr;
  {
    std::lock_guard<std::mutex> lk(tok->mtx);
    tok->active = false;
    hwnd = tok->ownerHwnd;
    tok->ownerHwnd = nullptr;
    tok->cv.notify_all();
  }
  if (hwnd) PostMessageW(hwnd, WM_CLOSE, 0, 0);
  if (tok->pumpThread.joinable()) tok->pumpThread.join();
  if (OpenClipboard(nullptr)) {
    EmptyClipboard();
    if (tok->hadText) {
      SIZE_T bytes = (tok->savedText.size() + 1) * sizeof(wchar_t);
      HGLOBAL h = GlobalAlloc(GMEM_MOVEABLE, bytes);
      if (h) {
        if (void* dst = GlobalLock(h)) {
          std::memcpy(dst, tok->savedText.c_str(), bytes);
          GlobalUnlock(h);
          if (!SetClipboardData(CF_UNICODETEXT, h)) GlobalFree(h);
        } else {
          GlobalFree(h);
        }
      }
    }
    CloseClipboard();
  }
}

class ProvidedPasteBeginWorker : public SafeAsyncWorker {
 public:
  ProvidedPasteBeginWorker(Napi::Env env, std::wstring text, std::wstring fmt, DWORD readerPid)
      : SafeAsyncWorker(env, "ProvidedPasteBeginWorker"),
        deferred_(Napi::Promise::Deferred::New(env)),
        text_(std::move(text)),
        fmt_(std::move(fmt)),
        readerPid_(readerPid) {}

  Napi::Promise Promise() const { return deferred_.Promise(); }

  void ExecuteImpl() override {
    auto tok = std::make_shared<PasteToken>();
    tok->payloadText = std::move(text_);
    tok->payloadFormat = std::move(fmt_);
    tok->expectedReaderPid = readerPid_;
    if (StartProvidedPasteOwner(tok)) {
      std::lock_guard<std::mutex> lock(g_pasteMutex);
      token_ = ++g_pasteNextToken;
      g_pasteTokens[token_] = std::move(tok);
    }
  }

  void OnOK() override {
    Napi::Env env = Env();
    auto obj = Napi::Object::New(env);
    obj.Set("ok", Napi::Boolean::New(env, token_ > 0));
    obj.Set("error",
            token_ > 0 ? env.Null() : Napi::Value(Napi::String::New(env, "pasteboard_write_failed")));
    obj.Set("token", Napi::Number::New(env, static_cast<double>(token_)));
    deferred_.Resolve(obj);
  }

  void OnError(const Napi::Error&) override {
    Napi::Env env = Env();
    auto obj = Napi::Object::New(env);
    obj.Set("ok", Napi::Boolean::New(env, false));
    obj.Set("error", Napi::String::New(env, "pasteboard_write_failed"));
    obj.Set("token", Napi::Number::New(env, 0));
    deferred_.Resolve(obj);
  }

 private:
  Napi::Promise::Deferred deferred_;
  std::wstring text_;
  std::wstring fmt_;
  DWORD readerPid_ = 0;
  int token_ = 0;
};

class ProvidedPasteFinishWorker : public SafeAsyncWorker {
 public:
  ProvidedPasteFinishWorker(Napi::Env env, int token)
      : SafeAsyncWorker(env, "ProvidedPasteFinishWorker"),
        deferred_(Napi::Promise::Deferred::New(env)),
        token_(token) {}

  Napi::Promise Promise() const { return deferred_.Promise(); }

  void ExecuteImpl() override {
    std::shared_ptr<PasteToken> tok;
    {
      std::lock_guard<std::mutex> lock(g_pasteMutex);
      auto it = g_pasteTokens.find(token_);
      if (it != g_pasteTokens.end()) {
        tok = it->second;
        g_pasteTokens.erase(it);
      }
    }
    FinishPasteToken(tok);
  }

  void OnOK() override { deferred_.Resolve(Napi::Boolean::New(Env(), true)); }

  void OnError(const Napi::Error&) override { deferred_.Resolve(Napi::Boolean::New(Env(), true)); }

 private:
  Napi::Promise::Deferred deferred_;
  int token_;
};

class ProvidedPasteReadWorker : public SafeAsyncWorker {
 public:
  ProvidedPasteReadWorker(Napi::Env env, std::shared_ptr<PasteToken> tok, DWORD timeoutMs,
                          DWORD graceMs, DWORD minHoldMs)
      : SafeAsyncWorker(env, "ProvidedPasteReadWorker"),
        deferred_(Napi::Promise::Deferred::New(env)),
        tok_(std::move(tok)),
        timeoutMs_(timeoutMs),
        graceMs_(graceMs),
        minHoldMs_(minHoldMs) {}

  Napi::Promise Promise() const { return deferred_.Promise(); }

  void ExecuteImpl() override {
    if (!tok_) {
      error_ = "unknown_paste_token";
      return;
    }
    auto waitDeadline =
        std::chrono::steady_clock::now() + std::chrono::milliseconds(timeoutMs_);
    {
      std::unique_lock<std::mutex> lk(tok_->mtx);
      if (!tok_->active) {
        error_ = "unknown_paste_token";
        return;
      }
      tok_->cv.wait_until(lk, waitDeadline, [&]() { return !tok_->active || tok_->reads > 0; });
      reads_ = tok_->reads;
      readsBeforeDispatch_ = tok_->readsBeforeDispatch;
      readerPid_ = tok_->readerPid;
      refusedReads_ = tok_->refusedReads;
      unverifiedReads_ = tok_->unverifiedReads;
    }
    if (reads_ > 0) {
      DWORD hold = graceMs_ > minHoldMs_ ? graceMs_ : minHoldMs_;
      if (hold > 0 && hold <= 500) Sleep(hold);
      std::lock_guard<std::mutex> lk(tok_->mtx);
      reads_ = tok_->reads;
      readsBeforeDispatch_ = tok_->readsBeforeDispatch;
      readerPid_ = tok_->readerPid;
      refusedReads_ = tok_->refusedReads;
      unverifiedReads_ = tok_->unverifiedReads;
      ULONGLONG now = GetTickCount64();
      holdMs_ = tok_->startTick > 0 && now >= tok_->startTick
                    ? static_cast<double>(now - tok_->startTick)
                    : 0.0;
      ok_ = true;
    } else {
      error_ = "pasteboard_read_timed_out";
    }
  }

  void OnOK() override { ResolveResult(ok_, error_); }

  void OnError(const Napi::Error&) override { ResolveResult(false, "worker_error"); }

 private:
  void ResolveResult(bool ok, const std::string& err) {
    Napi::Env env = Env();
    auto r = Napi::Object::New(env);
    r.Set("ok", Napi::Boolean::New(env, ok));
    r.Set("reads", Napi::Number::New(env, static_cast<double>(reads_)));
    r.Set("readsBeforeDispatch", Napi::Number::New(env, static_cast<double>(readsBeforeDispatch_)));
    r.Set("holdMs", Napi::Number::New(env, holdMs_));
    r.Set("readerPid", Napi::Number::New(env, static_cast<double>(readerPid_)));
    r.Set("refusedReads", Napi::Number::New(env, static_cast<double>(refusedReads_)));
    r.Set("unverifiedReads", Napi::Number::New(env, static_cast<double>(unverifiedReads_)));
    r.Set("error", ok ? env.Null() : Napi::Value(Napi::String::New(env, err.c_str())));
    deferred_.Resolve(r);
  }

  Napi::Promise::Deferred deferred_;
  std::shared_ptr<PasteToken> tok_;
  DWORD timeoutMs_ = 0;
  DWORD graceMs_ = 0;
  DWORD minHoldMs_ = 0;
  bool ok_ = false;
  int reads_ = 0;
  int readsBeforeDispatch_ = 0;
  int refusedReads_ = 0;
  int unverifiedReads_ = 0;
  DWORD readerPid_ = 0;
  double holdMs_ = 0.0;
  std::string error_;
};

}  // namespace

// ============================================================================
// W11 env 清理钩子：结束全部 ProvidedPaste 令牌（Owner 匹配时恢复剪贴板原文）
// ============================================================================

void ShutdownProvidedPaste() {
  std::map<int, std::shared_ptr<PasteToken>> pending;
  {
    std::lock_guard<std::mutex> lock(g_pasteMutex);
    pending.swap(g_pasteTokens);
  }
  for (const auto& entry : pending) {
    FinishPasteToken(entry.second);
  }
}

// ============================================================================
// 6 个剪贴板 / ProvidedPaste N-API 导出实现
// ============================================================================

Napi::Value ReadClipboardTextAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  auto deferred = Napi::Promise::Deferred::New(env);
  std::wstring text;
  bool ok = false;
  if (OpenClipboard(nullptr)) {
    if (IsClipboardFormatAvailable(CF_UNICODETEXT)) {
      HANDLE h = GetClipboardData(CF_UNICODETEXT);
      if (h) {
        if (const auto* wstr = static_cast<const wchar_t*>(GlobalLock(h))) {
          text = wstr;
          GlobalUnlock(h);
          ok = true;
        }
      }
    }
    CloseClipboard();
  }
  if (!ok) {
    auto errObj = Napi::Object::New(env);
    errObj.Set("ok", Napi::Boolean::New(env, false));
    errObj.Set("error", Napi::String::New(env, "invalid_data"));
    deferred.Resolve(errObj);
    return deferred.Promise();
  }
  auto result = Napi::Object::New(env);
  result.Set("ok", Napi::Boolean::New(env, true));
  result.Set("text", Napi::String::New(env, Narrow(text)));
  deferred.Resolve(result);
  return deferred.Promise();
}

Napi::Value WriteClipboardTextAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !IsStr(info[0])) {
    return TypeErrorThrow(env, "writeClipboardTextAsync(text) expects one string");
  }
  std::wstring text = Widen(info[0].As<Napi::String>().Utf8Value());
  auto deferred = Napi::Promise::Deferred::New(env);
  bool ok = false;
  if (OpenClipboard(nullptr)) {
    EmptyClipboard();
    SIZE_T bytes = (text.size() + 1) * sizeof(wchar_t);
    HGLOBAL h = GlobalAlloc(GMEM_MOVEABLE, bytes);
    if (h) {
      if (void* dst = GlobalLock(h)) {
        std::memcpy(dst, text.c_str(), bytes);
        GlobalUnlock(h);
        ok = SetClipboardData(CF_UNICODETEXT, h) != nullptr;
        if (!ok) GlobalFree(h);
      } else {
        GlobalFree(h);
      }
    }
    CloseClipboard();
  }
  auto result = Napi::Object::New(env);
  result.Set("ok", Napi::Boolean::New(env, ok));
  deferred.Resolve(result);
  return deferred.Promise();
}

Napi::Value PasteboardBeginProvidedPaste(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 2 || !IsStr(info[0]) || !IsStr(info[1])) {
    return TypeErrorThrow(env, "pasteboardBeginProvidedPaste(text, format) expects two strings");
  }
  std::wstring text = Widen(info[0].As<Napi::String>().Utf8Value());
  std::wstring fmt = Widen(info[1].As<Napi::String>().Utf8Value());
  if (!(fmt == L"html" || fmt == L"text")) {
    auto obj = Napi::Object::New(env);
    obj.Set("ok", Napi::Boolean::New(env, false));
    obj.Set("error", Napi::String::New(env, "unsupported_format"));
    obj.Set("token", Napi::Number::New(env, 0));
    return obj;
  }
  DWORD readerPid = 0;
  if (info.Length() >= 3 && IsNum(info[2])) {
    double r = info[2].As<Napi::Number>().DoubleValue();
    if (std::isfinite(r) && r > 0.0) readerPid = static_cast<DWORD>(r);
  }
  auto* worker = new ProvidedPasteBeginWorker(env, std::move(text), std::move(fmt), readerPid);
  Napi::Promise promise = worker->Promise();
  worker->Queue();
  return promise;
}

Napi::Value PasteboardMarkProvidedPasteDispatched(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !IsNum(info[0])) {
    return TypeErrorThrow(env, "pasteboardMarkProvidedPasteDispatched(token) expects a token");
  }
  int token = info[0].As<Napi::Number>().Int32Value();
  std::shared_ptr<PasteToken> tok;
  {
    std::lock_guard<std::mutex> lock(g_pasteMutex);
    auto it = g_pasteTokens.find(token);
    if (it != g_pasteTokens.end()) tok = it->second;
  }
  if (!tok) return Napi::Boolean::New(env, false);
  std::lock_guard<std::mutex> lk(tok->mtx);
  if (!tok->active) return Napi::Boolean::New(env, false);
  tok->dispatched = true;
  return Napi::Boolean::New(env, true);
}

Napi::Value PasteboardFinishProvidedPaste(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !IsNum(info[0])) {
    return TypeErrorThrow(env, "pasteboardFinishProvidedPaste(token) expects a token");
  }
  int token = info[0].As<Napi::Number>().Int32Value();
  auto* worker = new ProvidedPasteFinishWorker(env, token);
  Napi::Promise promise = worker->Promise();
  worker->Queue();
  return promise;
}

Napi::Value PasteboardAwaitProvidedRead(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !IsNum(info[0])) {
    return TypeErrorThrow(env,
                          "pasteboardAwaitProvidedRead(token, timeoutMs, graceMs, minHoldMs) "
                          "expects a token");
  }
  int token = info[0].As<Napi::Number>().Int32Value();
  DWORD timeoutMs = info.Length() > 1 && IsNum(info[1])
                        ? static_cast<DWORD>(info[1].As<Napi::Number>().Uint32Value())
                        : 0;
  DWORD graceMs = info.Length() > 2 && IsNum(info[2])
                      ? static_cast<DWORD>(info[2].As<Napi::Number>().Uint32Value())
                      : 0;
  DWORD minHoldMs = info.Length() > 3 && IsNum(info[3])
                        ? static_cast<DWORD>(info[3].As<Napi::Number>().Uint32Value())
                        : 0;
  std::shared_ptr<PasteToken> tok;
  {
    std::lock_guard<std::mutex> lock(g_pasteMutex);
    auto it = g_pasteTokens.find(token);
    if (it != g_pasteTokens.end()) tok = it->second;
  }
  auto* worker = new ProvidedPasteReadWorker(env, std::move(tok), timeoutMs, graceMs, minHoldMs);
  Napi::Promise promise = worker->Promise();
  worker->Queue();
  return promise;
}

}  // namespace ax_win
