---
name: astack-version-sync
description: "Synchronize Astack version identity across the checkout, GitHub main, the npm registry and this machine's global Pi installation: bump changed units, verify, commit and push, publish eligible packages through the documented trusted-publisher workflow, and reconcile registered extensions. Use when asked to make Astack, npm or global Pi extension versions match, or to finish a release handoff."
compatibility: Requires the Astack checkout, pi-tasks tracking, GitHub CLI authentication for workflow dispatch, and npm. Live trusted-publisher work needs the user's own signed-in browser.
---

# Astack version sync

One outcome: every applicable version agrees across the four places that can disagree. Astack is a container of independently versioned units, so "match" always means the same package's own version agrees everywhere it appears, never that several units share one number.

Before replying to the user, follow the global `talk-human` skill. `release-status` and `docs/RELEASING.md` own publication semantics, the trusted-publisher boundary and the post-push local Pi steps; this skill sequences them into one reconciliation and adds the matrix below.

## The four sources

| Source | Read it with |
|---|---|
| Checkout | `packages/<name>/package.json` version, and `git rev-parse HEAD` |
| GitHub `main` | `remote.version` and `remote.commit` from `npm run release:status -- --format json` |
| npm | `registry`, `distTags.latest` and `publishedVersions` from the same report |
| Global Pi | `npm run pi:status -- --format json`: registered source, resolved path, manifest version, loaded artifact |

Pass flags after `--`; without it npm consumes `--strict` and the command silently runs without it. Treat `unavailable` and `check-failed` as unknown state, never as agreement.

## Unit classes

Classify each unit before changing it, because a bump or a publish that ignores its class desynchronizes another unit.

| Class | Recognized by | Invariant |
|---|---|---|
| Publishable package, checkout-registered | in the `release-status` allowlist, `private` not set, and `pi:status` resolves it to this checkout | checkout = `main` = npm, and the global entry loads this checkout's build at that same version |
| Publishable package, npm-registered | `pi:status` shows an `npm:` source | the installed version follows npm, so publication is a prerequisite for local use |
| Publishable package, unregistered | listed under `unregistered` in `pi:status` | checkout = `main` = npm; report the global side as not registered instead of inventing a registration |
| Private unit | root `package.json`, `skills/pi-herdr-skills`, `services/*` | no registry counterpart: sync checkout = `main`, and say npm and global are not applicable |
| Third-party npm entry | `npm:pi-web-access`, `npm:@narumitw/pi-usage` | outside Astack sync: never repin, reinstall or compare it against a checkout package |

`packages/pi-web-access` is a first-party fork published as `@abhishek944/pi-web-access`, while this machine stays registered to upstream `npm:pi-web-access`. That is two identities, not a mismatch to repair.

## 1. Preflight

- Confirm repository root, `git rev-parse HEAD`, `git status --short`, `git branch --show-current` and `git worktree list`.
- Treat another worktree, a running release worker, or uncommitted work you did not create as another owner's. Stage explicit paths only.
- Confirm what the next steps need: `gh auth status` for a dispatch, npm `>= 11.5.1` for the pack check (otherwise `--no-pack`), and a clean package directory per publish target.

## 2. Inventory

```bash
npm run release:status -- --format json
npm run pi:status -- --format json
git ls-remote origin refs/heads/main
```

Scope with `--package <name>`, gate with `--strict`, and keep the JSON: it carries the exact version, commit and blocker names the later steps need.

## 3. Classify each gap

| Evidence | Gap | Action |
|---|---|---|
| `local-ahead`, no blockers, clean package, `main` matches | an unpublished version already committed and pushed | publish it (§6) |
| `dirty-tree` | the bump or edit is uncommitted, so the built commit would not contain it | commit it first |
| `local-ahead` but `remote` does not match local | committed, not pushed | push it |
| `registry-ahead` | npm has a version newer than this checkout | stop that unit: pull or rebase and re-inventory; never answer it by lowering a version |
| `version-published` | npm name/version pairs are immutable | record it as already satisfied, not as a retry |
| `unpublished` | first publish needs a human bootstrap | report it; trusted-publisher setup cannot bootstrap a package |
| `in-sync` in every column | nothing to do | report agreement |
| Pi reports `external-source`, `build-stale`, `artifact-missing`, `dirty-package` or `source-missing` | what Pi loads is not the pushed commit | §7 |

## 4. Bump only the units this task changed

- Update the version in `packages/<name>/package.json` and the same fields in that package's own `package-lock.json` (lockfile root and `packages[""]`). A unit without a lockfile has nothing else to update.
- Never move another package's version, add a workspace, or share one number across units.
- The private root `package.json` carries a container identity only. Bump it for a container-level change when the request calls for it, and report it as having no npm or global counterpart.
- `skills/pi-herdr-skills` versions through its manifest snapshot, not a release; §7 covers its steps.

## 5. Verify, commit, push

- Run the checks the change set needs: that package's `typecheck`, `build` and pack dry run, or root `npm run check`, plus `npm run check:skills` after any skill edit.
- Commit through the `commit` skill with explicit paths. Push only under an explicit push request, through the `push` skill.
- Re-inventory on the pushed commit. A blocker-free `local-ahead` is the first point at which a valid publish target exists; a `dirty-tree` that survives the commit means the bump is not in it.

## 6. Publish eligible packages

Follow `release-status` for the boundary and `docs/RELEASING.md` for the states. Per target, from a report on the pushed commit:

```bash
node scripts/release-status.mjs --verify-target --package <dir> --version <version> \
  --commit <40-character-sha> --format json
gh workflow run publish.yml --repo abhishek944/astack --ref main \
  -f package=<dir> -f version=<version> -f commit=<40-character-sha>
```

One dispatch per package; never fold several packages into one run. Verify on the registry (`npm view <name> version`, `npm view <name> dist-tags`), not from the run's own conclusion, and expect a short processing delay before a new version is readable. A run that ends without the version on the registry is a diagnosis step from the workflow log, not a reason to redispatch identical inputs.

## 7. Reconcile the global Pi installation

- Changed a checkout package: install and build it, run `npm run pi:status -- --strict`, then `/reload` in the running Pi and exercise the changed tool or command. A build nobody loaded is not a handoff.
- Changed shared skills: run `skills/pi-herdr-skills/scripts/install.sh` (it backs up conflicting copies), update `skills-manifest.json` for every changed or added file, and pass `npm run check:skills` plus `scripts/check-repo.sh --skill <name>`. Never force a locally edited copy.
- npm-registered extension: `pi update --extensions` is the only path, and switching a host between checkout and npm registration is a user decision rather than a sync step.
- Unregistered package: register nothing. Changing this machine's global Pi configuration is not implied by version sync.
- Third-party entries: leave them alone.

## 8. Continue until synchronized or blocked

Re-inventory after each change set and continue while a safe, authorized step remains.

- No polling timers, no sleeping on a workflow, and no resubmitting unchanged inputs. Each retry follows a verified cause from a log or a registry read.
- `blocked` is only for a user decision (attaching their own signed-in browser, an account owner answering a security prompt, choosing a registration layout) or another agent's output. A workflow still running is an active wait, not a block.
- An obstacle nobody can clear yet stays active and reported with the exact dependency.

## 9. Trusted publishers and security handoffs

- `ENEEDAUTH`, or an OIDC "package not found" failure, means the publisher entry does not match. Check owner `abhishek944`, repository `astack`, workflow `publish.yml`, environment `npm-publish` and the `npm publish` action before changing anything.
- Setup or correction runs in the user's own signed-in browser under the bounded authorization in `release-status`: confirm the exact account and package page, inspect existing entries, and change only the specified publisher. Never delete or replace an entry, and never touch other npm or GitHub settings.
- Never publish locally, create or read a token, OTP, recovery code or password, switch accounts, or drive an isolated browser as if it were the user's signed-in one. When the live browser is not attached, report that exact dependency and ask through the decision workflow instead of substituting another browser.
- npm raises its own security-key prompts. Hand each one to the user: stop driving, name the blocked package and operation on a decision page, state that the user completes it in their own browser and shares no code or password, then resume from the browser state and read the saved entry back before continuing.

## 10. Report

One row per unit: unit, class, checkout, `main`, npm, global Pi, gap, and the action taken or the blocker. Keep package names, versions, the commit, dispatch URLs, registry reads, reload and observed behavior as explicit evidence, and state which units are synchronized and which are not. A green workflow, a local build or an unchanged report is never evidence of full synchronization on its own.
