/**
 * The figure window's 「正在画」 items (components/figure-window-items.ts
 * jobItems, components/artifacts/drawing-window.tsx): a figure or demo the
 * teacher dispatched shows as a drawing until it is made, then as itself,
 * before its delivery (held back as a ready drawing while a prediction
 * question is open); a failure this page watched shows its error.
 */

import React, { act } from "react";
(globalThis as Record<string, unknown>).React = React;

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { buildAbortSteer, buildJobFailureSteer, buildSubagentSteer, setSteerUiInverted } from "../src/core/contracts.ts";
import { projectView, type JobRecord, type LhMessage } from "../src/core/index.ts";
import { demoItemKey, drawingItemKey, figureItemKey, figureWindowItems, jobItems, formatElapsed, type FigureWindowItem } from "../components/figure-window-items.ts";
import { diagramLanguages, FigureWindowContext, useFigureWindowState, type FigureWindowApi } from "../components/figure-window-context.tsx";
import { FigureWindow } from "../components/figure-window.tsx";
import { DispatchCard } from "../components/artifacts/dispatch-card.tsx";
import { JobsContext } from "../components/jobs-context.ts";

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
const DEMO = { title: "Thin-film colours", html: "<p>thickness</p>" };
/** Both made, neither delivered yet. */
const made = [
	job("jv", "visual", "v1", { status: "done", result: { svg: SVG } as never }),
	job("jd", "demo", "d1", { status: "done", result: DEMO as never }),
];
const deliver = (record: LhMessage[], j: JobRecord) => [...record, buildSubagentSteer(j, j.result as never) as LhMessage];
const QUIZ = {
	nodeId: "n1", question: "Which is continuous?",
	options: [{ label: "Alpha", value: "a" }, { label: "Beta", value: "b" }, { label: "Gamma", value: "c" }],
	correctAnswer: "b", explanation: "Because.",
};
/** The teacher's next message poses a question of this type. */
const asking = (type: "predict" | "check") => [...dispatched, assistant("a2", [{ type: "toolCall", id: "q1", name: "quiz", arguments: { ...QUIZ, type } }])];
const answer = { id: "r_q1", role: "toolResult", toolCallId: "q1", toolName: "quiz", content: [{ type: "text", text: "b" }], details: { kind: "quiz" }, isError: false, timestamp: 2 } as unknown as LhMessage;
type Drawing = Extract<FigureWindowItem, { kind: "drawing" }>;
const errorOf = (item: FigureWindowItem | undefined) => (item?.kind === "drawing" ? item.error : undefined);

describe("figures and demos being made", () => {
	it("each pending job is a drawing at its tool call, named by the demo's title or as a new figure", () => {
		const items = figureWindowItems({ record: dispatched, view: projectView(dispatched), figureLanguages: mermaid, jobs: running, locale: "zh" });
		assert.deepEqual(items.map((item) => item.kind), ["diagram", "drawing", "drawing"]);
		assert.deepEqual(items.slice(1).map((item) => item.name), ["新图", "Thin-film colours"]);
		assert.equal(items[1]!.key, drawingItemKey("jv"));
		assert.equal((items[1] as Extract<FigureWindowItem, { kind: "drawing" }>).error, undefined);
	});
	it("a finished job shows its figure or demo at once, at its tool call, under the key its delivery will have", () => {
		const items = figureWindowItems({ record: dispatched, view: projectView(dispatched), figureLanguages: mermaid, jobs: made, locale: "zh" });
		assert.deepEqual(items.map((item) => item.kind), ["diagram", "figure", "demo"], "not delivered yet: no drawing that says it is still being made");
		assert.deepEqual(items.slice(1).map((item) => item.key), [figureItemKey("steer_jv"), demoItemKey("steer_jd")]);
		assert.deepEqual(items.slice(1).map((item) => item.name), ["新图", "Thin-film colours"]);
		assert.equal((items[2] as Extract<FigureWindowItem, { kind: "demo" }>).result.html, DEMO.html);

		const delivered = deliver(deliver(dispatched, made[0]!), made[1]!);
		const after = figureWindowItems({ record: delivered, view: projectView(delivered), figureLanguages: mermaid, jobs: made });
		assert.deepEqual(after.map((item) => item.kind), ["diagram", "figure", "demo"]);
		assert.deepEqual(after.slice(1).map((item) => item.key), items.slice(1).map((item) => item.key), "the delivery takes the same place in the window");
	});
	it("a finished one's invert switch is the one set before its delivery, which its job keeps", () => {
		const switched = [{ ...made[0]!, ui: { inverted: true } }, made[1]!];
		const items = figureWindowItems({ record: dispatched, view: projectView(dispatched), figureLanguages: mermaid, jobs: switched });
		assert.deepEqual(items.slice(1).map((item) => item.kind === "figure" || item.kind === "demo" ? item.inverted : undefined), [true, false]);
		const delivered = setSteerUiInverted(deliver(dispatched, made[0]!), "steer_jv", true);
		const after = figureWindowItems({ record: delivered, view: projectView(delivered), figureLanguages: mermaid, jobs: switched });
		const figure = after.find((item) => item.key === figureItemKey("steer_jv"));
		assert.equal(figure?.kind === "figure" && figure.inverted, true, "delivered, the steer carries it");
	});
	it("a finished job without a usable result stays a drawing until its failure arrives", () => {
		const unusable = [job("jv", "visual", "v1", { status: "done", result: { svg: "" } as never })];
		const item = jobItems(unusable, projectView(dispatched), none).get("v1") as Drawing;
		assert.equal(item.kind, "drawing");
		assert.equal(item.ready, undefined);
		assert.equal(item.error, undefined);
	});
	it("an open prediction holds a finished one back as a ready drawing; a check question, an answered prediction or a delivery does not", () => {
		const items = (record: LhMessage[]) => figureWindowItems({ record, view: projectView(record), figureLanguages: mermaid, jobs: made });
		const held = items(asking("predict"));
		assert.deepEqual(held.map((item) => item.kind), ["diagram", "drawing", "drawing"]);
		assert.deepEqual(held.slice(1).map((item) => item.key), [drawingItemKey("jv"), drawingItemKey("jd")], "the drawing it was keeps its place");
		assert.deepEqual(held.slice(1).map((item) => (item as Drawing).ready), [true, true]);
		const stillMaking = jobItems(running, projectView(asking("predict")), none, { holdResults: true }).get("d1") as Drawing;
		assert.equal(stillMaking.ready, undefined, "one still being made is not ready");

		assert.deepEqual(items(asking("check")).map((item) => item.kind), ["diagram", "figure", "demo"]);
		assert.deepEqual(items([...asking("predict"), answer]).map((item) => item.kind), ["diagram", "figure", "demo"]);
		const delivered = deliver(asking("predict"), made[1]!);
		assert.deepEqual(items(delivered).map((item) => item.kind), ["diagram", "drawing", "demo"], "a delivered demo is the teacher's to show");
	});
	it("an abort leaves no drawing; a failure shows its error only when this page saw the job running", () => {
		const aborted = [...dispatched, buildAbortSteer({ id: "jv", kind: "visual", toolCallId: "v1" }) as LhMessage];
		assert.equal(jobItems([job("jv", "visual", "v1", { status: "error", error: "Aborted by learner" })], projectView(aborted), new Set(["jv"])).size, 0);

		const failedJob = [job("jv", "visual", "v1", { status: "error", error: "The maker could not verify the figure." })];
		assert.equal(jobItems(failedJob, projectView(dispatched), none).size, 0, "an old failure is the transcript's card");
		assert.equal(errorOf(jobItems(failedJob, projectView(dispatched), new Set(["jv"])).get("v1")), "The maker could not verify the figure.");

		const failureResult = [...dispatched, buildSubagentSteer({ id: "jv", kind: "visual", toolCallId: "v1" }, { svg: "", notes: "could not draw" } as never) as LhMessage];
		assert.ok(errorOf(jobItems(failedJob, projectView(failureResult), new Set(["jv"])).get("v1")), "a failure result does not replace it");
		const failedDelivery = [...dispatched, buildJobFailureSteer({ id: "jv", kind: "visual", toolCallId: "v1" }, "recovery failed") as LhMessage];
		assert.equal(errorOf(jobItems([job("jv", "visual", "v1", { status: "error" })], projectView(failedDelivery), new Set(["jv"]), { locale: "zh" }).get("v1")), "recovery failed");
		const madeButUndelivered = [...dispatched, buildJobFailureSteer({ id: "jv", kind: "visual", toolCallId: "v1" }, "delivery failed") as LhMessage];
		assert.equal(errorOf(jobItems([made[0]!], projectView(madeButUndelivered), new Set(["jv"])).get("v1")), "delivery failed", "a failed delivery is a failure even with a result");
	});
	it("only figures and demos draw", () => {
		assert.equal(jobItems([{ ...job("jr", "visual", "r1"), kind: "research" }], [], none).size, 0);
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
	it("one held back for a prediction shows the sketch still and says it is ready, with no clock", () => {
		const ready = { ...(items[2] as Drawing), ready: true as const };
		const html = renderToStaticMarkup(<FigureWindow api={api(ready)} areaRef={{ current: null }} />);
		assert.match(html, />Ready</, "the tag says it is made");
		assert.match(html, /data-testid="figure-drawing-window" data-ready="" aria-busy="false"/);
		assert.match(html, /data-testid="pen-sketch" data-still=""/);
		assert.doesNotMatch(html, /lh-sketch-nib/);
		assert.match(html, /The demo is ready\. It shows once you answer this question\./);
		assert.doesNotMatch(html, /figure-drawing-elapsed/);
		assert.doesNotMatch(html, /Building the demo/);
	});
	it("a finished demo runs in the window before its delivery", () => {
		const shown = figureWindowItems({ record: dispatched, view: projectView(dispatched), figureLanguages: mermaid, jobs: made });
		const html = renderToStaticMarkup(<FigureWindow api={{ ...api(shown[2]!), items: shown }} areaRef={{ current: null }} />);
		assert.match(html, /data-item-kind="demo"/);
		assert.match(html, /data-testid="demo-iframe"/);
		assert.doesNotMatch(html, /figure-drawing-window/);
	});
});

describe("a finished figure or demo's dispatch line", () => {
	const windowOf = (jobs: JobRecord[], record: LhMessage[], pick: (items: FigureWindowItem[]) => FigureWindowItem | null = () => null, toggle = (_item: FigureWindowItem) => {}): FigureWindowApi => {
		const items = figureWindowItems({ record, view: projectView(record), figureLanguages: mermaid, jobs });
		return { items, current: pick(items), itemOf: (key) => items.find((item) => item.key === key), show() {}, toggle, close() {} };
	};
	const line = (jobs: JobRecord[], windowApi: FigureWindowApi | null, toolCallId = "d1", kind: "demo" | "visual" = "demo") => (
		<JobsContext.Provider value={jobs}>
			<FigureWindowContext.Provider value={windowApi}><DispatchCard toolCallId={toolCallId} kind={kind} /></FigureWindowContext.Provider>
		</JobsContext.Provider>
	);
	const html = (...args: Parameters<typeof line>) => renderToStaticMarkup(line(...args));
	const button = /<button type="button" data-testid="dispatch-settled" data-item-kind="([a-z]+)" aria-pressed="(true|false)"/;

	it("opens the made demo before its delivery, and says when the window shows it", () => {
		const closed = html(made, windowOf(made, dispatched));
		assert.deepEqual(button.exec(closed)?.slice(1), ["demo", "false"]);
		assert.match(closed, />finished</, "still the finished line");
		assert.match(closed, />Open</);
		const shown = html(made, windowOf(made, dispatched, (items) => items.find((item) => item.kind === "demo")!));
		assert.deepEqual(button.exec(shown)?.slice(1), ["demo", "true"]);
		assert.match(shown, />Showing</);
	});
	it("a figure's line too; after the delivery it opens the same item", () => {
		assert.deepEqual(button.exec(html(made, windowOf(made, dispatched), "v1", "visual"))?.slice(1), ["figure", "false"]);
		const delivered = deliver(dispatched, made[1]!);
		const windowApi = windowOf(made, delivered);
		assert.equal(windowApi.itemOf(demoItemKey("steer_jd"))?.kind, "demo");
		assert.deepEqual(button.exec(html(made, windowApi))?.slice(1), ["demo", "false"]);
	});
	it("while a prediction holds it back, it opens the drawing that says it is ready", () => {
		assert.deepEqual(button.exec(html(made, windowOf(made, asking("predict"))))?.slice(1), ["drawing", "false"]);
	});
	it("a running, failed or unusable job, and a page without the window, keep their old lines", () => {
		assert.doesNotMatch(html(running, windowOf(running, dispatched)), /dispatch-settled/, "running: the activity card");
		const failed = [job("jd", "demo", "d1", { status: "error", error: "Builder timed out." })];
		assert.match(html(failed, windowOf(failed, dispatched, () => null)), /<div[^>]*data-testid="dispatch-settled"[^>]*>.*failed/);
		const unusable = [job("jd", "demo", "d1", { status: "done", result: { title: "x", html: "" } as never })];
		assert.match(html(unusable, windowOf(unusable, dispatched)), /<div[^>]*data-testid="dispatch-settled"/, "nothing to show: not a button");
		assert.match(html(made, null), /<div[^>]*data-testid="dispatch-settled"/, "no figure window (previews, tests)");
	});
	it("a click toggles the window on it", async () => {
		const toggled: FigureWindowItem[] = [];
		const box = document.createElement("div");
		document.body.appendChild(box);
		const clickRoot = createRoot(box);
		await act(async () => { clickRoot.render(line(made, windowOf(made, dispatched, () => null, (item) => toggled.push(item)))); });
		await act(async () => { (box.querySelector('[data-testid="dispatch-settled"]') as HTMLElement).click(); });
		assert.deepEqual(toggled.map((item) => item.key), [demoItemKey("steer_jd")]);
		await act(async () => { clickRoot.unmount(); });
		box.remove();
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
	it("a finished demo opens the window while a check question is open, and its delivery changes nothing there", async () => {
		const record = asking("check");
		let state = await render({ record, jobs: [running[1]!] });
		assert.equal(state.current?.kind, "drawing");
		state = await render({ record, jobs: [made[1]!] });
		assert.equal(state.current?.kind, "demo", "made: the window turns to the demo, not a drawing that is still being made");
		const key = state.current!.key;
		const delivered = deliver([...record, answer], made[1]!);
		state = await render({ record: delivered, jobs: [made[1]!] });
		assert.equal(state.current?.key, key, "the delivered demo is the same item");
		assert.equal(state.items.filter((item) => item.kind === "demo").length, 1);
	});
	it("a demo made during a prediction waits as a ready drawing, then opens once the prediction is answered", async () => {
		const record = asking("predict");
		let state = await render({ record, jobs: [running[1]!] });
		const drawingKey = state.current!.key;
		state = await render({ record, jobs: [made[1]!] });
		assert.equal(state.current?.key, drawingKey, "still the drawing, in place");
		assert.equal((state.current as Drawing).ready, true);
		state = await render({ record: [...record, answer], jobs: [made[1]!] });
		assert.equal(state.current?.kind, "demo", "answered: the window opens on the demo");
	});
	it("a job that had already failed before the page opened is no drawing", async () => {
		const state = await render({ record: dispatched, jobs: [{ ...running[0]!, status: "error", error: "Old failure." }] });
		assert.equal(state.items.some((item) => item.kind === "drawing"), false);
		assert.equal(state.current, null);
	});
});
