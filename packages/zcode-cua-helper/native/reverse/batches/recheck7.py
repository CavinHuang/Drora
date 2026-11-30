#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""recheck7 —— 批次 7 复核七项修正补丁（批次 8，2026-11-21）

用法：
  python3 batches/recheck7.py [GENERATOR] [--batches DIR]
    GENERATOR  生成器路径（缺省跳过生成器锚 G1-G3——真生成器由整合环节落地，
               本 ask 仅对 /tmp 独占副本演练）
    --batches  batches 目录（缺省=本脚本所在目录；B1-B5 md/py 勘误）

锚纪律：每锚 assert 唯一（0 次或 >1 次均失败）→ 替换 → 写回；任一失败 exit 2
打印锚名，已写文件不回滚（演练目录可整删重来）。

修正项（批次 7 复核发现，取证见 batches/recheck7.md）：
  ② FrameInfoPositiveNumber（0x4089c）位级决策表：官方通过集=[1,0x7FEFFFFFFFFFFFFF]
     （+0.0/负/±inf/±NaN 全拒）——旧实现上限 0x7FFFFFFFFFFFFFFF 放行 +inf/正 NaN
     为实现差（G1 生成器 / B1 sck-frame-stream.py 同源段防重放回退 / B3 md 表）。
  ③ R3 追赶块（0x775e8-0x776d4）：w20 门定谳=CGRectContainsPoint(已发布面,槽位点)
     结果（0x77630 mov x20,x0 / 0x77648 cbz w20）——旧 [I]「_probeScheduled!=0」承载
     作废；补 0xa10 重挂写（0x77634 strb w0=含点结果；门族失败清 0x776ec）
     （G2 生成器 / B2 lambda-blocks.py P5_NEW 防重放回退 / B4 md 段）。
  ④ CompleteWindowCapture（0x3fefc）：败者路径同样摘取 +0xb0 lease（0x3ff84 为
     首写者/败者共同汇入点）+ lease 释于 notify_one 之后（0x3ffb4 后于 0x3ffb0）
     （G3 生成器）。
  ⑥ micro-stray.md U 落位表补整合后实测口径 + S3 行 timed_mutex 四件套勘正三件
     （官方 U 同无 4lockEv，B5）。
  ①⑤（QOS 0x11/0x19 与两处标签互换）经全链复核证伪不成立，无代码对象——
     登记于 recheck7.md §1，本脚本不含对应锚。
  ⑦ 13/13 投影单测脚本补档=独立文件 batches/recheck7-projection.test.mjs（非锚）。
"""
import sys
import os

# ---------------------------------------------------------------------------
# G1（②生成器）+ B1（②sck-frame-stream.py 同源段）：FrameInfoPositiveNumber
# ---------------------------------------------------------------------------
FIP_OLD = """// [S][E] FrameInfoPositiveNumber（0x4089c）(dict, key, double* out)：
// dict/key/out 空 → false（0x408d0/0x408d4）；dict[key] isKindOfClass:[NSNumber]
// （0x408f0-0x40908）→ doubleValue（0x40910）→ 位级正数判定（0x40914-0x40940
// ccmp 链决策表：fail ⟺ bits==0（±0）或 bits>=0x8000000000000000（符号位，含
// 负 NaN/全一边缘 0xFFFF...F）；正 denormal/正 normal/+inf/正 NaN（位模式
// 1..2^63-1）均通过——IEEE 比较下 NaN 应为 false 而位判定为 true 的差异如实
// 复刻）；通过写出。
static bool DroraFrameInfoPositiveNumber(NSDictionary *dict, NSString *key, double *out) {
  if (dict == nil || out == nullptr) return false;  // [E] 0x408d0/0x408d4
  NSNumber *value = dict[key];  // [E] 0x408e0 objectForKeyedSubscript:
  if (![value isKindOfClass:[NSNumber class]]) return false;  // [E] 0x408f0-0x40908
  const double d = value.doubleValue;  // [E] 0x40910
  uint64_t bits = 0;
  memcpy(&bits, &d, sizeof(bits));
  if (bits == 0 || bits >= 0x8000000000000000ull) return false;  // [E] 0x40918-0x40940
  *out = d;
  return true;  // [E] 0x40944-0x40948
}"""

FIP_NEW = """// [S][E] FrameInfoPositiveNumber（0x4089c）(dict, key, double* out)：
// dict/key/out 空 → false（0x408d0/0x408d4）；dict[key] isKindOfClass:[NSNumber]
// （0x408f0-0x40908）→ doubleValue（0x40910）→ 位级正有限判定（0x40914-0x40940
// ccmp 链决策表）。【批次 8 复核勘正（recheck7）】机器解码（ccmp nzcv=#2 路径
// 直解）定谳：通过 ⟺ bits ∈ [1, 0x7FEFFFFFFFFFFFFF]——正 denormal（0x4093c
// GateB bits-1<2^52-1 LO 放行）与正 normal 有限（|bits|<0x7FF0000000000000 →
// x9=(|bits|+0xFFF0000000000000)>>53 ≤0x3FE → 0x40934 cmp LO 直过）过；
// +0.0（0x40928 sub x10,x8,#1 借位全 1 → GateB HS 拒）/负域（0x4092c cmn x8,#1
// gt 假 → nzcv=#2 C=1 → GateB bits-1 巨值恒拒）/±inf/NaN（|bits|≥
// 0x7FF0000000000000 → x9=0x3FF → HS → GateB bits-1≥2^52-1 拒）全拒。原记
// 「+inf/正 NaN 过（IEEE NaN 差异如实复刻）」与解码矛盾，作废；与投影 scale 门
// 0x40dd4-0x40e34（0x3fe/0xffffffffffffe 常量族）数学等价（同通过集）。
static bool DroraFrameInfoPositiveNumber(NSDictionary *dict, NSString *key, double *out) {
  if (dict == nil || out == nullptr) return false;  // [E] 0x408d0/0x408d4
  NSNumber *value = dict[key];  // [E] 0x408e0 objectForKeyedSubscript:
  if (![value isKindOfClass:[NSNumber class]]) return false;  // [E] 0x408f0-0x40908
  const double d = value.doubleValue;  // [E] 0x40910
  uint64_t bits = 0;
  memcpy(&bits, &d, sizeof(bits));
  // [E] 0x40918-0x40940：+0.0/负域/±inf/NaN（bits≥0x7FF0000000000000）全拒——
  // 上限由旧 0x8000000000000000 收紧至 0x7FF0000000000000（批次 8 勘正：旧值
  // 放行 +inf/正 NaN 与官方 ccmp 链矛盾）
  if (bits == 0 || bits >= 0x7FF0000000000000ull) return false;
  *out = d;
  return true;  // [E] 0x40944-0x40948
}"""

# ---------------------------------------------------------------------------
# G2（③生成器）：performInteractionOwnershipProbe 追赶块+主路径重验段
# ---------------------------------------------------------------------------
R3_OLD = """  int64_t sampleTime = PipSteadyNs();
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    if (_probeSerial != serial) {
      // [E] 0x774a8 b.ne 0x775e8（批次 lambda-blocks 补块）：查询期间被新调度超越
      // → 槽位 epoch(+0xa28)==当前 gen + active + boundsValid==1 + 已发布面含点
      // （入参 pt）→ 追赶块 dispatch_after(100ms=0x5f5e100, QOS_UTILITY 全局队列,
      // 简单 perform 块@0x77c44)。场景：新 schedule 因在飞位(+0xa10 被本探针占用)
      // 未派发 perform——无此块则无人续探。w20 门 [I]（寄存器源未全溯，按「本环仍
      // 持在飞位」承载）；门族失效（新环自走/监视已停）→ 纯 return 同旧稿。
      if (_probeEpochSlot == _interactionGeneration.load() &&
          _interactionMonitorActive.load() != 0 &&
          _interactionPanelBoundsValid == 1 &&
          CGRectContainsPoint(_interactionPanelBounds, pt) &&
          _probeScheduled != 0) {  // [I] w20 门
        [self retain];
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)100000000LL),  // [E] 0x5f5e100
                       dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{      // [E] 0x77664 w0=0x11
          [self performInteractionOwnershipProbe];  // [E] block_invoke@0x77c44 简单块
          [self release];
        });
      }
      return;
    }
    if (_interactionGeneration.load() != epochSlot) return;
    if (_interactionMonitorActive.load() == 0) return;
    if (_interactionPanelBoundsValid != 1) return;
    if (!CGRectContainsPoint(_interactionPanelBounds, pt)) return;
    uint32_t hitWid = (uint32_t)(packed & 0xffffffffull);        // [E] str w21→+0xa60
    uint32_t underWid = (uint32_t)(packed >> 32);                // [E] lsr→+0xa64
    _ownershipSampleHasHit = hitWid != 0 ? 1 : 0;                // [E] cset ne→+0xa48
    _ownershipSamplePoint = pt;                                  // [E] +0xa50/+0xa58
    _ownershipSampleHitWid = hitWid;
    _ownershipSampleUnderWid = underWid;
    _ownershipSampleGhostWid = bestWid;                          // [E] x20→+0xa68
    _ownershipSampleTimeNs = sampleTime;                         // [E] +0xa70
    _probeScheduled = 0;                                         // [E] 样本新鲜
  }"""

R3_NEW = """  int64_t sampleTime = PipSteadyNs();
  bool probeCatchUp = false, probeCatchUpGo = false;  // 追赶块锁外派发门（批次 8）
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    if (_probeSerial != serial) {
      // [E] 0x774a8 b.ne 0x775e8（批次 lambda-blocks 补块）：查询期间被新调度超越。
      // 【批次 8 复核勘正（recheck7）】追赶块官方序定谳（0x775e8-0x776d4 逐指令）：
      // 锁内三门=槽位 epoch(+0xa28)==当前 gen（0x775e8 ldr + 0x775f0 ldar 对比）/
      // active(+0x104)（0x77600 ldarb）/ boundsValid(+0x600)==1（0x77608）——任一
      // 失败 → 0x776ec 清 +0xa10 在飞位后锁外返回（无追赶派发）；三门过 → 含点
      // 判定取「槽位点」（+0xa30/+0xa38 最新调度点重读 0x77624/0x77628——非本环
      // 入参 pt，查询期间新调度可改点）→ +0xa10 重挂写=含点结果（0x77634 strb w0
      // ——含点置 1 为追赶 perform 块占在飞位，不含点清 0）→ 解锁 → retain →
      // w20 门=含点结果（0x77630 mov x20,x0；0x77648 cbz w20 不含点不派发——
      // 批次 7 [I]「本环仍持在飞位 _probeScheduled!=0」承载作废）→
      // dispatch_after(100ms=0x5f5e100, QOS 0x11 全局队列, 简单 perform 块@0x77c44)。
      // 场景：新 schedule 因在飞位被本探针占用未派发 perform——无此块则无人续探。
      if (_probeEpochSlot == _interactionGeneration.load() &&  // [E] 0x775e8-0x775f8
          _interactionMonitorActive.load() != 0 &&             // [E] 0x775fc-0x77604
          _interactionPanelBoundsValid == 1) {                 // [E] 0x77608-0x77610
        const CGPoint slotPt = _probePoint;  // [E] 0x77624/0x77628 槽位点（最新调度点）
        const bool slotContains =
            CGRectContainsPoint(_interactionPanelBounds, slotPt);  // [E] 0x7762c
        _probeScheduled = slotContains ? 1 : 0;  // [E] 0x77634 +0xa10 重挂写（含点结果）
        probeCatchUpGo = slotContains;           // [E] w20 门载荷（0x77630 mov x20,x0）
      } else {
        _probeScheduled = 0;  // [E] 0x776ec 追赶门失败清在飞位
      }
      probeCatchUp = true;  // [E] 锁外走 0x77640-0x77700 尾（派发/纯返回）
    } else if (_interactionGeneration.load() == epochSlot &&
               _interactionMonitorActive.load() != 0 &&
               _interactionPanelBoundsValid == 1 &&
               CGRectContainsPoint(_interactionPanelBounds, pt)) {
      // [E] 0x774ac-0x774f0 主路径门族（gen/active/boundsValid/已发布面含入参 pt）
      // ——四门序保留（批次 8 复核：官方门失败走 0x776d8 清样本四槽+清 +0xa10，
      // 本实现保持批次 7 落地形态无操作直出——清样本差异登记 recheck7.md 限制 3）。
      uint32_t hitWid = (uint32_t)(packed & 0xffffffffull);        // [E] str w21→+0xa60
      uint32_t underWid = (uint32_t)(packed >> 32);                // [E] lsr→+0xa64
      _ownershipSampleHasHit = hitWid != 0 ? 1 : 0;                // [E] cset ne→+0xa48
      _ownershipSamplePoint = pt;                                  // [E] +0xa50/+0xa58
      _ownershipSampleHitWid = hitWid;
      _ownershipSampleUnderWid = underWid;
      _ownershipSampleGhostWid = bestWid;                          // [E] x20→+0xa68
      _ownershipSampleTimeNs = sampleTime;                         // [E] +0xa70
      _probeScheduled = 0;                                         // [E] 样本新鲜
    }
  }
  if (probeCatchUp) {
    // [E] 0x77640-0x776d4：解锁后 retain → w20 门（cbz）→ 派发/纯返回（0x77700）
    if (probeCatchUpGo) {  // [E] 0x77648 cbz w20（w20=0x7762c 含点结果）
      [self retain];
      dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)100000000LL),  // [E] 0x5f5e100
                     dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{      // [E] 0x77664 w0=0x11
        [self performInteractionOwnershipProbe];  // [E] block_invoke@0x77c44 简单块
        [self release];
      });
    }
    return;  // [E] 0x776d4 b 0x77700 / 0x776ec-0x77700
  }"""

# ---------------------------------------------------------------------------
# G3（④生成器）：CompleteWindowCapture 败者 lease 摘取 + notify 后释序
# ---------------------------------------------------------------------------
CWC_OLD = """// [S][E] CompleteWindowCapture（0x3fefc-0x40010）：非空 image 先 CGImageRetain
// （0x3ff2c-0x3ff38）；锁内 stage 位==0 才写 image/rect/置位（0x3ff5c-0x3ff7c
// 直写 1）并摘 +0xb0 lease 对（0x3ff84 ldp x9,x22 → stp xzr,xzr）；锁外败者释
// 自持 image（0x3ff98-0x3ffa0）、释 lease（0x3ffb4 共享计数递减链）；cv.notify_one
// （0x3ffb0，cv@+0x40）。stream/output 槽不动——旧稿在 Complete 内释放两槽为
// 勘误（官方 0x3ff84 摘的是 lease 对）。
static void DroraCompleteWindowCapture(
    const std::shared_ptr<DroraWindowCaptureWaitState> &wait, CGImageRef image, CGRect rect) {
  CGImageRef held = image != nullptr ? CGImageRetain(image) : nullptr;
  std::shared_ptr<void> leaseOut;  // 声明先于锁 → 锁外析构（官方 0x3ff8c 释于解锁后）
  {
    std::lock_guard<std::mutex> g(wait->mutex);
    if ((wait->completed & 1) == 0) {
      wait->completed = 1;
      wait->image = held;
      held = nullptr;
      wait->rect = rect;
      leaseOut = std::move(wait->lease);  // [E] 0x3ff84 摘 lease 对（恒空 [I]）
      wait->lease = nullptr;
    }
  }
  if (held != nullptr) CGImageRelease(held);  // [E] 0x3ff98 败者释放
  leaseOut = nullptr;  // [E] 0x3ffb4 锁外释 lease（空槽无操作）
  wait->cv.notify_one();  // [E] 0x3ffb0
}"""

CWC_NEW = """// [S][E] CompleteWindowCapture（0x3fefc-0x40010）：非空 image 先 CGImageRetain
// （0x3ff2c-0x3ff38）；锁内 stage 位==0 才写 image/rect/置位（0x3ff5c-0x3ff7c
// 直写 1）；+0xb0 lease 对摘取（0x3ff84 ldp x9,x22 → stp xzr,xzr）为首写者与
// 败者共同汇入点（0x3ff5c tbnz 跳 0x3ff84）——败者同样摘取。锁外序：败者释
// 自持 image（0x3ff98-0x3ffa0）→ cv.notify_one（0x3ffb0，cv@+0x40）→ 释 lease
// （0x3ffb4 起共享计数递减链，减 0 → 0x3ffe4 析构+__release_weak）。
// 【批次 8 复核勘正（recheck7）】两处序差：旧实现摘取困在首写者分支（败者不摘，
// lease 非空时滞留槽位直至 WaitState 析构）+ lease 释于 notify 前（官方 0x3ffb4
// 后于 0x3ffb0——唤醒先于租约析构的 admission 语义序）。空槽（[I] 恒 null）下
// 无行为差，结构对齐。stream/output 槽不动——旧稿在 Complete 内释放两槽为
// 勘误（官方 0x3ff84 摘的是 lease 对）。
static void DroraCompleteWindowCapture(
    const std::shared_ptr<DroraWindowCaptureWaitState> &wait, CGImageRef image, CGRect rect) {
  CGImageRef held = image != nullptr ? CGImageRetain(image) : nullptr;
  std::shared_ptr<void> leaseOut;  // 声明先于锁 → 锁外析构（官方 0x3ff8c 释于解锁后）
  {
    std::lock_guard<std::mutex> g(wait->mutex);
    if ((wait->completed & 1) == 0) {
      wait->completed = 1;
      wait->image = held;
      held = nullptr;
      wait->rect = rect;
    }
    // [E] 0x3ff5c tbnz 0x3ff84：首写者/败者共同摘取（批次 8 勘正——旧实现困在
    // 首写者分支内）
    leaseOut = std::move(wait->lease);  // [E] 0x3ff84 摘 lease 对（恒空 [I]）
    wait->lease = nullptr;              // [E] 0x3ff88 槽位清零
  }
  if (held != nullptr) CGImageRelease(held);  // [E] 0x3ff98-0x3ffa0 败者释自持 image
  wait->cv.notify_one();  // [E] 0x3ffb0
  // [E] 0x3ffb4-0x40010：lease 释于 notify 之后（批次 8 勘正——旧实现 notify 前释）
  leaseOut = nullptr;
}"""

# ---------------------------------------------------------------------------
# B2（③lambda-blocks.py P5 勘正——防 fresh 基线重放回退旧承载）
# 策略：P5_OLD/P5_NEW 对整体替换——P5_OLD' 扩为 fresh 基线整段（sampleTime 行起
# 至样本落库尾 `}`，14159 行基线实测唯一命中），P5_NEW'=recheck7 R3_NEW 全文
# （与 G2 终态逐字一致）。fresh 链（lambda-blocks.py → … → recheck7.py）由此直达
# 终态；recheck7 G2 对已落地目标重复执行按锚纪律 exit 2（幂等保护，批次惯例）。
# ---------------------------------------------------------------------------
LB_OLD = '''P5_OLD = """    std::lock_guard<std::mutex> g(_interactionMutex);
    if (_probeSerial != serial) return;  // [E] 0x774a0：期间有新调度
    if (_interactionGeneration.load() != epochSlot) return;
"""
P5_NEW = """    std::lock_guard<std::mutex> g(_interactionMutex);
    if (_probeSerial != serial) {
      // [E] 0x774a8 b.ne 0x775e8（批次 lambda-blocks 补块）：查询期间被新调度超越
      // → 槽位 epoch(+0xa28)==当前 gen + active + boundsValid==1 + 已发布面含点
      // （入参 pt）→ 追赶块 dispatch_after(100ms=0x5f5e100, QOS_UTILITY 全局队列,
      // 简单 perform 块@0x77c44)。场景：新 schedule 因在飞位(+0xa10 被本探针占用)
      // 未派发 perform——无此块则无人续探。w20 门 [I]（寄存器源未全溯，按「本环仍
      // 持在飞位」承载）；门族失效（新环自走/监视已停）→ 纯 return 同旧稿。
      if (_probeEpochSlot == _interactionGeneration.load() &&
          _interactionMonitorActive.load() != 0 &&
          _interactionPanelBoundsValid == 1 &&
          CGRectContainsPoint(_interactionPanelBounds, pt) &&
          _probeScheduled != 0) {  // [I] w20 门
        [self retain];
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)100000000LL),  // [E] 0x5f5e100
                       dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{      // [E] 0x77664 w0=0x11
          [self performInteractionOwnershipProbe];  // [E] block_invoke@0x77c44 简单块
          [self release];
        });
      }
      return;
    }
    if (_interactionGeneration.load() != epochSlot) return;
"""'''

LB_NEW = ('# 【批次 8 勘正（recheck7 B2）】P5_OLD/P5_NEW 对整体升级：P5_OLD 扩为 fresh\n'
          '# 基线整段（sampleTime 行起至样本落库尾 `}`），P5_NEW=recheck7 R3_NEW 终态\n'
          '# （追赶块官方序 0x775e8-0x776d4：w20 门=CGRectContainsPoint(已发布面,槽位点)\n'
          '# 结果+0xa10 重挂写；旧 [I]「_probeScheduled!=0」承载作废）。与\n'
          '# batches/recheck7.py G2 锚逐字一致——fresh 链重放直达终态。\n'
          'P5_OLD = """  int64_t sampleTime = PipSteadyNs();\n'
          '  {\n'
          '    std::lock_guard<std::mutex> g(_interactionMutex);\n'
          '    if (_probeSerial != serial) return;  // [E] 0x774a0：期间有新调度\n'
          '    if (_interactionGeneration.load() != epochSlot) return;\n'
          '    if (_interactionMonitorActive.load() == 0) return;\n'
          '    if (_interactionPanelBoundsValid != 1) return;\n'
          '    if (!CGRectContainsPoint(_interactionPanelBounds, pt)) return;\n'
          '    uint32_t hitWid = (uint32_t)(packed & 0xffffffffull);        // [E] str w21→+0xa60\n'
          '    uint32_t underWid = (uint32_t)(packed >> 32);                // [E] lsr→+0xa64\n'
          '    _ownershipSampleHasHit = hitWid != 0 ? 1 : 0;                // [E] cset ne→+0xa48\n'
          '    _ownershipSamplePoint = pt;                                  // [E] +0xa50/+0xa58\n'
          '    _ownershipSampleHitWid = hitWid;\n'
          '    _ownershipSampleUnderWid = underWid;\n'
          '    _ownershipSampleGhostWid = bestWid;                          // [E] x20→+0xa68\n'
          '    _ownershipSampleTimeNs = sampleTime;                         // [E] +0xa70\n'
          '    _probeScheduled = 0;                                         // [E] 样本新鲜\n'
          '  }"""\n'
          'P5_NEW = """' + R3_NEW.replace('"', '\\"') + '"""')


def apply(path, patches, label):
    with open(path, encoding='utf-8') as f:
        src = f.read()
    hits = 0
    for name, old, new in patches:
        n = src.count(old)
        if n != 1:
            print(f'ANCHOR-FAIL {label}/{name}: 出现 {n} 次（要求 1）', file=sys.stderr)
            sys.exit(2)
        src = src.replace(old, new)
        hits += 1
    with open(path, 'w', encoding='utf-8') as f:
        f.write(src)
    print(f'{label}: applied {hits}/{len(patches)} patches')


def main():
    args = sys.argv[1:]
    gen_path = None
    batches_dir = os.path.dirname(os.path.abspath(__file__))
    i = 0
    while i < len(args):
        if args[i] == '--batches':
            i += 1
            batches_dir = args[i]
        else:
            gen_path = args[i]
        i += 1

    if gen_path:
        apply(gen_path, [('G1-fip', FIP_OLD, FIP_NEW),
                         ('G2-r3-catchup', R3_OLD, R3_NEW),
                         ('G3-cwc-lease', CWC_OLD, CWC_NEW)], 'generator')
    else:
        print('generator: skipped（未传生成器路径——真生成器由整合环节落地）')

    apply(os.path.join(batches_dir, 'sck-frame-stream.py'),
          [('B1-sck-py-fip', FIP_OLD, FIP_NEW)], 'B1-sck-frame-stream.py')

    apply(os.path.join(batches_dir, 'lambda-blocks.py'),
          [('B2-lb-p5new', LB_OLD, LB_NEW)], 'B2-lambda-blocks.py')

    apply(os.path.join(batches_dir, 'sck-frame-stream.md'),
          [('B3-md-fip', MD_SCK_OLD, MD_SCK_NEW)], 'B3-sck-frame-stream.md')

    apply(os.path.join(batches_dir, 'lambda-blocks.md'),
          [('B4-md-r3', MD_LB_OLD, MD_LB_NEW)], 'B4-lambda-blocks.md')

    apply(os.path.join(batches_dir, 'micro-stray.md'),
          [('B5-md-u-a', MD_MS_OLD_A, MD_MS_NEW_A),
           ('B5-md-u-b', MD_MS_OLD_B, MD_MS_NEW_B)], 'B5-micro-stray.md')


# ---------------------------------------------------------------------------
# B3（②sck-frame-stream.md §三.3 位级表勘误）
# ---------------------------------------------------------------------------
MD_SCK_OLD = """3. **FrameInfoPositiveNumber 位级语义**：0x40914-0x40940 ccmp 链决策表 = `bits ∈ [1, 2^63-1]`
   （正 denormal/normal/+inf/正 NaN 过；±0/负/负 NaN 拒）——IEEE NaN 比较语义差异如实复刻；
   0x40cf0 内 scale 门更严（正有限：另拒 ±inf/NaN，0x3fe/0xffffffffffffe 阈值）。"""

MD_SCK_NEW = """3. **FrameInfoPositiveNumber 位级语义**：【勘误于批次 8·recheck7】原记「bits ∈
   [1, 2^63-1]（正 denormal/normal/+inf/正 NaN 过；±0/负/负 NaN 拒）——IEEE NaN 比较
   语义差异如实复刻」与机器解码矛盾，作废。ccmp 链决策表（0x40914-0x40940，nzcv=#2
   路径直解）= 通过 ⟺ `bits ∈ [1, 0x7FEFFFFFFFFFFFFF]`（正 denormal：GateB bits-1<
   2^52-1 LO 放行；正 normal 有限：x9≤0x3FE LO 直过；+0.0：sub 借位全 1→HS 拒；
   负域：cmn x8,#1 gt 假→nzcv=#2→GateB 恒拒；±inf/NaN：|bits|≥0x7FF0000000000000→
   x9=0x3FF→HS→拒）——与 0x40cf0 内 scale 门（0x40dd4-0x40e34，0x3fe/
   0xffffffffffffe 常量族）数学等价，非「更严」。实现判定上限（生成器
   DroraFrameInfoPositiveNumber：0x7FFFFFFFFFFFFFFF→0x7FF0000000000000）与
   sck-frame-stream.py 同源段由 batches/recheck7.py G1/B1 勘正；本批 copybgra_test
   决策表 7 例中「+inf/正 NaN 过」两断言随实现勘正（重放以 recheck7 修后为准）。"""

# ---------------------------------------------------------------------------
# B4（③lambda-blocks.md §二 R3 段勘误）
# ---------------------------------------------------------------------------
MD_LB_OLD = """- 补「查询期被超越」追赶块（0x774a8 `b.ne 0x775e8`-0x776d4）：serial 查询期间被
  新调度超越且新环有效（槽位 epoch==当前 gen+active+boundsValid+含点）→
  `dispatch_after(100ms=0x5f5e100, QOS_UTILITY 全局队列, 简单 perform 块@0x77c44)`。
  场景：新 schedule 因在飞位被本探针占用未派发——旧稿纯 return 无人续探。
  [I] w20 门（寄存器源未全溯，按「本环仍持在飞位 `_probeScheduled!=0`」承载）。"""

MD_LB_NEW = """- 补「查询期被超越」追赶块（0x774a8 `b.ne 0x775e8`-0x776d4）：serial 查询期间被
  新调度超越且新环有效（槽位 epoch==当前 gen+active+boundsValid）→
  `dispatch_after(100ms=0x5f5e100, QOS 0x11 全局队列, 简单 perform 块@0x77c44)`。
  场景：新 schedule 因在飞位被本探针占用未派发——旧稿纯 return 无人续探。
  【勘误于批次 8·recheck7】w20 门定谳（寄存器源已全溯）：w20=CGRectContainsPoint
  (已发布面, **槽位点** +0xa30/+0xa38 最新调度点) 结果（0x77630 `mov x20,x0` /
  0x77648 `cbz w20`，解锁后判）——[I]「本环仍持在飞位 `_probeScheduled!=0`」承载
  作废；另补 +0xa10 重挂写（0x77634 `strb w0`=含点结果——含点置 1 为追赶块占
  在飞位/不含点清 0；三门失败 0x776ec 清 +0xa10）。勘正落点=生成器（recheck7
  G2）+ lambda-blocks.py P5_NEW（B2，防重放回退）。"""

# ---------------------------------------------------------------------------
# B5（⑥micro-stray.md U 落位补整合后实测 + S3 行四件套勘正）
# ---------------------------------------------------------------------------
MD_MS_OLD_A = """| S3 per-pid 捕获互斥 | 0x2e6f8-0x2e7e4：表 mutex(0xb80)+unordered_map<int,shared_ptr<timed_mutex>>(0xbc070) emplace/缺省建（0x2e728/0x2e738-0x2e760）；表锁即释（0x2e7bc）；unique_lock **defer_lock** 引用后 try_lock_until(deadline)（0x2e7cc→t 0x37314 steady 实例化）失败→0x2ea20 超时空快照；now 复验（0x2e7dc）；空互斥→__throw_system_error(EPERM,"unique_lock::try_lock_until: references null mutex")（0x2f7c8，字面 0xaa25f）；unlock 4 出口（0x2f72c/0x2f89c/0x2f950/0x2f9a8）。配套官方 t 符号 0x1688（表 dtor）/0x372d0-0x37310 | `_ZNSt3__111timed_mutexC1/D1/6unlockEv`（+lockEv 伴生） |"""

MD_MS_NEW_A = """| S3 per-pid 捕获互斥 | 0x2e6f8-0x2e7e4：表 mutex(0xb80)+unordered_map<int,shared_ptr<timed_mutex>>(0xbc070) emplace/缺省建（0x2e728/0x2e738-0x2e760）；表锁即释（0x2e7bc）；unique_lock **defer_lock** 引用后 try_lock_until(deadline)（0x2e7cc→t 0x37314 steady 实例化）失败→0x2ea20 超时空快照；now 复验（0x2e7dc）；空互斥→__throw_system_error(EPERM,"unique_lock::try_lock_until: references null mutex")（0x2f7c8，字面 0xaa25f）；unlock 4 出口（0x2f72c/0x2f89c/0x2f950/0x2f9a8）。配套官方 t 符号 0x1688（表 dtor）/0x372d0-0x37310 | `_ZNSt3__111timed_mutexC1/D1/6unlockEv`【勘误于批次 8·recheck7：「+lockEv 伴生」勘误删——官方 U 集实测无 4lockEv（defer_lock 路径不引 lock()），整合产物同无，落位三件】 |"""

MD_MS_OLD_B = """removed by patch（2）：_CFStringGetCStringPtr（S2 改 GetBytes——官方同无）/
__ZNSt3__19to_stringEl（S7 u64 化——其余 to_string 重载仍在）
```"""

MD_MS_NEW_B = """removed by patch（2）：_CFStringGetCStringPtr（S2 改 GetBytes——官方同无）/
__ZNSt3__19to_stringEl（S7 u64 化——其余 to_string 重载仍在）
```

> 【批次 8 整合后实测口径（recheck7，2026-11-21）】整合产物 866,920B（生成器
> 14958 行）：U 集 **458**（官方 490 / 本批前同环境基线 438 / 本批演练产物 451
> ——批次 7 各域整合新增 lambda-blocks 块 helper 族、CM·CV 桥等）。上表 15 目标
> 符号 **14 在场**；`__ZNSt3__111timed_mutex4lockEv` 整合产物与官方 U 集**双侧
> 均无**（S3 defer_lock+try_lock_until 路径不引 lock()——§2.1 S3 行四件套已勘正
> 三件）。`__ZNSt3__119__shared_weak_count4lockEv` 在场（sck-frame-stream E3 弱
> 捕获承担，§2.1 批次 7 整合裁定段「域效果不损失」的落位验证闭合）。实测命令：
> `nm -p <产物> | grep -c " U "`。"""


if __name__ == '__main__':
    main()
