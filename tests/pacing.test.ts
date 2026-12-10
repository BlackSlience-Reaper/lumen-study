/**
 * PACING (finals-week plan #13): a session's pace is its own field
 * (ChatRecord.pacing, absent = deep). Cram adds one block at the very end
 * of the session context, after memory and project instructions, so a
 * deep session's prompt stays byte for byte what it was. Teach, practice
 * and auto take a pace; intake and ask do not. Driven through the create
 * route, the pacing route and the turn composition root under an isolated
 * LH_DATA_DIR (every app import is dynamic, after the seam).
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, describe, it } from "node:test";
import { createFauxCore, fauxAssistantMessage, fauxText } from "@earendil-works/pi-ai";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "lh-pacing-"));
process.env.LH_DATA_DIR = TMP;
process.env.LH_AUTH_FILE = path.join(TMP, "auth.json");
fs.writeFileSync(process.env.LH_AUTH_FILE, "{}\n");
process.env.OPENROUTER_API_KEY ??= "test-key-presence-gate";

import type { PiEngine } from "../src/agent/models.ts";
import type { AgentBuildOptions } from "../src/agent/teacher-agent.ts";
const { chatStore } = await import("../src/store/chats.ts");
const { jobStore } = await import("../src/store/jobs.ts");
const { handleChatRequest } = await import("../src/server/chat-handler.ts");
const { runningTurn } = await import("../src/server/turn-runs.ts");
const { createProberAgent } = await import("../src/agent/teacher-agent.ts");
const { composeSessionContext } = await import("../src/core/projects.ts");
const { CRAM_PACING_TEXT, isChatPacing, pacingApplies, pacingContextOf } = await import("../src/core/pacing.ts");
const { POST: createChatRoute } = await import("../app/api/chats/route.ts");
const { PUT: putPacing } = await import("../app/api/chats/[id]/pacing/route.ts");

after(() => fs.rmSync(TMP, { recursive: true, force: true }));

const MEMORY = "## Learner memory (index from 2026-01-01)\n\nProfile:\n- EE undergraduate";

describe("pacing (pure)", () => {
	it("only cram on a kind that takes a pace adds a block", () => {
		assert.equal(pacingContextOf({}), undefined);
		assert.equal(pacingContextOf({ pacing: "deep" }), undefined);
		assert.equal(pacingContextOf({ pacing: "cram" }), CRAM_PACING_TEXT);
		assert.equal(pacingContextOf({ kind: "practice", pacing: "cram" }), CRAM_PACING_TEXT);
		assert.equal(pacingContextOf({ kind: "auto", pacing: "cram" }), CRAM_PACING_TEXT);
		assert.equal(pacingContextOf({ kind: "intake", pacing: "cram" }), undefined);
		assert.equal(pacingContextOf({ kind: "ask", pacing: "cram" }), undefined);
		assert.ok(isChatPacing("deep") && isChatPacing("cram") && !isChatPacing("fast") && !isChatPacing(undefined));
		assert.deepEqual([undefined, "practice", "auto", "intake", "ask"].map((k) => pacingApplies(k as never)), [true, true, true, false, false]);
	});

	it("the cram block comes last, after memory and project instructions", () => {
		const project = "## Project instructions\n\nAnalog electronics.";
		assert.equal(composeSessionContext(MEMORY, project, undefined), `${MEMORY}\n\n---\n\n${project}`);
		assert.equal(composeSessionContext(MEMORY, project, CRAM_PACING_TEXT), `${MEMORY}\n\n---\n\n${project}\n\n---\n\n${CRAM_PACING_TEXT}`);
		assert.equal(composeSessionContext(undefined, undefined, CRAM_PACING_TEXT), CRAM_PACING_TEXT);
	});
});

async function turn(chatId: string): Promise<AgentBuildOptions> {
	const faux = createFauxCore({});
	faux.setResponses([fauxAssistantMessage([fauxText("Hello.")])]);
	const engine: PiEngine = { model: faux.getModel(), streamFn: (model, context, options) => faux.streamSimple(model, context, options) };
	let captured: AgentBuildOptions | undefined;
	const ack = await handleChatRequest(new Request("http://test/api/chat", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ chatId, input: { type: "text", text: "Op-amp exam on Friday." } }),
	}), (opts) => {
		captured = opts;
		return createProberAgent({ chatId, chatStore, deliver: () => {}, jobStore, spawn: () => {} }, { engine, messages: opts.messages, sessionContext: opts.sessionContext });
	});
	assert.equal(ack.status, 200, await ack.clone().text());
	const handle = runningTurn(chatId);
	if (handle) await new Response(handle.subscribe()).text();
	return captured!;
}

function session(pacing?: "cram"): string {
	const chat = chatStore.createChat("Op-amps");
	chatStore.saveSettings(chat.id, { model: { provider: "openrouter", id: "z-ai/glm-5.3-flash" } });
	chatStore.saveMemorySnapshot(chat.id, { at: "2026-01-01T00:00:00.000Z", text: MEMORY });
	if (pacing) chatStore.setChatPacing(chat.id, pacing);
	return chat.id;
}

describe("the turn composes the pace", () => {
	it("a deep session: exactly the memory context, as before pacing existed", async () => {
		assert.equal((await turn(session())).sessionContext, MEMORY);
	});

	it("a cram session: the cram block after the memory index", async () => {
		assert.equal((await turn(session("cram"))).sessionContext, `${MEMORY}\n\n---\n\n${CRAM_PACING_TEXT}`);
	});
});

function put(id: string, body: unknown): Promise<Response> {
	return putPacing(new Request(`http://test/api/chats/${id}/pacing`, {
		method: "PUT",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(body),
	}), { params: Promise.resolve({ id }) });
}

describe("PUT /api/chats/:id/pacing", () => {
	it("sets cram, then deep clears the field; updatedAt stays put", async () => {
		const id = chatStore.createChat("Filters").id;
		const before = chatStore.getChat(id)!.updatedAt;
		const res = await put(id, { pacing: "cram" });
		assert.equal(res.status, 200);
		assert.deepEqual(await res.json(), { pacing: "cram" });
		assert.equal(chatStore.getChat(id)!.pacing, "cram");
		assert.equal(chatStore.getChat(id)!.updatedAt, before);
		const back = await put(id, { pacing: "deep" });
		assert.deepEqual(await back.json(), { pacing: "deep" });
		assert.ok(!("pacing" in chatStore.getChat(id)!));
	});

	it("refuses an unknown pace, an unknown session and a kind without a pace", async () => {
		assert.equal((await put(chatStore.createChat("x").id, { pacing: "fast" })).status, 400);
		assert.equal((await put("chat_missing", { pacing: "cram" })).status, 404);
		const ask = chatStore.createChat("Quick question", "ask").id;
		assert.equal((await put(ask, { pacing: "cram" })).status, 400);
		assert.ok(!("pacing" in chatStore.getChat(ask)!));
	});
});

describe("POST /api/chats stamps the chosen pace", () => {
	async function create(body: Record<string, unknown>): Promise<string> {
		const res = await createChatRoute(new Request("http://test/api/chats", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(body),
		}));
		assert.equal(res.status, 200);
		return ((await res.json()) as { id: string }).id;
	}

	it("cram on teach and practice; nothing when absent or on ask", async () => {
		assert.equal(chatStore.getChat(await create({ title: "Bode plots", pacing: "cram" }))!.pacing, "cram");
		assert.equal(chatStore.getChat(await create({ title: "Bode plots", kind: "practice", pacing: "cram" }))!.pacing, "cram");
		assert.ok(!("pacing" in chatStore.getChat(await create({ title: "Bode plots" }))!));
		assert.ok(!("pacing" in chatStore.getChat(await create({ title: "Bode plots", kind: "ask", pacing: "cram" }))!));
		assert.ok(!("pacing" in chatStore.getChat(await create({ title: "Bode plots", pacing: "deep" }))!));
	});
});
