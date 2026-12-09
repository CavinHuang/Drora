// S1 验收工具共用的覆盖率判级与报告路径。只有 claimReportDir 负责占用磁盘目录。
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

export function fullCoverage(argv = process.argv.slice(2), env = process.env) {
  return argv.includes("--require-full-coverage") || env.CUA_REQUIRE_FULL_COVERAGE === "1";
}

export function coverageSummary(tool, { skipped = 0, coverageGaps = skipped, diff = 0, error = 0 }, strict) {
  return {
    skipped, coverageGaps, diff, error,
    line: `SUMMARY ${tool}: skipped=${skipped} coverageGaps=${coverageGaps}`,
    exitCode: Number(diff > 0 || error > 0 || (strict && coverageGaps > 0)),
  };
}

export function reportDir({ workspaceRoot, tool, out, now, pid, exists = () => false }) {
  const timestamp = now.toISOString().replaceAll(":", "-");
  const dir = out ? resolve(out) : resolve(workspaceRoot, "out/cua-native-alignment/e2e-evidence/mac/parity", tool, `${timestamp}-${pid}`);
  if (exists(dir)) throw Object.assign(new Error(`报告目录已存在：${dir}`), { code: "EEXIST" });
  return dir;
}

export function claimReportDir(options) {
  const dir = reportDir(options);
  mkdirSync(dirname(dir), { recursive: true });
  // 原子占用末级目录，避免两个并发运行通过同一次 exists 检查。
  mkdirSync(dir);
  return dir;
}

export const notExecuted = (kind, reason) => ({ __parityUnexecuted: kind, reason });
export const hasIdleEvidence = (idle, min) => Number.isFinite(idle) && idle >= min;
export const shouldRerun = (cls) => ["exact", "order-only", "timing-only", "value"].includes(cls);
const observedDiff = (cls) => shouldRerun(cls) && cls !== "exact";

export function selectCases(cases, cfg) {
  const selected = [], filtered = [];
  for (const c of cases) {
    const reasons = [];
    if (cfg.only && !cfg.only.test(c.id)) reasons.push("--only");
    if (!cfg.attended && c.attended) reasons.push("requires --attended");
    if (cfg.skipGlobal && c.need === "front") reasons.push("--skip-global");
    if (cfg.onlyGlobal && c.need !== "front") reasons.push("--only-global");
    if (cfg.noTargets && !c.id.startsWith("R/peer/")) reasons.push("--no-targets");
    if (cfg.list) reasons.push("--list");
    if (reasons.length) filtered.push({ id: c.id, reasons });
    else selected.push(c);
  }
  return { selected, filtered };
}

export function interruptCase(rec, note, status) {
  return {
    ...rec,
    verdict: status,
    note,
    notChecked: true,
    observedDiff: Boolean(rec.observedDiff || observedDiff(rec.cls) || observedDiff(rec.clsSwapped)),
  };
}

export function summarizeCases(cases, filters, relaunches = 0) {
  const count = (verdict) => cases.filter((c) => c.verdict === verdict).length;
  const fixtureGaps = cases.flatMap((c) => [
    ["first", c.first], ["swapped", c.swapped], ["selfOff", c.selfOff], ["selfOur", c.selfOur],
  ].flatMap(([attempt, p]) => [
    ...((p?.anchorFallbacks ?? []).map((label) => ({ id: c.id, attempt, kind: "anchor", label }))),
    ...(p?.offResetFallback ? [{ id: c.id, attempt, kind: "reset", slot: "off" }] : []),
    ...(p?.ourResetFallback ? [{ id: c.id, attempt, kind: "reset", slot: "our" }] : []),
  ]));
  return {
    cases, filters, relaunches, fixtureGaps,
    total: cases.length + filters.length,
    attempted: cases.filter((c) => c.first).length,
    executed: cases.filter((c) => c.first && (shouldRerun(c.cls) || c.cls == null)).length,
    filtered: filters.length,
    same: count("same"), stable: count("stable"), timing: count("timing"),
    noisy: count("noisy"), orderSensitive: count("order-sensitive"), special: 0,
    diff: cases.filter((c) => c.observedDiff || ["stable", "timing", "noisy", "order-sensitive"].includes(c.verdict)).length,
    blocked: count("blocked"), skipped: count("skipped") + count("unexecuted"),
    error: count("error"), notChecked: cases.filter((c) => c.notChecked).length,
  };
}

export function blockedTier(cases, filters, note) {
  return { ...summarizeCases(cases.map((c) => ({ id: c.id, verdict: "blocked", note })), filters), note };
}

export function summarizeBattery(exports) {
  const sum = (field) => exports.reduce((n, e) => n + (e[field] ?? 0), 0);
  const status = (name) => exports.filter((e) => e.status === name);
  const diffs = exports.flatMap((e) => e.diffs ?? []);
  const specials = exports.flatMap((e) => e.specialList ?? []);
  const isolated = {};
  for (const d of [...diffs, ...specials]) {
    if (d.isolated) isolated[d.isolated] = (isolated[d.isolated] ?? 0) + 1;
  }
  const fixtureGaps = exports.flatMap((e) => [
    ...(e.kind === "curated-fallback" ? [{ id: e.name, kind: "fallback-signature" }] : []),
    ...(e.anchorFallbacks ?? []).map((label) => ({ id: e.name, kind: "anchor", label })),
  ]);
  const filters = status("filtered");
  const sameSpecial = specials.filter((d) => d.cls === "same-special").length;
  const streamIncomplete = specials.filter((d) => d.cls.startsWith("stream-")).length;
  const noSig = status("no-sig").length;
  return {
    exports, filters, fixtureGaps, isolated, sameSpecial, streamIncomplete, noSig,
    catalog: exports.length, executed: exports.filter((e) => e.forms > 0).length,
    total: sum("forms"), same: sum("same"), timing: sum("timing"), diff: diffs.length,
    stable: isolated.stable ?? 0, special: specials.length,
    skipped: status("excluded").length + streamIncomplete + specials.filter((d) => ["same-special", "unexecuted", "unknown"].includes(d.cls)).length,
    blocked: status("blocked").length,
    error: specials.filter((d) => d.error).length + (isolated["iso-error"] ?? 0),
    filtered: filters.length, notChecked: isolated["not-checked"] ?? 0,
    noisy: 0, orderSensitive: 0,
  };
}

export function matrixSummary(report, strict = false) {
  const fields = ["same", "diff", "stable", "timing", "noisy", "orderSensitive", "blocked", "skipped", "noSig", "notChecked", "filtered", "error"];
  const tiers = report.tiers;
  const totals = {};
  for (const field of fields) totals[field] = Object.values(tiers).reduce((n, t) => n + (t[field] ?? 0), 0);
  const fixtureGaps = (report.fixtureGaps?.length ?? 0) + Object.values(tiers).reduce((n, t) => n + (t.fixtureGaps?.length ?? 0), 0);
  const coverageGaps = totals.skipped + totals.blocked + totals.noSig + totals.notChecked + totals.filtered + fixtureGaps;
  const diff = totals.diff + Number(report.keys?.sameOrder === false);
  const error = totals.error + Number(Boolean(report.error));
  const summary = coverageSummary("parity-matrix", { skipped: totals.skipped, coverageGaps, diff, error }, strict);
  return {
    ...totals, ...summary, fixtureGaps, tiers,
    line: `SUMMARY parity-matrix: skipped=${totals.skipped} blocked=${totals.blocked} coverageGaps=${coverageGaps}`,
  };
}
