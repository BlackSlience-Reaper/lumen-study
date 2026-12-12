/**
 * Groups in the teacher's turn (components/tool-run-groups.ts): which rows
 * fold into one summary row, and what that row says.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LhViewPart } from "../src/core/view.ts";
import { answerVerdict, formatElapsed, groupToolRuns, laterQuestionFlags, liveActionText, pluginCallDispatched, runMessageId, runRole, runRoles, runSummary, runSummaryText, runDurationMs, type RunCheck, type RunContext, type RunItem } from "../components/tool-run-groups.ts";

const ctx = (over: Partial<RunContext> = {}): RunContext => ({
	reserved: new Set(["demo", "visual", "show_image", "memory_commit", "research", "pdf", "probe_done", "quiz", "probe", "explain", "plan_init", "offer_practice"]),
	customRenderers: new Set(["fancy"]),
	dispatched: () => false,
	stepCarries: () => false,
	checksAt: () => undefined,
	malformed: () => false,
	// A later turn asked again: answered questions fold (the just-answered rule has its own tests).
	laterQuestion: true,
	...over,
});
const tool = (name: string, state = "output-available", extra: Partial<LhViewPart> = {}): LhViewPart => ({ type: `tool-${name}`, state, toolCallId: name, ...extra });
const think = (extra: Partial<LhViewPart> = {}): LhViewPart => ({ type: "reasoning", text: "…", ...extra });
const step: LhViewPart = { type: "step-start" };
const text = (t: string): LhViewPart => ({ type: "text", text: t });
const plan: LhViewPart = { type: "data-plan-block", data: {} };
const check = (...statuses: string[]): RunCheck => ({ findings: statuses.map((status) => ({ status })) });
/** Rows of the parts alone (the turn's end, index parts.length, carries nothing). */
const rows = (parts: LhViewPart[], c = ctx()) => groupToolRuns(runRoles(parts, c)).filter((row) => !(row.kind === "part" && row.index === parts.length));
/** The live header over the given rows, each indexed in order. */
const liveText = (...parts: LhViewPart[]) => liveTextIn("en", ...parts);
const liveTextIn = (locale: "en" | "zh", ...parts: LhViewPart[]) => {
	const roles = runRoles(parts, ctx({ live: true }));
	return liveActionText(parts.map((part, index) => ({ role: roles[index]!, part, index })), locale);
};
/** The summary row's text. */
const summarize = (rowItems: RunItem[], running = false) => runSummaryText(runSummary(rowItems, running));
const items = (parts: LhViewPart[], c = ctx()): RunItem[] => parts.map((part, i) => ({ role: runRole(part, i, c), part }));

describe("turn groups", () => {
	it("fold thinking before, between and after the calls, keeping the leading hairline outside", () => {
		const parts = [step, think(), tool("memory_read"), step, think(), tool("find"), step, think(), text("Here is what I found.")];
		assert.deepEqual(rows(parts), [
			{ kind: "part", index: 0 },
			{ kind: "group", indices: [1, 2, 3, 4, 5, 6, 7] },
			{ kind: "part", index: 8 },
		]);
	});

	it("group any run of working rows, even thinking alone or thinking with a retry", () => {
		assert.deepEqual(rows([think(), text("Hi")]), [{ kind: "group", indices: [0] }, { kind: "part", index: 1 }]);
		const retry = tool("probe", "output-error", { errorText: "bad args" });
		assert.deepEqual(rows([think(), retry, step, think(), text("Hi")]), [{ kind: "group", indices: [0, 1, 2, 3] }, { kind: "part", index: 4 }]);
	});

	it("leave a hairline after the last member outside the group", () => {
		assert.deepEqual(rows([tool("read"), step, text("Done")]), [
			{ kind: "group", indices: [0] }, { kind: "part", index: 1 }, { kind: "part", index: 2 },
		]);
	});

	it("fold the plan, the assessment, answered questions and dispatches", () => {
		const c = ctx();
		assert.equal(runRole(tool("plan_init"), 0, c), "plan");
		assert.equal(runRole(plan, 0, c), "plan");
		assert.equal(runRole(tool("probe_done"), 0, c), "assessment");
		assert.equal(runRole(tool("quiz"), 0, c), "question");
		assert.equal(runRole(tool("research"), 0, c), "dispatch");
		assert.equal(runRole(tool("pdf", "input-streaming"), 0, c), "dispatch");
		// A question waiting in the dock renders nothing here but stays in the group (owner, 2026-12-05).
		assert.equal(runRole(tool("quiz", "input-available"), 0, c), "asking");
		assert.deepEqual(rows([think(), tool("probe_done"), step, think(), tool("plan_init"), plan, tool("quiz")]), [{ kind: "group", indices: [0, 1, 2, 3, 4, 5, 6] }]);
	});

	it("a recap renders nothing and rides along", () => {
		assert.equal(runRole(think({ recap: true }), 0, ctx()), "glue");
	});

	it("break at prose, a malformed question, a side entry or teach divider, and the cards that stay visible", () => {
		for (const part of [text("Look:"), tool("demo"), tool("memory_commit"), tool("offer_practice"), tool("fancy")]) {
			assert.equal(runRole(part, 0, ctx()), "break", part.type);
		}
		assert.equal(runRole(tool("quiz", "input-available"), 0, ctx({ malformed: () => true })), "break");
		assert.equal(runRole({ ...tool("plugin_ask"), pluginQuestion: { status: "unreadable" } as LhViewPart["pluginQuestion"] }, 0, ctx()), "break");
		assert.equal(runRole(step, 1, ctx({ stepCarries: (i) => i === 1 })), "break");
	});

	it("fold a check once every finding is settled, at a step boundary or the turn's end", () => {
		const checks = new Map<number, RunCheck[]>([[1, [check("fixed", "next-turn")]], [3, [check("corrected")]]]);
		const c = ctx({ checksAt: (i) => checks.get(i) });
		assert.deepEqual(groupToolRuns(runRoles([tool("read"), step, tool("grep")], c)), [{ kind: "group", indices: [0, 1, 2, 3] }]);
		for (const status of ["open", "fixing", "failed", "unchanged"]) {
			const open = ctx({ checksAt: (i) => (i === 1 ? [check("fixed", status)] : undefined) });
			assert.equal(runRole(step, 1, open), "break", status);
		}
	});

	it("take plugin tools as the plain row or a dispatch", () => {
		assert.equal(runRole(tool("plugin_lookup"), 0, ctx()), "tool");
		assert.equal(runRole(tool("plugin_lookup", "output-available", { background: { pluginId: "p", taskId: "t", status: "running" } }), 0, ctx()), "dispatch");
		assert.equal(runRole(tool("plugin_lookup"), 0, ctx({ dispatched: () => true })), "dispatch");
	});

	it("say one phrase per kind in order of first use", () => {
		const parts = [
			think(), tool("memory_read"), think(), tool("memory_read"), tool("probe", "output-error", { errorText: "x" }),
		];
		assert.equal(summarize(items(parts)), "Thought, read memory, retried in 3 steps");
		assert.equal(summarize(items([tool("read"), tool("read"), tool("grep"), tool("grep"), tool("ls"), tool("ls")])),
			"Read, searched, listed in 6 steps");
	});

	it("name the plan, the assessment, questions, dispatches and fixes", () => {
		const assessment = tool("probe_done", "output-available", { input: { assessment: { strands: [1, 2, 3, 4, 5] } } });
		assert.equal(summarize(items([assessment, tool("plan_init"), plan])), "Assessed, planned");
		assert.equal(summarize(items([tool("quiz"), tool("probe"), tool("research"), tool("pdf"), tool("pdf")])),
			"Asked, dispatched research, read PDF in 5 steps");
		assert.equal(summarize([{ role: "check", checks: [check("fixed", "corrected", "next-turn")] }]), "Checked");
	});

	it("show three phrases, then count the rows behind the rest", () => {
		const parts = [think(), tool("read"), tool("grep"), tool("ls"), tool("ls"), tool("research")];
		assert.equal(summarize(items(parts)), "Thought, read, searched +2 in 5 steps");
		assert.equal(summarize(items([think(), tool("read"), tool("grep"), tool("research")])), "Thought, read, searched +1 in 3 steps");
	});

	it("count the running row in the summary and name it in the live label", () => {
		const running = tool("memory_read", "input-streaming");
		assert.equal(summarize(items([tool("read"), running])), "Read, read memory in 2 steps");
		assert.equal(summarize(items([running])), "Read memory");
		// While live the summary speaks in the present tense.
		assert.equal(summarize(items([tool("read"), think()]), true), "Reading, thinking");
		assert.equal(liveText(running), "Reading memory index");
	});

	it("say what is happening now in the live header, like Claude", () => {
		// A thought shows its first line as it streams; "Thinking" before it has words.
		assert.equal(liveText(think({ text: "**First** I look at the rectifier.\nThen more." })), "First I look at the rectifier.");
		assert.equal(liveText(think({ text: "" })), "Thinking");
		assert.equal(liveText(tool("read", "input-available", { input: { path: "notes.md" } })), "Reading notes.md");
		assert.equal(liveText(tool("grep", "input-streaming", { input: { pattern: "ripple" } })), "Searching ripple");
		assert.equal(liveText(tool("list_sessions", "input-available")), "Listing sessions");
		assert.equal(liveText(tool("demo", "input-streaming")), "Building demo");
		assert.equal(liveText(tool("quiz", "input-streaming")), "Asking");
		// The newest step row speaks; once its call has returned, the model is
		// on its next step: Thinking. No step row, no words.
		assert.equal(liveText(tool("read")), "Thinking");
		assert.equal(liveText(tool("load_probe")), "Thinking");
		assert.equal(liveText(tool("read", "output-error")), "Thinking");
		assert.equal(liveText(tool("read"), tool("grep", "input-available", { input: { pattern: "ripple" } })), "Searching ripple");
		assert.equal(liveText(tool("grep", "input-available", { input: { pattern: "ripple" } }), tool("read")), "Searching ripple", "a call of the batch still runs");
		assert.equal(liveText(tool("grep"), tool("read")), "Thinking");
		assert.equal(liveTextIn("zh", tool("read")), "思考中", "in the interface language");
		assert.equal(liveText(tool("read"), think({ text: "Next I check the ripple." })), "Next I check the ripple.");
		assert.equal(liveText(step), "");
		assert.equal(liveActionText([]), "");
	});

	it("time the live group from its first step's start", () => {
		const parts: LhViewPart[] = [{ type: "step-start", sourceMessageId: "m1" }, think(), tool("read"), { type: "step-start", sourceMessageId: "m2" }, think()];
		assert.equal(runMessageId(parts, 1), "m1");
		assert.equal(runMessageId(parts, 4), "m2");
		assert.equal(runMessageId([think()], 0), undefined);
		assert.equal(formatElapsed(0), "0s");
		assert.equal(formatElapsed(18_400), "18s");
		assert.equal(formatElapsed(154_000), "2m 34s");
		assert.equal(formatElapsed(3_780_000), "1h 3m");
		assert.equal(formatElapsed(-5), "0s");
	});

	it("say how long the group took: the steps holding its rows, each once", () => {
		const parts: LhViewPart[] = [{ type: "step-start", sourceMessageId: "m1" }, think(), think(), tool("read"), { type: "step-start", sourceMessageId: "m2" }, tool("ls"), { type: "step-start", sourceMessageId: "m3" }, think()];
		const durations: Record<string, number> = { m1: 12_000, m2: 99_000, m3: 6_400 };
		assert.equal(runDurationMs(parts, parts.map((_, i) => i), (id) => durations[id]), 117_400);
		assert.equal(runDurationMs(parts, [5], (id) => durations[id]), 99_000, "only the step holding the row");
		assert.equal(runDurationMs(parts, [1, 2, 3], (id) => durations[id]), 12_000, "a step counts once");
		assert.equal(runDurationMs(parts, [1], () => undefined), undefined, "no saved duration");
		// The summary row carries no time: the duration rides beside it.
		assert.equal(summarize(items([think(), think()])), "Thought", "no time inside the summary");
	});

	it("keep the just-answered question outside until the next question starts", () => {
		const latest = ctx({ laterQuestion: false });
		// The last answered question of the session stays visible.
		assert.deepEqual(rows([think(), tool("quiz"), step, think()], latest), [
			{ kind: "group", indices: [0] }, { kind: "part", index: 1 }, { kind: "part", index: 2 }, { kind: "group", indices: [3] },
		]);
		// The next question still being written does not fold it: only an answer in a later turn does.
		assert.deepEqual(rows([think(), tool("quiz"), step, think(), tool("quiz", "input-streaming")], latest), [
			{ kind: "group", indices: [0] }, { kind: "part", index: 1 }, { kind: "part", index: 2 }, { kind: "group", indices: [3, 4] },
		]);
		// Nor does a failed attempt at the next one.
		assert.equal(runRoles([tool("quiz"), step, tool("probe", "output-error", { errorText: "x" })], latest)[0], "break");
		// Questions posed in the same message (a set, owner 2026-12-08) stay out together.
		const posed = (id: string) => tool("quiz", "output-available", { sourceMessageId: id });
		assert.deepEqual(runRoles([posed("m1"), posed("m1")], latest).slice(0, 2), ["break", "break"]);
		// A question from another message folds once a newer one is the one left outside.
		assert.deepEqual(runRoles([posed("m1"), posed("m2")], latest).slice(0, 2), ["question", "break"]);
		// A later turn answering one folds them all.
		assert.deepEqual(runRoles([tool("quiz"), tool("quiz")], ctx({ laterQuestion: true })).slice(0, 2), ["question", "question"]);
	});

	it("flag the messages a later turn asks again after", () => {
		const turn = (...parts: LhViewPart[]) => ({ role: "assistant", parts });
		const user = { role: "user", parts: [text("answer")] };
		assert.deepEqual(laterQuestionFlags([turn(tool("quiz")), user, turn(think()), turn(tool("probe")), turn(think())]), [true, true, true, false, false]);
		// A question still waiting for its answer is not one yet.
		assert.deepEqual(laterQuestionFlags([turn(tool("quiz")), turn(tool("probe", "input-streaming"))]), [false, false]);
		assert.deepEqual(laterQuestionFlags([turn(tool("read")), turn({ ...tool("plugin_ask"), pluginQuestion: { status: "unreadable" } as LhViewPart["pluginQuestion"] })]), [true, false]);
	});

	it("tally how the learner did on the folded questions", () => {
		const quiz = (output: Record<string, unknown>) => tool("quiz", "output-available", { output: { kind: "quiz", ...output } });
		assert.equal(answerVerdict({ kind: "quiz", correct: true }), "correct");
		assert.equal(answerVerdict({ kind: "quiz", correct: false, dontKnow: true }), "didn't know");
		assert.equal(answerVerdict({ kind: "explain", correct: false }), "incorrect");
		assert.equal(answerVerdict({ kind: "explain", text: "…" }), null);
		assert.equal(answerVerdict({ kind: "ask", aside: { role: "asked" } }), "paused");
		assert.equal(answerVerdict({ kind: "explain", assist: { gaveUp: true } }), "showed answer");
		assert.equal(answerVerdict({ kind: "quiz", dismissed: true }), "dismissed");
		assert.equal(summarize(items([think(), quiz({ correct: true })])), "Thought, asked (1 correct)");
		assert.equal(summarize(items([quiz({ correct: true }), quiz({ correct: false }), quiz({ correct: true })])), "Asked (2 correct, 1 incorrect) in 3 steps");
		assert.equal(summarize(items([quiz({ dontKnow: true }), quiz({ aside: { role: "asked" } })])), "Asked (1 didn't know, 1 paused) in 2 steps");
		assert.equal(summarize(items([tool("explain", "output-available", { output: { kind: "explain", text: "…" } })])), "Asked");
	});

	it("always show the question tally, even past the third phrase", () => {
		const parts = [think(), tool("read"), tool("grep"), tool("ls"), tool("quiz", "output-available", { output: { kind: "quiz", correct: false } })];
		assert.equal(summarize(items(parts)), "Thought, read, searched, asked (1 incorrect) +1 in 4 steps");
	});

	it("read a plugin dispatch the way the tool renderer does", () => {
		assert.equal(pluginCallDispatched(tool("x"), [{ kind: "plugin", toolCallId: "x" }]), true);
		assert.equal(pluginCallDispatched(tool("x", "output-available", { result: { content: [], details: { jobId: "j", dispatched: true }, isError: false } }), []), true);
		assert.equal(pluginCallDispatched(tool("x"), [{ kind: "research", toolCallId: "x" }]), false);
	});
});
