// Inject a reminder to load teaching:pedagogy whenever the `teach-me` skill starts,
// and keep the workflow in view on every later turn inside a teach workspace.
// PostToolUse(Skill): fires when teach-me loads via the Skill tool.
// UserPromptSubmit: fires when the user types /teach-me (or /<plugin>:teach-me), and on
//   any prompt whose cwd can reach a teach workspace (see workspaces.mjs).
// Silent (no tokens) for everything else.
import { readEvent } from "./event.mjs"
import { teachWorkspaces } from "./workspaces.mjs"

const START =
  "teach-me skill active. Invoke the teaching:pedagogy skill now (if not already loaded) and apply it to all lesson content; teach-me owns workspace/format, pedagogy owns what goes inside."
const ONGOING =
  "teach-me workspace active. For any lesson you write or change this turn: teaching:pedagogy loaded, all 7 workflow steps run, plan file (<lesson>.plan.md) filled. Short lessons, full process."

// The reminder this event calls for, or undefined.
const reminder = (event) => {
  switch (event.hook_event_name) {
    case "PostToolUse":
      return /(^|:)teach-me$/.test(event.tool_input?.skill) ? START : undefined
    case "UserPromptSubmit":
      if (/^\s*\/([A-Za-z0-9_-]+:)?teach-me(\s|$)/.test(event.prompt)) return START
      return teachWorkspaces(event.cwd).length ? ONGOING : undefined
  }
}

const event = readEvent()
const additionalContext = reminder(event)
if (additionalContext) {
  console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: event.hook_event_name, additionalContext } }))
}
