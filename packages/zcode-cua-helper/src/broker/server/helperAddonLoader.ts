import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { HELPER_ADDON_ENV, HELPER_APP_NAME } from "../helperConstants.js";

var PACKAGED_ADDON_BASENAME = "ax_native.node";
var IN_TREE_ADDON_REL = join("build", "Release", "ax_native.node");
// darwin 的 in-tree 原生插件是 native/ax_native_mac.node（字节级官方副本）；
// build/Release/ax_native.node 是 win32 PE——darwin dev 回退命中它会报镜像格式错误。
var IN_TREE_ADDON_REL_DARWIN = join("native", "ax_native_mac.node");
// W17：win32 裸开发态（未注入 ZCODE_CUA_HELPER_ADDON）按 process.arch 定位 runtime/cua-helper 内的
// 双架构定版产物，路径与 runtime/cua-helper/package.json 的
// droraCuaRuntime.windows.nativeAddonsByArch 同源：arm64 → build/Release/win32-arm64/ax_native.node，
// x64 → build/Release/ax_native.node。x64 与 arm64 是 PE Machine 不同的两个文件，官方单一的
// in-tree 相对路径 build/Release/ax_native.node 区分不了架构，arm64 开发态回退会命中 x64 PE
// （dlopen 报镜像格式错误），故先按架构解析，未命中再走官方 in-tree 回退。
// 打包态 runtime-manifest.json 的完整性校验由 Host 侧唯一承担，这里只做路径解析、不叠第二套校验。
var IN_TREE_RUNTIME_ADDON_REL_WIN32 = {
  arm64: join("runtime", "cua-helper", "build", "Release", "win32-arm64", "ax_native.node"),
  x64: join("runtime", "cua-helper", "build", "Release", "ax_native.node"),
};
function loaderModuleBase(moduleUrl?) {
  if (moduleUrl) return moduleUrl;
  const argvEntry = process.argv[1];
  return typeof argvEntry === "string" && isAbsolute(argvEntry) ? argvEntry : process.execPath;
}
function resolvePackagedNativeAddonPath(options: any = {}) {
  const env: any = options.env ?? process.env;
  const explicitAddonPath = env[HELPER_ADDON_ENV]?.trim();
  if (explicitAddonPath) return explicitAddonPath;
  const platform2: any = options.platform ?? process.platform;
  if (platform2 !== "darwin" && platform2 !== "linux" && platform2 !== "win32") {
    return null;
  }
  const execPath: any = options.execPath ?? process.execPath;
  const candidate = join(dirname(execPath), "..", "Resources", PACKAGED_ADDON_BASENAME);
  const normalizedExecPath = execPath.replaceAll("\\", "/");
  if (
    (options.fileExists ?? existsSync)(candidate) ||
    normalizedExecPath.includes(`/${HELPER_APP_NAME}/Contents/`)
  ) {
    return candidate;
  }
  return null;
}
function resolveInTreeAddonPath(options: any = {}) {
  const fileExists: any = options.fileExists ?? existsSync;
  const startDir = dirname(
    options.moduleUrl ? fileURLToPath(new URL(".", options.moduleUrl)) : loaderModuleBase(),
  );
  let dir = startDir;
  for (let i = 0; i < 8; i++) {
    const candidate = join(dir, IN_TREE_ADDON_REL);
    if (fileExists(candidate)) return candidate;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}
// darwin 专用回退：仓库内 native/ax_native_mac.node（不参与 win32 解析）。
function resolveDarwinRepoAddonPath(options: any = {}) {
  const fileExists: any = options.fileExists ?? existsSync;
  const startDir = dirname(
    options.moduleUrl ? fileURLToPath(new URL(".", options.moduleUrl)) : loaderModuleBase(),
  );
  let dir = startDir;
  for (let i = 0; i < 8; i++) {
    const candidate = join(dir, IN_TREE_ADDON_REL_DARWIN);
    if (fileExists(candidate)) return candidate;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}
// win32 专用回退（W17，仅在无 ZCODE_CUA_HELPER_ADDON 的裸开发／in-process 场景走到）：
// 自加载器所在目录逐级上溯定位 runtime/cua-helper 内与 process.arch 匹配的定版产物；
// 不支持的架构直接返回 null，交回官方 in-tree 回退。
function resolveWindowsRepoAddonPath(options: any = {}) {
  const fileExists: any = options.fileExists ?? existsSync;
  const arch: any = options.arch ?? process.arch;
  const addonRel = IN_TREE_RUNTIME_ADDON_REL_WIN32[arch];
  if (!addonRel) return null;
  const startDir = dirname(
    options.moduleUrl ? fileURLToPath(new URL(".", options.moduleUrl)) : loaderModuleBase(),
  );
  let dir = startDir;
  for (let i = 0; i < 8; i++) {
    const candidate = join(dir, addonRel);
    if (fileExists(candidate)) return candidate;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}
export function loadRealNativeAddon(options: any = {}) {
  const platform2 = options.platform ?? process.platform;
  if (platform2 !== "darwin" && platform2 !== "linux" && platform2 !== "win32") {
    throw new Error(
      `Unsupported platform for CUA native addon: ${platform2} (expected darwin, linux, or win32).`,
    );
  }
  const require2: any = options.require ?? createRequire(loaderModuleBase(options.moduleUrl));
  const packagedPath = resolvePackagedNativeAddonPath({
    platform: platform2,
    env: options.env,
    execPath: options.execPath,
    fileExists: options.fileExists,
  });
  if (packagedPath) {
    return require2(packagedPath);
  }
  const inTreePath =
    (platform2 === "darwin"
      ? resolveDarwinRepoAddonPath({ fileExists: options.fileExists, moduleUrl: options.moduleUrl })
      : platform2 === "win32"
        ? resolveWindowsRepoAddonPath({
            fileExists: options.fileExists,
            moduleUrl: options.moduleUrl,
            arch: options.arch,
          })
        : null) ??
    resolveInTreeAddonPath({
      fileExists: options.fileExists,
      moduleUrl: options.moduleUrl,
    });
  if (inTreePath) {
    return require2(inTreePath);
  }
  throw new Error(
    `CUA native addon (ax_native.node) not found for ${platform2}. Run \`node-gyp rebuild\` in the @drora/drora-cua package, or set ${HELPER_ADDON_ENV} to the .node path.`,
  );
}
