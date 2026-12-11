"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { DumbbellIcon, LayersIcon, MessageCircleQuestionIcon } from "lucide-react";
import {
	MASTERY_COLOR_VARS,
	MASTERY_FILTERS,
	MASTERY_STATUSES,
	masteryCounts,
	masteryMatches,
	type MasteryFilter,
	type MasteryStatus,
	type NodeMastery,
} from "@/src/core";
import { useServerEvent } from "@/components/server-events";
import { usePopoverDismiss } from "@/components/popover-dismiss";
import { INTERACTION_LAYER_Z_BASE } from "@/components/host-dialog";
import { Hint } from "@/components/ui/hint";
import { usePlugins } from "@/components/plugins";
import { SessionStarter } from "@/components/start-session";
import { flashcardsCall } from "@/components/mistakes-actions";
import { cn } from "@/lib/utils";
import { useGraphStrings } from "@/components/i18n/graph";

/**
 * THE GRAPH BY MASTERY (finals-week plan #5): each idea colored by how well
 * the learner knows it (core/mastery.ts) — red needs attention, amber shaky
 * or not practiced, green mastered, the accent in between — with a filter
 * to show only one kind, and quick actions on a node's card.
 */

/** The mastery of the project's propositions, kept fresh as answers land. */
export function useGraphMastery(projectId: string, refreshKey: unknown): Record<string, NodeMastery> | null {
	const [state, setState] = useState<{ projectId: string; mastery: Record<string, NodeMastery> } | null>(null);
	const generation = useRef(0);
	const load = useCallback(async () => {
		const mine = ++generation.current;
		try {
			const response = await fetch(`/api/graph/mastery?projectId=${encodeURIComponent(projectId)}`, { cache: "no-store" });
			if (!response.ok) return;
			const body = await response.json() as { mastery?: Record<string, NodeMastery> };
			if (mine === generation.current && body.mastery) setState({ projectId, mastery: body.mastery });
		} catch { /* keep the last reading */ }
	}, [projectId]);
	useEffect(() => { void load(); }, [load, refreshKey]);
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const soon = useCallback(() => { clearTimeout(timer.current); timer.current = setTimeout(() => void load(), 600); }, [load]);
	useEffect(() => () => clearTimeout(timer.current), []);
	useServerEvent("turn-settled", soon);
	useServerEvent("record-changed", soon);
	return state?.projectId === projectId ? state.mastery : null;
}

const COLORS_KEY = "lh.graph.mastery-colors.v1";

/** Whether nodes are painted by mastery: on unless turned off, per device. */
export function useMasteryColorsPref(): [boolean, (on: boolean) => void] {
	const [on, setOn] = useState(true);
	useEffect(() => {
		try { if (localStorage.getItem(COLORS_KEY) === "off") setOn(false); } catch { /* storage unavailable */ }
	}, []);
	const set = useCallback((next: boolean) => {
		setOn(next);
		try { localStorage.setItem(COLORS_KEY, next ? "on" : "off"); } catch { /* storage unavailable */ }
	}, []);
	return [on, set];
}

/** Node id → fill color, from the theme's tokens. */
export function masteryNodeColors(nodeIds: readonly string[], mastery: Readonly<Record<string, NodeMastery>>, tokenHex: (cssVar: string) => string): Map<string, string> {
	const hex = new Map(MASTERY_STATUSES.map((status) => [status, tokenHex(MASTERY_COLOR_VARS[status])]));
	const colors = new Map<string, string>();
	for (const id of nodeIds) colors.set(id, hex.get(mastery[id]?.status ?? "unpracticed")!);
	return colors;
}

/** The ids the status filter keeps (an argument's implication node stays
 *  while its premises and conclusion do); null when it keeps everything. */
export function masteryVisibleIds(
	propositionIds: readonly string[],
	impLinks: ReadonlyArray<{ id: string; premises: readonly string[]; conclusion: string }>,
	mastery: Readonly<Record<string, NodeMastery>> | null,
	filter: MasteryFilter,
): Set<string> | null {
	if (filter === "all" || !mastery) return null;
	const visible = new Set(propositionIds.filter((id) => masteryMatches(filter, mastery[id]?.status)));
	for (const link of impLinks) if (visible.has(link.conclusion) && link.premises.every((p) => visible.has(p))) visible.add(link.id);
	return visible;
}

const DOT: Record<MasteryStatus, string> = {
	"needs-attention": "var(--lh-error)",
	shaky: "var(--lh-warning)",
	unpracticed: "var(--lh-warning)",
	learning: "var(--primary)",
	mastered: "var(--lh-success)",
};

/** The top-right control: a dot legend that opens the toggle, the filter
 *  and the counts. */
export function GraphMasteryControl({ mastery, colorsOn, onColors, filter, onFilter, noMatch }: {
	mastery: Readonly<Record<string, NodeMastery>> | null;
	colorsOn: boolean;
	onColors: (on: boolean) => void;
	filter: MasteryFilter;
	onFilter: (filter: MasteryFilter) => void;
	/** The filter hides every node. */
	noMatch: boolean;
}) {
	const t = useGraphStrings();
	const [open, setOpen] = useState(false);
	const rootRef = useRef<HTMLDivElement>(null);
	const panelRef = useRef<HTMLDivElement>(null);
	const popupLayer = usePopoverDismiss(rootRef, open, () => setOpen(false), { layerRootRef: panelRef });
	const counts = useMemo(() => mastery ? masteryCounts(mastery) : null, [mastery]);
	if (!mastery || !counts) return null;
	return (
		<div ref={rootRef} className="relative">
			<Hint label={t.masteryHint} side="bottom">
				<button type="button" aria-expanded={open} data-testid="graph-mastery" onClick={() => setOpen((o) => !o)}
					className={cn("flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs transition-colors hover:bg-accent",
						open || filter !== "all" ? "text-foreground" : "text-muted-foreground hover:text-foreground")}>
					<span className="flex -space-x-0.5" aria-hidden="true">
						{(["needs-attention", "unpracticed", "learning", "mastered"] as const).map((s) => <span key={s} className="size-2 rounded-full ring-1 ring-background" style={{ background: DOT[s] }} />)}
					</span>
					{filter === "all" ? t.mastery : t.masteryFilters[filter]}
				</button>
			</Hint>
			{noMatch && !open && <p role="status" className="absolute right-0 top-full mt-1 whitespace-nowrap rounded-md bg-card/90 px-2 py-1 text-xs text-muted-foreground shadow">{t.masteryNoMatch}</p>}
			{open && (
				<div ref={panelRef} style={{ zIndex: INTERACTION_LAYER_Z_BASE + popupLayer.order }}
					className="absolute right-0 top-full mt-2 w-64 max-w-[calc(100vw-1.5rem)] rounded-xl border bg-card/95 p-3 text-xs shadow-lg backdrop-blur">
					<label className="flex cursor-pointer items-center justify-between gap-2 text-foreground">
						{t.masteryColors}
						<input type="checkbox" checked={colorsOn} onChange={(e) => onColors(e.target.checked)} data-testid="graph-mastery-colors" className="accent-[var(--primary)]" />
					</label>
					<ul className="mt-2.5 flex flex-col gap-1">
						{MASTERY_STATUSES.map((status) => (
							<li key={status} title={t.masteryStatusHint[status]} className="flex items-center gap-2 text-muted-foreground">
								<span className="size-2.5 shrink-0 rounded-full" style={{ background: DOT[status] }} aria-hidden="true" />
								<span className="min-w-0 flex-1 text-foreground">{t.masteryStatus[status]}</span>
								<span className="tabular-nums">{counts[status]}</span>
							</li>
						))}
					</ul>
					<div className="mt-3 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{t.masteryFilterLabel}</div>
					<div role="radiogroup" aria-label={t.masteryFilterLabel} className="mt-1 flex flex-col gap-0.5">
						{MASTERY_FILTERS.map((f) => (
							<button key={f} type="button" role="radio" aria-checked={filter === f} data-testid={`graph-mastery-filter-${f}`}
								onClick={() => onFilter(f)}
								className={cn("rounded-md px-2 py-1 text-left transition-colors", filter === f ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground")}>
								{t.masteryFilters[f]}
							</button>
						))}
					</div>
				</div>
			)}
		</div>
	);
}

type CardsState = { phase: "idle" } | { phase: "busy" } | { phase: "quote"; preflightId: string; text: string } | { phase: "done"; text: string; error?: boolean };

/** A node card's quick actions: practice it, ask about it, make flashcards. */
export function GraphNodeActions({ node, projectId, mastery }: {
	node: { id: string; name: string; statement: string };
	projectId: string;
	mastery?: NodeMastery;
}) {
	const t = useGraphStrings();
	const router = useRouter();
	const { snapshot } = usePlugins();
	const cardsOn = snapshot.plugins.some((p) => p.info.id === "flashcards" && p.info.enabled);
	const [busy, setBusy] = useState(false);
	const [failed, setFailed] = useState(false);
	const [cards, setCards] = useState<CardsState>({ phase: "idle" });
	useEffect(() => { setCards({ phase: "idle" }); setFailed(false); }, [node.id]);
	const start = async (kind: "practice" | "ask") => {
		if (busy) return;
		setBusy(true); setFailed(false);
		try {
			const pick = { id: node.id, name: node.name, statement: node.statement };
			const target = await new SessionStarter().start(kind === "practice"
				? { title: t.practiceOpening(node.name, node.statement), kind, projectId, graphContext: { propositions: [pick] } }
				: { title: t.askOpening(node.name, node.statement), kind, projectId }, fetch);
			router.push(target);
		} catch { setFailed(true); }
		finally { setBusy(false); }
	};
	const quote = async () => {
		if (!cardsOn) { setCards({ phase: "done", text: t.cardsOff, error: true }); return; }
		setCards({ phase: "busy" });
		try {
			const plan = await flashcardsCall("preflight", { propositionIds: [node.id] }) as { id: string; estimatedTokens: number; modelLabel: string };
			setCards({ phase: "quote", preflightId: plan.id, text: t.cardsQuote(plan.modelLabel, plan.estimatedTokens) });
		} catch (error) {
			setCards({ phase: "done", text: t.cardsFailed(error instanceof Error ? error.message : String(error)), error: true });
		}
	};
	const generate = async (preflightId: string) => {
		setCards({ phase: "busy" });
		try {
			await flashcardsCall("start-generation", { preflightId, requestId: crypto.randomUUID() });
			setCards({ phase: "done", text: t.cardsStarted });
		} catch (error) {
			setCards({ phase: "done", text: t.cardsFailed(error instanceof Error ? error.message : String(error)), error: true });
		}
	};
	const button = "flex items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50";
	return (
		<div className="mt-3 flex flex-col gap-2 border-t pt-2.5" data-testid="graph-node-actions">
			{mastery && (
				<div className="flex items-center gap-1.5 text-xs text-muted-foreground" title={t.masteryStatusHint[mastery.status]}>
					<span className="size-2 rounded-full" style={{ background: DOT[mastery.status] }} aria-hidden="true" />
					{t.masteryStatus[mastery.status]}
				</div>
			)}
			<div className="flex flex-wrap gap-1">
				<button type="button" className={button} title={t.practiceItTitle} disabled={busy} onClick={() => void start("practice")} data-testid="node-practice">
					<DumbbellIcon className="size-3.5" />{t.practiceIt}
				</button>
				<button type="button" className={button} title={t.askItTitle} disabled={busy} onClick={() => void start("ask")} data-testid="node-ask">
					<MessageCircleQuestionIcon className="size-3.5" />{t.askIt}
				</button>
				<button type="button" className={button} title={cardsOn ? t.cardsItTitle : t.cardsOff} disabled={cards.phase === "busy"} onClick={() => void quote()} data-testid="node-flashcards">
					<LayersIcon className="size-3.5" />{t.cardsIt}
				</button>
			</div>
			{failed && <p role="alert" className="text-xs text-destructive">{t.startFailed}</p>}
			{cards.phase === "quote" && (
				<div className="flex flex-wrap items-center gap-2 text-xs" data-testid="node-flashcards-quote">
					<span className="min-w-0 flex-1 text-foreground">{cards.text}</span>
					<button type="button" onClick={() => void generate(cards.preflightId)} className="rounded-md bg-primary px-2 py-0.5 font-medium text-primary-foreground hover:opacity-90">{t.cardsGenerate}</button>
					<button type="button" onClick={() => setCards({ phase: "idle" })} className="rounded-md px-2 py-0.5 text-muted-foreground hover:bg-accent hover:text-foreground">{t.cancel}</button>
				</div>
			)}
			{cards.phase === "done" && <p role={cards.error ? "alert" : "status"} className={cn("text-xs", cards.error ? "text-destructive" : "text-muted-foreground")}>{cards.text}</p>}
		</div>
	);
}
