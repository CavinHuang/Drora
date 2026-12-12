// 原版 vs 重编译 ax_native.node 能力对齐验收。
// 分别加载两个 addon,逐能力调用并比对:
//   1. 导出面(名称集合与 typeof)
//   2. 参数校验行为(两侧结果整体比较，且都必须抛出 TypeError)
//   3. 只读能力实测(等值与形态同时检查:两侧返回值相等,且两侧各自满足这一行的类型期望)
//   4. 剪贴板 round-trip(先备份用户剪贴板,测后恢复)
//   5. AX 错误路径与元素
// 用法:node parity-native.mjs
import process from "node:process";
import {
  READ_ONLY_CATALOG_SIZE,
  SHAPE_CHECKS,
  arrayShapeIssues,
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
import {
  READ_ONLY_TYPES,
  axErrorIs,
  clipboardReadIssues,
  clipboardWriteIssues,
  expectNull,
  issuesDetail,
  typeErrorOutcomeIssues,
} from "./parity/win-parity-expectations.mjs";

// —— 行级类型期望（2026-12-12，台账 114 第四轮返修，第四次独立复核第 4 条）——
// 每一行既要求两侧返回值相等（sameReturn），又要求两侧各自满足这一行的形态或期望值断言：两侧同错判 DIFF，
// 不因为相等而放过。断言函数一律 (value) => string[]，空数组表示满足；形态断言用共用模块的
// SHAPE_CHECKS／arrayShapeIssues，行级类型期望（布尔、null、固定取值集合、钉死的封套、必须抛出的 TypeError）与
// 明细拼装 issuesDetail 在 win-parity-expectations.mjs，每条期望的原生源码依据写在那边的注释里。

// 导出只为用例：s1-parity-native-suite 与 s1-parity-native-suite-shape 用桩 API 把整套检查逻辑驱动一遍，
// 断言指定行的结局（2026-12-12，台账 114 第二轮返修；此前对这些行只有源码匹配的断言）。
export async function compare(origSide, restSide) {
  const { api: orig } = origSide;
  const { api: rest } = restSide;
  const results = [];
  const record = (row) => recordCheck(results, row);
  const check = (name, ok, detail) => record({ name, status: ok ? "MATCH" : "DIFF", detail });
  // 等值＋形态一行（2026-12-12，台账 114 第四轮返修，第四次独立复核第 4 条）：此前撤容差时把形态断言一并撤了，
  // 只比相等——两侧同错（非有限坐标、两侧都是 null 的显示器、缺 bounds 的探针窗、畸形 ref 加数字 role 的元素）
  // 判 MATCH、退出 0。现在两侧各自满足 issuesOf 才是 MATCH。明细（issuesDetail）要能看出是「两侧不等」还是
  //「哪一侧的形态不满足、缺哪个字段」，只写字段路径与形状。kind 是行内断言的种类词（「形态」或「期望」）。
  const dual = async (name, call, issuesOf, kind) => {
    const [a, b] = await Promise.all([call(orig), call(rest)]);
    const detail = issuesDetail(a, b, issuesOf, kind);
    check(name, !detail, detail || undefined);
  };
  // 列表类返回：两侧都是空数组记 SKIP——两侧都没有返回可比较的条目（覆盖缺口，不解释原因），不是通过；
  // 只有一侧是空数组判 DIFF；其余情形等值与形态同时检查。
  const list = (name, a, b, issuesOf) => {
    if (Array.isArray(a) && Array.isArray(b) && a.length === 0 && b.length === 0)
      return record({ name, status: "SKIP", detail: "两侧都没有返回可比较的条目（覆盖缺口）" });
    const detail = issuesDetail(a, b, issuesOf);
    check(name, !detail, detail || undefined);
  };

  // —— 1. 导出面 ——
  {
    const on = Object.keys(origSide.types).sort();
    const rn = Object.keys(restSide.types).sort();
    // 类型期望（2026-12-12，台账 114 第四轮返修）：导出面是非空字符串组成的非空数组，两侧各自检查。
    // 导出名是工具自身的 API 名，不是返回值，差异明细照旧给出名字。
    const namesOk = (names) =>
      names.length > 0 && names.every((name) => typeof name === "string" && name.length > 0);
    const equal = JSON.stringify(on) === JSON.stringify(rn);
    check(
      "export names",
      namesOk(on) && namesOk(rn) && equal,
      namesOk(on) && namesOk(rn) && equal
        ? undefined
        : `orig-only:[${on.filter((n) => !rn.includes(n))}] rest-only:[${rn.filter((n) => !on.includes(n))}]`,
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
    // 两侧结果整体比较（2026-12-12，台账 114 第三轮返修：此前只比抛不抛、错误种类与文案），并且两侧都必须抛出
    // TypeError（第四轮返修，提交前自查：整体比较换上时把「该抛的调用要真的抛」也撤了——两侧都返回 false 也能 MATCH）。
    // 这 18 个调用的实参形态都不合法，源码在实参校验处一律抛 TypeError。UIA 门禁在实参校验之前，未就绪时输入类导出
    // 同步返回 false、AX 类导出返回 null——那种会话走不到这里：后面 listApplications 两侧都是 null 就中止。
    // 异常经 NativeCallError 封装后进比较值，不原样进日志；明细走 describeDiff（异常的 name／message 按
    // 字符串长度给出）。
    const probe = async (m) => {
      try {
        return { thrown: false, value: await m[name](...args) };
      } catch (e) {
        if (!(e instanceof NativeCallError)) throw e;
        return { thrown: true, name: e?.name, message: String(e?.message) };
      }
    };
    const [a, b] = await Promise.all([probe(orig), probe(rest)]);
    const detail = issuesDetail(a, b, typeErrorOutcomeIssues, "期望");
    check(`validation: ${name}`, !detail, detail || undefined);
  }

  // —— 3. 只读能力（类型期望逐条对照原生源码，2026-12-12，台账 114 第四轮返修）——
  //   isTrusted／probeAccessibility：布尔（ax_win_module.cc，直返 IsUiaReady()）；
  //   probeAccessibilityStatus：{ok: 布尔, axError: ok ? null : "api_disabled"}（同文件，官方 0x18001ceb0）；
  //   isInteractiveSession：布尔（同文件，直返 g_startup_ok）；
  //   isScreenCaptureSupported：布尔（screen_capture_win.cc，直返 IsWgcCaptureRuntimeReady()）；
  //   screenCaptureStatus："granted"｜"unknown"｜"denied"（同文件，官方 0x18001d170）；
  //   dpiAwarenessInfo：{awareness: 整数, per_monitor_v2: 布尔, scope: "none"｜"thread"｜"process"}
  //     （ax_win_module.cc 官方 0x180004b70；scope 取值集合来自 ax_win_state.cc 的 InitModule）；
  //   startupError：字符串或 null（ax_win_module.cc：启动成功 → null，否则错误串；串内容不定，只断言类型）；
  //   processExecutablePath：本套件无参调用，官方在实参不是 number 时返回 null（ax_win_module.cc），期望 null；
  //   isFocusStealPrevented：恒 false（input_hook_win.cc：读 g_prevent_activation 后丢弃，固定返回 false）；
  //   cancelPendingInputHolds：布尔（input_hook_win.cc：返回 ReleaseAllHeld() 的结果，类型不定值故只断言布尔）。
  {
    // 类型期望从共用表逐条取（READ_ONLY_TYPES，源码依据见 win-parity-expectations.mjs）。
    await dual("isTrusted", (m) => m.isTrusted(), READ_ONLY_TYPES.isTrusted);
    await dual(
      "probeAccessibility",
      (m) => m.probeAccessibility(),
      READ_ONLY_TYPES.probeAccessibility,
    );
    await dual(
      "probeAccessibilityStatus",
      (m) => m.probeAccessibilityStatus(),
      READ_ONLY_TYPES.probeAccessibilityStatus,
    );
    await dual(
      "isInteractiveSession",
      (m) => m.isInteractiveSession(),
      READ_ONLY_TYPES.isInteractiveSession,
    );
    await dual(
      "isScreenCaptureSupported",
      (m) => m.isScreenCaptureSupported(),
      READ_ONLY_TYPES.isScreenCaptureSupported,
    );
    await dual(
      "screenCaptureStatus",
      (m) => m.screenCaptureStatus(),
      READ_ONLY_TYPES.screenCaptureStatus,
    );
    await dual("dpiAwarenessInfo", (m) => m.dpiAwarenessInfo(), READ_ONLY_TYPES.dpiAwarenessInfo);
    await dual("startupError", (m) => m.startupError(), READ_ONLY_TYPES.startupError);
    await dual("processExecutablePath", (m) => m.processExecutablePath(), expectNull);
    {
      const [a, b] = await Promise.all([
        orig.isFocusStealPrevented(),
        rest.isFocusStealPrevented(),
      ]);
      const ok = expectedBoolean(a, b, false);
      check(
        "isFocusStealPrevented(initial)",
        ok,
        ok ? undefined : `官方 ${describeShape(a)}／我方 ${describeShape(b)}，期望 false`,
      );
    }
    await dual(
      "cancelPendingInputHolds",
      (m) => m.cancelPendingInputHolds(),
      READ_ONLY_TYPES.cancelPendingInputHolds,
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
      const [a, b] = await Promise.all([
        orig.isTargetElevated(origPid),
        rest.isTargetElevated(restPid),
      ]);
      const ok = expectedBoolean(a, b, expected);
      // 明细用 describeShape：布尔给原值，畸形返回只给形状（2026-12-12，台账 114 第四轮返修，第四次独立复核
      // 第 7 条：此前 `orig=${a} rest=${b}` 把返回值直接插值进明细）。
      check(
        `isTargetElevated(${label})`,
        ok,
        ok ? undefined : `官方 ${describeShape(a)}／我方 ${describeShape(b)}，期望 ${expected}`,
      );
    }
  }

  {
    const [a, b] = await Promise.all([orig.displays(), rest.displays()]);
    list("displays", a, b, (v) => arrayShapeIssues("display", v));
  }

  {
    const [a, b] = await Promise.all([orig.cursorPoint(), rest.cursorPoint()]);
    // 修复原因（2026-12-12，台账 114 第二轮返修，第二次独立复核查出）：CursorPoint 在 GetCursorPos 失败时按官方口径
    // 返回 null（src/win/ax_win_module.cc）。两侧都是 null 是环境，明确报出来；不记成通过，也不记成跳过。
    if (a === null && b === null) {
      throw suiteError(
        "cursorPoint 两侧都未返回坐标：会话没有可用的光标位置（GetCursorPos 失败），能力套件无法执行",
      );
    }
    // 等值＋形态（2026-12-12，台账 114 第四轮返修，第四次独立复核第 4 条）：两侧各自满足 SHAPE_CHECKS.cursorPoint，
    // 两侧都是非有限坐标时不再因为相等而放过。
    const ok =
      sameReturn(a, b) &&
      SHAPE_CHECKS.cursorPoint(a).length === 0 &&
      SHAPE_CHECKS.cursorPoint(b).length === 0;
    check("cursorPoint", ok, ok ? undefined : issuesDetail(a, b, SHAPE_CHECKS.cursorPoint));
  }

  let appsOrig;
  {
    const [a, b] = await Promise.all([orig.listApplications(), rest.listApplications()]);
    appsOrig = a;
    // 修复原因（2026-12-12，台账 114 返修）：ListApplications 在 UIA 未就绪时按官方口径返回 null（非交互会话的
    // 启动态门禁，见 src/win/ax_win_module.cc）。两侧都是 null 是环境，明确报错，不记成通过，也不记成跳过；
    // 只有一侧不是数组是两侧行为不一致，由下面的 list 判 DIFF。
    if (a === null && b === null) {
      throw suiteError(
        "listApplications 两侧都未返回数组：UIA 未就绪或会话没有可用桌面，能力套件无法执行",
      );
    }
    // 返回值整体比较（每一条的每一个字段、顺序），并两侧各自满足应用条目形态（2026-12-12，台账 114 第四轮返修）。
    // 原先只比键集合与 pid:bundle_id 集合，并对单侧的 runner 进程条目豁免（W6，2026-11-15）——豁免已于第三轮返修撤掉。
    list("listApplications", a, b, (v) => arrayShapeIssues("appEntry", v));
  }

  {
    // 修复原因（2026-12-12，台账 114 第四轮返修，第四次独立复核第 8 条）：官方 ListWindows 在实参不是 number 时
    // 直接返回空数组（src/win/ax_win_module.cc 的 ListWindows），第 17 步原先的无参调用说明不了任何事——空数组
    // 是缺 PID 实参的结果。改带 PID 调用：PID 取自官方侧 listApplications() 条目中 window_id > 0 的第一个
    //（从官方侧取：官方侧是参照基准；两侧的 listApplications 可能不同，两侧共用同一个 PID）。
    // 取不到这样的条目时记 SKIP——没有 window_id > 0 的应用条目可用，覆盖缺口，不解释原因。
    const pick = Array.isArray(appsOrig)
      ? appsOrig.find(
          (row) =>
            row !== null &&
            typeof row === "object" &&
            Number.isSafeInteger(row.window_id) &&
            row.window_id > 0,
        )
      : undefined;
    const pid = pick && Number.isSafeInteger(pick.pid) && pick.pid > 0 ? pick.pid : undefined;
    if (pid === undefined) {
      record({
        name: "listWindows",
        status: "SKIP",
        detail: "应用条目里没有 window_id > 0 的条目可用，无法带 PID 调用（覆盖缺口）",
      });
    } else {
      const [a, b] = await Promise.all([orig.listWindows(pid), rest.listWindows(pid)]);
      list("listWindows", a, b, (v) => arrayShapeIssues("window", v, "window_id"));
    }
  }

  {
    const [a, b] = await Promise.all([
      orig.screenCaptureProbeWindows(),
      rest.screenCaptureProbeWindows(),
    ]);
    // 返回值整体比较（每个窗口的每个字段、顺序），并两侧各自满足探针窗形态（windowId 不重复）——
    // 2026-12-12，台账 114 第四轮返修，第四次独立复核第 4 条。原先只比首个窗口的键集合、窗口身份集合与边界形状，
    // 并容忍 1 个对称瞬态差（W5，2026-11-11），已于第三轮返修撤掉。
    list("screenCaptureProbeWindows", a, b, (v) => arrayShapeIssues("probeWindow", v, "windowId"));
  }

  {
    // applicationInfo(node pid → null both)：期望值 null，两侧各自检查（官方口径见 src/win/ax_win_module.cc
    // 的 ApplicationInfo：pid <= 0 或无主窗口 → null）。
    const [a, b] = await Promise.all([
      orig.applicationInfo(origSide.pid),
      rest.applicationInfo(restSide.pid),
    ]);
    const ok = a === null && b === null;
    check(
      "applicationInfo(self)→null",
      ok,
      ok ? undefined : `官方 ${describeShape(a)}／我方 ${describeShape(b)}，期望 null`,
    );
  }

  // —— 4. AX 面错误路径与元素 ——
  {
    // bogus AX 路径（2026-12-12，台账 114 第四轮返修，施工方集成时补；提交前自查把错误码钉死）：此前只比两侧相等。
    // 用形态合法的实参调用这四个导出、引用解析不到，源码一律返回 {ok:false, axError:"invalid_element"}（src/win/ax_win_uia.cc
    // 的 PerformAction／SetValue／SelectText／SetFocused：先过实参校验，再由 ResolveElementByRefString 查缓存，查不到
    // 给 invalid_element；封套见 src/win/ax_win_state.cc 的 AxErrorResult）——两侧既整体比较，又各自等于这个封套。
    // readElement 对解析不到的引用返回 null（同文件 ReadElement：无代次 ref 或陈旧元素一律 null）——期望值 null。
    await dual(
      "performAction(bogus)",
      (m) => m.performAction("bogus-ref", "press"),
      axErrorIs("invalid_element"),
    );
    await dual(
      "selectText(bogus)",
      (m) => m.selectText("bogus-ref", 0, 1),
      axErrorIs("invalid_element"),
    );
    await dual(
      "setValue(bogus)",
      (m) => m.setValue("bogus-ref", "x"),
      axErrorIs("invalid_element"),
    );
    await dual("setFocused(bogus)", (m) => m.setFocused("bogus-ref"), axErrorIs("invalid_element"));
    await dual("readElement(bogus)", (m) => m.readElement("bogus-ref"), expectNull);

    // elementAtPoint(10,10)：先比「取到的是什么」（结局种类；错误封套与空值整体比较），两侧都是元素时再整体比这个元素。
    // 修复原因（2026-12-12，台账 114 返修，第一次独立复核查出）：「结果种类」单独成行——两侧都带 axError 而错误码
    // 不同，原先会落进下面夹具行的 SKIP；而夹具行原先任一侧为空也记 SKIP，CI 按默认模式运行、SKIP 不计退出码，
    // 官方取到元素、我方返回空就能过门。现在只有一侧取不到判 DIFF（见 fixtureChecks）。
    // 第二轮返修（第二次独立复核查出）：这一行原先按真值取 axError、再把错误码转成字符串比较。现在整体比较
    //（sameElementOutcome）。
    // 第四轮返修（2026-12-12，台账 114，第四次独立复核第 4 条）：结局行与夹具行都加形态断言——两侧各自满足
    // SHAPE_CHECKS.element（元素，或合法的错误封套：ok 是 false 且 axError 是 invalid_target／ax_unavailable）。
    // 两侧都返回畸形元素（如只有畸形 ref 与数字 role）时不再因为结局种类相同而放过；两侧都是非法错误封套时
    // 结局行判 DIFF（夹具行此时两侧都没有夹具，仍记 SKIP）。
    const [ea, eb] = await Promise.all([orig.elementAtPoint(10, 10), rest.elementAtPoint(10, 10)]);
    const sameOutcome =
      sameElementOutcome(ea, eb) &&
      SHAPE_CHECKS.element(ea).length === 0 &&
      SHAPE_CHECKS.element(eb).length === 0;
    check(
      "elementAtPoint(10,10) outcome",
      sameOutcome,
      sameOutcome ? undefined : issuesDetail(ea, eb, SHAPE_CHECKS.element),
    );
    fixtureChecks(
      elementOutcomeKind(ea) === "element" ? ea : null,
      elementOutcomeKind(eb) === "element" ? eb : null,
      {
        "elementAtPoint(10,10)": (a, b) =>
          sameReturn(a, b) &&
          SHAPE_CHECKS.element(a).length === 0 &&
          SHAPE_CHECKS.element(b).length === 0,
      },
      (a, b) => issuesDetail(a, b, SHAPE_CHECKS.element),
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
        // 写结果与读结果既两侧整体比较，又各自满足源码里的剪贴板封套形态（2026-12-12，台账 114 第四轮返修，
        // 施工方集成时补：此前只看 ok === true——两侧都返回 {ok:true, error:…} 这种多一个键的封套也能过；
        // 封套形态见 win-parity-expectations.mjs 的 clipboardReadIssues／clipboardWriteIssues）。
        // 每一行报自己这一次写、这一次读的形态与自己这一侧的两侧比较：第一行是我方写、官方读（比两侧的写返回值），
        // 第二行是官方写、我方读（比两侧的读封套）。
        const cross = [
          sameReturn(origWrite, restWrite)
            ? ""
            : `两侧写返回值不等：${describeDiff(origWrite, restWrite)}`,
          sameReturn(envelope(readFromOrig), envelope(readFromRest))
            ? ""
            : `两侧读封套不等：${describeDiff(envelope(readFromOrig), envelope(readFromRest))}`,
        ];
        for (const [side, name, written, read, expectedText, crossDetail] of [
          ["我方", names[0], restWrite, readFromOrig, mark, cross[0]],
          ["官方", names[1], origWrite, readFromRest, mark + "-2", cross[1]],
        ]) {
          const problems = [
            ...clipboardWriteIssues(written).map((problem) => `写返回值${problem}`),
            ...clipboardReadIssues(read).map((problem) => `读封套${problem}`),
          ];
          const detail = [
            crossDetail,
            ...(written?.ok === true && read?.ok === true ? [] : ["这次写入或读回没有成功"]),
            ...(problems.length ? [`${side}形态不满足：${problems.join("；")}`] : []),
            ...(read?.text === expectedText ? [] : ["写后读回的文本与写入的不一致"]),
          ].join("；");
          check(name, !detail, detail || undefined);
        }
      } finally {
        restored = (await orig.writeClipboardTextAsync(backup.text))?.ok === true;
      }
      if (!restored) throw suiteError("剪贴板文本恢复失败");
    }
  }

  {
    // captureApp(invalid) → null：期望值 null，两侧各自检查。
    const [a, b] = await Promise.all([orig.captureApp(999999999), rest.captureApp(999999999)]);
    const ok = a === null && b === null;
    check(
      "captureApp(invalid)→null",
      ok,
      ok ? undefined : `官方 ${describeShape(a)}／我方 ${describeShape(b)}，期望 null`,
    );
  }

  {
    // preventActivation 状态机 round-trip（2026-12-12，台账 114 第四轮返修，第四次独立复核第 5 条）：
    // 此前丢弃 preventActivation()／reenableActivation() 的返回值，只比两次状态查询的相等，明细把布尔直接插值。
    // 官方语义（src/win/input_hook_win.cc）：preventActivation 返回 false、reenableActivation 返回 true、
    // isFocusStealPrevented 读 g_prevent_activation 后丢弃、恒返回 false（三次查询——初始一行与本行两次——都是 false）。
    // 现在两个调用的返回值与两次状态查询既两侧整体比较，又各自满足期望值。
    const runToggle = async (m) => {
      const prevented = await m.preventActivation();
      const afterPrevent = await m.isFocusStealPrevented();
      const reenabled = await m.reenableActivation();
      const afterReenable = await m.isFocusStealPrevented();
      return { prevented, afterPrevent, reenabled, afterReenable };
    };
    const toggleIssues = (t) => [
      ...(t.prevented === false
        ? []
        : [`preventActivation() 应返回 false，实际 ${describeShape(t.prevented)}`]),
      ...(t.afterPrevent === false
        ? []
        : [
            `preventActivation 后 isFocusStealPrevented() 应是 false，实际 ${describeShape(t.afterPrevent)}`,
          ]),
      ...(t.reenabled === true
        ? []
        : [`reenableActivation() 应返回 true，实际 ${describeShape(t.reenabled)}`]),
      ...(t.afterReenable === false
        ? []
        : [
            `reenableActivation 后 isFocusStealPrevented() 应是 false，实际 ${describeShape(t.afterReenable)}`,
          ]),
    ];
    const [o, r] = await Promise.all([runToggle(orig), runToggle(rest)]);
    const ok = sameReturn(o, r) && toggleIssues(o).length === 0 && toggleIssues(r).length === 0;
    check(
      "preventActivation toggle",
      ok,
      ok ? undefined : issuesDetail(o, r, toggleIssues, "期望"),
    );
  }

  // —— 6. AX round-trip:elementAtPoint 的 ref 必须能被自家 readElement 解析 ——
  {
    // 修复原因（2026-12-12，台账 114 第四轮返修，第四次独立复核第 5 条）：这两行原先只看真值（Boolean(rt)）——
    // 我方对有效引用回读返回 {ok:false, axError:...} 时两行仍是 MATCH。现在每行同时要求三件事：
    // ① 回读是与原元素同一形态的元素（elementOutcomeKind 为 element 且满足 SHAPE_CHECKS.element，不是错误封套）；
    // ② 回读的 role 与 bounds 与原元素相同；
    // ③ 两侧回读结果整体比较（sameReturn）——跨行条件，两行都含：一侧回读有差异时两行都判 DIFF。
    const [ea, eb] = await Promise.all([
      orig.elementAtPoint(1280, 700),
      rest.elementAtPoint(1280, 700),
    ]);
    const [ra, rb] = await Promise.all([
      ea !== null && typeof ea === "object" && ea.ref ? orig.readElement(ea.ref) : null,
      eb !== null && typeof eb === "object" && eb.ref ? rest.readElement(eb.ref) : null,
    ]);
    const loopIssues = (original, readback) => {
      const kind = elementOutcomeKind(readback);
      if (kind !== "element") return [`回读不是元素（${kind}）`];
      const issues = SHAPE_CHECKS.element(readback);
      if (issues.length) return issues;
      return [
        ...(sameReturn(original?.role, readback.role) ? [] : ["回读的 role 与原元素不同"]),
        ...(sameReturn(original?.bounds, readback.bounds) ? [] : ["回读的 bounds 与原元素不同"]),
      ];
    };
    const crossEqual = sameReturn(ra, rb);
    const origIssues = loopIssues(ea, ra);
    const restIssues = loopIssues(eb, rb);
    const rowDetail = (label, issues) => {
      const parts = [];
      if (!crossEqual) parts.push(`两侧回读不等：${describeDiff(ra, rb)}`);
      if (issues.length) parts.push(`${label}形态不满足：${issues.join("；")}`);
      return parts.join("；");
    };
    check(
      "readElement round-trip (orig)",
      crossEqual && origIssues.length === 0,
      crossEqual && origIssues.length === 0 ? undefined : rowDetail("官方", origIssues),
    );
    check(
      "readElement round-trip (rest)",
      crossEqual && restIssues.length === 0,
      crossEqual && restIssues.length === 0 ? undefined : rowDetail("我方", restIssues),
    );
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
