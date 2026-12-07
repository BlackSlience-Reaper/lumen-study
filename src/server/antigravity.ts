import { antigravityModels, refreshAntigravityModels } from "../agent/antigravity/catalog.ts";
import { inspectAgyInstallation } from "../agent/antigravity/installation.ts";
import { readAgyUsage } from "../agent/antigravity/usage.ts";
import type { AntigravityAccountStatus, AntigravityStatus } from "../core/contracts/antigravity.ts";
import { antigravityEnabled } from "./antigravity-config.ts";
import { initAuthEnv } from "./keys.ts";
import { subscriptionRequestOrigin } from "./web-subscription-http.ts";

const HEADERS = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const REFUSAL = "Antigravity checks require a same-origin Lumen Study request.";

export type AntigravityStatusBody = AntigravityStatus & { account: AntigravityAccountStatus | null };

/** Installation and version, then (only for a CLI that meets the minimum) what
 * the account reports: `agy usage` answers only when signed in, and `agy models`
 * lists what the plan offers. `check` reads the model list again now. */
export async function antigravityStatus(check: boolean): Promise<AntigravityStatusBody> {
	// Provenance first: no CLI child may receive keys injected by the key store.
	initAuthEnv();
	const installation = await inspectAgyInstallation();
	if (installation.state !== "meets-minimum") return { ...installation, account: null };
	const [usage] = await Promise.all([readAgyUsage(), refreshAntigravityModels(check)]);
	return { ...installation, account: { state: usage ? "signed-in" : "unknown", usage: usage ?? [], models: antigravityModels().length } };
}

/** GET /api/antigravity (`?check=1` after "Check again"). Same-origin browser
 * intent, not user authentication: no CORS grants, and an ordinary image or
 * subresource request cannot start the CLI. */
export async function antigravityStatusResponse(
	request: Request,
	read: (check: boolean) => Promise<AntigravityStatusBody> = antigravityStatus,
	enabled = antigravityEnabled,
): Promise<Response> {
	const refuse = (message: string, status: number) => Response.json({ error: message }, { status, headers: HEADERS });
	if (request.method !== "GET") return refuse(REFUSAL, 403);
	const origin = subscriptionRequestOrigin(request);
	const supplied = request.headers.get("origin");
	if (!origin || request.headers.get("x-lumen-study-antigravity") !== "1" || request.headers.get("sec-fetch-site") === "cross-site" || (supplied !== null && supplied !== origin)) return refuse(REFUSAL, 403);
	if (!enabled()) return refuse("Antigravity is disabled.", 403);
	return Response.json(await read(new URL(request.url).searchParams.get("check") === "1"), { headers: HEADERS });
}
