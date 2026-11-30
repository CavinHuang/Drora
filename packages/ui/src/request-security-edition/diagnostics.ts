// 还原自发行 bundle（官方 4.0.0）：app.asar!/out/renderer/assets/styles-D2WmIVpU.js
// （sha256 409394dc0d291b4a48c8db8761ed96ab744e733c17a56eb6373fa5e968cddf81）字符偏移 2787035–2788046。
// renderer 产物不保留函数名，本文件的函数名是还原时自拟；错误归类表、SDK 错误码正则、事件上限 32、
// 事件名与字段集逐项对原版。开源树同目录只有端口桩。分歧台账 88、specs/request-security-edition.md §3、§5。
import { logger } from "@/logger.js";

export type CaptchaErrorKind =
  | "instance_timeout"
  | "initialization_timeout"
  | "script_load_failed"
  | "verification_timeout"
  | "traceless_timeout"
  | "unknown";

/** 按错误文案前缀归类，进日志的 errorKind；对不上的记 unknown。 */
export function classifyCaptchaError(error: unknown): CaptchaErrorKind {
  const message = error instanceof Error ? error.message : "";
  return message.startsWith("Captcha instance timed out after ")
    ? "instance_timeout"
    : message.startsWith("Captcha initialization timed out.")
      ? "initialization_timeout"
      : message === "Failed to load captcha script."
        ? "script_load_failed"
        : message.startsWith("Captcha verification timed out after ")
          ? "verification_timeout"
          : message.startsWith("Traceless captcha timed out after ")
            ? "traceless_timeout"
            : "unknown";
}

const SDK_ERROR_CODE_PATTERN =
  /^(?:INIT_FAIL|DYNAMICJS_FAIL|DEVICE_INIT_FAIL|LIMIT_FLOW|[FT]\d{3})$/;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && !!value;
}

/** SDK 回调载荷里可进日志的错误码（code 或 verifyCode），只认白名单形态。 */
export function readSdkErrorCode(payload: unknown): string | undefined {
  if (!isObject(payload)) return undefined;
  const code = payload.code ?? payload.verifyCode;
  return typeof code === "string" && SDK_ERROR_CODE_PATTERN.test(code) ? code : undefined;
}

export interface CaptchaAttemptDiagnosticsContext {
  requestId?: string;
  providerId?: string;
  source?: string;
}

export interface CaptchaAttemptDiagnostics {
  readonly id: string;
  event(name: string, fields?: Record<string, unknown>): void;
  stage(name: string): void;
  callback(
    name: string,
    accepted: boolean,
    currentControllerId: string | undefined,
    payload?: unknown,
  ): void;
  snapshot(): { instanceReady: boolean; lastSdkEvent: string | undefined };
  end(outcome: string, error?: unknown, fields?: Record<string, unknown>): void;
}

const ATTEMPT_EVENT_LIMIT = 32;

/** 一次验证尝试的生命周期日志；超过 32 条不再写，attempt.end 不计上限。 */
export function createAttemptDiagnostics(
  context: CaptchaAttemptDiagnosticsContext = {},
): CaptchaAttemptDiagnostics {
  const id =
    globalThis.crypto?.randomUUID?.() ??
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  const startedAt = Date.now();
  let stage = "start";
  let lastSdkEvent: string | undefined;
  let instanceReady = false;
  let eventCount = 0;
  const event = (name: string, fields: Record<string, unknown> = {}, unlimited = false) => {
    if (!unlimited && eventCount++ >= ATTEMPT_EVENT_LIMIT) return;
    logger.lifecycle.info("[captcha-diagnostics]", {
      event: name,
      attemptId: id,
      requestId: context.requestId,
      providerId: context.providerId,
      source: context.source,
      elapsedMs: Date.now() - startedAt,
      stage,
      instanceReady,
      lastSdkEvent,
      ...fields,
    });
  };
  event("attempt.start");
  return {
    id,
    event,
    stage(name) {
      stage = name;
      event("attempt.stage");
    },
    callback(name, accepted, currentControllerId, payload) {
      lastSdkEvent = name;
      if (name === "getInstance" && accepted) instanceReady = true;
      event("sdk.callback", {
        controllerId: id,
        currentControllerId,
        callback: name,
        accepted,
        sdkCode: readSdkErrorCode(payload),
      });
    },
    snapshot() {
      return { instanceReady, lastSdkEvent };
    },
    end(outcome, error, fields = {}) {
      event(
        "attempt.end",
        { outcome, ...(error ? { errorKind: classifyCaptchaError(error) } : {}), ...fields },
        true,
      );
    },
  };
}

/** 有 signal 时让 Promise 可被中止；signal 已中止则立刻以 abort reason 拒绝。 */
export function raceAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  return new Promise<T>((resolve, reject) => {
    const detach = () => signal.removeEventListener("abort", onAbort);
    const onAbort = () => {
      detach();
      reject(signal.reason);
    };
    promise.then(
      (value) => {
        detach();
        resolve(value);
      },
      (error) => {
        detach();
        reject(error);
      },
    );
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort, { once: true });
  });
}
