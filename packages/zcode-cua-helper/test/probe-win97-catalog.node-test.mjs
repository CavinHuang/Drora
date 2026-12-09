// 回归（W17 第 2 轮真机终验缺陷 1）：win97 目录自检。
// 背景：enumerateSurfacesForFrame 的 taskbar-root / notepad-root-foreign-pid 两例把 DYN 别名表的键名当成 {$dyn} 名称
// 写进实参（{ $dyn: "explorerPid" } / { $dyn: "selfPid" }），引擎对未知名称抛 unknown $dyn，探针按「动态实参不可得」
// 让两侧同跳过——自 W16 起从未执行，而目录自检没有任何报错。这里钉住两件事：
//   1) 真实目录 97 导出 / 531 用例自检通过，两条用例的实参是引擎认识的名称；
//   2) 任何用例里出现引擎不认识的 $dyn 名称，自检必须以 unknown-dyn:<名称> 拒绝；引擎源码读不出名称时 fail-closed。
// 规格：specs/win32-cua-4.0.0-native-alignment.md §13.8 第 1 条。
//
// 追加（W17 补验独立复核，规格 §13.9）：
//   第 2 条 记事本窗口缺失：采样点 realWindowCenter 只取记事本窗口（不回退到资源管理器 / 普通窗口），
//          夹具门 NOTEPAD_EDIT_FIXTURE 拿不到记事本事实即判不成立（why = notepad-missing）；
//   第 4 条 {$dyn} 伴随字段：必填字段缺失 / 形状不符、引擎从不读取的字段、必填字段表与引擎脱节，都必须被拒绝。
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  WIN97_SPECS,
  verifyCatalogIntegrity,
  loadEngineDynNames,
  loadEngineDynFields,
  collectDynNames,
  collectDynNodes,
  ENGINE_DYN_REQUIRED_FIELDS,
  resolveLivePicker,
  NOTEPAD_EDIT_FIXTURE,
  runSpecCase,
} from "../native/reverse/probe-matrix-win97.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROBE = path.join(HERE, "..", "native", "reverse", "probe-matrix-win97.mjs");
const ENGINE_SOURCE = fs.readFileSync(
  path.join(HERE, "..", "native", "reverse", "parity", "win-parity-engine.mjs"),
  "utf8",
);
// 引擎 resolveDyn 的 {$dyn} 分支（parity/win-parity-engine.mjs 1b 节）；引擎增删名称时这里同步更新
const ENGINE_DYN_NAMES = [
  "fg_pid",
  "minimized_pid",
  "no_generation",
  "pid_of",
  "point",
  "ptr_token",
  "self_pid",
];

/** 保留函数引用的深拷贝：目录里的 check / compare 是函数，JSON 往返会破坏它们并触发无关的 invariant-shape 违规。 */
function cloneCatalog() {
  const deep = (value) => {
    if (typeof value === "function") return value;
    if (Array.isArray(value)) return value.map(deep);
    if (value && typeof value === "object")
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, deep(v)]));
    return value;
  };
  return WIN97_SPECS.map((spec) => deep(spec));
}

function caseOf(specs, name, label) {
  const tc = specs.find((spec) => spec.name === name)?.cases.find((item) => item.label === label);
  assert.ok(tc, `目录里应有用例 ${name}:${label}`);
  return tc;
}

test("真实目录：97 个导出、531 条用例，自检通过", () => {
  const result = verifyCatalogIntegrity();
  assert.equal(result.ok, true, `badCases=${JSON.stringify(result.badCases)}`);
  assert.equal(result.definedCount, 97);
  assert.equal(result.expectedCount, 97);
  assert.equal(result.caseCount, 531);
  assert.deepEqual(result.badCases, []);
  assert.deepEqual(result.missing, []);
  assert.deepEqual(result.extra, []);
});

test("引擎认识的 {$dyn} 名称从引擎源码读出，且目录里用到的名称都在其中", () => {
  const names = loadEngineDynNames(ENGINE_SOURCE);
  assert.deepEqual([...names].sort(), ENGINE_DYN_NAMES);
  const result = verifyCatalogIntegrity();
  for (const name of result.usedDynNames)
    assert.ok(names.has(name), `目录使用了引擎不认识的 $dyn: ${name}`);
  assert.deepEqual(result.usedDynNames, ENGINE_DYN_NAMES);
});

test("loadEngineDynNames：只取 switch (arg.$dyn) 的同缩进分支，不被嵌套 switch 的 default 截断", () => {
  const source = [
    "function outer(arg) {",
    "  switch (arg.$dyn) {",
    '    case "alpha": {',
    "      switch (arg.image) {",
    '        case "nested": break;',
    "        default: break;",
    "      }",
    "      return 1;",
    "    }",
    '    case "beta_2": return 2;',
    "    default:",
    "      throw new Error('unknown');",
    "  }",
    "}",
  ].join("\n");
  assert.deepEqual([...loadEngineDynNames(source)].sort(), ["alpha", "beta_2"]);
  assert.equal(loadEngineDynNames("").size, 0);
  assert.equal(loadEngineDynNames("const x = 1;").size, 0);
  assert.equal(loadEngineDynNames("switch (arg.$dyn) {\n}").size, 0);
  assert.equal(loadEngineDynNames(undefined).size, 0);
});

test("collectDynNames：收集用例任意嵌套里的 $dyn 名称，跳过函数", () => {
  const tc = {
    label: "x",
    args: [{ $dyn: "pid_of", image: "explorer.exe" }, 123],
    steps: [{ args: [[{ deep: { $dyn: "point" } }]], expect: { check: () => true } }],
  };
  assert.deepEqual([...collectDynNames(tc)].sort(), ["pid_of", "point"]);
});

test('历史笔误 { $dyn: "explorerPid" } 必须被 unknown-dyn 拒绝', () => {
  const specs = cloneCatalog();
  caseOf(specs, "enumerateSurfacesForFrame", "taskbar-root").args[0] = { $dyn: "explorerPid" };
  const result = verifyCatalogIntegrity({ specs });
  assert.equal(result.ok, false);
  assert.deepEqual(result.badCases, [
    "enumerateSurfacesForFrame:taskbar-root(unknown-dyn:explorerPid)",
  ]);
});

test('历史笔误 { $dyn: "selfPid" } 必须被 unknown-dyn 拒绝', () => {
  const specs = cloneCatalog();
  caseOf(specs, "enumerateSurfacesForFrame", "notepad-root-foreign-pid").args[0] = {
    $dyn: "selfPid",
  };
  const result = verifyCatalogIntegrity({ specs });
  assert.equal(result.ok, false);
  assert.deepEqual(result.badCases, [
    "enumerateSurfacesForFrame:notepad-root-foreign-pid(unknown-dyn:selfPid)",
  ]);
});

test("嵌套在 steps[].args 深处的未知 $dyn 名称同样被拒绝；改动前的目录副本仍通过", () => {
  assert.equal(verifyCatalogIntegrity({ specs: cloneCatalog() }).ok, true);
  const specs = cloneCatalog();
  const tc = caseOf(specs, "setFocused", "notepad-edit-focus");
  tc.steps.push({ label: "probe", args: [[{ deep: { $dyn: "nope" } }]] });
  const result = verifyCatalogIntegrity({ specs });
  assert.equal(result.ok, false);
  assert.ok(
    result.badCases.includes("setFocused:notepad-edit-focus(unknown-dyn:nope)"),
    JSON.stringify(result.badCases),
  );
});

test("引擎源码读不出任何名称时 fail-closed：dyn-names-unresolved，而不是全放行", () => {
  const result = verifyCatalogIntegrity({ engineSource: "" });
  assert.equal(result.ok, false);
  assert.ok(
    result.badCases.some((item) => item.startsWith("__catalog__(dyn-names-unresolved")),
    JSON.stringify(result.badCases),
  );
  // 同时每个真实用到的名称都被判为未知（因为已知集合为空），不会出现 ok=true
  assert.ok(result.badCases.some((item) => item.includes("(unknown-dyn:self_pid)")));
});

test("两条补齐用例：实参是引擎认识的名称，compare 与 singleExpect 未被放宽", () => {
  const taskbar = caseOf(WIN97_SPECS, "enumerateSurfacesForFrame", "taskbar-root");
  const foreign = caseOf(WIN97_SPECS, "enumerateSurfacesForFrame", "notepad-root-foreign-pid");
  const root = caseOf(WIN97_SPECS, "enumerateSurfacesForFrame", "notepad-root");
  assert.deepEqual(taskbar.args[0], { $dyn: "pid_of", image: "explorer.exe" });
  assert.deepEqual(foreign.args[0], { $dyn: "self_pid" });
  // compare 与同规格 notepad-root 共用同一份 SURFACES_COMPARE（对象同一），逐值口径不变
  assert.equal(taskbar.compare, root.compare);
  assert.equal(foreign.compare, root.compare);
  assert.ok(taskbar.compare.volatileKeys instanceof Set && taskbar.compare.volatileKeys.size > 0);
  // taskbar-root：返回必须是带 surfaces 数组的对象（原判据）
  const checkTaskbar = taskbar.singleExpect.check;
  assert.equal(checkTaskbar({ surfaces: [] }), true);
  assert.equal(checkTaskbar(null), false);
  assert.equal(checkTaskbar(undefined), false);
  assert.equal(checkTaskbar({}), false);
  assert.equal(checkTaskbar([{ surfaces: [] }]), false);
  // notepad-root-foreign-pid：返回 null 或带 surfaces 数组的对象（原判据）
  const checkForeign = foreign.singleExpect.check;
  assert.equal(checkForeign(null), true);
  assert.equal(checkForeign({ surfaces: [] }), true);
  assert.equal(checkForeign({}), false);
  assert.equal(checkForeign(5), false);
  assert.equal(checkForeign(undefined), false);
});

test("--check-catalog 入口：通过时退出码 0，并报告 97 导出 / 531 用例", () => {
  const res = spawnSync(process.execPath, [PROBE, "--check-catalog"], { encoding: "utf8" });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /catalog verified ✓ \(97\/97 exports/u);
  assert.match(res.stdout, /cases=531/u);
});

// ── {$dyn} 伴随字段（复核第 4 条）：只认名称不够，引擎对必填字段缺失的行为是静默 SKIPPED ──

// 合成引擎源码：与真实引擎同形（同缩进 case 分支 + default），分支体里带一个嵌套 switch 以检验解析边界
const SYNTHETIC_ENGINE = [
  "function make() {",
  "  return async function resolveDyn(arg) {",
  "    switch (arg.$dyn) {",
  '      case "self_pid":',
  "        return process.pid;",
  '      case "pid_of": {',
  "        const list = await pidsOf(String(arg.image), { crossSession: arg.crossSession === true });",
  "        return list.length > 0 ? list[0].pid : SKIPPED;",
  "      }",
  '      case "point": {',
  "        switch (arg.inner) {",
  '          case "x": break;',
  "          default: break;",
  "        }",
  "        return arg.at;",
  "      }",
  '      case "ptr_token":',
  "        return format(rawStepValue(arg.from, arg.stepResults ?? []), arg.pidFrom, arg.style);",
  '      case "no_generation":',
  "        return String(rawStepValue(arg.from, arg.stepResults ?? [])).replace(/:generation:\\d+$/, '');",
  "      default:",
  "        throw new Error('unknown $dyn');",
  "    }",
  "  };",
  "}",
].join("\n");

test("loadEngineDynFields：各分支读取的字段集合与名称集合同源解析，嵌套 switch 不截断分支体", () => {
  const fields = loadEngineDynFields(SYNTHETIC_ENGINE);
  assert.deepEqual([...fields.keys()].sort(), [
    "no_generation",
    "pid_of",
    "point",
    "ptr_token",
    "self_pid",
  ]);
  assert.deepEqual([...fields.get("pid_of")].sort(), ["crossSession", "image"]);
  assert.deepEqual([...fields.get("point")].sort(), ["at", "inner"]);
  assert.deepEqual([...fields.get("ptr_token")].sort(), [
    "from",
    "pidFrom",
    "stepResults",
    "style",
  ]);
  assert.deepEqual([...fields.get("no_generation")].sort(), ["from", "stepResults"]);
  assert.equal(fields.get("self_pid").size, 0);
  assert.equal(loadEngineDynFields("").size, 0);
  assert.equal(loadEngineDynFields(undefined).size, 0);
  // 真实引擎：每个名称都有字段集合，且必填字段表的每一项都在引擎对应分支的读取集合里（否则自检会以 dyn-fields-stale 拒绝）
  const real = loadEngineDynFields(ENGINE_SOURCE);
  assert.deepEqual([...real.keys()].sort(), ENGINE_DYN_NAMES);
  for (const [name, required] of Object.entries(ENGINE_DYN_REQUIRED_FIELDS)) {
    for (const field of Object.keys(required))
      assert.ok(real.get(name).has(field), `引擎 ${name} 分支应读取 ${field}`);
  }
});

test("真实目录里的每个 {$dyn} 实参都带齐必填字段：226 个实参逐个校验通过", () => {
  const result = verifyCatalogIntegrity();
  assert.equal(result.ok, true, JSON.stringify(result.badCases));
  assert.equal(result.dynArgCount, 226);
  assert.equal(result.dynArgsWithRequired, 218);
  const nodes = WIN97_SPECS.flatMap((spec) =>
    (spec.cases ?? []).flatMap((tc) => [...collectDynNodes(tc)]),
  );
  assert.equal(nodes.length, result.dynArgCount);
  for (const node of nodes) {
    const required = ENGINE_DYN_REQUIRED_FIELDS[node.$dyn] ?? {};
    for (const [field, shapeOk] of Object.entries(required))
      assert.ok(field in node && shapeOk(node[field]), `${node.$dyn}.${field}`);
  }
});

test("collectDynNodes：收集用例任意嵌套里的 {$dyn} 实参对象，跳过函数", () => {
  const node = { $dyn: "pid_of", image: "explorer.exe" };
  const tc = {
    label: "x",
    args: [node, 123],
    steps: [
      { args: [[{ deep: { $dyn: "point", at: "taskbarSweep" } }]], expect: { check: () => true } },
    ],
  };
  const nodes = [...collectDynNodes(tc)];
  assert.equal(nodes.length, 2);
  assert.equal(nodes[0], node);
  assert.deepEqual([...collectDynNames(tc)].sort(), ["pid_of", "point"]);
});

test("必填字段缺失必须被拒绝：pid_of.image / point.at / ptr_token.from / no_generation.from", () => {
  const push = (arg) => {
    const specs = cloneCatalog();
    caseOf(specs, "setFocused", "notepad-edit-focus").steps.push({ label: "probe", args: [arg] });
    return verifyCatalogIntegrity({ specs }).badCases;
  };
  // 引擎对它们的缺省行为是静默 SKIPPED（String(undefined) 查不到映像 / 取不到点 / 原值 undefined），与 unknown $dyn 同类
  assert.ok(
    push({ $dyn: "pid_of" }).includes(
      "setFocused:notepad-edit-focus(dyn-missing-field:pid_of.image)",
    ),
  );
  assert.ok(
    push({ $dyn: "point" }).includes("setFocused:notepad-edit-focus(dyn-missing-field:point.at)"),
  );
  assert.ok(
    push({ $dyn: "ptr_token" }).includes(
      "setFocused:notepad-edit-focus(dyn-missing-field:ptr_token.from)",
    ),
  );
  assert.ok(
    push({ $dyn: "no_generation" }).includes(
      "setFocused:notepad-edit-focus(dyn-missing-field:no_generation.from)",
    ),
  );
  // 不带必填字段的名称照常通过
  const specs = cloneCatalog();
  caseOf(specs, "setFocused", "notepad-edit-focus").steps.push({
    label: "probe",
    args: [{ $dyn: "self_pid" }, { $dyn: "fg_pid" }],
  });
  assert.equal(verifyCatalogIntegrity({ specs }).ok, true);
});

test("必填字段形状不符必须被拒绝：image / at 须为非空字符串，from 须为带整数 $step 的步骤引用", () => {
  const push = (arg) => {
    const specs = cloneCatalog();
    caseOf(specs, "setFocused", "notepad-edit-focus").steps.push({ label: "probe", args: [arg] });
    return verifyCatalogIntegrity({ specs }).badCases;
  };
  assert.ok(
    push({ $dyn: "pid_of", image: "" }).includes(
      "setFocused:notepad-edit-focus(dyn-field-shape:pid_of.image)",
    ),
  );
  assert.ok(
    push({ $dyn: "pid_of", image: 42 }).includes(
      "setFocused:notepad-edit-focus(dyn-field-shape:pid_of.image)",
    ),
  );
  assert.ok(
    push({ $dyn: "point", at: 7 }).includes(
      "setFocused:notepad-edit-focus(dyn-field-shape:point.at)",
    ),
  );
  assert.ok(
    push({ $dyn: "ptr_token", from: "ref" }).includes(
      "setFocused:notepad-edit-focus(dyn-field-shape:ptr_token.from)",
    ),
  );
  assert.ok(
    push({ $dyn: "no_generation", from: { $step: "0" } }).includes(
      "setFocused:notepad-edit-focus(dyn-field-shape:no_generation.from)",
    ),
  );
  // 合法形状：引擎会读取的可选字段一并给出也通过
  const specs = cloneCatalog();
  caseOf(specs, "setFocused", "notepad-edit-focus").steps.push({
    label: "probe",
    args: [
      { $dyn: "pid_of", image: "explorer.exe", crossSession: true },
      { $dyn: "point", at: "taskbarSweep", axis: "y", index: 3 },
      {
        $dyn: "ptr_token",
        from: { $step: 1, $path: "element" },
        pidFrom: { $step: 0, $path: "ownerPid" },
        style: "0x",
      },
      { $dyn: "no_generation", from: { $step: 0, $path: "ref" } },
    ],
  });
  assert.deepEqual(verifyCatalogIntegrity({ specs }).badCases, []);
});

test("引擎在该分支从不读取的字段（拼写错误）必须被拒绝：dyn-unknown-field", () => {
  const push = (arg) => {
    const specs = cloneCatalog();
    caseOf(specs, "setFocused", "notepad-edit-focus").steps.push({ label: "probe", args: [arg] });
    return verifyCatalogIntegrity({ specs }).badCases;
  };
  // Image 拼错：引擎读不到，等于没给 image——两条违规同时报出
  const typo = push({ $dyn: "pid_of", Image: "explorer.exe" });
  assert.ok(typo.includes("setFocused:notepad-edit-focus(dyn-unknown-field:pid_of.Image)"));
  assert.ok(typo.includes("setFocused:notepad-edit-focus(dyn-missing-field:pid_of.image)"));
  assert.ok(
    push({ $dyn: "self_pid", foo: 1 }).includes(
      "setFocused:notepad-edit-focus(dyn-unknown-field:self_pid.foo)",
    ),
  );
  // 字段属于别的分支：同样拒绝（at 不是 pid_of 读取的字段）
  assert.ok(
    push({ $dyn: "pid_of", image: "explorer.exe", at: "taskbarSweep" }).includes(
      "setFocused:notepad-edit-focus(dyn-unknown-field:pid_of.at)",
    ),
  );
});

test("必填字段表与引擎脱节时 fail-closed：dyn-fields-stale / dyn-fields-unresolved，而不是表过期就全放行", () => {
  const specs = [{ name: "captureApp", cases: [{ label: "x", args: [{ $dyn: "self_pid" }] }] }];
  const expectedExports = ["captureApp"];
  // a) 合成引擎五个分支齐全且读到了全部必填字段：字段自检无违规
  const aligned = verifyCatalogIntegrity({
    specs,
    expectedExports,
    engineSource: SYNTHETIC_ENGINE,
  });
  assert.deepEqual(
    aligned.badCases.filter((item) => item.startsWith("__catalog__(dyn-fields")),
    [],
  );
  // b) 引擎里 pid_of 分支不再读取 image
  const noImage = SYNTHETIC_ENGINE.replace("String(arg.image)", "String(process.pid)");
  const stale = verifyCatalogIntegrity({ specs, expectedExports, engineSource: noImage });
  assert.equal(stale.ok, false);
  assert.ok(
    stale.badCases.some(
      (item) => item.startsWith("__catalog__(dyn-fields-stale") && item.includes("pid_of.image"),
    ),
    JSON.stringify(stale.badCases),
  );
  // c) 引擎里已无 ptr_token 名称
  const noPtr = SYNTHETIC_ENGINE.replace(/ {6}case "ptr_token":\n.*\n/u, "");
  const renamed = verifyCatalogIntegrity({ specs, expectedExports, engineSource: noPtr });
  assert.ok(
    renamed.badCases.some(
      (item) =>
        item.startsWith("__catalog__(dyn-fields-stale") &&
        item.includes("ptr_token（引擎已无此名称）"),
    ),
  );
  // d) ptr_token 分支还在但不再读 from：必填字段表对不上 → stale（不是 unresolved：分支表解析得出）
  const hollow = SYNTHETIC_ENGINE.replace(
    / {6}case "ptr_token":\n.*\n/u,
    '      case "ptr_token":\n        return SKIPPED;\n',
  );
  const hollowResult = verifyCatalogIntegrity({ specs, expectedExports, engineSource: hollow });
  assert.ok(
    hollowResult.badCases.some(
      (item) => item.startsWith("__catalog__(dyn-fields-stale") && item.includes("ptr_token.from"),
    ),
    JSON.stringify(hollowResult.badCases),
  );
  assert.ok(
    !hollowResult.badCases.some((item) => item.startsWith("__catalog__(dyn-fields-unresolved")),
  );
  // e) 读不出任何分支：名称与字段两项自检都拒绝（unresolved），且不误报成 stale
  const empty = verifyCatalogIntegrity({ specs, expectedExports, engineSource: "" });
  assert.equal(empty.ok, false);
  assert.ok(empty.badCases.some((item) => item.startsWith("__catalog__(dyn-names-unresolved")));
  assert.ok(empty.badCases.some((item) => item.startsWith("__catalog__(dyn-fields-unresolved")));
  assert.ok(!empty.badCases.some((item) => item.startsWith("__catalog__(dyn-fields-stale")));
  // $dyn 不是字符串：按违规报出，不让它混过名称比对
  const specsBadName = [{ name: "captureApp", cases: [{ label: "x", args: [{ $dyn: 42 }] }] }];
  assert.ok(
    verifyCatalogIntegrity({
      specs: specsBadName,
      expectedExports,
      engineSource: SYNTHETIC_ENGINE,
    }).badCases.includes("captureApp:x(dyn-name-not-string:42)"),
  );
});

test("--check-catalog 输出带 {$dyn} 伴随字段自检计数", () => {
  const res = spawnSync(process.execPath, [PROBE, "--check-catalog"], { encoding: "utf8" });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /`\$dyn` names 7\/7 in engine contract/u);
  assert.match(res.stdout, /`\$dyn` args 226 field-checked \(218 with required fields\)/u);
});

// ── 记事本窗口缺失（复核第 2 条）：采样点只取记事本，夹具门拿不到记事本事实即不成立 ──

const win = (h, pid, exe, cls, title, exb) => ({
  h,
  pid,
  exe,
  cls,
  title,
  x: exb[0],
  y: exb[1],
  w: exb[2],
  hh: exb[3],
  exb,
  iconic: 0,
  cloaked: 0,
  ex: 0,
});
const NOTEPAD_WIN = win(
  3,
  3968,
  "C:\\Windows\\notepad.exe",
  "Notepad",
  "Untitled - Notepad",
  [96, 96, 1208, 808],
);
const EXPLORER_WIN = win(
  7,
  11760,
  "C:\\Windows\\explorer.exe",
  "CabinetWClass",
  "Windows",
  [1423, 753, 2294, 1298],
);
const NORMAL_WIN = win(
  9,
  2222,
  "C:\\Windows\\System32\\cmd.exe",
  "ConsoleWindowClass",
  "cmd",
  [2, 2, 816, 616],
);

test("realWindowCenter 只取记事本窗口：没有记事本时不可得，不回退到资源管理器 / 普通窗口", () => {
  // 记事本在：采样点落在记事本编辑区（扩展框中下部）
  const withNotepad = { windows: [EXPLORER_WIN, NOTEPAD_WIN, NORMAL_WIN] };
  assert.deepEqual(resolveLivePicker(withNotepad, "realWindowCenter"), [
    Math.round(96 + 1208 * 0.5),
    Math.round(96 + 808 * 0.62),
  ]);
  // 记事本不在：修复前会回退到资源管理器（W14 真实输入与真实元素用例因此落在别人的窗口上）
  const withoutNotepad = { windows: [EXPLORER_WIN, NORMAL_WIN] };
  assert.equal(resolveLivePicker(withoutNotepad, "realWindowCenter"), undefined);
  assert.equal(resolveLivePicker({ windows: [NORMAL_WIN] }, "realWindowCenter"), undefined);
  assert.equal(resolveLivePicker(null, "realWindowCenter"), null);
  // 记事本窗口过小（< 200×150）同样不可得
  assert.equal(
    resolveLivePicker(
      { windows: [win(4, 1, "C:\\Windows\\notepad.exe", "Notepad", "", [0, 0, 120, 80])] },
      "realWindowCenter",
    ),
    undefined,
  );
  // realWindow（W12 截图类用例的「任意真实窗口」）回退链不变
  assert.equal(resolveLivePicker(withoutNotepad, "realWindow")?.h, EXPLORER_WIN.h);
  assert.equal(resolveLivePicker(withNotepad, "realWindow")?.h, NOTEPAD_WIN.h);
});

test("NOTEPAD_EDIT_FIXTURE：拿不到记事本事实即判夹具不成立（notepad-missing），不再默认成立", () => {
  const element = (ownerPid, role = "Edit") => ({ ref: "rt:1:2", role, ownerPid });
  const handle = { ok: true, element: 3968n };
  const withoutNotepad = { windows: [EXPLORER_WIN, NORMAL_WIN] };
  // 修复前：notepad 事实缺失时直接返回 { ok: true }，用例在资源管理器的元素上执行并记 MATCH
  assert.deepEqual(NOTEPAD_EDIT_FIXTURE(false)([element(11760)], withoutNotepad), {
    ok: false,
    why: "notepad-missing",
  });
  assert.deepEqual(NOTEPAD_EDIT_FIXTURE(true)([element(11760), handle], withoutNotepad), {
    ok: false,
    why: "notepad-missing",
  });
  assert.deepEqual(NOTEPAD_EDIT_FIXTURE(false)([element(11760)], null), {
    ok: false,
    why: "notepad-missing",
  });
  // 既有口径不变：记事本自己的元素成立；别人的元素判被遮挡；非元素判 real-element；句柄缺失判 handle
  const withNotepad = { windows: [EXPLORER_WIN, NOTEPAD_WIN] };
  assert.deepEqual(NOTEPAD_EDIT_FIXTURE(false)([element(3968)], withNotepad), {
    ok: true,
    why: "",
  });
  assert.deepEqual(NOTEPAD_EDIT_FIXTURE(false)([element(11760, "Button")], withNotepad), {
    ok: false,
    why: "occluded(ownerPid=11760,role=Button,notepadPid=3968)",
  });
  assert.deepEqual(NOTEPAD_EDIT_FIXTURE(false)([null], withNotepad), {
    ok: false,
    why: "real-element",
  });
  assert.deepEqual(NOTEPAD_EDIT_FIXTURE(true)([element(3968), { ok: false }], withNotepad), {
    ok: false,
    why: "handle",
  });
  // 归属进程无法核验（窗口记录没有整数 pid）同样不判成立
  assert.deepEqual(
    NOTEPAD_EDIT_FIXTURE(false)([element(3968)], { windows: [{ ...NOTEPAD_WIN, pid: undefined }] }),
    { ok: false, why: "notepad-pid-unknown" },
  );
});

test("runSpecCase：没有记事本窗口时，读采样点的真实目录用例两侧同跳过，不调被测", async () => {
  const spec = WIN97_SPECS.find((item) => item.name === "setFocused");
  const tc = caseOf(WIN97_SPECS, "setFocused", "notepad-edit-focus");
  let calls = 0;
  const engine = new Proxy(
    {},
    {
      get: (_target, prop) => {
        if (prop === "origHost") return {};
        return () => {
          calls += 1;
          throw new Error(`engine.${String(prop)} must not be called`);
        };
      },
    },
  );
  const row = await runSpecCase(engine, spec, tc, "diff", { windows: [EXPLORER_WIN, NORMAL_WIN] });
  assert.equal(calls, 0);
  assert.equal(row.status, "SKIPPED");
  assert.equal(row.skipped, true);
  assert.equal(row.reason, "live_fact_unavailable:realWindowCenter.0");
  assert.ok(
    row.steps.length > 1 &&
      row.steps.every((step) => step.skipped === true && step.status === "SKIPPED"),
  );
  // 对照：liveFacts 整体不可得（没有桌面快照）时同样跳过
  const none = await runSpecCase(engine, spec, tc, "diff", null);
  assert.equal(none.status, "SKIPPED");
  assert.equal(calls, 0);
});
