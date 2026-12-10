/**
 * The figure window's controller (useFigureWindowState in
 * components/figure-window-context.tsx), mounted with effects: history
 * stays closed, an item that arrives while the session is open opens the
 * window on it. A separate file: it needs a DOM (linkedom) for createRoot.
 */

import React, { act } from "react";
(globalThis as Record<string, unknown>).React = React;

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { buildSubagentSteer } from "../src/core/contracts.ts";
import { projectView, type LhMessage } from "../src/core/index.ts";
import { diagramItemKey } from "../components/figure-window-items.ts";
import { diagramLanguages, useFigureWindowState, type FigureWindowApi } from "../components/figure-window-context.tsx";

const dom = parseHTML("<html><body></body></html>");
Object.assign(globalThis, { window: dom.window, document: dom.document, Element: dom.window.Element, IS_REACT_ACT_ENVIRONMENT: true });

const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
const assistantText = (id: string, text: string) => ({
	id, role: "assistant", content: [{ type: "text", text }], api: "x", provider: "x", model: "x", usage, stopReason: "stop", timestamp: 1,
}) as unknown as LhMessage;
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><text x="10" y="20">A</text></svg>`;
const fence = (language: string, source: string, close = true) => "```" + language + "\n" + source + (close ? "\n```" : "");

const history: LhMessage[] = [
	assistantText("a1", `A chart:\n\n${fence("mermaid", "graph TD\n  A-->B")}`),
	buildSubagentSteer({ id: "f1", kind: "visual", toolCallId: "v1" }, { svg: SVG } as never) as LhMessage,
	assistantText("a2", `A circuit:\n\n${fence("tikz", "\\draw (0,0)--(1,1);")}`),
];

let api: FigureWindowApi | undefined;
let root: Root | undefined, host: HTMLElement | undefined;
function Harness({ record, languages, streamingMessageId = null }: { record: LhMessage[]; languages: ReadonlySet<string>; streamingMessageId?: string | null }) {
	const view = React.useMemo(() => projectView(record), [record]);
	api = useFigureWindowState({ record, view, languages, streamingMessageId });
	return null;
}
async function render(props: Parameters<typeof Harness>[0]) {
	if (!root) {
		host = document.createElement("div");
		document.body.appendChild(host);
		root = createRoot(host);
	}
	await act(async () => { root!.render(<Harness {...props} />); });
	return api!;
}
afterEach(async () => {
	await act(async () => { root?.unmount(); });
	root = undefined; host?.remove(); host = undefined; api = undefined;
});

const mermaid = diagramLanguages([]);
const withTikz = diagramLanguages(["tikz"]);

describe("the figure window's controller", () => {
	it("stays closed on what the session already had when it opened", async () => {
		const state = await render({ record: history, languages: withTikz });
		assert.equal(state.items.length, 3);
		assert.equal(state.current, null);
	});

	it("opens on a delivery that arrives while the session is open", async () => {
		await render({ record: history, languages: withTikz });
		const delivered = [...history, buildSubagentSteer({ id: "f2", kind: "visual", toolCallId: "v2" }, { svg: SVG.replace("A", "B") } as never) as LhMessage];
		const state = await render({ record: delivered, languages: withTikz });
		assert.equal(state.items.length, 4);
		assert.equal(state.current?.kind, "figure");
		assert.equal(state.current?.key, state.items.at(-1)!.key);
	});

	it("opens on a streamed diagram only once its fence has closed", async () => {
		await render({ record: history, languages: withTikz });
		const source = "flowchart LR\n  A-->B-->C";
		const open = [...history, assistantText("a3", `Flow:\n\n${fence("mermaid", source, false)}`)];
		let state = await render({ record: open, languages: withTikz, streamingMessageId: "a3" });
		assert.equal(state.current, null);
		const closed = [...history, assistantText("a3", `Flow:\n\n${fence("mermaid", source)}\n\nMore text`)];
		state = await render({ record: closed, languages: withTikz, streamingMessageId: "a3" });
		assert.equal(state.current?.key, diagramItemKey("mermaid", source));
		// The rest of the reply streaming in does not reopen it once closed.
		await act(async () => { state.close(); });
		state = await render({ record: [...history, assistantText("a3", `Flow:\n\n${fence("mermaid", source)}\n\nMore text, and more`)], languages: withTikz, streamingMessageId: "a3" });
		assert.equal(state.current, null);
	});

	it("does not open when a plugin that draws an old diagram registers late", async () => {
		let state = await render({ record: history, languages: mermaid });
		assert.equal(state.items.length, 2);
		state = await render({ record: history, languages: withTikz });
		assert.equal(state.items.length, 3);
		assert.equal(state.current, null);
	});

	it("toggle shows an item, and closes the window when it already shows it", async () => {
		let state = await render({ record: history, languages: withTikz });
		const first = state.items[0]!;
		await act(async () => { state.toggle(first); });
		state = api!;
		assert.equal(state.current?.key, first.key);
		await act(async () => { state.toggle(first); });
		assert.equal(api!.current, null);
	});
});
