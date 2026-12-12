"use client";

/**
 * Explanations in parts (core/segments.ts): under the part the teacher
 * paused after, 继续 and the teacher's own quick replies; under a teaching
 * turn that ended without a pause, 继续 alone (the fallback); between parts,
 * a faint divider where the learner continued. Enter on an empty composer
 * continues too (chat.tsx). Once anything is sent the offer is gone and the
 * buttons go away.
 */

import { cn } from "@/lib/utils";
import { useSessionStrings } from "@/components/i18n/session";

export function SegmentPauseOffer({ replies, disabled, onContinue, onReply }: {
	replies: readonly string[];
	disabled?: boolean;
	onContinue: () => void;
	/** A reply goes as the learner's own message. */
	onReply: (text: string) => void;
}) {
	const str = useSessionStrings();
	const chip = "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 font-ui text-sm transition-colors disabled:pointer-events-none disabled:opacity-50";
	return (
		<div data-testid="segment-pause" className="mt-1 mb-2 flex flex-wrap items-center gap-2">
			<button
				type="button"
				data-testid="segment-continue"
				disabled={disabled}
				onClick={onContinue}
				className={cn(chip, "border-border bg-card font-medium text-foreground hover:bg-muted")}
			>
				{str.continueSegment}
				<span aria-hidden="true" className="text-xs text-muted-foreground">↵</span>
			</button>
			{replies.map((reply, index) => (
				<button
					key={`${index}-${reply}`}
					type="button"
					data-testid="segment-reply"
					disabled={disabled}
					onClick={() => onReply(reply)}
					className={cn(chip, "border-border/70 text-muted-foreground hover:bg-muted hover:text-foreground")}
				>
					{reply}
				</button>
			))}
		</div>
	);
}

/** Where the learner continued: a faint rule between two parts. */
export function SegmentDivider() {
	return <div aria-hidden="true" data-testid="segment-divider" className="my-6 border-t border-border/40" />;
}
