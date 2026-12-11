/**
 * "EXTRACT FILES" TEXT (components/notes-import.tsx and its queue), in
 * English and Chinese, with the scanned-PDF OCR offer and progress
 * (finals-week plan #7). Server messages (per-file errors and notices) are
 * shown as sent.
 */

import type { AppLanguage } from "@/src/core";
import { useAppLocale } from "@/components/app-locale";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "$0.04", "under $0.01". */
function dollars(usd: number): string {
	return usd < 0.01 ? "under $0.01" : `about $${usd < 1 ? usd.toFixed(2) : usd.toFixed(usd < 10 ? 2 : 0)}`;
}

const en = {
	extract: "Extract files…",
	extracting: "Extracting…",
	menuLabel: "Extract files into the graph",
	menuHint: "For lessons, attach material to a session instead.",
	files: "Files",
	folder: "Folder",
	unsupported: (count: number, extensions: string) =>
		`Skipped ${count} ${count === 1 ? "file that isn't" : "files that aren't"} text, Markdown, PDF, Word or PowerPoint (${extensions}).`,
	unsafe: (count: number) => `Skipped ${count} ${count === 1 ? "file with a name" : "files with names"} the import can't use (e.g. a ':' in the name).`,
	tooBig: "Too big. Max 25 MB.",
	invalidResponse: "Invalid import response. Check the graph before retrying.",
	requestFailed: (status: number, detail: string) => `Import request failed (HTTP ${status})${detail}${/[.!?]$/.test(detail) ? "" : "."} Check the graph before retrying.`,
	noExtension: "no extension",
	// Scanned PDFs (OCR).
	ocrOffer: (file: string, pages: number) => `${file} has ${plural(pages, "scanned page", "scanned pages")} without text.`,
	ocrQuote: (model: string, usd: number | null) => `Read them with ${model}${usd === null ? "" : ` (${dollars(usd)})`}? Formulas come out as LaTeX, tables as tables.`,
	ocrNoModel: "Set up a Vision model in Settings → Models to read scanned pages.",
	ocrAccept: "Read scanned pages",
	ocrDismiss: "Not now",
	ocrReading: (file: string) => `Reading the scanned pages of ${file}`,
	ocrProgress: (done: number, total: number) => `${done}/${total}`,
	ocrThenExtract: "then extracting…",
	ocrCancel: "Cancel",
};

export type NotesImportStrings = typeof en;

function dollarsZh(usd: number): string {
	return usd < 0.01 ? "不到 $0.01" : `约 $${usd < 10 ? usd.toFixed(2) : usd.toFixed(0)}`;
}

const zh: NotesImportStrings = {
	extract: "提取文件…",
	extracting: "正在提取…",
	menuLabel: "把文件提取进知识图谱",
	menuHint: "上课用的材料，请改为附加到会话里。",
	files: "文件",
	folder: "文件夹",
	unsupported: (count, extensions) => `跳过了 ${count} 个不是文本、Markdown、PDF、Word 或 PowerPoint 的文件（${extensions}）。`,
	unsafe: (count) => `跳过了 ${count} 个文件名无法使用的文件（例如名字里有“:”）。`,
	tooBig: "文件太大，最大 25 MB。",
	invalidResponse: "导入返回的结果无效。请先查看知识图谱再重试。",
	requestFailed: (status, detail) => `导入请求失败（HTTP ${status}）${detail}。请先查看知识图谱再重试。`,
	noExtension: "无扩展名",
	ocrOffer: (file, pages) => `${file} 有 ${pages} 页是扫描件，没有文字层。`,
	ocrQuote: (model, usd) => `要用 ${model} 识别这些页吗${usd === null ? "" : `（${dollarsZh(usd)}）`}？公式会转成 LaTeX，表格转成表格。`,
	ocrNoModel: "请先在 设置 → 模型 里设置图像模型，才能识别扫描页。",
	ocrAccept: "识别扫描页",
	ocrDismiss: "暂不",
	ocrReading: (file) => `正在识别 ${file} 的扫描页`,
	ocrProgress: (done, total) => `${done}/${total}`,
	ocrThenExtract: "之后提取…",
	ocrCancel: "取消",
};

export function notesImportStrings(locale: AppLanguage): NotesImportStrings {
	return locale === "zh" ? zh : en;
}

export function useNotesImportStrings(): NotesImportStrings {
	return notesImportStrings(useAppLocale());
}

/** For the import queue, which runs outside React: the document's language. */
export function currentNotesImportStrings(): NotesImportStrings {
	return notesImportStrings(typeof document !== "undefined" && document.documentElement.lang.toLowerCase().startsWith("zh") ? "zh" : "en");
}
