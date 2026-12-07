import { stores } from "@/src/server";

/**
 * Archive or unarchive a session: body {archived: boolean}.
 *   200 {archivedAt: string | null}
 *   400 archived is not a boolean
 *   404 unknown session
 * Archiving only moves the session to the sidebar's Archived tab; updatedAt
 * stays put, so the list order does not change.
 */
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
	const { id } = await params;
	const body = (await req.json().catch(() => null)) as { archived?: unknown } | null;
	if (typeof body?.archived !== "boolean") {
		return Response.json({ error: "archived must be a boolean" }, { status: 400 });
	}
	const record = stores.chatStore.setChatArchived(id, body.archived);
	if (!record) return Response.json({ error: "Not found" }, { status: 404 });
	return Response.json({ archivedAt: record.archivedAt ?? null });
}
