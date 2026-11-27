/**
 * windows-git-bash-discovery 模块清单（architecture-governance managed 模块）。
 * 层：adapters。修改 requires 时同步更新 architecture-policy.yaml（检查器会校验两者一致）。
 */
export const windowsGitBashDiscoveryModule = {
  id: "windows-git-bash-discovery",
  requires: [],
  provides: ["windows-git-bash-discovery"],
  // 上游开源树未提供 index.ts，Node 入口直接从 contract.ts 导出发现接口。
  publicEntrypoints: ["contract.ts"],
} as const;
