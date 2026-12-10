import * as fs from "node:fs/promises";
import * as path from "node:path";
import { Worker } from "node:worker_threads";
import { Type } from "typebox";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import { serverExecute } from "../tool-execute.ts";
import {
	capOutput,
	formatSize,
	GREP_MAX_LINE_LENGTH,
	matchGlob,
	MAX_OUTPUT_BYTES,
	sourceSearchRoots,
	walkFiles,
	WALK_TIMEOUT_MS,
} from "./fs-shared.ts";
import { resolvePolicy } from "./file-access.ts";

/**
 * The grep tool — sources v1 (2026-09-19): pi's dist/core/tools/grep.js
 * ported to a pure-Node scan (pi shells out to rg). Schemas and output
 * formats are pi-verbatim — `relative/path:LINE: text` matches,
 * `relative/path-LINE- text` context lines, the 500-char line cap, the
 * "use read to see full lines" notice. Deltas: home-anchored default,
 * .gitignore replaced by hard noise exclusions, binary detection via NUL
 * sniff, a 2MB file cap, worker-thread regex isolation (M3), and a
 * wall-clock timeout with partial results. Read-only by construction.
 */

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 1000;
const MAX_CONTEXT = 20;
const MAX_FILE_BYTES = 2 * 1024 * 1024;

export interface GrepScanTarget {
	filePath: string;
	rel: string;
}

export interface GrepWorkerResult {
	outLines: string[];
	matchCount: number;
	limitReached: boolean;
	linesTruncated: boolean;
	scanTimedOut: boolean;
	aborted: boolean;
}

const GREP_WORKER_SCRIPT = `
"use strict";
const fs = require("node:fs");
const { parentPort, workerData } = require("node:worker_threads");

const {
	files,
	patternSource,
	flags,
	contextValue,
	effectiveLimit,
	maxFileBytes,
	maxLineLength,
	deadline,
} = workerData;

const regex = new RegExp(patternSource, flags);
let matchCount = 0;
let limitReached = false;
let linesTruncated = false;
let scanTimedOut = false;

function isBinary(filePath) {
	let fd;
	try {
		fd = fs.openSync(filePath, "r");
		const buf = Buffer.alloc(8192);
		const bytesRead = fs.readSync(fd, buf, 0, 8192, 0);
		return buf.subarray(0, bytesRead).includes(0);
	} catch {
		return true;
	} finally {
		if (fd !== undefined) {
			try { fs.closeSync(fd); } catch {}
		}
	}
}

function truncateLine(line) {
	if (line.length <= maxLineLength) return { text: line, wasTruncated: false };
	return { text: line.slice(0, maxLineLength) + "\\u2026 [truncated]", wasTruncated: true };
}

for (const entry of files) {
	if (Date.now() > deadline) {
		scanTimedOut = true;
		break;
	}
	if (matchCount >= effectiveLimit) {
		limitReached = true;
		break;
	}
	let stat;
	try {
		stat = fs.statSync(entry.filePath);
	} catch {
		continue;
	}
	if (!stat.isFile() || stat.size > maxFileBytes) continue;
	if (isBinary(entry.filePath)) continue;

	let content;
	try {
		content = fs.readFileSync(entry.filePath, "utf-8");
	} catch {
		continue;
	}
	const lines = content.replace(/\\r\\n/g, "\\n").replace(/\\r/g, "\\n").split("\\n");
	const fileOutLines = [];
	let fileTruncated = false;

	for (let i = 0; i < lines.length; i++) {
		if ((i & 255) === 0 && Date.now() > deadline) {
			scanTimedOut = true;
			break;
		}
		if (regex.test(lines[i])) {
			if (matchCount >= effectiveLimit) {
				limitReached = true;
				break;
			}
			matchCount++;
			const start = contextValue > 0 ? Math.max(1, i + 1 - contextValue) : i + 1;
			const end = contextValue > 0 ? Math.min(lines.length, i + 1 + contextValue) : i + 1;
			for (let current = start; current <= end; current++) {
				const { text, wasTruncated } = truncateLine(lines[current - 1] ?? "");
				if (wasTruncated) {
					linesTruncated = true;
					fileTruncated = true;
				}
				fileOutLines.push(current === i + 1 ? entry.rel + ":" + current + ": " + text : entry.rel + "-" + current + "- " + text);
			}
		}
	}
	if (fileOutLines.length > 0) {
		parentPort.postMessage({ type: "lines", lines: fileOutLines, matchCount, linesTruncated: fileTruncated });
	}
	if (limitReached || scanTimedOut) break;
}

parentPort.postMessage({ type: "done", matchCount, limitReached, linesTruncated, scanTimedOut });
`;

/** Run the file/regex scan in an isolated worker thread so catastrophic
 *  backtracking cannot freeze the server event loop and is terminated
 *  promptly on deadline or abort (M3). Exported for tests. */
export async function scanFilesInWorker(
	files: readonly GrepScanTarget[],
	options: {
		patternSource: string;
		flags?: string;
		contextValue: number;
		effectiveLimit: number;
		timeoutMs?: number;
		signal?: AbortSignal;
	},
): Promise<GrepWorkerResult> {
	if (options.signal?.aborted) {
		return { outLines: [], matchCount: 0, limitReached: false, linesTruncated: false, scanTimedOut: false, aborted: true };
	}
	if (files.length === 0) {
		return { outLines: [], matchCount: 0, limitReached: false, linesTruncated: false, scanTimedOut: false, aborted: false };
	}
	const timeoutMs = Math.max(1, options.timeoutMs ?? WALK_TIMEOUT_MS);
	const deadline = Date.now() + timeoutMs;

	return new Promise<GrepWorkerResult>((resolve, reject) => {
		const outLines: string[] = [];
		let matchCount = 0;
		let limitReached = false;
		let linesTruncated = false;
		let scanTimedOut = false;
		let aborted = false;
		let settled = false;

		const worker = new Worker(GREP_WORKER_SCRIPT, {
			eval: true,
			workerData: {
				files,
				patternSource: options.patternSource,
				flags: options.flags ?? "",
				contextValue: options.contextValue,
				effectiveLimit: options.effectiveLimit,
				maxFileBytes: MAX_FILE_BYTES,
				maxLineLength: GREP_MAX_LINE_LENGTH,
				deadline,
			},
		});

		const finish = () => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			options.signal?.removeEventListener("abort", onAbort);
			resolve({ outLines, matchCount, limitReached, linesTruncated, scanTimedOut, aborted });
		};

		const fail = (err: unknown) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			options.signal?.removeEventListener("abort", onAbort);
			reject(err);
		};

		const onAbort = () => {
			if (settled) return;
			aborted = true;
			void worker.terminate().then(finish, finish);
		};

		const timer = setTimeout(() => {
			if (settled) return;
			scanTimedOut = true;
			void worker.terminate().then(finish, finish);
		}, timeoutMs);

		if (options.signal) {
			if (options.signal.aborted) {
				onAbort();
				return;
			}
			options.signal.addEventListener("abort", onAbort, { once: true });
		}

		worker.on("message", (msg: { type: "lines"; lines: string[]; matchCount: number; linesTruncated: boolean } | { type: "done"; matchCount: number; limitReached: boolean; linesTruncated: boolean; scanTimedOut: boolean }) => {
			if (msg.type === "lines") {
				outLines.push(...msg.lines);
				matchCount = msg.matchCount;
				if (msg.linesTruncated) linesTruncated = true;
			} else if (msg.type === "done") {
				matchCount = msg.matchCount;
				limitReached = msg.limitReached;
				if (msg.linesTruncated) linesTruncated = true;
				if (msg.scanTimedOut) scanTimedOut = true;
				finish();
			}
		});
		worker.once("error", (err) => {
			if (aborted || scanTimedOut) finish();
			else fail(err);
		});
		worker.once("exit", () => {
			finish();
		});
	});
}

const grepInput = Type.Object({
	pattern: Type.String({ minLength: 1, description: "Search pattern (regex or literal string)" }),
	path: Type.Optional(
		Type.String({ description: "Directory or file to search. Default: home when unrestricted, all allowed folders when restricted. Explicit relative paths are home-relative." }),
	),
	glob: Type.Optional(Type.String({ description: "Filter files by glob pattern, e.g. '*.ts' or '**/*.spec.ts'" })),
	ignoreCase: Type.Optional(Type.Boolean({ description: "Case-insensitive search (default: false)" })),
	literal: Type.Optional(
		Type.Boolean({ description: "Treat pattern as literal string instead of regex (default: false)" }),
	),
	context: Type.Optional(
		Type.Integer({ minimum: 0, description: `Number of lines to show before and after each match (default: 0, max: ${MAX_CONTEXT})` }),
	),
	limit: Type.Optional(Type.Integer({ minimum: 1, description: `Maximum number of matches to return (default: ${DEFAULT_LIMIT}, max: ${MAX_LIMIT})` })),
});

export const grepTool: AgentTool<typeof grepInput> = {
	name: "grep",
	label: "grep",
	description: `Search file contents for a pattern. Returns matching lines with file paths and line numbers; default searches of allowed folders use absolute paths. Use ls without a path to discover allowed roots. Ignores node_modules, .git, and Library directories, and skips known sensitive locations (e.g. ~/.ssh, ~/.aws, ~/.claude, browser profiles and Lumen Study credential stores), plus .env/.env.* files. Output is truncated to ${DEFAULT_LIMIT} matches or ${formatSize(MAX_OUTPUT_BYTES)} (whichever is hit first). Long lines are truncated to ${GREP_MAX_LINE_LENGTH} chars.`,
	parameters: grepInput,
	execute: serverExecute("grep", grepInput, async (input, ctx) => {
		if (ctx?.signal?.aborted) return "Operation aborted";
		const policy = resolvePolicy();
		const { roots, notices, multiRoot } = sourceSearchRoots(input.path, policy);

		const patternSource = input.literal ? input.pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") : input.pattern;
		const flags = input.ignoreCase ? "i" : "";
		// Validate regex syntax upfront before walking or spawning a worker.
		new RegExp(patternSource, flags);
		const contextValue = input.context && input.context > 0 ? Math.min(MAX_CONTEXT, input.context) : 0;
		const effectiveLimit = Math.min(MAX_LIMIT, Math.max(1, input.limit ?? DEFAULT_LIMIT));

		// One collection budget for the entire union, not 10s per root.
		const files: { filePath: string; searchPath: string; isDirectory: boolean }[] = [];
		const deadline = Date.now() + WALK_TIMEOUT_MS;
		let timedOut = false;
		let aborted = false;
		for (const searchPath of roots) {
			let stat;
			try { stat = await fs.stat(searchPath); }
			catch { throw new Error(`Path not found: ${searchPath}`); }
			const isDirectory = stat.isDirectory();
			if (!isDirectory) files.push({ filePath: searchPath, searchPath, isDirectory });
			else {
				const result = await walkFiles(searchPath, (filePath) => {
					if (input.glob && !matchGlob(path.relative(searchPath, filePath).split(path.sep).join("/"), input.glob)) return false;
					files.push({ filePath, searchPath, isDirectory });
					return false;
				}, ctx?.signal, { policy, deadline });
				timedOut ||= result.timedOut;
				aborted ||= result.aborted;
			}
			if (timedOut || aborted) break;
		}

		const targets: GrepScanTarget[] = files.map(({ filePath, searchPath, isDirectory }) => ({
			filePath,
			rel: multiRoot ? filePath : isDirectory
				? path.relative(searchPath, filePath).split(path.sep).join("/")
				: path.basename(filePath),
		}));

		const scan = aborted
			? { outLines: [], matchCount: 0, limitReached: false, linesTruncated: false, scanTimedOut: false, aborted: true }
			: await scanFilesInWorker(targets, {
				patternSource,
				flags,
				contextValue,
				effectiveLimit,
				timeoutMs: WALK_TIMEOUT_MS,
				signal: ctx?.signal,
			});

		aborted ||= scan.aborted;
		const { outLines, matchCount, limitReached, linesTruncated, scanTimedOut } = scan;

		const finish = (body: string): string => notices.length ? `${body}\n\n[${notices.join(". ")}]` : body;
		if (aborted) {
			return finish(outLines.length > 0
				? `${capOutput(outLines).content}\n\n[search aborted — partial results]`
				: "Search aborted before any results.");
		}
		if (outLines.length === 0) {
			return finish(timedOut || scanTimedOut
				? `Search timed out after 10s with no matches yet. Narrow the search to a subdirectory.`
				: "No matches found");
		}
		const { content, truncated } = capOutput(outLines);
		if (limitReached || matchCount >= effectiveLimit) notices.push(`${effectiveLimit} matches limit reached`);
		if (linesTruncated) notices.push(`Some lines truncated to ${GREP_MAX_LINE_LENGTH} chars. Use read tool to see full lines`);
		if (truncated) notices.push(`${formatSize(MAX_OUTPUT_BYTES)} limit reached`);
		if (timedOut || scanTimedOut) notices.push("search timed out after 10s — partial results, narrow the directory");
		return finish(content);
	}),
};
