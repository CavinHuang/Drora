// oxlint-disable-file -- 还原自发行 bundle 的 request-access 状态 schema。
// 设置页「请求访问」面板按此 schema 读取 Helper 写入的状态元数据。
import { z } from "zod";

export const CUA_REQUEST_ACCESS_STATUS_META_KEY = "zcode.cua/request-access-status-v1";

// 开源占位包契约（a4b444514 request-access-contract.d.ts）里的两个类型名：status 的形状与 schema 的
// safeParse 面。只做类型导出，运行时无产出；error 为 ZodError（extends Error），逐字段兼容。
export interface CuaRequestAccessStatus {
  schemaVersion: 1;
  platform: "darwin";
  grantOwner: string;
  accessibility: "granted" | "stale" | "denied";
  screenRecording: "unknown" | "granted" | "denied";
}
export interface CuaRequestAccessStatusSchema {
  safeParse(input: unknown):
    | { success: true; data: CuaRequestAccessStatus }
    | { success: false; error: Error };
}
export var cuaRequestAccessStatusSchema = z
  .object({
    schemaVersion: z.literal(1),
    platform: z.literal("darwin"),
    // grantOwner 校验对齐原版 rio schema（zcode.cjs @5028721/宿主 dist 同款）：
    // 曾误还原为裸 z.string()，空串/超长/带空白 owner 会被接受。
    grantOwner: z.string().trim().min(1).max(512),
    accessibility: z.enum(["granted", "stale", "denied"]),
    screenRecording: z.enum(["unknown", "granted", "denied"]),
  })
  .strict();
