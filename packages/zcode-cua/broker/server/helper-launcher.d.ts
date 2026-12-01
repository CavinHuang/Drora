export declare var lz: string;
export declare function Ez(e: any): Promise<{
    cancelFilePath: string;
    deadlineEpochMs: any;
}>;
export declare function Tz(e: any, t: any): void;
export declare function qC(e: any): Promise<void>;
export declare function Mz(e: any, t?: {
    now?: () => number;
    setTimer?: typeof setTimeout;
}): void;
export declare function disableMultiCursorOverlayRequested(e?: NodeJS.ProcessEnv): boolean;
export declare var Eh: string, Th: string;
export declare var VC: {
    new (t: any): {
        code: string;
        name: string;
        message: string;
        stack?: string;
        cause?: unknown;
    };
    captureStackTrace(targetObject: object, constructorOpt?: Function): void;
    prepareStackTrace(err: Error, stackTraces: NodeJS.CallSite[]): any;
    stackTraceLimit: number;
};
export declare function Vre(e: any, t: any): any[];
export declare var Jre: number, Yre: Set<string>;
export declare function Xre(e: any): string;
export declare var Qre: {
    launchOpen: (e: any, t: any, n: any, r: any) => import("node:child_process").ChildProcess;
};
export declare function eoe(e: any): string;
export declare function toe(e: any): void;
export declare function Fz(e: any): Promise<string>;
export declare function Bz(): {
    launch: (e: any) => Promise<void>;
};
export declare var noe: Set<string>;
export declare function roe(e: any): any;
export declare function Uz(e?: NodeJS.ProcessEnv): NodeJS.ProcessEnv;
export declare function ooe(e: any): Promise<void>;
export declare function ioe(e: any, t: any): string;
export declare function soe(e: any, t: any): boolean;
export declare function zz(e?: NodeJS.ProcessEnv): string[];
export declare function Wz(e?: NodeJS.ProcessEnv): string[];
