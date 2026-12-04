---
name: browser-use
description: Drive a browser with the Browser Use CLI or its MCP server for research, site interaction, UI verification and screenshots. Defaults to a local task-owned browser, reaches the user's signed-in session only with explicit live authorization, and verifies every action from fresh observations.
---

# Browser Use

Use this skill whenever a task needs a real browser: local UI checks, navigation, form interaction, screenshots, visual comparison or research on live sites. Follow `implement` for tracked work and artifact paths.

Local-first is the default. A task-owned isolated browser is what you get unless someone explicitly asked for the user's own signed-in session. Never migrate browser data between the two: no cookie copy, no profile switch, no `profile.sh` upload, no cloud profile unless the user asked for one.

`computer-use` owns native desktop apps; Browser Use owns browsers. Do not use one for the other.

## Prerequisites and the pin

Install with an exact pin, never `>=`:

```bash
uv tool install 'browser-use==1.0.9'
browser-use --version        # browser-use 1.0.9 (browser-harness 0.1.13)
browser-use --doctor         # install, daemon and browser state
```

If the CLI is missing, report it and ask before installing. A version mismatch against a documented pin is a decision for the user, not something to upgrade silently. If `--doctor` reports no usable browser, run `browser-use install` to download Playwright's Chromium only when the task authorizes that download.

The 0.x interface is gone. `open`, `state`, `click`, `run` and `--session` print what replaced them, so never write those calls; use the piped-Python interface or the MCP server below.

## Driving it

**CLI (default).** Pipe Python to `browser-use`; the harness helpers are pre-imported and the namespace persists across calls in one process:

```bash
browser-use <<'PY'
new_tab("https://example.com")
wait_for_load()
print(page_info())
print(list_tabs())
PY
```

Helpers include `new_tab`, `goto_url`, `page_info`, `list_tabs`, `js`, `click_at_xy`, `type_text`, `wait_for_load`, `capture_screenshot`, `cdp` and `http_get`.

**MCP server.** When the session exposes a Browser Use MCP server, discover its namespace with codemode `searchTools` or `describeNamespace` and read the live tool schemas. Its four tools are `browser_exec` (Python with the same helpers, namespace persisting across calls), `browser_screenshot`, `browser_login` and `browser_feedback`. Do not call `browser_login` unless the user asked for Browser Use Cloud.

`browser-use --cli-mcp` drives the user's Chrome when it can attach to it, so a server you were not given for live work is not evidence that live access is safe. In pi-herdr's isolated mode the server is pinned to a task-owned browser through `BU_CDP_WS`, and Browser Use then never falls back to the user's Chrome.

## Keep browsers apart

- Isolated work: let the harness or pi-herdr provision the browser. Set `BH_HOME`, `BH_RUNTIME_DIR` and `BH_TMP_DIR` to directories you own when you run the CLI yourself so harness state and screenshots stay in the task's artifact area. `BH_RUNTIME_DIR` must stay short: browser-harness refuses a socket path beyond 103 bytes.
- One owner per browser: give each parallel owner its own `BU_NAME`, and pin `BU_CDP_WS` when you must guarantee which browser runs. Two owners must never drive one browser.
- Live work: the user's own Chrome needs remote debugging enabled under `chrome://inspect/#remote-debugging`. Turning that on is a user action with real consequences, so ask first and never enable it yourself. Once it is on, every attach reaches all of that browser's tabs and cookies.
- Never open a cloud browser, upload a profile, or call `start_remote_daemon` as a shortcut. `Browser()` with no argument is paid Cloud, and a cloud browser cannot reach `localhost`, so it cannot test a local dev server at all.
- Clean up what you started. `browser-use --reload` closes the CLI's own Chromium; a browser you launched yourself with an explicit CDP endpoint is yours to stop.

## Operate and verify

- State the browser mode and the exact target before the first navigation, and confirm it matches the mode you were authorized for. `page_info()` reports the URL, title and viewport; check it rather than assuming the attach went where you intended.
- Start at the real entry route and the intended auth state. Inspect the page before choosing a control, act through an observed element or coordinate, then re-observe. Page state, tabs and element positions change; a previous observation is not current.
- Confirm the final URL and the visible UI, plus the persisted outcome where the task writes something. A successful tool call, an unobserved redirect or an HTTP 200 is not proof of the result.
- Never replay an uncertain submit, purchase, message or other side-effecting action. Re-read state first.
- Stop at a password, MFA, consent, CAPTCHA, refusal or ambiguous-account prompt and hand it to the user. Do not solve challenges, and never put credentials in code, notes or screenshots.
- `http_get()` runs from this machine and bypasses the browser, so it is not browser evidence.

Report the browser mode, target, URL and UI actually observed, with screenshot paths under the task's artifact directory. Separate application failures from tooling failures, and mark any check you could not run **NOT RUN** with the exact missing access, input, tool or permission.
