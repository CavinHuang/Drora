import { createCuaHelperInstaller } from "./helperInstaller.js";
export declare function k$(e: any): any;
export declare function P$(e: any): unknown[];
export declare function C$(e: any): any;
export declare function Hb(e: any, t?: typeof createCuaHelperInstaller): {
    ensureInstalled: () => any;
    verifyInstalled: (appPath: any, verifyOptions: any) => Promise<void>;
};
