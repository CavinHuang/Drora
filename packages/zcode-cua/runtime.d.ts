export interface ComputerUseRuntimeContext {
    sessionId?: string;
    runtimeScope?: string;
    workspaceKey?: string;
    workspacePath?: string;
    workspaceIdentity?: string;
    remoteSessionId?: string;
    turnId?: string;
    clientMode?: string;
    deliveryKind?: string;
}
export interface ComputerUseRuntime {
    execute(input: {
        toolName: string;
        arguments?: unknown;
        context?: ComputerUseRuntimeContext;
        signal?: AbortSignal;
    }): Promise<unknown>;
    closeSession(context?: ComputerUseRuntimeContext): Promise<void>;
    dispose(): Promise<void>;
}
export declare function createComputerUseRuntime(options: any): {
    execute(input22: any): Promise<any>;
    closeSession(context: any): Promise<void>;
    dispose(): Promise<void>;
};
