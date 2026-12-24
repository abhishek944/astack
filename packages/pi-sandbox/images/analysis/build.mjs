// Explicit build command only; never imported by the runtime extension.
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { Template, defaultBuildLogger } from "e2b";

const name = process.argv[2];
if (!name?.trim())
  throw new Error("Usage: node images/analysis/build.mjs <template-name>");
if (!process.env.E2B_API_KEY?.trim())
  throw new Error("Set E2B_API_KEY before building a template.");
const directory = fileURLToPath(new URL(".", import.meta.url));
const dockerfile = await readFile(
  new URL("Dockerfile", import.meta.url),
  "utf8",
);
const template = Template({ fileContextPath: directory })
  .fromDockerfile(dockerfile)
  .setUser("node");
await Template.build(template, name, { onBuildLogs: defaultBuildLogger() });
