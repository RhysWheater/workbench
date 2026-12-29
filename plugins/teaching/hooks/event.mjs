// Imported by load-pedagogy.mjs and check-plan.mjs.
import { readFileSync } from "node:fs"

// The hook event from stdin. Exits 1 with a message when it is not a JSON object (CODING_STANDARDS GEN-1).
export const readEvent = () => {
  try {
    const event = JSON.parse(readFileSync(0, "utf8"))
    if (!event || typeof event !== "object" || Array.isArray(event)) throw new Error("not a JSON object")
    return event
  } catch (e) {
    console.error(`teaching plugin: cannot read the hook event, so this check did not run: ${e.message}`)
    process.exit(1)
  }
}
