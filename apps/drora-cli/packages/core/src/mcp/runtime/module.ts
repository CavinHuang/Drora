export const mcpRuntimeModule = {
  id: "mcp-runtime",
  requires: ["drora-cli", "shared", "plugin-discovery", "live-config-watch", "plugin-host-queries"],
  provides: ["mcp-runtime"],
  publicEntrypoints: [
    "contract.ts",
    "session.ts",
    "../../../../adapters/src/mcp/resource-subscriptions.ts",
    "../../../../adapters/src/mcp/config-source.ts",
    "../../../../adapters/src/mcp/tool-catalog-cache.ts",
    "../../../../adapters/src/mcp/transport-errors.ts",
    "../../../../bootstrap/src/app/dynamic-mcp-config.ts",
    "../../../tests/mcp-runtime-fixture.ts",
  ],
} as const;
