import assert from "node:assert/strict";
import test from "node:test";
import { DESKTOP_PET_CONTRACT as C } from "@drora/shared";
import { desktopPetOverlayContent } from "../src/main/desktopPetOverlayContent.js";

test("pet and activity documents are isolated and contain no task data or executable scripts", () => {
  for (const locale of ["en-US", "zh-CN"] as const)
    for (const tray of [false, true]) {
      const html = desktopPetOverlayContent(locale, tray);
      assert.match(html, /default-src 'none'/);
      // media-src 守卫（2026-11-17 契约收口，审计项 F2）：期望片段同样由契约常量拼装，断言里不出现
      // 第二份 "drora-pet:" 手写字面量——scheme 改名时生产与断言同源于
      // DESKTOP_PET_CONTRACT.scheme，此处只锚定「CSP 指令由契约常量拼装」这一事实。
      assert.ok(html.includes(`media-src ${C.scheme}:`));
      assert.doesNotMatch(html, /<script/);
      assert.match(html, new RegExp(`<html lang="${locale.startsWith("zh") ? "zh" : "en"}">`));
      assert.match(html, /prefers-color-scheme:dark/);
      assert.match(html, /font-size:var\(--text-ui-base\)/);
      assert.match(html, tray ? /id="activities"/ : /id="pet-art"/);
    }
});
