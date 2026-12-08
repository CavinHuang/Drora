#!/usr/bin/env node
// mac CUA 对齐全套验收一键 runner（spec: specs/mac-cua-helper-app-alignment.md）。
// 用法：node tools/verify-mac-alignment.mjs [--fast]
//   --fast：跳过 .app 重建（复用上一次产物）。
// 串行执行各段验收，任一失败即非零退出；跳过段逐条打印原因并在末行计数，不计入通过
// （2026-11-25：addon 溯源门基线改定版产物、embeddedBuildId 对象改我方构建产物、
// 双 broker parity 移出阻断路径，spec §四.3-5；2026-11-30：5b 段接入 Helper JS 静态对照，台账 94）。
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import process from "node:process";

const packageRoot = new URL("..", import.meta.url).pathname;
const workspaceRoot = resolve(packageRoot, "../..");

const cliArgs = process.argv.slice(2);
let fast = false;
let staticOnly = false;
let live = false;
let requireFullCoverage = process.env.CUA_REQUIRE_FULL_COVERAGE === "1";
let officialAddon = undefined;
for (let i = 0; i < cliArgs.length; i += 1) {
  const a = cliArgs[i];
  if (a === "--fast") fast = true;
  else if (a === "--static-only") staticOnly = true;
  else if (a === "--live") live = true;
  else if (a === "--require-full-coverage") requireFullCoverage = true;
  else if (a === "--official") officialAddon = cliArgs[++i];
  else if (a.startsWith("--official=")) officialAddon = a.slice("--official=".length);
  else {
    console.error(`未知参数: ${a}`);
    process.exit(2);
  }
}
if (staticOnly && live) {
  console.error("--static-only 与 --live 互斥");
  process.exit(2);
}

const builtApp = resolve(packageRoot, "dist-cua-helper/Drora Computer Use.app");
const builtExe = join(builtApp, "Contents", "MacOS", "Drora Computer Use");
const repoMacAddon = resolve(packageRoot, "native/ax_native_mac.node");
const stagedApp = resolve(
  workspaceRoot,
  "packages/desktop/resources/cua-helper/ZCode Computer Use.app",
);

const skipped = [];

const run = (label, cmd, args, env) => {
  const startedAt = Date.now();
  const result = spawnSync(cmd, args, {
    stdio: "inherit",
    cwd: packageRoot,
    env: { ...process.env, ...env },
  });
  const ok = result.status === 0;
  console.log(
    `\n[${ok ? "PASS" : "FAIL"}] ${label} (${((Date.now() - startedAt) / 1000).toFixed(1)}s)\n`,
  );
  if (!ok) process.exit(1);
};

// 第五十一轮：段间 settle。多段测试各自 spawn/kill Helper broker；3.14.3 参照
// 的 SIGTERM 优雅退出较慢，紧邻段的实例可能读到仍存活/退场中的租约持有者
// （实测契约段在 parity 段刚结束后 30s 内 not-ready；单独重跑即绿）。每段
// 开始前等待本机无存活的自建/参照 Helper 进程（至多 30s），仍存活则告警放行。
function settleBetweenSections() {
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
    if (live.length === 0) return;
    if (Date.now() > deadline) {
      console.warn(
        `[verify:mac] 段间 settle 超时，仍有 ${live.length} 个 Helper 进程存活，继续执行`,
      );
      return;
    }
    spawnSync(process.execPath, ["-e", "setTimeout(()=>0,500)"]);
  }
}
const runSettled = (label, cmd, args, env) => {
  settleBetweenSections();
  run(label, cmd, args, env);
};

if (staticOnly) {
  const machoArgs = [
    join(packageRoot, "tools/check-mac-macho-baseline.mjs"),
    "--addon",
    repoMacAddon,
  ];
  if (officialAddon) machoArgs.push("--official", officialAddon);
  run("Mach-O baseline (static)", process.execPath, machoArgs);
  run("probe ax_native (136 exports)", process.execPath, [
    join(packageRoot, "tools/probe-ax-native.mjs"),
    repoMacAddon,
  ]);
  run("check ax_native interface drift", process.execPath, [
    join(packageRoot, "tools/check-ax-native-interface.mjs"),
    repoMacAddon,
  ]);
  run("native link integrity", process.execPath, [
    join(packageRoot, "tools/check-native-link-integrity.mjs"),
    repoMacAddon,
  ]);
  run("restored-smoke (mock broker)", process.execPath, [
    join(packageRoot, "../zcode-cua/test/restored-smoke.mjs"),
    ...(requireFullCoverage ? ["--require-full-coverage"] : []),
  ]);
  console.log("mac CUA 静态对齐验收通过 ✓（--static-only，零跳过）");
  process.exit(0);
}

// 1. 构建 .app（--fast 跳过）。按产品分发 profile 构建：CUA_HELPER_ALLOW_UNSIGNED_LAUNCHER=1——与
//    packages/desktop/scripts/prepare-cua-helper.mjs 的缺省一致（路线 A 恒折叠）。裸 `build:darwin-app`
//    产出的是不发布的严格 profile，第 5 段发射契约的 E2E 靠路线 A 的同 uid 逃生口接入，对严格产物必败
//    （2026-11-25 勘正：此前 runner 一直裸构建，E2E 表现为 exchange timeout）。
if (!fast) {
  run("build:darwin-app", process.execPath, [join(packageRoot, "build-cua-helper-app.mjs")], {
    CUA_HELPER_ALLOW_UNSIGNED_LAUNCHER: "1",
  });
} else if (!existsSync(builtExe)) {
  console.error("--fast 需要既有产物；先不带 --fast 跑一次。");
  process.exit(2);
}

// 2. 溯源冒烟
runSettled("provenance smoke", builtExe, ["--cua-helper-provenance-smoke"]);

// 3. ax_native 接口（双向漂移）。导出面计数随第七十二轮自建产物换装为 136
//（旧 117/125 为官方 3.11.2/3.14.3 对账线，已作废），清单见 ax-native-expected.txt。
const addonPath = join(builtApp, "Contents", "Resources", "ax_native.node");
run("probe ax_native (136 exports)", process.execPath, [
  join(packageRoot, "tools/probe-ax-native.mjs"),
  addonPath,
]);
run("interface drift check", process.execPath, [
  join(packageRoot, "tools/check-ax-native-interface.mjs"),
  addonPath,
]);
// 3b. 链接完整性：产物里不得有「运行时动态查找」的内部 C++ 符号（声明/定义不一致会被
//     -undefined dynamic_lookup 静默放行，运行时调 NULL；2026-11-23 行为矩阵抓到两条崩溃，
//     见 native/reverse/batches/link25-batch25.md）。官方产物同类符号数为 0。
run("native link integrity", process.execPath, [
  join(packageRoot, "tools/check-native-link-integrity.mjs"),
  addonPath,
]);

// 4. addon 溯源门（2026-11-25 修订）：产物必须与定版产物 native/ax_native_mac.node 逐字节一致——
//    校验「构建链原样打包了已验收的定版 addon」。旧口径是「与官方 staging 副本逐字节一致」，那是
//    复用官方二进制年代的校验；第七十二轮裁定①换装自建产物后该口径在 spec 作废（§二 原生层），
//    但本 runner 一直没改，自此恒失败。官方参照物的 SHA 只作参照行打印，不判。
{
  const sha = (p) => createHash("sha256").update(readFileSync(p)).digest("hex");
  const ours = sha(addonPath);
  const pinned = sha(resolve(packageRoot, "native/ax_native_mac.node"));
  if (ours !== pinned) {
    console.error(`ax_native byte mismatch vs native/ax_native_mac.node: ${ours} vs ${pinned}`);
    process.exit(1);
  }
  console.log(`[PASS] ax_native byte-identical to native/ax_native_mac.node (${ours.slice(0, 16)}…)\n`);
  const stagedAddon = join(stagedApp, "Contents", "Resources", "ax_native.node");
  if (existsSync(stagedAddon)) {
    console.log(`[参考] 官方 staging 副本 ax_native sha256 ${sha(stagedAddon).slice(0, 16)}…（自建产物不与之比对）\n`);
  }
}

// 5. zcode-cua 包测试链（restored-smoke + embedded-build-id + 发射契约 A–G）
//    发射契约 E2E 段需要产品 launcher 祖先（ZCode 桌面进程树内）；CI 设
//    MAC_LAUNCH_CONTRACT_E2E=0 只跑离线段。
runSettled("restored smoke (mock broker)", process.execPath, [
  join(packageRoot, "../zcode-cua/test/restored-smoke.mjs"),
]);
// embeddedBuildId 的验收对象是我方构建产物（该测试的缺省值；官方 staging 副本保留官方身份，
// bundle id 与我方期望恒异，2026-09-28 起不再作安装对象）。本 runner 此前一直误传 staging。
runSettled("embeddedBuildId wiring", process.execPath, [
  join(packageRoot, "../zcode-cua/test/embedded-build-id.mjs"),
  builtApp,
]);
runSettled("launch contract (R10 版)", process.execPath, [
  join(packageRoot, "../zcode-cua/test/mac-launch-contract.mjs"),
  builtApp,
]);

// 5b. Helper JS 静态对照（spec §四.3 静态段，台账 94）：本仓 Helper 源码按 build-cua-helper-app.mjs 同样的
//     esbuild 选项打成非压缩 bundle，与官方 4.0.0 Helper SEA 载荷逐模块做规范化 token 对照；非 EQUAL 的自有
//     模块必须登记在 tools/parity-helper-js-baseline.json 且指纹一致。本机没有官方发行包时工具打 [SKIP]
//     并以 0 退出（CI 无此前提）——这里如实记跳过，不计入通过。只打印汇总行，逐模块清单直接跑工具看。
{
  const startedAt = Date.now();
  const result = spawnSync(process.execPath, [join(packageRoot, "tools/parity-helper-js.mjs")], {
    cwd: packageRoot,
    encoding: "utf8",
    env: { ...process.env },
  });
  const stdout = result.stdout ?? "";
  const seconds = ((Date.now() - startedAt) / 1000).toFixed(1);
  if (result.status !== 0) {
    process.stdout.write(`${stdout}${result.stderr ?? ""}`);
    console.log(`\n[FAIL] helper js static parity (${seconds}s)\n`);
    process.exit(1);
  }
  if (/^\[SKIP\]/m.test(stdout)) {
    skipped.push("helper js static parity（本机无官方 Helper 发行包）");
    console.log(`[SKIP] ${stdout.trim()}\n`);
  } else {
    console.log(
      `${stdout
        .split("\n")
        .filter((line) => /^自有模块：|^第三方模块 |静态对照通过/.test(line))
        .join("\n")}\n`,
    );
    console.log(`[PASS] helper js static parity (${seconds}s)\n`);
  }
}

// 5c. Helper JS 静态对照——Windows 发行包入口（台账 98）：参照物换成官网 ZCode-<ver>-win-{arm64,x64}.exe 解包出的
//     resources/tools/cua-helper/dist/windows-helper.js（明文 ESM，arm64 与 x64 逐字节相同），本仓入口换成
//     src/windows-helper.ts（build.mjs 同选项）。Windows 专属模块（native/win.js、broker/server/windowsSystemSurface.js）
//     只在这条入口下装配，基线独立为 tools/parity-helper-js-windows-baseline.json。本机没有解包产物时同样 [SKIP]。
{
  const startedAt = Date.now();
  const result = spawnSync(process.execPath, [join(packageRoot, "tools/parity-helper-js.mjs"), "--windows"], {
    cwd: packageRoot,
    encoding: "utf8",
    env: { ...process.env },
  });
  const stdout = result.stdout ?? "";
  const seconds = ((Date.now() - startedAt) / 1000).toFixed(1);
  if (result.status !== 0) {
    process.stdout.write(`${stdout}${result.stderr ?? ""}`);
    console.log(`\n[FAIL] helper js static parity (windows) (${seconds}s)\n`);
    process.exit(1);
  }
  if (/^\[SKIP\]/m.test(stdout)) {
    skipped.push("helper js static parity windows 入口（本机无官网 Windows 包解包产物）");
    console.log(`[SKIP] ${stdout.trim()}\n`);
  } else {
    console.log(
      `${stdout
        .split("\n")
        .filter((line) => /^官方 Helper |^自有模块：|^第三方模块 |静态对照通过/.test(line))
        .join("\n")}\n`,
    );
    console.log(`[PASS] helper js static parity windows 入口 (${seconds}s)\n`);
  }
}

// 6. Helper 动态对照（spec §四.3 动态段，2026-12-01 落地：tools/parity-helper-wire.mjs）。
//    段 A 启动门两侧对照（官方 4.0.0 Helper 与本仓产物用同一产品发射向量 --launcher-pid 1 拉起，两侧都必须
//    fail-closed，退出码／stderr／exit-log JSONL 形态一致）；段 B wire 矩阵只跑本仓 Helper（产品分发 profile，
//    逃生旗放行未签名测试进程），期望值从官方 SEA 载荷解析（IPC 版本、invalid_request 文案、43 方法表、
//    version_mismatch 文案）。官方 Helper 的 wire 面本身不可质询：peer 门只放行 Team 8A5X4JJ39T 签名对端
//    （发行形态硬边界）。本机没有官方发行包时段 A 记 SKIP、段 B 用回退期望值冒烟。
{
  const startedAt = Date.now();
  const result = spawnSync(process.execPath, [join(packageRoot, "tools/parity-helper-wire.mjs")], {
    cwd: packageRoot,
    stdio: "inherit",
    env: { ...process.env },
  });
  const seconds = ((Date.now() - startedAt) / 1000).toFixed(1);
  if (result.status !== 0) {
    console.log(`\n[FAIL] helper wire parity (${seconds}s)\n`);
    process.exit(1);
  }
  console.log(`\n[PASS] helper wire parity (${seconds}s)\n`);
}

if (requireFullCoverage && skipped.length > 0) {
  console.error(
    `FAIL verify-mac-alignment: --require-full-coverage 拒绝 ${skipped.length} 个跳过段（${skipped.join("；")}）`,
  );
  process.exit(1);
}
console.log(
  `mac CUA 对齐验收通过 ✓（通过段之外跳过 ${skipped.length} 段${skipped.length ? "：" + skipped.join("；") : ""}）`,
);
