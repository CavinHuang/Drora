#!/usr/bin/env node
// 官方参照契约：把「从官方 4.0.0 二进制解析出的事实」落成可入库的 JSON，供 align-4.0.0 逐项比对。
// 背景：官方 x64 参照件在仓内（native/reverse/baseline/official-4.0.0-win-x64.node），官方 arm64 件不在
//（计划 v2.2 只要求登记其哈希）。没有二进制的环境（CI 的 arm64 交叉轨）要跑同一套比对，只能用从
// 该哈希钉死的官方件导出的事实——即本契约。
// 口径：
//   · 契约不是第二份真相：有官方二进制的环境每次运行都做「契约 ≡ 二进制」核对
//    （verifyContractAgainstBinary），不一致即门禁失败；
//   · 契约的信任锚是 source.sha256（与规格登记的官方参照哈希一致）与生成器的确定性；
//   · 只收逐项比对要用到的事实（机器类型、导出、节区名字与权限位、常规与延迟导入的逐 DLL 函数集、
//     具名 Worker、36 条 expects 的在场性、证书表身份），不收节大小——体积归因是 S2a 的独立口径。
// 用法：
//   生成：node check-win-pe-contract.mjs --official <官方 .node> --arch x64|arm64 --out <契约.json> [--force]
//   核对：node check-win-pe-contract.mjs --check <契约.json> --official <官方 .node>
import fs from "node:fs";
import path from "node:path";
import process from "node:process";

export const CONTRACT_SCHEMA = 1;
const ARCH_MACHINE = { x64: 0x8664, arm64: 0xaa64 };
const TOP_LEVEL_KEYS = [
  "arch",
  "authenticode",
  "delayImports",
  "expectsPresent",
  "exportDirSize",
  "exportInfo",
  "machine",
  "provenance",
  "regularImports",
  "schema",
  "sections",
  "source",
  "workers",
];
const AUTHENTICODE_STATUSES = ["valid", "invalid", "absent", "unsupported"];
// 契约与二进制做一致性核对时逐字段比对的「事实」；source / provenance 是出处，不是事实。
export const CONTRACT_FACT_FIELDS = [
  "machine",
  "exportDirSize",
  "exportInfo",
  "sections",
  "regularImports",
  "delayImports",
  "workers",
  "expectsPresent",
  "authenticode",
];

const hex32 = (value) => `0x${value.toString(16).padStart(8, "0")}`;
const parseHex32 = (value) => Number.parseInt(value, 16);
const sortedImports = (imports) =>
  Object.fromEntries(
    [...imports.entries()]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, entry]) => [key, { name: entry.name, funcs: [...entry.funcs].sort() }]),
  );

export function defaultContractPath(packageRoot, arch) {
  return path.join(packageRoot, "native/reverse/baseline", `official-4.0.0-win-${arch}.contract.json`);
}

// 从官方二进制的解析结果生成契约。sourceFile / provenance 用逻辑名，不写本机绝对路径。
export function buildContract(pe, { arch, sourceFile, provenance }) {
  return {
    schema: CONTRACT_SCHEMA,
    arch,
    source: { file: sourceFile, sha256: pe.sha256, size: pe.size },
    provenance,
    // 机器类型与权限位以十六进制字符串落盘（与 PE 头写法一致，便于人工审阅）；视图层再转回数值。
    machine: `0x${pe.machine.toString(16)}`,
    exportDirSize: pe.exportDirSize,
    exportInfo: {
      dllName: pe.exportInfo.dllName,
      exports: [...pe.exportInfo.exports],
      napiVersion: pe.exportInfo.napiVersion,
    },
    sections: pe.sections.map(({ name, characteristics }) => ({ name, characteristics: hex32(characteristics) })),
    regularImports: sortedImports(pe.regularImports),
    delayImports: sortedImports(pe.delayImports),
    workers: [...pe.workers].sort(),
    expectsPresent: [...pe.expectsPresent].sort(),
    authenticode: {
      status: pe.authenticode.status,
      digestAlgorithm: pe.authenticode.digestAlgorithm,
      // 解析结果给出的已是十六进制字符串，直接沿用——再转一次会得到「hex 的 hex」。
      declaredDigest: pe.authenticode.declaredDigest ?? null,
    },
  };
}

// 契约校验 fail-closed：键集合、类型、取值域逐项核对，任何一处不对都抛错。
// 一个被手工改坏或由旧版生成器写出的契约，不得带着半截事实进入比对。
export function validateContract(contract, { file = "" } = {}) {
  const where = file ? `（${file}）` : "";
  const fail = (why) => {
    throw new Error(`官方参照契约非法${where}：${why}`);
  };
  const isHex = (value, length) => typeof value === "string" && new RegExp(`^[0-9a-f]{${length}}$`, "u").test(value);
  if (!contract || typeof contract !== "object" || Array.isArray(contract)) fail("顶层必须是对象");
  const keys = Object.keys(contract).sort();
  if (keys.join(",") !== TOP_LEVEL_KEYS.join(",")) fail(`顶层键集合不符：${keys.join(",")}`);
  if (contract.schema !== CONTRACT_SCHEMA) fail(`schema=${contract.schema}，只支持 ${CONTRACT_SCHEMA}`);
  if (!(contract.arch in ARCH_MACHINE)) fail(`arch=${contract.arch}`);
  if (contract.machine !== `0x${ARCH_MACHINE[contract.arch].toString(16)}`) {
    fail(`machine=${contract.machine} 与 arch=${contract.arch} 不符`);
  }
  if (typeof contract.source?.file !== "string" || !contract.source.file) fail("source.file 非法");
  if (!isHex(contract.source?.sha256, 64)) fail("source.sha256 必须是 64 位小写十六进制");
  if (!Number.isSafeInteger(contract.source?.size) || contract.source.size <= 0) fail("source.size 非法");
  if (typeof contract.provenance !== "string" || !contract.provenance) fail("provenance 非法");
  if (!Number.isSafeInteger(contract.exportDirSize) || contract.exportDirSize <= 0) fail("exportDirSize 非法");
  const { dllName, exports, napiVersion } = contract.exportInfo ?? {};
  if (
    Object.keys(contract.exportInfo ?? {}).sort().join(",") !== "dllName,exports,napiVersion" ||
    typeof dllName !== "string" ||
    !Array.isArray(exports) ||
    !exports.every((e) => typeof e === "string" && e.length > 0) ||
    !Number.isInteger(napiVersion)
  ) {
    fail("exportInfo 非法");
  }
  if (!Array.isArray(contract.sections) || contract.sections.length === 0) fail("sections 非法");
  for (const section of contract.sections) {
    if (
      Object.keys(section).sort().join(",") !== "characteristics,name" ||
      typeof section.name !== "string" ||
      !/^\.[A-Za-z0-9_.]+$/u.test(section.name) ||
      !/^0x[0-9a-f]{8}$/u.test(section.characteristics)
    ) {
      fail(`节区条目非法：${JSON.stringify(section)}`);
    }
  }
  for (const table of ["regularImports", "delayImports"]) {
    const obj = contract[table];
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) fail(`${table} 非法`);
    for (const [key, entry] of Object.entries(obj)) {
      if (key !== key.toLowerCase() || !/\.dll$|^node\.exe$/u.test(key)) fail(`${table} 的 DLL 键非法：${key}`);
      if (
        Object.keys(entry ?? {}).sort().join(",") !== "funcs,name" ||
        typeof entry.name !== "string" ||
        !Array.isArray(entry.funcs) ||
        !entry.funcs.every((f) => typeof f === "string" && f.length > 0) ||
        new Set(entry.funcs).size !== entry.funcs.length
      ) {
        fail(`${table}.${key} 非法`);
      }
    }
  }
  for (const list of ["workers", "expectsPresent"]) {
    const value = contract[list];
    if (
      !Array.isArray(value) ||
      !value.every((s) => typeof s === "string" && s.length > 0) ||
      new Set(value).size !== value.length
    ) {
      fail(`${list} 非法`);
    }
  }
  const auth = contract.authenticode;
  if (
    Object.keys(auth ?? {}).sort().join(",") !== "declaredDigest,digestAlgorithm,status" ||
    !AUTHENTICODE_STATUSES.includes(auth?.status) ||
    !(auth.digestAlgorithm === null || typeof auth.digestAlgorithm === "string") ||
    !(auth.declaredDigest === null || isHex(auth.declaredDigest, 64) || isHex(auth.declaredDigest, 96))
  ) {
    fail("authenticode 非法");
  }
  return contract;
}

export function loadContract(file) {
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`官方参照契约读取失败（${file}）：${String(error?.message ?? error)}`);
  }
  return validateContract(parsed, { file });
}

// 「契约 ≡ 二进制」：用同一解析器从二进制重新生成一份契约，逐字段比对事实。
// sourceMatches 单独给出：二进制是否就是契约登记的那份官方件（sha256 与大小都相同）。
// 事实相同而哈希不同，说明参照件换成了另一版官方件——对 align-4.0.0 而言同样不可接受，由调用方分别判定。
export function verifyContractAgainstBinary(contract, pe) {
  const regenerated = buildContract(pe, {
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

// 把契约转成与 parsePe32Plus 结果同形的视图，使 evaluatePeBaseline / evaluateAlign400Checks
// 不必区分「参照是二进制还是契约」。
export function contractView(contract) {
  const toMap = (table) =>
    new Map(
      Object.entries(table).map(([key, entry]) => [key, { name: entry.name, funcs: new Set(entry.funcs) }]),
    );
  return {
    kind: "contract",
    filePath: null,
    sha256: contract.source.sha256,
    size: contract.source.size,
    machine: parseHex32(contract.machine),
    exportDirSize: contract.exportDirSize,
    exportInfo: contract.exportInfo,
    sections: contract.sections.map(({ name, characteristics }) => ({
      name,
      characteristics: parseHex32(characteristics),
    })),
    regularImports: toMap(contract.regularImports),
    delayImports: toMap(contract.delayImports),
    workers: new Set(contract.workers),
    expectsPresent: new Set(contract.expectsPresent),
    authenticode: {
      signed: contract.authenticode.status !== "absent",
      certSize: 0,
      status: contract.authenticode.status,
    },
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
  // 生成模式需要 --arch（契约的 arch 字段取自它）；核对模式的架构以契约自身为准。
  if (!opts.official || (!opts.check && !opts.arch)) {
    console.error(
      "用法: node check-win-pe-contract.mjs --official <官方 .node> --arch x64|arm64 --out <契约.json> [--force]\n" +
        "      node check-win-pe-contract.mjs --check <契约.json> --official <官方 .node>",
    );
    process.exit(2);
  }
  // 延迟导入：check-win-pe-baseline.mjs 反向依赖本模块，顶层互相 import 会成环。
  const { parsePe32Plus } = await import("./check-win-pe-baseline.mjs");
  const officialPath = path.resolve(opts.official);
  if (!fs.existsSync(officialPath)) {
    console.error(`官方参照文件不存在: ${officialPath}`);
    process.exit(2);
  }
  const pe = parsePe32Plus(officialPath);
  if (opts.check) {
    const contract = loadContract(path.resolve(opts.check));
    const verdict = verifyContractAgainstBinary(contract, pe);
    console.log(
      `official=${officialPath} sha256=${pe.sha256}\n` +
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
  const contract = buildContract(pe, {
    arch: opts.arch,
    sourceFile: `official-4.0.0-win-${opts.arch}.node`,
    provenance:
      "ZCode 4.0.0 Windows 安装包 resources/tools/cua-helper/build/Release/ax_native.node（由 check-win-pe-contract.mjs 从该二进制解析导出）",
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

const isEntry =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename);
if (isEntry) {
  main().catch((error) => {
    console.error(String(error?.message ?? error));
    process.exit(1);
  });
}
