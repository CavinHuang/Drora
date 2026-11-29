// 候选（manual-review/pending，作者级验收）：宠物窗口隐藏暂停 / 显示恢复——真实渲染链路。
// 对齐 specs/desktop-pet-video-packs.md 验收矩阵第 8 行的 renderer/native E2E 半边：
//   hidden-window pause/resume, buffer swap without flash → player tests (renderer E2E
//   where feasible)。「buffer swap without flash」的双缓冲无闪帧语义由
//   desktopPetPlayerVideo.test.ts:242-281 的 player 单元测试承担，本候选只补真实
//   窗口 hide/show 链路（单元测试模拟 document.hidden，本候选验证 Electron
//   BrowserWindow.hide() → visibilitychange → setHidden 的完整传播）。
// 场景：
//   PVH-01 视频包选中并接管宠物窗口 → Main 隐藏窗口 → renderer document.hidden=true
//          且活动 <video> 暂停（currentTime 冻结）→ Main 显示窗口 → 恢复播放。
// 运行方式：
//   DRORA_E2E_MANUAL_REVIEW=1 pnpm --filter @drora/desktop test:e2e -- \
//     --spec './test/e2e/pets/desktop-pet-video/manual-review/pending/desktop-pet-video-hidden-window-pause.test.ts'
// 人工评审准入条件（转正前逐条确认）：
//   1) 在 Windows 分片真机跑通一次（完整套件是 run-windows-e2e-shards.mjs，本机不跑）；
//   2) 运行环境关闭 prefers-reduced-motion（候选内部自检，命中 reduce 时 skip 并留说明，
//      不把跳过当通过统计）；
//   3) Electron 对隐藏窗口的 renderer 会节流，但 CDP/WebDriver 命令仍可达——若目标平台
//      隐藏窗口后 execute 失败，属平台差异，需在评审记录中标注而不是放宽断言；
//   4) VP9 剪辑在目标 Electron Chromium 上可解码（loadedmetadata/videoWidth>0 已隐含
//      验证）；Windows 真机 VP9-alpha 合成仍按 spec 尾注待后续真机 pass。
import { DESKTOP_PET_CONTRACT } from "@drora/shared";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { clearAppData } from "#e2e/helpers/desktop-app";
import {
  activeVideo,
  collectPetWindowState,
  launchWithSettings,
  restoreWindow,
  setPetWindowVisible,
  switchToPetWindow,
  visibleVideos,
  waitForPetWindowState,
} from "./desktop-pet-video.harness.js";

/** 活动 <video> 的 currentTime（调用方已停在宠物窗口上下文）。 */
async function activeCurrentTime(): Promise<number> {
  const state = await collectPetWindowState();
  const active = activeVideo(state);
  if (!active) throw new Error("没有可见的活动视频元素");
  return active.currentTime;
}

describe("桌宠视频包窗口隐藏暂停/恢复", () => {
  before(async () => {
    await launchWithSettings({
      desktopPetEnabled: true,
      desktopPetCharacter: DESKTOP_PET_CONTRACT.builtinVideoPackWireId,
    });
  });

  after(async () => {
    await clearAppData();
  });

  afterEach(async function () {
    // 失败时尽力把窗口恢复可见，避免下一个 case 继承隐藏态；截图留证据。
    await setPetWindowVisible(true).catch(() => {});
    const dir = process.env.DRORA_E2E_ARTIFACT_DIR;
    if (this.currentTest?.state !== "failed" || !dir) return;
    const name = this.currentTest.title.replace(/\W+/gu, "-").slice(0, 48);
    await browser.saveScreenshot(join(dir, `pet-video-pause-${name}.png`)).catch(() => {});
  });

  it("PVH-01: 窗口 hide 暂停视频播放、show 恢复播放", async function () {
    const original = await switchToPetWindow();
    try {
      const playing = await waitForPetWindowState(
        "视频接管且首帧解码",
        (state) => {
          const active = activeVideo(state);
          return (
            state.ready === "true" &&
            visibleVideos(state) === 1 &&
            active !== null &&
            active.videoWidth > 0
          );
        },
        30000,
      );
      // 控件/驱动差异导致 reduce 时视频只渲染静态首帧，pause/resume 语义无从谈起。
      if (playing.reducedMotion) {
        console.info(
          "[pet-video-pause] 运行环境开启 prefers-reduced-motion，PVH-01 跳过（该环境预期静态首帧）",
        );
        this.skip();
      }
      // 播放中：currentTime 推进（排除 loadedmetadata 后静止的假阳性）。
      const beforePlay = await activeCurrentTime();
      await delay(600);
      expect(await activeCurrentTime()).toBeGreaterThan(beforePlay);

      // Main 真实 hide() → visibilitychange → desktopPetPlayer.setHidden(true) → element.pause()。
      await setPetWindowVisible(false);
      await waitForPetWindowState("隐藏后 renderer 进入 hidden", (state) => state.hidden, 10000);
      await waitForPetWindowState(
        "隐藏后活动视频暂停",
        (state) => {
          const active = activeVideo(state);
          return visibleVideos(state) === 1 && active !== null && active.paused;
        },
        10000,
      );
      const frozen = await activeCurrentTime();
      await delay(600);
      expect(await activeCurrentTime()).toBe(frozen);

      // showInactive() → visibilitychange → setHidden(false) → element.play()。
      await setPetWindowVisible(true);
      await waitForPetWindowState(
        "显示后恢复播放",
        (state) => {
          const active = activeVideo(state);
          return !state.hidden && visibleVideos(state) === 1 && active !== null && !active.paused;
        },
        10000,
      );
      const beforeResume = await activeCurrentTime();
      await delay(600);
      expect(await activeCurrentTime()).toBeGreaterThan(beforeResume);
    } finally {
      await restoreWindow(original);
    }
  }).timeout(120000);
});
