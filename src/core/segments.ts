/**
 * EXPLANATIONS IN PARTS (2026-12-11): when a reply takes several steps, the
 * teacher sends the first one and calls `pause` with one or two quick
 * replies of its own. The turn ends there. The learner reads the part, then
 * continues (the 继续 button, or Enter on an empty composer), taps one of
 * the quick replies (sent as his own message), or types a question.
 *
 * Continuing appends a learner marker ("segment-continue") whose content
 * tells the model to go on; the transcript draws only a faint divider for
 * it, never a bubble.
 *
 * THE FALLBACK (owner, 2026-12-12): a model that forgets `pause` ends its
 * first step like a finished reply, and the learner is left wondering why
 * it stopped. So in teaching and ask sessions (an auto session by its
 * mode), a turn that ended cleanly with nothing open offers 继续 too, with
 * no quick replies; its marker also reminds the model to pause next time.
 * Pure, browser-safe.
 */

import type { EffectiveKind } from "./auto-mode.ts";
import type { LhMarkerMessage, LhMessage } from "./native-messages.ts";
import { activeProblemOf, danglingQuestionOf, newMessageId, PAUSE_TOOL, SEND_TO_USER_TOOL } from "./native-messages.ts";

export { PAUSE_TOOL };
/** At most this many quick replies per pause (继续 is always offered besides). */
export const PAUSE_MAX_REPLIES = 2;
/** A quick reply is a button label: short. */
export const PAUSE_REPLY_MAX_CHARS = 40;

/** The model-facing text of the continue marker. */
export const SEGMENT_CONTINUE_TEXT =
	"[CONTINUE] — the learner has read this part and wants the next one: go on from where you paused.";

/** The model-facing text of the continue marker after a turn that ended
 *  without `pause` (the fallback): go on, and pause if more parts follow. */
export const SEGMENT_CONTINUE_FALLBACK_TEXT =
	"[CONTINUE] — the learner has read your last message and wants you to go on from where you stopped. If what you send now is not the last part, end it with `pause`.";

/** The learner's go-ahead after a part (the continue-segment input).
 *  `fallback`: the part ended its turn without a pause. */
export function newSegmentContinueMessage(fallback = false): LhMarkerMessage {
	return {
		id: newMessageId(),
		role: "custom",
		customType: "segment-continue",
		content: fallback ? SEGMENT_CONTINUE_FALLBACK_TEXT : SEGMENT_CONTINUE_TEXT,
		display: true,
		details: {},
		timestamp: Date.now(),
	};
}

/** The pause the learner is reading now. */
export interface SegmentPause {
	/** The assistant message holding the pause call. */
	messageId: string;
	toolCallId: string;
	/** The teacher's own quick replies, cleaned (0–2). */
	replies: string[];
}

/** Markers that neither the learner nor the system sent as a new input:
 *  they may follow a pause without ending it. */
const NEUTRAL_MARKERS: ReadonlySet<string> = new Set([
	"graph-context", "plan-block", "problem-dismissed", "compaction", "side-question", "side-question-told", "todo-reminder",
]);

/** The quick replies a pause call carries: trimmed, nonempty, at most two,
 *  each cut to a button's length. Anything else reads as none. */
export function pauseReplies(args: unknown): string[] {
	const replies = (args as { replies?: unknown } | null | undefined)?.replies;
	if (!Array.isArray(replies)) return [];
	return replies
		.filter((reply): reply is string => typeof reply === "string" && reply.trim().length > 0)
		.map((reply) => {
			const text = reply.trim();
			return text.length > PAUSE_REPLY_MAX_CHARS ? `${text.slice(0, PAUSE_REPLY_MAX_CHARS - 1)}…` : text;
		})
		.slice(0, PAUSE_MAX_REPLIES);
}

/** The pause still waiting on the learner: the transcript's last turn ended
 *  with a clean `pause` call and nothing has come in since (side questions,
 *  todo reminders and other neutral markers aside). Null otherwise. */
export function pendingPauseOf(messages: readonly LhMessage[]): SegmentPause | null {
	const results = new Map<string, boolean>();
	for (let index = messages.length - 1; index >= 0; index--) {
		const message = messages[index]!;
		if (message.role === "toolResult") {
			results.set(message.toolCallId, message.isError === true);
			continue;
		}
		if (message.role === "custom") {
			if (NEUTRAL_MARKERS.has(message.customType)) continue;
			return null;
		}
		if (message.role !== "assistant") return null;
		if (message.stopReason === "error" || message.stopReason === "aborted") return null;
		for (const block of message.content) {
			if (block.type !== "toolCall" || block.name !== PAUSE_TOOL) continue;
			if (results.get(block.id) !== false) continue;
			return { messageId: message.id, toolCallId: block.id, replies: pauseReplies(block.arguments) };
		}
		return null;
	}
	return null;
}

/** What 继续 would continue now. */
export interface ContinueOffer {
	/** The assistant message the turn ended on. */
	messageId: string;
	/** The teacher's quick replies; a fallback has none. */
	replies: string[];
	/** The turn ended without a pause (the fallback). */
	fallback: boolean;
}

/** 继续 under the transcript's last turn: the pause still waiting on the
 *  learner, in any session; otherwise, in a teaching or ask session (`kind`
 *  is the effective kind, an auto session's mode), the fallback under a turn
 *  that ended cleanly with no question or problem open. Null otherwise.
 *  The client draws it and the continue input is accepted by the same rule. */
export function continueOfferOf(messages: readonly LhMessage[], kind: EffectiveKind): ContinueOffer | null {
	const pause = pendingPauseOf(messages);
	if (pause) return { messageId: pause.messageId, replies: pause.replies, fallback: false };
	if (kind !== "teach" && kind !== "ask") return null;
	const ended = cleanTurnEndOf(messages);
	if (!ended || danglingQuestionOf(messages) || activeProblemOf(messages)) return null;
	return { messageId: ended, replies: [], fallback: true };
}

/** The assistant message the transcript's last turn ended on, when it ended
 *  cleanly and nothing has come in since (neutral markers aside): a plain
 *  stop, or a batch that delivered a final `send_to_user` (end_turn) with
 *  every call in it answered cleanly. Null for a turn still owing a step,
 *  one that failed, was stopped or was cut off at the length limit. */
function cleanTurnEndOf(messages: readonly LhMessage[]): string | null {
	const results = new Map<string, boolean>();
	for (let index = messages.length - 1; index >= 0; index--) {
		const message = messages[index]!;
		if (message.role === "toolResult") {
			results.set(message.toolCallId, message.isError === true);
			continue;
		}
		if (message.role === "custom") {
			if (NEUTRAL_MARKERS.has(message.customType)) continue;
			return null;
		}
		if (message.role !== "assistant") return null;
		if (message.stopReason === "stop") return message.id;
		if (message.stopReason !== "toolUse") return null;
		let delivered = false;
		for (const block of message.content) {
			if (block.type !== "toolCall") continue;
			// An open question keeps no saved result: the turn waits on it.
			if (results.get(block.id) !== false) return null;
			if (block.name === SEND_TO_USER_TOOL && (block.arguments as { end_turn?: unknown } | undefined)?.end_turn === true) delivered = true;
		}
		return delivered ? message.id : null;
	}
	return null;
}
