---
status: accepted
supersedes: ADR-0001 (only its rule to never edit `teach`)
---

# Fork `teach` as `teach-me`

Answers typed into a `teach` lesson never reached the agent, so the learner had to retype them in chat. Fixing that changes how lessons are opened, what the workspace stores and what happens after a lesson, all of which `teach` owns. We forked it as `teach-me` in the `teaching` Plugin and dropped the upstream dependency. ADR-0001 kept `teach` unedited so upstream updates would flow, but from mid-June to December 2026 those came to two small behaviour changes. We now port changes by hand; the fork point is `mattpocock/skills@688f28b`.

`pedagogy` stays a separate Companion Skill, because it also serves material outside a teaching workspace. The Companion Hooks stay as the loading guarantee, now keyed to `teach-me`. The new name lets both skills be installed together.

A lesson sends one Submission through a local server, and a background process that exits when a Submission arrives wakes the agent.

## Considered Options

- **Add submission to `pedagogy`**: rejected; it would own workspace behaviour, and it is also used where there is no workspace.
- **A second Companion Skill on upstream `teach`**: rejected; more hook code on every Harness to protect an update flow that barely exists.
- **Clipboard only**: kept as the fallback when the server is not running; as the main path it still costs a paste per lesson.
- **Hosted Claude artifacts**: rejected; ties lessons to one Harness and moves them off disk.
- **Express, or a Python server**: rejected; Express needs an install step the Plugin does not have, and Python adds a language. Node built-ins cost a little file-serving code instead.

## Consequences

- `node` is now required alongside `jq`.
- Workspace hooks detect a workspace by its files, so they also apply in workspaces made by upstream `teach`.
