"use strict";

const { setTimeout: delay } = require("node:timers/promises");
// 工具自己的结论性报错（suiteError）与异常种类白名单（errorKind）的单一出处，与能力套件、矩阵、fork E2E 入口同一份。
const { suiteError, errorKind } = require("./win-parity-isolated-errors.cjs");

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
// interactive：探测结果 true／false；null＝探测失败。outcome：{ error } 调用抛出的异常，或 { apps } 调用没有抛异常时的返回值。
// failClosedReason：被测 Helper 的入口文件里声明的 FAIL_CLOSED_REASON 原文。
// 契约不成立时抛错；成立时返回 "interactive" 或 "non-interactive"（走的是哪一半契约）。
// 错误信息只描述形状，不复述应用清单与异常文案。
// 修复原因（2026-12-12，台账 114 第二轮返修，第二次独立复核查出）：e2e-fork-win.cjs 原先只在 list_applications 抛异常的
// 分支里核对「非交互必须以官方文案拒绝」；探测明确是 non-interactive、Helper 却返回了应用数组时，照样能走到 pass:true。
// 第三轮返修（第三次独立复核查出）：探测失败返回 null 时这里仍接受数组——非交互会话若恰好探测失败，伪造的应用数组
// 仍能通过；已探明非交互时，拒绝文案用 includes(前缀) 判断，夹带官方片段的其它异常也会被当成官方拒绝。
// 现在探测失败即判失败；拒绝文案必须逐字等于「list_applications: 」加官方文案（callBrokerMethod 只把 message
// 交给调用方，错误码在那里已被丢弃，所以能核对的只有文案）。

// 修复原因（2026-12-12，台账 114 第四轮返修，第四次独立复核第 7 条）：交互分支原先原样输出
// outcome.error?.name——白名单外的 name（子类名）可能带着模块路径或界面内容。现在种类只认白名单（errorKind，
// 与能力套件、矩阵、fork E2E 入口同一份名单），文案只给长度。
// 这里的报错都是工具自己的结论（只描述形状，不带应用清单与异常文案原文），一律用 suiteError 构造：fork E2E 的入口
// 经 describeError 原样打印它们。本轮第一版仍是普通 Error，入口只能打印「种类与文案长度」，结论反而看不到。
function assertListApplicationsSessionContract(interactive, outcome, failClosedReason) {
  if (interactive !== true && interactive !== false) {
    throw suiteError(
      "会话探测失败：list_applications 的会话契约无从判定（isInteractiveSession 没有返回 true 或 false）",
    );
  }
  const shapeOf = (apps) =>
    Array.isArray(apps) ? `长度 ${apps.length} 的数组` : apps === null ? "null" : typeof apps;
  const messageOf = (error) => String(error?.message ?? error);
  if (interactive === false) {
    if (!outcome.error) {
      throw suiteError(
        `非交互会话的 list_applications 必须按官方语义 fail-closed 拒绝，实际返回了${shapeOf(outcome.apps)}`,
      );
    }
    const expected = `list_applications: ${failClosedReason}`;
    const message = messageOf(outcome.error);
    if (message !== expected) {
      throw suiteError(
        `非交互会话的 list_applications 拒绝了，但拒绝文案与官方 fail-closed 文案不逐字相同（官方 字符串(${expected.length})／实际 字符串(${message.length})）`,
      );
    }
    return "non-interactive";
  }
  if (outcome.error) {
    throw suiteError(
      `交互会话的 list_applications 抛出了异常（${errorKind(outcome.error)}，文案 字符串(${messageOf(outcome.error).length})）`,
    );
  }
  if (!Array.isArray(outcome.apps)) {
    throw suiteError(
      `list_applications 未返回数组：${outcome.apps === null ? "null" : typeof outcome.apps}`,
    );
  }
  return "interactive";
}

module.exports = {
  recordHelperControl,
  shutdownEvidence,
  watchHelperExit,
  shutdownHelper,
  assertListApplicationsSessionContract,
};
