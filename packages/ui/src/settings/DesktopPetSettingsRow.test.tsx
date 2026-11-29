// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import zhCNMessages from "@/i18n/locales/zh-CN.js";
import enUSMessages from "@/i18n/locales/en-US.js";
import { DESKTOP_PET_BUILTINS, DESKTOP_PET_CONTRACT as C } from "@drora/shared";
import type {
  DesktopPetLibraryEntry,
  DesktopPetLibraryResult,
  DesktopPetPreviewConfiguration,
  DesktopPetVideoPreviewConfiguration,
} from "@drora/shared";

/**
 * DesktopPetSettingsRow 桌宠设置行守护（specs/desktop-pet-video-packs.md 验收矩阵
 * 「settings preview bounded, both kinds listed uniformly, zh/en → ui tests」行；
 * spec §Settings UI / §Bundled video built-in）：
 * - 两种 kind 在选宠列表一视同仁：同一 listbox、同一排序规则（内置序 + 目录序）、
 *   视频包条目的名称与选中态和精灵包完全同构；
 * - 内置视频包 dayu 按 bundledVideoPackAvailable 门控透出（不可达隐藏防「radio 选中
 *   却静默回落 Violet」），旧 wire 数据缺省不隐藏；
 * - zh/en 双语标签：内置条目按 locale 取 nameZh/nameEn；settings.desktopPet.* 命名
 *   空间两语言键集合逐键一致（unavailable 占位与 upgrade 入口都有真实文案）；
 * - v1→v2 升级入口按 kind 判别：视频包条目即使 spriteVersionNumber=1（解析占位）
 *   也永不渲染升级按钮；精灵包与缺省 kind（旧 catalog wire 数据）正常渲染；
 * - 视频预览不可加载时 onError 切换为可见占位（settings.desktopPet.unavailable）
 *   而非空白 <video>；预览对象更换时复位重试、同一对象重渲染不复位；
 * - 预览有界：preload="metadata"、不自动播放、尺寸钉在 preview.width/height；
 * - 预览载荷形状（publication 层）：剪辑 URL 是 drora-pet:// 引用（契约单源
 *   DESKTOP_PET_CONTRACT.scheme），无内联字节/无 data:/无空白，长度受契约上限约束。
 */

// radix Select 内容挂载需要（jsdom 缺失；与 VoiceSection.test.tsx 同款）。
window.HTMLElement.prototype.scrollIntoView = () => undefined;
window.HTMLElement.prototype.hasPointerCapture = () => false;
window.HTMLElement.prototype.setPointerCapture = () => undefined;
window.HTMLElement.prototype.releasePointerCapture = () => undefined;

const mocks = vi.hoisted(() => {
  // useDesktopPetLibrary 的桩：catalog/preview 由用例就地赋值（rerender 后生效）。
  const run = vi.fn(async () => undefined);
  const library = {
    current: {
      catalog: null as DesktopPetLibraryResult | null,
      preview: undefined as DesktopPetPreviewConfiguration | undefined,
      busy: false,
      error: false,
      run,
      supported: true,
    },
  };
  // IntlProvider 的桩：locale 可切换；formatMessage 用真实词条使断言落在产品文案上。
  const locale = { current: "zh-CN" };
  return { library, locale, run };
});

vi.mock("@/hooks/useDesktopPetLibrary.js", () => ({
  useDesktopPetLibrary: () => mocks.library.current,
}));

vi.mock("@/i18n/IntlProvider.js", () => ({
  useDroraIntl: () => {
    const messages = (
      mocks.locale.current.startsWith("zh") ? zhCNMessages : enUSMessages
    ) as Record<string, string>;
    return {
      intl: {
        formatMessage: ({ id }: { id: string }, values?: Record<string, string | number>) => {
          let message: string = messages[id] ?? id;
          if (values) {
            for (const [key, value] of Object.entries(values)) {
              message = message.replaceAll(`{${key}}`, String(value));
            }
          }
          return message;
        },
      },
      locale: mocks.locale.current,
    };
  },
}));

const { DesktopPetSettingsRow } = await import("./DesktopPetSettingsRow.js");

// ---------- fixture 构造 ----------

function libraryEntry(
  overrides: Partial<DesktopPetLibraryEntry> & { id: string; displayName: string },
): DesktopPetLibraryEntry {
  return {
    description: null,
    spriteVersionNumber: 1,
    updatedAt: 0,
    ...overrides,
  };
}

/** 精灵包与视频包自定义条目各一（kind 均显式携带，spec 的判别字段）。 */
function mixedCatalog(bundledVideoPackAvailable = true): DesktopPetLibraryResult {
  return {
    directoryPath: "/pets",
    errors: [],
    bundledVideoPackAvailable,
    pets: [
      libraryEntry({ id: "custom:mochi", displayName: "摩奇 · 精灵包", kind: C.kind.spritesheet }),
      libraryEntry({ id: "custom:mochi-video", displayName: "摩奇 · 动效包", kind: C.kind.video }),
    ],
  };
}

/** 视频预览：idle 剪辑走 drora-pet:// 引用（URL 经契约 scheme 常量拼装，不手写字面量）。 */
function videoPreview(): DesktopPetVideoPreviewConfiguration {
  return {
    id: "custom:mochi-video",
    clips: {
      idle: { url: `${C.scheme}://custom:mochi-video/anims/idle.webm`, mirror: false },
    },
    contentRect: { x: 0, y: 0, width: 480, height: 480 },
    videoWidth: 512,
    videoHeight: 512,
    width: 112,
    height: 112,
  };
}

function spritePreview(): DesktopPetPreviewConfiguration {
  return {
    id: "custom:mochi",
    image: `${C.scheme}://custom:mochi/spritesheet.webp`,
    columns: 8,
    rows: 9,
    width: 112,
    height: 112,
  };
}

type RowProps = Parameters<typeof DesktopPetSettingsRow>[0];

function renderRow(props: Partial<RowProps> = {}) {
  return render(
    <DesktopPetSettingsRow
      checked
      character="violet"
      onChange={vi.fn()}
      onCharacterChange={vi.fn()}
      onSizeChange={vi.fn()}
      onUpgradePet={vi.fn()}
      {...props}
    />,
  );
}

function openCharacterSelect(): void {
  fireEvent.pointerDown(screen.getByTestId("desktop-pet-character"), {
    button: 0,
    ctrlKey: false,
    pointerId: 1,
    pointerType: "mouse",
  });
}

beforeEach(() => {
  mocks.locale.current = "zh-CN";
  mocks.run.mockReset();
  mocks.run.mockImplementation(async () => undefined);
  mocks.library.current = {
    catalog: mixedCatalog(),
    preview: undefined,
    busy: false,
    error: false,
    run: mocks.run,
    supported: true,
  };
});

afterEach(() => {
  cleanup();
});

// ---------- 1. 两种 kind 一视同仁（名称/排序/选中态） ----------

describe("DesktopPetSettingsRow 选宠列表两种 kind 一视同仁", () => {
  it("精灵包与视频包条目同处一个 listbox、按「内置序 + 目录序」统一排序，名称同构透出", () => {
    renderRow();
    openCharacterSelect();
    const listboxes = screen.getAllByRole("listbox");
    // 统一列表：不做 kind 分组/分区。
    expect(listboxes).toHaveLength(1);
    const options = within(listboxes[0]!).getAllByRole("option");
    const labels = options.map((option) => option.textContent);
    // 内置 4 精灵 + 内置 1 视频（bundledVideoPackAvailable=true 透出）+ 目录 2 自定义
    //（精灵/视频按目录原序混排，不因 kind 重排或隐藏）。
    expect(labels).toEqual([
      DESKTOP_PET_BUILTINS[0].nameZh,
      DESKTOP_PET_BUILTINS[1].nameZh,
      DESKTOP_PET_BUILTINS[2].nameZh,
      DESKTOP_PET_BUILTINS[3].nameZh,
      DESKTOP_PET_BUILTINS[4].nameZh,
      "摩奇 · 精灵包",
      "摩奇 · 动效包",
    ]);
  });

  it("选中视频包条目：触发器显示其名称、选项呈选中态，与选中精灵包完全同构", () => {
    const harness = renderRow({ character: "custom:mochi-video" });
    // 关闭态触发器即回显所选条目名称（radix bubbleSelect）。
    expect(screen.getByTestId("desktop-pet-character").textContent).toContain("摩奇 · 动效包");
    openCharacterSelect();
    const options = within(screen.getByRole("listbox")).getAllByRole("option");
    const videoOption = options.find((option) => option.textContent === "摩奇 · 动效包");
    const spriteOption = options.find((option) => option.textContent === "摩奇 · 精灵包");
    expect(videoOption?.getAttribute("data-state")).toBe("checked");
    expect(spriteOption?.getAttribute("data-state")).toBe("unchecked");
    // 对照：选中精灵包条目时同样回显，两者无差异处理。
    harness.rerender(
      <DesktopPetSettingsRow
        checked
        character="custom:mochi"
        onChange={vi.fn()}
        onCharacterChange={vi.fn()}
        onSizeChange={vi.fn()}
      />,
    );
    expect(screen.getByTestId("desktop-pet-character").textContent).toContain("摩奇 · 精灵包");
  });

  it("内置视频包按 bundledVideoPackAvailable 门控：false 隐藏、缺省（旧 wire 数据）不隐藏", () => {
    // 三个可见性状态相互独立，逐阶段独立挂载（radix Select 开态跨多次 rerender 的
    // jsdom 交互会打乱 root 生命周期，不复用 harness）。
    let harness = renderRow();
    openCharacterSelect();
    expect(
      within(screen.getByRole("listbox")).getByText(DESKTOP_PET_BUILTINS[4].nameZh),
    ).toBeTruthy();
    harness.unmount();

    // 不可达：隐藏内置视频条目（防「radio 显示选中却静默回落 Violet」），其余条目不变。
    mocks.library.current.catalog = mixedCatalog(false);
    harness = renderRow();
    openCharacterSelect();
    const options = within(screen.getByRole("listbox")).getAllByRole("option");
    const labels = options.map((option) => option.textContent);
    expect(labels).not.toContain(DESKTOP_PET_BUILTINS[4].nameZh);
    expect(labels).toContain(DESKTOP_PET_BUILTINS[0].nameZh);
    harness.unmount();

    // 旧 catalog wire 数据无该字段：缺省按「未知」处理，不据此隐藏。
    const legacy = mixedCatalog();
    delete (legacy as { bundledVideoPackAvailable?: boolean }).bundledVideoPackAvailable;
    mocks.library.current.catalog = legacy;
    harness = renderRow();
    openCharacterSelect();
    expect(
      within(screen.getByRole("listbox")).getByText(DESKTOP_PET_BUILTINS[4].nameZh),
    ).toBeTruthy();
  });
});

// ---------- 2. zh/en 双语标签 ----------

describe("DesktopPetSettingsRow zh/en 双语标签", () => {
  it("zh locale：内置条目取 nameZh（含内置视频包 dayu）", () => {
    mocks.locale.current = "zh-CN";
    renderRow();
    openCharacterSelect();
    const listbox = screen.getByRole("listbox");
    expect(within(listbox).getByText("大肥鱼 · 鲸鱼娘")).toBeTruthy();
    expect(within(listbox).getByText("紫罗兰 · 小猫")).toBeTruthy();
    expect(within(listbox).queryByText("Dayu")).toBeNull();
  });

  it("en locale：同一列表切换为 nameEn，中文名不再出现", () => {
    const harness = renderRow();
    mocks.locale.current = "en-US";
    harness.rerender(
      <DesktopPetSettingsRow
        checked
        character="violet"
        onChange={vi.fn()}
        onCharacterChange={vi.fn()}
        onSizeChange={vi.fn()}
      />,
    );
    openCharacterSelect();
    const listbox = screen.getByRole("listbox");
    expect(within(listbox).getByText("Dayu")).toBeTruthy();
    expect(within(listbox).getByText("Violet the cat")).toBeTruthy();
    expect(within(listbox).queryByText("大肥鱼 · 鲸鱼娘")).toBeNull();
    expect(within(listbox).queryByText("紫罗兰 · 小猫")).toBeNull();
  });

  it("settings.desktopPet.* 命名空间 zh/en 键集合逐键一致（unavailable/upgrade 均有真实文案）", () => {
    const prefix = "settings.desktopPet";
    const zhKeys = Object.keys(zhCNMessages)
      .filter((key) => key.startsWith(prefix))
      .sort();
    const enKeys = Object.keys(enUSMessages)
      .filter((key) => key.startsWith(prefix))
      .sort();
    expect(zhKeys.length).toBeGreaterThanOrEqual(19);
    expect(enKeys).toEqual(zhKeys);
    for (const key of ["settings.desktopPet.unavailable", "settings.desktopPet.upgrade"]) {
      expect(typeof zhCNMessages[key]).toBe("string");
      expect((zhCNMessages[key] as string).length).toBeGreaterThan(0);
      expect(typeof enUSMessages[key]).toBe("string");
      expect((enUSMessages[key] as string).length).toBeGreaterThan(0);
    }
  });
});

// ---------- 3. v1→v2 升级入口按 kind 判别 ----------

describe("DesktopPetSettingsRow v1→v2 升级入口 kind 判别", () => {
  it("选中视频包条目（spriteVersionNumber=1 解析占位）→ 永不渲染升级按钮；删除入口照常", () => {
    renderRow({ character: "custom:mochi-video" });
    // 视频包条目 spriteVersionNumber 恒为 1（解析占位）：若仅按版本号判断会对视频包
    // 渲染必然失败的升级按钮——kind 判别必须压过版本号（specs/desktop-pet-video-packs.md）。
    expect(screen.queryByTestId("desktop-pet-upgrade")).toBeNull();
    // 一视同仁的另一面：custom 专属的删除入口对视频包照常可用。
    expect(screen.getByRole("button", { name: "删除" })).toBeTruthy();
  });

  it("对照：选中精灵包条目（v1）→ 渲染升级按钮，点按走 prepare-upgrade", async () => {
    renderRow({ character: "custom:mochi" });
    const upgrade = screen.getByTestId("desktop-pet-upgrade");
    fireEvent.click(upgrade);
    await waitFor(() => {
      expect(mocks.run).toHaveBeenCalledWith({ action: "prepare-upgrade", id: "custom:mochi" });
    });
    // run 返回无 upgrade 结果 → 不触发 onUpgradePet 回调。
    expect(mocks.run).toHaveBeenCalledTimes(1);
  });

  it("缺省 kind（旧 catalog wire 数据）+ v1 → 按精灵向后兼容渲染升级按钮", () => {
    const legacy = mixedCatalog();
    delete (legacy.pets[0] as { kind?: string }).kind;
    mocks.library.current.catalog = legacy;
    renderRow({ character: "custom:mochi" });
    expect(screen.getByTestId("desktop-pet-upgrade")).toBeTruthy();
  });
});

// ---------- 4. 预览不可加载 → 可见占位（onError 兜底） ----------

describe("DesktopPetSettingsRow 视频预览 onError 兜底", () => {
  it("加载失败 → 可见占位（settings.desktopPet.unavailable 真实文案）替代空白 <video>", async () => {
    mocks.library.current.preview = videoPreview();
    const harness = renderRow({ character: "custom:mochi-video" });
    const previewArea = screen.getByTestId("desktop-pet-preview");
    const video = previewArea.querySelector("video");
    expect(video).toBeTruthy();
    expect(screen.queryByTestId("desktop-pet-preview-unavailable")).toBeNull();
    // jsdom 无解码器：手动派发 error（stub onError）。
    await act(async () => {
      fireEvent.error(video!);
    });
    await waitFor(() => {
      expect(screen.getByTestId("desktop-pet-preview-unavailable")).toBeTruthy();
    });
    expect(screen.getByTestId("desktop-pet-preview").textContent).toContain("宠物不可用");
    expect(screen.getByTestId("desktop-pet-preview").querySelector("video")).toBeNull();
    // 同一 preview 对象重渲染不复位（失败态持续，不闪回空白 <video>）。
    harness.rerender(
      <DesktopPetSettingsRow
        checked
        character="custom:mochi-video"
        onChange={vi.fn()}
        onCharacterChange={vi.fn()}
        onSizeChange={vi.fn()}
      />,
    );
    expect(screen.getByTestId("desktop-pet-preview-unavailable")).toBeTruthy();
  });

  it("预览对象更换 → 失败态复位重试（重新渲染 <video>）", async () => {
    mocks.library.current.preview = videoPreview();
    const harness = renderRow({ character: "custom:mochi-video" });
    await act(async () => {
      fireEvent.error(screen.getByTestId("desktop-pet-preview").querySelector("video")!);
    });
    await waitFor(() => {
      expect(screen.getByTestId("desktop-pet-preview-unavailable")).toBeTruthy();
    });
    // 换角色/重新 list 产出新 preview 对象 → 复位重试。
    mocks.library.current.preview = {
      ...videoPreview(),
      clips: {
        idle: { url: `${C.scheme}://custom:mochi-video/anims/idle.webm`, mirror: true },
      },
    };
    harness.rerender(
      <DesktopPetSettingsRow
        checked
        character="custom:mochi-video"
        onChange={vi.fn()}
        onCharacterChange={vi.fn()}
        onSizeChange={vi.fn()}
      />,
    );
    await waitFor(() => {
      expect(screen.queryByTestId("desktop-pet-preview-unavailable")).toBeNull();
    });
    expect(screen.getByTestId("desktop-pet-preview").querySelector("video")).toBeTruthy();
  });

  it("预览有界：preload=metadata、无自动播放、渲染尺寸钉在 preview.width/height", () => {
    mocks.library.current.preview = videoPreview();
    renderRow({ character: "custom:mochi-video" });
    const video = screen.getByTestId("desktop-pet-preview").querySelector("video");
    expect(video?.getAttribute("preload")).toBe("metadata");
    // spec：暂停首帧或短视频预览，永不无界 autoplay。
    expect(video?.hasAttribute("autoplay")).toBe(false);
    // React 对 muted/playsInline 走 DOM property 而非 attribute（jsdom getAttribute 恒 null）。
    expect((video as HTMLVideoElement | null)?.muted).toBe(true);
    expect((video as HTMLVideoElement | null)?.playsInline).toBe(true);
    expect(video?.style.width).toBe("112px");
    expect(video?.style.height).toBe("112px");
  });

  it("精灵预览分支逐字保持：无 <video>、无占位，走背景图切片", () => {
    mocks.library.current.preview = spritePreview();
    renderRow({ character: "custom:mochi" });
    const previewArea = screen.getByTestId("desktop-pet-preview");
    expect(previewArea.querySelector("video")).toBeNull();
    expect(screen.queryByTestId("desktop-pet-preview-unavailable")).toBeNull();
    const sprite = previewArea.querySelector("div.bg-no-repeat") as HTMLElement;
    expect(sprite).toBeTruthy();
    expect(sprite.style.backgroundImage).toContain(`${C.scheme}://custom:mochi/spritesheet.webp`);
  });
});

// ---------- 5. 预览载荷形状：URL 引用，不内联字节（publication 层） ----------

describe("DesktopPetSettingsRow 预览载荷引用 URL 不内联字节", () => {
  it("剪辑 URL 走契约 scheme 单源，渲染 src 即载荷引用；载荷无 data:/base64、长度有界", () => {
    // 契约键单源：scheme 字面量只出自 DESKTOP_PET_CONTRACT（specs/desktop-pet-video-packs.md）。
    expect(C.scheme).toBe("drora-pet");
    const preview = videoPreview();
    const payload = JSON.stringify(preview);
    const idleUrl = preview.clips.idle!.url;
    // 引用形状：专属 scheme、无空白、长度受契约上限（shared desktopPet.ts 剪辑 URL 约束镜像）。
    expect(idleUrl.startsWith(`${C.scheme}://`)).toBe(true);
    expect(idleUrl).not.toMatch(/\s/u);
    expect(idleUrl.length).toBeLessThanOrEqual(2048);
    // 不内联字节：载荷无 data: URI、无 base64 块，整体远小于任何视频字节量级。
    expect(payload).not.toContain("data:");
    expect(payload).not.toContain("base64");
    expect(payload.length).toBeLessThan(1024);

    mocks.library.current.preview = preview;
    renderRow({ character: "custom:mochi-video" });
    const video = screen.getByTestId("desktop-pet-preview").querySelector("video");
    // UI 消费的是载荷里的 URL 引用（src 属性逐字相等），不是解码后的字节。
    expect(video?.getAttribute("src")).toBe(idleUrl);
  });
});
