---
status: accepted
supersedes: ADR-0002
---

# Install script is the single entry point; skills CLI for skills, native hooks

`scripts/install.sh` installs this repo's Plugins on every Harness, so users learn one command. Skills and declared dependencies go through the Vercel `skills` CLI on every Harness, giving one update command, one lock and identical dependency handling. Companion Hooks have no cross-Harness installer, so each Harness Adapter installs only the hook natively: `opencode plugin add github:…` for OpenCode, and for omp a hook-only package (`plugins/<name>/omp/`) listed in `.omp-plugin/marketplace.json`, which omp reads instead of the Claude catalog; Harnesses without hook support get skills only, with a warning. Claude Code is the exception: the script delegates the whole Plugin to its marketplace, because Claude's plugins bundle skills, hooks and dependencies natively and mixing in the `skills` CLI would duplicate skills.

Every Companion Hook implements one contract, hand-written per Harness with no shared abstraction: when the Upstream Skill loads, inject the Companion Skill's body; warn once if the Companion Skill is missing. `install.sh` ends by verifying that skills and hooks registered.

## Considered Options

- **Native installers everywhere** (Claude and omp marketplaces with skills, OpenCode plugin add): rejected; omp ignores declared dependencies, so omp would split skills between two installers, and there would be three update/uninstall paths.
- **`skills` CLI for Claude Code too**: rejected; the hook would need a hand-edited `settings.json` or a plugin install that duplicates the skills, and Claude users lose namespaced commands and plugin enable/disable.
- **Cross-harness tooling** (`sigilco/agentplugins`, Agent Plugins spec, Microsoft APM): rejected for now; none handles skill-to-skill dependencies, and agentplugins' omp/OpenCode hook output did not fire. Agent Plugins 1.1 (portable hooks) is worth revisiting.
- **Script only for Harnesses without a native installer** (ADR-0002): superseded; users had to know which path applied to their Harness.
