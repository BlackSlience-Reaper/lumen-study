/**
 * THE AUTO TOOLS (kind "auto" sessions, core/auto-mode.ts): the auto
 * agent's registry is the general set (the ask agent's tools: the
 * learner's files, the job tools, the map readers, memory, the tutor tools
 * and ask_user_question) plus four load tools — and, once a mode is
 * loaded, that mode's own registry over the top. One mode at a time: the
 * agent's tools are rebuilt off the turn's mode gate, so a load swaps the
 * previous mode's tools out from the next step on (teacher-agent.ts).
 *
 * A load's RESULT is the mode's instructions (the skill idiom): the
 * system prompt stays the auto base for the whole session, so the prompt
 * cache holds across loads, and the loaded text lives in the transcript.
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
		description: `${LOAD_DESCRIPTION[mode]} Returns the mode's instructions and gives you its tools from your next step on; any other loaded mode is unloaded. Takes no arguments.`,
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
				: `The ${mode} mode is now loaded${previous ? ` (the ${previous} mode is unloaded and its tools are gone)` : ""}. The instructions below govern this session from here until another mode is loaded; the auto base still applies wherever they are silent.`;
			return { text: `${header}\n\n---\n\n${instructionsFor(mode)}`, details };
		}),
	};
}

/** The four load tools, in AUTO_MODES order. */
export function loadModeTools(gate: AutoModeGate, instructionsFor: (mode: AutoMode) => string, instructionsVisible: InstructionsVisible): Record<string, AgentTool<any>> {
	return healToolRecord(Object.fromEntries(AUTO_MODES.map((mode) => [LOAD_TOOL_NAMES[mode], loadModeTool(mode, gate, instructionsFor, instructionsVisible)])));
}

/** The builtin registry for one mode (null = the auto base): the general
 *  set, the mode's own registry over it, then the load tools. Rebuilt per
 *  mode switch; the per-turn gates (practice, mode) are shared across
 *  rebuilds so a switch back keeps the turn's truth. */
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
