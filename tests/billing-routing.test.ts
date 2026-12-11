/**
 * The billing choice decides who serves an OpenAI model (owner, 2026-12-11):
 * with both an OpenAI key and a connected ChatGPT plan, the key serves it
 * until the user picks the subscription; without a key the plan serves it.
 * Fast mode on the subscription route needs the user's opt-in.
 *
 * Runs under an isolated LH_DATA_DIR with a scripted desktop ChatGPT bridge
 * (the chatgpt-catalog fixture).
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const testData = fs.mkdtempSync(path.join(os.tmpdir() || ".", "lh-billing-routing-"));
const saved = {
	data: process.env.LH_DATA_DIR,
	desktop: process.env.LH_DESKTOP_SERVER,
	secret: process.env.LH_DESKTOP_API_SECRET,
	openai: process.env.OPENAI_API_KEY,
	ignore: process.env.LH_IGNORE_ENV_KEYS,
};
process.env.LH_DATA_DIR = testData;
process.env.LH_DESKTOP_SERVER = "1";
process.env.LH_DESKTOP_API_SECRET = "d".repeat(64);
delete process.env.OPENAI_API_KEY;
delete process.env.LH_IGNORE_ENV_KEYS;
const send = Object.getOwnPropertyDescriptor(process, "send"), connected = Object.getOwnPropertyDescriptor(process, "connected");
const pending: any[] = [];
Object.defineProperty(process, "connected", { configurable: true, value: true });
Object.defineProperty(process, "send", { configurable: true, value: (m: unknown, cb?: () => void) => { pending.push(m); cb?.(); return true; } });

const { admissionSpec, servedSpec, routesThroughChatGPT, billingPair } = await import("../src/server/keys.ts");
const { modelCatalog, refreshConnectionCatalog } = await import("../src/server/model-catalog.ts");
const { readSettings, writeSettings } = await import("../src/store/settings.ts");
const { chatStore } = await import("../src/store/chats.ts");
const { PATHS } = await import("../config.ts");

const SOL = "gpt-6.2-sol";
const ipc = (m: unknown) => (process.emit as (name: string, value: unknown) => boolean)("message", m);
const status = { available: true, pending: false, allowBackgroundUse: true, activeId: "A", accounts: [{ id: "A", connected: true, background: false, planEnabled: true }], error: null };
const solEntry = () => modelCatalog().models.find((m) => m.provider === "openai" && m.id === SOL);

before(async () => {
	const refresh = refreshConnectionCatalog("chatgpt");
	const request = pending.at(-1);
	ipc({ channel: "lh:chatgpt", id: request.id, op: request.op, ok: true, value: {
		epoch: 1, authorityRevision: 1, revision: 1, status, accountId: "A", models: [{ id: SOL, name: "GPT-6.2 Sol" }],
	} });
	await refresh;
});

after(() => {
	for (const [name, value] of [["LH_DATA_DIR", saved.data], ["LH_DESKTOP_SERVER", saved.desktop], ["LH_DESKTOP_API_SECRET", saved.secret], ["OPENAI_API_KEY", saved.openai], ["LH_IGNORE_ENV_KEYS", saved.ignore]] as const) {
		if (value === undefined) delete process.env[name]; else process.env[name] = value;
	}
	if (send) Object.defineProperty(process, "send", send); else delete process.send;
	if (connected) Object.defineProperty(process, "connected", connected); else delete (process as { connected?: boolean }).connected;
	fs.rmSync(testData, { recursive: true, force: true });
});

test("without an OpenAI key the ChatGPT plan serves OpenAI models", () => {
	assert.ok(routesThroughChatGPT("openai"));
	assert.equal(admissionSpec({ provider: "openai", id: SOL }).provider, "chatgpt");
	assert.deepEqual(billingPair("openai"), { apiKey: false, subscription: true, choice: "api-key", serving: "subscription" });
	assert.equal(solEntry()?.route, "chatgpt");
});

test("with both, the key serves until the user picks the subscription", () => {
	process.env.OPENAI_API_KEY = "sk-test-billing-routing-0000000000000000";
	try {
		assert.ok(!routesThroughChatGPT("openai"));
		assert.deepEqual(admissionSpec({ provider: "openai", id: SOL }), { provider: "openai", id: SOL });
		// A stored ChatGPT choice is the same OpenAI model, now billed to the key.
		assert.deepEqual(admissionSpec({ provider: "chatgpt", id: SOL }), { provider: "openai", id: SOL });
		assert.deepEqual(servedSpec({ provider: "openai", id: SOL, fastMode: "ultrafast" as const }), { provider: "openai", id: SOL, fastMode: "ultrafast" });
		assert.equal(billingPair("openai").serving, "api-key");
		const keyed = solEntry();
		assert.equal(keyed?.route, undefined);
		assert.equal(keyed?.ultrafast, true);
		assert.equal(keyed?.fastModeBlocked, undefined);
		assert.deepEqual(modelCatalog().billing?.pairs.openai, { apiKey: true, subscription: true, choice: "api-key", serving: "api-key" });

		writeSettings({ version: 1, billing: { openai: "subscription" } });
		assert.ok(routesThroughChatGPT("openai"));
		assert.equal(admissionSpec({ provider: "openai", id: SOL }).provider, "chatgpt");
		// Fast mode on the subscription is off until the user allows it.
		assert.deepEqual(servedSpec({ provider: "openai", id: SOL, fastMode: "ultrafast" as const }), { provider: "chatgpt", id: SOL });
		assert.deepEqual(servedSpec({ provider: "chatgpt", id: SOL, fastMode: true }), { provider: "chatgpt", id: SOL });
		const routed = solEntry();
		assert.equal(routed?.route, "chatgpt");
		assert.equal(routed?.fastModeBlocked, "subscription");
		assert.equal(modelCatalog().billing?.subscriptionFastMode, false);

		writeSettings({ version: 1, billing: { openai: "subscription", subscriptionFastMode: true } });
		assert.deepEqual(servedSpec({ provider: "openai", id: SOL, fastMode: "ultrafast" as const }), { provider: "chatgpt", id: SOL, fastMode: "ultrafast" });
		assert.equal(solEntry()?.fastModeBlocked, undefined);
		assert.equal(modelCatalog().billing?.subscriptionFastMode, true);
	} finally {
		delete process.env.OPENAI_API_KEY;
		writeSettings({ version: 1 });
	}
});

test("a chat that chose ChatGPT before the merge keeps OpenAI billed to the subscription, once", () => {
	writeSettings({ version: 1 });
	const chat = chatStore.createChat("Saved before the merge");
	const file = path.join(PATHS.chats, `${chat.id}.json`);
	fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, "utf8")), settings: { model: { provider: "chatgpt", id: SOL } } }));
	assert.deepEqual(chatStore.getChat(chat.id)?.settings?.model, { provider: "openai", id: SOL });
	assert.equal(readSettings()?.billing?.openai, "subscription");
	// A stored choice is never overwritten.
	writeSettings({ version: 1, billing: { openai: "api-key" } });
	chatStore.getChat(chat.id);
	assert.equal(readSettings()?.billing?.openai, "api-key");
	// A chat that already names OpenAI changes nothing.
	writeSettings({ version: 1 });
	fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, "utf8")), settings: { model: { provider: "openai", id: SOL } } }));
	chatStore.getChat(chat.id);
	assert.equal(readSettings()?.billing, undefined);
	writeSettings({ version: 1 });
});
