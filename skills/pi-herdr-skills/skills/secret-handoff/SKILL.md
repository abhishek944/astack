---
name: secret-handoff
description: Perform authorized secret inspection, setup, transfer, runtime injection and verification through reviewed code without exposing values. Use where user, project or task policy activates this boundary; hand off only for missing authority, access or safe handling. Stricter instructions still win.
---

# Secret handling without disclosure

The agent does authorized secret work through code; the model never sees the values. Use this skill when the user, repository or task activates it. Follow stricter applicable instructions. A policy edit is not permission to access secrets or change an unrelated service.

## Resolve scope once

Resolve the account, environment, secret names, source, destination and purpose from the clear user request, project context and names-only discovery. Confirm identity and target scope with nonsecret metadata. The user need not recite every command argument, file path or recipient detail in advance. Review the actual implementation and recipient yourself; do not require repeated approval ceremonies.

Choose the smallest safe path proportional to the operation. Authorized agent operations remain permitted, but when automation is uncertain or would require disproportionate machinery, offer direct user entry early through the intended provider or secret-manager interface rather than building elaborate one-off infrastructure. Never ask for the value in chat, and do not treat an uncertain write as failed. The same authorization covers the discovery, code review, reading, injection and verification needed to finish that operation. Use only the credentials and recipients needed for it. Ask only for genuine ambiguity, new scope, missing access, human OTP/OAuth consent, a user-only step, unapproved replacement/rotation/deletion or production/destructive changes, or an inability to contain disclosure. Do not create new keys, rotate existing ones or copy whole credential stores/configs merely to make setup easier. Check destination presence before a write and preserve existing values unless replacement is authorized. Inspection alone does not authorize remediation or Git changes.

## Keep values inside reviewed execution

- Before accessing a value, review the code or CLI path, recipients and failure behavior. Capture value-bearing stdout, stderr and exceptions from SDKs, CLIs and child processes **inside the reviewed process before any tool output**. Emit only allowlisted nonsecret status, names, codes or booleans. Post-hoc redaction after output reached the agent is too late.
- Never expose values, fragments, raw authorization headers, env dumps, key-bearing URLs or secret-derived fingerprints to the model, tool streams, chat, logs, telemetry, screenshots, memory, Git or task artifacts. Do not read secret-bearing files or matching lines with model-visible tools. Disable tracing, debug/body logging and diagnostic/crash capture that could disclose them, including in the consuming service.
- Keep secrets out of argv, shell history, generated source and command strings. Prefer native SDKs, official CLIs and secret managers, using stdin, private pipes, protected credential facilities or authenticated APIs. Use TLS or another authenticated protected channel; do not disable certificate or host-identity checks. A provider receiving its own key for the authorized API call is intended use, not forbidden disclosure. Do not forward it to an unrelated recipient.
- Select the intended credential source explicitly rather than trusting stale ambient values; for example, `loadEnvFile` does not override an existing environment variable. Read only the needed entries. Parse credential files as data, not by evaluating or sourcing arbitrary code. Generate new secrets only when authorized, inside the process with an OS cryptographic random source, never with a model or online generator.

## Use the runtime's supported delivery

For an authorized service, reviewed code may read, inject, forward and use the needed secrets through process or container environments, native provider APIs/CLIs, protected runtime env or credential files, credential stores and private mounts. These are normal supported delivery mechanisms, not user-only exceptions. Keep inheritance and forwarding scoped to the intended service and its necessary trusted subprocesses or providers; do not export unrelated credentials or alter general shell profiles.

Protect runtime files and their parent directories with restrictive ownership and permissions (for example, private directories and owner-only files), keep them in ignored runtime locations outside task artifacts, and never stage them in Git. A file containing a secret is not safe just because it is ignored: protect access and review who consumes it. Process environments and container configuration can be visible to the same user, privileged operators or the daemon; authorized daemon/operator retention is not an automatic prohibition, but verify that this stays within the intended trusted runtime and prevent dumps or logs from reaching tools or other recipients. File-based CLI input and persistent service credentials are allowed when needed for that authorized service under these protections.

Clean up temporary files and release transient buffers when no longer needed; retain service credentials only as required by the authorized runtime. Do not promise guaranteed erasure, especially after a crash.

## Verify and finish without revealing

Prefer presence, metadata and nonsecret functional success. When necessary for the authorized operation, private programmatic checks may read or compare values inside reviewed code, returning only a nonsecret result; never print values or derived fingerprints. A detector's match is not proof a credential is live, and no findings is not proof of absence.

Report the actor, target names, result and any limits. If a write may have succeeded, inspect safe state before retrying; do not blindly overwrite, rotate, delete or roll back. If a genuine gate remains unmet, hand off only the missing action, exact target and safe provider page or command. Never ask for a value in chat. After the user acts, verify safely and resume without asking them to repeat the value or approve the same operation again.
