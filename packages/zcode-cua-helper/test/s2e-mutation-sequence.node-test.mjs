// S2a 第五块（台账 116、win 规格 §17.6）：钉住变更序号的计入时机回到官方写法的源码口径。
// 官方 4.2.0 x64 件里，变更序号（本仓的 g_mutation_sequence）只有变更型蹦床里的一处写入：经登记辅助函数登记的
// 28 个导出每次调用在入口加 1，不看结果；其余导出与所有工作线程都不碰它。
// 源码口径只能证明文字（证明不了产物）；产物在虚拟机里现编之后以批次 r126 的三方对照为准。
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const PKG_DIR = fileURLToPath(new URL("..", import.meta.url));
const WIN_SRC_DIR = path.join(PKG_DIR, "native", "reverse", "src", "win");

// 官方经登记辅助函数 0x180049080 登记、走变更型蹦床 0x180050b70 的 28 个导出（win 规格 §17.6.1）。
const MUTATION_EXPORTS = [
  "postMessageClickAsync",
  "postMessageCharAsync",
  "postMessageKeyAsync",
  "postMessageScrollAsync",
  "postMessageDragAsync",
  "invokeAcceleratorAsync",
  "setValueReadbackAsync",
  "hitTestInvokeAtPointAsync",
  "elementPatternCallAsync",
  "performAction",
  "setValue",
  "setFocused",
  "selectText",
  "scrollElement",
  "clickAtPointAsync",
  "clickAtPoint",
  "moveTo",
  "scrollAt",
  "drag",
  "mouseDown",
  "mouseUp",
  "typeTextGlobal",
  "typeTextGlobalAsync",
  "pressKeyGlobal",
  "keyDownGlobal",
  "keyUpGlobal",
  "holdKeyGlobal",
  "holdKeyGlobalAsync",
];

// 只留代码：去掉块注释与行注释（连同跟在代码后面的行尾注释），字符串与字符字面量原样保留。这样注释里提到的
// 名字（「原先在某处 MarkMutation」）不会被当成代码，行尾注释也不会把入口的两句话隔开。
function stripComments(text) {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const n = text[i + 1];
    if (c === "/" && n === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      out += "\n";
      continue;
    }
    if (c === "/" && n === "*") {
      i += 2;
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i++;
      i++;
      out += " ";
      continue;
    }
    if (c === '"' || (c === "'" && !/[\dA-Za-z]/.test(text[i - 1] ?? ""))) {
      out += c;
      i++;
      while (i < text.length && text[i] !== c && text[i] !== "\n") {
        if (text[i] === "\\" && i + 1 < text.length) {
          out += text[i] + text[i + 1];
          i += 2;
        } else {
          out += text[i];
          i++;
        }
      }
      out += text[i] ?? "";
      continue;
    }
    out += c;
  }
  return out;
}

function winSources() {
  return fs
    .readdirSync(WIN_SRC_DIR)
    .filter((name) => name.endsWith(".cc") || name.endsWith(".h"))
    .map((name) => {
      // 读入时把行尾归一成 LF：GitHub 的 Windows runner 检出时 autocrlf 会把行尾变成 CRLF（.gitattributes 没给这个目录
      // 定 eol），而下面找函数体结尾用的「\n}\n」是按 LF 写的，不归一的话函数体找不到结尾、入口一条也对不上
      // （CI 运行 49113989287 的 x64 作业第 15 步）。
      const text = fs.readFileSync(path.join(WIN_SRC_DIR, name), "utf8").replace(/\r\n/g, "\n");
      return { name, text, code: stripComments(text) };
    });
}

function lineAt(code, index) {
  const from = code.lastIndexOf("\n", index - 1) + 1;
  const to = code.indexOf("\n", index);
  return code.slice(from, to < 0 ? code.length : to).trim();
}

// 登记表：reg("名字", ax_win::函数)。
function registrationTable(code) {
  const table = new Map();
  for (const m of code.matchAll(/\breg\("([A-Za-z0-9_]+)",\s*ax_win::([A-Za-z0-9_]+)\);/g)) {
    assert.ok(!table.has(m[1]), `登记表里 ${m[1]} 出现不止一次`);
    table.set(m[1], m[2]);
  }
  return table;
}

// 顶层函数的定义：签名之后第一个 { 到第一个顶格的 }。返回每一处命中的文件与这两个位置。
function functionDefinitions(sources, signature) {
  const hits = [];
  for (const { name, code } of sources) {
    const from = code.indexOf(signature);
    if (from < 0) continue;
    const open = code.indexOf("{", from);
    const close = code.indexOf("\n}\n", open);
    hits.push({ file: name, code, open, close, body: code.slice(open + 1, close) });
  }
  return hits;
}

// 28 个导出的入口：登记表里的函数名 → 唯一的函数定义。
function mutationEntries(sources, table) {
  const entries = new Map();
  for (const name of MUTATION_EXPORTS) {
    assert.ok(table.has(name), `登记表里没有 ${name}`);
    const fn = table.get(name);
    const defs = functionDefinitions(
      sources,
      `Napi::Value ${fn}(const Napi::CallbackInfo& info) {`,
    );
    assert.equal(defs.length, 1, `${name} 的函数 ${fn} 应当只有一个定义，实际 ${defs.length} 个`);
    entries.set(name, { fn, ...defs[0] });
  }
  return entries;
}

test("S2e-1 登记表里有这 28 个变更型导出，各有唯一的函数定义", () => {
  const sources = winSources();
  const table = registrationTable(sources.find((s) => s.name === "ax_win_module.cc").code);
  assert.equal(MUTATION_EXPORTS.length, 28);
  assert.equal(new Set(MUTATION_EXPORTS).size, 28);
  const entries = mutationEntries(sources, table);
  assert.equal(entries.size, 28);
});

test("S2e-2 28 个导出都在入口、门禁之前计入，函数体里只计一次", () => {
  const sources = winSources();
  const table = registrationTable(sources.find((s) => s.name === "ax_win_module.cc").code);
  for (const [name, entry] of mutationEntries(sources, table)) {
    // 官方蹦床 0x180050b70：lock inc 在调回调之前，回调里的门禁与参数校验都晚于它。
    // 本仓的写法（与 input_hook_win.cc 的 19 个相同）：Napi::Env env = info.Env(); MarkMutation(); if (!IsUiaReady()) …
    assert.match(
      entry.body.trimStart(),
      /^Napi::Env env = info\.Env\(\);\s*MarkMutation\(\);\s*if \(/,
      `${name}（${entry.file} 的 ${entry.fn}）应当以「取 env、MarkMutation()、门禁」开头`,
    );
    assert.equal(
      (entry.body.match(/MarkMutation\(/g) ?? []).length,
      1,
      `${name} 的函数体里 MarkMutation( 应当只出现一次`,
    );
  }
});

// 没有调用方的两个转发包装（S2e-4）：它们函数体里各留着一处 MarkMutation()，是死代码，本块不动。
const DEAD_HELPERS = [
  ["SendTaggedInput", "UINT SendTaggedInput(UINT count, LPINPUT inputs) {"],
  ["SetTaggedCursorPos", "BOOL SetTaggedCursorPos(int x, int y) {"],
];

test("S2e-3 Windows 源码里 MarkMutation 的调用点只有这 28 处入口", () => {
  const sources = winSources();
  const table = registrationTable(sources.find((s) => s.name === "ax_win_module.cc").code);
  const entries = [...mutationEntries(sources, table).values()];
  const state = sources.find((s) => s.name === "ax_win_state.cc").code;
  const deadRanges = DEAD_HELPERS.map(([helper, signature]) => {
    const open = state.indexOf(signature);
    assert.ok(open >= 0, `ax_win_state.cc 里没找到 ${helper} 的定义`);
    return [open, state.indexOf("\n}\n", open)];
  });
  const found = { entry: [], declaration: [], definition: [], deadHelper: [], other: [] };
  for (const { name, code } of sources) {
    for (const m of code.matchAll(/MarkMutation\(/g)) {
      const at = m.index;
      const line = lineAt(code, at);
      const entry = entries.find((e) => e.code === code && e.open < at && at < e.close);
      let kind = "other";
      if (entry) {
        kind = "entry";
        found.entry.push(entry.fn);
      } else if (name === "ax_win_state.h" && line === "uint64_t MarkMutation();") {
        kind = "declaration";
      } else if (name === "ax_win_state.cc" && line === "uint64_t MarkMutation() {") {
        kind = "definition";
      } else if (
        name === "ax_win_state.cc" &&
        deadRanges.some(([open, close]) => open < at && at < close)
      ) {
        kind = "deadHelper";
      }
      if (kind !== "entry") found[kind].push(`${name}: ${line}`);
    }
  }
  assert.deepEqual(
    found.entry.sort(),
    MUTATION_EXPORTS.map((n) => table.get(n)).sort(),
    "计入变更序号的入口应当恰好是这 28 个导出的函数",
  );
  assert.deepEqual(found.declaration, ["ax_win_state.h: uint64_t MarkMutation();"]);
  assert.deepEqual(found.definition, ["ax_win_state.cc: uint64_t MarkMutation() {"]);
  assert.deepEqual(found.deadHelper, [
    "ax_win_state.cc: if (sent != 0) MarkMutation();",
    "ax_win_state.cc: if (moved) MarkMutation();",
  ]);
  assert.deepEqual(
    found.other,
    [],
    "工作类、写剪贴板、不在名单里的导出都不应再调 MarkMutation（官方全件只有蹦床那一处写入）",
  );
});

test("S2e-4 SendTaggedInput 与 SetTaggedCursorPos 是死代码：除声明与定义外没有引用", () => {
  const mentions = [];
  for (const { name, code } of winSources()) {
    for (const m of code.matchAll(/\b(?:SendTaggedInput|SetTaggedCursorPos)\b/g)) {
      mentions.push(`${name}: ${lineAt(code, m.index)}`);
    }
  }
  assert.deepEqual(mentions, [
    "ax_win_shared.h: UINT SendTaggedInput(UINT count, LPINPUT inputs);",
    "ax_win_shared.h: BOOL SetTaggedCursorPos(int x, int y);",
    "ax_win_state.cc: UINT SendTaggedInput(UINT count, LPINPUT inputs) {",
    "ax_win_state.cc: BOOL SetTaggedCursorPos(int x, int y) {",
  ]);
});

test("S2e-5 写剪贴板不计入变更序号", () => {
  // 官方的 28 个里没有剪贴板导出；windowsOperationScene 会把这个序号当数字返回，是可观测的。
  const clip = winSources().find((s) => s.name === "clipboard_win.cc");
  assert.ok(clip, "没找到 clipboard_win.cc");
  assert.ok(!clip.code.includes("MarkMutation"), "clipboard_win.cc 里不应出现 MarkMutation");
});
