// Companion Hook for omp (see docs/adr/0001, 0003, 0004): guarantees the pedagogy
// Companion Skill loads whenever the teach-me skill starts, and keeps
// pedagogy's workflow enforced inside a teach workspace (mirrors hooks/*.sh).
//   - `/skill:teach-me`: omp expands it into the prompt before before_agent_start,
//     so inject pedagogy's body as a hidden message there.
//   - Model reads skill://teach-me: add pedagogy as additionalContext.
//   - Any other prompt in a teach workspace (cwd, or a direct subfolder, holding
//     MISSION.md and lessons/): inject a one-line workflow reminder.
//   - write/edit of a lesson: flag a missing plan file or empty `## Rubric`.
//   - session_stop: block once while any lesson in the workspace has that gap.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { extname, join, resolve } from "node:path"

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

// Teach workspaces at cwd or one level below it.
const workspaces = (cwd: string) =>
  [cwd, ...(isDir(cwd) ? readdirSync(cwd).map((n) => join(cwd, n)) : [])].filter(
    (d) => isFile(join(d, "MISSION.md")) && isDir(join(d, "lessons")),
  )

const isLesson = (p: string) => /[\\/]lessons[\\/]/.test(p) && !p.endsWith(".plan.md") && isFile(p)

// A problem line for a lesson file, or undefined if its plan file is complete.
const check = (lesson: string) => {
  const plan = lesson.slice(0, lesson.length - extname(lesson).length) + ".plan.md"
  if (!existsSync(plan)) return `- ${lesson}: no plan file (${plan})`
  const rubric = readFileSync(plan, "utf8").split(/^## /m).find((s) => s.startsWith("Rubric"))
  if (!rubric?.slice("Rubric".length).trim()) return `- ${lesson}: plan file has an empty \`## Rubric\` section`
}

const gaps = (lessons: string[]) => lessons.filter(isLesson).map(check).filter((p): p is string => !!p)

const workspaceGaps = (cwd: string) =>
  workspaces(cwd).flatMap((ws) => gaps(readdirSync(join(ws, "lessons")).map((n) => join(ws, "lessons", n))))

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
    const found = gaps(strings(event.input).map((p) => resolve(ctx.cwd, p)))
    if (found.length) return { additionalContext: `${FIX}\n${found.join("\n")}` }
  })

  pi.on("session_stop", (event: { stop_hook_active: boolean }, ctx: Ctx) => {
    if (event.stop_hook_active) return
    const found = workspaceGaps(ctx.cwd)
    if (found.length) return { decision: "block", reason: `${FIX}\n${found.join("\n")}` }
  })
}
