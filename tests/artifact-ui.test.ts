/**
 * THE ARTIFACT-UI ROUTE (owner, 2026-10-07): POST /api/chats/:id/artifact-ui
 * persists the learner's invert switch onto a demo/figure steer message
 * (details.ui.inverted) — the silent record-write route (no wake, no SSE).
 * The pure core (setSteerUiInverted) is pinned in tests/demos.test.tsx;
 * this file pins the ROUTE contract: 404 unknown chat, 400 for a bad body
 * or a non-artifact message id, and the record actually carrying the flag
 * after a write. Before delivery (owner, 2026-12-12) the switch targets a
 * steer not saved yet: the job keeps it, and the delivery moves it onto the
 * steer, so it outlasts the delivery and a restart.
 *
 * Runs under an isolated LH_DATA_DIR (the chat-birth-stamp discipline:
 * the seam is set before any config-loading import, so every app-module
 * import is dynamic).
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, before, describe, it } from "node:test";

// ── the seam, BEFORE any config-loading import ──────────────────────────────
const TMP_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "lh-artifact-ui-"));
process.env.LH_DATA_DIR = TMP_DATA;

type Post = (req: Request, ctx: { params: Promise<{ id: string }> }) => Promise<Response>;
let POST: Post;
let createChat: (title: string, kind?: "practice") => { id: string; title: string };
let saveMessages: (id: string, messages: unknown[]) => void;
let getChat: (id: string) => { messages: unknown[] } | undefined;
let buildSubagentSteerFn: typeof import("../src/core/contracts.ts").buildSubagentSteer;
let steerIdOf: typeof import("../src/core/contracts.ts").steerIdOf;
let jobStore: typeof import("../src/store/jobs.ts").jobStore;
let noteSteersDurable: typeof import("../src/server/jobs.ts").noteSteersDurable;

before(async () => {
	const route = await import("../app/api/chats/[id]/artifact-ui/route.ts");
	POST = route.POST;
	const server = await import("../src/server/chats.ts");
	createChat = server.createChat;
	getChat = server.getChat as typeof getChat;
	const { chatStore } = await import("../src/store/chats.ts");
	saveMessages = (id, messages) => chatStore.saveMessages(id, messages as never);
	const contracts = await import("../src/core/contracts.ts");
	buildSubagentSteerFn = contracts.buildSubagentSteer;
	steerIdOf = contracts.steerIdOf;
	({ jobStore } = await import("../src/store/jobs.ts"));
	({ noteSteersDurable } = await import("../src/server/jobs.ts"));
});

const post = (id: string, body: unknown) =>
	POST(new Request("http://x/api", { method: "POST", body: JSON.stringify(body) }), {
		params: Promise.resolve({ id }),
	});

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>';

/** A job that finished: its result waits for its delivery (an open question). */
const finished = (kind: "visual" | "demo" | "research", chatId: string, result: unknown, toolCallId = `c_${kind}`) => {
	const job = jobStore.createJob({ kind, chatId, toolCallId });
	return jobStore.updateJob(job.id, { result, status: "done", activity: "finished", delivery: { kind: "result", status: "pending" } })!;
};

/** The saved steer of a job: getChat reads the record on disk, what a restart reads. */
const savedSteer = (chatId: string, jobId: string) =>
	(getChat(chatId)!.messages as { id: string; details: { ui?: { inverted?: boolean } } }[]).find((m) => m.id === steerIdOf(jobId))!;

describe("POST /api/chats/:id/artifact-ui", () => {
	it("404s an unknown chat", async () => {
		const res = await post("nope", { input: { messageId: "x", inverted: true } });
		assert.equal(res.status, 404);
	});

	it("400s a malformed body and a non-artifact message id", async () => {
		const chat = createChat("Artifact UI guards");
		const steer = buildSubagentSteerFn(
			{ id: "jg", kind: "demo", toolCallId: "cg" },
			{ title: "T", html: "<p>x</p>", tested: true },
		);
		saveMessages(chat.id, [
			{ id: "m1", role: "user", content: "hi" },
			steer as never,
		]);
		assert.equal((await post(chat.id, { input: { messageId: "m1", inverted: true } })).status, 400);
		assert.equal((await post(chat.id, { input: { messageId: "missing", inverted: true } })).status, 400);
		assert.equal((await post(chat.id, {})).status, 400);
		assert.equal((await post(chat.id, { input: { messageId: "m1", inverted: "yes" } })).status, 400);
	});

	it("persists ui.inverted onto the demo steer and toggles it back", async () => {
		const chat = createChat("Artifact UI round trip");
		const steer = buildSubagentSteerFn(
			{ id: "jk", kind: "visual", toolCallId: "ck" },
			{ svg: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>' },
		);
		saveMessages(chat.id, [steer as never]);

		assert.equal((await post(chat.id, { input: { messageId: steer.id, inverted: true } })).status, 200);
		let saved = getChat(chat.id)!.messages as [{ details: { ui?: { inverted?: boolean } } }];
		assert.equal(saved[0]!.details.ui?.inverted, true, "the flag rides the record");

		assert.equal((await post(chat.id, { input: { messageId: steer.id, inverted: false } })).status, 200);
		saved = getChat(chat.id)!.messages as [{ details: { ui?: { inverted?: boolean } } }];
		assert.equal(saved[0]!.details.ui?.inverted, false, "and toggles back off");
	});

	it("before delivery the job keeps the switch, and the delivery moves it onto the steer", async () => {
		const chat = createChat("Artifact UI before delivery");
		const result = { svg: SVG };
		const job = finished("visual", chat.id, result);
		// The window shows the figure while its steer waits out a check question.
		assert.equal((await post(chat.id, { input: { messageId: steerIdOf(job.id), inverted: true } })).status, 200);
		const kept = jobStore.getJob(job.id)!;
		assert.equal(kept.ui?.inverted, true, "the job keeps it");
		assert.equal(kept.updatedAt, job.updatedAt, "a view preference is not job activity");
		assert.equal(getChat(chat.id)!.messages.length, 0, "nothing lands in the lesson early");

		// The delivery: the steer is saved, then acknowledged.
		saveMessages(chat.id, [buildSubagentSteerFn(job, result)]);
		noteSteersDurable(chat.id, getChat(chat.id)!.messages as never);
		assert.equal(jobStore.getJob(job.id)!.delivery?.status, "delivered");
		assert.equal(savedSteer(chat.id, job.id).details.ui?.inverted, true, "the saved steer carries it");

		// From then on the switch writes the steer, as before.
		assert.equal((await post(chat.id, { input: { messageId: steerIdOf(job.id), inverted: false } })).status, 200);
		assert.equal(savedSteer(chat.id, job.id).details.ui?.inverted, false);
	});

	it("a switch set once the steer is saved wins over the one the job kept", async () => {
		const chat = createChat("Artifact UI saved, not acknowledged");
		const result = { title: "T", html: "<p>x</p>", tested: true as const };
		const job = finished("demo", chat.id, result);
		assert.equal((await post(chat.id, { input: { messageId: steerIdOf(job.id), inverted: true } })).status, 200);
		saveMessages(chat.id, [buildSubagentSteerFn(job, result)]);
		// Saved but not acknowledged yet: the switch writes the steer itself.
		assert.equal((await post(chat.id, { input: { messageId: steerIdOf(job.id), inverted: false } })).status, 200);
		noteSteersDurable(chat.id, getChat(chat.id)!.messages as never);
		assert.equal(savedSteer(chat.id, job.id).details.ui?.inverted, false, "the newer switch stays");
		assert.equal(jobStore.getJob(job.id)!.delivery?.status, "delivered");
	});

	it("400s a switch for a job that owes this chat no figure or demo", async () => {
		const chat = createChat("Artifact UI job guards");
		const other = createChat("Artifact UI other chat");
		const research = finished("research", chat.id, { brief: "b", sources: [] });
		const elsewhere = finished("visual", other.id, { svg: SVG });
		const running = jobStore.createJob({ kind: "demo", chatId: chat.id, toolCallId: "c_running" });
		const delivered = finished("visual", chat.id, { svg: SVG }, "c_delivered");
		jobStore.updateJob(delivered.id, { delivery: { kind: "result", status: "delivered" } });
		for (const job of [research, elsewhere, running, delivered]) {
			assert.equal((await post(chat.id, { input: { messageId: steerIdOf(job.id), inverted: true } })).status, 400, `${job.kind} ${job.toolCallId}`);
			assert.equal(jobStore.getJob(job.id)!.ui, undefined);
		}
	});
});

after(() => {
	fs.rmSync(TMP_DATA, { recursive: true, force: true });
});
