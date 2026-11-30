// 还原自发行 bundle（官方 4.0.0）：app.asar!/out/main/index.js（sha256 b8a0a139ad39752e8b6d23ca7a1dd7715de27532811fc78bdebcffb66d4c0d63）
// URL 模式 @133741、资源分类 resource @134231、installCaptchaNetworkDiagnostics、decorateRequestSecurityLogArgs @135861。
// 开源树（a4b444514）同路径文件是空函数端口桩；本文件是发行版真实现。主机名名单、正则、事件名、字段集与
// 128 条／5 分钟的起始表上限逐项对原版。分歧台账 88、specs/request-security-edition.md §2.1。
//
// 只做诊断：验证码相关网络请求的开始／完成／失败写 [captcha-network] 日志，不拦截、不改写任何请求。
import type {
  OnCompletedListenerDetails,
  OnErrorOccurredListenerDetails,
  WebRequest,
} from "electron";
import { subscribeBeforeRequest } from "../observeBeforeRequest.js";

const CAPTCHA_NETWORK_URL_PATTERNS = {
  urls: ["https://*.alicdn.com/*", "https://*.aliyuncs.com/*"],
};

const DEVICE_API_HOSTS = new Set([
  "cloudauth-device-pre.aliyuncs.com",
  "cloudauth-device-pre.ap-southeast-1.aliyuncs.com",
  "cloudauth-device-dualstack.cn-shanghai.aliyuncs.com",
  "cloudauth-device-dualstack.ap-southeast-1.aliyuncs.com",
  "cn-shanghai.device.saf.aliyuncs.com",
  "ap-southeast-1.device.saf.aliyuncs.com",
  "ap-southeast-1-ga.device.saf.aliyuncs.com",
  "pre-cn-shanghai.device.saf.aliyuncs.com",
  "pre-ap-southeast-1.device.saf.aliyuncs.com",
]);

const CAPTCHA_STATIC_CDN_HOSTS = ["o.alicdn.com", "g.alicdn.com", "x.alicdn.com"];

const STARTED_ENTRY_TTL_MS = 300_000;
const STARTED_ENTRY_LIMIT = 128;

const NET_ERROR_CODE_PATTERN = /^net::ERR_[A-Z_]+$/;

type CaptchaNetworkResourceKind =
  | "device_api"
  | "init_api"
  | "sdk_log"
  | "image"
  | "sdk_script"
  | "dynamic_js"
  | "dynamic_css"
  | "device_script";

interface CaptchaNetworkResource {
  kind: CaptchaNetworkResourceKind;
  host: string;
  path: string;
}

function classifyCaptchaNetworkResource(url: string): CaptchaNetworkResource | undefined {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return undefined;
  }
  const hostname = parsed.hostname;
  if (DEVICE_API_HOSTS.has(hostname)) return { kind: "device_api", host: hostname, path: "/" };
  if (/^(?:[a-z0-9-]+\.)?captcha-(?:pro-)?open(?:-[a-z0-9-]+)?\.aliyuncs\.com$/.test(hostname)) {
    return {
      kind: hostname.startsWith("upload.") ? "sdk_log" : "init_api",
      host: hostname.replace(/^[^.]+\.(?=captcha-)/, "[prefix]."),
      path: "/",
    };
  }
  if (/^static-captcha(?:-[a-z0-9-]+)?\.aliyuncs\.com$/.test(hostname)) {
    return { kind: "image", host: hostname, path: "/[image]" };
  }
  if (
    CAPTCHA_STATIC_CDN_HOSTS.includes(hostname) &&
    parsed.pathname.startsWith("/captcha-frontend/")
  ) {
    const kind: CaptchaNetworkResourceKind = parsed.pathname.endsWith("/AliyunCaptcha.js")
      ? "sdk_script"
      : parsed.pathname.includes("/dynamicJS/")
        ? parsed.pathname.endsWith(".css")
          ? "dynamic_css"
          : "dynamic_js"
        : "device_script";
    return {
      kind,
      host: hostname,
      path:
        kind === "sdk_script"
          ? "/captcha-frontend/aliyunCaptcha/AliyunCaptcha.js"
          : `/captcha-frontend/[${kind}]`,
    };
  }
  return undefined;
}

export function installRequestSecurityDiagnostics(
  request: WebRequest,
  logger: { info(tag: string, fields: Record<string, unknown>): void },
): void {
  const started = new Map<number, number>();
  const prune = (now: number) => {
    for (const [id, at] of started) {
      if (now - at > STARTED_ENTRY_TTL_MS) started.delete(id);
    }
    if (started.size >= STARTED_ENTRY_LIMIT) started.delete(started.keys().next().value as number);
  };
  subscribeBeforeRequest(request, CAPTCHA_NETWORK_URL_PATTERNS.urls, (details) => {
    const resource = classifyCaptchaNetworkResource(details.url);
    if (!resource) return;
    const now = Date.now();
    prune(now);
    started.set(details.id, now);
    logger.info("[captcha-network]", {
      event: "resource.start",
      networkRequestId: details.id,
      webContentsId: details.webContentsId,
      ...resource,
    });
  });
  const finish = (details: OnCompletedListenerDetails | OnErrorOccurredListenerDetails) => {
    const startedAt = started.get(details.id);
    started.delete(details.id);
    const resource = classifyCaptchaNetworkResource(details.url);
    if (!resource) return;
    const now = Date.now();
    prune(now);
    logger.info("[captcha-network]", {
      event: details.error ? "resource.failed" : "resource.completed",
      networkRequestId: details.id,
      webContentsId: details.webContentsId,
      ...resource,
      elapsedMs: startedAt === undefined ? null : now - startedAt,
      // onCompleted 带 statusCode，onErrorOccurred 没有（原版对两者共用同一个收尾函数）。
      statusCode: ("statusCode" in details ? details.statusCode : undefined) ?? null,
      errorCode: details.error && NET_ERROR_CODE_PATTERN.test(details.error) ? details.error : null,
    });
  };
  request.onCompleted(CAPTCHA_NETWORK_URL_PATTERNS, finish);
  request.onErrorOccurred(CAPTCHA_NETWORK_URL_PATTERNS, finish);
}

export function decorateRequestSecurityLogArgs(args: unknown[], webContentsId: number): unknown[] {
  return args[0] === "[captcha-diagnostics]" ? [...args, { webContentsId }] : args;
}
