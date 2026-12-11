/**
 * THE MOCK QUIZ (finals-week plan #13), core and server: the request input
 * and its learner marker, the set that answers it, what the model reads,
 * the mock facts each answer keeps, and a turn through the composition
 * root. Isolated LH_DATA_DIR; app imports are dynamic, after the seam.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, describe, it } from "node:test";
import { createFauxCore, fauxAssistantMessage, fauxText } from "@earendil-works/pi-ai";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "lh-mock-quiz-"));
process.env.LH_DATA_DIR = TMP;
process.env.LH_AUTH_FILE = path.join(TMP, "auth.json");
fs.writeFileSync(process.env.LH_AUTH_FILE, "{}\n");
process.env.OPENROUTER_API_KEY ??= "test-key-presence-gate";

import type { PiEngine } from "../src/agent/models.ts";
import type { LhMessage } from "../src/core/native-messages.ts";
import type { QuestionAnswerData } from "../src/core/question-core.ts";
const { chatStore } = await import("../src/store/chats.ts");
const { jobStore } = await import("../src/store/jobs.ts");
const { handleChatRequest } = await import("../src/server/chat-handler.ts");
const { runningTurn } = await import("../src/server/turn-runs.ts");
const { createProberAgent } = await import("../src/agent/teacher-agent.ts");
const { inputAppends, parseChatInput, parseDismissInput } = await import("../src/core/input-events.ts");
const { newAnswerResult, newUserMessage, toLlmMessages } = await import("../src/core/native-messages.ts");
const { projectView } = await import("../src/core/view.ts");
const { compactAnswerForModel, dismissedAnswer } = await import("../src/core/question-core.ts");
const { formatClock, mockQuizApplies, mockQuizFor, newMockQuizMessage, readMockQuizAnswerMeta, readMockQuizRequest } = await import("../src/core/mock-quiz.ts");

after(() => fs.rmSync(TMP, { recursive: true, force: true }));

const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
const assistant = (id: string, content: unknown[]): LhMessage => ({ id, role: "assistant", api: "openai-completions", provider: "fixture", model: "fixture", timestamp: 1, stopReason: "toolUse", usage, content } as unknown as LhMessage);
const probe = (id: string) => ({ type: "toolCall", id, name: "probe", arguments: { question: `Question ${id}?`, options: [{ label: "A", value: "a" }, { label: "B", value: "b" }], correctAnswer: "a", explanation: "Fixture" } });

describe("the request", () => {
	it("takes 5–10 questions and an optional whole-minute limit", () => {
		assert.deepEqual(readMockQuizRequest({ count: 8, minutes: 15 }), { count: 8, minutes: 15 });
		assert.deepEqual(readMockQuizRequest({ count: 5 }), { count: 5 });
		assert.deepEqual(readMockQuizRequest({ count: 5, minutes: 0 }), { count: 5 });
		for (const bad of [{ count: 4 }, { count: 11 }, { count: 6.5 }, { count: "6" }, { count: 6, minutes: -1 }, { count: 6, minutes: 2.5 }, { count: 6, minutes: 500 }, null]) {
			assert.equal(readMockQuizRequest(bad), null, JSON.stringify(bad));
		}
		assert.deepEqual(parseChatInput({ type: "mock-quiz", count: 10, minutes: 30 }), { type: "mock-quiz", count: 10, minutes: 30 });
		assert.throws(() => parseChatInput({ type: "mock-quiz", count: 12 }), /count of 5–10/);
	});

	it("appends the learner marker in teaching and auto sessions with nothing open", () => {
		const [marker] = inputAppends({ messages: [] }, { type: "mock-quiz", count: 8, minutes: 15 }) as unknown as [{ role: string; customType: string; content: string; details: unknown; display: boolean }];
		assert.equal(marker.customType, "mock-quiz");
		assert.deepEqual(marker.details, { count: 8, minutes: 15 });
		assert.equal(marker.display, true);
		assert.match(marker.content, /^\[MOCK QUIZ\]/);
		assert.match(marker.content, /exactly 8 question calls/);
		assert.match(marker.content, /15-minute time limit/);
		assert.match(newMockQuizMessage({ count: 5 }).content, /5 questions, untimed/);
		assert.equal(inputAppends({ messages: [], kind: "auto" }, { type: "mock-quiz", count: 5 }).length, 1);
		assert.deepEqual([undefined, "teach", "auto", "practice", "ask", "intake"].map((k) => mockQuizApplies(k as never)), [true, true, true, false, false, false]);
	});

	it("400s in sessions without question tools and while a question is open", () => {
		assert.throws(() => inputAppends({ messages: [], kind: "practice" }, { type: "mock-quiz", count: 5 }), /teaching-session/);
		assert.throws(() => inputAppends({ messages: [], kind: "ask" }, { type: "mock-quiz", count: 5 }), /teaching-session/);
		assert.throws(() => inputAppends({ messages: [assistant("a", [probe("p1")])] }, { type: "mock-quiz", count: 5 }), /open question/);
	});

	it("shows as its own line and reaches the model as the instruction text", () => {
		const marker = newMockQuizMessage({ count: 6, minutes: 10 });
		const view = projectView([marker]);
		assert.deepEqual(view.map((m) => m.parts.map((p) => [p.type, (p as { data?: unknown }).data])), [[["data-mock-quiz", { count: 6, minutes: 10 }]]]);
		const llm = toLlmMessages([marker as never]);
		assert.equal(llm.length, 1);
		assert.equal(llm[0]!.role, "user");
		assert.match(JSON.stringify(llm[0]!.content), /\[MOCK QUIZ\] The learner asked for a mock quiz: 6 questions/);
	});
});

describe("the set that answers it", () => {
	const request = { ...newMockQuizMessage({ count: 5, minutes: 10 }), id: "req" };
	it("is the set posed in the turn the request started, even after other tool steps", () => {
		const loadResult = { id: "lr", role: "toolResult", toolCallId: "load", toolName: "load_teach_mode", content: [{ type: "text", text: "ok" }], details: {}, isError: false, timestamp: 1 } as unknown as LhMessage;
		const messages = [request, assistant("load", [{ type: "toolCall", id: "load", name: "load_teach_mode", arguments: {} }]), loadResult, assistant("set", [probe("p1"), probe("p2")])];
		assert.deepEqual(mockQuizFor(messages, "set"), { count: 5, minutes: 10, requestId: "req" });
	});

	it("is no mock once the learner spoke or answered after the request", () => {
		assert.equal(mockQuizFor([request, newUserMessage("actually, explain it first"), assistant("set", [probe("p1"), probe("p2")])], "set"), null);
		const answered = newAnswerResult("p0", "probe", { kind: "quiz", questionText: "Q", dontKnow: false, answers: [{ index: 0, label: "A" }], answeredAt: "2026-12-11T00:00:00.000Z" } as QuestionAnswerData);
		assert.equal(mockQuizFor([request, assistant("first", [probe("p0")]), answered, assistant("set", [probe("p1"), probe("p2")])], "set"), null);
		assert.equal(mockQuizFor([assistant("set", [probe("p1"), probe("p2")])], "set"), null);
	});
});

describe("the mock's facts on each answer", () => {
	const meta = { startedAt: "2026-12-11T10:00:00.000Z", submittedAt: "2026-12-11T10:07:30.000Z", minutes: 10, flagged: true };
	it("survive the answer and dismissal parsers only when well-formed", () => {
		const answer = { kind: "quiz", questionText: "Q", dontKnow: false, answers: [], answeredAt: meta.submittedAt };
		const parsed = parseChatInput({ type: "answer", toolCallId: "p1", answer: { ...answer, mock: { ...meta, extra: "x", timedOut: "yes" } } }) as { answer: QuestionAnswerData };
		assert.deepEqual(parsed.answer.mock, meta);
		const junk = parseChatInput({ type: "answer", toolCallId: "p1", answer: { ...answer, mock: { startedAt: "soon" } } }) as { answer: QuestionAnswerData };
		assert.ok(!("mock" in junk.answer));
		const dismissal = parseDismissInput({ type: "dismiss", toolCallId: "p2", answer: { ...dismissedAnswer("quiz", "Q"), mock: { ...meta, flagged: false, timedOut: true } } });
		assert.deepEqual((dismissal as { answer: QuestionAnswerData }).answer.mock, { startedAt: meta.startedAt, submittedAt: meta.submittedAt, minutes: 10, timedOut: true });
		assert.equal(readMockQuizAnswerMeta({ startedAt: meta.startedAt }), undefined);
	});

	it("tell the model which answers he flagged and which went unanswered", () => {
		const answered = compactAnswerForModel({ kind: "quiz", questionText: "Q", dontKnow: false, answers: [{ index: 0, label: "A" }], correct: false, confidence: 80, mock: meta, answeredAt: meta.submittedAt } as QuestionAnswerData);
		assert.equal(answered.flaggedAsUnsure, true);
		assert.ok(!("mock" in answered), "the timing stays out of the model's view");
		assert.deepEqual(compactAnswerForModel({ ...dismissedAnswer("quiz", "Q"), mock: meta }), { kind: "quiz", dismissed: true, unansweredInMockQuiz: true });
		assert.deepEqual(compactAnswerForModel(dismissedAnswer("quiz", "Q")), { kind: "quiz", dismissed: true });
	});

	it("format the clock", () => {
		assert.equal(formatClock(0), "00:00");
		assert.equal(formatClock(7.5 * 60_000), "07:30");
		assert.equal(formatClock(-5), "00:00");
		assert.equal(formatClock(3_725_000), "1:02:05");
	});
});

describe("a mock request through the turn", () => {
	it("records the marker and the teacher reads the instruction", async () => {
		const chat = chatStore.createChat("Op-amps");
		chatStore.saveSettings(chat.id, { model: { provider: "openrouter", id: "z-ai/glm-5.3-flash" } });
		const faux = createFauxCore({});
		faux.setResponses([fauxAssistantMessage([fauxText("Here it comes.")])]);
		let lastUser = "";
		const engine: PiEngine = {
			model: faux.getModel(),
			streamFn: (model, context, options) => {
				const user = [...context.messages].reverse().find((m) => (m as { role: string }).role === "user");
				lastUser = JSON.stringify((user as { content?: unknown } | undefined)?.content ?? "");
				return faux.streamSimple(model, context, options);
			},
		};
		const ack = await handleChatRequest(new Request("http://test/api/chat", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ chatId: chat.id, input: { type: "mock-quiz", count: 7, minutes: 20 } }),
		}), (opts) => createProberAgent({ chatId: chat.id, chatStore, deliver: () => {}, jobStore, spawn: () => {} }, { engine, messages: opts.messages, sessionContext: opts.sessionContext }));
		assert.equal(ack.status, 200, await ack.clone().text());
		const handle = runningTurn(chat.id);
		if (handle) await new Response(handle.subscribe()).text();
		const marker = chatStore.getChat(chat.id)!.messages.find((m) => m.role === "custom") as { customType: string; details: unknown } | undefined;
		assert.equal(marker?.customType, "mock-quiz");
		assert.deepEqual(marker?.details, { count: 7, minutes: 20 });
		assert.match(lastUser, /\[MOCK QUIZ\].*7 questions, with a 20-minute time limit/);
	});

	it("refuses a practice session honestly", async () => {
		const chat = chatStore.createChat("Drills", "practice");
		chatStore.saveSettings(chat.id, { model: { provider: "openrouter", id: "z-ai/glm-5.3-flash" } });
		const res = await handleChatRequest(new Request("http://test/api/chat", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ chatId: chat.id, input: { type: "mock-quiz", count: 5 } }),
		}), () => { throw new Error("no agent for a refused input"); });
		assert.equal(res.status, 400);
	});
});
