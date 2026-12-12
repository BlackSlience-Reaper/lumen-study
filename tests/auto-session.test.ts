/**
 * The AUTO session kind (core/auto-mode.ts): the agent loads one of the
 * probe / teach / practice / ask modes as a tool. Covers the transcript
 * fold, the composed base and load texts, the fixed tool list and its mode
 * gate, plugin contributions, probe_done handing back to the base, the
 * phase fold, the status row, and the creation path. Runs under an
 * isolated LH_DATA_DIR.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, describe, it } from "node:test";

const TMP_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "lh-auto-"));
process.env.LH_DATA_DIR = TMP_DATA;
process.env.LH_AUTH_FILE = path.join(TMP_DATA, "auth.json");
fs.writeFileSync(process.env.LH_AUTH_FILE, "{}\n");

const { createFauxCore, fauxAssistantMessage, fauxText, fauxThinking, fauxToolCall, getCurrentTools } = await import("@earendil-works/pi-ai");
import type { PiEngine } from "../src/agent/models.ts";
import type { LhMessage } from "../src/core/native-messages.ts";
const { POST } = await import("../app/api/chats/route.ts");
const { chatStore } = await import("../src/store/chats.ts");
const { jobStore } = await import("../src/store/jobs.ts");
const { composeInstructions, composeModeInstructions, createAutoAgent } = await import("../src/agent/teacher-agent.ts");
const { AUTO_REGISTRY_MODES, autoTools, fixedAutoTools, modeLockedText, modeOnlyPrefix } = await import("../src/agent/tools/auto.ts");
const { createPracticeGate } = await import("../src/agent/tools/practice.ts");
const { memoryStore } = await import("../src/store/memory.ts");
import { Type } from "typebox";
import type { AgentTool } from "@earendil-works/pi-agent-core";
const { listSourceSegments, PROMPT_AGENTS } = await import("../src/agent/prompt-segments.ts");
const { isValidSegmentPath } = await import("../src/core/prompt-segments.ts");
const { activeAutoMode, effectiveKindOf, modeInstructionsVisible } = await import("../src/core/auto-mode.ts");
const { NARRATION_BLOCK_REASON } = await import("../src/agent/narration-guard.ts");
const { phaseAt3, phaseAt3Lh } = await import("../src/core/phases.ts");
const { coverageOf } = await import("../src/core/coverage.ts");
const { toolRowWords } = await import("../components/tool-row-words.ts");
const { DEFAULT_SESSION_MODE, SESSION_MODES, SESSION_MODE_LABEL, sessionModeOf } = await import("../components/session-modes.ts");
const { startDraftSession } = await import("../components/new-session.tsx");

after(() => fs.rmSync(TMP_DATA, { recursive: true, force: true }));

const LOADS = ["load_ask", "load_practice", "load_probe", "load_teach"];

function callMsg(id: string, name: string): LhMessage {
	return { id: `a-${id}`, role: "assistant", content: [{ type: "toolCall", id, name, arguments: {} }], api: "faux", provider: "faux", model: "faux", usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stopReason: "toolUse", timestamp: 0 } as unknown as LhMessage;
}
function resultMsg(id: string, name: string, details: unknown, isError = false): LhMessage {
	return { id: `r-${id}`, role: "toolResult", toolCallId: id, toolName: name, content: [{ type: "text", text: "ok" }], details, isError, timestamp: 0 } as unknown as LhMessage;
}
const loaded = (id: string, mode: string) => [callMsg(id, `load_${mode}`), resultMsg(id, `load_${mode}`, { ok: true, mode })];
function userMsg(id: string): LhMessage {
	return { id, role: "user", content: "Go on.", timestamp: 0 } as unknown as LhMessage;
}
function compaction(id: string, firstKeptMessageId: string): LhMessage {
	return { id, role: "custom", customType: "compaction", content: "summary", display: false, details: { firstKeptMessageId }, timestamp: 0 } as unknown as LhMessage;
}

describe("the active mode fold", () => {
	it("nothing loaded reads as the base, which behaves as an ask session", () => {
		assert.equal(activeAutoMode([]), null);
		assert.equal(effectiveKindOf({ kind: "auto", messages: [] }), "ask");
	});

	it("the last clean load wins; an errored load changes nothing", () => {
		const messages = [...loaded("1", "teach"), ...loaded("2", "practice"), callMsg("3", "load_ask"), resultMsg("3", "load_ask", null, true)];
		assert.equal(activeAutoMode(messages), "practice");
		assert.equal(effectiveKindOf({ kind: "auto", messages }), "practice");
		assert.equal(effectiveKindOf({ kind: "auto", messages: loaded("1", "probe") }), "teach");
	});

	it("a clean probe_done drops the probe back to the base", () => {
		const messages = [...loaded("1", "probe"), callMsg("2", "probe_done"), resultMsg("2", "probe_done", { ok: true })];
		assert.equal(activeAutoMode(messages), null);
	});

	it("a mode's instructions are visible until a compaction cut drops their load", () => {
		const messages = [...loaded("1", "teach"), userMsg("u1")];
		assert.equal(modeInstructionsVisible(messages, "teach"), true);
		assert.equal(modeInstructionsVisible(messages, "practice"), false);
		const cut = [...messages, compaction("c1", "u1")];
		assert.equal(activeAutoMode(cut), "teach", "the mode stays loaded");
		assert.equal(modeInstructionsVisible(cut, "teach"), false);
		const again = [...cut, callMsg("2", "load_teach"), resultMsg("2", "load_teach", { ok: true, mode: "teach", alreadyLoaded: true })];
		assert.equal(modeInstructionsVisible(again, "teach"), false, "an already-loaded reply carries no instructions");
	});

	it("other kinds keep their own kind", () => {
		assert.equal(effectiveKindOf({ kind: "practice", messages: loaded("1", "teach") }), "practice");
		assert.equal(effectiveKindOf({ messages: [] }), "teach");
	});
});

describe("the auto prompt", () => {
	it("composes its own base and the general shared appendix", () => {
		assert.deepEqual(listSourceSegments("auto").map((s) => s.path), [
			"auto/00-base.md",
			"shared/10-voice.md",
			"shared/15-accuracy.md",
			"shared/30-learner-files.md",
			"shared/35-side-conversations.md",
			"shared/40-formatting.md",
			"shared/42-segments.md",
			"shared/45-tools.md",
			"shared/47-skills.md",
		]);
		assert.ok(composeInstructions("auto").includes("running an auto session"));
		assert.ok((PROMPT_AGENTS as readonly string[]).includes("auto"));
		assert.equal(isValidSegmentPath("auto/00-base.md"), true);
	});

	it("a load carries the mode's own segments and never repeats the base's", () => {
		const teach = composeModeInstructions("teach");
		const voice = fs.readFileSync(path.join("src", "agent", "prompts", "shared", "10-voice.md"), "utf-8").trim();
		assert.ok(teach.includes(fs.readFileSync(path.join("src", "agent", "prompts", "teacher", "10-planning.md"), "utf-8").trim()));
		assert.ok(teach.includes(fs.readFileSync(path.join("src", "agent", "prompts", "shared", "20-question-tools.md"), "utf-8").trim()));
		assert.ok(!teach.includes(voice));
		assert.equal(composeModeInstructions("ask"), fs.readFileSync(path.join("src", "agent", "prompts", "ask", "00-base.md"), "utf-8").trim());
	});
});

describe("the auto agent", () => {
	function scripted(steps: Parameters<ReturnType<typeof createFauxCore>["setResponses"]>[0], model?: { provider: string; id: string }) {
		const faux = createFauxCore(model ? { provider: model.provider, models: [{ id: model.id }] } : {});
		faux.setResponses(steps);
		const requests: { system: string; tools: string[]; descriptions: Record<string, string> }[] = [];
		const engine: PiEngine = {
			model: faux.getModel(),
			streamFn: (model, context, options) => {
				const system = context.messages[0] as unknown as { content: string };
				const tools = getCurrentTools(context.messages as never);
				requests.push({ system: system.content, tools: tools.map((tool) => tool.name).sort(), descriptions: Object.fromEntries(tools.map((tool) => [tool.name, tool.description])) });
				return faux.streamSimple(model, context, options);
			},
		};
		return { engine, requests };
	}
	function contexts(id: string, deliver: (steer: unknown) => void = () => {}) {
		const spawn = () => {};
		return {
			prober: { chatId: id, chatStore, deliver, jobStore, spawn },
			teacher: { chatId: id, chatStore, jobStore, spawn },
			practice: { chatId: id, chatStore },
			ask: { chatId: id },
		};
	}

	it("declares every mode's tools from the start; a mode's own tools say which load they need", async () => {
		const id = chatStore.createChat("auto", "auto").id;
		const { engine, requests } = scripted([fauxAssistantMessage([fauxText("Hello.")])]);
		await createAutoAgent(contexts(id), { engine, chatId: id }).prompt("Hi.");
		assert.equal(requests[0]!.system, composeInstructions("auto"));
		assert.deepEqual(requests[0]!.tools, ["ask_user_question", "batch", "conclude", "demo", "find", "grep", ...LOADS, "ls", "offer_practice", "pdf",
			"pause", "plan_cancel", "plan_init", "probe", "probe_done", "problem", "quiz", "read", "research", "show_image", "visual"].sort());
		const { descriptions } = requests[0]!;
		assert.ok(descriptions.quiz!.startsWith("Teach mode only: load_teach first. "));
		assert.ok(descriptions.problem!.startsWith("Practice mode only: load_practice first. "));
		assert.ok(descriptions.probe_done!.startsWith("Probe mode only: load_probe first. "));
		assert.ok(descriptions.pdf!.startsWith("Probe and teach modes only: load_probe or load_teach first. "), "these contexts give the base no job tools");
		for (const general of ["read", "ask_user_question", "batch", "load_teach"]) assert.ok(!descriptions[general]!.includes(" only: load_"), general);
	});

	it("a load unlocks the mode's tools and the next load locks them again; the tool list never changes", async () => {
		const id = chatStore.createChat("auto", "auto").id;
		const { engine, requests } = scripted([
			fauxAssistantMessage([fauxToolCall("plan_cancel", {}, { id: "c-1" })], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxToolCall("load_teach", {}, { id: "l-1" })], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxToolCall("plan_cancel", {}, { id: "c-2" }), fauxToolCall("problem", {}, { id: "x-1" })], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxToolCall("load_practice", {}, { id: "l-2" })], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxToolCall("plan_cancel", {}, { id: "c-3" })], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxText("Done.")]),
		]);
		const agent = createAutoAgent(contexts(id), { engine, chatId: id });
		await agent.prompt("Teach me parity, then drill it.");
		assert.equal(requests.length, 6);
		assert.ok(requests.every((r) => r.system === requests[0]!.system), "the system prompt never changes");
		assert.ok(requests.every((r) => JSON.stringify(r) === JSON.stringify({ ...requests[0]!, system: r.system })), "nor does the tool list");
		const result = (callId: string) => agent.state.messages.find((m) => m.role === "toolResult" && m.toolCallId === callId) as { isError: boolean; details: unknown; content: Array<{ text?: string }> };
		const locked = (callId: string, name: string, mode: string) => {
			assert.equal(result(callId).isError, true, callId);
			assert.equal(result(callId).content[0]!.text, `\`${name}\` belongs to the ${mode} mode, which is not loaded. Call load_${mode} first; its instructions say when and how to use this tool.`);
		};
		locked("c-1", "plan_cancel", "teach");
		assert.ok(!result("c-2").content[0]!.text!.includes("belongs to the"), "teach's own tool runs once teach is loaded");
		locked("x-1", "problem", "practice");
		locked("c-3", "plan_cancel", "teach");
		assert.deepEqual([result("l-1"), result("l-2")].map((r) => r.details), [{ ok: true, mode: "teach" }, { ok: true, mode: "practice" }]);
		assert.ok(result("l-1").content[0]!.text!.includes(composeModeInstructions("teach")));
		assert.ok(result("l-2").content[0]!.text!.startsWith("The practice mode is now loaded (the teach mode is unloaded and its tools are locked again)."));
	});

	it("names every mode that has a tool when none of them is loaded", () => {
		assert.equal(modeOnlyPrefix(["teach"]), "Teach mode only: load_teach first. ");
		assert.equal(modeOnlyPrefix(["probe", "teach", "practice"]), "Probe, teach and practice modes only: load_probe, load_teach or load_practice first. ");
		assert.equal(modeLockedText("pdf", ["probe", "teach"]), "`pdf` belongs to the probe and teach modes, which are not loaded. Call load_probe or load_teach first; their instructions say when and how to use this tool.");
	});

	it("a tool shared by several modes runs the loaded mode's own implementation", async () => {
		const tool = (mode: string): AgentTool<any> => ({ name: "shared", label: "shared", description: "Shared.", parameters: Type.Object({}),
			execute: async () => ({ content: [{ type: "text", text: mode }], details: null }) });
		const gate: { mode: "probe" | "teach" | "practice" | "ask" | null } = { mode: "teach" };
		const [shared] = fixedAutoTools(new Map([["probe", [tool("probe")]], ["teach", [tool("teach")]]]), gate);
		assert.equal(shared!.description, "Probe and teach modes only: load_probe or load_teach first. Shared.");
		assert.deepEqual((await shared!.execute("t-1", {})).content, [{ type: "text", text: "teach" }]);
		gate.mode = "probe";
		assert.deepEqual((await shared!.execute("t-2", {})).content, [{ type: "text", text: "probe" }]);
		gate.mode = "practice";
		assert.throws(() => shared!.prepareArguments!({}), /`shared` belongs to the probe and teach modes/);
		await assert.rejects(shared!.execute("t-3", {}), /`shared` belongs to the probe and teach modes/);
	});

	it("every mode declares a shared tool the same way under the handler's contexts", () => {
		const id = chatStore.createChat("auto", "auto").id;
		const spawn = () => {};
		const searchAvailable = () => true;
		const jobs = { chatId: id, jobStore, spawn, searchAvailable };
		const memory = { memoryStore, projectId: "p" };
		const graph = { chatStore, graphStore: { readNodes: () => [], readEdges: () => [] } };
		const tutor = { chatId: id, chatStore, search: async () => [], memory: { ...memory, limits: () => ({}) } };
		const ctx = {
			ask: { chatId: id, jobs, graph, memory, tutor, attachments: { chatId: id, chatStore, jobStore, cropFigure: async () => null } },
			practice: { chatId: id, chatStore, graphNodes: () => [], jobs, graph, memory, tutor },
			teacher: { chatId: id, chatStore, jobStore, spawn, searchAvailable, cropFigure: async () => null, memory, tutor },
			prober: { chatId: id, chatStore, deliver: () => {}, jobStore, spawn, searchAvailable, cropFigure: async () => null, graphStore: graph.graphStore, memory, tutor },
		};
		const gates = { mode: { mode: null }, practice: createPracticeGate(ctx.practice as never) };
		const declared = new Map<string, string>();
		for (const mode of AUTO_REGISTRY_MODES) for (const tool of Object.values(autoTools(ctx as never, mode, gates, (m) => m))) {
			const declaration = JSON.stringify({ description: tool.description, parameters: tool.parameters });
			assert.equal(declared.get(tool.name) ?? declaration, declaration, `${tool.name} in ${String(mode)}`);
			declared.set(tool.name, declaration);
		}
		assert.ok(declared.has("web_search") && declared.has("quiz") && declared.has("problem"));
	});

	it("plugin tools join the fixed list under their mode; plugin instructions ride the load result", async () => {
		const id = chatStore.createChat("auto", "auto").id;
		const pluginTool = (name: string): AgentTool<any> => ({ name, label: name, description: "A plugin tool.", parameters: Type.Object({}),
			execute: async () => ({ content: [{ type: "text", text: `${name} ran` }], details: null }) });
		const reserved: string[][] = [];
		const pluginAutoContributions = (_context: { chatId: string }, names: readonly string[]) => {
			reserved.push([...names]);
			return {
				auto: { instructions: ["SESSION PLUGIN TEXT"], tools: [pluginTool("plugin_any")] },
				prober: { instructions: ["PROBE PLUGIN TEXT"], tools: [] },
				teacher: { instructions: ["TEACH PLUGIN TEXT", "SESSION PLUGIN TEXT"], tools: [pluginTool("plugin_teach")] },
				practice: { instructions: [], tools: [] },
				ask: { instructions: ["ASK PLUGIN TEXT"], tools: [] },
			};
		};
		const { engine, requests } = scripted([
			fauxAssistantMessage([fauxToolCall("plugin_teach", {}, { id: "p-1" }), fauxToolCall("plugin_any", {}, { id: "a-1" })], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxToolCall("load_teach", {}, { id: "l-1" })], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxToolCall("plugin_teach", {}, { id: "p-2" })], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxToolCall("load_ask", {}, { id: "l-2" })], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxText("Done.")]),
		]);
		const agent = createAutoAgent(contexts(id), { engine, chatId: id, pluginAutoContributions, pluginContributions: () => { throw new Error("an auto session takes the auto snapshot"); } });
		await agent.prompt("Teach me.");
		assert.ok(reserved[0]!.includes("quiz") && reserved[0]!.includes("batch") && reserved[0]!.includes("load_teach"));
		assert.ok(requests.every((r) => r.system === `${composeInstructions("auto")}

---

SESSION PLUGIN TEXT`), "the auto target's instructions join the fixed system prompt");
		assert.ok(requests.every((r) => r.descriptions.plugin_teach === "Teach mode only: load_teach first. A plugin tool."));
		assert.ok(requests.every((r) => r.descriptions.plugin_any === "A plugin tool."), "the auto target's tools are general");
		const result = (callId: string) => agent.state.messages.find((m) => m.role === "toolResult" && m.toolCallId === callId) as { content: Array<{ text?: string }> };
		assert.match(result("p-1").content[0]!.text!, /^`plugin_teach` belongs to the teach mode/);
		assert.equal(result("a-1").content[0]!.text, "plugin_any ran", "before any mode is loaded");
		assert.ok(result("l-1").content[0]!.text!.endsWith(`${composeModeInstructions("teach")}

---

TEACH PLUGIN TEXT`), "less the text the system prompt carries");
		assert.ok(!result("l-1").content[0]!.text!.includes("PROBE PLUGIN TEXT"));
		assert.equal(result("p-2").content[0]!.text, "plugin_teach ran");
		assert.ok(result("l-2").content[0]!.text!.endsWith(`${composeModeInstructions("ask")}

---

ASK PLUGIN TEXT`), "ask mode takes the ask target");
	});

	it("reloading the loaded mode changes nothing", async () => {
		const id = chatStore.createChat("auto", "auto").id;
		chatStore.saveMessages(id, loaded("l-0", "ask"));
		const { engine } = scripted([
			fauxAssistantMessage([fauxToolCall("load_ask", {}, { id: "l-1" })], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxText("Answer.")]),
		]);
		const agent = createAutoAgent(contexts(id), { engine, chatId: id });
		await agent.prompt("Why?");
		const result = agent.state.messages.find((m) => m.role === "toolResult") as { details: unknown };
		assert.deepEqual(result.details, { ok: true, mode: "ask", alreadyLoaded: true });
	});

	it("reloading the loaded mode after a compaction cut sends its instructions again", async () => {
		const id = chatStore.createChat("auto", "auto").id;
		chatStore.saveMessages(id, [...loaded("l-0", "teach"), userMsg("u-1"), compaction("c-1", "u-1")]);
		const { engine } = scripted([
			fauxAssistantMessage([fauxToolCall("load_teach", {}, { id: "l-1" })], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxToolCall("load_teach", {}, { id: "l-2" })], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxText("Back to the lesson.")]),
		]);
		const agent = createAutoAgent(contexts(id), { engine, chatId: id });
		await agent.prompt("Where were we?");
		const results = agent.state.messages.filter((m) => m.role === "toolResult") as Array<{ details: unknown; content: Array<{ text?: string }> }>;
		assert.deepEqual(results.map((r) => r.details), [{ ok: true, mode: "teach" }, { ok: true, mode: "teach", alreadyLoaded: true }]);
		assert.ok(results[0]!.content[0]!.text!.includes(composeModeInstructions("teach")));
		assert.ok(!results[1]!.content[0]!.text!.includes(composeModeInstructions("teach")), "once resent, a second load does not repeat them");
	});

	it("a Claude-backed auto session rejects a question behind undelivered narration", async () => {
		const id = chatStore.createChat("auto", "auto").id;
		const narration = { ...fauxThinking("Synthetic narration summary."), thinkingSignature: Buffer.from("synthetic-header:narration:payload").toString("base64") };
		const quiz = { type: "check", nodeId: "synthetic", question: "What is two plus two?", options: [{ label: "Four", value: "4" }, { label: "Five", value: "5" }], correctAnswer: "4", explanation: "Add two pairs." };
		const { engine, requests } = scripted([
			fauxAssistantMessage([fauxToolCall("load_teach", {}, { id: "l-1" })], { stopReason: "toolUse" }),
			fauxAssistantMessage([narration, fauxToolCall("quiz", quiz, { id: "q-1" })], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxText("Stop.")]),
		], { provider: "anthropic", id: "claude-sonnet-5-5" });
		const agent = createAutoAgent(contexts(id), { engine, chatId: id });
		await agent.prompt("Teach me addition.");
		assert.ok(requests.every((r) => r.system.includes("## Delivering your prose")), "the delivery rule rides the stable auto prompt");
		const blocked = agent.state.messages.find((m) => m.role === "toolResult" && m.toolCallId === "q-1") as { isError: boolean; content: unknown };
		assert.equal(blocked.isError, true);
		assert.deepEqual(blocked.content, [{ type: "text", text: NARRATION_BLOCK_REASON }]);
	});

	it("a turn starts on the mode the transcript has loaded", async () => {
		const id = chatStore.createChat("auto", "auto").id;
		chatStore.saveMessages(id, loaded("l-0", "practice"));
		const { engine } = scripted([
			fauxAssistantMessage([fauxToolCall("plan_cancel", {}, { id: "c-1" })], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxToolCall("load_teach", {}, { id: "l-1" })], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxText("Next one.")]),
		]);
		const agent = createAutoAgent(contexts(id), { engine, chatId: id });
		await agent.prompt("Next.");
		const results = agent.state.messages.filter((m) => m.role === "toolResult") as Array<{ content: Array<{ text?: string }> }>;
		assert.match(results[0]!.content[0]!.text!, /^`plan_cancel` belongs to the teach mode/);
		assert.match(results[1]!.content[0]!.text!, /^The teach mode is now loaded \(the practice mode is unloaded/);
	});

	it("probe_done ends the turn, queues the handoff and returns to the base", async () => {
		const id = chatStore.createChat("auto", "auto").id;
		const steers: unknown[] = [];
		const { engine, requests } = scripted([
			fauxAssistantMessage([fauxToolCall("load_probe", {}, { id: "l-1" })], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxToolCall("probe_done", { assessment: { strands: [{ strand: "parity of sums", assessment: "Reasons from odd + odd = even unaided." }] } }, { id: "p-1" })], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxText("This reply must not be requested.")]),
		]);
		const agent = createAutoAgent(contexts(id, (steer) => steers.push(steer)), { engine, chatId: id });
		await agent.prompt("Teach me parity.");
		assert.equal(requests.length, 2, "the run stops at the clean probe_done");
		assert.ok(requests[1]!.tools.includes("probe_done"));
		const done = agent.state.messages.find((m) => m.role === "toolResult" && m.toolName === "probe_done") as { details: unknown; isError: boolean };
		assert.equal(done.isError, false);
		assert.deepEqual(done.details, { ok: true });
		assert.equal(steers.length, 1);
		assert.equal(activeAutoMode(agent.state.messages as LhMessage[]), null);
	});

	it("each probe gets its own handoff, keyed by its probe_done call", async () => {
		const id = chatStore.createChat("auto", "auto").id;
		const steers: Array<{ id: string }> = [];
		const assessment = { strands: [{ strand: "parity of sums", assessment: "Reasons from odd + odd = even unaided." }] };
		for (const n of [1, 2]) {
			const { engine } = scripted([
				fauxAssistantMessage([fauxToolCall("load_probe", {}, { id: `l-${n}` })], { stopReason: "toolUse" }),
				fauxAssistantMessage([fauxToolCall("probe_done", { assessment }, { id: `p-${n}` })], { stopReason: "toolUse" }),
			]);
			const agent = createAutoAgent(contexts(id, (steer) => steers.push(steer as { id: string })), { engine, chatId: id });
			await agent.prompt(n === 1 ? "Teach me parity." : "Now teach me primes.");
			chatStore.saveMessages(id, agent.state.messages as LhMessage[]);
		}
		assert.deepEqual(steers.map((steer) => steer.id), [`steer_probe_${id}_p-1`, `steer_probe_${id}_p-2`]);
	});
});

function taughtMsg(id: string): LhMessage {
	return { ...callMsg(id, "quiz"), content: [{ type: "toolCall", id, name: "quiz", arguments: { nodeId: "n_1", question: "Q?" } }] } as unknown as LhMessage;
}

describe("the phase fold", () => {
	it("loading teach without a probe starts planning", () => {
		assert.equal(phaseAt3Lh([]), "probe");
		assert.equal(phaseAt3Lh(loaded("1", "teach")), "plan");
		assert.equal(phaseAt3Lh(loaded("1", "practice")), "probe");
	});

	it("loading probe once teaching began starts a new arc; a plan rewrite without it stays in teach", () => {
		const taught = [...loaded("1", "teach"), taughtMsg("q-1")];
		assert.equal(phaseAt3Lh(taught), "teach");
		assert.equal(phaseAt3Lh([...taught, callMsg("2", "plan_init"), resultMsg("2", "plan_init", { ok: true })]), "teach");
		const reprobed = [...taught, ...loaded("3", "probe")];
		assert.equal(phaseAt3Lh(reprobed), "probe");
		assert.equal(phaseAt3Lh([...reprobed, callMsg("4", "probe_done"), resultMsg("4", "probe_done", { ok: true })]), "plan");
		assert.equal(phaseAt3Lh([...loaded("0", "probe"), ...loaded("1", "teach")]), "plan", "a probe load before teaching changes nothing");
	});

	it("the view fold resets the same way", () => {
		const load = (mode: string) => ({ role: "assistant", parts: [{ type: `tool-load_${mode}`, state: "output-available", output: { ok: true, mode } }] });
		const quiz = { role: "assistant", parts: [{ type: "tool-quiz", state: "input-available", input: { nodeId: "n_1", question: "Q?" } }] };
		const messages = [load("teach"), quiz, load("probe")] as unknown as Parameters<typeof phaseAt3>[0];
		assert.equal(phaseAt3(messages, 1), "teach");
		assert.equal(phaseAt3(messages), "probe");
	});
});

describe("graph extraction in an auto session", () => {
	function prose(id: string, text: string): LhMessage {
		return { ...callMsg(id, "x"), id, content: [{ type: "text", text }], stopReason: "stop" } as unknown as LhMessage;
	}
	const messages = [
		prose("m-base", "An answer from the base."),
		...loaded("1", "probe"), prose("m-probe", "Probing what you know."),
		...loaded("2", "teach"), prose("m-teach", "Teaching the lesson."),
		...loaded("3", "practice"), prose("m-practice", "Practice commentary."),
		...loaded("4", "ask"), prose("m-ask", "A direct answer."),
	];

	it("reads only what the probe and teach modes wrote", () => {
		const cov = coverageOf(messages, [], "chat_auto", "auto");
		assert.deepEqual(cov.uncovered.map((i) => cov.slots[i]!.message.id), ["m-probe", "m-teach"]);
		assert.equal(cov.uncoveredCount, 2);
	});

	it("other kinds keep every message", () => {
		const cov = coverageOf(messages, [], "chat_teach", "teach");
		assert.equal(cov.uncoveredCount, 5);
	});
});

describe("the status row", () => {
	it("says Loading tool while it runs and Loaded tool once done, naming the mode", () => {
		assert.deepEqual(toolRowWords("load_teach", {}, true), { verb: "Loading tool", target: "teach" });
		assert.deepEqual(toolRowWords("load_practice", {}, false), { verb: "Loaded tool", target: "practice" });
	});
});

describe("the auto kind", () => {
	it("is the default composer mode", () => {
		assert.equal(DEFAULT_SESSION_MODE, "auto");
		assert.equal(SESSION_MODES[0], "auto");
		assert.equal(SESSION_MODE_LABEL.auto, "Auto");
		assert.equal(sessionModeOf(undefined), "auto");
		assert.equal(sessionModeOf("nonsense"), "auto");
		assert.equal(sessionModeOf("teach"), "teach");
	});

	it("POST /api/chats accepts it", async () => {
		const res = await POST(new Request("http://localhost/api/chats", { method: "POST", body: JSON.stringify({ title: "Parity", kind: "auto" }) }));
		assert.equal(chatStore.getChat(((await res.json()) as { id: string }).id)!.kind, "auto");
	});

	it("startDraftSession carries kind:\"auto\" and the picks", async () => {
		let body: unknown;
		const f = (async (_url: unknown, init?: RequestInit) => {
			body = JSON.parse(String(init?.body));
			return Response.json({ id: "chat_auto1" });
		}) as typeof fetch;
		const pick = { id: "n_1", name: "Parity", statement: "Odd + odd = even." };
		// Stashing the opening prompt needs browser storage; the body is what this checks.
		await startDraftSession("parity", f, "auto", [pick]).catch(() => undefined);
		assert.deepEqual(body, { title: "parity", kind: "auto", graphContext: { propositions: [pick] } });
	});
});
