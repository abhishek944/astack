import { randomUUID } from "node:crypto";
import { Storage } from "@google-cloud/storage";
import { GoogleAuth } from "google-auth-library";
import {
  checkAbort,
  checkBytes,
  MAX_FILE_BYTES,
  MAX_TEXT_CHARS,
  SandboxError,
  sandboxPath,
  sessionId,
  type Execution,
  type FileEntry,
  type FileOperation,
  type SandboxProvider,
  type Session,
} from "./index.js";

export type GCloudOptions = {
  /** Google Cloud project id that owns the job and bucket. */
  projectId: string;
  /** Region of the Cloud Run job. */
  region: string;
  /** Cloud Run job name. Its image must implement the runner contract in README.md. */
  jobName: string;
  /** GCS bucket for the per-session workspace prefix. */
  bucket: string;
  /** Optional prefix inside the bucket; default `pi-sandbox`. */
  prefix?: string;
  /** Per-run execution timeout; default 60 seconds. */
  executionTimeoutMs?: number;
  /** Session lifetime cap; default 15 minutes. */
  sessionTimeoutMs?: number;
};

const WORKSPACE = "/tmp/pi-sandbox";
const RUN_API = "https://run.googleapis.com/v2";
const SESSION_PREFIX = "gcf-";

/**
 * Google Cloud Run Jobs provider.
 *
 * Every run is a fresh Cloud Run job execution, which is already its own isolated container.
 * The workspace lives under `gs://<bucket>/<prefix>/<sessionId>/workspace/` and is deleted when
 * the sandbox closes. Outbound internet is a property of the configured job image; the runner
 * contract forbids network use.
 */
export function createGCloudProvider(options: GCloudOptions): SandboxProvider {
  const projectId = options.projectId.trim();
  const region = options.region.trim();
  const jobName = options.jobName.trim();
  const bucketName = options.bucket.trim();
  const prefix = (options.prefix ?? "pi-sandbox").replace(/^\/+|\/+$/g, "");
  const executionTimeoutMs = options.executionTimeoutMs ?? 60_000;
  const sessionTimeoutMs = options.sessionTimeoutMs ?? 15 * 60_000;
  if (
    !projectId ||
    !region ||
    !jobName ||
    !bucketName ||
    !Number.isSafeInteger(executionTimeoutMs) ||
    executionTimeoutMs < 1 ||
    !Number.isSafeInteger(sessionTimeoutMs) ||
    sessionTimeoutMs <= executionTimeoutMs + 10_000
  ) {
    throw new SandboxError(
      "input",
      "Configure projectId, region, jobName, bucket, a positive execution timeout and a session lifetime at least 10 seconds longer than execution.",
    );
  }
  const storage = new Storage({ projectId });
  const bucket = storage.bucket(bucketName);
  const auth = new GoogleAuth({
    scopes: ["https://www.googleapis.com/auth/cloud-platform"],
  });
  const describe = (id: string): Session => ({
    id,
    provider: "gcloud",
    workspace: WORKSPACE,
  });
  const rootOf = (id: string): string => {
    sessionId(id);
    return `${prefix}/${id}`;
  };
  const keyOf = (id: string, path: string): string => {
    sandboxPath(path);
    const relative = path.startsWith(`${WORKSPACE}/`)
      ? path.slice(WORKSPACE.length + 1)
      : path.replace(/^\/+/, "");
    if (relative === "" || relative.split("/").includes(".."))
      throw new SandboxError(
        "input",
        "Use a path inside the sandbox workspace.",
      );
    return `${rootOf(id)}/workspace/${relative}`;
  };
  async function readFile(
    id: string,
    path: string,
    signal?: AbortSignal,
  ): Promise<Uint8Array> {
    checkAbort(signal);
    const [bytes] = await bucket
      .file(keyOf(id, path))
      .download()
      .catch(() => [null]);
    if (bytes === null)
      throw new SandboxError("input", "The sandbox file does not exist.");
    if (bytes.byteLength > MAX_FILE_BYTES)
      throw new SandboxError(
        "input",
        "File exceeds the 32 MiB transfer limit.",
      );
    return new Uint8Array(bytes);
  }
  return {
    async create(signal) {
      checkAbort(signal);
      const id = `${SESSION_PREFIX}${randomUUID()}`;
      // Nothing remote exists until a file or run is staged under this session's prefix.
      return describe(id);
    },
    async inspect(id, signal) {
      checkAbort(signal);
      sessionId(id);
      return describe(id);
    },
    async close(id) {
      await bucket.deleteFiles({ prefix: `${rootOf(id)}/`, force: true });
    },
    async putFile(id, path, bytes, signal) {
      checkAbort(signal);
      checkBytes(bytes);
      await bucket.file(keyOf(id, path)).save(Buffer.from(bytes), {
        resumable: false,
        contentType: "application/octet-stream",
      });
    },
    readFile,
    async files(
      id: string,
      operation: FileOperation,
      signal?: AbortSignal,
    ): Promise<unknown> {
      checkAbort(signal);
      const path = sandboxPath(operation.path);
      if (operation.action === "read") {
        const bytes = await readFile(id, path, signal);
        try {
          const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
          return {
            text: text.slice(0, MAX_TEXT_CHARS),
            truncated: text.length > MAX_TEXT_CHARS,
          };
        } catch {
          throw new SandboxError(
            "input",
            "This file is not UTF-8 text. Export it as an artifact instead.",
          );
        }
      }
      switch (operation.action) {
        case "write": {
          const bytes = new TextEncoder().encode(operation.content);
          checkBytes(bytes);
          await bucket.file(keyOf(id, path)).save(Buffer.from(bytes), {
            resumable: false,
            contentType: "text/plain; charset=utf-8",
          });
          break;
        }
        case "list": {
          const [files] = await bucket.getFiles({
            prefix: keyOf(id, path).replace(/\/?$/, "/"),
          });
          const entries: FileEntry[] = files.slice(0, 200).map((file) => {
            const name = file.name.split("/").at(-1) ?? "";
            return {
              name: name.slice(0, 200),
              path: `${path.replace(/\/$/, "")}/${name}`.slice(0, 1000),
              type: "file",
              size: Number(file.metadata.size ?? 0),
            };
          });
          return { entries, truncated: files.length > 200 };
        }
        case "mkdir":
          // Cloud Storage has no directories; the prefix appears on the first write.
          break;
        case "move": {
          const destination = sandboxPath(operation.destination);
          const from = bucket.file(keyOf(id, path));
          const to = bucket.file(keyOf(id, destination));
          await from.copy(to);
          await from.delete({ ignoreNotFound: true });
          break;
        }
        case "remove":
          await bucket.deleteFiles({
            prefix: keyOf(id, path),
            force: true,
          });
          break;
      }
      return { action: operation.action, path, completed: true };
    },
    async run(id, language, code, signal): Promise<Execution> {
      checkAbort(signal);
      const token = await auth.getAccessToken();
      if (!token)
        throw new SandboxError(
          "provider",
          "Google Cloud credentials are unavailable.",
        );
      const runId = randomUUID();
      const extension =
        language === "python" ? "py" : language === "javascript" ? "mjs" : "sh";
      const codeKey = `${rootOf(id)}/runs/${runId}/code.${extension}`;
      await bucket
        .file(codeKey)
        .save(code, { resumable: false, contentType: "text/plain" });
      const endpoint = `${RUN_API}/projects/${encodeURIComponent(projectId)}/locations/${encodeURIComponent(region)}/jobs/${encodeURIComponent(jobName)}:run`;
      const body = {
        overrides: {
          taskCount: 1,
          timeout: `${Math.ceil((executionTimeoutMs + 30_000) / 1000)}s`,
          containerOverrides: [
            {
              env: [
                {
                  name: "PI_SANDBOX_SESSION_URI",
                  value: `gs://${bucketName}/${rootOf(id)}`,
                },
                { name: "PI_SANDBOX_RUN_ID", value: runId },
                {
                  name: "PI_SANDBOX_CODE_URI",
                  value: `gs://${bucketName}/${codeKey}`,
                },
                { name: "PI_SANDBOX_LANGUAGE", value: language },
                { name: "PI_SANDBOX_WORKSPACE", value: WORKSPACE },
                {
                  name: "PI_SANDBOX_TIMEOUT_MS",
                  value: String(executionTimeoutMs),
                },
                {
                  name: "PI_SANDBOX_TEXT_LIMIT",
                  value: String(MAX_TEXT_CHARS),
                },
              ],
            },
          ],
        },
      };
      const started = await fetch(endpoint, {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
        ...(signal ? { signal } : {}),
      });
      if (!started.ok) {
        throw new SandboxError(
          "provider",
          `Cloud Run job could not start (HTTP ${started.status}). Do not automatically rerun code.`,
        );
      }
      const operation = (await started.json()) as { name?: string };
      if (typeof operation.name !== "string")
        throw new SandboxError(
          "provider",
          "Cloud Run returned no operation handle.",
        );
      const deadline = Date.now() + executionTimeoutMs + 60_000;
      for (;;) {
        checkAbort(signal);
        if (Date.now() > deadline)
          throw new SandboxError(
            "provider",
            "Cloud Run job did not finish in time.",
          );
        const polled = await fetch(`${RUN_API}/${operation.name}`, {
          headers: { authorization: `Bearer ${token}` },
          ...(signal ? { signal } : {}),
        });
        if (!polled.ok)
          throw new SandboxError(
            "provider",
            `Cloud Run operation read failed (HTTP ${polled.status}).`,
          );
        const state = (await polled.json()) as { done?: boolean };
        if (state.done === true) break;
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
      const resultFile = bucket.file(`${rootOf(id)}/runs/${runId}/result.json`);
      const [text] = await resultFile.download().catch(() => [null]);
      if (text === null)
        throw new SandboxError("provider", "The job produced no result.");
      let parsed: unknown;
      try {
        parsed = JSON.parse(text.toString("utf8"));
      } catch {
        throw new SandboxError("provider", "The job result was not readable.");
      }
      if (!isExecution(parsed))
        throw new SandboxError("provider", "The job result was incomplete.");
      return {
        exitCode: parsed.exitCode,
        stdout: parsed.stdout.slice(0, MAX_TEXT_CHARS),
        stderr: parsed.stderr.slice(0, MAX_TEXT_CHARS + 100),
        truncated: parsed.truncated,
      };
    },
  };
}

function isExecution(value: unknown): value is Execution {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    Number.isInteger(v.exitCode) &&
    typeof v.stdout === "string" &&
    v.stdout.length <= MAX_TEXT_CHARS &&
    typeof v.stderr === "string" &&
    v.stderr.length <= MAX_TEXT_CHARS + 100 &&
    typeof v.truncated === "boolean"
  );
}
