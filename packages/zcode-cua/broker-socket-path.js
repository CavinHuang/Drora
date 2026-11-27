// socketPath 子路径公共出口（契约见 ./broker-socket-path.d.ts；实现：src/broker/socket-path.ts）。
// BROKER_SOCKET_ENV 单一出处是 src/broker/client.ts（值保 ZCODE_ 前缀，台账 53）；
// IN_PROCESS_BROKER_SOCKET 对齐上游 0.6.6（官方 dist/broker/socketPath.js 同值），
// 供 node-repl-host（S4）静态导入并分流进程内 broker。
export { BROKER_SOCKET_ENV } from "./broker/index.js";
export {
  IN_PROCESS_BROKER_SOCKET,
  mintBrokerSocketPath,
  resolveBrokerSocketPath,
} from "./broker/socket-path.js";
