---
name: release-status
description: "Check Astack npm release drift and follow the standing authorization for package publishing and trusted-publisher setup, including the post-push local Pi sync. Use when asked about package release readiness, version drift, trusted publishing, or publishing Astack packages."
---

# Astack release status

Use this skill for Astack release questions. The repository is a container of independently versioned packages; never treat it as a workspace or publish several packages as one transaction.

For the end-to-end reconciliation across the checkout, GitHub `main`, npm and this machine's global Pi, use the `astack-version-sync` skill. It composes this skill's status, publication and trusted-publisher rules rather than restating them.

## Read-only check

Run the status CLI from the repository root:

```bash
npm run release:status
npm run release:status -- --format json
npm run release:status -- --package pi-tasks
```

Use `--format json` when you need to reason about exact package state. The tarball dry run requires npm `>= 11.5.1`; the CLI checks before packing and fails closed on older npm such as 10.9.4, which can still run `prepare` despite `--ignore-scripts`. On that runtime use `--no-pack` or upgrade npm. `--no-remote` skips the GitHub `main` comparison, and `--strict` turns blockers or an unavailable requested remote check into a nonzero exit. The command checks the local version, npm dist-tags and versions, the GitHub `main` manifest version against npm, the `<package>/v<version>` tag as information, commit alignment, package-local uncommitted files, and the packed identity. It never publishes. Remote comparison uses `git ls-remote` and raw manifest reads; it does not mutate Git refs.

Explain each package independently. Name blockers such as `version-published`, `registry-ahead`, `dirty-tree`, or `check-failed`. Report the separate `REMOTE/NPM` state, including `unavailable` errors honestly rather than treating them as no drift. A missing or behind tag is informational only; publication is bound to the exact supplied commit. Do not call a package publishable when any blocker is present. A matching version in the registry is immutable and is a stop condition, not a reason to retry.

## Publication boundary

Publication happens only through `.github/workflows/publish.yml` on explicit `workflow_dispatch`. The dispatch inputs are the exact `package`, exact `version`, and full immutable 40-character `commit`. The workflow checks out that commit, verifies the package and registry state, installs and builds only that package, verifies the tarball, and publishes with npm trusted publishing OIDC.

The user has given standing authorization for Astack package publication, including a single eligible package, without repeated permission. Apply it only when publication is within the current task's scope and no stronger or more specific instruction prohibits it; a read-only status request does not itself request publication. Drift reports, tags, branch pushes, and status checks never automatically start a publication. The assistant may dispatch the workflow itself for in-scope eligible targets.

For each target, re-run the read-only status check from the checkout that will be dispatched and resolve the exact `package`, `version`, and full immutable 40-character `commit`. For multiple packages, include only packages inside the current task's scope that have no blockers; exclude unpublished bootstrap cases, `version-published`, `registry-ahead`, `check-failed`, `dirty-tree`, `private-skipped`, and unavailable lookups. A fresh report resolves targets; it is not authorization by itself. Verify each target with:

```bash
node scripts/release-status.mjs \
  --verify-target \
  --package <package-directory> \
  --version <exact-version> \
  --commit <full-40-character-sha> \
  --format json
```

Then dispatch with the same three values:

```bash
gh workflow run publish.yml --repo abhishek944/astack --ref main \
  -f package=<package-directory> -f version=<exact-version> -f commit=<full-40-character-sha>
```

Use the remote ref that contains the workflow; `main` is the normal ref. Confirm the returned run URL. For multiple packages, repeat target validation and dispatch once per eligible package; each run publishes exactly one package at one commit. Do not let a blocker on one package loosen the checks for another. Report per-package version, commit, run URL, outcome, and any skipped or blocked reason. If the intended target or account cannot be established, stop and resolve it before dispatching.

## Trusted-publisher setup

Publisher registration is account setup, not publication. The user has given standing authorization to add the specified Astack npm GitHub Actions trusted publisher for existing packages, including a single package, when setup is within the current task's scope and no stronger or more specific instruction prohibits it. Follow `browser-use` for signed-in work: confirm the exact browser and account with the user before touching it, start on the real npmjs.com package page, and inspect existing trusted publishers before making a change. Live access to the user's own browser is an explicit authorization, not a default.

For each target, resolve the exact package directory from the current task's scope and confirm it is in the publish allowlist, then use the read-only `npm run release:status -- --package <package-directory> --format json` check to confirm the registry state. Do not expand the task's scope from drift alone. For a package that already exists on npm, add or confirm only the GitHub Actions publisher with owner `abhishek944`, repository `astack`, workflow `publish.yml`, environment `npm-publish`, and the `npm publish` allowed action. Read back the saved entry and verify those exact fields. Do not add other publishers, change other npm account settings, delete or replace existing entries, configure GitHub environment reviewers, dispatch `publish.yml`, or publish. If the account or target is ambiguous, or an existing entry is mismatched, stop and hand that exact package back to the user; an existing npm publisher cannot be edited in place.

Use only nonsecret browser observations and `npm trust list <package>` when available. The assistant must never read, request, transcribe, screenshot, log, or store passwords, OTPs, recovery codes, tokens, or other secrets. Stop at any password, 2FA or OTP, consent, recovery, or ambiguous-account prompt; the user completes those approvals in their own session. OIDC remains the only credential used by the publication workflow.

First-publish bootstrap is a separate human-owned action, not part of trusted-publisher setup. npm cannot register a publisher for a package that does not exist, so the assistant must not bootstrap, publish, or test-publish under setup authorization. A newly registered publisher may expire until it completes a successful publish; that fact alone does not make publication part of the current task.

## Local Pi after a push or a publish

A publication does not update the Pi installed on the machine that dispatched it. Astack's global Pi registers these packages from checkout paths, so it runs that checkout's built `pi.extensions` entry at the checked-out commit, not the npm tarball, and `pi update --extensions` cannot move a local source.

After a push, and after any in-scope publication, finish the handoff in the checkout: rebuild the changed packages, mirror changed shared skills, run `npm run pi:status -- --strict`, then `/reload` and exercise the changed behavior. `npm run pi:status` reports each registered source, whether it resolves to this checkout, the manifest version, the loaded artifact and build staleness without reading the registry; pair it with `npm run release:status` for npm state. Report the commit, version, registry outcome, reload, and observed behavior. A build that nobody loaded is not a verified handoff. npm consumes script flags it recognizes, so the `--` separator is what makes strict mode work; without it npm takes `--strict` as its own config and the script runs without strict mode, leaving only npm's `Unknown cli config "--strict"` warning, which `--silent` suppresses.

Registering a machine from npm instead (`pi install npm:@abhishek944/<package>@<version>`) is a user decision: it changes global Pi configuration and makes publication a prerequisite for local use. This skill does not switch an existing installation. Steps and failure modes are in `docs/RELEASING.md` under "After the push: sync the local Pi installation".

## Boundaries

This skill is guidance, not a trust boundary. Never publish locally, supply an OTP, create a token, change npm account permissions or other settings beyond the exact bounded publisher entries above, bypass or alter the `npm-publish` reviewer gate, or ask the user for a secret as part of workflow publishing. OIDC trusted publishing replaces long-lived credentials. Never put tokens or secrets in the repository, a workflow file, or task notes.

For release details and the exact human-owned bootstrap steps, read `docs/RELEASING.md` in the Astack repository. It describes the same standing setup authority; account ownership, user-owned 2FA approvals, and first publishes remain with the user.
