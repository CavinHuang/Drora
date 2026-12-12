// ax_win_state.h —— Windows CUA 原生插件全局唯一状态声明
//
// 工程铁律：严禁在任何头文件定义 mutable static 全局变量，所有跨 TU 状态
// 唯一定义在 ax_win_state.cc，本头仅作 extern 声明与访问器接口。
//
// W11 状态所有者约定（启动态）：g_startup_ok / g_startup_error / g_com_initialized / g_uia /
// g_dpi_* 仅由 InitModule（ax_win_module.cc）与 env 清理钩子写入，全部导出只读直返，
// 不得在导出内二次探测——这是与官方 4.0.0「启动期一次性判定 + 常驻缓存」口径一致的前提。

#pragma once

#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif

#include <windows.h>
#include <uiautomation.h>

#include <atomic>
#include <cstdint>
#include <map>
#include <mutex>
#include <string>
#include <utility>
#include <vector>

namespace ax_win {

// —— 键盘和弦（输入注入与按住键登记共用） ——
struct AxChord {
  std::vector<WORD> modifiers;
  std::vector<WORD> keys;
};

// —— 启动态、套间、权限与生命周期状态 ——
extern std::atomic<bool> g_startup_ok;              // 初值 true；InitModule 任一步失败即置 false（粘滞）
extern std::atomic<bool> g_com_initialized;         // 至少一个活跃 env 持有 CoInitializeEx 配对义务时为 true
                                                    // （仅供诊断；真正的配对以各 env 自己的 EnvCleanupCtx 为准）
extern std::atomic<bool> g_shutting_down;           // 最后一个活跃 env 的清理钩子进入时置 true，InitModule 重新置 false
extern std::atomic<DWORD> g_self_integrity_rid;     // 初值 0x2000（Medium）；InitModule 以自身令牌覆写
extern std::atomic<bool> g_self_integrity_queried;  // InitModule 是否成功读取到自身完整性级别
extern std::mutex g_startup_error_mutex;
extern std::wstring g_startup_error;

// —— env 生命周期（W11：CoInitializeEx/CoUninitialize 严格按线程配对；全局资源仅在最后一个活跃 env 退出时回收） ——
// 每个 env 独立的清理上下文：InitModule 以 new 创建并交给 env.AddCleanupHook，CleanupAddon 负责 delete。
// 不得用进程级单标志代替——线程 A 初始化成功、遇 RPC_E_CHANGED_MODE 的线程 B 先退出时，
// B 不得据此在自身线程调用 CoUninitialize() 摧毁宿主套间。
struct EnvCleanupCtx {
  bool com_initialized = false;  // 仅当本 env 自己的 CoInitializeEx 成功（含 S_FALSE）时为 true
};
extern std::atomic<int> g_active_envs;    // 已执行 InitModule 且清理钩子尚未运行的 env 数
extern std::atomic<int> g_com_init_envs;  // 其中持有 COM 配对义务的 env 数（归零时 g_com_initialized 置 false）

// —— UIA 单例（InitModule 在 MTA 线程创建；访问一律经 AcquireUia/IsUiaReady，清理钩子释放） ——
extern std::mutex g_uia_mutex;
extern IUIAutomation* g_uia;

// —— DPI 感知启动态缓存（dpiAwarenessInfo 直返） ——
extern std::atomic<int> g_dpi_awareness;
extern std::atomic<bool> g_dpi_per_monitor_v2;
// 模式值（回官方，台账 116 第二块）：对应官方的全局整数（VA 0x1800c5f80，初值 0），只有 InitDpiAwareness 写一次。
// 0 = none；1 = thread（进程级没走通、线程级可用，ScopedDpiAwareness 要设）；2 = process。
inline constexpr int kDpiModeNone = 0;
inline constexpr int kDpiModeThread = 1;
inline constexpr int kDpiModeProcess = 2;
extern std::atomic<int> g_dpi_awareness_mode;

// —— 元素引用代次（ref 的 ":generation:<n>" 段） ——
extern std::atomic<int64_t> g_ref_generation;

// —— 前台焦点策略状态 ——
extern std::mutex g_focus_mutex;
extern bool g_prevent_activation;

// —— 活跃 HoldKey 登记（W11 清理钩子据此释放按住键；W15 升级为可取消的按住追踪） ——
extern std::mutex g_held_chords_mutex;
extern std::map<uint64_t, AxChord> g_held_chords;
extern std::atomic<uint64_t> g_held_chord_seq;

// —— 全局输入监控与写变更序号（W11/W15 防返工前移接口） ——
extern std::atomic<uint64_t> g_mutation_sequence;
extern std::atomic<uint64_t> g_external_input_sequence;
extern std::atomic<ULONG_PTR> g_extra_info_tag;
extern std::atomic<bool> g_hooks_installed;
extern std::atomic<uint64_t> g_input_counter_own;
extern std::atomic<uint64_t> g_input_counter_other_injected;
extern std::atomic<uint64_t> g_input_counter_unmarked;
extern std::atomic<uint64_t> g_input_counter_truncated_tag;

// 原子递增写变更序号并返回新值
uint64_t MarkMutation();

// 返回 producer_id（"<pid>:<进程创建 FILETIME>"，每次现算，没有模块级缓存）
std::string GetProducerId();

}  // namespace ax_win
