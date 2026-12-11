"use client";

import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { SetMemberState } from "@/components/question-set";
import { useQuestionDockStrings } from "@/components/i18n/question-dock";

/** The set's header: "‹ 2 / 4 ›" and one dot per question (bright once it
 *  has an answer, faint when skipped). A mock quiz flags dots in the
 *  warning color and puts its controls at the right (`trailing`). */
export function QuestionSetNav({ index, states, onGo, disabled = false, flagged, trailing }: {
	/** The shown question, 0-based. */
	index: number;
	states: readonly SetMemberState[];
	onGo: (index: number) => void;
	disabled?: boolean;
	/** A mock quiz: which questions he flagged as unsure. */
	flagged?: readonly boolean[];
	/** A mock quiz: the flag, the clock and the hand-in. */
	trailing?: ReactNode;
}) {
	const t = useQuestionDockStrings();
	const total = states.length;
	return (
		<div data-testid="question-set-nav" className="flex items-center gap-2 px-4 pt-2 font-ui text-xs text-muted-foreground">
			<button
				type="button"
				aria-label={t.setNav.previous}
				data-testid="question-set-prev"
				disabled={disabled || index === 0}
				onClick={() => onGo(index - 1)}
				className="rounded p-0.5 hover:bg-accent disabled:opacity-40"
			>
				<ChevronLeftIcon className="size-3.5" />
			</button>
			<span data-testid="question-set-position" className="tabular-nums">{index + 1} / {total}</span>
			<button
				type="button"
				aria-label={t.setNav.next}
				data-testid="question-set-next"
				disabled={disabled || index === total - 1}
				onClick={() => onGo(index + 1)}
				className="rounded p-0.5 hover:bg-accent disabled:opacity-40"
			>
				<ChevronRightIcon className="size-3.5" />
			</button>
			<span className="ml-1 flex items-center gap-1.5">
				{states.map((state, i) => (
					<button
						key={i}
						type="button"
						aria-label={t.setNav.dot(i + 1, t.setNav.state[state]) + (flagged?.[i] ? ` · ${t.setNav.flagged}` : "")}
						aria-current={i === index ? "step" : undefined}
						data-testid="question-set-dot"
						data-state={state}
						data-flagged={flagged?.[i] || undefined}
						disabled={disabled || i === index}
						onClick={() => onGo(i)}
						className={cn(
							"size-2 rounded-full transition-colors",
							state === "answered" || state === "locked" ? "bg-primary" : state === "skipped" ? "bg-muted-foreground/15" : "bg-muted-foreground/40",
							i === index && "ring-2 ring-primary/30 ring-offset-1 ring-offset-background",
						)}
						style={flagged?.[i] ? { backgroundColor: "var(--lh-warning)" } : undefined}
					/>
				))}
			</span>
			{trailing}
		</div>
	);
}

/** A question the dock cannot reopen as a form: a checked numeric answer
 *  or challenge (locked, its result shows) or a skipped one. */
export function QuestionSetHeldView({ state, card, last, othersReady, busy, checking = false, onPrimary, onUnskip }: {
	state: "locked" | "skipped";
	/** The checked answer's card (locked). */
	card?: ReactNode;
	last: boolean;
	othersReady: boolean;
	busy: boolean;
	/** Submit all is checking the set's numeric answers. */
	checking?: boolean;
	onPrimary: () => void;
	onUnskip: () => void;
}) {
	const t = useQuestionDockStrings();
	return (
		<div data-testid="question-set-held" data-state={state} className="px-4 pb-3 pt-2">
			{state === "locked" ? card : (
				<p className="py-2 text-sm text-muted-foreground">{t.setNav.youSkipped}</p>
			)}
			<div className="mt-2 flex items-center justify-end gap-2">
				{state === "skipped" && (
					<Button type="button" variant="ghost" data-testid="question-set-unskip" onClick={onUnskip} className="h-9 rounded-[6px] px-3 text-sm">
						{t.setNav.answerIt}
					</Button>
				)}
				<Button
					type="button"
					data-testid="question-set-primary"
					disabled={busy || (last && !othersReady)}
					onClick={onPrimary}
					className="h-9 rounded-[6px] px-3.5 text-sm font-medium"
				>
					{checking ? t.checking : last ? t.submitAll : t.next}
				</Button>
			</div>
		</div>
	);
}
