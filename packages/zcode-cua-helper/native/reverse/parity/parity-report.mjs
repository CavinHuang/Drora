// Markdown 只投影和 JSON 相同的目录、缺口及已完成观测。
export function renderMatrixMd(R) {
  const L = [];
  L.push("# ax_native 行为对齐矩阵报告", "");
  L.push(`- 生成：${R.meta.ts}　会话：${R.meta.lock}`, `- 报告目录：\`${R.meta.out}\``, "");
  if (R.error) L.push(`- 错误：${R.error}`);
  if (R.summary) L.push(`- ${R.summary.line}`);
  for (const gap of R.fixtureGaps ?? []) L.push(`- 夹具缺口：${gap.kind} ${gap.path ?? ""}`);
  L.push(`- 官方：\`${R.meta.official}\`　sha256=${R.meta.officialSha}　${R.meta.officialBytes}B`);
  L.push(`- 我方：\`${R.meta.ours}\`　sha256=${R.meta.oursSha}　${R.meta.oursBytes}B`, "");
  L.push("## 汇总", "", "| 层 | 目录 | 执行 | 过滤 | 一致 | 差异 | 稳定 | 计时 | 噪音 | 顺序敏感 | 阻塞 | 跳过 | 缺契约 | 未复核 | 错误 |", "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|");
  for (const [tier, t] of Object.entries(R.tiers)) {
    L.push(`| ${tier} | ${t.catalog ?? t.total} | ${t.executed} | ${t.filtered} | ${t.same} | ${t.diff} | ${t.stable} | ${t.timing} | ${t.noisy} | ${t.orderSensitive} | ${t.blocked} | ${t.skipped} | ${t.noSig ?? 0} | ${t.notChecked} | ${t.error} |`);
  }
  L.push("");
  if (R.keys) {
    L.push("## 导出面", "", `- 官方 ${R.keys.off.length} 项 / 我方 ${R.keys.our.length} 项；注册序${R.keys.sameOrder ? "一致" : "**不一致**"}；集合差：官方独有 ${R.keys.onlyOff.length}，我方独有 ${R.keys.onlyOur.length}`, "");
  }
  for (const [tier, t] of Object.entries(R.tiers)) L.push(...renderTier(tier, t));
  return L.join("\n");
}
function renderTier(tier, t) {
  const L = [];
  L.push(`## ${tier} 层明细`, "");
  if (t.note) L.push(`- ${t.note}`);
  for (const f of t.filters) L.push(`- [filtered] **${f.id ?? f.name}** ${f.reasons.join("，")}`);
  for (const f of t.fixtureGaps) L.push(`- [fixture] **${f.id}** ${f.kind} ${f.label ?? f.slot ?? ""} ${f.attempt ?? ""}`);
  if (tier === "A") {
    L.push("| 导出 | 类型 | forms | 一致 | 差异 | 时间类 | 卡死/崩溃 | 缺契约 |", "|---|---|---:|---:|---:|---:|---:|---|");
    for (const e of t.exports) {
      if (e.status === "filtered" || e.status === "blocked") continue;
      if (e.status === "no-sig") L.push(`| ${e.name} | curated | - | - | - | - | - | **缺** |`);
      else if (e.status === "excluded") L.push(`| ${e.name} | — | - | - | - | - | - | 有意排除：${e.note} |`);
      else L.push(`| ${e.name} | ${e.kind} | ${e.forms} | ${e.same} | ${e.diff} | ${e.timing} | ${e.special} | |`);
    }
    L.push("");
    L.push("### 差异清单（A 层）", "");
    for (const e of t.exports) for (const d of e.diffs ?? []) {
      L.push(`- **${e.name}** #${d.i} args=${d.args}　官方: ${d.off}　我方: ${d.our}${d.isolated ? "　isolated=" + d.isolated : ""}${d.note ? "　" + d.note : ""}`);
    }
    const sp = t.exports.flatMap((e) => (e.specialList ?? []).map((s) => `- **${e.name}** #${s.i} args=${s.args}　官方: ${s.off ?? "-"}　我方: ${s.our ?? "-"}　${s.cls}${s.isolated ? "　isolated=" + s.isolated : ""}`));
    if (sp.length) L.push("", "### 未完成观测（A 层）", ...sp);
    L.push(`- 隔离结果：${JSON.stringify(t.isolated)}；same-special=${t.sameSpecial}；流式未完成=${t.streamIncomplete}`);
  } else {
    for (const e of t.cases) {
      L.push(`- [${e.verdict}] **${e.id}**${e.note ? "　" + e.note : ""}`);
      if (e.first) L.push(`    - 首跑：${e.cls}；换序：${e.clsSwapped ?? "未执行"}`);
      for (const [attempt, paths] of [["首跑", e.paths], ["换序", e.pathsSwapped]]) {
        for (const p of paths?.slice(0, 6) ?? []) L.push(`    - ${attempt} \`${p.path}\` 官方=${p.a}　我方=${p.b}`);
      }
    }
  }
  L.push("");
  return L;
}
