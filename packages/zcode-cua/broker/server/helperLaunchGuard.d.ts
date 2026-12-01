export declare const HELPER_BROKER_LAUNCH_DEADLINE_ARG = "--broker-launch-deadline-epoch-ms";
export declare const HELPER_BROKER_LAUNCH_CANCEL_FILE_ARG = "--broker-launch-cancel-file";
export declare const LAUNCH_CANCEL_DIR_NAME = ".launch-cancel";
export declare const LAUNCH_CANCEL_FILE_PATTERN: RegExp;
export declare function guardAnchorDirectory(socketPath: any): string;
export declare function hasAnchorableSocketPath(socketPath: any): any;
export declare function canonicalGuardDirectoryForSocket(socketPath: any): string;
export declare function isSafeCuaHelperBrokerLaunchGuard(socketPath: any, guard: any): boolean;
