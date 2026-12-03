# pi-classifier

A Pi extension for typed, probabilistic decisions across Microsoft Foundry Decision-1.1, OpenAI Decisions, Perplexity Decisions, Sarvam Prism, TypeSafe Jev, Liquid d1.2, Cloudflare Clef/Clef Flash/Clef-omni, Google Gemini Decision 1, OpenCode Go decisions, SubQ Snap, Alibaba Decision Model, Fireworks Rune, LiteLLM decision gateways, Inception Mercury Decide, Parallel Decisions, OpenRouter alpha Decisions, Vercel AI Gateway, self-hosted System One runtimes, and Clairic-shaped extraction. `classify` answers classification decisions (yes/no, category, multi-choice, score). `classify_extract` reads values (text, numbers, dates, passages, locations and estimates) through Clairic-shaped fields or typed extraction questions on decision routes, including direct Liquid d1.2 and d1.2-ultra. Web grounding and grounded Parallel citations stay on the classification tool.

One configured default, optional selective fallback, and explicit model comparisons. No automatic retries or permission auto-approval.

## Install

Requires Node.js 22.19+ and Pi 1.2+. Install the tagged release from GitHub:

```sh
pi install git:github.com/abhishek944/pi-classifier@v0.4.1
```

The Pi package entrypoint is TypeScript source, so Git installs do not depend on committed build artifacts or a TypeScript compiler. Runtime dependencies are installed by Pi. The compiled `dist` exports remain available for library consumers after a build.

### Local development

From this package:

```sh
npm install
npm run build
pi -e ./dist/extension.js
```

To install persistently after trying it:

```sh
pi install /absolute/path/to/pi-classifier
```

The package version and Git tag are `0.4.1` / `v0.4.1`. Installation is explicit. This release is prepared for GitHub; npm publication is a separate manual step.

## Configuration: same shape as pi-image-gen

Use the `pi-classifier` namespace in Pi settings. Like `pi-image-gen`, route selection uses `default: { provider, model }`, optional ordered `fallback` pairs, and explicit `compare` pairs. Legacy `defaultProvider` and `defaultModel` remain supported when `default` is absent; a present but malformed `default` fails closed. No settings are automatically migrated; credentials/endpoints are nested under `providers.<provider-id>`. Default selection happens after settings layers are merged: if a user/agent layer has a nested `default`, a project's legacy default keys do not override it. Use a nested `default` in the project too; mixed-format per-layer normalization is not implemented. The two extensions have independent settings and do not change one another.

```json
{
  "pi-classifier": {
    "default": { "provider": "openai-api", "model": "gpt-6-luna" },
    "fallback": [{ "provider": "typesafe-api", "model": "jev-latest" }],
    "compare": [
      { "provider": "openai-api", "model": "gpt-6-luna" },
      { "provider": "typesafe-api", "model": "jev-latest" }
    ],
    "requestTimeoutMs": 30000,
    "providers": {
      "openai": { "apiKey": "${OPENAI_API_KEY}" },
      "perplexity": { "apiKey": "${PERPLEXITY_API_KEY}" },
      "sarvam": { "apiKey": "${SARVAM_API_KEY}" },
      "typesafe": { "apiKey": "${TYPESAFE_API_KEY}" },
      "liquid": { "apiKey": "${LIQUID_API_KEY}" },
      "cloudflare": {
        "apiKey": "${CLOUDFLARE_API_KEY}",
        "accountId": "${CLOUDFLARE_ACCOUNT_ID}",
        "gatewayId": "${CLOUDFLARE_AI_GATEWAY_ID}"
      },
      "openrouter": { "apiKey": "${OPENROUTER_API_KEY}" }
    }
  }
}
```

Put environment references and secrets in global/agent settings, not project settings. Global/agent environment interpolation follows `@amaster.ai/pi-shared/settings`. Trusted project settings override the namespace's top-level keys, but are never environment-expanded. Nested `providers` maps follow the shared loader's shallow-merge behavior. Untrusted project settings are ignored. Malformed settings or a null namespace fail closed. Settings must be UTF-8 without a BOM; unlike Pi's main loader, the shared extension loader does not support BOM-prefixed files, so this package reports an explicit error rather than silently using another configuration. Configure endpoint overrides only for services you trust: the selected endpoint receives the API key and submitted state.

Do not add placeholder API-key fields for keys you want loaded from Pi's credential store. Omit those fields instead.

### API-key selection, independent of Codex login

Credential priority is:

1. Non-empty `providers.<id>.apiKey` (or the custom provider's `apiKey`).
2. Pi's stored `api_key` credential for the provider, using Pi's own credential-store path.
3. The provider's environment variable.

OAuth credentials are never used as API keys, never refreshed by this extension, and never changed. You can remain logged in to Codex for chat while using `openai-api` for classifier calls. If the stored `openai` slot contains OAuth rather than an API key, the extension skips it and uses your configured or environment API key.

Pi keeps one credential per provider ID, not both OAuth and an API key in the same slot. An OpenAI key stored under `openai` is distinct from Codex login under `openai-codex`. OpenCode Go reuses Pi's stored `opencode-go` API-key credential. The separate `opencode` slot, OAuth logins, and Codex login are not used; without a stored Go credential or `providers["opencode-go"].apiKey`, set `OPENCODE_API_KEY`.

Stored API-key values support literal strings and `$NAME`/`${NAME}` references, including provider-scoped stored environment values before process environment values. A missing reference leaves the stored key unresolved rather than sending a partial key. Shell-command credentials are intentionally not executed. Credentials and headers are never printed by status/list. This stored-key support is an addition in the classifier package: the current image-gen API route reads configuration/environment keys, while its subscription route resolves Pi's OAuth login.

### Providers and models

| Route | Provider settings key | Models | Credential |
| --- | --- | --- | --- |
| `microsoft-api` | `microsoft` | `Microsoft-Decision-1.1`, legacy `Microsoft-Decision-1`; use your deployment name | `AZURE_API_KEY` or Entra token via `authMode: "bearer"` |
| `openai-api` | `openai` | `gpt-6-luna` | `OPENAI_API_KEY` |
| `vercel-api` | `vercel` | `openai/gpt-6-luna-decisions`, `typesafe-ai/jev` | `VERCEL_AI_GATEWAY_API_KEY` |
| `gemini-api` | `gemini` | `gemini-decision-1` | `GEMINI_API_KEY` |
| `opencode-go-api` | `opencode-go` | `jev-1.14`, `gemini-decision-1`, `gpt-6-luna-decision` | Pi's `opencode-go` stored API key or `OPENCODE_API_KEY` |
| `inception-api` | `inception` | `mercury-decide` (shuts down after 2026-12-28) | `INCEPTION_API_KEY` |
| `subq-api` | `subq` | `subq-snap-1.2`, `subq-snap-latest` | `SUBQ_API_KEY` |
| `alibaba-api` | `dashscope` | `decision-model`; requires your workspace gateway `baseUrl` | `DASHSCOPE_API_KEY` |
| `fireworks-api` | `fireworks` | `accounts/fireworks/models/rune` | `FIREWORKS_API_KEY` |
| `parallel-api` | `parallel` | `parallel-decisions` | `PARALLEL_API_KEY` |
| `perplexity-api` | `perplexity` | v1.3, Flash v1.3, v1.2, latest aliases, legacy v1/v1.1 IDs | `PERPLEXITY_API_KEY` |
| `sarvam-api` | `sarvam` | `sarvam-prism` | `SARVAM_API_KEY` |
| `liquid-api` | `liquid` | `d1.2`, `d1.2-ultra` | `LIQUID_API_KEY` |
| `typesafe-api` | `typesafe` | `jev-latest`, `jev-1.13.0`, `jev-preview`, `jev-1.14.0` | `TYPESAFE_API_KEY` |
| `cloudflare-api` | `cloudflare` | Clef, Clef Flash, Clef-omni, `typesafe/jev` | `CLOUDFLARE_API_KEY` |
| `clairic-api` | `cloudflare` | `@cf/cloudflare/clairic` | `CLOUDFLARE_API_KEY` |
| `openrouter-api` | `openrouter` | OpenRouter System One Jev models | `OPENROUTER_API_KEY` |
| `openrouter-decisions-api` | `openrouter` | Jev 1.14/latest, Microsoft, Clef, Liquid, OpenAI, Gemini, HeyGen and other documented slugs | `OPENROUTER_API_KEY` |
| `openrouter-extractions-api` | `openrouter` | `cloudflare/clairic`, Liquid, Perplexity, ScaleDown and other documented extraction slugs | `OPENROUTER_API_KEY` |
| `litellm-extraction-api` | `litellm` | `clairic`; requires `baseUrl` | `LITELLM_API_KEY` |
| `litellm-decisions-api` | `litellm` | your proxy `model_name` aliases (`luna` is only LiteLLM's documented example); requires `baseUrl` | `LITELLM_API_KEY` |
| `llamacpp-api`, `vllm-api`, `strands-api`, `laya-api`, `nimble-api` | same route key | documented local model IDs; require `baseUrl` | none or runtime key |

`inception-api` and both `inception/mercury-decide` OpenRouter rows stay selectable until the vendor's documented shutdown on **2026-12-28**: after that date Inception stops serving API requests and deletes access to submitted data. `/classifier list` marks each affected model. Migrate before the deadline; SubQ Snap and Alibaba `decision-model` cover similar decision jobs.

Cloudflare also needs `providers.cloudflare.accountId`, the stored `cloudflare-workers-ai` API-key credential's `env.CLOUDFLARE_ACCOUNT_ID`, or `CLOUDFLARE_ACCOUNT_ID`, in that order. Its stored API token lives under `cloudflare-workers-ai`, not `cloudflare`. Set `providers.cloudflare.gatewayId` to select an AI Gateway for Workers AI requests; the package sends it as `cf-aig-gateway-id`. An explicitly configured `headers["cf-aig-gateway-id"]` still works when `gatewayId` is absent; when both are present, `gatewayId` wins.

A provider's `baseUrl` replaces the API root before the adapter's path: `decisions`, `alpha/decisions`, `alpha/extractions`, `systemone`, `v1/systemone`, `compatible-mode/v1/systemone`, `extraction`, Microsoft's `providers/microsoft/v1/systemone`, or Cloudflare's run path. Alibaba therefore takes the workspace gateway host (for example `https://{WorkspaceId}.ap-southeast-1.maas.aliyuncs.com`), not the full endpoint. Local runtimes take the server root, for example `http://127.0.0.1:8080`. Authentication/transport headers cannot be overridden. Custom headers are supported. HTTPS is required except for loopback HTTP.

New text model IDs on built-in routes can be selected without a package release. They must actually implement that route's API; a normal chat model is not a decision model. New image capabilities require a known model or explicit custom model declaration. Set `providers.<id>.limits` only for verified account-specific envelopes; it does not assert unsupported capability.

## Verified capability scope

| Surface | Question primitives | Media | Wallet / cost | Notes |
| --- | --- | --- | --- | --- |
| OpenAI Decisions and Vercel AI Gateway | bool, choice, score | text, native JSON, local/hosted images | gateway cost captured when returned | Boolean choice values, score descriptions, image detail and prompt-cache controls are supported on the OpenAI wire.
| OpenRouter alpha Decisions | bool, choice, score; box only on TypeSafe Jev 1.14/latest | per-adapter image/audio/video/file placement; remote URLs only for documented models | `usage.cost` reported as `providerCost` | Alpha contract; media placement and limits are registry-driven.
| Google Gemini Decisions | bool, choice, score | text, images, audio, video | no bundled rate | Direct `/v1beta/decisions` with `x-goog-api-key`; question media is rejected upstream.
| OpenCode Go decisions | bool (`noul`), choice, score | text/JSON only | public USD list rates | Uses Go's System One endpoint; OpenAI Decisions is also available upstream but is not exposed here. No media or JSON-schema `response_format` claim.
| SubQ Snap | bool, choice, score | text and inline images | public USD rate | `images: [{mediaType, base64}]` with no URL and no data-URL prefix; 128 questions, 4 images (4 MiB each / 8 MiB total), 384K context.
| Alibaba Decision Model | bool, choice, score | text and inline images | no bundled rate | Workspace gateway `baseUrl` required; `image`/`images` entries carry a Base64 data URL; 16 questions, 16 images, 268,288-token context.
| Fireworks Rune | bool, choice, score | text/JSON only | no bundled rate | Public serverless `accounts/fireworks/models/rune`; 256 questions, 208 choice options, 256K context; images are rejected locally, and reasoning is not exposed.
| LiteLLM decisions | bool, choice, score | text/JSON; images only for a verified upstream model | `x-litellm-response-cost` reported as gateway cost | `/v1/decisions` through the built-in route with 128 questions and 255 choice options; `/v1/systemone` through `api: "system-one"`; aliases are operator-defined.
| Inception Mercury Decide | bool, choice, score; `extract` through `classify_extract` | text and inline images; no media with extract | no bundled rate | The Mercury API stops serving requests after 2026-12-28; the route and its two OpenRouter rows stay selectable until then and `/classifier list` marks them.
| Parallel Decisions | bool, choice, score | text/JSON only | no bundled rate | Web grounding is intrinsic; request-wide citations are returned as `citations`.
| Microsoft Foundry | bool, choice, score; no box | text/JSON and PNG/JPEG assets | account pricing | Entra bearer or API key; no published numeric image/context limits.
| Perplexity | bool, choice, score; `locate` through `classify_extract` | text and images | token estimate plus non-token search fees | `max_staleness` is ignored upstream and is not exposed.
| Sarvam | bool, choice, score | text only for Prism; Clef images require Provisioned Throughput | INR pricing requires explicit USD override | Clef is not bundled as a default.
| TypeSafe Jev | bool, choice, score; `box` on 1.14 through `classify_extract` | text and images | public USD rate | Images and box need experimental opt-ins; long context is `longContext: true`.
| Liquid hosted | bool, choice, score; typed reads through `classify_extract` | text, images, audio | public USD rate | Direct `liquid-api` reads text/number/date/spans/box/boxes/estimate through `classify_extract` questions; reads need text or OCR text in `state` and JSON states expose RFC 6901 `path`.
| Cloudflare Clef family | bool, choice, score | text, images; Clef-omni also audio/video | public USD rate | Only Clef-omni's schema exposes `videos`.
| Local System One runtimes | bool, choice, score | runtime/model specific | `unknown_pricing` | llama.cpp, vLLM, Strands, Laya and Nimble use explicit capability tiers; Transformers/mlx-vlm are in-process runtimes and have no HTTP endpoint in this package.
| Extraction | Clairic fields or typed reads | text, images, PDFs on direct Clairic; images on gateways | gateway cost captured when returned | `classify_extract` owns all reads. Fields use direct Cloudflare, OpenRouter alpha and LiteLLM extraction routes; typed questions use a decision route that supports that read: Liquid typed reads, Jev `box`, Perplexity `locate`, Inception `extract`.

Unresolved by design: no live entitlement, codec, hardware-fit, OpenCode Go response, or invoice check was run; OpenRouter alpha shapes and dynamic model catalogs can change; Cloudflare's direct Workers AI REST gateway-header requirement is internally inconsistent in official docs; and Microsoft does not publish a complete answer schema or numeric image limits. These are reported as limits, not filled with guessed support.

## Use

```text
/classifier list
/classifier status
/classifier use cloudflare-api @cf/cloudflare/clef-flash
/classifier reload
```

`use` writes only the nested `default` into trusted project `.pi/settings.json`, removing local legacy default keys and preserving unrelated settings, `fallback`, and `compare`. The project must be trusted. All calls load current settings, so `reload` validates and displays the current route rather than maintaining a separate configuration cache. To change global defaults, edit the global `pi-classifier` settings.

The model calls:

```js
classify({
  state: { ticket: "Checkout fails for every customer." },
  questions: {
    urgent: { type: "bool", instructions: "Is this urgent?" },
    team: {
      type: "choice",
      instructions: "Which team should handle this?",
      criteria: {
        billing: "Charges and refunds",
        engineering: "Errors and outages",
      },
    },
    severity: {
      type: "score",
      instructions: "How severe is the customer impact?",
      criteria: ["Minor", "Major", "Critical"],
    },
  },
});
```

`classify` accepts only classification decisions: `bool`, `choice`, `multi_choice` and `score`. Extraction reads are rejected locally with a pointer to `classify_extract`: `text`, `number`, `date`, `spans`, `box`, `boxes`, `locate`, `estimate`, and Inception `extract`. Send the identical question object to `classify_extract` to read a value instead of deciding a category.

The tool takes no provider/model parameter. Its structured result identifies the configured route and model, typed answers, reported token usage, estimated USD cost (or an explicit unavailable reason) and an available request ID. `bool.probability` is the probability of true; `choice` includes a probability per label and confidence; `score` is a probability-weighted level index (starting at zero), not necessarily an integer. Refusals are explicit typed answers. Token counts are reported when available. Each successful result includes `cost`; classifier spending is not added to Pi's session billing totals. See [Per-call costs](#per-call-costs).

OpenAI-compatible routes can also send `conversation` input items (messages, function calls/outputs and custom tool calls/outputs) when judging a prior exchange. The package validates item types but preserves the documented fields; pair them with a `state` string when you also need shared context. It also sends structured JSON state as native `input_json`, supports boolean-valued two-option choices and score-level descriptions, accepts `imageDetail`, and exposes documented `promptCache` controls. These fields are rejected on routes without the same wire contract.

Provider results are checked for probability ranges/distribution sums and decision consistency (selected choices must be most likely; supplied score distributions must match the expected score within rounding tolerance). Low confidence is a valid answer, not an error. Calibrate thresholds on your own data; scores from different providers are not interchangeable.

## Classification trees: `classify_tree`

Use `classify_tree` to follow a **nested classification tree**, rather than supply every leaf as one flat choice list. The extension orchestrates ordinary model decisions; this is not a native provider tree API. Existing `classify` and `classify_compare` behavior is unchanged.

A classification tree is an object with `roots`. Each node has an `id`, optional `description`, and optional `children`:

```json
{
  "roots": [
    {
      "id": "a",
      "description": "Describe the domain covered by category a and its descendants.",
      "children": [
        { "id": "b", "children": [{ "id": "c" }] },
        { "id": "c", "children": [{ "id": "d" }] }
      ]
    },
    { "id": "c" },
    { "id": "d", "children": [{ "id": "e" }] }
  ]
}
```

IDs must be non-empty, at most 128 characters, and unique **among siblings**. Root `c` and `a > c` are different nodes. Descriptions are at most 4096 characters; use meaningful descriptions to explain which parent branch to choose. Missing or empty `children` means leaf. Only `roots`, `id`, `description` and `children` are supported; internal-node stopping flags, path-list imports and graph references are not implemented.

Supply the same shape inline or by local file:

```js
classify_tree({
  state: "The content to classify",
  tree: "./classification-tree.json",
  instructions: "Choose the most appropriate category for this content."
});

classify_tree({
  state: { ticket: "Refund requested for a duplicate payment." },
  tree: {
    roots: [
      { id: "billing", description: "Charges, invoices and refunds" },
      { id: "technical", description: "Errors, outages and integration problems" }
    ]
  }
});
```

`instructions` is optional and at most 8192 characters. Text/JSON `state` and optional `images` use the existing classifier input rules, including named images referenced in state. Tree definitions and tree instructions remain text-only. No provider/model override is accepted. The library exports `classifyTree(params, { settings, cwd, signal? })` and the `ClassificationTree`, `ClassificationTreeNode`, `ClassifyTreeParams`, `TreeStep` and `ClassifierTreeResult` types.

### Traversal and results

The example first chooses among `a`, `c` and `d`. After choosing `a`, it chooses between `b` and `c`. If it chooses `b`, its sole child `c` is automatic. Relevant result fields are:

```json
{
  "status": "complete",
  "levels": { "Level1": "a", "Level2": "b", "Level3": "c" },
  "steps": [
    { "level": 1, "id": "a", "source": "model", "confidence": 0.9, "probabilityScope": "siblings" },
    { "level": 2, "id": "b", "source": "model", "confidence": 0.8, "probabilityScope": "siblings" },
    { "level": 3, "id": "c", "source": "automatic" }
  ],
  "providerCalls": 2
}
```

The confidence values above are illustrative. Full results also identify the configured/selected provider and model and include estimated `cost` plus reported `usage` when complete. Model confidence describes its sibling decision (or one batch), **not the whole path**. No artificial confidence is assigned to automatic steps.

- A sole sibling is followed automatically, including a sole root. This is structural inference, not model confirmation. It intentionally bypasses a possible NONE rejection of that sole option even when NONE is enabled.
- An entirely forced chain makes **zero provider calls**, needs no API key, and returns genuine zero token usage and estimated zero cost. It still requires a valid configured route. `complete` means a leaf was reached, not that the model verified the input fits that chain.
- NONE, strict ties and refusals stop the traversal with `status: "no_match"`, `"ambiguous"` or `"refusal"`. `levels` and `steps` retain only the selected prefix; no deeper category is fabricated. Exact top ties stop even when NONE is disabled.
- The selected parent path and current sibling descriptions inform each question. Unselected descendant branches are not uploaded wholesale, so parent descriptions must explain their coverage. Selection is greedy and cannot recover a wrong parent; no global best-path or calibrated path-probability claim is made.
- Configured NONE/batching behavior applies at each branching node. A wide level can consume multiple provider requests; `providerCalls`, usage and cost account for inner batches and all completed model decisions. Missing usage or unavailable prices do not become complete-looking numeric subtotals.
- The first actual decision may use configured selective fallback. After a successful decision the actual provider/model is pinned for the rest of that traversal; later failures do not replay completed levels on another route. Failures/cancellation may still have billed completed work. Images use the ordinary classifier validation and upload behavior on each branching call.

### Local-file and size limits

Classification trees must fit **2 MiB and 32 levels**; the full node structure is validated before any model call. Local files must be valid UTF-8 JSON regular files inside the session cwd with no symlink path components or URLs. Descriptor-based containment checks reuse the existing local-image boundary and support macOS/Linux; inline classification tree works on other platforms. Files are read once per `classify_tree` invocation; no persistent classification tree registry or cache is introduced.

Original classifier state/image/request protections remain. Each constructed branch question must fit the existing input limits, including its selected-path context. Tree results are bounded to 40 KiB. User-owned live verification should compare inline and file inputs, zero-call chains, deeper NONE/tie outcomes, wide sibling batching, and provider billing totals.

## Per-call costs

Every successful `classify` result and each successful `classify_compare` entry includes one of:

```json
{
  "cost": {
    "status": "estimated",
    "currency": "USD",
    "input": 0.000042,
    "output": 0,
    "total": 0.000042,
    "source": "builtin",
    "rates": { "inputPerMillion": 0.042, "outputPerMillion": 0 }
  }
}
```

This example uses 1,000 Jev input tokens. Amounts are not rounded to cents; doing so would hide most classifier charges. `source` is `builtin` for the bundled standard public rates or `configured` for explicit rates. `rates` contains the effective USD-per-million rates used. Multi-call choice processing sums all completed calls and uses `source: "aggregated"` without a single misleading rates table; `providerCalls` reports the number of completed provider requests. Usage is omitted if any completed call lacks usage, and aggregate cost is unavailable if any call lacks an estimate. These are estimates, not provider invoices: taxes, credits, free allowances, account discounts and unreported billable activity are not included. There is no network pricing lookup.

| Official route/model | Input USD / 1M tokens | Output USD / 1M tokens |
| --- | ---: | ---: |
| OpenAI Decisions `gpt-6-luna` | 0.10 | 0 |
| TypeSafe `jev-1.13.0`, `jev-1.14.0`, `jev-latest`, `jev-preview` | 0.042 | 0 |
| OpenCode Go `jev-1.14` | 0.042 | 0 |
| OpenCode Go `gemini-decision-1` | 0.10 | 0 |
| OpenCode Go `gpt-6-luna-decision` (≤ 272K input tokens) | 0.10 | 0 |
| Perplexity `pplx-decider-v1.3`, `pplx-decider-latest`, `pplx-decider-v1.2`, `pplx-decider-v1.1-27b`, `pplx-decider-v1-27b` | 0.02 | 0 |
| Perplexity `pplx-decider-flash-v1.3`, `pplx-decider-flash-latest`, `pplx-decider-flash-v1.2` | 0.01 | 0 |
| Cloudflare `@cf/cloudflare/clef` | 0.24 | 0 |
| Cloudflare `@cf/cloudflare/clef-flash` | 0.038 | 0 |
| Cloudflare `@cf/cloudflare/clef-omni` | 0.15 | 0 |
| Cloudflare `@cf/cloudflare/clairic` | 0.10 until 2026-12-01, then 0.24 | 0 |
| Liquid `d1.2` | 0.02 | 0 |
| Liquid `d1.2-ultra` | 0.042 | 0 |
| SubQ `subq-snap-1.2`, `subq-snap-latest` | 0.04 | 0 |
| Cloudflare `typesafe/jev` | 0.042 | 0 |

Sources: [OpenAI Decisions pricing](https://developers.openai.com/api/docs/guides/decisions#pricing-and-availability), [OpenAI rates](https://developers.openai.com/api/docs/pricing), [OpenCode Go](https://opencode.ai/docs/console/go/), [TypeSafe models](https://docs.typesafe.ai/models), [Perplexity Decisions](https://docs.perplexity.ai/docs/decisions/quickstart#pricing), [Perplexity changelog](https://docs.perplexity.ai/docs/resources/changelog), [Clef](https://developers.cloudflare.com/workers-ai/models/clef/), [Clef Flash](https://developers.cloudflare.com/workers-ai/models/clef-flash/), [Clef-omni](https://developers.cloudflare.com/workers-ai/models/clef-omni/), [Clairic](https://developers.cloudflare.com/workers-ai/models/clairic/), [Cloudflare Jev](https://developers.cloudflare.com/ai/models/typesafe/jev/), [Liquid d1.2](https://docs.liquid.ai/lfm/models/d1). Aliases can move and public prices can change; explicit overrides take precedence. Perplexity's `pplx-decider-latest` now selects v1.3 and `pplx-decider-flash-latest` selects Flash v1.3; revalidate thresholds tuned on earlier models. Its [model names](https://docs.perplexity.ai/docs/decisions/quickstart#model-names) documentation maps the older v1/v1.1 IDs in the discovery catalog to v1.2 and bills them at its rate. New text model IDs may already be selected through settings, but this cost feature does not change image capability declarations.

Sarvam publishes Prism's rate in INR (₹4 per million input tokens, zero output tokens). This package reports USD, so `sarvam-api` has no bundled rate and returns `cost.reason: "unknown_pricing"` until you set `providers.sarvam.pricing` with a verified USD rate. No exchange rate is invented.

When reported, cache reads and writes are exposed as `usage.cachedInputTokens` and `usage.cacheWriteTokens`. They are **included** in input tokens, not additional tokens. Input cost is `(ordinary input × input rate + cache reads × cached-input rate + cache writes × cache-write rate) / 1,000,000`; output cost uses its separate rate. OpenAI's bundled cached-input rate is $0.01/M and default 30-minute write rate is $0.125/M, with all input rates doubled above 272,000 input tokens. OpenCode Go's `gpt-6-luna-decision` uses the same cached rates and the same documented doubling above 272,000 input tokens. Cloudflare Jev's bundled cached-input rate is zero. Unexpected 12-hour writes are unavailable rather than priced as 30-minute writes.

If pricing or usable token counts are missing, `cost` is `{ "status": "unavailable", "currency": "USD", "reason": "unknown_pricing" }` (or `missing_usage`, `invalid_usage`, `missing_cache_pricing`, `calculation_overflow`). No numeric amounts are returned in that case. Zero means a calculated zero, never an unknown charge. Failed or cancelled calls may still be billable but do not have reliable cost results; a fallback success reports only the successful request, not a total for prior attempts. Comparison callers must not treat a sum of available estimates as complete if any entries failed or have unavailable costs.

### Explicit deployment, gateway and custom pricing

Set `providers.<id>.pricing` to a map keyed by the **selected model ID** (Azure deployment name for Microsoft). Rates are non-negative finite USD per million tokens; input and output rates are required. Cache rates are optional, but reported cache activity needs the matching rate. Configured rates replace, rather than merge with, bundled rates. Custom providers accept the same `pricing` map.

```json
{
  "pi-classifier": {
    "providers": {
      "microsoft": {
        "pricing": {
          "my-decision-deployment": {
            "inputPerMillion": 0.1,
            "outputPerMillion": 0
          }
        }
      }
    }
  }
}
```

The numbers above are illustrative, **not a claim about Azure pricing**. Use your deployment's actual rates. Optional keys are `cachedInputPerMillion` and `cacheWritePerMillion`. Overrides specify effective rates; no automatic long-context multiplier is applied to them. Microsoft deployments, OpenRouter, unverified model IDs and custom or regional endpoints require verified explicit rates. Built-in prices apply only to exact known models on their official endpoint; a compatible gateway does not inherit the upstream provider's price. Misconfigured selected rates fail before a request; missing rates do not prevent classification.

## Choice limits by provider

The artificial **64-choice cap has been removed** from both runtime validation and the tool schema. Known official model routes use their documented 255-option wire maximum. Unknown model/endpoint limits are left to the provider unless you configure `providers.<id>.maxChoices` (also available on custom providers). The package accepts **1–1000 questions per call** as a documented envelope; each route enforces its own lower limit. The 128-character limit applies to an option's name, not to the option count.

| Provider/model | Documented upstream choice options per question | Evidence/qualification |
| --- | --- | --- |
| TypeSafe Jev | Up to 255 | [Choice docs](https://docs.typesafe.ai/primitives/choice); current Jev service documentation |
| OpenAI Decisions `gpt-6-luna` | 2–255 | [API reference](https://developers.openai.com/api/reference/resources/decisions/methods/create), confirmed from official indexed search results; direct reference fetch returned 404 during this investigation |
| Sarvam Prism | 2–255 | [Decision API reference](https://docs.sarvam.ai/api-reference/decisions/systemone) |
| Perplexity v1.3, Flash v1.3, v1.2, Flash v1.2 and documented aliases (including catalog v1/v1.1 IDs) | 1–255 | [Request limits](https://docs.perplexity.ai/docs/decisions/quickstart#request-limits) and [model names](https://docs.perplexity.ai/docs/decisions/quickstart#model-names) |
| Cloudflare Clef | 2–255 | [Official input schema](https://developers.cloudflare.com/workers-ai/models/clef/schema-input.json) |
| Cloudflare Clef Flash | 2–255 | [Official input schema](https://developers.cloudflare.com/workers-ai/models/clef-flash/schema-input.json) |
| Cloudflare Clef-omni | 2–255 | [Official input schema](https://developers.cloudflare.com/workers-ai/models/clef-omni/schema-input.json) |
| Liquid `d1.2`, `d1.2-ultra` | 2–255 | [Liquid Decisions reference](https://docs.liquid.ai/api/reference/decision-models/make-decisions) |
| SubQ Snap | 2–255 | [Decisions API](https://docs.subq.ai/endpoints/decisions-api) |
| Alibaba `decision-model` | 1–255 | [Decision Model API](https://www.alibabacloud.com/help/en/model-studio/decision-model-api) |
| Fireworks Rune | Up to 208 | [System One decisions API](https://docs.fireworks.ai/api-reference/post-systemone) |
| LiteLLM decision gateways | 2–255 on `/v1/decisions`; 1–255 on `/v1/systemone` | [LiteLLM decisions](https://docs.litellm.ai/docs/decisions); LiteLLM validates 1–128 questions and the choice range before calling a provider |
| OpenCode Go decision models | Not independently verified for this route | Automatic batching stays off unless `providers["opencode-go"].maxChoices` is set from a verified endpoint contract |
| Cloudflare-hosted Jev | Not independently verified | Do not assume direct-TypeSafe limits apply to every gateway |
| Microsoft Decision-1 | Not specified in the fetched guide | [Foundry guide](https://learn.microsoft.com/en-us/azure/foundry/foundry-models/how-to/use-foundry-models-microsoft-decision) |
| OpenRouter-hosted Jev / custom routes | Endpoint-dependent; not verified | Requires the selected gateway/model's contract |

A documented upstream maximum is not a live deployment guarantee. Limits are matched to known model IDs on official endpoints; other deployments and gateways must not silently inherit an upstream model's limit. A configured `maxChoices` must be a safe integer of at least 2 and must reflect that endpoint's actual capability.

### Optional NONE and sequential choice batching

Both settings default to `false`:

```json
{
  "pi-classifier": {
    "none_of_above_choice": true,
    "remove_choice_limits": true
  }
}
```

`remove_choice_limits: true` **requires** `none_of_above_choice: true`. Both `classify` and `classify_compare` reject an invalid pair before any provider request, with:

```text
remove_choice_limits requires none_of_above_choice: true. No classifier request was sent.
```

With only `none_of_above_choice` enabled, the extension adds a collision-safe internal NONE option to every choice question. That option consumes one slot: a 255-option provider can accept 254 real choices plus NONE in a single request. If the list exceeds that capacity while `remove_choice_limits` is false, the call fails locally with instructions to enable both flags or reduce the list.

With both flags enabled, the extension walks the choices in their JavaScript/JSON object enumeration order, sending at most `maxChoices - 1` real choices plus NONE per batch. On a 255-option model this is **254 + 1**. A question advances only if NONE's probability is **strictly greater than every real option's probability**, not merely because the provider picked NONE and not necessarily greater than 50%. A unique real winner ends that question. An exact tie for top probability returns `{ "type": "ambiguous" }`. If all batches reject, the answer is `{ "type": "no_match" }`. Typed refusals stop that question without advancing.

With Perplexity web grounding, evidence from each completed batch is retained in call order under `webGrounding.searchResults`. Fetched results are retained the same way.

Batching is **sequential first-match selection**, not a global best-choice guarantee. An early acceptable result can hide a better later option, and NONE itself can be unreliable. Returned choice probabilities cover only the winning batch's real options, with `probabilityScope: "batch"` and a separate `noneOfAboveProbability`; those real probabilities plus NONE sum to approximately one. Unseen options are not assigned fabricated zeros. The internal NONE label is never returned as the selected real choice. Ordinary calls without these flags retain their previous answer shapes.

Multiple choice questions progress independently in shared rounds; settled questions and bool/score questions are not resent. Images are prepared once per selected route and included in the required requests. Each request may be billed. Usage and estimated cost cover all completed calls in a successful result, with `providerCalls` for transparency. A multi-call result omits a single `requestId` because no one ID represents every request. If a later request fails after partial completion, the operation may have incurred charges; HTTP 401/404/429 after completed batches does not replay the operation on a fallback route.

For an endpoint without a known limit, automatic batching fails before any request until you set its verified `providers.<id>.maxChoices` or `customProviders.<id>.maxChoices`. This setting does not remove context-window, input-byte, image, output-size, timeout or cancellation protections. The 2 MiB original text/questions limit and 40 KiB returned-result limit remain in place. No automatic tree construction, retrieval, hidden model switching or cross-batch probability normalization is performed.

## Perplexity `locate` and web grounding

Perplexity v1.3 adds a `locate` question that returns verbatim text spans with Unicode-character offsets. `locate` is an extraction read, so it is sent through **`classify_extract`**. It requires a string `state`, no images, and `pplx-decider-v1.3`, `pplx-decider-flash-v1.3`, or the matching `-latest` alias. Other routes reject it locally.

```js
classify_extract({
  state: "AeroPress arrived broken; email help@brewco.example.",
  questions: {
    products: { type: "locate", instructions: "Every product name mentioned" },
  },
});
```

Each answer has `{ type: "locate", value: [text...], spans: [{ start, end, text, score, searchResult? }] }`. `end` is exclusive. The package checks each span against the original state or, when `searchResult` is present, against that search result's snippet. No span is fabricated when nothing matches.

Set `mode: "web_grounding"` only when the answer should use public web evidence. Perplexity sends one search query per question containing the question text and the start of `state`, then adds the results to the model's input. A URL-only string `state` is fetched before searching. Perplexity documents `max_staleness` as accepted but currently ignored, so this package does not expose a `maxStaleness` option and does not claim a page-age check.

```js
classify({
  mode: "web_grounding",
  state: "Claim: the telescope launched in December 2021.",
  questions: { supported: { type: "bool", instructions: "Is the claim supported?" } },
});
```

The result adds `webGrounding.searchResults` (and `webGrounding.fetchedResults` when a page was fetched). `cost.nonToken.webGrounding` reports the documented maximum search fee from one search per question and the exact successful-fetch fee. Perplexity does not report the number of searches actually billed, so the search amount is an upper bound: duplicate queries may share a search and failed searches are not billed. Fetched text and search evidence are already included in `usage.input_tokens`. Grounded requests are limited to 100 questions by the provider; the common 32-question package limit still applies.

Grounded `locate` requires ordinary text state, not a URL-only state, and is sent through `classify_extract` with `mode: "web_grounding"`; its result carries the same `webGrounding` evidence. A span found in search evidence has `searchResult`, and its offsets refer to that result's snippet.

## Liquid d1.2 typed reads and media

`liquid-api` uses `POST https://api.liquid.ai/decisions/v1/systemone` with `LIQUID_API_KEY`. Classification uses `classify` (bool, choice, multi_choice, score). Every read uses `classify_extract`: `text`, `number`, `date`, `spans`, `box`, `boxes` and `estimate`. Both tools select the same `d1.2` or `d1.2-ultra` route. Values are read, not converted: a number answer keeps the printed `text`, `unit`, `span` and `found` probability when the provider reports them. Spans count Unicode code points; JSON object positions use the provider's two-space-indented rendering.

```js
classify_extract({
  state: "Invoice total: 1234.50 EUR, due 03/04/2026.",
  questions: {
    total: { type: "number", instructions: "Invoice total", unit: "EUR" },
    due: { type: "date", instructions: "Payment due date" },
    people: { type: "estimate", instructions: "How many people attended?", range: [0, 60], step: 1, unit: "people" },
  },
});

classify({
  state: "Invoice total: 1234.50 EUR, due 03/04/2026.",
  questions: {
    topics: { type: "multi_choice", instructions: "Which topics apply?", criteria: { billing: "Charges", delivery: "Shipping" } },
  },
});
```

Each `classify_extract` answer uses the extraction shape: `{ type, value, ...metadata }`. `text` puts the read string in `value`. `number` and `date` keep a present-but-unparseable value as `value: null`, together with the provider's `found`, `text` and `span` metadata; this is different from a value that was not found at all. `spans` and `boxes` put the matched passage texts or box edges in `value` and return provider slot semantics separately: `presence` gives each slot's probability, `spans`/`boxes` retain slots at or above 0.5, and `atLeast: true` means more matches may exist. `box` returns one normalized box with `confidence`. `estimate` returns `value` with an `interval` and optional `unit`; request ranges and returned intervals may be negative or fractional. Multi-select answers stay in `classify` and use `choices` plus independent per-label probabilities that do **not** sum to one.

Liquid images are top-level `{ content_type, base64 }` entries, not Jev assets. The package validates local PNG/JPEG/WebP files and allows eight images, each within 10,000 32×32 patches and a 100:1 aspect ratio. Liquid documents exactly one image for `box` and `boxes` questions, so those reads are rejected locally unless exactly one image is supplied; other reads keep the eight-image limit. Reads and spans point into the state text; a value that appears only in an image is not found, so send the document's text or OCR text as `state`. Audio is sent in a top-level `audio` array as WAV, MP3, FLAC or OGG; up to eight clips and 300 seconds total are documented by Liquid. Video is not documented for Liquid and is rejected locally. Codec compatibility and clip duration remain provider-owned; the package validates container bytes and transport size, not decoded audio length.

## Clef-omni media

`@cf/cloudflare/clef-omni` uses Clef's Workers AI body shape with `model: "clef-omni"` and the same noul/choice/score answers. It adds top-level `audio` and `videos` arrays beside `images`:

```js
classify({
  state: "Describe the reported problem.",
  questions: { urgent: { type: "bool", instructions: "Needs urgent intervention?" } },
  media: [
    { type: "audio", path: "call.mp3" },
    { type: "video", path: "demo.mp4" },
  ],
});
```

Local audio may be WAV, MP3, FLAC or OGG; local video may be MP4 or WebM. Container bytes must match. The documented provider maxima are four audio clips of 8 MiB and 300 seconds each, and two videos of 16 MiB and 60 seconds each with at most 16 MiB combined audio/video. Existing package request and image limits still apply. Duration and codec compatibility are enforced by the provider, not by the package. Media on other Cloudflare models is rejected locally instead of being silently dropped.

## Extraction: `classify_extract`

Use **`classify_extract`** for every read; it never makes a classification decision. It selects the configured default route and accepts exactly one of two request shapes:

- `fields` sends Clairic-shaped field specifications to `clairic-api`, `openrouter-extractions-api` or `litellm-extraction-api`.
- `questions` sends typed extraction questions (`text`, `number`, `date`, `spans`, `box`, `boxes`, `locate`, `estimate` and Inception `extract`) to the configured decision route. This is how direct `liquid-api` `d1.2` and `d1.2-ultra` reads are reached, and it keeps Jev box, Perplexity locate and Inception extract reachable now that `classify` answers classification decisions only.

Route capability checks do not change with the tool. A route that never supported a read still rejects it locally, extraction-field routes reject typed questions, and a `bool`, `choice`, `multi_choice` or `score` question sent to `classify_extract` is rejected with a pointer to `classify`. The library exports `extract(params, { settings, cwd, signal? })`.

```js
classify_extract({
  state: "Invoice INV-2291, issued 2026-09-02, net 30.",
  fields: {
    invoice_number: { type: "text" },
    due_date: { type: "date", instructions: "Issue date plus payment days" },
    days_to_pay: { type: "estimate", min: 0, max: 120, step: 1 },
  },
  referenceDate: "2026-11-20",
});
```

Clairic field types are `text`, `number`, `compute`, `date`, `time`, `datetime`, `duration`, `boolean`, `enum`, `object`, `list`, `estimate` and `forecast`. The tool validates names and documented field keys, including nested `properties` and `items`. Each result answer contains the provider's `type`, `value`, and any documented metadata it returned, such as `span`, `confidence`, `source`, `mean` or `quantiles`. `truncated: true` means generated fields were incomplete or invalid; do not treat that output as complete.

Caller options use `includeQuantiles` and `returnStateText`; adapters send the documented snake_case wire keys. Direct Clairic accepts PNG/JPEG/WebP images and PDF documents as local files, with optional clockwise `rotation: 0 | 90 | 180 | 270` on an image descriptor. It allows at most four rendered images/PDF pages combined, 4 MiB per file and 8 MiB combined decoded media. OpenRouter Extractions uses `assets` instead, does not accept PDFs on the Clairic model, and enforces per-model field tiers and keys from its native schema. Liquid images require estimate-only fields with text list items; ScaleDown accepts one PDF or image and no simultaneous text state; LiteLLM `/v1/extraction` supports Clairic-shaped fields and images but not PDFs. Remote URLs and encrypted PDFs are rejected. Exact PDF page rendering and character-offset units remain provider-owned. Current direct Clairic pricing is $0.10 per million input tokens until 2026-12-01 and $0.24 afterward; output generation is not charged separately. Configure an explicit `pricing` override if your account has different rates.

### Typed extraction questions

`questions` uses the same question objects previously accepted by `classify`, the same route capability checks, the same default-then-fallback policy, and the same usage/cost reporting. It returns extraction answers instead of decision answers:

```js
classify_extract({
  questions: {
    total: { type: "number", instructions: "Invoice total", unit: "EUR" },
    vendors: { type: "spans", instructions: "Every vendor name", max: 8 },
    logo: { type: "box", instructions: "Locate the vendor logo on the attached page" },
  },
  state: "Invoice total: 1234.50 EUR. Vendor: Brew Co.",
  images: ["invoice.png"],
});
```

Every answer is `{ type, value, ...metadata }`, where `value` is the read itself and metadata is provider-reported: `span`, `found`, `path`, `unit`, `text`, `interval`, `confidence`, `presence`, `count`, `atLeast`, `spans`, `boxes` or `notStated` as applicable. `refusal`, `no_match` and `ambiguous` are explicit `type` values with `value: null`. `truncated` is always `false` here because typed reads validate values instead of generating fields. `citations`, `webGrounding` and `attemptedRoutes` appear when the answering route provides them.

Question mode accepts local path strings or named `{id, path}`/`{id, url}` images referenced with `{$image:id}`, media on routes that document it, and `mode: "web_grounding"` for Perplexity locate. Field mode keeps its local-path/`rotation` image contract. `documents`, `referenceDate` and `options` are field-mode only, and both modes are rejected together in one request.

## Microsoft Decision-1 on Foundry

Deploy `Microsoft-Decision-1` in Microsoft Foundry, then configure the **resource endpoint**, API key, and actual **deployment name**:

```json
{
  "pi-classifier": {
    "default": { "provider": "microsoft-api", "model": "my-decision-deployment" },
    "providers": {
      "microsoft": {
        "baseUrl": "https://YOUR-RESOURCE.services.ai.azure.com",
        "apiKey": "${AZURE_API_KEY}"
      }
    }
  }
}
```

The extension appends `/providers/microsoft/v1/systemone`. It uses the `api-key` header by default; set `providers.microsoft.authMode: "bearer"` when the configured key is an Entra token (`https://cognitiveservices.azure.com` resource). The catalog name is only a discovery entry: `model` must match your deployment, which may have another name. Microsoft Decision-1.1 supports text/JSON bool (wire type `noul`), choice, score and local PNG/JPEG images through the documented `assets` map and `image:<name>` references; box is rejected. The selected deployment is reported in results even if Foundry returns a different underlying model name. If Microsoft omits confidence, choice confidence is derived from the selected probability and score confidence from the largest level probability. Microsoft does not publish a complete answer schema or numeric image/context limits in the current guide; verify those details on your deployment.

## Sarvam Prism

`sarvam-api` calls `POST https://api.sarvam.ai/v2/systemone` with the `api-subscription-key` header. Select it explicitly; installing this package does not change the existing default route. Its only built-in model is `sarvam-prism`.

```json
{
  "pi-classifier": {
    "default": { "provider": "sarvam-api", "model": "sarvam-prism" }
  }
}
```

The credential is `providers.sarvam.apiKey`, Pi's stored `sarvam` API-key credential, or `SARVAM_API_KEY`. Prism supports text/JSON state and `bool` (wire `noul`), `choice`, and `score` questions. It returns a yes probability, a top choice with per-option probabilities, or a probability-weighted score, all checked by the same distribution and consistency rules as other decision providers. Sarvam score answers must include the documented probability distribution. Prism rejects images; the Provisioned Throughput-only `clef` model accepts local base64 images in the documented `images` array. Both models accept `api-subscription-key` by default; set `providers.sarvam.authMode: "bearer"` for a bearer key. Media, web grounding, `locate`, and `box` are rejected locally. Prism choice questions need 2–255 options and Clef needs 1–255; score questions need 2–10 levels.

Provider errors are reported with the standard safe HTTP error plus a whitelisted Sarvam code, field path and request ID when present. Untrusted field paths and request IDs that contain the active API key are omitted, including response-header request IDs before falling back to the body; raw provider text and credentials are never printed. Selecting a custom `baseUrl` does not inherit the bundled USD pricing; set `providers.sarvam.pricing` explicitly if you need a cost estimate. Clef requires Provisioned Throughput access; an unavailable entitlement returns a safe HTTP error rather than a silent fallback.

## OpenCode Go decisions

Select `opencode-go-api` explicitly:

```json
{
  "pi-classifier": {
    "default": { "provider": "opencode-go-api", "model": "jev-1.14" }
  }
}
```

The built-in route posts to `https://opencode.ai/inference/go/systemone/v1/systemone` with `Authorization: Bearer`. It reuses Pi's stored `opencode-go` API-key credential, `providers["opencode-go"].apiKey`, or `OPENCODE_API_KEY`, in that order. It does not use the separate `opencode` credential slot or any OAuth session. A 401 means the key is invalid; a 403 means the key is not entitled to Go or the selected model.

The three documented decision models expose text/JSON `bool` (wire `noul`), `choice`, and `score` answers with the same probability validation used by other System One routes. OpenCode also documents an OpenAI Decisions endpoint and chat-style media parts for some models, but this route does not claim those mappings, JSON-schema `response_format`, box answers, or an automatic fallback. Changing `baseUrl` points the built-in route elsewhere and drops its bundled public prices.

Prices are OpenCode's USD list rates, not invoice amounts. Go usage within a subscription allowance is reported separately by OpenCode and is not inferred from the estimate. Decision and embedding requests do not require the `x-opencode-session` header, so none is sent.

## Fallback and explicit comparison

`classify` uses the default first. It tries configured `fallback` entries in order **only** after a missing API key or an explicit HTTP **401, 404, or 429**. Each resolved endpoint/model is selected at most once in the fallback chain; explicitly configured choice batching can make multiple requests on that selected route. When fallback is exercised, `attemptedRoutes` identifies the routes considered, including missing-key failures.

No automatic fallback occurs after 403/policy refusal, 400/422, 5xx, timeout, network failure, cancellation, malformed answers, input/capability/configuration errors, low confidence, or typed refusals. Each candidate validates the original input against its own capabilities; incompatible images or box questions stop the chain, never silently drop input. Every attempted request has its own timeout. Crossing billing providers and sharing state with them happens only through explicitly configured route pairs. Omit `fallback` or use `[]` to disable it.

Use **`classify_compare`** only when you explicitly want a model comparison. It accepts the same `{ state, questions, images? }` as `classify`, runs exactly the entries in `compare` sequentially, and never substitutes the default, uses fallback, or changes settings. Every entry is a separate potentially billable classification; configured choice batching can make multiple provider requests for that entry. Responses contain labeled `results` with status, duration in milliseconds, typed answers/token usage and estimated cost (or an unavailable reason) on success, or safe errors. A failed entry does not discard successes. Duplicate endpoint/model entries report an error without another call. Cancellation retains completed results, records an in-flight cancellation when present, sets `cancelled`, and prevents later requests. Scores from different models are not assumed to be calibrated equally.

You can also run `/classifier compare <JSON params>`, for example:

```text
/classifier compare {"state":"Checkout is down.","questions":{"urgent":{"type":"bool","instructions":"Is this urgent?"}}}
```

The library exports `compareClassifiers(params, { settings, cwd, signal? })`. Neither tool accepts provider/model overrides. A missing or empty `compare` list is a configuration error and makes no calls. Comparison output can be larger than a single result; use the tool rather than the command for full structured results (command messages are truncated to 16,000 characters).

### Images and experimental Jev box answers

Pass `images: ["photo.png"]`. Images are attached in order alongside state. OpenAI, Perplexity and Clef/Clef Flash support images. Cloudflare-hosted Jev and the built-in OpenRouter route are text-only in this package.

Local image inputs are non-animated PNG/JPEG/WebP regular files inside the session cwd, with no symlink components or inline base64. Safe descriptor-based loading supports macOS (requires the OS `/usr/sbin/lsof`) and Linux (`/proc`). Images are fully decoded locally before upload. Per-route image limits come from the published contracts: eight on Perplexity and hosted Liquid, four on Clef and Clef-omni, four on SubQ Snap (4 MiB each, 8 MiB combined), eight on Microsoft per question, 16 on Inception and Mercury/Baseten OpenRouter adapters, 16 on Alibaba Decision Model, 100 on HeyGen, 128 on GPT-6 Luna Decisions, and 128 as the package envelope. Each existing route keeps its documented byte and patch constraints; images are not silently resized. Text/JSON plus questions remain limited to 2 MiB, while the question count uses the documented envelope and each route's lower limit.

Named hosted URLs on OpenAI and on OpenRouter's documented Gemini/HeyGen Decisions models do not require local file loading. They are passed directly to the selected endpoint, never downloaded by this package; OpenRouter adapters place them in top-level `state` image parts and reject other placements. The provider must be able to access them and enforces remote image format/size limits; local byte/pixel validation cannot inspect them. URLs must use HTTP(S), with no credentials or fragment. Do not send sensitive URLs unless you intend to share them with that endpoint.

TypeSafe Jev images are experimental and require opt-in. Use PNG/JPEG. Each side must be **280–1568 pixels**, with total area 78,400–2,458,624 pixels; resize or pad beforehand. These limits also apply to custom SystemOne image routes using Jev's assets protocol:

```json
{
  "pi-classifier": {
    "defaultProvider": "typesafe-api",
    "defaultModel": "jev-preview",
    "providers": {
      "typesafe": {
        "experimentalImages": true,
        "experimentalBox": true
      }
    }
  }
}
```

With an image, `classify_extract({ state, images: ["scene.png"], questions: { target: { "type": "box", "instructions": "Find the mug in the first image." } } })` returns normalized `top`, `bottom`, `left`, `right` edges and confidence as `{ type: "box", value: { top, bottom, left, right }, confidence }`. Box needs Jev 1.14 (`jev-preview` or `jev-1.14.0`) and both opt-ins. It is not production-grade localization. A box does not mean the object exists: pair it with a bool existence question sent through `classify` when necessary.

### Named images and composable image content

Existing `images: ["photo.png"]` still attaches every image to shared state in order. Alternatively, use named descriptors:

```json
{
  "state": { "scene": { "$image": "scene" } },
  "images": [
    { "id": "scene", "path": "scene.png" },
    { "id": "target", "path": "reference.jpg" }
  ],
  "questions": {
    "present": {
      "type": "bool",
      "instructions": ["Does the scene contain the object shown here? ", { "$image": "target" }]
    }
  }
}
```

Image IDs must be unique, 1–64 letters/digits/underscores/hyphens. Each named image must be referenced, and every reference must resolve. The exact object `{"$image":"id"}` is reserved for image references, not ordinary JSON data. Named images are not also attached automatically. Ordinary provider-looking JSON, such as an `image_url` key, remains text/data and cannot inject native image parts.

`instructions` and criterion descriptions accept either the existing text string or an ordered array of strings and image references. Jev preserves these as structured arrays with asset references. Other supported adapters concatenate adjacent text parts; include spaces/newlines where needed. For Jev, criterion descriptions can include visual examples:

```json
{
  "type": "choice",
  "instructions": "Which reference most resembles the scene?",
  "criteria": {
    "good": ["Correct assembly: ", { "$image": "good_example" }],
    "bad": ["Incorrect assembly: ", { "$image": "bad_example" }]
  }
}
```

Declare these images in the surrounding request's `images` list. The same content form works for each score level and bool true/false descriptions on Jev.

| Placement | Jev assets protocol | OpenAI Decisions | Perplexity Decisions | Clef / Flash |
| --- | --- | --- | --- | --- |
| Legacy shared local paths | Yes, opt-in | Yes | Yes | Yes |
| Named references in shared state | Yes, opt-in | Yes | Yes | No |
| Images in question instructions | Yes, opt-in | Yes | No | No |
| Images in criteria | Yes, opt-in | No | No | No |
| Named hosted URL descriptors | No | Yes | No | No; OpenRouter Gemini/HeyGen accept them as top-level state image parts |
| Top-level image/audio media | No | No | No | Clef-omni audio/video and Liquid images/audio use provider-specific base64 objects |

For OpenAI, replace a named local descriptor with `{"id":"target","url":"https://example.com/reference.jpg"}` and reference it in state or instructions. Nested JSON state is represented as text fragments interleaved with the referenced images; it is not an upstream JSON object containing embedded native parts. Unsupported placements fail locally before a request, including on fallback and comparison routes. No image is silently dropped or moved.

Jev uploads each used named image once per provider call. Choice batching sends only assets referenced by that batch, so images used only by settled questions or later criteria are not sent unnecessarily. Reusing an image reference still counts each occurrence against Jev's expanded request limits; the server may reject a request after re-encoding/expansion. No automatic image splitting, resizing or multipart upload is performed.

### Local bounding-box visualization and cropping

Use **`classifier_box_image`** with a local image and a returned normalized box:

```json
{
  "image": "scene.png",
  "box": { "top": 0.25, "bottom": 0.82, "left": 0.44, "right": 0.84 },
  "mode": "overlay"
}
```

The default `overlay` mode draws the box. Set `mode: "crop"` to extract its region. This tool is local-only: no classifier request, provider charge, URL download or file write. It returns an inline PNG plus dimensions and the pixel-space box. Local input limits are 5 MiB and 16 megapixels; the PNG output is limited to 10 MiB. Coordinates refer to stored image dimensions, without automatic EXIF rotation. Verify you are using the same image that the provider evaluated.

The library exports `renderClassifierBox(params, { cwd, signal? })`, which returns PNG base64 data, MIME type, dimensions, pixel box and mode. Saving the result is the caller's responsibility. A box is not proof that an object exists; check existence separately.

Clef-omni's official input schema establishes the hosted video contract used here. Video is rejected on other Cloudflare models and gateways. Segmentation masks, image generation/editing and gateway image parity are not implemented; Liquid `boxes` and Clairic documents have provider-specific contracts described above.

## Custom providers

Like image-gen, `customProviders` adds a named endpoint and explicit model list. Supported protocols are `openai-decisions`, `openrouter-decisions`, `gemini-decisions`, `inception-decisions`, `parallel-decisions`, `local-system-one`, `perplexity-decisions`, `sarvam-system-one`, `system-one`, `liquid-system-one`, `cloudflare-system-one`, `cloudflare-clairic`, `openrouter-extractions`, `litellm-extraction`, and `microsoft-system-one` (Foundry resource root and API-key or Entra bearer authentication); `subq-system-one`, `alibaba-system-one` and `fireworks-system-one` exist for custom endpoints that reproduce those verified wire contracts. A custom URL cannot make an arbitrary API compatible. Custom IDs must not shadow built-in provider/route IDs.

```json
{
  "pi-classifier": {
    "defaultProvider": "local-decisions",
    "defaultModel": "my-decision-model",
    "customProviders": {
      "local-decisions": {
        "api": "system-one",
        "baseUrl": "http://127.0.0.1:8133/v1",
        "apiKey": "${LOCAL_DECISIONS_KEY}",
        "models": [{ "id": "my-decision-model", "input": ["text"] }]
      }
    }
  }
}
```

Custom endpoints use their route ID as the Pi stored-credential provider ID. They have no implicit environment variable; use an explicit key reference. SystemOne image endpoints must implement Jev's assets protocol, declare image input and opt into `experimentalImages`. Box additionally requires `box: true` on the model and `experimentalBox: true` on the provider.

### LiteLLM decision gateways

LiteLLM serves decision models on `POST /v1/decisions` (OpenAI shape) and `POST /v1/systemone` (System One shape) with normal proxy virtual-key auth. Add the decision model to `model_list`; the client sends that deployment's `model_name` alias and LiteLLM resolves it to `litellm_params.model`. Aliases are operator-defined, so this package does not treat a backend model id as a universal alias.

The built-in `litellm-decisions-api` route uses the OpenAI Decisions wire against `/v1/decisions`. It requires `providers.litellm.baseUrl` (for example `https://litellm.example/v1`) and `LITELLM_API_KEY` or a stored `litellm` credential. The `luna` entry in `/classifier list` is LiteLLM's own documentation example; select any `model_name` from your proxy without a package release:

```json
{
  "pi-classifier": {
    "default": { "provider": "litellm-decisions-api", "model": "my-decision-alias" }
  }
}
```

LiteLLM returns spend in `x-litellm-response-cost`, which is reported as `providerCost`; the token estimate is not replaced. LiteLLM validates 1–128 questions on both routes and 2–255 choice options on `/v1/decisions` before calling a provider, so the built-in route encodes 128 questions and 255 choices. Text-only payloads work on both routes. Image input depends on the selected upstream model and release, so the built-in route lists only a text model; declare images through a `customProviders` route for a model you have verified. The route uses the OpenAI Decisions wire, so OpenAI-only controls (`promptCache`, `conversation`, `imageDetail`) are forwarded as-is; a routed upstream that does not implement them may reject the request. For `/v1/systemone`, use `api: "system-one"` with the same base URL:

```json
{
  "pi-classifier": {
    "default": { "provider": "litellm-systemone", "model": "my-decision-alias" },
    "customProviders": {
      "litellm-systemone": {
        "api": "system-one",
        "baseUrl": "https://litellm.example/v1",
        "apiKey": "${LITELLM_API_KEY}",
        "models": [{ "id": "my-decision-alias", "input": ["text"] }],
        "maxChoices": 255
      }
    }
  }
}
```

Set `maxChoices` from the deployment's verified limit before choice batching. Custom gateways do not inherit bundled upstream prices; set `pricing` from your actual LiteLLM rates.

### OpenRouter pricing and choice limits

The built-in `openrouter-api` route targets the documented `POST /api/v1/systemone` endpoint. It has no bundled USD price and no verified choice cap. Set both from your account and the selected model when you need cost reporting or choice batching:

```json
{
  "pi-classifier": {
    "providers": {
      "openrouter": {
        "apiKey": "${OPENROUTER_API_KEY}",
        "pricing": { "typesafe/jev-1.13": { "inputPerMillion": 0.042, "outputPerMillion": 0 } },
        "maxChoices": 255
      }
    }
  }
}
```

The legacy `openrouter-api` System One route remains text-only in this package. Use `openrouter-decisions-api` for `POST /api/alpha/decisions` and `openrouter-extractions-api` for `POST /api/alpha/extractions`. Both are alpha contracts: media placement, question support and extraction field tiers are selected by model/provider capability registries, and `usage.cost` is reported as `providerCost` without being substituted for the token estimate.

### Hosted Laya (layahost and Berget AI)

The built-in `laya-api` route is a `local-system-one` transport that requires `baseUrl`; it always sends `model` and posts `v1/systemone`, so both hosts work by configuration:

| Host | `baseUrl` | Documented model ids | Credential |
| --- | --- | --- | --- |
| layahost | `https://layahost.com` | `laya-auto`, `laya-english`, `laya-multilingual`, `jev-latest` alias; hosted `clef`, `clef-flash` | `LAYAHOST_API_KEY` |
| Berget AI | `https://api.berget.ai` | `convaiinnovations/laya` (aliases `systemone-laya`, `laya-latest`), `Qwen/Qwen3.5-2B` (alias `systemone`), `Cloudflare/clef-flash` | Berget API key |

```json
{
  "pi-classifier": {
    "default": { "provider": "laya-api", "model": "laya-auto" },
    "providers": {
      "laya": {
        "baseUrl": "https://layahost.com",
        "apiKey": "${LAYAHOST_API_KEY}"
      }
    }
  }
}
```

The route sends `model`, `state`, and `noul`/`choice`/`score` questions, and accepts text/JSON only. layahost's Laya checkpoints read about 1,024 tokens per request and truncate longer text, so put the material that matters first; its hosted Clef models read 64K. Berget lists its System One models as evaluation/preview. Neither host's prices are bundled; configure `pricing` or treat cost as unknown.

## Native Durable entrypoint (`/durable`)

`@abhishek944/pi-classifier/durable` exposes `createClassifierExtension(settings, options?)`, a settings-only native Durable extension named `classifier` with `classify`, `classify_compare`, `classify_tree`, `classify_extract`, and `classifier_box_image`. Tool names, descriptions, and parameter/result schemas are shared with the desktop extension through `src/tool-contracts.ts`, so the two surfaces cannot drift. Desktop-only registration fields (labels, prompt guidance, annotations) stay with the desktop extension.

```js
import { createClassifierExtension } from "@abhishek944/pi-classifier/durable";

const extension = createClassifierExtension(
  {
    default: { provider: "openai-api", model: "gpt-6-luna" },
    providers: { openai: { apiKey: process.env.OPENAI_API_KEY } },
  },
  { cwd: "/work/session" }, // optional; otherwise the Durable environment cwd, agent cwd, then process cwd
);
```

Credentials must be explicit: `providers.<id>.apiKey` (plus `providers.cloudflare.accountId` for Cloudflare) or the provider environment variable. The native path never reads Pi settings files or Pi's stored API-key credentials, and there are no admission, quota, authorization, or host callbacks. `classify`, `classify_compare`, and `classify_tree` never replay after an uncertain or billable execution (`replay: "unsafe"`); `classifier_box_image` is a pure local render with no provider request, upload, or disk write (`replay: "safe"`). Cancellation follows the invocation abort signal. `classifier_computer_use` is not registered natively: its observe/select/act/verify loop needs to invoke Driver tools between decisions, and Durable 1.1.0 exposes no generic tool-invocation API, so no placeholder is shipped. Use the desktop extension for computer use.

## Goal-running computer use (OpenAI Decisions)

The optional `classifier_computer_use` tool runs a bounded Cua Driver loop inside Pi, selecting only supervisor-permitted controls and returning explicit handoff/continuation when help is needed. It has a separate opt-in OpenAI route, preserves the normal classifier default, accepts transient Driver screenshots without disk files, and verifies completion through fresh Driver predicates. See [COMPUTER_USE.md](COMPUTER_USE.md) for setup, real input/output examples, safety limits, supervisor resumption and verification.

## Use from other agents (MCP)

The package includes an independent stdio MCP server. It exposes `classify`, `classify_compare`, `classify_tree`, `classify_extract`, and `classifier_box_image`. Pi-only `classifier_computer_use` is not exposed because it needs Pi's Driver tool loop. Tool names, descriptions, and parameter schemas come from the package-owned tool contracts; there is no gateway and no hosted HTTP endpoint.

Add it as one MCP server, separate from any image-gen or web server:

```json
{
  "mcpServers": {
    "pi-classifier": {
      "command": "npx",
      "args": ["-y", "-p", "@abhishek944/pi-classifier", "pi-classifier-mcp"],
      "cwd": "/work/session"
    }
  }
}
```

If the package is installed, `pi mcp add pi-classifier -- pi-classifier-mcp` uses the installed bin instead. The CLI uses stdio only: stdout carries JSON-RPC and diagnostics go to stderr. It does not listen on a port or expose an HTTP path. `cwd` is optional and sets the directory for relative local images, media, and tree-file paths; without it, the MCP child inherits the client session directory. Global and agent settings are read at startup; project settings are not loaded. Restart the server after changing settings.

The standalone server uses explicit provider credentials by default (environment variables or configured `providers.<id>.apiKey`). It does not silently use Pi chat login. An embedding host can opt into stored Pi credentials through `createClassifierMcpServer({ credentialSource: "pi-store" })`. `@abhishek944/pi-classifier/mcp` also exports the MCP tool definitions.

Classification and comparison calls send supplied state to the configured provider and may incur charges. Only send data the caller intends to share.

## Development and live verification

```sh
npm run typecheck
npm run build
npm pack --dry-run
```

No provider calls are made by these commands. Live tests belong to the user:

1. Keep Codex logged in and configure an OpenAI API key. Select `openai-api/gpt-6-luna`, classify one bool, and verify chat login did not change.
2. Select each provider and ask bool/choice/score questions; check probabilities, selected model and usage.
3. Try a small PNG on OpenAI, Perplexity and Clef. Enable Jev images explicitly before trying its preview; verify box coordinates separately with `classify_extract`.
4. Cancel an in-flight call and check a deliberately invalid model/key. Errors must be safe; only missing keys and HTTP 401/404/429 may select an explicitly configured fallback. Timeout/network/403/5xx/malformed results must not trigger another route.
5. Use `/classifier use` in a trusted project and confirm unrelated settings and both route lists remain intact. Check legacy-only defaults as well as nested defaults.
6. Configure your Foundry endpoint and deployment name, select `microsoft-api`, and verify bool/choice/score responses and token usage. Verify that a PNG image is sent through `assets` and that box is rejected locally; repeat with an Entra bearer token only when you own one.
7. Configure two `compare` pairs and explicitly invoke `classify_compare`; confirm labeled successes/errors, duration, unchanged defaults, and that cancellation prevents subsequent calls. Each valid entry may be billed.
8. In your own controlled deployment, verify missing keys and HTTP 401/404/429 allow only configured fallbacks; duplicate routes are never called twice. Verify low confidence and refusals return normally without switching models.
9. On Jev, enable the image/box flags and try the named scene/reference example above. Compare visual choice/score criteria, then a box through `classify_extract` plus a separate existence bool through `classify`. Verify repeated references and choice batching do not leave unreferenced assets. Try a 279-pixel side and confirm local rejection.
10. On OpenAI, try one shared named local image plus a question-specific local image, then replace the latter with a public HTTPS descriptor. Confirm references stay in their intended placements. On Perplexity, try named state references and eight small images; instruction/criterion images should fail locally.
11. Invoke `classifier_box_image` with the exact local scene and a box returned by `classify_extract` in both overlay and crop modes. Confirm pixel bounds and orientation visually, no files are written, invalid/reversed edges are rejected, and cancellation interrupts processing. Check EXIF-oriented photos carefully: no automatic rotation is applied.
12. On Perplexity v1.3, verify `locate` spans through `classify_extract` against the original text, then run a small web-grounded bool through `classify` and inspect `search_results`, `fetched_results` and the non-token fee accounting. Do not enable grounding for sensitive state.
13. On Liquid d1.2, verify a typed read, a ranged estimate and a box through `classify_extract`, then a multi-select choice, one image and one audio clip through `classify`. Confirm that unparseable number/date values stay `value: null` with their `text`, `span` and `found` metadata instead of becoming converted guesses, and that a value missing from `state` is reported as not found.
14. On Clef-omni, verify text, one image, one audio clip and one video in one request, then confirm unsupported media on Clef Flash fails locally. On Clairic, verify a field contract with grounding metadata and `truncated` reporting.

Provider schemas and previews can change; no live entitlement or model-accuracy claim is made by a local build.

Sources: [Microsoft Decision-1.1](https://learn.microsoft.com/en-us/azure/foundry/foundry-models/how-to/use-foundry-models-microsoft-decision), [OpenAI Decisions](https://developers.openai.com/api/docs/guides/decisions), [OpenRouter Decisions](https://openrouter.ai/docs/guides/features/decisions), [OpenRouter multimodal contracts](https://openrouter.ai/docs/guides/community/multimodal-decisions), [OpenRouter Extractions](https://openrouter.ai/docs/guides/community/extractions), [Vercel Decisions](https://vercel.com/docs/ai-gateway/sdks-and-apis/openai-decisions), [Gemini Decisions API](https://aistudio.google.com/docs/decisions-api), [Inception Decisions](https://docs.inceptionlabs.ai/capabilities/decisions), [Inception wind-down](https://docs.inceptionlabs.ai/support/wind-down), [Parallel Decisions](https://docs.parallel.ai/decisions/decisions-quickstart), [Perplexity Decisions](https://docs.perplexity.ai/docs/decisions/decisions), [Sarvam Decisions](https://docs.sarvam.ai/api-reference/decisions/systemone), [TypeSafe images](https://docs.typesafe.ai/images), [TypeSafe box](https://docs.typesafe.ai/primitives/box), [Liquid decisions](https://docs.liquid.ai/api/guides/decisions), [Liquid open weights](https://docs.liquid.ai/lfm/models/decision-models), [Cloudflare Clef](https://developers.cloudflare.com/workers-ai/models/clef/), [Cloudflare Clairic](https://developers.cloudflare.com/workers-ai/models/clairic/), [LiteLLM decisions](https://docs.litellm.ai/docs/decisions), [LiteLLM extraction](https://docs.litellm.ai/docs/extraction), [SubQ Decisions API](https://docs.subq.ai/endpoints/decisions-api), [SubQ models and pricing](https://docs.subq.ai/using-the-api/models), [SubQ rate limits](https://docs.subq.ai/using-the-api/rate-limits), [Alibaba Decision Model API](https://www.alibabacloud.com/help/en/model-studio/decision-model-api), [Fireworks System One](https://docs.fireworks.ai/api-reference/post-systemone), [layahost docs](https://layahost.com/docs), [Berget System One](https://berget.ai/en/blog/systemone-launch), [Cloudflare AI Gateway REST API](https://developers.cloudflare.com/ai-gateway/usage/rest-api/).
