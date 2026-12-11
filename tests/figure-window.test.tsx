/**
 * The figure window (components/figure-window-items.ts, figure-window-context.tsx,
 * figure-window.tsx): the item list, arrival, the frame geometry, and the
 * transcript's one line per item. Static HTML via react-dom/server; tsx
 * uses the classic JSX transform, so React must be a global.
 */

import React from "react";
(globalThis as Record<string, unknown>).React = React;

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { buildSubagentSteer } from "../src/core/contracts.ts";
import { projectView, type LhMessage } from "../src/core/index.ts";
import {
	FIGURE_WINDOW_MIN_HEIGHT,
	FIGURE_WINDOW_MIN_WIDTH,
	containSize,
	defaultFigureWindowFrame,
	diagramFencesIn,
	diagramItemKey,
	figureWindowItems,
	fitFigureWindowFrame,
	newestArrival,
	parseFigureWindowFrame,
	resizeFigureWindow,
	steppedItem,
	type FigureWindowItem,
} from "../components/figure-window-items.ts";
import { FigureWindowContext, diagramLanguages, type FigureWindowApi } from "../components/figure-window-context.tsx";
import { FigureWindow } from "../components/figure-window.tsx";
import { TranscriptRefsProvider, TranscriptText } from "../components/transcript-refs.tsx";
import { SubagentSteerCard } from "../components/artifacts/steer-card.tsx";

const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
const assistantText = (id: string, text: string) => ({
	id, role: "assistant", content: [{ type: "text", text }], api: "x", provider: "x", model: "x", usage, stopReason: "stop", timestamp: 1,
}) as unknown as LhMessage;
const assistantCall = (id: string, call: { id: string; name: string; arguments: unknown }) => ({
	id, role: "assistant", content: [{ type: "toolCall", ...call }], api: "x", provider: "x", model: "x", usage, stopReason: "toolUse", timestamp: 1,
}) as unknown as LhMessage;
const toolResult = (toolCallId: string, toolName: string, details: unknown) => ({
	id: `r_${toolCallId}`, role: "toolResult", toolCallId, toolName, content: [{ type: "text", text: "ok" }], details, isError: false, timestamp: 1,
}) as unknown as LhMessage;

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><text x="10" y="20">A</text></svg>`;
const MERMAID = "graph TD\n  A-->B";
const IMAGE = { path: "C:/notes/film.png", caption: "Soap film photo", mimeType: "image/png", snapshotId: "a".repeat(64), width: 800, height: 600 };

const record: LhMessage[] = [
	assistantText("a1", `First a chart:\n\n\`\`\`mermaid\n${MERMAID}\n\`\`\`\n\nand code:\n\n\`\`\`js\nlet x = 1;\n\`\`\``),
	buildSubagentSteer({ id: "f1", kind: "visual", toolCallId: "v1" }, { svg: SVG } as never) as LhMessage,
	buildSubagentSteer({ id: "f2", kind: "visual", toolCallId: "v2" }, { svg: "", notes: "could not draw" } as never) as LhMessage,
	buildSubagentSteer({ id: "d1", kind: "demo", toolCallId: "dm1" }, { title: "Thin-film interference", html: "<p>demo</p>", tested: true } as never) as LhMessage,
	assistantCall("a2", { id: "img1", name: "show_image", arguments: { path: IMAGE.path } }),
	toolResult("img1", "show_image", IMAGE),
	assistantText("a3", `Again the same chart:\n\n\`\`\`mermaid\n${MERMAID}\n\`\`\`\n\nand a TikZ one:\n\n\`\`\`tikz\n\\draw (0,0)--(1,1);\n\`\`\``),
	buildSubagentSteer({ id: "f3", kind: "visual", toolCallId: "v3" }, { svg: SVG.replace("A", "B") } as never) as LhMessage,
];
const view = projectView(record);
const mermaidOnly = diagramLanguages([]);

describe("figure window items", () => {
	it("lists figures, demos, shown images and teacher diagrams in transcript order", () => {
		const items = figureWindowItems({ record, view, figureLanguages: mermaidOnly });
		assert.deepEqual(items.map((item) => [item.kind, item.name]), [
			["diagram", "Diagram 1"],
			["figure", "Figure 1"],
			["demo", "Thin-film interference"],
			["image", "Soap film photo"],
			["figure", "Figure 2"],
		]);
	});

	it("leaves failed deliveries out, numbers figures like their reference labels, and lists one diagram once", () => {
		const items = figureWindowItems({ record, view, figureLanguages: mermaidOnly });
		assert.equal(items.filter((item) => item.kind === "diagram").length, 1, "the repeated chart is one item");
		const figures = items.filter((item) => item.kind === "figure");
		assert.deepEqual(figures.map((item) => item.key), ["figure:steer_f1", "figure:steer_f3"]);
		const diagram = items[0]!;
		assert.equal(diagram.kind === "diagram" && diagram.messageId, "a1");
	});

	it("lists a plugin's figure language only when a plugin draws it", () => {
		assert.ok(!figureWindowItems({ record, view, figureLanguages: mermaidOnly }).some((item) => item.kind === "diagram" && item.language === "tikz"));
		const withTikz = figureWindowItems({ record, view, figureLanguages: diagramLanguages(["tikz", "python-runner"]) });
		const tikz = withTikz.find((item) => item.kind === "diagram" && item.language === "tikz");
		assert.equal(tikz?.name, "Diagram 2");
		assert.ok(!diagramLanguages(["python-runner"]).has("python-runner"), "a plugin language that is not a figure stays a code block");
	});

	it("waits for a streaming diagram's closing fence", () => {
		const open = [assistantText("s1", "Look:\n\n```mermaid\ngraph TD\n  A-->B")];
		assert.equal(figureWindowItems({ record: open, view: projectView(open), figureLanguages: mermaidOnly, streamingMessageId: "s1" }).length, 0);
		assert.equal(figureWindowItems({ record: open, view: projectView(open), figureLanguages: mermaidOnly }).length, 1, "a finished message's unclosed fence still draws");
		const closed = [assistantText("s1", "Look:\n\n```mermaid\ngraph TD\n  A-->B\n```\n\nmore")];
		assert.equal(figureWindowItems({ record: closed, view: projectView(closed), figureLanguages: mermaidOnly, streamingMessageId: "s1" }).length, 1);
	});

	it("finds fences in lists and quotes, with tildes and info strings, and skips other languages", () => {
		const text = "- item\n\n  ```mermaid\n  graph LR\n  ```\n\n> ~~~~tikz scale=2\n> \\draw;\n> ~~~~\n\n```python\nprint(1)\n```";
		assert.deepEqual(diagramFencesIn(text, new Set(["mermaid", "tikz"])), [
			{ language: "mermaid", source: "graph LR" },
			{ language: "tikz", source: "\\draw;", meta: "scale=2" },
		]);
		assert.deepEqual(diagramFencesIn("```mermaid\ngraph LR\n````", new Set(["mermaid"]), false), [{ language: "mermaid", source: "graph LR" }], "a longer closing fence closes");
		assert.deepEqual(diagramFencesIn("```mermaid\ngraph LR\n~~~", new Set(["mermaid"]), false), [], "a different fence character does not");
	});

	it("keys a diagram by its content, whatever trailing newline the renderer adds", () => {
		assert.equal(diagramItemKey("mermaid", "graph LR\n"), diagramItemKey("mermaid", "graph LR"));
	});

	it("opens on the newest arrival and steps in order", () => {
		const items = figureWindowItems({ record, view, figureLanguages: mermaidOnly });
		const seen = new Set(items.slice(0, 2).map((item) => item.key));
		assert.equal(newestArrival(items, seen)?.name, "Figure 2");
		assert.equal(newestArrival(items, new Set(items.map((item) => item.key))), null);
		assert.equal(steppedItem(items, items[1]!.key, 1)?.kind, "demo");
		assert.equal(steppedItem(items, items[0]!.key, -1), null);
		assert.equal(steppedItem(items, "missing", 1), null);
	});
});

describe("figure window frame", () => {
	const viewport = { width: 1200, height: 800 };

	it("starts at the session area's top right and stays on screen", () => {
		assert.deepEqual(defaultFigureWindowFrame({ top: 60, right: 1200 }, viewport), { x: 748, y: 72, width: 440, height: 360 });
		const small = defaultFigureWindowFrame({ top: 60, right: 300 }, { width: 300, height: 300 });
		assert.ok(small.x >= 8 && small.x + small.width <= 292 && small.y + small.height <= 292);
	});

	it("keeps the minimum size and the opposite edge when resizing", () => {
		const frame = { x: 100, y: 100, width: 440, height: 360 };
		const narrowed = resizeFigureWindow(frame, "w", { x: 1000, y: 0 }, viewport);
		assert.equal(narrowed.width, FIGURE_WINDOW_MIN_WIDTH);
		assert.equal(narrowed.x + narrowed.width, 540, "the right edge stays");
		const lowered = resizeFigureWindow(frame, "s", { x: 0, y: -1000 }, viewport);
		assert.equal(lowered.height, FIGURE_WINDOW_MIN_HEIGHT);
		assert.equal(lowered.y, 100, "the top edge stays");
		assert.deepEqual(fitFigureWindowFrame({ x: 2000, y: -50, width: 440, height: 360 }, viewport), { x: 752, y: 8, width: 440, height: 360 });
	});

	it("reads only a sound stored frame", () => {
		assert.deepEqual(parseFigureWindowFrame('{"x":1,"y":2,"width":300,"height":200}'), { x: 1, y: 2, width: 300, height: 200 });
		for (const raw of [null, "", "nope", "{}", '{"x":1,"y":2,"width":0,"height":200}', '{"x":"1","y":2,"width":3,"height":4}']) {
			assert.equal(parseFigureWindowFrame(raw), null, String(raw));
		}
	});

	it("fits content whole, and a raster image never past its pixels", () => {
		assert.deepEqual(containSize({ w: 200, h: 100 }, { w: 400, h: 400 }), { width: 400, height: 200 });
		assert.deepEqual(containSize({ w: 200, h: 100 }, { w: 400, h: 400 }, 1), { width: 200, height: 100 });
		assert.deepEqual(containSize({ w: 800, h: 600 }, { w: 400, h: 150 }, 1), { width: 200, height: 150 });
		assert.deepEqual(containSize({ w: 800, h: 600 }, { w: 0, h: 150 }), { width: 0, height: 0 });
	});
});

function apiFor(items: readonly FigureWindowItem[], current: FigureWindowItem | null, calls: string[] = []): FigureWindowApi {
	return {
		items,
		current,
		itemOf: (key) => items.find((item) => item.key === key),
		show: (item) => calls.push(`show ${item.key}`),
		toggle: (item) => calls.push(`toggle ${item.key}`),
		close: () => calls.push("close"),
	};
}

describe("the transcript's lines", () => {
	const items = figureWindowItems({ record, view, figureLanguages: mermaidOnly });

	it("draws a teacher diagram as one line inside the session, and inline elsewhere", () => {
		const text = `Here:\n\n\`\`\`mermaid\n${MERMAID}\n\`\`\``;
		const inSession = renderToStaticMarkup(
			<FigureWindowContext.Provider value={apiFor(items, null)}>
				<TranscriptRefsProvider record={record} view={view}><TranscriptText>{text}</TranscriptText></TranscriptRefsProvider>
			</FigureWindowContext.Provider>,
		);
		assert.match(inSession, /data-testid="md-diagram-row"[^>]*data-item-kind="diagram"[^>]*aria-pressed="false"/);
		assert.match(inSession, /Diagram 1/);
		assert.doesNotMatch(inSession, /data-testid="md-mermaid"|class="pele/, "no chart in the column");
		const outside = renderToStaticMarkup(<TranscriptText>{text}</TranscriptText>);
		assert.doesNotMatch(outside, /md-diagram-row/);
		assert.match(outside, /data-testid="md-mermaid"/);
	});

	it("draws a delivered figure or demo as one line, and marks the one the window shows", () => {
		const demo = view.find((message) => message.id === "steer_d1")!;
		const figure = view.find((message) => message.id === "steer_f1")!;
		const current = items.find((item) => item.kind === "demo")!;
		const html = renderToStaticMarkup(
			<FigureWindowContext.Provider value={apiFor(items, current)}>
				<SubagentSteerCard message={demo} />
				<SubagentSteerCard message={figure} />
			</FigureWindowContext.Provider>,
		);
		assert.match(html, /data-testid="demo-card-row"[^>]*aria-pressed="true"/);
		assert.match(html, /Thin-film interference/);
		assert.match(html, /data-testid="visual-card-row"[^>]*aria-pressed="false"/);
		assert.match(html, /Figure 1/);
		assert.doesNotMatch(html, /<iframe|visual-svg/);
	});

	it("keeps a failed figure's card in the column", () => {
		const failed = view.find((message) => message.id === "steer_f2")!;
		const html = renderToStaticMarkup(
			<FigureWindowContext.Provider value={apiFor(items, null)}><SubagentSteerCard message={failed} /></FigureWindowContext.Provider>,
		);
		assert.match(html, /data-testid="visual-card-failed"/);
	});

	it("points a figure link at the window, and a question link still at a copy", () => {
		const current = items.find((item) => item.kind === "figure")!;
		const html = renderToStaticMarkup(
			<FigureWindowContext.Provider value={apiFor(items, current)}>
				<TranscriptRefsProvider record={record} view={view}><TranscriptText>{"See [the light path](#figure-1) and [the demo](#demo-1)."}</TranscriptText></TranscriptRefsProvider>
			</FigureWindowContext.Provider>,
		);
		assert.match(html, /data-ref-label="figure-1"[^>]*aria-expanded="true"[^>]*title="Close the figure window"/);
		assert.match(html, /data-ref-label="demo-1"[^>]*aria-expanded="false"[^>]*title="Show this demo in the figure window"/);
	});
});

describe("the window", () => {
	const items = figureWindowItems({ record, view, figureLanguages: mermaidOnly });

	it("renders nothing while closed", () => {
		assert.equal(renderToStaticMarkup(<FigureWindow api={apiFor(items, null)} areaRef={{ current: null }} />), "");
	});

	it("names the item, its place in the lesson, and steps both ways", () => {
		const current = items.find((item) => item.kind === "demo")!;
		const html = renderToStaticMarkup(<FigureWindow api={apiFor(items, current)} areaRef={{ current: null }} />);
		assert.match(html, /data-testid="figure-window"[^>]*data-item-kind="demo"/);
		assert.match(html, /data-testid="figure-window-name"[^>]*>Thin-film interference</);
		assert.match(html, /data-testid="figure-window-position"[^>]*>3 \/ 5</);
		assert.doesNotMatch(html, /data-testid="figure-window-(previous|next)"[^>]*disabled=""/);
		assert.match(html, /data-testid="demo-iframe"/, "the demo runs in the window");
		// The item's own buttons are portaled into the title bar once it mounts.
		assert.match(html, /data-testid="figure-window-titlebar".*data-testid="figure-window-controls".*data-testid="figure-window-close"/);
	});

	it("disables stepping past either end", () => {
		const html = renderToStaticMarkup(<FigureWindow api={apiFor(items, items[0]!)} areaRef={{ current: null }} />);
		assert.match(html, /data-testid="figure-window-previous"[^>]*disabled=""/);
		assert.doesNotMatch(html, /data-testid="figure-window-next"[^>]*disabled=""/);
	});
});
