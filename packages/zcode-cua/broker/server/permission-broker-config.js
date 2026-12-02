// oxlint-disable-file
// 还原草稿：仅供继续手工重建参考，不参与编译
import { resolveZCodeCuaBrokerRefreshMarkerPath } from "./refresh-marker.js";
import { OFFICIAL_CUA_PLUGIN_MCP_NAME, isZCodeCuaMcpCommand, ZCODE_PLUGIN_ID_ENV, OFFICIAL_CUA_PLUGIN_ID, CUA_PLUGIN_AUTHORITY_ENV, isZCodeCuaMcpServerName, resolvesToZCodeCuaPackage, isZCodeCuaMcpPackageArg } from "./cua-spec.js";
import { BROKER_SOCKET_ENV } from "../socket-path.js";
import { ZCODE_CUA_BROKER_REFRESH_MARKER_ENV_KEY } from "../shared/cua-env.js";
// 还原草稿（块级切分，待手工修正导入与类型）
export var PERMISSION_BROKER_SOCKET_FLAG = "--permission-broker-socket", ZCODE_CUA_PACKAGE_SPEC_ENV = "ZCODE_CUA_PACKAGE_SPEC";
export function optionArgsBeforeTerminator(e) {
    let t = e.indexOf("--");
    return t === -1 ? e : e.slice(0, t);
}
export function hasSeparateOptionValue(e) {
    return e !== void 0 && e !== "--" && !e.startsWith("--");
}
export function injectPermissionBrokerConfig(e, t) {
    if (!t.socketPath || t.socketPath.trim().length === 0)
        throw new Error("injectPermissionBrokerConfig requires a non-empty socketPath");
    let n = [...(e.args ?? [])];
    upsertFlag(n, PERMISSION_BROKER_SOCKET_FLAG, t.socketPath);
    let r = resolveZCodeCuaBrokerRefreshMarkerPath(t.socketPath);
    return {
        ...e,
        args: n,
        env: {
            ...e.env,
            [BROKER_SOCKET_ENV]: t.socketPath,
            [ZCODE_CUA_BROKER_REFRESH_MARKER_ENV_KEY]: r,
        },
    };
}
export function upsertFlag(e, t, n) {
    let r = e.indexOf("--"), o = optionArgsBeforeTerminator(e), s = r === -1 ? [] : e.slice(r), a = [];
    for (let c = 0; c < o.length; c += 1) {
        if (o[c] === t) {
            hasSeparateOptionValue(o[c + 1]) && (c += 1);
            continue;
        }
        o[c]?.startsWith(`${t}=`) || a.push(o[c]);
    }
    e.splice(0, e.length, ...a, t, n, ...s);
}
export function injectPermissionBrokerAgentMcpServers(e, t) {
    if (!e || e.length === 0 || !t.pluginAuthority?.trim())
        return e;
    let n = e.map((r) => injectPermissionBrokerAgentMcpServer(r, t));
    return n.some((r, o) => r !== e[o]) ? n : e;
}
export function injectPermissionBrokerAgentMcpServer(e, t) {
    if (!isAuthorizedOfficialZCodeCuaPluginServer(e, t.pluginAuthority))
        return e;
    if (!t.socketPath || t.socketPath.trim().length === 0)
        throw new Error("injectPermissionBrokerAgentMcpServers requires a non-empty socketPath");
    let n = normalizeAgentMcpArgs(e.args);
    upsertFlag(n, PERMISSION_BROKER_SOCKET_FLAG, t.socketPath);
    let r = resolveZCodeCuaBrokerRefreshMarkerPath(t.socketPath), o = upsertEnv(normalizeAgentMcpEnv(e.env), BROKER_SOCKET_ENV, t.socketPath);
    return ((o = upsertEnv(o, ZCODE_CUA_BROKER_REFRESH_MARKER_ENV_KEY, r)),
        {
            ...e,
            args: n,
            env: o,
        });
}
export function asCommandServer(e) {
    return typeof e != "object" || e === null || !("command" in e) || typeof e.command != "string"
        ? null
        : e;
}
asCommandServer;
export function isPotentialZCodeCuaAgentMcpServer(e) {
    let t = asCommandServer(e);
    if (!t)
        return !1;
    let n = "name" in e && typeof e.name == "string" ? e.name : "";
    if (n.trim().toLowerCase().startsWith("plugin:")) {
        let o = normalizeAgentMcpEnv(t.env), s = o.find((c) => c.name === ZCODE_PLUGIN_ID_ENV)?.value;
        if (isZCodeCuaMcpServerName(n, s))
            return !0;
        let a = o.find((c) => c.name === ZCODE_CUA_PACKAGE_SPEC_ENV)?.value;
        if (a && isZCodeCuaMcpPackageArg(a))
            return !0;
    }
    else if (n && isZCodeCuaMcpServerName(n))
        return !0;
    return isZCodeCuaMcpCommand(t.command) ? !0 : normalizeAgentMcpArgs(t.args).some(isZCodeCuaMcpPackageArg);
}
export function isOfficialZCodeCuaPluginCandidate(e) {
    let t = asCommandServer(e);
    return !t || ("name" in e && typeof e.name == "string" ? e.name : "").trim().toLowerCase() !== OFFICIAL_CUA_PLUGIN_MCP_NAME
        ? !1
        : normalizeAgentMcpEnv(t.env)
            .find((r) => r.name === ZCODE_PLUGIN_ID_ENV)
            ?.value.trim()
            .toLowerCase() === OFFICIAL_CUA_PLUGIN_ID;
}
export function isAuthorizedOfficialZCodeCuaPluginServer(e, t) {
    let n = t?.trim();
    return !n || !isOfficialZCodeCuaPluginCandidate(e) ? !1 : normalizeAgentMcpEnv(e.env).some((r) => r.name === CUA_PLUGIN_AUTHORITY_ENV && r.value === n);
}
export function omitUnbrokeredZCodeCuaAgentMcpServers(e) {
    if (!e || e.length === 0)
        return e;
    let t = e.filter((n) => !isUnbrokeredZCodeCuaAgentMcpServer(n));
    return t.length === e.length ? e : t;
}
export function isUnbrokeredZCodeCuaAgentMcpServer(e) {
    let t = asCommandServer(e);
    if (!t)
        return !1;
    let n = normalizeAgentMcpEnv(t.env), r = n.find((s) => s.name === ZCODE_CUA_PACKAGE_SPEC_ENV)?.value;
    return resolvesToZCodeCuaPackage({
        command: t.command,
        args: normalizeAgentMcpArgs(t.args),
        packageSpec: r,
    })
        ? !n.find((s) => s.name === BROKER_SOCKET_ENV)?.value?.trim()
        : !1;
}
export function normalizeAgentMcpArgs(e) {
    return Array.isArray(e) ? e.filter((t) => typeof t == "string") : [];
}
export function normalizeAgentMcpEnv(e) {
    return Array.isArray(e)
        ? e.filter((t) => typeof t == "object" &&
            t !== null &&
            typeof t.name == "string" &&
            typeof t.value == "string")
        : [];
}
export function upsertEnv(e, t, n) {
    let r = e
        .filter((o) => o.name !== t)
        .map((o) => ({
        ...o,
    }));
    return (r.push({
        name: t,
        value: n,
    }),
        r);
}
