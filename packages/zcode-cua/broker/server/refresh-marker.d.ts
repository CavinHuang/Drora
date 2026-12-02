export declare function resolveZCodeCuaBrokerRefreshMarkerPath(e: any): string;
export declare var DEFAULT_REFRESH_MARKER_DEADLINE_MS: number, MAX_REFRESH_MARKER_DEADLINE_MS: number, activeRefreshMarkers: Map<any, any>;
export declare function cuaBrokerRefreshMarkerPath(e: any): string;
export declare function publishCuaBrokerRefreshMarker(e: any, t?: {
    now?: () => number;
    deadlineMs?: number;
}): Promise<{
    path: string;
    deadlineEpochMs: number;
    complete: () => Promise<void>;
}>;
