/**
 * /api/graph/import/ocr?job=<id> — a confirmed OCR run's progress (GET:
 * pages read of pages to read) and its cancel (DELETE; one sent while the
 * upload or conversion still runs is held until the run starts). The run
 * itself is the import request that carries the same job id (finals-week
 * plan #7).
 */
import { cancelOcr, OCR_JOB_ID, ocrProgress } from "@/src/server";

export const dynamic = "force-dynamic";

function jobOf(request: Request): string | null {
	const job = new URL(request.url).searchParams.get("job");
	return job && OCR_JOB_ID.test(job) ? job : null;
}

export async function GET(request: Request) {
	const job = jobOf(request);
	if (!job) return Response.json({ error: "Invalid job id." }, { status: 400 });
	const progress = ocrProgress(job);
	return progress ? Response.json(progress) : Response.json({ error: "No such OCR run." }, { status: 404 });
}

export async function DELETE(request: Request) {
	const job = jobOf(request);
	if (!job) return Response.json({ error: "Invalid job id." }, { status: 400 });
	return Response.json({ cancelled: cancelOcr(job) });
}
