import { BrokerAuthRejectedError, BrokerError, BROKER_SOCKET_ENV, BROKER_UNAVAILABLE_ENV, CuaHelperError, brokerExchange, delay, isCuaHelperError, notAuthorized, notSelectable, notSettable, elementUnavailable, actionUnavailable, foregroundRequired } from "./client.js";
export { BrokerAuthRejectedError, BrokerError, BROKER_SOCKET_ENV, BROKER_UNAVAILABLE_ENV, CuaHelperError, brokerExchange, delay, isCuaHelperError, notAuthorized, notSelectable, notSettable, elementUnavailable, actionUnavailable, foregroundRequired, };
export interface HelperHealth {
    bundleId: string | null;
    pid: number | null;
}
export interface CallBrokerMethodArgs {
    socketPath: string;
    method: string;
    params?: unknown;
    timeoutMs?: number;
    /** 第十五轮 token 模式：broker 以 token 设门时，authenticate 携带 */
    token?: string;
}
export declare function callBrokerMethod<T = unknown>(args: CallBrokerMethodArgs): Promise<T>;
export interface ProbeHelperHealthOptions {
    timeoutMs?: number;
    pollIntervalMs?: number;
    perTryTimeoutMs?: number;
    /** 第十五轮 token 模式：认领窗口关闭后的探针必须携带 broker token */
    token?: string;
}
export declare function probeHelperHealth(socketPath: string, options?: ProbeHelperHealthOptions): Promise<HelperHealth>;
