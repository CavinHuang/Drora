// oxlint-disable-file
// 还原草稿：仅供继续手工重建参考，不参与编译
import { dirname as Yse, join as Tb, resolve as Xse } from "node:path";
import { existsSync as e$, readFileSync as Vse, statSync as Jse } from "node:fs";
import { createLaunchServicesLauncher, productHelperCandidatePaths } from "./helper-launcher.js";
import { CuaHelperError } from "../client.js";
import { CuaHelperHost } from "./helper-host.js";
import { isOfficialZCodeCuaPluginCandidate, injectPermissionBrokerAgentMcpServers, omitUnbrokeredZCodeCuaAgentMcpServers, isPotentialZCodeCuaAgentMcpServer, isAuthorizedOfficialZCodeCuaPluginServer } from "./permission-broker-config.js";
import { createCuaHelperInstaller } from "./helperInstaller.js";
import { resolveExpectedCuaHelperBundleId } from "./helperLocalDevAuthorization.js";
// 还原草稿（块级切分，待手工修正导入与类型）
export function createProductCuaHelperHost(e) {
    let t = e.env ?? process.env, n = e.helperInstaller === !1
        ? void 0
        : (e.helperInstaller ??
            createCuaHelperInstaller({
                logger: e.logger,
                env: t,
                bundledAppPath: e.bundledHelperAppPath,
            }));
    return new CuaHelperHost({
        launcher: e.launcher ?? createLaunchServicesLauncher(),
        helperAppCandidates: productHelperCandidatePaths(t),
        helperInstaller: n,
        healthTimeoutMs: e.healthTimeoutMs,
        expectedBundleId: resolveExpectedCuaHelperBundleId(t),
        logger: e.logger,
        env: t,
        ghostCursorOverlay: !0,
        verifyLiveProcessIdentity: e.verifyLiveProcessIdentity,
        ...(e.screenRecordingPreflight
            ? {
                screenRecordingPreflight: e.screenRecordingPreflight,
            }
            : {}),
        pipMode: !0,
    });
}
export function restartCuaHelperPreservingTransport(e, t = () => { }) {
    let n = !1, r = () => {
        n || ((n = !0), t());
    };
    return (e.restartAfterCurrentStartPreservingTransport
        ? e.restartAfterCurrentStartPreservingTransport({
            beforeFreshStart: r,
        })
        : (r(),
            e.restartAfterCurrentStart().then((s) => ({
                handle: s,
                reused: !1,
            })))).then((s) => {
        if (!s.reused && !n)
            throw new CuaHelperError("launch_failed", "Computer Use Helper fresh permission restart launched before the unavailable generation was published");
        return s;
    });
}
export var DEFAULT_HELPER_STARTUP_WAIT_MS = 1e4, productHelperRecoveryStates = new WeakMap();
export function recoveryStateFor(e) {
    let t = productHelperRecoveryStates.get(e);
    return (t ||
        ((t = {
            generation: 0,
            pendingGeneration: null,
        }),
            productHelperRecoveryStates.set(e, t)),
        t);
}
export function markCuaProductHelperAgentEnvUnavailable(e) {
    let t = recoveryStateFor(e);
    return ((t.generation += 1), (t.pendingGeneration = t.generation), t.generation);
}
export function pendingCuaProductHelperRecoveryGeneration(e) {
    return productHelperRecoveryStates.get(e)?.pendingGeneration ?? null;
}
export function commitCuaProductHelperRecoveryGeneration(e, t) {
    let n = productHelperRecoveryStates.get(e);
    return !n || n.pendingGeneration !== t ? !1 : ((n.pendingGeneration = null), !0);
}
export function hasCuaProductHelperAgentEnvUnavailable(e) {
    return pendingCuaProductHelperRecoveryGeneration(e) !== null;
}
export function clearCuaProductHelperAgentEnvUnavailable(e) {
    let t = productHelperRecoveryStates.get(e);
    t && (t.pendingGeneration = null);
}
export async function waitForCuaHelperStartup(e, t = DEFAULT_HELPER_STARTUP_WAIT_MS) {
    let n;
    try {
        return await Promise.race([
            e,
            new Promise((r, o) => {
                n = setTimeout(() => {
                    o(new CuaHelperError("caller_timeout", `ZCode Computer Use is still starting after ${t}ms; retry the task shortly`));
                }, t);
            }),
        ]);
    }
    finally {
        n && clearTimeout(n);
    }
}
export function createCuaProductMcpServerResolver(e, t = {}) {
    let n = null, r = null, o = null, s = null, a = 0, c = Promise.resolve(), d = new Map(), l = new Set();
    function p() {
        if (o)
            return o.then((O) => O.handle);
        if (n)
            return n;
        let F = e.start().finally(() => {
            n === F && (n = null);
        });
        return ((n = F), F);
    }
    function u() {
        if (r)
            return r;
        let M = o, O = (async () => (M && (await M.catch(() => { })), (await restartCuaHelperPreservingTransport(e, () => markCuaProductHelperAgentEnvUnavailable(e))).handle))().finally(() => {
            r === O && (r = null);
        });
        return ((r = O), O);
    }
    function f() {
        if (o)
            return o;
        let M = r, O = (async () => (M && (await M.catch(() => { })), restartCuaHelperPreservingTransport(e, () => markCuaProductHelperAgentEnvUnavailable(e))))().finally(() => {
            o === O && (o = null);
        });
        return ((o = O), O);
    }
    function g() {
        return o ? o.then((M) => M.handle) : (r ?? n);
    }
    async function v() {
        (await u(), await D());
    }
    async function S() {
        (await f(), await D());
    }
    function k(M) {
        let O = M?.trim() || `anonymous-grant-${++a}`;
        if (l.has(O))
            return Promise.resolve();
        let L = d.get(O);
        if (L)
            return L;
        let q = c, ie = (async () => {
            if ((await q.catch(() => { }), await S(), l.add(O), l.size > 64)) {
                let X = l.values().next().value;
                X && l.delete(X);
            }
        })().finally(() => {
            d.get(O) === ie && d.delete(O);
        });
        return (d.set(O, ie), (c = ie.catch(() => { })), ie);
    }
    function C() {
        let M = e.running, F = e.socketPath, O = e.pluginAuthority;
        return !M || !F || !O
            ? null
            : {
                socketPath: F,
                pluginAuthority: O,
            };
    }
    function A(M) {
        let F = C();
        return F !== null && (F.socketPath !== M.socketPath || F.pluginAuthority !== M.pluginAuthority);
    }
    async function D() {
        for (;;) {
            if (!s) {
                if (!hasCuaProductHelperAgentEnvUnavailable(e))
                    return;
                s = (async () => {
                    for (;;) {
                        let M = g();
                        if (M) {
                            await waitForCuaHelperStartup(M);
                            continue;
                        }
                        let F = pendingCuaProductHelperRecoveryGeneration(e);
                        if (F === null)
                            return;
                        C() && commitCuaProductHelperRecoveryGeneration(e, F);
                        return;
                    }
                })().finally(() => {
                    s = null;
                });
            }
            if ((await s, !hasCuaProductHelperAgentEnvUnavailable(e)))
                return;
        }
    }
    async function U() {
        for (;;) {
            let M = g();
            if (M) {
                try {
                    await waitForCuaHelperStartup(M);
                }
                catch (O) {
                    throw (hasCuaProductHelperAgentEnvUnavailable(e) || markCuaProductHelperAgentEnvUnavailable(e), O);
                }
                continue;
            }
            if ((await D(), g() || hasCuaProductHelperAgentEnvUnavailable(e)))
                continue;
            let F = C();
            if (F)
                return F;
            throw (markCuaProductHelperAgentEnvUnavailable(e),
                new CuaHelperError("launch_failed", "ZCode Computer Use lifecycle completed without a live broker credential tuple"));
        }
    }
    async function j() {
        let M = C();
        if (!g() && M)
            try {
                await e.checkHealth(1e3);
            }
            catch {
                if (t.hasActiveTurn?.())
                    throw new CuaHelperError("restart_deferred_active_turn", "cua helper is unhealthy but an agent turn is active; deferring restart to the next request boundary");
                !g() && !A(M) && u();
            }
        else
            !g() && !M && p();
        return U();
    }
    async function W(M) {
        let F = M?.filter(isPotentialZCodeCuaAgentMcpServer);
        if (!M || !F?.length) {
            if (!e.running)
                return M;
            try {
                await j();
            }
            catch { }
            return M;
        }
        let O = e.pluginAuthority ?? void 0;
        if (!F.some((Y) => isOfficialZCodeCuaPluginCandidate(Y) && isAuthorizedOfficialZCodeCuaPluginServer(Y, O)))
            return M.filter((Y) => !isPotentialZCodeCuaAgentMcpServer(Y));
        let L;
        try {
            L = await j();
        }
        catch {
            return (hasCuaProductHelperAgentEnvUnavailable(e) || markCuaProductHelperAgentEnvUnavailable(e), M.filter((Y) => !isPotentialZCodeCuaAgentMcpServer(Y)));
        }
        let q = M.filter((Y) => !isPotentialZCodeCuaAgentMcpServer(Y) || isAuthorizedOfficialZCodeCuaPluginServer(Y, L.pluginAuthority));
        return injectPermissionBrokerAgentMcpServers(q, L);
    }
    return {
        async resolveMcpServers(M) {
            let F = await W(M);
            return omitUnbrokeredZCodeCuaAgentMcpServers(F);
        },
        async restart() {
            await v();
        },
        async restartAfterPermissionGrant(M) {
            await k(M);
        },
        async reconcileRecoveredHelper() {
            g() || (hasCuaProductHelperAgentEnvUnavailable(e) && C() && (await D()));
        },
    };
}
// CuaProductHelperWorkspaceRegistry（原 Vh）已按死面退役（用户终裁）：
// 官方 0.6.3/0.6.5 切片与 3.18.2 host out/host/index.js 均无该类（targetsByWorkspaceKey/
// pruneDisabled 双键零命中，3.18.2 同位能力为纯配置判定的 isCuaEnabledForContext，字节
// 2106059）；3.11.2（/Applications/ZCode_副本.app asar 字节 957172）虽存在但多出 revision+
// recycleUntilStable 两成员且官方随后删除；本仓源码零消费者。时间线见 specs/drora-divergence-ledger.md。
export var CuaHelperLifecycleManager = class {
    static { }
    stopInstance;
    current;
    retiring;
    terminal = !1;
    transitionTail = Promise.resolve();
    disposePromise;
    constructor(t) {
        this.stopInstance = t;
    }
    get disposed() {
        return this.terminal;
    }
    isCurrent(t) {
        return !this.terminal && this.current === t;
    }
    peek() {
        return this.terminal ? void 0 : this.current;
    }
    acquire(t) {
        return this.enqueue(async () => {
            if (!this.terminal && (await this.finishRetiringInstance(), !this.terminal)) {
                if (!t.isAdmitted()) {
                    await this.stopCurrentIfNeeded(t.shouldRetainCurrent);
                    return;
                }
                return (this.current || (this.current = t.create()), this.current);
            }
        });
    }
    reconcile(t) {
        return this.enqueue(async () => {
            this.terminal ||
                (await this.finishRetiringInstance(),
                    !this.terminal && (await this.stopCurrentIfNeeded(t)));
        });
    }
    dispose() {
        return this.disposePromise
            ? this.disposePromise
            : ((this.terminal = !0),
                (this.disposePromise = this.enqueue(async () => {
                    let t = this.current, n = this.retiring;
                    ((this.current = void 0), (this.retiring = void 0));
                    let r = [n, t].filter((s, a, c) => s !== void 0 && c.indexOf(s) === a), o = [];
                    for (let s of r)
                        try {
                            await this.stopInstance(s);
                        }
                        catch (a) {
                            o.push(a);
                        }
                    if (o.length === 1)
                        throw o[0];
                    if (o.length > 1)
                        throw new AggregateError(o, "Failed to stop Computer Use Helper instances");
                })),
                this.disposePromise);
    }
    async stopCurrentIfNeeded(t) {
        let n = this.current;
        !n ||
            t(n) ||
            ((this.current = void 0), (this.retiring = n), await this.finishRetiringInstance());
    }
    async finishRetiringInstance() {
        let t = this.retiring;
        t && (await this.stopInstance(t), this.retiring === t && (this.retiring = void 0));
    }
    enqueue(t) {
        let n = this.transitionTail.then(t, t);
        return ((this.transitionTail = n.then(() => { }, () => { })),
            n);
    }
};
export var ZCODE_PROJECT_CONFIG_FILES = ["zcode.json", Tb(".zcode", "config.json")], GIT_WORKTREE_MARKER = ".git";
export function discoverZCodeProjectConfigPaths(e) {
    let t = Xse(e ?? process.cwd());
    return getProjectConfigDirectories(t).flatMap((n) => ZCODE_PROJECT_CONFIG_FILES.map((r) => Tb(n, r)).filter((r) => e$(r)));
}
export function resolveOfficialCuaPluginEnablement(e) {
    return resolveOfficialCuaPluginEnablementState(e).enabled;
}
resolveOfficialCuaPluginEnablement;
export function resolveOfficialCuaPluginEnablementState(e) {
    let t = !0, n = !0, r = !1, o = !1, s = [
        ...(e.userConfigPath ? [e.userConfigPath] : []),
        ...discoverZCodeProjectConfigPaths(e.workingDirectory),
        ...(e.projectConfigPath ? [e.projectConfigPath] : []),
    ];
    for (let a of s) {
        let c = readJsonObject(a);
        if (c) {
            if (hasOwn(c, "features")) {
                let d = readObject(c.features);
                d ? hasOwn(d, "mcp") && (t = d.mcp === !0) : (t = !1);
            }
            if (hasOwn(c, "plugins")) {
                let d = readObject(c.plugins);
                if (!d) {
                    ((n = !1), (r = !1), (o = !0));
                    continue;
                }
                if ((hasOwn(d, "enabled") && (n = d.enabled === !0), hasOwn(d, "enabledPlugins"))) {
                    let l = readObject(d.enabledPlugins);
                    l ? hasOwn(l, e.pluginId) && ((r = l[e.pluginId] === !0), (o = !0)) : ((r = !1), (o = !0));
                }
            }
        }
    }
    return {
        configured: o,
        enabled: t && n && r,
    };
}
export function getProjectConfigDirectories(e) {
    let t = [], n = e;
    for (;;) {
        if ((t.push(n), hasWorktreeMarker(n)))
            return t.reverse();
        let r = Yse(n);
        if (r === n)
            break;
        n = r;
    }
    return [e];
}
export function hasWorktreeMarker(e) {
    let t = Tb(e, GIT_WORKTREE_MARKER);
    try {
        if (!e$(t))
            return !1;
        let n = Jse(t);
        return n.isDirectory() || n.isFile();
    }
    catch {
        return !1;
    }
}
export function readJsonObject(e) {
    try {
        return readObject(JSON.parse(Vse(e, "utf8")));
    }
    catch {
        return;
    }
}
export function readObject(e) {
    return typeof e == "object" && e !== null && !Array.isArray(e) ? e : void 0;
}
export function hasOwn(e, t) {
    return Object.prototype.hasOwnProperty.call(e, t);
}
