import { z } from "zod";
export declare var Jz: number, vGe: number;
export declare var JGe: number;
export declare var DVe: number;
export declare var ROLE_TO_NAME: Readonly<{
    Button: "button";
    SplitButton: "button";
    MenuItem: "menuitem";
    Menu: "menuitem";
    MenuBar: "menuitem";
    Edit: "textfield";
    Document: "textarea";
    Password: "securefield";
    ComboBox: "combobox";
    CheckBox: "checkbox";
    RadioButton: "radio";
    Hyperlink: "link";
    Slider: "slider";
    ProgressBar: "slider";
    Text: "text";
    StatusBar: "text";
    Image: "image";
    ListItem: "row";
    DataItem: "row";
    TreeItem: "row";
    TabItem: "tab";
    Custom: "";
    Pane: "";
    Window: "";
    Group: "";
}>;
export declare var Yz: Set<string>, Doe: Set<string>;
export declare var Z2e: string;
export declare var MAX_ORPHAN_REAP_CONCURRENCY: number, PS_LIST_ARGS: string[];
export declare function standaloneHelperExecutablePaths(e?: NodeJS.ProcessEnv): string[];
export declare function helperExecutablePathForApp(e: any): string;
export declare function extractFlagValue(e: any, t: any): any;
export declare function isPathWithinDir(e: any, t: any): any;
export declare function defaultIsProcessAlive(e: any): boolean;
export declare function extractHelperOwnerPid(e: any): number;
export declare function commandStartsWithExactExecutable(e: any, t: any): any;
export declare function commandMayStartWithHelperBundleExecutable(e: any): boolean;
export declare function commandHasExactFlagValue(e: any, t: any, n: any): boolean;
export declare function rowLooksLikeHelperProcess(e: any, t: any, n: any, r?: any): boolean;
export declare function isReapableOrphanHelper(e: any, t: any): boolean;
export declare function parsePsProcessRows(e: any): any[];
export declare function defaultListProcesses(): any[];
export declare function addCanonicalPathAliases(e: string[], t: (path: string) => string): string[];
export declare function createDefaultHelperPidEvidenceProvider(e?: any): (d: any, l: any) => {
    state: string;
    reason: string;
    command?: undefined;
} | {
    state: string;
    reason: string;
    command: any;
};
export declare function createDefaultOwnerEvidenceProvider({ getRows: e, currentUid: t, selfPid: n, isProcessAlive: r, deadPids: o }: {
    getRows: any;
    currentUid: any;
    selfPid: any;
    isProcessAlive: any;
    deadPids: any;
}): (s: any) => {
    state: string;
    identity: string;
    reason: string;
    command?: undefined;
} | {
    state: string;
    reason: string;
    identity?: undefined;
    command?: undefined;
} | {
    state: string;
    identity: string;
    command: any;
    reason: string;
};
export declare function isLikelyZCodeOwnerCommand(e: any): any;
export declare function isLikelyZCodeDevOwnerCommand(e: any): any;
export declare function reapOrphanedHelpers(e?: any): {
    scanned: number;
    reaped: any[];
};
export declare function messageOf(e: any): string;
export declare var PIP_SESSION_PROTOCOL_VERSION: number;
export declare var ni: z.ZodString, Bh: z.ZodNumber, Wh: z.ZodDiscriminatedUnion<[z.ZodObject<{
    kind: z.ZodLiteral<"focus-changed">;
    revision: z.ZodNumber;
    sourceWindowId: z.ZodString;
    sessionId: z.ZodNullable<z.ZodString>;
}, z.core.$strict>, z.ZodObject<{
    kind: z.ZodLiteral<"turn-started">;
    sessionId: z.ZodString;
    turnId: z.ZodString;
    sequenceNumber: z.ZodNumber;
    eventId: z.ZodString;
}, z.core.$strict>, z.ZodObject<{
    kind: z.ZodLiteral<"turn-ended">;
    sessionId: z.ZodString;
    turnId: z.ZodString;
    sequenceNumber: z.ZodNumber;
    eventId: z.ZodString;
    outcome: z.ZodEnum<{
        completed: "completed";
        failed: "failed";
    }>;
}, z.core.$strict>, z.ZodObject<{
    kind: z.ZodLiteral<"session-closed">;
    sessionId: z.ZodString;
    sequenceNumber: z.ZodNumber;
    eventId: z.ZodString;
}, z.core.$strict>], "kind">, UJe: z.ZodObject<{
    windowId: z.ZodNumber;
    presentationWindowId: z.ZodOptional<z.ZodNumber>;
    pid: z.ZodNumber;
    bundleId: z.ZodString;
}, z.core.$strict>;
export declare var jJe: z.ZodObject<{
    protocolVersion: z.ZodNumber;
    runtimeId: z.ZodString;
}, z.core.$strict>, KJe: z.ZodObject<{
    event: z.ZodDiscriminatedUnion<[z.ZodObject<{
        kind: z.ZodLiteral<"focus-changed">;
        revision: z.ZodNumber;
        sourceWindowId: z.ZodString;
        sessionId: z.ZodNullable<z.ZodString>;
    }, z.core.$strict>, z.ZodObject<{
        kind: z.ZodLiteral<"turn-started">;
        sessionId: z.ZodString;
        turnId: z.ZodString;
        sequenceNumber: z.ZodNumber;
        eventId: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        kind: z.ZodLiteral<"turn-ended">;
        sessionId: z.ZodString;
        turnId: z.ZodString;
        sequenceNumber: z.ZodNumber;
        eventId: z.ZodString;
        outcome: z.ZodEnum<{
            completed: "completed";
            failed: "failed";
        }>;
    }, z.core.$strict>, z.ZodObject<{
        kind: z.ZodLiteral<"session-closed">;
        sessionId: z.ZodString;
        sequenceNumber: z.ZodNumber;
        eventId: z.ZodString;
    }, z.core.$strict>], "kind">;
}, z.core.$strict>;
export declare function helperLogLines(e: any): string;
export declare function pruneHelperLogs(e: any): void;
