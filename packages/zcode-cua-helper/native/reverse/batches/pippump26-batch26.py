#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""pippump26 PiP 交互发布链退役「无泵宿主」分支，回到官方无条件异步链（批次 26 第三轮，2026-11-26）
——pippump26-batch26.py

发现方式：定版 361cb9d8 的 C 层里 pip/start-composite-async、start-composite-group 两例面板几何不同——
官方 (x=4781,w=319)，我方 (x=4780,w=321)，但紧接着的面板截图两侧同为 319 宽。写探针逐 ~12ms 读窗口
服务器里宿主名下面板的几何（/tmp/cua-parity/probe-pipgeom.mjs，宿主设 ZCODE_CUA_PIP_DEBUG=1）：

  官方 legacy    125 建板 → 208 弹入首帧 → 275 上屏 → 308 稳定；日志 280ms "PiP interaction ready and panel visible"
  我方 legacy    119 建板 → 186 弹入首帧 → 851 上屏 → 890 稳定；**没有** "interaction ready" 日志
  官方 verified  210 建板 → 318 首帧 → 347 上屏 → 411 稳定 → 回弹 321/319 两次 → ~840 结束；353ms ready 日志
  我方 verified  190 建板 → 318 首帧 → 934 上屏 → 967 → 回弹 → ~1440 结束；没有 ready 日志

两侧的回弹序列（319→321→319→321→319）相同，差的只是我方整条动画晚了约 650ms。矩阵在 1200ms 采样时
官方已稳定在 319，我方正在回弹的 321 相位——这就是两例的 x/w 差。

`sample` 两个宿主的主线程（PiP 启动后 1–2s）：
  官方  PumpNSRunLoopTimer→PumpNSRunLoop 只占 4% 样本（每拍 ~0.5ms），从不进 publish
  我方  23% 样本在 PumpNSRunLoopTimer→PumpNSRunLoop→nextEventMatchingMask→
        -[DroraPipController publishInteractionMonitorForGeneration:attempt:] 的十余层递归里（每层 usleep）

## [S] 官方证据

- 全二进制没有 _objc_msgSend$isRunning 选择子（nm + objdump 固定串检索均 0 处）——官方不存在
  「NSApp 是否在跑」的分支。
- 全二进制 _usleep 只有 4 个调用点：0x11c54 / 0x126d0 / 0x12888（0x1xxxx 段）与 0x7e40c（尾调，
  250000µs）；发布路径 0x763cc-0x768a8 内没有。
- publishInteractionMonitorForGeneration:attempt:（0x763cc 逐条，头注见函数上方）：CAS(0xbc5e0)
  → QOS_UTILITY 队列块查询面窗 → 主队列 ^commit → **无条件** dispatch_after(16ms, main, ^publish
  (gen, attempt+1))（block_invoke.76），commit 置 +0x104 后重入被门族拦截而收敛。
- startInteractionMonitor 的 tap 块（0x75f80）在 tap 可用后 dispatch_async(main, ^publish)
  （block_invoke_5），没有「挂起到下一次 JS 调用」这种东西。

## 我方修前（自建，[E] 标注为「等价承载」）

旧稿基于 2026-11-20 的采样结论「node 宿主主线程纯 kevent、主队列死信」，加了三处：
  ① startInteractionMonitor：NSApp 未运行则置 _pumplessPublishPending，等下一次 JS 调用在
     isInteractionReady 里懒触发 publish；
  ② publish…：pumped = [NSApp isRunning]；无泵则同步查面窗、失败 usleep(16000) 递归重试到 31 次；
  ③ 两个 _pumplessPublish* ivar。
但 pump 自批次 13 起已经还原（uv_prepare PumpNSRunLoop + 16ms PumpNSRunLoopTimer），node 宿主的主队列
每个泵拍都会排空（官方在同一个宿主里就是靠它走完发布链）。于是无泵分支反而在帮倒忙：
orderFront 之后窗口还没提交到 WindowServer，同步查询恒失败 → 主线程被 usleep 递归堵住约 500–650ms
（期间没有泵拍，弹入动画卡在首帧）→ 31 次用尽走 fail → 面板上屏但未发布，要等下一次 JS 调用才补发布。

修改（8 op）：
  PP26-1  去 _pumplessPublishPending/_pumplessPublishGen ivar
  PP26-2  去 init 里的两处清零
  PP26-3  startInteractionMonitor 尾部去掉挂起登记
  PP26-4  publish 头注末行（「node 无泵宿主…ready 恒 false」）勘正
  PP26-5  publish 去 pumped 门：CAS 无条件
  PP26-6  publish 尾部：无条件 dispatch_after(16ms) 重试；删同步查询 + usleep 递归块
  PP26-7  isInteractionReady 去掉懒触发
  PP26-8  failInteractionMonitor 头注里「死信涌现」表述勘正

用法：
  python3 pippump26-batch26.py <generate-mac-rebuilt.py> [--check]
重复应用退出 3；--check 且已应用退出 0；锚缺失/次数不符退出 2。
"""
import sys

SENTINEL_MARKER = "# [PIPPUMP26-BATCH26-APPLIED]"

A1_OLD = '''  uint8_t _pumplessPublishPending;                // [E] 无泵宿主挂起发布标记（等价承载）
  uint64_t _pumplessPublishGen;                   // [E] 挂起发布对应世代
'''
A1_NEW = ""

A2_OLD = '''    _pumplessPublishPending = 0;
    _pumplessPublishGen = 0;
'''
A2_NEW = ""

A3_OLD = '''  // [E] 无泵宿主（node：主线程纯 kevent——2026-11-20 sample 实测；官方样本主队列泄放
  // （uv_run+1304→CFRunLoopRun→_dispatch_main_queue_callback_4CF）在本仓宿主不成立）：
  // 官方 tap 块的「主队列 ^publish」在此死信——就地有界等待 tap 块结果后在当前主线程
  // 同步 publish（门族/次序与官方一致，行为等价承载；有泵宿主走官方异步链不进此支）。
  // [E] 无泵宿主（node：主线程纯 kevent——sample 实测）：官方 tap 块的「主队列 ^publish」
  // 死信 + PipStartPanel 在 startOnUI 返回后才入栈（内联发布将早于栈登记——探针实证
  // stack-gate n=0）→ 挂起待定，由下一个主线程入口（JS 调用面）懒触发（官方主队列
  // 「迟到执行」语义等价承载；有泵宿主走官方异步链不进此支）。
  if (NSApp == nil || ![NSApp isRunning]) {
    _pumplessPublishGen = gen;
    _pumplessPublishPending = 1;
  }
}
'''
A3_NEW = '''  // [批次26 pippump26] 官方此处没有分支：tap 块可用后 dispatch_async(main, ^publish)（block_invoke_5），
  // 主队列块由 AppKit 泵（uv_prepare PumpNSRunLoop + 16ms PumpNSRunLoopTimer）在 node 宿主里排空。
  // 旧稿的「无泵宿主挂起登记」退役，见补丁 docstring。
}
'''

A4_OLD = "// 无泵宿主（node）：查询块可跑但 commit/重试均主队列死信 → ready 恒 false = 官方 [E]。\n"
A4_NEW = ("// [批次26 pippump26] node 宿主里查询块、^commit、16ms 重试都经 AppKit 泵照常执行（官方同宿主实测：\n"
          "// 首帧后 ~35–75ms 即 commit）；旧稿「主队列死信 → ready 恒 false」的结论作废。\n")

A5_OLD = '''  uint8_t expectedIdle = 0;
  bool pumped = (NSApp != nil && [NSApp isRunning]);
  bool queryTaken = pumped && g_pipPanelBoundsQueryActive.compare_exchange_strong(
      expectedIdle, (uint8_t)1);  // [E] CAS(0xbc5e0: 0→1) 面窗查询在飞门（无泵宿主单线程就地查）
'''
A5_NEW = '''  uint8_t expectedIdle = 0;
  // [批次26 pippump26] [S] 官方无 isRunning 门（全二进制无该选择子）：CAS 无条件抢占面窗查询。
  bool queryTaken = g_pipPanelBoundsQueryActive.compare_exchange_strong(
      expectedIdle, (uint8_t)1);  // [E] CAS(0xbc5e0: 0→1) 面窗查询在飞门
'''

A6_OLD = '''  if (pumped) {
    int next = attempt + 1;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)16000000LL),  // [E] 0xf42400=16ms
                   dispatch_get_main_queue(), ^{  // [E] block_invoke.76：恒重试（门族收敛）
      [self publishInteractionMonitorForGeneration:gen attempt:next];
    });
    return;
  }
  // [E] 无泵宿主：官方 utility 查询块+主队列 ^commit+16ms 主队列重试在此全部死信——
  // 就地按官方块体执行（同查询/同门族/同 16ms 节奏，dispatch_after 换 usleep 等价承载）
  {
    bool rectValid = false;
    CGRect rect = CGRectNull;
    CFArrayRef arr = CGWindowListCopyWindowInfo(kCGWindowListOptionIncludingWindow,
                                                (CGWindowID)pwid);
    if (arr != nullptr) {
      if (CFArrayGetCount(arr) == 1) {  // [E] 0x76768：唯一窗
        CFDictionaryRef d = (CFDictionaryRef)CFArrayGetValueAtIndex(arr, 0);
        CFDictionaryRef bd =
            d != nullptr ? (CFDictionaryRef)CFDictionaryGetValue(d, kCGWindowBounds) : nullptr;
        if (bd != nullptr &&
            CGRectMakeWithDictionaryRepresentation(bd, &rect) && !CGRectIsNull(rect) &&
            !CGRectIsEmpty(rect))
          rectValid = true;
      }
      CFRelease(arr);
    }
    if (rectValid) {
      [self commitInteractionMonitorForGeneration:gen panelWindowId:pwid bounds:rect];
      return;
    }
    if (attempt < 31) {
      usleep(16000);  // [E] 16ms 官方节奏
      [self publishInteractionMonitorForGeneration:gen attempt:attempt + 1];
    }
  }
}
'''
A6_NEW = '''  // [批次26 pippump26] [S] 官方无条件 dispatch_after(16ms, main, ^publish(gen, attempt+1))；
  // 旧稿的「无泵则同步查询 + usleep(16000) 递归重试」是自建（全二进制 usleep 仅 4 处，均不在此），
  // 会在 orderFront 之后堵住主线程 ~500–650ms 并以 fail 收场，退役。
  {
    int next = attempt + 1;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)16000000LL),  // [E] 0xf42400=16ms
                   dispatch_get_main_queue(), ^{  // [E] block_invoke.76：恒重试（门族收敛）
      [self publishInteractionMonitorForGeneration:gen attempt:next];
    });
  }
}
'''

A7_OLD = '''  // [批次 pip-controller-runtime][E] 无泵宿主挂起发布泄放：JS 调用线程=主线程在此触发
  // 官方「主队列迟到 ^publish」的等价承载（此时栈已登记、tap 已 live——探针实证序：
  // PipStartPanel 入栈发生在 startOnUI 返回后，内联发布必早于栈登记故不可行）
  if ([NSThread isMainThread] && _pumplessPublishPending != 0) {
    _pumplessPublishPending = 0;
    if (_interactionState.load() == 2)
      [self publishInteractionMonitorForGeneration:_pumplessPublishGen];
  }
'''
A7_NEW = ""

A8_OLD = '''// PipStackRemove(self) → 逐字停面日志（0xad6a3）。官方无 hadTap 条件——node 无泵宿主的
// 面板存活形态由「失败块恒投主队列→死信」涌现（tap 三失败路径同理），非条件分支。
'''
A8_NEW = '''// PipStackRemove(self) → 逐字停面日志（0xad6a3）。官方无 hadTap 条件，非条件分支。
// （[批次26 pippump26] 旧注「node 无泵宿主 → 失败块投主队列死信 → 面板存活」的表述作废：
// node 宿主有 AppKit 泵，失败块会执行并停面，与官方同宿主行为一致。）
'''


def main():
    args = sys.argv[1:]
    check = "--check" in args
    paths = [a for a in args if not a.startswith("--")]
    if len(paths) != 1:
        print("usage: pippump26-batch26.py <generate-mac-rebuilt.py> [--check]")
        return 2
    path = paths[0]
    src = open(path, encoding="utf-8").read()
    tag = "[pippump26-batch26]"
    if SENTINEL_MARKER in src:
        print(f"{tag} 已应用（{SENTINEL_MARKER} 在位）")
        return 0 if check else 3
    ops = (("PP26-1 去 _pumpless ivar", A1_OLD, A1_NEW), ("PP26-2 去 init 清零", A2_OLD, A2_NEW),
           ("PP26-3 startInteractionMonitor 去挂起登记", A3_OLD, A3_NEW), ("PP26-4 publish 头注勘正", A4_OLD, A4_NEW),
           ("PP26-5 publish 去 pumped 门", A5_OLD, A5_NEW), ("PP26-6 publish 尾部无条件重试", A6_OLD, A6_NEW),
           ("PP26-7 isInteractionReady 去懒触发", A7_OLD, A7_NEW), ("PP26-8 fail 头注勘正", A8_OLD, A8_NEW))
    bad = [f"{n}: 锚命中 {src.count(a)} 次（需 1）" for n, a, _ in ops if src.count(a) != 1]
    if bad:
        print(f"{tag} 锚校验失败：\n  " + "\n  ".join(bad))
        return 2
    if check:
        print(f"{tag} --check 通过（锚命中数符合预期，未写入）")
        return 0
    out = src
    for _, a, b in ops:
        out = out.replace(a, b)
    open(path, "w", encoding="utf-8").write(out + SENTINEL_MARKER + "\n")
    for n, _, _ in ops:
        print(f"{tag} 应用 {n}")
    print(f"{tag} 应用完成：{len(ops)} op → {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
