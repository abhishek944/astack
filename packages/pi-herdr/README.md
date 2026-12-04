# pi-herdr

Herdr Core agent lifecycle tools and the bundled `herdr` coordination skill for Pi, together with the editable `model-routing-policy` skill that supplies subagent provider, model, thinking and Fast choices, and the usage fallback that switches to the policy's `default` rule when a model's plan usage is exhausted. Version 0.1.0 extracts the existing tools from pi-tasks without renaming them.

## Install and compatibility

Install this package together with the **compatible local pi-tasks working source** that provides the version-1 delegation bridge. Published `@abhishek944/pi-tasks@0.15.0` does **not** have that bridge and still registers the legacy Agent tools. The coordinated local source keeps version 0.15.0; the number alone does not establish compatibility.

```sh
pi install /path/to/compatible/pi-tasks
pi install git:github.com/abhishek944/pi-herdr
```

Replace the legacy pi-tasks source rather than loading both sources. Preserve unrelated package settings. Reload (`/reload`) or restart Pi after changing packages. If an Agent name is already registered, pi-herdr reports migration instructions and blocks Agent calls instead of overriding tools. A missing or incompatible bridge fails before AgentCreate launches a worker.

Requirements: a modern Pi host supporting nested tool calls, active Work/Todo tools, Herdr Core (`hc`), and updated pi-loop-monitor tools that support `hcTerminalId`, wait for the Core subscription-ready receipt, and expose structured `MonitorList` summaries. Every new worker receives Browser Use. Isolated mode needs the `browser-use` CLI on PATH and a Chrome, Chromium or Chrome for Testing binary for it to launch; both are external prerequisites, and AgentCreate fails closed instead of installing either. The verified combination is `browser-use` 1.0.9 with browser-harness 0.1.13 driving Playwright's Chrome for Testing 151.0.7922.34 on macOS; other versions are untested. Override with `PI_HERDR_BROWSER_USE_BIN` or `PI_HERDR_CHROME_PATH` only when a different local installation is required. Each task's browser-harness runtime directory lives under `PI_HERDR_BROWSER_HOME`, which defaults to `<user cache>/pi-herdr`, because browser-harness refuses a Unix socket path beyond 103 bytes; point it at another short absolute directory when that default is too long for your home path. Running mode needs no extra setup beyond a Browser Use MCP server configured for new Pi sessions; AgentCreate verifies the registration, not live browser connectivity. The Herdr app (`herdr-app`) is optional: only an explicitly presented worker (`present: true`) and `AgentFocus` use it, and the default Core-only lifecycle never calls it. Host Pi modules are peers, not bundled runtime copies. Local development requires those peers available in the dependency tree.

## Tools

| Tool | Purpose |
| --- | --- |
| `AgentCreate` | Derive and create the canonical delegated-task directory, provision Browser Use access, launch interactive Pi through hc, verify native readiness, register monitoring, link/block its task, and return handles plus an unsent assignment. `browser: { mode: "isolated" }` is the default; `browser: { mode: "running" }` reuses the already configured Browser Use MCP server for the user's own browser. Returns `status: "ready"` or, after launch, `status: "partial"` with the same handles and an `AgentResume` next step; partial state retains `presentRequested`/`presentation` and marks an unfinished required tab in `missing`. Core-only by default; `present: true` adds a verified dedicated visible Task-ID-named app tab. |
| `AgentResume` | Finish startup for the same worker returned by a partial AgentCreate. Validates the timing descriptor and task directory, proves Core ownership through the parent and `pi.task`/`pi.session` labels, requires idle Pi, verifies/finishes a required `present: true` dedicated task-named tab, reuses the recorded browser resources and one ready Core subscription or replaces a non-ready one, and attaches timing/linkage. Never relaunches, provisions a second browser, dispatches a required visible worker as hidden, duplicates monitoring, bypasses prompts or fabricates timing. |
| `AgentList` | List Core terminals, including unrelated terminals. |
| `AgentStatus` | Inspect one returned Core terminal address. |
| `AgentOutput` | Read its screen/history (existing default 50 lines, maximum 200). |
| `AgentSend` | Send a prompt without force or waiting. |
| `AgentInterrupt` | Send Escape without closing the terminal. |
| `AgentClose` | Stop the owned worker, clean its isolated browser resources and release its reservation before removing the Core record. If cleanup fails, the terminal and monitor handles remain available for retry. A partial worker whose monitor was never created can be closed with only `terminalId`. Running-mode browsers and the user's relay are never changed. |
| `AgentFocus` | Show an existing Core agent through the Herdr app. A terminal that owns a pane, or another machine's terminal, gets normal `agent.focus`; a pane-less sub-agent opens its own `terminal.peek` screen overlay over the current tab without navigating to its parent. This assumes `hc` and the running app target the same Core; it does not perform Pet Town's `verified_world` cross-Core anchor. Reports `focused: false` with a reason when no app is available or the agent cannot be shown. |

For an existing `owner: delegate` task, `AgentCreate` derives and creates the canonical task directory. Root sessions omit `parentTaskDir`; a delegated worker passes the exact `parentTaskDir` from its assignment:

```typescript
AgentCreate({
  workId: "W1", taskId: "T2",
  // parentTaskDir: "<exact parentTaskDir from your assignment>", // delegated workers only
  // present: true, // optional: adopt the worker into its own visible task-named app tab
  // browser: { mode: "running" }, // optional; omit or use { mode: "isolated" } for a task-owned browser
  assignment: "Review the approved change without editing files.",
  provider: "<selected-provider>", model: "<selected-model>", thinking: "high",
  onSignal: "Inspect the actual worker output and import its measured timing."
})
```

A root caller gets `var/<host-sessionId>/<workId>/<taskId>/`. A delegated caller gets `<parentTaskDir>/<host-sessionId>/<workId>/<taskId>/`. Do not shell-read the session ID or pre-create either directory; the tool returns the resolved `taskDir` after creating it. Direct `hc` CLI launches still prepare their canonical directories manually.

An uncertain launch retains its browser resources for inspection.

These are coordination controls, not an OS sandbox: `parentTaskDir` is an assignment policy, not enforcement against arbitrary process writes. Pathname symlink checks are not race-proof confinement. `parentTaskDir` is checked for its shape and containment, but is not independently proven equal to the original assignment ancestry. Do not treat these controls as a security boundary against an untrusted agent.

### Browser access

Every worker receives Browser Use through codemode. The input is `browser?: { mode: "isolated", foreground?: boolean } | { mode: "running" }`; there is no off mode and no `browserId` or `tabId` input. Interview workflows request `foreground: true` for a visible task-owned browser; this is separate from Herdr tab presentation and human decision pages. On macOS, after worker startup, AgentCreate activates that exact browser process and waits until it is active, unhidden and has an on-screen window before returning ready. A failed activation retains the same worker and browser as a partial startup for AgentResume; the foreground request is saved for that resume. Activation runs only during create/resume, never as a background focus keeper.

- Omitted or `{ mode: "isolated" }`: AgentCreate verifies both prerequisites and resolves a browser binary before launching, then creates a task-owned profile, harness home, harness tmp directory and generated Pi extension under `<taskDir>/browser/` plus a short per-task browser-harness runtime directory under `PI_HERDR_BROWSER_HOME`. It starts a headless Chrome/Chromium/Chrome for Testing instance by default (or a visible foreground instance with `foreground: true`) on `--remote-debugging-port=0` with that private profile, reads the DevTools endpoint the process writes into `DevToolsActivePort`, and verifies the endpoint answers with the same browser websocket before continuing. It then registers a task-specific Browser Use MCP server (`isolated_agent_<taskId>`, `browser-use --cli-mcp`) whose environment points at that exact endpoint (`BU_CDP_WS`), task-owned harness state (`BH_HOME`, `BH_RUNTIME_DIR`, `BH_TMP_DIR`, `BU_NAME`) and no cloud credentials, and excludes any configured `browser`-named MCP server from that worker. An explicit CDP endpoint means Browser Use never falls back to the user's own Chrome, so the worker cannot reach the user's tabs, cookies or logins. The prepared assignment names the server. Isolated provisioning fails closed when a prerequisite is missing; it never installs a package, downloads a browser or changes global MCP configuration.
- `{ mode: "running" }`: AgentCreate checks that a Browser Use MCP server is configured for new Pi sessions and registered in this one, and gives the worker instructions to use it behind explicit live authorization. That browser is the user's own, so its tabs, cookies and logins are live user data. If none or several plausibly apply, or live access is not clearly authorized, the worker asks and stops. No browser, profile or runtime directory is created, and there is no silent fallback to isolated mode.

The isolated resource manifest records the mode, server name, browser and Browser Use binaries, the owned profile/harness/tmp/extension paths, the runtime directory, the DevTools endpoint and the browser process id and start time, plus terminal ownership. It never stores cookies, credentials or cloud keys. `AgentResume` reuses the recorded resources; `AgentClose` stops only the proven task-owned browser process group and removes only `<taskDir>/browser/` and that task's runtime directory. The user's browser, profile and tabs are never stopped or changed. Ownership is proven before any stop: the manifest must match its task directory, every owned path must resolve inside `<taskDir>/browser/`, the runtime directory must be the deterministic name for those ids and carry a matching `owner.json`, and a live browser must still be its own process-group leader whose command line names the recorded binary and `--user-data-dir`. Anything unprovable is refused rather than killed.

Creation returns `status: "ready"`, `taskDir`, `terminalId`, `monitorId`, `reportPath`, `presented`, `assignment`, and `assignmentSent: false`; `tabId` is included only when `present: true` adopted and verified a real app tab. MonitorCreate waits for the Core subscription-ready receipt before creation succeeds. Confirm MonitorList shows that readiness, then AgentSend the assignment. Keep that monitor for follow-ups. Signals, idle state and process exit are not proof of task completion: read output/files, verify results, import timing and only then close owned resources.

Completing a delegate task with its Core worker record still linked appends one advisory to the `TodoUpdate` result. pi-herdr emits it only after `hc get` proves the terminal is a child of this host with matching `pi.session` and `pi.task` labels, so nested delegation and unrelated terminals are never targeted. The parent decides whether a real follow-up dependency remains or whether to send `/close`, read `improvements.md`, import timing, then `AgentClose`; the advisory itself sends no command, changes no task status, and repeats only if the task is completed again. Recording a real follow-up as `blocked` with `dependentOn="another-agent"` is not a completion transition.

A failure after the worker terminal exists returns a successful tool result with `status: "partial"`, the `phase` that failed, `completed`/`missing` handles, `presentRequested`/`presentation`, the error, the prepared assignment and `next: AgentResume`. When `present: true` was requested but the dedicated tab was not verified, `missing` includes `presentation`; the next step includes `present: true`. It never relaunches or cleans up automatically. Pre-launch failures still throw because there is no worker to resume. Presentation is checked for an open app space before launch, so a missing app fails before a worker exists; an adoption failure after launch reports the live terminal for the caller to inspect or close.

`AgentResume({ workId, taskId, terminalId, taskDir, reportPath, present?, onSignal, onDone? })` resumes that exact worker. It validates the registered timing path through pi-tasks, requires the directory to end with the current session/work/task below the worker checkout's `var/`, and proves the Core terminal is a child of this host with matching `pi.task`/`pi.session` labels. A `present: true` requirement is preserved from the partial result or recovered from the worker's `herdr.space` launch label. When required, resume verifies and finishes that same worker's dedicated task-named tab before it can return ready; if the parent is not shown or the tab cannot be verified, it returns `partial` with `presentation` still missing and a concrete app dependency. It never dispatches a required visible worker as hidden. Recovery may persist validated browser ownership before checking readiness. A non-idle Pi is reported as `not_ready` and receives no input, monitor, or task-link attachment. It reuses a ready running monitor; a running monitor that never reported ready is stopped before exactly one replacement is created; more than one running subscription is an error. It then attaches delegate linkage/timing and reports `timing: "placeholder" | "measured"`. A placeholder stays unknown until the worker's own TaskTimeExport writes measured effort; resume never writes or calculates time. Post-validation failures return `partial` for another resume attempt, not a relaunch.

Use the bundled `herdr` skill for the complete authorization, model-routing, worker-local tracking and nested artifact contract. Mutation tools require tracked main-conversation work, never `/ask` or `/btw`; list/status/output retain their read-only behavior. Core-only workers need no app, space, tab or adoption label, so headless hosts can use the Agent tools; only requested presentation and focus touch the app. No legacy Herdr TUI fallback, HERDR_ENV requirement, worker registry or automatic recovery is added.

## Bundled skills

| Skill | Purpose |
| --- | --- |
| `herdr` | Authorization, delegation, Core/app lifecycle, monitoring and artifact contract for the Agent tools. |
| `model-routing-policy` | Default subagent provider, model, thinking level and Fast mode, kept as one editable JSON block inside a skill file, including the `default` rule the usage fallback switches to. |

`skills/model-routing-policy/SKILL.md` is the only copy of the routing defaults. Its policy is one `json` block (`rules` plus the `notes` that qualify them) inside the Markdown body; the frontmatter and prose stay as they are. `implement`, `agent-review`, `herdr`, `firstmate`, and the package-provided `grill-me` and `ui-ux-grill-me` skills read it by name before launching agents. Edit that skill — or Herdr's Routing panel, which edits the same block — to change the choices; explicit user choices still override it and the parent agent's model is unchanged. Nothing in the extension hard-codes those model names, so an edit takes effect after `/reload` or a restart without rebuilding. The Routing panel only writes the file: it never reloads or updates a running agent.

The policy was previously a standalone global skill managed by the shared skills repository. This package is now its source of truth. After the package loads, remove any old `~/.agents/skills/model-routing-policy/` copy so Pi does not discover both sources under the same name.

## Usage fallback

When a turn ends with a confirmed plan or workspace usage limit, the extension acts on that turn
itself, before Pi retries the request and before any queued message starts a run. It reads the rule
whose `when` is exactly `default`, switches the session to its model with `pi.setModel()`, applies
its thinking level, and lets the interrupted work resume on that model; a retry or a queued run
already uses the fallback, so the exhausted model is asked exactly once. Provider wording for a
transient throttle, an authentication failure, a context-window error, a cancellation, or a generic
billing problem never triggers it, and it never forces Fast mode. The switch overrides
responsibility-specific rules only for work already in progress; new subagents still follow those
rules.

Occasionally there is nothing safe to switch to: the `default` rule is missing or invalid, it names
the exhausted model, its model is not in the registry, or its credentials are absent. Then the
extension reports why and aborts the operation immediately. That stops Pi's own retry and the
settlement boundary, and therefore pi-tasks auto-continue, so no further request reaches the
exhausted model. Pi's abort path returns queued input to the editor in interactive mode; the
extension also records the reason and any queued text in a session entry so nothing is lost
silently. Both decisions happen on the failed turn, so extension load order and handler order do not
affect them.

Usage fallback needs no build-time model name: change the `default` rule in the skill (or through
the Routing panel) and the next exhaustion uses it after `/reload`.

## Ownership

- **pi-herdr:** Agent tools, Core/app lifecycle orchestration, and the bundled `herdr` and `model-routing-policy` skills.
- **pi-tasks:** Work/Todo records, timing, delegate metadata and task displays, including their UI CLI helpers.
- **pi-loop-monitor:** continuous supervision and wake delivery.
- **Core / Herdr app:** processes by Core / optional visible tabs and focus by the app. The default lifecycle is Core-only; presentation is an explicit per-worker opt-in.

The synchronous `pi-tasks:delegation-api` event request `{version: 1, respond(api)}` discovers task-owned assignment, timing, and link operations. Prepare creates the task directory under the checkout's real `var/` and registers an expected report path in the parent task; it does not write the worker's report. An unstarted registration is removed after a proven prelaunch failure. The worker exports its own report, and import checks parent assignment and worker identity under the checkout root. Existing parent-created placeholder reports remain supported. Attach records timing/link metadata and blocks the parent; detach clears the link. The bridge validates current-session ownership and active tracking tools, rejecting retained APIs after session replacement. There are no cross-install internal imports.

## Development and licenses

Run `npm run typecheck`, `npm run lint`, `npm run build`, and `npm pack --dry-run` for static verification. Generated `dist/`, the skill and license notices ship with the package. Live interactive end-to-end verification is user-owned.

Agent code is MIT, copyright (c) 2026 Abhishek Tatikella, extracted from pi-tasks. `model-routing-policy` is original package content under the same MIT license. The locally adapted Herdr-derived skill retains Apache-2.0 provenance. See [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md); the MIT code license does not relicense the skill.
