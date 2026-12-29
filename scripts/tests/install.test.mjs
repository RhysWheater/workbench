// Tests for scripts/install.sh and the installer it launches (install.mjs).
// Each test copies both into a throwaway fixture repo and runs install.sh as a child process.
// PATH holds only stub Harness commands, node, and what the launcher itself needs, and HOME is
// a temp directory, so no test reaches the network, the real home directory, or jq.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, dirname, join } from "node:path"
import { after, test } from "node:test"
import { fileURLToPath } from "node:url"

const scripts = join(dirname(fileURLToPath(import.meta.url)), "..")
const tmp = mkdtempSync(join(tmpdir(), "install-test-"))
after(() => rmSync(tmp, { recursive: true, force: true }))

const which = (cmd) => {
  const dir = process.env.PATH.split(delimiter).find((d) => existsSync(join(d, cmd)))
  assert.ok(dir, `these tests need '${cmd}'`)
  return join(dir, cmd)
}

// Logs its command line, then answers from STUB_REPLIES: { "<command line>": { stdout, stderr, status } }.
const STUB = `#!${process.execPath}
const fs = require("node:fs"), path = require("node:path")
const quote = (a) => (/^[^\\s"]+$/.test(a) ? a : JSON.stringify(a))
const line = [path.basename(process.argv[1]), ...process.argv.slice(2)].map(quote).join(" ")
const entry = { line, tty: require("node:tty").isatty(0), telemetry: process.env.DISABLE_TELEMETRY }
fs.appendFileSync(process.env.STUB_LOG, JSON.stringify(entry) + "\\n")
if (process.env.STUB_READS_STDIN) fs.readFileSync(0)
const reply = JSON.parse(process.env.STUB_REPLIES)[line] ?? {}
process.stdout.write(reply.stdout ?? "")
process.stderr.write(reply.stderr ?? "")
process.exitCode = reply.status ?? 0
`

const ALPHA_OPENCODE = "github:RhysWheater/workbench#main::path:plugins/alpha"
// What each Harness lists once alpha and beta are installed.
const REGISTERED = {
  "claude plugin list": { stdout: "alpha@rhys-workbench\nbeta@rhys-workbench\n" },
  "opencode plugin list": { stdout: `${ALPHA_OPENCODE}\n` },
  "omp plugin list": { stdout: "alpha-hook\n" },
}

let count = 0
// alpha has two skills, dependencies and Companion Hooks; beta has one skill and nothing else.
function fixture() {
  const root = join(tmp, String(count++))
  const repo = join(root, "repo")
  const put = (path, text) => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  for (const f of ["install.sh", "install.mjs"]) cpSync(join(scripts, f), join(repo, "scripts", f))
  for (const s of ["alpha/skills/a-one", "alpha/skills/a-two", "beta/skills/b-one"]) put(`repo/plugins/${s}/SKILL.md`, "")
  put("repo/plugins/alpha/package.json", "{}")
  put("repo/plugins/alpha/omp/package.json", "{}")
  put("repo/plugins/alpha/hooks/requires", "# not-a-command\n\nnode\n")
  put("repo/plugins/alpha/dependencies.json", JSON.stringify([{ repo: "up/some", skills: ["x", "y"] }, { repo: "up/all" }]))
  put("repo/.omp-plugin/marketplace.json", JSON.stringify({ plugins: [{ name: "alpha-hook", source: "./plugins/alpha/omp" }] }))
  for (const s of ["a-one", "a-two", "b-one"]) put(`home/.agents/skills/${s}/SKILL.md`, "")
  put("log", "")
  mkdirSync(join(root, "bin"))
  for (const c of ["bash", "dirname"]) symlinkSync(which(c), join(root, "bin", c))
  symlinkSync(process.execPath, join(root, "bin", "node"))
  const bin = (name, text = STUB) => {
    rmSync(join(root, "bin", name), { force: true })
    if (text === null) return
    put(`bin/${name}`, text)
    chmodSync(join(root, "bin", name), 0o755)
  }
  for (const c of ["claude", "opencode", "omp", "npx"]) bin(c)

  const run = (args, { replies = {}, readsStdin = false, terminal } = {}) => {
    const script = join(repo, "scripts", "install.sh")
    const env = {
      PATH: join(root, "bin"),
      HOME: join(root, "home"),
      SHELL: "/bin/sh",
      STUB_LOG: join(root, "log"),
      STUB_REPLIES: JSON.stringify({ ...REGISTERED, ...replies }),
      ...(readsStdin && { STUB_READS_STDIN: "1" }),
    }
    // `terminal` is what the user types: script(1) runs the installer on a pseudo-terminal.
    const [cmd, argv] = terminal === undefined ? [script, args] : [which("script"), ["-qec", [script, ...args].join(" "), "/dev/null"]]
    const r = spawnSync(cmd, argv, { env, cwd: root, input: terminal ?? "", encoding: "utf8", timeout: 30_000 })
    assert.ifError(r.error)
    const log = readFileSync(join(root, "log"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l))
    return { status: r.status, stdout: r.stdout, stderr: r.stderr, log, calls: log.map((e) => e.line) }
  }
  return { root, repo, put, bin, run }
}

const succeeds = (r, calls) => {
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(r.calls, calls)
}
const refuses = (r, message) => {
  assert.equal(r.status, 1)
  assert.match(r.stderr, message)
  assert.deepEqual(r.calls, [])
}

// --- Install ---

test("install: Claude Code gets the whole Plugin from the marketplace", () => {
  const r = fixture().run(["-a", "claude-code", "alpha", "beta"], {
    replies: { "claude plugin marketplace list": { stdout: "other\n" } },
  })
  succeeds(r, [
    "claude plugin marketplace list",
    "claude plugin marketplace add RhysWheater/workbench",
    "claude plugin install alpha@rhys-workbench",
    "claude plugin list",
    "claude plugin marketplace list",
    "claude plugin marketplace add RhysWheater/workbench",
    "claude plugin install beta@rhys-workbench",
    "claude plugin list",
  ])
  assert.match(r.stdout, /ok: claude-code: alpha plugin/)
})

test("install: a known marketplace is not added again", () => {
  const r = fixture().run(["-a", "claude-code", "beta"], {
    replies: { "claude plugin marketplace list": { stdout: "  rhys-workbench\n" } },
  })
  succeeds(r, ["claude plugin marketplace list", "claude plugin install beta@rhys-workbench", "claude plugin list"])
})

test("install: OpenCode gets skills and dependencies from the skills CLI, and the hook natively", () => {
  const r = fixture().run(["-a", "opencode", "alpha"])
  succeeds(r, [
    "npx -y skills add RhysWheater/workbench --skill a-one --skill a-two -g -a opencode -y",
    "npx -y skills add up/some --skill x --skill y -g -a opencode -y",
    "npx -y skills add up/all --skill * -g -a opencode -y",
    `opencode plugin add ${ALPHA_OPENCODE}`,
    "opencode plugin list",
  ])
  assert.match(r.stdout, /ok: skill a-one\n.*ok: skill a-two\n.*ok: opencode: alpha hook/)
})

test("install: omp gets skills as 'pi', and the hook from its marketplace", () => {
  const r = fixture().run(["-a", "omp", "alpha"])
  succeeds(r, [
    "npx -y skills add RhysWheater/workbench --skill a-one --skill a-two -g -a pi -y",
    "npx -y skills add up/some --skill x --skill y -g -a pi -y",
    "npx -y skills add up/all --skill * -g -a pi -y",
    "omp plugin marketplace list",
    "omp plugin marketplace add RhysWheater/workbench",
    "omp plugin install alpha-hook@rhys-workbench",
    "omp plugin list",
  ])
  assert.match(r.stdout, /ok: omp: alpha-hook/)
})

test("install: another Harness gets skills, and a warning that the hook is unavailable", () => {
  const r = fixture().run(["--agent", "codex", "alpha"])
  succeeds(r, [
    "npx -y skills add RhysWheater/workbench --skill a-one --skill a-two -g -a codex -y",
    "npx -y skills add up/some --skill x --skill y -g -a codex -y",
    "npx -y skills add up/all --skill * -g -a codex -y",
  ])
  assert.match(r.stderr, /warning: alpha's Companion Hook is unavailable on codex/)
})

test("install: several Harnesses share one skills CLI call, and a Plugin without a hook gets no hook commands", () => {
  const r = fixture().run(["-a", "opencode", "-a", "omp", "-a", "codex", "beta"])
  succeeds(r, ["npx -y skills add RhysWheater/workbench --skill b-one -g -a opencode -a pi -a codex -y"])
  assert.equal(r.stderr, "")
})

test("the skills CLI runs with telemetry off", () => {
  const r = fixture().run(["-a", "codex", "beta"])
  assert.deepEqual(r.log.map((e) => e.telemetry), ["1"])
})

// --- --project and --dev ---

test("--project: every Harness installs into the project, and nothing is verified", () => {
  const r = fixture().run(["--project", "-a", "claude-code", "-a", "opencode", "-a", "omp", "-a", "codex", "alpha"])
  succeeds(r, [
    "claude plugin marketplace list",
    "claude plugin marketplace add RhysWheater/workbench",
    "claude plugin install alpha@rhys-workbench --scope project",
    "npx -y skills add RhysWheater/workbench --skill a-one --skill a-two -a opencode -a pi -a codex -y",
    "npx -y skills add up/some --skill x --skill y -a opencode -a pi -a codex -y",
    "npx -y skills add up/all --skill * -a opencode -a pi -a codex -y",
    `opencode plugin add ${ALPHA_OPENCODE}`,
    "omp plugin marketplace list",
    "omp plugin marketplace add RhysWheater/workbench",
    "omp plugin install alpha-hook@rhys-workbench --scope project",
  ])
  assert.match(r.stdout, /the OpenCode hook is always installed user-wide/)
})

test("--dev: skills and the omp hook come from the checkout; Claude Code and OpenCode get instructions", () => {
  const f = fixture()
  const r = f.run(["--dev", "-a", "claude-code", "-a", "opencode", "-a", "omp", "-a", "codex", "alpha"])
  succeeds(r, [
    `npx -y skills add ${f.repo} --skill a-one --skill a-two -g -a opencode -a pi -a codex -y`,
    "npx -y skills add up/some --skill x --skill y -g -a opencode -a pi -a codex -y",
    "npx -y skills add up/all --skill * -g -a opencode -a pi -a codex -y",
    `omp plugin link ${f.repo}/plugins/alpha/omp`,
  ])
  assert.ok(r.stdout.includes(`claude --plugin-dir ${f.repo}/plugins/alpha`))
  assert.ok(r.stdout.includes(`add "${f.repo}/plugins/alpha" to "plugins" in opencode.json`))
})

// --- --update ---

const LISTED = {
  "claude plugin list --json": {
    stdout: JSON.stringify([{ id: "alpha@rhys-workbench" }, { id: "x@elsewhere" }, {}, { id: "beta@rhys-workbench" }]),
  },
}

test("--update: each Harness updates what is installed", () => {
  const r = fixture().run(["--update", "-a", "claude-code", "-a", "opencode", "-a", "omp", "-a", "codex"], { replies: LISTED })
  succeeds(r, [
    "claude plugin marketplace update rhys-workbench",
    "claude plugin list --json",
    "claude plugin update alpha@rhys-workbench",
    "claude plugin update beta@rhys-workbench",
    "omp plugin marketplace update rhys-workbench",
    "omp plugin upgrade",
    "npx -y skills update -g -y",
  ])
  assert.match(r.stdout, /OpenCode plugins on #main update themselves\./)
})

test("--update --project: updates the project's installs", () => {
  const r = fixture().run(["--update", "--project", "-a", "claude-code", "-a", "omp"], { replies: LISTED })
  succeeds(r, [
    "claude plugin marketplace update rhys-workbench",
    "claude plugin list --json",
    "claude plugin update alpha@rhys-workbench --scope project",
    "claude plugin update beta@rhys-workbench --scope project",
    "omp plugin marketplace update rhys-workbench",
    "omp plugin upgrade --scope project",
    "npx -y skills update -p -y",
  ])
})

test("--update: with no Plugins installed there is nothing to update", () => {
  const r = fixture().run(["--update", "-a", "claude-code"], { replies: { "claude plugin list --json": { stdout: "[]" } } })
  succeeds(r, ["claude plugin marketplace update rhys-workbench", "claude plugin list --json"])
})

test("--update: an unreadable Plugin list is an error", () => {
  const r = fixture().run(["--update", "-a", "claude-code"], { replies: { "claude plugin list --json": { stdout: "oops" } } })
  assert.notEqual(r.status, 0)
  assert.match(r.stderr, /error/)
})

// --- --uninstall ---

test("--uninstall: removes Plugins, skills and hooks, and keeps dependencies", () => {
  const r = fixture().run(["--uninstall", "-a", "claude-code", "-a", "opencode", "-a", "omp", "-a", "codex", "alpha"])
  succeeds(r, [
    "claude plugin uninstall alpha@rhys-workbench",
    "npx -y skills remove a-one a-two -g -a opencode -a pi -a codex -y",
    `opencode plugin remove ${ALPHA_OPENCODE}`,
    "omp plugin uninstall alpha-hook@rhys-workbench",
  ])
})

test("--uninstall --project: removes from the project", () => {
  const r = fixture().run(["--uninstall", "--project", "-a", "claude-code", "-a", "omp", "alpha"])
  succeeds(r, [
    "claude plugin uninstall alpha@rhys-workbench --scope project",
    "npx -y skills remove a-one a-two -a pi -y",
    "omp plugin uninstall alpha-hook@rhys-workbench --scope project",
  ])
})

test("--uninstall: omp falls back to the bare hook name", () => {
  const r = fixture().run(["--uninstall", "-a", "omp", "alpha"], {
    replies: { "omp plugin uninstall alpha-hook@rhys-workbench": { status: 1 } },
  })
  succeeds(r, [
    "npx -y skills remove a-one a-two -g -a pi -y",
    "omp plugin uninstall alpha-hook@rhys-workbench",
    "omp plugin uninstall alpha-hook",
  ])
})

test("--uninstall: failed commands warn, the rest still run, and the exit code is non-zero", () => {
  const failed = { status: 3 }
  const r = fixture().run(["--uninstall", "-a", "claude-code", "-a", "opencode", "-a", "omp", "alpha", "beta"], {
    replies: {
      "claude plugin uninstall alpha@rhys-workbench": failed,
      "npx -y skills remove a-one a-two -g -a opencode -a pi -y": failed,
      [`opencode plugin remove ${ALPHA_OPENCODE}`]: failed,
      "omp plugin uninstall alpha-hook@rhys-workbench": { status: 3, stderr: "no such marketplace\n" },
      "omp plugin uninstall alpha-hook": failed,
    },
  })
  assert.equal(r.status, 1)
  assert.deepEqual(r.calls, [
    "claude plugin uninstall alpha@rhys-workbench",
    "npx -y skills remove a-one a-two -g -a opencode -a pi -y",
    `opencode plugin remove ${ALPHA_OPENCODE}`,
    "omp plugin uninstall alpha-hook@rhys-workbench",
    "omp plugin uninstall alpha-hook",
    "claude plugin uninstall beta@rhys-workbench",
    "npx -y skills remove b-one -g -a opencode -a pi -y",
  ])
  assert.equal(r.stderr.match(/warning: .*failed/g)?.length, 4)
  assert.match(r.stderr, /no such marketplace/)
  assert.match(r.stderr, /error: 4 uninstall command\(s\) failed/)
})

// --- Child commands that read stdin, and dependency refs ---

test("--update: every Plugin is updated when claude reads stdin", () => {
  const r = fixture().run(["--update", "-a", "claude-code"], { replies: LISTED, readsStdin: true })
  succeeds(r, [
    "claude plugin marketplace update rhys-workbench",
    "claude plugin list --json",
    "claude plugin update alpha@rhys-workbench",
    "claude plugin update beta@rhys-workbench",
  ])
})

test("install: every dependency is installed when the skills CLI reads stdin", () => {
  const r = fixture().run(["-a", "codex", "alpha"], { readsStdin: true })
  succeeds(r, [
    "npx -y skills add RhysWheater/workbench --skill a-one --skill a-two -g -a codex -y",
    "npx -y skills add up/some --skill x --skill y -g -a codex -y",
    "npx -y skills add up/all --skill * -g -a codex -y",
  ])
})

test("install: a dependency's ref is passed as repo#ref", () => {
  const f = fixture()
  f.put("repo/plugins/beta/dependencies.json", JSON.stringify([{ repo: "up/some", ref: "v1.2", skills: ["x"] }]))
  succeeds(f.run(["-a", "codex", "beta"]), [
    "npx -y skills add RhysWheater/workbench --skill b-one -g -a codex -y",
    "npx -y skills add up/some#v1.2 --skill x -g -a codex -y",
  ])
})

// --- Prompts ---

test("in a terminal: asks for Harnesses, pre-selecting detected ones, then Plugins; children keep the terminal", () => {
  const f = fixture()
  f.bin("omp", null)
  // Enter accepts claude-code (detected), n refuses opencode, Enter skips omp (not detected).
  const r = f.run([], { terminal: "\nn\n\nn\ny\n" })
  assert.equal(r.status, 0, r.stdout)
  for (const q of ["Install for claude-code? [Y/n]", "Install for opencode? [Y/n]", "Install for omp? [y/N]", "Install alpha? [y/N]", "Install beta? [y/N]"]) {
    assert.ok(r.stdout.includes(q), `${q} not in:\n${r.stdout}`)
  }
  assert.ok(r.calls.includes("claude plugin install beta@rhys-workbench"))
  assert.ok(!r.calls.some((c) => c.includes("alpha")))
  assert.ok(r.log.find((e) => e.line.startsWith("claude plugin install")).tty)
})

test("in a terminal: choosing nothing exits cleanly", () => {
  const none = fixture().run([], { terminal: "n\nn\nn\n" })
  assert.match(none.stdout, /No Harness selected\./)
  succeeds(none, [])
  const nothing = fixture().run(["-a", "codex"], { terminal: "\n\n" })
  assert.match(nothing.stdout, /Nothing selected\./)
  succeeds(nothing, [])
})

test("in a terminal: prompts stay visible when stdout is redirected", () => {
  const r = fixture().run(["-a", "codex", ">/dev/null"], { terminal: "\n\n" })
  assert.ok(r.stdout.includes("Install alpha? [y/N]"), r.stdout)
})

// --- Failure paths ---

test("no Harness given without a terminal", () => refuses(fixture().run(["beta"]), /error: no Harness given; pass -a <id>/))

test("no Plugin given without a terminal", () =>
  refuses(fixture().run(["-a", "codex"]), /error: no plugins named \(available: alpha beta\)/))

test("unknown option", () => refuses(fixture().run(["--nope"]), /error: unknown option: --nope/))

test("--agent without a value", () => refuses(fixture().run(["--agent"]), /--agent needs a value/))

test("hidden directories are not Plugins or skills", () => {
  const f = fixture()
  f.put("repo/plugins/.cache/file", "")
  f.put("repo/plugins/beta/skills/.cache/file", "")
  refuses(f.run(["-a", "codex"]), /\(available: alpha beta\)/)
  succeeds(f.run(["-a", "codex", "beta"]), ["npx -y skills add RhysWheater/workbench --skill b-one -g -a codex -y"])
})

test("unknown Plugin", () =>
  refuses(fixture().run(["-a", "codex", "beta", "gamma"]), /error: unknown plugin: gamma \(available: alpha beta\)/))

test("missing Harness command", () => {
  for (const [id, cmd] of [["claude-code", "claude"], ["opencode", "opencode"], ["omp", "omp"]]) {
    const f = fixture()
    f.bin(cmd, null)
    refuses(f.run(["-a", id, "beta"]), new RegExp(`error: ${cmd} not found but -a ${id} given`))
  }
})

test("a command missing from hooks/requires stops a Claude Code install, but not an uninstall", () => {
  const f = fixture()
  f.put("repo/plugins/alpha/hooks/requires", "# comment\n\nnode\nabsent-command\n")
  refuses(f.run(["-a", "claude-code", "alpha"]), /error: alpha needs 'absent-command', which is not installed/)
  succeeds(f.run(["--uninstall", "-a", "claude-code", "alpha"]), ["claude plugin uninstall alpha@rhys-workbench"])
})

test("a failed install command stops the run with its exit code", () => {
  const r = fixture().run(["-a", "claude-code", "alpha", "beta"], {
    replies: { "claude plugin install alpha@rhys-workbench": { status: 7 } },
  })
  assert.equal(r.status, 7)
  assert.equal(r.calls.at(-1), "claude plugin install alpha@rhys-workbench")
})

test("failed verification names each missing item", () => {
  const f = fixture()
  rmSync(join(f.root, "home/.agents/skills/a-two"), { recursive: true })
  const r = f.run(["-a", "claude-code", "-a", "opencode", "-a", "omp", "alpha"], {
    replies: { "claude plugin list": {}, "opencode plugin list": {}, "omp plugin list": {} },
  })
  assert.equal(r.status, 1)
  assert.match(r.stdout, /ok: skill a-one/)
  for (const item of ["claude-code: alpha plugin", "skill a-two", "opencode: alpha hook", "omp: alpha-hook"]) {
    assert.ok(r.stderr.includes(`MISSING: ${item}`), r.stderr)
  }
  assert.match(r.stderr, /error: 4 item\(s\) failed verification/)
})

// --- Launcher ---

test("missing node is an error on every Harness", () => {
  for (const id of ["claude-code", "codex"]) {
    const f = fixture()
    f.bin("node", null)
    refuses(f.run(["-a", id, "beta"]), /error: .*Node >= 22\.20/)
  }
})

test("node older than 22.20 is an error naming both versions", () => {
  for (const version of ["v22.19.0", "v20.99.1"]) {
    const f = fixture()
    f.bin("node", `#!/bin/sh\necho ${version}\n`)
    const r = f.run(["-a", "claude-code", "beta"])
    refuses(r, /error: .*>= 22\.20/)
    assert.ok(r.stderr.includes(version))
  }
})

test("node 22.20 and later majors run the installer with the same arguments and exit code", () => {
  for (const version of ["v22.20.0", "v23.0.0"]) {
    const f = fixture()
    f.bin("node", `#!/bin/sh\n[ "$1" = --version ] && { echo ${version}; exit; }\nshift\nprintf '<%s>' "$@"\nexit 5\n`)
    const r = f.run(["-a", "claude-code", "two words"])
    assert.equal(r.status, 5, r.stderr)
    assert.equal(r.stdout, "<-a><claude-code><two words>")
  }
})

test("--help prints the usage and runs nothing", () => {
  for (const flag of ["-h", "--help"]) {
    const r = fixture().run([flag])
    succeeds(r, [])
    for (const s of ["scripts/install.sh [options] [plugin...]", "-a, --agent <id>", "--project", "--dev", "--update", "--uninstall", "-h, --help"]) {
      assert.ok(r.stdout.includes(s), `${s} not in usage`)
    }
  }
})
