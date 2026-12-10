/** The exam date and the project overview (finals-week plan #9): the date and
 * goal on a project record and its routes, the countdown arithmetic, the
 * overview read model, and the dialog requests that set them. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, beforeEach, it } from "node:test";
import { daysUntil, isExamDate, localDay, type GraphNode, type LhMessage, type ProjectOverview } from "../src/core/index.ts";
import { newProjectRequest, projectSettingsRequest } from "../components/project-dialogs.tsx";
import { parseProjectsSnapshot } from "../components/project-context.tsx";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "lh-exam-"));
process.env.LH_DATA_DIR = root; process.env.LH_AUTH_FILE = path.join(root, "auth.json");
fs.writeFileSync(process.env.LH_AUTH_FILE, "{}\n");
const projectsRoute = await import("../app/api/projects/route.ts");
const projectRoute = await import("../app/api/projects/[id]/route.ts");
const overviewRoute = await import("../app/api/projects/[id]/overview/route.ts");
const { projectOverview } = await import("../src/server/project-overview.ts");
const { projectStore } = await import("../src/store/projects.ts");
const { stores, graphStoreFor } = await import("../src/server/stores.ts");
beforeEach(() => { fs.rmSync(root, { recursive: true, force: true }); fs.mkdirSync(root); fs.writeFileSync(process.env.LH_AUTH_FILE!, "{}\n"); });
after(() => fs.rmSync(root, { recursive: true, force: true }));

const json = (method: string, body: unknown) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const params = (id: string) => ({ params: Promise.resolve({ id }) });
type Project = { id: string; examDate?: string; goal?: string };
const patch = async (id: string, body: unknown) => projectRoute.PATCH(new Request("http://localhost", json("PATCH", body)), params(id));

it("counts whole calendar days and knows a real date", () => {
	assert.equal(daysUntil("2026-12-25", "2026-12-11"), 14);
	assert.equal(daysUntil("2026-12-11", "2026-12-11"), 0);
	assert.equal(daysUntil("2026-12-10", "2026-12-11"), -1);
	assert.equal(daysUntil("2027-03-29", "2027-03-27"), 2, "across a daylight-saving change");
	assert.equal(localDay(new Date(2026, 0, 5, 23, 30)), "2026-01-05");
	assert.ok(isExamDate("2028-02-29"));
	assert.ok(!isExamDate("2026-02-30") && !isExamDate("2026-1-5") && !isExamDate("tomorrow") && !isExamDate(20261211));
});

it("keeps a project's exam date and goal: set on create, changed, cleared, refused when not a date", async () => {
	const created = await projectsRoute.POST(new Request("http://localhost/api/projects", json("POST", { name: "Calculus", examDate: "2026-12-25", goal: "  An A  " })));
	assert.equal(created.status, 201);
	const calculus = ((await created.json()) as { project: Project }).project;
	assert.deepEqual([calculus.examDate, calculus.goal], ["2026-12-25", "An A"]);

	const moved = ((await (await patch(calculus.id, { examDate: "2026-12-28" })).json()) as { project: Project }).project;
	assert.deepEqual([moved.examDate, moved.goal], ["2026-12-28", "An A"], "the goal stays when only the date changes");
	const cleared = ((await (await patch(calculus.id, { examDate: null, goal: "" })).json()) as { project: Project }).project;
	assert.equal("examDate" in cleared || "goal" in cleared, false);

	assert.equal((await patch(calculus.id, { examDate: "2026-02-30" })).status, 400);
	assert.equal((await patch(calculus.id, { goal: 5 })).status, 400);
	assert.equal(((await (await patch(calculus.id, { goal: "x".repeat(300) })).json()) as { project: Project }).project.goal!.length, 200);

	// A hand-edited registry with a broken date reads without it.
	const state = projectStore.read();
	fs.writeFileSync(path.join(root, "projects.json"), JSON.stringify({ ...state, projects: state.projects.map((p) => p.id === calculus.id ? { ...p, examDate: "soon" } : p) }));
	assert.equal(projectStore.read().projects.find((p) => p.id === calculus.id)!.examDate, undefined);
});

let clock = Date.parse("2026-12-01T10:00:00Z");
const tick = () => (clock += 60_000);
const assistant = (id: string, content: unknown[]): LhMessage => ({
	id, role: "assistant", content, api: "faux", provider: "faux", model: "faux",
	usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
	stopReason: "toolUse", timestamp: tick(),
} as unknown as LhMessage);
const quiz = (id: string, correct: boolean, confidence?: number): LhMessage[] => [
	assistant(`ask_${id}`, [{ type: "toolCall", id, name: "quiz", arguments: { question: id, options: [{ label: "Yes", value: "y" }, { label: "No", value: "n" }], correctAnswer: "y" } }]),
	{
		id: `r_${id}`, role: "toolResult", toolCallId: id, toolName: "quiz", content: [{ type: "text", text: "{}" }], isError: false, timestamp: tick(),
		details: {
			kind: "quiz", tool: "quiz", questionText: id, dontKnow: false, options: [{ index: 1, label: "Yes" }, { index: 2, label: "No" }],
			answers: [correct ? { index: 1, label: "Yes", value: "y" } : { index: 2, label: "No", value: "n" }], correctIndices: [1], correct,
			...(confidence !== undefined ? { confidence } : {}), answeredAt: new Date(clock).toISOString(),
		},
	} as unknown as LhMessage,
];
const node = (id: string, chatId: string, messageId: string): GraphNode =>
	({ id, name: id.toUpperCase(), statement: `${id} statement`, aliases: [], createdAt: "2026-12-01", provenance: [{ chatId, messageId }] });

it("reads the overview: exam, due cards for the current project only, mistakes, weak points, last session", async () => {
	await patch("default", { examDate: "2026-12-25", goal: "Pass" });
	const older = stores.chatStore.createChat("Limits");
	stores.chatStore.saveMessages(older.id, [
		{ id: "u1", role: "user", content: "Teach me", timestamp: tick() } as unknown as LhMessage,
		assistant("t1", [{ type: "text", text: "Limits." }]),
		...quiz("q1", false, 90),
		...quiz("q2", false),
	]);
	const archived = stores.chatStore.createChat("Archived");
	stores.chatStore.saveMessages(archived.id, [assistant("x", [{ type: "text", text: "old" }])]);
	stores.chatStore.setChatArchived(archived.id, true);
	graphStoreFor("default").appendNode(node("n_limit", older.id, "t1"));
	graphStoreFor("default").appendNode(node("n_other", "elsewhere", "x"));

	let asked = 0;
	const overview: ProjectOverview = await projectOverview("default", async () => { asked++; return 7; });
	assert.equal(overview.examDate, "2026-12-25");
	assert.equal(overview.goal, "Pass");
	assert.equal(overview.dueCards, 7);
	assert.deepEqual(overview.mistakes, { open: 2, blindSpots: 1, conquered: 0 });
	assert.equal(overview.weakCount, 1);
	assert.deepEqual(overview.weakNodes.map((n) => [n.id, n.status]), [["n_limit", "needs-attention"]]);
	assert.deepEqual([overview.latestSession?.id, overview.latestSession?.title], [older.id, "Limits"], "the newer archived session is passed over");

	const other = ((await (await projectsRoute.POST(new Request("http://localhost/api/projects", json("POST", { name: "Other" })))).json()) as { project: Project }).project;
	const elsewhere = await projectOverview(other.id, async () => { asked++; return 7; });
	assert.equal(elsewhere.dueCards, null, "cards follow the current project");
	assert.equal(asked, 1);
	assert.deepEqual([elsewhere.examDate, elsewhere.latestSession, elsewhere.weakNodes], [undefined, null, []]);

	assert.equal((await overviewRoute.GET(new Request("http://localhost"), params("p-000000000000"))).status, 404);
});

it("sends the exam fields from the dialogs only when set or changed, and reads them back", () => {
	assert.deepEqual(newProjectRequest("Calc", "", "en", { examDate: "2026-12-25", goal: "  A  " }),
		{ ok: true, body: { name: "Calc", instructions: "", examDate: "2026-12-25", goal: "A" } });
	assert.deepEqual(newProjectRequest("Calc", "", "en", { examDate: "", goal: " " }), { ok: true, body: { name: "Calc", instructions: "" } });
	const project = { name: "Calc", instructions: "", examDate: "2026-12-25", goal: "A" };
	assert.deepEqual(projectSettingsRequest(project, "Calc", "", "en", { examDate: "2026-12-25", goal: "A" }), { ok: true, body: null });
	assert.deepEqual(projectSettingsRequest(project, "Calc", "", "en", { examDate: "", goal: "" }), { ok: true, body: { examDate: null, goal: "" } });
	assert.deepEqual(projectSettingsRequest({ name: "Calc", instructions: "" }, "Calc", "", "en", { examDate: "2027-01-08", goal: "" }), { ok: true, body: { examDate: "2027-01-08" } });
	const snapshot = parseProjectsSnapshot({ current: "default", projects: [{ id: "default", name: "D", instructions: "", examDate: "2026-12-25", goal: "A" }, { id: "p", name: "P", examDate: "nope", goal: 3 }] });
	assert.deepEqual(snapshot!.projects.map((p) => [p.examDate, p.goal]), [["2026-12-25", "A"], [undefined, undefined]]);
});
