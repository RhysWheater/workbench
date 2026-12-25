// Tests for teach-me's page component (skills/teach-me/assets/lesson.js) in a simulated page.
// fetch and the clipboard are fakes; tests/lessons.test.mjs covers the real server.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { JSDOM } from "jsdom"

const source = readFileSync(new URL("../skills/teach-me/assets/lesson.js", import.meta.url), "utf8")
const HTML = `<title>Demo</title>
<div class="quiz" data-answer="1"><p class="q">Q1</p><button class="opt">One</button><button class="opt">Two</button>
  <div class="fb">no</div><div class="fb">yes</div></div>
<div class="quiz" data-answer="0"><p class="q">Q2</p><button class="opt">Yes</button><button class="opt">No</button>
  <div class="fb">a</div><div class="fb">b</div></div>
<div class="written"><p class="q">Q3</p><textarea></textarea></div><nav></nav>`

const settle = () => new Promise((r) => setTimeout(r, 20))
const open = async ({ url = "http://localhost:41000/lessons/0001-a.html", up = true, clipboard = true, html = HTML } = {}) => {
  const { window } = new JSDOM(html, { url, runScripts: "outside-only" })
  const state = { up, posts: [], copied: [], status: 201 }
  window.console.error = () => {}
  window.fetch = async (path, options) => {
    if (!state.up) throw new Error("down")
    if (path === "/health") return { ok: true, json: async () => ({ app: "teach-me" }) }
    state.posts.push({ path, body: JSON.parse(options.body) })
    return { ok: state.status < 400, status: state.status }
  }
  Object.defineProperty(window.navigator, "clipboard", {
    value: { writeText: async (t) => { if (!clipboard) throw new Error("denied"); state.copied.push(t) } },
  })
  window.eval(source)
  await settle()
  const $ = (s) => window.document.querySelector(s)
  const type = (value) => {
    $(".written textarea").value = value
    $(".written textarea").dispatchEvent(new window.Event("input"))
  }
  const click = async (s) => { $(s).click(); await settle() }
  return { window, state, $, type, click }
}

test("connected: submit sends every answer once", async () => {
  const { state, $, type, click } = await open()
  assert.equal($(".offline").hidden, true)
  assert.equal($(".send").textContent, "Submit")
  await click(".quiz .opt") // wrong
  type(" words ")
  await click(".send")
  assert.equal($(".status").textContent, "Sent to agent")
  assert.equal($(".send").disabled, true)
  assert.equal(state.posts.length, 1)
  const { path, body } = state.posts[0]
  assert.equal(path, "/submissions")
  assert.equal(body.lesson, "0001-a.html")
  assert.deepEqual(body.score, { right: 0, total: 2 })
  assert.deepEqual(body.answers.map((a) => [a.answer, a.result]), [["One", "wrong"], ["", "skipped"], ["words", "answered"]])
  assert.equal(body.answers[0].correctAnswer, "Two")
})
test("quiz: first click locks it and shows feedback for the pick and the answer", async () => {
  const { window, click } = await open()
  await click(".quiz .opt")
  const quiz = window.document.querySelector(".quiz")
  assert.ok([...quiz.querySelectorAll(".opt")].every((b) => b.disabled))
  assert.deepEqual([...quiz.querySelectorAll(".opt")].map((b) => b.className), ["opt wrong", "opt right"])
  assert.equal(quiz.querySelectorAll(".fb.show").length, 2)
})
test("editing after a submit allows another", async () => {
  const { state, $, type, click } = await open()
  await click(".send")
  type("better")
  assert.equal($(".send").disabled, false)
  await click(".send")
  assert.equal(state.posts.length, 2)
})
test("server down on load: says so and copies instead", async () => {
  const { state, $, click } = await open({ up: false })
  assert.equal($(".offline").hidden, false)
  assert.equal($(".send").textContent, "Copy answers")
  await click(".quiz .opt")
  await click(".send")
  assert.equal($(".status").textContent, "Copied. Paste into chat.")
  assert.match(state.copied[0], /Multiple choice: 0\/2[\s\S]*Correct answer: Two[\s\S]*Result: skipped/)
})
test("opened as a file: falls back without calling the server", async () => {
  const { $ } = await open({ url: "file:///x/lessons/0001-a.html" })
  assert.equal($(".offline").hidden, false)
})
test("server dies or refuses at submit: not sent, falls back", async () => {
  for (const broken of [{ up: false }, { status: 500 }]) {
    const { state, $, click } = await open()
    Object.assign(state, broken)
    await click(".send")
    assert.match($(".status").textContent, /^Not sent/)
    assert.equal($(".offline").hidden, false)
    assert.equal($(".send").textContent, "Copy answers")
    assert.equal($(".send").disabled, false)
  }
})
test("clipboard refused: shows the text to copy by hand", async () => {
  const { $, click } = await open({ up: false, clipboard: false })
  await click(".send")
  assert.equal($(".manual").hidden, false)
  assert.match($(".manual").value, /Lesson answers: Demo/)
})
test("returning to the tab reconnects", async () => {
  const { window, state, $ } = await open({ up: false })
  state.up = true
  // jsdom reports the page as hidden by default.
  Object.defineProperty(window.document, "hidden", { value: false })
  window.document.dispatchEvent(new window.Event("visibilitychange"))
  await settle()
  assert.equal($(".offline").hidden, true)
  assert.equal($(".send").textContent, "Submit")
})
test("panel goes in div.submit if present; a page without questions gets none", async () => {
  const placed = await open({ html: HTML + '<div class="submit"></div>' })
  assert.equal(placed.window.document.querySelectorAll(".submit").length, 1)
  const none = await open({ html: "<p>Reference</p>" })
  assert.equal(none.$(".send"), null)
})
