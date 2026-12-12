// S2a（台账 116、win 规格 §17.1）：钉住 Windows 目标的构建口径——NAPI_VERSION 回 7、链接产物名回 ax_native.node，
// 兼容副本与归档副本的文件名仍是 ax_native_win.node。这里只能钉住配置与脚本的文字；产物本身以虚拟机里现编之后的
// PE 门禁为准（align.napi-version、align.export-dll-name、align.export-dir-size）。
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const PKG_DIR = fileURLToPath(new URL("..", import.meta.url));
const read = (...parts) => fs.readFileSync(path.join(PKG_DIR, ...parts), "utf8");

// binding.gyp 是带 # 注释、可能带尾逗号的 JSON：逐字符处理，字符串里的内容（含 # 与转义引号）原样保留。
function parseGyp(text) {
  let out = "";
  let inString = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      out += ch;
      if (ch === "\\") {
        out += text[i + 1] ?? "";
        i += 1;
      } else if (ch === '"') {
        inString = false;
      }
    } else if (ch === '"') {
      inString = true;
      out += ch;
    } else if (ch === "#") {
      while (i < text.length && text[i] !== "\n") i += 1;
      out += "\n";
    } else if (ch === ",") {
      let j = i + 1;
      while (j < text.length && /\s/.test(text[j])) j += 1;
      if (text[j] !== "}" && text[j] !== "]") out += ch;
    } else {
      out += ch;
    }
  }
  return JSON.parse(out);
}

const gyp = parseGyp(read("native", "reverse", "binding.gyp"));
const targets = new Map(gyp.targets.map((t) => [t.target_name, t]));
const win = targets.get("ax_native_win");

test("S2a-0 parseGyp：字符串里的 # 与转义引号原样保留，注释与尾逗号去掉", () => {
  const parsed = parseGyp(
    '{ "a": "x#y", # 行尾注释\n "b": ["q\\"r", "p#, {"],\n "c": { "d": 1, }, } # 末尾注释\n',
  );
  assert.deepEqual(parsed, { a: "x#y", b: ['q"r', "p#, {"], c: { d: 1 } });
});

test("S2a-1 Windows 目标：目标名仍是 ax_native_win，NAPI_VERSION=7，product_name 是 ax_native", () => {
  assert.ok(win, "binding.gyp 里应有 ax_native_win 目标");
  assert.ok(
    Array.isArray(win.defines) && win.defines.includes("NAPI_VERSION=7"),
    `Windows 目标的 defines 应有 NAPI_VERSION=7，实际 ${JSON.stringify(win.defines)}`,
  );
  assert.ok(
    !win.defines.some((d) => d.startsWith("NAPI_VERSION=") && d !== "NAPI_VERSION=7"),
    "Windows 目标不应再定义别的 NAPI_VERSION",
  );
  assert.equal(
    win.product_name,
    "ax_native",
    "链接产物名应是 ax_native（导出目录内部名与 PDB 名随它）",
  );
});

test("S2a-2 Windows 目标没有把 TargetName 写死，也没有改扩展名（product_name 才能生效）", () => {
  const serialized = JSON.stringify(win);
  assert.ok(!serialized.includes('"TargetName"'), "显式 TargetName 会盖掉 product_name");
  assert.ok(!serialized.includes('"product_extension"'), "扩展名仍由 node-gyp 给（.node）");
  assert.ok(!serialized.includes('"product_prefix"'), "不应加产物名前缀");
});

test("S2a-3 其余目标（macOS 三个）不在本条范围：仍是 NAPI_VERSION=9", () => {
  const others = [...targets].filter(([name]) => name !== "ax_native_win");
  assert.equal(
    others.length,
    3,
    `除 Windows 目标外应有 3 个 macOS 目标，实际 ${others.map(([n]) => n).join("、")}`,
  );
  for (const [name, target] of others) {
    assert.ok(
      Array.isArray(target.defines) && target.defines.includes("NAPI_VERSION=9"),
      `${name} 的 NAPI_VERSION 应仍是 9（macOS 回 7 归 S3a，改的时候同步改这条用例），实际 ${JSON.stringify(target.defines)}`,
    );
    assert.equal(target.product_name, undefined, `${name} 的产物名不在本条范围`);
  }
});

test("S2a-4 build-rebuilt.mjs：链接产物取 ax_native.node，兼容与归档副本仍叫 ax_native_win.node", () => {
  const src = read("native", "reverse", "build-rebuilt.mjs");
  const must = (re, what) => assert.match(src, re, `${what}（应有 ${re}）`);
  must(/join\(root, "build", "ax_native_win\.vcxproj"\)/, "编译的工程文件不变");
  must(
    /join\(root, "build", "Release", "ax_native_win\.node"\)/,
    "兼容副本仍叫 ax_native_win.node",
  );
  must(
    /join\(root, "out", targetArch, "Release", "ax_native_win\.node"\)/,
    "归档副本仍叫 ax_native_win.node",
  );
  must(/copyFileSync\(builtPath, compatPath\)/, "兼容副本是链接产物的原样复制");
  must(/copyFileSync\(builtPath, archivePath\)/, "归档副本是链接产物的原样复制");
  const candidates = src.match(/const builtCandidates = \[([\s\S]*?)\];/);
  assert.ok(candidates, "应有 builtCandidates（链接产物的候选落位）");
  assert.equal(
    (candidates[1].match(/"ax_native\.node"/g) ?? []).length,
    2,
    "候选落位应有两处：build/Release 与交叉模板的 build/<Platform>/Release，都取 ax_native.node",
  );
  assert.ok(
    !candidates[1].includes("ax_native_win"),
    "候选落位里不应再把 ax_native_win.node 当成链接产物",
  );
});

test("S2a-5 按文件名判断 Windows 接口面的两处工具仍认归档名（文件名不改的前提）", () => {
  const pattern = /ax_native_win\(\?:_\(\?:x64\|arm64\)\)\?\\\.node/;
  for (const tool of ["tools/check-ax-native-interface.mjs", "tools/probe-ax-native.mjs"]) {
    assert.ok(
      pattern.test(read(tool)),
      `${tool} 应仍按 ax_native_win*.node 这个文件名认 Windows 接口面`,
    );
  }
});
