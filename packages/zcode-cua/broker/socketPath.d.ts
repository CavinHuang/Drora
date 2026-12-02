export declare const BROKER_SOCKET_ENV = "ZCODE_CUA_PERMISSION_BROKER_SOCKET";
export declare const BROKER_SOCKET_FILENAME = "broker.sock";
export declare const WINDOWS_NAMED_PIPE_PREFIX = "\\\\.\\pipe\\zcode-cua-helper-";
export declare const STALE_SOCKET_MAX_AGE_MS: number;
export declare function resolveBrokerSocketPath(options?: {}): string;
export declare function brokerRuntimeDir(env: any): string;
export declare function isWindowsNamedPipePath(path: any): any;
