#!/usr/bin/env node
// Read-only report of what this machine's global Pi actually loads for Astack.
//
// The global Pi can register a package from an npm/git source or from a local
// checkout path. A checkout registration is loaded "from the resolved path
// without copying", so `pi update --extensions` never moves it and a published
// npm version never reaches it: the code Pi runs is the resolved checkout's
// built artifact at the commit that checkout is on. This command reports that
// chain. It never installs, builds, reloads, publishes, or writes anything.
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join, relative, resolve, sep } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const packagesDir = join(root, "packages");

const usage = `Usage: node scripts/pi-status.mjs [options]

Options:
  --format table|json   Output format (default: table).
  --package NAME        Report only packages/NAME.
  --agent-dir DIR       Pi agent directory (default: $PI_CODING_AGENT_DIR or ~/.pi/agent).
  --strict              Exit nonzero when a registered checkout package is
                        served from another source, missing its loaded artifact,
                        or built before its current source.
  --help                Show this help.

When run through npm, pass these options after \`--\`, as in
\`npm run pi:status -- --strict\`. npm otherwise consumes a flag it recognizes
(\`--strict\`) and the script silently runs without it.

This command reads local configuration and files only. Registry versions belong
to \`npm run release:status\`; publication belongs to .github/workflows/publish.yml.`;

function parseArgs(argv) {
  const options = { format: "table", package: null, agentDir: null, strict: false, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const [flag, inlineValue] = argv[index].split("=", 2);
    if (flag === "--help") {
      options.help = true;
      continue;
    }
    if (flag === "--strict") {
      options.strict = true;
      continue;
    }
    if (!["--format", "--package", "--agent-dir"].includes(flag)) {
      throw new Error(`unknown option: ${argv[index]}`);
    }
    const value = inlineValue ?? argv[++index];
    if (value === undefined || value === "") throw new Error(`${flag} requires a value`);
    if (flag === "--format") options.format = value;
    if (flag === "--package") options.package = value;
    if (flag === "--agent-dir") options.agentDir = value;
  }
  if (!["table", "json"].includes(options.format)) throw new Error(`unknown format: ${options.format}`);
  return options;
}

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function real(path) {
  try {
    return realpathSync.native(path);
  } catch {
    return resolve(path);
  }
}

function sourceOf(entry) {
  if (typeof entry === "string") return entry;
  if (entry && typeof entry === "object" && typeof entry.source === "string") return entry.source;
  return null;
}

function expandHome(source) {
  if (source === "~") return homedir();
  if (source.startsWith("~/")) return join(homedir(), source.slice(2));
  return source;
}

function sourceKind(source) {
  if (source.startsWith("npm:")) return "npm";
  if (source.startsWith("git:") || /^https?:\/\//.test(source)) return "git";
  if (/^[\w.-]+\/[\w.-]+:\S/.test(source)) return "git";
  return "local";
}

const skippedDuringWalk = new Set(["node_modules", ".git"]);

function newestMtime(dir) {
  let newest = 0;
  let files = 0;
  const queue = [dir];
  while (queue.length > 0) {
    const current = queue.pop();
    let entries;
    try {
      entries = readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (skippedDuringWalk.has(entry.name)) continue;
      const full = join(current, entry.name);
      if (entry.isDirectory()) {
        queue.push(full);
      } else if (entry.isFile()) {
        try {
          files += 1;
          const { mtimeMs } = statSync(full);
          if (mtimeMs > newest) newest = mtimeMs;
        } catch {
          // A file that vanished mid-walk cannot make the build look newer.
        }
      }
    }
  }
  return { newest, files };
}

function git(args) {
  const out = spawnSync("git", ["-C", root, ...args], { encoding: "utf8" });
  if (out.status !== 0) return null;
  return out.stdout.trim();
}

// The loaded artifact is the package's first literal pi.extensions entry. Glob
// patterns are reported as-is instead of guessing which files they match.
function loadedArtifact(packageDir, manifest) {
  const declared = manifest.pi?.extensions;
  if (!Array.isArray(declared)) return { entry: null, exists: null, underDist: false, pattern: null };
  const literal = declared.find((entry) => typeof entry === "string" && !isPattern(entry));
  if (literal === undefined) {
    const pattern = declared.find((entry) => typeof entry === "string" && isPattern(entry)) ?? null;
    return { entry: null, exists: null, underDist: false, pattern };
  }
  const full = join(packageDir, literal);
  const normalized = literal.replace(/^\.\//, "").replace(/\\/g, "/");
  return {
    entry: literal,
    exists: existsSync(full),
    underDist: normalized === "dist" || normalized.startsWith("dist/"),
    pattern: null,
  };
}

function isPattern(value) {
  return /[*?[\]{}!]/.test(value);
}

function npmName(source) {
  const spec = source.slice("npm:".length);
  if (spec.startsWith("@")) {
    const slash = spec.indexOf("/");
    if (slash === -1) return spec;
    const at = spec.indexOf("@", slash + 1);
    return at === -1 ? spec : spec.slice(0, at);
  }
  const at = spec.indexOf("@");
  return at === -1 ? spec : spec.slice(0, at);
}

function buildState(packageDir, manifest, artifact) {
  if (!artifact.underDist) return "loaded from source";
  if (!manifest.scripts?.build) return "no build script";
  const dist = newestMtime(join(packageDir, "dist"));
  if (dist.files === 0) return "artifact missing";
  const source = newestMtime(join(packageDir, "src"));
  if (source.files === 0) return "current";
  // A fresh clone or checkout writes source and build files within the same
  // filesystem tick, so only a clear gap counts as a stale build.
  return source.newest - dist.newest > 2000 ? "older than src" : "current";
}

function describeLocal(source, settingsDir) {
  const raw = expandHome(source);
  const absolute = resolve(settingsDir, raw);
  if (!existsSync(absolute)) return { kind: "missing", path: absolute, name: null };
  const canonical = real(absolute);
  const manifestPath = join(canonical, "package.json");
  if (!existsSync(manifestPath)) {
    let directory = false;
    try {
      directory = statSync(canonical).isDirectory();
    } catch {
      directory = false;
    }
    return { kind: directory ? "directory" : "file", path: canonical, name: null };
  }
  let manifest;
  try {
    manifest = readJson(manifestPath);
  } catch {
    return { kind: "invalid", path: canonical, name: null };
  }
  return { kind: "package", path: canonical, name: typeof manifest.name === "string" ? manifest.name : null, manifest };
}

function checkoutPackageFor(canonicalPath) {
  const relativePath = relative(real(packagesDir), canonicalPath);
  if (relativePath === "" || relativePath.startsWith("..")) return null;
  const [first] = relativePath.split(sep);
  if (!first) return null;
  return existsSync(join(packagesDir, first, "package.json")) ? first : null;
}

function collect(options) {
  const agentDir = real(options.agentDir ?? process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi/agent"));
  const settingsPath = join(agentDir, "settings.json");
  const settingsDir = dirname(settingsPath);
  const settings = existsSync(settingsPath) ? readJson(settingsPath) : null;
  const declared = Array.isArray(settings?.packages) ? settings.packages : [];

  const rows = [];
  for (const entry of declared) {
    const source = sourceOf(entry);
    if (source === null) continue;
    const kind = sourceKind(source);
    if (kind !== "local") {
      rows.push({ source, kind, scope: kind, name: null, version: null });
      continue;
    }
    const local = describeLocal(source, settingsDir);
    const checkoutName = local.kind === "missing" ? null : checkoutPackageFor(local.path);
    const artifact = local.kind === "package" ? loadedArtifact(local.path, local.manifest) : null;
    rows.push({
      source,
      kind: local.kind === "package" ? "local" : local.kind,
      path: local.path,
      name: local.name,
      version: local.kind === "package" && typeof local.manifest.version === "string" ? local.manifest.version : null,
      scope: checkoutName === null ? "other" : "checkout",
      packageDir: checkoutName === null ? null : checkoutName,
      artifact,
      build: artifact === null ? null : buildState(local.path, local.manifest, artifact),
    });
  }

  const registeredCheckoutNames = new Set(rows.filter((row) => row.packageDir).map((row) => row.packageDir));
  const checkoutPackages = [];
  for (const dir of readdirSync(packagesDir).sort()) {
    let manifest;
    try {
      manifest = readJson(join(packagesDir, dir, "package.json"));
    } catch {
      continue;
    }
    checkoutPackages.push({
      dir,
      name: typeof manifest.name === "string" ? manifest.name : null,
      version: manifest.version ?? null,
      registered: registeredCheckoutNames.has(dir),
      hasPiManifest: manifest.pi !== undefined,
      hasExtensions: Array.isArray(manifest.pi?.extensions),
    });
  }

  for (const row of rows) {
    row.defects = [];
    if (row.kind === "local") {
      if (row.artifact?.exists === false) row.defects.push("artifact-missing");
      if (row.build === "older than src") row.defects.push("build-stale");
      if (row.scope === "other") row.defects.push("external-source");
    } else if (row.kind === "missing" || row.kind === "invalid") {
      row.defects.push(`source-${row.kind}`);
    }
    if (!row.packageDir) continue;
    const dirty = git(["status", "--porcelain", "--", join("packages", row.packageDir)]);
    row.dirty = dirty === null ? null : dirty !== "";
    if (row.dirty) row.defects.push("dirty-package");
  }
  // An npm/git registration of a name that also exists in this checkout means the
  // local Pi serves that package from the registry copy, not from this source tree.
  for (const row of rows) {
    if (row.kind !== "npm" && row.kind !== "git") continue;
    const name = row.kind === "npm" ? npmName(row.source) : null;
    const candidate = name === null ? undefined : checkoutPackages.find((entry) => entry.name === name);
    row.shadowsCheckout = candidate ? candidate.dir : null;
  }

  const scoped = options.package === null ? rows : rows.filter((row) => row.packageDir === options.package || row.name === options.package || row.source.endsWith(options.package));
  const defects = scoped.filter((row) => Array.isArray(row.defects) && row.defects.length > 0);

  return {
    checkout: root,
    head: git(["rev-parse", "HEAD"]),
    branch: git(["rev-parse", "--abbrev-ref", "HEAD"]),
    agentDir,
    settingsPath,
    settingsPresent: settings !== null,
    packages: scoped,
    unregistered: checkoutPackages.filter((candidate) => !candidate.registered && (options.package === null || candidate.dir === options.package)),
    defects: defects.map((row) => ({ package: row.packageDir ?? row.source, defects: row.defects })),
  };
}

function printTable(report) {
  const out = [];
  out.push("Astack local Pi status");
  out.push(`  checkout:  ${report.checkout}`);
  out.push(`  commit:    ${report.head ?? "unknown"}${report.branch ? ` (${report.branch})` : ""}`);
  out.push(`  agent dir: ${report.agentDir}`);
  out.push(`  settings:  ${report.settingsPath}${report.settingsPresent ? "" : " (not found)"}`);
  out.push("");
  const headers = ["PACKAGE", "VERSION", "SOURCE", "ARTIFACT", "BUILD", "GIT"];
  const rows = report.packages.map((row) => [
    row.name ?? row.source,
    row.version ?? "-",
    row.scope === "checkout" ? "checkout (this)" : row.kind === "local" ? "other local" : row.kind,
    row.artifact ? (row.artifact.pattern ? `pattern ${row.artifact.pattern}` : (row.artifact.entry ?? "-")) + (row.artifact.exists === false ? " MISSING" : "") : "-",
    row.build ?? "-",
    row.dirty === undefined ? "-" : row.dirty ? "dirty" : "clean",
  ]);
  const widths = headers.map((header, index) => Math.max(header.length, ...rows.map((row) => strWidth(row[index]))));
  const line = (cells) => cells.map((cell, index) => pad(cell, widths[index])).join("  ").trimEnd();
  out.push(line(headers));
  for (const row of rows) out.push(line(row));
  if (report.packages.length === 0) out.push("(no package entries matched)");
  if (report.unregistered.length > 0) {
    out.push("");
    out.push("Checkout packages not registered in this Pi:");
    for (const entry of report.unregistered) {
      const suffix = entry.hasExtensions ? "" : entry.hasPiManifest ? " (skills only)" : " (no pi manifest)";
      out.push(`  packages/${entry.dir}${entry.version ? `@${entry.version}` : ""}${suffix}`);
    }
  }
  const shadowed = report.packages.filter((row) => row.shadowsCheckout);
  if (shadowed.length > 0) {
    out.push("");
    out.push("Checkout packages served from another source (matching name):");
    for (const row of shadowed) out.push(`  ${row.shadowsCheckout} <- ${row.source}`);
  }
  out.push("");
  if (report.defects.length === 0) {
    out.push("No local registration, artifact or build defects found.");
  } else {
    out.push("Defects:");
    for (const defect of report.defects) out.push(`  ${defect.package}: ${defect.defects.join(", ")}`);
  }
  out.push("");
  out.push("Registry versions: npm run release:status · publication: .github/workflows/publish.yml");
  process.stdout.write(`${out.join("\n")}\n`);
}

function strWidth(value) {
  return String(value).length;
}

function pad(value, width) {
  const text = String(value);
  return text.length >= width ? text : text + " ".repeat(width - text.length);
}

let options;
try {
  options = parseArgs(process.argv.slice(2));
} catch (error) {
  console.error(`pi-status: ${error.message}`);
  console.error(usage);
  process.exit(2);
}

if (options.help) {
  console.log(usage);
  process.exit(0);
}

const report = collect(options);
if (options.format === "json") {
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
} else {
  printTable(report);
}
process.exit(options.strict && report.defects.length > 0 ? 1 : 0);
