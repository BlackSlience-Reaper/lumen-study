import React, { act } from "react";
(globalThis as Record<string, unknown>).React = React;
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { Chat } from "../components/chat.tsx";
import { KeyboardShortcuts } from "../components/keyboard-shortcuts.tsx";
import { type LhMessage } from "../src/core/native-messages.ts";
import { newSegmentContinueMessage, PAUSE_TOOL } from "../src/core/segments.ts";
import { mountPluginChrome } from "./helpers/plugin-chrome.tsx";

// EXPLANATIONS IN PARTS (core/segments.ts) in the session: under the part
// the teacher paused after, 继续 and its quick replies; 继续 posts the
// continue input and draws a divider, a reply goes as the learner's own
// message; once anything is sent the pause's buttons go away. Under a turn
// that ended without a pause, 继续 alone (the fallback).

const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
const assistant = (id: string, content: unknown[], stopReason = "toolUse"): LhMessage => ({ id, role: "assistant", api: "openai-completions", provider: "fixture", model: "fixture", timestamp: 1, stopReason, usage, content } as unknown as LhMessage);

function plainLesson(): LhMessage[] {
	return [
		{ id: "u-1", role: "user", content: "Why does the spread shrink like 1/sqrt(n)?", timestamp: 1 } as unknown as LhMessage,
		assistant("part-1", [{ type: "text", text: "Step one: the variance of the total is n times the variance of one pull." }], "stop"),
	];
}

function pausedLesson(): LhMessage[] {
	return [
		{ id: "u-1", role: "user", content: "Explain half-wave loss.", timestamp: 1 } as unknown as LhMessage,
		assistant("part-1", [{ type: "text", text: "Part one: reflection off a denser medium flips the phase." },
			{ type: "toolCall", id: "p-1", name: PAUSE_TOOL, arguments: { replies: ["Why does it flip?", "Show me on a film"] } }]),
		{ id: "r-1", role: "toolResult", toolCallId: "p-1", toolName: PAUSE_TOOL, content: [{ type: "text", text: "Paused." }], details: undefined, isError: false, timestamp: 1 } as unknown as LhMessage,
	];
}

interface Fixture { document: Document; posts: { url: string; body: { input?: Record<string, unknown> } }[]; close(): Promise<void> }
let open: Fixture | undefined;
afterEach(async () => { await open?.close(); open = undefined; });

async function mount(messages: LhMessage[]): Promise<Fixture> {
	const record = [...messages];
	function Session() {
		return <><KeyboardShortcuts /><Chat chatId="one" title="Synthetic lesson" kind="ask" initialMessages={messages} initialConfigured /></>;
	}
	const savedObserver = Object.getOwnPropertyDescriptor(globalThis, "ResizeObserver");
	const savedIntersection = Object.getOwnPropertyDescriptor(globalThis, "IntersectionObserver");
	Object.assign(globalThis, { ResizeObserver: class { observe() {} unobserve() {} disconnect() {} }, IntersectionObserver: class { observe() {} unobserve() {} disconnect() {} } });
	const posts: Fixture["posts"] = [];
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
			return () => {
				for (const { object, key, descriptor } of saved) { if (descriptor) Object.defineProperty(object, key, descriptor); else Reflect.deleteProperty(object, key); }
			};
		},
		fetch: async (input, init) => {
			const url = String(input);
			const body = typeof init?.body === "string" ? JSON.parse(init.body) as { input?: Record<string, unknown> } : {};
			if (init?.method === "POST") posts.push({ url, body });
			if (url === "/api/chat" && init?.method === "POST") {
				const event = body.input!;
				if (event.type === "continue-segment") record.push({ ...newSegmentContinueMessage(), id: "continued" });
				if (event.type === "text") record.push({ id: "u-2", role: "user", content: String(event.text), timestamp: 2 } as unknown as LhMessage);
				record.push(assistant(`reply-${record.length}`, [{ type: "text", text: "Part two." }], "stop"));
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
		document: fixture.document, posts,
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
const chatPosts = (f: Fixture) => f.posts.filter((post) => post.url === "/api/chat").map((post) => post.body.input);

it("under a pause: Continue and the teacher's replies; Continue posts the go-ahead, draws a divider and the buttons go", async () => {
	const f = await mount(pausedLesson());
	await settleLong();
	assert.ok(q(f, "[data-testid='segment-pause']"), "the offer sits under the paused part");
	assert.match(q(f, "[data-testid='segment-continue']")!.textContent!, /Continue/);
	assert.deepEqual(qa(f, "[data-testid='segment-reply']").map((button) => button.textContent), ["Why does it flip?", "Show me on a film"]);
	assert.equal(qa(f, "[data-testid='user-message']").length, 1, "only the learner's own question is a bubble");

	await click(q(f, "[data-testid='segment-continue']")!);
	await settleLong();
	assert.deepEqual(chatPosts(f), [{ type: "continue-segment" }]);
	assert.ok(q(f, "[data-testid='segment-divider']"), "the go-ahead draws a divider");
	assert.equal(qa(f, "[data-testid='user-message']").length, 1, "and no bubble");
	assert.equal(qa(f, "[data-testid='segment-reply']").length, 0, "the pause's replies go once the go-ahead is sent");
	assert.match(f.document.body.textContent ?? "", /Part two\./);
	assert.ok(q(f, "[data-testid='segment-continue']"), "part two ended without a pause: 继续 alone (the fallback)");
});

it("a quick reply goes as the learner's own message", async () => {
	const f = await mount(pausedLesson());
	await settleLong();
	await click(qa(f, "[data-testid='segment-reply']")[0]!);
	await settleLong();
	assert.deepEqual(chatPosts(f), [{ type: "text", text: "Why does it flip?" }]);
	assert.equal(qa(f, "[data-testid='segment-reply']").length, 0);
	assert.ok(qa(f, "[data-testid='user-message']").some((bubble) => bubble.textContent?.includes("Why does it flip?")));
});

it("Enter away from any typing surface continues", async () => {
	const f = await mount(pausedLesson());
	await settleLong();
	await act(async () => { f.document.body.dispatchEvent(Object.assign(new window.Event("keydown", { bubbles: true, cancelable: true }), { key: "Enter" })); });
	await settleLong();
	assert.deepEqual(chatPosts(f), [{ type: "continue-segment" }]);
});

it("a turn that ended without a pause: Continue alone, and it posts the go-ahead", async () => {
	const f = await mount(plainLesson());
	await settleLong();
	assert.ok(q(f, "[data-testid='segment-pause']"), "the fallback offer sits under the reply");
	assert.equal(qa(f, "[data-testid='segment-reply']").length, 0, "no quick replies of its own");
	await click(q(f, "[data-testid='segment-continue']")!);
	await settleLong();
	assert.deepEqual(chatPosts(f), [{ type: "continue-segment" }]);
	assert.ok(q(f, "[data-testid='segment-divider']"), "the go-ahead draws a divider");
	assert.equal(qa(f, "[data-testid='user-message']").length, 1, "and no bubble");
});

it("Enter continues under the fallback too", async () => {
	const f = await mount(plainLesson());
	await settleLong();
	await act(async () => { f.document.body.dispatchEvent(Object.assign(new window.Event("keydown", { bubbles: true, cancelable: true }), { key: "Enter" })); });
	await settleLong();
	assert.deepEqual(chatPosts(f), [{ type: "continue-segment" }]);
});
