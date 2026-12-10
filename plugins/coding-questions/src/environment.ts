import { execFile } from "node:child_process";
import { accessSync, constants, readdirSync, statSync } from "node:fs";
import path from "node:path";

/** The environment for every process this plugin starts (tests, try runs,
 * detection, learner-approved commands). On Windows its PATH also carries the
 * machine/user PATH entries added since the app started, so a runtime that was
 * just installed works without restarting the app. The app's own environment
 * is never modified. */
/** Output goes to plain text views and to the teacher, so ask for no color:
 * a dev server or a learner's shell profile may force it (Python 3.13+
 * then prints raw escape codes into tracebacks). */
const COLOR_FORCING = new Set(["FORCE_COLOR", "CLICOLOR_FORCE", "PYTHON_COLORS"]);
function baseEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) if (!COLOR_FORCING.has(key.toUpperCase())) env[key] = value;
  env.NO_COLOR = "1";
  return env;
}

let current: NodeJS.ProcessEnv = baseEnv();

export function processEnv(): NodeJS.ProcessEnv {
  return current;
}

export function pathKey(env: NodeJS.ProcessEnv): string {
  return Object.keys(env).find(key => key.toUpperCase() === "PATH") ?? "PATH";
}

function normalizeEntry(entry: string): string {
  const trimmed = entry.trim().replace(/[\\/]+$/, "");
  return process.platform === "win32" ? trimmed.toLowerCase() : trimmed;
}

/** Keep the app's entries first (their order may matter), then add new ones. */
export function mergePath(base: string, additions: readonly string[]): string {
  const separator = path.delimiter;
  const entries = base.split(separator).filter(entry => entry.trim());
  const seen = new Set(entries.map(normalizeEntry));
  for (const addition of additions) {
    for (const entry of addition.split(separator)) {
      if (!entry.trim()) continue;
      const key = normalizeEntry(entry);
      if (seen.has(key)) continue;
      seen.add(key);
      entries.push(entry.trim());
    }
  }
  return entries.join(separator);
}

/** The persisted machine and user PATH (expanded), read through .NET so that
 * non-ASCII folder names survive. Empty when unavailable. */
function windowsRegistryPath(): Promise<string[]> {
  const script = "[Console]::OutputEncoding=[Text.Encoding]::UTF8;" +
    "[Environment]::GetEnvironmentVariable('Path','Machine');'<<lh-path>>';[Environment]::GetEnvironmentVariable('Path','User')";
  return new Promise(resolve => {
    execFile(windowsPowerShell(), ["-NoProfile", "-NonInteractive", "-EncodedCommand", encodePowerShell(script)],
      { windowsHide: true, timeout: 15_000, encoding: "utf8", maxBuffer: 1024 * 1024 },
      (error, stdout) => {
        if (error) { resolve([]); return; }
        resolve(stdout.split("<<lh-path>>").map(part => part.trim()).filter(Boolean));
      });
  });
}

/** Re-read the persisted PATH; returns whether the effective PATH changed. */
export async function refreshProcessEnv(): Promise<boolean> {
  const next = baseEnv();
  if (process.platform === "win32") {
    const key = pathKey(next);
    next[key] = mergePath(next[key] ?? "", await windowsRegistryPath());
  }
  const changed = next[pathKey(next)] !== current[pathKey(current)];
  current = next;
  clearExecutableCache();
  return changed;
}

export function windowsPowerShell(): string {
  const root = process.env.SystemRoot ?? process.env.SYSTEMROOT ?? "C:\\Windows";
  return path.join(root, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
}

export function encodePowerShell(script: string): string {
  return Buffer.from(script, "utf16le").toString("base64");
}

/** Directory listings for one detection pass. Listing (not stat) decides
 * presence: Node cannot stat the Store's App Execution Aliases although
 * spawning them works, and those are exactly what must be found. */
const listings = new Map<string, Set<string> | null>();

export function clearExecutableCache(): void {
  listings.clear();
}

function listed(directory: string, name: string): boolean {
  const windows = process.platform === "win32";
  let names = listings.get(directory);
  if (names === undefined) {
    try { names = new Set(readdirSync(directory).map(entry => windows ? entry.toLowerCase() : entry)); }
    catch { names = null; }
    listings.set(directory, names);
  }
  return names !== null && names.has(windows ? name.toLowerCase() : name);
}

function isFile(candidate: string): boolean {
  if (!listed(path.dirname(candidate), path.basename(candidate))) return false;
  try {
    if (!statSync(candidate).isFile()) return false;
    if (process.platform !== "win32") accessSync(candidate, constants.X_OK);
    return true;
  } catch { return process.platform === "win32"; } // An unstat-able alias.
}

/** Resolve a command the way the runner's launches will: an explicit path, or
 * a PATH search (with PATHEXT on Windows). */
export function resolveExecutable(command: string, env: NodeJS.ProcessEnv = current): string | undefined {
  const windows = process.platform === "win32";
  const extensions = windows
    ? (env[Object.keys(env).find(key => key.toUpperCase() === "PATHEXT") ?? "PATHEXT"] ?? ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean)
    : [""];
  const candidates = (base: string) => windows && path.extname(base) ? [base, ...extensions.map(ext => base + ext)] : extensions.map(ext => base + ext);
  if (command.includes("/") || (windows && command.includes("\\"))) {
    return candidates(path.resolve(command)).find(isFile);
  }
  for (const directory of (env[pathKey(env)] ?? "").split(path.delimiter)) {
    if (!directory.trim()) continue;
    const found = candidates(path.join(directory.trim().replace(/^"(.*)"$/, "$1"), command)).find(isFile);
    if (found) return found;
  }
  return undefined;
}

/** Windows batch shims (.cmd/.bat) cannot be spawned without a shell. */
export function isBatchFile(file: string): boolean {
  return process.platform === "win32" && /\.(cmd|bat)$/i.test(file);
}

/** The Microsoft Store "App execution alias" stubs live here. */
export function isWindowsAppsAlias(file: string): boolean {
  return process.platform === "win32" && /[\\/]WindowsApps[\\/]/i.test(file);
}
