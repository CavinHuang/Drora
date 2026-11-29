// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TID_MODEL_CAPABILITY_TOGGLE, testId } from "@drora/shared/test-ids";

/**
 * 模型能力条目表单守护（specs/model-capabilities.md §5.1 字段表；MC-5 可测部分）：
 * - detail 按 purpose 分派渲染（purpose → 表单）；
 * - 开关/字段写路径唯一经 useModelCapabilities.update（capabilities 面）；
 * - baseUrl 连接区模式：明文非本机地址阻止写入 + 行内警告分型（unparseable/insecure）；
 * - 服务缺席 fail-closed：档案是本机桌面 Host 事实，远端上下文呈现不可用态零写入。
 * 分歧台账 83（2026-11-29）：asr/tts 随语音自研实现撤销，相关表单测试随实现移除；
 * 更早的 Jev/embedding 表单测试随 P7 移除。
 */

// radix Select 内容挂载需要（jsdom 缺失）。
window.HTMLElement.prototype.scrollIntoView = () => undefined;
window.HTMLElement.prototype.hasPointerCapture = () => false;
window.HTMLElement.prototype.setPointerCapture = () => undefined;
window.HTMLElement.prototype.releasePointerCapture = () => undefined;

const { capabilityState, updateMock, stableServices, controllerState, providerFixture } =
  vi.hoisted(() => {
    const updateMock = vi.fn(async (_params: Record<string, unknown>) => {
      return {
        schemaVersion: 2,
        capabilities: capabilityState.current,
        migratedFromLegacySettings: false,
      };
    });
    const capabilityState = {
      current: {
        "image-generation": { enabled: false, providerRef: "", modelId: "", baseUrlOverride: "" },
      },
    };
    // useModelCapabilities mock 的 controller 形状开关（unavailable 用例切 service=null）。
    const controllerState = { serviceAvailable: true };
    // §13：供应商卡视图 fixture（供应商下拉数据源）。
    const providerFixture = {
      current: { providers: [] as Array<Record<string, unknown>>, revision: 1 },
    };
    const stableServices = {
      providerSettingsService: {
        getView: async () => providerFixture.current,
        onDidChange: () => ({ dispose: () => undefined }),
      },
    };
    return { capabilityState, updateMock, stableServices, controllerState, providerFixture };
  });

vi.mock("@/hooks/useServices.js", () => ({
  useServices: () => stableServices,
  useOptionalServices: () => stableServices,
}));

vi.mock("@/hooks/useModelCapabilities.js", () => ({
  useModelCapabilities: () =>
    controllerState.serviceAvailable
      ? {
          capabilities: capabilityState.current,
          loading: false,
          error: null,
          service: {},
          update: updateMock,
        }
      : { capabilities: null, loading: false, error: null, service: null, update: updateMock },
}));

vi.mock("@/i18n/IntlProvider.js", () => ({
  useDroraIntl: () => ({
    intl: { formatMessage: ({ id }: { id: string }) => id },
    locale: "zh-CN",
  }),
}));

const { ModelCapabilityDetail } = await import("./ModelCapabilityDetail.js");

// MC-5「双语 i18n 无缺 key」：模型能力命名空间（settings.modelCapab*）双语键集一致。
import enUS from "@/i18n/locales/en-US.js";
import zhCN from "@/i18n/locales/zh-CN.js";

describe("模型能力 i18n 双语配齐（MC-5）", () => {
  it("settings.modelCapab* 键集 zh-CN/en-US 一致且非空", () => {
    const pick = (dict: Record<string, string>) =>
      Object.keys(dict)
        .filter((key) => key.startsWith("settings.modelCapab"))
        .sort();
    const zhKeys = pick(zhCN);
    const enKeys = pick(enUS);
    expect(zhKeys.length).toBeGreaterThan(0);
    expect(enKeys).toEqual(zhKeys);
    for (const key of zhKeys) {
      expect(zhCN[key], `zh-CN ${key}`).toBeTruthy();
      expect(enUS[key], `en-US ${key}`).toBeTruthy();
    }
  });
});

function resetCapabilities(): void {
  capabilityState.current = {
    "image-generation": { enabled: false, providerRef: "", modelId: "", baseUrlOverride: "" },
  };
  providerFixture.current = { providers: [], revision: 1 };
  updateMock.mockClear();
  controllerState.serviceAvailable = true;
}

beforeEach(() => {
  resetCapabilities();
});

afterEach(() => {
  cleanup();
});

describe("ModelCapabilityDetail 分派与不可用态（MC-5）", () => {
  it("条目按 purpose 分派渲染（detail 标题 + 表单面；台账 83 后一条目）", () => {
    render(<ModelCapabilityDetail purpose="image-generation" />);
    expect(screen.getByText("settings.modelCapability.detail.imageGeneration.title")).toBeTruthy();
    expect(
      screen.getByTestId(testId(TID_MODEL_CAPABILITY_TOGGLE, "image-generation")),
    ).toBeTruthy();
  });

  it("服务缺席（远端 workspace 等）→ 不可用态 + 零表单写入（fail-closed，spec §4）", () => {
    controllerState.serviceAvailable = false;
    render(<ModelCapabilityDetail purpose="image-generation" />);
    expect(screen.getByText("settings.modelCapability.unavailable")).toBeTruthy();
    expect(updateMock).not.toHaveBeenCalled();
  });
});

describe("图像生成条目（image-generation；仅档案配置面，工具链路属批次三）", () => {
  it("开关 + baseUrl（datalist 预设）+ 模型 id 写档案面", async () => {
    render(<ModelCapabilityDetail purpose="image-generation" />);
    fireEvent.click(screen.getByTestId(testId(TID_MODEL_CAPABILITY_TOGGLE, "image-generation")));
    await waitFor(() => {
      expect(updateMock).toHaveBeenCalledWith({
        capabilities: { "image-generation": { enabled: true } },
      });
    });
    expect(screen.getByTestId("model-capability-base-url-input-image-generation")).toBeTruthy();
    const list = document.querySelector(
      "datalist#model-capability-image-base-url-presets",
    ) as HTMLDataListElement | null;
    expect(list).not.toBeNull();
    expect(list?.options.length).toBe(2);
  });
});

describe("baseUrl 连接区校验", () => {
  it("合法 https：onBlur 写入 capabilities 面", async () => {
    render(<ModelCapabilityDetail purpose="image-generation" />);
    const input = screen.getByTestId("model-capability-base-url-input-image-generation");
    fireEvent.change(input, { target: { value: "https://api.siliconflow.cn/v1" } });
    fireEvent.blur(input);
    await waitFor(() => {
      expect(updateMock).toHaveBeenCalledWith({
        capabilities: { "image-generation": { baseUrlOverride: "https://api.siliconflow.cn/v1" } },
      });
    });
  });

  it("明文非本机地址：阻止写入 + 行内警告", () => {
    render(<ModelCapabilityDetail purpose="image-generation" />);
    const input = screen.getByTestId("model-capability-base-url-input-image-generation");
    fireEvent.change(input, { target: { value: "http://api.example.com/v1" } });
    fireEvent.blur(input);
    expect(updateMock).not.toHaveBeenCalledWith(
      expect.objectContaining({
        capabilities: { "image-generation": { baseUrlOverride: "http://api.example.com/v1" } },
      }),
    );
    expect(screen.getByTestId("model-capability-base-url-warning").textContent).toContain(
      "insecureWarning",
    );
  });

  it("无法解析的地址：unparseable 警告分型", () => {
    render(<ModelCapabilityDetail purpose="image-generation" />);
    const input = screen.getByTestId("model-capability-base-url-input-image-generation");
    fireEvent.change(input, { target: { value: "not-a-url" } });
    fireEvent.blur(input);
    expect(screen.getByTestId("model-capability-base-url-warning").textContent).toContain(
      "unparseableWarning",
    );
  });
});
