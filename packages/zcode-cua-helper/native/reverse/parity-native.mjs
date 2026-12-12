// 原版 vs 重编译 ax_native.node 能力对齐验收。
// 分别加载两个 addon,逐能力调用并比对:
//   1. 导出面(名称集合与 typeof)
//   2. 参数校验行为(TypeError 消息逐字)
//   3. 只读能力实测(结构全等;动态值容差)
//   4. 剪贴板 round-trip(先备份用户剪贴板,测后恢复)
//   5. AX 错误路径与元素形状
// 用法:node parity-native.mjs
import process from "node:process";
import {
  CI_RUNNER_NOISE_PATTERN,
  READ_ONLY_CATALOG_SIZE,
  describeShape,
  elementOutcomeKind,
  expectedBoolean,
  fixtureChecks,
  recordCheck,
  reportChecks,
  resolveAddonPaths,
  sameElementOutcome,
  uipiCatalogKey,
} from "./parity/win-parity-isolated-results.mjs";
import { NativeCallError, withNativeWorkers } from "./parity/win-parity-isolated-worker.mjs";

// 导出只为用例：s1-parity-native-tools 用桩 API 把整套检查逻辑驱动一遍，断言指定行的结局
//（2026-12-12，台账 114 第二轮返修；此前对这些行只有源码匹配的断言）。
export async function compare(origSide, restSide) {
  const { api: orig } = origSide;
  const { api: rest } = restSide;
  const results = [];
  const record = (row) => recordCheck(results, row);
  const check = (name, ok, detail) => record({ name, status: ok ? "MATCH" : "DIFF", detail });

  // —— 1. 导出面 ——
  {
    const on = Object.keys(origSide.types).sort();
    const rn = Object.keys(restSide.types).sort();
    check(
      "export names",
      on.length > 0 && JSON.stringify(on) === JSON.stringify(rn),
      `orig-only:[${on.filter((n) => !rn.includes(n))}] rest-only:[${rn.filter((n) => !on.includes(n))}]`,
    );
    let typeOk = true;
    const typeDiff = [];
    for (const n of on) {
      if (origSide.types[n] !== "function" || restSide.types[n] !== "function") {
        typeOk = false;
        typeDiff.push(n);
      }
    }
    check("export types all function", typeOk, typeDiff.join(","));
  }

  // —— 2. 参数校验 ——
  const badCalls = {
    applicationInfo: ["x"],
    applicationInfoByAumid: [42],
    captureApp: ["x"],
    readElement: [42],
    elementAtPoint: ["x", "y"],
    moveTo: ["x", 1],
    scrollAt: [1, 2, "x"],
    mouseDown: [42],
    mouseUp: [42],
    drag: [1, 2, 3],
    clickAtPoint: [1, 2, 3],
    typeTextGlobal: [42],
    pressKeyGlobal: [42],
    keyDownGlobal: [42],
    keyUpGlobal: [42],
    holdKeyGlobal: [42],
    holdKeyGlobalAsync: [42],
    writeClipboardTextAsync: [42],
  };
  for (const [name, args] of Object.entries(badCalls)) {
    const probe = async (m) => {
      try {
        const r = await m[name](...args);
        return { thrown: false, value: JSON.stringify(r)?.slice(0, 80) };
      } catch (e) {
        if (!(e instanceof NativeCallError)) throw e;
        return { thrown: true, message: String(e?.message), type: e?.name };
      }
    };
    const a = await probe(orig);
    const b = await probe(rest);
    check(
      `validation: ${name}`,
      a.thrown === b.thrown && a.message === b.message && a.type === b.type,
      `orig=${JSON.stringify(a).slice(0, 120)} rest=${JSON.stringify(b).slice(0, 120)}`,
    );
  }

  // —— 3. 只读能力 ——
  const shape = (v) =>
    JSON.stringify(v, (k, val) =>
      typeof val === "number" && !Number.isInteger(val) ? "<num>" : val,
    );

  {
    check("isTrusted", (await orig.isTrusted()) === (await rest.isTrusted()));
    check(
      "probeAccessibility",
      (await orig.probeAccessibility()) === (await rest.probeAccessibility()),
    );
    check(
      "probeAccessibilityStatus",
      JSON.stringify(await orig.probeAccessibilityStatus()) ===
        JSON.stringify(await rest.probeAccessibilityStatus()),
    );
    check(
      "isInteractiveSession",
      (await orig.isInteractiveSession()) === (await rest.isInteractiveSession()),
    );
    check(
      "isScreenCaptureSupported",
      (await orig.isScreenCaptureSupported()) === (await rest.isScreenCaptureSupported()),
    );
    check(
      "screenCaptureStatus",
      (await orig.screenCaptureStatus()) === (await rest.screenCaptureStatus()),
    );
    check(
      "dpiAwarenessInfo",
      JSON.stringify(await orig.dpiAwarenessInfo()) ===
        JSON.stringify(await rest.dpiAwarenessInfo()),
    );
    check(
      "startupError",
      JSON.stringify(await orig.startupError()) === JSON.stringify(await rest.startupError()),
    );
    check(
      "processExecutablePath",
      JSON.stringify(await orig.processExecutablePath()) ===
        JSON.stringify(await rest.processExecutablePath()),
    );
    check(
      "isFocusStealPrevented(initial)",
      (await orig.isFocusStealPrevented()) === (await rest.isFocusStealPrevented()),
    );
    check(
      "cancelPendingInputHolds",
      shape(await orig.cancelPendingInputHolds()) === shape(await rest.cancelPendingInputHolds()),
    );
    // 台账 106 / O-42：High IL 中 self 也是 false。Medium→High 另用显式靶窗验证 true。
    const modes = [
      ["self", origSide.pid, restSide.pid, false],
      ["bogus", 999999999, 999999999, false],
    ];
    const uipiMode = process.env.CUA_UIPI_MODE;
    const fixturePid = (key) => {
      const pid = Number(process.env[key]);
      if (!Number.isSafeInteger(pid) || pid <= 4 || pid > 0x7fffffff)
        throw new Error(`缺少 UIPI 靶进程：${key}`);
      return pid;
    };
    if (uipiMode === "high") {
      const explorer = fixturePid("CUA_UIPI_EXPLORER_PID");
      modes.push(["explorer", explorer, explorer, false], ["pid 4", 4, 4, false]);
    } else if (uipiMode === "medium") {
      const target = fixturePid("CUA_UIPI_HIGH_TARGET_PID");
      modes.push(["High IL target", target, target, true]);
    } else if (uipiMode !== undefined) {
      throw new Error("CUA_UIPI_MODE 只接受 high 或 medium");
    }
    for (const [label, origPid, restPid, expected] of modes) {
      const a = await orig.isTargetElevated(origPid);
      const b = await rest.isTargetElevated(restPid);
      check(
        `isTargetElevated(${label})`,
        expectedBoolean(a, b, expected),
        `orig=${a} rest=${b} expected=${expected}`,
      );
    }
  }

  // displays:结构全等 + 值容差
  {
    const a = await orig.displays(),
      b = await rest.displays();
    const sameShape =
      shape(a.map((d) => ({ id: typeof d.id, bounds: d.bounds.map(Math.round), main: d.main }))) ===
      shape(b.map((d) => ({ id: typeof d.id, bounds: d.bounds.map(Math.round), main: d.main })));
    const scaleOk =
      a.length === b.length &&
      a.every((d, i) => Math.abs(d.scale_factor - b[i].scale_factor) < 0.01);
    check("displays (bounds/main/id-shape)", sameShape, `orig=${shape(a)} rest=${shape(b)}`);
    check(
      "displays scale_factor",
      scaleOk,
      `orig=${a.map((d) => d.scale_factor)} rest=${b.map((d) => d.scale_factor)}`,
    );
  }

  // cursorPoint:数值容差(探测间隙鼠标可能移动)
  {
    const a = await orig.cursorPoint(),
      b = await rest.cursorPoint();
    const point = (v) =>
      v !== null && typeof v === "object" && Number.isFinite(v.x) && Number.isFinite(v.y);
    // 修复原因（2026-12-12，台账 114 第二轮返修，第二次独立复核查出）：CursorPoint 在 GetCursorPos 失败时按官方口径
    // 返回 null（src/win/ax_win_module.cc）。原先下面直接读 a.x，会话没有可用的光标位置时整个套件以工具自己的
    // TypeError 中止——仍然是红，但归因不到「会话没有可用桌面」。两侧都是 null 是环境，明确报出来；不记成通过，
    // 也不记成跳过。只有一侧不是坐标是两侧行为不一致，由下面的检查判 DIFF。
    if (a === null && b === null) {
      throw new Error(
        "cursorPoint 两侧都未返回坐标：会话没有可用的光标位置（GetCursorPos 失败），能力套件无法执行",
      );
    }
    check(
      "cursorPoint",
      point(a) && point(b) && Math.abs(a.x - b.x) <= 80 && Math.abs(a.y - b.y) <= 80,
      `orig=${JSON.stringify(a)} rest=${JSON.stringify(b)}`,
    );
  }

  // listApplications:pid 集合与键形状
  {
    const [a, b] = await Promise.all([orig.listApplications(), rest.listApplications()]);
    // 修复原因（2026-12-12，台账 114 返修）：ListApplications 在 UIA 未就绪时按官方口径返回 null（非交互会话的
    // 启动态门禁，见 src/win/ax_win_module.cc）。原先下面直接对返回值 flatMap，null 会让整个套件以工具自己的
    // TypeError 中止——仍然是红，但归因不到「会话没有可用桌面」。
    // 第二轮返修（第二次独立复核查出）分两种情形：两侧都是 null 是环境，明确报错，不记成通过，也不记成跳过；
    // 只有一侧不是数组是两侧行为不一致，两行都记 DIFF，不再中止。报错与明细只描述形状（describeShape），
    // 不把应用清单（可执行路径）整个写进日志。
    if (a === null && b === null) {
      throw new Error(
        "listApplications 两侧都未返回数组：UIA 未就绪或会话没有可用桌面，能力套件无法执行",
      );
    }
    if (!Array.isArray(a) || !Array.isArray(b)) {
      // 应用列表只报条数，不展开每一行（行里有可执行路径）。
      const listShape = (rows) =>
        Array.isArray(rows) ? `数组(${rows.length} 项)` : describeShape(rows);
      const detail = `orig=${listShape(a)} rest=${listShape(b)}`;
      record({ name: "listApplications keys", status: "DIFF", detail });
      record({ name: "listApplications pid:exe set", status: "DIFF", detail });
    } else {
      const ka = new Set(a.flatMap((x) => Object.keys(x)));
      const kb = new Set(b.flatMap((x) => Object.keys(x)));
      check(
        "listApplications keys",
        JSON.stringify([...ka].sort()) === JSON.stringify([...kb].sort()),
        `orig=[${[...ka]}] rest=[${[...kb]}]`,
      );
      const pa = new Set(a.map((x) => `${x.pid}:${x.bundle_id}`));
      const pb = new Set(b.map((x) => `${x.pid}:${x.bundle_id}`));
      const onlyOrig = [...pa].filter((x) => !pb.has(x));
      const onlyRest = [...pb].filter((x) => !pa.has(x));
      // W6 2026-11-15（CI run 43685502935）：orig 与 rest 两次枚举之间，GitHub Actions
      // 自身的 hosted-compute-agent 辅助进程恰好在其中一侧消失（orig-only=…GitHub\
      // HostedComputeAgent\hosted-compute-agent），属 runner 环境噪声而非 addon 能力差。
      // 该检查本意是 API 形态（pid→exe 枚举能力）对齐而非进程清单恒等；对称差集中
      // exe 路径命中 CI runner 噪声模式的条目予以豁免（豁免项仍打进 detail 日志），
      // 其余差维持恒等要求，信号不放松。模式常量与输入×输出矩阵共用（win-parity-isolated-results.mjs）。
      // 同一个导出在输入×输出矩阵里是严格恒等、不豁免——稳定漏枚举由矩阵拦下（2026-12-12，台账 114 第二轮返修）。
      const exemptOrig = onlyOrig.filter((x) => CI_RUNNER_NOISE_PATTERN.test(x));
      const exemptRest = onlyRest.filter((x) => CI_RUNNER_NOISE_PATTERN.test(x));
      const signalOrig = onlyOrig.filter((x) => !CI_RUNNER_NOISE_PATTERN.test(x));
      const signalRest = onlyRest.filter((x) => !CI_RUNNER_NOISE_PATTERN.test(x));
      const pids = (entries) => entries.map((entry) => Number(entry.split(":")[0]));
      // 修复原因（2026-12-12，台账 114 第二轮返修，第二次独立复核查出）：这条豁免原先只在判 DIFF 时随 detail 打印，
      // 放行时日志里看不出来。现在只要有过豁免就单独打一行（只给 PID，不给路径）；判定不变。
      if (exemptOrig.length + exemptRest.length > 0) {
        console.log(
          `note: listApplications 有 runner 进程的单侧进出已豁免：orig 侧多出 pid=[${pids(exemptOrig)}] rest 侧多出 pid=[${pids(exemptRest)}]`,
        );
      }
      check(
        "listApplications pid:exe set",
        signalOrig.length === 0 && signalRest.length === 0,
        `orig-only=[${pids(signalOrig)}] rest-only=[${pids(signalRest)}]` +
          (exemptOrig.length + exemptRest.length > 0
            ? ` (exempt ci-runner-noise: orig=[${pids(exemptOrig)}] rest=[${pids(exemptRest)}])`
            : ""),
      );
    }
  }

  // listWindows
  {
    const a = await orig.listWindows();
    const b = await rest.listWindows();
    check("listWindows", JSON.stringify(a) === JSON.stringify(b));
  }

  // screenCaptureProbeWindows:窗口集合 + 键形状
  {
    const [a, b] = await Promise.all([
      orig.screenCaptureProbeWindows(),
      rest.screenCaptureProbeWindows(),
    ]);
    const ka = a.length ? Object.keys(a[0]).sort() : [];
    const kb = b.length ? Object.keys(b[0]).sort() : [];
    fixtureChecks(a[0], b[0], {
      "probeWindows element keys": () => JSON.stringify(ka) === JSON.stringify(kb),
    }).forEach(record);
    const wa = new Set(a.map((w) => `${w.windowId}:${w.ownerPid}:${w.ownerBundleId}`));
    const wb = new Set(b.map((w) => `${w.windowId}:${w.ownerPid}:${w.ownerBundleId}`));
    const onlyO = [...wa].filter((x) => !wb.has(x));
    const onlyR = [...wb].filter((x) => !wa.has(x));
    // W5 2026-11-11：两次枚举间桌面窗瞬态进出（toast/overlay 类）各 1 差且计数相等
    // =噪声（自对照两次同 addon 运行 drift=0，orig/rest 间隔一次进程 spawn 实证）——
    // 容忍 ≤1 对称瞬态差，恒等要求移至 probe-one-win 的独立双进程对照（无间隔）。
    check(
      "probeWindows window set",
      (onlyO.length === 0 && onlyR.length === 0) ||
        (onlyO.length <= 1 && onlyR.length <= 1 && a.length === b.length),
      `orig-only=${onlyO.length} rest-only=${onlyR.length} (counts ${a.length}/${b.length})`,
    );
    fixtureChecks(a[0], b[0], {
      "probeWindows bounds shape": (fa, fb) =>
        [fa, fb].every((w) =>
          ["x", "y", "width", "height"].every((key) => Number.isFinite(w.bounds?.[key])),
        ) && shape([fa.bounds]) === shape([fb.bounds]),
    }).forEach(record);
  }

  // applicationInfo(node pid → null both)
  check(
    "applicationInfo(self)→null",
    (await orig.applicationInfo(origSide.pid)) === null &&
      (await rest.applicationInfo(restSide.pid)) === null,
  );

  // —— 4. AX 面错误路径与元素形状 ——
  {
    const a = await orig.performAction("bogus-ref", "press");
    const b = await rest.performAction("bogus-ref", "press");
    check(
      "performAction(bogus)",
      JSON.stringify(a) === JSON.stringify(b),
      `orig=${JSON.stringify(a)} rest=${JSON.stringify(b)}`,
    );
    const sa = await orig.selectText("bogus-ref");
    const sb = await rest.selectText("bogus-ref");
    check(
      "selectText(bogus)",
      JSON.stringify(sa) === JSON.stringify(sb),
      `orig=${JSON.stringify(sa)} rest=${JSON.stringify(sb)}`,
    );
    const va = await orig.setValue("bogus-ref", "x");
    const vb = await rest.setValue("bogus-ref", "x");
    check(
      "setValue(bogus)",
      JSON.stringify(va) === JSON.stringify(vb),
      `orig=${JSON.stringify(va)} rest=${JSON.stringify(vb)}`,
    );
    const fa = await orig.setFocused("bogus-ref");
    const fb = await rest.setFocused("bogus-ref");
    check(
      "setFocused(bogus)",
      JSON.stringify(fa) === JSON.stringify(fb),
      `orig=${JSON.stringify(fa)} rest=${JSON.stringify(fb)}`,
    );
    const ra = await orig.readElement("bogus-ref");
    const rb = await rest.readElement("bogus-ref");
    check(
      "readElement(bogus)",
      JSON.stringify(ra) === JSON.stringify(rb),
      `orig=${JSON.stringify(ra)} rest=${JSON.stringify(rb)}`,
    );

    // elementAtPoint(10,10)：先比「取到的是什么」，再在两侧都取到元素时比键集合、role、bounds、ref 形态（桌面左上角元素）。
    // 修复原因（2026-12-12，台账 114 返修，第一次独立复核查出）：「结果种类」单独成行——两侧都带 axError 而错误码
    // 不同，原先会落进下面夹具行的 SKIP；而夹具行原先任一侧为空也记 SKIP，CI 按默认模式运行、SKIP 不计退出码，
    // 官方取到元素、我方返回空就能过门。现在只有一侧取不到判 DIFF（见 fixtureChecks）。
    // 第二轮返修（第二次独立复核查出）：这一行原先按真值取 axError、再把错误码转成字符串比较——缺 ok、错误码类型
    // 不同、ok 真假不同、null 对 undefined 都会判成同一种结局，随后夹具行记 SKIP、默认门禁放行。现在整体比较
    //（sameElementOutcome）；夹具行只在结局是元素时才有夹具。
    const [ea, eb] = await Promise.all([orig.elementAtPoint(10, 10), rest.elementAtPoint(10, 10)]);
    check(
      "elementAtPoint(10,10) outcome",
      sameElementOutcome(ea, eb),
      `orig=${describeShape(ea)} rest=${describeShape(eb)}`,
    );
    fixtureChecks(
      elementOutcomeKind(ea) === "element" ? ea : null,
      elementOutcomeKind(eb) === "element" ? eb : null,
      {
        "elementAtPoint keys": (a, b) =>
          JSON.stringify(Object.keys(a).sort()) === JSON.stringify(Object.keys(b).sort()),
        "elementAtPoint role": (a, b) => typeof a.role === "string" && a.role === b.role,
        "elementAtPoint bounds": (a, b) =>
          a.bounds != null && JSON.stringify(a.bounds) === JSON.stringify(b.bounds),
        "elementAtPoint ref-format": (a, b) =>
          [a, b].every((element) => /^rt:\d+:/.test(element.ref ?? "")),
      },
    ).forEach(record);
  }

  // —— 5. 剪贴板 round-trip(备份/恢复)——
  {
    const backup = await orig.readClipboardTextAsync();
    const names = ["clipboard rest-write→orig-read", "clipboard orig-write→rest-read"];
    if (backup?.ok !== true || typeof backup.text !== "string") {
      // 无可恢复的文本备份就不覆盖剪贴板，CI 上仍明确记录两个覆盖缺口。
      names.forEach((name) => record({ name, status: "SKIP", detail: "剪贴板文本备份不可得" }));
    } else {
      const mark = `ax-parity-${Date.now()}`;
      let restored;
      try {
        const w1 = await rest.writeClipboardTextAsync(mark);
        const readFromOrig = await orig.readClipboardTextAsync();
        const w2 = await orig.writeClipboardTextAsync(mark + "-2");
        const readFromRest = await rest.readClipboardTextAsync();
        check(names[0], w1?.ok === true && readFromOrig?.ok === true && readFromOrig.text === mark);
        check(
          names[1],
          w2?.ok === true && readFromRest?.ok === true && readFromRest.text === mark + "-2",
        );
      } finally {
        restored = (await orig.writeClipboardTextAsync(backup.text))?.ok === true;
      }
      if (!restored) throw new Error("剪贴板文本恢复失败");
    }
  }

  // captureApp(invalid) → null
  check(
    "captureApp(invalid)→null",
    (await orig.captureApp(999999999)) === null && (await rest.captureApp(999999999)) === null,
  );

  // preventActivation 状态机 round-trip
  {
    await orig.preventActivation();
    const o1 = await orig.isFocusStealPrevented();
    await orig.reenableActivation();
    const o2 = await orig.isFocusStealPrevented();
    await rest.preventActivation();
    const r1 = await rest.isFocusStealPrevented();
    await rest.reenableActivation();
    const r2 = await rest.isFocusStealPrevented();
    check("preventActivation toggle", o1 === r1 && o2 === r2, `orig=${o1}/${o2} rest=${r1}/${r2}`);
  }

  // —— 6. AX round-trip:elementAtPoint 的 ref 必须能被自家 readElement 解析 ——
  {
    for (const [label, m] of [
      ["orig", orig],
      ["rest", rest],
    ]) {
      const el = await m.elementAtPoint(1280, 700);
      const rt = el?.ref ? await m.readElement(el.ref) : null;
      check(
        `readElement round-trip (${label})`,
        Boolean(rt),
        `role=${el?.role} → ${rt ? rt.role : "null"}`,
      );
    }
  }

  // 目录完整性：实际执行的行数必须等于当前 UIPI 模式下的目录大小。
  return reportChecks(results, "能力对齐验收", {
    expected: READ_ONLY_CATALOG_SIZE[uipiCatalogKey()],
  });
}

export async function main(options, logError = console.error) {
  try {
    const paths = await resolveAddonPaths(import.meta.dirname, options);
    return await withNativeWorkers(paths, compare);
  } catch (error) {
    logError(`[parity-native] ${error.message}`);
    return 1;
  }
}

if (import.meta.main) process.exitCode = await main();
