export const CUA_APP_ASSOCIATIONS_META_KEY = "zcode.cua/app-associations-v1";

// 修复还原错误：此处原为 16 * 1024，与官方预算门不符。官方 0.6.5 切片 upstream/zcode-cua-0.6.5.index.js:38288 与 0.6.3 切片 :30467 均为 384 * 1024（用法见 0.6.5 切片 :38436 的 meta 字节预算比较），本仓真实运行时门 src/mcp/client.ts:835 也是 384 * 1024，故对齐为 384 * 1024。
export const CUA_APP_ASSOCIATIONS_MAX_META_BYTES = 384 * 1024;
