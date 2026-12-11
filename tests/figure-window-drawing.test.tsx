/**
 * The figure window's 「正在画」 items (components/figure-window-items.ts
 * drawingItems, components/artifacts/drawing-window.tsx): a figure or demo
 * the teacher dispatched shows as a drawing until its result replaces it;
 * a failure this page watched shows its error.
 */

import React, { act } from "react";
(globalThis as Record<string, unknown>).React = React;

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { buildAbortSteer, buildJobFailureSteer, buildSubagentSteer } from "../src/core/contracts.ts";
import { projectView, type JobRecord, type LhMessage } from "../src/core/index.ts";
import { drawingItemKey, drawingItems, figureWindowItems, formatElapsed, type FigureWindowItem } from "../components/figure-window-items.ts";
import { diagramLanguages, useFigureWindowState, type FigureWindowApi } from "../components/figure-window-context.tsx";
import { FigureWindow } from "../components/figure-window.tsx";

const dom = parseHTML("<html><body></body></html>");
Object.assign(globalThis, { window: dom.window, document: dom.document, Element: dom.window.Element, IS_REACT_ACT_ENVIRONMENT: true });

const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
const assistant = (id: string, content: unknown[]) => ({
	id, role: "assistant", content, api: "x", provider: "x", model: "x", usage, stopReason: "toolUse", timestamp: 1,
}) as unknown as LhMessage;
const ack = (toolCallId: string, toolName: string) => ({
	id: `r_${toolCallId}`, role: "toolResult", toolCallId, toolName, content: [{ type: "text", text: "dispatched" }], isError: false, timestamp: 1,
}) as unknown as LhMessage;
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><text x="10" y="20">A</text></svg>`;
const MERMAID = "graph TD\n  A-->B";

/** The teacher draws a diagram, then dispatches a figure and a demo. */
const dispatched: LhMessage[] = [
	assistant("a1", [{ type: "text", text: `First:\n\n\`\`\`mermaid\n${MERMAID}\n\`\`\`` },
		{ type: "toolCall", id: "v1", name: "visual", arguments: { brief: "A thin film, two reflected rays." } },
		{ type: "toolCall", id: "d1", name: "demo", arguments: { title: "Thin-film colours", brief: "Slider for thickness." } }]),
	ack("v1", "visual"), ack("d1", "demo"),
];
const job = (id: string, kind: "visual" | "demo", toolCallId: string, over: Partial<JobRecord> = {}): JobRecord => ({
	id, kind, chatId: "c", toolCallId, status: "running", activity: "", createdAt: "2026-12-11T00:00:00.000Z", updatedAt: "2026-12-11T00:00:00.000Z",
	input: kind === "demo" ? { title: "Thin-film colours", brief: "x" } : { brief: "x" }, ...over,
});
const running = [job("jv", "visual", "v1"), job("jd", "demo", "d1")];
const mermaid = diagramLanguages([]);
const none = new Set<string>();

describe("figures and demos being made", () => {
	it("each pending job is a drawing at its tool call, named by the demo's title or as a new figure", () => {
		const items = figureWindowItems({ record: dispatched, view: projectView(dispatched), figureLanguages: mermaid, jobs: running, locale: "zh" });
		assert.deepEqual(items.map((item) => item.kind), ["diagram", "drawing", "drawing"]);
		assert.deepEqual(items.slice(1).map((item) => item.name), ["新图", "Thin-film colours"]);
		assert.equal(items[1]!.key, drawingItemKey("jv"));
		assert.equal((items[1] as Extract<FigureWindowItem, { kind: "drawing" }>).error, undefined);
	});
	it("a finished job stays a drawing until its result is in the transcript, which then takes its place", () => {
		const done = [job("jv", "visual", "v1", { status: "done" })];
		assert.equal(drawingItems(done, projectView(dispatched), none).size, 1, "done but not delivered: still drawing");
		const delivered = [...dispatched, buildSubagentSteer({ id: "jv", kind: "visual", toolCallId: "v1" }, { svg: SVG } as never) as LhMessage];
		const items = figureWindowItems({ record: delivered, view: projectView(delivered), figureLanguages: mermaid, jobs: done });
		assert.deepEqual(items.map((item) => item.kind), ["diagram", "figure"]);
	});
	it("an abort leaves no drawing; a failure shows its error only when this page saw the job running", () => {
		const aborted = [...dispatched, buildAbortSteer({ id: "jv", kind: "visual", toolCallId: "v1" }) as LhMessage];
		assert.equal(drawingItems([job("jv", "visual", "v1", { status: "error", error: "Aborted by learner" })], projectView(aborted), new Set(["jv"])).size, 0);

		const failedJob = [job("jv", "visual", "v1", { status: "error", error: "The maker could not verify the figure." })];
		assert.equal(drawingItems(failedJob, projectView(dispatched), none).size, 0, "an old failure is the transcript's card");
		const watched = drawingItems(failedJob, projectView(dispatched), new Set(["jv"])).get("v1")!;
		assert.equal(watched.error, "The maker could not verify the figure.");

		const failureResult = [...dispatched, buildSubagentSteer({ id: "jv", kind: "visual", toolCallId: "v1" }, { svg: "", notes: "could not draw" } as never) as LhMessage];
		assert.ok(drawingItems(failedJob, projectView(failureResult), new Set(["jv"])).get("v1")?.error, "a failure result does not replace it");
		const failedDelivery = [...dispatched, buildJobFailureSteer({ id: "jv", kind: "visual", toolCallId: "v1" }, "recovery failed") as LhMessage];
		assert.equal(drawingItems([job("jv", "visual", "v1", { status: "error" })], projectView(failedDelivery), new Set(["jv"]), "zh").get("v1")?.error, "recovery failed");
	});
	it("only figures and demos draw", () => {
		assert.equal(drawingItems([{ ...job("jr", "visual", "r1"), kind: "research" }], [], none).size, 0);
	});
	it("formats the elapsed time as m:ss", () => {
		assert.equal(formatElapsed(0), "0:00");
		assert.equal(formatElapsed(65_400), "1:05");
		assert.equal(formatElapsed(-5), "0:00");
	});
});

describe("the drawing in the window", () => {
	const items = figureWindowItems({ record: dispatched, view: projectView(dispatched), figureLanguages: mermaid, jobs: running });
	const api = (current: FigureWindowItem): FigureWindowApi => ({ items, current, itemOf: (key) => items.find((item) => item.key === key), show() {}, toggle() {}, close() {} });

	it("a pen traces the sketch, with what is being made and the time so far; ‹ › step to the other jobs", () => {
		const html = renderToStaticMarkup(<FigureWindow api={api(items[1]!)} areaRef={{ current: null }} />);
		assert.match(html, /data-item-kind="drawing"/);
		assert.match(html, /data-testid="figure-window-name"[^>]*>New figure</);
		assert.match(html, />Drawing</, "the tag says it is being drawn");
		assert.match(html, /data-testid="figure-drawing-window" aria-busy="true"/);
		assert.match(html, /data-testid="pen-sketch"/);
		assert.match(html, /class="lh-sketch-nib[^"]*"[^>]*offset-path:path\(&quot;M24 78/, "the nib rides the curve");
		assert.match(html, /Drawing the figure…/);
		assert.match(html, /data-testid="figure-drawing-elapsed"[^>]*>\d+:\d\d so far</);
		assert.match(html, /data-testid="figure-window-position"[^>]*>2 \/ 3</);
	});
	it("a failed one shows the sketch still and its error", () => {
		const failed = { ...(items[2] as Extract<FigureWindowItem, { kind: "drawing" }>), error: "Builder timed out." };
		const html = renderToStaticMarkup(<FigureWindow api={api(failed)} areaRef={{ current: null }} />);
		assert.match(html, />Failed</);
		assert.match(html, /data-testid="pen-sketch" data-still=""/);
		assert.doesNotMatch(html, /lh-sketch-nib/);
		assert.match(html, /The demo could not be built\./);
		assert.match(html, /data-testid="figure-drawing-error"[^>]*>Builder timed out\.</);
	});
});

let current: FigureWindowApi | undefined;
let root: Root | undefined, host: HTMLElement | undefined;
function Harness({ record, jobs }: { record: LhMessage[]; jobs: JobRecord[] }) {
	const view = React.useMemo(() => projectView(record), [record]);
	current = useFigureWindowState({ record, view, languages: mermaid, streamingMessageId: null, jobs });
	return null;
}
async function render(props: Parameters<typeof Harness>[0]) {
	if (!root) {
		host = document.createElement("div");
		document.body.appendChild(host);
		root = createRoot(host);
	}
	await act(async () => { root!.render(<Harness {...props} />); });
	return current!;
}
afterEach(async () => {
	await act(async () => { root?.unmount(); });
	root = undefined; host?.remove(); host = undefined; current = undefined;
});

describe("the window's controller with jobs", () => {
	it("opens on a dispatched figure's drawing, then shows the delivered figure in its place", async () => {
		const before = dispatched.slice(0, 1);
		let state = await render({ record: before, jobs: [] });
		assert.equal(state.current, null);
		state = await render({ record: dispatched, jobs: [running[0]!] });
		assert.equal(state.current?.kind, "drawing", "the dispatch opens the window on its drawing");
		const delivered = [...dispatched, buildSubagentSteer({ id: "jv", kind: "visual", toolCallId: "v1" }, { svg: SVG } as never) as LhMessage];
		state = await render({ record: delivered, jobs: [{ ...running[0]!, status: "done" }] });
		assert.equal(state.current?.kind, "figure", "the figure replaces the drawing it was");
		assert.equal(state.items.some((item) => item.kind === "drawing"), false);
	});
	it("a drawing the window shows turns into its error in place when the job fails", async () => {
		let state = await render({ record: dispatched, jobs: [running[0]!] });
		const key = state.current!.key;
		state = await render({ record: dispatched, jobs: [{ ...running[0]!, status: "error", error: "Maker failed." }] });
		assert.equal(state.current?.key, key);
		assert.equal((state.current as Extract<FigureWindowItem, { kind: "drawing" }>).error, "Maker failed.");
	});
	it("a job that had already failed before the page opened is no drawing", async () => {
		const state = await render({ record: dispatched, jobs: [{ ...running[0]!, status: "error", error: "Old failure." }] });
		assert.equal(state.items.some((item) => item.kind === "drawing"), false);
		assert.equal(state.current, null);
	});
});
