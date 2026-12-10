import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { test } from "node:test";
import ts from "typescript";
import { OFFICIAL_REFERENCE, resolveOfficialReference } from "../../zcode-cua/tools/official-reference.mjs";

const broker = new URL("../src/broker/", import.meta.url);
const requireFullCoverage = process.env.CUA_REQUIRE_FULL_COVERAGE === "1";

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

test("restored assembly and logger match the two official 4.2.0 slices token for token", async (t) => {
  // 官方参照走登记表（packages/zcode-cua/tools/official-reference.mjs）：本机 /Applications/ZCode.app 会随官方
  // 自动升级漂移，只有哈希等于登记值的那一份才会被采用。指定了却不存在、或放着别的版本 → 失败；不在本机 → 如实记缺口。
  const reference = resolveOfficialReference("macServerJs");
  if (reference.status === "absent") {
    const msg = `Official ZCode 4.2.0 bundle is absent (${reference.problem})`;
    if (requireFullCoverage) {
      assert.fail(`STRICT_COVERAGE_GAP: ${msg}`);
    }
    console.log(`SKIPPED in-process-restoration: ${msg} (coverageGaps=1)`);
    return t.skip(msg);
  }
  assert.equal(reference.status, "pinned", reference.problem);
  const official = await readFile(reference.path);
  // 登记值是唯一的出处：读出来的整件哈希必须等于它。这一项在仓内没有第二份对照，字面量钉值在
  // packages/zcode-cua/test/official-reference.node-test.mjs。
  assert.equal(createHash("sha256").update(official).digest("hex"), OFFICIAL_REFERENCE.macServerJs.sha256);
  const lines = official.toString("utf8").split("\n");
  // 行号是官方 4.2.0（node-repl-host 0.7.2）里的位置。4.0.0（0.7.1）时两段各在 18 行之前，切片内容逐行相同
  //（specs/cua-engine-alignment.md §8.4）；下面的逐 token 断言就是这句话的证明。
  for (const [file, first, last] of [
    ["inProcessBroker.ts", 122035, 122079],
    ["helperRuntimeLogger.ts", 122017, 122032],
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
      // 修复（W10，CI run 46729796775 x64 轨实证）：两份 .ts 源在 .gitattributes 未声明 eol，
      // Windows CI 以 core.autocrlf=true 检出为 CRLF，getText() 带 \r\n，下面两条按 \n 字面量
      // 书写的归一化替换全部落空，仅空白不同的两份源被判不等。先统一行尾为 LF 再归一化，
      // 断言语义不变（本机 LF 原样、CRLF 复现、CRLF 修复后三态实测 true/false/true）。
      .replace(/\r\n/gu, "\n")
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
