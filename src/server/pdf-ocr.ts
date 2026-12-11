import { createHash, randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import type { Message, Usage } from "@earendil-works/pi-ai";
import type { PiEngine } from "../agent/models.ts";
import { piEngineForSpec } from "../agent/models.ts";
import { isSubscriptionProvider } from "../agent/subscription-connections.ts";
import { processImage } from "../agent/image-processing/index.ts";
import { getHeadless, type HeadlessApi } from "../agent/subagents/headless.ts";
import { streamOnce } from "../agent/subagents/visual-maker.ts";
import type { PdfPage } from "../agent/subagents/pdf-markdown.ts";
import { callUsageSteps } from "../core/fallback-usage.ts";
import type { CallUsage } from "../core/contracts/chat.ts";
import { resolveRoleSpec } from "../core/settings-resolution.ts";
import { providerKeyPresent } from "./keys.ts";
import { refreshConnectionCatalog } from "./model-catalog.ts";
import { callCost } from "./pricing.ts";
import { graphStoreFor, stores } from "./stores.ts";

/**
 * READING SCANNED PDF PAGES (finals-week plan #7, 2026-12-11): a page with
 * no text layer is rendered and transcribed by the vision slot's model (the
 * pdfReader role) into Markdown — formulas in LaTeX, tables as Markdown
 * tables — so a scanned handout imports like a typed one. It never starts
 * by itself: the notes import first reports how many pages need it and what
 * it should cost (ocrQuote), and the learner confirms. Progress and cancel
 * go through the job registry below, keyed by an id the client mints.
 */

const INSTRUCTIONS = `You transcribe one page of a learner's scanned study material (lecture notes, a textbook page, a handout, an exam paper) into Markdown.

- Keep the page's own language and wording. Do not translate, summarize, correct or add commentary.
- Headings as #/##/###, lists as - or 1., emphasis only where the page shows it.
- Every formula in LaTeX: $…$ inline, $$…$$ on its own line for displayed equations.
- Tables as Markdown tables.
- A diagram, chart or picture: one line, [Figure: what it shows, with its labels].
- Handwriting: transcribe what you can read; mark an unreadable word as [?].
- Leave out page numbers, running headers and footers.

Reply with the Markdown only. If the page has nothing readable, reply with nothing.`;

/** Rough per-page token counts for the quote: one page image plus the
 * instructions in, one dense page of Markdown out. */
const QUOTE_INPUT_TOKENS_PER_PAGE = 1_900;
const QUOTE_OUTPUT_TOKENS_PER_PAGE = 900;
/** Pages read at once. */
const CONCURRENCY = 3;
/** The render: sharp enough for small print and subscripts. */
const RENDER = { dpi: 200, fitLongSide: 2000 };

export interface OcrQuote {
	/** Pages without a text layer: what OCR would read. */
	pages: number;
	/** "provider:id" of the vision slot's model; null = none configured. */
	model: string | null;
	/** Estimated dollars; null when the model has no known price. */
	estimatedUsd: number | null;
}

export class OcrUnavailableError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "OcrUnavailableError";
	}
}

/** The vision slot's model for OCR, or null when none is configured. */
function ocrSpec() {
	return resolveRoleSpec("pdfReader", stores.settingsStore.readSettings());
}

export function ocrQuote(pages: number): OcrQuote {
	const spec = ocrSpec();
	if (!spec) return { pages, model: null, estimatedUsd: null };
	const model = `${spec.provider}:${spec.id}`;
	const cost = callCost({ inputTokens: pages * QUOTE_INPUT_TOKENS_PER_PAGE, outputTokens: pages * QUOTE_OUTPUT_TOKENS_PER_PAGE, cacheReadTokens: 0, cacheWriteTokens: 0, cacheWrite1hTokens: 0 }, model);
	return { pages, model, estimatedUsd: cost };
}

async function ocrEngine(): Promise<PiEngine> {
	const spec = ocrSpec();
	if (!spec) throw new OcrUnavailableError("Set up a Vision model to read scanned pages.");
	if (isSubscriptionProvider(spec.provider)) await refreshConnectionCatalog(spec.provider);
	if (!providerKeyPresent(spec.provider)) throw new OcrUnavailableError(`Add a key for ${spec.provider} to read scanned pages.`);
	try {
		return piEngineForSpec(spec, false, { captured() {}, beforeDispatch() {}, noDispatch() {} },
			() => stores.settingsStore.readSettings()?.models?.vision?.cacheRetention);
	} catch {
		throw new OcrUnavailableError("The Vision model is unavailable.");
	}
}

// ── Jobs: progress and cancel ─────────────────────────────────────────────

export interface OcrProgress { done: number; total: number }
interface OcrJob extends OcrProgress { controller: AbortController }

interface OcrJobsGlobal { __lhOcrJobs?: Map<string, OcrJob>; __lhOcrEarlyCancels?: Map<string, number> }
/** One registry per server process (Next compiles each route separately). */
const jobs: Map<string, OcrJob> = ((globalThis as typeof globalThis & OcrJobsGlobal).__lhOcrJobs ??= new Map());
/** Cancels that came before their job started (the upload or the PDF's
 * conversion was still running), by job id → when; the job stops as it
 * registers. Bounded, and each kept a while only: an id whose import never
 * reaches OCR is not kept forever. */
const earlyCancels: Map<string, number> = ((globalThis as typeof globalThis & OcrJobsGlobal).__lhOcrEarlyCancels ??= new Map());
const EARLY_CANCEL_MS = 10 * 60_000;
const EARLY_CANCEL_MAX = 100;

export const OCR_JOB_ID = /^[A-Za-z0-9_-]{8,64}$/;

export function ocrProgress(id: string): OcrProgress | null {
	const job = jobs.get(id);
	return job ? { done: job.done, total: job.total } : null;
}

const cancelled = () => new DOMException("OCR cancelled", "AbortError");

/** Cancel a job: a running one stops now (true); one not started yet is
 * held, and stops before its first Vision call when it starts (false). */
export function cancelOcr(id: string): boolean {
	const job = jobs.get(id);
	if (job) {
		job.controller.abort(cancelled());
		return true;
	}
	const now = Date.now();
	for (const [key, at] of earlyCancels) if (now - at > EARLY_CANCEL_MS) earlyCancels.delete(key);
	earlyCancels.delete(id);
	earlyCancels.set(id, now);
	for (const key of earlyCancels.keys()) {
		if (earlyCancels.size <= EARLY_CANCEL_MAX) break;
		earlyCancels.delete(key);
	}
	return false;
}

export interface OcrResult {
	pages: PdfPage[];
	/** Pages that came back with text. */
	read: number;
	model: string;
	steps: CallUsage[];
}

export interface OcrOptions {
	jobId?: string;
	signal?: AbortSignal;
	/** Test seams. */
	engine?: PiEngine;
	headless?: HeadlessApi;
}

/** Transcribe the image-only pages of a converted PDF, in place: each comes
 * back as a text page (or stays image-only when the model read nothing). */
export async function ocrScannedPages(bytes: Uint8Array, pages: readonly PdfPage[], options: OcrOptions = {}): Promise<OcrResult> {
	const targets = pages.filter((p) => p.kind === "image-only").map((p) => p.number);
	const controller = new AbortController();
	const signal = options.signal ? AbortSignal.any([options.signal, controller.signal]) : controller.signal;
	const job: OcrJob = { done: 0, total: targets.length, controller };
	if (options.jobId) {
		if (jobs.has(options.jobId)) throw new OcrUnavailableError("This OCR job is already running.");
		jobs.set(options.jobId, job);
		const at = earlyCancels.get(options.jobId);
		if (at !== undefined) {
			earlyCancels.delete(options.jobId);
			if (Date.now() - at <= EARLY_CANCEL_MS) controller.abort(cancelled());
		}
	}
	const file = path.join(os.tmpdir(), `lh-ocr-${randomUUID()}.pdf`);
	try {
		signal.throwIfAborted();
		const engine = options.engine ?? await ocrEngine();
		const headless = options.headless ?? getHeadless();
		const model = `${engine.model.provider}:${engine.model.id}`;
		await fs.writeFile(file, bytes);
		const steps: CallUsage[] = [];
		const read = new Map<number, string>();
		const queue = [...targets];
		const worker = async () => {
			for (;;) {
				signal.throwIfAborted();
				const number = queue.shift();
				if (number === undefined) return;
				const [rendered] = await headless.renderPdfPages(file, [number], RENDER);
				signal.throwIfAborted();
				if (rendered) {
					const markdown = await transcribe(engine, rendered.png, number, signal, (usage) => steps.push(...callUsageSteps(usage, model)));
					if (markdown) read.set(number, markdown);
				}
				job.done++;
			}
		};
		// One worker failing stops the others (their vision calls take the
		// signal), and every worker settles before the finally removes the job
		// and the PDF: no request keeps running, out of cancel's reach, after
		// the import has reported the failure.
		let failed = false;
		let failure: unknown;
		const guarded = async () => {
			try {
				await worker();
			} catch (error) {
				if (!failed) { failed = true; failure = error; }
				controller.abort(error);
			}
		};
		await Promise.all(Array.from({ length: Math.min(CONCURRENCY, targets.length) }, guarded));
		if (failed) throw failure;
		signal.throwIfAborted();
		return {
			pages: pages.map((p) => (p.kind === "image-only" && read.has(p.number) ? { kind: "text", number: p.number, markdown: read.get(p.number)! } : p)),
			read: read.size,
			model,
			steps,
		};
	} finally {
		if (options.jobId && jobs.get(options.jobId) === job) jobs.delete(options.jobId);
		await fs.rm(file, { force: true }).catch(() => {});
	}
}

/** What one OCR run spent, to bill once its source exists. */
export interface OcrSpend { startedAt: number; durationMs: number; model: string; steps: CallUsage[] }

/** Bill the Vision model's reading to the imported source (the same id the
 * pipeline mints: "src_" + the path's hash), as its own ledger entry with an
 * `ocr` stage. A source that never came to be has nothing to bill against;
 * the server log keeps the spend. */
export function billOcrToSource(projectId: string, filePath: string, spend: OcrSpend): void {
	const id = `src_${createHash("sha256").update(filePath).digest("hex").slice(0, 12)}`;
	const none = { model: spend.model, steps: [] as CallUsage[] };
	console.info(`[notes-import] OCR of ${filePath}: ${spend.steps.length} calls on ${spend.model} in ${spend.durationMs}ms`);
	graphStoreFor(projectId).appendSourceUsage(id, {
		startedAt: spend.startedAt,
		at: new Date().toISOString(),
		durationMs: spend.durationMs,
		stages: { extractor: none, auditor: none, ocr: { model: spend.model, steps: spend.steps } },
	});
}

async function transcribe(engine: PiEngine, png: Buffer, page: number, signal: AbortSignal, onUsage: (usage: Usage) => void): Promise<string> {
	const shown = await processImage(png, "image/png", { resizeOptions: engine.model.inputLimits?.images?.resize });
	if (!shown.ok) return "";
	const messages: Message[] = [{
		role: "user",
		content: [{ type: "text", text: [`Page ${page}.`, ...shown.hints].join("\n") }, { type: "image", data: shown.data, mimeType: shown.mimeType }],
		timestamp: Date.now(),
	}];
	const reply = await streamOnce(engine, INSTRUCTIONS, messages, [], `ocr-${randomUUID()}`, engine.level, signal);
	onUsage(reply.usage);
	if (reply.stopReason === "error" || reply.stopReason === "aborted") {
		signal.throwIfAborted();
		throw new OcrUnavailableError(reply.errorMessage ? `The Vision model failed: ${reply.errorMessage}` : "The Vision model failed.");
	}
	return reply.content
		.filter((c): c is { type: "text"; text: string } => c.type === "text")
		.map((c) => c.text)
		.join("")
		.replace(/^```(?:markdown|md)?\s*\n([\s\S]*?)\n```\s*$/i, "$1")
		.trim();
}
