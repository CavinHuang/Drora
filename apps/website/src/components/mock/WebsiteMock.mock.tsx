/**
 * 官网 hero「真组件 mock」入口。
 *
 * 按 .zcode/workflow-tmp/mock-recipe.md 配方挂 provider 森林
 * （Intl + Tooltip + TabStore + Services + Platform），内部渲染真实 packages/ui 组件：
 * 侧栏 WorkspaceSidebarItem/TaskList、聊天流 ConversationTimeline。
 *
 * 由 scripts/generate-hero-mock.mjs 构建期经 esbuild + renderToStaticMarkup 烘焙为
 * hero-mock.generated.html（无 JS 兜底壳）；线上由 HeroMockSlot 在客户端挂载本组件
 * 换掉静态壳（ConversationTimeline 虚拟化需运行时测高才能出行；挂载门规避
 * Date.now() 相对时间的水合失配，见 specs/website.md）。渲染期不调用任何服务方法；
 * 产品 UI 变更后重跑 pnpm --filter @drora/website generate:hero-mock。
 *
 * 站点侧 chrome（mock-wrap 容器 / 交通灯 / 三栏栅格 / 顶栏）沿用 legacy 类名，
 * 由 public/assets/css/style.css 提供样式。顶栏/composer 图标为参考站 lucide
 * 图标的逐字 path 复刻（stroke 1.5/2 与 size 对齐）。
 */
import {
  DroraIntlProvider,
  PlatformProvider,
  ServiceProvider,
  TabStoreProvider,
  TooltipProvider,
  type IServiceAccessor,
} from "@drora/ui/website-hero";
import { ChatPromptEditor, ConversationTimeline } from "@drora/ui/website-hero";
import type { IPlatformService } from "@drora/shared";
import { activeHeroWorkspace, heroChatRows, heroComposer, heroTopbar } from "./mock-data.mock";
import { HeroSidebar } from "./HeroSidebar.mock";
import { RightPanelCards } from "./RightPanelCards.mock";
import type { ReactNode } from "react";

// 挂载期服务契约（specs/website.md「Mount-time service contract of the mock」）：产品组件允许在
// 挂载 effect 里触碰服务，被挂载树触达的服务必须提供 no-op 桩；settingService 缺席时
// useSettings 有 unavailableSettingsStore 兜底（配方 §2.1）。
// 修复原因（2026-11-28，v4.0.0 合并后）：ChatPromptEditor 挂载时
// ① fileMentionProvider 订阅 broadcastService.onMessage——undefined 直接 TypeError，被
//    Next 错误边界接住，线上首页整页变成 Application error（边界接管还会卸载页面正文，
//    连带 legacy main.js 的 initHeader 取不到 #siteHeader 二次抛错）；
// ② subagents 上下文缓存以 subagentsService 作 WeakMap 键——undefined 入键抛
//    Invalid value used as weak map key。此前「渲染期不调用任何服务方法」只对
//    renderToStaticMarkup（不跑 effect）成立。契约由 check-website --out 的运行时冒烟守住。
type BroadcastStub = Pick<IServiceAccessor["broadcastService"], "onMessage">;
type SubagentsStub = Pick<IServiceAccessor["subagentsService"], "list" | "setEnabled">;

// 永不投递的广播订阅：挂载期会订阅 state:projects 等频道，mock 没有状态变更可通知。
const neverEmittingBroadcast: BroadcastStub = {
  onMessage: () => ({ dispose() {} }),
};
// 空的子智能体清单：必须是真实对象（上下文缓存拿它作 WeakMap 键），形态按 AgentsListResult。
const emptySubagents: SubagentsStub = {
  list: async () => ({
    agents: [],
    userAgents: [],
    pluginAgents: [],
    capability: { userScopeAvailable: true },
  }),
  setEnabled: async () => {},
};

const mockServices = {
  settingService: undefined,
  broadcastService: neverEmittingBroadcast,
  subagentsService: emptySubagents,
  botsService: undefined,
  droraAgentService: undefined,
} as unknown as IServiceAccessor;

const mockPlatform = {} as unknown as IPlatformService;

type IconProps = { size?: number; sw?: number };

function Svg({ size = 16, sw = 1.5, children }: IconProps & { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={sw}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

/** 参考站顶栏 lucide 图标逐字 path（panel-left-close / arrow-left / arrow-right）。 */
const PanelLeftCloseIcon = () => (
  <Svg>
    <rect width="18" height="18" x="3" y="3" rx="2" />
    <path d="M9 3v18" />
    <path d="m16 15-3-3 3-3" />
  </Svg>
);
const ArrowLeftIcon = () => (
  <Svg>
    <path d="m12 19-7-7 7-7" />
    <path d="M19 12H5" />
  </Svg>
);
const ArrowRightIcon = () => (
  <Svg>
    <path d="M5 12h14" />
    <path d="m12 5 7 7-7 7" />
  </Svg>
);
/** 顶栏右侧簇：square-chart-gantt / square-terminal / panel-right-open（参考站逐字）。 */
const SquareChartGanttIcon = () => (
  <Svg>
    <rect width="18" height="18" x="3" y="3" rx="2" />
    <path d="M9 8h7" />
    <path d="M8 12h6" />
    <path d="M11 16h5" />
  </Svg>
);
const SquareTerminalIcon = () => (
  <Svg>
    <path d="m7 11 2-2-2-2" />
    <path d="M11 13h4" />
    <rect width="18" height="18" x="3" y="3" rx="2" ry="2" />
  </Svg>
);
const PanelRightOpenIcon = () => (
  <Svg>
    <rect width="18" height="18" x="3" y="3" rx="2" />
    <path d="M15 3v18" />
    <path d="m10 15-3-3 3-3" />
  </Svg>
);
const ChevronDownIcon = ({ size = 14 }: IconProps) => (
  <Svg size={size}>
    <path d="m6 9 6 6 6-6" />
  </Svg>
);
const PlusIcon = () => (
  <Svg sw={2}>
    <path d="M5 12h14" />
    <path d="M12 5v14" />
  </Svg>
);
const HandIcon = () => (
  <Svg sw={2}>
    <path d="M18 11V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2" />
    <path d="M14 10V4a2 2 0 0 0-2-2a2 2 0 0 0-2 2v2" />
    <path d="M10 10.5V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2v8" />
    <path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15" />
  </Svg>
);
const ArrowUpIcon = () => (
  <Svg sw={2}>
    <path d="m5 12 7-7 7 7" />
    <path d="M12 19V5" />
  </Svg>
);
const MoreHorizontalIcon = () => (
  <Svg sw={2}>
    <circle cx="12" cy="12" r="1" />
    <circle cx="19" cy="12" r="1" />
    <circle cx="5" cy="12" r="1" />
  </Svg>
);
/** composer 的 reasoning 档位按钮：lucide brain（参考站逐字）。 */
const BrainIcon = () => (
  <Svg sw={2}>
    <path d="M12 18V5" />
    <path d="M15 13a4.17 4.17 0 0 1-3-4 4.17 4.17 0 0 1-3 4" />
    <path d="M17.598 6.5A3 3 0 1 0 12 5a3 3 0 1 0-5.598 1.5" />
    <path d="M17.997 5.125a4 4 0 0 1 2.526 5.77" />
    <path d="M18 18a4 4 0 0 0 2-7.464" />
    <path d="M19.967 17.483A4 4 0 1 1 12 18a4 4 0 1 1-7.967-.517" />
    <path d="M6 18a4 4 0 0 1-2-7.464" />
    <path d="M6.003 5.125a4 4 0 0 0-2.526 5.77" />
  </Svg>
);
/** composer 上下文用量环（参考站同款双 circle 进度环，14,238/200,000 视觉）。 */
const UsageRingIcon = () => (
  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" aria-hidden="true">
    <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" opacity="0.25" />
    <circle
      cx="12"
      cy="12"
      r="10"
      stroke="currentColor"
      strokeWidth="4"
      opacity="0.7"
      strokeLinecap="round"
      strokeDasharray="62.83 62.83"
      strokeDashoffset="58.36"
      transform="rotate(-90 12 12)"
    />
  </svg>
);
/** 顶栏 chips 图标：folder / git-branch（参考站 lucide 逐字 path）。 */
const FolderChipIcon = () => (
  <Svg size={12}>
    <path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2" />
  </Svg>
);
const GitBranchChipIcon = () => (
  <Svg size={12}>
    <path d="M15 6a9 9 0 0 0-9 9V3" />
    <circle cx="18" cy="6" r="3" />
    <circle cx="6" cy="18" r="3" />
  </Svg>
);
/** 顶栏应用胶囊：Finder 风格双色调脸（参考站为 Finder png，此处品牌蓝近似绘制）。 */
const FinderFaceIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
    <rect x="2.5" y="2.5" width="19" height="19" rx="4.5" fill="var(--blue)" />
    <path d="M12 2.5v19" stroke="rgba(255,255,255,0.35)" strokeWidth="1" />
    <circle cx="8" cy="9.2" r="1.15" fill="#fff" />
    <circle cx="16" cy="9.2" r="1.15" fill="#fff" />
    <path
      d="M7.8 14.2c1.25 1.5 2.7 2.2 4.2 2.2s2.95-.7 4.2-2.2"
      stroke="#fff"
      strokeWidth="1.4"
      strokeLinecap="round"
    />
  </svg>
);

function HeroMockWindow() {
  return (
    // `dark`：官网常暗，让 @drora/ui 的 token（--color-background 等）在此子树取暗色值。
    // `reveal`：站点滚动渐显动画钩子（main.js IntersectionObserver 加 .in）。
    <div className="mock-wrap reveal dark" aria-hidden="true">
      <div className="mock-glow" aria-hidden="true"></div>
      <div className="window">
        <div className="win-traffic">
          <div className="traffic">
            <i className="t-red"></i>
            <i className="t-yellow"></i>
            <i className="t-green"></i>
          </div>
          {/* 参考站左簇三钮（新建任务钮在参考站为 width:0 折叠态，不复刻） */}
          <span className="tb-icon">
            <PanelLeftCloseIcon />
          </span>
          <span className="tb-arrow">
            <ArrowLeftIcon />
          </span>
          <span className="tb-arrow">
            <ArrowRightIcon />
          </span>
        </div>

        <HeroSidebar />

        <div className="win-main">
          <div className="win-card">
          <div className="win-topbar">
            <p className="wt-title">{heroTopbar.goalTitle}</p>
            <span className="chip">
              <FolderChipIcon />
              {heroTopbar.workspaceChip}
            </span>
            <span className="chip chip-branch">
              <GitBranchChipIcon />
              {heroTopbar.branchChip}
              <i className="comp-caret">
                <ChevronDownIcon size={11} />
              </i>
            </span>
            <span className="wt-more" aria-hidden="true">
              <MoreHorizontalIcon />
            </span>
            <span className="wt-spacer"></span>
            <span className="wt-icons">
              <span className="wt-pill">
                <i className="wt-icon-active">
                  <FinderFaceIcon />
                </i>
                <i className="wt-pill-caret">
                  <ChevronDownIcon size={11} />
                </i>
              </span>
              <i>
                <SquareChartGanttIcon />
              </i>
              <i>
                <SquareTerminalIcon />
              </i>
              <i>
                <PanelRightOpenIcon />
              </i>
            </span>
          </div>

          <div className="win-chat">
            <ConversationTimeline
              rows={heroChatRows}
              totalCount={heroChatRows.length}
              sessionKey="hero-mock"
              rowContext={{
                theme: "dark",
                workspacePath: activeHeroWorkspace.workspacePath,
                codePreviewSettings: {
                  lightTheme: "github-light",
                  darkTheme: "github-dark",
                  showLineNumbers: false,
                  wrapLongLines: false,
                  fontSizePx: 13,
                },
                // 文件摘要卡（turnHeader.fileChanges）展开时的明细桩：参考站同款三文件
                fetchFileChanges: async () => ({
                  files: 3,
                  additions: 734,
                  deletions: 7,
                  items: [
                    { path: "app.js", additions: 471, deletions: 0, writeCount: 1, toolNames: ["write"], patches: [] },
                    { path: "index.html", additions: 82, deletions: 9, writeCount: 2, toolNames: ["edit"], patches: [] },
                    { path: "styles.css", additions: 201, deletions: 3, writeCount: 1, toolNames: ["edit"], patches: [] },
                  ],
                }),
              }}
            />
          </div>

          {/* composer：真产品输入壳 ChatPromptEditor（Lexical，挂载门仅客户端渲染）。
              工具行走产品槽位：leadingActions=左组（＋/变更前确认）、
              submitControl=右组（用量环/模型/档位/发送），与 zai DOM 对齐 */}
          <div className="win-input">
            <ChatPromptEditor
              workspacePath={activeHeroWorkspace.workspacePath}
              taskId="hero-task-1"
              placeholder={heroComposer.placeholder}
              submitLabel={heroComposer.submitLabel}
              inputTestId="chat-input"
              onSubmit={() => {}}
              className="w-full"
              leadingActions={
                <>
                  <span className="comp-btn icon-only">
                    <span className="tr-icon">
                      <PlusIcon />
                    </span>
                    <span className="sr-only">{heroComposer.addContext}</span>
                  </span>
                  <span className="comp-btn plain">
                    <span className="tr-icon">
                      <HandIcon />
                    </span>
                    <span className="comp-label">{heroComposer.confirmEdit}</span>
                    <i className="comp-caret">
                      <ChevronDownIcon size={14} />
                    </i>
                  </span>
                </>
              }
              submitControl={
                <div className="flex items-center gap-1.5">
                  <span className="comp-btn icon-only comp-ring">
                    <UsageRingIcon />
                    <span className="sr-only">{heroComposer.usage}</span>
                  </span>
                  <span className="comp-btn plain comp-model">
                    <span className="comp-label">{heroComposer.model}</span>
                    <i className="comp-caret">
                      <ChevronDownIcon size={14} />
                    </i>
                  </span>
                  <span className="comp-btn plain">
                    <BrainIcon />
                    <span className="comp-label">{heroComposer.effort}</span>
                  </span>
                  <button
                    type="submit"
                    className="comp-send"
                    aria-label={heroComposer.submitLabel}
                  >
                    <ArrowUpIcon />
                  </button>
                </div>
              }
            />
          </div>
          </div>
        </div>

        <RightPanelCards />
      </div>
    </div>
  );
}

// provider 森林（配方 §2.1：Intl 最外、Tooltip 次之、TabStore/Services/Platform 最内）。
export function WebsiteMock() {
  return (
    <DroraIntlProvider initialLocale="zh-CN">
      <TooltipProvider>
        <TabStoreProvider>
          <ServiceProvider services={mockServices}>
            <PlatformProvider platform={mockPlatform}>
              <HeroMockWindow />
            </PlatformProvider>
          </ServiceProvider>
        </TabStoreProvider>
      </TooltipProvider>
    </DroraIntlProvider>
  );
}
