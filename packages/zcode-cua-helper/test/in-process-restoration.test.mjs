import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { test } from "node:test";
import ts from "typescript";

const broker = new URL("../src/broker/", import.meta.url);
const officialPath =
  "/Applications/ZCode.app/Contents/Resources/glm/packages/node-repl-host/dist/mcp/server.js";

function parse(source) {
  return ts.createSourceFile(
    "snippet.js",
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.JS,
  );
}

// Walk the parser's tokens so whitespace inside a template literal remains significant.
function tokens(nodes) {
  return nodes.flatMap((node) => {
    const children = node.getChildren();
    return children.length ? tokens(children) : [node.getText()];
  });
}

test("restored assembly and logger match the two official 4.0.0 slices token for token", async (t) => {
  let official;
  try {
    official = await readFile(officialPath);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return t.skip(`Official ZCode 4.0.0 bundle is absent at ${officialPath}`);
  }
  assert.equal(
    createHash("sha256").update(official).digest("hex"),
    "d82509515dc5e616c7c9da7c3d0cb96b45b613f694bdedbf10c357addefc6b38",
  );
  const lines = official.toString("utf8").split("\n");
  for (const [file, first, last] of [
    ["inProcessBroker.ts", 122017, 122061],
    ["helperRuntimeLogger.ts", 121999, 122014],
  ]) {
    const local = await readFile(new URL(`in-process/${file}`, broker), "utf8");
    const runtime = parse(stripTypeScriptTypes(local)).statements.filter(
      (node) => !ts.isImportDeclaration(node) && !ts.isExportDeclaration(node),
    );
    const actual = tokens(runtime)
      .filter((token) => token !== "export")
      .map((token) =>
        token === "HELPER_ADDON_ENV" ? "HELPER_ADDON_ENV2" : token,
      );
    const expected = tokens(
      parse(lines.slice(first - 1, last).join("\n")).statements,
    );
    assert.deepEqual(actual, expected, file);
  }
});

test("logger body matches the private helperMain copy after type erasure and formatting", async () => {
  async function body(file) {
    const source = await readFile(new URL(file, broker), "utf8");
    const fn = parse(stripTypeScriptTypes(source)).statements.find(
      (node) =>
        ts.isFunctionDeclaration(node) &&
        node.name?.text === "helperRuntimeLogger",
    );
    assert.ok(fn?.body, file);
    // helperMain has a one-line empty debug body and a trailing object comma.
    // Type erasure also pads parameter annotations with spaces. Keep all other text, including comments.
    return fn.body
      .getText()
      .replace(
        /const write = \(level *, args *\)/u,
        "const write = (level, args)",
      )
      .replace("debug: () => {\n    }", "debug: () => {}")
      .replace(/,(\n  \};)/gu, "$1");
  }
  assert.equal(
    await body("in-process/helperRuntimeLogger.ts"),
    await body("server/helperMain.ts"),
  );
});
