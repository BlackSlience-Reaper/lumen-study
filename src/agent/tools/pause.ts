import { Type } from "typebox";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import { PAUSE_MAX_REPLIES, PAUSE_REPLY_MAX_CHARS, PAUSE_TOOL } from "../../core/segments.ts";
import { serverExecute } from "../tool-execute.ts";

const pauseInput = Type.Object({
	replies: Type.Array(
		Type.String({ minLength: 1, maxLength: PAUSE_REPLY_MAX_CHARS, pattern: "\\S" }),
		{
			minItems: 1,
			maxItems: PAUSE_MAX_REPLIES,
			description:
				"One or two short replies the learner can tap instead of typing, written in their language and from their side: " +
				"what they are most likely to say about this part (a question it raises, a request to see an example, a doubt). " +
				"A Continue button is always shown besides them: don't write one.",
		},
	),
});

/** The acknowledgement: the turn ends here, and the learner's reply comes next. */
export const PAUSE_ACK = "Paused. The learner is reading this part; their reply arrives as the next message.";

const acknowledge = serverExecute(PAUSE_TOOL, pauseInput, () => PAUSE_ACK);

/** Ends the turn after one part of an explanation in several parts
 *  (core/segments.ts). The learner sees Continue and the replies under the
 *  part; the next part waits for him. A failed call never terminates: the
 *  model retries it. */
export const pauseTool: AgentTool<typeof pauseInput> = {
	name: PAUSE_TOOL,
	label: PAUSE_TOOL,
	description:
		"End your turn after one part of an explanation that takes several parts, so the learner can read it before you go on. " +
		"Call it in the same response as the part it follows (after delivering the part), as your last call. " +
		"The learner then continues, taps one of your replies, or asks something; you get that as the next message. " +
		"Don't use it after a short answer that fits in one message, or together with a question tool.",
	parameters: pauseInput,
	executionMode: "sequential",
	execute: async (toolCallId, params, signal, onUpdate) => {
		const result = await acknowledge(toolCallId, params, signal, onUpdate);
		return result.isError ? result : { ...result, terminate: true };
	},
};
