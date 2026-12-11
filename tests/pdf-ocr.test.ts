/** Scanned PDF pages read by the Vision model (finals-week plan #7): faux
 * model, fake renderer, no network. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { createCanvas } from "@napi-rs/canvas";
import { createFauxCore, fauxAssistantMessage, fauxText, type TranscriptContext } from "@earendil-works/pi-ai";
import type { PiEngine } from "../src/agent/models.ts";
import type { HeadlessApi } from "../src/agent/subagents/headless.ts";
import type { PdfPage } from "../src/agent/subagents/pdf-markdown.ts";
import { joinPages } from "../src/agent/subagents/pdf-markdown.ts";
import { cancelOcr, ocrProgress, ocrScannedPages } from "../src/server/pdf-ocr.ts";

function png(): Buffer {
	const canvas = createCanvas(40, 30);
	const context = canvas.getContext("2d");
	context.fillStyle = "#222";
	context.fillRect(0, 0, 40, 30);
	return canvas.toBuffer("image/png");
}

/** The model answers by the page number in the prompt. */
function engineFor(answers: Record<number, string>, onCall?: () => Promise<void>) {
	const faux = createFauxCore({ tokenSize: { min: 8, max: 8 } });
	const contexts: TranscriptContext[] = [];
	const respond = async (context: TranscriptContext) => {
		contexts.push(structuredClone(context));
		await onCall?.();
		const prompt = JSON.stringify(context.messages.at(-1));
		const page = Number(/Page (\d+)\./.exec(prompt)?.[1]);
		return fauxAssistantMessage([fauxText(answers[page] ?? "")]);
	};
	faux.setResponses(Array.from({ length: 10 }, () => respond));
	const base = faux.getModel();
	const engine: PiEngine = { model: { ...base, input: ["text", "image"] }, streamFn: (model, context, options) => faux.streamSimple(model, context, options) };
	return { engine, contexts };
}

function headless(rendered: number[]): HeadlessApi {
	return {
		available: () => true,
		unavailableReason: () => null,
		runDemo: async () => { throw new Error("unexpected"); },
		renderSvg: async () => { throw new Error("unexpected"); },
		renderPdfPages: async (_file, pages) => { rendered.push(...pages); return pages.map((page) => ({ page, png: png() })); },
	};
}

const scanned: PdfPage[] = [
	{ kind: "image-only", number: 1 },
	{ kind: "text", number: 2, markdown: "Typed page." },
	{ kind: "image-only", number: 3 },
	{ kind: "empty", number: 4 },
];

test("only the image-only pages are rendered and read; the model's Markdown replaces them in place", async () => {
	const rendered: number[] = [];
	const { engine, contexts } = engineFor({ 1: "```markdown\n# Week 2\n\n$$E=mc^2$$\n```", 3: "" });
	const result = await ocrScannedPages(new Uint8Array([1, 2, 3]), scanned, { engine, headless: headless(rendered) });
	assert.deepEqual(rendered.sort(), [1, 3]);
	assert.equal(contexts.length, 2);
	assert.ok(contexts.every((c) => JSON.stringify(c).includes("\"type\":\"image\"")), "each call sees the page image");
	assert.equal(result.read, 1);
	assert.deepEqual(result.pages, [
		{ kind: "text", number: 1, markdown: "# Week 2\n\n$$E=mc^2$$" },
		{ kind: "text", number: 2, markdown: "Typed page." },
		{ kind: "image-only", number: 3 },
		{ kind: "empty", number: 4 },
	]);
	assert.equal(joinPages(result.pages), "--- Page 1 ---\n\n# Week 2\n\n$$E=mc^2$$\n\n--- Page 2 ---\n\nTyped page.");
	assert.ok(result.steps.length >= 2, "every call's usage is kept for billing");
	assert.match(result.model, /:/);
});

test("a job reports progress while it runs and stops when cancelled", async () => {
	let release!: () => void;
	const gate = new Promise<void>((resolve) => { release = resolve; });
	let calls = 0;
	const { engine } = engineFor({ 1: "one", 3: "three" }, async () => { calls++; if (calls === 1) await gate; });
	const run = ocrScannedPages(new Uint8Array([1]), scanned, { engine, headless: headless([]), jobId: "ocr_testjob01" });
	await new Promise((resolve) => setTimeout(resolve, 30));
	assert.deepEqual(ocrProgress("ocr_testjob01"), { done: calls >= 2 ? 1 : 0, total: 2 });
	assert.equal(cancelOcr("ocr_testjob01"), true);
	release();
	await assert.rejects(run, (error: Error) => error.name === "AbortError");
	assert.equal(ocrProgress("ocr_testjob01"), null, "a finished job leaves the registry");
	assert.equal(cancelOcr("ocr_testjob01"), false);
});

test("a cancel sent before the job starts is held, and the job stops before any page is rendered or read", async () => {
	const rendered: number[] = [];
	const { engine, contexts } = engineFor({ 1: "one", 3: "three" });
	assert.equal(cancelOcr("ocr_testjob03"), false, "nothing is running yet");
	await assert.rejects(ocrScannedPages(new Uint8Array([1]), scanned, { engine, headless: headless(rendered), jobId: "ocr_testjob03" }),
		(error: Error) => error.name === "AbortError");
	assert.deepEqual(rendered, []);
	assert.equal(contexts.length, 0);
	assert.equal(ocrProgress("ocr_testjob03"), null);
	// The held cancel was used up: the same id runs again.
	const again = await ocrScannedPages(new Uint8Array([1]), scanned, { engine, headless: headless(rendered), jobId: "ocr_testjob03" });
	assert.equal(again.read, 2);
});

test("one page failing stops the other workers, and the job and its PDF stay until they have all settled", async () => {
	const pages: PdfPage[] = [1, 2, 3, 4, 5].map((number) => ({ kind: "image-only", number }));
	const rendered: number[] = [];
	const fileThere: boolean[] = [];
	const failing: HeadlessApi = {
		...headless([]),
		renderPdfPages: async (file, wanted) => {
			rendered.push(...wanted);
			if (wanted.includes(2)) throw new Error("render failed");
			await new Promise((resolve) => setTimeout(resolve, 60));
			fileThere.push(fs.existsSync(file));
			return wanted.map((page) => ({ page, png: png() }));
		},
	};
	const { engine, contexts } = engineFor({ 1: "one", 3: "three", 4: "four", 5: "five" });
	const run = ocrScannedPages(new Uint8Array([1]), pages, { engine, headless: failing, jobId: "ocr_testjob02" });
	await new Promise((resolve) => setTimeout(resolve, 20));
	assert.notEqual(ocrProgress("ocr_testjob02"), null, "still registered (and cancellable) while siblings are in flight");
	await assert.rejects(run, /render failed/);
	assert.deepEqual(rendered.sort(), [1, 2, 3], "no worker takes another page after the failure");
	assert.deepEqual(fileThere, [true, true], "the PDF outlives every render still running");
	assert.equal(contexts.length, 0, "no vision call starts after the failure");
	assert.equal(ocrProgress("ocr_testjob02"), null);
});
