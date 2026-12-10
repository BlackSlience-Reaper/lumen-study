import { LANGUAGE_IDS, type LanguageId } from "./settings.ts";

/** What one language's runtime looks like on this machine. */
export type RuntimeStatus = {
  language: LanguageId;
  status: "found" | "missing";
  /** The program name or path to use as tests.program. */
  command?: string;
  path?: string;
  version?: string;
  /** A Windows .cmd/.bat shim: needs a shell (cmd /c or an sh/PowerShell script). */
  batch?: boolean;
  /** The learner's configured command, when one is set. */
  override?: string;
  note?: string;
  /** Commands that exist but do not work (e.g. the Store python3 alias). */
  unusable: { command: string; path: string; reason: string }[];
};

export type RuntimeReport = { detectedAt: string; languages: RuntimeStatus[] };

/** Defensive reading of the cached runtimes.json. */
export function readRuntimeReport(value: unknown): RuntimeReport | undefined {
  if (value === null || typeof value !== "object") return undefined;
  const report = value as Partial<RuntimeReport>;
  if (typeof report.detectedAt !== "string" || !Array.isArray(report.languages)) return undefined;
  const languages = report.languages.filter((entry): entry is RuntimeStatus =>
    entry !== null && typeof entry === "object" && (LANGUAGE_IDS as readonly unknown[]).includes(entry.language) &&
    (entry.status === "found" || entry.status === "missing") && Array.isArray(entry.unusable));
  return { detectedAt: report.detectedAt, languages };
}

