import { masteryView, projectFromQuery } from "@/src/server";

export const dynamic = "force-dynamic";

// How well each proposition is known (finals-week plan #5), from the
// learner's graded answers: GET ?projectId= (absent: the current project).
export async function GET(request: Request) {
	const project = projectFromQuery(request);
	if (!project.ok) return Response.json({ error: project.error }, { status: project.status });
	try { return Response.json(masteryView(project.projectId)); }
	catch { return Response.json({ error: "Could not read the mastery." }, { status: 500 }); }
}
