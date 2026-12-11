/**
 * The quick model menu views one provider at a time (owner, 2026-12-08):
 * its rows are that provider's newest model per family (one row per family
 * whatever route serves it, the maker's own route first, newest version
 * first and the priciest first within a version (owner, 2026-12-11), at most
 * four, plus the model in use), More models lists only that provider, and
 * More providers switches which provider the menu views.
 */
import React, { act, useRef } from "react";
import assert from "node:assert/strict";
import { after, afterEach, test } from "node:test";
import { parseHTML } from "linkedom";
import { installModalDom } from "./modal-dom.ts";
import { modelFamily, vendorTopModels } from "../components/model-vendor.ts";
import type { ModelCatalogEntry } from "../src/core/index.ts";

const dom = parseHTML("<html><body></body></html>");
Object.assign(globalThis, {
	React, window: dom.window, document: dom.document, Element: dom.window.Element,
	HTMLElement: dom.window.HTMLElement, HTMLInputElement: dom.window.HTMLInputElement, HTMLTextAreaElement: dom.window.HTMLTextAreaElement,
	CustomEvent: dom.window.CustomEvent, IS_REACT_ACT_ENVIRONMENT: true,
});
after(installModalDom(dom));
dom.window.HTMLElement.prototype.scrollIntoView = () => {};
// The shared shortlist store reads the settings record once per window.
globalThis.fetch = (async () => Response.json({ settings: null })) as typeof fetch;
// Loaded after the DOM globals: react-dom detects input-event support when it loads.
const { createRoot } = await import("react-dom/client");
const { InteractionLayersProvider } = await import("../components/interaction-layers.tsx");
const { ModelQuickMenu } = await import("../components/model-quick-menu.tsx");

const entry = (provider: string, id: string, output: number | null): ModelCatalogEntry => ({
	id, provider, name: id, input: ["text"], reasoning: true, supportedLevels: ["low", "high"],
	cost: output === null ? null : { input: output / 5, output, cacheRead: 0, cacheWrite: 0 },
	contextWindow: 200000, maxTokens: 32000,
});

test("family and version come from the id; dates, tags and later numbers are not the version", () => {
	const read = (id: string) => { const f = modelFamily(id); return `${f.family} ${f.version.join(".")}${f.stable ? "" : " (unstable)"}`; };
	assert.equal(read("claude-opus-5-5"), "claude-opus 5.5");
	assert.equal(read("claude-fable-5.1"), "claude-fable 5.1");
	assert.equal(read("claude-3-5-sonnet-20241022"), "claude-sonnet 3.5");
	assert.equal(read("claude-sonnet-4-5-latest"), "claude-sonnet 4.5");
	assert.equal(read("anthropic/claude-haiku-5-5"), "claude-haiku 5.5");
	assert.equal(read("gemini-2.5-flash-lite"), "gemini-flash-lite 2.5");
	assert.equal(read("gemini-2.5-pro-preview-05-06"), "gemini-pro 2.5 (unstable)");
	assert.equal(read("gpt-5.6-sol"), "gpt-sol 5.6");
	assert.equal(read("gpt-4-0125-preview"), "gpt 4 (unstable)");
	assert.equal(read("o3"), "o 3");
	assert.equal(read("o4-mini"), "o-mini 4");
	assert.equal(read("llama-3.1-70b"), "llama-70b 3.1");
});

test("top models: newest per family, one route each (the maker's own first), newest version first then priciest, at most four", () => {
	const models = [
		entry("github-copilot-subscription", "claude-opus-5-5", null),
		entry("anthropic", "claude-opus-5-1", 25),
		entry("anthropic", "claude-opus-5-5", 25),
		entry("anthropic", "claude-haiku-5-5", 5),
		entry("anthropic", "claude-haiku-4-5", 5),
		entry("antigravity", "claude-sonnet-5-5", 15),
		entry("anthropic", "claude-fable-5-2", 80),
		entry("anthropic", "claude-mini-1", 1),
		entry("openai", "gpt-5.6", 10),
	];
	const top = vendorTopModels(models, "anthropic").map((m) => `${m.provider}:${m.id}`);
	// The 5.5 families by price, then fable 5.2 although it costs the most.
	assert.deepEqual(top, [
		"anthropic:claude-opus-5-5",
		"antigravity:claude-sonnet-5-5",
		"anthropic:claude-haiku-5-5",
		"anthropic:claude-fable-5-2",
	]);
	assert.equal(vendorTopModels(models, "anthropic", 10).length, 5, "every family is a candidate before the cap");
	assert.deepEqual(vendorTopModels(models, "openai").map((m) => m.id), ["gpt-5.6"]);
	// A stable release beats a preview of the same version.
	assert.deepEqual(vendorTopModels([entry("google", "gemini-3-pro-preview", 12), entry("google", "gemini-3-pro", 12)], "google").map((m) => m.id), ["gemini-3-pro"]);
});

const catalog = [
	entry("anthropic", "claude-fable-5-2", 80),
	entry("anthropic", "claude-opus-5-5", 25),
	entry("anthropic", "claude-sonnet-5-5", 15),
	entry("anthropic", "claude-haiku-5-5", 5),
	entry("anthropic", "claude-opus-4-1", 75),
	entry("openai", "gpt-5.6", 10),
	entry("openai", "gpt-5.6-mini", 2),
	entry("google", "gemini-3-pro", 12),
];

let root: ReturnType<typeof createRoot> | undefined;
let host: HTMLDivElement | undefined;
afterEach(async () => { await act(async () => root?.unmount()); host?.remove(); root = undefined; host = undefined; });

function Harness({ effectiveId, effectiveProvider, picked }: { effectiveId: string; effectiveProvider: string; picked: ModelCatalogEntry[] }) {
	const anchor = useRef<HTMLDivElement>(null);
	return <div ref={anchor}>
		<ModelQuickMenu
			anchorRef={anchor} models={catalog} effectiveId={effectiveId} effectiveProvider={effectiveProvider}
			effectiveLevel="high" levels={["low", "high"]} levelsEmpty="none" error={null}
			onPickModel={(m) => picked.push(m)} onPickLevel={() => {}}
			fastMode={false} fastModeAvailable={false} onToggleFastMode={() => {}} onClose={() => {}}
		/>
	</div>;
}
async function open(effectiveId: string, effectiveProvider = "anthropic") {
	const picked: ModelCatalogEntry[] = [];
	host = document.createElement("div"); document.body.append(host); root = createRoot(host);
	await act(async () => root!.render(<InteractionLayersProvider><Harness effectiveId={effectiveId} effectiveProvider={effectiveProvider} picked={picked} /></InteractionLayersProvider>));
	return picked;
}
const el = (testid: string) => { const e = document.querySelector<HTMLElement>(`[data-testid="${testid}"]`); assert.ok(e, testid); return e; };
const click = async (testid: string) => { await act(async () => el(testid).click()); };
// The rows only, not each row's × (model-quick-remove-…).
const quickRows = () => [...document.querySelectorAll('[data-testid^="model-quick-"]:not([data-testid^="model-quick-remove-"])')].map((e) => e.getAttribute("data-testid")!.replace("model-quick-", ""));
const moreRows = () => [...document.querySelectorAll('[data-testid^="model-option-"]')].map((e) => e.getAttribute("data-testid")!.replace("model-option-", ""));

test("the menu opens on the model in use's provider; More models lists only that provider, without shortlist", async () => {
	const picked = await open("claude-opus-5-5");
	assert.deepEqual(quickRows(), ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-fable-5-2"]);
	assert.match(el("model-menu-providers").textContent!, /More providers.*Anthropic/);
	await click("model-menu-more");
	assert.deepEqual(moreRows().sort(), ["claude-fable-5-2", "claude-haiku-5-5", "claude-opus-4-1", "claude-opus-5-5", "claude-sonnet-5-5"]);
	assert.equal(document.querySelector('[data-testid^="model-shortlist-"]'), null, "no shortlist ticks or bar");
	assert.equal(document.querySelector('[data-testid="model-list-section"]'), null, "one provider, no section headings");
	await click("model-option-claude-opus-4-1");
	assert.equal(picked[0]?.id, "claude-opus-4-1");
});

test("the model in use stays listed when it is not among the newest four", async () => {
	await open("claude-opus-4-1");
	assert.deepEqual(quickRows(), ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-fable-5-2", "claude-opus-4-1"]);
});

test("More providers switches the viewed provider without picking a model", async () => {
	const picked = await open("claude-opus-5-5");
	await click("model-menu-providers");
	const providers = [...document.querySelectorAll('[data-testid^="model-provider-"]')].map((e) => e.textContent);
	assert.deepEqual(providers, ["Anthropic5✓", "OpenAI2✓", "Google1✓"], "every provider, in section order, with its model count");
	assert.equal(el("model-provider-anthropic").getAttribute("aria-current"), "true");
	await click("model-provider-openai");
	assert.equal(document.querySelector('[data-testid="model-providers-menu"]'), null, "picking closes the flyout");
	assert.deepEqual(quickRows(), ["gpt-5_6", "gpt-5_6-mini"]);
	assert.match(el("model-menu-providers").textContent!, /OpenAI/);
	assert.equal(picked.length, 0, "switching provider does not change the model");
	await click("model-menu-more");
	assert.deepEqual(moreRows().sort(), ["gpt-5_6", "gpt-5_6-mini"]);
});
