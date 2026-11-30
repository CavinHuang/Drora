# Desktop Pet Video Packs — Manual Review E2E Candidates

`manual-review/pending/` 保存尚未完成人工评审/真机确认的桌宠视频包 E2E 候选
（specs/desktop-pet-video-packs.md 验收矩阵的 native E2E 面）。权威 spec：
`specs/desktop-pet-video-packs.md`；pets 域既有 playwright 形态候选在
`test/e2e/pets/manual-review/pending/`（codex-pet-parity / production-pet，不经
typecheck:e2e）。本目录候选一律 wdio `.test.ts` 形态：

- 进 `tsconfig.e2e.json` include（`test/e2e` 整目录），受 `pnpm --filter @drora/desktop typecheck:e2e` 约束；
- 由 `MANUAL_REVIEW_SPEC_GLOB`（`./test/e2e/**/manual-review/**/*.test.ts`）发现，
  `wdio.conf.ts` 按路径自动置 `DRORA_E2E_MANUAL_REVIEW=1`，无需额外清单登记；
- 正式集合展开时被 `e2e-formal-spec-selection.mjs` 硬排除，不会混入 Windows 分片。

## 候选清单

| 文件                                            | 矩阵行（specs/desktop-pet-video-packs.md §Acceptance and evidence matrix）           | 场景                                                                                                                                                                                                                                                             |
| ----------------------------------------------- | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `desktop-pet-video-selection-fallback.test.ts`  | 第 13 行 selection fallback to Violet for unknown/broken video pack → controller E2E | PVF-01 选中缺失 `custom:*` 包回落 Violet 精灵（`data-pet-id="violet"` 且无可见视频）＋设置页缺失条目渲染为不可用；PVF-02 选择内置 `custom:dayu` → 控制器装配 video 配置接管窗口，包根已登记、剪辑探针拿到真实帧（loaded）                                        |
| `desktop-pet-video-hidden-window-pause.test.ts` | 第 8 行 hidden-window pause/resume（renderer E2E 半边）                              | PVH-01 真实 `BrowserWindow.hide()` → renderer `document.hidden=true` + 活动 `<video>` 暂停冻结 → `showInactive()` → 恢复播放；reduced-motion 环境自检 skip                                                                                                       |
| `desktop-pet-video-preview.test.ts`             | 第 11 行 settings preview（原生 E2E 半边）＋ 协议服务判据（登记即服务）              | PVP-01 宠物停用态 preview RPC 登记（返回 video 预览配置）且剪辑探针 loaded（不依赖开关；宠物窗口不存在）；PVP-02 停用态设置页预览即真实 `<video>`（无 `desktop-pet-preview-unavailable` 占位）→ 真实开关启用 → 控制器装配、视频接管宠物窗口 → 探针与预览保持正常 |

## 运行方式（单条候选）

```bash
DRORA_E2E_MANUAL_REVIEW=1 pnpm --filter @drora/desktop test:e2e -- \
  --spec './test/e2e/pets/desktop-pet-video/manual-review/pending/<case>.test.ts'
```

完整套件是 Windows 分片（`scripts/run-windows-e2e-shards.mjs`）；候选不进正式集合，
不做本机分片运行。转正流程见 `.agents/skills/e2e-case-lifecycle/SKILL.md`
（`e2e:promote` dry-run → `--apply`）。

## 共享夹具

`desktop-pet-video.harness.ts` 承载宠物窗口寻址（`body[data-pet-document="pet"]`）、
窗口状态快照（`data-ready` / `data-pet-id` / 双缓冲 `<video>` 可见性与播放状态）、
Main 侧 hide/show 驱动、`drora-pet://` 媒体探针（与设置页预览同一放行面）、
preview RPC 调用与设置页导航。剪辑 URL 用生产同款
`buildDesktopPetVideoClipUrl`（`#src/desktop-pet-video/...`）构造，不手写编码形态。

## 人工评审准入条件（汇总；各 spec 头注有逐条版本）

1. 每条候选在 Windows 分片真机跑通一次；spec 尾注要求的 Windows VP9-alpha 真机
   合成 pass 仍按 spec 预期另行补证，本目录候选不替代它。
2. 内置 dayu 可达性依据：E2E 以 node_modules Electron 直启生产构建
   （`app.isPackaged=false`），desktopPet 扩展注入仓库
   `assets/desktop-pets-video` 为 `builtinVideoPacksRoot`；打包态与 NC 排除 flag
   行为由 `desktopPetDayuBundle.test.ts` staging 断言承担。
3. 断言锚点若随实现演进（如 `data-pet-id` 仅精灵分支写入、`desktop-pet-*` testid
   字面量），需同步更新本目录。
4. reduced-motion 环境下 hidden-window-pause 会 skip——skip 不计入通过统计。
