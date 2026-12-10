/**
 * THE SESSION INDEX'S CONTENTS (finals-week plan #11): what a long session's
 * index drawer lists, read from the transcript the chat already holds. Pure,
 * so tests build it from plain messages.
 *
 * - Plan: the latest plan's nodes with their derived status (the same
 *   derivation as the plan panel). A node jumps to the first check that was
 *   asked about it; a node no check has reached yet has nowhere to go.
 * - Checks: every answered check (quiz, probe, recall, explain) in order,
 *   with its verdict and the learner's confidence. Skipped and paused
 *   questions are left out: they hold no answer.
 * - Side questions: the side threads that hold at least one question, each
 *   jumping to the passage it was opened on.
 *
 * Targets are found in the transcript by `data-outline-key` (a check's card,
 * or its line in a question set) and, when the check sits folded in a
 * collapsed turn group, by the group's `data-outline-group` list.
 */

import { BLIND_SPOT_CONFIDENCE, derivePlanStatuses, derivedNodeStatus, messageAnchorId, type LhViewMessage, type LhViewPart, type PlanNodeStatus, type QuestionAnswerData, type SideChatThread } from "@/src/core";
import { latestTree } from "@/components/plan-block";
import { answerVerdict, type Verdict } from "@/components/tool-run-groups";

/** Where an entry jumps: an element marked with `key`, else the message. */
export interface OutlineTarget {
	/** `data-outline-key` of the element (empty: the message itself). */
	key: string;
	/** The view message holding it (`data-outline-message`). */
	messageId: string;
	/** An element id to fall back on (a passage's `#message-…` anchor). */
	anchorId?: string;
}

export interface OutlinePlanEntry {
	id: string;
	title: string;
	status: PlanNodeStatus;
	target: OutlineTarget | null;
}

export interface OutlineQuestionEntry {
	key: string;
	/** 1-based, in transcript order. */
	number: number;
	text: string;
	verdict: Verdict | null;
	confidence?: number;
	mistake: boolean;
	/** Wrong while at least BLIND_SPOT_CONFIDENCE sure. */
	blindSpot: boolean;
	target: OutlineTarget;
}

export interface OutlineSideEntry {
	threadId: string;
	/** The segment the thread belongs to (its side button's id). */
	segmentId: string;
	question: string;
	questions: number;
	target: OutlineTarget;
}

export interface SessionOutline {
	plan: OutlinePlanEntry[];
	questions: OutlineQuestionEntry[];
	sides: OutlineSideEntry[];
}

const CHECK_TOOLS = new Set(["tool-quiz", "tool-probe", "tool-recall", "tool-explain"]);
/** Teach checks name the plan node they are about. */
const TAGGING_TOOLS = new Set(["tool-quiz", "tool-explain"]);
const MISTAKES: ReadonlySet<Verdict> = new Set<Verdict>(["incorrect", "didn't know", "showed answer"]);

/** The key a check's card carries, the same on every side. */
export function outlineKeyOfPart(part: Pick<LhViewPart, "type" | "toolCallId" | "sourceMessageId" | "pluginQuestion">): string | undefined {
	if (part.pluginQuestion || !CHECK_TOOLS.has(part.type) || !part.toolCallId) return undefined;
	return `q:${part.sourceMessageId ?? ""}:${part.toolCallId}`;
}

/** The keys of the checks among `parts` (a turn group's rows), space-separated. */
export function outlineKeysOf(parts: readonly LhViewPart[]): string | undefined {
	const keys = parts.flatMap((part) => outlineKeyOfPart(part) ?? []);
	return keys.length ? keys.join(" ") : undefined;
}

export function sessionOutline(messages: readonly LhViewMessage[], threads: readonly SideChatThread[] = []): SessionOutline {
	const questions: OutlineQuestionEntry[] = [];
	const firstAbout = new Map<string, OutlineTarget>();
	for (const message of messages) {
		if (message.role !== "assistant") continue;
		for (const part of message.parts) {
			const key = outlineKeyOfPart(part);
			if (!key) continue;
			const target: OutlineTarget = { key, messageId: message.id };
			const nodeId = TAGGING_TOOLS.has(part.type) ? (part.input as { nodeId?: unknown } | undefined)?.nodeId : undefined;
			if (typeof nodeId === "string" && !firstAbout.has(nodeId)) firstAbout.set(nodeId, target);
			if (part.state !== "output-available") continue;
			const answer = part.output as QuestionAnswerData | undefined;
			if (!answer || answer.dismissed || answer.aside) continue;
			const verdict = answerVerdict(answer);
			const mistake = verdict !== null && MISTAKES.has(verdict);
			const confidence = typeof answer.confidence === "number" && !answer.dontKnow ? answer.confidence : undefined;
			questions.push({
				key, number: questions.length + 1, text: answer.questionText ?? "", verdict, confidence, mistake,
				blindSpot: verdict === "incorrect" && confidence !== undefined && confidence >= BLIND_SPOT_CONFIDENCE,
				target,
			});
		}
	}
	const tree = latestTree(messages);
	const statuses = tree ? derivePlanStatuses(tree, messages as Parameters<typeof derivePlanStatuses>[1]) : null;
	const plan = tree && statuses ? tree.nodes.map((node) => ({
		id: node.id, title: node.title, status: derivedNodeStatus(statuses, node.id), target: firstAbout.get(node.id) ?? null,
	})) : [];
	const sides = threads.flatMap((thread) => {
		const asked = thread.messages.filter((m) => m.role === "user");
		if (!asked.length) return [];
		const holder = messages.find((message) => message.parts.some((part) => part.sourceMessageId === thread.anchor.messageId)) ?? messages.find((message) => message.id === thread.anchor.messageId);
		return [{
			threadId: thread.id, segmentId: thread.anchor.messageId, question: asked[0]!.text, questions: asked.length,
			target: { key: "", messageId: holder?.id ?? thread.anchor.messageId, anchorId: messageAnchorId(thread.anchor.messageId) },
		}];
	});
	return { plan, questions, sides };
}
