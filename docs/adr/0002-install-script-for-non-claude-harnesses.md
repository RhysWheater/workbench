---
status: superseded by ADR-0003
---

# Install script for non-Claude harnesses

Claude Code installs this repo's Plugins natively from the marketplace, with dependencies and hooks. Other Harnesses have no equivalent: OpenCode's plugin manager installs code plugins from git but cannot install skill-only repos or declare dependencies. So non-Claude users run `scripts/install.sh`, which wraps the Vercel `skills` CLI (skills, for any Harness) and `opencode plugin add` (Companion Hooks, OpenCode only), reading each Plugin's upstream dependencies from `plugins/<name>/dependencies.json`.

## Considered Options

- **Homebrew downloader plugin** that clones Skill Libraries and registers them: rejected as custom machinery duplicating the `skills` CLI.
- **Resolve dependencies from `marketplace.json`**: rejected; its entries name Claude marketplace plugins, not git repos, and cannot list individual skills.
