---
status: accepted; "never edit `teach`" superseded by ADR-0004
---

# Companion Hooks guarantee Companion Skill loading

`pedagogy` is a Companion Skill to the Upstream Skill `teach`. We first relied on an instruction (in skill text) telling the agent to load `pedagogy` alongside `teach`, but agents did not follow it reliably. So every harness gets a Companion Hook that guarantees the load: in Claude Code a `PostToolUse`/`UserPromptSubmit` hook injecting the instruction, in OpenCode a plugin that force-loads the skill (adds it to the prompt's skills on `@teach`, inlines its body into the `teach` skill result otherwise). We accept per-harness hook code as the price of the guarantee, and never edit `teach` itself so upstream updates keep flowing.
