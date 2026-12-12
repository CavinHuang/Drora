// 原版 vs 重编译 ax_native.node 能力对齐验收。
// 分别加载两个 addon,逐能力调用并比对:
//   1. 导出面(名称集合与 typeof)
//   2. 参数校验行为(抛不抛、错误种类与文案;不抛时比返回值)
//   3. 只读能力实测(返回值整体比较;只归一元素 ref 的 generation 计数与 ptr 地址)
//   4. 剪贴板 round-trip(先备份用户剪贴板,测后恢复)
//   5. AX 错误路径与元素
// 用法:node parity-native.mjs
import process from "node:process";
import {
  READ_ONLY_CATALOG_SIZE,
  describeDiff,
  describeError,
  describeShape,
  elementOutcomeKind,
  expectedBoolean,
  fixtureChecks,
  recordCheck,
  reportChecks,
  resolveAddonPaths,
  sameElementOutcome,
  sameReturn,
  suiteError,
  uipiCatalogKey,
} from "./parity/win-parity-isolated-results.mjs";
import { NativeCallError, withNativeWorkers } from "./parity/win-parity-isolated-worker.mjs";

// 导出只为用例：s1-parity-native-suite 用桩 API 把整套检查逻辑驱动一遍，断言指定行的结局
//（2026-12-12，台账 114 第二轮返修；此前对这些行只有源码匹配的断言）。
export async function compare(origSide, restSide) {
  const { api: orig } = origSide;
  const { api: rest } = restSide;
  const results = [];
  const record = (row) => recordCheck(results, row);
  const check = (name, ok, detail) => record({ name, status: ok ? "MATCH" : "DIFF", detail });
  // 整体比较一行：两侧各调一次（并发发起，缩小两次采样之间的间隔），返回值归一后逐字相等才是 MATCH。
  const whole = async (name, call) => {
    const [a, b] = await Promise.all([call(orig), call(rest)]);
    const ok = sameReturn(a, b);
    check(name, ok, ok ? undefined : describeDiff(a, b));
  };
  // 列表类返回：两侧都是空数组时没有可观测对象，记 SKIP（覆盖缺口），不是通过；只有一侧是空数组判 DIFF。
  const list = (name, a, b) => {
    if (Array.isArray(a) && Array.isArray(b) && a.length === 0 && b.length === 0)
      return record({ name, status: "SKIP", detail: "两侧都没有枚举到条目（没有可观测对象）" });
    const ok = sameReturn(a, b);
    check(name, ok, ok ? undefined : describeDiff(a, b));
  };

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
    // 两侧都不抛异常时返回值也要相等（2026-12-12，台账 114 第三轮返修：此前只比抛不抛、错误种类与文案）。
    const probe = async (m) => {
      try {
        return { thrown: false, value: await m[name](...args) };
      } catch (e) {
        if (!(e instanceof NativeCallError)) throw e;
        return { thrown: true, name: e?.name, message: String(e?.message) };
      }
    };
    const a = await probe(orig);
    const b = await probe(rest);
    const ok = sameReturn(a, b);
    check(`validation: ${name}`, ok, ok ? undefined : describeDiff(a, b));
  }

  // —— 3. 只读能力 ——
  {
    await whole("isTrusted", (m) => m.isTrusted());
    await whole("probeAccessibility", (m) => m.probeAccessibility());
    await whole("probeAccessibilityStatus", (m) => m.probeAccessibilityStatus());
    await whole("isInteractiveSession", (m) => m.isInteractiveSession());
    await whole("isScreenCaptureSupported", (m) => m.isScreenCaptureSupported());
    await whole("screenCaptureStatus", (m) => m.screenCaptureStatus());
    await whole("dpiAwarenessInfo", (m) => m.dpiAwarenessInfo());
    await whole("startupError", (m) => m.startupError());
    await whole("processExecutablePath", (m) => m.processExecutablePath());
    check(
      "isFocusStealPrevented(initial)",
      (await orig.isFocusStealPrevented()) === (await rest.isFocusStealPrevented()),
    );
    await whole("cancelPendingInputHolds", (m) => m.cancelPendingInputHolds());
    // 台账 106 / O-42：High IL 中 self 也是 false。Medium→High 另用显式靶窗验证 true。
    const modes = [
      ["self", origSide.pid, restSide.pid, false],
      ["bogus", 999999999, 999999999, false],
    ];
    const uipiMode = process.env.CUA_UIPI_MODE;
    const fixturePid = (key) => {
      const pid = Number(process.env[key]);
      if (!Number.isSafeInteger(pid) || pid <= 4 || pid > 0x7fffffff)
        throw suiteError(`缺少 UIPI 靶进程：${key}`);
      return pid;
    };
    if (uipiMode === "high") {
      const explorer = fixturePid("CUA_UIPI_EXPLORER_PID");
      modes.push(["explorer", explorer, explorer, false], ["pid 4", 4, 4, false]);
    } else if (uipiMode === "medium") {
      const target = fixturePid("CUA_UIPI_HIGH_TARGET_PID");
      modes.push(["High IL target", target, target, true]);
    } else if (uipiMode !== undefined) {
      throw suiteError("CUA_UIPI_MODE 只接受 high 或 medium");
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

  {
    const [a, b] = await Promise.all([orig.displays(), rest.displays()]);
    list("displays", a, b);
  }

  {
    const [a, b] = await Promise.all([orig.cursorPoint(), rest.cursorPoint()]);
    // 修复原因（2026-12-12，台账 114 第二轮返修，第二次独立复核查出）：CursorPoint 在 GetCursorPos 失败时按官方口径
    // 返回 null（src/win/ax_win_module.cc）。原先下面直接读 a.x，会话没有可用的光标位置时整个套件以工具自己的
    // TypeError 中止——仍然是红，但归因不到「会话没有可用桌面」。两侧都是 null 是环境，明确报出来；不记成通过，
    // 也不记成跳过。只有一侧不是坐标是两侧行为不一致，由下面的检查判 DIFF。
    if (a === null && b === null) {
      throw suiteError(
        "cursorPoint 两侧都未返回坐标：会话没有可用的光标位置（GetCursorPos 失败），能力套件无法执行",
      );
    }
    // 返回值整体比较：原先的光标 ±80 像素容差撤掉（2026-12-12，台账 114 第三轮返修）。
    const ok = sameReturn(a, b);
    check("cursorPoint", ok, ok ? undefined : describeDiff(a, b));
  }

  {
    const [a, b] = await Promise.all([orig.listApplications(), rest.listApplications()]);
    // 修复原因（2026-12-12，台账 114 返修）：ListApplications 在 UIA 未就绪时按官方口径返回 null（非交互会话的
    // 启动态门禁，见 src/win/ax_win_module.cc）。原先下面直接对返回值 flatMap，null 会让整个套件以工具自己的
    // TypeError 中止——仍然是红，但归因不到「会话没有可用桌面」。
    // 两侧都是 null 是环境，明确报错，不记成通过，也不记成跳过；只有一侧不是数组是两侧行为不一致，判 DIFF。
    if (a === null && b === null) {
      throw suiteError(
        "listApplications 两侧都未返回数组：UIA 未就绪或会话没有可用桌面，能力套件无法执行",
      );
    }
    if (!Array.isArray(a) || !Array.isArray(b)) {
      // 应用列表只报条数，不展开每一行（行里有可执行路径）。
      const shape = (rows) =>
        Array.isArray(rows) ? `数组(${rows.length} 项)` : describeShape(rows);
      const detail = `orig=${shape(a)} rest=${shape(b)}`;
      record({ name: "listApplications", status: "DIFF", detail });
    } else {
      // 返回值整体比较（每一条的每一个字段、顺序）。原先只比键集合与 pid:bundle_id 集合，并对单侧的 runner 进程条目
      // 豁免（W6，2026-11-15）——我方漏枚举 runner 进程、或同一条目的 window_id／active／name 与官方不同，都能过门。
      // 两次枚举之间 runner 辅助进程进出会判 DIFF，明细把它标出来，重跑作业；不设豁免（2026-12-12，台账 114 第三轮返修）。
      list("listApplications", a, b);
    }
  }

  {
    const [a, b] = await Promise.all([orig.listWindows(), rest.listWindows()]);
    list("listWindows", a, b);
  }

  {
    const [a, b] = await Promise.all([
      orig.screenCaptureProbeWindows(),
      rest.screenCaptureProbeWindows(),
    ]);
    // 返回值整体比较（每个窗口的每个字段、顺序）。原先只比首个窗口的键集合、窗口身份集合与边界形状，并容忍 1 个
    // 对称瞬态差（W5，2026-11-11）——标题、ownerActive、边界取值、onScreen 与官方不同，或两侧各差一个不同的窗口，都能过门。
    list("screenCaptureProbeWindows", a, b);
  }

  // applicationInfo(node pid → null both)
  check(
    "applicationInfo(self)→null",
    (await orig.applicationInfo(origSide.pid)) === null &&
      (await rest.applicationInfo(restSide.pid)) === null,
  );

  // —— 4. AX 面错误路径与元素 ——
  {
    await whole("performAction(bogus)", (m) => m.performAction("bogus-ref", "press"));
    await whole("selectText(bogus)", (m) => m.selectText("bogus-ref"));
    await whole("setValue(bogus)", (m) => m.setValue("bogus-ref", "x"));
    await whole("setFocused(bogus)", (m) => m.setFocused("bogus-ref"));
    await whole("readElement(bogus)", (m) => m.readElement("bogus-ref"));

    // elementAtPoint(10,10)：先比「取到的是什么」（结局种类；错误封套与空值整体比较），两侧都是元素时再整体比这个元素。
    // 修复原因（2026-12-12，台账 114 返修，第一次独立复核查出）：「结果种类」单独成行——两侧都带 axError 而错误码
    // 不同，原先会落进下面夹具行的 SKIP；而夹具行原先任一侧为空也记 SKIP，CI 按默认模式运行、SKIP 不计退出码，
    // 官方取到元素、我方返回空就能过门。现在只有一侧取不到判 DIFF（见 fixtureChecks）。
    // 第二轮返修（第二次独立复核查出）：这一行原先按真值取 axError、再把错误码转成字符串比较——缺 ok、错误码类型
    // 不同、ok 真假不同、null 对 undefined 都会判成同一种结局，随后夹具行记 SKIP、默认门禁放行。现在整体比较
    //（sameElementOutcome）。
    // 第三轮返修（第三次独立复核查出）：夹具行原先只比键名、role、bounds 与 ref 形态，value、title、enabled、focused、
    // editable、actions 改了照样 MATCH；现在整个元素逐字段比较（只归一 ref 的 generation 计数与 ptr 地址）。
    const [ea, eb] = await Promise.all([orig.elementAtPoint(10, 10), rest.elementAtPoint(10, 10)]);
    const sameOutcome = sameElementOutcome(ea, eb);
    check(
      "elementAtPoint(10,10) outcome",
      sameOutcome,
      sameOutcome ? undefined : describeDiff(ea, eb),
    );
    fixtureChecks(
      elementOutcomeKind(ea) === "element" ? ea : null,
      elementOutcomeKind(eb) === "element" ? eb : null,
      { "elementAtPoint(10,10)": sameReturn },
      describeDiff,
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
        const restWrite = await rest.writeClipboardTextAsync(mark);
        const readFromOrig = await orig.readClipboardTextAsync();
        const origWrite = await orig.writeClipboardTextAsync(mark + "-2");
        const readFromRest = await rest.readClipboardTextAsync();
        // 两侧同一个调用的返回值整体比较（2026-12-12，台账 114 第三轮返修，提交前自查：这两行原先只看 ok === true，
        // 我方多返回一个键、或带着 ok:true 的同时多出 error 都能过门）。两次读到的 text 本来就不同，读结果只比封套的其余字段。
        const envelope = (read) =>
          read && typeof read === "object" ? { ...read, text: "" } : read;
        const writesMatch = sameReturn(origWrite, restWrite);
        const readsMatch = sameReturn(envelope(readFromOrig), envelope(readFromRest));
        check(
          names[0],
          restWrite?.ok === true &&
            readFromOrig?.ok === true &&
            readFromOrig.text === mark &&
            writesMatch,
          writesMatch ? undefined : describeDiff(origWrite, restWrite),
        );
        check(
          names[1],
          origWrite?.ok === true &&
            readFromRest?.ok === true &&
            readFromRest.text === mark + "-2" &&
            readsMatch,
          readsMatch ? undefined : describeDiff(envelope(readFromOrig), envelope(readFromRest)),
        );
      } finally {
        restored = (await orig.writeClipboardTextAsync(backup.text))?.ok === true;
      }
      if (!restored) throw suiteError("剪贴板文本恢复失败");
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
        `role=${describeShape(el?.role)} → ${describeShape(rt?.role)}`,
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
    logError(`[parity-native] ${describeError(error)}`);
    return 1;
  }
}

if (import.meta.main) process.exitCode = await main();
