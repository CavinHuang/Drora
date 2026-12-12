import { fork } from "node:child_process";
import { createRequire } from "node:module";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { describeError, suiteError, workerLaunch } from "./win-parity-isolated-results.mjs";

export class NativeCallError extends Error {}

function startWorker(addonPath, side) {
  const { args, env } = workerLaunch(addonPath);
  const worker = fork(fileURLToPath(import.meta.url), args, {
    env,
    execArgv: [],
    stdio: ["ignore", "ignore", "ignore", "ipc"],
    serialization: "advanced",
  });
  let pending;
  let failure;
  const fail = (detail) => {
    failure ??= suiteError(`${side} addon worker：${detail}`);
    pending?.reject(failure);
  };
  // worker 的 error 事件的文案可能带着模块路径：只报种类与文案长度（2026-12-12，台账 114 第三轮返修）。
  worker.on("error", (error) => fail(describeError(error)));
  worker.on("exit", (code, signal) => fail(`提前退出（${code ?? signal}）`));
  worker.on("disconnect", () => fail("IPC 已断开"));
  worker.on("message", (message) => {
    if (message.fatal) fail(message.fatal);
    else pending?.resolve(message);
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
        if (error) fail(error.message);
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
    process.send({ fatal: `addon 不可加载（${error.code ?? error.name}）` });
  }
}
