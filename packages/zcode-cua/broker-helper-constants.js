// broker/helperConstants 子路径公共出口（契约见 ./broker-helper-constants.d.ts）。常量单一出处是官方模块
// src/broker/helperConstants.ts（Helper 身份串按 specs/drora-rename.md 豁免区 2 取 Drora 值）；
// HELPER_DISPLAY_NAME 只在开源占位包的契约里，官方模块没有，就地定义。
export {
  HELPER_APP_NAME,
  DEV_HELPER_APP_NAME,
  HELPER_BUNDLE_ID,
  DEV_CUA_HELPER_BUNDLE_ID,
  HELPER_GHOST_CURSOR_OVERLAY_ARG,
} from "./broker/helperConstants.js";
export const HELPER_DISPLAY_NAME = "Drora Computer Use";
