import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { promisify } from "node:util";
import ts from "typescript";

test("import from the built package keeps process streams, listeners and natural exit", async () => {
  const script = `
    import assert from "node:assert/strict";
    const stderr = process.stderr.write, stdout = process.stdout.write;
    const signals = ["exit", "SIGINT", "SIGTERM"];
    const counts = () => signals.map(signal => process.listenerCount(signal));
    const before = counts();
    assert.equal(stderr, Object.getPrototypeOf(process.stderr).write);
    const entry = await import("@drora/drora-cua-helper-runtime/broker/in-process");
    assert.deepEqual(Object.keys(entry), ["createInProcessComputerUseBrokerEngine"]);
    assert.equal(typeof entry.createInProcessComputerUseBrokerEngine, "function");
    assert.equal(process.stderr.write, stderr);
    assert.equal(process.stdout.write, stdout);
    assert.deepEqual(counts(), before);
    process.stdout.write("imported");
  `;
  const { stdout, stderr } = await promisify(execFile)(
    process.execPath,
    ["--input-type=module", "--eval", script],
    { cwd: import.meta.dirname, timeout: 10_000, killSignal: "SIGKILL" },
  );
  assert.equal(stdout, "imported");
  assert.equal(stderr, "");
});

test("public options and broker declaration match every SDK field", async () => {
  const read = (path) => readFile(new URL(path, import.meta.url), "utf8");
  const [sdk, library] = await Promise.all([
    read("../../zcode-cua/broker-in-process.d.ts"),
    read("../dist/broker/in-process/index.d.ts"),
  ]);
  assert.doesNotMatch(library, /\bany\b/);
  function fields(text, name) {
    const source = ts.createSourceFile(
      "entry.d.ts",
      text,
      ts.ScriptTarget.Latest,
      true,
    );
    const iface = source.statements.find(
      (node) => ts.isInterfaceDeclaration(node) && node.name.text === name,
    );
    assert.ok(iface, `missing ${name}`);
    return iface.members
      .map((member) => member.getText(source).replace(/\s+/gu, " "))
      .sort();
  }
  for (const name of [
    "StartInProcessComputerUseBrokerOptions",
    "InProcessComputerUseBroker",
  ]) {
    assert.deepEqual(fields(library, name), fields(sdk, name));
  }
});
