import { realpathSync as xW } from "node:fs";
export declare var BUNDLE_ID_PATTERN: RegExp, CuaHelperLiveProcessIdentityError: {
    new (t: any, n?: any, r?: any): {
        observedSocketOwnerPid: any;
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
export declare function listUnixSocketOwnerPids(e: any): Promise<number[]>;
export declare function listProcesses(): Promise<any[]>;
export declare var DEFAULT_LIVE_IDENTITY_VERIFIER_DEPS: {
    listUnixSocketOwnerPids: typeof listUnixSocketOwnerPids;
    verifyProcessCodeSignature(e: any, t: any): Promise<void>;
    readProcessHostingPaths(e: any): Promise<string[]>;
    canonicalize: typeof xW;
}, DEFAULT_DISCOVERY_DEPS: {
    listUnixSocketOwnerPids: typeof listUnixSocketOwnerPids;
    listProcesses: typeof listProcesses;
    currentUid: () => number;
    canonicalize: typeof xW;
};
export declare function discoverCuaHelperLaunchProcesses(e: any, t?: {
    listUnixSocketOwnerPids: typeof listUnixSocketOwnerPids;
    listProcesses: typeof listProcesses;
    currentUid: () => number;
    canonicalize: typeof xW;
}): Promise<{
    detail?: string;
    state: string;
    pids: unknown[];
}>;
export declare function resolveCuaHelperLiveCodeRequirement(e: any): string;
export declare function verifyCuaHelperLiveProcessIdentity(e: any, t?: {
    listUnixSocketOwnerPids: typeof listUnixSocketOwnerPids;
    verifyProcessCodeSignature(e: any, t: any): Promise<void>;
    readProcessHostingPaths(e: any): Promise<string[]>;
    canonicalize: typeof xW;
}): Promise<{
    pid: any;
}>;
export declare function isScreenCaptureProbeSuccess(e: any): boolean;
export declare function mintRandomSecret(): string;
export declare var DEV_EXPOSE_BROKER_ENV: string, DEV_BROKER_CREDENTIALS_FILENAME: string, DEV_BROKER_RUN_SUBDIR: string;
export declare function isDevBrokerExposureEnabled(e: any): boolean;
export declare function resolveDevBrokerCredentialsFilePath(e?: NodeJS.ProcessEnv): string;
export declare function writeDevBrokerCredentialsFile(e: any): Promise<void>;
export declare function assertCurrentUserOwner(e: any, t: any): void;
export declare function ensureSocketDirectory(e: any): Promise<void>;
export declare function unlinkIfOwnedSocket(e: any): Promise<void>;
export declare function listenOn(e: any, t: any): Promise<void>;
export declare function closeServer(e: any): Promise<void>;
export declare function createTransportReservation(e: any): Promise<{
    pendingSocketPath: string;
    readonly holdsPublishedPath: boolean;
    publish(): any;
    release(): any;
    unlinkPublishedIfOwned(): any;
}>;
export declare var DEFAULT_HELPER_BUNDLE_ID: string, DEFAULT_HELPER_HEALTH_TIMEOUT_MS: number, DEFAULT_HELPER_TERMINATION_TIMEOUT_MS: number, SCREEN_RECORDING_PREFLIGHT_DIR_NAME: string, CuaHelperHost: {
    new (t: any): {
        options: any;
        handle: any;
        resolverPluginAuthority: any;
        pluginAuthorityMintError: any;
        startInFlight: any;
        pendingTermination: any;
        terminationInFlight: any;
        pendingFailedLaunch: any;
        failedLaunchCleanupInFlight: any;
        restartAfterCurrentStartInFlight: any;
        restartPreservingTransportInFlight: any;
        pendingRefreshMarker: any;
        reservation: any;
        pendingReservedTuple: any;
        stopGeneration: number;
        collectHelperPidEvidence: any;
        get running(): boolean;
        get socketPath(): any;
        get pluginAuthority(): any;
        get reservedTransport(): any;
        resolveResolverPluginAuthority(): any;
        start(): Promise<any>;
        doStart(t: any, n: any, r?: string): Promise<any>;
        injectInto(t: any): any;
        stop(): Promise<void>;
        stopCurrentHandle(t: any, n?: any, r?: boolean): Promise<void>;
        releaseReservationIfUnpublished(): Promise<void>;
        releasePublishedReservation(): Promise<void>;
        assertNotExternallyStopped(t: any): void;
        beginFreshRestart(t: any): Promise<any>;
        completeRefreshMarkerAfterTransportRetired(): Promise<void>;
        retryCompletedRefreshMarkerForLiveHandle(): Promise<{
            handle: any;
            reused: boolean;
        }>;
        beginTransportPreservingRestart(t: any, n: any): Promise<{
            handle: any;
            reused: boolean;
        }>;
        finishPendingTermination(t: any, n?: any, r?: boolean): Promise<void>;
        recordAndCleanupFailedLaunch(t: any, n: any, r?: any): Promise<void>;
        finishPendingFailedLaunch(t: any): Promise<void>;
        runFailedLaunchCleanup(t: any, n: any): Promise<void>;
        ensureFailedLaunchRevoked(t: any): void;
        terminateHelperPid(t: any, n: any, r?: {}, o?: {
            allowSigkill?: boolean;
            termGraceMs?: number;
        }, s?: boolean): Promise<void>;
        runTerminationSequence(t: any, n: any, r: any, o: any): Promise<void>;
        signalHelperIfStillOwned(t: any, n: any, r: any, o: any): boolean;
        waitForHelperDeparture(t: any, n: any, r: any, o: any): Promise<boolean>;
        readHelperPidEvidence(t: any, n: any): any;
        restart(): Promise<any>;
        restartAfterCurrentStart(): Promise<any>;
        restartAfterCurrentStartPreservingTransport(t?: {
            beforeFreshStart?: () => void;
        }): Promise<any>;
        checkHealth(t?: number): Promise<any>;
        queryPermissionStatus(t?: number): Promise<any>;
        queryScreenRecordingPreflight(t: any): Promise<any>;
        queryScreenCaptureProbe(t?: number): Promise<any>;
    };
};
export declare function defaultKillProcess(e: any, t: any): void;
export declare function defaultTerminationDelay(e: any): Promise<unknown>;
