"use client";

/**
 * THE VERIFICATION FLOW'S LOOK (owner 2026-12-06): the primitives of the
 * full-window /verify page, laid out after Persona's hosted inquiry screens
 * the way the original's verification themes them — a tall ivory card,
 * a back chevron and ✕ in the header, a regular-weight serif heading over a
 * sans subtitle, warm thin-bordered 48px fields, a full-width black button
 * with 8px corners, monochrome line illustrations, and a footer with the
 * language on the left and a small "SECURED WITH" mark on the right. No
 * Persona name or logo: the mark is Lumen Study's and the drawings are ours.
 *
 * Type is the app's Claude pair (app/claude-style.css): the serif for
 * headings, the sans for everything else. Light and dark follow the app
 * theme (the `.dark` class on <html>); dark inverts the button.
 */

import { forwardRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { CheckIcon, ChevronLeftIcon, ChevronRightIcon, GlobeIcon, SunIcon, XIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { languageDisplayName, screenLocale, useVerifyLocale, useVerifyStrings, VERIFY_LOCALES, type VerifyLocale } from "@/components/verify/i18n";

export const PERSONA_FONT = "var(--lh-claude-sans)";
const SERIF = "var(--lh-claude-serif)";

/** The page behind the card (fills the window). */
export const PAGE = "bg-[#f0eee6] dark:bg-[#1a1918]";
/** Ink, soft and faint text, and the warm hairline, shared with the flow. */
export const INK = "text-[#141413] dark:text-[#f5f4ef]";
export const SOFT = "text-[#3d3d3a] dark:text-[#c2c0b6]";
export const FAINT = "text-[#6b6a65] dark:text-[#9c9a92]";
export const HAIRLINE = "border-[#dedcd1] dark:border-[#3e3d39]";
/** A raised row or field: white on ivory, a step up on charcoal. */
export const RAISED = "bg-white dark:bg-[#30302e]";
const ICON_BUTTON = "flex size-8 cursor-pointer items-center justify-center rounded-md text-[#3d3d3a] transition-colors hover:bg-black/5 hover:text-[#141413] focus-visible:outline-2 focus-visible:outline-[#141413] dark:text-[#c2c0b6] dark:hover:bg-white/8 dark:hover:text-[#f5f4ef] dark:focus-visible:outline-[#f5f4ef]";
const FIELD = cn("w-full rounded-[8px] border px-4 text-[16px] outline-none transition-colors placeholder:text-[#9c9a92] focus:border-[#141413] dark:placeholder:text-[#7a7872] dark:focus:border-[#f5f4ef]", HAIRLINE, RAISED, INK);

/** The card: Persona's tall single-column frame, in ivory. */
export function PersonaCard({ children, labelledBy }: { children: ReactNode; labelledBy?: string }) {
	return (
		<section
			role="dialog"
			aria-modal="true"
			aria-labelledby={labelledBy}
			data-testid="verify-card"
			className="settings-dialog-pop relative flex h-[min(660px,calc(100dvh-48px))] w-[400px] max-w-[calc(100vw-32px)] flex-col overflow-hidden rounded-[12px] bg-[#faf9f5] shadow-[0_2px_4px_rgba(0,0,0,0.04),0_12px_32px_rgba(0,0,0,0.08)] dark:bg-[#262624] dark:shadow-none dark:ring-1 dark:ring-[#3e3d39]"
			style={{ fontFamily: PERSONA_FONT }}
		>
			{children}
		</section>
	);
}

/** The header: back chevron on the left (when there is somewhere to go back
 *  to), ✕ on the right. */
export function PersonaHeader({ onBack, onClose }: { onBack?: () => void; onClose: () => void }) {
	const s = useVerifyStrings();
	return (
		<div className="flex h-14 shrink-0 items-center justify-between px-4">
			{onBack ? (
				<button type="button" aria-label={s.back} data-testid="verify-back" onClick={onBack} className={ICON_BUTTON}>
					<ChevronLeftIcon className="size-[19px]" strokeWidth={1.8} />
				</button>
			) : <span aria-hidden="true" className="size-8" />}
			<button type="button" aria-label={s.close} data-testid="verify-close" onClick={onClose} className={ICON_BUTTON}>
				<XIcon className="size-[19px]" strokeWidth={1.8} />
			</button>
		</div>
	);
}

/** The scrolling body between header and footer. */
export function PersonaBody({ children, center = false }: { children: ReactNode; center?: boolean }) {
	return (
		<div className={cn("min-h-0 flex-1 overflow-y-auto px-6 pb-4", center && "flex flex-col items-center justify-center text-center")}>
			{children}
		</div>
	);
}

/** The heading: the serif at regular weight, as the original's flow sets it. */
export function PersonaTitle({ id, children }: { id?: string; children: ReactNode }) {
	return <h1 id={id} className={cn("text-[28px] leading-[1.2] font-normal tracking-[-0.01em]", INK)} style={{ fontFamily: SERIF }}>{children}</h1>;
}

export function PersonaSubtitle({ children }: { children: ReactNode }) {
	return <p className={cn("mt-3 text-[15.5px] leading-[1.5]", SOFT)}>{children}</p>;
}

/** Fine print (the consent line on the start screen). */
export function PersonaFinePrint({ children }: { children: ReactNode }) {
	return <p className={cn("text-[11.5px] leading-[1.55]", FAINT)}>{children}</p>;
}

/** The full-width button: black on ivory, ivory on charcoal; 8px corners. */
export const PersonaButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" }>(
	function PersonaButton({ className, variant = "primary", type = "button", ...props }, ref) {
		return (
			<button
				ref={ref}
				type={type}
				className={cn(
					"flex h-12 w-full cursor-pointer items-center justify-center rounded-[8px] px-6 text-[15px] font-medium transition-opacity focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-default disabled:opacity-35",
					variant === "primary"
						? "bg-[#141413] text-white hover:opacity-85 focus-visible:outline-[#141413] disabled:hover:opacity-35 dark:bg-[#f5f4ef] dark:text-[#141413] dark:focus-visible:outline-[#f5f4ef]"
						: cn("border bg-transparent hover:bg-black/[0.03] focus-visible:outline-[#141413] dark:hover:bg-white/5 dark:focus-visible:outline-[#f5f4ef]", HAIRLINE, INK),
					className,
				)}
				{...props}
			/>
		);
	},
);

/** The quiet text link under the button (Skip, "Something's not right?"). */
export function PersonaLink({ children, onClick, testid }: { children: ReactNode; onClick: () => void; testid?: string }) {
	return (
		<button
			type="button"
			data-testid={testid}
			onClick={onClick}
			className={cn("mx-auto mt-4 block cursor-pointer text-[14px] underline-offset-2 transition-colors hover:underline hover:text-[#141413] dark:hover:text-[#f5f4ef]", FAINT)}
		>
			{children}
		</button>
	);
}

export const PersonaInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function PersonaInput({ className, ...props }, ref) {
	return <input ref={ref} className={cn(FIELD, "h-12", className)} {...props} />;
});

export const PersonaTextarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function PersonaTextarea({ className, ...props }, ref) {
	return <textarea ref={ref} className={cn(FIELD, "min-h-32 resize-none py-3 leading-[1.5]", className)} {...props} />;
});

/** Persona's select: a native <select> in a 48px bordered box with a small
 *  filled caret on the right. */
export const PersonaSelect = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function PersonaSelect({ className, children, ...props }, ref) {
	return (
		<div className="relative">
			<select ref={ref} className={cn(FIELD, "h-12 cursor-pointer appearance-none pr-10", className)} {...props}>{children}</select>
			<svg aria-hidden="true" viewBox="0 0 10 6" className="pointer-events-none absolute top-1/2 right-4 size-2.5 -translate-y-1/2 fill-[#3d3d3a] dark:fill-[#c2c0b6]">
				<path d="M0 0h10L5 6z" />
			</svg>
		</div>
	);
});

/** One row of a choice list: a bordered 56px row, label on the left. Single
 *  choice shows a chevron (picking it moves on); multi shows a check box. */
export function PersonaChoice({ label, description, mode, selected, onClick, testid }: {
	label: string;
	description?: string;
	mode: "single" | "multi";
	selected: boolean;
	onClick: () => void;
	testid?: string;
}) {
	return (
		<button
			type="button"
			role={mode === "multi" ? "checkbox" : undefined}
			aria-checked={mode === "multi" ? selected : undefined}
			data-testid={testid}
			data-selected={selected || undefined}
			onClick={onClick}
			className={cn(
				"flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-[8px] border px-4 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#141413] dark:focus-visible:outline-[#f5f4ef]",
				selected
					? "border-[#141413] bg-white dark:border-[#f5f4ef] dark:bg-[#30302e]"
					: cn(HAIRLINE, RAISED, "hover:border-[#c9c6ba] dark:hover:border-[#55534e]"),
			)}
		>
			{mode === "multi" && (
				<span aria-hidden="true" className={cn(
					"flex size-[18px] shrink-0 items-center justify-center rounded-[4px] border transition-colors",
					selected ? "border-[#141413] bg-[#141413] text-white dark:border-[#f5f4ef] dark:bg-[#f5f4ef] dark:text-[#141413]" : "border-[#b8b5aa] dark:border-[#5c5a54]",
				)}>
					{selected && <CheckIcon className="size-3" strokeWidth={3} />}
				</span>
			)}
			<span className="min-w-0 flex-1">
				<span className={cn("block text-[15.5px] leading-snug", INK)}>{label}</span>
				{description && <span className={cn("mt-0.5 block text-[13px] leading-snug", FAINT)}>{description}</span>}
			</span>
			{mode === "single" && <ChevronRightIcon aria-hidden="true" className="size-[18px] shrink-0 text-[#8a8880] dark:text-[#7a7872]" strokeWidth={1.8} />}
		</button>
	);
}

/** The footer: the screen's language on the left (named in that language),
 *  the "SECURED WITH" mark on the right. `language` is the agent's English
 *  name for it; absent = the surface's own locale. With `onLanguageChange`
 *  the label is a menu (a native select laid over it): English / 中文. */
export function PersonaFooter({ language, onLanguageChange }: { language?: string; onLanguageChange?: (locale: VerifyLocale) => void }) {
	const locale = useVerifyLocale();
	const s = useVerifyStrings();
	const current = screenLocale(language) ?? (language ? "" : locale);
	return (
		<div className="flex shrink-0 items-end justify-between px-6 pt-3 pb-5">
			<span data-testid="verify-language" className={cn("relative flex items-center gap-2 rounded-md text-[14.5px] has-[select:focus-visible]:outline-2 has-[select:focus-visible]:outline-[#141413] dark:has-[select:focus-visible]:outline-[#f5f4ef]", SOFT, onLanguageChange && "hover:text-[#141413] dark:hover:text-[#f5f4ef]")}>
				<GlobeIcon aria-hidden="true" className="size-[17px]" strokeWidth={1.6} />
				{languageDisplayName(language, locale)}
				<svg aria-hidden="true" viewBox="0 0 10 6" className="ml-5 size-2 fill-current opacity-80"><path d="M0 0h10L5 6z" /></svg>
				{onLanguageChange && (
					<select
						data-testid="verify-language-select"
						aria-label={s.language}
						value={current}
						onChange={(event) => {
							const next = VERIFY_LOCALES.find((option) => option.locale === event.target.value);
							if (next) onLanguageChange(next.locale);
						}}
						className="absolute inset-0 cursor-pointer appearance-none opacity-0"
					>
						{current === "" && <option value="" disabled>{languageDisplayName(language, locale)}</option>}
						{VERIFY_LOCALES.map((option) => <option key={option.locale} value={option.locale}>{option.label}</option>)}
					</select>
				)}
			</span>
			<span className="flex flex-col items-end gap-[3px]" aria-label="Secured with Lumen Study">
				<span className={cn("text-[8.5px] leading-none font-semibold tracking-[0.16em]", FAINT)}>SECURED WITH</span>
				<span className={cn("flex items-center gap-1 text-[15px] leading-none font-semibold tracking-[-0.02em] lowercase", SOFT)}>
					<SunIcon aria-hidden="true" className="size-[13px]" strokeWidth={2.4} />
					lumen study
				</span>
			</span>
		</div>
	);
}

/** The loading ring, in ink. */
export function PersonaSpinner({ label }: { label: string }) {
	return (
		<div role="status" className="flex flex-col items-center gap-5">
			<svg aria-hidden="true" viewBox="0 0 48 48" className="size-11 animate-spin [animation-duration:900ms]">
				<circle cx="24" cy="24" r="20" fill="none" strokeWidth="3.5" className="stroke-[#e6e3d8] dark:stroke-[#3e3d39]" />
				<path d="M24 4 a20 20 0 0 1 20 20" fill="none" strokeWidth="3.5" strokeLinecap="round" className="stroke-[#141413] dark:stroke-[#f5f4ef]" />
			</svg>
			<span className={cn("text-[15.5px]", SOFT)}>{label}</span>
		</div>
	);
}

// ─── Illustrations (our own, monochrome line art) ────────────────────────────
//
// Ink strokes over shapes filled with the card's color, as the original's
// flow draws them; no color fills.

const STROKE = "stroke-[#3d3d3a] dark:stroke-[#d6d4cb]";
const SHAPE = "fill-[#faf9f5] dark:fill-[#262624]";
const ACCENT = "fill-[#3d3d3a] dark:fill-[#d6d4cb]";

/** The start screen: a student card in front of an open book, a cap on top. */
export function StudentIllustration() {
	return (
		<svg aria-hidden="true" viewBox="0 0 220 150" className="mx-auto h-[140px] w-[206px]" fill="none" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
			{/* The open book, behind on the left. */}
			<g className={STROKE}>
				<path d="M24 46 L72 38 L72 104 L24 112 Z" className={SHAPE} />
				<path d="M72 38 L120 46 L120 112 L72 104 Z" className={SHAPE} />
				<path d="M33 58 L62 53 M33 69 L62 64 M33 80 L54 76.5" strokeWidth="2" />
				<path d="M82 53 L110 58 M82 64 L110 69" strokeWidth="2" />
			</g>
			{/* The student card, in front. */}
			<g className={STROKE}>
				<rect x="86" y="62" width="104" height="70" rx="6" className={SHAPE} />
				<circle cx="114" cy="90" r="9" className={SHAPE} />
				<path d="M100 116 C100 105 128 105 128 116" className={SHAPE} />
				<path d="M140 84 L176 84 M140 96 L170 96 M140 108 L160 108" strokeWidth="2.2" />
				<path d="M164 108 L178 108" strokeWidth="2.2" strokeDasharray="3 4" />
			</g>
			{/* The mortarboard, top right. */}
			<g className={STROKE}>
				<path d="M150 22 L186 10 L214 24 L178 36 Z" className={SHAPE} />
				<path d="M164 30 L164 42 C172 48 186 48 194 42 L194 30" className={SHAPE} />
				<path d="M208 26 L208 44" strokeWidth="2" />
			</g>
			<circle cx="208" cy="47" r="3" className={ACCENT} />
		</svg>
	);
}

/** The success screen's mark, as the original's flow ends: a party popper —
 *  a beige cone pointing down-left, hollow confetti dots and curled
 *  streamers bursting from its mouth, in ink line art. */
export function SuccessMark() {
	return (
		<svg aria-hidden="true" viewBox="0 0 110 110" className="size-[112px]" fill="none" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
			<g className={STROKE}>
				{/* The cone, its mouth a shallow arc. */}
				<path d="M6 100 L30 46 Q50 58 62 88 Z" className="fill-[#e3dccd] dark:fill-[#5b554b]" />
				{/* Streamers. */}
				<path d="M48 22 C54 30 44 40 50 50" />
				<path d="M64 26 C66 36 58 44 62 54" />
				<path d="M70 62 L80 60" />
				<path d="M68 72 C74 70 80 74 88 72" />
				{/* Confetti. */}
				<circle cx="36" cy="26" r="4.2" className={SHAPE} />
				<circle cx="57" cy="8" r="4.2" className={SHAPE} />
				<circle cx="83" cy="37" r="4.2" className={SHAPE} />
				<circle cx="80" cy="54" r="3.6" className={SHAPE} />
				<circle cx="98" cy="78" r="4.2" className={SHAPE} />
			</g>
		</svg>
	);
}

/** The error screen: a card with an exclamation badge. */
export function ErrorIllustration() {
	return (
		<svg aria-hidden="true" viewBox="0 0 160 120" className="mx-auto h-[110px] w-[146px]" fill="none" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
			<rect x="30" y="34" width="96" height="62" rx="6" className={cn(SHAPE, STROKE)} />
			<circle cx="54" cy="58" r="8" className={STROKE} />
			<path d="M41 82 C41 72 67 72 67 82" className={STROKE} />
			<path d="M80 56 C84 53 88 59 92 56 C96 53 100 59 104 56 M80 68 C84 65 88 71 92 68 C96 65 100 71 104 68 M80 80 C84 77 88 83 92 80" strokeWidth="2" className={STROKE} />
			<circle cx="122" cy="34" r="13" className={cn(SHAPE, STROKE)} />
			<path d="M122 27 L122 36" strokeWidth="2.6" className={STROKE} />
			<circle cx="122" cy="41" r="1.6" className={ACCENT} />
		</svg>
	);
}
