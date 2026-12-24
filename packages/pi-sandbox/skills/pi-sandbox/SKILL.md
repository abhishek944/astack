---
name: pi-sandbox
description: Use network-disabled Linux workspaces for Python/JavaScript calculations, spreadsheet and PDF processing, and export generated files to configured artifact storage.
---

# Pi Sandbox

Use sandbox tools when the task needs actual computation or file processing in an isolated Linux workspace. They do not sandbox other Pi tools.

## Workflow

1. Call `sandbox_session` with `action: "create"`. Keep its returned `id`; use the returned `workspace` rather than assuming a directory.
2. Call `sandbox_run` with that ID, `language` (`python`, `javascript`, or `shell`), and `code`. Optional `inputs` stage host-configured references at absolute guest paths. For example, `{ "reference": "sales", "path": "<workspace>/input/sales.xlsx" }`; replace `<workspace>` with the actual returned directory.
3. Check `exitCode`. A nonzero value means the calculation failed, even though the tool returned a result. Inspect bounded stderr before correcting the code. Variables/imports do not survive calls; workspace files do.
4. Use `sandbox_files` to read/write UTF-8 text, list files, create directories, move files, or delete them. Moving can replace existing files; removal can delete directories. Do not delete or replace user data unless requested.
5. Write useful output files under the returned workspace's `output` directory. Set `MPLBACKEND=Agg` in Python before importing pyplot when needed.
6. Call `sandbox_export` with `sessionId` and an absolute guest `path`. An optional `name` changes the artifact filename, never its storage destination. A successful receipt confirms the saved artifact; present its URI to the user. Export copies the file without deleting the original.
7. Export everything the user needs before `sandbox_session` close. Closing, provider expiry, or cancellation can destroy unexported data. Saved artifacts remain independently available.

## Boundaries

- Internet access is disabled. Do not run package downloads or assume external URLs are reachable. Use the configured template's installed libraries.
- The default E2B `base` template includes Python/Node but does not guarantee pandas or PDF libraries. The host can select a prepared analysis template. A missing package is a configuration issue, not permission to enable networking.
- JavaScript snippets are ES modules; use `import`, not CommonJS `require`. Python snippets run in fresh processes.
- Input references come from the host, not arbitrary local paths. If a reference is unavailable, ask the user/host to supply the file; do not fall back to local bash to read it.
- Text output is truncated at approximately 16,000 characters per stream, and file transfers are limited to 32 MiB. Save large results to files and export them; do not paste binary/base64 output into chat.
- These are foreground tools, not a background service environment. Do not start servers, background daemons, or expose ports.
- An uncertain execution/export is not safe to replay automatically. Inspect existing outputs or storage first. Export failure does not mean computation failed.
- Cancellation or provider transport failure may terminate the whole session to stop guest work. If cleanup is unconfirmed, the tool says so; provider expiry still applies. Do not claim workspace data survived.
- PDFs containing scanned images need an OCR-equipped template; text extraction is not OCR. Spreadsheet libraries do not automatically recalculate Excel formulas. Do not claim universal document support.
- Desktop sessions are closed on Pi shutdown. In Durable, the host owns session IDs and explicit close; sessions expire after the configured lifetime and do not automatically resume after expiry.
