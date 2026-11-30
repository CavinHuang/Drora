// 还原自发行 bundle（官方 4.0.0）：app.asar!/out/renderer/assets/styles-D2WmIVpU.js
// （sha256 409394dc0d291b4a48c8db8761ed96ab744e733c17a56eb6373fa5e968cddf81）：
// 宿主 DOM @2797500–2798100、工作区桥 @6314064–6315450、Root 挂载与上报器注入 @7036286。
// renderer 产物不保留函数名，本文件的组件名与局部名是还原时自拟；DOM id、class 串、依赖数组、
// 日志字符串与挂载条件逐项对原版。开源树 index.ts 只返回 null 的端口桩；导出面不变。分歧台账 88、
// specs/request-security-edition.md §3。
import { useEffect, useMemo, type ReactNode } from "react";
import { ServiceProvider, useServices } from "@/hooks/useServices.js";
import { useWorkspaceServicesResolution } from "@/hooks/useWorkspaceServices.js";
import { logger } from "@/logger.js";
import type { RequestSecurityWorkspaceTab } from "@/request-security.js";
import { setRequestSecurityReporter } from "./aliyunCaptchaVerification.js";
import {
  cancelProviderRuntimeHeadersRequest,
  handleProviderRuntimeHeadersRequest,
} from "./providerRuntimeHeaders.js";

/** 阿里云 SDK 的弹层与触发按钮挂载点：零尺寸、不可聚焦，只给 SDK 定位。 */
export function RequestSecurityHost() {
  return (
    <div
      id="drora-aliyun-captcha-container"
      aria-hidden="true"
      className="fixed left-0 top-0 z-[2147483647] h-0 w-0 overflow-visible"
    >
      <div
        id="drora-aliyun-captcha-element"
        className="absolute left-0 top-0 h-0 w-0 overflow-visible"
      />
      <button
        id="drora-aliyun-captcha-button"
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        className="fixed left-1/2 top-1/2 h-px w-px -translate-x-1/2 -translate-y-1/2 border-0 p-0 opacity-0"
      />
    </div>
  );
}

function workspaceKeyOf(tab: RequestSecurityWorkspaceTab): string {
  return tab.workspaceIdentity?.trim() || tab.workspacePath;
}

function dedupeWorkspaceTabs(
  tabs: readonly RequestSecurityWorkspaceTab[],
): RequestSecurityWorkspaceTab[] {
  const seen = new Map<string, RequestSecurityWorkspaceTab>();
  for (const tab of tabs) {
    const key = workspaceKeyOf(tab);
    if (!seen.has(key)) seen.set(key, tab);
  }
  return [...seen.values()];
}

/** 每个工作区一条常驻应答方：Host 的运行时请求头请求与取消都按工作区投递。 */
function WorkspaceRuntimeHeadersListener({
  workspacePath,
  workspaceIdentity,
}: {
  workspacePath: string;
  workspaceIdentity?: string;
}) {
  const { codingPlanSubscriptionService, providerSettingsService, droraAgentService } =
    useServices();
  useEffect(() => {
    const cancelled = droraAgentService.onDynamicWorkspaceProviderRuntimeHeadersCancelled({
      workspacePath,
      ...(workspaceIdentity ? { workspaceIdentity } : {}),
    })(cancelProviderRuntimeHeadersRequest);
    const request = droraAgentService.onDynamicWorkspaceProviderRuntimeHeadersRequest({
      workspacePath,
      ...(workspaceIdentity ? { workspaceIdentity } : {}),
    })((event) => {
      handleProviderRuntimeHeadersRequest({
        request: event,
        droraSessionService: droraAgentService,
        codingPlanSubscriptionService,
        providerSettingsService,
      }).catch((error) => {
        logger.warn("[v4-runtime-auth] provider runtime headers response failed", {
          error: error instanceof Error ? error.message : String(error),
          providerId: event.providerId,
          requestId: event.requestId,
          sessionId: event.sessionId,
        });
      });
    });
    return () => {
      request.dispose();
      cancelled.dispose();
    };
  }, [
    codingPlanSubscriptionService,
    providerSettingsService,
    workspaceIdentity,
    workspacePath,
    droraAgentService,
  ]);
  return null;
}

function WorkspaceRuntimeHeadersBridge({ tab }: { tab: RequestSecurityWorkspaceTab }) {
  const resolution = useWorkspaceServicesResolution(
    tab.workspacePath,
    tab.remoteSessionId,
    tab.workspaceIdentity,
    tab.remoteTarget,
  );
  return resolution.rpcReady ? (
    <ServiceProvider services={resolution.services}>
      <WorkspaceRuntimeHeadersListener
        workspacePath={tab.workspacePath}
        {...(tab.workspaceIdentity ? { workspaceIdentity: tab.workspaceIdentity } : {})}
      />
    </ServiceProvider>
  ) : null;
}

export function RequestSecurityWorkspaceBridge({
  workspaceTabs,
}: {
  workspaceTabs: readonly RequestSecurityWorkspaceTab[];
}): ReactNode {
  return (
    <>
      {useMemo(() => dedupeWorkspaceTabs(workspaceTabs), [workspaceTabs]).map((tab) => (
        <WorkspaceRuntimeHeadersBridge key={workspaceKeyOf(tab)} tab={tab} />
      ))}
    </>
  );
}

export { setRequestSecurityReporter };
