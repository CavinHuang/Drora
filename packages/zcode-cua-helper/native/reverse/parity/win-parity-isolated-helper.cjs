"use strict";

const { setTimeout: delay } = require("node:timers/promises");

const CONTROL_PROTOCOL = "zcode-cua-windows-dev/v1";

function recordHelperControl(messages, msg) {
  if (
    msg?.protocol !== CONTROL_PROTOCOL ||
    typeof msg.type !== "string" ||
    messages.includes(msg.type)
  )
    return false;
  messages.push(msg.type);
  return true;
}

function shutdownEvidence(sent, exit) {
  const code = exit?.code ?? null;
  const signal = exit?.signal ?? null;
  const natural = sent && !!exit && signal === null && code !== null;
  return { code, signal, natural, pass: natural && code === 0 };
}

function watchHelperExit(child) {
  // 先订阅 exit/error 再等 ready，覆盖 spawn 失败和 shutdown 前已退出的竞态。
  let observed;
  const ended = new Promise((resolve) => {
    child.once("exit", (code, signal) => {
      observed = { code, signal };
      resolve(observed);
    });
    child.on("error", (error) => {
      observed ??= { error };
      resolve(observed);
    });
  });
  return { ended, observed: () => observed };
}

async function shutdownHelper(child, lifecycle, timeoutMs) {
  const timer = new AbortController();
  let sent = false;
  let exit;
  try {
    const expired = delay(timeoutMs, null, { signal: timer.signal });
    if (!lifecycle.observed() && child.connected) {
      const send = new Promise((resolve) => {
        try {
          child.send({ protocol: CONTROL_PROTOCOL, type: "shutdown" }, (error) => resolve(!error));
        } catch {
          resolve(false);
        }
      });
      sent = await Promise.race([
        send,
        lifecycle.ended.then(() => false),
        expired.then(() => false),
      ]);
    }
    exit = sent ? await Promise.race([lifecycle.ended, expired]) : lifecycle.observed();
  } finally {
    timer.abort();
  }
  if (exit) return shutdownEvidence(sent, exit);

  // 超时或发送失败属于失败，终止后记录观测到的退出状态。
  if (!lifecycle.observed()) child.kill("SIGKILL");
  const cleanupTimer = new AbortController();
  try {
    const killed = await Promise.race([
      lifecycle.ended,
      delay(1000, null, { signal: cleanupTimer.signal }),
    ]);
    return shutdownEvidence(false, killed);
  } finally {
    cleanupTimer.abort();
  }
}

// list_applications 的会话契约（官方语义：非交互会话 fail-closed 拒绝，不得伪造应用列表）。
// 修复原因（2026-12-12，台账 114 第二轮返修，第二次独立复核查出）：e2e-fork-win.cjs 原先只在 list_applications 抛异常的
// 分支里核对「非交互必须以官方文案拒绝」；探测明确是 non-interactive、Helper 却返回了应用数组时，照样能走到 pass:true。
// interactive：探测结果 true／false；null＝探测失败（调用方按交互口径从严）。apps：调用没有抛异常时的返回值。
// 契约不成立时抛错；成立时返回应用条数。错误信息只描述形状，不复述应用清单。
function assertListApplicationsSessionContract(interactive, apps) {
  if (interactive === false) {
    const shape = Array.isArray(apps)
      ? `长度 ${apps.length} 的数组`
      : apps === null
        ? "null"
        : typeof apps;
    throw new Error(
      `非交互会话的 list_applications 必须按官方语义 fail-closed 拒绝，实际返回了${shape}`,
    );
  }
  if (!Array.isArray(apps)) {
    throw new Error(`list_applications 未返回数组：${apps === null ? "null" : typeof apps}`);
  }
  return apps.length;
}

module.exports = {
  recordHelperControl,
  shutdownEvidence,
  watchHelperExit,
  shutdownHelper,
  assertListApplicationsSessionContract,
};
