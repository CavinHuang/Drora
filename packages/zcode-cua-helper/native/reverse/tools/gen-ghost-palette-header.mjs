#!/usr/bin/env node
// 从 data/ghost-shared-constants.json 生成只读 C++17 常量头 src/win/ghost_palette_generated.h，
// 保持 macOS 与 Windows Ghost 调色板/哈希常量单一事实源。
//
// 用法：
//   node packages/zcode-cua-helper/native/reverse/tools/gen-ghost-palette-header.mjs
//   node packages/zcode-cua-helper/native/reverse/tools/gen-ghost-palette-header.mjs --check

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const reverseDir = resolve(here, "..");
const sourcePath = resolve(reverseDir, "data/ghost-shared-constants.json");
const outputPath = resolve(reverseDir, "src/win/ghost_palette_generated.h");

function buildHeader(constants) {
  const { palette, fnv1a } = constants;
  if (
    !palette ||
    !Array.isArray(palette.rgb) ||
    !Array.isArray(palette.hex) ||
    palette.rgb.length !== palette.size ||
    palette.hex.length !== palette.size
  ) {
    throw new Error("ghost-shared-constants.json: palette schema invalid");
  }
  if (
    !fnv1a ||
    !Number.isInteger(fnv1a.offsetBasis) ||
    !Number.isInteger(fnv1a.prime)
  ) {
    throw new Error("ghost-shared-constants.json: fnv1a schema invalid");
  }

  const rgbLines = palette.rgb.map((rgb, idx) => {
    if (!Array.isArray(rgb) || rgb.length !== 3) {
      throw new Error(`ghost-shared-constants.json: palette.rgb[${idx}] invalid`);
    }
    const [r, g, b] = rgb;
    return `    {${r}, ${g}, ${b}},  // ${idx}: ${palette.hex[idx]}`;
  });
  const hexLines = palette.hex.map((hex) => `    ${JSON.stringify(hex)},`);

  return [
    "// 自动生成自 packages/zcode-cua-helper/native/reverse/data/ghost-shared-constants.json",
    "// 请勿手动编辑；修改源常量后运行：",
    "//   node packages/zcode-cua-helper/native/reverse/tools/gen-ghost-palette-header.mjs",
    "// 一致性门禁校验运行：",
    "//   node packages/zcode-cua-helper/native/reverse/tools/gen-ghost-palette-header.mjs --check",
    "",
    "#pragma once",
    "",
    "#include <array>",
    "#include <cstddef>",
    "#include <cstdint>",
    "",
    "namespace ax_win::ghost_palette {",
    "",
    "struct RgbColor {",
    "  uint8_t r;",
    "  uint8_t g;",
    "  uint8_t b;",
    "};",
    "",
    `inline constexpr std::size_t kPaletteSize = ${palette.size};`,
    "",
    "inline constexpr std::array<RgbColor, kPaletteSize> kPaletteRgb = {{",
    ...rgbLines,
    "}};",
    "",
    "inline constexpr std::array<const char*, kPaletteSize> kPaletteHex = {{",
    ...hexLines,
    "}};",
    "",
    `inline constexpr uint32_t kFnv1aOffsetBasis = ${fnv1a.offsetBasis}u;`,
    `inline constexpr uint32_t kFnv1aPrime = ${fnv1a.prime}u;`,
    "",
    "}  // namespace ax_win::ghost_palette",
    "",
  ].join("\n");
}

const checkMode = process.argv.includes("--check");
const constants = JSON.parse(readFileSync(sourcePath, "utf8"));
const expected = buildHeader(constants);

if (checkMode) {
  let actual;
  try {
    actual = readFileSync(outputPath, "utf8").replace(/\r\n/g, "\n");
  } catch (err) {
    console.error(`ghost_palette_generated.h 缺失：${outputPath} (${err.message})`);
    process.exit(1);
  }
  if (actual !== expected) {
    console.error(
      `ghost_palette_generated.h 与 data/ghost-shared-constants.json 不一致，请运行 gen-ghost-palette-header.mjs 重新生成。`,
    );
    process.exit(1);
  }
  console.log(
    `OK: ghost_palette_generated.h 与 ghost-shared-constants.json 一致 (${constants.palette.size} 色)`,
  );
  process.exit(0);
}

mkdirSync(dirname(outputPath), { recursive: true });
let prev = null;
try {
  prev = readFileSync(outputPath, "utf8").replace(/\r\n/g, "\n");
} catch {
  // 首次生成
}
if (prev !== expected) {
  writeFileSync(outputPath, expected, "utf8");
  console.log(`Generated ${outputPath} (${constants.palette.size} colors)`);
} else {
  console.log(`Up to date: ${outputPath}`);
}
