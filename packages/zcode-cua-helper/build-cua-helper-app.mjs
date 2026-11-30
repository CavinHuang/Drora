#!/usr/bin/env node
// 构建 macOS 端 Drora Computer Use.app（Node SEA 单可执行 Helper）。
// 还原自原版管线（payload 构建路径 .tmp/cua-helper-build-*/helper.cjs 可证）：
//   1. esbuild 将 src/helper-sea-entry.ts 打成 CJS bundle（helper.cjs）
//   2. node --experimental-sea-config 生成 SEA blob
//   3. postject 把 blob 注入拷贝自本机 node 的可执行骨架
//   4. 组装 .app（Info.plist / AppIcon / ax_native.node），可选用 codesign 签名
// Windows 端走 packages/zcode-cua-helper/build.mjs（dist/windows-helper.js）。
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync, copyFileSync, rmSync, readFileSync, existsSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import process from "node:process";
import { build as esbuildBuild } from "esbuild";

const packageRoot = import.meta.dirname;
const workspaceRoot = resolve(packageRoot, "..", "..");
const distDir = join(packageRoot, "dist");
const bundlePath = join(distDir, "helper.cjs");
const seaConfigPath = join(distDir, "helper-sea-config.json");
const blobPath = join(distDir, "helper.blob");
const outAppDir = resolve(packageRoot, "dist-cua-helper");
const appName = "Drora Computer Use.app";
const nodeBinary = process.execPath;

const require = createRequire(import.meta.url);

// SEA blob 格式随 node 主版本变化；骨架（原版 Helper 可执行）是 node 22 基座
// （modules 127，见 gitignore 的 SEA 基座注释与原版 provenance 冒烟输出）。
// 实测兼容矩阵：node 24（modules 137）生成的 blob 可注入 node 22 骨架；
// node 25 生成的 blob 会在 SEA 加载期 v8 崩溃（ToLocalChecked Empty，实测复现）。
// 构建按仓库 mise 约定固定在 node 24（modules 137）。
if (process.versions.modules !== "137") {
  throw new Error(
    `build-cua-helper-app requires node 24 (modules 137, per mise.toml); current node ${process.version} (modules ${process.versions.modules}). SEA blob/骨架版本错配会导致产物启动崩溃。`,
  );
}

function run(cmd, args, opts = {}) {
  const result = spawnSync(cmd, args, { stdio: "inherit", ...opts });
  if (result.status !== 0) {
    throw new Error(`${cmd} ${args.join(" ")} failed with exit code ${result.status}`);
  }
}

// 1) CJS bundle（SEA 只接受 CJS 主脚本）
// 构建期常量折叠（对齐原版构建机制：发行构建折叠身份/dev 常量，缺省保持 parity 基线）
// 第六十七轮起：官方 3.17.2 的 Helper CFBundleShortVersionString 已随 App 版本走
// （官方 plist=3.17.2，不再固定 CUA 版本号）；本仓缺省改为读根 package.json 版本
// （specs/cua-3.17.2-alignment.md 台账 16 裁定②）。第五十一轮旧缺省 3.14.3 退役。
const appVersion = JSON.parse(readFileSync(join(workspaceRoot, "package.json"), "utf8")).version;
const helperVersion = process.env.CUA_HELPER_VERSION?.trim() || appVersion;
const helperBuildId = process.env.CUA_HELPER_BUILD_ID?.trim() || "local-dev";
// dev 变体身份覆盖（2026-11-17 dev CUA 全断终局修复）：Helper SEA 内的 bundle id 是
// 编译期常量（helperConstants HELPER_BUNDLE_ID="dev.drora.cua-helper"，broker_info 上报
// 与 peer 验证锚都用它）。此前 d76be9d2e 只改外壳 plist（CFBundleIdentifier=.dev），
// 二进制内常量仍是 stable → live 复核「上报 stable ≠ 期望 .dev」恒 mismatch，Helper
// 监听后 0.7s 被 terminateHelperPid 处决，host 永久 unhealthy、所有 CUA 调用
// 「starting up」短路。构建期用本开关产出完整 .dev 身份：bundle 文本精确替换
// 字面量 + plist + codesign identifier 三处同源。仅 dev 暂存链传值；发行构建不传。
const bundleIdOverrideRaw = process.env.CUA_HELPER_BUNDLE_ID_OVERRIDE?.trim() || "";
const STABLE_BUNDLE_ID = "dev.drora.cua-helper";
const bundleIdOverride =
  bundleIdOverrideRaw && bundleIdOverrideRaw.startsWith(STABLE_BUNDLE_ID)
    ? bundleIdOverrideRaw
    : "";
const esbuildDefine = {
  __DRORA_CUA_HELPER_VERSION__: JSON.stringify(helperVersion),
};
// 路线 A 分发 profile：CUA_HELPER_ALLOW_UNSIGNED_LAUNCHER=1 时折叠为 true
if (process.env.CUA_HELPER_ALLOW_UNSIGNED_LAUNCHER === "1") {
  esbuildDefine.__DRORA_CUA_HELPER_ALLOW_UNSIGNED_LAUNCHER__ = "true";
}
if (process.env.CUA_HELPER_FOLD_LOCAL_DEV_RUNTIME === "false") {
  // 发行形态：折叠 dev 常量为 false（原版 `true ? false : …` 语义），env 覆盖/未签名
  // 逃逸口随构建期消失
  esbuildDefine.__ZCODE_LOCAL_DEVELOPMENT_RUNTIME__ = "false";
}
mkdirSync(distDir, { recursive: true });
await esbuildBuild({
  bundle: true,
  entryPoints: [join(packageRoot, "src", "helper-sea-entry.ts")],
  format: "cjs",
  platform: "node",
  target: "node24",
  outfile: bundlePath,
  legalComments: "none",
  minify: true,
  define: esbuildDefine,
  // 原生插件不能被内联：helperAddonLoader 按 ZCODE_CUA_HELPER_ADDON 运行时加载
  external: ["sharp", "koffi", "ax_native.node"],
});
if (bundleIdOverride) {
  // 精确匹配带引号的 stable 字面量（"dev.drora.cua-helper.dev" 等长字面量天然不命中）：
  // helperConstants 的 HELPER_BUNDLE_ID 赋值、CUA_HELPER_BUNDLE_IDS 集合成员与 peer
  // 校验锚全部随之统一为 override 身份——Helper 自报与自验自洽。minify 保留字符串字面量。
  const before = readFileSync(bundlePath, "utf8");
  const needle = JSON.stringify(STABLE_BUNDLE_ID);
  const hitCount = before.split(needle).length - 1;
  if (hitCount === 0) {
    throw new Error(
      `bundle id override failed: stable literal ${needle} not found in bundle (build pipeline changed?)`,
    );
  }
  writeFileSync(bundlePath, before.split(needle).join(JSON.stringify(bundleIdOverride)));
  console.log(
    `[build-cua-helper-app] bundle id override → ${bundleIdOverride} (replaced ${hitCount} literals)`,
  );
}

// 2) SEA 配置 + blob
writeFileSync(
  seaConfigPath,
  JSON.stringify({
    main: bundlePath,
    output: blobPath,
    disableExperimentalSEAWarning: true,
    useSnapshot: false,
  }),
);
run(process.execPath, ["--experimental-sea-config", seaConfigPath], { cwd: packageRoot });

// 3) 组装 .app
const skeletonName =
  process.platform === "darwin" ? "node" : process.platform === "win32" ? "node.exe" : "node";
rmSync(outAppDir, { recursive: true, force: true });
const contentsDir = join(outAppDir, appName, "Contents");
const macosDir = join(contentsDir, "MacOS");
const resourcesDir = join(contentsDir, "Resources");
mkdirSync(macosDir, { recursive: true });
mkdirSync(resourcesDir, { recursive: true });

const helperExecutable = join(macosDir, "Drora Computer Use");
// SEA 注入骨架优先级：
//   1. NODE_SEA_SKELETON env（CI 用官方 node 发行版，自带 NODE_JS_FUSE sentinel）
//   2. 仓库内原版 Helper 可执行文件（自带 NODE_SEA 段与 sentinel，--overwrite 换入新 blob；
//      修改内容会使原签名失效，走 dev unsigned 流程，发布仍需 CI 完整重签）
//   3. 当前 node 进程的可执行文件（要求发行版 node）
// fused 骨架已熔丝且含 NODE_SEA 段；全新 node 骨架必须由 postject --sentinel-fuse
// 熔丝，否则 SEA 永不激活（spec: specs/mac-cua-helper-app-alignment.md §二.1）。
const repoOriginalHelperExe = resolve(
  workspaceRoot,
  // 官方 staging 参照副本（SEA 熔丝骨架种源）——官方身份保留原名，见 specs/drora-rename.md 2026-09-28 修订。
  "packages/desktop/resources/cua-helper/ZCode Computer Use.app/Contents/MacOS/ZCode Computer Use",
);
const skeletonCandidates = [
  { path: process.env.NODE_SEA_SKELETON, fused: false },
  { path: repoOriginalHelperExe, fused: true },
  { path: nodeBinary, fused: false },
];
const skeletonCandidate = skeletonCandidates.find((c) => {
  try {
    return c.path && existsSync(c.path);
  } catch {
    return false;
  }
});
if (!skeletonCandidate) {
  throw new Error("No SEA skeleton available: set NODE_SEA_SKELETON to an official node binary");
}
const skeleton = skeletonCandidate.path;
const skeletonNeedsFuse = !skeletonCandidate.fused;
copyFileSync(skeleton, helperExecutable);

// 4) postject 注入 SEA blob（Mach-O 段 NODE_SEA / __NODE_SEA_BLOB）
const postject = createRequire(resolve(workspaceRoot, "package.json")).resolve(
  "postject/dist/cli.js",
);
try {
  run(process.execPath, [
    postject,
    helperExecutable,
    "NODE_SEA_BLOB",
    blobPath,
    "--overwrite",
    ...(process.platform === "darwin" ? ["--macho-segment-name", "NODE_SEA"] : []),
    ...(skeletonNeedsFuse
      ? ["--sentinel-fuse", "NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2"]
      : []),
  ]);
} catch (error) {
  console.warn(
    "[build-cua-helper-app] postject failed, falling back to direct Mach-O patch:",
    String(error.message ?? error).split("\n")[0],
  );
  if (!patchNodeSeaBlobMacho(helperExecutable, blobPath)) {
    throw error;
  }
}

// Info.plist：版本/BuildId 与 SEA 内嵌常量同源（顶部 helperVersion/helperBuildId，
// esbuild define 注入 SEA），保证 plist 与溯源冒烟输出永不分叉。
// 签名身份/TeamID 与宿主校验链一致。
writeFileSync(
  join(contentsDir, "Info.plist"),
  `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleDisplayName</key><string>Drora Computer Use</string>
  <key>CFBundleExecutable</key><string>Drora Computer Use</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundleIdentifier</key><string>${bundleIdOverride || STABLE_BUNDLE_ID}</string>
  <key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
  <key>CFBundleName</key><string>Drora Computer Use</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>${helperVersion}</string>
  <key>CFBundleVersion</key><string>${helperVersion}</string>
  <key>LSMinimumSystemVersion</key><string>12.0</string>
  <key>LSUIElement</key><true/>
  <key>NSAppleEventsUsageDescription</key><string>Drora Computer Use needs to control System Events to activate target apps for computer use.</string>
  <key>ZCodeCUAHelperBuildId</key><string>${helperBuildId}</string>
</dict></plist>
`,
);

// AppIcon：优先复用已拷贝的原版 icns；缺失时跳过（不影响功能）
const repoIcon = resolve(
  workspaceRoot,
  "packages/desktop/resources/cua-helper/ZCode Computer Use.app/Contents/Resources/AppIcon.icns",
);
try {
  copyFileSync(repoIcon, join(resourcesDir, "AppIcon.icns"));
} catch {}

// 原生插件（AX / 窗口服务集成）随包放入 Resources。
// darwin 用 native/ax_native_mac.node。第七十二轮起=自建逆向重建产物（不再官方
// 字节拷贝，用户裁定①）：ax_native_mac.mm 由 generate-mac-rebuilt.py 生成、node-gyp
// 编译，parity 锚=官方 3.18.2 发行物 addon（sha256 a468e3b1…c27cb5d；批次 6 复核
// 勘误——本注释原记 3.17.2/b169b8dc…ceaea 为已证伪旧基准），136 导出面/全树 1000
// 节点/ghost 状态机/调色板 44 键全量探针 MATCH（manifest 七十二轮）。
// Resources 不 staging node_modules：原版 SEA blob 的 sharp 解析基不含 Resources
// 相对基（strings 实证），该目录在原版包内不被 load-sharp 消费，能力无关
//（spec: specs/mac-cua-helper-app-alignment.md §二.3）。
const nativeAddon = join(packageRoot, "native", "ax_native_mac.node");
if (!existsSync(nativeAddon)) {
  throw new Error(`mac native addon missing: ${nativeAddon}`);
}
// .node 对齐（spec §一：原生层字节级一致）：钉扎基线 SHA-256。
// 原生插件是能力底座，任何字节变化都意味着能力面漂移，必须显式升版：
// 更新基线常量或临时以 CUA_NATIVE_ADDON_SHA256 覆盖（仅在审计过的升级时）。
const NATIVE_ADDON_SHA256_BASELINE =
  process.env.CUA_NATIVE_ADDON_SHA256?.trim() ||
  // 第八十八轮（2026-11-22，批次 18 收官 F1+F2+F3 三补丁合入，整合员沙箱重建定版）：
  // F2 DragAsync $_0 std::function 族 8 枚/712B（0x4ef30-0x4f1b4）+F1 OpenApp block-literal
  // 双子族 $_17/$_18 14 枚/1,004B（0x41b58-0x41d20，F2 叠栈序=λ 闭包 mangling 事件 +1 推进
  // TU 级编号）双双「→0」双侧完整 mangled 名 join（8/8+14/14）；F3 QHK C1 2 枚无源差分
  // 定谳=编译器内联代价模型门（升级裁定先例第五类，证人锚 6/6 在位）。收官终态：canon v2
  // 冻结口径 official-only 173→151 枚/45,088→43,372B（−22 恰删 22 行、ADDED=0）、
  // ours-extra 229→222 枚/62,284→61,940B（消 8=DroraBgOpenWorkItem dtor 1+$_16 函数域族 7；
  // 换面 1:1 Deferred::New→Deferred(napi_env*) ctor；增 1=_OUTLINED_FUNCTION_5 F2 登记
  // machine-outliner 工件）；faces std-template 54→32/napi-template 10 持平/lambda-clone 2
  // 持平。账簿终局定版：exemption-ledger.tsv 137→151（并入 bianma12=arc 10+canon-echo 2、
  // QHK C1 2=inline-cost-model 新桶），终局对平式 151=账簿 151+如实遗留 0（战役残差全量
  // 入账，无批 19 移交）。extra 侧 inline 门 2 枚（Function::New<$_0>/TSF::New<String,$_1>）
  // 按「豁免账只管 official-only」口径登台账附记 17 不入 TSV。行为面 probe-matrix-v2
  // （Finder 650 同刻三面六跑）D(new,base)=0 格/净新增 0/对官方差集 6/6 格逐格=基线先在差
  // 集；构建 0 error/24 既有 warning/136 导出/--verify 双文件绿；repo 生成器/主 .mm/ARC
  // .mm 三件与整合沙箱逐字节一致（diff=0）；节区差 146,063→142,715B（−3,348=__text
  // −3,000+except_tab −252−unwind 64）。产物 957,192→960,776B（+3,584B=22 枚外联+λ 双族
  // 面重建）。
  // 第八十七轮旧值：
  // 5ce546c72e354116eac42aad413a8bd7615df51fcad4989239bc3335b8c3ddc6。
  // 第八十七轮（2026-11-22，批次 17 bibao λ 闭包形参域，整合员沙箱重建定版）：6 枚 λ
  // noinline 外联收敛（PipStart $_0clEmiPi/PasteboardBeginProvidedPaste $_1clEbPKcy/
  // ProjectFrameContentForTest $_0clE6CGRect/PeerCodeSigningSummary $_0clEPK10__CFStringPKc/
  // CopyPipVisibleScreenSnapshot $_0clES1_/CopyRequestedSurfaceById $_2clEPKvm——「→0」双侧
  // 完整 mangled 名 join 6/6 实测）+3 枚豁免登记（TSF CallJS λ=node-addon-api 7.1.1 依赖
  // 版本面；prepareSynthetic 握手 2 枚=a 旗+o/s+c101/c104 canon 回声复合门，c<N> canon v2
  // 不归一恒差=「→0」不可达施工无净收益，先例 bianma16 ⑥+jiaodian15 #14）。副作用面：
  // CopyRequested seedAttr λ always_inline 消隐（对齐官方内联形，extra −1）+OpenApp
  // block-literal 族 $_14→$_16 族内连带位移 7 枚（block 内 λ 编号 TU 级计数所致；该族=
  // buhuo15 台账行 28-66 移交面，族内改名≠「净新增 0」字面口径，如实登记）+BoundsToJs
  // 补 noinline 防反向消隐。收敛：canon v2 冻结口径（nmdiff15.mjs 6,451B）official-only
  // 179→173 枚/48,908→45,088B（−6 恰删 6 行、missing ADDED=0）、ours-extra 230→229 枚/
  // 62,848→62,284B（删 8=seedAttr 1+$_14 族 7、增 7=$_16 族，净 −1）；faces napi-template
  // 14→10/std-template 55→54/lambda-clone 3→2。豁免/可施工拆分（批 16 ±1 复核教训，本轮
  // 全实测对平）：173=账簿豁免 137（exemption-ledger.tsv 134+本批新增 3）+bianma 裁定在案
  // 12（10 ARC 旗+2 canon 回声，未入账簿不预支）+可施工 24（buhuo λ 族 22=OpenApp __func
  // 14+DragAsync 8；QHK C1 内联阈门 2）；若 bianma 12 终盘并入豁免面则改写 173=149+24。
  // 行为面：probe-matrix-v2（Finder 650 活靶同刻两轮交替三面）新产物与第八十六轮基线产物
  // 仅差 1 格 elements/sample——该格同现于 new/new、base/base、off/off 三个自噪集（同族
  // 单格），净新增 0 三重证伪；对官方差集 A/B 轮 3/3 格逐格⊆第八十六轮先在差集（其 B 轮
  // 恰同 3 格）——零产品面新增差。构建 0 error/24 条既有样式 warning、136 导出、--verify
  // 双文件绿；repo 合入生成器/主 .mm/ARC .mm 三件与整合沙箱逐字节一致（binding.gyp 本批
  // 零触碰）。产物 956,664→957,192B（+1,528B=6 λ 外联+寄存器保存面）。诚实分界：①整合
  // 沙箱产物 957,192B 比施工演练预测 957,160B 大 32B=adhoc 链接签名/元数据已知族（第八十
  // 四轮登记），整合沙箱 vs 施工沙箱两产物 nm 面逐行 diff=0；②节区差 145,539→146,063B
  //（official>ours 正向求和 otool -l；+524=__text 差 +484+except_tab +72−unwind_info 32，
  // λ 外联质量面背离，如实登记）；③值域三分歧 [E] 维持（PipStart 0≤v≤上限整数门/
  // CopyPipVisible CG 坐标翻转写/CopyRequested enqueue GetPid≥1 门+CFEqual 去重——官方
  // λ 体内含、本仓既有行为保持零改变，移交值域批）。run.id=dwfrun-1340aefe-a5fb-4860-ae27-6c0eb745bd00。
  // 第八十六轮旧值：
  // ff43155470c279da1f37992036855c2a7e00c4629762b1c593c8907f241215a0。
  // 第八十六轮（2026-11-22，批次 16 四域合包 bianma+dengdai+byref+shuangcan，整合员串行序
  // bianma→dengdai→byref→shuangcan，四域全锚绿零重对位）：dengdai 等待态重塑（破门机制=独立
  // ARC 编译单元：binding.gyp 新 static_library ax_native_mac_waitstate_arc（-fobjc-arc，
  // target.mk 4 位点+.a 链入 .node），主 .mm 保持 MRC；WindowCaptureWaitState/VWWS 四块宿主
  // 迁 ARC TU，DroraWeakRef 包装→官方裸 __weak/s 捕获，布局 [w@32,w@40,c63@48]/[w@32,c63@40]/
  // [s@32,c66@40…56c66]/[s@32,c51@40]；桥=extern "C" _dengdai_waitstate_bridge[2]+同名宏，
  // 零新函数符号；official-only −8=四对 ea8 helper 双侧 mangled 名 join→0）；shuangcan 双参站
  // 回归（批次15 jiaodian #14 假绿根治：make_unique<SFG,int,PFD*,0> 取地址 odr-use 发射锚，
  // 站 t@0x2c18 92B=官方 0x42f34 同尺寸，official-only −1，锚体=数据符号不入 canon 面）；
  // bianma 码对零补丁（10 枚 ARC 构建旗编码位架构豁免+⑥ c108/c111 2 枚 canon v2 改名回声
  // 投影移交——双侧函数体逐指令一致、c 差=Zc→Drora 名长回声，禁回改 Zc* 名）；byref 块码
  // 零施工（A 10 枚 a 旗门+B 6 枚 TU 匿名实体序号天花板，16 枚豁免登记）。收敛：nm
  // official-only 188→179 枚/49,704→48,908B（−9=dengdai 8+shuangcan 1，逐枚名账 ADDED=0）、
  // ours-extra 237→230 枚/62,812→62,848B（−8 双胞胎+1 PipSCKResolveSCWindow 桥取址必发射
  // ——官方本函数内联消隐，mangled 因 U8__strong 限定符必异，登记）；faces host-other
  // 64→56/std-template 56→55。节区差 148,143→145,539B（__text 差 +2,300B=ARC TU+桥+锚发射
  // 的质量面背离，如实登记）。行为面：probe-matrix-v2（Finder 650 活靶同刻两轮交替三面）
  // 新产物与第八十五轮基线产物仅差 1 格活靶样本（elements/sample，官方自噪 13 格同族内），
  // 净新增 0 三重证伪；对官方差集 A/B 轮 12/3 格全⊆官方自噪格集，85 轮 7 格先在差集当日
  // 环境迁移动态（ghostInit×2 双侧同 true、活靶 5 格随窗口形态同集）——零产品面新增差。
  // 构建 0 error 136 导出、--verify 双文件绿；repo 合入生成器/binding.gyp/主 .mm/ARC .mm
  // 四件与沙箱逐字节一致（产物 956,664B 由沙箱构建 cp 钉扎）。诚实分界：①bianma REOPEN 探针
  // （binding.gyp 全文件 grep -fobjc-arc）在 dengdai 合入后退 2——旗现为 TU 级作用域（新
  // static_library），主 .mm MRC 哨兵 BM16-S1/S2 仍在位，10 枚豁免前提未变，探针粒度粗于
  // 现实，移交方案师细化；②ARC TU 破门先例成立后 byref A 部「MRC 声明级不可达」前提弱化为
  // 「迁移面待批」（buhuo §五.1 专项仍为解锁门），豁免登记维持；③官方双拷贝（/Applications
  // befbf878… 与 ~/.zcode a468e3b1…）nm 面逐行同、probe 面当日同——字节差登记维持非符号面。
  // run.id=dwfrun-7dea42b6-8df7-41b3-b002-d1b5dae09472。
  // 第八十五轮旧值：
  // 3f5ee520ff30e9603c137fb345e7774adf64e231dd484021abd1bbeaf1daafcd。
  // 第八十五轮（2026-11-22，批次 15 四域合包 jiaodian+buhuo+kuaizhao15+shouwei，整合员
  // 串行序 jiaodian→buhuo——buhuo BH04/05 与 jiaodian JD06 锚区同址，重排后四域全锚绿）：
  // jiaodian 焦点宿主（BackgroundInputSessionState→SyntheticFocusSession/SyntheticFocusLedger
  // 顶层化、PostUnicodeTextToPid u16 官方形重写（source=NULL/空串直返/块间 7,905,280ns）、
  // admission CAS 限流门 0x15798+ResolvedNullPromise 独立函数+unique_ptr<WAL> 显式特化发射；
  // #10 __hash_table::erase 308B=SDK abi_tag 物理差豁免登记）；buhuo 捕获重排（λ 形参列
  // clEPKcxPx/$_0-$_1 捕获集对齐、SkyLight cxa_guard 装载 λ 独立发射、HandshakeResult
  // emplace 族+登记块）；kuaizhao15 快照深水（ResolveRef+unordered_map<string,Entry> 注册表、
  // CollectMenuBarElements 独立函数提取、OwnerAtPointInSnapshot/GhostWindowOwner/ResolveKey
  // 官方形、AxCaptureSnapshotData unique_ptr 形）；shouwei 形态收尾（T/t form-diff 13→0：撤
  // -fvisibility-inlines-hidden+unexported 名单 17 枚+ghost_motion 类外定义×3；Set<Number>/
  // Set<String>(uint) ours-extra×2 消、Set 族 21 形双侧逐形一致；LogEmptyCaptureDiagnostics
  // 形参 l 收敛；os_log 建站 9→13（官方 13v13））。收敛：nm official-only 220→188 枚/
  // 69,756→49,704B、ours-extra 254→237 枚/74,512→62,812B（nmdiff15 v2 冻结口径）；节区差
  // 138,363→148,143B（__text 差 +7,964=Set 直调化 133 站+异形承载退役的收缩效应——符号面/
  // 形态面/行为面收敛伴随质量面背离，如实登记）。行为面：probe-matrix-v2（Finder 650 活靶
  // 同刻两轮交替三面）新产物与第八十四轮基线产物探针输出逐字节同一、三面零自噪；对官方
  // 7 格先在差集逐格同集（G4/ghostInit×2+G2 活靶 5 格，84 轮台账「7 叶先在差集」）净新增
  // 0。构建 0 error 136 导出、--verify 逐字节绿；repo 合入与沙箱生成器/binding.gyp/.mm/
  // 产物四件逐字节一致。产物 965,928→955,304B（官方 87.7%）。
  // 第八十四轮旧值：
  // 89a915575c396ffb09ef1e9ac31feb9bd833d869d0448e1a411e5960488a2f30。
  // 第八十四轮（2026-11-22，批次 14 五域合包 muban2+rizhi+kuaizhao+gongren+shuru）：
  // muban2 模板发射第二批（取地址 odr-use/显式实例化 42 枚+unexported 29 枚+inlines-hidden）
  // ；rizhi os_log 站面 18→9 站 guard 单槽形态；kuaizhao 快照三段切分+值类型布局复原；
  // gongren worker 类级重建（InputWorker 双类合并+块管道+QBS 改名+openapp napi 链）；
  // shuru 输入拆分（值参形族+SkyLight 改名+λ used 成员指针表+SyntheticFocus 族）。
  // 整合重对位：gongren op1/op5/op37（kuaizhao 三段换承/muban2 append 前移——两域文档
  // 预告交叠面）；shuru 9 枚 gongren InputWorker 同构超越面跳过+SH28/39/40 重对位+
  // SH00 CopyAppFocusedElement 与 kuaizhao rider 去重降声明。收敛：nm official-only
  // 396→228 枚（76,148B）；节区差 178,813→138,363B（__text 154,204→116,892）；产物
  // 883,992→965,928B（官方 88.7%）。行为面：probe-matrix-v2（Finder 650 活靶三轮交替）
  // 618=618 且与第八十三轮基线产物探针输出逐字节同一（净新增 0、7 叶先在差集逐键同值
  // 三重证伪）；唯一行为变更=holdKeyToPid(NP,"CMD+NONE") false→true 向官方收敛
  //（shuru §2.1#3 LowerTrim 小写化 none 跳过）。构建 0 error 136 导出、--verify 逐字节
  // 绿；repo 定版构建 37 节与沙箱逐节一致（32B 差=链接器元数据已知族）。
  // 第八十三轮旧值：
  // 423ee52b509cf9f5a0e7be3c093fe38046556d5f5581a0fbcb1d4e514039c6c4。
  // 第八十三轮（2026-11-22，批次 13 三域合包 xuming+muban+lambda，零行为收敛战役）：
  // xuming 续名收敛（92 锚=78 ops+13 计数 ops+Init 块键序）：异名等价承载改官方 nm 形态
  //（键序双模式 identical 136/152、U 符号集逐集不变、LIVE 只读钩子三项直调逐字相等）。
  // muban 模板外联（2 锚）：binding.gyp -isysroot 钉 libc++ 200100 世系+-U__cpp_exceptions
  // +生成器尾部 std/Napi 显式实例化块——官方多 TU 弱符号外联形态复刻，nm official-only
  // 504→428（并入 xuming 后全包 396）。lambda 真块与全局尾巴（4 ops）：os_log 类别
  // PointsOfInterest→pip（官方 13 处全 pip 逐字）+3 ivar 改名（_visibilityEpoch/
  // _interactionGestureVisibilityEpoch/_interactionSyntheticReservationToken）；
  // 54 lambda 体甄别零新转换+46 串尾收口（串差 97→93，其余 93 串逐串登记豁免/死串/移交）。
  // 产物 878,632→883,992B（官方 81.2%；repo 正式构建定版，37 节与沙箱构建逐字节一致，
  // 差仅 load commands/LINKEDIT 链接器元数据）；三域串行合入验锚全 rc=0、--verify
  // 逐字节绿、构建 0 error 136 导出；probe-matrix-v2（Finder 650 活靶，三面×三轮
  // 同刻交替）rb-off ≡ base-off 逐叶全同 1034=1034（净新增 0、三面自噪全 0、定版
  // 字节复测同值）；节区差 181,586→178,813（__text 157,896→154,204；
  // gcc_except_tab 18,432 随未还原域 EH 数据走未凑数）。
  // 第八十二轮旧值：
  // 285442685a3ce9b19a4a03f098ce157bfc3cc3d1a13fa38e392f6b0be2512deb。
  // 第八十二轮（2026-11-21 深夜，批次 12 四域合包 C1+C2+C3+C4，100% 对齐战役）：
  // C1 符号面收敛（132 ops）：658 清单 222 项异名等价改名对齐（官方独有 t/T 663→441），
  // ghost_motion 具名 ns 重建/157 napi 包装官方名/双层匿名 ns——零行为改变（628 叶净差 0）。
  // C2 深水域（32 锚）：B1 移交 5 项全实现（PublishGhostMove 发布链双面调用方重建
  // [Execute 7+1 钩子+注入路径 5 钩子]/ScheduleVisibilityProbe 探测子系统/
  // ResolveVerifiedFallback 尺寸回取）；BackgroundInputWorker 真线程面（AsyncWorker+
  // op0-8 状态机+QueueBackgroundInput reject 四态+9 NAPI 入口改接）；裁禁面 7/7 维持
  // （PiP 安全子集裁定链完整）；mac-launch-contract 根因=未折叠产物形态，折叠重建后契约全绿。
  // C3 SCStream 常驻流（18 锚）：勘正「常驻流」真身=200ms dispatch_source_timer 常驻截帧环
  // （非持久订阅）；全机制落地（生命周期/tick 准入链/帧缓冲背压/失效重订/暂停恢复）；
  // 本机真帧 E2E 实跑通过（真 Finder 窗 200ms 真帧+修复基线伪熔断）。
  // C4 残余资产（38 组+36 改名）：114 串 58 落位+9 自然收敛+47 分类登记；mod_init
  // 32B=32B（constructor 属性承载——section 属性手放指针会致 dyld 初始化序段错误）。
  // 产物 834,104→878,632B（官方 80.7%）；同刻对照 119 键 diff=0；节区差 192,848→181,586
  // （__text 167,848→157,896）；串差 114→46。第八十一轮旧值：
  // 8795fc43fe1459b0b77161af6919c9f302c9aa3044674c3ca3873833e5ba454e。
  // 第八十一轮（2026-11-21 夜，批次 11 两域合包 B1+B2）：
  // B1 编译形态域（10 锚）：personality 四站定夺落地（@catch→C++ catch(...) 保留吞异常
  // 语义+schedulePendingPresentation 块补官方唯一 EH 站点 @try/@finally——产物 EH 符号面
  // 与官方全网一致 ___gxx_personality_v0/begin_end_catch/rethrow/clang_call_terminate，
  // compiler-eh §五.1 残留闭合）；QOS 8 用点全非零（worker 派发→_pipFramesQueue 0x73734
  // 串行帧队列+timer→UTILITY）；scheduleWindowIdCaptureForGeneration 块承载对齐（live-legacy
  // 延迟消费方接上+二次身份复核+像素门+worker 尾三件）；lambda 35 体逐项终判=批次 8 不追
  // 裁定零推翻（真缺失 5 移交登记/编译形态 9/裁禁面 7/域架构 4/等价承载 10/死码 1）。
  // B2 残留移交域（6 锚）：0x72e50 定谳=完成徽章淡入（completion-badge-fade 0.2s @0→@1+
  // scale 0.35s 0.55→identity easeOut+对勾折线三点逐指令；**intobj 96B=96B 零差分**——官方
  // 多 TU 各发射一对 vs 我方单 TU 按值去重，按 24B 字段布局 section 属性手工补发射第二对）；
  // legacy start 归属勘正=startInteractionTestPanelWidth:height:（非 startLegacy）；
  // pasteboard 真行为修复（合法格式集 text/html/md 三枚，"md"→net.daringfireball.markdown
  // 旧实现误拒；参数面 13 形态双 addon 逐字 IDENTICAL）；badge 选择器族=形态差登记（188pt
  // 截断循环全量解码，唯一差=不可达空串防御分支）。probe-matrix-v2 补 listWindows_live
  // 真实 pid 活链用例（A5 揭盲区闭合，Finder 650 双侧 IDENTICAL）。
  // 产物 831,928→834,104B（官方 76.6%）；同刻同靶 probe-matrix-v2（含新活链用例）119 键
  // diff=0；136 导出/verify/接口检查全绿。gcc_except_tab 差收敛至 17,844B（随未还原域 EH
  // 数据走，未凑数）。第八十轮旧值（批次 10 七域合包）：
  // 33d1bfc2923a15008ecc8caa4bd4f168c5a345b584d96286939554d9185d9ac2。
  // 第八十轮（2026-11-21，批次 10 七域合包 A1+A7+A6+A2+A4+A5+A3，官方基准 3.19.1
  // 种子 befbf878…——与 3.18.2 a468e3b1… 符号表/strings 零差分，基线等价）：
  // A1 输入域（13 锚）：P19 hold dur==0 真差修复（官方 0x4bc94 位级门=[0,30] 闭区间
  // dur==0 入队→WaitForInputHold(0) 立即返回→down+up resolve true）+dragToPid 按钮
  // TypeError 门+begin 族门序重排官方 worker 序（session_busy→bundle_mismatch→…→
  // window_offscreen→bounds_mismatch ±1.0→get_process→focus_record）+sync Detailed
  // 形参门→async_required+hold worker 结构（down 移入 worker+2s 启动期限→input_expired）。
  // A7 协议域（4 锚）：SCStreamOutput（选择子勘正 ofType: 变体）/SCStreamDelegate/
  // NSWindowDelegate 三协议声明（protolist 5=5；53 法=纯描述符元数据官方零实现）。
  // A6 合成焦点域（4 锚）：MissingSkyLightSymbols 结构+Begin/EndOutcomeToJs 逐键
  //（12/9 键）+BeginFocusLockedDetailed 16 门序+sync 三入口恒 false（旧实现合法目标
  // 真 begin=安全违规修复）+SLPS 双符号官方不存在勘误。
  // A2 PiP 栈域（67 锚）：栈族截尾语义（erase(found,end)）+PromoteImmediately/
  // GroupIsActive/ClearTargetDismissalsForGroup/FindPanelForVerified 等栈族重写+
  // stopTarget 三窗 id 判据+legacy start=StopAll 清栈+28 诊断串逐字（14 主线程守卫+
  // verified 生命周期 7+legacy 4+签名 3；`interaction monitor refused` 串官方二进制
  // 0 命中=-O2 折叠死分支补生产方恢复）+SCK 身份复核管线+屏 bounds 类型化缓存。
  // A4 Ghost 域（15 锚）：RenewActivityLease/TrySyncFirstCheck/IdleScanTimer/
  // BeginGroupIdleFade（20s 租约淡出）/RebuildGroupBadge（NSFontWeightMedium=0.23/
  // 188pt 截断/α0.92 全常量）/SanitizeBadgeText 真函数/keyPulse CAKeyframeAnimation
  // 真读/focusRect focusFade 路径（`333333`=双精度 0.3 尾字节勘误）。
  // A5 AX 域（16 锚）：elementAtPoint 预存缺口双根因闭环（句柄表 1000 上限门[官方
  // StoreToken 无上限 cum 2224]+0xd848 实数 0.3f denormal 超时逐位复刻；recheck7
  // 「环境态」判定证伪）+listWindows 活链全模型重写（CG layer==0 硬门/kCGWindowName
  // 键/packed id focused 比较/preview 仅 subrole 空窗收集/首非空链收集器；probe
  // matrix 恒测 ("x") 活链从未对照的盲区）+policyIdentityAtPoint 全量+captureAppAsync
  // 参数面。
  // A3 图像域（21 锚，重启补跑回收前任 16 锚）：EncodeImage/EncodeImageData/
  // EncodedImageToNapi/ApplicationIconWorker×4/ghostRenderPng 全量/CURSOR_OVERLAY
  // {auto,always} 真值集/clickElementAtPoint 截图门控（官方仅 wantScreenshot 勘正）/
  // not_trusted 早退门/@1/@0 字面量承载修正。
  // 产物 786,296→831,928B（官方 1,088,928 的 76.4%）；同刻同靶(650) probe-matrix-v2
  // 119 键 diff=0 终态（含 elementAtPoint 缺口闭合）；136 导出面/verify/接口漂移检查全绿。
  // 第七十九轮旧值（批次 9 三域合包）：
  // 296559273c84524e2c768053fe85e2767aa341241abe3a78820b02f8fdca9d5e。
  // 第七十九轮（2026-11-21，批次 7 三域合包，官方基准 3.18.2 a468e3b1…）：
  // keyboard-e2e（19 锚，D1-D5/D7）：全局键盘五函数统一切官方 ParseKeyChord
  //（LowerTrim 归一化+84 表+none 跳过+8-token 上限，推断族 ResolveKeyChord 退役）、
  // typeTextGlobal 混合路径（\t→"tab"、\n/\r→"enter" 键码 tap，其余 20 单元批+
  // 批间 20ms pacing，>255 截断根治）、holdKeyGlobalAsync InputWorker 化（时长/
  // 取消/会话槽）、holdKeyToPid 和弦 down/up 流（PostKeyChordToPidDown/Up）、
  // typeTextToPidVerified 共享混合注入队列（键码单元保真）、Verified 空 bundle→
  // invalid_target。mouse-interaction（18 锚）：clickAtPoint clickState/buttonNumber
  // 字段+pip_prepare 合成指针门+flags 尾随 moved+ghost 发布、moveTo 事件类型
  // 5→6（dragged）、scrollAt/scrollToPid 前置 mouseMoved 定位、全局 drag 10 步
  // 插值 18ms pacing+尾随 moved、窗口 sync 六函数恒 false（官方
  // LegacyBackgroundInputRejected 无条件尾跳）。ax-actions-e2e（15 锚，
  // fixedDiffs=12）：Verified 三族成功面对象 {ok:true,error:null}+门序全量重排
  //（text_too_long/invalid_key_chord/invalid_target 前置）、hold dur==0 立即
  // down+up 真投递、修饰 token 同源键码（shift+a→"AA" 幽灵插入根治）、
  // setValue/selectText 严格 ok（AxResultLenient 退役）、pressFocusDiagnostics
  // element 系三态 -1。整合修 2 冲突（keyboard D4/D5 与 ax-actions
  // queue-hold-verified/type-verified-gates 锚重叠：verified 分支/门序叠加保留
  // D4 和弦流与 D5 混合队列）。产物 786,296B（旧 783,016B）；probe-matrix-v2
  //（活靶 Finder 650，锁屏态）：对官方 19 差异路径与合入前旧产物逐集相同
  //（0 新增 0 消解；15=elementAtPoint[400,300] ZCode 自有窗预存缺口 elements 域
  // 登记，3=活屏态/运行间噪声——captureApp sample 同产物两跑自翻实证）。
  // 第七十八轮旧值（批次 8 四域合包，EH 旗标+SCK 直链+recheck7）：
  // 26088d762dcca7bd7365b45006e54a6d59fe1ceaf3d43686c079d8948509b637。
  // 第七十七轮旧值（批次 7 四域合包）：d8503794e3bfe833d4a8e5a5a329159c32d0d274bc5b94d6c92c35d1f09e5737。
  // 第七十六轮旧值（批次 3-6 累计定版）：
  // a564a2f9af4b7a29e667f30b46e06f82a79a625591a6af22268b7f60eaddcf3a。
  // 第七十五轮旧值（批次 2 协议族）：
  // 69af7b535fb94119f40fc6079f85ec270dde2a9bd729b0bcb311a7c0ac04044d。
  // 第七十二轮旧值（3.17.2 parity 达标、无 epoch 协议）：
  // 4214ee9be3d1394ad2355f99fe65dffba5dc29f315a1d553b56d1d9e6e13d5ef。
  // 更旧值（第五十一轮官方 3.14.3 拷贝）：
  // 5b46401f8561dc94ac8c8e170f7fafe925a965f78a30ce2b246437965d8a61440。
  // 批次 20（2026-11-22，SDK 26.2 钉扎——迁移施工 3）：binding.gyp 两处编译
  // -isysroot 与主目标链接 -isysroot（OTHER_LDFLAGS 头位）钉扎 MacOSX26.2（存在性
  // 探测 fail-fast：SDK 缺席即 gyp configure FATAL 退出，禁静默回退）。机制实测：
  // xcrun 动态解析下编译轨=Xcode 26.2 而链接轨取 clang 驱动默认 -syslibroot=CLT
  // MacOSX.sdk(26.5)——产物 LC_BUILD_VERSION sdk=26.5（官方基准=26.2）；钉扎后双侧
  // sdk=26.2（沙箱 otool 复测），nm 符号面逐行 diff=0（编译轨恒 26.2，仅链接轨
  // 换轨；字节差=load commands 37B+__LINKEDIT 788B，__text 代码零差）。行为面
  // probe-matrix-v2 三重 D(new,base)=0 格/三自噪集全 0、受控 E2E ret 12/12
  // new≡base（事件流三方 12/12 一致）、136 导出+生成器 --verify 双文件绿。canon
  // 口径随批升 v2.1（nmdiff19：__GLOBAL__sub_I 族归一常开+--seqnorm 序号归一开关），
  // 账簿重开：v2 151/43,372B+222/61,940B → v2.1 147/42,200B+221/60,908B（差=族
  // 4+1 枚出口径面，ledger multiTU 桶 4 行随 v2.1 溶解，TSV 存档不改）。产物
  // 960,776B 同尺寸；若整合员终次重建 sha 异（链接时间戳/adhoc 签名已知非确定族，
  // 第八十八轮诚实分界②先例）以重建值再钉本常量并复跑 136 导出门。
  // 第八十九轮（2026-11-22，批次 19/20/21 架构迁移整合轮——整合员终次重建重钉）：
  // duotu-split（单 TU→官方 5 TU 同构：ax_macos/background_input_macos/ghost_cursor/
  // pip_window+shared header，__GLOBAL__sub_I 4 枚与官方逐字同名）+gu-cabi（C-ABI
  // gU 宿主双导出面 46 枚 extern "C" T=官方 46 逐名对平——31 ghost/15 pip 按官方
  // TU 家族归属发射，PublishGhostMove used 外联+λ-nohost 2 枚 ARC TU 收口；整合
  // 适配=integ19-adapter.py 拆域挂载+9 枚 duotu 重名去重+ghost TU PipRunOnMainSync
  // 私有副本）+sdk262-pin（编译/链接双轨 -isysroot 钉扎 MacOSX26.2 fail-fast，
  // LC_BUILD_VERSION sdk 26.2=官方 26.2）+arc-weme（weme 域 ARC 静态库第 7 TU+
  // SLSGetWindowEventMask 4 字节出参槽勘正=duotu 受阻 SEGV 根治；integ19-weme-
  // adapter.py 承载 WM03 N 文件门意图+weme 目标同款钉扎）。构建 0 error/36 warning；
  // 136 导出+7 文件 --verify 绿；C 面 T 49=49（comm 双向 0）；探针同刻三重
  // D(new,base)=∅（六跑三自噪集全 0）+A(new,off)⊆B(base,off) 净新增 0；受控 E2E
  // 26 例双盲 24/26 SAME+同 2 DIFF 清单（P2/P12=先在缺口非本批引入）；churn
  // 200×2+WarmUp+lifecycle30 零崩。canon v2 official-only 151→N（账簿重分类见
  // exemption-ledger 台账附记 18）。1,000,824B。
  // 第九十轮（2026-11-22，批次 20 shouwei20——MRC→ARC 全量迁移·尾项合并+全量
  // 收口）：主目标 ax_native_mac_rebuilt OTHER_CFLAGS 增 -fobjc-arc（make 管线
  // 物理实现）+生成器 119 op 手动引用计数面迁移 ARC 原生语义（异步 retain/release
  // 对全撤=块强捕获承载；OneShot/PipController 两 dealloc 退役=官方 nm 零 -dealloc
  // 仅 .cxx_destruct 同形；MRR setter/ghost 组层 6 处强成员直存；malloc 弱单元×10
  // →__weak 局部；CF 接收者 __bridge 桥接×2+CVDisplayLink/event tap userInfo 桥
  // ×2；autorelease×4/Block_copy×1/局部持有对全撤；_controller __unsafe_unretained
  // 防环；DroraWeakRef 死代码 unsafe_unretained 限定）。整合轮路由裁定：shouwei20
  // 单路由合入——arc-mrc-ghostbg/axmacos/pip 三域试点补丁与其锚面互斥（现场实证
  // GB01/AM03 count=0、pip 于 shouwei20 后应用其 _arc_pip_rewrite 计数门 P01 产线
  // 失败），由本批域序计划收拢一步先例收编。三段验证：探针 off/base/new×A/B/C
  // 七跑 D(new,base) B/C 趟全 0 格（A 趟 3 格=captureApp/elementAtPoint/
  // screenCaptureProbeWindows 环境瞬窗噪声——base 自噪集同 3 格+new 值与 base-B
  // 逐字同实证）+D(new,off)≡D(base,off) 同趟逐格等；受控 E2E 26 例双盲两腿各
  // 24/26+DIFF 清单逐字同（P2/P12=先在缺口）；lifecycle30 PASS+churn 200×2+
  // WarmUp 200 零崩+pip 真面板 30 轮双产品 outcome 向量恒定同值。构建 0 error；
  // 136 导出；canon v2.1 official-only 165→140/66,360→63,200B（arc 桶 24+global-
  // exempt 1 出账，「清零」双侧 ∅）+ours-extra 305→288/89,660→90,672B（账簿见
  // exemption-ledger 台账附记 19）。1,037,704B。
  // 第九十六轮（批次 26 · 第二至四轮，台账 63 G40–G48）：参数失败形态两处（listWindows / pipEvaluateDoubleClick
  // Activation 改回 napi 隐式报错后继续执行函数体）；PiP legacy 截帧 BoundsIgnoreFraming、verified 请求宽高
  // csel gt 与六处 rint→round；幽灵光标光晕位置 (55,98)、停泵判定补 alpha 条件；PiP 关闭按钮按官方四方法重写
  //（layer 圆底 α0.55 + 白色线 ×、hitTest 恒 nil）、图像视图 setImageScaling:1=AxesIndependently、交互发布链退役
  //「无泵宿主」分支（面板上屏由 ~850ms 回到 ~280ms）；光标运动数学按官方指令对齐（PointAt 基函数结合序、
  // SampleAtDistance 退化分支 HeadingAt(1)、MoveTo fmaxnm——逐拍位模式对照 0/56 不一致）。
  // 本构建复验：解锁屏 C 层 70 例 stable 0（same 69）、R 层 104 例 stable 0、B-rest 203 例 stable 0、
  // B-front 146 例里唯一的 stable 是全局移动后立刻读光标位置的读回竞态（用例已改成等光标落定再读，定向复跑
  // 3/3 same），其余 stable 0。1,053,752B。
  // 第九十五轮（批次 26 · bgsess26，台账 63 G39）：后台窗口输入 QueueBackgroundInput 的会话占用门范围勘正——
  // 官方 0x55b88 `sub w8,op,#3; cmn w8,#3; b.hi` 只让 op1/op2（end 族）跳过，其余 op（begin、click、move、
  // scroll、drag、mouseDown、mouseUp）会话已占用即入口拒绝 session_busy；旧稿只给 click/move/scroll 设门，
  // mouseDown 在会话内进了 worker、以 invalid_target 失败（矩阵 bg/session-mouseDownUp 四轮 stable）。
  // 本构建复验：后台输入族 24 例 stable 0。1,072,344B。
  // 第九十四轮（批次 25 · 行为矩阵扩展 + 代码轴，台账 63）：30 个补丁依锁步矩阵、测试靶原始事件日志、
  // 无信任宿主模式、codeparity 与官方二进制立即数对账——链接完整性两条空指针崩溃路径、未授权态门 13 处、
  // 键盘包装层门序与在途 worker 槽、press 带修饰键与键码字节拍、AX 读模型、后台窗口输入管线、PiP 生命周期/
  // 采集流配置/交互监控/合成指针握手、Ghost 会话门与动画族、全局合成鼠标状态机（0xbbe74）与同一把输入闸、
  // drag 编舞、cursorPoint、JPEG 缺省质量 0.6。解锁屏复测后追加：PiP 手势处理器整函数还原（主动 tap、stop latch
  // 64 位单调计数）；keyDown/keyUp 去掉无证据的尾部 20ms；holdKeyGlobalAsync 改回与同步共用 HoldKeyChordGlobal；
  // typeTextGlobal 两处节拍 8ms（旧稿 20ms 且缺键码 tap 后一处）；typeTextToPid shift 字符的 Shift 键事件 + 6ms；
  // 后台窗口输入点击段建对差一与多击节拍（down→1ms→up→末击前 80ms）；事件源状态 15 处勘正（全局鼠标族、ToPid
  // 族与全局键盘族为 CombinedSessionState=0、后台窗口输入为 HIDSystemState=1——批次内四个补丁读错，官方指令为
  // mov w0,#0x0 / #0x1）。本构建复验：未授权态清点 5 场景 0 差异、未授权态 A 层 25,489 形态全 same、死 pid 配对探针
  // 11 组 0 差异；解锁屏 tap / keyDownUp / hold / typeText / 后台点击各族四轮同档。holdpidtail25（ToPid hold 闭包补收尾
  // 20ms、计时起点挪到 down 投递之后——连发探针稳态调用总时长与每进程首调分布均与官方同档）。解锁屏复验
  //（定版产物）：b3-front 146 例 stable 0；b3-rest 首轮 203 例中已跑 150 例 stable 0，余下 53 例与 C / R / A 层待空闲重跑。1,072,344B。
  // 第九十三轮（批次 24 · 行为矩阵对齐）：四域并行（输入时序/读链模型/激活语义/文本拖拽），
  // 依双宿主锁步矩阵实测差距 G1-G10 对齐——pressKeyToPid return/escape 残缺序列（LowerTrim 别名归一化）、
  // cancelInputHoldsForSession per-key 锁存与空串、cancelPendingInputHolds 全局取消槽、getWindowId 去 null 桩、
  // captureApp 无窗应用 window 模型、activateWindow windowId 校验链、dragAsync pip 合成指针门（node 宿主 pending 同形）、
  // typeTextToPid u16 直通核、holdKey dur=0 捷径退役、to-pid 注入激活语义（AppKit 泵+守卫还原）。
  // 第九十二轮（2026-11-23，批次 22 三域合包 D1+D2+D3）：D1 λ 编号域（RAP 宿主回迁+writeBlock
  // move 3 op；λ 双子族编号机理定谳=实例化级联序非源序，余 5 枚不可见抽取豁免维持；byref 6 重测维持）；
  // D2 零散收口 12/12 全施工（merged 4 used 发射+shuru 4/kuaizhao 4 分档 A6/B5/C1——merged/shuru/kuaizhao 三桶清零，
  // ParseWindowTarget 官方哑参 ABI 勘误）；D3 数据结构域 13/15 真选型迁移（map→vector 组注册表 37 位/
  // std::map→unordered_map 键码表/shared_ptr 快照——产物 1,040,952B 减重=红黑树机械退役向官方轻量选型收敛；
  // 2 枚豁免维持）。canon：official-only 56→31（2,984B）、ours-extra 219→198；探针严格态 D=∅
  // （自噪 0/对官方差 1 格=ghostInit 先在值面）。合成探针换编号 join 按禁垫假块先例不采纳。
  // 第九十一轮（2026-11-23，批次 21 四域整合轮——F1 ns 名形迁移 54 枚+F2 λ 编号
  // 域证人锚（预降级维持，零源差分）+F3 merged 形态发射域 22 枚+std-ceiling 连带
  // 1+F4 行为可能面域 7 枚（arc 两对块捕获+merged 数据流/签名重排三枚））：整合
  // 路由裁定 F1→F4→F3-integ（四补丁同基并行施工件；F1 后 F3 op47 锚 count=0、
  // F3↔F4 双向互斥 op38/op5 实测——merged 三枚 SeedPosition/CurrentDisplayFrames/
  // BeginDirectFeedback 由 F4 行为版承载，F3 62 ops 原样+5 适配步（C13 去内层 ns
  // 防 N_1 双层名+C13b 枚举随 F1 改名+C8b 别名完整型门三步复合）+4 ops 跳过，
  // f3-integ-driver.py 承载）。全链：--verify 7 文件门绿×3 轮+构建 0 error+136
  // 导出+探针严格态 D(new,base)=∅（F1/F4/终态三对双趟 119 键对称）+drill 重放
  // 逐字节同+双层名 0；canon v2.1 official-only 140→56/63,200→10,980B（54+7+23
  // 出账，「清零」双侧 ∅）+ours-extra 288→219/90,672→57,600B；真实节区差双值
  // 欠缺 100,324→91,977/超出 6,512→6,536（__text 510,432→517,940）。受控 E2E：
  // merged3 s1-s3 逐字节同（s4=泵拍相位噪声，base 自身双值定谳）+lifecycle30
  // 双侧全同（selfPalette/selfMotion 值面恒等）+churn 400 零崩+NSZombie 双门
  // 零 UAF+leak 8 轮双侧同收敛 192/9,600B、pipNodes=0；26 例真实注入门=锁屏
  // 自拒双侧同（解锁后复核，附记 20 §4）。1,056,584B。
  "485325d429730a653a531fce761c0dfeb3f80638b8362b9392128bbc235288a4";
const addonHash = createHash("sha256").update(readFileSync(nativeAddon)).digest("hex");
if (addonHash !== NATIVE_ADDON_SHA256_BASELINE) {
  throw new Error(
    `ax_native_mac.node SHA-256 ${addonHash} does not match the pinned official baseline ${NATIVE_ADDON_SHA256_BASELINE}. ` +
      "升级原生插件需先经官方发行物对齐审计，再更新 build-cua-helper-app.mjs 的基线常量。",
  );
}
copyFileSync(nativeAddon, join(resourcesDir, "ax_native.node"));

// Resources/node_modules：对齐原版 mac 打包形态（官方 .app 携带 darwin sharp
// seed 四件套）。功能注记：helper 内 sharp 唯一消费者是 linuxWindowCapture
// （平台门 linux），SEA 解析链也不含 Resources 基——mac 上为非功能资产，
// staging 是打包形态对齐而非能力项（裁定记录见 spec §二.3 与 restore manifest）。
// 来源优先级：官方 staging 副本（desktop/resources/cua-helper）→ 跳过并提示。
const officialStagedApp = resolve(
  workspaceRoot,
  "packages/desktop/resources/cua-helper/ZCode Computer Use.app",
);
const stagedNodeModules = join(officialStagedApp, "Contents", "Resources", "node_modules");
if (existsSync(stagedNodeModules)) {
  // 第六十七轮起（官方 3.17.2 对齐）：内嵌 node_modules 从"整目录 blind ditto"升级为
  // 显式清单+条目数校验（specs/cua-3.17.2-alignment.md P4）——官方 3.17.2 的 Helper 内嵌
  // 6 包集（@img/colour、@img/sharp-darwin-arm64、@img/sharp-libvips-darwin-arm64、
  // detect-libc、semver、sharp，load-sharp 经 execPath 解析）。staging 源漂移（缺包/多包）
  // 时构建期 fail-fast，防 form 漂移进发行物。
  const expectedTopLevel = ["@img", "detect-libc", "semver", "sharp"];
  const expectedScopedUnderImg = ["colour", "sharp-darwin-arm64", "sharp-libvips-darwin-arm64"];
  const actualTopLevel = readdirSync(stagedNodeModules).filter((e) => !e.startsWith(".")).sort();
  const missing = expectedTopLevel.filter((p) => !actualTopLevel.includes(p));
  const extra = actualTopLevel.filter((p) => !expectedTopLevel.includes(p));
  let scopedMissing = [];
  if (!missing.includes("@img")) {
    scopedMissing = expectedScopedUnderImg.filter(
      (p) => !existsSync(join(stagedNodeModules, "@img", p)),
    );
  }
  if (missing.length > 0 || extra.length > 0 || scopedMissing.length > 0) {
    throw new Error(
      `[build-cua-helper-app] official staging node_modules drift vs 3.17.2 manifest: missing=[${missing}] extra=[${extra}] scopedMissing=[${scopedMissing}]`,
    );
  }
  run("/usr/bin/ditto", [stagedNodeModules, join(resourcesDir, "node_modules")]);
} else {
  console.warn(
    "[build-cua-helper-app] official staging copy has no Resources/node_modules; " +
      "packaging will be smaller than the official bundle (capability unaffected).",
  );
}

// ad-hoc 签名必须在全部 Contents 资源（Info.plist/AppIcon/ax_native.node/
// node_modules seed）落位之后执行（第五十轮修复）：此前签名先于资源写入，
// CodeResources 封条从未覆盖这些文件，codesign --verify --strict 对 .app 恒报
// "a sealed resource is missing or invalid"——路线 A 的 host live 复核
// （identifier 锚）因此必杀合法自建 Helper。
// 直接补丁/重注入会破坏骨架既有的代码签名，arm64 上会被内核直接 SIGKILL，
// 故注入后必须重签；--identifier 必须为 bundle id：签名单文件时 codesign 会用
// 路径派生标识，而 helper 的本地开发验证链要求
// code_signing_identifier === CFBundleIdentifier。
// 失败语义（spec §二.5）：签名失败即构建失败——封条无效的 .app 在分发/安装/
// live 复核链上不可用，静默产出等于把故障推迟到用户桌面。
run("/usr/bin/codesign", [
  "--force",
  "--sign",
  "-",
  "--identifier",
  bundleIdOverride || STABLE_BUNDLE_ID,
  helperExecutable,
]);
run("/usr/bin/codesign", [
  "--force",
  "--sign",
  "-",
  "--identifier",
  bundleIdOverride || STABLE_BUNDLE_ID,
  join(outAppDir, appName),
]);

// ---- postject 备用方案：直接解析 Mach-O，覆写 NODE_SEA 段内的 blob ----
// postject 的 wasm 补丁器对 >100MB 的二进制可能内存越界；SEA blob 尺寸不大于
// 骨架既有 NODE_SEA_BLOB section 时，直接改写内容并修正 size 字段即可。
function patchNodeSeaBlobMacho(executablePath, blobPath) {
  const blob = readFileSync(blobPath);
  const buf = readFileSync(executablePath);
  if (buf.readUInt32LE(0) !== 0xfeedfacf) throw new Error("not a little-endian 64-bit Mach-O");
  const ncmds = buf.readUInt32LE(16);
  let off = 32;
  for (let i = 0; i < ncmds; i += 1) {
    const cmd = buf.readUInt32LE(off);
    const cmdsize = buf.readUInt32LE(off + 4);
    if (cmd === 0x19) {
      // LC_SEGMENT_64
      const segname = buf
        .subarray(off + 8, off + 24)
        .toString("ascii")
        .replace(/\0+$/, "");
      if (segname === "NODE_SEA") {
        const nsects = buf.readUInt32LE(off + 64);
        for (let s = 0; s < nsects; s += 1) {
          const sect = off + 72 + s * 80;
          const sectname = buf
            .subarray(sect, sect + 16)
            .toString("ascii")
            .replace(/\0+$/, "");
          if (sectname !== "__NODE_SEA_BLOB") continue;
          const addr = buf.readBigUInt64LE(sect + 32);
          const size = buf.readBigUInt64LE(sect + 40);
          const fileoff = Number(buf.readBigUInt64LE(sect + 48));
          if (BigInt(blob.length) > size) {
            throw new Error(
              `SEA blob ${blob.length}B exceeds skeleton section ${size}B; provide a bigger NODE_SEA_SKELETON`,
            );
          }
          blob.copy(buf, fileoff);
          // 残余旧字节清零（SEA loader 按 section size 读取，清零防误读）
          if (blob.length < Number(size)) {
            buf.fill(0, fileoff + blob.length, fileoff + Number(size));
          }
          buf.writeBigUInt64LE(BigInt(blob.length), sect + 40);
          // LC_SEGMENT_64: vmaddr(24) vmsize(32) fileoff(40) filesize(48)
          const vmsize = buf.readBigUInt64LE(off + 32);
          if (BigInt(blob.length) > vmsize) {
            throw new Error(`SEA blob exceeds segment vmsize ${vmsize}`);
          }
          buf.writeBigUInt64LE(BigInt(blob.length), off + 48);
          writeFileSync(executablePath, buf);
          return true;
        }
      }
    }
    off += cmdsize;
  }
  return false;
}

console.log(`[build-cua-helper-app] assembled ${join(outAppDir, appName)}`);

// 5) 签名（可选）：提供 CODESIGN_IDENTITY 时对 Helper 与外层做 deep 签名
if (process.env.CODESIGN_IDENTITY) {
  run("/usr/bin/codesign", [
    "--force",
    "--deep",
    "--sign",
    process.env.CODESIGN_IDENTITY,
    join(outAppDir, appName),
  ]);
  console.log("[build-cua-helper-app] codesigned with", process.env.CODESIGN_IDENTITY);
}
