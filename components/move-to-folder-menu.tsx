"use client";

import { FolderIcon } from "lucide-react";
import { folderChoices, type SourceOrganization } from "@/src/core";
import { ContextMenuItem, ContextMenuSubmenu } from "@/components/context-menu";
import { useSidebarStrings } from "@/components/i18n/sidebar";

/**
 * "Move to folder ›" (owner, 2026-12-11): the sidebar menus' way to do what
 * dragging does. The submenu lists Top level, then the folder tree (A–Z,
 * indented); the current place carries ✓. A folder's own menu leaves out the
 * folder and everything under it. No row when there is nowhere else to go.
 */
export function MoveToFolderSubmenu({ organization, current, excludeSubtree, label, testid, onMove }: {
	organization: SourceOrganization;
	/** Where the item is now (null: top level); undefined for a selection. */
	current: string | null | undefined;
	excludeSubtree?: string;
	label?: string;
	/** Row testid; the submenu is `${testid}-list`, its rows `${testid}-<id>` and `${testid}-top`. */
	testid: string;
	onMove: (folderId: string | null) => void;
}) {
	const s = useSidebarStrings();
	// No folder to list: only Top level would remain, where the item already is.
	if (folderChoices(organization, excludeSubtree).length === 0) return null;
	return (
		<ContextMenuSubmenu id="move-folder" testid={testid} listTestid={`${testid}-list`} label={label ?? s.moveToFolder}>
			<MoveToFolderChoices organization={organization} current={current} excludeSubtree={excludeSubtree} testid={testid} onMove={onMove} />
		</ContextMenuSubmenu>
	);
}

/** The submenu's rows. */
export function MoveToFolderChoices({ organization, current, excludeSubtree, testid, onMove }: {
	organization: SourceOrganization;
	current: string | null | undefined;
	excludeSubtree?: string;
	testid: string;
	onMove: (folderId: string | null) => void;
}) {
	const s = useSidebarStrings();
	const mark = (id: string | null) => (current === undefined ? undefined : current === id);
	return (
		<>
			<ContextMenuItem testid={`${testid}-top`} label={s.topLevel} checked={mark(null)}
				onSelect={() => { if (current !== null) onMove(null); }} />
			{folderChoices(organization, excludeSubtree).map(({ folder, depth }) => (
				<ContextMenuItem key={folder.id} testid={`${testid}-${folder.id}`} label={folder.name} indent={depth} checked={mark(folder.id)}
					icon={<FolderIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />}
					onSelect={() => { if (current !== folder.id) onMove(folder.id); }} />
			))}
		</>
	);
}
