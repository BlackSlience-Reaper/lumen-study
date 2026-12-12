/**
 * THE FIGURE WINDOW's contents (owner, 2026-12-11: "所有这种图、demo等，生成完
 * 之后额外开一个小窗口显示，链接打开的也是这个窗口"). Figures, demos, the
 * learner's images the teacher shows and the diagrams the teacher draws in
 * its own text no longer take the lesson's column: the transcript keeps one
 * line per item, and a single floating window shows one item at a time,
 * stepping through all of them in transcript order.
 *
 * A figure or demo still being made shows there too (2026-12-11, "正在画"):
 * a drawing item for each pending visual/demo job, which the delivered
 * result replaces when it lands.
 *
 * A finished one shows at once (owner, 2026-12-12, "修复demo一直不显示的问
 * 题"), before it reaches the teacher: delivery waits out an open question,
 * and the window must not keep saying it is still being made. Only an open
 * prediction question holds it back, as a drawing that says it is ready:
 * the result must not answer the prediction.
 *
 * Pure: the item list, which items are new since the session opened, and
 * the window's frame geometry. The components live in figure-window.tsx.
 */

import { fromMarkdown } from "mdast-util-from-markdown";
import { mathFromMarkdown } from "mdast-util-math";
import { math } from "micromark-extension-math";
import {
	normalizeQuizType,
	pluginQuestionCallsOf,
	questionCallsOf,
	steerIdOf,
	textPartMessageId,
	transcriptRefsOf,
	transformMathDelimiters,
	withoutLiveQuestionPlaceholders,
	type DemoResult,
	type JobRecord,
	type LhMessage,
	type LhViewMessage,
	type LhViewPart,
	type ShowImageDetails,
	type SubagentArtifactData,
	type SubagentResultMeta,
	type VisualResult,
} from "@/src/core";
import { clampDragged, type FloatViewport } from "./float-viewport";
import { figureStrings } from "./i18n/figures";
import type { AppLanguage } from "@/src/core";

export type FigureWindowKind = "figure" | "demo" | "image" | "diagram" | "drawing";

interface ItemBase {
	/** Stable across re-renders and id reconciliation (see the *ItemKey functions). */
	key: string;
	/** What the transcript line and the window's title bar call it. */
	name: string;
}

/** A figure the visual sub-agent delivered. */
export interface FigureWindowFigure extends ItemBase {
	kind: "figure";
	/** The delivery marker's id (the steer view message id). */
	messageId: string;
	result: VisualResult;
	/** The persisted invert switch (details.ui.inverted). */
	inverted: boolean;
}

/** A demo the demo sub-agent delivered. */
export interface FigureWindowDemo extends ItemBase {
	kind: "demo";
	messageId: string;
	result: DemoResult;
	inverted: boolean;
}

/** One of the learner's images the teacher showed (show_image). */
export interface FigureWindowImage extends ItemBase {
	kind: "image";
	toolCallId: string;
	details: ShowImageDetails;
}

/** A diagram fence in the teacher's own text (mermaid, or a plugin's static figure language). */
export interface FigureWindowDiagram extends ItemBase {
	kind: "diagram";
	language: string;
	/** The fence body, trailing newlines removed. */
	source: string;
	/** The fence's info string after the language (plugins read it). */
	meta?: string;
	/** The native message the fence is written in, when known (comments and render reports need it). */
	messageId?: string;
}

/** A figure or demo still being made (a visual or demo job), one held back
 *  while a prediction question is open, or one that failed while this page
 *  watched it. */
export interface FigureWindowDrawing extends ItemBase {
	kind: "drawing";
	jobId: string;
	/** What is being made. */
	job: "visual" | "demo";
	/** When it was dispatched: the elapsed time counts from here. */
	startedAt: string;
	/** Made, and held back until the open prediction question is answered. */
	ready?: true;
	/** Once it failed: what went wrong. */
	error?: string;
}

export type FigureWindowItem = FigureWindowFigure | FigureWindowDemo | FigureWindowImage | FigureWindowDiagram | FigureWindowDrawing;

export const figureItemKey = (messageId: string) => `figure:${messageId}`;
export const drawingItemKey = (jobId: string) => `drawing:${jobId}`;
export const demoItemKey = (messageId: string) => `demo:${messageId}`;
export const imageItemKey = (toolCallId: string) => `image:${toolCallId}`;

/** The fence body as both the renderer and the scan see it: hast adds a
 *  final newline the mdast value does not have. */
export function normalizeDiagramSource(source: string): string {
	return source.replace(/(?:\r?\n)+$/, "");
}

/** By content, not by message: a streamed message's id can change when the
 *  record reconciles, and the same diagram twice is one item. */
export function diagramItemKey(language: string, source: string): string {
	return `diagram:${language}:${normalizeDiagramSource(source)}`;
}

/** A usable show_image result (the card's own check). */
export function isShowImageDetails(value: unknown): value is ShowImageDetails {
	const v = value as Partial<ShowImageDetails> | null | undefined;
	return (
		typeof v?.snapshotId === "string" &&
		/^[a-f0-9]{64}$/.test(v.snapshotId) &&
		(v.mimeType === "image/png" || v.mimeType === "image/jpeg") &&
		typeof v.path === "string" &&
		typeof v.width === "number" &&
		typeof v.height === "number"
	);
}

/** The learner's file name, without its directory. */
export function imageBaseName(path: string): string {
	return path.split(/[\\/]/).pop() || "image";
}

/** The teacher's caption, else the file name. */
export function imageItemName(details: Pick<ShowImageDetails, "path" | "caption">): string {
	return details.caption?.trim() || imageBaseName(details.path);
}

/** "figure-3" → "Figure 3"; anything else → "Figure". */
export function figureItemName(label: string | undefined, locale: AppLanguage = "en"): string {
	const n = label ? /^figure-(\d+)$/.exec(label)?.[1] : undefined;
	return figureStrings(locale).figureName(n);
}

type MdNode = {
	type: string;
	lang?: string | null;
	meta?: string | null;
	value?: string;
	position?: { start: { offset?: number }; end: { offset?: number } };
	children?: MdNode[];
};

/** Whether a fenced code node's source slice ends with its closing fence. */
function fenceClosed(text: string, node: MdNode): boolean {
	const start = node.position?.start.offset, end = node.position?.end.offset;
	if (start === undefined || end === undefined) return true;
	const lines = text.slice(start, end).split(/\r?\n/);
	if (lines.length < 2) return false;
	const open = /^\s*(`{3,}|~{3,})/.exec(lines[0]!)?.[1];
	if (!open) return true; // an indented code block has no fence to wait for
	const close = /^\s*(`{3,}|~{3,})\s*$/.exec(lines.at(-1)!)?.[1];
	return !!close && close[0] === open[0] && close.length >= open.length;
}

type Fence = { language: string; source: string; meta?: string; closed: boolean };

/** Parsed fences per text: the record's texts are immutable, and while a
 *  turn streams only its last text changes, so each text parses once. */
const fenceCache = new Map<string, Fence[]>();
const FENCE_CACHE_LIMIT = 4000;

function fencesOf(text: string): Fence[] {
	const cached = fenceCache.get(text);
	if (cached) return cached;
	const markdown = transformMathDelimiters(text);
	const tree = fromMarkdown(markdown, { extensions: [math({ singleDollarTextMath: true })], mdastExtensions: [mathFromMarkdown()] }) as MdNode;
	const fences: Fence[] = [];
	const walk = (node: MdNode) => {
		if (node.type === "code") {
			fences.push({
				language: node.lang ?? "",
				source: normalizeDiagramSource(node.value ?? ""),
				...(node.meta ? { meta: node.meta } : {}),
				closed: fenceClosed(markdown, node),
			});
			return;
		}
		for (const child of node.children ?? []) walk(child);
	};
	walk(tree);
	if (fenceCache.size >= FENCE_CACHE_LIMIT) fenceCache.clear();
	fenceCache.set(text, fences);
	return fences;
}

/**
 * The diagram fences of one piece of teacher text, in order: every fenced
 * block whose language is a figure language. `complete` false skips a last
 * fence still being written (its closing fence has not arrived).
 */
export function diagramFencesIn(text: string, languages: ReadonlySet<string>, complete = true): { language: string; source: string; meta?: string }[] {
	if (!/(`{3,}|~{3,})/.test(text)) return [];
	return fencesOf(text)
		.filter((fence) => languages.has(fence.language) && (complete || fence.closed))
		.map((fence) => ({ language: fence.language, source: fence.source, ...(fence.meta ? { meta: fence.meta } : {}) }));
}

function artifactOf(message: LhViewMessage): SubagentArtifactData | undefined {
	if (message.role !== "user") return undefined;
	return message.parts.find((part) => part.type === "data-subagent-artifact")?.data as SubagentArtifactData | undefined;
}

/** "m:ss" from milliseconds. */
export function formatElapsed(ms: number): string {
	const seconds = Math.max(0, Math.floor(ms / 1000));
	return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** A figure or demo result the window can show (not a failure result). */
function usableResult(kind: string, result: unknown): boolean {
	if (kind === "visual") return typeof (result as VisualResult | undefined)?.svg === "string" && (result as VisualResult).svg.length > 0;
	if (kind === "demo") {
		const demo = result as DemoResult | undefined;
		return typeof demo?.html === "string" && demo.html.length > 0 && typeof demo.title === "string";
	}
	return false;
}

/** A delivered figure or demo the window can show. */
function usableArtifact(artifact: SubagentArtifactData): boolean {
	return usableResult(artifact.kind, artifact.result);
}

/** Whether an open question (answerable, or still being posed) is a
 *  prediction: a quiz or explain call of type predict, or a plugin
 *  question posed as one. */
export function predictionOpen(record: readonly LhMessage[]): boolean {
	const open = (status: string) => status === "answerable" || status === "streaming";
	const builtin = questionCallsOf(withoutLiveQuestionPlaceholders(record)).some((call) =>
		open(call.status) && (call.tool === "quiz" || call.tool === "explain") &&
		normalizeQuizType((call.input as { type?: unknown } | null | undefined)?.type) === "predict");
	return builtin || pluginQuestionCallsOf(record).some((call) => open(call.status) && call.snapshot?.input.type === "predict");
}

/** A figure or demo item from its finished job, before its delivery: under
 *  the key and message id the delivered one will have, so the delivery
 *  changes nothing in the window (no new arrival, no reload of a running demo).
 *  Its invert switch is the one set before the delivery, which the job keeps
 *  until the steer is saved (the artifact-ui route). */
function madeItem(job: JobRecord, locale: AppLanguage): FigureWindowFigure | FigureWindowDemo {
	const messageId = steerIdOf(job.id);
	const inverted = job.ui?.inverted ?? false;
	if (job.kind === "demo") {
		const result = job.result as DemoResult;
		return { kind: "demo", key: demoItemKey(messageId), name: result.title, messageId, result, inverted };
	}
	return { kind: "figure", key: figureItemKey(messageId), name: figureStrings(locale).newFigure, messageId, result: job.result as VisualResult, inverted };
}

/**
 * The figures and demos whose jobs the transcript does not show yet, by the
 * tool call that dispatched them:
 *
 *   - still being made: a drawing;
 *   - made but not delivered (delivery waits out an open question): the
 *     figure or demo itself (madeItem), unless `holdResults` (a prediction
 *     question is open), when it is a drawing that says it is ready;
 *   - failed (the worker's error, a failure result, a failed delivery): a
 *     drawing with its error, only if this page saw it running (`watched`):
 *     an old failure is already a card in the transcript.
 *
 * A job leaves once its figure or demo is delivered (the delivered item
 * takes its place) or the learner aborted it.
 */
export function jobItems(
	jobs: readonly JobRecord[],
	view: readonly LhViewMessage[],
	watched: ReadonlySet<string>,
	{ locale = "en", holdResults = false }: { locale?: AppLanguage; holdResults?: boolean } = {},
): Map<string, FigureWindowDrawing | FigureWindowFigure | FigureWindowDemo> {
	const delivered = new Map<string, { meta: SubagentResultMeta; usable: boolean }>();
	for (const message of view) {
		const meta = (message.metadata as { subagentResult?: SubagentResultMeta } | undefined)?.subagentResult;
		if (!meta?.jobId) continue;
		const artifact = artifactOf(message);
		delivered.set(meta.jobId, { meta, usable: !!artifact && usableArtifact(artifact) });
	}
	const t = figureStrings(locale);
	const items = new Map<string, FigureWindowDrawing | FigureWindowFigure | FigureWindowDemo>();
	for (const job of jobs) {
		if (job.kind !== "visual" && job.kind !== "demo") continue;
		const delivery = delivered.get(job.id);
		if (delivery?.usable || delivery?.meta.aborted) continue;
		const meta = delivery?.meta;
		const failed = job.status === "error" || delivery !== undefined;
		if (failed && !watched.has(job.id)) continue;
		const made = !failed && job.status === "done" && usableResult(job.kind, job.result);
		if (made && !holdResults) {
			items.set(job.toolCallId, madeItem(job, locale));
			continue;
		}
		const title = job.kind === "demo" ? (job.input as { title?: unknown } | undefined)?.title : undefined;
		items.set(job.toolCallId, {
			kind: "drawing", key: drawingItemKey(job.id), jobId: job.id, job: job.kind, startedAt: job.createdAt,
			name: typeof title === "string" && title.trim() ? title.trim() : t.newFigure,
			...(made ? { ready: true as const } : {}),
			...(failed ? { error: job.error?.trim() || meta?.failure || t.drawingFailed(job.kind) } : {}),
		});
	}
	return items;
}

/**
 * Every item the window can show, in transcript order. Failed figures and
 * demos stay inline (there is nothing to show), so they are not items.
 * `figureLanguages` are the fence languages that draw a static figure here
 * (mermaid, plus the installed plugins' figure languages). The message still
 * streaming only contributes the diagrams whose fence has closed. A figure
 * or demo not yet in the transcript (`jobs`, jobItems) sits where its tool
 * call is.
 */
export function figureWindowItems({ record, view, figureLanguages, streamingMessageId = null, locale = "en", jobs = [], watched = new Set() }: {
	record: readonly LhMessage[];
	view: readonly LhViewMessage[];
	figureLanguages: ReadonlySet<string>;
	streamingMessageId?: string | null;
	/** The names' language ("Figure 3" / "图 3"). */
	locale?: AppLanguage;
	/** The session's background jobs (GET /api/jobs). */
	jobs?: readonly JobRecord[];
	/** The jobs this page saw running. */
	watched?: ReadonlySet<string>;
}): FigureWindowItem[] {
	const labels = new Map(transcriptRefsOf(record).map((ref) => [`${ref.kind}:${ref.key}`, ref.label]));
	const fromJobs = jobItems(jobs, view, watched, { locale, holdResults: jobs.length > 0 && predictionOpen(record) });
	const items: FigureWindowItem[] = [];
	const seen = new Set<string>();
	let diagrams = 0;
	const push = (item: FigureWindowItem) => {
		if (seen.has(item.key)) return;
		seen.add(item.key);
		items.push(item);
	};
	for (const message of view) {
		const artifact = artifactOf(message);
		if (artifact) {
			const inverted = artifact.ui?.inverted ?? false;
			if (usableArtifact(artifact)) {
				if (artifact.kind === "visual") {
					push({ kind: "figure", key: figureItemKey(message.id), name: figureItemName(labels.get(`figure:${message.id}`), locale), messageId: message.id, result: artifact.result as VisualResult, inverted });
				} else {
					const result = artifact.result as DemoResult;
					push({ kind: "demo", key: demoItemKey(message.id), name: result.title, messageId: message.id, result, inverted });
				}
			}
			continue;
		}
		if (message.role !== "assistant") continue;
		for (const part of message.parts) {
			if (part.type === "text" && typeof part.text === "string") {
				const sourceId = textPartMessageId(part.id) ?? undefined;
				const live = sourceId !== undefined && sourceId === streamingMessageId;
				for (const fence of diagramFencesIn(part.text, figureLanguages, !live)) {
					const key = diagramItemKey(fence.language, fence.source);
					if (seen.has(key)) continue;
					push({
						kind: "diagram", key, name: figureStrings(locale).diagramName(++diagrams), language: fence.language, source: fence.source,
						...(fence.meta ? { meta: fence.meta } : {}), ...(sourceId ? { messageId: sourceId } : {}),
					});
				}
			} else if (isShownImage(part)) {
				push({ kind: "image", key: imageItemKey(part.toolCallId), name: imageItemName(part.output), toolCallId: part.toolCallId, details: part.output });
			} else if (part.toolCallId && fromJobs.has(part.toolCallId)) {
				push(fromJobs.get(part.toolCallId)!);
				fromJobs.delete(part.toolCallId);
			}
		}
	}
	for (const item of fromJobs.values()) push(item);
	return items;
}

function isShownImage(part: LhViewPart): part is LhViewPart & { toolCallId: string; output: ShowImageDetails } {
	return part.type === "tool-show_image" && part.state === "output-available" && typeof part.toolCallId === "string" && isShowImageDetails(part.output);
}

/** The newest item not in `seen`, or null. The caller adds every key to `seen`. */
export function newestArrival(items: readonly FigureWindowItem[], seen: ReadonlySet<string>): FigureWindowItem | null {
	for (let i = items.length - 1; i >= 0; i--) if (!seen.has(items[i]!.key)) return items[i]!;
	return null;
}

/** The item `step` places from `key` in the list, or null past either end. */
export function steppedItem(items: readonly FigureWindowItem[], key: string, step: -1 | 1): FigureWindowItem | null {
	const at = items.findIndex((item) => item.key === key);
	if (at < 0) return null;
	return items[at + step] ?? null;
}

// ─── The window's frame ─────────────────────────────────────────────────────

export type FigureWindowFrame = { x: number; y: number; width: number; height: number };
export type FigureWindowResizeEdge = "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "nw";

export const FIGURE_WINDOW_WIDTH = 440;
export const FIGURE_WINDOW_HEIGHT = 360;
export const FIGURE_WINDOW_MIN_WIDTH = 240;
export const FIGURE_WINDOW_MIN_HEIGHT = 180;
/** Remembered per device, across sessions. */
export const FIGURE_WINDOW_FRAME_KEY = "lh:figure-window-frame";
const EDGE = 8;
/** The default frame's distance from the session area's top right corner. */
const INSET = 12;

/** Keep the frame inside the viewport: the viewport wins over the minimum size. */
export function fitFigureWindowFrame(frame: FigureWindowFrame, viewport: FloatViewport): FigureWindowFrame {
	const width = Math.max(0, Math.min(viewport.width - 2 * EDGE, Math.max(FIGURE_WINDOW_MIN_WIDTH, frame.width)));
	const height = Math.max(0, Math.min(viewport.height - 2 * EDGE, Math.max(FIGURE_WINDOW_MIN_HEIGHT, frame.height)));
	return { ...clampDragged(frame, { width, height }, viewport), width, height };
}

/** The first frame: the top right of the session area. */
export function defaultFigureWindowFrame(area: { top: number; right: number }, viewport: FloatViewport): FigureWindowFrame {
	return fitFigureWindowFrame({
		x: area.right - FIGURE_WINDOW_WIDTH - INSET,
		y: area.top + INSET,
		width: FIGURE_WINDOW_WIDTH,
		height: FIGURE_WINDOW_HEIGHT,
	}, viewport);
}

/** Each handle keeps its opposite edge fixed, down to the minimum size. */
export function resizeFigureWindow(frame: FigureWindowFrame, edge: FigureWindowResizeEdge, travel: { x: number; y: number }, viewport: FloatViewport): FigureWindowFrame {
	const start = fitFigureWindowFrame(frame, viewport);
	const minWidth = Math.min(FIGURE_WINDOW_MIN_WIDTH, Math.max(0, viewport.width - 2 * EDGE));
	const minHeight = Math.min(FIGURE_WINDOW_MIN_HEIGHT, Math.max(0, viewport.height - 2 * EDGE));
	let left = start.x, right = start.x + start.width, top = start.y, bottom = start.y + start.height;
	if (edge.includes("w")) left = Math.max(EDGE, Math.min(right - minWidth, left + travel.x));
	if (edge.includes("e")) right = Math.min(viewport.width - EDGE, Math.max(left + minWidth, right + travel.x));
	if (edge.includes("n")) top = Math.max(EDGE, Math.min(bottom - minHeight, top + travel.y));
	if (edge.includes("s")) bottom = Math.min(viewport.height - EDGE, Math.max(top + minHeight, bottom + travel.y));
	return fitFigureWindowFrame({ x: left, y: top, width: right - left, height: bottom - top }, viewport);
}

/** A stored frame, or null when there is none or it is unreadable. */
export function parseFigureWindowFrame(raw: string | null): FigureWindowFrame | null {
	if (!raw) return null;
	try {
		const value = JSON.parse(raw) as Partial<FigureWindowFrame> | null;
		const ok = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
		if (!value || !ok(value.x) || !ok(value.y) || !ok(value.width) || !ok(value.height) || value.width <= 0 || value.height <= 0) return null;
		return { x: value.x, y: value.y, width: value.width, height: value.height };
	} catch {
		return null;
	}
}

/** The largest size with the box's aspect ratio that fits the area; `cap`
 *  limits the scale (1 keeps a raster image from growing past its pixels). */
export function containSize(box: { w: number; h: number }, area: { w: number; h: number }, cap = Infinity): { width: number; height: number } {
	if (box.w <= 0 || box.h <= 0 || area.w <= 0 || area.h <= 0) return { width: 0, height: 0 };
	const scale = Math.min(area.w / box.w, area.h / box.h, cap);
	return { width: Math.floor(box.w * scale), height: Math.floor(box.h * scale) };
}
