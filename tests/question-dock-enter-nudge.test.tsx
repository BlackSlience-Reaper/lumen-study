import React, { act } from "react";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createRoot } from "react-dom/client";
import { parseHTML } from "linkedom";
import { QuestionDock } from "../components/question-dock.tsx";
import type { QuizToolInput } from "../src/core/question-core.ts";

const dom = parseHTML("<html><body></body></html>");
Object.assign(globalThis, {
	window: dom.window, document: dom.document, HTMLElement: dom.window.HTMLElement,
	IS_REACT_ACT_ENVIRONMENT: true,
});

const quiz: QuizToolInput = {
	question: "Is the sky blue?",
	options: [{ label: "Yes", value: "yes" }, { label: "No", value: "no" }],
	correctAnswer: "yes",
	explanation: "Yes.",
} as unknown as QuizToolInput;

const pressEnter = () => {
	const event = Object.assign(new dom.window.Event("keydown", { bubbles: true, cancelable: true }), { key: "Enter", shiftKey: false, altKey: false, metaKey: false, ctrlKey: false, isComposing: false });
	document.body.dispatchEvent(event);
};

// Finals-week plan #3: Enter on a card without an answer says what is
// missing instead of doing nothing; with an answer it submits.
test("Enter without an answer shows the nudge and does not submit; with one it submits", async () => {
	const host = document.createElement("div"); document.body.append(host);
	const root = createRoot(host);
	let submitted = 0;
	try {
		await act(async () => root.render(<QuestionDock toolName="quiz" toolCallId="q1" input={quiz}
			expanded onExpand={() => {}} onSubmit={() => { submitted++; }} dictationClaim={false} />));
		assert.equal(host.querySelector('[data-testid="answer-enter-nudge"]'), null);
		await act(async () => { pressEnter(); });
		const nudge = host.querySelector('[data-testid="answer-enter-nudge"]');
		assert.ok(nudge, "the nudge shows");
		assert.match(nudge!.textContent!, /Pick an answer first/);
		assert.equal(submitted, 0);
		await act(async () => { host.querySelector<HTMLButtonElement>('[role="radio"]')!.click(); });
		assert.equal(host.querySelector('[data-testid="answer-enter-nudge"]'), null, "an answer clears the nudge");
		await act(async () => { pressEnter(); });
		assert.equal(submitted, 1);
	} finally { await act(async () => root.unmount()); host.remove(); }
});
