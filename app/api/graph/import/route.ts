/**
 * POST /api/graph/import — the format-agnostic front door's transport
 * (vision §1, 2026-09-13): raw personal-notes files in, one extraction run
 * per file through the SAME pipeline the sessions use. Multipart form data
 * (field "files"); the pipeline mints a deterministic source id per file
 * path, persists the source record (the file's provenance + the run's usage),
 * and runs
 * extractor → auditor → merger over the raw text.
 *
 * Only filename extensions listed in lib/notes-import-limits.ts are taken.
 * Among those files, a PDF (spotted by its %PDF- header) is converted to
 * Markdown first, and so is a Word or PowerPoint file (.docx/.pptx, a ZIP;
 * finals-week plan #7). Other files are decoded as UTF-8 unless a zero byte
 * in their first 8 KiB causes refusal. This is a binary-file heuristic, not
 * complete text or encoding validation. These refusals, and PDFs with
 * nothing to extract, occur before any source record or model call.
 *
 * SCANNED PAGES (plan #7): a PDF page with no text layer is skipped, and the
 * result carries an OCR quote (pages, the Vision model, estimated cost).
 * Once the learner confirms, the client sends that one file again with
 * "ocr" = "1" and an "ocrJob" id; the Vision model then reads those pages
 * first, with progress and cancel at /api/graph/import/ocr.
 *
 * Small concurrency cap: the model calls are the slow part, and a burst of
 * 25 simultaneous runs would trip provider rate limits — a 3-wide worker
 * pool keeps the run registry (the dock's status chips) and the ledgers
 * healthy. The dock's chips + graph refetch track progress live through
 * /api/graph/status, as with session runs.
 *
 * The files land in one project's graph: the form field "projectId"
 * (absent: the current project). A project deleted mid-request takes no
 * further files.
 */
import {
	billOcrToSource, convertOfficeDocument, convertPdf, extractionFor, joinPages, NotesImportError, ocrQuote, ocrScannedPages, OcrUnavailableError, OCR_JOB_ID,
	OfficeDocumentError, officeKindOf, projectExists, resolveProjectId, sourceDirectoryFor, type OcrQuote, type OcrSpend,
} from "@/src/server";
import { IMPORT_EXTENSIONS, MAX_IMPORT_BODY_BYTES, MAX_IMPORT_BYTES, UNSUPPORTED_TYPE_MESSAGE, validNotesPath } from "@/lib/notes-import-limits.ts";
import { FormBodyLimitError, readBoundedFormData } from "@/lib/bounded-form-data.ts";
import {
	emit,
	ModelsNotConfiguredError,
	PROVIDER_KEY_MISSING_CODE,
	ProviderKeyMissingError,
	type EmissionStats,
} from "@/src/core";

export const dynamic = "force-dynamic";

interface ImportResult {
	requestIndex: number;
	outcome: "completed" | "failed" | "partial" | "aborted" | "busy";
	filePath: string;
	ok: boolean;
	stats?: EmissionStats;
	error?: string;
	/** The machine discriminator when ok:false is a config refusal — the
	 * BYOK models refusal (owner, 2026-09-22) or the provider-key refusal
	 * (2026-09-25); the client can open the setup/keys flow off it. */
	code?: "models_not_configured" | (typeof PROVIDER_KEY_MISSING_CODE);
	missing?: string[];
	/** The key-refusal specifics (provider_key_missing only). */
	provider?: string;
	slots?: string[];
	/** Shown beside a completed import (every PDF: scanner text may be wrong). */
	notice?: string;
	/** Pages without text that the Vision model could read, if confirmed. */
	ocr?: OcrQuote;
}

const MAX_PDF_PAGES = 1000;
const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d]; // "%PDF-"

type NotesFile =
	| { kind: "notes"; text: string; notice?: string; ocr?: OcrQuote; ocrSpend?: OcrSpend }
	| { kind: "refused"; error: string; ocr?: OcrQuote; aborted?: boolean; ocrSpend?: OcrSpend };

const pages = (n: number) => `${n} ${n === 1 ? "page" : "pages"}`;

/** A PDF becomes page-marked Markdown, a Word or PowerPoint file Markdown;
 * any other accepted file is read as text. With `ocr`, a PDF's textless
 * pages are read by the Vision model first. */
async function readNotesFile(file: File, ocr?: { jobId: string; signal: AbortSignal }): Promise<NotesFile> {
	if (!IMPORT_EXTENSIONS.test(file.name)) return { kind: "refused", error: UNSUPPORTED_TYPE_MESSAGE };
	const bytes = new Uint8Array(await file.arrayBuffer());
	const isPdf = PDF_MAGIC.every((byte, i) => bytes[i] === byte);
	if (!isPdf) {
		const office = officeKindOf(file.name, bytes);
		if (office) {
			try {
				const converted = convertOfficeDocument(bytes, office);
				if (!converted.markdown.trim()) return { kind: "refused", error: "This document has no text to import." };
				const notice = converted.images > 0
					? `Skipped ${converted.images} ${converted.images === 1 ? "picture" : "pictures"}; text, tables and equations were imported.`
					: undefined;
				return { kind: "notes", text: converted.markdown, ...(notice ? { notice } : {}) };
			} catch (error) {
				return { kind: "refused", error: error instanceof OfficeDocumentError ? error.message : "Could not open this document." };
			}
		}
		if (/\.(docx|pptx)$/i.test(file.name)) return { kind: "refused", error: "This file is damaged or is not a Word or PowerPoint document." };
		if (bytes.subarray(0, 8192).includes(0)) return { kind: "refused", error: "This file isn't plain text." };
		return { kind: "notes", text: new TextDecoder().decode(bytes) };
	}
	const pdf = await convertPdf(bytes, MAX_PDF_PAGES);
	switch (pdf.kind) {
		case "unreadable":
			return { kind: "refused", error: "Could not open this PDF." };
		case "too-long":
			return { kind: "refused", error: "Too long. Max 1,000 pages." };
		case "converted": {
			const skipped = pdf.pages.filter((page) => page.kind === "image-only").length;
			if (skipped > 0 && ocr) return readScanned(bytes, pdf.pages, skipped, ocr);
			const text = joinPages(pdf.pages);
			const quote = skipped > 0 ? ocrQuote(skipped) : undefined;
			if (!text) {
				return skipped > 0
					? { kind: "refused", error: `This PDF has no text layer (${pages(skipped)} scanned).`, ocr: quote }
					: { kind: "refused", error: "This PDF has no text to extract." };
			}
			const omission = skipped > 0 ? ` Skipped ${skipped} image-only ${skipped === 1 ? "page" : "pages"}.` : "";
			return { kind: "notes", text, notice: `Scanned pages may have errors.${omission}`, ...(quote ? { ocr: quote } : {}) };
		}
	}
}

async function readScanned(bytes: Uint8Array, converted: Parameters<typeof joinPages>[0], skipped: number, ocr: { jobId: string; signal: AbortSignal }): Promise<NotesFile> {
	const startedAt = Date.now();
	try {
		const result = await ocrScannedPages(bytes, converted, ocr);
		const ocrSpend: OcrSpend = { startedAt, durationMs: Date.now() - startedAt, model: result.model, steps: result.steps };
		const text = joinPages(result.pages);
		if (!text) return { kind: "refused", error: "The Vision model found no readable text on the scanned pages.", ocrSpend };
		const unread = skipped - result.read;
		const notice = `Read ${pages(result.read)} with the Vision model; check formulas and tables against the original.${unread > 0 ? ` ${pages(unread)} had nothing readable.` : ""}`;
		return { kind: "notes", text, notice, ocrSpend };
	} catch (error) {
		if (ocr.signal.aborted || (error instanceof Error && error.name === "AbortError")) return { kind: "refused", error: "Reading the scanned pages was cancelled.", aborted: true };
		return { kind: "refused", error: error instanceof OcrUnavailableError ? error.message : `Could not read the scanned pages: ${error instanceof Error ? error.message : String(error)}` };
	}
}



export async function POST(request: Request) {
	let form: FormData;
	try {
		form = await readBoundedFormData(request, MAX_IMPORT_BODY_BYTES);
	} catch (err) {
		const oversized = err instanceof FormBodyLimitError;
		return Response.json({ results: [] as ImportResult[], error: oversized
			? "Import request is too large. Select fewer files."
			: "Could not read the upload. It may be incomplete; please select the files again." }, { status: oversized ? 413 : 400 });
	}
	const rawProject = form.get("projectId");
	const project = resolveProjectId(rawProject ?? undefined);
	if (!project.ok) return Response.json({ results: [] as ImportResult[], error: project.error }, { status: project.status });
	const projectId = project.projectId;
	const files = form.getAll("files").filter((f): f is File => f instanceof File);
	if (files.reduce((total, file) => total + file.size, 0) > MAX_IMPORT_BYTES) {
		return Response.json({ results: [] as ImportResult[], error: "Too big. Max 25 MB." }, { status: 413 });
	}
	if (files.length === 0) {
		return Response.json({ results: [] as ImportResult[], error: "no files" }, { status: 400 });
	}

	// PR198: folder-relative identity, matched to either browser filename form.
	// Validate every path before conversions, metadata writes, or model calls.
	const suppliedPaths = form.getAll("paths");
	if (suppliedPaths.length > 0 && (suppliedPaths.length !== files.length || suppliedPaths.some((p) => typeof p !== "string"))) {
		return Response.json({ results: [], error: "Invalid import paths" }, { status: 400 });
	}
	const paths = suppliedPaths.length > 0 ? suppliedPaths as string[] : files.map((f) => f.name);
	if (files.some((file, i) => !validNotesPath(paths[i]!, file.name))) {
		return Response.json({ results: [], error: "Import contains an unsafe or mismatched relative path" }, { status: 400 });
	}
	// OCR is confirmed per file: one file, one job id.
	const ocrJob = form.get("ocrJob");
	const ocrAsked = form.get("ocr") === "1";
	if (ocrAsked && (files.length !== 1 || typeof ocrJob !== "string" || !OCR_JOB_ID.test(ocrJob))) {
		return Response.json({ results: [], error: "OCR takes one file and a job id." }, { status: 400 });
	}
	const ocr = ocrAsked ? { jobId: ocrJob as string, signal: request.signal } : undefined;
	const results: ImportResult[] = [];
	const queue = files.map((file, requestIndex) => ({ file, requestIndex, filePath: paths[requestIndex]! }));
	const workers = Array.from({ length: Math.min(3, files.length) }, async () => {
		for (;;) {
			const next = queue.shift();
			if (!next) return;
			const { file, requestIndex, filePath } = next;
			let ocrSpend: OcrSpend | undefined;
			try {
				const notes = await readNotesFile(file, ocr);
				ocrSpend = notes.ocrSpend;
				if (notes.kind === "refused") {
					results.push({ filePath, requestIndex, outcome: notes.aborted ? "aborted" : "failed", ok: false, error: notes.error, ...(notes.ocr ? { ocr: notes.ocr } : {}) });
					continue;
				}
				// Checked in the same synchronous stretch that registers the run:
				// project deletion cannot slip in between.
				if (!projectExists(projectId)) {
					results.push({ filePath, requestIndex, outcome: "failed", ok: false, error: "The project no longer exists." });
					continue;
				}
				// Placement is registered only once the import is admitted (not busy,
				// stages ready), still before the pipeline's first await.
				const stats = await extractionFor(projectId).importNotes({ filePath, text: notes.text }, () => sourceDirectoryFor(projectId).registerImport(filePath));
				results.push({ filePath, requestIndex, outcome: "completed", ok: true, stats, ...(notes.notice ? { notice: notes.notice } : {}), ...(notes.ocr ? { ocr: notes.ocr } : {}) });
			} catch (err) {
				if (err instanceof ModelsNotConfiguredError) {
					results.push({ filePath, ok: false, requestIndex, outcome: "failed", error: err.envelope.error,
						code: "models_not_configured", missing: err.envelope.missing });
				} else if (err instanceof ProviderKeyMissingError) {
					results.push({ filePath, ok: false, requestIndex, outcome: "failed", error: err.envelope.error,
						code: PROVIDER_KEY_MISSING_CODE, provider: err.envelope.provider, slots: err.envelope.slots });
				} else {
					results.push({ filePath, requestIndex, ok: false,
						outcome: err instanceof NotesImportError ? err.outcome : "failed",
						...(err instanceof NotesImportError ? { stats: err.partialStats } : {}),
						error: err instanceof Error ? err.message : String(err) });
				}
			} finally {
				if (ocrSpend && ocrSpend.steps.length > 0) {
					try { billOcrToSource(projectId, filePath, ocrSpend); } catch (error) { console.error("[notes-import] could not bill OCR:", error); }
				}
				emit("sources-changed", {});
			}
		}
	});
	await Promise.all(workers);
	return Response.json({ results });
}
