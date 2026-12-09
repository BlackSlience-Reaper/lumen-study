import { Type } from "typebox";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import { invalidInputResult, serverExecute, toToolResult } from "../tool-execute.ts";
import { commitMemoryOps, type MemoryToolContext } from "./memory.ts";
import { createWebTools } from "./web.ts";
import { calculateTool } from "./calculate.ts";
import { startSessionInputSchema, type StartSessionDetails } from "../../core/start-session-offer.ts";
import { todoInputProblems, todoInputSchema } from "../../core/todo.ts";
import type { MemoryCommitDetails, MemoryLimits } from "../../core/memory.ts";
import { projectIdOf } from "../../core/contracts/projects.ts";
import { sessionMarkdown } from "../../core/session-markdown.ts";
import type { ChatStore } from "../../core/ports.ts";
import type { SearchProvider } from "../../core/search.ts";
import { loadSkillTool } from "./skills.ts";

/**
 * THE TUTOR TOOLS: what the prober, the teacher and the practice agent share
 * beyond their own lesson tools — start a new session (an offer card), add to
 * the learner's memory, list and read the project's sessions, search and
 * fetch the web, calculate, rename the session, keep the session's todo
 * list, and load subject and learner-type skills. Always on: no settings toggle; memory_commit only exists where
 * memory_read does (memory on, a session born with a snapshot).
 */
export interface TutorToolContext {
	chatId: string;
	chatStore: Pick<ChatStore, "getChat" | "listChats" | "setGeneratedTitle">;
	/** The live search engine, or null (web_search then says it is unavailable). */
	search: () => SearchProvider | null;
	/** Present = memory_commit is registered (add-only, actor "tutor"). */
	memory?: MemoryToolContext & { limits: () => MemoryLimits };
}

const READ_CHAT_PAGE_CHARS = 30_000;

// ─── start_session ───────────────────────────────────────────────────────────

function startSessionTool(): AgentTool<typeof startSessionInputSchema> {
	return {
		name: "start_session",
		label: "start_session",
		description:
			"Show the learner a card offering a NEW teaching session, with a Start session button. " +
			"Clicking it creates the session in this session's project, sends your `message` as its first message, and opens it; " +
			"otherwise nothing happens and this session continues. The new session starts with no memory of this conversation " +
			"beyond what `message` says (it can read this session with read_chat if you give it this session's id). " +
			"`topic`: a few words for the card. `materials`: file paths the new session should work from. " +
			"`message`: the opening message, written as the learner's request.",
		parameters: startSessionInputSchema,
		execute: async (_toolCallId, input) => {
			const materials = [...new Set((input.materials ?? []).map((m) => m.trim()))];
			const problems: string[] = [];
			if (materials.some((m) => m.length === 0)) problems.push("materials must be non-empty file paths.");
			if (input.topic.trim().length === 0) problems.push("topic must not be empty.");
			if (input.message.trim().length === 0) problems.push("message must not be empty.");
			if (problems.length > 0) return invalidInputResult("start_session", problems);
			const details: StartSessionDetails = { ok: true, topic: input.topic.trim(), materials, message: input.message.trim() };
			return toToolResult({
				text: "A new-session card was shown to the learner with a Start session button. Your turn continues; nothing happens unless the learner clicks it.",
				details,
			});
		},
	};
}

// ─── memory_commit (add-only) ────────────────────────────────────────────────

const tutorMemoryOpSchema = Type.Object({
	op: Type.Union([Type.Literal("create_topic"), Type.Literal("add_entry")], {
		description: "create_topic (name, description) · add_entry (topic, text)",
	}),
	topic: Type.Optional(Type.String({ description: "For add_entry: a topic's exact name or id from memory_read, or one created earlier in this call. \"profile\" is the Profile." })),
	name: Type.Optional(Type.String({ description: "For create_topic: short, title case." })),
	description: Type.Optional(Type.String({ description: "For create_topic: one line that tells a tutor whether to open it." })),
	text: Type.Optional(Type.String({ description: "For add_entry: one fact, one or two sentences." })),
});
const tutorMemoryInput = Type.Object({
	operations: Type.Array(tutorMemoryOpSchema, {
		minItems: 1,
		description: "Applied in order. A later operation can use a topic created by an earlier one, by name.",
	}),
});

function tutorMemoryCommitTool(ctx: TutorToolContext, memory: NonNullable<TutorToolContext["memory"]>): AgentTool<typeof tutorMemoryInput> {
	const writer = { ...memory, actor: "tutor" as const, chatId: ctx.chatId };
	return {
		name: "memory_commit",
		label: "memory_commit",
		description:
			"Add to the learner's memory — the notes every later session starts from. Only two operations: " +
			"add_entry (a new entry in an existing topic, or in one created earlier in the same call) and create_topic. " +
			"Existing entries and topics cannot be changed or deleted here. " +
			"Each operation is applied or rejected on its own, and the result says which and why; memory has size limits per entry, per topic and overall.",
		parameters: tutorMemoryInput,
		executionMode: "sequential",
		execute: serverExecute("memory_commit", tutorMemoryInput, async ({ operations }) => {
			const { text, results } = commitMemoryOps(writer, operations);
			return { text, details: { ok: true, results } satisfies MemoryCommitDetails };
		}),
	};
}

// ─── list_chats / read_chat ──────────────────────────────────────────────────

const listChatsInput = Type.Object({});
const readChatInput = Type.Object({
	id: Type.String({ minLength: 1, description: "The session id exactly as list_chats reported it." }),
	offset: Type.Optional(Type.Integer({ minimum: 0, description: "Character offset to continue from (the previous page's `next offset`). Default 0." })),
});

function chatHistoryTools(ctx: TutorToolContext): Record<string, AgentTool<any>> {
	const currentProject = () => projectIdOf(ctx.chatStore.getChat(ctx.chatId) ?? undefined);
	return {
		list_chats: {
			name: "list_chats",
			label: "list_chats",
			description:
				"List every session in this session's project, most recent activity first. " +
				"Each line: title, kind (teach/practice/ask/intake), message count, created and last-active dates, and the id to pass to read_chat. " +
				"This session is marked (this session).",
			parameters: listChatsInput,
			execute: serverExecute("list_chats", listChatsInput, async (): Promise<string> => {
				const project = currentProject();
				const chats = ctx.chatStore.listChats().filter((chat) => chat.projectId === project);
				if (chats.length === 0) return "No sessions in this project.";
				const lines = chats.map((chat, i) =>
					`${i + 1}. ${chat.title || "(untitled)"} (${chat.kind}, ${chat.messageCount} message${chat.messageCount === 1 ? "" : "s"}, ` +
					`created ${chat.createdAt}, last active ${chat.updatedAt})${chat.id === ctx.chatId ? " (this session)" : ""} — id: ${chat.id}`,
				);
				return `${chats.length} session(s) in this project, most recent first:\n${lines.join("\n")}`;
			}),
		},
		read_chat: {
			name: "read_chat",
			label: "read_chat",
			description:
				"Read one session of this project as text: the learner's and the tutor's messages, questions with the learner's answers, problems and their outcomes, in order. " +
				`Long sessions come in pages of ${READ_CHAT_PAGE_CHARS} characters; the page ends with the offset to pass for the next one.`,
			parameters: readChatInput,
			execute: serverExecute("read_chat", readChatInput, async ({ id, offset }): Promise<string> => {
				const record = ctx.chatStore.getChat(id);
				if (!record || projectIdOf(record) !== currentProject()) {
					return `No session with id "${id}" in this project. Call list_chats for the current ids.`;
				}
				// Tool results the export only acknowledges ("*read result
				// delivered*") carry nothing to read; dropping them keeps pages for content.
				const text = sessionMarkdown(record.messages, { title: record.title, anchors: false })
					.replace(/\n*### Tool\n\n\*[\w-]+ result delivered\*/g, "");
				const start = Math.min(offset ?? 0, text.length);
				const end = Math.min(start + READ_CHAT_PAGE_CHARS, text.length);
				const page = text.slice(start, end);
				const footer = end < text.length
					? `\n\n[characters ${start}–${end} of ${text.length}; next offset: ${end}]`
					: start > 0 ? `\n\n[characters ${start}–${end} of ${text.length}; end of session]` : "";
				return page.length > 0 ? page + footer : `[offset ${start} is past the end of this session (${text.length} characters)]`;
			}),
		},
	};
}

// ─── set_session_title ───────────────────────────────────────────────────────

const setTitleInput = Type.Object({
	title: Type.String({ minLength: 1, maxLength: 120, description: "The new title: a few words naming what the session is about." }),
});

function setSessionTitleTool(ctx: TutorToolContext): AgentTool<typeof setTitleInput> {
	return {
		name: "set_session_title",
		label: "set_session_title",
		description: "Rename this session (the title in the sidebar and the header). It replaces the current title, including one the learner set.",
		parameters: setTitleInput,
		execute: serverExecute("set_session_title", setTitleInput, async ({ title }): Promise<string> => {
			const clean = title.replace(/\s+/g, " ").trim();
			if (clean.length === 0) return "set_session_title failed: the title is empty.";
			const record = ctx.chatStore.getChat(ctx.chatId);
			if (!record) return "set_session_title failed: this session no longer exists.";
			const outcome = ctx.chatStore.setGeneratedTitle(ctx.chatId, clean, { title: record.title, titleSource: record.titleSource });
			return outcome.status === "written" ? `Session renamed to "${clean}".` : "set_session_title failed: the title changed at the same moment; try again.";
		}),
	};
}

// ─── todo ────────────────────────────────────────────────────────────────────

export const todoTool: AgentTool<typeof todoInputSchema> = {
	name: "todo",
	label: "todo",
	description:
		"The session's working list, shown to the learner above the message box. " +
		"Every call passes the WHOLE list (each item: content + status pending/in_progress/completed) and replaces the previous one; " +
		"at most one item is in_progress. The panel folds away once every item is completed.",
	parameters: todoInputSchema,
	execute: async (_toolCallId, input) => {
		const problems = todoInputProblems(input);
		if (problems.length > 0) return invalidInputResult("todo", problems);
		const done = input.items.filter((item) => item.status === "completed").length;
		return toToolResult(`List updated: ${done} of ${input.items.length} completed.`);
	},
};

// ─── the registry ────────────────────────────────────────────────────────────

export function tutorTools(ctx: TutorToolContext): Record<string, AgentTool<any>> {
	return {
		start_session: startSessionTool(),
		...(ctx.memory ? { memory_commit: tutorMemoryCommitTool(ctx, ctx.memory) } : {}),
		...chatHistoryTools(ctx),
		...createWebTools(ctx.search, {
			unavailableAdvice: "Tell the learner if it matters; the research tool may still find sources.",
			pdfPointer: "web_fetch: this URL is a PDF document — dispatch the research tool with this URL to have it read.",
		}),
		calculate: calculateTool,
		set_session_title: setSessionTitleTool(ctx),
		todo: todoTool,
		load_skill: loadSkillTool(ctx),
	};
}
