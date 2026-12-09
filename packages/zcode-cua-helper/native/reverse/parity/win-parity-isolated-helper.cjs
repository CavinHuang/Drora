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

module.exports = { recordHelperControl, shutdownEvidence, watchHelperExit, shutdownHelper };
