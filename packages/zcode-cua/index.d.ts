// 对齐上游 v3.18.2 官方 0.6.5 桩 d.ts 的具名导出面（对照基准：
// git show refs/upstream-trees/v3.18.2:packages/zcode-cua/index.d.ts）。类型实体
// 单一出处在 ./runtime.d.ts（本仓 runtime.js 为独立出口，上游桩为单文件内联），
// 此处仅具名再导出。2026-11-18 退役裁定（用户终裁）：官方 0.6.5 唯一导出
// createComputerUseRuntime（切段 :45106），stdio 14 工具 MCP server 为 0.5.13
// 遗产面（官方已删除），mcp/server 五导出随之移除。
export type {
  ComputerUseRuntime,
  ComputerUseRuntimeContext,
  ComputerUseRuntimeExecuteInput,
  ComputerUseRuntimeOptions,
} from "./runtime.js";
export { createComputerUseRuntime } from "./runtime.js";
