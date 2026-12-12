/**
 * Fast-mode pricing (owner, 2026-12-11): every call records the speed it was
 * sent at, and its cost is read at that speed's official price as of the
 * record's date. Anthropic fast is 2× on the models with a fast price; OpenAI
 * Fast is 2× (GPT-5.5 2.5×), Ultrafast 6×, except GPT-6.2 Astra and Sol at 3×
 * through 2027-02-28 (Pacific time).
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { AssistantMessage, Usage } from "@earendil-works/pi-ai";
import { AssistantMessageEventStream } from "@earendil-works/pi-ai/utils/event-stream";
import { OPENAI_ULTRAFAST_PROMOTION_ENDS, speedPriceMultiplier, usageSpeed } from "../src/core/fast-mode.ts";
import { callUsageSteps, jobUsageSteps } from "../src/core/fallback-usage.ts";
import { accumulateJobUsage } from "../src/core/contracts/jobs.ts";
import { callCost, jobCost, sessionCost } from "../src/server/pricing.ts";
import { withUsageSpeed } from "../src/agent/models.ts";

const BEFORE = Date.parse("2026-12-11T00:00:00Z");
const usage = (extra: Record<string, unknown> = {}): Usage => ({
	input: 1000, output: 500, cacheRead: 2000, cacheWrite: 0, cacheWrite1h: 0, totalTokens: 3500, reasoning: 0,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }, ...extra,
}) as Usage;
const step = { inputTokens: 1000, outputTokens: 500, cacheReadTokens: 2000, cacheWriteTokens: 0, cacheWrite1hTokens: 0, reasoningTokens: 0 };
const close = (actual: number | null, expected: number) => assert.ok(actual !== null && Math.abs(actual - expected) < 1e-12, `${actual} ≠ ${expected}`);

describe("speedPriceMultiplier", () => {
	it("Anthropic fast is 2× on the models with a fast price, 1× elsewhere", () => {
		for (const id of ["claude-opus-5-5", "claude-fable-5-2", "claude-mythos-5-2", "claude-opus-5"]) assert.equal(speedPriceMultiplier("anthropic", id, "fast", BEFORE), 2, id);
		assert.equal(speedPriceMultiplier("anthropic", "claude-opus-4-8", "fast", BEFORE), 1);
		assert.equal(speedPriceMultiplier("anthropic", "claude-sonnet-5-5", "fast", BEFORE), 1);
		assert.equal(speedPriceMultiplier("google", "gemini-4-pro", "fast", BEFORE), 1);
	});

	it("OpenAI Fast is 2×, GPT-5.5 2.5×, on the API and the ChatGPT route alike", () => {
		assert.equal(speedPriceMultiplier("openai", "gpt-6.2-sol", "fast", BEFORE), 2);
		assert.equal(speedPriceMultiplier("openai-codex", "gpt-6-luna", "fast", BEFORE), 2);
		assert.equal(speedPriceMultiplier("openai", "gpt-5.5", "fast", BEFORE), 2.5);
	});

	it("OpenAI Ultrafast is 6×, GPT-6.2 Astra and Sol 3× until 2027-03-01 08:00 UTC", () => {
		assert.equal(speedPriceMultiplier("openai", "gpt-6-astra", "ultrafast", BEFORE), 6);
		assert.equal(speedPriceMultiplier("openai", "gpt-6.1-sol", "ultrafast", BEFORE), 6);
		for (const id of ["gpt-6.2-astra", "gpt-6.2-sol"]) {
			assert.equal(speedPriceMultiplier("openai", id, "ultrafast", BEFORE), 3, id);
			assert.equal(speedPriceMultiplier("openai", id, "ultrafast", OPENAI_ULTRAFAST_PROMOTION_ENDS - 1), 3, id);
			assert.equal(speedPriceMultiplier("openai", id, "ultrafast", OPENAI_ULTRAFAST_PROMOTION_ENDS), 6, id);
		}
		assert.equal(OPENAI_ULTRAFAST_PROMOTION_ENDS, Date.parse("2027-02-28T23:59:59-08:00") + 1000);
	});
});

describe("the speed rides on the saved usage", () => {
	it("usageSpeed reads only a known speed", () => {
		assert.equal(usageSpeed(usage({ lhSpeed: "ultrafast" })), "ultrafast");
		assert.equal(usageSpeed(usage({ lhSpeed: "warp" })), undefined);
		assert.equal(usageSpeed(usage()), undefined);
	});

	it("turn steps and job calls carry it; standard calls stay without it", () => {
		assert.equal(callUsageSteps(usage({ lhSpeed: "fast" }), "anthropic:claude-opus-5-5")[0]?.speed, "fast");
		assert.equal("speed" in callUsageSteps(usage(), "anthropic:claude-opus-5-5")[0]!, false);
		const job = jobUsageSteps(usage({ lhSpeed: "ultrafast" }), "openai:gpt-6.2-sol")
			.reduce((total, s) => accumulateJobUsage(total, "openai:gpt-6.2-sol", s), undefined as ReturnType<typeof accumulateJobUsage> | undefined);
		assert.equal(job?.calls?.[0]?.speed, "ultrafast");
		assert.equal(job?.lastStep?.speed, "ultrafast");
	});

	it("the engine stream tags a finished or failed answer with the speed it was sent at", async () => {
		const answer = (stopReason: "stop" | "error"): AssistantMessage => ({ role: "assistant", api: "openai-responses", provider: "openai", model: "gpt-6.2-sol", content: [], stopReason, timestamp: Date.now(), usage: usage() });
		for (const kind of ["done", "error"] as const) {
			const source = new AssistantMessageEventStream();
			const tagged = withUsageSpeed(source, "ultrafast");
			const message = answer(kind === "done" ? "stop" : "error");
			source.push(kind === "done" ? { type: "done", reason: "stop", message } : { type: "error", reason: "error", error: message });
			source.end();
			assert.equal(usageSpeed((await tagged.result()).usage), "ultrafast", kind);
		}
		const plain = new AssistantMessageEventStream();
		assert.equal(withUsageSpeed(plain, undefined), plain);
	});
});

describe("cost at the recorded speed", () => {
	it("an Anthropic fast call costs 2× on every token, Claude Code too", () => {
		const standard = callCost(step, "anthropic:claude-opus-5-5")!;
		close(standard, (1000 * 4 + 500 * 20 + 2000 * 0.2) / 1e6);
		close(callCost({ ...step, speed: "fast" }, "anthropic:claude-opus-5-5"), 2 * standard);
		close(callCost({ ...step, speed: "fast" }, "claude-code:claude-opus-5-5"), 2 * standard);
		// No fast price: Opus 4.8 stays at its standard price.
		close(callCost({ ...step, speed: "fast" }, "anthropic:claude-opus-4-8"), callCost(step, "anthropic:claude-opus-4-8")!);
	});

	it("an OpenAI Ultrafast call is priced by the date it was made", () => {
		const standard = callCost(step, "openai:gpt-6.2-sol")!;
		close(callCost({ ...step, speed: "fast" }, "chatgpt:gpt-6.2-sol", "2026-12-11T10:00:00Z"), 2 * standard);
		close(callCost({ ...step, speed: "ultrafast" }, "chatgpt:gpt-6.2-sol", "2026-12-11T10:00:00Z"), 3 * standard);
		close(callCost({ ...step, speed: "ultrafast" }, "openai:gpt-6.2-sol", "2027-03-01T09:00:00Z"), 6 * standard);
		close(callCost({ ...step, speed: "ultrafast" }, "openai:gpt-6-astra", "2026-12-11T10:00:00Z"), 6 * callCost(step, "openai:gpt-6-astra")!);
	});

	it("session and job totals pass their record's date", () => {
		const standard = callCost(step, "openai:gpt-6.2-sol")!;
		const turn = (at: string) => ({ id: at, messageId: "m", at, model: "openai:gpt-6.2-sol", steps: [{ ...step, speed: "ultrafast" as const }] });
		const pricing = sessionCost({ turns: [turn("2026-12-11T10:00:00Z"), turn("2027-03-02T10:00:00Z")] });
		close(pricing.turnCosts["2026-12-11T10:00:00Z"]!, 3 * standard);
		close(pricing.turnCosts["2027-03-02T10:00:00Z"]!, 6 * standard);
		const usageTotals = accumulateJobUsage(undefined, "openai:gpt-6.2-sol", { inputTokens: 1000, outputTokens: 500, inputTokenDetails: { cacheReadTokens: 2000, cacheWriteTokens: 0, cacheWrite1hTokens: 0 }, outputTokenDetails: { reasoningTokens: 0 }, speed: "ultrafast" });
		close(jobCost({ usage: usageTotals, createdAt: "2026-12-11T10:00:00Z" }), 3 * standard);
	});
});
