import React, { act } from "react";
(globalThis as Record<string, unknown>).React = React;
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { Chat } from "../components/chat.tsx";
import { KeyboardShortcuts } from "../components/keyboard-shortcuts.tsx";
import { useInteractionLayers, type InteractionLayersController } from "../components/interaction-layers.tsx";
import { danglingQuestionOf, newAnswerResult, type LhMessage } from "../src/core/native-messages.ts";
import { newMockQuizMessage } from "../src/core/mock-quiz.ts";
import type { QuestionAnswerData } from "../src/core/index.ts";
import { mountPluginChrome } from "./helpers/plugin-chrome.tsx";

// THE MOCK QUIZ IN THE DOCK (finals-week plan #13): the set that answers a
// mock request opens at once, without hints or the ask box, with a clock,
// a flag per question and a hand-in that sends everything — unanswered
// questions as skips — each answer carrying the mock's facts; the
// answered set then heads with the result card. The countdown hands in by
// itself when it runs out while the session is open.

const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
const assistant = (id: string, content: unknown[]): LhMessage => ({ id, role: "assistant", api: "openai-completions", provider: "fixture", model: "fixture", timestamp: 1, stopReason: "toolUse", usage, content } as unknown as LhMessage);
const quiz = (question: string) => ({
	type: "check", nodeId: "n1", question,
	options: [{ label: "Clockwise", value: "cw" }, { label: "Counter-clockwise", value: "ccw" }], correctAnswer: "cw", explanation: "Fixture",
});

/** A teaching session where the learner asked for a mock and the teacher posed it. */
function mockSet(minutes?: number): LhMessage[] {
	return [
		assistant("probe", [{ type: "toolCall", id: "pd", name: "probe_done", arguments: {} }]),
		{ id: "probe-result", role: "toolResult", toolCallId: "pd", toolName: "probe_done", content: [{ type: "text", text: "ok" }], details: { ok: true }, isError: false, timestamp: 1 } as unknown as LhMessage,
		assistant("lesson", [{ type: "text", text: "Lesson prose about current." }]),
		{ ...newMockQuizMessage({ count: 5, ...(minutes ? { minutes } : {}) }), id: "mock-request" },
		assistant("mock", [{ type: "text", text: "Here is your mock quiz." },
			{ type: "toolCall", id: "q1", name: "quiz", arguments: quiz("First: which way does the current flow?") },
			{ type: "toolCall", id: "q2", name: "quiz", arguments: quiz("Second: and after the switch?") },
			{ type: "toolCall", id: "q3", name: "quiz", arguments: quiz("Third: and in the loop?") }]),
	];
}

interface Fixture {
	document: Document; controller: () => InteractionLayersController;
	posts: { url: string; body: { input?: Record<string, unknown> }; at: number }[];
	/** A continue that reached the server while a question was still open. */
	earlyContinues: number;
	close(): Promise<void>;
}
let open: Fixture | undefined;
afterEach(async () => { await open?.close(); open = undefined; });

async function mount(messages: LhMessage[], storage: Record<string, string> = {}): Promise<Fixture> {
	let controller!: InteractionLayersController;
	const record = [...messages];
	const toolOf = (id: string) => {
		for (const m of record) if (m.role === "assistant") for (const block of m.content) if (block.type === "toolCall" && block.id === id) return block.name;
		return "quiz";
	};
	function Session() {
		controller = useInteractionLayers();
		return <><KeyboardShortcuts /><Chat chatId="one" title="Synthetic lesson" kind="teach" initialMessages={messages} initialConfigured /></>;
	}
	const savedObserver = Object.getOwnPropertyDescriptor(globalThis, "ResizeObserver");
	const savedIntersection = Object.getOwnPropertyDescriptor(globalThis, "IntersectionObserver");
	Object.assign(globalThis, { ResizeObserver: class { observe() {} unobserve() {} disconnect() {} }, IntersectionObserver: class { observe() {} unobserve() {} disconnect() {} } });
	const posts: Fixture["posts"] = [];
	const fixture = await mountPluginChrome({ activate() {} }, <Session />, {
		pathname: "/chat/one",
		prepareDom(dom) {
			const prototype = dom.window.HTMLElement.prototype;
			const saved = [[dom.window, "location"], [dom.window, "localStorage"], [prototype, "getAnimations"], [prototype, "animate"], [prototype, "scrollIntoView"]]
				.map(([object, key]) => ({ object: object as object, key: key as string, descriptor: Object.getOwnPropertyDescriptor(object, key as string) }));
			const values = new Map<string, string>(Object.entries(storage));
			Object.defineProperty(dom.window, "location", { configurable: true, value: new URL("http://fixture/chat/one") });
			Object.defineProperty(dom.window, "localStorage", { configurable: true, value: { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) } });
			Object.defineProperty(prototype, "getAnimations", { configurable: true, value: () => [] });
			Object.defineProperty(prototype, "animate", { configurable: true, value: () => ({ cancel() {}, finish() {}, addEventListener() {}, finished: Promise.resolve(), onfinish: null }) });
			Object.defineProperty(prototype, "scrollIntoView", { configurable: true, value() {} });
			return () => {
				for (const { object, key, descriptor } of saved) { if (descriptor) Object.defineProperty(object, key, descriptor); else Reflect.deleteProperty(object, key); }
			};
		},
		fetch: async (input, init) => {
			const url = String(input);
			const body = typeof init?.body === "string" ? JSON.parse(init.body) as { input?: Record<string, unknown> } : {};
			if (init?.method === "POST") posts.push({ url, body, at: Date.now() });
			if (url === "/api/chat" && init?.method === "POST") {
				const event = body.input!;
				if (event.type === "answer") record.push(newAnswerResult(String(event.toolCallId), toolOf(String(event.toolCallId)), event.answer as QuestionAnswerData));
				if (event.type === "continue" && danglingQuestionOf(record) !== null) open!.earlyContinues++;
				if (event.type === "continue" || danglingQuestionOf(record) === null) record.push({ ...assistant(`reply-${record.length}`, [{ type: "text", text: "Teacher reply." }]), stopReason: "stop" } as LhMessage);
				return Response.json({ ok: true });
			}
			if (url === "/api/chats/one/dismiss") {
				const event = body.input!;
				// A slow dismissal: the set's continue must wait for it.
				await new Promise((resolve) => setTimeout(resolve, 25));
				record.push(newAnswerResult(String(event.toolCallId), toolOf(String(event.toolCallId)), event.answer as QuestionAnswerData));
				return Response.json({ ok: true });
			}
			if (url === "/api/chats/one/stream") return new Response("data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
			if (url === "/api/models") return Response.json({ providers: [{ id: "fixture", keyPresent: true }], models: [], slots: { strong: { model: "fixture:m" }, cheap: { model: "fixture:m" }, vision: { model: "fixture:m" } } });
			if (url === "/api/settings") return Response.json({});
			if (url === "/api/chats/one") return Response.json({ id: "one", messages: record });
			if (url === "/api/chats/one/side-chats") return Response.json({ threads: [] });
			if (url.startsWith("/api/chats/one/question-assist")) return Response.json({ entries: [] });
			if (url === "/api/jobs?chatId=one") return Response.json({ jobs: [], turnInFlight: false });
			return Response.json({}, { status: 404 });
		},
	});
	open = {
		document: fixture.document, controller: () => controller, posts, earlyContinues: 0,
		async close() {
			await fixture.close();
			if (savedObserver) Object.defineProperty(globalThis, "ResizeObserver", savedObserver); else Reflect.deleteProperty(globalThis, "ResizeObserver");
			if (savedIntersection) Object.defineProperty(globalThis, "IntersectionObserver", savedIntersection); else Reflect.deleteProperty(globalThis, "IntersectionObserver");
		},
	};
	return open;
}

const q = <T extends Element = HTMLElement>(f: Fixture, selector: string) => f.document.querySelector<T & HTMLElement>(selector);
const qa = (f: Fixture, selector: string) => [...f.document.querySelectorAll<HTMLElement>(selector)];
async function click(target: HTMLElement) {
	await act(async () => { target.dispatchEvent(new window.Event("click", { bubbles: true })); });
}
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); });
const settleLong = async () => { for (let i = 0; i < 12; i++) await settle(); };
const option = (f: Fixture, index: number) => q(f, `[data-testid='question-dock'] [data-kbdrow='${index}']`)!;
async function press(f: Fixture) {
	await act(async () => { q(f, "[data-testid='question-dock'] form")!.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true })); });
}
const answerPosts = (f: Fixture) => f.posts.filter((post) => post.url === "/api/chat" || post.url === "/api/chats/one/dismiss").map((post) => `${post.body.input?.type}:${post.body.input?.toolCallId ?? ""}`);
const mockOf = (f: Fixture, toolCallId: string) => (f.posts.find((post) => post.body.input?.toolCallId === toolCallId)?.body.input?.answer as QuestionAnswerData | undefined)?.mock;

it("the mock set opens at once with its clock, flags and hand-in; no hints or ask box; hand-in sends every question with the mock's facts", async () => {
	const f = await mount(mockSet(10));
	await settleLong();
	assert.equal(q(f, "[data-testid='teach-check-reveal']"), null, "a mock skips the check's reveal");
	assert.ok(q(f, "[data-testid='mock-quiz-bar']"), "the mock's controls sit in the set header");
	assert.match(q(f, "[data-testid='mock-quiz-clock']")!.textContent!, /^(10:00|09:5\d) left$/);
	assert.equal(q(f, "[data-testid='question-ask-box']"), null, "no ask box in a mock");
	assert.match(q(f, "[data-testid='mock-quiz-line']")!.textContent!, /Mock quiz · 5 questions · 10 min/);

	// Flag the first question, answer it and move on.
	await click(q(f, "[data-testid='mock-quiz-flag']")!);
	assert.equal(q(f, "[data-testid='mock-quiz-flag']")!.getAttribute("aria-pressed"), "true");
	assert.equal(qa(f, "[data-testid='question-set-dot']")[0]!.dataset.flagged, "true");
	await click(option(f, 0));
	await press(f);
	await settle();
	assert.equal(q(f, "[data-testid='question-set-position']")!.textContent, "2 / 3");
	assert.deepEqual(answerPosts(f), [], "nothing goes before the hand-in");

	// Hand in with one other question unanswered: a second press confirms.
	const handIn = () => q<HTMLButtonElement>(f, "[data-testid='mock-quiz-hand-in']")!;
	await click(handIn());
	assert.match(handIn().textContent!, /1 unanswered/);
	assert.deepEqual(answerPosts(f), []);
	await click(handIn());
	await settleLong();
	assert.deepEqual(answerPosts(f), ["answer:q1", "dismiss:q2", "dismiss:q3", "continue:"], "every question goes, the rest as skips, and the teacher replies once");
	assert.equal(f.earlyContinues, 0, "the closing continue waits for the skips to land");
	const first = mockOf(f, "q1")!;
	assert.equal(first.minutes, 10);
	assert.equal(first.flagged, true);
	assert.ok(Date.parse(first.submittedAt) >= Date.parse(first.startedAt));
	assert.equal(mockOf(f, "q2")!.flagged, undefined);
	assert.equal(mockOf(f, "q3")!.timedOut, undefined);

	// The answered set heads with the result card.
	assert.equal(q(f, "[data-testid='question-set-nav']"), null, "the set closed");
	assert.match(q(f, "[data-testid='mock-quiz-score']")!.textContent!, /1 \/ 3 correct/);
	assert.match(q(f, "[data-testid='mock-quiz-result']")!.textContent!, /2 unanswered/);
	assert.match(q(f, "[data-testid='mock-quiz-flagged']")!.textContent!, /Q1.*1 of them right/);
});

it("the countdown hands in by itself when it runs out while the session is open", async () => {
	// Two seconds left: enough for a slow mount under full-suite load, and
	// what is checked is when the hand-in went, not what the dock showed.
	const deadline = Date.now() + 2_000;
	const f = await mount(mockSet(10), { "lh-mock-run:one:mock-request": JSON.stringify({ startedAt: deadline - 10 * 60_000, flagged: ["q2"] }) });
	await settleLong();
	await act(async () => { await new Promise((resolve) => setTimeout(resolve, Math.max(0, deadline - Date.now()) + 100)); });
	await settleLong();
	assert.deepEqual(answerPosts(f), ["dismiss:q1", "dismiss:q2", "dismiss:q3"], "nothing answered: every question goes unanswered");
	assert.ok(f.posts.every((post) => post.at >= deadline), "nothing goes before the time is up");
	assert.equal(mockOf(f, "q1")!.timedOut, true);
	assert.equal(mockOf(f, "q2")!.flagged, true, "the flags come back from storage");
});

it("opened after the countdown ran out, the clock says time is up and waits for the hand-in", async () => {
	const f = await mount(mockSet(10), { "lh-mock-run:one:mock-request": JSON.stringify({ startedAt: Date.now() - 11 * 60_000, flagged: [] }) });
	await settleLong();
	assert.equal(q(f, "[data-testid='mock-quiz-clock']")!.dataset.state, "over");
	assert.match(q(f, "[data-testid='mock-quiz-clock']")!.textContent!, /Time is up/);
	assert.deepEqual(answerPosts(f), [], "no hand-in by itself after a reload");
});

it("an untimed mock counts up; a set that answers no mock request has no mock controls", async () => {
	const f = await mount(mockSet());
	await settleLong();
	assert.match(q(f, "[data-testid='mock-quiz-clock']")!.textContent!, /elapsed$/);
	await open!.close(); open = undefined;
	const plain = mockSet().filter((m) => m.id !== "mock-request");
	const g = await mount(plain);
	await settleLong();
	assert.equal(q(g, "[data-testid='mock-quiz-bar']"), null);
	assert.ok(q(g, "[data-testid='teach-check-reveal']"), "an ordinary check set keeps its reveal");
});
