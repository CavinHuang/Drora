#!/usr/bin/env node
// apps/website 静态导出的运行时冒烟（specs/website.md「Runtime smoke」）：
// 把 apps/website/out 按线上形态（/Drora 子路径 + trailingSlash 目录形路由）挂到
// 本地静态服务，用无头 Chrome 逐「路由 × 视口」真实加载，判定零未捕获异常、
// 零 console.error、同源零 4xx/5xx、无 Next 错误边界文案，首页另等 hero mock 的
// 客户端换装（HeroMockSlot 挂载后把烘焙壳换成真组件）。
//
// 修复原因（2026-11-28）：静态探针与 next build 都发现不了「构建成功但页面挂掉」——
// v4.0.0 合并后 mock 的服务容器缺 broadcastService / subagentsService，composer 挂载期
// effect 抛错，线上首页整页是 Application error，而构建、静态探针、部署三关全部报成功。
// 渲染期 renderToStaticMarkup 不跑 effect，所以烘焙器同样拦不住这类问题。
//
// 用法：由 scripts/check-website.mjs --out 调用；回归见
// scripts/test/website-runtime-smoke.test.mjs。WEBSITE_RUNTIME_SMOKE=0 显式跳过。
import { createReadStream } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = fileURLToPath(new URL("../", import.meta.url));

export const RUNTIME_SMOKE_VIEWPORTS = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "mobile", width: 390, height: 844 },
];

const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml",
  ".webmanifest": "application/manifest+json",
};

const firstLine = (text) => String(text).split("\n")[0].trim();

const isFile = (file) =>
  stat(file).then(
    (info) => info.isFile(),
    () => false,
  );

function normalizeBasePath(basePath) {
  return `/${String(basePath).replace(/^\/+|\/+$/g, "")}`;
}

/**
 * 产物清单（out 下的相对文件路径）→ 冒烟路由。首页映射 "/"，404 回退页不是导航
 * 目标故排除，其余目录形产物 `<route>/index.html` 映射 `/<route>/`。
 */
export function routesFromArtifacts(relPaths) {
  const routes = [];
  for (const rel of relPaths) {
    if (rel === "index.html") routes.push("/");
    else if (rel === "404.html" || rel === "404/index.html") continue;
    else if (rel.endsWith("/index.html")) {
      routes.push(`/${rel.slice(0, -"index.html".length)}`);
    } else if (rel.endsWith(".html"))
      routes.push(`/${rel.slice(0, -".html".length)}/`);
  }
  return [...new Set(routes)];
}

/** playwright-core 只由 packages/desktop 声明；按其包上下文解析，不依赖提升形态。 */
export function resolveChromiumLauncher() {
  try {
    const requireFromDesktop = createRequire(
      path.join(REPO_ROOT, "packages", "desktop", "package.json"),
    );
    return {
      chromium: requireFromDesktop("playwright-core").chromium,
      reason: null,
    };
  } catch (error) {
    return {
      chromium: null,
      reason: `playwright-core 不可解析（${firstLine(error.message)}）`,
    };
  }
}

/**
 * 启动无头 Chrome：先用系统 Google Chrome（GitHub 托管 runner 预装），再回退
 * playwright 自带浏览器。启动不了时如实返回原因，由调用方决定失败还是跳过。
 */
export async function launchHeadlessChrome() {
  const { chromium, reason } = resolveChromiumLauncher();
  if (!chromium) return { browser: null, reason };
  const failures = [];
  for (const options of [
    { channel: "chrome", headless: true },
    { headless: true },
  ]) {
    try {
      return { browser: await chromium.launch(options), reason: null };
    } catch (error) {
      failures.push(firstLine(error.message));
    }
  }
  return {
    browser: null,
    reason: `无法启动无头 Chrome：${failures.join(" | ")}`,
  };
}

/**
 * 线上形态的本地静态服务：`basePath` 之外一律 404，目录形路径取 index.html，
 * 缺失文件用 out/404.html 回退；解码后的路径必须仍在 out 内（防目录穿越）。
 */
export async function startStaticServer(outDir, basePath = "/Drora") {
  const root = path.resolve(outDir);
  const base = normalizeBasePath(basePath);
  const notFoundPage = path.join(root, "404.html");
  const resolveRequest = (requestPath) => {
    let rel;
    if (requestPath === base || requestPath === `${base}/`) rel = "index.html";
    else if (requestPath.startsWith(`${base}/`))
      rel = requestPath.slice(base.length + 1);
    else return { file: notFoundPage, status: 404 };
    try {
      const decoded = decodeURIComponent(rel);
      const file = path.resolve(
        root,
        decoded.endsWith("/") ? `${decoded}index.html` : decoded,
      );
      if (file.startsWith(root + path.sep)) return { file, status: 200 };
    } catch {
      // 畸形百分号编码：按未命中处理
    }
    return { file: notFoundPage, status: 404 };
  };
  const server = createServer(async (request, response) => {
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.writeHead(405).end();
      return;
    }
    let { file, status } = resolveRequest(
      new URL(request.url, "http://localhost").pathname,
    );
    if (status === 200 && !(await isFile(file))) {
      status = 404;
      file = notFoundPage;
    }
    if (status === 404 && !(await isFile(file))) {
      response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      response.end("Not Found");
      return;
    }
    response.writeHead(status, {
      "content-type":
        CONTENT_TYPES[path.extname(file)] ?? "application/octet-stream",
      "cache-control": "no-store",
    });
    if (request.method === "HEAD") {
      response.end();
      return;
    }
    createReadStream(file)
      .on("error", () => response.destroy())
      .pipe(response);
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return {
    origin: `http://127.0.0.1:${server.address().port}`,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(resolve);
      }),
  };
}

async function probeRoute(
  browser,
  { url, origin, viewport, liveSwapSelector, liveSwapTimeoutMs, settleMs },
) {
  const hits = [];
  // 只把「同源且落在站点子路径内」的资源当作站点问题：浏览器隐式探测的
  // 域名根 /favicon.ico 在子路径部署下本来就不归本站管。
  const siteBase = `${new URL(origin).pathname.replace(/\/$/, "")}/`;
  const isSiteResource = (resourceUrl) => {
    try {
      const parsed = new URL(resourceUrl);
      return (
        parsed.origin === new URL(origin).origin &&
        parsed.pathname.startsWith(siteBase)
      );
    } catch {
      return false;
    }
  };
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
  });
  const page = await context.newPage();
  try {
    page.on("pageerror", (error) =>
      hits.push(`未捕获异常: ${firstLine(error.message)}`),
    );
    page.on("console", (message) => {
      if (message.type() !== "error") return;
      const source = message.location()?.url;
      if (source && !isSiteResource(source)) return;
      hits.push(`console.error: ${firstLine(message.text())}`);
    });
    page.on("response", (response) => {
      if (response.status() >= 400 && isSiteResource(response.url())) {
        hits.push(
          `HTTP ${response.status()}: ${new URL(response.url()).pathname}`,
        );
      }
    });
    page.on("requestfailed", (request) => {
      const errorText = request.failure()?.errorText ?? "";
      // 页面关闭会中止在途请求（net::ERR_ABORTED），不是站点问题
      if (isSiteResource(request.url()) && !errorText.includes("ABORTED")) {
        hits.push(
          `请求失败: ${new URL(request.url()).pathname} (${errorText})`,
        );
      }
    });
    let navigationError = null;
    try {
      await page.goto(url, { waitUntil: "load", timeout: 60_000 });
    } catch (error) {
      navigationError = firstLine(error.message);
    }
    if (navigationError) {
      hits.push(`加载失败: ${navigationError}`);
      return hits;
    }
    await page
      .waitForLoadState("networkidle", { timeout: 15_000 })
      .catch(() => {});
    await page.waitForTimeout(settleMs);
    if (liveSwapSelector) {
      // attached 而非 visible：换装判定只问「真组件树已挂载」，不依赖首帧测高
      const swapped = await page
        .locator(liveSwapSelector)
        .first()
        .waitFor({ state: "attached", timeout: liveSwapTimeoutMs })
        .then(
          () => true,
          () => false,
        );
      if (!swapped)
        hits.push(`首页 hero mock 未换装（未见 ${liveSwapSelector}）`);
    }
    const text = await page
      .evaluate(() => document.body?.innerText ?? "")
      .catch(() => "");
    if (/Application error/i.test(text)) {
      hits.push("页面显示 Next 错误边界文案（Application error）");
    }
  } finally {
    await context.close().catch(() => {});
  }
  return hits;
}

/**
 * 逐「路由 × 视口」加载并判定。`baseUrl` 给定时直接打线上地址（复验线上用），
 * 否则在 `outDir` 起本地服务。返回的 problems 为空即通过；skipped 非空表示显式
 * 跳过；浏览器起不来时 problems 里带「未执行」原因（不静默通过）。
 */
export async function runWebsiteRuntimeSmoke({
  outDir,
  routes,
  basePath = "/Drora",
  baseUrl,
  viewports = RUNTIME_SMOKE_VIEWPORTS,
  liveSwapRoute = "/",
  liveSwapSelector = "[data-testid='v4-timeline']",
  liveSwapTimeoutMs = 15_000,
  settleMs = 1500,
  browser: providedBrowser,
}) {
  if (process.env.WEBSITE_RUNTIME_SMOKE === "0") {
    return { problems: [], visits: 0, skipped: "WEBSITE_RUNTIME_SMOKE=0" };
  }
  const launched = providedBrowser
    ? { browser: providedBrowser, reason: null }
    : await launchHeadlessChrome();
  if (!launched.browser) {
    return {
      problems: [`runtime smoke 未执行：${launched.reason}`],
      visits: 0,
      skipped: null,
    };
  }
  const browser = launched.browser;
  const problems = [];
  let visits = 0;
  let server = null;
  try {
    let origin = baseUrl?.replace(/\/$/, "");
    if (!origin) {
      server = await startStaticServer(outDir, basePath);
      origin = server.origin + normalizeBasePath(basePath);
    }
    for (const route of routes) {
      for (const viewport of viewports) {
        const label = `${route} @${viewport.name}(${viewport.width}×${viewport.height})`;
        const hits = await probeRoute(browser, {
          url: `${origin}${route}`,
          origin,
          viewport,
          liveSwapSelector: route === liveSwapRoute ? liveSwapSelector : null,
          liveSwapTimeoutMs,
          settleMs,
        });
        visits += 1;
        for (const hit of new Set(hits)) problems.push(`${label}: ${hit}`);
      }
    }
  } finally {
    if (server) await server.close();
    if (!providedBrowser) await browser.close();
  }
  return { problems, visits, skipped: null };
}
