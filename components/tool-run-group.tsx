"use client";

import { Fragment, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { ChevronRight } from "lucide-react";
import { WorkingDots } from "@/components/working-status-line";
import { Shimmer } from "@/components/ai-elements/shimmer";
import { blurAfterPointerClick } from "@/components/focus-hygiene";
import { JobsContext } from "@/components/jobs-context";
import { usePlugins } from "@/components/plugins";
import { reservedToolRendererNames } from "@/components/plugin-renderers";
import { useSessionStrings } from "@/components/i18n/session";
import { toolRunStrings } from "@/components/i18n/tool-runs";
import { useAppLocale } from "@/components/app-locale";
import { OUTLINE_OPEN_EVENT } from "@/components/session-outline";
import { outlineKeysOf } from "@/components/session-outline-model";
import type { LhViewPart } from "@/src/core";
import { displayOrder, formatElapsed, groupToolRuns, isRunningGroup, liveActionText, pluginCallDispatched, runDurationMs, runRoles, runSummary, stepsSuffix, VERDICT_COLORS, type RunCheck, type RunContext, type RunSummary } from "@/components/tool-run-groups";

/** The time since `since` (ms), ticking each second. */
function Elapsed({ since }: { since: number }) {
	const locale = useAppLocale();
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(timer);
	}, []);
	return <span data-testid="tool-run-elapsed" className="shrink-0 tabular-nums">{formatElapsed(now - since, locale)}</span>;
}

/** "Thought, asked (1 correct, 1 incorrect) +1 in 5 steps", results colored;
 *  "in N steps" only for two or more tool calls (stepsSuffix). */
function SummaryWords({ summary }: { summary: RunSummary }) {
	const locale = useAppLocale();
	const w = toolRunStrings(locale);
	const { verbs, more, steps } = summary;
	if (steps === 0) return null;
	return (
		<span data-testid="tool-run-summary" className="min-w-0 truncate">
			{verbs.map(({ verb, verdicts }, index) => (
				<Fragment key={verb}>
					{index > 0 && w.verbSeparator}
					{index === 0 ? verb.charAt(0).toUpperCase() + verb.slice(1) : verb}
					{verdicts?.length ? <>{w.verdictsOpen}{verdicts.map(({ verdict, count }, i) => (
						<Fragment key={verdict}>
							{i > 0 && w.verdictSeparator}
							<span className={VERDICT_COLORS[verdict] ? "font-medium" : undefined} style={VERDICT_COLORS[verdict] ? { color: VERDICT_COLORS[verdict] } : undefined}>{count}{w.verdictJoin}{w.verdictWord(verdict)}</span>
						</Fragment>
					))}{w.verdictsClose}</> : null}
				</Fragment>
			))}
			{more > 0 && w.more(more)}
			{stepsSuffix(summary, locale)}
		</span>
	);
}

/** One rendered row of a group, in its own cell; its own outer margins go. */
export interface RunRowCell {
	index: number;
	content: ReactNode;
}

/** One collapsed group: the summary row and, once done, the teacher's own
 *  time; open, every row flat in one rounded box with a hairline between
 *  rows, each with its own fold, like Claude's (owner, 2026-12-06: no second
 *  level of folding per agent step). Always starts collapsed. While it is the turn's live
 *  tail the header is the working status line's clay "···", the newest
 *  action in progress and the turn's time ("··· Reading notes.md 1m 12s"),
 *  like Claude's: it is then the one live row, on the same clock as the
 *  status line it stands in for, and still opens the rows. */
export function ToolRunGroup({ summary, live, liveText: action, startedAt, durationMs, outlineKeys, children }: {
	summary: RunSummary;
	/** The group is the turn's live tail. */
	live: boolean;
	/** The live header: the newest action in progress (liveActionText). */
	liveText?: string;
	/** When the turn started (ms): the live timer counts from it. */
	startedAt?: number;
	/** The teacher's own time on the finished group. */
	durationMs?: number;
	/** The session index's keys of the checks folded in here (plan #11):
	 *  a jump to one of them opens the group first. */
	outlineKeys?: string;
	children: ReactNode;
}) {
	const str = useSessionStrings();
	const locale = useAppLocale();
	const [open, setOpen] = useState(false);
	const root = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const element = root.current;
		if (!element || !outlineKeys) return;
		// Synchronous: the jump looks the row up right after dispatching.
		const reveal = () => flushSync(() => setOpen(true));
		element.addEventListener(OUTLINE_OPEN_EVENT, reveal);
		return () => element.removeEventListener(OUTLINE_OPEN_EVENT, reveal);
	}, [outlineKeys]);
	const liveText = live ? action || str.activity.Thinking : "";
	return (
		<div ref={root} data-testid="tool-run-group" data-outline-group={outlineKeys} className="my-1 w-full max-w-3xl">
			<button
				type="button"
				aria-expanded={open}
				onClick={(event) => { setOpen((v) => !v); blurAfterPointerClick(event); }}
				className="lh-run-trigger -mx-2 flex w-[calc(100%+1rem)] min-w-0 cursor-pointer select-none items-center gap-2 rounded-lg px-2 py-1 text-left text-base font-medium text-foreground/80 hover:text-foreground"
			>
				{live ? <>
					<WorkingDots />
					{/* A slow, narrow shimmer (owner, 2026-12-05: the fast wide one was too strong). */}
					<Shimmer duration={3} spread={0.4} className="min-w-0 truncate text-base">{liveText}</Shimmer>
					{startedAt !== undefined && <Elapsed since={startedAt} />}
				</> : <>
					<SummaryWords summary={summary} />
					{summary.steps > 0 && durationMs !== undefined && <span data-testid="tool-run-duration" className="shrink-0 font-normal tabular-nums text-foreground/65">{formatElapsed(durationMs, locale)}</span>}
				</> }
				<ChevronRight aria-hidden className={`lh-chevron size-3.5 shrink-0 opacity-65 ${open ? "rotate-90 opacity-90" : ""}`} />
			</button>
			{/* A row that renders nothing is an empty wrapper: hidden, and no
			    hairline for it (only a shown row after a shown row gets one). */}
			{open && (
				<div data-testid="tool-run-rows" className="lh-run-group-panel mt-2 overflow-hidden rounded-xl border [&>:not(:empty)~:not(:empty)]:border-t">
					{children}
				</div>
			)}
		</div>
	);
}

/** What the grouping reads from the plugins and the jobs; the rest of a
 *  RunContext comes from the message. */
export function useRunContextBase(): Pick<RunContext, "reserved" | "customRenderers" | "dispatched"> {
	const { snapshot } = usePlugins();
	const jobs = useContext(JobsContext);
	return {
		reserved: new Set(reservedToolRendererNames()),
		customRenderers: new Set(snapshot.toolRenderers.map((entry) => entry.renderer.toolName)),
		dispatched: (part) => pluginCallDispatched(part, jobs),
	};
}

/** A teacher message's rows with its working runs folded into groups.
 *  `rows` is chat.tsx's own rendering of each part, index-aligned with
 *  `parts`; `renderChecks` draws the teaching-assistant checks placed at a
 *  boundary (parts.length: the turn's end). */
export function ToolRunRows({ parts, rows, live, turnStartedAt, stepTime, stepCarries, sideOnly, checksAt, renderChecks, malformed, laterQuestion }: {
	parts: readonly LhViewPart[];
	rows: readonly ReactNode[];
	/** This message is the turn still streaming. */
	live: boolean;
	/** When the turn started (ms): a running group's timer counts from it,
	 *  the working status line's clock (owner, 2026-12-06). */
	turnStartedAt?: number;
	/** A saved message's step: once done, how long it took (ms). */
	stepTime?: (messageId: string) => { durationMs?: number } | undefined;
	stepCarries: RunContext["stepCarries"];
	sideOnly?: RunContext["sideOnly"];
	checksAt: (index: number) => readonly RunCheck[] | undefined;
	renderChecks: (index: number) => ReactNode;
	malformed: RunContext["malformed"];
	/** A later message holds an answered question (laterQuestionFlags). */
	laterQuestion: boolean;
}) {
	const locale = useAppLocale();
	const ctx: RunContext = {
		...useRunContextBase(),
		stepCarries, sideOnly, checksAt, malformed, laterQuestion, live,
	};
	const roles = runRoles(parts, ctx);
	const end = parts.length;
	// Outside a group: the part as chat renders it; the turn's end is its checks.
	const single = (index: number) => index === end
		? <Fragment key="end-checks">{renderChecks(end)}</Fragment>
		: rows[index];
	const item = (index: number) => ({ role: roles[index]!, part: parts[index], checks: roles[index] === "check" ? checksAt(index) : undefined });
	// A boundary inside a group is just its checks: the step hairlines go,
	// the rows stack as one list.
	const cell = (index: number): RunRowCell => ({
		index,
		content: index === end || parts[index]!.type === "step-start"
			? (roles[index] === "check" ? renderChecks(index) : null)
			: rows[index],
	});
	return <>{groupToolRuns(roles, displayOrder(parts, roles)).map((row) => {
		if (row.kind === "part") return single(row.index);
		const running = isRunningGroup(row, parts, live);
		return (
			<ToolRunGroup key={`run-${row.indices[0]}`} live={running} summary={runSummary(row.indices.map(item), false, locale)}
				liveText={running ? liveActionText(row.indices.map((index) => ({ ...item(index), index })), locale) : undefined}
				durationMs={running || row.indices.some((index) => roles[index] === "asking") ? undefined : runDurationMs(parts, row.indices, (id) => stepTime?.(id)?.durationMs)}
				startedAt={running ? turnStartedAt : undefined}
				outlineKeys={outlineKeysOf(row.indices.flatMap((index) => parts[index] ?? []))}>
				{row.indices.map(cell).map(({ index, content }) => content == null ? null : <div key={`row-${index}`} className="px-3.5 py-2.5 empty:hidden *:my-0">{content}</div>)}
			</ToolRunGroup>
		);
	})}</>;
}
