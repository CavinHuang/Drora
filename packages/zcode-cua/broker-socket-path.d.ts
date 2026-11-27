// socketPath 子路径契约：形状逐字取上游 0.6.6 broker-socket-path.d.ts（值保 ZCODE_ 前缀，台账 53）。
export declare const BROKER_SOCKET_ENV = "ZCODE_CUA_PERMISSION_BROKER_SOCKET";
export declare const IN_PROCESS_BROKER_SOCKET = "in-process";
export declare function mintBrokerSocketPath(options?: {
  dir?: string;
  env?: Record<string, string | undefined>;
}): string;
export declare function resolveBrokerSocketPath(options?: {
  dir?: string;
  env?: Record<string, string | undefined>;
}): string;
