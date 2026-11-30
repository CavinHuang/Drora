// 候选（manual-review/pending，作者级验收）：桌宠视频包选择回落——控制器级行为。
// 对齐 specs/desktop-pet-video-packs.md 验收矩阵第 13 行：
//   selection fallback to Violet for unknown/broken video pack → Required: controller E2E
// 场景：
//   PVF-01 启动设置指向不可达的 custom:* 视频包选择 → Main 控制器装配回落 Violet 精灵包，
//          宠物窗口保持可用，设置页选择框把缺失条目渲染为不可用占位（radio 不说谎）。
//   PVF-02 通过真实设置页选择可达的内置视频包 custom:dayu → 控制器装配 video 配置
//          （PetVideoConfiguration）接管宠物窗口，包根已登记、剪辑探针拿到真实帧。
// 运行方式：
//   DRORA_E2E_MANUAL_REVIEW=1 pnpm --filter @drora/desktop test:e2e -- \
//     --spec './test/e2e/pets/desktop-pet-video/manual-review/pending/desktop-pet-video-selection-fallback.test.ts'
// 人工评审准入条件（转正前逐条确认）：
//   1) 在 Windows 分片真机跑通一次（本机为作者级，完整套件是 run-windows-e2e-shards.mjs）；
//   2) dev 形态内置 dayu 包可达的依据成立：desktopPet.ts 扩展在 !app.isPackaged 时把
//      appPath/assets/desktop-pets-video 注入 builtinVideoPacksRoot，E2E 跑的是
//      node_modules Electron 直启（isPackaged=false），资产随仓库存在；打包态
//      （isPackaged=true）不可达分支由单元测试覆盖，本候选不重复验证排除 flag；
//   3) PVF-01 断言的 data-pet-id="violet" 是精灵分支独有标记（desktopPetPlayer.ts
//      sprite configure 写入、video 分支不写），如实现改动需同步更新标记；
//   4) 失败截图进入 DRORA_E2E_ARTIFACT_DIR（未设置时跳过截图）。
import { DESKTOP_PET_CONTRACT, DESKTOP_PET_BUILTINS } from "@drora/shared";
import { join } from "node:path";
import { clearAppData } from "#e2e/helpers/desktop-app";
import {
  activeVideo,
  backToWorkspaceIfSettingsOpen,
  DAYU_IDLE_CLIP_URL,
  DESKTOP_PET_CHARACTER_TEST_ID,
  ensureDesktopPetSettingsRowOpen,
  launchWithSettings,
  probeDesktopPetClipUrl,
  restoreWindow,
  selectDesktopPetCharacterByLabel,
  switchToPetWindow,
  visibleVideos,
  waitForPetWindowState,
} from "./desktop-pet-video.harness.js";

/** 启动期指向一个不存在的自定义包：load 返回 null → resolvePetConfiguration 回落 Violet。 */
const MISSING_CHARACTER = "custom:e2e-missing-video-pack";
const VIOLET_ID = DESKTOP_PET_BUILTINS[0].id;
/** en-US 下 dayu 条目的可见文本（DesktopPetSettingsRow：locale.startsWith("zh") ? nameZh : nameEn）。 */
const DAYU_LABEL_EN = "Dayu";

describe("桌宠视频包选择回落（控制器级）", () => {
  before(async () => {
    await launchWithSettings({
      desktopPetEnabled: true,
      desktopPetCharacter: MISSING_CHARACTER,
    });
  });

  after(async () => {
    await clearAppData();
  });

  afterEach(async function () {
    if (this.currentTest?.state !== "failed") return;
    const dir = process.env.DRORA_E2E_ARTIFACT_DIR;
    if (!dir) return;
    const name = this.currentTest.title.replace(/\W+/gu, "-").slice(0, 48);
    await browser.saveScreenshot(join(dir, `pet-video-fallback-${name}.png`)).catch(() => {});
  });

  it("PVF-01: 选中包缺失时控制器回落 Violet 精灵包，设置页把缺失条目渲染为不可用", async function () {
    const original = await switchToPetWindow();
    try {
      // petId 只有精灵 configure 写入；video 元素在精灵模式下被 videoRenderer.reset() 全部隐藏。
      await waitForPetWindowState(
        "Violet 精灵接管",
        (state) =>
          state.ready === "true" && state.petId === VIOLET_ID && visibleVideos(state) === 0,
        30000,
      );
    } finally {
      await restoreWindow(original);
    }
    // 设置页同款语义：catalog 里没有该选择 → 缺失分支渲染 disabled「Pet unavailable」。
    await ensureDesktopPetSettingsRowOpen();
    const triggerText = await $(`[data-testid="${DESKTOP_PET_CHARACTER_TEST_ID}"]`).getText();
    expect(triggerText).toContain("Pet unavailable");
  }).timeout(120000);

  it("PVF-02: 选择内置 dayu 后控制器装配 video 配置并真实解码", async function () {
    await backToWorkspaceIfSettingsOpen();
    await ensureDesktopPetSettingsRowOpen();
    await selectDesktopPetCharacterByLabel(DAYU_LABEL_EN);
    const original = await switchToPetWindow();
    try {
      await waitForPetWindowState(
        "视频配置接管",
        (state) => {
          const active = activeVideo(state);
          return (
            state.ready === "true" &&
            visibleVideos(state) === 1 &&
            active !== null &&
            active.videoWidth > 0 &&
            active.src.startsWith(`${DESKTOP_PET_CONTRACT.scheme}://`)
          );
        },
        30000,
      );
    } finally {
      await restoreWindow(original);
    }
    // 装配 video 配置时包根已通过整包校验并登记（登记即服务），探针拿到真实帧。
    const probe = await probeDesktopPetClipUrl(DAYU_IDLE_CLIP_URL);
    expect(probe.startsWith("loaded:")).toBe(true);
  }).timeout(120000);
});
