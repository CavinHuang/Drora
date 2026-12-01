export declare var NOOP_LOGGER: {
    debug: () => void;
    info: () => void;
    warn: () => void;
    error: () => void;
};
export declare var BROKER_METHODS: string[], BROKER_METHOD_SET: Set<string>;
export declare var MAX_BROKER_FRAME_BYTES: number;
export declare var BROKER_CONNECT_TIMEOUT_MS: number;
export declare var ZCODE_PLUGIN_ID_ENV: string, OFFICIAL_CUA_PLUGIN_ID: string, CUA_PLUGIN_AUTHORITY_ENV: string, CUA_MCP_SERVER_NAME: string, OFFICIAL_CUA_PLUGIN_MCP_NAME: string;
export declare function zcodeCuaArgLeaf(e: any): any;
export declare function matchesZCodeCuaSpec(e: any): any;
export declare function hasZCodeCuaPackageBoundary(e: any): any;
export declare function matchesZCodeCuaSpecBroad(e: any): any;
export declare function isZCodeCuaMcpServerName(e: string, t?: string): boolean;
export declare function isZCodeCuaMcpCommand(e: any): any;
export declare function isZCodeCuaMcpPackageArg(e: any): any;
export declare function resolvesToZCodeCuaPackage(e: any): boolean;
