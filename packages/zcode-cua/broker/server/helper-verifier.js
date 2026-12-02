// oxlint-disable-file
import { existsSync } from "node:fs";
export function resolveHelperAppPath(e) {
    for (let t of e)
        if (t && existsSync(t))
            return t;
    return null;
}
export function pngDimensionsMatchWindow(e, t) {
    let n = e.width / t.bounds.width, r = e.height / t.bounds.height;
    return !Number.isFinite(n) || !Number.isFinite(r) || n < 0.75 || n > 4.5 || r < 0.75 || r > 4.5
        ? !1
        : Math.max(n, r) / Math.min(n, r) <= 1.35;
}
export function positiveSafeInteger(e) {
    return Number.isSafeInteger(e) && e > 0;
}
export function isDecodedNonPlaceholderPng(e, t) {
    if (!e ||
        e.width !== t.width ||
        e.height !== t.height ||
        !positiveSafeInteger(e.sampleWidth) ||
        e.sampleWidth > 64 ||
        !positiveSafeInteger(e.sampleHeight) ||
        e.sampleHeight > 64 ||
        !positiveSafeInteger(e.sampledPixelCount) ||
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
export var MAX_SCREEN_CAPTURE_PROBE_WINDOWS = 3;
export var MIN_SCREEN_CAPTURE_PROBE_WIDTH = 96, MIN_SCREEN_CAPTURE_PROBE_HEIGHT = 64;
export function validFiniteDimension(e, t) {
    return Number.isFinite(e) && e >= t && e <= 32768;
}
export function validTargetBounds(e) {
    return (Array.isArray(e) &&
        e.length === 4 &&
        e.every((t) => typeof t == "number" && Number.isFinite(t)) &&
        validFiniteDimension(e[2], MIN_SCREEN_CAPTURE_PROBE_WIDTH) &&
        validFiniteDimension(e[3], MIN_SCREEN_CAPTURE_PROBE_HEIGHT));
}
export function isForeignWindowScreenCaptureProbeSuccess(e) {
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
        !validTargetBounds(e.target_bounds) ||
        !Number.isSafeInteger(e.png_width) ||
        e.png_width <= 0 ||
        !Number.isSafeInteger(e.png_height) ||
        e.png_height <= 0 ||
        !Number.isSafeInteger(e.candidate_count) ||
        e.candidate_count <= 0 ||
        !Number.isSafeInteger(e.attempted_window_count) ||
        e.attempted_window_count <= 0 ||
        e.attempted_window_count > MAX_SCREEN_CAPTURE_PROBE_WINDOWS ||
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
    return (pngDimensionsMatchWindow(t, n) &&
        isDecodedNonPlaceholderPng({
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
