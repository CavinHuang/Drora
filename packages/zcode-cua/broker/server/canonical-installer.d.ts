import { createCuaHelperInstaller } from "./helperInstaller.js";
export declare function normalizeCuaHelperArch(e: any): any;
export declare function normalizeCuaHelperArchs(e: any): unknown[];
export declare function canonicalizeCuaHelperInstallerOptions(e: any): any;
export declare function createCanonicalCuaHelperInstaller(e: any, t?: typeof createCuaHelperInstaller): {
    ensureInstalled: () => any;
    verifyInstalled: (appPath: any, verifyOptions: any) => Promise<void>;
};
