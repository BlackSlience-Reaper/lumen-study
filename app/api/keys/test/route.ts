/**
 * POST /api/keys/test — the API-key connection test (owner, 2026-12-11;
 * src/server/key-test.ts). One tiny real request to the provider's cheapest
 * text model; runs only when the user presses "Test".
 *
 * Body: {id: string, provider?: string, value?: string} tests a model
 * provider key by its env var (`value`: an unsaved paste instead of the key
 * in use); {custom: true} tests the saved custom endpoint. The key itself
 * never comes back.
 *
 * 200 {ok: true, model, modelName, ms} · 4xx/502 {ok: false, error}.
 */
import { isProviderEnvVar } from "@/src/core";
import { testKey } from "@/src/server";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
	const body = await req.json().catch(() => null) as Record<string, unknown> | null;
	if (!body || typeof body !== "object" || Array.isArray(body)) return Response.json({ ok: false, error: "body must be JSON" }, { status: 400 });
	if (body.custom === true) {
		const result = await testKey({ kind: "custom" });
		return Response.json(result, { status: result.ok ? 200 : result.status });
	}
	const id = body.id;
	if (typeof id !== "string" || !isProviderEnvVar(id)) return Response.json({ ok: false, error: `unknown key "${String(id)}"` }, { status: 404 });
	if (body.provider !== undefined && typeof body.provider !== "string") return Response.json({ ok: false, error: "provider must be a string" }, { status: 400 });
	if (body.value !== undefined && typeof body.value !== "string") return Response.json({ ok: false, error: "value must be a string" }, { status: 400 });
	const result = await testKey({
		kind: "provider",
		envVar: id,
		...(typeof body.provider === "string" ? { provider: body.provider } : {}),
		...(typeof body.value === "string" ? { value: body.value } : {}),
	});
	return Response.json(result, { status: result.ok ? 200 : result.status });
}
