/**
 * A session's resting state, derived from its record: what the sidebar's
 * status dot and meta line show (store/chats.ts listChats) and what the
 * desktop app's taskbar highlight and system notification report when a turn
 * settles while the window is in the background (server/desktop-attention.ts).
 */

import type { ChatRecord } from "./contracts.ts";
import { activeProblemOf, danglingQuestionOf, pendingPluginQuestionOf } from "./native-messages.ts";
import { failedResponseAtEnd } from "./input-events.ts";
import { phaseAt3Lh, planAwaitsApproval } from "./phases.ts";
import { effectiveKindOf } from "./auto-mode.ts";
import { projectView } from "./view.ts";

export interface ChatStatus {
	phase: ReturnType<typeof phaseAt3Lh>;
	pendingQuestion: boolean;
	pendingProblem: boolean;
	pendingPlan: boolean;
	pendingPluginQuestion: boolean;
	failed: boolean;
}

export function chatStatusOf(record: Pick<ChatRecord, "kind" | "messages" | "tree">): ChatStatus {
	const { messages } = record;
	const phase = phaseAt3Lh(messages);
	return {
		phase,
		// The native dangling-call scan.
		pendingQuestion: danglingQuestionOf(messages) !== null,
		// Practice: a posed problem with no conclude (the sidebar's "Problem
		// waiting"); false on teaching sessions, which have no problem tool.
		pendingProblem: activeProblemOf(messages) !== null,
		// The plan gate is the chat view's own (planAwaitsApproval over the
		// projected view), so the dot and the plan card agree; the projection
		// runs only in the short plan phase.
		pendingPlan: effectiveKindOf(record) === "teach" && phase === "plan" && (record.tree?.nodes.length ?? 0) > 0
			&& planAwaitsApproval(projectView(messages), phase, true),
		pendingPluginQuestion: pendingPluginQuestionOf(messages) !== undefined,
		failed: failedResponseAtEnd(messages) !== undefined,
	};
}

/** What a settled turn left the learner, for the desktop attention signals.
 * One kind per turn, by precedence (owner, 2026-12-06): a failure, then a
 * question (tutor or plugin), a practice problem, a plan to approve, and
 * otherwise a finished reply. */
export type AttentionKind = "error" | "question" | "problem" | "plan" | "reply";

export function attentionKindOf(status: ChatStatus, turnFailed = false): AttentionKind {
	if (status.failed || turnFailed) return "error";
	if (status.pendingQuestion || status.pendingPluginQuestion) return "question";
	if (status.pendingProblem) return "problem";
	if (status.pendingPlan) return "plan";
	return "reply";
}
