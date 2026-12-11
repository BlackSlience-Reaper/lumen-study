"use client";

import katex from "katex";
import { forwardRef, Fragment, useImperativeHandle, useMemo, useRef, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { mathPlainText, readTemplateValues, templatePieces, type TemplatePiece } from "@/src/core";
import { MathField, StaticMath, unwrapMath, wrapMath, type MathFieldHandle } from "@/components/math-field";
import { cn } from "@/lib/utils";
import { useQuestionDockStrings } from "@/components/i18n/question-dock";

/**
 * THE FILL-IN FORM (owner, 2026-12-05): a question's thinking template is
 * read-only formatted text — math rendered like the question's — and each
 * ___ is a small box to type in. Only the boxes take input; the dock turns
 * the values back into the template's text (core fillTemplate).
 *
 * Each box is a formula field (owner, 2026-12-06; components/math-field):
 * a box inside one of the template's formulas holds its LaTeX as it is, a
 * box in the prose holds it as `$…$` — the template's text then reads as
 * the formulas the learner typed.
 */

/** What the dock asks of the form: focus, and dictation into a box. */
export interface TemplateFillHandle {
	/** Focus the first empty box (else the first). False: no box. */
	focus: () => boolean;
	/** Which box dictation fills: the focused one, else the first empty one, else the last. */
	targetIndex: () => number;
	/** Dictation into box `index`: the words as formula text at its caret.
	 *  False: no such box. */
	dictate: (index: number, text: string) => boolean;
}

const BOX = "mx-0.5 inline-flex min-h-7 min-w-[3.5ch] max-w-full items-center justify-center rounded-md border border-border bg-background px-1.5 align-middle text-sm text-foreground";

/** A formula piece: KaTeX when it parses alone (a split formula's pieces
 *  may not), else its plain text. */
function MathPiece({ tex, display }: { tex: string; display: boolean }) {
	const html = useMemo(() => {
		try {
			return katex.renderToString(tex, { throwOnError: true, displayMode: false, output: "html", strict: false, trust: false });
		} catch {
			return null;
		}
	}, [tex]);
	if (html === null) return <span data-template-math-fallback="">{mathPlainText(tex)}</span>;
	// dangerouslySetInnerHTML: KaTeX output of the teacher's own formula, trust off
	return <span className={display ? "mx-1" : undefined} dangerouslySetInnerHTML={{ __html: html }} />;
}

/** Prose: **bold** kept, line breaks kept. */
function TextPiece({ text }: { text: string }) {
	const parts = text.split(/(\*\*[^*]+\*\*)/g);
	return <>{parts.map((part, i) => /^\*\*[^*]+\*\*$/.test(part) ? <strong key={i}>{part.slice(2, -2)}</strong> : <Fragment key={i}>{part}</Fragment>)}</>;
}

export const TemplateFill = forwardRef<TemplateFillHandle, {
	template: string;
	values: readonly string[];
	onChange: (index: number, value: string) => void;
	/** Enter in a box. */
	onSubmit: () => void;
	/** Keys the dock handles first (Esc ending dictation); true when handled. */
	onKeyDown?: (event: ReactKeyboardEvent<HTMLElement>) => boolean;
	readOnly?: boolean;
	className?: string;
}>(function TemplateFill({ template, values, onChange, onSubmit, onKeyDown, readOnly, className }, ref) {
	const t = useQuestionDockStrings();
	const pieces = useMemo<TemplatePiece[]>(() => templatePieces(template), [template]);
	const boxes = useRef<(MathFieldHandle | null)[]>([]);
	const focused = useRef<number | null>(null);
	useImperativeHandle(ref, () => ({
		focus: () => {
			const order = boxes.current.map((box, i) => ({ box, i })).filter(({ box }) => box);
			const target = order.find(({ i }) => !(values[i] ?? "").trim()) ?? order[0];
			if (!target) return false;
			target.box!.focus();
			return true;
		},
		targetIndex: () => {
			if (focused.current !== null) return focused.current;
			const empty = values.findIndex((value) => !value.trim());
			return empty >= 0 ? empty : Math.max(0, values.length - 1);
		},
		dictate: (index, text) => {
			const box = boxes.current[index];
			if (!box) return false;
			box.insertText(text);
			return true;
		},
	}), [values]);

	const move = (from: number, step: number) => {
		const box = boxes.current[from + step];
		if (!box) return false;
		box.select();
		return true;
	};

	return (
		<div data-testid="template-fill" className={cn("whitespace-pre-wrap leading-8", className)}>
			{pieces.map((piece, i) => {
				if (piece.kind === "text") return <TextPiece key={i} text={piece.text} />;
				if (piece.kind === "code") return <code key={i} className="rounded bg-muted px-1 font-mono text-[0.9em]">{piece.text}</code>;
				if (piece.kind === "math") return <MathPiece key={i} tex={piece.tex} display={piece.display} />;
				const index = piece.index;
				const value = values[index] ?? "";
				const latex = piece.math ? value.trim() : unwrapMath(value);
				if (readOnly) {
					return (
						<span key={i} data-template-blank={index} aria-label={t.blank(index + 1)} className={BOX}>
							<StaticMath latex={latex} />
						</span>
					);
				}
				return (
					<MathField
						key={i}
						ref={(handle) => { boxes.current[index] = handle; }}
						data-template-blank={index}
						ariaLabel={t.blank(index + 1)}
						value={latex}
						onChange={(next) => onChange(index, piece.math ? next.trim() : wrapMath(next))}
						onFocus={() => { focused.current = index; }}
						onBlur={() => { if (focused.current === index) focused.current = null; }}
						onKeyDownCapture={(event) => {
							if (onKeyDown?.(event)) return;
							if (event.nativeEvent.isComposing) return;
							// Tab / Shift+Tab: the next / previous box. Tab past the
							// last box moves on as usual (kept from MathLive, the
							// browser moves focus); Shift+Tab in the first stays (the
							// app's global Shift+Tab must not fire from a box).
							if (event.key === "Tab" && !event.altKey && !event.metaKey && !event.ctrlKey) {
								event.stopPropagation();
								if (move(index, event.shiftKey ? -1 : 1) || event.shiftKey) event.preventDefault();
								return;
							}
							if (event.key === "Enter" && !event.shiftKey) {
								event.preventDefault();
								event.stopPropagation();
								onSubmit();
							}
						}}
						className={cn(BOX, "transition-colors focus-within:border-primary/60 focus-within:ring-2 focus-within:ring-primary/20")}
					/>
				);
			})}
		</div>
	);
});

/** A submitted templated answer or thinking, shown as the form it was
 *  filled in (math rendered, the values in their boxes, read-only).
 *  Text that is not this template filled in shows as `fallback`. */
export function FilledTemplate({ template, text, fallback, className }: { template: string; text: string; fallback: ReactNode; className?: string }) {
	const values = useMemo(() => readTemplateValues(template, text), [template, text]);
	if (!values) return <>{fallback}</>;
	return <TemplateFill template={template} values={values} onChange={() => {}} onSubmit={() => {}} readOnly className={className} />;
}
