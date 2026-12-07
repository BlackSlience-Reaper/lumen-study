import type { AgentTool } from "@earendil-works/pi-agent-core";
import { invalidInputResult, questionResult } from "../tool-execute.ts";
import { parseOptionsIfString, PROFILE_STEP_TOOL, profileStepInputSchema, profileStepProblems } from "../../core/question-core.ts";

/**
 * ask_profile_step (owner 2026-12-06): the verify-flow intake agent's only
 * question tool. Client-answered like ask_user_question — execute checks the
 * cross-field rules, then returns the "question posed" placeholder that ends
 * the turn; the /verify page shows the call as one screen and sends the
 * learner's answer back as the tool result. Sequential, so parallel calls
 * stay in call order (the page shows them one after another).
 */
export const askProfileStepTool: AgentTool<typeof profileStepInputSchema> = {
	name: PROFILE_STEP_TOOL,
	label: PROFILE_STEP_TOOL,
	description:
		"Show the learner one screen of the verification flow and wait for the answer. NOT graded. " +
		"Each call is one screen: a heading, an optional subtitle, and one control chosen by `widget`. " +
		"Several calls in one message are shown one after another and answered together.",
	parameters: profileStepInputSchema,
	prepareArguments: (args: unknown) => {
		if (args && typeof args === "object" && !Array.isArray(args)) {
			const o = args as { options?: unknown };
			if (typeof o.options === "string") {
				const parsed = parseOptionsIfString(o.options);
				if (parsed !== o.options) return { ...o, options: parsed } as never;
			}
		}
		return args as never;
	},
	executionMode: "sequential",
	execute: async (_toolCallId, input) => {
		const problems = profileStepProblems(input);
		if (problems.length > 0) return invalidInputResult(PROFILE_STEP_TOOL, problems);
		return questionResult();
	},
};
