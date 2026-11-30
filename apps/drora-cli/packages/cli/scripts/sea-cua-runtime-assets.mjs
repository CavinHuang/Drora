import { access, readdir } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import { readMachOArchs, readPeArchs } from "../../../../../scripts/native-binary-archs.mjs";
import { isRealComputerUseProducerInstalled } from "../../../../../packages/desktop/scripts/computer-use-producer.mjs";
import { stageSharpIntoBundledAgents } from "../../../../../packages/desktop/scripts/sharp-package-assets.mjs";
import { targetParts } from "./sea-targets.mjs";

export const CUA_SEA_TARGETS = Object.freeze(["darwin-arm64", "darwin-x64", "win-arm64", "win-x64"]);
export const CUA_SEA_ADDON_SEED_PATH = "native/ax_native.node";

const resolveRepositoryRoot = (root) => resolve(root, "..", "..");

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
  const addon = addonPath ?? join(
    helperRoot,
    os === "win32" ? "runtime/cua-helper/build/Release/ax_native.node" : "native/ax_native_mac.node",
  );
  const hint = `Provide a self-built Drora Helper addon for ${os}-${arch}.`;
  try {
    await access(addon);
  } catch (error) {
    throw new Error(`Cannot read ax_native.node for ${target} at ${addon}. ${hint}`, { cause: error });
  }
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
