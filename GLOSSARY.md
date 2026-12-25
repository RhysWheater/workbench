# Glossary

## Work tracking

**Work Item**: A node in a personal tree of work. Holds personal execution state only. May link to at most one External Ticket.
_Avoid_: task, ticket, issue

**External Ticket**: A Jira issue or GitHub Issue. System of record for team-visible status.
_Avoid_: ticket (unqualified)

**Preemption**: Suspending the active Work Items so an incident Work Item can take focus, with a resume note to return later.
_Avoid_: interrupt, context switch

**Artifact Pointer**: A reference from a Work Item to a file artifact (spec, ADR, ticket graph, review) owned by a skill pack. The store never holds the artifact itself.

## Skills

**Harness**: An agent runtime that loads skills and runs hooks, e.g. Claude Code, OpenCode, Codex.
_Avoid_: agent, client, tool

**Plugin**: A themed bundle in this repo, holding skills plus any Companion Hooks, installed as a unit.
_Avoid_: package, pack

**Upstream Skill**: A skill owned by an external repo. Never edited locally, so its updates keep flowing.
_Avoid_: third-party skill, vendored skill

**Forked Skill**: A local skill that began as a copy of an Upstream Skill and is now edited here. Upstream changes reach it only when ported by hand.
_Avoid_: vendored skill, override

**Harness Adapter**: The per-Harness rule for how the install script installs a Plugin: the Harness's native installer where one exists, otherwise the `skills` CLI.
_Avoid_: driver, backend

**Skill Library**: A git repo of Upstream Skills that a Plugin can declare as a dependency.
_Avoid_: skill pack, skills repo

**Companion Skill**: A local skill that supplies or changes part of another skill's behaviour while staying separate from it. The other skill may be an Upstream Skill or a Forked Skill.
_Avoid_: overlay, patch, wrapper, extension

**Companion Hook**: A harness hook that guarantees a Companion Skill is loaded whenever the skill it accompanies starts.
_Avoid_: reminder, trigger

## Teaching

**Submission**: A learner's answers to one lesson, sent to the agent together. Each attempt is its own Submission.
_Avoid_: response, result, score
