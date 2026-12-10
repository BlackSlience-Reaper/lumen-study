/**
 * The mistakes book's read model (finals-week plan #6) and the graph's
 * mastery colors (plan #5): one project's graded answers across its
 * sessions, joined with the session titles, their folders, the graph
 * propositions each answer is about, and the learner's conquered marks.
 * Sessions are re-read only when they changed.
 */
import { collectGraded, isMistake, type GradedSource, type Mistake, type MistakeNode, type MistakesView } from "../core/mistakes.ts";
import { masteryByNode, type MasteryEvidence, type NodeMastery } from "../core/mastery.ts";
import { getGraph } from "../core/graph.ts";
import { placementOf } from "../core/source-organization.ts";
import type { ChatSummary } from "../core/contracts/chat.ts";
import { mistakeMarks } from "../store/mistakes.ts";
import { graphStoreFor, sourceOrganizationStoreFor, stores } from "./stores.ts";

interface CacheEntry { updatedAt: string; graded: GradedSource[] }
interface MistakesGlobal { __lhGradedCache?: Map<string, CacheEntry> }
/** One cache per server process (Next compiles each route separately). */
const cache: Map<string, CacheEntry> = ((globalThis as typeof globalThis & MistakesGlobal).__lhGradedCache ??= new Map());

/** Nodes shown per mistake, at most. */
const MAX_SHOWN_NODES = 4;

function sessionGraded(chatId: string, updatedAt: string): GradedSource[] {
	const hit = cache.get(chatId);
	if (hit?.updatedAt === updatedAt) return hit.graded;
	const chat = stores.chatStore.getChat(chatId);
	const graded = chat ? collectGraded(chatId, chat.messages) : [];
	cache.set(chatId, { updatedAt, graded });
	return graded;
}

interface Evidence {
	entries: { item: GradedSource; chat: ChatSummary; nodes: MistakeNode[] }[];
	nodeIds: string[];
	organization: ReturnType<ReturnType<typeof sourceOrganizationStoreFor>["read"]> | null;
	mastered: Record<string, string>;
}

/** Every graded answer in the project, with the propositions it is about. */
function projectEvidence(projectId: string): Evidence {
	const chats = stores.chatStore.listChats().filter((c) => c.projectId === projectId && c.kind !== "intake" && c.flow !== "verify");
	let nodes: ReturnType<typeof getGraph>["nodes"] = [];
	try { nodes = getGraph(graphStoreFor(projectId)).nodes; } catch { /* an unreadable graph leaves the answers without nodes */ }
	const byId = new Map(nodes.map((n) => [n.id, n]));
	// (chatId, messageId) → the propositions extracted from that passage.
	const byPassage = new Map<string, MistakeNode[]>();
	for (const node of nodes) {
		for (const point of node.provenance) {
			if (!point.messageId) continue;
			const key = `${point.chatId}\u0000${point.messageId}`;
			const list = byPassage.get(key) ?? [];
			if (!list.some((n) => n.id === node.id)) list.push({ id: node.id, name: node.name, statement: node.statement });
			byPassage.set(key, list);
		}
	}
	const entries = chats.flatMap((chat) => sessionGraded(chat.id, chat.updatedAt).map((item) => {
		const found: MistakeNode[] = [];
		const add = (node: MistakeNode | undefined) => { if (node && !found.some((n) => n.id === node.id)) found.push(node); };
		for (const id of item.targetIds) { const n = byId.get(id); add(n && { id: n.id, name: n.name, statement: n.statement }); }
		for (const passage of item.passageIds) for (const node of byPassage.get(`${chat.id}\u0000${passage}`) ?? []) add(node);
		return { item, chat, nodes: found };
	}));
	let organization: Evidence["organization"] = null;
	try { organization = sourceOrganizationStoreFor(projectId).read(); } catch { /* no folders */ }
	return { entries, nodeIds: nodes.map((n) => n.id), organization, mastered: mistakeMarks.mastered() };
}

export function mistakesView(projectId: string): MistakesView {
	const { entries, organization, mastered } = projectEvidence(projectId);
	const mistakes: Mistake[] = [];
	for (const { item, chat, nodes } of entries) {
		if (!isMistake(item)) continue;
		const { passageIds: _passages, targetIds: _targets, ...rest } = item;
		mistakes.push({
			...rest,
			sessionTitle: chat.title,
			folderId: organization ? placementOf(organization, chat.id)?.folderId ?? null : null,
			nodes: nodes.slice(0, MAX_SHOWN_NODES),
			...(mastered[item.id] ? { masteredAt: mastered[item.id] } : {}),
		});
	}
	const folders = (organization?.folders ?? []).map((f) => ({ id: f.id, name: f.name, parentId: f.parentId }));
	return { projectId, mistakes, folders };
}

/** Mark a mistake conquered, or open it again. False when it is not one of
 *  this project's mistakes. */
export function setMistakeMastered(projectId: string, id: string, mastered: boolean): boolean {
	if (!mistakesView(projectId).mistakes.some((m) => m.id === id)) return false;
	mistakeMarks.setMastered(id, mastered);
	return true;
}

export interface MasteryView {
	projectId: string;
	/** Every proposition's status; ids missing from it are unpracticed. */
	mastery: Record<string, NodeMastery>;
}

function masteryOfEvidence({ entries, nodeIds, mastered }: Evidence): Record<string, NodeMastery> {
	const evidence: MasteryEvidence[] = entries
		.filter((e) => e.nodes.length > 0)
		.map(({ item, nodes }) => ({
			nodeIds: nodes.map((n) => n.id),
			kind: item.kind,
			...(item.kind !== "pass" && mastered[item.id] ? { conquered: true } : {}),
			at: item.answeredAt,
		}));
	return masteryByNode(nodeIds, evidence);
}

/** How well each of the project's propositions is known (finals-week plan #5). */
export function masteryView(projectId: string): MasteryView {
	return { projectId, mastery: masteryOfEvidence(projectEvidence(projectId)) };
}

export interface LearningSummary {
	/** Mistakes not yet conquered, the blind spots among them, and the conquered. */
	mistakes: { open: number; blindSpots: number; conquered: number };
	mastery: Record<string, NodeMastery>;
}

/** The mistakes counts and the mastery in one read (the exam overview, plan #9). */
export function learningSummary(projectId: string): LearningSummary {
	const evidence = projectEvidence(projectId);
	const mistakes = { open: 0, blindSpots: 0, conquered: 0 };
	for (const { item } of evidence.entries) {
		if (!isMistake(item)) continue;
		if (evidence.mastered[item.id]) { mistakes.conquered++; continue; }
		mistakes.open++;
		if (item.kind === "blind-spot") mistakes.blindSpots++;
	}
	return { mistakes, mastery: masteryOfEvidence(evidence) };
}
