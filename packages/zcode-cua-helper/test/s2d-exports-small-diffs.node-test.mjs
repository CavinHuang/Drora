// S2a 第四块（台账 116、win 规格 §17.5）：钉住三处回到官方写法的源码口径，以及接口门禁新增的「导出函数形态」一项。
// 源码口径只能证明文字（证明不了产物）；产物在虚拟机里现编之后以 PE 门禁、导出面探针与门禁本身为准。
// 门禁那几条用假插件（普通模块）走真的门禁脚本：脚本按自己所在的目录找清单与 src，所以连清单一起拷进临时目录。
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const PKG_DIR = fileURLToPath(new URL("..", import.meta.url));
const read = (...parts) => fs.readFileSync(path.join(PKG_DIR, ...parts), "utf8");
const WIN_SRC_DIR = path.join(PKG_DIR, "native", "reverse", "src", "win");
const GATE = "check-ax-native-interface.mjs";

// 只留代码：去掉块注释与整行的 // 注释，免得注释里提到的名字（「原先用 X」）被当成代码。
function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^[ \t]*\/\/.*$/gm, "");
}

function winSources() {
  return fs
    .readdirSync(WIN_SRC_DIR)
    .filter((name) => name.endsWith(".cc") || name.endsWith(".h") || name.endsWith(".mm"))
    .map((name) => ({ name, text: fs.readFileSync(path.join(WIN_SRC_DIR, name), "utf8") }));
}

function sliceBetween(text, start, end, what) {
  const from = text.indexOf(start);
  const to = text.indexOf(end, from + start.length);
  assert.ok(from >= 0, `${what}：没找到起点 ${JSON.stringify(start)}`);
  assert.ok(to > from, `${what}：没找到终点 ${JSON.stringify(end)}`);
  assert.equal(text.indexOf(start, from + 1), -1, `${what}：起点出现不止一次`);
  return stripComments(text.slice(from, to));
}

function runGate(pkgDir, addonPath, env) {
  return spawnSync(process.execPath, [path.join(pkgDir, "tools", GATE), addonPath], {
    encoding: "utf8",
    env,
  });
}

function expectedNames(file) {
  return read("tools", file)
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
}

// 假的包布局：tools/ 下是门禁脚本与两份清单，src/ 是空目录（门禁会扫它）。
function makeFakePackage() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "s2d-gate-"));
  const pkg = path.join(root, "pkg");
  fs.mkdirSync(path.join(pkg, "tools"), { recursive: true });
  fs.mkdirSync(path.join(pkg, "src"), { recursive: true });
  for (const f of [GATE, "ax-native-expected-win.txt", "ax-native-expected.txt"]) {
    fs.copyFileSync(path.join(PKG_DIR, "tools", f), path.join(pkg, "tools", f));
  }
  return { root, pkg };
}

// 假插件：keys 每一项生成一个无名函数（经计算成员赋值，不带名字）。changes 里写了的键按其写法覆盖。
function writeFakeAddon(file, keys, changes) {
  const lines = ["const m = (module.exports = {});"];
  for (const key of keys) {
    const change = changes?.[key];
    if (change === "named") {
      lines.push(`m[${JSON.stringify(key)}] = function ${key}() {};`);
    } else if (change === "arity") {
      lines.push(`m[${JSON.stringify(key)}] = function (a, b) {};`);
    } else if (change === "value") {
      lines.push(`m[${JSON.stringify(key)}] = 42;`);
    } else {
      lines.push(`m[${JSON.stringify(key)}] = function () {};`);
    }
  }
  fs.writeFileSync(file, `${lines.join("\n")}\n`);
  return file;
}

test("S2d-1 登记 lambda：Windows 源码里唯一一处 Function::New 只带 env 与回调，不给函数值传名字", () => {
  const sources = winSources().map(({ name, text }) => ({ name, code: stripComments(text) }));
  const sites = sources.map(({ name, code }) => ({
    name,
    count: (code.match(/Napi::Function::New\(/g) ?? []).length,
  }));
  assert.deepEqual(
    sites.filter((s) => s.count > 0),
    [{ name: "ax_win_module.cc", count: 1 }],
    "Windows 源码里应当只有 ax_win_module.cc 一处 Function::New",
  );
  const moduleCode = sources.find((s) => s.name === "ax_win_module.cc").code;
  // 官方两处造函数值都不传名字（napi_create_function 的名字实参为空）；我方的第三参 utf8name 要去掉。
  assert.match(moduleCode, /Napi::Function::New\(env,\s*cb\)/);
  assert.ok(
    !/Napi::Function::New\(\s*env\s*,\s*cb\s*,/.test(moduleCode),
    "Function::New 不应再传第三个实参",
  );
  for (const { name, code } of sources) {
    assert.ok(!code.includes("napi_create_function("), `${name} 不应直接调 napi_create_function`);
  }
});

test("S2d-2 displays：x、y 初值 96，调用失败才把 x 置回 96，没有 GetDeviceCaps 回退", () => {
  const code = sliceBetween(
    read("native", "reverse", "src", "win", "ax_win_module.cc"),
    "Napi::Value Displays(const Napi::CallbackInfo& info) {",
    "Napi::Value CursorPoint(const Napi::CallbackInfo& info) {",
    "Displays",
  );
  // 官方 0x18001db5d／0x18001db65：[rsp+0x28]、[rsp+0x38] 都置 0x60。
  assert.match(code, /UINT dpi_x = 96;\s*UINT dpi_y = 96;/);
  // 官方 0x18001dba8 test eax,eax／jns：返回值为负才把 x 置回 0x60（0x18001dbac）。
  assert.match(
    code,
    /if \(FAILED\(DynamicGetDpiForMonitor\(mon, 0\s*, &dpi_x, &dpi_y\)\)\) \{\s*dpi_x = 96;\s*\}/,
  );
  assert.ok(!code.includes("GetDeviceCaps("), "官方 displays 全函数不调 GetDeviceCaps");
  assert.ok(!code.includes("LOGPIXELSX"), "官方 displays 不读 LOGPIXELSX");
  assert.ok(!code.includes("dpi_x = 0"), "官方没有把 x 置 0 的路径");
  assert.ok(!code.includes("if (!dpi_x)"), "官方没有「x 为 0 另取」的路径");
  // 官方 0x18001dbc9：除数是常量 0x4058000000000000（96.0）。
  assert.match(code, /static_cast<double>\(dpi_x\) \/ 96\.0/);
});

test("S2d-3 WriteElementValue：上限量 UTF-8 字节数、取模式用 GetCurrentPattern、失败判定不变", () => {
  const code = sliceBetween(
    read("native", "reverse", "src", "win", "ax_win_uia.cc"),
    "bool WriteElementValue(IUIAutomationElement* el, const std::string& value_utf8,",
    "enum class PerformActionKind : int",
    "WriteElementValue",
  );
  // 官方 0x180011228：cmp qword ptr [rdx+0x10], 0x10000（std::string 的 size()，UTF-8 字节数），在转换之前。
  const limitAt = code.indexOf("if (value_utf8.size() > kMaxTextValueUnits) return false;");
  assert.ok(limitAt >= 0, "长度上限应当量 value_utf8.size()");
  const widenAt = code.indexOf("const std::wstring wide = Widen(value_utf8);");
  assert.ok(widenAt > limitAt, "长度上限应当在转成宽字符之前");
  assert.equal(
    (code.match(/kMaxTextValueUnits/g) ?? []).length,
    1,
    "WriteElementValue 里长度上限只判一次（不再量转成 UTF-16 之后的单元数）",
  );
  // 官方 0x180011301 call [rax+0x80]：GetCurrentPattern(UIA_ValuePatternId 0x2712, &p)。
  assert.match(code, /IUnknown\* pattern = nullptr;/);
  assert.match(
    code,
    /const HRESULT pat_hr = el->GetCurrentPattern\(UIA_ValuePatternId, &pattern\);/,
  );
  assert.ok(
    !code.includes("GetCurrentPatternAs("),
    "官方用 GetCurrentPattern（下标 16），不是 GetCurrentPatternAs（下标 14）",
  );
  assert.ok(!code.includes("__uuidof(IUIAutomationValuePattern)"), "官方不做带接口 ID 的查询");
  assert.match(
    code,
    /IUIAutomationValuePattern\* vp =\s*static_cast<IUIAutomationValuePattern\*>\(static_cast<void\*>\(pattern\)\);/,
  );
  // 官方 0x1800113a6–0x1800113c7：0x80040204、非负、0x80004002 三者之一才算「不支持」。
  assert.match(
    code,
    /\(pat_hr == kUiaENotSupported \|\| pat_hr == E_NOINTERFACE \|\| SUCCEEDED\(pat_hr\)\)/,
  );
  // 之后的三步与顺序不变：只读即否、SysAllocString(缓冲)、attempted 在 SetValue 之前置真。
  assert.match(code, /vp->get_CurrentIsReadOnly\(&read_only\)/);
  assert.match(code, /BSTR b = SysAllocString\(wide\.c_str\(\)\);/);
  const attemptedAt = code.indexOf("if (out_attempted) *out_attempted = true;");
  assert.ok(attemptedAt >= 0, "官方 0x180011361–0x180011366：attempted 要置真");
  assert.ok(attemptedAt < code.indexOf("vp->SetValue(b)"), "attempted 在 SetValue 之前置真");
});

test("S2d-4 接口门禁：97 个无名函数、length 0 → 通过，并报出形态一行", () => {
  const { root, pkg } = makeFakePackage();
  try {
    const addon = writeFakeAddon(
      path.join(pkg, "fake-addon.cjs"),
      expectedNames("ax-native-expected-win.txt"),
    );
    const run = runGate(pkg, addon, { ...process.env, AX_NATIVE_EXPECTED_WIN: "1" });
    assert.equal(run.status, 0, `stdout:\n${run.stdout}\nstderr:\n${run.stderr}`);
    assert.match(run.stdout, /导出面: 97 项（预期 97） 一致/);
    assert.match(run.stdout, /导出函数形态: 97 项都是无名函数、length 0/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("S2d-5 接口门禁：有一个导出带名字 → 失败，并报出那个键与名字", () => {
  const { root, pkg } = makeFakePackage();
  try {
    const addon = writeFakeAddon(
      path.join(pkg, "fake-addon.cjs"),
      expectedNames("ax-native-expected-win.txt"),
      { activateWindow: "named" },
    );
    const run = runGate(pkg, addon, { ...process.env, AX_NATIVE_EXPECTED_WIN: "1" });
    assert.notEqual(run.status, 0, `stdout:\n${run.stdout}`);
    assert.match(run.stdout, /FAIL 导出函数形态/);
    assert.match(run.stdout, /activateWindow: function name="activateWindow" length=0/);
    assert.equal(run.stdout.match(/function name=/g)?.length, 1, "只应报出带名字的那一个");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("S2d-6 接口门禁：有一个导出 length 不是 0 → 失败", () => {
  const { root, pkg } = makeFakePackage();
  try {
    const addon = writeFakeAddon(
      path.join(pkg, "fake-addon.cjs"),
      expectedNames("ax-native-expected-win.txt"),
      { setValue: "arity" },
    );
    const run = runGate(pkg, addon, { ...process.env, AX_NATIVE_EXPECTED_WIN: "1" });
    assert.notEqual(run.status, 0, `stdout:\n${run.stdout}`);
    assert.match(run.stdout, /FAIL 导出函数形态/);
    assert.match(run.stdout, /setValue: function name="" length=2/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("S2d-7 接口门禁：有一个导出不是函数 → 失败", () => {
  const { root, pkg } = makeFakePackage();
  try {
    const addon = writeFakeAddon(
      path.join(pkg, "fake-addon.cjs"),
      expectedNames("ax-native-expected-win.txt"),
      { cursorPoint: "value" },
    );
    const run = runGate(pkg, addon, { ...process.env, AX_NATIVE_EXPECTED_WIN: "1" });
    assert.notEqual(run.status, 0, `stdout:\n${run.stdout}`);
    assert.match(run.stdout, /FAIL 导出函数形态/);
    assert.match(run.stdout, /cursorPoint: typeof number/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("S2d-8 接口门禁：macOS 清单不加这一项（带名字的函数照样通过）", () => {
  const { root, pkg } = makeFakePackage();
  try {
    const keys = expectedNames("ax-native-expected.txt");
    const lines = ["const m = (module.exports = {});"];
    for (const key of keys) lines.push(`m[${JSON.stringify(key)}] = function ${key}() {};`);
    const addon = path.join(pkg, "fake-addon-mac.cjs");
    fs.writeFileSync(addon, `${lines.join("\n")}\n`);
    const env = { ...process.env };
    delete env.AX_NATIVE_EXPECTED_WIN;
    const run = runGate(pkg, addon, env);
    assert.equal(run.status, 0, `stdout:\n${run.stdout}\nstderr:\n${run.stderr}`);
    assert.match(run.stdout, new RegExp(`导出面: ${keys.length} 项（预期 ${keys.length}） 一致`));
    assert.ok(!run.stdout.includes("导出函数形态"), "macOS 清单模式下不核形态");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
