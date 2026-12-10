import { Type } from "typebox";
import type { AgentTool, AgentToolResult } from "@earendil-works/pi-agent-core";
import { validateToolArguments, type ImageContent, type TextContent } from "@earendil-works/pi-ai";
import { withArgumentHeal } from "./heal.ts";
import { BATCH_MAX_CALLS, BATCH_TOOL, type BatchDetails, type BatchItemResult } from "../../core/batch.ts";

/**
 * THE BATCH TOOL (owner, 2026-12-08): several read-only lookups in one
 * call. Each item names one of the registry's own lookup tools and carries
 * that tool's arguments; the item runs through the tool's own argument
 * heal, schema validation and execute (so its timeout, file-access checks
 * and result text are exactly the direct call's). Items run at the same
 * time and settle on their own: a failing item is an error in its own
 * slot, never the call's. The call fails only when every item did.
 *
 * Only lookups: question tools, background dispatch, writes and the tools
 * that draw in the learner's interface are never batchable.
 */
export const BATCHABLE_TOOLS: ReadonlySet<string> = new Set([
	"read", "ls", "find", "grep",
	"web_search", "web_fetch",
	"list_chats", "read_chat",
	"memory_read", "list_sessions", "list_propositions",
	// The researcher's and the teaching assistant's PDF readers.
	"web_fetch_pdf", "pdf_info", "pdf_extract", "pdf_search",
]);

const batchInput = Type.Object({
	calls: Type.Array(
		Type.Object({
			tool: Type.String({ minLength: 1, description: "The lookup tool to run." }),
			input: Type.Optional(Type.Record(Type.String(), Type.Unknown(), { description: "Exactly the arguments that tool takes on its own." })),
		}),
		{ minItems: 1, maxItems: BATCH_MAX_CALLS, description: `1-${BATCH_MAX_CALLS} lookups, run at the same time. Results come back in this order.` },
	),
});

function batchDescription(names: readonly string[]): string {
	return (
		"Run several read-only lookups in one call. " +
		`\`calls\` holds 1-${BATCH_MAX_CALLS} items, each { tool, input }: \`tool\` is one of: ${names.join(", ")}; ` +
		"`input` is exactly the arguments that tool takes on its own. " +
		"The calls run at the same time and independently: each is checked and answered on its own, and one failing does not affect the others. " +
		"Results come back in the order of `calls`, each under a `[n] tool` heading."
	);
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

function resultText(result: AgentToolResult<unknown>): string {
	return result.content.filter((c): c is TextContent => c.type === "text").map((c) => c.text).join("\n");
}

interface Settled {
	item: BatchItemResult;
	text: string;
	images: ImageContent[];
}

async function runItem(
	tools: ReadonlyMap<string, AgentTool<any>>,
	names: readonly string[],
	call: { tool: string; input?: Record<string, unknown> },
	callId: string,
	signal: AbortSignal | undefined,
): Promise<Settled> {
	const input = call.input ?? {};
	const failed = (message: string): Settled => ({ item: { tool: call.tool, input, ok: false, errorText: message }, text: message, images: [] });
	const tool = tools.get(call.tool);
	if (!tool) return failed(`"${call.tool}" cannot run in a batch. Batchable tools: ${names.join(", ")}.`);
	try {
		const prepared = tool.prepareArguments ? tool.prepareArguments(input) : input;
		const args = validateToolArguments(tool, { type: "toolCall", id: callId, name: tool.name, arguments: prepared });
		const result = await tool.execute(callId, args, signal);
		const text = resultText(result);
		if (result.isError) return failed(text || "The tool call failed.");
		const images = result.content.filter((c): c is ImageContent => c.type === "image");
		return {
			// The record keeps what the direct call's would: its details, or
			// the text when the tool keeps none (an image read).
			item: { tool: call.tool, input, ok: true, output: result.details ?? (images.length > 0 ? { text, images: images.map(() => null) } : text) },
			text,
			images,
		};
	} catch (error) {
		return failed(errorText(error));
	}
}

/** The batch tool over one registry's lookup tools (the tools as that agent
 *  runs them: healed, and bound to its model). */
export function batchTool(lookups: readonly AgentTool<any>[]): AgentTool<typeof batchInput> {
	const tools = new Map(lookups.map((tool) => [tool.name, tool]));
	const names = [...tools.keys()];
	return {
		name: BATCH_TOOL,
		label: BATCH_TOOL,
		description: batchDescription(names),
		parameters: batchInput,
		execute: async (toolCallId, { calls }, signal): Promise<AgentToolResult<BatchDetails>> => {
			const settled = await Promise.all(calls.map((call, index) => runItem(tools, names, call, `${toolCallId}:${index + 1}`, signal)));
			const content: (TextContent | ImageContent)[] = [];
			settled.forEach(({ item, text, images }, index) => {
				content.push({ type: "text", text: `[${index + 1}] ${item.tool}${item.ok ? "" : " (failed)"}\n${text}` });
				content.push(...images);
			});
			return {
				content,
				details: { results: settled.map(({ item }) => item) },
				...(settled.every(({ item }) => !item.ok) ? { isError: true } : {}),
			};
		},
	};
}

/** Add `batch` to a tool list that carries two or more lookup tools.
 *  A list that already has one (a caller's own registry) is left alone. */
export function withBatchTool(tools: readonly AgentTool<any>[]): AgentTool<any>[] {
	const lookups = tools.filter((tool) => BATCHABLE_TOOLS.has(tool.name));
	if (lookups.length < 2 || tools.some((tool) => tool.name === BATCH_TOOL)) return [...tools];
	return [...tools, withArgumentHeal(batchTool(lookups) as AgentTool<any>)];
}
