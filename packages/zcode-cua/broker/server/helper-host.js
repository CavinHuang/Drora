// oxlint-disable-file
// 还原草稿：仅供继续手工重建参考，不参与编译
import { CUA_DEV_TIMEOUT_MS, CUA_HEALTH_POLL_MS, CUA_PIP_NO_ACTIVE_SESSION_PENDING } from "./region-constants.js";
import { chmod as HW, chmod as UW, lstat, mkdir as Ese, mkdir as kse, mkdir as zse, rename as Pse, rename as WW, stat as Tse, unlink as Mse, writeFile as Cse } from "node:fs/promises";
import { createServer } from "node:net";
import { dirname as Ose, dirname as qW, isAbsolute as OW, join as Ib, join as Wse, relative as mse, resolve as gse, } from "node:path";
import { execFile as pse } from "node:child_process";
import { existsSync as fse, realpathSync as xW } from "node:fs";
import { randomBytes as Sse, randomUUID } from "node:crypto";
import { captureCuaHelperBundleAttestation, HOST_RESERVATION_FILENAME, assertCuaHelperBundleAttestationUnchanged, HELPER_RUNTIME_VERSION } from "./helper-installer.js";
import { CuaHelperError, callBrokerMethod, probeHelperHealth } from "../index.js";
import { resolveHelperAppPath } from "./helper-verifier.js";
import { prepareCuaHelperBrokerLaunchGuard, readHelperScreenRecordingPreflightViaLaunchServices, scheduleCuaHelperBrokerLaunchGuardCleanup, publishCuaHelperBrokerLaunchCancellation, cleanupCuaHelperBrokerLaunchGuard, multiCursorOverlayDisableRequested } from "./helper-launcher.js";
import { NOOP_LOGGER, BROKER_CONNECT_TIMEOUT_MS } from "./cua-spec.js";
import { rowLooksLikeHelperProcess, parsePsProcessRows, createDefaultHelperPidEvidenceProvider, helperExecutablePathForApp } from "./orphan-reaper.js";
import { mintBrokerSocketPath, isWindowsNamedPipePath } from "../socket-path.js";
import { isForeignWindowScreenCaptureProbeSuccess } from "./helper-verifier.js";
import { publishCuaBrokerRefreshMarker } from "./refresh-marker.js";
import { injectPermissionBrokerConfig } from "./permission-broker-config.js";
import { HELPER_TEAM_ID, cpsActivationDisableRequested } from "../helperConstants.js";
import { execFileText } from "./execFileHelpers.js";
import { currentUid } from "./helperInstaller.js";
import { resolveCuaHelperInstallVariant, resolveZcodeHome } from "./helperLauncher.js";
import { isUnsignedHelperLocalDevRequested } from "./helperLocalDevAuthorization.js";
import { isCuaLocalDevelopmentRuntime } from "./helperRuntimeTrustPolicy.js";
import { MACOS_SYSTEM_COMMANDS } from "./macosSystemCommands.js";
// 还原草稿（块级切分，待手工修正导入与类型）
export var BUNDLE_ID_PATTERN = /^[A-Za-z0-9.-]+$/, CuaHelperLiveProcessIdentityError = class extends CuaHelperError {
    static { }
    observedSocketOwnerPid;
    constructor(t, n = null, r) {
        (super("verification_failed", t, r),
            (this.name = "CuaHelperLiveProcessIdentityError"),
            (this.observedSocketOwnerPid = n));
    }
};
export async function listUnixSocketOwnerPids(e) {
    return new Promise((t, n) => {
        let r = ["-n", "-P", "-Fpcfn", "--", e];
        pse(MACOS_SYSTEM_COMMANDS.lsof, r, {
            encoding: "utf8",
        }, (o, s, a) => {
            let c = [...s.matchAll(/^p([0-9]+)$/gmu)]
                .map((l) => Number(l[1]))
                .filter((l) => Number.isInteger(l) && l > 1);
            if (!o) {
                t(c);
                return;
            }
            let d = o.code;
            if ((d === 1 || d === "1") && c.length === 0 && (!fse(e) || a.trim().length === 0)) {
                t([]);
                return;
            }
            // 修复还原错误：lsof 失败错误消息 stderr 前缀官方为单换行——官方 app.asar listUnixSocketOwnerPids（Q9，i(Q9,"listUnixSocketOwnerPids") 字节偏移 318321000）字节偏移 318320951 原文为 failed: ${o.message}${a?`\n${a}`:""}（内层模板仅单个换行，无空行、无尾随换行），还原本误写成两个换行（\n\n），此处改回单换行。
            n(new Error(`${MACOS_SYSTEM_COMMANDS.lsof} ${r.join(" ")} failed: ${o.message}${a
                ? `
${a}`
                : ""}`));
        });
    });
}
export async function listProcesses() {
    let { stdout: e } = await execFileText(MACOS_SYSTEM_COMMANDS.ps, ["-awwxo", "pid=,ppid=,uid=,command="]);
    return parsePsProcessRows(e);
}
export var DEFAULT_LIVE_IDENTITY_VERIFIER_DEPS = {
    listUnixSocketOwnerPids: listUnixSocketOwnerPids,
    async verifyProcessCodeSignature(e, t) {
        await execFileText(MACOS_SYSTEM_COMMANDS.codesign, ["--verify", "--strict", `-R=${t}`, String(e)]);
    },
    async readProcessHostingPaths(e) {
        let { stdout: t, stderr: n } = await execFileText(MACOS_SYSTEM_COMMANDS.codesign, ["--hosting", String(e)]);
        // 修复还原错误：codesign --hosting 的 stdout/stderr 拼接官方为单换行——官方 app.asar
        // readProcessHostingPaths（cNe 内，位于字节偏移 318321298）字节偏移 318321394 原文为
        // return`${t}\n${n}`.split(/\r?\n/u).map(r=>r.trim()).filter(r=>X9(r))（模板内仅单个换行），
        // 还原本误写成两个换行（\n\n 空行）；双换行经 split+trim+isAbsolute 过滤后功能等价但字面不一致，此处改回单换行。
        return `${t}
${n}`
            .split(/\r?\n/u)
            .map((r) => r.trim())
            .filter((r) => OW(r));
    },
    canonicalize: xW,
}, DEFAULT_DISCOVERY_DEPS = {
    listUnixSocketOwnerPids: listUnixSocketOwnerPids,
    listProcesses: listProcesses,
    currentUid: () => (typeof process.getuid == "function" ? process.getuid() : null),
    canonicalize: xW,
};
export async function discoverCuaHelperLaunchProcesses(e, t = DEFAULT_DISCOVERY_DEPS) {
    let n = t.currentUid();
    if (n === null)
        return {
            state: "unknown",
            pids: [],
            detail: "current uid is unavailable",
        };
    let r = [], o = null;
    try {
        r = [...new Set(await t.listUnixSocketOwnerPids(e.socketPath))];
    }
    catch (l) {
        o = (l instanceof Error ? l.message : String(l)).split(e.socketPath).join("<socket>");
    }
    let s;
    try {
        s = await t.listProcesses();
    }
    catch (l) {
        let p = (l instanceof Error ? l.message : String(l)).split(e.socketPath).join("<socket>");
        return {
            state: "unknown",
            pids: [],
            detail: `process inspection failed: ${p}`,
        };
    }
    let a = [e.helperAppPath];
    try {
        a.push(t.canonicalize(e.helperAppPath));
    }
    catch { }
    let c = [...new Set(a.map(helperExecutablePathForApp))], d = s.filter((l) => rowLooksLikeHelperProcess(l, n, c, e.socketPath)).map((l) => l.pid);
    if (d.length > 0) {
        let l = new Set(r);
        return {
            state: "observed",
            pids: [...new Set(d)].sort((p, u) => Number(l.has(u)) - Number(l.has(p))),
            ...(o
                ? {
                    detail: `socket inspection failed: ${o}`,
                }
                : {}),
        };
    }
    return r.length > 0
        ? {
            state: "unknown",
            pids: [],
            detail: "random Helper socket still has an owner whose exact launch argv is unverified",
        }
        : o
            ? {
                state: "unknown",
                pids: [],
                detail: `socket inspection failed: ${o}`,
            }
            : {
                state: "absent",
                pids: [],
            };
}
export function resolveCuaHelperLiveCodeRequirement(e) {
    let t = e.expectedBundleId.trim();
    if (!BUNDLE_ID_PATTERN.test(t))
        throw new CuaHelperLiveProcessIdentityError("ZCode Computer Use live verification received an unsafe bundle identifier");
    if (e.allowAdHocLocalDev) {
        // 路线 A 分发（第五十轮）：adhoc 包的自建 Helper 以产品 bundle id 分发
        // （build-cua-helper-app.mjs --identifier 签名、无证书链），复核放宽到产品
        // id 的 identifier 锚；dev 线仍限隔离 dev id，语义不变。
        // 修复原因（2026-11-09）：2026-09-28 改名裁定漏网点（同 orphan-reaper.ts Nh）——
        // 锚值 Ss/DEV_CUA_HELPER_BUNDLE_ID_VALUE 是还原区官方 id，自建 Helper 实际是
        // Drora 身份（单一出处 broker-helper-constants.js），live 复核恒拒。锚值随
        // Drora 常量树走（rootDir 折叠故内联，test/restored-smoke.mjs 钉一致性）。
        let n = e.adhocDistribution === true ? "dev.drora.cua-helper" : "dev.drora.cua-helper.dev";
        if (t !== n)
            throw new CuaHelperLiveProcessIdentityError("Ad-hoc Computer Use Helper live verification is restricted to the isolated dev bundle identifier");
        return `identifier "${t}"`;
    }
    let n = e.env ?? process.env, o = (isCuaLocalDevelopmentRuntime(n) ? n.ZCODE_CUA_HELPER_TEAM_ID?.trim() : void 0) || HELPER_TEAM_ID;
    if (!BUNDLE_ID_PATTERN.test(o))
        throw new CuaHelperLiveProcessIdentityError("ZCode Computer Use live verification received an unsafe TeamIdentifier");
    return `anchor apple generic and identifier "${t}" and certificate leaf[subject.OU] = "${o}"`;
}
export async function verifyCuaHelperLiveProcessIdentity(e, t = DEFAULT_LIVE_IDENTITY_VERIFIER_DEPS) {
    if (e.reportedPid === null || !Number.isInteger(e.reportedPid) || e.reportedPid <= 1)
        throw new CuaHelperLiveProcessIdentityError("ZCode Computer Use broker_info did not report a valid process id");
    let n;
    try {
        n = [...new Set(await t.listUnixSocketOwnerPids(e.socketPath))];
    }
    catch (l) {
        throw new CuaHelperLiveProcessIdentityError("Could not resolve the live process listening on the ZCode Computer Use socket", null, {
            cause: l,
        });
    }
    if (n.length !== 1)
        throw new CuaHelperLiveProcessIdentityError(`ZCode Computer Use socket has ${n.length} live owners; expected exactly one`, n.length === 1 ? n[0] : null);
    let r = n[0];
    if (r !== e.reportedPid)
        throw new CuaHelperLiveProcessIdentityError(`ZCode Computer Use broker_info pid ${e.reportedPid} does not own its broker socket`, r);
    let o = resolveCuaHelperLiveCodeRequirement(e);
    try {
        await t.verifyProcessCodeSignature(r, o);
    }
    catch (l) {
        throw new CuaHelperLiveProcessIdentityError("The live ZCode Computer Use process does not satisfy the expected code-signing identity", r, {
            cause: l,
        });
    }
    let s;
    try {
        s = await t.readProcessHostingPaths(r);
    }
    catch (l) {
        throw new CuaHelperLiveProcessIdentityError("Could not resolve the live ZCode Computer Use process hosting path", r, {
            cause: l,
        });
    }
    let a = gse(t.canonicalize(e.helperAppPath), "Contents", "MacOS");
    if (!s.some((l) => {
        try {
            let p = t.canonicalize(l), u = mse(a, p);
            return (u.length > 0 &&
                u !== ".." &&
                !u.startsWith(`..${process.platform === "win32" ? "\\" : "/"}`) &&
                !OW(u));
        }
        catch {
            return !1;
        }
    }))
        throw new CuaHelperLiveProcessIdentityError("The live ZCode Computer Use process is not hosted by the verified Helper bundle", r);
    let d;
    try {
        d = [...new Set(await t.listUnixSocketOwnerPids(e.socketPath))];
    }
    catch (l) {
        throw new CuaHelperLiveProcessIdentityError("Could not re-confirm the live ZCode Computer Use socket owner after code-signature verification", r, {
            cause: l,
        });
    }
    if (d.length !== 1 || d[0] !== r)
        throw new CuaHelperLiveProcessIdentityError("ZCode Computer Use socket ownership changed during live process verification", d.length === 1 ? d[0] : null);
    return {
        pid: r,
    };
}
export function isScreenCaptureProbeSuccess(e) {
    return isForeignWindowScreenCaptureProbeSuccess(e);
}
export function mintRandomSecret() {
    return Sse(32).toString("hex");
}
export var DEV_EXPOSE_BROKER_ENV = "ZCODE_CUA_DEV_EXPOSE_BROKER", DEV_BROKER_CREDENTIALS_FILENAME = "broker-credentials.json", DEV_BROKER_RUN_SUBDIR = Ib("computer-use", "run");
export function isDevBrokerExposureEnabled(e) {
    if (!isCuaLocalDevelopmentRuntime(e ?? {}))
        return !1;
    let t = e?.[DEV_EXPOSE_BROKER_ENV], n = typeof t == "string" ? t.trim().toLowerCase() : "";
    return n === "1" || n === "true" || n === "on";
}
export function resolveDevBrokerCredentialsFilePath(e = process.env) {
    let t = resolveZcodeHome(e);
    return t ? Ib(t, DEV_BROKER_RUN_SUBDIR, DEV_BROKER_CREDENTIALS_FILENAME) : null;
}
export async function writeDevBrokerCredentialsFile(e) {
    if (!isDevBrokerExposureEnabled(e.env))
        return;
    let t = resolveDevBrokerCredentialsFilePath(e.env ?? process.env);
    if (!t) {
        e.logger?.warn(void 0, "ZCODE_CUA_DEV_EXPOSE_BROKER=1 but ZCODE_HOME/HOME is not resolvable; skipping broker credential exposure (no path to write to).");
        return;
    }
    let n = Ib(t, "..");
    (await kse(n, {
        recursive: !0,
        mode: 448,
    }),
        await UW(n, 448));
    // 修复还原错误：broker-credentials.json 内容结尾官方为单换行——官方 app.asar writeDevBrokerCredentialsFile（i7）字节偏移 318326254 原文为 o=`${JSON.stringify(r)}\n`（单个实际换行字符），还原本误写成两个换行，此处改回单换行。
    let r = {
        socket: e.socketPath,
    }, o = `${JSON.stringify(r)}
`, s = `${t}.${process.pid}.tmp`;
    (await Cse(s, o, {
        encoding: "utf8",
        mode: 384,
    }),
        await UW(s, 384),
        await Pse(s, t),
        e.logger?.warn(void 0, `ZCODE_CUA_DEV_EXPOSE_BROKER=1: wrote broker socket path to ${t} for the external test harness. NEVER enable this in production.`));
}
export function assertCurrentUserOwner(e, t) {
    let n = currentUid();
    if (n !== null && t !== n)
        throw new Error(`refusing to use broker path not owned by current user: ${e}`);
}
export async function ensureSocketDirectory(e) {
    let t = Ose(e);
    await Ese(t, {
        recursive: !0,
        mode: 448,
    });
    let n = await Tse(t);
    (assertCurrentUserOwner(t, n.uid), (n.mode & 511) !== 448 && (await HW(t, 448)));
}
export async function unlinkIfOwnedSocket(e) {
    let t;
    try {
        t = await lstat(e);
    }
    catch {
        return;
    }
    if (!t.isSocket())
        return;
    let n = currentUid();
    (n !== null && t.uid !== n) || (await Mse(e).catch(() => { }));
}
export function listenOn(e, t) {
    return new Promise((n, r) => {
        let o = (a) => {
            (e.removeListener("listening", s), r(a));
        }, s = () => {
            (e.removeListener("error", o), n());
        };
        (e.once("error", o), e.once("listening", s), e.listen(t));
    });
}
export function closeServer(e) {
    return new Promise((t) => {
        e.close(() => t());
    });
}
export async function createTransportReservation(e) {
    let { socketPath: t } = e, n = e.logger ?? NOOP_LOGGER;
    if (isWindowsNamedPipePath(t))
        return null;
    let r = `${t}${HOST_RESERVATION_FILENAME}`, o = `${t}${CUA_PIP_NO_ACTIVE_SESSION_PENDING}`;
    if (r.length > CUA_HEALTH_POLL_MS)
        return (n.warn(void 0, `cua transport rendezvous disabled: socket path budget exceeded (${r.length} > ${CUA_HEALTH_POLL_MS})`),
            null);
    let s = null;
    try {
        (await ensureSocketDirectory(t),
            await unlinkIfOwnedSocket(r),
            (s = createServer((p) => {
                p.destroy();
            })),
            s.on("error", (p) => {
                n.warn(void 0, `cua transport reservation listener error: ${p instanceof Error ? p.message : String(p)}`);
            }),
            await listenOn(s, r),
            await HW(r, 384),
            await WW(r, t));
    }
    catch (p) {
        return (s && (await closeServer(s).catch(() => { })),
            await unlinkIfOwnedSocket(r),
            n.warn(void 0, `cua transport rendezvous disabled: reservation failed (${p instanceof Error ? p.message : String(p)})`),
            null);
    }
    let a = s, c = "reserved", d = null, l = (p) => {
        let u = (d ?? Promise.resolve()).then(p, p);
        return ((d = u.catch(() => { })), u);
    };
    return {
        pendingSocketPath: o,
        get holdsPublishedPath() {
            return c === "reserved";
        },
        publish() {
            return l(async () => {
                c === "reserved" && (await WW(o, t), (c = "published"), await closeServer(a));
            });
        },
        release() {
            return l(async () => {
                c === "reserved" && ((c = "released"), await closeServer(a), await unlinkIfOwnedSocket(t));
            });
        },
        unlinkPublishedIfOwned() {
            return l(async () => {
                c === "published" && (await unlinkIfOwnedSocket(t));
            });
        },
    };
}
// 修复原因（2026-11-09）：2026-09-28 改名裁定漏网点（同 resolveCuaHelperLiveCodeRequirement／orphan-reaper 的期望 id）——host 期望 id 兜底
// 随 Drora 常量树（dev.drora.cua-helper，单一出处 broker-helper-constants.js；
// rootDir 折叠故内联，test/restored-smoke.mjs 钉一致性）。
export var DEFAULT_HELPER_BUNDLE_ID = "dev.drora.cua-helper", DEFAULT_HELPER_HEALTH_TIMEOUT_MS = BROKER_CONNECT_TIMEOUT_MS + 2e3, DEFAULT_HELPER_TERMINATION_TIMEOUT_MS = 5e3, SCREEN_RECORDING_PREFLIGHT_DIR_NAME = ".screen-recording-preflight", CuaHelperHost = class {
    static { }
    options;
    handle = null;
    resolverPluginAuthority;
    pluginAuthorityMintError = null;
    startInFlight = null;
    pendingTermination = null;
    terminationInFlight = null;
    pendingFailedLaunch = null;
    failedLaunchCleanupInFlight = null;
    restartAfterCurrentStartInFlight = null;
    restartPreservingTransportInFlight = null;
    pendingRefreshMarker = null;
    reservation = null;
    pendingReservedTuple = null;
    stopGeneration = 0;
    collectHelperPidEvidence;
    constructor(t) {
        ((this.options = t),
            (this.collectHelperPidEvidence =
                t.collectHelperPidEvidence ??
                    createDefaultHelperPidEvidenceProvider({
                        env: t.env,
                        logger: t.logger,
                    })));
    }
    get running() {
        return this.handle !== null;
    }
    get socketPath() {
        return this.handle?.socketPath ?? null;
    }
    // R10：token/presentationToken getter 随 token 模型退役移除（官方 0.6.5 零 token）。
    get pluginAuthority() {
        return this.resolverPluginAuthority ?? null;
    }
    get reservedTransport() {
        return this.handle || !this.reservation?.holdsPublishedPath
            ? null
            : (this.pendingReservedTuple ?? null);
    }
    resolveResolverPluginAuthority() {
        if (this.resolverPluginAuthority !== void 0)
            return this.resolverPluginAuthority;
        if (this.pluginAuthorityMintError)
            throw this.pluginAuthorityMintError;
        try {
            return ((this.resolverPluginAuthority = (this.options.mintPluginAuthority ?? mintRandomSecret)()),
                this.resolverPluginAuthority);
        }
        catch (t) {
            throw ((this.pluginAuthorityMintError = new CuaHelperError("launch_failed", `Failed to mint ZCode Computer Use resolver plugin authority: ${t instanceof Error ? t.message : String(t)}`, {
                cause: t,
            })),
                this.pluginAuthorityMintError);
        }
    }
    async start() {
        if (this.restartPreservingTransportInFlight)
            return this.restartPreservingTransportInFlight.then((o) => o.handle);
        if (this.restartAfterCurrentStartInFlight)
            return this.restartAfterCurrentStartInFlight;
        if (this.startInFlight)
            return this.startInFlight;
        if (this.handle) {
            let o = this.stopGeneration, s = await this.retryCompletedRefreshMarkerForLiveHandle();
            this.assertNotExternallyStopped(o);
            let a = s?.handle ?? this.handle;
            if (!a)
                throw new CuaHelperError("launch_failed", "ZCode Computer Use handle became unavailable during start()");
            return a;
        }
        let t = this.stopGeneration;
        if ((await this.finishPendingTermination("before start"),
            await this.finishPendingFailedLaunch("before start"),
            this.assertNotExternallyStopped(t),
            this.handle))
            return this.handle;
        if (this.startInFlight)
            return this.startInFlight;
        let r = this.doStart(t, void 0, "cold-start").finally(async () => {
            (this.startInFlight === r && (this.startInFlight = null),
                await this.releaseReservationIfUnpublished());
        });
        return ((this.startInFlight = r), r);
    }
    async doStart(t, n, r = "restart") {
        let o = n?.socketPath ??
            (this.options.mintSocketPath ??
                (() => mintBrokerSocketPath({
                    env: this.options.env,
                })))(), s = this.resolveResolverPluginAuthority(), a = r === "cold-start" && !n
            ? await (this.options.createTransportReservation ?? createTransportReservation)({
                socketPath: o,
                logger: this.options.logger,
            })
            : null;
        ((this.reservation = a),
            (this.pendingReservedTuple = a
                ? {
                    socketPath: o,
                    pluginAuthority: s,
                }
                : null));
        let c = a?.pendingSocketPath ?? o, d = n ? void 0 : await this.options.helperInstaller?.ensureInstalled(), l = n ? [n.helperAppPath] : [...(d ? [d] : []), ...this.options.helperAppCandidates], p = n?.helperAppPath ?? resolveHelperAppPath(l);
        if (!p)
            throw new CuaHelperError("helper_missing", `ZCode Computer Use is not ready (${l.length} internal candidate(s) checked). Restart ZCode or reinstall the Computer Use component.`);
        let u = this.options.helperInstaller ? captureCuaHelperBundleAttestation(p) : null, f = d !== void 0 && p === d;
        (await this.options.helperInstaller?.verifyInstalled(p, {
            skipGatekeeperAssessment: f,
        }),
            u && assertCuaHelperBundleAttestationUnchanged(p, u));
        let g = this.options.ghostCursorOverlay === !0, v = this.options.pipMode === !0, S = this.options.pipLiveProbe === !0, k = resolveCuaHelperInstallVariant(this.options.env ?? process.env), C = this.options.healthTimeoutMs ?? 5e3, A = this.options.failedLaunchCleanupNow ?? Date.now, D = Math.max(0, this.options.brokerLaunchDeadlineSlackMs ?? 5e3), U = await (this.options.prepareBrokerLaunchGuard ?? prepareCuaHelperBrokerLaunchGuard)({
            socketPath: c,
            deadlineEpochMs: A() + C + D,
            now: A(),
        });
        try {
            await this.options.launcher.launch({
                appPath: p,
                expectedAppBundlePath: p,
                // R10 认证模型换代：token 免铸造（官方 0.6.5 producer/consumer 零 token）。
                ...(k
                    ? {
                        controllerVariant: k,
                    }
                    : {}),
                ...(cpsActivationDisableRequested()
                    ? {
                        disableCpsActivation: !0,
                    }
                    : {}),
                // 第二轮 R7.4：multi-cursor overlay 诊断开关随发射向量下发（官方同款条件）。
                // G29 还原修复：官方 doStart 发射向量处为无参 GQ()（默认 process.env），与同向量
                // 的 KQ() 一致（官方 app.asar 偏移 ≈318332646：`...KQ()?{disableCpsActivation:!0}:{},...GQ()?{disableMultiCursorOverlay:!0}:{}`）。
                // 此前误传 this.options.env 属还原笔误；生产两者同源，仅测试向量可分叉。
                ...(multiCursorOverlayDisableRequested()
                    ? {
                        disableMultiCursorOverlay: !0,
                    }
                    : {}),
                socketPath: c,
                brokerLaunchGuard: U,
                ...(u
                    ? {
                        assertHelperUnchangedBeforeLaunch: () => assertCuaHelperBundleAttestationUnchanged(p, u),
                    }
                    : {}),
                env: this.options.env,
                // 路线 A 分发 profile：DRORA_CUA_HELPER_ADHOC_DISTRIBUTION=1 时接受
                // 未签名 launcher（token 文件与 peer 祖先链验证仍生效）。
                // env 取 options.env ?? process.env：生产两者同源（LSEnvironment 注入
                // main/host），测试可经 options.env 精确注入（第五十轮）。
                allowUnsignedLauncherLocalDev: isUnsignedHelperLocalDevRequested(this.options.env) ||
                    (this.options.env ?? process.env).DRORA_CUA_HELPER_ADHOC_DISTRIBUTION === "1",
                // 路线 A 分发 profile（修复原因 2026-12-01）：官方 4.0.0 的 launcher 旗与 broker-client 旗对称
                //（R3 doStart：allowUnsignedLauncherLocalDev: yl(env)，allowExternalBrokerClientLocalDev: yl(env)||d0(env)）。
                // 此前本仓只给 launcher 旗加了分发分支、broker-client 旗没加——adhoc 包的桌面宿主自身也过不了 Team
                // 签名门，Helper 拉起后把宿主的 health 探针当未签名对端拒掉（exit-log 200+ 条 peer verification failed，
                // 表现 health_timeout），路线 A 的产品态 E2E（adhoc-distribution-profile C1）在 HEAD 上就过不了。
                // 分发标记对两旗同等生效，与官方的对称关系一致。
                allowExternalBrokerClientLocalDev: isUnsignedHelperLocalDevRequested(this.options.env) ||
                    isDevBrokerExposureEnabled(this.options.env) ||
                    (this.options.env ?? process.env).DRORA_CUA_HELPER_ADHOC_DISTRIBUTION === "1",
                version: isCuaLocalDevelopmentRuntime(this.options.env) ? this.options.env?.ZCODE_VERSION?.trim() || HELPER_RUNTIME_VERSION : HELPER_RUNTIME_VERSION,
                ghostCursorOverlay: g,
                pipMode: v,
                pipLiveProbe: S,
            });
        }
        catch (W) {
            let M = W instanceof CuaHelperError
                ? W
                : new CuaHelperError("launch_failed", `Failed to launch ${p}: ${W instanceof Error ? W.message : String(W)}`, {
                    cause: W,
                });
            throw (await this.recordAndCleanupFailedLaunch({
                socketPath: c,
                helperAppPath: p,
                guard: U,
            }, M),
                M);
        }
        let j, B;
        try {
            j = await (this.options.healthProbe ??
                ((O, L) => probeHelperHealth(O, {
                    timeoutMs: L,
                    // R10：探针免 token（authenticate 走身份声明，官方 0.6.5 形态）。
                })))(c, C);
            let M = this.options.expectedBundleId ?? DEFAULT_HELPER_BUNDLE_ID;
            // 路线 A 分发（第五十轮）：live 进程复核此前只接 dev 线（Ps），生产 adhoc 包
            // 对自建 Helper 走 TeamID 锚必杀。补分发门：非 dev runtime 且
            // DRORA_CUA_HELPER_ADHOC_DISTRIBUTION=1 时按 adhocDistribution 放宽
            // （resolveCuaHelperLiveCodeRequirement 以产品 id identifier 锚复核），token/peer 链不变。
            let adhocDistributionLiveVerify = !isUnsignedHelperLocalDevRequested(this.options.env) &&
                (this.options.env ?? process.env).DRORA_CUA_HELPER_ADHOC_DISTRIBUTION === "1";
            if (((B = (await (this.options.verifyLiveProcessIdentity ?? verifyCuaHelperLiveProcessIdentity)({
                socketPath: c,
                reportedPid: j.pid,
                helperAppPath: p,
                expectedBundleId: M,
                allowAdHocLocalDev: isUnsignedHelperLocalDevRequested(this.options.env) || adhocDistributionLiveVerify,
                adhocDistribution: adhocDistributionLiveVerify,
                env: this.options.env,
            })).pid),
                M && j.bundleId !== M))
                throw (await this.terminateHelperPid(B, "unexpected bundle id", {
                    socketPath: c,
                    helperAppPath: p,
                }),
                    new CuaHelperError("unexpected_bundle_id", `ZCode Computer Use reported bundle id ${j.bundleId ?? "<missing>"} (expected ${M}). Refusing to inject broker credentials because TCC ownership is not the signed ZCode Computer Use.`));
            if (this.stopGeneration !== t)
                throw (await this.terminateHelperPid(B, "stopped-during-start", {
                    socketPath: c,
                    helperAppPath: p,
                }),
                    new CuaHelperError("launch_failed", "ZCode Computer Use start aborted by stop()"));
            if ((await (this.options.cleanupBrokerLaunchGuard ?? cleanupCuaHelperBrokerLaunchGuard)(U), this.stopGeneration !== t))
                throw (await this.terminateHelperPid(B, "stopped-during-launch-guard-cleanup", {
                    socketPath: c,
                    helperAppPath: p,
                }),
                    new CuaHelperError("launch_failed", "ZCode Computer Use start aborted by stop()"));
            await this.reservation?.publish();
        }
        catch (W) {
            let M = W instanceof CuaHelperLiveProcessIdentityError ? W.observedSocketOwnerPid : null;
            throw (await this.recordAndCleanupFailedLaunch({
                socketPath: c,
                helperAppPath: p,
                guard: U,
            }, W, M),
                W instanceof CuaHelperError || W instanceof CuaHelperLiveProcessIdentityError
                    ? W
                    : new CuaHelperError("verification_failed", `Failed to verify the live ZCode Computer Use process identity: ${W instanceof Error ? W.message : String(W)}`, {
                        cause: W,
                    }));
        }
        ((this.handle = {
            socketPath: o,
            launchSocketPath: c,
            pluginAuthority: s,
            helperAppPath: p,
            bundleId: j.bundleId,
            pid: B,
        }),
            (this.pendingReservedTuple = null));
        try {
            await writeDevBrokerCredentialsFile({
                socketPath: o,
                env: this.options.env,
                logger: this.options.logger,
            });
        }
        catch (W) {
            this.options.logger?.warn(void 0, `ZCODE_CUA_DEV_EXPOSE_BROKER: failed to write broker credentials file: ${W instanceof Error ? W.message : String(W)}`);
        }
        return (this.options.logger?.info(void 0, `cua helper ready at ${p} pid=${j.pid ?? "?"}`),
            this.options.logger?.debug?.(void 0, `cua helper socket=${o}`),
            this.handle);
    }
    injectInto(t) {
        if (!this.handle)
            throw new Error("CuaHelperHost.injectInto called before start(); start the helper first");
        return injectPermissionBrokerConfig(t, {
            socketPath: this.handle.socketPath,
        });
    }
    async stop() {
        let t = ++this.stopGeneration, n = this.startInFlight;
        if (n)
            try {
                await n;
            }
            catch { }
        t === this.stopGeneration &&
            (await this.stopCurrentHandle("stop", {
                allowSigkill: !0,
            }, !0),
                await this.completeRefreshMarkerAfterTransportRetired());
    }
    async stopCurrentHandle(t, n, r = !1) {
        let o = this.handle;
        if (o?.pid == null && o)
            throw new CuaHelperError("termination_failed", `Cannot terminate ZCode Computer Use (${t}): live pid is unknown`);
        if (((this.handle = null), o?.pid != null)) {
            (await this.terminateHelperPid(o.pid, t, {
                socketPath: o.launchSocketPath,
                helperAppPath: o.helperAppPath,
            }, n, r),
                await this.finishPendingFailedLaunch(t),
                await this.releasePublishedReservation());
            return;
        }
        (await this.finishPendingTermination(t, n, r),
            await this.finishPendingFailedLaunch(t),
            await this.releasePublishedReservation());
    }
    async releaseReservationIfUnpublished() {
        let t = this.reservation;
        t?.holdsPublishedPath &&
            (await t.release().catch(() => { }),
                this.reservation === t && ((this.reservation = null), (this.pendingReservedTuple = null)));
    }
    async releasePublishedReservation() {
        let t = this.reservation;
        t &&
            (await t.unlinkPublishedIfOwned().catch(() => { }),
                this.reservation === t && ((this.reservation = null), (this.pendingReservedTuple = null)));
    }
    assertNotExternallyStopped(t) {
        if (this.stopGeneration !== t)
            throw new CuaHelperError("launch_failed", "ZCode Computer Use restart aborted by stop()");
    }
    beginFreshRestart(t) {
        let r = (async () => (this.assertNotExternallyStopped(t),
            await this.stopCurrentHandle("restart"),
            await this.completeRefreshMarkerAfterTransportRetired(),
            this.assertNotExternallyStopped(t),
            this.doStart(t, void 0, "restart")))().finally(() => {
            this.startInFlight === r && (this.startInFlight = null);
        });
        return ((this.startInFlight = r), r);
    }
    async completeRefreshMarkerAfterTransportRetired() {
        let t = this.pendingRefreshMarker;
        t &&
            ((t.oldTransportRetired = !0),
                await t.handle.complete(),
                this.pendingRefreshMarker === t && (this.pendingRefreshMarker = null));
    }
    async retryCompletedRefreshMarkerForLiveHandle() {
        let t = this.pendingRefreshMarker, n = this.handle;
        if (!t || !t.oldTransportRetired || !n)
            return null;
        if (n.socketPath !== t.socketPath)
            throw new CuaHelperError("termination_failed", "Cannot complete CUA permission refresh marker: live Helper transport no longer matches the pending marker");
        return (await t.handle.complete(),
            this.pendingRefreshMarker === t && (this.pendingRefreshMarker = null),
            {
                handle: n,
                reused: !0,
            });
    }
    beginTransportPreservingRestart(t, n) {
        let o = (async () => {
            if ((this.assertNotExternallyStopped(t), n.pid == null))
                throw new CuaHelperError("termination_failed", "Cannot refresh ZCode Computer Use permissions: verified live pid is unavailable");
            let s = this.pendingRefreshMarker;
            if (s && s.socketPath !== n.socketPath)
                throw new CuaHelperError("termination_failed", "Cannot replace a pending CUA permission refresh marker with a different transport");
            let a = s?.handle ??
                (await publishCuaBrokerRefreshMarker(n.socketPath, {
                    deadlineMs: (this.options.terminationTermGraceMs ?? DEFAULT_HELPER_HEALTH_TIMEOUT_MS) +
                        CUA_DEV_TIMEOUT_MS +
                        (this.options.healthTimeoutMs ?? 5e3) +
                        DEFAULT_HELPER_TERMINATION_TIMEOUT_MS,
                })), c = s ?? {
                socketPath: n.socketPath,
                handle: a,
                oldTransportRetired: !1,
            };
            ((this.pendingRefreshMarker = c),
                this.assertNotExternallyStopped(t),
                await this.stopCurrentHandle("permission refresh", {
                    allowSigkill: !1,
                    termGraceMs: this.options.terminationTermGraceMs ?? DEFAULT_HELPER_HEALTH_TIMEOUT_MS,
                }),
                (c.oldTransportRetired = !0),
                this.assertNotExternallyStopped(t));
            let d = await this.doStart(t, {
                helperAppPath: n.helperAppPath,
                socketPath: n.socketPath,
            }, "restart");
            return (await a.complete(),
                this.pendingRefreshMarker === c && (this.pendingRefreshMarker = null),
                this.assertNotExternallyStopped(t),
                d);
        })().finally(() => {
            this.startInFlight === o && (this.startInFlight = null);
        });
        return ((this.startInFlight = o),
            o.then((s) => ({
                handle: s,
                reused: !0,
            })));
    }
    async finishPendingTermination(t, n, r = !1) {
        let o = this.pendingTermination;
        if (o) {
            await this.terminateHelperPid(o.pid, t, {
                socketPath: o.socketPath,
                helperAppPath: o.helperAppPath,
            }, n ?? o.policy, r);
            return;
        }
        await this.terminationInFlight;
    }
    async recordAndCleanupFailedLaunch(t, n, r = null) {
        let o = this.pendingFailedLaunch;
        if (o && (o.socketPath !== t.socketPath || o.helperAppPath !== t.helperAppPath))
            throw new CuaHelperError("termination_failed", "A previous failed ZCode Computer Use launch is still unresolved; refusing to replace its lifecycle blocker", {
                cause: n,
            });
        ((this.pendingFailedLaunch ??= {
            ...t,
            context: `startup failed: ${n instanceof Error ? n.message : String(n)}`,
            cancellationPublished: !1,
        }),
            this.ensureFailedLaunchRevoked(this.pendingFailedLaunch));
        try {
            (r != null &&
                (await this.terminateHelperPid(r, "live process identity verification failed", t)),
                await this.finishPendingFailedLaunch("startup failure"));
        }
        catch (s) {
            throw new CuaHelperError("termination_failed", `ZCode Computer Use startup failed and the launched process could not be conclusively cleaned up: ${s instanceof Error ? s.message : String(s)}`, {
                cause: n,
            });
        }
    }
    async finishPendingFailedLaunch(t) {
        if (!this.pendingFailedLaunch) {
            await this.failedLaunchCleanupInFlight;
            return;
        }
        if (this.failedLaunchCleanupInFlight) {
            (await this.failedLaunchCleanupInFlight,
                this.pendingFailedLaunch && (await this.finishPendingFailedLaunch(t)));
            return;
        }
        let n = this.pendingFailedLaunch;
        this.ensureFailedLaunchRevoked(n);
        let o = this.runFailedLaunchCleanup(n, t)
            .then(() => {
            this.pendingFailedLaunch === n && (this.pendingFailedLaunch = null);
        })
            .finally(() => {
            this.failedLaunchCleanupInFlight === o && (this.failedLaunchCleanupInFlight = null);
        });
        ((this.failedLaunchCleanupInFlight = o), await o);
    }
    async runFailedLaunchCleanup(t, n) {
        let r = this.options.discoverLaunchedHelperProcesses ?? discoverCuaHelperLaunchProcesses, o = Math.max(1, this.options.failedLaunchCleanupPollIntervalMs ?? 100), s = Math.max(1, Math.ceil(Math.max(0, this.options.failedLaunchCleanupQuietMs ?? 500) / o)), a = this.options.failedLaunchCleanupDelay ?? defaultTerminationDelay, c = this.options.failedLaunchCleanupNow ?? Date.now, d = 0, l = t.cancellationPublished ? 0 : Math.ceil(Math.max(0, t.guard.deadlineEpochMs - c()) / o), p = Math.max(32, s + 8, l + s + 8);
        for (let u = 0; u < p; u += 1) {
            let f = await r({
                socketPath: t.socketPath,
                helperAppPath: t.helperAppPath,
            });
            if (f.state === "unknown")
                throw new CuaHelperError("termination_failed", `Cannot confirm failed ZCode Computer Use launch cleanup (${n}): ${f.detail ?? "process identity is unknown"}`);
            if (f.state === "observed") {
                d = 0;
                let g = [...new Set(f.pids)].filter((v) => Number.isInteger(v) && v > 1);
                if (g.length === 0)
                    throw new CuaHelperError("termination_failed", `Failed ZCode Computer Use launch discovery returned observed without a valid pid (${n})`);
                for (let v of g)
                    await this.terminateHelperPid(v, t.context, {
                        socketPath: t.socketPath,
                        helperAppPath: t.helperAppPath,
                    });
            }
            else {
                d += 1;
                let g = t.cancellationPublished || c() >= t.guard.deadlineEpochMs;
                if (d >= s && g)
                    return;
            }
            await a(o);
        }
        throw new CuaHelperError("termination_failed", `Failed ZCode Computer Use launch did not reach a safely revoked quiet state (${n})${t.cancellationPublishError ? `; cancel sentinel: ${t.cancellationPublishError}` : ""}`);
    }
    ensureFailedLaunchRevoked(t) {
        if (!t.cancellationPublished)
            try {
                ((this.options.publishBrokerLaunchCancellation ?? publishCuaHelperBrokerLaunchCancellation)(t.socketPath, t.guard),
                    (t.cancellationPublished = !0),
                    (t.cancellationPublishError = void 0));
                try {
                    (this.options.scheduleBrokerLaunchGuardCleanup ?? scheduleCuaHelperBrokerLaunchGuardCleanup)(t.guard);
                }
                catch (n) {
                    this.options.logger?.warn(void 0, `failed to schedule cua helper launch-cancel cleanup: ${n instanceof Error ? n.message : String(n)}`);
                }
            }
            catch (n) {
                t.cancellationPublishError = n instanceof Error ? n.message : String(n);
            }
    }
    async terminateHelperPid(t, n, r = {}, o = {}, s = !1) {
        if (t == null)
            return;
        if (this.pendingTermination && this.pendingTermination.pid !== t)
            throw new CuaHelperError("termination_failed", `Cannot terminate ZCode Computer Use pid ${t} (${n}): pid ${this.pendingTermination.pid} is still pending termination`);
        let a = !s && this.pendingTermination
            ? this.pendingTermination.policy
            : {
                allowSigkill: o.allowSigkill ?? !0,
                termGraceMs: o.termGraceMs ?? this.options.terminationTermGraceMs ?? 1e3,
            };
        if (((this.pendingTermination ??= {
            pid: t,
            context: n,
            ...r,
            policy: a,
        }),
            this.terminationInFlight)) {
            (await this.terminationInFlight,
                this.pendingTermination?.pid === t && (await this.terminateHelperPid(t, n, r, a, s)));
            return;
        }
        let d = this.runTerminationSequence(t, n, r, a)
            .catch((l) => {
            throw l instanceof CuaHelperError
                ? l
                : new CuaHelperError("termination_failed", `Failed to confirm ZCode Computer Use pid ${t} termination (${n}): ${l instanceof Error ? l.message : String(l)}`, {
                    cause: l,
                });
        })
            .then(() => {
            this.pendingTermination?.pid === t && (this.pendingTermination = null);
        })
            .finally(() => {
            this.terminationInFlight === d && (this.terminationInFlight = null);
        });
        ((this.terminationInFlight = d), await d);
    }
    async runTerminationSequence(t, n, r, o) {
        if (this.signalHelperIfStillOwned(t, "SIGTERM", n, r) &&
            !(await this.waitForHelperDeparture(t, o.termGraceMs, n, r))) {
            if (!o.allowSigkill)
                throw new CuaHelperError("termination_failed", `ZCode Computer Use pid ${t} remained alive after SIGTERM (${n}); SIGKILL is disabled for permission refresh`);
            if (this.signalHelperIfStillOwned(t, "SIGKILL", n, r) &&
                !(await this.waitForHelperDeparture(t, this.options.terminationKillGraceMs ?? 1e3, n, r)))
                throw new CuaHelperError("termination_failed", `ZCode Computer Use pid ${t} remained alive after SIGTERM and SIGKILL (${n})`);
        }
    }
    signalHelperIfStillOwned(t, n, r, o) {
        let s = this.readHelperPidEvidence(t, o);
        if (s.state === "unknown")
            throw new CuaHelperError("termination_failed", `Cannot safely signal ZCode Computer Use pid ${t} (${r}): ${s.reason ?? "process identity is unknown"}`);
        if (s.state !== "helper") {
            if (s.state === "unrelated") {
                let a = s.command ? ` (now: ${s.command})` : "";
                this.options.logger?.warn(void 0, `skipping ${n} of cua helper pid ${t} (${r}): ${s.reason ?? "pid no longer looks like our Helper"}${a}`);
            }
            return !1;
        }
        try {
            (this.options.killProcess ?? defaultKillProcess)(t, n);
        }
        catch (a) {
            this.options.logger?.warn(void 0, `failed to send ${n} to cua helper pid ${t} (${r}): ${a instanceof Error ? a.message : String(a)}`);
        }
        return !0;
    }
    async waitForHelperDeparture(t, n, r, o) {
        let s = Math.max(1, this.options.terminationPollIntervalMs ?? 100), a = Math.max(1, Math.ceil(Math.max(0, n) / s)), c = this.options.terminationDelay ?? defaultTerminationDelay;
        for (let d = 0; d < a; d += 1) {
            await c(s);
            let l = this.readHelperPidEvidence(t, o);
            if (l.state === "unknown")
                throw new CuaHelperError("termination_failed", `Cannot confirm ZCode Computer Use pid ${t} departure (${r}): ${l.reason ?? "process identity is unknown"}`);
            if (l.state !== "helper")
                return !0;
        }
        return !1;
    }
    readHelperPidEvidence(t, n) {
        try {
            return this.collectHelperPidEvidence(t, n);
        }
        catch (r) {
            return {
                state: "unknown",
                reason: r instanceof Error ? r.message : String(r),
            };
        }
    }
    async restart() {
        return this.startInFlight ? this.startInFlight : this.beginFreshRestart(this.stopGeneration);
    }
    async restartAfterCurrentStart() {
        if (this.restartAfterCurrentStartInFlight)
            return this.restartAfterCurrentStartInFlight;
        let t = this.stopGeneration, r = (async () => {
            for (;;) {
                this.assertNotExternallyStopped(t);
                let s = this.startInFlight;
                if (!s)
                    break;
                try {
                    await s;
                }
                catch { }
            }
            let o = await this.beginFreshRestart(t);
            return (this.assertNotExternallyStopped(t), o);
        })().finally(() => {
            this.restartAfterCurrentStartInFlight === r &&
                (this.restartAfterCurrentStartInFlight = null);
        });
        return ((this.restartAfterCurrentStartInFlight = r), r);
    }
    async restartAfterCurrentStartPreservingTransport(t = {}) {
        if (this.restartPreservingTransportInFlight)
            return this.restartPreservingTransportInFlight;
        let n = this.stopGeneration, o = (async () => {
            for (;;) {
                this.assertNotExternallyStopped(n);
                let c = this.startInFlight;
                if (!c)
                    break;
                try {
                    await c;
                }
                catch { }
            }
            this.assertNotExternallyStopped(n);
            let s = await this.retryCompletedRefreshMarkerForLiveHandle();
            if (s)
                return s;
            let a = this.handle;
            if (!a) {
                t.beforeFreshStart?.();
                let c = await this.beginFreshRestart(n);
                return (this.assertNotExternallyStopped(n),
                    {
                        handle: c,
                        reused: !1,
                    });
            }
            return this.beginTransportPreservingRestart(n, a);
        })().finally(() => {
            this.restartPreservingTransportInFlight === o &&
                (this.restartPreservingTransportInFlight = null);
        });
        return ((this.restartPreservingTransportInFlight = o), o);
    }
    async checkHealth(t = 1e3) {
        if (!this.handle)
            throw new Error("CuaHelperHost.checkHealth called before start(); start the helper first");
        return (this.options.healthProbe ??
            ((r, o) => probeHelperHealth(r, {
                timeoutMs: o,
                // token 模式（原版 mac 发射链）：窗口关闭后的探针必须带 token authenticate
            })))(this.handle.socketPath, t);
    }
    async queryPermissionStatus(t = 3e3) {
        if (!this.handle)
            throw new Error("CuaHelperHost.queryPermissionStatus called before start(); start the helper first");
        return (this.options.permissionStatusProbe ??
            ((r, o) => callBrokerMethod({
                socketPath: r,
                method: "permission_status",
                timeoutMs: o,
            })))(this.handle.socketPath, t);
    }
    async queryScreenRecordingPreflight(t) {
        if (!this.handle)
            return null;
        let n = this.options.screenRecordingPreflight ?? readHelperScreenRecordingPreflightViaLaunchServices, r = Wse(qW(this.handle.socketPath), SCREEN_RECORDING_PREFLIGHT_DIR_NAME, `.screen-recording-preflight-${randomUUID()}.json`);
        try {
            await zse(qW(r), {
                recursive: !0,
                mode: 448,
            });
        }
        catch {
            return null;
        }
        return n({
            appPath: this.handle.helperAppPath,
            resultFilePath: r,
            ...(t !== void 0
                ? {
                    timeoutMs: t,
                }
                : {}),
        });
    }
    async queryScreenCaptureProbe(t = 6500) {
        if (!this.handle)
            throw new Error("CuaHelperHost.queryScreenCaptureProbe called before start(); start the helper first");
        return (this.options.screenCaptureProbe ??
            ((r, o) => callBrokerMethod({
                socketPath: r,
                method: "screen_capture_probe",
                timeoutMs: o,
            })))(this.handle.socketPath, t);
    }
};
export function defaultKillProcess(e, t) {
    process.kill(e, t);
}
export function defaultTerminationDelay(e) {
    return new Promise((t) => setTimeout(t, e));
}
