import { z } from "zod";
export declare var HELPER_LOG_RETENTION_DAYS: number;
export declare var WINDOWS_DEV_CONTROL_PROTOCOL: string;
export declare var P6e: z.ZodObject<{
    platform: z.ZodLiteral<"win32">;
    socketPath: z.ZodString;
    parentPid: z.ZodCoercedNumber<unknown>;
}, z.core.$strip>;
export declare var HELPER_RUNTIME_VERSION: string;
export declare var aie: string;
export declare function statSignature(e: any): string;
export declare function lstatSignature(e: any): string;
export declare function captureCuaHelperBundleAttestation(e: any): string;
export declare function assertCuaHelperBundleAttestationUnchanged(e: any, t: any): void;
export declare var HOST_RESERVATION_FILENAME: string, CUA_PIP_NO_ACTIVE_SESSION_PENDING: string, CUA_HEALTH_POLL_MS: number;
