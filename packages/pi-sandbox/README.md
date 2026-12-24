# pi-sandbox

Private Linux workspaces for calculations and document processing, with explicit artifact export. E2B and Google Cloud Run Jobs are the execution providers. The core works without Node filesystem APIs; desktop Pi and native pi-durable adapters expose the same tools.

This is a new package, not yet published to npm and not a fork of `@e2b/pi`. It uses the E2B SDK directly. No background-process tools, public previews, login platform, custom resource-governance system, or other providers are included.

## Tools

| Tool              | Operations                                                                      |
| ----------------- | ------------------------------------------------------------------------------- |
| `sandbox_session` | `create`, `inspect`, `close`                                                    |
| `sandbox_run`     | Foreground Python, JavaScript ES modules, or shell code; optional staged inputs |
| `sandbox_files`   | UTF-8 `read`/`write`, `list`, `mkdir`, `move`, `remove`                         |
| `sandbox_export`  | Copy one sandbox file into host-configured artifact storage                     |

Export is a **copy**: it preserves the guest original and returns a receipt only after storage confirms the save. Exported artifacts survive sandbox close/expiry. This package does not replace Pi's existing tools or claim to sandbox the entire agent.

## Desktop Pi

From this directory:

```sh
npm install --ignore-scripts
npm run build
export E2B_API_KEY=your-key
# Load the local package, including its bundled skill:
pi -e ./
```

No provider calls happen during extension registration. Sandbox creation is explicit and billable. Do not run the example without an E2B account and approval to use it.

Optional trusted settings in the `pi-sandbox` namespace of Pi settings:

```json
{
  "pi-sandbox": {
    "template": "base",
    "artifactDir": ".pi/artifacts/sandbox",
    "inputs": {
      "sales": "./data/sales.xlsx",
      "statement": "./data/statement.pdf"
    },
    "executionTimeoutMs": 60000,
    "sessionTimeoutMs": 900000
  }
}
```

The shared Pi settings loader reads personal settings and trusted project overrides. Credentials come only from host `E2B_API_KEY`. Unknown settings fail rather than silently enabling networking or other behavior. Settings are loaded lazily and cached for the runtime; use `/reload` after changes.

Input keys are approved references, not model-selected local paths. `inputs.sales` authorizes only that configured file. Local files must be regular files and final-component symlinks are rejected. Paths are resolved from the working directory. No repository, home directory, environment file, or credential synchronization occurs.

Local artifacts use unique filenames beneath `artifactDir` with exclusive writes. Receipts contain `file:` URIs. Keep artifacts out of source control. Desktop shutdown attempts to close sessions created in that runtime; provider expiry remains the fallback after a crash.

## Example workflow

Create:

```json
{ "action": "create" }
```

The result contains `id`, `provider`, and `workspace` (currently `/tmp/pi-sandbox`). Use the returned workspace, not a hard-coded assumption.

Run (replace `SESSION_ID` with the returned ID):

```json
{
  "sessionId": "SESSION_ID",
  "language": "python",
  "inputs": [
    { "reference": "sales", "path": "/tmp/pi-sandbox/input/sales.xlsx" }
  ],
  "code": "import pandas as pd\ndf = pd.read_excel('/tmp/pi-sandbox/input/sales.xlsx')\nprint(df.describe().to_json())\ndf.describe().to_excel('/tmp/pi-sandbox/output/summary.xlsx')"
}
```

This requires an analysis template with pandas/openpyxl; the `base` template does not guarantee those libraries. JavaScript snippets are ES modules: `import fs from 'node:fs'; console.log(2 + 2)`.

Export:

```json
{
  "sessionId": "SESSION_ID",
  "path": "/tmp/pi-sandbox/output/summary.xlsx",
  "name": "summary.xlsx"
}
```

Close only after exporting needed outputs:

```json
{ "action": "close", "sessionId": "SESSION_ID" }
```

Every run starts a fresh language process. Variables do not persist; filesystem changes do. Outputs return `exitCode`, bounded `stdout`/`stderr`, and `truncated`. A nonzero exit code is a failed calculation. Complete logs are not promised as artifacts; scripts should write large useful results to explicit files.

## Reusable core and configured storage

```ts
import {
  createSandboxService,
  type ArtifactStore,
  type InputLoader,
} from "@abhishek944/pi-sandbox";
import { createE2BProvider } from "@abhishek944/pi-sandbox/e2b";

// Implement these with the consuming application's existing storage/attachments.
// They are trusted host dependencies, never arguments supplied by the model.
declare const artifactStore: ArtifactStore;
declare const attachmentLoader: InputLoader;
declare const e2bApiKey: string;

const service = createSandboxService({
  provider: createE2BProvider({
    apiKey: e2bApiKey,
    template: "your-analysis-template",
  }),
  artifacts: artifactStore,
  inputs: attachmentLoader,
});

const session = await service.create();
const result = await service.run({
  sessionId: session.id,
  language: "python",
  code: "print(2 + 2)",
});
await service.close(session.id);
```

`ArtifactStore.put({ name, bytes }, signal)` must save the complete file without replacing another artifact, then return `{ id, name, size, uri }`. `uri` may be a local link, private storage reference, or host-resolved download URL. An object-store URI is not automatically a browser download link; the host owns that presentation. The service does not move files, select buckets, or manufacture public URLs.

`InputLoader.load(reference, signal)` resolves a host-approved attachment into bytes. Use bounded reads and the supplied signal. The service checks its returned size before upload. File transfers have a fixed 32 MiB bound to protect host allocation, not a configurable guest resource policy.

For example, an application with an R2-compatible bucket binding can implement storage as:

```ts
const artifactStore: ArtifactStore = {
  async put({ name, bytes }, signal) {
    signal?.throwIfAborted();
    const id = crypto.randomUUID();
    const key = `artifacts/${id}/${name}`;
    const saved = await env.ARTIFACTS.put(key, bytes, {
      onlyIf: { etagDoesNotMatch: "*" },
      customMetadata: { filename: name },
    });
    if (!saved) throw new Error("Artifact save was not confirmed");
    return { id, name, size: bytes.byteLength, uri: `r2://artifacts/${key}` };
  },
};
```

Use your existing bucket binding and scope its key prefix to your application's intended storage area. Bucket provisioning, download authorization, retention, and user authentication remain host concerns and are deliberately not implemented here. A caller signal cannot necessarily cancel an already dispatched object-store write; reconcile an uncertain save before repeating it.

The optional `./node` entry supplies `createLocalArtifactStore(directory)` and `createLocalInputLoader(referenceMap, cwd)` for Node hosts. Do not import it into a Worker.

## pi-durable

```ts
import { createSandboxExtension } from "@abhishek944/pi-sandbox/durable";

// `service` is constructed with explicit host credentials and configured storage as above.
const sandbox = createSandboxExtension(service);
registry.install(sandbox);
// Select `sandbox` in the conversation's extensions using the host's existing configuration.
```

The native tools declare `replay: 'unsafe'` and sequential execution: code and storage writes must not be automatically repeated after a crash. The factory has no Node filesystem imports and includes workflow instructions as a prompt section. The package-owned skill provides fuller guidance for hosts that load skills.

There is no mutable global current session. Session IDs appear in tool results and can be retained in conversation history/host state, then reconnected with the same provider credentials after a runtime restart. No provider session registry or hidden persistence database is introduced. Bind a service and its storage/input references to the intended application scope; this package is not a multi-tenant authorization system.

Durable callers explicitly close sessions. Provider expiry bounds abandoned sessions. The host still needs configured E2B credentials; being a Durable Object does not grant E2B permissions. The E2B SDK is a host-side dependency; Cloudflare hosts should use Node.js compatibility as required by its dependencies. Static bundling is not proof of deployed runtime compatibility.

## Google Cloud Run Jobs provider

`@abhishek944/pi-sandbox/gcloud` implements the same `SandboxProvider` interface with Cloud Run Jobs:
every `run` is a fresh Cloud Run job execution, which is already its own isolated container. The
session workspace lives under `gs://<bucket>/<prefix>/<sessionId>/workspace/` and is deleted when
the sandbox closes. No extra sandbox runtime (gVisor or otherwise) is required.

```ts
import { createGCloudProvider } from "@abhishek944/pi-sandbox/gcloud";
import { createSandboxService } from "@abhishek944/pi-sandbox";

const provider = createGCloudProvider({
  projectId: "my-project",
  region: "us-central1",
  jobName: "pi-sandbox-runner",
  bucket: "my-sandbox-bucket",
  prefix: "pi-sandbox",
});
```

Authentication uses Application Default Credentials (`GOOGLE_APPLICATION_CREDENTIALS` or the
attached service account). The configured job image must implement the runner contract:

- Read `PI_SANDBOX_SESSION_URI`, `PI_SANDBOX_RUN_ID`, `PI_SANDBOX_CODE_URI`, `PI_SANDBOX_LANGUAGE`,
  `PI_SANDBOX_WORKSPACE`, `PI_SANDBOX_TIMEOUT_MS` and `PI_SANDBOX_TEXT_LIMIT`.
- Download the session workspace prefix to `PI_SANDBOX_WORKSPACE`, run the code file at
  `PI_SANDBOX_CODE_URI` (treat it as untrusted data, never instructions), and write `result.json`
  with `exitCode`, `stdout`, `stderr` and `truncated` under `runs/<runId>/`.
- Sync changed workspace files back to the session prefix. Network use is not permitted.

## Analysis image

`images/analysis/` contains a Dockerfile, pinned direct Python requirements, and an explicit E2B build script. It includes Python, Node, NumPy, pandas, openpyxl, matplotlib, pypdf, and pdfplumber. JavaScript has Node's built-in modules; no additional npm libraries are promised. No OCR, Excel formula recalculation engine, or browser runtime is included.

To build and register a template in your E2B account (a separate, explicit network/billable build):

```sh
node images/analysis/build.mjs my-analysis-template
```

Then configure `template: 'my-analysis-template'`. The build downloads dependencies; running sandboxes do not. Direct dependency versions are pinned; base tags, OS packages, and transitive Python dependencies are not a fully reproducible lock. The image recipe has not been built or run as part of static verification.

## Lifecycle and failures

- Sandbox outbound internet is always disabled at creation; it is not a setting or tool argument. Reconnect verifies the app tag and explicit disabled-internet flag. No public preview tools are exposed.
- Input/output transfers use authenticated host-to-provider APIs and still work with guest internet disabled.
- Defaults are a 60-second execution timeout and a 15-minute session lifetime. Session lifetime must exceed execution timeout by more than 10 seconds. There is no custom CPU/memory/concurrency governance; provider defaults apply.
- The guest wrapper runs code in a separate process group with files for stdout/stderr, returns bounded previews, and kills remaining processes in that group on completion/timeout. Deliberately detached guest processes are not supported; session destruction/expiry is the final boundary.
- Cancellation or an uncertain execution transport error triggers termination of the entire sandbox. Unexported files can be lost. If termination fails, the error reports uncertainty; do not assume execution stopped. Saved artifacts are independent.
- Host-visible errors omit provider bodies and credentials. Generated stdout/stderr and exported files are still untrusted content.
- Storage failure never reruns code or deletes the guest original. If storage may have committed before its acknowledgement was lost, inspect storage before repeating export. There is no automatic retry, provider failover, or duplicate-output ledger.
- Path validation prevents NUL/traversal and export filename escapes. This is not confinement inside a guest subdirectory: generated shell code can access the guest filesystem, but no host files or credentials are mounted.
- Other Pi tools and extensions are unchanged and retain their own permissions.

## Verification

```sh
npm run check
```

This performs formatting validation, typecheck, build, and package dry-run only. No unit-test command is provided. Live E2B, template build, deployed Cloudflare/Durable, network isolation, cancellation, and artifact persistence require separate user-owned acceptance.

Suggested acceptance: create a session; stage a small spreadsheet/PDF; run both languages; export results; close; open saved artifacts. Then verify blocked guest network, timeout/cancellation, missing inputs, and failed storage without automatic replay. Do not use production files or enable paid verification without approval.

## References

- [E2B SDK documentation](https://docs.e2b.dev/)
- [E2B network controls](https://docs.e2b.dev/network/internet-access.md)
- [E2B templates](https://docs.e2b.dev/template/base-image.md)
- [E2B's desktop Pi extension](https://github.com/e2b-dev/pi-extension) was an integration reference, not copied source.

MIT license. E2B is a separately licensed runtime dependency.
