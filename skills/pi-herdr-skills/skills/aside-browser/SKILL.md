---
name: aside-browser
version: 6
description: Use Aside CLI for authorized work in the user's signed-in browser, including research, site interaction and browser QA. Resolve the active context, protect user tabs and verify from fresh observations.
---

# Signed-in browser with Aside

Choose Aside for the user's existing signed-in profile. For a fresh private test profile, use `opencode-browse` when the task-owned isolated Browse MCP is available; never copy cookies, credentials or storage between modes or silently substitute the signed-in profile. Honor an explicit browser choice. If the requested mode is unavailable, report the limitation rather than changing modes.

Run `aside guide` before use and follow its current instructions and relevant sub-guides. Use `aside --help` and command help for current flags. If the CLI is missing, ask permission before installing it; if the guide says an update is needed, follow its update instructions and report failures rather than guessing. Follow `implement` for tracked work and artifacts.

## Resolve the user's context

Use the profile already in use, not a guessed account or a profile menu. `aside account list` marks the active account; `aside account status --json` reports `currentAccountId` and profile bindings. `aside settings get` shows the saved selector: a saved `uN:<profile-id>` wins, while `null` or `default` follows the active account's first profile by index then ID. `aside host profiles --account uN --json` identifies that account's profiles on the selected host; `connected` alone does not mean a profile is open. Remote enumeration failure does not invalidate a local profile.

Confirm the resolved profile against its open tabs using the documented REPL `listBrowserTabs()`; an active relevant tab supports the choice. If no account is active, competing accounts or profiles make the identity unclear, the requested host is ambiguous, or observed tabs contradict the request, stop and ask about the concrete candidates. Pass an explicitly chosen account, profile or host as a one-shot option; never change saved defaults or switch profiles to make a guess fit.

## Operate and verify

- Prefer `aside exec` for the authorized task, using the live guide's options and session lifecycle. Inspect session status and resume, steer or stop only the task's own session as needed. Never delete a session without explicit approval.
- If direct DOM or screenshot inspection is needed, read `aside guide repl` and applicable built-in Aside skills first. For an `exec` failure, inspect the session; at most one additional bounded retry is appropriate after a concrete state change or documented recovery. If the same failure persists, use the documented REPL for the remaining same-target check, not a different browser mode.
- Reuse one REPL session in the same account, profile and host. List tabs first, attach only the matching existing tab, and open a new tab only if no relevant tab exists or the user asks for one. Close only tabs the task created; never refresh, close or take over another worker's or unrelated user tab.
- Start at the actual service and route. Inspect a fresh snapshot before acting, use current observed controls, and verify each action with a fresh observation in the same session. Confirm the final URL and visible UI; an unobserved redirect or successful command alone is not proof. Never replay an uncertain submission.
- Do not sign out, clear cookies, change profiles or force a new login. Stop at a password, MFA, consent, refusal or ambiguous-account prompt; the user handles those steps. Keep secrets out of notes and screenshots.

Report the browser mode, target, URL and UI actually observed. Separate application failures from tooling failures; mark any unverified check **NOT RUN** with its exact missing access, input, tool or permission.
