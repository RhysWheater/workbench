# teaching

Claude Code plugin with one skill, `pedagogy`: evidence-based instructional design for anything meant to teach (lessons, tutorials, courses, quizzes, study plans, live tutoring). It fills the learning-science gap in existing `teach` skills and is designed to run alongside them: `teach` owns the workspace and format, `pedagogy` owns what goes inside.

## Layout

- `skills/pedagogy/SKILL.md`: 7-step design workflow, routing by content type, LLM-default traps.
- `skills/pedagogy/references/`: design, instruction, practice, assessment, motivation, myths, tutoring, review rubric, cold-learner simulation. Loaded on demand.
- `hooks/`: Claude Code. When any `teach` skill starts (Skill tool or typed `/teach`), injects a reminder to load `pedagogy`. Silent otherwise. Needs `jq`.
- `index.ts` + `package.json`: the same Companion Hook as an OpenCode plugin. Typed `@teach` adds `pedagogy` to the prompt; `skill("teach")` gets pedagogy's body appended.
- `omp/`: the same Companion Hook as a hook-only omp extension (listed in `.omp-plugin/marketplace.json` as `teaching-hook`). On `/skill:teach` it injects pedagogy's body before the agent starts; a model `read` of `skill://teach` gets it as additional context.
- `dependencies.json`: upstream `teach` (mattpocock/skills), installed by `scripts/install.sh`.
- `research/`: the evidence base. One file per technique (~117), tagged strong / moderate / weak / contested / debunked. Start at `research/INDEX.md`. Files marked ✓ had key claims checked against primary text.

## Install

```
/plugin marketplace add RhysWheater/workbench
/plugin install teaching@rhys-workbench
```

Other harnesses: `scripts/install.sh teaching` (see the root README).

## Caveats

Most research files were compiled from search-result summaries; only the ✓ files had their key numbers checked against primary sources. Paywalled and bot-blocked sources (PubMed, Springer, SAGE) limited verification.
