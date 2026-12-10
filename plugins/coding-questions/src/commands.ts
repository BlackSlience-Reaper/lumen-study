import os from "node:os";
import { encodePowerShell, processEnv, windowsPowerShell } from "./environment.ts";
import { observeProcess } from "./runner.ts";
import type { CodingTestResult } from "./test-result.ts";
import { COMMAND_TOOL } from "./command-name.ts";

export { COMMAND_TOOL };

export const COMMAND_TIMEOUT_MS = 10 * 60_000;
export const COMMAND_MAX_LENGTH = 8000;

/** What a live tool card can ask about one call. */
export type CommandPhase = "pending" | "running" | "none";

/** Saved with the tool result; the card renders from this alone. */
export type CommandDetails =
  | { status: "declined"; command: string; reason: string }
  | { status: "finished"; command: string; reason: string; approval: "learner" | "automatic"; run: CodingTestResult; runtimes?: string };

type Live = { phase: "pending"; decide: (approved: boolean) => void } | { phase: "running"; stop: AbortController };

/** The shell launch for one command string. PowerShell gets the script as
 * -EncodedCommand (no quoting pitfalls), UTF-8 output and an exit code that
 * reflects native programs as well as failed cmdlets. */
export function shellLaunch(command: string): { program: string; args: string[] } {
  if (process.platform === "win32") {
    const script = [
      "$ProgressPreference = 'SilentlyContinue'",
      "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8",
      "$OutputEncoding = [System.Text.Encoding]::UTF8",
      "$global:LASTEXITCODE = $null",
      command,
      "$lhOk = $?",
      "if ($null -ne $LASTEXITCODE -and $LASTEXITCODE -ne 0) { exit $LASTEXITCODE }",
      "if (-not $lhOk) { exit 1 }",
      "exit 0",
    ].join("\n");
    return { program: windowsPowerShell(), args: ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encodePowerShell(script)] };
  }
  return { program: "/bin/sh", args: ["-c", command] };
}

export function readCommandInput(input: unknown): { command: string; reason: string } {
  const value = input as { command?: unknown; reason?: unknown } | null;
  if (!value || typeof value.command !== "string" || !value.command.trim() || typeof value.reason !== "string" || !value.reason.trim()) throw new Error("run_command needs a nonblank command and reason.");
  if (value.command.length > COMMAND_MAX_LENGTH) throw new Error(`run_command commands are limited to ${COMMAND_MAX_LENGTH} characters.`);
  return { command: value.command, reason: value.reason.trim() };
}

function resultText(details: CommandDetails): string {
  if (details.status === "declined") return "The learner declined to run this command. It did not run. Do not run it again unless they ask.";
  const { run } = details;
  const parts = [
    run.message ? `Command did not finish normally: ${run.message}` : `Command finished with exit code ${run.exitCode}.`,
    run.stdout ? `stdout${run.stdoutTruncated ? " (truncated at 64 KiB)" : ""}:\n${run.stdout}` : "stdout: (empty)",
    run.stderr ? `stderr${run.stderrTruncated ? " (truncated at 64 KiB)" : ""}:\n${run.stderr}` : "stderr: (empty)",
  ];
  if (details.runtimes) parts.push(`Runtimes detected again after the command:\n${details.runtimes}`);
  return parts.join("\n\n");
}

/** Approval and execution state for the teacher's run_command calls. */
export function createCommandRunner(options: {
  autoApprove: () => boolean;
  notify: (toolCallId: string, phase: CommandPhase) => void;
  afterRun: () => Promise<string | undefined>;
  activation: AbortSignal;
}) {
  const live = new Map<string, Live>();
  const set = (id: string, state: Live | undefined) => {
    if (state) live.set(id, state); else live.delete(id);
    options.notify(id, state?.phase ?? "none");
  };
  const tool = {
    name: COMMAND_TOOL,
    label: "Run command",
    description: "Run one command string in the learner's system shell (PowerShell on Windows, sh elsewhere), in their home folder, with their permissions; at most 10 minutes. Unless the learner enabled automatic approval, they see the exact command and reason and must approve it first. Use it to install or check a runtime, compiler or package the learner's study needs. Returns the exit code, stdout and stderr, and the runtimes detected afterwards.",
    parameters: {
      type: "object",
      properties: {
        command: { type: "string", pattern: "\\S", maxLength: COMMAND_MAX_LENGTH, description: "The complete command, exactly as the shell should run it. Non-interactive: stdin is closed." },
        reason: { type: "string", pattern: "\\S", description: "One short sentence for the learner: why this command is needed." },
      },
      required: ["command", "reason"],
      additionalProperties: false,
    },
    executionMode: "sequential" as const,
    replay: "never" as const,
    async execute(toolCallId: string, input: unknown, signal?: AbortSignal) {
      const { command, reason } = readCommandInput(input);
      if (live.has(toolCallId)) throw new Error("This command is already in progress.");
      const abort = signal ? AbortSignal.any([signal, options.activation]) : options.activation;
      abort.throwIfAborted();
      let approval: "learner" | "automatic" = "automatic";
      if (!options.autoApprove()) {
        approval = "learner";
        const approved = await new Promise<boolean>((resolve, reject) => {
          const onAbort = () => { if (live.get(toolCallId)?.phase === "pending") set(toolCallId, undefined); reject(abort.reason ?? new DOMException("Aborted", "AbortError")); };
          abort.addEventListener("abort", onAbort, { once: true });
          set(toolCallId, { phase: "pending", decide(value) { abort.removeEventListener("abort", onAbort); resolve(value); } });
        });
        if (!approved) {
          set(toolCallId, undefined);
          const details: CommandDetails = { status: "declined", command, reason };
          return { content: [{ type: "text" as const, text: resultText(details) }], details };
        }
      }
      const stop = new AbortController();
      set(toolCallId, { phase: "running", stop });
      let run: CodingTestResult;
      try {
        run = await observeProcess({
          ...shellLaunch(command), input: "", cwd: os.homedir(), env: processEnv(),
          timeoutMs: COMMAND_TIMEOUT_MS, label: "Command", stop: stop.signal,
        }, abort);
      } finally { set(toolCallId, undefined); }
      const runtimes = await options.afterRun().catch(() => undefined);
      const details: CommandDetails = { status: "finished", command, reason, approval, run, ...(runtimes ? { runtimes } : {}) };
      return { content: [{ type: "text" as const, text: resultText(details) }], details };
    },
  };
  return {
    tool,
    phase(toolCallId: string): CommandPhase { return live.get(toolCallId)?.phase ?? "none"; },
    decide(toolCallId: string, approved: boolean): CommandPhase {
      const state = live.get(toolCallId);
      if (state?.phase !== "pending") throw new Error("This command is no longer waiting for approval.");
      state.decide(approved);
      return approved ? "running" : "none";
    },
    stop(toolCallId: string): void {
      const state = live.get(toolCallId);
      if (state?.phase !== "running") throw new Error("This command is not running.");
      state.stop.abort();
    },
  };
}
