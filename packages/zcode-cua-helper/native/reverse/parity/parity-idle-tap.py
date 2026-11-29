#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""parity-idle-tap.py <矩阵进程 pid> —— 只监听不改的会话事件 tap（parity-matrix.mjs startIdleWatch 拉起）。

用途：空闲时钟监视器的归因依据。HIDIdleTime 被清零、而时间窗归因说不清是不是本矩阵投的输入时，矩阵看这一小段
时间里事件 tap 看到了什么：全部来自本矩阵的进程（宿主 / 子进程）→ 算己方；有别的进程或硬件（源 pid = 0）的事件、
或 tap 什么都没看到 → 算用户输入。

背景（2026-11-26）：带 fresh 的用例每跑一侧就重启一对宿主，新宿主第一次处理调用时会往事件流发一个空事件
（类型 0，事件源状态 1），把空闲时钟清零——官方和我方宿主都发。只看时钟的监视器把它当成了用户回来，b3-tail
一夜里 15 例被误停（每例后原地等 10 分钟）。空事件的源 pid 就是宿主自己的 pid，事件 tap 一看便知。

每行输出：`TAP-OK`（就绪）；`EV <墙钟毫秒> <类型> <源 pid> <事件源状态> <是否本矩阵进程 0|1>`。
「是否本矩阵进程」= 源 pid 就是矩阵，或其祖先链里有矩阵（宿主、python 投递器都是矩阵的子进程）。
不投任何事件；父进程（矩阵）退出即自毁。需要辅助功能 / 输入监控权限，拿不到时打印 TAP-FAILED 退出 2，
矩阵会退回时间窗归因。
"""
import os
import subprocess
import sys
import time

import Quartz

MATRIX_PID = int(sys.argv[1]) if len(sys.argv) > 1 else 0
_ours_cache = {}


def ours(pid):
    """pid 是否属于本矩阵（自身或后代）。ps 走一次祖先链，结果缓存。"""
    if pid <= 0:
        return 0
    if pid in _ours_cache:
        return _ours_cache[pid]
    chain, cur, ok = [], pid, 0
    for _ in range(8):
        chain.append(cur)
        if cur == MATRIX_PID:
            ok = 1
            break
        try:
            out = subprocess.run(["ps", "-o", "ppid=", "-p", str(cur)], capture_output=True, text=True, timeout=3).stdout.strip()
        except Exception:
            break
        if not out:
            break
        nxt = int(out)
        if nxt <= 1:
            break
        cur = nxt
    for p in chain:
        _ours_cache[p] = ok
    return ok


def cb(proxy, type_, event, refcon):
    try:
        pid = int(Quartz.CGEventGetIntegerValueField(event, Quartz.kCGEventSourceUnixProcessID))
        state = int(Quartz.CGEventGetIntegerValueField(event, Quartz.kCGEventSourceStateID))
        print(f"EV {int(time.time() * 1000)} {int(type_)} {pid} {state} {ours(pid)}", flush=True)
    except Exception as e:  # noqa: BLE001 —— 监视器自己绝不能拖垮事件流
        print(f"EV err {e!r}", flush=True)
    return event


tap = Quartz.CGEventTapCreate(Quartz.kCGSessionEventTap, Quartz.kCGHeadInsertEventTap,
                              Quartz.kCGEventTapOptionListenOnly, 0xFFFFFFFF, cb, None)
if tap is None:
    print("TAP-FAILED", flush=True)
    sys.exit(2)
Quartz.CFRunLoopAddSource(Quartz.CFRunLoopGetCurrent(), Quartz.CFMachPortCreateRunLoopSource(None, tap, 0),
                          Quartz.kCFRunLoopCommonModes)
print("TAP-OK", flush=True)
# CFRunLoopRunInMode 每次最多等 1 秒，回来看一眼父进程还在不在（被过继给 launchd 即矩阵已退出）
while True:
    Quartz.CFRunLoopRunInMode(Quartz.kCFRunLoopDefaultMode, 1.0, False)
    if MATRIX_PID and os.getppid() != MATRIX_PID:
        break
