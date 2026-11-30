// 候选（manual-review/pending，作者级验收）：宠物停用态下设置页预览即可加载；启用后视频接管宠物窗口。
// 对齐 specs/desktop-pet-video-packs.md 验收矩阵的设置页预览半边（ui tests 的原生 E2E
// 补强）+ desktopPetVideoProtocol.ts 的协议服务判据（2026-11-25 修复）：
//   「已登记」是协议的唯一服务判据。预览链路（manageDesktopPets preview →
//   resolvePetConfiguration → noteDesktopPetVideoPackRoot）在整包校验通过后登记包根，
//   登记后即可服务，不依赖桌面宠物开关——桌面播放走同一条装配链路，全部登记只在
//   宠物控制器 dispose 时清空。2026-11-25 之前 handler 之上还有一道随宠物启停的门
//   （停用 → activate(null) 全 404）：宠物关闭时选角色看预览必然失败并显示不可用占位，
//   而精灵预览（内联数据）不受影响；同日还修复了剪辑 URL 形态（pack id 从 authority
//   移到路径首段——旧形态在 Chromium 里是 Invalid URL）。
// 场景：
//   PVP-01 宠物停用：preview RPC 返回 video 预览配置（登记发生），同一剪辑 URL 的
//          媒体探针 loaded（loadedmetadata + 真实帧尺寸）；宠物停用时窗口不创建。
//   PVP-02 宠物停用态下设置页预览是真实 <video>（无不可用占位）；经真实设置页开关
//          启用宠物（character 已是 custom:dayu）→ 视频配置接管宠物窗口并真实解码，
//          预览保持正常。
// 运行方式：
//   DRORA_E2E_MANUAL_REVIEW=1 pnpm --filter @drora/desktop test:e2e -- \
//     --spec './test/e2e/pets/desktop-pet-video/manual-review/pending/desktop-pet-video-preview.test.ts'
// 人工评审准入条件（转正前逐条确认）：
//   1) 在 Windows 分片真机跑通一次（完整套件是 run-windows-e2e-shards.mjs，本机不跑）；
//   2) dev 形态内置 dayu 包可达的依据成立（!app.isPackaged 时注入仓库资产根，同
//      selection-fallback 候选头注 2）；打包态 NC 排除 flag 的行为由
//      desktopPetDayuBundle.test.ts 的 staging 断言承担，本候选不重复验证；
//   3) 探针语义：主窗口 <video> 媒体加载与设置页预览走同一放行面（主窗口无 CSP 媒体
//      限制）；「可达」以 loadedmetadata + 真实帧尺寸为证，不读 HTTP 状态码（协议
//      handler 的状态语义由 desktopPetVideoProtocol.test.ts 的协议包含性用例承担）；
//   4) desktop-pet-* testid 是 packages/ui/src/settings/DesktopPetSettingsRow.tsx 的
//      UI 字面量（未登记进 @drora/shared/test-ids），实现改名需同步本候选；
//   5) 剪辑 URL 在真实 Chromium 中可构造、<video> 能解码出 alpha 的证据由 Electron
//      真机验证脚本承担（packages/desktop/scripts/desktop-pet-video-protocol-smoke.mjs），
//      本目录候选转正后在真机上再次覆盖。
import { DESKTOP_PET_CONTRACT } from "@drora/shared";
import { join } from "node:path";
import { clearAppData } from "#e2e/helpers/desktop-app";
import {
  backToWorkspaceIfSettingsOpen,
  callDesktopPetPreviewRpc,
  DAYU_IDLE_CLIP_URL,
  DESKTOP_PET_ENABLED_TEST_ID,
  DESKTOP_PET_PREVIEW_TEST_ID,
  DESKTOP_PET_PREVIEW_UNAVAILABLE_TEST_ID,
  ensureDesktopPetSettingsRowOpen,
  launchWithSettings,
  probeDesktopPetClipUrl,
  restoreWindow,
  switchToPetWindow,
  waitForPetWindowState,
} from "./desktop-pet-video.harness.js";

describe("桌宠视频包设置页预览与协议服务判据", () => {
  before(async () => {
    // 宠物停用 + 选择指向 dayu：启动时 refreshConfiguration 走停用分支、不创建窗口；
    // 预览登记不依赖开关。之后 PVP-02 只用真实设置页开关启用宠物，不写设置文件旁路。
    await launchWithSettings({
      desktopPetEnabled: false,
      desktopPetCharacter: DESKTOP_PET_CONTRACT.builtinVideoPackWireId,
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
    await browser.saveScreenshot(join(dir, `pet-video-preview-${name}.png`)).catch(() => {});
  });

  it("PVP-01: 宠物停用态下预览登记包根后剪辑即可加载", async function () {
    // 预览 RPC 与 DesktopPetSettingsRow 同一入口（manageDesktopPets preview）。
    const result = await callDesktopPetPreviewRpc(DESKTOP_PET_CONTRACT.builtinVideoPackWireId);
    expect(result.preview?.id).toBe(DESKTOP_PET_CONTRACT.builtinVideoPackWireId);
    expect(result.preview?.clips?.idle?.url).toBe(DAYU_IDLE_CLIP_URL);

    // 登记即服务、不依赖桌面宠物开关：同一 URL 的媒体探针拿到真实帧（loadedmetadata）。
    // 2026-11-25 之前此处断言的是 error（停用即全 404）。
    const probe = await probeDesktopPetClipUrl(DAYU_IDLE_CLIP_URL);
    expect(probe.startsWith("loaded:")).toBe(true);

    // 宠物停用时窗口不创建（负向控制）。
    const petHandle = await findPetWindowHandleQuietly();
    expect(petHandle).toBeNull();
  }).timeout(60000);

  it("PVP-02: 停用态预览为真实 <video>，启用后视频接管宠物窗口", async function () {
    await backToWorkspaceIfSettingsOpen();
    await ensureDesktopPetSettingsRowOpen();

    // 读取设置页预览状态：不可用占位是否出现、预览 <video> 是否拿到帧。
    const readPreviewState = async () =>
      await browser.execute(
        (placeholderId: string, previewId: string) => {
          const placeholder = document.querySelector(`[data-testid="${placeholderId}"]`);
          const previewVideo = document.querySelector(`[data-testid="${previewId}"] video`);
          return {
            placeholder: Boolean(placeholder),
            videoWidth: previewVideo instanceof HTMLVideoElement ? previewVideo.videoWidth : 0,
          };
        },
        DESKTOP_PET_PREVIEW_UNAVAILABLE_TEST_ID,
        DESKTOP_PET_PREVIEW_TEST_ID,
      );

    // 宠物关闭时预览同样是真实 <video>（占位不出现、帧宽 > 0）——与精灵预览一致，
    // 选角色不必先打开宠物。
    await browser.waitUntil(
      async () => {
        const state = await readPreviewState();
        return !state.placeholder && state.videoWidth > 0;
      },
      { timeout: 30000, timeoutMsg: "宠物停用时设置页预览没有显示真实 <video>" },
    );

    // 真实设置页开关启用宠物：updateSharedSettings → Main syncAppSettings → 控制器
    // refresh（desktopPetWindow.refreshConfiguration 装配 video 配置）。
    const enableSwitch = $(`[data-testid="${DESKTOP_PET_ENABLED_TEST_ID}"]`);
    expect(await enableSwitch.getAttribute("aria-checked")).toBe("false");
    await enableSwitch.click();
    await browser.waitUntil(
      async () => (await enableSwitch.getAttribute("aria-checked")) === "true",
      { timeout: 15000, timeoutMsg: "桌宠开关没有翻到启用态" },
    );

    // 视频配置接管宠物窗口并真实解码（窗口级证据）。
    const original = await switchToPetWindow();
    try {
      await waitForPetWindowState(
        "视频接管且首帧解码",
        (state) =>
          state.ready === "true" &&
          state.videos.some((video) => video.visible && video.videoWidth > 0),
        30000,
      );
    } finally {
      await restoreWindow(original);
    }

    // 启用后剪辑继续可达、预览保持正常。
    const probe = await probeDesktopPetClipUrl(DAYU_IDLE_CLIP_URL);
    expect(probe.startsWith("loaded:")).toBe(true);
    await browser.waitUntil(
      async () => {
        const state = await readPreviewState();
        return !state.placeholder && state.videoWidth > 0;
      },
      { timeout: 30000, timeoutMsg: "启用后设置页预览没有保持真实 <video>" },
    );
  }).timeout(120000);
});

/** 静默探测宠物窗口是否不存在；未找到时把上下文还原到入口句柄，不污染后续用例。 */
async function findPetWindowHandleQuietly(): Promise<string | null> {
  const original = await browser.getWindowHandle();
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const handles = await browser.getWindowHandles().catch(() => [] as string[]);
    for (const handle of handles) {
      await browser.switchToWindow(handle);
      const marker = await browser
        .execute(() => document.body?.getAttribute("data-pet-document") ?? null)
        .catch(() => null);
      if (marker === "pet") return handle;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  await browser.switchToWindow(original);
  return null;
}
