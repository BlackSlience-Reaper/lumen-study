/**
 * The teaching assistant's prompt continues the previous check's prompt
 * (src/core/assistant-check.ts buildAssistantCheckRequest, and the state the
 * service keeps in src/agent/subagents/assistant-checker.ts). A fresh prompt
 * is written to the provider's prompt cache and never read again; a prompt
 * that starts with the previous one reads it from the cache and writes only
 * what was added. The model call is scripted; the store is the real one over
 * an isolated LH_DATA_DIR.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, afterEach, describe, it } from "node:test";

const TMP_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "lh-assistant-continuation-"));
process.env.LH_DATA_DIR = TMP_DATA;
process.env.LH_AUTH_FILE = path.join(TMP_DATA, "auth.json");
fs.writeFileSync(process.env.LH_AUTH_FILE, "{}\n");

import type { PiEngine } from "../src/agent/models.ts";
import type { TeachingAssistantRun } from "../src/agent/subagents/teaching-assistant.ts";
import type { AssistantFinding, CallUsage } from "../src/core/contracts/chat.ts";
import type { LhMessage } from "../src/core/native-messages.ts";
import type { AssistantCheckBaseStore, RenderFailure } from "../src/core/assistant-check.ts";
const { chatStore } = await import("../src/store/chats.ts");
const { createAssistantCheckBaseStore } = await import("../src/store/assistant-check-base.ts");
const { abortAssistantCheck, createAssistantChecker } = await import("../src/agent/subagents/assistant-checker.ts");
const { promptBlocks, TEACHING_ASSISTANT_INSTRUCTIONS } = await import("../src/agent/subagents/teaching-assistant.ts");
const {
	ASSISTANT_CACHE_LONG_MS, ASSISTANT_CACHE_SHORT_MS, ASSISTANT_PROMPT_BUDGET_TOKENS,
	assistantCacheLifetime, assistantCheckContinuation, assistantCheckPrompt, assistantPromptBudget,
	buildAssistantCheckRequest, lastCheckedId, serializeContinuation, serializeForAssistant,
} = await import("../src/core/assistant-check.ts");

after(() => fs.rmSync(TMP_DATA, { recursive: true, force: true }));

let seq = 0;
const learner = (text: string): LhMessage => ({ id: `u${seq++}`, role: "user", content: text, timestamp: 1 } as never);
const assistant = (content: unknown[], extra: Record<string, unknown> = {}): LhMessage => ({
	id: `a${seq++}`, role: "assistant", content,
	api: "faux", provider: "faux", model: "faux", usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, stopReason: "stop", timestamp: 1, ...extra,
} as never);
const prose = (text: string) => assistant([{ type: "text", text }]);
const idsOf = (messages: LhMessage[]) => new Set(messages.map((message) => message.id));

const TIKZ = "\\begin{document}\n\\draw (0,0) to (0,3);\n\\end{document}";
const failure: RenderFailure = { kind: "code-block", language: "tikz", source: TIKZ, error: "TeX compilation failed." };

describe("the continuation's text", () => {
	it("adds the conversation since the previous prompt and the turn to check, after a section break", () => {
		const added = assistantCheckContinuation({ between: "[LEARNER] 选 B", turn: "[TEACHER] 对。", failures: [] });
		assert.equal(added, [
			"",
			"The check above is done. The conversation went on (context only):\n\n[LEARNER] 选 B",
			"The teacher's next turn (check this):\n\n[TEACHER] 对。",
			"Render failures recorded for this turn:\n\nNone recorded.",
		].join("\n\n---\n\n"));
		assert.ok(added.startsWith("\n\n---\n\nThe check above is done."));
	});

	it("lists render failures as a fresh prompt does, says so when nothing came in between, and carries the render-only scope", () => {
		const fresh = assistantCheckPrompt({ kind: "teach", earlier: "", turn: "T", failures: [failure], renderOnly: true });
		const added = assistantCheckContinuation({ between: "", turn: "T", failures: [failure], renderOnly: true });
		const failures = "Render failures recorded for this turn:\n\n1. The `tikz` block failed to render.";
		assert.ok(fresh.includes(failures) && added.includes(failures));
		assert.ok(added.includes("(context only):\n\n(nothing in between)"));
		assert.ok(added.endsWith("Scope of this check: the render failures listed above only. The rest of the turn has already been checked; report nothing else."));
		assert.ok(assistantCheckContinuation({ between: "", turn: "", failures: [] }).includes("(check this):\n\n(nothing shown)"));
	});

	it("the assistant's instructions say which turn is its to check when the input holds several rounds", () => {
		assert.ok(TEACHING_ASSISTANT_INSTRUCTIONS.includes('Check only the last turn marked "(check this)" and the render failures listed after it.'));
		assert.ok(TEACHING_ASSISTANT_INSTRUCTIONS.includes("Everything above it is context, including the earlier turns and their render failures: they were already checked."));
		// Both kinds of prompt mark the turn with the words the instructions name.
		assert.ok(assistantCheckPrompt({ kind: "teach", earlier: "", turn: "T", failures: [] }).includes("(check this):"));
		assert.ok(assistantCheckContinuation({ between: "", turn: "T", failures: [] }).includes("(check this):"));
	});
});

describe("what a continuation covers", () => {
	const first = [prose("第一轮")];
	const answer = learner("选 B");
	const second = [assistant([{ type: "text", text: "第二轮" }, { type: "toolCall", id: "q1", name: "quiz", arguments: { question: "T=?" } }])];
	const later = learner("之后的话");
	const messages = [learner("开始"), ...first, answer, ...second, later];

	it("everything after the previous prompt's last message: what came in between as context, the checked turn whole", () => {
		const out = serializeContinuation(messages, idsOf(second), first[0]!.id);
		assert.deepEqual(out, { between: "[LEARNER] 选 B", turn: '[TEACHER] 第二轮\n(tool call quiz: {"question":"T=?"})' });
		assert.equal(lastCheckedId(messages, idsOf(second)), second[0]!.id);
		assert.equal(lastCheckedId(messages, new Set(["gone"])), null);
	});

	it("nothing before the previous prompt's end is repeated, and nothing later than the checked turn is included", () => {
		const out = serializeContinuation(messages, idsOf(second), first[0]!.id)!;
		assert.equal(`${out.between}${out.turn}`.includes("第一轮"), false);
		assert.equal(`${out.between}${out.turn}`.includes("开始"), false);
		assert.equal(`${out.between}${out.turn}`.includes("之后的话"), false);
	});

	it("cannot continue when the previous prompt's last message is gone, or a message to check is not after it", () => {
		assert.equal(serializeContinuation(messages, idsOf(second), "deleted"), null);
		assert.equal(serializeContinuation(messages, idsOf(first), first[0]!.id), null, "the same turn again");
		assert.equal(serializeContinuation(messages, idsOf(first), second[0]!.id), null, "an earlier turn");
		assert.equal(serializeContinuation(messages, new Set(["gone"]), first[0]!.id), null, "nothing to check");
	});
});

describe("when a check continues the previous prompt", () => {
	const first = [prose("第一轮")];
	const second = [prose("第二轮")];
	const messages = [learner("开始"), ...first, learner("选 B"), ...second];
	const fresh = (checked: LhMessage[]) => {
		const { earlier, turn } = serializeForAssistant(messages, idsOf(checked));
		return assistantCheckPrompt({ kind: "teach", earlier, turn, failures: [] });
	};
	const base = { text: fresh(first), lastId: first[0]!.id, sentAt: 1_000_000, lifetimeMs: ASSISTANT_CACHE_LONG_MS };
	const request = (over: Partial<Parameters<typeof buildAssistantCheckRequest>[0]> = {}) =>
		buildAssistantCheckRequest({ kind: "teach", messages, checkedIds: idsOf(second), failures: [], base, now: base.sentAt + 60_000, ...over });

	it("the new prompt is the previous one, unchanged, plus the continuation; the length of the previous one is reported", () => {
		const out = request();
		assert.equal(out.cachedPrefixLength, base.text.length);
		assert.ok(out.prompt.startsWith(base.text));
		assert.equal(out.prompt.slice(base.text.length), assistantCheckContinuation({ between: "[LEARNER] 选 B", turn: "[TEACHER] 第二轮", failures: [] }));
	});

	it("without a previous prompt the check starts fresh", () => {
		assert.deepEqual(request({ base: undefined }), { prompt: fresh(second) });
	});

	it("only within nine tenths of the cache lifetime: 54 minutes for one-hour writes, four and a half for the rest", () => {
		const at = (lifetimeMs: number, elapsed: number) => request({ base: { ...base, lifetimeMs }, now: base.sentAt + elapsed }).cachedPrefixLength !== undefined;
		assert.equal(at(ASSISTANT_CACHE_LONG_MS, 54 * 60_000 - 1), true);
		assert.equal(at(ASSISTANT_CACHE_LONG_MS, 54 * 60_000), false);
		assert.equal(at(ASSISTANT_CACHE_SHORT_MS, 270_000 - 1), true);
		assert.equal(at(ASSISTANT_CACHE_SHORT_MS, 270_000), false);
		assert.equal(at(ASSISTANT_CACHE_LONG_MS, -1), false, "a clock that went backwards is not trusted");
		assert.deepEqual(request({ now: base.sentAt + 55 * 60_000 }), { prompt: fresh(second) });
	});

	it("only when the turn to check comes after the previous prompt: a second look at the same turn starts fresh", () => {
		assert.equal(request({ checkedIds: idsOf(first), renderOnly: true, failures: [failure] }).cachedPrefixLength, undefined);
		assert.equal(request({ base: { ...base, lastId: "deleted" } }).cachedPrefixLength, undefined);
	});

	it("only while the whole prompt fits the budget: 80k tokens, or half the assistant model's context window if that is less", () => {
		assert.equal(ASSISTANT_PROMPT_BUDGET_TOKENS, 80_000);
		assert.equal(assistantPromptBudget(undefined), 80_000);
		assert.equal(assistantPromptBudget(1_000_000), 80_000);
		assert.equal(assistantPromptBudget(200_000), 80_000);
		assert.equal(assistantPromptBudget(32_000), 16_000);
		assert.equal(assistantPromptBudget(0), 80_000);
		assert.equal(assistantPromptBudget(Number.NaN), 80_000);
		assert.equal(request({ budgetTokens: 10_000 }).cachedPrefixLength, base.text.length);
		assert.deepEqual(request({ budgetTokens: 10 }), { prompt: fresh(second) }, "over the budget: a fresh prompt");
	});

	it("the cache lifetime comes from what the check's calls wrote: an hour only when every write was a one-hour write", () => {
		assert.equal(assistantCacheLifetime([]), null);
		assert.equal(assistantCacheLifetime([{ cacheWriteTokens: 0 }, {}]), null);
		assert.equal(assistantCacheLifetime([{ cacheWriteTokens: 900, cacheWrite1hTokens: 900 }, { cacheWriteTokens: 0, cacheWrite1hTokens: 0 }]), ASSISTANT_CACHE_LONG_MS);
		assert.equal(assistantCacheLifetime([{ cacheWriteTokens: 900, cacheWrite1hTokens: 0 }]), ASSISTANT_CACHE_SHORT_MS);
		assert.equal(assistantCacheLifetime([{ cacheWriteTokens: 900 }]), ASSISTANT_CACHE_SHORT_MS, "an unknown split is not assumed to be an hour");
		assert.equal(assistantCacheLifetime([{ cacheWriteTokens: 900, cacheWrite1hTokens: 900 }, { cacheWriteTokens: 50, cacheWrite1hTokens: 0 }]), ASSISTANT_CACHE_SHORT_MS);
	});

	it("the prompt goes out as two text blocks divided where the previous prompt ends, or as one string", () => {
		assert.equal(promptBlocks("abc", undefined), "abc");
		assert.deepEqual(promptBlocks("abcdef", 4), [{ type: "text", text: "abcd" }, { type: "text", text: "ef" }]);
		for (const length of [0, 6, 7, -1]) assert.equal(promptBlocks("abcdef", length), "abcdef");
	});
});

// ─── the service keeps the previous prompt ───────────────────────────────────

const oneHourWrite: CallUsage = { inputTokens: 2, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 900, cacheWrite1hTokens: 900, reasoningTokens: 0 };
const shortWrite: CallUsage = { ...oneHourWrite, cacheWrite1hTokens: 0 };
const noCache: CallUsage = { inputTokens: 900, outputTokens: 5, cacheReadTokens: undefined, cacheWriteTokens: undefined, reasoningTokens: undefined };

function harness(opts: { steps?: () => CallUsage[]; fail?: () => boolean; contextWindow?: number; baseStore?: AssistantCheckBaseStore; during?: () => void } = {}) {
	const state = { runs: [] as TeachingAssistantRun[], time: Date.parse("2026-12-05T10:00:00.000Z") };
	let n = 0;
	const checker = createAssistantChecker({
		chatStore,
		engineFor: async () => ({ ok: true as const, engine: (opts.contextWindow ? { model: { contextWindow: opts.contextWindow } } : {}) as PiEngine, modelId: "faux:faux", usageAdmitted: () => true }),
		correctionEngineFor: async () => ({ ok: true as const, engine: {} as PiEngine, modelId: "faux:faux", usageAdmitted: () => true }),
		isTurnRunning: () => false,
		automaticAllowed: () => true,
		deliver: async () => {},
		run: async (run) => {
			state.runs.push(run);
			opts.during?.();
			run.onUsage?.(opts.steps?.() ?? [oneHourWrite]);
			if (opts.fail?.()) throw new Error("provider failed");
			return [] as AssistantFinding[];
		},
		now: () => new Date(state.time).toISOString(),
		newId: () => `ac_cont_${n++}`,
		...(opts.baseStore ? { baseStore: opts.baseStore } : {}),
	});
	return { checker, state, minutes: (count: number) => { state.time += count * 60_000; } };
}

const chats: string[] = [];
function session(messages: LhMessage[]) {
	const chat = chatStore.createChat("Test: assistant check continuation");
	chats.push(chat.id);
	chatStore.saveMessages(chat.id, messages);
	return chat.id;
}
const extend = (chatId: string, messages: LhMessage[]) => chatStore.saveMessages(chatId, [...chatStore.getChat(chatId)!.messages, ...messages]);
afterEach(() => { for (const id of chats.splice(0)) { abortAssistantCheck(id); chatStore.deleteChat(id); } });

/** Two turns, each checked as it settles; `between` runs after the first check. */
async function twoChecks(h: ReturnType<typeof harness>, between: (chatId: string) => void = () => {}) {
	const first = [prose("第一轮")];
	const chatId = session([learner("开始"), ...first]);
	await h.checker.turnSettled(chatId, first.map((message) => message.id));
	between(chatId);
	const second = [prose("第二轮")];
	extend(chatId, [learner("选 B"), ...second]);
	await h.checker.turnSettled(chatId, second.map((message) => message.id));
	assert.equal(h.state.runs.length, 2);
	return { chatId, runs: h.state.runs };
}

describe("the service", () => {
	it("the first check is a fresh prompt; the next one continues it and names where it ends", async () => {
		const h = harness();
		const { runs } = await twoChecks(h, () => h.minutes(3));
		assert.equal(runs[0]!.cachedPrefixLength, undefined);
		assert.ok(runs[0]!.prompt.includes("Earlier conversation (context only):\n\n[LEARNER] 开始"));
		assert.equal(runs[1]!.cachedPrefixLength, runs[0]!.prompt.length);
		assert.ok(runs[1]!.prompt.startsWith(runs[0]!.prompt));
		assert.equal(runs[1]!.prompt.slice(runs[0]!.prompt.length), assistantCheckContinuation({ between: "[LEARNER] 选 B", turn: "[TEACHER] 第二轮", failures: [] }));
	});

	it("a third check continues the second: each prompt is the previous one plus what is new", async () => {
		const h = harness();
		const { chatId, runs } = await twoChecks(h);
		const third = [prose("第三轮")];
		extend(chatId, [learner("懂了"), ...third]);
		h.minutes(10);
		await h.checker.turnSettled(chatId, third.map((message) => message.id));
		assert.equal(runs[2]!.cachedPrefixLength, runs[1]!.prompt.length);
		assert.ok(runs[2]!.prompt.startsWith(runs[1]!.prompt));
		assert.equal(runs[2]!.prompt.match(/\(check this\):/g)!.length, 3);
		assert.ok(runs[2]!.prompt.endsWith("The teacher's next turn (check this):\n\n[TEACHER] 第三轮\n\n---\n\nRender failures recorded for this turn:\n\nNone recorded."));
	});

	it("after the cache lifetime the check starts fresh, and later checks continue that fresh prompt", async () => {
		const h = harness();
		const { chatId, runs } = await twoChecks(h, () => h.minutes(54));
		assert.equal(runs[1]!.cachedPrefixLength, undefined);
		assert.ok(runs[1]!.prompt.startsWith("Session kind: teaching session"));
		assert.ok(runs[1]!.prompt.includes("The teacher's latest turn (check this):\n\n[TEACHER] 第二轮"));
		const third = [prose("第三轮")];
		extend(chatId, [learner("懂了"), ...third]);
		h.minutes(53);
		await h.checker.turnSettled(chatId, third.map((message) => message.id));
		assert.equal(runs[2]!.cachedPrefixLength, runs[1]!.prompt.length);
	});

	it("five-minute cache writes allow four and a half minutes", async () => {
		const within = harness({ steps: () => [shortWrite] });
		assert.notEqual((await twoChecks(within, () => within.minutes(4))).runs[1]!.cachedPrefixLength, undefined);
		const past = harness({ steps: () => [shortWrite] });
		assert.equal((await twoChecks(past, () => past.minutes(5))).runs[1]!.cachedPrefixLength, undefined);
	});

	it("a provider that wrote nothing to a cache gets a fresh prompt every time", async () => {
		const h = harness({ steps: () => [noCache] });
		const { runs } = await twoChecks(h);
		assert.equal(runs[1]!.cachedPrefixLength, undefined);
		assert.ok(runs[1]!.prompt.includes("Earlier conversation (context only):"));
	});

	it("a check whose call failed after writing the cache is still continued; one that wrote nothing is not", async () => {
		let call = 0;
		const wrote = harness({ fail: () => call++ === 0 });
		assert.notEqual((await twoChecks(wrote)).runs[1]!.cachedPrefixLength, undefined);
		let other = 0;
		const nothing = harness({ steps: () => (other === 0 ? [] : [oneHourWrite]), fail: () => other++ === 0 });
		assert.equal((await twoChecks(nothing)).runs[1]!.cachedPrefixLength, undefined);
	});

	it("a continued check that wrote nothing keeps the earlier prompt to continue from", async () => {
		let call = 0;
		const h = harness({ steps: () => (call++ === 1 ? [] : [oneHourWrite]) });
		const { chatId, runs } = await twoChecks(h);
		const third = [prose("第三轮")];
		extend(chatId, [learner("懂了"), ...third]);
		await h.checker.turnSettled(chatId, third.map((message) => message.id));
		assert.equal(runs[2]!.cachedPrefixLength, runs[0]!.prompt.length, "continues the first prompt, not the second");
		assert.ok(runs[2]!.prompt.includes("[TEACHER] 第二轮") && runs[2]!.prompt.includes("[TEACHER] 第三轮"), "what the second check added is context now");
	});

	it("a render failure reported after the turn was checked makes no model call: the cached prompt is left for the next turn", async () => {
		const h = harness();
		const turn = [prose(`看图：\n\n\`\`\`tikz\n${TIKZ}\n\`\`\`\n\n继续。`)];
		const chatId = session([learner("开始"), ...turn]);
		await h.checker.turnSettled(chatId, turn.map((message) => message.id));
		await h.checker.renderFailures(chatId, [failure]);
		assert.equal(h.state.runs.length, 1);
		const next = [prose("下一步。")];
		chatStore.saveMessages(chatId, [...chatStore.getChat(chatId)!.messages, learner("好"), ...next]);
		await h.checker.turnSettled(chatId, next.map((message) => message.id));
		assert.equal(h.state.runs.length, 2);
		assert.notEqual(h.state.runs[1]!.cachedPrefixLength, undefined, "the second review continues the first");
	});

	it("the budget follows the assistant model's context window: over half of it, the check starts fresh", async () => {
		const small = harness({ contextWindow: 60 });
		assert.equal((await twoChecks(small)).runs[1]!.cachedPrefixLength, undefined);
		const large = harness({ contextWindow: 200_000 });
		assert.notEqual((await twoChecks(large)).runs[1]!.cachedPrefixLength, undefined);
	});

	it("a cancelled session's prompt is forgotten", async () => {
		const h = harness();
		const { runs } = await twoChecks(h, (chatId) => { abortAssistantCheck(chatId); });
		assert.equal(runs[1]!.cachedPrefixLength, undefined);
	});
});

// ─── the previous prompt outlasts a restart ──────────────────────────────────

const BASE_DIR = path.join(TMP_DATA, "cache-state", "assistant-check");
const baseFile = (chatId: string) => path.join(BASE_DIR, `${chatId}.json`);
const keptBase = { text: "Session kind: teaching session\n\n第一轮", lastId: "a1", sentAt: 1_000, lifetimeMs: ASSISTANT_CACHE_LONG_MS };

describe("the kept prompt on disk", () => {
	afterEach(() => fs.rmSync(BASE_DIR, { recursive: true, force: true }));

	it("is read back as it was written, one file per session, and is gone once removed", () => {
		const store = createAssistantCheckBaseStore(BASE_DIR);
		assert.equal(store.read("chat_kept"), undefined, "nothing kept yet, no folder yet");
		store.write("chat_kept", keptBase);
		assert.deepEqual(JSON.parse(fs.readFileSync(baseFile("chat_kept"), "utf-8")), { version: 1, ...keptBase });
		assert.deepEqual(createAssistantCheckBaseStore(BASE_DIR).read("chat_kept"), keptBase);
		assert.equal(store.read("chat_other"), undefined);
		store.remove("chat_kept");
		assert.equal(store.read("chat_kept"), undefined);
		store.remove("chat_kept"); // nothing left to remove: no error
	});

	it("a file that is not a kept prompt reads as nothing kept", () => {
		const store = createAssistantCheckBaseStore(BASE_DIR);
		fs.mkdirSync(BASE_DIR, { recursive: true });
		const unusable = [
			"not json", "null",
			JSON.stringify({ version: 2, ...keptBase }),
			JSON.stringify({ version: 1, ...keptBase, text: "" }),
			JSON.stringify({ version: 1, ...keptBase, lastId: 7 }),
			JSON.stringify({ version: 1, ...keptBase, sentAt: "now" }),
			JSON.stringify({ version: 1, ...keptBase, lifetimeMs: 0 }),
		];
		for (const text of unusable) {
			fs.writeFileSync(baseFile("chat_bad"), text);
			assert.equal(store.read("chat_bad"), undefined, text);
		}
	});

	it("only a session id names a file: anything else is refused, and removing it does nothing", () => {
		const store = createAssistantCheckBaseStore(BASE_DIR);
		assert.throws(() => store.write("../chat_escape", keptBase), /Invalid chat id/);
		assert.throws(() => store.read("../chat_escape"), /Invalid chat id/);
		const warn = console.warn;
		console.warn = () => {};
		try { store.remove("../chat_escape"); } finally { console.warn = warn; }
		assert.equal(fs.existsSync(path.join(BASE_DIR, "..", "chat_escape.json")), false);
	});
});

describe("the service after a restart", () => {
	afterEach(() => fs.rmSync(BASE_DIR, { recursive: true, force: true }));

	/** One checked turn, then the app restarts: the checker's memory is gone
	 *  (abortAssistantCheck forgets it and leaves the store alone) and a new
	 *  checker over the same store checks the next turn. */
	async function acrossRestart(opts: { minutes?: number; steps?: () => CallUsage[] } = {}) {
		const store = createAssistantCheckBaseStore(BASE_DIR);
		const before = harness({ baseStore: store, ...(opts.steps ? { steps: opts.steps } : {}) });
		const first = [prose("第一轮")];
		const chatId = session([learner("开始"), ...first]);
		await before.checker.turnSettled(chatId, first.map((message) => message.id));
		abortAssistantCheck(chatId);
		const after = harness({ baseStore: store });
		after.state.time = before.state.time + (opts.minutes ?? 3) * 60_000;
		const second = [prose("第二轮")];
		extend(chatId, [learner("选 B"), ...second]);
		await after.checker.turnSettled(chatId, second.map((message) => message.id));
		return { chatId, store, first: before.state.runs[0]!, second: after.state.runs[0]! };
	}

	it("the first check after a restart continues the prompt kept from before it", async () => {
		const { chatId, store, first, second } = await acrossRestart();
		assert.equal(first.cachedPrefixLength, undefined);
		assert.equal(second.cachedPrefixLength, first.prompt.length);
		assert.ok(second.prompt.startsWith(first.prompt));
		assert.equal(second.prompt.slice(first.prompt.length), assistantCheckContinuation({ between: "[LEARNER] 选 B", turn: "[TEACHER] 第二轮", failures: [] }));
		assert.equal(store.read(chatId)!.text, second.prompt, "the prompt it sent is the one kept now");
	});

	it("the cache lifetime still decides: a restart longer than nine tenths of it starts fresh", async () => {
		const { chatId, store, second } = await acrossRestart({ minutes: 54 });
		assert.equal(second.cachedPrefixLength, undefined);
		assert.ok(second.prompt.startsWith("Session kind: teaching session"));
		assert.equal(store.read(chatId)!.text, second.prompt, "the fresh prompt replaces the kept one");
	});

	it("a check that wrote nothing to a cache keeps nothing, so the check after the restart starts fresh", async () => {
		const { chatId, first, second } = await acrossRestart({ steps: () => [noCache] });
		assert.equal(first.cachedPrefixLength, undefined);
		assert.equal(second.cachedPrefixLength, undefined);
		assert.ok(fs.existsSync(baseFile(chatId)), "the check after the restart did write, and is kept");
	});

	it("a fresh prompt that wrote nothing removes the prompt kept before it", async () => {
		const store = createAssistantCheckBaseStore(BASE_DIR);
		const turn = [prose("第一轮")];
		const chatId = session([learner("开始"), ...turn]);
		store.write(chatId, { ...keptBase, lastId: turn[0]!.id, sentAt: Date.parse("2026-12-05T08:00:00.000Z") }); // two hours old
		const h = harness({ baseStore: store, steps: () => [noCache] });
		await h.checker.turnSettled(chatId, turn.map((message) => message.id));
		assert.equal(h.state.runs[0]!.cachedPrefixLength, undefined);
		assert.equal(fs.existsSync(baseFile(chatId)), false);
	});

	it("a kept prompt whose last message is no longer in the session is not continued", async () => {
		const store = createAssistantCheckBaseStore(BASE_DIR);
		const turn = [prose("第一轮")];
		const chatId = session([learner("开始"), ...turn]);
		store.write(chatId, { ...keptBase, lastId: "gone", sentAt: Date.parse("2026-12-05T09:59:00.000Z") });
		const h = harness({ baseStore: store });
		await h.checker.turnSettled(chatId, turn.map((message) => message.id));
		assert.equal(h.state.runs[0]!.cachedPrefixLength, undefined);
		assert.equal(store.read(chatId)!.text, h.state.runs[0]!.prompt);
	});

	it("a session forgotten while its check runs keeps nothing", async () => {
		const store = createAssistantCheckBaseStore(BASE_DIR);
		const turn = [prose("第一轮")];
		const chatId = session([learner("开始"), ...turn]);
		// What deleting a session does (server/chats.ts): forget it, remove its kept prompt.
		const h = harness({ baseStore: store, during: () => { abortAssistantCheck(chatId); store.remove(chatId); } });
		await h.checker.turnSettled(chatId, turn.map((message) => message.id));
		assert.equal(h.state.runs.length, 1);
		assert.equal(fs.existsSync(baseFile(chatId)), false);
	});

	it("a store that fails is reported and the check goes on from memory", async () => {
		const failing: AssistantCheckBaseStore = {
			read: () => { throw new Error("disk unreadable"); },
			write: () => { throw new Error("disk full"); },
			remove: () => {},
		};
		const errors: unknown[][] = [];
		const error = console.error;
		console.error = (...args: unknown[]) => { errors.push(args); };
		let runs: TeachingAssistantRun[];
		try { runs = (await twoChecks(harness({ baseStore: failing }))).runs; }
		finally { console.error = error; }
		assert.equal(runs[1]!.cachedPrefixLength, runs[0]!.prompt.length, "the prompt in memory is still continued");
		assert.equal(errors.filter(([line]) => String(line).includes("kept prompt could not be read")).length, 1, "looked up once per session");
		assert.equal(errors.filter(([line]) => String(line).includes("prompt could not be kept")).length, 2);
	});
});
