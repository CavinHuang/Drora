import { Transform } from "node:stream";
import { CuaHelperError } from "../helperErrors.js";
export declare const HELPER_META_FILE = ".zcode-cua-helper-meta.json";
export declare const DEFAULT_HELPER_DOWNLOAD_TIMEOUT_MS = 30000;
export declare const HELPER_DOWNLOAD_TIMEOUT_ENV = "ZCODE_CUA_HELPER_DOWNLOAD_TIMEOUT_MS";
export declare const DEFAULT_HELPER_MAX_DOWNLOAD_BYTES: number;
export declare const HELPER_MAX_DOWNLOAD_BYTES_ENV = "ZCODE_CUA_HELPER_MAX_DOWNLOAD_BYTES";
export declare const HELPER_INSTALL_LOCK_FILE = ".zcode-cua-helper-install.lock";
export declare const HELPER_INSTALL_LOCK_WAIT_MS = 120000;
export declare const HELPER_INSTALL_LOCK_RETRY_INTERVAL_MS = 50;
export declare const O_EXLOCK = 32;
export declare const helperInstallInFlight: Map<any, any>;
export declare class HelperInstallLockContendedError extends Error {
    constructor(lockPath: any);
}
export declare const LOCAL_DEV_RUNTIME_PAYLOAD_PATHS: string[][];
export declare function resolveMaxDownloadBytes(env?: NodeJS.ProcessEnv): number;
export declare function createDownloadSizeLimiter(maxBytes: any): Transform;
export declare function resolveCuaHelperInstallPlan(options?: {}): {
    version: any;
    platform: any;
    arch: string;
    platformKey: string;
    installRoot: string;
    appPath: string;
    source: {
        kind: string;
        fileName: string;
        url: any;
    } | {
        kind: string;
        appPath: any;
    };
    expectedBundleId: string;
    expectedTeamIdentifier: any;
    expectedBuildId: any;
    allowUnsignedLocalDev: boolean;
};
export declare function resolveCuaHelperRuntimeVersion(options?: {}): any;
export declare function resolveExpectedCuaHelperBuildId(env?: NodeJS.ProcessEnv, embeddedBuildId?: any): any;
export declare function createCuaHelperInstaller(options?: {}): {
    ensureInstalled: () => any;
    verifyInstalled: (appPath: any, verifyOptions: any) => Promise<void>;
};
export declare function currentUid(): number;
export declare function assertOwnedSecureDirectory(directoryPath: any, directoryStat: any): void;
export declare function assertOwnedSecureLockFile(lockPath: any, lockStat: any): void;
export declare function isLockContendedError(error622: any): boolean;
export declare function prepareHelperInstallLockFile(installRoot: any): Promise<{
    lockPath: string;
    identity: {
        device: number;
        inode: number;
    };
    handle: any;
}>;
export declare function assertInstallLeaseDescriptorHeld(prepared: any, released: any): void;
export declare function delayWithAbort(ms: any, signal: any): Promise<unknown>;
export declare function installLeaseAbortedError(): CuaHelperError;
export declare function acquireLockedInstallLockFile(installRoot: any, waitTimeoutMs: any, signal: any): Promise<{
    lockPath: string;
    identity: {
        device: number;
        inode: number;
    };
    handle: any;
}>;
export declare function acquireMacOSCuaHelperInstallLease(plan: any, options?: {}): Promise<{
    assertHeld(): void;
    release(): any;
}>;
export declare function ensureCuaHelperInstalledSingleFlight(context: any): any;
export declare function ensureCuaHelperInstalledUnderLease(context: any, lease: any): Promise<any>;
export declare function localDevPayloadTreeChanged(installedRoot: any, bundledRoot: any): Promise<boolean>;
export declare function shouldRefreshLocalDevBundledHelper(plan: any, executableName: any): Promise<boolean>;
export declare function stageBundledHelperApp(bundledAppPath: any, workDir: any): Promise<string>;
export declare function stageDownloadedHelperApp(context: any, workDir: any, source: any): Promise<any>;
export declare function resolveCuaHelperDownloadBaseUrl(version22: any, buildId: any, env: any): any;
export declare function normalizeHelperBuildId(raw: any): any;
export declare function normalizeHelperPlatform(raw: any): any;
export declare function normalizeHelperArch(raw: any): "arm64" | "x64";
export declare function assertSafeHelperDownloadUrl(rawUrl: any): void;
export declare function defaultDownloadFile(url22: any, destinationPath: any): Promise<void>;
export declare function resolveDownloadTimeoutMs(env: any): number;
export declare function compareHelperVersions(a: any, b: any): 1 | 0 | -1;
export declare function redactHelperDownloadUrl(rawUrl: any): any;
export declare function isUnsafeZipEntryName(name: any): any;
export declare function assertSafeZipArchiveEntries(archivePath: any): Promise<void>;
export declare function assertNoSymlinkEscape(destinationDir: any): Promise<void>;
export declare function defaultExtractZip(archivePath: any, destinationDir: any): Promise<void>;
export declare function defaultClearQuarantine(appPath: any): Promise<void>;
export declare function clearHelperQuarantine(appPath: any, context: any): Promise<void>;
export declare function findHelperAppRecursively(rootDir: any): any;
export declare function promoteHelperApp(stagedAppPath: any, finalAppPath: any): Promise<void>;
export declare function writeInstallMeta(plan: any, verification: any): Promise<void>;
