#!/usr/bin/env node
/**
 * 桌宠视频包协议真机验证（specs/desktop-pet-video-packs.md 协议节与验收矩阵）。
 *
 * 为什么需要它（2026-11-25）：视频包的单元测试全绿，真机上却从未可用——剪辑 URL 把
 * 编码后的 pack id 放在 authority，而 drora-pet 登记为 standard scheme，authority 按
 * 域名解析，该形态在 Chromium 里是 Invalid URL。当时的验证用的是 Node 的 URL 解析器，
 * 它不把未注册 scheme 当标准协议，结论对 Chromium 不成立。本脚本在产品同款 Electron
 * 里跑真实源码 + 真实资产，覆盖 Node 单测替代不了的三件事：
 *   1) 剪辑 URL 在 Chromium 中可构造（标准协议的 host 规则）；
 *   2) protocol.handle 路径返回可解码的 VP9-alpha 视频（真实 <video> 拿到帧与 alpha）；
 *   3) <video> 帧的 canvas 回读是否被同源策略污染——宠物浮层是 data: 文档，视频来自
 *      drora-pet://pack，跨源；像素级命中测试依赖这次回读。
 *
 * 做法与边界：
 * - 现场用 esbuild 把协议模块与装配函数（desktopPetVideoProtocol.ts、
 *   desktopPetConfiguration.ts、@drora/shared）打成 CJS 小包并加载：跑的是源码，不依赖
 *   tsup 产物形态（协议模块被打进主进程 bundle，没有独立产物）。
 * - 宠物窗口的 preload 用 tsup 的真实产物（out/preload/desktopPet.cjs），见
 *   resolvePetPreload；经 pnpm 脚本入口运行时 pretest 钩子会先构建。
 * - 包根经真实的 resolvePetConfiguration 装配（整包校验 + 登记 + URL 构造），库桩只
 *   提供 load；全程不启用桌面宠物，等价于「宠物关闭时设置页预览」的真实路径。
 * - 协议特权集取模块导出的同一常量，与生产一致；页面同样用 data: 文档加载。
 * - 使用独立的临时 userData，不读写用户的 Drora 数据，不创建可见窗口。
 * - 入口是 .cjs 而非仓库常见的 .mjs：registerSchemesAsPrivileged 必须早于 app ready，
 *   CommonJS 顶层求值的时机是确定的，ESM 入口的求值可能晚于 ready。
 * - 它证明的是「当前平台、当前 Electron 版本」下的协议与解码链路；Windows 的 VP9-alpha
 *   合成仍按 spec 尾注另行真机验证。穿越/符号链接等纯 handler 逻辑由
 *   desktopPetVideoProtocol.test.ts 承担，本脚本不重复。
 *
 * 运行：pnpm --filter @drora/desktop test:desktop-pet-video-protocol-smoke
 * 退出码：0 全部通过；1 存在失败项；2 脚本自身出错（资产缺失、打包失败等）。
 */

const { BrowserWindow, app, net, protocol, session } = require("electron");
const { createHash } = require("node:crypto");
const {
  copyFileSync,
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
} = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { crc32, deflateSync } = require("node:zlib");
const { buildSync } = require("esbuild");

const SCRIPT_TIMEOUT_MS = 180_000;
const CLIP_TIMEOUT_MS = 20_000;
const WINDOW_TIMEOUT_MS = 20_000;
const desktopRoot = resolve(__dirname, "..");
const workDirectory = mkdtempSync(join(tmpdir(), "drora-pet-video-protocol-smoke-"));

/** 现场打包的公共选项：跑源码，产物落临时目录，不依赖也不污染 out/。 */
const bundleOptions = {
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  external: ["electron"],
  logLevel: "silent",
};

/** 主进程侧模块：协议、装配、浮层文档。 */
function loadPetModules() {
  const bundlePath = join(workDirectory, "protocol-bundle.cjs");
  const protocolSource = join(
    desktopRoot,
    "src",
    "desktop-pet-video",
    "desktopPetVideoProtocol.ts",
  );
  const configurationSource = join(desktopRoot, "src", "main", "desktopPetConfiguration.ts");
  const overlaySource = join(desktopRoot, "src", "main", "desktopPetOverlayContent.ts");
  buildSync({
    ...bundleOptions,
    stdin: {
      contents: [
        `export * from ${JSON.stringify(protocolSource)};`,
        `export { resolvePetConfiguration } from ${JSON.stringify(configurationSource)};`,
        `export { desktopPetOverlayContent } from ${JSON.stringify(overlaySource)};`,
        `export { codexPetTracks } from ${JSON.stringify(
          join(desktopRoot, "src", "shared", "desktopPetAnimation.ts"),
        )};`,
        `export { DESKTOP_PET_BUILTINS, DESKTOP_PET_CONTRACT, desktopPetManifestSchema } from "@drora/shared";`,
      ].join("\n"),
      loader: "js",
      resolveDir: desktopRoot,
    },
    outfile: bundlePath,
  });
  return require(bundlePath);
}

/** preload 产物会被整体打进包里的桌宠源码：产物早于它们即可能验证到旧代码。 */
const PET_PRELOAD_SOURCES = [
  "src/preload/desktopPet.ts",
  "src/preload/desktopPetPlayer.ts",
  "src/preload/desktopPetPointer.ts",
  "src/preload/desktopPetTray.ts",
  "src/shared/desktopPetAnimation.ts",
  "src/shared/desktopPetGesture.ts",
  "src/desktop-pet-video/desktopPetPlayerVideo.ts",
  "src/desktop-pet-video/desktopPetVideoGeometry.ts",
  "src/main/desktopPetWindow.ts",
  "src/main/desktopPetOverlayContent.ts",
  "src/drora-extensions/desktopPet.ts",
  "src/drora-extensions/desktopPetPersonaExpression.ts",
];

/**
 * 宠物窗口的 preload 用打包工具的真实产物（tsup 的 preload/desktopPet 入口），不现场打包：
 * tsup 对第三方依赖与 workspace 兄弟包的取舍（external / 内联）是其内部策略，现场复刻只能
 * 论证等价。经 pnpm 脚本入口运行时 pretest 钩子会先构建；直接用 electron 运行须自行保证
 * out/ 最新——产物缺失即拒绝运行，产物早于其源码时给出 WARN（纯类型/注释改动也会触发，
 * 所以不拦截，由 pretest 钩子兜底）。
 */
function resolvePetPreload() {
  const preloadBundle = join(desktopRoot, "out", "preload", "desktopPet.cjs");
  if (!existsSync(preloadBundle)) {
    console.error(
      `[pet-video-protocol-smoke] preload 产物缺失：${preloadBundle}\n` +
        "先运行 pnpm --filter @drora/desktop exec tsup 构建。",
    );
    return null;
  }
  const newestSource = Math.max(
    ...PET_PRELOAD_SOURCES.map((relative) => statSync(join(desktopRoot, relative)).mtimeMs),
  );
  if (statSync(preloadBundle).mtimeMs < newestSource) {
    console.warn(
      "[pet-video-protocol-smoke] WARN  preload 产物早于其源码，可能验证到旧代码；" +
        "运行 pnpm --filter @drora/desktop exec tsup 重建后再试。",
    );
  }
  return preloadBundle;
}

/** 轮询直到 predicate 返回非空值，超时返回最后一次结果。 */
async function waitFor(predicate, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    last = await predicate();
    if (last) return last;
    await new Promise((resolveWait) => setTimeout(resolveWait, 200));
  }
  return last;
}

async function executeIn(window, pageFunction, payload) {
  const argument = payload === undefined ? "" : JSON.stringify(payload);
  return await window.webContents.executeJavaScript(`(${pageFunction.toString()})(${argument})`);
}

/**
 * 在渲染进程里执行（经 executeJavaScript 序列化，不得引用闭包外的任何东西）。
 * 对每个条目加载一个不挂 DOM 的 <video>；inspectAlpha 的条目在 seek 到中段一帧后把
 * 帧画进 canvas 读 alpha 分布——读不出来时记录错误文本（同源策略污染即在此暴露）。
 */
async function probeClipsInRenderer(payload) {
  const probe = (item) =>
    new Promise((resolveProbe) => {
      const video = document.createElement("video");
      video.muted = true;
      // 与生产播放器同款元素配置（createDesktopPetVideoRenderer）：CORS 模式加载，
      // 帧画进 canvas 才能回读 alpha。必须在赋 src 之前设置。
      video.crossOrigin = "anonymous";
      video.playsInline = true;
      video.preload = "auto";
      let timer = 0;
      const finish = (result) => {
        clearTimeout(timer);
        video.removeAttribute("src");
        video.load();
        resolveProbe({ label: item.label, ...result });
      };
      timer = setTimeout(() => finish({ event: "timeout" }), payload.clipTimeoutMs);
      video.addEventListener("error", () => {
        const mediaError = video.error;
        finish({
          event: "error",
          code: mediaError ? mediaError.code : null,
          message: mediaError ? mediaError.message : null,
        });
      });
      video.addEventListener("loadedmetadata", () => {
        const width = video.videoWidth;
        const height = video.videoHeight;
        const duration = video.duration;
        if (!item.inspectAlpha) {
          finish({ event: "loadedmetadata", width, height, duration });
          return;
        }
        video.addEventListener(
          "seeked",
          () => {
            let alpha = null;
            let readError = null;
            try {
              const canvas = document.createElement("canvas");
              canvas.width = width;
              canvas.height = height;
              const context = canvas.getContext("2d", { willReadFrequently: true });
              context.clearRect(0, 0, width, height);
              context.drawImage(video, 0, 0);
              const data = context.getImageData(0, 0, width, height).data;
              let transparent = 0;
              let opaque = 0;
              let partial = 0;
              for (let index = 3; index < data.length; index += 4) {
                const value = data[index];
                if (value < 8) transparent += 1;
                else if (value > 247) opaque += 1;
                else partial += 1;
              }
              alpha = { transparent, opaque, partial, total: width * height };
            } catch (error) {
              readError = String(error);
            }
            finish({ event: "loadedmetadata", width, height, duration, alpha, readError });
          },
          { once: true },
        );
        video.currentTime = Math.min(duration / 2, 1);
      });
      video.src = item.src;
    });
  const results = [];
  for (const item of payload.items) results.push(await probe(item));
  const urlForms = payload.urlForms.map((form) => {
    try {
      const url = new URL(form.src);
      return { label: form.label, ok: true, host: url.host, pathname: url.pathname };
    } catch (error) {
      return { label: form.label, ok: false, error: String(error) };
    }
  });
  return { results, urlForms };
}

async function runProbe(window, items, urlForms = []) {
  return await executeIn(window, probeClipsInRenderer, {
    items,
    urlForms,
    clipTimeoutMs: CLIP_TIMEOUT_MS,
  });
}

/** 在宠物窗口文档内执行：读取 preload 写在 DOM 上的状态信号（desktopPet.ts）。 */
function petWindowSnapshot() {
  const pet = document.querySelector("#pet");
  const art = document.querySelector("#pet-art");
  const videos = art ? [...art.querySelectorAll("video")] : [];
  return {
    ready: pet ? (pet.dataset.ready ?? null) : null,
    state: pet ? (pet.dataset.state ?? null) : null,
    artBackground: art ? art.style.backgroundImage : null,
    videos: videos.map((video) => ({
      visible: video.style.visibility === "visible",
      width: video.videoWidth,
      height: video.videoHeight,
      crossOrigin: video.crossOrigin,
      src: video.currentSrc || video.src,
    })),
  };
}

/**
 * 在宠物窗口文档内执行：对播放器当前可见的剪辑元素做一次与生产命中回读相同的操作
 * （drawImage → getImageData）。污染时记录错误文本。
 */
function petWindowReadback() {
  const visible = [...document.querySelectorAll("#pet-art video")].find(
    (video) => video.style.visibility === "visible",
  );
  if (!visible) return { error: "no visible clip element" };
  try {
    const canvas = document.createElement("canvas");
    canvas.width = visible.videoWidth;
    canvas.height = visible.videoHeight;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(visible, 0, 0);
    const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let transparent = 0;
    let opaque = 0;
    for (let index = 3; index < data.length; index += 4) {
      if (data[index] < 8) transparent += 1;
      else if (data[index] > 247) opaque += 1;
    }
    return { transparent, opaque, total: canvas.width * canvas.height };
  } catch (error) {
    return { error: String(error) };
  }
}

/**
 * 8×9 的全透明 PNG（Codex v1 图集 8 列 9 行，每格 1 像素）：精灵对照只需要一张可解码、
 * 格尺寸非零的图集，不关心画面。
 */
function tinyAtlasDataUrl() {
  const width = 8;
  const height = 9;
  // 每行以 filter 字节开头，其后是 RGBA；全 0 即全透明。
  const raw = Buffer.alloc((1 + width * 4) * height);
  const chunk = (type, data) => {
    const typeAndData = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(typeAndData) >>> 0);
    return Buffer.concat([length, typeAndData, crc]);
  };
  const imageHeader = Buffer.alloc(13);
  imageHeader.writeUInt32BE(width, 0);
  imageHeader.writeUInt32BE(height, 4);
  imageHeader[8] = 8; // 位深
  imageHeader[9] = 6; // 颜色类型：RGBA
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", imageHeader),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  return `data:image/png;base64,${png.toString("base64")}`;
}

/**
 * 创建与生产同款的宠物窗口（保持隐藏）：真实 preload 产物 + data: 浮层文档。收集 preload
 * 抛错、页面控制台输出与渲染进程异常，供失败时定位。
 */
function openPetWindow(preloadBundle) {
  const issues = [];
  const window = new BrowserWindow({
    show: false,
    webPreferences: {
      preload: preloadBundle,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  window.webContents.on("preload-error", (_event, preloadPath, error) => {
    issues.push(`preload-error (${preloadPath}): ${String(error)}`);
  });
  window.webContents.on("console-message", (_event, details) => {
    if (details.level === "error" || details.level === "warning")
      issues.push(`console.${details.level}: ${details.message}`);
  });
  window.webContents.on("render-process-gone", (_event, details) => {
    issues.push(`render-process-gone: ${JSON.stringify(details)}`);
  });
  return { window, issues };
}

/** 等宠物窗口进入就绪或出错态；超时返回 null。 */
async function waitForPetWindowReady(window) {
  return await waitFor(async () => {
    const snapshot = await executeIn(window, petWindowSnapshot);
    return snapshot.ready === "true" || snapshot.ready === "error" ? snapshot : null;
  }, WINDOW_TIMEOUT_MS);
}

function reportPetWindowIssues(label, issues) {
  if (issues.length === 0) return;
  console.log(`INFO  ${label}  — ${issues.join(" | ").slice(0, 1200)}`);
}

function header(details, name) {
  const found = Object.keys(details.responseHeaders ?? {}).find(
    (key) => key.toLowerCase() === name,
  );
  const value = found ? details.responseHeaders[found] : undefined;
  return Array.isArray(value) ? value[0] : value;
}

async function main() {
  const pet = loadPetModules();
  // 必须早于 app ready：与生产经 registerLocalMediaPreviewScheme 登记的是同一份特权集。
  protocol.registerSchemesAsPrivileged([pet.desktopPetVideoPrivilegedScheme]);

  // 与用户数据完全隔离；隐藏 Dock 图标，避免验证过程打扰桌面。
  app.setPath("userData", join(workDirectory, "userData"));
  app.setAppLogsPath(join(workDirectory, "logs"));
  if (process.platform === "darwin" && app.dock) app.dock.hide();

  const contract = pet.DESKTOP_PET_CONTRACT;
  const packId = pet.desktopPetVideoBuiltinPackWireId;
  const packRoot = join(
    desktopRoot,
    contract.videoPackAssetsDirectory,
    pet.desktopPetVideoBuiltinPackId,
  );
  if (!existsSync(join(packRoot, contract.manifest))) {
    console.error(
      `[pet-video-protocol-smoke] 内置视频包资产缺失：${packRoot}\n` +
        "先运行 pnpm --filter @drora/desktop pets:generate-dayu 生成资产。",
    );
    return 2;
  }
  const preloadBundle = resolvePetPreload();
  if (!preloadBundle) return 2;
  const manifest = pet.desktopPetManifestSchema.parse(
    JSON.parse(readFileSync(join(packRoot, contract.manifest), "utf8")),
  );
  const schemePrefix = `${contract.scheme}://`;
  const idleRelative = manifest.animations.idle;

  // session 要等 app ready 之后才能访问。
  await app.whenReady();
  // 协议响应的旁证记录（尽力而为：webRequest 对自定义协议是否回调取决于 Electron 实现，
  // 没有记录不算失败，硬断言以 <video> 的真实结果为准）。
  const observedResponses = [];
  // 过滤模式须带 host 与路径：host 即固定的剪辑 URL authority。
  const observeUrls = {
    urls: [`${schemePrefix}${pet.DESKTOP_PET_VIDEO_CLIP_URL_HOST}/*`],
  };
  session.defaultSession.webRequest.onCompleted(observeUrls, (details) => {
    if (!details.url.startsWith(schemePrefix)) return;
    observedResponses.push({
      url: details.url,
      statusCode: details.statusCode,
      contentType: header(details, "content-type"),
      contentLength: header(details, "content-length"),
    });
  });

  // 与生产同一个安装函数：handler 绑定模块内的共享登记表（装配时登记的就是它）。
  pet.installDesktopPetVideoProtocol(protocol);

  // 库桩只实现装配用到的 load：真实解析 manifest + 真实整包校验，包描述与生产 library.load
  // 对视频包返回的形状一致。除内置 dayu 外另备一个临时包（dayu 的副本，idle 指向一份
  // 拷贝文件），用于「同一地址先失败、后放行」的对照实验。
  const copyId = "custom:smoke-copy";
  const copyRoot = join(workDirectory, "smoke-copy");
  const copyRelative = "anims/copy.webm";
  cpSync(packRoot, copyRoot, { recursive: true });
  copyFileSync(join(packRoot, idleRelative), join(copyRoot, copyRelative));
  const copyManifest = pet.desktopPetManifestSchema.parse({
    ...JSON.parse(readFileSync(join(copyRoot, contract.manifest), "utf8")),
    // 只保留 idle：镜像声明必须指向存在的剪辑，一并去掉。
    animations: { idle: copyRelative },
    mirror: undefined,
  });
  const library = {
    async load(id) {
      const target =
        id === packId
          ? { directory: packRoot, manifest }
          : id === copyId
            ? { directory: copyRoot, manifest: copyManifest }
            : null;
      if (!target) return null;
      const video = await pet.validateDesktopPetVideoPack(target);
      return {
        entry: { id, displayName: "smoke", spriteVersionNumber: 1 },
        directory: target.directory,
        video,
      };
    },
  };

  const window = new BrowserWindow({
    show: false,
    webPreferences: {
      preload: undefined,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  // 生产宠物浮层同样以 data: 文档加载：页面的源与生产一致，canvas 污染的结论才可迁移。
  await window.loadURL("data:text/html;charset=utf-8,<!doctype html><html><body></body></html>");

  const checks = [];
  const check = (name, pass, detail) => {
    checks.push({ name, pass, detail });
    console.log(`${pass ? "PASS" : "FAIL"}  ${name}  — ${detail}`);
  };
  const clipUrls = new Set();
  // 不启用桌面宠物，直接走设置页预览同款的装配：宠物关闭时预览必须可用。
  const configuration = await pet.resolvePetConfiguration({ desktopPetCharacter: packId }, library);
  check(
    "assemble video configuration while the pet is disabled",
    configuration.kind === contract.kind.video,
    `kind=${configuration.kind} id=${configuration.id} frame=${configuration.videoWidth}x${configuration.videoHeight}`,
  );
  for (const clip of Object.values(configuration.clips ?? {})) clipUrls.add(clip.url);
  const idleUrl = configuration.clips?.idle?.url ?? "";
  const idleSource = join(packRoot, idleRelative);
  const idleBytes = statSync(idleSource).size;
  const idleSha = createHash("sha256").update(readFileSync(idleSource)).digest("hex");

  // 1) URL 形态：现行形态可构造；2026-11-16 的旧形态在 Chromium 里非法（前对照）。
  const legacyUrl = `${schemePrefix}${encodeURIComponent(packId)}/${idleRelative}`;
  const forms = await runProbe(
    window,
    [],
    [
      { label: "current", src: idleUrl },
      { label: "legacy", src: legacyUrl },
    ],
  );
  const currentForm = forms.urlForms.find((form) => form.label === "current");
  const legacyForm = forms.urlForms.find((form) => form.label === "legacy");
  check(
    "current clip URL parses in Chromium",
    Boolean(currentForm?.ok) && currentForm.host === pet.DESKTOP_PET_VIDEO_CLIP_URL_HOST,
    JSON.stringify(currentForm),
  );
  check(
    "legacy authority form is an Invalid URL in Chromium (regression backdrop)",
    legacyForm?.ok === false,
    JSON.stringify(legacyForm),
  );

  // 2) 真实加载：全部剪辑经 protocol.handle 拿到可解码的帧；idle 另做 alpha 回读。
  const uniqueUrls = [...clipUrls];
  const loaded = await runProbe(window, [
    ...uniqueUrls.map((url) => ({ label: url, src: url, inspectAlpha: url === idleUrl })),
    { label: "legacy", src: legacyUrl },
  ]);
  const loadedByUrl = new Map(loaded.results.map((result) => [result.label, result]));
  for (const url of uniqueUrls) {
    const result = loadedByUrl.get(url);
    check(
      `clip decodes: ${url.slice(schemePrefix.length)}`,
      result?.event === "loadedmetadata" &&
        result.width === configuration.videoWidth &&
        result.height === configuration.videoHeight,
      JSON.stringify(
        result && {
          event: result.event,
          width: result.width,
          height: result.height,
          code: result.code,
        },
      ),
    );
  }
  const idle = loadedByUrl.get(idleUrl);
  check(
    "idle frame decodes a real alpha channel",
    Boolean(idle?.alpha) && idle.alpha.transparent > 0 && idle.alpha.opaque > 0,
    JSON.stringify(idle && { alpha: idle.alpha, readError: idle.readError }),
  );
  check(
    "idle frame canvas readback is not blocked by the same-origin policy",
    idle?.readError == null,
    // 污染时生产播放器的像素级命中会退化为 contentRect 盒（readbackBroken）。
    `readError=${JSON.stringify(idle?.readError ?? null)}`,
  );

  // 3) 旧形态作为媒体源的真实反应（前对照：<video> 报 MEDIA_ERR_SRC_NOT_SUPPORTED）。
  const legacyResult = loadedByUrl.get("legacy");
  check(
    "legacy authority form fails as a media source (regression backdrop)",
    legacyResult?.event === "error" && legacyResult.code === 4,
    JSON.stringify(legacyResult),
  );

  // 服务层断言走主进程 net.fetch：与 <video> 同一条 protocol.handle 路径，不受页面跨源限制。
  const serviceState = async (url) => {
    try {
      const response = await net.fetch(url, { cache: "no-store" });
      const body = await response.arrayBuffer();
      return {
        status: response.status,
        contentType: response.headers.get("content-type"),
        bytes: body.byteLength,
      };
    } catch (error) {
      return { error: String(error) };
    }
  };

  // 4) 负向：未登记包、被 Chromium 折叠的路径上跳、清空登记后一律加载失败。
  const negative = [
    {
      label: "unregistered pack",
      src: pet.buildDesktopPetVideoClipUrl("custom:not-registered", idleRelative),
    },
    {
      label: "dot-dot path",
      src: `${schemePrefix}${pet.DESKTOP_PET_VIDEO_CLIP_URL_HOST}/${encodeURIComponent(packId)}/../pet.json`,
    },
    {
      label: "encoded dot-dot path",
      src: `${schemePrefix}${pet.DESKTOP_PET_VIDEO_CLIP_URL_HOST}/${encodeURIComponent(packId)}/%2e%2e/pet.json`,
    },
  ];
  const rejected = await runProbe(
    window,
    negative.map((item) => ({ ...item })),
  );
  for (const result of rejected.results) {
    check(
      `rejected: ${result.label}`,
      result.event === "error",
      JSON.stringify({ event: result.event, code: result.code }),
    );
  }

  // 对照实验：同一页面内，某地址先加载失败（未登记 → 404），随后服务恢复（协议 200），
  // 再加载同一地址。
  // 已知行为（2026-11-25 真机实证，Electron 44.7.0）：Chromium 媒体层不会为该地址重新发起
  // 请求，而是复用失败时缓存的数据，再加载仍失败（DEMUXER_ERROR_COULD_NOT_OPEN）。生产
  // 路径不受影响——预览与播放都是「先登记、后首次请求」，同一页面不会经历「先失败」；
  // 同名包被替换后要重载窗口才看到新内容，也是同一机制。这里记录事实，不计入失败项。
  const copyUrl = pet.buildDesktopPetVideoClipUrl(copyId, copyRelative);
  const beforeRegister = await runProbe(window, [{ label: "copy before register", src: copyUrl }]);
  check(
    "unregistered clip fails to load on first attempt",
    beforeRegister.results[0]?.event === "error",
    JSON.stringify(beforeRegister.results[0]),
  );
  await pet.resolvePetConfiguration({ desktopPetCharacter: copyId }, library);
  const copyService = await serviceState(copyUrl);
  check(
    "protocol serves the clip once its pack is registered",
    copyService.status === 200,
    JSON.stringify(copyService),
  );
  const afterRegister = await runProbe(window, [{ label: "copy after register", src: copyUrl }]);
  console.log(
    `INFO  同一页面内地址先失败、服务恢复后再加载（已知 Chromium 行为，不计入判定）  — ${JSON.stringify(afterRegister.results[0])}`,
  );

  pet.revokeDesktopPetVideoPackRoots();
  const revokedService = await serviceState(idleUrl);
  check(
    "protocol returns 404 after registrations are cleared",
    revokedService.status === 404,
    JSON.stringify(revokedService),
  );
  const afterRevoke = await runProbe(window, [{ label: "idle after revoke", src: idleUrl }]);
  const revoked = afterRevoke.results[0];
  check(
    "idle clip stops loading after registrations are cleared",
    revoked?.event === "error",
    JSON.stringify(revoked && { event: revoked.event, code: revoked.code }),
  );
  // 控制器销毁后设置页若仍在预览：预览链路重新装配（重新登记），协议随即恢复服务。
  await pet.resolvePetConfiguration({ desktopPetCharacter: packId }, library);
  const restoredService = await serviceState(idleUrl);
  check(
    "protocol serves the clip again once the preview path re-registers the pack",
    restoredService.status === 200 && restoredService.bytes === idleBytes,
    JSON.stringify(restoredService),
  );

  // 5) 协议响应旁证：有记录时核对状态码、MIME 与字节长度。
  const idleResponses = observedResponses.filter((entry) => entry.url === idleUrl);
  if (idleResponses.length === 0) {
    console.log("INFO  webRequest 未记录到 drora-pet 响应（不影响判定，以 <video> 结果为准）");
  } else {
    const first = idleResponses[0];
    check(
      "protocol response is 200 video/webm with the source byte length",
      first.statusCode === 200 &&
        first.contentType === "video/webm" &&
        Number(first.contentLength) === idleBytes,
      JSON.stringify({ ...first, url: undefined, expectedBytes: idleBytes, idleSha256: idleSha }),
    );
  }

  // 6) 真实宠物窗口：真实 preload 产物 + 浮层文档 + configure IPC，与生产窗口同一条链路。
  // 窗口保持隐藏；隐藏时生产播放器会暂停播放（setHidden），所以这里验证的是「配置接管 +
  // 首帧解码 + 命中回读」，播放推进（问候回落、循环、状态切换）由浏览器验收 fixture 与
  // 真机目视覆盖。新窗口是独立的渲染进程，不受前面窗口里「失败地址记忆」的影响。
  // 生产宠物浮层同样以 data: 文档加载（desktopPetWindow.createNative）。
  const overlayHtml = pet.desktopPetOverlayContent("zh-CN");
  const overlayUrl = `data:text/html;charset=utf-8,${encodeURIComponent(overlayHtml)}`;
  const { window: petWindow, issues: petWindowIssues } = openPetWindow(preloadBundle);
  await petWindow.loadURL(overlayUrl);
  // 与生产同一个 IPC 通道、同一份装配产物。
  petWindow.webContents.send(contract.channels.configure, configuration);
  const petState = await waitForPetWindowReady(petWindow);
  if (!petState) {
    const last = await executeIn(petWindow, petWindowSnapshot).catch((error) => ({
      error: String(error),
    }));
    petWindowIssues.push(`window never became ready; last snapshot ${JSON.stringify(last)}`);
  }
  reportPetWindowIssues("真实宠物窗口诊断（视频包）", petWindowIssues);
  const activeClip = (petState?.videos ?? []).find((video) => video.visible);
  check(
    "real pet window: configure succeeds through the real preload",
    petState?.ready === "true",
    JSON.stringify(petState && { ready: petState.ready, state: petState.state }),
  );
  check(
    "real pet window: a clip element is visible with the decoded frame size",
    Boolean(activeClip) &&
      activeClip.width === configuration.videoWidth &&
      activeClip.height === configuration.videoHeight,
    JSON.stringify(petState?.videos),
  );
  check(
    "real pet window: the clip element loads in CORS mode",
    activeClip?.crossOrigin === "anonymous",
    String(activeClip?.crossOrigin),
  );
  const petReadback = await executeIn(petWindow, petWindowReadback);
  check(
    "real pet window: frame readback in the overlay document is origin-clean",
    petReadback.error == null && petReadback.opaque > 0 && petReadback.transparent > 0,
    JSON.stringify(petReadback),
  );
  petWindow.destroy();

  // 7) 同一 preload 产物下的精灵对照：预加载脚本能否加载与包的种类无关。2026-11-25 之前
  // 它从主进程扩展入口取一个函数，产物因此带上 @drora/services/node，在沙箱里加载即抛
  // module not found，精灵宠物窗口同样是空的。这里只验证「预加载脚本加载成功并完成配置」，
  // 不验证画面。
  const { window: spriteWindow, issues: spriteIssues } = openPetWindow(preloadBundle);
  await spriteWindow.loadURL(overlayUrl);
  spriteWindow.webContents.send(contract.channels.configure, {
    id: pet.DESKTOP_PET_BUILTINS[0].id,
    image: tinyAtlasDataUrl(),
    columns: 8,
    rows: 9,
    width: contract.defaultSize,
    height: Math.ceil((contract.defaultSize * 208) / 192),
    spriteVersionNumber: 1,
    badgeCorner: configuration.badgeCorner,
    tracks: pet.codexPetTracks(),
  });
  const spriteState = await waitForPetWindowReady(spriteWindow);
  if (!spriteState) spriteIssues.push("window never became ready");
  reportPetWindowIssues("真实宠物窗口诊断（精灵对照）", spriteIssues);
  check(
    "real pet window: a sprite pack also comes back through the same preload",
    spriteState?.ready === "true",
    JSON.stringify(spriteState && { ready: spriteState.ready, state: spriteState.state }),
  );
  spriteWindow.destroy();

  window.destroy();
  return checks.every((entry) => entry.pass) ? 0 : 1;
}

let settled = false;
const finish = (code) => {
  if (settled) return;
  settled = true;
  try {
    rmSync(workDirectory, { recursive: true, force: true });
  } catch {
    // Electron 仍可能占用 userData 内文件；临时目录留在系统 tmp 由系统清理。
  }
  app.exit(code);
};

const watchdog = setTimeout(() => {
  console.error("[pet-video-protocol-smoke] 超时未完成");
  finish(2);
}, SCRIPT_TIMEOUT_MS);

main()
  .then((code) => {
    clearTimeout(watchdog);
    finish(code);
  })
  .catch((error) => {
    clearTimeout(watchdog);
    console.error("[pet-video-protocol-smoke] 脚本执行出错：", error);
    finish(2);
  });
