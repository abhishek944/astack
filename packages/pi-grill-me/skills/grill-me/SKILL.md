---
name: grill-me
description: Browser-based visual interview that stress-tests a plan or design in dependency levels with parallel browser branch owners, explains core concepts with diagrams when useful, records each submitted response automatically, and continues without asking the user to type "continue". Use when the user says "grill me", wants plan decisions challenged, wants to replicate an existing reference, or wants shared understanding before implementation.
compatibility: Requires Pi 1.4-compatible pi-decisions and pi-loop-monitor extensions, Node.js, and a browser. Delegated branches additionally require Herdr Core (hc) and Core-hosted Pi agents; the Herdr app is needed only for requested visible-tab presentation.
---

## Helper-script boundary

Treat files inside any skill's `scripts/` directory as opaque executables during normal use. Never read, search, quote, summarize, or infer behavior from their source. Use only interfaces documented in `SKILL.md`, its references, or the helper's documented self-description command. If a helper fails, first determine from its response and documented interface whether the failure was clearly non-mutating. For a usage or validation error proven to have made no change, correct the invocation from those documented sources and retry. Continue correcting and retrying while each failure is clearly non-mutating and provides actionable validation feedback; do not stop merely because an earlier correction revealed another issue. Stop and report when the failure may have partially changed state, is destructive, involves credentials or authorization, becomes ambiguous, or cannot be corrected from the documented interface. The only exception to source inspection is when the user's latest request explicitly asks to inspect, debug, review, or modify that helper script itself.

Resolve `<skill-root>` to the directory containing this `SKILL.md`. Keep the shell working directory at the repository root unless a step says otherwise.

Interview delivery uses only the direct `SubmitQuestion` and `WaitForAnswer` tools from `@abhishek944/pi-decisions`. If either tool is unavailable, report the installation or reload blocker rather than using another interface or starting a server.

## Owner task directory

Follow the global `implement` artifact contract for every retained file. Read your own `PI_SESSION_ID` with the shell tool and use the real Work/Todo IDs returned by tracking tools:

```text
var/<sessionId>/<workId>/<taskId>/
```

A delegated branch owner uses the exact `parentTaskDir` supplied in its assignment and appends its own session-local IDs, recursively:

```text
<parentTaskDir>/<childSessionId>/<childWorkId>/<childTaskId>/
```

`<taskDir>` in the examples below means that exact owner directory. Feature names, owner labels and branch labels are metadata for the DAG, decision tree, page titles and qualified IDs; they never select or name a directory. If your own full session ID or real Work/Todo IDs are unavailable, stop and report the blocker instead of inventing a path.

Skill-owned evidence and any helper outputs follow this artifact boundary. This is agent coordination, not a question-tool input requirement: SubmitQuestion receives content directly and resolves explicit media using complete absolute paths; it never receives or looks up the active task folder.

Existing `var/<feature>/grill-me/...` folders are historical artifacts. Link them explicitly when a resolved decision needs them, but never use them as a new output root, and do not move or rename them without explicit user approval.

## User-facing language

Before every commentary or final response, load the globally installed `talk-human` skill (`/skill:talk-human`). It is the required response style for this workflow.

# Grill Me

Stress-test a **plan or design** with the user before implementation. Identify real decision dependencies and use one owner for a simple interview; delegate independent branches only when useful. Integrate decisions before dependent questions. Ground questions in facts and ask only for genuine product or engineering judgment.

Use a browser interview page for every branch. Keep the interaction model consistent with `ui-ux-grill-me`: one decision at a time per branch owner, optional concurrent independent interviews, visible options plus free-form feedback, automatic save on Submit, and automatic progression when the answer watcher wakes Pi.

**Not for:** production debugging (use the globally installed `research` skill), multi-perspective debate (use global `design-council`), visual mockup comparison (use global `ui-ux-grill-me`), or committing and releasing changes.

## Hard rules

- **Foreground automation browser** — use a visible foreground task-owned Chrome or Chromium for browser automation in this workflow. For delegated interview owners, request `browser: { mode: "isolated", foreground: true }` in `AgentCreate`; this is independent of `present: true` for Herdr tabs. If the current owner has only a headless automation browser, use a foreground-provisioned owner for browser work rather than a personal profile. Ordinary non-interview agent work remains isolated and headless by default.
- **Browser questions required** — do not use the client's terminal user-input feature when the local browser flow can run. The pi-decisions human-facing page is separate from the task-owned automation browser.
- **Human-visible URL required** — share the URL returned by `SubmitQuestion`. For local delivery, open it through the operating system's visible browser (`open` on macOS) only when `opened` is false; honor a configured/headless skip and report any `openError`; for here.now, the user opens the shared HTTPS link on their own device. Browser Use is for automated checks, never a substitute for presenting human choices.
- **Parallel branches, sequential local follow-ups** — independent owners may open separate browser interviews concurrently. Each owner opens one question at a time, records its answer, and closes its follow-up tree before returning.
- **Automatic continuation required** — immediately call `WaitForAnswer` after presenting a question. If it returns waiting, verify its watcher is registered and yield while the owning task is blocked on user input; the monitor wakes Pi when an answer or actionable error arrives. Never ask the user to type `continue` and never resolve a branch from a waiting receipt.
- **One delivery owner** — pi-decisions owns the local server or here.now Site Data mapping, answer archive, and question watcher; pi-loop-monitor owns background execution and wake delivery. Do not start legacy save servers or model-facing polling loops alongside these tools. Check `MonitorList` for actual watcher state; a failed monitor is not a user response.
- **Configured backend** — global Pi settings select `"pi-decisions": {"backend":"local"}` (the default) or explicitly `"here.now"`. Local mode assigns a loopback port automatically. Do not override the user's choice or silently fall back between local and hosted delivery. Hosted pages must contain only the intended non-sensitive interview assets, never the whole task directory.
- **Automatic recording** — the tool archives the answer at its returned `responsePath`. After collecting it, archive an unchanged skill-owned copy as `response-B<n>.json` in the owner artifact directory and record it in the local decision tree before the next question; the parent verifies these copies at the level gate.
- **Recommended answer required** — put the evidence-backed recommendation first and mark it recommended.
- **Explain options in a comparable scenario** — before asking, apply one realistic scenario from this repository or workflow to every meaningful option: what the user does or what happens, how each option behaves, and the consequence or tradeoff. The scenario, the recommendation, and its evidence belong on the page itself, not only in chat. Use an observed case when you have one; label a constructed case as illustrative and never present it as a measurement, test result, or reproduction.
- **Visualize core concepts** — when relationships, state, sequence, hierarchy, or tradeoffs are materially clearer visually, include a Mermaid diagram or image content block on the question page. Skip decoration-only visuals.
- **Ground before asking** — use evidence from the repository, schema, logs, runtime, and official external sources. Ask the user only for judgment calls or unresolved choices.
- **Reference-first when replicating** — when the request is to replicate, match, or rebuild a named reference, ground the actual reference before asking design questions, present its verified behavior as the starting proposal, and keep optional improvements and required deviations in separate labeled lists. Never let an unverified memory of the reference, or a proposed improvement, become an implicit requirement.
- **Canonical owner directory** — write skill-owned interview evidence only inside your own owner task directory (see [Owner task directory](#owner-task-directory)). Do not pass it to the question tools. Referenced media uses complete absolute paths. Feature names, owner labels and branch labels are metadata only.
- **No implicit legacy resume** — never reopen or write into `var/grill-me/` or any feature-first session folder; treat existing ones as historical evidence and migrate a session only after explicit approval and only when the destination is absent.
- **No fake consensus** — keep unresolved branches open or explicitly defer them.
- **Separate concept visuals from UI variants** — Mermaid and image content blocks in this skill explain a plan; they are not implementation candidates. Send visual UI decisions to the globally installed `ui-ux-grill-me` skill.
- **Global handoffs only** — global skill handoffs are allowed, but do not hard-code or require repository-only skill names or agent role names.
- **Automatic implementation handoff** — invoking this skill authorizes the parent to continue into implementation of the resolved scope after every branch is verified resolved or explicitly deferred and final integration is complete. Do not ask for another plan approval, implementation permission, or `continue`. Start global `ui-ux-grill-me` first when visual decisions are needed; otherwise start global `implement` in the same turn. Honor explicit planning-only or stop instructions, keep real blockers open, and do not implement deferred scope. Interview owners remain read-only on production code; the parent exits interview mode before implementation. Other action permissions remain unchanged.

## Reference-first replication

When the user asks to replicate, match, or rebuild a reference, establish the reference baseline before branching. A reference can be a product, page, workflow, API, repository, screenshot, document, or recorded behavior.

1. **Ground the actual reference** — inspect the real accessible artifact or behavior. Prefer the running product, source repository, public documentation, or recorded output over the user's summary or an agent's memory. Read files completely where applicable. For third-party claims, use the globally installed `research` skill and official sources. Keep access read-only: never bypass authentication, paywalls, access controls, licenses, or rate limits, and never expose private data. If part of the reference is inaccessible, record it as unverified instead of filling the gap from imagination.
2. **Record the verified baseline** — in `decision-tree.md`, list each observed behavior with its evidence path or URL, what remains unverified, and the reference version or date when it matters. Mark unverified assumptions explicitly.
3. **Start from the baseline** — the verified reference behavior is the recommended starting proposal in the first relevant branch. Do not ask the user to choose between the reference and invented alternatives before showing what the reference actually does. Ask only about inaccessible parts, desired improvements, and deviations the user must accept.
4. **Separate the three lists** — keep `Reference behavior`, `Optional improvements`, and `Required deviations` distinct in the decision tree and final report. An improvement is never a default requirement. A required deviation names the concrete constraint (platform, library, accessibility, security, license, or performance) and needs the user's acceptance. If no improvement or deviation is wanted, the baseline is the plan.
5. **Preserve the evidence** — link the reference baseline in the final report and handoff so implementation can compare against it. Do not copy protected assets or code beyond the user's rights; record license or attribution constraints as required deviations.

## Browser question page

For each branch `B<n>`, submit the content directly. Use a session-unique safe question ID such as `<owner-label>-B1`; display-qualified branch IDs such as `<owner-label>:B1` remain decision-tree metadata, not filenames.

```json
{
  "questionId": "<owner-label>-B1",
  "mode": "single",
  "question": "Which boundary should own this behavior?",
  "label": "<owner-label>",
  "content": [
    { "type": "text", "text": "One realistic scenario applied to every option, each option's consequence or tradeoff, and the evidence-backed recommendation." },
    { "type": "mermaid", "code": "flowchart LR\nA[Current state] --> B{Decision}\nB --> C[Option A]\nB --> D[Option B]" }
  ],
  "recommended": "A",
  "options": [
    { "id": "A", "label": "Recommended direction", "content": [{ "type": "text", "text": "What the recommended option does in that scenario, and why the evidence favors it." }] },
    { "id": "B", "label": "Alternative", "content": [{ "type": "text", "text": "What this option does in the same scenario, and when its tradeoff is preferable." }] },
    { "id": "D", "label": "Defer", "content": [{ "type": "text", "text": "Dependency required before deciding." }] }
  ]
}
```

The example above shows the block structure, not acceptable final wording. The page content must carry the comparable scenario, and each meaningful option's content must state what that option does in the same scenario with its consequence or tradeoff. Do not submit generic phrases such as "Why this choice matters" or "Main benefit and tradeoff" as the explanation.

Use 2–6 options as this skill's interview policy, not a tool quota. Set `mode: "single"` for mutually exclusive alternatives and `"multiple"` for compatible choices that can coexist; it is required, not inferred. Keep incompatible alternatives or a mutually exclusive Defer choice in a separate single-choice question. Use `mode: "review"` without options/recommendation only when open-ended feedback is the intended interaction.

General and option-level `content` use the same ordered blocks: `{type:"text",text}`, `{type:"image",path,alt,caption?}`, `{type:"video",path,caption?}`, or `{type:"mermaid",code,caption?}`. Text blocks render Markdown: headings, lists, links, inline and fenced code, and GFM pipe tables. Raw HTML is escaped, Markdown image syntax shows only its alt text, and link targets must be http(s) or mailto. Media `path` values must be complete absolute filesystem paths. No task folder, options file, raw HTML, or delivery setting is passed to either tool. Use images or Mermaid for concept visuals; render an HTML explanation into an image if needed rather than submitting HTML.

1. Call `SubmitQuestion` with the direct object. It returns the actual URL, response path and state path. Save the returned `responsePath` as the answer location; do not infer it from a task directory. Identical immutable content reuses the question; revised content requires a fresh question ID.
2. Verify the returned page is reachable and share its URL. Open local URLs in the visible system browser only if `opened` is false and opening is appropriate for the session; report any `openError`. For hosted pages, send the URL to the user; opening a browser on the remote machine does not present it on the user's device.
3. Immediately call `WaitForAnswer`:

```json
{ "questionId": "<owner-label>-B1" }
```

An existing answer returns immediately. Otherwise verify the returned watcher through `MonitorList`, mark the interview task blocked awaiting the browser answer, and yield. On its wake, resume and call `WaitForAnswer` again to obtain the archived answer. A monitor exit or save acknowledgement is not itself an answer; do not poll with repeated model turns.
4. Use the validated returned answer or read the exact returned `responsePath`. Preserve `mode`, all `selectedIds`/`selectedLabels`, `submissionType`, and the user's `response`. Copy that normalized answer unchanged into the owner's `response-B<n>.json` as skill-owned evidence, record its original response path, and update the local decision tree before the next question. The extension does not write this skill evidence file on Submit.
5. Record every selected choice in displayed option order. Comments-only feedback has empty arrays and nonblank `response`; it keeps the branch open for rework. Resolve conflicting selections before closing the branch. There are no scalar-answer fallbacks.

Free-form feedback is always available. Clear selection removes choices without erasing comments. Choice-mode submission needs a choice or nonblank comments; review needs nonblank comments.

Runtime question state is internal to pi-decisions and independent of skill artifact directories. After reload/reopening, recheck/re-arm supported pending questions; classic monitors do not survive shutdown/session switching. Questions saved in a removed format must be resubmitted with fresh IDs; do not migrate or delete historical files implicitly. Keep Pi running while waiting; stopped machines cannot be woken.

Before any explicitly authorized hosted-site deletion, preserve the answer and required visuals independently. The extension owns local process/watcher cleanup; never run a separate server or stop unrelated monitors.

## DAG and parallel branch ownership

Keep decisions, dependencies, ownership and evidence in the decision tree and existing Work/Todo records. A separate `dag.md` is optional when it helps coordinate a complex interview; a simple interview can stay with one owner and one outcome Todo. For delegated branches, record closure criteria, dependencies and write boundaries, validate dependencies before dispatch, and use real tracking IDs. The parent alone edits any shared graph, aggregate tree, contract and parent Todos; children write only their assigned interview artifacts.

1. Group independent ready branches into levels. A branch is ready only when required decisions are verified resolved and the previous level's integration is complete. A deferred dependency does not satisfy a required decision: explicitly re-scope or defer its dependents. Shared choices must be dependencies, not parallel guesses.
2. When useful and permitted, dispatch independent branches concurrently through the Herdr policy below. Otherwise keep the interview with one owner. Each owner has authority to open its own visible browser pages and ask the user directly. Concurrent browser tabs/windows are intentional; no shared-browser bottleneck or extra parent approval for each follow-up.
3. Every interviewer, including the parent handling a trivial branch, works in one canonical owner task directory. The parent uses the grill-me owner directory; a delegated owner uses its assignment's exact `parentTaskDir` plus its own `<sessionId>/<workId>/<taskId>` triple. Give every owner a short **label**, such as `b1`, used only in page titles and qualified IDs; a label never selects a directory. Each owner uses its own task directory and pinned question records; pi-decisions handles the selected delivery backend and watcher lifecycle. Keep branch IDs `B<n>` local and use `<owner-label>:B<n>` in the shared DAG/tree. Use safe session-unique tool question IDs such as `<owner-label>-B1`; question storage is not scoped by task directory. Show the owner/decision and level in question titles.
4. The owner runs the existing browser workflow, records every `response-B<n>.json`, then follows its answer-driven children sequentially within that owner (for example A → A1 → A2). Keep local IDs stable and record parent-child links in its local tree. No new agents or edits to other owners' files. If a child needs another owner's decision, return an explicit dependency/blocker rather than guessing or waiting on the sibling.
5. An owner returns only when its entire assigned tree is resolved or explicitly deferred, or a real blocker prevents closure. Return decisions/rationale, child links, acceptance criteria, its canonical task directory and session/Work/Task IDs, original response/evidence paths, user-approved deferred reasons/revisit conditions, blockers/cross-branch dependencies, and resource cleanup status. Comments-only rejection requires rework, not resolution. A timeout or agent completion is not a user answer.
6. The parent reads each complete result and original artifacts before marking its Todo and any graph row completed. Record resolved/deferred disposition separately from task completion; deferred decisions are not implementation requirements. Mark partial/failed owners blocked and keep the next level pending. Merge child branches into the aggregate tree with qualified IDs and original artifact paths.
7. Reconcile the whole level for conflicting decisions, overlapping scope and missing evidence. Conflicts become explicit follow-up branches; do not silently choose an agent's answer. Reopen affected owners/dependents when a decision changes. Keep recorded dependencies and Todos consistent, then integrate the level before opening dependent questions.
8. Continue automatically until every branch is verified resolved or explicitly deferred and final integration is complete. Hand off the aggregate tree, any graph used, and every owner task directory's original evidence paths, not just a summary.

### Branch-owner assignment

When invoked as an assigned branch owner, skip parent intake, shared DAG creation, dispatch and aggregate handoff. Run only your local question/follow-up loop and return its result; do not recursively invoke the full conductor workflow.

For human interviews, choose a prompt-and-wait deadline long enough for the browser waits and follow-ups; the 15-minute runtime minimum is not a completion budget. A deadline never resolves a branch: preserve pending evidence and resume it explicitly.

Include the decision scope, level/dependencies, inherited verified decisions, closure criteria, feature name, owner label, real session/Work/Task IDs, the exact parent task directory, owned/forbidden paths, helper interfaces and browser authority in the prompt. Require the owner to create its own tracking and canonical nested task directory, and authorize follow-up questions, local tree/response writes, and its own pi-decisions question/watcher lifecycle, while keeping production code read-only. State that it must close only resources it created, preserve evidence, not update parent tracking, not spawn agents, and return the complete branch result above. Evidence-only agents remain read-only and do not interview the user.

## Independent-agent policy

Apply this policy whenever the workflow uses an explorer, researcher, critic, reviewer, or any other independent agent. These are prompt responsibilities, not repository-defined skill or role names.

Before launching subagents, read and follow the globally installed `model-routing-policy` skill for model, thinking level, and Fast settings. Keep routing defaults only in that skill. Check required input modalities before launch; report incompatible models rather than silently substituting. If the default Fast setting is unavailable, omit `--fast`; if the user explicitly requested Fast, report that it is unavailable. Pass provider, model, and thinking explicitly to Pi, and verify the launch and requested Fast status before prompting. Keep every independent agent recursion-disabled.

Core-hosted interactive Pi agents are the only runtime. Read and follow global herdr before control commands. Use hc for lifecycle and herdr-app only for requested presentation or focus; require a verified real HC_TERMINAL_ID parent, not HERDR_ENV or the retired herdr TUI CLI. A valid Core session must not be rejected because old TUI variables are absent. Prefer the updated Agent tools. Workers are Core-only by default; when the user or this workflow requires visible workers, pass present:true and give each agent a dedicated tab in the parent's real app space, named exactly with its parent delegated Task ID, never a hidden child or a shared split. Read actual terminalId/tabId handles from results, where tabId exists only for a presented worker; task labels may repeat across sessions. Pass explicit model-routing-policy provider/model/thinking and supported optional fast settings, verify native Pi input readiness plus the tab mapping when presented, then confirm a continuous MonitorCreate hcTerminalId subscription is ready before sending assignments. Retain that monitor across follow-ups and dispatch ready independent branches concurrently. Give productive interview work at least 15 minutes; a deadline is not branch closure. Inspect real output and owned artifacts before accepting results. On partial startup, ambiguous delivery, lost output or monitoring failure, diagnose with actual handles and return a precise blocker without blindly relaunching or bypassing consent. Retry only after a verified correction and without contradicting model choices. Close only owned resources after results and follow-ups are collected. Unavailable Core/tools/monitoring, or a missing app when presentation was explicitly requested, is a tooling blocker for delegated branches; do not silently substitute an unmonitored worker.

For grounding/review prompts, give a read-only scope, evidence requirements, forbidden actions and expected output. For interview owners, use the branch-owner assignment above: they may write owned artifacts and ask browser questions directly, but may not edit production code. Use agents for independent branches or distinct evidence, not redundant copies of the same interview.

| Prompt focus         | Use when                                                                 |
| -------------------- | ------------------------------------------------------------------------ |
| Repository evidence  | Existing patterns, call chains, configuration, and project documentation |
| Data evidence        | Schema and stored-data facts, using read-only access                     |
| Runtime evidence     | Logs, traces, and observed behavior                                      |
| External evidence    | Third-party behavior, preferring official sources                        |
| Consistency critique | Ownership, data flow, migration, queue, or failure-mode pressure-testing |
| Adversarial review   | Finding missing branches, unsafe assumptions, and rollout risks          |

If options still need a multi-perspective debate after the interview, hand off to the globally installed `design-council` skill.

## Workflow

### 0. Intake

Capture the plan, scope, constraints, and success criteria. If the user is replicating a reference, complete the reference baseline in [Reference-first replication](#reference-first-replication) before seeding branches. Create `decision-tree.md` from [references/decision-tree.md](references/decision-tree.md) before opening questions; create a separate DAG only when useful.

### 1. Seed the tree

Break the plan into branches such as product scope, user model, capability boundary, data flow, failure modes, rollout, and ownership. For reference replication, seed the verified baseline first, then add branches only for optional improvements, required deviations, and genuinely unresolved gaps. Record dependencies, closure criteria and owner boundaries in the tree or an optional graph; run the smallest useful grounding pass before dispatch.

### 2. Interview loop

1. Select ready decisions and assign one owner or, when useful, dispatch independent owners concurrently.
2. Each owner grounds facts, adds useful concept visuals, explains every meaningful option in the same realistic scenario with its consequence, and runs its own browser question/Submit/wait loop.
3. Each owner records answers, follows answer-driven children, and returns a closed tree or explicit blocker.
4. The parent verifies original responses, merges branch results, and resolves contradictions.
5. Reconcile decisions before dependent questions, then continue automatically until all branches are resolved or explicitly deferred.

### 3. Visual handoff

When plan branches are resolved and the feature has UI decisions, start the globally installed `ui-ux-grill-me` skill with the same conceptual choices and link the parent task directory, any DAG used, and aggregate decision tree. Do not re-ask decisions already recorded. Carry forward the resolved branch IDs, user rationale, constraints, and acceptance criteria so the visual interview tests the agreed product direction instead of inventing a new one. Hand off exact paths; never ask the visual owner to reconstruct them from a feature name or label.

The handoff chain is:

global `grill-me` plan decisions → global `ui-ux-grill-me` visual contract when needed → global `implement` production changes → the repository's visual and behavior verification.

### 4. Closeout

Record shared understanding, resolved decisions, deferred decisions, evidence, remaining risks, and the automatic handoff below. This closeout is not a stopping point: after cleanup, continue into the next skill in the same turn unless explicitly limited to planning or genuinely blocked.

Verify that every accepted answer is archived in its owning task directory and every pending interview is resolved, deferred, or explicitly blocked. pi-decisions owns local resource cleanup and watcher identity; stop only resources belonging to that owner. Keep hosted evidence until it has been archived and deletion is explicitly authorized. Do not run separate server cleanup helpers against a pi-decisions-owned process.

## Loop limits

- One open browser question per owner, not globally; independent owner browsers may run concurrently.
- No artificial question cap — interview until every branch of the design tree is resolved or explicitly deferred; nothing left silently assumed.

If the returned interview URL or answer watcher cannot run, preserve pending artifacts and block the interview with the concrete error. Do not silently switch delivery backends.

## External grounding

For every third-party claim, use official-source research and reconcile it with repository evidence before presenting it as confirmed; delegate research only when useful.

## Final report

```markdown
## Shared understanding

<what was agreed>

## Reference baseline

<when replicating a reference: verified behavior, evidence, and unverified gaps; otherwise omit>

## Improvements and deviations

<when replicating a reference: optional improvements and required deviations with their constraints; otherwise omit>

## Resolved decisions

| Branch | Decision | Rationale |

## Deferred

| Branch | Reason | When to revisit |

## Evidence

| Source | Finding |

## Risks still open

- …

## Artifact

- <taskDir>/dag.md, if used
- <taskDir>/decision-tree.md
- each owner task directory's tree and response-*.json, linked by qualified branch ID and exact path

## Handoff status

- next global skill started automatically: ui-ux-grill-me / implement
- or explicit planning-only/stop instruction or unresolved blocker preventing handoff
```

## Handoff

After every branch is verified resolved or explicitly deferred and final integration is complete, list every branch under Resolved branches or Deferred. Exit grill-me and automatically start the next global skill in the same turn without requesting additional approval, unless the user explicitly requested planning only or stopped the workflow. If no resolved implementation scope remains, report that outcome rather than inventing work. Hand off the feature name, parent and owner task directory paths and labels, any DAG used, aggregate decision-tree path, qualified-ID-to-original-evidence paths, every resolved branch ID with its acceptance criteria, and every deferred branch ID unchanged to the globally installed `implement` skill. If the plan contains UI decisions, hand off the same parent task directory, any DAG used, aggregate decision tree and original owner artifact paths to the globally installed `ui-ux-grill-me` skill; do not ask `implement` to infer direction from prose. Implementation must verify every resolved branch before Agent Review starts; deferred branches are not requirements. Give reviewers the decision tree and current implementation evidence directly, then run the repository's required quality, visual, behavior, and review checks before commit or pull request.
