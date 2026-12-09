// oxlint-disable-file
// @ts-nocheck
// 还原自官方 4.2.0 引擎 bundle（packages/zcode-cua/src/broker/server/machoArchs.ts；仓内锚 upstream/zcode-cua-0.6.6.r1-4.2.0.index.js）：
// 由 tools/debundle-engine.mjs 机械反打包，逐声明对照见 tools/parity-engine-js.mjs（specs/cua-engine-alignment.md）。
// 声明名、参数名、局部名是官方原名；正文是无类型标注的 JavaScript（跳过类型检查：按别处猜出的类型标注检查官方
// 调用形状只会出假错，正确性由逐声明对照保证）。Drora 有意分歧（身份串、数据目录、DRORA_PATCHES）见该 spec §四.3。
import { open } from "node:fs/promises";
export const HEADER_READ_BYTES = 4096;
export const MH_MAGIC = 4277009102;
export const MH_MAGIC_64 = 4277009103;
export const FAT_MAGIC = 3405691582;
export const FAT_MAGIC_64 = 3405691583;
export const CPU_SUBTYPE_MASK = 4278190080;
export const ARCH_NAMES = /* @__PURE__ */ new Map([
    ["7:3", "i386"],
    ["16777223:3", "x86_64"],
    ["16777223:8", "x86_64h"],
    ["12:6", "armv6"],
    ["12:9", "armv7"],
    ["12:11", "armv7s"],
    ["12:12", "armv7k"],
    ["16777228:0", "arm64"],
    ["16777228:1", "arm64v8"],
    ["16777228:2", "arm64e"],
    // macOS 27 系统二进制新增的切片；otool 显示为 E.X1，lipo -archs 报 arm64e.x1。
    ["16777228:12", "arm64e.x1"],
    ["33554444:1", "arm64_32"]
]);
export function archName(cputype, cpusubtype) {
    const subtype = (cpusubtype & ~CPU_SUBTYPE_MASK) >>> 0;
    const known = ARCH_NAMES.get(`${cputype >>> 0}:${subtype}`);
    if (known)
        return known;
    return `unknown(0x${(cputype >>> 0).toString(16).padStart(8, "0")},0x${subtype.toString(16).padStart(8, "0")})`;
}
export function parseMachoArchNames(header) {
    if (header.length < 8) {
        throw new Error("not a Mach-O file: header shorter than 8 bytes");
    }
    const beMagic = header.readUInt32BE(0);
    const leMagic = header.readUInt32LE(0);
    const fatBigEndian = beMagic === FAT_MAGIC || beMagic === FAT_MAGIC_64;
    const fatLittleEndian = leMagic === FAT_MAGIC || leMagic === FAT_MAGIC_64;
    if (fatBigEndian || fatLittleEndian) {
        const magic = fatBigEndian ? beMagic : leMagic;
        const readU32 = (offset) => fatBigEndian ? header.readUInt32BE(offset) : header.readUInt32LE(offset);
        const count = readU32(4);
        const entrySize = magic === FAT_MAGIC_64 ? 32 : 20;
        const needed = 8 + count * entrySize;
        if (needed > header.length) {
            throw new Error(`not a Mach-O file: fat header declares ${count} slices (needs ${needed} bytes, have ${header.length})`);
        }
        const names = [];
        for (let index = 0; index < count; index += 1) {
            const at = 8 + index * entrySize;
            names.push(archName(readU32(at), readU32(at + 4)));
        }
        return names;
    }
    const thinBigEndian = beMagic === MH_MAGIC || beMagic === MH_MAGIC_64;
    const thinLittleEndian = leMagic === MH_MAGIC || leMagic === MH_MAGIC_64;
    if (thinBigEndian || thinLittleEndian) {
        if (header.length < 12) {
            throw new Error("not a Mach-O file: thin header truncated before cpusubtype");
        }
        const readU32 = (offset) => thinBigEndian ? header.readUInt32BE(offset) : header.readUInt32LE(offset);
        return [archName(readU32(4), readU32(8))];
    }
    throw new Error(`not a Mach-O file: unrecognized magic 0x${beMagic.toString(16).padStart(8, "0")}`);
}
export async function readMachoArchNames(executablePath) {
    const handle = await open(executablePath, "r");
    try {
        const buffer = Buffer.alloc(HEADER_READ_BYTES);
        const { bytesRead } = await handle.read(buffer, 0, HEADER_READ_BYTES, 0);
        return parseMachoArchNames(buffer.subarray(0, bytesRead));
    }
    finally {
        await handle.close();
    }
}
