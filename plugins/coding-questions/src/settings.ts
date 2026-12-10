/** The plugin's own settings record (settings.json in the plugin data folder). */

export const LANGUAGE_IDS = ["python", "javascript", "typescript", "c", "cpp", "java", "go", "rust", "shell", "csharp", "sql", "kotlin"] as const;
export type LanguageId = typeof LANGUAGE_IDS[number];

export const LANGUAGE_NAMES: Record<LanguageId, string> = {
  python: "Python", javascript: "JavaScript", typescript: "TypeScript", c: "C", cpp: "C++", java: "Java",
  go: "Go", rust: "Rust", shell: "Shell", csharp: "C#", sql: "SQL", kotlin: "Kotlin",
};

export const FREQUENCIES = ["off", "few", "medium", "many"] as const;
export type Frequency = typeof FREQUENCIES[number];
export const STARTER_LEVELS = ["auto", "blank", "signature", "key-lines", "fix-bug"] as const;
export type StarterLevel = typeof STARTER_LEVELS[number];
export const INDENT_WIDTHS = [2, 4, 8] as const;

export const FONT_SIZE_MIN = 11, FONT_SIZE_MAX = 20;
export const TIMEOUT_MIN = 10, TIMEOUT_MAX = 120;
/** Overrides are commands or executable paths, never scripts. */
export const OVERRIDE_MAX_LENGTH = 1024;

export type Settings = {
  revision: number;
  /** Per-language command or executable path; absent = use detection. */
  runtimeOverrides: Partial<Record<LanguageId, string>>;
  defaultLanguage: "auto" | LanguageId;
  frequency: Frequency;
  starter: StarterLevel;
  examples: boolean;
  indentWidth: typeof INDENT_WIDTHS[number];
  indentWithTabs: boolean;
  fontSize: number;
  syntaxHints: boolean;
  closeBrackets: boolean;
  testTimeoutSeconds: number;
  expandOutputOnFailure: boolean;
  trialRun: boolean;
  commandAutoApprove: boolean;
};

/** Defaults equal the behavior before settings existed, except the two
 * owner-approved changes: failed output opens and Try run is available. */
export const DEFAULT_SETTINGS: Settings = Object.freeze({
  revision: 0,
  runtimeOverrides: Object.freeze({}),
  defaultLanguage: "auto",
  frequency: "medium",
  starter: "auto",
  examples: true,
  indentWidth: 4,
  indentWithTabs: false,
  fontSize: 14,
  syntaxHints: true,
  closeBrackets: false,
  testTimeoutSeconds: 30,
  expandOutputOnFailure: true,
  trialRun: true,
  commandAutoApprove: false,
}) as Settings;

export type SettingsChange = Partial<Omit<Settings, "revision" | "runtimeOverrides">> | { runtimeOverride: { language: LanguageId; command: string } };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function isLanguageId(value: unknown): value is LanguageId {
  return typeof value === "string" && (LANGUAGE_IDS as readonly string[]).includes(value);
}

const integerIn = (value: unknown, min: number, max: number) => typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;

/** One validated value per key; throws on anything else. */
function readField<K extends keyof Settings>(key: K, value: unknown): Settings[K] {
  const fail = (): never => { throw new Error(`Invalid Coding questions setting: ${String(key)}`); };
  switch (key) {
    case "defaultLanguage": if (value === "auto" || isLanguageId(value)) return value as Settings[K]; return fail();
    case "frequency": if ((FREQUENCIES as readonly unknown[]).includes(value)) return value as Settings[K]; return fail();
    case "starter": if ((STARTER_LEVELS as readonly unknown[]).includes(value)) return value as Settings[K]; return fail();
    case "indentWidth": if ((INDENT_WIDTHS as readonly unknown[]).includes(value)) return value as Settings[K]; return fail();
    case "fontSize": if (integerIn(value, FONT_SIZE_MIN, FONT_SIZE_MAX)) return value as Settings[K]; return fail();
    case "testTimeoutSeconds": if (integerIn(value, TIMEOUT_MIN, TIMEOUT_MAX)) return value as Settings[K]; return fail();
    case "examples": case "indentWithTabs": case "syntaxHints": case "closeBrackets":
    case "expandOutputOnFailure": case "trialRun": case "commandAutoApprove":
      if (typeof value === "boolean") return value as Settings[K]; return fail();
    default: return fail();
  }
}

const SIMPLE_KEYS = Object.keys(DEFAULT_SETTINGS).filter(key => key !== "revision" && key !== "runtimeOverrides") as (keyof Settings)[];

/** Lenient for missing keys (older files take defaults), strict for present ones. */
export function parseSettings(value: unknown): Settings {
  if (!isRecord(value)) throw new Error("Invalid Coding questions settings.");
  if (!integerIn(value.revision, 0, Number.MAX_SAFE_INTEGER)) throw new Error("Invalid Coding questions settings revision.");
  const settings = { ...DEFAULT_SETTINGS, revision: value.revision as number, runtimeOverrides: {} } as Settings;
  for (const key of SIMPLE_KEYS) {
    if (value[key] !== undefined) (settings as Record<string, unknown>)[key] = readField(key, value[key]);
  }
  if (value.runtimeOverrides !== undefined) {
    if (!isRecord(value.runtimeOverrides)) throw new Error("Invalid Coding questions runtime overrides.");
    for (const [language, command] of Object.entries(value.runtimeOverrides)) {
      if (!isLanguageId(language)) continue; // A language a later version added.
      settings.runtimeOverrides[language] = readOverride(command);
    }
  }
  return settings;
}

function readOverride(value: unknown): string {
  if (typeof value !== "string" || !value.trim() || value.length > OVERRIDE_MAX_LENGTH || /[\0\r\n]/.test(value)) throw new Error("Invalid runtime command.");
  return value.trim();
}

/** A frontend change request: exactly one setting, or one runtime override ("" clears it). */
export function parseChange(input: unknown): SettingsChange {
  if (!isRecord(input)) throw new Error("Invalid Coding questions settings change.");
  const keys = Object.keys(input);
  if (keys.length !== 1) throw new Error("Change exactly one Coding questions setting at a time.");
  const key = keys[0]!;
  if (key === "runtimeOverride") {
    const change = input.runtimeOverride;
    if (!isRecord(change) || !isLanguageId(change.language) || typeof change.command !== "string") throw new Error("Invalid runtime override.");
    const command = change.command.trim() === "" ? "" : readOverride(change.command);
    return { runtimeOverride: { language: change.language, command } };
  }
  if (!(SIMPLE_KEYS as string[]).includes(key)) throw new Error(`Unknown Coding questions setting: ${key}`);
  return { [key]: readField(key as keyof Settings, input[key]) } as SettingsChange;
}

/** Apply a parsed change; returns the same object when nothing changes. */
export function applyChange(settings: Settings, change: SettingsChange): Settings {
  if ("runtimeOverride" in change) {
    const { language, command } = change.runtimeOverride;
    if ((settings.runtimeOverrides[language] ?? "") === command) return settings;
    const runtimeOverrides = { ...settings.runtimeOverrides };
    if (command) runtimeOverrides[language] = command;
    else delete runtimeOverrides[language];
    return { ...settings, runtimeOverrides };
  }
  const [key, value] = Object.entries(change)[0] as [keyof Settings, unknown];
  if (settings[key] === value) return settings;
  return { ...settings, [key]: value };
}
