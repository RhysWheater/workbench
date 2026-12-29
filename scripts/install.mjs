// Installs this repo's Plugins on any Harness. Run it through scripts/install.sh, which checks
// the Node version first. See USAGE below and docs/adr/0003.
import { spawnSync } from "node:child_process"
import { accessSync, constants, existsSync, readdirSync, readFileSync, readSync, statSync, writeSync } from "node:fs"
import { homedir } from "node:os"
import { delimiter, dirname, join } from "node:path"
import { isatty } from "node:tty"
import { fileURLToPath } from "node:url"

const USAGE = `Install this repo's Plugins on any Harness (see docs/adr/0003).

Usage:
  scripts/install.sh [options] [plugin...]

Options:
  -a, --agent <id>   Target Harness (repeatable): claude-code, opencode, omp,
                     or any other skills CLI agent id (codex, cursor, ...).
                     Default: ask, with detected Harnesses pre-selected.
  --project          Install into the current project instead of user-wide.
  --dev              Install from this checkout instead of GitHub.
  --update           Update everything installed for the chosen Harnesses.
  --uninstall        Remove the named plugins (dependencies are kept).
  -h, --help         Show this help.

With no plugin names, asks which plugins to install.
Harness Adapters:
  claude-code  whole Plugin via the Claude marketplace (skills, hooks, deps)
  opencode     skills + deps via \`skills\` CLI; hook via \`opencode plugin add\`
  omp          skills + deps via \`skills\` CLI; hook via omp marketplace
  other        skills + deps via \`skills\` CLI; no hook (warning)
The skills CLI runs with DISABLE_TELEMETRY=1.`

const REPO = "RhysWheater/workbench"
const BRANCH = "main"
const MARKETPLACE = "rhys-workbench"
const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..")
const PLUGINS_DIR = join(REPO_ROOT, "plugins")
// Harnesses with their own Harness Adapter, and the command each one needs.
const HARNESS_COMMANDS = { "claude-code": "claude", opencode: "opencode", omp: "omp" }

// --- Output ------------------------------------------------------------------
const say = (message) => console.log(message)
const warn = (message) => console.error(`    warning: ${message}`)
function die(message, status = 1) {
  console.error(`error: ${message}`)
  process.exit(status)
}

// --- Child commands ----------------------------------------------------------
// Children share this process's stdin, so commands that prompt still work in a terminal.
function spawn(cmd, args, stdio) {
  const r = spawnSync(cmd, args, { stdio, encoding: "utf8", env: { ...process.env, DISABLE_TELEMETRY: "1" } })
  const problem = r.error?.message ?? (r.signal ? `killed by ${r.signal}` : r.status ? `exit ${r.status}` : null)
  return { ...r, problem: problem && `'${[cmd, ...args].join(" ")}' failed (${problem})` }
}

// Stops the installer, with the child's exit code, if a command the rest of the run needs failed.
function orDie(result) {
  if (result.problem) die(result.problem, result.status || 1)
  return result
}

const run = (cmd, ...args) => orDie(spawn(cmd, args, "inherit"))

const capture = (cmd, ...args) => spawn(cmd, args, ["inherit", "pipe", "inherit"])

function has(cmd) {
  return (process.env.PATH ?? "").split(delimiter).some((dir) => {
    const file = join(dir, cmd)
    try {
      accessSync(file, constants.X_OK)
      return statSync(file).isFile()
    } catch {
      return false // not in this directory
    }
  })
}

// --- Prompts -----------------------------------------------------------------
// Reads the terminal directly, one line per read. readline would buffer lines typed ahead,
// and those belong to the next prompt or child command. Asks on stderr, so a redirected stdout
// does not hide the question.
function confirm(question, byDefault) {
  writeSync(2, `${question} [${byDefault ? "Y/n" : "y/N"}] `)
  const buffer = Buffer.alloc(4096)
  const length = readSync(0, buffer)
  if (length === 0) die("input closed before an answer was given")
  const answer = buffer.toString("utf8", 0, length).trim()
  return answer ? /^y/i.test(answer) : byDefault
}

// --- Arguments and selection -------------------------------------------------
function parseArgs(argv) {
  const opts = { harnesses: [], plugins: [], project: false, dev: false, action: "install" }
  const rest = [...argv]
  while (rest.length) {
    const arg = rest.shift()
    if (arg === "-a" || arg === "--agent") opts.harnesses.push(rest.shift() || die("--agent needs a value"))
    else if (arg === "--project") opts.project = true
    else if (arg === "--dev") opts.dev = true
    else if (arg === "--update") opts.action = "update"
    else if (arg === "--uninstall") opts.action = "uninstall"
    else if (arg === "-h" || arg === "--help") {
      say(USAGE)
      process.exit(0)
    } else if (arg.startsWith("-")) die(`unknown option: ${arg}`)
    else opts.plugins.push(arg)
  }
  return opts
}

function chooseHarnesses(named) {
  if (named.length) return named
  if (!isatty(0)) die("no Harness given; pass -a <id> (e.g. -a opencode)")
  const chosen = Object.entries(HARNESS_COMMANDS)
    .filter(([id, cmd]) => confirm(`Install for ${id}?`, has(cmd)))
    .map(([id]) => id)
  if (!chosen.length) {
    say("No Harness selected.")
    process.exit(0)
  }
  return chosen
}

function subdirs(dir) {
  if (!existsSync(dir)) return []
  return readdirSync(dir).filter((name) => !name.startsWith(".") && statSync(join(dir, name)).isDirectory()).sort()
}

function choosePlugins(named) {
  const available = subdirs(PLUGINS_DIR)
  const listing = `(available: ${available.join(" ")})`
  if (named.length) {
    const unknown = named.find((p) => !available.includes(p))
    if (unknown !== undefined) die(`unknown plugin: ${unknown} ${listing}`)
    return named
  }
  if (!isatty(0)) die(`no plugins named ${listing}`)
  const chosen = available.filter((p) => confirm(`Install ${p}?`, false))
  if (!chosen.length) {
    say("Nothing selected.")
    process.exit(0)
  }
  return chosen
}

// --- Plugin contents ---------------------------------------------------------
function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"))
  } catch (e) {
    die(`cannot read ${file}: ${e.message}`)
  }
}

function describePlugin(name) {
  const dir = join(PLUGINS_DIR, name)
  const dependencies = join(dir, "dependencies.json")
  const catalog = join(REPO_ROOT, ".omp-plugin", "marketplace.json")
  const ompEntry = existsSync(catalog) && readJson(catalog).plugins.find((p) => p.source === `./plugins/${name}/omp`)
  return {
    name,
    dir,
    skills: subdirs(join(dir, "skills")),
    dependencies: existsSync(dependencies) ? readJson(dependencies) : [],
    opencodeHook: existsSync(join(dir, "package.json")) ? `github:${REPO}#${BRANCH}::path:plugins/${name}` : null,
    ompHook: ompEntry ? ompEntry.name : null,
  }
}

// Each plugin lists the commands its hooks and skill scripts need in hooks/requires.
// A missing one would switch those off at runtime, so refuse to install without it.
function checkRequires(name) {
  const file = join(PLUGINS_DIR, name, "hooks", "requires")
  if (!existsSync(file)) return
  for (const cmd of readFileSync(file, "utf8").split("\n")) {
    if (cmd && !cmd.startsWith("#") && !has(cmd)) die(`${name} needs '${cmd}', which is not installed`)
  }
}

// --- Actions -----------------------------------------------------------------
// `ctx` is the parsed options plus what main() derives from them.
const wants = (ctx, id) => ctx.harnesses.includes(id)
const skillsCli = (...args) => ["npx", "-y", "skills", ...args]

function update(ctx) {
  if (wants(ctx, "claude-code")) {
    say("==> claude-code")
    run("claude", "plugin", "marketplace", "update", MARKETPLACE)
    for (const id of installedClaudePlugins()) run("claude", "plugin", "update", id, ...ctx.nativeScope)
  }
  if (wants(ctx, "omp")) {
    say("==> omp")
    run("omp", "plugin", "marketplace", "update", MARKETPLACE)
    run("omp", "plugin", "upgrade", ...ctx.nativeScope)
  }
  if (ctx.skillAgents.length) {
    say("==> skills")
    run(...skillsCli("update", ctx.project ? "-p" : "-g", "-y"))
  }
  if (wants(ctx, "opencode")) say(`OpenCode plugins on #${BRANCH} update themselves.`)
}

function installedClaudePlugins() {
  const { stdout } = orDie(capture("claude", "plugin", "list", "--json"))
  try {
    return JSON.parse(stdout)
      .map((plugin) => plugin.id)
      .filter((id) => id?.endsWith(`@${MARKETPLACE}`))
  } catch (e) {
    die(`cannot read the output of 'claude plugin list --json': ${e.message}`)
  }
}

function ensureMarketplace(cmd) {
  const r = capture(cmd, "plugin", "marketplace", "list")
  if (r.problem) warn(r.problem)
  else if (r.stdout.includes(MARKETPLACE)) return
  run(cmd, "plugin", "marketplace", "add", REPO)
}

function install(ctx, plugin) {
  const { name, dir, skills, opencodeHook, ompHook } = plugin

  // Claude Code: whole Plugin natively.
  if (wants(ctx, "claude-code")) {
    if (ctx.dev) say(`    claude-code --dev: run 'claude --plugin-dir ${dir}' to test the local plugin`)
    else {
      ensureMarketplace("claude")
      run("claude", "plugin", "install", `${name}@${MARKETPLACE}`, ...ctx.nativeScope)
    }
  }

  // Everyone else: skills CLI for skills + dependencies.
  if (ctx.skillAgents.length) {
    const add = (source, names) =>
      run(...skillsCli("add", source, ...names.flatMap((s) => ["--skill", s]), ...ctx.skillsTarget, "-y"))
    if (skills.length) add(ctx.dev ? REPO_ROOT : REPO, skills)
    for (const dep of plugin.dependencies) {
      add(dep.ref ? `${dep.repo}#${dep.ref}` : dep.repo, dep.skills?.length ? dep.skills : ["*"])
    }
  }

  // Companion Hooks, natively per Harness.
  if (wants(ctx, "opencode") && opencodeHook) {
    if (ctx.dev) say(`    opencode --dev: add "${dir}" to "plugins" in opencode.json to test the local hook`)
    else {
      run("opencode", "plugin", "add", opencodeHook)
      if (ctx.project) say("    note: the OpenCode hook is always installed user-wide")
    }
  }
  if (wants(ctx, "omp") && ompHook) {
    if (ctx.dev) run("omp", "plugin", "link", join(dir, "omp"))
    else {
      ensureMarketplace("omp")
      run("omp", "plugin", "install", `${ompHook}@${MARKETPLACE}`, ...ctx.nativeScope)
    }
  }
}

// Returns how many uninstall commands failed; each failure is a warning, so the rest still run.
function uninstall(ctx, { name, skills, opencodeHook, ompHook }) {
  const problems = []
  const remove = (cmd, ...args) => problems.push(spawn(cmd, args, "inherit").problem)

  if (wants(ctx, "claude-code")) remove("claude", "plugin", "uninstall", `${name}@${MARKETPLACE}`, ...ctx.nativeScope)
  if (ctx.skillAgents.length && skills.length) remove(...skillsCli("remove", ...skills, ...ctx.skillsTarget, "-y"))
  if (wants(ctx, "opencode") && opencodeHook) remove("opencode", "plugin", "remove", opencodeHook)
  if (wants(ctx, "omp") && ompHook) problems.push(uninstallOmpHook(ctx, ompHook))

  const failed = problems.filter(Boolean)
  failed.forEach(warn)
  return failed.length
}

// omp may know the hook by its marketplace-qualified name or by its bare name.
function uninstallOmpHook(ctx, hook) {
  const qualified = spawn("omp", ["plugin", "uninstall", `${hook}@${MARKETPLACE}`, ...ctx.nativeScope], ["inherit", "inherit", "pipe"])
  if (!qualified.problem) return null
  const bare = spawn("omp", ["plugin", "uninstall", hook], "inherit")
  if (!bare.problem) return null
  process.stderr.write(qualified.stderr ?? "")
  return `${qualified.problem}, then ${bare.problem}`
}

function warnUnsupportedHooks(ctx, { name, opencodeHook, ompHook }) {
  if (!opencodeHook && !ompHook) return
  for (const id of ctx.harnesses.filter((h) => !Object.hasOwn(HARNESS_COMMANDS, h))) {
    warn(`${name}'s Companion Hook is unavailable on ${id}; its Companion Skill may not load reliably`)
  }
}

// Returns how many of the Plugin's skills and hooks did not register.
function verify(ctx, { name, skills, opencodeHook, ompHook }) {
  let missing = 0
  const check = (label, ok) => {
    if (ok) return say(`    ok: ${label}`)
    console.error(`    MISSING: ${label}`)
    missing++
  }
  const lists = (cmd, text) => {
    const r = capture(cmd, "plugin", "list")
    if (r.problem) warn(r.problem)
    return r.stdout?.includes(text)
  }
  if (wants(ctx, "claude-code")) check(`claude-code: ${name} plugin`, lists("claude", `${name}@${MARKETPLACE}`))
  if (ctx.skillAgents.length) {
    for (const s of skills) check(`skill ${s}`, existsSync(join(homedir(), ".agents", "skills", s, "SKILL.md")))
  }
  if (wants(ctx, "opencode") && opencodeHook) check(`opencode: ${name} hook`, lists("opencode", opencodeHook))
  if (wants(ctx, "omp") && ompHook) check(`omp: ${ompHook}`, lists("omp", ompHook))
  return missing
}

// --- Main --------------------------------------------------------------------
function main() {
  const opts = parseArgs(process.argv.slice(2))
  const harnesses = chooseHarnesses(opts.harnesses)
  for (const [id, cmd] of Object.entries(HARNESS_COMMANDS)) {
    if (harnesses.includes(id) && !has(cmd)) die(`${cmd} not found but -a ${id} given`)
  }
  // Harnesses whose skills go through the skills CLI. omp reads the Pi/universal ~/.agents/skills.
  const skillAgents = harnesses.filter((h) => h !== "claude-code").map((h) => (h === "omp" ? "pi" : h))
  const ctx = {
    ...opts,
    harnesses,
    skillAgents,
    skillsTarget: [...(opts.project ? [] : ["-g"]), ...skillAgents.flatMap((a) => ["-a", a])],
    nativeScope: opts.project ? ["--scope", "project"] : [],
  }
  if (ctx.action === "update") return update(ctx)

  const names = choosePlugins(opts.plugins)
  if (ctx.action === "install" && wants(ctx, "claude-code")) names.forEach(checkRequires)

  let failures = 0
  for (const plugin of names.map(describePlugin)) {
    say(`==> ${ctx.action} ${plugin.name}`)
    if (ctx.action === "uninstall") failures += uninstall(ctx, plugin)
    else install(ctx, plugin)
    warnUnsupportedHooks(ctx, plugin)
    if (ctx.action === "install" && !ctx.project && !ctx.dev) failures += verify(ctx, plugin)
  }
  if (failures) die(`${failures} ${ctx.action === "uninstall" ? "uninstall command(s) failed" : "item(s) failed verification"}`)
}

main()
