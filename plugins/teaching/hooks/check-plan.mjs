// Guardrail for the pedagogy workflow: every lesson needs a plan file beside it
// (<lesson>.plan.md) whose `## Rubric` section is filled (pedagogy SKILL.md, "Plan file").
// PostToolUse(Write|Edit|MultiEdit): checks the lesson just written; feeds the gap back to the agent.
//   Also flags the first lesson of a workspace that is not learn/<topic>/ (teach-me SKILL.md,
//   "Pick the workspace"). Later lessons pass, so workspaces that already live elsewhere stay usable.
// Stop: checks the lessons this session changed; blocks the stop once (stop_hook_active guard).
// Silent for files outside a `lessons/` folder.
import { readFileSync, statSync } from "node:fs"
import { basename, extname, join, normalize } from "node:path"
import { readEvent } from "./event.mjs"
import { children, isFile, teachWorkspaces } from "./workspaces.mjs"

const FIX =
  'Run the missing pedagogy workflow steps (teaching:pedagogy SKILL.md, "Plan file" and step 7), then fill the plan file:'
const NO_START_NOTE =
  "(Could not read this session's start time from its transcript, so every lesson was checked. Leave lessons you did not change.)"

const isLesson = (path) => path.includes("/lessons/") && !path.endsWith(".plan.md")

const rubricFilled = (plan) => {
  let inRubric = false
  for (const line of readFileSync(plan, "utf8").split("\n")) {
    if (line.startsWith("## ")) inRubric = line.startsWith("## Rubric")
    else if (inRubric && line.trim()) return true
  }
  return false
}

// Problem lines for a lesson file; none if its plan file is complete.
const planProblems = (lesson) => {
  const plan = lesson.slice(0, lesson.length - extname(lesson).length) + ".plan.md"
  if (!isFile(plan)) return [`- ${lesson}: no plan file (${plan})`]
  if (!rubricFilled(plan)) return [`- ${lesson}: plan file has an empty \`## Rubric\` section`]
  return []
}

// A problem line if this is the first lesson of a workspace outside learn/<topic>/.
const placeProblems = (lesson) => {
  const ws = lesson.slice(0, lesson.lastIndexOf("/lessons/"))
  if (!isFile(join(ws, "MISSION.md")) || ws.includes("/learn/")) return []
  if (children(join(ws, "lessons")).some((f) => f !== normalize(lesson) && isFile(f) && isLesson(f))) return []
  return [`- ${ws}: new workspace is not learn/<topic>/. Move it there, unless the user chose this location.`]
}

// The session's transcript and the time of its first entry, or undefined if either cannot be read.
// The caller reports that case to the agent.
const readSession = (path) => {
  let transcript
  try {
    transcript = readFileSync(path, "utf8")
  } catch {
    return undefined
  }
  const start = Date.parse(transcript.match(/"timestamp":"([^"\n]*)"/)?.[1])
  return Number.isNaN(start) ? undefined : { transcript, start }
}

const afterWrite = (event) => {
  const lesson = event.tool_input?.file_path
  if (!lesson || !isLesson(lesson)) return []
  const gaps = planProblems(lesson)
  return [...placeProblems(lesson), ...(gaps.length ? [FIX, ...gaps] : [])]
}

const beforeStop = (event) => {
  if (event.stop_hook_active) return []
  // Changed by this session: modified since it began, and named in its transcript. The first test
  // skips old lessons it only read; the second skips lessons another open session is writing.
  // Without a usable transcript, check every lesson and say why.
  const session = readSession(event.transcript_path)
  const changed = (f) =>
    !session || (statSync(f).mtimeMs >= session.start && session.transcript.includes(basename(f)))
  const gaps = teachWorkspaces(event.cwd)
    .flatMap((ws) => children(join(ws, "lessons")))
    .filter((f) => isFile(f) && isLesson(f) && changed(f))
    .flatMap(planProblems)
  return gaps.length ? [FIX, ...gaps, ...(session ? [] : [NO_START_NOTE])] : []
}

const checks = { PostToolUse: afterWrite, Stop: beforeStop }
const event = readEvent()
const lines = checks[event.hook_event_name]?.(event) ?? []
if (lines.length) console.log(JSON.stringify({ decision: "block", reason: lines.join("\n") }))
