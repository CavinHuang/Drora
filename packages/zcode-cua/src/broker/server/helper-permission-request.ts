// oxlint-disable-file -- host 侧权限请求：通过 LaunchServices 拉起 Helper 的
// `--permission-request <kind>` 模式（Helper 侧实现见 packages/zcode-cua-helper
// src/broker/server/helperMain.ts 的 runAccessibilityPermissionRequest /
// runScreenRecordingPermissionRequest，由本模块的 open 参数契约驱动）。
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { execFile } from "node:child_process";
import process from "node:process";
import { randomUUID } from "node:crypto";
import { brokerRuntimeDir } from "../socket-path.js";
// 还原修复：LaunchServices 发射（open）必须走官方 env 白名单净化，禁止把宿主
// process.env 原样传给 execFile。官方证据：官方桌面宿主 out/host/index.js
// @854210 t9（sanitizeHelperLaunchEnv，白名单集合 jMe @853941：HOME/TMPDIR/TMP/
// TEMP/USER/LOGNAME/SHELL/TERM/LANG/LC_ALL/LC_CTYPE/__CF_USER_TEXT_ENCODING/
// ZCODE_CUA_PIP_DEBUG + LC_* 前缀，PATH 固定为 bQ @844845 "/usr/bin:/bin:
// /usr/sbin:/sbin"）；官方所有 LaunchServices 发射均套用——$Me（openHelperApp）
// 传 {env:t9(e.env)}，preflight QQ @853672 传 t9(void 0)。本模块 open -W 拉起
// Helper 属同类发射，套用同款 sanitizeHelperLaunchEnv（官方 t9，见 helper-launcher.ts）。
// 注意仅发射边界净化：sentinel 目录解析（brokerRuntimeDir）仍用原始 env，
// 与官方一致（t9 只出现在 exec options，不污染调用方 env 语义）。
import { sanitizeHelperLaunchEnv } from "./helper-launcher.js";

const LAUNCH_CANCEL_DIR_NAME = ".permission-request";
const DEFAULT_REQUEST_TIMEOUT_MS = 8000;

export interface HelperPermissionRequestOptions {
  /** Helper .app 路径（必须已通过安装校验） */
  appPath: string;
  /** 请求超时；open -W 等 Helper 进程退出 */
  timeoutMs?: number;
  env?: NodeJS.ProcessEnv;
}

export interface HelperPermissionRequestResult {
  ok: boolean;
  reason?: string;
}

/** 在 Helper 的 .launch-cancel 同级目录准备本次请求的哨兵目录。 */
function requestRuntimeDir(env: NodeJS.ProcessEnv): string {
  const dir = join(brokerRuntimeDir(env), LAUNCH_CANCEL_DIR_NAME);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

/**
 * 通过 LaunchServices（`open -W`）以请求模式拉起 Helper，让 Helper 进程内的原生
 * 插件触发 TCC 提示。返回 ok=true 表示请求已成功递交给 Helper（提示已弹出），
 * 不代表用户已授权；授权结果以 permission_status 查询为准。
 */
export async function requestHelperPermissionViaLaunchServices(
  permission: "accessibility" | "screen_recording",
  options: HelperPermissionRequestOptions,
): Promise<HelperPermissionRequestResult> {
  const env = options.env ?? process.env;
  const timeoutMs = options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  const deadlineEpochMs = Date.now() + timeoutMs;
  const cancelFilePath = join(
    requestRuntimeDir(env),
    `.permission-request-${randomUUID()}.sentinel`,
  );
  const args = [
    "-W",
    "-n",
    "-g",
    options.appPath,
    "--args",
    "--permission-request",
    permission,
    "--permission-request-deadline-epoch-ms",
    String(deadlineEpochMs),
    "--permission-request-cancel-file",
    cancelFilePath,
  ];
  return new Promise((resolveRequest) => {
    // 还原修复：env 经官方白名单净化（Uz=t9）后再传 execFile，见文件头注释的官方证据。
    execFile("/usr/bin/open", args, { env: sanitizeHelperLaunchEnv(env), timeout: timeoutMs, killSignal: "SIGKILL" }, (error) => {
      if (error) {
        resolveRequest({
          ok: false,
          reason: `Failed to launch ${options.appPath} for ${permission} permission request: ${error.message}`,
        });
        return;
      }
      resolveRequest({ ok: true });
    });
  });
}

export async function requestHelperAccessibilityPermissionViaLaunchServices(
  options: HelperPermissionRequestOptions,
): Promise<HelperPermissionRequestResult> {
  return requestHelperPermissionViaLaunchServices("accessibility", options);
}

export async function requestHelperScreenRecordingPermissionViaLaunchServices(
  options: HelperPermissionRequestOptions,
): Promise<HelperPermissionRequestResult> {
  return requestHelperPermissionViaLaunchServices("screen_recording", options);
}
