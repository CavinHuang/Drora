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
  return out;
};
const unprotect = (s) =>
  s.replace(new RegExp(`${SENTINEL}([A-Za-z0-9_-]+)!`, "g"), (_, b64) =>
    Buffer.from(b64, "base64url").toString("utf8"),
  );

// 有序替换表（specs/drora-rename.md 规则 1–8 + 8b CUA 身份上下文）。
const applyRules = (s) =>
  s
    .replaceAll("@zcode/", "@drora/") // 1 包 scope
    .replaceAll("ZCODE_", "DRORA_") // 2 环境变量（ZCODE_HOME 等兼容键已占位）
    .replace(/\.zcode(?!-plugin)/g, ".drora") // 3 数据目录（.zcode-plugin* 保留）
    .replaceAll("ZCode", "Drora") // 4 品牌显示词
    .replaceAll("ZCODE", "DRORA") // 5 剩余全大写
    .replaceAll("Zcode", "Drora") // 6 标题式变体
    .replaceAll("z-code", "drora") // 7 连字变体
    .replaceAll("zcode-cua", "drora-cua") // 8b CUA 身份上下文（路径/仓库上下文已占位保护）
    .replaceAll("zcode", "drora"); // 8 兜底小写

export const transformContent = (s) => unprotect(applyRules(protect(s)));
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

const isTransformableText = (buf, filename) => {
  if (BINARY_EXT.has(path.extname(filename).toLowerCase())) return false;
  // NUL 字节 → 二进制
  for (const b of buf.subarray(0, 4096)) if (b === 0) return false;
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
          outContent = Buffer.from(transformContent(buf.toString("utf8")), "utf8");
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
