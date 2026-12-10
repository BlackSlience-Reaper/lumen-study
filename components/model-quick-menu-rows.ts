"use client";

import { useSyncExternalStore } from "react";
import { sanitizeUserSettings, type UserSettings } from "@/src/core";
import { notifySettingsSaved, onSettingsSaved } from "@/components/settings-signal";

/**
 * The model quick menu's edited rows (owner, 2026-12-11): per maker key
 * (model-vendor.ts), the models the user keeps in the quick menu. VIEW ONLY,
 * separate from the shortlist. A maker with no entry shows its computed
 * newest models; once the user removes a row (×) or ticks one in More models,
 * that maker's list is saved and is all the menu shows (an empty list
 * included). Saved in the settings record's `modelQuickMenu` section; entries
 * are never pruned (a disconnected provider keeps its rows).
 */
export type QuickMenuRef = { provider: string; id: string };
export type QuickMenuVendors = ReadonlyMap<string, readonly QuickMenuRef[]>;

const NOTHING_EDITED: QuickMenuVendors = new Map();

/** One map per window, shared by every quick menu: read on the first opening,
 *  then kept in memory; each edit writes the whole section back. */
function createQuickMenuRowsStore(request: typeof fetch, saved: () => void) {
	let vendors = new Map<string, readonly QuickMenuRef[]>();
	/** undefined until the first read settles (the menu's loading state). */
	let snapshot: QuickMenuVendors | undefined;
	/** A successful read backs `vendors`. Until then a write would replace the
	 *  saved section with a partial one, so edits stay in memory only. */
	let loaded = false;
	let reading: Promise<void> | null = null;
	let writing = false;
	let unsaved = false;
	let revision = 0;
	const listeners = new Set<() => void>();
	const publish = () => {
		snapshot = new Map(vendors);
		for (const listener of listeners) listener();
	};

	function load(refresh = false): Promise<void> {
		if (writing) return Promise.resolve(); // the map in memory is the newer one
		if (reading) return reading;
		if (loaded && !refresh) return Promise.resolve();
		const version = revision;
		reading = Promise.resolve().then(async () => {
			try {
				const res = await request("/api/settings");
				if (!res.ok) throw new Error(`HTTP ${res.status}`);
				const body = await res.json() as { settings: UserSettings | null };
				if (!("settings" in body)) throw new Error("no settings in the response");
				const saved = sanitizeUserSettings(body.settings)?.modelQuickMenu?.vendors ?? {};
				if (version !== revision) return; // edited meanwhile: memory is newer
				vendors = new Map(Object.entries(saved));
				loaded = true;
				publish();
			} catch (error) {
				console.warn("[model-quick-menu] could not read the edited rows", error);
				// Unknown edits: the menu shows the computed rows; the next opening retries.
				if (snapshot === undefined) publish();
			} finally {
				reading = null;
			}
		});
		return reading;
	}

	async function flush() {
		writing = true;
		while (unsaved) {
			unsaved = false;
			try {
				const res = await request("/api/settings/modelQuickMenu", {
					method: "PUT", headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ vendors: Object.fromEntries(vendors) }),
				});
				if (!res.ok) throw new Error(`HTTP ${res.status}`);
				saved();
			} catch (error) {
				// The edit holds for this window; the next edit sends the whole map again.
				console.warn("[model-quick-menu] could not save the edited rows", error);
			}
		}
		writing = false;
	}

	function commit() {
		revision++;
		publish();
		if (!loaded) {
			console.warn("[model-quick-menu] not saved: the saved rows have not been read");
			return;
		}
		unsaved = true;
		if (!writing) void flush();
	}

	return {
		load,
		/** Replace one maker's rows (the edited list, whole). */
		setVendor(vendorKey: string, models: readonly QuickMenuRef[]) {
			vendors.set(vendorKey, models.map(({ provider, id }) => ({ provider, id })));
			commit();
		},
		/** Return one maker to its computed newest rows. */
		resetVendor(vendorKey: string) {
			if (!vendors.delete(vendorKey)) return;
			commit();
		},
		getSnapshot: () => snapshot,
		// Nothing is edited in a static render (no menu is open on the server).
		getServerSnapshot: (): QuickMenuVendors | undefined => NOTHING_EDITED,
		subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
	};
}

let announcingSave = false;
const store = createQuickMenuRowsStore((...args) => fetch(...args), () => {
	// Our own readers already hold the map that was just written.
	announcingSave = true;
	try { notifySettingsSaved("modelQuickMenu"); } finally { announcingSave = false; }
});
let readers = 0;
let stopSignals: (() => void) | undefined;

function subscribe(listener: () => void) {
	const off = store.subscribe(listener);
	if (readers++ === 0) {
		stopSignals = onSettingsSaved((section) => {
			if (section === "modelQuickMenu" && !announcingSave) void store.load(true);
		});
		void store.load();
	}
	return () => { off(); if (--readers === 0) { stopSignals?.(); stopSignals = undefined; } };
}

/** `vendors` is undefined until the saved rows are known (the first menu
 *  opening of a window) — the menu shows its loading state meanwhile. */
export function useQuickMenuRows() {
	const vendors = useSyncExternalStore(subscribe, store.getSnapshot, store.getServerSnapshot);
	return { vendors, setVendor: store.setVendor, resetVendor: store.resetVendor };
}
