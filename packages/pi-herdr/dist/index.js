import { registerCleanupAdvisory } from "./cleanup-advisory.js";
import { registerAgentTools } from "./tools.js";
import { registerUsageFallback } from "./usage-fallback.js";
import { installWorktrees } from "./worktree-install.js";
const AGENT_TOOLS = ["AgentCreate", "AgentResume", "AgentList", "AgentStatus", "AgentOutput", "AgentSend", "AgentInterrupt", "AgentClose", "AgentFocus", "WorktreeServiceSet"];
export default function herdrExtension(pi) {
    pi.registerCommand("worktrees", {
        description: "Install the native Worktrees view",
        handler: async (args, ctx) => {
            if (args.trim() !== "install") {
                ctx.ui.notify("Usage: /worktrees install", "info");
                return;
            }
            try {
                ctx.ui.notify(await installWorktrees(), "info");
            }
            catch (error) {
                ctx.ui.notify(error instanceof Error ? error.message : String(error), "error");
            }
        },
    });
    let registered = false;
    let migrationError;
    registerUsageFallback(pi);
    registerCleanupAdvisory(pi);
    // Runtime tool discovery is unavailable in the factory. All factories have loaded
    // by session_start, so legacy pi-tasks is detected regardless of package order.
    pi.on("session_start", (_event, ctx) => {
        if (registered)
            return;
        const duplicates = pi.getAllTools().filter((tool) => AGENT_TOOLS.includes(tool.name));
        if (duplicates.length) {
            migrationError = `pi-herdr cannot register duplicate Agent tools: ${duplicates.map((tool) => tool.name).join(", ")}. Replace legacy pi-tasks with the coordinated compatible local source that provides the delegation bridge and no Agent tools; remove duplicate extension/package sources, then /reload or restart Pi. No tools were overridden.`;
            ctx.ui.notify(migrationError, "error");
            throw new Error(migrationError);
        }
        registerAgentTools(pi);
        registered = true;
    });
    pi.on("tool_call", (event) => {
        if (migrationError && AGENT_TOOLS.includes(event.toolName))
            return { block: true, reason: migrationError };
    });
}
