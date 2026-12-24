import { Type, type Static, type TSchema } from "typebox";
import { SandboxError, type SandboxService } from "./index.js";

const id = Type.String({
  minLength: 1,
  maxLength: 256,
  description: "Session ID returned by sandbox_session create.",
});
const path = Type.String({
  minLength: 1,
  maxLength: 4096,
  description: "Absolute path inside the sandbox, not the host filesystem.",
});
const object = <T extends Record<string, TSchema>>(properties: T) =>
  Type.Object(properties, { additionalProperties: false });
export const sessionParameters = object({
  action: Type.Union([
    Type.Literal("create"),
    Type.Literal("inspect"),
    Type.Literal("close"),
  ]),
  sessionId: Type.Optional(id),
});
export const runParameters = object({
  sessionId: id,
  language: Type.Union([
    Type.Literal("python"),
    Type.Literal("javascript"),
    Type.Literal("shell"),
  ]),
  code: Type.String({ minLength: 1, maxLength: 128_000 }),
  inputs: Type.Optional(
    Type.Array(
      object({
        reference: Type.String({ minLength: 1, maxLength: 1000 }),
        path,
      }),
      { maxItems: 20 },
    ),
  ),
});
export const filesParameters = object({
  sessionId: id,
  action: Type.Union([
    Type.Literal("read"),
    Type.Literal("write"),
    Type.Literal("list"),
    Type.Literal("mkdir"),
    Type.Literal("move"),
    Type.Literal("remove"),
  ]),
  path,
  content: Type.Optional(
    Type.String({ maxLength: 128_000, description: "Required for write." }),
  ),
  destination: Type.Optional(path),
});
export const exportParameters = object({
  sessionId: id,
  path,
  name: Type.Optional(
    Type.String({
      minLength: 1,
      maxLength: 200,
      description: "Optional artifact filename, not a destination path.",
    }),
  ),
});
export const TOOL_GUIDANCE =
  "Use sandbox_session to create an isolated, network-disabled workspace. Run foreground Python, JavaScript, or shell code with sandbox_run. Language variables do not persist between calls; files do. inputs reference host-configured attachments, never arbitrary host paths. Use sandbox_files for workspace files. sandbox_export copies a regular file to configured artifact storage; it does not delete the original. Export required results before closing or expiry. Nonzero exit codes are failed calculations; inspect stderr. No package downloads, public ports, background-process management, automatic retries, or local execution fallback. Cancellation or uncertain execution can terminate the workspace; exported artifacts survive. These tools do not sandbox other host tools.";

export const toolContracts = {
  session: {
    name: "sandbox_session",
    description:
      "Create, inspect, or close a network-disabled sandbox. Create returns id and workspace. Close destroys unexported files.",
    parameters: sessionParameters,
  },
  run: {
    name: "sandbox_run",
    description:
      "Run foreground Python, JavaScript (ES modules), or shell code. Optional inputs stage host-authorized references. Returns exitCode and bounded stdout/stderr. Files persist; variables do not. No internet access; dependencies must be preinstalled.",
    parameters: runParameters,
  },
  files: {
    name: "sandbox_files",
    description:
      "Read/write UTF-8 text, list, mkdir, move, or remove sandbox files. Results are bounded. move can replace destinations; remove can delete directories. All paths are guest paths. Export binary files instead of reading them as text.",
    parameters: filesParameters,
  },
  export: {
    name: "sandbox_export",
    description:
      "Copy one regular guest file to host-configured artifact storage. Returns confirmed id, name, size, and URI. Original stays in sandbox. After an uncertain save inspect storage before repeating; never rerun computation just to retry export.",
    parameters: exportParameters,
  },
};
function definition<T extends TSchema>(
  contract: { name: string; description: string; parameters: T },
  execute: (args: Static<T>, signal?: AbortSignal) => Promise<unknown>,
) {
  return { ...contract, execute };
}
export function createToolDefinitions(service: SandboxService) {
  return {
    session: definition(toolContracts.session, async (args, signal) => {
      switch (args.action) {
        case "create":
          return service.create(signal);
        case "inspect":
          if (!args.sessionId)
            throw new SandboxError("input", "inspect requires sessionId.");
          return service.inspect(args.sessionId, signal);
        case "close":
          if (!args.sessionId)
            throw new SandboxError("input", "close requires sessionId.");
          await service.close(args.sessionId, signal);
          return { id: args.sessionId, closed: true };
      }
    }),
    run: definition(toolContracts.run, (args, signal) =>
      service.run(args, signal),
    ),
    files: definition(toolContracts.files, (args, signal) => {
      const { sessionId, path, action } = args;
      if (action === "write") {
        if (args.content === undefined)
          throw new SandboxError("input", "write requires content.");
        return service.files(
          sessionId,
          { action, path, content: args.content },
          signal,
        );
      }
      if (action === "move") {
        if (!args.destination)
          throw new SandboxError("input", "move requires destination.");
        return service.files(
          sessionId,
          { action, path, destination: args.destination },
          signal,
        );
      }
      return service.files(sessionId, { action, path }, signal);
    }),
    export: definition(toolContracts.export, (args, signal) =>
      service.exportFile(args.sessionId, args.path, args.name, signal),
    ),
  };
}
