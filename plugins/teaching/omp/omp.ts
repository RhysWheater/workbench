// Companion Hook for omp (see docs/adr/0001, 0003): guarantees the pedagogy
// Companion Skill loads whenever the upstream teach skill starts.
//   - `/skill:teach`: omp expands it into the prompt before before_agent_start,
//     so inject pedagogy's body as a hidden message there.
//   - Model reads skill://teach: add pedagogy as additionalContext.
import { readFileSync } from "node:fs"

const COMPANION = "pedagogy"
const INVOKED = /User invoked the "(?:[^"]*\/)?teach" skill/
const READ_TEACH = /^skill:\/\/(?:[^/]+\/)?teach(?:\/SKILL\.md)?$/

type Skill = { name: string; filePath: string; baseDir: string }
type Ctx = { skills: readonly Skill[] }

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
      `teach skill active: apply ${COMPANION} to all lesson content; teach owns workspace/format, ${COMPANION} owns what goes inside.\n` +
      `[Skill directory: ${skill.baseDir}]\n\n${content}`
    )
  }

  pi.on("before_agent_start", (event: { prompt: string }, ctx: Ctx) => {
    if (!INVOKED.test(event.prompt) || event.prompt.includes(`"${COMPANION}" skill`)) return
    const content = body(ctx)
    if (content) return { message: { customType: COMPANION, content, display: false } }
  })

  pi.on("tool_result", (event: { toolName: string; input: { path?: unknown }; isError: boolean }, ctx: Ctx) => {
    if (event.toolName !== "read" || event.isError || !READ_TEACH.test(String(event.input?.path ?? ""))) return
    const content = body(ctx)
    if (content) return { additionalContext: content }
  })
}
