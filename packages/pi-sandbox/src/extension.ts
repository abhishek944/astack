import {
  defineTool,
  type ExtensionAPI,
  type ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import {
  isProjectTrusted,
  loadPiSettings,
} from "@amaster.ai/pi-shared/settings";
import type { TSchema, Static } from "typebox";
import { resolve } from "node:path";
import {
  createSandboxService,
  SandboxError,
  safeError,
  type SandboxService,
} from "./index.js";
import { createE2BProvider } from "./e2b.js";
import { createLocalArtifactStore, createLocalInputLoader } from "./node.js";
import {
  createToolDefinitions,
  toolContracts,
  TOOL_GUIDANCE,
} from "./tools.js";

type Settings = {
  template?: string;
  artifactDir?: string;
  inputs?: Record<string, string>;
  executionTimeoutMs?: number;
  sessionTimeoutMs?: number;
};
function settingsFor(ctx: ExtensionContext): Settings {
  const raw: unknown = loadPiSettings("pi-sandbox", {
    cwd: ctx.cwd,
    projectTrusted: isProjectTrusted(ctx),
    strictProjectSettings: true,
  });
  if (raw === undefined) return {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw new SandboxError("input", "pi-sandbox settings must be an object.");
  const settings = raw as Record<string, unknown>;
  for (const key of Object.keys(settings)) {
    if (
      ![
        "template",
        "artifactDir",
        "inputs",
        "executionTimeoutMs",
        "sessionTimeoutMs",
      ].includes(key)
    )
      throw new SandboxError(
        "input",
        "Unknown pi-sandbox setting. Supported: template, artifactDir, inputs, executionTimeoutMs, sessionTimeoutMs.",
      );
  }
  for (const key of ["template", "artifactDir"])
    if (
      settings[key] !== undefined &&
      (typeof settings[key] !== "string" || !settings[key].trim())
    )
      throw new SandboxError("input", `${key} must be a nonempty string.`);
  for (const key of ["executionTimeoutMs", "sessionTimeoutMs"])
    if (
      settings[key] !== undefined &&
      (typeof settings[key] !== "number" ||
        !Number.isSafeInteger(settings[key]) ||
        settings[key] < 1)
    )
      throw new SandboxError("input", `${key} must be a positive integer.`);
  if (
    settings.inputs !== undefined &&
    (!settings.inputs ||
      typeof settings.inputs !== "object" ||
      Array.isArray(settings.inputs) ||
      Object.values(settings.inputs).some(
        (value) => typeof value !== "string" || !value.trim(),
      ))
  )
    throw new SandboxError(
      "input",
      "inputs must map reference names to local file paths.",
    );
  return settings as Settings;
}

export default function sandboxExtension(pi: ExtensionAPI): void {
  // These are only desktop lifecycle receipts, not an authorization/session registry.
  const owned = new Map<string, SandboxService>();
  let current: { cwd: string; service: SandboxService } | undefined;
  function serviceFor(ctx: ExtensionContext): SandboxService {
    if (current?.cwd === ctx.cwd) return current.service;
    const settings = settingsFor(ctx);
    const apiKey = process.env.E2B_API_KEY;
    if (!apiKey?.trim())
      throw new SandboxError(
        "input",
        "Set E2B_API_KEY in the host environment before using pi-sandbox.",
      );
    const service = createSandboxService({
      provider: createE2BProvider({
        apiKey,
        ...(settings.template ? { template: settings.template } : {}),
        ...(settings.executionTimeoutMs
          ? { executionTimeoutMs: settings.executionTimeoutMs }
          : {}),
        ...(settings.sessionTimeoutMs
          ? { sessionTimeoutMs: settings.sessionTimeoutMs }
          : {}),
      }),
      artifacts: createLocalArtifactStore(
        resolve(ctx.cwd, settings.artifactDir ?? ".pi/artifacts/sandbox"),
      ),
      inputs: createLocalInputLoader(settings.inputs ?? {}, ctx.cwd),
    });
    current = { cwd: ctx.cwd, service };
    return service;
  }
  // Contracts are shared with Durable; no network or filesystem activity at registration.
  function register<T extends TSchema>(
    contract: { name: string; description: string; parameters: T },
    handlerFor: (service: SandboxService) => {
      execute(args: Static<T>, signal?: AbortSignal): Promise<unknown>;
    },
  ) {
    pi.registerTool(
      defineTool({
        name: contract.name,
        label: contract.name,
        description: contract.description,
        parameters: contract.parameters,
        executionMode: "sequential",
        async execute(_id, args: Static<T>, signal, _onUpdate, ctx) {
          try {
            const service = serviceFor(ctx);
            const result = await handlerFor(service).execute(args, signal);
            if (
              contract.name === "sandbox_session" &&
              result &&
              typeof result === "object" &&
              "id" in result &&
              typeof result.id === "string"
            ) {
              if ("closed" in result) owned.delete(result.id);
              else if ("action" in args && args.action === "create")
                owned.set(result.id, service);
            }
            return {
              content: [{ type: "text", text: JSON.stringify(result) }],
              details: result,
            };
          } catch (error) {
            throw new Error(safeError(error));
          }
        },
      }),
    );
  }
  register(
    toolContracts.session,
    (service) => createToolDefinitions(service).session,
  );
  register(toolContracts.run, (service) => createToolDefinitions(service).run);
  register(
    toolContracts.files,
    (service) => createToolDefinitions(service).files,
  );
  register(
    toolContracts.export,
    (service) => createToolDefinitions(service).export,
  );
  pi.on("before_agent_start", async () => ({
    message: {
      customType: "pi-sandbox",
      content: TOOL_GUIDANCE,
      display: false,
    },
  }));
  pi.on("session_shutdown", async (_event, ctx) => {
    const results = await Promise.allSettled(
      [...owned].map(async ([id, service]) => {
        await service.close(id);
        owned.delete(id);
      }),
    );
    current = undefined;
    if (results.some((result) => result.status === "rejected")) {
      if (ctx.hasUI)
        ctx.ui.notify(
          "Some sandbox cleanup was not confirmed. Provider expiry still applies; inspect E2B if needed.",
          "warning",
        );
    }
  });
}
