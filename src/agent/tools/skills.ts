/**
 * load_skill (core/skills.ts): loads subject and learner-type guidance
 * from the skill catalog (agent/skills.ts). The result IS the skills'
 * text — the load_<mode> idiom — so the system prompt and its cache hold.
 * A tutor tool: the prober, teacher, practice and ask agents and the auto
 * base all carry it.
 *
 * A skill already in context is not sent again. "In context" = a clean
 * load result the model can still see in the record (loadedSkills), or a
 * load made earlier this turn: the record freezes at the turn's
 * write-ahead, so the turn's own loads live in a set keyed to the turn's
 * tutor context (shared across an auto session's per-mode rebuilds).
 */

import { Type } from "typebox";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import { invalidInputResult, toToolResult } from "../tool-execute.ts";
import { LOAD_SKILL_TOOL, loadedSkills, type LoadSkillDetails } from "../../core/skills.ts";
import { SKILLS, type Skill } from "../skills.ts";
import type { ChatStore } from "../../core/ports.ts";

export interface SkillToolContext {
	chatId: string;
	chatStore: Pick<ChatStore, "getChat">;
}

const turnLoads = new WeakMap<SkillToolContext, Set<string>>();

function inContext(ctx: SkillToolContext): Set<string> {
	let set = turnLoads.get(ctx);
	if (!set) {
		set = loadedSkills(ctx.chatStore.getChat(ctx.chatId)?.messages ?? []);
		turnLoads.set(ctx, set);
	}
	return set;
}

function catalogLines(skills: readonly Skill[]): string {
	return skills.map((skill) => `- ${skill.name}: ${skill.description}`).join("\n");
}

function describe(skills: readonly Skill[]): string {
	const learner = skills.filter((skill) => skill.name.startsWith("learner-"));
	const subject = skills.filter((skill) => !skill.name.startsWith("learner-"));
	return (
		"Load subject and learner-type guidance: how to assess this learner and how to teach and practise this material. " +
		"Returns the skills' text; follow it from then on, within your instructions. Skills stack and stay loaded. " +
		"Pass every skill that fits in one call, usually one subject and one or two learner types. " +
		"A skill already loaded is not sent again.\n\n" +
		`Subjects:\n${catalogLines(subject)}\n\nLearner types:\n${catalogLines(learner)}`
	);
}

export function loadSkillTool(ctx: SkillToolContext, skills: readonly Skill[] = SKILLS): AgentTool<any> {
	const byName = new Map(skills.map((skill) => [skill.name, skill]));
	const names = [...byName.keys()];
	const input = Type.Object({
		names: Type.Array(Type.String({ enum: names }), {
			minItems: 1,
			description: "Skill names from the catalog in this tool's description.",
		}),
	});
	return {
		name: LOAD_SKILL_TOOL,
		label: LOAD_SKILL_TOOL,
		description: describe(skills),
		parameters: input,
		execute: async (_toolCallId, args: { names: string[] }) => {
			const requested = [...new Set(args.names.map((name) => name.trim()))];
			const unknown = requested.filter((name) => !names.includes(name));
			if (unknown.length > 0) {
				return invalidInputResult(LOAD_SKILL_TOOL, [`Unknown skill${unknown.length > 1 ? "s" : ""}: ${unknown.join(", ")}. Known: ${names.join(", ")}.`]);
			}
			const have = inContext(ctx);
			const alreadyLoaded = requested.filter((name) => have.has(name));
			const loaded = requested.filter((name) => !have.has(name));
			for (const name of loaded) have.add(name);
			const details: LoadSkillDetails = { ok: true, loaded, alreadyLoaded };
			const parts: string[] = [];
			if (loaded.length > 0) {
				parts.push(`Loaded: ${loaded.join(", ")}. This guidance applies from here on, inside your instructions above; where it seems to conflict with them, they win.`);
			}
			if (alreadyLoaded.length > 0) {
				parts.push(`Already loaded above, still in force: ${alreadyLoaded.join(", ")}.`);
			}
			for (const name of loaded) parts.push(byName.get(name)!.body);
			return toToolResult({ text: parts.join("\n\n---\n\n"), details });
		},
	};
}
