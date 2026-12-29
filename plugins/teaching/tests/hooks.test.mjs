// Tests for the Claude Code hooks in ../hooks (CODING_STANDARDS HOOK-1): every branch,
// run as child processes fed event JSON on stdin, against a throwaway teach workspace.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { after, test } from "node:test"
import { fileURLToPath } from "node:url"

const hooks = fileURLToPath(new URL("../hooks/", import.meta.url))
const tmp = mkdtempSync(join(tmpdir(), "teaching-claude-hooks-"))
after(() => rmSync(tmp, { recursive: true, force: true }))

const write = (path, text = "") => {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
  return path
}

// A folder to use as PATH, holding only the named commands.
const pathWith = (name, commands) => {
  const dir = join(tmp, name)
  mkdirSync(dir)
  for (const c of commands) {
    const found = process.env.PATH.split(":").map((d) => join(d, c)).find(existsSync)
    assert.ok(found, `tests need ${c} on PATH`)
    symlinkSync(found, join(dir, c))
  }
  return dir
}
const noTools = pathWith("no-tools", [])
const noNode = pathWith("no-node", ["bash", "dirname"])
const withNode = pathWith("with-node", ["bash", "dirname"])
symlinkSync(process.execPath, join(withNode, "node"))

// Runs an .mjs hook with nothing on PATH, so a call to jq or any other command fails the test.
const spawnHook = (script, input) =>
  spawnSync(process.execPath, [join(hooks, script)], { input, encoding: "utf8", env: { PATH: noTools } })
// The hook's parsed output, or undefined when it is silent.
const run = (script, event) => {
  const r = spawnHook(script, JSON.stringify(event))
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.stderr, "")
  return r.stdout ? JSON.parse(r.stdout) : undefined
}

// A project with one teach workspace holding one lesson, and a transcript of a session
// that began in 2020 and wrote that lesson.
let count = 0
const project = () => {
  const proj = join(tmp, `proj${count++}`)
  const ws = join(proj, "learn", "topic")
  mkdirSync(join(proj, ".git"), { recursive: true })
  mkdirSync(join(proj, "src", "deep"), { recursive: true })
  write(join(ws, "MISSION.md"))
  return {
    proj,
    ws,
    lesson: write(join(ws, "lessons", "0001-a.html")),
    plan: join(ws, "lessons", "0001-a.plan.md"),
    transcript: write(
      join(proj, "transcript.jsonl"),
      '{"type":"mode"}\n{"timestamp":"2020-01-01T00:00:00.000Z","text":"wrote 0001-a.html"}\n',
    ),
  }
}
const FILLED = "## References read\n## Rubric\n1. pass\n## Other\n"

for (const script of ["load-pedagogy.mjs", "check-plan.mjs"]) {
  for (const [name, input] of [["malformed", '{"hook_event_name":'], ["empty", ""], ["non-object", "[]"]]) {
    test(`${script}: ${name} event JSON fails with a message`, () => {
      const r = spawnHook(script, input)
      assert.equal(r.status, 1)
      assert.match(r.stderr, /^teaching plugin: cannot read the hook event/)
      assert.equal(r.stdout, "")
    })
  }
  test(`${script}: unrelated event is silent`, () => {
    assert.equal(run(script, { hook_event_name: "Notification", cwd: project().proj }), undefined)
  })
}

// --- load-pedagogy.mjs ---
const prompt = (text, cwd) => run("load-pedagogy.mjs", { hook_event_name: "UserPromptSubmit", prompt: text, cwd })
const skillCall = (skill) => run("load-pedagogy.mjs", { hook_event_name: "PostToolUse", tool_input: { skill } })
const START =
  "teach-me skill active. Invoke the teaching:pedagogy skill now (if not already loaded) and apply it to all lesson content; teach-me owns workspace/format, pedagogy owns what goes inside."
const ONGOING =
  "teach-me workspace active. For any lesson you write or change this turn: teaching:pedagogy loaded, all 7 workflow steps run, plan file (<lesson>.plan.md) filled. Short lessons, full process."
const context = (hookEventName, additionalContext) => ({ hookSpecificOutput: { hookEventName, additionalContext } })

test("typed /teach-me injects load reminder", () => {
  assert.deepEqual(prompt("/teaching:teach-me x", "/"), context("UserPromptSubmit", START))
  assert.deepEqual(prompt("/teach-me", "/"), context("UserPromptSubmit", START))
})
test("teach-me Skill call injects load reminder", () => {
  assert.deepEqual(skillCall("teach-me"), context("PostToolUse", START))
  assert.deepEqual(skillCall("teaching:teach-me"), context("PostToolUse", START))
})
test("other Skill call is silent", () => assert.equal(skillCall("grilling"), undefined))
test("upstream /teach is left alone", () => {
  assert.equal(prompt("/mattpocock-skills:teach x", join(tmp, "no-tools")), undefined)
})
test("upstream teach Skill call is left alone", () => assert.equal(skillCall("mattpocock-skills:teach"), undefined))
test("prompt anywhere in a teach project injects workflow reminder", () => {
  const { proj, ws } = project()
  for (const cwd of [proj, ws, join(ws, "lessons"), join(proj, "learn"), join(proj, "src", "deep")]) {
    assert.deepEqual(prompt("4/4", cwd), context("UserPromptSubmit", ONGOING), cwd)
  }
})
test("cwd that does not exist is silent", () => assert.equal(prompt("hi", join(tmp, "gone")), undefined))
test("learn/ above a folder outside any repo is ignored", () => {
  // With no repo between, it is another project's.
  const sub = join(tmp, "home", "other", "sub")
  mkdirSync(sub, { recursive: true })
  cpSync(join(project().proj, "learn"), join(tmp, "home", "learn"), { recursive: true })
  assert.equal(prompt("hi", sub), undefined)
})
test("prompt outside workspace is silent", () => {
  const empty = join(tmp, "empty")
  mkdirSync(empty)
  assert.equal(prompt("hi", empty), undefined)
})
test("hidden folders are not searched for workspaces", () => {
  const dir = join(tmp, "hidden")
  write(join(dir, ".old", "MISSION.md"))
  write(join(dir, ".old", "lessons", "0001-a.html"))
  assert.equal(prompt("hi", dir), undefined)
})

test("folder that cannot be listed is skipped, and the search goes on", { skip: process.getuid?.() === 0 }, (t) => {
  const { proj } = project()
  const locked = join(proj, "locked")
  mkdirSync(locked, { mode: 0o000 })
  t.after(() => chmodSync(locked, 0o700)) // so the cleanup can delete it
  assert.deepEqual(prompt("hi", locked), context("UserPromptSubmit", ONGOING))
})

// --- check-plan.mjs ---
const FIX =
  'Run the missing pedagogy workflow steps (teaching:pedagogy SKILL.md, "Plan file" and step 7), then fill the plan file:'
const NOTE =
  "(Could not read this session's start time from its transcript, so every lesson was checked. Leave lessons you did not change.)"
const block = (...lines) => ({ decision: "block", reason: lines.join("\n") })
const noPlan = ({ lesson, plan }) => `- ${lesson}: no plan file (${plan})`
const misplaced = (ws) =>
  `- ${ws}: new workspace is not learn/<topic>/. Move it there, unless the user chose this location.`
const wrote = (file_path) => run("check-plan.mjs", { hook_event_name: "PostToolUse", tool_input: { file_path } })
const stop = ({ proj, transcript }, stop_hook_active = false) =>
  run("check-plan.mjs", { hook_event_name: "Stop", cwd: proj, transcript_path: transcript, stop_hook_active })

test("write lesson without plan blocks", () => {
  const p = project()
  assert.deepEqual(wrote(p.lesson), block(FIX, noPlan(p)))
})
test("write outside lessons/ is silent", () => assert.equal(wrote(join(project().proj, "README.md")), undefined))
test("stop with gap blocks and names the lesson", () => {
  const p = project()
  assert.deepEqual(stop(p), block(FIX, noPlan(p)))
})
test("stop already active is silent (no loop)", () => assert.equal(stop(project(), true), undefined))
test("stop ignores a lesson older than the session", () => {
  const p = project()
  const old = new Date("2019-01-01T00:00:00Z")
  utimesSync(p.lesson, old, old)
  assert.equal(stop(p), undefined)
})
test("stop ignores a new lesson this session never named", () => {
  const p = project()
  writeFileSync(p.transcript, '{"timestamp":"2020-01-01T00:00:00.000Z","text":"unrelated work"}\n')
  assert.equal(stop(p), undefined)
})
test("stop fails loudly when a workspace's lessons/ cannot be listed", { skip: process.getuid?.() === 0 }, (t) => {
  const p = project()
  const lessons = dirname(p.lesson)
  chmodSync(lessons, 0o000)
  t.after(() => chmodSync(lessons, 0o700))
  const r = spawnHook("check-plan.mjs", JSON.stringify({ hook_event_name: "Stop", cwd: p.proj }))
  assert.equal(r.status, 1)
  assert.match(r.stderr, /EACCES/)
})
test("stop without a transcript checks every lesson and says why", () => {
  const p = project()
  rmSync(p.transcript)
  assert.deepEqual(stop(p), block(FIX, noPlan(p), NOTE))
})
test("stop with an unreadable start time says why", () => {
  const p = project()
  writeFileSync(p.transcript, '{"timestamp":"garbage"}\n')
  assert.deepEqual(stop(p), block(FIX, noPlan(p), NOTE))
})
test("empty Rubric section flagged", () => {
  const p = project()
  writeFileSync(p.plan, "## Rubric\n\n## Other\nx\n")
  const expected = block(FIX, `- ${p.lesson}: plan file has an empty \`## Rubric\` section`)
  assert.deepEqual(wrote(p.lesson), expected)
  assert.deepEqual(stop(p), expected)
})
test("write of the plan file itself is silent", () => {
  const p = project()
  writeFileSync(p.plan, "## Rubric\n")
  assert.equal(wrote(p.plan), undefined)
})
test("filled plan is silent", () => {
  const p = project()
  writeFileSync(p.plan, FILLED)
  assert.equal(wrote(p.lesson), undefined)
  assert.equal(stop(p), undefined)
})

// Placement: learn/<topic>/ only, judged on a workspace's first lesson.
const strayWorkspace = (ws) => {
  write(join(ws, "MISSION.md"))
  return { ws, lesson: write(join(ws, "lessons", "0001-a.html")), plan: join(ws, "lessons", "0001-a.plan.md") }
}
test("first lesson outside learn/<topic>/ is flagged, without asking for plan work", () => {
  const s = strayWorkspace(join(project().proj, "learn2"))
  writeFileSync(s.plan, FILLED)
  assert.deepEqual(wrote(s.lesson), block(misplaced(s.ws)))
})
test("first lesson is flagged when its path is not normalized", () => {
  const s = strayWorkspace(join(project().proj, "learn2"))
  writeFileSync(s.plan, FILLED)
  const ws = s.ws.replace("/learn2", "//learn2")
  assert.deepEqual(wrote(`${ws}/lessons/0001-a.html`), block(misplaced(ws)))
})
test("placement and plan gap are both reported", () => {
  const s = strayWorkspace(join(project().proj, "learn2"))
  assert.deepEqual(wrote(s.lesson), block(misplaced(s.ws), FIX, noPlan(s)))
})
test("later lesson in an existing workspace elsewhere is not flagged", () => {
  const s = strayWorkspace(join(project().proj, "learn2"))
  const lesson = write(join(s.ws, "lessons", "0002-b.html"))
  const plan = join(s.ws, "lessons", "0002-b.plan.md")
  assert.deepEqual(wrote(lesson), block(FIX, noPlan({ lesson, plan })))
})
test("lessons/ without MISSION.md is not judged on place", () => {
  const { proj } = project()
  const lesson = write(join(proj, "app", "lessons", "x.html"))
  const plan = join(proj, "app", "lessons", "x.plan.md")
  assert.deepEqual(wrote(lesson), block(FIX, noPlan({ lesson, plan })))
})
test("learn/ itself as a workspace is flagged", () => {
  const s = strayWorkspace(join(tmp, "flat", "learn"))
  assert.deepEqual(wrote(s.lesson), block(misplaced(s.ws), FIX, noPlan(s)))
})

// --- check-deps.sh ---
const checkDeps = (PATH) => {
  const r = spawnSync(join(PATH, "bash"), [join(hooks, "check-deps.sh")], { input: "{}", encoding: "utf8", env: { PATH } })
  assert.equal(r.status, 0, r.stderr)
  return r.stdout
}
test("node present: check-deps is silent", () => assert.equal(checkDeps(withNode), ""))
test("node missing: check-deps tells user and agent both effects", () => {
  const out = JSON.parse(checkDeps(noNode))
  assert.equal(out.hookSpecificOutput.hookEventName, "SessionStart")
  for (const text of [out.systemMessage, out.hookSpecificOutput.additionalContext]) {
    assert.match(text, /^teaching plugin: missing node\./)
    assert.match(text, /hooks are off \(no pedagogy reminders, no plan-file checks\)/)
    assert.match(text, /lesson server cannot run/)
  }
})

// --- hooks.json ---
test("hooks.json commands work from an install path with a space", () => {
  const root = join(tmp, "install path")
  cpSync(hooks, join(root, "hooks"), { recursive: true })
  const { proj, lesson } = project()
  const inputs = {
    SessionStart: [{}, ""],
    UserPromptSubmit: [{ prompt: "hi", cwd: proj }, "teach-me workspace active"],
    Skill: [{ tool_input: { skill: "teach-me" } }, "Invoke the teaching:pedagogy skill"],
    "Write|Edit|MultiEdit": [{ tool_input: { file_path: lesson } }, "no plan file"],
    Stop: [{ cwd: proj }, "no plan file"],
  }
  const seen = []
  for (const [hook_event_name, groups] of Object.entries(JSON.parse(readFileSync(join(hooks, "hooks.json"), "utf8")).hooks)) {
    for (const { matcher, hooks: entries } of groups) {
      const key = matcher ?? hook_event_name
      seen.push(key)
      const [event, expected] = inputs[key]
      const r = spawnSync(join(withNode, "bash"), ["-c", entries[0].command], {
        input: JSON.stringify({ hook_event_name, ...event }),
        encoding: "utf8",
        env: { PATH: withNode, CLAUDE_PLUGIN_ROOT: root },
      })
      assert.equal(r.status, 0, r.stderr)
      if (expected) assert.ok(r.stdout.includes(expected), `${key}: ${r.stdout}`)
      else assert.equal(r.stdout, "")
    }
  }
  assert.deepEqual(seen.sort(), Object.keys(inputs).sort())
})
