"use client";
/**
 * The Keys section (wave-5 polish, 2026-09-21 — owner design): a MINIMAL
 * key-value table. Provider left, masked key right, no description hints
 * (they took too much space), the "Get a key ↗" link a tiny muted guest.
 * Clicking a writable row unfolds a paste field + Save (+ Delete for a
 * file-sourced value) beneath it; Esc or a second click folds it away.
 * The Add-provider control is the LAST ROW of the table and uses the
 * app's shared dropdown look (ProviderMenuList — fuzzy search over the
 * 33 pi-ai providers).
 *
 * Owner rulings carried in:
 *  - Env-owned rows (a real environment variable owns the name — dev
 *    .env.local or launch env) render READ-ONLY + dimmed, no paste field:
 *    a paste box on a key the UI cannot make live would mislead.
 *  - OpenRouter is NOT special: one provider among 33, a row only when
 *    stored, otherwise it lives in the Add dropdown like everyone else.
 *  - Every API key lives on the Providers › API keys sub-page (2026-12-05):
 *    Models, Dictation, Search. Subscriptions sit on Providers itself.
 *    Unknown variables stay masked/read-only at the end of Models.
 *
 * API: GET /api/keys (masked statuses + the providers array), PUT
 * /api/keys/:id (shape-gated 400s land inline), DELETE. Saves take
 * effect immediately. Plaintext never returns from the store.
 * POST /api/keys/test (owner, 2026-12-11): the "Test" buttons on model
 * key rows, their paste editors and the custom endpoint send one tiny real
 * request with the key (saved, or the unsaved paste) and show the outcome.
 */

import { useEffect, useRef, useState } from "react";
import {
	AUTH_KEYS,
	CUSTOM_MODEL_DEFAULT_CONTEXT_WINDOW,
	CUSTOM_MODEL_DEFAULT_MAX_TOKENS,
	CUSTOM_PROVIDER,
	normalizeBaseUrl,
	type AuthKeyStatus,
	type AuthProviderInfo,
	type CustomModel,
	type CustomModelOverride,
} from "@/src/core";
import { SettingsGroup } from "./controls.tsx";
import { currentSettingsStrings, useSettingsStrings } from "./strings.ts";
import { ProviderMenuList } from "./model-menu.tsx";
import { useInteractionLayer, useInteractionLayers, useOptionalInteractionLayers } from "@/components/interaction-layers";
import { isInteractionScopeEligible } from "@/components/plugin-input-focus";
import { MenuShell } from "@/components/menu-shell";
import { notifySettingsSaved } from "@/components/settings-signal";
import { DictationLanguageSetting } from "@/components/dictation-language";

/** One pi-ai provider with plain API-key auth (the Platform seam —
 *  derived from pi-ai's own env-key table; no drift possible). */
export type ProviderKeyInfo = AuthProviderInfo;

interface KeysResponse {
	keys: AuthKeyStatus[];
	providers?: ProviderKeyInfo[];
	/** The desktop app can copy an OpenCode Zen / Go key from the local OpenCode CLI. */
	openCodeImport?: boolean;
}

/** OpenCode Zen and Go share this key; it is the one the import fills. */
const OPENCODE_KEY_VAR = "OPENCODE_API_KEY";

/** The custom endpoint's non-secret status (GET /api/custom-provider). */
interface CustomStatus {
	keyReuseRequired: boolean;
	revision: string;
	authMode: "keyless" | "apiKey";
	keySource: "env" | "file" | "none";
	baseUrl: string;
	models: CustomModel[];
	/** User pins by model id (context / max output / thinking). */
	overrides: Record<string, CustomModelOverride>;
	manualModels: string[];
	keyPresent: boolean;
}

async function readCustomStatus(inspectKey = false): Promise<CustomStatus> {
	const response = await fetch(`/api/custom-provider${inspectKey ? "?authMode=apiKey" : ""}`);
	if (!response.ok) throw new Error(currentSettingsStrings().keysCustomLoadFailed);
	const cp = await response.json() as Partial<CustomStatus>;
	return { keyReuseRequired: Boolean(cp.keyReuseRequired), revision: response.headers.get("etag") ?? "", authMode: cp.authMode ?? "keyless", keySource: cp.keySource ?? "none", baseUrl: cp.baseUrl ?? "", models: cp.models ?? [], overrides: cp.overrides ?? {}, manualModels: cp.manualModels ?? [], keyPresent: Boolean(cp.keyPresent) };
}

/** What a "Test" button sends: a model key by its env var (with the
 *  provider when several share it, and an unsaved paste), or the custom endpoint. */
type KeyTestBody = { id: string; provider?: string; value?: string } | { custom: true };
type KeyTestOutcome = { ok: boolean; text: string };

async function runKeyTest(body: KeyTestBody): Promise<KeyTestOutcome> {
	const strings = currentSettingsStrings();
	const res = await fetch("/api/keys/test", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify(body),
	}).catch(() => null);
	if (!res) return { ok: false, text: strings.keyTestFailed(strings.keyTestOffline) };
	const result = await res.json().catch(() => null) as { ok?: unknown; model?: unknown; ms?: unknown; error?: unknown } | null;
	if (result?.ok === true && typeof result.model === "string" && typeof result.ms === "number") {
		return { ok: true, text: strings.keyTestOk(result.model, (result.ms / 1000).toFixed(1)) };
	}
	return { ok: false, text: strings.keyTestFailed(typeof result?.error === "string" ? result.error : `HTTP ${res.status}`) };
}

/** One Test button's state: running, then the last outcome until cleared. */
function useKeyTest() {
	const [busy, setBusy] = useState(false);
	const [outcome, setOutcome] = useState<KeyTestOutcome | null>(null);
	const run = async (body: KeyTestBody) => {
		if (busy) return;
		setBusy(true);
		setOutcome(null);
		setOutcome(await runKeyTest(body));
		setBusy(false);
	};
	return { busy, outcome, run, clear: () => setOutcome(null) };
}

function KeyTestButton({ busy, disabled, onClick, testid }: { busy: boolean; disabled?: boolean; onClick: () => void; testid: string }) {
	const s = useSettingsStrings();
	return (
		<button
			type="button"
			onClick={onClick}
			disabled={busy || disabled}
			data-testid={testid}
			className="shrink-0 text-xs text-foreground underline-offset-2 hover:underline disabled:text-muted-foreground/40 disabled:no-underline"
		>
			{busy ? s.testingKey : s.testKey}
		</button>
	);
}

function KeyTestLine({ outcome, testid }: { outcome: KeyTestOutcome | null; testid: string }) {
	if (!outcome) return null;
	return (
		<p role={outcome.ok ? "status" : "alert"} data-testid={testid}
			className={`px-4 pb-2.5 text-xs break-words ${outcome.ok ? "text-muted-foreground" : "text-error"}`}>
			{outcome.text}
		</p>
	);
}

/** The curated tools group, pinned by id (the catalog owns the copy;
 *  these ids are the contract). Derived from the catalog (search wave,
 *  2026-09-20: the Google CSE pair retired, Tavily + Brave joined) — the
 *  section can never drift from core/auth-keys.ts again. */
const TOOL_IDS = AUTH_KEYS.map((k) => k.id) as readonly string[];

/** The custom endpoint's synthetic Add-provider entry (offered only while unconfigured). */
export const CUSTOM_PROVIDER_INFO: ProviderKeyInfo = {
	id: CUSTOM_PROVIDER.id,
	envVar: CUSTOM_PROVIDER.envVar,
	label: CUSTOM_PROVIDER.label,
};

/** The classification driving the table groups. Pure — exported for
 *  tests. OpenRouter is un-pinned (wave-5 owner ruling): no synthesis,
 *  no special row — it rides the same provider classification. */
export function classifyKeys(
	statuses: readonly AuthKeyStatus[],
	providers: readonly ProviderKeyInfo[] | undefined,
): {
	/** Stored provider keys (env or file), in GET order. */
	providerRows: AuthKeyStatus[];
	/** The curated tools rows (synthesized when absent — always shown,
	 *  they carry the docs links a first boot needs). */
	toolRows: AuthKeyStatus[];
	/** Unknown file vars — preserved, read-only. */
	unknownRows: AuthKeyStatus[];
	/** Providers without a stored key — the Add dropdown's options. */
	addable: ProviderKeyInfo[];
} {
	const byId = new Map(statuses.map((s) => [s.id, s]));
	const isTool = (id: string) => (TOOL_IDS as readonly string[]).includes(id);
	const providerEnv = new Set((providers ?? []).flatMap(({ envVar, legacyEnvVar }) =>
		legacyEnvVar ? [envVar, legacyEnvVar] : [envVar]));
	const synth = (id: string): AuthKeyStatus => ({
		id,
		info: null,
		present: false,
		masked: null,
		source: "none",
		shadowedByEnv: false,
	});
	const providerRows: AuthKeyStatus[] = [];
	const unknownRows: AuthKeyStatus[] = [];
	for (const s of statuses) {
		if (isTool(s.id)) continue;
		// The custom endpoint's key has its OWN home (the Custom endpoint
		// section), so it never shows here — not as a provider row, not as an
		// "other stored variable".
		if (s.id === CUSTOM_PROVIDER.envVar) continue;
		if (providerEnv.has(s.id) || (!s.info && providers === undefined)) providerRows.push(s);
		else if (!s.info) unknownRows.push(s);
		// (pre-interlude catalogs: a curated-but-unclassified status still
		// renders as a provider row so nothing disappears)
		else providerRows.push(s);
	}
	return {
		providerRows,
		toolRows: TOOL_IDS.map((id) => byId.get(id) ?? synth(id)),
		unknownRows,
		addable: (providers ?? []).filter((p) => !byId.has(p.envVar)),
	};
}

/** A key row names its credential, not whichever provider sorts first.
 * Pi exposes Zen and Go separately but both read OPENCODE_API_KEY. */
export function providerKeyLabel(id: string, providers: readonly ProviderKeyInfo[] | undefined): string | undefined {
	const matches = providers?.filter((p) => p.envVar === id);
	if (matches?.some((p) => p.id === "opencode") && matches.some((p) => p.id === "opencode-go")) return "OpenCode (Zen / Go)";
	if (providers?.some((p) => p.legacyEnvVar === id)) {
		if (id === "QWEN_TOKEN_PLAN_API_KEY") return "Qwen Token Plan";
		if (id === "QWEN_TOKEN_PLAN_CN_API_KEY") return "Qwen Token Plan CN";
	}
	return matches?.[0]?.label;
}

/** The minimal status line, e.g. "…ab12 · 64 chars" (" · env" marks an
 *  environment-owned value — the row itself is read-only then). Pure. */
export function keyStatusLine(status: AuthKeyStatus): string {
	if (!status.present || !status.masked) return "not set";
	const tail = status.masked.replace(/ \((\d+) chars\)$/, "");
	const chars = status.masked.match(/\((\d+) chars\)$/)?.[1] ?? "?";
	return `${tail} · ${chars}${status.source === "env" ? " · env" : ""}`;
}

/** One table row: label left, tiny docs link + status right. Writable
 *  rows click-unfold an editor beneath (owner interaction); env-owned
 *  rows are dimmed and read-only (a paste box there would mislead). */
function KeyTableRow({
	label,
	docsUrl,
	status,
	expanded,
	onToggle,
	onSave,
	onDelete,
	onCancel,
	onImport,
	test,
	testid,
}: {
	label: string;
	/** Model key rows: the key to test (its env var, and the provider when
	 *  several share it). Absent = no Test button (search, dictation). */
	test?: { id: string; provider?: string };
	/** The "Get a key ↗" target — curated keys carry one. */
	docsUrl?: string;
	status: AuthKeyStatus;
	expanded: boolean;
	onToggle: () => void;
	onSave: (value: string) => Promise<string | null>;
	onDelete?: () => Promise<string | null>;
	/** Folds the editor (owner, fix wave: the way OUT of a paste prompt
	 *  must be visible — Cancel beside Save/Delete, not only Esc). */
	onCancel: () => void;
	/** Copies the key from the local OpenCode CLI (OpenCode row, desktop only). */
	onImport?: () => Promise<string | null>;
	testid: string;
}) {
	const s = useSettingsStrings();
	const envOwned = status.source === "env";
	const [value, setValue] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const tester = useKeyTest();

	async function save() {
		if (!value.trim() || busy) return;
		setBusy(true);
		setError(null);
		const err = await onSave(value);
		if (err) setError(err);
		else setValue("");
		setBusy(false);
	}

	async function importKey() {
		if (busy || !onImport) return;
		setBusy(true);
		setError(null);
		const err = await onImport();
		if (err) setError(err);
		else setValue("");
		setBusy(false);
	}

	async function remove() {
		if (busy || !onDelete) return;
		setBusy(true);
		setError(null);
		const err = await onDelete();
		if (err) setError(err);
		setBusy(false);
	}

	// INLINE editing (owner, fix wave: "type the keys in line — more
	// table-like"): the expanded row becomes the editor itself — label
	// left, the paste field filling the middle, Save | Cancel (| Delete)
	// right — instead of a second line beneath the row.
	if (expanded && !envOwned) {
		return (
			<div data-testid={testid}>
				<div className="flex items-center gap-2 px-4 py-2.5" data-testid={`${testid}-editor`}>
					<span className="shrink-0 font-prose text-sm text-foreground">{label}</span>
					<input
						type="text"
						value={value}
						onChange={(e) => setValue(e.target.value)}
						onKeyDown={(e) => {
							if (e.key === "Enter") void save();
						}}
						placeholder={s.pasteKey}
						aria-label={s.keyFor(label)}
						data-testid={`${testid}-input`}
						disabled={busy}
						autoFocus
						className="h-8 min-w-0 flex-1 rounded-md border border-border bg-(--lh-settings-control-bg) px-2.5 font-mono text-xs text-foreground outline-none transition-colors placeholder:text-muted-foreground/60 focus:border-(--lh-accent)/75"
					/>
					<button
						type="button"
						onClick={() => void save()}
						disabled={busy || !value.trim()}
						data-testid={`${testid}-save`}
						className="shrink-0 text-xs text-foreground underline-offset-2 hover:underline disabled:text-muted-foreground/40 disabled:no-underline"
					>
						{s.save}
					</button>
					{test && (
						<KeyTestButton busy={tester.busy} disabled={busy || !value.trim()} testid={`${testid}-test-draft`}
							onClick={() => void tester.run({ ...test, value })} />
					)}
					{onImport && (
						<button
							type="button"
							onClick={() => void importKey()}
							disabled={busy}
							data-testid={`${testid}-import`}
							className="shrink-0 text-xs text-foreground underline-offset-2 hover:underline disabled:text-muted-foreground/40 disabled:no-underline"
						>
							{busy ? s.openCodeImporting : s.openCodeImport}
						</button>
					)}
					<button
						type="button"
						onClick={onCancel}
						disabled={busy}
						data-testid={`${testid}-cancel`}
						className="shrink-0 text-xs text-muted-foreground/70 underline-offset-2 hover:text-foreground hover:underline"
					>
						{s.cancel}
					</button>
					{status.present && status.source === "file" && onDelete && (
						<button
							type="button"
							onClick={() => void remove()}
							disabled={busy}
							data-testid={`${testid}-delete`}
							className="shrink-0 text-xs text-muted-foreground/70 underline-offset-2 hover:text-error hover:underline"
						>
							{s.delete}
						</button>
					)}
				</div>
				{error && (
					<p role="alert" data-testid={`${testid}-error`} className="px-4 pb-2.5 text-xs text-error">
						{error}
					</p>
				)}
				<KeyTestLine outcome={tester.outcome} testid={`${testid}-test-result`} />
			</div>
		);
	}

	const canTest = test !== undefined && status.present;
	return (
		<div data-testid={testid}>
			<div className={`flex items-center${envOwned ? " opacity-40" : ""}`}>
			<button
				type="button"
				aria-expanded={expanded}
				data-testid={`${testid}-row`}
				onClick={() => { tester.clear(); if (!envOwned) onToggle(); }}
				className={`flex min-w-0 flex-1 items-center justify-between gap-3 px-4 py-2.5 text-left ${
					envOwned ? "cursor-default" : "lh-setting-row cursor-pointer"
				}`}
			>
				<span className="font-prose text-sm text-foreground">{label}</span>
				<span className="flex items-center gap-2">
					{docsUrl && (
						<a
							href={docsUrl}
							target="_blank"
							rel="noreferrer"
							onClick={(e) => e.stopPropagation()}
							className="font-prose text-[12px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
						>
							{s.getKey}
						</a>
					)}
					<span data-testid={`${testid}-status`} className="font-mono text-[11px] text-muted-foreground">
						{status.present && status.masked ? keyStatusLine(status) : s.keyNotSet}
					</span>
				</span>
			</button>
			{canTest && (
				<span className="shrink-0 pr-4">
					<KeyTestButton busy={tester.busy} testid={`${testid}-test`} onClick={() => void tester.run(test)} />
				</span>
			)}
			</div>
			<KeyTestLine outcome={tester.outcome} testid={`${testid}-test-result`} />
			{error && (
				<p role="alert" data-testid={`${testid}-error`} className="pl-6 text-xs text-error">
					{error}
				</p>
			)}
		</div>
	);
}

/** The Add-provider control — the table's last row, the app's shared
 *  dropdown look (portaled menu, the search + arrow-walk machine). */
function AddProviderRow({
	addable,
	onPick,
}: {
	addable: ProviderKeyInfo[];
	onPick: (p: ProviderKeyInfo) => void;
}) {
	const s = useSettingsStrings();
	const [open, setOpen] = useState(false);
	const anchorRef = useRef<HTMLDivElement>(null);
	const interactions = useInteractionLayers();

	useEffect(() => {
		if (!open) return;
		const onPointerDown = (e: PointerEvent) => {
			if (!interactions.isElementEligible(document.querySelector<HTMLElement>('[data-testid="add-provider-menu"]'))) return;
			const target = e.target as Node;
			if (anchorRef.current?.contains(target)) return;
			if (target instanceof Element && target.closest("[data-lh-menu]")) return;
			if (target instanceof Element && target.closest('[role="dialog"]')) setOpen(false);
		};
		document.addEventListener("pointerdown", onPointerDown);
		return () => document.removeEventListener("pointerdown", onPointerDown);
	}, [open, interactions]);

	return (
		<div ref={anchorRef} className="relative">
			<button
				type="button"
				aria-expanded={open}
				data-testid="add-provider"
				onClick={() => setOpen((v) => !v)}
				className="lh-setting-row flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-2.5 text-left font-prose text-sm text-muted-foreground hover:text-foreground"
			>
				<span>{s.addProvider}</span>
				{addable.length > 0 && <span className="font-mono text-[11px]">{addable.length}</span>}
			</button>
			{open && (
				<MenuShell
					anchorRef={anchorRef}
					testid="add-provider-menu"
					onClose={() => { setOpen(false); return "closed"; }}
					preferredSide="down"
					menuClass="flex w-72 flex-col select-none rounded-xl border border-border bg-card p-2 text-xs shadow-xl"
				>
					{/* Close on pick (owner, fix wave): a chosen provider ends
					    the dropdown — the paste row is the next step. */}
					<ProviderMenuList
						providers={addable}
						onPick={(p) => {
							setOpen(false);
							onPick(p);
						}}
					/>
				</MenuShell>
			)}
		</div>
	);
}

export function KeysSection({
	/** A deep-linked row to unfold on arrival (zero-keys wave): the
	 *  dictation error's click lands here on DEEPGRAM_API_KEY. Followed
	 *  while mounted too — the settings dialog's while-open retarget
	 *  pattern. undefined = nothing seeded. */
	initialRow,
}: {
	initialRow?: string;
}) {
	const s = useSettingsStrings();
	const [statuses, setStatuses] = useState<AuthKeyStatus[] | null>(null);
	const [providers, setProviders] = useState<ProviderKeyInfo[] | undefined>(undefined);
	const [loading, setLoading] = useState(true);
	const [openCodeImport, setOpenCodeImport] = useState(false);
	/** The unfolded row (its id), null = all folded. Seeded by the
	 *  deep-link (initialRow) and re-followed when it retargets. */
	const [openRow, setOpenRow] = useState<string | null>(initialRow ?? null);
	/** The paste editor for a freshly chosen Add-provider target. */
	const [adding, setAdding] = useState<ProviderKeyInfo | null>(null);
	// Only previously opened providers are cached. Escape folds their editors
	// without destroying drafts; explicit Save/Cancel still discard them.
	const [addingEditors, setAddingEditors] = useState<ProviderKeyInfo[]>([]);
	const [addError, setAddError] = useState<string | null>(null);
	/** The custom endpoint's status + whether its connect editor is open. */
	const [custom, setCustom] = useState<CustomStatus | null>(null);
	const [addingCustom, setAddingCustom] = useState(false);
	const [customEditorMounted, setCustomEditorMounted] = useState(false);
	const editorScopeRef = useRef<HTMLDivElement>(null);
	useInteractionLayer({
		kind: "view", rootRef: editorScopeRef,
		enabled: openRow !== null || adding !== null || addingCustom,
		onClose: () => {
			setOpenRow(null);
			setAdding(null);
			setAddingCustom(false);
			return "closed";
		},
	});
	const discardCustomEditor = () => { setAddingCustom(false); setCustomEditorMounted(false); };
	const discardProviderEditor = (id: string) => {
		setAdding(null);
		setAddingEditors(editors => editors.filter(provider => provider.id !== id));
	};

	const reload = async () => {
		try {
			const body = (await fetch("/api/keys").then((r) => r.json())) as KeysResponse;
			setStatuses(body.keys ?? []);
			if (body.providers) setProviders(body.providers);
			setOpenCodeImport(body.openCodeImport === true);
		} catch {
			setStatuses([]);
		} finally {
			setLoading(false);
		}
		// Best-effort and independent: the custom endpoint's status must never
		// blank the provider-key list above if its fetch fails.
		try {
			setCustom(await readCustomStatus());
		} catch {
			/* custom status unavailable — leave it unset */
		}
	};

	useEffect(() => {
		void reload();
	}, []);

	// The deep-link follow: a retarget while the section is open (the
	// same while-open pattern the dialog's section nav uses) unfolds the
	// named row; a fresh mount seeds it via the useState initializer.
	useEffect(() => {
		if (initialRow !== undefined) setOpenRow(initialRow);
	}, [initialRow]);

	async function saveKey(id: string, value: string): Promise<string | null> {
		const res = await fetch(`/api/keys/${id}`, {
			method: "PUT",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ value }),
		}).catch(() => null);
		if (!res) return currentSettingsStrings().keysSaveUnconfirmed;
		if (!res.ok) {
			const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
			return typeof body?.error === "string" ? body.error : currentSettingsStrings().keysSaveFailed(res.status);
		}
		await reload();
		// The cross-surface keys signal (zero-keys wave): the zero-keys pill,
		// the setup dialog's stage advance, and any other keys reader hear
		// that a key landed — deletions included (see deleteKey below).
		notifySettingsSaved("keys");
		return null;
	}

	/** Copy the Zen / Go key the local OpenCode CLI holds into the key store. */
	async function importOpenCodeKey(): Promise<string | null> {
		const strings = currentSettingsStrings();
		const res = await fetch("/api/keys/opencode-import", { method: "POST" }).catch(() => null);
		if (!res) return strings.keysSaveUnconfirmed;
		if (!res.ok) {
			const body = (await res.json().catch(() => null)) as { error?: unknown; code?: unknown } | null;
			if (body?.code === "no-credential") return strings.openCodeImportNone;
			if (body?.code === "not-found") return strings.openCodeImportNotFound;
			if (body?.code === "failed") return strings.openCodeImportFailed;
			return typeof body?.error === "string" ? body.error : strings.keysSaveFailed(res.status);
		}
		await reload();
		notifySettingsSaved("keys");
		return null;
	}

	async function deleteKey(id: string): Promise<string | null> {
		const res = await fetch(`/api/keys/${id}`, { method: "DELETE" }).catch(() => null);
		if (!res) return currentSettingsStrings().keysDeleteUnconfirmed;
		if (!res.ok) {
			const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
			return typeof body?.error === "string" ? body.error : currentSettingsStrings().keysDeleteFailed(res.status);
		}
		await reload();
		notifySettingsSaved("keys");
		return null;
	}

	/** Forget the custom endpoint (config + key server-side), same rhythm as
	 *  deleteKey: fire, re-read, broadcast so the catalog narrows everywhere. */
	async function disconnectCustom(revision: string): Promise<string | null> {
		const res = await fetch("/api/custom-provider", { method: "DELETE", headers: { "content-type": "application/json", "if-match": revision }, body: JSON.stringify({}) }).catch(() => null);
		if (!res?.ok) return res ? ((await res.json().catch(() => ({}))).error ?? currentSettingsStrings().keysDisconnectFailed) : currentSettingsStrings().keysDisconnectOffline;
		discardCustomEditor();
		await reload();
		notifySettingsSaved("keys");
		return null;
	}

	if (loading || statuses === null) {
		return <p className="px-6 py-5 text-xs text-muted-foreground/70">{s.loadingKeys}</p>;
	}

	const { providerRows, toolRows, unknownRows, addable } = classifyKeys(statuses, providers);

	async function importNewProvider(p: ProviderKeyInfo) {
		const err = await importOpenCodeKey();
		if (err) setAddError(err);
		else {
			discardProviderEditor(p.id);
			setAddError(null);
		}
	}

	async function saveNewProvider(p: ProviderKeyInfo, value: string) {
		const err = await saveKey(p.envVar, value);
		if (err) setAddError(err);
		else {
			discardProviderEditor(p.id);
			setAddError(null);
		}
	}

	return (
		<div ref={editorScopeRef} className="contents">
			<SettingsGroup label={s.keysModels} testid="group-provider-keys">
				{providerRows.map((status) => (
					<KeyTableRow
						key={status.id}
						label={providerKeyLabel(status.id, providers) ?? status.info?.label ?? status.id}
						docsUrl={status.info?.docsUrl}
						status={status}
						expanded={openRow === status.id}
						onToggle={() => setOpenRow(openRow === status.id ? null : status.id)}
						onSave={async (v) => {
							const err = await saveKey(status.id, v);
							if (!err) setOpenRow(null); // fold on success — rest state
							return err;
						}}
						onCancel={() => setOpenRow(null)}
						onDelete={() => deleteKey(status.id)}
						onImport={openCodeImport && status.id === OPENCODE_KEY_VAR ? async () => {
							const err = await importOpenCodeKey();
							if (!err) setOpenRow(null);
							return err;
						} : undefined}
						test={{ id: status.id }}
						testid={`key-${status.id.toLowerCase()}`}
					/>
				))}
				{custom?.baseUrl && (
					<CustomEndpointRow
						status={custom}
						expanded={addingCustom}
						onToggle={() => { setCustomEditorMounted(true); setAddingCustom((v) => !v); }}
					/>
				)}
				{customEditorMounted && (
					<div hidden={!addingCustom} inert={!addingCustom} style={{ display: addingCustom ? undefined : "none" }}>
					<CustomEndpointEditor
						active={addingCustom}
						revision0={custom?.revision ?? ""}
						authMode0={custom?.authMode ?? "keyless"}
						keySource0={custom?.keySource ?? "none"}
						keyReuseRequired0={custom?.keyReuseRequired ?? false}
						onReload={async () => { await reload(); discardCustomEditor(); }}
						baseUrl0={custom?.baseUrl ?? ""}
						keyPresent={custom?.keyPresent ?? false}
						models={custom?.models ?? []}
						overrides={custom?.overrides ?? {}}
						manualModels0={custom?.manualModels ?? []}
						onSaved={async () => {
							discardCustomEditor();
							await reload();
							notifySettingsSaved("keys");
						}}
						onPinsSaved={async () => {
							await reload();
							notifySettingsSaved("keys");
						}}
						onDelete={disconnectCustom}
						onCancel={discardCustomEditor}
					/>
					</div>
				)}
				{providers !== undefined && (
					<AddProviderRow
						addable={custom?.baseUrl ? addable : [...addable, CUSTOM_PROVIDER_INFO]}
						onPick={(p) => {
							setAddError(null);
							if (p.id === CUSTOM_PROVIDER.id) {
								setAdding(null);
								setCustomEditorMounted(true);
								setAddingCustom(true);
							} else {
								setAddingCustom(false);
								setAddingEditors(editors => editors.some(provider => provider.id === p.id) ? editors : [...editors, p]);
								setAdding(p);
							}
						}}
					/>
				)}
				{addingEditors.map(provider => (
					<div key={provider.id} hidden={adding?.id !== provider.id} inert={adding?.id !== provider.id}
						style={{ display: adding?.id === provider.id ? undefined : "none" }}
						className="flex flex-wrap items-center gap-2 px-4 py-2.5" data-testid={`key-${provider.id}-editor`}>
						<span className="shrink-0 font-prose text-sm text-foreground">{provider.label}</span>
						<AddProviderEditor provider={provider} active={adding?.id === provider.id} test={{ id: provider.envVar, provider: provider.id }} onSave={(v) => void saveNewProvider(provider, v)} onImport={openCodeImport && provider.envVar === OPENCODE_KEY_VAR ? () => importNewProvider(provider) : undefined} onCancel={() => discardProviderEditor(provider.id)} error={addError} />
					</div>
				))}
				{unknownRows.length > 0 && <div data-testid="group-unknown-keys" className="divide-y divide-border/40">
					{unknownRows.map((status) => <div key={status.id} data-testid={`unknown-${status.id}`} className="flex items-center justify-between gap-3 px-4 py-2.5 opacity-40">
						<span className="font-mono text-xs text-foreground">{status.id}</span>
						<span className="font-mono text-[11px] text-muted-foreground">{status.masked}</span>
					</div>)}
				</div>}
			</SettingsGroup>

			{(["Dictation", "Search"] as const).map((label) => <SettingsGroup key={label} label={label === "Dictation" ? s.keysDictation : s.keysSearch} testid={label === "Dictation" ? "group-dictation" : "group-search"}>
				{toolRows.filter((status) => label === "Dictation" ? status.id === "DEEPGRAM_API_KEY" : status.id !== "DEEPGRAM_API_KEY").map((status) => (
					<KeyTableRow
						key={status.id}
						label={status.info?.label ?? status.id}
						docsUrl={status.info?.docsUrl}
						status={status}
						expanded={openRow === status.id}
						onToggle={() => setOpenRow(openRow === status.id ? null : status.id)}
						onSave={async (v) => {
							const err = await saveKey(status.id, v);
							if (!err) setOpenRow(null);
							return err;
						}}
						onCancel={() => setOpenRow(null)}
						onDelete={() => deleteKey(status.id)}
						testid={`key-${status.id.toLowerCase()}`}
					/>
				))}
				{label === "Dictation" && <>
					<DictationLanguageSetting />
					<p data-testid="dictation-setup-hint" className="px-4 py-2.5 text-[11.5px] leading-relaxed text-muted-foreground/80">
						{s.dictationHintBefore}<a
							href="https://console.deepgram.com/"
							target="_blank"
							rel="noreferrer"
							className="underline underline-offset-2 hover:text-foreground"
						>{s.dictationHintLink}</a>{s.dictationHintAfter}
					</p>
				</>}
			</SettingsGroup>)}

		</div>
	);
}

/** The paste field for a provider chosen in the Add dropdown — rendered
 *  beneath the Add row until saved or cancelled. */
function AddProviderEditor({
	provider,
	active,
	test,
	onSave,
	onImport,
	onCancel,
	error,
}: {
	provider: ProviderKeyInfo;
	active: boolean;
	/** The key var and provider a Test of the paste goes to. */
	test: { id: string; provider: string };
	onSave: (value: string) => void;
	/** Copies the key from the local OpenCode CLI (OpenCode Zen / Go, desktop only). */
	onImport?: () => Promise<void>;
	onCancel: () => void;
	error: string | null;
}) {
	const s = useSettingsStrings();
	const [value, setValue] = useState("");
	const [importing, setImporting] = useState(false);
	const tester = useKeyTest();
	const inputRef = useRef<HTMLInputElement>(null);
	const interactions = useInteractionLayers();
	useEffect(() => {
		if (active && isInteractionScopeEligible(inputRef.current, interactions)) inputRef.current?.focus();
	}, [active, interactions]);
	return (
		<>
			<input
				ref={inputRef}
				type="text"
				value={value}
				onChange={(e) => setValue(e.target.value)}
				onKeyDown={(e) => {
					if (e.key === "Enter" && value.trim()) onSave(value);
				}}
				placeholder={s.pasteKey}
				aria-label={s.keyFor(provider.label)}
				data-testid={`key-${provider.id}-input`}
				autoFocus={active}
				className="h-8 min-w-0 flex-1 rounded-md border border-border bg-(--lh-settings-control-bg) px-2.5 font-mono text-xs text-foreground outline-none transition-colors placeholder:text-muted-foreground/60 focus:border-(--lh-accent)/75"
			/>
			<button
				type="button"
				onClick={() => value.trim() && onSave(value)}
				disabled={!value.trim()}
				data-testid={`key-${provider.id}-save`}
				className="shrink-0 text-xs text-foreground underline-offset-2 hover:underline disabled:text-muted-foreground/40 disabled:no-underline"
			>
				{s.save}
			</button>
			<KeyTestButton busy={tester.busy} disabled={!value.trim()} testid={`key-${provider.id}-test-draft`}
				onClick={() => void tester.run({ ...test, value })} />
			{onImport && (
				<button
					type="button"
					onClick={() => {
						if (importing) return;
						setImporting(true);
						void onImport().finally(() => setImporting(false));
					}}
					disabled={importing}
					data-testid={`key-${provider.id}-import`}
					className="shrink-0 text-xs text-foreground underline-offset-2 hover:underline disabled:text-muted-foreground/40 disabled:no-underline"
				>
					{importing ? s.openCodeImporting : s.openCodeImport}
				</button>
			)}
			<button
				type="button"
				onClick={onCancel}
				data-testid={`key-${provider.id}-cancel`}
				className="shrink-0 text-xs text-muted-foreground/70 underline-offset-2 hover:text-foreground hover:underline"
			>
				{s.cancel}
			</button>
			{error && (
				<p role="alert" className="w-full pl-0 text-xs text-error" data-testid={`key-${provider.id}-error`}>
					{error}
				</p>
			)}
			{tester.outcome && (
				<p role={tester.outcome.ok ? "status" : "alert"} data-testid={`key-${provider.id}-test-result`}
					className={`w-full break-words text-xs ${tester.outcome.ok ? "text-muted-foreground" : "text-error"}`}>
					{tester.outcome.text}
				</p>
			)}
		</>
	);
}

/** One donor editor for first setup and Settings; setup omits offline pin and
 * disconnect controls, while authentication/revisions/manual IDs stay identical. */
export function CustomEndpointSetup({ onSaved }: { onSaved: () => void | Promise<void> }) {
	const s = useSettingsStrings();
	const [status, setStatus] = useState<CustomStatus | null>(null);
	const [error, setError] = useState(false);
	async function reload() {
		try { setStatus(await readCustomStatus()); setError(false); }
		catch { setError(true); }
	}
	useEffect(() => { void reload(); }, []);
	if (!status || error) return <div className="text-xs">{error ? s.customLoadFailed : s.customLoading}{error && <button onClick={() => void reload()}>{s.retry}</button>}</div>;
	return <CustomEndpointEditor key={status.revision} setup revision0={status.revision} authMode0={status.authMode} keySource0={status.keySource} keyReuseRequired0={status.keyReuseRequired} baseUrl0={status.baseUrl} keyPresent={status.keyPresent} models={status.models} overrides={status.overrides} manualModels0={status.manualModels} onSaved={onSaved} onPinsSaved={reload} onReload={reload} onCancel={reload} />;
}

/** The custom endpoint's status row (shown once configured); clicking re-opens the editor. */
function CustomEndpointRow({
	status,
	expanded,
	onToggle,
}: {
	status: CustomStatus;
	expanded: boolean;
	onToggle: () => void;
}) {
	const s = useSettingsStrings();
	const tester = useKeyTest();
	const count = status.models.length;
	const line = `${status.baseUrl} · ${s.customStatus(count, status.authMode === "keyless" ? "keyless" : status.keyPresent ? "key" : "missing")}`;
	return (
		<div data-testid="custom-endpoint-row">
			<div className="flex items-center">
			<button
				type="button"
				data-testid="custom-endpoint-row-btn"
				aria-expanded={expanded}
				onClick={() => { tester.clear(); onToggle(); }}
				className="lh-setting-row flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-3 px-4 py-2.5 text-left"
			>
				<span className="font-prose text-sm text-foreground">{s.customEndpoint}</span>
				<span data-testid="custom-endpoint-status" className="max-w-[60%] truncate font-mono text-[11px] text-muted-foreground">
					{line}
				</span>
			</button>
			{count > 0 && (
				<span className="shrink-0 pr-4">
					<KeyTestButton busy={tester.busy} testid="custom-endpoint-test" onClick={() => void tester.run({ custom: true })} />
				</span>
			)}
			</div>
			<KeyTestLine outcome={tester.outcome} testid="custom-endpoint-test-result" />
		</div>
	);
}

/** A pin row's raw input state — "" means "no pin": the endpoint's own value,
 *  then the compiled default, decides. `reasoning` is tri-state. */
interface PinDraft {
	context: string;
	maxTokens: string;
	reasoning: "" | "on" | "off";
}

const pinDraft = (pin: CustomModelOverride | undefined): PinDraft => ({
	context: pin?.context === undefined ? "" : String(pin.context),
	maxTokens: pin?.maxTokens === undefined ? "" : String(pin.maxTokens),
	reasoning: pin?.reasoning === undefined ? "" : pin.reasoning ? "on" : "off",
});

/** One draft row per discovered model, seeded from the stored pins. */
function draftsFor(
	models: readonly CustomModel[],
	overrides: Record<string, CustomModelOverride>,
): Record<string, PinDraft> {
	return Object.fromEntries(models.map((m) => [m.id, pinDraft(overrides[m.id])]));
}

/** Drafts → the PATCH payload (replace-whole): a blank field sends nothing and
 *  a fully blank model is absent — which IS the un-pin. */
function pinsPayload(drafts: Record<string, PinDraft>): Record<string, CustomModelOverride> {
	const out: Record<string, CustomModelOverride> = {};
	for (const [id, d] of Object.entries(drafts)) {
		const pin: CustomModelOverride = {};
		if (d.context.trim()) pin.context = Number(d.context);
		if (d.maxTokens.trim()) pin.maxTokens = Number(d.maxTokens);
		if (d.reasoning !== "") pin.reasoning = d.reasoning === "on";
		if (Object.keys(pin).length) Object.defineProperty(out, id, { value: pin, enumerable: true });
	}
	return out;
}

/** testids must survive ids carrying slashes, colons, dots. */
const pinTestid = (prefix: string, id: string) => `${prefix}-${id.replace(/[^a-z0-9-]/gi, "_")}`;

/** The custom endpoint's connect editor: base URL + key → POST /api/custom-provider
 *  (validate + discover + register), and the per-model limits form → PATCH (pins,
 *  no probe, so it works with the local server switched off). Image capability is
 *  detected automatically. */
function CustomEndpointEditor({
	setup = false,
	active = true,
	revision0, authMode0, keySource0, keyReuseRequired0, onReload,
	baseUrl0,
	keyPresent: initialKeyPresent,
	models,
	overrides,
	manualModels0,
	onSaved,
	onPinsSaved,
	onCancel,
	onDelete,
}: {
	setup?: boolean;
	active?: boolean;
	revision0: string;
	authMode0: "keyless" | "apiKey";
	keySource0: "env" | "file" | "none";
	keyReuseRequired0: boolean;
	onReload: () => void | Promise<void>;
	baseUrl0: string;
	keyPresent: boolean;
	/** The discovered models — one limits row each. */
	models: readonly CustomModel[];
	/** Their stored user pins. */
	overrides: Record<string, CustomModelOverride>;
	manualModels0: readonly string[];
	onSaved: () => void | Promise<void>;
	/** Pins saved — the editor stays open (a form, not a connect). */
	onPinsSaved: () => void | Promise<void>;
	onCancel: () => void;
	onDelete?: (revision: string) => Promise<string | null>;
}) {
	const s = useSettingsStrings();
	const baseUrlRef = useRef<HTMLInputElement>(null);
	const interactions = useOptionalInteractionLayers();
	useEffect(() => {
		if (active && isInteractionScopeEligible(baseUrlRef.current, interactions)) baseUrlRef.current?.focus();
	}, [active, interactions]);
	const [revision, setRevision] = useState(revision0);
	const [authMode, setAuthMode] = useState(authMode0);
	const [keySource, setKeySource] = useState(keySource0);
	const [keyPresent, setKeyPresent] = useState(initialKeyPresent);
	const [keyReuseRequired, setKeyReuseRequired] = useState(keyReuseRequired0);
	const [authLoading, setAuthLoading] = useState(false);
	const [reuseKey, setReuseKey] = useState(false);
	useEffect(() => {
		if (authMode !== "apiKey") return;
		let cancelled = false;
		setAuthLoading(true);
		readCustomStatus(true).then((status) => {
			if (cancelled) return;
			setKeySource(status.keySource);
			setKeyPresent(status.keyPresent);
			setKeyReuseRequired(status.keyReuseRequired);
			if (status.keySource === "env") setKey("");
		}).catch(() => { if (!cancelled) setError(s.customInspectFailed); })
			.finally(() => { if (!cancelled) setAuthLoading(false); });
		return () => { cancelled = true; };
	}, [authMode]);
	const [baseUrl, setBaseUrl] = useState(baseUrl0);
	const [key, setKey] = useState("");
	const [keyTouched, setKeyTouched] = useState(false);
	const [manualModels, setManualModels] = useState(manualModels0.join(", "));
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	// The limits form: edited drafts over the stored pins, plus the last saved
	// payload as the dirty baseline (the server's echo is what gets stored).
	const [drafts, setDrafts] = useState<Record<string, PinDraft>>(() => draftsFor(models, overrides));
	const [baseline, setBaseline] = useState(() => JSON.stringify(pinsPayload(draftsFor(models, overrides))));
	const [pinsBusy, setPinsBusy] = useState(false);
	const [pinsError, setPinsError] = useState<string | null>(null);
	const changedTarget = normalizeBaseUrl(baseUrl) !== normalizeBaseUrl(baseUrl0);
	const canConnect = Boolean(baseUrl.trim()) && (authMode === "keyless" || (!authLoading && ((Boolean(key.trim()) && keySource !== "env") || (keyPresent && (!(changedTarget || keyReuseRequired) || reuseKey)))));

	const draftOf = (m: CustomModel): PinDraft => drafts[m.id] ?? pinDraft(overrides[m.id]);
	const setDraft = (m: CustomModel, patch: Partial<PinDraft>) =>
		setDrafts((prev) => ({ ...prev, [m.id]: { ...draftOf(m), ...patch } }));
	const current = Object.fromEntries(models.map((m) => [m.id, draftOf(m)])) as Record<string, PinDraft>;
	const dirty = JSON.stringify(pinsPayload(current)) !== baseline;

	async function savePins() {
		if (pinsBusy || busy || !dirty) return;
		setPinsBusy(true);
		setPinsError(null);
		const res = await fetch("/api/custom-provider", {
			method: "PATCH",
			headers: { "content-type": "application/json", "if-match": revision },
			body: JSON.stringify({ overrides: pinsPayload(current) }),
		}).catch(() => null);
		if (!res || !res.ok) {
			const b = (await res?.json().catch(() => ({}))) as { error?: string } | undefined;
			setPinsError(res ? (b?.error ?? currentSettingsStrings().keysSaveFailed(res.status)) : currentSettingsStrings().keysSaveOffline);
			setPinsBusy(false);
			return;
		}
		setRevision(res.headers.get("etag") ?? revision);
		// The server's stored map is the truth — echo it back.
		const body = (await res.json().catch(() => null)) as { overrides?: Record<string, CustomModelOverride> } | null;
		const next = draftsFor(models, body?.overrides ?? pinsPayload(current));
		setDrafts(next);
		setBaseline(JSON.stringify(pinsPayload(next)));
		await onPinsSaved();
		setPinsBusy(false);
	}

	async function save() {
		if (busy || pinsBusy || !canConnect) return;
		setBusy(true);
		setError(null);
		const res = await fetch("/api/custom-provider", {
			method: "POST",
			headers: { "content-type": "application/json", "if-match": revision },
			body: JSON.stringify({ baseUrl, authMode, reuseKey, manualModels, ...(authMode === "apiKey" && keyTouched && key.trim() && keySource !== "env" ? { key } : {}) }),
		}).catch(() => null);
		if (!res || !res.ok) {
			const b = (await res?.json().catch(() => ({}))) as { error?: string } | undefined;
			setError(res ? (b?.error ?? currentSettingsStrings().keysConnectFailed(res.status)) : currentSettingsStrings().keysConnectOffline);
			setBusy(false);
			return;
		}
		await onSaved();
		setBusy(false);
	}

	return (
		<div data-testid="custom-endpoint-editor" className="flex flex-col gap-2.5 px-4 py-3">
			<div className="flex items-center gap-2">
				<span className="shrink-0 font-prose text-sm text-foreground">{s.customEndpoint}</span>
				<input
					ref={baseUrlRef}
					type="text"
					value={baseUrl}
					onChange={(e) => setBaseUrl(e.target.value)}
					placeholder={s.customBaseUrl}
					aria-label={s.customBaseUrlLabel}
					data-testid="custom-baseurl-input"
					disabled={busy}
					autoFocus={active}
					className="h-8 min-w-0 flex-1 rounded-md border border-border bg-(--lh-settings-control-bg) px-2.5 font-mono text-xs text-foreground outline-none transition-colors placeholder:text-muted-foreground/60 focus:border-(--lh-accent)/75"
				/>
			</div>
			<input
				type="text"
				value={manualModels}
				onChange={(e) => setManualModels(e.target.value)}
				placeholder={s.customModelIds}
				aria-label={s.customModelIdsLabel}
				data-testid="custom-models-input"
				disabled={busy}
				className="h-7 min-w-0 rounded-sm border border-border bg-background px-1.5 font-mono text-xs text-foreground outline-none placeholder:text-muted-foreground/60 focus:border-muted-foreground/50"
			/>
			<label className="flex items-center gap-2 text-xs">{s.customAuth}
				<select aria-label={s.customAuthLabel} data-testid="custom-auth-mode" value={authMode} disabled={busy || pinsBusy} onChange={(e) => { setAuthMode(e.target.value as "keyless" | "apiKey"); setReuseKey(false); }}>
					<option value="keyless">{s.customKeyless}</option><option value="apiKey">{s.customApiKey}</option>
				</select>
			</label>
			{authMode === "apiKey" && keySource === "env" && <p className="text-[11px] text-muted-foreground" data-testid="custom-env-owned">{s.customEnvOwned}</p>}
			{authMode === "apiKey" && keyPresent && (changedTarget || keyReuseRequired) && <label className="text-[11px]"><input type="checkbox" data-testid="custom-reuse-key" checked={reuseKey} onChange={(e) => setReuseKey(e.target.checked)} />{s.customReuseKey}</label>}
			<div className="flex items-center gap-2">
				{authMode === "apiKey" && <input
					type="password"
					value={key}
					onChange={(e) => {
						setKey(e.target.value);
						setKeyTouched(true);
					}}
					placeholder={keyPresent ? s.customKeepKey : s.customApiKey}
					aria-label={s.customKeyLabel}
					data-testid="custom-key-input"
					disabled={busy || pinsBusy || keySource === "env"}
					className="h-8 min-w-0 flex-1 rounded-md border border-border bg-(--lh-settings-control-bg) px-2.5 font-mono text-xs text-foreground outline-none transition-colors placeholder:text-muted-foreground/60 focus:border-(--lh-accent)/75"
				/>}
				<button
					type="button"
					onClick={() => void save()}
					disabled={busy || pinsBusy || !canConnect}
					data-testid="custom-save"
					className="shrink-0 text-xs text-foreground underline-offset-2 hover:underline disabled:text-muted-foreground/40 disabled:no-underline"
				>
					{busy ? s.customConnecting : s.customConnect}
				</button>
				<button
					type="button"
					onClick={onCancel}
					disabled={busy}
					data-testid="custom-cancel"
					className="shrink-0 text-xs text-muted-foreground/70 underline-offset-2 hover:text-foreground hover:underline"
				>
					{s.cancel}
				</button>
				{/* Disconnect rides beside Connect, exactly the stored-key rows' Delete:
				    quiet text, one click, no confirm — and only once there IS an
				    endpoint (a fresh add has nothing to delete). */}
				{onDelete && baseUrl0.trim() && (
					<button
						type="button"
						onClick={async () => { setBusy(true); const err = await onDelete(revision); if (err) setError(err); setBusy(false); }}
						disabled={busy || pinsBusy}
						data-testid="custom-delete"
						className="shrink-0 text-xs text-muted-foreground/70 underline-offset-2 hover:text-error hover:underline"
					>
						{s.customDisconnect}
					</button>
				)}
			</div>
			{!setup && models.length > 0 && (
				<div className="flex flex-col gap-1" data-testid="custom-pins">
					<div className="flex max-h-56 flex-col gap-1 overflow-y-auto pr-1">
						{models.map((m) => {
							const d = draftOf(m);
							return (
								<div key={m.id} className="flex items-center gap-2" data-testid={pinTestid("custom-pin-row", m.id)}>
									<span className="min-w-0 flex-1 truncate font-mono text-[11px] text-foreground" title={m.id}>
										{m.id}
										<span className="block text-[10px] text-muted-foreground">{s.customContext}: {d.context.trim() ? s.customPinned : m.context ? s.customReported(m.context) : s.customFallback(CUSTOM_MODEL_DEFAULT_CONTEXT_WINDOW)} · {s.customOutput}: {d.maxTokens.trim() ? s.customPinned : m.maxTokens ? s.customReported(m.maxTokens) : s.customFallback(CUSTOM_MODEL_DEFAULT_MAX_TOKENS)}</span>
									</span>
									<input
										type="text"
										inputMode="numeric"
										value={d.context}
										onChange={(e) => setDraft(m, { context: e.target.value })}
										placeholder={String(m.context ?? CUSTOM_MODEL_DEFAULT_CONTEXT_WINDOW)}
										aria-label={s.customContextLabel(m.id)}
										data-testid={pinTestid("custom-pin-context", m.id)}
										disabled={pinsBusy}
										className="h-7 w-20 shrink-0 rounded-sm border border-border bg-background px-1.5 text-right font-mono text-[11px] text-foreground outline-none placeholder:text-muted-foreground/60 focus:border-muted-foreground/50"
									/>
									<input
										type="text"
										inputMode="numeric"
										value={d.maxTokens}
										onChange={(e) => setDraft(m, { maxTokens: e.target.value })}
										placeholder={String(m.maxTokens ?? CUSTOM_MODEL_DEFAULT_MAX_TOKENS)}
										aria-label={s.customOutputLabel(m.id)}
										data-testid={pinTestid("custom-pin-maxtokens", m.id)}
										disabled={pinsBusy}
										className="h-7 w-20 shrink-0 rounded-sm border border-border bg-background px-1.5 text-right font-mono text-[11px] text-foreground outline-none placeholder:text-muted-foreground/60 focus:border-muted-foreground/50"
									/>
									<select
										value={d.reasoning}
										onChange={(e) => setDraft(m, { reasoning: e.target.value as PinDraft["reasoning"] })}
										aria-label={s.customReasoningLabel(m.id)}
										data-testid={pinTestid("custom-pin-reasoning", m.id)}
										disabled={pinsBusy}
										className="h-7 shrink-0 rounded-sm border border-border bg-background px-1 font-ui text-[11px] text-foreground outline-none focus:border-muted-foreground/50"
									>
										<option value="">{s.customReasoningAuto}</option>
										<option value="on">{s.customReasoningOn}</option>
										<option value="off">{s.customReasoningOff}</option>
									</select>
								</div>
							);
						})}
					</div>
					<div className="flex items-center gap-2">
						{pinsError && (
							<p role="alert" data-testid="custom-pins-error" className="text-[11px] text-error">
								{pinsError}
							</p>
						)}
						<button
							type="button"
							onClick={() => void savePins()}
							disabled={pinsBusy || !dirty}
							data-testid="custom-pins-save"
							className="ml-auto shrink-0 text-xs text-foreground underline-offset-2 hover:underline disabled:text-muted-foreground/40 disabled:no-underline"
						>
							{pinsBusy ? s.customSavingLimits : s.customSaveLimits}
						</button>
					</div>
				</div>
			)}
			<div className="flex flex-col gap-1 text-[11px] text-muted-foreground" data-testid="custom-help">
				{!setup && models.length > 0 && <p data-testid="custom-budget-help">{s.customBudgetHelp}</p>}
				<p data-testid="custom-reasoning-help">{s.customReasoningHelp}</p>
			</div>
			{(error || pinsError) && <button type="button" data-testid="custom-reload" onClick={() => void onReload()} className="text-left text-xs underline">{s.customReload}</button>}
			{error && (
				<p role="alert" data-testid="custom-error" className="text-xs text-error">
					{error}
				</p>
			)}
		</div>
	);
}
