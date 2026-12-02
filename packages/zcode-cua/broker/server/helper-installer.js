// oxlint-disable-file
// 发行 bundle 还原稿（官方 4.0.0 R3 宿主段；声明名已按 i(fn,"原名") 注解恢复，specs/cua-engine-alignment.md §四.4）。
// oxlint-disable-file
import { z } from "zod";
import { isAbsolute as dse, join as AW, relative as lse } from "node:path";
import { lstatSync as TW, readdirSync as sse, readlinkSync as ase, realpathSync as RW, statSync as cse } from "node:fs";
import { isWindowsNamedPipePath } from "../socket-path.js";
import { ensureCuaHelperInstalledUnderLease } from "./helperInstaller.js";
import { HEADER_READ_BYTES } from "./machoArchs.js";
import { normalizeZCodeEnv } from "../../vendor-shared/env.js";
import { ZCODE_VERSION } from "../../vendor-shared/version.js";
import { INTRANET_ASSET_SERVICE_PORT, resolveIntranetMachineHost } from "../../vendor-shared/intranetDefaults.js";
export var HELPER_LOG_RETENTION_DAYS = 7;
export var WINDOWS_DEV_CONTROL_PROTOCOL = "zcode-cua-windows-dev/v1";
export var P6e = z.object({
    platform: z.literal("win32"),
    socketPath: z.string().refine((e) => isWindowsNamedPipePath(e) && e.length > 9),
    parentPid: z.coerce.number().int().positive(),
});
// 版本回落随官方 4.0.0（R3 `var gm="4.0.0"` 即编译期 __ZCODE_VERSION__；本仓同走 vendor-shared/version）。
// 此前钉在 3.17.2（2026-11-10 R7.2），桌面链被 embedded 身份 env 盖住、CLI standalone 无注入时仍回落旧值。
export var HELPER_RUNTIME_VERSION = ZCODE_VERSION;
export var aie = normalizeZCodeEnv("production");
var pb = resolveIntranetMachineHost(), mW = `http://${pb}:${INTRANET_ASSET_SERVICE_PORT}/zcode`, die = `${mW}/deps`;
ensureCuaHelperInstalledUnderLease;
export function statSignature(e) {
    let t = cse(e, {
        bigint: !0,
    });
    return `${t.dev}:${t.ino}:${t.mode}:${t.ctimeNs}:${t.size}`;
}
export function lstatSignature(e) {
    let t = TW(e, {
        bigint: !0,
    });
    return `${t.dev}:${t.ino}:${t.mode}:${t.ctimeNs}:${t.size}`;
}
export function captureCuaHelperBundleAttestation(e) {
    let t = AW(e, "Contents"), n = RW(t), r = [
        {
            absolutePath: t,
            relativePath: "Contents",
        },
    ], o = [`app:${statSignature(e)}`];
    for (; r.length > 0;) {
        if (o.length >= HEADER_READ_BYTES)
            throw new Error(`ZCode Computer Use bundle exceeds ${HEADER_READ_BYTES} attestation entries`);
        let s = r.shift(), a = TW(s.absolutePath, {
            bigint: !0,
        });
        if (a.isSymbolicLink()) {
            let c = ase(s.absolutePath), d = RW(s.absolutePath), l = lse(n, d);
            if (l === ".." || l.startsWith(`..${process.platform === "win32" ? "\\" : "/"}`) || dse(l))
                throw new Error(`ZCode Computer Use contains an out-of-bundle symlink: ${s.relativePath} -> ${c}`);
            o.push(`${s.relativePath}:symlink:${lstatSignature(s.absolutePath)}:${c}:${statSignature(s.absolutePath)}`);
            continue;
        }
        if ((o.push(`${s.relativePath}:${statSignature(s.absolutePath)}`), !!a.isDirectory()))
            for (let c of sse(s.absolutePath).sort())
                r.push({
                    absolutePath: AW(s.absolutePath, c),
                    relativePath: `${s.relativePath}/${c}`,
                });
    }
    return o.join("|");
}
export function assertCuaHelperBundleAttestationUnchanged(e, t) {
    let n;
    try {
        n = captureCuaHelperBundleAttestation(e);
    }
    catch (r) {
        throw new Error(`ZCode Computer Use changed or became unreadable after verification: ${r instanceof Error ? r.message : String(r)}`);
    }
    if (n !== t)
        throw new Error("ZCode Computer Use changed after signature verification");
}
export var HOST_RESERVATION_FILENAME = ".host-reservation", CUA_PIP_NO_ACTIVE_SESSION_PENDING = ".pending", CUA_HEALTH_POLL_MS = 100;
