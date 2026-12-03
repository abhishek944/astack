# Changelog

## Unreleased

## 0.17.0 - 2026-12-03

- List a finished task under **Completed** instead of dropping it when it is closed. The Herdr Tasks pane never rendered `closed` records and matched **Completed** against the stored `completed` status alone, so a task completed and then closed disappeared from the view used to find finished work, and a Work whose tasks were all closed left no heading at all. **Completed** now lists `completed` and `closed` records, a closed row keeps a quiet `✓` and reports `Closed`, **All statuses** stays the live view, and **Cancelled** lists cancelled records again. Each header count is now the number of tasks its entry lists, and the header can read it: the content published `blockedUser`/`blockedAgent` while the header looked up `blocked-user`/`blocked-agent`, so every label fell back to a count-less name. An edited mod reaches panes when the app starts or the pane is reopened.
- Omit the blocked age instead of printing `age unknown` when a blocked record stores no `blockedAt`. Panel rows, task details, `/works` output, the read-only blocked-task audit and the Herdr Tasks mod now drop the age segment and keep the stored dependency label, while a record with a stored transition time still shows the same compact `18h` age. No historical timestamp is synthesized.
- Correct three lifecycle review findings. The blocked audit now also runs for `startup` and `/reload` starts, not only `resume`, while fresh forks remain isolated. Legacy tasks with no stored `revision` can use the human cancellation/reopen path (`revision ?? 0` is normalized at binding and application). Disabled or limit-exhausted progress now surfaces one explicit unresolved warning that names the active tasks and the actionable continuation (enable auto-continue, reload, then send a new main prompt; reload alone does not arm continuation, or drive the work in a new prompt); a record-only review lists the same active work, tells the agent not to continue it, and never claims completion. No user setting, live command wake, or outage state is overridden.
- Reconcile stale blockers instead of leaving them until the user asks. Every delivered task review now carries a read-only blocked-task audit with dependency class, blocked age, linked decision question, shared-question tasks and the recorded reason, and the same audit is delivered once after a session resume because reloads stop decision watchers and agent monitors. The audit asks the agent to confirm the dependency, return to active, retire an obsolete task through the human cancellation decision, or keep the block with a live question or monitor; it never changes a record itself. Record correctness is no longer budgeted progress: a pending completed/blocked transition still gets one record-only review when `autoContinue.enabled` is false or the continuation limit is reached, without continuing unfinished work or consuming the budget.
- Make blocked state visible and connected across pi-tasks and pi-decisions. Tasks now store optional `blockedAt` (legacy records omit the age, never zero) and `decisionQuestionId` for a user-decision blocker; `TodoUpdate` warns when several tasks wait on the same question. Panel and `/works` headers split blocked counts into `N on you` and `M on agents`, blocked rows show age, and the Herdr Tasks mod adds Blocked on you / Waiting on agents filters plus collapsed-row dependency and age. `TaskLifecycleDecision` accepts a cancellation `reason`, recorded with the human decision, so an obsolete task is retired truthfully instead of staying active or being marked complete. Guidance now treats a chat statement that no input is needed without updating the task record as a lifecycle defect.
- pi-decisions links questions to Pi tasks and supports a terminal withdrawal. `SubmitQuestion` accepts `taskIds`, rearm names the linked tasks, `WithdrawQuestion` (and `pi-decisions withdraw --state FILE --reason TEXT`) retires an unanswered page without pretending it was answered, stops local delivery, and prevents re-announcement; a hosted page cannot be unpublished but stops being awaited. `pi-decisions list` and the Decisions Herdr view report `withdrawn` as its own status. Answering or withdrawing a page requires reconciling every linked task in the same turn.
- Sync the installed Herdr Tasks mod with the package version instead of installing only missing files. A viewer left on an older snapshot contract rejects records it does not know, so a session whose tasks were completed and then closed showed only `Invalid task in the task snapshot.` and no rows; a differing `mods/pi-tasks` asset is now kept as a timestamped backup and replaced, an identical copy is never rewritten, the refreshed viewer replaces its pane so the new code loads, and `/works herdr-on` names the replaced files. The personal `mods/pi-tasks-pane-header` clone stays a manual refresh. Rebuild with `npm run build`; an already installed mod refreshes at the next `/works herdr-on` or automatic start.
- Remove the mandatory human approval gates for task goals and task closeout. A new task starts `active` with its visible goal and criteria, and work, timing, delegation, completion and closure need no goal confirmation or closeout approval. `TaskGoalReview` and `TaskCloseoutReview` are removed; stored goal confirmations, closeout attempts and `closed`/`cancelled` records remain readable and unchanged. Closing a verified completed task is an agent action, delegated `/close` is still requested and verified through `TaskWorkerClose` or `TaskCloseoutFinalize` (recorded in a new optional `workerClose` field), and `TaskLifecycleDecision` still requires an explicit human decision to cancel or reopen. Durable, the TUI and Herdr labels, README, docs, the pi-herdr cleanup advisory and the implement/close skills follow the same lifecycle. Rebuild with `npm run build`; a stale `dist/` keeps serving the approval gates.
- Start task timing automatically instead of requiring a routine `TodoUpdate working=true`. While the agent is actually executing, a task that is active, declares `owner: self`, has a confirmed current goal and no delegated timing is selected on its own: at run start, when a run resumes after a blocking prompt, and when a task becomes eligible during a run. With none or several candidates nothing is selected, so an explicit call still chooses among tasks; `working=false` pauses for the rest of that run and both explicit choices win. Draft goals, delegated tasks, blocked, completed, closed and cancelled tasks are never auto-selected, one local timer stays exclusive, and idle, prompt, abort and terminal pauses are unchanged. No record migration is needed and stored totals are untouched. Existing `working=true` calls remain valid.
- Remove the pre-lifecycle task behaviour entirely: one lifecycle now applies to every session. A task draft waits for human confirmation of its goal, `completed` waits for human closeout, `closed` and `cancelled` change only through an explicit human decision, and a retained task cannot be deleted. Delete the legacy turn-end reflection, the `lifecycleV2` snapshot flag and every dual-mode branch in the tools, system guidance, TUI panel, Herdr Tasks pane and pi-herdr worker authorization/closeout advisory, so transitions are reviewed only in the combined settlement review. Existing session task files are read as stored: no rewrite, synthesized goal, or fabricated approval. A record written before the lifecycle needs a goal and confirmation before further lifecycle action. Rebuild with `npm run build`; a stale `dist/` keeps serving the removed lifecycle.
- Stop auto-continuation when an interval repeats itself instead of repeating an unresolved obstacle. The extension fingerprints the continuable records it sends (task and work IDs, status, completion estimate, visible Final thoughts; measured time and hidden `taskInfo` are excluded) and compares them only when nothing outside task bookkeeping ran since the previous committed continuation, so evidence gathering, builds, browser calls, edits, monitors and decisions still continue without requiring a filler `TodoUpdate`. An orchestration wrapper such as `codemode` is credited only with the nested calls it ran, so a batch that only reads or writes bookkeeping is not progress, and work evidence accumulates across native retries and queued low-level runs inside one settlement interval. A fresh accepted main user run clears that memory with the count, and a delivered or dismissed command-monitor wake clears it so the post-wake round is compared against fresh evidence.
- Document the effective auto-continuation limit as a default of 10, a configured value up to the hard maximum of 50, and 50 when a configured value exceeds it; the reference previously described 50 as the default.
- Classify an obstacle by who can clear it, not by what failed. An obstacle only the user can clear, such as signing in or reconnecting a browser profile, granting access, supplying an identifier only they hold, or choosing between options, is now documented as a `user-decision` blocker for the decision workflow; a provider outage, unreachable service or internal tool defect stays active with its dependency reported. Updated the task tool guidance, tracking guidance, blocker reflection, continuation prompt, and docs.

- Fix the cleanup advisory cross-package result-data contract: pi-herdr consumes `cleanupTerminalId` exactly as emitted by pi-tasks, so a fresh completion of a linked delegate can append the advisory when Core ownership checks pass.
- Mark the first completion of a linked delegate task in the `TodoUpdate` result so pi-herdr can append a one-shot, ownership-checked cleanup advisory. The advisory asks for a decision only; it never sends a command, changes a task status, or targets an unowned worker.
- Track multiple outstanding command `onDone` waits per task and release each independently; any live or queued wait keeps that task suppressed, with no one-monitor limit.
- Exclude the exact task that launched a command `MonitorCreate` `onDone` wake from auto-continuation until that wake is delivered or dismissed, including while queued for idle. Match by tool-call identity captured at launch; exclude Core `hcTerminalId` subscriptions and preserve unrelated active tasks and worker signals. No task status is changed for the wait.
- Cap task auto-continuation at 50 extra runs per fresh accepted main user run by default and as a hard maximum, with visible final-request and stop reporting. Lower configured limits still apply; higher values clamp to 50. Only fresh user input resets the count; steering/follow-up input, extension starts, retries, and session-tree changes preserve it.
- Require an explicit `dependentOn` classification on every newly blocked task: `"user-decision"` for a user response, decision, or permission, or `"another-agent"` for another agent's output or review. Validate it in the desktop and Durable tools, clear it when leaving blocked, and keep legacy blocked records valid without inventing a value. Show `Dependent on` beside Final thoughts in `/works`, the native Tasks pane, tool listings, and copied Markdown. Automatic delegation uses `"another-agent"`, and tracking guidance no longer uses blocked status for external obstacles that fit neither category.
- Avoid rendering `Dependent on: null` in native task details for active, completed, cancelled, and legacy blocked tasks; the label appears only for a stored two-value dependency.

## 0.16.0 - 2026-11-14

- Make `finalThoughts` the only user-visible task text and keep `taskInfo` as hidden coordination metadata in the tools, the Durable document, saved records, markdown, the panel and the native Herdr view. A blocked task shows its blocked reason, a completed task states its verified result, and a status change clears an unsupplied thought so an old note cannot hide a new blocker.
- Add `pi-tasks.herdrPanel.enabled` to open or focus the native Herdr Tasks pane at each session start in a local Herdr Core TUI session, replacing this terminal's pane from an earlier session. A malformed value reports a diagnostic and stays off; automatic setup failures stay silent and commands still never rewrite settings.
- Route delegate links through the same presentation contract as `AgentFocus`: a pane owner gets normal focus, and a pane-less Core child opens its own screen overlay over the current tab instead of navigating to its parent.

## 0.15.1 - 2026-11-03

- Unify display controls under `/works`: bare opens the overlay, `compact-on|compact-off` controls the compact Pi display, and `herdr-on|herdr-off` controls only the current session/terminal's native mod pane. Remove `/works-panel`; keep auxiliary actions under `/works`. Hiding views never stops tracking.
- Move `AgentCreate`, `AgentList`, `AgentStatus`, `AgentOutput`, `AgentSend`, `AgentInterrupt`, `AgentClose` and `AgentFocus` to the separate pi-herdr package and serve its version-1 `pi-tasks:delegation-api` bridge for task-owned preparation, attachment and detachment. pi-tasks keeps records, timing, delegate links and display helpers.

- Store desktop tasks in one authoritative JSON document per Pi session ID; conversation tree navigation no longer restores or rolls back tasks. Read from disk for each operation, write atomically with private permissions, migrate legacy records once, and start new fork identities empty.
- Add `pi-tasks.panel.enabled` and `panel.mode` defaults plus `/works compact-on` and `compact-off` runtime overrides without disabling tracking.
- Ship a native read-only Herdr Tasks mod reading the same session document. `/works herdr-on` validates the session snapshot, installs missing bundled mod files without overwriting customizations, and opens beside the originating local terminal. Missing runtime bindings report restart/resume guidance instead of opening a broken pane.
- Underline the focused task title in the Herdr Tasks mod and treat a double-click as one activation instead of two.

## 0.15.0 - 2026-10-24

- Add `pi-tasks.openCommand` to choose the executable and fixed arguments used by Open and Open Session across panels, the dashboard, and command shortcuts. Keep Cursor as the default, append the target directory without a shell, and report invalid configuration visibly.
- Use editor-neutral opening feedback and document global/trusted-project configuration for other editors.

## 0.14.0 - 2026-10-23

- Add `TaskTimeExport` and `TaskTimeImport` to carry measured worker effort through assignment-specific JSON snapshots. AgentCreate prepares the shared report and export/import instructions without changing Herdr or pi-loop-monitor.
- Include imported effort in delegated task and Work time while leaving parent tasks blocked. Persist cumulative sources across reloads, replace repeated imports without double-counting, preserve unknown timing, and support nested delegation and follow-up exports.
- Validate report paths, parent/worker identities, paused task selections and bounded timing values. Keep measured durations extension-owned rather than accepting model estimates.

## 0.13.0 - 2026-10-23

- Add `blockedReason` to TodoCreate and TodoUpdate. Require a reason when creating a blocked task or entering blocked status, preserve it during other blocked edits, and clear it when leaving blocked. Restore older tasks without a reason and include reasons in lists and copied Markdown. AgentCreate supplies its automatic waiting reason.
- Replace inline `/works` details with a dedicated full task/work detail view opened by row click or confirmation. Show `Reason: ...` prominently for blocked tasks, support scrolling, and preserve separate delegate navigation. Escape returns to the task list without losing your place; Escape again closes the dashboard.

## 0.12.1 - 2026-10-23

- Automatically mark the parent delegated task blocked after AgentCreate successfully starts the worker and registers monitoring, preserving its completion estimate and delegate links. Clarify parent and worker task status guidance.

## 0.12.0 - 2026-10-23

- Add measured active task time using `TodoUpdate working=true|false`, timestamp-based accumulated intervals, and automatic pauses for task switches, idle periods, blocking user prompts, aborts, and task lifecycle changes. Saved totals follow the session branch and restore paused without counting offline time.
- Show compact, aligned Done and Time columns in the panel and `/works`, with a running marker and shared durations in lists, details, and copied Markdown. Keep task names readable with a 48-column compact minimum and a slim eight-column Time value.
- Sum task effort for Work time, including cancelled tasks, while preserving unknown historical and parent-delegate durations. Each delegated agent measures its own local tasks; remote timing is not aggregated into parent records.

## 0.11.1 - 2026-10-22

- Show live, colored task-state counts before Copy in floating, widget, and minimized panel headers; omit zero counts and preserve narrow-width controls.

## 0.11.0 - 2026-10-22

- Remove Work lifecycle status and its tool parameters, filter, and exported WorkStatus type. Tasks alone own status; automatic continuation checks active tasks across all Works on the current branch. Existing Work statuses are ignored during replay without rewriting history.
- Remove Work status labels/icons from terminal views and Markdown; retain task counts and derived progress. Empty Works and Works with only cancelled tasks show unknown progress and do not trigger continuation.
- New status-free Work events require an updated reader; older clients that require Work status cannot restore them correctly.

## 0.10.0 - 2026-10-21

- Activate the delegate's Herdr tab explicitly after pane focus so GUI clicks switch the visible tab, not just server focus state.

- Continue unfinished work after failed runs instead of disarming; only blocked, completed, and cancelled record states are settled, with children counted independently. Preserve explicit abort, settings, queue, tracking-tool and continuation-limit guards.

- Fix delegate and panel navigation mouse gestures: claim control presses before text selection and accept buttonless release clicks.
- Fix AgentSend argument forwarding for Herdr's prompt command and preserve delegate pane links during ordinary TodoUpdate detail edits.

- Replace the compact panel's session-ID title with an underlined Open session action beside Copy, opening the direct/nested agent artifact folder in Cursor with a command alternative; keep repository Open and width-safe controls.

- Add simple Herdr AgentCreate/List/Status/Output/Send/Interrupt/Close/Focus CLI wrappers using paneId directly, automatic task links and onSignal/onDone passthrough to existing pi-loop-monitor. Confirm monitoring before explicit AgentSend; no private agent lifecycle manager.
- Make linked delegate badges focus their panes and provide fullscreen clicks plus dashboard/command keyboard paths; keep ordinary task progress parent-owned.
- Underline Cursor Open actions and linked delegate badges; leave unlinked ownership informational and preserve clipping, scrolling, and progress columns.

## 0.9.3 - 2026-10-21

- Give work IDs, task IDs, and self/delegate ownership badges distinct theme-aware colors in compact panels, dashboard rows, and detail headings. Keep unassigned ownership muted and preserve text, progress columns, and Markdown exports.

## 0.9.2 - 2026-10-21

- Show `[taskId] [self/delegate] Task name` in compact panel and dashboard task labels using explicit ownership declarations in existing task details, with `[unassigned]` for missing or conflicting decisions.
- Replace the compact panel's Works title with the current Pi session ID from the session-context API, including minimized/widget modes, while preserving width-safe actions and overflow context.

- Coordinate every tracked Work through the global `implement` skill, preserving specialized skill permissions and side-conversation exceptions.
- Use full Pi session IDs and real Work/Task IDs for task-owned artifact paths, nesting delegated paths below the exact parent task directory. Record canonical paths in existing task details without migrating old artifacts or introducing shared cross-session state.
- Require an explicit self-versus-delegate decision and reason per task, with isolated ownership, ready inputs, and useful parallelism or expertise outweighing coordination costs. This remains instruction-only, with Herdr responsible for agent lifecycle.
- Name Herdr subagent root panes using only the parent's delegated Task ID; keep worker-local tracking and returned lifecycle resource IDs distinct from pane labels.

## 0.9.1 - 2026-10-21

- Prefix work and todo names with bracketed IDs in floating/widget panels, `/works` rows, and detail headings, without changing stored names or the reserved progress column.
- Require every delegated agent to establish and maintain its own session-local Work and Todo IDs before assigned work, pass the requirement to further agents, and report IDs with results. This is instruction-only; side-conversation exceptions remain unchanged.

## 0.9.0 - 2026-10-20

- Remove `planned` and `pending` from work and todo tools; both now use `active`, `blocked`, `completed`, and `cancelled`, with `active` as the creation default.
- Restore legacy `planned` and `pending` session events as `active` without rewriting history or losing records.
- Explicitly mark dependent tasks blocked while awaiting agent output, reviews, external responses, user input, permissions, or other obstacles; retain progress and record the dependency and resume condition.
- Clarify parent blocking and resumption guidance, and restrict auto-continuation to active works and todos.

## 0.8.3 - 2026-10-18

- Clarify tool and tracking guidance to request interim completion estimates during longer tasks after roughly 5–10 meaningful working steps or a milestone, rather than only at completion.
- Keep estimates optional and evidence-based, with unknown values allowed and no enforced schedule or automatic percentage increases.

## 0.8.2 - 2026-10-17

- Remove the wheel-to-scroll hint from the floating panel title while keeping the row range and mouse scrolling unchanged.

## 0.8.1 - 2026-10-17

- Reserve a slim right-hand progress column in the compact panel so long work and task names cannot obscure completion percentages.

## 0.8.0 - 2026-10-17

- Added optional AI-reported `completionPercent` to existing TodoCreate/TodoUpdate tools and persisted branch state.
- Show task completion and the equal average of non-cancelled tasks for works in existing panels, details, lists and Markdown export; preserve the current layout and controls.
- Keep unknown progress explicit, retain blocked-task estimates, and reserve 100% for completed tasks without letting parent status conceal unfinished children.

## 0.7.0 - 2026-10-17

- Added opt-in auto-continuation with an optional limit for unfinished session-branch works and todos using Pi 1.2's native pre-settlement boundary.
- Respect manual aborts, failed runs, queued messages, and unavailable tracking tools; only fresh interactive/RPC input rearms the flow after suspension.
- Added `pi-tasks.autoContinue.enabled` (default `false`) and optional `maxContinuations` (omission means unlimited) configuration with fail-closed validation.

## 0.6.0

- Added centered repository Git status to the compact panel and `/works` top border, retained when minimized.
- Show branch or detached commit plus staged, unstaged, and untracked file counts, with clean/loading/unavailable states and width-aware branch truncation.
- Share a read-only, asynchronous one-second Git cache across visible views, preserving the last snapshot during refreshes and stopping polling when hidden.
- Added Open between Copy and Minimize/Maximize to launch `cursor .` in the current session directory, with visible launch errors.
- Added the `o` shortcut in `/works` and `/works-panel open` for keyboard access.

## 0.5.1

- Clarified that stored work and todo details use full sentences and normal spacing, regardless of conversational brevity modes.
- Added this guidance to tool descriptions, detail schemas, session coordination, and the usage guide.

## 0.5.0

- Added optional positive `limit` to `WorkList` and `TodoList` for selecting the newest matching records after filtering.
- Included returned and total matching counts in list results and documented the selection behavior.

## 0.4.0

- Added clickable Copy and Minimize/Maximize actions to the persistent compact Works panel.
- Reused one Markdown export format across the compact panel and `/works` dashboard.

## 0.3.0

- Added a Copy action to `/works` for exporting every work and todo as clean Markdown.
- Added clickable Minimize/Maximize controls and live totals to the `/works` title bar.
- Changed compact-panel overflow to show the newest rows by default.
- Added direct mouse-wheel scrolling over the compact panel in fullscreen TUI mode.
- Removed the `/works-panel browse` subcommand; display modes remain available.
- Raised the minimum Pi coding-agent and TUI versions to 0.85.1 for mouse support.

## 0.2.0

- Added `/works-panel browse` for scrolling through every work and todo in the floating panel.
- Added a terminal-aware row viewport with visible range information.
- Kept completion counts visible when work names are long.
- Updated widget mode to render every work and todo row.

## 0.1.0

- Added session-branch-scoped works and todos.
- Added eight work and todo management tools.
- Added the compact top-right panel and detailed `/works` dashboard.
- Added cross-skill tracking guidance with `/ask` and `/btw` exclusions.
