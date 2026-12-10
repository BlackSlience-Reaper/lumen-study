import React, { act } from "react";
import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { createRoot } from "react-dom/client";
import { parseHTML } from "linkedom";
import { MockQuizLauncher } from "../components/mock-quiz.tsx";
import { mockQuizResult } from "../components/mock-quiz-model.ts";
import { AnsweredQuestionSet } from "../components/answered-set.tsx";
import { AppLocaleProvider } from "../components/app-locale.tsx";
import { InteractionLayersProvider } from "../components/interaction-layers.tsx";
import type { AnsweredSetMember } from "../components/question-set.ts";
import type { LhViewPart, MockQuizRequest, QuestionAnswerData } from "../src/core/index.ts";
import { installModalDom } from "./modal-dom.ts";

const dom = parseHTML("<html><body></body></html>");
Object.assign(globalThis, {
	window: dom.window, document: dom.document, Element: dom.window.Element, HTMLElement: dom.window.HTMLElement,
	CustomEvent: dom.window.CustomEvent,
	IS_REACT_ACT_ENVIRONMENT: true,
	requestAnimationFrame: (callback: FrameRequestCallback) => setTimeout(() => callback(performance.now()), 0),
	cancelAnimationFrame: (id: number) => clearTimeout(id),
});
installModalDom(dom);
const values = new Map<string, string>();
Object.defineProperty(dom.window, "localStorage", { configurable: true, value: { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) } });

const meta = (extra: Partial<NonNullable<QuestionAnswerData["mock"]>> = {}) => ({ startedAt: "2026-12-11T10:00:00.000Z", submittedAt: "2026-12-11T10:12:05.000Z", minutes: 15, ...extra });
function member(index: number, total: number, answer: Partial<QuestionAnswerData>, nodeId?: string): AnsweredSetMember {
	const output = { kind: "quiz", questionText: `Question ${index}`, dontKnow: false, answers: [], answeredAt: "2026-12-11T10:12:05.000Z", ...answer } as QuestionAnswerData;
	const part = { type: "tool-quiz", toolCallId: `q${index}`, state: "output-available", input: { question: `Question ${index}`, ...(nodeId ? { nodeId } : {}) }, output, sourceMessageId: "set" } as unknown as LhViewPart;
	return { part, position: { index, total } };
}
const TITLES: Record<string, string> = { kvl: "Kirchhoff's voltage law", gain: "Op-amp gain" };
const SET = [
	member(1, 5, { correct: true, confidence: 90, mock: meta({ flagged: true }) }, "kvl"),
	member(2, 5, { correct: false, confidence: 85, mock: meta() }, "gain"),
	member(3, 5, { correct: false, confidence: 40, mock: meta({ flagged: true }) }, "gain"),
	member(4, 5, { dismissed: true, mock: meta() }, "kvl"),
	member(5, 5, { kind: "explain", text: "Because the loop sums to zero.", mock: meta() }),
];

test("the result: score, time, confident mistakes, flags, weak points and the mistakes to practice", () => {
	const result = mockQuizResult(SET, (id) => TITLES[id])!;
	assert.equal(result.total, 5);
	assert.equal(result.correct, 1);
	assert.equal(result.unanswered, 1);
	assert.equal(result.ungraded, 1);
	assert.equal(result.usedMs, 12 * 60_000 + 5_000);
	assert.equal(result.minutes, 15);
	assert.equal(result.timedOut, false);
	assert.deepEqual(result.confident, [2]);
	assert.deepEqual(result.flagged, [1, 3]);
	assert.equal(result.flaggedRight, 1);
	assert.deepEqual(result.weak, ["Op-amp gain", "Kirchhoff's voltage law"], "most often missed first");
	assert.deepEqual(result.mistakes, ["q2", "q3"]);
	assert.equal(mockQuizResult([member(1, 2, { correct: true }), member(2, 2, { correct: false })]), null, "an ordinary set has no result card");
});

test("the answered mock set heads with its result card, in Chinese", () => {
	const html = renderToStaticMarkup(
		<AppLocaleProvider initialLanguage="zh">
			<AnsweredQuestionSet members={SET} nodeTitle={(id) => TITLES[id]} onPracticeMistakes={async () => "started"} />
		</AppLocaleProvider>,
	);
	assert.match(html, /模拟小测成绩/);
	assert.match(html, /答对 1 \/ 5/);
	assert.match(html, /1 题待老师批改 · 1 题未作答/);
	assert.match(html, /用时 12:05 \/ 限时 15:00/);
	assert.match(html, /高置信错题<\/dt><dd[^>]*>第 2 题/);
	assert.match(html, /第 1 题、第 3 题.*其中 1 题答对/);
	assert.match(html, /Op-amp gain、Kirchhoff&#x27;s voltage law/);
	assert.match(html, /针对错题开练/);
	const plain = renderToStaticMarkup(<AnsweredQuestionSet members={[member(1, 2, { correct: true }), member(2, 2, { correct: false })]} />);
	assert.ok(!plain.includes("mock-quiz-result"));
});

test("the launcher picks a count and a limit, remembers them, and starts", async () => {
	const host = document.createElement("div"); document.body.append(host);
	const root = createRoot(host);
	const started: MockQuizRequest[] = [];
	const render = () => root.render(<InteractionLayersProvider><MockQuizLauncher disabled={false} onStart={(r) => started.push(r)} /></InteractionLayersProvider>);
	try {
		await act(async () => render());
		const trigger = document.querySelector<HTMLButtonElement>('[data-testid="mock-quiz-launch"]')!;
		assert.match(trigger.textContent!, /Mock quiz/);
		await act(async () => trigger.click());
		assert.ok(document.querySelector('[data-testid="mock-quiz-menu"]'));
		assert.equal(document.querySelector('[data-testid="mock-quiz-count-5"]')!.getAttribute("aria-checked"), "true", "5 questions by default");
		assert.equal(document.querySelector('[data-testid="mock-quiz-minutes-10"]')!.getAttribute("aria-checked"), "true", "10 minutes by default");
		assert.equal(document.querySelectorAll('[data-testid^="mock-quiz-count-"]').length, 6, "5 to 10 questions");
		await act(async () => document.querySelector<HTMLButtonElement>('[data-testid="mock-quiz-count-8"]')!.click());
		await act(async () => document.querySelector<HTMLButtonElement>('[data-testid="mock-quiz-minutes-0"]')!.click());
		await act(async () => document.querySelector<HTMLButtonElement>('[data-testid="mock-quiz-start"]')!.click());
		assert.deepEqual(started, [{ count: 8 }]);
		assert.equal(document.querySelector('[data-testid="mock-quiz-menu"]'), null, "starting closes the menu");
		await act(async () => trigger.click());
		assert.equal(document.querySelector('[data-testid="mock-quiz-count-8"]')!.getAttribute("aria-checked"), "true", "the last choice comes back");
		assert.equal(document.querySelector('[data-testid="mock-quiz-minutes-0"]')!.getAttribute("aria-checked"), "true");
		await act(async () => root.render(<InteractionLayersProvider><MockQuizLauncher disabled onStart={(r) => started.push(r)} /></InteractionLayersProvider>));
		assert.equal(document.querySelector('[data-testid="mock-quiz-menu"]'), null, "disabling closes it");
		assert.equal(document.querySelector<HTMLButtonElement>('[data-testid="mock-quiz-launch"]')!.disabled, true);
	} finally { await act(async () => root.unmount()); host.remove(); }
});
