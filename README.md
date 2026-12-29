# Workbench

Rhys Wheater's personal workbench: a [Claude Code](https://code.claude.com) plugin **marketplace** plus standalone scripts and MCP servers.

## Layout

- `plugins/<theme>/` — Claude Code plugins, grouped by theme. Each may bundle `skills/`, an `.mcp.json` + server code, and `bin/` scripts its skills call.
- `mcp/<server>/` — MCP servers also used outside Claude Code (own package each).
- `bin/` — standalone personal scripts; add to `PATH`.
- `scripts/` — repo maintenance (e.g. `bump-and-publish.sh`).
- `templates/` — file templates.

## Install

One script for every harness: Claude Code, OpenCode, omp (oh-my-pi), and any other agent supported by the [`skills` CLI](https://github.com/vercel-labs/skills) (Codex, Cursor, ...). Needs Node ≥ 22.20 for every harness; without it, Claude Code users can [install natively](#claude-code-natively).

```bash
git clone https://github.com/RhysWheater/workbench && cd workbench
scripts/install.sh -a opencode -a omp teaching process   # named harnesses and plugins
scripts/install.sh                                       # pick interactively
scripts/install.sh --update -a opencode -a omp           # update everything installed
scripts/install.sh --uninstall -a omp teaching           # remove (keeps dependencies)
```

How each harness is handled ([ADR 0003](docs/adr/0003-install-script-single-entry-point.md)):

| Harness | Skills + dependencies | Companion Hooks |
|---|---|---|
| Claude Code | Claude marketplace (whole plugin) | Claude marketplace |
| OpenCode | `skills` CLI | `opencode plugin add github:RhysWheater/workbench#main::path:plugins/<name>` (self-updating) |
| omp | `skills` CLI | omp marketplace, hook-only package from `.omp-plugin/marketplace.json` |
| others | `skills` CLI | none (warning) |

- Dependencies are the upstream skills listed in `plugins/<name>/dependencies.json`.
- User-wide by default; `--project` installs into the current repo. `--dev` installs from your checkout instead of GitHub.
- The script ends by verifying each skill and hook registered.
- `skills` runs with `DISABLE_TELEMETRY=1`, which also skips skills.sh's security audit.
- omp's standalone binary needs nothing else; the npm package needs Bun.

### Claude Code, natively

```
/plugin marketplace add RhysWheater/workbench
/plugin install process@rhys-workbench
```

## Add a new plugin

1. Create the plugin directory structure:
   ```
   plugins/<name>/
   ├── .claude-plugin/
   │   └── plugin.json
   └── skills/
       └── <skill-name>/
           └── SKILL.md
   ```
2. Register the plugin in `.claude-plugin/marketplace.json` — add an entry to the `plugins` array:
   ```json
   { "name": "<name>", "source": "./plugins/<name>" }
   ```
3. Run `./scripts/bump-and-publish.sh major` to bump and push (commit your changes first).
4. In a new Claude Code session:
   ```
   /plugin marketplace update rhys-workbench
   /plugin install <name>@rhys-workbench
   ```

## Update after changing skills

The plugin system caches by version number. Adding or changing skills without bumping the version means Claude Code keeps serving the stale cache. Run this after any change:

```bash
./scripts/bump-and-publish.sh        # default: patch bump
./scripts/bump-and-publish.sh minor  # for new skills
./scripts/bump-and-publish.sh major  # for breaking changes
```

Commit your changes first; it stops if any are uncommitted. It bumps every `plugin.json` version, commits, and pushes. Once that is on `main`, run `/plugin marketplace update rhys-workbench`, update the plugins, and start a new Claude Code session.

### Manual alternative (not recommended)

```
/plugin marketplace update rhys-workbench
/plugin update process@rhys-workbench
```

If that still doesn't work, force reinstall:

```
/plugin uninstall process@rhys-workbench
/plugin install process@rhys-workbench
```

## Plugins

### `process`

Skills about *how to work* — planning, domain modelling, and method. Derived from [Matt Pocock's skills](https://github.com/mattpocock/skills) (MIT), adapted to emit Emacs Org-mode files.

**Prerequisite:** [`mattpocock-skills`](https://github.com/mattpocock/skills) ≥1.3 from `claude-plugins-official`. It is declared as a dependency in `marketplace.json`, so it installs automatically. The org suite reuses the upstream engineering flow (`/to-spec`, `/to-tickets`, `/implement`, `/implement-spec`, `/wayfinder`, `/triage`, `/code-review`) unchanged, by pointing its per-repo config at Org files.

- **`setup-matt-pocock-skills-with-org`** (`/process:setup-matt-pocock-skills-with-org`): run once per repo. Writes `docs/agents/{issue-tracker,domain,triage-labels}.md` so the upstream skills use `tracker.org` as the issue tracker and `GLOSSARY.org` / `decisions.org` as domain docs:
  - Specs, tickets and wayfinder maps are tagged headlines in `tracker.org`, with children nested under parents.
  - Blocking uses org-edna `:BLOCKER:`.
  - Triage labels are Org tags.
  - Offers to migrate the legacy `CONTEXT.org`, `prd.org` and `backlog.org`.
- **`domain-modeling-with-org`** (`/process:domain-modeling-with-org`): the Org counterpart of upstream `domain-modeling`.
  - `GLOSSARY.org` holds one headline per term, with `:ID:`, `:AVOID:` and `id:` links. `decisions.org` holds one ADR per headline, viewable as a column-view table.
  - Unresolved terms and open questions become `TODO`s.
  - It also holds the suite's single `ORG-PRIMER.md`.
- **`grill-with-org`** (`/process:grill-with-org`): a thin wrapper that runs upstream `/grilling` plus `domain-modeling-with-org`. The Org counterpart of `grill-with-docs`.
- **`codeit`** (`/process:codeit`) — Reference for building from Matt Pocock's planning artifacts (glossary, decisions, spec, tickets with blocking edges, in markdown or Org, located via `docs/agents/`) when another skill such as `/poteto-mode` drives implementation. Covers frontier-only ticket work, glossary/ADR discipline, following `CODING_STANDARDS.md` while building, review via `code-review-plus`, and passing its path to subagents. Use: `/poteto-mode <task>; load codeit first`.
- **`code-review-plus`** (`/process:code-review-plus`) — Runs upstream `/code-review` (both axes), then adds a non-Claude seat: GLM-5.4 on Amazon Bedrock via a read-only opencode `reviewer` agent, reviewing Standards and Spec independently. Reported as a separate section, never merged. Asks for approval and fresh AWS creds every run. Needs `opencode` plus `~/.config/opencode/opencode.json` (Bedrock provider and `reviewer` agent with read/grep/glob only).
- **`walkthrough`** (`/process:walkthrough`) — Run weekly architecture walkthroughs of microservice repos to build a mental model. Claude investigates and draws diagrams (dot/PlantUML, PNG) and reviews; the user writes the prose. Review sorts claims into Errors/Nuances/Gaps, labels verified vs inferred, and leaves open questions in the org file.

### Coding standards

Not a plugin. [`templates/CODING_STANDARDS.md`](templates/CODING_STANDARDS.md) holds judgement-call rules (General, Hooks, Python, AWS) for `/code-review`'s Standards axis. Copy into a repo root (or point the repo's `CODING_STANDARDS.md` at it). Mechanical rules go in linters/CI instead. Workbench itself follows it via the root `CODING_STANDARDS.md`.

### `teaching`

Learning over many sessions, and evidence-based pedagogy for agents that write teaching materials. `teach-me` owns the workspace, `pedagogy` owns what goes inside a lesson. Needs `node`.

- **`teach-me`** (`/teaching:teach-me`): Learn a topic in a stateful workspace of short HTML lessons. A local server delivers them, and one Submit button sends your answers to the agent, which gives feedback in chat. Forked from Matt Pocock's `teach` (MIT); see [ADR 0004](docs/adr/0004-fork-teach-as-teach-me.md).
- **`pedagogy`** (`/teaching:pedagogy`) — Instructional design for lessons, tutorials, courses, quizzes, study plans, and live tutoring. 7-step design workflow, routing by content type, LLM-default traps, on-demand technique references (design, instruction, practice, assessment, motivation, myths, tutoring), review rubric, and cold-learner simulation. Backed by `research/` (~117 technique files tagged strong / moderate / weak / contested / debunked; start at `research/INDEX.md`).

## Layout

```
skills/
├── .claude-plugin/
│   └── marketplace.json        # marketplace manifest
├── scripts/
│   └── bump-and-publish.sh     # version bump + push
├── templates/
│   └── CODING_STANDARDS.md     # copy into repos for /code-review
└── plugins/
    ├── process/
    │   ├── .claude-plugin/
    │   │   └── plugin.json      # plugin manifest
    │   └── skills/
    │       ├── setup-matt-pocock-skills-with-org/
    │       │   ├── SKILL.md
    │       │   ├── LICENSE
    │       │   └── *-org.md     # docs/agents templates (tracker, domain, triage)
    │       ├── domain-modeling-with-org/
    │       │   ├── SKILL.md
    │       │   ├── LICENSE
    │       │   └── *.md         # org primer + GLOSSARY.org / decisions.org formats
    │       ├── grill-with-org/
    │       │   ├── SKILL.md     # wrapper: grilling + domain-modeling-with-org
    │       │   └── LICENSE
    │       ├── codeit/
    │       │   └── SKILL.md     # build-from-Matt-artifacts reference
    │       └── walkthrough/
    │           └── SKILL.md     # weekly architecture walkthrough workflow
    └── teaching/
        ├── .claude-plugin/
        │   └── plugin.json      # plugin manifest
        ├── research/            # evidence base, one file per technique
        └── skills/
            ├── pedagogy/
            │   ├── SKILL.md     # design workflow + routing
            │   └── references/  # technique refs, rubric, cold-learner sim
            └── teach-me/
                ├── SKILL.md     # teaching workspace, lessons, submissions
                ├── LICENSE
                ├── *-FORMAT.md  # mission, resources, learning records
                ├── scripts/     # lesson server
                └── assets/      # quiz + submit component, starter stylesheet
```
