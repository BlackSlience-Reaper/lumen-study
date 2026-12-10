import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { PluginBackendContext } from "lumen-study-plugin-api";
import { buildPracticeInstructions, buildTeacherInstructions, definition, problemDefinition, readTests } from "./contract.ts";
import { createCommandRunner, type CommandPhase } from "./commands.ts";
import { processEnv, refreshProcessEnv } from "./environment.ts";
import { runTests } from "./runner.ts";
import { describeRuntimes, detectRuntimes, readRuntimeReport, sameRuntimes, type RuntimeReport } from "./runtimes.ts";
import { applyChange, DEFAULT_SETTINGS, parseChange, parseSettings, type Settings } from "./settings.ts";
import type { CodingTestResult } from "./test-result.ts";
import { createTrialRunLog, type TrialRunKind } from "./trial-runs.ts";

/** What the settings page and editors read. */
export type BackendState = { settings: Settings; runtimes: RuntimeReport | null; detecting: boolean };

function readJson(file: string): unknown {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

function writeJson(directory: string, file: string, value: unknown): void {
  fs.mkdirSync(directory, { recursive: true });
  const temporary = path.join(directory, `.${path.basename(file)}-${randomUUID()}.tmp`);
  try {
    fs.writeFileSync(temporary, JSON.stringify(value) + "\n", { flag: "wx", mode: 0o600 });
    fs.renameSync(temporary, file);
  } finally { fs.rmSync(temporary, { force: true }); }
}

function readTrialRequest(input: unknown): { kind: TrialRunKind; id: string; code: string; tests: ReturnType<typeof readTests> } {
  const value = input as { kind?: unknown; id?: unknown; code?: unknown; tests?: unknown } | null;
  if (!value || (value.kind !== "question" && value.kind !== "problem") || typeof value.id !== "string" || typeof value.code !== "string") throw new Error("Invalid try run request.");
  return { kind: value.kind, id: value.id, code: value.code, tests: readTests({ tests: value.tests }) };
}

export function activate(ctx: PluginBackendContext): () => void {
  const settingsFile = path.join(ctx.dataDirectory, "settings.json");
  const runtimesFile = path.join(ctx.dataDirectory, "runtimes.json");
  let settings: Settings;
  try {
    const saved = readJson(settingsFile);
    settings = saved === undefined ? { ...DEFAULT_SETTINGS } : parseSettings(saved);
  } catch { settings = { ...DEFAULT_SETTINGS }; } // An unreadable file must not disable the plugin.
  let runtimes: RuntimeReport | undefined;
  try { runtimes = readRuntimeReport(readJson(runtimesFile)); } catch { runtimes = undefined; }
  const trialRuns = createTrialRunLog(ctx.dataDirectory);
  let disposed = false;
  // Ends with the activation or this module's own cleanup, whichever is first.
  const life = new AbortController();
  const signal = AbortSignal.any([ctx.signal, life.signal]);
  const assertActive = () => { if (disposed || signal.aborted) throw new Error("Coding questions is disabled."); };
  const emit = (topic: string, data?: unknown) => { if (!disposed && !signal.aborted) ctx.events.emit(topic, data); };

  // Agent instructions: re-registered only when their text changes, so a
  // settings save that does not affect them keeps prompt caches warm.
  let teacherText = "", practiceText = "";
  let unregisterTeacher: (() => void) | undefined, unregisterPractice: (() => void) | undefined;
  const updateInstructions = () => {
    if (disposed) return;
    const environment = describeRuntimes(runtimes);
    const teacher = buildTeacherInstructions(settings, environment);
    const practice = buildPracticeInstructions(settings, environment);
    if (teacher !== teacherText) {
      unregisterTeacher?.();
      unregisterTeacher = ctx.registerInstructions({ agents: ["teacher"], text: teacher });
      teacherText = teacher;
    }
    if (practice !== practiceText) {
      unregisterPractice?.();
      unregisterPractice = ctx.registerInstructions({ agents: ["practice"], text: practice });
      practiceText = practice;
    }
  };

  // Runtime detection: one pass at a time; a request during a pass queues one more.
  let detecting: Promise<RuntimeReport | undefined> | undefined;
  let again = false;
  const state = (): BackendState => ({ settings: { ...settings }, runtimes: runtimes ?? null, detecting: detecting !== undefined });
  const detect = (): Promise<RuntimeReport | undefined> => {
    if (detecting) { again = true; return detecting; }
    detecting = (async () => {
      try {
        do {
          again = false;
          await refreshProcessEnv();
          if (disposed) return runtimes;
          const report = await detectRuntimes(settings.runtimeOverrides, signal);
          if (disposed || signal.aborted) return runtimes;
          const changed = !sameRuntimes(runtimes, report);
          runtimes = report;
          try { writeJson(ctx.dataDirectory, runtimesFile, report); } catch { /* The cache is only a startup shortcut. */ }
          if (changed) updateInstructions();
        } while (again && !disposed);
        return runtimes;
      } finally {
        detecting = undefined;
        emit("state-changed", state());
      }
    })();
    emit("state-changed", state());
    return detecting;
  };

  const commit = (next: Settings) => {
    if (settings.revision === Number.MAX_SAFE_INTEGER) throw new Error("Settings revision limit reached.");
    const saved = { ...next, revision: settings.revision + 1 };
    writeJson(ctx.dataDirectory, settingsFile, saved);
    settings = saved;
    updateInstructions();
    emit("state-changed", state());
    return state();
  };

  const gradeOptions = () => ({ timeoutMs: settings.testTimeoutSeconds * 1000, env: processEnv() });
  /** A completed run consumes the try runs before it; an aborted one leaves them. */
  const withTrialRuns = async (kind: TrialRunKind, id: string, run: Promise<CodingTestResult>): Promise<CodingTestResult> => {
    const result = await run;
    return { ...result, trialRuns: trialRuns.take(kind, id) };
  };

  updateInstructions();
  const unregisterQuestion = ctx.registerQuestionType({
    ...definition,
    gradeAnswer(context) {
      if (typeof context.answer !== "string") throw new Error("Coding answers must be strings.");
      return withTrialRuns("question", context.questionId, runTests({
        dataDirectory: ctx.dataDirectory,
        questionId: context.questionId,
        answer: context.answer,
        tests: readTests(context.input.payload),
        signal: context.signal,
        ...gradeOptions(),
      }));
    },
  });
  const unregisterProblem = ctx.registerProblemType({
    ...problemDefinition,
    processSubmission(context) {
      if (typeof context.submission !== "string") throw new Error("Coding submissions must be strings.");
      return withTrialRuns("problem", context.problemId, runTests({
        dataDirectory: ctx.dataDirectory,
        questionId: context.problemId,
        answer: context.submission,
        tests: readTests(context.input.payload),
        signal: context.signal,
        ...gradeOptions(),
      }));
    },
  });

  const commands = createCommandRunner({
    autoApprove: () => settings.commandAutoApprove,
    notify: (toolCallId: string, phase: CommandPhase) => emit("command-changed", { toolCallId, phase }),
    afterRun: async () => { await detect(); return describeRuntimes(runtimes); },
    activation: signal,
  });
  const unregisterTools = ctx.registerTools({ agents: ["teacher"], create: () => [commands.tool as never] });

  const busyTrials = new Set<string>();
  const handlers = [
    ctx.handle("get-state", () => { assertActive(); return state(); }),
    ctx.handle("set-setting", input => {
      assertActive();
      const change = parseChange(input);
      const next = applyChange(settings, change);
      if (next === settings) return state();
      const result = commit(next);
      if ("runtimeOverride" in change) void detect();
      return result;
    }),
    ctx.handle("redetect", async () => { assertActive(); await detect(); return state(); }),
    ctx.handle("trial-run", async input => {
      assertActive();
      if (!settings.trialRun) throw new Error("Try run is turned off in the Coding questions settings.");
      const request = readTrialRequest(input);
      const key = `${request.kind}:${request.id}`;
      if (busyTrials.has(key)) throw new Error("A try run is already in progress.");
      busyTrials.add(key);
      try {
        const result = await runTests({
          dataDirectory: ctx.dataDirectory, questionId: request.id, answer: request.code, tests: request.tests,
          signal, ...gradeOptions(),
        });
        const runs = trialRuns.record(request.kind, request.id, result.status);
        return { result, count: runs.length };
      } finally { busyTrials.delete(key); }
    }),
    ctx.handle("command-phase", input => {
      assertActive();
      const id = (input as { toolCallId?: unknown } | null)?.toolCallId;
      if (typeof id !== "string") throw new Error("Invalid command id.");
      return { phase: commands.phase(id) };
    }),
    ctx.handle("command-decide", input => {
      assertActive();
      const value = input as { toolCallId?: unknown; approve?: unknown } | null;
      if (!value || typeof value.toolCallId !== "string" || typeof value.approve !== "boolean") throw new Error("Invalid command decision.");
      return { phase: commands.decide(value.toolCallId, value.approve) };
    }),
    ctx.handle("command-stop", input => {
      assertActive();
      const id = (input as { toolCallId?: unknown } | null)?.toolCallId;
      if (typeof id !== "string") throw new Error("Invalid command id.");
      commands.stop(id);
      return { ok: true };
    }),
  ];

  // Cached results serve the first turns; a fresh pass replaces them quietly.
  void detect().catch(() => {});

  return () => {
    if (disposed) return;
    disposed = true;
    life.abort();
    for (const unregister of handlers) unregister();
    unregisterTools();
    unregisterTeacher?.();
    unregisterPractice?.();
    unregisterProblem();
    unregisterQuestion();
  };
}
