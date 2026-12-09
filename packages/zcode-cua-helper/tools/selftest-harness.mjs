// 可归因自检的通用执行器（PE / Mach-O 门禁共用——归因规则只此一份）。
// 每个用例声明 mustFail：必须因这处变异而失败的检查 id（"parse" 表示必须被解析器拒绝）。
// 判为通过需要同时成立：
//   caught      变异体被拦下；对照的结论与预期一致（阳性对照全过、阴性对照在指定项上红）；
//   attributed  mustFail 的每一项都在失败项里；
//   baseClean   同配置下未变异的底件通过 mustFail 的每一项——底件本来就红的检查不能用来给变异体定罪
//              （仅变异体要求；阴性对照按设计就在指定项上红）；
//   detailOk    detailIncludes 的每个片段都出现在某条失败项的明细里；
//   mustPass    必须仍然通过的检查项都通过（例如「签名件在证书表后追加字节」时签名本身仍须 valid）。

// 可选对照：依赖「本机才有的官方二进制」的用例用 skipReason 声明缺席原因——单列为未执行、不计入通过；
// 严格模式（requireFullCoverage）下它的缺席使自检失败。
export function runAttributedCases({ cases, parse, evaluate }) {
  const runCase = (c) => {
    const entry = {
      name: c.name,
      kind: c.kind,
      caught: false,
      attributed: false,
      baseClean: false,
      detailOk: false,
      failedIds: [],
      mustFail: c.mustFail ?? [],
      error: null,
      pass: false,
    };
    const mustFail = c.mustFail ?? [];
    try {
      if (c.kind === "mutant" && mustFail[0] === "parse") {
        parse(c.base);
        entry.baseClean = true;
        let thrown = null;
        try {
          parse(c.mutate(c.base));
        } catch (error) {
          thrown = error;
        }
        entry.caught = thrown !== null;
        entry.attributed = entry.caught;
        entry.detailOk = true;
        entry.error = thrown ? String(thrown.message) : "解析器接受了畸形文件";
        entry.pass = entry.caught;
        return entry;
      }
      // 未变异的底件：与候选同配置（变异的是契约本身时，底件配未篡改的那份契约）。
      const baseReport = evaluate(c.base, c.baseOptions ?? c.options);
      entry.baseClean = mustFail.every((id) => baseReport.checks.find((x) => x.id === id)?.pass === true);
      // 变异体一律按候选配置评估：变异可以落在字节里（有 mutate），也可以落在配置里
      //（例如被篡改的契约——没有 mutate，候选就是底件字节 + 被改过的配置）。
      const isMutant = c.kind === "mutant";
      const report = isMutant ? evaluate(c.mutate ? c.mutate(c.base) : c.base, c.options) : baseReport;
      entry.failedIds = report.checks.filter((x) => !x.pass).map((x) => x.id);
      entry.caught = c.kind === "positive-control" ? report.pass : !report.pass;
      entry.attributed = mustFail.every((id) => entry.failedIds.includes(id));
      entry.detailOk = (c.detailIncludes ?? []).every((needle) =>
        report.checks.some((x) => !x.pass && x.detail.includes(needle)),
      );
      entry.pass =
        entry.caught &&
        entry.attributed &&
        entry.detailOk &&
        (!isMutant || entry.baseClean) &&
        (c.mustPass ?? []).every((id) => report.checks.find((x) => x.id === id)?.pass === true);
      if (!entry.pass) entry.error = `failed=[${entry.failedIds.join(", ")}] baseClean=${entry.baseClean}`;
      return entry;
    } catch (error) {
      entry.error = String(error?.message ?? error);
      return entry;
    }
  };
  const results = [];
  const skipped = [];
  for (const c of cases) {
    if (c.skipReason) skipped.push({ name: c.name, reason: c.skipReason });
    else results.push(runCase(c));
  }
  return { results, skipped };
}

export function summarizeResults({ results, skipped = [] }, { requireFullCoverage = false } = {}) {
  const countKind = (predicate) => results.filter((r) => predicate(r.kind) && r.pass).length;
  return {
    pass: results.every((r) => r.pass) && !(requireFullCoverage && skipped.length > 0),
    skipped,
    total: results.length,
    passed: results.filter((r) => r.pass).length,
    mutants: results.filter((r) => r.kind === "mutant").length,
    mutantsPassed: countKind((k) => k === "mutant"),
    controls: results.filter((r) => r.kind !== "mutant").length,
    controlsPassed: countKind((k) => k !== "mutant"),
    results,
  };
}

export function printSelfTest(st, { json = false, label = "门禁" } = {}) {
  if (json) {
    console.log(JSON.stringify(st, null, 2));
    return;
  }
  for (const r of st.skipped ?? []) console.log(`  未执行 ${r.name}: ${r.reason}`);
  for (const r of st.results) {
    console.log(
      `  ${r.pass ? "PASS" : "FAIL"} ${r.name} (${r.kind}): caught=${r.caught} attributed=${r.attributed} ` +
        `baseClean=${r.baseClean} detailOk=${r.detailOk} mustFail=[${r.mustFail.join(", ")}]` +
        (r.error ? `\n       ${r.error}` : ""),
    );
  }
  const skipped = st.skipped ?? [];
  // 全部执行项都通过却仍判失败，只可能是严格模式拒绝了未执行的可选对照——把原因写出来，避免「失败 (16/16)」的自相矛盾。
  const why =
    !st.pass && st.passed === st.total && skipped.length > 0
      ? `——严格模式拒绝 ${skipped.length} 个未执行的可选对照`
      : skipped.length > 0
        ? `；${skipped.length} 个可选对照未执行`
        : "";
  console.log(
    `\n${label}自检${st.pass ? "通过 ✓" : "失败 ✗"} (${st.passed}/${st.total}：变异体 ${st.mutantsPassed}/${st.mutants} 被归因拦截，` +
      `对照 ${st.controlsPassed}/${st.controls} 结论符合预期${why})`,
  );
}
