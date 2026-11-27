import { recordArmsCustomEventForE2E } from "@drora/ui";
import {
  DesktopCommandIds,
  buildLocalMediaPreviewUrl,
  resolveLocaleFromLanguageTag,
  unwrapRemoteWorkspaceBindResult,
  type IPlatformService,
} from "@drora/shared";

import { desktopBrowserPlatformBridge } from "./desktopBrowserPlatformBridge.js";
import { registerAppControlNavigationHandler } from "#src/app-control-navigation/renderer.js";
import { createDesktopPluginSandboxPlatform } from "./plugin-sandbox/desktopPluginSandboxPlatform.js";

export function createDesktopPlatform(options: {
  isLocalDevelopmentRuntime: boolean;
}): IPlatformService {
  return {
    onAppControlNavigation: (handler) =>
      registerAppControlNavigationHandler(
        {
          subscribe: (listener) => window.drora.onAppControlNavigationMessage(listener),
          register: (generation) =>
            window.drora.sendAppControlNavigation({ type: "register", generation }),
          unregister: (generation) =>
            window.drora.sendAppControlNavigation({ type: "unregister", generation }),
          reply: (message) => window.drora.sendAppControlNavigation({ type: "result", ...message }),
        },
        handler,
        crypto.randomUUID(),
      ),
    canSelectFilePath: true,
    canOpenLocalFiles: true,
    pluginSandbox: createDesktopPluginSandboxPlatform(),
    createLocalMediaPreviewUrl: buildLocalMediaPreviewUrl,
    isLocalDevelopmentRuntime: options.isLocalDevelopmentRuntime,
    selectDirectory: () => window.drora.selectDirectory(),
    selectDirectories: () => window.drora.selectDirectories(),
    selectFile: () => window.drora.selectFile(),
    selectFiles: () => window.drora.selectFiles?.() ?? Promise.resolve([]),
    createTempTextAttachment: (payload) => window.drora.createTempTextAttachment(payload),
    materializeWorkflowArtifactFile: (payload) =>
      window.drora.materializeWorkflowArtifactFile(payload),
    onRemoteConnectionLog: (handler) => window.drora.onRemoteConnectionLog(handler),
    onRemoteSessionClosed: (handler) => window.drora.onRemoteSessionClosed(handler),
    // Source 自动重连会替换 logical session；统一由 preload bridge 转发换代事件。
    onRemoteSessionReconnected: (handler) =>
      window.drora.onRemoteSessionReconnected?.(handler) ?? (() => {}),
    activateOrSetWorkspace: (path) =>
      window.drora.activateOrSetWorkspace?.(path) ?? Promise.resolve({ activated: false }),
    connectRemote: (remoteOptions, requestId, context) =>
      window.drora.connectRemote(remoteOptions, requestId, context),
    requestSourceSettingsAttachment: (sourceServerId) =>
      window.drora.requestSourceSettingsAttachment?.(sourceServerId) ??
      Promise.reject(new Error("Source settings attachment bridge unavailable")),
    cancelPendingRemoteConnection: (requestId) =>
      window.drora.cancelPendingRemoteConnection?.(requestId) ?? Promise.resolve(),
    bindRemoteWorkspaceSessionContext: async (context) => {
      if (!window.drora.bindRemoteWorkspaceSessionContext) {
        throw new Error("Desktop bindRemoteWorkspaceSessionContext bridge unavailable");
      }
      // preload 返回结构化结果，在页面一侧还原错误才能保留 code/retryable。
      return unwrapRemoteWorkspaceBindResult(
        await window.drora.bindRemoteWorkspaceSessionContext(context),
      );
    },
    startWebRemoteControl: (context) => window.drora.startWebRemoteControl(context),
    stopWebRemoteControl: () => window.drora.stopWebRemoteControl(),
    getWebRemoteControlStatus: () => window.drora.getWebRemoteControlStatus(),
    onWebRemoteControlStatusChanged: (handler) =>
      window.drora.onWebRemoteControlStatusChanged?.(handler) ?? (() => {}),
    disposeRemoteSession: (sessionId) => window.drora.disposeRemoteSession(sessionId),
    isDockerAvailable: () => window.drora.isDockerAvailable(),
    listWSLDistros: () => window.drora.listWSLDistros(),
    listDockerContainers: () => window.drora.listDockerContainers(),
    listSSHConfigAliases: () => window.drora.listSSHConfigAliases(),
    loadMcpFromUserDirectory: (payload) => window.drora.loadMcpFromUserDirectory(payload),
    saveMcpToUserDirectory: (payload) => window.drora.saveMcpToUserDirectory(payload),
    migrateLegacyCommonMcp: (payload) => window.drora.migrateLegacyCommonMcp(payload),
    openExternal: (url) => window.drora.openExternal(url),
    openFeedback: () => window.drora.executeDesktopCommand(DesktopCommandIds.OpenFeedback),
    openCommunity: () => window.drora.executeDesktopCommand(DesktopCommandIds.OpenCommunity),
    canOpenCommunity: (locale) => window.drora.canOpenCommunity(locale),
    openInFileManager: (path) => window.drora.openInFileManager(path),
    openExternalFile: (path) => window.drora.openExternalFile(path),
    openCuaPermissionOnboarding: window.drora.openCuaPermissionOnboarding
      ? (permissionOptions) =>
          window.drora.openCuaPermissionOnboarding?.(permissionOptions) ??
          Promise.resolve({ success: false, error: "not_supported" })
      : undefined,
    prepareCuaHelperPermissionDrag: window.drora.prepareCuaHelperPermissionDrag
      ? () =>
          window.drora.prepareCuaHelperPermissionDrag?.() ??
          Promise.resolve({ success: false, error: "not_supported" })
      : undefined,
    startCuaHelperPermissionDrag: window.drora.startCuaHelperPermissionDrag
      ? () => window.drora.startCuaHelperPermissionDrag?.()
      : undefined,
    notifyWebRemoteControlAuthStateChanged: (change) =>
      window.drora.notifyWebRemoteControlAuthStateChanged(change),
    registerOAuthState: (payload) => window.drora.registerOAuthState(payload),
    onOAuthCallback: (callback) => window.drora.onOAuthCallback(callback),
    onPaymentCallback: (callback) => window.drora.onPaymentCallback(callback),
    onShareImport: (callback) => window.drora.onShareImport?.(callback) ?? (() => {}),
    notifyRendererReady: () => window.drora.notifyRendererReady(),
    syncTelemetryContext: (context) => window.drora.syncTelemetryContext(context),
    reportTelemetryEvent: (payload) => window.drora.reportTelemetryEvent(payload),
    reportArmsCustomEvent: (payload) => {
      recordArmsCustomEventForE2E(payload);
      return window.drora.reportArmsCustomEvent(payload);
    },
    getRendererActionTraceConfig: window.drora.getRendererActionTraceConfig
      ? () => window.drora.getRendererActionTraceConfig!()
      : undefined,
    onRendererActionTraceConfigChanged: window.drora.onRendererActionTraceConfigChanged
      ? (callback) => window.drora.onRendererActionTraceConfigChanged!(callback)
      : undefined,
    reportLocalTtftBatch: (batch) => window.drora.reportLocalTtftBatch(batch),
    reportRendererActionTraceBatch: window.drora.reportRendererActionTraceBatch
      ? (batch) => window.drora.reportRendererActionTraceBatch!(batch)
      : undefined,
    reportRendererHeapSample: window.drora.reportRendererHeapSample
      ? (sample) => window.drora.reportRendererHeapSample!(sample)
      : undefined,
    showTaskNotification: (payload) => window.drora.showTaskNotification(payload),
    publishDesktopPet: (presentation) => window.drora.publishDesktopPet?.(presentation),
    manageDesktopPets: window.drora.manageDesktopPets
      ? (request) => window.drora.manageDesktopPets(request)
      : undefined,
    // 扩展的系统通知（§18.1 H8）：只有桌面实现；Web 与手机远控没有这两个方法，Renderer 按 unsupported 处理。
    showExtensionNotification: (payload) => window.drora.showExtensionNotification(payload),
    onExtensionNotificationClick: (handler) => window.drora.onExtensionNotificationClick(handler),
    syncWindowTabs: (paths) => window.drora.syncWindowTabs(paths),
    syncWebRemoteControlWorkspaces: (workspaces) =>
      window.drora.syncWebRemoteControlWorkspaces?.(workspaces),
    onWebRemoteControlReconnectWorkspace: (handler) =>
      window.drora.onWebRemoteControlReconnectWorkspace?.(handler) ?? (() => {}),
    onWebRemoteControlRendererAction: (handler) =>
      window.drora.onWebRemoteControlRendererAction?.(handler) ?? (() => {}),
    syncWindowUnreadCount: (count) => window.drora.syncWindowUnreadCount(count),
    syncActiveTaskSession: (sessionId) => window.drora.syncActiveTaskSession(sessionId),
    syncAppSettings: (patch) => window.drora.syncAppSettings?.(patch),
    // 桥缺失（旧 preload 升级窗口）时按 supported 兜底，与 Windows 现状一致，设置开关可用。
    getCloseToTrayCapability: () =>
      window.drora.getCloseToTrayCapability?.() ??
      Promise.resolve({ supported: true, gnomeLikeWithoutTray: false }),
    setShortcutRecordingActive: (active) => window.drora.setShortcutRecordingActive?.(active),
    onFocusTab: (handler) => window.drora.onFocusTab(handler),
    onNewTab: (handler) => window.drora.onNewTab(handler),
    onCloseActiveContextRequest: (handler) =>
      window.drora.onCloseActiveContextRequest?.(handler) ?? (() => {}),
    onOpenBrowserUrl: (handler) => window.drora.onOpenBrowserUrl?.(handler) ?? (() => {}),
    onEmbeddedBrowserPermissionPrompt: (handler) =>
      window.drora.onEmbeddedBrowserPermissionPrompt?.(handler) ?? (() => {}),
    resolveEmbeddedBrowserPermissionPrompt: (request) =>
      window.drora.resolveEmbeddedBrowserPermissionPrompt?.(request),
    getEmbeddedBrowserSitePermissions: () =>
      window.drora.getEmbeddedBrowserSitePermissions?.() ?? Promise.resolve({}),
    setEmbeddedBrowserSitePermission: (request) =>
      window.drora.setEmbeddedBrowserSitePermission?.(request) ?? Promise.resolve({}),
    clearEmbeddedBrowserSitePermissions: () =>
      window.drora.clearEmbeddedBrowserSitePermissions?.() ?? Promise.resolve({}),
    resetEmbeddedBrowserSitePermission: (request) =>
      window.drora.resetEmbeddedBrowserSitePermission?.(request) ?? Promise.resolve({}),
    onBrowserViewScreenshotSurfacePrepare: (handler) =>
      window.drora.onBrowserViewScreenshotSurfacePrepare?.(handler) ?? (() => {}),
    onBrowserViewScreenshotSurfaceRelease: (handler) =>
      window.drora.onBrowserViewScreenshotSurfaceRelease?.(handler) ?? (() => {}),
    browserViewScreenshotSurfaceReady: (payload) =>
      window.drora.browserViewScreenshotSurfaceReady?.(payload),
    ...desktopBrowserPlatformBridge,
    onNewTask: (handler) => window.drora.onNewTask(handler),
    onOpenWorkspace: (handler) => {
      // 开发态或升级后的旧窗口可能仍运行未暴露 onOpenWorkspace 的 preload，
      // renderer 直接调用会在启动时崩溃。这里和 activateOrSetWorkspace 一样做兼容兜底，
      // 缺少该 bridge 时只禁用原生菜单回调，不影响应用继续打开。
      return window.drora.onOpenWorkspace?.(handler) ?? (() => {});
    },
    onOpenWorkspacePath: (handler) => window.drora.onOpenWorkspacePath?.(handler) ?? (() => {}),
    onOpenFeedbackDialog: (handler) => window.drora.onOpenFeedbackDialog?.(handler) ?? (() => {}),
    onOpenTicketsPanel: (handler) => window.drora.onOpenTicketsPanel?.(handler) ?? (() => {}),
    onWindowFullscreenChanged: (handler) => window.drora.onWindowFullscreenChanged(handler),
    getDesktopWindowChromeState: window.drora.getDesktopWindowChromeState
      ? () => window.drora.getDesktopWindowChromeState!()
      : undefined,
    onDesktopWindowChromeStateChanged: window.drora.onDesktopWindowChromeStateChanged
      ? (handler) => window.drora.onDesktopWindowChromeStateChanged!(handler)
      : undefined,
    getWindowControlsOverlayMetrics: () => window.drora.getWindowControlsOverlayMetrics?.() ?? null,
    onWindowControlsOverlayChanged: (handler) =>
      window.drora.onWindowControlsOverlayChanged?.(handler) ?? (() => {}),
    getDesktopZoomLevel: () =>
      window.drora.getDesktopZoomLevel?.() ?? Promise.resolve({ zoomLevel: 0 }),
    onDesktopZoomLevelChanged: (handler) =>
      window.drora.onDesktopZoomLevelChanged?.(handler) ?? (() => {}),
    onTaskNotificationClick: (handler) => window.drora.onTaskNotificationClick(handler),
    onDesktopPetOpenTask: (handler) => window.drora.onDesktopPetOpenTask?.(handler) ?? (() => {}),
    exportLogs: () => window.drora.exportLogs(),
    captureWindowScreenshot: () =>
      window.drora.captureWindowScreenshot?.() ?? Promise.resolve(null),
    // §15.8 语音厂商出站代理：desktop main net.fetch，白名单校验在 main handler。
    voiceVendorProxyFetch: (payload) => window.drora.voiceVendorProxyFetch(payload),
    // §16 真流式播报三通道：Start/onChunk 订阅/Abort，转发 main 推送帧。
    voiceVendorProxyStreamStart: (payload) =>
      window.drora.voiceVendorProxyStreamStart(payload),
    onVoiceVendorProxyStreamChunk: (handler) =>
      window.drora.onVoiceVendorProxyStreamChunk(handler),
    voiceVendorProxyStreamAbort: (payload) =>
      window.drora.voiceVendorProxyStreamAbort(payload),
    // §9.6.10 豆包流式 ASR 五方法。
    voiceAsrStreamStart: (payload) => window.drora.voiceAsrStreamStart(payload),
    voiceAsrStreamSendAudio: (chunk) => window.drora.voiceAsrStreamSendAudio(chunk),
    onVoiceAsrStreamTranscript: (handler) =>
      window.drora.onVoiceAsrStreamTranscript(handler),
    onVoiceAsrStreamState: (handler) => window.drora.onVoiceAsrStreamState(handler),
    voiceAsrStreamAbort: (payload) => window.drora.voiceAsrStreamAbort(payload),
    onUpdateReady: (callback) => window.drora.onUpdateReady(callback),
    onUpdateCheckResult: (callback) => window.drora.onUpdateCheckResult(callback),
    onUpdateStateChanged: (callback) => window.drora.onUpdateStateChanged?.(callback) ?? (() => {}),
    getUpdateState: () =>
      window.drora.getUpdateState?.() ?? Promise.resolve({ kind: "idle", enabled: true }),
    downloadUpdate: () => window.drora.downloadUpdate?.() ?? Promise.resolve(),
    cancelUpdateDownload: () => window.drora.cancelUpdateDownload?.() ?? Promise.resolve(),
    openUpdateStatusWindow: () => window.drora.openUpdateStatusWindow?.() ?? Promise.resolve(),
    getAutoUpdatePreferences: () =>
      window.drora.getAutoUpdatePreferences?.() ??
      Promise.resolve({ autoDownloadAndInstallUpdates: false }),
    setAutoDownloadAndInstallUpdates: (enabled) =>
      window.drora.setAutoDownloadAndInstallUpdates?.(enabled) ?? Promise.resolve(),
    getDesktopSessionActivity: () =>
      window.drora.getDesktopSessionActivity?.() ??
      Promise.resolve({ runningAgentSessionCount: 0 }),
    getDroraStdioTapDevState: () =>
      window.drora.getDroraStdioTapDevState?.() ??
      Promise.resolve({ enabled: false, visible: false, logDir: "", statePath: "" }),
    executePreinstalledToolsCommand: (command) =>
      window.drora.executePreinstalledToolsCommand!(command),
    getPreinstalledToolsState: () => window.drora.getPreinstalledToolsState!(),
    onPreinstalledToolsState: (callback) =>
      window.drora.onPreinstalledToolsState?.(callback) ?? (() => {}),
    onSettingsChanged: (callback) => window.drora.onSettingsChanged?.(callback) ?? (() => {}),
    onApplicationLocaleChanged: (callback) =>
      window.drora.onApplicationLocaleChanged?.(callback) ?? (() => {}),
    onPostUpdateReleaseNotes: (callback) => window.drora.onPostUpdateReleaseNotes(callback),
    acknowledgePostUpdateReleaseNotes: (version) =>
      window.drora.acknowledgePostUpdateReleaseNotes(version),
    skipUpdateVersion: (version) => window.drora.skipUpdateVersion?.(version) ?? Promise.resolve(),
    quitAndInstallUpdate: () => window.drora.quitAndInstallUpdate(),
    getInstalledEditors: (filePath) => window.drora.getInstalledEditors(filePath),
    getFileApplications: (target) => window.drora.getFileApplications(target),
    openFileWithApplication: (applicationId, target) =>
      window.drora.openFileWithApplication(applicationId, target),
    getApplicationIcon: (bundleId) =>
      window.drora.getApplicationIcon?.(bundleId) ?? Promise.resolve(null),
    openInEditor: (editorId, path, editorOptions) =>
      window.drora.openInEditor(editorId, path, editorOptions),
    executeDesktopCommand: (command) => window.drora.executeDesktopCommand(command),
    setApplicationLocale: (locale) => window.drora.setApplicationLocale(locale),
    setReplyLanguage: (language) => window.drora.setReplyLanguage(language),
    getSystemLocale: () =>
      window.drora.getSystemLocale?.() ??
      Promise.resolve(resolveLocaleFromLanguageTag(navigator.language)),
    setTitleBarTheme: (theme) => window.drora.setTitleBarTheme(theme),
    getDeviceId: () =>
      (window as Window & { __DRORA_DEVICE_ID__?: string }).__DRORA_DEVICE_ID__ ?? "",
  };
}
