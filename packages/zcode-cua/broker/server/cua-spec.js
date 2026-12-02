// oxlint-disable-file
// 发行 bundle 还原稿（结构级）（本文件已随包编译进 broker/server dist，且被 protocol.js 引用——
// 「不参与编译」的旧注释与事实不符，勿据此跳过审查）
export var NOOP_LOGGER = {
    debug: () => { },
    info: () => { },
    warn: () => { },
    error: () => { },
};
export var BROKER_METHODS = [
    "broker_info",
    "controller_status",
    "controller_takeover",
    "controller_stop",
    "request_access",
    "permission_status",
    "input_permission_status",
    "screen_capture_status",
    "screen_capture_probe",
    "supports_accessibility",
    "list_applications",
    "application_info",
    "list_windows",
    "capture_app",
    "element_at_point",
    "read_element",
    "click",
    "scroll",
    "drag",
    "type_text",
    "type_text_to_app",
    "press_key",
    "press_key_to_app",
    "hold_key",
    "hold_key_to_app",
    "cancel_input_holds",
    "element_press",
    "element_show_menu",
    "element_focus",
    "element_set_value",
    "element_perform_action",
    "element_select_text",
    // 还原自发行 bundle（官方 3.17.2 / 0.6.5）：BROKER_METHODS 42→43 的唯一增量
    // （zcode-cua-0.6.5.index.js；官方 SEA offset 85184509）。
    "element_scroll",
    "paste",
    "prevent_activation",
    "reenable_activation",
    "is_focus_steal_prevented",
    "pip_start",
    "pip_stop",
    "pip_is_running",
    "pip_clear_dismissed",
    "pip_session_handshake",
    "pip_session_event",
], BROKER_METHOD_SET = new Set(BROKER_METHODS);
export var MAX_BROKER_FRAME_BYTES = 16 * 1024 * 1024;
export var BROKER_CONNECT_TIMEOUT_MS = 8e3;
export var ZCODE_PLUGIN_ID_ENV = "ZCODE_PLUGIN_ID", OFFICIAL_CUA_PLUGIN_ID = "computer-use@zcode-plugins-official", CUA_PLUGIN_AUTHORITY_ENV = "ZCODE_CUA_PLUGIN_AUTHORITY", CUA_MCP_SERVER_NAME = "computer-use", OFFICIAL_CUA_PLUGIN_MCP_NAME = "plugin:computer-use:computer-use";
export function zcodeCuaArgLeaf(e) {
    return (e
        .replace(/[\\/]+$/, "")
        .split(/[\\/]/)
        .pop() ?? e);
}
export function matchesZCodeCuaSpec(e) {
    let t = e.replace(/_/g, "-");
    return (t === "zcode-cua" ||
        t.startsWith("zcode-cua[") ||
        t.startsWith("zcode-cua@") ||
        t.startsWith("zcode-cua==") ||
        t.startsWith("zcode-cua."));
}
export function hasZCodeCuaPackageBoundary(e) {
    return (e === "zcode-cua" ||
        e.startsWith("zcode-cua[") ||
        e.startsWith("zcode-cua@") ||
        e.startsWith("zcode-cua==") ||
        e.startsWith("zcode-cua."));
}
export function matchesZCodeCuaSpecBroad(e) {
    let t = e.toLowerCase().replace(/_/g, "-");
    if (hasZCodeCuaPackageBoundary(t))
        return !0;
    let n = t.replace(/([a-z0-9])\.(?=[a-z0-9])/g, "$1-");
    return hasZCodeCuaPackageBoundary(n);
}
export function isZCodeCuaMcpServerName(e, t) {
    let n = e.trim().toLowerCase();
    return n === CUA_MCP_SERVER_NAME ? !0 : n === OFFICIAL_CUA_PLUGIN_MCP_NAME && t?.trim().toLowerCase() === OFFICIAL_CUA_PLUGIN_ID;
}
export function isZCodeCuaMcpCommand(e) {
    return matchesZCodeCuaSpec(e) || matchesZCodeCuaSpec(zcodeCuaArgLeaf(e));
}
export function isZCodeCuaMcpPackageArg(e) {
    return matchesZCodeCuaSpec(e) || matchesZCodeCuaSpec(zcodeCuaArgLeaf(e));
}
export function resolvesToZCodeCuaPackage(e) {
    let t = [], n = (r) => {
        if (!r)
            return;
        t.push(r);
        let o = zcodeCuaArgLeaf(r);
        o !== r && t.push(o);
    };
    if ((n(e.command), e.args))
        for (let r of e.args)
            n(r);
    return (n(e.packageSpec), t.some(matchesZCodeCuaSpecBroad));
}
