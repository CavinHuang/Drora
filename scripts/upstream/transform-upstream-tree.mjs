#!/usr/bin/env node
// 上游树正向改名转换：zcode 命名空间 → drora 命名空间。
// 规则唯一权威：specs/drora-rename.md（有序替换表 + 豁免区 + 占位保护）；
// 占位保护清单还固化了 v3.15.1 集成产品树（780721e7）逐案核对的 wire 契约
// （docs/upstream/zcode-v3.16.1-golden.md 记录依据）。
// 供 v3.16.1 分段合并（specs/upstream-v3.16.1-migration.md）做逐文件三方合并的 base/theirs 预处理。
//
// 用法：node scripts/upstream/transform-upstream-tree.mjs --ref <git-ref> --out <dir> [--quiet]
// 也被 merge-dryrun.mjs import（mapRelPath / zones）。

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

// —— 规则 0 占位保护：外部 z.ai 基础设施 / wire 契约 / 官方锚点，改名即失效或篡改语义。
export const PLACEHOLDERS = [
  // 规则 0：先保护完整对象路径，短主机名或目录前缀占位后无法再匹配。
  "cdn-zcode.z.ai/zcode/preinstalled-tools",
  "cdn-zcode.z.ai/zcode/config/zcode-builtin.json",
  "/zcode/official-plugin/assets/zcode-guide/",
  // 官方图标对象的分开拼接形态：插件声明写成 `${OFFICIAL_PLUGIN_ASSETS_BASE_URL}/zcode-guide/icon.png`，
  // 上一条的完整路径占位匹配不到，对象目录会被兜底规则 8 改成 drora-guide / drora-site（线上 404）。
  // 2026-11-28 v4.0.0 落地后调查发现，specs/drora-rename.md「规则 0 官方资源与归档身份」已同步。
  "/zcode-guide/icon.png",
  "/zcode-site/icon.png",
  // 强更客户端配置的对象目录（docs/force-update-client-config.md）：官方 CDN 路径，改名即 404。
  // 完整路径要先于短主机名占位（2026-11-29 补，台账 78 续）。
  "cdn.zcode-ai.com/zcode/config/",
  "cdn.zcode-ai.com",
  "studio.zcode-ai.com",
  "zcode-tool-resource.json",
  "zcode/constraints.txt",
  "zcode-python-ok",
  "zcode-python",
  "zcode-soffice",
  "/__zcode_python_install__",
  "cdn-zcode.z.ai",
  "zcode.z.ai",
  "zcode\\.z\\.ai", // 正则转义形态（config/provider 模板）
  "zcode/electron/releases", // 官方桶对象目录（HEAD 11d92f9be 专门保留 zcode/ 形态）
  "/zcode/official-plugin/",
  "zcode://",
  "zcode:/",
  "x-scheme-handler/zcode",
  "x-zcode-trace-id",
  "X-Zcode-Trace-Id",
  "X-Zcode-Trace-ID",
  "x-zcode-session-type",
  "X-Zcode-Session-Type",
  "x-zcode-bot-secret",
  "X-ZCode-Mobile-Connection-Id",
  "x-zcode-mobile-connection-id",
  // 上游原文的版本头是驼峰 ZCode（a4b444514 实测）；HTTP 头名大小写不敏感，但前缀不同服务端就读不到。
  // 2026-11-29 补：此前只占位了本仓的 X-Zcode 写法，上游原文被规则 4 改成 X-Drora-App-Version。
  "X-ZCode-App-Version",
  "X-Zcode-App-Version",
  "x-zcode-app-version",
  "x-zcode-rpc-host-capability",
  "x-zcode-rpc-client-mode",
  "x-zcode-query-source",
  "X-Zcode-Query-Source",
  "x-zcode-channel",
  "x-zcode-agent",
  "X-Zcode-Agent",
  "x-zcode-intranet-token",
  "application/x-zcode-workspace-file",
  "application/x-zcode-session",
  // z.ai 后端 API 路径保留官方形态（服务端路由）；品牌叙述/本地路径随规则改名。
  // 2026-11-29 补裸段：只占位两条完整路径时，注释里的「见 zcode-plan 路由」仍被规则 8 改成 drora-plan。
  "zcode-plan",
  "zcode_type",
  "zcode/csp",
  // 官方通道别名前缀（托管手机页按官方通道名调用）。
  '"zcode-"',
  // 双 scheme 注册字面量与还原区导出的标识符（packages/zcode-cua 区仅换 scope，符号原名跨区引用）。
  '"zcode", "drora"',
  '"drora", "zcode"',
  "zcode|drora",
  "isPotentialZCodeCuaAgentMcpServer",
  "isAuthorizedOfficialZCodeCuaPluginServer",
  "omitUnbrokeredZCodeCuaAgentMcpServers",
  // 官方仓库/发行物锚点。
  "dev.zcode.app",
  "zai-org/ZCode",
  "zai-org/zcode",
  // 规则 3 的 lookahead 只保护「.zcode→.drora」这一步；兜底规则 8 仍会吃掉
  // .zcode-plugin 内的 zcode（specs/drora-rename.md 记录过的教训），显式占位。
  ".zcode-plugin",
  ".zcode-plugin-seed.json",
  // zcode-cua 双上下文：身份上下文改名（@drora/drora-cua、drora-cua@marketplace、
  // mcp__plugin_drora-cua_*）→ 规则 8b；路径/仓库/协议上下文保留 → 此处占位。
  "packages/zcode-cua",
  // CUA 插件的真实包名必须先于短占位整体保护：先保护 zcode-cua-plugin 再走规则 1，会产出
  // @drora/zcode-cua-plugin 这种两棵树都不存在的半形态（2026-11-29 补，台账 76）。
  "@zcode/zcode-cua-plugin",
  "zcode-cua-plugin",
  "zcode-cua-helper",
  "zcode-cua.git",
  "aminer.cn/codegeex/zcode-cua",
  "assets/zcode-cua/", // 官方 CDN 资产子路径（official-plugin/assets/zcode-cua/…）；
  // 注意不能写成 /zcode-cua/——会拦截 import specifier（@zcode/zcode-cua/xxx）里的 8b 规则，
  // 产出 @drora/zcode-cua 半形态（核查一发现的缺陷）
  "bump-zcode-cua-producer",
  "sync-skill-from-zcode-cua",
  "zcode-cua-windows-dev",
  // 还原区/wire 契约字面量（specs/drora-rename.md「还原区/wire 契约字面量双名」）：
  // 文档/测试引用的是还原代码逐字产出的身份字符串，不随品牌改名；
  // 不占位会被规则 8b/8 sweep 成 drora- 名，下次上游同步 F11/F2 双名问题原样复发。
  "zcode-cua-action-receipt-v1",
  "zcode-cua-pip-session-v2",
  // 插件 UI 的扩展能力名（ext-apps hostCapabilities.experimental 与 hostContext 的键）：为 ZCode 写的
  // 插件 UI 按 zcode/… 读取，改名后读不到。2026-11-29 补（台账 77，用户口径「服务相关一律以 zcode 为准」）。
  "zcode/surface",
  "zcode/widgetState",
  "zcode/resourceSubscribe",
  "zcode/activity",
  "zcode/isSkill",
  "zcode/skillName",
  // 发往服务端的裸默认值按表达式钉（裸 "zcode" 太宽）：大模型 Coding Plan 订阅的 salesChannel、MCP 客户端名。
  'salesChannel: request.salesChannel ?? "zcode"',
  'options.clientName ?? "zcode"',
  // 同上口径的二次普查（台账 77）：项目访问令牌请求体的 clientType、BigModel 编程套餐 API Key 的名字
  // （服务端按键名识别）、MCP Apps 宿主名与插件 UI 宿主上下文、云端弹窗 hero 的消息通道名
  // （云端 bundle 内脚本按通道名过滤消息），以及测试与桩里对应的断言和响应。
  'clientType: "zcode"',
  "zcode-team-api-key",
  "zcode-api-key",
  'MCP_APPS_HOST_NAME = "zcode"',
  'hostVersion: "zcode"',
  'userAgent: "zcode"',
  "zcode-cloud-hero-v1",
  'name: "zcode", apiKey:',
  // 工件链接协议（2026-11-29，台账 77「对齐收窄」）：会话历史里的链接，官方运行时与官方插件都产出
  // zcode-artifact://；读侧在本仓兼容旧的 drora-artifact://，写入只用官方值。
  "zcode-artifact",
  // 远端握手的消息类型（桌面↔远端服务的 wire 字面量）与官方同名。
  "zcode-hello",
  // 项目级 Hook 配置文件名（工作区根的 zcode.json，与 .zcode/config.json 并列）。
  "zcode.json",
  // 工作区插件配置路径用例的 Windows 大写形态（bootstrap/tests/plugins.test.ts）：isWorkspacePluginConfigPath
  // 对 .zcode 不分大小写，项目内目录保持官方；规则 8 的大小写变体兜底会把它改成 .DRORA，
  // 转换树自己的用例就会挂（2026-11-29 补，台账 78 续）。
  ".ZCODE\\\\CONFIG.JSON",
  // 编程套餐内嵌官网读凭证的键名（zcode-plan 域通用凭证，官网按 zcodejwttoken 查 billing/balance）。
  "zcodejwttoken",
  // 插件 .mcp.json 的官方鉴权类型、官方 MCP 请求 id 与三个浏览器桥 _meta 键（为 ZCode 写的插件与
  // 官方运行时按这些键名匹配；本仓此前把它们提成了值被改名的常量）。
  "zcode_official",
  "zcode/officialMcpServerRequestId",
  "zcode/browserUse",
  "zcode/toolSurface",
  "zcode/browserTurnScreenshot",
  // 旧版配置读取器里配置文件的扩展命名空间键（读的是旧版 ZCode 配置格式，键名随文件）。
];

// —— 规则 3 收窄与负载命名空间保护（2026-11-29，台账 77「对齐收窄」）——
// .zcode 只有四类改成 .drora：① .zcodeXxx / .zcode_xxx 形态的内部属性名与日志作用域名（沿用改名，
// 不扩大本批范围）；② 用户数据目录路径（家目录标记形态、以家目录/数据根为基的 join、只出现在
// 用户目录下的一级子目录、user…Segments 属性、明细覆盖表）；③ 产品身份（Helper bundle id、远端
// 服务 launchd 标签、Android 包名由 ① 覆盖、遥测与旧版 Windows 应用数据目录名）；④ 明细覆盖表。
// 其余 .zcode 保持官方：项目内目录（.zcode/agents|skills|commands|workflows|config.json|AGENTS.md|
// workflow-drafts|workflow-runs、.zcodeignore、.zcode-site.json、.zcode-share*）、负载命名空间
// meta.zcode / data.zcode、插件 manifest 的 engines.zcode、window.zcode 全局桥、com.zcode/… 键。
const RULE3_PRODUCT_EXACT = ["dev.zcode.cua-helper", "com.hipu.zcode.server", "ai.z.zcode", "cn.aminer.zcode"];
const RULE3_RENAME_EXACT = [
  'SAVED_WORKFLOW_GLOBAL_DIR = ".zcode/workflows"', // 同一字面量在 PROJECT_DIR 下是项目级
  "*/.zcode/workspace", // 缺省工作区根在数据目录下
  ': join(baseDir, ".zcode", "cli")', // hooksService：同一行的另一支是工作区分支
  ".zcode-carry-staged.patch",
  ".zcode-carry-unstaged.patch",
  ".zcode-bundled-skills-seed.json",
  ".zcode-runtime-tool.json",
  ".zcode-install-manifest",
  ".zcode-migration-backups",
  ".zcode-plugin-seed.json",
  ".zcode-resource_probe_",
  ".zcode-recording-",
  ".zcode-dev-electron-source.json",
  ".zcode-runtime/desktop-dev",
];
const RULE3_KEEP_EXACT = ['SAVED_WORKFLOW_PROJECT_DIR = ".zcode/workflows"', 'workspacePath ? join(baseDir, ".zcode")'];
const HOME_MARKER_RE = /(~\/|\$\{?HOME\}?\/|\$\{home\}\/|\{home\}\/|<home>\/|\/root\/|\$R9\\|%USERPROFILE%[\\/])\.zcode(?![A-Za-z0-9_-])/g;
const HOME_JOIN_RE = /\b(?:join|resolve|resolvePath)\((?:[^;]*?)(["'])\.zcode(?![A-Za-z0-9_-])/g;
// 调用实参里出现家目录/数据根线索（homedir()、home、homeDirectory、resolveUserHomeDir()、dataBaseDir、
// 字面量 "home" 等）即用户目录：覆盖 join(dir, "home", ".zcode", …) 这类嵌套写法。
const HOME_HINT_RE = /(?:^|[^A-Za-z_])(?:homedir\(\)|getDataBaseDir\(\)|[A-Za-z]*[dD]ataBaseDir|[A-Za-z]*[hH]ome[A-Za-z]*|HOME|baseDir|E2E_HOME_DIR)(?![A-Za-z_])/;
const USER_SEGMENTS = "cli|v2|server|mailbox|tmp|computer-use|runtime|worktrees|beta|db|workspace|security|crash";
const USER_SEGMENT_CALL_RE = new RegExp(String.raw`\.zcode(["'\`],\s*["'\`])(?:${USER_SEGMENTS})(?=["'\`/])`, "g");
// 正则字面量里斜杠常写成 \/，两种写法都认。
// 修复原因（2026-11-29，分歧台账 78 续二）：分支组必须自带括号。此前写成 `(?=cli|v2|…|crash(?:[…]|$))`，
// 向前断言里的 `|` 优先级最低，边界条件只绑在最后一个分支 crash 上，其余分支没有边界——
// `.zcode/workspace-hook-…`、`.zcode/serverfoo`、`.zcode/clix` 这类项目内路径也被当成用户数据目录改了名
// （台账 77 那轮工作区 Hook 信任 UAT 夹具的 recorder 路径就是这样被改成 .drora 的）。
// 边界认 ASCII 分隔符、行尾与任何非 ASCII 字符：中文注释里「其下 .zcode/v2）」「<dataBaseDir>/.zcode/worktrees。」
// 后面跟的是全角标点，仍是用户数据目录，要照常改名。
const USER_SEGMENT_PATH_RE = new RegExp(
  String.raw`\.zcode(?:\/|\\\/)(?=(?:${USER_SEGMENTS})(?:[/"'\`\\\s.,;:)]|[^\x00-\x7F]|$))`,
  "g",
);
const USER_SEGMENTS_PROP_RE = /(\buser[A-Za-z]*(?:Segments|DirSegments|DirectorySegments)\s*:\s*\[\s*["'])\.zcode(["'])/g;
const sent = (m) => `${SENTINEL}${Buffer.from(m).toString("base64url")}!`;
const applyRule3 = (s) => {
  let out = s;
  for (const k of RULE3_KEEP_EXACT) out = out.split(k).join(sent(k));
  out = out.replace(HOME_MARKER_RE, (m) => m.replace(".zcode", ".drora"));
  out = out.replace(HOME_JOIN_RE, (m) =>
    HOME_HINT_RE.test(m.slice(0, m.lastIndexOf('".zcode') >= 0 ? m.lastIndexOf('".zcode') : m.lastIndexOf("'.zcode")))
      ? m.replace(/["']\.zcode/, (x) => x.replace(".zcode", ".drora"))
      : m,
  );
  out = out.replace(USER_SEGMENT_CALL_RE, (m) => m.replace(".zcode", ".drora"));
  // 只换目录名，正则字面量里的 \/ 写法原样保留。
  out = out.replace(USER_SEGMENT_PATH_RE, (m) => m.replace(".zcode", ".drora"));
  out = out.replace(USER_SEGMENTS_PROP_RE, (m) => m.replace(".zcode", ".drora"));
  for (const k of [...RULE3_RENAME_EXACT, ...RULE3_PRODUCT_EXACT]) out = out.split(k).join(k.replace(".zcode", ".drora"));
  out = out.replace(/\.zcode(?=[A-Z_])/g, ".drora");
  // 其余 .zcode 保持官方：罩住，免被规则 8 的兜底小写改掉。
  // 展开语法 `...zcode` 的第三个点不算 .zcode 记号（否则变量被规则 8 改名而展开式被罩住，前后不一致）。
  out = out.replace(/(?<!\.\.)\.zcode(?!-plugin)/g, sent);
  return out;
};

// 负载命名空间与全局桥里裸写的 zcode（规则 8 的兜底会改）：_meta.zcode / data.zcode 的字符串路径
// 数组与对象键、插件 manifest 的 engines.zcode、window.zcode 全局桥的键名写法，都保持官方。
const NS_PATH_ARRAY_RE = /(\b(?:_meta|meta|data)"?,\s*)"zcode"/g;
// 引号包住的 `zcode/<小驼峰>` 一律是扩展/线上的键（插件 UI 能力名、MCP Apps 的 _meta 键、node_repl 结果键、
// Gen UI 上下文键），为 ZCode 写的插件与官方运行时按名匹配；已逐个核对上游 20 种取值，没有路径或内部 id。
const QUOTED_WIRE_KEY_RE = /(["'`])zcode\/[a-z][A-Za-z0-9]*\1/g;
// 旧版配置读取器里配置文件的扩展命名空间键（读的是旧版 ZCode 配置格式，键名随文件）；只保护键。
const LEGACY_CONFIG_KEY_RE = /^([ \t]*)zcode(?=: zcode(?:Model|Provider)ConfigExtensionSchema)/gm;
const ENGINES_ZCODE_RE = /(zcode: z\.string\(\)\.regex\(ENGINE_RANGE_PATTERN, "engines\.zcode must be)/g;
const BRIDGE_KEY_RES = [
  /(\bexposeInMainWorld\(\s*)"zcode"/g,
  /(\bdefineProperty\(\s*window\s*,\s*)"zcode"/g,
  // 行首的对象键：值是对象字面量、typeof window.zcode 或类型名（大写开头）时属于全局桥与负载命名空间的类型/字面量，保持官方。
  /^([ \t]*)zcode(?=\??: (?:\{|typeof window\.zcode|[A-Z]|string\b|number\b|boolean\b|unknown\b|never\b))/gm,
  // 插件 manifest engines 对象里的键（`{ engines: { zcode: range } }`）：与 engines.zcode 读取处同名。
  /(\bengines\s*:\s*(?:z\.\w+\(\s*)?\{\s*)zcode(?=\s*:)/g,
  // 单行写法的对象类型成员（E2E 与设置页里的 `{ zcode?: IPlatformService }`、`{ zcode: string }`）：值是类型，保持官方。
  /([{:;][ \t]*)zcode(\??:[ \t]*)(?=(?:string|number|boolean|unknown|never|typeof\b|\{|[A-Z]))/g,
];
// appId 契约字面量占位（specs/drora-rename.md 规则 0：appId 是 bigmodel 服务端注册值，改名即失效）。
// 须同时覆盖对象形态 `appId: "zcode"` 与 URL 查询形态 `appId=zcode`：旧正则只护对象形态，
// URL 形态被兜底规则 8 sweep 成 drora，造成 mock/文档/测试与真实契约漂移
//（修复审计 docs/upstream-sync/2026-10-21-v3.16.1-merge-audit.md「appId 契约漂移」，分派单 F1）。
const APPID_RE = /(?<![A-Za-z])appId\s*([:=])\s*(["']?)zcode\2/g;
// appId 的链式默认值（`env.X?.trim() || "zcode"`）同样是大模型服务端注册值：对象与查询两种形态
// 之外，第三种形态此前被规则 8 改成了 drora（2026-11-29 补，台账 76）。只认 trim 链，普通 `?? "zcode"` 照常改名。
const APPID_DEFAULT_CHAIN_RE = /(\?\.\s*trim\(\)\s*\|\|)\s*(["']?)zcode\2/g;
// MCP initialize 报给 MCP server 的 clientInfo 名：实现侧按表达式占位；测试断言是多行对象
// （name 与 version 分行），子串占位跨不了行，所以按「name: "zcode" 后跟 version:」的形态用正则保护
// （2026-11-29 补，台账 77）。
const MCP_CLIENT_INFO_RE = /name\s*:\s*(["'])zcode\1(?=\s*,\s*version\s*:)/g;

// —— 豁免区（内容逐字不动；upstream 命名空间下的路径前缀）。
export const VERBATIM_PREFIXES = [
  "apps/zcode-cli/packages/zcode-cua-plugin/", // 官方 computer-use 插件核心载荷逐字 seed（producer 脚本一并豁免）
  // 官方设计资产逐字 seed（361 件 sha256 溯源；specs/drora-rename.md 豁免区 6，
  // v3.18.0 S3 段登记——改写即虚假溯源+hash 失配）。
  "apps/zcode-cli/packages/design-plugin/skills/design/design-resources/",
  "third-party/", // provenance
  "pnpm-lock.yaml",
  "package-lock.json",
  "apps/zcode-cli/pnpm-lock.yaml",
  "THIRD-PARTY-NOTICES.md",
];
// —— CUA 还原权威区：仅 @zcode/ scope 替换，其余逐字（含 broker/身份串/官方锚点）。
export const CUA_LIMITED_PREFIXES = ["packages/zcode-cua/", "packages/zcode-cua-helper/"];
// —— 路径段豁免：zcode-cua* 目录/文件名保留原名（与其豁免身份一致）。
const SEGMENT_PREFIX_KEEP = ["zcode-cua"];

const SENTINEL = "\x00ZP";
// 哨兵以 "!" 结界（不在 base64url 字母表内），防止还原时的贪婪匹配吞掉哨兵后的原文。
const protect = (s) => {
  let out = s;
  // appId: "zcode" 整体保护（服务端注册值）
  out = out.replace(APPID_RE, (m) => `${SENTINEL}${Buffer.from(m).toString("base64url")}!`);
  out = out.replace(APPID_DEFAULT_CHAIN_RE, (m) => `${SENTINEL}${Buffer.from(m).toString("base64url")}!`);
  out = out.replace(MCP_CLIENT_INFO_RE, (m) => `${SENTINEL}${Buffer.from(m).toString("base64url")}!`);
  for (const p of PLACEHOLDERS) {
    out = out.split(p).join(`${SENTINEL}${Buffer.from(p).toString("base64url")}!`);
  }
  out = out.replace(NS_PATH_ARRAY_RE, (m) => m.replace(/"zcode"$/, (x) => sent(x)));
  out = out.replace(QUOTED_WIRE_KEY_RE, (m) => sent(m));
  out = out.replace(LEGACY_CONFIG_KEY_RE, (m) => m.replace("zcode", (x) => sent(x)));
  out = out.replace(ENGINES_ZCODE_RE, (m) => sent(m));
  for (const re of BRIDGE_KEY_RES) out = out.replace(re, (m) => m.replace("zcode", (x) => sent(x)));
  return applyRule3(out);
};
const unprotect = (s) =>
  s.replace(new RegExp(`${SENTINEL}([A-Za-z0-9_-]+)!`, "g"), (_, b64) =>
    Buffer.from(b64, "base64url").toString("utf8"),
  );

// 有序替换表（specs/drora-rename.md 规则 1–8 + 8b CUA 身份上下文）。
const applyRules = (s) =>
  s
    .replaceAll("@zcode/", "@drora/") // 1 包 scope
    // 规则 2（ZCODE_ → DRORA_）2026-11-29 退役（台账 77）：环境变量键与同前缀标识符保持官方，
    // 官方与第三方插件、技能脚本按 ZCODE_* 读写。本仓自有功能的键仍用自己的 DRORA_ 前缀。
    // 规则 3 已并入 protect() 末尾的 applyRule3（只改用户数据目录等四类，其余保持官方）
    .replaceAll("ZCode", "Drora") // 4 品牌显示词
    .replace(/ZCODE(?!_)/g, "DRORA") // 5 剩余全大写（后面紧跟 _ 的归规则 2 的退役范围，保持官方）
    .replaceAll("Zcode", "Drora") // 6 标题式变体
    .replaceAll("z-code", "drora") // 7 连字变体
    .replaceAll("zcode-cua", "drora-cua") // 8b CUA 身份上下文（路径/仓库上下文已占位保护）
    .replaceAll("zcode", "drora"); // 8 兜底小写

// 插件沙箱别名运行时把全局桥对象放在名为 zcode 的变量里，并以简写属性 `{ zcode, openai }` 返回：
// 简写属性的键就是变量名，变量被规则 8 改名而键要保持官方，二者无法同时成立。这个文件里的裸标识符
// zcode 不改名（纯粹的本仓内部变量名），其余文件照常。
const KEEP_BARE_IDENTIFIER_FILES = new Set([
  "packages/desktop/src/renderer/src/plugin-sandbox/aliasRuntime.ts",
]);
export const transformContent = (s, rel = "") => {
  const keepBare = KEEP_BARE_IDENTIFIER_FILES.has(rel);
  return unprotect(applyRules(protect(keepBare ? s.replace(/(?<![\w@./"'`-])zcode(?![\w-./"'`])/g, sent) : s)));
};
export const mapRelPath = (rel) =>
  rel
    .split("/")
    .map((seg) =>
      SEGMENT_PREFIX_KEEP.some((p) => seg.startsWith(p)) ? seg : transformContent(seg),
    )
    .join("/");

export const zoneOf = (rel) =>
  VERBATIM_PREFIXES.some((p) => rel === p || rel.startsWith(p))
    ? "verbatim"
    : CUA_LIMITED_PREFIXES.some((p) => rel === p || rel.startsWith(p))
      ? "cua-limited"
      : "normal";

const BINARY_EXT = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".ico",
  ".icns",
  ".webp",
  ".avif",
  ".bmp",
  ".woff",
  ".woff2",
  ".ttf",
  ".otf",
  ".eot",
  ".node",
  ".dll",
  ".dylib",
  ".so",
  ".exe",
  ".bin",
  ".wasm",
  ".zip",
  ".gz",
  ".tgz",
  ".7z",
  ".tar",
  ".br",
  ".xz",
  ".mp4",
  ".webm",
  ".mov",
  ".mp3",
  ".wav",
  ".ogg",
  ".flac",
  ".aac",
  ".pdf",
  ".docx",
  ".xlsx",
  ".pptx",
  ".jar",
  ".class",
  ".pkl",
  ".onnx",
]);

// 已知文本扩展名里的 NUL 是源码里有意写的分隔符（如 useWorkflowRunNodeResult.ts 的 `\x00` 键分隔），
// 不据此判二进制：否则该文件逐字落盘，import specifier 不改名，对账会把它当成一件永远的差异。
const TEXT_EXT = new Set([
  ".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs", ".json", ".md", ".css", ".scss", ".html", ".htm",
  ".yml", ".yaml", ".toml", ".sh", ".txt", ".svg", ".xml", ".sql", ".graphql", ".vue", ".svelte",
]);
const isTransformableText = (buf, filename) => {
  const ext = path.extname(filename).toLowerCase();
  if (BINARY_EXT.has(ext)) return false;
  // NUL 字节 → 二进制（已知文本扩展名除外）
  if (!TEXT_EXT.has(ext)) for (const b of buf.subarray(0, 4096)) if (b === 0) return false;
  // 严格 UTF-8 解码失败（如 GB2312 夹具）→ 按二进制逐字保留，防止重编码损坏
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    return false;
  }
  return true;
};

export function transformTree(ref, outDir, subtree) {
  const tmpExtract = fs.mkdtempSync(path.join(os.tmpdir(), "upstream-extract-"));
  const written = new Set();
  const stats = { total: 0, content: 0, verbatim: 0, cuaLimited: 0, binary: 0, pathRenamed: 0 };
  const walk = (dir, relPrefix) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(abs, rel);
        continue;
      }
      if (!entry.isFile()) continue;
      stats.total++;
      const zone = zoneOf(rel);
      const buf = fs.readFileSync(abs);
      let outContent = buf;
      if (isTransformableText(buf, entry.name)) {
        if (zone === "normal") {
          outContent = Buffer.from(transformContent(buf.toString("utf8"), rel), "utf8");
          stats.content++;
        } else if (zone === "cua-limited") {
          // 仅规则 1：@zcode/ scope（specs/drora-rename.md 豁免区 2）
          outContent = Buffer.from(buf.toString("utf8").replaceAll("@zcode/", "@drora/"), "utf8");
          stats.cuaLimited++;
        } else {
          stats.verbatim++;
        }
      } else {
        stats.binary++;
      }
      const outRel = zone === "cua-limited" ? rel : mapRelPath(rel);
      if (outRel !== rel) stats.pathRenamed++;
      if (written.has(outRel)) throw new Error(`转换路径冲突: ${outRel}`);
      written.add(outRel);
      const outAbs = path.join(outDir, outRel);
      fs.mkdirSync(path.dirname(outAbs), { recursive: true });
      fs.writeFileSync(outAbs, outContent);
      // Git 归档持有可执行位。writeFile 默认会丢掉它，覆盖既有产物也要显式同步。
      if (process.platform !== "win32") {
        const executable = fs.statSync(abs).mode & 0o111;
        fs.chmodSync(outAbs, executable ? 0o755 : 0o644);
      }
    }
  };
  try {
    // Git for Windows 的 tar 需要 MSYS 路径；pipefail 防止坏 ref 被 tar 的退出码掩盖。
    const archiveDir =
      process.platform === "win32"
        ? execFileSync("cygpath", ["-u", tmpExtract], { encoding: "utf8" }).trim()
        : tmpExtract;
    execFileSync("bash", [
      "-o",
      "pipefail",
      "-c",
      'git -c tar.umask=0022 archive "$1" -- "${@:3}" | tar -x -C "$2"',
      "transform-upstream-tree",
      ref,
      archiveDir,
      ...(subtree ? [subtree] : []),
    ]);
    walk(tmpExtract, "");
  } finally {
    fs.rmSync(tmpExtract, { recursive: true, force: true });
  }
  return stats;
}

// —— CLI 入口（被 import 时不执行）——
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const getArg = (name) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const ref = getArg("ref") ?? "upstream/main";
  const outDir = getArg("out");
  const subtree = getArg("subtree");
  const quiet = args.includes("--quiet");
  if (!outDir) {
    console.error(
      "用法: transform-upstream-tree.mjs --ref <git-ref> --out <dir> [--subtree <rel>]",
    );
    process.exit(1);
  }
  const stats = transformTree(ref, outDir, subtree);
  if (!quiet) {
    console.error(
      `[transform] ref=${ref} -> ${outDir}${subtree ? ` subtree=${subtree}` : ""}: total=${stats.total} content=${stats.content} ` +
        `cuaLimited=${stats.cuaLimited} verbatim=${stats.verbatim} binary=${stats.binary} pathRenamed=${stats.pathRenamed}`,
    );
  }
}
