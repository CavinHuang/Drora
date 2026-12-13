// S2a-丙 第一项（台账 116 第三块、win 规格 §17.4）：钉住 Windows 原生源码里「进程退出阶段不比官方多崩」的写法。
// 这里只能钉住源码的文字，证明不了产物：产物以现编之后在 Windows 上跑的退出状态矩阵为准
// （native/reverse/probe-win-exit-states.mjs，一进程一格，对照官方件逐格判）。
//
// 背景：Helper 的正常收尾是 process.exit(0)，这条路径不运行 env 清理钩子。修复前有两类东西会在
// DLL_PROCESS_DETACH 与静态析构阶段出事——用 ComPtr 持有 UIA 元素引用的缓存条目（在那里逐条 Release，
// 读空指针），以及全局可结合的 std::thread（在那里调 std::terminate）。前者与 ProvidedPaste 的 Owner 线程
// 按官方形态改掉；Ghost 覆盖窗线程官方自己也是全局 std::thread、退出同样崩，本项不改（S2c-10 钉住它不被改）。
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const PKG_DIR = fileURLToPath(new URL("..", import.meta.url));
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
// 「不得出现」一类断言对着这种文本做，注释里引用被撤回的写法（修复说明里会提到）不会让用例误报。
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

// 从 start 起找到代码里的第一个 {，按括号配对取到这一层的花括号（start 必须是抹掉注释的文本里的下标）。
// 字符串与字符字面量里的括号不计。返回 body（不含首尾花括号）与首尾花括号的下标。
function braceBody(clean, start) {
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

// 在 name 里找 marker（要求恰好出现 1 次），返回紧跟其后的花括号与抹掉注释的全文。
function blockAfter(name, marker) {
  const clean = blankComments(source(name));
  const found = [...clean.matchAll(new RegExp(marker.source, "g"))];
  assert.equal(found.length, 1, `${name}：${marker} 应出现 1 次，实际 ${found.length} 次`);
  const block = braceBody(clean, found[0].index);
  assert.ok(block, `${name}：${marker} 之后找不到配对的花括号`);
  return { ...block, clean };
}
const classBlock = (name, member) => blockAfter(name, new RegExp(`\\b(class|struct) ${member}\\b`));

// 包着 clean[index] 的那一层 { … } 的右花括号下标。
function enclosingBlockClose(clean, index) {
  return braceBody(clean, clean.lastIndexOf("{", index)).close;
}

const count = (text, re) =>
  [...text.matchAll(new RegExp(re.source, re.flags.includes("g") ? re.flags : `${re.flags}g`))]
    .length;

test("S2c-1 元素缓存条目：元素是裸指针，没有会在进程分离阶段 Release UIA 代理的成员", () => {
  const entry = classBlock("ax_win_shared.h", "ElementCacheEntry");
  assert.match(entry.body, /\bIUIAutomationElement\*\s*element\b/, "元素成员应是裸指针");
  assert.doesNotMatch(entry.body, /\bComPtr\b/, "条目里不得有 ComPtr 成员");
  // 整条 Entry 带着 std::string，不可能可平凡析构；钉的是元素成员的类型。
  // close 是 struct 右花括号的下标，其后先是结构体定义结尾的分号。
  assert.match(
    entry.clean.slice(entry.close + 1),
    /^\s*;?\s*static_assert\(\s*std::is_same_v<\s*decltype\(ElementCacheEntry::element\)\s*,\s*IUIAutomationElement\*\s*>/,
    "struct 之后应紧跟 static_assert(std::is_same_v<decltype(ElementCacheEntry::element), IUIAutomationElement*>)",
  );
});

test("S2c-2 命名空间作用域没有 ComPtr 对象（它的静态析构落在进程分离阶段）", () => {
  const scopeObject =
    /^(?:static\s+|extern\s+|thread_local\s+|inline\s+)*(?:[A-Za-z_][\w:]*::)?ComPtr<[^;(){}]*>\s+[A-Za-z_]\w*\s*(?:[;={[]|$)/m;
  eachSource((name, text) =>
    assert.doesNotMatch(
      blankComments(text),
      scopeObject,
      `${name} 不得有命名空间作用域的 ComPtr 对象`,
    ),
  );
});

test("S2c-3 std::thread 只属于两个线程对象（看门狗里随即 detach 的局部对象、覆盖窗线程的全局对象）；.join() 全 src/win 只有 ghost_cursor_win.cc 的两处", () => {
  const uses = [];
  const joins = [];
  eachSource((name, text) => {
    const clean = blankComments(text);
    for (const m of clean.matchAll(/\.join\s*\(/g)) joins.push({ name, index: m.index, clean });
    for (const m of clean.matchAll(/\bstd::thread\b/g)) uses.push({ name, index: m.index, clean });
  });
  // 字面上三处：看门狗的构造一处；覆盖窗线程的全局对象两处（声明、启动时的构造表达式）。SOURCE_NAMES 是排过序的。
  assert.deepEqual(
    uses.map((u) => u.name),
    ["ax_win_uia.cc", "ghost_cursor_win.cc", "ghost_cursor_win.cc"],
    "src/win 里的 std::thread 应只有看门狗一处、覆盖窗线程对象两处",
  );
  const [use, overlayDecl, overlayLaunch] = uses;
  const line = /^\s*std::thread\s+([A-Za-z_]\w*)\s*\(/.exec(use.clean.slice(use.index));
  assert.ok(line, "看门狗的 std::thread 应是带构造实参的局部对象");
  const head = use.clean.slice(0, use.index);
  const fnStart = head.lastIndexOf("RunWithUiaWatchdog(");
  assert.ok(
    fnStart >= 0 && !head.slice(fnStart).includes("\n}"),
    "这一处应位于 RunWithUiaWatchdog 的函数体里",
  );
  const tail = use.clean.slice(use.index);
  const lambdaEnd = tail.indexOf("});");
  const detachAt = tail.indexOf(`${line[1]}.detach(`);
  assert.ok(lambdaEnd > 0 && detachAt > lambdaEnd, `看门狗线程 ${line[1]} 应随即 detach()`);
  assert.equal(tail.slice(lambdaEnd + 3, detachAt).trim(), "", "detach() 应紧跟在线程构造之后");
  // 另一个线程对象是 Ghost 覆盖窗线程的全局对象：官方形态，本项不改（win 规格 §17.4.3 第 4 条）。
  assert.match(
    overlayDecl.clean.slice(overlayDecl.index),
    /^std::thread g_overlayThread;/,
    "覆盖窗线程对象应是命名空间作用域的全局 std::thread g_overlayThread",
  );
  assert.ok(overlayDecl.clean.slice(0, overlayDecl.index).endsWith("\n"), "它应独占一行、顶格");
  assert.match(
    overlayLaunch.clean.slice(overlayLaunch.index),
    /^std::thread\(OverlayThreadProc\);/,
    "覆盖窗线程应以 std::thread(OverlayThreadProc) 启动",
  );
  // .join() 全 src/win 只有两处，都在 ghost_cursor_win.cc：重启前收上一条线程、关停时收线程。
  assert.deepEqual(
    joins.map((j) => j.name),
    ["ghost_cursor_win.cc", "ghost_cursor_win.cc"],
    "src/win 里的 .join() 应只出现在 ghost_cursor_win.cc 的两处",
  );
  const inside = (at, fn) => {
    const head = at.clean.slice(0, at.index);
    const start = head.lastIndexOf(fn);
    return start >= 0 && !head.slice(start).includes("\n}");
  };
  assert.ok(
    inside(joins[0], "void EnsureGhostInit()"),
    "第一处 .join() 应位于 EnsureGhostInit 的函数体里",
  );
  assert.ok(
    inside(joins[1], "void ShutdownGhostOverlay()"),
    "第二处 .join() 应位于 ShutdownGhostOverlay 的函数体里",
  );
});

test("S2c-4 ClearElementCache 不复存在；清理钩子里不再清元素缓存，关停序列的其余步骤不变", () => {
  eachSource((name, text) =>
    assert.doesNotMatch(
      blankComments(text),
      /\bClearElementCache\b/,
      `${name} 不得再有 ClearElementCache`,
    ),
  );
  const teardown = blockAfter("ax_win_module.cc", /\nvoid TeardownGlobalResources\(/);
  assert.doesNotMatch(
    teardown.body,
    /ElementCache|g_element_lru|g_element_by_ref/,
    "清理钩子不得再碰元素缓存",
  );
  const order = [
    /ax_win::ShutdownInputHolds\(\)/,
    /ax_win::ShutdownInputMonitorHooks\(\)/,
    /ax_win::ShutdownGhostOverlay\(\)/,
    /ax_win::ShutdownProvidedPaste\(\)/,
    /ax_win::RestoreAllFocusShields\(\)/,
    /uia->Release\(\)/,
  ].map((re) => teardown.body.search(re));
  assert.ok(
    order.every((at) => at >= 0),
    `关停序列应仍包含全部步骤：${order.join(", ")}`,
  );
  assert.deepEqual(
    order,
    [...order].sort((a, b) => a - b),
    "关停序列的先后不应改变",
  );
});

test("S2c-5 登记元素：条目存裸指针并持有一份引用，驱逐条目在锁外经 ReleaseGraveyard 释放", () => {
  const fn = blockAfter("ax_win_uia.cc", /\nvoid RegisterElementRef\(/);
  assert.match(fn.body, /->element = el;\s*el->AddRef\(\);/, "登记应存裸指针并 AddRef 一份给条目");
  assert.doesNotMatch(fn.body, /ComPtr|AddRefed/, "登记不得再用 ComPtr");
  assert.match(
    fn.body,
    /EraseElementLocked\(graveyard, g_element_lru\.begin\(\)\)/,
    "超限条目仍剪接到 graveyard",
  );
  const lock = fn.body.search(/std::lock_guard<std::mutex> lock\(g_element_map_mutex\)/);
  const lockClose = enclosingBlockClose(fn.clean, fn.open + lock);
  const release = fn.clean.indexOf("ReleaseGraveyard(graveyard);", lockClose);
  assert.ok(release > lockClose && release < fn.close, "ReleaseGraveyard 应在锁块之外、函数之内");
});

test("S2c-6 查找元素：命中在锁内 AddRef、锁外验活；陈旧摘除后在锁外经 ReleaseGraveyard 释放", () => {
  const fn = blockAfter("ax_win_uia.cc", /\nIUIAutomationElement\* LookupElementRef\(/);
  assert.doesNotMatch(fn.body, /ComPtr|AddRefed/, "查找不得再用 ComPtr");
  assert.match(
    fn.body,
    /it->second->element->AddRef\(\);\s*candidate = it->second->element;\s*\}\s*int pid = 0;/,
    "命中应在锁内先 AddRef 再交出裸指针，验活在解锁之后",
  );
  assert.match(fn.body, /candidate->Release\(\);/, "验活失败应还掉为调用方加的那一份");
  const erase = fn.body.search(/EraseElementLocked\(graveyard, it->second\)/);
  const lockClose = enclosingBlockClose(fn.clean, fn.open + erase);
  const release = fn.clean.indexOf("ReleaseGraveyard(graveyard);", lockClose);
  assert.ok(release > lockClose && release < fn.close, "ReleaseGraveyard 应在锁块之外、函数之内");
});

test("S2c-7 ReleaseGraveyard：定义一处、声明一处、调用两处；逐条 Release 后清表", () => {
  const fn = blockAfter("ax_win_uia.cc", /\nvoid ReleaseGraveyard\(/);
  assert.match(
    fn.body,
    /entry\.element->Release\(\);\s*entry\.element = nullptr;/,
    "应逐条 Release 元素引用并置空",
  );
  assert.match(fn.body, /graveyard\.clear\(\);\s*$/, "最后清表");
  assert.equal(
    count(fn.clean, /(?<![\w:])ReleaseGraveyard\s*\(/),
    3,
    "ReleaseGraveyard 应有 1 处定义、2 处调用",
  );
  assert.equal(
    count(blankComments(source("ax_win_shared.h")), /void ReleaseGraveyard\(/),
    1,
    "声明应恰有一处",
  );
});

test("S2c-8 ProvidedPaste 的 Owner 线程对象是句柄（ScopedHandle），不是 std::thread", () => {
  const body = classBlock("clipboard_win.cc", "OwnerState").body;
  assert.match(body, /\bScopedHandle thread;/, "OwnerState::thread 应是 ScopedHandle");
  assert.doesNotMatch(
    body,
    /std::thread|joinable|HANDLE thread/,
    "OwnerState::thread 不得是 std::thread 或裸句柄",
  );
});

test("S2c-9 Owner 线程由 CreateThread 创建；重启与关停都以句柄等待，全文件没有 detach／join", () => {
  const clean = blankComments(source("clipboard_win.cc"));
  assert.match(
    clean,
    /DWORD WINAPI ProvidedPasteOwnerThreadTrampoline\(LPVOID param\)\s*\{/,
    "应有 CreateThread 的入口蹦床",
  );
  assert.doesNotMatch(clean, /\.detach\s*\(|\.join\s*\(/, "clipboard_win.cc 不得有 detach／join");
  const ensure = blockAfter("clipboard_win.cc", /\nbool EnsureOwnerThread\(/);
  assert.match(
    ensure.body,
    /CreateThread\(\s*nullptr, 0, ProvidedPasteOwnerThreadTrampoline,/,
    "应以蹦床为入口 CreateThread",
  );
  assert.match(
    ensure.body,
    /WaitForSingleObject\(g_owner\.thread\.Get\(\), INFINITE\);\s*g_owner\.thread\.Reset\(\);/,
    "重启前应等旧线程结束、再关句柄",
  );
  const shutdown = blockAfter("clipboard_win.cc", /\nvoid ShutdownProvidedPaste\(\)/);
  assert.match(
    shutdown.body,
    /\bScopedHandle ownerThread;/,
    "关停时线程句柄应放在 ScopedHandle 里",
  );
  assert.match(
    shutdown.body,
    /WaitForSingleObject\(ownerThread\.Get\(\), INFINITE\);/,
    "线程已置出退出标志时应等它真正结束",
  );
});

test("S2c-10 Ghost 覆盖窗线程保持官方形态：全局 std::thread，由 ShutdownGhostOverlay join；这个文件里没有 CreateThread、句柄等待、detach", () => {
  // 这一线程本项不改（win 规格 §17.4.3 第 4 条）：官方把它放在全局 std::thread 里，启动过之后显式退出两边都是
  // 0xC0000409。改成 CreateThread 加句柄能让这一格不崩，但产物导入表会比官方少两项——那是没有裁定的偏离，不得进来。
  const clean = blankComments(source("ghost_cursor_win.cc"));
  assert.match(
    clean,
    /^std::thread g_overlayThread;$/m,
    "线程对象应是全局 std::thread g_overlayThread",
  );
  assert.doesNotMatch(
    clean,
    /\bCreateThread\s*\(|\bWaitForSingleObject(?:Ex)?\s*\(|g_overlayThreadId|\.detach\s*\(/,
    "ghost_cursor_win.cc 不得有 CreateThread、句柄等待、另记的线程 id 或 detach",
  );
  const ensure = blockAfter("ghost_cursor_win.cc", /\nvoid EnsureGhostInit\(\)/);
  assert.match(ensure.body, /g_overlayThread\.join\(\);/, "重启前应先 join 上一条覆盖窗线程");
  assert.match(
    ensure.body,
    /g_overlayThread = std::thread\(OverlayThreadProc\);/,
    "应以 std::thread 启动覆盖窗线程",
  );
  const shutdown = blockAfter("ghost_cursor_win.cc", /\nvoid ShutdownGhostOverlay\(\)/);
  assert.match(
    shutdown.body,
    /if \(g_overlayThread\.joinable\(\) && std::this_thread::get_id\(\) != g_overlayThread\.get_id\(\)\) \{\s*g_overlayThread\.join\(\);/,
    "有线程、且不是在覆盖窗线程自身上被调用时才 join；在它自身上不得 join 自己",
  );
});
