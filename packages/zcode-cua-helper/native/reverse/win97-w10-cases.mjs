// W10 的成功路径由共享桌面快照选定靶窗。同侧预期检查可抓出两端同错。
const sync = (check) => ({ kind: "sync_return", check });
const positiveId = (v) => Number.isSafeInteger(v) && v > 0;
const nullableText = (v) => v === null || typeof v === "string";
const bounds = (v) =>
  Array.isArray(v) && v.length === 4 && v.every(Number.isFinite) && v[2] > 0 && v[3] > 0;
const windowBounds = (v) => Boolean(v) && bounds([v.x, v.y, v.width, v.height]);
const entries = (v, check) => Array.isArray(v) && v.length > 0 && v.every(check);
export const isRunningApp = (v) =>
  Boolean(v) &&
  positiveId(v.pid) &&
  positiveId(v.window_id) &&
  nullableText(v.name) &&
  nullableText(v.bundle_id) &&
  nullableText(v.aumid) &&
  typeof v.active === "boolean";

export const STRICT_READ_EXPECTS = {
  displays: sync(
    (v) =>
      entries(
        v,
        (d) =>
          d &&
          positiveId(d.id) &&
          bounds(d.bounds) &&
          Number.isFinite(d.scale_factor) &&
          d.scale_factor > 0 &&
          typeof d.main === "boolean",
      ) &&
      new Set(v.map((d) => d.id)).size === v.length &&
      v.filter((d) => d.main).length === 1,
  ),
  cursorPoint: sync((v) => v && Number.isFinite(v.x) && Number.isFinite(v.y)),
  listApplications: sync((v) => entries(v, isRunningApp)),
  listInstalledApplicationsAsync: {
    kind: "promise_resolved",
    check: (v) =>
      entries(
        v,
        (app) =>
          app &&
          typeof app.name === "string" &&
          app.name.length > 0 &&
          ["aumid", "target_path", "arguments", "description"].every((key) =>
            nullableText(app[key]),
          ),
      ),
  },
  getForegroundRootWindowId: sync(positiveId),
  screenCaptureProbeWindows: sync((v) =>
    entries(
      v,
      (w) =>
        w &&
        positiveId(w.windowId) &&
        positiveId(w.ownerPid) &&
        windowBounds(w.bounds) &&
        [0, 1].includes(w.layer) &&
        nullableText(w.title) &&
        nullableText(w.ownerName) &&
        nullableText(w.ownerBundleId) &&
        ["acceptsLeftMouseDown", "onScreen", "ownerActive"].every(
          (key) => typeof w[key] === "boolean",
        ),
    ),
  ),
};

export const NOTEPAD_AUMID = "Microsoft.WindowsNotepad_8wekyb3d8bbwe!App";
const live = ($live, $path) => ({ $live, $path });
const np = (field) => live("notepadWindow", field);
const explorer = (field) => live("explorerWindow", field);
const installedNotepad = live("packagedNotepad");
const trueResult = sync((v) => v === true);
const falseResult = sync((v) => v === false);
const hwndResult = sync(positiveId);
const activate = (pick) => ({
  method: "activateWindow",
  args: [pick("pid"), pick("exe"), pick("h")],
  expect: trueResult,
});
const foreground = { method: "getForegroundRootWindowId", expect: hwndResult };

function fixture(label, declaration) {
  return { label, group: "W10-fixture", ...declaration };
}

function windowsFor(picker) {
  return fixture(picker, {
    args: [live(picker, "pid")],
    singleExpect: sync((v) => entries(v, (w) => w && positiveId(w.window_id) && bounds(w.bounds))),
    invariants: [
      {
        label: "窗口列表含共享夹具 HWND",
        check: ([v], facts, pick) =>
          Array.isArray(v) && v.some((w) => w?.window_id === pick(facts, picker)?.h),
      },
    ],
  });
}

// 前台操作统一从资源管理器切回记事本；补读前台 HWND 可区分真实激活与仅返回 true。
function foregroundNotepad(label, method, args) {
  return fixture(label, {
    sideEffect: "foreground",
    steps: [activate(explorer), { method, args, expect: trueResult }, foreground],
    invariants: [
      {
        label: "前台根窗口为记事本",
        check: (v, facts, pick) => v[2] === pick(facts, "notepadWindow")?.h,
      },
    ],
  });
}

const focusTransition = fixture("prevent-query-reenable-query", {
  sideEffect: "process-state",
  fresh: true,
  steps: [
    { method: "preventActivation", expect: sync((v) => typeof v === "boolean") },
    { method: "isFocusStealPrevented", expect: trueResult },
    { method: "reenableActivation", expect: sync((v) => typeof v === "boolean") },
    { method: "isFocusStealPrevented", expect: falseResult },
  ],
});

function dispatchFixture(picker) {
  return fixture(`${picker}-element`, {
    steps: [
      {
        method: "elementAtPoint",
        args: [live(picker, "0"), live(picker, "1")],
        expect: sync((v) => v && typeof v.ref === "string"),
        compare: { normalizeDynamicStrings: true },
      },
      { method: "getDispatchWindowId", args: [{ $step: 0, $path: "ref" }], expect: hwndResult },
    ],
    invariants: [
      {
        label: "元素属主和调度 HWND 命中共享夹具",
        check: ([element, id], facts, pick) => {
          const target = pick(
            facts,
            {
              realWindowCenter: "notepadWindow",
              taskbarCenter: "taskbar",
              explorerCenter: "explorerWindow",
            }[picker],
          );
          return element?.ownerPid === target?.pid && id === target?.h;
        },
      },
    ],
  });
}

export const W10_FIXTURE_CASES = {
  listWindows: [windowsFor("notepadWindow"), windowsFor("explorerWindow")],
  activateApplication: [
    foregroundNotepad("notepad-pid-and-exe", "activateApplication", [np("pid"), np("exe")]),
    fixture("notepad-pid-mismatched-exe", {
      sideEffect: "foreground",
      args: [np("pid"), explorer("exe")],
      singleExpect: falseResult,
    }),
  ],
  activateWindow: [
    foregroundNotepad("notepad-pid-exe-hwnd", "activateWindow", [np("pid"), np("exe"), np("h")]),
  ],
  restoreForegroundWindow: [
    fixture("restore-explorer-from-notepad", {
      sideEffect: "foreground",
      steps: [
        activate(explorer),
        activate(np),
        { method: "restoreForegroundWindow", args: [explorer("h"), np("h")], expect: trueResult },
        foreground,
        activate(np),
      ],
      invariants: [
        {
          label: "恢复到切换前的资源管理器 HWND",
          check: (v, facts, pick) => v[3] === pick(facts, "explorerWindow")?.h,
        },
      ],
    }),
  ],
  getForegroundRootWindowId: [
    fixture("shared-foreground-hwnd", {
      // 用同一份实时桌面事实核验正整数是实测前台窗，避免两侧返回相同常量。
      args: [],
      singleExpect: hwndResult,
      needsLiveFacts: true,
      requiresFacts: ["foregroundHwnd"],
      invariants: [
        { label: "前台 HWND 命中共享桌面快照", check: ([id], facts) => id === facts.fg },
      ],
    }),
  ],
  applicationInfoByAumid: [
    fixture("packaged-notepad-aumid", {
      args: [installedNotepad],
      singleExpect: sync(isRunningApp),
      invariants: [
        {
          label: "AUMID / PID / HWND 都属于已就位的记事本",
          check: ([app], facts, pick) => {
            const target = pick(facts, "notepadWindow");
            return (
              app?.aumid === NOTEPAD_AUMID && app.pid === target?.pid && app.window_id === target?.h
            );
          },
        },
      ],
    }),
  ],
  // R5-3 的官方成功返回是 PID。使用已启动的打包记事本作为共同夹具，PID 仍逐值判定。
  activateApplicationByAumid: [
    fixture("activate-packaged-notepad", {
      sideEffect: "application-launch",
      args: [installedNotepad],
      singleExpect: sync(positiveId),
      invariants: [
        {
          label: "激活返回记事本夹具 PID",
          check: ([pid], facts, pick) => pid === pick(facts, "notepadWindow")?.pid,
        },
      ],
    }),
  ],
  launchApplicationAsync: [
    fixture("launch-packaged-notepad", {
      sideEffect: "application-launch",
      args: [installedNotepad, null, null],
      singleExpect: { kind: "promise_resolved", check: positiveId },
      invariants: [
        {
          label: "启动返回记事本夹具 PID",
          check: ([pid], facts, pick) => pid === pick(facts, "notepadWindow")?.pid,
        },
      ],
    }),
  ],
  getDispatchWindowId: ["realWindowCenter", "taskbarCenter", "explorerCenter"].map(dispatchFixture),
  preventActivation: [focusTransition],
  reenableActivation: [focusTransition],
  isFocusStealPrevented: [focusTransition],
};
