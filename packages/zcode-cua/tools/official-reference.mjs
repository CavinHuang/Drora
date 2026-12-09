// 官方 4.0.0 参照物登记表与解析器——CUA 对齐工具链里「官方参照」的唯一出处。
//
// 为什么需要它：验收工具过去各自把缺省参照指向 /Applications/ZCode.app（随官方自动升级而漂移——
// 2026-12-07 本机已升到 4.2.0）或 /tmp 下的解包件（宿主机重启即清空），并且多数只把官方件的哈希
// 记进报告、不核对。参照一旦漂移，工具会对着另一个版本出「对齐 / 未对齐」的结论。
//
// 规则：
//   1. 以「官方 4.0.0」名义参与比对的文件，sha256 必须等于这里登记的值；对不上就不得当 4.0.0 用
//      （mismatch：参照漂移，或路径上放着别的文件）。
//   2. 查找顺序：显式指定（命令行 / 环境键）→ 持久参照目录 ~/zcode-ref/ → 随包位置（/Applications、/tmp）。
//      显式指定却不存在＝配置错误，直接报错，不回落到后面的位置；随包位置只有在哈希相符时才被采用。
//   3. 登记表没有整件哈希的参照物（mac 桌面包 app.asar）状态为 unverified：使用方必须按载荷钉
//      （parity-host-r3-baseline.json 的 official.sha256），同样不得凭「文件存在」就下结论。
//   4. absent 只表示本机没有这一份；调用方按自己的语义记缺口（非严格模式）或判失败（严格模式）。
//   5. 换基线（例如改对 4.2.0）是 deliberate act：先改这里的登记值并经评审，再谈各工具的基线。
//   meta 是版本元数据文件（Info.plist / runtime-manifest.json）的名字：只用来取版本号与构建标识，
//   不参与钉版（它只影响构建期 define，模块指纹由各自的基线钉）。包内布局在上两级，持久目录布局与二进制并排。
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import process from "node:process";

// 覆盖持久参照目录的根（缺省 ~/zcode-ref）。测试与 CI 用它指向临时目录，不必伪造 HOME。
export const REFERENCE_HOME_ENV = "CUA_OFFICIAL_REFERENCE_HOME";
// 置 1 时不去随包位置找：让回归用例的结论不随「这台机器装了哪版官方」而变（只剩持久参照目录可命中）。
export const REFERENCE_NO_BUNDLED_ENV = "CUA_OFFICIAL_REFERENCE_NO_BUNDLED";

const APP = "/Applications/ZCode.app/Contents/Resources";
const CUA_HELPER_APP = `${APP}/cua-helper/ZCode Computer Use.app`;
const WIN_HELPER_REL = "resources/tools/cua-helper/dist/windows-helper.js";

export const OFFICIAL_400 = Object.freeze({
  macAddon: {
    label: "官方 4.0.0 macOS ax_native.node",
    env: "CUA_OFFICIAL_400_MAC_ADDON",
    persistent: "official-4.0.0-mac/ax_native.node",
    bundled: `${CUA_HELPER_APP}/Contents/Resources/ax_native.node`,
    sha256: "cfb4cd98194cdea65385003f21012ffd1b8ca391106bd09b3368e0d6b3734dc7",
  },
  macHelper: {
    label: "官方 4.0.0 macOS Helper（SEA 可执行文件）",
    env: "CUA_OFFICIAL_400_HELPER",
    persistent: "official-4.0.0-mac/helper",
    bundled: `${CUA_HELPER_APP}/Contents/MacOS/ZCode Computer Use`,
    sha256: "df1923cb7d58af6e220df99ce84c7520f9969e0faceb515891b631c13d492b97",
    meta: "Info.plist",
  },
  macServerJs: {
    // 官方 4.0.0 桌面包内 node-repl-host 的 dist/mcp/server.js，与官方插件 node-repl-host 0.7.1 同一份。
    label: "官方 4.0.0 node-repl-host dist/mcp/server.js",
    env: "CUA_OFFICIAL_400_SERVER_JS",
    persistent: "official-4.0.0-mac/node-repl-host-0.7.1-server.js",
    bundled: `${APP}/glm/packages/node-repl-host/dist/mcp/server.js`,
    sha256: "d82509515dc5e616c7c9da7c3d0cb96b45b613f694bdedbf10c357addefc6b38",
  },
  macAppAsar: {
    // 4.0.0 的 mac 桌面包没有持久副本，整件哈希未登记：使用方必须按载荷钉（out/host/index.js）。
    label: "官方 4.0.0 桌面包 app.asar",
    env: "CUA_OFFICIAL_400_APP_ASAR",
    persistent: "official-4.0.0-mac/app.asar",
    bundled: `${APP}/app.asar`,
    sha256: null,
  },
  windowsHelper: {
    // x64 与 arm64 两个发行包里的 windows-helper.js 是同一份（两处解包件哈希一致）。
    label: "官方 4.0.0 Windows 包内 dist/windows-helper.js",
    env: "CUA_OFFICIAL_400_WINDOWS_HELPER",
    persistent: "official-4.0.0-win/windows-helper.js",
    bundled: `/tmp/zcode-official-400/arm64-extract/${WIN_HELPER_REL}`,
    sha256: "4e7577a0dabd86341ffd6e0e672719c0d8cb994388bc368796252d6d2d8ceff3",
    meta: "runtime-manifest.json",
  },
  winAddonX64: {
    // 仓内另有入库件 packages/zcode-cua-helper/native/reverse/baseline/official-4.0.0-win-x64.node（同一哈希）。
    label: "官方 4.0.0 Windows x64 ax_native.node",
    env: "CUA_OFFICIAL_400_WIN_X64_ADDON",
    persistent: "official-4.0.0-win/addon-x64/ax_native.node",
    bundled: null,
    sha256: "0789882762a77467b3294182ccab032cf87007b7e4a4ab1c0e103c6f88258d08",
  },
  winAddonArm64: {
    label: "官方 4.0.0 Windows arm64 ax_native.node",
    env: "CUA_OFFICIAL_400_WIN_ARM64_ADDON",
    persistent: "official-4.0.0-win/addon-arm64/ax_native.node",
    bundled: null,
    sha256: "2a36eb15d29db0777efe58a6aa929f5364ccd1df95f0175f9867dd369f70a708",
  },
});

const SOURCE_LABEL = { explicit: "显式指定", env: "环境键指定", persistent: "持久参照目录", bundled: "随包位置" };
const STATUS_LABEL = {
  pinned: "钉版 ✓",
  unverified: "未核对（登记表没有整件哈希，须按载荷钉）",
  mismatch: "未钉版：不是登记的官方 4.0.0 那一份",
  absent: "不在本机",
};
const short = (sha) => (sha ? `${sha.slice(0, 12)}…` : "—");
const sha256Of = (buf) => createHash("sha256").update(buf).digest("hex");

export function referenceHome(env = process.env) {
  const explicit = env[REFERENCE_HOME_ENV];
  if (explicit !== undefined && !explicit.startsWith("/")) {
    throw new Error(`${REFERENCE_HOME_ENV} 必须是绝对路径：${explicit}`);
  }
  return explicit ?? join(homedir(), "zcode-ref");
}

function mismatchProblem(entry, candidates, home) {
  const where = entry.persistent ? `，或放进持久参照目录 ${join(home, entry.persistent)}` : "";
  return (
    `${entry.label}：找到的文件都不是登记的官方 4.0.0 那一份（登记 sha256 ${short(entry.sha256)}）——` +
    candidates.map((c) => `${c.path}（${SOURCE_LABEL[c.source]}）= ${short(c.sha256)}`).join("；") +
    `。随包位置会随官方自动升级而漂移；请通过 ${entry.env} 或 --official 指向官方 4.0.0 的那一份${where}。`
  );
}

function unverifiedProblem(entry) {
  return `${entry.label}：登记表没有它的整件哈希，使用方必须按载荷钉（parity-host-r3-baseline.json 的 official.sha256）核对，不得凭文件存在就下结论`;
}

function entryOf(key) {
  const entry = OFFICIAL_400[key];
  if (!entry) throw new Error(`未登记的官方参照物：${key}（可选：${Object.keys(OFFICIAL_400).join(" / ")}）`);
  return entry;
}

// 判定一个给定路径上的文件是不是登记的官方 4.0.0 件。路径不存在直接抛错（调用方先判存在性）。
export function classifyOfficialFile(key, file, { home } = {}) {
  const entry = entryOf(key);
  // 路径先验类型：否则 existsSync 对 Buffer 等返回 false，错误信息里会拼进整段二进制内容。
  if (typeof file !== "string" || file.length === 0) throw new Error("参照路径必须是非空字符串");
  if (!existsSync(file)) throw new Error(`参照文件不存在：${file}`);
  const base = { key, label: entry.label, expectedSha256: entry.sha256, path: file, source: "explicit" };
  if (entry.sha256 === null) return { ...base, status: "unverified", sha256: null, candidates: [], problem: unverifiedProblem(entry) };
  const sha256 = sha256Of(readFileSync(file));
  if (sha256 === entry.sha256) return { ...base, status: "pinned", sha256, candidates: [], problem: null };
  const candidates = [{ path: file, source: "explicit", sha256 }];
  return { ...base, status: "mismatch", sha256, candidates, problem: mismatchProblem(entry, candidates, home ?? referenceHome()) };
}

// 解析一个参照物：显式指定（explicit 优先于环境键）→ 持久参照目录 → 随包位置。
// 返回 { status, path, sha256, source, expectedSha256, candidates, problem }；status ∈ pinned / unverified / mismatch / absent。
export function resolveOfficialReference(key, { env = process.env, home, explicit } = {}) {
  const entry = entryOf(key);
  const root = home ?? referenceHome(env);
  const fromEnv = env[entry.env];
  const designated =
    explicit !== undefined && explicit !== null && explicit !== ""
      ? { path: explicit, source: "explicit" }
      : fromEnv
        ? { path: fromEnv, source: "env" }
        : null;
  const base = { key, label: entry.label, expectedSha256: entry.sha256 };
  if (designated) {
    if (!existsSync(designated.path)) {
      const how = designated.source === "env" ? `修正 ${entry.env}` : "修正 --official 的取值";
      throw new Error(`显式指定的参照不存在：${designated.path}（应为${entry.label}；${how}，或去掉它改用持久参照目录／随包位置；不回落）`);
    }
    return { ...base, ...classifyOfficialFile(key, designated.path, { home: root }), source: designated.source };
  }
  const candidates = [
    entry.persistent ? { path: join(root, entry.persistent), source: "persistent" } : null,
    entry.bundled && env[REFERENCE_NO_BUNDLED_ENV] !== "1" ? { path: entry.bundled, source: "bundled" } : null,
  ].filter(Boolean);
  const seen = [];
  let unverified = null;
  for (const candidate of candidates) {
    if (!existsSync(candidate.path)) continue;
    const result = classifyOfficialFile(key, candidate.path, { home: root });
    seen.push({ path: candidate.path, source: candidate.source, sha256: result.sha256 });
    if (result.status === "pinned") return { ...base, ...result, source: candidate.source, candidates: seen };
    if (result.status === "unverified" && !unverified) unverified = { ...base, ...result, source: candidate.source };
  }
  if (unverified) return { ...unverified, candidates: seen };
  if (seen.length > 0) {
    return { ...base, status: "mismatch", path: null, sha256: null, source: null, candidates: seen, problem: mismatchProblem(entry, seen, root) };
  }
  const looked = candidates.map((c) => `${c.path}（${SOURCE_LABEL[c.source]}）`).join(" 与 ");
  return {
    ...base,
    status: "absent",
    path: null,
    sha256: null,
    source: null,
    candidates: [],
    problem: `${entry.label}不在本机：${looked} 都没有`,
  };
}

// 只要钉版的那一份：其余状态一律抛错（错误文案写明是漂移、缺席还是须按载荷钉）。
export function officialReferenceOrThrow(key, opts) {
  const result = resolveOfficialReference(key, opts);
  if (result.status === "pinned") return result;
  throw new Error(`官方参照不可用——${result.problem}`);
}

// 钉版参照物连内容一起读（只读一次盘）：absent 返回 null，由调用方决定记缺口还是判失败；其余状态抛错。
export function readOfficialReference(key, opts) {
  const result = resolveOfficialReference(key, opts);
  if (result.status === "absent") return null;
  if (result.status !== "pinned") throw new Error(`官方参照不可用——${result.problem}`);
  return { ...result, buf: readFileSync(result.path) };
}

// 报告里的一行：结论 + 来源 + 哈希前缀。
export function referenceLine(result) {
  const source = result.source ? `，${SOURCE_LABEL[result.source]}` : "";
  return `${result.label}：${STATUS_LABEL[result.status]}${source}，sha256 ${short(result.sha256)}`;
}
