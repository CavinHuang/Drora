import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildNodeReplHostBundle } from "../scripts/build.mjs";

const buildTimeoutMs = 120_000;

// 修复原因（2026-12-10，台账 112）：apps/drora-cli 是独立 pnpm workspace，宿主自己的 zod 与
// scripts/build.mjs 的别名指进来的引擎／Helper／shared 源码解析到同一版本（4.6.5）的两份物理拷贝，
// 曾一起进 bundle——同一个进程里有两套 zod 的类与原型（构造器互不相等），产物也多出约 75 万字节。
// 构建脚本把所有 zod 导入统一按本包目录解析；这里构建一份产物做静态断言。
// 独立成文件、不并进上游的 bundle-smoke.test.ts，是为了让那份测试与上游 4.2.0 的变换树
// （改名后的对照树）保持逐字节相同，黄金对照里不新增内容不同的文件。
describe("node_repl host bundle carries a single physical copy of zod", () => {
  let outputDirectory = "";
  let outfile = "";

  beforeAll(async () => {
    outputDirectory = await mkdtemp(join(tmpdir(), "drora-node-repl-zod-"));
    // 与 bundle-smoke.test.ts 同样的布局：构建脚本会把 build-identity.json 写到产物所在目录的上一级，
    // 放在 mcp/ 下面，两个产物才都落在这个临时目录里，随 afterAll 一起清掉，也不会与并行跑的
    // 其他用例共用系统临时目录下的同一个文件。
    outfile = join(outputDirectory, "mcp", "server.mjs");
    await buildNodeReplHostBundle({ outfile, cuaHelperBuildId: "" });
  }, buildTimeoutMs);

  afterAll(async () => {
    if (outputDirectory) {
      await rm(outputDirectory, { force: true, recursive: true });
    }
  });

  it("resolves every zod import to one package directory", async () => {
    // esbuild 给每个模块留一行 `// <路径>` 注释，按它数物理拷贝。同一个文件经带 `.js` 与不带后缀
    // 两个说明符引入时会出现两行头（官方 bundle 也如此），所以比较的是物理根有几种，不是头的条数。
    const bundle = await readFile(outfile, "utf8");
    const banners = [...bundle.matchAll(/^\/\/ (\S.*)$/gmu)].map((match) => match[1] ?? "");
    // 从匹配到的 `node_modules/zod/` 边界起截取物理根，路径前面有没有别的同形目录都不影响。
    const zodRoots = banners.flatMap((banner) => {
      const match = /(?:^|\/)node_modules\/zod\//u.exec(banner);
      return match ? [banner.slice(0, match.index + match[0].length)] : [];
    });

    // 前提：宿主 bundle 确实打进了 zod。宿主源码只写 `import … from "zod"`；包根的 index.js 只是一行
    // 转出口，被 esbuild 并进引用方、没有单独的模块头，实现在 v4/classic/external.js。少了这一条，
    // 上面的集合是空的，下面的断言就成了空转。
    expect(
      banners.some((banner) =>
        /(?:^|\/)node_modules\/zod\/v4\/classic\/external[.]js$/u.test(banner),
      ),
    ).toBe(true);
    // 只进 ESM：zod 的 package.json（根目录与各子目录）把 main 指向 CommonJS 的 index.cjs，
    // exports 里 import 条件才是 index.js；按目录解析会选中前者。
    expect(banners.some((banner) => /(?:^|\/)node_modules\/zod\/.*[.]cjs$/u.test(banner))).toBe(
      false,
    );
    expect(new Set(zodRoots).size).toBe(1);
  });
});
