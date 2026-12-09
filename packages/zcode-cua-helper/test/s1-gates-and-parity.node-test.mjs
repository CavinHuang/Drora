import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { test } from "node:test";
import { runSelfTest as runPeSelfTest } from "../tools/check-win-pe-baseline.mjs";
import { runSelfTest as runMachoSelfTest } from "../tools/check-mac-macho-baseline.mjs";
import { userPresent } from "../native/reverse/parity/parity-engine.mjs";

const pkgRoot = resolve(import.meta.dirname, "..");

test("PE baseline gate --self-test：变异体全部被归因拦截，对照结论符合预期", () => {
  // 可归因口径（S1 返修）：每个变异体须由针对它的检查拦下，且未变异的底件通过该项。
  // 逐项断言在 s1-pe-tools.node-test.mjs；这里只守住「自检整体通过」。
  const st = runPeSelfTest();
  assert.equal(st.pass, true, JSON.stringify(st.results));
  assert.equal(st.passed, st.total);
  assert.ok(st.mutants >= 17, `mutants=${st.mutants}`);
  assert.equal(st.controls, 3);
});

test("Mach-O baseline gate --self-test：变异体全部被归因拦截，对照结论符合预期", () => {
  // 可归因口径（S1 返修）与 PE 侧一致；逐项断言在 s1-macho-tools.node-test.mjs，这里只守住整体通过。
  // 依赖本机官方 addon 的可选对照缺席时单列为未执行，不计入通过。
  const st = runMachoSelfTest();
  assert.equal(st.pass, true, JSON.stringify(st.results.filter((r) => !r.pass)));
  assert.equal(st.passed, st.total);
  assert.ok(st.mutants >= 13, `mutants=${st.mutants}`);
  assert.equal(st.mutantsPassed, st.mutants);
  assert.ok(st.controls >= 3, `controls=${st.controls}`);
});

test("parity-engine userPresent fails closed when idleSec is NaN", () => {
  assert.equal(
    userPresent({
      foreignInputAt: 0,
      lastSyntheticInputAt: 0,
      idleSec: Number.NaN,
      now: Date.now(),
      quiet: 10,
      idleWindow: 20,
      foreignTapAt: 0,
    }),
    true,
  );
  assert.equal(
    userPresent({
      foreignInputAt: 0,
      lastSyntheticInputAt: 0,
      idleSec: 45,
      now: Date.now(),
      quiet: 10,
      idleWindow: 20,
      foreignTapAt: 0,
    }),
    false,
  );
});

test("verify-mac-alignment rejects unknown CLI flags with exit code 2", () => {
  const res = spawnSync(
    process.execPath,
    [resolve(pkgRoot, "tools/verify-mac-alignment.mjs"), "--unknown-flag-s1"],
    { encoding: "utf8" },
  );
  assert.equal(res.status, 2);
});
