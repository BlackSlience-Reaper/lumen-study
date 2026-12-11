import React, { act, useState } from "react";
import assert from "node:assert/strict";
import { afterEach, describe, it, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { parseHTML } from "linkedom";
import { ForkButton, ForkFold, ForkInput, forkOwesAnswer, type ForkDictation } from "../components/fork-fold.tsx";
import { useEnterSubmits } from "../components/enter-submits.ts";
import type { SideChatThread } from "../src/core/index.ts";
import type { ForkLive } from "../components/use-forks.ts";

const thread: SideChatThread = { id: "side_abc_12345678", anchor: { messageId: "lesson", partId: "lesson-t0", blockIndex: 0, blockText: "Segment" }, open: false, createdAt: "2026-12-11T00:00:00Z",
	messages: [
		{ id: "question", role: "user", text: "Why does the reflected ray lose half a wave?", quotes: ["Selected words"], at: "2026-12-11T00:00:01Z" },
		{ id: "answer", role: "assistant", text: "Because the denser medium flips the phase.", at: "2026-12-11T00:00:02Z" },
		{ id: "again", role: "user", text: "And the transmitted one?", at: "2026-12-11T00:00:03Z" },
		{ id: "answer2", role: "assistant", text: "It keeps its phase.", at: "2026-12-11T00:00:04Z" },
	] };
const render = (t: SideChatThread, live?: ForkLive) => parseHTML(`<html><body>${renderToStaticMarkup(
	<ForkFold thread={t} live={live} onToggle={() => {}} onRetry={() => {}} followUp={<div data-testid="follow-up-slot" />} />)}</body></html>`).document;

describe("a fork, folded in under its segment", () => {
	it("collapsed: one line with the first question and the reply count, no conversation", () => {
		const doc = render(thread);
		assert.equal(doc.querySelector('[data-testid="fork-label"]')!.textContent, "Fork: Why does the reflected ray lose half a wave?");
		assert.equal(doc.querySelector('[data-testid="fork-count"]')!.textContent, "2 replies");
		assert.equal(doc.querySelector('[data-testid="fork-toggle"]')!.getAttribute("aria-expanded"), "false");
		assert.equal(doc.querySelector('[data-testid="fork-body"]'), null);
		assert.equal(doc.querySelector('[data-testid="follow-up-slot"]'), null);
	});
	it("expanded: the raw questions and replies, with their quotes, then the follow-up box", () => {
		const doc = render({ ...thread, open: true });
		const asked = doc.querySelectorAll('[data-testid="side-learner-message"]');
		assert.equal(asked.length, 2);
		assert.equal(asked[0]!.textContent, "Selected wordsWhy does the reflected ray lose half a wave?");
		assert.match(doc.querySelectorAll('[data-testid="side-helper-message"]')[1]!.textContent!, /keeps its phase/);
		assert.ok(doc.querySelector('[data-testid="fork-body"] [data-testid="follow-up-slot"]'));
		assert.equal(doc.querySelector('[data-testid="fork-retry"]'), null, "every question has its answer");
	});
	it("streams its answer in place; the open diagram fence of the reply still streaming waits", () => {
		const partial = "Sketch:\n\n```mermaid\ngraph TD\nA-->B";
		const doc = render({ ...thread, open: true, messages: thread.messages.slice(0, 3) }, { answering: true, text: partial });
		assert.equal(doc.querySelector('[data-testid="side-streaming-answer"] [data-testid="md-mermaid"] [data-testid="figure-drawing"]')!.getAttribute("aria-busy"), "true");
		assert.equal(doc.querySelector('[data-testid="fork-count"]'), null, "the count gives way to the spinner");
		assert.equal(doc.querySelector('[data-testid="fork-retry"]'), null, "no retry while it answers");
		const stopped = render({ ...thread, open: true, messages: [...thread.messages, { id: "stopped", role: "assistant", text: partial, stopped: true, at: "" }] });
		const saved = [...stopped.querySelectorAll('[data-testid="side-helper-message"]')].at(-1)!.querySelector('[data-testid="md-mermaid"]')!;
		assert.equal(saved.querySelector('[data-testid="figure-drawing"]'), null, "a finished (even stopped) reply renders its fence inline");
	});
	it("keeps a failed partial reply and offers an explicit retry", () => {
		const failed = { ...thread, open: true, messages: [...thread.messages, { id: "failed", role: "assistant" as const, text: "Partial…", error: "Request failed", at: "" }] };
		const doc = render(failed);
		assert.match(doc.body.textContent!, /Partial…/);
		assert.match(doc.querySelector('[role="alert"]')!.textContent!, /Request failed/);
		assert.equal(doc.querySelector('[data-testid="fork-retry"]')!.textContent, "Retry answer");
		assert.equal(forkOwesAnswer(failed), true);
		assert.equal(forkOwesAnswer({ ...thread, messages: thread.messages.slice(0, 3) }), true, "an unanswered question");
		assert.equal(forkOwesAnswer({ ...thread, messages: thread.messages.slice(0, 3) }, { answering: true, text: "" }), false);
	});
	it("the segment's button opens a fork", () => {
		const doc = parseHTML(`<html><body>${renderToStaticMarkup(<ForkButton segmentId="lesson" onClick={() => {}} />)}</body></html>`).document;
		const button = doc.querySelector('[data-testid="fork-button"]')!;
		assert.equal(button.textContent, "Fork");
		assert.equal(button.getAttribute("data-side-segment-id"), "lesson");
	});
});

let dispose: (() => Promise<void>) | undefined;
afterEach(async () => { await dispose?.(); dispose = undefined; });

async function fixture(recording: boolean) {
	const dom = parseHTML("<html><body><div id='root'></div></body></html>");
	// Linkedom has no native oninput property; advertise modern input
	// support so React does not select its legacy IE value-change polyfill.
	Object.defineProperty(dom.document, "oninput", { configurable: true, value: null });
	const previous = new Map<string, PropertyDescriptor | undefined>();
	for (const [key, value] of Object.entries({ React, window: dom.window, document: dom.document,
		navigator: { userAgent: "", platform: "" }, IS_REACT_ACT_ENVIRONMENT: true })) {
		previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
		Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
	}
	const { createRoot } = await import("react-dom/client");
	const root = createRoot(document.getElementById("root")!);
	const sent: string[] = [];
	let saved = ""; let toggles = 0; let finishes = 0; let mainSubmits = 0; let cancels = 0;
	const levelRef = { current: 0 };
	function Harness() {
		useEnterSubmits(() => { mainSubmits++; });
		const [draft, setDraft] = useState(saved);
		const [active, setActive] = useState(recording);
		const dictation: ForkDictation = { active, phase: active ? "recording" : "idle", blocked: false, error: null, levelRef,
			toggle: () => { toggles++; }, finish: async () => {
				finishes++; saved = "Dictated clarification"; setDraft(saved); setActive(false);
			} };
		return <ForkInput placeholder="Ask about this part…" draft={draft} readDraft={() => saved}
			onDraftChange={(text) => { saved = text; }} dictation={dictation}
			onSubmit={async (text) => { sent.push(text); return true; }} onCancel={() => { cancels++; }} />;
	}
	dispose = async () => {
		await act(async () => root.unmount());
		for (const [key, descriptor] of previous) {
			if (descriptor) Object.defineProperty(globalThis, key, descriptor);
			else Reflect.deleteProperty(globalThis, key);
		}
	};
	await act(async () => root.render(<Harness />));
	const keydown = (target: Element, init: Record<string, unknown>) => {
		const event = Object.assign(new dom.window.Event("keydown", { bubbles: true, cancelable: true }), { ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...init });
		target.dispatchEvent(event);
		return event;
	};
	return { dom, sent, keydown, saved: () => saved, finishes: () => finishes, toggles: () => toggles, cancels: () => cancels, levelRef, mainSubmits: () => mainSubmits };
}

test("a fork's Send finishes speech before reading the authoritative draft, even before React commits", async () => {
	const f = await fixture(true);
	const send = document.querySelector<HTMLButtonElement>('[data-testid="fork-send"]')!;
	assert.equal(send.disabled, false, "a speech-only draft can be submitted");
	await act(async () => { send.click(); });
	assert.equal(f.finishes(), 1);
	assert.deepEqual(f.sent, ["Dictated clarification"]);
	assert.equal(f.saved(), "");
});

test("the dictate chord in a fork's box is consumed locally, not also sent to the main recorder", async () => {
	const f = await fixture(false);
	let reachedWindow = 0;
	window.addEventListener("keydown", () => { reachedWindow++; });
	let chord!: Event;
	await act(async () => { chord = f.keydown(document.querySelector("textarea")!, { key: "d", ctrlKey: true }); });
	assert.equal(f.toggles(), 1);
	assert.equal(chord.defaultPrevented, true);
	assert.equal(reachedWindow, 0);
});

test("Enter on a fork's control stays native and cannot submit the main question; Escape cancels a new fork", async () => {
	const f = await fixture(false);
	const button = document.querySelector<HTMLButtonElement>('[data-testid="side-dictation-toggle"]')!;
	let enter!: Event;
	await act(async () => { enter = f.keydown(button, { key: "Enter" }); });
	assert.equal(f.mainSubmits(), 0);
	assert.equal(enter.defaultPrevented, false, "the browser still owns native button activation");
	let escape!: Event;
	await act(async () => { escape = f.keydown(document.querySelector("textarea")!, { key: "Escape" }); });
	assert.equal(f.cancels(), 1);
	assert.equal(escape.defaultPrevented, true, "claimed: the Esc ladder never also aborts the turn");
});

test("a fork's input bars follow actual microphone level, not a decorative animation", async (t) => {
	t.mock.timers.enable({ apis: ["setInterval"] });
	const f = await fixture(true);
	const meter = () => document.querySelector('[data-testid="side-input-meter"]')!;
	assert.equal(meter().getAttribute("aria-valuenow"), "0");
	f.levelRef.current = 0.5;
	await act(async () => t.mock.timers.tick(60));
	assert.equal(meter().getAttribute("aria-valuenow"), "100");
	f.levelRef.current = 0;
	await act(async () => t.mock.timers.tick(60));
	assert.equal(meter().getAttribute("aria-valuenow"), "0");
	assert.equal(f.mainSubmits(), 0); assert.deepEqual(f.sent, []);
});
