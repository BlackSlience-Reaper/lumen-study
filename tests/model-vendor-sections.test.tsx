/**
 * The model picker's vendor sections (owner, 2026-12-08): each model sits
 * under its maker whatever route serves it; sections run Anthropic, OpenAI,
 * Google, xAI, then the rest A–Z; while searching the sections stay and the
 * one holding the best match comes first, so Enter still picks it.
 */
import React, { act } from "react";
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { compareVendors, modelVendor } from "../components/model-vendor.ts";
import { SearchMenuList } from "../components/settings/search-menu-list.tsx";

const dom = parseHTML("<html><body></body></html>");
Object.assign(globalThis, { React, window: dom.window, document: dom.document, Element: dom.window.Element,
	HTMLElement: dom.window.HTMLElement, HTMLInputElement: dom.window.HTMLInputElement, Event: dom.window.Event,
	CustomEvent: dom.window.CustomEvent, IS_REACT_ACT_ENVIRONMENT: true });
dom.window.HTMLElement.prototype.scrollIntoView = () => {};
// React feature-detects the input event on the document (linkedom lacks the property).
Object.assign(dom.document, { oninput: null });
// Loaded after the DOM globals: react-dom detects input-event support when it loads.
const { createRoot } = await import("react-dom/client");

type M = { provider: string; id: string };
const models: M[] = [
	{ provider: "openrouter", id: "meta-llama/llama-4" },
	{ provider: "xai", id: "grok-4.6" },
	{ provider: "google", id: "gemini-4-neon" },
	{ provider: "antigravity", id: "claude-opus-5-5" },
	{ provider: "anthropic", id: "claude-fable-5-2" },
	{ provider: "chatgpt", id: "gpt-5.6-sol" },
	{ provider: "github-copilot-subscription", id: "claude-fable-5.1" },
	{ provider: "openrouter", id: "anthropic/claude-fable-5" },
	{ provider: "custom", id: "local-model" },
	{ provider: "anthropic", id: "claude-fable-5" },
];

test("each model is filed under its maker, whatever route serves it", () => {
	const label = (m: M) => modelVendor(m).label;
	assert.deepEqual(models.map(label), ["OpenRouter", "xAI", "Google", "Anthropic", "Anthropic", "OpenAI", "Anthropic", "Anthropic", "Custom endpoint", "Anthropic"]);
	assert.equal(label({ provider: "openai", id: "o3" }), "OpenAI");
	assert.equal(label({ provider: "github-copilot-subscription", id: "unknown-model" }), "GitHub Copilot");
	assert.equal(label({ provider: "antigravity", id: "something-new" }), "Antigravity");
	const order = [...new Map(models.map((m) => [modelVendor(m).key, modelVendor(m)])).values()].sort(compareVendors).map((v) => v.label);
	assert.deepEqual(order, ["Anthropic", "OpenAI", "Google", "xAI", "Custom endpoint", "OpenRouter"]);
});

test("the menu shows vendor headings; searching keeps them, best-matching section first", async () => {
	const host = document.createElement("div"); document.body.append(host);
	const root = createRoot(host);
	const picked: M[] = [];
	const rows = () => [...host.querySelectorAll('[data-testid="list"] > li')].map((li) =>
		li.getAttribute("role") === "presentation" ? `# ${li.textContent}` : li.textContent ?? "");
	try {
		await act(async () => root.render(<SearchMenuList<M, ReturnType<typeof modelVendor>>
			items={models} itemKey={(m) => `${m.provider}/${m.id}`} searchTerms={(m) => [m.provider, m.id]}
			compare={(a, b) => a.id.localeCompare(b.id)} section={modelVendor} compareSections={compareVendors}
			isSelected={() => false} onPick={(m) => picked.push(m)} renderItem={(m) => `${m.id} · ${m.provider}`}
			searchTestid="search" listTestid="list" optionTestid={(m) => `option-${m.id}`} placeholder="Search" empty="None" />));
		assert.deepEqual(rows(), [
			"# Anthropic", "anthropic/claude-fable-5 · openrouter", "claude-fable-5 · anthropic", "claude-fable-5-2 · anthropic", "claude-fable-5.1 · github-copilot-subscription", "claude-opus-5-5 · antigravity",
			"# OpenAI", "gpt-5.6-sol · chatgpt",
			"# Google", "gemini-4-neon · google",
			"# xAI", "grok-4.6 · xai",
			"# Custom endpoint", "local-model · custom",
			"# OpenRouter", "meta-llama/llama-4 · openrouter",
		]);
		const input = host.querySelector<HTMLInputElement>('[data-testid="search"]')!;
		await act(async () => {
			Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!.call(input, "grok");
			input.dispatchEvent(new window.Event("input", { bubbles: true }));
		});
		assert.equal(rows()[0], "# xAI", "the section holding the best match leads while searching");
		assert.equal(rows()[1], "grok-4.6 · xai");
		await act(async () => {
			const event = new window.Event("keydown", { bubbles: true, cancelable: true });
			Object.assign(event, { key: "Enter" });
			input.dispatchEvent(event);
		});
		assert.deepEqual(picked, [{ provider: "xai", id: "grok-4.6" }], "Enter picks the best match");
	} finally {
		await act(async () => root.unmount());
		host.remove();
	}
});
