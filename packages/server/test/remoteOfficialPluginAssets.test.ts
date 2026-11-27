import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { OFFICIAL_DESIGN_REQUIRED_SEED_PATHS } from "../../../apps/drora-cli/packages/bootstrap/src/app/official-plugin-definitions.js";
import { REMOTE_AGENT_OFFICIAL_PLUGIN_REQUIRED_RELATIVE_PATHS } from "../src/remote/droraAgentOfficialPluginAssets.js";

// design 的规则文件与脚本是会话里按需读取/执行的，远端缺一份只会在用到时失败；远端部署前的必需路径
// 因此要覆盖本地 seed 的全部必需路径。server 运行时不依赖 bootstrap，这里机械对照两份清单。
describe("remote official plugin required paths", () => {
  it("design 远端清单与本地 seed 一致，规则和运行时脚本与磁盘一致", () => {
    const remote = REMOTE_AGENT_OFFICIAL_PLUGIN_REQUIRED_RELATIVE_PATHS.filter(
      (path) =>
        path.startsWith("design-plugin/") && path !== "design-plugin/.zcode-plugin/plugin.json",
    );
    expect(remote.sort()).toEqual(
      OFFICIAL_DESIGN_REQUIRED_SEED_PATHS.map((path) => `design-plugin/${path}`).sort(),
    );
    const seeds: readonly string[] = OFFICIAL_DESIGN_REQUIRED_SEED_PATHS;
    // 规则文件按需读取，少登记一份只会在用到时才报错：seed 清单必须等于随包 references 目录。
    const referencesDir = fileURLToPath(
      new URL(
        "../../../apps/drora-cli/packages/design-plugin/skills/design/references/",
        import.meta.url,
      ),
    );
    expect(seeds.filter((path) => path.startsWith("skills/design/references/")).sort()).toEqual(
      readdirSync(referencesDir)
        .filter((name) => name.endsWith(".md"))
        .map((name) => `skills/design/references/${name}`)
        .sort(),
    );
    // build-catalog.mjs / frontmatter.mjs 只用于开发时生成目录。其余脚本按当前 seed 版本校验。
    const scriptsDir = fileURLToPath(
      new URL(
        "../../../apps/drora-cli/packages/design-plugin/skills/design/scripts/",
        import.meta.url,
      ),
    );
    expect(seeds.filter((path) => path.startsWith("skills/design/scripts/")).sort()).toEqual(
      readdirSync(scriptsDir)
        .filter(
          (name) =>
            /\.(?:mjs|js)$/.test(name) &&
            name !== "build-catalog.mjs" &&
            name !== "frontmatter.mjs",
        )
        .map((name) => `skills/design/scripts/${name}`)
        .sort(),
    );
  });
});
