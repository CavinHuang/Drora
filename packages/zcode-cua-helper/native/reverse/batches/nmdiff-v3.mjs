#!/usr/bin/env node
// nmdiff-v3 = canon v3 口径（批次 23 E1 度量域批立标，2026-11-23）。
// 基座=canon v2.1 冻结件 nmdiff19.mjs（9,539B，sha256 e8817737f024…929989，
// /tmp/batch20-sdkpin、/tmp/batch21-f1 沙箱冻结副本；repo 内无该文件，本文件即
// 其首份库内落点）——canonM/canonD/demangle/尺寸口径/measFilter/face 分类/
// 输出格式逐字节未改，v3 仅在 canon 链末端追加 canonV31/canonV32 两处
// 「长度感知归一」（见下 ①②）：
//   ① Z<nn>-[ 选择器编码域长度重算（canonV31，常开）：ObjC 选择器字面量的
//     Itanium 编码 `Z<strlen>-[Class selector]`（实测双侧 36/36 处 Z<nn>=
//     strlen(选择器串)，非 strlen+1）。v2.1 的 IZ bump（IZ(\d+)-\[Zc 固定 +3）
//     只覆盖 IZ 前缀形与 Zc→Drora 单一改名方向；v3 改为内容派生：对链后名字
//     里每个 `Z<digits>-[`，取其后 digits 个字符为选择器实体，重写数字域=
//     实体长度。改名导致选择器内容伸缩（ZcPipController↔DroraPipController，
//     15↔18，±3）时长度域自动跟随；裸 Z<nn>-[ 形（无 I 前缀）与缩短向改名
//     亦覆盖。当前双侧数据全为 IZ 前缀形且 v2.1 bump 已将其归一（missing/extra
//     清单实测 0 枚 Z 域残差），故 ①在现数据上为恒等算子——价值在口径一般性
//     （后续非 Zc 改名/反向同步不须再改 canon）。
//   ② block 布局编码域 strlen+1 长度重算（canonV32，常开）：clang 对
//     `___copy/destroy_helper_block_<布局>_<ZTS 串>` 族在布局编码尾部用
//     `c<N>` 登记其后随类型串的 strlen+1（双侧 66/66 域实测 diff=1，含
//     `s40c66_<串1>56c66_<串2>` 双串形——串以 N-1 长度自定界，域间夹字节
//     偏移数字）。Zc→Drora 改名进入 ZTS 串（IZ54/IZ59 选择器内嵌）后串长
//     +3，官方侧 c101/c108 未随 v2.1 链重算=canon-echo 4 枚恒差根因
//     （bibao-batch17 §2.2#8/#9、bianma-batch16 §三）。v3 重算 N=strlen(串)+1。
//     其余布局域不动：`e`=逃逸旗、`a8`=对齐、`_NN`=块尺寸、`s/w/b/r`=强引用/
//     弱引用/__block/块指针捕获的偏移旗（`ea8_32s40s48s`、`ea8_32b40r`、
//     `ea8_32r` 裸形实测无后随串，无 strlen 可算）。注意 `a8_` 亦为
//     <字母><数字>_ 形，串域重算仅限 c 字母，防误吞对齐域。
// 可比性：v3=v2.1 的严格精化——①②均为「长度域=内容函数」的重导出，对内容
//   未被改名链改长的名字恒等（非回声名 canon 键逐字节不变）。v2.1→v3 基线桥
//   与逐枚 join 实证见 batches/nmdiff-v3.md。
// 输出：stdout 汇总 + missing/extra 清单（argv[3]/argv[4] 可覆盖，缺省=本脚本
//   同目录 missing-v3.txt/extra-v3.txt）。
// 用法：node nmdiff-v3.mjs <official> <ours> [--seqnorm] [missingOut [extraOut]]
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const argv = process.argv.slice(2);
const SEQNORM = argv.includes("--seqnorm");
const pos = argv.filter((a) => !a.startsWith("--"));
const [official, ours, missingOutArg, extraOutArg] = pos;
const HERE = dirname(fileURLToPath(import.meta.url));
const missingOut = missingOutArg || join(HERE, SEQNORM ? "missing-v3-seq.txt" : "missing-v3.txt");
const extraOut = extraOutArg || join(HERE, SEQNORM ? "extra-v3-seq.txt" : "extra-v3.txt");

function rawSyms(bin) {
  return execFileSync("nm", ["-p", bin], { maxBuffer: 1 << 30 })
    .toString("latin1")
    .split("\n")
    .map((l) => {
      const m = l.match(/^([0-9a-f]+)\s+([a-zA-Z])\s+(.*)$/);
      if (!m) return null;
      return { addr: parseInt(m[1], 16), type: m[2], name: m[3].trim() };
    })
    .filter(Boolean);
}

// 尺寸基于全量 t/T 排序地址差（先算尺寸再做任何过滤——沿用 lambdadiff3 方法）
function sizedTextSyms(bin) {
  const tt = rawSyms(bin)
    .filter((s) => s.type === "t" || s.type === "T")
    .sort((a, b) => a.addr - b.addr);
  for (let i = 0; i < tt.length; i++)
    tt[i].size = i + 1 < tt.length ? tt[i + 1].addr - tt[i].addr : 0;
  return tt;
}

const CXFILT = "/Library/Developer/CommandLineTools/usr/bin/c++filt";
function demangleBatch(names) {
  const inp = names.join("\n");
  const out = execFileSync(CXFILT, { input: inp, maxBuffer: 1 << 30 })
    .toString("latin1")
    .split("\n");
  return out;
}

// 归一：优先 demangle 文本面；demangle 失败（输出==输入）时退回 mangled 长度前缀感知替换
// （NNZcPip→NN+3 DroraPip、ZCode 等长；lambdadiff3 方法）
// v2 冻结版（批次15 方案师 2026-11-22）：①canonM 补 IZ<nn>-[Zc…] ObjC 原始名长度前缀
// bump（Zc→Drora +3；旧 (\d+)ZcPip 匹配不到 `IZ59-[ZcPip` 形态致 5 枚假缺）；②canonD 补
// 我方改名类型映射 DroraBgInputOp→BackgroundInputOperation、DroraBackgroundInputRequest→
// BackgroundInputRequest（nm 实测我方在位同形参：0x510c4/0x51fe0/0x526ac，3 枚假缺归位）。
// 基线变化：official-only 228/76,148B → 220/69,756B；ours-extra 262 → 254。
function canonM(m) {
  let n = m;
  n = n.replace(/IZ(\d+)-\[Zc/g, (mm, d) => "IZ" + (Number(d) + 3) + "-[Drora");
  n = n.replace(/(\d+)ZcPip/g, (mm, d) => String(Number(d) + 3) + "DroraPip");
  n = n.replace(/ZcPip/g, "DroraPip");
  n = n.replace(/ZCode/g, "Drora");
  return n;
}
function canonD(d, raw) {
  let n = d;
  // IZ bump 须在 canonD 内先行：ObjC 字面模板参（Z59-[Zc…]）c++filt 不解（输出==输入），
  // 若不在本链先 bump，下方 ZcPip→DroraPip 命中后 n!==raw 提前返回，永远到不了 canonM。
  n = n.replace(/IZ(\d+)-\[Zc/g, (mm, x) => "IZ" + (Number(x) + 3) + "-[Drora");
  n = n.replace(/ZcPip/g, "DroraPip").replace(/ZCode/g, "Drora");
  n = n.replace(/DroraSyntheticFocusGuard/g, "SyntheticFocusGuard");
  n = n.replace(/DroraCGWindowCandidate/g, "CGWindowCandidate");
  n = n.replace(/DroraBgInputOp/g, "BackgroundInputOperation");
  n = n.replace(/DroraBackgroundInputRequest/g, "BackgroundInputRequest");
  return n === raw ? canonM(raw) : n;
}

// —— v2.1 追加（基座 canon 链之后；不动上方任何一行）——
function canonV21(canon) {
  // ① __GLOBAL__sub_I 族键（常开）
  let n = canon.replace(/^__GLOBAL__sub_I_.*$/, "__GLOBAL__sub_I");
  // ② 序号归一（--seqnorm）：名尾 _.<digits> → _.N（byref 族专用域，双侧实测唯一命中族）
  if (SEQNORM) n = n.replace(/_\.\d+$/, "_.N");
  return n;
}

// —— v3 追加（canonV21 之后；不动上方任何一行）——
// canonV31 ① Z<nn>-[ 选择器编码域长度重算：数字域 ← 其后 nn 个字符（选择器实体）的
// 实测长度。逐出现独立处理（一名内可多处，如 ZTS 串+裸模板参并存）。
function canonV31(canon) {
  return canon.replace(/Z(\d+)-\[/g, (mm, d, off, s) => {
    const nn = Number(d);
    const sel = canon.slice(off + mm.length, off + mm.length + nn);
    // 防御：实体不足 nn 长（截尾名/非常规形态）则不动
    if (sel.length !== nn) return mm;
    return "Z" + sel.length + "-[";
  });
}
// canonV32 ② block 布局串域（c<N>）strlen+1 重算：仅 ___copy/destroy_helper_block_
// 族。串界=下一 c 域起点（剥域间字节偏移数字，如 …EE56c66_ 之 56）或名尾；末域
// 串一律延至名尾（陈旧 N 不截尾——官方侧 c101 后随串经改名已长为 103，恰为回声
// 根因）。从右向左回写，先算值后替换，域宽变化不影响左侧坐标。分割基于实测文法
// （双侧 66/66 域 diff=1 全自洽，串内无 c\d+_ 伪域命中）；`a8_` 对齐域与
// s/w/b/r 偏移旗域不含后随串，不在重算面。
function canonV32(canon) {
  if (!/^___(copy|destroy)_helper_block_/.test(canon)) return canon;
  const domains = [];
  const re = /c(\d+)_/g;
  let m;
  while ((m = re.exec(canon))) domains.push({ at: m.index, num: Number(m[1]), strAt: m.index + m[0].length });
  if (domains.length === 0) return canon;
  let out = canon;
  for (let i = domains.length - 1; i >= 0; i--) {
    const p = domains[i];
    let end;
    if (i + 1 < domains.length) {
      end = domains[i + 1].at;
      const seg = canon.slice(p.strAt, end);
      const trailing = seg.match(/(\d+)$/); // 域间字节偏移（如 …EE56c66_ 之 56）
      if (trailing) end -= trailing[1].length;
    } else end = canon.length;
    const str = canon.slice(p.strAt, end);
    out = out.slice(0, p.at) + "c" + (str.length + 1) + "_" + out.slice(p.strAt);
  }
  return out;
}
function canonV3(canon) {
  return canonV32(canonV31(canon));
}

function symbolUniverse(bin) {
  const tt = sizedTextSyms(bin);
  const dem = demangleBatch(tt.map((s) => s.name));
  tt.forEach((s, i) => {
    s.dem = dem[i] ?? s.name;
    s.canon = canonV3(canonV21(canonD(s.dem, s.name)));
    s.demFailed = s.dem === s.name && /^_?_Z/.test(s.name);
  });
  return tt;
}

const off = symbolUniverse(official);
const our = symbolUniverse(ours);

// 测量口径：滤 block_invoke 与 .cold
const measFilter = (s) => !/block_invoke/.test(s.name) && !/\.cold/.test(s.name);
const offM = off.filter(measFilter);
const ourM = our.filter(measFilter);
const ourCanonSet = new Set(ourM.map((s) => s.canon));
// 我方同名多重载/多定义（不同 mangle 同 canon）不膨胀集合——Set 语义即前批口径

const missing = offM.filter((s) => !ourCanonSet.has(s.canon));
const extra = ourM.filter((s) => !new Set(offM.map((s) => s.canon)).has(s.canon));

console.log(`canon v3 (seqnorm=${SEQNORM})`);
console.log(`official t/T total=${off.length} (measured ${offM.length})`);
console.log(`ours     t/T total=${our.length} (measured ${ourM.length})`);
console.log(`official-only (canon, filtered) = ${missing.length} syms, ${missing.reduce((a, b) => a + b.size, 0)}B addr-gap`);
console.log(`ours-extra  (canon, filtered) = ${extra.length} syms, ${extra.reduce((a, b) => a + b.size, 0)}B addr-gap`);
// 清单计数=逐条目（v2 兼容）；族槽位口径=distinct canon 键（--seqnorm 下 byref 6 条
// 收敛为 copy_.N/dispose_.N 2 槽，逼近轮次以槽位达成度量「族 join」）
console.log(`distinct canon keys: official-only ${new Set(missing.map((s) => s.canon)).size} / ours-extra ${new Set(extra.map((s) => s.canon)).size}` + (SEQNORM ? "  (族槽位口径=seqnorm)" : ""));

// 分面
function face(s) {
  const d = s.canon;
  const raw = s.name;
  if (d.includes("std::__1")) return "std-template";
  if (/^Napi::|Napi::/.test(d)) return "napi-template";
  if (
    /\$_[0-9]+|operator\(\)|__clone|__function::__func|CallbackData|ThreadSafeFinalize|::call_once|std::function/.test(d) ||
    /C1ENK|C2ENK|clEv|clEPKc/.test(raw)
  )
    return "lambda-clone";
  return "host"; // 下方再细分
}

for (const s of missing) s.face = face(s);

// host 细分：C-ABI / worker 类 / 快照数据类 / 焦点输入分解 / 其余
const hostSplit = (s) => {
  const d = s.canon;
  if (/^_ghost_|^_pip_|^_ghost_ensure_nsapp/.test(s.name)) return "host-cabi";
  if (/Worker|worker/.test(d)) return "host-worker";
  if (/Snapshot|Collect|CopyA|FillAppInfo|BuildElement|StoreToken|ResolveKey|ResolveRef|AxBatchRead|ElementSnapshotToNapi|SnapshotBoundsToNapi/.test(d))
    return "host-snapshot";
  if (/Focus|SkyLight|Synthetic|MouseDownOutcome|Keycode|Modifier|KeyChord|MouseButton|PostKey|PostUnicode|GlobalDrag|ChordHalf|HoldKey|Queue|WaitFor|InputHold|BackgroundInput|ParseOptional|ParseWindowTarget|ParseInteger|OptionalSession|ResolvedInput|ResolvedNull|ResolvedBool/.test(d))
    return "host-focus-input";
  return "host-other";
};
for (const s of missing) if (s.face === "host") s.face2 = hostSplit(s);

const agg = {};
for (const s of missing) {
  const k = s.face === "host" ? s.face2 : s.face;
  agg[k] ??= { n: 0, bytes: 0 };
  agg[k].n++;
  agg[k].bytes += s.size;
}
console.log("\n-- faces (official-only) --");
for (const [k, v] of Object.entries(agg).sort((a, b) => b[1].n - a[1].n))
  console.log(`${k}: ${v.n} syms, ${v.bytes}B`);

writeFileSync(
  missingOut,
  missing
    .map((m) => `${m.face === "host" ? m.face2 : m.face}\t${m.size}\t0x${m.addr.toString(16)}\t${m.name}\t${m.canon}`)
    .join("\n") + "\n",
);
writeFileSync(
  extraOut,
  extra.map((m) => `${m.size}\t0x${m.addr.toString(16)}\t${m.name}\t${m.canon}`).join("\n") + "\n",
);
console.log(`written: ${missingOut} / ${extraOut}`);
