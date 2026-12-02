# Astack-maintained pi-web-access fork

This independent source unit maintains the existing [abhishek944/pi-web-access](https://github.com/abhishek944/pi-web-access) fork of [nicobailon/pi-web-access](https://github.com/nicobailon/pi-web-access). The MIT license and Nico Bailon's attribution remain intact. Under explicit user direction, Astack distributes its maintained fork as **`@abhishek944/pi-web-access`**, starting at **`0.1.0`**. It never publishes the upstream-owned unscoped `pi-web-access` name. Versions in the Astack scope are independent of upstream versions.

Imported source base: `4427fb2044adcd176ced091dc82ff787f3b039ff` (upstream main, manifest 0.48.0). The embedded Pi-session MCP implementation and lifecycle fixes are based on Astack commit `d481854fc5f22622d7dbfcc429700a93620e29b3`. No existing operator configuration, auth, sessions or global Pi installation was moved or changed. Root setup still leaves the global `npm:pi-web-access` selection alone.

## Working and contributing

Run `npm ci`, `npm run typecheck`, `npm run build`, and `npm pack --dry-run --ignore-scripts` here. Dependencies and builds stay package-local. The `@abhishek944/pi-web-access/pi-mcp` entry is opt-in; the default native extension and standalone `pi-web-access-mcp` CLI remain separate entry points. The upstream README describes upstream installation; select the scoped Astack package explicitly for this maintained version.

```sh
npm install --save-exact @abhishek944/pi-web-access@0.1.0
```

An existing consumer can preserve its imports with an npm alias: `"pi-web-access": "npm:@abhishek944/pi-web-access@0.1.0"`.

The generic embedded MCP proposal is [upstream issue #728](https://github.com/nicobailon/pi-web-access/issues/728). Keep upstream contributions limited to the generic package change. Export only changed upstream-relative paths onto a branch based on the recorded upstream revision in the existing fork; never push Astack's root history to that fork. Scoped publication metadata, `ASTACK.md` and root Astack integration edits are not part of that upstream patch.

## Publishing and consumption

The scoped package is in Astack's release allowlist and uses its exact-commit GitHub Actions workflow after the human-owned first-publish bootstrap and trusted-publisher setup described in [Astack releasing](../../docs/RELEASING.md). Bootstrap requires the intended npm account's interactive approval; never use the upstream namespace, replace a published version, or bypass an npm security gate. A prepared payload is not a publication.

HighSKU switches to an exact scoped npm version only after that version exists in the registry and the payload is verified. Until then its current packed artifact remains in place. Rebuilding a consumer is not deployment.
