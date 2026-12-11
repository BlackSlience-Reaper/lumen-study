import { isChatPacing, pacingApplies } from "@/src/core";
import { stores } from "@/src/server";

/**
 * Set a session's pacing (finals-week plan #13): body {pacing: "deep" | "cram"}.
 *   200 {pacing}
 *   400 pacing is neither, or the session's kind takes no pace (intake, ask)
 *   404 unknown session
 * Cram adds its block to the system prompt from the next turn on
 * (core/pacing.ts); updatedAt stays put, so the list order does not change.
 */
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
	const { id } = await params;
	const body = (await req.json().catch(() => null)) as { pacing?: unknown } | null;
	if (!isChatPacing(body?.pacing)) {
		return Response.json({ error: "pacing must be \"deep\" or \"cram\"" }, { status: 400 });
	}
	const current = stores.chatStore.getChat(id);
	if (!current) return Response.json({ error: "Not found" }, { status: 404 });
	if (!pacingApplies(current.kind)) return Response.json({ error: "This session takes no pacing" }, { status: 400 });
	const record = stores.chatStore.setChatPacing(id, body.pacing);
	if (!record) return Response.json({ error: "Not found" }, { status: 404 });
	return Response.json({ pacing: record.pacing ?? "deep" });
}
