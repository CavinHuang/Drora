// 还原自发行 bundle（官方 4.0.0）：/Applications/ZCode.app/Contents/Resources/glm/packages/node-repl-host/dist/mcp/server.js
// 121999–122014 行，字节 4989633–4990280；sha256 d82509515dc5e616c7c9da7c3d0cb96b45b613f694bdedbf10c357addefc6b38。
// 官方源模块头 packages/zcode-cua/dist/broker/server/helperMain.js。

import type { InProcessEngineLogger } from "./types.js";

export function helperRuntimeLogger(): InProcessEngineLogger {
  const write = (level: string, args: unknown[]) => {
    const event = typeof args[0] === "string" ? args[0] : "helper runtime event";
    const evidence = args.length > 1 && args[1] && typeof args[1] === "object" ? args[1] : void 0;
    process.stderr.write(`${JSON.stringify({ scope: "zcode-cua-helper", level, event, evidence })}
`);
  };
  return {
    // RPC 逐条 trace 属于高频协议日志，Helper 本地文件不记录。
    debug: () => {
    },
    info: (_traceId, ...args) => write("info", args),
    warn: (_traceId, ...args) => write("warn", args),
    error: (_traceId, ...args) => write("error", args)
  };
}
