// S2b（台账 116 第二块、win 规格 §17.2）：钉住 Windows 原生源码里 7 项导入差集回官方的写法。这里只能钉住源码的文字；
// 产物本身以虚拟机里现编之后的 PE 门禁为准（check-win-pe-baseline.mjs --stage=align-4.2.0 的 align.regular-import-exact，
// 以及按 DLL 比对的导入差集为空）。
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const PKG_DIR = fileURLToPath(new URL("..", import.meta.url));
const read = (...parts) => fs.readFileSync(path.join(PKG_DIR, ...parts), "utf8");
const WIN_DIR = path.join(PKG_DIR, "native", "reverse", "src", "win");
const SOURCE_NAMES = fs
  .readdirSync(WIN_DIR)
  .filter((name) => /\.(cc|h)$/.test(name))
  .sort();
const source = (name) => fs.readFileSync(path.join(WIN_DIR, name), "utf8");
const eachSource = (fn) => {
  for (const name of SOURCE_NAMES) fn(name, source(name));
};

// 注释换成空格（长度不变、换行保留）：字符串与字符字面量原样保留，里面的 // 与 /* 不算注释。
// 下面的查找都对这种「抹掉注释的文本」做，所以下标前后一致；「不得出现」一类断言也对着它做，
// 这样注释里引用被撤回的写法不会让用例误报。
function blankComments(text) {
  const out = Array.from(text);
  let state = "code";
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];
    if (state === "line") {
      if (ch === "\n") state = "code";
      else out[i] = " ";
    } else if (state === "block") {
      if (ch === "*" && next === "/") {
        out[i] = " ";
        out[i + 1] = " ";
        state = "code";
        i += 1;
      } else if (ch !== "\n") {
        out[i] = " ";
      }
    } else if (state === "string" || state === "char") {
      if (ch === "\\") i += 1;
      else if ((state === "string" && ch === '"') || (state === "char" && ch === "'"))
        state = "code";
    } else if (ch === "/" && next === "/") {
      state = "line";
      out[i] = " ";
      out[i + 1] = " ";
      i += 1;
    } else if (ch === "/" && next === "*") {
      state = "block";
      out[i] = " ";
      out[i + 1] = " ";
      i += 1;
    } else if (ch === '"') {
      state = "string";
    } else if (ch === "'") {
      state = "char";
    }
  }
  return out.join("");
}

// 从 start 起找到代码里的第一个 { ，按括号配对取到这一层的花括号体（不含首尾花括号）。
// 字符串与字符字面量里的括号不计。找不到返回 null。
function braceBody(text, start) {
  return braceBodyClean(blankComments(text), start);
}
// 同上，但要求传进来的文本已经抹掉注释。
function braceBodyClean(clean, start) {
  let state = "code";
  let depth = 0;
  let open = -1;
  for (let i = start; i < clean.length; i += 1) {
    const ch = clean[i];
    if (state === "string" || state === "char") {
      if (ch === "\\") i += 1;
      else if ((state === "string" && ch === '"') || (state === "char" && ch === "'"))
        state = "code";
      continue;
    }
    if (ch === '"') state = "string";
    else if (ch === "'") state = "char";
    else if (ch === "{") {
      if (depth === 0) open = i;
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        assert.ok(open >= 0, "花括号不配对");
        return { body: clean.slice(open + 1, i), open, close: i };
      }
    }
  }
  return null;
}

// 在 text 里找 marker（要求恰好出现 hits 次，默认 1 次），返回紧跟其后的花括号体。
function bodyAfter(text, marker, hits = 1) {
  const clean = blankComments(text);
  const found = [...clean.matchAll(new RegExp(marker.source ?? marker, "g"))];
  assert.equal(found.length, hits, `${marker} 应出现 ${hits} 次，实际 ${found.length} 次`);
  const bodies = found.map((m) => braceBodyClean(clean, m.index));
  assert.ok(bodies.every(Boolean), `${marker} 之后找不到配对的花括号体`);
  return bodies;
}

// 类体：从 class／struct <名字> 那一行起的花括号体。
function classBody(text, name) {
  const clean = blankComments(text);
  const m = new RegExp(`\\b(class|struct) ${name}\\b`).exec(clean);
  assert.ok(m, `找不到 class ${name}`);
  const body = braceBodyClean(clean, m.index);
  assert.ok(body, `class ${name} 之后找不到配对的花括号体`);
  return body;
}

// 某个下标所在的函数：从下标往上找最近的「函数头 + {」，且它的花括号体包含这个下标。
// 再往上找包含它的最近的 class，有就返回「类::函数」，没有就返回函数名。
const NOT_A_FUNCTION = new Set([
  "if",
  "for",
  "while",
  "switch",
  "catch",
  "return",
  "sizeof",
  "defined",
  "alignof",
  "decltype",
]);
function enclosingFunction(text, index) {
  const clean = blankComments(text);
  const header =
    /([A-Za-z_]\w*)\s*\([^;{}()]*\)\s*(?:const\s*)?(?:noexcept\s*)?(?:override\s*)?\{/g;
  // 从近往远找：最近的那个函数头，只要它的花括号体包含这个下标，就是所在函数。
  const headers = [...clean.slice(0, index + 1).matchAll(header)].filter(
    (m) => !NOT_A_FUNCTION.has(m[1]),
  );
  const owners = [
    ...clean.slice(0, index + 1).matchAll(/\b(?:class|struct) ([A-Za-z_]\w*)\b[^{;]*\{/g),
  ];
  const contains = (m) => {
    const body = braceBodyClean(clean, m.index);
    return body !== null && body.open < index && index < body.close;
  };
  const best = [...headers].reverse().find(contains);
  assert.ok(best, `下标 ${index} 不在任何函数体里`);
  const owner = [...owners].reverse().find(contains);
  return owner ? `${owner[1]}::${best[1]}` : best[1];
}

// 某个调用（函数名加左括号）的全部调用点所在的函数。声明与定义不算调用：判定办法是看名字前面、上一个 ; { }
// 之后的那一段是不是「只有一个类型记号加空白」（声明与定义的返回类型一定在；return／co_await 这类关键字后面跟的是调用）。
const CALL_KEYWORDS = new Set([
  "return",
  "co_return",
  "co_await",
  "co_yield",
  "case",
  "goto",
  "throw",
  "delete",
  "else",
  "do",
  "using",
]);
function isDefinitionPrefix(prefix) {
  const m = /^\s*([A-Za-z_]\w*)[\w:<>,*&\s]*$/.exec(prefix);
  return m !== null && !CALL_KEYWORDS.has(m[1]);
}
function callSites(text, name) {
  const clean = blankComments(text);
  const out = [];
  for (const m of clean.matchAll(new RegExp(`(?<![\\w:])${name}\\s*\\(`, "g"))) {
    const boundary = Math.max(
      clean.lastIndexOf(";", m.index),
      clean.lastIndexOf("{", m.index),
      clean.lastIndexOf("}", m.index),
    );
    if (isDefinitionPrefix(clean.slice(boundary + 1, m.index))) continue;
    out.push(enclosingFunction(clean, m.index));
  }
  return out.sort();
}

const count = (text, re) => [...text.matchAll(re)].length;

test("S2b-0 取函数体与找所在函数的辅助：注释与字符串里的括号不计", () => {
  const sample = [
    "int f(int a /* { */) {", // 函数头，注释里有一个 {
    '  const char* s = "}"; // {',
    "  if (a) {",
    "    g(a);",
    "  }",
    "  return a;",
    "}",
    "struct S {",
    "  void m() const { h(1); }",
    "};",
    "int decl(int x);",
  ].join("\n");
  const body = braceBody(sample, sample.indexOf("int f("));
  assert.equal(body.body.includes("g(a);"), true);
  assert.equal(enclosingFunction(sample, sample.indexOf("g(a);")), "f");
  assert.equal(enclosingFunction(sample, sample.indexOf("h(1);")), "S::m");
  // 抹掉注释之后长度不变（下标才能前后一致）；连续空格压成一个再比。
  const flat = (s) => s.replace(/ +/g, " ");
  const s1 = blankComments("a /* x */ b // y\nc");
  assert.equal(s1.length, "a /* x */ b // y\nc".length);
  assert.equal(flat(s1), "a b \nc");
  assert.equal(blankComments('a "http://x/*y*/" b'), 'a "http://x/*y*/" b');
  const s2 = blankComments("char c = '{'; // }\nint z;");
  assert.equal(s2.length, "char c = '{'; // }\nint z;".length);
  assert.equal(flat(s2), "char c = '{'; \nint z;");
  assert.deepEqual(callSites(sample, "g"), ["f"]);
  assert.deepEqual(callSites(sample, "h"), ["S::m"]);
  assert.deepEqual(callSites(sample, "decl"), []);
});

test("S2b-1 D1：没有 std::call_once／once_flag；DWM 用函数内静态量；GetDpiForMonitor 每次现取", () => {
  eachSource((name, text) => {
    const code = blankComments(text);
    assert.equal(
      count(code, /std::(call_once|once_flag)\b/g),
      0,
      `${name} 里不应再有 std::call_once／once_flag`,
    );
  });
  const state = source("ax_win_state.cc");
  const dwm = bodyAfter(state, /HRESULT DynamicDwmGetWindowAttribute\(/)[0].body;
  assert.match(dwm, /static const HMODULE \w+ = LoadLibraryW\(L"dwmapi\.dll"\);/);
  assert.match(
    dwm,
    /static const [\w:]+ \w+ =\s*\w+ \? reinterpret_cast<[\w:]+>\(\s*GetProcAddress\(\w+, "DwmGetWindowAttribute"\)\)\s*: nullptr;/,
  );
  const dpi = bodyAfter(state, /HRESULT DynamicGetDpiForMonitor\(/)[0].body;
  assert.match(dpi, /LoadLibraryW\(L"Shcore\.dll"\)/);
  assert.match(dpi, /GetProcAddress\(\w+, "GetDpiForMonitor"\)/);
  assert.match(dpi, /FreeLibrary\(/);
  assert.doesNotMatch(
    dpi,
    /\bstatic\b/,
    "GetDpiForMonitor 不缓存：官方 displays 每次都 LoadLibraryW／GetProcAddress／FreeLibrary",
  );
});

test("S2b-2 D2：Windows 目标定义 UNICODE／_UNICODE（延迟加载钩子因此用 GetModuleHandleW）", () => {
  const gypText = read("native", "reverse", "binding.gyp");
  let json = "";
  let inString = false;
  for (let i = 0; i < gypText.length; i += 1) {
    const ch = gypText[i];
    if (inString) {
      json += ch;
      if (ch === "\\") {
        json += gypText[i + 1] ?? "";
        i += 1;
      } else if (ch === '"') inString = false;
    } else if (ch === '"') {
      inString = true;
      json += ch;
    } else if (ch === "#") {
      while (i < gypText.length && gypText[i] !== "\n") i += 1;
      json += "\n";
    } else if (ch === ",") {
      let j = i + 1;
      while (j < gypText.length && /\s/.test(gypText[j])) j += 1;
      if (gypText[j] !== "}" && gypText[j] !== "]") json += ch;
    } else json += ch;
  }
  const target = JSON.parse(json).targets.find((t) => t.target_name === "ax_native_win");
  assert.ok(target, "binding.gyp 里应有 ax_native_win 目标");
  assert.ok(Array.isArray(target.defines), "Windows 目标应有 defines");
  assert.ok(
    target.defines.includes("UNICODE"),
    `defines 应有 UNICODE，实际 ${JSON.stringify(target.defines)}`,
  );
  assert.ok(
    target.defines.includes("_UNICODE"),
    `defines 应有 _UNICODE，实际 ${JSON.stringify(target.defines)}`,
  );
});

test("S2b-3 D3：默认 OnWinrtError 不调 message()，只按错误码出文案", () => {
  eachSource((name, text) => {
    assert.equal(
      count(blankComments(text), /\.message\s*\(\)/g),
      0,
      `${name} 里不应再有 .message()`,
    );
  });
  const guard = bodyAfter(
    source("ax_win_shared.h"),
    /virtual void OnWinrtError\(const winrt::hresult_error& e\) \{/,
  )[0].body;
  assert.match(guard, /e\.code\(\)/);
  assert.match(guard, /SetError\(/);
});

test("S2b-4 A1：守卫看整数模式值是否等于 1，线程级 DPI 上下文走静态导入；两个动态包装与字串模式值都撤掉", () => {
  const shared = source("ax_win_shared.h");
  const guard = classBody(shared, "ScopedDpiAwareness").body;
  assert.match(guard, /g_dpi_awareness_mode\.load\([^)]*\)\s*==\s*(?:1|kDpiModeThread)\b/);
  assert.match(guard, /SetThreadDpiAwarenessContext\(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2\)/);
  assert.match(guard, /SetThreadDpiAwarenessContext\(prev_\)/);
  assert.doesNotMatch(guard, /Dynamic/);
  eachSource((name, text) => {
    const code = blankComments(text);
    assert.equal(
      count(code, /Dynamic(?:SetThreadDpiAwarenessContext|SetProcessDpiAwarenessContext)/g),
      0,
      `${name} 里不应再有 DPI 的动态包装`,
    );
    assert.equal(
      count(code, /g_dpi_awareness_scope/g),
      0,
      `${name} 里不应再有字串模式值 g_dpi_awareness_scope`,
    );
  });
});

const GUARDED_WORKERS = [
  "ClipboardReadWorker",
  "ClipboardWriteWorker",
  "ProvidedPasteBeginWorker",
  "ProvidedPasteReadWorker",
  "ProvidedPasteFinishWorker",
  "PostMessageClickWorker",
  "PostMessageKeyWorker",
  "PostMessageCharWorker",
  "PostMessageScrollWorker",
  "PostMessageDragWorker",
  "InstalledApplicationsWorker",
  "LaunchApplicationWorker",
  "TypeTextOutcomeWorker",
  "WinBoolWorker",
  "ApplicationIconWorker",
  "SetValueReadbackWorker",
  "ElementValueReadWorker",
  "AccelInvokeWorker",
  "PatternCallWorker",
  "HitTestInvokeWorker",
  "ScreenCaptureCompositeWorker",
  "ScreenCaptureWorker",
];

test("S2b-5 A2：守卫落在 22 个工作类的 ExecuteImpl 第一行；基类 Execute、listWindows 与其余工作类都没有", () => {
  const findClass = (name) => {
    for (const file of SOURCE_NAMES) {
      if (new RegExp(`\\bclass ${name}\\b`).test(source(file))) return [file, source(file)];
    }
    return [null, null];
  };
  const guardDecl = /ScopedDpiAwareness\s+\w+\s*;/g;
  let total = 0;
  const where = [];
  for (const name of GUARDED_WORKERS) {
    const [file, text] = findClass(name);
    assert.ok(file, `找不到 class ${name}`);
    const body = classBody(text, name).body;
    const impl = bodyAfter(body, /void ExecuteImpl\(\) override \{/)[0].body;
    assert.match(
      impl.trimStart(),
      /^ScopedDpiAwareness \w+;/,
      `${name}::ExecuteImpl 的第一句应是 ScopedDpiAwareness 守卫`,
    );
    assert.equal(count(blankComments(body), guardDecl), 1, `${name} 里应恰有一处守卫`);
    total += count(blankComments(body), guardDecl);
    where.push(name);
  }
  // 官方带守卫、我方不是工作类的三处：UIA 线程入口、两个同步导出。
  const uia = source("ax_win_uia.cc");
  const watchdog = bodyAfter(uia, /WatchdogWaitStatus RunWithUiaWatchdog\(/)[0].body;
  assert.equal(
    count(blankComments(watchdog), guardDecl),
    1,
    "RunWithUiaWatchdog 的线程入口应有一处守卫",
  );
  const capture = source("screen_capture_win.cc");
  const probe = bodyAfter(
    capture,
    /Napi::Value ScreenCaptureProbeWindows\(const Napi::CallbackInfo&(?: \w+)?\) \{/,
  )[0].body;
  assert.equal(count(blankComments(probe), guardDecl), 1, "ScreenCaptureProbeWindows 应有一处守卫");
  const menu = source("surface_menu_win.cc");
  const enumerate = bodyAfter(
    menu,
    /Napi::Value EnumerateSurfacesForFrame\(const Napi::CallbackInfo&(?: \w+)?\) \{/,
  )[0].body;
  assert.equal(
    count(blankComments(enumerate), guardDecl),
    1,
    "EnumerateSurfacesForFrame 应有一处守卫",
  );
  total += 3;
  // 全工程恰好 25 处：多一处少一处都不过。
  let all = 0;
  eachSource((_name, text) => {
    all += count(blankComments(text), guardDecl);
  });
  assert.equal(
    all,
    total,
    `src/win 里应恰好 ${total} 处 ScopedDpiAwareness 守卫对象，实际 ${all} 处`,
  );
  // 不该有的：基类 Execute 与 listWindows。
  const base = classBody(source("ax_win_shared.h"), "SafeAsyncWorker").body;
  assert.equal(count(blankComments(base), guardDecl), 0, "SafeAsyncWorker::Execute 里不应再挂守卫");
  const module = source("ax_win_module.cc");
  const listWindows = bodyAfter(
    module,
    /Napi::Value ListWindows\(const Napi::CallbackInfo&(?: \w+)?\) \{/,
  )[0].body;
  assert.equal(count(blankComments(listWindows), guardDecl), 0, "listWindows 两边都没有守卫");
});

test("S2b-6 A3：InitDpiAwareness 直接静态调用线程级入口、进程级就地取函数；dpiAwarenessInfo 按官方映射翻字串", () => {
  const state = source("ax_win_state.cc");
  const init = bodyAfter(state, /void InitDpiAwareness\(\) \{/)[0].body;
  assert.match(init, /GetModuleHandleW\(L"user32\.dll"\)/);
  assert.match(init, /GetProcAddress\([^,]+, "SetProcessDpiAwarenessContext"\)/);
  assert.match(init, /SetThreadDpiAwarenessContext\(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2\)/);
  assert.match(init, /SetProcessDPIAware\(\)/);
  const module = source("ax_win_module.cc");
  const info = bodyAfter(
    module,
    /Napi::Value DpiAwarenessInfo\(const Napi::CallbackInfo&(?: \w+)?\) \{/,
  )[0].body;
  const order = ['"thread"', '"process"', '"none"'].map((literal) => info.indexOf(literal));
  assert.ok(
    order.every((at) => at >= 0),
    `dpiAwarenessInfo 里应有三个字串，实际 ${order}`,
  );
  assert.ok(order[0] < order[1] && order[1] < order[2], "字串顺序应是 thread、process、none");
  assert.match(info, /g_dpi_awareness_mode/);
});

test("S2b-7 B1：取进程映像路径有两个函数——K32 版缓冲 MAX_PATH，QueryFullProcessImageNameW 版缓冲 32768", () => {
  const state = source("ax_win_state.cc");
  const k32 = bodyAfter(state, /std::wstring ProcessImagePathK32\(DWORD pid\) \{/)[0].body;
  assert.match(k32, /OpenProcess\(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid\)/);
  assert.match(
    k32,
    /ScopedHandle h\(OpenProcess\(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid\)\)/,
  );
  assert.match(k32, /K32GetModuleFileNameExW\([^;]*MAX_PATH[^;]*\);/);
  assert.doesNotMatch(k32, /QueryFullProcessImageNameW|kProcessImageNameBufWchars/);
  const full = bodyAfter(state, /std::wstring QueryProcessImagePath\(DWORD pid\) \{/)[0].body;
  assert.match(full, /QueryFullProcessImageNameW\(/);
  assert.match(full, /kProcessImageNameBufWchars/);
  assert.doesNotMatch(full, /K32/);
});

test("S2b-8 B2：14 处调用点按所在导出归位——11 处 K32 版、3 处 QueryFullProcessImageNameW 版", () => {
  // 官方对 0x18000cd60 的 11 处直接调用（2026-12-14 用 call-census.py 重数，win 规格 §17.8.6）：
  // processExecutablePath 0x18000cf96、MakeWindowEntry 0x18000fe03、screenCaptureProbeWindows 0x180022b30、
  // enumerateSurfacesForFrame ×3、frameWindowContext 0x180029380、windowsOperationScene 0x18002ae11、
  // 图标工作类的帮助函数 0x180044814、activateApplication 0x1800469b7（核对第 2 参）、activateWindow 0x1800478d8。
  // 官方的顶层窗口枚举（0x18000c5e0）不取映像路径，所以这里没有枚举函数（第八块删掉了专用的 EnumTopWindows，
  // activateApplication 改用 EnumVisibleAppWindows）；activateWindow 那一处自第八块起内联在
  // app_launch_win.cc:ActivateWindow 里（官方就是内联的）。
  const expectedK32 = [
    "app_launch_win.cc:ActivateApplication",
    "app_launch_win.cc:ActivateWindow",
    "ax_win_module.cc:ProcessExecutablePath",
    "input_hook_win.cc:SceneWindowEntry",
    "screen_capture_win.cc:ApplicationIconWorker::ExecuteImpl",
    "screen_capture_win.cc:ScreenCaptureProbeWindows",
    "surface_menu_win.cc:EnumerateSurfacesForFrame",
    "surface_menu_win.cc:EnumerateSurfacesForFrame",
    "surface_menu_win.cc:EnumerateSurfacesForFrame",
    "surface_menu_win.cc:FrameWindowContext",
    "surface_menu_win.cc:MakeWindowEntry",
  ];
  const expectedFull = [
    "ax_win_state.cc:IsLockScreenOrLogonProcess",
    "screen_capture_win.cc:ScreenCaptureCompositeWorker::ExecuteImpl",
    "screen_capture_win.cc:ValidateRootWindow",
  ];
  const k32 = [];
  const full = [];
  eachSource((name, text) => {
    for (const fn of callSites(text, "ProcessImagePathK32")) k32.push(`${name}:${fn}`);
    for (const fn of callSites(text, "QueryProcessImagePath")) full.push(`${name}:${fn}`);
  });
  assert.deepEqual(k32.sort(), expectedK32);
  assert.deepEqual(full.sort(), expectedFull);
});

test("S2b-9 C1／C2：写值用 SysAllocString；读运行时 ID 用 SafeArrayAccessData／UnaccessData", () => {
  const uia = source("ax_win_uia.cc");
  const write = bodyAfter(uia, /bool WriteElementValue\(/)[0].body;
  assert.match(write, /SysAllocString\(/);
  const key = bodyAfter(
    uia,
    /std::string RuntimeIdKeyOrEmpty\(DWORD pid, IUIAutomationElement\* el\) \{/,
  )[0].body;
  assert.match(key, /SafeArrayAccessData\(/);
  assert.match(key, /SafeArrayUnaccessData\(/);
  const gen = bodyAfter(uia, /int QueryWindowGeneration\(HWND hwnd\) \{/)[0].body;
  assert.match(gen, /SafeArrayAccessData\(/);
  assert.match(gen, /SafeArrayUnaccessData\(/);
});

test("S2b-10 C3：命中测试的「或」条件用 SAFEARRAY 版，9 类控件类型顺序不变，每一遍扫描现建现放", () => {
  const uia = source("ax_win_uia.cc");
  const build = bodyAfter(uia, /bool BuildHitTestControlTypeOrCondition\(/)[0].body;
  assert.match(build, /SafeArrayCreateVector\(VT_UNKNOWN, 0, /);
  // 第三个实参是接口指针本身，不取地址（官方 0x18002fa80 把槽里的指针值直接装进 r8）。
  assert.match(build, /SafeArrayPutElement\(array, &i, raw\)/);
  assert.match(build, /CreateOrConditionFromArray\(/);
  const types = [
    "UIA_ButtonControlTypeId",
    "UIA_MenuItemControlTypeId",
    "UIA_HyperlinkControlTypeId",
    "UIA_TabItemControlTypeId",
    "UIA_ListItemControlTypeId",
    "UIA_CheckBoxControlTypeId",
    "UIA_RadioButtonControlTypeId",
    "UIA_SplitButtonControlTypeId",
    "UIA_TreeItemControlTypeId",
  ];
  const at = types.map((name) => build.indexOf(name));
  assert.ok(
    at.every((i) => i >= 0),
    `9 类控件类型应都在表里，实际 ${at}`,
  );
  assert.deepEqual(
    at,
    [...at].sort((a, b) => a - b),
    "9 类控件类型的顺序应与官方相同",
  );
  assert.match(build, /SafeArrayDestroy\(/);
  const hit = classBody(uia, "HitTestInvokeWorker").body;
  const impl = bodyAfter(hit, /void ExecuteImpl\(\) override \{/)[0].body;
  const loopAt = impl.search(/for \(int pass = 0; pass < 2/);
  const buildAt = impl.search(/BuildHitTestControlTypeOrCondition\(/);
  assert.ok(loopAt >= 0 && buildAt > loopAt, "「或」条件应建在两遍扫描的循环之内");
  assert.equal(
    count(impl, /SafeArrayCreateVector\(|SafeArrayPutElement\(/g),
    0,
    "SAFEARRAY 的拼装只在构建函数里",
  );
  assert.equal(
    count(impl, /BuildHitTestControlTypeOrCondition\(/g),
    1,
    "回退路径里只调一次（在循环体内）",
  );
});

test("S2b-11 C4：没有 VariantInit、SysAllocStringLen、SafeArrayGetElement、CreateOrConditionFromNativeArray", () => {
  eachSource((name, text) => {
    const code = blankComments(text);
    for (const api of [
      "VariantInit",
      "SysAllocStringLen",
      "SafeArrayGetElement",
      "CreateOrConditionFromNativeArray",
    ]) {
      assert.equal(
        count(code, new RegExp(`(?<![\\w:])${api}\\s*\\(`, "g")),
        0,
        `${name} 里不应再有 ${api}（`,
      );
    }
  });
});

test("S2b-12 producer_id：每次现算 <pid>:<进程创建 FILETIME>，没有一次性初始化", () => {
  const state = source("ax_win_state.cc");
  const body = bodyAfter(state, /std::string GetProducerId\(\) \{/)[0].body;
  assert.doesNotMatch(body, /\bstatic\b/);
  assert.equal(count(body, /GetCurrentProcessId\(\)/g), 2);
  assert.match(body, /QueryProcessStartTime\(GetCurrentProcessId\(\)\)/);
  eachSource((name, text) => {
    assert.equal(
      count(blankComments(text), /GetSystemTimeAsFileTime\s*\(/g),
      0,
      `${name} 里不应再用首次调用时刻的 FILETIME`,
    );
  });
});
