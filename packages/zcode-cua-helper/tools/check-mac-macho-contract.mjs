#!/usr/bin/env node
// macOS 官方参照契约：与 check-win-pe-contract.mjs 同一口径——把「从官方 4.0.0 mac addon 解析出的事实」
// 落成可入库的 JSON。官方 mac addon 不在仓内（计划只要求登记其哈希），没有它的环境（CI 的 macOS 作业、
// 任何一台开发机）要与官方逐项比对，只能用从该哈希钉死的官方件导出的事实。
//   · 契约不是第二份真相：有官方二进制时每次运行都做「契约 ≡ 二进制」核对；
//   · 信任锚是 source.sha256（规格登记的官方参照哈希）与生成器的确定性；
//   · 只收逐项比对要用到的事实：dylib 强 / 弱 / 其它链接、外部定义符号、节的序列与权限位。
//     info（函数起始数、头标志）只登记、不比对——它们是 S3a 的独立口径。
// 用法：
//   生成：node check-mac-macho-contract.mjs --official <官方 .node> --arch arm64 --out <契约.json> [--force]
//   核对：node check-mac-macho-contract.mjs --check <契约.json> --official <官方 .node>
import fs from "node:fs";
import path from "node:path";
import process from "node:process";

export const CONTRACT_SCHEMA = 1;
const ARCH_CPUTYPE = { arm64: "0x0100000c", x64: "0x01000007" };
const TOP_LEVEL_KEYS = [
  "arch",
  "cputype",
  "exportedSymbols",
  "info",
  "otherDylibs",
  "platform",
  "provenance",
  "schema",
  "sections",
  "source",
  "strongDylibs",
  "weakDylibs",
];
// 一致性核对时逐字段比对的「事实」；source / provenance 是出处，info 只登记不比对。
export const CONTRACT_FACT_FIELDS = [
  "cputype",
  "strongDylibs",
  "weakDylibs",
  "otherDylibs",
  "exportedSymbols",
  "sections",
];
const hex32 = (value) => `0x${value.toString(16).padStart(8, "0")}`;
const parseHex = (value) => Number.parseInt(value, 16);
const sorted = (list) => [...list].sort();

export function defaultContractPath(packageRoot) {
  return path.join(packageRoot, "native/reverse/baseline", "official-4.0.0-mac.contract.json");
}

export function buildContract(macho, { arch, sourceFile, provenance }) {
  return {
    schema: CONTRACT_SCHEMA,
    platform: "macos",
    arch,
    source: { file: sourceFile, sha256: macho.sha256, size: macho.size },
    provenance,
    cputype: hex32(macho.cputype >>> 0),
    strongDylibs: sorted(macho.strongDylibs),
    weakDylibs: sorted(macho.weakDylibs),
    otherDylibs: sorted(macho.otherDylibs.map((d) => `${d.cmd} ${d.name}`)),
    exportedSymbols: sorted(macho.exportedSymbols),
    sections: macho.sections.map(({ segname, sectname, flags }) => ({ segname, sectname, flags: hex32(flags) })),
    info: { functionStartsCount: macho.functionStartsCount, headerFlags: hex32(macho.headerFlags) },
  };
}

// 契约校验 fail-closed：键集合、类型、取值域逐项核对，任何一处不对都抛错。
export function validateContract(contract, { file = "" } = {}) {
  const where = file ? `（${file}）` : "";
  const fail = (why) => {
    throw new Error(`macOS 官方参照契约非法${where}：${why}`);
  };
  const isHex = (value, length) => typeof value === "string" && new RegExp(`^[0-9a-f]{${length}}$`, "u").test(value);
  const isHex32 = (value) => typeof value === "string" && /^0x[0-9a-f]{8}$/u.test(value);
  const isStrings = (list) =>
    Array.isArray(list) && list.every((s) => typeof s === "string" && s.length > 0) && new Set(list).size === list.length;
  const isSorted = (list) => JSON.stringify(list) === JSON.stringify([...list].sort());
  if (!contract || typeof contract !== "object" || Array.isArray(contract)) fail("顶层必须是对象");
  const keys = Object.keys(contract).sort();
  if (keys.join(",") !== TOP_LEVEL_KEYS.join(",")) fail(`顶层键集合不符：${keys.join(",")}`);
  if (contract.schema !== CONTRACT_SCHEMA) fail(`schema=${contract.schema}，只支持 ${CONTRACT_SCHEMA}`);
  if (contract.platform !== "macos") fail(`platform=${contract.platform}`);
  if (!(contract.arch in ARCH_CPUTYPE)) fail(`arch=${contract.arch}`);
  if (contract.cputype !== ARCH_CPUTYPE[contract.arch]) fail(`cputype=${contract.cputype} 与 arch=${contract.arch} 不符`);
  if (typeof contract.source?.file !== "string" || !contract.source.file) fail("source.file 非法");
  if (!isHex(contract.source?.sha256, 64)) fail("source.sha256 必须是 64 位小写十六进制");
  if (!Number.isSafeInteger(contract.source?.size) || contract.source.size <= 0) fail("source.size 非法");
  if (typeof contract.provenance !== "string" || !contract.provenance) fail("provenance 非法");
  for (const field of ["strongDylibs", "weakDylibs", "otherDylibs", "exportedSymbols"]) {
    if (!isStrings(contract[field])) fail(`${field} 非法`);
    if (!isSorted(contract[field])) fail(`${field} 未排序`);
  }
  for (const entry of contract.otherDylibs) {
    if (!/^LC_[A-Z_]+ \S+$/u.test(entry)) fail(`otherDylibs 条目非法：${entry}`);
  }
  if (!Array.isArray(contract.sections) || contract.sections.length === 0) fail("sections 非法");
  for (const section of contract.sections) {
    if (
      Object.keys(section).sort().join(",") !== "flags,sectname,segname" ||
      typeof section.segname !== "string" ||
      !/^__[A-Z_]+$/u.test(section.segname) ||
      typeof section.sectname !== "string" ||
      !/^[A-Za-z0-9_]+$/u.test(section.sectname) ||
      !isHex32(section.flags)
    ) {
      fail(`节区条目非法：${JSON.stringify(section)}`);
    }
  }
  const info = contract.info;
  if (
    Object.keys(info ?? {}).sort().join(",") !== "functionStartsCount,headerFlags" ||
    !Number.isSafeInteger(info.functionStartsCount) ||
    info.functionStartsCount <= 0 ||
    !isHex32(info.headerFlags)
  ) {
    fail("info 非法");
  }
  return contract;
}

export function loadContract(file) {
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`macOS 官方参照契约读取失败（${file}）：${String(error?.message ?? error)}`);
  }
  return validateContract(parsed, { file });
}

// 「契约 ≡ 二进制」：用同一解析器从二进制重新生成一份契约，逐字段比对事实；sourceMatches 单独给出。
export function verifyContractAgainstBinary(contract, macho) {
  const regenerated = buildContract(macho, {
    arch: contract.arch,
    sourceFile: contract.source.file,
    provenance: contract.provenance,
  });
  const differences = CONTRACT_FACT_FIELDS.filter(
    (field) => JSON.stringify(regenerated[field]) !== JSON.stringify(contract[field]),
  );
  const sourceMatches =
    regenerated.source.sha256 === contract.source.sha256 && regenerated.source.size === contract.source.size;
  return { ok: differences.length === 0, differences, sourceMatches };
}

// 把契约转成与 parseMachO64 结果同形的视图（只含比对会读到的字段）。
export function contractView(contract) {
  return {
    kind: "contract",
    filePath: null,
    sha256: contract.source.sha256,
    size: contract.source.size,
    cputype: parseHex(contract.cputype),
    arch: contract.arch,
    headerFlags: parseHex(contract.info.headerFlags),
    strongDylibs: [...contract.strongDylibs],
    weakDylibs: [...contract.weakDylibs],
    otherDylibs: contract.otherDylibs.map((entry) => {
      const at = entry.indexOf(" ");
      return { cmd: entry.slice(0, at), name: entry.slice(at + 1) };
    }),
    sections: contract.sections.map((s) => ({ ...s, flags: parseHex(s.flags) })),
    textNonZero: true,
    exportedSymbols: [...contract.exportedSymbols],
    functionStartsCount: contract.info.functionStartsCount,
  };
}

export function serializeContract(contract) {
  return `${JSON.stringify(contract, null, 2)}\n`;
}

function parseArgs(argv) {
  const opts = { official: undefined, arch: undefined, out: undefined, check: undefined, force: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const value = (name) => {
      const v = argv[i + 1];
      if (v === undefined || v.startsWith("--")) throw new Error(`参数 ${name} 缺少取值`);
      i += 1;
      return v;
    };
    if (arg === "--official") opts.official = value(arg);
    else if (arg === "--arch") opts.arch = value(arg);
    else if (arg === "--out") opts.out = value(arg);
    else if (arg === "--check") opts.check = value(arg);
    else if (arg === "--force") opts.force = true;
    else throw new Error(`未知参数: ${arg}`);
  }
  return opts;
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(String(error?.message ?? error));
    process.exit(2);
  }
  if (!opts.official || (!opts.check && !opts.arch)) {
    console.error(
      "用法: node check-mac-macho-contract.mjs --official <官方 .node> --arch arm64 --out <契约.json> [--force]\n" +
        "      node check-mac-macho-contract.mjs --check <契约.json> --official <官方 .node>",
    );
    process.exit(2);
  }
  // check-mac-macho-baseline.mjs 反向依赖本模块，顶层互相 import 会成环。
  const { parseMachO64 } = await import("./check-mac-macho-baseline.mjs");
  const officialPath = path.resolve(opts.official);
  if (!fs.existsSync(officialPath)) {
    console.error(`官方参照文件不存在: ${officialPath}`);
    process.exit(2);
  }
  const macho = parseMachO64(officialPath);
  if (opts.check) {
    const contract = loadContract(path.resolve(opts.check));
    const verdict = verifyContractAgainstBinary(contract, macho);
    console.log(
      `official=${officialPath} sha256=${macho.sha256}\n` +
        `contract=${path.resolve(opts.check)} source=${contract.source.sha256}\n` +
        `factsEqual=${verdict.ok}${verdict.differences.length ? ` differences=${verdict.differences.join(",")}` : ""}\n` +
        `sourceMatches=${verdict.sourceMatches}`,
    );
    process.exit(verdict.ok && verdict.sourceMatches ? 0 : 1);
  }
  if (!opts.out) {
    console.error("生成契约需要 --out <契约.json>");
    process.exit(2);
  }
  const contract = buildContract(macho, {
    arch: opts.arch,
    sourceFile: "official-4.0.0-mac.node",
    provenance:
      "ZCode 4.0.0 macOS Helper（ZCode Computer Use.app）Contents/Resources/ax_native.node（由 check-mac-macho-contract.mjs 从该二进制解析导出）",
  });
  validateContract(contract);
  const out = path.resolve(opts.out);
  try {
    fs.writeFileSync(out, serializeContract(contract), { flag: opts.force ? "w" : "wx" });
  } catch (error) {
    console.error(`契约写入失败 ${out}（已存在时不覆盖；确需重生成加 --force）：${String(error?.message ?? error)}`);
    process.exit(1);
  }
  console.log(`contract written: ${out} (arch=${opts.arch}, source sha256=${contract.source.sha256})`);
}

const isEntry = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename);
if (isEntry) {
  main().catch((error) => {
    console.error(String(error?.message ?? error));
    process.exit(1);
  });
}
