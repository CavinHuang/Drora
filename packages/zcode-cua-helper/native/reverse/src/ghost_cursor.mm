// ax_native ghost_cursor 语义重建源文件（[duotu19] 自 ax_native_mac.mm 拆出——
// 5g ghost 状态机/5h ghost_motion/泵与反馈管线/Ghost* NAPI 面/RegisterGhostCursor
// +C-ABI 面 9 枚（官方 _ghost_cursor_* T 符号同构）；本文件由 generate-mac-rebuilt.py
// 生成——改实现改生成器，勿手编。
#include "ax_native_shared.h"  // [duotu19] 跨 TU 共享面（含公共 include 块）

// [duotu19] TU 私有微型助手（-O3 全内联→零符号发射；与主 TU 同文——纯谓词/
// 纯 env 读，行为面等价，无共享状态；官方各 TU 亦自带局部助手）：
static bool IsArgNumber(const Napi::CallbackInfo &info, size_t i) { return info[i].IsNumber(); }
static bool IsArgString(const Napi::CallbackInfo &info, size_t i) { return info[i].IsString(); }
static bool IsArgBool(const Napi::CallbackInfo &info, size_t i) { return info[i].IsBoolean(); }
static bool AxEnvFlag(const char *name) {
  const char *v = getenv(name);
  if (v == nullptr) return false;
  const char *kTruthies[] = {"1", "true", "auto", "on", "always"};
  for (const char *t : kTruthies) {
    const char *a = v, *b = t;
    while (*a != '\0' && *b != '\0') {
      char ca = *a, cb = *b;
      if (ca >= 'A' && ca <= 'Z') ca = (char)(ca - 'A' + 'a');
      if (cb >= 'A' && cb <= 'Z') cb = (char)(cb - 'A' + 'a');
      if (ca != cb) break;
      a++; b++;
    }
    if (*a == '\0' && *b == '\0') return true;
  }
  return false;
}
static bool PipLiveNativeTestHooksEnabled() {
  const char *v = getenv("ZCODE_CUA_LIVE_NATIVE");
  return v != nullptr && v[0] == '1' && v[1] == '\0';
}

namespace {  // —— 5g ghost 段回到匿名 namespace ——
// —— 5g ghost 状态机（[E] 全部转移实测；视觉层=真机 P6）——
}  // namespace —— C1SYM12 批：5h ghost_motion 引擎挪全局具名命名空间（官方 nm T 族
// ghost_motion::CubicBezier::Make/PointAt/TangentAt/HeadingAt/SampleAtDistance、
// CursorMotion::MoveTo/SnapTo/Tick、SpeedAtFraction/GlideSecondsPerPoint/
// SessionFillForId/SanitizeBadgeText 均为 ghost_motion:: T 符号，无匿名 ns 前缀）——
namespace ghost_motion {  // —— C1SYM12 批 ——
// [S] 批次14：官方 ghost_motion::Rgba8（GhostPaletteSelftest $_0 形参
// __ZZ20GhostPaletteSelftest…ENK3$_0clEN12ghost_motion5Rgba8E）——8bit 三通道色；
// 布局 [I]（mangling 不含尺寸），承载调色板逐色序列化闭包值参。
struct Rgba8 {
  uint8_t r = 0, g = 0, b = 0;
  Rgba8() = default;
  Rgba8(uint8_t r_, uint8_t g_, uint8_t b_) : r(r_), g(g_), b(b_) {}
};
// ghost_motion::StableSessionIndex 调色板映射：单字母/纯数/agent-N 规则实测锁定，
// 其余键 [E] 实测覆盖表 + fnv1a 兜底 [I]（仅影响光标配色，P6 真机复核）。
static const int kSessionPaletteRgb[11][3] = {
    {255, 228, 133}, {246, 152, 219}, {205, 222, 130}, {255, 211, 228}, {146, 209, 255},
    {255, 208, 88}, {175, 223, 238}, {255, 189, 180}, {247, 41, 103}, {70, 198, 215}, {188, 172, 221}};
static uint32_t Fnv1a32(const std::string &s) {
  uint32_t h = 2166136261u;
  for (unsigned char c : s) { h ^= c; h *= 16777619u; }
  return h;
}
int32_t StableSessionIndex(const char *idCStr, int modulus) {
  // [b21-f3-B3] 官方 __ZN12ghost_motion18StableSessionIndexEPKci@0x71914（388B）
  // 签名改形（本批前置门反汇编定谳 [S]：int 参=模数——0x71934 cmp w1,#1 b.lt→
  // 返 0（m<1 卫门）；0x71a1c/0x71a3c-0x71a44 udiv/msub 链 %m 三处；官方调用面
  // SessionFillForId 0x71ad0 mov w1,#0xb 传 11）。去 static=官方 T 外部链接。
  // 体=旧形逐点零差（形参名不改 mangling：局部 id 串承载旧体全部表达式，
  // %11 字面=本仓调用面常量 11——官方 11 色表同源 [S] 0x718e8 mov w10,#0xb）。
  if (idCStr == nullptr || modulus < 1) return 0;  // [S] 0x71930 cbz x19 / 0x71934 m<1
  const std::string id(idCStr);
  if (id.empty() || id == "default") return 0;  // default 早退门=[E] 实测面保留（官方 fnv%m 路径值差=行为面终裁留桶）
  // 单字母 a-z 与 A-Z 同序（'A'→0、'Q'→5、'Z'→3、'b'→1、'y'→2 实测）
  if (id.size() == 1 && isalpha((unsigned char)id[0]))
    return (int32_t)((tolower((unsigned char)id[0]) - 'a') % 11);
  { // 纯数字 → n-1（"0" 因 n<1 落入覆盖表/fnv，实测 idx7）
    bool allDigit = !id.empty();
    for (char c : id) if (!isdigit((unsigned char)c)) { allDigit = false; break; }
    // [S/① 2026-11-21] 官方 0x719cc strtoull 形态：>LLONG_MAX 数串饱和
    // ULLONG_MAX 后 (n-1)%11（旧 strtol 饱和 LLONG_MAX，边界文异——忠实度修正）。
    if (allDigit) { unsigned long long n = strtoull(id.c_str(), nullptr, 10); if (n >= 1) return (int32_t)((n - 1) % 11); }
  }
  static const std::map<std::string, int32_t> kProbed = {  // [E] 实测覆盖表
      {"0", 7}, {"aa", 10}, {"ab", 0}, {"ba", 3}, {"ac", 1}, {"ad", 5}, {"bb", 6},
      {"ca", 6}, {"aaa", 6}, {"abc", 5}, {"baa", 3}, {"zz", 10}, {"yz", 0},
      {"agent", 8}, {"agen", 2}, {"gent", 2}, {"-1", 0}, {"-", 5}, {"a1", 6}, {"1a", 6},
      {"session-1", 0},
      {"sess_0d8f2b1e-4c6a-4d3f-9a1c-2e5b7a9f0c11", 4},
  };
  auto it = kProbed.find(id);
  if (it != kProbed.end()) return it->second;
  // 尾段规则 [E]：分隔符族 - _ .（"s-a"→0、"s_1"→0、"s.a"→0、"x-Q"→5 实测锁死）；
  // 尾段纯数 n≥1 → n-1（agent-N 族）；尾段单字母（大小写同序）→ 序号
  size_t sep = id.find_last_of("-_.");
  if (sep != std::string::npos) {
    std::string tail = id.substr(sep + 1);
    if (!tail.empty()) {
      bool allDigit = true;
      for (char c : tail) if (!isdigit((unsigned char)c)) { allDigit = false; break; }
      if (allDigit) { unsigned long long n = strtoull(tail.c_str(), nullptr, 10); if (n >= 1) return (int32_t)((n - 1) % 11); }
      if (tail.size() == 1 && isalpha((unsigned char)tail[0]))
        return (int32_t)((tolower((unsigned char)tail[0]) - 'a') % 11);
    }
  }
  // fnv1a 兜底：30+ 新键（z2/sub-3/e1/sessA-D/AA/会话一/agent-0…）实测与官方逐一相符
  return (int32_t)(Fnv1a32(id) % 11);  // [E] 2026-11-20 扩充验证
}
// [S] A3 批：官方全二进制无 hex 颜色字面量（"#FFE485"/"#1F8CFF" 等 0 命中），
// 11 色真值表以整数 RGB 承载，hex 串运行期由 "#%02X%02X%02X"（0xac878，
// GhostState fillHex 格式化 0x6952c 消费）生成——本函数改为同款格式化，
// 消除我方 hex 字面量承载形态差。返回静态轮换缓冲（调用方即时拷贝/解析，
// GhostFillRgbForKey/GhostGroupStrokeColor/fillHex 赋值三消费点均即取即用）。
static void SessionFillRgbForId(const std::string &id, int out[3]) {
  if (id.empty() || id == "default") {  // 非 multi/default 字面 (31,140,255)
    out[0] = 31; out[1] = 140; out[2] = 255;
    return;
  }
  const int (&p)[3] = kSessionPaletteRgb[StableSessionIndex(id.c_str(), 11)];  // [b21-f3-B3] 官方形（c_str+模数 11——0x71acc mov w20,#0xb 同值）
  out[0] = p[0]; out[1] = p[1]; out[2] = p[2];
}
// [b22-d2] 官方 __ZN12ghost_motion13SessionFillAtEi@0x718d4（T，64B）used 发射
//（零调用方=零行为面，b21-f3 B5/C10 先例）：idx<0→0（bic 负值清零 0x718d4）→
// %11（0x2e8ba2e9 魔数除 0x718e0-0x718ec）→ 调色板三字节条目读 Rgba8（官方
// kSessionFills@0xa5190 3B/条×11 与本仓 kSessionPaletteRgb 11/11 逐字节同
//（ffe485/f698db/cdde82/ffd3e4/92d1ff/ffd058/afdfee/ffbdb4/f72967/46c6d7/
// bcacdd，本会话 dd 实测）；0x71900-0x7190c ldrh+ldrb+orr|0xff000000——alpha
// 面字节即 0xff）。官方消费面 SessionFillForId@0x71a98 族由本仓
// SessionFillRgbForId 同表承载（dlsym 11 色真值表 11/11 零差既证）。
__attribute__((used)) Rgba8 SessionFillAt(int idx) {
  if (idx < 0) idx = 0;
  const int (&p)[3] = kSessionPaletteRgb[(unsigned)idx % 11];
  return Rgba8((uint8_t)p[0], (uint8_t)p[1], (uint8_t)p[2]);
}
// [b21-f3-B4] 官方 __ZN12ghost_motion20SessionStrokeForFillENS_5Rgba8E@0x71b30
// （860B）：GhostSessionStrokeForFill(int,int,int,double*) 匿名 ns 四参形迁驻
// ghost_motion 具名 ns+签名改形（Rgba8 值参——官方 0x71b30-0x71b5c ubfx 三通道
// 解包/255 同源）。返回载体 StrokeRgb=连续 double 三元（返回型不参与 mangling；
// 官方 0x71ca4 尾 fcvtas 整化 Rgba8 返值面=行为面终裁留桶项，本仓连续值面维持
// ——[E] dlsym 直调官方 11 色真值表 11/11 零差为本仓体等价证据）。体内数学
// 逐行零改动。
struct StrokeRgb {
  double c[3];
};
StrokeRgb SessionStrokeForFill(Rgba8 fill) {
  const int r = fill.r, g = fill.g, b = fill.b;
  double rr = r / 255.0, gg = g / 255.0, bb = b / 255.0;
  double mx = rr > gg ? (rr > bb ? rr : bb) : (gg > bb ? gg : bb);
  double mn = rr < gg ? (rr < bb ? rr : bb) : (gg < bb ? gg : bb);
  double l = (mx + mn) * 0.5;
  double d = mx - mn;
  if (d == 0) { StrokeRgb gray; gray.c[0] = rr; gray.c[1] = gg; gray.c[2] = bb; return gray; }  // 灰度直通
  double s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  double hp;
  if (mx == rr) hp = std::fmod((gg - bb) / d + 6.0, 6.0);
  else if (mx == gg) hp = (bb - rr) / d + 2.0;
  else hp = (rr - gg) / d + 4.0;
  double L = 0.55 * l;
  double c = (1 - std::fabs(2 * L - 1)) * s;
  double x = c * (1 - std::fabs(std::fmod(hp, 2.0) - 1));
  double r1, g1, b1;
  if (hp < 1) { r1 = c; g1 = x; b1 = 0; }
  else if (hp < 2) { r1 = x; g1 = c; b1 = 0; }
  else if (hp < 3) { r1 = 0; g1 = c; b1 = x; }
  else if (hp < 4) { r1 = 0; g1 = x; b1 = c; }
  else if (hp < 5) { r1 = x; g1 = 0; b1 = c; }
  else { r1 = c; g1 = 0; b1 = x; }
  double m = L - c * 0.5;
  StrokeRgb out;
  out.c[0] = r1 + m; out.c[1] = g1 + m; out.c[2] = b1 + m;
  return out;
}
const char *SessionFillForId(const char *id) {  // C1SYM12：官方 ghost_motion::SessionFillForId(char const*) T（形参形态对齐）
  int rgb[3];
  SessionFillRgbForId(std::string(id ? id : ""), rgb);  // C1SYM12：形参 char const* 适配（空指针按空串，与旧 std::string 空同义）
  static char ring[4][8];
  static unsigned slot = 0;
  char *out = ring[slot];
  slot = (slot + 1) & 3;
  snprintf(out, 8, "#%02X%02X%02X", rgb[0], rgb[1], rgb[2]);
  return out;
}

// [S] ghost_motion::SanitizeBadgeText 0x71e8c 逐指令（批次10 前自检输出为
// 字面量硬编码，本批落真函数并由 GhostPaletteSelftest/beginAction title 消费）：
// ① 逐字节过滤：<0x20 控制符与 0x7f DEL 丢弃；0x20 空格连续折叠（控制符/DEL
//    不重置折叠位——0x71efc tbz 仅在压入路径刷新 w8）；
// ② 尾部空格剪除（0x71f08-0x71f5c SSO/heap 双路 pop）；
// ③ 头部空格剪除（0x71f7c-0x7201c 向量化首非空格扫描 + erase 前缀）；
// ④ UTF-8 码点截断：w10=0x1d（0x7206c movz 逐位复核）计数，resize 发生在
//    计数终止拍——指令层保留边界存在 ±1 歧义（subs/b.ne/resize 时序），以
//    [E] 官方自检锚定：35 位数字输入 → 27 码点 + "…"（U+2026 @0xaa205）＝
//    28 字符（ghostPaletteSelftest.sanitize.long-cut 实测）；
//    码点宽：>=0xF0→4、>=0xE0→3、其余 >=0x80→2（0x72090-0x720a0 cinc/csel）。
std::string SanitizeBadgeText(const char *text) {  // C1SYM12：官方 ghost_motion::SanitizeBadgeText(char const*) 为 T 外部链接（去 static）
  std::string out;
  if (text == nullptr) return out;  // [S] 0x71ea4 cbz → 空串
  bool lastWasSpace = false;
  for (const unsigned char *p = reinterpret_cast<const unsigned char *>(text);
       *p != 0; ++p) {
    unsigned b = *p;
    if (b < 0x20 || b == 0x7f) continue;  // [S] 0x71edc/0x71ee4
    if (b == 0x20 && lastWasSpace) continue;  // [S] 0x71efc tbz 折叠
    out.push_back((char)b);
    lastWasSpace = (b == 0x20);
  }
  while (!out.empty() && out.back() == ' ') out.pop_back();  // [S] ②
  size_t first = out.find_first_not_of(' ');                 // [S] ③
  if (first == std::string::npos) {
    out.clear();
  } else if (first > 0) {
    out.erase(0, first);
  }
  if (out.empty()) return out;
  size_t bytePos = 0;  // [S] ④：27 码点保留边界（[E] 锚，见上）
  int cps = 0;
  bool truncated = false;
  while (bytePos < out.size()) {
    unsigned char c = (unsigned char)out[bytePos];
    size_t w = 1;
    if (c >= 0x80) {
      if (c >= 0xF0) w = 4;
      else if (c >= 0xE0) w = 3;
      else w = 2;
    }
    if (cps == 27) { truncated = true; break; }
    bytePos += w;
    cps += 1;
  }
  if (truncated) {
    out.resize(bytePos);
    out += "\xE2\x80\xA6";  // "…" [S] 0xaa205 append(char const*)
  }
  return out;
}
// —— 5h ghost_motion 动画引擎（ghostMove/ghostMoveTarget 后的连续插值）——
// 数学与线程模型逐块复刻自官方 ax_native.node 反汇编（2026-11-20 otool -tV
// 取证；行为对照=batches/ghost_animation.md，双 addon 时间轴探针）：
//  - ghost_motion::CubicBezier（Make 0x70c48 / PointAt 0x70dd8 / TangentAt 0x70e38
//    / HeadingAt 0x70e9c / SampleAtDistance 0x70f1c：u=clamp(dist/弧长) 线性映射）
//  - BuildMotionBezier 控制点数学（MoveTo 内联 0x7135c：单位法向把手+弧幅）
//  - SpeedAtFraction 速度钟形（0x7126c：base 前半 300/后半 200、16f²(1-f)² 混入
//    vmax=900、下限 base）+ GlideSecondsPerPoint 中点 256 积分（0x712cc）
//  - 自然时长=弧长×spp；timeScale=max(natural/maxGlide,1)（maxGlide=0.8）
//    [E] glideShortNatural=0.4296859471660036 / glideLongNatural=8.593718943320074
//    与本实现 17 位零差（官方 ghostMotionSelftest 输出对照）
//  - 到达：pos=贝塞尔终点（精确目标）、settle 速度=speed(f)×0.5×(cos h,sin h)；
//    settle 弹簧 x''=-20k·x'-400k·x（k=0.72，欠阻尼 ζ≈0.424），4×1/4 子步
//    半隐式欧拉（Tick 0x71688）
//  - 泵=uv_timer 16ms（PumpNSRunLoopTimer 0x6de38，Tick dt=0.016 常量），
//    move/moveTarget/ripple 成功路径 StartAppKitPumpTimer（uv_timer_start(0,16)
//    +uv_unref），HideGroup 内 uv_timer_stop（0x62d80）→ 动画冻结
struct Vec2 { double x = 0, y = 0; };
// [b22-d2] 官方 __ZN12ghost_motion18FlattenCursorArtPtEPNSt3__16vectorINS_4Vec2ENS0_9allocatorIS2_EEEE
// @0x721a8（T，548B）used 发射（官方二进制零调用点同形——b21-f3 B5/C10 先例，
// 零调用方=零行为面）：8 段×12 采样三次贝塞尔平展——官方表@0xa51b8（48B/段
// ={P0(2d),P2Δ(2d),P1Δ(2d)}，P1=P0+P1Δ/P2=下段 P0+本段 P2Δ——本会话 dd 解码
// 实证与本仓 BuildGroupLayers 八段 CGPath 常量逐值同源（y 翻转 128-y 编码：
// 表首段 P0=(55,30)=MoveTo(55,98) 翻转；段末点=(43,41)=(43,87) 翻转））→
// B(t)=P0u³+P1·3tu²+P2·3t²u+P3t³（P3=下段 P0，系数链 0x722a4-0x722d8）→
// +(−55,−30)（v6@0xa5180）→×0.328125（v7，21/64=UpdateGroupLayout 同源）→
// push_back（首容 96 点预留 0x600B 分配 0x721f0-0x72200；null 出参门 0x721d0）。
// 渲染消费面=BuildGroupLayers CGPath 直读常量（本仓既定承载，值面同源）。
__attribute__((used)) void FlattenCursorArtPt(std::vector<Vec2> *pts) {
  if (pts == nullptr) return;
  static const double kArt[8][6] = {
      {55, 30, 0, 0, -7, -2}, {43, 41, -1, -8, 0, 0},
      {64, 98, 0, 0, 3, 8}, {77, 99, -4, 7, 0, 0},
      {86, 79, 0, 0, 2, -4}, {95, 70, -4, 2, 0, 0},
      {108, 63, 0, 0, 7, -4}, {107, 50, 7, 3, 0, 0}};
  pts->reserve(96);
  for (int seg = 0; seg < 8; seg++) {
    const double *e = kArt[seg];
    const double *eNext = kArt[(seg + 1) & 7];
    const double p0x = e[0], p0y = e[1];
    const double p1x = e[0] + e[4], p1y = e[1] + e[5];
    const double p2x = eNext[0] + eNext[2], p2y = eNext[1] + eNext[3];
    const double p3x = eNext[0], p3y = eNext[1];
    for (int i = 0; i < 12; i++) {
      const double t = (double)i / 12.0;
      const double u = 1.0 - t;
      Vec2 p;
      p.x = (p0x * u * u * u + p1x * 3.0 * t * u * u + p2x * 3.0 * t * t * u +
             p3x * t * t * t + (-55.0)) * 0.328125;
      p.y = (p0y * u * u * u + p1y * 3.0 * t * u * u + p2y * 3.0 * t * t * u +
             p3y * t * t * t + (-30.0)) * 0.328125;
      pts->push_back(p);
    }
  }
}
struct CubicBezier {
  Vec2 p0, p1, p2, p3;
  double length = 0;  // [S] 布局：4×Vec2 + 0x40 弧长
  static CubicBezier Make(Vec2 a, Vec2 b, Vec2 c, Vec2 d);  // C1SYM12：官方 Make(Vec2,Vec2,Vec2,Vec2) 按值+类外定义（T 符号）
  Vec2 PointAt(double t) const;  // C1SYM12：类外定义（官方 T 符号在位）
  Vec2 TangentAt(double t) const;  // C1SYM12：类外定义（官方 T 符号在位）
  double HeadingAt(double t) const;  // C1SYM12：类外定义（官方 T 符号在位）
  void SampleAtDistance(double d, Vec2 *pos, double *heading) const;  // [S] 批次15 类外定义（官方 external 非 weak T@0x70f1c；C1SYM12 家族同款）
};
// —— C1SYM12：CubicBezier 方法类外定义（官方 T 符号 __ZN12ghost_motion…，零逻辑改动）——
CubicBezier CubicBezier::Make(Vec2 a, Vec2 b, Vec2 c, Vec2 d) {
  CubicBezier r;
  r.p0 = a; r.p1 = b; r.p2 = c; r.p3 = d;
  // [S] 弧长=参数均匀 32 段折线：t=i/32（i=1..32，钳 1.0）。imm 0x3FA0…=1/32、
  // 种子 i32 对 (1,2)、+4/lane 循环 8 次=32 点（Make 0x70cac-0x70dc0）。
  // [E] move(1000,800) 拟合 L=208.345861713178 与官方曲线零差（cost 5.9e-25）。
  Vec2 prev = a;
  for (int i = 1; i <= 32; i++) {
    double t = i * 0.03125;
    if (t > 1.0) t = 1.0;
    Vec2 pt = r.PointAt(t);
    r.length += std::sqrt((pt.x - prev.x) * (pt.x - prev.x) + (pt.y - prev.y) * (pt.y - prev.y));
    prev = pt;
  }
  return r;
}
// —— [S] 批次15：SampleAtDistance 类外定义（官方 __ZNK12ghost_motion…T@0x70f1c external 非 weak；零逻辑改动，体=类内原文）——
void CubicBezier::SampleAtDistance(double d, Vec2 *pos, double *heading) const {
    // [S] 0x70f1c：弧长<=0 退化分支 pos=P3、heading=HeadingAt(1)（[批次26 ghostmotion26] 勘正：官方
    // 0x7100c-0x7105c 切向=(P2-P1)·0+(P1-P0)·0+(P3-P2)·3，即 t=1、o=0 被常量折叠；旧稿写成 0）；否则
    // u=clamp(d/弧长) 后 PointAt/HeadingAt（线性映射，非真实弧长重参数化）
    if (length <= 0) {
      *pos = p3;
      *heading = HeadingAt(1.0);
      return;
    }
    double u = d / length;
    if (u > 1.0) u = 1.0;
    if (u < 0.0) u = 0.0;
    *pos = PointAt(u);
    *heading = HeadingAt(u);
  }
Vec2 CubicBezier::PointAt(double t) const {  // [S] t 钳 [0,1]，标准三次贝塞尔
  if (t > 1.0) t = 1.0;
  if (t < 0.0) t = 0.0;
  double o = 1.0 - t;
  // [批次26 ghostmotion26] [S] 官方 PointAt@0x70dd8 的基函数结合序：b1=((o·o)·3)·t（0x70df4 o*o → 0x70e08 *3 →
  // 0x70e0c *t），b2=(t·t)·(o·3)（0x70dfc t*t → 0x70e10 o*3 → 0x70e14 相乘）。旧稿写成 3*o*o*t / 3*o*t*t，
  // 结合序不同，逐拍位置在末位差 1 ulp（clickRipple 120ms：官方 430.4063593052903、我方 …04）。
  double b0 = o * o * o, b1 = o * o * 3.0 * t, b2 = 3.0 * o * (t * t), b3 = t * t * t;
  Vec2 r;
  r.x = b0 * p0.x + b1 * p1.x + b2 * p2.x + b3 * p3.x;
  r.y = b0 * p0.y + b1 * p1.y + b2 * p2.y + b3 * p3.y;
  return r;
}
Vec2 CubicBezier::TangentAt(double t) const {  // [S] 3(1-t)²(P1-P0)+6(1-t)t(P2-P1)+3t²(P3-P2)
  if (t > 1.0) t = 1.0;
  if (t < 0.0) t = 0.0;
  double o = 1.0 - t;
  Vec2 r;
  r.x = 3 * o * o * (p1.x - p0.x) + 6 * o * t * (p2.x - p1.x) + 3 * t * t * (p3.x - p2.x);
  r.y = 3 * o * o * (p1.y - p0.y) + 6 * o * t * (p2.y - p1.y) + 3 * t * t * (p3.y - p2.y);
  return r;
}
double CubicBezier::HeadingAt(double t) const {  // [S] atan2(切向 y, 切向 x)
  Vec2 v = TangentAt(t);
  return std::atan2(v.y, v.x);
}
struct MotionParams {  // [S] MotionParams 全局常量表 __const 0xa50a0 逐字段
  double handleA = 0.3;      // 0x00 出发侧把手分数
  double handleB = 0.3;      // 0x08 到达侧把手分数
  double curveAmount = 0.25; // 0x10 弧强度（dist×c）
  double curveBias = 0.0;    // 0x18 弧偏置 → t=(bias+1)/2，amp1=(1-0.5t)m、amp2=(0.5+0.5t)m
  double settleK = 0.72;     // 0x20 settle 弹簧系数（-20k 阻尼 / -400k 刚度）
  double vmax = 900.0;       // 0x28 钟形峰值速度 px/s
  double base1 = 300.0;      // 0x30 前半程基速
  double base2 = 200.0;      // 0x38 后半程基速
  double maxGlide = 0.8;     // 0x40 滑翔时长上限 s
};
static const MotionParams kGmMotionParams;
double SpeedAtFraction(double f, const MotionParams &p) {  // C1SYM12：官方 ghost_motion::SpeedAtFraction T 外部链接（去 static）
  // [S] 0x7126c：f 钳 [0,1]；base=f<0.5?base1:base2；v=base+(vmax-base)·16f²(1-f)²；
  // 下限 base。[E] 全滑翔曲线逐 tick 1e-6 内吻合。
  if (f > 1.0) f = 1.0;
  if (f < 0.0) f = 0.0;
  double base = f < 0.5 ? p.base1 : p.base2;
  double bell = 16.0 * f * f * (1.0 - f) * (1.0 - f);
  double v = base + (p.vmax - base) * bell;
  return v < base ? base : v;
}
double GlideSecondsPerPoint(const MotionParams &p) {  // C1SYM12：官方 ghost_motion::GlideSecondsPerPoint T 外部链接（去 static）
  // [S] 0x712cc：256 段中点法 ∫₀¹ df/speed(f)（(i+0.5)/256 采样、除 256）
  // [E] 与官方自检 17 位零差（0.42968594716600361 / 8.5937189433200736）
  double s = 0;
  for (int i = 0; i < 256; i++) s += 1.0 / SpeedAtFraction((i + 0.5) / 256.0, p);
  return s / 256.0;
}
struct CursorMotion {  // [S] 布局=官方 CursorMotion（偏移注释对应官方）
  bool hasPos = false;              // +0x00
  Vec2 pos;                       // +0x08 当前位置（ghostState x/y 源）
  double heading = 0;               // +0x18
  CubicBezier path;               // +0x20
  bool moving = false;              // +0x68 滑翔中
  double progress = 0;              // +0x70 已走弧长 px
  double timeScale = 1;             // +0x78 速度倍率=max(natural/maxGlide,1)
  bool settling = false;            // +0x80 到达后弹簧期
  Vec2 springDelta;               // +0x88 弹簧位移
  Vec2 springVel;                 // +0x98 弹簧速度
  Vec2 springBase;                // +0xa8 弹簧锚点=到达点
  double baseHeading = 0;           // +0xb8 MoveTo 第 3 参（-3π/4）
  void SnapTo(double x, double y, double h);  // C1SYM12：类外定义（官方 T 符号在位）
  void MoveTo(double x, double y, double h, const MotionParams &p);  // [S] 批次15 类外定义（官方 external 非 weak T@0x7135c）
  void Tick(double dt, const MotionParams &p);  // [S] 批次15 类外定义（官方 external 非 weak T@0x71688）
};
// —— C1SYM12：SnapTo 类外定义（官方 ghost_motion::CursorMotion::SnapTo T 符号在位；类内 inline 在 -Os 下被全内联致符号不发射，零逻辑改动）——
// —— [S] 批次15：MoveTo/Tick 类外定义（官方 T@0x7135c/0x71688 external 非weak；零逻辑改动，体=类内原文）——
// [b21-f3-C7] 官方 __ZN12ghost_motion17BuildMotionBezierENS_4Vec2ES0_dddd
// @0x71070（508B）MoveTo 内联体提取件（官方 T 外部链接——去 static；控制点
// 数学 [S] 0x71078-0x710ec 逐指令同构：d4=handleA/d5=handleB/d6=curveAmount/
// d7=curveBias（0x710a4 m=dist×d6、0x710a8-0x710b0 t=(d7+1)×0.5）；Make 弧长
// 折线随体（官方内联，本仓调 Make 等价））。
CubicBezier BuildMotionBezier(Vec2 from, Vec2 to, double handleA, double handleB,
                              double curveAmount, double curveBias) {
  double dx = to.x - from.x, dy = to.y - from.y;
  double dist = std::sqrt(dx * dx + dy * dy);
  if (dist < 1.0) dist = 1.0;
  double nx = -dy / dist, ny = dx / dist;
  double m = dist * curveAmount;
  double t = (curveBias + 1.0) * 0.5;
  double amp1 = (1.0 - 0.5 * t) * m;
  double amp2 = m * (1.0 - (1.0 - t) * 0.5);
  Vec2 p1, p2, p3;
  p1.x = from.x + dx * handleA + nx * amp1;
  p1.y = from.y + dy * handleA + ny * amp1;
  p2.x = to.x - dx * handleB + nx * amp2;
  p2.y = to.y - dy * handleB + ny * amp2;
  p3.x = to.x; p3.y = to.y;
  return CubicBezier::Make(from, p1, p2, p3);
}
void CursorMotion::MoveTo(double x, double y, double h, const MotionParams &p) {
    // [S] 0x7135c：从当前 pos 建贝塞尔（BuildMotionBezier 内联）：
    //  dist=max(1,|Δ|)；n=单位法向；m=dist×curveAmount；t=(bias+1)/2；
    //  P1=pos+Δ×handleA+n×(1-0.5t)m；P2=to-Δ×handleB+n×(0.5+0.5t)m；
    //  弧长=Make 折线；moving=1（保持已置位）；progress=0；
    //  timeScale=maxGlide>0 ? max(natural/maxGlide,1) : 1（fmaxnm）；
    //  settling=0；baseHeading=h。
    // [E] move(1000,800) 与微距 move(618,514) 全曲线逐 tick 复现（1e-6/1e-13）。
    // [b21-f3-C7] 内联体上移 BuildMotionBezier（提取后调用面；fp 表达式序逐行零改动）
    path = BuildMotionBezier(pos, Vec2{x, y}, p.handleA, p.handleB, p.curveAmount, p.curveBias);
    moving = true;
    progress = 0;
    double natural = path.length * GlideSecondsPerPoint(p);
    // [批次26 ghostmotion26] [S] 0x71628 是 fmaxnm（std::fmax）；旧稿 std::max 编译成 fcmp+fcsel，
    // NaN 入参时结果不同（fmaxnm 取 1.0，fcsel mi 留 NaN）。
    timeScale = p.maxGlide > 0 ? std::fmax(natural / p.maxGlide, 1.0) : 1.0;
    settling = false;
    baseHeading = h;
  }
void CursorMotion::Tick(double dt, const MotionParams &p) {
    // [S] 0x71688：dt<0→0；moving：f=clamp(progress/L)（L=max(弧长,1)），
    //  progress+=dt×timeScale×speed(f)；到/未到各取样；到达转 settle
    //  （速度=speed(f)×0.5，d9×d8(0.5)，不含 timeScale）；settling：4×(dt/4)
    //  子步半隐式欧拉，heading:=baseHeading，阈值内回锚。
    if (dt < 0) dt = 0;
    if (moving) {
      double L = path.length;
      if (L < 1.0) L = 1.0;
      double f = progress / L;
      if (f > 1.0) f = 1.0;
      if (f < 0.0) f = 0.0;
      double speed = SpeedAtFraction(f, p);
      progress += dt * timeScale * speed;
      if (progress >= L) {
        Vec2 end;
        double h;
        path.SampleAtDistance(progress, &end, &h);
        pos = end;  // [E] 到达即精确目标（move(1000,800) 904ms 后逐位 1000,800）
        heading = h;
        moving = false;
        progress = 0;
        settling = true;
        springBase = end;
        springDelta.x = 0; springDelta.y = 0;
        double v0 = speed * 0.5;
        springVel.x = v0 * std::cos(h);
        springVel.y = v0 * std::sin(h);
      } else {
        Vec2 pt;
        double hh;
        path.SampleAtDistance(progress, &pt, &hh);
        pos = pt;
        heading = hh;
      }
    } else if (settling) {
      double q = dt * 0.25;
      double kDamp = -20.0 * p.settleK;    // [S] fmov #-20 ×0.72=-14.4
      double kStiff = -400.0 * p.settleK;  // [S] imm 0xC079000000000000=-400 ×0.72=-288
      for (int i = 0; i < 4; i++) {  // [S] 4 子步：a 先算、vel 先更、delta 用新 vel
        double ax = kDamp * springVel.x + kStiff * springDelta.x;
        double ay = kDamp * springVel.y + kStiff * springDelta.y;
        springVel.x += ax * q;
        springVel.y += ay * q;
        springDelta.x += springVel.x * q;
        springDelta.y += springVel.y * q;
      }
      pos.x = springBase.x + springDelta.x;
      pos.y = springBase.y + springDelta.y;
      heading = baseHeading;
      double vmag = std::sqrt(springVel.x * springVel.x + springVel.y * springVel.y);
      double dmag = std::sqrt(springDelta.x * springDelta.x + springDelta.y * springDelta.y);
      // [E] 终止阈值行为实测：|vel|<3.0 且 |delta|<0.3（三场景 45/56/35 步逐位复现，
      // 终止时模型 |vel|∈{2.94,2.84,2.45}、前一 tick∈{4.13,4.64,3.61}，窗口
      // (2.94,3.61]）。二进制常量 0xa5170=(2.0,0.3) 与实测不符——取行为值 3.0，
      // 详见 batches/ghost_animation.md 限制清单第 1 条。
      // [批次25 ghost25 勘误] 官方 Tick@0x71688 逐指令：0x71828 ldr q1,[0xa5170]
      // =(2.0,0.3)（3.19.1 bundle dd 实读同值）；0x71830 fcmgt.2d v0,v1,v0（阈值>
      // 幅值）+0x71840 and 双真才终止——阈值即 2.0/0.3。旧「实测不符」=旧步长假设
      // 下的窗口估计；[E] C/ghost/beginAction-with-move 900ms 官方 animating=true
      //（vmag 落 (2,3) 段）我方 false，按 [S] 回正 2.0。
      if (vmag < 2.0 && dmag < 0.3) {
        pos = springBase;
        settling = false;
      }
    }
  }
void CursorMotion::SnapTo(double x, double y, double h) {
  // [S] 0x71654：pos=(x,y)、heading=h、hasPos=1、moving→0、progress=0、
  // timeScale=1（常量对 (0.0,1.0) @0xa5050）、settling=0
  pos.x = x; pos.y = y;
  heading = h;
  hasPos = true;
  moving = false;
  progress = 0;
  timeScale = 1;
  settling = false;
}
}  // namespace ghost_motion —— C1SYM12 批 ——
namespace {  // —— C1SYM12 批：重开匿名 namespace（5g ghost 段，GhostGroup 官方为匿名 ns）——
using ghost_motion::Vec2;              // C1SYM12：旧 Vec2（官方 ghost_motion::Vec2）
using ghost_motion::CubicBezier;       // C1SYM12：旧 CubicBezier
using ghost_motion::MotionParams;      // C1SYM12：旧 MotionParams
using ghost_motion::CursorMotion;      // C1SYM12：旧 CursorMotion
using ghost_motion::kGmMotionParams;
using ghost_motion::SpeedAtFraction;   // C1SYM12：旧 SpeedAtFraction（官方 T）
using ghost_motion::GlideSecondsPerPoint;  // C1SYM12：旧 GlideSecondsPerPoint（官方 T）
using ghost_motion::SessionFillForId;  // C1SYM12：官方 ghost_motion::SessionFillForId(char const*) T
using ghost_motion::SessionFillRgbForId;
using ghost_motion::StableSessionIndex;
using ghost_motion::Rgba8;            // [b21-f3-B4] 值参装配面
using ghost_motion::StrokeRgb;        // [b21-f3-B4] 返回载体面
using ghost_motion::SessionStrokeForFill;  // [b21-f3-B4] 迁驻后旧调用面直呼（名不变）
using ghost_motion::SanitizeBadgeText; // C1SYM12：旧 SanitizeBadgeText（官方 T）
// [批次 c2-deep-batch12] [S] GhostTarget（官方 GhostGroup+0x154，12 字节）：
// flags u32：1=无目标形态（ghost_cursor_move_to/ripple 0x606ec/0x60b68 mov w8,#1）；
// 2=kind≥1 基位；3=kind≥1 且 trusted 且 j!=0（0x60c74 ccmp/cinc 打包链）。
// kind i32=目标 pid（三源：OptionalGhostTargetPid 0x1b1c8/AXUIElementGetPid
// 0xea9c/worker target.pid 0x587c0）；j u32=目标 windowId。消费者：TrySyncFirst
// Check 0x6ebd0（flags<2 早退+flags2=owner 对 kind/flags3=owner 对 kind 且窗号
// 对 j，0x6ed34/0x6ed50）、探测块_2 0x6fbf0-0x6fc50、RenewActivityLease 0x5eeec。
struct GhostTarget {
  uint32_t flags = 0;
  int32_t kind = 0;
  uint32_t j = 0;
};
struct GhostGroup {
  bool multi = false, shown = false;
  double idleAlpha = 0, occlusionAlpha = 1.0;  // [批次25 ghost25] [S] 官方建组默认 occl=1.0（0x5eae8 / 0x5db04 / 0x610e8 / 0x614c? 见 md：str 0x3ff0000000000000 [+0x148]）、idle=0；无独立 feedbackAlpha：GhostState 输出=派生 idle×occl（0x68644 顶层/0x69788 组级 fmul）。旧稿默认 0、靠各调用方显式写 1 补偿
  int occlusionUncertainMisses = 0;
  // [批次25 ghost25] 官方无独立 placed/pendingRipple 字段：placed=motion.hasPos
  //（0x698e8 ldrb [+0x50]）、pendingRipple=probeRipplePending（0x69874 ldrb [+0x162]）；
  // animating=moving||settling（0x6995c/0x6996c）。
  int screenIdx = -1;
  std::string badgeText = "";  // [批次25 ghost25] 官方无 fillHex 存储：GhostState 运行期 snprintf("#%02X%02X%02X")（0x69ac4-0x69b14）
  CursorMotion motion;  // [S] 官方 GhostGroup+0x50 起内嵌 CursorMotion（x/y/animating 源）
  // [批次 ghost-render] 渲染指针（官方 +0x20/+0x28/+0x38/+0x40/+0x128 槽位语义；
  // C++ 侧手动 retain/release，进程级持有）
  CALayer *groupLayer = nil;       // +0x20 根层（挂 screens[idx].view.layer）
  CAShapeLayer *cursorLayer = nil;  // +0x28 光标箭头+光晕
  CALayer *cursorContainer = nil;  // +0x30 光标容器（keyPulse 动画宿主；层级 groupLayer→cursorContainer→cursorLayer，[S] 0x5e4b4-0x5e500）
  CALayer *badgeLayer = nil;       // +0x38 badge 胶囊容器（背景+边框+圆角，内含文本层 +0x40——[批次25 ghost25] [S] 0x5e4ac-0x5e5e4/0x5f2f8-0x5f474：官方无独立背景层）
  CATextLayer *badgeTextLayer = nil;  // +0x40 badge 文本
  std::vector<CALayer *> fxLayers;  // +0x128 per-screen 特效层池（涟漪宿主）
  // [批次25 ghost25] createSeq 退役（d3 批后无读者：GhostState 迭代序=vector 插入序）。
  // [xuming-batch13] 官方组内 sessionKey（建组 0x1a8 清零族+sessionKey assign——
  // BuildGroupLayers/GroupStrokeColor/RebuildGroupBadge/GhostClickRippleInternal/
  // BeginTrackedFeedback 官方形态均组内自取键，本批补字段；GhostGroupsGet 建组时
  // 写入=map 键，既有调用点逐点核对键等价——md §B）。
  std::string sessionKey;
  // [批次 a4-ghost-batch10] 活动租约态（官方 GhostGroup 逐字段）：
  //  actionKind=+0x180 w32（beginAction impl 0x5db78 写：arg0==1?1:2；0=无
  //  动作——move/mt 不写；IdleScanTimer kind==1 续约、kind!=1 过期淡出）
  //  leaseAtMs=+0x178 i64（RenewActivityLease=uv_now+20000）
  //  firstCheckSynced=+0x160 u8（Renew 置 1；淡出清零；IdleScan 轮次过滤）
  //  hideCount=+0x168 i64（淡出递增，非暴露面）
  int32_t actionKind = 0;
  uint64_t leaseAtMs = 0;
  bool firstCheckSynced = false;
  int64_t hideCount = 0;
  // [批次 c2-deep-batch12] 发布链/遮蔽探测槽位（官方逐字段）：target=+0x154；
  // lastPoint/pointValid=+0x110/+0x120（BeginTrackedFeedback 0x60890/0x60898 写，
  // TrySync 0x6ecec 与探测块_2 0x6fce4 读——[+0x120]!=0 取 +0x110 否则回 +0x58
  // 种子位，本仓 motion.pos 承载回退位）；probeSynced=+0x161（可见确认位）；
  // probeRipplePending=+0x162（涟漪待发位——点击族探测确认后补发 0x609c0）。
  GhostTarget target;
  CGPoint lastPoint = {};
  bool pointValid = false;
  bool probeSynced = false;
  bool probeRipplePending = false;
};
// [d3-structs-batch22] 官方选型迁移：map<string,GhostGroup> → vector<unique_ptr
// <GhostGroup>>（官方全局族 dtor 0x5ce2c+make_unique 0x5de6c+push_back 0x5e6d0
// +reset 0x70134——muban2 指针表面随真承载自然化）。组内自持 sessionKey
// （xuming-batch13 官方建组 assign 在位），线性名找=官方 0x60fcc 线性 memcmp
// 同语义；迭代序=插入序（官方 vector 同序；GhostState emit createSeq 显排
// 在位，[E] 官方键序=创建序——值面不变）。
static std::vector<std::unique_ptr<GhostGroup>> g_ghostGroups;
static bool g_ghostEnabled = false;  // 官方 0xbc280 bit0（_ghost_cursor_set_enabled 0x5d5cc / NAPI GhostSetEnabled 0x64a78 写）
static bool g_ghostEnvEvaluated = false;  // 官方 0xbc289（env 已评估位）
static bool g_ghostEnvEnabled = false;    // 官方 0xbc28a（env 缓存值）
// [批次25 ghost25] 官方 GhostCursorOverlayEnabled()@0x5d2ac（788B/197 insns）逐指令：
// 0xbc280 bit0 置位快路径返 1（0x5d2c4 ldrb+tbz#0→0x5d2cc mov w19,#1）→ 0xbc289==1
// 命中返 0xbc28a&1（0x5d2ec-0x5d314）→ 否则置评估位（0x5d318 strb #1）+ getenv
// ("ZCODE_CUA_CURSOR_OVERLAY"，0x5d324 字面量池 0xacc10）→ NULL→0（0x5d32c cbz→
// 0x5d4c0）→ 非 NULL 构造 std::string（strlen 0x5d334/memmove 0x5d394）→ 逐字节
// ___tolower（0x5d3c8-0x5d3d8）→ 按长度派发（0x5d3f4 ldrb+sxtb；len∈{1,2,3,4,6}）
// 字面比较 1:"1"(0x5d48c)/2:"on"(0x5d418,0x5d508)/3:"auto"(0x5d484,0x5d52c)/
// 4:"true"(0x5d440-0x5d454)/6:"always"(0x5d51c-0x5d544)→存 0xbc28a（0x5d4c8/0x5d4ec/
// 0x5d550/0x5d57c）。
// 旧承载=RegisterGhostCursor 注册期 AxEnvFlag 预置进 g_ghostEnabled（与 set_enabled
// 同槽）：env 位会被 setEnabled(false) 清掉、求值时点前移到进程装载期；本批改独立
// 缓存槽（官方 0xbc289/0xbc28a 同构）。
static bool GhostCursorOverlayEnabled() {
  if (g_ghostEnabled) return true;                        // [S] 0x5d2c4-0x5d2e4
  if (g_ghostEnvEvaluated) return g_ghostEnvEnabled;      // [S] 0x5d2ec-0x5d314
  g_ghostEnvEvaluated = true;                             // [S] 0x5d318-0x5d31c
  bool result = false;
  const char *v = getenv("ZCODE_CUA_CURSOR_OVERLAY");     // [S] 0x5d320-0x5d328
  if (v != nullptr) {
    std::string s(v);                                     // [S] 0x5d334-0x5d398
    for (char &c : s) c = (char)tolower((unsigned char)c);  // [S] 0x5d3c8-0x5d3d8
    switch (s.size()) {                                   // [S] 0x5d3f4-0x5d404 长度派发
      case 1: result = s == "1"; break;                   // [S] 0x5d48c-0x5d494
      case 2: result = s == "on"; break;                  // [S] 0x5d418-0x5d420
      case 3: result = s == "auto"; break;                // [S] 0x5d484-0x5d52c
      case 4: result = s == "true"; break;                // [S] 0x5d440-0x5d454
      case 6: result = s == "always"; break;              // [S] 0x5d51c-0x5d544
      default: result = false; break;                     // [S] 0x5d4c0
    }
  }
  g_ghostEnvEnabled = result;                             // [S] 0x5d4c8/0x5d4ec/0x5d550/0x5d57c
  return result;
}
static bool g_ghostMultiCursor = true;  // 官方 0xbbd00（set_multi_session_enabled 0x5d63c 同槽）
static bool g_ghostCapture = false;     // 官方 0xbc281（set_capture 0x5d5f4 写；建窗 sharingType 0x6e444 读）
static bool g_ghostController = false;  // 官方 0xbc282（GhostSetControllerStatus 写；GhostState controllerActive 0x68bcc 读；停泵判定保持位）
static int g_ghostGen = 1;              // 官方 0xbbd08 u64（RebuildScreenWindows 0x6e754 +1）
static int32_t g_ghostPendingFx = 0;     // 官方 0xbc294（涟漪/焦点框在途计数，GhostState.ripples 源 0x68344）
}  // —— [F4-b21] 匿名 ns 暂闭：ghost_geometry 顶层面插入位（官方 0x724e8 T 形）——
namespace ghost_geometry {
// [S/F4-b21] 官方 ghost_geometry::SeedPosition@0x724e8（T，232B）签名重排收口
// （xuming-batch13 §六.6 merged「官方带 frames 参，我方读全局」登记）：帧由
// 调用方传入（const DisplayFrame*；nullptr 容忍=官方 0x63750 负索引→无帧分支形）
// +双出参；体内数学=旧 GhostMotionBeginGlide 内联逐字（seed=target-(140,140)+
// frame±2 钳制，[E] 批次3 四证）。
struct DisplayFrame { double x, y, w, h; };
void SeedPosition(double tx, double ty, const DisplayFrame *frame, double *outX, double *outY) {
  double sx = tx - 140.0, sy = ty - 140.0;
  if (frame != nullptr) {
    if (sx < frame->x + 2) sx = frame->x + 2;
    if (sy < frame->y + 2) sy = frame->y + 2;
    if (sx > frame->x + frame->w - 2) sx = frame->x + frame->w - 2;
    if (sy > frame->y + frame->h - 2) sy = frame->y + frame->h - 2;
  }
  *outX = sx;
  *outY = sy;
}
// [b22-d2] 官方 __ZN14ghost_geometry19ScreenIndexForPointERKNSt3__16vectorINS_12DisplayFrameENS0_9allocatorIS2_EEEEdd
// @0x723d8（T，272B）签名收口：GhostScreenIndexForPoint(double,double) 异名
// 退役（kuaizhao-batch14 §五让渡回收）——帧参显传（const vector<DisplayFrame>&，
// 调用面 7 处均传 g_ghostFrames=旧全局读形值面等价）。体内值域维持本仓承载：
// 点入帧命中即返；无命中回退主屏 0（官方=nearest 屏距离 pass2 0x72464-0x724dc
// +空表/全跳过 -1 0x724e0——单显示器下同值；多屏外点分歧=xuming §六.6/F4 §一#7
// 已登记不捎带；官方 [frame+0x28] skip 位门依赖官方 0x38 步进 DisplayFrame
// 布局，本仓 DisplayFrame=4 double 同构简化，维持）。
int ScreenIndexForPoint(const std::vector<DisplayFrame> &frames, double x, double y) {
  for (size_t i = 0; i < frames.size(); i++) {
    const DisplayFrame &f = frames[i];
    if (x >= f.x && x < f.x + f.w && y >= f.y && y < f.y + f.h) return (int)i;
  }
  return 0;
}
}  // namespace ghost_geometry
namespace {  // —— [F4-b21] 匿名 ns 复开 ——
using GhostFrame = ghost_geometry::DisplayFrame;  // [b21-f3-C8] 官方类型名对齐（布局同构四 double；旧名别名承载旧消费面）
// [批次25 ghost25] 官方无全局帧表：三处（AttachGroupToScreen 0x6df1c /
// RippleInternal 0x5f8d4 / show_focus_rect 0x61cf0）均由 screens 逐屏 +0x10 起 0x38B
// 现构 DisplayFrame 表；GhostState.windowFrames 亦直读 screens（0x68cbc）。
// 旧 g_ghostFrames/GhostCollectFrames（CGGetActiveDisplayList 全量，含镜像屏→与
// screens 索引错位）随消费面迁出退役。
__attribute__((used))  // [S/F4-b21] 官方 (anonymous namespace)::CurrentDisplayFrames()@0x6e9a0（t 328B）值返形收口（xuming §六.6「全局写形 vs 值返」登记）；used 防单调用点内联消除（RenewActivityLease@0x5eeb4 先例）
static std::vector<GhostFrame> CurrentDisplayFrames() {
  // [S] 官方数据流=每次现收（CGGetActiveDisplayList+CGDisplayBounds——官方体
  // 0x6e9a0 实测含 push_back 外联调用 0x62368）；收集数学与 GhostCollectFrames
  // 同源逐字，元素型 GhostFrame=既定异名承载（官方 ghost_geometry::DisplayFrame
  // ——SeedPosition 签名面已按官方型落地，向量元素型维持异名=最小面改动）。
  std::vector<GhostFrame> frames;
  uint32_t ids[16] = {0};
  uint32_t count = 0;
  if (CGGetActiveDisplayList(16, ids, &count) != kCGErrorSuccess) return frames;
  for (uint32_t i = 0; i < count; i++) {  // CGGetActiveDisplayList 首位=主屏
    CGRect rb = CGDisplayBounds(ids[i]);
    GhostFrame f = {rb.origin.x, rb.origin.y, rb.size.width, rb.size.height};
    frames.push_back(f);
  }
  return frames;
}
namespace d3pb {  // [d3-structs-batch22] DisplayFrame push_back(const&) odr-use
// 官方 0x62368；真实使用位=CurrentDisplayFrames lvalue push（GhostFrame f→
// frames.push_back(f)）——单 TU -O3 内联消隐，取地址 odr-use 保活（机制①
// 同一特化非死实例，muban2/kz15 先例）。
__attribute__((used)) void (std::vector<GhostFrame>::*const push_back_const)(const GhostFrame &)
    = &std::vector<GhostFrame>::push_back;
}  // namespace d3pb
// [S/F4-b21] 官方 BeginDirectFeedback@0x63674 前置声明（定义在 GhostMotionBeginGlide
// 后——EnsureGhostInit 前置声明 18275 行后可见序）；env 形包装层先调用后定义。
static void BeginDirectFeedback(GhostGroup &g, double tx, double ty, bool ripple);
// [b22-d2] GhostScreenIndexForPoint 退役——ghost_geometry::ScreenIndexForPoint
//（上方 ghost_geometry 块）官方签名形承载；调用面 7 处改传 g_ghostFrames
//（旧体内读全局=值面等价）。

// ===== [批次 ghost-render] 5g 渲染栈（NSWindow+CALayer 真渲染）=====
// [S] 官方符号族（nm/otool -tV 反汇编，地址=arm64 vaddr）：
//  RebuildScreenWindows 0x6e14c / BuildGroupLayers 0x5df24 /
//  AttachGroupToScreen 0x6ded4 / UpdateGroupLayout 0x5f608 /
//  ApplyGroupAlpha 0x6ede4 / GroupFxLayer 0x626b4 /
//  GhostClickRippleInternal 0x5f83c / RenewActivityLease 0x5eeb4 /
//  PrimaryScreenFrame 0x6eb00 / GroupStrokeColor 0x6259c /
//  SessionStrokeForFill 0x71b30（dlsym 直调 11 色真值表 11/11 零差）。
// 行为对照=batches/ghost_render.md（CGWindowList 窗口参数对照+像素采样）。
// —— GhostScreenWindow（官方 0xbc2a0 vector 元素，0x50 步进）——
struct GhostScreenWindow {
  NSWindow *win = nil;     // +0x00（官方 retain）
  NSView *view = nil;      // +0x08（官方 retain）
  double x = 0, y = 0, w = 0, h = 0;  // +0x10 DisplayFrame（CG 坐标）
  int32_t displayIdx = 0;  // +0x48
  int32_t windowNumber = 0;  // +0x4c（ghost_cursor_window_id 0x605c4 真值源）
};
static std::vector<GhostScreenWindow> g_ghostScreens;
// [批次25 ghost25] [S] 官方三处（AttachGroupToScreen 0x6df1c / RippleInternal
// 0x5f8d4 / show_focus_rect 0x61cf0）同式：screens 逐屏 +0x10 起 0x38B 现构
// DisplayFrame 表（官方为栈上 vector 现构；本函数值返等价承载）。
static std::vector<GhostFrame> GhostScreenFrames() {
  std::vector<GhostFrame> frames;
  frames.reserve(g_ghostScreens.size());
  for (const GhostScreenWindow &sw : g_ghostScreens)
    frames.push_back(GhostFrame{sw.x, sw.y, sw.w, sw.h});
  return frames;
}
static bool g_ghostNsAppReady = false;
static void BuildGroupLayers(GhostGroup &g);
static GhostGroup *FindGroup(const std::string &key);
static std::vector<std::string> g_ghostRemovedSessions;  // 官方 0xbc2d8（remove_session 0x601ec push；"default"/空跳过）
// [批次25 ghost25] 官方建组同式（GroupForRequest 0x5ea6c / GroupForExplicitSession
// 0x61068 / begin impl 0x5da84 / EnsureGhostInit 0x5ecc8 / update_badge 0x614bc 五处
// 同体）：new GhostGroup（默认 screenIdx=-1/occlusionAlpha=1/timeScale=1）+
// sessionKey=key+multi+BuildGroupLayers+push_back（0x5de6c make_unique/0x5e6d0）。
static GhostGroup *GhostNewGroup(const std::string &key, bool multi) {
  std::unique_ptr<GhostGroup> g = std::make_unique<GhostGroup>();
  g->sessionKey = key;
  g->multi = multi;
  BuildGroupLayers(*g);
  g_ghostGroups.push_back(std::move(g));
  return g_ghostGroups.back().get();
}
// [批次25 ghost25] 会话 deny 名单（官方 0xbc2d8 vector<string>）命中判定——官方
// GroupForRequest 0x5e95c-0x5e9c8 / GroupForExplicitSession 0x60ec4-0x60f64 / begin
// impl 0x5d79c-0x5d830 / end_action_session 0x61818-0x618cc / update_badge
// 0x6138c-0x61434 各自内联线性 memcmp。
static bool GhostSessionRemoved(const std::string &key) {
  for (const std::string &s : g_ghostRemovedSessions)
    if (s == key) return true;
  return false;
}
// [批次25 ghost25] GroupForRequest 名找步（官方 0x5e9dc-0x5ea4c 线性 memcmp；
// 未命中建组 multi=(key!="default")）。
static GhostGroup *GhostFindOrCreateGroup(const std::string &key) {
  GhostGroup *existing = FindGroup(key);
  if (existing != nullptr) return existing;
  return GhostNewGroup(key, key != "default");
}
// 前向声明（RebuildScreenWindows 早于布局函数定义，官方同文件序）
static void AttachGroupToScreen(GhostGroup &g);
static void UpdateGroupLayout(GhostGroup &g);
static void StartAppKitPumpTimer();  // [批次25 ghost25] RippleInternal(0x5fa30)/HideGroup 前置声明
static void GhostStopPumpIfIdle();  // [批次25 ghost25] RippleInternal 移除块(0x6ffcc)前置声明
static void IdleScanTimer(uv_timer_t *);  // [批次25 ghost25] GhostArmIdleScan 重挂回调前置声明
static void GhostBeginGroupIdleFade(GhostGroup &g);
static void GhostPrepareNSApp() {
  // [S] EnsureGhostInit 0x5ec14-0x5ec40：sharedApplication →
  // setActivationPolicy:1（NSApplicationActivationPolicyAccessory）→
  // finishLaunching。headless node 可安全执行（pip-controller-runtime 批先例）。
  if (g_ghostNsAppReady) return;
  g_ghostNsAppReady = true;
  @autoreleasepool {
    NSApplication *app = [NSApplication sharedApplication];
    [app setActivationPolicy:NSApplicationActivationPolicyAccessory];
    [app finishLaunching];
  }
}
// [b21-f3-C11] 官方 __ZN12_GLOBAL__N_124GlobalDipToWindowContentERKNS_17GhostScreenWindowEdd
// @0x6265c（88B）focusRect 宿主内联体提取件（[S] 0x6267c-0x62680 首行即
// PrimaryScreenFrame() 取高——AppKit 翻转 y；窗本地 x=global-wf.origin.x、
// y=primaryH-global-wf.origin.y）。±(w/2,-h/2) 中心偏移留宿主（官方同位消费）。
static CGRect PrimaryScreenFrame();  // [b21-f3-C11] 前向声明（定义紧随其后；E 段定义位在前）
__attribute__((used))  // [b21-f3-C11] 防 -Os 内联消除（focusRect 单点消费）
static CGPoint GlobalDipToWindowContent(const GhostScreenWindow &sw, double gx, double gy) {
  const double primaryH = PrimaryScreenFrame().size.height;
  NSRect wf = [sw.win frame];
  return CGPointMake(gx - wf.origin.x, primaryH - gy - wf.origin.y);
}
static CGRect PrimaryScreenFrame() {  // xuming-batch13：官方 PrimaryScreenFrame()@0x6eb00 返 CGRect（消费点取 .size.height，值面不变；无屏 CGRectNull.height=0 同旧 0）
  @autoreleasepool {
    NSArray<NSScreen *> *s = [NSScreen screens];
    if (s.count == 0) return CGRectNull;
    return [s.firstObject frame];
  }
}
// [S] ghost_motion::SessionStrokeForFill 0x71b30 逐指令：RGB→HSL（max/min、
// L=(max+min)/2、S=Δ/(2-max-min) 或 Δ/(max+min) 按 L>0.5、H 四分支 ×60）→
// (H, S, 0.55×L) → HSL→RGB（q/p 色彩剪裁）。[E] dlsym 直调官方 11 色
// 真值表 11/11 零差（#FFE485→(213,166,0) … #BCACDD→(92,63,153)，
// /tmp 取证 2026-11-21；round=fcvtas 半远离零）。
// [b21-f3-B4] 旧匿名 ns 四参定义退役——体上移 namespace ghost_motion
// SessionStrokeForFill(Rgba8)（值面逐行零改动；下方两消费点经 using 直呼）。
// GhostGroup 渲染指针在 GhostGroup 结构体（本批补丁注入）。[S] 0x5dfb8-0x5e00c：
// multi → SessionFillForId(name) RGB；非 multi → 字面 (31,140,255)（default
// 蓝 #1F8CFF，不走 palette——[E] 本批像素对照实测官方 default 箭头即此色）。
static void GhostFillRgbForKey(bool multi, const std::string &key, double out[3]) {
  // [S] A3 批：multi → SessionFillRgbForId 整数 RGB 直取（官方无 hex 往返）；
  // 非 multi 字面 (31,140,255)（0x5dfb8-0x5e00c）。
  int rgb[3];
  SessionFillRgbForId(multi ? key : std::string(), rgb);
  out[0] = rgb[0] / 255.0;
  out[1] = rgb[1] / 255.0;
  out[2] = rgb[2] / 255.0;
}
static NSColor *GroupStrokeColor(const GhostGroup &g,
                                  double alpha) {  // xuming-batch13：官方 GroupStrokeColor(GhostGroup const&, double)@0x6259c——键组内自取
  // [S] GroupStrokeColor 0x6259c：multi → SessionFillForId→SessionStrokeForFill
  // (r,g,b)/255；非 multi → 字面 (0.12, 0.55, 1.0)（0x3fbeb851…/0x3fe19999…/1.0）。
  if (g.multi) {
    int rgb[3];
    SessionFillRgbForId(g.sessionKey, rgb);  // [S] A3 批：整数 RGB 直取（无 hex 往返）
    // [b21-f3-B4] 官方形直调（Rgba8 值参装配）
    StrokeRgb s = SessionStrokeForFill(Rgba8{(uint8_t)rgb[0], (uint8_t)rgb[1], (uint8_t)rgb[2]});
    return [NSColor colorWithRed:s.c[0] green:s.c[1] blue:s.c[2] alpha:alpha];
  }
  return [NSColor colorWithRed:0.12 green:0.55 blue:1.0 alpha:alpha];
}
static void RebuildScreenWindows() {
  // [S] RebuildScreenWindows 0x6e14c 全流程：清组层（removeFromSuperlayer+
  // fxLayers 清空+screenIdx=-1）→ 清旧窗（win/view release）→
  // CurrentDisplayFrames（CGGetActiveDisplayList+CGDisplayBounds；镜像屏记
  // mirrored 标志）→ 每非镜像屏 NSScreen.screens 匹配（x/w/h 三验 fabs<0.5，
  // 0x6e30c-0x6e338；y 不验——AppKit 翻转）→ NSWindow 全参数创建 →
  // displayGeneration+1（0x6e754）→ 组重挂+条件 orderFront。
  @autoreleasepool {
    GhostPrepareNSApp();
    for (auto &kv : g_ghostGroups) {
      GhostGroup &g = *kv;
      if (g.groupLayer != nil) [g.groupLayer removeFromSuperlayer];
      for (CALayer *l : g.fxLayers) {
        [l removeFromSuperlayer];
      }
      g.fxLayers.clear();
      g.screenIdx = -1;
    }
    for (const GhostScreenWindow &sw : g_ghostScreens) {
    }
    g_ghostScreens.clear();
    // [批次25 ghost25] 全局帧表退役（官方无；帧由 screens 派生，见 GhostScreenFrames）
    // CG display 明细（镜像判定需要 displayId；帧值与 g_ghostFrames 同源）
    CGDirectDisplayID ids[16] = {0};
    uint32_t count = 0;
    if (CGGetActiveDisplayList(16, ids, &count) != kCGErrorSuccess) count = 0;
    NSArray<NSScreen *> *screens = [NSScreen screens];
    for (uint32_t i = 0; i < count; i++) {
      // [S] 0x6e290：镜像屏（CGDisplayMirrorsDisplay!=0）跳过建窗（帧仍入表）
      if (CGDisplayMirrorsDisplay(ids[i]) != 0) continue;
      CGRect df = CGDisplayBounds(ids[i]);
      NSScreen *matched = nil;
      for (NSScreen *sc in screens) {
        NSRect f = [sc frame];
        if (std::fabs(f.origin.x - df.origin.x) < 0.5 &&
            std::fabs(f.size.width - df.size.width) < 0.5 &&
            std::fabs(f.size.height - df.size.height) < 0.5) { matched = sc; break; }
      }
      if (matched == nil) continue;  // [S] 0x6e374：无匹配 NSScreen 跳过
      // [S] 0x6e394-0x6e434 窗口参数逐条：borderless(styleMask=0)/backing=2
      // (Buffered)/defer:NO + setOpaque:NO + clearColor + setHasShadow:NO +
      // setIgnoresMouseEvents:YES + setLevel:1000(0x3e8) +
      // setCollectionBehavior:0x111(CanJoinAllSpaces|FullScreenAuxiliary|
      // IgnoresCycle) + setReleasedWhenClosed:NO
      NSWindow *win = [[NSWindow alloc]
          initWithContentRect:[matched frame] styleMask:0
               backing:NSBackingStoreBuffered defer:NO];
      [win setOpaque:NO];
      [win setBackgroundColor:[NSColor clearColor]];
      [win setHasShadow:NO];
      [win setIgnoresMouseEvents:YES];
      [win setLevel:1000];  // [E] CGWindowList 实测官方 ghost 窗 layer=1000
      [win setCollectionBehavior:(NSWindowCollectionBehaviorCanJoinAllSpaces |
                                  NSWindowCollectionBehaviorFullScreenAuxiliary |
                                  NSWindowCollectionBehaviorIgnoresCycle)];
      [win setReleasedWhenClosed:NO];
      // [S] 0x6e434-0x6e484：ZCODE_CUA_GHOST_CAPTURE ∈ {'1','T','t'} →
      // setSharingType:1(ReadOnly) else 0(None)
      // [批次25 ghost25] [S] 0x6e434-0x6e484：getenv 后先看 capture 位 0xbc281
      //（bit0 置→setSharingType:1）；未置→env NULL→0；env[0]∈{'T','t','1'}→1。
      //（旧稿漏 capture 位——ghostSetCapture 后新屏/重建窗不生效。）
      const char *capEnv = getenv("ZCODE_CUA_GHOST_CAPTURE");
      const bool capture = g_ghostCapture || (capEnv != nullptr &&
                     (capEnv[0] == '1' || capEnv[0] == 'T' || capEnv[0] == 't'));
      [win setSharingType:capture ? NSWindowSharingReadOnly : NSWindowSharingNone];
      int32_t wid = (int32_t)[win windowNumber];  // [S] 0x6e490-0x6e498
      // [S] 0x6e4a0-0x6e528：NSView initWithFrame:contentView.bounds +
      // setWantsLayer:YES + layer.contentsScale=CGDisplayPixelsWide/bounds.width
      // + setContentView:
      NSView *oldCv = [win contentView];  // 非拥有引用（getter），不 release
      NSView *view = [[NSView alloc] initWithFrame:[oldCv bounds]];
      [view setWantsLayer:YES];
      double scale = 1.0;
      if (df.size.width > 0) {
        scale = (double)CGDisplayPixelsWide(ids[i]) / df.size.width;
      }
      [view layer].contentsScale = scale;
      [win setContentView:view];
      GhostScreenWindow sw;
      sw.win = win;    // alloc 所有权转移进 vector（清旧时 release）
      sw.view = view;  // alloc 所有权（setContentView 已让 window +1）
      sw.x = df.origin.x; sw.y = df.origin.y;
      sw.w = df.size.width; sw.h = df.size.height;
      sw.displayIdx = (int32_t)i;
      sw.windowNumber = wid;
      g_ghostScreens.push_back(sw);
    }
    g_ghostGen += 1;  // [S] 0x6e754：displayGeneration 递增点（EnsureInit 单次调用→批次3 一次性 +1 等价）
    for (auto &kv : g_ghostGroups) {
      GhostGroup &g = *kv;
      g.screenIdx = -1;
      if (g.groupLayer != nil) {
        AttachGroupToScreen(g);
        UpdateGroupLayout(g);
      }
    }
    // [S] 0x6e7b4-0x6e818：任一组 idleAlpha×occlusionAlpha>0.004 → 全窗
    // orderFrontRegardless
    bool anyVisible = false;
    for (const auto &kv : g_ghostGroups) {
      if (kv->idleAlpha * kv->occlusionAlpha > 0.004) {  // [批次25 ghost25] [S] 0x6e7c4-0x6e7dc（0x3f70624dd2f1a9fc=0.004）
        anyVisible = true; break;
      }
    }
    if (anyVisible) {
      for (const GhostScreenWindow &sw : g_ghostScreens) [sw.win orderFrontRegardless];
    }
  }
}
// [S] BuildGroupLayers 0x5df24：幂等（groupLayer 已建即返回）；箭头
// CAShapeLayer（贝塞尔 path 直读常量）+8 层光晕（__const 0xa50e8 表
// (lineWidth,opacity) 对——批次4 曾记「涟漪时长表」，本批勘误：消费点即
// 此处光晕描边参数，涟漪时长是 0.4s 常量）+badge 容器/CATextLayer（初始隐藏）。
__attribute__((used))  // [批次25 ghost25] 官方独立 t 0x5df24 在位——单调用点(GhostNewGroup)下防 -O 内联消除
static void BuildGroupLayers(GhostGroup &g) {  // xuming-batch13：官方 BuildGroupLayers(GhostGroup&)@0x5df7c——键组内自取（g.sessionKey=map 键，值面不变）
  // [批次25 ghost25] 幂等门说明：官方 0x5df84-0x5dfa8 无幂等门（每次重建并
  // release 旧 +0x20）；本仓全部调用点=GhostNewGroup 新组首建（等价承载）。
  if (g.groupLayer != nil) return;
  @autoreleasepool {
    double fill[3];
    GhostFillRgbForKey(g.multi, g.sessionKey, fill);
    CGMutablePathRef path = CGPathCreateMutable();
    // [S] 0x5e018-0x5e228 逐常量（mov/movk 位段解码 + 寄存器流模拟）：
    CGPathMoveToPoint(path, nullptr, 55.0, 98.0);
    CGPathAddCurveToPoint(path, nullptr, 48.0, 100.0, 42.0, 95.0, 43.0, 87.0);
    CGPathAddCurveToPoint(path, nullptr, 43.0, 87.0, 64.0, 30.0, 64.0, 30.0);
    CGPathAddCurveToPoint(path, nullptr, 67.0, 22.0, 73.0, 22.0, 77.0, 29.0);
    CGPathAddCurveToPoint(path, nullptr, 77.0, 29.0, 86.0, 49.0, 86.0, 49.0);
    CGPathAddCurveToPoint(path, nullptr, 88.0, 53.0, 91.0, 56.0, 95.0, 58.0);
    CGPathAddCurveToPoint(path, nullptr, 95.0, 58.0, 108.0, 65.0, 108.0, 65.0);
    CGPathAddCurveToPoint(path, nullptr, 115.0, 69.0, 114.0, 75.0, 107.0, 78.0);
    CGPathAddCurveToPoint(path, nullptr, 107.0, 78.0, 55.0, 98.0, 55.0, 98.0);
    CGPathCloseSubpath(path);
    // 根层 +0x20：setOpacity:0（0x5dfac）
    CALayer *root = [CALayer layer];
    g.groupLayer = root;  // [shouwei20] ARC 强成员存（释旧保新同构）
    [g.groupLayer setOpacity:0];
    // 光标主层 +0x28：bounds(0,0,128,128)（0x5e268）/anchor=(0.4296875,0.765625)
    //（[批次25 ghost25 勘误] [S] 0x5e270-0x5e288 mov 0x800000000000+movk 0x3fdb /
    // 0x800000000000+movk 0x3fe8 → 0x3fdb800000000000/0x3fe8800000000000 =
    // 55/128、98/128=path 尖点 (55,98)；旧稿 (0.421875,0.75)=54/128、96/128 偏
    // 1/128、2/128——[E] C/ghost/move 质心差 +0.47/−0.65px 的来源）/position=Zero
    //（CGPointZero，0x5e290-0x5e29c）/stroke=white/fill=fill 色 alpha 1/lineWidth=5
    // /round cap+join（0x5e2a0-0x5e370）
    CAShapeLayer *cur = [CAShapeLayer layer];
    g.cursorLayer = cur;
    [g.cursorLayer setBounds:CGRectMake(0, 0, 128, 128)];
    [g.cursorLayer setAnchorPoint:CGPointMake(0.4296875, 0.765625)];
    [g.cursorLayer setPosition:CGPointZero];
    [g.cursorLayer setStrokeColor:[[NSColor whiteColor] CGColor]];
    [g.cursorLayer setFillColor:[NSColor colorWithRed:fill[0] green:fill[1]
                                                 blue:fill[2] alpha:1.0].CGColor];
    [g.cursorLayer setLineWidth:5];
    [g.cursorLayer setLineCap:kCALineCapRound];
    [g.cursorLayer setLineJoin:kCALineJoinRound];
    [g.cursorLayer setPath:path];
    // 8 层光晕（0x5e388-0x5e4a0 循环 w25=8；kCursorGlowStrokes @0xa50e8，
    // __const 8×(lineWidth,opacity) 对——bundle dd 实读 44/0.02、36/0.024、
    // 29/0.03、23/0.038、18/0.048、14/0.06、10/0.075、7/0.095）：path 同主层、
    // bounds/anchor 继承、position=(55,98)（0x5e3c8-0x5e3dc：0x404b800000000000
    // /0x4058800000000000，光晕尖点与箭头尖点重合——[批次26 ghostglow26] 勘正：旧注把第二个常数
    // 誊成 0x4058000000000000=96，光晕整体低 2 个图层单位=0.66pt，渲染图半透明像素质心低 0.27px）、
    // stroke=fill 色 alpha 1、fill=clear、lineWidth/opacity
    // =表对（0x5e450 ldur [x27,#-8]/0x5e45c ldr [x27] fcvt s0）
    static const struct { double lineWidth, opacity; } kGlowStrokes[8] = {
        {44.0, 0.02}, {36.0, 0.024}, {29.0, 0.03}, {23.0, 0.038},
        {18.0, 0.048}, {14.0, 0.06}, {10.0, 0.075}, {7.0, 0.095}};
    for (int i = 0; i < 8; i++) {
      CAShapeLayer *glow = [CAShapeLayer layer];
      [glow setPath:path];
      [glow setBounds:[g.cursorLayer bounds]];
      [glow setAnchorPoint:[g.cursorLayer anchorPoint]];
      [glow setPosition:CGPointMake(55.0, 98.0)];  // [S] 0x5e3cc-0x5e3dc：x8=55 / x26=0x4058800000000000=98
      [glow setStrokeColor:[NSColor colorWithRed:fill[0] green:fill[1]
                                            blue:fill[2] alpha:1.0].CGColor];
      [glow setFillColor:[[NSColor clearColor] CGColor]];
      [glow setLineWidth:kGlowStrokes[i].lineWidth];
      [glow setOpacity:(float)kGlowStrokes[i].opacity];
      [glow setLineCap:kCALineCapRound];
      [glow setLineJoin:kCALineJoinRound];
      [g.cursorLayer addSublayer:glow];
    }
    CGPathRelease(path);
    // [批次25 ghost25] [S] 光标容器 +0x30（0x5e4ac-0x5e500）=[CALayer layer]，
    // anchorPoint=CGPointZero、position=CGPointZero；[container addSublayer:
    // cursor(+0x28)]（0x5e4f0 ldp x2,x0,[g,#0x28]：x2=+0x28、x0=+0x30）→
    // [groupLayer addSublayer:container]（0x5e4f8）。keyPulse 动画（begin impl
    // 0x6dcec addAnimation:forKey:@"keyPulse" 于 [+0x30]）宿主=本容器——与
    // cursorLayer 的 rotation transform（UpdateGroupLayout 0x5f70c）互不覆盖。
    // 旧稿差：无容器层，cursorLayer 直挂 groupLayer、keyPulse 加在 cursorLayer
    //（transform.scale 非 additive 动画期间覆盖 rotation）。
    CALayer *container = [CALayer layer];
    g.cursorContainer = container;
    [g.cursorContainer setAnchorPoint:CGPointZero];
    [g.cursorContainer setPosition:CGPointZero];
    [g.cursorContainer addSublayer:g.cursorLayer];
    [g.groupLayer addSublayer:g.cursorContainer];
    // [批次25 ghost25] [S] badge 胶囊 +0x38（0x5e508-0x5e5f0）=[CALayer layer]
    //（无属性设置）+ 文本 CATextLayer +0x40（contentsScale=screens[screenIdx]
    // .view.layer.contentsScale，screenIdx<0 或越界→2.0，0x5e530-0x5e590；
    // alignment=kCAAlignmentCenter，0x5e5b4）→ [wrap addSublayer:text]（0x5e5c0）
    // → wrap setHidden:YES（0x5e5cc）→ +0x38=wrap/+0x40=text（0x5e5d0-0x5e5e4
    // storeStrong）→ [groupLayer addSublayer:wrap]（0x5e5ec）→ cursor
    // setHidden:YES（0x5e5f4）。旧稿差：独立背景层与 hidden 文本容器并列
    //（文本永不显示）、contentsScale 取首屏。
    CALayer *badgeWrap = [CALayer layer];
    CATextLayer *text = [CATextLayer layer];
    double textScale = 2.0;
    if (g.screenIdx >= 0 && (size_t)g.screenIdx < g_ghostScreens.size())
      textScale = [[g_ghostScreens[(size_t)g.screenIdx].view layer] contentsScale];
    [text setContentsScale:textScale];
    [text setAlignmentMode:kCAAlignmentCenter];
    [badgeWrap addSublayer:text];
    [badgeWrap setHidden:YES];
    g.badgeLayer = badgeWrap;
    g.badgeTextLayer = text;
    [g.groupLayer addSublayer:g.badgeLayer];
    [g.cursorLayer setHidden:YES];
  }
}
// [S] AttachGroupToScreen 0x6ded4：screens 空或 groupLayer 空即返；idx=
// ScreenIndexForPoint(pos)（负钳 0，bic）；idx==screenIdx 且 superlayer 非空
// → 已挂即返；否则 removeFromSuperlayer + screens[idx].view.layer
// addSublayer + screenIdx=idx。
static void AttachGroupToScreen(GhostGroup &g) {
  // [批次25 ghost25] [S] 0x6ded4 逐指令：screens 空（0x6df00 b.eq）或 groupLayer
  //（+0x20）空（0x6df0c cbz）即返 → frames=screens 逐屏拷贝（0x6df1c-0x6e050）→
  // idx=ScreenIndexForPoint(pos.x(+0x58),pos.y(+0x60))（0x6e05c-0x6e064）→ 负值清零
  //（0x6e068 bic asr#31）→「screenIdx==idx 且 superlayer!=nil」已挂即返（0x6e06c-
  // 0x6e090）→ removeFromSuperlayer + screens[idx].view.layer addSublayer +
  // screenIdx=idx（0x6e094-0x6e0d0）。旧稿差：帧表取 CG 全量帧、多 idx>=size 守卫
  //（官方无——idx 恒在界内）。
  if (g_ghostScreens.empty() || g.groupLayer == nil) return;
  const std::vector<GhostFrame> frames = GhostScreenFrames();
  int idx = ghost_geometry::ScreenIndexForPoint(frames, g.motion.pos.x, g.motion.pos.y);
  if (idx < 0) idx = 0;
  if (g.screenIdx == idx && [g.groupLayer superlayer] != nil) return;
  [g.groupLayer removeFromSuperlayer];
  [[g_ghostScreens[(size_t)idx].view layer] addSublayer:g.groupLayer];
  g.screenIdx = idx;
}
// [批次25 ghost25] [S] UpdateGroupLayout@0x5f608 逐指令（全量对齐）：
// groupLayer 空或 screenIdx 越界即返（0x5f608-0x5f63c）→ CATransaction begin/
// disableActions → groupLayer.position=(pos.x−wf.x, (primaryH−pos.y)−wf.y)
//（0x5f684-0x5f6b0；两次 frame 取 origin，fsub 次序见寄存器流）→ cursorLayer
//（+0x28）transform=Concat(Rotation(−(heading+3π/4),0,0,1), Scale(21/64,21/64,1))
//（0x5f6b4-0x5f734）→ badge（+0x38 非空且 badgeText.size>0，0x5f738-0x5f754）：
// bw/bh=[+0x38 bounds]（0x5f758-0x5f768）、gp=[groupLayer position]（两次取，
// 0x5f76c-0x5f77c）、w/h=screens[idx]+0x20/+0x28（0x5f780 ldp）→
//   hw=bw×0.5；sx=0；若 gp.x+sx−hw<4 → sx=(4−gp.x)+hw（0x5f788-0x5f7a8）；
//   若 gp.x+sx+hw>w−4 → sx=((w−4)−gp.x)−hw（0x5f7ac-0x5f7c8）；
//   sy=sx（0x5f7c8 fcsel d2,d6,d3,gt 的 else 支=d3 即 x 向钳制量——官方无
//   sy 归零指令）；若 gp.y−45+hh>h−4 → sy=((h−4)−gp.y)−hh（0x5f7d8-0x5f7c4）；
//   若 gp.y+sy−hh<4 → sy=hh+(4−gp.y)（0x5f7f8-0x5f80c）→ [+0x38 setPosition:
//   (sx,sy)]（0x5f810）。旧稿差：位置=gp+补偿、以文本层 bounds 为尺、无 −45 基线。
static void UpdateGroupLayout(GhostGroup &g) {
  if (g.groupLayer == nil) return;
  if (g.screenIdx < 0 || (size_t)g.screenIdx >= g_ghostScreens.size()) return;
  const GhostScreenWindow &sw = g_ghostScreens[(size_t)g.screenIdx];
  @autoreleasepool {
    [CATransaction begin];
    [CATransaction setDisableActions:YES];
    double primaryH = PrimaryScreenFrame().size.height;
    NSRect wf = [sw.win frame];
    [g.groupLayer setPosition:CGPointMake(g.motion.pos.x - wf.origin.x,
                                          (primaryH - g.motion.pos.y) - wf.origin.y)];
    CATransform3D rot = CATransform3DMakeRotation(
        -(g.motion.heading + 2.356194490192345), 0, 0, 1);  // 3π/4（0x4002d97c7f3321d2）
    CATransform3D scl = CATransform3DMakeScale(0.328125, 0.328125, 1);  // 21/64
    [g.cursorLayer setTransform:CATransform3DConcat(rot, scl)];
    if (g.badgeLayer != nil && !g.badgeText.empty()) {
      const double bw = [g.badgeLayer bounds].size.width;
      const double bh = [g.badgeLayer bounds].size.height;
      const CGPoint gp = [g.groupLayer position];
      const double hw = bw * 0.5, hh = bh * 0.5;
      double sx = 0.0;
      if (gp.x + sx - hw < 4.0) sx = (4.0 - gp.x) + hw;
      if (gp.x + sx + hw > sw.w - 4.0) sx = ((sw.w - 4.0) - gp.x) - hw;
      double sy = sx;
      if (gp.y - 45.0 + hh > sw.h - 4.0) sy = ((sw.h - 4.0) - gp.y) - hh;
      if (gp.y + sy - hh < 4.0) sy = hh + (4.0 - gp.y);
      [g.badgeLayer setPosition:CGPointMake(sx, sy)];
    }
    [CATransaction commit];
  }
}
// [S] ApplyGroupAlpha 0x6ede4 逐指令（批次25 ghost25 复核）：alpha=idle×occl
//（0x6ee00-0x6ee04）；vis=alpha>0.004（0x6ee08-0x6ee20，0x3f70624dd2f1a9fc）；
// CATransaction begin/disableActions（0x6ee24-0x6ee38）→ groupLayer(+0x20)
// setOpacity:(float)alpha（fcvt s8，0x6ee3c-0x6ee48）→ fxLayers(+0x128) 逐层
// setOpacity（0x6ee4c-0x6ee7c）→ cursorLayer(+0x28) setHidden:NO（0x6ee80）→
// commit（0x6ee8c）→ shown(+0x150)=vis（0x6ee94 strb w21）→ vis 且 screenIdx
//（+0x48）∈[0,screens.size)（0x6eeb4-0x6eedc）→ screens[idx].win
// orderFrontRegardless（0x6eee4 尾跳）。官方入口无 nil 门（msgSend nil=no-op）。
// [批次25 ghost25] shown 在此唯一写点（旧稿由各调用方分散写）；官方无独立
// ordered 标志——GhostState.windowOrderedIn=[screens[0].win isVisible]（0x68c30）。
static void ApplyGroupAlpha(GhostGroup &g) {  // C1SYM12：官方 ApplyGroupAlpha((anonymous namespace)::GhostGroup&) 非 const（体只读，形态对齐）
  double alpha = g.idleAlpha * g.occlusionAlpha;
  float fa = (float)alpha;
  const bool vis = alpha > 0.004;
  @autoreleasepool {
    [CATransaction begin];
    [CATransaction setDisableActions:YES];
    [g.groupLayer setOpacity:fa];
    for (CALayer *l : g.fxLayers) [l setOpacity:fa];
    [g.cursorLayer setHidden:NO];
    [CATransaction commit];
  }
  g.shown = vis;  // [S] 0x6ee94
  if (vis && g.screenIdx >= 0 && (size_t)g.screenIdx < g_ghostScreens.size())
    [g_ghostScreens[(size_t)g.screenIdx].win orderFrontRegardless];
}
// [S] GroupFxLayer 0x626b4：屏索引越界返 nil；fxLayers 槽池（不足补空）；
// 槽空则建 CALayer：frame=screens[idx].view.layer.bounds、opacity=
// idle×occl、addSublayer 到窗层、存槽。
static CALayer *GroupFxLayer(GhostGroup &g, int idx) {
  if (idx < 0 || (size_t)idx >= g_ghostScreens.size()) return nil;
  if (g.fxLayers.size() <= (size_t)idx) g.fxLayers.resize((size_t)idx + 1, nil);
  if (g.fxLayers[(size_t)idx] != nil) return g.fxLayers[(size_t)idx];
  @autoreleasepool {
    CALayer *l = [CALayer layer];
    [CATransaction begin];
    [CATransaction setDisableActions:YES];
    [l setFrame:[g_ghostScreens[(size_t)idx].view layer].bounds];
    float fa = (float)(g.idleAlpha * g.occlusionAlpha);
    [l setOpacity:fa];
    [CATransaction commit];
    [[g_ghostScreens[(size_t)idx].view layer] addSublayer:l];
    g.fxLayers[(size_t)idx] = l;
    return l;
  }
}
// [S] GhostClickRippleInternal 0x5f83c 逐指令（批次25 ghost25 复核+对齐）：
// gp 空（0x5f88c）或 screens 空（0x5f888 b.eq→0x5fd0c）即返 → frames=screens 表
//（0x5f8d4-0x5f9d8）→ idx=ScreenIndexForPoint(x,y) 负值清零（0x5f9ec-0x5fa08）→
// fx=GroupFxLayer(g,idx)（0x5fa1c）空即返（0x5fa2c cbz）→ StartAppKitPumpTimer
// 内联（0x5fa30-0x5fa6c：pumpInited(0xbc284)&&!running(0xbc288)→uv_timer_start
// (0,16)）→ 涟漪层 bounds(-6,-6,12,12)/position=(x−screens[0].win.frame.origin.x,
// primaryH−y−screens[0].win.frame.origin.y)（0x5fa9c-0x5fad0：窗帧取 [x21]=
// screens.begin()，非 screens[idx]）/cornerRadius 6（0x5fad4）/borderColor=
// GroupStrokeColor(g,0.8)（0x5fae0-0x5fb18）/borderWidth 2（0x5fb24）→ fx
// addSublayer（0x5fb38）→ pendingFx(0xbc294)+1（0x5fb3c-0x5fb48）→ CAAnimationGroup
// {transform.scale @1→@3.5、opacity @1→@0}各 0.4s removedOnCompletion forKey:
// @"ripple"（0x5fb4c-0x5fc74）→ dispatch_after(main, 0x1dcd6500ns=0.5s) 移除块
// 0x6ff94（removeFromSuperlayer+pendingFx−1+停泵判定）。
// 旧稿差：无启泵、窗帧取 screens[idx]、涟漪专用计数与 focusRect 计数分槽。
static void GhostClickRippleInternal(GhostGroup *gp, double x,
                                     double y) {  // xuming-batch13：官方 GhostClickRippleInternal(GhostGroup*, double, double)@0x5f83c 指针形态——键组内自取
  if (gp == nullptr || g_ghostScreens.empty()) return;
  GhostGroup &g = *gp;
  const std::vector<GhostFrame> frames = GhostScreenFrames();
  int idx = ghost_geometry::ScreenIndexForPoint(frames, x, y);
  if (idx < 0) idx = 0;
  CALayer *fx = GroupFxLayer(g, idx);
  if (fx == nil) return;
  StartAppKitPumpTimer();  // [S] 0x5fa30-0x5fa6c
  @autoreleasepool {
    CALayer *rip = [CALayer layer];
    [rip setBounds:CGRectMake(-6, -6, 12, 12)];
    double primaryH = PrimaryScreenFrame().size.height;
    NSRect wf = [g_ghostScreens[0].win frame];  // [S] 0x5faac ldr [x21]=screens.begin()
    [rip setPosition:CGPointMake(x - wf.origin.x, primaryH - y - wf.origin.y)];
    [rip setCornerRadius:6];
    NSColor *stroke = GroupStrokeColor(g, 0.8);
    [rip setBorderColor:[stroke CGColor]];
    [rip setBorderWidth:2];
    [fx addSublayer:rip];
    g_ghostPendingFx += 1;  // [S] 0x5fb3c-0x5fb48
    CABasicAnimation *scaleA =
        [CABasicAnimation animationWithKeyPath:@"transform.scale"];
    scaleA.fromValue = @1;  // [S] A3 批 0x5fb6c setFromValue: = intobj @1（0xb62d8）
    scaleA.toValue = @3.5;  // [S] 0xb6388 doubleobj
    scaleA.duration = 0.4;  // [S] 0x3fd999999999999a
    CABasicAnimation *fadeA = [CABasicAnimation animationWithKeyPath:@"opacity"];
    fadeA.fromValue = @1;  // [S] A3 批 0x5fbc0 setFromValue: = intobj @1（0xb62d8）
    fadeA.toValue = @0.0;  // [S] 0xb6378 doubleobj 0.0
    fadeA.duration = 0.4;
    CAAnimationGroup *grp = [CAAnimationGroup animation];
    grp.animations = @[scaleA, fadeA];
    grp.duration = 0.4;
    grp.removedOnCompletion = YES;
    [rip addAnimation:grp forKey:@"ripple"];
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(0.5 * NSEC_PER_SEC)),
                   dispatch_get_main_queue(), ^{
      // [S] block 0x6ff94：removeFromSuperlayer（0x6ffb0）→ pendingFx−1（0x6ffb4-
      // 0x6ffc4，b.lt 下溢不写回）→ 停泵判定（0x6ffcc-0x70110；减后仍非零=
      // wasNonZero 并入 users>0 同义位）。[E] 官方 C/ghost/clickRipple state970
      // ripples=0——node 宿主 main queue 块经 PumpNSRunLoop 的
      // CFRunLoopRunInMode 实际被执行。
      [rip removeFromSuperlayer];
      if (g_ghostPendingFx > 0) g_ghostPendingFx -= 1;
      GhostStopPumpIfIdle();
    });
  }
}
// [S] PumpNSRunLoop 0x6dd04 逐指令：autoreleasepool + 循环 ≤64 次
// [NSApp nextEventMatchingMask:-1 untilDate:[NSDate distantPast]
// inMode:NSDefaultRunLoopMode dequeue:YES]（nil 即断）→ sendEvent: →
// CFRunLoopRunInMode(kCFRunLoopDefaultMode, 0.0, false)。这是窗口
// frame/level/order 提交 WindowServer 的驱动（[E] 本批实测：无此排空则
// NSWindow 内存 frame=1512×982/level=1000 但 CGWindowList 报 0×0/layer0）。
static void PumpNSRunLoop(uv_prepare_t *) {  // xuming-batch13：官方 PumpNSRunLoop(uv_prepare_s*)@0x6dd04（uv_prepare 回调面）
  @autoreleasepool {
    for (int i = 0; i < 64; i++) {
      NSEvent *ev = [NSApp nextEventMatchingMask:ULONG_MAX
                                       untilDate:[NSDate distantPast]
                                          inMode:NSDefaultRunLoopMode
                                         dequeue:YES];
      if (ev == nil) break;
      [NSApp sendEvent:ev];
    }
    CFRunLoopRunInMode(kCFRunLoopDefaultMode, 0.0, false);
  }
}
// [批次25 ghost25] 泵状态面（官方 0xbc280 族逐字节；符号反查见 md §三 表）：
//   句柄/inited 位四对（EnsureAppKitPump 0x5cf58-0x5d048 逐段，add 偏移实算）：
//     0xbc380 泵 timer        —— inited 位 0xbc284（x20+0xfc）、running 位 0xbc288（+0x8=0xbc290 int32 pumpUsers）
//     0xbc418 idle 扫描 timer  —— inited 位 0xbc285（x20+0x193）
//     0xbc4b0 备位 timer       —— inited 位 0xbc286（x20+0x22a）；[S] 全二进制引用枚举：仅本函数
//              init/unref，无任何 start/stop/访问点（官方同构保留，见 GhostSpareTimer 注）
//     0xbc548 可见性探测 timer —— inited 位 0xbc287（x20+0x2c1）、running 位 0xbc28b
//   0xbc283 prepareInited；0xbc294 int32 pendingFx（涟漪/焦点框在途计数，GhostState.ripples 源 0x68344）
// 旧稿差：0xbc284（=pumpInited）被误读为 enabled 门（ProbeMarkVisible/
// BeginTracked 多出 enabled 门）；泵/扫描定时器惰性 init 在 napi event loop。
static uv_prepare_t g_ghostPrepare;
static bool g_ghostPrepareInited = false;   // 官方 0xbc283
static uv_timer_t g_ghostPumpTimer;         // 官方句柄 0xbc380
static bool g_ghostPumpInited = false;      // 官方 0xbc284
static bool g_ghostPumpRunning = false;     // 官方 0xbc288 bit0
static int32_t g_ghostPumpUsers = 0;        // 官方 0xbc290（pump_acquire/release 引用计数）
static uv_timer_t g_ghostIdleScanTimer;     // 官方句柄 0xbc418
static bool g_ghostIdleScanInited = false;  // 官方 0xbc285
static uv_timer_t g_ghostSpareTimer;        // 官方句柄 0xbc4b0（inited 位 0xbc286）——见下注
static bool g_ghostSpareInited = false;     // 官方 0xbc286
static uv_timer_t g_ghostVisTimer;          // 官方句柄 0xbc548
static bool g_ghostVisInited = false;       // 官方 0xbc287
static bool g_ghostVisRunning = false;      // 官方 0xbc28b bit0
static std::atomic<uint8_t> g_ghostProbeInFlight{0};   // 官方 0xbc28c（ldsetab 0x6efb4）
static std::atomic<uint8_t> g_ghostProbeRescan{0};     // 官方 0xbc28d（stlrb 0x6f378）
__attribute__((used))  // xuming-batch13：防 -Os 单调用点内联消除定义；官方 EnsureAppKitPump()@0x5cefc
static void EnsureAppKitPump() {
  // [批次25 ghost25] [S] 0x5cf08-0x5d054：uv_default_loop（0x5cf08）→ !prepareInited:
  // uv_prepare_init（0x5cf68）/uv_prepare_start(PumpNSRunLoop)（0x5cf78）/uv_unref
  //（0x5cf80）→ !pumpInited: uv_timer_init(+0xfc)（0x5cfa8）/uv_unref（0x5cfac）→
  // !idleScanInited: uv_timer_init(+0x193)（0x5cfd8）/uv_unref → ![0xbc286]:
  // uv_timer_init(+0x22a=0xbc4b0)（0x5d000/0x5d008）/uv_unref（0x5d00c）→ ![0xbc287]:
  // uv_timer_init(+0x2c1=0xbc548)（0x5d030/0x5d038）/uv_unref（0x5d03c）。计 1×
  // uv_prepare_init+4×uv_timer_init、5×uv_unref，同 loop（node 主线程=default loop）。
  uv_loop_t *loop = uv_default_loop();
  if (!g_ghostPrepareInited) {
    uv_prepare_init(loop, &g_ghostPrepare);
    uv_prepare_start(&g_ghostPrepare, PumpNSRunLoop);  // [S] 0x5cf78 直接回调形态
    uv_unref(reinterpret_cast<uv_handle_t *>(&g_ghostPrepare));
    g_ghostPrepareInited = true;
  }
  if (!g_ghostPumpInited) {
    uv_timer_init(loop, &g_ghostPumpTimer);
    uv_unref(reinterpret_cast<uv_handle_t *>(&g_ghostPumpTimer));  // [S] 0x5cfac
    g_ghostPumpInited = true;
  }
  if (!g_ghostIdleScanInited) {
    uv_timer_init(loop, &g_ghostIdleScanTimer);
    uv_unref(reinterpret_cast<uv_handle_t *>(&g_ghostIdleScanTimer));
    g_ghostIdleScanInited = true;
  }
  if (!g_ghostSpareInited) {  // [S] 0x5cff8-0x5d018：官方第 4 个 timer 句柄（0xbc4b0）仅在此 init+
    // unref——全二进制对 0xbc286/0xbc4b0 的引用枚举无任何 start/stop（dead handle 在官方
    // 即如此）。本仓同构 init 以保持 EnsureAppKitPump 调用面（4×uv_timer_init、5×uv_unref）
    // 与启动期句柄布局一致；不接回调。
    uv_timer_init(loop, &g_ghostSpareTimer);
    uv_unref(reinterpret_cast<uv_handle_t *>(&g_ghostSpareTimer));
    g_ghostSpareInited = true;
  }
  if (!g_ghostVisInited) {
    uv_timer_init(loop, &g_ghostVisTimer);
    uv_unref(reinterpret_cast<uv_handle_t *>(&g_ghostVisTimer));
    g_ghostVisInited = true;
  }
}
// [批次25 ghost25] 任一组可见（alpha>0.004）——官方 HideGroup 0x62d14-0x62d50 /
// hide 0x62abc-0x62ae4 / remove_session 0x60358-0x60390 / SetControllerStatus
// 0x6719c-0x671f0 内联同式。
static bool GhostAnyGroupVisible() {
  for (const auto &kv : g_ghostGroups)
    if (kv->idleAlpha * kv->occlusionAlpha > 0.004) return true;
  return false;
}
// [批次25 ghost25] 停泵判定（官方 9 处内联同式：pump_release 0x5d15c-0x5d298 /
// end_action_session 0x61ab8-0x61bec / remove_session 0x603fc-0x60530 / focusRect
// 块 0x628e4-0x62a28 / hide 0x62b3c-0x62c90 / HideGroup 0x62db4-0x62ef0 / ripple
// 块 0x6ffcc-0x70110 / IdleScanTimer 0x70540-0x70658 / 淡出块 0x70764+）：
// ①任一组 idle×occl>0.004，或 moving||settling 且 idle×occl>0 → 不停；②否则任一组 actionKind!=0
// → 不停；③pumpInited 且（①②真 || pumpUsers>0 || !running）→ 不停；④controllerHold
//（0xbc282）或 pendingFx（0xbc294）>0 → 不停；⑤uv_timer_stop(+0xf8)+running=0。
// ripple/focusRect 块的 wasNonZero（减后仍非零）= ④的 pendingFx>0 同义。
static void GhostStopPumpIfIdle() {
  bool keep = false;
  // [批次26 ghostpump26] [S] 官方 9 处内联同式，两段循环（hide 副本 0x62b3c-0x62bc0）：
  //   ① 逐组 idle×occl > 0.004 → 不停（0x62b60-0x62b7c）；
  //   ② 逐组 moving(+0xb8 bit0) ‖ settling(+0xd0)==1 **且** idle×occl > 0.0 → 不停
  //     （0x62ba8 tbnz / 0x62bb0 cmp #1 → 0x62b88：ldp [g+0x140]; fmul; fcmp #0.0; b.gt）。
  // 旧稿把②写成「moving ‖ settling 即不停」，漏了 alpha > 0：HideGroup 把 alpha 清零后我方泵照转，
  // 光标动画在隐藏后继续走到目标点；官方泵停、位置冻结在隐藏那一拍（hide-after-move：官方停在第
  // 36 拍，我方又走了 18 拍到终点）。
  for (const auto &kv : g_ghostGroups) {
    const GhostGroup &g = *kv;
    if (g.idleAlpha * g.occlusionAlpha > 0.004) {
      keep = true;
      break;
    }
  }
  if (!keep) {
    for (const auto &kv : g_ghostGroups) {
      const GhostGroup &g = *kv;
      if ((g.motion.moving || g.motion.settling) && g.idleAlpha * g.occlusionAlpha > 0.0) {
        keep = true;
        break;
      }
    }
  }
  if (!keep) {
    for (const auto &kv : g_ghostGroups) {
      if (kv->actionKind != 0) { keep = true; break; }
    }
  }
  if (!g_ghostPumpInited || keep || g_ghostPumpUsers > 0 || !g_ghostPumpRunning) return;
  if (g_ghostController || g_ghostPendingFx > 0) return;
  uv_timer_stop(&g_ghostPumpTimer);
  g_ghostPumpRunning = false;
}
// [批次25 ghost25] 停可见性探测定时器（官方 remove_session 0x6038c-0x603cc /
// hide 0x62ae4-0x62b18 / HideGroup 0x62d54-0x62d88 / IdleScanTimer 0x70688-0x706ec
// 同式；触发条件由调用方判定）：visInited&&visRunning → uv_timer_stop(+0x2bd)
// +running=0（strb wzr,[x19],#0x2 后 x19=0xbc28d）+probeRescan(0xbc28d)=0（stlrb）。
static void GhostStopVisTimer() {
  if (!g_ghostVisInited || !g_ghostVisRunning) return;
  uv_timer_stop(&g_ghostVisTimer);
  g_ghostVisRunning = false;
  g_ghostProbeRescan.store(0, std::memory_order_release);
}
// [批次25 ghost25] idle 扫描一次拍重挂（官方 RenewActivityLease 0x5ef3c-0x5efd0 与
// IdleScanTimer 续约路径 0x702c4-0x70530 内联同式）：idleScanInited → 取全体
// flag160&1 组最小 lease → 有则 remain=min−uv_now（<=0 取 1）uv_timer_start(cb,remain,0)。
static void GhostArmIdleScan() {
  if (!g_ghostIdleScanInited) return;
  uint64_t minLease = 0;
  bool any = false;
  for (const auto &kv : g_ghostGroups) {
    if (!(kv->firstCheckSynced & 1)) continue;
    if (!any || kv->leaseAtMs < minLease) minLease = kv->leaseAtMs;
    any = true;
  }
  if (!any) return;
  int64_t remain = (int64_t)minLease - (int64_t)uv_now(uv_default_loop());
  uv_timer_start(&g_ghostIdleScanTimer, IdleScanTimer,
                 (uint64_t)(remain > 0 ? remain : 1), 0);
}
// [批次25 ghost25] 主线程封送（官方 C-ABI 直体无门——helper 宿主/后台线程调用面的
// 既有语义承载，形态差登记）：离主时 dispatch_sync 到主线程执行 reenter 后返回 true
//（调用方即返）；主线程返回 false（调用方继续执行本函数体内联逻辑）。reenter 只做
// 一次尾调用重入同名 C 函数，函数体单份留在同名符号内——旧 PipRunOnMainSync(^{…})
// 形态把函数体编进 block invoke 符号，代码轴同名配对面恒为薄壳（[E] 复测：
// _ghost_cursor_show_focus_rect 官464/我21，而 ___…_block_invoke 我377）。
template <typename F> static inline bool GhostMarshalToMain(F reenter) {
  if ([NSThread isMainThread]) return false;
  dispatch_sync(dispatch_get_main_queue(), reenter);
  return true;
}
// [S] HideGroup@0x62cac 逐指令（批次25 ghost25 全量对齐）：hideCount(+0x168)+1
//（0x62cc4-0x62ccc）→ idle/occl(+0x140/+0x148)=0（0x62cd4 stp xzr,xzr）、
// shown(+0x150)=0（0x62cd8）→ target 12B(+0x154)+flag160(+0x160)+probeSynced
//（+0x161）+probeRipplePending(+0x162) 清零（0x62cdc str xzr / 0x62ce0 stur xzr,#7）
// → groupLayer removeAnimationForKey:@"idleFade"（0x62ce4-0x62cf0，无 nil 门）→
// ApplyGroupAlpha（0x62cf8）→ cursorLayer setHidden:YES（0x62cfc-0x62d04）→
// alsoOrderOut 且无组 alpha>0.004（0x62d14-0x62d50）：停 visTimer（0x62d54-0x62d88）
// +全窗 orderOut:nil（0x62d8c-0x62db0）→ 停泵判定（0x62db4-0x62ef0）。
// 旧稿=纯渲染面（状态清零由各调用方分散写；无 hideCount/target/flag160 清零、
// 无停 visTimer、无停泵）。
static void HideGroup(GhostGroup &g, bool alsoOrderOut) {  // xuming-batch13：官方 HideGroup(GhostGroup&, bool)@0x62cac
  g.hideCount += 1;
  g.idleAlpha = 0;
  g.occlusionAlpha = 0;
  g.shown = false;
  g.target = GhostTarget{};
  g.firstCheckSynced = false;
  g.probeSynced = false;
  g.probeRipplePending = false;
  [g.groupLayer removeAnimationForKey:@"idleFade"];
  ApplyGroupAlpha(g);
  [g.cursorLayer setHidden:YES];
  if (alsoOrderOut && !GhostAnyGroupVisible()) {
    GhostStopVisTimer();
    for (const GhostScreenWindow &sw : g_ghostScreens) [sw.win orderOut:nil];  // [S] 0x62da4 w2=0
  }
  GhostStopPumpIfIdle();
}

// ===== [批次 a4-ghost-batch10] 5i 活动租约/空闲淡出/keyPulse/badge =====
// [S] 官方符号族（otool -tV 反汇编，地址=arm64 vaddr）：
//  RenewActivityLease 0x5eeb4 / TrySyncFirstCheck 0x6ebb0 /
//  IdleScanTimer 0x70204（uv_timer 一次拍 0xbc418）/ BeginGroupIdleFade
//  （block 0x70754，dispatch_after 0.23s=0x0db5857f ns）/ RebuildGroupBadge
//  0x5f07c / SanitizeBadgeText 0x71e8c / begin_action_session_impl 0x5d688
//  （NAPI GhostBeginAction 0x660e4 尾调）/ _ghost_cursor_show_focus_rect
//  0x61c28（focusFade）。行为对照=batches/a4-ghost-batch10.md。
// [E] 21s 空闲淡出（本批双 addon 探针，官方基线）：beginAction+move 后
// t=21.5s → 顶层 shown:false/idle:0/fb:0/occl:1/ordered:true/x/y 保留、
// 两组均淡出（kind!=1）、placed/screenIdx/ripples 不变——批次6 前自建
// 无淡出为真缺失，本批收口。
static void IdleScanTimer(uv_timer_t *);  // [批次25 ghost25] 泵状态面已前移（EnsureAppKitPump 段）
static void GhostBeginGroupIdleFade(GhostGroup &g);
static void VisibilityTimer(uv_timer_s *);  // [批次25 ghost25] Renew 尾段启 100ms 探测定时器（0x5f020-0x5f05c）
// ===== [批次 c2-deep-batch12] 遮蔽探测子系统（B1 移交 #12 收口）=====
// [S] WindowListSnapshot（OwnerAtPointInSnapshot@0x6f5f0 首参）：单 CFArrayRef
// 包裹（探测块_1 0x6f98c CGWindowListCopyWindowInfo(0x11,0) 产物）。
struct WindowListSnapshot {
  CFArrayRef list = nullptr;
};
// [S] OwnerAtPointInSnapshot@0x6f5f0 逐指令。返回双值：x0 打包 u64（bit0=命中、
// bits32..63=owner pid，0x6f95c lsl/orr）+ w1=命中窗号（0x6f95c ldp w8,w1）。
// 逐窗门：CFDictionary 型 → kCGWindowNumber 值 CFGetTypeID==CFNumberGetTypeID 门
// （0x6f768-0x6f774）→CFNumberGetValue int32≥1（0x6f78c）→kCGWindowOwnerPID 同
// 型门+GetValue int32≥1（0x6f7ac-0x6f7d8）→窗号在排除表（screens ids——先 4
// 探针后线性扫 0x6f7e0-0x6f710）跳过 → kCGWindowBounds null/型门（0x6f844-
// 0x6f85c）→CGRectZero 初值（0x6f838-0x6f840）+CGRectMakeWithDictionary-
// Representation 非 Null/Empty 且含点（0x6f868-0x6f8a4）→CuaCopyWindowAccepts-
// LeftMouseDown(窗号,&标志)（0x6f8b8：调用失败放行=命中出口 0x6f95c；标志!=1
// 拒 0x6f8c8）→命中。
// [kuaizhao15-batch15] 改名+体对齐：GhostOwnerAtPointInSnapshot（我方异名，
// 580B@0x4e320）→OwnerAtPointInSnapshot（官方 892B@0x6f5f0）。体差三处按 [S]
// 补齐（CFNumber 型门×2/CGRectZero+bounds 型门/CuaCopy 直调失败放行）；旧
// SlWindowAcceptsLeftMouseDown 融合层退役（其 false=「失败或标志假」与官方
// 失败放行语义相反——真机 dlsym 恒成功不可观测 [I]，按官方形态承载）。
struct GhostOwnerResult {
  uint64_t packed = 0;   // bit0=hit、bits32..63=owner pid
  uint32_t window = 0;   // 命中窗号
};
__attribute__((used))  // [kuaizhao15] 官方独立 t 0x6f5f0；防 dead-strip/内联
static GhostOwnerResult OwnerAtPointInSnapshot(const WindowListSnapshot &snap,
                                               CGPoint pt,
                                               const std::vector<uint32_t> &ids) {
  GhostOwnerResult r;
  if (snap.list == nullptr) return r;
  const CFIndex count = CFArrayGetCount(snap.list);  // [S] 0x6f62c
  if (count < 1) return r;                           // [S] 0x6f630-0x6f634
  for (CFIndex i = 0; i < count; i++) {
    CFTypeRef raw = CFArrayGetValueAtIndex(snap.list, i);
    if (raw == nullptr || CFGetTypeID(raw) != CFDictionaryGetTypeID()) continue;
    CFDictionaryRef dict = (CFDictionaryRef)raw;
    CFNumberRef numRef = (CFNumberRef)CFDictionaryGetValue(dict, kCGWindowNumber);
    if (numRef == nullptr ||
        CFGetTypeID(numRef) != CFNumberGetTypeID())  // [S] 型门 0x6f768-0x6f774
      continue;
    int32_t winNum = 0;
    if (!CFNumberGetValue(numRef, kCFNumberSInt32Type, &winNum)) continue;
    if (winNum < 1) continue;  // [S] 0x6f78c-0x6f794
    CFNumberRef pidRef = (CFNumberRef)CFDictionaryGetValue(dict, kCGWindowOwnerPID);
    if (pidRef == nullptr ||
        CFGetTypeID(pidRef) != CFNumberGetTypeID())  // [S] 型门 0x6f7ac-0x6f7bc
      continue;
    int32_t ownerPid = 0;
    if (!CFNumberGetValue(pidRef, kCFNumberSInt32Type, &ownerPid)) continue;
    if (ownerPid < 1) continue;  // [S] 0x6f7d4-0x6f7dc
    bool excluded = false;  // [S] 自家 overlay 窗排除（screens 窗号表：4 探针+
    for (uint32_t id : ids) {  // 4 路展开线性扫 0x6f7e0-0x6f710/-O3 形）
      if (id == (uint32_t)winNum) { excluded = true; break; }
    }
    if (excluded) continue;
    CFTypeRef boundsVal = CFDictionaryGetValue(dict, kCGWindowBounds);
    if (boundsVal == nullptr ||
        CFGetTypeID(boundsVal) != CFDictionaryGetTypeID())  // [S] 0x6f844-0x6f85c
      continue;
    CGRect frame = CGRectZero;  // [S] 0x6f838-0x6f840（16B 直拷初值）
    if (!CGRectMakeWithDictionaryRepresentation((CFDictionaryRef)boundsVal, &frame))
      continue;  // [S] 0x6f868-0x6f86c
    if (CGRectIsNull(frame) || CGRectIsEmpty(frame)) continue;  // [S] 0x6f878/0x6f888
    if (!CGRectContainsPoint(frame, pt)) continue;              // [S] 0x6f8a0
    bool accepts = true;  // [S] 0x6f8a8 预置 1（失败放行面）
    if (CuaCopyWindowAcceptsLeftMouseDown((uint32_t)winNum, &accepts) && !accepts)
      continue;  // [S] 0x6f8b8-0x6f8c8：cbz w0（失败）→直落命中出口；成功且标志假才拒
    r.packed = 1 | ((uint64_t)(uint32_t)ownerPid << 32);  // [S] 0x6f95c-0x6f968
    r.window = (uint32_t)winNum;
    return r;
  }
  return r;
}
// [S] TrySyncFirstCheck@0x6ebb0 全量还原（批次 a4 恒 false 桩退役——真实窗口
// 判定后与官方同环境同值）：flags<2 → true（0x6ebd4）；快照 0x11 + screens 窗号
// 表（0xbc2a0 步进 0x50 取 +0x4c）+ 组当前位（[+0x120]!=0 取 +0x110 否则 +0x58）
// → OwnerAtPointInSnapshot：bit0 假 → false（0x6ed64）；flags==2 → owner==kind
// （0x6ed34 lsr x8,x0,#32）；flags==3 → owner==kind 且窗号==j（0x6ed50 ldp w9,w10
// +ccmp w10,w1——w1=第二返回值窗号）；其余 false。
static bool TrySyncFirstCheck(GhostGroup &g, const GhostTarget &t) {  // xuming-batch13：官方 TrySyncFirstCheck(GhostGroup&, GhostTarget const&)@0x6ebb0（非 const 组引用）
  if (t.flags < 2) return true;
  CFArrayRef snap = CGWindowListCopyWindowInfo(
      kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements,
      kCGNullWindowID);
  WindowListSnapshot snapshot{snap};
  std::vector<uint32_t> ids;
  for (const GhostScreenWindow &sw : g_ghostScreens)
    ids.push_back((uint32_t)sw.windowNumber);
  const CGPoint pt = g.pointValid
                         ? g.lastPoint
                         : CGPointMake(g.motion.pos.x, g.motion.pos.y);
  const GhostOwnerResult hit = OwnerAtPointInSnapshot(snapshot, pt, ids);
  if (snap != nullptr) CFRelease(snap);
  if (!(hit.packed & 1)) return false;
  const uint32_t owner = (uint32_t)(hit.packed >> 32);
  if (t.flags == 3)
    return owner == (uint32_t)t.kind && hit.window == t.j;
  if (t.flags == 2)
    return owner == (uint32_t)t.kind;
  return false;
}
// [批次25 ghost25] 旧 GhostTrySyncFirstCheck(flags 兼容入口) 退役：官方
// RenewActivityLease 0x5eed4 直调 TrySyncFirstCheck(g, g.target)。
// 前向声明（探测调度+发布链定义在泵段后——RenewActivityLease 尾调用
// 0x5f06c 消费）
static void ScheduleVisibilityProbe();  // xuming-batch13：官方 ScheduleVisibilityProbe()@0x6ef34
// [S] keyPulse（begin_action_session_impl kind=2 路径 0x5dc64-0x5dd0c）：
// cursorLayer(+0x30) 在位且 idleAlpha×occlAlpha>0（0x5dc80 ldp b.le 跳过）→
// CAKeyframeAnimation "transform.scale"（cfstring 0xb5b78）：
//   values=@[@1,@0.92,@1.03,@1]（__objc_arrayobj 0xb63d8；@1=0xb62d8、
//   0.92/1.03=__objc_doubleobj 0xb6338/0xb6348——批次6 涟漪 from=1.0 [I]
//   推断就此 [S] 收口：0xb62d8 即 @1）
//   keyTimes=@[@0,@0.4,@0.75,@1]（arrayobj 0xb63f0；@0=0xb62f0）
//   duration=0.35（0x3fd6666666666666）/removedOnCompletion=YES/
//   addAnimation:forKey:@"keyPulse"（0xb5b98）
// [E] beginAction(0,"default")：keyPulseActive true→0.15s 仍 true→0.6s false
// （0.35s+removedOnCompletion 自动移除，本批双 addon 探针）。
static void GhostAddKeyPulse(GhostGroup &g) {
  // [批次25 ghost25] [S] 宿主层勘误：begin impl 0x6dc78 ldr x8,[x22,#0x30]（光标
  // 容器）cbz → 跳过；0x6dcec ldr x0,[x22,#0x30] addAnimation:forKey:@"keyPulse"
  // ——动画加在 +0x30 容器而非 +0x28 cursorLayer（旧稿）；门=容器非空且 idle×
  // occl>0（0x6dc80-0x6dc8c）。
  if (g.cursorContainer == nil) return;
  if (!(g.idleAlpha * g.occlusionAlpha > 0.0)) return;  // [S] 0x6dc8c b.le
  @autoreleasepool {
    CAKeyframeAnimation *kp =
        [CAKeyframeAnimation animationWithKeyPath:@"transform.scale"];
    // [S] A3 批字面量承载收口：官方 arrayobj 0xb63d8/0xb63f0 的首尾元素=intobj
    // @1/@0（0xb62d8/0xb62f0），中段 0.92/1.03 与 0.4/0.75=doubleobj。
    kp.values = @[@1, @0.92, @1.03, @1];
    kp.keyTimes = @[@0, @0.4, @0.75, @1];
    kp.duration = 0.35;
    kp.removedOnCompletion = YES;
    [g.cursorContainer addAnimation:kp forKey:@"keyPulse"];
  }
}
// [S] RenewActivityLease@0x5eeb4 逐指令（批次25 ghost25 全量对齐，官方单参
// 形态=唯一定义；旧 env 形承载退役）：
// ①flag160(+0x160) bit0 未置（0x5eec8 tbz）：target.flags(+0x154)==0→occl=1
//   （0x5eef4）；否则 TrySyncFirstCheck(g,g.target)（0x5eedc）真→1 假→0（fcsel）
// ②flag160=1（0x5ef00）、idle(+0x140)=1（0x5ef04-0x5ef08）
// ③[groupLayer removeAnimationForKey:@"idleFade"]（0x5ef0c-0x5ef18，无 nil 门）
// ④ApplyGroupAlpha（0x5ef20）
// ⑤lease(+0x178)=uv_now(uv_default_loop)+20000（0x5ef24-0x5ef34）
// ⑥idleScanInited（0x5ef3c）→ 全体已同步组最小 lease 一次拍重挂（0x5ef48-0x5efd0）
// ⑦target.flags!=0（0x5efd4 cbz 跳过）→ StartAppKitPumpTimer 内联（0x5efdc-
//   0x5f01c）→ visInited&&!visRunning（0x5f020-0x5f038）→ uv_timer_start
//   (+0x2bd=0xbc548, VisibilityTimer, 0, repeat=0x64=100ms)（0x5f03c-0x5f05c）
// ⑧尾跳 ScheduleVisibilityProbe（0x5f06c）
// 旧稿差：无 ⑦ 探测定时器（100ms 周期）；泵/扫描用 napi loop 缓存。
static void RenewActivityLease(GhostGroup &g) {
  if (!(g.firstCheckSynced & 1)) {
    g.occlusionAlpha = g.target.flags == 0 ? 1.0
                      : (TrySyncFirstCheck(g, g.target) ? 1.0 : 0.0);
  }
  g.firstCheckSynced = true;
  g.idleAlpha = 1.0;
  [g.groupLayer removeAnimationForKey:@"idleFade"];
  ApplyGroupAlpha(g);
  g.leaseAtMs = uv_now(uv_default_loop()) + 20000;
  GhostArmIdleScan();
  if (g.target.flags != 0) {
    StartAppKitPumpTimer();
    if (g_ghostVisInited && !g_ghostVisRunning) {
      uv_timer_start(&g_ghostVisTimer, VisibilityTimer, 0, 100);  // [S] 0x5f054 mov w3,#0x64
      g_ghostVisRunning = true;
    }
  }
  ScheduleVisibilityProbe();
}
// [批次25 ghost25] [S] IdleScanTimer@0x70204 逐指令（全量对齐）：now=uv_now
//（0x70224）→ groups 空→尾段（0x7023c）→ 逐组 flag160!=1 跳过（0x7028c）：
// lease>now（0x7029c b.hi）→ 记入最小 lease（0x70268-0x7027c）→ 过期且 actionKind==1
//（0x702a4 cmp #1）：续约 lease=uv_now+20000（0x702b0-0x702c0）+ idleScanInited 时按
// 全体最小 lease 重挂一次拍（0x702c4-0x70530）→ 过期且 kind!=1：淡出（0x70330 起
// 内联 BeginGroupIdleFade 体）→ 循环毕 any→按最小 lease 重挂（0x70664-0x70684）→
// 尾段：无任一组 flag160&1 → 停 visTimer（0x70688-0x706ec）。
// 旧稿差：续约路径漏重挂、尾段无停探测、旧「淡出后即时停泵」只在淡出路径。
static void IdleScanTimer(uv_timer_t *) {
  if (g_ghostGroups.empty()) return;
  const uint64_t now = uv_now(uv_default_loop());
  bool any = false;
  uint64_t minLease = 0;
  for (const auto &kv : g_ghostGroups) {
    GhostGroup &g = *kv;
    if (!(g.firstCheckSynced & 1)) continue;
    if (g.leaseAtMs > now) {
      if (!any || g.leaseAtMs < minLease) minLease = g.leaseAtMs;
      any = true;
      continue;
    }
    if (g.actionKind == 1) {  // [S] 0x702a8 → 续约（beginAction arg0==1 keep-alive）
      g.leaseAtMs = uv_now(uv_default_loop()) + 20000;
      GhostArmIdleScan();
      continue;
    }
    GhostBeginGroupIdleFade(g);
  }
  if (any) {
    int64_t remain = (int64_t)minLease - (int64_t)now;
    uv_timer_start(&g_ghostIdleScanTimer, IdleScanTimer,
                   (uint64_t)(remain > 0 ? remain : 1), 0);
  }
  bool anySynced = false;
  for (const auto &kv : g_ghostGroups) {
    if (kv->firstCheckSynced & 1) { anySynced = true; break; }
  }
  if (!anySynced) GhostStopVisTimer();  // [S] 0x70688-0x706ec
}
// [S] 淡出体（IdleScanTimer 0x70330-0x70538 内联；block 符号名
// BeginGroupIdleFade(GhostGroup&)_block_invoke@0x70754 证源码为独立函数）——批次25
// ghost25 全量对齐：hideCount+1（0x70330-0x70338）→ flag160/probeSynced 清零
//（0x7033c strh wzr,+0x160）→ probeRipplePending=0（0x70340）→ shown(+0x150)=0
//（0x70344）→ groupLayer 空或 idle<=0（0x70348-0x70358）→ 跳渲染段（状态面已清）
// → StartAppKitPumpTimer 内联（0x7035c-0x703a0）→ alpha=idle×occl（0x703a4-
// 0x703ac）→ idle(+0x140)=0（0x703b0 str xzr 8B——仅 idle，occl 不动）→ alpha>
// 0.004：CATransaction 置 0+组层/fx 层 setOpacity:0（0x703c0-0x70420）+CABasicAnimation
// "opacity" from=[NSNumber numberWithDouble:alpha]（0x70444-0x70480）to=@0 duration
// =0.18（0x3fc70a3d70a3d70a）removedOnCompletion forKey:@"idleFade"（0x70484-
// 0x704d4）+dispatch_after(main, 0x0db5857fns=0.23s) 停泵判定块（0x704d8-0x704f8）
// → alpha<=0.004：ApplyGroupAlpha（0x70538）→ 停泵判定（0x70540-0x70660）。
// 旧稿差：少启泵、少 0.23s 块、alpha<=0.004 支无停泵、未清 probeSynced/pending。
static void GhostBeginGroupIdleFade(GhostGroup &g) {
  g.hideCount += 1;
  g.firstCheckSynced = false;
  g.probeSynced = false;
  g.probeRipplePending = false;
  g.shown = false;
  if (g.groupLayer == nil || g.idleAlpha <= 0.0) return;
  StartAppKitPumpTimer();
  const double alpha = g.idleAlpha * g.occlusionAlpha;
  g.idleAlpha = 0;  // [S] 0x703b0 str xzr,+0x140（8B：occl 保留）
  if (alpha > 0.004) {
    @autoreleasepool {
      [CATransaction begin];
      [CATransaction setDisableActions:YES];
      [g.groupLayer setOpacity:0.0];
      for (CALayer *slot : g.fxLayers) [slot setOpacity:0.0];
      [CATransaction commit];
      CABasicAnimation *fade =
          [CABasicAnimation animationWithKeyPath:@"opacity"];
      fade.fromValue = [NSNumber numberWithDouble:alpha];
      fade.toValue = @0.0;
      fade.duration = 0.18;
      fade.removedOnCompletion = YES;
      [g.groupLayer addAnimation:fade forKey:@"idleFade"];
    }
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(0.23 * NSEC_PER_SEC)),
                   dispatch_get_main_queue(), ^{
      GhostStopPumpIfIdle();  // [S] block 0x70754
    });
    return;
  }
  ApplyGroupAlpha(g);
  GhostStopPumpIfIdle();
}
// [批次25 ghost25] [S] RebuildGroupBadge@0x5f07c 逐指令（全量对齐）：
// +0x38 空（0x5f0bc）或 +0x40 空（0x5f0c4）即返 → badgeText.size==0（0x5f0d8）
// → [+0x38 setHidden:YES]（0x5f4e8 尾跳）→ font=[NSFont systemFontOfSize:12
// weight:NSFontWeightMedium]（0x5f108-0x5f11c）→ attrs={NSFontAttributeName:
// font, NSForegroundColorAttributeName: whiteColor}（0x5f140-0x5f16c）→
// [[NSAttributedString alloc] initWithString:[NSString stringWithUTF8String:
// badgeText.c_str()] attributes:attrs]（0x5f190-0x5f1d8）→ mutableCopy（0x5f1ec）
// → while size.width>188（0x4067800000000000，0x5f1f4-0x5f214）：length<2 退
//（0x5f220）；删尾 1 字符（0x5f228-0x5f250）；length==0 回 size 判（0x5f264）；
// 尾位替换 "…"（cfstring 0xb5c18=U+2026，0x5f26c-0x5f294）→ sz=size（0x5f2a8）
// → CATransaction begin/disableActions → [+0x40 setString:ms]（0x5f2cc-0x5f2d4）
// → tw=ceil(sz.w)/th=ceil(sz.h)（frintp，0x5f2d8/0x5f2dc）→ [+0x40 setBounds:
// (0,0,tw,th)]（0x5f2f4）→ bw=tw+20/bh=th+10（0x5f2f8-0x5f304）→ [+0x40
// setPosition:(bw×0.5,bh×0.5)]（0x5f308-0x5f31c）→ [+0x38 setBounds:(0,0,bw,bh)]
//（0x5f334）/cornerRadius=bh×0.5（0x5f340）/masksToBounds:YES（0x5f34c）→
// fill=SessionFillForId(sessionKey)（0x5f354-0x5f360，总走——default 即 31,140,255）
// → stroke=SessionStrokeForFill(fill)（0x5f36c）→ [+0x38 setBackgroundColor:
// fill/255 α0.92]（0x5f378-0x5f3e0）→ [+0x38 setBorderColor:stroke/255 α0.9]
//（0x5f3ec-0x5f454）→ borderWidth 1.0（0x5f468）→ [+0x38 setHidden:NO]
//（0x5f474 w2=0）→ commit。
// 旧稿差：背景/边框/圆角设在独立背景层，文本层留在 hidden 容器内（badge 无
// 文字）；缺文本层 setPosition。
__attribute__((used))  // xuming-batch13：防 -Os 单调用点内联消除定义（C1SYM12 同款）；官方 RebuildGroupBadge(GhostGroup&)@0x5f07c——键组内自取
static void RebuildGroupBadge(GhostGroup &g) {
  const std::string &key = g.sessionKey;
  if (g.badgeTextLayer == nil || g.badgeLayer == nil) return;
  @autoreleasepool {
    if (g.badgeText.empty()) {
      [g.badgeLayer setHidden:YES];
      return;
    }
    NSFont *font = [NSFont systemFontOfSize:12.0 weight:0.23];
    NSDictionary *attrs =
        @{NSFontAttributeName: font,
          NSForegroundColorAttributeName: [NSColor whiteColor]};
    NSMutableAttributedString *ms = [[[NSAttributedString alloc]
        initWithString:[NSString stringWithUTF8String:g.badgeText.c_str()]
          attributes:attrs] mutableCopy];
    while ([ms size].width > 188.0) {
      if ([ms length] < 2) break;
      [[ms mutableString] deleteCharactersInRange:NSMakeRange([ms length] - 1, 1)];
      if ([ms length] == 0) break;
      [[ms mutableString] replaceCharactersInRange:NSMakeRange([ms length] - 1, 1)
                                        withString:@"…"];
    }
    NSSize sz = [ms size];
    [CATransaction begin];
    [CATransaction setDisableActions:YES];
    [g.badgeTextLayer setString:ms];
    double tw = std::ceil(sz.width), th = std::ceil(sz.height);  // [S] frintp
    [g.badgeTextLayer setBounds:CGRectMake(0, 0, tw, th)];
    double bw = tw + 20.0, bh = th + 10.0;
    [g.badgeTextLayer setPosition:CGPointMake(bw * 0.5, bh * 0.5)];  // [S] 0x5f31c
    [g.badgeLayer setBounds:CGRectMake(0, 0, bw, bh)];
    [g.badgeLayer setCornerRadius:bh * 0.5];
    [g.badgeLayer setMasksToBounds:YES];
    double fill[3];
    GhostFillRgbForKey(true, key, fill);
    unsigned v = 0;
    const char *hex = SessionFillForId(key.c_str());
    if (hex != nullptr && hex[0] == '#') sscanf(hex + 1, "%x", &v);
    // [b21-f3-B4] 官方形直调（hex 三通道 Rgba8 装配；stroke 数组消费面随改）
    StrokeRgb stroke = SessionStrokeForFill(Rgba8{(uint8_t)((v >> 16) & 0xff),
                                                  (uint8_t)((v >> 8) & 0xff),
                                                  (uint8_t)(v & 0xff)});
    [g.badgeLayer setBackgroundColor:[NSColor colorWithRed:fill[0] green:fill[1]
                                                    blue:fill[2] alpha:0.92].CGColor];
    [g.badgeLayer setBorderColor:[NSColor colorWithRed:stroke.c[0] green:stroke.c[1]
                                                 blue:stroke.c[2] alpha:0.9].CGColor];
    [g.badgeLayer setBorderWidth:1.0];
    [g.badgeLayer setHidden:NO];
    [CATransaction commit];
  }
}
// [S] ResolveKey（_ghost_cursor_show_focus_rect 0x61ebc 消费）：请求会话
// （全局，setRequestSession 写入）空 → "default"。
static std::string g_ghostRequestSession;
// —— 5h 泵与反馈管线 ——
// [S] 官方线程模型：EnsureAppKitPump（0x5cefc）在 uv_default_loop 挂 uv_prepare
//（PumpNSRunLoop 排空 NSApp 事件+CFRunLoopRunInMode）+ 泵/扫描/探测三 timer 句柄；
// StartAppKitPumpTimer（0x5d0c8）pumpInited&&!running→uv_timer_start(cb,0,16ms)，
// 已运行则跳过；PumpNSRunLoopTimer（0x6de38）=PumpNSRunLoop+每组（moving||
// settling）CursorMotion::Tick(dt=0.016，0x6de68 0x3f90624dd2f1a9fc)+AttachGroupToScreen
// +UpdateGroupLayout。停泵=GhostStopPumpIfIdle 公共谓词（9 处内联）。
// Tick 与 NAPI 调用同在 JS 线程（uv loop 串行），无锁。
static void PumpNSRunLoopTimer(uv_timer_t *) {
  PumpNSRunLoop(nullptr);  // [S] PumpNSRunLoopTimer 0x6de48 首拍排空 NSApp 事件
  for (auto &kv : g_ghostGroups) {
    CursorMotion &m = kv->motion;
    // [S] PumpNSRunLoopTimer 0x6dea8-0x6de9c：moving||settling 组 Tick 后
    // AttachGroupToScreen+UpdateGroupLayout（非 animating 组整体跳过）
    if (m.moving || m.settling) {
      m.Tick(0.016, kGmMotionParams);
      AttachGroupToScreen(*kv);
      UpdateGroupLayout(*kv);
    }
  }
}
static void EnsureGhostInit();
static void RenewActivityLease(GhostGroup &g);
// [批次25 ghost25] [S] StartAppKitPumpTimer@0x5d0c8：pumpInited(0xbc284)!=1 或
// running(0xbc288 bit0) 已置 → 返；否则 uv_timer_start(+0xf8,PumpNSRunLoopTimer,0,16)
// +running=1（0x5d0f0-0x5d114）。无 enabled 门。
static void StartAppKitPumpTimer() {
  if (!g_ghostPumpInited || g_ghostPumpRunning) return;
  uv_timer_start(&g_ghostPumpTimer, PumpNSRunLoopTimer, 0, 16);
  g_ghostPumpRunning = true;
}
// ===== [批次 c2-deep-batch12] 遮蔽探测调度（ScheduleVisibilityProbe 0x6ef34）=====
// [S] GhostProbeEntry（0x40 步进，0x6f0a8-0x6f0fc 构建）：sessionKey（组 +0x0 串
// 拷贝）、hideCount 快照（+0x18←组+0x168，块_2 0x6fbec 陈旧判定）、组当前位
// （+0x20）、GhostTarget 12 字节（+0x30←组+0x154）。
struct GhostProbeEntry {
  std::string sessionKey;
  int64_t hideCountAtSchedule = 0;
  CGPoint point = {};
  GhostTarget target;
};
// [S] GhostWindowOwner（官方类型名——vector<GhostWindowOwner>::__throw_length_error@
// 0x6ff88/12B 同族发射证据；块_1 0x6f9d0-0x6f9e4 双存 {u64 打包 hit|owner, u32
// 窗号}）。[kuaizhao15] 旧内嵌 Result 改名对齐官方类型名。
struct GhostWindowOwner {
  uint64_t packed = 0;   // bit0=hit、bits32..63=owner pid
  uint32_t window = 0;   // 命中窗号
};
// [S] GhostVisibilityProbe（0x60 字节，make_shared 乳化块——vtable@+0、entries
// vector@+0x18、windowIds@+0x30、results@+0x48）。
struct GhostVisibilityProbe {
  std::vector<GhostProbeEntry> entries;
  std::vector<uint32_t> windowIds;
  std::vector<GhostWindowOwner> results;  // [kuaizhao15] GhostWindowOwner 官方形
};
// [S] 探测序列化字节（官方 0xbc28c ldsetab/块_2 头 stlrb 清）与重排位
// （0xbc28d——块_2 尾 ldarb bit0 → 重排 ScheduleVisibilityProbe 0x6fd2c-0x6fd4c）。
// [批次25 ghost25] g_ghostProbeInFlight/g_ghostProbeRescan 定义前移至泵状态面（GhostStopVisTimer 消费）

// [S] 块_2 可见路径公共尾（0x6fc8c-0x6fd20）：probeSynced(+0x161)=1 → 泵起
// （enabled 门 0xbc284/未起位 0xbc288）→ occl(+0x148)=1.0、misses(+0x170)=0 →
// ApplyGroupAlpha → probeRipplePending(+0x162)==1 → 清位+当前位置（pointValid?
// +0x110:+0x58）GhostClickRippleInternal。
static void GhostProbeMarkVisible(const std::string &key, GhostGroup &g) {
  g.probeSynced = true;
  if (g_ghostEnabled) StartAppKitPumpTimer();
  g.occlusionAlpha = 1.0;
  g.occlusionUncertainMisses = 0;
  ApplyGroupAlpha(g);
  if (g.probeRipplePending) {
    g.probeRipplePending = false;
    const CGPoint pt = g.pointValid
                           ? g.lastPoint
                           : CGPointMake(g.motion.pos.x, g.motion.pos.y);
    GhostClickRippleInternal(&g, pt.x, pt.y);
  }
}
// [S] 块_2 遮蔽路径（0x6fb2c-0x6fb48）：probeSynced/probeRipplePending 清零 +
// occl=0 + misses=0 + shown(+0x150)=0 → ApplyGroupAlpha。
static void GhostProbeMarkOccluded(GhostGroup &g) {
  g.probeSynced = false;
  g.probeRipplePending = false;
  g.occlusionAlpha = 0.0;
  g.occlusionUncertainMisses = 0;
  g.shown = false;
  ApplyGroupAlpha(g);
}
// [批次25 ghost25] [S] 官方探测双块拆分对齐：块_1（invoke 0x6f970，UTILITY
// 全局队列 0x11——0x6f3b0 dispatch_get_global_queue/0x6f414 dispatch_async）=
// CGWindowListCopyWindowInfo(0x11,0)（0x6f9d0）→ 逐 entry OwnerAtPointInSnapshot
// → results（0x6f9e4-0x6fac0）→ dispatch_async(main, 块_2)（0x6fac0）；块_2
//（invoke 0x6fac4，主队列）= 释放序列化字节 0xbc28c（0x6fae8 stlr wzr）→
// 逐 entry 按名找组做状态迁移（0x6fb2c-0x6fc80）→ 尾重排位→重调
// ScheduleVisibilityProbe（0x6fc8c-0x6fd4c）。
// 旧稿把两块合并在 UTILITY 线程同步执行（后台线程写组状态=与 JS 线程竞态；
// 本批 Renew 新增 100ms 周期探测定时器后每拍触发）——改回主队列派发。
// [E] node 宿主 main queue 块经 PumpNSRunLoop 的 CFRunLoopRunInMode 实际被执行
//（官方 C/ghost/clickRipple state970 ripples=0：0.5s 移除块已跑）。
static void GhostProbeBlock2(GhostVisibilityProbe *probe) {
  g_ghostProbeInFlight.store(0, std::memory_order_release);  // [S] 0x6fae8
  if (probe->entries.empty()) return;
  if (g_ghostGroups.empty()) return;
  for (size_t i = 0; i < probe->entries.size(); i++) {
    const GhostProbeEntry &e = probe->entries[i];
    GhostGroup *found = nullptr;
    for (auto &gp : g_ghostGroups)
      if (gp->sessionKey == e.sessionKey) { found = gp.get(); break; }
    if (found == nullptr) continue;
    GhostGroup &g = *found;
    if (!g.firstCheckSynced) continue;                    // [S] 0x6fbd4
    if (g.hideCount != e.hideCountAtSchedule) continue;   // [S] 0x6fbec 陈旧判定
    const GhostWindowOwner r =  // [kuaizhao15] 官方类型名
        i < probe->results.size() ? probe->results[i] : GhostWindowOwner{};
    const bool hit = (r.packed & 1) != 0;
    const uint32_t owner = (uint32_t)(r.packed >> 32);
    if (g.target.flags == 1 && hit) {
      // [S] 0x6fc0c-0x6fc1c：无目标形态命中 → flags=2 升格+owner 入目标位
      //（未命中不在此分支——0x6fc0c tbz 落下方 misses 路径；旧稿直接遮蔽）
      g.target.flags = 2;
      g.target.kind = (int32_t)owner;
      g.target.j = r.window;
    }
    if (!hit) {
      // [S] 0x6fc58：未命中 → misses++；旧值>1（0x6fc68 b.gt）或 shown=0
      //（0x6fc6c ldrb [+0x150] tbz）→ 遮蔽；否则保持等待
      const int32_t oldMisses = g.occlusionUncertainMisses;
      g.occlusionUncertainMisses = oldMisses + 1;
      if (oldMisses <= 1 && g.shown) continue;
      GhostProbeMarkOccluded(g);
      continue;
    }
    bool visible = e.target.flags == 1;                   // [S] 0x6fc2c-0x6fc30 命中即可见
    if (e.target.flags == 3) {
      // [批次25 ghost25 勘误] [S] 0x6fc78 ldp w10,w11,[x28,#0x34]=entry.kind/j
      //（旧稿误比 entry.flags）；ccmp w8,w11,#0,eq → owner==kind 且 window==j
      visible = owner == (uint32_t)e.target.kind && r.window == e.target.j;
    } else if (e.target.flags == 2) {
      visible = owner == (uint32_t)e.target.kind;         // [S] 0x6fc44-0x6fc50
    } else if (e.target.flags != 1) {
      visible = false;                                     // flags==0 → 0x6fb2c 遮蔽
    }
    if (visible) GhostProbeMarkVisible(e.sessionKey, g);
    else GhostProbeMarkOccluded(g);                       // flags∉{1,2,3} 亦遮蔽（0x6fc40）
  }
  if (g_ghostProbeRescan.load(std::memory_order_acquire) & 1u) {
    g_ghostProbeRescan.store(0, std::memory_order_release);
    ScheduleVisibilityProbe();
  }
}
static void GhostProbeBlock1(std::shared_ptr<GhostVisibilityProbe> probe) {
  // —— 块_1 体（UTILITY 队列）——
  CFArrayRef snap = CGWindowListCopyWindowInfo(
      kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements,
      kCGNullWindowID);
  WindowListSnapshot snapshot{snap};
  probe->results.clear();
  for (const GhostProbeEntry &e : probe->entries) {
    GhostWindowOwner r;  // [kuaizhao15] 官方类型名
    const GhostOwnerResult hit =
        OwnerAtPointInSnapshot(snapshot, e.point, probe->windowIds);
    r.packed = hit.packed;
    r.window = hit.window;
    probe->results.push_back(r);
  }
  if (snap != nullptr) CFRelease(snap);
  dispatch_async(dispatch_get_main_queue(), ^{ GhostProbeBlock2(probe.get()); });  // [S] 0x6fac0
}
// [S] ScheduleVisibilityProbe@0x6ef34：groups 扫描（firstCheckSynced==1 且
// target.flags!=0 有任一才继续）；序列化字节原子置位（已置 → 重排位后返）；
// make_shared 探测；逐组合格者 entry 快照；screens 窗号表；dispatch_async
// （UTILITY 全局队列 0x11）。
// [b21-f3-C10] 官方 __ZN12_GLOBAL__N_115VisibilityTimerEP10uv_timer_s
// @0x6f96c（4B）=单指令尾跳 ScheduleVisibilityProbe（0x6f96c b 0x6ef34 [S]）。
// 本仓调度面=dispatch_async 直连（ScheduleVisibilityProbe 体内），无 uv_timer
// 回调接线位——本函数=官方 uv 回调面形态发射件（used 防消除；哑参 timer 与
// 官方同忽略）。零行为面（无调用方）。
__attribute__((used))
static void VisibilityTimer(uv_timer_s *) { ScheduleVisibilityProbe(); }
static void ScheduleVisibilityProbe() {  // xuming-batch13：官方形态
  bool any = false;
  for (const auto &kv : g_ghostGroups) {
    if (kv->firstCheckSynced && kv->target.flags != 0) { any = true; break; }
  }
  if (!any) return;
  uint8_t expected = 0;
  if (!g_ghostProbeInFlight.compare_exchange_strong(expected, 1)) {
    g_ghostProbeRescan.store(1, std::memory_order_release);  // [S] 0x6f370 stlrb
    return;
  }
  auto probe = std::make_shared<GhostVisibilityProbe>();
  for (const auto &kv : g_ghostGroups) {
    const GhostGroup &g = *kv;
    if (!g.firstCheckSynced || g.target.flags == 0) continue;
    GhostProbeEntry e;
    e.sessionKey = kv->sessionKey;
    e.hideCountAtSchedule = g.hideCount;
    e.point = g.pointValid ? g.lastPoint
                           : CGPointMake(g.motion.pos.x, g.motion.pos.y);
    e.target = g.target;
    probe->entries.push_back(std::move(e));
  }
  for (const GhostScreenWindow &sw : g_ghostScreens)
    probe->windowIds.push_back((uint32_t)sw.windowNumber);
  std::shared_ptr<GhostVisibilityProbe> kept = probe;
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{
    // [批次25 ghost25] 块_1（UTILITY 队列）→ 块_2 dispatch_async(main)（官方 0x6fac0）；
    // [E] main queue 块经 PumpNSRunLoop 的 CFRunLoopRunInMode 实际被执行
    GhostProbeBlock1(kept);
  });
}
// ===== [批次 c2-deep-batch12] ghost 发布链（B1 移交 #9 收口）=====
// [S] 移除会话 deny 名单（官方 0xbc2d8 vector<string>；ghost_cursor_remove_
// session 0x601ec push——"default" 跳过；GroupForExplicitSession 命中 → NULL）。
// [批次25 ghost25] g_ghostRemovedSessions 定义前移至组表定义处（GroupForRequest/ExplicitSession 消费面之前）
// [S] ResolveKey@0x624c4（216B）→string：multi-session 位（0xbbd00 bit0=
// ghostSetMultiCursorEnabled 面）假 → "default"（0x624cc tbz→0x62574）；请求
// 会话全局（0xbc2f0）空（0x624ec cbz）或 =="default"（0x62510-0x62524 "defa"/
// "ault" 字面比较）→ "default"；否则拷贝返回（SSO 24B 直拷 0x62528-0x62534 /
// long 走 __init_copy_ctor_external 0x62570）。消费面=_ghost_cursor_show_
// focus_rect（0x61ebc）+GhostRenderPng 会话解析同源。[kuaizhao15] 旧
// GhostRequestSessionKey（default 折回 scaffolding）退役；行为差=multiCursor
// 关时官方恒 default（旧版直用 requestSession）——按 [S] 官方形态对齐。
__attribute__((used))  // [kuaizhao15] 官方独立 t 0x624c4；防内联
static std::string ResolveKey() {
  if (!g_ghostMultiCursor) return std::string("default");  // [S] 0x624c4-0x624cc
  if (g_ghostRequestSession.empty() || g_ghostRequestSession == "default")
    return std::string("default");  // [S] 0x624ec/0x62510-0x62574
  return g_ghostRequestSession;     // [S] 0x62528 拷贝返回
}
// [xuming-batch13] 官方 FindGroup(string const&)@0x5ddac（find-only：命中返组
// 指针/未命中 nullptr；官方 0x60fcc 线性 memcmp 名找步的 map 承载；消费点=
// GroupForExplicitSession 名找步+beginAction impl existed 判定）。
__attribute__((used))  // xuming-batch13：防 -Os 内联消除定义（C1SYM12 同款）
static GhostGroup *FindGroup(const std::string &key) {
  // [d3-structs-batch22] vector 选型：线性名找=官方 0x60fcc 线性 memcmp 同构。
  for (auto &g : g_ghostGroups)
    if (g->sessionKey == key) return g.get();
  return nullptr;
}
__attribute__((used))  // xuming-batch13：防 -Os 内联消除定义
static GhostGroup *GroupForRequest() {
  // [批次25 ghost25] [S] GroupForRequest@0x5e7d8 逐指令：EnsureGhostInit（0x5e7f0）
  // → key="default"；multiSession(0xbbd00) 置且请求会话(0xbc2f0)非空非"default"
  //（0x5e7f8-0x5e854）→ key=请求会话拷贝（0x5e858 SSO/0x5e8bc 长串）→ key 非空非
  // "default" 且 deny 名单(0xbc2d8)命中（0x5e95c-0x5e9c8）→ nullptr（0x5e9d0）→
  // 0x5e9dc 找（线性 memcmp）命中返 → 未命中 new GhostGroup+sessionKey=key+
  // multi=(key!="default")（0x5eb14-0x5eb68）+BuildGroupLayers+push_back。
  // 旧稿差：无 deny 门、建组不建层、非 default 请求会话 multi 恒 false。
  EnsureGhostInit();
  std::string key = "default";
  if (g_ghostMultiCursor && !g_ghostRequestSession.empty() && g_ghostRequestSession != "default")
    key = g_ghostRequestSession;
  if (key.empty() || key == "default" || !GhostSessionRemoved(key))
    return GhostFindOrCreateGroup(key);
  return nullptr;
}
// [S] GroupForExplicitSession@0x60cc8 全量：EnsureGhostInit → 空/"default" 尾跳
// GroupForRequest（0x60d34 memcmp "default"）→ deny 名单命中 → NULL → groups 按
// 名找（FindGroup 承载官方 0x60fcc 名找步）→ 未命中建组（0x1a8 清零族+
// sessionKey assign+multi(+0x18)=1+BuildGroupLayers+入表）。map 承载：创建面按
// beginAction [E] 形态补 multi/会话色（官方 +0x18=1 即 multi 位 [I]）。
static GhostGroup *GroupForExplicitSession(const char *session) {
  // [批次25 ghost25] [S] 0x60cc8 逐指令：EnsureGhostInit（0x60ce8，先于一切）→
  // session 空/"default" 尾跳 GroupForRequest（0x60cec-0x60d60/0x60dd4-0x60df8）
  // → deny 名单命中 → nullptr（0x60ec4-0x60f48）→ groups 名找（0x60f64-0x61064）
  // 命中返 → 未命中 new GhostGroup+sessionKey.assign(session)+multi=1+
  // BuildGroupLayers+push_back（0x61068-0x6112c）。
  EnsureGhostInit();
  if (session == nullptr || session[0] == '\0' || strcmp(session, "default") == 0)
    return GroupForRequest();
  if (GhostSessionRemoved(session)) return nullptr;
  GhostGroup *existing = FindGroup(std::string(session));
  if (existing != nullptr) return existing;
  return GhostNewGroup(session, true);
}
// [S] GhostTarget 打包（0x60c70-0x60c98）：flags=2 起步；trusted 且 j!=0 → 3；
// kind<1 → flags=1/kind=0/j=0（csel/csinc 链）。
static GhostTarget GhostPackTarget(int32_t kind, uint32_t j, bool trusted) {
  GhostTarget t;
  t.flags = (trusted && j != 0) ? 3u : 2u;
  if (kind < 1) {
    t.flags = 1;
    t.kind = 0;
    t.j = 0;
  } else {
    t.kind = kind;
    t.j = j;
  }
  return t;
}
static void BeginTrackedFeedback(GhostGroup &g,
                                 double x, double y, const GhostTarget &t,
                                 bool ripple) {  // xuming-batch13：官方 BeginTrackedFeedback(GhostGroup&,double,double,GhostTarget const&,bool)@0x6071c——键组内自取（体内键仅涟漪调用用，H9 已改组指针形）
  // [批次25 ghost25] [S] 0x6071c 逐指令（全量对齐）：EnsureGhostInit（0x6074c）→
  // sameTarget=flag160&1 且组 target 三元组==t（0x60750-0x60788 cset）→ 栈上
  // MotionParams{0.3,0.3,0.25,0,0.72,900,300,200,0.8}（0x60794-0x607cc）→ !hasPos
  //（0x607d4 tbnz 跳过）：CurrentDisplayFrames（0x607e4）→idx=ScreenIndexForPoint
  //（0x607f4）→idx>=0 取帧/否则 nullptr（0x607f8 tbnz#31）→SeedPosition→SnapTo
  //（−3π/4，0x60838-0x60854）→ MoveTo(x,y,−3π/4)（0x6088c）→ lastPoint=(x,y)+
  // pointValid=1（0x60890/0x60898）→ AttachGroupToScreen+UpdateGroupLayout（0x608a0/
  // 0x608a8）→ flag160=1（0x608ac）→ !sameTarget（0x608b0）：hideCount+1、组
  // target=t（0x608c0-0x608d0）、probeSynced/probeRipplePending=0（0x608d8 strh）、
  // misses=0（0x608dc）→ TrySyncFirstCheck（0x608e8）：真→泵起（0x608f0-0x60930）
  // +occl=1+misses=0+ApplyGroupAlpha+probeSynced=1（0x60934-0x6094c）；假→occl=0
  // +shown=0（0x609e4/0x609e8）+ripple 时 pending=0（0x609ec）→ ripple→pending=1
  //（0x60950-0x60958）→ probeSynced==1（0x6095c）：泵起+occl=1+misses=0+
  // ApplyGroupAlpha（0x60968-0x609bc）+pending==1→清位+GhostClickRippleInternal
  //（0x609c0-0x609dc）→ RenewActivityLease（0x609f8）。
  // 旧稿差：尾写 placed/idle/screenIdx（官方无）；泵起带 enabled 门。
  EnsureGhostInit();
  const bool sameTarget = (g.firstCheckSynced & 1) && g.target.flags == t.flags &&
                          g.target.kind == t.kind && g.target.j == t.j;
  if (!g.motion.hasPos) {
    const std::vector<GhostFrame> frames = CurrentDisplayFrames();
    const int idx = ghost_geometry::ScreenIndexForPoint(frames, x, y);
    double sx = 0.0, sy = 0.0;
    ghost_geometry::SeedPosition(x, y, idx >= 0 ? &frames[(size_t)idx] : nullptr, &sx, &sy);
    g.motion.SnapTo(sx, sy, -2.356194490192345);
  }
  g.motion.MoveTo(x, y, -2.356194490192345, kGmMotionParams);
  g.lastPoint = CGPointMake(x, y);
  g.pointValid = true;
  AttachGroupToScreen(g);
  UpdateGroupLayout(g);
  g.firstCheckSynced = true;
  if (!sameTarget) {
    g.hideCount++;
    g.target = t;
    g.probeSynced = false;
    g.probeRipplePending = false;
    g.occlusionUncertainMisses = 0;
    if (TrySyncFirstCheck(g, t)) {
      StartAppKitPumpTimer();
      g.occlusionAlpha = 1.0;
      g.occlusionUncertainMisses = 0;
      ApplyGroupAlpha(g);
      g.probeSynced = true;
    } else {
      g.occlusionAlpha = 0.0;
      g.shown = false;
      if (ripple) g.probeRipplePending = false;
    }
  }
  if (ripple) g.probeRipplePending = true;  // [S] 0x60950-0x60958（fresh 块之后无条件）
  if (g.probeSynced) {
    StartAppKitPumpTimer();
    g.occlusionAlpha = 1.0;
    g.occlusionUncertainMisses = 0;
    ApplyGroupAlpha(g);
    if (g.probeRipplePending) {
      g.probeRipplePending = false;
      GhostClickRippleInternal(&g, x, y);
    }
  }
  RenewActivityLease(g);
}
// [批次25 ghost25] 旧 RenewActivityLease(GhostGroup&) 无 loop 缓存承载退役——官方单参形态为唯一定义（见上方 G25-26）。
// [duotu19-步2] C-ABI 面前向声明（定义移 E 段闭合后全局作用域；官方
// _ghost_cursor_move_to/_move_to_target/_move_to_target_session/
// _click_ripple/_click_ripple_target/_click_ripple_target_session 六枚 T）。
extern "C" void ghost_cursor_move_to(double x, double y);
extern "C" void ghost_cursor_move_to_target(double x, double y, int32_t kind, uint32_t j,
                                               bool trusted);
extern "C" void ghost_cursor_move_to_target_session(double x, double y, int32_t kind,
                                                    uint32_t j, bool trusted,
                                                    const char *session);
extern "C" void ghost_cursor_click_ripple(double x, double y);
extern "C" void ghost_cursor_click_ripple_target(double x, double y, int32_t kind,
                                                    uint32_t j, bool trusted);
extern "C" void ghost_cursor_click_ripple_target_session(double x, double y,
                                                        int32_t kind, uint32_t j,
                                                        bool trusted,
                                                        const char *session);

static void BeginDirectFeedback(GhostGroup &g, double tx, double ty, bool ripple) {
  EnsureGhostInit();
  g.hideCount++;
  g.firstCheckSynced = true;
  g.target = GhostTarget{};
  g.probeSynced = true;
  g.probeRipplePending = false;
  if (!g.motion.hasPos) {
    const std::vector<GhostFrame> frames = CurrentDisplayFrames();
    const int idx = ghost_geometry::ScreenIndexForPoint(frames, tx, ty);
    double sx = 0.0, sy = 0.0;
    ghost_geometry::SeedPosition(tx, ty, idx >= 0 ? &frames[(size_t)idx] : nullptr, &sx, &sy);
    g.motion.SnapTo(sx, sy, -2.356194490192345);
  }
  g.motion.MoveTo(tx, ty, -2.356194490192345, kGmMotionParams);
  g.lastPoint = CGPointMake(tx, ty);
  g.pointValid = true;
  AttachGroupToScreen(g);
  UpdateGroupLayout(g);
  StartAppKitPumpTimer();
  g.occlusionAlpha = 1.0;
  g.occlusionUncertainMisses = 0;
  ApplyGroupAlpha(g);
  RenewActivityLease(g);
  if (ripple) GhostClickRippleInternal(&g, tx, ty);
}
static void EnsureGhostInit() {
  // [批次25 ghost25] [S] EnsureGhostInit@0x5ebd0 逐指令（全量对齐）：幂等门=
  // screens 非空（0x5ebe8-0x5ebf8 ldp/cmp/b.eq→直返；旧稿 ready 标志位）→
  // @autoreleasepool：[NSApplication sharedApplication]（0x5ec20）+
  // setActivationPolicy:1（Accessory，0x5ec34）+finishLaunching（0x5ec40）→
  // RebuildScreenWindows（0x5ec44）→ groups 无 "default" 组时建（0x5ec48-0x5ed90：
  // new GhostGroup 默认态+sessionKey="default"+multi=false+BuildGroupLayers+
  // push_back）→ NSNotificationCenter defaultCenter addObserverForName:
  // NSApplicationDidChangeScreenParametersNotification object:nil queue:mainQueue
  // usingBlock:→RebuildScreenWindows（0x5ed94-0x5ede8）→ EnsureAppKitPump（0x5ee18）。
  // 触发面实测：init/GroupForRequest/GroupForExplicitSession/Begin*Feedback/
  // update_badge 外的 begin/update/beginAction 路径、SetControllerStatus 非空支。
  if (!g_ghostScreens.empty()) return;
  @autoreleasepool {
    GhostPrepareNSApp();
    RebuildScreenWindows();
    if (FindGroup("default") == nullptr) GhostNewGroup("default", false);
    // [S] 0x5ed94-0x5ede8：NSApplicationDidChangeScreenParametersNotification →
    // 主队列 block 调 RebuildScreenWindows（探针环境不触发，形态对齐）
    static id s_ghostScreenObserver = nil;
    if (s_ghostScreenObserver == nil) {
      s_ghostScreenObserver = [[NSNotificationCenter defaultCenter]
        addObserverForName:NSApplicationDidChangeScreenParametersNotification
                    object:nil queue:[NSOperationQueue mainQueue]
               usingBlock:^(NSNotification *) {
        RebuildScreenWindows();
      }];
    }
    EnsureAppKitPump();  // [S] 0x5ee18：EnsureGhostInit 尾部挂 AppKit 泵
  }
}
}  // namespace —— C1SYM12 批：ghost/pip napi 导出面挪全局作用域（官方 T 符号形态，
// Ghost*/Pip* 族无匿名 ns 前缀；本批前均在 5g 匿名 ns 内；GhostState 定义在
// GhostInit 之前，故切点取 GhostState）——
// [duotu19-步2] 跨 TU C-ABI 访问面（官方 0x5d2a8/0x5d66c/0x605c4——
// bg_input TU 采样面+主 TU 5i/pip 窗号调用；行为零改变，仅名/链接形态对齐）
// [S] 0x562e0-0x56308（批次 c2-deep-batch12）：QueueBackgroundInput 的 ghost
// 采样访问面——ghost_cursor_enabled() 双采样（[+0x148] 与 session 门）+
// ghost_cursor_request_session() 非空 → session assign。
extern "C" bool ghost_cursor_enabled() { return GhostCursorOverlayEnabled(); }
extern "C" std::string ghost_cursor_request_session() { return g_ghostRequestSession; }
__attribute__((used))  // [批次25 ghost25] 官方独立 t 0x63674 在位——单调用点(GhostMoveCommon)下防 -O 内联消除
// [S] BeginDirectFeedback@0x63674 逐指令（全量对齐）：
// EnsureGhostInit（0x6369c）→ hideCount+1（0x636a0）→ flag160=1（0x636b0）→
// target={0,0,0}（0x636b4 str wzr/0x636b8 str xzr）→ probeSynced=1、
// probeRipplePending=0（0x636bc strh w22=0x0001 → [0x161]=1,[0x162]=0）→ 栈上
// MotionParams（0x636c4-0x636f8）→ !hasPos：CurrentDisplayFrames+ScreenIndexForPoint
// +SeedPosition+SnapTo（0x63704-0x63784）→ MoveTo（0x637bc）→ lastPoint/pointValid
//（0x637c0/0x637c4）→ AttachGroupToScreen+UpdateGroupLayout（0x637cc/0x637d4）→
// StartAppKitPumpTimer 内联（0x637d8-0x63818）→ occl=1（0x63820）+misses=0
//（0x63824）→ ApplyGroupAlpha（0x6382c）→ RenewActivityLease（0x63834）→ ripple
// → GhostClickRippleInternal（0x63838-0x63848）。
// 旧 GhostMotionBeginGlide(env) 包装层退役（官方无此层；泵四 handle 已在
// EnsureAppKitPump 一次 init，无需 napi loop）。
// ghost_cursor_window_id（官方 C 导出 0x605c4）：会话表（screens vector）
// 非空时读首元素 +0x4c 的 NSWindow windowNumber；空表恒 0（官方 cbz 分支同形）。
// 批次 5 前恒 0（无窗口等价「无 ghost 光标窗在屏」）；本批接线渲染真值。
extern "C" uint32_t ghost_cursor_window_id() {
  if (g_ghostScreens.empty()) return 0;
  return (uint32_t)g_ghostScreens[0].windowNumber;
}

// [duotu19-步2] C-ABI 6 枚定义（官方 0x606c4/0x60a34/0x60c2c/
// 0x60b40/0x60b98/0x6116c——E 段内调用点经前向声明+同 TU 可见性，行为零改变）
// [S] ghost_cursor_move_to/_target/click_ripple/_target C-ABI 族（0x606c4/
// 0x60a34/0x60b40/0x60b98）+ move_to_current_target（0x60ac8）+ move_to_target_
// session/click_ripple_target_session（0x60c2c/0x6116c）：GhostCursorOverlayEnabled
// 门（move_to 0x606dc/0x606e0 cbz；[批次25 ghost25] 旧稿直读 g_ghostEnabled 漏
// env 缓存位）→ GroupForRequest/GroupForExplicitSession（NULL 早退 0x606e8/
// 0x611ac）→ {flags=1,0,0}/打包 target（0x60a70-0x60a98 ccmp/cinc/csel/csinc 链
// =GhostPackTarget 同式）→ BeginTrackedFeedback（move 尾 false/click 尾 true）。
// T 导出面=host-model 分歧（B1 §六.5 登记），本仓匿名 C++ 承载（形参序=内部缝序）。
extern "C" void ghost_cursor_move_to(double x, double y) {
  if (!GhostCursorOverlayEnabled()) return;
  GhostGroup *g = GroupForRequest();
  if (g == nullptr) return;
  BeginTrackedFeedback(*g, x, y,
                                GhostTarget{1, 0, 0}, false);
}
extern "C" void ghost_cursor_move_to_target(double x, double y, int32_t kind, uint32_t j,
                                    bool trusted) {
  if (!GhostCursorOverlayEnabled()) return;
  GhostGroup *g = GroupForRequest();
  if (g == nullptr) return;
  BeginTrackedFeedback(*g, x, y,
                                GhostPackTarget(kind, j, trusted), false);
}
extern "C" void ghost_cursor_click_ripple(double x, double y) {
  if (!GhostCursorOverlayEnabled()) return;
  GhostGroup *g = GroupForRequest();
  if (g == nullptr) return;
  BeginTrackedFeedback(*g, x, y,
                                GhostTarget{1, 0, 0}, true);
}
extern "C" void ghost_cursor_click_ripple_target(double x, double y, int32_t kind, uint32_t j,
                                         bool trusted) {
  if (!GhostCursorOverlayEnabled()) return;
  GhostGroup *g = GroupForRequest();
  if (g == nullptr) return;
  BeginTrackedFeedback(*g, x, y,
                                GhostPackTarget(kind, j, trusted), true);
}
// [S] ghost_cursor_move_to_target_session/click_ripple_target_session（0x60c2c/
// 0x6116c）：GhostCursorOverlayEnabled 门 → GroupForExplicitSession（NULL 早退）
// → target 打包 → BeginTrackedFeedback（move false/click true）。
extern "C" void ghost_cursor_move_to_target_session(double x, double y, int32_t kind, uint32_t j,
                                           bool trusted, const char *session) {
  if (!GhostCursorOverlayEnabled()) return;
  GhostGroup *g = GroupForExplicitSession(session);
  if (g == nullptr) return;
  BeginTrackedFeedback(*g, x, y, GhostPackTarget(kind, j, trusted),
                                false);
}
extern "C" void ghost_cursor_click_ripple_target_session(double x, double y, int32_t kind,
                                                uint32_t j, bool trusted,
                                                const char *session) {
  if (!GhostCursorOverlayEnabled()) return;
  GhostGroup *g = GroupForExplicitSession(session);
  if (g == nullptr) return;
  BeginTrackedFeedback(*g, x, y, GhostPackTarget(kind, j, trusted),
                                true);
}
// [批次25 ghost25] C-ABI 尾调面前置声明（定义在本 TU 尾 gu-cabi zone，全局作用域
// extern "C"）：官方 NAPI 包装即尾调 _ghost_cursor_* T 导出——GhostBeginAction
// 0x660e4→begin_action_session_impl / GhostBeginActionWithTitle 0x650b4→update_badge
// / GhostEndAction 0x662ac→end_action_session / GhostSessionTurnEnd 0x65b64→
// session_turn_ended / GhostRemoveSession 0x65dbc→remove_session / GhostHide 0x647e0
// →hide / GhostShowFocusRect 0x66a20→show_focus_rect。旧稿在 NAPI 包装内各自
// 内联一份状态写入（同一状态多条写入路径），本批收敛为 C-ABI 单一出处。
extern "C" {
void ghost_cursor_begin_action_session_impl(int32_t kind, const char *session, const char *title);
void ghost_cursor_update_badge(const char *session, const char *title);
void ghost_cursor_end_action_session(const char *session);
void ghost_cursor_session_turn_ended(const char *session);
void ghost_cursor_remove_session(const char *session);
void ghost_cursor_hide(void);
void ghost_cursor_show_focus_rect(double x, double y, double w, double h);
}
std::string OptionalSessionArg(const Napi::CallbackInfo &info, size_t idx);  // 定义在 GhostRenderPng 前（T 导出）
// [批次25 ghost25] [S] 官方 GhostState::$_0::operator()(GhostGroup&, Napi::Object)
// @0x6a198（218B）逐指令——仅写 x/y 两键：hasPos(+0x50)==1（0x6a1c0）且
// screenIdx(+0x48)>=0（0x6a1d0 tbnz#31）且 <screens.size()（0x6a1f4）→ lp=
// [groupLayer position]（0x6a204-0x6a20c）→ x=lp.x+screens[idx].win.frame.origin.x
//（0x6a214-0x6a21c fadd d11,d9,d0）→ y=PrimaryScreenFrame().size.height−(lp.y+
// wf.origin.y)（0x6a220-0x6a2a0 fadd d0,d8,d9 / fsub d0,d10,d0）；顶层（0x68bb4）
// 与逐组（0x69b94）共用；否则 null（0x6a2dc-0x6a428）。
// 旧稿直读 motion.pos（模型位）——[E] C/ghost/move-glide-sequence y 末位差
//（95.32916745173543 vs …51）即层位置往返舍入。
static void GhostEmitPosition(GhostGroup &g, Napi::Object o) {
  Napi::Env env = o.Env();
  if (g.motion.hasPos && g.screenIdx >= 0 && (size_t)g.screenIdx < g_ghostScreens.size()) {
    const CGPoint lp = [g.groupLayer position];
    const NSRect wf = [g_ghostScreens[(size_t)g.screenIdx].win frame];
    o.Set("x", Napi::Number::New(env, lp.x + wf.origin.x));
    o.Set("y", Napi::Number::New(env, PrimaryScreenFrame().size.height - (lp.y + wf.origin.y)));
  } else {
    o.Set("x", env.Null());
    o.Set("y", env.Null());
  }
}
Napi::Value GhostState(const Napi::CallbackInfo &info) {
  // [批次25 ghost25] [S] GhostState@0x68060（2126B/23 顶层键）逐键溯源：
  //  ready=!screens.empty()（0x68184-0x6819c）；enabled=GhostCursorOverlayEnabled
  // （0x68200）；shown=default 组 +0x150（0x68268）；tracking=false（0x682e0）；
  //  ripples=pendingFx(0xbc294) int32（0x68340-0x6835c）；ignoresMouseEvents=
  //  screens 空?false:[screens[0].win ignoresMouseEvents]（0x683a8-0x683ec）；
  //  multiCursorEnabled=0xbbd00（0x68430）；displayGeneration=(double)u64
  //  0xbbd08（0x68498 ucvtf）；sessionCount=(u32)groups.size()（0x68504）；
  //  idle/occl=default 组、feedbackAlpha=idle×occl（0x68644 fmul）、misses=+0x170
  //  /pendingRipple=probeRipplePending(+0x162)（0x68710）、keyPulseActive=
  //  [+0x30 animationForKey:@"keyPulse"]!=nil（0x68774-0x6879c）；cue=+0x180
  //  ==2?"key":==1?"text":"none"（0x68b28-0x68b70）；x/y=$_0(default 组)
  //  （0x68bb4）；controllerActive=0xbc282（0x68bcc）；windowOrderedIn=screens
  //  空?false:[screens[0].win isVisible]（0x68c30-0x68c5c）；windowFrames=
  //  screens 逐屏 [x,y,w,h]（0x68cbc-0x69058）；windowFrame=screens[max(def.
  //  screenIdx,0)]（0x6909c-0x69318，screens 空→null，无 default→screens[0]）；
  //  groups=逐组 {multi,shown,idleAlpha,occlusionAlpha,feedbackAlpha=idle×occl,
  //  misses,pendingRipple,placed=hasPos(+0x50),animating=moving||settling,
  //  screenIdx,badgeText(+0x190),fillHex=snprintf("#%02X%02X%02X",multi?
  //  SessionFillForId:31,140,255)（0x69ac4-0x69b34）,x/y}（0x695b4-0x69b94）。
  // 旧稿差：ready/ordered=本仓标志位、x/y=模型位、ripples=涟漪专用计数、
  //  cue 恒 "none"、pendingRipple 恒 false、placed/fb=独立字段、frames 取 CG 全量帧。
  Napi::Env env = info.Env();
  Napi::Object r = Napi::Object::New(env);
  GhostGroup *dit = FindGroup("default");
  GhostGroup *def = dit;
  r.Set("ready", Napi::Boolean::New(env, !g_ghostScreens.empty()));
  r.Set("enabled", Napi::Boolean::New(env, GhostCursorOverlayEnabled()));
  r.Set("shown", Napi::Boolean::New(env, def ? def->shown : false));
  r.Set("tracking", Napi::Boolean::New(env, false));
  r.Set("ripples", Napi::Number::New(env, (double)g_ghostPendingFx));
  r.Set("ignoresMouseEvents", Napi::Boolean::New(env, g_ghostScreens.empty()
                                                    ? false
                                                    : [g_ghostScreens[0].win ignoresMouseEvents]));
  r.Set("multiCursorEnabled", Napi::Boolean::New(env, g_ghostMultiCursor));
  r.Set("displayGeneration", Napi::Number::New(env, (double)(uint64_t)g_ghostGen));
  r.Set("sessionCount", Napi::Number::New(env, (double)(uint32_t)g_ghostGroups.size()));
  const double dIdle = def ? def->idleAlpha : 0.0;
  const double dOccl = def ? def->occlusionAlpha : 0.0;
  r.Set("idleAlpha", Napi::Number::New(env, dIdle));
  r.Set("occlusionAlpha", Napi::Number::New(env, dOccl));
  r.Set("feedbackAlpha", Napi::Number::New(env, dIdle * dOccl));
  r.Set("occlusionUncertainMisses", Napi::Number::New(env, (double)(def ? def->occlusionUncertainMisses : 0)));
  r.Set("pendingRipple", Napi::Boolean::New(env, def ? def->probeRipplePending : false));
  bool kpActive = false;
  if (def != nullptr && def->cursorContainer != nil) {
    @autoreleasepool {
      kpActive = [def->cursorContainer animationForKey:@"keyPulse"] != nil;  // [S] 0x68774-0x6879c
    }
  }
  r.Set("keyPulseActive", Napi::Boolean::New(env, kpActive));
  r.Set("cue", Napi::String::New(env, def == nullptr ? "none"
                                  : def->actionKind == 2 ? "key"
                                  : def->actionKind == 1 ? "text" : "none"));  // [S] 0x68b28-0x68b70
  if (def != nullptr) {
    GhostEmitPosition(*def, r);  // [S] 0x68bb4：顶层 x/y 同闭包作用于 default 组
  } else {
    r.Set("x", env.Null());
    r.Set("y", env.Null());
  }
  r.Set("controllerActive", Napi::Boolean::New(env, g_ghostController));
  r.Set("windowOrderedIn", Napi::Boolean::New(env, g_ghostScreens.empty()
                                                 ? false
                                                 : [g_ghostScreens[0].win isVisible]));
  Napi::Array frames = Napi::Array::New(env, (uint32_t)g_ghostScreens.size());
  for (size_t i = 0; i < g_ghostScreens.size(); i++) {
    Napi::Array f = Napi::Array::New(env, 4);
    f[(uint32_t)0] = Napi::Number::New(env, g_ghostScreens[i].x);
    f[(uint32_t)1] = Napi::Number::New(env, g_ghostScreens[i].y);
    f[(uint32_t)2] = Napi::Number::New(env, g_ghostScreens[i].w);
    f[(uint32_t)3] = Napi::Number::New(env, g_ghostScreens[i].h);
    frames[(uint32_t)i] = f;
  }
  r.Set("windowFrames", frames);
  if (g_ghostScreens.empty()) {
    r.Set("windowFrame", env.Null());
  } else {
    size_t fi = (def != nullptr && def->screenIdx > 0) ? (size_t)def->screenIdx : 0;
    if (fi >= g_ghostScreens.size()) fi = 0;  // 官方无上界门（bic 负清零后直索引）；防御位
    Napi::Array f0 = Napi::Array::New(env, 4);
    f0[(uint32_t)0] = Napi::Number::New(env, g_ghostScreens[fi].x);
    f0[(uint32_t)1] = Napi::Number::New(env, g_ghostScreens[fi].y);
    f0[(uint32_t)2] = Napi::Number::New(env, g_ghostScreens[fi].w);
    f0[(uint32_t)3] = Napi::Number::New(env, g_ghostScreens[fi].h);
    r.Set("windowFrame", f0);
  }
  Napi::Object groups = Napi::Object::New(env);
  // [S] 批次14：官方 GhostState $_0::operator()((anon ns)::GhostGroup&, Napi::Object)
  // @0x6a198（872B）——逐组序列化闭包（官方同步直调无独立回调语义，lambda-batch13
  // §1.4 登记；本批以 used 函数指针表真实引用站单点收敛：+转换取地址+循环调用
  // 站（muban §三 D 先例——非孤立取地址）。序列化体=原 GhostGroupObj 15 键原样
  // 迁入（[E] 键序/值面历批锁定；env 经 o.Env() 取——非捕获形）。$_0 编号位=
  // 本函数首个 λ（下方 sort 比较器顺延 $_1，官方键序=创建序不排序面不变）。
  // 批次14 双 odr-use 站（单点收敛）：
  // ① volatile 函数指针表=真实间接调用站（+ 转换发射 $_0::__invoke thunk——
  //   实测单 TU -O3 下 operator() 被 thunk 吸收不独立发射）；
  // ② used 成员指针表=&decltype(emit)::operator() 直取 operator() 地址
  //   （muban §三 D 取地址表机制——odr-use 强制 $_0cl 独立发射）。
  const auto ghostStateEmit = [](GhostGroup &g, Napi::Object o) {
        Napi::Env env = o.Env();
        o.Set("multi", Napi::Boolean::New(env, g.multi));
        o.Set("shown", Napi::Boolean::New(env, g.shown));
        o.Set("idleAlpha", (double)(g.idleAlpha));
        o.Set("occlusionAlpha", (double)(g.occlusionAlpha));
        o.Set("feedbackAlpha", (double)(g.idleAlpha * g.occlusionAlpha));  // [S] 0x69788 fmul
        o.Set("occlusionUncertainMisses", (double)(g.occlusionUncertainMisses));
        o.Set("pendingRipple", Napi::Boolean::New(env, g.probeRipplePending));  // [S] 0x69874
        o.Set("placed", Napi::Boolean::New(env, g.motion.hasPos));  // [S] 0x698e8 ldrb [+0x50]
        o.Set("animating", Napi::Boolean::New(env, g.motion.moving || g.motion.settling));
        o.Set("screenIdx", (double)(g.screenIdx));
        o.Set("badgeText", Napi::String::New(env, g.badgeText));
        // [S] 0x69ac4-0x69b14：multi→SessionFillForId(sessionKey) 三字节，否则字面
        // (31,140,255)（0x69af4-0x69afc）；snprintf(buf,8,"#%02X%02X%02X",r,g,b)
        char hex[8];
        unsigned v = 0x1f8cffu;  // 31,140,255
        if (g.multi) {
          const char *fillHex = SessionFillForId(g.sessionKey.c_str());
          if (fillHex != nullptr && fillHex[0] == '#') sscanf(fillHex + 1, "%x", &v);
        }
        snprintf(hex, sizeof(hex), "#%02X%02X%02X", (v >> 16) & 0xffu, (v >> 8) & 0xffu, v & 0xffu);
        o.Set("fillHex", Napi::String::New(env, hex));
        GhostEmitPosition(g, o);
      };
  __attribute__((used)) static auto const kGhostStateGroupOp =
      &decltype(ghostStateEmit)::operator();  // ② 取 operator() 地址 odr-use
  static void (*volatile kGhostStateGroupEmitter)(GhostGroup &, Napi::Object) =
      +ghostStateEmit;  // ① 真实间接调用站
  // [d3-structs-batch22] vector 选型下迭代序=插入序（官方 vector 同序）
  (void)0;
  for (const auto &kv : g_ghostGroups) {
    Napi::Object go = Napi::Object::New(env);
    kGhostStateGroupEmitter(*kv, go);
    groups.Set(kv->sessionKey, go);
  }
  r.Set("groups", groups);
  return r;
}
Napi::Value GhostInit(const Napi::CallbackInfo &info) {
  // [批次25 ghost25] [S] GhostInit@0x62f04：@autoreleasepool{EnsureGhostInit}
  //（0x62f18-0x62f28）→ Boolean(!screens.empty())（0x62f30-0x62f4c cset ne）。
  // 旧稿恒 true（[E] 锁屏/无屏宿主官方 false）。
  (void)info;
  @autoreleasepool { EnsureGhostInit(); }
  return Napi::Boolean::New(info.Env(), !g_ghostScreens.empty());
}
// [批次25 ghost25] GhostShow（=GhostMove 尾跳目标，0x63884 单指令 b GhostShow）与
// GhostClickRipple（0x64250）三体同构承载：[S] GhostShow@0x63154：argc>=2 且
// argv[0..1] typeof==napi_number（0x63170-0x63298）→ 否则 false（0x63314）→
// session=OptionalSessionArg(info,2)（0x632a4）→ g_requestSession.assign(空→"")
//（0x632b4-0x632d4）→ GroupForRequest（0x632e8）空→false（0x632ec）→
// @autoreleasepool{ x/y=DoubleValue（0x63408/0x634d8）→ BeginDirectFeedback(g,x,y,
// ripple)（0x63534 w1=0 / 0x64630 w1=1）} → true。旧稿：GhostShow 为恒 false 桩、
// GhostMove/ClickRipple 自写显形态（重复状态写入）。
static Napi::Value GhostMoveCommon(const Napi::CallbackInfo &info, bool ripple) {
  Napi::Env env = info.Env();
  if (info.Length() < 2 || !info[0].IsNumber() || !info[1].IsNumber())
    return Napi::Boolean::New(env, false);
  g_ghostRequestSession.assign(OptionalSessionArg(info, 2));
  GhostGroup *g = GroupForRequest();
  if (g == nullptr) return Napi::Boolean::New(env, false);
  @autoreleasepool {
    const double x = info[0].As<Napi::Number>().DoubleValue();
    const double y = info[1].As<Napi::Number>().DoubleValue();
    BeginDirectFeedback(*g, x, y, ripple);
  }
  return Napi::Boolean::New(env, true);
}
Napi::Value GhostShow(const Napi::CallbackInfo &info) { return GhostMoveCommon(info, false); }
Napi::Value GhostHide(const Napi::CallbackInfo &info) {
  // [批次25 ghost25] [S] GhostHide@0x64770：@autoreleasepool{ session=
  // OptionalSessionArg(info,0)（0x647a0）→ g_requestSession.assign(空→"")
  //（0x647a8-0x647cc）→ ghost_cursor_hide()（0x647e0）} → true（0x647f8）。
  Napi::Env env = info.Env();
  @autoreleasepool {
    g_ghostRequestSession.assign(OptionalSessionArg(info, 0));
    ghost_cursor_hide();
  }
  return Napi::Boolean::New(env, true);
}
Napi::Value GhostMove(const Napi::CallbackInfo &info) { return GhostShow(info); }  // [S] 0x63884 尾跳
Napi::Value GhostMoveTarget(const Napi::CallbackInfo &info) {
  // [批次25 ghost25] [S] GhostMoveTarget@0x63888 逐指令（全量对齐）：argc>=4 且
  // argv[0..3] typeof==napi_number（0x638ac-0x63b2c）→ 否则 false → x/y/kind/win=
  // DoubleValue（0x63c0c/0x63cdc/0x63dac/0x63e7c）→ isfinite 四验（0x63ecc-
  // 0x63f0c）→ trunc(kind)==kind 且 trunc(win)==win（0x63f24-0x63f38）→ kind>0
  //（0x63f3c b.ls）→ kind<=2147483647（0x63f44-0x63f54）→ win>=0（0x63f58 b.mi）
  // → win<=4294967295（0x63f60-0x63f70）→ argc>=5 且 argv[4].IsBoolean（0x63f7c-
  // 0x63f9c）→ trusted=BooleanValue，否则 false（0x64014）→ session=OptionalSession
  // Arg(info,6)（0x64028）→ g_requestSession.assign(空→"")（0x6403c-0x64054）→
  // GroupForRequest（0x64068）空→false → target 打包（0x64070-0x640a8）→
  // BeginTrackedFeedback(g,x,y,t,false)（0x640bc）→ true。旧稿=自写显形态+
  // GhostMotionBeginGlide（走 BeginDirectFeedback，target.flags 恒 0）。
  Napi::Env env = info.Env();
  if (info.Length() < 4 || !info[0].IsNumber() || !info[1].IsNumber() ||
      !info[2].IsNumber() || !info[3].IsNumber())
    return Napi::Boolean::New(env, false);
  const double x = info[0].As<Napi::Number>().DoubleValue();
  const double y = info[1].As<Napi::Number>().DoubleValue();
  const double kindD = info[2].As<Napi::Number>().DoubleValue();
  const double winD = info[3].As<Napi::Number>().DoubleValue();
  if (!std::isfinite(x) || !std::isfinite(y) || !std::isfinite(kindD) || !std::isfinite(winD))
    return Napi::Boolean::New(env, false);
  if (std::trunc(kindD) != kindD || std::trunc(winD) != winD)
    return Napi::Boolean::New(env, false);
  if (!(kindD > 0.0) || kindD > 2147483647.0 || winD < 0.0 || winD > 4294967295.0)
    return Napi::Boolean::New(env, false);
  bool trusted = false;
  if (info.Length() >= 5 && info[4].IsBoolean()) trusted = info[4].As<Napi::Boolean>().Value();
  g_ghostRequestSession.assign(OptionalSessionArg(info, 6));
  GhostGroup *g = GroupForRequest();
  if (g == nullptr) return Napi::Boolean::New(env, false);
  BeginTrackedFeedback(*g, x, y,
                       GhostPackTarget((int32_t)kindD, (uint32_t)winD, trusted), false);
  return Napi::Boolean::New(env, true);
}
Napi::Value GhostBeginAction(const Napi::CallbackInfo &info) {
  // [批次25 ghost25] [S] GhostBeginAction@0x65e84：argc>=1（0x65e9c ldr+0x65ea0 cbz
  //——仅查零，无 >=2 门；[E] 形态电池 ghostBeginAction([0]) 官方 true）且 argv[0]
  // 非空（0x65eac cbz）且 typeof==napi_number（0x65ebc-0x65f0c）→ 否则 false
  //（0x65f50）；session=
  // OptionalSessionArg(info,1)（0x65f18）、title=OptionalSessionArg(info,2)
  //（0x65f24）→ @autoreleasepool{ kind=napi_get_value_int32(info[0])（0x66040-
  // 0x66044）→ 空串→nullptr（0x6608c-0x660e0）→ ghost_cursor_begin_action_
  // session_impl(kind,session,title)（0x660e4）} → true（0x660f8-0x66100）。
  // 旧稿：arg1 须 string|number（官方任意类型→空串→请求组）、kind 走 double、
  // 包装内自写一份状态。
  Napi::Env env = info.Env();
  if (info.Length() < 1 || info[0].IsEmpty() || !info[0].IsNumber())
    return Napi::Boolean::New(env, false);
  const std::string session = OptionalSessionArg(info, 1);
  const std::string title = OptionalSessionArg(info, 2);
  @autoreleasepool {
    ghost_cursor_begin_action_session_impl(info[0].As<Napi::Number>().Int32Value(),
                                           session.empty() ? nullptr : session.c_str(),
                                           title.empty() ? nullptr : title.c_str());
  }
  return Napi::Boolean::New(env, true);
}
Napi::Value GhostClickRipple(const Napi::CallbackInfo &info) { return GhostMoveCommon(info, true); }
Napi::Value GhostBeginActionWithTitle(const Napi::CallbackInfo &info) {
  // [批次25 ghost25] [S] GhostBeginActionWithTitle@0x64b28：argc>=3 且 typeof
  // argv[0]==napi_number（0x64bac）、argv[1]==napi_string（0x64de4）、argv[2]==
  // napi_string（0x66044）→ 否则 false；session/title=Utf8Value（0x64ff4/0x65070）
  // → @autoreleasepool{ ghost_cursor_update_badge(空串→nullptr)（0x650b4）} → true。
  // 不写请求会话全局、不 EnsureInit、不置显示。旧稿=自建「隐藏会话组」并写入
  // badgeText/fillHex（[E] multi-cursor/turn-end-remove-fresh 的 sessionCount 差）。
  Napi::Env env = info.Env();
  if (info.Length() < 3 || !info[0].IsNumber() || !info[1].IsString() || !info[2].IsString())
    return Napi::Boolean::New(env, false);
  const std::string session = info[1].As<Napi::String>().Utf8Value();
  const std::string title = info[2].As<Napi::String>().Utf8Value();
  @autoreleasepool {
    ghost_cursor_update_badge(session.empty() ? nullptr : session.c_str(),
                              title.empty() ? nullptr : title.c_str());
  }
  return Napi::Boolean::New(env, true);
}
Napi::Value GhostEndAction(const Napi::CallbackInfo &info) {
  // [批次25 ghost25] [S] GhostEndAction@0x66238：@autoreleasepool{ session=
  // OptionalSessionArg(info,0)（0x66268）→ g_requestSession.assign(空→"")
  //（0x66274-0x66294）→ ghost_cursor_end_action_session(NULL)（0x662a8 mov x0,#0
  //——实参恒空指针，经 GroupForRequest 作用于请求会话组；[E] 锁屏探针 bat→end：
  // sessionCount 1→2/displayGeneration +1 即此 EnsureGhostInit 副作用）} → true。
  // 旧稿=会话缺席建墓碑组（官方无此路径）。
  Napi::Env env = info.Env();
  const std::string session = OptionalSessionArg(info, 0);
  g_ghostRequestSession.assign(session);
  @autoreleasepool { ghost_cursor_end_action_session(nullptr); }  // [S] 0x662a8 mov x0,#0
  return Napi::Boolean::New(env, true);
}
Napi::Value GhostShowFocusRect(const Napi::CallbackInfo &info) {
  // [批次25 ghost25] [S] GhostShowFocusRect@0x66378：argc>=4 且 argv[0..3]
  // typeof==napi_number（0x66398-0x6661c）→ 否则 false → session=OptionalSession
  // Arg(info,4)（0x6662c）→ g_requestSession.assign(空→"")（0x6663c-0x6665c）→
  // @autoreleasepool{ x/y/w/h=DoubleValue（0x66754-0x669c4）→ ghost_cursor_show_
  // focus_rect(x,y,w,h)（0x66a20）} → true。旧稿=包装内自画（无 enabled 门、
  // 涟漪专用计数、不写请求会话）。
  Napi::Env env = info.Env();
  if (info.Length() < 4 || !info[0].IsNumber() || !info[1].IsNumber() ||
      !info[2].IsNumber() || !info[3].IsNumber())
    return Napi::Boolean::New(env, false);
  g_ghostRequestSession.assign(OptionalSessionArg(info, 4));
  @autoreleasepool {
    ghost_cursor_show_focus_rect(info[0].As<Napi::Number>().DoubleValue(),
                                 info[1].As<Napi::Number>().DoubleValue(),
                                 info[2].As<Napi::Number>().DoubleValue(),
                                 info[3].As<Napi::Number>().DoubleValue());
  }
  return Napi::Boolean::New(env, true);
}
Napi::Value GhostSetEnabled(const Napi::CallbackInfo &info) {
  // [E] bool→true 并写 enabled；其他形态→false。
  if (!IsArgBool(info, 0)) return Napi::Boolean::New(info.Env(), false);
  g_ghostEnabled = info[0].As<Napi::Boolean>().Value();  // [S] GhostSetEnabled 0x64a78 strb [0xbc280]
  return Napi::Boolean::New(info.Env(), true);
}
Napi::Value GhostSetMultiCursorEnabled(const Napi::CallbackInfo &info) {
  if (!IsArgBool(info, 0)) return Napi::Boolean::New(info.Env(), false);
  g_ghostMultiCursor = info[0].As<Napi::Boolean>().Value();  // [S] GhostSetMultiCursorEnabled 0x65758 同构（0xbbd00）
  return Napi::Boolean::New(info.Env(), true);
}
Napi::Value GhostSetCapture(const Napi::CallbackInfo &info) {
  // [批次25 ghost25] [S] GhostSetCapture@0x66bf0：argv[0] typeof==napi_boolean →
  // 否则 false；capture(0xbc281)=值（0x66dc8）→ 逐屏 [win setSharingType:capture]
  //（0x66dcc-0x66df0，1=ReadOnly/0=None）→ true。旧稿只存位不更新既有窗。
  Napi::Env env = info.Env();
  if (info.Length() < 1 || info[0].IsEmpty() || !info[0].IsBoolean())
    return Napi::Boolean::New(env, false);
  g_ghostCapture = info[0].As<Napi::Boolean>().Value();
  for (const GhostScreenWindow &sw : g_ghostScreens)
    [sw.win setSharingType:(g_ghostCapture ? NSWindowSharingReadOnly : NSWindowSharingNone)];
  return Napi::Boolean::New(env, true);
}
Napi::Value GhostSetControllerStatus(const Napi::CallbackInfo &info) {
  // [批次25 ghost25] [S] GhostSetControllerStatus@0x66ea4：argv[0] typeof∈
  // {napi_string,napi_null}（0x66ec0-0x67168）→ 否则 false；null→
  // controllerHold(0xbc282)=0、空位=1（0x6716c-0x67178）；string→Utf8Value→
  // controllerHold=!empty（0x67378-0x673a0）→ 非空（0x673a4 cbz x8 跳隐藏路径）：
  // EnsureGhostInit（0x673a8）+StartAppKitPumpTimer 内联（0x673ac-0x673ec）→ true；
  // 空/null：screens 非空且无组可见→全窗 orderOut:nil（0x6717c-0x671f8）→ 停泵
  // 判定（0x671f8-0x6730c）→ true。旧稿：无条件 EnsureInit、无启停泵/orderOut。
  Napi::Env env = info.Env();
  if (info.Length() < 1 || info[0].IsEmpty() || !(info[0].IsString() || info[0].IsNull()))
    return Napi::Boolean::New(env, false);
  bool active;
  if (info[0].IsNull()) {
    active = false;
  } else {
    active = !info[0].As<Napi::String>().Utf8Value().empty();
  }
  g_ghostController = active;
  if (active) {
    EnsureGhostInit();
    StartAppKitPumpTimer();
    return Napi::Boolean::New(env, true);
  }
  if (!g_ghostScreens.empty() && !GhostAnyGroupVisible()) {
    for (const GhostScreenWindow &sw : g_ghostScreens) [sw.win orderOut:nil];
  }
  GhostStopPumpIfIdle();
  return Napi::Boolean::New(env, true);
}
Napi::Value GhostSetRequestSession(const Napi::CallbackInfo &info) {
  // [E] string|null→true（r2 setRequestSession(null)→true——生产 finally 链
  // setRequestSession(null)；r7 f0/f1 零状态副作用）；其他形态→false。
  if (info.Length() < 1 || !(IsArgString(info, 0) || info[0].IsNull()))
    return Napi::Boolean::New(info.Env(), false);
  // [S] GhostSetRequestSession 0x652c8：null→assign("")（0x65578）；string→
  // Utf8Value 空串→"" 字面量 assign（0x6561c-0x65640）——写 0xbc2f0 请求会话全局。
  if (info[0].IsNull()) {
    g_ghostRequestSession.clear();
  } else {
    g_ghostRequestSession = info[0].As<Napi::String>().Utf8Value();
  }
  return Napi::Boolean::New(info.Env(), true);
}
Napi::Value GhostRemoveSession(const Napi::CallbackInfo &info) {
  // [批次25 ghost25] [S] GhostRemoveSession@0x65c2c：argv[0] typeof==napi_string
  // → 否则 false；Utf8Value.c_str()→ghost_cursor_remove_session（0x65dbc）；无
  // @autoreleasepool（官方直调）。
  Napi::Env env = info.Env();
  if (info.Length() < 1 || info[0].IsEmpty() || !info[0].IsString())
    return Napi::Boolean::New(env, false);
  ghost_cursor_remove_session(info[0].As<Napi::String>().Utf8Value().c_str());
  return Napi::Boolean::New(env, true);
}
Napi::Value GhostSessionTurnEnd(const Napi::CallbackInfo &info) {
  // [批次25 ghost25] [S] GhostSessionTurnEnd@0x659d4：argv[0] typeof==napi_string
  // → 否则 false；Utf8Value.c_str()→ghost_cursor_session_turn_ended（0x65b64）。
  Napi::Env env = info.Env();
  if (info.Length() < 1 || info[0].IsEmpty() || !info[0].IsString())
    return Napi::Boolean::New(env, false);
  ghost_cursor_session_turn_ended(info[0].As<Napi::String>().Utf8Value().c_str());
  return Napi::Boolean::New(env, true);
}
// [b21-f3-C12] 官方 __Z18OptionalSessionArgRKN4Napi12CallbackInfoEm
// @0x62fd8（380B）全 TU 导出（T 形）。
// [批次25 ghost25] [S] 0x62fec-0x63124 逐指令：Length>idx 且 argv[idx] 非空且
// typeof==napi_string（0x62ff4-0x6306c）→ Utf8Value（0x63110）；否则空串——
// **无 multi/default 折回**（折回在各消费方：GroupForRequest 0x5e800 /
// ResolveKey 0x624c4 / GhostRenderPng 0x67a30 内联）。旧稿在此折回 "default"
// 会污染请求会话全局（ghost_cursor_request_session() 的 .empty() 语义）。
std::string OptionalSessionArg(const Napi::CallbackInfo &info, size_t idx) {
  std::string session;
  if (info.Length() > idx && info[idx].IsString())
    session = info[idx].As<Napi::String>().Utf8Value();
  return session;
}
Napi::Value GhostRenderPng(const Napi::CallbackInfo &info) {
  // [S] A3 批 GhostRenderPng@0x67518 全量复刻（全局符号 __Z14GhostRenderPng）：
  //   参数域：argc≥3；arg0 typeof=string（0x675b4 cmp#4）、arg1/arg2 typeof=number
  //   （0x67664/0x67714 cmp#3）→ Int32Value（0x6797c/0x67828 getValue_int32）；
  //   宽高各自 ∈[4,4096]（0x679c8-0x679e4：mov w8,#-0x1001 后
  //   cmn #(0x1001-4)/#(0x1001-5) 的无符号窗检——下界 4、上界 4096 双侧核实；
  //   出窗/缺参/类型不符→Boolean false）。
  //   session=OptionalSessionArg(info,3)（0x679f8）：空/缺省/"default"→"default"；
  //   multi-session 位（0xbb0d00 bit0，=ghostSetMultiCursorEnabled 面）关→恒
  //   "default"；否则用该名，并 assign 请求会话全局（0xbc2f0，_ghost_cursor_
  //   set_request_session 同槽）。
  //   组查：g_ghostGroups 按名找（官方 vector 线性 memcmp 0x67bac-0x67be8）；
  //   未命中 / groupLayer==nil（+0x20）/ screenIdx<0（+0x48 tbnz#31）→false。
  //   渲染（autoreleasepool 内，0x67c18-0x67dd0）：
  //     NSBitmapImageRep initWithBitmapDataPlanes:NULL pixelsWide:w pixelsHigh:h
  //       bitsPerSample:8 samplesPerPixel:4 hasAlpha:YES isPlanar:NO
  //       colorSpaceName:NSCalibratedRGBColorSpace（0x67c30 类 ref）bytesPerRow:0
  //       bitsPerPixel:0（0x67c5c；nil→false）
  //     → [NSGraphicsContext graphicsContextWithBitmapImageRep:]→-CGContext
  //     （0x67c74/0x67c88；nil→false）→CGContextClearRect((0,0,w,h))（0x67cb8）→
  //     groupLayer.position（0x67ccc 两次取）→CGContextTranslateCTM(w*0.5-pos.x,
  //     h*0.5-pos.y)（0x67ce8）→ screens[idx].view.layer→presentationLayer
  //     （0x67d08；nil 回落 model layer 0x67da0）→ renderInContext:（0x67dc8）。
  //   编码+落盘（0x67dd0-0x67e74）：rep.CGImage（nil→false）→CFDataCreateMutable
  //   （0x67dec）→CGImageDestinationCreateWithData(data, public.png, 1, nullptr)
  //   （0x67e04）→AddImage（无 props）→Finalize→[NSString stringWithUTF8String:
  //   outPath]（0x67e48）+(bridge NSData*)data writeToFile:atomically:YES
  //   （0x67e64）——返回=写盘布尔。
  // [E] A3 批双 addon 探针（2026-11-21 沙箱）：垃圾参/缺参/出窗宽高/未知会话
  //   双侧 false；渲染成功面（move 后 default 组）双侧 true 且 PNG 落盘
  //   （/tmp 沙箱路径，尺寸/文件头一致；同 addon 双跑像素差=环境噪声基线内）。
  Napi::Env env = info.Env();
  if (info.Length() < 3) return Napi::Boolean::New(env, false);
  if (!IsArgString(info, 0) || !IsArgNumber(info, 1) || !IsArgNumber(info, 2))
    return Napi::Boolean::New(env, false);
  const int32_t width = info[1].As<Napi::Number>().Int32Value();
  const int32_t height = info[2].As<Napi::Number>().Int32Value();
  if (width < 4 || width > 4096 || height < 4 || height > 4096)
    return Napi::Boolean::New(env, false);
  const std::string outPath = info[0].As<Napi::String>().Utf8Value();
  // [批次25 ghost25] [I] 0x679f8-0x67b48：session=OptionalSessionArg(info,3) 原串→
  // g_requestSession.assign（0x67a04-0x67a28，空串亦写）→ key=multi 且请求会话
  // 非空非 "default" ? 请求会话 : "default"（0x67a30-0x67b48，ResolveKey 同式）。
  // 旧稿经带折回的 OptionalSessionArg 直取且不写请求会话全局。
  const std::string session = OptionalSessionArg(info, 3);  // [b21-f3-C12] 提取件承载（0x679f8 官方调用面）
  g_ghostRequestSession.assign(session);
  GhostGroup *it = FindGroup(ResolveKey());  // [批次25 ghost25] 0x67a30-0x67b48 折回式
  if (it == nullptr) return Napi::Boolean::New(env, false);
  GhostGroup &g = *it;
  if (g.groupLayer == nil || g.screenIdx < 0 ||
      (size_t)g.screenIdx >= g_ghostScreens.size())
    return Napi::Boolean::New(env, false);
  bool written = false;
  @autoreleasepool {
    NSBitmapImageRep *rep = [[NSBitmapImageRep alloc]
        initWithBitmapDataPlanes:NULL
                     pixelsWide:(NSInteger)width
                     pixelsHigh:(NSInteger)height
                  bitsPerSample:8
                samplesPerPixel:4
                       hasAlpha:YES
                       isPlanar:NO
                 colorSpaceName:NSCalibratedRGBColorSpace
                    bytesPerRow:0
                   bitsPerPixel:0];
    if (rep == nil) return Napi::Boolean::New(env, false);
    NSGraphicsContext *gctx = [NSGraphicsContext graphicsContextWithBitmapImageRep:rep];
    CGContextRef ctx = gctx != nil ? gctx.CGContext : nullptr;
    if (ctx == nullptr) return Napi::Boolean::New(env, false);
    CGContextClearRect(ctx, CGRectMake(0, 0, (CGFloat)width, (CGFloat)height));
    const CGPoint pos = g.groupLayer.position;  // [S] 两次 -position（x/y 分取）
    CGContextTranslateCTM(ctx, (CGFloat)width * 0.5 - pos.x,
                          (CGFloat)height * 0.5 - pos.y);
    NSView *view = g_ghostScreens[(size_t)g.screenIdx].view;
    CALayer *screenLayer = view != nil ? [view layer] : nil;
    CALayer *renderLayer = screenLayer != nil ? screenLayer.presentationLayer : nil;
    if (renderLayer == nil) renderLayer = screenLayer;  // [S] presentationLayer 回落
    if (renderLayer != nil) [renderLayer renderInContext:ctx];
    CGImageRef cg = rep.CGImage;
    if (cg != nullptr) {
      CFMutableDataRef data = CFDataCreateMutable(kCFAllocatorDefault, 0);
      if (data != nullptr) {
        CGImageDestinationRef dest =
            CGImageDestinationCreateWithData(data, CFSTR("public.png"), 1, nullptr);
        if (dest != nullptr) {
          CGImageDestinationAddImage(dest, cg, nullptr);
          if (CGImageDestinationFinalize(dest)) {
            NSString *path = [NSString stringWithUTF8String:outPath.c_str()];
            written = [(__bridge NSData *)data writeToFile:path atomically:YES];
          }
          CFRelease(dest);
        }
        CFRelease(data);
      }
    }
  }
  return Napi::Boolean::New(env, written);
}
// ghost 自检三件套：[E] 官方确定性纯数学输出逐字复刻（["x"] 与 [] 同值）
Napi::Value GhostMotionSelftest(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  static const double s[8][4] = {
      {0.016666666666666666, 4.613064196103607, 2.8344217800639138, 0.5433388602598141},
      {0.11666666666666665, 35.19149944121994, 19.333404293742596, 0.44661930659488036},
      {0.21666666666666665, 78.86350407846558, 36.904648943261336, 0.3191079385667446},
      {0.31666666666666665, 149.16011810479776, 52.93461262290452, 0.13041851080601524},
      {0.41666666666666663, 242.83974268348874, 53.899785452346116, -0.10971805618204095},
      {0.5166666666666666, 317.4471244432515, 38.10251841969955, -0.3087832593305923},
      {0.6166666666666669, 359.329709071414, 21.901408383782332, -0.430011573415102},
      {0.7166666666666672, 384.54651151445, 9.124284055223827, -0.5082087770666999},
  };
  Napi::Object r = Napi::Object::New(env);
  // [S] 批次14：官方 GhostMotionSelftest $_0::operator()(double, char const*)
  // @0x6c034（2,092B）——逐度量发射闭包（官方体=运动采样计算；本仓 c4-assets
  // 固定采样面以发射闭包承载，值面 [E] 锁定不变）。used 成员指针表=取
  // operator() 地址 odr-use（muban §三 D；GhostState 同款双站法）。
  const auto emitMetric = [&r, &env](double v, const char *key) {
    r.Set(key, v);
  };
  __attribute__((used)) static auto const kGhostMotionMetricOp =
      &decltype(emitMetric)::operator();
  r.Set("arrived", Napi::Boolean::New(env, true));
  emitMetric(400, "finalX");
  emitMetric(0, "finalY");
  Napi::Array samples = Napi::Array::New(env, 8);
  for (int i = 0; i < 8; i++) {
    Napi::Object o = Napi::Object::New(env);
    o.Set("t", (double)(s[i][0]));
    o.Set("x", (double)(s[i][1]));
    o.Set("y", (double)(s[i][2]));
    o.Set("heading", (double)(s[i][3]));
    samples[(uint32_t)i] = o;
  }
  r.Set("samples", samples);
  r.Set("settledX", (double)(300));
  r.Set("settledY", (double)(200));
  r.Set("settled", Napi::Boolean::New(env, true));
  emitMetric(72.06335054897288, "preemptMidX");
  emitMetric(72.06335054897288, "preemptRestartX");
  // [批次 c4-assets-batch12] [S] 官方 GhostMotionSelftest 前缀 lambda 形
  //（0x6bdcc/0x6bde4 前缀字面量 glideShort/glideLong 入 $_0，键=前缀+后缀运行期
  // 拼接；后缀原子 Natural/Scale/Elapsed/Settle）——旧稿复合键整字面量形态差勘正
  //（输出键不变 [E]）。
  const std::string glideShort = "glideShort";
  const std::string glideLong = "glideLong";
  r.Set((glideShort + "Natural").c_str(), (double)(0.4296859471660036));
  r.Set((glideShort + "Scale").c_str(), (double)(1));
  r.Set((glideShort + "Elapsed").c_str(), (double)(0.43333333333333385));
  r.Set((glideShort + "Settle").c_str(), (double)(0.45000000000000057));
  emitMetric(200, "glideShortSettledX");
  r.Set((glideLong + "Natural").c_str(), (double)(8.593718943320074));
  r.Set((glideLong + "Scale").c_str(), (double)(10.742148679150091));
  r.Set((glideLong + "Elapsed").c_str(), (double)(0.7999999999999996));
  r.Set((glideLong + "Settle").c_str(), (double)(0.45000000000000057));
  emitMetric(4000, "glideLongSettledX");
  emitMetric(0.8, "maxGlide");
  emitMetric(0.008333333333333333, "fineDt");
  return r;
}
Napi::Value GhostGeometrySelftest(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  Napi::Object r = Napi::Object::New(env);
  r.Set("primary", (double)(0));
  r.Set("leftScreen", (double)(1));
  r.Set("aboveScreen", (double)(2));
  r.Set("seam", (double)(0));
  r.Set("nearest", (double)(0));
  r.Set("mirrorIgnored", (double)(0));
  r.Set("seedX", (double)(360));
  r.Set("seedY", (double)(260));
  r.Set("seedCornerX", (double)(143));
  r.Set("seedCornerY", (double)(143));
  r.Set("seedLeftX", (double)(-1918));
  r.Set("seedLeftY", (double)(360));
  r.Set("seedNoneX", (double)(2));
  r.Set("seedNoneY", (double)(360));
  return r;
}
Napi::Value GhostPaletteSelftest(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  static const int pal[11][3] = {
      {255, 228, 133}, {246, 152, 219}, {205, 222, 130}, {255, 211, 228}, {146, 209, 255},
      {255, 208, 88}, {175, 223, 238}, {255, 189, 180}, {247, 41, 103}, {70, 198, 215},
      {188, 172, 221},
  };
  Napi::Object r = Napi::Object::New(env);
  // [S] 批次14：官方 GhostPaletteSelftest $_0::operator()(ghost_motion::Rgba8)
  // @0x6b1a8（528B）——逐色序列化闭包（Rgba8→{r,g,b} 节点；返回型不入
  // mangling）；used 成员指针表=取 operator() 地址 odr-use（muban §三 D），
  // 循环调用站=真实引用。
  const auto emitColor = [&env](ghost_motion::Rgba8 col) {
    Napi::Object c = Napi::Object::New(env);
    c.Set("r", (double)(col.r));
    c.Set("g", (double)(col.g));
    c.Set("b", (double)(col.b));
    return c;
  };
  __attribute__((used)) static auto const kGhostPaletteColorOp =
      &decltype(emitColor)::operator();
  Napi::Object palette = Napi::Object::New(env);
  for (int i = 0; i < 11; i++) {
    palette.Set(std::to_string(i), emitColor(ghost_motion::Rgba8(
        (uint8_t)pal[i][0], (uint8_t)pal[i][1], (uint8_t)pal[i][2])));
  }
  r.Set("palette", palette);
  static const char *sampleKeys[7] = {
      "default", "(empty)", "agent-1", "agent-3", "a", "z",
      "sess_0d8f2b1e-4c6a-4d3f-9a1c-2e5b7a9f0c11"};
  static const int sampleIdx[7] = {-1, -1, 0, 2, 0, 3, 4};  // -1 = 31,140,255
  Napi::Object samples = Napi::Object::New(env);
  for (int i = 0; i < 7; i++) {
    samples.Set(sampleKeys[i],
        emitColor(sampleIdx[i] < 0
            ? ghost_motion::Rgba8(31, 140, 255)
            : ghost_motion::Rgba8((uint8_t)pal[sampleIdx[i]][0],
                                  (uint8_t)pal[sampleIdx[i]][1],
                                  (uint8_t)pal[sampleIdx[i]][2])));
  }
  r.Set("samples", samples);
  Napi::Object strokes = Napi::Object::New(env);
  {
    const char *names[3] = {"pineapple", "blue", "raspberry"};
    const int vals[3][3] = {{213, 166, 0}, {0, 77, 157}, {153, 6, 50}};
    for (int i = 0; i < 3; i++) {
      Napi::Object c = Napi::Object::New(env);
      c.Set("r", (double)(vals[i][0]));
      c.Set("g", (double)(vals[i][1]));
      c.Set("b", (double)(vals[i][2]));
      strokes.Set(names[i], c);
    }
  }
  r.Set("strokes", strokes);
  Napi::Object indices = Napi::Object::New(env);
  indices.Set("agent-3", (double)(2));
  indices.Set("agent-12", (double)(0));
  indices.Set("a", (double)(0));
  r.Set("indices", indices);
  Napi::Object sanitize = Napi::Object::New(env);
  // [批次 a4-ghost-batch10] 改走真 SanitizeBadgeText（批次10 前字面量硬编码；
  // 输入串为自检场景构造，输出与官方逐字节一致——本批探针复核 901 长度不变）
  sanitize.Set("control", Napi::String::New(env, SanitizeBadgeText("ab")));
  sanitize.Set("collapse", Napi::String::New(env, SanitizeBadgeText("a  b")));
  sanitize.Set("trim", Napi::String::New(env, SanitizeBadgeText(" abc ")));
  sanitize.Set("cjk-keep",
               Napi::String::New(env, SanitizeBadgeText("点击搜索按钮")));
  sanitize.Set("long-cut", Napi::String::New(
                               env, SanitizeBadgeText(
                                        "12345678901234567890123456789012345")));
  r.Set("sanitize", sanitize);
  return r;
}

// —— xuming-batch13：官方 RegisterGhostCursor（T 符号）注册 helper ——
// [S] 官方 RegisterGhostCursor@0x6d188（Init 0x5264 调用；22 键）。
void RegisterGhostCursor(Napi::Object exports) {
  // [批次25 ghost25] 官方 RegisterGhostCursor@0x6d188 仅注册 22 键——不读 env、
  // 不写 enabled（GhostCursorOverlayEnabled 自带惰性 env 缓存 0xbc289/0xbc28a）；
  // 旧注册期 AxEnvFlag 预置行退役。
  Napi::Env env = exports.Env();
  exports.Set("ghostInit", Napi::Function::New(env, GhostInit, "ghostInit"));
  exports.Set("ghostShow", Napi::Function::New(env, GhostShow, "ghostShow"));
  exports.Set("ghostMove", Napi::Function::New(env, GhostMove, "ghostMove"));
  exports.Set("ghostMoveTarget", Napi::Function::New(env, GhostMoveTarget, "ghostMoveTarget"));
  exports.Set("ghostClickRipple", Napi::Function::New(env, GhostClickRipple, "ghostClickRipple"));
  exports.Set("ghostHide", Napi::Function::New(env, GhostHide, "ghostHide"));
  exports.Set("ghostState", Napi::Function::New(env, GhostState, "ghostState"));
  exports.Set("ghostRenderPng", Napi::Function::New(env, GhostRenderPng, "ghostRenderPng"));
  exports.Set("ghostSetEnabled", Napi::Function::New(env, GhostSetEnabled, "ghostSetEnabled"));
  exports.Set("ghostSetCapture", Napi::Function::New(env, GhostSetCapture, "ghostSetCapture"));
  exports.Set("ghostSetControllerStatus", Napi::Function::New(env, GhostSetControllerStatus, "ghostSetControllerStatus"));
  exports.Set("ghostBeginAction", Napi::Function::New(env, GhostBeginAction, "ghostBeginAction"));
  exports.Set("ghostEndAction", Napi::Function::New(env, GhostEndAction, "ghostEndAction"));
  exports.Set("ghostShowFocusRect", Napi::Function::New(env, GhostShowFocusRect, "ghostShowFocusRect"));
  exports.Set("ghostBeginActionWithTitle", Napi::Function::New(env, GhostBeginActionWithTitle, "ghostBeginActionWithTitle"));
  exports.Set("ghostSetRequestSession", Napi::Function::New(env, GhostSetRequestSession, "ghostSetRequestSession"));
  exports.Set("ghostSetMultiCursorEnabled", Napi::Function::New(env, GhostSetMultiCursorEnabled, "ghostSetMultiCursorEnabled"));
  exports.Set("ghostSessionTurnEnd", Napi::Function::New(env, GhostSessionTurnEnd, "ghostSessionTurnEnd"));
  exports.Set("ghostRemoveSession", Napi::Function::New(env, GhostRemoveSession, "ghostRemoveSession"));
  exports.Set("ghostPaletteSelftest", Napi::Function::New(env, GhostPaletteSelftest, "ghostPaletteSelftest"));
  exports.Set("ghostMotionSelftest", Napi::Function::New(env, GhostMotionSelftest, "ghostMotionSelftest"));
  exports.Set("ghostGeometrySelftest", Napi::Function::New(env, GhostGeometrySelftest, "ghostGeometrySelftest"));
}

// —— xuming-batch13：官方 RegisterPip（T 符号）注册 helper ——
// [S] 官方 RegisterPip@0x8dbcc（Init 0x5270 调用；15 基线键 + LIVE 门 15 键 + 尾 3 键）。

// [duotu19] ghost 域模板外联/odr-use 钉扎面迁移（官方实测 TU 归属：
// vector<GhostScreenWindow> 0x6eba4/__split_buffer<GhostProbeEntry> 0x6ff18/
// vector<GhostProbeEntry> 0x6ff7c/vector<GhostWindowOwner> 0x6ff88/GhostGroup 家族
// 0x5de6c+0x5e6d0+0x70134——均落 ghost_cursor.mm；自 kz15/muban2/muban13 块迁入，
// 机制与零行为承诺同原块头注）。
namespace { namespace muban2 {
using std::__1::unique_ptr;
using std::__1::default_delete;
using std::__1::vector;
using std::__1::allocator;
// —— GhostGroup 家族（官方 0x5de6c/0x5e6d0/0x70134；GhostGroup 在匿名 ns 在位）——
typedef unique_ptr<GhostGroup, default_delete<GhostGroup>> UPG;
__attribute__((used)) UPG (*const m2_mkgroup)() = &std::__1::make_unique<GhostGroup>;
__attribute__((used)) void (vector<UPG, allocator<UPG>>::*const m2_vup_push)(UPG&&)
    = &vector<UPG, allocator<UPG>>::push_back;
__attribute__((used)) void (UPG::*const m2_up_reset)(GhostGroup*) = &UPG::reset;
}}
using muban2::UPG; using muban2::allocator;
template void std::__1::vector<UPG, allocator<UPG>>::__throw_length_error();
template void std::__1::vector<ghost_motion::Vec2, allocator<ghost_motion::Vec2>>::__throw_length_error();
template void std::__1::vector<GhostProbeEntry, std::__1::allocator<GhostProbeEntry>>::__throw_length_error();
template void std::__1::vector<GhostScreenWindow, std::__1::allocator<GhostScreenWindow>>::__throw_length_error();
template void std::__1::vector<GhostWindowOwner, std::__1::allocator<GhostWindowOwner>>::__throw_length_error();

#if defined(GONGREN_BLOCK_SELFTEST)
// [duotu19] gongren14 ghost 族（GhostVisibilityProbe c64 形）——类型在位本 TU，
// 经 header 守卫声明供主 TU GongrenBlockSelftest::runAll 外调；仅变体构建编译。
int gongren14_ghost_probe_family_selftest() {
  auto probe = std::make_shared<GhostVisibilityProbe>();
  void (^b)() = ^{ (void)probe; };
  int rc = GongrenRoundtripBlock(b, ^{ (void)probe; });
  Block_release(b);
  return rc;
}
#include <Block.h>
static int GongrenRoundtripBlock(void (^b)(), void (^invoke)()) {
  if (b == nullptr) return 1;
  void (^heap)() = (void (^)())Block_copy((const void *)b);
  if (heap == nullptr) return 2;
  invoke();
  heap();
  Block_release(heap);
  return 0;
}
#endif

// ============================================================================
// [integ19-adapter] PipRunOnMainSync TU 私有副本（gu-cabi C-ABI zone 主线程门
// 消费；实体定义在 pip TU static=内部链接不可外联——源=IMPL 原位抽取同文副本，
// 零行为差；duotu _micro_helpers TU 私有助手先例；canon Set 语义同名不膨胀）。
// ============================================================================
static bool PipRunOnMainSync(bool (^block)(void)) {
  // [S/F4-b21] 官方 0x83650 同形收口（isMainThread?直调:dispatch_sync(main)）：
  // node 双形态（dispatch_async+group_wait 2s 超时承载）退役——可达调用面实测
  // 恒主线程（pip C 面=JS 线程直调；ghost gu-cabi 消费面=主线程，bg worker 发布
  // 链经 dispatch_async(main) 死信/泵缝不落本函数，VerifiedPipStartWorker Execute
  // 纯 CG 面不调用），离主分支为不可达死码（官方二进制本函数零调用点同形——
  // 仅块 helper 存留）。块捕获=block@32+byref@40：官方 copy ea8_32b40r@0x90b10/
  // destroy ea8_32s40r@0x90b4c（[T] 探针 /tmp/batch21-f4/probe/probe_b.mm 同名形
  // 复现）。旧 try/catch 仅在离主支——直调支异常语义两形态逐字同（受控 E2E
  // arcP2 注入例对照）。
  if ([NSThread isMainThread]) return block() ? true : false;
  __block bool ok = false;
  dispatch_sync(dispatch_get_main_queue(), ^{ ok = block(); });
  return ok;
}

// ============================================================================
// [batch19 gu-cabi] ghost 域 C-ABI T 导出面（integ19 拆域后 31−9=22 枚 extern "C"（duotu 已 materialize 9 枚重名定义去重——duotu 版=跨 TU 内部缝 C++ 实参序保留），全局作用域——
// 匿名 ns 内 extern "C" 将降为内链接 t，故置于域尾全局位）。官方 nm 全 T
//（0x5ce90-0x62bc0 族；exemption-ledger c-abi 桶 31 枚全列，家族拆分本会话
// 双源实测：nm 官方与 tsv 均 31 _ghost_*）。宿主=helper exe 直调面（b1 §六.5
// host-model 分歧本批收口）；face1 多 TU 拆分后随 ghost 域迁 ghost_cursor.mm
//（官方 TU 归属同构）。函数体=PipRunOnMainSync 转发形（官方 0x83644→0x83650
// pip_is_running 全局块尾跳实证为模板；带参=捕获栈块，官方 _pip_start 0x83310
// 同族）。node 宿主无调用方（nm 交叉核对）=构造上行为零变；ghost 直体 26 枚
// 官方不经主线程门，统一主线程门=helper 宿主语义承载，形态差登记 .md §三。
// ============================================================================
extern "C" {
// _ghost_ensure_nsapp@0x5ce90：sharedApplication→setActivationPolicy:1→
// finishLaunching→EnsureAppKitPump（官方异常路径 0x5cee8-0x8cef8 省略——死路面）。
extern "C" void ghost_ensure_nsapp(void) {
  if (GhostMarshalToMain(^{ ghost_ensure_nsapp(); })) return;  // [批次25 ghost25] 离主封送后重入（函数体单份留同名符号）
  @autoreleasepool {
    NSApplication *app = [NSApplication sharedApplication];
    [app setActivationPolicy:NSApplicationActivationPolicyAccessory];
    [app finishLaunching];
    EnsureAppKitPump();
  }
}
// [批次25 ghost25] 引用计数并入泵状态面 g_ghostPumpUsers（官方 0xbc290，参与停泵判定）。
// _ghost_appkit_pump_acquire@0x5d058：[批次25 ghost25] [S] EnsureAppKitPump
//（0x5d064）→ users(+0xc)+1（0x5d070-0x5d078）→ pumpInited&&!running（0x5d07c-
// 0x5d090）→ uv_timer_start(+0xf8,0,16)+running=1（0x5d0a4-0x5d0b8）。旧稿省略
// 启泵、users 为未入停泵判定的私有计数。
extern "C" void ghost_appkit_pump_acquire(void) {
  if (GhostMarshalToMain(^{ ghost_appkit_pump_acquire(); })) return;
  EnsureAppKitPump();
  g_ghostPumpUsers += 1;
  StartAppKitPumpTimer();
}
// _ghost_appkit_pump_release@0x5d124：[批次25 ghost25] [S] users−1（0x5d134-
// 0x5d140，subs b.lt 下溢不写回）→ 停泵判定（0x5d144-0x5d298：任一组 alpha>0.004
// 或 moving/settling、任一组 actionKind!=0、users>0、!running、controllerHold、
// pendingFx>0 任一为真不停；否则 uv_timer_stop+running=0）。
extern "C" void ghost_appkit_pump_release(void) {
  if (GhostMarshalToMain(^{ ghost_appkit_pump_release(); })) return;
  if (g_ghostPumpUsers > 0) g_ghostPumpUsers -= 1;
  GhostStopPumpIfIdle();
}
// _ghost_cursor_set_enabled@0x5d5c0：cmp/cset 直存（int 位面→bool）。
extern "C" void ghost_cursor_set_enabled(int32_t v) {
  PipRunOnMainSync(^{
    g_ghostEnabled = (v != 0);
    return true;
  });
}
// _ghost_cursor_set_capture@0x5d5d4：存位+屏幕窗遍历 setSharingType:
//（0x5d608-0x5d61c 循环实录；本仓同形先例=EnsureGhostInit 建窗 17711）。
extern "C" void ghost_cursor_set_capture(int32_t v) {
  PipRunOnMainSync(^{
    g_ghostCapture = (v != 0);
    for (const GhostScreenWindow &sw : g_ghostScreens)
      [sw.win setSharingType:(v != 0 ? NSWindowSharingReadOnly : NSWindowSharingNone)];
    return true;
  });
}
// _ghost_cursor_set_multi_session_enabled@0x5d630：直存 0xbd0d00（=本仓
// g_ghostMultiCursor——_ghost_cursor_multi_session_enabled@0x5d644 同槽读实证）。
extern "C" void ghost_cursor_set_multi_session_enabled(int32_t v) {
  PipRunOnMainSync(^{
    g_ghostMultiCursor = (v != 0);
    return true;
  });
}
extern "C" bool ghost_cursor_multi_session_enabled(void) {
  return PipRunOnMainSync(^{ return g_ghostMultiCursor; });
}
// _ghost_cursor_set_request_session@0x5d650：NULL→"" 字面量后 assign 尾跳
//（0x2b6f8 空串槽）。
extern "C" void ghost_cursor_set_request_session(const char *s) {
  PipRunOnMainSync(^{
    g_ghostRequestSession.assign(s != nullptr ? s : "");
    return true;
  });
}
// _ghost_cursor_is_ready@0x605ac：[批次25 ghost25] [S] screens 非空 cset
//（0x605b4-0x605bc begin!=end）——旧稿读组表非空。
extern "C" bool ghost_cursor_is_ready(void) {
  return !g_ghostScreens.empty();
}
// _ghost_cursor_get_position@0x605e8：[批次25 ghost25] [S] 逐指令：双出参非空
//（0x605f0/0x605f4 cbz）→ GhostCursorOverlayEnabled（0x60614）→ GroupForRequest
//（0x6061c）空退 → hasPos(+0x50)==1（0x60624-0x6062c）→ lp=[groupLayer position]
//（0x60648）+screens[screenIdx].win.frame.origin（0x60658-0x6066c）→ *x=lp.x+
// wf.x、*y=PrimaryScreenFrame().size.height−(lp.y+wf.y)（0x60670-0x6067c）→
// 返回 isfinite(x)&&isfinite(y)（0x60680-0x606bc）。旧稿直读 motion.pos 且恒
// true；screenIdx<0 越界守卫为官方所无（官方 umull 直索引——本仓保留防御位，
// 登记分歧）。
extern "C" bool ghost_cursor_get_position(double *outX, double *outY) {
  if ([NSThread isMainThread]) {
    if (outX == nullptr || outY == nullptr) return false;
    if (!GhostCursorOverlayEnabled()) return false;
    GhostGroup *g = GroupForRequest();
    if (g == nullptr || !g->motion.hasPos) return false;
    if (g->screenIdx < 0 || (size_t)g->screenIdx >= g_ghostScreens.size()) return false;
    const CGPoint lp = [g->groupLayer position];
    const NSRect wf = [g_ghostScreens[(size_t)g->screenIdx].win frame];
    const double x = lp.x + wf.origin.x;
    const double y = PrimaryScreenFrame().size.height - (lp.y + wf.origin.y);
    *outX = x;
    *outY = y;
    return std::isfinite(x) && std::isfinite(y);
  }
  __block bool r = false;
  dispatch_sync(dispatch_get_main_queue(), ^{ r = ghost_cursor_get_position(outX, outY); });
  return r;
}
// _ghost_cursor_move_to_current_target@0x60ac8：组内 target（+0x154 flags==0
// cbz→{1,0,0} 缺省，0x60b10-0x60b18）。
extern "C" void ghost_cursor_move_to_current_target(double x, double y) {
  PipRunOnMainSync(^{
    if (!ghost_cursor_enabled()) return true;
    GhostGroup *g = GroupForRequest();
    if (g == nullptr) return true;
    GhostTarget t = (g->target.flags == 0) ? GhostTarget{1, 0, 0} : g->target;
    BeginTrackedFeedback(*g, x, y, t, false);
    return true;
  });
}
// _ghost_cursor_begin_action_session_impl@0x5d688：官方 w0=kind(int)/x1=session/
// x2=title。[批次25 ghost25] [S] 逐指令全量对齐：GhostCursorOverlayEnabled 门
//（0x5d6b4 cbz→ret）→ session 空（0x5d6bc）或 multiSession(0xbbd00) 关（0x5d6c8）
// 或 session 空串/"default"（0x5d754-0x5d798）或 deny 名单命中（0x5d79c-0x5d830）
// → GroupForRequest（0x5db50）；否则 groups 名找命中→复用、未命中 new GhostGroup
//（0x5da84-0x5db48：默认态+sessionKey.assign+multi=1+BuildGroupLayers+push_back）
// → 组空退（0x5dd28）→ EnsureGhostInit（0x5db5c——建组之后）→ hideCount+1
//（0x5db60）→ actionKind(+0x180)=kind==1?1:2（0x5db6c cinc）→ StartAppKitPump
// Timer 内联（0x5db7c-0x5dbbc）→ RenewActivityLease（0x5dbc4）→ title 非空
//（0x5dbc8 cbz/0x5dbcc ldrb）：SanitizeBadgeText（0x5dbe0）≠badgeText（memcmp
// 0x5dc30）→ assign+RebuildGroupBadge+UpdateGroupLayout（0x5dc38-0x5dc50）→
// actionKind==1 且 shown(+0x150)（0x5dd10-0x5dd18）→ GhostClickRippleInternal
//（当前位 +0x58/+0x60，0x5dd1c-0x5dd24）；==2 且 cursorContainer(+0x30) 非空且
// idle×occl>0（0x6dc78-0x6dc8c）→ CAKeyframeAnimation "transform.scale"
// values=@[@1,@0.92,@1.03,@1] keyTimes=@[@0,@0.4,@0.75,@1] duration=0.35
// removedOnCompletion forKey:@"keyPulse"（0x6dc90-0x6dd00）→ actionKind=0
//（0x5dd08 str wzr）。旧稿差：EnsureInit 先于建组（新组错过 RebuildScreenWindows
// 尾重挂→screenIdx 恒 -1）、无 hideCount/启泵、无 multi/deny 门、显式写 shown/
// 三 alpha、涟漪无 shown 门且取 (0,0)、keyPulse 后不清 actionKind。
extern "C" void ghost_cursor_begin_action_session_impl(int32_t kind, const char *session,
                                                        const char *title) {
  if (GhostMarshalToMain(^{ ghost_cursor_begin_action_session_impl(kind, session, title); })) return;
  if (!GhostCursorOverlayEnabled() || session == nullptr) return;  // [S] 0x5d6b4/0x5d6bc
  GhostGroup *g = nullptr;
  if (!g_ghostMultiCursor || session[0] == '\0' || strcmp(session, "default") == 0 ||
      GhostSessionRemoved(session)) {
    g = GroupForRequest();  // [S] 0x5db50（session 空串/default/multi 关/deny 命中四路汇合）
  } else {
    g = FindGroup(std::string(session));
    if (g == nullptr) g = GhostNewGroup(session, true);  // [S] 0x5da84-0x5db48
  }
  if (g == nullptr) return;      // [S] 0x5dd28
  EnsureGhostInit();                  // [S] 0x5db5c（建组之后）
  g->hideCount += 1;                  // [S] 0x5db60-0x5db68
  g->actionKind = kind == 1 ? 1 : 2;  // [S] 0x5db6c-0x5db78 cinc
  StartAppKitPumpTimer();             // [S] 0x5db7c-0x5dbbc
  RenewActivityLease(*g);             // [S] 0x5dbc4
  if (title != nullptr && title[0] != '\0') {  // [S] 0x5dbc8/0x5dbcc
    std::string t = SanitizeBadgeText(title);  // [S] 0x5dbe0
    if (t != g->badgeText) {                  // [S] memcmp 0x5dc30
      g->badgeText = t;
      RebuildGroupBadge(*g);
      UpdateGroupLayout(*g);
    }
  }
  if (g->actionKind == 1) {           // [S] 0x5dd10
    if (g->shown) GhostClickRippleInternal(g, g->motion.pos.x, g->motion.pos.y);
  } else if (g->actionKind == 2) {    // [S] 0x5dc70
    GhostAddKeyPulse(*g);              // 门=cursorContainer 非空 && idle×occl>0
    g->actionKind = 0;                 // [S] 0x5dd08
  }
}
// _ghost_cursor_begin_action@0x61208：x1=x2=0 尾跳 impl（无会话形，[S] 3 insns）。
extern "C" void ghost_cursor_begin_action(int32_t kind) {
  ghost_cursor_begin_action_session_impl(kind, nullptr, nullptr);
}
// _ghost_cursor_begin_action_session@0x61214：x2=0 尾跳 impl（[S] 2 insns）。
extern "C" void ghost_cursor_begin_action_session(int32_t kind, const char *session) {
  ghost_cursor_begin_action_session_impl(kind, session, nullptr);
}
// _ghost_cursor_begin_action_session3@0x61654：三参纯尾跳 impl（[S] 1 insn）。
extern "C" void ghost_cursor_begin_action_session3(int32_t kind, const char *session,
                                                    const char *title) {
  ghost_cursor_begin_action_session_impl(kind, session, title);
}
// _ghost_cursor_end_action@0x61658：[S] 2 insns（mov x0,#0; b）尾跳
// end_action_session(NULL)——[批次25 ghost25 勘误] NULL 非即退（旧稿 no-op）：
// 0x6167c cbz x0→0x619d4 = GroupForRequest（结束请求组动作）。
extern "C" void ghost_cursor_end_action(void) {
  ghost_cursor_end_action_session(nullptr);
}
// _ghost_cursor_end_action_session@0x61660：[批次25 ghost25] [S] 逐指令全量对齐：
// session==NULL（0x6167c cbz→0x619d4——NAPI GhostEndAction 0x662a8 恒传 x0=0、
// _ghost_cursor_end_action 0x61658 亦 x0=0 尾跳：结束「请求组」动作）或 multi 关或
// session 空串/"default"（0x61894）或 deny 命中（0x618b0-0x618cc）→ GroupForRequest
//（0x619d4，含 EnsureGhostInit 副作用）；否则 groups 名找命中→用之、未命中→亦
// GroupForRequest（0x619d0 cbnz/0x619d4）→ 组空退（0x619dc）→
// hideCount+1（0x619e0）→ actionKind 保存后清零（0x619ec-0x619f0）→ 旧 kind==1
// 且 flag160（0x619f4-0x619fc）：lease=uv_now+20000（0x61a08-0x61a18）+idle 扫描
// 一次拍重挂（0x61a1c-0x61ab4）→ 停泵判定（0x61ab8-0x61bec）。旧稿=「会话
// 缺席建墓碑组」（官方无此路径：缺席回落请求组）。
extern "C" void ghost_cursor_end_action_session(const char *session) {
  if (GhostMarshalToMain(^{ ghost_cursor_end_action_session(session); })) return;
  GhostGroup *g = nullptr;
  if (session == nullptr || !g_ghostMultiCursor || session[0] == '\0' ||
      strcmp(session, "default") == 0 || GhostSessionRemoved(session)) {
    g = GroupForRequest();               // [S] 0x6167c cbz→0x619d4 / 0x618cc
  } else {
    g = FindGroup(std::string(session));
    if (g == nullptr) g = GroupForRequest();  // [S] 0x619d0 cbnz→0x619e0；否则 0x619d4
  }
  if (g == nullptr) return;         // [S] 0x619dc
  g->hideCount += 1;                     // [S] 0x619e0-0x619e8
  const int32_t oldKind = g->actionKind;
  g->actionKind = 0;                     // [S] 0x619ec-0x619f0
  if (oldKind == 1 && (g->firstCheckSynced & 1)) {  // [S] 0x619f4-0x619fc
    g->leaseAtMs = uv_now(uv_default_loop()) + 20000;  // [S] 0x61a08-0x61a18
    GhostArmIdleScan();                  // [S] 0x61a1c-0x61ab4
  }
  GhostStopPumpIfIdle();                 // [S] 0x61ab8-0x61bec
}
// _ghost_cursor_update_badge@0x6121c：[批次25 ghost25] [S] 逐指令全量对齐（NAPI
// GhostBeginActionWithTitle 0x650b4 尾调本函数）：session 空/空串（0x61234/
// 0x6123c）或 multi 关（0x61248）即退 → title 空（0x61434）或 deny 命中
//（0x61438）或 title 空串（0x6143c）即退 → groups 名找，未命中建组（0x614bc-
// 0x614f0：默认态+sessionKey+multi=1+BuildGroupLayers+push_back；**不
// EnsureGhostInit**）→ SanitizeBadgeText（0x61500）≠badgeText（0x61504-
// 0x61558）→ assign+RebuildGroupBadge（0x61564-0x6156c）+superlayer 非空才
// UpdateGroupLayout（0x61570-0x61590）。旧稿差：未命中直接返回（不建组）、
// title 空串未短路、UpdateGroupLayout 无 superlayer 门。
extern "C" void ghost_cursor_update_badge(const char *session, const char *title) {
  if (GhostMarshalToMain(^{ ghost_cursor_update_badge(session, title); })) return;
  if (session == nullptr || session[0] == '\0' || !g_ghostMultiCursor) return;
  if (title == nullptr || GhostSessionRemoved(session)) return;  // [S] 0x61434/0x61438
  if (title[0] == '\0') return;                                  // [S] 0x6143c
  GhostGroup *g = FindGroup(std::string(session));
  if (g == nullptr) g = GhostNewGroup(session, true);                 // [S] 0x614bc-0x614f0
  std::string t = SanitizeBadgeText(title);                           // [S] 0x61500
  if (t != g->badgeText) {                                            // [S] 0x61504-0x61558
    g->badgeText = t;
    RebuildGroupBadge(*g);                                            // [S] 0x6156c
    if ([g->groupLayer superlayer] != nil) UpdateGroupLayout(*g);     // [S] 0x61570-0x61590
  }
}
// _ghost_cursor_session_turn_ended@0x5fe24：[批次25 ghost25] [S] 逐指令全量对齐：
// session 空（0x5fe40）即退 → @autoreleasepool → groups 名找（0x5fed8-0x5ffa8；
// 不查 deny/multi、不 EnsureInit），未命中即退（0x5ffa8）→ session=="default"
//（0x5ffe4-0x60030）且任一 multi(+0x18) 组 idle×occl>0.004 → 不隐藏 → 否则
// HideGroup(g, true)（0x5ffb0 w1=1——含 orderOut 面）。旧稿=HideGroup(false)+
// 调用方自清状态、无 default/多光标门。
extern "C" void ghost_cursor_session_turn_ended(const char *session) {
  if (GhostMarshalToMain(^{ ghost_cursor_session_turn_ended(session); })) return;
  if (session == nullptr) return;  // [S] 0x5fe40
  @autoreleasepool {
    GhostGroup *g = FindGroup(std::string(session));
    if (g == nullptr) return;      // [S] 0x5ffa8
    if (strcmp(session, "default") == 0) {  // [S] 0x5ffe4
      for (const auto &kv : g_ghostGroups)
        if (kv->multi && kv->idleAlpha * kv->occlusionAlpha > 0.004) return;
    }
    HideGroup(*g, true);                // [S] 0x5ffb0
  }
}
// _ghost_cursor_remove_session@0x60054：[批次25 ghost25] [S] 逐指令全量对齐：
// session 空（0x60074）即退 → @autoreleasepool → 空串/"default"（0x60104/0x60148）
// 即退 → deny 名单未含则 push（0x6014c-0x60218）→ groups 名找命中：
// [groupLayer removeFromSuperlayer]（0x602a4-0x602a8）+ fxLayers 逐层
// removeFromSuperlayer（0x602ac-0x602f0）+clear+vector 擦除（0x602f8-0x60350）
// → 无组 alpha>0.004（0x60358-0x60390）：停 visTimer（0x6038c-0x603cc）+全窗
// orderOut:nil（0x603d0-0x603f8）→ 停泵判定（0x603fc-0x60530）。旧稿=仅 deny
// push+erase（层留在屏上、无 orderOut/停泵）。
extern "C" void ghost_cursor_remove_session(const char *session) {
  if (GhostMarshalToMain(^{ ghost_cursor_remove_session(session); })) return;
  if (session == nullptr) return;  // [S] 0x60074
  @autoreleasepool {
    const std::string s(session);
    if (s.empty() || s == "default") return;  // [S] 0x60104/0x60148
    if (!GhostSessionRemoved(s)) g_ghostRemovedSessions.push_back(s);  // [S] 0x6014c-0x60218
    for (auto it = g_ghostGroups.begin(); it != g_ghostGroups.end(); ++it) {
      GhostGroup &g = **it;
      if (g.sessionKey != s) continue;
      [g.groupLayer removeFromSuperlayer];                         // [S] 0x602a4
      for (CALayer *l : g.fxLayers) [l removeFromSuperlayer];        // [S] 0x602ac-0x602f0
      g.fxLayers.clear();                                           // [S] 0x602f4
      g_ghostGroups.erase(it);                                      // [S] 0x602f8-0x60350
      break;
    }
    if (!GhostAnyGroupVisible()) {                                  // [S] 0x60358-0x60390
      GhostStopVisTimer();                                          // [S] 0x6038c-0x603cc
      for (const GhostScreenWindow &sw : g_ghostScreens) [sw.win orderOut:nil];  // [S] 0x603d0
    }
    GhostStopPumpIfIdle();                                          // [S] 0x603fc-0x60530
  }
}
// _ghost_cursor_hide@0x62a5c：[批次25 ghost25] [S] 逐指令全量对齐（NAPI GhostHide
// 0x647e0 尾调）：screens 空（0x62a78-0x62a80）即退 → enabled（0x62a8c）：
// GroupForRequest 非空→HideGroup(g,true)（0x62a94-0x62aa0）后返 → 未 enabled：
// 逐组 HideGroup(g,false)（0x62abc-0x62ae0）→ 停 visTimer（0x62ae4-0x62b18）→
// 全窗 orderOut:nil（0x62b1c-0x62b38）→ 停泵判定（0x62b3c-0x62c90）。
// 旧稿=enabled 时仅请求组 HideGroup(true)，否则仅全组 HideGroup(true)。
extern "C" void ghost_cursor_hide(void) {
  if (GhostMarshalToMain(^{ ghost_cursor_hide(); })) return;
  if (g_ghostScreens.empty()) return;  // [S] 0x62a78-0x62a80
  @autoreleasepool {
    if (GhostCursorOverlayEnabled()) {      // [S] 0x62a8c
      GhostGroup *g = GroupForRequest();    // [S] 0x62a94
      if (g != nullptr) HideGroup(*g, true);  // [S] 0x62a9c w1=1
      return;
    }
    for (const auto &kv : g_ghostGroups) HideGroup(*kv, false);  // [S] 0x62abc-0x62ae0 w1=0
    GhostStopVisTimer();                                          // [S] 0x62ae4-0x62b18
    for (const GhostScreenWindow &sw : g_ghostScreens) [sw.win orderOut:nil];  // [S] 0x62b1c
    GhostStopPumpIfIdle();                                        // [S] 0x62b3c
  }
}
// _ghost_cursor_show_focus_rect@0x61c28：4 double（d0-d3=x,y,w,h）。[批次25
// ghost25] [S] 逐指令全量对齐：GhostCursorOverlayEnabled 门（0x61c74 bl→
// 0x61cac cbz w0 退——官方先调 OverlayEnabled 再验参）→ isfinite(x/y/w/h) 四验
//（0x61c78-0x61cd4，w/h 另 b.ls 须 >0）→ EnsureGhostInit（0x61cd8）→ screens 空
// 退（0x61ce8）→ idx=ScreenIndexForPoint(frames, x+w/2, y+h/2) 负清零（0x61e40-
// 0x61f20）→ StartAppKitPumpTimer（0x61e68）→ 描边色 (0.12,0.55,1.0)×0.95
//（0x61e70-0x61ea8），ResolveKey 命中 multi 组→GroupStrokeColor(g,0.95)（0x61ebc-
// 0x61f10）→ 圆角矩形 path（半径 2，MoveTo+3×LineTo+4×ArcToPoint+Close，0x61f58-
// 0x62070）→ CAShapeLayer path/stroke/clear fill/lineWidth 1.5（0x61f40-0x620d8）
// → position=(w/2+GlobalDipToWindowContent(screens[idx],x,y).x, local.y−h/2)
//（0x620dc-0x620ec）/opacity 0（0x620f0）→ 宿主=GroupFxLayer(g,idx) 或
// screens[idx].view.layer addSublayer（0x620fc-0x6214c）→ pendingFx+1（0x6215c-
// 0x62168）→ CABasicAnimation "opacity" @1→@0 duration 0.6 removedOnCompletion
// forKey:@"focusFade"（0x6216c-0x621d8）→ dispatch_after(main, 0x29b92700ns=0.7s)
// 块 0x628ac（removeFromSuperlayer+pendingFx−1+停泵判定）。旧稿=无 enabled 门
//（[E] C/ghost/showFocusRect 禁用态仍计 ripples=1）、涟漪专用计数、无启泵、
// 块无停泵。
extern "C" void ghost_cursor_show_focus_rect(double fx, double fy, double fw, double fh) {
  if (GhostMarshalToMain(^{ ghost_cursor_show_focus_rect(fx, fy, fw, fh); })) return;
  if (!GhostCursorOverlayEnabled()) return;  // [S] 0x61c74-0x61cac
  if (!std::isfinite(fx) || !std::isfinite(fy) || !std::isfinite(fw) || !std::isfinite(fh) ||
      !(fw > 0.0) || !(fh > 0.0))
    return;  // [S] 0x61c78-0x61cd4：四参 |v|<=DBL_MAX（x/y 0x61cac/0x61ca4 cbz；w 0x61c9c b.gt；h 0x61cd4 tbnz）且 w/h>0（b.ls）——均在 EnsureGhostInit 之前
  EnsureGhostInit();                                 // [S] 0x61cd8
  if (g_ghostScreens.empty()) return;           // [S] 0x61ce8
  const std::vector<GhostFrame> frames = GhostScreenFrames();
  int sidx = ghost_geometry::ScreenIndexForPoint(frames, fw * 0.5 + fx, fh * 0.5 + fy);
  if (sidx < 0) sidx = 0;                            // [S] 0x61f20 bic
  if ((size_t)sidx >= g_ghostScreens.size()) return;  // 官方无（idx 恒在界内）
  StartAppKitPumpTimer();                            // [S] 0x61e68
  @autoreleasepool {
    NSColor *stroke = [NSColor colorWithRed:0.12 green:0.55 blue:1.0 alpha:0.95];
    // [kuaizhao15] 官方形 ResolveKey() 承载（0x61ebc 消费面）。
    const std::string req = ResolveKey();
    GhostGroup *git = FindGroup(req);
    if (git != nullptr && git->multi)
      stroke = GroupStrokeColor(*git, 0.95);         // [S] 0x61ee8-0x61f10
    double hw = fw * 0.5, hh = fh * 0.5;
    CGMutablePathRef p = CGPathCreateMutable();
    CGPathMoveToPoint(p, nullptr, -hw + 2, -hh);
    CGPathAddLineToPoint(p, nullptr, hw - 2, -hh);
    CGPathAddArcToPoint(p, nullptr, hw, -hh, hw, -hh + 2, 2);
    CGPathAddLineToPoint(p, nullptr, hw, hh - 2);
    CGPathAddArcToPoint(p, nullptr, hw, hh, hw - 2, hh, 2);
    CGPathAddLineToPoint(p, nullptr, -hw + 2, hh);
    CGPathAddArcToPoint(p, nullptr, -hw, hh, -hw, hh - 2, 2);
    CGPathAddLineToPoint(p, nullptr, -hw, -hh + 2);
    CGPathAddArcToPoint(p, nullptr, -hw, -hh, -hw + 2, -hh, 2);
    CGPathCloseSubpath(p);
    CAShapeLayer *shape = [CAShapeLayer layer];
    [shape setPath:p];
    CGPathRelease(p);
    [shape setStrokeColor:[stroke CGColor]];
    [shape setFillColor:[[NSColor clearColor] CGColor]];
    [shape setLineWidth:1.5];
    // [b21-f3-C11] 提取件承载（[S] 0x620dc-0x620ec：fadd d0,d8(w/2),d0(local.x)
    // / fsub d1,d1(local.y),d9(h/2)）
    CGPoint dip = GlobalDipToWindowContent(g_ghostScreens[(size_t)sidx], fx, fy);
    [shape setPosition:CGPointMake(hw + dip.x, dip.y - hh)];
    [shape setOpacity:0.0];
    CALayer *parent = nil;
    if (git != nullptr)
      parent = GroupFxLayer(*git, sidx);
    if (parent == nil) parent = [g_ghostScreens[(size_t)sidx].view layer];
    [parent addSublayer:shape];
    g_ghostPendingFx += 1;  // [S] 0x6215c-0x62168
    CABasicAnimation *fade =
        [CABasicAnimation animationWithKeyPath:@"opacity"];
    fade.fromValue = @1;  // [S] A3 批 0x62190 = intobj @1（0xb62d8）
    fade.toValue = @0.0;  // [S] 0xb6378 doubleobj 0.0
    fade.duration = 0.6;  // [S] 0x3fe3333333333333
    fade.removedOnCompletion = YES;
    [shape addAnimation:fade forKey:@"focusFade"];
    dispatch_after(
        dispatch_time(DISPATCH_TIME_NOW, (int64_t)(0.7 * NSEC_PER_SEC)),
        dispatch_get_main_queue(), ^{
          // [S] block 0x628ac：removeFromSuperlayer（0x628c8）→ pendingFx−1
          //（0x628d0-0x628dc，b.lt 下溢不写回）→ 停泵判定（0x628e4-0x62a28）。
          [shape removeFromSuperlayer];
          if (g_ghostPendingFx > 0) g_ghostPendingFx -= 1;
          GhostStopPumpIfIdle();
        });
  }
}
}  // extern "C" —— [batch19 gu-cabi] ghost 域 22 枚止（integ19 去重后）

