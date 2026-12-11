/**
 * Projects: a project groups sessions, owns
 * its own knowledge graph and its own memory topics (the Profile stays
 * global), and carries free-text instructions that are frozen onto each new
 * session. Every record without a project field belongs to the default
 * project, so data written before projects existed needs no migration.
 */
import type { ChatKind } from "./chat.ts";
import type { MasteryStatus } from "../mastery.ts";

/** The default project's fixed id. It always exists, cannot be deleted, and
 * keeps the pre-project storage locations (data/graph). */
export const DEFAULT_PROJECT_ID = "default";

/** The default project's name until the learner renames it. */
export const DEFAULT_PROJECT_NAME = "Default";

/** One project in the registry (data/projects.json). */
export interface ProjectRecord {
	id: string;
	name: string;
	/** Free-text instructions appended to the system prompt of sessions
	 * created in this project; empty when none. */
	instructions: string;
	/** The exam date (finals-week plan #9) as a local calendar day,
	 * "YYYY-MM-DD"; absent when none is set. */
	examDate?: string;
	/** What the learner is aiming for in this project ("pass the final",
	 * "an A in Calculus II"); absent when none is set. */
	goal?: string;
	createdAt: string;
	updatedAt: string;
}

/** A calendar day, "YYYY-MM-DD", that exists. */
export function isExamDate(value: unknown): value is string {
	if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
	const [y, m, d] = value.split("-").map(Number) as [number, number, number];
	const date = new Date(Date.UTC(y, m - 1, d));
	return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** The longest goal kept. */
export const PROJECT_GOAL_MAX = 200;

/** Whole days from `today` (a local "YYYY-MM-DD") to the exam: 0 on the
 * day, negative after it. */
export function daysUntil(examDate: string, today: string): number {
	const at = (day: string) => { const [y, m, d] = day.split("-").map(Number) as [number, number, number]; return Date.UTC(y, m - 1, d); };
	return Math.round((at(examDate) - at(today)) / 86_400_000);
}

/** A Date's local calendar day, "YYYY-MM-DD". */
export function localDay(date: Date): string {
	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** One project at a glance (finals-week plan #9): GET /api/projects/<id>/overview. */
export interface ProjectOverview {
	projectId: string;
	name: string;
	/** "YYYY-MM-DD"; absent when none is set. */
	examDate?: string;
	goal?: string;
	/** Flashcards due today, overdue included. Null when the Flashcards plugin
	 *  is off or the project is not the current one (its cards follow it). */
	dueCards: number | null;
	mistakes: { open: number; blindSpots: number; conquered: number };
	/** Propositions that need attention or are shaky. */
	weakCount: number;
	/** The weakest of them, needs-attention first. */
	weakNodes: { id: string; name: string; statement: string; status: MasteryStatus }[];
	/** The session last worked on, archived ones aside. */
	latestSession: { id: string; title: string; kind: ChatKind; updatedAt: string } | null;
}

/** The project registry file. `current` is the project the app last showed,
 * shared by every window and restored on the next launch. */
export interface ProjectsState {
	version: 1;
	current: string;
	projects: ProjectRecord[];
}

/** A project's instructions as frozen onto a session at creation (like
 * MemorySnapshot): unchanged for the session's life so the system prompt
 * stays byte-stable; re-stamped only when the session moves project. */
export interface ProjectInstructionsSnapshot {
	/** When the snapshot was taken (ISO). */
	at: string;
	/** The text appended to the session's system prompt. */
	text: string;
}

/** Project ids name a directory (data/projects/<id>/), so only lowercase
 * letters, digits and inner hyphens are allowed. */
const PROJECT_ID_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;

export function isProjectId(value: unknown): value is string {
	return typeof value === "string" && PROJECT_ID_PATTERN.test(value);
}

/** The project a record belongs to; absent means the default project. */
export function projectIdOf(record: { projectId?: string } | null | undefined): string {
	return record?.projectId ?? DEFAULT_PROJECT_ID;
}
