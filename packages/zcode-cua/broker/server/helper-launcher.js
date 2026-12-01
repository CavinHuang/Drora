// oxlint-disable-file
// 还原草稿：仅供继续手工重建参考，不参与编译
import { CUA_DEV_TIMEOUT_MS } from "./region-constants.js";
import { join as KC, join as ks } from "node:path";
import { chmod as yz, mkdir as wz, realpath as vz, rm as Fre } from "node:fs/promises";
import { execFile as Nz } from "node:child_process";
import { existsSync as Lz, existsSync as Nre, readFileSync as jre, rmSync as Kre, writeFileSync as Lre } from "node:fs";
import { randomUUID as Dre } from "node:crypto";
import { CuaHelperError } from "../client.js";
import { CUA_HELPER_INSTALL_VARIANTS } from "../helperConstants.js";
import { LAUNCH_CANCEL_DIR_NAME, canonicalGuardDirectoryForSocket, guardAnchorDirectory, hasAnchorableSocketPath, isSafeCuaHelperBrokerLaunchGuard } from "./helperLaunchGuard.js";
import { buildHelperOpenArgs, resolveLauncherPid, resolveZcodeHome, standaloneHelperCandidatePaths } from "./helperLauncher.js";
import { MACOS_SYSTEM_COMMANDS } from "./macosSystemCommands.js";
// 还原草稿（块级切分，待手工修正导入与类型）
export var SAFE_HELPER_LAUNCH_PATH = "/usr/bin:/bin:/usr/sbin:/sbin";
var LAUNCH_GUARD_DEFAULT_TTL_MS = 3e5, LAUNCH_GUARD_CLEANUP_GRACE_MS = 5e3;
canonicalGuardDirectoryForSocket;
export async function prepareCuaHelperBrokerLaunchGuard(e) {
    let t = e.now ?? Date.now();
    if (!hasAnchorableSocketPath(e.socketPath) ||
        !Number.isSafeInteger(e.deadlineEpochMs) ||
        e.deadlineEpochMs <= t ||
        e.deadlineEpochMs - t > LAUNCH_GUARD_DEFAULT_TTL_MS)
        throw new CuaHelperError("launch_failed", "Refusing to prepare an unsafe Computer Use Helper broker launch guard");
    let n;
    try {
        let s = guardAnchorDirectory(e.socketPath);
        (await wz(s, {
            recursive: !0,
            mode: 448,
        }),
            await yz(s, 448),
            (n = await vz(s)));
    }
    catch (s) {
        throw new CuaHelperError("launch_failed", `Failed to resolve the Computer Use Helper broker runtime directory: ${s instanceof Error ? s.message : String(s)}`, {
            cause: s,
        });
    }
    let r = KC(n, LAUNCH_CANCEL_DIR_NAME);
    if ((await wz(r, {
        recursive: !0,
        mode: 448,
    }),
        await yz(r, 448),
        (await vz(r)) !== r))
        throw new CuaHelperError("launch_failed", "Refusing to use a redirected Computer Use Helper launch-cancel directory");
    let o = e.mintId ?? Dre;
    for (let s = 0; s < 5; s += 1) {
        let a = o().trim().toLowerCase(), c = {
            cancelFilePath: KC(r, `.broker-launch-cancel-${a}.sentinel`),
            deadlineEpochMs: e.deadlineEpochMs,
        };
        if (isSafeCuaHelperBrokerLaunchGuard(e.socketPath, c) && !Nre(c.cancelFilePath))
            return c;
    }
    throw new CuaHelperError("launch_failed", "Failed to allocate a unique Computer Use Helper broker launch guard");
}
export function publishCuaHelperBrokerLaunchCancellation(e, t) {
    if (!isSafeCuaHelperBrokerLaunchGuard(e, t))
        throw new CuaHelperError("termination_failed", "Refusing to publish an unsafe Computer Use Helper broker launch cancellation sentinel");
    try {
        // 还原修复：哨兵落盘内容官方为单换行 `canceled\n`，还原稿误写成 `canceled\n\n`，
        // 落盘字节与官方不一致。官方证据：官方 app.asar @318275029
        // kMe(t.cancelFilePath,`canceled\n`,{encoding:"utf8",mode:384,flag:"wx"})（\n 为单个换行字节）。
        Lre(t.cancelFilePath, `canceled
`, {
            encoding: "utf8",
            mode: 384,
            flag: "wx",
        });
    }
    catch (n) {
        if (n.code === "EEXIST")
            return;
        throw n;
    }
}
export async function cleanupCuaHelperBrokerLaunchGuard(e) {
    await Fre(e.cancelFilePath, {
        force: !0,
    });
}
export function scheduleCuaHelperBrokerLaunchGuardCleanup(e, t = {}) {
    let n = t.now ?? Date.now, r = t.setTimer ?? setTimeout, o = Math.max(1e3, e.deadlineEpochMs - n() + LAUNCH_GUARD_CLEANUP_GRACE_MS);
    r(() => {
        cleanupCuaHelperBrokerLaunchGuard(e).catch(() => { });
    }, o).unref?.();
}
// 修复原因（2026-11-10 第二轮 R7.3）：2026-09-28 Helper 身份 Drora 化裁定
// （specs/drora-rename.md"散落字面量随常量走"）漏掉本常量族——安装链落盘名仍是官方名，
// 新装 Helper 落 "ZCode Computer Use.app"（TCC 显示 ZCode），而发现侧（cuaStandaloneStatusLaunch/
// drora-helper-locations）只找 Drora 名，bundled 缺席场景自相矛盾。随 Drora 常量树走
// （本机现存 ~/.drora/computer-use/Drora Computer Use.app 同名）。
// 第二轮 R7.4：官方 out/host zx @~743300 有 e.disableMultiCursorOverlay && n.push(Hg,"1")
// （Hg="--disable-multi-cursor-overlay"，0.6.5 切段 :7176-7177/:45046 同款；env
// ZCODE_CUA_DISABLE_MULTI_CURSOR_OVERLAY）。此前 JC 缺该参，Helper 端消费（R3.2）接不上。
export function multiCursorOverlayDisableRequested(e = process.env) {
    let t = e.ZCODE_CUA_DISABLE_MULTI_CURSOR_OVERLAY?.trim().toLowerCase();
    return t === "1" || t === "true" || t === "on" || t === "yes";
}
export var HELPER_PERMISSION_PREFLIGHT_ARG = "--permission-preflight", HELPER_PERMISSION_PREFLIGHT_RESULT_FILE_ARG = "--permission-preflight-result-file";
export var CuaHelperLaunchAttemptError = class extends CuaHelperError {
    static { }
    constructor(t) {
        let n = t instanceof CuaHelperError
            ? t
            : new CuaHelperError("launch_failed", t instanceof Error ? t.message : String(t), {
                cause: t,
            });
        (super(n.code, n.message, {
            cause: t,
        }),
            (this.name = "CuaHelperLaunchAttemptError"));
    }
};
export function buildHelperScreenRecordingPreflightOpenArgs(e, t) {
    return ["-W", "-n", "-g", e, "--args", HELPER_PERMISSION_PREFLIGHT_ARG, "screen_recording", HELPER_PERMISSION_PREFLIGHT_RESULT_FILE_ARG, t];
}
export var DEFAULT_PREFLIGHT_TIMEOUT_MS = 8e3, VALID_PREFLIGHT_STATUSES = new Set(["granted", "denied", "unknown"]);
export function parseHelperScreenRecordingPreflightResult(e) {
    if (!e)
        return null;
    let t;
    try {
        t = JSON.parse(e);
    }
    catch {
        return null;
    }
    if (!t || typeof t != "object" || Array.isArray(t))
        return null;
    let n = t;
    if (n.permission !== "screen_recording")
        return null;
    let r = n.state;
    return typeof r == "string" && VALID_PREFLIGHT_STATUSES.has(r) ? r : null;
}
export var DEFAULT_PREFLIGHT_DEPENDENCIES = {
    launchOpen: (e, t, n, r) => Nz(MACOS_SYSTEM_COMMANDS.open, e, {
        env: t,
        timeout: n,
    }, (o) => r(o)),
};
export function readHelperPreflightResultFile(e) {
    try {
        return Lz(e) ? jre(e, "utf8") : null;
    }
    catch {
        return null;
    }
}
export function removeHelperPreflightResultFile(e) {
    try {
        Kre(e, {
            force: !0,
        });
    }
    catch { }
}
export async function readHelperScreenRecordingPreflightViaLaunchServices(e) {
    let t = e.dependencies ?? DEFAULT_PREFLIGHT_DEPENDENCIES, n = t.readResult ?? readHelperPreflightResultFile, r = t.removeResult ?? removeHelperPreflightResultFile, o = e.timeoutMs ?? DEFAULT_PREFLIGHT_TIMEOUT_MS;
    try {
        return (await new Promise((a) => {
            t.launchOpen(buildHelperScreenRecordingPreflightOpenArgs(e.appPath, e.resultFilePath), sanitizeHelperLaunchEnv(void 0), o, a);
        }))
            ? null
            : parseHelperScreenRecordingPreflightResult(n(e.resultFilePath));
    }
    finally {
        r(e.resultFilePath);
    }
}
// R10：一次性 token 文件链（writeOneShotHelperTokenFile/receipt/cleanup，
// 3.11.2 发射器 F9/Xxe/Yxe 还原）随 token 模型退役整体移除——官方 0.6.5 无此链。
export function createLaunchServicesLauncher() {
    return {
        launch: async (e) => {
            try {
                await openHelperApp(e);
            }
            catch (r) {
                throw new CuaHelperLaunchAttemptError(r);
            }
        },
    };
}
export var ALLOWED_HELPER_LAUNCH_ENV_KEYS = new Set([
    "HOME",
    "TMPDIR",
    "TMP",
    "TEMP",
    "USER",
    "LOGNAME",
    "SHELL",
    "TERM",
    "LANG",
    "LC_ALL",
    "LC_CTYPE",
    "__CF_USER_TEXT_ENCODING",
    "ZCODE_CUA_PIP_DEBUG",
]);
export function isAllowedHelperLaunchEnvKey(e) {
    let t = e.toUpperCase();
    return ALLOWED_HELPER_LAUNCH_ENV_KEYS.has(t) || t.startsWith("LC_");
}
export function sanitizeHelperLaunchEnv(e) {
    let t = e ?? process.env, n = {};
    for (let [r, o] of Object.entries(t))
        o !== void 0 && isAllowedHelperLaunchEnvKey(r) && (n[r] = o);
    return ((n.PATH = SAFE_HELPER_LAUNCH_PATH), n);
}
export async function openHelperApp(e) {
    return new Promise((t, n) => {
        try {
            (e.assertHelperUnchangedBeforeLaunch?.(),
                Nz(MACOS_SYSTEM_COMMANDS.open, buildHelperOpenArgs(e, resolveLauncherPid()), {
                    env: sanitizeHelperLaunchEnv(e.env),
                    timeout: CUA_DEV_TIMEOUT_MS,
                    killSignal: "SIGKILL",
                }, (r) => {
                    if (r) {
                        n(new CuaHelperError("launch_failed", formatLaunchServicesErrorMessage(e.appPath, r), {
                            cause: r,
                        }));
                        return;
                    }
                    t();
                }));
        }
        catch (r) {
            n(new CuaHelperError("launch_failed", `Refusing to launch a changed ZCode Computer Use: ${r instanceof Error ? r.message : String(r)}`, {
                cause: r,
            }));
        }
    });
}
export function formatLaunchServicesErrorMessage(e, t) {
    let n = t instanceof Error ? t.message : String(t), r = `Failed to launch ${e} via LaunchServices (open): ${n}`;
    // 还原修复：LaunchServices 超时文案中 `${r}` 与后句之间官方为单换行，还原稿误写成两个换行，
    // 用户可见错误文案与官方不一致。官方证据：官方 app.asar @318280435 ZMe（formatLaunchServicesErrorMessage）
    // 原文 `return HMe(t,n)?`${r}\nLaunchServices timed out after ${tb}ms while dispa…`（\n 为单个换行字节）。
    return isLaunchServicesTimeout(t, n)
        ? `${r}
LaunchServices timed out after ${CUA_DEV_TIMEOUT_MS}ms while dispatching ZCode Computer Use. This usually means macOS is still verifying the helper, Gatekeeper blocked first launch, the installed bundle still carries a quarantine attribute, or a stale running Helper instance prevented fresh broker arguments from being delivered. Ask the user to open ZCode's CUA readiness panel, reveal the helper, repair the helper install, or fully quit ZCode and retry; diagnostic command: xattr -dr com.apple.quarantine ${JSON.stringify(e)}`
        : r;
}
export function isLaunchServicesTimeout(e, t) {
    if (/(?:_LSOpenURLsWithCompletionHandler|LaunchServices|AppleEvent).*(?:-1712|timed out)/iu.test(t))
        return !0;
    if (typeof e != "object" || e === null)
        return !1;
    let n = e;
    return n.code === "ETIMEDOUT" || (n.killed === !0 && n.signal === "SIGKILL");
}
export function recognizedCuaHelperInstallRoots(e = process.env) {
    let t = resolveZcodeHome(e);
    if (!t)
        return [];
    let n = ks(t, "computer-use");
    return [n, ks(n, "dev"), ...CUA_HELPER_INSTALL_VARIANTS.map((r) => ks(n, r))];
}
export function productHelperCandidatePaths(e = process.env) {
    return standaloneHelperCandidatePaths(e);
}
