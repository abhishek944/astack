# Third-party notices

## Agent tools

The Agent lifecycle implementation and supporting CLI/rendering code were extracted from the current working source of [abhishek944/pi-tasks](https://github.com/abhishek944/pi-tasks), copyright (c) 2026 Abhishek Tatikella, under the MIT License. The MIT grant is preserved in [LICENSE](LICENSE).

## Herdr skill

- Covered files: `skills/herdr/`.
- Upstream: [herdrdev/herdr](https://github.com/herdrdev/herdr).
- License: Apache License 2.0; see [required license text](third_party/licenses/herdr-Apache-2.0.txt).
- Origin recorded by pi-herdr-skills: a generated skill from installed Herdr 0.8.2, with original SHA-256 `98d25cfb19404df5632c0468ec9b094fa99c3108ed2e5f621bdf8e0e1429dc51`. That hash identifies the original import, **not** the currently bundled bytes.
- The bundled copy comes from the current pi-herdr-skills working source and includes local adaptations for Core/hc, visible app tabs, Pi agent tools, monitoring, tracking, artifact ownership, and delegated timing. This extraction updates the package owner reference to pi-herdr. The upstream repository had no NOTICE file at the recorded import.

## Browse browser extension

- Covered files: `assets/browser-extension/`.
- Upstream: [anomalyco/browse](https://github.com/anomalyco/browse), package `browse` 0.1.5, unpacked extension 0.1.6.311.
- License: MIT; see [required license text](third_party/licenses/browse-MIT.txt).
- Provenance recorded for the verified build: Browse source at `anomalyco/browse` commit `3ddf45df42c473e70ba8072b525cd0722c2b8529` (package 0.1.5), unpacked extension 0.1.6.311; bundled `manifest.json` SHA-256 `f23deab72b3ce7befae02e3655e3ad2ec88a66090c7980c28044eda8b4ef6649`.
- The bundled build is the unpacked development extension used in the verified isolated Aside flow. AgentCreate copies it into each task-owned browser directory and writes a fresh one-time pairing file there; no personal profile or global MCP configuration is involved.

## Chrome DevTools MCP

Chrome DevTools MCP 1.14.0 is installed as an npm dependency for internal browser provisioning. It is not bundled in `files/` and is not exposed to workers; its own installed package provides its license and notices.

The MIT license for Agent code does not relicense the Apache-2.0-derived skill. The bundled `skills/model-routing-policy/` skill is original package content under that MIT license and contains no third-party material.
