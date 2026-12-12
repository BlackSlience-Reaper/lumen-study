/**
 * THE ARTIFACT-UI ROUTE (owner, 2026-10-07): persists the learner's invert
 * switch onto a demo/figure steer message (details.ui.inverted) so it
 * survives session navigation and restarts. Modeled on the dismissal
 * route's SILENCE: no wake, no agent, no tokens, no SSE — the record is
 * the only state that moves, and the client already holds the toggled
 * state optimistically (no refetch churn).
 *
 * Before delivery (owner, 2026-12-12): the figure window shows a finished
 * figure or demo while its steer waits out an open question, so the switch
 * can target a steer that is not saved yet. The job keeps it (JobRecord.ui;
 * like every job write, that announces jobs-changed) and acknowledging the
 * delivery moves it onto the steer (src/server/jobs.ts).
 *
 * Guards: 404 unknown chat, 400 for a body that isn't
 * { input: { messageId, inverted } }, or that targets neither a demo/visual
 * steer nor the steer a demo/visual job of this chat still owes.
 */
import { setSteerUiInverted, steerIdOf, type SteerDetails } from "@/src/core";
import { getChat, stores } from "@/src/server";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
	const { id } = await ctx.params;
	const chat = getChat(id);
	if (!chat) return Response.json({ error: "Unknown chat" }, { status: 404 });

	const body = (await req.json().catch(() => null)) as { input?: unknown } | null;
	const input = body?.input as { messageId?: unknown; inverted?: unknown } | null | undefined;
	if (
		!input ||
		typeof input !== "object" ||
		typeof input.messageId !== "string" ||
		typeof input.inverted !== "boolean"
	) {
		return Response.json({ error: "input must be { messageId: string, inverted: boolean }" }, { status: 400 });
	}
	const noSteer = () => Response.json({ error: "No demo/figure steer with that message id" }, { status: 400 });

	// Honesty: the target must actually be a demo/figure steer...
	const target = chat.messages.find((m) => m.id === input.messageId);
	if (target) {
		const details = (target as { details?: unknown }).details as Partial<SteerDetails> | undefined;
		if (!details || (details.kind !== "demo" && details.kind !== "visual")) return noSteer();
		const messages = setSteerUiInverted(chat.messages, input.messageId, input.inverted);
		stores.chatStore.saveMessages(id, messages);
		return Response.json({ ok: true });
	}

	// ...or the one a finished demo/figure job of this chat still owes. A
	// view preference is not job activity: the job's time stays.
	const job = stores.jobStore.listJobs(id).find((candidate) => steerIdOf(candidate.id) === input.messageId);
	if (!job || (job.kind !== "demo" && job.kind !== "visual") || job.delivery?.kind !== "result" || job.delivery.status !== "pending") {
		return noSteer();
	}
	stores.jobStore.updateJob(job.id, { ui: { ...job.ui, inverted: input.inverted }, updatedAt: job.updatedAt });
	return Response.json({ ok: true });
}
