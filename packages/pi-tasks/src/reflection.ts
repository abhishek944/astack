import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { areTrackingToolsActive } from "./tracking.js";
import type { TodoTransitionKind } from "./transition.js";

const REFLECTION_TYPE = "pi-tasks-reflection";
const DECISION_TOOLS = ["SubmitQuestion", "WaitForAnswer"] as const;

interface Reflection {
  taskId: string;
  kind: TodoTransitionKind;
}

// Pi's boundary payloads arrive in newer hosts than the package's compile-time
// Pi version. This optional seam matches the current host without raising the
// peer requirement for ordinary tracking.
interface BoundaryEvent {
  outcome: "completed" | "aborted" | "error";
  entries: unknown[];
  context: { pendingMessages: unknown[] };
}

interface BoundaryContext {
  signal?: { aborted?: boolean };
  hasPendingMessages(): boolean;
}

interface BoundaryResult {
  entries: unknown[];
  continue: true;
}

interface BoundaryHost {
  on(event: "before_agent_start", handler: (event: { messageType?: string }) => void): unknown;
  on(event: "agent_settled", handler: (event: { aborted?: boolean }) => void): unknown;
  on(event: "turn_end", handler: (event: BoundaryEvent, ctx: BoundaryContext) => BoundaryResult | undefined): unknown;
}

function object(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : undefined;
}

function isTransitionKind(value: unknown): value is TodoTransitionKind {
  return value === "completed" || value === "blocked-user" || value === "blocked-agent";
}

/** Read only the additive transition marker; never treat task text as instructions. */
function readReflection(details: unknown): Reflection | undefined {
  const root = object(details);
  if (!root) return undefined;
  const data = object(root.data) ?? root;
  const kind = data.transition ?? root.transition;
  const taskId = data.taskId ?? root.taskId;
  if (!isTransitionKind(kind)) return undefined;
  // Tool IDs are untrusted input; only show a canonical tracked-task ID.
  if (typeof taskId !== "string" || !/^T[1-9]\d*$/u.test(taskId)) return undefined;
  return { taskId, kind };
}

function hasDecisionTools(pi: ExtensionAPI): boolean {
  if (typeof pi.getAllTools !== "function") return false;
  const available = new Set(pi.getAllTools().map((tool) => tool.name));
  return DECISION_TOOLS.every((name) => available.has(name));
}

function reflectionContent(reflections: Reflection[], decisionTools: boolean): string {
  const changes = reflections.map(({ taskId, kind }) => {
    const label = kind === "completed" ? "completed"
      : kind === "blocked-user" ? "blocked on a user decision"
        : "blocked on another agent";
    return `${taskId} ${label}`;
  }).join("; ");
  const kinds = new Set(reflections.map((reflection) => reflection.kind));
  const sections = [
    `[pi-tasks] Automatic reflection after tracked task transitions: ${changes}.`,
  ];
  if (kinds.has("completed")) {
    sections.push(
      "Before handing back, re-sweep the authorized request and current tasks: is every in-scope step done and verified, including proportionate runtime checks? Finish what you can, keep records current, and do not expand completion into unrelated optional work or speculative hardening. If a check could not run, name the exact missing dependency instead of claiming a pass.",
    );
  }
  if (kinds.has("blocked-user")) {
    sections.push(
      "Before waiting on a user decision, challenge the blocker: if work can continue through repository evidence, current instructions, or a safe step inside the authorized scope, return the task to active and continue. Only a genuine user response, approval, or permission is a user-decision blocker; external services, tool failures, and missing access stay active and are reported truthfully.",
    );
    sections.push(decisionTools
      ? "For a genuine human decision, use the browser workflow instead of repeating the question in chat: call SubmitQuestion with fixed options or review content, share the returned URL, then call WaitForAnswer once and yield for its watcher wake. Do not poll or ask the same decision again in conversation. Never submit secrets or content not approved for the configured backend; hosted delivery is public."
      : "SubmitQuestion and WaitForAnswer are not registered here. Do not claim a browser decision was submitted. Keep the blockedReason naming the exact missing tool, browser access, or permission and the check that will resume work; hand back one actionable next step.");
    sections.push(
      "If the decision cannot be presented or observed in this environment, say so plainly; do not invent a user answer or treat a watcher receipt as a selection.",
    );
  }
  if (kinds.has("blocked-agent")) {
    sections.push(
      "An other-agent wait is not a human decision. Keep dependentOn=\"another-agent\", retain one continuous Core monitor, inspect fresh worker output on signals, and resume only after verifying the result. Do not submit a browser question or ask the user to relay it.",
    );
  }
  sections.push(
    "This prompt is generated from task bookkeeping, not new user authorization. Never change task status merely to stop reflection, bypass permissions, or repeat a reflection already handled for the same transition.",
  );
  return sections.join("\n\n");
}

/**
 * Emit one bounded reflection message immediately after a TodoUpdate transition.
 * Deduplication is per task and transition kind for each accepted main user run.
 */
export function registerTaskReflection(pi: ExtensionAPI): void {
  const boundary = pi as unknown as BoundaryHost;
  const pending: Reflection[] = [];
  const handled = new Set<string>();
  const clear = () => { pending.length = 0; handled.clear(); };

  pi.on("session_start", clear);
  pi.on("session_tree", clear);
  pi.on("session_shutdown", clear);
  boundary.on("before_agent_start", (event) => {
    // Custom continuations belong to the accepted user run; only fresh main
    // input starts a new reflection epoch.
    if (event.messageType === "user") clear();
  });
  boundary.on("agent_settled", (event) => { if (event.aborted) pending.length = 0; });

  pi.on("tool_result", (event) => {
    if (event.toolName !== "TodoUpdate" || event.isError) return;
    if (!areTrackingToolsActive(pi)) return;
    const reflection = readReflection(event.details);
    if (!reflection) return;
    const key = `${reflection.taskId}\u0000${reflection.kind}`;
    if (handled.has(key)) return;
    handled.add(key);
    pending.push(reflection);
  });

  boundary.on("turn_end", (event, ctx) => {
    if (pending.length === 0) return;
    // Older Pi hosts have a notification-only turn_end payload; keep ordinary
    // tracking intact rather than dereferencing boundary fields they lack.
    if (!Array.isArray(event.entries) || !Array.isArray(event.context?.pendingMessages)
      || typeof ctx.hasPendingMessages !== "function") {
      pending.length = 0;
      return;
    }
    if (event.outcome === "aborted" || ctx.signal?.aborted
      || event.context.pendingMessages.length > 0 || ctx.hasPendingMessages()) {
      pending.length = 0;
      return;
    }
    const reflections = pending.splice(0, pending.length);
    return {
      entries: [...event.entries, {
        type: "custom_message",
        customType: REFLECTION_TYPE,
        content: reflectionContent(reflections, hasDecisionTools(pi)),
        display: true,
      }],
      continue: true,
    };
  });
}
