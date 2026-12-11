// 官方参照物登记表与解析器——全仓「官方参照」的唯一出处：CUA 对齐工具链与请求安全版的还原校验都从这里取。
//
// 为什么需要它：验收工具过去各自把缺省参照指向 /Applications/ZCode.app（随官方自动升级而漂移——
// 2026-12-07 本机已升到 4.2.0）或 /tmp 下的解包件（宿主机重启即清空），并且多数只把官方件的哈希
// 记进报告、不核对。参照一旦漂移，工具会对着另一个版本出「对齐 / 未对齐」的结论。
//
// 规则：
//   1. 以「官方 <OFFICIAL_BASELINE>」名义参与比对的文件，sha256 必须等于这里登记的值；对不上就不得当它用
//      （mismatch：参照漂移，或路径上放着别的文件）。
//   2. 查找顺序：显式指定（命令行 / 环境键）→ 持久参照目录 ~/zcode-ref/ → 随包位置（/Applications）。
//      显式指定却不存在＝配置错误，直接报错，不回落到后面的位置（给了空串、null 或非字符串同样报错，只有没传才算「没指定」）；
//      随包位置只有在哈希相符时才被采用。
//   3. 每一项都必须登记整件哈希：拿不到整件的官方件不入表（4.0.0 的 mac 桌面包没有持久副本，当时只能按载荷钉，
//      换基线到 4.2.0 时补了持久副本）。整件钉不替代载荷钉——parity-host-r3 另按 out/host/index.js 的 sha256 钉。
//   4. absent 只表示本机没有这一份；调用方按自己的语义记缺口（非严格模式）或判失败（严格模式）。
//   5. 换基线是 deliberate act：先改 OFFICIAL_BASELINE 与这里的登记值并经评审，再谈各工具的基线。
//      标识符与环境键不带版本号——换基线不动接口，只动登记值；版本只写在标签、文案与持久路径里。
//   6. 测试要官方件的期望值时引用这里，不另抄一份字面量。仓里唯一的字面量钉值在 test/official-reference.node-test.mjs
//      （给没有官方件的 CI 兜底）；PE／Mach-O 契约、Helper JS 基线、R3 基线里的出处哈希都与登记值互证。
//      整件之内的条目（app.asar 里的切片）登记在所属项的 entries 里，消费方按名字取；R3 的载荷钉仍在其基线文件里，
//      由那份测试核对它写明了登记的 app.asar 整件哈希。
//   meta 是版本元数据文件（Info.plist / runtime-manifest.json）的名字：只用来取版本号与构建标识，
//   不参与钉版（它只影响构建期 define，模块指纹由各自的基线钉）。包内布局在上两级，持久目录布局与二进制并排。
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import process from "node:process";

// 覆盖持久参照目录的根（缺省 ~/zcode-ref）。测试与 CI 用它指向临时目录，不必伪造 HOME。
export const REFERENCE_HOME_ENV = "CUA_OFFICIAL_REFERENCE_HOME";
// 置 1 时不去随包位置找：让回归用例的结论不随「这台机器装了哪版官方」而变（只剩持久参照目录可命中）。
export const REFERENCE_NO_BUNDLED_ENV = "CUA_OFFICIAL_REFERENCE_NO_BUNDLED";

// 对齐基线的官方版本。标签、问题文案与持久目录名都从这里取，报告里写出的版本与登记值不会各说各话。
export const OFFICIAL_BASELINE = "4.2.0";

const APP = "/Applications/ZCode.app/Contents/Resources";
const CUA_HELPER_APP = `${APP}/cua-helper/ZCode Computer Use.app`;
const MAC_DIR = `official-${OFFICIAL_BASELINE}-mac`;
const WIN_DIR = `official-${OFFICIAL_BASELINE}-win`;
const official = (what) => `官方 ${OFFICIAL_BASELINE} ${what}`;

// 每一项：label（报告用）、env（显式指定的环境键）、persistent（持久参照目录里的相对路径）、
// bundled（随包位置；没有稳定随包位置的记 null）、sha256（整件哈希，必填）、meta（可选）。
export const OFFICIAL_REFERENCE = Object.freeze({
  macAddon: {
    label: official("macOS ax_native.node"),
    env: "CUA_OFFICIAL_MAC_ADDON",
    persistent: `${MAC_DIR}/ax_native.node`,
    bundled: `${CUA_HELPER_APP}/Contents/Resources/ax_native.node`,
    sha256: "724caf2b1b143c1c8d29210105d45a7f2eb5e5fc49acdebff284977bd60d3d9f",
  },
  macHelper: {
    label: official("macOS Helper（SEA 可执行文件）"),
    env: "CUA_OFFICIAL_HELPER",
    persistent: `${MAC_DIR}/helper`,
    bundled: `${CUA_HELPER_APP}/Contents/MacOS/ZCode Computer Use`,
    sha256: "a7260eff34597e77f29dde5986a1889485f8df0a9531096e2b27408acbd3567b",
    meta: "Info.plist",
  },
  macServerJs: {
    // 官方桌面包内 node-repl-host 的 dist/mcp/server.js，与官方插件 node-repl-host 同版本的那一份是同一个文件。
    label: official("node-repl-host dist/mcp/server.js"),
    env: "CUA_OFFICIAL_SERVER_JS",
    persistent: `${MAC_DIR}/node-repl-host-0.7.2-server.js`,
    bundled: `${APP}/glm/packages/node-repl-host/dist/mcp/server.js`,
    sha256: "014d4e66b23230ebcaafbfc5ec4f25d1d0488b55a4e2a43997b7cb114ef078a0",
  },
  macAppAsar: {
    label: official("桌面包 app.asar"),
    env: "CUA_OFFICIAL_APP_ASAR",
    persistent: `${MAC_DIR}/app.asar`,
    bundled: `${APP}/app.asar`,
    sha256: "0768f37ce7b01365d59f2d63e74f849611dffaa1cd050997d438d75dd56bdd1b",
    // app.asar 里按条目钉的切片（未压缩归档，按头部 JSON 的 offset/size 取）。整件哈希相等时条目字节就是确定的，
    // 条目钉是第二道锁；登记在这里只为换基线时只改这一处——请求安全版的还原校验按名字取路径与哈希，不另抄。
    entries: Object.freeze({
      styles: {
        path: "/out/renderer/assets/styles-Cwfo78n0.js",
        sha256: "10dceaee94365ece5bac5a5d9b08773737a72e7c77949aa2da658688fd96ea1d",
      },
      intl: {
        path: "/out/renderer/assets/IntlProvider-Dl_W2UzI.js",
        sha256: "0059be180cf0498104598bc1e63b06a88920b97653300969ddc1efcb2aa56ebf",
      },
      main: {
        path: "/out/main/index.js",
        sha256: "7cf487f12de04a5e70bccc03e66f2015d81227fcf161ec14f52a16dc78927151",
      },
    }),
  },
  macCliBundle: {
    // 桌面包内 glm/zcode.cjs：请求安全版（Start Plan 请求校验、客户端签名、重试）的还原校验按它切片比对。
    label: official("桌面包 glm/zcode.cjs"),
    env: "CUA_OFFICIAL_CLI_BUNDLE",
    persistent: `${MAC_DIR}/zcode.cjs`,
    bundled: `${APP}/glm/zcode.cjs`,
    sha256: "cef22d5b7c8fd5dcc068a6638fe1c588b07c65a1e84b75565d5b221569357c9b",
  },
  windowsHelper: {
    // x64 与 arm64 两个发行包里的 windows-helper.js 是同一份（两处解包件哈希一致）。
    // 没有稳定的随包位置：Windows 发行包是安装程序，解包件只在持久参照目录里。
    label: official("Windows 包内 dist/windows-helper.js"),
    env: "CUA_OFFICIAL_WINDOWS_HELPER",
    persistent: `${WIN_DIR}/windows-helper.js`,
    bundled: null,
    sha256: "4e7577a0dabd86341ffd6e0e672719c0d8cb994388bc368796252d6d2d8ceff3",
    meta: "runtime-manifest.json",
  },
  winAddonX64: {
    // 仓内另有入库件 packages/zcode-cua-helper/native/reverse/baseline/official-<版本>-win-x64.node（同一哈希）。
    label: official("Windows x64 ax_native.node"),
    env: "CUA_OFFICIAL_WIN_X64_ADDON",
    persistent: `${WIN_DIR}/addon-x64/ax_native.node`,
    bundled: null,
    sha256: "e29b9901f2a3e7b6de6a793b45dc9614f64eee3100878d82aff8fc1ae90c346c",
  },
  winAddonArm64: {
    label: official("Windows arm64 ax_native.node"),
    env: "CUA_OFFICIAL_WIN_ARM64_ADDON",
    persistent: `${WIN_DIR}/addon-arm64/ax_native.node`,
    bundled: null,
    sha256: "8c082a5b531cb49613fbcdf47892d06e8f2bf2e7edaaa7346140723c8a9b02eb",
  },
});

const SOURCE_LABEL = { explicit: "显式指定", env: "环境键指定", persistent: "持久参照目录", bundled: "随包位置" };
const STATUS_LABEL = {
  pinned: "钉版 ✓",
  mismatch: `未钉版：不是登记的${official("那一份")}`,
  absent: "不在本机",
};
const HEX64 = /^[0-9a-f]{64}$/u;
const short = (sha) => (sha ? `${sha.slice(0, 12)}…` : "—");
const sha256Of = (buf) => createHash("sha256").update(buf).digest("hex");

export function referenceHome(env = process.env) {
  const explicit = env[REFERENCE_HOME_ENV];
  // 修复原因（2026-12-11，台账 113 推送后的 CI，台账 114）：这里原来按「以 / 开头」判绝对路径，只对 POSIX 形态成立。
  // Windows runner 上回归用例把参照目录指到临时目录（C:\Users\…\Temp\…）时被判成「不是绝对路径」，Helper 包
  // 「Win32 addon rebuild + parity (x64)」作业的两条跳过样本用例因此失败。改用 path.isAbsolute，按当前平台的规则判断。
  if (explicit !== undefined && !isAbsolute(explicit)) {
    throw new Error(`${REFERENCE_HOME_ENV} 必须是绝对路径：${explicit}`);
  }
  return explicit ?? join(homedir(), "zcode-ref");
}

function mismatchProblem(entry, candidates, home) {
  const where = entry.persistent ? `，或放进持久参照目录 ${join(home, entry.persistent)}` : "";
  return (
    `${entry.label}：找到的文件都不是登记的${official("那一份")}（登记 sha256 ${short(entry.sha256)}）——` +
    candidates.map((c) => `${c.path}（${SOURCE_LABEL[c.source]}）= ${short(c.sha256)}`).join("；") +
    `。随包位置会随官方自动升级而漂移；请通过 ${entry.env} 或 --official 指向${entry.label}${where}。`
  );
}

function entryOf(key) {
  const entry = OFFICIAL_REFERENCE[key];
  if (!entry) throw new Error(`未登记的官方参照物：${key}（可选：${Object.keys(OFFICIAL_REFERENCE).join(" / ")}）`);
  return entry;
}

// 判定一个给定路径上的文件是不是登记的官方件。路径不存在直接抛错（调用方先判存在性）。
export function classifyOfficialFile(key, file, { home } = {}) {
  const entry = entryOf(key);
  // 路径先验类型：否则 existsSync 对 Buffer 等返回 false，错误信息里会拼进整段二进制内容。
  if (typeof file !== "string" || file.length === 0) throw new Error("参照路径必须是非空字符串");
  if (!existsSync(file)) throw new Error(`参照文件不存在：${file}`);
  const base = { key, label: entry.label, expectedSha256: entry.sha256, path: file, source: "explicit" };
  // 没登记整件哈希的件不得入表（规则 3）：这里不设「未核对」这种中间态，拿不到哈希就不下结论。
  if (!HEX64.test(entry.sha256 ?? "")) throw new Error(`登记表缺少 ${key} 的整件 sha256`);
  const sha256 = sha256Of(readFileSync(file));
  if (sha256 === entry.sha256) return { ...base, status: "pinned", sha256, candidates: [], problem: null };
  const candidates = [{ path: file, source: "explicit", sha256 }];
  return { ...base, status: "mismatch", sha256, candidates, problem: mismatchProblem(entry, candidates, home ?? referenceHome()) };
}

// 解析一个参照物：显式指定（explicit 优先于环境键）→ 持久参照目录 → 随包位置。
// 返回 { status, path, sha256, source, expectedSha256, candidates, problem }；status ∈ pinned / mismatch / absent。
export function resolveOfficialReference(key, { env = process.env, home, explicit } = {}) {
  const entry = entryOf(key);
  const root = home ?? referenceHome(env);
  // 只有 undefined（没传）算「没指定」。显式参数给了别的任何值——空串、空白串、null、非字符串——都是调用方传错了，
  // 一律报错，不当成「没指定」而回落（第一轮返修只拦了空串与非字符串，null 仍会回落，返修复核指出后补上）。
  // 环境键设成空串按「没设」处理（与 shell 里 unset 的常见约定一致）。
  const fromEnv = env[entry.env] || undefined;
  let designated = null;
  if (explicit !== undefined) {
    if (typeof explicit !== "string" || explicit.trim() === "") {
      throw new Error(`显式指定的参照必须是非空字符串路径（应为${entry.label}）：--official 要给一个路径，或去掉它改用持久参照目录／随包位置；不回落`);
    }
    designated = { path: explicit, source: "explicit" };
  } else if (fromEnv) {
    designated = { path: fromEnv, source: "env" };
  }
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
  for (const candidate of candidates) {
    if (!existsSync(candidate.path)) continue;
    const result = classifyOfficialFile(key, candidate.path, { home: root });
    seen.push({ path: candidate.path, source: candidate.source, sha256: result.sha256 });
    if (result.status === "pinned") return { ...base, ...result, source: candidate.source, candidates: seen };
  }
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
