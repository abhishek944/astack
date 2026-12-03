/** The only two valid reasons a Pi task may be blocked. */
export const TASK_DEPENDENCIES = ["user-decision", "another-agent"] as const;

export type TaskDependency = (typeof TASK_DEPENDENCIES)[number];

export const DEPENDENCY_LABELS: Record<TaskDependency, string> = {
  "user-decision": "User decision",
  "another-agent": "Another agent",
};

export const DEPENDENCY_GUIDANCE = "Only a blocked task has dependentOn. When entering blocked, supply exactly one of \"user-decision\" for a user response, decision, or permission, or \"another-agent\" for another agent's output or review. Nonblocked tasks omit it and leaving blocked clears it. Do not mark a task blocked when a service, tool or access failed and nobody can act on it yet; keep the task active, preserve safety, and report the unavailable dependency truthfully. Do mark it blocked with \"user-decision\" when only the user can clear that obstacle, for example by signing in or reconnecting a browser profile, granting access, supplying a missing identifier, or choosing between options. When the blocker is a pi-decisions page, record its questionId in decisionQuestionId so a pending page can be re-armed or withdrawn and every task waiting on that question is reconciled together. If you conclude in conversation that a blocked dependency no longer exists, update the task record in that same turn; saying no input is needed without clearing or re-recording the blocker is a lifecycle defect, and a task that is proved obsolete must go through the human cancellation decision with the superseding reason rather than staying active.";

export function isTaskDependency(value: unknown): value is TaskDependency {
  return typeof value === "string" && (TASK_DEPENDENCIES as readonly string[]).includes(value);
}

export function dependentOnLabel(value: TaskDependency | null | undefined): string | undefined {
  return value === null || value === undefined ? undefined : DEPENDENCY_LABELS[value];
}
