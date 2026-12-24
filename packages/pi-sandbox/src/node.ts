import { constants } from "node:fs";
import { mkdir, open, realpath, unlink } from "node:fs/promises";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";
import {
  artifactName,
  checkAbort,
  checkBytes,
  MAX_FILE_BYTES,
  SandboxError,
  type ArtifactStore,
  type InputLoader,
} from "./index.js";

/** Desktop storage only. Hosted applications provide their own ArtifactStore (e.g. R2). */
export function createLocalArtifactStore(directory: string): ArtifactStore {
  const configuredRoot = resolve(directory);
  return {
    async put(file, signal) {
      checkAbort(signal);
      checkBytes(file.bytes);
      const name = artifactName(file.name);
      await mkdir(configuredRoot, { recursive: true, mode: 0o700 });
      const root = await realpath(configuredRoot);
      const id = randomUUID();
      const path = join(root, `${id}-${name}`);
      const handle = await open(path, "wx", 0o600);
      try {
        checkAbort(signal);
        await handle.writeFile(file.bytes);
        await handle.sync();
        await handle.close();
        // Once committed, return the receipt even if cancellation arrives afterwards.
        return {
          id,
          name,
          size: file.bytes.byteLength,
          uri: pathToFileURL(path).href,
        };
      } catch (error) {
        await handle.close().catch(() => {});
        await unlink(path).catch(() => {});
        throw error;
      }
    },
  };
}

/** Fixed, host-configured reference map. Tool arguments never select arbitrary local files. */
export function createLocalInputLoader(
  references: Readonly<Record<string, string>>,
  cwd = process.cwd(),
): InputLoader {
  const allowed = new Map(
    Object.entries(references).map(([key, path]) => [key, resolve(cwd, path)]),
  );
  return {
    async load(reference, signal) {
      checkAbort(signal);
      const path = allowed.get(reference);
      if (!path)
        throw new SandboxError(
          "input",
          "Unknown input reference. Configure it in pi-sandbox.inputs first.",
        );
      const handle = await open(
        path,
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      );
      try {
        const stat = await handle.stat();
        if (!stat.isFile() || stat.size > MAX_FILE_BYTES)
          throw new SandboxError(
            "input",
            "Input must be a regular file of at most 32 MiB.",
          );
        const chunks: Uint8Array[] = [];
        let total = 0;
        for await (const chunk of handle.createReadStream({
          autoClose: false,
          ...(signal ? { signal } : {}),
        })) {
          checkAbort(signal);
          total += chunk.byteLength;
          if (total > MAX_FILE_BYTES)
            throw new SandboxError(
              "input",
              "Input exceeds the 32 MiB transfer limit.",
            );
          chunks.push(chunk);
        }
        const bytes = new Uint8Array(total);
        let offset = 0;
        for (const chunk of chunks) {
          bytes.set(chunk, offset);
          offset += chunk.byteLength;
        }
        return bytes;
      } finally {
        await handle.close();
      }
    },
  };
}
