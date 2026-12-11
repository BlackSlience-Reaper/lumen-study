"use client";

import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRightIcon, CornerDownLeftIcon, SquareIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { PathInput } from "@/components/path-input";
import { AttachFilesButton } from "@/components/attach-files-button";
import { DraftImageStrip } from "@/components/draft-images";
import type { DraftImage } from "@/components/pasted-images";
import type { ImageContent } from "@earendil-works/pi-ai";
import { useOptionalInteractionLayers } from "./interaction-layers";
import { isInteractionScopeEligible } from "./plugin-input-focus";
import { useSessionStrings } from "@/components/i18n/session";

/**
 * The chat composer — content row ONLY (the persistent rounded shell lives in
 * the chat view's overlay, so the shell can later morph chat → question
 * without remounting).
 *
 * Corner-radius math (concentric with the shell): shell rounded-2xl (16px) −
 * row padding p-1.5 (6px) = button rounded-[10px] = 25% of the 40px button.
 */
/** What one Enter press does, in precedence order: stop a busy stream,
 *  otherwise send the message, otherwise — practice sessions only — fire
 *  the next-problem signal while the between-problems pause is live
 *  (owner round 16: Enter on an EMPTY composer is the go-ahead; typing
 *  anything makes Enter a send again). Pure so the static-render harness
 *  can pin the decision (key events can't be simulated in
 *  renderToStaticMarkup). */
export function enterAction(state: {
	busy: boolean;
	canSend: boolean;
	/** Whether the composer currently holds draft content (text, dictation,
	 *  pasted images, or pending plugin input). Defaults to `canSend` for
	 *  callers that do not distinguish draft content from send readiness. */
	hasContent?: boolean;
	/** The between-problems pause is live: practice session, nothing
	 *  active, no turn/compaction in flight (the caller's fold). */
	nextProblem?: boolean;
	/** The teacher paused after a part of an explanation (core/segments.ts). */
	continueSegment?: boolean;
}): "stop" | "send" | "next" | "continue" | "none" {
	// Composer steering (owner arc 2026-10-03): while a turn runs, typed
	// text makes Enter a STEER (or a no-op if sending is momentarily gated,
	// never an accidental Stop — M6); Enter with an empty composer stays the
	// stop shortcut.
	const hasContent = state.hasContent ?? state.canSend;
	if (state.busy) return hasContent ? (state.canSend ? "send" : "none") : "stop";
	if (state.canSend) return "send";
	if (state.nextProblem && !hasContent) return "next";
	if (state.continueSegment && !hasContent) return "continue";
	return "none";
}

/**
 * Session composer with local keystroke state. The owning Chat keeps the
 * current draft in a ref for send/dictation, so typing doesn't rerender the
 * transcript; revision signals explicit parent-driven draft resets.
 */
export function ChatSessionComposer({
	busy,
	value,
	revision,
	onChange,
	onSend,
	onStop,
	sendAllowed,
	dictationActive,
	autoFocus,
	inputRef,
	onEscape,
	placeholder,
	nextProblem,
	onNext,
	continueSegment,
	onContinue,
	pendingInput = false,
	images,
	onPasteImages,
	onRemoveImage,
}: {
	busy: boolean;
	value: string;
	revision: number;
	onChange: (value: string) => void;
	onSend: () => void;
	onStop: () => void;
	sendAllowed: boolean;
	dictationActive: boolean;
	autoFocus?: boolean;
	inputRef?: React.RefObject<HTMLDivElement | null>;
	onEscape?: () => void;
	placeholder?: string;
	nextProblem?: boolean;
	onNext?: () => void;
	continueSegment?: boolean;
	onContinue?: () => void;
	pendingInput?: boolean;
	/** Pasted images waiting to be sent with the message (the page owns them). */
	images?: readonly DraftImage[];
	onPasteImages?: (images: ImageContent[]) => void;
	onRemoveImage?: (id: string) => void;
}) {
	const [draft, setDraft] = useState(value);
	useLayoutEffect(() => { setDraft(value); }, [revision, value]);
	const hasContent = draft.trim().length > 0 || dictationActive || pendingInput || (images?.length ?? 0) > 0;
	const canSend = sendAllowed && hasContent;
	const applyDraft = useCallback((next: string) => {
		setDraft(next);
		onChange(next);
	}, [onChange]);

	return (
		<Composer
			busy={busy}
			value={draft}
			onChange={applyDraft}
			onSend={onSend}
			onStop={onStop}
			canSend={canSend}
			hasContent={hasContent}
			autoFocus={autoFocus}
			inputRef={inputRef}
			onEscape={onEscape}
			placeholder={placeholder}
			nextProblem={nextProblem}
			onNext={onNext}
			continueSegment={continueSegment}
			onContinue={onContinue}
			images={images}
			onPasteImages={onPasteImages}
			onRemoveImage={onRemoveImage}
		/>
	);
}

export function Composer({
	busy,
	value,
	onChange,
	onSend,
	onStop,
	canSend,
	hasContent,
	autoFocus,
	inputRef,
	onEscape,
	placeholder: placeholderProp,
	nextProblem = false,
	onNext,
	continueSegment = false,
	onContinue,
	defaultDropTarget = true,
	fileInsertion = true,
	images,
	onPasteImages,
	onRemoveImage,
	layout = "row",
	toolbarEnd,
}: {
	busy: boolean;
	value: string;
	onChange: (v: string) => void;
	onSend: () => void;
	onStop: () => void;
	canSend: boolean;
	/** Whether the composer holds unsent content (distinguishes "empty → Stop"
	 *  from "has draft while send is momentarily gated → disabled Send", M6). */
	hasContent?: boolean;
	autoFocus?: boolean;
	/** The page's handle to the textarea — the dictation-end focus (owner,
	 *  2026-10-01): a run ending hands the cursor to the bare composer. */
	inputRef?: React.RefObject<HTMLDivElement | null>;
	/** Escape while a dictation runs stops it (STT wave, 2026-09-17). No-op
	 *  when absent — Esc otherwise means nothing in the composer. */
	onEscape?: () => void;
	/** The textarea's placeholder (owner refinement round, 2026-09-24):
	 *  active sessions read "Ask, answer, or steer the lesson…" (in the app's
	 *  language); the fresh new-session page asks the graph view's opening
	 *  question instead. */
	placeholder?: string;
	/** The practice pause is live (owner round 16): Enter on the empty
	 *  composer fires the next-problem signal instead of doing nothing —
	 *  the keyboard-first move-on. */
	nextProblem?: boolean;
	/** The signal's dispatcher (send({type:"next"})) — the chip and the
	 *  empty-Enter share it. */
	onNext?: () => void;
	/** The teacher paused after a part (core/segments.ts): Enter on the
	 *  empty composer continues. The send button stays as it is; 继续 shows
	 *  under the part. */
	continueSegment?: boolean;
	onContinue?: () => void;
	/** Neutral plugin composers opt out without changing core defaults. */
	defaultDropTarget?: boolean;
	fileInsertion?: boolean;
	/** Pasted images shown above the text; with a paste handler the field
	 *  takes pathless images (screenshots). Absent: no images here. */
	images?: readonly DraftImage[];
	onPasteImages?: (images: ImageContent[]) => void;
	onRemoveImage?: (id: string) => void;
	/** "stacked" (the New session page, Claude style): the text spans the
	 *  box, with a toolbar row under it — + (attach) on the left, then
	 *  `toolbarEnd` and the send button on the right; the send button shows
	 *  only once there is something to send. "row": text, attach and send
	 *  on one line (every other composer). */
	layout?: "row" | "stacked";
	/** Stacked only: controls just left of the send button (the mic). */
	toolbarEnd?: ReactNode;
}) {
	const controller = useOptionalInteractionLayers();
	const str = useSessionStrings();
	const placeholder = placeholderProp ?? str.composerPlaceholder;
	const effectiveHasContent = hasContent ?? canSend;
	const showStop = busy && !effectiveHasContent;
	const act = () => {
		const action = enterAction({ busy, canSend, hasContent: effectiveHasContent, nextProblem, continueSegment });
		if (action === "stop") onStop();
		else if (action === "send") onSend();
		else if (action === "next") onNext?.();
		else if (action === "continue") onContinue?.();
	};
	const ownInputRef = useRef<HTMLDivElement>(null);
	const editorRef = inputRef ?? ownInputRef;
	const stacked = layout === "stacked";
	/* The button follows the text (owner report 2026-10-03): while a turn
	 * runs WITH text typed it stays the SEND affordance (click = steer —
	 * steering must be clickable, not Enter-only); only an empty composer
	 * morphs it to Stop. ESC keeps its confirm-popup abort in every state, so
	 * stop is never unreachable. No tooltip — the ↵ glyph is the affordance
	 * (owner, subtlety round 2026-09-25).
	 *
	 * THE NEXT MORPH (owner round 16 refinement, 2026-10-06): an empty
	 * composer in the practice pause morphs the button into a wide green NEXT
	 * PROBLEM — the affordance IS the button (click and Enter share one
	 * lane), and typing anything returns the regular send. The green is the
	 * app's correct-answer register (answered-card's success token).
	 *
	 * Stacked (Claude style) uses a smaller 32px square to sit in the toolbar. */
	const sendButton = nextProblem && !busy && !effectiveHasContent && !canSend ? (
		<button
			type="submit"
			data-testid="next-problem-button"
			aria-label={str.nextProblem}
			className={cn(
				"flex shrink-0 items-center justify-center gap-1.5 bg-success px-4 font-ui text-xs font-medium uppercase tracking-wide text-background transition-colors hover:bg-success/85",
				stacked ? "h-8 rounded-lg" : "h-10 rounded-[10px]",
			)}
		>
			{str.nextProblem}
			<ArrowRightIcon className="size-4" />
		</button>
	) : (
		<button
			type="submit"
			aria-label={showStop ? str.stop : str.send}
			data-lh-primary={showStop ? undefined : ""}
			disabled={!showStop && !canSend}
			className={cn(
				"flex shrink-0 items-center justify-center transition-colors",
				stacked ? "size-8 rounded-lg" : "size-10 rounded-[10px]",
				showStop
					? "bg-secondary text-foreground hover:bg-accent"
					: "bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-40",
			)}
		>
			{showStop ? <SquareIcon className="size-4" /> : <CornerDownLeftIcon className={stacked ? "size-4" : "size-5"} />}
		</button>
	);
	return (
		<form
			data-testid="composer"
			data-layout={layout}
			className={stacked ? "px-2.5 pt-2.5 pb-2" : "p-1.5"}
			onSubmit={(e) => {
				e.preventDefault();
				act();
			}}
		>
			{images && onRemoveImage && <DraftImageStrip images={images} onRemove={onRemoveImage} className="px-1 pt-0.5 pb-1.5" />}
			<div className={stacked ? "flex" : "flex items-end gap-1.5"}>
				<PathInput
					ref={editorRef}
					value={value}
					onValueChange={onChange}
					defaultDropTarget={defaultDropTarget}
					fileInsertion={fileInsertion}
					onPasteImages={onPasteImages}
					onKeyDown={(e) => {
						if (!isInteractionScopeEligible(e.currentTarget, controller)) return;
						// Esc ends dictation before anything else Esc might someday mean
						// here (the dictate decisions: click-again or Esc to stop).
						// stopPropagation claims the Esc (keyboard wave A): the
						// window-level chain must not also abort a turn under us.
						if (e.key === "Escape" && onEscape) {
							controller?.claimEscape(e);
							e.preventDefault();
							e.stopPropagation();
							onEscape();
							return;
						}
						// Chat convention: Enter sends, Shift+Enter is a newline.
						// ⌘/Ctrl+Enter also sends — the universal submit shortcut
						// across every input in the app (thinking field, answers).
						if (e.key === "Enter" && (e.metaKey || e.ctrlKey || !e.shiftKey)) {
							e.preventDefault();
							if (!e.repeat) act();
						}
					}}
					placeholder={placeholder}
					autoFocus={autoFocus}
					className={cn(
						"field-sizing-content lh-input max-h-48 flex-1 resize-none bg-transparent outline-none placeholder:text-muted-foreground",
						stacked ? "min-h-12 px-1.5 py-1" : "min-h-10 px-2.5 py-2",
					)}
				/>
				{!stacked && <AttachFilesButton editorRef={editorRef} />}
				{!stacked && sendButton}
			</div>
			{stacked && (
				<div className="mt-1 flex items-center gap-1.5">
					<AttachFilesButton editorRef={editorRef} variant="plus" />
					<div className="flex min-w-0 flex-1 items-center justify-end">{toolbarEnd}</div>
					{(busy || canSend || nextProblem) && sendButton}
				</div>
			)}
		</form>
	);
}
