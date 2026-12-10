/**
 * The mock quiz's result card, as data (finals-week plan #13): read off the
 * set's answered questions, which carry the mock's facts
 * (QuestionAnswerData.mock). Pure, for the card and its tests.
 */

import { BLIND_SPOT_CONFIDENCE, type QuestionAnswerData } from "@/src/core";
import type { AnsweredSetMember } from "@/components/question-set";
import { answerVerdict } from "@/components/tool-run-groups";

export interface MockQuizResult {
	total: number;
	correct: number;
	/** Answered, but only the teacher can mark it (a free answer). */
	ungraded: number;
	unanswered: number;
	usedMs: number;
	minutes?: number;
	timedOut: boolean;
	/** Question numbers (1-based): wrong at a confidence of 70% or more. */
	confident: number[];
	/** Question numbers he flagged as unsure, and how many of those were right. */
	flagged: number[];
	flaggedRight: number;
	/** Plan topics of the wrong and unanswered questions, most often missed first. */
	weak: string[];
	/** The mistakes (wrong, didn't know, showed answer), by call id: what
	 *  "practice these mistakes" picks from the mistakes book. */
	mistakes: string[];
}

const MISSED = new Set(["incorrect", "didn't know", "showed answer", "dismissed"]);

/** The result, or null when the set was not a mock quiz. */
export function mockQuizResult(members: readonly AnsweredSetMember[], nodeTitle?: (id: string) => string | undefined): MockQuizResult | null {
	const answers = members.map((member) => member.part.output as QuestionAnswerData);
	const metas = answers.flatMap((answer) => answer?.mock ? [answer.mock] : []);
	if (metas.length === 0) return null;
	const started = Math.min(...metas.map((meta) => Date.parse(meta.startedAt)));
	const submitted = Math.max(...metas.map((meta) => Date.parse(meta.submittedAt)));
	const result: MockQuizResult = {
		total: members[0]?.position.total ?? members.length,
		correct: 0, ungraded: 0, unanswered: 0,
		usedMs: Math.max(0, submitted - started),
		...(metas.find((meta) => meta.minutes)?.minutes ? { minutes: metas.find((meta) => meta.minutes)!.minutes } : {}),
		timedOut: metas.some((meta) => meta.timedOut),
		confident: [], flagged: [], flaggedRight: 0, weak: [], mistakes: [],
	};
	const weak = new Map<string, number>();
	members.forEach((member, i) => {
		const answer = answers[i]!;
		const number = member.position.index;
		const verdict = answerVerdict(answer);
		if (verdict === "correct") result.correct++;
		else if (verdict === "dismissed") result.unanswered++;
		else if (verdict === null) result.ungraded++;
		if (verdict === "incorrect" || verdict === "didn't know" || verdict === "showed answer") {
			if (member.part.toolCallId) result.mistakes.push(member.part.toolCallId);
		}
		if (verdict === "incorrect" && typeof answer.confidence === "number" && answer.confidence >= BLIND_SPOT_CONFIDENCE) result.confident.push(number);
		if (answer.mock?.flagged) {
			result.flagged.push(number);
			if (verdict === "correct") result.flaggedRight++;
		}
		if (verdict && MISSED.has(verdict)) {
			const nodeId = (member.part.input as { nodeId?: unknown } | undefined)?.nodeId;
			const title = typeof nodeId === "string" ? nodeTitle?.(nodeId) : undefined;
			if (title) weak.set(title, (weak.get(title) ?? 0) + 1);
		}
	});
	// Most often missed first; ties keep the order they first came up in.
	result.weak = [...weak.entries()].sort((a, b) => b[1] - a[1]).map(([title]) => title).slice(0, 5);
	return result;
}
