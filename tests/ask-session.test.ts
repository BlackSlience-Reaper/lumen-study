/**
 * The ASK session kind (direct questions): its registry, its composed
 * prompt, and the places a session kind is threaded through (creation,
 * the draft's mode menu, the chains inventory).
 * Runs under an isolated LH_DATA_DIR.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, describe, it } from "node:test";

const TMP_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "lh-ask-"));
process.env.LH_DATA_DIR = TMP_DATA;
process.env.LH_AUTH_FILE = path.join(TMP_DATA, "auth.json");
fs.writeFileSync(process.env.LH_AUTH_FILE, "{}\n");

const { createFauxCore, fauxAssistantMessage, fauxText, fauxToolCall } = await import("@earendil-works/pi-ai");
import type { PiEngine } from "../src/agent/models.ts";
const { POST } = await import("../app/api/chats/route.ts");
const { chatStore } = await import("../src/store/chats.ts");
const { jobStore } = await import("../src/store/jobs.ts");
const { askTools } = await import("../src/agent/tools/ask.ts");
const { sendToUserApplies } = await import("../src/agent/tools/send-to-user.ts");
const { composeInstructions, createAskAgent } = await import("../src/agent/teacher-agent.ts");
const { allSegmentPaths, listSourceSegments, PROMPT_AGENTS } = await import("../src/agent/prompt-segments.ts");
const { isValidSegmentPath } = await import("../src/core/prompt-segments.ts");
const { chainSourceDirectory, emptySourceOrganization } = await import("../src/core/source-organization.ts");
const { sessionTitlePrompt } = await import("../src/agent/subagents/session-title.ts");
const { SESSION_MODES, SESSION_MODE_LABEL, SESSION_MODE_PLACEHOLDER, sessionModeOf } = await import("../components/session-modes.ts");
const { draftGreeting, startDraftSession } = await import("../components/new-session.tsx");

after(() => fs.rmSync(TMP_DATA, { recursive: true, force: true }));

describe("the ask registry", () => {
	it("bare: the question tool and the learner-filesystem set — no quizzing, plan or practice tools", () => {
		assert.deepEqual(Object.keys(askTools({ chatId: "chat_x" })).sort(), ["ask_user_question", "find", "grep", "ls", "pause", "read"]);
	});

	it("the job tools and the map readers compose in when their roots are passed", () => {
		const id = chatStore.createChat("registry", "ask").id;
		const jobs = { chatId: id, jobStore, spawn: () => {}, searchAvailable: () => true };
		const graph = { chatStore: null as never, graphStore: null as never };
		assert.deepEqual(
			Object.keys(askTools({ chatId: id, jobs, graph })).sort(),
			["ask_user_question", "demo", "find", "grep", "list_propositions", "list_sessions", "ls", "pause", "pdf", "read", "research", "visual"],
		);
	});

	it("the job tools follow the settings toggles, like the teacher's", () => {
		const id = chatStore.createChat("registry", "ask").id;
		const jobs = { chatId: id, jobStore, spawn: () => {}, searchAvailable: () => true };
		const names = Object.keys(askTools({ chatId: id, jobs }, { demo: false, visual: false }));
		assert.ok(!names.includes("demo") && !names.includes("visual"));
		assert.ok(names.includes("research") && names.includes("pdf") && names.includes("ask_user_question"));
	});
});

describe("the ask prompt", () => {
	it("composes its own base and a curated shared appendix — no teaching base, no todo", () => {
		assert.deepEqual(listSourceSegments("ask").map((s) => s.path), [
			"ask/00-base.md",
			"shared/10-voice.md",
			"shared/15-accuracy.md",
			"shared/30-learner-files.md",
			"shared/35-side-conversations.md",
			"shared/40-formatting.md",
			"shared/42-segments.md",
			"shared/45-tools.md",
			"shared/47-skills.md",
		]);
		const prompt = composeInstructions("ask");
		assert.ok(prompt.startsWith("# The agent"));
		assert.ok(prompt.includes("running an ask session"));
		assert.ok(prompt.includes("`ask_user_question`"));
	});

	it("its segments are valid override paths and listed for the routes", () => {
		assert.ok((PROMPT_AGENTS as readonly string[]).includes("ask"));
		assert.equal(isValidSegmentPath("ask/00-base.md"), true);
		assert.ok(allSegmentPaths().includes("ask/00-base.md"));
	});

	it("Claude models get the output tool", () => {
		assert.equal(sendToUserApplies("ask", { provider: "anthropic", id: "claude-x" }, false), true);
		assert.equal(sendToUserApplies("ask", { provider: "openai", id: "gpt-x" }, false), false);
	});

	it("the title model is told what kind of session it names", () => {
		assert.ok(sessionTitlePrompt("ask", "…").startsWith("Session kind: question-answering session"));
	});
});

describe("the ask agent", () => {
	function scripted(steps: Parameters<ReturnType<typeof createFauxCore>["setResponses"]>[0]) {
		const faux = createFauxCore({});
		faux.setResponses(steps);
		const systems: { content: string; tools: string[] }[] = [];
		const engine: PiEngine = {
			model: faux.getModel(),
			streamFn: (model, context, options) => {
				const system = context.messages[0] as unknown as { content: string; toolsAdded?: { name: string }[] };
				systems.push({ content: system.content, tools: (system.toolsAdded ?? []).map((tool) => tool.name) });
				return faux.streamSimple(model, context, options);
			},
		};
		return { engine, systems };
	}

	it("runs on the ask prompt with the ask registry from turn 1 and answers in prose", async () => {
		const id = chatStore.createChat("ask", "ask").id;
		const { engine, systems } = scripted([fauxAssistantMessage([fauxText("Because the stage inverts.")])]);
		const agent = createAskAgent({ chatId: id }, { engine, chatId: id });
		await agent.prompt("Why is the gain negative?");
		assert.equal(systems.length, 1);
		assert.equal(systems[0]!.content, composeInstructions("ask"));
		assert.deepEqual([...systems[0]!.tools].sort(), ["ask_user_question", "batch", "find", "grep", "ls", "pause", "read"]);
		assert.equal(agent.state.messages.at(-1)!.role, "assistant");
	});

	it("a question back to the learner ends the turn", async () => {
		const id = chatStore.createChat("ask", "ask").id;
		const { engine, systems } = scripted([
			fauxAssistantMessage([fauxToolCall("ask_user_question", { question: "Which circuit do you mean?", options: [{ label: "Common emitter" }, { label: "Common collector" }] }, { id: "q-1" })], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxText("This reply must not be requested.")]),
		]);
		await createAskAgent({ chatId: id }, { engine, chatId: id }).prompt("Why is the gain negative?");
		assert.equal(systems.length, 1, "the run stops at the open question");
	});

	it("is the ask plugin target: its turn asks for ask contributions and composes their instructions", async () => {
		const id = chatStore.createChat("ask", "ask").id;
		const { engine, systems } = scripted([fauxAssistantMessage([fauxText("Hello.")])]);
		const asked: string[] = [];
		await createAskAgent({ chatId: id }, {
			engine, chatId: id,
			pluginContributions: (context) => { asked.push(context.agent); return { instructions: ["plugin text"], tools: [] }; },
		}).prompt("Hi.");
		assert.deepEqual(asked, ["ask"]);
		assert.ok(systems[0]!.content.endsWith("plugin text"), "the plugin's instructions close the system prompt");
	});
});

describe("the ask kind", () => {
	it("createChat stamps the marker on record + list", () => {
		const record = chatStore.createChat("Why is the gain negative?", "ask");
		assert.equal(chatStore.getChat(record.id)!.kind, "ask");
		assert.equal(chatStore.listChats().find((c) => c.id === record.id)!.kind, "ask");
	});

	it("POST /api/chats accepts it", async () => {
		const res = await POST(new Request("http://localhost/api/chats", { method: "POST", body: JSON.stringify({ title: "Why?", kind: "ask" }) }));
		assert.equal(chatStore.getChat(((await res.json()) as { id: string }).id)!.kind, "ask");
	});

	it("chains browsing hides ask sessions: they are never extracted", () => {
		const sources = (["teach", "ask"] as const).map((chatKind) => ({ id: chatKind, kind: "chat" as const, chatKind, label: chatKind, createdAt: null }));
		const visible = chainSourceDirectory({ organization: emptySourceOrganization(), sources });
		assert.deepEqual(visible.sources.map((s) => s.id), ["teach"]);
	});
});

describe("the ask mode in the composers", () => {
	it("is a session mode with its own label, placeholder and greeting", () => {
		assert.ok((SESSION_MODES as readonly string[]).includes("ask"));
		assert.equal(SESSION_MODE_LABEL.ask, "Ask");
		assert.equal(SESSION_MODE_PLACEHOLDER.ask, "What do you want to ask?");
		assert.equal(sessionModeOf("ask"), "ask");
		assert.equal(draftGreeting("ask", "Ada"), "What shall we figure out, Ada?");
		assert.equal(draftGreeting("ask"), "What shall we figure out?");
	});

	it("startDraftSession carries kind:\"ask\" and never the picks", async () => {
		let body: unknown;
		const f = (async (_url: unknown, init?: RequestInit) => {
			body = JSON.parse(String(init?.body));
			return Response.json({ id: "chat_ask1" });
		}) as typeof fetch;
		await startDraftSession("why is the gain negative", f, "ask", [{ id: "n_1", name: "Parity", statement: "Odd + odd = even." }]);
		assert.deepEqual(body, { title: "why is the gain negative", kind: "ask" });
	});
});
