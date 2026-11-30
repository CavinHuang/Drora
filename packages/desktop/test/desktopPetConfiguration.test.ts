import assert from "node:assert/strict";
import test from "node:test";
import {
  DESKTOP_PET_BUILTINS,
  DESKTOP_PET_CONTRACT,
  desktopPetConfigurationSchema,
} from "@drora/shared";
import { createDesktopPetLibrary } from "../src/main/desktopPetLibrary.js";
import { resolvePetConfiguration } from "../src/main/desktopPetConfiguration.js";
import { decodeDesktopPetImage } from "../src/main/desktopPetImageDecoder.js";

test("saved built-in IDs retain selection while sizes and geometry use the Codex contract", async () => {
  const library = createDesktopPetLibrary("unused", decodeDesktopPetImage);
  // dayu 是内置视频包展示条目（BUILTINS 携带 kind=video，wire 值 custom:dayu）：剪辑经
  // electron-builder 投放 app resources，纯 node 测试环境不可用，其「unavailable → 回落
  // Violet」契约由下方专门用例断言，不混入精灵几何断言（specs/desktop-pet-video-packs.md：
  // unavailable selections fall back）。
  for (const { id } of DESKTOP_PET_BUILTINS.filter(
    (pet) => pet.kind !== DESKTOP_PET_CONTRACT.kind.video,
  )) {
    for (const size of [80, 112, 224]) {
      const value = await resolvePetConfiguration(
        { desktopPetCharacter: id, desktopPetSize: size },
        library,
      );
      assert.equal(value.id, id);
      assert.equal(value.width, size);
      assert.equal(value.height, Math.ceil((size * 208) / 192));
      assert.equal(desktopPetConfigurationSchema.safeParse(value).success, true);
    }
  }
});

test("unavailable bundled video pack selection falls back to the standard Violet pack", async () => {
  const library = createDesktopPetLibrary("unused", decodeDesktopPetImage);
  // BUILTINS 的 dayu 条目 wire 选择值为 custom:dayu；内置包根目录仅在打包产物存在时
  // 可用。本环境无 resources，回落 Violet 且载荷必须是合法精灵配置（union 的精灵支）。
  const value = await resolvePetConfiguration(
    { desktopPetCharacter: "custom:dayu", desktopPetSize: 112 },
    library,
  );
  assert.equal(value.id, "violet");
  assert.equal(desktopPetConfigurationSchema.safeParse(value).success, true);
});

test("missing and unknown selections fall back to a standard pack, with no old geometry", async () => {
  const library = createDesktopPetLibrary("unused", decodeDesktopPetImage);
  const fallback = await resolvePetConfiguration({}, library);
  for (const id of ["not-a-character", "custom:missing"]) {
    assert.deepEqual(await resolvePetConfiguration({ desktopPetCharacter: id }, library), fallback);
  }
  assert.equal(fallback.id, "violet");
  assert.equal(fallback.rows, 9);
  assert.equal(fallback.spriteVersionNumber, 1);
});

test("renderer configuration rejects legacy layouts, missing versions and out-of-atlas tracks", async () => {
  const value = await resolvePetConfiguration(
    {},
    createDesktopPetLibrary("unused", decodeDesktopPetImage),
  );
  for (const patch of [
    { rows: 5 },
    { columns: 4 },
    { rows: 11 },
    { spriteVersionNumber: undefined },
    { tracks: [{ state: "idle", frames: [{ column: 0, row: 9, durationMs: 100 }], loopStart: 0 }] },
  ])
    assert.equal(desktopPetConfigurationSchema.safeParse({ ...value, ...patch }).success, false);
});
