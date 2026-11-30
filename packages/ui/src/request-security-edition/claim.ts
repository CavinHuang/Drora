// 还原自发行 bundle（官方 4.0.0）：app.asar!/out/renderer/assets/styles-D2WmIVpU.js
// （sha256 409394dc0d291b4a48c8db8761ed96ab744e733c17a56eb6373fa5e968cddf81）
// useRequestVerificationPrewarm @2812814–2813140、prepareRequestVerificationClaim @2813140–2813245。
// 开源树同路径文件是空钩子／恒返回空凭证的端口桩；导出面不变。renderer 产物不保留函数名，函数名是
// 还原时自拟；依赖数组、日志字符串与分支逐项对原版。分歧台账 88、specs/request-security-edition.md §3。
import { useEffect } from "react";
import type { ICodingPlanSubscriptionService } from "@drora/services";
import type { RequestVerificationProof } from "@drora/shared";
import { useServices } from "@/hooks/useServices.js";
import { logger } from "@/logger.js";
import { useDroraStore } from "@/store/StoreProvider.js";
import { acquireVerificationParam, prewarmVerification } from "./aliyunCaptchaVerification.js";

/** 横幅可见且已登录时预热一次验证码实例；页面重新可见时若尚未预热再补一次。 */
export function useRequestVerificationPrewarm(visible: boolean): void {
  const services = useServices();
  const userId = useDroraStore((state) => state.user?.id);
  const shouldPrewarm = visible && !!userId;
  useEffect(() => {
    if (!shouldPrewarm) return;
    let warmed = false;
    const warm = () => {
      if (warmed || document.visibilityState === "hidden") return;
      warmed = true;
      prewarmVerification(services.codingPlanSubscriptionService).catch(() => {
        logger.warn("[marketing-touch] captcha prewarm failed; click will retry");
      });
    };
    warm();
    document.addEventListener("visibilitychange", warm);
    return () => document.removeEventListener("visibilitychange", warm);
  }, [shouldPrewarm, userId, services.codingPlanSubscriptionService]);
}

/** 领取 Plan 前先采集验证码参数；配置不可用时返回 undefined，由调用方按取消处理。 */
export async function prepareRequestVerificationClaim(
  service: ICodingPlanSubscriptionService,
  signal: AbortSignal,
  onVerifying: () => void,
): Promise<RequestVerificationProof | undefined> {
  onVerifying();
  const config = await service.getRequestVerificationConfig();
  signal.throwIfAborted();
  const captchaVerifyParam = await acquireVerificationParam(service, {
    source: "send_preflight",
    signal,
  });
  signal.throwIfAborted();
  if (captchaVerifyParam?.trim()) {
    return {
      captchaVerifyParam,
      ...(config?.region ? { captchaRegion: config.region } : {}),
    };
  }
  return undefined;
}
