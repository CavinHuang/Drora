import { createConnection } from "node:net";
// 已还原的官方 per-call peer 预检（S20/contractKeys :445）：socket 属主=euid 或 root
// 且非世界可写；win32 管道须 zcode-cua-helper 命名空间；逃逸需
// ZCODE_CUA_BROKER_ALLOW_ANY_PEER + ZCODE_CUA_ALLOW_DEV_BROKER 双开（仅客户端预检，
// Helper 二进制不读）。复用单一实现，不在本文件另立第二份判定。
import { defaultPeerCredentialChecker } from "../mcp/errors.js";

export const BROKER_SOCKET_ENV = "ZCODE_CUA_PERMISSION_BROKER_SOCKET";
export const BROKER_UNAVAILABLE_ENV = "ZCODE_CUA_PERMISSION_BROKER_UNAVAILABLE";

// 官方证据（报告 S20，docs/cua-official-flow-report.md:361；dist/mcp/server.js
// :113988-113993 常量区、:114288-114420 wire 客户端；切段 :37437）：
// CUA_BROKER_IPC_VERSION=3，SDK 客户端首帧 authenticate 恒带
// {clientApiVersion:3, …authenticateParams}——即使调用方不传身份字段载荷也含此键。
// Helper 侧 handleAuthenticate 只拒 >3（brokerServer.ts:803-816），缺省虽放行，但按
// 官方 wire 形态须显式携带（差异清单⑤）。host 探针 lane（probeHelperHealth）官方
// 载荷为 params:{}，经此合并后带 clientApiVersion:3——仍在 v3 契约内（≤3 放行），
// 与 S20 注「两实现不同源、不构成行为冲突」一致。
const CUA_BROKER_IPC_VERSION = 3;

export class BrokerError extends Error {
  code: string;
  details?: unknown;
  constructor(message?: string, options: { code?: string; details?: unknown } = {}) {
    super(message ?? "Computer Use broker is unavailable.");
    this.name = "BrokerError";
    this.code = options.code ?? "unavailable";
    if (options.details !== undefined) this.details = options.details;
  }
}

export class CuaHelperError extends Error {
  code: string;
  constructor(code: string, message?: string, options?: { cause?: unknown }) {
    super(message ?? "Computer Use Helper is unavailable.");
    this.name = "CuaHelperError";
    this.code = code;
    if (options?.cause !== undefined) this.cause = options.cause;
  }
}

export class BrokerAuthRejectedError extends Error {}

export function isCuaHelperError(value: unknown): value is CuaHelperError {
  return value instanceof CuaHelperError;
}

const brokerErrorFactory =
  (code: string) =>
  (message?: string, details?: unknown): BrokerError =>
    new BrokerError(message ?? code, { code, details });

export const notAuthorized = brokerErrorFactory("not_authorized");
export const notSelectable = brokerErrorFactory("not_selectable");
export const notSettable = brokerErrorFactory("not_settable");
export const elementUnavailable = brokerErrorFactory("element_unavailable");
export const actionUnavailable = brokerErrorFactory("action_unavailable");
export const foregroundRequired = brokerErrorFactory("foreground_required");

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface BrokerExchangeArgs {
  socketPath: string;
  method: string;
  params?: unknown;
  timeoutMs?: number;
  /** authenticate 携带的附加参数（如 launcher 铸造的 token） */
  authenticateParams?: Record<string, unknown>;
}

export function brokerExchange({
  socketPath,
  method,
  params,
  timeoutMs,
  authenticateParams,
}: BrokerExchangeArgs): Promise<unknown> {
  const sanitize = (text: string): string => text.split(socketPath).join("<socket>");
  // 官方每次调用新建 PermissionBrokerClient（S20：dist/mcp/server.js:114288-114420），
  // peer 预检器随连接逐次新建（env 快照），不跨调用缓存逃逸键判定。
  const peerChecker = defaultPeerCredentialChecker();
  return new Promise((resolve, reject) => {
    const socket = createConnection(socketPath);
    let buffered = "";
    let authenticated = false;
    let settled = false;
    // 修复原因（重试分类按官方 request_delivery_state，差异③）：官方按
    // request_delivery_state 分类（S20：dist/mcp/server.js:114288-114420 wire 客户端；
    // S24：dist :114970-115060 callWithWarmupRetry——仅 broker_unavailable+not_sent
    // 才 warmup 重试，possibly_sent 绝不重放防重复点击/输入）。not_sent=业务帧未写出
    // （含连接建立失败、鉴权未过即断开、连接即被 destroy 的占位 rendezvous）；
    // 业务帧写出后即翻 possibly_sent。此前 close/error/timeout 统一抛裸 Error 且不带
    // 状态，上层只能用 ENOENT/ECONNREFUSED 子串近似分类——托管占位 rendezvous
    // （helper-host.ts:430-432 连接即 destroy，业务帧未写出）与 Helper 保传输重启
    // 窗口内的首调被硬失败，官方语义应是 not_sent warmup 重试。本仓先例：
    // zcode-cua/src/mcp/client.ts:104/:239（同款状态机）。
    let requestDeliveryState: "not_sent" | "possibly_sent" = "not_sent";
    const transportReject = (rawMessage: string) =>
      reject(
        new BrokerError(sanitize(rawMessage), {
          code: "unavailable",
          details: { request_delivery_state: requestDeliveryState },
        }),
      );
    const finish = (run: () => void) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      run();
    };
    socket.on("close", () =>
      finish(() => transportReject("broker connection closed before reply")),
    );
    socket.on("error", (error: Error) => finish(() => transportReject(error.message)));
    socket.setTimeout(timeoutMs ?? 0); // 0 = 不设超时（由上层 deadline 控制）
    socket.setEncoding("utf8");
    socket.on("connect", () => {
      // 官方顺序（S20，差异清单⑤）：connect 后先 peerChecker.verifySocketPeer（socket
      // 属主/世界可写/win32 管道命名空间预检）再发首帧。预检失败按 not_sent 硬失败
      // （code=untrusted_socket 不在上层 warmup 重试的 broker_unavailable 分类内，
      // 与官方 PermissionBrokerError 硬失败语义一致——绝不向不可信 socket 重试）。
      try {
        peerChecker.verifySocketPeer(socketPath, socket);
      } catch (error) {
        finish(() =>
          reject(
            new BrokerError(sanitize(error instanceof Error ? error.message : String(error)), {
              code: "untrusted_socket",
              details: { request_delivery_state: "not_sent" },
            }),
          ),
        );
        return;
      }
      socket.write(
        `${JSON.stringify({
          id: 0,
          method: "authenticate",
          params: { clientApiVersion: CUA_BROKER_IPC_VERSION, ...authenticateParams },
        })}\n`,
      );
    });
    socket.on("data", (chunk: string) => {
      buffered += chunk;
      let newlineAt = buffered.indexOf("\n");
      for (; newlineAt >= 0; ) {
        const line = buffered.slice(0, newlineAt);
        buffered = buffered.slice(newlineAt + 1);
        if (line.trim()) {
          let parsed: any;
          try {
            parsed = JSON.parse(line);
          } catch {
            newlineAt = buffered.indexOf("\n");
            continue;
          }
          if (authenticated) {
            finish(() => resolve(parsed));
            return;
          }
          authenticated = true;
          if (parsed.ok !== true) {
            finish(() => reject(new BrokerAuthRejectedError("broker auth rejected")));
            return;
          }
          // 业务帧写出即翻 possibly_sent（官方语义：此后任何传输失败都不得重放）。
          requestDeliveryState = "possibly_sent";
          socket.write(`${JSON.stringify({ id: 1, method, params })}\n`);
        }
        newlineAt = buffered.indexOf("\n");
      }
    });
    socket.on("timeout", () => finish(() => transportReject("broker exchange timed out")));
  });
}
