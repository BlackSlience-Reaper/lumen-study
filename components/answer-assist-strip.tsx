"use client";

import type { ReactNode } from "react";
import { ToolContentResponse } from "@/components/ai-elements/message";
import { MathPathText } from "@/components/math-field";
import type { ChallengeAttempt, QuestionAssistAnswer } from "@/src/core";
import { SOURCE_ATTRIBUTE } from "@/components/selection-text";
import { useQuestionDockStrings } from "@/components/i18n/question-dock";

/** One earlier answer, as short as it can be said: the option letters he
 *  saw (labels when the options carry no letters), "I don't know", or his
 *  typed words. */
function AttemptAnswer({ answer, letterOf }: { answer: QuestionAssistAnswer; letterOf?: (index: number) => string | undefined }) {
	const t = useQuestionDockStrings();
	if (answer.dontKnow) return <span>{t.attempts.dontKnow}</span>;
	if (answer.answers?.length) {
		const letters = answer.answers.map((a) => letterOf?.(a.index));
		if (letters.every(Boolean)) return <span data-testid="challenge-attempt-letters">{letters.join(", ")}</span>;
		return (
			<span className="inline-flex flex-wrap gap-x-1">
				{answer.answers.map((a, i) => (
					<ToolContentResponse key={a.value} className="inline [&>p:first-child]:inline [&>p:first-child]:m-0">{`${a.label}${i < answer.answers!.length - 1 ? ";" : ""}`}</ToolContentResponse>
				))}
			</span>
		);
	}
	return <span>“<MathPathText text={answer.text ?? ""} />”</span>;
}

/** The grader's sentence on a typed answer: markdown and math like a hint,
 *  in the surrounding text's own font and size (the important flags beat the
 *  unlayered prose rule). */
export function GraderFeedback({ children }: { children: string }) {
	return (
		<ToolContentResponse className="inline [font-family:inherit]! [font-size:inherit]! [line-height:inherit]! [&>p:first-child]:inline [&>p:first-child]:m-0">{children}</ToolContentResponse>
	);
}

/**
 * A challenge's earlier wrong attempts, oldest first: what he answered, the
 * grader's sentence on a typed answer, and the hint he was shown after it.
 * The live dock (with its notice row as children) and the answered card
 * both render it, full width and outside the adaptive layout's measured
 * parts. Renders nothing when there is nothing to show.
 */
export function AnswerAssistStrip({ attempts, letterOf, children, className, sourceMessageId }: {
	attempts: readonly ChallengeAttempt[];
	/** The displayed letter of a one-based option position (none for unlettered options). */
	letterOf?: (index: number) => string | undefined;
	/** A row under the attempts (the dock's checking or failure notice). */
	children?: ReactNode;
	className?: string;
	/** The answered card only: the grader's sentence and the hint become
	 *  citable text of this tutor message (his own attempts do not). */
	sourceMessageId?: string;
}) {
	const t = useQuestionDockStrings();
	if (attempts.length === 0 && !children) return null;
	const source = sourceMessageId ? { [SOURCE_ATTRIBUTE]: sourceMessageId } : {};
	return (
		<div data-testid="challenge-attempts" className={className ?? "border-t border-border/70 px-4 py-2.5 text-[14.5px]"}>
			{attempts.length > 0 && (
				<ol className="flex flex-col gap-2.5">
					{attempts.map((attempt, i) => (
						<li key={`${attempt.at}-${i}`} data-testid="challenge-attempt">
							<div className="flex flex-wrap items-baseline gap-x-1.5 text-[14.5px]">
								<span className="text-[12.5px] font-semibold uppercase tracking-wide text-foreground/72">{t.attempts.attempt(i + 1)}</span>
								<span className="text-foreground/50">·</span>
								<AttemptAnswer answer={attempt.answer} letterOf={letterOf} />
								<span className="text-[13px] font-medium text-error">{t.attempts.notCorrect}</span>
							</div>
							{attempt.feedback && <div data-testid="challenge-attempt-feedback" className="mt-1 text-[14px] leading-relaxed text-foreground/85" {...source}><GraderFeedback>{attempt.feedback}</GraderFeedback></div>}
							{attempt.hint && (
								<div data-testid="challenge-attempt-hint" className="mt-1 text-[14.5px] leading-relaxed text-foreground/90">
									<span className="mr-1 font-semibold text-foreground/80">{t.attempts.hint}</span>
									<span {...source}><ToolContentResponse className="inline [font-size:inherit]! [line-height:inherit]! [&>p:first-child]:inline [&>p:first-child]:m-0">{attempt.hint}</ToolContentResponse></span>
								</div>
							)}
						</li>
					))}
				</ol>
			)}
			{children}
		</div>
	);
}
