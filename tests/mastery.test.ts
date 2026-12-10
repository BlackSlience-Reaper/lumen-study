/** The graph by mastery (finals-week plan #5): each proposition's status
 * from the learner's graded answers, the status filter, the colors, and the
 * project read model behind /api/graph/mastery. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, beforeEach, it } from "node:test";
import {
	MASTERY_COLOR_VARS,
	masteryByNode,
	masteryCounts,
	masteryMatches,
	masteryOf,
	weakestNodes,
	type GraphNode,
	type LhMessage,
	type MasteryEvidence,
	type NodeMastery,
	type QuestionAnswerData,
} from "../src/core/index.ts";
import { masteryNodeColors, masteryVisibleIds } from "../components/graph-mastery.tsx";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "lh-mastery-"));
process.env.LH_DATA_DIR = root; process.env.LH_AUTH_FILE = path.join(root, "auth.json");
fs.writeFileSync(process.env.LH_AUTH_FILE, "{}\n");
const { GET } = await import("../app/api/graph/mastery/route.ts");
const { PATCH } = await import("../app/api/mistakes/route.ts");
const { stores, graphStoreFor } = await import("../src/server/stores.ts");
beforeEach(() => { fs.rmSync(root, { recursive: true, force: true }); fs.mkdirSync(root); fs.writeFileSync(process.env.LH_AUTH_FILE!, "{}\n"); });
after(() => fs.rmSync(root, { recursive: true, force: true }));

const at = (minute: number) => new Date(Date.UTC(2026, 11, 1, 10, minute)).toISOString();
const ev = (kind: MasteryEvidence["kind"], minute: number, over: Partial<MasteryEvidence> = {}): MasteryEvidence => ({ nodeIds: ["n"], kind, at: at(minute), ...over });

it("reads a status from the answers in time order", () => {
	assert.equal(masteryOf([]).status, "unpracticed");
	assert.equal(masteryOf([ev("pass", 1)]).status, "learning");
	assert.equal(masteryOf([ev("pass", 2), ev("pass", 1)]).status, "mastered", "two passes in a row");
	assert.equal(masteryOf([ev("pass", 1), ev("wrong", 2)]).status, "needs-attention", "the latest answer was wrong");
	assert.equal(masteryOf([ev("dont-know", 1)]).status, "needs-attention");
	assert.equal(masteryOf([ev("wrong", 1), ev("pass", 2)]).status, "shaky", "an open mistake");
	assert.equal(masteryOf([ev("wrong", 1, { conquered: true }), ev("pass", 2)]).status, "mastered", "a conquered mistake counts as a pass");
	assert.equal(masteryOf([ev("wrong", 1, { conquered: true })]).status, "shaky");
	assert.equal(masteryOf([ev("hinted", 1)]).status, "shaky", "a pass after hints");
	assert.equal(masteryOf([ev("hinted", 1), ev("pass", 2), ev("pass", 3)]).status, "mastered");
	const m = masteryOf([ev("blind-spot", 3), ev("pass", 1)]);
	assert.deepEqual([m.answers, m.openMistakes, m.lastAt], [2, 1, at(3)]);
});

it("spreads each answer over its propositions, filters and ranks", () => {
	const mastery = masteryByNode(["a", "b", "c", "d"], [
		{ nodeIds: ["a", "b", "a"], kind: "wrong", at: at(1) },
		{ nodeIds: ["b"], kind: "pass", at: at(2) },
		{ nodeIds: ["c"], kind: "pass", at: at(1) },
		{ nodeIds: ["c"], kind: "pass", at: at(2) },
		{ nodeIds: ["zz"], kind: "wrong", at: at(1) },
	]);
	assert.deepEqual(Object.fromEntries(Object.entries(mastery).map(([id, m]) => [id, m.status])),
		{ a: "needs-attention", b: "shaky", c: "mastered", d: "unpracticed" });
	assert.equal(mastery.a!.answers, 1, "one answer, however often it names the node");
	assert.deepEqual(masteryCounts(mastery), { "needs-attention": 1, shaky: 1, unpracticed: 1, learning: 0, mastered: 1 });
	assert.deepEqual(weakestNodes(mastery, 5), ["a", "b"]);
	assert.ok(masteryMatches("weak", "needs-attention") && masteryMatches("weak", "shaky") && !masteryMatches("weak", "unpracticed"));
	assert.ok(masteryMatches("unpracticed", undefined), "no reading is unpracticed");
	assert.ok(masteryMatches("all", "learning") && !masteryMatches("mastered", "learning"));

	const links = [{ id: "imp1", premises: ["a", "b"], conclusion: "c" }, { id: "imp2", premises: ["a", "b"], conclusion: "d" }];
	assert.equal(masteryVisibleIds(["a", "b", "c", "d"], links, mastery, "all"), null);
	assert.equal(masteryVisibleIds(["a", "b", "c", "d"], links, null, "weak"), null, "no reading yet hides nothing");
	assert.deepEqual([...masteryVisibleIds(["a", "b", "c", "d"], links, mastery, "weak")!].sort(), ["a", "b"]);
	const weakAndDone = masteryByNode(["a", "b", "c"], [{ nodeIds: ["a", "b", "c"], kind: "wrong", at: at(1) }]);
	assert.deepEqual([...masteryVisibleIds(["a", "b", "c"], links, weakAndDone, "weak")!].sort(), ["a", "b", "c", "imp1"], "a junction stays with its premises and conclusion");

	const hex: Record<string, string> = { "--lh-error": "#e07a6f", "--lh-warning": "#e2b04a", "--lh-success": "#6fbf86", "--primary": "#7c6cf0" };
	const colors = masteryNodeColors(["a", "b", "c", "d", "new"], mastery, (v) => hex[v]!);
	assert.deepEqual(Object.fromEntries(colors), { a: "#e07a6f", b: "#e2b04a", c: "#6fbf86", d: "#e2b04a", new: "#e2b04a" });
	assert.equal(MASTERY_COLOR_VARS.learning, "--primary");
});

let clock = Date.parse("2026-12-01T10:00:00Z");
const tick = () => (clock += 60_000);
const assistant = (id: string, content: unknown[]): LhMessage => ({
	id, role: "assistant", content, api: "faux", provider: "faux", model: "faux",
	usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
	stopReason: "toolUse", timestamp: tick(),
} as unknown as LhMessage);
const text = (t: string) => ({ type: "text", text: t });
const user = (id: string, t: string): LhMessage => ({ id, role: "user", content: t, timestamp: tick() } as unknown as LhMessage);
const quiz = (id: string, question: string, correct: boolean): LhMessage[] => [
	assistant(`ask_${id}`, [{ type: "toolCall", id, name: "quiz", arguments: { question, options: [{ label: "Yes", value: "y" }, { label: "No", value: "n" }], correctAnswer: "y" } }]),
	{
		id: `r_${id}`, role: "toolResult", toolCallId: id, toolName: "quiz", content: [text("{}")], isError: false, timestamp: tick(),
		details: {
			kind: "quiz", tool: "quiz", questionText: question, dontKnow: false, options: [{ index: 1, label: "Yes" }, { index: 2, label: "No" }],
			answers: [correct ? { index: 1, label: "Yes", value: "y" } : { index: 2, label: "No", value: "n" }], correctIndices: [1], correct,
			answeredAt: new Date(clock).toISOString(),
		} satisfies Partial<QuestionAnswerData>,
	} as unknown as LhMessage,
];
const node = (id: string, chatId: string, messageId: string): GraphNode =>
	({ id, name: id.toUpperCase(), statement: `${id} statement`, aliases: [], createdAt: "2026-12-01", provenance: [{ chatId, messageId }] });

it("serves each proposition's mastery from the project's sessions, conquered marks included", async () => {
	const chat = stores.chatStore.createChat("Calculus");
	stores.chatStore.saveMessages(chat.id, [
		user("u1", "Teach me the chain rule"),
		assistant("t1", [text("The chain rule: (f∘g)' = f'(g)·g'.")]),
		...quiz("q1", "Chain rule?", false),
		user("u2", "And the product rule?"),
		assistant("t2", [text("(fg)' = f'g + fg'.")]),
		...quiz("q2", "Product rule?", true),
		...quiz("q3", "Product rule again?", true),
	]);
	graphStoreFor("default").appendNode(node("n_chain", chat.id, "t1"));
	graphStoreFor("default").appendNode(node("n_product", chat.id, "t2"));
	graphStoreFor("default").appendNode(node("n_quotient", "elsewhere", "x"));

	const read = async () => {
		const response = await GET(new Request("http://localhost/api/graph/mastery?projectId=default"));
		assert.equal(response.status, 200);
		const body = await response.json() as { mastery: Record<string, NodeMastery> };
		return Object.fromEntries(Object.entries(body.mastery).map(([id, m]) => [id, m.status]));
	};
	assert.deepEqual(await read(), { n_chain: "needs-attention", n_product: "learning", n_quotient: "unpracticed" },
		"q3 follows q2 with no teaching between, so it is about no proposition");

	const patched = await PATCH(new Request("http://localhost/api/mistakes", { method: "PATCH", body: JSON.stringify({ id: `${chat.id}:q1`, mastered: true }) }));
	assert.equal(patched.status, 200);
	assert.equal((await read()).n_chain, "shaky", "a conquered mistake, not yet practiced again");
	assert.equal((await GET(new Request("http://localhost/api/graph/mastery?projectId=missing"))).status, 404);
});
