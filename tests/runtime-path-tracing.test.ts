/** Source guard for the experimentally verified Turbopack privacy boundary.
 * Path producers can trace data even without reads, and a later join can
 * reintroduce assets despite an upstream opt-out. Actual deployment behavior
 * is checked by the production payload guard and source-free smoke.
 */
import assert from "node:assert/strict";
import * as fs from "node:fs";
import { test } from "node:test";
import ts from "typescript";

function paths(relative: string) {
	const text = fs.readFileSync(new URL(`../${relative}`, import.meta.url), "utf8");
	const file = ts.createSourceFile(relative, text, ts.ScriptTarget.Latest, true);
	const calls: ts.CallExpression[] = [];
	const visit = (node: ts.Node) => {
		if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
			&& node.expression.expression.getText(file) === "path"
			&& ["join", "resolve"].includes(node.expression.name.text)) calls.push(node);
		ts.forEachChild(node, visit);
	};
	visit(file);
	const ignored = (call: ts.CallExpression) => /\/\*\s*turbopackIgnore:\s*true\s*\*\//.test(
		text.slice(call.expression.end, call.arguments[0]!.getStart(file)),
	);
	return { file, calls, ignored };
}

test("config opts out each mutable path producer, retaining the shipped prompt asset", () => {
	const { file, calls, ignored } = paths("config.ts");
	const prompt = calls.filter(call => ts.isPropertyAssignment(call.parent) && call.parent.name.getText(file) === "teacherPrompt");
	assert.equal(prompt.length, 1);
	assert.equal(ignored(prompt[0]!), false, "the built-in teacher prompt must remain traceable");
	const mutable = calls.filter(call => !prompt.includes(call));
	assert.ok(mutable.length > 0);
	for (const call of mutable) assert.ok(ignored(call), `Runtime path must not ship: ${call.getText(file)}`);
});

test("plugin runtime and background capture paths never become deployment assets", () => {
	for (const relative of ["src/server/plugins.ts", "src/agent/background-capture.ts"]) {
		const { file, calls, ignored } = paths(relative);
		const runtime = calls;
		assert.equal(runtime.length, relative === "src/server/plugins.ts" ? 5 : 2);
		for (const call of runtime) assert.ok(ignored(call), `Runtime path must not ship: ${call.getText(file)}`);
	}
});

test("independent plugin-data filename producers retain their opt-outs", () => {
	for (const [relative, matches, count] of [
		["src/store/plugin-data-paths.ts", (_call: ts.CallExpression) => true, 3],
		["src/store/plugin-task-records.ts", (call: ts.CallExpression) => call.arguments.length === 2 && ts.isStringLiteral(call.arguments[1]!) && call.arguments[1]!.text === "tasks", 2],
		["src/server/plugin-inference.ts", (call: ts.CallExpression) => call.arguments.length === 2 && ts.isStringLiteral(call.arguments[1]!) && call.arguments[1]!.text === "usage.jsonl", 1],
	] as const) {
		const { calls, ignored } = paths(relative);
		const matched = calls.filter(call => matches(call));
		assert.equal(matched.length, count, `${relative}: expected independently traced runtime producers`);
		for (const call of matched) assert.ok(ignored(call), `${relative}: runtime data must not be traced`);
	}
});

test("the PDF download path and the dev browser-service launch never trace the whole project", () => {
	// Without these opt-outs the build traced the whole repository (tests,
	// docs, sources) into the packaged server (2026-12-12).
	const pdf = paths("src/agent/tools/pdf-read.ts");
	const download = pdf.calls.filter(call => call.arguments[1]?.getText(pdf.file) === "pdfFileName(url)");
	assert.equal(download.length, 1, "the downloaded PDF's path is built in one place");
	assert.ok(pdf.ignored(download[0]!), "the download path must not be traced");

	const headless = paths("src/agent/subagents/headless.ts");
	const repoRoot = headless.calls.filter(call => call.getText(headless.file).includes("fileURLToPath(import.meta.url)"));
	assert.equal(repoRoot.length, 1, "the dev repo-root path is built in one place");
	assert.ok(headless.ignored(repoRoot[0]!), "the dev repo-root path must not be traced");
	const spawns: ts.CallExpression[] = [];
	const visit = (node: ts.Node) => {
		if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "spawn") spawns.push(node);
		ts.forEachChild(node, visit);
	};
	visit(headless.file);
	assert.equal(spawns.length, 1, "one browser-service launch");
	assert.ok(headless.ignored(spawns[0]!), "the browser-service launch must not be traced");
});

test("provider-debug filenames go through pathInside, whose own resolves carry the opt-out", () => {
	const events = fs.readFileSync(new URL("../src/agent/provider-events.ts", import.meta.url), "utf8");
	const eventsFile = ts.createSourceFile("provider-events.ts", events, ts.ScriptTarget.Latest, true);
	const helperCalls: ts.CallExpression[] = [];
	const visit = (node: ts.Node) => {
		if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "pathInside"
			&& node.arguments[0]?.getText(eventsFile) === "providerEventsDir.current") helperCalls.push(node);
		ts.forEachChild(node, visit);
	};
	visit(eventsFile);
	assert.equal(helperCalls.length, 1, "the provider-events filename is built by pathInside");
	assert.equal(paths("src/agent/provider-events.ts").calls.filter(call => call.arguments[0]?.getText() === "providerEventsDir.current").length, 0,
		"no direct path call on the directory that would need its own opt-out");

	const { file, calls, ignored } = paths("config.ts");
	const insideHelper = (call: ts.Node): boolean => {
		for (let node: ts.Node | undefined = call.parent; node; node = node.parent) {
			if (ts.isFunctionDeclaration(node)) return node.name?.text === "pathInside";
		}
		return false;
	};
	const resolves = calls.filter(insideHelper);
	assert.equal(resolves.length, 2);
	for (const call of resolves) assert.ok(ignored(call), `pathInside must not trace runtime data: ${call.getText(file)}`);
});
