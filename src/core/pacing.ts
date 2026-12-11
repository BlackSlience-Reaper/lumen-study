/**
 * PACING (finals-week plan #13): how fast a session moves. "deep" is the
 * default — probe, build understanding, check it. "cram" is for the last
 * days before an exam: a short probe at most, the topic's exam frame
 * (high-frequency points, core results and formulas, the standard question
 * types and their methods, the usual traps), then straight into exam-style
 * questions on the usual sticking points.
 *
 * The choice is the session's own field (ChatRecord.pacing, absent = deep),
 * set when it starts and changeable later. Cram adds one block at the very
 * end of the system prompt, after memory and project instructions
 * (composeSessionContext), so a deep session's prompt is byte for byte what
 * it was; a change takes effect from the next turn and costs one fresh cache
 * write, like a model change. Teach, practice and auto sessions take it;
 * intake and ask have no pace to set.
 */

import type { ChatKind, ChatPacing } from "./contracts.ts";

export const CHAT_PACINGS: readonly ChatPacing[] = ["deep", "cram"];

export function isChatPacing(value: unknown): value is ChatPacing {
	return value === "deep" || value === "cram";
}

/** Kinds whose sessions take a pace. */
export function pacingApplies(kind: ChatKind | undefined): boolean {
	const effective = kind ?? "teach";
	return effective === "teach" || effective === "practice" || effective === "auto";
}

export const CRAM_PACING_TEXT = `## Pacing: exam cram

The learner chose exam-cram pacing: the exam is close, and they want the highest-yield review in the least time rather than a deep build-up. Where this differs from your usual pacing, this wins.

- Probing: one or two quick questions at most to find the gaps, then move on. Skip it when the request or the graph context already shows what they need.
- Teaching: lead with the topic's frame as exams test it — the points examined most often, the core results and formulas to know by heart, the standard question types with the method for each, and the common traps. Keep motivation and derivations short; give one only where a method cannot be applied without it.
- Checking: go straight to high-frequency, exam-style questions aimed at the usual sticking points, one question type at a time, and move on as soon as a type is secure.
- Keep every explanation compact (lists, worked steps, formulas) and say which points are most likely to be examined.
- When an explanation comes in parts, keep each part short: one method, formula or trap per part, and skip the steps a learner revising for the exam doesn't need.`;

/** The block a session's pace adds to its system prompt; none for deep
 *  pacing or a kind that takes none. */
export function pacingContextOf(record: { kind?: ChatKind; pacing?: ChatPacing }): string | undefined {
	return record.pacing === "cram" && pacingApplies(record.kind) ? CRAM_PACING_TEXT : undefined;
}
