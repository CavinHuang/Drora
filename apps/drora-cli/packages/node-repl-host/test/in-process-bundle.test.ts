import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildNodeReplHostBundle } from "../scripts/build.mjs";

const buildTimeoutMs = 120_000;

// 进程内 Computer Use broker 的真装配要落在宿主 bundle 里（分歧台账 87）。
// SDK 子路径 ./broker/in-process 在源码树里是上游的恒抛占位，scripts/build.mjs 打包时把它
// 指向 Helper 库入口。这里构建一份 bundle，断言还原装配的标识行在产物里、占位桩不在。
// 只做静态断言：真启动会加载本机 addon 并监听，留给显式的真机冒烟。
describe("in-process Computer Use broker assembled into the host bundle", () => {
  let outputDirectory = "";
  let outfile = "";

  beforeAll(async () => {
    outputDirectory = await mkdtemp(join(tmpdir(), "zcode-node-repl-in-process-"));
    outfile = join(outputDirectory, "server.mjs");
    await buildNodeReplHostBundle({ outfile, cuaHelperBuildId: "" });
  }, buildTimeoutMs);

  afterAll(async () => {
    if (outputDirectory) {
      await rm(outputDirectory, { force: true, recursive: true });
    }
  });

  it("carries the restored official assembly instead of the upstream placeholder", async () => {
    const bundle = await readFile(outfile, "utf8");
    // 官方 4.0.0 node-repl-host/dist/mcp/server.js 122017–122045 行的同一段标识。
    expect(bundle).toMatch(/var IN_PROCESS_CONTROLLER_VARIANT = "standalone";/u);
    expect(bundle).toMatch(/var IN_PROCESS_DISPLAY_NAME = "ZCode CLI";/u);
    expect(bundle).toMatch(/var IN_PROCESS_VERSION = "in-process";/u);
    expect(bundle).toMatch(/async function startInProcessComputerUseBroker\(options = \{\}\) \{/u);
    expect(bundle).toMatch(/startupClaimTtlMs: 0,/u);
    // 上游占位的函数形态不得出现：子路径别名一旦失效，退回的就是这个恒抛桩。
    expect(bundle).not.toMatch(/function startInProcessComputerUseBroker\(_options\)/u);
  });
});
