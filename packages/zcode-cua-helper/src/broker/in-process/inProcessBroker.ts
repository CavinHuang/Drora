// 还原自发行 bundle（官方 4.0.0）：/Applications/ZCode.app/Contents/Resources/glm/packages/node-repl-host/dist/mcp/server.js
// 122016–122061 行，字节 4990281–4992005；sha256 d82509515dc5e616c7c9da7c3d0cb96b45b613f694bdedbf10c357addefc6b38。
// 官方源模块头 packages/zcode-cua/dist/broker/server/inProcessBroker.js。

import { mintBrokerSocketPath } from "@drora/drora-cua/broker/socketPath";
import { HELPER_ADDON_ENV } from "../helperConstants.js";
import { createCuaControllerCoordinator } from "../server/controllerCoordinator.js";
import { createCuaControllerLease } from "../server/controllerLease.js";
import { loadRealNativeAddon } from "../server/helperAddonLoader.js";
import { runHelper } from "../server/helperMain.js";
import { createDefaultHelperPidEvidenceProvider } from "../server/helperReaper.js";
import { createNodeSystemSurface } from "../server/nodeSystemSurface.js";
import { helperRuntimeLogger } from "./helperRuntimeLogger.js";
import type {
  InProcessComputerUseBroker,
  StartInProcessComputerUseBrokerOptions,
} from "./index.js";
import type { InProcessEngineLogger } from "./types.js";

interface AssemblyOptions extends StartInProcessComputerUseBrokerOptions {
  logger?: InProcessEngineLogger;
  loadNative?: () => unknown;
}

var IN_PROCESS_CONTROLLER_VARIANT = "standalone";
var IN_PROCESS_DISPLAY_NAME = "ZCode CLI";
var IN_PROCESS_VERSION = "in-process";
export async function startInProcessComputerUseBroker(options: AssemblyOptions = {}): Promise<InProcessComputerUseBroker> {
  const env = options.env ?? process.env;
  const addonEnv = options.addonPath ? { ...env, [HELPER_ADDON_ENV]: options.addonPath } : env;
  const native: unknown = (options.loadNative ?? (() => loadRealNativeAddon({ env: addonEnv })))();
  const socketPath = options.socketPath ?? mintBrokerSocketPath({ env });
  const controller = createCuaControllerCoordinator({
    lease: createCuaControllerLease({ env }),
    owner: {
      pid: process.pid,
      appIdentity: { bundleId: null, name: IN_PROCESS_DISPLAY_NAME, teamId: null },
      variant: IN_PROCESS_CONTROLLER_VARIANT,
      version: IN_PROCESS_VERSION,
      socketPath,
      helperPath: process.execPath
    },
    visuals: native,
    wantsGhostCursor: false,
    wantsGhostCapture: false,
    wantsPip: false,
    helperPidEvidence: createDefaultHelperPidEvidenceProvider({ env })
  });
  const running: InProcessComputerUseBroker = await runHelper({
    native,
    system: createNodeSystemSurface(),
    socketPath,
    startupClaimTtlMs: 0,
    logger: options.logger ?? helperRuntimeLogger(),
    admitControllerAction: controller.admitAction,
    getControllerStatus: controller.status,
    takeoverController: controller.takeover,
    stopController: controller.stop,
    releaseController: controller.release,
    isController: controller.ownsLease
  });
  return {
    socketPath: running.socketPath,
    stop: async () => {
      await controller.release().catch(() => void 0);
      await running.stop();
    }
  };
}
