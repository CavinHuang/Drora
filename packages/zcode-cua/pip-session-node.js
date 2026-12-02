// pip-session 宿主侧客户端（契约见 ./pip-session-node.d.ts）。
// 真实实现是 windows-helper-host 模块里的会话客户端工厂（官方名 createPipSessionClient）：
// socket 连接 + pip_session_handshake 握手 + 断线重连 + 事件转发。
import { createPipSessionClient as createPipSessionClientFactory } from "./broker/server/windows-helper-host.js";
import { resolveBrokerSocketPath } from "./broker/socket-path.js";

export function createPipSessionClient(options = {}) {
  // R10：token 模型整体退役，presentationToken 透传（第十九轮接入）移除——
  // 客户端恒以 {role:"presentation"} authenticate（官方桌面宿主 out/host/index.js
  // @952535 z7 切片无 token 通道）。
  const { socketPath, env, ...rest } = options;
  return createPipSessionClientFactory({
    socketPath: socketPath ?? resolveBrokerSocketPath({ env: env ?? process.env }),
    ...rest,
  });
}
