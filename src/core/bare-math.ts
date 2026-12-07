import { readContentSpans } from "./content-reader.ts";

/**
 * Bare math in question fields (owner, 2026-12-05): a subscripted variable
 * written outside `$…$` (and outside code) — `U_G`, `i_C`, `R_{c}` — renders
 * as raw text in the learner's card. The question tools refuse such a call
 * and name the spots, so the agent re-sends it with the math delimited.
 * The prose/code/math split is the renderer's own (content-reader), so what
 * counts as "inside math" here is what renders as math there.
 */

/** A 1–3 letter variable with a subscript, standing alone (not part of a
 *  longer word, a path or a file name such as `my_notes.pdf`). */
const BARE_SUBSCRIPT = /(?<![A-Za-z0-9\\/._-])[A-Za-z]{1,3}_(?:\{[^}\n]{1,20}\}|[A-Za-z0-9]{1,4})(?![A-Za-z0-9_.\-/])/g;

/** The bare subscripted variables in one text, in order, deduplicated. */
export function bareMathIn(text: string): string[] {
	const found: string[] = [];
	for (const span of readContentSpans(text)) {
		if (span.kind !== "prose") continue;
		for (const match of span.raw.matchAll(BARE_SUBSCRIPT)) if (!found.includes(match[0])) found.push(match[0]);
	}
	return found;
}

/** One problem line per field that holds bare math. `fields` maps a field
 *  name (as the model knows it) to its text. */
export function bareMathProblems(fields: Record<string, string | undefined>): string[] {
	const problems: string[] = [];
	for (const [name, text] of Object.entries(fields)) {
		if (!text) continue;
		const bare = bareMathIn(text);
		if (bare.length === 0) continue;
		problems.push(
			`${name} has math outside $…$, which shows as raw text to the learner: ${bare.slice(0, 5).map((b) => `"${b}"`).join(", ")}${bare.length > 5 ? ", …" : ""}. ` +
			"Put every variable and formula in $…$ (e.g. $U_G = 4\\,\\text{V}$) and send the call again.",
		);
	}
	return problems;
}
