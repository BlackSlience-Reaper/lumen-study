"use client";

import { ChevronRight } from "lucide-react";
import { batchCalls, batchResults, type ArtifactPartProps } from "@/src/core";
import { toolRowWords } from "@/components/tool-row-words";
import { ToolCallCard } from "@/components/artifacts/tool-call-card";

/**
 * The batch call's row (agent/tools/batch.ts): one collapsed line, "Ran 3
 * lookups", that opens to one ordinary tool row per lookup, each with its
 * own input and output. While the call runs, the rows come from its input.
 */

interface BatchPart {
	type: string;
	state: string;
	toolCallId: string;
	input?: unknown;
	output?: unknown;
	errorText?: string;
}

export function BatchCallCard({ part }: ArtifactPartProps) {
	const p = part as BatchPart;
	const failed = p.state === "output-error" || typeof p.errorText === "string";
	const done = p.state === "output-available";
	const results = batchResults(p.output);
	const { verb, target } = toolRowWords("batch", p.input, !failed && !done);
	const rows = results.length > 0
		? results.map((item) => ({
			type: `tool-${item.tool}`,
			state: item.ok ? "output-available" : "output-error",
			input: item.input,
			...(item.ok ? { output: item.output } : { errorText: item.errorText ?? "The tool call failed." }),
		}))
		: batchCalls(p.input).map((call) => ({
			type: `tool-${call.tool}`,
			state: failed ? "output-error" : "input-available",
			input: call.input ?? {},
			...(failed ? { errorText: p.errorText ?? "The tool call failed." } : {}),
		}));
	return (
		<details data-testid="batch-call-card" className="group/batch my-1 w-full max-w-2xl select-none">
			<summary className="lh-thinking-row-btn -mx-2 flex min-w-0 cursor-pointer list-none items-center gap-2 rounded-lg px-2 py-0.5 text-[13.5px] text-foreground/78 hover:text-foreground [&::-webkit-details-marker]:hidden">
				<span data-testid="tool-call-verb" className={failed ? "shrink-0 text-error" : "shrink-0"}>{verb}</span>
				{target && <span data-testid="tool-call-target" className="truncate font-medium text-foreground">{target}</span>}
				<ChevronRight className="lh-chevron size-3.5 shrink-0 opacity-65 group-open/batch:rotate-90 group-open/batch:opacity-95" />
			</summary>
			<div data-testid="batch-call-rows" className="lh-disclosure-reveal ml-3 border-l border-foreground/10 pl-3">
				{rows.map((row, index) => (
					<ToolCallCard key={index} part={{ ...row, toolCallId: `${p.toolCallId}:${index + 1}` } as never} />
				))}
			</div>
		</details>
	);
}
