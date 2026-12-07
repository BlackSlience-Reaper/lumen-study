/**
 * GET / PUT / DELETE /api/profile/avatar — the learner's avatar
 * (src/server/profile-avatar.ts). PUT takes the raw WebP bytes the client
 * already cropped and scaled; the response carries the new version stamp.
 */

import { AVATAR_MAX_BYTES, deleteAvatar, isWebp, readAvatar, saveAvatar } from "@/src/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
	const bytes = readAvatar();
	if (!bytes) return new Response(null, { status: 404 });
	// The client asks with ?v=<stamp>, so a stamp's picture never changes.
	return new Response(new Uint8Array(bytes), { headers: { "Content-Type": "image/webp", "Cache-Control": "private, max-age=31536000, immutable" } });
}

export async function PUT(request: Request) {
	const bytes = new Uint8Array(await request.arrayBuffer());
	if (bytes.length > AVATAR_MAX_BYTES) return Response.json({ error: "The picture is too large." }, { status: 413 });
	if (!isWebp(bytes)) return Response.json({ error: "The picture must be a WebP image." }, { status: 400 });
	try {
		return Response.json({ avatar: saveAvatar(bytes) });
	} catch (error) {
		console.error("[profile] saving the avatar failed:", error);
		return Response.json({ error: "The picture could not be saved." }, { status: 500 });
	}
}

export async function DELETE() {
	try {
		deleteAvatar();
		return Response.json({ ok: true });
	} catch (error) {
		console.error("[profile] removing the avatar failed:", error);
		return Response.json({ error: "The picture could not be removed." }, { status: 500 });
	}
}
