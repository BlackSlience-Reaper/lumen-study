/**
 * The API-key connection test (owner, 2026-12-11; src/server/key-test.ts):
 * the model it pings and the refusals that never reach the network.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Api, Model } from "@earendil-works/pi-ai";
import { cheapestTextModel, failureText, testKey } from "../src/server/key-test.ts";
import { piModels } from "../src/agent/models.ts";

const fake = (id: string, input: string[], price: number) =>
	({ id, input, cost: { input: price, output: price, cacheRead: 0, cacheWrite: 0 } }) as unknown as Model<Api>;

test("the ping goes to the cheapest text model, first in catalog order on a tie", () => {
	assert.equal(cheapestTextModel([fake("big", ["text"], 5), fake("image-only", ["image"], 0), fake("small", ["text"], 1), fake("small-too", ["text"], 1)])?.id, "small");
	assert.equal(cheapestTextModel([fake("image-only", ["image"], 0)]), undefined);
	// Every keyed provider in the bundled catalog has one to ping.
	for (const provider of ["anthropic", "openai", "google", "openrouter"]) {
		assert.ok(cheapestTextModel(piModels().getModels(provider)), provider);
	}
});

test("a quoted JSON error body reads as the provider's message", () => {
	const quoted = 'OpenAI API error (401): {"message":"Incorrect API key provided.","type":"invalid_request_error"}';
	assert.equal(failureText(undefined, new Error(quoted)), "OpenAI API error (401): Incorrect API key provided.");
	assert.equal(failureText(undefined, new Error('429 {"error":{"message":"Quota exceeded."}}')), "429 Quota exceeded.");
	assert.equal(failureText(undefined, new Error("socket hang up")), "socket hang up");
	assert.equal(failureText(undefined, new Error("bad {json")), "bad {json");
});

test("bad requests are refused before any network call", async () => {
	assert.deepEqual(await testKey({ kind: "provider", envVar: "NOT_A_KEY" }), { ok: false, status: 404, error: 'unknown key "NOT_A_KEY"' });
	const short = await testKey({ kind: "provider", envVar: "OPENAI_API_KEY", value: "short" });
	assert.equal(short.ok, false);
	assert.equal(!short.ok && short.status, 400);
});
