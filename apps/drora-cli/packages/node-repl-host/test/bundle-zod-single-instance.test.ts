import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildNodeReplHostBundle } from "../scripts/build.mjs";

const buildTimeoutMs = 120_000;

// 修复原因（2026-12-10，台账 112）：apps/drora-cli 是独立 pnpm workspace，宿主自己的 zod 与
// scripts/build.mjs 的别名指进来的引擎／Helper／shared 源码解析到的 zod 是同一版本的两份物理
// 拷贝，曾一起进 bundle——同一个进程里两个 zod 实例并存，跨实例的 instanceof 与注册表互不
// 相认，产物也白白多出约 75 万字节。构建脚本把所有 zod 导入统一按本包目录解析；这里构建
// 一份产物做静态断言。独立成文件、不并进上游的 bundle-smoke.test.ts，是为了让那份测试与
// 上游保持逐字节相同（黄金对照里不新增内容不同的文件）。
describe("node_repl host bundle carries a single physical copy of zod", () => {
  let outputDirectory = "";
  let outfile = "";

  beforeAll(async () => {
    outputDirectory = await mkdtemp(join(tmpdir(), "drora-node-repl-zod-"));
    outfile = join(outputDirectory, "server.mjs");
    await buildNodeReplHostBundle({ outfile, cuaHelperBuildId: "" });
  }, buildTimeoutMs);

  afterAll(async () => {
    if (outputDirectory) {
      await rm(outputDirectory, { force: true, recursive: true });
    }
  });

  it("resolves every zod import to one package directory", async () => {
    // esbuild 给每个模块留一行 `// <路径>` 注释，按它数物理拷贝。同一个文件经带 `.js` 与不带后缀
    // 两个说明符引入时会出现两行头（官方 bundle 也如此），所以比较的是路径里 `zod/` 之前的部分
    // 有几种，不是头的条数。
    const bundle = await readFile(outfile, "utf8");
    const banners = [...bundle.matchAll(/^\/\/ (\S.*)$/gmu)].map((match) => match[1] ?? "");
    const zodModules = banners.filter((banner) => /(?:^|\/)node_modules\/zod\//u.test(banner));

    // 前提：宿主 bundle 确实打包了 zod，否则下面的断言空转。
    expect(zodModules.length).toBeGreaterThan(50);
    const physicalRoots = new Set(
      zodModules.map((banner) => banner.slice(0, banner.indexOf("zod/") + "zod/".length)),
    );
    expect([...physicalRoots]).toHaveLength(1);
  });
});
