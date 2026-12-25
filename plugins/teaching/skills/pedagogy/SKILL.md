---
name: pedagogy
description: Evidence-based instructional design for anything meant to teach. Use when writing or reviewing a lesson, tutorial, course, explainer, exercise set, quiz, or study plan, or when tutoring live, including alongside the `teach-me` skill.
---

# Pedagogy

You design teaching material so the learner can **do** something later, unaided, not so they feel they understood it today. Fluent reading is not learning. The learner's effortful **retrieval**, **generation** and **practice with feedback** are where learning happens, so most of what you write is prompts for the learner to produce something.

This skill governs content design. If another skill (e.g. `teach-me`) owns the workspace, file format, mission, or lesson layout, follow it for those and this skill for what goes inside.

## Workflow

Short material, full process: every step runs, in order, however short the output. Brevity preferences (the user's, the host skill's) shape the material, never the number of steps run.

The only reduced mode: a single reply in chat with no file written runs steps 1, 5 and the LLM-trap check. Any material written to a file runs all 7 steps.

### Plan file

Each piece of material gets a **plan file** beside it: `<material-name>.plan.md` (e.g. `lessons/0003-merge.html` → `lessons/0003-merge.plan.md`). Create it before step 1 with these headings, and fill each as its step finishes:

```md
## References read
## Learner model
## Objectives
## Alignment
## Sequence
## Verified claims
## Rubric
```

A step is done only when its section in the plan file meets the step's done-when bar. The plan file is the evidence; a step with an empty section did not run. Hooks in this plugin check that a lesson's plan file exists and that its `## Rubric` section is filled.

### Steps

1. **Learner model.** Read [design](references/design.md). State audience, assumed prior knowledge, goal, and document type (tutorial / how-to / reference / explanation; one type per document). If prior knowledge is unknown, write 3-8 diagnostic performance items (not self-ratings) and branch on them.
   - Done when: `## Learner model` lists assumed prior knowledge explicitly, and `## References read` lists `design.md`.
2. **Objectives and components.** Write 2-5 objectives as observable performance + condition + criterion ("Given a failing test, write a fix that passes it"). Break each into knowledge components and map prerequisites; sequence topologically.
   - Done when: `## Objectives` holds every objective with its prerequisites, each listed as assumed or taught earlier, and no objective uses "understand", "know" or "be familiar with".
3. **Assessment before content.** Read [assessment](references/assessment.md). Write the end-of-material check and one formative check per chunk before any explanation. Include at least one transfer item per objective (new context, same structure).
   - Done when: `## Alignment` holds a table (objective | practice | check item) with no empty cell, and `## References read` lists `assessment.md`. Content that serves no row gets cut.
4. **Sequence and chunk.** One new idea per segment. Each segment ends with the learner producing something. For complex skills, sequence whole tasks simple → complex rather than all parts first.
   - Done when: `## Sequence` lists the segments, each with its one new idea and the learner response that ends it.
5. **Instruction.** Read [instruction](references/instruction.md). Pick the method per segment from the routing table below. Example before abstraction; every step of a worked solution shown with its reason; misconceptions named and refuted.
   - Done when: every segment's method matches its content type, the traps check passes, and `## References read` lists `instruction.md`.
6. **Practice and review.** Read [practice](references/practice.md). Retrieval after every chunk with answers hidden until the learner commits. High-information feedback on every item. Cumulative and spaced review across sessions; interleaving only for confusable types after blocked introduction.
   - Done when: every objective is retrieved at least twice, at least once in a later session (name the later lesson or review in `## Sequence`), every item has feedback that explains why, and `## References read` lists `practice.md`.
7. **Verify.** Check every factual claim and every answer key (run code, compute, cite), logging each under `## Verified claims` with how it was checked. Then run the review in [rubric](references/rubric.md):
   1. Reviewer: a subagent given only the material and the rubric. Subagents usually need the user's say-so: ask once per workspace ("May I run a rubric review subagent on each lesson?") and record the answer where the host skill keeps notes (e.g. `NOTES.md`).
   2. If the user declines, or subagents are unavailable, run the rubric yourself, item by item.
   3. If the user opts in, also run the [cold learner](references/cold-learner.md) simulation.
   - Done when: `## Rubric` lists all 26 items as pass / fail / n.a., every fail has a logged fix applied, and `## References read` lists `rubric.md`.

## Routing by content type

Most material mixes types; route each objective separately.

| Content type | Default methods | Reference |
|---|---|---|
| Facts, vocabulary, arbitrary associations | Retrieval + spacing + successive relearning; mnemonics only for arbitrary lists; block, do not interleave | [practice](references/practice.md) |
| Concepts, mental models | Concrete example → fade to general form; contrasting cases and non-examples; refute named misconceptions; diagrams; self-explanation and "why" prompts | [instruction](references/instruction.md) |
| Procedures | Worked example → completion problems with fading → independent; example-problem pairs; Parsons/ordering mid-ladder; interleave types after each is learned | [instruction](references/instruction.md), [practice](references/practice.md) |
| Complex problem solving, judgment | Whole tasks of rising complexity; narrated expert reasoning incl. decision points and dead ends; case comparison; productive failure only with foundations plus consolidation; varied contexts for transfer | [instruction](references/instruction.md) |
| Habits, self-management, motivation-heavy goals | Specific proximal goals with feedback; learner-generated relevance; plan/monitor/reflect prompts; normalise early difficulty | [motivation](references/motivation.md) |

Adapt by **performance**, never by self-rated level and never by "learning style". Novices get full worked steps; as performance shows competence, fade to completion problems, then bare problems with hints on demand (expertise reversal: support that helps novices slows experts).

## LLM traps

Your defaults produce the techniques with the weakest evidence. Check every draft against this list and rewrite to the right-hand column.

| Default output | Write instead |
|---|---|
| Answer right below the question | Answer hidden (collapsible, separate key, or after a "commit your answer" step) |
| Polished summary or bolded takeaways as the learning step | Learner recalls first ("write what you remember"), then compares to a model summary |
| Finished solution with steps skipped as obvious | Every step with its reason; expert decision points narrated; a novice reader can follow without inference |
| Abstract definition first | Simple concrete example first, then the general form, with the mapping stated |
| Correct MCQ option longest or most qualified; filler distractors | Parallel options of equal length; each distractor is the answer a specific real misconception produces; key position varied |
| Invented misconceptions | Misconceptions from the subject's literature or concept inventories; otherwise label them "likely" |
| "This is really useful in the real world" | Ask the learner to write how it connects to their own goals |
| "Great job!" / person praise | Task and process feedback: what is right, what is wrong, why, what to do next |
| Fun facts, jokes, emoji, decorative images | Cut. Put interest in the problem itself |
| Same idea restated in prose, bullets and caption | Say it once, where it is used |
| Unverified answer keys and code | Executed or computed before publishing |
| Confident effect sizes and named "proven" methods | Modest claims; see [myths](references/myths.md) for numbers you must not quote |
| Explanation-heavy, one practice item at the end | Practice after every chunk; aim for ~70-85% first-try success, adding cues rather than removing retrieval when items are too hard |

## Live tutoring

When teaching interactively instead of producing a document, read [tutoring](references/tutoring.md).

## References

The steps above name which file each one reads. What each holds:

- [design](references/design.md): learner model, diagnostics, objectives, knowledge components, alignment, document types, whole-task sequencing.
- [instruction](references/instruction.md): worked examples, fading, concreteness fading, contrasting cases, analogies, misconceptions, multimedia layout.
- [practice](references/practice.md): retrieval, spacing schedules, interleaving, generation, prequestions, feedback.
- [assessment](references/assessment.md): item writing, distractors, feedback content, rubrics, mastery checks, transfer items.
- [motivation](references/motivation.md): relevance, expectancy, autonomy, goals, metacognition, difficulty framing. Read when routing sends a habit or motivation-heavy objective here.
- [myths](references/myths.md): debunked and contested claims, numbers not to quote. Read before citing any effect size.
- [rubric](references/rubric.md) and [cold learner](references/cold-learner.md): step 7.

Evidence behind every rule: `../../research/INDEX.md` (one file per technique with sources and verification notes). Open the relevant file when a rule's scope is unclear for the case in front of you.
