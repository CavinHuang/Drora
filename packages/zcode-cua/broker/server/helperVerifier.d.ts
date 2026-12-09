import { readMachoArchNames } from "./machoArchs.js";
export declare const DEFAULT_CUA_LAUNCHER_BUNDLE_ID = "dev.zcode.app";
export declare const PREVIEW_CUA_LAUNCHER_BUNDLE_ID = "dev.zcode.app.preview";
export declare const DEFAULT_CUA_LAUNCHER_BUNDLE_IDS: readonly string[];
export declare const defaultCuaHelperVerifierDependencies: {
    readBundleInfo: typeof defaultReadBundleInfo;
    readExecutableArchs: typeof readMachoArchNames;
    verifyCodeSignature: typeof defaultVerifyCodeSignature;
    inspectCodesignDetails: typeof defaultInspectCodesignDetails;
    assessGatekeeper: typeof defaultAssessGatekeeper;
};
export declare function canonicalizeCuaHelperArch(raw: any): any;
export declare function verifyCuaHelperBundle(appPath: any, plan: any, dependencies: any, options?: {}): Promise<{
    bundleInfo: any;
    codesign: any;
    releaseEligible: boolean;
    mode: string;
}>;
export declare function inspectCodesignDetailsBestEffort(appPath: any, dependencies: any): Promise<any>;
export declare function defaultReadBundleInfo(appPath: any): Promise<{
    bundleId: string;
    version: string;
    buildVersion: string;
    executableName: string;
    buildId: string;
}>;
export declare function defaultVerifyCodeSignature(appPath: any): Promise<void>;
export declare function defaultInspectCodesignDetails(appPath: any): Promise<{
    teamIdentifier: string;
    authorities: string[];
    rawOutput: string;
    adHoc: boolean;
}>;
export declare function defaultAssessGatekeeper(appPath: any): Promise<void>;
export declare function isExpectedHelperVersion(bundleInfo: any, expectedVersion: any): boolean;
export declare function describeHelperVersionMismatch(bundleInfo: any, expectedVersion: any): string;
export declare function readString(value: any): string;
