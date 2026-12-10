/**
 * The mistakes book's own state (finals-week plan #6): which mistakes the
 * learner marked conquered, by mistake id (`${chatId}:${toolCallId}`,
 * unique across projects, so a session moved to another project keeps its
 * marks). data/mistakes.json — read-modify-write, not a ledger. The
 * mistakes themselves are read from the transcripts (src/core/mistakes.ts).
 */
import fs from "node:fs";
import path from "node:path";
import { PATHS } from "../../config.ts";
import { writeFileAtomicSync } from "./atomic-write.ts";

interface MistakesFile { version: 1; mastered: Record<string, string> }

const file = () => path.join(/* turbopackIgnore: true */ PATHS.data, "mistakes.json");

function readFile(): MistakesFile {
	try {
		const raw = JSON.parse(fs.readFileSync(file(), "utf8")) as Partial<MistakesFile>;
		const mastered: Record<string, string> = {};
		if (raw && typeof raw.mastered === "object" && raw.mastered) {
			for (const [id, at] of Object.entries(raw.mastered)) if (typeof at === "string") mastered[id] = at;
		}
		return { version: 1, mastered };
	} catch {
		return { version: 1, mastered: {} }; // none yet, or unreadable: nothing is marked
	}
}

export const mistakeMarks = {
	/** Mistake id → when it was marked conquered. */
	mastered(): Record<string, string> {
		return readFile().mastered;
	},
	setMastered(id: string, mastered: boolean, at = new Date().toISOString()): void {
		const state = readFile();
		if (mastered) state.mastered[id] = state.mastered[id] ?? at;
		else delete state.mastered[id];
		fs.mkdirSync(path.dirname(file()), { recursive: true });
		writeFileAtomicSync(file(), JSON.stringify(state, null, "\t") + "\n", { allowInPlaceFallback: true });
	},
};
