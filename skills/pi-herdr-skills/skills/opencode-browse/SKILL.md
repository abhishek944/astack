---
name: opencode-browse
description: Use a task-owned isolated Browse MCP browser for private-profile browser testing, navigation, screenshots and UI verification without using the user's signed-in profile.
---

# Isolated browser with Browse MCP

Use this skill when the task needs a fresh isolated browser, such as local UI testing. For the user's existing signed-in browser use `aside-browser`; never copy cookies, storage, credentials or profiles between modes, or silently substitute one mode for the other. Honor an explicit browser choice. If isolation is unavailable, report it rather than using a personal session. Follow `implement` for tracked work and artifact paths.

In pi-herdr's isolated mode, pi-herdr provisions the task-owned browser: Chrome DevTools MCP launches a separate Aside profile, installs the bundled Browse extension and pairs a private relay. `packages/pi-herdr/assets/browser-extension` is that connector, not the Browse CLI or MCP server. The owner of the launch owns browser and relay cleanup; workers close their own tabs and do not stop or modify shared resources. A running-mode browser is not an isolated profile.

## Discover and operate

- Discover the task-specific Browse MCP namespace with codemode `searchTools` or `describeNamespace`, then inspect the live tool schemas and instructions. Do not assume a fixed namespace, CLI syntax, or that another worker's relay belongs to this task.
- Use the documented status, tabs and execute tools. Start at the actual target; use task-owned tabs and keep the returned tab ID for subsequent calls. Never take or close a user or another worker's tab without authorization.
- Inspect a snapshot before choosing a control, act on the observed current ref or an appropriate accessible locator, and take a fresh snapshot or other documented page observation after each action. Re-observe when refs or page state change. Verify the final URL and visible UI, not merely a successful tool call or unobserved redirect. Do not replay an uncertain submission.
- Stop or hand off at password, MFA, consent, CAPTCHA, refusal or ambiguous-account prompts. Do not solve challenges or move credentials into the isolated profile. Protect user data and use only authorized actions.
- Close only tabs created by the task. Let the pi-herdr owner clean up its isolated browser and private relay. If the relay or browser is unavailable, inspect the documented status and report the concrete dependency. Do not run `browse pair`, `browse install`, change a relay or provision a profile as routine worker steps; setup and pairing outside the already authorized task-owned provisioning need appropriate explicit authorization.

Report the browser mode and target, observed URL and UI, and application failures separately from tool failures. Mark checks that could not be verified **NOT RUN**, naming the missing access, input, tool or permission.
