import { antigravityStatusResponse } from "@/src/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Antigravity CLI installation, sign-in state and plan usage for Settings. */
export async function GET(request: Request) {
	return antigravityStatusResponse(request);
}
