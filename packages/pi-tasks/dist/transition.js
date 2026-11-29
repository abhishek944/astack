/**
 * Map one TodoUpdate status change to its reflection kind. A same-status edit
 * is not a transition, so ordinary progress updates never emit a prompt.
 */
export function todoTransition(previousStatus, todo) {
    if (previousStatus === todo.status)
        return undefined;
    if (todo.status === "completed")
        return "completed";
    if (todo.status === "blocked") {
        if (todo.dependentOn === "user-decision")
            return "blocked-user";
        if (todo.dependentOn === "another-agent")
            return "blocked-agent";
    }
    return undefined;
}
