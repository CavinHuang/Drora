/**
 * 桌宠设置行在「设置 → 通用」里的接线（specs/desktop-pet.md）。把设置页的共享设置快照、保存通道与
 * 建宠入口接给展示行 DesktopPetSettingsRow；纯接线，状态与遥测语义不变。
 *
 * 分歧台账 90：这段接线原先内联在 SettingsPage.tsx，现原样外移，设置页只留一行渲染。
 */
import type { AppSettings } from "@drora/shared";
import type { CreateTaskRequest } from "@/app-shell/types.js";
import type { UserActionResult, UserActionTrigger } from "@/lib/userActionTelemetry.js";
import type { SettingsUserActionFeatureId } from "@/lib/userActionTraceCatalog.js";
import { DesktopPetSettingsRow } from "@/settings/DesktopPetSettingsRow.js";
import { desktopPetCreationPrompt } from "@/settings/desktopPetCreationPrompt.js";

/** 与 SettingsPage 模块内的 runSettingsActionAsync 同形（该函数不导出，由设置页经属性传入）。 */
type RunSettingsActionAsync = <T>(options: {
  featureId: SettingsUserActionFeatureId;
  action: string;
  trigger: UserActionTrigger;
  operation: () => Promise<T>;
  completed: UserActionResult;
  failureStage?: string;
}) => Promise<T>;

export function DesktopPetGeneralSettings({
  show,
  sharedSettings,
  locale,
  onCreateTask,
  onBack,
  updateSharedSettings,
  runSettingsActionAsync,
}: {
  show: boolean;
  sharedSettings: AppSettings | null | undefined;
  locale: string;
  onCreateTask?: (request?: CreateTaskRequest) => void;
  onBack?: () => void;
  updateSharedSettings: (patch: Partial<AppSettings>) => Promise<void>;
  runSettingsActionAsync: RunSettingsActionAsync;
}) {
  if (!show) return null;
  return (
    <DesktopPetSettingsRow
      checked={sharedSettings?.desktopPetEnabled ?? false}
      character={sharedSettings?.desktopPetCharacter}
      size={sharedSettings?.desktopPetSize}
      onCreatePet={
        onCreateTask
          ? (directory) => {
              onCreateTask({
                initialPrompt: desktopPetCreationPrompt(directory, locale),
              });
              onBack?.();
            }
          : undefined
      }
      onUpgradePet={
        onCreateTask
          ? (directory, source) => {
              onCreateTask({
                initialPrompt: desktopPetCreationPrompt(directory, locale, source),
              });
              onBack?.();
            }
          : undefined
      }
      onSizeChange={(size) => {
        void runSettingsActionAsync({
          featureId: "settings.desktop",
          action: "resize_desktop_pet",
          trigger: "select",
          operation: () => updateSharedSettings({ desktopPetSize: size }),
          completed: { resultSource: "shared_settings" },
        });
      }}
      onChange={(enabled) => {
        void runSettingsActionAsync({
          featureId: "settings.desktop",
          action: "toggle_desktop_pet",
          trigger: "switch",
          operation: () => updateSharedSettings({ desktopPetEnabled: enabled }),
          completed: {
            resultSource: "shared_settings",
            stateAfter: enabled ? "enabled" : "disabled",
          },
        });
      }}
      onCharacterChange={(character) => {
        void runSettingsActionAsync({
          featureId: "settings.desktop",
          action: "change_desktop_pet_character",
          trigger: "select",
          operation: () =>
            updateSharedSettings({
              desktopPetCharacter: character as AppSettings["desktopPetCharacter"],
            }),
          completed: {
            resultSource: "shared_settings",
          },
        });
      }}
    />
  );
}
