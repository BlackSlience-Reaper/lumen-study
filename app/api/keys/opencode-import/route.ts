/**
 * POST /api/keys/opencode-import — copy the OpenCode Zen / Go key that the
 * local OpenCode CLI already holds into the key store as OPENCODE_API_KEY.
 * Desktop app only; the response carries the masked status row, never the key.
 */
import { openCodeImportResponse } from "@/src/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
	return openCodeImportResponse(request);
}
