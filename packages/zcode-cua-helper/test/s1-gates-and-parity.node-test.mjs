import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { test } from "node:test";
import { runSelfTest as runPeSelfTest } from "../tools/check-win-pe-baseline.mjs";
import { runSelfTest as runMachoSelfTest } from "../tools/check-mac-macho-baseline.mjs";
import { userPresent } from "../native/reverse/parity/parity-engine.mjs";

const pkgRoot = resolve(import.meta.dirname, "..");

test("PE baseline gate --self-test catches all 8/8 mutants", () => {
  const st = runPeSelfTest();
  assert.equal(st.pass, true, JSON.stringify(st.results));
  assert.equal(st.caught, 8);
  assert.equal(st.total, 8);
});

test("Mach-O baseline gate --self-test catches all 4/4 mutants", () => {
  const st = runMachoSelfTest();
  assert.equal(st.pass, true, JSON.stringify(st.results));
  assert.equal(st.caught, 4);
  assert.equal(st.total, 4);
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
