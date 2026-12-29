// Companion Hook for omp (see docs/adr/0001, 0003, 0004): guarantees the pedagogy
// Companion Skill loads whenever the teach-me skill starts, and keeps
// pedagogy's workflow enforced inside a teach workspace (mirrors hooks/*.mjs).
//   - `/skill:teach-me`: omp expands it into the prompt before before_agent_start,
//     so inject pedagogy's body as a hidden message there.
//   - Model reads skill://teach-me: add pedagogy as additionalContext.
//   - Any other prompt in a teach workspace (see hooks/workspaces.mjs): inject a one-line workflow reminder.
//   - write/edit of a lesson: flag a missing plan file, an empty `## Rubric`, or a new
//     workspace outside learn/<topic>/.
//   - session_stop: block once while a lesson modified since the session began
//     has a plan-file gap.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { dirname, extname, join, resolve } from "node:path"

const COMPANION = "pedagogy"
const INVOKED = /User invoked the "(?:[^"]*\/)?teach-me" skill/
const READ_TEACH = /^skill:\/\/(?:[^/]+\/)?teach-me(?:\/SKILL\.md)?$/
const ONGOING =
  "teach-me workspace active. For any lesson you write or change this turn: teaching:pedagogy loaded, all 7 workflow steps run, plan file (<lesson>.plan.md) filled. Short lessons, full process."
const FIX =
  'Run the missing pedagogy workflow steps (teaching:pedagogy SKILL.md, "Plan file" and step 7), then fill the plan file:'

type Skill = { name: string; filePath: string; baseDir: string }
type Ctx = { skills: readonly Skill[]; cwd: string }

const isDir = (p: string) => existsSync(p) && statSync(p).isDirectory()
const isFile = (p: string) => existsSync(p) && statSync(p).isFile()

// Teach workspaces a session in cwd can use; mirrors hooks/workspaces.mjs, which explains the limits.
const children = (d: string) => (isDir(d) ? readdirSync(d).map((n) => join(d, n)) : [])
const workspaces = (cwd: string) => {
  const found = [cwd, ...children(cwd), ...children(join(cwd, "learn"))]
  let d = cwd
  while (!existsSync(join(d, ".git")) && dirname(d) !== d) found.push((d = dirname(d)))
  if (existsSync(join(d, ".git"))) found.push(...children(join(d, "learn")))
  return [...new Set(found)].filter((w) => isFile(join(w, "MISSION.md")) && isDir(join(w, "lessons")))
}

const isLesson = (p: string) => /[\\/]lessons[\\/]/.test(p) && !p.endsWith(".plan.md") && isFile(p)

// A problem line for a lesson file, or undefined if its plan file is complete.
const check = (lesson: string) => {
  const plan = lesson.slice(0, lesson.length - extname(lesson).length) + ".plan.md"
  if (!existsSync(plan)) return `- ${lesson}: no plan file (${plan})`
  const rubric = readFileSync(plan, "utf8").split(/^## /m).find((s) => s.startsWith("Rubric"))
  if (!rubric?.slice("Rubric".length).trim()) return `- ${lesson}: plan file has an empty \`## Rubric\` section`
}

const gaps = (lessons: string[]) => lessons.filter(isLesson).map(check).filter((p): p is string => !!p)

// A problem line per lesson that is the first of a workspace outside learn/<topic>/.
// Later lessons pass, so workspaces that already live elsewhere stay usable.
const misplaced = (lessons: string[]) =>
  lessons.filter(isLesson).flatMap((lesson) => {
    const ws = lesson.replace(/[\\/]lessons[\\/].*$/, "")
    if (!isFile(join(ws, "MISSION.md")) || /[\\/]learn[\\/]/.test(ws)) return []
    if (children(join(ws, "lessons")).some((f) => f !== lesson && isLesson(f))) return []
    return [`- ${ws}: new workspace is not learn/<topic>/. Move it there, unless the user chose this location.`]
  })

// Everything wrong with the lessons a tool call touched, as one message, or undefined.
const problems = (lessons: string[]) => {
  const found = gaps(lessons)
  return [...misplaced(lessons), ...(found.length ? [FIX, ...found] : [])].join("\n") || undefined
}

// Plan-file gaps in the lessons modified since the session began.
const workspaceGaps = (cwd: string, since: number) =>
  workspaces(cwd).flatMap((ws) =>
    gaps(children(join(ws, "lessons")).filter((f) => isFile(f) && statSync(f).mtimeMs >= since)),
  )

// Every string in a tool input (path, paths[], ...), so no tool's key name is assumed.
const strings = (v: unknown): string[] =>
  typeof v === "string"
    ? [v]
    : Array.isArray(v)
      ? v.flatMap(strings)
      : v && typeof v === "object"
        ? Object.values(v).flatMap(strings)
        : []

export default function (pi: any) {
  let warned = false
  const began = Date.now() // omp loads extensions when the session opens
  const body = (ctx: Ctx) => {
    const skill = ctx.skills.find((s) => s.name === COMPANION)
    if (!skill) {
      if (!warned) {
        warned = true
        console.warn(`[teaching] '${COMPANION}' skill not installed; run scripts/install.sh -a omp teaching`)
      }
      return undefined
    }
    const content = readFileSync(skill.filePath, "utf8").replace(/^---\n[\s\S]*?\n---\n/, "")
    return (
      `teach-me skill active: apply ${COMPANION} to all lesson content; teach-me owns workspace/format, ${COMPANION} owns what goes inside.\n` +
      `[Skill directory: ${skill.baseDir}]\n\n${content}`
    )
  }

  pi.on("before_agent_start", (event: { prompt: string }, ctx: Ctx) => {
    if (INVOKED.test(event.prompt)) {
      if (event.prompt.includes(`"${COMPANION}" skill`)) return
      const content = body(ctx)
      if (content) return { message: { customType: COMPANION, content, display: false } }
      return
    }
    if (workspaces(ctx.cwd).length) return { message: { customType: COMPANION, content: ONGOING, display: false } }
  })

  pi.on("tool_result", (event: { toolName: string; input: Record<string, unknown>; isError: boolean }, ctx: Ctx) => {
    if (event.isError) return
    if (event.toolName === "read") {
      if (!READ_TEACH.test(String(event.input?.path ?? ""))) return
      const content = body(ctx)
      if (content) return { additionalContext: content }
      return
    }
    if (event.toolName !== "write" && event.toolName !== "edit") return
    const found = problems(strings(event.input).map((p) => resolve(ctx.cwd, p)))
    if (found) return { additionalContext: found }
  })

  pi.on("session_stop", (event: { stop_hook_active: boolean }, ctx: Ctx) => {
    if (event.stop_hook_active) return
    const found = workspaceGaps(ctx.cwd, began)
    if (found.length) return { decision: "block", reason: `${FIX}\n${found.join("\n")}` }
  })
}
