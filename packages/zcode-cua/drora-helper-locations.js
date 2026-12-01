// Drora 装配适配：复用还原 SDK 的安装变体判断，品牌/数据根只在此边界转换。
import { homedir } from "node:os";
import { join } from "node:path";
import { HELPER_APP_NAME, DEV_HELPER_APP_NAME } from "./broker/helperConstants.js";
import {
  resolveCuaHelperInstallRoot as resolveCuaHelperInstallRootOfficial,
  resolveHelperAppName as resolveHelperAppNameOfficial,
} from "./broker/server/helperLauncher.js";

function helperEnvironment(env) {
  const result = { ...env };
  for (const [key, value] of Object.entries(env)) {
    if (key.startsWith("DRORA_CUA_")) result[key.replace(/^DRORA_/, "ZCODE_")] ??= value;
  }
  // 2026-11-29 起宿主与 CLI 只注入官方键名（分歧台账 77「对齐收窄」，规则 2 退役）：
  // ZCODE_HOME / ZCODE_ENV / ZCODE_DATA_BASE_DIR 按官方名读取；DRORA_ 名只作兜底，
  // 兼容尚未切换过来的本仓调用方。
  result.ZCODE_ENV ??= env.DRORA_ENV;
  result.ZCODE_HOME ??=
    env.ZCODE_HOME?.trim() ||
    env.DRORA_HOME?.trim() ||
    join(env.ZCODE_DATA_BASE_DIR?.trim() || env.DRORA_DATA_BASE_DIR?.trim() || homedir(), ".drora");
  return result;
}

export function resolveHelperAppName(env = process.env) {
  return resolveHelperAppNameOfficial(helperEnvironment(env));
}

export function resolveCuaHelperInstallRoot(env = process.env) {
  return resolveCuaHelperInstallRootOfficial(helperEnvironment(env));
}

export function standaloneHelperCandidatePaths(env = process.env) {
  const root = resolveCuaHelperInstallRoot(env);
  return root ? [join(root, resolveHelperAppName(env))] : [];
}
