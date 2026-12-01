// guids_win.cc —— 全工程唯一允许 #include <initguid.h> 的翻译单元
//
// 原因与依据：将 Shell / PropKey / WIC / UIA 所需的 DEFINE_GUID / DEFINE_PROPERTYKEY
// 物化集中于单一 TU（配合 binding.gyp 链接静态 uuid.lib），彻底消除多 TU 重复包含
// <initguid.h> 导致的 LNK2005 符号重定义。

#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif

#include <windows.h>
#include <objbase.h>
#include <initguid.h>

#include <propkey.h>
#include <shlguid.h>
#include <shobjidl_core.h>
#include <wincodec.h>
#include <uiautomation.h>
