/** The batch tool's record shape (agent/tools/batch.ts writes it; the
 *  transcript's batch card reads it). */

export const BATCH_TOOL = "batch";

/** How many lookups one batch call may carry. */
export const BATCH_MAX_CALLS = 10;

/** One lookup of a batch, as the record keeps it. `output` is what the
 *  direct call's tool part would hold. */
export interface BatchItemResult {
	tool: string;
	input: Record<string, unknown>;
	ok: boolean;
	output?: unknown;
	errorText?: string;
}

export interface BatchDetails {
	results: BatchItemResult[];
}

/** The lookups a batch call names, from its (possibly still streaming) input. */
export function batchCalls(input: unknown): Array<{ tool: string; input: unknown }> {
	const calls = (input as { calls?: unknown } | null | undefined)?.calls;
	if (!Array.isArray(calls)) return [];
	return calls
		.filter((call): call is { tool: string; input?: unknown } => typeof (call as { tool?: unknown } | null)?.tool === "string")
		.map((call) => ({ tool: call.tool, input: call.input }));
}

/** A saved batch result's items; empty for anything else. */
export function batchResults(output: unknown): BatchItemResult[] {
	const results = (output as Partial<BatchDetails> | null | undefined)?.results;
	return Array.isArray(results) ? results.filter((item) => typeof item?.tool === "string") : [];
}
