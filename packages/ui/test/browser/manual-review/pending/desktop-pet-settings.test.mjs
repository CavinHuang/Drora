import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { chromium } from "playwright-core";
import sharp from "sharp";

const root = fileURLToPath(new URL("../../../../../../", import.meta.url));
const entry = "/packages/ui/test/browser/manual-review/pending/desktop-pet-settings.fixture.tsx";
const artifacts = join(tmpdir(), `drora-pet-settings-${Date.now()}`);
await mkdir(artifacts, { recursive: true });
const server = await createServer({
  root,
  configFile: false,
  plugins: [
    react(),
    tailwindcss(),
    {
      name: "desktop-pet-settings-fixture",
      configureServer(vite) {
        vite.middlewares.use(async (request, response, next) => {
          // 视频包预览 stub（specs/desktop-pet-video-packs.md：预览引用剪辑 URL、
          // 失败显示可见占位）：延迟 404 保证 <video> 挂载属性（preload=metadata、
          // 静音、不自动播放）能在错误占位替换前稳定读取——页面拿不到任何真实媒体字节。
          if (request.url?.startsWith("/pet-clip-stub")) {
            setTimeout(() => {
              response.statusCode = 404;
              response.end("stub clip: no media bytes");
            }, 250);
            return;
          }
          if (!request.url?.startsWith("/fixture?")) return next();
          response.setHeader("Content-Type", "text/html");
          response.end(
            await vite.transformIndexHtml(
              request.url,
              `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div><script type="module" src="${entry}"></script></body></html>`,
            ),
          );
        });
      },
    },
  ],
  resolve: { alias: { "@": `${root}packages/ui/src` } },
  optimizeDeps: { entries: [entry.slice(1)] },
  server: { host: "127.0.0.1", port: 0 },
});
await server.listen();
// 首次优化依赖可能超过页面导航时限；等待真实模块准备完成，不以固定延时掩盖启动时序。
await server.warmupRequest(entry);
await server.waitForRequestsIdle();
const executablePath = [
  process.env.CHROME_EXECUTABLE_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
].find((path) => path && existsSync(path));
const browser = await chromium.launch(executablePath ? { executablePath } : {});
const reports = [];
const previewImage = `data:image/png;base64,${(
  await sharp({ create: { width: 1536, height: 2288, channels: 4, background: "#0000" } })
    .composite([
      {
        input: Buffer.from(
          '<svg width="192" height="208" xmlns="http://www.w3.org/2000/svg"><ellipse cx="96" cy="112" rx="65" ry="70" fill="#72a8cb"/></svg>',
        ),
        left: 0,
        top: 0,
      },
    ])
    .png()
    .toBuffer()
).toString("base64")}`;
try {
  for (const [width, locale, theme] of [
    [390, "zh-CN", "light"],
    [1100, "en-US", "dark"],
  ]) {
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    const requests = [];
    // 视频包双跑口径（specs/desktop-pet-video-packs.md Acceptance 矩阵「settings
    // preview bounded, both kinds listed uniformly, zh/en」）：zh 视口验证内置视频包
    // 不可达（bundledVideoPackAvailable=false）时条目隐藏 + 自定义视频包统一进列表 +
    // 失败占位；en 视口验证内置视频包可达时与精灵包同列表透出、预览挂载契约。
    const bundledVideoPackAvailable = locale === "en-US";
    const catalog = {
      directoryPath: "C:/fixture/Drora/pets",
      bundledVideoPackAvailable,
      pets: [
        {
          id: "custom:fixture",
          displayName: "Fixture custom",
          spriteVersionNumber: 2,
          description: null,
          updatedAt: 1,
        },
        {
          id: "custom:legacy",
          displayName: "Legacy custom",
          spriteVersionNumber: 1,
          description: null,
          updatedAt: 0,
        },
        // 自定义视频包条目：spriteVersionNumber=1 是解析占位，升级入口必须按 kind
        // 门控（specs/desktop-pet-video-packs.md：v1→v2 upgrade 不适用视频包）。
        ...(bundledVideoPackAvailable
          ? []
          : [
              {
                id: "custom:video-pack",
                displayName: "Fixture video",
                spriteVersionNumber: 1,
                kind: "video",
                description: null,
                updatedAt: 2,
              },
            ]),
      ],
      errors: [],
    };
    const videoPreview = (id, clipUrl) => ({
      id,
      clips: { idle: { url: clipUrl, mirror: false } },
      contentRect: { x: 60, y: 40, width: 462, height: 280 },
      videoWidth: 640,
      videoHeight: 360,
      width: 160,
      height: 90,
    });
    await page.route("**/pet-library", async (route) => {
      const request = route.request().postDataJSON();
      requests.push(request);
      const result =
        request.action === "preview"
          ? {
              ...catalog,
              preview:
                request.id === "custom:video-pack"
                  ? // zh 视口：契约形态 drora-pet://pack/ 剪辑 URL——纯浏览器无该协议 handler，
                    // 验证错误占位路径（加载失败 → visible unavailable placeholder）。
                    videoPreview(
                      request.id,
                      "drora-pet://pack/custom%3Afixture-video/anims/idle.webm",
                    )
                  : request.id === "custom:dayu"
                    ? // en 视口：剪辑 URL 指向服务端 stub 路径，先断挂载属性再等失败占位。
                      videoPreview(request.id, "/pet-clip-stub.webm")
                    : {
                        id: request.id,
                        image: previewImage,
                        columns: 8,
                        rows: 11,
                        width: 112,
                        height: 122,
                      },
            }
          : request.action === "prepare-upgrade"
            ? {
                ...catalog,
                upgrade: { id: request.id, directoryPath: "C:/fixture/Drora/avatars/legacy" },
              }
            : catalog;
      await route.fulfill({ json: result });
    });
    try {
      await page.goto(
        `${server.resolvedUrls.local[0]}fixture?${new URLSearchParams({ locale, theme })}`,
        { waitUntil: "domcontentloaded" },
      );
      await page.getByTestId("desktop-pet-enabled").waitFor();
      await page.getByTestId("desktop-pet-export").click();
      assert.ok(requests.some((request) => request.action === "export" && request.id === "violet"));
      await page.getByTestId("desktop-pet-enabled").click();
      await page.getByTestId("desktop-pet-character").click();
      await page.getByRole("option", { name: "Fixture custom" }).click();
      let state = JSON.parse(await page.getByTestId("pet-settings-state").textContent());
      assert.equal(state.enabled, true);
      assert.equal(state.character, "custom:fixture");
      assert.equal(await page.getByTestId("desktop-pet-upgrade").count(), 0);
      await page.getByTestId("desktop-pet-preview").waitFor();
      await page.getByTestId("desktop-pet-size").focus();
      await page.keyboard.press("End");
      state = JSON.parse(await page.getByTestId("pet-settings-state").textContent());
      assert.equal(state.size, 224);
      await page.getByTestId("desktop-pet-refresh").click();
      await page.getByTestId("desktop-pet-create").click();
      assert.match(await page.getByTestId("pet-created-prompt").textContent(), /\$create-pet/);
      assert.match(await page.getByTestId("pet-created-prompt").textContent(), /1536×2288/);
      assert.match(
        await page.getByTestId("pet-created-prompt").textContent(),
        /C:\/fixture\/Drora\/pets/,
      );
      assert.ok(requests.some((request) => request.action === "refresh"));
      // —— 视频动画包设置验收（specs/desktop-pet-video-packs.md Acceptance 矩阵：
      // settings preview bounded, both kinds listed uniformly, zh/en）——
      if (locale === "zh-CN") {
        // 内置视频包不可达（bundledVideoPackAvailable=false）：条目必须隐藏——可见而
        // 不可达会静默回落 Violet 但选择框仍显示选中（spec：unavailable selections
        // fall back → 选择 UI 据 bundledVideoPackAvailable 隐藏）。
        await page.getByTestId("desktop-pet-character").click();
        assert.equal(await page.getByRole("option", { name: "大肥鱼 · 鲸鱼娘" }).count(), 0);
        // 自定义视频包与精灵包同一选择列表呈现（uniform listing），wire 值原样透传。
        await page.getByRole("option", { name: "Fixture video" }).click();
        state = JSON.parse(await page.getByTestId("pet-settings-state").textContent());
        assert.equal(state.character, "custom:video-pack");
        // 视频包不做 v1→v2 升级：kind=video 时即使 spriteVersionNumber=1 也无升级入口。
        assert.equal(await page.getByTestId("desktop-pet-upgrade").count(), 0);
        // 预览引用 drora-pet:// 剪辑 URL（不内联字节）；纯浏览器无该协议 → 加载失败
        // → 可见占位替代空白 <video>（gate 关闭 404 的 v1 接受边界）。
        await page.getByTestId("desktop-pet-preview-unavailable").waitFor();
        assert.equal(await page.locator('[data-testid="desktop-pet-preview"] video').count(), 0);
      } else {
        // 内置视频包 bundle 可达：与精灵包同列表透出，wire 选择值为
        // builtinVideoPackWireId（"custom:dayu"），不是裸 "dayu"。
        await page.getByTestId("desktop-pet-character").click();
        await page.getByRole("option", { name: "Dayu" }).click();
        state = JSON.parse(await page.getByTestId("pet-settings-state").textContent());
        assert.equal(state.character, "custom:dayu");
        assert.equal(await page.getByTestId("desktop-pet-upgrade").count(), 0);
        // 挂载契约：paused 首帧（preload=metadata、静音、内联、不自动播放），剪辑按
        // URL 引用；stub 延迟 404 后错误占位替换 <video>（不留空白播放器）。
        const video = page.locator('[data-testid="desktop-pet-preview"] video');
        await video.waitFor();
        const clip = await video.evaluate((element) => ({
          preload: element.preload,
          muted: element.muted,
          playsInline: element.playsInline,
          autoplay: element.autoplay,
          paused: element.paused,
          src: element.src,
        }));
        assert.equal(clip.preload, "metadata");
        assert.equal(clip.muted, true);
        assert.equal(clip.playsInline, true);
        assert.equal(clip.autoplay, false);
        assert.equal(clip.paused, true);
        assert.ok(clip.src.endsWith("/pet-clip-stub.webm"), clip.src);
        await page.getByTestId("desktop-pet-preview-unavailable").waitFor();
        assert.equal(await video.count(), 0);
      }
      await page.getByTestId("desktop-pet-character").click();
      await page.getByRole("option", { name: "Legacy custom" }).click();
      await page.getByTestId("desktop-pet-upgrade").click();
      await page.waitForFunction(() =>
        document
          .querySelector('[data-testid="pet-created-prompt"]')
          ?.textContent.includes("avatars/legacy"),
      );
      const upgradePrompt = await page.getByTestId("pet-created-prompt").textContent();
      assert.match(upgradePrompt, /\$create-pet/);
      assert.match(upgradePrompt, /1536×2288/);
      assert.match(upgradePrompt, /Never overwrite existing pets/);
      assert.ok(
        requests.some(
          (request) => request.action === "prepare-upgrade" && request.id === "custom:legacy",
        ),
      );
      const race = await page.evaluate(async () => {
        const { exercisePetPlayerDecodeRace } =
          await import("/packages/ui/test/browser/manual-review/pending/desktop-pet-player.fixture.ts");
        return exercisePetPlayerDecodeRace();
      });
      assert.deepEqual(race, {
        applied: true,
        obsolete: false,
        id: "custom:newer",
        interactive: true,
      });
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
        false,
      );
      assert.deepEqual(errors, []);
      await page.screenshot({
        path: join(artifacts, `${width}-${locale}-${theme}.png`),
        fullPage: true,
      });
      reports.push({ width, locale, theme, passed: true });
      console.log(`PASS pet settings ${width}/${locale}/${theme}`);
    } catch (error) {
      await page.screenshot({ path: join(artifacts, `${width}-failure.png`), fullPage: true });
      throw error;
    } finally {
      await page.close();
    }
  }
} finally {
  await writeFile(join(artifacts, "report.json"), JSON.stringify(reports, null, 2));
  await browser.close();
  await server.close();
  console.log(`Artifacts: ${artifacts}`);
}
