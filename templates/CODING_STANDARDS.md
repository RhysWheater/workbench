# Coding Standards

Judgement-call rules enforced by `/code-review` (Standards axis). Mechanical rules belong in linters/CI, not here.

## General

### GEN-1. Fail loudly: every failure reaches someone who can act on it

**Do:** When code cannot do its job (a missing dependency, a parse error, a failed call), surface it to whoever can fix it: raise, exit non-zero, or print a message that reaches the user or agent. Make "deliberately inactive" (nothing to do here) and "broken" (could not check) take visibly different paths.

**Don't:** Swallow errors (`|| true`, `2>/dev/null`, bare `except: pass`, an empty `catch`) or let a broken path exit the same way as a quiet success.

**Why:** A silent failure looks like success. The teaching plugin's hooks needed `jq`; without it they crashed on the first line, exited quietly, and the pedagogy reminder never fired for a whole session. Nobody could tell the hooks were off.

```js
// Good — a broken input is reported where someone can act on it
let event
try {
  event = JSON.parse(readFileSync(0, "utf8"))
} catch (e) {
  console.error(`plugin: cannot read the hook event, so this check did not run: ${e.message}`)
  process.exit(1)   // or 2 where the harness should block
}

// Bad — the harness sees a quiet no-op
try {
  event = JSON.parse(readFileSync(0, "utf8"))
} catch {
  process.exit(0)
}
```

**Hooks:** a hook's output is often hidden. Choose the channel the harness shows: model-visible context (`additionalContext`, stdout on `UserPromptSubmit`), a block reason, or stderr with a non-zero exit. Plain stderr with exit 0 may never be seen.

**Acceptable silence:** a branch that ran and correctly found nothing to do (wrong event, file out of scope).

### GEN-2. A new language needs a technical reason

**Do:** Write new code in a language the repo already uses. If a change adds another, state what the existing ones cannot reasonably do, in the PR or an ADR.

**Don't:** Add a language for convenience, familiarity, or to save a few lines.

**Why:** Each language adds a runtime to install, tooling to run in CI, and something every maintainer must know. The teaching plugin's lesson server was nearly written in Python to save 20-30 lines, in a plugin already tested on Node.

**Acceptable:** a language the platform requires (SQL, CSS, Terraform), or a library with no workable equivalent.

### GEN-3. Keep shell scripts simple

**Do:** Write a script as plain `.mjs`, not shell, when either is true:
- it is a hook that parses its event JSON
- it exceeds 100 lines (total lines in the file)

**Don't:** Parse JSON or Markdown in a shell hook with `jq`, `awk` or `sed`, or let a shell script grow past the limit because it started small.

**Why:** Shell has no data structures, needs an external command for each parsing job, and hides failures by default. The teaching plugin's hooks grew into bash that parsed JSON with `jq` and Markdown with `awk`, and compared file times through temp files. They also stopped working when `jq` was missing.

```bash
# Good: shell runs commands in sequence
npm ci
npx tsc
node --test tests/

# Bad: a shell hook parses its event JSON
file=$(jq -r '.tool_input.file_path // empty' <<<"$input")
```

```js
// Good: the same hook in .mjs
const { tool_input } = JSON.parse(readFileSync(0, "utf8"))
```

**Acceptable:** shell for running commands in sequence, or for a script that must work when `node` is missing, such as a dependency check.

---

## Hooks

### HOOK-1. Every deterministic hook script ships with tests

**Do:** Give every hook script (shell, or a TS/JS harness extension) a committed test that runs it on recorded event inputs and checks its output. Cover every branch:
- fires: the event it exists for gives the expected output
- stays silent: an unrelated event gives no output
- each guard: loop guards (`stop_hook_active`, once-per-session flags) and scope filters
- each failure path from GEN-1, such as a missing dependency or unreadable file

Run the tests from one committed command, and update them in the same change as the hook.

**Don't:** Ship a hook tested only by hand, only in a live session, or with throwaway commands that are not committed.

**Why:** Hooks fire in the background, so a broken hook looks the same as a hook with nothing to say. Only a test that feeds it known input shows the difference. A hook change without a matching test change fails review.

```js
// Good — committed, one case per branch, fails loudly on a mismatch
const run = (event) =>
  spawnSync("node", ["hooks/load-pedagogy.mjs"], { input: JSON.stringify(event), encoding: "utf8" }).stdout

test("typed /teach-me injects the reminder", () => {
  assert.match(run({ hook_event_name: "UserPromptSubmit", prompt: "/teach-me x" }), /Invoke the teaching:pedagogy skill/)
})
test("unrelated prompt is silent", () => {
  assert.equal(run({ hook_event_name: "UserPromptSubmit", prompt: "hi", cwd: "/tmp" }), "")
})
```

---

## Python

### PY-1. Signal failure with exceptions, not return values

**Do:** Raise an exception when an operation fails or encounters an error.

**Don't:** Return `None`, `False`, a status bool, or a tagged union (e.g. `Result[T, E]`) to indicate failure.

**Exceptions to this rule:**
- Boolean predicates (`is_valid()`, `has_permission()`, `exists()`) — these naturally return `bool`
- Lookup functions with a legitimate "not found" path (`dict.get()`, `next(..., default)`) — these may return `None` or a default
- The distinction: if the caller's happy path diverges based on the return value, that's fine. If a falsy/None return means "something went wrong", raise instead.

```python
# Good
def create_user(email: str) -> User:
    if not validate_email(email):
        raise ValueError(f"Invalid email: {email}")
    user = db.insert(User(email=email))
    return user

# Bad
def create_user(email: str) -> User | None:
    if not validate_email(email):
        return None
    ...

# Bad
def create_user(email: str) -> tuple[User | None, str | None]:
    if not validate_email(email):
        return None, "Invalid email"
    ...
```

---

### PY-2. Config values are mandatory unless explicitly stated otherwise

**Do:** Require all config values at startup. Raise a clear error immediately if a value is missing.

**Don't:** Use `.get(key, default)`, `or fallback`, `if config.get(...)`, or any other pattern that silently substitutes a default for a missing config value.

**Why:** Defensive code around missing config produces subtle, hard-to-diagnose runtime behaviour. A loud failure at startup is always preferable — the operator learns immediately what's missing rather than debugging unexpected defaults in production.

```python
# Good — fail fast at startup
import os

DATABASE_URL = os.environ["DATABASE_URL"]
API_KEY = os.environ["API_KEY"]

# Good — pydantic settings (fields without defaults are mandatory)
from pydantic_settings import BaseSettings

class Config(BaseSettings):
    database_url: str
    api_key: str
    worker_count: int

config = Config()  # raises ValidationError listing all missing fields

# Bad — silent defaults
DATABASE_URL = os.environ.get("DATABASE_URL", "sqlite:///local.db")
API_KEY = os.environ.get("API_KEY", "")

# Bad — conditional logic around missing config
api_key = config.get("api_key")
if api_key:
    client = Client(api_key=api_key)
else:
    client = None  # now every callsite needs to handle None
```

**When a default IS acceptable:** Only when the user/caller explicitly specifies that a config value is optional with a known default. Document it as such.

---

### PY-3. Extract helpers when a function has multiple distinct responsibilities

**Do:** Split a function into an orchestrator + private helpers when it handles multiple distinct concerns (e.g. validate, fetch, transform, persist) each with their own error handling.

**Don't:** Write monolithic functions where unrelated try/except blocks or distinct logical phases are interleaved.

**Structural signals to extract:**
- Multiple try/except blocks handling different concerns
- Distinct phases (setup → action → cleanup) each with non-trivial logic
- The function name describes a sequence ("create_and_publish", "fetch_then_transform")

**The orchestrator pattern:**
- The orchestrator is short: a sequence of named helper calls with control flow (conditionals, loops)
- The orchestrator owns the control flow — branching on results belongs here, not in helpers
- Each helper has a single responsibility
- Private helpers (`_prefixed`) are fine

```python
# Good — orchestrator with named steps and control flow
def publish_artifact(artifact: Artifact, config: Config) -> str:
    credentials = _assume_publish_role(config.role_arn)
    location = _upload_to_s3(artifact, credentials, config.bucket)
    if artifact.notify_subscribers:
        _post_notification(location, config.notify_url)
    return location

def _assume_publish_role(role_arn: str) -> Credentials:
    try:
        sts = boto3.client("sts")
        response = sts.assume_role(RoleArn=role_arn, RoleSessionName="publish")
        return Credentials.from_response(response)
    except ClientError as e:
        raise PublishError(f"Failed to assume role {role_arn}") from e

# Bad — everything in one function
def publish_artifact(artifact, config):
    try:
        sts = boto3.client("sts")
        response = sts.assume_role(...)
        creds = response["Credentials"]
    except ClientError as e:
        raise PublishError(...) from e
    try:
        s3 = boto3.client("s3", ...)
        s3.put_object(...)
    except ClientError as e:
        raise PublishError(...) from e
    try:
        requests.post(config.notify_url, ...)
    except RequestException as e:
        raise PublishError(...) from e
```

---

### PY-4. Encapsulate side-effects for testability

**Do:** When a function makes **multiple** side-effectful calls (API requests, DB writes, subprocess runs, file I/O), isolate each behind a dedicated helper. Tests then patch the helper directly.

**Don't:** Mix multiple side-effectful calls in one function such that tests require complex mock routing (conditionals inside `side_effect`, lambda dispatch, multi-service mock objects).

**This rule applies to:** Functions with 2+ distinct side-effectful operations. A function with a single side-effect is already easy to mock — no extraction needed purely for testability.

**Encapsulation depth:** Patching the helper is sufficient — you don't need DI purely for encapsulation. DI is still a valid pattern when appropriate (e.g. client reuse across callers, or when you prefer explicit dependencies), but it's not required to satisfy this rule.

```python
# Good — each side-effect isolated, tests patch helpers directly
def sync_user(user_id: str) -> None:
    profile = _fetch_profile(user_id)
    _write_to_db(profile)
    _notify_downstream(profile)

# Tests:
@patch("mymodule._notify_downstream")
@patch("mymodule._write_to_db")
@patch("mymodule._fetch_profile")
def test_sync_user(mock_fetch, mock_write, mock_notify):
    mock_fetch.return_value = Profile(name="Alice")
    sync_user("u123")
    mock_write.assert_called_once_with(Profile(name="Alice"))

# Bad — multiple side-effects in one function, tests need routing logic
def sync_user(user_id: str) -> None:
    resp = requests.get(f"/api/users/{user_id}")
    profile = resp.json()
    db.execute("INSERT INTO users ...", profile)
    requests.post("/events", json={"type": "user_synced", ...})

# Tests become:
@patch("requests.get")
@patch("requests.post")
@patch("mymodule.db")
def test_sync_user(mock_db, mock_post, mock_get):
    mock_get.return_value.json.return_value = {...}  # fragile chain
    ...
```

---

## AWS

### AWS-1. CloudWatch dimensions must add information

**Do:** Only add a dimension when it partitions the metric data in a way that isn't already implied by the deployment context.

**Don't:** Add dimensions that are constant for the entire AWS account or deployment unit — they add cardinality cost without providing queryable differentiation.

**Key case — environment dimension:**
- If each environment (dev, staging, prod) deploys to its own AWS account: **do not** add an environment dimension. The account boundary already separates the data.
- If multiple environments share an account: an environment dimension **is** appropriate because it provides necessary differentiation.

**Rule of thumb:** Before adding a dimension, ask: "Within this account, can this dimension have more than one value at the same time?" If no, omit it.

```python
# Good — environments in separate accounts, no environment dimension
cloudwatch.put_metric_data(
    Namespace="MyApp/Orders",
    MetricData=[{
        "MetricName": "OrdersPlaced",
        "Value": 1,
        "Dimensions": [
            {"Name": "Service", "Value": "checkout"},
        ],
    }],
)

# Bad — environment dimension is redundant when account = environment
cloudwatch.put_metric_data(
    Namespace="MyApp/Orders",
    MetricData=[{
        "MetricName": "OrdersPlaced",
        "Value": 1,
        "Dimensions": [
            {"Name": "Service", "Value": "checkout"},
            {"Name": "Environment", "Value": "prod"},  # redundant
        ],
    }],
)
```

---

