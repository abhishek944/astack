# Astack releases

Astack publishes each package independently. The root is private and has no npm workspaces or shared lockfile. Release status is read-only; publication is a separate GitHub Actions run started only by an explicit workflow dispatch, either by a user or by an assistant acting under the user's standing Astack publication authorization within the current task's scope.

The `astack-version-sync` skill sequences the whole reconciliation across the checkout, GitHub `main`, npm and this machine's global Pi installation. This document stays the authority for release states, publication boundaries and trusted-publisher rules.

## Check release state

From the repository root:

```bash
npm run release:status
npm run release:status -- --format json
npm run release:status -- --package pi-loop-monitor
npm run release:status -- --strict
```

The command reports the local version, npm `latest` and dist-tags, published versions, the GitHub `main` manifest version compared with npm, the expected `<package>/v<version>` tag as information, package-local uncommitted files, and the `npm pack --dry-run --ignore-scripts --json` identity of the current artifacts. It never publishes. Plain drift exits `0`; `--strict` exits nonzero when any package has a blocker or a requested remote check is unavailable. Use `--no-pack` or `--no-remote` to skip those checks.

The local pack check requires npm `>= 11.5.1`. npm 10.9.4, bundled with Node 22.21.1, does not list `ignore-scripts` in its `pack` command parameters and can still run a package's `prepare` script despite the flag; the published npm 11.5.1 tarball does list it. Runtime fixtures exercised 10.9.4 and 11.17.0; the 11.5.1 floor is based on that published-source evidence, not an arbitrary stricter cap. The CLI checks the npm version before any local pack and fails closed with a clear error on older npm. Use `--no-pack` on that runtime, or upgrade npm. The GitHub Actions workflow upgrades npm to 11.5.1 before packing.

Common states:

| State | Meaning |
| --- | --- |
| `in-sync` | The local version is published. |
| `local-ahead` | The local version is not published; check the worktree before releasing. |
| `unpublished` | The package name is not on the registry; a one-time bootstrap is required. |
| `registry-ahead` | A published version is newer than the local version. Investigate before publishing. |
| `dirty-tree` | The package directory has uncommitted tracked or untracked files. |
| `check-failed` | Registry metadata, local Git state, package metadata, or the package dry run could not be verified. |
| `private-skipped` | The unit is private or not in the publish allowlist. |

A package is publishable only when it has no blockers. A published local version is always a blocker: npm name/version pairs are immutable. Tag state is reported as `head`, `behind`, or `missing`, but a tag is informational and never blocks publication; the workflow publishes the exact supplied commit.

### Remote Git comparison

The CLI resolves `refs/heads/main` with `git ls-remote` and reads each package manifest from that exact commit through `raw.githubusercontent.com`. It does not fetch, clone, check out, or mutate any local or remote Git ref. Credentials are not used. `--remote-repo` and `--remote-base-url` override those read locations for local mocks.

The separate `REMOTE/NPM` column reports:

| State | Meaning |
| --- | --- |
| `in-sync` | The `main` version is published and not older than npm. |
| `remote-ahead` | The `main` version is not published and is newer than npm. |
| `npm-ahead` | npm contains a version newer than the `main` manifest. |
| `remote-unpublished` | npm has no package entry for that name. |
| `no-remote-manifest` | The manifest is absent from the resolved `main` commit, either as a local `ENOENT` or an HTTPS raw-content `404`. |
| `unavailable` | Git lookup, HTTPS transport, redirect, incomplete response body, or any other raw-content HTTP status failed. JSON includes `errorKind` and `status` where available; this is not treated as no drift. |
| `check-failed` | The remote manifest could not be parsed, or its name/version could not be verified. |
| `skipped` | The check was disabled with `--no-remote` or the unit was skipped. |

Remote state does not change local `publishable`, but it is reported separately and makes `--strict` fail when it is `unavailable` or `check-failed`.

## Version bump and pushed commit

A publication builds one exact commit that already exists on the remote ref, so the bump and the push come first:

1. Bump only the packages the task changed: the version in `packages/<name>/package.json` and the same version fields in that package's own `package-lock.json`, both the lockfile root and its `packages[""]` entry. Packages are independently versioned, so one package's bump never moves another's version.
2. Run that package's own lifecycle checks as described in the root `AGENTS.md` verification section, or the root `npm run check`. A `release:status` pass here is optional and reports `dirty-tree` while the bump is uncommitted; that state is expected for work in progress and is not a release blocker in itself.
3. Commit through the `commit` skill with explicit paths, then push through the `push` skill. Both are separate authority from publication, and a push is not a release.
4. After the bump is committed, run `npm run release:status -- --package <name> --format json` from the checkout you will dispatch from and require `local-ahead` with no blockers. This is the first point where a blocker-free report is possible: a `dirty-tree` blocker that survives the commit means the bump is missing from it, and the workflow would build a commit that does not contain it.

Only once the pushed commit reports cleanly does a package become eligible for `--verify-target` and a dispatch.

## Publish with GitHub Actions

The workflow is `.github/workflows/publish.yml`. It has no automatic triggers. Drift detection, tags, branch pushes, status checks, and agent inference cannot start a publication.

The user has given standing authorization for Astack package publication, including a single eligible package, without repeated permission. Publication must be within the current task's scope and must not conflict with stronger or more specific instructions; a read-only status request does not itself request publication. The user may select **Run workflow**, or the assistant may dispatch it. For each target, the assistant must re-run release status, resolve the exact package, version, and immutable commit from that report, and validate the target with `node scripts/release-status.mjs --verify-target --package <package> --version <version> --commit <40-character-sha> --format json`. Include only in-scope packages with no blockers; skip and report unpublished bootstrap cases and blocked packages. The dispatch inputs are:

| Input | Meaning |
| --- | --- |
| `package` | Exact directory name under `packages/`, such as `pi-loop-monitor`. |
| `version` | Exact version in that directory's `package.json`. |
| `commit` | Full immutable 40-character Git commit SHA to build and publish. |

The standing authorization is not an automatic trigger; the workflow dispatch is the execution step. For an in-scope eligible target, the assistant runs:

```bash
gh workflow run publish.yml --repo abhishek944/astack --ref main \
  -f package=<package-directory> -f version=<exact-version> -f commit=<full-40-character-sha>
```

Use the remote ref that contains the workflow; `main` is the normal ref. Confirm the returned run URL. For a batch, repeat target validation and dispatch once per eligible package; the standing authorization can cover several dispatches, but each run publishes exactly one package at one commit. Report each package's version, commit, run URL, outcome, and any skipped or blocked reason. Do not expand the task's scope from drift alone. The `npm-publish` environment provides an optional second human gate: configure required reviewers in GitHub repository settings before relying on it. The workflow checks out only that commit, verifies the manifest and registry state, installs and builds dependencies inside that package only, verifies `npm pack --dry-run --ignore-scripts --json` against the fresh build, then runs `npm publish --access public` with OIDC trusted publishing. It uses `contents: read` and `id-token: write`; it does not use `NODE_AUTH_TOKEN`, an OTP, or a long-lived npm token.

The workflow publishes one package per run. A failed or blocked package does not imply anything about other packages. Reruns with the same inputs stop if the version is already published.

After the run finishes, verify the outcome on the registry rather than from the run's own success message, for example `npm view <name> version` and `npm view <name> dist-tags`. Record the per-package version, commit, run URL, and the observed registry state. A matching version in the registry is immutable, so it is a stop condition and never a reason to retry.

## After the push: sync the local Pi installation

A push, a publication, and an update of the Pi installed on this machine are three separate actions. A push makes a commit available; `publish.yml` puts one package version on npm from that exact commit; neither one changes what the Pi processes on this machine already have loaded.

The global Pi here registers the Astack packages by checkout path (`~/.pi/agent/settings.json` entries such as `../../Documents/astack/packages/pi-tasks`). Pi loads a local source from the resolved path without copying, so `pi update --extensions` cannot move it and a published npm version never reaches it. What Pi runs is that checkout's `pi.extensions` entry at the commit the checkout is on: normally `dist/` (built), while `pi-classifier` and `pi-research` load `src/` directly. `packages/pi-web-access` is the exception: the global entry stays the upstream `npm:pi-web-access`, and the scoped `@abhishek944/pi-web-access` publication exists for consumers, not for this installation.

After a push, hold this identity chain and check it instead of assuming it:

```text
release commit = the checkout commit the local Pi resolves = the commit publish.yml builds = a fresh local build of that same source
```

### Steps

1. Confirm the checkout. `git rev-parse HEAD` must be the pushed commit, `git status --short` must be clean for the changed packages, and `git ls-remote origin refs/heads/main` must report the same commit. If the push came from another checkout or worktree, fast-forward this one with `git pull --ff-only` instead of editing around the difference.
2. Install and build every changed package (`npm ci` then `npm run build` in the package; `npm run verify` at the root installs and builds every unit). Pi keeps serving the previous `dist/` until this succeeds, so a source edit alone is not a handoff.
3. Mirror changed shared skills (`skills/pi-herdr-skills/scripts/install.sh`), update `skills-manifest.json` for the changed files, and pass `npm run check:skills`. Follow the root `AGENTS.md` handoff rules for conflict backups and installed copies.
4. Publish the changed packages through `.github/workflows/publish.yml` only when publication is inside the current task's scope, using the `release-status` skill's checks: a blocker-free `local-ahead` report on the pushed commit, `--verify-target`, then one dispatch per package. A push never publishes anything by itself.
5. Verify what this machine will load: `npm run pi:status` (`npm run pi:status -- --strict` for a nonzero exit, `-- --format json` for tooling, `-- --package <name>` to scope). npm swallows script flags it recognizes, so the `--` separator is required; without it npm takes `--strict` as its own config and the command runs without strict mode, leaving only the `Unknown cli config "--strict"` warning, which `--silent` suppresses. The report covers the checkout commit, every registered package source, whether it resolves to this checkout, the manifest version, the loaded artifact, a build-older-than-source signal, and package dirtiness. It reads only local configuration and files; use `npm run release:status` for the registry side.
6. Run `/reload` in the running Pi, or restart it: a process keeps the code it loaded at startup. Then exercise the changed tool, command, or behavior and state the observed result. A build that nobody loaded is not a verified handoff.
7. Report the chain: commit, per-package version and registry state, the reload, and the behavior you exercised. Keep a package out of the report if its own checks did not pass.

### When the chain breaks

| `npm run pi:status` shows | Meaning | Action |
| --- | --- | --- |
| `external-source` (`other local`) | `settings.json` registers a different checkout or copy, so this checkout is not what Pi loads | Re-register this checkout with `bash scripts/setup.sh`; `SETUP.md` owns registration and config preservation |
| `build-stale` | Source is newer than the built artifact | `npm run build` in that package, then `/reload` |
| `artifact-missing` | `dist/` was cleaned, never built, or the manifest entry is wrong | Build the package and check its `pi.extensions` path |
| `dirty-package` | The package has uncommitted or untracked files, so the loaded code is not the pushed commit | Commit the owned change, or restore and rebuild from the pushed commit |
| `source-missing` | The registered path no longer exists | Fix the registration; rebuilding cannot help |
| a registry version that differs from the checkout | Unpublished local changes, or a checkout behind npm | `npm run release:status -- --package <name>`; publish only in-scope eligible packages |

Changed behavior that still looks old after a correct build means the reload did not happen. Re-run `/reload` and exercise the flow again before reporting.

### npm-registered layout

A machine can instead register the published sources (`pi install npm:@abhishek944/pi-tasks@<version>`). Then `pi update --extensions` follows the registry, `pi list` shows npm paths, and `npm run pi:status` reports those entries as `npm`. Two consequences follow: a package must be published before that machine can run it, and local uncommitted edits stop being what runs. Switching an existing installation is a change to the user's global Pi configuration, not part of this workflow, and this repository deliberately registers checkouts (`SETUP.md`, `scripts/setup.sh`), so the checkout layout stays the default.

None of these steps publishes locally, supplies a token or OTP, disables the `npm-publish` environment, or bypasses the trusted-publisher path.

## One-time setup and trusted publishers

Human account access remains required for package ownership and write access, npm 2FA, GitHub environment reviewers, first-publish bootstrap, and correcting a mismatched existing publisher. The user's standing authorization permits the assistant to add the specified Astack GitHub Actions trusted publisher for existing packages, including a single package, when setup is within the current task's scope and no stronger or more specific instruction prohibits it. This setup authority covers only the specified npm publisher entries, not tokens, 2FA approvals, or changes to other npm or GitHub settings. Publication has its own standing authorization and must independently be within task scope.

1. Merge this workflow file to `main` with the filename `publish.yml`. npm requires the workflow to exist before the trusted publisher is registered.
2. In GitHub, create or open the `npm-publish` environment and add required reviewers if a second approval gate is wanted. This is a human-owned security control; an assistant must not change or bypass it.
3. For each in-scope existing package, register the trusted publisher on npmjs.com under the package's **Settings → Trusted publishing → Add trusted publisher**. A human or an assistant under the standing setup authorization may do this. For each target, resolve the exact package directory from the task scope, confirm it is in the publish allowlist, and use the read-only `npm run release:status -- --package <package-directory> --format json` check to confirm registry state; do not expand the task's scope from drift alone. Follow `browser-use` for signed-in work: confirm the exact browser and account with the user, start on the real package page, and inspect existing entries before acting. Live access to the user's own browser is an explicit authorization, not a default.
   - GitHub owner: `abhishek944`
   - Repository: `astack`
   - Workflow filename: `publish.yml`
   - Environment: `npm-publish`
   - Permission: allow publish

   With npm 11.15.0 or newer, the equivalent interactive command is:

   ```bash
   npm trust github @abhishek944/pi-loop-monitor \
     --repo abhishek944/astack \
     --file publish.yml \
     --environment npm-publish \
     --allow-publish
   ```

   After saving, read back the entry and verify the exact package name, owner, repository, workflow filename, environment, and allowed action. `npm trust list <package>` is a nonsecret check when available. The assistant must not add other publishers, change other npm settings, delete or replace existing entries, create tokens, dispatch the workflow, or publish.

   **Attaching to the user's browser.** Setup runs in the user's own already running signed-in browser through the `browser-use` skill's live mode; do not launch a separate isolated browser, create a session, or sign in as the user. Browser Use reaches that browser only while remote debugging is enabled in it, which is the user's own action. Verify the attachment and the active account before the first change, and resolve the exact package page from the task scope. A browser that will not attach, or several plausible profiles, is a decision for the user: ask which account to use through a decision page rather than guessing at one. When the work is delegated, `AgentCreate` with `browser: { mode: 'running' }` from a session whose Browser Use MCP server is already connected attaches the worker to that same browser; running mode never falls back, so a worker that cannot reach the live browser must report it rather than continue in an isolated profile.

   **Security-key and authentication handoff.** Saving a trusted publisher, and some package settings pages, raise a real security-key, consent, or recovery prompt inside the browser. That prompt belongs to the user. The assistant must never read, request, transcribe, screenshot, log, or store a password, OTP, recovery code, or token, and must never ask for one in chat or on a decision page. Handle each prompt as a handoff:

   - Stop driving the page and submit a decision page that names the blocked operation, states that the user completes the prompt in their own browser session, and says not to share any credential or code. Offer a completed option and a cannot-complete-now option, and link the waiting task to the question.
   - On an answer of completed, resume that same operation from the browser state, then read back the saved entry and verify the six fields above.
   - Do not re-request an approval already given. The standing setup authorization already covers the specified entries, so the remaining handoffs are only the prompts npm itself raises, a declined answer, or a genuine scope change.
   - Move to the next package only after the read-back passes for the current one.

   A declined prompt, a mismatched existing entry, or an ambiguous account stops that single package: hand it back exactly, with the fields that did not verify. Retrying an unchanged setup attempt or publish is not recovery; re-read the browser and registry state first. An existing entry cannot be edited in place, so correcting one is a separate user decision and action.

   Repeat for each authorized package, substituting its package name. npm 2FA, write access to the package, and an existing package are actual security gates, not steps to automate away. A newly registered trusted publisher must complete one successful publish soon after registration or npm expires it. That expiry condition alone does not make a test publish or workflow dispatch part of the current task.

4. Bootstrap packages that have never been published. npm cannot register a trusted publisher for a package that does not exist, and this setup authorization never includes an unpublished package. A human publishes the first version manually from that package directory with their own interactive npm 2FA, or uses `npm stage publish` and approves the staged version with 2FA. After the package exists, the standing authorization permits in-scope trusted-publisher setup and later workflow publication, subject to the checks and boundaries above.
5. After a verified OIDC publish, check the registry entry for `dist.attestations.provenance` and run `npm audit signatures`. This is optional hardening once the trusted publisher is known to work; it is not required before the first test publish.

If a publish fails with `ENEEDAUTH`, check the exact workflow filename, `id-token: write`, GitHub-hosted runner, `repository.url`, and trusted-publisher fields before changing anything else. Do not retry an uncertain publish blindly; re-read the registry state first.

The workflow publishes with `npm publish --access public --loglevel verbose` so the real OIDC failure appears in the workflow log. A line such as `npm verbose oidc Failed token exchange request with body message: OIDC token exchange error - package not found` means npm has no trusted-publisher configuration matching the GitHub token; it does not mean the package is absent from the registry. For `publish.yml`, the matching GitHub Actions publisher on each package must use owner `abhishek944`, repository `astack`, workflow filename `publish.yml`, environment `npm-publish`, and the `npm publish` allowed action. Configurations created after 2026-09-03 do not permit direct publishing unless that action is selected. Existing configurations cannot be edited. If bounded assistant setup finds a mismatch, stop and hand that exact package back to the user; deleting or recreating the entry needs a separate user decision and action.

## Repository metadata

Every publishable package declares:

```json
{
  "repository": {
    "type": "git",
    "url": "https://github.com/abhishek944/astack.git",
    "directory": "packages/<name>"
  },
  "publishConfig": {
    "access": "public"
  }
}
```

The exact repository URL and workflow fields matter to npm trusted publishing. Adding a new publishable package requires adding it to the allowlist in `scripts/release-status.mjs`, setting this metadata, bootstrapping it if needed by a human, and registering its trusted publisher under the standing setup authorization when in scope.

No application capacity limits are added by this automation. Git's full 40-character SHA and npm's immutable name/version pair are release-identity requirements, not throughput controls.
