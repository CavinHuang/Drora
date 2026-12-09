#!/usr/bin/env node
// mac CUA 对齐统一验收器（spec: specs/mac-cua-helper-app-alignment.md §十.4）。
// 用法：node tools/verify-mac-alignment.mjs [--static-only|--live] [--fast] [--require-full-coverage]
//        [--official <官方 4.0.0 mac ax_native.node>] [--macho-self-only] [--out <目录>]
//   模式：缺省 --static-only——零 Helper 进程、零窗口、不占键鼠，可无人值守；
//        --live 追加构建与真机段（会拉起 Helper、占用本机，须用户在场）；
//        --fast 仅 --live 有效：跳过 .app 重建。
//   退出码：0 全过且（严格模式下）零跳过；1 有失败或严格模式下有跳过；2 参数/环境错误。
//   口径（S1 返修）：子进程不各自判严格——跳过由本器汇总后统一判定，保证一次运行给出完整图景；
//   每次运行落盘 summary.json 到独立目录，不覆盖上一次结果（首次失败与复跑并存）。
//   已知能力缺口如实计入 skipped：「从源码重建 → 与定版比对」的溯源门在 macOS 侧尚不存在（S3a）。
//   官方参照统一经登记表解析（packages/zcode-cua/tools/official-reference.mjs）：只有哈希等于登记值的官方 4.0.0
//   那一份才会被采用（本机 /Applications/ZCode.app 会随官方自动升级漂移）；显式指定却不存在 → 退出码 2。
//   Mach-O 门禁的参照：钉版的 --official 二进制优先，否则用仓内官方契约（official-4.0.0-mac.contract.json）。
//   只要参照存在就做逐项比对——我方与官方的已知差异如实记 FAIL，不因「没给 --official」而降级成跳过；
//   --macho-self-only 显式只做结构自检（诊断用），此时如实记 SKIP「未与官方比对」。
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import process from "node:process";
import { defaultContractPath } from "./check-mac-macho-contract.mjs";
import { referenceLine, resolveOfficialReference } from "../../zcode-cua/tools/official-reference.mjs";

const packageRoot = new URL("..", import.meta.url).pathname;
const workspaceRoot = resolve(packageRoot, "../..");

const KNOWN_ARGS = new Set([
  "--static-only",
  "--live",
  "--fast",
  "--require-full-coverage",
  "--official",
  "--official-helper",
  "--official-windows-helper",
  "--macho-self-only",
  "--out",
]);
const cliArgs = process.argv.slice(2);
const opts = {
  live: false,
  fast: false,
  requireFullCoverage: process.env.CUA_REQUIRE_FULL_COVERAGE === "1",
  // 三个参照只记命令行给的值；环境键（CUA_OFFICIAL_400_*）由登记表的解析器自己读——
  // 这样「指定了却不存在」的报错才能点名该修正的是哪个键。
  official: undefined,
  officialHelper: undefined,
  officialWindowsHelper: undefined,
  machoSelfOnly: false,
  out: undefined,
};
for (let i = 0; i < cliArgs.length; i += 1) {
  const a = cliArgs[i];
  const value = () => {
    const v = cliArgs[i + 1];
    if (v === undefined || v.startsWith("--")) {
      console.error(`参数 ${a} 缺少取值`);
      process.exit(2);
    }
    i += 1;
    return v;
  };
  if (a === "--static-only") opts.live = false;
  else if (a === "--live") opts.live = true;
  else if (a === "--fast") opts.fast = true;
  else if (a === "--require-full-coverage") opts.requireFullCoverage = true;
  else if (a === "--macho-self-only") opts.machoSelfOnly = true;
  else if (a === "--official") opts.official = value();
  else if (a.startsWith("--official=")) opts.official = a.slice("--official=".length);
  else if (a === "--official-helper") opts.officialHelper = value();
  else if (a.startsWith("--official-helper=")) opts.officialHelper = a.slice("--official-helper=".length);
  else if (a === "--official-windows-helper") opts.officialWindowsHelper = value();
  else if (a.startsWith("--official-windows-helper=")) {
    opts.officialWindowsHelper = a.slice("--official-windows-helper=".length);
  }
  else if (a === "--out") opts.out = value();
  else if (a.startsWith("--out=")) opts.out = a.slice("--out=".length);
  else {
    console.error(`未知参数: ${a}`);
    process.exit(2);
  }
}
if (opts.fast && !opts.live) {
  console.error("--fast 仅在 --live 下有意义");
  process.exit(2);
}
if (opts.machoSelfOnly && opts.official) {
  console.error("--macho-self-only 与 --official 不能同时使用");
  process.exit(2);
}

// 官方参照统一走登记表：子工具过去各自回落到 /Applications/ZCode.app，随官方自动升级漂移后会对着别的版本出结论。
//   显式指定（参数或环境键）却不存在 → 参数/环境错误，退出码 2；
//   找到的不是登记的那一份（mismatch）→ 记 FAIL 段 official-reference-pin，不拿它当参照；
//   不在本机（absent）→ 各段按自己的语义记缺口（契约比对 / [SKIP]）。
const officialRefs = {};
for (const [key, explicit] of [
  ["macAddon", opts.official],
  ["macHelper", opts.officialHelper],
  ["windowsHelper", opts.officialWindowsHelper],
]) {
  try {
    officialRefs[key] = resolveOfficialReference(key, { explicit });
  } catch (error) {
    console.error(error.message);
    process.exit(2);
  }
}
const pinnedPath = (key) => (officialRefs[key].status === "pinned" ? officialRefs[key].path : undefined);
const driftedRefs = Object.values(officialRefs).filter((r) => r.status === "mismatch");

const startedAt = new Date();
const stamp = startedAt.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
const runDir = resolve(
  opts.out ??
    join(workspaceRoot, "out/cua-native-alignment/e2e-evidence/mac/verify-mac", `${stamp}-${process.pid}`),
);
if (existsSync(runDir)) {
  console.error(`运行目录已存在，拒绝覆盖上一次结果：${runDir}`);
  process.exit(2);
}
mkdirSync(join(runDir, "coverage"), { recursive: true });

const builtApp = resolve(packageRoot, "dist-cua-helper/Drora Computer Use.app");
const builtExe = join(builtApp, "Contents", "MacOS", "Drora Computer Use");
const repoMacAddon = resolve(packageRoot, "native/ax_native_mac.node");
const tool = (name) => join(packageRoot, "tools", name);
const test = (name) => join(packageRoot, "../zcode-cua/test", name);

// 子进程环境：剥掉严格开关，跳过与否由本器判定。
const childEnv = (extra = {}) => {
  const env = { ...process.env, ...extra };
  delete env.CUA_REQUIRE_FULL_COVERAGE;
  return env;
};

const sections = [];
const section = (id, status, seconds, detail = "") => {
  sections.push({ id, status, seconds: Number(seconds), detail });
  console.log(`\n[${status}] ${id} (${seconds}s)${detail ? ` — ${detail}` : ""}\n`);
};
const sha = (p) => createHash("sha256").update(readFileSync(p)).digest("hex");

// 运行一个子命令。失败不立即退出：记 FAIL 并继续，最后统一判定。
const run = (id, cmd, args, { env = {}, capture = false } = {}) => {
  const started = Date.now();
  const result = spawnSync(cmd, args, {
    stdio: capture ? ["ignore", "pipe", "pipe"] : "inherit",
    encoding: capture ? "utf8" : undefined,
    cwd: packageRoot,
    env: childEnv(env),
  });
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  if (result.error) {
    section(id, "FAIL", seconds, `无法启动：${result.error.message}`);
    return { status: null, stdout: "", stderr: "", seconds };
  }
  return {
    status: result.status,
    signal: result.signal,
    stdout: capture ? (result.stdout ?? "") : "",
    stderr: capture ? (result.stderr ?? "") : "",
    seconds,
  };
};

// 跑一件带覆盖汇总的测试：退出码非 0 → FAIL；读它落盘的覆盖 JSON，有缺口 → SKIP（列出缺口）。
const runWithCoverage = (id, script, extraArgs = [], env = {}) => {
  const coverageOut = join(runDir, "coverage", `${id.replace(/[^A-Za-z0-9._-]+/g, "_")}.json`);
  const r = run(id, process.execPath, [script, ...extraArgs, "--coverage-out", coverageOut], {
    env,
    capture: false,
  });
  if (r.status !== 0) {
    section(id, "FAIL", r.seconds, `exit=${r.status}${r.signal ? ` signal=${r.signal}` : ""}`);
    return;
  }
  let summary = null;
  try {
    summary = JSON.parse(readFileSync(coverageOut, "utf8"));
  } catch {
    // 测试没有写出覆盖汇总：按「无法确认覆盖」处理，不默认当作完整。
  }
  if (!summary) {
    section(id, "SKIP", r.seconds, "未写出覆盖汇总（无法确认是否有段未执行）");
    return;
  }
  const gaps = [...(summary.gaps ?? []), ...(summary.platformNa ?? [])];
  if (gaps.length > 0) section(id, "SKIP", r.seconds, `${gaps.length} 段未执行：${gaps.join("；")}`);
  else section(id, "PASS", r.seconds, `passed=${summary.passed ?? "n/a"}`);
};

// 段间 settle：多段各自 spawn/kill Helper broker，紧邻段的实例可能读到仍存活的租约持有者。
// 等待本机无存活的自建/参照 Helper 进程（至多 30 s）。等不到：默认告警并记 SKIP，
// 严格模式记 FAIL——无法证明下一段不受残留进程影响时，不得当作有效结果。
const settleBetweenSections = (id) => {
  const deadline = Date.now() + 30000;
  for (;;) {
    const out = spawnSync("/bin/ps", ["-axo", "command="], { encoding: "utf8" }).stdout ?? "";
    const live = out
      .split("\n")
      .filter(
        (l) =>
          /Computer Use\.app\/Contents\/MacOS\/(ZCode|Drora) Computer Use/.test(l) &&
          !l.includes("/.zcode/"),
      );
    if (live.length === 0) return true;
    if (Date.now() > deadline) {
      const detail = `仍有 ${live.length} 个 Helper 进程存活`;
      section(id, opts.requireFullCoverage ? "FAIL" : "SKIP", "30.0", detail);
      return false;
    }
    spawnSync(process.execPath, ["-e", "setTimeout(()=>0,500)"]);
  }
};

const addonUnderTest = opts.live
  ? join(builtApp, "Contents", "Resources", "ax_native.node")
  : repoMacAddon;

if (opts.live) {
  // 1. 构建 .app（--fast 跳过）。按产品分发 profile 构建：CUA_HELPER_ALLOW_UNSIGNED_LAUNCHER=1——与
  //    packages/desktop/scripts/prepare-cua-helper.mjs 的缺省一致（路线 A 恒折叠）。裸 `build:darwin-app`
  //    产出的是不发布的严格 profile，发射契约的 E2E 段靠路线 A 的同 uid 逃生口接入，对严格产物必败。
  if (!opts.fast) {
    const r = run("build:darwin-app", process.execPath, [join(packageRoot, "build-cua-helper-app.mjs")], {
      env: { CUA_HELPER_ALLOW_UNSIGNED_LAUNCHER: "1" },
    });
    if (r.status !== 0) section("build:darwin-app", "FAIL", r.seconds, `exit=${r.status}`);
    else section("build:darwin-app", "PASS", r.seconds);
  } else if (!existsSync(builtExe)) {
    console.error("--fast 需要既有产物；先不带 --fast 跑一次。");
    process.exit(2);
  }
  const provenance = run("provenance smoke", builtExe, ["--cua-helper-provenance-smoke"]);
  section("provenance smoke", provenance.status === 0 ? "PASS" : "FAIL", provenance.seconds);
}

// 参照钉版段：三个参照物逐个报结论（钉版 / 不在本机），有漂移即 FAIL——后面各段只拿钉版的。
if (driftedRefs.length > 0) {
  section("official-reference-pin", "FAIL", "0.0", driftedRefs.map((r) => r.problem).join("；"));
} else {
  section("official-reference-pin", "PASS", "0.0", Object.values(officialRefs).map(referenceLine).join("；"));
}

// 2. Mach-O 静态基线门禁。参照：钉版的 --official 二进制优先，否则仓内官方契约（存在才用）。
//    参照存在就带全部红线（--strict）做逐项比对——我方与官方的已知差异如实记 FAIL；
//    没有任何参照（或显式 --macho-self-only）时只做结构自检，如实记 SKIP：「与官方逐项比对」没做就不算做过。
{
  const hasContract = !opts.machoSelfOnly && existsSync(defaultContractPath(packageRoot));
  const machoOfficial = opts.machoSelfOnly ? undefined : pinnedPath("macAddon");
  const compared = Boolean(machoOfficial) || hasContract;
  // --macho-self-only 是诊断用的「只看结构」：不叠加红线，否则当前入库件的已知不一致会让它永远过不了。
  const args = [tool("check-mac-macho-baseline.mjs"), "--addon", addonUnderTest];
  if (!opts.machoSelfOnly) args.push("--strict");
  if (machoOfficial) args.push("--official", machoOfficial);
  if (!compared) args.push("--self-only");
  // 指定的参照不是登记的那一份（漂移 / 放错文件）：这一段无从比对，直接判失败，不回落到契约再跑一遍。
  const drifted = !opts.machoSelfOnly && officialRefs.macAddon.status === "mismatch";
  const r = drifted ? { status: null, seconds: "0.0" } : run("macho-baseline", process.execPath, args);
  if (drifted) {
    section("macho-baseline", "FAIL", "0.0", `官方参照未钉版——${officialRefs.macAddon.problem}`);
  } else if (r.status !== 0) {
    section("macho-baseline", "FAIL", r.seconds, `exit=${r.status}${compared ? "" : "（结构自检未过）"}`);
  } else if (!compared) {
    section(
      "macho-baseline",
      "SKIP",
      r.seconds,
      opts.machoSelfOnly
        ? "--macho-self-only：只做了结构自检，未与官方 Mach-O 逐项比对"
        : "未提供 --official 且仓内无官方契约：只做了结构自检，未与官方 Mach-O 逐项比对",
    );
  } else {
    section(
      "macho-baseline",
      "PASS",
      r.seconds,
      machoOfficial
        ? `参照：官方二进制 ${machoOfficial}${hasContract ? "（并与仓内契约做一致性核对）" : ""}`
        : "参照：仓内官方契约 official-4.0.0-mac.contract.json",
    );
  }
}

// 3. ax_native 接口（双向漂移）。导出面计数随第七十二轮自建产物换装为 136，清单见 ax-native-expected.txt。
for (const [id, name] of [
  ["probe ax_native (136 exports)", "probe-ax-native.mjs"],
  ["interface drift check", "check-ax-native-interface.mjs"],
  ["native link integrity", "check-native-link-integrity.mjs"],
]) {
  const r = run(id, process.execPath, [tool(name), addonUnderTest]);
  section(id, r.status === 0 ? "PASS" : "FAIL", r.seconds, r.status === 0 ? "" : `exit=${r.status}`);
}

// 4. 打包保真（仅 --live）：产物里的 ax_native 必须与仓内定版 native/ax_native_mac.node 逐字节一致。
//    这一条只证明「构建链原样带入了仓内定版文件」，不证明定版文件由现行源码编出——后者在 macOS 侧
//    没有工具（盘点 §4.16），下方如实记为缺口。
if (opts.live) {
  const ours = sha(addonUnderTest);
  const pinned = sha(repoMacAddon);
  if (ours !== pinned) {
    section("packaging.addon-fidelity", "FAIL", "0.0", `产物 ${ours.slice(0, 16)}… ≠ 定版 ${pinned.slice(0, 16)}…`);
  } else {
    section("packaging.addon-fidelity", "PASS", "0.0", `sha256 ${ours.slice(0, 16)}…`);
  }
}
section(
  "provenance.source-rebuild",
  "SKIP",
  "0.0",
  "macOS 侧尚无「从源码重建 → 与定版逐字节比对」的溯源门（S3a 交付）",
);

// 5. zcode-cua 包验收测试（带覆盖汇总的件按落盘 JSON 判跳过）。
settleBetweenSections("settle.before-tests");
runWithCoverage("restored smoke (mock broker)", test("restored-smoke.mjs"));
if (opts.live) {
  // embeddedBuildId 的验收对象是我方构建产物；bundle id 与我方期望恒异的官方 staging 副本不再作安装对象。
  const embedded = run(
    "embeddedBuildId wiring",
    process.execPath,
    [test("embedded-build-id.mjs"), builtApp],
  );
  section("embeddedBuildId wiring", embedded.status === 0 ? "PASS" : "FAIL", embedded.seconds);
  // 发射契约：E2E 段需要产品 launcher 祖先与折叠产物；没跑到会被测试自己记进覆盖汇总。
  runWithCoverage("launch contract (R10 版)", test("mac-launch-contract.mjs"), [builtApp]);
}

// 6. Helper JS 静态对照（macOS 入口 / Windows 入口）。工具以行首 `[SKIP]` 表示参照物缺失并以 0 退出，
//    这里读输出如实记跳过，不计入通过。参照物经登记表解析（见上）：钉版的才通过 --official 传给工具；
//    不在本机时工具自行记 [SKIP]，找到的不是登记的那一份时工具自己判失败。
//    两个入口的参照物是两个文件（macOS Helper 可执行文件 / Windows 包内 windows-helper.js），
//    各用各的参数——把 macOS 参照传给 --windows 那一次会把两个不同的文件对在一起（返修时实测到的误报）。
for (const [id, windows, keep] of [
  ["helper js static parity", false, /^官方 Helper |^自有模块：|^第三方模块 |静态对照通过/],
  ["helper js static parity (windows)", true, /^官方 Helper |^自有模块：|^第三方模块 |静态对照通过/],
]) {
  const reference = officialRefs[windows ? "windowsHelper" : "macHelper"];
  const officialArgs = reference.status === "pinned" ? ["--official", reference.path] : [];
  const r = run(
    id,
    process.execPath,
    [tool("parity-helper-js.mjs"), ...officialArgs, ...(windows ? ["--windows"] : [])],
    { capture: true },
  );
  if (r.status !== 0) {
    process.stdout.write(`${r.stdout}${r.stderr}`);
    section(id, "FAIL", r.seconds, `exit=${r.status}`);
  } else if (/^\[SKIP\]/m.test(r.stdout)) {
    section(id, "SKIP", r.seconds, r.stdout.split("\n")[0]);
  } else {
    console.log(`${r.stdout.split("\n").filter((line) => keep.test(line)).join("\n")}\n`);
    section(
      id,
      "PASS",
      r.seconds,
      referenceLine(reference),
    );
  }
}

// 7. Helper 动态对照（仅 --live；会拉起本仓 Helper）。
if (opts.live) {
  settleBetweenSections("settle.before-wire");
  const r = run("helper wire parity", process.execPath, [tool("parity-helper-wire.mjs")]);
  section("helper wire parity", r.status === 0 ? "PASS" : "FAIL", r.seconds, r.status === 0 ? "" : `exit=${r.status}`);
}

// —— 汇总与落盘 ——
const failed = sections.filter((s) => s.status === "FAIL");
const skippedSections = sections.filter((s) => s.status === "SKIP");
const pass = failed.length === 0 && !(opts.requireFullCoverage && skippedSections.length > 0);
const summary = {
  tool: "verify-mac-alignment",
  mode: opts.live ? "live" : "static-only",
  requireFullCoverage: opts.requireFullCoverage,
  startedAt: startedAt.toISOString(),
  finishedAt: new Date().toISOString(),
  addonUnderTest: { path: addonUnderTest, sha256: existsSync(addonUnderTest) ? sha(addonUnderTest) : null },
  official: officialRefs.macAddon.path ? { path: officialRefs.macAddon.path, sha256: officialRefs.macAddon.sha256 } : null,
  officialReferences: Object.fromEntries(
    Object.entries(officialRefs).map(([key, r]) => [key, { status: r.status, path: r.path, sha256: r.sha256, source: r.source ?? null }]),
  ),
  pass,
  counts: {
    pass: sections.filter((s) => s.status === "PASS").length,
    fail: failed.length,
    skip: skippedSections.length,
  },
  sections,
};
writeFileSync(join(runDir, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`);
console.log("\n段\t结论\t秒\t说明");
for (const s of sections) console.log(`${s.id}\t${s.status}\t${s.seconds}\t${s.detail}`);
console.log(
  `\nSUMMARY verify-mac-alignment: mode=${summary.mode} pass=${summary.counts.pass} fail=${summary.counts.fail} ` +
    `skipped=${summary.counts.skip} coverageGaps=${skippedSections.length} strict=${opts.requireFullCoverage} out=${runDir}`,
);
if (!pass) {
  console.error(
    failed.length > 0
      ? `FAIL verify-mac-alignment: ${failed.length} 段失败（${failed.map((s) => s.id).join("；")}）`
      : `FAIL verify-mac-alignment: --require-full-coverage 拒绝 ${skippedSections.length} 个未完整执行的段`,
  );
}
process.exit(pass ? 0 : 1);
