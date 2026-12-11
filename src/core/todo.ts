import { Type, type Static } from "typebox";
import { Value } from "typebox/value";
import { bareMathProblems } from "./bare-math.ts";

/** The teacher's working list for a long stretch of work: the input of the
 *  `todo` tool. Every call carries the WHOLE list; the latest call is the
 *  list. Nothing else is stored — the panel above the composer reads the
 *  latest call from the transcript. */
export const TODO_STATUSES = ["pending", "in_progress", "completed"] as const;
export type TodoStatus = (typeof TODO_STATUSES)[number];

export const todoInputSchema = Type.Object({
	items: Type.Array(
		Type.Object({
			content: Type.String({ minLength: 1, description: "The step, as a short imperative phrase." }),
			status: Type.Union([Type.Literal("pending"), Type.Literal("in_progress"), Type.Literal("completed")], {
				description: "pending · in_progress · completed",
			}),
		}),
		{ minItems: 1, description: "The whole list, in order. It replaces the previous list." },
	),
});

export type TodoInput = Static<typeof todoInputSchema>;
export type TodoItem = TodoInput["items"][number];

/** The call input, or undefined when it is malformed (a streaming partial
 *  or a rejected call). */
export function parseTodoInput(input: unknown): TodoInput | undefined {
	if (typeof input !== "object" || input === null) return undefined;
	if (!Value.Check(todoInputSchema, input)) return undefined;
	return Value.Clean(todoInputSchema, structuredClone(input)) as TodoInput;
}

/** The structural problems the schema cannot express. */
function todoStructureProblems(input: TodoInput): string[] {
	const problems: string[] = [];
	if (input.items.some((item) => item.content.trim().length === 0)) problems.push("Every item needs non-empty content.");
	if (input.items.filter((item) => item.status === "in_progress").length > 1) problems.push("At most one item may be in_progress.");
	return problems;
}

/** What the todo tool refuses: the structural problems, and math outside
 *  $…$ (the panel renders items as Markdown with math, like the question cards). */
export function todoInputProblems(input: TodoInput): string[] {
	return [
		...todoStructureProblems(input),
		...bareMathProblems(Object.fromEntries(input.items.map((item, index) => [`items[${index}].content`, item.content]))),
	];
}

/** All items completed: the panel folds away. */
export function todoFinished(items: readonly TodoItem[]): boolean {
	return items.length > 0 && items.every((item) => item.status === "completed");
}

/** The latest valid todo list in a native transcript, or null. A call the
 *  tool refused (errored result) does not count; the newest accepted call
 *  is the list. */
export function latestTodo(messages: ReadonlyArray<unknown>): TodoItem[] | null {
	const failed = new Set<string>();
	for (const message of messages) {
		const m = message as { role?: string; toolCallId?: unknown; isError?: unknown };
		if (m.role === "toolResult" && m.isError === true && typeof m.toolCallId === "string") failed.add(m.toolCallId);
	}
	for (let i = messages.length - 1; i >= 0; i--) {
		const m = messages[i] as { role?: string; content?: unknown };
		if (m.role !== "assistant" || !Array.isArray(m.content)) continue;
		for (let j = m.content.length - 1; j >= 0; j--) {
			const block = m.content[j] as { type?: string; id?: unknown; name?: string; arguments?: unknown };
			if (block.type !== "toolCall" || block.name !== "todo") continue;
			if (typeof block.id === "string" && failed.has(block.id)) continue;
			const input = parseTodoInput(block.arguments);
			// Structure only: a call the tool refused is skipped by its error
			// result above, and lists written before the math check still show.
			if (input && todoStructureProblems(input).length === 0) return input.items;
		}
	}
	return null;
}

// ─── the reminder (owner, 2026-12-05) ────────────────────────────────────────
//
// Every teaching and practice session keeps a todo list from its first turn
// and updates it as it goes. When the agent forgets, the turn's first model
// call carries a reminder: a model-only marker (customType "todo-reminder",
// never rendered) injected through the same per-call lane as the side-
// question entries. At most one per learner input.

/** Learner inputs without a todo update before the reminder asks for one. */
export const TODO_STALE_INPUTS = 3;

const QUESTION_TOOL_NAMES = new Set(["quiz", "probe", "explain", "recall", "ask_user_question", "ask_profile_step"]);
const LEARNER_MARKERS = new Set(["practice-thinking", "plugin-problem-submission", "practice-next", "segment-continue", "mock-quiz"]);

type Msg = { role?: string; customType?: string; content?: unknown; toolName?: string; isError?: boolean; details?: unknown };

/** Something the learner sent: a message, an answered question, a practice submission. */
function isLearnerInput(message: Msg): boolean {
	if (message.role === "user") return true;
	if (message.role === "custom") return LEARNER_MARKERS.has(message.customType ?? "");
	return message.role === "toolResult" && QUESTION_TOOL_NAMES.has(message.toolName ?? "") && message.isError !== true && message.details != null
		&& (message.details as { dismissed?: boolean }).dismissed !== true;
}

function hasTodoCall(message: Msg): boolean {
	return message.role === "assistant" && Array.isArray(message.content)
		&& message.content.some((block) => (block as { type?: string; name?: string }).type === "toolCall" && (block as { name?: string }).name === "todo");
}

export type TodoReminderKind = "start" | "next" | "stale";

/** The reminder text the model reads (it is told the app wrote it). */
export function todoReminderText(kind: TodoReminderKind): string {
	const head = "[Reminder from the app, not from the learner — don't mention it to the learner.] ";
	switch (kind) {
		case "start": return head + "This session has no todo list yet. Call `todo` now with the steps you plan for this session (one in_progress), then keep it updated as each step finishes.";
		case "next": return head + "Every item on your todo list is completed. Call `todo` with the list for what comes next in this session.";
		case "stale": return head + `Your todo list has not been updated for the last ${TODO_STALE_INPUTS} learner inputs. Call \`todo\` with the whole list as it stands now.`;
	}
}

/**
 * Which reminder, if any, the next model call needs. Null when the agent
 * already called todo, or was already reminded, since the learner's latest
 * input; when there is no learner input yet; or when nothing is due:
 * - "start": no accepted list, and the agent has already answered once;
 * - "next": the latest list is all completed;
 * - "stale": TODO_STALE_INPUTS learner inputs since the latest todo call.
 */
export function todoReminderDue(messages: ReadonlyArray<unknown>): TodoReminderKind | null {
	const list = messages as ReadonlyArray<Msg>;
	let lastInput = -1;
	for (let i = list.length - 1; i >= 0; i--) if (isLearnerInput(list[i]!)) { lastInput = i; break; }
	if (lastInput === -1) return null;
	for (let i = lastInput + 1; i < list.length; i++) {
		const m = list[i]!;
		if (hasTodoCall(m) || (m.role === "custom" && m.customType === "todo-reminder")) return null;
	}
	const items = latestTodo(messages);
	if (!items) return list.slice(0, lastInput).some((m) => m.role === "assistant") ? "start" : null;
	if (todoFinished(items)) return "next";
	let lastCall = -1;
	for (let i = list.length - 1; i >= 0; i--) if (hasTodoCall(list[i]!)) { lastCall = i; break; }
	let inputs = 0;
	for (let i = lastCall + 1; i < list.length; i++) if (isLearnerInput(list[i]!)) inputs++;
	return inputs >= TODO_STALE_INPUTS ? "stale" : null;
}
