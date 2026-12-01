// 自动生成自 packages/zcode-cua-helper/native/reverse/data/ghost-shared-constants.json
// 请勿手动编辑；修改源常量后运行：
//   node packages/zcode-cua-helper/native/reverse/tools/gen-ghost-palette-header.mjs
// 一致性门禁校验运行：
//   node packages/zcode-cua-helper/native/reverse/tools/gen-ghost-palette-header.mjs --check

#pragma once

#include <array>
#include <cstddef>
#include <cstdint>

namespace ax_win::ghost_palette {

struct RgbColor {
  uint8_t r;
  uint8_t g;
  uint8_t b;
};

inline constexpr std::size_t kPaletteSize = 11;

inline constexpr std::array<RgbColor, kPaletteSize> kPaletteRgb = {{
    {255, 228, 133},  // 0: #FFE485
    {246, 152, 219},  // 1: #F698DB
    {205, 222, 130},  // 2: #CDDE82
    {255, 211, 228},  // 3: #FFD3E4
    {146, 209, 255},  // 4: #92D1FF
    {255, 208, 88},  // 5: #FFD058
    {175, 223, 238},  // 6: #AFDFEE
    {255, 189, 180},  // 7: #FFBDB4
    {247, 41, 103},  // 8: #F72967
    {70, 198, 215},  // 9: #46C6D7
    {188, 172, 221},  // 10: #BCACDD
}};

inline constexpr std::array<const char*, kPaletteSize> kPaletteHex = {{
    "#FFE485",
    "#F698DB",
    "#CDDE82",
    "#FFD3E4",
    "#92D1FF",
    "#FFD058",
    "#AFDFEE",
    "#FFBDB4",
    "#F72967",
    "#46C6D7",
    "#BCACDD",
}};

inline constexpr uint32_t kFnv1aOffsetBasis = 2166136261u;
inline constexpr uint32_t kFnv1aPrime = 16777619u;

}  // namespace ax_win::ghost_palette
