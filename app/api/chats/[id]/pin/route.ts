import { stores } from "@/src/server";

/**
 * Pin or unpin a session: body {pinned: boolean}.
 *   200 {pinnedAt: string | null}
 *   400 pinned is not a boolean
 *   404 unknown session
 * Pinning only moves the session to the sidebar's Pinned group; updatedAt
 * stays put, so the list order does not change.
 */
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
	const { id } = await params;
	const body = (await req.json().catch(() => null)) as { pinned?: unknown } | null;
	if (typeof body?.pinned !== "boolean") {
		return Response.json({ error: "pinned must be a boolean" }, { status: 400 });
	}
	const record = stores.chatStore.setChatPinned(id, body.pinned);
	if (!record) return Response.json({ error: "Not found" }, { status: 404 });
	return Response.json({ pinnedAt: record.pinnedAt ?? null });
}
