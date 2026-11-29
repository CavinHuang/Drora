import type { PipSessionEvent } from "./pip-session.d.ts";

export interface PipSessionApplyResult {
  applied: boolean;
  reason?: string;
}

export interface PipSessionClientOptions {
  socketPath?: string;
  // R10：token 模型整体退役，客户端恒以 {role:"presentation"} authenticate
  // （官方桌面宿主 out/host/index.js @952535 z7 切片无 token 通道）；
  // 第十五轮 token 模式、第十九轮接入的 presentationToken 选项随 R10 移除。
  timeoutMs?: number;
  reconnectAttempts?: number;
  reconnectDelayMs?: number;
  peerChecker?: (peer: unknown) => boolean;
  onDiagnostic?: (diagnostic: { code: string; message?: string }) => void;
}

export interface PipSessionClient {
  enabled: boolean;
  connect(): Promise<void>;
  send(event: PipSessionEvent): Promise<PipSessionApplyResult>;
  close(): void;
}

export declare function createPipSessionClient(options?: PipSessionClientOptions): PipSessionClient;
