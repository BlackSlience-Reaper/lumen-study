/** The batch tool: several read-only lookups in one call
 *  (src/agent/tools/batch.ts) and its transcript row. */

import React from "react";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Type } from "typebox";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import { batchTool, withBatchTool, BATCHABLE_TOOLS } from "../src/agent/tools/batch.ts";
import { serverExecute } from "../src/agent/tool-execute.ts";
import { calculateTool } from "../src/agent/tools/calculate.ts";
import { createWebTools } from "../src/agent/tools/web.ts";
import { teachingAssistantTools } from "../src/agent/subagents/teaching-assistant.ts";
import { askTools } from "../src/agent/tools/ask.ts";
import { CONVERSATION_TOOL_NAMES } from "../src/agent/teacher-agent.ts";
import { toolRowWords } from "../components/tool-row-words.ts";
import { BatchCallCard } from "../components/artifacts/batch-call-card.tsx";

(globalThis as Record<string, unknown>).React = React;

const echoInput = Type.Object({ path: Type.String({ minLength: 1 }) });
function lookup(name: string, run: (path: string) => unknown): AgentTool<any> {
	return {
		name, label: name, description: name, parameters: echoInput,
		execute: serverExecute(name, echoInput, async ({ path }) => run(path)),
	};
}
const text = (result: { content: Array<{ type: string; text?: string }> }) => result.content.filter((c) => c.type === "text").map((c) => c.text);

describe("batch", () => {
	it("runs each lookup through its own tool and answers in call order", async () => {
		const batch = batchTool([lookup("read", (p) => `contents of ${p}`), lookup("ls", (p) => `entries of ${p}`)]);
		const out = await batch.execute("c1", { calls: [{ tool: "ls", input: { path: "a" } }, { tool: "read", input: { path: "b" } }] });
		assert.deepEqual(text(out), ["[1] ls\nentries of a", "[2] read\ncontents of b"]);
		assert.deepEqual(out.details, { results: [
			{ tool: "ls", input: { path: "a" }, ok: true, output: "entries of a" },
			{ tool: "read", input: { path: "b" }, ok: true, output: "contents of b" },
		] });
		assert.notEqual(out.isError, true);
	});

	it("the lookups run at the same time", async () => {
		let release!: () => void;
		const gate = new Promise<void>((resolve) => { release = resolve; });
		const started: string[] = [];
		const slow = lookup("read", async (p) => { started.push(p); if (started.length === 2) release(); await gate; return p; });
		const out = await batchTool([slow, lookup("ls", () => "")]).execute("c1", { calls: [{ tool: "read", input: { path: "a" } }, { tool: "read", input: { path: "b" } }] });
		assert.deepEqual(started, ["a", "b"]);
		assert.notEqual(out.isError, true);
	});

	it("a failing lookup fails alone: invalid arguments, a throw, an unbatchable tool", async () => {
		const batch = batchTool([lookup("read", () => { throw new Error("no such file"); }), lookup("ls", () => "ok")]);
		const out = await batch.execute("c1", { calls: [
			{ tool: "read", input: { path: "a" } },
			{ tool: "ls", input: {} },
			{ tool: "memory_commit", input: {} },
			{ tool: "ls", input: { path: "b" } },
		] });
		const results = (out.details as { results: Array<{ ok: boolean; errorText?: string }> }).results;
		assert.deepEqual(results.map((r) => r.ok), [false, false, false, true]);
		assert.equal(results[0]!.errorText, "no such file");
		assert.match(results[1]!.errorText!, /path/);
		assert.equal(results[2]!.errorText, '"memory_commit" cannot run in a batch. Batchable tools: read, ls.');
		assert.equal(text(out)[0], "[1] read (failed)\nno such file");
		assert.notEqual(out.isError, true, "one lookup succeeded");
	});

	it("the call fails only when every lookup did", async () => {
		const batch = batchTool([lookup("read", () => { throw new Error("boom"); }), lookup("ls", () => "")]);
		const out = await batch.execute("c1", { calls: [{ tool: "read", input: { path: "a" } }, { tool: "read", input: { path: "b" } }] });
		assert.equal(out.isError, true);
	});

	it("an image a lookup returns reaches the model after that lookup's text", async () => {
		const batch = batchTool([lookup("read", () => ({ text: "Read image file [image/png]", images: [{ data: "QUJD", mimeType: "image/png" }] })), lookup("ls", () => "x")]);
		const out = await batch.execute("c1", { calls: [{ tool: "read", input: { path: "a.png" } }, { tool: "ls", input: { path: "." } }] });
		assert.deepEqual(out.content.map((c) => c.type), ["text", "image", "text"]);
		assert.deepEqual((out.details as { results: Array<{ output: unknown }> }).results[0]!.output, { text: "Read image file [image/png]", images: [null] });
	});

	it("the schema caps a call at ten lookups and names the batchable tools", () => {
		const batch = batchTool([lookup("read", () => ""), lookup("grep", () => "")]);
		assert.equal((batch.parameters as unknown as { properties: { calls: { maxItems: number } } }).properties.calls.maxItems, 10);
		assert.match(batch.description, /`tool` is one of: read, grep;/);
	});
});

describe("where batch is registered", () => {
	it("joins a list with two or more lookups, built over exactly those", () => {
		const web = Object.values(createWebTools(() => null));
		const tools = withBatchTool([...web, calculateTool]);
		const batch = tools.find((tool) => tool.name === "batch");
		assert.ok(batch);
		assert.match(batch.description, /one of: web_search, web_fetch;/);
		assert.equal(withBatchTool([calculateTool, web[0]!]).some((tool) => tool.name === "batch"), false, "one lookup is not a batch");
		assert.equal(withBatchTool(tools).filter((tool) => tool.name === "batch").length, 1);
	});

	it("never carries a question, a dispatch, a write or an interface tool", () => {
		for (const name of ["quiz", "probe", "explain", "recall", "ask_user_question", "ask_profile_step", "research", "demo", "visual", "pdf",
			"memory_commit", "todo", "plan_init", "plan_cancel", "start_session", "set_session_title", "show_image", "send_to_user", "probe_done",
			"problem", "conclude", "offer_practice", "calculate", "batch"]) {
			assert.equal(BATCHABLE_TOOLS.has(name), false, name);
		}
	});

	it("the teaching assistant has it; a session registry gets it at agent construction, and the name is reserved", () => {
		assert.match(teachingAssistantTools().batch!.description, /one of: read, ls, find, grep, pdf_info, pdf_extract, pdf_search;/);
		assert.equal("batch" in askTools({ chatId: "c" }), false);
		assert.ok((CONVERSATION_TOOL_NAMES as readonly string[]).includes("batch"));
	});
});

describe("the batch row", () => {
	const card = (part: Record<string, unknown>) => renderToStaticMarkup(<BatchCallCard part={{ toolCallId: "t", type: "tool-batch", ...part } as never} />);
	const input = { calls: [{ tool: "read", input: { path: "notes.md" } }, { tool: "web_search", input: { query: "ripple tank" } }] };

	it("counts its lookups", () => {
		assert.deepEqual(toolRowWords("batch", input, false), { verb: "Ran", target: "2 lookups" });
		assert.deepEqual(toolRowWords("batch", { calls: [input.calls[0]] }, true), { verb: "Running", target: "1 lookup" });
		assert.deepEqual(toolRowWords("batch", {}, true), { verb: "Running", target: "lookups" });
	});

	it("opens to one ordinary tool row per lookup, with that lookup's result", () => {
		const html = card({ state: "output-available", input, output: { results: [
			{ tool: "read", input: { path: "notes.md" }, ok: true, output: "hello" },
			{ tool: "web_search", input: { query: "ripple tank" }, ok: false, errorText: "rate limited" },
		] } });
		assert.match(html, /data-testid="tool-call-verb"[^>]*>Ran</);
		assert.match(html, /data-testid="tool-call-target"[^>]*>2 lookups</);
		assert.equal(html.match(/data-testid="tool-call-card"/g)?.length, 2);
		assert.match(html, /data-tool="read"[\s\S]*>Read<[\s\S]*notes\.md[\s\S]*hello/);
		assert.match(html, /data-tool="web_search"[\s\S]*text-error[\s\S]*rate limited/);
	});

	it("while it runs, the rows come from the input", () => {
		const html = card({ state: "input-available", input });
		assert.match(html, />Running</);
		assert.match(html, />Reading</);
		assert.match(html, />Searching the web</);
	});
});
