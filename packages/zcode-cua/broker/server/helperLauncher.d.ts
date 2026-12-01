export declare function isDevMode(env: any): boolean;
export declare function resolveHelperAppName(env?: NodeJS.ProcessEnv): "Drora Computer Use Dev.app" | "Drora Computer Use.app";
export declare function resolveLauncherPid(env?: NodeJS.ProcessEnv): number;
export declare function buildHelperOpenArgs(spec: any, launcherPid: any): any[];
export declare function resolveZcodeHome(env: any): any;
export declare function resolveCuaHelperInstallVariant(env: any): any;
export declare function resolveCuaHelperInstallRoot(env: any): string;
export declare function standaloneHelperCandidatePaths(env?: NodeJS.ProcessEnv): string[];
