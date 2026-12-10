"use client";

import { ChevronRight } from "lucide-react";
import type { ArtifactPartProps } from "@/src/core";
import { toolRowWords } from "@/components/tool-row-words";
import { useAppLocale } from "@/components/app-locale";
import { toolRunStrings } from "@/components/i18n/tool-runs";

/**
 * The generic tool-call card (sources v1, 2026-09-19): a quiet, collapsed
 * one-liner per synchronous tool call — a verb plus what it acted on
 * ("Read  notes.md", components/tool-row-words.ts) — expandable to the full input and output. The user's spec:
 * "at least the tool name; for read, the file name; everything collapsed
 * by default; not distracting — background stuff." Unregistered tools
 * still render nothing (chat.tsx's registry default); this card is only
 * for the learner-filesystem set (read/ls/find/grep) where the call IS
 * worth a trace in the transcript.
 */

interface ToolCallPart {
	type: string;
	state: string;
	toolCallId: string;
	input?: unknown;
	output?: unknown;
	errorText?: string;
}

/** Render a tool result body: plain strings verbatim, image-bearing read
 *  results show their text + an attachment note (the image itself is the
 *  model's — the learner sees only that it happened). */
function outputText(output: unknown): string | null {
	if (output == null) return null;
	if (typeof output === "string") return output;
	if (typeof output === "object" && "text" in (output as Record<string, unknown>)) {
		const o = output as { text?: unknown; images?: unknown[] };
		const text = typeof o.text === "string" ? o.text : null;
		const n = Array.isArray(o.images) ? o.images.length : 0;
		return n > 0 ? `${text ?? ""}\n[${n} image${n > 1 ? "s" : ""} attached to the model]`.trim() : text;
	}
	try {
		return JSON.stringify(output, null, 2);
	} catch {
		return String(output);
	}
}

export function ToolCallCard({ part }: ArtifactPartProps) {
	const p = part as ToolCallPart;
	const tool = p.type.replace(/^tool-/, "");
	const out = outputText(p.output);
	const failed = p.state === "output-error" || typeof p.errorText === "string";
	// "Verb  target", like Claude (owner, 2026-12-05): present tense while it runs.
	const running = !failed && p.state !== "output-available";
	const words = toolRowWords(tool, p.input, running);
	// Chinese verbs come from the work-group table (i18n/tool-runs.ts).
	const locale = useAppLocale();
	const verb = locale === "zh" ? toolRunStrings("zh").toolVerb(tool, p.input, running) : words.verb;
	const { target } = words;
	return (
		<details
			data-testid="tool-call-card"
			data-tool={tool}
			className="group my-1 w-full max-w-2xl select-none"
		>
			<summary className="lh-thinking-row-btn -mx-2 flex min-w-0 cursor-pointer list-none items-center gap-2 rounded-lg px-2 py-0.5 text-[13.5px] text-foreground/78 hover:text-foreground [&::-webkit-details-marker]:hidden">
				<span data-testid="tool-call-verb" className={failed ? "shrink-0 text-error" : "shrink-0"}>{verb}</span>
				{target && <span data-testid="tool-call-target" className="truncate font-medium text-foreground">{target}</span>}
				<ChevronRight className="lh-chevron size-3.5 shrink-0 opacity-65 group-open:rotate-90 group-open:opacity-95" />
			</summary>
			<div className="lh-disclosure-reveal lh-answer-box mt-2 space-y-2.5 rounded-xl p-3.5 text-[13px]">
				{p.input != null && (
					<div>
						<div className="mb-1 text-[12px] font-semibold uppercase tracking-wide text-foreground/70">
							Input
						</div>
						<pre className="max-h-32 overflow-auto whitespace-pre-wrap break-all font-mono text-[12.5px] leading-relaxed text-foreground/90">
							{JSON.stringify(p.input, null, 2)}
						</pre>
					</div>
				)}
				{typeof p.errorText === "string" ? (
					<div>
						<div className="mb-1 text-[12px] font-semibold uppercase tracking-wide text-foreground/70">
							Error
						</div>
						<pre className="whitespace-pre-wrap break-all font-mono text-[12.5px] leading-relaxed text-error">
							{p.errorText}
						</pre>
					</div>
				) : out != null ? (
					<div>
						<div className="mb-1 text-[12px] font-semibold uppercase tracking-wide text-foreground/70">
							Output
						</div>
						<pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all font-mono text-[12.5px] leading-relaxed text-foreground/90">
							{out}
						</pre>
					</div>
				) : (
					p.state !== "output-available" && (
						<div className="text-foreground/70 italic">running…</div>
					)
				)}
			</div>
		</details>
	);
}
