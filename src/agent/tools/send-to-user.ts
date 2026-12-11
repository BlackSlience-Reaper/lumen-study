import { Type } from "typebox";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import { SEND_TO_USER_TOOL } from "../../core/native-messages.ts";
import { PAUSE_TOOL } from "../../core/segments.ts";
import { CLAUDE_CODE_PROVIDER } from "../claude-code/constants.ts";
import { serverExecute } from "../tool-execute.ts";

/** Claude models get the output tool (their plain text may be summarized
 *  into thinking). Matches Claude across providers (including OpenRouter),
 *  not the API transport. The side-question agent uses this directly. */
export function needsSendToUser(model: { provider: string; id: string }): boolean {
	return model.provider === CLAUDE_CODE_PROVIDER || model.id.toLowerCase().includes("claude");
}

/** One availability rule for the tool and its teacher-only delivery guard.
 * Practice uses ordinary final prose; explicit registries remain caller-owned.
 * Intake gets the tool for the same reason the prober does: it shows the
 * learner a draft in prose before asking them to confirm it. Ask gets it
 * too: its answers are prose, and it may ask back in the same turn. Auto
 * gets it in every mode: its base and most of its modes are prose agents. */
export function sendToUserApplies(
	kind: string,
	model: { provider: string; id: string },
	toolsOverridden: boolean,
): boolean {
	return (kind === "prober" || kind === "teacher" || kind === "intake" || kind === "ask" || kind === "auto") && !toolsOverridden && needsSendToUser(model);
}

const sendToUserInput = Type.Object({
	message: Type.String({
		minLength: 1,
		pattern: "\\S",
		description: "The complete content to display to the learner. Markdown and LaTeX are supported.",
	}),
	end_turn: Type.Optional(
		Type.Boolean({
			description:
				"Set to true on your final message of the turn: the turn ends as soon as it is delivered, with no further step. " +
				"Leave it unset when you still have tools to call after this message.",
		}),
	),
});

/** The acknowledgement of a delivery that keeps the turn going. */
export const SEND_TO_USER_ACK = "Delivered to the learner. Don't repeat, summarize, or translate it; when your turn is done, end it with no further text.";
/** The acknowledgement of a final delivery (end_turn): the loop stops here. */
export const SEND_TO_USER_END_ACK = "Delivered to the learner. The turn ends here.";

const deliver = serverExecute(SEND_TO_USER_TOOL, sendToUserInput, ({ end_turn }) => (end_turn === true ? SEND_TO_USER_END_ACK : SEND_TO_USER_ACK));

/** Claude's documented verbatim mid-turn output channel. Availability is
 * model-gated at the shared conversation-agent construction boundary;
 * the native call remains in history, and the view renders its message. */
export const sendToUserTool: AgentTool<typeof sendToUserInput> = {
	name: SEND_TO_USER_TOOL,
	label: SEND_TO_USER_TOOL,
	description:
		"## REQUIRED OUTPUT CHANNEL — ALWAYS USE `send_to_user`\n\n" +
		"**ALL learner-facing messages MUST be sent using `send_to_user`.** This includes explanations, teaching, " +
		"feedback, corrections, hints, introductions, progress messages, and final responses. " +
		"There is no exception for short messages or the end of a turn.\n\n" +
		"Ordinary response text may be converted into summarized thinking instead of reaching the learner. " +
		"**Never rely on ordinary response text to communicate with the learner. Thinking is not delivery.**\n\n" +
		"No one else reads your ordinary response text: there is no operator or reviewer to report to. " +
		"Never restate, summarize, or translate a message you already sent.\n\n" +
		"Put the complete message in `message`. Markdown and LaTeX are supported. " +
		"Do not duplicate it in ordinary response text.\n\n" +
		"Question content still belongs in the appropriate question tool; send any accompanying teaching or " +
		"commentary through `send_to_user` before calling that tool.\n\n" +
		"This tool does not pause or end your turn unless you ask it to. Continue with other tools when needed. " +
		"On your final message of the turn, set `end_turn: true`: the turn ends as soon as that message is delivered, with no further step. " +
		"A job you dispatched (a demo, a figure, research) still arrives later as a message. " +
		"Without `end_turn`, end the turn after your final message without additional ordinary response text.",
	parameters: sendToUserInput,
	executionMode: "sequential",
	// end_turn: the loop stops natively once every result in the batch
	// terminates, after it has drained any queued learner or job messages.
	// A final message sent alongside other calls: endTurnAfterToolCall.
	execute: async (toolCallId, params, signal, onUpdate) => {
		const result = await deliver(toolCallId, params, signal, onUpdate);
		return (params as { end_turn?: unknown }).end_turn === true && !result.isError ? { ...result, terminate: true } : result;
	},
};

/** Every clean call of a batch whose message delivers its final
 *  send_to_user (end_turn: true) terminates, so pi's every-result rule ends
 *  the turn without a closing model call (owner, 2026-12-11). A failed call
 *  never terminates: the model gets to retry it, and a failed final delivery
 *  keeps the turn going the same way. A `pause` call (core/segments.ts)
 *  ends its batch the same way. */
export function endTurnAfterToolCall(context: {
	assistantMessage: { content: ReadonlyArray<{ type: string; name?: string; arguments?: unknown }> };
	result: { isError?: boolean };
	isError: boolean;
}): { terminate: true } | undefined {
	if (context.isError || context.result.isError) return undefined;
	const final = context.assistantMessage.content.some((block) =>
		block.type === "toolCall" && (block.name === PAUSE_TOOL || (block.name === SEND_TO_USER_TOOL && (block.arguments as { end_turn?: unknown } | undefined)?.end_turn === true)));
	return final ? { terminate: true } : undefined;
}
