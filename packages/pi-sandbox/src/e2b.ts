import { Sandbox } from "e2b";
import {
  checkAbort,
  checkBytes,
  MAX_FILE_BYTES,
  MAX_TEXT_CHARS,
  SandboxError,
  sandboxPath,
  sessionId,
  type SandboxProvider,
  type Session,
  type Execution,
} from "./index.js";

export type E2BOptions = {
  apiKey: string;
  /** A prepared template; base already contains Python and Node, but not every analysis library. */
  template?: string;
  executionTimeoutMs?: number;
  /** Provider expiry bounds cleanup after a host crash. Calls do not extend it. */
  sessionTimeoutMs?: number;
};
const WORKSPACE = "/tmp/pi-sandbox";
const quote = (value: string) => "'" + value.replaceAll("'", "'\\''") + "'";

export function createE2BProvider(options: E2BOptions): SandboxProvider {
  const apiKey = options.apiKey;
  const template = options.template ?? "base";
  const executionTimeoutMs = options.executionTimeoutMs ?? 60_000;
  const sessionTimeoutMs = options.sessionTimeoutMs ?? 15 * 60_000;
  if (
    !apiKey.trim() ||
    !template.trim() ||
    !Number.isSafeInteger(executionTimeoutMs) ||
    executionTimeoutMs < 1 ||
    !Number.isSafeInteger(sessionTimeoutMs) ||
    sessionTimeoutMs <= executionTimeoutMs + 10_000
  ) {
    throw new SandboxError(
      "input",
      "Configure an E2B key, template, positive execution timeout, and a session lifetime at least 10 seconds longer than execution.",
    );
  }
  const connection = { apiKey, retries: 0, requestTimeoutMs: 30_000 };
  const opts = (signal?: AbortSignal) => ({
    ...connection,
    ...(signal ? { signal } : {}),
  });
  const fileOpts = (signal?: AbortSignal) => (signal ? { signal } : {});
  const describe = (id: string): Session => ({
    id,
    provider: "e2b",
    workspace: WORKSPACE,
  });
  async function connect(id: string, signal?: AbortSignal) {
    checkAbort(signal);
    sessionId(id);
    const info = await Sandbox.getInfo(id, opts(signal));
    if (
      info.allowInternetAccess !== false ||
      info.metadata["app"] !== "pi-sandbox"
    ) {
      throw new SandboxError(
        "provider",
        "Session is not a network-disabled pi-sandbox workspace.",
      );
    }
    return Sandbox.connect(id, opts(signal));
  }
  async function readFile(
    id: string,
    path: string,
    signal?: AbortSignal,
  ): Promise<Uint8Array> {
    const sandbox = await connect(id, signal);
    sandboxPath(path);
    const info = await sandbox.files.getInfo(path, fileOpts(signal));
    if (info.type !== "file")
      throw new SandboxError(
        "input",
        "Only regular files can be read or exported.",
      );
    if (info.size > MAX_FILE_BYTES)
      throw new SandboxError(
        "input",
        "File exceeds the 32 MiB transfer limit.",
      );
    const stream = await sandbox.files.read(path, {
      format: "stream",
      ...fileOpts(signal),
    });
    const reader = stream.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        checkAbort(signal);
        const item = await reader.read();
        if (item.done) break;
        size += item.value.byteLength;
        if (size > MAX_FILE_BYTES)
          throw new SandboxError(
            "input",
            "File exceeds the 32 MiB transfer limit.",
          );
        chunks.push(item.value);
      }
    } finally {
      await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return bytes;
  }
  return {
    async create(signal) {
      checkAbort(signal);
      const sandbox = await Sandbox.create(template, {
        ...opts(signal),
        allowInternetAccess: false,
        timeoutMs: sessionTimeoutMs,
        metadata: { app: "pi-sandbox" },
      });
      try {
        checkAbort(signal);
        await sandbox.files.makeDir(WORKSPACE, fileOpts(signal));
        await sandbox.files.makeDir(`${WORKSPACE}/input`, fileOpts(signal));
        await sandbox.files.makeDir(`${WORKSPACE}/output`, fileOpts(signal));
        return describe(sandbox.sandboxId);
      } catch (error) {
        await sandbox.kill().catch(() => {});
        throw error;
      }
    },
    async inspect(id, signal) {
      await connect(id, signal);
      return describe(id);
    },
    async close(id, signal) {
      // Verify the session before destroying it; expired sessions surface provider errors.
      const sandbox = await connect(id, signal);
      await sandbox.kill(fileOpts(signal));
    },
    async putFile(id, path, bytes, signal) {
      checkBytes(bytes);
      const sandbox = await connect(id, signal);
      await sandbox.files.write(
        sandboxPath(path),
        Uint8Array.from(bytes).buffer,
        fileOpts(signal),
      );
    },
    readFile,
    async files(id, operation, signal) {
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
      const sandbox = await connect(id, signal);
      switch (operation.action) {
        case "write":
          checkBytes(new TextEncoder().encode(operation.content));
          await sandbox.files.write(path, operation.content, fileOpts(signal));
          break;
        case "list": {
          const entries = await sandbox.files.list(path, {
            depth: 1,
            ...fileOpts(signal),
          });
          return {
            entries: entries
              .slice(0, 200)
              .map(({ name, path, type, size }) => ({
                name: name.slice(0, 200),
                path: path.slice(0, 1000),
                type,
                size,
              })),
            truncated: entries.length > 200,
          };
        }
        case "mkdir":
          await sandbox.files.makeDir(path, fileOpts(signal));
          break;
        case "move":
          await sandbox.files.rename(
            path,
            sandboxPath(operation.destination),
            fileOpts(signal),
          );
          break;
        case "remove":
          await sandbox.files.remove(path, fileOpts(signal));
          break;
      }
      return { action: operation.action, path, completed: true };
    },
    async run(id, language, code, signal): Promise<Execution> {
      const sandbox = await connect(id, signal);
      checkAbort(signal);
      // Redirect guest output to guest files: the SDK otherwise accumulates stdout without a bound.
      // The wrapper starts a fresh process, waits, kills its process group, then emits bounded JSON.
      const payload = JSON.stringify(
        JSON.stringify({
          language,
          code,
          workspace: WORKSPACE,
          timeout: executionTimeoutMs / 1000,
          limit: MAX_TEXT_CHARS,
        }),
      );
      const wrapper = `import json, os, signal, subprocess, tempfile\np = json.loads(${payload})\nwith tempfile.TemporaryDirectory(prefix='pi-sandbox-') as d:\n    source = os.path.join(d, 'script.mjs' if p['language'] == 'javascript' else 'script')\n    with open(source, 'w', encoding='utf-8') as f: f.write(p['code'])\n    command = {'python': ['python3', source], 'javascript': ['node', source], 'shell': ['sh', source]}[p['language']]\n    with open(os.path.join(d, 'stdout'), 'w+b') as out, open(os.path.join(d, 'stderr'), 'w+b') as err:\n        proc = subprocess.Popen(command, cwd=p['workspace'], stdout=out, stderr=err, start_new_session=True)\n        timed_out = False\n        try:\n            status = proc.wait(timeout=p['timeout'])\n        except subprocess.TimeoutExpired:\n            timed_out = True\n            status = 124\n        finally:\n            try: os.killpg(proc.pid, signal.SIGKILL)\n            except ProcessLookupError: pass\n            proc.wait()\n        out.seek(0); err.seek(0)\n        stdout = out.read(p['limit'] + 1); stderr = err.read(p['limit'] + 1)\n        print(json.dumps({'exitCode': status, 'stdout': stdout[:p['limit']].decode('utf-8', 'replace'), 'stderr': stderr[:p['limit']].decode('utf-8', 'replace') + ('\\nExecution timed out.' if timed_out else ''), 'truncated': len(stdout) > p['limit'] or len(stderr) > p['limit']}))\n`;
      // Keep user code out of argv: shell quoting can expand an otherwise valid
      // snippet beyond Linux's per-argument limit. Staging cannot execute code.
      const wrapperPath = `/tmp/pi-sandbox-run-${crypto.randomUUID()}.py`;
      await sandbox.files.write(wrapperPath, wrapper, fileOpts(signal));
      try {
        checkAbort(signal);
        const result = await sandbox.commands.run(
          `python3 ${quote(wrapperPath)}`,
          {
            timeoutMs: executionTimeoutMs + 10_000,
            ...fileOpts(signal),
          },
        );
        checkAbort(signal);
        const value: unknown = JSON.parse(result.stdout);
        if (!isExecution(value))
          throw new SandboxError(
            "provider",
            "Unexpected execution response. Do not automatically rerun code.",
          );
        await sandbox.files
          .remove(wrapperPath, { requestTimeoutMs: 5_000 })
          .catch(() => {});
        return value;
      } catch (error) {
        // Stop the entire environment on cancellation/transport uncertainty, including child processes.
        // Use a fresh, non-aborted request. Existing exported artifacts are independent of this workspace.
        const stopped = await sandbox.kill().then(
          () => true,
          () => false,
        );
        if (!stopped)
          throw new SandboxError(
            "provider",
            "Execution outcome is uncertain and sandbox cleanup was not confirmed. Inspect the E2B console; do not replay code. Provider expiry still applies.",
          );
        if (signal?.aborted)
          throw new SandboxError(
            "cancelled",
            "Execution cancelled and sandbox terminated. Unexported workspace files were lost; saved artifacts remain.",
          );
        if (error instanceof SandboxError) throw error;
        throw new SandboxError(
          "provider",
          "Execution failed or timed out at the provider; sandbox terminated. Do not automatically rerun code.",
        );
      }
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
