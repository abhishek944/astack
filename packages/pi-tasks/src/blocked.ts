import type { Todo } from "./types.js";

type BlockedState = Pick<Todo, "status" | "dependentOn" | "blockedAt">;

export interface BlockedCounts {
  /** Blocked on a user response, approval, or permission. */
  user: number;
  /** Waiting on another agent's output or review. */
  agent: number;
  /** Legacy or unclassified blocked records; never counted as a user blocker. */
  unclassified: number;
}

/** Count blocked tasks by the dependency class the record actually stores. */
export function blockedDependencyCounts(todos: Array<Pick<Todo, "status" | "dependentOn">>): BlockedCounts {
  const counts: BlockedCounts = { user: 0, agent: 0, unclassified: 0 };
  for (const todo of todos) {
    if (todo.status !== "blocked") continue;
    if (todo.dependentOn === "user-decision") counts.user++;
    else if (todo.dependentOn === "another-agent") counts.agent++;
    else counts.unclassified++;
  }
  return counts;
}

/** Null for legacy records that never stored the transition time. */
export function blockedAgeMs(todo: Pick<Todo, "status" | "blockedAt">, now = Date.now()): number | null {
  if (todo.status !== "blocked" || todo.blockedAt === undefined) return null;
  return Math.max(0, now - todo.blockedAt);
}

/** Compact age such as `18h`; absent when the record stores no transition time. */
export function formatBlockedAge(ageMs: number | null): string | undefined {
  if (ageMs === null) return undefined;
  const minutes = Math.floor(ageMs / 60_000);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

export function blockedDependencyLabel(todo: Pick<Todo, "status" | "dependentOn">): string | undefined {
  if (todo.status !== "blocked") return undefined;
  if (todo.dependentOn === "user-decision") return "blocked on you";
  if (todo.dependentOn === "another-agent") return "waiting on agents";
  return "blocked";
}

/** Compact header summary; the two dependency classes stay visibly separate. */
export function compactBlockedSummary(counts: BlockedCounts): string | undefined {
  const parts: string[] = [];
  if (counts.user) parts.push(`${counts.user} on you`);
  if (counts.agent) parts.push(`${counts.agent} on agents`);
  if (counts.unclassified) parts.push(`${counts.unclassified} blocked`);
  return parts.length ? `${parts.join(" · ")}` : undefined;
}

/** Row suffix such as `blocked on you · 18h`; active rows and a record with no stored age have none. */
export function blockedRowLabel(todo: BlockedState, now = Date.now()): string | undefined {
  const label = blockedDependencyLabel(todo);
  if (label === undefined) return undefined;
  const age = formatBlockedAge(blockedAgeMs(todo, now));
  return age === undefined ? label : `${label} · ${age}`;
}

function quoted(value: string, max = 180): string {
  const single = value.replace(/\s+/gu, " ").trim();
  return single.length > max ? `${single.slice(0, max - 1)}…` : single;
}

/**
 * Read-only reconciliation block attached to a review that is already being
 * delivered. It never changes a record and never creates a wake of its own.
 * Linked decision questions are grouped so one answer can reconcile every task
 * that references it.
 */
export function blockedAuditPrompt(todos: Todo[], now = Date.now()): string | undefined {
  const blocked = todos.filter((todo) => todo.status === "blocked");
  if (blocked.length === 0) return undefined;
  const byQuestion = new Map<string, string[]>();
  for (const todo of blocked) {
    if (todo.dependentOn !== "user-decision" || todo.decisionQuestionId === undefined) continue;
    byQuestion.set(todo.decisionQuestionId, [...(byQuestion.get(todo.decisionQuestionId) ?? []), todo.taskId]);
  }
  const rows = blocked.map((todo) => {
    const dependency = blockedDependencyLabel(todo) ?? "blocked";
    const age = formatBlockedAge(blockedAgeMs(todo, now));
    const since = age === undefined ? "" : ` · ${age}`;
    const question = todo.decisionQuestionId === undefined ? ""
      : ` · question ${todo.decisionQuestionId}${(byQuestion.get(todo.decisionQuestionId)?.length ?? 0) > 1
        ? ` (shared by ${byQuestion.get(todo.decisionQuestionId)?.join(", ")})` : ""}`;
    const reason = todo.blockedReason ?? todo.finalThoughts ?? "no reason recorded";
    return `- ${todo.taskId} “${quoted(todo.taskName)}” — ${dependency}${since}${question} — ${quoted(reason)}`;
  });
  const shared = [...byQuestion].filter(([, ids]) => ids.length > 1)
    .map(([questionId, ids]) => `${ids.join(", ")} all reference question ${questionId}; one answer must reconcile every linked task`);
  return [
    `Blocked task audit (${blocked.length}):`,
    ...rows,
    ...(shared.length ? [`Shared decisions: ${shared.join(". ")}.`] : []),
    "For each row, confirm in this turn that the dependency still exists and the record is accurate. If it no longer exists, update the task in this same turn: return it to active with the next concrete step, complete it with evidence, or take an obsolete task through the human cancellation decision with the superseding reason. If it still exists, keep the task blocked with the exact unblock condition and make sure the question or monitor that will resume it is live. Saying in conversation that no input is needed without changing the record is a lifecycle defect. Never clear a genuine blocker, invent an answer, or change status merely to finish this review.",
  ].join("\n");
}
