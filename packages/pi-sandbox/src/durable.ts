import {
  defineExtension,
  defineTool,
  section,
  type Extension,
} from "@earendil-works/pi-durable";
import type { TSchema, Static } from "typebox";
import { safeError, type SandboxService } from "./index.js";
import { createToolDefinitions, TOOL_GUIDANCE } from "./tools.js";

/**
 * Native Durable tools. Supply a service scoped by your application to the intended
 * conversation/host. No Node filesystem imports, login system, or hidden storage.
 * Session IDs are returned in tool results; the host can persist them and reconnect
 * across runtime restarts. Explicit close or provider expiry owns guest cleanup.
 */
export function createSandboxExtension(service: SandboxService): Extension {
  const tools = createToolDefinitions(service);
  function adapt<T extends TSchema>(tool: {
    name: string;
    description: string;
    parameters: T;
    execute(args: Static<T>, signal?: AbortSignal): Promise<unknown>;
  }) {
    return defineTool({
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters,
      replay: "unsafe",
      executionMode: "sequential",
      async execute(args, _api, context) {
        try {
          const result = await tool.execute(args, context.abortSignal);
          return {
            content: [{ type: "text" as const, text: JSON.stringify(result) }],
          };
        } catch (error) {
          return {
            isError: true,
            content: [{ type: "text" as const, text: safeError(error) }],
          };
        }
      },
    });
  }
  return defineExtension({
    name: "pi-sandbox",
    tools: [
      adapt(tools.session),
      adapt(tools.run),
      adapt(tools.files),
      adapt(tools.export),
    ],
    sections: [section("pi-sandbox", () => TOOL_GUIDANCE)],
  });
}
