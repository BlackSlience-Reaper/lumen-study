/**
 * Explanations in parts (core/segments.ts): the pause still waiting on the
 * learner, the continue input and its marker, the view's divider, the
 * composer's Enter, and the pause tool ending the turn. Runs under an
 * isolated LH_DATA_DIR.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, describe, it } from "node:test";

const TMP_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "lh-segments-"));
process.env.LH_DATA_DIR = TMP_DATA;
process.env.LH_AUTH_FILE = path.join(TMP_DATA, "auth.json");
fs.writeFileSync(process.env.LH_AUTH_FILE, "{}\n");
after(() => fs.rmSync(TMP_DATA, { recursive: true, force: true }));

const { createFauxCore, fauxAssistantMessage, fauxText, fauxToolCall } = await import("@earendil-works/pi-ai");
import type { PiEngine } from "../src/agent/models.ts";
import type { LhMessage } from "../src/core/native-messages.ts";
const { continueOfferOf, pendingPauseOf, pauseReplies, SEGMENT_CONTINUE_FALLBACK_TEXT, SEGMENT_CONTINUE_TEXT, PAUSE_TOOL } = await import("../src/core/segments.ts");
const { parseChatInput, inputAppends, ChatInputError } = await import("../src/core/input-events.ts");
const { nativeInputCause, needsContinuation, toLlmMessages } = await import("../src/core/native-messages.ts");
const { projectView } = await import("../src/core/view.ts");
const { enterAction } = await import("../components/composer.tsx");
const { runRole } = await import("../components/tool-run-groups.ts");
const { chatStore } = await import("../src/store/chats.ts");
const { composeInstructions, composeModeInstructions, createAskAgent } = await import("../src/agent/teacher-agent.ts");
const { createTeacherTools, createProberTools } = await import("../src/agent/tools.ts");
const { practiceTools } = await import("../src/agent/tools/practice.ts");
const { CRAM_PACING_TEXT } = await import("../src/core/pacing.ts");

const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
function assistant(id: string, content: unknown[], stopReason = "toolUse"): LhMessage {
	return { id, role: "assistant", content, api: "faux", provider: "faux", model: "faux", usage, stopReason, timestamp: 0 } as unknown as LhMessage;
}
function paused(callId = "p-1", replies: unknown = ["Why is it π?", "Show an example"], isError = false): LhMessage[] {
	return [
		assistant(`a-${callId}`, [{ type: "text", text: "Step one." }, { type: "toolCall", id: callId, name: PAUSE_TOOL, arguments: { replies } }]),
		{ id: `r-${callId}`, role: "toolResult", toolCallId: callId, toolName: PAUSE_TOOL, content: [{ type: "text", text: "Paused." }], details: undefined, isError, timestamp: 0 } as unknown as LhMessage,
	];
}
const user = (id: string): LhMessage => ({ id, role: "user", content: "Hi.", timestamp: 0 }) as unknown as LhMessage;
const marker = (id: string, customType: string): LhMessage => ({ id, role: "custom", customType, content: "x", display: false, details: {}, timestamp: 0 }) as unknown as LhMessage;

describe("the pause still waiting on the learner", () => {
	it("is the last turn's clean pause, with its replies", () => {
		assert.deepEqual(pendingPauseOf([user("u-1"), ...paused()]), { messageId: "a-p-1", toolCallId: "p-1", replies: ["Why is it π?", "Show an example"] });
	});
	it("survives side questions and other neutral markers after it", () => {
		assert.equal(pendingPauseOf([...paused(), marker("s-1", "side-question"), marker("t-1", "todo-reminder")])?.toolCallId, "p-1");
	});
	it("ends once anything comes in, or the teacher speaks again", () => {
		assert.equal(pendingPauseOf([...paused(), user("u-2")]), null);
		assert.equal(pendingPauseOf([...paused(), marker("c-1", "segment-continue")]), null);
		assert.equal(pendingPauseOf([...paused(), marker("j-1", "subagent-steer")]), null);
		assert.equal(pendingPauseOf([...paused(), assistant("a-2", [{ type: "text", text: "Here is the figure." }], "stop")]), null);
	});
	it("is no pause when the call failed or never had its result", () => {
		assert.equal(pendingPauseOf(paused("p-1", ["ok"], true)), null);
		assert.equal(pendingPauseOf([paused()[0]!]), null);
		assert.equal(pendingPauseOf([user("u-1")]), null);
	});
	it("cleans the replies: strings only, trimmed, at most two, cut to a button's length", () => {
		assert.deepEqual(pauseReplies({ replies: [" a ", "", 3, "b", "c"] }), ["a", "b"]);
		assert.deepEqual(pauseReplies({ replies: "nope" }), []);
		assert.equal(pauseReplies({ replies: ["x".repeat(80)] })[0]!.length, 40);
	});
});

describe("the fallback continue: a teaching turn that ended without a pause", () => {
	const answered = (id = "a-1", stopReason = "stop"): LhMessage => assistant(id, [{ type: "text", text: "Step one: the variance of the total." }], stopReason);
	const toolResult = (callId: string, toolName: string, isError = false): LhMessage =>
		({ id: `r-${callId}`, role: "toolResult", toolCallId: callId, toolName, content: [{ type: "text", text: "ok" }], details: undefined, isError, timestamp: 0 }) as unknown as LhMessage;
	const delivered = (endTurn: boolean, isError = false): LhMessage[] => [
		assistant("a-s", [{ type: "toolCall", id: "s-1", name: "send_to_user", arguments: { message: "Step one.", end_turn: endTurn } }]),
		toolResult("s-1", "send_to_user", isError),
	];

	it("offers 继续 alone under a clean stop in teaching and ask sessions", () => {
		for (const kind of ["teach", "ask"] as const) {
			assert.deepEqual(continueOfferOf([user("u-1"), answered()], kind), { messageId: "a-1", replies: [], fallback: true }, kind);
		}
	});
	it("practice and intake keep their own flows", () => {
		for (const kind of ["practice", "intake"] as const) assert.equal(continueOfferOf([user("u-1"), answered()], kind), null, kind);
	});
	it("a waiting pause comes first, with its replies, in any session", () => {
		assert.deepEqual(continueOfferOf([user("u-1"), ...paused()], "teach"), { messageId: "a-p-1", replies: ["Why is it π?", "Show an example"], fallback: false });
		assert.equal(continueOfferOf([user("u-1"), ...paused()], "practice")?.fallback, false);
	});
	it("not after a failed, stopped or cut-off reply, nor while the turn still owes a step", () => {
		for (const stopReason of ["error", "aborted", "length"]) assert.equal(continueOfferOf([user("u-1"), answered("a-1", stopReason)], "teach"), null, stopReason);
		const working = [user("u-1"), assistant("a-1", [{ type: "toolCall", id: "c-1", name: "calculate", arguments: {} }]), toolResult("c-1", "calculate")];
		assert.equal(continueOfferOf(working, "teach"), null);
	});
	it("ends once anything comes in; neutral markers don't count", () => {
		assert.equal(continueOfferOf([answered(), user("u-2")], "teach"), null);
		assert.equal(continueOfferOf([answered(), marker("c-1", "segment-continue")], "teach"), null);
		assert.equal(continueOfferOf([answered(), marker("j-1", "subagent-steer")], "teach"), null);
		assert.equal(continueOfferOf([answered(), marker("s-1", "side-question"), marker("t-1", "todo-reminder")], "ask")?.messageId, "a-1");
	});
	it("a clean final send_to_user ends the turn too; a failed one or an open question in its batch does not", () => {
		assert.equal(continueOfferOf([user("u-1"), ...delivered(true)], "ask")?.messageId, "a-s");
		assert.equal(continueOfferOf([user("u-1"), ...delivered(true, true)], "ask"), null);
		assert.equal(continueOfferOf([user("u-1"), ...delivered(false)], "ask"), null);
		const withQuestion = [user("u-1"), assistant("a-q", [
			{ type: "toolCall", id: "q-1", name: "quiz", arguments: { type: "predict", question: "Which is wider?" } },
			{ type: "toolCall", id: "s-1", name: "send_to_user", arguments: { message: "Step one.", end_turn: true } },
		]), toolResult("s-1", "send_to_user")];
		assert.equal(continueOfferOf(withQuestion, "teach"), null);
	});
	it("the continue input takes it, and tells the model to pause next time", () => {
		const appends = inputAppends({ kind: "teach", messages: [user("u-1"), answered()] }, { type: "continue-segment" });
		const appended = appends.at(-1) as LhMessage & { customType: string; content: string };
		assert.equal(appended.customType, "segment-continue");
		assert.equal(appended.content, SEGMENT_CONTINUE_FALLBACK_TEXT);
		assert.match(appended.content, /`pause`/);
		assert.equal(nativeInputCause(appended, []), "learner");
		assert.throws(() => inputAppends({ kind: "practice", messages: [user("u-1"), answered()] }, { type: "continue-segment" }), ChatInputError);
	});
	it("an auto session follows its mode", () => {
		assert.equal(inputAppends({ kind: "auto", messages: [user("u-1"), answered()] }, { type: "continue-segment" }).length, 1, "no mode loaded reads as ask");
	});
});

describe("a reload after a deliberate end owes no continuation", () => {
	const delivered = (id: string, endTurn: boolean | undefined, isError = false): LhMessage[] => [
		assistant(`a-${id}`, [{ type: "toolCall", id, name: "send_to_user", arguments: { message: "Answer.", ...(endTurn === undefined ? {} : { end_turn: endTurn }) } }]),
		{ id: `r-${id}`, role: "toolResult", toolCallId: id, toolName: "send_to_user", content: [{ type: "text", text: "Delivered." }], details: undefined, isError, timestamp: 0 } as unknown as LhMessage,
	];
	it("a clean pause waits for the learner", () => {
		assert.equal(needsContinuation([user("u-1"), ...paused()]), false);
		assert.equal(needsContinuation([user("u-1"), ...paused("p-1", ["x"], true)]), true, "a failed pause still owes its retry");
	});
	it("a clean final send_to_user (end_turn) ended the turn; without the flag the closing step is still owed", () => {
		assert.equal(needsContinuation([user("u-1"), ...delivered("s-1", true)]), false);
		assert.equal(needsContinuation([user("u-1"), ...delivered("s-1", true, true)]), true);
		assert.equal(needsContinuation([user("u-1"), ...delivered("s-1", undefined)]), true);
	});
});

describe("the continue input", () => {
	it("parses and appends the learner's continue marker under a waiting pause", () => {
		const input = parseChatInput({ type: "continue-segment" });
		assert.deepEqual(input, { type: "continue-segment" });
		const appends = inputAppends({ kind: "teach", messages: [user("u-1"), ...paused()] }, input);
		assert.equal(appends.length, 1);
		const appended = appends[0] as LhMessage & { customType: string; content: string };
		assert.equal(appended.customType, "segment-continue");
		assert.equal(appended.content, SEGMENT_CONTINUE_TEXT);
		assert.equal(nativeInputCause(appended, []), "learner");
		const llm = toLlmMessages([appended]);
		assert.equal(llm.length, 1);
		assert.match(JSON.stringify(llm[0]), /\[CONTINUE\]/);
	});
	it("is refused with no pause waiting", () => {
		assert.throws(() => inputAppends({ kind: "teach", messages: [user("u-1")] }, { type: "continue-segment" }), ChatInputError);
		assert.throws(() => inputAppends({ kind: "ask", messages: [...paused(), user("u-2")] }, { type: "continue-segment" }), /paused explanation/);
	});
	it("draws a divider and no bubble, and the pause call draws no row", () => {
		const messages = [user("u-1"), ...paused(), ...inputAppends({ kind: "teach", messages: [user("u-1"), ...paused()] }, { type: "continue-segment" })];
		const view = projectView(messages);
		const continued = view.at(-1)!;
		assert.equal(continued.role, "user");
		assert.deepEqual(continued.parts.map((part) => part.type), ["data-segment-continue"]);
		const pausePart = view.flatMap((message) => message.parts).find((part) => part.type === "tool-pause")!;
		assert.ok(pausePart);
		const ctx = { reserved: new Set<string>(), customRenderers: new Set<string>(), dispatched: () => false, stepCarries: () => false, checksAt: () => undefined, malformed: () => false, laterQuestion: false };
		assert.equal(runRole(pausePart, 0, ctx), "glue");
	});
});

describe("the composer's Enter under a pause", () => {
	it("continues on an empty composer, sends when there is text, and stops while busy", () => {
		assert.equal(enterAction({ busy: false, canSend: false, hasContent: false, continueSegment: true }), "continue");
		assert.equal(enterAction({ busy: false, canSend: true, hasContent: true, continueSegment: true }), "send");
		assert.equal(enterAction({ busy: true, canSend: false, hasContent: false, continueSegment: true }), "stop");
		assert.equal(enterAction({ busy: false, canSend: false, hasContent: false }), "none");
	});
});

describe("the pause tool", () => {
	function scripted(steps: Parameters<ReturnType<typeof createFauxCore>["setResponses"]>[0]) {
		const faux = createFauxCore({});
		faux.setResponses(steps);
		let calls = 0;
		const engine: PiEngine = { model: faux.getModel(), streamFn: (model, context, options) => { calls++; return faux.streamSimple(model, context, options); } };
		return { engine, calls: () => calls };
	}

	it("ends the turn after the part, even beside another call", async () => {
		const id = chatStore.createChat("ask", "ask").id;
		const { engine, calls } = scripted([
			fauxAssistantMessage([fauxText("Step one: the phase flips at the denser medium."), fauxToolCall("ls", { path: "." }, { id: "l-1" }), fauxToolCall(PAUSE_TOOL, { replies: ["Why does it flip?"] }, { id: "p-1" })], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxText("This reply must not be requested.")]),
		]);
		const agent = createAskAgent({ chatId: id }, { engine, chatId: id });
		await agent.prompt("Explain half-wave loss.");
		assert.equal(calls(), 1, "the run stops at the pause");
		const result = agent.state.messages.find((message) => message.role === "toolResult" && message.toolName === PAUSE_TOOL) as { isError?: boolean } | undefined;
		assert.equal(result?.isError, false);
	});

	it("a malformed call is an error the model retries in the same turn", async () => {
		const id = chatStore.createChat("ask", "ask").id;
		const { engine, calls } = scripted([
			fauxAssistantMessage([fauxText("Step one."), fauxToolCall(PAUSE_TOOL, { replies: [] }, { id: "p-1" })], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxToolCall(PAUSE_TOOL, { replies: ["Example?"] }, { id: "p-2" })], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxText("This reply must not be requested.")]),
		]);
		await createAskAgent({ chatId: id }, { engine, chatId: id }).prompt("Explain half-wave loss.");
		assert.equal(calls(), 2);
	});

	it("is a tool of the prober, the teacher and ask (so auto), never practice", () => {
		const chatId = chatStore.createChat("teach").id;
		const teacher = createTeacherTools({ chatId, chatStore, jobStore: {} as never, spawn: () => {} } as never);
		assert.ok(PAUSE_TOOL in teacher);
		const prober = createProberTools({ chatId, chatStore, deliver: () => {}, jobStore: {} as never, spawn: () => {} } as never);
		assert.ok(PAUSE_TOOL in prober);
		assert.ok(!(PAUSE_TOOL in practiceTools({ chatId, chatStore } as never)));
	});

	it("is taught to the agents that have it, and only to them", () => {
		for (const agent of ["teacher", "prober", "ask", "auto"] as const) assert.match(composeInstructions(agent), /## Explaining in parts/, agent);
		for (const agent of ["practice", "intake"] as const) assert.doesNotMatch(composeInstructions(agent), /## Explaining in parts/, agent);
		assert.doesNotMatch(composeModeInstructions("teach"), /## Explaining in parts/, "the auto base already carries it");
		assert.match(CRAM_PACING_TEXT, /explanation comes in parts/);
	});
});
