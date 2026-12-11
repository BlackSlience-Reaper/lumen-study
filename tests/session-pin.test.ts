/**
 * PIN (the session menu, owner 2026-12-11): a session's pin is its own field
 * (ChatRecord.pinnedAt, absent = not pinned), set through
 * PUT /api/chats/:id/pin and copied to the list summary. Like archiving, a
 * pin is not conversation activity: updatedAt stays put. Driven through the
 * store and the route under an isolated LH_DATA_DIR (every app import is
 * dynamic, after the seam).
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, describe, it } from "node:test";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "lh-pin-"));
process.env.LH_DATA_DIR = TMP;
process.env.LH_AUTH_FILE = path.join(TMP, "auth.json");
fs.writeFileSync(process.env.LH_AUTH_FILE, "{}\n");

const { chatStore } = await import("../src/store/chats.ts");
const { PUT: putPin } = await import("../app/api/chats/[id]/pin/route.ts");

after(() => fs.rmSync(TMP, { recursive: true, force: true }));

async function put(id: string, body: unknown) {
	return putPin(new Request(`http://localhost/api/chats/${id}/pin`, {
		method: "PUT",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(body),
	}), { params: Promise.resolve({ id }) });
}

describe("PUT /api/chats/:id/pin", () => {
	it("pins, then unpins; the list summary carries it; updatedAt stays put", async () => {
		const id = chatStore.createChat("Filters").id;
		const before = chatStore.getChat(id)!.updatedAt;
		const res = await put(id, { pinned: true });
		assert.equal(res.status, 200);
		const { pinnedAt } = (await res.json()) as { pinnedAt: string | null };
		assert.ok(typeof pinnedAt === "string" && !Number.isNaN(Date.parse(pinnedAt)));
		assert.equal(chatStore.getChat(id)!.pinnedAt, pinnedAt);
		assert.equal(chatStore.getChat(id)!.updatedAt, before);
		assert.equal(chatStore.listChats().find((c) => c.id === id)?.pinnedAt, pinnedAt);

		// Pinning again keeps the first time.
		assert.deepEqual(await (await put(id, { pinned: true })).json(), { pinnedAt });

		const back = await put(id, { pinned: false });
		assert.deepEqual(await back.json(), { pinnedAt: null });
		assert.ok(!("pinnedAt" in chatStore.getChat(id)!));
		assert.equal(chatStore.listChats().find((c) => c.id === id)?.pinnedAt, undefined);
	});

	it("refuses a non-boolean and an unknown session", async () => {
		const id = chatStore.createChat("x").id;
		assert.equal((await put(id, { pinned: "yes" })).status, 400);
		assert.equal((await put(id, {})).status, 400);
		assert.equal((await put("chat_missing", { pinned: true })).status, 404);
		assert.ok(!("pinnedAt" in chatStore.getChat(id)!));
	});
});
