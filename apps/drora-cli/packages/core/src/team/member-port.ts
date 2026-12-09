import { createExploreSubagentPort } from "../subagent/runner.js";
import type {
  SubagentPort,
  SubagentSendMessageOptions,
  SubagentSendMessageRequest,
  SubagentSendMessageResult,
} from "@drora/contracts";
import { SessionEventType } from "@drora/contracts";
import { createTeamMemberRunExploreAgent, type TeamMemberBinding } from "./member-runtime.js";
import type { AgentRuntimeInternal } from "../runtime/internal.js";
import type { AgentRuntimeDeps } from "../runtime/types.js";
import type { ToolRegistry } from "../tool/registry.js";
import { isTerminalRuntimeTask, type RuntimeTaskRegistry } from "../runtime-task/registry.js";

/**
 * TeamHub 私有 team 化 SubagentPort（v2 核心，spec §11）：
 * `createExploreSubagentPort` 的 `runExploreAgent` 是必传构造回调——传我们的
 * member-runtime 构造回调，复用 runner.ts 全部未修改生命周期（后台结算/消息复活/
 * abort 级联/watchdog）。团队性由「走哪个端口」承载：Agent 工具走的默认端口一字不动。
 */

/** 上一轮收尾信号的存活保护上限（与 install `settleMemberTask` 的既有上限同值）。 */
const RUN_FINISH_GUARD_MS = 30_000;

interface RunFinishSignal {
  finished: Promise<void>;
  resolve: () => void;
}

export interface TeamMemberPortFactoryInput {
  lead: AgentRuntimeInternal;
  leadDeps: AgentRuntimeDeps;
  registry: ToolRegistry;
  resolveMemberBinding: (agentId: string) => TeamMemberBinding | undefined;
  runtimeTaskRegistry?: RuntimeTaskRegistry;
  /**
   * agentId 预分配工厂（透传 runner 的 createAgentId）。install 在 launch 前预分配
   * agentId 并预登记装配期绑定：成员首回合构造（roster 尚未 confirmMemberSpawned）
   * 才能按 spec §8.1 读到成队定死的权限模式，而不是回退 lead 当前模式。缺省由
   * runner 自行生成（测试注入路径行为不变）。
   */
  createAgentId?: () => string;
}

export function createTeamMemberPort(input: TeamMemberPortFactoryInput): SubagentPort {
  const { lead, leadDeps } = input;
  // 上游 4.2.0 合并适配（2026-12-09，specs/agents-team.md「上游 v4.2.0 合并适配」规则 4）：
  // 注册表标终态先于这一轮在 agentId 名下的工作结束，收尾结束前运行器拒绝恢复终态成员
  // （sendMessageToLocalAgent 的 previous_run_stopping）。终态边缘触发的自动派发正好落在
  // 这个窗口里。这里给每个 agentId 留一个「本轮收尾信号」：runExploreAgent 被调用时建立，
  // 本端口的 emitParentEvent 包装转发完本轮 SubagentStopped 之后的下一个宏任务里解除——
  // 上游两份收尾函数在发出该事件后没有新的 await，此时这一轮已经结束。
  const runFinishSignals = new Map<string, RunFinishSignal>();
  const beginRun = (agentId: string): void => {
    // 同一 agentId 的新一轮开始：旧信号若还在（不应发生），先放行等它的调用方。
    runFinishSignals.get(agentId)?.resolve();
    let resolve!: () => void;
    const finished = new Promise<void>((done) => {
      resolve = done;
    });
    runFinishSignals.set(agentId, { finished, resolve });
  };
  const finishRun = (agentId: string): void => {
    const signal = runFinishSignals.get(agentId);
    if (signal === undefined) return;
    runFinishSignals.delete(agentId);
    signal.resolve();
  };
  const waitRunFinished = async (agentId: string): Promise<void> => {
    const signal = runFinishSignals.get(agentId);
    if (signal === undefined) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const guard = new Promise<"timeout">((resolve) => {
        timer = setTimeout(() => resolve("timeout"), RUN_FINISH_GUARD_MS);
      });
      const outcome = await Promise.race([signal.finished.then(() => "finished" as const), guard]);
      if (outcome === "timeout") {
        // 只是存活保护：照常交给运行器，由它按自己的判定决定接受还是拒绝。
        lead.logger?.warn("agents team: member previous run did not finish in time", {
          event: "agents_team.member_run_finish_timeout",
          module: "core.agentsTeam",
          sessionId: lead.sessionId,
          agentId,
        });
      }
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  };
  const runMember = createTeamMemberRunExploreAgent({
    lead,
    leadDeps,
    registry: input.registry,
    resolveMemberBinding: input.resolveMemberBinding,
  });
  const port = createExploreSubagentPort({
    logger: lead.logger,
    inactivityTimeoutMs: lead.config.subagents?.inactivityTimeoutMs,
    autoBackgroundMs: lead.config.subagents?.autoBackgroundMs,
    outputRootDir: lead.config.subagents?.outputRootDir,
    getAgentDefinitions: lead.getAgentDefinitions,
    ...(lead.config.subagents?.builtInModelSelectionOverrides === undefined
      ? {}
      : { builtInModelSelectionOverrides: lead.config.subagents.builtInModelSelectionOverrides }),
    runtimeTaskRegistry: input.runtimeTaskRegistry,
    ...(input.createAgentId === undefined ? {} : { createAgentId: input.createAgentId }),
    emitParentEvent: async (event, traceContext) => {
      const { isStaleBranchRuntimeTaskEvent } = await import("../runtime/methods/runtime-command-generation.js");
      const agentId =
        event.type === SessionEventType.SubagentStopped
          ? (event.payload as { agentId?: string } | undefined)?.agentId
          : undefined;
      if (isStaleBranchRuntimeTaskEvent(lead, event)) {
        if (agentId !== undefined) setTimeout(() => finishRun(agentId), 0);
        return;
      }
      await lead.appendEvent(event, traceContext);
      if (agentId !== undefined) setTimeout(() => finishRun(agentId), 0);
    },
    enqueueParentTaskNotification: (notification) => {
      lead.enqueueBackgroundTaskNotification({
        originMeta: notification.originMeta,
        taskId: notification.taskId,
        text: notification.text,
        traceContext: notification.traceContext,
      });
      return undefined;
    },
    runExploreAgent: (request, runOptions) => {
      beginRun(request.agentId);
      return runMember(request, runOptions);
    },
  });
  const send = port.sendMessage?.bind(port);
  return {
    ...port,
    ...(send === undefined
      ? {}
      : {
          sendMessage: async (
            request: SubagentSendMessageRequest,
            options?: SubagentSendMessageOptions,
          ): Promise<SubagentSendMessageResult> => {
            // 只等终态成员（恢复路径）；运行中的成员走 steer，不等。
            const target = input.runtimeTaskRegistry?.get(request.to);
            if (target !== undefined && isTerminalRuntimeTask(target)) {
              await waitRunFinished(request.to);
            }
            return send(request, options);
          },
        }),
  };
}
