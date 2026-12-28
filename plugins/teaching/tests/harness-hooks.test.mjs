// Tests for the OpenCode (index.ts) and omp (omp/omp.ts) hooks (CODING_STANDARDS HOOK-1).
// Runs the compiled output in .test-out against fake harness objects and a throwaway
// teach workspace. Build first: `npx tsc` in plugins/teaching (tests/run.sh does this).
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, test } from "node:test"

const out = new URL("../.test-out/", import.meta.url)
const { default: omp } = await import(new URL("omp/omp.js", out).href)
const { default: opencode } = await import(new URL("index.js", out).href)

const root = mkdtempSync(join(tmpdir(), "teaching-hooks-"))
after(() => rmSync(root, { recursive: true, force: true }))
const proj = join(root, "proj")
const ws = join(proj, "learn", "topic")
const empty = join(root, "empty")
mkdirSync(join(ws, "lessons"), { recursive: true })
mkdirSync(empty)
writeFileSync(join(ws, "MISSION.md"), "")
writeFileSync(join(ws, "lessons", "0001-a.html"), "")
const plan = join(ws, "lessons", "0001-a.plan.md")
const lessonRel = "learn/topic/lessons/0001-a.html"
mkdirSync(join(proj, ".git"))
mkdirSync(join(proj, "src"))
const lesson = join(proj, lessonRel)
const setAge = (seconds) => utimesSync(lesson, Date.now() / 1000 - seconds, Date.now() / 1000 - seconds)
const CHANGED = -60 // stamped ahead of the clock, so later than any session start in these tests
setAge(CHANGED)
// A workspace outside learn/<topic>/, holding one lesson with a filled plan.
const stray = join(proj, "stray")
mkdirSync(join(stray, "lessons"), { recursive: true })
writeFileSync(join(stray, "MISSION.md"), "")
writeFileSync(join(stray, "lessons", "0001-a.html"), "")
writeFileSync(join(stray, "lessons", "0001-a.plan.md"), "## Rubric\n1. pass\n")
const strayRel = "stray/lessons/0001-a.html"
const setPlan = (text) => (text === undefined ? rmSync(plan, { force: true }) : writeFileSync(plan, text))

// --- omp ---
const ompHandlers = () => {
  const h = {}
  omp({ on: (name, fn) => (h[name] = fn) })
  return h
}
const ctx = (cwd) => ({ cwd, skills: [] })

test("omp: prompt in workspace gets a hidden reminder", () => {
  const r = ompHandlers().before_agent_start({ prompt: "4/4" }, ctx(proj))
  assert.match(r.message.content, /teach-me workspace active/)
  assert.equal(r.message.display, false)
})
test("omp: prompt outside workspace is silent", () => {
  assert.equal(ompHandlers().before_agent_start({ prompt: "hi" }, ctx(empty)), undefined)
})
test("omp: /skill:teach-me without the pedagogy skill installed is silent", () => {
  const r = ompHandlers().before_agent_start({ prompt: 'User invoked the "teach-me" skill' }, ctx(proj))
  assert.equal(r, undefined)
})
test("omp: /skill:teach-me injects pedagogy's body", () => {
  const dir = join(root, "skill")
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, "SKILL.md"), "---\nname: pedagogy\n---\nBODY")
  const c = { cwd: empty, skills: [{ name: "pedagogy", filePath: join(dir, "SKILL.md"), baseDir: dir }] }
  const r = ompHandlers().before_agent_start({ prompt: 'User invoked the "teach-me" skill' }, c)
  assert.match(r.message.content, /BODY/)
  assert.doesNotMatch(r.message.content, /name: pedagogy/)
})
test("omp: write of a lesson without a plan adds context", () => {
  setPlan()
  const r = ompHandlers().tool_result({ toolName: "write", input: { path: lessonRel }, isError: false }, ctx(proj))
  assert.match(r.additionalContext, /no plan file/)
})
test("omp: write outside lessons/ is silent", () => {
  const r = ompHandlers().tool_result({ toolName: "write", input: { path: "README.md" }, isError: false }, ctx(proj))
  assert.equal(r, undefined)
})
test("omp: failed write is silent", () => {
  setPlan()
  const r = ompHandlers().tool_result({ toolName: "write", input: { path: lessonRel }, isError: true }, ctx(proj))
  assert.equal(r, undefined)
})
test("omp: session_stop with a gap blocks; active flag prevents a loop", () => {
  setPlan("## Rubric\n\n## Other\nx\n")
  const h = ompHandlers()
  const r = h.session_stop({ stop_hook_active: false }, ctx(proj))
  assert.equal(r.decision, "block")
  assert.match(r.reason, /empty `## Rubric`/)
  assert.equal(h.session_stop({ stop_hook_active: true }, ctx(proj)), undefined)
})
test("omp: filled plan is silent", () => {
  setPlan("## Rubric\n1. pass\n")
  const h = ompHandlers()
  assert.equal(h.session_stop({ stop_hook_active: false }, ctx(proj)), undefined)
  assert.equal(h.tool_result({ toolName: "edit", input: { path: lessonRel }, isError: false }, ctx(proj)), undefined)
})

test("omp: workspaces are found from lessons/ and from a repo subfolder", () => {
  for (const cwd of [join(ws, "lessons"), join(proj, "src")])
    assert.match(ompHandlers().before_agent_start({ prompt: "4/4" }, ctx(cwd)).message.content, /workspace active/)
})
test("omp: session_stop ignores a lesson older than the session", () => {
  setPlan()
  setAge(3600)
  assert.equal(ompHandlers().session_stop({ stop_hook_active: false }, ctx(proj)), undefined)
  setAge(CHANGED)
})
test("omp: first lesson outside learn/<topic>/ is flagged; a later one is not", () => {
  const write = (path) => ompHandlers().tool_result({ toolName: "write", input: { path }, isError: false }, ctx(proj))
  const r = write(strayRel)
  assert.match(r.additionalContext, /not learn\/<topic>\//)
  assert.doesNotMatch(r.additionalContext, /Run the missing/)
  const second = join(stray, "lessons", "0002-b.html")
  writeFileSync(second, "")
  assert.equal(write(strayRel), undefined)
  rmSync(second)
})

// --- OpenCode ---
const opencodeHooks = async (dir) => {
  const hooks = {}
  const sent = []
  await opencode.setup({
    location: { directory: dir },
    skill: { list: async () => ({ data: [] }) },
    session: { hook: async (n, f) => (hooks["s:" + n] = f), synthetic: async (i) => sent.push(i) },
    tool: { hook: async (n, f) => (hooks["t:" + n] = f) },
  })
  return { hooks, sent }
}
const toolEvent = (tool, filePath) => ({ status: "completed", tool, input: { filePath }, result: { content: "ok" } })

test("opencode: first step in workspace gets a reminder; later steps do not", async () => {
  const { hooks } = await opencodeHooks(proj)
  const first = { first: true, sessionID: "s", messages: [] }
  const later = { first: false, sessionID: "s", messages: [] }
  await hooks["s:experimental.step"](first)
  await hooks["s:experimental.step"](later)
  assert.match(first.messages[0].text, /teach-me workspace active/)
  assert.equal(later.messages.length, 0)
})
test("opencode: step outside workspace is silent", async () => {
  const { hooks } = await opencodeHooks(empty)
  const e = { first: true, sessionID: "s", messages: [] }
  await hooks["s:experimental.step"](e)
  assert.equal(e.messages.length, 0)
})
test("opencode: write of a lesson without a plan appends a note", async () => {
  setPlan()
  const { hooks } = await opencodeHooks(proj)
  const e = toolEvent("write", lessonRel)
  await hooks["t:execute.after"](e)
  assert.match(e.result.content, /no plan file/)
})
test("opencode: read of a lesson is untouched", async () => {
  setPlan()
  const { hooks } = await opencodeHooks(proj)
  const e = toolEvent("read", lessonRel)
  await hooks["t:execute.after"](e)
  assert.equal(e.result.content, "ok")
})
test("opencode: idle with a gap sends one synthetic message until new input", async () => {
  setPlan()
  const { hooks, sent } = await opencodeHooks(proj)
  await hooks["s:experimental.idle"]({ sessionID: "s", background: [] })
  await hooks["s:experimental.idle"]({ sessionID: "s", background: [] })
  assert.equal(sent.length, 1)
  assert.match(sent[0].text, /0001-a\.html/)
  await hooks["s:experimental.step"]({ first: true, sessionID: "s", messages: [] })
  await hooks["s:experimental.idle"]({ sessionID: "s", background: [] })
  assert.equal(sent.length, 2)
})
test("opencode: filled plan is silent", async () => {
  setPlan("## Rubric\n1. pass\n")
  const { hooks, sent } = await opencodeHooks(proj)
  const e = toolEvent("write", lessonRel)
  await hooks["t:execute.after"](e)
  await hooks["s:experimental.idle"]({ sessionID: "s", background: [] })
  assert.equal(e.result.content, "ok")
  assert.equal(sent.length, 0)
})
test("opencode: idle ignores a lesson older than the session", async () => {
  setPlan()
  setAge(3600)
  const { hooks, sent } = await opencodeHooks(proj)
  await hooks["s:experimental.step"]({ first: true, sessionID: "s", messages: [] })
  await hooks["s:experimental.idle"]({ sessionID: "s", background: [] })
  assert.equal(sent.length, 0)
  setAge(CHANGED)
})
test("opencode: first lesson outside learn/<topic>/ is flagged", async () => {
  const { hooks } = await opencodeHooks(proj)
  const e = toolEvent("write", strayRel)
  await hooks["t:execute.after"](e)
  assert.match(e.result.content, /not learn\/<topic>\//)
})
