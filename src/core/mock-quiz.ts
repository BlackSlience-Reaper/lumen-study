/**
 * THE MOCK QUIZ (finals-week plan #13): the learner asks for a run of 5–10
 * exam-style questions, optionally against a countdown. The request is a
 * learner marker ("mock-quiz", like the practice go-ahead): its content
 * tells the teacher to pose ONE question set of exactly that size, and the
 * dock recognizes the set that answers it (mockQuizFor) and runs it as a
 * mock — no hints or helper, a clock, questions he can flag as doubtful,
 * and one "hand in" that submits everything (unanswered questions as
 * skips). Each answer then carries the mock's facts (MockQuizAnswerMeta),
 * which the transcript's set card reads to draw the result card. Grading
 * is the set's own: options are checked against the key, numeric answers
 * by the helper at submit, everything else by the teacher's reply.
 */

import type { LhMarkerMessage, LhMessage } from "./native-messages.ts";
import { nativeInputCause, newMessageId } from "./native-messages.ts";
import type { ChatKind } from "./contracts.ts";

export const MOCK_QUIZ_MIN_COUNT = 5;
export const MOCK_QUIZ_MAX_COUNT = 10;
/** The countdowns the launcher offers, in minutes; 0 means untimed. */
export const MOCK_QUIZ_MINUTES = [0, 10, 15, 20, 30] as const;
const MAX_MINUTES = 180;

/** What the learner asked for: the marker's details. */
export interface MockQuizRequest {
	count: number;
	/** The countdown in minutes; absent: untimed. */
	minutes?: number;
}

/** The request an open set answers, with the request marker's id: the
 *  run's identity while the set's questions are handed in one by one. */
export interface MockQuizOpen extends MockQuizRequest {
	requestId: string;
}

/** The mock's facts on each of its answers (QuestionAnswerData.mock). */
export interface MockQuizAnswerMeta {
	/** When the set first showed (ISO). */
	startedAt: string;
	/** When it was handed in (ISO). */
	submittedAt: string;
	minutes?: number;
	/** Handed in by the countdown, not by him. */
	timedOut?: boolean;
	/** He flagged this question as doubtful. */
	flagged?: boolean;
}

/** Kinds whose sessions can run a mock: those whose teacher poses
 *  questions (teaching, and auto through its teaching modes). */
export function mockQuizApplies(kind: ChatKind | undefined): boolean {
	return kind === undefined || kind === "teach" || kind === "auto";
}

/** A well-formed request, or null. */
export function readMockQuizRequest(value: unknown): MockQuizRequest | null {
	if (!value || typeof value !== "object") return null;
	const { count, minutes } = value as { count?: unknown; minutes?: unknown };
	if (typeof count !== "number" || !Number.isInteger(count) || count < MOCK_QUIZ_MIN_COUNT || count > MOCK_QUIZ_MAX_COUNT) return null;
	if (minutes !== undefined && minutes !== 0 && (typeof minutes !== "number" || !Number.isInteger(minutes) || minutes < 1 || minutes > MAX_MINUTES)) return null;
	return { count, ...(typeof minutes === "number" && minutes > 0 ? { minutes } : {}) };
}

/** The answer's mock facts when well-formed; anything else is dropped
 *  (the client claims them; they only ever drive the result card). */
export function readMockQuizAnswerMeta(value: unknown): MockQuizAnswerMeta | undefined {
	if (!value || typeof value !== "object") return undefined;
	const v = value as Record<string, unknown>;
	const iso = (x: unknown) => typeof x === "string" && x.length <= 40 && !Number.isNaN(Date.parse(x));
	if (!iso(v.startedAt) || !iso(v.submittedAt)) return undefined;
	const minutes = typeof v.minutes === "number" && Number.isInteger(v.minutes) && v.minutes >= 1 && v.minutes <= MAX_MINUTES ? v.minutes : undefined;
	return {
		startedAt: v.startedAt as string,
		submittedAt: v.submittedAt as string,
		...(minutes ? { minutes } : {}),
		...(v.timedOut === true ? { timedOut: true } : {}),
		...(v.flagged === true ? { flagged: true } : {}),
	};
}

/** The marker's model-facing text: the teacher's instructions for this one set. */
export function mockQuizRequestText(request: MockQuizRequest): string {
	const limit = request.minutes ? `, with a ${request.minutes}-minute time limit` : ", untimed";
	return `[MOCK QUIZ] The learner asked for a mock quiz: ${request.count} questions${limit}. Pose it now as ONE question set of exactly ${request.count} question calls in this one message (this overrides the usual set size). Make it exam-style: cover the points this session's material examines most often, and their usual traps, evenly across the set, with mixed difficulty. Prefer multiple-choice questions and numeric questions, which are graded automatically; no challenge questions. Write at most one short line before the set — no teaching, hints or worked steps, since the answers are hidden until he hands the whole set in. If your current mode has no question tools, switch to one that does first. When the results arrive, reply once to the whole quiz: the score, the pattern behind the mistakes (above all confident mistakes and questions he flagged as unsure), and what to review next.`;
}

/** The learner's request (the mock-quiz input): a displayed learner
 *  marker the transcript draws as one centered line off its details. */
export function newMockQuizMessage(request: MockQuizRequest): LhMarkerMessage {
	return {
		id: newMessageId(),
		role: "custom",
		customType: "mock-quiz",
		content: mockQuizRequestText(request),
		display: true,
		details: { count: request.count, ...(request.minutes ? { minutes: request.minutes } : {}) },
		timestamp: Date.now(),
	};
}

/** The mock request the question set posed in `posingMessageId` answers:
 *  the learner's input that started the posing turn, when it is a mock
 *  request. Null for any other set. */
export function mockQuizFor(messages: readonly LhMessage[], posingMessageId: string): MockQuizOpen | null {
	const at = messages.findIndex((message) => message.id === posingMessageId);
	for (let i = at - 1; i >= 0; i--) {
		const message = messages[i]!;
		if (message.role === "custom" && message.customType === "mock-quiz") {
			const request = readMockQuizRequest(message.details);
			return request ? { ...request, requestId: message.id } : null;
		}
		if (nativeInputCause(message as never, messages.slice(0, i) as never) === "learner") return null;
	}
	return null;
}

/** "mm:ss" (or "h:mm:ss") of a duration, never negative. */
export function formatClock(ms: number): string {
	const total = Math.max(0, Math.floor(ms / 1000));
	const h = Math.floor(total / 3600);
	const m = Math.floor((total % 3600) / 60);
	const s = total % 60;
	const pad = (n: number) => String(n).padStart(2, "0");
	return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}
