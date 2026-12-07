import { Type, type Static } from "typebox";

/** An agent's offer of a new teaching session: the input of the
 *  `start_session` tool. Clicking the card's button creates the session in
 *  the offering session's project. */
export const startSessionInputSchema = Type.Object({
	topic: Type.String({ minLength: 1, description: "What the new session is about, in a few words." }),
	materials: Type.Optional(Type.Array(Type.String(), {
		description: "File paths of the material the new session should work from.",
	})),
	message: Type.String({
		minLength: 1,
		description:
			"The new session's opening message, written as the learner's request — what to study, what is already done, " +
			"material paths, anything the new session must check first.",
	}),
});

export type StartSessionInput = Static<typeof startSessionInputSchema>;

/** The tool's record-facing result (the card renders from it). */
export interface StartSessionDetails {
	ok: true;
	topic: string;
	materials: string[];
	message: string;
}

/** The record-facing result, or undefined for any other output (an
 *  invalid-input result, a missing output). */
export function parseStartSessionDetails(output: unknown): StartSessionDetails | undefined {
	const o = output as Partial<StartSessionDetails> | null | undefined;
	if (!o || typeof o !== "object" || o.ok !== true) return undefined;
	if (typeof o.topic !== "string" || typeof o.message !== "string") return undefined;
	if (!Array.isArray(o.materials) || !o.materials.every((m) => typeof m === "string")) return undefined;
	return o as StartSessionDetails;
}

/** The new session's first message: the agent's words plus the material
 *  paths, always present whatever the agent wrote. */
export function startSessionOpeningMessage(details: Pick<StartSessionDetails, "message" | "materials">): string {
	const message = details.message.trim();
	return details.materials.length > 0 ? `${message}\n\nMaterials: ${details.materials.join("; ")}` : message;
}
