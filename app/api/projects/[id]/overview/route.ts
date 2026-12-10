import { ProjectError, projectOverview } from "@/src/server";

export const dynamic = "force-dynamic";

/**
 * GET /api/projects/[id]/overview — the project at a glance (finals-week
 * plan #9): exam date and goal, flashcards due today, open mistakes and
 * blind spots, the weakest propositions, the latest session.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
	const { id } = await params;
	try {
		return Response.json(await projectOverview(id));
	} catch (error) {
		if (error instanceof ProjectError) return Response.json({ error: error.message, code: error.code }, { status: error.status });
		return Response.json({ error: "Could not read the overview." }, { status: 500 });
	}
}
