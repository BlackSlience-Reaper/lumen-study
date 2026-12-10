"use client";

import { ChevronRight } from "lucide-react";
import { Fragment, useEffect, useState } from "react";
import { AnsweredCard } from "@/components/answered-card";
import { isAnswerFresh, retireFreshAnswer } from "@/components/fresh-answers";
import type { AnsweredSetMember } from "@/components/question-set";
import { SOURCE_ATTRIBUTE } from "@/components/selection-text";
import { outlineKeyOfPart } from "@/components/session-outline-model";
import { answerVerdict, VERDICT_COLORS, VERDICTS, type Verdict } from "@/components/tool-run-groups";
import { StatusBadge } from "@/components/ui/status-badge";
import { ToolContentResponse } from "@/components/ai-elements/message";
import { cn } from "@/lib/utils";
import type { QuestionAnswerData } from "@/src/core";
import { useAnswerCardStrings } from "@/components/i18n/answer-cards";
import { MockQuizResultCard } from "@/components/mock-quiz";
import { mockQuizResult } from "@/components/mock-quiz-model";

/**
 * A QUESTION SET in the transcript (owner, 2026-12-08: "应该算在一起展示…
 * 可以缩略一些展示，点击后可展开"): the questions posed together show as one
 * card, one line per question — its number, verdict and question text —
 * each opening its full answered card underneath. Every line starts closed.
 */
export function AnsweredQuestionSet({ members, nodeTitle, onPracticeMistakes }: {
	members: readonly AnsweredSetMember[];
	/** A mock quiz's weak points name plan nodes by their titles. */
	nodeTitle?: (id: string) => string | undefined;
	/** A mock quiz's "practice these mistakes" (components/mock-quiz.tsx). */
	onPracticeMistakes?: (toolCallIds: readonly string[]) => Promise<"started" | "none">;
}) {
	const t = useAnswerCardStrings();
	// A MOCK QUIZ (finals-week plan #13): its result card heads the set.
	const mock = mockQuizResult(members, nodeTitle);
	const total = members[0]?.position.total ?? members.length;
	const verdicts = new Map<Verdict, number>();
	for (const { part } of members) {
		const verdict = answerVerdict(part.output);
		if (verdict) verdicts.set(verdict, (verdicts.get(verdict) ?? 0) + 1);
	}
	const results = VERDICTS.filter((verdict) => verdicts.has(verdict));
	return (
		<div className="lh-answered-card rounded-xl border px-2 py-2 sm:px-2.5" data-testid="answered-set">
			<div className="flex items-center gap-2 px-2 pb-1.5 pt-1 text-[13px] font-semibold uppercase tracking-wide text-foreground/75">
				{t.questionSet}
				<span data-testid="answered-set-summary" className="font-ui font-medium normal-case tracking-normal text-foreground/70">
					· {t.questionCount(total)}
					{results.length > 0 && <> · {results.map((verdict, i) => (
						<Fragment key={verdict}>
							{i > 0 && t.listSeparator}
							<span style={VERDICT_COLORS[verdict] ? { color: VERDICT_COLORS[verdict] } : undefined}>{t.verdictCount(verdicts.get(verdict)!, t.verdict[verdict])}</span>
						</Fragment>
					))}</>}
				</span>
			</div>
			{mock && <MockQuizResultCard result={mock} onPracticeMistakes={onPracticeMistakes} />}
			<ol className="flex flex-col gap-0.5">
				{members.map((member) => <SetRow key={member.part.toolCallId ?? member.position.index} member={member} />)}
			</ol>
		</div>
	);
}

/** One question's line; a click opens its full card underneath. */
function SetRow({ member }: { member: AnsweredSetMember }) {
	const t = useAnswerCardStrings();
	const { part, position } = member;
	const answer = part.output as QuestionAnswerData;
	const verdict = answerVerdict(part.output);
	const [open, setOpen] = useState(false);
	// Just submitted: the badge pops once, as the card's does.
	const [fresh] = useState(() => isAnswerFresh(part.toolCallId));
	useEffect(() => {
		if (!fresh) return;
		const timer = setTimeout(() => retireFreshAnswer(part.toolCallId), 2500);
		return () => clearTimeout(timer);
	}, [fresh, part.toolCallId]);
	const source = part.sourceMessageId ? { [SOURCE_ATTRIBUTE]: part.sourceMessageId } : {};
	return (
		<li data-testid="answered-set-row" data-verdict={verdict ?? undefined} data-outline-key={outlineKeyOfPart(part)}>
			<button
				type="button"
				aria-expanded={open}
				aria-label={t.setRow(position.index, verdict ? t.verdict[verdict] : null)}
				onClick={() => setOpen((v) => !v)}
				className="lh-disclosure-toggle flex w-full cursor-pointer select-none items-center gap-2.5 rounded-lg px-2 py-1.5 text-left"
			>
				<ChevronRight aria-hidden className={cn("lh-chevron size-3.5 shrink-0 text-foreground/60", open && "rotate-90")} />
				<span className="w-4 shrink-0 text-center font-ui text-[13px] font-semibold tabular-nums text-foreground/65">{position.index}</span>
				{verdict && (
					<StatusBadge
						text={t.verdict[verdict]}
						color={VERDICT_COLORS[verdict]}
						className={cn("shrink-0", fresh && "lh-badge-pop")}
					/>
				)}
				<span data-testid="answered-set-question" className="line-clamp-1 min-w-0 flex-1 text-[15px] text-foreground/90" {...source}>
					<ToolContentResponse className="inline [font-size:inherit]! [line-height:inherit]! [&_p]:inline [&_p]:m-0">{answer.questionText}</ToolContentResponse>
				</span>
			</button>
			{open && (
				<div data-testid="answered-set-card" className="lh-disclosure-reveal mb-2 ml-7 mt-1.5">
					<AnsweredCard answer={answer} input={part.input} toolCallId={part.toolCallId} sourceMessageId={part.sourceMessageId} setPosition={position} />
				</div>
			)}
		</li>
	);
}
