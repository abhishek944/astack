#!/usr/bin/env node
/**
 * Capture a viewport screenshot (never full-page).
 *
 * Usage:
 *   node capture-viewport.mjs \
 *     --url "$APP_URL" \
 *     --dir var/<sessionId>/<Wn>/<Tn> \
 *     --out screenshots/B1-current.png \
 *     --name project-ui \
 *     [--no-scroll-top]
 *
 * --dir is the owner's canonical task directory (a root task directory, or the
 * nested delegated triple beneath the exact parent task directory). --out is
 * resolved against it and must stay inside it.
 *
 * --name gives this owner its own Browser Use daemon and Chromium profile, so
 * concurrent owners never drive one browser. It defaults to the skill's
 * per-owner name and maps to BU_NAME.
 *
 * Requires the browser-use CLI (1.0 or later; see the global browser-use skill
 * for the exact pin). Capture is viewport-only: no full-page option is passed.
 */

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { resolveTaskDir, resolveWriteTarget } from "./task-dir.mjs";

const DEFAULT_NAME = "ui-ux-grill-me";

function parseArgs(argv) {
  const out = { url: "", dir: "", outPath: "", name: DEFAULT_NAME, scrollTop: true };
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === "--url" && argv[i + 1]) out.url = argv[++i];
    else if (argv[i] === "--dir" && argv[i + 1]) out.dir = argv[++i];
    else if (argv[i] === "--out" && argv[i + 1]) out.outPath = argv[++i];
    else if (argv[i] === "--name" && argv[i + 1]) out.name = argv[++i];
    else if (argv[i] === "--no-scroll-top") out.scrollTop = false;
  }
  return out;
}

const args = parseArgs(process.argv);
if (!args.url || !args.dir || !args.outPath) {
  console.error(
    "Usage: node capture-viewport.mjs --url <url> --dir <canonical-task-dir> --out <png> --name <browser-name>",
  );
  process.exit(1);
}
if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,54}$/.test(args.name)) {
  console.error("--name must be 1-55 characters of letters, digits, dot, underscore or hyphen.");
  process.exit(1);
}

const taskDir = resolveTaskDir(args.dir, { requireExisting: false });
const absOut = resolveWriteTarget(taskDir, args.outPath);
fs.mkdirSync(path.dirname(absOut), { recursive: true });

const script = [
  `new_tab(${JSON.stringify(args.url)})`,
  "wait_for_load()",
  args.scrollTop ? 'js("window.scrollTo(0, 0)")' : "",
  `print(capture_screenshot(${JSON.stringify(absOut)}, full=False))`,
].filter(Boolean).join("\n");

const result = spawnSync("browser-use", [], {
  input: script,
  encoding: "utf8",
  env: { ...process.env, BU_NAME: args.name, BROWSER_USE_NO_UPDATE_CHECK: "1" },
});

if (result.error) {
  console.error(`Could not run the browser-use CLI: ${result.error.message}`);
  process.exit(1);
}
if (result.status !== 0) {
  console.error(result.stderr.trim() || `browser-use exited with status ${result.status ?? "unknown"}`);
  process.exit(1);
}
if (!fs.existsSync(absOut)) {
  console.error(`browser-use reported success but wrote no screenshot to ${absOut}`);
  process.exit(1);
}

console.log(`Viewport screenshot: ${absOut}`);
