// oxlint-disable-file
// 还原自发行 bundle 的 refresh-marker 模块（名称按原始语义恢复中，
// 混淆名别名保留供其他 server 模块渐进迁移）。
import { chmod as mre, rename as gre, rm as JU, writeFile as hre } from "node:fs/promises";
import { randomBytes as fre } from "node:crypto";
// 还原草稿（块级切分，待手工修正导入与类型）
// env 键与 Drora 注入/消费链统一为 DRORA_ 名（shared/runtimeEnv 捕获、mcp-config 注入、
// node-repl-host 读取全是 DRORA 名；原版为 ZCODE_ 名，45/46 轮发现的"同函数混血键"地雷
// 曾让本注入器的 marker 互斥静默失效）。
export function resolveZCodeCuaBrokerRefreshMarkerPath(e) {
    let t = e.trim();
    if (!t)
        throw new Error("CUA broker refresh marker requires a non-empty socket path");
    return `${t}.permission-refresh.json`;
}
// 0.6.6 对齐（2026-11-21，官方 3.19.1 node-repl-host dist/mcp/server.js 引擎切段）：
// 官方 ZCODE_CUA_HELPER_BUILD_ID 钉扎由 "pipeline-326130-a2d1ba73"（3.17.2/0.6.5 切段
// :6943 同钉）改为 "pipeline-346289-60f20117"。历史注记（2026-11-10 R7.2）：326130 曾是
// 3.14.3 线钉扎，0.6.5 沿用；0.6.6 随引擎晋升换代到 346289 线。
export var DEFAULT_REFRESH_MARKER_DEADLINE_MS = 3e4, MAX_REFRESH_MARKER_DEADLINE_MS = 12e4, activeRefreshMarkers = new Map();
export function cuaBrokerRefreshMarkerPath(e) {
    return resolveZCodeCuaBrokerRefreshMarkerPath(e);
}
export async function publishCuaBrokerRefreshMarker(e, t = {}) {
    let n = t.now ?? Date.now, r = t.deadlineMs ?? DEFAULT_REFRESH_MARKER_DEADLINE_MS;
    if (!Number.isFinite(r) || r <= 0 || r > MAX_REFRESH_MARKER_DEADLINE_MS)
        throw new Error(`CUA broker refresh marker deadline must be within 1-${MAX_REFRESH_MARKER_DEADLINE_MS}ms, got ${r}`);
    let o = cuaBrokerRefreshMarkerPath(e);
    if (activeRefreshMarkers.has(o))
        throw new Error("CUA broker permission refresh is already active for this transport");
    let s = Symbol("cua-broker-refresh-marker");
    activeRefreshMarkers.set(o, {
        id: s,
    });
    let a = n(), c = a + r;
    if (!Number.isSafeInteger(a) || !Number.isSafeInteger(c) || c <= a)
        throw (activeRefreshMarkers.delete(o), new Error("CUA broker refresh marker clock produced an invalid deadline"));
    // marker 内容为紧凑单行 JSON（原版 parseMarker 全文 JSON.parse，容忍空白；
    // 曾还原为带空行双换行，与原版写入口径不一致）。
    let d = `${JSON.stringify({ schema: 1, kind: "permission_refresh", deadlineEpochMs: c })}\n`, l = `${o}.tmp-${process.pid}-${fre(8).toString("hex")}`;
    try {
        (await hre(l, d, {
            encoding: "utf8",
            flag: "wx",
            mode: 384,
        }),
            await mre(l, 384),
            await gre(l, o));
    }
    catch (u) {
        throw (await JU(l, {
            force: !0,
        }).catch(() => { }),
            activeRefreshMarkers.get(o)?.id === s && activeRefreshMarkers.delete(o),
            u);
    }
    return {
        path: o,
        deadlineEpochMs: c,
        complete: async () => {
            if (activeRefreshMarkers.get(o)?.id !== s)
                return;
            let f;
            for (let v = 0; v < 3; v += 1)
                try {
                    (await JU(o, {
                        force: !0,
                    }),
                        (f = void 0));
                    break;
                }
                catch (S) {
                    ((f = S), v < 2 && (await new Promise((k) => setTimeout(k, 10))));
                }
            if (f)
                throw f;
            activeRefreshMarkers.get(o)?.id === s && activeRefreshMarkers.delete(o);
        },
    };
}
