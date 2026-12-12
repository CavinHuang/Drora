import { fork } from "node:child_process";
import { createRequire } from "node:module";
import process from "node:process";
import { fileURLToPath } from "node:url";
import {
  describeError,
  errorCode,
  suiteError,
  workerLaunch,
} from "./win-parity-isolated-results.mjs";

export class NativeCallError extends Error {}

function startWorker(addonPath, side) {
  const { args, env } = workerLaunch(addonPath);
  const worker = fork(fileURLToPath(import.meta.url), args, {
    env,
    execArgv: [],
    stdio: ["ignore", "ignore", "ignore", "ipc"],
    serialization: "advanced",
  });
  return attachWorker(worker, side);
}

// 事件与 IPC 通道的接线（拆出独立函数：用例用桩 child 直接驱动，不必 fork 真子进程）。
// 返回形状与 startWorker 相同：pid、call、stop。
export function attachWorker(worker, side) {
  let pending;
  let failure;
  const fail = (detail) => {
    failure ??= suiteError(`${side} addon worker：${detail}`);
    pending?.reject(failure);
  };
  // 修复原因（2026-12-12，台账 114 第四轮返修，第四次独立复核第 7 条）：send 的回调原先把 Node 的原始
  // 报错文案直传进日志（error.message 可能带着模块路径）。error 事件与 send 回调一律经 describeError——
  // 只给种类与文案长度（工具自己的结论性报错原样）。
  worker.on("error", (error) => fail(describeError(error)));
  worker.on("exit", (code, signal) => fail(`提前退出（${code ?? signal}）`));
  worker.on("disconnect", () => fail("IPC 已断开"));
  worker.on("message", (message) => {
    // 子进程送回的 fatal 是原始 Error 对象（advanced 序列化可送达 Error）加单独送出的错误码：父进程打印处统一经
    // describeError 出形状，子进程侧不再自己拼白名单外的 name。错误码是 Node 的固定字面量（ERR_DLOPEN_FAILED
    // 一类），不是用户数据，形如错误码才给出——排查 addon 加载失败靠它；Error 经 IPC 送达后自有属性会丢
    //（2026-12-12 实测只剩 stack 与 message），所以由子进程单独送。
    if (message.fatal) {
      const code = errorCode(message.code);
      fail(`addon 不可加载${code ? `（${code}）` : ""}：${describeError(message.fatal)}`);
    } else pending?.resolve(message);
  });

  // 宿主在单侧串行发起请求，元素引用和 DPI 等进程内状态留在各自 worker。
  const call = async (method, ...params) => {
    if (failure) throw failure;
    if (pending) throw new Error(`${side} addon worker 已有尚未完成的请求`);
    const response = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => fail(`${method} 超时`), 30000);
      pending = {
        resolve: (value) => {
          clearTimeout(timer);
          pending = undefined;
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          pending = undefined;
          reject(error);
        },
      };
      worker.send({ method, params }, (error) => {
        if (error) fail(describeError(error));
      });
    });
    if (response.error) {
      const error = new NativeCallError(response.error.message);
      error.name = response.error.name;
      throw error;
    }
    return response.value;
  };
  return {
    pid: worker.pid,
    call,
    stop: () => worker.kill(),
  };
}

export async function withNativeWorkers(paths, run) {
  const orig = startWorker(paths.orig, "官方");
  let rebuilt;
  try {
    rebuilt = startWorker(paths.rebuilt, "我方");
    const exports = await Promise.all([orig.call(null), rebuilt.call(null)]);
    const sides = [orig, rebuilt].map((worker, index) => ({
      pid: worker.pid,
      types: exports[index],
      api: Object.fromEntries(
        Object.entries(exports[index])
          .filter(([, type]) => type === "function")
          .map(([name]) => [name, (...args) => worker.call(name, ...args)]),
      ),
    }));
    return await run(...sides);
  } finally {
    orig.stop();
    rebuilt?.stop();
  }
}

if (import.meta.main) {
  // 每个 worker 只有一个 addon 路径，宿主只消费 IPC 结果。
  try {
    const native = createRequire(import.meta.url)(process.argv[2]);
    process.on("message", async ({ method, params }) => {
      let response;
      try {
        const value =
          method === null
            ? Object.fromEntries(Object.keys(native).map((key) => [key, typeof native[key]]))
            : await native[method](...params);
        response = { value };
      } catch (error) {
        response = { error: { name: error?.name, message: String(error?.message) } };
      }
      process.send(response);
    });
  } catch (error) {
    // 修复原因（2026-12-12，台账 114 第四轮返修，第四次独立复核第 7 条）：原先在子进程侧拼好
    //「addon 不可加载（code/name）」字符串——白名单外的 name 可能带着模块路径或界面内容。现在送
    // 原始 Error 对象，形状（种类与文案长度）统一由父进程的 describeError 决定；错误码形如 Node 的
    // 固定字面量才单独送出（errorCode）。
    process.send({ fatal: error, code: errorCode(error?.code) });
  }
}
