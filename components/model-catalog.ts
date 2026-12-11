"use client";

import { useCallback, useEffect, useState } from "react";
import type { ModelCatalogRefreshResponse, ModelCatalogResponse } from "@/src/core";
import { onSettingsSaved } from "@/components/settings-signal";

// Shared stale-while-revalidate catalog. Metadata refreshes retain the last
// good snapshot; connection changes clear selectable models immediately.
const STORAGE_KEY = "lh:model-catalog:v1";

function readStoredCatalog(): ModelCatalogResponse | undefined {
	try {
		if (typeof window === "undefined" || !window.localStorage) return undefined;
		const raw = window.localStorage.getItem(STORAGE_KEY);
		if (!raw) return undefined;
		const parsed: unknown = JSON.parse(raw);
		if (!parsed || typeof parsed !== "object" || !Array.isArray((parsed as ModelCatalogResponse).models)) return undefined;
		return parsed as ModelCatalogResponse;
	} catch {
		return undefined;
	}
}

function writeStoredCatalog(value: ModelCatalogResponse | undefined): void {
	try {
		if (typeof window === "undefined" || !window.localStorage) return;
		if (value) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
		else window.localStorage.removeItem(STORAGE_KEY);
	} catch {
		// Private mode / quota errors are non-fatal.
	}
}

let catalogCache: ModelCatalogResponse | undefined;
let storageSeeded = false;
let catalogError = false;
let catalogInflight: Promise<void> | undefined;
let catalogGeneration = 0;
let stopCatalogSignals: (() => void) | undefined;
const catalogReaders = new Set<() => void>();
const publishCatalog = () => { for (const reader of catalogReaders) reader(); };

function fetchCatalog(revalidate = false): void {
	if (revalidate) { catalogGeneration++; catalogInflight = undefined; }
	if (catalogInflight) return;
	const generation = catalogGeneration;
	catalogError = false;
	publishCatalog();
	catalogInflight = fetch("/api/models")
		.then((r) => { if (!r.ok) throw new Error(`catalog request failed: ${r.status}`); return r.json() as Promise<ModelCatalogResponse>; })
		.then((c) => {
			if (generation === catalogGeneration) { catalogCache = c; writeStoredCatalog(c); catalogError = false; publishCatalog(); }
		})
		.catch(() => {
			if (generation === catalogGeneration) { catalogError = true; publishCatalog(); }
		})
		.finally(() => { if (generation === catalogGeneration) catalogInflight = undefined; });
}

/** Explicit settings action, separate from ordinary reads/rereads. */
export async function refreshRemoteModelCatalog() {
	const generation = catalogGeneration;
	const response = await fetch("/api/models", { method: "POST" });
	if (!response.ok) throw new Error("Model catalog refresh failed");
	const { outcome, catalog } = await response.json() as ModelCatalogRefreshResponse;
	if (generation === catalogGeneration) {
		catalogGeneration++;
		catalogInflight = undefined;
		catalogCache = catalog;
		writeStoredCatalog(catalog);
		catalogError = false;
		publishCatalog();
	} else {
		// A settings/connection change superseded this response. Re-read the
		// local catalog instead of reviving a stale selection or connection.
		fetchCatalog(true);
	}
	return outcome;
}

export function useModelCatalog(): { catalog: ModelCatalogResponse | undefined; failed: boolean; refresh: () => void } {
	const [snapshot, setSnapshot] = useState(() => ({ catalog: catalogCache, failed: catalogError }));
	useEffect(() => {
		if (!storageSeeded) {
			storageSeeded = true;
			if (!catalogCache) catalogCache = readStoredCatalog();
		}
		const first = catalogReaders.size === 0;
		const read = () => setSnapshot({ catalog: catalogCache, failed: catalogError });
		catalogReaders.add(read);
		if (first) {
			stopCatalogSignals = onSettingsSaved((section) => {
				if (section === "keys" || section === "claudeCode" || section === "billing") {
					catalogGeneration++; catalogInflight = undefined; catalogCache = undefined; writeStoredCatalog(undefined);
					fetchCatalog();
				} else if (section === "antigravity" || section === "models") {
					fetchCatalog(true);
				}
			});
			fetchCatalog(true);
		} else fetchCatalog();
		read();
		return () => { catalogReaders.delete(read); if (!catalogReaders.size) { stopCatalogSignals?.(); stopCatalogSignals = undefined; } };
	}, []);
	const refresh = useCallback(() => fetchCatalog(true), []);
	return { ...snapshot, refresh };
}
