import React from "react";
(globalThis as Record<string, unknown>).React = React;
import assert from "node:assert/strict";
import test from "node:test";
import { renderWithInteractionLayers as renderToStaticMarkup } from "./interaction-layer-render.tsx";
import { subscriptionLabel, subscriptionLabels, isSubscriptionModel, type TurnUsage } from "../src/core/index.ts";
import { sessionCost, callCost } from "../src/server/pricing.ts";
import { graphCostSummary } from "../src/core/cost-summary.ts";
import { costLabel } from "../components/usage-format.ts";
import { StatsBar } from "../components/stats-bar.tsx";
import { AppearanceProvider } from "../components/settings/appearance.tsx";
import { DEFAULT_THEME } from "../src/core/themes.ts";

// The usage numbers show only with Settings → Appearance → usage metrics on
// (finals-week plan #10: off by default).
const Telemetry = ({ children }: { children: React.ReactNode }) => <AppearanceProvider initialAppearance={{ showTelemetry: true }} initialTheme={DEFAULT_THEME}>{children}</AppearanceProvider>;
import { ModelMenuList } from "../components/settings/model-menu.tsx";
import { toModelDto } from "../src/server/model-catalog.ts";
import { piModels } from "../src/agent/models.ts";
const step = { inputTokens: 1000, outputTokens: 100, cacheReadTokens: undefined, cacheWriteTokens: undefined, reasoningTokens: undefined };
const turn = (model: string, id: string): TurnUsage => ({ id, messageId: id, at: "2026-10-24T00:00:00Z", model, steps: [step] });

test("only explicit subscription route IDs count as subscription use; names stay compact and unique", () => {
	assert.equal(subscriptionLabel("chatgpt:gpt-5"), "ChatGPT");
	assert.equal(subscriptionLabel("github-copilot-subscription:fixture"), "GitHub Copilot");
	assert.equal(subscriptionLabel("xai-subscription:grok"), "Grok");
	for (const model of ["openai:gpt-5", "xai:grok", "github-copilot:fixture", "meta:muse", "radius:any", "kimi-coding:any"]) assert(!isSubscriptionModel(model));
	assert.deepEqual(subscriptionLabels(["chatgpt:a", "xai-subscription:b", "chatgpt:c", "github-copilot-subscription:d"]), ["ChatGPT", "Grok", "GitHub Copilot"]);
	assert.equal(costLabel(0.12, (n) => `$${n.toFixed(2)}`), "$0.12");
	assert.equal(costLabel(null), "—");
});
test("every subscription route is priced at its API twin's rates, cache reads at the cache rate (owner, 2026-12-08)", () => {
	const cached = { ...step, cacheReadTokens: 50_000 };
	const twins: [string, string][] = [
		["chatgpt:gpt-5", "openai:gpt-5"],
		["github-copilot-subscription:grok-4.7", "github-copilot:grok-4.7"],
		["xai-subscription:grok-4.6", "xai:grok-4.6"],
		["antigravity:gemini-4-neon-high", "google:gemini-4-neon"],
		["antigravity:gemini-4-neon", "google:gemini-4-neon"],
		["antigravity:claude-opus-5-5-thinking", "anthropic:claude-opus-5-5"],
	];
	for (const [plan, api] of twins) {
		const dollars = callCost(cached, api);
		assert(dollars !== null && dollars > 0, api);
		assert.equal(callCost(cached, plan), dollars, plan);
	}
	const rates = piModels().getModel("google", "gemini-4-neon")!.cost;
	const expected = (step.inputTokens * rates.input + step.outputTokens * rates.output + cached.cacheReadTokens * rates.cacheRead) / 1e6;
	assert.ok(Math.abs(callCost(cached, "antigravity:gemini-4-neon-high")! - expected) < 1e-12);
	assert.equal(callCost(step, "antigravity:no-such-model"), null, "no API twin stays unpriced");
});
test("mixed session pricing sums every route's dollars and shows no plan label", () => {
	const turns = [turn("github-copilot-subscription:grok-4.7", "copilot"), turn("xai-subscription:grok-4.6", "grok"), turn("chatgpt:gpt-5", "chatgpt"), turn("antigravity:gemini-4-neon-high", "agy"), turn("openai:gpt-5", "api")];
	const pricing = sessionCost({ turns });
	assert.equal(pricing.unpriced, 0);
	const sum = ["github-copilot:grok-4.7", "xai:grok-4.6", "openai:gpt-5", "google:gemini-4-neon", "openai:gpt-5"].reduce((total, model) => total + callCost(step, model)!, 0);
	assert.ok(Math.abs(pricing.cost - sum) < 1e-12);
	assert(pricing.modelCosts.every((row) => row.cost !== null && row.cost > 0));
	const html = renderToStaticMarkup(<Telemetry><StatsBar turns={turns} pricing={pricing} /></Telemetry>);
	assert.match(html, /data-testid="stats-cost">\$[\d.]+<\/span>/);
	for (const label of ["+ GitHub Copilot", "+ Grok", "+ ChatGPT", "+ Antigravity"]) assert(!html.includes(label), label);
});
test("graph stage/recent aggregates price subscription stages at API rates", () => {
	const summary = graphCostSummary({ chats: [{ title: "Fixture", extractions: [{ startedAt: 1, at: "2026-10-24T00:00:00Z", durationMs: 1, stages: { extractor: { model: "github-copilot-subscription:grok-4.7", steps: [step] }, auditor: { model: "xai-subscription:grok-4.6", steps: [step] } } }] }], sources: [] }, callCost);
	const dollars = callCost(step, "github-copilot:grok-4.7")! + callCost(step, "xai:grok-4.6")!;
	assert.ok(Math.abs(summary.totalDollars - dollars) < 1e-12); assert.equal(summary.unpricedRuns, 0);
	assert.ok(Math.abs(summary.runs[0]!.dollars! - dollars) < 1e-12);
});
test("model menu keeps the subscription route label and shows the API twin's prices", () => {
	const native = piModels().getModel("xai", "grok-4.6")!;
	const dto = toModelDto({ ...native, provider: "xai-subscription", cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } });
	const { input, output, cacheRead, cacheWrite } = native.cost;
	assert.deepEqual(dto.cost, { input, output, cacheRead, cacheWrite });
	const html = renderToStaticMarkup(<ModelMenuList models={[dto]} effectiveId={undefined} onPick={() => {}} />);
	assert(html.includes("Grok (subscription)")); assert(html.includes("USD per 1M"));
});
