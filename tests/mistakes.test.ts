/** The mistakes book (finals-week plan #6): what counts as a mistake, read
 * out of a transcript; the order and filters; the project read model with
 * folders, graph nodes and conquered marks; and the variant-practice prompt
 * and flashcards made from a selection. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, beforeEach, it } from "node:test";
import { collectMistakes, filterMistakes, mistakeCounts, sortMistakes, type GraphNode, type LhMessage, type Mistake, type QuestionAnswerData } from "../src/core/index.ts";
import { makeMistakeFlashcards, mistakeCard, mistakePicks, mistakePracticePrompt } from "../components/mistakes-actions.ts";
import { mistakesStrings } from "../components/i18n/mistakes.ts";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "lh-mistakes-"));
process.env.LH_DATA_DIR = root; process.env.LH_AUTH_FILE = path.join(root, "auth.json");
fs.writeFileSync(process.env.LH_AUTH_FILE, "{}\n");
const { GET, PATCH } = await import("../app/api/mistakes/route.ts");
const { stores, graphStoreFor, sourceOrganizationStoreFor } = await import("../src/server/stores.ts");
beforeEach(() => { fs.rmSync(root, { recursive: true, force: true }); fs.mkdirSync(root); fs.writeFileSync(process.env.LH_AUTH_FILE!, "{}\n"); });
after(() => fs.rmSync(root, { recursive: true, force: true }));

let clock = Date.parse("2026-12-01T10:00:00Z");
const tick = () => (clock += 60_000);

const assistant = (id: string, content: unknown[]): LhMessage => ({
	id, role: "assistant", content, api: "faux", provider: "faux", model: "faux",
	usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
	stopReason: "toolUse", timestamp: tick(),
} as unknown as LhMessage);
const text = (t: string) => ({ type: "text", text: t });
const call = (id: string, name: string, args: Record<string, unknown>) => ({ type: "toolCall", id, name, arguments: args });
const user = (id: string, t: string): LhMessage => ({ id, role: "user", content: t, timestamp: tick() } as unknown as LhMessage);
const result = (toolCallId: string, toolName: string, details: Partial<QuestionAnswerData>): LhMessage => ({
	id: `r_${toolCallId}`, role: "toolResult", toolCallId, toolName, content: [text("{}")], isError: false, timestamp: tick(),
	details: { questionText: "?", dontKnow: false, answers: [], answeredAt: new Date(clock).toISOString(), ...details },
} as unknown as LhMessage);

const quizArgs = (question: string) => ({
	question,
	options: [{ label: "Paris", value: "paris" }, { label: "Lyon", value: "lyon" }],
	explanation: "Paris is the capital.",
	correctAnswer: "paris",
});
const quizAnswer = (question: string, over: Partial<QuestionAnswerData>): Partial<QuestionAnswerData> => ({
	kind: "quiz", tool: "quiz", questionText: question,
	options: [{ index: 1, label: "Paris" }, { index: 2, label: "Lyon" }],
	answers: [{ index: 2, label: "Lyon", value: "lyon" }],
	correctIndices: [1], correct: false, explanation: "Paris is the capital.", ...over,
});

function transcript(): LhMessage[] {
	return [
		user("u1", "Teach me French geography"),
		assistant("a1", [text("France's capital is Paris.")]),
		assistant("a2", [text("Check:"), call("q1", "quiz", quizArgs("Capital of France?"))]),
		result("q1", "quiz", quizAnswer("Capital of France?", { confidence: 90, thinking: "Lyon is big" })),
		assistant("a3", [call("q2", "quiz", quizArgs("Again: capital?"))]),
		result("q2", "quiz", quizAnswer("Again: capital?", { answers: [{ index: 1, label: "Paris", value: "paris" }], correct: true, confidence: 90 })),
		assistant("a4", [call("q3", "quiz", quizArgs("Hinted?"))]),
		result("q3", "quiz", quizAnswer("Hinted?", { answers: [{ index: 1, label: "Paris", value: "paris" }], correct: true, hints: [{ text: "h1", at: "x" }, { text: "h2", at: "x" }] })),
		assistant("a5", [call("q4", "quiz", quizArgs("Unknown?"))]),
		result("q4", "quiz", quizAnswer("Unknown?", { answers: [], correct: undefined, dontKnow: true })),
		assistant("a6", [call("q5", "ask_user_question", { question: "Ready?" })]),
		result("q5", "ask_user_question", { kind: "ask", questionText: "Ready?", text: "yes" }),
		assistant("a7", [call("q6", "quiz", quizArgs("Skipped?"))]),
		result("q6", "quiz", quizAnswer("Skipped?", { dismissed: true })),
		assistant("a8", [call("q7", "explain", { question: "Why Paris?", correctAnswer: "History." })]),
		result("q7", "explain", { kind: "explain", tool: "explain", questionText: "Why Paris?", text: "Because it is big", correct: false, committed: "History." }),
		assistant("a9", [call("q8", "explain", { question: "Ungraded?", correctAnswer: "x" })]),
		result("q8", "explain", { kind: "explain", tool: "explain", questionText: "Ungraded?", text: "y" }),
		assistant("a10", [call("p1", "problem", { statement: "Find the river through Paris.", mode: "recall", target: ["n_seine"], modelSolution: "The Seine." })]),
		user("u2", "The Loire?"),
		assistant("a11", [call("c1", "conclude", { outcome: "movedOn", verdict: "Wrong river.", rung: "R1", missClass: "cue", retest: false })]),
	];
}

it("collects wrong, blind-spot, didn't-know, hint-heavy and practice mistakes, and nothing else", () => {
	const found = collectMistakes("chat1", transcript());
	assert.deepEqual(found.map((m) => [m.toolCallId, m.kind]), [
		["q1", "blind-spot"], ["q3", "hinted"], ["q4", "dont-know"], ["q7", "wrong"], ["p1", "wrong"],
	]);
	const [blind, hinted, , explain, practice] = found;
	assert.equal(blind!.id, "chat1:q1");
	assert.equal(blind!.messageId, "a2", "the jump target is the asking message");
	assert.deepEqual(blind!.passageIds, ["a2", "a1"], "the teaching since the learner last spoke");
	assert.equal(blind!.confidence, 90);
	assert.equal(blind!.thinking, "Lyon is big");
	assert.equal(blind!.explanation, "Paris is the capital.");
	assert.deepEqual(blind!.options!.map((o) => [o.label, o.chosen, o.correct]), [["Paris", false, true], ["Lyon", true, false]]);
	assert.equal(hinted!.hints, 2);
	assert.equal(explain!.myAnswer, "Because it is big");
	assert.equal(explain!.correctAnswer, "History.");
	assert.equal(practice!.tool, "problem");
	assert.equal(practice!.myAnswer, "The Loire?");
	assert.equal(practice!.correctAnswer, "The Seine.");
	assert.equal(practice!.explanation, "Wrong river.");
	assert.deepEqual(practice!.targetIds, ["n_seine"]);
});

it("reads a practice answer from the dock's practice-thinking markers of that problem", () => {
	const thinking = (id: string, problemCallId: string, t: string): LhMessage => ({
		id, role: "custom", customType: "practice-thinking", content: `Your thinking:\n${t}`, display: true,
		details: { problemCallId, text: t }, timestamp: tick(),
	} as unknown as LhMessage);
	const found = collectMistakes("chat1", [
		assistant("a1", [call("p1", "problem", { statement: "Integrate x.", mode: "recall", target: [], modelSolution: "x^2/2" })]),
		thinking("t1", "p1", "x^2"),
		thinking("t2", "p0", "an older problem's work"),
		user("u1", "or maybe x^2 + C"),
		assistant("a2", [call("c1", "conclude", { outcome: "movedOn", verdict: "Missing the 1/2.", rung: "R1" })]),
	]);
	assert.equal(found.length, 1);
	assert.equal(found[0]!.myAnswer, "x^2\n\nor maybe x^2 + C", "the raw submissions, without the model-facing label or another problem's work");
});

const mistake = (id: string, over: Partial<Mistake>): Mistake => ({
	id, chatId: "c", toolCallId: id, tool: "quiz", messageId: "m", kind: "wrong", question: id, dontKnow: false, hints: 0,
	answeredAt: "2026-12-10T00:00:00Z", sessionTitle: "S", folderId: null, nodes: [], ...over,
});

it("pins blind spots, then newest first; filters by kind, folder subtree and time; conquered ones only on their own", () => {
	const list = [
		mistake("old", { answeredAt: "2026-11-01T00:00:00Z", folderId: "outer" }),
		mistake("new", { answeredAt: "2026-12-10T00:00:00Z", folderId: "inner" }),
		mistake("blind", { kind: "blind-spot", answeredAt: "2026-11-15T00:00:00Z" }),
		mistake("done", { masteredAt: "2026-12-10T00:00:00Z", folderId: "inner" }),
	];
	assert.deepEqual(sortMistakes(list).map((m) => m.id).slice(0, 2), ["blind", "new"]);
	const folders = [{ id: "outer", name: "Outer", parentId: null }, { id: "inner", name: "Inner", parentId: "outer" }];
	const now = Date.parse("2026-12-11T00:00:00Z");
	const ids = (filter: Parameters<typeof filterMistakes>[1]) => filterMistakes(list, filter, folders, now).map((m) => m.id);
	assert.deepEqual(ids({ kind: "all", folderId: null, range: "all" }), ["blind", "new", "old"]);
	assert.deepEqual(ids({ kind: "blind-spot", folderId: null, range: "all" }), ["blind"]);
	assert.deepEqual(ids({ kind: "all", folderId: "outer", range: "all" }), ["new", "old"], "a folder includes its subfolders");
	assert.deepEqual(ids({ kind: "all", folderId: "inner", range: "all" }), ["new"]);
	assert.deepEqual(ids({ kind: "all", folderId: null, range: "30d" }), ["blind", "new"]);
	assert.deepEqual(ids({ kind: "mastered", folderId: null, range: "all" }), ["done"]);
	assert.deepEqual(mistakeCounts(list), { all: 3, "blind-spot": 1, wrong: 2, "dont-know": 0, hinted: 0, mastered: 1 });
});

const node = (id: string, chatId: string, messageId: string): GraphNode =>
	({ id, name: id.toUpperCase(), statement: `${id} statement`, aliases: [], createdAt: "2026-12-01", provenance: [{ chatId, messageId }] });

it("reads a project's mistakes with session, folder and graph nodes, and keeps conquered marks", async () => {
	const chat = stores.chatStore.createChat("Geography");
	stores.chatStore.saveMessages(chat.id, transcript());
	stores.chatStore.createChat("Profile", "intake");
	graphStoreFor("default").appendNode(node("n_capital", chat.id, "a1"));
	graphStoreFor("default").appendNode(node("n_seine", "elsewhere", "zz"));
	graphStoreFor("default").appendNode(node("n_other", chat.id, "a10_not_here"));
	sourceOrganizationStoreFor("default").write({ version: 1, folders: [{ id: "geo", name: "Geo", parentId: null, createdAt: "now" }], placements: { [chat.id]: { folderId: "geo" } } });

	const response = await GET(new Request("http://localhost/api/mistakes?projectId=default"));
	assert.equal(response.status, 200);
	const view = await response.json() as { mistakes: Mistake[]; folders: unknown[] };
	assert.equal(view.mistakes.length, 5);
	const blind = view.mistakes.find((m) => m.toolCallId === "q1")!;
	assert.equal(blind.sessionTitle, "Geography");
	assert.equal(blind.folderId, "geo");
	assert.deepEqual(blind.nodes.map((n) => n.id), ["n_capital"], "nodes extracted from the teaching before the question");
	assert.deepEqual(view.mistakes.find((m) => m.toolCallId === "p1")!.nodes.map((n) => n.id), ["n_seine"], "a problem's targets");
	assert.deepEqual(view.folders, [{ id: "geo", name: "Geo", parentId: null }]);

	const patch = (body: unknown) => PATCH(new Request("http://localhost/api/mistakes", { method: "PATCH", body: JSON.stringify(body) }));
	const marked = await patch({ id: blind.id, mastered: true });
	assert.equal(marked.status, 200);
	assert.ok(((await marked.json()) as { mistakes: Mistake[] }).mistakes.find((m) => m.id === blind.id)!.masteredAt);
	const again = await (await GET(new Request("http://localhost/api/mistakes"))).json() as { mistakes: Mistake[] };
	assert.ok(again.mistakes.find((m) => m.id === blind.id)!.masteredAt, "the mark is saved");
	await patch({ id: blind.id, mastered: false });
	const reopened = await (await GET(new Request("http://localhost/api/mistakes"))).json() as { mistakes: Mistake[] };
	assert.equal(reopened.mistakes.find((m) => m.id === blind.id)!.masteredAt, undefined);
	assert.equal((await patch({ id: "nope:x", mastered: true })).status, 404);
	assert.equal((await patch({ id: blind.id })).status, 400);
	assert.equal((await GET(new Request("http://localhost/api/mistakes?projectId=missing"))).status, 404);
});

it("builds the variant practice prompt, the session's picks and the flashcards in the learner's language", async () => {
	const [blind, , , , practice] = collectMistakes("chat1", transcript()).map((m) => ({ ...m, sessionTitle: "S", folderId: null, nodes: [{ id: "n1", name: "N1", statement: "s1" }] }) as Mistake);
	const en = mistakesStrings("en");
	const one = mistakePracticePrompt([blind!], en);
	assert.match(one, /^Give me variant problems on a mistake I made/);
	assert.match(one, /Question:\nCapital of France\?/);
	assert.match(one, /My answer:\nB\. Lyon|My answer:\n- Lyon/);
	assert.match(one, /My thinking:\nLyon is big/);
	assert.match(one, /I was 90% sure\./);
	assert.match(one, /Correct answer:\n(A\. |- )Paris/);
	const zh = mistakesStrings("zh");
	const many = mistakePracticePrompt([blind!, practice!], zh);
	assert.match(many, /^请针对我做错的这 2 道题出练习题/);
	assert.match(many, /## 错题 2\n\n题目：\nFind the river through Paris\./);
	assert.deepEqual(mistakePicks([blind!, practice!]), [{ id: "n1", name: "N1", statement: "s1" }]);

	const card = mistakeCard(blind!, en);
	assert.equal(card.name, "Capital of France?");
	assert.match(card.question, /Capital of France\?\n\n(A\. |- )Paris\n(B\. |- )Lyon/);
	assert.match(card.answer, /Paris[\s\S]*Paris is the capital\.[\s\S]*\*\*My mistake:\*\* (B\. |- )Lyon/);

	const calls: [string, unknown][] = [];
	const state = { decks: [{ id: "d0", name: "Other" }], propositions: [{ id: "manual:old" }] };
	const plugin = async (operation: string, input: unknown) => {
		calls.push([operation, input]);
		if (operation === "get-state") return state;
		if (operation === "create-deck") return { ...state, decks: [...state.decks, { id: "d1", name: (input as { name: string }).name }] };
		const requestId = (input as { requestId: string }).requestId;
		return { propositionId: requestId === "mistake:chat1:p1" ? "manual:old" : "manual:new" };
	};
	assert.deepEqual(await makeMistakeFlashcards([blind!, practice!], zh, plugin), { made: 1, had: 1 });
	assert.deepEqual(calls.map(([op]) => op), ["get-state", "create-deck", "create-card", "create-card"]);
	assert.deepEqual(calls[1]![1], { name: "错题本" });
	assert.equal((calls[2]![1] as { deckId: string }).deckId, "d1");
	assert.equal((calls[2]![1] as { requestId: string }).requestId, "mistake:chat1:q1");
});
