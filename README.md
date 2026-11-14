# Set up AI skills and plugins

Install the selection in [skills.json](skills.json) for Codex, Claude Code, or Amp. Claude and Codex receive four marketplace plugins plus 21 independent skills. Amp receives the independent skills only, with an explicit notice that marketplace plugin capabilities are unsupported by this installer.

Plugins and standalone skills have separate ownership. The installer never copies a managed plugin's skills into standalone directories.

## Install

Install Git and Node.js 22.20 or newer, including npm and npx. Install the Claude or Codex CLI for each plugin target you select. Amp's CLI is not required for standalone skill installation.

Keep `setup-ai-skills.mjs`, `marketplaces.mjs`, and `skills.json` together. Run from the environment where your agent runs:

```sh
node setup-ai-skills.mjs --agent codex --agent claude-code
```

Normal runs install missing items and preserve existing skill copies and plugins. Repeat `--agent` for multiple targets. There is no default target.

## Update

Refresh the managed selection and install anything missing:

```sh
node setup-ai-skills.mjs --agent codex --agent claude-code --update
```

The update mode:

- Reinstalls selected standalone skills from their configured sources, replacing local edits.
- Refreshes only the managed marketplace catalogs.
- Updates enabled managed plugins and installs missing ones.
- Preserves disabled plugins and leaves unrelated plugins alone.

Back up personal changes before updating. Start a fresh agent session afterward to load the updated plugin components.

Claude uses marketplace refresh followed by `plugin update` for installed user-scope plugins. Codex refreshes its marketplace snapshot and runs `plugin add` to refresh each installed plugin. The script does not update the host CLIs or Node.js.

## Preview

```sh
node setup-ai-skills.mjs --agent codex --agent claude-code --update --dry-run
```

Preview is offline: it runs no external commands and does not inspect host inventories. It prints conditional commands such as `if plugin missing` and `if plugin installed and enabled`. These are alternatives, not a claim that every printed command will run. Real runs read inventories before selecting mutations.

## Choose standalone skills

Use `--skill` to limit a run to named standalone skills and skip marketplace work:

```sh
node setup-ai-skills.mjs --agent claude-code --skill research --skill code-review
node setup-ai-skills.mjs --agent claude-code --skill research --update
```

Repeat `--skill` for more names. Installation accepts only names in the manifest.

| Source | Standalone skills |
|---|---|
| `mattpocock/skills` | `setup-matt-pocock-skills`, `grilling`, `grill-me`, `grill-with-docs`, `domain-modeling`, `codebase-design`, `research`, `code-review`, `pr`, `retro`, `handoff`, `wait-what`, `to-questionnaire` |
| `addyosmani/agent-skills` | `source-driven-development` |
| `richlander/dotnet-inspect` | `dotnet-inspect` |
| `github/awesome-copilot` | `git-commit`, `nuget-manager`, `azure-devops-cli`, `microsoft-docs`, `microsoft-code-reference` |

Skills CLI is pinned to 1.8.1. Standalone sources follow their current default branch or the explicit `main` tree URL. New upstream skills are not automatically added. Setup skills install as files; the script never invokes them.

| Agent | Standalone installation directory with Skills CLI 1.8.1 |
|---|---|
| `codex` | `~/.agents/skills` |
| `amp` | `~/.agents/skills` |
| `claude-code` | `~/.claude/skills`, or `$CLAUDE_CONFIG_DIR/skills` when configured |

Copies avoid Windows symlink requirements. Default installation checks for each target's `SKILL.md`, including linked copies. Existing copies remain untouched even if locally modified. Use `--update` to replace them. Shared directories can also be read by other agents.

## Managed marketplace plugins

| Repository | Marketplace | Plugins |
|---|---|---|
| `intercom/2x-skills` | `fin-2x` | `code-review-tools`, `skill-tools` |
| `ericlitman/open-pstack` | `open-pstack` | `pstack` |
| `microsoft/aspire-skills` | `aspire-skills` | `aspire` |

The installer registers missing marketplaces and installs missing plugins through the selected host's native CLI. Claude installations use user scope. Existing marketplace sources must match the manifest. A managed Claude plugin found in project or local scope stops the run so its ownership can be resolved explicitly.

Native plugin managers write their required registration records and install the full package, including its bundled agents and hooks. The script does not directly edit settings, permissions, model choices, or standing instructions, and does not execute setup workflows. Host-specific defaults and other plugins remain outside the managed selection.

Review plugin-qualified discovery, such as `pstack:technical-writing` and `aspire:aspire`, in a fresh session after installation.

## Amp and WSL

```sh
node setup-ai-skills.mjs --agent amp
node setup-ai-skills.mjs --agent amp --update
```

These commands manage the standalone selection. They do not install or update Claude/Codex plugins on Amp's behalf. A zero exit code means the supported selection succeeded; it does not mean Amp has the full plugin feature set. The script prints that limitation on full Amp runs.

Amp can discover skills in `~/.claude/plugins/cache/` when that cache exists in the same environment and Claude-compatible discovery is enabled. That does not establish support for Claude-specific hooks or agents. Amp has its own plugin API. Pstack workflows requiring bundled agents need separate compatibility verification. See [Amp skills](https://ampcode.com/docs/customize/skills) and [Amp plugins](https://ampcode.com/docs/customize/plugins).

Amp also searches `~/.config/agents/skills` before `~/.agents/skills`; a same-named skill there can mask the shared copy. This script manages the Skills CLI's shared destination, not every directory Amp discovers.

Windows and WSL have separate user environments. In WSL, check `command -v node` and `command -v npx`: both must select Linux tools. The script rejects the Windows npx shim under Linux. Installing plugins on Windows does not automatically install them in WSL.

## Windows PowerShell

The wrapper uses the same implementation:

```powershell
.\setup-ai-skills.ps1 -Claude -Codex -WhatIf
.\setup-ai-skills.ps1 -Claude -Codex
.\setup-ai-skills.ps1 -Claude -Codex -Update
.\setup-ai-skills.ps1 -Amp -Update
.\setup-ai-skills.ps1 -Claude -Skill research -Update
```

If execution policy blocks the wrapper, use Node directly. The installer does not change execution policy.

## Remove named items

Remove a standalone skill:

```sh
node setup-ai-skills.mjs --agent codex --agent claude-code --remove skill-name --dry-run
```

Remove a managed plugin using its qualified ID:

```sh
node setup-ai-skills.mjs --agent codex --agent claude-code --remove pstack@open-pstack --dry-run
```

Replace the example name with your intended item, review the preview, and repeat without `--dry-run`. Repeat `--remove` for multiple names. Removal cannot be combined with `--skill` or `--update`. Wildcards and paths are rejected.

Standalone removal accepts retired names absent from the manifest. Plugin removal accepts only managed plugin IDs. Amp cannot be a target of a marketplace plugin removal. Claude removal preserves plugin data with `--keep-data`. Marketplace registrations remain.

In PowerShell, pass removal names through `-Skill`:

```powershell
.\setup-ai-skills.ps1 -Claude -Codex -Remove -Skill pstack@open-pstack -WhatIf
```

Removing an item from the manifest does not uninstall it. Removing an installed item without removing it from the manifest means a subsequent full install will add it again. The Skills CLI can retain shared copies for other detected agents; verify discovery after removal.

## Maintain the selection

Impeccable is installed as the standalone `impeccable` skill from `pbakaus/impeccable` for each selected agent. Installation does not run its project setup or enable its hooks. Its complete workflow in Amp has not been verified.

Edit `skills.json` to change standalone groups, managed marketplaces, or the pinned Skills CLI version. Do not list the same source as both a standalone group and a marketplace. If another installed plugin supplies a standalone skill from the selection, remove that name from the manifest and remove its standalone copy. The script validates the managed source separation but does not scan every plugin's skill contents.

## Verify

Offline tests:

```sh
node --test setup-ai-skills.test.mjs
```

Network verification of standalone installation, default preservation, explicit updates, and removal:

```sh
node verify-install.mjs
```

Complete managed installation and update verification, requiring both host CLIs:

```sh
node verify-install.mjs --plugins
```

Native plugin-version update verification against a disposable local marketplace:

```sh
node verify-plugin-updates.mjs
```

Integration checks use temporary profiles, print their paths, and retain them for inspection. They do not authenticate agents or execute installed skill workflows. Plugin registration records may change inside the temporary profiles; instruction files and unrelated skills must remain intact.

## Troubleshoot

| Exit code | Meaning |
|---|---|
| `0` | Selected supported operations succeeded, nothing needed changing, or help/preview completed |
| `1` | A runtime, inventory, or install/update/removal operation failed |
| `2` | Arguments or the manifest are invalid |

The script validates plugin inventories and marketplace sources before mutations. It stops on command failure; earlier operations may have completed. Correct the cause and rerun. There is no automatic rollback.

If a native inventory is empty but the desktop app shows plugins, confirm the CLI uses the intended profile before proceeding. If inventory JSON is unrecognized, update the CLI manually and retry. If a source or skill disappears upstream, review and change the manifest explicitly.

For authentication or marketplace-declared command approval requests, use the native host tooling to resolve the requirement. The installer does not automatically accept arbitrary marketplace commands. File installation and registration do not prove every workflow or dependency works; confirm discovery and the workflows you use in fresh sessions.

[Skills CLI commands](https://github.com/vercel-labs/skills/blob/main/docs/commands.md) · [Claude plugin management](https://code.claude.com/docs/en/discover-plugins)
