// oxlint-disable-file
// 发行 bundle 还原稿（结构级）：结构忠实于原编译产物，待语义化拆分。
// oxlint-disable-file -- 还原草稿：仅供继续手工重建参考，不参与编译
import { z } from "zod";
import { CUA_PIP_NO_ACTIVE_SESSION_V2 } from "./region-constants.js";
import { appendFileSync as Qoe, mkdirSync as eie, readdirSync as tie, realpathSync as Qz, unlinkSync as nie } from "node:fs";
import { dirname as sW, join as Foe, join as Lh, join as rie } from "node:path";
import { execFileSync as Boe } from "node:child_process";
import { recognizedCuaHelperInstallRoots } from "./helper-launcher.js";
import { brokerRuntimeDir } from "../socket-path.js";
import { HELPER_LOG_RETENTION_DAYS } from "./helper-installer.js";
import { DEV_HELPER_APP_NAME, HELPER_APP_NAME } from "../helperConstants.js";
import { standaloneHelperCandidatePaths } from "./helperLauncher.js";
import { MACOS_SYSTEM_COMMANDS } from "./macosSystemCommands.js";
// 还原草稿（块级切分，待手工修正导入与类型）
export var Jz = 64, vGe = Jz * Jz;
export var JGe = 16 * 1024 * 1024;
export var DVe = 128 * 1024 * 1024;
export var ROLE_TO_NAME = Object.freeze({
    Button: "button",
    SplitButton: "button",
    MenuItem: "menuitem",
    Menu: "menuitem",
    MenuBar: "menuitem",
    Edit: "textfield",
    Document: "textarea",
    Password: "securefield",
    ComboBox: "combobox",
    CheckBox: "checkbox",
    RadioButton: "radio",
    Hyperlink: "link",
    Slider: "slider",
    ProgressBar: "slider",
    Text: "text",
    StatusBar: "text",
    Image: "image",
    ListItem: "row",
    DataItem: "row",
    TreeItem: "row",
    TabItem: "tab",
    Custom: "",
    Pane: "",
    Window: "",
    Group: "",
});
export var Yz = new Set(["textfield", "textarea", "securefield", "combobox"]), Doe = new Set([...Yz, "slider", "stepper"]);
// 修复原因（2026-11-09，embedded-build-id 链路）：2026-09-28 Helper 身份 Drora 化裁定
// （specs/drora-rename.md 豁免区2修订"191 处散落字面量随常量走"）漏掉了本函数——随包
// 分发的 Helper 是 Drora 身份（dev.drora.cua-helper，单一出处 broker-helper-constants.js），
// 而期望 id 仍取还原区官方值 Ss，生产形态（bn=false）下 env 覆盖通道也不可用，导致
// 安装校验恒 mismatch。期望 id 改随 Drora 常量树（与 drora-helper-locations 的
// resolveHelperAppName 同边界语义；rootDir 折叠使 src 无法 import 包根常量文件，故内联
// 并由 test/restored-smoke.mjs 断言与单一出处一致）；launcher 门锚（dev.zcode.app/TeamID）
// 不受影响，签名信任门仍在（id 仅一致性检查）。
export var Z2e = Foe("build", "Release", "ax_native.node");
export var MAX_ORPHAN_REAP_CONCURRENCY = 32, PS_LIST_ARGS = ["-awwxo", "pid=,ppid=,uid=,command="];
export function standaloneHelperExecutablePaths(e = process.env) {
    let t = HELPER_APP_NAME.replace(/\.app$/u, ""), n = standaloneHelperCandidatePaths(e), r = recognizedCuaHelperInstallRoots(e).flatMap((o) => [Lh(o, HELPER_APP_NAME), Lh(o, DEV_HELPER_APP_NAME)]);
    return [...new Set([...n, ...r])].map((o) => Lh(o, "Contents", "MacOS", t));
}
export function helperExecutablePathForApp(e) {
    return Lh(e, "Contents", "MacOS", HELPER_APP_NAME.replace(/\.app$/u, ""));
}
export function extractFlagValue(e, t) {
    let n = e.split(/\s+/u), r = n.indexOf(t);
    return r < 0 || r + 1 >= n.length ? null : (n[r + 1] ?? null);
}
export function isPathWithinDir(e, t) {
    if (e === t)
        return !0;
    let n = t.endsWith("/") ? t : `${t}/`;
    return e.startsWith(n);
}
export function defaultIsProcessAlive(e) {
    try {
        return (process.kill(e, 0), !0);
    }
    catch (t) {
        return t.code === "EPERM";
    }
}
export function extractHelperOwnerPid(e) {
    let t = extractFlagValue(e, "--launcher-pid");
    if (t !== null) {
        let n = Number(t);
        if (Number.isInteger(n) && n > 0)
            return n;
    }
    return null;
}
extractHelperOwnerPid;
export function commandStartsWithExactExecutable(e, t) {
    return e === t || e.startsWith(`${t} `);
}
export function commandMayStartWithHelperBundleExecutable(e) {
    if (!e.startsWith("/"))
        return !1;
    let n = `/Contents/MacOS/${HELPER_APP_NAME.replace(/\.app$/u, "")}`, r = e.indexOf(n);
    for (; r > 0;) {
        let o = r + n.length;
        if (o === e.length || /\s/u.test(e[o]))
            return !0;
        r = e.indexOf(n, r + 1);
    }
    return !1;
}
export function commandHasExactFlagValue(e, t, n) {
    let r = ` ${t} ${n}`, o = e.indexOf(r);
    for (; o >= 0;) {
        let s = o + r.length;
        if (s === e.length || /\s/u.test(e[s]))
            return !0;
        o = e.indexOf(r, o + 1);
    }
    return !1;
}
export function rowLooksLikeHelperProcess(e, t, n, r) {
    return e.uid !== t || !n.some((o) => commandStartsWithExactExecutable(e.command, o))
        ? !1
        : r
            ? commandHasExactFlagValue(e.command, "--socket", r)
            : !0;
}
export function isReapableOrphanHelper(e, t) {
    if (e.ppid !== 1 || e.pid === t.selfPid || !rowLooksLikeHelperProcess(e, t.currentUid, t.executablePaths))
        return !1;
    let n = extractFlagValue(e.command, "--socket");
    if (!n || !isPathWithinDir(n, t.runtimeDir))
        return !1;
    let r = extractHelperOwnerPid(e.command);
    if (r === null)
        return !1;
    let o = t.ownerEvidenceProvider(r);
    return o.state === "dead" || o.identity === "unrelated";
}
export function parsePsProcessRows(e) {
    let t = [];
    for (let n of e.split("\n")) {
        let r = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.+)$/u.exec(n);
        if (!r)
            continue;
        let [, o, s, a, c] = r;
        o === void 0 ||
            s === void 0 ||
            a === void 0 ||
            c === void 0 ||
            t.push({
                pid: Number(o),
                ppid: Number(s),
                uid: Number(a),
                command: c,
            });
    }
    return t;
}
export function defaultListProcesses() {
    let e = Boe(MACOS_SYSTEM_COMMANDS.ps, [...PS_LIST_ARGS], {
        encoding: "utf8",
    });
    return parsePsProcessRows(e);
}
export function addCanonicalPathAliases(e, t) {
    let n = new Set(e);
    for (let r of e)
        try {
            n.add(t(r));
        }
        catch { }
    return [...n];
}
export function createDefaultHelperPidEvidenceProvider(e = {}) {
    let t = e.platform ?? process.platform, n = e.currentUid ?? (typeof process.getuid == "function" ? process.getuid() : null), r = e.listProcesses ?? defaultListProcesses, o = e.isProcessAlive ?? defaultIsProcessAlive, s = e.canonicalizePath ?? Qz.native, a = addCanonicalPathAliases(standaloneHelperExecutablePaths(e.env ?? process.env), s), c = e.logger;
    return (d, l) => {
        if (t !== "darwin" || n === null)
            return {
                state: "helper",
                reason: "non-darwin / no uid; identity recheck unavailable",
            };
        let p;
        try {
            p = r();
        }
        catch (S) {
            return (c?.warn(void 0, `cua helper kill-path: process listing failed for pid ${d} (${messageOf(S)}); skipping SIGTERM as a pid-reuse precaution`),
                {
                    state: "unknown",
                    reason: "process listing failed",
                });
        }
        let u = p.find((S) => S.pid === d);
        if (!u)
            return o(d)
                ? {
                    state: "unknown",
                    reason: "pid alive but absent from ps snapshot",
                }
                : {
                    state: "dead",
                    reason: "pid not alive",
                };
        let f = l?.helperAppPath ? addCanonicalPathAliases([helperExecutablePathForApp(l.helperAppPath), ...a], s) : a, g = f.find((S) => commandStartsWithExactExecutable(u.command, S));
        if (g && (!l?.socketPath || commandHasExactFlagValue(u.command, "--socket", l.socketPath)))
            return {
                state: "helper",
                reason: "ps command matches Helper executable path",
            };
        if (g && l?.socketPath) {
            let S = extractFlagValue(u.command, "--socket");
            return S === null || (l.socketPath.startsWith(S) && u.command.trimEnd().endsWith(S))
                ? {
                    state: "unknown",
                    reason: "Helper argv is incomplete; exact random socket cannot be verified",
                    command: u.command,
                }
                : {
                    state: "unrelated",
                    reason: "pid now belongs to a Helper launched for a different random socket",
                    command: u.command,
                };
        }
        if (l?.socketPath && commandHasExactFlagValue(u.command, "--socket", l.socketPath) && commandMayStartWithHelperBundleExecutable(u.command))
            return {
                state: "unknown",
                reason: "Helper-shaped argv and exact random socket match, but canonical executable identity cannot be proven",
                command: u.command,
            };
        let v = u.command.trimEnd();
        return v.length > 0 && f.some((S) => S.startsWith(v))
            ? {
                state: "unknown",
                reason: "ps command may be a truncated Helper executable path",
                command: u.command,
            }
            : {
                state: "unrelated",
                reason: l?.socketPath
                    ? "pid no longer matches the Helper executable and random socket"
                    : "pid reused by non-Helper process",
                command: u.command,
            };
    };
}
export function createDefaultOwnerEvidenceProvider({ getRows: e, currentUid: t, selfPid: n, isProcessAlive: r, deadPids: o }) {
    return (s) => {
        if (s === n)
            return {
                state: "alive",
                identity: "zcode-owner",
                reason: "self",
            };
        if (!r(s))
            return (o.add(s),
                {
                    state: "dead",
                    reason: "pid not alive",
                });
        if (!o.has(s))
            return {
                state: "alive",
                identity: "zcode-owner",
                reason: "live owner; spared by default",
            };
        let a = e().find((c) => c.pid === s && c.uid === t);
        return a && !isLikelyZCodeOwnerCommand(a.command)
            ? {
                state: "alive",
                identity: "unrelated",
                command: a.command,
                reason: "pid observed dead earlier is alive again with a non-ZCode command line",
            }
            : {
                state: "alive",
                identity: "zcode-owner",
                command: a?.command,
                reason: "pid reused after death; command still matches ZCode",
            };
    };
}
export function isLikelyZCodeOwnerCommand(e) {
    let t = e.replaceAll("\\", "/").toLowerCase();
    return t.includes("zcode cua helper") || t.includes("zcode-cua")
        ? !1
        : /\bzcode-host(?:-|$)/u.test(t) ||
            /\bzcode-main(?:\s|$|-)/u.test(t) ||
            t.includes("/zcode.app/contents/macos/") ||
            t.includes("zcode.app/contents/macos/") ||
            /\bzcode(?:\s|$)/u.test(t)
            ? !0
            : isLikelyZCodeDevOwnerCommand(t);
}
export function isLikelyZCodeDevOwnerCommand(e) {
    return /(?:^|\s|\/)(?:node|electron)(?:\s|$)/u.test(e)
        ? e.includes("/z-code/") ||
            e.includes("/zcode/") ||
            e.includes("packages/services") ||
            e.includes("apps/zcode") ||
            e.includes("dev.zcode")
        : !1;
}
export function reapOrphanedHelpers(e = {}) {
    let t = e.env ?? process.env, n = e.platform ?? process.platform, r = e.logger, o = {
        scanned: 0,
        reaped: [],
    };
    if (n !== "darwin")
        return o;
    let s = e.currentUid ?? (typeof process.getuid == "function" ? process.getuid() : null);
    if (s == null)
        return o;
    let a = e.selfPid ?? process.pid, c = e.maxReap ?? MAX_ORPHAN_REAP_CONCURRENCY, d = e.listProcesses ?? defaultListProcesses, l = e.killProcess ??
        ((C) => {
            process.kill(C, "SIGTERM");
        }), p = e.isProcessAlive ?? defaultIsProcessAlive, u = e.canonicalizePath ?? Qz.native, f;
    try {
        f = d();
    }
    catch (C) {
        return (r?.warn(void 0, `cua helper reaper: process listing failed: ${messageOf(C)}`), o);
    }
    o.scanned = f.length;
    let g = new Set(), v = f, S = e.ownerEvidenceProvider ??
        createDefaultOwnerEvidenceProvider({
            getRows: () => v,
            currentUid: s,
            selfPid: a,
            isProcessAlive: p,
            deadPids: g,
        }), k = {
        currentUid: s,
        selfPid: a,
        executablePaths: addCanonicalPathAliases(standaloneHelperExecutablePaths(t), u),
        runtimeDir: brokerRuntimeDir(t),
        ownerEvidenceProvider: S,
    };
    for (let C of f) {
        if (o.reaped.length >= c) {
            r?.warn(void 0, `cua helper reaper: hit per-run cap (${c}); stopping`);
            break;
        }
        if (((v = f), !isReapableOrphanHelper(C, k)))
            continue;
        let A;
        try {
            A = d();
        }
        catch (U) {
            r?.warn(void 0, `cua helper reaper: pre-SIGTERM recheck failed for pid ${C.pid}: ${messageOf(U)}`);
            continue;
        }
        let D = A.find((U) => U.pid === C.pid) ?? null;
        if (D && ((v = A), !!isReapableOrphanHelper(D, k)))
            try {
                (l(D.pid), o.reaped.push(D.pid));
            }
            catch (U) {
                r?.warn(void 0, `cua helper reaper: SIGTERM of orphaned Helper pid ${D.pid} failed: ${messageOf(U)}`);
            }
    }
    return (o.reaped.length > 0 &&
        r?.info(void 0, `cua helper reaper: SIGTERM'd ${o.reaped.length} orphaned Helper(s): ${o.reaped.join(", ")}`),
        o);
}
export function messageOf(e) {
    return e instanceof Error ? e.message : String(e);
}
export var PIP_SESSION_PROTOCOL_VERSION = 2;
export var ni = z
    .string()
    .trim()
    .min(1)
    .max(255)
    .refine((e) => !e.includes("\0"), "identifier cannot contain NUL")
    .refine((e) => e !== CUA_PIP_NO_ACTIVE_SESSION_V2, "identifier is reserved by the PiP session runtime"), Bh = z.number().int().nonnegative().safe(), Wh = z.discriminatedUnion("kind", [
    z
        .object({
        kind: z.literal("focus-changed"),
        revision: Bh,
        sourceWindowId: ni,
        sessionId: ni.nullable(),
    })
        .strict(),
    z
        .object({
        kind: z.literal("turn-started"),
        sessionId: ni,
        turnId: ni,
        sequenceNumber: Bh,
        eventId: ni,
    })
        .strict(),
    z
        .object({
        kind: z.literal("turn-ended"),
        sessionId: ni,
        turnId: ni,
        sequenceNumber: Bh,
        eventId: ni,
        outcome: z.enum(["completed", "failed"]),
    })
        .strict(),
    z
        .object({
        kind: z.literal("session-closed"),
        sessionId: ni,
        sequenceNumber: Bh,
        eventId: ni,
    })
        .strict(),
]), UJe = z
    .object({
    windowId: z.number().int().positive().safe(),
    presentationWindowId: z.number().int().positive().safe().optional(),
    pid: z.number().int().positive().safe(),
    bundleId: z.string().trim().min(1).max(255),
})
    .strict();
export var jJe = z
    .object({
    protocolVersion: z.number().int(),
    runtimeId: z.string(),
})
    .strict(), KJe = z
    .object({
    event: Wh,
})
    .strict();
(() => {
    let e = process.argv.indexOf("--exit-log"), t = e >= 0 && e + 1 < process.argv.length ? process.argv[e + 1] : null;
    if (!t)
        return;
    try {
        eie(sW(t), {
            recursive: !0,
        });
    }
    catch { }
    pruneHelperLogs(sW(t));
    let n = process.stderr.write.bind(process.stderr);
    process.stderr.write = (r, ...o) => {
        try {
            let s = typeof r == "string" ? r : String(r);
            Qoe(t, helperLogLines(s));
        }
        catch { }
        return n(r, ...o);
    };
})();
export function helperLogLines(e) {
    let t = new Date().toISOString(), n = "";
    // 修复还原错误：官方 helperLogLines 的 stderr 分隔与每条 JSONL 拼接尾换行均为单个换行
    // （官方 main bundle 偏移 318299933-318299936 字节为 60 0A 60 29，即 e.split(`\n`)）。
    // 原还原稿误写成两个换行，导致单换行分隔的 stderr 无法逐行解析、[scope] 正则只命中块首。
    for (let r of e.split(`
`)) {
        let o = r.trim();
        if (!o)
            continue;
        let s, a;
        try {
            a = JSON.parse(o);
        }
        catch {
            a = null;
        }
        if (a && typeof a == "object" && !Array.isArray(a)) {
            let c = a, { scope: d, level: l, event: p, evidence: u, ...f } = c;
            s = {
                timestamp: t,
                level: typeof l == "string" ? l : "info",
                event: typeof p == "string" ? p : "helper runtime event",
                module: typeof d == "string" ? d : "zcode-cua-helper",
                pid: process.pid,
                ...(u === void 0
                    ? {}
                    : {
                        context: u,
                    }),
                ...f,
            };
        }
        else {
            let c = /^\[([a-z0-9-]+)\]/iu.exec(o);
            s = {
                timestamp: t,
                level: "info",
                event: c ? c[1] : "helper stderr",
                module: "zcode-cua-helper",
                pid: process.pid,
                message: c ? o.slice(c[0].length).trim() : o,
            };
        }
        // 修复还原错误：官方每条 JSONL 记录后拼接单个换行（官方 bundle 偏移 318300485 起
        // 原文 `n+=`${JSON.stringify(s)}\n`，尾部 318300509-318300511 字节为 0A 60 7D）。
        n += `${JSON.stringify(s)}
`;
    }
    return n;
}
export function pruneHelperLogs(e) {
    try {
        let t = tie(e)
            .filter((n) => /^zcode-cua-helper-\d{4}-\d{2}-\d{2}\.jsonl$/u.test(n))
            .sort()
            .reverse()
            .slice(HELPER_LOG_RETENTION_DAYS);
        for (let n of t)
            try {
                nie(rie(e, n));
            }
            catch { }
    }
    catch { }
}
