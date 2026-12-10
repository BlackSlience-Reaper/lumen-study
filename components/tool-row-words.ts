/**
 * How a quiet tool call reads in the teacher's fold group (owner,
 * 2026-12-05: "like Claude"): a verb, then what it acted on — "Read
 * notes.md", "Searched ripple" — present tense while it runs. The tool
 * row (artifacts/tool-call-card.tsx) says it this way; the group summary
 * (tool-run-groups.ts runVerb) uses the verb alone.
 */

import { batchCalls } from "@/src/core";

export interface ToolRowWords {
	verb: string;
	/** What the call acted on, shown as given; empty when it names nothing. */
	target: string;
}

const str = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/** [past, present] verbs per tool. */
const VERBS: Readonly<Record<string, readonly [string, string]>> = {
	read: ["Read", "Reading"],
	ls: ["Listed", "Listing"],
	find: ["Searched files", "Searching files"],
	grep: ["Searched", "Searching"],
	memory_read: ["Read memory", "Reading memory"],
	list_sessions: ["Listed sessions", "Listing sessions"],
	list_propositions: ["Checked session", "Checking session"],
	show_image: ["Showed image", "Showing image"],
	list_chats: ["Listed sessions", "Listing sessions"],
	read_chat: ["Read session", "Reading session"],
	web_search: ["Searched the web", "Searching the web"],
	web_fetch: ["Fetched", "Fetching"],
	calculate: ["Calculated", "Calculating"],
	set_session_title: ["Renamed session", "Renaming session"],
	plan_cancel: ["Cancelled plan", "Cancelling plan"],
	batch: ["Ran", "Running"],
	// Auto sessions' mode tools (core/auto-mode.ts): "Loading tool teach".
	load_probe: ["Loaded tool", "Loading tool"],
	load_teach: ["Loaded tool", "Loading tool"],
	load_practice: ["Loaded tool", "Loading tool"],
	load_ask: ["Loaded tool", "Loading tool"],
	// Subject and learner-type skills (core/skills.ts): "Loading skill math, learner-child".
	load_skill: ["Loaded skill", "Loading skill"],
};

/** Whether the tool has row words of its own (else it is "Used <tool>"). */
export function hasToolRowWords(tool: string): boolean {
	return Object.hasOwn(VERBS, tool);
}

/** The verb and target for one call. `running`: present tense. */
export function toolRowWords(tool: string, input: unknown, running: boolean): ToolRowWords {
	const inp = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
	const verbs = VERBS[tool] ?? [`Used ${tool}`, `Using ${tool}`];
	const verb = verbs[running ? 1 : 0];
	switch (tool) {
		case "read": case "ls": case "show_image": return { verb, target: str(inp.path) || "~" };
		case "find": case "grep": return { verb, target: str(inp.pattern) };
		case "memory_read": return { verb, target: str(inp.topic) || "index" };
		case "list_propositions": return { verb, target: str(inp.session) };
		case "read_chat": return { verb, target: str(inp.id) };
		case "web_search": return { verb, target: str(inp.query) };
		case "web_fetch": return { verb, target: str(inp.url) };
		case "calculate": return { verb, target: Array.isArray(inp.expressions) ? str(inp.expressions[0]) + (inp.expressions.length > 1 ? ` (+${inp.expressions.length - 1})` : "") : "" };
		case "set_session_title": return { verb, target: str(inp.title) };
		case "batch": { const n = batchCalls(inp).length; return { verb, target: n === 1 ? "1 lookup" : n > 1 ? `${n} lookups` : "lookups" }; }
		case "load_probe": case "load_teach": case "load_practice": case "load_ask": return { verb, target: tool.slice("load_".length) };
		case "load_skill": return { verb, target: Array.isArray(inp.names) ? inp.names.map(str).filter(Boolean).join(", ") : "" };
		default: return { verb, target: "" };
	}
}
