import { mistakesView, projectFromQuery, resolveProjectId, setMistakeMastered } from "@/src/server";

export const dynamic = "force-dynamic";

// The mistakes book (finals-week plan #6): GET ?projectId= reads one
// project's mistakes (absent: the current project); PATCH {projectId?, id,
// mastered} marks one conquered or opens it again.

export async function GET(request: Request) {
	const project = projectFromQuery(request);
	if (!project.ok) return Response.json({ error: project.error }, { status: project.status });
	try { return Response.json(mistakesView(project.projectId)); }
	catch { return Response.json({ error: "Could not read the mistakes." }, { status: 500 }); }
}

export async function PATCH(request: Request) {
	const body = await request.json().catch(() => null) as { projectId?: unknown; id?: unknown; mastered?: unknown } | null;
	if (!body || typeof body.id !== "string" || typeof body.mastered !== "boolean") return Response.json({ error: "Expected { id, mastered }." }, { status: 400 });
	const project = resolveProjectId(body.projectId);
	if (!project.ok) return Response.json({ error: project.error }, { status: project.status });
	if (!setMistakeMastered(project.projectId, body.id, body.mastered)) return Response.json({ error: "No such mistake." }, { status: 404 });
	return Response.json(mistakesView(project.projectId));
}
