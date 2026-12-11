import React, { act } from "react";
(globalThis as Record<string, unknown>).React = React;
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { Chat } from "../components/chat.tsx";
import { KeyboardShortcuts } from "../components/keyboard-shortcuts.tsx";
import { type LhMessage } from "../src/core/native-messages.ts";
import type { SideChatThread } from "../src/core/index.ts";
import { mountPluginChrome } from "./helpers/plugin-chrome.tsx";
import { installSelectionStub } from "./helpers/selection-stub.ts";

// THE TRANSCRIPT'S FORKS (components/fork-fold.tsx) in the session: each
// question branched off a segment is a fold under that segment; the
// segment's 分叉提问 button opens an inline box whose question becomes a new
// fork, expanded; a fold opens and closes in place and saves that.

const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
const lesson = (): LhMessage[] => [
	{ id: "u-1", role: "user", content: "Explain half-wave loss.", timestamp: 1 } as unknown as LhMessage,
	{ id: "lesson", role: "assistant", api: "openai-completions", provider: "fixture", model: "fixture", timestamp: 1, stopReason: "stop", usage,
		content: [{ type: "text", text: "Reflection off a denser medium flips the phase by half a wave." }] } as unknown as LhMessage,
];
const fork = (id: string, question: string, open: boolean, answer?: string): SideChatThread => ({
	id, anchor: { messageId: "lesson", partId: "lesson-t0", blockIndex: 0, blockText: "Segment" }, open, createdAt: `2026-12-11T00:00:0${id.at(-1)}Z`,
	messages: [{ id: `q_${id}`, role: "user", text: question, at: "2026-12-11T00:00:00Z" },
		...(answer ? [{ id: `a_${id}`, role: "assistant" as const, text: answer, at: "2026-12-11T00:00:01Z" }] : [])],
});

interface Fixture { document: Document; requests: { url: string; method: string; body: Record<string, unknown> }[]; close(): Promise<void> }
let open: Fixture | undefined;
afterEach(async () => { await open?.close(); open = undefined; });

async function mount(threads: SideChatThread[], answer?: (body: Record<string, unknown>) => Response): Promise<Fixture> {
	const record = lesson();
	function Session() {
		return <><KeyboardShortcuts /><Chat chatId="one" title="Synthetic lesson" kind="ask" initialMessages={record} initialConfigured /></>;
	}
	const savedObserver = Object.getOwnPropertyDescriptor(globalThis, "ResizeObserver");
	const savedIntersection = Object.getOwnPropertyDescriptor(globalThis, "IntersectionObserver");
	Object.assign(globalThis, { ResizeObserver: class { observe() {} unobserve() {} disconnect() {} }, IntersectionObserver: class { observe() {} unobserve() {} disconnect() {} } });
	const requests: Fixture["requests"] = [];
	const fixture = await mountPluginChrome({ activate() {} }, <Session />, {
		pathname: "/chat/one",
		prepareDom(dom) {
			const prototype = dom.window.HTMLElement.prototype;
			const saved = [[dom.window, "location"], [prototype, "getAnimations"], [prototype, "animate"], [prototype, "scrollIntoView"]]
				.map(([object, key]) => ({ object: object as object, key: key as string, descriptor: Object.getOwnPropertyDescriptor(object, key as string) }));
			Object.defineProperty(dom.window, "location", { configurable: true, value: new URL("http://fixture/chat/one") });
			Object.defineProperty(prototype, "getAnimations", { configurable: true, value: () => [] });
			Object.defineProperty(prototype, "animate", { configurable: true, value: () => ({ cancel() {}, finish() {}, addEventListener() {}, finished: Promise.resolve(), onfinish: null }) });
			Object.defineProperty(prototype, "scrollIntoView", { configurable: true, value() {} });
			const selection = installSelectionStub(dom.window as unknown as Window & typeof globalThis, dom.document as unknown as Document);
			return () => {
				selection.restore();
				for (const { object, key, descriptor } of saved) { if (descriptor) Object.defineProperty(object, key, descriptor); else Reflect.deleteProperty(object, key); }
			};
		},
		fetch: async (input, init) => {
			const url = String(input);
			const method = init?.method ?? "GET";
			const body = typeof init?.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : {};
			if (method !== "GET") requests.push({ url, method, body });
			if (url === "/api/chats/one/side-chats" && method === "POST") return answer!(body);
			if (url.startsWith("/api/chats/one/side-chats/") && method === "PATCH") return Response.json({ ok: true });
			if (url === "/api/chats/one/side-chats") return Response.json({ threads, answering: {} });
			if (url === "/api/chats/one/stream") return new Response("data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
			if (url === "/api/models") return Response.json({ providers: [{ id: "fixture", keyPresent: true }], models: [], slots: { strong: { model: "fixture:m" }, cheap: { model: "fixture:m" }, vision: { model: "fixture:m" } } });
			if (url === "/api/settings") return Response.json({});
			if (url === "/api/chats/one") return Response.json({ id: "one", messages: record });
			if (url.startsWith("/api/chats/one/question-assist")) return Response.json({ entries: [] });
			if (url === "/api/jobs?chatId=one") return Response.json({ jobs: [], turnInFlight: false });
			return Response.json({}, { status: 404 });
		},
	});
	open = {
		document: fixture.document, requests,
		async close() {
			await fixture.close();
			if (savedObserver) Object.defineProperty(globalThis, "ResizeObserver", savedObserver); else Reflect.deleteProperty(globalThis, "ResizeObserver");
			if (savedIntersection) Object.defineProperty(globalThis, "IntersectionObserver", savedIntersection); else Reflect.deleteProperty(globalThis, "IntersectionObserver");
		},
	};
	return open;
}

const q = (f: Fixture, selector: string) => f.document.querySelector<HTMLElement>(selector);
const qa = (f: Fixture, selector: string) => [...f.document.querySelectorAll<HTMLElement>(selector)];
async function click(target: HTMLElement) {
	await act(async () => { target.dispatchEvent(new window.Event("click", { bubbles: true })); });
}
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); });
const settleLong = async () => { for (let i = 0; i < 12; i++) await settle(); };
async function typeArea(area: HTMLTextAreaElement, text: string) {
	await act(async () => {
		Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")!.set!.call(area, text);
		area.dispatchEvent(new window.Event("input", { bubbles: true }));
		// React's input polyfill (active under linkedom) reads the change on a key event.
		area.dispatchEvent(new window.Event("keyup", { bubbles: true }));
	});
}
const enter = (target: HTMLElement) => act(async () => {
	target.dispatchEvent(Object.assign(new window.Event("keydown", { bubbles: true, cancelable: true }), { key: "Enter", shiftKey: false, metaKey: false, ctrlKey: false, altKey: false }));
});

it("a segment's forks fold in under it, oldest first: collapsed is one line, open shows the exchange; toggling saves", async () => {
	const f = await mount([fork("side_b_2", "And on a thin film?", true, "Both faces reflect."), fork("side_a_1", "Why does it flip?", false, "The denser side pushes back.")]);
	await settleLong();
	const folds = qa(f, "[data-testid='fork']");
	assert.deepEqual(folds.map((fold) => fold.getAttribute("data-fork-id")), ["side_a_1", "side_b_2"]);
	assert.equal(folds[0]!.querySelector("[data-testid='fork-label']")!.textContent, "Fork: Why does it flip?");
	assert.equal(folds[0]!.querySelector("[data-testid='fork-body']"), null);
	assert.match(folds[1]!.querySelector("[data-testid='fork-body']")!.textContent!, /Both faces reflect/);
	assert.ok(folds[1]!.querySelector("[data-testid='fork-follow-up']"), "an open fork takes follow-ups");
	assert.ok(q(f, "[data-testid='fork-button'][data-side-segment-id='lesson']"), "the segment still offers a new fork");

	await click(folds[0]!.querySelector<HTMLElement>("[data-testid='fork-toggle']")!);
	await settle();
	assert.match(q(f, "[data-fork-id='side_a_1'] [data-testid='fork-body']")!.textContent!, /denser side pushes back/);
	assert.deepEqual(f.requests, [{ url: "/api/chats/one/side-chats/side_a_1", method: "PATCH", body: { open: true } }]);
});

it("分叉提问 opens a box under the segment; its question becomes a new fork, expanded, and the box goes", async () => {
	const created = fork("side_c_3", "What about the transmitted ray?", true);
	const answered = { ...created, messages: [...created.messages, { id: "a_c", role: "assistant" as const, text: "It keeps its phase.", at: "" }] };
	const f = await mount([], () => new Response(new ReadableStream({ start(controller) {
		const line = (value: unknown) => controller.enqueue(new TextEncoder().encode(`${JSON.stringify(value)}\n`));
		line({ type: "thread", thread: created }); line({ type: "text", text: "It keeps" }); line({ type: "done", thread: answered });
		controller.close();
	} }), { headers: { "content-type": "application/x-ndjson" } }));
	await settleLong();
	assert.equal(q(f, "[data-testid='fork']"), null);
	await click(q(f, "[data-testid='fork-button']")!);
	await settle();
	const area = q(f, "[data-testid='fork-input'] textarea") as HTMLTextAreaElement;
	assert.ok(area, "the box opens under the segment");
	assert.equal(q(f, "[data-testid='fork-button']"), null, "in place of the button");
	await typeArea(area, "What about the transmitted ray?");
	await enter(area);
	await settleLong();
	const [ask] = f.requests.filter((request) => request.method === "POST");
	assert.equal(ask!.url, "/api/chats/one/side-chats");
	assert.equal(ask!.body.text, "What about the transmitted ray?");
	assert.equal(ask!.body.threadId, undefined, "a fork of its own");
	assert.equal((ask!.body.anchor as { messageId: string }).messageId, "lesson");
	assert.equal(q(f, "[data-testid='fork-input']"), null, "the box goes once the fork is open");
	const fold = q(f, "[data-fork-id='side_c_3']")!;
	assert.ok(fold, "the new fork folds in under its segment");
	assert.match(fold.querySelector("[data-testid='fork-body']")!.textContent!, /It keeps its phase/);
	assert.ok(q(f, "[data-testid='fork-button']"), "the button is back for the next question");
});

it("Esc in a new fork's box cancels it without aborting anything else", async () => {
	const f = await mount([]);
	await settleLong();
	await click(q(f, "[data-testid='fork-button']")!);
	await settle();
	const area = q(f, "[data-testid='fork-input'] textarea")!;
	await act(async () => { area.dispatchEvent(Object.assign(new window.Event("keydown", { bubbles: true, cancelable: true }), { key: "Escape" })); });
	await settle();
	assert.equal(q(f, "[data-testid='fork-input']"), null);
	assert.ok(q(f, "[data-testid='fork-button']"));
	assert.deepEqual(f.requests.filter((request) => request.url === "/api/chat"), []);
});
