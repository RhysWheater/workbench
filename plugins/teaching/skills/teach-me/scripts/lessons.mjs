#!/usr/bin/env node
// Lesson server and Submission inbox for a teach-me workspace. Node built-ins only.
//
//   lessons.mjs serve <workspace>            Install components in assets/, then serve lessons
//                                            on localhost. Long-running: run in the background.
//   lessons.mjs wait <workspace>             Print unhandled Submissions and exit; if there are
//                                            none, wait for the next one first. Run in the background.
//   lessons.mjs done <workspace> <file>...   Mark Submissions handled.
//
// The page side of this contract is assets/lesson.js.
import { createHash } from "node:crypto"
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { basename, dirname, extname, join, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"

const APP = "teach-me"
const HOST = "127.0.0.1"
const IDLE_MS = Number(process.env.TEACH_ME_IDLE_MS ?? 8 * 60 * 60 * 1000)
const POLL_MS = 1000
const MAX_BODY = 1024 * 1024
const PORT_TRIES = 20
// Only these folders are served: the workspace may be the root of a repo with secrets in it.
const SERVED = ["lessons", "assets", "reference"]
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".mp3": "audio/mpeg",
  ".mp4": "video/mp4",
  ".pdf": "application/pdf",
}

const COMPONENTS = fileURLToPath(new URL("../assets/", import.meta.url))
const MARKER = "teach-me component"

// --- Components ---------------------------------------------------------------

/** Copies the shipped components into the workspace; returns the names written. */
export function installComponents(ws) {
  const assets = join(ws, "assets")
  mkdirSync(assets, { recursive: true })
  const written = []
  const hasStylesheet = readdirSync(assets).some((n) => n.endsWith(".css") && n !== "lesson.css")
  for (const name of ["lesson.js", "lesson.css"]) {
    const from = join(COMPONENTS, name)
    const to = join(assets, name)
    if (existsSync(to)) {
      const current = readFileSync(to, "utf8")
      if (!current.includes(MARKER)) throw new Error(`${to} was not written by teach-me; rename it, then retry`)
      if (current === readFileSync(from, "utf8")) continue
    }
    copyFileSync(from, to)
    written.push(name)
  }
  if (!hasStylesheet) {
    copyFileSync(join(COMPONENTS, "style.css"), join(assets, "style.css"))
    written.push("style.css")
  }
  return written
}

// --- Submissions --------------------------------------------------------------

const inbox = (ws) => join(ws, "submissions")

const writeJson = (path, value) => {
  const tmp = `${path}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n")
  renameSync(tmp, path) // atomic, so `wait` never reads half a file
}

/** Saves one Submission as its own file; an earlier attempt is never overwritten. */
export function saveSubmission(ws, body) {
  const { lesson, answers } = body ?? {}
  if (typeof lesson !== "string" || lesson !== basename(lesson) || !existsSync(join(ws, "lessons", lesson)))
    throw new Error("unknown lesson")
  if (!Array.isArray(answers)) throw new Error("answers must be a list")
  mkdirSync(inbox(ws), { recursive: true })
  const submittedAt = new Date().toISOString()
  const stem = `${basename(lesson, extname(lesson))}-${submittedAt.replace(/[:.]/g, "-")}`
  let path = join(inbox(ws), `${stem}.json`)
  for (let n = 2; existsSync(path); n++) path = join(inbox(ws), `${stem}-${n}.json`)
  writeJson(path, { handled: false, submittedAt, lesson, title: body.title, score: body.score, answers })
  return path
}

/** Unhandled Submissions, oldest first. An unreadable file is reported, not skipped. */
export function pending(ws) {
  if (!existsSync(inbox(ws))) return []
  const found = []
  for (const name of readdirSync(inbox(ws)).filter((n) => n.endsWith(".json"))) {
    const path = join(inbox(ws), name)
    try {
      const data = JSON.parse(readFileSync(path, "utf8"))
      if (data.handled !== true) found.push({ path, data })
    } catch (error) {
      found.push({ path, error: `unreadable: ${error.message}` })
    }
  }
  return found.sort((a, b) => String(a.data?.submittedAt).localeCompare(String(b.data?.submittedAt)))
}

export function markDone(ws, file) {
  const path = resolve(ws, file)
  if (dirname(path) !== inbox(ws)) throw new Error(`${file} is not in ${inbox(ws)}`)
  writeJson(path, { ...JSON.parse(readFileSync(path, "utf8")), handled: true })
}

// --- Server -------------------------------------------------------------------

/** The file for a URL path, or undefined if it is missing or outside the served folders. */
export function resolveFile(ws, pathname) {
  let path
  try {
    path = resolve(ws, "." + decodeURIComponent(pathname))
    if (statSync(path).isDirectory()) return
    path = realpathSync(path) // follow symlinks before checking the folder
  } catch {
    return // malformed or missing: the caller answers 404
  }
  if (path.endsWith(".plan.md")) return // plan files hold answer keys
  return SERVED.some((d) => existsSync(join(ws, d)) && path.startsWith(realpathSync(join(ws, d)) + sep)) ? path : undefined
}

const readBody = async (req) => {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY) throw new Error("submission too large")
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"))
}

export function createLessonServer(ws, onRequest = () => {}) {
  return createServer(async (req, res) => {
    const send = (status, body, type = TYPES[".json"]) => {
      res.writeHead(status, { "content-type": type, "cache-control": "no-store", "x-content-type-options": "nosniff" })
      res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body))
    }
    try {
      // Other websites open in the same browser can reach localhost. The Host check stops
      // DNS rebinding; the Origin check stops them from posting Submissions.
      const host = req.headers.host ?? ""
      if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) return send(403, { error: "bad host" })
      onRequest()
      const { pathname } = new URL(req.url, `http://${host}`)

      if (req.method === "POST" && pathname === "/submissions") {
        if (req.headers.origin !== `http://${host}`) return send(403, { error: "bad origin" })
        let path
        try {
          path = saveSubmission(ws, await readBody(req))
        } catch (error) {
          console.error(`submission rejected: ${error.message}`)
          return send(400, { error: error.message })
        }
        console.log(`submission saved: ${path}`)
        return send(201, { file: basename(path) })
      }
      if (req.method !== "GET" && req.method !== "HEAD") return send(405, { error: "method not allowed" })
      if (pathname === "/health") return send(200, { app: APP, workspace: ws })
      const file = resolveFile(ws, pathname)
      if (!file) return send(404, "Not found", "text/plain; charset=utf-8")
      return send(200, readFileSync(file), TYPES[extname(file).toLowerCase()] ?? "application/octet-stream")
    } catch (error) {
      console.error(`${req.method} ${req.url}: ${error.message}`)
      if (!res.headersSent) send(500, { error: error.message })
    }
  })
}

// Same workspace, same port: a lesson tab left open reconnects after a restart.
const basePort = (ws) => 41000 + (createHash("sha256").update(ws).digest().readUInt16BE(0) % 8000)

const listen = (server, port) =>
  new Promise((ok, fail) => {
    server.once("error", fail)
    server.listen(port, HOST, () => {
      server.off("error", fail)
      ok()
    })
  })

const isOurs = async (ws, port) => {
  try {
    const res = await fetch(`http://${HOST}:${port}/health`, { signal: AbortSignal.timeout(1000) })
    const body = await res.json()
    return body.app === APP && body.workspace === ws
  } catch {
    return false // some other program holds the port: the caller tries the next one
  }
}

async function serve(ws) {
  const written = installComponents(ws)
  if (written.length) console.log(`installed in assets/: ${written.join(", ")}`)
  let last = Date.now()
  const server = createLessonServer(ws, () => (last = Date.now()))
  const first = basePort(ws)
  for (let port = first; port < first + PORT_TRIES; port++) {
    try {
      await listen(server, port)
    } catch (error) {
      if (error.code !== "EADDRINUSE") throw error
      if (await isOurs(ws, port)) return console.log(`already serving at http://localhost:${port}/lessons/<file>`)
      continue
    }
    console.log(`serving at http://localhost:${port}/lessons/<file>`)
    setInterval(() => {
      if (Date.now() - last < IDLE_MS) return
      console.log("idle limit reached, stopping")
      process.exit(0)
    }, Math.min(IDLE_MS, 60_000))
    return
  }
  throw new Error(`no free port in ${first}-${first + PORT_TRIES - 1}`)
}

// --- CLI ----------------------------------------------------------------------

async function wait(ws) {
  let found
  while (!(found = pending(ws)).length) await new Promise((r) => setTimeout(r, POLL_MS))
  for (const { path, data, error } of found) console.log(`--- ${path}\n${error ?? JSON.stringify(data, null, 2)}`)
  console.log("--- Next: follow the Submissions section of the teach-me skill.")
}

async function main([command, dir, ...files]) {
  const usage = "usage: lessons.mjs serve|wait <workspace>  |  lessons.mjs done <workspace> <file>..."
  if (!["serve", "wait", "done"].includes(command) || !dir || (command === "done" && !files.length)) throw new Error(usage)
  const ws = realpathSync(dir)
  if (!existsSync(join(ws, "MISSION.md"))) throw new Error(`${ws} has no MISSION.md, so it is not a teaching workspace`)
  if (command === "serve") return serve(ws)
  if (command === "wait") return wait(ws)
  for (const file of files) {
    markDone(ws, file)
    console.log(`handled: ${file}`)
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url))
  main(process.argv.slice(2)).catch((error) => {
    console.error(`error: ${error.message}`)
    process.exit(1)
  })
