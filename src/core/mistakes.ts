/**
 * THE MISTAKES BOOK (finals-week plan #6, 2026-12-11): every question the
 * learner got wrong, didn't know, or only passed after several hints, read
 * back out of the transcripts — nothing new is recorded while he studies.
 * A wrong answer he was at least BLIND_SPOT_CONFIDENCE sure of is a blind
 * spot and is pinned to the top. Pure: the server reads the sessions and
 * the graph, the client filters.
 */
import type { AssistantMessage, ToolCall, ToolResultMessage, UserMessage } from "@earendil-works/pi-ai";
import type { LhMessage } from "./native-messages.ts";
import type { QuestionAnswerData } from "./question-core.ts";
import { QUESTION_TOOLS, toolQuestionKind } from "./pending.ts";
import { answeredOptionLetters, answerForPresentation } from "./answer-presentation.ts";
import { parseExplainInput } from "./tool-parts.ts";

/** A wrong answer at or above this stated confidence is a blind spot. */
export const BLIND_SPOT_CONFIDENCE = 70;
/** A right answer after this many hints still counts as a mistake. */
export const HINTED_PASS_MIN_HINTS = 2;
/** Practice: a solve that needed this rung of the hint ladder or higher. */
const HINTED_PRACTICE_RUNGS = new Set(["R2", "R3", "R4", "R5"]);

export type MistakeKind = "blind-spot" | "wrong" | "dont-know" | "hinted";

export interface MistakeOption {
	letter?: string;
	label: string;
	chosen: boolean;
	correct: boolean;
}

/** One mistake as the transcript holds it. */
export interface MistakeSource {
	/** `${chatId}:${toolCallId}` — stable across reads. */
	id: string;
	chatId: string;
	toolCallId: string;
	/** quiz, probe, explain, recall — or problem for practice. */
	tool: string;
	/** The assistant message that asked: the jump target. */
	messageId: string;
	kind: MistakeKind;
	question: string;
	options?: MistakeOption[];
	/** A typed answer, or the learner's work on a practice problem. */
	myAnswer?: string;
	dontKnow: boolean;
	thinking?: string;
	/** The committed answer or model solution (options carry the key instead). */
	correctAnswer?: string;
	explanation?: string;
	confidence?: number;
	hints: number;
	answeredAt: string;
	/** Teacher messages leading up to the question (graph provenance anchors). */
	passageIds: string[];
	/** Practice: the propositions the problem targeted. */
	targetIds: string[];
}

/** A graded answer of any outcome — a clean pass too — the evidence the
 *  graph's mastery colors read (core/mastery.ts). */
export interface GradedSource extends Omit<MistakeSource, "kind"> {
	kind: MistakeKind | "pass";
}

export interface MistakeNode { id: string; name: string; statement: string }

/** One mistake as the mistakes book shows it. */
export interface Mistake extends Omit<MistakeSource, "passageIds" | "targetIds"> {
	sessionTitle: string;
	/** The session's folder in the source tree; null at the top level. */
	folderId: string | null;
	nodes: MistakeNode[];
	/** When he marked it conquered. */
	masteredAt?: string;
}

export interface MistakeFolder { id: string; name: string; parentId: string | null }

export interface MistakesView {
	projectId: string;
	mistakes: Mistake[];
	folders: MistakeFolder[];
}

const isQuestionTool = (name: string): boolean => (QUESTION_TOOLS as readonly string[]).includes(name);

function textOf(message: UserMessage): string {
	if (typeof message.content === "string") return message.content;
	return message.content.filter((c) => c.type === "text").map((c) => (c as { text: string }).text).join("\n");
}

const clip = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** The teacher's messages since the learner last spoke or answered, up to
 *  and including the asking message — where the question's ideas came from. */
function passagesBefore(messages: readonly LhMessage[], index: number): string[] {
	const ids: string[] = [];
	for (let i = index; i >= 0 && ids.length < 6; i--) {
		const message = messages[i]!;
		if (message.role === "user") break;
		if (message.role === "toolResult" && isQuestionTool(message.toolName) && i !== index) break;
		if (message.role === "assistant") ids.push(message.id);
	}
	return ids;
}

function hintCount(answer: QuestionAnswerData): number {
	return (answer.assist?.attempts ?? []).filter((attempt) => attempt.hint).length + (answer.hints?.length ?? 0);
}

/** How a graded question counts: a mistake kind, "pass", or null when it
 *  was not graded (skipped, paused, an ask, an ungraded typed answer). */
export function classifyAnswer(answer: QuestionAnswerData): MistakeKind | "pass" | null {
	if (answer.dismissed || answer.aside) return null;
	const kind = answer.kind ?? "quiz";
	if (kind === "ask") return null;
	if (answer.dontKnow || answer.assist?.gaveUp) return "dont-know";
	if (answer.correct === false) return typeof answer.confidence === "number" && answer.confidence >= BLIND_SPOT_CONFIDENCE ? "blind-spot" : "wrong";
	if (answer.correct === true) return hintCount(answer) >= HINTED_PASS_MIN_HINTS ? "hinted" : "pass";
	return null;
}

function questionGraded(chatId: string, call: ToolCall, messageId: string, result: ToolResultMessage, passageIds: string[]): GradedSource | null {
	const saved = result.details as QuestionAnswerData | undefined;
	if (!saved || typeof saved !== "object" || typeof saved.questionText !== "string") return null;
	const answer = { ...saved, kind: saved.kind ?? toolQuestionKind(call.name) };
	const kind = classifyAnswer(answer);
	if (!kind) return null;
	const shown = answerForPresentation(answer, call.arguments);
	const letters = answeredOptionLetters(answer, call.arguments);
	const chosen = new Set((shown.answers ?? []).map((a) => a.index));
	const correct = new Set(shown.correctIndices ?? []);
	const options = shown.options?.length
		? shown.options.map((o) => ({ ...(letters.get(o.index) ? { letter: letters.get(o.index) } : {}), label: o.label, chosen: chosen.has(o.index), correct: shown.kind === "quiz" && correct.has(o.index) }))
		: undefined;
	const finalAnswer = shown.kind === "explain" && shown.format === "numeric"
		? (parseExplainInput(call.arguments) as { finalAnswer?: string } | undefined)?.finalAnswer?.trim()
		: undefined;
	const typed = [shown.text, shown.other].filter((t): t is string => typeof t === "string" && t.trim().length > 0).join("\n");
	const thinking = (shown.thinking ?? shown.note)?.trim();
	return {
		id: `${chatId}:${call.id}`,
		chatId,
		toolCallId: call.id,
		tool: call.name,
		messageId,
		kind,
		question: shown.questionText,
		...(options ? { options } : {}),
		...(typed ? { myAnswer: typed } : {}),
		dontKnow: shown.dontKnow === true,
		...(thinking ? { thinking } : {}),
		...(finalAnswer || shown.committed ? { correctAnswer: finalAnswer || shown.committed } : {}),
		...(shown.explanation ? { explanation: shown.explanation } : finalAnswer && shown.committed ? { explanation: shown.committed } : {}),
		...(typeof shown.confidence === "number" && !shown.dontKnow ? { confidence: shown.confidence } : {}),
		hints: hintCount(shown),
		answeredAt: shown.answeredAt ?? new Date(result.timestamp).toISOString(),
		passageIds,
		targetIds: [],
	};
}

interface OpenProblem { call: ToolCall; messageId: string; index: number }

/** A practice-dock submission's text when it answers this problem, else "". */
function submittedThinking(message: LhMessage, problemCallId: string): string {
	if (message.role !== "custom" || message.customType !== "practice-thinking") return "";
	const details = message.details as { problemCallId?: unknown; text?: unknown } | null | undefined;
	return details?.problemCallId === problemCallId && typeof details.text === "string" ? details.text : "";
}

interface ProblemInput { statement?: unknown; target?: unknown; modelSolution?: unknown }
interface ConcludeInput { outcome?: unknown; verdict?: unknown; rung?: unknown }

function practiceKind(outcome: unknown, rung: unknown): MistakeKind | "pass" | null {
	if (outcome === "surrendered") return "dont-know";
	if (outcome === "movedOn") return "wrong";
	if (outcome === "solvedWithHints") return typeof rung === "string" && HINTED_PRACTICE_RUNGS.has(rung) ? "hinted" : "pass";
	if (outcome === "solved") return "pass";
	return null;
}

function problemGraded(chatId: string, messages: readonly LhMessage[], open: OpenProblem, conclude: ToolCall, at: number): GradedSource | null {
	const pose = open.call.arguments as ProblemInput;
	const end = conclude.arguments as ConcludeInput;
	const kind = practiceKind(end.outcome, end.rung);
	if (!kind || typeof pose.statement !== "string") return null;
	// The work: what the practice dock submitted for this problem (its
	// practice-thinking markers, raw text without the model-facing label)
	// and anything typed in the composer meanwhile.
	const work = messages.slice(open.index + 1)
		.map((m) => (m.role === "user" ? textOf(m) : submittedThinking(m, open.call.id)).trim())
		.filter(Boolean);
	const myAnswer = clip(work.join("\n\n"), 4000);
	return {
		id: `${chatId}:${open.call.id}`,
		chatId,
		toolCallId: open.call.id,
		tool: "problem",
		messageId: open.messageId,
		kind,
		question: pose.statement,
		...(myAnswer ? { myAnswer } : {}),
		dontKnow: kind === "dont-know",
		...(typeof pose.modelSolution === "string" && pose.modelSolution.trim() ? { correctAnswer: pose.modelSolution } : {}),
		...(typeof end.verdict === "string" && end.verdict.trim() ? { explanation: end.verdict } : {}),
		hints: typeof end.rung === "string" ? Number(end.rung.slice(1)) : 0,
		answeredAt: new Date(at).toISOString(),
		passageIds: [],
		targetIds: Array.isArray(pose.target) ? pose.target.filter((t): t is string => typeof t === "string") : [],
	};
}

/** Every mistake in one session's transcript, in transcript order. */
export function collectMistakes(chatId: string, messages: readonly LhMessage[]): MistakeSource[] {
	return collectGraded(chatId, messages).filter(isMistake);
}

export const isMistake = (item: GradedSource): item is MistakeSource => item.kind !== "pass";

/** Every graded answer and concluded problem in one session's transcript —
 *  mistakes and clean passes — in transcript order. */
export function collectGraded(chatId: string, messages: readonly LhMessage[]): GradedSource[] {
	const asked = new Map<string, { call: ToolCall; messageId: string; passageIds: string[] }>();
	const found: GradedSource[] = [];
	let problem: OpenProblem | null = null;
	messages.forEach((message, index) => {
		if (message.role === "assistant") {
			for (const block of (message as AssistantMessage).content) {
				if (block.type !== "toolCall") continue;
				if (isQuestionTool(block.name) && toolQuestionKind(block.name) !== "ask") {
					asked.set(block.id, { call: block, messageId: message.id, passageIds: passagesBefore(messages, index) });
				} else if (block.name === "problem") {
					problem = { call: block, messageId: message.id, index };
				} else if (block.name === "conclude" && problem) {
					const mistake = problemGraded(chatId, messages.slice(0, index), problem, block, message.timestamp);
					if (mistake) found.push(mistake);
					problem = null;
				}
			}
		} else if (message.role === "toolResult") {
			const question = asked.get(message.toolCallId);
			if (!question) return;
			asked.delete(message.toolCallId);
			const mistake = questionGraded(chatId, question.call, question.messageId, message, question.passageIds);
			if (mistake) found.push(mistake);
		}
	});
	return found;
}

// ─── the book's order and filters (client) ─────────────────────────────────

/** Blind spots first, then the newest. */
export function sortMistakes(list: readonly Mistake[]): Mistake[] {
	return [...list].sort((a, b) =>
		Number(b.kind === "blind-spot") - Number(a.kind === "blind-spot") || b.answeredAt.localeCompare(a.answeredAt));
}

export type MistakeFilterKind = "all" | MistakeKind | "mastered";
export type MistakeRange = "all" | "7d" | "30d";

export interface MistakeFilter {
	kind: MistakeFilterKind;
	/** A folder and everything under it; null = every folder. */
	folderId: string | null;
	range: MistakeRange;
}

export const DEFAULT_MISTAKE_FILTER: MistakeFilter = { kind: "all", folderId: null, range: "all" };

const RANGE_DAYS: Record<Exclude<MistakeRange, "all">, number> = { "7d": 7, "30d": 30 };

/** The folder and its descendants. */
export function folderSubtree(folders: readonly MistakeFolder[], root: string): Set<string> {
	const inside = new Set([root]);
	for (let grew = true; grew;) {
		grew = false;
		for (const folder of folders) {
			if (folder.parentId && inside.has(folder.parentId) && !inside.has(folder.id)) { inside.add(folder.id); grew = true; }
		}
	}
	return inside;
}

/** "all" leaves out what he has conquered; "mastered" shows only that. */
export function filterMistakes(list: readonly Mistake[], filter: MistakeFilter, folders: readonly MistakeFolder[], now = Date.now()): Mistake[] {
	const subtree = filter.folderId ? folderSubtree(folders, filter.folderId) : null;
	const since = filter.range === "all" ? -Infinity : now - RANGE_DAYS[filter.range] * 86_400_000;
	return sortMistakes(list.filter((m) =>
		(filter.kind === "mastered" ? Boolean(m.masteredAt) : !m.masteredAt && (filter.kind === "all" || m.kind === filter.kind))
		&& (!subtree || (m.folderId !== null && subtree.has(m.folderId)))
		&& Date.parse(m.answeredAt) >= since));
}

/** Open mistakes by kind, for the filter chips (and the exam dashboard). */
export function mistakeCounts(list: readonly Mistake[]): Record<MistakeFilterKind, number> {
	const counts: Record<MistakeFilterKind, number> = { all: 0, "blind-spot": 0, wrong: 0, "dont-know": 0, hinted: 0, mastered: 0 };
	for (const m of list) {
		if (m.masteredAt) { counts.mastered++; continue; }
		counts.all++;
		counts[m.kind]++;
	}
	return counts;
}
