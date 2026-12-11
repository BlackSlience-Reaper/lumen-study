import assert from "node:assert/strict";
import { test } from "node:test";
import { createCommandRunner, readCommandInput, type CommandDetails, type CommandPhase } from "../src/commands.ts";

const windows = process.platform === "win32";

function runner(autoApprove = false) {
  const phases: [string, CommandPhase][] = [];
  const activation = new AbortController();
  let reDetected = 0;
  const commands = createCommandRunner({
    autoApprove: () => autoApprove,
    notify: (id, phase) => phases.push([id, phase]),
    afterRun: async () => { reDetected++; return "RUNTIMES-AFTER"; },
    activation: activation.signal,
  });
  return { commands, phases, activation, reDetected: () => reDetected };
}

async function waitFor(check: () => boolean) {
  for (let i = 0; i < 400 && !check(); i++) await new Promise(resolve => setTimeout(resolve, 25));
  assert.ok(check(), "condition reached");
}

const text = (result: { content: { type: string; text?: string }[] }) => result.content.map(block => block.text ?? "").join("\n");

test("input needs a nonblank command and reason", () => {
  assert.deepEqual(readCommandInput({ command: "echo hi", reason: " Check the shell. " }), { command: "echo hi", reason: "Check the shell." });
  for (const bad of [null, {}, { command: " ", reason: "x" }, { command: "x", reason: "" }, { command: "x".repeat(9000), reason: "x" }]) assert.throws(() => readCommandInput(bad));
});

test("a command waits for approval, then runs in the system shell with UTF-8 output and re-detects runtimes", { timeout: 60_000 }, async () => {
  const { commands, phases, reDetected } = runner();
  const running = commands.tool.execute("call-1", { command: windows ? "Write-Output 'hello 中文'" : "printf 'hello 中文\\n'", reason: "Say hello" });
  await waitFor(() => commands.phase("call-1") === "pending");
  assert.equal(commands.decide("call-1", true), "running");
  const result = await running;
  const details = result.details as Extract<CommandDetails, { status: "finished" }>;
  assert.equal(details.status, "finished");
  assert.equal(details.approval, "learner");
  assert.equal(details.run.exitCode, 0);
  assert.match(details.run.stdout, /hello 中文/);
  assert.equal(details.runtimes, "RUNTIMES-AFTER");
  assert.equal(reDetected(), 1);
  assert.match(text(result), /exit code 0/);
  assert.match(text(result), /Runtimes detected again/);
  assert.deepEqual(phases.map(([, phase]) => phase), ["pending", "running", "none"]);
  assert.equal(commands.phase("call-1"), "none");
  assert.throws(() => commands.decide("call-1", true), /no longer waiting/);
});

test("exit codes of native programs and failed shell commands reach the teacher", { timeout: 60_000 }, async () => {
  const { commands } = runner(true);
  for (const [command, code] of windows
    ? [["cmd /c exit 5", 5], ["Get-Item 'C:\\lh-coding-surely-missing-path'", 1], ["exit 3", 3]] as const
    : [["sh -c 'exit 5'", 5], ["ls /lh-coding-surely-missing-path", 2], ["exit 3", 3]] as const) {
    const result = await commands.tool.execute(`exit-${code}`, { command, reason: "Exit code" });
    const details = result.details as Extract<CommandDetails, { status: "finished" }>;
    assert.equal(details.approval, "automatic");
    assert.equal(details.run.exitCode, code, command);
  }
});

test("declining never runs the command; stopping the turn while it waits rejects", { timeout: 30_000 }, async () => {
  const { commands, reDetected } = runner();
  const declined = commands.tool.execute("call-2", { command: "this must never run", reason: "Decline me" });
  await waitFor(() => commands.phase("call-2") === "pending");
  commands.decide("call-2", false);
  const result = await declined;
  assert.equal((result.details as CommandDetails).status, "declined");
  assert.match(text(result), /declined/);
  assert.equal(reDetected(), 0);

  const turn = new AbortController();
  const waiting = commands.tool.execute("call-3", { command: "this must never run", reason: "Abort me" }, turn.signal);
  await waitFor(() => commands.phase("call-3") === "pending");
  turn.abort();
  await assert.rejects(waiting);
  assert.equal(commands.phase("call-3"), "none");
});

test("Stop ends a running command and still reports a result", { timeout: 60_000 }, async () => {
  const { commands } = runner(true);
  const running = commands.tool.execute("call-4", { command: windows ? "Start-Sleep -Seconds 60" : "sleep 60", reason: "Wait" });
  await waitFor(() => commands.phase("call-4") === "running");
  await new Promise(resolve => setTimeout(resolve, 500));
  commands.stop("call-4");
  const details = (await running).details as Extract<CommandDetails, { status: "finished" }>;
  assert.match(details.run.message!, /stopped by the learner/);
  assert.throws(() => commands.stop("call-4"), /not running/);
});
