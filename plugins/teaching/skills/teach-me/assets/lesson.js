// teach-me component: quiz, written answers and the submit button.
// Copied into each workspace by scripts/lessons.mjs, which overwrites it on update: do not edit the copy.
//
// Multiple choice. data-answer is the 0-based index of the correct option; the first click locks it.
//   <div class="quiz" data-answer="2">
//     <p class="q">Question</p>
//     <button class="opt">Option</button> ...   (one per option)
//     <div class="fb">Feedback</div> ...        (one per option, same order)
//   </div>
// Written answer. The agent gives the feedback after submission.
//   <div class="written">
//     <p class="q">Prompt</p>
//     <textarea></textarea>
//   </div>
// Submit panel: goes into <div class="submit"></div>, or after the last question if there is none.
(() => {
  const text = (el) => (el?.textContent ?? "").replace(/\s+/g, " ").trim()
  const questions = [...document.querySelectorAll(".quiz, .written")]
  if (!questions.length) return

  let changed = () => {}

  const readers = questions.map((el) => {
    const question = text(el.querySelector(".q"))
    if (el.classList.contains("written")) {
      const area = el.querySelector("textarea")
      if (!area.getAttribute("aria-label")) area.setAttribute("aria-label", question)
      area.addEventListener("input", () => changed())
      return () => {
        const answer = area.value.trim()
        return { type: "written", question, answer, result: answer ? "answered" : "skipped" }
      }
    }
    const correct = Number(el.dataset.answer)
    const opts = [...el.querySelectorAll("button.opt")]
    const fbs = [...el.querySelectorAll(".fb")]
    let chosen = -1
    opts.forEach((btn, i) => {
      btn.type = "button"
      btn.addEventListener("click", () => {
        chosen = i
        opts.forEach((b) => (b.disabled = true))
        btn.classList.add(i === correct ? "right" : "wrong")
        opts[correct]?.classList.add("right")
        fbs[i]?.classList.add("show")
        if (i !== correct) fbs[correct]?.classList.add("show")
        changed()
      })
    })
    return () => ({
      type: "choice",
      question,
      options: opts.map(text),
      answer: chosen < 0 ? "" : text(opts[chosen]),
      correctAnswer: text(opts[correct]),
      result: chosen < 0 ? "skipped" : chosen === correct ? "right" : "wrong",
    })
  })

  const collect = () => {
    const answers = readers.map((read) => read())
    const choices = answers.filter((a) => a.type === "choice")
    return {
      lesson: decodeURIComponent(location.pathname.split("/").pop()),
      title: document.title,
      score: { right: choices.filter((a) => a.result === "right").length, total: choices.length },
      answers,
    }
  }

  const asText = ({ lesson, title, score, answers }) =>
    [
      `Lesson answers: ${title} (${lesson})`,
      `Multiple choice: ${score.right}/${score.total}`,
      ...answers.map((a, i) => {
        const lines = [`${i + 1}. ${a.question}`, `Result: ${a.result}`]
        if (a.answer) lines.push(`My answer: ${a.answer}`)
        if (a.result === "wrong") lines.push(`Correct answer: ${a.correctAnswer}`)
        return lines.join("\n")
      }),
    ].join("\n\n")

  // --- Submit panel ---
  const panel = document.querySelector("div.submit") ?? document.createElement("div")
  if (!panel.isConnected) questions.at(-1).after(panel)
  panel.classList.add("submit")
  const banner = document.createElement("p")
  banner.className = "offline"
  banner.textContent = "Not connected: answers won't reach the agent automatically"
  banner.hidden = true
  const button = document.createElement("button")
  button.type = "button"
  button.className = "send"
  const status = document.createElement("p")
  status.className = "status"
  status.setAttribute("role", "status")
  const manual = document.createElement("textarea")
  manual.className = "manual"
  manual.readOnly = true
  manual.hidden = true
  manual.setAttribute("aria-label", "Your answers, ready to copy")
  panel.hidden = true // until the first check answers, so a working page never flashes the banner
  panel.replaceChildren(banner, button, status, manual)

  let connected = false
  let sent = false
  const render = () => {
    banner.hidden = connected
    button.textContent = connected ? "Submit" : "Copy answers"
    button.disabled = connected && sent
  }
  const setConnected = (value) => {
    if (value !== connected) {
      status.textContent = ""
      manual.hidden = true
    }
    connected = value
    panel.hidden = false
    render()
  }
  changed = () => {
    sent = false
    status.textContent = ""
    manual.hidden = true
    render()
  }

  const check = async () => {
    if (!location.protocol.startsWith("http")) return setConnected(false)
    try {
      const res = await fetch("/health", { cache: "no-store", signal: AbortSignal.timeout(3000) })
      setConnected(res.ok && (await res.json()).app === "teach-me")
    } catch {
      setConnected(false)
    }
  }

  const copy = async () => {
    const answers = asText(collect())
    try {
      await navigator.clipboard.writeText(answers)
      status.textContent = "Copied. Paste into chat."
    } catch {
      manual.value = answers
      manual.hidden = false
      manual.select()
      status.textContent = "Could not copy automatically. Copy the text below, then paste into chat."
    }
  }

  const submit = async () => {
    button.disabled = true
    status.textContent = "Sending…"
    // Set before sending: an answer edited while the request runs must re-enable the button.
    sent = true
    try {
      const res = await fetch("/submissions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(collect()),
        signal: AbortSignal.timeout(10000),
      })
      if (!res.ok) throw new Error(`server answered ${res.status}`)
      if (sent) status.textContent = "Sent to agent"
      render()
    } catch (error) {
      console.error("teach-me submit failed:", error)
      sent = false
      setConnected(false)
      status.textContent = "Not sent. Use Copy answers instead."
    }
  }

  button.addEventListener("click", () => (connected ? submit() : copy()))
  // Reconnects, or notices a stopped server, when the learner comes back to the tab.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && !sent) check()
  })
  check()
})()
