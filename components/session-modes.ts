/**
 * The ways to start a session from a composer: auto (the agent loads the
 * teach, probe, practice or ask mode itself), a lesson, a practice session,
 * a direct question, or a memory intake. Shared by home and the draft page
 * so their mode switches, placeholders and creation bodies cannot drift
 * apart. Auto is the default.
 */
export const SESSION_MODES = ["auto", "teach", "practice", "ask", "intake"] as const;
export type SessionMode = (typeof SESSION_MODES)[number];

export const DEFAULT_SESSION_MODE: SessionMode = "auto";

export const SESSION_MODE_LABEL: Record<SessionMode, string> = {
	auto: "Auto",
	teach: "Teach",
	practice: "Practice",
	ask: "Ask",
	intake: "Intake",
};

export const SESSION_MODE_PLACEHOLDER: Record<SessionMode, string> = {
	auto: "What do you want to learn?",
	teach: "What do you want to learn?",
	practice: "What do you want to practice?",
	ask: "What do you want to ask?",
	intake: "Tell me about yourself, and attach notes or course folders if you have them",
};

/** `?mode=` on the draft page; anything unrecognized is auto. */
export function sessionModeOf(value: unknown): SessionMode {
	return (SESSION_MODES as readonly unknown[]).includes(value) ? value as SessionMode : DEFAULT_SESSION_MODE;
}
