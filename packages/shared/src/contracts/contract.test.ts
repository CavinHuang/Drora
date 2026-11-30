import { describe, expect, it } from "vitest";
import { DESKTOP_PET_BUILTINS, DESKTOP_PET_CONTRACT } from "./desktopPet.js";
import type { DesktopPetLibraryEntry } from "../desktopPet.js";

/**
 * 桌宠内置条目的 kind 判别守护（specs/desktop-pet-video-packs.md
 * §Bundled video built-in「carrying its kind」）：四只猫 = spritesheet、dayu = video，
 * wire 选择值 = builtinVideoPackWireId；库条目 kind 为 additive 可选透传字段。
 *
 * 文件名说明：本包 src 侧测试现状统一命名 `contract.test.ts`（gen-ui / mcp-apps /
 * sqlite-migrations / web-remote-relay 同款），且根 vitest unit 工程只收集各包 src 下
 * 以此命名的测试，按现状命名才能进入默认测试通道。Persona 契约钉住在同目录
 * persona-contract.test.ts（经 vitest.config.ts 显式 include 进默认通道）。
 */

describe("desktop pet builtins kind discriminant (specs/desktop-pet-video-packs.md)", () => {
  it("carries kind on every builtin entry: four sprite cats + one video dayu entry", () => {
    expect(DESKTOP_PET_BUILTINS).toHaveLength(5);
    // 四只猫固定 spritesheet 判别。
    expect(
      DESKTOP_PET_BUILTINS.filter((pet) => pet.kind === DESKTOP_PET_CONTRACT.kind.spritesheet).map(
        (pet) => pet.id,
      ),
    ).toEqual(["violet", "noir", "snow", "ginger"]);
    // dayu 是唯一 video 条目，wire 选择值 = builtinVideoPackWireId（"custom:dayu"）；
    // 裸 "dayu" 只是协议侧 pack id，禁止作为选择值下发（spec §Bundled video built-in）。
    const videoEntries = DESKTOP_PET_BUILTINS.filter(
      (pet) => pet.kind === DESKTOP_PET_CONTRACT.kind.video,
    );
    expect(videoEntries.map((pet) => pet.id)).toEqual([
      DESKTOP_PET_CONTRACT.builtinVideoPackWireId,
    ]);
    expect(DESKTOP_PET_CONTRACT.builtinVideoPackWireId).toBe("custom:dayu");
  });

  it("keeps DesktopPetLibraryEntry.kind optional-additive (video packs pass it through)", () => {
    // kind 缺省 = spritesheet 包的既有条目形状，additive 不破坏旧消费方。
    const spriteEntry: DesktopPetLibraryEntry = {
      id: "custom:mochi",
      displayName: "mochi",
      description: null,
      spriteVersionNumber: 1,
      updatedAt: 0,
    };
    expect(spriteEntry.kind).toBeUndefined();
    // 视频包条目透传 kind=video：设置页据此跳过 v1→v2 升级入口（视频包条目的
    // spriteVersionNumber 是解析占位，恒 1，单看它会渲染必失败的升级按钮）。
    const videoEntry: DesktopPetLibraryEntry = { ...spriteEntry, kind: "video" };
    expect(videoEntry.kind).toBe("video");
  });
});
