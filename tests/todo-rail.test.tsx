/**
 * The teacher's task list at the session area's left edge
 * (components/todo-panel.tsx): open, a list floating over the margin; folded,
 * one column of status icons; the learner's fold choice remembered on the
 * device. Static HTML for the markup, a linkedom root for the clicks.
 */

import React, { act } from "react";
(globalThis as Record<string, unknown>).React = React;

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { SessionTodoRail, TODO_RAIL_FOLDED_KEY, TodoRail } from "../components/todo-panel.tsx";
import type { TodoItem } from "../src/core/index.ts";

const items: TodoItem[] = [
	{ content: "Read the optics chapter", status: "completed" },
	{ content: "Rule: when is there a half-wave loss", status: "completed" },
	{ content: "Method: count the two beams' losses", status: "in_progress" },
	{ content: "Thin films and Newton's rings", status: "pending" },
];

describe("the task list at the left edge", () => {
	it("open: every step with its status, a fold button, clear of the dock", () => {
		const html = renderToStaticMarkup(<TodoRail items={items} folded={false} onFold={() => {}} bottomClearance={200} />);
		assert.match(html, /<nav aria-label="Teacher&#x27;s task list" data-testid="todo-rail" class="[^"]*absolute left-3 top-3/);
		assert.doesNotMatch(html, /data-folded/);
		assert.deepEqual([...html.matchAll(/data-testid="todo-rail-row" data-status="([a-z_]+)"/g)].map((m) => m[1]), ["completed", "completed", "in_progress", "pending"]);
		assert.match(html, /Method: count the two beams/);
		assert.match(html, /data-testid="todo-rail-toggle"[^>]*aria-label="Collapse task list"/);
		assert.match(html, /max-height:calc\(100% - 224px\)/, "stops above the dock, with a gap");
	});

	it("folded: one status icon per step, named for its step; the text itself is gone", () => {
		const html = renderToStaticMarkup(<TodoRail items={items} folded onFold={() => {}} />);
		assert.match(html, /data-testid="todo-rail" data-folded=""/);
		assert.deepEqual([...html.matchAll(/data-testid="todo-rail-step"[^>]*aria-label="([^"]+)"/g)].map((m) => m[1]),
			["completed: Read the optics chapter", "completed: Rule: when is there a half-wave loss", "in progress: Method: count the two beams&#x27; losses", "pending: Thin films and Newton&#x27;s rings"]);
		assert.doesNotMatch(html, /data-testid="todo-rail-row"/);
		assert.match(html, /animate-spin/, "the step in progress still spins");
		assert.match(html, /data-testid="todo-rail-toggle"[^>]*aria-label="Expand task list"/);
	});

	it("no list, no rail", () => {
		assert.equal(renderToStaticMarkup(<TodoRail items={null} folded={false} onFold={() => {}} />), "");
		assert.equal(renderToStaticMarkup(<TodoRail items={[]} folded onFold={() => {}} />), "");
	});
});

describe("folding, remembered on the device", () => {
	const dom = parseHTML("<html><body></body></html>");
	const store = new Map<string, string>();
	Object.defineProperty(dom.window, "localStorage", {
		configurable: true,
		value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, String(v)); }, removeItem: (k: string) => { store.delete(k); } },
	});
	Object.assign(globalThis, { window: dom.window, document: dom.document, Element: dom.window.Element, IS_REACT_ACT_ENVIRONMENT: true });
	let root: Root | undefined, host: HTMLElement | undefined;
	async function mount() {
		host = document.createElement("div");
		document.body.appendChild(host);
		root = createRoot(host);
		await act(async () => { root!.render(<SessionTodoRail items={items} />); });
		return host;
	}
	async function unmount() {
		await act(async () => { root?.unmount(); });
		host?.remove(); root = undefined; host = undefined;
	}
	afterEach(unmount);
	const rail = () => host!.querySelector('[data-testid="todo-rail"]')!;
	const click = async (el: Element) => { await act(async () => { (el as HTMLElement).click(); }); };

	it("opens by default; folding and opening again are kept for the next session", async () => {
		store.clear();
		await mount();
		assert.equal(rail().hasAttribute("data-folded"), false, "open by default");
		await click(host!.querySelector('[data-testid="todo-rail-toggle"]')!);
		assert.equal(rail().hasAttribute("data-folded"), true);
		assert.equal(store.get(TODO_RAIL_FOLDED_KEY), "1");
		await unmount();

		await mount();
		assert.equal(rail().hasAttribute("data-folded"), true, "the next session opens folded");
		// A step's icon opens the list, like the expand button.
		await click(host!.querySelectorAll('[data-testid="todo-rail-step"]')[2]!);
		assert.equal(rail().hasAttribute("data-folded"), false);
		assert.equal(store.get(TODO_RAIL_FOLDED_KEY), "0");
	});
});
