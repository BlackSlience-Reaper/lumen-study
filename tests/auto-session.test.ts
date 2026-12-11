/**
 * The AUTO session kind (core/auto-mode.ts): the agent loads one of the
 * probe / teach / practice / ask modes as a tool. Covers the transcript
 * fold, the composed base and load texts, the tool swap inside a run,
 * probe_done handing back to the base, the phase fold, the status row,
 * and the creation path. Runs under an isolated LH_DATA_DIR.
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
		const requests: { system: string; tools: string[] }[] = [];
		const engine: PiEngine = {
			model: faux.getModel(),
			streamFn: (model, context, options) => {
				const system = context.messages[0] as unknown as { content: string };
				requests.push({ system: system.content, tools: getCurrentTools(context.messages as never).map((tool) => tool.name).sort() });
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

	it("starts on the auto base with the general tools and the four loads", async () => {
		const id = chatStore.createChat("auto", "auto").id;
		const { engine, requests } = scripted([fauxAssistantMessage([fauxText("Hello.")])]);
		await createAutoAgent(contexts(id), { engine, chatId: id }).prompt("Hi.");
		assert.equal(requests[0]!.system, composeInstructions("auto"));
		assert.deepEqual(requests[0]!.tools, ["ask_user_question", "batch", "find", "grep", ...LOADS, "ls", "pause", "read"].sort());
	});

	it("a load returns the instructions and swaps the mode's tools in, then out on the next load", async () => {
		const id = chatStore.createChat("auto", "auto").id;
		const { engine, requests } = scripted([
			fauxAssistantMessage([fauxToolCall("load_teach", {}, { id: "l-1" })], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxToolCall("load_practice", {}, { id: "l-2" })], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxText("Done.")]),
		]);
		const agent = createAutoAgent(contexts(id), { engine, chatId: id });
		await agent.prompt("Teach me parity, then drill it.");
		assert.equal(requests.length, 3);
		assert.ok(requests.every((r) => r.system === requests[0]!.system), "the system prompt never changes");
		assert.ok(requests[1]!.tools.includes("plan_init") && requests[1]!.tools.includes("quiz"));
		assert.ok(!requests[2]!.tools.includes("plan_init") && !requests[2]!.tools.includes("quiz"));
		assert.ok(requests[2]!.tools.includes("problem") && requests[2]!.tools.includes("conclude"));
		for (const request of requests) for (const load of LOADS) assert.ok(request.tools.includes(load));
		const results = agent.state.messages.filter((m) => m.role === "toolResult") as Array<{ toolName: string; details: unknown; content: Array<{ text?: string }> }>;
		assert.deepEqual(results.map((r) => r.details), [{ ok: true, mode: "teach" }, { ok: true, mode: "practice" }]);
		assert.ok(results[0]!.content[0]!.text!.includes(composeModeInstructions("teach")));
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

	it("a turn extends the plugin target of the mode it starts in: auto on the base, ask in ask mode", async () => {
		const asked: string[] = [];
		const pluginContributions = (context: { agent: string }) => { asked.push(context.agent); return { instructions: [`for ${context.agent}`], tools: [] }; };
		const base = chatStore.createChat("auto", "auto").id;
		const first = scripted([fauxAssistantMessage([fauxText("Hello.")])]);
		await createAutoAgent(contexts(base), { engine: first.engine, chatId: base, pluginContributions }).prompt("Hi.");
		assert.ok(first.requests[0]!.system.endsWith("for auto"));
		const asking = chatStore.createChat("auto", "auto").id;
		chatStore.saveMessages(asking, loaded("l-0", "ask"));
		const second = scripted([fauxAssistantMessage([fauxText("Answer.")])]);
		await createAutoAgent(contexts(asking), { engine: second.engine, chatId: asking, pluginContributions }).prompt("Why?");
		assert.ok(second.requests[0]!.system.endsWith("for ask"));
		assert.deepEqual(asked, ["auto", "ask"]);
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
		const { engine, requests } = scripted([fauxAssistantMessage([fauxText("Next one.")])]);
		await createAutoAgent(contexts(id), { engine, chatId: id }).prompt("Next.");
		assert.ok(requests[0]!.tools.includes("problem"));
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
