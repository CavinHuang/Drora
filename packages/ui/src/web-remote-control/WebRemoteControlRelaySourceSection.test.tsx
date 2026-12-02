// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * WebRemoteControlRelaySourceSection 交互守护（specs/relay-v2-server.md §8.7）：
 * - 默认显式展示分段切换栏，官方直连为缺省选中态，无折叠触发器；
 * - 一键点击自建服务 Tab：自动以 DEFAULT_SELF_HOSTED_RELAY_ORIGIN（https://drora.zukmb.cn）
 *   触发 onBeforeRestart → update → stopWebRemoteControl → onRestart；
 * - 自建模式空地址/非法地址：行内报错且不写设置、不停止、不重启；
 * - 合法地址保存：写设置键 → 停止旧远控 → 触发重启，并记住该自定义地址；
 * - 切回官方直连 Tab：立即以空串哨兵清除设置键并重启。
 */

const { settingsState, updateSettingsMock, stopWebRemoteControlMock } = vi.hoisted(() => {
  const updateSettingsMock = vi.fn(async (patch: Record<string, unknown>) => {
    settingsState.current = { ...settingsState.current, ...patch } as never;
  });
  const settingsState = {
    current: {
      webRemoteControlRelayOrigin: undefined as string | undefined,
    },
  };
  const stopWebRemoteControlMock = vi.fn(async () => undefined);
  return { settingsState, updateSettingsMock, stopWebRemoteControlMock };
});

vi.mock("@/hooks/useSettingService.js", () => ({
  useSettings: () => ({
    settings: settingsState.current,
    update: (patch: Record<string, unknown>) => updateSettingsMock(patch),
  }),
}));

vi.mock("@/hooks/usePlatform.js", () => ({
  usePlatform: () => ({
    stopWebRemoteControl: stopWebRemoteControlMock,
  }),
}));

vi.mock("@/i18n/IntlProvider.js", () => ({
  useDroraIntl: () => ({
    intl: { formatMessage: ({ id }: { id: string }) => id },
    locale: "zh-CN",
  }),
}));

vi.mock("@/components/ui/toast.js", () => ({
  toast: vi.fn(),
}));

const { DEFAULT_SELF_HOSTED_RELAY_ORIGIN, WebRemoteControlRelaySourceSection } =
  await import("./WebRemoteControlRelaySourceSection.js");

function renderSection({
  onBeforeRestart = vi.fn(),
  onRestart = vi.fn(),
  onlyWhenCustom,
}: {
  onBeforeRestart?: () => void;
  onRestart?: () => void;
  onlyWhenCustom?: boolean;
} = {}) {
  return render(
    <WebRemoteControlRelaySourceSection
      onBeforeRestart={onBeforeRestart}
      onRestart={onRestart}
      onlyWhenCustom={onlyWhenCustom}
    />,
  );
}

function expectTabSelected(testId: string, selected: boolean): void {
  expect(screen.getByTestId(testId).getAttribute("aria-selected")).toBe(
    selected ? "true" : "false",
  );
}

beforeEach(() => {
  window.localStorage.clear();
  settingsState.current = { webRemoteControlRelayOrigin: undefined };
  updateSettingsMock.mockClear();
  stopWebRemoteControlMock.mockClear();
});

afterEach(() => {
  cleanup();
});

describe("WebRemoteControlRelaySourceSection", () => {
  it("默认显式展示分段切换栏，官方直连为缺省选中态且隐藏自建输入框", () => {
    renderSection();

    expect(screen.queryByTestId("web-remote-control-relay-source-trigger")).toBeNull();
    expectTabSelected("web-remote-control-relay-source-tab-official", true);
    expectTabSelected("web-remote-control-relay-source-tab-custom", false);
    expect(screen.queryByTestId("web-remote-control-relay-source-origin")).toBeNull();
  });

  it("一键点击自建服务 Tab 自动使用默认自建地址并按顺序切换重启", async () => {
    const onBeforeRestart = vi.fn();
    const onRestart = vi.fn();
    renderSection({ onBeforeRestart, onRestart });

    fireEvent.click(screen.getByTestId("web-remote-control-relay-source-tab-custom"));

    expectTabSelected("web-remote-control-relay-source-tab-custom", true);
    const originInput = screen.getByTestId(
      "web-remote-control-relay-source-origin",
    ) as HTMLInputElement;
    expect(originInput.value).toBe(DEFAULT_SELF_HOSTED_RELAY_ORIGIN);

    await waitFor(() => {
      expect(updateSettingsMock).toHaveBeenCalledWith({
        webRemoteControlRelayOrigin: DEFAULT_SELF_HOSTED_RELAY_ORIGIN,
      });
    });
    await waitFor(() => {
      expect(stopWebRemoteControlMock).toHaveBeenCalled();
    });
    await waitFor(() => {
      expect(onRestart).toHaveBeenCalled();
    });

    const beforeOrder = onBeforeRestart.mock.invocationCallOrder[0] ?? 0;
    const updateOrder = updateSettingsMock.mock.invocationCallOrder[0] ?? 0;
    const stopOrder = stopWebRemoteControlMock.mock.invocationCallOrder[0] ?? 0;
    const restartOrder = onRestart.mock.invocationCallOrder[0] ?? 0;
    expect(beforeOrder).toBeGreaterThan(0);
    expect(updateOrder).toBeGreaterThan(beforeOrder);
    expect(stopOrder).toBeGreaterThan(updateOrder);
    expect(restartOrder).toBeGreaterThan(stopOrder);
  });

  it("已有自建设置时默认选中自建并回填地址", () => {
    settingsState.current = { webRemoteControlRelayOrigin: "https://relay.example.com" };
    renderSection();

    expectTabSelected("web-remote-control-relay-source-tab-custom", true);
    const originInput = screen.getByTestId(
      "web-remote-control-relay-source-origin",
    ) as HTMLInputElement;
    expect(originInput.value).toBe("https://relay.example.com");
  });

  it("自建模式空地址：行内报错，不写设置不停止不重启", async () => {
    settingsState.current = { webRemoteControlRelayOrigin: DEFAULT_SELF_HOSTED_RELAY_ORIGIN };
    const onRestart = vi.fn();
    renderSection({ onRestart });

    fireEvent.change(screen.getByTestId("web-remote-control-relay-source-origin"), {
      target: { value: "   " },
    });
    fireEvent.click(screen.getByTestId("web-remote-control-relay-source-apply"));

    await waitFor(() => {
      expect(screen.queryByTestId("web-remote-control-relay-source-error")).toBeTruthy();
    });
    expect(screen.getByTestId("web-remote-control-relay-source-error").textContent).toContain(
      "webRemoteControl.relaySource.originRequired",
    );
    expect(updateSettingsMock).not.toHaveBeenCalled();
    expect(stopWebRemoteControlMock).not.toHaveBeenCalled();
    expect(onRestart).not.toHaveBeenCalled();
  });

  it("非法地址：行内报错，不写设置", async () => {
    settingsState.current = { webRemoteControlRelayOrigin: DEFAULT_SELF_HOSTED_RELAY_ORIGIN };
    renderSection();

    fireEvent.change(screen.getByTestId("web-remote-control-relay-source-origin"), {
      target: { value: "not a url" },
    });
    fireEvent.click(screen.getByTestId("web-remote-control-relay-source-apply"));

    await waitFor(() => {
      expect(screen.queryByTestId("web-remote-control-relay-source-error")).toBeTruthy();
    });
    expect(screen.getByTestId("web-remote-control-relay-source-error").textContent).toContain(
      "webRemoteControl.relaySource.originInvalid",
    );
    expect(updateSettingsMock).not.toHaveBeenCalled();
    expect(stopWebRemoteControlMock).not.toHaveBeenCalled();
  });

  it("合法自定义地址保存并记住，切回官方后再次切回自建自动恢复该地址", async () => {
    settingsState.current = { webRemoteControlRelayOrigin: DEFAULT_SELF_HOSTED_RELAY_ORIGIN };
    const onRestart = vi.fn();
    renderSection({ onRestart });

    fireEvent.change(screen.getByTestId("web-remote-control-relay-source-origin"), {
      target: { value: " https://relay.example.com/base " },
    });
    fireEvent.click(screen.getByTestId("web-remote-control-relay-source-apply"));

    await waitFor(() => {
      expect(updateSettingsMock).toHaveBeenCalledWith({
        webRemoteControlRelayOrigin: "https://relay.example.com",
      });
    });
    await waitFor(() => {
      expect(onRestart).toHaveBeenCalledTimes(1);
    });

    // 一键切回官方直连：空串哨兵清除设置键
    fireEvent.click(screen.getByTestId("web-remote-control-relay-source-tab-official"));
    await waitFor(() => {
      expect(updateSettingsMock).toHaveBeenCalledWith({ webRemoteControlRelayOrigin: "" });
    });
    await waitFor(() => {
      expect(onRestart).toHaveBeenCalledTimes(2);
    });
    settingsState.current = { webRemoteControlRelayOrigin: undefined };

    // 再次一键点击自建服务：自动带回记住的 https://relay.example.com
    fireEvent.click(screen.getByTestId("web-remote-control-relay-source-tab-custom"));
    await waitFor(() => {
      expect(updateSettingsMock).toHaveBeenLastCalledWith({
        webRemoteControlRelayOrigin: "https://relay.example.com",
      });
    });
    await waitFor(() => {
      expect(onRestart).toHaveBeenCalledTimes(3);
    });
    await act(async () => {});
  });

  it("onlyWhenCustom 在官方模式不渲染，在自建模式渲染", () => {
    const firstRender = renderSection({ onlyWhenCustom: true });
    expect(screen.queryByTestId("web-remote-control-relay-source")).toBeNull();
    firstRender.unmount();

    settingsState.current = { webRemoteControlRelayOrigin: DEFAULT_SELF_HOSTED_RELAY_ORIGIN };
    renderSection({ onlyWhenCustom: true });
    expect(screen.queryByTestId("web-remote-control-relay-source")).toBeTruthy();
  });
});
