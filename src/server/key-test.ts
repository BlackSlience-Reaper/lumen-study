/**
 * The API-key connection test (owner, 2026-12-11) behind POST /api/keys/test.
 * Saving a key still checks its shape only (core/auth-keys.ts); this test
 * runs only when the user presses "Test". It sends one tiny real request —
 * "ping", at most 16 output tokens — to the provider's cheapest text model,
 * so it proves the key, the account's quota/billing and model access in one
 * go, for every pi-ai provider through one code path. It always goes to the
 * provider's own API with the key under test: never through a subscription
 * route (an Anthropic key is tested against the Anthropic API even when
 * Claude Code serves Claude models).
 *
 * Model provider keys and the custom endpoint only; search and dictation
 * keys have no test.
 */

import type { Api, AssistantMessage, Model } from "@earendil-works/pi-ai";
import { AUTH_PROVIDER_KEYS, CUSTOM_PROVIDER, genericProviderKeyGuard, type AuthProviderInfo } from "../core/auth-keys.ts";
import { piModels } from "../agent/models.ts";
import { keyValue } from "./keys.ts";

/** Output cap for the ping: 1 token is too few for some reasoning models. */
const TEST_MAX_TOKENS = 16;
const TEST_TIMEOUT_MS = 20_000;

export type KeyTestRequest =
	/** A model-provider key by its env var; `provider` picks among providers
	 *  sharing the var (OpenCode Zen / Go). `value`: an unsaved paste to test
	 *  instead of the key in use. */
	| { kind: "provider"; envVar: string; provider?: string; value?: string }
	/** The saved custom endpoint, with its saved key. */
	| { kind: "custom" };

export type KeyTestResult =
	| { ok: true; model: string; modelName: string; ms: number }
	| { ok: false; error: string; status: number };

/** The provider rows a key var belongs to, in table order. */
function providersFor(envVar: string): AuthProviderInfo[] {
	return AUTH_PROVIDER_KEYS.filter((p) => p.envVar === envVar || p.legacyEnvVar === envVar);
}

/** The cheapest text model of a provider; ties keep catalog order. Models
 *  without a price (custom endpoints) keep catalog order. */
export function cheapestTextModel(models: readonly Model<Api>[]): Model<Api> | undefined {
	const text = models.filter((m) => m.input.includes("text"));
	let best: Model<Api> | undefined;
	for (const model of text) {
		if (!best || model.cost.input + model.cost.output < best.cost.input + best.cost.output) best = model;
	}
	return best;
}

/** The `message` inside a JSON error body the SDK quoted verbatim
 *  ("OpenAI API error (401): {"message": …}"), with the prefix kept. */
function readableProviderError(raw: string): string {
	const start = raw.indexOf("{");
	if (start < 0) return raw;
	try {
		const body = JSON.parse(raw.slice(start)) as { message?: unknown; error?: { message?: unknown } };
		const inner = typeof body.message === "string" ? body.message : typeof body.error?.message === "string" ? body.error.message : undefined;
		return inner ? `${raw.slice(0, start).trim()} ${inner}`.trim() : raw;
	} catch {
		return raw;
	}
}

/** The provider's own words for a failed request, kept short. */
export function failureText(message: AssistantMessage | undefined, error: unknown): string {
	const raw = message?.errorMessage || (error instanceof Error ? error.message : String(error ?? ""));
	const text = readableProviderError(raw.replace(/\s+/g, " ").trim()) || "The provider returned no answer.";
	return text.length > 400 ? `${text.slice(0, 400)}…` : text;
}

/** Run the ping against one model, with an explicit key or the provider's own auth. */
async function ping(model: Model<Api>, apiKey: string | undefined): Promise<KeyTestResult> {
	const started = Date.now();
	const signal = AbortSignal.timeout(TEST_TIMEOUT_MS);
	let message: AssistantMessage | undefined;
	try {
		const stream = piModels().streamSimple(model, {
			messages: [{ role: "user", content: "ping", timestamp: Date.now() }],
		}, {
			...(apiKey !== undefined ? { apiKey } : {}),
			maxTokens: TEST_MAX_TOKENS,
			maxRetries: 0,
			signal,
		});
		message = await stream.result();
	} catch (error) {
		return { ok: false, status: 502, error: signal.aborted ? "No answer within 20 seconds." : failureText(undefined, error) };
	}
	if (message.stopReason === "error" || message.stopReason === "aborted") {
		return { ok: false, status: 502, error: signal.aborted ? "No answer within 20 seconds." : failureText(message, undefined) };
	}
	return { ok: true, model: model.id, modelName: model.name, ms: Date.now() - started };
}

export async function testKey(request: KeyTestRequest): Promise<KeyTestResult> {
	if (request.kind === "custom") {
		// The registered custom provider carries its own saved key (or none).
		const models = piModels().getProvider(CUSTOM_PROVIDER.id) ? piModels().getModels(CUSTOM_PROVIDER.id) : [];
		const model = cheapestTextModel(models);
		if (!model) return { ok: false, status: 400, error: "The custom endpoint has no saved model to test." };
		return ping(model, undefined);
	}
	const candidates = providersFor(request.envVar);
	const info = (request.provider ? candidates.find((p) => p.id === request.provider) : undefined) ?? candidates[0];
	if (!info) return { ok: false, status: 404, error: `unknown key "${request.envVar}"` };
	let key: string | undefined;
	if (request.value !== undefined) {
		const shape = genericProviderKeyGuard(request.envVar, request.value);
		if (!shape.ok) return { ok: false, status: 400, error: shape.error };
		key = request.value.trim();
	} else {
		key = keyValue(request.envVar);
	}
	if (!key) return { ok: false, status: 400, error: "No key to test." };
	const model = cheapestTextModel(piModels().getModels(info.id));
	if (!model) return { ok: false, status: 400, error: `${info.label} has no text model to test with.` };
	return ping(model, key);
}
