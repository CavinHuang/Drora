// Computer Use 公共出口（契约见 ./index.d.ts）。
// 2026-11-18 退役裁定（用户终裁，spec 台账见 specs/cua-divergence-ledger 补记）：
// 官方 0.6.5 起 zcode-cua 包唯一导出 createComputerUseRuntime（切段
// upstream/zcode-cua-0.6.5.index.js:45106），stdio 14 工具 MCP server 为
// 0.5.13 遗产面（官方已删除，执行收敛至 node_repl host 共享）；本仓随官方
// 退役 mcp/server 面，main/parseServerArgs 等引擎导出随之移除。
export { createComputerUseRuntime } from "./runtime.js";
