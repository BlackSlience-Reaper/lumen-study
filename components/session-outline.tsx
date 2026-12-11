"use client";

/**
 * THE SESSION INDEX (finals-week plan #11): a long review session's light
 * index — the plan's nodes, every answered check marked right or wrong with
 * the learner's confidence, and the side questions — one click from the top
 * bar (Ctrl/⌘+Shift+O, registry "toggle-session-outline"). An entry glides
 * the transcript to its place and flashes it, the way a `#message` link
 * lands (SessionMessageNavigation's spotlight); a check folded in a
 * collapsed turn group opens that group first.
 *
 * Wide sessions dock it beside the transcript; in a half-screen window (the
 * session area under 960px) it floats over the transcript's right edge and
 * closes after a jump, so the passage it found is in view.
 */

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ListTreeIcon, MessageCircleQuestionIcon, WaypointsIcon, XIcon } from "lucide-react";
import { Hint } from "@/components/ui/hint";
import { ToolContentResponse } from "@/components/ai-elements/message";
import { blurAfterPointerClick } from "@/components/focus-hygiene";
import { useOptionalInteractionLayers } from "@/components/interaction-layers";
import { scrollSessionTarget, type SessionScrollContext } from "@/components/session-navigation";
import { useSessionOutlineStrings, type SessionOutlineStrings } from "@/components/i18n/session-outline";
import { useAnswerCardStrings } from "@/components/i18n/answer-cards";
import { VERDICT_COLORS } from "@/components/tool-run-groups";
import { cn } from "@/lib/utils";
import { kbdEventForAction } from "@/src/core";
import type { OutlineQuestionEntry, OutlineSideEntry, OutlineTarget, SessionOutline } from "@/components/session-outline-model";

/** Dispatched on a collapsed turn group (`data-outline-group`) to open it. */
export const OUTLINE_OPEN_EVENT = "lh:outline-open";
const FLASH_MS = 2_000;
const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const quoted = (value: string) => value.replace(/["\\]/g, "\\$&");

/** Find `target` in the transcript (mounting older rows, opening its turn
 *  group), glide it near the top and flash it. Null when it is gone. */
export function revealOutlineTarget(target: OutlineTarget, scroller: HTMLElement, context: SessionScrollContext | null, revealAll?: () => void): HTMLElement | null {
	revealAll?.();
	const byKey = () => target.key ? scroller.querySelector<HTMLElement>(`[data-outline-key~="${quoted(target.key)}"]`) : null;
	let element = byKey();
	if (!element && target.key) {
		const group = scroller.querySelector<HTMLElement>(`[data-outline-group~="${quoted(target.key)}"]`);
		if (group) {
			group.dispatchEvent(new Event(OUTLINE_OPEN_EVENT));
			element = byKey() ?? group;
		}
	}
	const anchored = target.anchorId ? scroller.ownerDocument.getElementById(target.anchorId) : null;
	element ??= (anchored && scroller.contains(anchored) ? anchored : null)
		?? scroller.querySelector<HTMLElement>(`[data-outline-message="${quoted(target.messageId)}"]`);
	if (!element) return null;
	const found = element;
	scrollSessionTarget(found, scroller, context, "smooth");
	// Rows above it may still be estimates (content-visibility) that grow as
	// the glide passes them: once it stops, settle exactly where it belongs.
	let settled = false;
	const settle = () => {
		if (settled) return;
		settled = true;
		scroller.removeEventListener("scrollend", settle);
		const drift = found.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 16;
		if (Math.abs(drift) > 4 && found.isConnected) scrollSessionTarget(found, scroller, context);
	};
	scroller.addEventListener("scrollend", settle);
	window.setTimeout(settle, 1_200);
	found.classList.add("lh-source-highlight");
	window.setTimeout(() => found.classList.remove("lh-source-highlight"), FLASH_MS);
	return found;
}

/** The top bar's index button; also owns the shortcut. */
export function SessionOutlineButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
	const t = useSessionOutlineStrings();
	useEffect(() => {
		const name = kbdEventForAction("toggle-session-outline");
		window.addEventListener(name, onToggle);
		return () => window.removeEventListener(name, onToggle);
	}, [onToggle]);
	return (
		<Hint label={open ? t.close : t.index} action="toggle-session-outline" side="bottom">
			<button
				type="button"
				data-testid="session-outline-toggle"
				aria-label={open ? t.close : t.index}
				aria-expanded={open}
				onClick={(e) => { blurAfterPointerClick(e); onToggle(); }}
				className={cn(
					"lh-no-drag flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors hover:bg-accent hover:text-foreground",
					open ? "bg-accent text-foreground" : "text-muted-foreground",
				)}
			>
				<ListTreeIcon className="size-4" aria-hidden />
			</button>
		</Hint>
	);
}

function Section({ title, count, action, children, testId }: { title: string; count?: string; action?: ReactNode; children: ReactNode; testId: string }) {
	return (
		<section data-testid={testId} className="mt-3 first:mt-1">
			<div className="flex items-center gap-2 px-2 pb-1">
				<h3 className="font-ui text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3>
				{count && <span className="font-ui text-xs tabular-nums text-muted-foreground/80">{count}</span>}
				<div className="min-w-0 flex-1" />
				{action}
			</div>
			{children}
		</section>
	);
}

const Empty = ({ text }: { text: string }) => <p className="px-2 py-1 text-xs text-muted-foreground">{text}</p>;

const ROW = "flex w-full min-w-0 cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-accent disabled:cursor-default disabled:opacity-55 disabled:hover:bg-transparent";

const STATUS_DOT: Record<"current" | "visited" | "upcoming", string> = {
	current: "bg-primary",
	visited: "bg-foreground/45",
	upcoming: "border border-foreground/35",
};

function QuestionRow({ entry, onJump, t }: { entry: OutlineQuestionEntry; onJump: (target: OutlineTarget) => void; t: SessionOutlineStrings }) {
	const cards = useAnswerCardStrings();
	const color = entry.verdict ? VERDICT_COLORS[entry.verdict] : undefined;
	return (
		<li>
			<button type="button" data-testid="outline-question" data-verdict={entry.verdict ?? undefined} data-blind-spot={entry.blindSpot ? "" : undefined}
				className={ROW} onClick={() => onJump(entry.target)}>
				<span className="mt-0.5 w-5 shrink-0 text-right font-ui text-xs font-semibold tabular-nums text-muted-foreground">{entry.number}</span>
				<span className="min-w-0 flex-1">
					<span className="lh-prose line-clamp-2 text-[13px] leading-snug text-foreground/90 [&_p]:my-0"><ToolContentResponse>{entry.text}</ToolContentResponse></span>
					<span className="mt-0.5 flex flex-wrap items-center gap-x-2 font-ui text-[11px] text-muted-foreground">
						<span className={color ? "font-medium" : undefined} style={color ? { color } : undefined}>{capitalized(entry.verdict ? cards.verdict[entry.verdict] : t.answered)}</span>
						{entry.confidence !== undefined && <span className="tabular-nums">{t.confidence(entry.confidence)}</span>}
						{entry.blindSpot && <span className="font-medium" style={{ color: "var(--lh-error)" }}>{t.blindSpot}</span>}
					</span>
				</span>
			</button>
		</li>
	);
}

function SideRow({ entry, onJump, t }: { entry: OutlineSideEntry; onJump: (entry: OutlineSideEntry) => void; t: SessionOutlineStrings }) {
	return (
		<li>
			<button type="button" data-testid="outline-side" className={ROW} onClick={() => onJump(entry)}>
				<MessageCircleQuestionIcon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden />
				<span className="min-w-0 flex-1">
					<span className="line-clamp-2 text-[13px] leading-snug text-foreground/90">{entry.question}</span>
					<span className="mt-0.5 block font-ui text-[11px] text-muted-foreground">{t.sideCount(entry.questions)}</span>
				</span>
			</button>
		</li>
	);
}

export function SessionOutlineDrawer({ outline, floating, onClose, onJump, onOpenSide, onOpenPlan }: {
	outline: SessionOutline;
	/** Over the transcript (a narrow session), not docked beside it. */
	floating: boolean;
	onClose: () => void;
	onJump: (target: OutlineTarget) => void;
	onOpenSide: (entry: OutlineSideEntry) => void;
	/** The full plan popup; absent without a plan. */
	onOpenPlan?: () => void;
}) {
	const t = useSessionOutlineStrings();
	const controller = useOptionalInteractionLayers();
	const [mistakesOnly, setMistakesOnly] = useState(false);
	const mistakes = useMemo(() => outline.questions.filter((entry) => entry.mistake).length, [outline.questions]);
	const questions = mistakesOnly ? outline.questions.filter((entry) => entry.mistake) : outline.questions;
	return (
		<nav
			aria-label={t.index}
			data-testid="session-outline"
			data-floating={floating ? "" : undefined}
			onKeyDown={(e) => {
				if (e.key !== "Escape") return;
				controller?.claimEscape(e);
				e.stopPropagation();
				onClose();
			}}
			className={cn(
				"lh-no-drag flex w-[19rem] shrink-0 flex-col border-l border-border bg-background",
				floating && "absolute inset-y-0 right-0 z-30 max-w-[88%] shadow-xl",
			)}
		>
			<div className="flex h-11 shrink-0 items-center gap-2 px-3">
				<ListTreeIcon className="size-4 text-muted-foreground" aria-hidden />
				<h2 className="min-w-0 flex-1 truncate font-ui text-sm font-medium">{t.index}</h2>
				<button type="button" aria-label={t.close} title={t.close} data-testid="session-outline-close" onClick={onClose}
					className="flex size-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground">
					<XIcon className="size-4" aria-hidden />
				</button>
			</div>
			<div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-4">
				<Section testId="outline-plan" title={t.plan} count={outline.plan.length ? String(outline.plan.length) : undefined}
					action={onOpenPlan && <button type="button" data-testid="outline-full-plan" onClick={onOpenPlan}
						className="flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 font-ui text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground">
						<WaypointsIcon className="size-3" aria-hidden />{t.fullPlan}
					</button>}>
					{outline.plan.length === 0 ? <Empty text={t.noPlan} /> : (
						<ul>
							{outline.plan.map((node) => (
								<li key={node.id}>
									<button type="button" data-testid="outline-plan-node" data-status={node.status} disabled={!node.target}
										title={node.target ? undefined : t.notReached} className={ROW} onClick={() => node.target && onJump(node.target)}>
										<span aria-hidden className={cn("mt-1.5 size-2 shrink-0 rounded-full", STATUS_DOT[node.status])} />
										<span className={cn("min-w-0 flex-1 truncate", node.status === "current" && "font-medium")}>{node.title}</span>
										<span className="shrink-0 font-ui text-[11px] text-muted-foreground">{t.status[node.status]}</span>
									</button>
								</li>
							))}
						</ul>
					)}
				</Section>
				<Section testId="outline-questions" title={t.questions}
					count={outline.questions.length ? t.counts(questions.length, outline.questions.length) : undefined}
					action={outline.questions.length > 0 && <button type="button" data-testid="outline-mistakes-only" aria-pressed={mistakesOnly}
						onClick={() => setMistakesOnly((v) => !v)}
						className={cn("cursor-pointer rounded-md px-1.5 py-0.5 font-ui text-xs transition-colors hover:bg-accent hover:text-foreground",
							mistakesOnly ? "bg-accent text-foreground" : "text-muted-foreground")}>
						{mistakesOnly ? t.all : `${t.mistakesOnly} · ${mistakes}`}
					</button>}>
					{questions.length === 0 ? <Empty text={outline.questions.length ? t.noMistakes : t.noQuestions} /> : (
						<ol>{questions.map((entry) => <QuestionRow key={entry.key} entry={entry} onJump={onJump} t={t} />)}</ol>
					)}
				</Section>
				<Section testId="outline-sides" title={t.sides} count={outline.sides.length ? String(outline.sides.length) : undefined}>
					{outline.sides.length === 0 ? <Empty text={t.noSides} /> : (
						<ul>{outline.sides.map((entry) => <SideRow key={entry.threadId} entry={entry} onJump={onOpenSide} t={t} />)}</ul>
					)}
				</Section>
			</div>
		</nav>
	);
}
