// Imported by load-pedagogy.mjs and check-plan.mjs. index.ts and omp/omp.ts mirror this search.
import { existsSync, readdirSync, statSync } from "node:fs"
import { dirname, join } from "node:path"

export const isFile = (path) => existsSync(path) && statSync(path).isFile()
const isDir = (path) => existsSync(path) && statSync(path).isDirectory()

// Paths of the visible entries in a folder, sorted; none if it is not a folder.
export const children = (dir) =>
  isDir(dir)
    ? readdirSync(dir)
        .filter((name) => !name.startsWith("."))
        .sort()
        .map((name) => join(dir, name))
    : []

// Places to look for workspaces: a folder the user may not list is skipped, so the search goes on.
const candidates = (dir) => {
  try {
    return children(dir)
  } catch (e) {
    if (e.code === "EACCES") return []
    throw e
  }
}

// Every teach workspace (a folder holding MISSION.md and lessons/) that a session in cwd can use:
//   - cwd, its direct subfolders and its learn/*/
//   - each folder above cwd, up to the repo root
//   - the repo root's learn/*/
// The search above cwd looks at learn/ only at the repo root, so one ~/learn does not
// make every folder under the home directory a teach session.
export const teachWorkspaces = (cwd) => {
  if (!cwd || !isDir(cwd)) return []
  const found = [cwd, ...candidates(cwd), ...candidates(join(cwd, "learn"))]
  let dir = cwd
  while (!existsSync(join(dir, ".git")) && dirname(dir) !== dir) found.push((dir = dirname(dir)))
  if (existsSync(join(dir, ".git"))) found.push(...candidates(join(dir, "learn")))
  return [...new Set(found)].filter((ws) => isFile(join(ws, "MISSION.md")) && isDir(join(ws, "lessons"))).sort()
}
