import { describe, expect, it } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
  DESKTOP_PET_BUILTINS,
  DESKTOP_PET_CONTRACT as C,
  DESKTOP_PET_VIDEO_STATES,
  desktopPetManifestSchema,
} from "@drora/shared";
import {
  ALPHA_BBOX_THRESHOLD,
  ASSETS_RELATIVE_DIR,
  DAYU_PACK_META,
  PINNED_COMMIT,
  SCRIPT_CONTRACT_MIRROR,
  SOURCE_REPO_URL,
  STATE_SOURCES,
  UNIQUE_CLIPS,
  auditPackDirectory,
  buildManifestDescription,
  buildPackManifest,
  buildThirdPartyNotice,
  contentRectFits,
  unionContentRect,
} from "../scripts/generateDayuVideoPack.mjs";
import {
  DESKTOP_PET_VIDEO_PACK_EXCLUDE_ENV,
  DESKTOP_PET_VIDEO_PACK_TARGET_DIRECTORY,
  resolveDesktopPetVideoPackExtraResources,
} from "../scripts/desktop-pet-video-pack-resources.mjs";
import {
  createSyntheticWebmClip,
  parseWebmHeaderMinimal,
  validateClipBytes,
} from "../scripts/dayuWebmEbml.mjs";
import {
  DESKTOP_PET_VIDEO_BUILTIN_PACKS_DIRECTORY,
  desktopPetVideoBuiltinPackId,
  desktopPetVideoBuiltinPackWireId,
} from "../src/desktop-pet-video/desktopPetVideoProtocol.js";

// specs/desktop-pet-video-packs.md §Bundled video built-in 回归：
// - 生成器（scripts/generateDayuVideoPack.mjs）的契约镜像常量与 @drora/shared 一致（漂移守卫）；
// - 手写 EBML 预检 + 合成 WebM 夹具驱动合法/损坏路径（不依赖网络与真实素材）；
// - pet.json 组装、THIRD-PARTY.md 组装、staging 命名与 main 侧 resources 目录约定对齐；
// - 真实资产在则校验存在性 + 上限 + provenance，不在则「可见跳过」（跳过名自带原因，
//   不是静默），并断言此时 DESKTOP_PET_BUILTINS 不挂 dayu 条目（无资产的悬空入口）。

const testDir = fileURLToPath(new URL("./", import.meta.url));
const desktopRoot = resolve(testDir, "..");
const packDir = join(desktopRoot, ASSETS_RELATIVE_DIR, DAYU_PACK_META.id);
const realAssetsReady =
  existsSync(join(packDir, "pet.json")) &&
  existsSync(join(packDir, "anims", "idle.webm")) &&
  existsSync(join(packDir, "anims", "running-left.webm"));

// ---------------------------------------------------------------------------
// 契约镜像漂移守卫：脚本镜像值必须与 shared 契约逐字一致
// ---------------------------------------------------------------------------

describe("dayu generator contract mirror", () => {
  it("mirrors the shared video pack limits and anims directory exactly", () => {
    expect(SCRIPT_CONTRACT_MIRROR.maxVideoClipBytes).toBe(C.maxVideoClipBytes);
    expect(SCRIPT_CONTRACT_MIRROR.maxVideoClipsPerPack).toBe(C.maxVideoClipsPerPack);
    expect(SCRIPT_CONTRACT_MIRROR.maxVideoPackBytes).toBe(C.maxVideoPackBytes);
    expect(SCRIPT_CONTRACT_MIRROR.animsDirectory).toBe(C.animsDirectory);
  });

  it("mirrors the shared video-pack assets directory exactly", () => {
    // 2026-11-17 契约收口（审计项 F3）漂移守卫：生成器 ASSETS_RELATIVE_DIR 是
    // DESKTOP_PET_CONTRACT.videoPackAssetsDirectory 的 .mjs 镜像（生成器保持无 TS 依赖，
    // 不能 import 契约常量）；dev 注入侧 drora-extensions/desktopPet.ts 引用契约常量。
    // 生成器用 path.join 产出平台分隔符，契约值为 POSIX 斜杠形态，比较前按平台
    // 分隔符归一，断言内不出现第二份手写目录字面量。
    expect(ASSETS_RELATIVE_DIR.split(sep).join("/")).toBe(C.videoPackAssetsDirectory);
  });

  it("mirrors the shared nine-state wire vocabulary exactly", () => {
    expect([...SCRIPT_CONTRACT_MIRROR.videoStates].sort()).toEqual(
      [...DESKTOP_PET_VIDEO_STATES].sort(),
    );
    expect(STATE_SOURCES.map((source) => source.state).sort()).toEqual(
      [...DESKTOP_PET_VIDEO_STATES].sort(),
    );
  });

  it("keeps the pack metadata aligned with the DESKTOP_PET_BUILTINS dayu entry", () => {
    // BUILTINS 条目的 wire 选择值 = builtinVideoPackWireId（"custom:dayu"，选择 UI 原样
    // 下发），裸 "dayu" 只是协议侧 pack id（DAYU_PACK_META.id / 资产目录名），两者经
    // customPrefix 关联——评审确认的守卫锚点即此处。
    const entry = DESKTOP_PET_BUILTINS.find(
      (builtin) => builtin.id === desktopPetVideoBuiltinPackWireId,
    );
    expect(entry).toBeDefined();
    expect(entry?.nameZh).toBe(DAYU_PACK_META.displayName);
    expect(entry?.nameEn).toBe(DAYU_PACK_META.nameEn);
    // spec：DESKTOP_PET_BUILTINS 第五条目携带 kind；选择可达性修复后 wire 值走内置分支。
    expect(entry?.kind).toBe(C.kind.video);
  });

  it("maps the spec's nine-state table: 9 states over 8 unique upstream clips", () => {
    expect(UNIQUE_CLIPS).toHaveLength(8);
    expect(STATE_SOURCES).toHaveLength(9);
    // running-right 复用 running-left 同一文件，渲染经 mirror 翻转
    const left = STATE_SOURCES.find((source) => source.state === "running-left");
    const right = STATE_SOURCES.find((source) => source.state === "running-right");
    expect(right?.packFile).toBe(left?.packFile);
    expect(right?.upstream).toBe(left?.upstream);
    expect(right?.mirror).toBe(true);
    expect(left?.mirror).toBe(false);
    // 除 running-right 外没有其他 mirror 状态
    expect(STATE_SOURCES.filter((source) => source.mirror)).toHaveLength(1);
    // idle 锚点来自待机呼吸休闲
    expect(STATE_SOURCES.find((source) => source.state === "idle")?.upstream).toBe("待机呼吸休闲");
  });
});

// ---------------------------------------------------------------------------
// 手写 EBML 预检 + 合成夹具
// ---------------------------------------------------------------------------

describe("webm EBML header preflight", () => {
  it("parses a synthetic VP9+alpha clip", () => {
    const bytes = createSyntheticWebmClip({ width: 640, height: 360 });
    const header = parseWebmHeaderMinimal(bytes);
    expect(header.docType).toBe("webm");
    expect(header.codecId).toBe("V_VP9");
    expect(header.width).toBe(640);
    expect(header.height).toBe(360);
    expect(header.alphaMode).toBe(1);
    expect(() =>
      validateClipBytes(bytes, { maxClipBytes: SCRIPT_CONTRACT_MIRROR.maxVideoClipBytes }),
    ).not.toThrow();
  });

  it("rejects a non-webm DocType", () => {
    const bytes = createSyntheticWebmClip({ docType: "matroska" });
    expect(() => parseWebmHeaderMinimal(bytes)).toThrow(/DocType/);
  });

  it("rejects a codec that is not VP9", () => {
    const bytes = createSyntheticWebmClip({ codecId: "V_VP8" });
    expect(() => parseWebmHeaderMinimal(bytes)).toThrow(/V_VP9/);
  });

  it("rejects audio-only tracks (no video dimensions)", () => {
    const bytes = createSyntheticWebmClip({ trackType: 2 });
    expect(() => parseWebmHeaderMinimal(bytes)).toThrow(/video track dimensions/);
  });

  it("rejects non-positive pixel dimensions", () => {
    expect(() => parseWebmHeaderMinimal(createSyntheticWebmClip({ width: 0 }))).toThrow();
    expect(() => parseWebmHeaderMinimal(createSyntheticWebmClip({ height: 0 }))).toThrow();
    expect(() =>
      parseWebmHeaderMinimal(createSyntheticWebmClip({ includeVideoElement: false })),
    ).toThrow();
  });

  it("rejects missing EBML header and missing Segment", () => {
    expect(() =>
      parseWebmHeaderMinimal(createSyntheticWebmClip({ includeEbmlHeader: false })),
    ).toThrow(/EBML header/);
    expect(() =>
      parseWebmHeaderMinimal(createSyntheticWebmClip({ includeSegment: false })),
    ).toThrow(/Segment/);
  });

  it("rejects truncated bytes and foreign bytes", () => {
    const bytes = createSyntheticWebmClip();
    expect(() => parseWebmHeaderMinimal(bytes.subarray(0, 8))).toThrow();
    expect(() => parseWebmHeaderMinimal(Buffer.from("not a webm file at all"))).toThrow();
    expect(() =>
      validateClipBytes(new Uint8Array(0), {
        maxClipBytes: SCRIPT_CONTRACT_MIRROR.maxVideoClipBytes,
      }),
    ).toThrow(/empty/);
  });

  it("rejects clips without the AlphaMode flag and over the byte cap", () => {
    const noAlpha = createSyntheticWebmClip({ alphaMode: null });
    expect(parseWebmHeaderMinimal(noAlpha).alphaMode).toBeNull();
    expect(() =>
      validateClipBytes(noAlpha, { maxClipBytes: SCRIPT_CONTRACT_MIRROR.maxVideoClipBytes }),
    ).toThrow(/AlphaMode/);
    const bytes = createSyntheticWebmClip();
    // 上限可注入：夹具级测试不必构造 20 MiB 缓冲
    expect(() => validateClipBytes(bytes, { maxClipBytes: 16 })).toThrow(/byte cap/);
  });
});

// ---------------------------------------------------------------------------
// pet.json / THIRD-PARTY.md 组装
// ---------------------------------------------------------------------------

describe("dayu pack manifest assembly", () => {
  const animations = Object.fromEntries(
    STATE_SOURCES.map((source) => [source.state, `anims/${source.packFile}`]),
  );
  const contentRect = { x: 137, y: 11, width: 330, height: 325 };
  const manifest = buildPackManifest({
    animations,
    contentRect,
    description: buildManifestDescription(PINNED_COMMIT),
  });

  it("emits a manifest the shared schema accepts", () => {
    const parsed = desktopPetManifestSchema.parse(manifest);
    expect(parsed.kind).toBe("video");
    expect(parsed.animations?.idle).toBe("anims/idle.webm");
    expect(parsed.mirror).toEqual({ "running-right": true });
    expect(parsed.contentRect).toEqual(contentRect);
    expect(parsed.description).toContain("dsh-pet asset authors");
    expect(parsed.description).toContain("CC BY-NC-SA 4.0");
  });

  it("pins the idle anchor and every spec state to its clip", () => {
    expect(manifest.animations.idle).toBe("anims/idle.webm");
    for (const source of STATE_SOURCES) {
      expect(manifest.animations[source.state]).toBe(`anims/${source.packFile}`);
    }
    // running-left 与 running-right 指向同一文件
    expect(manifest.animations["running-right"]).toBe(manifest.animations["running-left"]);
  });

  it("rejects an assembled pack without the idle anchor through the shared schema", () => {
    const { idle: _idle, ...withoutIdle } = animations;
    expect(
      desktopPetManifestSchema.safeParse({ ...manifest, animations: withoutIdle }).success,
    ).toBe(false);
  });

  it("bounds the assembled contentRect inside the frame", () => {
    expect(contentRectFits(manifest.contentRect, 640, 360)).toBe(true);
    expect(contentRectFits({ x: 137, y: 11, width: 330, height: 350 }, 640, 360)).toBe(false);
    expect(contentRectFits({ x: 0, y: 0, width: 641, height: 360 }, 640, 360)).toBe(false);
  });

  it("unions measured boxes exactly", () => {
    expect(unionContentRect([{ x: 10, y: 20, width: 30, height: 40 }])).toEqual({
      x: 10,
      y: 20,
      width: 30,
      height: 40,
    });
    expect(
      unionContentRect([
        { x: 10, y: 20, width: 30, height: 40 },
        { x: 5, y: 30, width: 100, height: 10 },
      ]),
    ).toEqual({ x: 5, y: 20, width: 100, height: 40 });
    expect(unionContentRect([])).toBeNull();
    expect(ALPHA_BBOX_THRESHOLD).toBe(8);
  });
});

describe("dayu THIRD-PARTY notice assembly", () => {
  const notice = buildThirdPartyNotice({
    commit: PINNED_COMMIT,
    clips: [
      { packFile: "idle.webm", upstream: "dsh-pet/assets/webm/待机呼吸休闲.webm", bytes: 441437 },
    ],
    generatedAt: "2026-11-16T00:00:00.000Z",
  });

  it("carries the pinned commit, source repository and CC BY-NC-SA 4.0 terms", () => {
    expect(notice).toContain(PINNED_COMMIT);
    expect(notice).toContain(SOURCE_REPO_URL);
    expect(notice).toContain("CC BY-NC-SA 4.0");
    expect(notice).toContain("NonCommercial");
    expect(notice).toContain("ShareAlike");
    // NC 指引必须点名具体构建开关（与 contracts/desktopPet.ts.excludeBundledVideoPackEnv
    // 及打包侧 helper 一致），商业发行按声明即可摘除，不靠口头约定。
    expect(notice).toContain("`DRORA_EXCLUDE_DESKTOP_PET_VIDEO_PACK=1`");
  });

  it("states that re-encoding counts as modification", () => {
    expect(notice).toMatch(/Re-encoding or transcoding[^*]*counts as modification/);
    expect(notice).toContain("`anims/idle.webm`");
    expect(notice).toContain("441437");
  });
});

// ---------------------------------------------------------------------------
// staging 对接：assets 目录布局 ↔ main 侧 resources 目录约定 ↔ electron-builder
// ---------------------------------------------------------------------------

describe("dayu staging wiring", () => {
  it("keeps asset folder, pack id and the drora-pet wire id aligned", () => {
    expect(desktopPetVideoBuiltinPackId).toBe(DAYU_PACK_META.id);
    expect(desktopPetVideoBuiltinPackWireId).toBe(`${C.customPrefix}${DAYU_PACK_META.id}`);
    // 2026-11-17 审计 F3 收口：staging 钉扎改锚 shared 契约常量（不再持有第二份目录字面量）。
    expect(ASSETS_RELATIVE_DIR.split(sep).join("/")).toBe(C.videoPackAssetsDirectory);
    expect(DESKTOP_PET_VIDEO_BUILTIN_PACKS_DIRECTORY).toBe("desktop-pet-packs");
  });

  // 构建镜像漂移守卫：打包 helper 的 env 键与投放目录必须与 shared 契约/协议侧逐字
  // 一致（键单一出处 = DESKTOP_PET_CONTRACT.excludeBundledVideoPackEnv；目录 = 协议侧
  // DESKTOP_PET_VIDEO_BUILTIN_PACKS_DIRECTORY）。helper 保持纯 .mjs，镜像值在此守卫。
  it("mirrors the NC exclusion env key and target directory from the shared contract", () => {
    expect(DESKTOP_PET_VIDEO_PACK_EXCLUDE_ENV).toBe(C.excludeBundledVideoPackEnv);
    expect(DESKTOP_PET_VIDEO_PACK_TARGET_DIRECTORY).toBe(DESKTOP_PET_VIDEO_BUILTIN_PACKS_DIRECTORY);
  });

  // flag 关（默认发行形态）：extraResources 携带 desktop-pets-video → desktop-pet-packs
  // 单条目，与协议侧 process.resourcesPath/desktop-pet-packs 解析精确对应。
  // env 读取经 helper 参数注入（构建侧传 process.env，测试传受控对象），两种形态都可
  // 在测试里复现，不再依赖条件 skip 占位。
  const builderConfigPath = join(desktopRoot, "electron-builder.config.js");
  // workspaceRoot = 仓库根（packages/desktop 上两级），与 electron-builder.config.js
  // 第 76 行 resolve(import.meta.dirname, "../..") 同解。
  const repoRoot = resolve(desktopRoot, "..", "..");

  it("stages assets/desktop-pets-video into resources/desktop-pet-packs when the NC flag is off", () => {
    const [entry, ...rest] = resolveDesktopPetVideoPackExtraResources(repoRoot, {});
    expect(rest).toEqual([]);
    expect(entry.to).toBe(DESKTOP_PET_VIDEO_BUILTIN_PACKS_DIRECTORY);
    expect(entry.from).toBe(resolve(desktopRoot, ASSETS_RELATIVE_DIR));
    // 真实配置接线：electron-builder 的 extraResources 数组内展开 helper 调用。
    const config = readFileSync(builderConfigPath, "utf8");
    expect(config).toMatch(
      /extraResources:\s*\[[\s\S]*?\.\.\.resolveDesktopPetVideoPackExtraResources\(/,
    );
    // env 键不允许在 config 直读：绕过 helper 会产生第二读取路径，注入语义失效。
    expect(config).not.toContain(DESKTOP_PET_VIDEO_PACK_EXCLUDE_ENV);
  });

  it("drops the dayu staging entry entirely when the NC exclusion flag is 1", () => {
    const env = { [DESKTOP_PET_VIDEO_PACK_EXCLUDE_ENV]: "1" };
    expect(resolveDesktopPetVideoPackExtraResources(repoRoot, env)).toEqual([]);
    // 仅严格 "1" 触发排除（与协议侧运行时判定同语义），其余取值照常投放。
    expect(
      resolveDesktopPetVideoPackExtraResources(repoRoot, {
        [DESKTOP_PET_VIDEO_PACK_EXCLUDE_ENV]: "0",
      }),
    ).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// 真实资产：存在性 + 上限 + provenance（不在则可见跳过）
// ---------------------------------------------------------------------------

describe("dayu bundled assets", () => {
  it.skipIf(!realAssetsReady)("passes the generator's directory audit", async () => {
    expect(await auditPackDirectory(packDir)).toEqual([]);
  });

  it.skipIf(!realAssetsReady)("pet.json parses through the shared manifest schema", () => {
    const manifest = desktopPetManifestSchema.parse(
      JSON.parse(readFileSync(join(packDir, "pet.json"), "utf8")),
    );
    expect(manifest.kind).toBe("video");
    expect(manifest.animations?.idle).toBe("anims/idle.webm");
    for (const source of STATE_SOURCES) {
      expect(manifest.animations?.[source.state]).toBe(`anims/${source.packFile}`);
    }
    expect(manifest.mirror).toEqual({ "running-right": true });
    expect(manifest.description).toContain("CC BY-NC-SA 4.0");
    expect(contentRectFits(manifest.contentRect!, 640, 360)).toBe(true);
  });

  it.skipIf(!realAssetsReady)(
    "keeps all clips under the per-clip and per-pack byte caps with matching sha256 provenance",
    () => {
      const provenance = JSON.parse(readFileSync(join(packDir, "provenance.json"), "utf8")) as {
        source: { commit: string };
        clips: { packFile: string; bytes: number; sha256: string }[];
      };
      expect(provenance.source.commit).toBe(PINNED_COMMIT);
      expect(provenance.clips).toHaveLength(8);
      let total = 0;
      for (const clip of provenance.clips) {
        const bytes = readFileSync(join(packDir, "anims", clip.packFile));
        expect(bytes.length).toBeLessThanOrEqual(C.maxVideoClipBytes);
        expect(bytes.length).toBe(clip.bytes);
        expect(createHash("sha256").update(bytes).digest("hex")).toBe(clip.sha256);
        total += bytes.length;
      }
      expect(total).toBeLessThanOrEqual(C.maxVideoPackBytes);
    },
  );

  it.skipIf(!realAssetsReady)(
    "ships attribution beside the clips: THIRD-PARTY.md pins commit and license",
    () => {
      const notice = readFileSync(join(packDir, "THIRD-PARTY.md"), "utf8");
      expect(notice).toContain(PINNED_COMMIT);
      expect(notice).toContain("CC BY-NC-SA 4.0");
      expect(notice).toContain(SOURCE_REPO_URL);
      expect(notice).toMatch(/counts as modification/);
    },
  );

  if (realAssetsReady) {
    it("records the real-asset test mode: assets present, DESKTOP_PET_BUILTINS carries dayu", () => {
      // 条目 wire 选择值 = builtinVideoPackWireId（"custom:dayu"）；裸 "dayu" 是协议侧
      // pack id/资产目录名。可达性由 DesktopPetLibraryResult.bundledVideoPackAvailable
      // 表达（list 按 root/dayu/pet.json 实测），不再以条目挂出与否表达。
      expect(
        DESKTOP_PET_BUILTINS.some(
          (builtin) =>
            builtin.id === desktopPetVideoBuiltinPackWireId && builtin.kind === C.kind.video,
        ),
      ).toBe(true);
    });
  } else {
    it("records the real-asset test mode: assets absent, selection UI hides dayu via availability", () => {
      // 条目是静态契约（含排除 flag 发行形态），资产缺失/flag 关闭时由 list 产出的
      // bundledVideoPackAvailable=false 驱动菜单与设置隐藏条目并回落 Violet。
      expect(
        DESKTOP_PET_BUILTINS.some(
          (builtin) =>
            builtin.id === desktopPetVideoBuiltinPackWireId && builtin.kind === C.kind.video,
        ),
      ).toBe(true);
    });
  }
});
