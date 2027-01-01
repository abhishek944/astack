# Changelog

## Unreleased

## 0.7.3 - 2027-01-02

- Added `jev-1.16` (text-only, `$0.042` per million input tokens, `$0` output) to the built-in `opencode-go` route.

## 0.7.2 - 2027-01-01

- Added built-in per-request USD pricing (`$0.001` per request / `$1.00` per 1,000 requests) for `parallel-api` / `parallel-decisions` on the official `https://api.parallel.ai/v1` endpoint and optional `perRequest` support in pricing overrides, so `estimateCost` returns `status: "estimated"` instead of `unknown_pricing`.

## 0.7.1 - 2026-12-30

- Removed the hardcoded 40 KiB tool-output caps from `classify`, `classify_tree`, and both `classify_extract` result paths so programmatic callers and large choice probability maps are not discarded after a successful provider response.
- Raised the HTTP transport response body limit on successful responses from 1 MiB to 20 MiB (matching the encoded request envelope) while keeping the 1 MiB bound on provider error bodies.

## 0.7.0 - 2026-12-03

- Separated the two tool surfaces. `classify` now accepts classification decisions only (`bool`, `choice`, `multi_choice`, `score`) and rejects `text`, `number`, `date`, `spans`, `boxes`, `box`, `locate`, `estimate` and Inception `extract` locally with a pointer to `classify_extract`.
- `classify_extract` now owns every read. It accepts exactly one of `fields` (Clairic-shaped field specifications on `clairic-api`, `openrouter-extractions-api` or `litellm-extraction-api`) or `questions` (typed extraction reads on the configured decision route). This makes direct `liquid-api` `d1.2`/`d1.2-ultra` reads reachable from `classify_extract`, and keeps Jev `box`, Perplexity `locate` and Inception `extract` supported instead of dropping them.
- Typed extraction answers use the extraction result shape `{ type, value, ...metadata }`, with `refusal`/`no_match`/`ambiguous` as explicit types and `value: null`. Question mode reports `truncated: false`, and passes through `citations`, `webGrounding` and `attemptedRoutes` when the answering route provides them. Default-then-fallback route selection is shared with `classify`, so moved questions keep their previous route behavior.
- Field mode keeps its local-path/`rotation` image contract and rejects `questions`, `media` and `mode`; question mode accepts local paths and named `{$image:id}` descriptors, media on routes that document it, and rejects `documents`, `referenceDate` and `options`. `classify_extract` parameter/result schemas, tool descriptions, extension guidance, MCP/durable contracts and README were updated together.
- Enforced Liquid's documented one-image rule for `box` and `boxes` on the now-exposed extraction path: direct `liquid-api` requests with zero or multiple images for those reads are rejected locally before any provider request. Other Liquid reads keep the eight-image limit, and non-Liquid box routes keep their own contracts.
- Added `subq-api` for SubQ Snap (`subq-snap-1.2`, `subq-snap-latest`) on `POST /v1/systemone` with the provider's `{mediaType, base64}` image objects, 128-question / 4-image / 384K-token limits, 4 MiB per image and 8 MiB combined, and the current $0.04 per million input-token rate.
- Added `alibaba-api` for Model Studio `decision-model` on `/compatible-mode/v1/systemone`. The route requires an operator-configured workspace gateway `baseUrl`, reuses `DASHSCOPE_API_KEY`, sends Alibaba's `image`/`images` data-URL entries, and encodes 16 questions, 16 request images and the 268,288-token context. `decision-model-preview` is not shipped.
- Added `fireworks-api` for the public Serverless `accounts/fireworks/models/rune` System One model on `/inference/v1/systemone`, text-only, with 256-question and 208-choice limits. The private-preview router id is not shipped.
- Added the built-in `litellm-decisions-api` route for LiteLLM `/v1/decisions` with operator-defined `model_name` aliases, `LITELLM_API_KEY`, `x-litellm-response-cost` reported as `providerCost`, and LiteLLM's validated 128-question / 255-choice ceiling. The README documents the `/v1/systemone` custom-provider form and hosted Laya on layahost and Berget AI.
- Marked the Inception `mercury-decide` built-in and both `inception/mercury-decide` OpenRouter rows with the documented 2026-12-28 shutdown; `/classifier list` now annotates lifecycle dates, and the routes remain selectable until the deadline.

- Added `opencode-go-api` using OpenCode Go's official System One endpoint, Pi's `opencode-go` stored API-key credential or `OPENCODE_API_KEY`, and the documented `jev-1.14`, `gemini-decision-1`, and `gpt-6-luna-decision` models. The route exposes text/JSON bool, choice and score decisions with bundled public prices and the documented GPT-6-Luna long-context multiplier.
- Added verified built-in routes for Vercel AI Gateway, Google Gemini Decision 1, Inception Mercury Decide, Parallel Decisions, OpenRouter alpha Decisions and Extractions, LiteLLM extraction, and self-hosted llama.cpp/vLLM/Strands/Laya/Nimble System One runtimes with explicit capability tiers.
- Added Microsoft Foundry Decision-1.1 image assets and Entra bearer auth, TypeSafe long context, Liquid JSON `path` metadata, Clairic image rotation, OpenAI native `input_json`/boolean choices/score descriptions/image detail/prompt-cache controls, and per-route question/media limits.
- Generalized `classify_extract` to direct Cloudflare Clairic, OpenRouter alpha Extractions and LiteLLM `/v1/extraction`; added an Inception `extract` question primitive and Parallel request-wide citations.
- Reported gateway/provider charges separately as `providerCost` without replacing the token estimate. Perplexity `maxStaleness` was removed because upstream documents it as ignored.
- Corrected the legacy `openrouter` alias, native Gemini text blocks, Gemini/local A/V gates, shared images with OpenAI conversations, Inception extract sources and mixed questions, OpenRouter hosted URLs and `d1.2-ultra` images, cache breakpoints, OpenAI's 400-question limit, boolean NONE sentinels, and per-route extraction media and field schemas.
- Tightened OpenRouter extraction validation to the published model tiers and rejected nested image references, mixed ScaleDown text/asset requests and multi-asset ScaleDown requests before dispatch.
- Added `providers.cloudflare.gatewayId` for Cloudflare decision and extraction routes; it emits the documented `cf-aig-gateway-id` header and takes precedence over an equivalent custom header.
- Fixed OpenAI Decisions image input to include the documented `type: "message"` item field, which keeps the payload compatible with LiteLLM's `/v1/decisions` route.
- Documented verified LiteLLM decision gateways, OpenRouter pricing/choice overrides and Cloudflare gateway settings without adding unverified endpoint support or prices. The LiteLLM example uses `customProviders` because unknown route IDs under `providers` are rejected.
- Added Sarvam Prism through `sarvam-api` / `sarvam-prism` with `SARVAM_API_KEY`, the documented `api-subscription-key` header, `noul`/choice/score mapping, validated probabilities and safe provider error details. The route is text-only, explicit selection is required, and USD pricing needs an override because the published rate is in INR.
- Sarvam error field paths and request IDs are omitted when they echo the active API key, and Sarvam score answers now require the documented probability distribution without changing other providers' optional-probability behavior. Response-header request IDs are sanitized for Sarvam only, then fall back to the body request ID.
- Added Perplexity Decider v1.3 and Flash v1.3 to the built-in catalog, pricing and 255-choice limits. `latest` aliases now resolve to v1.3 upstream.
- Added Perplexity `locate` answers with Unicode-character spans and explicit `web_grounding`/`maxStaleness` support, including search evidence and documented non-token fee accounting.
- Added Liquid `d1.2` and `d1.2-ultra` with typed text/number/date reads, `spans`, `box`/`boxes`, ranged estimates, multi-select choices, top-level image/audio uploads and public pricing.
- Added Cloudflare `@cf/cloudflare/clef-omni` with local audio/video inputs and verified media limits, preserving the model-specific Clef wire branch.
- Added Cloudflare Clairic extraction through `classify_extract`, with documented field contracts, images/PDFs, grounding metadata, truncation reporting and scheduled pricing.
- Clairic caller options `includeQuantiles` and `returnStateText` are translated to the provider's documented `include_quantiles` and `return_state_text` wire keys.
- Liquid multi-select probabilities no longer require a sum of one, estimate ranges and intervals allow negative/fractional numbers, and unparseable number/date values preserve documented `found`/`text`/`span` metadata instead of collapsing to `no_match`.
- NONE-choice batching now preserves Perplexity web evidence from every call, rebases `locate.searchResult` indices onto the combined evidence, and no longer drops `result.webGrounding`.
- Shared desktop and Durable tool schemas were updated together. Model-facing JSON Schema avoids `$ref` fragments for `classify_extract` and `classify_tree`; recursive validation stays in runtime code. No live provider calls, paid usage, commits or unit tests were made for these changes.

## 0.4.1

- Added `@abhishek944/pi-classifier/durable`, a settings-only native Durable extension named `classifier` that registers `classify`, `classify_compare`, `classify_tree`, and `classifier_box_image`.
- Tool names, descriptions and parameter/result schemas are shared with the desktop extension through `src/tool-contracts.ts`, so the two surfaces cannot drift; desktop-only registration fields stay with the desktop extension.
- Native credentials are explicit only (`providers.<id>.apiKey`, Cloudflare `accountId`, or the provider environment variable). The native path never reads Pi settings files or stored API-key credentials, and there are no admission, quota, authorization, or host callbacks.
- `classify`, `classify_compare` and `classify_tree` are marked `replay: "unsafe"` so uncertain or billable executions are never replayed; `classifier_box_image` stays a pure local render marked `replay: "safe"`. Cancellation follows the invocation abort signal.
- `classifier_computer_use` is not registered natively because Durable 1.1.0 exposes no generic tool-invocation API for Driver calls between decisions; no placeholder is shipped and the desktop extension remains the computer-use surface.

Verification: typecheck, build and package dry run passed. No unit tests or live provider calls were run for this release.

## 0.4.0

- Added the opt-in OpenAI Decisions `classifier_computer_use` tool for a bounded observe/select/act/verify loop through existing Cua Driver MCP tools and Pi permission hooks, without changing the normal classifier default.
- Added task-scoped semantic controls, supplied nonsecret fill values, explicit supervisor handoff/continuation, fresh observation on resume, cancellation and action limits, no-progress handback, and independent Driver completion predicates. Unknown input outcomes are never automatically replayed.
- Added validated programmatic in-memory image inputs shared with existing classifier adapters, avoiding per-step screenshot files. Window-only passive text supplements indexed controls, and unrelated global menu-bar branches are excluded.
- Added bounded decision evidence, stage timings and accumulated provider usage/cost estimates, plus computer-use setup, privacy, supported-scope and handoff guidance in `COMPUTER_USE.md`.

- Added named local images and explicit `{$image:id}` references in shared state, Jev/OpenAI question instructions and Jev criteria, while retaining legacy shared image paths.
- Added OpenAI hosted HTTP(S) image descriptors without local downloads. Unsupported image placements fail before provider requests; Jev batching includes only assets used by the current batch.
- Added the local-only `classifier_box_image` tool and `renderClassifierBox` export for inline PNG box overlays or crops, without provider calls or automatic file writes.
- Added current Perplexity v1.2/Flash/latest model catalog entries and support for up to eight Perplexity images. Corrected Jev's minimum side length to 280 pixels.
- Documented capability differences, image-reference semantics, remote-image limits, experimental box caveats and user-owned verification steps. Video and unverified gateway image support remain excluded.

Verification: typecheck, build, package dry run/content checks and whitespace checks passed. Real registered-tool Pi SDK/OpenAI/Cua Driver scenarios on a controlled native macOS window verified multi-action completion, missing-value handoff and supervisor resumption, no-predicate handback, nested hook blocking, action limits and cancellation. Direct source review passed; independent review was unavailable because of session-path tooling. No unit tests were added or run. General browser/Electron typing, arbitrary canvas targets and broad third-party-app coverage remain unverified; no comparative speedup is claimed.

## 0.3.0

- Added `classify_tree` and `classifyTree` for nested `roots`/`id`/`description`/`children` classification trees supplied inline or as bounded local UTF-8 JSON files. Results contain selected Level1/Level2/etc, model-versus-automatic steps, partial statuses and accumulated token/cost/provider-call totals.
- Tree traversal skips sole-child model calls, reuses configured sibling choice batching, and pins the successful route across later levels. Zero-call chains return genuine zero usage/cost; greedy and structural-inference limits are explicit.
- Successful classification and comparison results now include estimated USD input/output/total cost with effective token rates, or an explicit unavailable reason instead of an assumed zero.
- Bundled standard rates for known official OpenAI Decisions, TypeSafe Jev, current Perplexity v1.2 and Cloudflare routes; model/deployment-keyed pricing overrides for custom endpoints, unverified prices and account-specific rates.
- Cache-aware cost calculation, optional reported cache usage, and documented provider choice limits. Costs are estimates, not invoices or Pi session billing totals.
- Removed the artificial 64-choice cap; known routes enforce their documented provider maximum. Optional `none_of_above_choice` and `remove_choice_limits` settings add NONE and sequential first-match batching. Enabling batching without NONE fails before provider requests.
- Explicit no-match/ambiguous outcomes, batch-local probability metadata, aggregate multi-call usage/cost and provider call counts. Unknown batching limits require verified provider `maxChoices`; later failures do not replay completed batches through fallback. The 32-question and byte/image/result protections remain.

Verification: typecheck, build, package dry run, whitespace checks, recursive tool-schema validation, and independent source reviews passed. No unit tests or live provider calls were run for this release. Classification-tree traversal is greedy; automatic sole-child steps are structural inference, not model confirmation. Bundled prices are estimates, not invoices, and unknown gateway/model limits require verified configuration for batching.

## 0.2.0

- Microsoft Decision-1 via Foundry resource endpoints and deployment names, API-key authentication, and text/JSON bool/choice/score questions.
- Nested `default` provider/model pairs with legacy default-key compatibility, ordered selective `fallback`, and explicit `compare` routes.
- `classify_compare`, `/classifier compare <JSON params>`, and the `compareClassifiers` library export, with labeled successes/errors, per-entry duration, and cancellation preserving completed results.
- Automatic alternatives only for missing API keys or HTTP 401/404/429; no route retries, fallback after uncertain outcomes, or automatic model comparisons.
- `/classifier use` writes the nested default while preserving fallback/comparison lists and unrelated settings.

Verification: typecheck, build, package dry run, whitespace checks, and independent source review passed. No unit tests or live provider calls were run for this release. Microsoft response shapes remain unverified against a live Foundry deployment. Nested defaults take precedence over legacy keys in merged classifier settings; mixed-format global/project overrides are not yet normalized per layer like image-gen.

## 0.1.0

Initial public baseline.

- Config-driven `classify` tool with typed bool, choice and score answers; experimental Jev bounding boxes.
- OpenAI Decisions, Perplexity Decisions, TypeSafe Jev, Cloudflare Clef/Clef Flash, OpenRouter and supported custom protocols.
- Configuration shape aligned with pi-image-gen: defaultProvider, defaultModel, providers and customProviders.
- API-key calls independent of Codex chat login, using configured key, stored Pi API-key credential or environment key.
- Local image validation, bounded requests/results, cancellation, safe errors and explicit experimental capabilities.
- `/classifier` configuration commands and a TypeScript source entrypoint for Git-based installation.
- No automatic fallback, retry, model switching or permission automation.

Verification: typecheck/build/format/package/schema checks passed. Live OpenAI text/JSON and synthetic image acceptance checks passed; the first text call required one manual repeat after an HTTP error. Other providers, interactive commands and live cancellation remain unverified. See README for platform, image, BOM and experimental-feature limitations.
