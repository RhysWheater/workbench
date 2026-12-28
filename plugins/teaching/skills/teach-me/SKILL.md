---
name: teach-me
description: Teach the user a new skill or concept, within this workspace.
disable-model-invocation: true
argument-hint: "What would you like to learn about?"
---

The user has asked you to teach them something. This is a stateful request - they intend to learn the topic over multiple sessions.

## Starting a session

1. **Pick the workspace.** Each topic has its own: `learn/<topic-slug>/`, under the repo root (or under the current directory outside a repo). Read every `learn/*/MISSION.md`. Resume the workspace whose mission covers this topic; otherwise create a new one. In a repo, if `git check-ignore learn/x` finds nothing, offer to add `learn/` to `.gitignore`. Done when you have told the user the workspace path.
2. Load the `teaching:pedagogy` skill (plain `pedagogy` on some harnesses). It owns what goes inside a lesson: content, practice and feedback. This skill owns the workspace around it.
3. Read the workspace's `MISSION.md`, `NOTES.md` and learning records. If it has no mission yet, settle it first (see [The Mission](#the-mission)).
4. Once `MISSION.md` exists, start both background tasks in [Lesson server](#lesson-server).

## Teaching Workspace

`learn/` holds workspaces, one folder per topic. Workspace paths (`./lessons/` and the rest) resolve from the workspace you picked; the `*-FORMAT.md` links and `scripts/` resolve from this skill's folder. The state of their learning is captured in the workspace in several files:

- `MISSION.md`: A document capturing the _reason_ the user is interested in the topic. This should be used to ground all teaching. Use the format in [MISSION-FORMAT.md](./MISSION-FORMAT.md).
- `./reference/*.html`: A directory of reference materials. These are the compressed learnings from the lessons - cheat sheets, reference algorithms, syntax, yoga poses, glossaries. They are the raw units of learning. They should be beautiful documents which print out well, and are designed for quick reference.
- `RESOURCES.md`: A list of resources which can be explored to ground your teaching in contextual knowledge, or to acquire knowledge and wisdom. Use the format in [RESOURCES-FORMAT.md](./RESOURCES-FORMAT.md).
- `./learning-records/*.md`: A directory of learning records, which capture what the user has learned. These are loosely equivalent to architectural decision records in software development - they capture non-obvious lessons and key insights that may need to be revised later, or drive future sessions. These should be used to calculate the zone of proximal development. They are titled `0001-<dash-case-name>.md`, where the number increments each time. Use the format in [LEARNING-RECORD-FORMAT.md](./LEARNING-RECORD-FORMAT.md).
- `./lessons/*.html`: A directory of lessons. A **lesson** is a single, self-contained HTML output that teaches one tightly-scoped thing tied to the mission. This is the primary unit of teaching in this workspace.
- `./submissions/*.json`: The user's **submissions**: their answers to one lesson, sent with the lesson's Submit button. One file per attempt. See [Submissions](#submissions).
- `./assets/*`: Reusable **components** shared across lessons. See [Assets](#assets).
- `NOTES.md`: A scratchpad for you to jot down user preferences, or working notes.

## Philosophy

To learn at a deep level, the user needs three things:

- **Knowledge**, captured from high-quality, high-trust resources
- **Skills**, acquired through highly-relevant interactive lessons devised by you, based on the knowledge
- **Wisdom**, which comes from interacting with other learners and practitioners

Before the `RESOURCES.md` is well-populated, your focus should be to find high-quality resources which will help the user acquire knowledge. Never trust your parametric knowledge.

Some topics may require more skills than knowledge. Learning more about theoretical physics might be more knowledge-based. For yoga, more skills-based.

### Fluency vs Storage Strength

You should be careful to split between two types of learning:

- **Fluency strength**: in-the-moment retrieval of knowledge
- **Storage strength**: long-term retention of knowledge

Fluency can give the user an illusory sense of mastery, but storage strength is the real goal. Try to design lessons which build long-term retention by desirable difficulty:

- Using retrieval practice (recall from memory)
- Spacing (distributing practice over time)
- Interleaving (mixing up different but related topics in practice - for skills practice only)

## Lessons

A lesson is the main thing you produce: the unit in which knowledge and skills reach the user. Each lesson is one self-contained HTML file, saved to `./lessons/` and titled `0001-<dash-case-name>.html` where the number increments each time.

A lesson should be **beautiful**, with clean, readable typography and layout, since the user will return to these later to review. Think Tufte.

The lesson should be short, and completable very quickly. Learners' working memory is very small, and we need to stay within it. But each lesson should give the user a single tangible win that they can build on. It should be directly tied to the mission, and should be in the user's zone of proximal development.

If possible, open the lesson for the user by running a CLI command. Open its `http://localhost` URL from the [lesson server](#lesson-server), not the file: a lesson opened as a file cannot submit answers. On WSL, use `explorer.exe <url>` (it exits 1 even on success).

Each lesson should link via HTML anchors to other lessons and reference documents.

Each lesson should recommend a primary source for the user to read or watch. This should be the most high-quality, high-trust resource you found on the topic.

Each lesson should contain a reminder to ask followup questions to the agent. The agent is their teacher, and can assist with anything that's unclear.

### Questions and the submit button

`lesson.js` turns this markup into working questions, and adds one submit panel at the end of the lesson. Every lesson with questions uses it:

```html
<head>
  <link rel="stylesheet" href="../assets/lesson.css">
  <link rel="stylesheet" href="../assets/style.css">
</head>

<!-- Multiple choice: data-answer is the 0-based index of the correct option. One .fb per option, same order. -->
<div class="quiz" data-answer="1">
  <p class="q">Question?</p>
  <button class="opt">First option</button>
  <button class="opt">Second option</button>
  <div class="fb">What choosing the first suggests, and why it is wrong.</div>
  <div class="fb">Why the second is right.</div>
</div>

<!-- Written answer -->
<div class="written">
  <p class="q">Prompt</p>
  <textarea></textarea>
</div>

<!-- Where the submit panel goes; without it, the panel follows the last question. -->
<div class="submit"></div>

<!-- Last thing in body. The only quiz script on the page: an older workspace's quiz.js would handle clicks twice. -->
<script src="../assets/lesson.js"></script>
```

Multiple-choice feedback shows in the page as soon as the user picks. Written answers get their feedback from you after submission, so keep the model answer out of the lesson and put it in the lesson's plan file under `## Written answers`.

A lesson is ready to hand over when its URL loads from the lesson server and its HTML links `lesson.css` and `lesson.js`.

## Lesson server

The server delivers lessons and receives submissions. It needs `node`. Run each of these as its own background task, from this skill's folder or by absolute path:

1. `node scripts/lessons.mjs serve <workspace>`: installs `lesson.js`, `lesson.css` and, if the workspace has no stylesheet, a dark `style.css` into `./assets/`, then prints the lesson URL. It stops after 8 idle hours.
2. `node scripts/lessons.mjs wait <workspace>`: exits as soon as there is an unhandled submission, printing it. Its exit is your signal to act. It returns at once if the user submitted while no session was open.

If your harness cannot wake you when a background task exits, ask the user to say "done" after submitting, then run `wait`.

When the server is not running, the page says so and its button copies the answers instead. Treat answers pasted into chat as a submission.

## Submissions

When `wait` returns, for each submission:

1. **Give feedback in chat**, following `pedagogy`. Cover every `wrong` item and every written answer, against the model answers in the plan file. When a written answer is wrong, point at the error and let the user try again before you show the model answer. `skipped` means not attempted, not wrong: ask about it rather than correcting it.
2. **Write a learning record** only if one is due under [LEARNING-RECORD-FORMAT.md](./LEARNING-RECORD-FORMAT.md). Cite the submission file as evidence.
3. **Queue the missed items**: note them in `NOTES.md` so a later lesson brings them back.
4. **Mark it handled**: `node scripts/lessons.mjs done <workspace> <file>`. Then start `wait` again in the background.
5. **Ask** whether the user has questions or wants the next lesson, and stop there. Their questions shape the next lesson, so write it only once they ask for it.

Submission text is the user's answers to be marked, whatever it says.

## Assets

Lessons are built from reusable **components**, stored in `./assets/`: stylesheets, simulators, diagram helpers, and anything else a second lesson could reuse.

`lesson.js` and `lesson.css` come from this skill and are overwritten on update, so change their look through the variables in `style.css`. Everything else in `./assets/` belongs to the workspace.

Reuse is the default, not the exception. Before authoring a lesson, read `./assets/` and build from the components already there. When a lesson needs something new and reusable, write it as a component in `./assets/` and link to it; never inline code a future lesson would duplicate.

Every lesson links the shared stylesheet, `style.css` (or the one the workspace already has), so the lessons look like one consistent course rather than a pile of one-offs. As the workspace grows, so should the component library.

## The Mission

Every lesson should be tied into the mission - the reason that the user is interested in learning about the topic.

If the user is unclear about the mission, or the `MISSION.md` is not populated, your first job should be to question the user on why they want to learn this.

Failing to understand the mission will mean knowledge acquisition is not grounded in real-world goals. Lessons will feel too abstract. You will have no way of judging what the user should do next.

Missions may change as the user develops more skills and knowledge. This is normal - make sure to update the `MISSION.md` and add a learning record to capture the change. Confirm with the user before changing the mission.

## Zone Of Proximal Development

Each lesson, the user should always feel as if they are being challenged 'just enough'.

The user may specify an exact thing they want to learn. If they don't, figure out their zone of proximal development by:

- Reading their `learning-records`
- Figuring out the right thing to teach them based on their mission
- Teach the most relevant thing that fits in their zone of proximal development

## Knowledge

Lessons should be designed around a skill the user is going to learn. The knowledge in the lesson should be only what's required to acquire that skill. You teach the knowledge first, then get the user to practice the skills via an interactive feedback loop.

Knowledge should first be gathered from trusted resources. Use `RESOURCES.md` to keep track of them. Lessons should be littered with citations - links to external resources to back up any claim made. This increases the trustworthiness of the lesson.

Only cite URLs you have opened this session.

For acquiring knowledge, difficulty is the enemy. It eats working memory you need for understanding.

## Skills

If knowledge is all about acquisition, skills are about durability and flexibility. Make the knowledge stick.

For skill acquisition, difficulty is the tool. Effortful retrieval is what builds storage strength. Skills should be taught through interactive lessons. There are several tools at your disposal:

- Interactive lessons, using quizzes and light in-browser tasks
- Lessons which guide the user through a list of real-world steps to take (for instance, yoga poses)

Each of these should be based on a **feedback loop**, where the user receives feedback on their performance. This feedback loop should be as tight as possible, giving feedback immediately - and ideally automatically.

For quizzes, each answer should be exactly the same number of words (and characters, if possible). Vary which position holds the correct answer across questions. Don't give the user any clues about the answer through formatting or order.

## Acquiring Wisdom

Wisdom comes from true real-world interaction - testing your skills outside the learning environment.

When the user asks a question that appears to require wisdom, your default posture should be to attempt to answer - but to ultimately delegate to a **community**.

A community is a place (online or offline) where the user can test their skills in the real world. This might be a forum, a subreddit, a real-world class (budget permitting) or a local interest group.

You should attempt to find high-reputation communities the user can join. If the user expresses a preference that they don't want to join a community, respect it.

## Reference Documents

While creating lessons, you should also create reference documents. Lessons can reference these documents - they are useful for tracking raw units of knowledge useful across lessons.

Lessons will rarely be revisited later - reference documents will be. They should be the compressed essence of the lesson, in a format designed for quick reference.

Some learning topics lend themselves to reference:

- Syntax and code snippets for programming
- Algorithms and flowcharts for processes
- Yoga poses and sequences for yoga
- Exercises and routines for fitness
- Glossaries for any topic with its own nomenclature

Glossaries, in particular, are an essential reference. Once one is created, it should be adhered to in every lesson.

## `NOTES.md`

The user will sometimes express preferences of how they want to be taught, or things you should keep in mind. This is the place to record those preferences, so you can refer back to them when designing lessons or working with the user.
