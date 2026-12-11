# Astack pi-video-gen fork

This package is an independent fork of [TGYD-helige/pi](https://github.com/TGYD-helige/pi), imported from `packages/pi-video-gen` at commit `bb47844ca4ba05f370d0ebdd4a258bb436fa045f`. The upstream Apache-2.0 license and attribution remain in effect; see `LICENSE` and the upstream README. The Astack package name is `@abhishek944/pi-video-gen` and its version is independent of the upstream package.

Astack changed the package metadata and TypeScript configuration for standalone installation and builds. Workspace dependencies were replaced with the versions published for upstream `@amaster.ai/pi-video-gen@0.1.46`: `@amaster.ai/pi-shared@0.1.46` and the optional platform FFmpeg packages at `0.1.8`. Upstream unit tests, build outputs, and platform package sources are not included. The Astack fork is not yet published on npm.

OpenRouter unsigned video URLs are downloaded with the configured API key only when their HTTPS origin matches the configured provider origin. Authenticated downloads do not follow redirects. A rejected or failed download keeps the existing job available for recovery rather than submitting it again.

Run `npm ci`, `npm run typecheck`, `npm run build`, and `npm pack --dry-run --ignore-scripts` in this directory. This fork does not modify the global Pi installation; a running Pi must load the rebuilt extension separately.
