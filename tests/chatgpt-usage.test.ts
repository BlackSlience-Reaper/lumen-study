import { test } from "node:test";
import assert from "node:assert/strict";
import { callCost, sessionCost, turnCost, jobCost } from "../src/server/pricing.ts";
import { graphCostSummary as foldGraphCostSummary, type CostSummaryInput } from "../src/core/cost-summary.ts";
const graphCostSummary = (input: CostSummaryInput) => foldGraphCostSummary(input, callCost);
import type { TurnUsage } from "../src/core/contracts.ts";
import { costLabel } from "../components/usage-format.ts";
const step = { inputTokens: 1000, outputTokens: 100, cacheReadTokens: undefined, cacheWriteTokens: undefined, reasoningTokens: undefined };
const turn = (model: string, steps = [step]): TurnUsage => ({ id: "scratch-turn", messageId: "scratch-message", at: "2026-10-19T00:00:00Z", model, steps });

test("ChatGPT plan usage is priced at the OpenAI API's rates for the same model (owner, 2026-12-08)", () => {
	const plan = turn("chatgpt:gpt-5");
	const api = callCost(step, "openai:gpt-5");
	assert(api !== null && api > 0);
	assert.equal(callCost(step, plan.model), api);
	assert.equal(turnCost(plan), api);
	assert.equal(turnCost(turn(plan.model, [])), null, "no steps is still no price");
	assert.equal(jobCost({ usage: { model: plan.model, ...step, steps: 1 } }), api);
	assert.deepEqual(sessionCost({ turns: [plan] }), { cost: api, unpriced: 0, turnCosts: { "scratch-turn": api }, modelCosts: [{ model: "chatgpt:gpt-5", cost: api }] });
	const mixed = sessionCost({ turns: [plan, turn("openai:gpt-5"), turn("unknown:missing")] });
	assert.equal(mixed.cost, 2 * api); assert.equal(mixed.unpriced, 1);
	assert.equal(costLabel(null), "—");
	assert.match(costLabel(mixed.cost), /^\$[\d.]+$/, "dollars only, no plan name appended");
});

test("graph extraction and audit price ChatGPT stages like any API stage", () => {
	const api = callCost(step, "openai:gpt-5")!;
	const base = { startedAt: 1, at: "2026-10-19T00:00:00Z", durationMs: 1, stages: { extractor: { model: "chatgpt:gpt-5", steps: [step] }, auditor: { model: "chatgpt:gpt-5", steps: [] } } };
	const plan = graphCostSummary({ chats: [{ title: "Scratch", extractions: [base] }], sources: [] });
	assert.equal(plan.totalDollars, api);
	assert.equal(plan.stages.extraction.unpricedRuns, 0); assert.equal(plan.stages.audit.unpricedRuns, 1, "a stage with no steps has no price");
	assert.equal(plan.runs[0]!.dollars, api); assert.equal(plan.unpricedRuns, 0);
	for (const reverse of [false, true]) {
		const stages = [{ model: "chatgpt:gpt-5", steps: [step] }, { model: "unknown:not-priced", steps: [step] }];
		if (reverse) stages.reverse();
		const unknown = graphCostSummary({ chats: [{ title: "Scratch", extractions: [{ ...base, stages: { extractor: stages[0]!, auditor: stages[1]! } }] }], sources: [] });
		assert.equal(unknown.unpricedRuns, 0); assert.equal(unknown.runs[0]!.dollars, api);
		assert.equal(unknown.stages.extraction.unpricedRuns + unknown.stages.audit.unpricedRuns, 1);
	}
	const capped = graphCostSummary({ recentCap: 0, chats: [{ title: "Scratch", extractions: [{ ...base, stages: { extractor: { model: "unknown:model", steps: [step] }, auditor: { model: "unknown:model", steps: [step] } } }] }], sources: [] });
	assert.equal(capped.runs.length, 0); assert.equal(capped.unpricedRuns, 1);
});
