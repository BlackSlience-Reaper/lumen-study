/**
 * The session index (finals-week plan #11): what it lists from a transcript
 * (components/session-outline-model.ts), how its drawer reads, and how a
 * jump reaches a check folded inside a collapsed turn group
 * (components/session-outline.tsx, components/tool-run-group.tsx).
 */

import React, { act } from "react";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseHTML } from "linkedom";
import { renderToStaticMarkup } from "react-dom/server";
import type { LhViewMessage, LhViewPart } from "../src/core/view.ts";
import type { SideChatThread } from "../src/core/index.ts";
import { outlineKeyOfPart, outlineKeysOf, sessionOutline } from "../components/session-outline-model.ts";
import { SessionOutlineDrawer, revealOutlineTarget } from "../components/session-outline.tsx";
import { ToolRunRows } from "../components/tool-run-group.tsx";
import { AppLocaleProvider } from "../components/app-locale.tsx";

(globalThis as Record<string, unknown>).React = React;
const dom = parseHTML("<html><body></body></html>");
Object.assign(globalThis, {
	window: dom.window, document: dom.document, Element: dom.window.Element, HTMLElement: dom.window.HTMLElement, Event: dom.window.Event,
	IS_REACT_ACT_ENVIRONMENT: true,
});
const proto = dom.window.HTMLElement.prototype as unknown as Record<string, unknown>;
proto.getBoundingClientRect ??= () => ({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0 });
proto.scrollTo ??= () => {};
Object.assign(dom.window, { setTimeout, clearTimeout });

const answer = (over: Record<string, unknown>) => ({ kind: "quiz", questionText: "Q", dontKnow: false, answers: [], ...over });
const check = (type: string, id: string, source: string, over: Partial<LhViewPart> = {}): LhViewPart =>
	({ type: `tool-${type}`, toolCallId: id, sourceMessageId: source, state: "output-available", input: {}, ...over });
const plan: LhViewPart = { type: "tool-plan_init", state: "output-available", sourceMessageId: "n1",
	output: { tree: { nodes: [{ id: "a", title: "Chain rule" }, { id: "b", title: "Product rule" }, { id: "c", title: "Implicit" }], edges: [], version: 1 } } };
const messages: LhViewMessage[] = [
	{ id: "v1", role: "assistant", parts: [
		plan,
		check("quiz", "q1", "n1", { input: { nodeId: "a" }, output: answer({ questionText: "First $x^2$", correct: true, confidence: 80 }) }),
		check("quiz", "q2", "n1", { input: { nodeId: "a" }, output: answer({ questionText: "Second", correct: false, confidence: 90 }) }),
	] },
	{ id: "v2", role: "user", parts: [{ type: "text", text: "go on" }] },
	{ id: "v3", role: "assistant", parts: [
		check("probe", "p1", "n3", { output: answer({ questionText: "Probe", dontKnow: true }) }),
		check("quiz", "q3", "n3", { state: "input-available", input: { nodeId: "b" }, output: undefined }),
		check("explain", "e1", "n3", { output: answer({ kind: "explain", questionText: "Explain it", text: "because" }) }),
		check("quiz", "d1", "n3", { output: answer({ questionText: "Skipped", dismissed: true }) }),
		check("quiz", "s1", "n3", { output: answer({ questionText: "Paused", aside: { role: "asked" } }) }),
		check("quiz", "x1", "n3", { pluginQuestion: { status: "ok" } as never, output: answer({ questionText: "Plugin" }) }),
	] },
];
const thread = (id: string, anchor: string, asked: string[]): SideChatThread => ({
	id, open: false, createdAt: "", anchor: { messageId: anchor, partId: `${anchor}-t0`, blockIndex: 0, blockText: "" },
	messages: asked.flatMap((text, i) => [{ id: `${id}-u${i}`, role: "user" as const, text, at: "" }, { id: `${id}-a${i}`, role: "assistant" as const, text: "…", at: "" }]),
});

describe("the session index's contents", () => {
	const outline = sessionOutline(messages, [thread("t1", "n1", ["Why the inner derivative?", "And twice?"]), thread("t2", "n3", [])]);

	it("lists the plan's nodes with their status, each jumping to the first check asked about it", () => {
		assert.deepEqual(outline.plan.map((n) => [n.title, n.status, n.target?.key ?? null, n.target?.messageId ?? null]), [
			["Chain rule", "visited", "q:n1:q1", "v1"],
			["Product rule", "current", "q:n3:q3", "v3"],
			["Implicit", "upcoming", null, null],
		]);
	});

	it("lists answered checks in order with verdict and confidence; skipped, paused and plugin questions stay out", () => {
		assert.deepEqual(outline.questions.map((q) => [q.number, q.text, q.verdict, q.confidence ?? null, q.mistake, q.blindSpot]), [
			[1, "First $x^2$", "correct", 80, false, false],
			[2, "Second", "incorrect", 90, true, true],
			[3, "Probe", "didn't know", null, true, false],
			[4, "Explain it", null, null, false, false],
		]);
		assert.deepEqual(outline.questions[1]!.target, { key: "q:n1:q2", messageId: "v1" });
	});

	it("lists side threads that hold a question, landing on the passage they were opened on", () => {
		assert.deepEqual(outline.sides.map((s) => [s.threadId, s.question, s.questions, s.target.messageId, s.target.anchorId]), [
			["t1", "Why the inner derivative?", 2, "v1", "message-n1"],
		]);
	});

	it("keys checks the same way the transcript marks them; other parts carry none", () => {
		assert.equal(outlineKeyOfPart(check("recall", "r1", "n9")), "q:n9:r1");
		assert.equal(outlineKeyOfPart({ type: "tool-read", toolCallId: "t" }), undefined);
		assert.equal(outlineKeysOf([{ type: "reasoning" }, check("quiz", "a", "m"), check("explain", "b", "m")]), "q:m:a q:m:b");
		assert.equal(outlineKeysOf([{ type: "reasoning" }]), undefined);
	});

	it("is empty for a session with nothing to index", () => {
		assert.deepEqual(sessionOutline([{ id: "u", role: "user", parts: [{ type: "text", text: "hi" }] }]), { plan: [], questions: [], sides: [] });
	});
});

describe("the index drawer", () => {
	const outline = sessionOutline(messages, [thread("t1", "n1", ["Why?"])]);
	const render = (locale: "en" | "zh", floating = false) => parseHTML(`<html><body>${renderToStaticMarkup(
		<AppLocaleProvider initialLanguage={locale}>
			<SessionOutlineDrawer outline={outline} floating={floating} onClose={() => {}} onJump={() => {}} onOpenSide={() => {}} onOpenPlan={() => {}} />
		</AppLocaleProvider>,
	)}</body></html>`).document;

	it("shows the three groups with marks, and a node not reached yet cannot be picked", () => {
		const doc = render("en");
		const nodes = [...doc.querySelectorAll('[data-testid="outline-plan-node"]')];
		assert.deepEqual(nodes.map((n) => [n.getAttribute("data-status"), n.hasAttribute("disabled")]), [["visited", false], ["current", false], ["upcoming", true]]);
		const rows = [...doc.querySelectorAll('[data-testid="outline-question"]')];
		assert.equal(rows.length, 4);
		assert.match(rows[1]!.textContent!, /Incorrect.*90% sure.*Sure but wrong/);
		assert.equal(rows[1]!.getAttribute("data-blind-spot"), "");
		assert.match(doc.querySelector('[data-testid="outline-mistakes-only"]')!.textContent!, /Mistakes only · 2/);
		assert.match(doc.querySelector('[data-testid="outline-side"]')!.textContent!, /Why\?1 question/);
		assert.ok(doc.querySelector('[data-testid="outline-full-plan"]'));
		assert.equal(doc.querySelector('[data-testid="session-outline"]')!.hasAttribute("data-floating"), false);
	});

	it("speaks Chinese and floats over a narrow session", () => {
		const doc = render("zh", true);
		const drawer = doc.querySelector('[data-testid="session-outline"]')!;
		assert.equal(drawer.getAttribute("aria-label"), "本节索引");
		assert.ok(drawer.classList.contains("absolute"));
		assert.match(drawer.textContent!, /大纲.*测验与错题.*侧边追问/);
		assert.match(drawer.textContent!, /把握 90%.*高置信错题/);
	});
});

describe("a jump into a collapsed turn group", () => {
	it("opens the group, lands on the check's row and flashes it", async () => {
		const quiz = check("quiz", "q1", "n1", { output: answer({ correct: true }) });
		const parts: LhViewPart[] = [{ type: "step-start", sourceMessageId: "n1" }, { type: "reasoning", text: "…", sourceMessageId: "n1" }, quiz,
			{ type: "step-start", sourceMessageId: "n2" }, { type: "text", text: "Next.", sourceMessageId: "n2" }];
		const rows = parts.map((part, i) => outlineKeyOfPart(part) ? <div data-outline-key={outlineKeyOfPart(part)}>card</div> : <span data-row={i}>{part.type}</span>);
		const { createRoot } = await import("react-dom/client");
		const host = document.createElement("div");
		document.body.append(host);
		const root = createRoot(host);
		try {
			await act(async () => root.render(
				<ToolRunRows parts={parts} rows={rows} live={false} stepCarries={() => false} checksAt={() => undefined}
					renderChecks={() => null} malformed={() => false} laterQuestion />,
			));
			const group = host.querySelector('[data-testid="tool-run-group"]')!;
			assert.equal(group.getAttribute("data-outline-group"), "q:n1:q1");
			assert.equal(host.querySelector('[data-outline-key]'), null, "folded away until opened");
			let found: HTMLElement | null = null;
			await act(async () => { found = revealOutlineTarget({ key: "q:n1:q1", messageId: "v1" }, host, null); });
			assert.ok(host.querySelector('[data-testid="tool-run-rows"]'), "the group opened");
			assert.equal(found!.getAttribute("data-outline-key"), "q:n1:q1");
			assert.ok(found!.classList.contains("lh-source-highlight"));
			assert.equal(revealOutlineTarget({ key: "q:gone:x", messageId: "nowhere" }, host, null), null);
		} finally {
			await act(async () => root.unmount());
			host.remove();
		}
	});
});
