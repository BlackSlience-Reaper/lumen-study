"use client";

/**
 * THE TRANSCRIPT'S FORKS (2026-12-11): a question the learner branches off
 * one segment of the lesson, folded in under that segment. Collapsed it is
 * one line (分叉：<the question> · n replies); expanded it shows the
 * conversation, diagrams drawn inline, and a box for follow-ups. The main
 * lesson goes on regardless; the teacher sees the exchange with its next
 * request (src/core/side-chat.ts). The hook is components/use-forks.ts.
 */

import { useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronRight, CornerDownLeft, GitBranch, Mic, Square } from "lucide-react";
import { actionForBinding, collectCitations, eventBinding, SIDE_QUESTION_MAX_CHARS, type SideChatThread, type TextSelector, type TutorCitation } from "@/src/core";
import { cn } from "@/lib/utils";
import { rmsToMeter, type DictationPhase } from "./dictation";
import { CitationActionsContext } from "./citation-chip";
import { MessageResponse } from "./ai-elements/message";
import { BrailleSpinner } from "./braille-spinner";
import { Textarea } from "./ui/textarea";
import { useOptionalInteractionLayers } from "./interaction-layers";
import { isInteractionScopeEligible } from "./plugin-input-focus";
import { useSideThreadStrings } from "./i18n/side-thread";
import type { ForkLive, SidePassage } from "./use-forks";

export interface ForkDictation {
	phase: DictationPhase; active: boolean; blocked: boolean; error: string | null;
	levelRef?: { current: number }; toggle: () => void; finish: () => Promise<void>;
}

function Passage({ text, chatId, sourceMessageId, selector, citation: savedCitation }: { text: string; chatId?: string; sourceMessageId?: string; selector?: Omit<TextSelector, "text">; citation?: TutorCitation }) {
	const actions = useContext(CitationActionsContext);
	const t = useSideThreadStrings();
	const quote = <blockquote className="line-clamp-3 border-l-2 border-border pl-2 text-xs italic text-muted-foreground">{text}</blockquote>;
	if (!actions?.openSource || (!savedCitation && (!chatId || !sourceMessageId))) return quote;
	const citation: TutorCitation = savedCitation ?? { version: 1, chatId: chatId!, messageId: sourceMessageId!, text,
		...(selector ?? { start: 0, end: text.length, prefix: "", suffix: "" }) };
	return <button type="button" data-testid="side-passage-link" aria-label={t.showQuoted} title={t.showInLesson}
		className="cursor-pointer rounded-sm text-left hover:bg-accent/50" onClick={(event) => actions.openSource!(citation, event.currentTarget)}>{quote}</button>;
}

/** Sample locally: microphone frames must not rerender the chat/composer. */
function InputMeter({ levelRef }: { levelRef?: { current: number } }) {
	const t = useSideThreadStrings();
	const [level, setLevel] = useState(0);
	useEffect(() => {
		const timer = setInterval(() => setLevel(rmsToMeter(levelRef?.current ?? 0)), 60);
		return () => clearInterval(timer);
	}, [levelRef]);
	return <span data-testid="side-input-meter" role="meter" aria-label={t.micLevel} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level * 100)}
		className="flex h-4 items-center gap-px text-error">
		{[0.6, 1, 0.6].map((scale, index) => <span key={index} aria-hidden="true" className="w-0.5 rounded-full bg-current transition-[height] duration-75 motion-reduce:transition-none" style={{ height: 2 + 12 * scale * level }} />)}
	</span>;
}

/** The box a fork's question is written in: a new fork's, or a follow-up's.
 *  Its text lives in the hook's drafts (`readDraft`/`onDraftChange`), so
 *  folding or a rerender never loses it. Enter sends, Shift+Enter breaks a
 *  line, Escape cancels a new fork's box. */
export function ForkInput({ placeholder, answering = false, autoFocus = false, passage, chatId, error, draft, readDraft, onDraftChange, dictation, onSubmit, onStop, onCancel, testId = "fork-input" }: {
	placeholder: string;
	answering?: boolean;
	autoFocus?: boolean;
	passage?: SidePassage;
	chatId?: string;
	error?: string | null;
	draft: string;
	readDraft: () => string;
	onDraftChange: (text: string) => void;
	dictation?: ForkDictation;
	onSubmit: (text: string) => Promise<boolean>;
	onStop?: () => void;
	onCancel?: () => void;
	testId?: string;
}) {
	const controller = useOptionalInteractionLayers();
	const t = useSideThreadStrings();
	const [text, setText] = useState(draft);
	const textRef = useRef(text);
	const writer = useRef(onDraftChange); writer.current = onDraftChange;
	const change = (next: string) => { textRef.current = next; setText(next); writer.current(next); };
	useLayoutEffect(() => { if (draft !== textRef.current) { textRef.current = draft; setText(draft); } }, [draft]);
	const inputRef = useRef<HTMLTextAreaElement>(null);
	useEffect(() => { if (autoFocus && isInteractionScopeEligible(inputRef.current, controller)) inputRef.current?.focus({ preventScroll: true }); }, [autoFocus, controller]);
	const submit = async () => {
		if (answering || !isInteractionScopeEligible(inputRef.current, controller)) return;
		if (dictation?.active) await dictation.finish();
		// A dictation flush updates the saved draft synchronously, before
		// React commits its new prop: read the saved one.
		const sent = readDraft();
		if (!sent.trim()) return;
		if (await onSubmit(sent) && readDraft() === sent) change("");
	};
	return (
		<div className="flex flex-col gap-1.5 font-prose" data-testid={testId} data-fork-input="" onKeyDown={(event) => {
			if (!isInteractionScopeEligible(event.currentTarget, controller)) return;
			if (dictation && actionForBinding(eventBinding(event.nativeEvent)) === "toggle-dictation") {
				event.preventDefault(); event.stopPropagation(); dictation.toggle();
			} else if (event.key === "Enter") {
				// The fork owns its controls: never the main composer's or question's Enter.
				event.stopPropagation();
			}
		}}>
			{passage && <Passage text={passage.text} chatId={chatId} sourceMessageId={passage.sourceMessageId} selector={passage.selector} />}
			{(error || dictation?.error) && <p role="alert" className="font-ui text-xs text-destructive">{error ?? dictation?.error}</p>}
			<div className="flex items-end gap-1.5">
				<div className="relative min-w-0 flex-1 rounded-[10px] border bg-card focus-within:border-primary/50">
					<Textarea ref={inputRef} aria-label={t.sideQuestion} data-testid="fork-input-text" rows={1}
						className="min-h-9 resize-none border-0 bg-transparent pr-10 font-prose text-sm shadow-none focus-visible:ring-0 dark:bg-transparent"
						value={text} maxLength={SIDE_QUESTION_MAX_CHARS} placeholder={placeholder} onChange={(event) => change(event.target.value)}
						onKeyDown={(event) => {
							if (event.nativeEvent.isComposing || !isInteractionScopeEligible(inputRef.current, controller)) return;
							if (event.key === "Enter" && (!event.shiftKey || event.metaKey || event.ctrlKey)) { event.preventDefault(); event.stopPropagation(); void submit(); }
							else if (event.key === "Escape" && onCancel) { event.preventDefault(); event.stopPropagation(); onCancel(); }
						}} />
					{dictation && <div className="absolute right-1 bottom-1 flex h-7 items-center gap-1">
						{dictation.phase === "recording" && <InputMeter levelRef={dictation.levelRef} />}
						<button type="button" data-testid="side-dictation-toggle"
							aria-label={dictation.active ? t.stopDictation : t.startDictation} aria-pressed={dictation.active}
							title={dictation.error ?? (dictation.active ? t.stopDictation : t.dictate)}
							disabled={dictation.blocked || dictation.phase === "stopping"} onClick={dictation.toggle}
							className={`flex size-7 items-center justify-center rounded-md transition-colors disabled:opacity-40 ${dictation.active ? "bg-error/15 text-error" : "text-muted-foreground hover:bg-accent hover:text-foreground"}`}>
							<Mic aria-hidden="true" className="size-3.5" />
						</button>
					</div>}
				</div>
				<button type="button" data-testid="fork-send" aria-label={answering ? t.stopAnswer : t.send}
					disabled={!answering && !text.trim() && !dictation?.active} onClick={answering ? onStop : () => void submit()}
					className={`flex size-9 shrink-0 items-center justify-center rounded-[10px] transition-colors ${answering ? "bg-secondary text-foreground hover:bg-accent" : "bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-40"}`}>
					{answering ? <Square aria-hidden="true" className="size-4" /> : <CornerDownLeft aria-hidden="true" className="size-5" />}
				</button>
			</div>
			{onCancel && <button type="button" data-testid="fork-cancel" onClick={onCancel}
				className="self-end font-ui text-xs text-muted-foreground hover:text-foreground">{t.cancel}</button>}
		</div>
	);
}

/** One fork, folded in under its segment. */
export function ForkFold({ thread, live, onToggle, onRetry, followUp }: {
	thread: SideChatThread;
	live?: ForkLive;
	onToggle: (open: boolean) => void;
	/** Answer the last question again (it has no answer, or a failed one). */
	onRetry: () => void;
	/** The follow-up box (a ForkInput), shown while the fold is open. */
	followUp: React.ReactNode;
}) {
	const t = useSideThreadStrings();
	const open = thread.open;
	const asked = thread.messages.filter((message) => message.role === "user");
	const replies = thread.messages.filter((message) => message.role === "assistant" && message.error === undefined && !message.pending).length;
	const answering = live?.answering === true;
	return (
		<div data-testid="fork" data-fork-id={thread.id} data-open={open ? "" : undefined} className="my-2 border-l-2 border-border pl-3">
			<button type="button" data-testid="fork-toggle" aria-expanded={open} onClick={() => onToggle(!open)}
				className="flex w-full min-w-0 items-center gap-1.5 py-0.5 text-left font-ui text-xs text-muted-foreground transition-colors hover:text-foreground">
				<GitBranch aria-hidden="true" className="size-3.5 shrink-0" />
				<span data-testid="fork-label" className="min-w-0 flex-1 truncate">{t.forkLabel}{asked[0]?.text ?? ""}</span>
				{answering ? <BrailleSpinner label={t.answering} /> : <span data-testid="fork-count" className="shrink-0">{t.forkReplies(replies)}</span>}
				<ChevronRight aria-hidden="true" className={cn("size-3.5 shrink-0 transition-transform motion-reduce:transition-none", open && "rotate-90")} />
			</button>
			{open && <div data-testid="fork-body" className="mt-2 flex flex-col gap-3 pb-1 font-prose">
				{thread.messages.map((message) => (
					<div key={message.id} data-testid={message.role === "user" ? "side-learner-message" : "side-helper-message"}
						className={message.role === "user" ? "ml-auto flex w-fit max-w-[85%] flex-col gap-1.5 rounded-xl bg-muted px-3 py-2 text-sm [overflow-wrap:anywhere]" : "flex flex-col gap-1.5 text-sm"}>
						{message.quotes?.map((quote, index) => <Passage key={index} text={quote} citation={collectCitations(message.quoteCitations?.[index] ?? "")[0]?.citation} />)}
						{message.role === "user" ? <p className="whitespace-pre-wrap font-medium">{message.text}</p> : <MessageResponse>{message.text}</MessageResponse>}
						{message.stopped && <span className="font-ui text-xs text-muted-foreground">{t.stopped}</span>}
						{message.error && <span role="alert" className="text-xs text-destructive">{message.error}</span>}
					</div>
				))}
				{answering && <div data-testid="side-streaming-answer" className="text-sm">
					{live!.text ? <MessageResponse isAnimating>{live!.text}</MessageResponse> : <BrailleSpinner label={t.answering} />}
				</div>}
				{live?.error && <p role="alert" className="text-xs text-destructive">{live.error}</p>}
				{forkOwesAnswer(thread, live) && <button type="button" data-testid="fork-retry" onClick={onRetry}
					className="self-start font-ui text-xs text-muted-foreground hover:text-foreground">{t.retryAnswer}</button>}
				{followUp}
			</div>}
		</div>
	);
}

/** A fork's retry, when its last question has no answer (or a failed one). */
export function forkOwesAnswer(thread: SideChatThread, live?: ForkLive): boolean {
	const last = thread.messages.at(-1);
	return live?.answering !== true && (last?.role === "user" || (last?.role === "assistant" && last.error !== undefined));
}

/** The 分叉提问 button at a segment's end. */
export function ForkButton({ segmentId, onClick }: { segmentId: string; onClick: () => void }) {
	const t = useSideThreadStrings();
	return (
		<div className="mt-1 flex justify-end">
			<button type="button" data-testid="fork-button" data-side-segment-id={segmentId} title={t.forkTitle} onClick={onClick}
				className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-ui text-xs text-muted-foreground/60 transition-colors hover:bg-accent hover:text-foreground">
				<GitBranch aria-hidden="true" className="size-3.5" />
				{t.fork}
			</button>
		</div>
	);
}
