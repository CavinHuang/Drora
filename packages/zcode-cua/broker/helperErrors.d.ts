export declare class CuaHelperError extends Error {
    code: string;
    constructor(code: string, message?: string, options?: {
        cause?: unknown;
    });
}
