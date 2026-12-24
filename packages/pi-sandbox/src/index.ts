export type Language = "python" | "javascript" | "shell";
export type Session = { id: string; provider: string; workspace: string };
export type Execution = {
  exitCode: number;
  stdout: string;
  stderr: string;
  truncated: boolean;
};
export type FileEntry = {
  name: string;
  path: string;
  type: string;
  size: number;
};
export type FileOperation =
  | { action: "read"; path: string }
  | { action: "write"; path: string; content: string }
  | { action: "list"; path: string }
  | { action: "mkdir"; path: string }
  | { action: "move"; path: string; destination: string }
  | { action: "remove"; path: string };

/** All provider implementations must create network-disabled environments. No host execution fallback. */
export interface SandboxProvider {
  create(signal?: AbortSignal): Promise<Session>;
  inspect(id: string, signal?: AbortSignal): Promise<Session>;
  close(id: string, signal?: AbortSignal): Promise<void>;
  run(
    id: string,
    language: Language,
    code: string,
    signal?: AbortSignal,
  ): Promise<Execution>;
  files(
    id: string,
    operation: FileOperation,
    signal?: AbortSignal,
  ): Promise<unknown>;
  putFile(
    id: string,
    path: string,
    bytes: Uint8Array,
    signal?: AbortSignal,
  ): Promise<void>;
  readFile(id: string, path: string, signal?: AbortSignal): Promise<Uint8Array>;
}

export type ArtifactReceipt = {
  id: string;
  name: string;
  size: number;
  uri: string;
};
export interface ArtifactStore {
  /** Resolve only after the complete file is stored. Never overwrite an existing artifact. */
  put(
    file: { name: string; bytes: Uint8Array },
    signal?: AbortSignal,
  ): Promise<ArtifactReceipt>;
}
export interface InputLoader {
  /** The host resolves an authorized opaque reference, never an unrestricted model-selected host path. */
  load(reference: string, signal?: AbortSignal): Promise<Uint8Array>;
}
export type StagedInput = { reference: string; path: string };
export type RunRequest = {
  sessionId: string;
  language: Language;
  code: string;
  inputs?: StagedInput[];
};

export class SandboxError extends Error {
  constructor(
    readonly code: "input" | "provider" | "storage" | "cancelled",
    message: string,
  ) {
    super(message);
    this.name = "SandboxError";
  }
}
export function checkAbort(signal?: AbortSignal): void {
  if (signal?.aborted)
    throw new SandboxError(
      "cancelled",
      "Sandbox operation cancelled; do not automatically replay execution.",
    );
}
export function sessionId(value: string): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,255}$/.test(value))
    throw new SandboxError("input", "Invalid sandbox session ID.");
  return value;
}
export function sandboxPath(value: string): string {
  if (
    !value.startsWith("/") ||
    value.includes("\0") ||
    value.includes("\\") ||
    value.split("/").includes("..")
  ) {
    throw new SandboxError(
      "input",
      "Use an absolute sandbox path without '..', backslashes, or NUL characters.",
    );
  }
  return value;
}
export function artifactName(value: string): string {
  if (
    !value ||
    value === "." ||
    value === ".." ||
    /[\/\\\x00-\x1f\x7f]/.test(value) ||
    value.length > 200
  ) {
    throw new SandboxError(
      "input",
      "Artifact name must be a filename, not a path.",
    );
  }
  return value;
}
/** File transfer bound protects host allocation; this is not a guest resource policy. */
export const MAX_FILE_BYTES = 32 * 1024 * 1024;
export const MAX_TEXT_CHARS = 16_000;
export function checkBytes(bytes: Uint8Array): void {
  if (bytes.byteLength > MAX_FILE_BYTES)
    throw new SandboxError("input", "File exceeds the 32 MiB transfer limit.");
}
export function safeError(error: unknown): string {
  return error instanceof SandboxError
    ? error.message
    : "Sandbox operation failed. Check the configured provider, session expiry, or artifact storage. No automatic retry was made.";
}

export function createSandboxService(options: {
  provider: SandboxProvider;
  artifacts: ArtifactStore;
  inputs?: InputLoader;
}) {
  const { provider, artifacts, inputs } = options;
  return {
    create: (signal?: AbortSignal) => {
      checkAbort(signal);
      return provider.create(signal);
    },
    inspect: (id: string, signal?: AbortSignal) => {
      checkAbort(signal);
      return provider.inspect(sessionId(id), signal);
    },
    close: (id: string, signal?: AbortSignal) => {
      checkAbort(signal);
      return provider.close(sessionId(id), signal);
    },
    async run(request: RunRequest, signal?: AbortSignal): Promise<Execution> {
      checkAbort(signal);
      const id = sessionId(request.sessionId);
      if (
        !["python", "javascript", "shell"].includes(request.language) ||
        !request.code.trim()
      ) {
        throw new SandboxError(
          "input",
          "Provide nonempty Python, JavaScript, or shell code.",
        );
      }
      // Validate the whole staging plan before fetching any host bytes.
      for (const input of request.inputs ?? []) sandboxPath(input.path);
      if (request.inputs?.length && !inputs)
        throw new SandboxError(
          "input",
          "This host has no input loader configured.",
        );
      for (const input of request.inputs ?? []) {
        checkAbort(signal);
        const bytes = await inputs!.load(input.reference, signal);
        checkBytes(bytes);
        checkAbort(signal);
        await provider.putFile(id, input.path, bytes, signal);
      }
      checkAbort(signal);
      return provider.run(id, request.language, request.code, signal);
    },
    files(id: string, operation: FileOperation, signal?: AbortSignal) {
      checkAbort(signal);
      sandboxPath(operation.path);
      if (operation.action === "move") sandboxPath(operation.destination);
      if (operation.action === "write")
        checkBytes(new TextEncoder().encode(operation.content));
      return provider.files(sessionId(id), operation, signal);
    },
    async exportFile(
      id: string,
      path: string,
      name?: string,
      signal?: AbortSignal,
    ): Promise<ArtifactReceipt> {
      checkAbort(signal);
      sandboxPath(path);
      const filename = artifactName(name ?? path.split("/").at(-1) ?? "");
      const bytes = await provider.readFile(sessionId(id), path, signal);
      checkBytes(bytes);
      checkAbort(signal);
      try {
        // Export copies the bytes; it never deletes the sandbox original or reruns code.
        return await artifacts.put({ name: filename, bytes }, signal);
      } catch (error) {
        if (error instanceof SandboxError) throw error;
        throw new SandboxError(
          "storage",
          "Artifact save was not confirmed. The sandbox file was not deleted. Do not rerun code or blindly repeat export; inspect storage first.",
        );
      }
    },
  };
}
export type SandboxService = ReturnType<typeof createSandboxService>;
