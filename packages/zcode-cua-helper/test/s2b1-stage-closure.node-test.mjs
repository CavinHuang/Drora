// S2b 第一批（台账 117、win 规格 §18.2.1）：9 域验收器的官方暂存闭包必须自带它能加载到的一切相对导入。
// 背景：tools/run-win-privileged-matrix.ps1 -StageOnly 对 zcode-cua 原先只带顶层、broker/、mcp/、frame-contract/ 的
// .js 与 package.json；而 tools/verify-win-alignment.mjs 与 native/reverse/parity/parity-matrix.mjs（引入提交
// 8cfbd4d8b）
// import ../../zcode-cua/tools/official-reference.mjs。暂存副本的验收器一加载就 Cannot find module，此前没有任何
// 用例拦住。三段：
//   1. 闭包检查器自测（所有平台）：合成的小暂存树，缺目标、多出解析不到的裸包、入口不在，都必须报出来；
//      注释里的 import 不算。
//   2. 真实暂存（只在 Windows 上跑，其余平台记 skip）：对仓库里的真实包跑暂存工具，断言验收器拉起的每个入口
//      的静态相对导入闭包都在暂存集里，并把暂存副本里删掉 zcode-cua/tools/official-reference.mjs 的一份当反向对照。
//   3. 入口与数据文件清单自检（所有平台）：清单里的每个文件都在仓库里（清单不会因为改名而悄悄变空）。
// 更正（三）（win 规格 §18.5）：「走到了哪一份文件」两侧取原生 realpath 之后再比——hosted runner 的 TEMP 是 8.3 短路径，
// 联接目标是长写法，按「相对暂存根的写法」比不相等（CI 运行 49567672969 的 x64 作业因此假红）；另加「联接改指
// 工作区的 packages/zcode-cua 时断言必须不成立」的反向对照。
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { isBuiltin } from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const PKG_DIR = fileURLToPath(new URL("..", import.meta.url));
const REPO_DIR = path.resolve(PKG_DIR, "..", "..");
const HELPER = "zcode-cua-helper";

// 验收器会拉起的入口（相对暂存根 stage\），取自 verify-win-alignment.mjs 的 buildLivePlan 与 runStaticChecks。
const ENTRIES = [
  "tools/verify-win-alignment.mjs",
  "tools/check-win-pe-baseline.mjs",
  "tools/check-ax-native-interface.mjs",
  "tools/win-broker-full-e2e.cjs",
  "tools/e2e-fork-win.cjs",
  "native/reverse/probe-matrix-win97.mjs",
  "native/reverse/parity-native.mjs",
  "native/reverse/parity-native-full.mjs",
  "native/reverse/probe-matrix.mjs",
  "native/reverse/parity/parity-matrix.mjs",
  "native/reverse/probe-win-capture-composite.mjs",
  "native/reverse/probe-win-clipboard-multiformat.mjs",
  "native/reverse/probe-win-surface-host-matrix.mjs",
  "native/reverse/probe-win-async-uia-postmessage.mjs",
  "native/reverse/probe-win-input-hook-association.mjs",
  "native/reverse/probe-win-ghost-render.mjs",
  "native/reverse/probe-win-startup-state.mjs",
  "native/reverse/probe-win-env-cleanup.mjs",
  "native/reverse/tools/gen-ghost-palette-header.mjs",
].map((entry) => `${HELPER}/${entry}`);

// 验收器读、但不经 import 的文件（相对暂存根）：官方 x64 参照物、入库定版两件、Helper JS 与它的清单、97 导出清单、
// Ghost 调色板头，以及域 9 的 fork 链入口与它直接 import 的官方参照登记表。
const DATA_FILES = [
  `${HELPER}/native/reverse/baseline/official-4.2.0-win-x64.node`,
  `${HELPER}/runtime/cua-helper/build/Release/ax_native.node`,
  `${HELPER}/runtime/cua-helper/build/Release/win32-arm64/ax_native.node`,
  `${HELPER}/runtime/cua-helper/dist/windows-helper.js`,
  `${HELPER}/runtime/cua-helper/runtime-manifest.json`,
  `${HELPER}/runtime/cua-helper/package.json`,
  `${HELPER}/tools/ax-native-expected-win.txt`,
  `${HELPER}/native/reverse/src/win/ghost_palette_generated.h`,
  "zcode-cua/package.json",
  "zcode-cua/broker.js",
  "zcode-cua/tools/official-reference.mjs",
];

// 注释换成空格（长度不变）：字符串原样保留，里面的 // 与 /* 不算注释；模板字面量当字符串处理。
function blankComments(text) {
  const out = Array.from(text);
  let state = "code";
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];
    if (state === "code") {
      if (ch === "/" && next === "/") {
        state = "line";
        out[i] = " ";
        out[i + 1] = " ";
        i += 1;
      } else if (ch === "/" && next === "*") {
        state = "block";
        out[i] = " ";
        out[i + 1] = " ";
        i += 1;
      } else if (ch === '"' || ch === "'" || ch === "`") {
        state = ch;
      }
    } else if (state === "line") {
      if (ch === "\n") state = "code";
      else out[i] = " ";
    } else if (state === "block") {
      if (ch === "*" && next === "/") {
        out[i] = " ";
        out[i + 1] = " ";
        state = "code";
        i += 1;
      } else if (ch !== "\n") out[i] = " ";
    } else if (ch === "\\") {
      i += 1;
    } else if (ch === state) {
      state = "code";
    }
  }
  return out.join("");
}

const SPECIFIER =
  /import\s+(?:[^"';]*?\sfrom\s+)?["']([^"']+)["']|export\s[^";]*?\sfrom\s["']([^"']+)["']|import\s*\(\s*["']([^"']+)["']|require\s*\(\s*["']([^"']+)["']/g;

const isFile = (file) => fs.existsSync(file) && fs.statSync(file).isFile();
const toPosix = (value) => value.split(path.sep).join("/");
const show = (stageRoot, file) => toPosix(path.relative(stageRoot, file));

// 「走到了哪一份文件」两侧都取原生 realpath（展开 8.3 短名、解析联接）之后再比，不按「相对暂存根的写法」比：
// hosted runner 的 TEMP 是 8.3 短路径（C:\Users\RUNNER~1\AppData\Local\Temp，台账 114），Node 侧拼出的暂存根是短写法，
// 而暂存工具用 New-Item -ItemType Junction 建的联接，目标存的是长写法——同一个文件两种写法，按写法比不相等
// （CI 运行 49567672969 的 x64 作业因此假红；win 规格 §18.5）。
const canonical = (file) => fs.realpathSync.native(file);
const canonicalSet = (seen) => new Set([...seen].map(canonical));
const canonicalRelative = (stageRoot, file) => toPosix(path.relative(canonical(stageRoot), file));
// 失败信息里用的清单：规范路径相对暂存根，最多列 60 条。
function describeSeen(seen, stageRoot) {
  const list = [...seen].map((file) => canonicalRelative(stageRoot, file)).sort();
  const shown = list.length > 60 ? [...list.slice(0, 60), `…（共 ${list.length} 条）`] : list;
  return `[${shown.join(", ")}]`;
}

function resolveRelative(stageRoot, fromFile, spec) {
  const base = path.resolve(stageRoot, path.dirname(fromFile), spec);
  const candidates = [
    base,
    `${base}.js`,
    `${base}.mjs`,
    `${base}.cjs`,
    path.join(base, "index.js"),
    path.join(base, "index.mjs"),
  ];
  return candidates.find((candidate) => isFile(candidate)) ?? null;
}

// 裸包：暂存闭包不带第三方依赖，只有同仓的 @drora/drora-cua 能经 node_modules 联接解析到（与验收器的
// resolveBrokerEntry 同一口径：exports[".<子路径>"] 的 import 条件）。其余裸包解析不到就报出来。
function resolveBare(fromFile, spec) {
  if (isBuiltin(spec)) return { builtin: true };
  if (spec !== "@drora/drora-cua" && !spec.startsWith("@drora/drora-cua/")) return null;
  // exports 的键带前导点：@drora/drora-cua/broker 对应 "./broker"，包名自身对应 "."。
  const key = spec === "@drora/drora-cua" ? "." : `.${spec.slice("@drora/drora-cua".length)}`;
  let dir = path.dirname(fromFile);
  for (;;) {
    const pkgDir = path.join(dir, "node_modules", "@drora", "drora-cua");
    const manifestFile = path.join(pkgDir, "package.json");
    if (isFile(manifestFile)) {
      const target = JSON.parse(fs.readFileSync(manifestFile, "utf8")).exports?.[key];
      const entry =
        typeof target === "string" ? target : (target?.import ?? target?.default ?? null);
      return typeof entry === "string" ? path.resolve(pkgDir, entry) : null;
    }
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/** 从入口出发走静态导入闭包：不在暂存集里的相对导入、解析不到的裸包、不存在的入口，逐条报出。 */
function missingImports(stageRoot, entries) {
  const problems = [];
  const seen = new Set();
  // macOS 的临时目录本身是符号链接（/var -> /private/var）：相对路径按解析后的暂存根来算。
  const root = fs.realpathSync(stageRoot);
  const stack = entries.map((entry) => path.resolve(root, entry));
  while (stack.length > 0) {
    const pending = stack.pop();
    if (!isFile(pending)) {
      if (!seen.has(pending)) {
        seen.add(pending);
        problems.push(`${toPosix(path.relative(root, pending))}（入口或导入目标不在暂存集里）`);
      }
      continue;
    }
    // 与 Node 缺省一致：联接／符号链接解析成真实路径再继续（相对导入按真实位置解析）。
    const file = fs.realpathSync(pending);
    if (seen.has(file)) continue;
    seen.add(file);
    const text = blankComments(fs.readFileSync(file, "utf8"));
    for (const match of text.matchAll(SPECIFIER)) {
      const spec = match[1] ?? match[2] ?? match[3] ?? match[4];
      if (spec.startsWith(".")) {
        const target = resolveRelative(stageRoot, file, spec);
        if (target) stack.push(target);
        else problems.push(`${show(root, file)} -> ${spec}`);
      } else {
        const target = resolveBare(file, spec);
        if (target?.builtin) continue;
        if (target) stack.push(target);
        else problems.push(`${show(root, file)} -> ${spec}（裸包，暂存闭包解析不到）`);
      }
    }
  }
  return { problems, seen };
}

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

// 合成的小暂存树：a.mjs 经相对导入到 b.mjs，b.mjs 导入登记表；a.mjs 经联接位置上的同仓包导入 broker 入口。
function makeSyntheticStage(root) {
  write(
    path.join(root, HELPER, "tools", "a.mjs"),
    'import "./b.mjs";\nimport "@drora/drora-cua/broker";\nimport "node:fs";\n',
  );
  write(
    path.join(root, HELPER, "tools", "b.mjs"),
    'import { x } from "../../zcode-cua/tools/official-reference.mjs";\n',
  );
  write(path.join(root, "zcode-cua", "tools", "official-reference.mjs"), "export const x = 1;\n");
  write(
    path.join(root, "zcode-cua", "package.json"),
    JSON.stringify({ name: "@drora/drora-cua", exports: { "./broker": "./broker.js" } }),
  );
  write(path.join(root, "zcode-cua", "broker.js"), 'import "./broker/x.js";\n');
  write(path.join(root, "zcode-cua", "broker", "x.js"), "export const y = 2;\n");
  const link = path.join(root, HELPER, "node_modules", "@drora", "drora-cua");
  fs.mkdirSync(path.dirname(link), { recursive: true });
  fs.symlinkSync(
    path.join(root, "zcode-cua"),
    link,
    process.platform === "win32" ? "junction" : "dir",
  );
}

test("闭包检查器自测：合成的暂存树走通，经联接的同仓包能解析", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "s2b1-closure-selftest-"));
  try {
    makeSyntheticStage(root);
    const result = missingImports(root, [`${HELPER}/tools/a.mjs`]);
    assert.deepEqual(result.problems, []);
    const seen = canonicalSet(result.seen);
    assert.ok(
      seen.has(canonical(path.join(root, "zcode-cua", "broker", "x.js"))),
      `broker 入口的相对导入要走到；实际走到：${describeSeen(seen, root)}`,
    );
    assert.ok(
      seen.has(canonical(path.join(root, "zcode-cua", "tools", "official-reference.mjs"))),
      `登记表要走到；实际走到：${describeSeen(seen, root)}`,
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("闭包检查器自测：缺目标、多出解析不到的裸包、入口不在，都要报出来；注释里的 import 不算", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "s2b1-closure-selftest-"));
  const entry = `${HELPER}/tools/a.mjs`;
  try {
    makeSyntheticStage(root);
    const registry = path.join(root, "zcode-cua", "tools", "official-reference.mjs");
    const body = fs.readFileSync(registry, "utf8");
    fs.rmSync(registry);
    const gone = missingImports(root, [entry]).problems;
    assert.deepEqual(gone, [
      `${HELPER}/tools/b.mjs -> ../../zcode-cua/tools/official-reference.mjs`,
    ]);
    write(registry, body);

    const a = path.join(root, HELPER, "tools", "a.mjs");
    const aBody = fs.readFileSync(a, "utf8");
    write(
      a,
      `${aBody}import "left-pad";\n// import "./not-there.mjs"\n/* import("./also-not-there.mjs") */\n`,
    );
    const bare = missingImports(root, [entry]).problems;
    assert.deepEqual(bare, [`${HELPER}/tools/a.mjs -> left-pad（裸包，暂存闭包解析不到）`]);
    write(a, aBody);

    assert.deepEqual(missingImports(root, [`${HELPER}/tools/nope.mjs`]).problems, [
      `${HELPER}/tools/nope.mjs（入口或导入目标不在暂存集里）`,
    ]);
    assert.deepEqual(missingImports(root, [entry]).problems, []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("入口与数据文件清单自检：清单里的每个文件都在仓库里", () => {
  const absent = [...ENTRIES, ...DATA_FILES].filter(
    (entry) => !isFile(path.join(REPO_DIR, "packages", entry)),
  );
  assert.deepEqual(absent, []);
  assert.equal(new Set(ENTRIES).size, ENTRIES.length);
});

test(
  "真实暂存闭包：验收器拉起的每个入口的相对导入闭包都在暂存集里",
  {
    skip:
      process.platform !== "win32"
        ? "只在 Windows 上跑（要用 Windows PowerShell 5.1 跑暂存工具）"
        : false,
  },
  () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "s2b1-stage-closure-"));
    try {
      const outDir = path.join(tmp, "out");
      const run = spawnSync(
        "powershell.exe",
        [
          "-NoProfile",
          "-NonInteractive",
          "-ExecutionPolicy",
          "Bypass",
          "-File",
          path.join(PKG_DIR, "tools", "run-win-privileged-matrix.ps1"),
          "-StageFrom",
          PKG_DIR,
          "-OutDir",
          outDir,
          "-StageOnly",
        ],
        { encoding: "utf8", timeout: 240_000 },
      );
      assert.equal(run.status, 0, `暂存工具退出码 ${run.status}\n${run.stdout}\n${run.stderr}`);
      assert.match(run.stdout, /BROKER_ENTRY_OK/);
      const stage = path.join(outDir, "stage");
      const absentData = DATA_FILES.filter((entry) => !isFile(path.join(stage, entry)));
      assert.deepEqual(absentData, [], "验收器读取的非导入文件不在暂存集里");

      const clean = missingImports(stage, ENTRIES);
      assert.deepEqual(clean.problems, [], "入口的导入闭包有目标不在暂存集里");
      const seen = canonicalSet(clean.seen);
      const junction = path.join(stage, HELPER, "node_modules", "@drora", "drora-cua");
      const facts = `os.tmpdir()=${os.tmpdir()}；联接目标=${fs.readlinkSync(junction)}；实际走到：${describeSeen(seen, stage)}`;
      const staged = (relative) => canonical(path.join(stage, relative));
      assert.ok(
        seen.has(staged("zcode-cua/tools/official-reference.mjs")),
        `官方参照登记表在验收器的导入闭包里；${facts}`,
      );
      assert.ok(
        seen.has(staged("zcode-cua/broker.js")),
        `域 9 的 broker 入口经联接解析到暂存副本；${facts}`,
      );

      // 反向对照（broker）：把联接改指工作区里的 packages/zcode-cua——闭包走到的 broker 就不再是暂存副本，
      // 上面那条断言必须不成立（它分辨得出「暂存副本」与「随便哪一份 broker」）。
      const workspaceCua = path.resolve(PKG_DIR, "..", "zcode-cua");
      assert.ok(
        isFile(path.join(workspaceCua, "broker.js")),
        "工作区里找不到 packages/zcode-cua/broker.js，反向对照做不了",
      );
      fs.rmdirSync(junction); // 只解除联接本身，不动目标
      fs.symlinkSync(workspaceCua, junction, "junction");
      try {
        const elsewhere = canonicalSet(missingImports(stage, ENTRIES).seen);
        assert.equal(
          elsewhere.has(staged("zcode-cua/broker.js")),
          false,
          `联接指到工作区之后「走到了暂存副本」必须不成立；实际走到：${describeSeen(elsewhere, stage)}`,
        );
        assert.ok(
          elsewhere.has(canonical(path.join(workspaceCua, "broker.js"))),
          "联接指到工作区之后，闭包走到的是工作区那一份 broker.js",
        );
      } finally {
        // 断言成败都先解除这条指向工作区的联接：末尾的递归清理想删的只是临时目录。
        fs.rmdirSync(junction);
      }

      // 反向对照：把登记表从暂存副本里拿掉，检查器必须报缺（就是台账 110 之后真实存在过的那种闭包）。
      fs.rmSync(path.join(stage, "zcode-cua", "tools", "official-reference.mjs"));
      const broken = missingImports(stage, ENTRIES).problems;
      assert.ok(
        broken.some((problem) =>
          problem.endsWith("-> ../../zcode-cua/tools/official-reference.mjs"),
        ),
        `反向对照没有被拦下：${JSON.stringify(broken)}`,
      );
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  },
);
