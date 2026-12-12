#!/usr/bin/env node
// 干净重建重编译 addon(此环境 MSVC 增量 PDB 频繁损坏,一律 clean build)。
// Windows SDK 路径自动探测(注册 Program Files 与 D 盘两个常见位置),
// 经 gyp -Dwin_sdk 注入 binding.gyp,CI 与本机均可复现。
//
// 目标 ABI(spes/win32-cua-0.6.5-implementation-design.md §四 L1/W1):
//   默认 electron 44.7.0(--target=44.7.0 --dist-url=https://electronjs.org/headers
//   注入 configure,写进 build/config.gypi;desktop 已 electron 44.7.0,vendored
//   0.6.3 addon 是 41 ABI,fork 宿主加载必败——W1 换装即换 44 ABI 产物)。
//   需要本机 node ABI 时用 --abi=node 覆盖(WIN_ADDON_ABI=node)。
import {
  rmSync,
  cpSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = dirname(fileURLToPath(import.meta.url));
const gyp = join(root, "../../../../node_modules/node-gyp/bin/node-gyp.js");

function parseFlagValue(flagName) {
  const prefix = `${flagName}=`;
  for (let i = 2; i < process.argv.length; i++) {
    const arg = process.argv[i];
    if (arg === flagName) return process.argv[i + 1];
    if (arg.startsWith(prefix)) return arg.slice(prefix.length);
  }
  return undefined;
}

// —— 目标架构解析：--arch=x64|arm64 > WIN_ADDON_ARCH > 当前宿主 process.arch ——
// W10 双架构前移决策：因 node-gyp/lib/configure.js 硬编码 buildDir=build/，每次仅按单一
// 目标架构清理 build/ → configure → MSBuild 编译，完成后校验 PE Machine 头并归档复制到
// out/<arch>/Release/ax_native_win.node，防止双架构编译互相覆写；同时保留最新
// build/Release/ax_native_win.node 兼容本地单架构旧调用。
// 修复原因（2026-12-12，台账 116／S2a，win 规格 §17.1；用户裁定 D-04 回官方）：binding.gyp 给了
// product_name "ax_native"，链接产物从此是 build/Release/ax_native.node（官方的导出目录内部名与 PDB 名
// 都是 ax_native）；这里把它原样复制成上面两个仍叫 ax_native_win.node 的副本——CI、各探针，以及按文件名
// 判断 Windows 接口面的两处工具都认这个名字。
const ARCH_SPECS = {
  x64: { msbuildPlatform: "x64", peMachine: 0x8664 },
  arm64: { msbuildPlatform: "ARM64", peMachine: 0xaa64 },
};
const rawArch = (parseFlagValue("--arch") ?? process.env.WIN_ADDON_ARCH ?? process.arch)
  .trim()
  .toLowerCase();
const archSpec = ARCH_SPECS[rawArch];
if (!archSpec) {
  console.error(
    `不支持的目标架构: ${JSON.stringify(rawArch)}（仅支持 x64 | arm64，可通过 --arch=x64|arm64 或 WIN_ADDON_ARCH 指定）`,
  );
  process.exit(1);
}
const targetArch = rawArch;

// —— 目标 ABI 解析:--abi=node → 宿主 node;缺省/--abi=electron[:ver] → electron 头 ——
const abiArg = parseFlagValue("--abi") ?? process.env.WIN_ADDON_ABI;
const ELECTRON_DEFAULT = "44.7.0";
let configureAbiFlags = [];
let abiLabel = `node(${process.version})`;
if (abiArg !== "node") {
  const electronTarget =
    abiArg && abiArg.startsWith("electron:")
      ? abiArg.slice("electron:".length)
      : typeof abiArg === "string" && abiArg && abiArg !== "electron"
        ? abiArg
        : ELECTRON_DEFAULT;
  configureAbiFlags = [
    `--target=${electronTarget}`,
    "--dist-url=https://electronjs.org/headers",
  ];
  abiLabel = `electron(${electronTarget})`;
}
console.log("target arch:", targetArch, `(MSBuild Platform=${archSpec.msbuildPlatform})`);
console.log("target ABI:", abiLabel);

// node-addon-api 头是构建期依赖(不入库,gitignore 忽略 reverse/node_modules);
// 每次构建从仓库根 node_modules 拷入,保证 clone 后即可复现构建。
const addonApiSrc = join(root, "../../../../node_modules/node-addon-api");
const addonApiDst = join(root, "node_modules/node-addon-api");
if (existsSync(addonApiSrc) && !existsSync(addonApiDst)) {
  mkdirSync(join(root, "node_modules"), { recursive: true });
  cpSync(addonApiSrc, addonApiDst, { recursive: true });
  console.log("staged node-addon-api from workspace root");
}

function compareSdkVersion(a, b) {
  const pa = a.version.split(".").map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.version.split(".").map((n) => Number.parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return a.incDir.localeCompare(b.incDir);
}

function detectWindowsSdk(arch) {
  const roots = [
    "C:/Program Files (x86)/Windows Kits/10",
    "D:/Windows Kits/10",
    process.env.WindowsSdkDir ? process.env.WindowsSdkDir.replace(/\\/g, "/").replace(/\/+$/, "") : null,
  ].filter(Boolean);
  const withArchLib = [];
  const fallback = [];
  for (const kitRoot of roots) {
    const incBase = `${kitRoot}/Include`;
    if (!existsSync(incBase)) continue;
    for (const ver of readdirSync(incBase)) {
      const inc = `${incBase}/${ver}`;
      if (!existsSync(`${inc}/cppwinrt/winrt/Windows.Graphics.Capture.h`)) continue;
      // 交叉编译 arm64 时优先选择同时具备对应架构 Lib/<ver>/um/<arch>/user32.lib 的 SDK 版本，
      // 返回 { incDir, version } 并同时传给 node-gyp -Dwin_sdk 与 MSBuild WindowsTargetPlatformVersion，
      // 防止头文件与链接库错配不同 SDK 版本导致链接失败。
      const entry = { incDir: inc, version: ver };
      if (existsSync(`${kitRoot}/Lib/${ver}/um/${arch}/user32.lib`)) {
        withArchLib.push(entry);
      } else {
        fallback.push(entry);
      }
    }
  }
  withArchLib.sort(compareSdkVersion);
  fallback.sort(compareSdkVersion);
  return withArchLib.at(-1) ?? fallback.at(-1) ?? null;
}

const sdk = detectWindowsSdk(targetArch);
if (!sdk) {
  console.error(
    "未找到含 cppwinrt 的 Windows SDK(需要 10.0.19041+ 与 Windows.Graphics.Capture 头)",
  );
  process.exit(1);
}
console.log("Windows SDK:", sdk.incDir, `(version=${sdk.version})`);

rmSync(join(root, "build"), { recursive: true, force: true });
// configure 全量生成 vcxproj（含 mac 目标——win 机上不可编），随后绕过
// node-gyp build（它对 binding.sln 全量构建，mac 目标在 win 机必败），
// 直接以 MSBuild 只编 ax_native_win.vcxproj。
{
  const configureArgs = [
    gyp,
    "configure",
    `--arch=${targetArch}`,
    ...configureAbiFlags,
    `-Dwin_sdk=${sdk.incDir}`,
  ];
  const r = spawnSync(process.execPath, configureArgs, { stdio: "inherit", cwd: root });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

function findMsbuild() {
  const candidates = [
    "C:/Program Files (x86)/Microsoft Visual Studio/Installer/vswhere.exe",
  ];
  for (const vswhere of candidates) {
    if (!existsSync(vswhere)) continue;
    const r = spawnSync(vswhere,
      ["-latest", "-requires", "Microsoft.Component.MSBuild", "-find", "MSBuild/**/Bin/MSBuild.exe"],
      { encoding: "utf8" });
    const found = (r.stdout || "").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    if (found.length) return found[0];
  }
  // vswhere 缺席时按常见安装位兜底（本机 VS 装在 D:\software）
  const roots = [
    "D:/software/Microsoft Visual Studio2022",
    "C:/Program Files/Microsoft Visual Studio/2022",
    "C:/Program Files (x86)/Microsoft Visual Studio/2022",
  ];
  for (const vsRoot of roots) {
    if (!existsSync(vsRoot)) continue;
    for (const edition of readdirSync(vsRoot)) {
      for (const suffix of ["MSBuild/Current/Bin/MSBuild.exe", "MSBuild/15.0/Bin/MSBuild.exe"]) {
        const p = `${vsRoot}/${edition}/${suffix}`;
        if (existsSync(p)) return p;
      }
    }
  }
  return null;
}

function readPeMachine(filePath) {
  const buf = readFileSync(filePath);
  if (buf.length < 0x40 || buf.readUInt16LE(0) !== 0x5a4d) {
    throw new Error(`非法 PE 文件（缺少 MZ 头）: ${filePath}`);
  }
  const peOffset = buf.readUInt32LE(0x3c);
  if (peOffset + 6 > buf.length || buf.readUInt32LE(peOffset) !== 0x00004550) {
    throw new Error(`非法 PE 文件（缺少 PE\\0\\0 签名）: ${filePath}`);
  }
  return buf.readUInt16LE(peOffset + 4);
}

const msbuild = findMsbuild();
if (!msbuild) {
  console.error("未找到 MSBuild.exe（vswhere 与常见安装位均未命中）");
  process.exit(1);
}
console.log("MSBuild:", msbuild, `(WindowsTargetPlatformVersion=${sdk.version})`);
{
  const vcxproj = join(root, "build", "ax_native_win.vcxproj");
  const r = spawnSync(
    msbuild,
    [
      vcxproj,
      `/p:Configuration=Release;Platform=${archSpec.msbuildPlatform}`,
      `/p:WindowsTargetPlatformVersion=${sdk.version}`,
      "/m",
      "/nodeReuse:false",
    ],
    { stdio: "inherit", cwd: root },
  );
  if (r.status !== 0) process.exit(r.status ?? 1);
}

// 定位 MSBuild 产物（node-gyp 标准落位为 build/Release/ax_native.node；
// 兼容部分 MSBuild 交叉模板输出到 build/<Platform>/Release/ 的情况）。
const builtCandidates = [
  join(root, "build", "Release", "ax_native.node"),
  join(root, "build", archSpec.msbuildPlatform, "Release", "ax_native.node"),
];
const builtPath = builtCandidates.find((p) => existsSync(p));
if (!builtPath) {
  console.error(`编译后未找到产物: ${builtCandidates.join(" 或 ")}`);
  process.exit(1);
}

// 内置 PE Machine 头校验（x64=0x8664, arm64=0xaa64），防止交叉编译静默产出错架构二进制。
const actualMachine = readPeMachine(builtPath);
if (actualMachine !== archSpec.peMachine) {
  console.error(
    `PE Machine 校验失败: 预期 ${targetArch}=0x${archSpec.peMachine.toString(16)}, 实际=0x${actualMachine.toString(16)} (${builtPath})`,
  );
  process.exit(1);
}

// 把链接产物原样复制一份到 build/Release/ax_native_win.node（兼容旧单架构调用），
// 并归档复制到 out/<arch>/Release/ax_native_win.node 防双架构编译互相覆写（文件名保持不变，见上）。
const compatPath = join(root, "build", "Release", "ax_native_win.node");
if (builtPath !== compatPath) {
  mkdirSync(dirname(compatPath), { recursive: true });
  copyFileSync(builtPath, compatPath);
}
const archivePath = join(root, "out", targetArch, "Release", "ax_native_win.node");
mkdirSync(dirname(archivePath), { recursive: true });
copyFileSync(builtPath, archivePath);

console.log(
  `PE Machine verified: 0x${actualMachine.toString(16)} (${targetArch})`,
);
console.log("archived:", archivePath, `(${abiLabel})`);
console.log("rebuilt:", compatPath, `(${abiLabel})`);
