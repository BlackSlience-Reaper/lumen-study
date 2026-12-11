"use client";

/**
 * THE MODEL QUICK MENU — the conversation model control's one menu, laid
 * out like the Claude app's. It views one provider (maker) at a time
 * (owner, 2026-12-08): the provider of the model in use when it opens.
 * Its rows are that provider's newest model per family, at most four,
 * plus the model in use when it is not among them (✓ on the current one,
 * 1–9 picks while the menu has focus). Then "Effort", "More models" (the
 * viewed provider's full ModelMenuList: search, prices, no shortlist) and
 * "More providers" (every provider in the catalog; picking one only
 * changes which provider the menu views), each opening a side flyout.
 *
 * Flyouts are nested MenuShells. Placement: a virtual anchor beside the
 * main menu (right when it fits, else left), bottom-aligned with the row
 * that opened it. The real anchorRef is the control's container, so the
 * control's outside-pointer contract still recognizes them as its own.
 */

import { useEffect, useRef, useState, type RefObject } from "react";
import { XIcon } from "lucide-react";
import type { FastModePick, ModelCatalogEntry } from "@/src/core";
import { MenuShell, type MenuAlign } from "@/components/menu-shell";
import { ModelMenuList, ThinkingMenuList } from "@/components/settings/model-menu";
import { compareQuickRows, compareVendors, modelVendor, QUICK_MENU_MAX, vendorTopModels, type ModelVendor } from "@/components/model-vendor";
import { useQuickMenuRows, type QuickMenuRef } from "@/components/model-quick-menu-rows";
import { useModelPickerStrings } from "@/components/i18n/model-picker";
import { shortModelName } from "@/components/usage-format";
import { MenuRowHint } from "@/components/menu-row-hint";
import { effortHeader, fastModeHint, modelFamilyHint, modelRouteDetail } from "@/components/model-hints";
import { useAppLocale } from "@/components/app-locale";

type Flyout = { kind: "effort" | "more" | "providers"; align: MenuAlign };

const MAIN_TESTID = "model-menu";
const EFFORT_W = 256; // w-64
const MORE_W = 352; // w-[22rem]
const PROVIDERS_W = 224; // w-56
const FLYOUT_GAP = 4;
const HINT_W = 256; // MenuRowHint's max-w-64
// bg-accent is the hover surface (--muted equals the menu's own --card
// in every theme, so it shows nothing here): the same highlight as the
// control that opens this menu. focus-visible, not focus: a row focused
// by the pointer (rows take focus when they close a flyout) must not stay
// lit beside the row actually under the cursor; arrow keys still light it.
const ROW =
	"flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-left text-card-foreground transition-colors hover:bg-accent focus-visible:bg-accent disabled:cursor-not-allowed disabled:opacity-50";

const sameModel = (a: QuickMenuRef, b: QuickMenuRef) => a.provider === b.provider && a.id === b.id;

export function ModelQuickMenu({
	anchorRef,
	models,
	effectiveId,
	effectiveProvider,
	effectiveLevel,
	levels,
	levelsEmpty,
	moreFooter,
	error,
	onPickModel,
	onPickLevel,
	fastMode,
	fastModeAvailable,
	fastModeTiers = false,
	ultrafastAvailable = false,
	fastModeBlocked = false,
	onSetFastMode,
	onClose,
}: {
	/** The control's container: the main menu's anchor and the flyouts' owner. */
	anchorRef: RefObject<HTMLElement | null>;
	/** The federated catalog; undefined while loading. */
	models: ModelCatalogEntry[] | undefined;
	effectiveId: string | undefined;
	effectiveProvider: string | undefined;
	effectiveLevel: string | undefined;
	/** The current model's supported levels. */
	levels: string[];
	/** Shown in the effort flyout when there are no levels. */
	levelsEmpty: string;
	/** The full list's footer note (session model vs Strong default). */
	moreFooter?: string;
	error: string | null;
	onPickModel: (entry: ModelCatalogEntry) => void;
	onPickLevel: (level: string) => void;
	/** The stored fast-mode pick (true = fast, "ultrafast"). */
	fastMode: FastModePick;
	/** The current model accepts fast mode on its route and it is allowed there. */
	fastModeAvailable: boolean;
	/** Show Standard / Fast / Ultrafast rows instead of one switch (OpenAI models). */
	fastModeTiers?: boolean;
	/** The current model offers the ultrafast tier. */
	ultrafastAvailable?: boolean;
	/** The model takes fast mode but its subscription route has not allowed it. */
	fastModeBlocked?: boolean;
	onSetFastMode: (pick: FastModePick) => void;
	onClose: () => void;
}) {
	const t = useModelPickerStrings();
	const effortLocale = useAppLocale();
	const [flyout, setFlyout] = useState<Flyout | null>(null);
	const effortRowRef = useRef<HTMLButtonElement>(null);
	const moreRowRef = useRef<HTMLButtonElement>(null);
	const providersRowRef = useRef<HTMLButtonElement>(null);

	const isSelected = (m: ModelCatalogEntry) => m.id === effectiveId && m.provider === (effectiveProvider ?? m.provider);
	// Every provider in the catalog, in the vendor sections' order, with its model count.
	const vendors = new Map<string, { vendor: ModelVendor; count: number }>();
	for (const m of models ?? []) {
		const vendor = modelVendor(m);
		const entry = vendors.get(vendor.key) ?? vendors.set(vendor.key, { vendor, count: 0 }).get(vendor.key)!;
		entry.count++;
	}
	const vendorList = [...vendors.values()].sort((a, b) => compareVendors(a.vendor, b.vendor));
	// The provider picked in More providers; until then, the model in use's.
	const [pickedVendor, setPickedVendor] = useState<string>();
	const current = models?.find(isSelected);
	const currentVendor = current ? modelVendor(current).key
		: effectiveId !== undefined && effectiveProvider !== undefined ? modelVendor({ provider: effectiveProvider, id: effectiveId }).key
		: undefined;
	const viewedKey = pickedVendor
		?? (currentVendor !== undefined && vendors.has(currentVendor) ? currentVendor : vendorList[0]?.vendor.key);
	const viewed = viewedKey === undefined ? undefined : vendors.get(viewedKey)?.vendor;
	const vendorModels = models && viewedKey !== undefined ? models.filter((m) => modelVendor(m).key === viewedKey) : models;
	// The viewed provider's rows (owner, 2026-12-11): the user's edited list
	// when there is one (the models of it the catalog serves, newest first, at
	// most QUICK_MENU_MAX), else its computed newest models.
	const { vendors: edited, setVendor, resetVendor } = useQuickMenuRows();
	const editedRefs = viewedKey === undefined ? undefined : edited?.get(viewedKey);
	const computed = vendorModels && viewedKey !== undefined ? vendorTopModels(vendorModels, viewedKey) : [];
	const listed = !vendorModels || edited === undefined ? undefined
		: editedRefs === undefined ? computed
		: vendorModels.filter((m) => editedRefs.some((r) => sameModel(r, m))).sort(compareQuickRows).slice(0, QUICK_MENU_MAX);
	// Plus the one in use when it belongs here but is not among them.
	const top = listed && current && modelVendor(current).key === viewedKey && !listed.includes(current)
		? [...listed, current]
		: listed;
	// An edit starts from the rows on screen: the saved list (refs the catalog
	// does not serve now included), or the computed rows on a maker's first edit.
	const editRows = (next: (refs: readonly QuickMenuRef[]) => QuickMenuRef[]) => {
		if (viewedKey === undefined) return;
		setVendor(viewedKey, next(editedRefs ?? computed));
	};
	const removeRow = (m: ModelCatalogEntry) => editRows((refs) => refs.filter((r) => !sameModel(r, m)));
	const isListed = (m: ModelCatalogEntry) => listed?.includes(m) ?? false;

	const mainMenu = () => document.querySelector<HTMLElement>(`[data-testid="${MAIN_TESTID}"]`);

	// The main menu's hover hints sit to its right, or left when there is no room.
	const [hintSide, setHintSide] = useState<"left" | "right">("right");
	useEffect(() => {
		const frame = requestAnimationFrame(() => {
			const rect = mainMenu()?.getBoundingClientRect();
			if (rect && rect.right + HINT_W + 16 > window.innerWidth) setHintSide("left");
		});
		return () => cancelAnimationFrame(frame);
	}, []);
	const fastOn = !!fastMode && fastModeAvailable;
	// The tier the pick runs at: an "ultrafast" pick runs as fast without the tier.
	const tierOn: "standard" | "fast" | "ultrafast" = !fastOn ? "standard"
		: fastMode === "ultrafast" && ultrafastAvailable ? "ultrafast" : "fast";
	const tierRows: { tier: "standard" | "fast" | "ultrafast"; label: string; pick: FastModePick }[] = [
		{ tier: "standard", label: t.speedStandard, pick: false },
		{ tier: "fast", label: t.speedFast, pick: true },
		...(ultrafastAvailable ? [{ tier: "ultrafast" as const, label: t.speedUltrafast, pick: "ultrafast" as const }] : []),
	];

	const openFlyout = (kind: Flyout["kind"]) => {
		if (flyout?.kind === kind) return;
		const rect = mainMenu()?.getBoundingClientRect();
		const width = kind === "effort" ? EFFORT_W : kind === "providers" ? PROVIDERS_W : MORE_W;
		const fitsRight = !rect || rect.right + FLYOUT_GAP + width + 8 <= window.innerWidth;
		setFlyout({ kind, align: fitsRight ? "left" : "right" });
	};
	const toggleFlyout = (kind: Flyout["kind"]) => {
		if (flyout?.kind === kind) setFlyout(null);
		else openFlyout(kind);
	};

	// The flyout's virtual anchor: a zero-height line at the opening row's
	// bottom (the flyout opens UP from it), just past the main menu's side.
	const flyoutRect = (row: RefObject<HTMLButtonElement | null>, align: MenuAlign) => () => {
		const menu = mainMenu()?.getBoundingClientRect();
		const r = row.current?.getBoundingClientRect();
		if (!menu || !r) return null;
		const top = r.bottom + 2 * FLYOUT_GAP;
		return align === "left"
			? { top, bottom: top, left: menu.right + FLYOUT_GAP, right: menu.right + FLYOUT_GAP }
			: { top, bottom: top, left: menu.left - FLYOUT_GAP, right: menu.left - FLYOUT_GAP };
	};

	// 1–9 pick the matching row while focus is in the main menu itself.
	useEffect(() => {
		if (flyout !== null || !top) return;
		const onKey = (e: KeyboardEvent) => {
			if (e.metaKey || e.ctrlKey || e.altKey || !/^[1-9]$/.test(e.key)) return;
			if (!(document.activeElement instanceof Element) || !document.activeElement.closest(`[data-testid="${MAIN_TESTID}"]`)) return;
			const m = top[Number(e.key) - 1];
			if (!m) return;
			e.preventDefault();
			onPickModel(m);
		};
		document.addEventListener("keydown", onKey);
		return () => document.removeEventListener("keydown", onKey);
	}, [flyout, top, onPickModel]);

	const closeFlyout = (row: RefObject<HTMLButtonElement | null>) => {
		setFlyout(null);
		row.current?.focus();
	};

	return (
		<MenuShell
			anchorRef={anchorRef}
			testid={MAIN_TESTID}
			preferredSide="up"
			onClose={() => { onClose(); return "closed"; }}
			menuClass="flex w-60 flex-col gap-0.5 rounded-xl border bg-card p-1.5 text-sm shadow-xl"
		>
			{error && <div className="px-2.5 py-1 text-xs text-destructive">{error}</div>}
			{top === undefined ? (
				<div className="px-2.5 py-1.5 text-muted-foreground">{t.loadingModels}</div>
			) : top.length === 0 ? (
				<div className="px-2.5 py-1.5 text-muted-foreground">
					{vendorModels?.length ? t.nothingHere : t.noModels}
				</div>
			) : (
				top.map((m, i) => {
					// Rows the user can remove show × in the ✓ / number slot on hover.
					const removable = isListed(m);
					const mark = removable ? " group-hover:invisible" : "";
					return (
						<div key={`${m.provider}/${m.id}`} className={removable ? "group relative" : undefined}>
							<MenuRowHint
								title={shortModelName(m.name, m.id)}
								text={modelFamilyHint(m.id, m.name)}
								detail={modelRouteDetail(m)}
								side={hintSide}
							>
							<button
								type="button"
								data-testid={`model-quick-${m.id.replace(/[^a-z0-9-]/gi, "_")}`}
								onClick={() => onPickModel(m)}
								onMouseEnter={(e) => { if (flyout) { setFlyout(null); e.currentTarget.focus(); } }}
								className={ROW}
							>
								<span className="min-w-0 truncate">{shortModelName(m.name, m.id)}</span>
								{isSelected(m) ? (
									<span aria-label={t.currentModel} className={`shrink-0 text-(--lh-accent)${mark}`}>✓</span>
								) : i < 9 ? (
									<span aria-hidden className={`shrink-0 text-xs tabular-nums text-muted-foreground${mark}`}>{i + 1}</span>
								) : null}
							</button>
							</MenuRowHint>
							{removable && (
								<button
									type="button"
									data-arrow-skip
									tabIndex={-1}
									data-testid={`model-quick-remove-${m.id.replace(/[^a-z0-9-]/gi, "_")}`}
									aria-label={t.removeFromQuick(shortModelName(m.name, m.id))}
									title={t.removeFromQuickTitle}
									onClick={() => removeRow(m)}
									className="invisible absolute top-1/2 right-1.5 flex size-5 -translate-y-1/2 items-center justify-center rounded text-muted-foreground transition-colors group-hover:visible hover:bg-background/60 hover:text-foreground"
								>
									<XIcon aria-hidden className="size-3.5" />
								</button>
							)}
						</div>
					);
				})
			)}
			<div aria-hidden className="mx-1 my-1 border-t" />
			<button
				ref={effortRowRef}
				type="button"
				data-testid="model-menu-effort"
				aria-expanded={flyout?.kind === "effort"}
				disabled={effectiveId === undefined}
				onClick={() => toggleFlyout("effort")}
				onMouseEnter={() => openFlyout("effort")}
				onKeyDown={(e) => { if (e.key === "ArrowRight") { e.preventDefault(); openFlyout("effort"); } }}
				className={`${ROW}${flyout?.kind === "effort" ? " bg-accent" : ""}`}
			>
				<span>{t.effort}</span>
				<span className="shrink-0 text-muted-foreground">
					{effectiveLevel === undefined ? "—" : t.thinkingLevel(effectiveLevel)}
				</span>
			</button>
			<button
				ref={moreRowRef}
				type="button"
				data-testid="model-menu-more"
				aria-expanded={flyout?.kind === "more"}
				onClick={() => toggleFlyout("more")}
				onMouseEnter={() => openFlyout("more")}
				onKeyDown={(e) => { if (e.key === "ArrowRight") { e.preventDefault(); openFlyout("more"); } }}
				className={`${ROW}${flyout?.kind === "more" ? " bg-accent" : ""}`}
			>
				<span>{t.moreModels}</span>
			</button>
			<button
				ref={providersRowRef}
				type="button"
				data-testid="model-menu-providers"
				aria-expanded={flyout?.kind === "providers"}
				disabled={vendorList.length === 0}
				onClick={() => toggleFlyout("providers")}
				onMouseEnter={() => openFlyout("providers")}
				onKeyDown={(e) => { if (e.key === "ArrowRight") { e.preventDefault(); openFlyout("providers"); } }}
				className={`${ROW}${flyout?.kind === "providers" ? " bg-accent" : ""}`}
			>
				<span>{t.moreProviders}</span>
				{viewed && <span className="min-w-0 truncate text-muted-foreground">{viewed.label}</span>}
			</button>
			<div aria-hidden className="mx-1 my-1 border-t" />
			<div className="px-2.5 pt-0.5 text-xs text-muted-foreground">{t.fastMode}</div>
			<MenuRowHint text={fastModeHint(effectiveProvider, effectiveId, models?.find(isSelected)?.route, fastModeBlocked)} side={hintSide}>
				{fastModeTiers ? (
					<div role="radiogroup" aria-label={t.speed} data-testid="model-menu-speed" className="flex flex-col gap-0.5">
						{tierRows.map(({ tier, label, pick }) => (
							<button
								key={tier}
								type="button"
								role="radio"
								data-testid={`model-menu-speed-${tier}`}
								aria-checked={tierOn === tier}
								aria-disabled={!fastModeAvailable}
								onClick={() => { if (fastModeAvailable && tierOn !== tier) onSetFastMode(pick); }}
								onMouseEnter={(e) => { if (flyout) { setFlyout(null); e.currentTarget.focus(); } }}
								className={`${ROW}${fastModeAvailable ? "" : " cursor-not-allowed opacity-50 hover:bg-transparent focus-visible:bg-transparent"}`}
							>
								<span>{label}</span>
								{tierOn === tier && <span aria-hidden className="shrink-0 text-(--lh-accent)">✓</span>}
							</button>
						))}
					</div>
				) : (
				<button
					type="button"
					role="switch"
					data-testid="model-menu-fast-mode"
					aria-checked={fastOn}
					aria-disabled={!fastModeAvailable}
					onClick={() => { if (fastModeAvailable) onSetFastMode(!fastOn); }}
					onMouseEnter={(e) => { if (flyout) { setFlyout(null); e.currentTarget.focus(); } }}
					className={`${ROW}${fastModeAvailable ? "" : " cursor-not-allowed opacity-50 hover:bg-transparent focus-visible:bg-transparent"}`}
				>
					<span>{t.enableFastMode}</span>
					<span
						aria-hidden
						className={`relative h-4 w-7 shrink-0 rounded-full transition-colors ${fastOn ? "bg-(--lh-accent)" : "bg-muted-foreground/40"}`}
					>
						<span className={`absolute top-0.5 left-0.5 size-3 rounded-full bg-background transition-transform ${fastOn ? "translate-x-3" : ""}`} />
					</span>
				</button>
				)}
			</MenuRowHint>

			{flyout?.kind === "effort" && (
				<MenuShell
					anchorRef={anchorRef}
					getAnchorRect={flyoutRect(effortRowRef, flyout.align)}
					testid="thinking-menu"
					preferredSide="up"
					align={flyout.align}
					onClose={() => { closeFlyout(effortRowRef); return "closed"; }}
					menuClass="flex w-64 flex-col gap-0.5 rounded-xl border bg-card p-1.5 text-sm shadow-xl"
				>
					<div
						className="flex flex-col gap-0.5"
						onKeyDown={(e) => { if (e.key === "ArrowLeft") { e.preventDefault(); closeFlyout(effortRowRef); } }}
					>
						{levels.length > 0 && <p className="px-2 pt-1 pb-1.5 text-xs text-muted-foreground">{effortHeader(effortLocale)}</p>}
						<ThinkingMenuList
							levels={levels}
							effectiveLevel={effectiveLevel}
							onPick={onPickLevel}
							empty={levelsEmpty}
							hintSide={flyout.align === "left" ? "right" : "left"}
						/>
					</div>
				</MenuShell>
			)}
			{flyout?.kind === "more" && (
				<MenuShell
					anchorRef={anchorRef}
					getAnchorRect={flyoutRect(moreRowRef, flyout.align)}
					testid="model-more-menu"
					preferredSide="up"
					align={flyout.align}
					onClose={() => { closeFlyout(moreRowRef); return "closed"; }}
					menuClass="flex w-[22rem] flex-col rounded-xl border bg-card p-2 text-xs shadow-xl"
				>
					<ModelMenuList
						// Keyed by provider: a new provider is a fresh list (search cleared).
						key={viewedKey}
						models={vendorModels}
						effectiveId={effectiveId}
						effectiveProvider={effectiveProvider}
						onPick={onPickModel}
						footer={moreFooter}
						shortlist={false}
						sections={false}
						quickTicks={listed && viewedKey !== undefined ? {
							isTicked: isListed,
							canTick: listed.length < QUICK_MENU_MAX,
							max: QUICK_MENU_MAX,
							toggle: (m) => editRows((refs) => isListed(m)
								? refs.filter((r) => !sameModel(r, m))
								: refs.some((r) => sameModel(r, m)) ? [...refs] : [...refs, { provider: m.provider, id: m.id }]),
							reset: editedRefs !== undefined ? () => resetVendor(viewedKey) : undefined,
						} : undefined}
					/>
				</MenuShell>
			)}
			{flyout?.kind === "providers" && (
				<MenuShell
					anchorRef={anchorRef}
					getAnchorRect={flyoutRect(providersRowRef, flyout.align)}
					testid="model-providers-menu"
					preferredSide="up"
					align={flyout.align}
					onClose={() => { closeFlyout(providersRowRef); return "closed"; }}
					menuClass="flex w-56 flex-col gap-0.5 rounded-xl border bg-card p-1.5 text-sm shadow-xl"
				>
					<div
						className="flex max-h-80 flex-col gap-0.5 overflow-y-auto"
						onKeyDown={(e) => { if (e.key === "ArrowLeft") { e.preventDefault(); closeFlyout(providersRowRef); } }}
					>
						{vendorList.map(({ vendor, count }) => (
							<button
								key={vendor.key}
								type="button"
								data-testid={`model-provider-${vendor.key.replace(/[^a-z0-9-]/gi, "_")}`}
								aria-current={vendor.key === viewedKey ? "true" : undefined}
								onClick={() => { setPickedVendor(vendor.key); closeFlyout(providersRowRef); }}
								className={ROW}
							>
								<span className="min-w-0 truncate">{vendor.label}</span>
								<span className="flex shrink-0 items-center gap-2">
									<span className="text-xs tabular-nums text-muted-foreground">{count}</span>
									<span aria-hidden className={`w-3 text-(--lh-accent)${vendor.key === viewedKey ? "" : " invisible"}`}>✓</span>
								</span>
							</button>
						))}
					</div>
				</MenuShell>
			)}
		</MenuShell>
	);
}
