{
  "variables": {
    "win_sdk%": "C:/Program Files (x86)/Windows Kits/10/Include/10.0.26100.0"
  },
  "targets": [
    {
      "target_name": "ax_native_win",
      # 修复原因（2026-12-12，台账 116／S2a，win 规格 §17.1；用户裁定 D-04 回官方）：官方 4.2.0 两件的导出目录
      # 内部名都是 ax_native.node、PDB 名都是 ax_native.pdb——官方的链接产物名是 ax_native。目标名保留 ax_native_win
      # （它只决定 .vcxproj 的文件名与中间目录，不进二进制），用 gyp 的 product_name 改 MSBuild 的 TargetName，
      # 链接产物名、导出目录内部名与 PDB 名随它。归档与兼容副本的文件名仍是 ax_native_win.node（build-rebuilt.mjs）。
      "product_name": "ax_native",
      "sources": [
        "src/win/ax_win_state.cc",
        "src/win/guids_win.cc",
        "src/win/ax_win_module.cc",
        "src/win/ax_win_uia.cc",
        "src/win/screen_capture_win.cc",
        "src/win/surface_menu_win.cc",
        "src/win/input_hook_win.cc",
        "src/win/clipboard_win.cc",
        "src/win/ghost_cursor_win.cc",
        "src/win/app_launch_win.cc"
      ],
      "include_dirs": [
        "node_modules/node-addon-api",
        "src/win",
        "<(win_sdk)/cppwinrt",
        "<(win_sdk)/um",
        "<(win_sdk)/shared"
      ],
      "defines": [
        "NAPI_DISABLE_CPP_EXCEPTIONS",
        # 修复原因（2026-12-12，台账 116／S2a，win 规格 §17.1；用户裁定 D-04 回官方）：官方 4.2.0 两件的
        # node_api_module_get_api_version_v1 都返回 7；Windows 源码没有用到 N-API 8／9 才声明的接口，回 7 不丢功能。
        "NAPI_VERSION=7",
        # 回官方（2026-12-13，台账 116 第二块／S2a，win 规格 §17.2.5 的 D2；用户裁定 D-10 回官方）：
        # 官方 4.2.0 的延迟加载钩子（0x180001a20）用的是 GetModuleHandleW＋L"libnode.dll"，说明官方编译
        # 这个目标时定义了 UNICODE；我方没有定义，node-gyp 自带的 win_delay_load_hook.cc 里的
        # GetModuleHandle(TEXT("libnode.dll")) 因此落成 GetModuleHandleA，成了官方没有的导入。
        # 我方自己的 Windows 源码都是显式的 W／A 后缀，不受这两个宏影响（以现编件的导入表为准）。
        "UNICODE",
        "_UNICODE"
      ],
      "msvs_settings": {
        "VCCLCompilerTool": {
          "ExceptionHandling": 1,
          # 修复（W10，CI run 46739641966 x64 轨实证 22 条 D9025）：Electron 44.7.0 的
          # common.gypi 已在 target_defaults 给出 WarningLevel=3（/W3）与 AdditionalOptions
          # 里的 -std:c++20。此前把 /W4、/std:c++17 追加进 AdditionalOptions 会排在其后形成
          # 「overriding '/W3' with '/W4'」「overriding '/std:c++20' with '/std:c++17'」。
          # 改用同名字段覆盖（WarningLevel / LanguageStandard 为 MSBuild 属性，先于
          # AdditionalOptions 下发且只出现一次），并用 gyp 排除表摘掉继承的 -std:c++20；
          # 规格 §2 要求 C++17，语言标准本身不变。
          "WarningLevel": "4",
          "LanguageStandard": "stdcpp17",
          "AdditionalOptions": [
            "/utf-8",
            "/permissive-"
          ],
          "AdditionalOptions!": [
            "-std:c++20"
          ]
        }
      },
      "conditions": [
        [
          "OS=='win'",
          {
            "msvs_settings": {
              "VCLinkerTool": {
                "AdditionalDependencies": [
                  "user32.lib",
                  "gdi32.lib",
                  "dwmapi.lib",
                  "advapi32.lib",
                  "shell32.lib",
                  "ole32.lib",
                  "oleaut32.lib",
                  "version.lib",
                  "d3d11.lib",
                  "windowscodecs.lib",
                  "runtimeobject.lib",
                  "uiautomationcore.lib",
                  "uuid.lib"
                ]
              }
            }
          }
        ]
      ]
    },
    {
      "target_name": "ax_native_mac_waitstate_arc",
      "type": "static_library",
      "sources": [
        "src/ax_native_mac_waitstate_arc.mm"
      ],
      "include_dirs": [
        "../../../../node_modules/node-addon-api"
      ],
      "defines": [
        "NAPI_DISABLE_CPP_EXCEPTIONS",
        "NAPI_VERSION=9"
      ],
      "conditions": [
        [
          "OS=='mac'",
          {
            "xcode_settings": {
              "OTHER_CFLAGS": [
                "-U__cpp_exceptions",
                "-Wno-builtin-macro-redefined",
                "-isysroot",
                "<!(S=/Applications/Xcode.app/Contents/Developer/Platforms/MacOSX.platform/Developer/SDKs/MacOSX26.2.sdk; if [ -d \"$S\" ]; then echo \"$S\"; else echo \"FATAL: batch20 SDK pin: MacOSX26.2.sdk missing at $S (no silent fallback; install Xcode 26.2 SDK or revert the pin per batches/batches/sdk262-pin-batch20.py-batch19.md)\" >&2; exit 2; fi)",
                "-fobjc-arc"
              ],
              "CLANG_CXX_LANGUAGE_STANDARD": "c++17",
              "GCC_ENABLE_CPP_EXCEPTIONS": "YES",
              "MACOSX_DEPLOYMENT_TARGET": "11.0"
            }
          }
        ]
      ]
    },
    {
      "target_name": "ax_native_mac_weme_arc",
      "type": "static_library",
      "sources": [
        "src/ax_native_mac_weme_arc.mm"
      ],
      "include_dirs": [
        "../../../../node_modules/node-addon-api"
      ],
      "defines": [
        "NAPI_DISABLE_CPP_EXCEPTIONS",
        "NAPI_VERSION=9"
      ],
      "conditions": [
        [
          "OS=='mac'",
          {
            "xcode_settings": {
              "OTHER_CFLAGS": [
                "-U__cpp_exceptions",
                "-Wno-builtin-macro-redefined",
                "-isysroot",
                "<!(S=/Applications/Xcode.app/Contents/Developer/Platforms/MacOSX.platform/Developer/SDKs/MacOSX26.2.sdk; if [ -d \"$S\" ]; then echo \"$S\"; else echo \"FATAL: batch20 SDK pin: MacOSX26.2.sdk missing at $S (no silent fallback; install Xcode 26.2 SDK or revert the pin per batches/batches/sdk262-pin-batch20.py-batch19.md)\" >&2; exit 2; fi)",
                "-fobjc-arc"
              ],
              "CLANG_CXX_LANGUAGE_STANDARD": "c++17",
              "GCC_ENABLE_CPP_EXCEPTIONS": "YES",
              "MACOSX_DEPLOYMENT_TARGET": "11.0"
            }
          }
        ]
      ]
    },
    {
      "target_name": "ax_native_mac_rebuilt",
      "dependencies": [
        "ax_native_mac_waitstate_arc",
        "ax_native_mac_weme_arc"
      ],
      "sources": [
        "src/ax_macos.mm",
        "src/background_input_macos.mm",
        "src/ghost_cursor.mm",
        "src/pip_window.mm"
      ],
      "include_dirs": [
        "../../../../node_modules/node-addon-api"
      ],
      "defines": [
        "NAPI_DISABLE_CPP_EXCEPTIONS",
        "NAPI_VERSION=9"
      ],
      "conditions": [
        [
          "OS=='mac'",
          {
            "xcode_settings": {
              "OTHER_CFLAGS": [
                "-U__cpp_exceptions",
                "-Wno-builtin-macro-redefined",
                "-isysroot",
                "<!(S=/Applications/Xcode.app/Contents/Developer/Platforms/MacOSX.platform/Developer/SDKs/MacOSX26.2.sdk; if [ -d \"$S\" ]; then echo \"$S\"; else echo \"FATAL: batch20 SDK pin: MacOSX26.2.sdk missing at $S (no silent fallback; install Xcode 26.2 SDK or revert the pin per batches/batches/sdk262-pin-batch20.py-batch19.md)\" >&2; exit 2; fi)",
                "-fobjc-arc"
              ],
              "CLANG_CXX_LANGUAGE_STANDARD": "c++17",
              "GCC_ENABLE_CPP_EXCEPTIONS": "YES",
              "MACOSX_DEPLOYMENT_TARGET": "11.0",
              "OTHER_LDFLAGS": [
                "-isysroot",
                "<!(S=/Applications/Xcode.app/Contents/Developer/Platforms/MacOSX.platform/Developer/SDKs/MacOSX26.2.sdk; if [ -d \"$S\" ]; then echo \"$S\"; else echo \"FATAL: batch20 SDK pin: MacOSX26.2.sdk missing at $S (no silent fallback; install Xcode 26.2 SDK or revert the pin per batches/batches/sdk262-pin-batch20.py-batch19.md)\" >&2; exit 2; fi)",
                "-framework",
                "AppKit",
                "-framework",
                "ApplicationServices",
                "-framework",
                "CoreGraphics",
                "-framework",
                "ScreenCaptureKit",
                "-framework",
                "CoreMedia",
                "-framework",
                "CoreVideo",
                "-Wl,-unexported_symbol,__ZNSt3__112__hash_tableIiNS_4hashIiEENS_8equal_toIiEENS_9allocatorIiEEE25__emplace_unique_key_argsIiJiEEENS_4pairINS_15__hash_iteratorIPNS_11__hash_nodeIiPvEEEEbEERKT_DpOT0_",
                "-Wl,-unexported_symbol,__ZNSt3__112basic_stringIDsNS_11char_traitsIDsEENS_9allocatorIDsEEE25__init_copy_ctor_externalEPKDsm",
                "-Wl,-unexported_symbol,__ZNSt3__112basic_stringIDsNS_11char_traitsIDsEENS_9allocatorIDsEEE6appendEmDs",
                "-Wl,-unexported_symbol,__ZNSt3__112basic_stringIDsNS_11char_traitsIDsEENS_9allocatorIDsEEE9push_backEDs",
                "-Wl,-unexported_symbol,__ZNK4Napi6Object3SetIbEEbPKcRKT_",
                "-Wl,-unexported_symbol,__ZNK4Napi6Object3SetIiEEbPKcRKT_",
                "-Wl,-unexported_symbol,__ZNK4Napi6Object3SetIjEEbPKcRKT_",
                "-Wl,-unexported_symbol,__ZNK4Napi6Object3SetIdEEbPKcRKT_",
                "-Wl,-unexported_symbol,__ZNK4Napi6Object3SetIPKcEEbS3_RKT_",
                "-Wl,-unexported_symbol,__ZNK4Napi6Object3SetIA9_cEEbPKcRKT_",
                "-Wl,-unexported_symbol,__ZNK4Napi6Object3SetIA10_cEEbPKcRKT_",
                "-Wl,-unexported_symbol,__ZNK4Napi6Object3SetIA12_cEEbPKcRKT_",
                "-Wl,-unexported_symbol,__ZNK4Napi6Object3SetIA15_cEEbPKcRKT_",
                "-Wl,-unexported_symbol,__ZNK4Napi6Object3SetIA16_cEEbPKcRKT_",
                "-Wl,-unexported_symbol,__ZNK4Napi6Object3SetIA18_cEEbPKcRKT_",
                "-Wl,-unexported_symbol,__ZNK4Napi6Object3SetIA19_cEEbPKcRKT_",
                "-Wl,-unexported_symbol,__ZNK4Napi6Object3SetIA20_cEEbPKcRKT_",
                "-Wl,-unexported_symbol,__ZNK4Napi6Object3SetIA25_cEEbPKcRKT_",
                "-Wl,-unexported_symbol,__ZNK4Napi6Object3SetIS0_EEbPKcRKT_",
                "-Wl,-unexported_symbol,__ZNK4Napi6Object3SetIS0_EEbjRKT_",
                "-Wl,-unexported_symbol,__ZNSt3__112__hash_tableINS_17__hash_value_typeIiNS_6vectorINS_12basic_stringIcNS_11char_traitsIcEENS_9allocatorIcEEEENS6_IS8_EEEEEENS_22__unordered_map_hasherIiSB_NS_4hashIiEENS_8equal_toIiEELb1EEENS_21__unordered_map_equalIiSB_SG_SE_Lb1EEENS6_ISB_EEE25__emplace_unique_key_argsIiJRKNS_21piecewise_construct_tENS_5tupleIJRKiEEENSQ_IJEEEEEENS_4pairINS_15__hash_iteratorIPNS_11__hash_nodeISB_PvEEEEbEERKT_DpOT0_",
                "-Wl,-unexported_symbol,__ZNSt3__112__hash_tableINS_17__hash_value_typeIiNS_6vectorINS_12basic_stringIcNS_11char_traitsIcEENS_9allocatorIcEEEENS6_IS8_EEEEEENS_22__unordered_map_hasherIiSB_NS_4hashIiEENS_8equal_toIiEELb1EEENS_21__unordered_map_equalIiSB_SG_SE_Lb1EEENS6_ISB_EEE11__do_rehashILb1EEEvm",
                "-Wl,-unexported_symbol,__ZNSt3__112__hash_tableINS_17__hash_value_typeItNS_4pairItbEEEENS_22__unordered_map_hasherItS4_NS_4hashItEENS_8equal_toItEELb1EEENS_21__unordered_map_equalItS4_S9_S7_Lb1EEENS_9allocatorIS4_EEE25__emplace_unique_key_argsItJRKNS_21piecewise_construct_tENS_5tupleIJRKtEEENSK_IJEEEEEENS2_INS_15__hash_iteratorIPNS_11__hash_nodeIS4_PvEEEEbEERKT_DpOT0_",
                "-Wl,-unexported_symbol,__ZNSt3__112__hash_tableINS_17__hash_value_typeINS_12basic_stringIcNS_11char_traitsIcEENS_9allocatorIcEEEEtEENS_22__unordered_map_hasherIS7_S8_NS_4hashIS7_EENS_8equal_toIS7_EELb1EEENS_21__unordered_map_equalIS7_S8_SD_SB_Lb1EEENS5_IS8_EEE25__emplace_unique_key_argsIS7_JRKNS_4pairIKS7_tEEEEENSK_INS_15__hash_iteratorIPNS_11__hash_nodeIS8_PvEEEEbEERKT_DpOT0_",
                "-Wl,-unexported_symbol,__ZNSt3__112__hash_tableINS_17__hash_value_typeINS_12basic_stringIcNS_11char_traitsIcEENS_9allocatorIcEEEEtEENS_22__unordered_map_hasherIS7_S8_NS_4hashIS7_EENS_8equal_toIS7_EELb1EEENS_21__unordered_map_equalIS7_S8_SD_SB_Lb1EEENS5_IS8_EEE11__do_rehashILb1EEEvm",
                "-Wl,-unexported_symbol,__ZNKSt3__112__hash_tableINS_17__hash_value_typeINS_12basic_stringIcNS_11char_traitsIcEENS_9allocatorIcEEEEtEENS_22__unordered_map_hasherIS7_S8_NS_4hashIS7_EENS_8equal_toIS7_EELb1EEENS_21__unordered_map_equalIS7_S8_SD_SB_Lb1EEENS5_IS8_EEE4findIS7_EENS_21__hash_const_iteratorIPNS_11__hash_nodeIS8_PvEEEERKT_",
                "-Wl,-unexported_symbol,__ZNSt3__112__hash_tableINS_12basic_stringIcNS_11char_traitsIcEENS_9allocatorIcEEEENS_4hashIS6_EENS_8equal_toIS6_EENS4_IS6_EEE4findIS6_EENS_15__hash_iteratorIPNS_11__hash_nodeIS6_PvEEEERKT_",
                "-Wl,-unexported_symbol,__ZNSt3__112__hash_tableINS_12basic_stringIcNS_11char_traitsIcEENS_9allocatorIcEEEENS_4hashIS6_EENS_8equal_toIS6_EENS4_IS6_EEE25__emplace_unique_key_argsIS6_JRKS6_EEENS_4pairINS_15__hash_iteratorIPNS_11__hash_nodeIS6_PvEEEEbEERKT_DpOT0_",
                "-Wl,-unexported_symbol,__ZNSt3__112__hash_tableINS_12basic_stringIcNS_11char_traitsIcEENS_9allocatorIcEEEENS_4hashIS6_EENS_8equal_toIS6_EENS4_IS6_EEE11__do_rehashILb1EEEvm",
                "-Wl,-unexported_symbol,__ZN4Napi7details9vf_numberIdE4FromEP10napi_env__d",
                "-Wl,-unexported_symbol,__ZN4Napi7details9vf_numberIiE4FromEP10napi_env__i",
                "-Wl,-unexported_symbol,__ZN4Napi7details9vf_numberIjE4FromEP10napi_env__j",
                "-Wl,-unexported_symbol,__ZN4Napi7details9vf_numberIhE4FromEP10napi_env__h",
                "-Wl,-unexported_symbol,__ZNK4Napi6Object3SetINSt3__112basic_stringIcNS2_11char_traitsIcEENS2_9allocatorIcEEEEEEbPKcRKT_",
                "-Wl,-unexported_symbol,__ZNK4Napi5Value8IsNumberEv",
                "-Wl,-unexported_symbol,__ZN4Napi7details14vf_utf8_string4FromEP10napi_env__RKNSt3__112basic_stringIcNS4_11char_traitsIcEENS4_9allocatorIcEEEE",
                "-Wl,-unexported_symbol,__ZN4Napi6String3NewEP10napi_env__RKNSt3__112basic_stringIcNS3_11char_traitsIcEENS3_9allocatorIcEEEE",
                "-Wl,-unexported_symbol,__ZN4Napi7details9vf_numberIbE4FromEP10napi_env__b",
                "-Wl,-unexported_symbol,__ZNK4Napi5Value8IsStringEv",
                "-Wl,-unexported_symbol,__ZN4Napi5Error3NewEP10napi_env__RKNSt3__112basic_stringIcNS3_11char_traitsIcEENS3_9allocatorIcEEEE",
                "-Wl,-unexported_symbol,__ZNK4Napi5Value11IsUndefinedEv",
                "-Wl,-unexported_symbol,__ZNK4Napi5Value6IsNullEv",
                "-Wl,-unexported_symbol,__ZNK4Napi5Value9IsBooleanEv",
                "-Wl,-unexported_symbol,__ZNK4Napi5Value8IsObjectEv",
                "-Wl,-unexported_symbol,__ZNK4Napi6String10Utf16ValueEv",
                "-Wl,-unexported_symbol,__ZNSt3__16vectorINS_5tupleIJjjjiNS_12basic_stringIcNS_11char_traitsIcEENS_9allocatorIcEEEEbS7_bbbEEENS5_IS8_EEE12emplace_backIJjjjiS7_bS7_bbbEEERS8_DpOT_"
              ]
            }
          }
        ]
      ]
    }
  ]
}
