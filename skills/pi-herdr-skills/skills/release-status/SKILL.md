---
name: release-status
description: "Check Astack npm release drift and explain the explicitly authorized publishing and bounded trusted-publisher setup workflows. Use when asked about package release readiness, version drift, trusted publishing, or publishing Astack packages."
---

# Astack release status

Use this skill for Astack release questions. The repository is a container of independently versioned packages; never treat it as a workspace or publish several packages as one transaction.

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

The user's explicit authorization is required before any dispatch. Authorization may name one exact package and version or define an explicitly bounded batch, such as publishing all eligible extensions. Drift reports, tags, branch pushes, status checks, and agent inference never authorize or start a publication. When the user authorizes a specific target or a bounded batch, the assistant may dispatch the workflow itself instead of handing the step back to the user.

For each target, re-run the read-only status check from the checkout that will be dispatched and resolve the exact `package`, `version`, and full immutable 40-character `commit`. For a bounded batch, include only packages inside the authorized scope that have no blockers; exclude unpublished bootstrap cases, `version-published`, `registry-ahead`, `check-failed`, `dirty-tree`, `private-skipped`, and unavailable lookups. A fresh report resolves targets; it is not authorization by itself. Verify each target with:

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

Use the remote ref that contains the workflow; `main` is the normal ref. Confirm the returned run URL. For a batch, repeat target validation and dispatch once per eligible package; one authorization can cover several dispatches, but each run publishes exactly one package at one commit. Do not let a blocker on one package loosen the checks for another. Report per-package version, commit, run URL, outcome, and any skipped or blocked reason. If the authorization wording is open-ended or its scope cannot be resolved from fresh status, ask for a precise boundary before dispatching.

## Trusted-publisher setup

Publisher registration is account setup, not publication. The user may explicitly authorize the assistant to add npm GitHub Actions trusted publishers in the user's signed-in browser only for the exact six already published packages named in that authorization. A drift report, a publication authorization, or a general setup request does not grant this authority. Follow `browser-testing` and then `aside-browser` for signed-in work: resolve the active account and profile, start on the real npmjs.com package page, and inspect existing trusted publishers before making a change.

For each target, resolve the exact package directory from the user's authorization and confirm it is in the publish allowlist, then use the read-only `npm run release:status -- --package <package-directory> --format json` check to confirm the registry state. Never infer a new target from drift. For a package that already exists on npm, add or confirm only the GitHub Actions publisher with owner `abhishek944`, repository `astack`, workflow `publish.yml`, environment `npm-publish`, and the `npm publish` allowed action. Read back the saved entry and verify those exact fields. Do not add other publishers, change other npm account settings, delete or replace existing entries, configure GitHub environment reviewers, dispatch `publish.yml`, or publish. If the account or target is ambiguous, or an existing entry is mismatched, stop and hand that exact package back to the user; an existing npm publisher cannot be edited in place.

Use only nonsecret browser observations and `npm trust list <package>` when available. The assistant must never read, request, transcribe, screenshot, log, or store passwords, OTPs, recovery codes, tokens, or other secrets. Stop at any password, 2FA or OTP, consent, recovery, or ambiguous-account prompt; the user completes those approvals in their own session. OIDC remains the only credential used by the publication workflow.

First-publish bootstrap is a separate human-owned action, not part of trusted-publisher setup. npm cannot register a publisher for a package that does not exist, so the assistant must not bootstrap, publish, or test-publish under setup authorization. A newly registered publisher may expire until it completes a successful publish; that fact never authorizes a dispatch. A separate publication authorization is still required.

## Boundaries

This skill is guidance, not a trust boundary. Never publish locally, supply an OTP, create a token, change npm account permissions or other settings beyond the exact bounded publisher entries above, bypass or alter the `npm-publish` reviewer gate, or ask the user for a secret as part of workflow publishing. OIDC trusted publishing replaces long-lived credentials. Never put tokens or secrets in the repository, a workflow file, or task notes.

For release details and the exact human-owned bootstrap steps, read `docs/RELEASING.md` in the Astack repository. It describes the same bounded setup authority; account ownership, user-owned 2FA approvals, and first publishes remain with the user.
