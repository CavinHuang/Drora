export declare class CuaHelperError extends Error {
    code: string;
    constructor(code: string, message?: string, options?: {
        cause?: unknown;
    });
}
export declare function isCuaHelperError(value: any): value is CuaHelperError;
