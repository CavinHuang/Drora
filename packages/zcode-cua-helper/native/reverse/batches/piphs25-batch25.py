#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""piphs25 PiP 合成指针握手：返回 int64（-1 / 0 / 令牌）+ prepareSyntheticPointerDownAtPoint: 官方形
（批次 25，2026-11-25）——piphs25-batch25.py

发现方式：读官方 MouseDown@0x1cf54 时看到 `click = pip_prepare_synthetic_pointer_down(x,y)`,
`cmn x0,#0x1` → -1 即回滚返回 false，`click >= 1` 写进事件 userData(field 42)——该 C-ABI 返回
**int64**，我方是 bool（非零即真），-1 回滚支与令牌载荷都承载不了。顺着把
-[ZcPipController prepareSyntheticPointerDownAtPoint:]@0x77d5c（320 条）、异步采样块 0x7825c
（168 条）、超时收尾块 0x78608 读完整条。

## 官方语义
  ① 锁 _interactionMutex：序号 +0xa20 自增 → 作废旧预约 → **0 族**（不接管，主 TU 照常发事件）：
       +0x104 可见位==0 / +0x600 已呈帧位≠1 / 点不在已发布面内（0x77da8-0x77ddc）；
  ② **-1 族**：锁内 +0x114 取消位 / +0x169 排空位 / +0x168 拖拽位 置位、+0x110 面板窗号==0
       （0x77de0-0x77e0c）；锁外 +0x100 状态≠2、健康位 0xbc673 非零、准入 CAS 0xbc675 失败
       （后两者记 "PiP exact-point ownership query admission refused"，0x77e20-0x77fb4）；
  ③ make_shared 握手结果 → dispatch_async(+0xf0 所有权队列) 采样块（0x77f1c）→ 调用线程在握手
       锁上等条件变量，死线 now+150ms（0x08f0d180，0x77f2c-0x78048）；
  ④ 采样块：CopyInteractiveWindowsAtPoint(pt, 面板窗号) → 锁内复核（序号未变、世代未变、+0x104、
       +0x100==2、+0x114/+0x169/+0x168、+0x600==1、含点）且面板窗号仍为当前 → 记样本
       +0xa40..+0xa70 → 面板==该点最前窗口才铸令牌（arc4random_buf 取 63 位非零）并登记预约
       +0xa78..+0xab8（valid/世代/epoch/序号/令牌/点/底层窗/时刻）→ 握手结果（ok、令牌）→
       notify_one → 清准入位与健康位（0x7825c-0x784c0）；
  ⑤ 调用线程：done → ok ? 令牌 : -1（0x78054-0x7806c）；超时 → 健康位置 1 → 锁内（序号仍为当前，
       或预约 valid 且序号匹配）作废预约 → 记 "PiP exact-point ownership handshake timed out
       x=%.0f y=%.0f" → dispatch_async(main) 收尾块（面板仍在栈内且 running → stop +
       PipStackRemove）→ -1（0x78074-0x78148）。
  C-ABI@0x838b4：坐标非有限 → 不派发直接 -1（0x838cc-0x838ec）；isMainThread 直调块，否则
  PipRunOnMainSyncInt64；块体 0x83a00：g_pipMutex 锁内拷贝面板栈 → 逐个 running 面板调方法，
  非 0 即返回该值，否则循环末尾 0（0x83a60 mov x0,#0）。

## 我方旧稿
  同步采样、不等待；state≠2 与准入失败返回 0（官方 -1）；超时路径不存在却返回令牌；并把
  +0x578..+0x588 手势源字段在此处预置（官方由 handleInteractionEventType:event: 在事件到达时
  0x7a684 写——属手势处理重写项，本批不承载；本仓 handler 不读 matched，只 drain deadline 读
  sourcePid/matched，去预置后合成手势与「无源真手势」同判）。无面板时两稿同为 0。

修改（5 op）：
  PH25-1  ivar：+0xa90 握手序号、+0xa20 prepare 序号
  PH25-2  prepareSyntheticPointerDownAtPoint: 官方形重写（含握手结果结构）
  PH25-3  _pip_prepare_synthetic_pointer_down 返回 int64
  PH25-4  invalidateSyntheticPointerDownReservationLocked 清 +0xa90
  PH25-5  init 清两个新 ivar

验证边界：无面板路径（返回 0）= 主 TU 探针 [E]；面板活跃路径的运行时对照需要解锁空闲屏
（C 层），本批只有 [S]。主 TU 侧消费见 mousestate25-batch25.py。

用法：
  python3 piphs25-batch25.py <generate-mac-rebuilt.py> [--check]
重复应用退出 3；--check 且已应用退出 0；锚缺失/次数不符退出 2。
"""
import sys

SENTINEL_MARKER = "# [PIPHS25-BATCH25-APPLIED]"

IVAR_OLD = '''  uint64_t _interactionSyntheticReservationGeneration;   // [S] 预约世代/epoch/序号
  uint64_t _interactionSyntheticReservationVisibilityEpoch;
  uint64_t _interactionSyntheticReservationRequestSerial;
'''
IVAR_NEW = IVAR_OLD + '''  uint64_t _interactionSyntheticReservationSerial;       // [批次25 piphs25] [S] +0xa90：握手序号（与 +0xa20 比对）
  uint64_t _syntheticPointerSerial;                      // [批次25 piphs25] [S] +0xa20：prepare 每调自增
'''

METHOD_ANCHOR = "// [E] prepareSyntheticPointerDownAtPoint:（0x77d5c——反汇编核实：方法体内无任何\n"

METHOD_NEW = r'''// [批次25 piphs25] [S] 官方 -[ZcPipController prepareSyntheticPointerDownAtPoint:]@0x77d5c（320 条）+
// 异步采样块 0x7825c（168 条）+ 超时收尾块 0x78608 逐条：
//  ① 锁 _interactionMutex：序号 +0xa20 自增 → 作废旧预约 → 0 族门（返回 0 = 不接管，主 TU 照常
//     发事件）：+0x104 可见位==0 / +0x600 已呈帧位≠1 / 点不在已发布面内（0x77da8-0x77ddc）；
//  ② -1 族：锁内 +0x114 取消位 / +0x169 排空位 / +0x168 拖拽位 置位、+0x110 面板窗号==0
//     （0x77de0-0x77e0c）；锁外 +0x100 状态≠2、健康位 0xbc673 非零、准入 CAS 0xbc675 失败
//     （后两者记 "PiP exact-point ownership query admission refused"，0x77e20-0x77fb4）；
//  ③ make_shared 握手结果 → dispatch_async(+0xf0 所有权队列) 采样块（0x77f1c）→ 调用线程在握手
//     锁上等条件变量，死线 now+150ms（0x08f0d180，0x77f2c-0x78048）；
//  ④ 采样块：CopyInteractiveWindowsAtPoint(pt, 面板窗号) → 锁内复核（序号未变、世代未变、+0x104、
//     +0x100==2、+0x114/+0x169/+0x168、+0x600==1、含点）且面板窗号仍为当前 → 记样本
//     +0xa40..+0xa70 → 面板==该点最前窗口才铸令牌（arc4random_buf 取 63 位非零）并登记预约
//     +0xa78..+0xab8（valid/世代/epoch/序号/令牌/点/底层窗/时刻）→ 握手结果（ok、令牌）→
//     notify_one → 清准入位与健康位（0x7825c-0x784c0）；
//  ⑤ 调用线程：done → ok ? 令牌 : -1（0x78054-0x7806c）；超时 → 健康位置 1 → 锁内（序号仍为当前，
//     或预约 valid 且序号匹配）作废预约 → 记 "PiP exact-point ownership handshake timed out
//     x=%.0f y=%.0f" → dispatch_async(main) 收尾块（面板仍在栈内且 running → stop + PipStackRemove）
//     → -1（0x78074-0x78148）。
// 方法体内无任何 CGEventPost/CGEventCreateMouseEvent 调用（仅预约登记 + 条件变量等待）；真实投递
// 由主 TU 调用方在握手放行后执行。
// [E] 旧稿：同步采样、不等待；state≠2 与准入失败返回 0（官方 -1）；无超时路径却返回令牌；并把
// +0x578..+0x588 手势源字段在此处预置（官方由 handleInteractionEventType:event: 在事件到达时
// 0x7a684 写——属手势处理重写项，本批不承载；本仓 handler 不读 matched，仅 drain deadline 读
// sourcePid/matched，去预置后合成手势与「无源真手势」同判）。无面板时两稿同为 0。
// [S] 官方 ::HandshakeResult（make_shared，0x77e50-0x77f10）：对象+0x00 mutex、+0x28 条件变量、
// +0x58 done、+0x59 ok、+0x60 令牌。
struct PipSyntheticHandshake {
  std::mutex mutex;
  std::condition_variable cv;
  uint64_t token = 0;
  bool done = false;
  bool ok = false;
};
- (int64_t)prepareSyntheticPointerDownAtPoint:(CGPoint)pt {  // [S] 官方返回 q：0 不接管 / -1 握手失败 / ≥1 令牌
  uint64_t serial = 0;
  uint64_t generation = 0;
  uint32_t panelWid = 0;
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    serial = _syntheticPointerSerial + 1;  // [S] 0x77d94-0x77d9c
    _syntheticPointerSerial = serial;
    [self invalidateSyntheticPointerDownReservationLocked];  // [S] 0x77da4 先清旧预约
    if (_interactionVisible.load(std::memory_order_acquire) == 0) return 0;  // [S] +0x104
    if (_interactionPanelBoundsValid.load() != 1) return 0;                 // [S] +0x600
    if (!CGRectContainsPoint(_interactionPanelBounds, pt)) return 0;        // [S] 0x77dd8
    if (_interactionCancelled.load(std::memory_order_acquire) != 0) return -1;  // [S] +0x114
    if (_interactionDraining.load() != 0) return -1;                        // [S] +0x169
    if (_interactionDragging.load() != 0) return -1;                        // [S] +0x168
    generation = _interactionGeneration.load(std::memory_order_acquire);    // [S] +0xf8
    panelWid = _interactionPanelWindowId.load(std::memory_order_acquire);   // [S] +0x110
    if (panelWid == 0) return -1;                                           // [S] 0x77e0c
  }
  if (_interactionState.load(std::memory_order_acquire) != 2) return -1;    // [S] 0x77e20
  if (g_pipOwnershipQueryUnhealthy.load()) {                                // [S] 0x77e28
    PipLog("PiP exact-point ownership query admission refused");            // [S] 0xad399 逐字
    return -1;
  }
  {
    uint8_t idle = 0;
    if (!g_pipExactPointAdmission.compare_exchange_strong(idle, (uint8_t)1)) {  // [S] 0x77e38-0x77e50
      PipLog("PiP exact-point ownership query admission refused");
      return -1;
    }
  }
  std::shared_ptr<PipSyntheticHandshake> handshake = std::make_shared<PipSyntheticHandshake>();  // [S] 0x77e50
  dispatch_async(_pipInputOwnershipQueue, ^{                                 // [S] 0x77f14-0x77f1c（[+0xf0]）
    const InteractiveWindowsAtPoint r = CopyInteractiveWindowsAtPoint(pt, panelWid);  // [S] 0x78288
    const int64_t now = PipSteadyNs();
    const uint32_t frontmost = (uint32_t)(r.packed & 0xffffffffull);
    const uint32_t underlay = (uint32_t)(r.packed >> 32);
    bool ok = false;
    uint64_t token = 0;
    {
      std::lock_guard<std::mutex> g(self->_interactionMutex);                // [S] 0x782a4
      // [S] 0x782a8-0x7833c：锁内九门复核（序号、世代、+0x104、+0x100==2、+0x114/+0x169/+0x168、
      // +0x600==1、含点）；0x78340-0x78354：面板窗号仍为当前。
      const bool valid = serial == self->_syntheticPointerSerial &&
                         generation == self->_interactionGeneration.load(std::memory_order_acquire) &&
                         self->_interactionVisible.load(std::memory_order_acquire) != 0 &&
                         self->_interactionState.load(std::memory_order_acquire) == 2 &&
                         self->_interactionCancelled.load(std::memory_order_acquire) == 0 &&
                         self->_interactionDraining.load() == 0 &&
                         self->_interactionDragging.load() == 0 &&
                         self->_interactionPanelBoundsValid.load() == 1 &&
                         CGRectContainsPoint(self->_interactionPanelBounds, pt);
      const bool current =
          valid && panelWid == self->_interactionPanelWindowId.load(std::memory_order_acquire);
      PipLog("PiP synthetic admission sample token-request=%llu panel=%u frontmost=%u "
             "underlay=%u current=%d x=%.0f y=%.0f",  // [S] 0xad3cb 逐字
             (unsigned long long)serial, panelWid, frontmost, underlay, (int)(current ? 1 : 0), pt.x,
             pt.y);
      if (current) {
        self->_interactionOwnershipLastProbeTimeNs = now;                     // [S] +0xa40
        self->_interactionOwnershipSampleValid = (frontmost != 0);            // [S] +0xa48
        self->_interactionOwnershipSamplePoint = pt;                          // [S] +0xa50
        self->_interactionOwnershipSampleWindowId = frontmost;                // [S] +0xa60
        self->_interactionOwnershipSampleUnderlyingWindowId = underlay;       // [S] +0xa64
        self->_interactionOwnershipSampleTransparentOverlayWindowId = r.bestWid;  // [S] +0xa68
        self->_interactionOwnershipSampleTimeNs = now;                        // [S] +0xa70
        if (panelWid == frontmost) {                                          // [S] 0x783d8-0x783dc
          do {  // [S] 0x783e0-0x78400：arc4random_buf 8 字节取 63 位，直至非零
            arc4random_buf(&token, sizeof(token));
            token &= 0x7fffffffffffffffull;
          } while (token == 0);
          self->_interactionSyntheticReservationValid = 1;                   // [S] +0xa78
          self->_interactionSyntheticReservationGeneration = generation;     // [S] +0xa80
          self->_interactionSyntheticReservationVisibilityEpoch =
              self->_interactionVisibilityEpoch.load(std::memory_order_acquire);  // [S] +0xa88
          self->_interactionSyntheticReservationSerial = serial;             // [S] +0xa90
          self->_interactionSyntheticReservationToken = token;               // [S] +0xa98
          self->_interactionSyntheticReservationPoint = pt;                   // [S] +0xaa0
          self->_interactionSyntheticReservationUnderlyingWindowId = underlay;  // [S] +0xab0
          self->_interactionSyntheticReservationTimeNs = now;                // [S] +0xab8
          ok = true;
        }
      }
    }
    {
      std::lock_guard<std::mutex> g(handshake->mutex);                        // [S] 0x78480
      handshake->ok = ok;                                                    // [S] 0x78488
      handshake->token = token;
      handshake->done = true;                                                // [S] 0x78490
    }
    handshake->cv.notify_one();                                              // [S] 0x784a4-0x784a8
    g_pipExactPointAdmission.store((uint8_t)0);                              // [S] 0x784ac-0x784bc
    g_pipOwnershipQueryUnhealthy.store(false);                               // [S] 0x784b4
  });
  {
    // [S] 0x77f2c-0x78048：调用线程在握手锁上等条件变量，死线 now+150ms；done 即取结果。
    std::unique_lock<std::mutex> lk(handshake->mutex);
    const auto deadline = std::chrono::steady_clock::now() + std::chrono::nanoseconds(150000000);
    handshake->cv.wait_until(lk, deadline, [&handshake] { return handshake->done; });
    if (handshake->done) return handshake->ok ? (int64_t)handshake->token : -1;  // [S] 0x78054-0x7806c
  }
  // 超时支 [S] 0x78074-0x78148
  g_pipOwnershipQueryUnhealthy.store(true);                                  // [S] 0x78074-0x78080
  {
    std::lock_guard<std::mutex> g(_interactionMutex);                        // [S] 0x78098
    if (serial == _syntheticPointerSerial) {                                 // [S] 0x780a0-0x780c0
      _syntheticPointerSerial = serial + 1;
      [self invalidateSyntheticPointerDownReservationLocked];
    } else if (_interactionSyntheticReservationValid == 1 &&                 // [S] +0xa78
               _interactionSyntheticReservationSerial == serial) {          // [S] +0xa90
      [self invalidateSyntheticPointerDownReservationLocked];
    }
  }
  PipLog("PiP exact-point ownership handshake timed out x=%.0f y=%.0f", pt.x, pt.y);  // [S] 0xad438 逐字
  dispatch_async(dispatch_get_main_queue(), ^{                               // [S] 0x7813c → 块 0x78608
    bool inStack = false;
    {
      std::lock_guard<std::mutex> g(g_pipMutex);                             // [S] 0x78630-0x7868c
      inStack = std::find(g_pipPanels.begin(), g_pipPanels.end(), self) != g_pipPanels.end();
    }
    if (!inStack) return;                                                    // [S] 0x786c8
    if (![self isRunningFlag]) return;                                       // [S] 0x786a8
    [self stop];                                                             // [S] 0x786b0
    PipStackRemove(self);                                                    // [S] 0x786b4
  });
  return -1;                                                                 // [S] 0x78148
}
'''

# 生成器里这段位于单行字符串字面量 CABI_ZONES（换行 = \n 转义、单引号 = \'）：锚与替换文都转成转义形。
CABI_ANCHOR_MM = "// _pip_prepare_synthetic_pointer_down@0x838b4（d0/d1 捕获 @+0x20；isfinite 双验\n"


def esc(text):
    return text.replace("\\", "\\\\").replace("'", "\\'").replace("\n", "\\n")


CABI_ANCHOR = esc(CABI_ANCHOR_MM)

CABI_NEW = r'''// [批次25 piphs25] [S] _pip_prepare_synthetic_pointer_down@0x838b4（83 条）+ 块体 0x83a00（88 条）：
// 坐标非有限 → 不派发直接 -1（0x838cc-0x838ec）；isMainThread 直调块（0x8393c），否则
// dispatch_sync(main)（PipRunOnMainSyncInt64）。块体：g_pipMutex 锁内拷贝面板栈 → 逐个 running 面板
// 调 prepareSyntheticPointerDownAtPoint: → 非 0 即返回该值（令牌或 -1），循环末尾 0（0x83a60）。
// 返回 int64：-1 握手失败（主 TU 回滚、不发事件）/ 0 无面板接管 / ≥1 令牌（主 TU 写进事件 userData）。
// 旧稿 bool 形（非零即真）——-1 回滚支与令牌载荷均无法承载。
extern "C" int64_t pip_prepare_synthetic_pointer_down(double x, double y) {
  if (!std::isfinite(x) || !std::isfinite(y)) return -1;  // [S] isfinite 门（未派发直退）
  int64_t (^block)(void) = ^int64_t(){
    std::vector<DroraPipController *> locals;
    {
      std::lock_guard<std::mutex> g(g_pipMutex);
      locals = g_pipPanels;
    }
    for (DroraPipController *ctl : locals) {
      if (![ctl isRunningFlag]) continue;
      const int64_t r = [ctl prepareSyntheticPointerDownAtPoint:CGPointMake(x, y)];
      if (r != 0) return r;
    }
    return (int64_t)0;
  };
  if ([NSThread isMainThread]) return block();
  __block int64_t result = -1;
  dispatch_sync(dispatch_get_main_queue(), ^{ result = block(); });
  return result;
}
'''

INVALIDATE_OLD = '''  // [批次 a2-pip-batch10] 官方预约世代/epoch/序号清零（ivar 真缺族补齐）
  _interactionSyntheticReservationGeneration = 0;
  _interactionSyntheticReservationVisibilityEpoch = 0;
  _interactionSyntheticReservationRequestSerial = 0;
}
'''
INVALIDATE_NEW = '''  // [批次 a2-pip-batch10] 官方预约世代/epoch/序号清零（ivar 真缺族补齐）
  _interactionSyntheticReservationGeneration = 0;
  _interactionSyntheticReservationVisibilityEpoch = 0;
  _interactionSyntheticReservationRequestSerial = 0;
  _interactionSyntheticReservationSerial = 0;  // [批次25 piphs25] [S] 0x77d38 str q0 → +0xa90
}
'''
INIT_OLD = '''    _interactionSyntheticReservationTimeNs = 0;             // [S] +0xab8
    _pendingFrameImage = nullptr;                           // [S] +0xc0
'''
INIT_NEW = '''    _interactionSyntheticReservationTimeNs = 0;             // [S] +0xab8
    _interactionSyntheticReservationSerial = 0;             // [批次25 piphs25] [S] +0xa90
    _syntheticPointerSerial = 0;                            // [批次25 piphs25] [S] +0xa20
    _pendingFrameImage = nullptr;                           // [S] +0xc0
'''


def _scan_end(src, start, newline_seq):
    """从 start 起扫描：跳过行注释（止于 newline_seq）与字符串/字符字面量，数括号；
    返回与注释之后首个 '{' 配对的 '}' 之后的下标。"""
    i = start
    depth = 0
    n = len(src)
    while i < n:
        c = src[i]
        if c == "/" and i + 1 < n and src[i + 1] == "/":
            i = src.index(newline_seq, i) + len(newline_seq)
            continue
        if c == '"' or c == "'":
            q = c
            i += 1
            while i < n and src[i] != q:
                i += 2 if src[i] == "\\" else 1
            i += 1
            continue
        if c == "{":
            depth += 1
        elif c == "}":
            depth -= 1
            if depth == 0:
                j = i + 1
                if newline_seq == "\n" and j < n and src[j] == "\n":
                    j += 1
                return j
        i += 1
    raise RuntimeError("括号未配对")


def block_end(src, start):
    """普通形：返回配对 '}' 之后（含其后的换行）的下标。"""
    return _scan_end(src, start, "\n")


def replace_block(src, start_anchor, new_text, escaped=False):
    i = src.index(start_anchor)
    j = _scan_end(src, i, "\\n") if escaped else block_end(src, i)
    return src[:i] + new_text + src[j:]


INVALIDATE_OLD = '''  // [批次 a2-pip-batch10] 官方预约世代/epoch/序号清零（ivar 真缺族补齐）
  _interactionSyntheticReservationGeneration = 0;
  _interactionSyntheticReservationVisibilityEpoch = 0;
  _interactionSyntheticReservationRequestSerial = 0;
}
'''
INVALIDATE_NEW = '''  // [批次 a2-pip-batch10] 官方预约世代/epoch/序号清零（ivar 真缺族补齐）
  _interactionSyntheticReservationGeneration = 0;
  _interactionSyntheticReservationVisibilityEpoch = 0;
  _interactionSyntheticReservationRequestSerial = 0;
  _interactionSyntheticReservationSerial = 0;  // [批次25 piphs25] [S] 0x77d38 str q0 → +0xa90
}
'''
INIT_OLD = '''    _interactionSyntheticReservationTimeNs = 0;             // [S] +0xab8
    _pendingFrameImage = nullptr;                           // [S] +0xc0
'''
INIT_NEW = '''    _interactionSyntheticReservationTimeNs = 0;             // [S] +0xab8
    _interactionSyntheticReservationSerial = 0;             // [批次25 piphs25] [S] +0xa90
    _syntheticPointerSerial = 0;                            // [批次25 piphs25] [S] +0xa20
    _pendingFrameImage = nullptr;                           // [S] +0xc0
'''


def main():
    args = sys.argv[1:]
    check = "--check" in args
    paths = [a for a in args if not a.startswith("--")]
    if len(paths) != 1:
        print("usage: piphs25-batch25.py <generate-mac-rebuilt.py> [--check]")
        return 2
    path = paths[0]
    src = open(path, encoding="utf-8").read()
    if SENTINEL_MARKER in src:
        print(f"[piphs25-batch25] 已应用（{SENTINEL_MARKER} 在位）")
        return 0 if check else 3
    anchors = [("PH25-1 ivar", IVAR_OLD), ("PH25-2 方法锚", METHOD_ANCHOR), ("PH25-3 C-ABI 锚", CABI_ANCHOR),
               ("PH25-4 作废预约", INVALIDATE_OLD), ("PH25-5 init", INIT_OLD)]
    bad = [f"{name}: 锚命中 {src.count(a)} 次（需 1）" for name, a in anchors if src.count(a) != 1]
    if bad:
        print("[piphs25-batch25] 锚校验失败：\n  " + "\n  ".join(bad))
        return 2
    if check:
        print("[piphs25-batch25] --check 通过（全部锚唯一命中，未写入）")
        return 0
    out = src.replace(IVAR_OLD, IVAR_NEW)
    print("[piphs25-batch25] 应用 PH25-1 ivar")
    out = replace_block(out, METHOD_ANCHOR, METHOD_NEW)
    print("[piphs25-batch25] 应用 PH25-2 prepareSyntheticPointerDownAtPoint: 官方形")
    out = replace_block(out, CABI_ANCHOR, esc(CABI_NEW), escaped=True)
    print("[piphs25-batch25] 应用 PH25-3 _pip_prepare_synthetic_pointer_down int64")
    out = out.replace(INVALIDATE_OLD, INVALIDATE_NEW)
    print("[piphs25-batch25] 应用 PH25-4 作废预约清 +0xa90")
    out = out.replace(INIT_OLD, INIT_NEW)
    print("[piphs25-batch25] 应用 PH25-5 init 清新 ivar")
    if not out.endswith("\n"):
        out += "\n"
    out += SENTINEL_MARKER + "\n"
    open(path, "w", encoding="utf-8").write(out)
    print(f"[piphs25-batch25] 应用完成：5 op → {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
