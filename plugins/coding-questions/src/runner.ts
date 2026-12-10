import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { CodingTestResult, CodingTests } from "./test-result.ts";

export const DEFAULT_TIMEOUT_MS = 30_000;
const OUTPUT_LIMIT = 64 * 1024;

function checkAbort(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("Test run aborted", "AbortError");
}

function capture() {
  const bytes = Buffer.alloc(OUTPUT_LIMIT);
  let length = 0;
  let truncated = false;
  return {
    append(chunk: Buffer) {
      const remaining = OUTPUT_LIMIT - length;
      const count = Math.min(remaining, chunk.length);
      chunk.copy(bytes, length, 0, count);
      length += count;
      if (chunk.length > remaining) truncated = true;
    },
    text() {
      let end = length;
      if (truncated && end > 0) {
        // A byte cap can split a valid UTF-8 character. Do not turn its
        // incomplete prefix into a replacement character (which adds bytes).
        let start = end - 1;
        while (start > 0 && (bytes[start]! & 0xc0) === 0x80) start--;
        const lead = bytes[start]!;
        const width = lead >= 0xf0 && lead <= 0xf4 ? 4
          : lead >= 0xe0 && lead <= 0xef ? 3
          : lead >= 0xc2 && lead <= 0xdf ? 2 : 1;
        if (end - start < width) end = start;
      }
      return bytes.subarray(0, end).toString("utf8");
    },
    truncated: () => truncated,
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** One process launch: literal program/argv, optional stdin text. */
export type ProcessSpec = {
  program: string;
  args: string[];
  input: string;
  cwd: string;
  /** Environment for the child; defaults to the app's own. */
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  /** Names the process in messages ("Test process", "Command"). */
  label?: string;
  /** Windows only: pass args unquoted (cmd.exe /s /c "..."). */
  windowsVerbatimArguments?: boolean;
  /** Stops the process and still resolves (unlike signal, which rejects). */
  stop?: AbortSignal;
};

/** Run one process to completion and observe it; never interprets its language. */
export async function observeProcess(spec: ProcessSpec, signal?: AbortSignal): Promise<CodingTestResult> {
  const { cwd } = spec;
  const timeoutMs = spec.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const label = spec.label ?? "Test process";
  checkAbort(signal);
  const stdout = capture();
  const stderr = capture();
  const result = (status: CodingTestResult["status"], exitCode: number | null, message?: string): CodingTestResult => ({
    status, exitCode, stdout: stdout.text(), stderr: stderr.text(),
    stdoutTruncated: stdout.truncated(), stderrTruncated: stderr.truncated(),
    ...(message === undefined ? {} : { message }),
  });

  let child;
  try {
    child = spawn(spec.program, spec.args, {
      cwd,
      shell: false,
      windowsHide: true,
      ...(spec.env ? { env: spec.env } : {}),
      ...(spec.windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}),
      // A separate POSIX process group lets us kill descendants even when the
      // driver exits first and its descendants still hold our output pipes.
      detached: process.platform !== "win32",
      stdio: ["pipe", "pipe", "pipe"],
    });
  } catch (error) {
    checkAbort(signal);
    return result("error", null, `Could not launch ${label.toLowerCase()}: ${errorMessage(error)}`);
  }

  return new Promise<CodingTestResult>((resolve, reject) => {
    let timedOut = false;
    let stopped = false;
    let launchError: Error | undefined;
    let rootExited = false;
    let pipesClosed = false;
    let finishing = false;
    let exitCode: number | null = null;
    let exitSignal: NodeJS.Signals | null = null;
    let termination: Promise<void> | undefined;
    const terminate = (): Promise<void> => {
      if (termination) return termination;
      if (child.pid === undefined) return Promise.resolve();
      if (process.platform !== "win32") {
        try { process.kill(-child.pid, "SIGKILL"); }
        catch { /* The group may already be gone or have escaped. */ }
        if (!rootExited) child.kill("SIGKILL");
        termination = Promise.resolve();
      } else {
        // Best effort on Windows: taskkill cannot recover a process tree after
        // its root has already exited. POSIX group cleanup is stronger.
        termination = new Promise<void>((done) => {
          const killer = spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true, shell: false });
          killer.on("error", () => { child.kill("SIGKILL"); });
          killer.on("close", () => { child.kill("SIGKILL"); done(); });
        });
      }
      return termination;
    };
    const finalize = () => {
      // On deadline/cancellation, pipe EOF is not an authority to wait on:
      // an escaped descendant can retain inherited descriptors indefinitely.
      if (finishing || !rootExited || (!pipesClosed && !timedOut && !stopped && !signal?.aborted)) return;
      finishing = true;
      clearTimeout(timer);
      void (async () => {
        try {
          await terminate();
          checkAbort(signal);
          if (timedOut) resolve(result("error", exitCode, `${label} exceeded the ${Math.round(timeoutMs / 1000)} second timeout`));
          else if (stopped) resolve(result("error", exitCode, `${label} was stopped by the learner`));
          else if (launchError) resolve(result("error", null, `Could not launch ${label.toLowerCase()}: ${launchError.message}`));
          else if (exitSignal !== null) resolve(result("error", exitCode, `${label} terminated by signal ${exitSignal}`));
          else if (exitCode === null) resolve(result("error", null, `${label} exited without an exit code`));
          else resolve(result(exitCode === 0 ? "passed" : "failed", exitCode));
        } catch (error) { reject(error); }
        finally {
          signal?.removeEventListener("abort", onAbort);
          spec.stop?.removeEventListener("abort", onStop);
        }
      })();
    };
    const stop = () => {
      void terminate();
      // We can only kill our group/tree best-effort, not processes that create
      // another session. Release our handles even if those processes survive.
      child.stdin.destroy();
      child.stdout.destroy();
      child.stderr.destroy();
      finalize();
    };
    const onAbort = () => { stop(); };
    const onStop = () => { if (!finishing) { stopped = true; stop(); } };
    const timer = setTimeout(() => { timedOut = true; stop(); }, timeoutMs);
    signal?.addEventListener("abort", onAbort, { once: true });
    spec.stop?.addEventListener("abort", onStop, { once: true });
    child.stdout.on("data", (chunk: Buffer) => { stdout.append(chunk); });
    child.stderr.on("data", (chunk: Buffer) => { stderr.append(chunk); });
    // A driver is allowed to stop reading stdin (and still return a valid exit
    // status). In particular, EPIPE must not become an unhandled stream error.
    child.stdin.on("error", () => {});
    child.on("error", (error) => {
      launchError = error;
      if (child.pid === undefined) rootExited = true;
      void terminate();
      finalize();
    });
    child.on("exit", (code, observedSignal) => {
      rootExited = true;
      exitCode = code;
      exitSignal = observedSignal;
      void terminate();
      finalize();
    });
    child.on("close", (code, observedSignal) => {
      if (!rootExited) {
        rootExited = true;
        exitCode = code;
        exitSignal = observedSignal;
      }
      pipesClosed = true;
      finalize();
    });
    child.stdin.end(spec.input, "utf8");
    // Account for a signal that became aborted before listener registration.
    if (signal?.aborted) onAbort();
    else if (spec.stop?.aborted) onStop();
  });
}

/** Run the teacher's process recipe verbatim, without interpreting its language. */
export async function runTests({ dataDirectory, questionId, answer, tests, signal, timeoutMs, env }: {
  dataDirectory: string;
  questionId: string;
  answer: string;
  tests: CodingTests;
  signal?: AbortSignal;
  timeoutMs?: number;
  env?: NodeJS.ProcessEnv;
}): Promise<CodingTestResult> {
  checkAbort(signal);
  if (!questionId || questionId === "." || questionId === ".." || /[/\\\0]/u.test(questionId) || path.isAbsolute(questionId)) {
    throw new Error("questionId must be a single safe path segment");
  }
  const runsDirectory = path.resolve(dataDirectory, "test-runs");
  const questionDirectory = path.resolve(runsDirectory, questionId);
  if (path.dirname(questionDirectory) !== runsDirectory) {
    throw new Error("questionId must be a single safe path segment");
  }
  let workspace: string | undefined;
  try {
    await mkdir(questionDirectory, { recursive: true });
    checkAbort(signal);
    workspace = await mkdtemp(path.join(questionDirectory, "attempt-"));
    checkAbort(signal);
    await writeFile(path.join(workspace, "answer.txt"), answer, "utf8");
    checkAbort(signal);
    return await observeProcess({
      program: tests.program, args: tests.args, input: tests.code, cwd: workspace,
      ...(timeoutMs === undefined ? {} : { timeoutMs }), ...(env ? { env } : {}),
    }, signal);
  } finally {
    try {
      if (workspace !== undefined) await rm(workspace, { recursive: true, force: true });
    } finally { checkAbort(signal); }
  }
}
