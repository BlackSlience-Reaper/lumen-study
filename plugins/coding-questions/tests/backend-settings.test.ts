import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { JsonValue, PluginProblemProcessingContext, PluginQuestionGradingContext } from "lumen-study-plugin-api";
import { activate, type BackendState } from "../src/backend.ts";
import type { CodingPayload, CodingQuestionPayload } from "../src/contract.ts";
import { DEFAULT_SETTINGS } from "../src/settings.ts";
import { readTestResult } from "../src/test-result.ts";
import { fakeContext } from "./fake-context.ts";

const tests = {
  program: process.execPath, args: ["-"],
  code: "const fs=require('node:fs'),vm=require('node:vm'),scope={};vm.runInNewContext(fs.readFileSync('answer.txt','utf8'),scope);if(scope.square(3)!==9){console.error('Expected 9');process.exitCode=1;}else console.log('ok');",
};
const wrong = "function square(x) { return x; }";
const right = "function square(x) { return x * x; }";

async function setup(t: import("node:test").TestContext, saved?: unknown) {
  const dataDirectory = await mkdtemp(path.join(os.tmpdir(), "coding-settings-test-"));
  if (saved !== undefined) await writeFile(path.join(dataDirectory, "settings.json"), typeof saved === "string" ? saved : JSON.stringify(saved));
  const fake = fakeContext(dataDirectory);
  const cleanup = activate(fake.ctx);
  t.after(async () => { cleanup(); await rm(dataDirectory, { recursive: true, force: true }); });
  return { fake, dataDirectory };
}

test("settings persist, update the agents' instructions only when their text changes, and notify windows", { timeout: 60_000 }, async (t) => {
  const { fake, dataDirectory } = await setup(t);
  await fake.call("redetect"); // Settle the startup detection pass first.
  const before = fake.instructionRegistrations;
  let state = await fake.call<BackendState>("set-setting", { fontSize: 17 });
  assert.equal(state.settings.fontSize, 17);
  assert.equal(state.settings.revision, 1);
  assert.equal(fake.instructionRegistrations, before, "editor-only settings keep the prompt (and its cache) as it was");
  assert.equal(JSON.parse(await readFile(path.join(dataDirectory, "settings.json"), "utf8")).fontSize, 17);
  assert.ok(fake.events.some(event => event.topic === "state-changed" && (event.data as BackendState).settings.fontSize === 17));

  state = await fake.call<BackendState>("set-setting", { frequency: "many" });
  assert.equal(fake.instructionRegistrations, before + 1, "only the teacher's text changed");
  assert.match(fake.instructionsFor("teacher")[0]!, /prefer coding_question/);
  state = await fake.call<BackendState>("set-setting", { testTimeoutSeconds: 90 });
  assert.match(fake.instructionsFor("teacher")[0]!, /90-second limit/);
  assert.match(fake.instructionsFor("practice")[0]!, /90-second limit/);
  assert.equal(fake.instructionsFor("teacher").length, 1);
  assert.equal(fake.instructionsFor("practice").length, 1);
  // The detected environment reaches both agents.
  assert.match(fake.instructionsFor("teacher")[0]!, /Runtimes detected on this machine/);
  assert.match(fake.instructionsFor("practice")[0]!, /JavaScript: `node`/);

  const same = await fake.call<BackendState>("set-setting", { testTimeoutSeconds: 90 });
  assert.equal(same.settings.revision, state.settings.revision, "an unchanged value is not saved again");
  await assert.rejects(fake.call("set-setting", { testTimeoutSeconds: 500 }));
  await assert.rejects(fake.call("set-setting", { fontSize: 12, examples: false }));
});

test("an unreadable settings file falls back to defaults instead of disabling the plugin", async (t) => {
  const { fake } = await setup(t, "{not json");
  const state = await fake.call<BackendState>("get-state");
  assert.deepEqual(state.settings, { ...DEFAULT_SETTINGS, runtimeOverrides: {} });
});

test("try runs are recorded per question and handed to the teacher with the submission, then cleared", { timeout: 60_000 }, async (t) => {
  const { fake } = await setup(t);
  const tryRun = (code: string, id = "q-1", kind = "question") => fake.call<{ result: { status: string }; count: number }>("trial-run", { kind, id, code, tests });
  const first = await tryRun(wrong);
  assert.equal(first.result.status, "failed");
  assert.equal(first.count, 1);
  const second = await tryRun(right);
  assert.equal(second.result.status, "passed");
  assert.equal(second.count, 2);
  await tryRun(right, "q-other");

  const grade = fake.question.gradeAnswer! as (context: PluginQuestionGradingContext<CodingQuestionPayload, string>) => Promise<JsonValue>;
  const context: PluginQuestionGradingContext<CodingQuestionPayload, string> = {
    chatId: "fixture", questionId: "q-1", variant: "teach", contractVersion: 1, signal: new AbortController().signal, answer: right,
    input: { type: "predict", nodeId: "n", question: "Implement square", payload: { language: "JavaScript", tests, modelSolution: "```js\n```" } },
  };
  const graded = readTestResult(await grade(context));
  assert.equal(graded?.status, "passed");
  assert.deepEqual(graded?.trialRuns, ["failed", "passed"]);
  assert.deepEqual(readTestResult(await grade(context))?.trialRuns, [], "a later grading does not see consumed try runs");

  // Practice: each submission sees only the try runs since the previous one.
  const process = fake.problem.processSubmission! as (context: PluginProblemProcessingContext<CodingPayload, string>) => Promise<JsonValue>;
  const problem: PluginProblemProcessingContext<CodingPayload, string> = {
    chatId: "fixture", problemId: "p-1", contractVersion: 1, signal: new AbortController().signal, submission: wrong, thinking: "",
    input: { statement: "Implement square", mode: "composition", modelSolution: "```js\n```", payload: { language: "JavaScript", tests } },
  };
  await tryRun(wrong, "p-1", "problem");
  assert.deepEqual(readTestResult(await process(problem))?.trialRuns, ["failed"]);
  await tryRun(right, "p-1", "problem");
  await tryRun(right, "p-1", "problem");
  assert.deepEqual(readTestResult(await process({ ...problem, submission: right }))?.trialRuns, ["passed", "passed"]);

  await assert.rejects(fake.call("trial-run", { kind: "question", id: "../escape", code: right, tests }), /safe path segment/);
  await assert.rejects(fake.call("trial-run", { kind: "other", id: "q", code: right, tests }), /Invalid try run/);
  await fake.call("set-setting", { trialRun: false });
  await assert.rejects(tryRun(right), /turned off/);
});

test("the test time limit setting applies to graded runs", { timeout: 60_000 }, async (t) => {
  const { fake } = await setup(t);
  await fake.call("set-setting", { testTimeoutSeconds: 10 });
  const grade = fake.question.gradeAnswer! as (context: PluginQuestionGradingContext<CodingQuestionPayload, string>) => Promise<JsonValue>;
  const started = Date.now();
  const result = readTestResult(await grade({
    chatId: "fixture", questionId: "q-slow", variant: "teach", contractVersion: 1, signal: new AbortController().signal, answer: right,
    input: { type: "predict", nodeId: "n", question: "Loop", payload: { language: "JavaScript", tests: { ...tests, code: "setInterval(()=>{},1000);" }, modelSolution: "```js\n```" } },
  }));
  assert.equal(result?.status, "error");
  assert.match(result!.message!, /10 second timeout/);
  assert.ok(Date.now() - started < 25_000);
});

test("a runtime override is saved and checked by a new detection pass", { timeout: 60_000 }, async (t) => {
  const { fake } = await setup(t);
  await fake.call("redetect");
  await fake.call("set-setting", { runtimeOverride: { language: "sql", command: "lh-coding-surely-missing-command" } });
  const state = await fake.call<BackendState>("redetect");
  assert.equal(state.settings.runtimeOverrides.sql, "lh-coding-surely-missing-command");
  const sql = state.runtimes!.languages.find(entry => entry.language === "sql")!;
  assert.equal(sql.status, "missing");
  assert.equal(sql.override, "lh-coding-surely-missing-command");
  const javascript = state.runtimes!.languages.find(entry => entry.language === "javascript")!;
  assert.equal(javascript.status, "found", "this test process's own node is on PATH");
});
