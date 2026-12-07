/**
 * One live row on one clock (owner, 2026-12-06, Claude's way): while the
 * streaming message ends in a running group, that group's header is the live
 * row and the working status line steps aside; both count from the turn's
 * start (components/tool-run-groups.ts liveRunAtTail, tool-run-group.tsx,
 * working-status-line.tsx).
 */

import React, { act } from "react";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseHTML } from "linkedom";
import { renderToStaticMarkup } from "react-dom/server";
import type { LhViewPart } from "../src/core/view.ts";
import { liveActionText, liveRunAtTail, type RunContext } from "../components/tool-run-groups.ts";
import { ToolRunGroup, ToolRunRows } from "../components/tool-run-group.tsx";
import { WorkingStatusLine, useTurnClock, type TurnClock } from "../components/working-status-line.tsx";

(globalThis as Record<string, unknown>).React = React;
const dom = parseHTML("<html><body></body></html>");
Object.assign(globalThis, {
	window: dom.window, document: dom.document, Element: dom.window.Element, HTMLElement: dom.window.HTMLElement,
	IS_REACT_ACT_ENVIRONMENT: true,
});

const ctx = (over: Partial<RunContext> = {}): RunContext => ({
	reserved: new Set(["quiz", "probe"]),
	customRenderers: new Set(),
	dispatched: () => false,
	stepCarries: () => false,
	checksAt: () => undefined,
	malformed: () => false,
	laterQuestion: true,
	live: true,
	...over,
});
const step: LhViewPart = { type: "step-start" };
const think = (): LhViewPart => ({ type: "reasoning", text: "…" });
const tool = (name: string, state = "output-available"): LhViewPart => ({ type: `tool-${name}`, state, toolCallId: name });
const text = (t: string): LhViewPart => ({ type: "text", text: t });

describe("the live tail is a running group", () => {
	it("a lone thought is already the live row", () => {
		assert.equal(liveRunAtTail([step, think()], ctx()), true);
	});

	it("so are thoughts and tool calls, a call still running included", () => {
		assert.equal(liveRunAtTail([step, think(), tool("memory_read"), step, think()], ctx()), true);
		assert.equal(liveRunAtTail([step, think(), tool("memory_read", "input-available")], ctx()), true);
	});

	it("not while the teacher writes prose after it, nor before anything arrives", () => {
		assert.equal(liveRunAtTail([step, think(), text("Here is")], ctx()), false);
		assert.equal(liveRunAtTail([], ctx()), false);
	});

	it("not once the message is no longer streaming", () => {
		assert.equal(liveRunAtTail([step, think()], ctx({ live: false })), false);
	});
});

describe("the live header's words", () => {
	it("a thought shows its first line; with no words yet, Thinking", () => {
		const thought = (text: string) => ({ role: "thinking" as const, part: { type: "reasoning", text }, index: 1 });
		assert.equal(liveActionText([thought("**Plan**: update the todo list first.\n\nThen probe.")]), "Plan: update the todo list first.");
		assert.equal(liveActionText([thought("")]), "Thinking");
	});

	it("a tool call shows its action; the newest row wins", () => {
		const read = { role: "tool" as const, part: { type: "tool-read", state: "input-available", input: { path: "notes.md" } }, index: 2 };
		const thought = { role: "thinking" as const, part: { type: "reasoning", text: "Earlier thought" }, index: 1 };
		assert.equal(liveActionText([thought, read]), "Reading notes.md");
	});
});

describe("an open group", () => {
	it("lists every row flat, with no fold per agent step (owner, 2026-12-06, like Claude's)", async () => {
		const parts: LhViewPart[] = [
			{ ...step, sourceMessageId: "a" }, { ...think(), sourceMessageId: "a" }, { ...tool("ls"), sourceMessageId: "a" },
			{ ...step, sourceMessageId: "b" }, { ...think(), sourceMessageId: "b" }, { ...tool("ls"), sourceMessageId: "b" },
			{ ...step, sourceMessageId: "c" }, { ...think(), sourceMessageId: "c" }, { ...text("Done."), sourceMessageId: "c" },
		];
		const rows = parts.map((part, i) => <span data-row={i}>{part.type}</span>);
		const { createRoot } = await import("react-dom/client");
		const host = document.createElement("div");
		const root = createRoot(host);
		try {
			await act(async () => root.render(
				<ToolRunRows parts={parts} rows={rows} live={false} stepCarries={() => false} checksAt={() => undefined}
					renderChecks={() => null} malformed={() => false} laterQuestion />,
			));
			await act(async () => host.querySelector<HTMLButtonElement>('[data-testid="tool-run-group"] > button')!.click());
			const box = host.querySelector('[data-testid="tool-run-rows"]')!;
			assert.equal(host.querySelector('[data-testid="tool-run-step"]'), null);
			assert.deepEqual([...box.children].map((cell) => cell.querySelector("[data-row]")?.getAttribute("data-row")), ["1", "2", "4", "5", "7"]);
		} finally {
			await act(async () => root.unmount());
		}
	});
});

describe("a question waiting for its answer", () => {
	it("reads Asking, with no time, while the turn waits on the learner", () => {
		const parts: LhViewPart[] = [
			{ ...step, sourceMessageId: "a" },
			{ type: "tool-probe", state: "input-available", toolCallId: "p2", input: { question: "Q?" }, sourceMessageId: "a" },
		];
		const html = renderToStaticMarkup(
			<ToolRunRows parts={parts} rows={parts.map(() => null)} live={false} stepTime={() => ({ durationMs: 28 })}
				stepCarries={() => false} checksAt={() => undefined} renderChecks={() => null} malformed={() => false} laterQuestion={false} />,
		);
		const { document } = parseHTML(`<div>${html}</div>`);
		assert.equal(document.querySelector('[data-testid="tool-run-summary"]')!.textContent, "Asking");
		assert.equal(document.querySelector('[data-testid="tool-run-duration"]'), null);
	});
});

describe("one clock for the turn", () => {
	const summary = { verbs: [{ verb: "thinking" }], more: 0, steps: 1, toolCalls: 0 };

	it("the running group and the status line show the same time from the turn's start", () => {
		const startedAt = Date.now() - 6_500;
		const group = renderToStaticMarkup(<ToolRunGroup summary={summary} live liveText="Thinking" startedAt={startedAt}><div /></ToolRunGroup>);
		const line = renderToStaticMarkup(<WorkingStatusLine nativeMessages={[]} clock={{ startedAt, baseline: 0 }} activity="Thinking" />);
		const { document } = parseHTML(`<div>${group}${line}</div>`);
		assert.equal(document.querySelector('[data-testid="tool-run-elapsed"]')!.textContent, "6s");
		// The running group's header wears the status line's clay dots, like Claude's.
		const header = document.querySelector('[data-testid="tool-run-group"] > button')!;
		assert.ok(header.querySelector('[data-testid="working-dots"]'));
		assert.equal(header.querySelector('[data-testid="braille-spinner"]'), null);
		assert.equal(header.textContent, "Thinking6s");
		assert.match(document.querySelector('[data-testid="working-status"]')!.textContent!, /^6s/);
	});

	it("starts when the turn runs, holds while it runs, and is dropped when it ends", async () => {
		const seen: Array<TurnClock | null> = [];
		function Probe({ running, count }: { running: boolean; count: number }) {
			seen.push(useTurnClock(running, count));
			return null;
		}
		const { createRoot } = await import("react-dom/client");
		const host = document.createElement("div");
		const root = createRoot(host);
		try {
			await act(async () => root.render(<Probe running={false} count={3} />));
			assert.equal(seen.at(-1), null);
			await act(async () => root.render(<Probe running count={3} />));
			const clock = seen.at(-1)!;
			assert.equal(clock.baseline, 3);
			await act(async () => root.render(<Probe running count={5} />));
			assert.equal(seen.at(-1), clock, "the same clock for the whole turn");
			await act(async () => root.render(<Probe running={false} count={5} />));
			assert.equal(seen.at(-1), null);
		} finally {
			await act(async () => root.unmount());
		}
	});
});
