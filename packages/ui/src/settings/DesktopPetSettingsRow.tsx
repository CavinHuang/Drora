import { DESKTOP_PET_BUILTINS, DESKTOP_PET_CONTRACT as C } from "@drora/shared";
import { useEffect, useState } from "react";
import { Switch } from "@/components/ui/switch.js";
import { Button } from "@/components/ui/button.js";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.js";
import { useDesktopPetLibrary } from "@/hooks/useDesktopPetLibrary.js";
import { useDroraIntl } from "@/i18n/IntlProvider.js";
import { logger } from "@/logger.js";
import { SettingsGroupCard, SettingsRow } from "@/settings/SettingsPageParts.js";

export function DesktopPetSettingsRow({
  checked,
  character = "violet",
  size = C.defaultSize,
  onChange,
  onCharacterChange,
  onSizeChange,
  onCreatePet,
  onUpgradePet,
}: {
  checked: boolean;
  character?: string;
  size?: number;
  onChange(checked: boolean): void;
  onCharacterChange(character: string): void;
  onSizeChange(size: number): void;
  onCreatePet?(directory: string): void;
  onUpgradePet?(directory: string, source: string): void;
}) {
  const { intl, locale } = useDroraIntl();
  const { catalog, preview, busy, error, run, supported } = useDesktopPetLibrary(character);
  const [sizeDraft, setSizeDraft] = useState(size);
  useEffect(() => {
    setSizeDraft(size);
  }, [size]);
  // 视频预览加载失败（drora-pet:// 未服务、资产缺失、解码失败）时切换为可见占位，
  // 不留空白 <video>——spec 要求预览可见（specs/desktop-pet-video-packs.md Settings UI）。
  // 预览对象更换（换角色/重新 list）时复位重试。
  const [previewFailed, setPreviewFailed] = useState(false);
  useEffect(() => {
    setPreviewFailed(false);
  }, [preview]);
  const message = (key: string) => intl.formatMessage({ id: `settings.desktopPet.${key}` });
  const custom = character.startsWith(C.customPrefix);
  // 内置视频包条目（dayu，wire 值 = shared 契约 builtinVideoPackWireId）仅在打包资产
  // 可达（catalog.bundledVideoPackAvailable，由 library list 产出）时透出；条目可见而
  // 不可达会静默回落 Violet，radio 却显示选中（specs/desktop-pet-video-packs.md：
  // unavailable selections fall back）。缺省（catalog 未就绪）不据此隐藏。
  const bundledVideoPackAvailable = catalog?.bundledVideoPackAvailable !== false;
  const entries = [
    ...DESKTOP_PET_BUILTINS.filter(
      (pet) => pet.kind !== C.kind.video || bundledVideoPackAvailable,
    ).map((pet) => ({
      id: pet.id,
      label: locale.startsWith("zh") ? pet.nameZh : pet.nameEn,
    })),
    ...(catalog?.pets ?? []).map((pet) => ({ id: pet.id, label: pet.displayName })),
  ];
  const missing = !entries.some((pet) => pet.id === character);
  // 升级入口只服务精灵图集包（specs/desktop-pet-video-packs.md：v1→v2 upgrade 不适用
  // 视频包）。库条目的 spriteVersionNumber 与 kind 无关（视频包条目是解析占位、恒为
  // 1），仅按版本号判断会对视频包渲染必失败的升级按钮。kind 字段由 shared 契约接线
  // （可选字段），缺省（旧 catalog wire 数据 / 精灵包）按 spritesheet 向后兼容。
  const selectedEntry = catalog?.pets.find((pet) => pet.id === character);
  const selectedKind = (selectedEntry as { kind?: string } | undefined)?.kind;
  const canUpgrade =
    (selectedKind ?? C.kind.spritesheet) === C.kind.spritesheet &&
    selectedEntry?.spriteVersionNumber === 1;
  // 固定 192px 控件列会把窄窗口的说明挤成短行；复用现有 wide 布局，在小屏上下排列。
  return (
    <SettingsGroupCard>
      <SettingsRow
        controlLayout="wide"
        label={intl.formatMessage({ id: "settings.desktopPet" })}
        description={intl.formatMessage({ id: "settings.desktopPetDescription" })}
        control={
          <Switch checked={checked} onCheckedChange={onChange} data-testid="desktop-pet-enabled" />
        }
      />
      <SettingsRow
        controlLayout="wide"
        label={intl.formatMessage({ id: "settings.desktopPetCharacter" })}
        description={intl.formatMessage({ id: "settings.desktopPetCharacterDescription" })}
        control={
          <Select value={character} onValueChange={onCharacterChange}>
            <SelectTrigger
              className="w-44"
              aria-label={intl.formatMessage({ id: "settings.desktopPetCharacter" })}
              data-testid="desktop-pet-character"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {missing ? (
                <SelectItem value={character} disabled>
                  {message("unavailable")}
                </SelectItem>
              ) : null}
              {entries.map((entry) => (
                <SelectItem key={entry.id} value={entry.id}>
                  {entry.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        }
      />
      {preview ? (
        <div
          className="flex justify-center p-3"
          aria-hidden="true"
          data-testid="desktop-pet-preview"
        >
          {/* 视频包预览契约（specs/desktop-pet-video-packs.md）使 DesktopPetPreviewConfiguration
              变为「精灵切片 | 视频剪辑」union；按 clips 字段收窄，精灵分支逐字保持不变。
              视频分支按 spec 显示暂停首帧（preload="metadata"、不自动播放），剪辑 URL 为
              drora-pet:// 引用（协议只服务已通过整包校验的已登记包根，不随桌面宠物开关
              变化——2026-11-25 修复，此前宠物关闭时预览必然 404）。加载失败显示可见占位
              而非空白 <video>（见 previewFailed 分支）。 */}
          {"clips" in preview ? (
            previewFailed ? (
              <div
                className="flex items-center justify-center rounded-md border border-dashed bg-muted"
                style={{ width: preview.width, height: preview.height }}
                data-testid="desktop-pet-preview-unavailable"
              >
                <span className="text-ui-caption text-foreground-subtle">
                  {message("unavailable")}
                </span>
              </div>
            ) : (
              <video
                src={preview.clips.idle?.url}
                muted
                playsInline
                preload="metadata"
                style={{ width: preview.width, height: preview.height }}
                onError={(event) => {
                  // 预览视频加载失败是可恢复异常（AGENTS.md 日志分级：warn）。2026-11-25
                  // 之前这里只切换占位、不留日志，排查「宠物不可用」时渲染进程与主进程都
                  // 无迹可循；记下地址与媒体错误码，便于定位是地址、协议还是解码环节。
                  const media = event.currentTarget.error;
                  logger.warn("[desktop-pet] video preview failed to load", {
                    src: preview.clips.idle?.url,
                    code: media?.code,
                    message: media?.message,
                  });
                  setPreviewFailed(true);
                }}
              />
            )
          ) : (
            <div
              className="bg-no-repeat"
              style={{
                width: preview.width,
                height: preview.height,
                backgroundImage: `url("${preview.image}")`,
                backgroundSize: `${preview.columns * 100}% ${preview.rows * 100}%`,
              }}
            />
          )}
        </div>
      ) : null}
      <SettingsRow
        controlLayout="wide"
        label={message("size")}
        description={`${sizeDraft} px`}
        control={
          <div className="flex items-center gap-2">
            <input
              type="range"
              min={C.minSize}
              max={C.maxSize}
              value={sizeDraft}
              aria-label={message("size")}
              data-testid="desktop-pet-size"
              className="w-32 accent-primary"
              onChange={(event) => setSizeDraft(Number(event.target.value))}
              onPointerUp={() => onSizeChange(sizeDraft)}
              onKeyUp={() => onSizeChange(sizeDraft)}
              onBlur={() => {
                if (sizeDraft !== size) onSizeChange(sizeDraft);
              }}
            />
            <Button variant="ghost" size="sm" onClick={() => onSizeChange(C.defaultSize)}>
              {message("reset")}
            </Button>
          </div>
        }
      />
      {supported ? (
        <div className="space-y-2 border-t border-border px-3 py-3" aria-busy={busy}>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => void run({ action: "refresh" })}
              data-testid="desktop-pet-refresh"
            >
              {message("refresh")}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => void run({ action: "open-folder" })}
            >
              {message("folder")}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => void run({ action: "import-directory" })}
              data-testid="desktop-pet-import"
            >
              {message("importPack")}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => void run({ action: "import-image" })}
            >
              {message("importImage")}
            </Button>
            {onCreatePet ? (
              <Button
                variant="outline"
                size="sm"
                disabled={busy || !catalog?.directoryPath}
                onClick={() => {
                  if (catalog?.directoryPath) onCreatePet(catalog.directoryPath);
                }}
                data-testid="desktop-pet-create"
              >
                {message("create")}
              </Button>
            ) : null}
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => void run({ action: "create-template" })}
            >
              {message("guide")}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={busy || missing}
              data-testid="desktop-pet-export"
              onClick={() => void run({ action: "export", id: character })}
            >
              {message("export")}
            </Button>
            {custom ? (
              <>
                {onUpgradePet && canUpgrade ? (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    data-testid="desktop-pet-upgrade"
                    onClick={() => {
                      void run({ action: "prepare-upgrade", id: character }).then((result) => {
                        if (result?.upgrade)
                          onUpgradePet(result.directoryPath, result.upgrade.directoryPath);
                      });
                    }}
                  >
                    {message("upgrade")}
                  </Button>
                ) : null}
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy || missing}
                  onClick={() => void run({ action: "delete", id: character })}
                >
                  {message("delete")}
                </Button>
              </>
            ) : null}
          </div>
          <p className="text-ui-caption text-foreground-subtle">{message("compatibility")}</p>
          {catalog?.directoryPath ? (
            <p className="break-all text-ui-caption text-foreground-subtlest">
              {catalog.directoryPath}
            </p>
          ) : null}
          {error ? (
            <p role="alert" className="text-ui-caption text-destructive">
              {message("error")}
            </p>
          ) : null}
          {catalog?.errors.length ? (
            <p role="status" className="text-ui-caption text-warning">
              {intl.formatMessage(
                { id: "settings.desktopPet.invalid" },
                { count: catalog.errors.length },
              )}
            </p>
          ) : null}
        </div>
      ) : null}
    </SettingsGroupCard>
  );
}
