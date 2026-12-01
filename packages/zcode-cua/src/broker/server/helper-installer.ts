// oxlint-disable-file
// 发行 bundle 还原稿（结构级）：结构忠实于原编译产物，待语义化拆分。

// oxlint-disable-file -- 还原草稿：仅供继续手工重建参考，不参与编译
import { z } from "zod";




import { isAbsolute as dse, join as AW, relative as lse } from "node:path";

import { lstatSync as TW, readdirSync as sse, readlinkSync as ase, realpathSync as RW, statSync as cse } from "node:fs";

import $W from "node:process";








import { isWindowsNamedPipePath } from "../socket-path.js";


import { ensureCuaHelperInstalledUnderLease } from "./helperInstaller.js";




import { HEADER_READ_BYTES } from "./machoArchs.js";


import { normalizeZCodeEnv } from "../../vendor-shared/env.js";
import { INTRANET_ASSET_SERVICE_PORT, resolveIntranetMachineHost } from "../../vendor-shared/intranetDefaults.js";

// 还原草稿（块级切分，待手工修正导入与类型）

export var sie = 7;

export var lW = "zcode-cua-windows-dev/v1";

export var P6e = z.object({
  platform: z.literal("win32"),
  socketPath: z.string().refine((e) => isWindowsNamedPipePath(e) && e.length > 9),
  parentPid: z.coerce.number().int().positive(),
});

// 修复原因（2026-11-10 第二轮 R7.2）：钉扎停在 3.14.3 时代（官方 3.17.2 的 out/host
// kp="3.17.2" @767360，Helper 版本随 App 走；本仓 0.6.5 切段亦同代）。生产态 --version
// 兜底恒发旧值；desktop 链被 embedded 身份 env 盖住，CLI standalone 无注入时回落此值。
export var qc = "3.17.2";



export var aie = normalizeZCodeEnv("production");









var pb = resolveIntranetMachineHost(), mW = `http://${pb}:${INTRANET_ASSET_SERVICE_PORT}/zcode`, die = `${mW}/deps`;











































ensureCuaHelperInstalledUnderLease;

























// 修复原因（2026-11-18 G5 还原缺口补齐）：官方 helperInstaller 模块导出面含
// compareHelperVersions 纯函数（split /[.+-]/、parseInt 失败填 0、逐段数值比较），
// 我方还原稿漏落。官方证据：upstream/zcode-cua-0.6.5.index.js:7545（导出映射
// compareHelperVersions: () => compareHelperVersions）与 :8236-8250（本函数定义）；
// 官方 node-repl-host dist/mcp/server.js（bundled-agents/darwin-arm64/glm 冻结资产）
// 字节 3251203/3251232（导出映射键与值引用）+3276315（定义），函数体与切段逐字一致。
// 官方全文件仅此三处出现、无任何调用点，属死导出面差异：补还原只为模块导出面逐项
// 对齐，无行为影响。
export function compareHelperVersions(a, b) {
  const parse32 = (v) => v.trim().split(/[.+-]/u).map((part) => {
    const n = Number.parseInt(part, 10);
    return Number.isFinite(n) ? n : 0;
  });
  const pa = parse32(a);
  const pb = parse32(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da !== db) return da > db ? 1 : -1;
  }
  return 0;
}























export function Pb(e) {
  let t = cse(e, {
    bigint: !0,
  });
  return `${t.dev}:${t.ino}:${t.mode}:${t.ctimeNs}:${t.size}`;
}

export function use(e) {
  let t = TW(e, {
    bigint: !0,
  });
  return `${t.dev}:${t.ino}:${t.mode}:${t.ctimeNs}:${t.size}`;
}

export function Cb(e) {
  let t = AW(e, "Contents"),
    n = RW(t),
    r = [
      {
        absolutePath: t,
        relativePath: "Contents",
      },
    ],
    o = [`app:${Pb(e)}`];
  for (; r.length > 0; ) {
    if (o.length >= HEADER_READ_BYTES)
      throw new Error(`ZCode Computer Use bundle exceeds ${HEADER_READ_BYTES} attestation entries`);
    let s = r.shift(),
      a = TW(s.absolutePath, {
        bigint: !0,
      });
    if (a.isSymbolicLink()) {
      let c = ase(s.absolutePath),
        d = RW(s.absolutePath),
        l = lse(n, d);
      if (l === ".." || l.startsWith(`..${process.platform === "win32" ? "\\" : "/"}`) || dse(l))
        throw new Error(
          `ZCode Computer Use contains an out-of-bundle symlink: ${s.relativePath} -> ${c}`,
        );
      o.push(`${s.relativePath}:symlink:${use(s.absolutePath)}:${c}:${Pb(s.absolutePath)}`);
      continue;
    }
    if ((o.push(`${s.relativePath}:${Pb(s.absolutePath)}`), !!a.isDirectory()))
      for (let c of sse(s.absolutePath).sort())
        r.push({
          absolutePath: AW(s.absolutePath, c),
          relativePath: `${s.relativePath}/${c}`,
        });
  }
  return o.join("|");
}

export function bb(e, t) {
  let n;
  try {
    n = Cb(e);
  } catch (r) {
    throw new Error(
      `ZCode Computer Use changed or became unreadable after verification: ${r instanceof Error ? r.message : String(r)}`,
    );
  }
  if (n !== t) throw new Error("ZCode Computer Use changed after signature verification");
}

export var Dse = ".host-reservation",
  CUA_PIP_NO_ACTIVE_SESSION_PENDING = ".pending",
  CUA_HEALTH_POLL_MS = 100;


