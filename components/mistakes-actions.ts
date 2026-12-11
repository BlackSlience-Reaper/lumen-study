/**
 * What the mistakes book does with a selection (finals-week plan #6):
 * the opening message and graph picks of a variant practice session, and
 * FSRS flashcards through the Flashcards plugin's own operations. Pure
 * apart from the plugin call it is handed.
 */
import type { Mistake } from "@/src/core";
import type { DraftPick } from "@/components/new-session";
import type { MistakesStrings } from "@/components/i18n/mistakes";

const optionLine = (o: NonNullable<Mistake["options"]>[number]) => `${o.letter ? `${o.letter}. ` : "- "}${o.label}`;

/** The correct answer as text: the keyed options, else the committed answer. */
export function correctAnswerText(m: Mistake): string | undefined {
	const keyed = (m.options ?? []).filter((o) => o.correct);
	if (keyed.length > 0) return keyed.map(optionLine).join("\n");
	return m.correctAnswer;
}

/** What he answered, as text. */
export function myAnswerText(m: Mistake, t: MistakesStrings): string | undefined {
	if (m.dontKnow) return t.dontKnowAnswer;
	const chosen = (m.options ?? []).filter((o) => o.chosen);
	const parts = [...chosen.map(optionLine), ...(m.myAnswer ? [m.myAnswer] : [])];
	return parts.length > 0 ? parts.join("\n") : undefined;
}

function mistakeBlock(m: Mistake, t: MistakesStrings): string {
	const lines = [`${t.promptQuestion}\n${m.question}`];
	if (m.options?.length) lines.push(`${t.promptOptions}\n${m.options.map(optionLine).join("\n")}`);
	const mine = myAnswerText(m, t);
	if (m.dontKnow) lines.push(t.promptDontKnow);
	else if (mine) lines.push(`${t.promptMyAnswer}\n${mine}`);
	if (m.thinking) lines.push(`${t.promptMyThinking}\n${m.thinking}`);
	if (typeof m.confidence === "number" && m.kind === "blind-spot") lines.push(t.promptConfidence(m.confidence));
	if (m.kind === "hinted" && m.hints > 0) lines.push(t.promptHints(m.hints));
	const correct = correctAnswerText(m);
	if (correct) lines.push(`${t.promptCorrect}\n${correct}`);
	if (m.explanation) lines.push(`${t.promptExplanation}\n${m.explanation}`);
	return lines.join("\n\n");
}

/** The opening message of a practice session on these mistakes. */
export function mistakePracticePrompt(mistakes: readonly Mistake[], t: MistakesStrings): string {
	if (mistakes.length === 1) return `${t.practiceOne}\n\n${mistakeBlock(mistakes[0]!, t)}`;
	return [t.practiceMany(mistakes.length), ...mistakes.map((m, i) => `## ${t.promptMistake(i + 1)}\n\n${mistakeBlock(m, t)}`)].join("\n\n");
}

/** The propositions the mistakes are about, once each (the session's map context). */
export function mistakePicks(mistakes: readonly Mistake[]): DraftPick[] {
	const picks = new Map<string, DraftPick>();
	for (const m of mistakes) for (const n of m.nodes) if (!picks.has(n.id)) picks.set(n.id, { id: n.id, name: n.name, statement: n.statement });
	return [...picks.values()].slice(0, 64);
}

const clip = (text: string, max: number) => {
	const flat = text.replace(/\s+/g, " ").trim();
	return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};

/** One flashcard: the question (with its options) on the front, the right
 *  answer, the explanation and what he got wrong on the back. */
export function mistakeCard(m: Mistake, t: MistakesStrings): { name: string; question: string; answer: string } {
	const question = m.options?.length ? `${m.question}\n\n${m.options.map(optionLine).join("\n")}` : m.question;
	const back: string[] = [];
	const correct = correctAnswerText(m);
	if (correct) back.push(correct);
	if (m.explanation) back.push(m.explanation);
	const mine = myAnswerText(m, t);
	if (mine && !m.dontKnow) back.push(`**${t.cardMyMistake}** ${mine}`);
	return { name: clip(m.question, 60) || t.deckName, question, answer: back.join("\n\n") || "—" };
}

export type PluginCall = (operation: string, input: unknown) => Promise<unknown>;

interface FlashcardsState { decks?: { id: string; name: string }[]; propositions?: { id: string }[] }

/** The Flashcards plugin's operation endpoint (the same one its own UI calls). */
export const flashcardsCall: PluginCall = async (operation, input) => {
	const response = await fetch("/api/plugins/flashcards/call", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ operation, input }),
	});
	const body = await response.json().catch(() => null) as { result?: unknown; error?: unknown } | null;
	if (!response.ok) throw new Error(typeof body?.error === "string" ? body.error : `HTTP ${response.status}`);
	return body?.result ?? null;
};

/** Put the mistakes into the "Mistakes" deck of the current project, making
 *  the deck on first use. Each card's request id is the mistake's, so making
 *  cards for the same mistake again adds nothing. */
export async function makeMistakeFlashcards(mistakes: readonly Mistake[], t: MistakesStrings, call: PluginCall = flashcardsCall): Promise<{ made: number; had: number }> {
	const names = new Set(["Mistakes", "错题本", t.deckName]);
	const find = (state: unknown) => ((state as FlashcardsState | null)?.decks ?? []).find((d) => names.has(d.name));
	const state = await call("get-state", {});
	// A card made before comes back with its old id.
	const existing = new Set(((state as FlashcardsState | null)?.propositions ?? []).map((p) => p.id));
	let deck = find(state);
	if (!deck) deck = find(await call("create-deck", { name: t.deckName }));
	if (!deck) throw new Error("The deck could not be created.");
	let made = 0, had = 0;
	for (const m of mistakes) {
		const card = mistakeCard(m, t);
		try {
			const created = await call("create-card", { requestId: `mistake:${m.id}`, deckId: deck.id, ...card }) as { propositionId?: string } | null;
			if (created?.propositionId && existing.has(created.propositionId)) had++;
			else made++;
		} catch (error) {
			// The same mistake carded before (in the other language, say).
			if (error instanceof Error && /already used/i.test(error.message)) { had++; continue; }
			throw error;
		}
	}
	return { made, had };
}
