import { useEffect, useState } from "react";
import { DEFAULT_ZCODE_ENDPOINT_ORIGIN, normalizeDroraEndpointOrigin } from "@drora/shared";
import { Server } from "lucide-react";
import { Button } from "@/components/ui/button.js";
import { Input } from "@/components/ui/input.js";
import { toast } from "@/components/ui/toast.js";
import { useDroraIntl } from "@/i18n/IntlProvider.js";
import { usePlatform } from "@/hooks/usePlatform.js";
import { useSettings } from "@/hooks/useSettingService.js";
import { readSafeLocalStorage, writeSafeLocalStorage } from "@/lib/browserEnvironment.js";
import { logger } from "@/logger.js";
import { extractWebRemoteControlUrlHost } from "@/web-remote-control/domain/presentation.js";

export const DEFAULT_SELF_HOSTED_RELAY_ORIGIN = "https://drora.zukmb.cn";
const LAST_SELF_HOSTED_RELAY_ORIGIN_STORAGE_KEY =
  "drora.webRemoteControl.lastSelfHostedRelayOrigin";

type RelaySourceMode = "official" | "custom";

function formatOriginForDisplay(origin: string | undefined): string {
  const trimmed = origin?.trim();
  return trimmed ? trimmed : "";
}

function readRememberedSelfHostedOrigin(): string {
  const stored = readSafeLocalStorage(LAST_SELF_HOSTED_RELAY_ORIGIN_STORAGE_KEY)?.trim();
  if (!stored) {
    return DEFAULT_SELF_HOSTED_RELAY_ORIGIN;
  }
  try {
    return normalizeDroraEndpointOrigin(stored);
  } catch {
    return DEFAULT_SELF_HOSTED_RELAY_ORIGIN;
  }
}

function writeRememberedSelfHostedOrigin(origin: string): void {
  writeSafeLocalStorage(LAST_SELF_HOSTED_RELAY_ORIGIN_STORAGE_KEY, origin);
}

/**
 * 远控「官方直连 / 自建服务」切换区（specs/relay-v2-server.md §8.7）。
 *
 * 保存语义为切换式：写设置键 webRemoteControlRelayOrigin → 停止当前远控 → 通知弹窗按新源
 * 自动重启（弹窗 open-effect 对 idle 目标不匹配会 startWebRemoteControl，manager 每次 start
 * 现查 getEndpointUrls）。官方 = 清空设置键（空串哨兵经 normalizeSettingsPatch 删除落盘值）。
 */
export function WebRemoteControlRelaySourceSection({
  onBeforeRestart,
  onRestart,
  onSwitchError,
  disabled,
  onlyWhenCustom,
}: {
  onBeforeRestart?: () => void;
  onRestart: () => void;
  onSwitchError?: () => void;
  disabled?: boolean;
  onlyWhenCustom?: boolean;
}) {
  const { intl } = useDroraIntl();
  const platform = usePlatform();
  const { settings, update } = useSettings();
  const savedRelayOrigin = formatOriginForDisplay(settings?.webRemoteControlRelayOrigin);
  const [rememberedCustomOrigin, setRememberedCustomOrigin] = useState<string>(
    () => savedRelayOrigin || readRememberedSelfHostedOrigin(),
  );
  const [mode, setMode] = useState<RelaySourceMode>(savedRelayOrigin ? "custom" : "official");
  const [originDraft, setOriginDraft] = useState(
    () => savedRelayOrigin || readRememberedSelfHostedOrigin(),
  );
  const [originError, setOriginError] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);

  useEffect(() => {
    // 外部（其他窗口/兜底通道）改写设置后回填本地草稿；切回官方时保留最近自建地址，便于下次一键切回。
    if (savedRelayOrigin) {
      setMode("custom");
      setOriginDraft(savedRelayOrigin);
      setRememberedCustomOrigin(savedRelayOrigin);
      writeRememberedSelfHostedOrigin(savedRelayOrigin);
    } else {
      setMode("official");
    }
  }, [savedRelayOrigin]);

  if (onlyWhenCustom && !savedRelayOrigin) {
    return null;
  }

  const isBusy = Boolean(applying || disabled);
  const officialHost =
    extractWebRemoteControlUrlHost(DEFAULT_ZCODE_ENDPOINT_ORIGIN) ?? "zcode.z.ai";
  const customHost =
    extractWebRemoteControlUrlHost(originDraft) ??
    extractWebRemoteControlUrlHost(rememberedCustomOrigin) ??
    "drora.zukmb.cn";

  const commitRelayOrigin = async (nextRelayOrigin: string, nextMode: RelaySourceMode) => {
    setOriginError(null);
    setApplying(true);
    onBeforeRestart?.();
    try {
      await update({ webRemoteControlRelayOrigin: nextRelayOrigin });
      if (nextRelayOrigin) {
        setRememberedCustomOrigin(nextRelayOrigin);
        writeRememberedSelfHostedOrigin(nextRelayOrigin);
      }
      try {
        await platform.stopWebRemoteControl();
      } catch (stopError) {
        // 未开启远控时 stop 可能报错；切换语义只关心下一次 start 用新源，不因 stop 失败中断。
        logger.info("[WebRemoteControlRelaySource] 停止旧远控会话失败（可能未开启）", stopError);
      }
      onRestart();
      toast(intl.formatMessage({ id: "webRemoteControl.relaySource.applied" }));
      logger.info("[WebRemoteControlRelaySource] 已切换远控 Relay 来源", {
        mode: nextMode,
        relayOrigin: nextRelayOrigin || "official",
      });
    } catch (error) {
      onSwitchError?.();
      const message = error instanceof Error ? error.message : String(error);
      toast(
        intl.formatMessage({ id: "webRemoteControl.relaySource.applyFailed" }, { error: message }),
      );
      logger.error("[WebRemoteControlRelaySource] 切换远控 Relay 来源失败", message);
    } finally {
      setApplying(false);
    }
  };

  const handleSelectMode = (nextMode: RelaySourceMode) => {
    if (isBusy) {
      return;
    }
    setOriginError(null);
    if (nextMode === "official") {
      setMode("official");
      if (savedRelayOrigin) {
        void commitRelayOrigin("", "official");
      }
      return;
    }

    const targetOrigin =
      savedRelayOrigin || rememberedCustomOrigin || DEFAULT_SELF_HOSTED_RELAY_ORIGIN;
    setMode("custom");
    setOriginDraft(targetOrigin);
    if (savedRelayOrigin !== targetOrigin) {
      void commitRelayOrigin(targetOrigin, "custom");
    }
  };

  const handleApplyCustomOrigin = async () => {
    if (isBusy) {
      return;
    }
    const trimmed = originDraft.trim();
    if (!trimmed) {
      setOriginError(intl.formatMessage({ id: "webRemoteControl.relaySource.originRequired" }));
      return;
    }

    let nextRelayOrigin: string;
    try {
      // 与落盘 schema 同一归一入口：非法 origin 在此拒绝而不是被 schema 静默丢弃回落官方。
      nextRelayOrigin = normalizeDroraEndpointOrigin(trimmed);
    } catch {
      setOriginError(intl.formatMessage({ id: "webRemoteControl.relaySource.originInvalid" }));
      return;
    }

    setRememberedCustomOrigin(nextRelayOrigin);
    setOriginDraft(nextRelayOrigin);
    await commitRelayOrigin(nextRelayOrigin, "custom");
  };

  return (
    <div data-testid="web-remote-control-relay-source" className="mb-3 rounded-lg bg-surface p-2.5">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5 text-ui-sm font-medium text-foreground">
          <Server className="size-3.5 shrink-0 text-foreground-subtle" />
          <span className="truncate">
            {intl.formatMessage({ id: "webRemoteControl.relaySource.title" })}
          </span>
        </span>
      </div>
      <div
        role="tablist"
        aria-label={intl.formatMessage({ id: "webRemoteControl.relaySource.title" })}
        data-testid="web-remote-control-relay-source-mode"
        className="grid grid-cols-2 gap-1 rounded-md bg-background-alt p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === "official"}
          data-testid="web-remote-control-relay-source-tab-official"
          disabled={isBusy}
          onClick={() => handleSelectMode("official")}
          className={`flex min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-md border px-2.5 py-1.5 text-ui-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
            mode === "official"
              ? "border-border bg-card text-foreground shadow-xs"
              : "border-transparent text-foreground-subtle hover:text-foreground"
          }`}
        >
          <span className="truncate">
            {intl.formatMessage({ id: "webRemoteControl.relaySource.official" })}
          </span>
          <span className="truncate font-mono text-ui-xs text-foreground-subtle">
            {officialHost}
          </span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "custom"}
          data-testid="web-remote-control-relay-source-tab-custom"
          disabled={isBusy}
          onClick={() => handleSelectMode("custom")}
          className={`flex min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-md border px-2.5 py-1.5 text-ui-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
            mode === "custom"
              ? "border-border bg-card text-foreground shadow-xs"
              : "border-transparent text-foreground-subtle hover:text-foreground"
          }`}
        >
          <span className="truncate">
            {intl.formatMessage({ id: "webRemoteControl.relaySource.custom" })}
          </span>
          <span className="truncate font-mono text-ui-xs text-foreground-subtle">{customHost}</span>
        </button>
      </div>
      {mode === "custom" ? (
        <div className="mt-2 space-y-1.5">
          <div className="flex items-center gap-2">
            <Input
              data-testid="web-remote-control-relay-source-origin"
              value={originDraft}
              onChange={(event) => {
                setOriginDraft(event.target.value);
                if (originError) {
                  setOriginError(null);
                }
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void handleApplyCustomOrigin();
                }
              }}
              placeholder={intl.formatMessage({
                id: "webRemoteControl.relaySource.originPlaceholder",
              })}
              disabled={isBusy}
              aria-invalid={originError ? true : undefined}
              className="h-8 flex-1 rounded-md font-mono text-ui-sm"
            />
            <Button
              type="button"
              variant="outline"
              size="default"
              data-testid="web-remote-control-relay-source-apply"
              className="shrink-0 gap-2 rounded-md enabled:cursor-pointer"
              onClick={() => void handleApplyCustomOrigin()}
              disabled={isBusy}
            >
              {intl.formatMessage({ id: "webRemoteControl.relaySource.apply" })}
            </Button>
          </div>
          {originError ? (
            <p
              data-testid="web-remote-control-relay-source-error"
              className="text-ui-caption/relaxed text-destructive"
            >
              {originError}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
