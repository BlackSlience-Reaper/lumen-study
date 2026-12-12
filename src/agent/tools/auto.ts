/**
 * THE AUTO TOOLS (kind "auto" sessions, core/auto-mode.ts): the general set
 * (the ask agent's tools: the learner's files, the job tools, the map
 * readers, memory, the tutor tools and ask_user_question), four load tools,
 * and every mode's own tools. The registry is FIXED for the whole session
 * (fixedAutoTools): every mode's tools are declared from the start, and a
 * mode's own tools work only while that mode is loaded. One mode at a time:
 * loading another locks the previous mode's tools again.
 *
 * A load's RESULT is the mode's instructions (the skill idiom): the system
 * prompt and the tool list stay the same for the whole session, so the
 * prompt cache holds across loads and a CLI adapter's waiting process can
 * take the next result, and the loaded text lives in the transcript.
 */

import { Type } from "typebox";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import { AUTO_MODES, LOAD_TOOL_NAMES, modeInstructionsVisible, type AutoMode, type AutoModeGate, type LoadModeDetails } from "../../core/auto-mode.ts";
import type { EnabledTools } from "../../core/pending.ts";
import { createProberTools, createTeacherTools, type ProberToolContext, type TeacherToolContext } from "../tools.ts";
import { practiceTools, type PracticeGate, type PracticeToolContext } from "./practice.ts";
import { askTools, type AskToolContext } from "./ask.ts";
import { serverExecute } from "../tool-execute.ts";
import { healToolRecord } from "./heal.ts";

/** Every mode's own context; the auto agent builds each mode's registry
 *  from the matching one (the prober's gets the turn's mode gate). */
export interface AutoToolContext {
	prober: ProberToolContext;
	teacher: TeacherToolContext;
	practice: PracticeToolContext;
	ask: AskToolContext;
}

const LOAD_DESCRIPTION: Record<AutoMode, string> = {
	probe: "Load the probe mode: find out where the learner stands on a topic before teaching it, with probing questions, ending with probe_done (which returns the session to the auto base).",
	teach: "Load the teach mode: plan a teaching arc, teach it, and check understanding with quizzes.",
	practice: "Load the practice mode: pose problems on material the learner already holds, one at a time, with hints and verdicts.",
	ask: "Load the ask mode: answer the learner's question or problem directly and completely.",
};

const emptyInput = Type.Object({});

/** Can the model still see a loaded mode's instructions: returned by a
 *  load this turn, or a load result in the record past the compaction cut. */
export type InstructionsVisible = (mode: AutoMode) => boolean;

/** One load tool. Its result is the mode's instructions; loading the mode
 *  that is already loaded changes nothing while its instructions are still
 *  visible, and sends them again once a compaction cut has dropped them. */
export function loadModeTool(mode: AutoMode, gate: AutoModeGate, instructionsFor: (mode: AutoMode) => string, instructionsVisible: InstructionsVisible): AgentTool<typeof emptyInput> {
	const name = LOAD_TOOL_NAMES[mode];
	return {
		name,
		label: name,
		description: `${LOAD_DESCRIPTION[mode]} Returns the mode's instructions and unlocks its tools; any other loaded mode is unloaded and its tools are locked again. Takes no arguments.`,
		parameters: emptyInput,
		execute: serverExecute(name, emptyInput, () => {
			if (gate.mode === mode && instructionsVisible(mode)) {
				const details: LoadModeDetails = { ok: true, mode, alreadyLoaded: true };
				return { text: `The ${mode} mode is already loaded; its instructions above still apply.`, details };
			}
			const previous = gate.mode === mode ? null : gate.mode;
			const reload = gate.mode === mode;
			gate.mode = mode;
			gate.shownThisTurn = mode;
			const details: LoadModeDetails = { ok: true, mode };
			const header = reload
				? `The ${mode} mode is still loaded; its instructions were cut from the conversation, so here they are again. They govern this session until another mode is loaded; the auto base still applies wherever they are silent.`
				: `The ${mode} mode is now loaded${previous ? ` (the ${previous} mode is unloaded and its tools are locked again)` : ""}. The instructions below govern this session from here until another mode is loaded; the auto base still applies wherever they are silent.`;
			return { text: `${header}\n\n---\n\n${instructionsFor(mode)}`, details };
		}),
	};
}

/** The four load tools, in AUTO_MODES order. */
export function loadModeTools(gate: AutoModeGate, instructionsFor: (mode: AutoMode) => string, instructionsVisible: InstructionsVisible): Record<string, AgentTool<any>> {
	return healToolRecord(Object.fromEntries(AUTO_MODES.map((mode) => [LOAD_TOOL_NAMES[mode], loadModeTool(mode, gate, instructionsFor, instructionsVisible)])));
}

/** The builtin registry for one mode (null = the auto base): the general
 *  set, the mode's own registry over it, then the load tools. The per-turn
 *  gates (practice, mode) are shared by every mode's registry. */
export function autoTools(
	ctx: AutoToolContext,
	mode: AutoMode | null,
	gates: { mode: AutoModeGate; practice: PracticeGate },
	instructionsFor: (mode: AutoMode) => string,
	enabled?: EnabledTools,
): Record<string, AgentTool<any>> {
	const base = askTools(ctx.ask, enabled);
	const own = mode === "probe" ? createProberTools({ ...ctx.prober, autoGate: gates.mode }, enabled)
		: mode === "teach" ? createTeacherTools(ctx.teacher, enabled)
			: mode === "practice" ? practiceTools(ctx.practice, gates.practice)
				: {};
	const instructionsVisible: InstructionsVisible = (loaded) => gates.mode.shownThisTurn === loaded
		|| modeInstructionsVisible(ctx.teacher.chatStore.getChat(ctx.teacher.chatId)?.messages ?? [], loaded);
	return { ...base, ...own, ...loadModeTools(gates.mode, instructionsFor, instructionsVisible) };
}

/** The registries fixedAutoTools merges, in declaration order. */
export const AUTO_REGISTRY_MODES: readonly (AutoMode | null)[] = [null, ...AUTO_MODES];

function joinWords(items: readonly string[], word: "and" | "or"): string {
	return items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} ${word} ${items.at(-1)}`;
}

/** The description prefix of a tool that only some modes have. */
export function modeOnlyPrefix(modes: readonly AutoMode[]): string {
	const label = joinWords(modes, "and");
	return `${label.charAt(0).toUpperCase()}${label.slice(1)} mode${modes.length > 1 ? "s" : ""} only: ${joinWords(modes.map((mode) => LOAD_TOOL_NAMES[mode]), "or")} first. `;
}

/** The error a mode's own tool answers with while its mode is not loaded. */
export function modeLockedText(name: string, modes: readonly AutoMode[]): string {
	const one = modes.length === 1;
	return `\`${name}\` belongs to the ${joinWords(modes, "and")} mode${one ? "" : "s"}, which ${one ? "is" : "are"} not loaded. Call ${joinWords(modes.map((mode) => LOAD_TOOL_NAMES[mode]), "or")} first; ${one ? "its" : "their"} instructions say when and how to use this tool.`;
}

/**
 * THE FIXED REGISTRY: one tool per name across every mode's registry (the
 * base's first, then each mode's in AUTO_MODES order), so the declared list
 * never changes when a mode loads. A call runs the loaded mode's own
 * implementation, read off the gate when the call is prepared and again
 * when it runs; a tool the loaded mode lacks answers with modeLockedText.
 * A general tool (the base has it) is always available and keeps its
 * description; a mode's own tool says which load it needs. Same-named
 * tools must declare the same description and parameters in every mode
 * (the first is declared).
 */
export function fixedAutoTools(registries: ReadonlyMap<AutoMode | null, readonly AgentTool<any>[]>, gate: AutoModeGate): AgentTool<any>[] {
	const owners = new Map<string, Map<AutoMode | null, AgentTool<any>>>();
	for (const mode of AUTO_REGISTRY_MODES) for (const tool of registries.get(mode) ?? []) {
		const byMode = owners.get(tool.name) ?? new Map<AutoMode | null, AgentTool<any>>();
		owners.set(tool.name, byMode);
		if (!byMode.has(mode)) byMode.set(mode, tool);
	}
	return [...owners].map(([name, byMode]) => {
		const declared = byMode.values().next().value!;
		const general = byMode.has(null);
		const modes = AUTO_MODES.filter((mode) => byMode.has(mode));
		const loaded = (): AgentTool<any> => {
			const own = byMode.get(gate.mode) ?? (general ? byMode.get(null) : undefined);
			if (!own) throw new Error(modeLockedText(name, modes));
			return own;
		};
		return {
			...declared,
			description: general ? declared.description : `${modeOnlyPrefix(modes)}${declared.description}`,
			prepareArguments: (args: unknown) => {
				const own = loaded();
				return own.prepareArguments ? own.prepareArguments(args) : args;
			},
			execute: async (toolCallId, input, signal, onUpdate) => loaded().execute(toolCallId, input, signal, onUpdate),
		};
	});
}
