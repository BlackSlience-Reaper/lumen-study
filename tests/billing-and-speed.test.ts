/**
 * Billing choice and fast-mode speeds (owner, 2026-12-11): the pure parts —
 * the billing section's shape, the ChatGPT → OpenAI selection identity and
 * its one-time migration, the fast pick's parsing and resolution, and which
 * speed a pick runs at on each route.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
	billingChoice,
	canonicalSelectionRef,
	effectiveFastSpeed,
	fastModeSupported,
	isFastModePick,
	openAIServiceTier,
	sanitizeBilling,
	sanitizeUserSettings,
	ultrafastSupported,
} from "../src/core/index.ts";
import { resolveConversationSpec, resolveSideQuestionSpec } from "../src/core/settings-resolution.ts";
import { parseBillingSettingsBody, parseModelsSettingsBody, parseSettingsBody } from "../src/server/settings-body.ts";

describe("billing settings", () => {
	it("keeps only known choices and the subscription fast-mode switch", () => {
		assert.deepEqual(sanitizeBilling({ anthropic: "subscription", openai: "nope", subscriptionFastMode: true, extra: 1 }),
			{ anthropic: "subscription", subscriptionFastMode: true });
		assert.deepEqual(sanitizeBilling("junk"), {});
	});

	it("an unset choice is the API key", () => {
		assert.equal(billingChoice(undefined, "anthropic"), "api-key");
		assert.equal(billingChoice({ openai: "subscription" }, "openai"), "subscription");
	});

	it("the section parser rejects bad values with a 400 message", () => {
		assert.deepEqual(parseBillingSettingsBody({ openai: "subscription", subscriptionFastMode: false }),
			{ ok: true, settings: { openai: "subscription", subscriptionFastMode: false } });
		assert.equal(parseBillingSettingsBody({ anthropic: "plan" }).ok, false);
		assert.equal(parseBillingSettingsBody({ subscriptionFastMode: "yes" }).ok, false);
		assert.deepEqual(parseBillingSettingsBody({}), { ok: true, settings: {} });
	});
});

describe("one identity per OpenAI model", () => {
	it("a stored ChatGPT choice reads as the same OpenAI model; Claude Code as Anthropic", () => {
		assert.deepEqual(canonicalSelectionRef({ provider: "chatgpt", id: "gpt-5.5" }), { provider: "openai", id: "gpt-5.5" });
		assert.deepEqual(canonicalSelectionRef({ provider: "claude-code", id: "opus" }), { provider: "anthropic", id: "claude-opus-5-5" });
		assert.deepEqual(canonicalSelectionRef({ provider: "openrouter", id: "x" }), { provider: "openrouter", id: "x" });
	});

	it("slots and role overrides that named ChatGPT keep billing to the subscription, once", () => {
		const migrated = sanitizeUserSettings({
			version: 1,
			models: { strong: { model: { provider: "chatgpt", id: "gpt-5.5" } } },
		})!;
		assert.deepEqual(migrated.models?.strong?.model, { provider: "openai", id: "gpt-5.5" });
		assert.equal(migrated.billing?.openai, "subscription");

		const role = sanitizeUserSettings({ version: 1, agent: { models: { researcher: { model: { provider: "chatgpt", id: "gpt-5.5" } } } } })!;
		assert.equal(role.billing?.openai, "subscription");
		assert.deepEqual(role.agent?.models?.researcher?.model, { provider: "openai", id: "gpt-5.5" });

		// An explicit choice is never overwritten, and a record without ChatGPT gets none.
		const explicit = sanitizeUserSettings({ version: 1, billing: { openai: "api-key" }, models: { strong: { model: { provider: "chatgpt", id: "gpt-5.5" } } } })!;
		assert.equal(explicit.billing?.openai, "api-key");
		assert.equal(sanitizeUserSettings({ version: 1, models: { strong: { model: { provider: "openai", id: "gpt-5.5" } } } })!.billing, undefined);
		// The persisted form is stable: once written, nothing changes on re-read.
		assert.deepEqual(sanitizeUserSettings(JSON.parse(JSON.stringify(migrated))), migrated);
	});

	it("shortlist and quick-menu refs fold ChatGPT into OpenAI without duplicates", () => {
		const record = sanitizeUserSettings({
			version: 1,
			modelShortlist: { models: [{ provider: "chatgpt", id: "gpt-5.5" }, { provider: "openai", id: "gpt-5.5" }] },
		})!;
		assert.deepEqual(record.modelShortlist?.models, [{ provider: "openai", id: "gpt-5.5" }]);
	});
});

describe("fast-mode picks", () => {
	it("true, false and \"ultrafast\" are picks; the parsers accept them on the chat section and the strong slot", () => {
		assert.ok(isFastModePick(true) && isFastModePick(false) && isFastModePick("ultrafast"));
		assert.ok(!isFastModePick("fast") && !isFastModePick(1));
		const chat = parseSettingsBody({ model: { provider: "openai", id: "gpt-6.2-sol" }, fastMode: "ultrafast" });
		assert.ok(chat.ok && chat.settings.fastMode === "ultrafast");
		assert.equal(parseSettingsBody({ fastMode: "turbo" }).ok, false);
		const models = parseModelsSettingsBody({ strong: { model: { provider: "openai", id: "gpt-6.2-sol" }, fastMode: "ultrafast" } });
		assert.ok(models.ok && models.settings.strong?.fastMode === "ultrafast");
		assert.equal(sanitizeUserSettings({ version: 1, models: { strong: { model: { provider: "openai", id: "gpt-6.2-sol" }, fastMode: "ultrafast" } } })!.models?.strong?.fastMode, "ultrafast");
	});

	it("the conversation chain carries the pick as stored; a side question's model override drops it", () => {
		const strong = { provider: "openai", id: "gpt-6.2-sol", fastMode: "ultrafast" as const };
		assert.equal(resolveConversationSpec(undefined, strong)?.fastMode, "ultrafast");
		assert.equal(resolveConversationSpec({ fastMode: false }, strong)?.fastMode, undefined);
		assert.equal(resolveConversationSpec({ fastMode: true }, { provider: "openai", id: "gpt-5.5" })?.fastMode, true);
		const record = { version: 1, models: { strong: { model: { provider: "openai", id: "gpt-6.2-sol" }, fastMode: "ultrafast" as const } } };
		assert.equal(resolveSideQuestionSpec(undefined, record)?.fastMode, "ultrafast");
		assert.equal(resolveSideQuestionSpec(undefined, { ...record, agent: { models: { sideQuestion: { model: { provider: "openai", id: "gpt-5.5" } } } } })?.fastMode, undefined);
	});
});

describe("the speed a pick runs at", () => {
	it("OpenAI: fast on every model, ultrafast only on the documented four", () => {
		assert.ok(fastModeSupported("openai", "gpt-5.5") && fastModeSupported("chatgpt", "gpt-5.5"));
		for (const id of ["gpt-6.2-astra", "gpt-6.2-sol", "gpt-6-astra", "gpt-6.1-sol"]) assert.ok(ultrafastSupported("openai", id), id);
		assert.ok(!ultrafastSupported("openai", "gpt-5.5"));
		assert.equal(effectiveFastSpeed("openai", "gpt-6.2-sol", "ultrafast", false), "ultrafast");
		// An ultrafast pick on a model without the tier runs as fast.
		assert.equal(effectiveFastSpeed("openai", "gpt-5.5", "ultrafast", false), "fast");
		assert.equal(effectiveFastSpeed("openai", "gpt-5.5", false, false), undefined);
		assert.equal(openAIServiceTier("fast"), "priority");
		assert.equal(openAIServiceTier("ultrafast"), "ultrafast");
	});

	it("subscription routes run fast only after the user allows it", () => {
		assert.equal(effectiveFastSpeed("chatgpt", "gpt-6.2-sol", "ultrafast", false), undefined);
		assert.equal(effectiveFastSpeed("chatgpt", "gpt-6.2-sol", "ultrafast", true), "ultrafast");
		assert.equal(effectiveFastSpeed("claude-code", "claude-opus-5-5", true, false), undefined);
		assert.equal(effectiveFastSpeed("claude-code", "claude-opus-5-5", true, true), "fast");
		// The Anthropic API route is not a subscription.
		assert.equal(effectiveFastSpeed("anthropic", "claude-opus-5-5", true, false), "fast");
		assert.equal(effectiveFastSpeed("anthropic", "claude-sonnet-5-5", true, true), undefined);
	});
});
