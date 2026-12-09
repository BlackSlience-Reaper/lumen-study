/**
 * SKILLS: subject and learner-type guidance the agent loads on demand
 * (agent/tools/skills.ts). A skill is a markdown file under
 * src/agent/prompts/skills/; `load_skill` returns its text as the tool
 * result (the load_<mode> idiom), so the system prompt never changes and
 * the loaded text lives in the transcript. Skills stack: several can be
 * loaded at once and none unloads another.
 *
 * Nothing extra is persisted: which skills are loaded is read off the
 * model-visible transcript. A compaction cut that drops a load's result
 * drops the skill with it, so it can be loaded again.
 */

import { activeCompactionOf, keptIndexFor } from "./compaction.ts";
import type { LhMessage } from "./native-messages.ts";

export const LOAD_SKILL_TOOL = "load_skill";

/** A load result's details. `loaded`: skills whose text this result
 *  carries; `alreadyLoaded`: requested skills already in context. */
export interface LoadSkillDetails {
	ok: true;
	loaded: string[];
	alreadyLoaded: string[];
}

function loadedByResult(message: LhMessage): string[] {
	if (message.role !== "toolResult" || message.isError || message.toolName !== LOAD_SKILL_TOOL) return [];
	const details = message.details as Partial<LoadSkillDetails> | null | undefined;
	if (details?.ok !== true || !Array.isArray(details.loaded)) return [];
	return details.loaded.filter((name): name is string => typeof name === "string");
}

/** The skills whose text the model can still see at the end of
 *  `messages`: every clean load_skill result after the active compaction
 *  cut. */
export function loadedSkills(messages: readonly LhMessage[]): Set<string> {
	const active = activeCompactionOf(messages);
	const start = active ? Math.max(0, keptIndexFor(messages, active)) : 0;
	const names = new Set<string>();
	for (let i = start; i < messages.length; i++) {
		for (const name of loadedByResult(messages[i]!)) names.add(name);
	}
	return names;
}
