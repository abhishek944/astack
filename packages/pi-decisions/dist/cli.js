#!/usr/bin/env node
import { execFile } from "node:child_process";
import { parseArgs } from "node:util";
import { checkAnswer, reopenLocal, stopLocal, submissionResult, submitQuestion, watchAnswer, withdrawQuestion, } from "./core.js";
import { installDecisions } from "./install.js";
import { listDecisions } from "./list.js";
import { serve } from "./local.js";
import { migrateQuestion } from "./migrate.js";
import { json, object, string } from "./model.js";
const controller = new AbortController();
for (const signal of ["SIGINT", "SIGTERM"])
    process.once(signal, () => controller.abort(new Error("Decision observation cancelled")));
async function main() {
    const [command, ...args] = process.argv.slice(2);
    const { values } = parseArgs({
        args,
        options: {
            request: { type: "string" },
            "session-id": { type: "string" },
            "question-id": { type: "string" },
            cwd: { type: "string" },
            state: { type: "string" },
            backend: { type: "string" },
            json: { type: "boolean" },
            open: { type: "boolean" },
            reason: { type: "string" },
            "task-id": { type: "string", multiple: true },
        },
    });
    if (command === "install") {
        console.log(JSON.stringify(await installDecisions()));
        return;
    }
    if (command === "reopen") {
        const result = await reopenLocal(string(values.cwd, "--cwd"), string(values["session-id"], "--session-id"), string(values["question-id"], "--question-id"), controller.signal);
        if (values.open) {
            const opener = process.platform === "darwin"
                ? "open"
                : process.platform === "linux"
                    ? "xdg-open"
                    : null;
            if (!opener)
                throw new Error("Opening a browser is unsupported on this platform.");
            await new Promise((resolve, reject) => execFile(opener, [result.url], (error) => error
                ? reject(new Error("The system browser could not be opened."))
                : resolve()));
        }
        console.log(JSON.stringify(result));
        return;
    }
    if (command === "list") {
        console.log(JSON.stringify(await listDecisions(values.cwd ?? process.cwd())));
        return;
    }
    if (command === "submit") {
        const request = object(await json(string(values.request, "--request")), "request");
        const backend = values.backend ?? "local";
        if (backend !== "local" && backend !== "here.now")
            throw new Error("--backend must be local or here.now");
        const state = await submitQuestion(request, {
            sessionId: string(values["session-id"], "--session-id"),
            cwd: string(values.cwd, "--cwd"),
            backend: backend,
        }, controller.signal, values["task-id"]);
        console.log(JSON.stringify(submissionResult(state)));
        return;
    }
    const file = string(values.state, "--state");
    if (command === "migrate")
        console.log(JSON.stringify(await migrateQuestion(file, controller.signal)));
    else if (command === "check")
        console.log(JSON.stringify(await checkAnswer(file, controller.signal)));
    else if (command === "watch")
        console.log(JSON.stringify(await watchAnswer(file, controller.signal)));
    else if (command === "serve")
        await serve(file, controller.signal);
    else if (command === "stop") {
        await stopLocal(file);
        console.log(JSON.stringify({ status: "stopped" }));
    }
    else if (command === "withdraw") {
        const state = await withdrawQuestion(file, string(values.reason, "--reason"));
        console.log(JSON.stringify({
            ...submissionResult(state),
            status: "withdrawn",
        }));
    }
    else
        throw new Error("Usage: submit --request FILE --session-id ID --cwd REPO [--backend local|here.now] [--task-id T12 ...], or check|watch|stop|withdraw --state FILE [--reason TEXT], or migrate|reopen|serve");
}
main().catch((error) => {
    console.error(JSON.stringify({
        isError: true,
        error: error instanceof Error ? error.message : String(error),
    }));
    process.exitCode = 1;
    if (process.connected)
        process.disconnect?.();
});
