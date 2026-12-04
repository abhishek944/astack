# Astack conventions

Astack is a container repository. Treat each unit as independent unless a task explicitly changes that.

## Unit boundaries

- `packages/<name>` — one publishable Pi package per directory. Keep its `package.json` identity (`name`, `version`, `exports`, `bin`, `files`, `pi`, dependency fields) and its own lockfile, build output, and scripts. Publish from the package directory.
- `skills/pi-herdr-skills` — shared skill source and checksum manifest. Follow its `AGENTS.md`: edits must be mirrored to `~/.agents/skills/` and reflected in `skills-manifest.json` in the same change, verified with `npm run check:skills` (manifest checksums and modes, then global equality).
- `services/pi-slack` — private service. Never add real tokens, env files, config state, or launchd plists with machine paths. Track only placeholder examples.

## Engineering rules

- Do not introduce npm workspaces, root dependency hoisting, project references, path aliases, or shared build tooling without an explicit requirement. Independent install/build/publish is the contract.
- Do not put host-provided Pi packages (`@earendil-works/pi-*`, `typebox`) into `dependencies`; they belong in `peerDependencies`.
- Do not move a package's files out of its directory to share code between packages. Publish shared code as a package instead.
- Do not edit imported history or rewrite tags. Add new commits.
- Keep `var/`, `node_modules/`, build caches, sessions, and secret files out of Git.

## Verification and local Pi handoff

Use non-unit lifecycle checks: `npm run typecheck`, `npm run build`, `npm pack --dry-run` (or `npm run check` at the root), plus `npm run check:skills` after skill changes. Do not add unit tests unless the user explicitly asks for them.

Pi loads the packages registered in `~/.pi/agent/settings.json` from these checkout paths, so source changes are not live until that package's `dist/` is rebuilt and Pi reloads. That registration is checkout-based: `pi list` prints the resolved path, `pi update --extensions` cannot move a local source, and a published npm version never reaches this installation. `npm run pi:status` reports what this machine would load and which commit it comes from. Before reporting an install-affecting change complete:

1. Build every changed package (`npm run build` in the package, or the root `npm run check`). Confirm the artifact Pi actually loads (`pi.extensions`, normally `dist/index.js`) contains the change; a stale `dist/` serves the old behavior even from current source.
2. Mirror changed shared skills with `skills/pi-herdr-skills/scripts/install.sh`, update `skills-manifest.json` for the changed files, and pass `npm run check:skills`. Replace an installed copy only when it is a stale managed version, never a local edit, and let the installer back it up first.
3. Run `/reload` or start a new Pi session; a running process keeps the code it loaded at startup.
4. Report the reload and verify what was actually loaded in that session, not the source: exercise the changed tool, command or behavior and state the observed result. A stale loaded artifact is an incomplete handoff, not a pass.

## Commit, push, and publish

Publication runs only through `.github/workflows/publish.yml`. `docs/RELEASING.md` owns the release states, dispatch inputs, and trusted-publisher fields, and the `release-status` skill owns release judgement. When asked to commit, push, or publish, follow this order:

1. Inspect the real change set first: `git status`, the diff, the branch, and the exact commit range you will push. Never report on a change you have not read.
2. Coordinate active writers. Other sessions, worktrees, and release workers may be editing this repository: check `git worktree list` and recent session artifacts under `var/`, and treat anything you did not create as another owner's work. Stage explicit paths only, never `git add -A`, and leave unrelated changes and pre-existing staged entries untouched. A package still under active edit is not eligible to bump or publish.
3. Verify and bump only the packages this task changed: the version in that package's `package.json` and the matching version fields in its own `package-lock.json`. Then run the package checks (`npm run check` at the root) and `npm run check:skills` after skill changes.
4. Commit through the `commit` skill, and push through the `push` skill only on an explicit push request. A commit or push is not publication.
5. Require a blocker-free report only once the bump is committed. After the push, `npm run release:status -- --package <name> --format json` on the dispatch commit must show `local-ahead` with no blockers. Before that commit the same check reports `dirty-tree`, because the bump itself is uncommitted, and that is expected rather than a stop. Then validate with `--verify-target`, dispatch `publish.yml`, and confirm that exact version on the registry. Report every package separately, because a blocked package says nothing about the next one.
6. After the push, sync this machine's Pi installation: rebuild the changed packages, mirror changed skills, run `npm run pi:status -- --strict`, then `/reload` and exercise the changed behavior. Follow "After the push: sync the local Pi installation" in `docs/RELEASING.md`. A push or a publication does not update a running Pi by itself.

These steps grant no extra authority. A local `npm publish`, a long-lived token, an OTP or code supplied by the agent, and any account or permission change beyond the documented trusted-publisher entry stay out of bounds.

## Publisher authentication

Trusted-publisher setup runs in the user's own already running signed-in browser through the `browser-use` skill's live mode. Confirm that browser is attached and resolve the exact account and package page before changing anything; a browser you cannot attach is a user handoff, not a reason to launch a separate isolated browser. When several profiles could apply, ask which account to use through a decision page instead of guessing.

When this work is delegated, attach the worker to that same browser instead of letting it provision a fresh profile: call `AgentCreate` with `browser: { mode: 'running' }` from a session whose Browser Use MCP server is already connected. Running mode reuses that configured server and never falls back, so a worker that cannot reach the live browser must report that plainly rather than quietly continuing in an isolated profile.

npm raises a real security-key prompt while saving an entry, and the agent must never receive a password, OTP, recovery code, or token. Treat each prompt as a handoff rather than a blocker:

1. Stop driving the page and submit a decision page that names the blocked operation, states that the user completes the prompt in their own browser, and says not to share any code or password. Offer a completed option and a cannot-complete-now option, and link the waiting task.
2. On a completed answer, resume that same operation from the browser state and read back the saved entry to verify the exact package name, owner, repository, workflow filename, environment, and allowed action. Do not re-request an approval the user already gave: the standing setup authorization covers the specified entries, so the remaining handoffs are only the prompts npm raises and genuine scope changes.
3. Move to the next package only after that read-back passes.

A declined prompt, a mismatched existing entry, or an ambiguous account stops that one package. Hand it back exactly instead of retrying an unchanged attempt or working around the prompt.

## Artifacts

Task artifacts belong under repository-relative `var/<sessionId>/<workId>/<taskId>/` following the global `implement` skill. Do not create feature-named artifact roots.
