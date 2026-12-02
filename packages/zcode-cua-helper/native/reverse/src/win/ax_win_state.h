// ax_win_state.h —— Windows CUA 原生插件全局唯一状态声明
//
// 工程铁律：严禁在任何头文件定义 mutable static 全局变量，所有跨 TU 状态
// 唯一定义在 ax_win_state.cc，本头仅作 extern 声明与访问器接口。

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
#include <deque>
#include <mutex>
#include <string>
#include <utility>

namespace ax_win {

// —— 启动态、套间、权限与生命周期状态（W10 底座 + W11 完整接入） ——
extern std::atomic<bool> g_startup_ok;
extern std::atomic<bool> g_com_initialized;
extern std::atomic<bool> g_shutting_down;
extern std::atomic<DWORD> g_self_integrity_rid;
extern std::mutex g_startup_error_mutex;
extern std::wstring g_startup_error;

// —— DPI 感知启动态缓存 ——
extern std::atomic<int> g_dpi_awareness;
extern std::atomic<bool> g_dpi_per_monitor_v2;
extern std::atomic<const char*> g_dpi_awareness_scope;

// —— UIA 单例与元素注册表状态 ——
extern IUIAutomation* g_uia;
extern std::once_flag g_uia_once;
extern std::mutex g_element_map_mutex;
extern std::deque<std::pair<std::string, IUIAutomationElement*>> g_element_map;
extern std::atomic<int64_t> g_ref_generation;

// —— 前台焦点策略状态 ——
extern std::mutex g_focus_mutex;
extern bool g_prevent_activation;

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

// 返回模块级唯一 producer_id（"<pid>:<FILETIME>"）
std::string GetProducerId();

}  // namespace ax_win
