/**
 * THE EXAM OVERVIEW (finals-week plan #9): one project at a glance for the
 * home dashboard and the graph's status strip — the exam date and goal, the
 * flashcards due today, the open mistakes and blind spots, the weakest
 * propositions, and the session last worked on.
 */
import { getGraph } from "../core/graph.ts";
import { weakestNodes } from "../core/mastery.ts";
import type { ProjectOverview } from "../core/contracts/projects.ts";
import { currentProjectOf } from "../core/projects.ts";
import { learningSummary } from "./mistakes.ts";
import { getPluginHost } from "./plugins.ts";
import { ProjectError } from "./projects.ts";
import { graphStoreFor, stores } from "./stores.ts";

/** Weak propositions listed, at most. */
const WEAK_SHOWN = 5;

type DueReader = () => Promise<number | null>;

/** Today's due count from the Flashcards plugin's own statistics:
 *  due[0] is everything overdue, due[1] today. */
const flashcardsDue: DueReader = async () => {
	try {
		const host = await getPluginHost();
		if (!host.list().some((p) => p.id === "flashcards" && p.enabled)) return null;
		const state = await host.call("flashcards", "get-state", {}) as { statistics?: { due?: { count?: unknown }[] } } | null;
		const due = state?.statistics?.due;
		if (!Array.isArray(due)) return null;
		const count = (row: { count?: unknown } | undefined) => typeof row?.count === "number" ? row.count : 0;
		return count(due[0]) + count(due[1]);
	} catch {
		return null;
	}
};

export async function projectOverview(projectId: string, readDue: DueReader = flashcardsDue): Promise<ProjectOverview> {
	const state = stores.projectStore.read();
	const project = state.projects.find((p) => p.id === projectId);
	if (!project) throw new ProjectError("No such project", 404, "not_found");
	const { mistakes, mastery } = learningSummary(projectId);
	let nodes: ReturnType<typeof getGraph>["nodes"] = [];
	try { nodes = getGraph(graphStoreFor(projectId)).nodes; } catch { /* no graph yet */ }
	const byId = new Map(nodes.map((n) => [n.id, n]));
	const weakNodes = weakestNodes(mastery, WEAK_SHOWN).flatMap((id) => {
		const node = byId.get(id);
		return node ? [{ id, name: node.name, statement: node.statement, status: mastery[id]!.status }] : [];
	});
	const weakCount = Object.values(mastery).filter((m) => m.status === "needs-attention" || m.status === "shaky").length;
	const latest = stores.chatStore.listChats()
		.filter((c) => c.projectId === projectId && c.kind !== "intake" && c.flow !== "verify" && !c.archivedAt)
		.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
	return {
		projectId,
		name: project.name,
		...(project.examDate ? { examDate: project.examDate } : {}),
		...(project.goal ? { goal: project.goal } : {}),
		dueCards: currentProjectOf(state) === projectId ? await readDue() : null,
		mistakes,
		weakCount,
		weakNodes,
		latestSession: latest ? { id: latest.id, title: latest.title, kind: latest.kind, updatedAt: latest.updatedAt } : null,
	};
}
