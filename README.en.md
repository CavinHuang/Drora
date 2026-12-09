# Drora

  <p>
    <a href="https://github.com/CavinHuang/Drora/actions/workflows/ci.yml"><img src="https://github.com/CavinHuang/Drora/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  </p>
<p align="center">
  <a href="https://applink.feishu.cn/client/chat/chatter/add_by_link?link_token=47ag983c-8fcb-4d6d-814b-5395193a712c&amp;qr_code=true">Feishu community</a> ·
  <a href="https://discord.gg/z9aBcQXZQ3">Discord</a>
</p>
<p align="center">
  <a href="README.md">简体中文</a> | English
</p>

Drora is an AI coding workspace with desktop, browser, and terminal interfaces. This repository contains the clients, backend services, shared UI, and Agent CLI and runtime source code.

## Project Positioning

This repository is a restored and renamed distribution of the official open-source [ZCode](https://github.com/zai-org/ZCode): branding, package names, environment variables, and command names are mapped to Drora per the [rename spec](specs/drora-rename.md). Upstream iterations are followed in full, and every divergence is recorded in the [divergence ledger](specs/drora-divergence-ledger.md). The current upstream baseline is **ZCode v4.0.0** (migration plan and decisions: [specs/upstream-v4.0.0-migration.md](specs/upstream-v4.0.0-migration.md) and earlier migration specs).

Self-developed and extended capabilities live alongside the official tree in dedicated directories: the self-hosted remote-control relay server (`packages/relay-v2-server`, coexisting with official remote control; mobile web in `packages/mobile-web`), desktop pets, the persona system, agents-team multi-agent collaboration, the built-in obsidian plugin, extension host seams (`drora-extensions` / `plugin-ui`), and the product website (`apps/website`). Voice input and other covered features follow the official implementation; restoration zones such as `packages/zcode-cua*` stay byte-aligned with the official distribution to keep alignment tests effective. Engineering governance (spec-first workflow, architecture gates, pre-push checks) is described in [AGENTS.md](AGENTS.md).

| Interface                    | Purpose                                                                                   | Development command            |
| ---------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------ |
| Desktop                      | Electron desktop application                                                              | `pnpm dev:desktop`             |
| Web / Drora CLI distribution | Terminal and browser workspace; packages the TUI, Web client, backend, and Agent together | `pnpm dev:web`                 |
| Agent CLI                    | The `drora` terminal interface, which also provides the Agent runtime for Desktop and Web | `pnpm --filter @drora/cli dev` |

## Download

No build required - grab the latest build from the [Releases](https://github.com/CavinHuang/Drora/releases/latest) page:

| File                                                               | Description                                                                          |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| `Drora-<version>-win-x64.exe` / `win-arm64.exe`                    | Windows desktop installer (NSIS)                                                     |
| `Drora-<version>-mac-arm64.dmg` / `mac-x64.dmg` (and `.zip`)       | macOS desktop app                                                                    |
| `drora-windows-x64.exe` / `drora-darwin-arm64` / `drora-linux-x64` | Single-file Agent CLI, **run it from a terminal** (double-clicking flashes a window) |

All artifacts are built from source by GitHub Actions; `SHA256SUMS.txt` provides checksums and `latest*.yml` feeds the in-app auto-update. Installers are unsigned: on Windows choose "Run anyway", on macOS allow the app under "Privacy & Security" on first launch.

## Updates

- **2026-12-07**: Updated to Drora v4.2.0.
- 2026-12-07: Updated to Drora v4.1.2.
- 2026-11-23: Updated to Drora v4.0.0.
- 2026-11-12: Updated to Drora v3.18.2.
- 2026-11-12: Updated to Drora v3.18.1.
- 2026-11-11: Updated to Drora v3.18.0.
- 2026-11-03: Updated to Drora v3.17.2.
- 2026-10-30: Updated to Drora v3.17.1.
- 2026-10-29: Updated to Drora v3.17.0.
- 2026-10-19: Updated to Drora v3.16.2.
- 2026-10-16: Updated to Drora v3.16.1.
- 2026-10-16: Updated to Drora v3.15.4.
- 2026-10-10: Updated to Drora v3.15.1.
- 2026-9-23: Updated to Drora v3.14.3.

## Setup

Install Git, Node.js **24.14.0**, and pnpm **10.33.2**. [mise.toml](mise.toml) is the source of truth for tool versions. Run all development and packaging commands below from the repository root.

```bash
pnpm bootstrap
```

`pnpm bootstrap` installs workspace dependencies, prepares local desktop runtime assets, and runs `build:bootstrap`.

The Agent CLI and runtime source code lives in [apps/drora-cli/](apps/drora-cli/) as a regular directory included when you clone this repository. No separate checkout or Git submodule initialization is required.

Additional setup and build commands:

| Command                        | Purpose                                                                                                                             |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm install`                 | Install dependencies                                                                                                                |
| `pnpm prepare:desktop-runtime` | Prepare desktop runtime assets, including remote assets by default                                                                  |
| `pnpm prepare:remote-assets`   | Prepare remote runtime assets separately                                                                                            |
| `pnpm bootstrap:with-remote`   | Set up dependencies and local and remote assets, then build the relevant packages sequentially; skip the desktop application bundle |
| `pnpm build`                   | Recursively run each workspace package's build script, including its asset preparation steps                                        |

The default `bootstrap` skips remote asset preparation and is suitable for local desktop development. Run the corresponding preparation command when working with remote workspaces or validating remote distribution assets.

## Development and Usage

### Desktop

```bash
pnpm dev:desktop

# Use the test environment
pnpm dev:desktop:test
```

`pnpm dev:desktop` defaults to `pnpm dev:desktop:prod` and uses production service configuration. The startup script prepares local runtime assets, builds the desktop Agent, then starts Electron and source watchers.

Set `ZCODE_DATA_BASE_DIR` to use a separate development data directory. For example, on macOS / Linux:

```bash
ZCODE_DATA_BASE_DIR="$HOME/.drora-dev-home" pnpm dev:desktop:test
```

### Web Development

Use development mode when editing Web or backend source code:

```bash
pnpm dev:web

# Set the backend workspace (macOS / Linux)
ZCODE_SERVER_WORKSPACE=/path/to/project pnpm dev:web
```

This starts both the Web development server (default: `http://localhost:5173`) and the backend (default: `http://localhost:3030`). Open the Web development server in your browser. `/ws` and general `/api` requests are proxied to the local backend; `/api/v1/oauth/token` is proxied separately to the configured product service.

After changing Agent source code, run `pnpm --filter @drora/cli... build` and restart the service. To validate the complete distribution, extract and run it as described under Packaging → Drora CLI distribution below.

### Drora CLI distribution

The command-line distribution includes the TUI, Web client, and Agent behind one `drora` command. With no arguments it starts the TUI; a leading `--web` starts Web mode; all other arguments go to the existing Agent CLI. Both modes run locally without Electron.

```bash
# Start the terminal UI by default
drora

# Start the Web interface
drora --web

# Set the project and port without opening a browser automatically
drora --web --workspace /path/to/project --port 3030 --no-open

# Show CLI or Web options
drora --help
drora --web --help
```

In Web mode, it uses the current directory as the workspace, listens on `127.0.0.1` without token authentication by default, selects an available port, and opens a browser. Use the URL printed in the terminal and press `Ctrl+C` to stop the service. For LAN access, use `--host 0.0.0.0`; listening on a non-local address generates an access token by default. Use the token-bearing URL printed in the terminal. Set a token with `--token`, or disable token authentication with `--no-token`.

When starting the general Web service's HTTP entry directly, configure API/WebSocket authentication with `ZCODE_SERVER_AUTH_TOKEN`. When creating the service programmatically, use the `authToken` option.

See Packaging below for build instructions. `pnpm build:drora` only creates the distribution; it does not replace an existing `drora` on `PATH`. If the command still points to an older installation or another checkout, check it with `command -v drora` on macOS / Linux or `where.exe drora` on Windows.

### CLI Source Development

See the [CLI usage guide (Chinese)](apps/drora-cli/docs/usage/README.md) for model configuration, non-interactive runs, tools and extensions, batch evaluation, and trajectory capture.

Use the source entry when developing the TUI or Agent:

```bash
pnpm --filter @drora/cli dev --help
pnpm --filter @drora/cli dev

# Build the CLI and its workspace dependencies
pnpm --filter @drora/cli... build
node apps/drora-cli/packages/cli/dist/drora.cjs --help
```

This entry runs the Agent CLI directly and does not handle the distribution's `--web` switch. Use `pnpm dev:web` for Web development, or the extracted `bin/drora.mjs` shown below to test the unified command.

### UI Plugin development

See the [UI Plugin guide](UI_PLUGIN.en.md) for the Excalidraw workflow, supported APIs, plugin installation and updates, and host debugging.

**Plugin PRs in `drora-plugins` must declare whether they affect a UI Plugin and list the plugin names in the PR template.** See the [required plugin-type declaration](UI_PLUGIN.en.md#declare-the-plugin-type-in-pull-requests).

## Configuration

The root [.env.example](.env.example) provides sample service URLs and build configuration. Copy it to `.env` as needed and place local overrides in `.env.local`. Select the Desktop development environment with `dev:desktop:test` or `dev:desktop:prod`.

| Setting                              | Purpose                                                                                 |
| ------------------------------------ | --------------------------------------------------------------------------------------- |
| `ZCODE_DATA_BASE_DIR`                | Base directory for application data, stored under its `.drora/` subdirectory            |
| `ZCODE_SERVER_WORKSPACE`             | Workspace path for the Web backend                                                      |
| `ZCODE_BUILTIN_PROVIDER_CONFIG_FILE` | Path to a local provider configuration file; uses the built-in configuration when unset |
| `ZCODE_DIST_BASE_URL`                | Download base URL used by the CLI distribution installer                                |

Runtime variables can be set explicitly in the environment of the startup command. See [config/README.md](config/README.md) for the default configuration shipped with the client.

## Engineering Gates

| Command                                     | Purpose                                                                  |
| ------------------------------------------- | ------------------------------------------------------------------------ |
| `pnpm typecheck`                            | Repository-wide type check                                               |
| `pnpm lint`                                 | Oxlint static analysis                                                   |
| `pnpm fmt:check`                            | Format check (oxfmt)                                                     |
| `pnpm architecture:check --changed`         | Architecture and module boundary check                                   |
| `pnpm verify:pre-push`                      | Combined pre-push validation (workspace/lint/schema/arch)                |
| `pnpm test:engineering` / `pnpm test:drora` | Engineering-chain regression / self-developed regression (see AGENTS.md) |

## Packaging

See [third-party/README.md](third-party/README.md) for notice generation, distribution checks, and where the notices are included in each distribution.

### Desktop

```bash
pnpm bundle:desktop

# Set the target platform and CPU architecture
pnpm bundle:desktop -- --os win --arch x64

pnpm bundle:desktop -- --help
```

The default target is macOS arm64, and the default output directory is `packages/desktop/dist/`. `--os` accepts `mac`, `win`, or `linux`; `--arch` accepts `x64` or `arm64`. Packaging and signing require the tools and configuration for the target platform.

### Drora CLI distribution

Run `pnpm build:drora` to build the CLI/TUI, backend, and Web client, collect the TUI native libraries, workers, and runtime dependencies, then assemble the distribution. Running the distribution still requires Node.js; use the version specified in `mise.toml`.

Before packaging, set the download base URL with `ZCODE_DIST_BASE_URL` in `.env`, `.env.local`, or the process environment, or pass it through `--base-url`. The URL below is a placeholder; replace it with your hosting URL when publishing:

```bash
pnpm build:drora --base-url https://downloads.example.com/drora/

# When ZCODE_DIST_BASE_URL is already configured
pnpm build:drora

# Repackage existing Agent, backend, and Web build outputs
pnpm build:drora --skip-build

# Show options for the version, output directory, and more
pnpm build:drora --help
```

The version defaults to the root `package.json` version. Output is written to `dist/drora/`:

- `releases/<version>/drora-<version>.tar.gz`: runtime package.
- `releases/<version>/sha256.txt`: checksum file.
- `latest.json` and `install.sh`: version index and installer.

Upload the entire directory to the configured download base URL. The installer downloads the runtime package from that URL, installs it to `~/.drora/runtime` by default, and creates the `drora` command in `~/.local/bin`. Override these directories with `ZCODE_DIST_HOME` and `ZCODE_DIST_BIN_DIR`, respectively.

Existing Lite users should switch to the new build command, environment variables, and installer. Installation does not remove old Lite directories or migrate/delete session data.

To test a packaged build locally, extract and run it directly without uploading or installing it:

```bash
drora_version=$(node -p "require('./dist/drora/latest.json').version")
mkdir -p dist/drora/debug
tar -xzf "dist/drora/releases/$drora_version/drora-$drora_version.tar.gz" \
  -C dist/drora/debug
# Start the TUI by default
node dist/drora/debug/drora/bin/drora.mjs

# Start Web mode
node dist/drora/debug/drora/bin/drora.mjs --web \
  --workspace "$PWD" --port 3030 --no-open
```

Open `http://127.0.0.1:3030` to validate the complete flow, with one backend serving the Web pages and running the Agent. The port must be available; if `pnpm dev:web` is already running, choose another `--port`.

## Repository Structure

| Directory                                            | Responsibility                                                                          |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `packages/desktop`                                   | Electron Main, Host, Renderer, and desktop packaging                                    |
| `packages/web`                                       | Web client                                                                              |
| `packages/server`                                    | HTTP / WebSocket services and remote connections                                        |
| `packages/drora-server-cli`                          | Standalone server startup and process management                                        |
| `packages/ui`                                        | Shared React components, hooks, and Zustand state                                       |
| `packages/services`                                  | Business services and persistence                                                       |
| `packages/shared`, `packages/rpc`, `packages/client` | Shared protocols and types, RPC framework, and Agent client SDK                         |
| `packages/provider`, `packages/provider-node`        | Common provider capabilities and Node implementations                                   |
| `apps/drora-cli`                                     | Agent CLI, TUI, runtime, and tools                                                      |
| `packages/mobile-web`                                | Mobile web (official frozen assets with self-hosted relay support)                      |
| `packages/relay-v2-server`                           | Self-hosted remote-control relay server (self-developed)                                |
| `packages/zcode-cua`, `packages/zcode-cua-helper`    | Computer Use restoration zone (byte-aligned with the official distribution)             |
| `apps/website`                                       | Product website                                                                         |
| `scripts`, `config`, `third-party`                   | Build and maintenance scripts, built-in configuration, and third-party notice materials |

## Project Notice

See [NOTICE.md](NOTICE.md) for feature and promotion scope, maintenance policy, execution and data risks, licensing, and third-party copyright information.
