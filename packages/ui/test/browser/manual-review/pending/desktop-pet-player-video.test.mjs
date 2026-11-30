import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createServer } from "vite";
import { chromium } from "playwright-core";

// 视频动画包播放器浏览器验收（specs/desktop-pet-video-packs.md Acceptance 矩阵：
// loop-until/once-then-fallback 与 reduced motion 的 renderer 浏览器形态 + 双缓冲
// <video> 挂载）。夹具（同名 .fixture.ts）stub 双缓冲剪辑元素——不发生真实解码；
// reduced-motion 切换由 page.emulateMedia 驱动真实 matchMedia change 事件。
//
// 运行（.test.mjs 不在任何 CI 清单内，作者级验收，pending 生命周期起步）：
//   CHROME_EXECUTABLE_PATH=<chrome> volta run --node 24.14.0 -- node --test \
//     packages/ui/test/browser/manual-review/pending/desktop-pet-player-video.test.mjs
test("desktop pet player video lifecycle", { timeout: 120000 }, async () => {
  const root = fileURLToPath(new URL("../../../../../../", import.meta.url));
  const entry =
    "/packages/ui/test/browser/manual-review/pending/desktop-pet-player-video.fixture.ts";
  const artifacts = join(root, "packages/desktop/.e2e-artifacts/desktop-pet-player-video");
  await mkdir(artifacts, { recursive: true });
  const server = await createServer({
    root,
    configFile: false,
    plugins: [
      {
        name: "desktop-pet-player-video-fixture",
        configureServer(vite) {
          vite.middlewares.use(async (request, response, next) => {
            if (!request.url?.startsWith("/fixture")) return next();
            response.setHeader("Content-Type", "text/html");
            response.end(
              await vite.transformIndexHtml(
                request.url,
                `<!doctype html><html><body><div id="root"></div><script type="module" src="${entry}"></script></body></html>`,
              ),
            );
          });
        },
      },
    ],
    // 纯 TS 链（无 React/样式），仅浏览器内直驱播放器组合；契约常量经 @drora/shared。
    optimizeDeps: { entries: [entry.slice(1)] },
    server: { host: "127.0.0.1", port: 0, hmr: false },
  });
  let browser;
  const reports = [];
  try {
    await server.listen();
    // 首次优化依赖可能超过页面导航时限；等待真实模块准备完成，不以固定延时掩盖启动时序。
    await server.warmupRequest(entry);
    await server.waitForRequestsIdle();
    browser = await chromium.launch(
      process.env.CHROME_EXECUTABLE_PATH
        ? { executablePath: process.env.CHROME_EXECUTABLE_PATH }
        : { channel: "chrome" },
    );
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    await page.goto(`${server.resolvedUrls.local[0]}fixture`, { waitUntil: "domcontentloaded" });
    const moduleUrl = entry;
    const invoke = (name) =>
      page.evaluate(
        async ([url, fn]) => {
          const mod = await import(url);
          return mod[fn]();
        },
        [moduleUrl, name],
      );
    const clip = (name) => `drora-pet://pack/custom%3Adayu/anims/${name}.webm`;

    // 相位 1：视频模式挂载——idle 锚点验证后接管（清精灵底图、#pet 变帧盒容器），
    // 首载 greeting waving 单次播完确定性回落 idle 循环。
    const mount = await invoke("exercisePetPlayerVideoMount");
    assert.deepEqual(mount, {
      applied: true,
      artPosition: "relative",
      spriteBackgroundCleared: true,
      clipCount: 2,
      visibleIndex: 1,
      idleVisible: true,
      clips: [
        {
          src: clip("waving"),
          loop: false,
          visible: false,
          paused: true,
          currentTime: 0.25,
          playCount: 1,
          pauseCount: 2,
        },
        {
          src: clip("idle"),
          loop: true,
          visible: true,
          paused: false,
          currentTime: 0.5,
          playCount: 2,
          pauseCount: 1,
        },
      ],
    });
    reports.push({ phase: "mount", passed: true });

    // 相位 2：循环态（working→running, loop=true）与单次态（completed→review,
    // loop=false）可见切换；once 剪辑真实 "ended" 事件驱动回落 idle（双缓冲换源）。
    const lifecycle = await invoke("exercisePetPlayerVideoLifecycle");
    assert.deepEqual(lifecycle, {
      running: {
        visibleIndex: 0,
        src: clip("running"),
        loop: true,
        visible: true,
        paused: false,
        currentTime: 0.5,
        playCount: 2,
        pauseCount: 2,
      },
      review: {
        visibleIndex: 1,
        src: clip("review"),
        loop: false,
        visible: true,
        paused: false,
        currentTime: 0.75,
        playCount: 3,
        pauseCount: 2,
      },
      settledIdle: {
        visibleIndex: 0,
        src: clip("idle"),
        loop: true,
        visible: true,
        paused: false,
        currentTime: 0.75,
        playCount: 3,
        pauseCount: 3,
      },
      // mode 回 idle：render-key 与画面重新一致，同 URL 走对齐分支（不重启换源）。
      modeIdle: {
        visibleIndex: 0,
        src: clip("idle"),
        loop: true,
        visible: true,
        paused: false,
        currentTime: 1,
        playCount: 4,
        pauseCount: 3,
      },
    });
    reports.push({ phase: "lifecycle", passed: true });

    // 相位 3：reduced-motion（真实 matchMedia change → render 对齐分支）→ 静帧：
    // 同缓冲不换源，暂停且 currentTime 从非零归零（首帧静态），无新增 play。
    await page.emulateMedia({ reducedMotion: "reduce" });
    const reduced = await invoke("exercisePetPlayerVideoReduced");
    assert.deepEqual(reduced, {
      visibleIndex: 0,
      src: clip("idle"),
      loop: true,
      visible: true,
      paused: true,
      currentTime: 0,
      playCount: 4,
      pauseCount: 4,
      stillSameBuffer: true,
    });
    reports.push({ phase: "reduced", passed: true });

    // 相位 4：解除 reduce → 动画恢复（同剪辑对齐分支重启 play，仍不换缓冲）。
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const resumed = await invoke("exercisePetPlayerVideoResumed");
    assert.deepEqual(resumed, {
      visibleIndex: 0,
      src: clip("idle"),
      loop: true,
      visible: true,
      paused: false,
      currentTime: 1.25,
      playCount: 5,
      pauseCount: 4,
    });
    reports.push({ phase: "resumed", passed: true });

    // 相位 5：dispose 清空挂载的剪辑元素并还原 document.createElement。
    const release = await invoke("releasePetPlayerVideoSession");
    assert.deepEqual(release, { artChildrenAfterDispose: 0, stubbedClipsReleased: 2 });
    reports.push({ phase: "release", passed: true });

    assert.deepEqual(errors, []);
    await page.screenshot({
      path: join(artifacts, "desktop-pet-player-video.png"),
      fullPage: true,
    });
    console.log("PASS desktop pet player video lifecycle");
  } catch (error) {
    reports.push({ phase: "failure", error: String(error) });
    throw error;
  } finally {
    await writeFile(join(artifacts, "report.json"), JSON.stringify(reports, null, 2));
    await browser?.close();
    await server.close();
    console.log(`Artifacts: ${artifacts}`);
  }
});
