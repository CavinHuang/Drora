# Desktop pet video animation packs

## Scope and reference

Sprite atlases cap action variety: the shared Codex grid is 8 columns × 9/11 rows,
so a pack can never exceed the nine tracks. Community desktop pets (surveyed
2026-11-16, prior art: `github.com/PC2005-cloud/dsh-pet`, MIT code) demonstrate
that transparent VP9-alpha WebM clips scale to 100+ actions inside the same
Electron transparent-window shell. This spec adds an opt-in **video pack** type
beside the existing sprite packs. It is a deliberate Drora extension: Codex has
no video packs. All implementation lives in new modules; no restored files are
touched and no upstream parity behavior changes.

dsh-pet is the mechanism reference for playback/protocol design (MIT code), and
the source of one curated bundled character: its "大肥鱼" whale-girl assets are
CC BY-NC-SA 4.0 (non-commercial, share-alike) and ship under that license with
full attribution — see License and provenance below. No other dsh-pet media is
redistributed, and dsh-pet code is never copied into Drora.

Base contract: [Codex desktop pet compatibility](desktop-pet-codex-parity.md).
Everything not overridden here (selection, settings persistence, tray, pointer
semantics, projection ownership, badge, menu) stays unchanged. The index at
[desktop-pet.md](desktop-pet.md) links this spec.

## Product contract

- Desktop only, opt-in, one pet at a time. A video pack is chosen through the
  same selection/settings path as sprite packs. One **bundled video built-in**
  ships (id `dayu`, stable, below); the four sprite built-in IDs stay sprite
  packs and are untouched. Unknown/unavailable selections still fall back to
  the standard Violet sprite pack.
- Pack layout: `${Drora data root}/pets/<folder>/pet.json` with an additive
  `kind` discriminator — `"spritesheet"` (default, today's behavior) or
  `"video"`. A `kind: "video"` manifest replaces `spritesheetPath` with:
  - `animations`: object mapping state names to relative clip paths (default
    directory `anims/`). Only the shared Codex state vocabulary is valid v1:
    `idle`, `running-right`, `running-left`, `waving`, `jumping`, `failed`,
    `waiting`, `running`, `review`. State names are the single wire vocabulary;
    no pack-local aliases.
  - `contentRect`: optional `{ x, y, width, height }` in video pixel units
    describing where the pet body lives inside the frame. Default: full frame.
  - `mirror`: optional package-level object mapping state names to booleans
    (`"mirror": { "running-right": true }`), each truthy entry rendering that
    state's clip with `scaleX(-1)`. `animations` entries stay plain relative
    path strings; a manifest that nests `mirror` inside per-clip entries is a
    malformed pack. Mirror keys must reference states that `animations` maps —
    a `mirror` entry without a clip is a manifest validation error. Sprite
    packs bake direction into mirrored rows; video packs reuse one clip for the
    opposite drag direction via `mirror`.
    (Shipped syntax — 2026-11-16 review: the per-clip `mirror: true` field form
    this section originally described was never implemented; the package-level
    map is the contract, mirrored by the bundled `dayu` pet.json.)
  - Exactly one clip must map to `idle` — the fallback anchor. Other states are
    optional.
- Clip requirements: WebM container, VP9 + alpha ("vp09" with alpha
  supplementary), no audio track required (audio is ignored in v1). Bounded
  preflight in Main: EBML header parse for dimensions, per-file byte cap
  (`maxVideoClipBytes`, contract constant), per-pack file count and total-size
  caps. The authoritative check is renderer-side decode: a clip that fails to
  decode, or whose decoded dimensions contradict the manifest, is rejected like
  a corrupt image — it must not replace the current artwork nor disable
  hit-testing of a newer successful configuration (same stale-decode rule as
  sprites).
- Import/export: the existing import-directory flow accepts video packs with the
  same copy/realpath/malformed-skips-individually rules. Export of an owned
  custom video pack copies the folder verbatim. The v1→v2 upgrade action does
  not apply to video packs. Deletion stays custom-only. The `create-pet`
  creation skill is out of scope for video packs in v1.
- Settings UI: the selection list treats both kinds uniformly (name, preview,
  refresh, import, export, delete, open folder). A video pack's preview shows a
  paused first frame or a short playing preview — never an unbounded autoplay
  list. Preview payload stays bounded; it references clip URLs, it does not
  inline bytes. The preview does not depend on the desktop-pet switch: choosing
  a character while the pet is off shows the same preview as when it is on,
  exactly like sprite packs (2026-11-25 revision; see the protocol section).

## Bundled video built-in: `dayu`

One curated video pack bundles the dsh-pet whale-girl character so the video
path ships with real content and is selectable out of the box. Stable ID
`dayu`; `DESKTOP_PET_BUILTINS` gains a fifth entry carrying its kind. Selection
never emits bare `dayu` on the wire: the value menus and settings send is
`custom:dayu` (`DESKTOP_PET_CONTRACT.builtinVideoPackWireId`), which the library
routes to the bundled pack root through the `custom:` prefix; bare `dayu` is
only the protocol-side pack id (asset directory name), fails the character-id
schema, and a stray emission falls back to Violet. Only the
nine-state curated set is bundled — not the full dsh clip pool:

| State         | Source clip (dsh-pet asset)           | Notes                                         |
| ------------- | ------------------------------------- | --------------------------------------------- |
| idle          | 待机呼吸休闲                          | loop                                          |
| running       | 工作状态-忙碌点按                     | loop                                          |
| waiting       | 工作状态-原地踱步张望                 | loop                                          |
| review        | 工作状态-雀跃庆祝                     | once                                          |
| failed        | 工作状态-垂头叹气冒汗                 | once                                          |
| waving        | 点击回应-元气挥手                     | once                                          |
| jumping       | 点击回应-开心跃动                     | loop while hover; confirm choice in bundle QA |
| running-left  | 原地左转奔跑                          | loop; native facing                           |
| running-right | 原地左转奔跑（`mirror` 映射翻转渲染） | loop; flipped render                          |

The dsh work-status set has no equivalent for our thinking/result sub-tiers —
the nine-state scope already excludes them. `contentRect` is measured from the
actual assets at bundle generation (dsh's own reference width is ~462 px inside
a 640×360 frame) and recorded in the generated manifest, not guessed.

Packaging: bundled clips are staged into app resources at build time (the
existing desktop asset staging path / electron-builder resource copy), never
embedded as base64 TS. The protocol handler serves built-in packs from the
resources directory and custom packs from the library directory behind the
same containment rules. A build flag excludes the `dayu` pack wholesale so a
distribution that cannot accept the NC license drops it without code changes.
Bundle generation pins the exact upstream commit hash into the pack's
provenance record.

## License and provenance

- Bundled clips are © the original dsh-pet asset authors, licensed
  **CC BY-NC-SA 4.0** (attribution, non-commercial, share-alike). Source:
  `github.com/PC2005-cloud/dsh-pet`, asset directory `dsh-pet/assets/webm/`,
  pinned commit recorded at bundle time.
- A `THIRD-PARTY.md` notice ships adjacent to the staged clips and the pack
  manifest `description` carries a short credit; the settings row shows the
  pack description, so attribution is user-visible without extra UI.
- Share-alike: any modification of these clips must be released under
  CC BY-NC-SA 4.0 as well. Re-encoding to meet the clip bounds counts as
  modification and is covered by the same notice file.
- Non-commercial: if a Drora distribution is commercial, the `dayu` pack must
  be excluded via the build flag. This constraint is binding on releases, not
  just on this repository's source.

## State semantics and playback

Mode derivation is unchanged: the runtime projection owns
`working/attention/completed/error/idle`; the player maps modes to state names
exactly as today (`desktopPetPlayer.ts`). Video packs change **how** a state is
rendered, never **which** state is active.

- Loop-until-condition-changes states: `idle` and `running` loop for the
  duration of the derived mode; `waiting` loops while attention persists;
  `running-left`/`running-right` loop while the drag is active;
  `jumping` loops while hover persists (the parity acceptance case
  "keep jumping while hovered"). Sprite tracks play three cycles then join the
  idle loop because cells are short; video clips are authored as complete
  loops, so the equivalent rule is **loop while the driving condition holds**.
- Once-then-fallback states (`waving`, `failed`, `review`): the clip plays one
  cycle, then the player falls back to the `idle` clip while the driving
  condition remains (greeting ends into idle, terminal flashes settle into
  idle until the mode changes). Repeated identical projections must not
  restart playback — the same invariant as sprites, enforced by the existing
  render-key mechanism. Re-deriving an already-consumed once state under its
  unchanged driving condition (hover round-trips, preference toggles) keeps
  the idle fallback instead of replaying the clip; leaving the driving
  condition and returning (completed → working → completed) plays it again
  (2026-11-16 replay-suppression fix).
- Fallback chain: requested state → `idle` clip. Missing drag clips fall back
  to `idle` during drag; a missing `jumping` clip makes hover a visual no-op.
  The fallback is silent and deterministic; packs are listed with which states
  they provide.
- v2 look poses (16-direction rows 9/10) are not applicable to video packs.
  Reduced motion renders the first decoded frame statically, matching sprite
  behavior.
- Priority stays drag > hover > derived mode; greeting fires once on first
  load; drag has no inertial throw (the parity `usesOrbPhysics` guard remains
  excluded).
- Playback uses two `<video>` elements double-buffered (swap sources only after
  the incoming clip reaches playability) to avoid flash frames. Rendering is
  paused when the pet window is hidden and resumes when shown. Late decode
  failures from a superseded configuration are dropped by the existing
  generation token.

```mermaid
sequenceDiagram
  participant UI as Settings renderer
  participant M as Main pet controller
  participant L as Library (files + validation)
  participant P as Pet preload player
  participant V as drora-pet:// protocol handler
  UI->>M: library command (select/import/preview)
  M->>L: parse manifest, EBML preflight, realpath containment
  L-->>M: validated pack descriptor (kind, clips, contentRect)
  M->>P: configure { kind:"video", clip URLs, contentRect, size }
  P->>V: lazy-load idle clip (drora-pet://pack/custom%3Adayu/anims/idle.webm)
  Note over P,V: the pack id rides the first path segment URL-encoded and the authority is the fixed host pack - a standard scheme parses its authority as a domain, where a decoded colon is forbidden, so an encoded id in the authority is an Invalid URL before the handler runs
  V-->>P: bounded bytes (MIME video/webm, size cap enforced)
  P->>P: decode-verify dimensions, swap double buffer, render
  Note over M,P: runtime projection → mode changes reuse this same configure path
```

## Hit testing, geometry and protocol

- Hit testing stays pixel-accurate: on pointer events only (never per frame),
  the player draws the current clip frame into the offscreen canvas and reads
  alpha. Coordinates map through `contentRect` scaling. If readback is
  unavailable, the fallback is the scaled `contentRect` box. The readback only
  works because clips are CORS-clean media (see the protocol section): without it
  the overlay's `data:` origin taints the canvas and every pet silently ran on the
  box fallback (2026-11-25).
- Window geometry (frame-box model, 2026-11-16 review): scale = configured
  width ÷ `contentRect.width` (DIP per video pixel). The window carries the
  whole video frame inside an 8 DIP transparent padding on each side, so window
  DIP size = video dimensions × scale **+ 16** — structurally the same margin
  the sprite window already applies. The frame fills that inner box from the
  padding origin; the pet body sits at `8 + contentRect.{x,y} × scale`, and
  drag anchors and tray positioning offset by the same formula (tray docks to
  the body, not the frame background). The badge is deliberately kept at the
  window frame corner (2026-11-16 review): it is a window-level affordance,
  and offsetting it would float it over the invisible frame background —
  revisit only with a visual reason. Pointer coordinates map
  through `(point − 8) ÷ scale`; points outside the frame box or outside the
  body resolve as transparent before any alpha readback. The size setting range
  (80–224 DIP) applies to the **pet body width**, identical to sprites.
  `contentRect` degenerate/oversized values are manifest validation errors.
- Main registers one privileged custom scheme, `drora-pet` (name lives in
  `DESKTOP_PET_CONTRACT` — single source), handled by `protocol.handle`. It
  serves only files whose realpath resolves inside a **registered pack root**.
  Registration is the only serving criterion, and it happens only after full
  library validation (manifest schema, EBML preflight, size caps). A
  registered root stays servable regardless of the desktop-pet switch
  (2026-11-25 revision). The earlier rule — the serving gate followed pet
  enablement, so disabling the pet returned 404 for everything — made every
  video-pack preview fail with the unavailable placeholder whenever the pet was
  off, while sprite previews, which are inline data, were never affected. The
  pet controller clears all registrations when it is disposed. The
  registration table is bounded (the most recent 8 roots) and pack-level
  boundaries stay with it plus two-way realpath containment, so what is
  reachable never exceeds what was validated. The settings preview shows its
  visible unavailable placeholder only for genuinely unavailable packs
  (NC-flag exclusion, deleted or broken packs, undecodable clips). MIME is
  always `video/webm`; the per-response size cap mirrors `maxVideoClipBytes`;
  traversal/query/symlink escapes return 404; no listing. The overlay document
  CSP gains `media-src drora-pet:` — nothing else opens up (`default-src
'none'` stays).
- Clip URL shape: `drora-pet://pack/<encodeURIComponent(pack id)>/<encoded
relative path>`. The authority is a fixed, always-valid host and the pack id
  rides the first path segment. `drora-pet` is registered `standard`, and a
  standard scheme parses its authority as a domain: the host is
  percent-decoded first and a decoded `:` is a forbidden domain code point.
  The 2026-11-16 shape that put the encoded id in the authority
  (`drora-pet://custom%3Adayu/…`) was therefore an Invalid URL in Chromium —
  `<video>` raised `MEDIA_ERR_SRC_NOT_SUPPORTED` and the request never reached
  the handler — even though Node's URL parser accepted it, because Node does
  not treat the unregistered scheme as standard. Verified in the running
  Electron 44.7.0 renderer on 2026-11-25. Protocol tests pin the
  standard-scheme host rule (the decoded authority must contain no forbidden
  domain code point), which fails on the old shape under Node as well.
- CORS-clean media (2026-11-25, verified in Electron 44.7.0): the pet overlay is
  a `data:` document and clips come from `drora-pet://pack`, so a clip drawn into
  a canvas taints it — `getImageData` raises `SecurityError` and the
  pixel-accurate hit test degrades to the `contentRect` box, which stops letting
  the pointer pass through the transparent parts of the frame (in a mid-idle
  `dayu` frame only about a sixth of the pixels are opaque). Three pieces make
  the readback legal: the scheme is registered `corsEnabled`, the handler
  answers with `Access-Control-Allow-Origin: *` (clips are static pack files
  that carry no user data), and the player's `<video>` elements carry
  `crossorigin="anonymous"`, set before any `src`. The settings preview does
  not use CORS mode and is unaffected.
- Known Chromium behavior (2026-11-25, Electron 44.7.0): within one page, once a
  clip URL has failed to load, the media layer does not request it again — it
  reuses the data cached by the failed attempt — so the clip keeps failing even
  after the protocol serves it again, until the page reloads. Production paths
  never hit this: preview and playback both register the pack before the first
  request. It does mean that replacing a custom pack under the same id needs a
  window reload before the new clips show.
- Clips are referenced by URL and lazily loaded; configurations never carry
  clip bytes over IPC (the data-URL image path does not extend to video — it
  would multiply memory by ~1.33 and blow the 30 MiB IPC payload guard).

## Contract and module placement

- Shared contract additions (all additive, in `packages/shared/src/contracts/
desktopPet.ts` constants region): `kind` union, `scheme`, `maxVideoClipBytes`,
  `maxVideoClipsPerPack`, `maxVideoPackBytes`, default clip directory, and the
  `animations`/package-level `mirror` map/`contentRect` manifest schemas plus a
  video-variant configuration/preview schema; every `DESKTOP_PET_BUILTINS`
  entry carries its `kind`, and `DesktopPetLibraryEntry` gains an optional
  `kind` so library entries pass their pack kind through (settings gate the
  video-inapplicable v1→v2 upgrade on it, not on `spriteVersionNumber`, which
  is a parse placeholder `1` for video packs). Zod refinements reject
  sprite-required fields on video packs and vice versa.
- New modules only: the protocol handler and video-pack validation live in the
  managed `packages/desktop/src/desktop-pet-video/` module (registered in
  `architecture-policy.yaml`; public entrypoints `desktopPetVideoProtocol.ts`,
  `desktopPetPlayerVideo.ts` and `desktopPetVideoGeometry.ts` — the geometry
  entry was added 2026-11-17 when the shared geometry helpers moved into the
  module and main/preload import them directly). Main assembles the handler and
  library validation from `desktopPetWindow.ts`, `desktopPetLibrary.ts` and
  `desktopPetConfiguration.ts` (preview root registration); the player's video
  branch is `desktopPetPlayerVideo.ts`, composed by the preload
  `desktopPetPlayer.ts`. No restored files, no sprite-path edits beyond the
  discriminator branch points.
- Preload dependency boundary (2026-11-25, real-machine regression): the pet
  window is a sandboxed renderer whose preload can only load a small set of
  `electron` APIs. From 2026-10-31 the preload took `desktopPetPersonaExpression`
  from the main-process extension entry `drora-extensions/desktopPet.ts`, which
  pulled `@drora/services/node`, `main/desktopPetWindow.ts` and the library
  into its dependency graph. The built preload kept a top-level
  `require("@drora/services/node")` and failed with `module not found` on
  load, so no animation, hit-test or drag logic was ever registered — sprite
  and video pets alike showed an empty window, and neither the type check nor
  the architecture check covered this edge. The preload now imports the pure
  module that defines the function (`desktopPetPersonaExpression.ts`). Two
  guards: `desktopPetPreloadBoundary.test.ts` analyses the entry's dependency
  graph (desktop-internal inputs are whitelisted, the runtime packages
  services/rpc/client/server are rejected), and the smoke script loads the
  real preload bundle in a sandboxed window for both a video and a sprite pack.
- `IPlatformService` surface is unchanged; library requests reuse the existing
  typed channels. Web/mobile remain excluded from all pet controls.

## Acceptance and evidence matrix

| Case                                                                                                                                                      | Required evidence                          |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| video manifest parse, defaults, `kind` discriminator round trip                                                                                           | library tests                              |
| bad EBML, dimension mismatch, oversized clip, too many clips, pack total cap                                                                              | library tests                              |
| traversal/symlink escape via protocol, wrong MIME, 404 fallback, size cap                                                                                 | protocol handler tests                     |
| import/export/delete for video packs, source untouched, restart survival                                                                                  | library + native E2E                       |
| loop-until-mode-change, once-then-fallback, greeting, no-restart invariant                                                                                | animation tests + renderer E2E             |
| missing-clip fallback chain (drag/hover/terminal → idle), reduced motion                                                                                  | animation tests                            |
| stale decode failure does not kill newer config or hit-testing                                                                                            | player regression                          |
| hidden-window pause/resume, buffer swap without flash                                                                                                     | player tests (renderer E2E where feasible) |
| pixel hit test through contentRect scaling; box fallback                                                                                                  | player tests + native E2E                  |
| size range maps to body width; tray offsets by contentRect; badge stays at window corner (deliberate, geometry section)                                   | layout tests + native E2E                  |
| settings preview bounded, both kinds listed uniformly, zh/en                                                                                              | ui tests                                   |
| clip URL parses under standard-scheme host rules (decoded authority has no forbidden domain code point); round trip for builtin, spaced and non-ASCII ids | protocol handler tests                     |
| settings preview loads with the pet disabled; registered roots stay servable; disposal clears registration                                                | protocol handler tests + controller test   |
| real Electron: clip URL parses, every bundled clip decodes with an alpha channel, canvas readback is origin-clean, registration alone is what serves      | desktop-pet-video-protocol-smoke.cjs       |
| pet preload dependency graph stays inside the sandbox-safe set                                                                                            | preload boundary test                      |
| real pet window (sandboxed preload bundle + overlay document + configure IPC) becomes ready for a video pack and for a sprite pack                        | desktop-pet-video-protocol-smoke.cjs       |
| `dayu` bundle: nine clips pass bounds, contentRect matches assets, attribution file ships, build flag excludes pack cleanly                               | bundle generation check + packaging test   |
| selection fallback to Violet for unknown/broken video pack                                                                                                | controller E2E                             |

New desktop E2E candidates start under `manual-review/pending` per the
repository lifecycle. Record actually executed checks and platform limits;
unit tests do not substitute for cross-platform native playback proof
(follow-up real-machine pass on Windows is expected for VP9-alpha compositing).
`pnpm --filter @drora/desktop test:desktop-pet-video-protocol-smoke` runs the
protocol, decoding and pet-window chain in the real Electron build on the
current platform (added 2026-11-25 after every unit test was green while no
clip could load: Node's URL parser and stubbed `<video>` elements cannot stand
in for Chromium).

## Non-goals (v1)

- Extended life-action pools (menu clip playback, weighted random action
  scheduling, `noMirror`/facing): deferred; requires its own spec when taken.
  Bundling dsh clips beyond the curated nine-state set belongs to that future
  scope, not to this one.
- Inertial throw/physics: still excluded by the parity guard.
- HEVC/Safari transcode path: Electron is Chromium everywhere; VP9 alpha
  suffices.
- Audio in clips, multi-pet, AI video generation pipeline, `create-pet` skill
  support for video packs.
