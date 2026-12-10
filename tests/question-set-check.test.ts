/**
 * Question sets after Submit all (owner, 2026-12-08): numeric answers are
 * checked together on Submit all, and the answered set shows as one card
 * that stays outside the fold until a later question is answered.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LhViewPart } from "../src/core/view.ts";
import type { PendingQuestion, QuestionAnswerData } from "../src/core/index.ts";
import { answeredQuestionSet, checkSetAnswers, setCheckWaits, type HeldAnswer } from "../components/question-set.ts";
import { groupToolRuns, runRoles, type RunContext } from "../components/tool-run-groups.ts";
import type { QuestionGradeRequest, QuestionGradeResult } from "../components/session-core.ts";

const NUMERIC = { type: "check", nodeId: "n1", format: "numeric", question: "Divider output?", correctAnswer: "V = 5/3", finalAnswer: "1.67 V" };
const CHALLENGE = { type: "challenge", nodeId: "n1", question: "Why?", correctAnswer: "Because." };
const QUIZ = { type: "check", nodeId: "n1", question: "Which way?", options: [{ label: "A", value: "a" }, { label: "B", value: "b" }], correctAnswer: "a" };

const member = (toolCallId: string, tool: string, input: unknown, messageId = "lesson"): PendingQuestion =>
	({ toolCallId, tool, input, messageId, contentIndex: 0, key: toolCallId } as PendingQuestion);
const held = (answer: Partial<QuestionAnswerData>): HeldAnswer => {
	const full = { kind: "explain", questionText: "Q", answers: [], ...answer } as QuestionAnswerData;
	return { kind: "answer", input: { type: "answer", toolCallId: "x", answer: full } as Extract<HeldAnswer, { kind: "answer" }>["input"], answer: full, locked: false };
};

describe("Submit all checks a set's numeric answers", () => {
	it("checks every numeric answer at once; the verdict rides the answer", async () => {
		const members = [member("q1", "explain", NUMERIC), member("q2", "quiz", QUIZ), member("q3", "explain", NUMERIC)];
		const answers = new Map<string, HeldAnswer>([
			["q1", held({ text: "$1.7$", thinking: "5/3" })],
			["q2", held({ kind: "quiz", answers: [{ index: 1, label: "A", value: "a" }], correct: true })],
			["q3", held({ text: "$2$" })],
		]);
		const asked: QuestionGradeRequest[] = [];
		let inFlight = 0, most = 0;
		const grade = async (req: QuestionGradeRequest): Promise<QuestionGradeResult> => {
			asked.push(req);
			inFlight++; most = Math.max(most, inFlight);
			await new Promise((resolve) => setTimeout(resolve, 5));
			inFlight--;
			return req.toolCallId === "q1"
				? { ok: true, outcome: { correct: true, final: true, feedback: "Within 1%.", model: "cheap:m" } }
				: { ok: true, outcome: { correct: false, final: true, feedback: "Off by 20%." } };
		};
		const checked = await checkSetAnswers(members, answers, "teach", grade);
		assert.deepEqual(asked.map((req) => req.toolCallId).sort(), ["q1", "q3"], "only the numeric answers are checked");
		assert.equal(most, 2, "the checks run at the same time");
		assert.deepEqual(asked.find((req) => req.toolCallId === "q1")!.answer, { text: "$1.7$" });
		assert.equal(asked.find((req) => req.toolCallId === "q1")!.thinking, "5/3");
		const q1 = checked.get("q1") as Extract<HeldAnswer, { kind: "answer" }>;
		assert.equal(q1.answer.correct, true);
		assert.deepEqual(q1.answer.assist?.grade, { correct: true, feedback: "Within 1%.", model: "cheap:m" });
		assert.equal(q1.input.answer, q1.answer, "the answer that is sent carries the verdict");
		assert.equal(q1.locked, true);
		assert.equal((checked.get("q3") as Extract<HeldAnswer, { kind: "answer" }>).answer.correct, false);
		assert.equal(checked.has("q2"), false);
	});

	it("a check that fails sends the answer ungraded", async () => {
		const members = [member("q1", "explain", NUMERIC)];
		const checked = await checkSetAnswers(members, new Map([["q1", held({ text: "$1.7$", correct: true })]]), "teach",
			async () => ({ ok: false, status: 502, error: "The answer could not be checked." }));
		const q1 = checked.get("q1") as Extract<HeldAnswer, { kind: "answer" }>;
		assert.ok(q1.answer.assist?.grade && "error" in q1.answer.assist.grade);
		assert.equal(q1.answer.correct, undefined, "no verdict without a check");
	});

	it("leaves challenges, graded answers, skips and the probe phase alone", async () => {
		const members = [member("c", "quiz", CHALLENGE), member("g", "explain", NUMERIC), member("s", "explain", NUMERIC)];
		const graded = held({ text: "$1$", assist: { grade: { correct: true, feedback: "" } } });
		const answers = new Map<string, HeldAnswer>([["c", held({ text: "x" })], ["g", graded], ["s", { kind: "skip", answer: held({}).answer }]]);
		let calls = 0;
		const grade = async (): Promise<QuestionGradeResult> => { calls++; return { ok: true, outcome: { correct: true, final: true } }; };
		assert.equal((await checkSetAnswers(members, answers, "teach", grade)).size, 0);
		assert.equal((await checkSetAnswers([member("q", "explain", NUMERIC)], new Map([["q", held({ text: "$1$" })]]), "probe", grade)).size, 0);
		assert.equal(calls, 0);
	});

	it("Submit all waits for the posing message to be saved only when a numeric answer is to be checked", () => {
		const answers = new Map([["q1", held({ text: "$1.7$" })]]);
		assert.equal(setCheckWaits([member("q1", "explain", NUMERIC, "c_live")], answers, "teach"), true);
		assert.equal(setCheckWaits([member("q1", "explain", NUMERIC, "lesson")], answers, "teach"), false);
		assert.equal(setCheckWaits([member("q1", "quiz", QUIZ, "c_live")], answers, "teach"), false);
	});
});

const ctx = (over: Partial<RunContext> = {}): RunContext => ({
	reserved: new Set(["quiz", "probe", "explain"]),
	customRenderers: new Set(),
	dispatched: () => false,
	stepCarries: () => false,
	checksAt: () => undefined,
	malformed: () => false,
	laterQuestion: false,
	...over,
});
const answered = (id: string, messageId: string, output: unknown = { kind: "quiz", correct: true }): LhViewPart =>
	({ type: "tool-quiz", state: "output-available", toolCallId: id, sourceMessageId: messageId, output });
const step = (messageId: string): LhViewPart => ({ type: "step-start", sourceMessageId: messageId });

describe("the answered set in the transcript", () => {
	it("is found from any of its questions; the card renders at the first answered one", () => {
		const parts = [step("m1"), answered("a", "m1"), answered("b", "m1"), { type: "tool-quiz", state: "input-available", toolCallId: "c", sourceMessageId: "m1" } as LhViewPart];
		const first = answeredQuestionSet(parts, parts[1]!)!;
		assert.equal(first.first, true);
		assert.deepEqual(first.members.map((m) => [m.part.toolCallId, m.position.index, m.position.total]), [["a", 1, 3], ["b", 2, 3]]);
		assert.equal(answeredQuestionSet(parts, parts[2]!)!.first, false);
		assert.equal(answeredQuestionSet([step("m1"), answered("solo", "m1")], answered("solo", "m1")), null, "a question posed alone is no set");
	});

	it("stays outside the fold as a whole until a later question is answered", () => {
		// An earlier single question, then a set of three in the newest step.
		const parts = [step("m0"), answered("early", "m0"), step("m1"), answered("a", "m1"), answered("b", "m1"), answered("c", "m1")];
		const rows = groupToolRuns(runRoles(parts, ctx())).filter((row) => !(row.kind === "part" && row.index === parts.length));
		assert.deepEqual(rows, [
			{ kind: "part", index: 0 },
			{ kind: "group", indices: [1] },
			{ kind: "part", index: 2 },
			{ kind: "part", index: 3 }, { kind: "part", index: 4 }, { kind: "part", index: 5 },
		]);
		// A later question answered: the set folds with the rest.
		const folded = groupToolRuns(runRoles(parts, ctx({ laterQuestion: true }))).filter((row) => !(row.kind === "part" && row.index === parts.length));
		assert.deepEqual(folded, [{ kind: "part", index: 0 }, { kind: "group", indices: [1, 2, 3, 4, 5] }]);
	});
});
