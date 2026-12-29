# teaching

Claude Code plugin with two skills:

- `teach-me`: learn a topic over many sessions in its own workspace, `learn/<topic>/`. Lessons open in the browser, and their Submit button sends your answers to the agent. Forked from [Matt Pocock's `teach`](https://github.com/mattpocock/skills) (MIT) at `688f28b`; see [ADR 0004](../../docs/adr/0004-fork-teach-as-teach-me.md).
- `pedagogy`: evidence-based instructional design for anything meant to teach (lessons, tutorials, courses, quizzes, study plans, live tutoring).

`teach-me` owns the workspace, lesson server and submissions. `pedagogy` owns what goes inside a lesson, and works without `teach-me`.

## Layout

- `skills/teach-me/`:
  - `scripts/lessons.mjs`: `serve` (localhost-only lesson server, stops after 8 idle hours), `wait` (exits when there is a submission, which wakes the agent), `done` (marks one handled). Needs `node`, no packages.
  - `assets/`: `lesson.js` + `lesson.css` (quiz, written answers, submit panel) and a dark starter `style.css`, copied into each workspace. Without the server, the page says it is not connected and offers "Copy answers".
- `skills/pedagogy/SKILL.md`: 7-step design workflow, routing by content type, LLM-default traps.
- `skills/pedagogy/references/`: design, instruction, practice, assessment, motivation, myths, tutoring, review rubric, cold-learner simulation. Each workflow step names the file it reads.
- `hooks/`: Claude Code. `hooks/requires` lists the commands the plugin needs (`node`, for the hooks and the lesson server). All are plain `.mjs` with no packages, except `check-deps.sh`, which must work without `node`.
  - `check-deps.sh`: on `SessionStart`, tells the user (`systemMessage`) and agent when a required command is missing, and what stops working. `scripts/install.sh` refuses to install for Claude Code without them.
  - `load-pedagogy.mjs`: when `teach-me` starts (Skill tool or typed `/teach-me`), injects a reminder to load `pedagogy`. On every later prompt where the cwd can reach a teach workspace, injects a one-line workflow reminder. Silent otherwise.
  - `event.mjs`: imported by `load-pedagogy.mjs` and `check-plan.mjs`. Reads the event JSON from stdin, and fails with a message if it is malformed.
  - `workspaces.mjs`: imported by `load-pedagogy.mjs` and `check-plan.mjs`. Finds teach workspaces (folders holding `MISSION.md` and `lessons/`): the cwd, its direct subfolders, the folders above it up to the repo root, and `learn/*/` under the cwd and the repo root.
  - `check-plan.mjs`: every lesson in `lessons/` needs a `<lesson>.plan.md` with a filled `## Rubric` section. Flags a gap after a `Write`/`Edit` of a lesson, and blocks `Stop` once while a lesson this session changed has one (modified since the session began and named in its transcript). Also flags the first lesson of a workspace outside `learn/<topic>/`.
- `index.ts` + `package.json`: the same Companion Hook as an OpenCode plugin. Typed `@teach-me` adds `pedagogy` to the prompt; `skill("teach-me")` gets pedagogy's body appended. Same workspace checks as `hooks/`: a reminder on each turn's first step (`experimental.step`), a note appended to any tool result that touches a lesson with a plan-file gap, and one synthetic message before idle (`experimental.idle`) while a gap remains in a lesson modified since the session began. OpenCode and omp have no transcript check, so a lesson that another open session is writing can still trigger that message.
- `omp/`: the same Companion Hook as a hook-only omp extension (listed in `.omp-plugin/marketplace.json` as `teaching-hook`). On `/skill:teach-me` it injects pedagogy's body before the agent starts; a model `read` of `skill://teach-me` gets it as additional context. Same workspace checks as `hooks/`: a hidden reminder message on each prompt, `additionalContext` after a `write`/`edit` of a lesson with a gap, and a `session_stop` block once while a gap remains.
- `research/`: the evidence base. One file per technique (~117), tagged strong / moderate / weak / contested / debunked. Start at `research/INDEX.md`. Files marked ✓ had key claims checked against primary text.

## Install

```
/plugin marketplace add RhysWheater/workbench
/plugin install teaching@rhys-workbench
```

Other harnesses: `scripts/install.sh teaching` (see the root README).

## Caveats

Most research files were compiled from search-result summaries; only the ✓ files had their key numbers checked against primary sources. Paywalled and bot-blocked sources (PubMed, Springer, SAGE) limited verification.

## Tests

`tests/run.sh` (after `npm install` here): `tests/hooks.test.mjs` covers every branch of the Claude Code hooks, including malformed event JSON and a missing `node`; `tests/lessons.test.mjs` covers the lesson server and submissions; `tests/lesson-page.test.mjs` covers the quiz and submit panel in a simulated page (jsdom); `tests/harness-hooks.test.mjs` typechecks and covers the OpenCode and omp hooks. `scripts/test.sh` at the repo root runs it with `shellcheck`, as does CI (`.github/workflows/test.yml`).
