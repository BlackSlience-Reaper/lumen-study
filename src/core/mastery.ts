/**
 * HOW WELL EACH IDEA IS KNOWN (finals-week plan #5, 2026-12-11): a status per
 * graph proposition from the learner's own graded answers on it — the same
 * evidence the mistakes book reads (core/mistakes.ts). An answer is about a
 * proposition when the proposition was extracted from the teaching that led
 * to the question, or when a practice problem targeted it. Pure.
 *
 *   needs-attention  the latest answer on it was wrong or "I don't know"
 *   shaky            a mistake not yet conquered, or a pass after hints
 *   unpracticed      never asked about
 *   learning         answered right once
 *   mastered         the last two answers right (a conquered mistake counts)
 */
import type { MistakeKind } from "./mistakes.ts";

export type MasteryStatus = "needs-attention" | "shaky" | "unpracticed" | "learning" | "mastered";

export const MASTERY_STATUSES: readonly MasteryStatus[] = ["needs-attention", "shaky", "unpracticed", "learning", "mastered"];

/** One graded answer as evidence about the propositions it touches. */
export interface MasteryEvidence {
	nodeIds: readonly string[];
	kind: MistakeKind | "pass";
	/** A mistake the learner marked conquered. */
	conquered?: boolean;
	at: string;
}

export interface NodeMastery {
	status: MasteryStatus;
	/** Graded answers on it. */
	answers: number;
	/** Mistakes on it not yet conquered. */
	openMistakes: number;
	/** The latest answer's time. */
	lastAt?: string;
}

export function masteryOf(evidence: readonly MasteryEvidence[]): NodeMastery {
	if (evidence.length === 0) return { status: "unpracticed", answers: 0, openMistakes: 0 };
	const ordered = [...evidence].sort((a, b) => a.at.localeCompare(b.at));
	// A conquered mistake reads as a pass; a pass after hints is half a pass.
	const outcome = (e: MasteryEvidence): "pass" | "hinted" | "miss" =>
		e.kind === "pass" || e.conquered ? "pass" : e.kind === "hinted" ? "hinted" : "miss";
	const outcomes = ordered.map(outcome);
	const openMistakes = ordered.filter((e) => e.kind !== "pass" && !e.conquered).length;
	const base = { answers: ordered.length, openMistakes, lastAt: ordered.at(-1)!.at };
	if (outcomes.at(-1) === "miss") return { status: "needs-attention", ...base };
	if (outcomes.includes("miss")) return { status: "shaky", ...base };
	let trailing = 0;
	for (let i = outcomes.length - 1; i >= 0 && outcomes[i] === "pass"; i--) trailing++;
	if (trailing >= 2) return { status: "mastered", ...base };
	if (outcomes.includes("hinted") || ordered.some((e) => e.conquered)) return { status: "shaky", ...base };
	return { status: "learning", ...base };
}

/** Every proposition's mastery; propositions with no evidence are unpracticed. */
export function masteryByNode(nodeIds: readonly string[], evidence: readonly MasteryEvidence[]): Record<string, NodeMastery> {
	const byNode = new Map<string, MasteryEvidence[]>();
	for (const e of evidence) for (const id of new Set(e.nodeIds)) {
		const list = byNode.get(id);
		if (list) list.push(e); else byNode.set(id, [e]);
	}
	const out: Record<string, NodeMastery> = {};
	for (const id of nodeIds) out[id] = masteryOf(byNode.get(id) ?? []);
	return out;
}

/** The graph's status filter (finals-week plan #5). */
export type MasteryFilter = "all" | "weak" | "unpracticed" | "mastered";

export const MASTERY_FILTERS: readonly MasteryFilter[] = ["all", "weak", "unpracticed", "mastered"];

export function masteryMatches(filter: MasteryFilter, status: MasteryStatus | undefined): boolean {
	if (filter === "all") return true;
	const s = status ?? "unpracticed";
	if (filter === "weak") return s === "needs-attention" || s === "shaky";
	return s === filter;
}

/** The theme color each status paints a node: errors red, the not-yet-solid
 * amber, solid green, in progress the accent. */
export const MASTERY_COLOR_VARS: Record<MasteryStatus, string> = {
	"needs-attention": "--lh-error",
	shaky: "--lh-warning",
	unpracticed: "--lh-warning",
	learning: "--primary",
	mastered: "--lh-success",
};

export function masteryCounts(mastery: Readonly<Record<string, NodeMastery>>): Record<MasteryStatus, number> {
	const counts: Record<MasteryStatus, number> = { "needs-attention": 0, shaky: 0, unpracticed: 0, learning: 0, mastered: 0 };
	for (const m of Object.values(mastery)) counts[m.status]++;
	return counts;
}

/** The propositions most in need of practice: needs-attention first, then
 *  shaky, the most open mistakes first, then the most recent. */
export function weakestNodes(mastery: Readonly<Record<string, NodeMastery>>, limit: number): string[] {
	const rank: Partial<Record<MasteryStatus, number>> = { "needs-attention": 0, shaky: 1 };
	return Object.entries(mastery)
		.filter(([, m]) => rank[m.status] !== undefined)
		.sort(([, a], [, b]) => rank[a.status]! - rank[b.status]! || b.openMistakes - a.openMistakes || (b.lastAt ?? "").localeCompare(a.lastAt ?? ""))
		.slice(0, limit)
		.map(([id]) => id);
}
