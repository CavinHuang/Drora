// 双口径覆盖汇总（S1，specs/mac-cua-helper-app-alignment.md §十.1）。
// 验收测试里的「因平台、开关或参照物缺失而没跑的段」以前被静默吞掉、末尾照常打印通过并以 0 退出。
// 这里给出两件套唯一出处：
//   默认模式：显式打印并落盘 SKIPPED / coverageGaps 计数（不阻断）；
//   严格模式（--require-full-coverage 或 CUA_REQUIRE_FULL_COVERAGE=1）：任何覆盖缺口都非零退出。
// 平台不适用（platformNa，例如 linux 上没有 installer 面）单独计数，不算缺口——在该平台上它不可能执行，
// 与「环境缺失」是两回事；汇总行里照样打印，不隐藏。
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

export const REQUIRE_FULL_COVERAGE_ENV = "CUA_REQUIRE_FULL_COVERAGE";
export const COVERAGE_OUT_ENV = "CUA_COVERAGE_OUT_DIR";

export function strictCoverageRequested(argv = process.argv.slice(2), env = process.env) {
  return argv.includes("--require-full-coverage") || env[REQUIRE_FULL_COVERAGE_ENV] === "1";
}

export function coverageExitCode({ failures = 0, gaps = [], platformNa = [], strict = false }) {
  if (failures > 0) return 1;
  // 严格模式下平台不适用也不豁免整件测试：整件不适用应由调用方不发起该测试，而不是在这里放行。
  if (strict && (gaps.length > 0 || platformNa.length > 0)) return 1;
  return 0;
}

// 落盘路径：--coverage-out <path> > CUA_COVERAGE_OUT_DIR/<tool>.json > <本包>/node_modules/.cache/cua-coverage/<tool>.json
export function coverageOutPath(tool, argv = process.argv.slice(2), env = process.env) {
  const i = argv.indexOf("--coverage-out");
  if (i >= 0 && argv[i + 1]) return argv[i + 1];
  const eq = argv.find((a) => a.startsWith("--coverage-out="));
  if (eq) return eq.slice("--coverage-out=".length);
  if (env[COVERAGE_OUT_ENV]) return join(env[COVERAGE_OUT_ENV], `${tool}.json`);
  const here = dirname(fileURLToPath(import.meta.url));
  return join(here, "..", "node_modules", ".cache", "cua-coverage", `${tool}.json`);
}

export function buildCoverageSummary({ tool, passed, failures = [], skipped = [], platformNa = [], strict }) {
  return {
    tool,
    // 断言驱动的测试没有「通过条数」可数时传 undefined，汇总里如实记 null，不编造数字。
    passed: typeof passed === "number" ? passed : null,
    failed: failures.length,
    skipped: skipped.length,
    platformNotApplicable: platformNa.length,
    coverageGaps: skipped.length,
    strict,
    gaps: skipped,
    platformNa,
    failures,
    finishedAt: new Date().toISOString(),
  };
}

// 打印汇总行、落盘 JSON，返回进程退出码（调用方负责 process.exit）。
export function finishCoverage({ tool, passed, failures = [], skipped = [], platformNa = [] }) {
  const strict = strictCoverageRequested();
  const summary = buildCoverageSummary({ tool, passed, failures, skipped, platformNa, strict });
  const out = coverageOutPath(tool);
  try {
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, `${JSON.stringify(summary, null, 2)}\n`);
  } catch (error) {
    // 落盘失败不得静默：汇总行仍在 stdout，但退出码按失败处理。
    console.error(`FAIL ${tool}: 覆盖汇总落盘失败 ${out}（${String(error?.message ?? error)}）`);
    return 1;
  }
  console.log(
    `SUMMARY ${tool}: passed=${summary.passed ?? "n/a"} failed=${summary.failed} skipped=${summary.skipped} ` +
      `platformNa=${summary.platformNotApplicable} coverageGaps=${summary.coverageGaps} strict=${strict} coverageOut=${out}`,
  );
  // 失败条数取数值 summary.failed（不是 failures 数组：数组参与 `> 0` 比较恒为 false，
  // 会让「任一断言失败必非零」整条失效——S1 返修时由进程级失败样本回归抓到）。
  const code = coverageExitCode({ failures: summary.failed, gaps: skipped, platformNa, strict });
  if (code !== 0) {
    const why =
      summary.failed > 0
        ? `${summary.failed} 项断言失败`
        : `严格模式拒绝 ${summary.coverageGaps} 个跳过段 / ${summary.platformNotApplicable} 个平台不适用段`;
    console.error(`FAIL ${tool}: ${why}${skipped.length ? `（${skipped.join("；")}）` : ""}`);
  }
  return code;
}
