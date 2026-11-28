// scripts/website-runtime-smoke.mjs 的回归（specs/website.md「Runtime smoke」）：
// 运行时冒烟必须把「构建成功但页面挂掉」的四类形态各报一条——未捕获异常 /
// console.error / 同源 4xx / Next 错误边界文案——干净页面零报告，首页换装等待
// 生效；本地静态服务按线上形态（子路径 + 目录形路由）解析且不越出 out。
// 需要本机无头 Chrome（系统 Google Chrome）；起不来时相关用例如实 skip 并带原因。
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import {
  launchHeadlessChrome,
  routesFromArtifacts,
  runWebsiteRuntimeSmoke,
  startStaticServer,
} from "../website-runtime-smoke.mjs";

const DESKTOP = { name: "desktop", width: 1440, height: 900 };
const MOBILE = { name: "mobile", width: 390, height: 844 };

let browser = null;
let unavailable = null;
before(async () => {
  const launched = await launchHeadlessChrome();
  browser = launched.browser;
  unavailable = launched.reason;
});
after(async () => {
  await browser?.close();
});

/** 可跳过的浏览器用例：起不来 Chrome 时 skip 并写明原因，不假装通过。 */
function browserTest(name, body) {
  test(name, async (t) => {
    if (!browser) {
      t.skip(`无无头 Chrome：${unavailable}`);
      return;
    }
    await body(t);
  });
}

async function fixture(t, files) {
  const dir = await mkdtemp(path.join(tmpdir(), "website-runtime-smoke-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const out = path.join(dir, "out");
  for (const [rel, content] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(out, rel)), { recursive: true });
    await writeFile(path.join(out, rel), content);
  }
  return { dir, out };
}

const page = (body) => `<!doctype html><html><body>${body}</body></html>`;

test("routesFromArtifacts maps exported artifacts onto trailing-slash routes", () => {
  assert.deepEqual(
    routesFromArtifacts([
      "index.html",
      "404.html",
      "404/index.html",
      "docs/index.html",
      "docs/install/index.html",
      "changelog/index.html",
      "docs/index.html",
    ]),
    ["/", "/docs/", "/docs/install/", "/changelog/"],
  );
});

test("static server mirrors the Pages subpath contract and never serves outside out", async (t) => {
  const { dir, out } = await fixture(t, {
    "index.html": page("<h1>home</h1>"),
    "docs/index.html": page("<h1>docs</h1>"),
    "404.html": page("<h1>fallback</h1>"),
    "assets/app.js": "console.log('app')",
  });
  await writeFile(path.join(dir, "secret.txt"), "SECRET");
  const server = await startStaticServer(out, "/Drora");
  t.after(() => server.close());
  const get = (url, init) => fetch(`${server.origin}${url}`, init);

  const home = await get("/Drora/");
  assert.equal(home.status, 200);
  assert.match(await home.text(), /home/);
  assert.equal((await get("/Drora/docs/")).status, 200);
  const script = await get("/Drora/assets/app.js");
  assert.equal(script.status, 200);
  assert.match(script.headers.get("content-type"), /text\/javascript/);

  // 缺失资产 → 404 状态 + 404.html 回退正文（与 GitHub Pages 行为一致）
  const missing = await get("/Drora/assets/missing.js");
  assert.equal(missing.status, 404);
  assert.match(await missing.text(), /fallback/);
  // 子路径之外 → 404；编码过的目录穿越 → 404 且绝不吐出 out 之外的文件
  assert.equal((await get("/other/index.html")).status, 404);
  const traversal = await get("/Drora/..%2F..%2Fsecret.txt");
  assert.equal(traversal.status, 404);
  assert.doesNotMatch(await traversal.text(), /SECRET/);
  assert.equal((await get("/Drora/", { method: "POST" })).status, 405);
});

browserTest("a clean export passes with one visit per viewport", async (t) => {
  const { out } = await fixture(t, {
    "index.html": page(
      "<h1>home</h1><script src='/Drora/assets/app.js'></script>",
    ),
    "assets/app.js": "document.body.dataset.ready = '1';",
    "docs/index.html": page("<h1>docs</h1>"),
    "404.html": page("<h1>fallback</h1>"),
  });
  const result = await runWebsiteRuntimeSmoke({
    outDir: out,
    routes: ["/", "/docs/"],
    liveSwapRoute: null,
    settleMs: 200,
    browser,
  });
  assert.deepEqual(result.problems, []);
  assert.equal(result.skipped, null);
  assert.equal(result.visits, 4);
});

browserTest(
  "uncaught exceptions and console errors are reported per route and viewport",
  async (t) => {
    const { out } = await fixture(t, {
      "index.html": page(`<h1>throwing</h1><script>
      console.error("noisy-error");
      setTimeout(function () { throw new TypeError("boom-inline"); }, 0);
    </script>`),
    });
    const result = await runWebsiteRuntimeSmoke({
      outDir: out,
      routes: ["/"],
      liveSwapRoute: null,
      viewports: [DESKTOP, MOBILE],
      settleMs: 300,
      browser,
    });
    assert.equal(result.visits, 2);
    assert.ok(
      result.problems.includes("/ @desktop(1440×900): 未捕获异常: boom-inline"),
    );
    assert.ok(
      result.problems.includes("/ @mobile(390×844): 未捕获异常: boom-inline"),
    );
    assert.ok(
      result.problems.includes(
        "/ @desktop(1440×900): console.error: noisy-error",
      ),
      `console.error 未报告：${JSON.stringify(result.problems)}`,
    );
  },
);

browserTest(
  "the Next error-boundary text is reported even without an exception",
  async (t) => {
    const { out } = await fixture(t, {
      "index.html": page(
        "<h1>Application error: a client-side exception has occurred (see the browser console for more information).</h1>",
      ),
    });
    const result = await runWebsiteRuntimeSmoke({
      outDir: out,
      routes: ["/"],
      liveSwapRoute: null,
      viewports: [DESKTOP],
      settleMs: 100,
      browser,
    });
    assert.ok(
      result.problems.includes(
        "/ @desktop(1440×900): 页面显示 Next 错误边界文案（Application error）",
      ),
      JSON.stringify(result.problems),
    );
  },
);

browserTest("a same-origin 4xx asset is reported", async (t) => {
  const { out } = await fixture(t, {
    "index.html": page(
      "<h1>home</h1><script src='/Drora/assets/missing.js'></script>",
    ),
    "404.html": page("<h1>fallback</h1>"),
  });
  const result = await runWebsiteRuntimeSmoke({
    outDir: out,
    routes: ["/"],
    liveSwapRoute: null,
    viewports: [DESKTOP],
    settleMs: 100,
    browser,
  });
  assert.ok(
    result.problems.includes(
      "/ @desktop(1440×900): HTTP 404: /Drora/assets/missing.js",
    ),
    JSON.stringify(result.problems),
  );
});

browserTest(
  "the home live-swap wait tolerates a late mount and flags a mount that never happens",
  async (t) => {
    const late = await fixture(t, {
      "index.html": page(
        "<h1>home</h1><script>setTimeout(function () { var el = document.createElement('div'); el.setAttribute('data-testid', 'v4-timeline'); document.body.appendChild(el); }, 400);</script>",
      ),
    });
    const swapped = await runWebsiteRuntimeSmoke({
      outDir: late.out,
      routes: ["/"],
      viewports: [DESKTOP],
      settleMs: 100,
      browser,
    });
    assert.deepEqual(swapped.problems, []);

    const never = await fixture(t, { "index.html": page("<h1>home</h1>") });
    const flagged = await runWebsiteRuntimeSmoke({
      outDir: never.out,
      routes: ["/"],
      viewports: [DESKTOP],
      settleMs: 100,
      // 等待上限缩到 600ms：只验证「等不到就报告」，不拖慢用例
      liveSwapTimeoutMs: 600,
      browser,
    });
    assert.deepEqual(flagged.problems, [
      "/ @desktop(1440×900): 首页 hero mock 未换装（未见 [data-testid='v4-timeline']）",
    ]);
  },
);

browserTest(
  "baseUrl mode probes an already-served origin without starting a second server",
  async (t) => {
    const { out } = await fixture(t, {
      "index.html": page("<h1>home</h1>"),
      "docs/index.html": page("<h1>docs</h1>"),
      "404.html": page("<h1>fallback</h1>"),
    });
    const server = await startStaticServer(out, "/Drora");
    t.after(() => server.close());
    const result = await runWebsiteRuntimeSmoke({
      baseUrl: `${server.origin}/Drora`,
      routes: ["/docs/"],
      liveSwapRoute: null,
      viewports: [DESKTOP],
      settleMs: 100,
      browser,
    });
    assert.deepEqual(result.problems, []);
    assert.equal(result.visits, 1);
  },
);

test("WEBSITE_RUNTIME_SMOKE=0 is an explicit, reported skip", async () => {
  const previous = process.env.WEBSITE_RUNTIME_SMOKE;
  process.env.WEBSITE_RUNTIME_SMOKE = "0";
  try {
    const result = await runWebsiteRuntimeSmoke({
      outDir: "/nonexistent",
      routes: ["/"],
    });
    assert.equal(result.skipped, "WEBSITE_RUNTIME_SMOKE=0");
    assert.deepEqual(result.problems, []);
    assert.equal(result.visits, 0);
  } finally {
    if (previous === undefined) delete process.env.WEBSITE_RUNTIME_SMOKE;
    else process.env.WEBSITE_RUNTIME_SMOKE = previous;
  }
});
