import assert from "node:assert/strict";
import { test } from "node:test";
import { buildPracticeInstructions, buildTeacherInstructions } from "../src/contract.ts";
import { applyChange, DEFAULT_SETTINGS, parseChange, parseSettings, type Settings } from "../src/settings.ts";
import { readTestResult } from "../src/test-result.ts";

test("defaults keep earlier behavior except the two approved changes", () => {
  assert.equal(DEFAULT_SETTINGS.frequency, "medium");
  assert.equal(DEFAULT_SETTINGS.starter, "auto");
  assert.equal(DEFAULT_SETTINGS.defaultLanguage, "auto");
  assert.equal(DEFAULT_SETTINGS.indentWidth, 4);
  assert.equal(DEFAULT_SETTINGS.indentWithTabs, false);
  assert.equal(DEFAULT_SETTINGS.fontSize, 14);
  assert.equal(DEFAULT_SETTINGS.syntaxHints, true);
  assert.equal(DEFAULT_SETTINGS.closeBrackets, false);
  assert.equal(DEFAULT_SETTINGS.testTimeoutSeconds, 30);
  assert.equal(DEFAULT_SETTINGS.commandAutoApprove, false);
  assert.equal(DEFAULT_SETTINGS.examples, true);
  assert.equal(DEFAULT_SETTINGS.expandOutputOnFailure, true);
  assert.equal(DEFAULT_SETTINGS.trialRun, true);
});

test("saved settings: missing keys take defaults, bad values reject, unknown languages are ignored", () => {
  assert.deepEqual(parseSettings({ revision: 3 }), { ...DEFAULT_SETTINGS, revision: 3, runtimeOverrides: {} });
  const parsed = parseSettings({ revision: 1, fontSize: 18, frequency: "many", runtimeOverrides: { python: "  C:\\Python314\\python.exe ", cobol: "cobc" } });
  assert.equal(parsed.fontSize, 18);
  assert.equal(parsed.frequency, "many");
  assert.deepEqual(parsed.runtimeOverrides, { python: "C:\\Python314\\python.exe" });
  for (const bad of [null, [], { revision: -1 }, { revision: 1, fontSize: 30 }, { revision: 1, frequency: "always" }, { revision: 1, testTimeoutSeconds: 9 },
    { revision: 1, testTimeoutSeconds: 12.5 }, { revision: 1, indentWidth: 3 }, { revision: 1, examples: "yes" }, { revision: 1, runtimeOverrides: { python: "a\nb" } }, { revision: 1, runtimeOverrides: [] }]) {
    assert.throws(() => parseSettings(bad));
  }
});

test("a change names exactly one setting; an empty override clears it", () => {
  assert.deepEqual(parseChange({ starter: "fix-bug" }), { starter: "fix-bug" });
  assert.deepEqual(parseChange({ runtimeOverride: { language: "java", command: " javac " } }), { runtimeOverride: { language: "java", command: "javac" } });
  for (const bad of [{}, { starter: "fix-bug", examples: false }, { revision: 9 }, { runtimeOverrides: {} }, { runtimeOverride: { language: "cobol", command: "x" } }, { trialRun: 1 }, null]) {
    assert.throws(() => parseChange(bad));
  }
  const withOverride = applyChange(DEFAULT_SETTINGS, parseChange({ runtimeOverride: { language: "python", command: "py" } }));
  assert.deepEqual(withOverride.runtimeOverrides, { python: "py" });
  const cleared = applyChange(withOverride, parseChange({ runtimeOverride: { language: "python", command: "  " } }));
  assert.deepEqual(cleared.runtimeOverrides, {});
  assert.equal(applyChange(DEFAULT_SETTINGS, { fontSize: 14 }), DEFAULT_SETTINGS, "an unchanged value is not a change");
});

const with_ = (change: Partial<Settings>) => ({ ...DEFAULT_SETTINGS, ...change });

test("teacher instructions follow frequency, starter code, examples, language, time limit, try runs and approval", () => {
  const off = buildTeacherInstructions(with_({ frequency: "off" }), "RUNTIMES");
  assert.match(off, /do not use coding_question/);
  assert.match(off, /run_command/);
  assert.doesNotMatch(off, /answer\.txt/);
  assert.match(buildTeacherInstructions(with_({ frequency: "few" }), ""), /sparingly/);
  assert.match(buildTeacherInstructions(with_({ frequency: "many" }), ""), /prefer coding_question over other question types/);
  assert.match(buildTeacherInstructions(DEFAULT_SETTINGS, ""), /you may use coding_question/);

  assert.match(buildTeacherInstructions(with_({ starter: "blank" }), ""), /from scratch \(omit starterCode\)/);
  assert.match(buildTeacherInstructions(with_({ starter: "signature" }), ""), /only the function\/class signatures/);
  assert.match(buildTeacherInstructions(with_({ starter: "key-lines" }), ""), /TODO/);
  assert.match(buildTeacherInstructions(with_({ starter: "fix-bug" }), ""), /fix-the-bug.*must fail on the starter code/s);
  assert.match(buildTeacherInstructions(DEFAULT_SETTINGS, ""), /1-2 worked examples/);
  assert.match(buildTeacherInstructions(with_({ examples: false }), ""), /give no worked examples/);
  assert.match(buildTeacherInstructions(with_({ defaultLanguage: "cpp" }), ""), /use C\+\+\. When the topic is a specific language, use that language/);
  assert.match(buildTeacherInstructions(with_({ testTimeoutSeconds: 75 }), ""), /75-second limit/);
  assert.match(buildTeacherInstructions(DEFAULT_SETTINGS, ""), /Try run.*trialRuns/s);
  assert.match(buildTeacherInstructions(with_({ trialRun: false }), ""), /Try run is turned off/);
  assert.match(buildTeacherInstructions(DEFAULT_SETTINGS, ""), /must approve it before it runs/);
  assert.match(buildTeacherInstructions(with_({ commandAutoApprove: true }), ""), /without approval/);
  assert.match(buildTeacherInstructions(DEFAULT_SETTINGS, "RUNTIMES-BLOCK"), /RUNTIMES-BLOCK/);
  assert.match(buildTeacherInstructions(DEFAULT_SETTINGS, ""), /still pose it, but tell the learner first that the runtime is missing/);
  assert.match(buildTeacherInstructions(DEFAULT_SETTINGS, ""), /tests must never install/);
});

test("practice instructions share the authoring preferences but never offer run_command or the teacher frequency", () => {
  const practice = buildPracticeInstructions(with_({ frequency: "off", starter: "fix-bug", testTimeoutSeconds: 45 }), "RUNTIMES-BLOCK");
  assert.match(practice, /use coding_problem/);
  assert.match(practice, /fix-the-bug/);
  assert.match(practice, /45-second limit/);
  assert.match(practice, /since the previous submission/);
  assert.match(practice, /RUNTIMES-BLOCK/);
  assert.doesNotMatch(practice, /run_command/);
  assert.doesNotMatch(practice, /do not use coding_question/);
});

test("saved results may carry the try-run list; malformed lists are rejected", () => {
  const passed = { status: "passed", exitCode: 0, stdout: "", stderr: "", stdoutTruncated: false, stderrTruncated: false };
  assert.ok(readTestResult(passed), "older records without trialRuns stay readable");
  assert.deepEqual(readTestResult({ ...passed, trialRuns: ["failed", "error", "passed"] })?.trialRuns, ["failed", "error", "passed"]);
  for (const trialRuns of [null, "passed", ["ok"], [1]]) assert.equal(readTestResult({ ...passed, trialRuns }), null);
});
