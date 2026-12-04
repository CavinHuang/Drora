import { access, readdir, readFile } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import { readMachOArchs, readPeArchs } from "../../../../../scripts/native-binary-archs.mjs";
import { isRealComputerUseProducerInstalled } from "../../../../../packages/desktop/scripts/computer-use-producer.mjs";
import { stageSharpIntoBundledAgents } from "../../../../../packages/desktop/scripts/sharp-package-assets.mjs";
import { readProducerRuntimeContract } from "../../../../../packages/desktop/scripts/windows-cua-helper-assets.mjs";
import { targetParts } from "./sea-targets.mjs";

export const CUA_SEA_TARGETS = Object.freeze(["darwin-arm64", "darwin-x64", "win-arm64", "win-x64"]);
export const CUA_SEA_ADDON_SEED_PATH = "native/ax_native.node";

const resolveRepositoryRoot = (root) => resolve(root, "..", "..");
const MACOS_ADDON_PATH = "native/ax_native_mac.node";
const WINDOWS_RUNTIME_ROOT = join("runtime", "cua-helper");

// W17：Win32 自建 addon 随仓按双架构布局入库，路径由 runtime/cua-helper/package.json 的
// droraCuaRuntime.windows.nativeAddonsByArch?.[arch] ?? nativeAddon 决定。SEA 与 Electron
// Desktop / dev 解析共用同一契约读取器 readProducerRuntimeContract（非法键、非字符串、
// 绝对路径或 .. 越界一律按契约报错拒绝），不另写第三份校验口径。
async function resolveDefaultAddonPath(helperRoot, os, arch, target, hint) {
  if (os !== "win32") return join(helperRoot, MACOS_ADDON_PATH);
  const runtimeRoot = join(helperRoot, WINDOWS_RUNTIME_ROOT);
  const packageJsonPath = join(runtimeRoot, "package.json");
  let sourceAddon;
  try {
    const packageJson = JSON.parse(await readFile(packageJsonPath, "utf8"));
    sourceAddon = readProducerRuntimeContract(packageJson, runtimeRoot, arch).sourceAddon;
  } catch (error) {
    throw new Error(`Cannot read the Drora Helper runtime contract for ${target} at ${packageJsonPath}. ${hint}`, {
      cause: error,
    });
  }
  return join(runtimeRoot, sourceAddon);
}

/**
 * 规则见 apps/drora-cli/docs/design/v2/cua-standalone-in-process-broker.md「发布物（SEA）」。
 * 返回 null 表示该 target 不内置 computer-use（开源占位 producer）。
 */
export async function collectCuaRuntimeFiles({
  root,
  stagingDirectory,
  target,
  addonPath,
  producerIsReal,
  readArchs,
  stageSharp,
}) {
  const repositoryRoot = resolveRepositoryRoot(root);
  const desktopPackageRoot = join(repositoryRoot, "packages", "desktop");
  const isReal = producerIsReal ?? (() => isRealComputerUseProducerInstalled({ desktopPackageRoot }));
  if (!isReal()) return null;

  const { arch, releasePlatform } = targetParts(target);
  const os = releasePlatform === "win" ? "win32" : releasePlatform;
  // D1：本仓 producer 的 addon 由 Helper 构建链产出，SEA 复用同一份自建产物。
  const helperRoot = join(repositoryRoot, "packages", "zcode-cua-helper");
  const hint = `Provide a self-built Drora Helper addon for ${os}-${arch}.`;
  const addon =
    addonPath ?? (await resolveDefaultAddonPath(helperRoot, os, arch, target, hint));
  try {
    await access(addon);
  } catch (error) {
    throw new Error(`Cannot read ax_native.node for ${target} at ${addon}. ${hint}`, { cause: error });
  }
  // PE/Mach-O 架构强校验是防 x64/arm64 混装的事实源：契约指针只决定读哪个文件，
  // 文件字节的实际架构必须与 SEA 目标一致。
  const archs = (readArchs ?? (os === "win32" ? readPeArchs : readMachOArchs))(addon);
  if (!archs.includes(arch)) {
    throw new Error(
      `ax_native.node at ${addon} is ${archs.join(",") || "<unknown>"}, but SEA target ${target} needs ${arch}. ${hint}`,
    );
  }

  const sharpStaging = join(stagingDirectory, "sharp");
  await (stageSharp ?? defaultStageSharp)({ desktopPackageRoot, stagingDirectory: sharpStaging, os, arch });

  const files = [{ path: CUA_SEA_ADDON_SEED_PATH, sourcePath: addon }];
  for await (const sourcePath of walkFiles(join(sharpStaging, "node_modules"))) {
    files.push({
      path: ["node_modules", ...relative(join(sharpStaging, "node_modules"), sourcePath).split(sep)].join("/"),
      sourcePath,
    });
  }
  return files;
}

function defaultStageSharp({ desktopPackageRoot, stagingDirectory, os, arch }) {
  stageSharpIntoBundledAgents({
    desktopPackageRoot,
    glmDir: stagingDirectory,
    targetPlatform: { os, arch, key: `${os}-${arch}` },
  });
}

async function* walkFiles(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) yield* walkFiles(fullPath);
    else if (entry.isFile()) yield fullPath;
  }
}
