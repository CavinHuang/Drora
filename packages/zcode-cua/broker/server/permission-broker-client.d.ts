import { AsyncLocalStorage as wae } from "node:async_hooks";
export declare function isOfficialCuaPluginEnabledForWorkspace(e?: any): boolean;
export declare var BROKER_UNAVAILABLE_CODE: string;
export declare function legacyHelperMessageProvesActionNotSent(e: any): boolean;
export declare var PermissionBrokerError: {
    new (t?: string, n?: any): {
        code: any;
        details: any;
        permissionError: any;
        name: string;
        message: string;
        stack?: string;
        cause?: unknown;
    };
    captureStackTrace(targetObject: object, constructorOpt?: Function): void;
    prepareStackTrace(err: Error, stackTraces: NodeJS.CallSite[]): any;
    stackTraceLimit: number;
};
export declare function permissionBrokerPermissionError(e: any, t?: {}): {
    code: any;
    details: any;
    permissionError: any;
    name: string;
    message: string;
    stack?: string;
    cause?: unknown;
};
export declare var BROKER_ALLOW_ANY_PEER_ENV: string, ALLOW_DEV_BROKER_ENV: string, TRUTHY_ENV_VALUES: readonly string[];
export declare var BROKER_NOT_ACCEPTING_CODE: string, PERMISSION_REFRESH_IN_PROGRESS_CODE: string, PERMISSION_REFRESH_INVALID_CODE: string, BROKER_RESPONSE_AMBIGUOUS_CODE: string, CALLER_TIMEOUT_CODE: string, RESTART_DEFERRED_ACTIVE_TURN_CODE: string, lae: Readonly<{
    [BROKER_NOT_ACCEPTING_CODE]: true;
    [PERMISSION_REFRESH_IN_PROGRESS_CODE]: true;
    [PERMISSION_REFRESH_INVALID_CODE]: boolean;
    [BROKER_RESPONSE_AMBIGUOUS_CODE]: boolean;
    [CALLER_TIMEOUT_CODE]: true;
    [RESTART_DEFERRED_ACTIVE_TURN_CODE]: true;
}>, uae: readonly string[];
export declare var Db: string, Nb: string, Yu: string, Xu: string, pae: Readonly<{
    broker_not_accepting: string;
    broker_response_ambiguous: string;
    permission_refresh_in_progress: string;
    permission_refresh_invalid: string;
}>;
export declare var mae: number, s$: number;
export declare function boundedHoldDuration(e: any, t: any): number;
export declare function businessResponseTimeout(e: any, t: any, n: any): any;
export declare function isValidErrorEnvelope(e: any): boolean;
export declare function parseErrorPayload(e: any): {
    message: string;
    code: string;
    details: any;
};
export declare function extractAuthErrorMessage(e: any): string;
import "net";
export declare var WINDOWS_NAMED_PIPE_PATTERN: RegExp;
export declare function devBrokerOptIn(e?: NodeJS.ProcessEnv): boolean;
export declare function allowAnyPeer(e?: NodeJS.ProcessEnv): boolean;
export declare function defaultPeerCredentialChecker(e?: NodeJS.ProcessEnv): {
    verifySocketPeer(t: any, n: any): void;
};
export declare var NOOP_PEER_CHECKER: Readonly<{
    verifySocketPeer(e: any, t: any): void;
}>;
export declare var tXe: wae<unknown>;
export declare function cancelledBrokerError(): {
    code: any;
    details: any;
    permissionError: any;
    name: string;
    message: string;
    stack?: string;
    cause?: unknown;
};
export declare var PermissionBrokerClient: {
    new (t: any, n: any): {
        socketPath: any;
        timeoutMs: any;
        peerChecker: any;
        maxFrameBytes: any;
        cancelSignal: any;
        onPresentation: any;
        authenticateParams: any;
        _nextId: number;
        requestId(): number;
        call(t: any, n: any, r?: {}): Promise<any>;
    };
};
export declare function wrapTransportError(e: any, t: any, n: any, r?: string): {
    code: any;
    details: any;
    permissionError: any;
    name: string;
    message: string;
    stack?: string;
    cause?: unknown;
};
export declare function wrapPeerCheckError(e: any, t: any): {
    code: any;
    details: any;
    permissionError: any;
    name: string;
    message: string;
    stack?: string;
    cause?: unknown;
};
export declare function invalidResponseError(e: any, t: any): {
    code: any;
    details: any;
    permissionError: any;
    name: string;
    message: string;
    stack?: string;
    cause?: unknown;
};
export declare function brokerUnavailableFromTransport(e: any, t: any, n: any): {
    code: any;
    details: any;
    permissionError: any;
    name: string;
    message: string;
    stack?: string;
    cause?: unknown;
};
