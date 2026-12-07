import React from "react";
(globalThis as Record<string, unknown>).React = React;
import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { antigravityUsageGroups } from "../components/settings/antigravity-status.tsx";
import { settingsStrings } from "../components/settings/strings.ts";
import { OnlineDot, RefreshIcon, UsageMeters, usageTier } from "../components/settings/usage-meters.tsx";
import type { SubscriptionUsageWindow } from "../src/core/contracts/subscriptions.ts";

const SAMPLE_USAGE: SubscriptionUsageWindow[] = [
	{ label: "Gemini Models", kind: "week", utilization: 12, resetsAt: "2026-12-14T02:05:54.000Z" },
	{ label: "Gemini Models", kind: "session", utilization: 4, resetsAt: "2026-12-07T19:26:20.000Z" },
	{ label: "Claude and GPT models", kind: "week", utilization: 0, resetsAt: null },
	{ label: "Claude and GPT models", kind: "session", utilization: 0, resetsAt: null },
	{ label: "Experimental Models", kind: "week", utilization: 50, resetsAt: null },
];

test("antigravityUsageGroups aligns window labels and session-first ordering with Claude in Chinese", () => {
	const groups = antigravityUsageGroups(SAMPLE_USAGE, settingsStrings("zh"));
	assert.deepEqual(groups.map((g) => g.name), ["Gemini 模型", "Claude 与 GPT 模型", "Experimental Models"]);
	assert.deepEqual(groups[0]!.windows.map((w) => [w.kind, w.label, w.utilization]), [
		["session", "当前时段", 4],
		["week", "本周", 12],
	]);
	assert.deepEqual(groups[1]!.windows.map((w) => [w.kind, w.label]), [
		["session", "当前时段"],
		["week", "本周"],
	]);
	assert.deepEqual(groups[2]!.windows.map((w) => [w.kind, w.label]), [
		["week", "本周"],
	]);
});

test("antigravityUsageGroups aligns window labels and localized group headings in English", () => {
	const groups = antigravityUsageGroups(SAMPLE_USAGE, settingsStrings("en"));
	assert.deepEqual(groups.map((g) => g.name), ["Gemini Models", "Claude & GPT Models", "Experimental Models"]);
	assert.deepEqual(groups[0]!.windows.map((w) => [w.kind, w.label]), [
		["session", "Current session"],
		["week", "This week"],
	]);
});

test("usageTier classifies utilization into low (<65), mid (65-89), and high (>=90) tiers", () => {
	assert.equal(usageTier(null), "low");
	assert.equal(usageTier(0), "low");
	assert.equal(usageTier(64), "low");
	assert.equal(usageTier(65), "mid");
	assert.equal(usageTier(77), "mid");
	assert.equal(usageTier(89), "mid");
	assert.equal(usageTier(90), "high");
	assert.equal(usageTier(100), "high");
});

test("UsageMeters renders semantic tiers, GPU transform ratios, and staggered delays", () => {
	const html = renderToStaticMarkup(<UsageMeters staggerOffset={1} windows={[
		{ label: "Current session", kind: "session", utilization: 26, resetsAt: null },
		{ label: "This week", kind: "week", utilization: 77, resetsAt: null },
		{ label: "Extra", utilization: 95, resetsAt: null },
	]} />);
	assert.match(html, /data-testid="usage-meter" data-tier="low"/);
	assert.match(html, /data-testid="usage-meter" data-tier="mid"/);
	assert.match(html, /data-testid="usage-meter" data-tier="high"/);
	assert.match(html, /text-warning/);
	assert.match(html, /text-error/);
	assert.match(html, /--lh-usage-ratio:0\.26;--lh-usage-delay:40ms/);
	assert.match(html, /--lh-usage-ratio:0\.77;--lh-usage-delay:80ms/);
	assert.match(html, /--lh-usage-ratio:0\.95;--lh-usage-delay:120ms/);
});

test("OnlineDot and RefreshIcon expose status and spinning attributes", () => {
	const dot = renderToStaticMarkup(<OnlineDot />);
	assert.match(dot, /data-testid="online-dot"/);
	assert.match(dot, /lh-online-dot/);
	const idle = renderToStaticMarkup(<RefreshIcon />);
	assert.doesNotMatch(idle, /data-spinning="true"/);
	const spinning = renderToStaticMarkup(<RefreshIcon spinning />);
	assert.match(spinning, /data-spinning="true"/);
});

test("version labels omit meets-minimum boilerplate in both locales", () => {
	assert.equal(settingsStrings("zh").ccMeets("1.5.25", true), "1.5.25");
	assert.equal(settingsStrings("zh").ccMeets("2.1.333", false), "版本 2.1.333");
	assert.equal(settingsStrings("en").ccMeets("1.5.25", true), "1.5.25");
	assert.equal(settingsStrings("en").ccMeets("2.1.333", false), "Version 2.1.333");
});
