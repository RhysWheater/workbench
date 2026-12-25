// Tests for teach-me's lesson server and Submission inbox (skills/teach-me/scripts/lessons.mjs),
// against a throwaway workspace. The CLI is run as a real process, as an agent would run it.
import assert from "node:assert/strict"
import { spawn, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { request } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, test } from "node:test"
import { fileURLToPath } from "node:url"
import { createLessonServer, installComponents, markDone, pending, saveSubmission } from "../skills/teach-me/scripts/lessons.mjs"

const script = fileURLToPath(new URL("../skills/teach-me/scripts/lessons.mjs", import.meta.url))
const roots = []
const children = []
after(() => {
  for (const c of children) c.kill()
  for (const r of roots) rmSync(r, { recursive: true, force: true })
})

const workspace = () => {
  const ws = realpathSync(mkdtempSync(join(tmpdir(), "teach-me-")))
  roots.push(ws)
  mkdirSync(join(ws, "lessons"))
  writeFileSync(join(ws, "MISSION.md"), "secret mission")
  writeFileSync(join(ws, "lessons", "0001-a.html"), "<h1>A</h1>")
  writeFileSync(join(ws, "lessons", "0001-a.plan.md"), "answer key")
  return ws
}
const body = { lesson: "0001-a.html", title: "A", score: { right: 1, total: 1 }, answers: [{ type: "written", answer: "x" }] }

// Raw request: fetch() would normalise `..` and forbid setting Host.
const call = (port, path, { method = "GET", headers = {}, data } = {}) =>
  new Promise((ok, fail) => {
    const req = request({ host: "127.0.0.1", port, path, method, headers }, (res) => {
      let text = ""
      res.on("data", (d) => (text += d))
      res.on("end", () => ok({ status: res.statusCode, type: res.headers["content-type"], text }))
    })
    req.on("error", fail)
    req.end(data)
  })
const withServer = async (ws, fn) => {
  const server = createLessonServer(ws)
  await new Promise((r) => server.listen(0, "127.0.0.1", r))
  try {
    await fn(server.address().port)
  } finally {
    server.close()
  }
}
const run = (args, env = {}) => {
  const child = spawn(process.execPath, [script, ...args], { env: { ...process.env, ...env } })
  children.push(child)
  let out = ""
  child.stdout.on("data", (d) => (out += d))
  child.stderr.on("data", (d) => (out += d))
  const exited = new Promise((r) => child.on("exit", (code) => r({ code, out })))
  const says = async (pattern) => {
    for (let i = 0; i < 100; i++) {
      const m = out.match(pattern)
      if (m) return m
      await new Promise((r) => setTimeout(r, 50))
    }
    assert.fail(`never printed ${pattern}: ${out}`)
  }
  return { child, exited, says }
}

test("serves lessons and assets with the right type", async () => {
  const ws = workspace()
  installComponents(ws)
  await withServer(ws, async (port) => {
    const page = await call(port, "/lessons/0001-a.html")
    assert.deepEqual([page.status, page.text], [200, "<h1>A</h1>"])
    assert.match((await call(port, "/assets/lesson.css")).type, /text\/css/)
    assert.equal((await call(port, "/lessons/missing.html")).status, 404)
    assert.equal((await call(port, "/lessons/")).status, 404)
  })
})

test("refuses files outside the served folders", async () => {
  const ws = workspace()
  const outside = workspace()
  symlinkSync(join(outside, "MISSION.md"), join(ws, "lessons", "link.html"))
  await withServer(ws, async (port) => {
    for (const path of [
      "/MISSION.md",
      "/lessons/../MISSION.md",
      "/lessons/%2e%2e/MISSION.md",
      "/lessons/..%2fMISSION.md",
      "/..%2f..%2f..%2fetc%2fpasswd",
      "/lessons/link.html",
      "/lessons/0001-a.plan.md",
      "/%E0%A4%A",
    ])
      assert.equal((await call(port, path)).status, 404, path)
  })
})

test("accepts a submission from its own page only", async () => {
  const ws = workspace()
  await withServer(ws, async (port) => {
    const post = (headers, data = JSON.stringify(body)) => call(port, "/submissions", { method: "POST", headers, data })
    const own = { origin: `http://localhost:${port}`, host: `localhost:${port}` }
    assert.equal((await post({ ...own, origin: "https://evil.example" })).status, 403)
    assert.equal((await post({ host: own.host })).status, 403)
    assert.equal((await call(port, "/health", { headers: { host: "evil.example" } })).status, 403)
    assert.equal(pending(ws).length, 0)
    assert.equal((await post(own)).status, 201)
    assert.equal(pending(ws)[0].data.answers[0].answer, "x")
    assert.equal((await post(own, "{not json")).status, 400)
    assert.equal((await post(own, JSON.stringify({ ...body, lesson: "../MISSION.md" }))).status, 400)
    assert.equal((await post(own, JSON.stringify({ ...body, answers: "x".repeat(1024 * 1024 + 1) }))).status, 400)
    assert.equal(pending(ws).length, 1)
  })
})

test("each attempt is its own file; done marks one handled and keeps it", () => {
  const ws = workspace()
  const first = saveSubmission(ws, body)
  const second = saveSubmission(ws, body)
  assert.notEqual(first, second)
  markDone(ws, first)
  assert.deepEqual(pending(ws).map((p) => p.path), [second])
  assert.equal(readdirSync(join(ws, "submissions")).length, 2)
  assert.throws(() => markDone(ws, "MISSION.md"), /is not in/)
})

test("an unreadable submission is reported, not skipped", () => {
  const ws = workspace()
  mkdirSync(join(ws, "submissions"))
  writeFileSync(join(ws, "submissions", "bad.json"), "{")
  assert.match(pending(ws)[0].error, /unreadable/)
})

test("components: updates its own files, keeps the workspace's", () => {
  const ws = workspace()
  assert.deepEqual(installComponents(ws), ["lesson.js", "lesson.css", "style.css"])
  assert.deepEqual(installComponents(ws), [])
  const css = join(ws, "assets", "style.css")
  const js = join(ws, "assets", "lesson.js")
  writeFileSync(css, "mine")
  writeFileSync(js, "// teach-me component: old version")
  assert.deepEqual(installComponents(ws), ["lesson.js"])
  assert.equal(readFileSync(css, "utf8"), "mine")
  writeFileSync(js, "someone else's")
  assert.throws(() => installComponents(ws), /not written by teach-me/)
  assert.equal(readFileSync(js, "utf8"), "someone else's")
})

test("components: an existing stylesheet of any name is respected", () => {
  const ws = workspace()
  mkdirSync(join(ws, "assets"))
  writeFileSync(join(ws, "assets", "course.css"), "")
  installComponents(ws)
  assert.equal(existsSync(join(ws, "assets", "style.css")), false)
})

test("cli: serve, submit, wait wakes, done", async () => {
  const ws = workspace()
  const server = run(["serve", ws])
  const [, port] = await server.says(/serving at http:\/\/localhost:(\d+)/)
  const again = await run(["serve", ws]).exited
  assert.equal(again.code, 0)
  assert.match(again.out, new RegExp(`already serving at http://localhost:${port}/`))

  const waiting = run(["wait", ws])
  await new Promise((r) => setTimeout(r, 300))
  assert.equal(waiting.child.exitCode, null)
  const headers = { origin: `http://localhost:${port}`, host: `localhost:${port}` }
  await call(port, "/submissions", { method: "POST", headers, data: JSON.stringify(body) })
  const woke = await waiting.exited
  assert.equal(woke.code, 0)
  assert.match(woke.out, /0001-a\.html/)

  // Left unhandled (session closed): the next wait returns at once.
  const { path } = pending(ws)[0]
  assert.equal(spawnSync(process.execPath, [script, "wait", ws], { timeout: 5000 }).status, 0)
  assert.equal(spawnSync(process.execPath, [script, "done", ws, path]).status, 0)
  assert.equal(pending(ws).length, 0)
})

test("cli: a port held by another program is skipped", async () => {
  const ws = workspace()
  const first = run(["serve", ws])
  const [, port] = await first.says(/serving at http:\/\/localhost:(\d+)/)
  first.child.kill()
  await first.exited
  const other = createLessonServer(workspace())
  await new Promise((r) => other.listen(Number(port), "127.0.0.1", r))
  try {
    const [, next] = await run(["serve", ws]).says(/serving at http:\/\/localhost:(\d+)/)
    assert.notEqual(next, port)
  } finally {
    other.close()
  }
})

test("cli: stops when idle", async () => {
  const { code, out } = await run(["serve", workspace()], { TEACH_ME_IDLE_MS: "200" }).exited
  assert.equal(code, 0)
  assert.match(out, /idle limit reached/)
})

test("cli: bad usage and non-workspaces fail loudly", () => {
  const cli = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: "utf8" })
  assert.equal(cli("nope").status, 1)
  assert.match(cli("nope").stderr, /usage/)
  const plain = workspace()
  rmSync(join(plain, "MISSION.md"))
  assert.match(cli("serve", plain).stderr, /no MISSION\.md/)
})
