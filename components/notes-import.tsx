"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore, type ChangeEvent } from "react";
import { ScanTextIcon, WaypointsIcon } from "lucide-react";
import { Hint } from "@/components/ui/hint";
import { IMPORT_ACCEPT } from "@/lib/notes-import-limits.ts";
import { useInteractionLayer, useInteractionLayers } from "@/components/interaction-layers";
import { INTERACTION_LAYER_Z_BASE } from "@/components/host-dialog";
import { useProject } from "@/components/project-context";
import { createNotesImportQueue, EMPTY_IMPORT_QUEUE, notesPath, type NotesImportPostOptions, type OcrTransport } from "./notes-import-queue";
import { currentNotesImportStrings, useNotesImportStrings } from "@/components/i18n/notes-import";

export { MAX_IMPORT_BYTES } from "@/lib/notes-import-limits.ts";
export { notesPath } from "./notes-import-queue";

// Transport-only types: never import the server's extraction/agent module here.
export interface NotesImportResult {
	requestIndex: number;
	filePath: string;
	ok: boolean;
	outcome: "completed" | "failed" | "partial" | "aborted" | "busy";
	stats?: { nodes: number; chains?: number; droppedChains?: number };
	error?: string;
	code?: string;
	missing?: string[];
	provider?: string;
	slots?: string[];
	notice?: string;
	/** Scanned pages the Vision model could read, if confirmed (finals-week plan #7). */
	ocr?: { pages: number; model: string | null; estimatedUsd: number | null };
}

/** Contributor's strict attribution: validate the complete response before
 * applying any row, even when several files have identical basenames. */
export function parseNotesImportResults(body: unknown, files: readonly File[]): NotesImportResult[] {
	const invalid = () => new Error("Invalid import response. Check the graph before retrying.");
	if (!body || typeof body !== "object" || !("results" in body) || !Array.isArray(body.results) || body.results.length !== files.length) throw invalid();
	const seen = new Set<number>();
	for (const raw of body.results) {
		if (!raw || typeof raw !== "object") throw invalid();
		const r = raw as NotesImportResult;
		if (!Number.isInteger(r.requestIndex) || r.requestIndex < 0 || r.requestIndex >= files.length || seen.has(r.requestIndex) || r.filePath !== notesPath(files[r.requestIndex]!)) throw invalid();
		seen.add(r.requestIndex);
		if (!["completed", "failed", "partial", "aborted", "busy"].includes(r.outcome) || typeof r.ok !== "boolean" || r.ok !== (r.outcome === "completed")) throw invalid();
		if (r.stats !== undefined && (!r.stats || typeof r.stats !== "object" || !Number.isFinite(r.stats.nodes) || r.stats.nodes < 0 || (r.stats.chains !== undefined && (!Number.isFinite(r.stats.chains) || r.stats.chains < 0)))) throw invalid();
		if (r.ok && !r.stats) throw invalid();
		if (!r.ok && typeof r.error !== "string") throw invalid();
		for (const field of ["error", "code", "provider", "notice"] as const) if (r[field] !== undefined && typeof r[field] !== "string") throw invalid();
		for (const field of ["missing", "slots"] as const) if (r[field] !== undefined && (!Array.isArray(r[field]) || !r[field]!.every((v) => typeof v === "string"))) throw invalid();
		if (r.ocr !== undefined && (!r.ocr || typeof r.ocr !== "object" || !Number.isInteger(r.ocr.pages) || r.ocr.pages < 1
			|| (r.ocr.model !== null && typeof r.ocr.model !== "string") || (r.ocr.estimatedUsd !== null && (typeof r.ocr.estimatedUsd !== "number" || !Number.isFinite(r.ocr.estimatedUsd))))) throw invalid();
	}
	return body.results as NotesImportResult[];
}

export async function postNotesImport(files: readonly File[], projectId?: string, options: NotesImportPostOptions = {}): Promise<NotesImportResult[]> {
	const t = currentNotesImportStrings();
	const form = new FormData();
	if (projectId !== undefined) form.append("projectId", projectId);
	for (const file of files) {
		form.append("files", file);
		form.append("paths", notesPath(file));
	}
	if (options.ocrJob) { form.append("ocr", "1"); form.append("ocrJob", options.ocrJob); }
	const response = await fetch("/api/graph/import", { method: "POST", body: form, ...(options.signal ? { signal: options.signal } : {}) });
	let body: unknown;
	try { body = await response.json(); }
	catch { throw new Error(t.invalidResponse); }
	if (!response.ok) {
		const detail = body && typeof body === "object" && "error" in body && typeof body.error === "string" ? `: ${body.error}` : "";
		throw new Error(t.requestFailed(response.status, detail));
	}
	return parseNotesImportResults(body, files);
}

/** The OCR run's progress and cancel, at /api/graph/import/ocr. */
const ocrTransport: OcrTransport = {
	async progress(job) {
		const response = await fetch(`/api/graph/import/ocr?job=${encodeURIComponent(job)}`);
		if (!response.ok) return null;
		const body = await response.json() as { done?: unknown; total?: unknown };
		return typeof body.done === "number" && typeof body.total === "number" ? { done: body.done, total: body.total } : null;
	},
	async cancel(job) {
		await fetch(`/api/graph/import/ocr?job=${encodeURIComponent(job)}`, { method: "DELETE" });
	},
};

// Client module singleton: shared by both home views and successive selections.
// SSR never appends Files, and uses the immutable empty server snapshot.
const pageImportQueue = createNotesImportQueue(postNotesImport, ocrTransport);
export function useNotesImport(callbacks: { onStart?: () => void; onFinish?: () => void } = {}) {
	// The project is read when a file is queued, not when its turn comes.
	const { current: projectId } = useProject();
	const snapshot = useSyncExternalStore(pageImportQueue.subscribe, pageImportQueue.getSnapshot, () => EMPTY_IMPORT_QUEUE);
	const latest = useRef(callbacks);
	latest.current = callbacks;
	const seenCompletion = useRef(snapshot.completion);
	useEffect(() => {
		if (seenCompletion.current !== snapshot.completion) {
			seenCompletion.current = snapshot.completion;
			latest.current.onFinish?.();
		}
	}, [snapshot.completion]);
	return {
		errors: snapshot.errors, notices: snapshot.notices, importing: snapshot.importing,
		onImportFiles: (files: FileList | null) => {
			if (!files || files.length === 0) return;
			latest.current.onStart?.();
			pageImportQueue.append(Array.from(files), projectId);
		},
	};
}

/** PR198's shared Files / Folder native picker. Unlike the donor, it remains
 * available while work is running; later selections join the SAME queue. */
export function NotesImportControl({ importing, onImportFiles }: { importing: boolean; onImportFiles: (files: FileList | null) => void }) {
	const t = useNotesImportStrings();
	const filesRef = useRef<HTMLInputElement>(null);
	const folderRef = useRef<HTMLInputElement>(null);
	const [open, setOpen] = useState(false);
	const hintId = useId();
	const onChange = (event: ChangeEvent<HTMLInputElement>) => {
		onImportFiles(event.target.files);
		event.target.value = "";
	};
	const rootRef = useRef<HTMLDivElement>(null);
	const panelRef = useRef<HTMLDivElement>(null);
	const interactions = useInteractionLayers();
	const popupLayer = useInteractionLayer({ kind: "popup", enabled: open, rootRef: panelRef, anchorRef: rootRef,
		onClose: () => { setOpen(false); return "closed"; } });
	const choices = [[t.files, filesRef], [t.folder, folderRef]] as const;
	return (
		<div ref={rootRef} className="relative shrink-0 rounded-xl bg-background px-1 py-[3px]"
			onBlur={(event) => { if (interactions.isElementEligible(panelRef.current) && !event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
			<input ref={filesRef} type="file" multiple accept={IMPORT_ACCEPT} className="hidden" onChange={onChange} />
			<input ref={folderRef} type="file" {...{ webkitdirectory: "" }} className="hidden" onChange={onChange} />
			<Hint label={t.menuLabel} side="bottom">
				<button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="menu" data-testid="import-notes"
					className="flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground">
					<WaypointsIcon className="size-3.5" />{importing ? t.extracting : t.extract}
				</button>
			</Hint>
			{open && (
				<div ref={panelRef} role="menu" aria-label={t.menuLabel} aria-describedby={hintId} style={{ zIndex: INTERACTION_LAYER_Z_BASE + popupLayer.order }} className="absolute right-0 top-full mt-1 w-52 rounded-lg border bg-card p-1 shadow-lg">
					<div role="none"><p id={hintId} className="px-2 py-1.5 text-xs leading-relaxed text-muted-foreground">{t.menuHint}</p></div>
					{choices.map(([label, input]) => <button key={label} type="button" role="menuitem" className="block w-full rounded px-2 py-1 text-left text-xs hover:bg-accent"
						onClick={() => { setOpen(false); input.current?.click(); }}>{label}</button>)}
				</div>
			)}
		</div>
	);
}

export function NotesImportErrors({ errors }: { errors: readonly string[] }) {
	return <>{errors.map((error, i) => <p key={i} role="alert" className="max-w-full whitespace-pre-wrap break-words text-xs text-error">{error}</p>)}</>;
}
export function NotesImportNotices({ notices }: { notices: readonly string[] }) {
	return (
		<>
			{notices.map((notice, i) => <p key={i} role="status" className="max-w-full whitespace-pre-wrap break-words text-xs text-muted-foreground">{notice}</p>)}
			<NotesImportOcr />
		</>
	);
}

/** SCANNED PDFS (finals-week plan #7): the offer to read a PDF's textless
 * pages with the Vision model — page count, model and estimated cost first,
 * nothing runs until the learner confirms — then the run's progress with a
 * Cancel. Lives under the notices wherever the import is shown. */
function NotesImportOcr() {
	const t = useNotesImportStrings();
	const snapshot = useSyncExternalStore(pageImportQueue.subscribe, pageImportQueue.getSnapshot, () => EMPTY_IMPORT_QUEUE);
	if (snapshot.ocrOffers.length === 0 && snapshot.ocrRuns.length === 0) return null;
	return (
		<>
			{snapshot.ocrOffers.map((offer) => (
				<div key={`offer-${offer.index}`} role="group" data-testid="ocr-offer" className="flex max-w-full flex-col gap-1.5 rounded-lg border bg-card px-3 py-2 text-xs">
					<p className="flex items-start gap-1.5 text-foreground"><ScanTextIcon aria-hidden="true" className="mt-px size-3.5 shrink-0 text-muted-foreground" />{t.ocrOffer(offer.filePath, offer.pages)}</p>
					<p className="text-muted-foreground">{offer.model ? t.ocrQuote(offer.model, offer.estimatedUsd) : t.ocrNoModel}</p>
					<div className="flex gap-2">
						{offer.model && (
							<button type="button" data-testid="ocr-accept" onClick={() => pageImportQueue.acceptOcr(offer.index)}
								className="rounded-md bg-primary px-2.5 py-1 font-medium text-primary-foreground transition-opacity hover:opacity-90">{t.ocrAccept}</button>
						)}
						<button type="button" data-testid="ocr-dismiss" onClick={() => pageImportQueue.dismissOcr(offer.index)}
							className="rounded-md px-2.5 py-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground">{t.ocrDismiss}</button>
					</div>
				</div>
			))}
			{snapshot.ocrRuns.map((run) => (
				<div key={`run-${run.index}`} role="status" data-testid="ocr-run" className="flex max-w-full flex-col gap-1.5 rounded-lg border bg-card px-3 py-2 text-xs">
					<div className="flex items-center gap-2">
						<span className="min-w-0 flex-1 truncate text-foreground">{t.ocrReading(run.filePath)}</span>
						<span className="shrink-0 tabular-nums text-muted-foreground">{run.done >= run.total ? t.ocrThenExtract : t.ocrProgress(run.done, run.total)}</span>
						<button type="button" data-testid="ocr-cancel" onClick={() => pageImportQueue.cancelOcr(run.index)}
							className="shrink-0 rounded-md px-2 py-0.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground">{t.ocrCancel}</button>
					</div>
					<div className="h-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
						<div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${run.total > 0 ? Math.round((run.done / run.total) * 100) : 0}%` }} />
					</div>
				</div>
			))}
		</>
	);
}
