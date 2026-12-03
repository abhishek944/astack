---
name: refactor
description: "Automatically refactor the current repository or project with evidence-backed UI and backend passes: no-argument invocation resolves the cwd, discovers opportunities, starts an ongoing idle loop, reviews and verifies behavior-preserving changes, and honors explicit narrower scope."
compatibility: "Requires pi-tasks, pi-loop-monitor, the global implement, commit and talk-human skills, codebase-design, no-unit-tests and no-arbitrary-limits. Independent review requires agent-review; UI work needs the host browser guidance and ui-ux-testing when an audit is warranted. The invoking owner creates and owns the default automatic idle loop when pi-loop-monitor and host permissions allow."
---

# Evidence-backed refactoring

Invoke `/skill:refactor` with no arguments to refactor automatically: resolve the current working repository or project, discover UI and backend opportunities that are actually present, start ongoing idle-loop passes, and implement only reviewed behavior-preserving changes. Choose one real opportunity at a time, prove it with current evidence, apply proportionate review, and verify the result before recording success. This skill never assumes a framework, route, service, data store, or deployment model.

Follow `talk-human` for replies and `implement` for Work/Todo ownership, artifact paths, authorization, and verification. Follow `no-unit-tests` and `no-arbitrary-limits`. Use `codebase-design` before changing responsibilities, interfaces, or abstractions. Use `agent-review` for the actual diff when independent review is warranted under `implement`. For UI work, use the host's selected browser skill, `ui-conventions`, `ui-copy`, and `ui-ux-testing` where they apply.

Invocation authorizes automatic operation on the resolved target: discovery, loop creation, reviewed behavior-preserving implementation, verification, and one local commit per completed and verified round of only that round's owned changes. Do not ask for a repository, component, duration, or stop condition when they are omitted. Explicit arguments that name a narrower target, surface, path, check, finite run, or stop condition override the defaults and must not be broadened. Host permissions and policies still control available tools; report `BLOCKED` with the exact dependency when they prevent the automatic workflow instead of silently downgrading to a one-off pass. Do not push, publish, deploy, install dependencies, change credentials, touch another account, or run paid or destructive actions. Honor any explicit no-commit instruction and the commit skill's safety gates: a round with a non-empty index, another owner's work, or a failed check is reported honestly and is not committed.

## Ownership

- The owning session creates Work and Todo records and keeps them current. Each pass gets an active Todo; evidence and review artifacts stay in that task's canonical `var/<sessionId>/<workId>/<taskId>/` directory, or the nested directory defined by `implement` for delegated work.
- `pi-loop-monitor` owns recurring wakes. For the default automatic invocation, the invoking owner must proactively create the idle loop as soon as the target, scope, and prerequisites are resolved if the tool and host permissions allow; do not leave activation ambiguous or wait for another instruction. The owner then controls the loop and reports its state. If creation is unavailable, report `BLOCKED` with the exact dependency. Create no loop when the invocation explicitly requests a single bounded pass.
- Discovery is read-only with respect to product code and runtime data. The dedupe ledger and owner-task evidence are the only writes before an implementation decision.
- Apply `implement`'s proportionate review decision to candidate design and the actual diff; use `design-council`, `codebase-design`, or `agent-review` as warranted. A human decision is required for behavior changes and material scope expansion.
- `implement` owns implementation and functional verification. When a UI audit is warranted, `ui-ux-testing` owns its post-implementation disposition.
- `commit` owns local commits. The round owner hands it only the paths changed by that round and the check evidence.

## Per-round local commits

A round is one bounded pass for one candidate. Commit only after step 8 passed: applicable checks ran, the actual diff was reviewed, and the round is verified. Invoke the installed `commit` skill with the exact files owned by that round and the check evidence; never commit inline or include earlier rounds, other owners' work, or pre-existing staged changes. Keep the commit skill's gates intact:

- Skip the commit when the index already has staged entries, when any file or hunk might belong to the user or another task, when an explicit no-commit instruction applies, or when the diff no longer matches the reviewed scope. Never reset, unstage, stash, or work around staged entries.
- Stage only the owned paths with explicit paths. Do not use broad staging or `--no-verify`; let configured hooks run.
- Stop before committing when an applicable check or hook fails. Fix only the owned change or report the failure; never mark a failed, unreviewed, or blocked round as committed.
- A round with no candidate, no owned changes, a pending decision, or a failed check has nothing eligible to commit. Record `commit: skipped` with the exact reason and continue the next round instead of committing other work.

The commit is local only. Pushing, merging, and tagging require separate explicit authorization. Astack package publication is covered by the user's standing authorization only when it is within the current task's scope; follow `release-status` and any stronger or more specific restrictions. A refactoring pass alone does not request publication.

## Mechanical repeat path

A previously verified, demonstrably mechanical candidate may use a shorter pre-edit review. This path changes only the depth of the pre-edit review. It never removes current evidence, a candidate brief, `implement` ownership, decision gates, verification, or independently reviewing the actual diff when required.

Use it only when all of these are true:

- The ledger records a `verified` precedent for the same repository, area, and change axis, with evidence, review, and verification references.
- The current candidate is a bounded repetition of that precedent: the same operation, surface class, and invariant. No new abstraction, module responsibility, interface, dependency, data shape, navigation, authentication, security, or user-visible behavior change.
- The current occurrence is identified and its invariant can be verified by a repository-owned, already verified harness, scanner, linter, or check, or by direct verification of an unchanged low-risk surface class with no behavior or security change. Reuse existing checks instead of writing a parallel scan; record the exact command and why it is sufficient, or the direct-verification basis. Do not add a custom check merely to qualify for this path. If the evidence is insufficient, use the full path.
- The brief names the precedent ID and records why the current evidence and invariant match it.

In step 5, confirm those facts and record a short pre-edit note instead of a full design review. If any fact is missing or the diff expands, return to the full pre-edit review. Step 8 still requires proportionate checks and direct verification of the actual diff, using the brief, invariant, precedent, and verification evidence; obtain independent `agent-review` when warranted. Never record `verified` until required review and checks pass, and never commit an unverified round.

## Proportionate verification

Use the least verification that can actually establish the invariant:

- For routine, low-risk refactors, reuse repository-owned, already verified checks and direct verification by the implementer. Do not write a new bespoke check, harness, scanner, or one-off script merely to create extra evidence.
- Write a bounded custom check only when a demonstrably necessary invariant cannot be established by existing checks and direct verification, or when the invariant is critical or high risk, such as security, authorization, data integrity, persistence, or a subtle behavior contract. State why existing checks are insufficient before adding it.
- This never removes essential behavior verification. If the candidate concerns behavior, performance, UI, or integration, exercise the affected flow; keep validation, cancellation, data-loss protection, and sensitive-input handling intact.
- Direct verification is sufficient for routine low-risk changes when no separate reviewer is required. Requested reviews, higher-priority review requirements, and consequential uncertainty warrant independent review; security-sensitive changes require an independent security-focused reviewer separate from the implementer.
- Do not add or run unit tests unless the latest explicit user request asks for them.

## Deduplicated opportunity state

Keep one package-owned ledger per target repository:

```text
<repository-root>/var/pi-herdr-skills/refactor/state.json
```

This is runtime state, not an agent task artifact. Store only stable IDs, status, short descriptions, evidence references, review/decision references, verification references, and timestamps. Never store credentials, tokens, secrets, personal data, raw logs, or full transcripts.

Read the ledger before discovery. Give each opportunity a stable ID derived from the target, area, change axis, and evidence fingerprint. Never re-propose a candidate whose status is `approved`, `implemented`, `verified`, `rejected`, `deferred`, or `obsolete`. A deferred candidate may return only when its recorded revisit condition is actually met; create a new ID when material evidence changes. Keep one `proposed` candidate per target until its review is resolved. Preserve history; do not prune, cap, or silently rewrite it. Write atomically from one owner at a time. A missing ledger can be created; a malformed or unreadable ledger is `BLOCKED` and must not be overwritten.

Suggested candidate statuses are `observed`, `proposed`, `approved`, `implemented`, `verified`, `rejected`, `deferred`, `obsolete`, and `blocked`. Record why each terminal status was reached and link the full evidence in the owner task directory.

## One bounded pass

1. **Resolve target and scope automatically.** With no arguments, treat the repository or project containing the current working directory as the target, include both UI and backend wherever they are present, and use ongoing passes with no predefined stop condition. Do not ask for the repository, component, duration, or stop condition. Explicit arguments narrow the target, surface, paths, checks, finite run, or stop condition; honor them without broadening. Verify that the target is a recognizable repository/project and that tracking, loop, discovery, review, and implementation prerequisites are available. Establish the owner Work/Todo before inspecting project files. Read project instructions, relevant flow documentation, and the ledger. If the cwd is not in a recognizable repository/project, the target is ambiguous, or a prerequisite is unavailable, report `BLOCKED` with the exact dependency; never invent a target from memory, a parent directory of an unrelated cwd, or a recent session.
2. **Collect current evidence across present surfaces.** Discover opportunities in the resolved target rather than a preselected component. Reuse repository-owned, already verified scanners, linters, analyzers, and check commands when they can produce the needed current evidence; confirm their scope and record the exact invocation. Do not invent a parallel one-off scan when existing checks and direct verification can establish the invariant; use a custom check only under **Proportionate verification**, and treat only validated evidence as proof. For UI, observe the real rendered surface at its route, state, viewport, and theme using the host browser guidance; keep only sanitized screenshots, console categories, and request summaries. For backend, use local source, safe logs, traces, metrics, or a controlled runtime request that does not mutate shared state. Verified source facts, such as concrete duplication, coupling hotspots, dead paths, or contract inconsistencies, can establish a backend opportunity without runtime observation; record them as source evidence, not runtime evidence. For cross-layer work, `page-performance` supplies the comparable measurement method. UI opportunities still need current rendered evidence. A vague hunch, an old screenshot, or an assumption about production is not sufficient.
3. **Write the candidate brief.** Name the observed fact, repository-owned rule it contradicts or strains, affected files or surfaces, expected benefit, and the exact behavior that must remain unchanged. Include the baseline observation and a proportionate verification plan naming the existing checks and direct verification that will establish the invariant; justify any custom check under **Proportionate verification**. If no candidate qualifies, record `NO_CANDIDATE` in the pass record and ledger state; do not invent work.
4. **Prioritize.** Choose the highest-priority candidate that has no active owner and no unresolved decision. Consider direct user value, evidence strength, risk, reversibility, dependency readiness, and scope. Prefer a reproducible observation over a static guess and a reversible local change over a cross-cutting migration. Record the tie rationale when priorities are close.
5. **Obtain review before editing.** For routine low-risk candidates, direct verification by the implementer is sufficient at this pre-edit point and for the actual diff under step 8, unless an independent review is required. For novel or risky candidates, have an independent reviewer examine the candidate brief and evidence. Use `design-council` for a consequential design choice and `codebase-design` for module responsibility or interface changes; for a small mechanical change, an independent reviewer can apply `codebase-design` directly. A candidate that qualifies for the mechanical repeat path instead records the verified precedent and its applicability in a short pre-edit note. Record findings and answer them in the brief. Do not implement when the evidence is weak, the invariant is unclear, or the verification plan cannot run.
6. **Get a decision when behavior may change.** A refactor is behavior-preserving by default. Externally observable API contracts, data shape or persistence, auth and permissions, navigation, rendered copy or layout, error semantics, security properties, dependency changes, and production or destructive effects are not refactor details. If a candidate would change any of them, stop and obtain an explicit human decision through `pi-decisions` when available or in conversation. Record the decision before implementation. If the decision is withheld, mark the candidate `blocked` and choose another independent candidate.
7. **Implement the reviewed scope.** Follow `implement`: preserve unrelated and staged changes, edit only owned files, and stop if the diff would expand scope. Keep the behavior invariant explicit. If implementation reveals an unavoidable behavior change, return to the decision gate; do not silently absorb it.
8. **Verify and review the result.** Rerun the evidence that justified the candidate under comparable conditions. Use proportionate existing checks and direct verification for routine low-risk changes, and a bounded custom check only under **Proportionate verification** for a demonstrably necessary or critical/high-risk invariant; do not add a bespoke check merely to satisfy this step. Verify source-level structural invariants for source-evidenced changes and the affected runtime flow for behavior, performance, UI, or integration changes. Run the repository's applicable non-unit checks, such as typecheck, build, lint, and schema validation. Runtime verification is proportionate to risk and availability, but never claim an end-to-end pass that was not run. If a runtime check is unavailable, record it as **NOT RUN** with its exact dependency and report the result as source-level or incomplete. For user-visible UI, apply `implement`'s proportionate UI verification and handoff decision. Inspect the actual diff and obtain independent `agent-review` when requested, required, or warranted by consequential uncertainty, with the candidate brief, invariant, applicable precedent, and verification evidence as its contract; keep an independent security-focused reviewer separate from the implementer when the change affects a security control. Resolve every concrete finding or mark the candidate `blocked`; never record `verified` before the required review and checks pass.
9. **Commit the verified round.** Apply `Per-round local commits`: invoke `commit` with only this round's owned paths and the check evidence, or record `commit: skipped` with the exact gate that stopped it. Do not stage or commit another round's work, another owner's work, or a pre-existing staged change.
10. **Record and hand off.** Update the ledger only after the review and verification outcome is known. Write a compact pass record with candidate ID, status, baseline evidence, changed files, checks and results, evidence paths, pre-edit review or repeat-path note, actual-diff review path, decision reference, ledger outcome, commit identifier and message or the skip reason, and remaining work. Give the next pass enough state to avoid repeating the same candidate.

A pass that discovers no candidate, finds a valid candidate already under review, or must wait on a decision is not a failure. Report it accurately, keep the owner task and ledger current, and do not commit on its behalf.

## Refactor safety contract

- Preserve externally observable behavior unless a human explicitly approved that change as a separate scope.
- Do not introduce unrequested capacity limits, retries, queues, caches, or other runtime machinery. Follow `no-arbitrary-limits`; only verified mandatory platform constraints or explicit requirements justify a limit.
- Do not rename or reorganize code merely to satisfy taste. Tie every edit to the candidate's evidence and invariant.
- Do not add bespoke checks merely to satisfy the workflow; use proportionate existing checks and direct verification, with custom verification only as defined under **Proportionate verification**.
- Keep authentication, authorization, validation, cancellation, data integrity, and sensitive-input handling intact, with independent security review when required.
- Do not add unit tests or run unit-test commands unless the latest explicit user request asks for them.
- Do not combine an unrelated cleanup with a candidate just because the files are open.
- Commit only a fully verified round's owned files through `commit`; skip the commit rather than staging unrelated or pre-existing staged work.

## Agent-paced recurring operation (default)

Default invocation is ongoing. Once the target, scope, and prerequisites are resolved, the invoking owner must proactively create this loop now with `pi-loop-monitor`, subject to host permissions; do not ask for a duration or stop condition, defer activation, or merely describe the loop. Do not use a scheduler or shell sleep loop. An explicit narrower scope, finite run, or stop condition overrides this default without broadening it:

```text
LoopCreate
  trigger="idle"
  triggerType="idle"
  recurring=true
  readOnly=false
  prompt="Run one bounded refactor pass for the resolved repository/project and explicit scope using the refactor skill: collect evidence, update the owner task and dedupe ledger, obtain the required review and decisions, implement the reviewed in-scope refactor when authorized, verify it, commit only that verified round's owned changes through the commit skill when its gates pass, and call LoopUpdate exactly once for this loop with the appropriate status (continue, paused, or completed) and current state."
```

Omit `maxFires` for the default ongoing goal. Use `maxFires` only when the invocation explicitly requests a finite run. With no predefined stop condition, continue while the authorized goal remains and the controller is alive; this does not make the controller permanent. Do not set a cron or fixed `nextInterval` as the default; idle means the next wake is queued when the agent becomes idle. A hard `readOnly` loop cannot run the full workflow because it blocks ledger writes, decisions, and implementation.

Every dynamic wake calls `LoopUpdate` exactly once for its own loop ID before ending the turn:

- `status="continue"` with current state and metrics while the authorized goal remains, including an empty or unchanged pass. Omit `nextInterval` to stay idle-paced.
- `status="paused"` only for a genuine blocker that needs a user decision or another agent's output.
- `status="completed"` only when an explicit stop condition is satisfied or the authorized goal is otherwise done. Do not complete merely because one pass found no candidate. Do not hard-code `continue` in the loop prompt; choose the status from the pass outcome.
- Do not use `LoopDelete` after a normal empty pass; it is for explicit cancellation or a satisfied stop condition.

The controller is session-scoped. Recurring loops expire after seven days and are then retired; the expiry wake is not a permanent failure, but the workflow is not infinite. If the user's ongoing request remains after expiry, the invoking owner must explicitly recreate the loop after the expiry wake when permissions still allow, carrying forward the ledger and owner-task state; otherwise report the exact limit. Do not claim continuous coverage beyond the controller's remaining lifetime.

## Blockers and reports

Report `BLOCKED` with the exact dependency when the cwd is not in a recognizable repository/project, the target is ambiguous, loop creation or another required prerequisite is unavailable under host permissions, the ledger is malformed, credible discovery evidence is unavailable, required review tooling is missing, a behavior-change decision is pending, required implementation permissions are absent, or another owner controls the surface. Record unavailable runtime checks as **NOT RUN** with their dependency rather than claiming a runtime result.

End each pass with a concise outcome, then the candidate ID and status, baseline observation and evidence path, changed files if any, checks actually run and their results (existing checks versus any justified custom check; if none was needed, say verification used existing checks and direct verification), pre-edit and actual-diff review outcomes, verification result, any independent security review, the commit identifier and message or the exact skip reason, limitations and any **NOT RUN** check with its exact dependency, ledger outcome, and loop state including seven-day expiry. Keep this reporting proportionate to risk; do not imply a check was written when direct verification was sufficient. Use the canonical task artifact paths from `implement`; point to the full record instead of pasting logs. Never claim a refactor is complete because a suggestion was written, a review was requested, or a build passed.
