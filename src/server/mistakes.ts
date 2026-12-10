/**
 * The mistakes book's read model (finals-week plan #6): one project's
 * mistakes across its sessions, joined with the session titles, their
 * folders, the graph propositions each mistake is about, and the learner's
 * conquered marks. Sessions are re-read only when they changed.
 */
import { collectMistakes, type Mistake, type MistakeNode, type MistakeSource, type MistakesView } from "../core/mistakes.ts";
import { getGraph } from "../core/graph.ts";
import { placementOf } from "../core/source-organization.ts";
import { mistakeMarks } from "../store/mistakes.ts";
import { graphStoreFor, sourceOrganizationStoreFor, stores } from "./stores.ts";

interface CacheEntry { updatedAt: string; mistakes: MistakeSource[] }
interface MistakesGlobal { __lhMistakeCache?: Map<string, CacheEntry> }
/** One cache per server process (Next compiles each route separately). */
const cache: Map<string, CacheEntry> = ((globalThis as typeof globalThis & MistakesGlobal).__lhMistakeCache ??= new Map());

/** Nodes per mistake, at most. */
const MAX_NODES = 4;

function sessionMistakes(chatId: string, updatedAt: string): MistakeSource[] {
	const hit = cache.get(chatId);
	if (hit?.updatedAt === updatedAt) return hit.mistakes;
	const chat = stores.chatStore.getChat(chatId);
	const mistakes = chat ? collectMistakes(chatId, chat.messages) : [];
	cache.set(chatId, { updatedAt, mistakes });
	return mistakes;
}

export function mistakesView(projectId: string): MistakesView {
	const chats = stores.chatStore.listChats().filter((c) => c.projectId === projectId && c.kind !== "intake" && c.flow !== "verify");
	const sources = chats.flatMap((chat) => sessionMistakes(chat.id, chat.updatedAt).map((m) => ({ m, chat })));
	let nodes: ReturnType<typeof getGraph>["nodes"] = [];
	try { nodes = getGraph(graphStoreFor(projectId)).nodes; } catch { /* an unreadable graph leaves the mistakes without nodes */ }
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
	let organization: ReturnType<ReturnType<typeof sourceOrganizationStoreFor>["read"]> | null = null;
	try { organization = sourceOrganizationStoreFor(projectId).read(); } catch { /* no folders */ }
	const mastered = mistakeMarks.mastered();
	const mistakes: Mistake[] = sources.map(({ m, chat }) => {
		const { passageIds, targetIds, ...rest } = m;
		const found: MistakeNode[] = [];
		const add = (node: MistakeNode | undefined) => { if (node && found.length < MAX_NODES && !found.some((n) => n.id === node.id)) found.push(node); };
		for (const id of targetIds) { const n = byId.get(id); add(n && { id: n.id, name: n.name, statement: n.statement }); }
		for (const passage of passageIds) for (const node of byPassage.get(`${chat.id}\u0000${passage}`) ?? []) add(node);
		const folderId = organization ? placementOf(organization, chat.id)?.folderId ?? null : null;
		return {
			...rest,
			sessionTitle: chat.title,
			folderId,
			nodes: found,
			...(mastered[m.id] ? { masteredAt: mastered[m.id] } : {}),
		};
	});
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
