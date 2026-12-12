/**
 * Groups in the teacher's turn (owner, 2026-12-05): a run of the turn's
 * working rows — tool calls, Agent's thinking, Retrying… lines, the plan,
 * the probe assessment, answered questions, subagent dispatches and
 * settled teaching-assistant checks — folds into ONE collapsed summary
 * row, the way Claude's desktop app shows "Clicked, typed, pressed key +2
 * in 5 steps", split into one sub-group per agent step. Prose and anything still
 * waiting on the learner stay outside and break the run.
 *
 * Pure: chat.tsx renders the rows, tool-run-group.tsx draws the group.
 */

import { QUESTION_TOOLS } from "@/src/core";
import { hasToolRowWords } from "@/components/tool-row-words";
import { thinkingPreview } from "@/components/thinking-preview";
import { toolRunStrings, type Tense } from "@/components/i18n/tool-runs";
import type { AppLanguage, LhViewPart } from "@/src/core";

/** Built-in tools whose transcript row is the plain one-line tool card. */
export const QUIET_TOOLS: ReadonlySet<string> = new Set([
	"read", "ls", "find", "grep", "list_sessions", "list_propositions", "memory_read",
	"list_chats", "read_chat", "web_search", "web_fetch", "calculate", "set_session_title", "plan_cancel", "batch",
	"load_probe", "load_teach", "load_practice", "load_ask", "load_skill",
]);

/** Built-in background dispatches and the name their card shows. */
const DISPATCH_LABELS: Readonly<Record<string, string>> = { research: "research", pdf: "PDF reader" };

/** Member roles fold into a group; glue rides inside one (an empty text
 *  part, a plain step boundary); break ends it. "asking": a question being
 *  written or waiting in the dock (owner, 2026-12-05: it stays in the group). */
export type RunRole = "tool" | "thinking" | "retry" | "plan" | "assessment" | "question" | "asking" | "dispatch" | "check" | "glue" | "break";

/** The bit of a teaching-assistant check the grouping reads. */
export interface RunCheck {
	findings: ReadonlyArray<{ status: string }>;
}

export interface RunContext {
	/** Tool names with a built-in or reserved presentation. */
	reserved: ReadonlySet<string>;
	/** Plugin tool names with their own renderer. */
	customRenderers: ReadonlySet<string>;
	/** A plugin call shown as the dispatch card. */
	dispatched: (part: LhViewPart) => boolean;
	/** The step boundary at this index shows the side-question entry or the teach divider. */
	stepCarries: (index: number) => boolean;
	/** The step boundary at this index carries only the side-question entry
	 *  (no teach divider): it may fold away between two groups. */
	sideOnly?: (index: number) => boolean;
	/** The teaching-assistant checks placed at this boundary (index = parts.length: the turn's end). */
	checksAt: (index: number) => readonly RunCheck[] | undefined;
	/** A question call shown as the malformed-question retry card. */
	malformed: (part: LhViewPart) => boolean;
	/** A later message holds an answered question: every answer here may fold. */
	laterQuestion: boolean;
	/** This message is the turn still streaming (its last part may be the
	 *  group's live tail: a question or a card tool still being written). */
	live?: boolean;
}

/** A finding nobody has to act on any more. */
const SETTLED: ReadonlySet<string> = new Set(["fixed", "corrected", "next-turn"]);
const settled = (checks: readonly RunCheck[]) => checks.every((check) => check.findings.every((finding) => SETTLED.has(finding.status)));

/** chat.tsx's own rule: a tool call that errored back to the agent shows
 *  as a Retrying… line; an abort stays silent. */
export function isRetryPart(part: LhViewPart): boolean {
	return part.state === "output-error" && part.type.startsWith("tool-") && part.errorText !== "Operation aborted";
}

function boundaryRole(index: number, ctx: RunContext): RunRole {
	const checks = ctx.checksAt(index);
	if (!checks?.length) return "glue";
	return settled(checks) ? "check" : "break";
}

export function runRole(part: LhViewPart, index: number, ctx: RunContext): RunRole {
	if (part.pluginProblem || part.pluginQuestion) return "break";
	if (isRetryPart(part)) return "retry";
	switch (part.type) {
		case "reasoning":
			// A recap is prose the learner already has: it renders nothing.
			return part.recap === true ? "glue" : "thinking";
		case "step-start":
			return ctx.stepCarries(index) ? "break" : boundaryRole(index, ctx);
		case "text":
			return part.text?.trim() ? "break" : "glue";
		case "data-plan-block":
			return "plan";
	}
	if (!part.type.startsWith("tool-")) return "glue";
	const tool = part.type.slice("tool-".length);
	// The working list renders above the composer, not here: it never breaks a run.
	if (tool === "todo") return "glue";
	// A pause draws its buttons under the transcript's last part, never a row.
	if (tool === "pause") return "glue";
	if (QUIET_TOOLS.has(tool)) return "tool";
	if (tool === "plan_init") return "plan";
	if (tool === "probe_done") return "assessment";
	if (tool in DISPATCH_LABELS) return "dispatch";
	if ((QUESTION_TOOLS as readonly string[]).includes(tool)) {
		if (ctx.malformed(part)) return "break";
		// Unanswered questions live in the dock and render nothing here,
		// but stay in the group (owner, 2026-12-05) until answered.
		return part.state === "output-available" ? "question" : "asking";
	}
	if (ctx.reserved.has(tool)) return "break";
	// A plugin tool: its background or dispatch card, or the plain fallback row.
	if (part.background || ctx.dispatched(part)) return "dispatch";
	if (ctx.customRenderers.has(tool)) return "break";
	return "tool";
}

/** Any question call: a built-in question tool (in any state, a failed
 *  attempt included) or a plugin question. */
export function isQuestionPart(part: LhViewPart): boolean {
	return !!part.pluginQuestion || (part.type.startsWith("tool-") && (QUESTION_TOOLS as readonly string[]).includes(part.type.slice("tool-".length)));
}

/** An answered question: its graded record is what the learner looks at. */
const isAnsweredQuestion = (part: LhViewPart) => isQuestionPart(part) && part.state === "output-available";

/** Per message: whether a later teacher message holds an answered question. */
export function laterQuestionFlags(messages: ReadonlyArray<{ role: string; parts: readonly LhViewPart[] }>): boolean[] {
	const flags: boolean[] = new Array(messages.length).fill(false);
	let later = false;
	for (let i = messages.length - 1; i >= 0; i--) {
		flags[i] = later;
		const message = messages[i]!;
		if (message.role === "assistant" && message.parts.some(isAnsweredQuestion)) later = true;
	}
	return flags;
}

/** The roles of a message's parts plus its end (index parts.length), where
 *  the checks on the turn's last step sit. The question the learner answered
 *  last stays outside the groups, so its result stays in view, until the
 *  next question is answered (owner, 2026-12-05: "刚回答完的题目不要立刻收进去，
 *  我还要看结果呢"); every earlier answer folds. A question posed in a set
 *  stays out with the whole set's answers (owner, 2026-12-08). */
export function runRoles(parts: readonly LhViewPart[], ctx: RunContext): RunRole[] {
	const roles = [...parts.map((part, index) => runRole(part, index, ctx)), boundaryRole(parts.length, ctx)];
	const newest = ctx.laterQuestion ? -1 : roles.lastIndexOf("question");
	if (newest !== -1) {
		const posedIn = parts[newest]!.sourceMessageId;
		roles.forEach((role, index) => {
			if (index === newest || (posedIn && role === "question" && parts[index]?.sourceMessageId === posedIn)) roles[index] = "break";
		});
	}
	// The live tail (owner, 2026-12-05): a card tool still being written
	// rides in the group so its header can say "Drawing"; once the card has
	// something to show, it leaves as before.
	const last = parts.length - 1;
	const tail = parts[last];
	if (ctx.live && tail && isWrittenCard(tail)) roles[last] = "tool";
	// Groups with nothing shown between them merge (owner, 2026-12-05): a
	// boundary that only carries the side-question entry, with group rows
	// on both sides, folds away along with that entry.
	const member = (role: RunRole | undefined) => role !== undefined && role !== "glue" && role !== "break";
	const nearest = (from: number, step: 1 | -1) => {
		let index = from + step;
		while (index >= 0 && index < roles.length && roles[index] === "glue") index += step;
		return roles[index];
	};
	parts.forEach((part, index) => {
		if (part.type !== "step-start" || roles[index] !== "break" || !ctx.sideOnly?.(index)) return;
		if (member(nearest(index, -1)) && member(nearest(index, 1))) roles[index] = boundaryRole(index, ctx);
	});
	return roles;
}

/** Card tools whose card closes the group once it has something to show
 *  (owner, 2026-12-05: "Header until card shows"). */
const CARD_TOOLS: ReadonlySet<string> = new Set(["visual", "demo", "memory_commit", "problem", "conclude", "offer_practice", "start_session", "show_image"]);

/** A card tool the teacher is still writing. */
function isWrittenCard(part: LhViewPart): boolean {
	return part.state === "input-streaming" && part.type.startsWith("tool-") && CARD_TOOLS.has(part.type.slice("tool-".length));
}

export type TranscriptRow =
	| { kind: "part"; index: number }
	| { kind: "group"; indices: number[] };

/** Split the rows into single rows and groups. A group spans its first
 *  member to its last; glue after the last member stays outside (a
 *  hairline before the prose that follows). */
export function groupToolRuns(roles: readonly RunRole[], order: readonly number[] = roles.map((_, index) => index)): TranscriptRow[] {
	const rows: TranscriptRow[] = [];
	let run: number[] = [];
	const flush = () => {
		if (run.length === 0) return;
		let last = run.length - 1;
		while (roles[run[last]!] === "glue") last--;
		rows.push({ kind: "group", indices: run.slice(0, last + 1) });
		for (const index of run.slice(last + 1)) rows.push({ kind: "part", index });
		run = [];
	};
	order.forEach((index) => {
		const role = roles[index]!;
		if (role === "break") {
			flush();
			rows.push({ kind: "part", index });
		} else if (role === "glue" && run.length === 0) {
			rows.push({ kind: "part", index });
		} else {
			run.push(index);
		}
	});
	flush();
	return rows;
}

/** A group whose last row is the message's last part, while the message is
 *  the turn still streaming: its header is the turn's live row. */
export function isRunningGroup(row: TranscriptRow, parts: readonly LhViewPart[], live: boolean | undefined): boolean {
	return live === true && row.kind === "group" && row.indices[row.indices.length - 1] === parts.length - 1;
}

/** The streaming message ends in a running group (owner, 2026-12-06,
 *  Claude's way): its header is then the one live row, and the working
 *  status line under the transcript steps aside. */
export function liveRunAtTail(parts: readonly LhViewPart[], ctx: RunContext): boolean {
	if (!ctx.live || parts.length === 0) return false;
	const roles = runRoles(parts, ctx);
	return groupToolRuns(roles, displayOrder(parts, roles)).some((row) => isRunningGroup(row, parts, ctx.live));
}

/** The order the rows show in (owner, 2026-12-05: "Thinking moves
 *  down"): when thinking is followed by prose and then a question, the
 *  thinking shows after the prose, right before the question, so the two
 *  fold into one group ("Thought for 30s, asked 1 question"). Only the
 *  thinking directly before the prose moves; boundaries stay in place. A
 *  question the learner just answered (shown on its own) gets the thinking
 *  right above its card. `roles` covers parts plus the turn's end. */
export function displayOrder(parts: readonly LhViewPart[], roles: readonly RunRole[]): number[] {
	const order = roles.map((_, index) => index);
	const isProse = (index: number) => roles[index] === "break" && parts[index]?.type === "text";
	const isQuestion = (index: number) => {
		const part = parts[index];
		if (!part || !isQuestionPart(part)) return false;
		return roles[index] === "asking" || roles[index] === "question" || (roles[index] === "break" && part.state === "output-available");
	};
	const moves: Array<{ thinking: number[]; before: number }> = [];
	let index = 0;
	while (index < parts.length) {
		if (!isProse(index)) { index++; continue; }
		const proseStart = index;
		while (index < parts.length && (isProse(index) || roles[index] === "glue")) index++;
		if (!isQuestion(index)) continue;
		const thinking: number[] = [];
		for (let back = proseStart - 1; back >= 0 && (roles[back] === "thinking" || roles[back] === "glue"); back--) {
			if (roles[back] === "thinking") thinking.unshift(back);
		}
		if (thinking.length > 0) moves.push({ thinking, before: index });
	}
	if (moves.length === 0) return order;
	const moved = new Set(moves.flatMap((move) => move.thinking));
	const ahead = new Map(moves.map((move) => [move.before, move.thinking]));
	return order.flatMap((index) => moved.has(index) ? [] : [...(ahead.get(index) ?? []), index]);
}

/** One row of a group as the summary reads it. */
export interface RunItem {
	role: RunRole;
	part?: LhViewPart;
	checks?: readonly RunCheck[];
}

const pick = (verbs: Tense, running: boolean) => verbs[running ? 1 : 0];

/** The verb one row adds to the summary, lower case; null for a row that
 *  is not a step (glue, the plan_init call behind a plan diagram). The
 *  words (components/i18n/tool-runs.ts) are in `locale`, English by default;
 *  rows whose tool has no row words use the card verbs (owner, 2026-12-06):
 *  card tools only show here while being written. */
export function runVerb({ role, part }: RunItem, running: boolean, locale: AppLanguage = "en"): string | null {
	const w = toolRunStrings(locale);
	const tool = part?.type.startsWith("tool-") ? part.type.slice("tool-".length) : "";
	switch (role) {
		case "thinking": return pick(w.roles.thinking, running);
		case "retry": return pick(w.roles.retry, running);
		case "plan":
			// The diagram is the plan; its finished plan_init call says nothing more.
			if (part?.type !== "data-plan-block" && part?.state === "output-available") return null;
			return pick(w.roles.plan, running);
		case "assessment": return pick(w.roles.assessment, running);
		// A question still waiting for its answer is being asked (owner,
		// 2026-12-06): never "asked" until the learner has answered.
		case "asking": return w.asking;
		case "question": return pick(w.roles.question, running);
		case "dispatch": {
			const verbs = w.cardVerbs[tool];
			return verbs && tool in DISPATCH_LABELS ? pick(verbs, running) : pick(w.pluginDispatch(tool), running);
		}
		case "check": return pick(w.roles.check, running);
		case "tool": {
			if (!hasToolRowWords(tool) && w.cardVerbs[tool]) return pick(w.cardVerbs[tool]!, running);
			// The row reads "Ran 3 lookups"; the verb alone would say nothing.
			if (tool === "batch") return pick(w.batch, running);
			return w.toolVerb(tool, part?.input, running);
		}
		default: return null;
	}
}

/** One verb of the summary; the question verb carries the learner's results. */
export interface RunVerb {
	verb: string;
	verdicts?: ReadonlyArray<{ verdict: Verdict; count: number }>;
}

/** A group's (or one step's) summary, Claude's way (owner, 2026-12-06):
 *  "Thought, read, searched +2 in 7 steps". */
export interface RunSummary {
	verbs: readonly RunVerb[];
	/** Distinct verbs hidden behind "+N". */
	more: number;
	/** Every row that is a step, thoughts included. */
	steps: number;
	/** The steps that are tool calls: "in N steps" counts these, and shows
	 *  only from two on (owner, 2026-12-06: a lone thought or a single call
	 *  gets no suffix). */
	toolCalls: number;
}

/** The " in N steps" suffix: only for two or more tool calls. */
export function stepsSuffix({ toolCalls }: RunSummary, locale: AppLanguage = "en"): string {
	return toolCalls >= 2 ? toolRunStrings(locale).inSteps(toolCalls) : "";
}

/** The distinct verbs in order of first use; past the third, "+N" (N = the
 *  hidden verbs). The question verb always shows, with its results.
 *  `running`: present participles ("Thinking, reading"). */
export function runSummary(items: readonly RunItem[], running = false, locale: AppLanguage = "en"): RunSummary {
	const entries: Array<{ verb: string; question: boolean }> = [];
	const verdicts = new Map<Verdict, number>();
	let steps = 0;
	let toolCalls = 0;
	for (const item of items) {
		const verb = runVerb(item, running, locale);
		if (verb === null) continue;
		steps++;
		if (item.part?.type.startsWith("tool-")) toolCalls++;
		const question = item.role === "question" || item.role === "asking";
		const entry = entries.find((e) => e.verb === verb);
		if (entry) entry.question ||= question;
		else entries.push({ verb, question });
		const verdict = question && item.part ? answerVerdict(item.part.output) : null;
		if (verdict) verdicts.set(verdict, (verdicts.get(verdict) ?? 0) + 1);
	}
	const visible = entries.filter((entry, index) => index < 3 || entry.question);
	const results = VERDICTS.filter((v) => verdicts.has(v)).map((verdict) => ({ verdict, count: verdicts.get(verdict)! }));
	return {
		verbs: visible.map((entry) => entry.question && results.length > 0 ? { verb: entry.verb, verdicts: results } : { verb: entry.verb }),
		more: entries.length - visible.length,
		steps,
		toolCalls,
	};
}

/** The summary as plain text; empty when no row is a step. */
export function runSummaryText(summary: RunSummary, locale: AppLanguage = "en"): string {
	const w = toolRunStrings(locale);
	const { verbs, more, steps } = summary;
	if (steps === 0) return "";
	const results = (verdicts: NonNullable<RunVerb["verdicts"]>) => verdicts.map((v) => `${v.count}${w.verdictJoin}${w.verdictWord(v.verdict)}`).join(w.verdictSeparator);
	const text = verbs.map(({ verb, verdicts }) => verdicts?.length ? `${verb}${w.verdictsOpen}${results(verdicts)}${w.verdictsClose}` : verb).join(w.verbSeparator);
	const full = `${text}${more > 0 ? w.more(more) : ""}${stepsSuffix(summary, locale)}`;
	return full.charAt(0).toUpperCase() + full.slice(1);
}

/** The live header (owner, 2026-12-06, like Claude): the newest step row's
 *  action in the present tense — "Reading notes.md", "Drawing" — or, for a
 *  thought, its first line. Once the newest step's calls have all returned,
 *  the model is working on its next step and nothing of it has streamed yet
 *  (a CLI engine may never stream its thoughts): "Thinking" (2026-12-12).
 *  While another call of the batch still runs, that call speaks.
 *  Empty when no row is a step yet. */
export function liveActionText(items: ReadonlyArray<RunItem & { index: number }>, locale: AppLanguage = "en"): string {
	const w = toolRunStrings(locale);
	const isCall = (item: RunItem) => item.part?.type.startsWith("tool-") === true;
	const returned = (item: RunItem) => isCall(item) && (item.part?.state === "output-available" || item.part?.state === "output-error");
	let newest: (RunItem & { index: number }) | undefined;
	let running: (RunItem & { index: number }) | undefined;
	for (const item of items) {
		if (runVerb(item, true, locale) === null) continue;
		if (!newest || item.index > newest.index) newest = item;
		if (isCall(item) && !returned(item) && (!running || item.index > running.index)) running = item;
	}
	if (!newest) return "";
	if (returned(newest)) {
		if (!running) return w.thinking;
		newest = running;
	}
	const tool = newest.part?.type.startsWith("tool-") ? newest.part.type.slice("tool-".length) : "";
	if (newest.role === "tool" && hasToolRowWords(tool)) return w.liveTool(tool, newest.part?.input);
	// Thinking shows the thought's first line (owner, 2026-12-06), "Thinking" until it has words.
	if (newest.role === "thinking") return thinkingPreview(newest.part?.text ?? "") || w.thinking;
	const verb = runVerb(newest, true, locale)!;
	return verb.charAt(0).toUpperCase() + verb.slice(1);
}

/** How the learner did on one question, in the card badge's own words. */
export type Verdict = "correct" | "incorrect" | "didn't know" | "showed answer" | "paused" | "dismissed";
export const VERDICTS: readonly Verdict[] = ["correct", "incorrect", "didn't know", "showed answer", "paused", "dismissed"];

/** Results in color (owner, 2026-12-06): correct green, incorrect red,
 *  didn't know yellow; the rest stay muted. */
export const VERDICT_COLORS: Partial<Record<Verdict, string>> = {
	correct: "var(--lh-success)",
	incorrect: "var(--lh-error)",
	"didn't know": "var(--lh-warning)",
};

/** AnsweredCard's verdict: null for an ungraded ask/explain answer. */
export function answerVerdict(output: unknown): Verdict | null {
	if (!output || typeof output !== "object") return null;
	const answer = output as { kind?: string; correct?: unknown; dontKnow?: boolean; dismissed?: boolean; aside?: unknown; assist?: { gaveUp?: boolean } };
	if (answer.dismissed) return "dismissed";
	if (answer.aside) return "paused";
	if (answer.assist?.gaveUp === true) return "showed answer";
	const graded = answer.kind === "quiz" || (answer.kind === "explain" && typeof answer.correct === "boolean");
	if (!graded) return null;
	if (answer.dontKnow) return "didn't know";
	return answer.correct ? "correct" : "incorrect";
}

/** The saved message the group's first row belongs to: its step's start
 *  time is when the group began. Every message's rows open with a
 *  step-start carrying its id, so looking back always finds one. */
export function runMessageId(parts: readonly LhViewPart[], first: number): string | undefined {
	for (let index = Math.min(first, parts.length - 1); index >= 0; index--) {
		const id = parts[index]?.sourceMessageId;
		if (id) return id;
	}
	return undefined;
}

/** The agent step a group row belongs to. A boundary (a step-start, or the
 *  turn's end) belongs to the step before it: its checks checked that step. */
function stepId(parts: readonly LhViewPart[], index: number): string | undefined {
	const boundary = index >= parts.length || parts[index]?.type === "step-start";
	return runMessageId(parts, boundary && index > 0 ? index - 1 : index);
}

/** The teacher's own time on a group (owner, 2026-12-06): the summed
 *  durations of its saved steps, each once — the learner answering and the
 *  tools running are not in it. Undefined when no step saved one. */
export function runDurationMs(parts: readonly LhViewPart[], indices: readonly number[], durationOf: (messageId: string) => number | undefined): number | undefined {
	const steps = new Set<string>();
	for (const index of indices) {
		const id = stepId(parts, index);
		if (id) steps.add(id);
	}
	let total: number | undefined;
	for (const id of steps) {
		const ms = durationOf(id);
		if (ms !== undefined) total = (total ?? 0) + ms;
	}
	return total;
}

/** A timer or duration: 18s, 2m 34s, 1h 3m (in Chinese 18秒, 2分34秒, 1小时3分). */
export function formatElapsed(ms: number, locale: AppLanguage = "en"): string {
	const w = toolRunStrings(locale);
	const seconds = Math.max(0, Math.floor(ms / 1000));
	if (seconds < 60) return w.seconds(seconds);
	const minutes = Math.floor(seconds / 60);
	if (minutes < 60) return w.minutesSeconds(minutes, seconds % 60);
	return w.hoursMinutes(Math.floor(minutes / 60), minutes % 60);
}

/** PluginToolRenderer's dispatch rule: an accepted background call shows
 *  the dispatch card, from the jobs feed or the native ACK details. */
export function pluginCallDispatched(part: LhViewPart, jobs: readonly { kind: string; toolCallId?: string }[]): boolean {
	const details = part.result?.details as { jobId?: unknown; dispatched?: unknown } | null | undefined;
	return !part.background && part.state === "output-available" && !part.result?.isError && (
		jobs.some((job) => job.kind === "plugin" && job.toolCallId === part.toolCallId) ||
		(details !== null && typeof details === "object" && typeof details.jobId === "string" && details.dispatched === true)
	);
}
