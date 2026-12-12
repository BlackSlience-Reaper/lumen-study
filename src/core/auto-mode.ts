/**
 * AUTO SESSIONS (kind "auto"): the agent starts on a general base and
 * loads one mode at a time through a tool — load_probe, load_teach,
 * load_practice, load_ask. Every mode's tools are declared from the
 * start; a load returns that mode's instructions and unlocks the mode's
 * own tools (agent/tools/auto.ts), loading another mode locks them again,
 * and a clean probe_done drops the probe back to the base. Nothing extra is persisted: the active mode is read off the
 * transcript, and every kind-gated behavior (UI, extraction, hints,
 * plugins) follows the EFFECTIVE kind derived from it.
 */

import type { ChatKind } from "./contracts/chat.ts";
import { activeCompactionOf, keptIndexFor } from "./compaction.ts";
import { probeDoneResultIds, type LhMessage } from "./native-messages.ts";

/** The modes an auto session can load, in the order the tools are listed. */
export const AUTO_MODES = ["probe", "teach", "practice", "ask"] as const;
export type AutoMode = (typeof AUTO_MODES)[number];

/** The load tool's name for each mode. */
export const LOAD_TOOL_NAMES: Readonly<Record<AutoMode, `load_${AutoMode}`>> = {
	probe: "load_probe",
	teach: "load_teach",
	practice: "load_practice",
	ask: "load_ask",
};

/** The mode a tool name loads, or null when it is not a load tool. */
export function autoModeOfLoadTool(name: string): AutoMode | null {
	for (const mode of AUTO_MODES) if (LOAD_TOOL_NAMES[mode] === name) return mode;
	return null;
}

/** A load result's details: ok with the mode now loaded. */
export interface LoadModeDetails {
	ok: true;
	mode: AutoMode;
	/** The mode was already loaded; nothing changed. */
	alreadyLoaded?: boolean;
}

function loadedModeOf(message: LhMessage): AutoMode | null {
	if (message.role !== "toolResult" || message.isError) return null;
	const mode = autoModeOfLoadTool(message.toolName);
	if (!mode) return null;
	const details = message.details as { ok?: unknown } | null | undefined;
	return details?.ok === false ? null : mode;
}

/** The mode an auto session has loaded at the end of `messages`: the last
 *  clean load result, unless a clean probe_done came after it (the probe
 *  then hands back to the base). null = nothing loaded. */
export function activeAutoMode(messages: readonly LhMessage[]): AutoMode | null {
	const modes = autoModesAt(messages);
	return modes.length > 0 ? modes[modes.length - 1]!.after : null;
}

/** Per message (index-aligned): the mode it was written under (`during`,
 *  the mode loaded before it) and the mode loaded once it is folded in
 *  (`after`). */
export function autoModesAt(messages: readonly LhMessage[]): Array<{ during: AutoMode | null; after: AutoMode | null }> {
	const concluded = probeDoneResultIds(messages);
	let mode: AutoMode | null = null;
	return messages.map((message) => {
		const during = mode;
		const loaded = loadedModeOf(message);
		if (loaded) mode = loaded;
		else if (message.role === "toolResult" && concluded.has(message.id) && mode === "probe") mode = null;
		return { during, after: mode };
	});
}

/** Graph extraction in an auto session reads only what was written under
 *  the probe or teach mode — a teaching session's own material. Prose from
 *  the base, ask and practice never feeds the graph. */
export function autoModeExtractable(mode: AutoMode | null): boolean {
	return mode === "probe" || mode === "teach";
}

/** Does a session feed graph extraction at all: a teaching session, or an
 *  auto session whatever mode it is in now (coverageOf keeps only the
 *  messages its probe and teach modes wrote). */
export function extractionKindApplies(record: { kind?: ChatKind | (string & {}); messages: readonly LhMessage[] }): boolean {
	return record.kind === "auto" || effectiveKindOf(record) === "teach";
}

/** Can the model still see `mode`'s instructions at the end of
 *  `messages`: a clean load result for it that carried the text (not an
 *  "already loaded" reply) after the active compaction cut. A cut that
 *  drops the result drops the instructions with it, so the mode can be
 *  loaded again (core/skills.ts loadedSkills' rule). */
export function modeInstructionsVisible(messages: readonly LhMessage[], mode: AutoMode): boolean {
	const active = activeCompactionOf(messages);
	const start = active ? Math.max(0, keptIndexFor(messages, active)) : 0;
	for (let i = start; i < messages.length; i++) {
		const message = messages[i]!;
		if (loadedModeOf(message) !== mode) continue;
		const details = (message as { details?: Partial<LoadModeDetails> | null }).details;
		if (!details?.alreadyLoaded) return true;
	}
	return false;
}

/** TURN-SCOPED MODE STATE (the practice gate's idiom): the record freezes
 *  at the turn's write-ahead, so a load made earlier in this turn is not in
 *  it yet. The gate seeds once from the record at construction; load tools
 *  and probe_done flip it, and the agent swaps its tools off it. */
export interface AutoModeGate {
	mode: AutoMode | null;
	/** The mode whose instructions a load in THIS turn returned (the
	 *  record does not hold that result yet). */
	shownThisTurn?: AutoMode;
}

/** The session kind everything kind-gated reads. */
export type EffectiveKind = Exclude<ChatKind, "auto">;

/** The kind an auto session behaves as in a mode: probe and teach are a
 *  teaching session, practice a practice session, and the base or ask an
 *  ask session. */
export function effectiveKindOfMode(mode: AutoMode | null): EffectiveKind {
	return mode === "probe" || mode === "teach" ? "teach" : mode === "practice" ? "practice" : "ask";
}

/** A record's effective kind: its own kind, or for an auto session the
 *  kind of the mode it has loaded. An absent kind reads as teach. */
export function effectiveKindOf(record: { kind?: ChatKind | (string & {}); messages: readonly LhMessage[] }): EffectiveKind {
	const kind = record.kind;
	if (kind === "auto") return effectiveKindOfMode(activeAutoMode(record.messages));
	return kind === "practice" ? "practice" : kind === "intake" ? "intake" : kind === "ask" ? "ask" : "teach";
}
