# Migration record

Astack was created on 2026-11-03 by importing every maintained first-party repository from `/Users/abhishektatikella/Documents/pi-extensions`. Original repositories were left untouched; each unit below retains its own history, tags, manifests, licenses, and third-party notices.

## Imported units

| Source repository | Prefix | Source HEAD | Commits | Release tags | Import commit |
|---|---|---|---|---|---|
| `abhishek944/pi-ask` | `packages/pi-ask` | `8526c84a0ee7a45663069c0ad41f7076ba461d66` | 10 | 6 | `3c8527a2dab3` |
| `abhishek944/pi-classifier` | `packages/pi-classifier` | `9242276690fcfa356c188aaaae58ed244c43ee10` | 7 | 5 | `84df5a796b2a` |
| `abhishek944/pi-decisions` | `packages/pi-decisions` | `b6ad702aa063a538936c3424efd46f1d1b39a536` | 1 | 0 | `6cb44ad4436f` |
| `abhishek944/pi-firstmate` | `packages/pi-firstmate` | `4645a868e2c9db9fb7b2fd5dac4ecfe28e8e6443` | 2 | 0 | `eaf7ba8f88fd` |
| `abhishek944/pi-herdr` | `packages/pi-herdr` | `52ac1c74f5165211f03b8f7e54fd3f4f8038566a` | 1 | 0 | `0c2ae4f0dd16` |
| `abhishek944/pi-image-gen` | `packages/pi-image-gen` | `5c4ede42e25d8e4e269370149b06fd661db5f60c` | 18 | 13 | `c17e67fdad0b` |
| `abhishek944/pi-loop-monitor` | `packages/pi-loop-monitor` | `9d8a4561c85ab3b085301bca4b33d1c70fad7b57` | 17 | 12 | `a28b6a3b146d` |
| `abhishek944/pi-tasks` | `packages/pi-tasks` | `6686f2a75b0364fc5104c2693079f07d2a69945f` | 30 | 21 | `40550a02ee20` |
| `abhishek944/pi-herdr-skills` | `skills/pi-herdr-skills` | `dada6f0d762a7bf9e4245ffaa033941427243417` | 18 | 8 | `a8d1d9b66731` |
| `abhishek944/pi-slack` | `services/pi-slack` | `3d276193498dd0821990c43d76b2182df15d3b63` | 1 | 0 | `5e16ec9b5540` |

## Method

For each source, the committed history was imported with:

```bash
git remote add src-<repo> <local checkout>
git fetch --no-tags src-<repo> refs/heads/main:refs/remotes/src-<repo>/main
git fetch --no-tags src-<repo> 'refs/tags/*:refs/tags/<repo>/*'
git merge --allow-unrelated-histories --no-commit -s ours refs/remotes/src-<repo>/main
git read-tree --prefix=<prefix>/ -u refs/remotes/src-<repo>/main
git commit -m "chore: import <repo> history from abhishek944/<repo>@<sha>"
```

Original commits, authors, dates, and tag objects remain reachable. Release tags are namespaced per source (`pi-ask/v0.4.4`) to avoid collisions. The remotes `src-<repo>` point at the corresponding GitHub URLs so history can be fetched again, but their push URLs are set to `no_push` to prevent accidentally pushing monorepo history to a package repository. Nothing was pushed.

## Post-import consolidation

On 2026-11-03, after the history import, `packages/pi-ask` was consolidated into `packages/pi-research` under the identity `@abhishek944/pi-research`. The new package carries the pi-ask changelog and continues to expose the one-shot `/ask` command, the reusable read-only guard, and the settings-only native Durable extension. The guard keeps its original `pi-ask:guard:*` event names, protocol version 1, `PiAskGuard` exports and `pi-ask.state` document kind so existing callers and stored Durable state stay compatible. The imported `abhishek944/pi-ask` row above remains the historical import record; the published npm `@abhishek944/pi-ask` package still installs but is superseded here.

The `research`, `read-flows`, and `design-council` skills moved from `skills/pi-herdr-skills/skills/` into `packages/pi-research/skills/`. They are no longer part of the shared skill installer or its checksum manifest, and their global copies were removed to avoid duplicate discovery. `packages/pi-loop-monitor` now declares `@abhishek944/pi-research` as its optional guard peer; its `pi-ask:guard:*` wire literals are unchanged for compatibility.

Also on 2026-11-03, the shared skill source was split by ownership. `archify` and `visual-explainer` moved into the new skill-only `packages/pi-visuals`; `agent-review`, `awesome-logging-standards`, `codebase-design`, `no-arbitrary-limits`, `no-unit-tests`, and `security-audit` moved into the new skill-only `packages/pi-review`; `model-routing-policy` moved into `packages/pi-herdr/skills/`. Payloads keep their names, instructions, helpers, licenses, and provenance, and the two new packages register no extension code or tools. `here-now` was retired from active source and global installs, while the independent here.now backend in `pi-decisions` was left untouched. `skills/pi-herdr-skills` then owned seven skills (`browser-use`, `commit-and-merge`, `computer-use`, `implement`, `retro`, `talk-human`, `ui-ux-testing`), and the matching global copies of the moved skills were removed so each name has one active source. The legacy `~/Documents/pi-extensions/pi-herdr-skills` checkout received the same removals without migrating its other stale skills.

On 2026-11-04, `ui-ux-testing` moved from `skills/pi-herdr-skills/skills/` into `packages/pi-review/skills/` and became a read-only audit. The skill inspects, captures evidence and reports verified defects with reproduction, severity and suggested fixes; it does not edit production source, implement findings or delegate implementation. The caller owns which findings are in scope, fixes, delegation through `implement`, and final verification, while the auditor may recheck requested fixes read-only. The visibility reference moved unchanged. `skills/pi-herdr-skills` now owns six skills (`browser-use`, `commit-and-merge`, `computer-use`, `implement`, `retro`, `talk-human`), and the global `ui-ux-testing` copy was removed so the package is the single active source.

`pi-herdr` now bundles both its `herdr` coordination skill and the editable `model-routing-policy` skill, and `packages/pi-herdr/package.json` ships both skill directories. The configured `git:github.com/abhishek944/pi-herdr` checkout received the same skill addition so the active install matches the Astack source.

On 2026-11-17 the post-implementation UI workflow evolved without reopening the audit boundary. `ui-ux-testing` gained the pipeline position, spacing and design-system coverage, `ui-conventions`-based component consistency, `ui-copy` review of interface text, a fix class per finding and an explicit functional-verification dependency. A separate disposition workflow was added in `pi-review`: it auto-fixed only clear in-scope defects that contradict the repository's existing design system, or flagged a user-specified UI scope through `ui-ux-grill-me` so the user chooses, modifies or skips before any fix. Flag mode was progressive by default: each decision branch was presented as soon as its own evidence was verified and its dependencies resolved, the returned decision URL was shared immediately, and the remaining read-only audit kept running, so the user did not wait for the whole audit or a synthesis report before the first choice. Every fix was rechecked at runtime by an owner other than the fix author. `implement` gained a narrow hand-off: a UI-changing implementation sent its changed surface to that workflow in auto-fix mode after functional verification, unless the user opted out or asked for read-only review. A user-named UI review with no prior implementation ran flag mode instead and stayed read-only until the user selected an option or authorized a repair. `implement` is a shared-installer skill, so its repository and global copies were synchronized and its manifest checksum updated in the same change.

The two UI workflows were later consolidated into the single `ui-ux-testing` skill in `packages/pi-review`. Its review mode is read-only, and its authorized post-implementation fix-or-flag mode carries the auto-fix, progressive flag decisions, scoped user authorization and independent runtime recheck rules. The old separate skill directory and name were retired. The rendered-contrast protocol and its fresh-paint evidence rules were preserved, and an outer-frame edge protocol was added after the W12/T29 investigation showed that a visible four-pixel rail inset could be missed when no case named the bottom edge or corners. All cross-references, the repository and global `implement` copies, and the shared-skill manifest checksum were updated in the same change.

## Working tree

After the history import, each source working tree was copied over its prefix, excluding `.git`, `node_modules`, `var`, `.pi`, `.verify`, `generated-sprites`, `tsconfig.tsbuildinfo`, `*.tgz`, OS files, Slack plist backups, generated Herdr type files, and gitignored `dist` output. This preserved tracked `dist` for `pi-firstmate`, `pi-herdr`, `pi-decisions`, and `pi-tasks`.

Uncommitted source changes were kept as **uncommitted changes** in Astack, not migration commits:

| Source | Status entries preserved |
|---|---|
| `pi-firstmate` | 10 |
| `pi-herdr` | 7 |
| `pi-herdr-skills` | 17 |
| `pi-tasks` | 5 |

Run `git status` to review them.

## Excluded repositories

- `pi-web-access` was originally excluded as third-party. Under explicit user direction, its existing `abhishek944/pi-web-access` fork is now maintained at `packages/pi-web-access`, imported from upstream `4427fb2044adcd176ced091dc82ff787f3b039ff` (manifest 0.48.0). Its MIT attribution, independent lockfile and original npm identity are preserved. This source import does not move existing data, replace the global npm install, or authorize first-party publication; see `packages/pi-web-access/ASTACK.md`.
- `pi-sandbox` — first-party repository, retired on 2026-11-03 under explicit user authorization. Local HEAD matched `origin/main` at `24a34e798df4833d6c3ac661a2ed15ab2b1eb398`, the worktree was clean, and `gh repo view` confirmed owner `abhishek944`, `isFork: false`. The remote `abhishek944/pi-sandbox` and the local checkout were deleted after a verified backup at `../pi-extensions/var/migration-backups/pi-sandbox-20261103T152831Z/`:
  - `pi-sandbox.git.bundle` — complete history, `sha256 38779cf7cb25d5f4d92425f834b56c271d04bd8e801cf2d7d965b72a9be0f37f`
  - `pi-sandbox-worktree.tar.gz` — working tree including `.git` and `dist`, `sha256 4a93d38c3d99cc0fc3ad1faf2006a887ef521c429dd1d106fc747b374ff1621c`
  - Restored on 2026-12-24 into `packages/pi-sandbox` from that verified backup (both hashes matched); 0.2.0 adds the Google Cloud Run Jobs provider alongside E2B.
  - `git bundle verify` reported a complete history; a clone from the bundle matched the source worktree and tag `v0.1.1`.

On 2026-12-04 the browser stack was consolidated onto Browser Use. The Aside browser integration and the OpenCode Browse integration were retired: the managed `aside-browser` and `opencode-browse` skills, `packages/pi-herdr/assets/browser-extension/` and its Browse MIT notice, the `chrome-devtools-mcp` provisioning dependency, and every `excluded`/`none`/`both` browser-selection branch were removed. A new managed `browser-use` skill replaces them, and it is the only browser backend: `--browser browser-use`. In isolated mode `pi-herdr` now starts a task-owned headless Chrome/Chromium/Chrome for Testing instance on a private profile, pins a task-scoped `browser-use --cli-mcp` server to that browser's DevTools websocket with `BU_CDP_WS`, and keeps harness state under `<taskDir>/browser/` plus a short per-task runtime directory under `PI_HERDR_BROWSER_HOME` (browser-harness refuses a Unix socket path beyond 103 bytes). Because the endpoint is explicit, Browser Use cannot silently fall back to the user's own Chrome; running mode reaches that browser only through a configured server and explicit live authorization. `ui-ux-grill-me`'s viewport capture helper was rewritten for the 1.0 CLI, whose 0.x `open`/`eval`/`screenshot`/`--session` subcommands are gone, and its per-owner isolation now uses `BU_NAME`. Existing user profiles, cookies, browser data and unrelated edits were left untouched, and no cloud account, credential transfer or profile sync was introduced. Setup reports the `browser-use` CLI it finds and never installs it, launches a browser or registers an MCP server; the CLI stays user-installed at an exact pin.

On 2026-12-04 computer use became opt-in in setup. `scripts/setup.sh` gained `--computer-use`, and a flagless run now installs no Cua Driver, registers no `cua-driver` MCP server, reads no permission status, and neither installs nor verifies the managed `computer-use` skill; it reports those rows as opt-in instead of failing. Opt-in is per invocation: nothing is written to or read from `env.sh` for it, so an earlier `--computer-use` run does not enable a later flagless one, and no `--no-computer-use` counterpart is needed because the absence of the flag is already the opt-out. `skills/pi-herdr-skills/scripts/install.sh` and `check-repo.sh` follow the same rule, and an unselected `computer-use` is reported `NOT SELECTED` so `npm run check:skills` passes with fifteen managed skills and verifies sixteen only when it is passed `--computer-use`. The change is limited to installation, verification and documentation: an existing Cua Driver, `cua-driver` MCP entry, launcher script and the `computer-use`/`cua-driver` skill payloads are untouched, and a default run never removes them. `--desktop` stays a separate opt-in for the private Linux desktop.

On 2026-12-04 the shared skill set gained `astack-version-sync`, which turns the existing release tooling into one reconciliation across the checkout, GitHub `main`, the npm registry and this machine's global Pi installation. It classifies every unit before acting: a publishable package that is checkout-registered, npm-registered or unregistered; a private unit such as the root manifest, `skills/pi-herdr-skills` or `services/*` with no registry counterpart; and third-party npm entries such as `npm:pi-web-access` and `npm:@narumitw/pi-usage`, which stay outside Astack sync. Corresponding versions must agree per unit, never one shared number. `release-status` keeps ownership of publication semantics, the read-only checks, and the bounded trusted-publisher authorization, and now points at the new skill instead of duplicating it; `docs/RELEASING.md` keeps the release-state tables. The skill is mirrored to `~/.agents/skills/astack-version-sync` and recorded in `skills-manifest.json`, so `npm run check:skills` now passes with sixteen managed skills by default and seventeen with `--computer-use`. No package version, credential, registry entry or global Pi registration was changed by adding it.

On 2026-12-04 the leftover browser backend selection was removed from setup. Browser Use had already replaced every other integration, so the selector no longer chose anything: `scripts/setup.sh` no longer accepts `--browser`, `scripts/lib/setup/steps.sh` no longer writes the `ASTACK_BROWSER` comment or export to `env.sh`, and `skills/pi-herdr-skills/scripts/install.sh` and `check-repo.sh` no longer resolve or validate a backend from `--browser`, `$ASTACK_BROWSER` or `env.sh`. The managed `browser-use` skill is always installed and verified with the rest of the managed set, and regenerated `env.sh` files keep only `ASTACK_HOME` and the user-local `PATH` entry. `--computer-use`, `--without`, `--skip browser`, package registration and every other generated environment line are unchanged.

On 2026-12-05 usage statistics became opt-in in setup. `scripts/setup.sh` gained `--usage-stats`, and a flagless run now installs, builds and registers neither `packages/pi-stats` nor `npm:@narumitw/pi-usage`; it reports both rows as opt-in instead of silently adding them. `pi-stats` joins the local install/build/register set only for a run that opted in, and `scripts/lib/setup/configure.mjs` gained `--npm-source` so setup can add the third-party `npm:@narumitw/pi-usage` entry only when no entry for that package name exists; a bare, pinned or filtered existing entry is never replaced, reordered or removed. Opt-in is per invocation: nothing is written to or read from `env.sh`, so an earlier `--usage-stats` run does not enable a later flagless one. The change is limited to installation, registration, verification and documentation: an existing registration, `<agent-dir>/pi-stats/usage.sqlite`, `<agent-dir>/pi-stats/identity.json` and `<agent-dir>/pi-usage.json` are untouched, no registration was removed, and turning one off stays the user's own `pi remove` decision. `--skip packages` reports both rows as skipped and `--no-config` builds without registering.
