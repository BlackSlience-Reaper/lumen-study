"use client";

/**
 * THE ACCOUNT ROW AND MENU at the bottom of the sidebar (owner 2026-12-06,
 * modelled on Claude's): avatar + name + the main model's plan; a click
 * opens a menu above it — Settings, Usage, Language ▸, Edit profile,
 * Update learner profile (the intake, finals-week plan #8), Keyboard
 * shortcuts. Replaces the plain "Settings" row.
 *
 * A desktop app running the Lumen Hub gate (LH_HUB_GATE=1 only, while
 * sign-in is optional — owner 2026-12-07) adds the Hub account at the
 * bottom: who is signed in, and Sign out (the main process confirms, then
 * returns the app to its sign-in gate).
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { BookUserIcon, CheckIcon, ChevronRightIcon, CircleGaugeIcon, GlobeIcon, KeyboardIcon, LogOutIcon, SettingsIcon, UserRoundPenIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import type { AppLanguage, ClaudeCodeAuthStatus } from "@/src/core";
import { bindingForAction, formatBinding } from "@/src/core";
import { MenuShell } from "@/components/menu-shell";
import { useInteractionLayers } from "@/components/interaction-layers";
import { useAppLanguageChoice, useAppLocale } from "@/components/app-locale";
import { ProfileAvatar, useProfile } from "@/components/profile";
import { useSettingsDialog } from "@/components/settings/settings-dialog.tsx";
import { notifySettingsSaved, useSettingsSaved } from "@/components/settings-signal";
import { cn } from "@/lib/utils";

const STRINGS = {
	en: {
		account: "Account",
		setUpProfile: "Set up profile",
		settings: "Settings",
		usage: "Usage",
		language: "Language",
		english: "English",
		chinese: "中文",
		system: "Follow system",
		editProfile: "Edit profile",
		updateLearnerProfile: "Update learner profile",
		shortcuts: "Keyboard shortcuts",
		languageFailed: "The language could not be saved.",
		hubAccount: "Lumen Hub: {name}",
		hubSignOut: "Sign out",
	},
	zh: {
		account: "账户",
		setUpProfile: "设置个人资料",
		settings: "设置",
		usage: "用量",
		language: "语言",
		english: "English",
		chinese: "中文",
		system: "跟随系统",
		editProfile: "编辑个人资料",
		updateLearnerProfile: "更新学习画像",
		shortcuts: "快捷键",
		languageFailed: "语言没能保存。",
		hubAccount: "Lumen Hub：{name}",
		hubSignOut: "退出登录",
	},
} satisfies Record<AppLanguage, Record<string, string>>;

const ITEM = "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-sm text-foreground transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:outline-none";

/** The Lumen Hub account of a gated desktop app, re-read whenever the menu
 *  opens; null in the browser and whenever the gate is off. */
function useHubAccount(open: boolean): string | null {
	const [account, setAccount] = useState<string | null>(null);
	useEffect(() => {
		const bridge = typeof window === "undefined" ? undefined : window.lh?.hubAccount;
		if (!bridge || !open) return;
		let live = true;
		bridge.get().then((value) => { if (live) setAccount(value ? value.name ?? value.email ?? "" : null); }).catch(() => { if (live) setAccount(null); });
		return () => { live = false; };
	}, [open]);
	return account;
}

/** "plus" → "Plus", "pro" → "Pro". */
function planWord(plan: string): string {
	return plan.split(/[\s_-]+/).filter(Boolean).map((word) => word[0]!.toUpperCase() + word.slice(1)).join(" ");
}

/** The plan of the subscription the main model uses: "Claude Max",
 *  "ChatGPT Plus"; null for an API key or an unknown plan. */
export function usePlanLabel(): string | null {
	const [label, setLabel] = useState<string | null>(null);
	const sequence = useRef(0);
	const read = useCallback(async () => {
		const ticket = ++sequence.current;
		let next: string | null = null;
		try {
			const settings = await fetch("/api/settings", { cache: "no-store" }).then((res) => res.ok ? res.json() : null) as { settings?: { models?: { strong?: { model?: { provider?: string } } } } } | null;
			const provider = settings?.settings?.models?.strong?.model?.provider;
			if (provider === "claude-code") {
				const auth = await fetch("/api/claude-code/auth", { cache: "no-store", headers: { "x-lumen-study-claude-code": "1" } }).then((res) => res.ok ? res.json() : null) as ClaudeCodeAuthStatus | null;
				const plan = auth?.state === "signed-in" && auth.method === "subscription" && typeof auth.plan === "string" ? auth.plan.trim() : "";
				if (plan) next = /^claude\b/i.test(plan) ? plan : `Claude ${planWord(plan)}`;
			} else if (provider === "chatgpt") {
				const usage = await fetch("/api/subscriptions/usage?provider=chatgpt", { cache: "no-store", headers: { "x-lumen-study-subscriptions": "1" } }).then((res) => res.ok ? res.json() : null) as { plan?: unknown } | null;
				const plan = typeof usage?.plan === "string" ? usage.plan.trim() : "";
				if (plan) next = `ChatGPT ${planWord(plan)}`;
			}
		} catch { next = null; }
		if (ticket === sequence.current) setLabel(next);
	}, []);
	useEffect(() => { void read(); }, [read]);
	useSettingsSaved((section) => { if (section === "models" || section === "claudeCode") void read(); });
	return label;
}

export function AccountMenu() {
	const locale = useAppLocale();
	const t = STRINGS[locale];
	const { profile } = useProfile();
	const plan = usePlanLabel();
	const { open: openSettings } = useSettingsDialog();
	const { chosen, setChosen } = useAppLanguageChoice();
	const interactions = useInteractionLayers();
	const anchorRef = useRef<HTMLButtonElement>(null);
	const languageRef = useRef<HTMLButtonElement>(null);
	const [open, setOpen] = useState(false);
	const [languageOpen, setLanguageOpen] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const close = useCallback(() => { setOpen(false); setLanguageOpen(false); }, []);
	const hubAccount = useHubAccount(open);
	const router = useRouter();

	// Any pointerdown outside the menu (and its trigger) closes it.
	useEffect(() => {
		if (!open) return;
		const onPointerDown = (event: PointerEvent) => {
			if (!interactions.isElementEligible(document.querySelector<HTMLElement>('[data-testid="account-menu"]'))) return;
			const target = event.target as Node;
			if (target instanceof Element && target.closest("[data-lh-menu]")) return;
			if (anchorRef.current?.contains(target)) return;
			close();
		};
		document.addEventListener("pointerdown", onPointerDown);
		return () => document.removeEventListener("pointerdown", onPointerDown);
	}, [open, interactions, close]);

	const go = (section: string, row?: string) => { close(); openSettings(section, row); };

	const chooseLanguage = async (language: AppLanguage | undefined) => {
		close();
		if (language === chosen) return;
		setError(null);
		try {
			const current = await fetch("/api/settings", { cache: "no-store" }).then((res) => res.ok ? res.json() : null) as { settings?: { general?: Record<string, unknown> } } | null;
			if (!current) throw new Error("read");
			const { language: _previous, ...general } = current.settings?.general ?? {};
			const res = await fetch("/api/settings/general", {
				method: "PUT", headers: { "content-type": "application/json" },
				body: JSON.stringify(language ? { ...general, language } : general),
			});
			if (!res.ok) throw new Error(String(res.status));
			setChosen(language);
			notifySettingsSaved("general");
		} catch { setError(t.languageFailed); }
	};

	const name = profile.name;
	const shortcut = formatBinding(bindingForAction("open-settings"));
	const languageOptions: { value: AppLanguage | undefined; label: string; testid: string }[] = [
		{ value: "en", label: t.english, testid: "account-language-en" },
		{ value: "zh", label: t.chinese, testid: "account-language-zh" },
		{ value: undefined, label: t.system, testid: "account-language-system" },
	];

	return <div className="px-2 pb-3">
		{error && <p role="alert" className="px-3 pb-1 text-xs text-error">{error}</p>}
		<button ref={anchorRef} type="button" data-testid="account-entry" aria-haspopup="menu" aria-expanded={open} aria-label={t.account}
			onClick={() => { setOpen((o) => !o); setLanguageOpen(false); setError(null); }}
			className="flex h-10 w-full min-w-0 items-center gap-2.5 rounded-lg px-2 text-sm text-foreground transition-colors hover:bg-accent">
			<ProfileAvatar name={name} avatar={profile.avatar} size={24} />
			<span className="flex min-w-0 flex-1 items-baseline gap-1 truncate text-left">
				<span data-testid="account-name" className={cn("truncate font-medium", !name && "text-muted-foreground")}>{name ?? t.setUpProfile}</span>
				{plan && <span data-testid="account-plan" className="shrink-0 text-xs text-muted-foreground">· {plan}</span>}
			</span>
		</button>
		{open && (
			<MenuShell onClose={() => { close(); return "closed"; }} anchorRef={anchorRef} testid="account-menu" preferredSide="up" align="left"
				menuClass="flex w-64 flex-col gap-0.5 select-none rounded-xl border bg-card p-1.5 text-sm shadow-xl">
				<div role="menu" aria-label={t.account} className="flex flex-col gap-0.5">
					{name && <div data-testid="account-menu-header" className="truncate px-2.5 pt-1 pb-1.5 text-xs text-muted-foreground">{name}</div>}
					<button type="button" role="menuitem" data-testid="account-settings" className={ITEM} onClick={() => go("keys")}>
						<SettingsIcon className="size-4 text-muted-foreground" />
						<span className="flex-1">{t.settings}</span>
						<span className="text-xs text-muted-foreground">{shortcut}</span>
					</button>
					<button type="button" role="menuitem" data-testid="account-usage" className={ITEM} onClick={() => go("keys")}>
						<CircleGaugeIcon className="size-4 text-muted-foreground" />
						<span className="flex-1">{t.usage}</span>
					</button>
					<button ref={languageRef} type="button" role="menuitem" aria-haspopup="menu" aria-expanded={languageOpen} data-testid="account-language" className={cn(ITEM, languageOpen && "bg-accent")}
						onClick={() => setLanguageOpen((o) => !o)}>
						<GlobeIcon className="size-4 text-muted-foreground" />
						<span className="flex-1">{t.language}</span>
						<ChevronRightIcon className="size-4 text-muted-foreground" />
					</button>
					{languageOpen && <div role="menu" aria-label={t.language} data-testid="account-language-menu" className="ml-6 flex flex-col gap-0.5 border-l border-border pl-1.5">
						{languageOptions.map((option) => (
							<button key={option.testid} type="button" role="menuitemradio" aria-checked={chosen === option.value} data-testid={option.testid} className={ITEM}
								onClick={() => void chooseLanguage(option.value)}>
								<span className="flex-1">{option.label}</span>
								{chosen === option.value && <CheckIcon className="size-4 text-muted-foreground" />}
							</button>
						))}
					</div>}
					<button type="button" role="menuitem" data-testid="account-edit-profile" className={ITEM} onClick={() => go("general", "profile")}>
						<UserRoundPenIcon className="size-4 text-muted-foreground" />
						<span className="flex-1">{t.editProfile}</span>
					</button>
					{/* The intake's entry since it left home's mode row (finals-week plan #8). */}
					<button type="button" role="menuitem" data-testid="account-run-intake" className={ITEM} onClick={() => { close(); router.push("/chat/new?mode=intake"); }}>
						<BookUserIcon className="size-4 text-muted-foreground" />
						<span className="flex-1">{t.updateLearnerProfile}</span>
					</button>
					<button type="button" role="menuitem" data-testid="account-shortcuts" className={ITEM} onClick={() => go("keyboard")}>
						<KeyboardIcon className="size-4 text-muted-foreground" />
						<span className="flex-1">{t.shortcuts}</span>
					</button>
					{hubAccount !== null && <>
						<div role="separator" className="my-1 border-t border-border" />
						{hubAccount && <div data-testid="account-hub-name" className="truncate px-2.5 pt-0.5 pb-1 text-xs text-muted-foreground">{t.hubAccount.replace("{name}", hubAccount)}</div>}
						<button type="button" role="menuitem" data-testid="account-hub-sign-out" className={ITEM} onClick={() => { close(); void window.lh?.hubAccount?.signOut().catch(() => {}); }}>
							<LogOutIcon className="size-4 text-muted-foreground" />
							<span className="flex-1">{t.hubSignOut}</span>
						</button>
					</>}
				</div>
			</MenuShell>
		)}
	</div>;
}
