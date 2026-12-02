# Maintained third-party fork

This independent source unit maintains the existing [abhishek944/pi-web-access](https://github.com/abhishek944/pi-web-access) fork of [nicobailon/pi-web-access](https://github.com/nicobailon/pi-web-access). MIT attribution, upstream package name and package-local lock/build remain intact. It is not a first-party Astack npm publish target; GitHub fork ownership does not grant publication rights for `pi-web-access`. The root release report excludes it and publish-target validation rejects it.

Imported source base: `4427fb2044adcd176ced091dc82ff787f3b039ff` (upstream main, manifest 0.48.0). No existing operator configuration, auth, sessions or global Pi installation was moved or changed. Root setup still leaves the global `npm:pi-web-access` selection alone.

## Working and contributing

Run `npm ci`, `npm run typecheck`, `npm run build`, and `npm pack --dry-run --ignore-scripts` here. Build outputs are package-local. The new `pi-web-access/pi-mcp` entry is opt-in; the default native extension and standalone CLI remain separate entry points.

The generic embedded MCP proposal is [upstream issue #728](https://github.com/nicobailon/pi-web-access/issues/728). Keep upstream contributions limited to the generic package change. Export only changed upstream-relative paths onto a branch based on the recorded upstream revision in the existing fork; never push Astack's root history to that fork. `ASTACK.md` and root Astack integration edits are not part of that upstream patch.

HighSKU consumes a packed built artifact with recorded source provenance and lockfile integrity, not a sibling `file:` directory or an unpublished npm version. Refresh the artifact after source changes and rerun the consumer checks. Packing is not publication; rebuilding a consumer is not deployment.
