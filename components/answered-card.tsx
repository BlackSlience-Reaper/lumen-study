"use client";

import { QuestionAttachmentList } from "@/components/question-attachments";
import { ChevronRight } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ConfidenceRail } from "@/components/confidence-rail";
import { GlyphMark, markDrawMs, type MarkKind } from "@/components/ui/glyph-mark";
import { isAnswerFresh, retireFreshAnswer } from "@/components/fresh-answers";
import { StatusBadge } from "@/components/ui/status-badge";
import { SubmittedImages } from "./submitted-images";
import { ThinkingBlock } from "@/components/thinking-block";
import { FilledTemplate } from "@/components/template-fill";
import { useDisclosure } from "@/components/disclosure-store";
import { PathText } from "@/components/file-path-chip";
import { MathPathText } from "@/components/math-field";
import { cn } from "@/lib/utils";
import { ToolContentResponse } from "@/components/ai-elements/message";
import type { QuestionAnswerData, QuestionHintSnapshot } from "@/src/core";
import { answeredOptionLetters, answerForPresentation, parseAskInput, parseExplainInput, parseQuizInput } from "@/src/core";
import { AnswerAssistStrip, GraderFeedback } from "@/components/answer-assist-strip";
import { useAppearance } from "@/components/settings/appearance";
import { questionCardLabel, questionCardStandIn } from "@/components/question-dock";
import {
	ANSWER_COLUMN_INSET_CSS,
	COLUMN_GAP_CSS,
	layoutFontKey,
	questionCardGeometry,
	rootRem,
} from "@/components/question-layout";
import { useQuestionLayout, type QuestionLayoutRequest } from "@/components/use-question-layout";
import { SOURCE_ATTRIBUTE } from "@/components/selection-text";
import { useAppLocale } from "@/components/app-locale";
import { answerCardStrings, useAnswerCardStrings } from "@/components/i18n/answer-cards";

/** Marks the teacher's side of an answered question as quotable text of its
 *  message (owner, 2026-12-04): the transcript's Cite / Ask toolbar reads
 *  these like the prose around the card. His own answers carry no mark. */
type SourceMark = { [SOURCE_ATTRIBUTE]?: string };
const sourceMark = (messageId: string | undefined): SourceMark => (messageId ? { [SOURCE_ATTRIBUTE]: messageId } : {});

/** The nearest scrolling ancestor (the transcript), for "near the screen". */
function scrollParent(el: HTMLElement): HTMLElement | null {
	for (let p = el.parentElement; p; p = p.parentElement) {
		if (/(auto|scroll)/.test(getComputedStyle(p).overflowY)) return p;
	}
	return null;
}

/** "Hints used (n)": the hints he was given on this question, collapsed.
 *  Plain local state: not one of the Mod+T / Mod+Y / Appearance disclosures. */
function HintsUsed({ hints, source }: { hints: QuestionHintSnapshot[]; source: SourceMark }) {
	const t = useAnswerCardStrings();
	const [open, setOpen] = useState(false);
	return (
		<div className="mt-2.5" data-testid="hints-used">
			<button
				type="button"
				aria-expanded={open}
				onClick={() => setOpen((v) => !v)}
				className="lh-disclosure-toggle -ml-1.5 inline-flex cursor-pointer select-none items-center gap-1.5 rounded-md px-1.5 py-1 text-[13.5px] font-medium text-foreground/78 hover:text-foreground"
			>
				<ChevronRight aria-hidden className={cn("lh-chevron size-3.5 opacity-75", open && "rotate-90 opacity-100")} />
				<span>{open ? t.hideHints : t.hintsUsed(hints.length)}</span>
			</button>
			{open && (
				<ol className="lh-why-box lh-disclosure-reveal mt-2 flex flex-col gap-2 rounded-lg px-3.5 py-2.5 text-[14.5px] leading-[1.65]">
					{hints.map((hint, i) => (
						<li key={`${hint.at}-${i}`} data-testid="used-hint">
							<span className="mr-1 font-semibold text-foreground">{t.hintLabel(i + 1)}</span>
							<span {...source}><ToolContentResponse className="inline [font-size:inherit]! [line-height:inherit]! [&>p:first-child]:inline [&>p:first-child]:m-0">{hint.text}</ToolContentResponse></span>
						</li>
					))}
				</ol>
			)}
		</div>
	);
}

/**
 * Static rendering of an answered question (tool part in `output-available`).
 *
 * Quiz answers are GRADED: ✓/✗ marks, the correct answers, and the
 * explanation. Ask answers are NOT graded — a plain record of what was said.
 * (The v1 bug this pins: ask answers must never get quiz grading UI.)
 * Explain answers are graded by the MODEL in its next reply, not by the
 * client — the card reveals his answer, the committed correct answer, and
 * the explanation, with NO verdict chips (owner ruling 2026-09-27). The
 * exceptions are the answers the question helper graded (a numeric answer,
 * a free-answer challenge): they show its verdict and sentence, or that
 * nobody graded them. A challenge also lists its earlier attempts.
 */
export function AnsweredCard({ answer: savedAnswer, input, toolCallId, sourceMessageId, setPosition }: {
	answer: QuestionAnswerData;
	input?: unknown;
	toolCallId?: string;
	/** The tutor message that asked the question: makes the card's teacher text citable. */
	sourceMessageId?: string;
	/** Its place in a question set posed together ("Question 2 of 4"). */
	setPosition?: { index: number; total: number } | null;
}) {
	const locale = useAppLocale();
	const t = answerCardStrings(locale);
	const setLabel = setPosition ? <span data-testid="question-set-label" className="font-ui text-[13px] font-medium normal-case tracking-normal text-foreground/70">{t.questionOf(setPosition.index, setPosition.total)}</span> : null;
	const answer = answerForPresentation(savedAnswer, input);
	// The question's fill-in form: its submitted text shows as the filled form.
	const rawTemplate = (input as { thinkingTemplate?: unknown } | undefined)?.thinkingTemplate;
	const template = typeof rawTemplate === "string" && rawTemplate.trim() ? rawTemplate : undefined;
	const typedAnswer = (text: string) => template ? <FilledTemplate template={template} text={text} fallback={<>“<MathPathText text={text} />”</>} /> : <>“<MathPathText text={text} />”</>;
	const source = sourceMark(sourceMessageId);
	const optionLetters = answeredOptionLetters(savedAnswer, input);
	const [whyOpen, setWhyOpen] = useDisclosure("why"); // the tucked explanation (predictions, owner 2026-10-03)
	// Just submitted: the grading animates once (owner, 2026-12-05).
	const [fresh] = useState(() => isAnswerFresh(toolCallId));
	useEffect(() => {
		if (!fresh) return;
		const timer = setTimeout(() => retireFreshAnswer(toolCallId), 2500);
		return () => clearTimeout(timer);
	}, [fresh, toolCallId]);

	// ADAPT QUESTION LAYOUT on the record (owner, session-appearance-layout):
	// an answered question gets two columns exactly when its question card
	// did — the same solver, measured on a stand-in of the question card
	// (questionCardStandIn) built from this card's own rendered markdown,
	// at the same reference width. The card stays full transcript width:
	// the answer column keeps the question card's width, the question takes
	// the rest. Measured once, the first time the card nears the screen.
	const { appearance } = useAppearance();
	const cardRef = useRef<HTMLDivElement>(null);
	const questionColRef = useRef<HTMLDivElement>(null);
	const questionTextRef = useRef<HTMLDivElement>(null);
	const detailsRef = useRef<HTMLDivElement>(null);
	const optionsRef = useRef<HTMLDivElement>(null);
	const adaptable = appearance.adaptiveQuestions && !!toolCallId && !answer.dismissed && !answer.aside
		&& (answer.kind === "quiz" || answer.kind === "ask") && (answer.options?.length ?? 0) > 0;
	const [near, setNear] = useState(false);
	const [cardInner, setCardInner] = useState(0);
	const [rem, setRem] = useState(16);
	useEffect(() => {
		const card = cardRef.current;
		if (!adaptable || near || !card) return;
		const io = new IntersectionObserver((entries) => {
			if (entries.some((e) => e.isIntersecting)) setNear(true);
		}, { root: scrollParent(card), rootMargin: "100% 0px" });
		io.observe(card);
		return () => io.disconnect();
	}, [adaptable, near]);
	useEffect(() => {
		const card = cardRef.current;
		if (!adaptable || !near || !card) return;
		// The card's inner width (its padding included, borders not) is the
		// question card's budget in the dock: the same transcript width.
		const measure = () => {
			setCardInner(card.clientWidth);
			setRem(rootRem(card.ownerDocument));
		};
		measure();
		const ro = new ResizeObserver(measure);
		ro.observe(card);
		return () => ro.disconnect();
	}, [adaptable, near]);
	const fontKey = layoutFontKey(appearance);
	const geometry = questionCardGeometry(rem);
	const request: QuestionLayoutRequest | null = adaptable && near && cardInner > 0
		? { available: cardInner, base: geometry.base, floor: geometry.floor, key: fontKey }
		: null;
	const multiSelect = (answer.kind === "quiz" ? parseQuizInput(input)?.multiSelect : parseAskInput(input)?.multiSelect) ?? false;
	const label = questionCardLabel(answer.tool, answer.kind, answer.questionType, answer.format, locale);
	// The question helper's part: a challenge's attempts, its give-up, a grade.
	const assist = savedAnswer.assist;
	const attemptsStrip = assist?.attempts?.length
		? <AnswerAssistStrip attempts={assist.attempts} letterOf={(index) => optionLetters.get(index)} className="mt-3.5 border-t border-border/70 pt-3 text-[14.5px]" sourceMessageId={sourceMessageId} />
		: null;
	const layout = useQuestionLayout({
		cacheId: `answered|${toolCallId ?? ""}`,
		request,
		identity: toolCallId,
		live: () => {
			const card = cardRef.current;
			const question = questionColRef.current;
			const text = questionTextRef.current;
			if (!card || !question || !text) return null;
			return { root: card, question, options: optionsRef.current, observe: [text, detailsRef.current, optionsRef.current] };
		},
		parts: (live) => {
			const labels = [...(live.options?.querySelectorAll<HTMLElement>("[data-answered-option-label]") ?? [])];
			const standIn = questionCardStandIn(live.root.ownerDocument, {
				label,
				kind: answer.kind === "quiz" ? "quiz" : "ask",
				multiSelect,
				question: questionTextRef.current!,
				context: detailsRef.current,
				options: labels,
				optionLetters: answer.options?.map(({ index }) => optionLetters.get(index)),
			}, locale);
			return { root: live.root, ...standIn, media: { question: live.question, options: live.options } };
		},
	});
	const columns = layout?.kind === "columns" ? layout : null;
	const columnStyle: CSSProperties | undefined = columns
		? { gridTemplateColumns: `minmax(0, 1fr) calc(${columns.answer}px - ${ANSWER_COLUMN_INSET_CSS})`, columnGap: COLUMN_GAP_CSS }
		: undefined;

	if (answer.dismissed) {
		return (
			<div className="lh-answered-card rounded-xl border p-4 text-[14.5px] text-foreground/80">
				{setLabel && <div className="mb-1.5">{setLabel}</div>}
				<span className="font-medium text-foreground" {...source}>{answer.questionText}</span>{t.skippedSuffix}
				{attemptsStrip}
				{answer.hints?.length ? <HintsUsed hints={answer.hints} source={source} /> : null}
			</div>
		);
	}

	// A paused question (he stopped to ask the teacher): no key, options,
	// verdict or confidence — never in the record, never on the card.
	if (answer.aside) {
		return (
			<div className="lh-answered-card rounded-xl border p-4 text-[14.5px] text-foreground/80" data-testid="paused-card">
				{setLabel && <div className="mb-1.5">{setLabel}</div>}
				<span className="font-medium text-foreground" {...source}>{answer.questionText}</span>{t.pausedSuffix(answer.aside.role === "asked")}
				{answer.hints?.length ? <HintsUsed hints={answer.hints} source={source} /> : null}
			</div>
		);
	}

	const isQuiz = answer.kind === "quiz";
	const isExplain = answer.kind === "explain";
	const gaveUp = assist?.gaveUp === true;
	const grade = assist?.grade;
	const graded = grade && !("error" in grade) ? grade : undefined;
	// Hints he used on a challenge: after misses and asked for.
	const hintCount = (assist?.attempts ?? []).filter((attempt) => attempt.hint).length + (answer.hints?.length ?? 0);
	// A numeric question reveals its committed value; the worked answer is its why.
	const finalAnswer = isExplain && answer.format === "numeric" ? (parseExplainInput(input) as { finalAnswer?: string } | undefined)?.finalAnswer?.trim() : undefined;
	const selectedIdx = new Set(answer.answers.map((a) => a.index));
	const correctIdx = new Set(answer.correctIndices ?? []);
	// The marking order when it animates: his own choices first, then the
	// right answers he missed, one after another; the badge pops last.
	const MARK_STEP_MS = 120;
	const markDelay = new Map<number, number>();
	let markEnd = 0;
	const explainMark: MarkKind | undefined = isExplain && typeof answer.correct === "boolean" && !gaveUp && !answer.dontKnow && answer.text
		? (answer.correct ? "check" : "x") : undefined;
	if (fresh) {
		const marked = isQuiz ? [
			...(answer.options ?? []).filter((opt) => selectedIdx.has(opt.index)),
			...(answer.options ?? []).filter((opt) => !selectedIdx.has(opt.index) && correctIdx.has(opt.index)),
		] : [];
		for (const opt of marked) {
			markDelay.set(opt.index, markEnd);
			markEnd += markDrawMs(correctIdx.has(opt.index) ? "check" : "x") + MARK_STEP_MS;
		}
		if (explainMark) markEnd = markDrawMs(explainMark) + MARK_STEP_MS;
	}
	const pop = fresh ? { className: "lh-badge-pop", style: { "--lh-pop-delay": `${markEnd}ms` } as CSSProperties } : {};
	// The question's own context rides the ORIGINAL CALL, not the answer
	// snapshot (owner, 2026-10-12): the details line — and, for ask
	// questions, option descriptions — re-render from the persisted
	// arguments, so every existing transcript shows them too. The lean
	// snapshot (what the model sees, compactAnswerForModel) is untouched;
	// any parse failure or absent input renders exactly the older card.
	const askInput = answer.kind === "ask" ? parseAskInput(input) : undefined;
	const parsedDetails = askInput?.details ?? (answer.kind === "quiz" ? parseQuizInput(input)?.details : undefined);
	const descByIndex = new Map((askInput?.options ?? []).map((o, i) => [i + 1, o.description]));
	const cardVerdict = gaveUp
		? "showed"
		: (isQuiz || (isExplain && typeof answer.correct === "boolean"))
			? (answer.dontKnow ? "dont-know" : answer.correct ? "correct" : "incorrect")
			: undefined;

	return (
		<>
		{/* The reading channel LIFTED (owner round, 2026-10-05): thoughts
		    captured while reading are chronologically PRIOR to the question —
		    rendered as its own user-side block ABOVE the card, the unified
		    ThinkingBlock, instead of an inset inside the answer. Same muted
		    rail as before; the label is now plain "Your thinking". */}
		{(answer.readingThinking || answer.images?.readingThinking?.length) && (
			<ThinkingBlock testId="reading-thinking-block" label={t.yourThinking} text={answer.readingThinking ?? ""} images={answer.images?.readingThinking} />
		)}
		{/* [&>*:last-child]:mb-0 (owner round, 2026-10-07): on ask cards the
		    thinking row is the last child — its my-3 stacked with the card's
		    p-4 into a 28px void below (12px above); the card's own padding is
		    the bottom rhythm when a row ends the card. */}
		<div
			ref={cardRef}
			className="lh-answered-card rounded-xl border p-4 sm:p-5 text-card-foreground [&>*:last-child]:mb-0"
			data-testid="answered-card"
			data-question-layout={columns ? "columns" : "stacked"}
			data-verdict={cardVerdict}
		>
			{/* Two columns (Adapt question layout): question left; options,
			    confidence and the answer right, centered; everything else full
			    width below. Stacked, the wrappers are display: contents — the
			    card is exactly the stacked one. */}
			<div className={columns ? "grid" : "contents"} style={columnStyle}>
			<div ref={questionColRef} className={columns ? "min-w-0 [&>*:last-child]:mb-0" : "contents"}>
			<div className="mb-2 flex items-center gap-2.5 text-[13px] font-semibold uppercase tracking-wide text-foreground/75">
				{/* The tool's OWN name first (owner 2026-10-09): probe-phase
			    cards label Probe/Recall — the phase boundary visible in the
			    transcript. No `tool` on old records: kind labels as before. */}
				{label}
				{gaveUp ? (
					<StatusBadge text={t.verdict["showed answer"]} />
				) : (isQuiz || (isExplain && typeof answer.correct === "boolean")) &&
					(answer.dontKnow ? (
						<StatusBadge text={t.verdict["didn't know"]} />
					) : answer.correct ? (
						<StatusBadge text={answer.questionType === "challenge" && hintCount > 0 ? t.correctWithHints(hintCount) : t.verdict.correct} color="var(--lh-success)" {...pop} />
					) : (
						<StatusBadge text={t.verdict.incorrect} color="var(--lh-error)" {...pop} />
					))}
				{setLabel && <span className="ml-auto">{setLabel}</span>}
			</div>
			{/* The question's attachments (owner 2026-12-02): above its text,
			    re-rendered from the original call and the session's snapshots. */}
			{toolCallId && <QuestionAttachmentList toolCallId={toolCallId} input={input} variant="answered" sourceMessageId={sourceMessageId} />}
			<div ref={questionTextRef} className="mb-3.5 text-[16px] font-medium leading-[1.6] text-foreground [&_.lh-prose]:text-[16px] [&_.lh-prose]:leading-[1.6]" {...source}>
				<ToolContentResponse>{answer.questionText}</ToolContentResponse>
			</div>
			{parsedDetails && (
				// The details line, same paint as the pending dock (owner,
				// 2026-10-12): full markdown, LaTeX included.
				<div ref={detailsRef} className="mb-3 text-[14.5px] leading-relaxed text-foreground/78" {...source}>
					<ToolContentResponse>{parsedDetails}</ToolContentResponse>
				</div>
			)}
			</div>
			<div className={columns ? "flex min-w-0 flex-col justify-center" : "contents"}>

			{((answer.options?.length ?? 0) > 0 || answer.other) && (
				<div ref={optionsRef} className="flex flex-col gap-2 text-[15px]">
					{answer.options?.map((opt) => {
						const sel = selectedIdx.has(opt.index);
						const key = isQuiz && correctIdx.has(opt.index);
						const letter = optionLetters.get(opt.index);
						const delay = markDelay.get(opt.index);
						return (
							<div
								key={opt.index}
								className={cn(
									"flex items-center gap-2.5 rounded-lg border border-border/80 px-3.5 py-2 transition-colors",
									sel && key && "border-success/65 bg-success/12",
									sel && !key && isQuiz && "border-error/65 bg-error/12",
									sel && !isQuiz && "border-primary bg-accent",
									!sel && key && "border-success/50 bg-success/[0.05]",
									delay !== undefined && "lh-answer-tint",
								)}
								style={delay !== undefined ? { "--lh-tint-delay": `${delay + 160}ms` } as CSSProperties : undefined}
							>
								{letter && <span data-option-letter={letter} className="w-3.5 shrink-0 text-center text-[13px] font-semibold text-foreground/65">{letter}</span>}
								{isQuiz && (
									// Zapf-Dingbats-derived SVG outlines — the exact LaTeX \ding{51}/
									// \ding{55} hand-drawn shapes (owner, round 6); see ui/glyph-mark.
									<span
										aria-hidden
										data-mark={sel && key ? "check" : sel && !key ? "x" : !sel && key ? "check" : undefined}
										className={cn(
											"flex shrink-0 items-center",
											sel && key && "text-success",
											sel && !key && "text-error",
											!sel && key && "text-success",
										)}
									>
										{/* Owner round 8: a touch smaller than the text (size-4→size-3.5,
											   ≈14px vs the 16px row) while centered. */}
										{(key || sel) && <GlyphMark kind={key ? "check" : "x"} className="size-4" drawDelayMs={delay} />}
									</span>
								)}
								<span data-answered-option-label="" className={cn(sel || key ? "text-foreground" : "text-foreground/75")} {...source}>
									<ToolContentResponse>{opt.label}</ToolContentResponse>
									{descByIndex.get(opt.index) && (
										// Ask-option subtext (owner, 2026-10-12): same markdown path
										// as the pending dock — LaTeX included. Quiz options carry
										// none (owner ruling 2026-09-26); the map stays empty for them.
										<ToolContentResponse className="lh-prose block text-[13.5px] text-foreground/72">
											{descByIndex.get(opt.index)}
										</ToolContentResponse>
									)}
								</span>
							</div>
						);
					})}
					{/* The learner's own typed option is an OPTION — same container,
					    same selected styling as its siblings, not a loose quote
					    floating outside the list. Quotes keep the learner's words. */}
					{answer.other && (
						<div
							data-testid="answered-other"
							className="flex items-center gap-2 rounded-lg border border-primary bg-accent px-3.5 py-2 text-foreground"
						>
							<span>“<PathText text={answer.other} />”</span>
						</div>
					)}
				</div>
			)}

			{answer.text && (explainMark ? (
				// A graded typed answer carries its verdict mark, like a quiz option (owner, 2026-12-05).
				<div className="mt-2.5 flex items-start gap-2.5">
					<span aria-hidden data-mark={explainMark} className={cn("flex h-[1lh] shrink-0 items-center", explainMark === "check" ? "text-success" : "text-error")}>
						<GlyphMark kind={explainMark} className="size-4" drawDelayMs={fresh ? 0 : undefined} />
					</span>
					<div className="lh-prose min-w-0 whitespace-pre-wrap text-[15.5px] font-medium leading-[1.6] text-foreground">{typedAnswer(answer.text)}</div>
				</div>
			) : <div className="lh-prose mt-2.5 whitespace-pre-wrap text-[15.5px] leading-[1.6] text-foreground">{typedAnswer(answer.text)}</div>)}
			{graded?.feedback && <div data-testid="grader-feedback" className="mt-2.5 text-[14.5px] leading-[1.65] text-foreground/90" {...source}><GraderFeedback>{graded.feedback}</GraderFeedback></div>}
			{grade && "error" in grade && <div data-testid="not-graded" className="mt-2 text-[13px] text-foreground/70">{t.notGraded}</div>}
			<SubmittedImages images={answer.images?.answer} />

			{/* The confidence record (owner round 6): the slider's rail, disc
			    removed — the missing handle itself says "this is a record, not a
			    control". Same paint, same ticks, same ramp, same % read-out as the
			    live dock. Quiz answers only, and only when a confidence exists:
			    "I don't know" sent none (its slider was grayed out), explain and
			    ask never had one, and records from before the feature carry no
			    field — nothing to show, nothing rendered. */}
			{isQuiz && answer.confidence != null && (
				<div className="mt-3.5 flex items-center gap-3" data-testid="answered-confidence">
					<ConfidenceRail value={answer.confidence} className="min-w-0 flex-1" />
					{/* Sized for "100%", shorter values centered (as on the question card). */}
					<span className="w-[4ch] shrink-0 text-center font-mono text-[14px] tabular-nums text-foreground/80">
						{answer.confidence}%
					</span>
				</div>
			)}
			{answer.dontKnow && isQuiz && (
				<div className="mt-2.5 text-[14.5px] text-foreground/80">{t.answeredDontKnow}</div>
			)}
			</div>
			</div>

			{attemptsStrip}

			{((answer.thinking ?? answer.note) || answer.images?.thinking?.length) && (
				/* The SAME unified row (owner round, 2026-10-05): the quiz answer's
				    thinking is the identical collapsible ThinkingBlock — one
				    geometry, but NO band on the card (owner round five, 2026-10-07:
				    the accent lift read too light); rail only, heights identical. */
				<ThinkingBlock
					testId="your-thinking"
					label={t.yourThinking}
					text={answer.thinking ?? answer.note ?? ""}
					images={answer.images?.thinking}
					inCard
					template={template}
				/>
			)}

			{isQuiz && answer.explanation && (
				/* The TUCKED explanation — ALL questions (owner, 2026-10-07): the
				   verdict shows, the explanation sits behind the Why toggle —
				   viewable, never center stage, unless Appearance → Start
				   expanded opens it. Identical to the prediction pattern it
				   generalizes (owner, 2026-10-03). */
				<div className="mt-3" data-testid="tucked-explanation">
					<button
						type="button"
						aria-expanded={whyOpen}
						onClick={() => setWhyOpen((v) => !v)}
						className="lh-disclosure-toggle -ml-1.5 inline-flex cursor-pointer select-none items-center gap-1.5 rounded-md px-1.5 py-1 text-[13.5px] font-medium text-foreground/78 hover:text-foreground"
					>
						<ChevronRight aria-hidden className={cn("lh-chevron size-3.5 opacity-75", whyOpen && "rotate-90 opacity-100")} />
						<span>{whyOpen ? t.hideWhy : t.why}</span>
					</button>
					{whyOpen && (
						<div className="lh-why-box lh-disclosure-reveal mt-2 rounded-lg px-3.5 py-2.5 text-[14.5px] leading-[1.68]">
							<span className="font-semibold text-foreground">{t.whyLabel}</span>
							{/* Keep the first paragraph beside the label, not every paragraph:
							   later paragraphs must retain their recovered document structure. */}
							<span {...source}><ToolContentResponse className="inline [font-size:inherit]! [line-height:inherit]! [&>p:first-child]:inline [&>p:first-child]:m-0">{answer.explanation}</ToolContentResponse></span>
						</div>
					)}
				</div>
			)}

			{/* The explain reveal (owner ruling 2026-09-27): the committed answer
			    — one field, reasoning included — shown on submit; no verdict,
			    the model's next reply IS the grading. */}
			{isExplain && finalAnswer && (
				<div data-testid="numeric-reveal" className="mt-3.5">
					<div className="lh-answer-box rounded-lg px-3.5 py-2.5 text-[15px] leading-[1.6]">
						<span className="font-semibold text-foreground">{t.theAnswer}</span>
						<span className="font-medium text-foreground" {...source}><ToolContentResponse className="inline [font-size:inherit]! [line-height:inherit]! [&>p:first-child]:inline [&>p:first-child]:m-0">{finalAnswer}</ToolContentResponse></span>
					</div>
					{answer.committed && (
						<div className="mt-2.5">
							<button
								type="button"
								aria-expanded={whyOpen}
								onClick={() => setWhyOpen((v) => !v)}
								className="lh-disclosure-toggle -ml-1.5 inline-flex cursor-pointer select-none items-center gap-1.5 rounded-md px-1.5 py-1 text-[13.5px] font-medium text-foreground/78 hover:text-foreground"
							>
								<ChevronRight aria-hidden className={cn("lh-chevron size-3.5 opacity-75", whyOpen && "rotate-90 opacity-100")} />
								<span>{whyOpen ? t.hideWhy : t.why}</span>
							</button>
							{whyOpen && (
								<div className="lh-why-box lh-disclosure-reveal mt-2 rounded-lg px-3.5 py-2.5 text-[14.5px] leading-[1.68]">
									<span className="font-semibold text-foreground">{t.whyLabel}</span>
									<span {...source}><ToolContentResponse className="inline [font-size:inherit]! [line-height:inherit]! [&>p:first-child]:inline [&>p:first-child]:m-0">{answer.committed}</ToolContentResponse></span>
								</div>
							)}
						</div>
					)}
				</div>
			)}
			{isExplain && !finalAnswer && answer.committed && (
				<div className="lh-answer-box mt-3.5 rounded-lg px-3.5 py-2.5 text-[15px] leading-[1.6]">
					<span className="font-semibold text-foreground">{t.theAnswer}</span>
					<span {...source}><ToolContentResponse className="inline [font-size:inherit]! [line-height:inherit]! [&>p:first-child]:inline [&>p:first-child]:m-0">{answer.committed}</ToolContentResponse></span>
				</div>
			)}
		</div>
		{answer.hints?.length ? <HintsUsed hints={answer.hints} source={source} /> : null}
		</>
	);
}
