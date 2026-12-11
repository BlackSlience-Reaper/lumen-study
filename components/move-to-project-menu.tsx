"use client";

import { ContextMenuItem, ContextMenuSubmenu } from "@/components/context-menu";
import { moveTargets } from "@/components/move-session";
import { useSidebarStrings } from "@/components/i18n/sidebar";

/**
 * The session context menu's "Move to project ›" row: a submenu of the OTHER
 * projects. With no other project there is nothing to list, so no row.
 */
export function MoveToProjectSubmenu({ projects, sessionProjectId, onMove, label: labelProp }: {
	projects: readonly { id: string; name: string }[];
	sessionProjectId: string;
	onMove: (projectId: string) => void;
	/** The row's text; a batch says how many sessions move. */
	label?: string;
}) {
	const s = useSidebarStrings();
	if (moveTargets(projects, sessionProjectId).length === 0) return null;
	return (
		<ContextMenuSubmenu id="move-project" testid="ctx-move" listTestid="ctx-move-list" label={labelProp ?? s.moveToProject}>
			<MoveToProjectChoices projects={projects} sessionProjectId={sessionProjectId} onMove={onMove} />
		</ContextMenuSubmenu>
	);
}

/** The submenu's rows: every project but the session's own. */
export function MoveToProjectChoices({ projects, sessionProjectId, onMove }: {
	projects: readonly { id: string; name: string }[];
	sessionProjectId: string;
	onMove: (projectId: string) => void;
}) {
	return (
		<>
			{moveTargets(projects, sessionProjectId).map((p) => (
				<ContextMenuItem key={p.id} testid={`ctx-move-${p.id}`} label={p.name} onSelect={() => onMove(p.id)} />
			))}
		</>
	);
}
