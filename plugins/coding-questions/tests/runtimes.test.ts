import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { clearExecutableCache, mergePath, processEnv, refreshProcessEnv, resolveExecutable } from "../src/environment.ts";
import { describeRuntimes, detectLanguage, readRuntimeReport, sameRuntimes, type RuntimeReport } from "../src/runtimes.ts";

const windows = process.platform === "win32";

/** A tiny executable that prints a line and exits with a code. */
async function fakeTool(directory: string, name: string, line: string, code = 0): Promise<string> {
  clearExecutableCache(); // A detection pass lists directories once; this one just changed.
  await mkdir(directory, { recursive: true });
  if (windows) {
    const file = path.join(directory, `${name}.cmd`);
    await writeFile(file, `@echo off\r\necho ${line}\r\nexit /b ${code}\r\n`);
    return file;
  }
  const file = path.join(directory, name);
  await writeFile(file, `#!/bin/sh\necho "${line}"\nexit ${code}\n`);
  await chmod(file, 0o755);
  return file;
}

test("PATH merge keeps the app's entries first and adds only new persisted ones", () => {
  const [a, b, c] = windows ? ["C:\\A", "C:\\B", "C:\\C"] : ["/a", "/b", "/c"];
  const joined = (...parts: string[]) => parts.join(path.delimiter);
  assert.equal(mergePath(joined(a, b), [joined(b, c), joined(a + (windows ? "\\" : "/"))]), joined(a, b, c));
  if (windows) assert.equal(mergePath("C:\\Tools", ["c:\\tools\\"]), "C:\\Tools", "Windows PATH entries compare case-insensitively");
  assert.equal(mergePath("", [joined(a, "", b)]), joined(a, b));
});

test("started processes never inherit forced color, so output stays free of escape codes", { timeout: 30_000 }, async () => {
  const saved = process.env.FORCE_COLOR;
  process.env.FORCE_COLOR = "1";
  try {
    await refreshProcessEnv();
    const env = processEnv();
    assert.equal(Object.keys(env).some(key => key.toUpperCase() === "FORCE_COLOR"), false);
    assert.equal(env.NO_COLOR, "1");
    assert.equal(process.env.FORCE_COLOR, "1", "the app's own environment is untouched");
  } finally {
    if (saved === undefined) delete process.env.FORCE_COLOR; else process.env.FORCE_COLOR = saved;
  }
});

test("resolves commands the way a launch would, by name or explicit path", () => {
  assert.equal(path.resolve(resolveExecutable(process.execPath)!).toLowerCase(), path.resolve(process.execPath).toLowerCase());
  const byName = resolveExecutable(path.basename(process.execPath, windows ? ".exe" : ""));
  assert.ok(byName, "node resolves through PATH");
  assert.equal(resolveExecutable("lh-coding-surely-missing-command"), undefined);
});

test("a configured command is checked alone: working, broken, a Store placeholder, or missing", async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "coding-runtimes-test-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const good = await fakeTool(directory, "fake-python", "Python 3.99.1");
  const found = await detectLanguage("python", good);
  assert.equal(found.status, "found");
  assert.equal(found.version, "Python 3.99.1");
  assert.equal(found.override, good);
  assert.equal(found.command, good);
  assert.equal(found.batch === true, windows, "Windows .cmd shims are flagged as needing a shell");

  const broken = await fakeTool(directory, "broken-python", "nope", 3);
  const failed = await detectLanguage("python", broken);
  assert.equal(failed.status, "missing");
  assert.deepEqual(failed.unusable.map(item => item.command), [broken]);
  assert.match(failed.unusable[0]!.reason, /exited with code 3: nope/);

  const wrongOutput = await fakeTool(directory, "chatty", "hello");
  assert.equal((await detectLanguage("python", wrongOutput)).status, "missing", "output without a version is not a Python");

  if (windows) {
    const alias = await fakeTool(path.join(directory, "WindowsApps"), "python3", "Python was not found", 49);
    const placeholder = await detectLanguage("python", alias);
    assert.equal(placeholder.status, "missing");
    assert.match(placeholder.unusable[0]!.reason, /Microsoft Store placeholder/);
  }

  const missing = await detectLanguage("python", "lh-coding-surely-missing-command");
  assert.equal(missing.status, "missing");
  assert.match(missing.note!, /was not found/);
});

test("the agents' environment text names exact commands, missing languages and commands to avoid", () => {
  const report: RuntimeReport = {
    detectedAt: "2026-12-11T00:00:00.000Z",
    languages: [
      { language: "python", status: "found", command: "python", path: "C:\\Python314\\python.exe", version: "Python 3.14.7", unusable: [{ command: "python3", path: "x", reason: "Microsoft Store placeholder, not a real installation" }] },
      { language: "kotlin", status: "found", command: "kotlinc", path: "C:\\k\\kotlinc.bat", version: "kotlinc-jvm 2.1.0", batch: true, unusable: [] },
      { language: "rust", status: "missing", unusable: [] },
    ],
  };
  const text = describeRuntimes(report);
  assert.match(text, /- Python: `python` — Python 3\.14\.7/);
  assert.match(text, /Kotlin: `kotlinc`.*launch it through a shell/);
  assert.match(text, /Not installed: Rust\./);
  assert.match(text, /Do not use: `python3` \(Microsoft Store placeholder/);
  assert.doesNotMatch(text, /2026-12-11/, "no timestamp, so the prompt only changes when the machine does");
  assert.match(describeRuntimes(undefined), /still being detected/);
  assert.ok(sameRuntimes(report, { ...report, detectedAt: "later" }));
  assert.ok(!sameRuntimes(report, { ...report, languages: report.languages.slice(1) }));
  assert.deepEqual(readRuntimeReport(JSON.parse(JSON.stringify(report))), report);
  assert.equal(readRuntimeReport({ languages: [] }), undefined);
});
