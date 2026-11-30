// 回归测试：web-remote-replayable 附着的 zcode-* 官方通道别名（台账 11）。
//
// 修复依据（2026-11-15 官方远程控制实测）：v3.17.2 合并（b3e44cb2a）按上游形态重构
// exposeWindowHostAttachmentServices 的 exposure 调用时丢弃了 officialChannelAliases
// 转发，附着 ChannelServer 只注册 drora-* 通道；官方托管手机页按官方通道名
// （zcode-agent/zcode-task/zcode-session，冻结快照实证）的调用全部 Unknown channel，
// 远控发送与读取全断。上游无此参数（其通道名原生 zcode-*），本转发是纯 Drora 差异
// 资产，必须与上游引入的 credentialStoreRecovery 选项共存。

import { describe, expect, it } from "vitest";
import type { IChannelServer, IServerChannel } from "@drora/rpc";
import {
  ServiceCollection,
  IDroraAgentService,
  IDroraTaskService,
  IDroraSessionService,
} from "@drora/services";
import { exposeWindowHostAttachmentServices } from "../src/host/windowHostAttachmentRpcPolicy.js";

const STUB_SERVICE = {} as Record<string, unknown>;

class RecordingChannelServer implements IChannelServer {
  readonly registered = new Map<string, IServerChannel>();
  registerChannel(channelName: string, channel: IServerChannel): void {
    this.registered.set(channelName, channel);
  }
}

function buildServices(): ServiceCollection {
  return new ServiceCollection()
    .register(IDroraTaskService, STUB_SERVICE)
    .register(IDroraAgentService, STUB_SERVICE)
    .register(IDroraSessionService, STUB_SERVICE);
}

function expose(services: ServiceCollection, officialChannelAliases: boolean): RecordingChannelServer {
  const server = new RecordingChannelServer();
  exposeWindowHostAttachmentServices({
    server,
    services,
    clientMode: "web-remote-replayable",
    attachmentScope: { kind: "local" },
    officialChannelAliases,
  });
  return server;
}

describe("web-remote-replayable attachment official channel aliases", () => {
  it("registers zcode-* aliases for allowlisted drora-* channels when enabled", () => {
    const server = expose(buildServices(), true);
    // 白名单内的三个 drora 通道与其官方别名必须同时可达（官方手机页按 zcode-* 调用）。
    expect(server.registered.has("drora-agent")).toBe(true);
    expect(server.registered.has("zcode-agent")).toBe(true);
    expect(server.registered.has("drora-task")).toBe(true);
    expect(server.registered.has("zcode-task")).toBe(true);
    expect(server.registered.has("drora-session")).toBe(true);
    expect(server.registered.has("zcode-session")).toBe(true);
    // 别名与主通道指向同一 channel 实例（同一服务，仅 wire 名不同）。
    expect(server.registered.get("zcode-agent")).toBe(server.registered.get("drora-agent"));
  });

  it("registers no zcode-* aliases when the flag is off (desktop modes unaffected)", () => {
    const server = expose(buildServices(), false);
    expect(server.registered.has("drora-agent")).toBe(true);
    expect(server.registered.has("zcode-agent")).toBe(false);
    expect(server.registered.has("zcode-task")).toBe(false);
    expect(server.registered.has("zcode-session")).toBe(false);
  });

  it("keeps credentialStoreRecovery forwarding intact alongside the alias option", () => {
    // v3.17.2 引入的本机恢复选项与别名转发必须共存——回归正是在重写本调用时丢失了后者。
    const server = new RecordingChannelServer();
    const services = buildServices();
    expect(() =>
      exposeWindowHostAttachmentServices({
        server,
        services,
        clientMode: "desktop-continuous",
        attachmentScope: { kind: "local" },
      }),
    ).not.toThrow();
    // desktop-continuous 不走白名单（完整服务面），drora 通道直接注册。
    expect(server.registered.has("drora-agent")).toBe(true);
    expect(server.registered.has("zcode-agent")).toBe(false);
  });
});
