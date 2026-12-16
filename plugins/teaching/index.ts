// Companion Hook for OpenCode (see docs/adr/0001): guarantees the pedagogy
// Companion Skill loads whenever the upstream teach skill starts.
//   - Typed `@teach`: add pedagogy to the prompt's selected skills.
//   - Agent calls skill("teach"): append pedagogy's body to the tool result.
import { Plugin, Skill } from "@opencode/plugin"

const COMPANION = "pedagogy"
const isTeach = (id: unknown) => typeof id === "string" && /(^|:)teach$/.test(id)

export default Plugin.define({
  id: "rhys-workbench.teaching",
  async setup(ctx) {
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

    await ctx.tool.hook("execute.after", async (event) => {
      if (event.tool !== "skill" || event.status !== "completed") return
      if (!isTeach((event.input as { id?: unknown } | undefined)?.id)) return
      const skill = await companion()
      if (!skill) return
      const note =
        `\n\n<companion-skill id="${skill.id}" base="${skill.path.replace(/\/SKILL\.md$/, "")}">\n` +
        `teach skill active: apply ${skill.id} to all lesson content; teach owns workspace/format, ${skill.id} owns what goes inside.\n\n` +
        `${skill.content}\n</companion-skill>`
      const content = event.result.content
      event.result = {
        ...event.result,
        content:
          typeof content === "string" || content === undefined
            ? (content ?? "") + note
            : [...content, { type: "text", text: note }],
      }
    })
  },
})
