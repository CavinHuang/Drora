import { describe, expect, it } from "vitest";
import {
  DESKTOP_PET_CONTRACT,
  DESKTOP_PET_VIDEO_STATES,
  desktopPetConfigurationSchema,
  desktopPetManifestKind,
  desktopPetManifestSchema,
  desktopPetVideoAnimationsSchema,
  desktopPetVideoContentRectFits,
  desktopPetVideoMirrorSchema,
  type DesktopPetVideoConfiguration,
} from "@drora/shared";

// specs/desktop-pet-video-packs.md 契约回归：kind 判别、九状态词汇、contentRect
// 边界、spritesheet/video 必填字段互斥。全部断言消费 @drora/shared 公开契约。

const validVideoManifest = {
  kind: "video",
  displayName: "大肥鱼",
  description: "dsh-pet whale-girl assets, CC BY-NC-SA 4.0",
  animations: {
    idle: "idle.webm",
    running: "work.webm",
    "running-right": "turn.webm",
  },
  mirror: { "running-right": true },
  contentRect: { x: 89, y: 10, width: 462, height: 350 },
};

const spriteConfiguration = {
  id: "violet",
  image: "data:image/webp;base64,AAAA",
  columns: 8,
  rows: 9,
  width: 112,
  height: 122,
  spriteVersionNumber: 1,
  badgeCorner: "top-end",
  tracks: [{ state: "idle", frames: [{ column: 0, row: 0, durationMs: 280 }], loopStart: 0 }],
};

const videoConfiguration = {
  id: "custom:dayu",
  kind: "video",
  badgeCorner: "top-start",
  clips: {
    idle: {
      url: `drora-pet://pack/custom%3Adayu/${DESKTOP_PET_CONTRACT.animsDirectory}/idle.webm`,
      mirror: false,
    },
    "running-right": {
      url: `drora-pet://pack/custom%3Adayu/${DESKTOP_PET_CONTRACT.animsDirectory}/turn.webm`,
      mirror: true,
    },
  },
  contentRect: { x: 89, y: 10, width: 462, height: 350 },
  videoWidth: 640,
  videoHeight: 360,
  width: 112,
  height: 63,
} satisfies DesktopPetVideoConfiguration;

describe("desktop pet video pack manifest", () => {
  it("keeps kind-absent manifests on the unchanged spritesheet behavior", () => {
    const parsed = desktopPetManifestSchema.parse({});
    expect(parsed.kind).toBeUndefined();
    expect(parsed.spriteVersionNumber).toBe(1);
    expect(parsed.spritesheetPath).toBe(DESKTOP_PET_CONTRACT.spritesheet);
    expect(parsed.animations).toBeUndefined();
    expect(desktopPetManifestKind(parsed)).toBe("spritesheet");

    const explicit = desktopPetManifestSchema.parse({ kind: "spritesheet" });
    expect(explicit.spritesheetPath).toBe(DESKTOP_PET_CONTRACT.spritesheet);
    expect(desktopPetManifestKind(explicit)).toBe("spritesheet");
  });

  it("parses a valid video manifest and retains animations, contentRect and mirror", () => {
    const parsed = desktopPetManifestSchema.parse(validVideoManifest);
    expect(parsed.kind).toBe("video");
    expect(desktopPetManifestKind(parsed)).toBe("video");
    expect(parsed.animations?.idle).toBe("idle.webm");
    expect(parsed.animations?.["running-right"]).toBe("turn.webm");
    expect(parsed.mirror?.["running-right"]).toBe(true);
    expect(parsed.contentRect).toEqual({ x: 89, y: 10, width: 462, height: 350 });
  });

  it("rejects video manifests without animations or without the idle anchor", () => {
    expect(desktopPetManifestSchema.safeParse({ kind: "video" }).success).toBe(false);
    expect(
      desktopPetManifestSchema.safeParse({ kind: "video", animations: { waving: "w.webm" } })
        .success,
    ).toBe(false);
    expect(desktopPetManifestSchema.safeParse(validVideoManifest).success).toBe(true);
  });

  it("rejects state names outside the shared Codex vocabulary", () => {
    expect(
      desktopPetManifestSchema.safeParse({
        kind: "video",
        animations: { idle: "idle.webm", dance: "d.webm" },
      }).success,
    ).toBe(false);
    expect(
      desktopPetManifestSchema.safeParse({
        kind: "video",
        animations: { idle: "idle.webm" },
        mirror: { dance: true },
      }).success,
    ).toBe(false);
  });

  it("binds manifest animation keys to DESKTOP_PET_VIDEO_STATES one to one", () => {
    const shape = desktopPetVideoAnimationsSchema.shape;
    expect(Object.keys(shape).sort()).toEqual([...DESKTOP_PET_VIDEO_STATES].sort());
    expect(Object.keys(desktopPetVideoMirrorSchema.shape).sort()).toEqual(
      [...DESKTOP_PET_VIDEO_STATES].sort(),
    );
  });

  it("rejects degenerate contentRect and escaping clip paths in manifests", () => {
    for (const contentRect of [
      { x: -1, y: 0, width: 10, height: 10 },
      { x: 0, y: 0, width: 0, height: 10 },
      { x: 0, y: 0, width: 10.5, height: 10 },
    ]) {
      expect(
        desktopPetManifestSchema.safeParse({
          kind: "video",
          animations: { idle: "idle.webm" },
          contentRect,
        }).success,
      ).toBe(false);
    }
    for (const clip of ["../escape.webm", "/etc/passwd.webm", "C:\\pack\\idle.webm"]) {
      expect(
        desktopPetManifestSchema.safeParse({
          kind: "video",
          animations: { idle: clip },
        }).success,
      ).toBe(false);
    }
  });

  it("rejects spritesheetPath declared on a video manifest", () => {
    expect(
      desktopPetManifestSchema.safeParse({
        ...validVideoManifest,
        spritesheetPath: "spritesheet.webp",
      }).success,
    ).toBe(false);
  });

  it("rejects unknown kind values while absence stays valid", () => {
    expect(
      desktopPetManifestSchema.safeParse({ kind: "gif", animations: { idle: "idle.webm" } })
        .success,
    ).toBe(false);
    expect(desktopPetManifestSchema.safeParse({}).success).toBe(true);
  });

  it("caps clip count at the schema boundary and pins the defensive runtime re-check", () => {
    // 剪辑数上限（maxVideoClipsPerPack）的真实边界在 schema：strictObject 只收九个
    // 状态键，第 10 个键必为未知状态名被拒——运行时 validateDesktopPetVideoPack 的
    // 同名抛错分支因此结构性不可达，它是 spec 的显式再断言（防御未来 schema 漂移）。
    // 这里钉住让该分支恒不触发的两条结构不变量：九状态全集合法、键集与状态词汇一一对应。
    const allNine = Object.fromEntries(
      DESKTOP_PET_VIDEO_STATES.map((state, index) => [state, `anims/c${index}.webm`]),
    );
    expect(DESKTOP_PET_VIDEO_STATES.length).toBeLessThanOrEqual(
      DESKTOP_PET_CONTRACT.maxVideoClipsPerPack,
    );
    expect(desktopPetVideoAnimationsSchema.safeParse(allNine).success).toBe(true);
    expect(
      desktopPetVideoAnimationsSchema.safeParse({ ...allNine, dancing: "anims/c9.webm" }).success,
    ).toBe(false);
    expect(
      desktopPetManifestSchema.safeParse({
        ...validVideoManifest,
        animations: allNine,
      }).success,
    ).toBe(true);
  });
});

describe("desktop pet video contentRect bounds", () => {
  it("accepts exact-fit and rejects overflow in both axes", () => {
    expect(desktopPetVideoContentRectFits({ x: 0, y: 0, width: 640, height: 360 }, 640, 360)).toBe(
      true,
    );
    expect(
      desktopPetVideoContentRectFits({ x: 89, y: 10, width: 462, height: 350 }, 640, 360),
    ).toBe(true);
    expect(
      desktopPetVideoContentRectFits({ x: 179, y: 0, width: 462, height: 360 }, 640, 360),
    ).toBe(false);
    expect(desktopPetVideoContentRectFits({ x: 0, y: 11, width: 640, height: 350 }, 640, 360)).toBe(
      false,
    );
  });
});

describe("desktop pet configuration variants", () => {
  it("still accepts sprite configurations without a kind field", () => {
    expect(desktopPetConfigurationSchema.safeParse(spriteConfiguration).success).toBe(true);
    expect(
      desktopPetConfigurationSchema.safeParse({ ...spriteConfiguration, kind: "spritesheet" })
        .success,
    ).toBe(true);
  });

  it("keeps legacy sprite atlas rejections failing through the union", () => {
    for (const patch of [
      { rows: 5 },
      { columns: 4 },
      {
        tracks: [{ state: "idle", frames: [{ column: 0, row: 9, durationMs: 100 }], loopStart: 0 }],
      },
    ]) {
      expect(
        desktopPetConfigurationSchema.safeParse({ ...spriteConfiguration, ...patch }).success,
      ).toBe(false);
    }
  });

  it("accepts a valid video configuration", () => {
    const parsed = desktopPetConfigurationSchema.safeParse(videoConfiguration);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      const value = parsed.data as DesktopPetVideoConfiguration;
      expect(value.clips.idle?.url).toBe(
        `drora-pet://pack/custom%3Adayu/${DESKTOP_PET_CONTRACT.animsDirectory}/idle.webm`,
      );
      expect(value.clips["running-right"]?.mirror).toBe(true);
    }
  });

  it("rejects video configurations missing kind or the idle fallback anchor", () => {
    const withoutKind = { ...videoConfiguration, kind: undefined };
    expect(desktopPetConfigurationSchema.safeParse(withoutKind).success).toBe(false);
    const withoutIdleClips = { ...videoConfiguration.clips, idle: undefined };
    expect(
      desktopPetConfigurationSchema.safeParse({ ...videoConfiguration, clips: withoutIdleClips })
        .success,
    ).toBe(false);
  });

  it("rejects contentRect outside the video frame dimensions", () => {
    expect(
      desktopPetConfigurationSchema.safeParse({
        ...videoConfiguration,
        contentRect: { x: 89, y: 10, width: 552, height: 350 },
      }).success,
    ).toBe(false);
    expect(
      desktopPetConfigurationSchema.safeParse({
        ...videoConfiguration,
        contentRect: { x: 89, y: 10, width: 462, height: 351 },
      }).success,
    ).toBe(false);
  });

  it("rejects video configurations carrying sprite-required fields", () => {
    expect(
      desktopPetConfigurationSchema.safeParse({
        ...videoConfiguration,
        image: "data:image/webp;base64,AAAA",
      }).success,
    ).toBe(false);
    expect(
      desktopPetConfigurationSchema.safeParse({
        ...videoConfiguration,
        tracks: [{ state: "idle", frames: [{ column: 0, row: 0, durationMs: 280 }], loopStart: 0 }],
      }).success,
    ).toBe(false);
    expect(
      desktopPetConfigurationSchema.safeParse({ ...videoConfiguration, columns: 8 }).success,
    ).toBe(false);
  });

  it("rejects sprite configurations carrying video-required fields", () => {
    expect(
      desktopPetConfigurationSchema.safeParse({
        ...spriteConfiguration,
        clips: videoConfiguration.clips,
      }).success,
    ).toBe(false);
    expect(
      desktopPetConfigurationSchema.safeParse({
        ...spriteConfiguration,
        contentRect: videoConfiguration.contentRect,
      }).success,
    ).toBe(false);
    expect(
      desktopPetConfigurationSchema.safeParse({
        ...spriteConfiguration,
        videoWidth: 640,
        videoHeight: 360,
      }).success,
    ).toBe(false);
  });

  it("rejects video clip URLs outside the drora-pet scheme", () => {
    expect(
      desktopPetConfigurationSchema.safeParse({
        ...videoConfiguration,
        clips: { idle: { url: "https://example.com/idle.webm", mirror: false } },
      }).success,
    ).toBe(false);
  });
});
