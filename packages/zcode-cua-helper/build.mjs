import { execFile } from "node:child_process";
import { chmod } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { build } from "esbuild";

const packageRoot = import.meta.dirname;
const serverOutputPath = resolve(packageRoot, "dist", "windows-helper.js");

await build({
  banner: { js: "#!/usr/bin/env node" },
  bundle: true,
  entryPoints: [resolve(packageRoot, "src", "windows-helper.ts")],
  format: "esm",
  legalComments: "none",
  outfile: serverOutputPath,
  platform: "node",
  target: "node24",
});

await chmod(serverOutputPath, 0o755);

await promisify(execFile)(
  process.execPath,
  [
    fileURLToPath(import.meta.resolve("typescript/bin/tsc")),
    "-b",
    "tsconfig.in-process.json",
  ],
  { cwd: packageRoot },
);
await build({
  bundle: true,
  entryPoints: [resolve(packageRoot, "src/broker/in-process/index.ts")],
  // SDK 子路径保持外部导入：库经公开入口依赖 mintBrokerSocketPath，不把 SDK 代码内联进
  // 库产物（否则宿主进程里会有两份实现）。与 windows-helper 入口一样 sharp 维持 external。
  external: ["sharp", "@drora/drora-cua/broker/socketPath"],
  format: "esm",
  legalComments: "none",
  outfile: resolve(packageRoot, "dist/broker/in-process/index.js"),
  platform: "node",
  target: "node24",
});
