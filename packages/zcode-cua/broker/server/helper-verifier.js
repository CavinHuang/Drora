// oxlint-disable-file
// 还原草稿：仅供继续手工重建参考，不参与编译
import { dn } from "./region-constants.js";
import { existsSync } from "node:fs";
import { join as Hz } from "node:path";
import { CuaHelperError } from "../client.js";
import { Hr } from "./trust-policy.js";
import { hz, xt } from "./helper-launcher.js";
// 还原草稿（块级切分，待手工修正导入与类型）
export function $z(e) {
    for (let t of e)
        if (t && existsSync(t))
            return t;
    return null;
}
$z;
export var coe = "dev.zcode.app", doe = "dev.zcode.app.preview", bKe = Object.freeze([coe, doe]);
export var Oh = {
    readBundleInfo: uoe,
    readExecutableArchs: hz,
    verifyCodeSignature: poe,
    inspectCodesignDetails: foe,
    assessGatekeeper: moe,
};
export async function Dh(e, t, n, r = {}) {
    let o = await n.readBundleInfo(e);
    if (o.bundleId !== t.expectedBundleId)
        throw new CuaHelperError("verification_failed", `${xt} bundle id ${o.bundleId ?? "<missing>"} does not match ${t.expectedBundleId}`);
    let s = t.source.kind === "bundled" ? void 0 : t.version;
    if (!goe(o, s))
        throw new CuaHelperError("verification_failed", hoe(o, t.version));
    if (t.expectedBuildId && o.buildId !== t.expectedBuildId)
        throw new CuaHelperError("verification_failed", `${xt} build id ${o.buildId ?? "<missing>"} does not match ${t.expectedBuildId}`);
    if (!o.executableName)
        throw new CuaHelperError("verification_failed", `${xt} Info.plist is missing CFBundleExecutable`);
    let a = Hz(e, "Contents", "MacOS", o.executableName), c = await n.readExecutableArchs(a);
    if (!c.includes(t.arch))
        throw new CuaHelperError("verification_failed", `${xt} executable archs [${c.join(", ") || "<none>"}] do not include ${t.arch}`);
    if (t.allowUnsignedLocalDev) {
        let l = await loe(e, n);
        return {
            bundleInfo: o,
            codesign: l,
            releaseEligible: !1,
            mode: "local_dev_unsigned",
        };
    }
    await n.verifyCodeSignature(e);
    let d = await n.inspectCodesignDetails(e);
    if (d.adHoc || !d.teamIdentifier)
        throw new CuaHelperError("verification_failed", `${xt} is not signed with a stable Apple TeamIdentifier`);
    if (!t.expectedTeamIdentifier)
        throw new CuaHelperError("verification_failed", `${xt} release verification requires a pinned Apple TeamIdentifier; refusing to trust an unpinned signing team as the TCC owner`);
    if (d.teamIdentifier !== t.expectedTeamIdentifier)
        throw new CuaHelperError("verification_failed", `${xt} TeamIdentifier ${d.teamIdentifier} does not match ${t.expectedTeamIdentifier}`);
    if (!r.skipGatekeeperAssessment)
        await n.assessGatekeeper(e);
    return {
        bundleInfo: o,
        codesign: d,
        releaseEligible: !0,
        mode: "release",
    };
}
export async function loe(e, t) {
    try {
        return await t.inspectCodesignDetails(e);
    }
    catch {
        return null;
    }
}
export async function uoe(e) {
    let t = Hz(e, "Contents", "Info.plist"), { stdout: n } = await Hr(dn.plist, ["-convert", "json", "-o", "-", t]), r = JSON.parse(n);
    return {
        bundleId: Hu(r.CFBundleIdentifier),
        version: Hu(r.CFBundleShortVersionString),
        buildVersion: Hu(r.CFBundleVersion),
        executableName: Hu(r.CFBundleExecutable),
        buildId: Hu(r.ZCodeCUAHelperBuildId),
    };
}
export async function poe(e) {
    await Hr(dn.codesign, ["--verify", "--deep", "--strict", e]);
}
export async function foe(e) {
    // 还原修复：rawOutput 拼接官方为单换行 `${stdout}\n${stderr}`，还原稿误写成
    // 双换行；TeamIdentifier/Authority/adHoc 正则均行锚定故行为等价，但返回字段
    // 内容与官方不一致。证据：upstream/zcode-cua-0.6.5.index.js:7371-7377
    // （"const rawOutput" 行字节偏移 286423，od 确认二者之间恰一个 \n）。
    let { stdout: t, stderr: n } = await Hr(dn.codesign, ["-dv", "--verbose=4", e]), r = `${t}
${n}`, o = r.match(/^TeamIdentifier=(.+)$/mu)?.[1]?.trim() || null, s = [...r.matchAll(/^Authority=(.+)$/gmu)].map((a) => a[1]?.trim()).filter((a) => !!a);
    return {
        teamIdentifier: o === "not set" ? null : o,
        authorities: s,
        rawOutput: r,
        adHoc: /^Signature=adhoc$/mu.test(r),
    };
}
export async function moe(e) {
    // 还原修复：官方 defaultAssessGatekeeper 在 /usr/bin/syspolicy_check 存在时优先
    // 运行 `syspolicy_check distribution <app>` 后直接返回，仅不存在时才回落
    // `spctl -a -vv -t exec`；此前还原稿恒走 spctl，属还原缺分支。
    // 证据：upstream/zcode-cua-0.6.5.index.js:7387-7402（0.6.3:8092-8096 同构）。
    if (existsSync(dn.syspolicyCheck)) {
        await Hr(dn.syspolicyCheck, ["distribution", e]);
        return;
    }
    await Hr(dn.spctl, ["-a", "-vv", "-t", "exec", e]);
}
export function goe(e, t) {
    return t === void 0 ? !0 : e.version === t && e.buildVersion === t;
}
export function hoe(e, t) {
    let n = e.version ?? "<missing>", r = e.buildVersion ?? "<missing>";
    return `${xt} version mismatch: expected short/build ${t}, got short ${n}, build ${r}`;
}
export function Hu(e) {
    return typeof e == "string" && e.trim() ? e.trim() : null;
}
// 还原修复：官方 0.6.5 已将该阶段表改名为 UNPORTED_NORMALIZATION_STAGES，六项
// 全部改为 kebab-case 且末项改为 "flatten-links-into-text"；此前还原稿停留在
// 0.6.3 的 UNPORTED_CODEX_STAGES camelCase 形态（末项 flattenLinksIntoMarkdownText），
// 属跨版本还原滞后。证据：upstream/zcode-cua-0.6.5.index.js:44558-44564
// （0.6.3:36881-36888 为旧 camelCase 形态）。
export var jKe = Object.freeze([
    "associate-title-elements",
    "flatten-into-selectable-ancestor",
    "prune-empty-disabled-elements",
    "merge-single-item-groups",
    "flatten-repetitive-static-text",
    "flatten-links-into-text",
]);
export var koe = new Set(["textfield", "textarea", "searchfield", "securefield", "combobox"]), S1e = new Set([...koe, "slider", "stepper"]);
// 还原修复：官方 0.6.5 的键和弦白名单在 "command" 后直连 "shift"，并无
// meta/super/win 三键；此前还原稿把 0.6.3 旧集（:32525-32540，彼时还含
// escape/cmd/opt/option/control）的这三键混入 0.6.5 形态，形成两代混合，
// 会放行官方拒绝的和弦。meta/super/win 仅作为别名经 KEY_CHORD_ALIASES
// 归一到 "command"（官方 0.6.5 注释：mac native 白名单只认 command，
// win/meta/super 在 mac 是死 token），不进白名单本集。
// 证据：upstream/zcode-cua-0.6.5.index.js:44574-44610。
export var cqe = new Set([
    ..."abcdefghijklmnopqrstuvwxyz0123456789".split(""),
    "=",
    "*",
    "-",
    "]",
    "[",
    "'",
    ";",
    "\\",
    ",",
    "/",
    ".",
    "`",
    "enter",
    "tab",
    "space",
    "backspace",
    "delete",
    "esc",
    "command",
    "shift",
    "capslock",
    "alt",
    "ctrl",
    "help",
    "home",
    "pageup",
    "forwarddelete",
    "end",
    "pagedown",
    "left",
    "right",
    "down",
    "up",
    ...Array.from({
        length: 16,
    }, (e, t) => `f${t + 1}`),
]);
export function nb(e, t) {
    let n = e.width / t.bounds.width, r = e.height / t.bounds.height;
    return !Number.isFinite(n) || !Number.isFinite(r) || n < 0.75 || n > 4.5 || r < 0.75 || r > 4.5
        ? !1
        : Math.max(n, r) / Math.min(n, r) <= 1.35;
}
export function tb(e) {
    return Number.isSafeInteger(e) && e > 0;
}
export function rb(e, t) {
    if (!e ||
        e.width !== t.width ||
        e.height !== t.height ||
        !tb(e.sampleWidth) ||
        e.sampleWidth > 64 ||
        !tb(e.sampleHeight) ||
        e.sampleHeight > 64 ||
        !tb(e.sampledPixelCount) ||
        e.sampledPixelCount > 4096 ||
        e.sampledPixelCount !== e.sampleWidth * e.sampleHeight ||
        !Number.isSafeInteger(e.visiblePixelCount) ||
        e.visiblePixelCount < 0 ||
        e.visiblePixelCount > e.sampledPixelCount ||
        !Number.isSafeInteger(e.distinctColorBucketCount) ||
        e.distinctColorBucketCount < 0 ||
        e.distinctColorBucketCount > e.visiblePixelCount ||
        !Number.isSafeInteger(e.dominantColorPixelCount) ||
        e.dominantColorPixelCount < 0 ||
        e.dominantColorPixelCount > e.visiblePixelCount ||
        !Number.isSafeInteger(e.maxChannelRange) ||
        e.maxChannelRange < 0 ||
        e.maxChannelRange > 255)
        return !1;
    let n = Math.max(4, Math.ceil(e.sampledPixelCount * 0.005)), r = Math.max(3, Math.ceil(e.sampledPixelCount * 0.0025));
    return (e.visiblePixelCount >= n &&
        e.distinctColorBucketCount >= 3 &&
        e.visiblePixelCount - e.dominantColorPixelCount >= r &&
        e.maxChannelRange >= 24);
}
export var qz = 3;
export var Roe = 96, Aoe = 64;
export function Gz(e, t) {
    return Number.isFinite(e) && e >= t && e <= 32768;
}
export function Eoe(e) {
    return (Array.isArray(e) &&
        e.length === 4 &&
        e.every((t) => typeof t == "number" && Number.isFinite(t)) &&
        Gz(e[2], Roe) &&
        Gz(e[3], Aoe));
}
export function Vz(e) {
    if (e?.ok !== !0 ||
        e.status !== "granted" ||
        e.probed !== !0 ||
        e.evidence !== "foreign_window" ||
        e.content_evidence !== "decoded_visible_non_uniform" ||
        !Number.isSafeInteger(e.probe_pid) ||
        e.probe_pid <= 0 ||
        !Number.isSafeInteger(e.target_window_id) ||
        e.target_window_id <= 0 ||
        !Number.isSafeInteger(e.target_owner_pid) ||
        e.target_owner_pid <= 0 ||
        e.target_owner_pid === e.probe_pid ||
        e.target_on_screen !== !0 ||
        !Eoe(e.target_bounds) ||
        !Number.isSafeInteger(e.png_width) ||
        e.png_width <= 0 ||
        !Number.isSafeInteger(e.png_height) ||
        e.png_height <= 0 ||
        !Number.isSafeInteger(e.candidate_count) ||
        e.candidate_count <= 0 ||
        !Number.isSafeInteger(e.attempted_window_count) ||
        e.attempted_window_count <= 0 ||
        e.attempted_window_count > qz ||
        e.attempted_window_count > e.candidate_count ||
        !Number.isSafeInteger(e.sample_width) ||
        e.sample_width <= 0 ||
        !Number.isSafeInteger(e.sample_height) ||
        e.sample_height <= 0 ||
        !Number.isSafeInteger(e.sampled_pixel_count) ||
        !Number.isSafeInteger(e.visible_pixel_count) ||
        !Number.isSafeInteger(e.distinct_color_bucket_count) ||
        !Number.isSafeInteger(e.dominant_color_pixel_count) ||
        !Number.isSafeInteger(e.max_channel_range) ||
        typeof e.byte_length != "number" ||
        e.byte_length <= 0)
        return !1;
    let t = {
        width: e.png_width,
        height: e.png_height,
    }, n = {
        windowId: e.target_window_id,
        ownerPid: e.target_owner_pid,
        ownerBundleId: null,
        ownerName: null,
        ownerActive: !1,
        title: null,
        bounds: {
            x: e.target_bounds[0],
            y: e.target_bounds[1],
            width: e.target_bounds[2],
            height: e.target_bounds[3],
        },
        onScreen: !0,
    };
    return (nb(t, n) &&
        rb({
            width: t.width,
            height: t.height,
            sampleWidth: e.sample_width,
            sampleHeight: e.sample_height,
            sampledPixelCount: e.sampled_pixel_count,
            visiblePixelCount: e.visible_pixel_count,
            distinctColorBucketCount: e.distinct_color_bucket_count,
            dominantColorPixelCount: e.dominant_color_pixel_count,
            maxChannelRange: e.max_channel_range,
        }, t));
}
