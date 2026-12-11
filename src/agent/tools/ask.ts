import type { AgentTool } from "@earendil-works/pi-agent-core";
import { filterEnabledTools, type EnabledTools } from "../../core/pending.ts";
import { askUserQuestionTool, questionAttachmentContext } from "../tools.ts";
import { withQuestionAttachments, type QuestionAttachmentContext } from "./question-attachments.ts";
import { readTool } from "./read.ts";
import { lsTool } from "./ls.ts";
import { findTool } from "./find.ts";
import { grepTool } from "./grep.ts";
import { jobTools, type JobToolContext } from "./jobs.ts";
import { proberGraphTools, type GraphToolContext } from "./graph.ts";
import { healToolRecord } from "./heal.ts";
import { memoryReadTool, type MemoryToolContext } from "./memory.ts";
import { tutorTools, type TutorToolContext } from "./tutor.ts";
import { pauseTool } from "./pause.ts";

/**
 * THE ASK TOOLS (ask sessions): the ask agent's whole registry. It reads
 * what the learner sent (the read-only file set; PDFs through the pdf job),
 * checks facts (research), draws when a picture helps (visual, demo), reads
 * the map and memory to pitch the answer, and asks back with
 * ask_user_question when the question cannot be answered as posed. No
 * quizzing, plan or practice tools: an ask session answers, it does not
 * teach a lesson. The job tools follow the same settings toggles as the
 * teacher's.
 */
export interface AskToolContext {
	chatId: string;
	/** The job tools (research, demo, visual, pdf). Absent (tests) = absent from the registry. */
	jobs?: JobToolContext;
	/** The map readers, when the graph-tools gate is open. */
	graph?: GraphToolContext;
	/** The learner-memory reader: present when memory is on and the session
	 *  was born with a snapshot. */
	memory?: MemoryToolContext;
	/** The shared tutor tools (tools/tutor.ts). Absent (tests) = not registered. */
	tutor?: TutorToolContext;
	/** Question attachments (snapshots onto this session). Absent (tests) = unresolved. */
	attachments?: Pick<QuestionAttachmentContext, "chatId" | "chatStore" | "jobStore" | "cropFigure">;
}

export function askTools(ctx: AskToolContext, enabled?: EnabledTools): Record<string, AgentTool<any>> {
	return healToolRecord(filterEnabledTools({
		ask_user_question: ctx.attachments ? withQuestionAttachments(askUserQuestionTool, questionAttachmentContext(ctx.attachments)) : askUserQuestionTool,
		read: readTool,
		ls: lsTool,
		find: findTool,
		grep: grepTool,
		...(ctx.jobs ? jobTools(ctx.jobs) : {}),
		...(ctx.graph ? proberGraphTools(ctx.graph) : {}),
		...(ctx.memory ? { memory_read: memoryReadTool(ctx.memory) } : {}),
		...(ctx.tutor ? tutorTools(ctx.tutor) : {}),
		// An explanation in parts ends its turn after each part (core/segments.ts).
		// Auto sessions take it in every mode through this base.
		pause: pauseTool,
	}, enabled));
}
