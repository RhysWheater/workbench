// Companion Hook for OpenCode (see docs/adr/0001, 0004): guarantees the pedagogy
// Companion Skill loads whenever the teach-me skill starts, and keeps
// pedagogy's workflow enforced inside a teach workspace (mirrors hooks/*.mjs).
//   - Typed `@teach-me`: add pedagogy to the prompt's selected skills.
//   - Agent calls skill("teach-me"): append pedagogy's body to the tool result.
//   - First step of each turn in a teach workspace (see hooks/workspaces.mjs): add a workflow reminder.
//   - Tool call touching a lesson: append a note on a missing plan file, an empty `## Rubric`,
//     or a new workspace outside learn/<topic>/.
//   - Session about to go idle: send one synthetic message while a lesson modified
//     since the session began has a plan-file gap.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { dirname, extname, join, resolve } from "node:path"
import { Plugin, Skill } from "@opencode/plugin"

const COMPANION = "pedagogy"
const ONGOING =
  "teach-me workspace active. For any lesson you write or change this turn: teaching:pedagogy loaded, all 7 workflow steps run, plan file (<lesson>.plan.md) filled. Short lessons, full process."
const FIX =
  'Run the missing pedagogy workflow steps (teaching:pedagogy SKILL.md, "Plan file" and step 7), then fill the plan file:'
const isTeach = (id: unknown) => typeof id === "string" && /(^|:)teach-me$/.test(id)

const isDir = (p: string) => existsSync(p) && statSync(p).isDirectory()
const isFile = (p: string) => existsSync(p) && statSync(p).isFile()

// Teach workspaces a session in dir can use; mirrors hooks/workspaces.mjs, which explains the limits.
const children = (d: string) => (isDir(d) ? readdirSync(d).map((n) => join(d, n)) : [])
const workspaces = (dir: string) => {
  const found = [dir, ...children(dir), ...children(join(dir, "learn"))]
  let d = dir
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
const workspaceGaps = (dir: string, since: number) =>
  workspaces(dir).flatMap((ws) =>
    gaps(children(join(ws, "lessons")).filter((f) => isFile(f) && statSync(f).mtimeMs >= since)),
  )

// Every string in a tool input (filePath, path, ...), so no tool's key name is assumed.
const strings = (v: unknown): string[] =>
  typeof v === "string"
    ? [v]
    : Array.isArray(v)
      ? v.flatMap(strings)
      : v && typeof v === "object"
        ? Object.values(v).flatMap(strings)
        : []

type Result = { content?: unknown }
const append = <R extends Result>(result: R, note: string): R => {
  const content = result.content
  return {
    ...result,
    content:
      typeof content === "string" || content === undefined
        ? ((content as string | undefined) ?? "") + note
        : [...(content as unknown[]), { type: "text", text: note }],
  }
}

export default Plugin.define({
  id: "rhys-workbench.teaching",
  async setup(ctx) {
    const dir = ctx.location.directory
    let warned = false
    const companion = async () => {
      const { data } = await ctx.skill.list()
      const skill = data.find((s) => s.id === COMPANION)
      if (!skill && !warned) {
        warned = true
        console.warn(`[teaching] '${COMPANION}' skill not installed; run scripts/install.sh teaching`)
      }
      return skill
    }

    await ctx.session.hook("prompt", async (event) => {
      const skills = event.prompt.skills ?? []
      if (!skills.some((s) => isTeach(s.id)) || skills.some((s) => s.id === COMPANION)) return
      const skill = await companion()
      if (!skill) return
      event.prompt.skills = [...skills, { id: Skill.ID.make(skill.id) }]
    })

    // Sessions already sent the idle gap message since their last new input (guard against a loop).
    const nudged = new Set<string>()
    // When each session was first seen; one first seen while going idle began no earlier than this plugin.
    const loaded = Date.now()
    const began = new Map<string, number>()

    await ctx.session.hook("experimental.step", (event) => {
      if (!event.first) return
      nudged.delete(event.sessionID)
      if (!began.has(event.sessionID)) began.set(event.sessionID, Date.now())
      if (workspaces(dir).length) event.messages.push({ text: ONGOING })
    })

    await ctx.session.hook("experimental.idle", async (event) => {
      if (nudged.has(event.sessionID)) return
      const found = workspaceGaps(dir, began.get(event.sessionID) ?? loaded)
      if (!found.length) return
      nudged.add(event.sessionID)
      await ctx.session.synthetic({ sessionID: event.sessionID, text: `${FIX}\n${found.join("\n")}` })
    })

    await ctx.tool.hook("execute.after", async (event) => {
      if (event.status !== "completed") return
      if (event.tool === "skill") {
        if (!isTeach((event.input as { id?: unknown } | undefined)?.id)) return
        const skill = await companion()
        if (!skill) return
        event.result = append(
          event.result,
          `\n\n<companion-skill id="${skill.id}" base="${skill.path.replace(/\/SKILL\.md$/, "")}">\n` +
            `teach-me skill active: apply ${skill.id} to all lesson content; teach-me owns workspace/format, ${skill.id} owns what goes inside.\n\n` +
            `${skill.content}\n</companion-skill>`,
        )
        return
      }
      if (/^(read|grep|glob|list|ls)$/.test(event.tool)) return
      const found = problems(strings(event.input).map((p) => resolve(dir, p)))
      if (found) event.result = append(event.result, `\n\n${found}`)
    })
  },
})
