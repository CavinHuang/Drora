# Third-party notices — dayu (大肥鱼) bundled video pack

Bundled clips for the `dayu` desktop pet video pack.

## Source

- Repository: https://github.com/PC2005-cloud/dsh-pet
- Pinned commit: `572cf0ff68e7ffbe76afe4ba5fd8ae99ec7e0733`
- Asset directory: `dsh-pet/assets/webm/` (per-clip provenance in `provenance.json`)
- Generated: 2026-11-16T09:19:39.650Z

## License

The whale-girl (大肥鱼) character clips are licensed **CC BY-NC-SA 4.0 (Attribution-NonCommercial-ShareAlike 4.0 International)**
(https://creativecommons.org/licenses/by-nc-sa/4.0/) by the original dsh-pet asset authors. Upstream states the
same terms in its README: code is MIT, the media assets are non-commercial,
and public redistribution of the assets or derivatives requires attribution
to https://github.com/PC2005-cloud/dsh-pet.

Key terms:

1. **Attribution** — this notice file and the pack manifest description credit
   the source; do not remove them when redistributing the pack.
2. **NonCommercial** — the clips may not be used commercially. A commercial
   Drora distribution must exclude this pack wholesale by setting the
   `DRORA_EXCLUDE_DESKTOP_PET_VIDEO_PACK=1` build flag (see
   specs/desktop-pet-video-packs.md §Packaging); without it the pack is
   staged into app resources at build time.
3. **ShareAlike** — modifications of these clips must be released under
   CC BY-NC-SA 4.0 as well. **Re-encoding or transcoding to meet clip bounds
   counts as modification** and stays covered by this notice.

## Bundled clips

The clips below ship byte-for-byte as published upstream (no re-encode),
sha256 recorded in `provenance.json`:

| Pack file                 | Upstream clip                                  | Bytes  |
| ------------------------- | ---------------------------------------------- | ------ |
| `anims/idle.webm`         | dsh-pet/assets/webm/待机呼吸休闲.webm          | 441437 |
| `anims/running.webm`      | dsh-pet/assets/webm/工作状态-忙碌点按.webm     | 475613 |
| `anims/waiting.webm`      | dsh-pet/assets/webm/工作状态-原地踱步张望.webm | 471725 |
| `anims/review.webm`       | dsh-pet/assets/webm/工作状态-雀跃庆祝.webm     | 488024 |
| `anims/failed.webm`       | dsh-pet/assets/webm/工作状态-垂头叹气冒汗.webm | 198937 |
| `anims/waving.webm`       | dsh-pet/assets/webm/点击回应-元气挥手.webm     | 421669 |
| `anims/jumping.webm`      | dsh-pet/assets/webm/点击回应-开心跃动.webm     | 538110 |
| `anims/running-left.webm` | dsh-pet/assets/webm/原地左转奔跑.webm          | 614526 |

Known rendering note: the clips carry a faint (alpha ≤ 7/255) background
rectangle upstream ships with; Chromium compositing keeps it invisible.
