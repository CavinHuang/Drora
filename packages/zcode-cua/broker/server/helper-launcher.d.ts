export declare var SAFE_HELPER_LAUNCH_PATH: string;
export declare function prepareCuaHelperBrokerLaunchGuard(e: any): Promise<{
    cancelFilePath: string;
    deadlineEpochMs: any;
}>;
export declare function publishCuaHelperBrokerLaunchCancellation(e: any, t: any): void;
export declare function cleanupCuaHelperBrokerLaunchGuard(e: any): Promise<void>;
export declare function scheduleCuaHelperBrokerLaunchGuardCleanup(e: any, t?: {
    now?: () => number;
    setTimer?: typeof setTimeout;
}): void;
export declare function multiCursorOverlayDisableRequested(e?: NodeJS.ProcessEnv): boolean;
export declare var HELPER_PERMISSION_PREFLIGHT_ARG: string, HELPER_PERMISSION_PREFLIGHT_RESULT_FILE_ARG: string;
export declare var CuaHelperLaunchAttemptError: {
    new (t: any): {
        code: string;
        name: string;
        message: string;
        stack?: string;
        cause?: unknown;
    };
    captureStackTrace(targetObject: object, constructorOpt?: Function): void;
    prepareStackTrace(err: Error, stackTraces: NodeJS.CallSite[]): any;
    stackTraceLimit: number;
};
export declare function buildHelperScreenRecordingPreflightOpenArgs(e: any, t: any): any[];
export declare var DEFAULT_PREFLIGHT_TIMEOUT_MS: number, VALID_PREFLIGHT_STATUSES: Set<string>;
export declare function parseHelperScreenRecordingPreflightResult(e: any): string;
export declare var DEFAULT_PREFLIGHT_DEPENDENCIES: {
    launchOpen: (e: any, t: any, n: any, r: any) => import("node:child_process").ChildProcess;
};
export declare function readHelperPreflightResultFile(e: any): string;
export declare function removeHelperPreflightResultFile(e: any): void;
export declare function readHelperScreenRecordingPreflightViaLaunchServices(e: any): Promise<string>;
export declare function createLaunchServicesLauncher(): {
    launch: (e: any) => Promise<void>;
};
export declare var ALLOWED_HELPER_LAUNCH_ENV_KEYS: Set<string>;
export declare function isAllowedHelperLaunchEnvKey(e: any): any;
export declare function sanitizeHelperLaunchEnv(e?: NodeJS.ProcessEnv): NodeJS.ProcessEnv;
export declare function openHelperApp(e: any): Promise<void>;
export declare function formatLaunchServicesErrorMessage(e: any, t: any): string;
export declare function isLaunchServicesTimeout(e: any, t: any): boolean;
export declare function recognizedCuaHelperInstallRoots(e?: NodeJS.ProcessEnv): string[];
export declare function productHelperCandidatePaths(e?: NodeJS.ProcessEnv): string[];
