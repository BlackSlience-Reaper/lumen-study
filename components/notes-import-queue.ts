import { IMPORT_EXTENSIONS, MAX_IMPORT_BYTES, validNotesPath } from "@/lib/notes-import-limits";
import { currentNotesImportStrings, type NotesImportStrings } from "@/components/i18n/notes-import";
import type { NotesImportResult } from "./notes-import";

export const notesPath = (file: File): string => file.webkitRelativePath || file.name;
/** Folder imports silently exclude dot-prefixed files and directories below
 * the chosen root. The root is segment 0 and stays importable even when hidden. */
const hiddenInFolder = (file: File): boolean => file.webkitRelativePath.split("/").slice(1).some((part) => part.startsWith("."));
/** From the last dot of the file name, lower-cased. A dot that starts the name (".DS_Store") or ends it ("notes.") is not an extension. */
const extensionLabel = (name: string, t: NotesImportStrings): string => {
	const dot = name.lastIndexOf(".");
	return dot > 0 && dot < name.length - 1 ? name.slice(dot).toLowerCase() : t.noExtension;
};

/** A PDF whose textless pages the Vision model could read, once confirmed. */
export interface OcrOffer {
	index: number;
	filePath: string;
	pages: number;
	model: string | null;
	estimatedUsd: number | null;
}
/** A confirmed OCR run: pages read so far. */
export interface OcrRun {
	index: number;
	filePath: string;
	done: number;
	total: number;
}

export interface ImportQueueSnapshot {
	importing: boolean;
	errors: string[];
	notices: string[];
	completion: number;
	ocrOffers: OcrOffer[];
	ocrRuns: OcrRun[];
}
export const EMPTY_IMPORT_QUEUE: ImportQueueSnapshot = { importing: false, errors: [], notices: [], completion: 0, ocrOffers: [], ocrRuns: [] };

export interface NotesImportPostOptions {
	/** Read the PDF's scanned pages with the Vision model under this job id. */
	ocrJob?: string;
	signal?: AbortSignal;
}

/** The OCR run's progress and cancel (GET/DELETE /api/graph/import/ocr). */
export interface OcrTransport {
	progress(job: string): Promise<{ done: number; total: number } | null>;
	cancel(job: string): Promise<void>;
	/** How often progress is read, ms. */
	pollMs?: number;
}

const newJobId = () => `ocr_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

/** PR198's refill-on-completion, one-request-per-file transport, extended to
 * accept later selections. One instance per page, NOT three workers per click.
 * Only pending/in-flight Files are retained; no retry or persisted upload queue,
 * except a file with an open OCR offer (finals-week plan #7), kept until the
 * offer is taken or dismissed. */
export function createNotesImportQueue(
	post: (files: readonly File[], projectId?: string, options?: NotesImportPostOptions) => Promise<NotesImportResult[]>,
	ocrTransport?: OcrTransport,
	strings: () => NotesImportStrings = currentNotesImportStrings,
) {
	const listeners = new Set<() => void>();
	// Each file keeps the project it was queued under: switching project
	// afterwards never moves already-queued files into the other graph.
	const pending: { file: File; index: number; projectId?: string }[] = [];
	const failures = new Map<number, string>();
	const notices = new Map<number, string>();
	const offers = new Map<number, OcrOffer & { file: File; projectId?: string }>();
	const runs = new Map<number, OcrRun & { job: string; controller: AbortController }>();
	let active = 0, sequence = 0;
	let snapshot = EMPTY_IMPORT_QUEUE;
	const ordered = (map: Map<number, string>) => [...map].sort(([a], [b]) => a - b).map(([, text]) => text);
	const busy = () => active > 0 || pending.length > 0 || runs.size > 0;
	const publish = (completed = false) => {
		snapshot = {
			importing: busy(), errors: ordered(failures), notices: ordered(notices), completion: snapshot.completion + Number(completed),
			ocrOffers: [...offers.values()].sort((a, b) => a.index - b.index).map(({ index, filePath, pages, model, estimatedUsd }) => ({ index, filePath, pages, model, estimatedUsd })),
			ocrRuns: [...runs.values()].sort((a, b) => a.index - b.index).map(({ index, filePath, done, total }) => ({ index, filePath, done, total })),
		};
		for (const listener of [...listeners]) listener();
	};
	const record = (index: number, r: NotesImportResult) => {
		if (!r.ok) {
			const details = [r.provider, r.missing?.join(", "), r.slots?.join(", ")].filter(Boolean);
			failures.set(index, `${r.filePath}: ${r.error}${r.code ? `\n${[r.code, ...details].join(" — ")}` : ""}`);
		} else if (r.notice) notices.set(index, `${r.filePath}: ${r.notice}`);
	};
	// Normalize a synchronously throwing transport to the same async settlement.
	const send = async (file: File, projectId?: string, options?: NotesImportPostOptions) => post([file], projectId, options);
	function pump(): void {
		while (active < 3 && pending.length > 0) {
			const { file, index, projectId } = pending.shift()!;
			active++;
			void (async () => {
				try {
					const [r] = await send(file, projectId);
					if (!r) throw new Error(strings().invalidResponse);
					record(index, r);
					if (r.ocr && ocrTransport) offers.set(index, { index, filePath: r.filePath, ...r.ocr, file, ...(projectId === undefined ? {} : { projectId }) });
				} catch (error) {
					// Never retry an ambiguous response: the merge may have committed.
					failures.set(index, `${notesPath(file)}: ${error instanceof Error ? error.message : String(error)}`);
				} finally {
					active--;
					pump();
					publish(!busy());
				}
			})();
		}
	}
	return {
		getSnapshot: () => snapshot,
		subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
		append(files: readonly File[], projectId?: string) {
			if (files.length === 0) return;
			const t = strings();
			if (!snapshot.importing) { failures.clear(); notices.clear(); offers.clear(); sequence = 0; }
			// Unsafe names and unsupported types are summed up per pick; each summary sits where its first file was.
			const unsafe: number[] = [], unsupported: { index: number; extension: string }[] = [];
			for (const file of files) {
				const index = sequence++;
				const path = notesPath(file);
				if (file.webkitRelativePath && hiddenInFolder(file)) continue;
				if (!validNotesPath(path, file.name)) unsafe.push(index);
				else if (!IMPORT_EXTENSIONS.test(file.name)) unsupported.push({ index, extension: extensionLabel(file.name, t) });
				else if (file.size > MAX_IMPORT_BYTES) failures.set(index, `${path}: ${t.tooBig}`);
				else pending.push({ file, index, ...(projectId === undefined ? {} : { projectId }) });
			}
			if (unsafe.length > 0) failures.set(unsafe[0]!, t.unsafe(unsafe.length));
			if (unsupported.length > 0) failures.set(unsupported[0]!.index, t.unsupported(unsupported.length, [...new Set(unsupported.map(({ extension }) => extension))].join(", ")));
			const hadWork = busy();
			pump();
			publish(!hadWork);
		},
		/** The learner confirmed: read the file's scanned pages, then import it again. */
		acceptOcr(index: number) {
			const offer = offers.get(index);
			if (!offer || !ocrTransport) return;
			offers.delete(index);
			failures.delete(index);
			notices.delete(index);
			const job = newJobId();
			const controller = new AbortController();
			const run = { index, filePath: offer.filePath, done: 0, total: offer.pages, job, controller };
			runs.set(index, run);
			publish();
			const timer = setInterval(() => {
				void ocrTransport.progress(job).then((progress) => {
					if (!progress || runs.get(index) !== run) return;
					run.done = progress.done;
					run.total = progress.total;
					publish();
				}).catch(() => {});
			}, ocrTransport.pollMs ?? 1000);
			void (async () => {
				try {
					const [r] = await send(offer.file, offer.projectId, { ocrJob: job, signal: controller.signal });
					if (!r) throw new Error(strings().invalidResponse);
					record(index, r);
				} catch (error) {
					failures.set(index, `${offer.filePath}: ${error instanceof Error ? error.message : String(error)}`);
				} finally {
					clearInterval(timer);
					runs.delete(index);
					publish(!busy());
				}
			})();
		},
		dismissOcr(index: number) {
			if (offers.delete(index)) publish();
		},
		/** Stop a confirmed run; the server answers its request as cancelled. */
		cancelOcr(index: number) {
			const run = runs.get(index);
			if (!run || !ocrTransport) return;
			void ocrTransport.cancel(run.job).catch(() => {});
		},
	};
}
