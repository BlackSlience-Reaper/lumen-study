import { spawn } from "node:child_process";
import os from "node:os";
import { clearExecutableCache, isBatchFile, isWindowsAppsAlias, processEnv, resolveExecutable } from "./environment.ts";
import type { RuntimeReport, RuntimeStatus } from "./runtime-report.ts";
import { LANGUAGE_IDS, LANGUAGE_NAMES, type LanguageId } from "./settings.ts";

export { readRuntimeReport, type RuntimeReport, type RuntimeStatus } from "./runtime-report.ts";

type Probe = {
  commands: string[];
  args: string[];
  /** Extract a version line from combined output; undefined = not usable. */
  version?: (output: string) => string | undefined;
  note?: (command: string, version: string) => string | undefined;
  /** Extra tools whose absence is worth telling the teacher. */
  companions?: string[];
};

const firstLine = (output: string) => output.split(/\r?\n/).map(line => line.trim()).find(Boolean);
const matching = (pattern: RegExp) => (output: string) => pattern.exec(output)?.[0];

function nodeVersion(text: string): [number, number] | undefined {
  const match = /v?(\d+)\.(\d+)/.exec(text);
  return match ? [Number(match[1]), Number(match[2])] : undefined;
}

const windows = process.platform === "win32";

export const PROBES: Record<LanguageId, Probe> = {
  python: { commands: windows ? ["python", "py", "python3"] : ["python3", "python"], args: ["--version"], version: matching(/Python \d+\.\d+(\.\d+)?/) },
  javascript: { commands: ["node"], args: ["--version"], version: matching(/v\d+\.\d+\.\d+/) },
  typescript: {
    commands: ["node", "tsx", "deno", "bun"], args: ["--version"], version: firstLine,
    note(command, version) {
      if (command !== "node") return undefined;
      const parsed = nodeVersion(version);
      if (!parsed) return undefined;
      const [major, minor] = parsed;
      if (major > 23 || (major === 23 && minor >= 6) || (major === 22 && minor >= 18)) return "Node runs .ts files directly (built-in type stripping; erasable syntax only, no enums/namespaces).";
      if (major > 22 || (major === 22 && minor >= 6)) return "Node needs --experimental-strip-types to run .ts files (erasable syntax only).";
      return "UNSUPPORTED";
    },
  },
  c: { commands: ["gcc", "clang", "cc"], args: ["--version"], version: firstLine },
  cpp: { commands: ["g++", "clang++", "c++"], args: ["--version"], version: firstLine },
  java: { commands: ["java"], args: ["-version"], version: firstLine, companions: ["javac"] },
  go: { commands: ["go"], args: ["version"], version: matching(/go\d+\.\d+(\.\d+)?/) },
  rust: { commands: ["rustc"], args: ["--version"], version: firstLine, companions: ["cargo"] },
  shell: {
    commands: ["sh", "bash"], args: ["-c", "echo \"${BASH_VERSION:-POSIX sh}\""],
    version: output => { const line = firstLine(output); return line && line !== "POSIX sh" ? `bash ${line}` : line; },
  },
  csharp: {
    commands: ["dotnet"], args: ["--version"], version: matching(/^\d+\.\d+\.\d+\S*/m),
    note: (_command, version) => Number(version.split(".")[0]) >= 10 ? "SDK can run a single file: dotnet run app.cs." : "SDK before 10 needs a project (dotnet new console) to run code.",
  },
  sql: { commands: ["sqlite3"], args: ["--version"], version: matching(/^\d+\.\d+\.\d+/m) },
  kotlin: { commands: ["kotlinc", "kotlin"], args: ["-version"], version: matching(/kotlinc?-jvm \S+|Kotlin version \S+/i) },
};

const PROBE_TIMEOUT_MS = 20_000;
const PROBE_OUTPUT_LIMIT = 8 * 1024;

type ProbeOutcome = { ok: true; output: string } | { ok: false; reason: string };

/** Launch exactly like a test would (no shell), except batch shims. */
function runProbe(file: string, args: readonly string[], signal?: AbortSignal): Promise<ProbeOutcome> {
  return new Promise(resolve => {
    let output = "";
    let settled = false;
    const finish = (outcome: ProbeOutcome) => { if (!settled) { settled = true; clearTimeout(timer); resolve(outcome); } };
    let child: ReturnType<typeof spawn>;
    try {
      child = isBatchFile(file)
        ? spawn(process.env.ComSpec ?? "cmd.exe", ["/d", "/s", "/c", `"${[`"${file}"`, ...args.map(arg => `"${arg}"`)].join(" ")}"`],
          { windowsHide: true, windowsVerbatimArguments: true, env: processEnv(), cwd: os.homedir(), stdio: ["ignore", "pipe", "pipe"] })
        : spawn(file, [...args], { windowsHide: true, shell: false, env: processEnv(), cwd: os.homedir(), stdio: ["ignore", "pipe", "pipe"] });
    } catch (error) { resolve({ ok: false, reason: error instanceof Error ? error.message : String(error) }); return; }
    const timer = setTimeout(() => { child.kill(); finish({ ok: false, reason: "did not answer within 20 seconds" }); }, PROBE_TIMEOUT_MS);
    const collect = (chunk: Buffer) => { if (output.length < PROBE_OUTPUT_LIMIT) output += chunk.toString("utf8"); };
    child.stdout?.on("data", collect);
    child.stderr?.on("data", collect);
    child.on("error", error => finish({ ok: false, reason: error.message }));
    child.on("close", code => {
      // Console programs may answer in the OEM code page; drop what did not decode.
      const detail = firstLine(output)?.replace(/[�?]{3,}/g, "…").slice(0, 160);
      finish(code === 0 ? { ok: true, output } : { ok: false, reason: `exited with code ${code}${detail ? `: ${detail}` : ""}` });
    });
    signal?.addEventListener("abort", () => { child.kill(); finish({ ok: false, reason: "aborted" }); }, { once: true });
  });
}

/** Detect one language: an override is checked alone; otherwise the first
 * working candidate wins and broken ones are reported. */
export async function detectLanguage(language: LanguageId, override: string | undefined, signal?: AbortSignal): Promise<RuntimeStatus> {
  const probe = PROBES[language];
  const status: RuntimeStatus = { language, status: "missing", unusable: [], ...(override ? { override } : {}) };
  for (const command of override ? [override] : probe.commands) {
    if (signal?.aborted) break;
    const file = resolveExecutable(command);
    if (!file) {
      if (override) status.note = `The configured command "${override}" was not found.`;
      continue;
    }
    // Later candidates are still checked so that a broken alias the teacher
    // might reach for by habit (python3 on Windows) is named explicitly.
    const outcome = await runProbe(file, probe.args, signal);
    const version = outcome.ok ? (probe.version ?? firstLine)(outcome.output) : undefined;
    if (!outcome.ok || !version) {
      const reason = isWindowsAppsAlias(file) ? "Microsoft Store placeholder, not a real installation" : outcome.ok ? "unrecognized version output" : outcome.reason;
      status.unusable.push({ command, path: file, reason });
      continue;
    }
    if (status.status === "found") continue;
    const note = probe.note?.(command, version);
    if (note === "UNSUPPORTED") { status.unusable.push({ command, path: file, reason: `${version} cannot run TypeScript` }); continue; }
    Object.assign(status, { status: "found", command, path: file, version, ...(isBatchFile(file) ? { batch: true } : {}), ...(note ? { note } : {}) });
  }
  if (status.status === "found" && probe.companions) {
    const missing = probe.companions.filter(companion => !resolveExecutable(companion));
    if (missing.length) status.note = [status.note, `${missing.join(", ")} not found.`].filter(Boolean).join(" ");
  }
  return status;
}

export async function detectRuntimes(overrides: Partial<Record<LanguageId, string>>, signal?: AbortSignal): Promise<RuntimeReport> {
  clearExecutableCache();
  const languages = await Promise.all(LANGUAGE_IDS.map(language => detectLanguage(language, overrides[language], signal)));
  return { detectedAt: new Date().toISOString(), languages };
}

/** Compare what the agents are told; the timestamp alone is not a change. */
export function sameRuntimes(a: RuntimeReport | undefined, b: RuntimeReport | undefined): boolean {
  return JSON.stringify(a?.languages) === JSON.stringify(b?.languages);
}

/** The environment block for agent instructions. Stable text: no timestamps. */
export function describeRuntimes(report: RuntimeReport | undefined): string {
  if (!report) return "Installed runtimes on this machine are still being detected; prefer widely available tools and expect launch failures to be environment problems, not learner mistakes.";
  const found = report.languages.filter(entry => entry.status === "found");
  const missing = report.languages.filter(entry => entry.status === "missing");
  const lines = found.map(entry => {
    const how = entry.batch ? ` (a ${entry.path?.slice(-4)} script: launch it through a shell, e.g. program "cmd" with args ["/c", "${entry.command}", ...], or call it from an sh/PowerShell test script)` : "";
    return `- ${LANGUAGE_NAMES[entry.language]}: \`${entry.command}\` — ${entry.version}${how}${entry.note ? ` ${entry.note}` : ""}`;
  });
  const unusable = report.languages.flatMap(entry => entry.unusable.map(item => `\`${item.command}\` (${item.reason})`));
  const uniqueUnusable = [...new Set(unusable)];
  return [
    "Runtimes detected on this machine. Use these exact commands as tests.program (or inside a shell test script); never guess another command name:",
    ...(lines.length ? lines : ["- none found"]),
    ...(missing.length ? [`Not installed: ${missing.map(entry => `${LANGUAGE_NAMES[entry.language]}${entry.note ? ` (${entry.note})` : ""}`).join(", ")}.`] : []),
    ...(uniqueUnusable.length ? [`Do not use: ${uniqueUnusable.join("; ")}.`] : []),
  ].join("\n");
}
