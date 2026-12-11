"use client";

/**
 * THE VERIFICATION FLOW (/verify, owner 2026-12-06): the agent-led intake
 * as a full-window, Persona-style step flow instead of an intake chat.
 *
 *   start   "Getting started" + Begin verifying: creates a hidden intake
 *           record (flow "verify", out of the sidebar) and sends the opening
 *           message. A resumed run (?chat=) skips it.
 *   steps   every open ask_profile_step call of the agent's newest message,
 *           one screen each. Back moves within that batch only (answers
 *           already sent can't be taken back); the last screen sends the
 *           batch's answers in call order, and the server wakes the agent on
 *           the last one.
 *   waiting the loading ring while the agent works.
 *   done    once a memory_commit saved something and the turn settled.
 *
 * ✕ counts as closing the Quick identity check (owner 2026-12-12): it
 * stores the close (memory.intakeCheckDismissed), then leaves for `from`
 * (the page the learner came from), whose composer is locked; the run
 * stays resumable from the check's Continue. Done, after a save, only
 * leaves. Nothing the agent writes as prose is shown.
 */

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { useRouter } from "next/navigation";
import { FileIcon, FolderIcon, PaperclipIcon, XIcon } from "lucide-react";
import {
	CLAUDE_CODE_NOT_SIGNED_IN,
	directoryReferencePath,
	filePathLabel,
	parseProfileStepInput,
	pendingQuestionSetOf,
	PROFILE_NAME_MAX,
	PROFILE_STEP_TOOL,
	quoteFilePath,
	type LhMessage,
	type ProfileStepInput,
	type QuestionAnswerData,
} from "@/src/core";
import { useChatSession } from "@/components/session";
import { pathsForFiles } from "@/components/attach-files-button";
import { notifySettingsSaved } from "@/components/settings-signal";
import { dismissIntakeCheck } from "@/components/intake-lock";
import { ModelControl } from "@/components/model-picker";
import { useSettingsDialog } from "@/components/settings/settings-dialog";
import { ProfileAvatar, prepareAvatar, uploadAvatar, useProfile } from "@/components/profile";
import {
	ErrorIllustration,
	FAINT,
	PAGE,
	PersonaBody,
	PersonaButton,
	PersonaCard,
	PersonaChoice,
	PersonaFinePrint,
	PersonaFooter,
	PersonaHeader,
	PersonaInput,
	PersonaLink,
	PersonaSelect,
	PersonaSpinner,
	PersonaSubtitle,
	PersonaTextarea,
	PersonaTitle,
	StudentIllustration,
	SuccessMark,
} from "@/components/verify/persona-ui";
import { countryOptions, localeForLanguage, type CountryOption } from "@/components/verify/countries";
import { loadSchools, matchSchools } from "@/components/verify/schools";
import { safeReturnPath, verifyHref } from "@/components/verify/verify-paths";
import { screenLocale, systemLanguageName, useSystemLocale, useVerifyStrings, VerifyLocaleProvider, type VerifyLocale, type VerifyStrings } from "@/components/verify/i18n";

/** What the agent receives as the run's first message (never shown): it
 *  names the system language, which the prompt has the agent start in. */
const openingMessage = (locale: VerifyLocale) =>
	`I'm starting the verification flow. Lead me through it, one screen at a time. My system language is ${systemLanguageName(locale)}.`;
const STALLED_NUDGE = "Continue with the next screen.";
/** The nudge, naming the language the learner picked in the footer. */
const stalledNudge = (chosen: VerifyLocale | null) =>
	chosen ? `${STALLED_NUDGE} Write it in ${systemLanguageName(chosen)}, the language I picked.` : STALLED_NUDGE;

export interface VerifyChatSeed {
	id: string;
	messages: LhMessage[];
	inFlight: boolean;
	error?: string;
}

export function VerifyFlow({ initialChat, from }: { initialChat: VerifyChatSeed | null; from: string }) {
	const router = useRouter();
	const rootRef = useRef<HTMLDivElement>(null);
	const system = useSystemLocale();
	// The footer menu's pick (null = none yet): overrides the fixed text's
	// language for the rest of the run and rides every answer to the agent.
	const [chosen, setChosen] = useState<VerifyLocale | null>(null);
	const start = chosen ?? system;
	const [chat, setChat] = useState<VerifyChatSeed | null>(initialChat);
	const exit = useCallback(() => router.push(safeReturnPath(from)), [router, from]);
	// ✕: the close is stored before leaving, so the page renders locked
	// (a failed write still leaves).
	const close = useCallback(async () => {
		await dismissIntakeCheck();
		exit();
	}, [exit]);
	useInertOutside(rootRef);

	return (
		<div ref={rootRef} data-testid="verify-page" className={`fixed inset-0 z-[80] flex items-center justify-center ${PAGE}`}>
			{/* The window-drag band first in the DOM (Electron resolves no-drag
			    carve-outs by DOM order), then the card, carved out. */}
			<div className="lh-drag absolute inset-x-0 top-0 h-13" aria-hidden="true" />
			<div className="lh-no-drag">
				{chat
					? <VerifySession key={chat.id} seed={chat} onExit={exit} onClose={() => void close()} system={system} chosen={chosen} onChoose={setChosen} />
					: <VerifyLocaleProvider locale={start}><StartScreen system={start} onChoose={setChosen} onExit={() => void close()} onCreated={(id) => {
						window.history.replaceState(null, "", verifyHref({ from: safeReturnPath(from), chat: id }));
						// The opening turn is already running: attach to it like a
						// returning visitor (StrictMode-safe, unlike a send on mount).
						setChat({ id, messages: [], inFlight: true });
					}} /></VerifyLocaleProvider>}
			</div>
		</div>
	);
}

// ─── Start ───────────────────────────────────────────────────────────────────

function StartScreen({ system, onChoose, onExit, onCreated }: { system: VerifyLocale; onChoose: (locale: VerifyLocale) => void; onExit: () => void; onCreated: (id: string) => void }) {
	const s = useVerifyStrings();
	const titleId = useId();
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const beginRef = useRef<HTMLButtonElement>(null);
	useEffect(() => { beginRef.current?.focus({ preventScroll: true }); }, []);
	const begin = async () => {
		if (busy) return;
		setBusy(true);
		setError(null);
		try {
			const res = await fetch("/api/chats", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ title: "Verification", kind: "intake", flow: "verify" }),
			});
			const body = await res.json().catch(() => null) as { id?: unknown } | null;
			if (!res.ok || typeof body?.id !== "string") throw new Error();
			// The opening message goes before the run mounts, so its turn is
			// live when the session view attaches.
			const opened = await fetch("/api/chat", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ chatId: body.id, input: { type: "text", text: openingMessage(system) } }),
			});
			await opened.text().catch(() => {});
			if (!opened.ok) throw new Error();
			onCreated(body.id);
		} catch {
			setError(s.startError);
			setBusy(false);
		}
	};
	return (
		<PersonaCard labelledBy={titleId}>
			<PersonaHeader onClose={onExit} />
			<PersonaBody>
				<PersonaTitle id={titleId}>{s.startTitle}</PersonaTitle>
				<PersonaSubtitle>{s.startSubtitle}</PersonaSubtitle>
				<div className="mt-9 mb-9"><StudentIllustration /></div>
				<PersonaFinePrint>
					{s.consentBefore}<span className="text-[#141413] underline underline-offset-2 dark:text-[#f5f4ef]">{s.consentLink}</span>{s.consentAfter}
				</PersonaFinePrint>
				<PersonaButton ref={beginRef} data-testid="verify-begin" className="mt-5" disabled={busy} onClick={() => void begin()}>
					{s.begin}
				</PersonaButton>
				{error && <p role="alert" className="mt-3 text-center text-[13.5px] text-[#b53333] dark:text-[#e5786d]">{error}</p>}
			</PersonaBody>
			<PersonaFooter onLanguageChange={onChoose} />
		</PersonaCard>
	);
}

// ─── The run ─────────────────────────────────────────────────────────────────

interface StepMember {
	key: string;
	toolCallId: string;
	step: ProfileStepInput;
}

function VerifySession({ seed, onExit, onClose, system, chosen, onChoose }: {
	seed: VerifyChatSeed;
	/** Done: leaves. */
	onExit: () => void;
	/** ✕ before a save: stores the close, then leaves. */
	onClose: () => void;
	system: VerifyLocale;
	chosen: VerifyLocale | null;
	onChoose: (locale: VerifyLocale) => void;
}) {
	const session = useChatSession({ chatId: seed.id, initialMessages: seed.messages, initialError: seed.error, initiallyInFlight: seed.inFlight });
	const { nativeMessages, status, error, send, clearError } = session;

	const members = useMemo<StepMember[]>(() => pendingQuestionSetOf(nativeMessages).flatMap((member) => {
		if (member.tool !== PROFILE_STEP_TOOL) return [];
		const step = parseProfileStepInput(member.input);
		return step ? [{ key: member.key, toolCallId: member.toolCallId, step }] : [];
	}), [nativeMessages]);
	const batchKey = members.map((member) => member.key).join("|");

	// The batch's answers and position, reset when a new batch arrives.
	const [batch, setBatch] = useState(batchKey);
	const [held, setHeld] = useState<ReadonlyMap<string, QuestionAnswerData>>(new Map());
	const [index, setIndex] = useState(0);
	if (batch !== batchKey) {
		setBatch(batchKey);
		setHeld(new Map());
		setIndex(0);
	}
	const [sending, setSending] = useState(false);

	const sendBatch = async (answers: ReadonlyMap<string, QuestionAnswerData>) => {
		setSending(true);
		try {
			for (const member of members) {
				const answer = answers.get(member.key);
				if (!answer) return;
				if (!(await send({ type: "answer", toolCallId: member.toolCallId, answer }, undefined, member.key))) return;
			}
		} finally {
			setSending(false);
		}
	};
	const answer = (data: QuestionAnswerData) => {
		const member = members[index];
		if (!member || sending) return;
		const next = new Map(held).set(member.key, chosen ? { ...data, language: systemLanguageName(chosen) } : data);
		setHeld(next);
		if (index < members.length - 1) setIndex(index + 1);
		else void sendBatch(next);
	};

	const committed = useMemo(() => savedToMemory(nativeMessages), [nativeMessages]);
	const running = status === "submitted" || status === "streaming" || sending;
	// The finish lifts the intake lock: every lockable page re-reads.
	const announced = useRef(false);
	useEffect(() => {
		if (committed && !running && !announced.current) {
			announced.current = true;
			notifySettingsSaved("memory");
		}
	}, [committed, running]);

	const screenLanguage = members[index]?.step.language ?? lastLanguage(nativeMessages);
	const language = chosen ? systemLanguageName(chosen) : screenLanguage;
	const locale = chosen ?? screenLocale(screenLanguage) ?? system;
	const current = members[index];

	let screen: ReactNode;
	if (error && !running && error.message === CLAUDE_CODE_NOT_SIGNED_IN) {
		screen = <NotSignedInScreen chatId={seed.id} onRetry={() => { clearError(); void send({ type: "retry" }); }} />;
	} else if (error && !running) {
		screen = (
			<MessageScreen
				illustration={<ErrorIllustration />}
				title={(s) => s.errorTitle}
				subtitle={() => error.message}
				action={(s) => s.tryAgain}
				onAction={() => { clearError(); void send({ type: "retry" }); }}
			/>
		);
	} else if (current && !sending) {
		screen = <StepScreen key={current.key} step={current.step} initial={held.get(current.key)} onAnswer={answer} />;
	} else if (committed && !running) {
		screen = <SuccessScreen onDone={onExit} />;
	} else if (running || nativeMessages.length === 0) {
		screen = <PersonaBody center><Waiting /></PersonaBody>;
	} else {
		// The agent's turn ended without a screen or a save.
		screen = (
			<MessageScreen
				illustration={<ErrorIllustration />}
				title={(s) => s.stalledTitle}
				subtitle={(s) => s.stalledSubtitle}
				action={(s) => s.continue}
				onAction={() => void send({ type: "text", text: stalledNudge(chosen) })}
			/>
		);
	}

	return (
		<VerifyLocaleProvider locale={locale}>
			<PersonaCard>
				<PersonaHeader onBack={current && !sending && index > 0 ? () => setIndex(index - 1) : undefined} onClose={committed ? onExit : onClose} />
				{screen}
				<PersonaFooter language={language} onLanguageChange={onChoose} />
			</PersonaCard>
		</VerifyLocaleProvider>
	);
}

function Waiting() {
	const s = useVerifyStrings();
	return <PersonaSpinner label={s.waiting} />;
}

/** The success screen, laid out as the original's flow ends: the heading
 *  and its line at the top, left-aligned; the party popper centered just
 *  under them; Done right below it, with the rest of the card left empty. */
function SuccessScreen({ onDone }: { onDone: () => void }) {
	const s = useVerifyStrings();
	const ref = useRef<HTMLButtonElement>(null);
	useEffect(() => { ref.current?.focus({ preventScroll: true }); }, []);
	return (
		<div data-testid="verify-success" className="flex min-h-0 flex-1 flex-col overflow-y-auto px-6 pb-6">
			<PersonaTitle>{s.doneTitle}</PersonaTitle>
			<PersonaSubtitle>{s.doneSubtitle}</PersonaSubtitle>
			<div className="flex justify-center pt-12 pb-10"><SuccessMark /></div>
			<PersonaButton ref={ref} data-testid="verify-done" onClick={onDone}>{s.done}</PersonaButton>
		</div>
	);
}

/** The turn failed because Claude Code isn't signed in (a Claude model with
 *  no Anthropic key runs through it): say so, and offer the two ways out —
 *  another configured model for this run (picking one retries at once), or
 *  signing in under Settings → AI providers and trying again. */
function NotSignedInScreen({ chatId, onRetry }: { chatId: string; onRetry: () => void }) {
	const s = useVerifyStrings();
	const { open: openSettings } = useSettingsDialog();
	const ref = useRef<HTMLButtonElement>(null);
	useEffect(() => { ref.current?.focus({ preventScroll: true }); }, []);
	// The run's model as first read; a later, different pick retries.
	const seen = useRef<string | undefined>(undefined);
	const retried = useRef(false);
	const modelChanged = useCallback((model: string | undefined) => {
		if (!model) return;
		if (seen.current === undefined) { seen.current = model; return; }
		if (model === seen.current || retried.current) return;
		retried.current = true;
		onRetry();
	}, [onRetry]);
	return (
		<PersonaBody center>
			<ErrorIllustration />
			<div className="mt-8"><PersonaTitle>{s.notSignedInTitle}</PersonaTitle></div>
			<PersonaSubtitle>{s.notSignedInBody}</PersonaSubtitle>
			<div data-testid="verify-model" className="mt-6 flex items-center justify-center gap-2 text-[14px]">
				<span className={FAINT}>{s.model}</span>
				<ModelControl chatId={chatId} onModelChange={modelChanged} />
			</div>
			<PersonaButton ref={ref} data-testid="verify-retry" className="mt-6" onClick={onRetry}>{s.tryAgain}</PersonaButton>
			<PersonaLink testid="verify-open-settings" onClick={() => openSettings("keys")}>{s.openSettings}</PersonaLink>
		</PersonaBody>
	);
}

type Localized = (s: VerifyStrings) => string;

function MessageScreen({ illustration, title, subtitle, action, onAction, testid }: {
	illustration: ReactNode;
	title: Localized;
	subtitle: Localized;
	action: Localized;
	onAction: () => void;
	testid?: string;
}) {
	const s = useVerifyStrings();
	const ref = useRef<HTMLButtonElement>(null);
	useEffect(() => { ref.current?.focus({ preventScroll: true }); }, []);
	return (
		<PersonaBody center>
			{illustration}
			<div className="mt-8"><PersonaTitle>{title(s)}</PersonaTitle></div>
			<PersonaSubtitle>{subtitle(s)}</PersonaSubtitle>
			<PersonaButton ref={ref} data-testid={testid} className="mt-8" onClick={onAction}>{action(s)}</PersonaButton>
		</PersonaBody>
	);
}

// ─── One step ────────────────────────────────────────────────────────────────

function baseAnswer(step: ProfileStepInput): QuestionAnswerData {
	return { kind: "ask", tool: PROFILE_STEP_TOOL, questionText: step.title, dontKnow: false, answers: [], answeredAt: new Date().toISOString() };
}

function StepScreen({ step, initial, onAnswer }: { step: ProfileStepInput; initial?: QuestionAnswerData; onAnswer: (answer: QuestionAnswerData) => void }) {
	const s = useVerifyStrings();
	const titleId = useId();
	const skip = () => onAnswer({ ...baseAnswer(step), dontKnow: true });
	return (
		<PersonaBody>
			<PersonaTitle id={titleId}>{step.title}</PersonaTitle>
			{step.subtitle && <PersonaSubtitle>{step.subtitle}</PersonaSubtitle>}
			<div className="mt-6">
				<StepControl step={step} initial={initial} onAnswer={onAnswer} />
			</div>
			{step.optional && step.widget !== "review" && <PersonaLink testid="verify-skip" onClick={skip}>{s.skip}</PersonaLink>}
		</PersonaBody>
	);
}

function StepControl({ step, initial, onAnswer }: { step: ProfileStepInput; initial?: QuestionAnswerData; onAnswer: (answer: QuestionAnswerData) => void }) {
	const withText = (text: string) => onAnswer({ ...baseAnswer(step), text });
	switch (step.widget) {
		case "name": return <NameControl step={step} initial={initial?.text} onSubmit={withText} />;
		case "country": return <CountryControl step={step} initial={initial?.text} onSubmit={withText} />;
		case "number": return <NumberControl step={step} initial={initial?.text} onSubmit={withText} />;
		case "school": return <SchoolControl step={step} initial={initial?.text} onSubmit={withText} />;
		case "text": return <TextControl step={step} initial={initial?.text} onSubmit={withText} />;
		case "long_text": return <LongTextControl step={step} initial={initial?.text} onSubmit={withText} />;
		case "single": case "multi": return <ChoiceControl step={step} initial={initial} onAnswer={onAnswer} />;
		case "files": return <FilesControl initial={initial?.text} onSubmit={withText} />;
		case "review": return <ReviewControl step={step} onAnswer={onAnswer} />;
	}
}

function useAutofocus<T extends HTMLElement>(): RefObject<T | null> {
	const ref = useRef<T>(null);
	useEffect(() => { ref.current?.focus({ preventScroll: true }); }, []);
	return ref;
}

function CountryControl({ step, initial, onSubmit }: { step: ProfileStepInput; initial?: string; onSubmit: (text: string) => void }) {
	// Client-only: the server's ICU names some regions differently, so a
	// server-rendered list would not hydrate.
	const [options, setOptions] = useState<CountryOption[]>([]);
	useEffect(() => { setOptions(countryOptions(localeForLanguage(step.language))); }, [step.language]);
	const [code, setCode] = useState("");
	useEffect(() => {
		if (initial && options.length) setCode((current) => current || (options.find((option) => option.english === initial)?.code ?? ""));
	}, [initial, options]);
	const s = useVerifyStrings();
	const ref = useAutofocus<HTMLSelectElement>();
	const chosen = options.find((option) => option.code === code);
	return (
		<form onSubmit={(e) => { e.preventDefault(); if (chosen) onSubmit(chosen.english); }}>
			<PersonaSelect ref={ref} aria-label={step.title} data-testid="verify-country" value={code} onChange={(e) => setCode(e.target.value)}>
				<option value="" disabled>{step.placeholder ?? s.selectCountry}</option>
				{options.map((option) => <option key={option.code} value={option.code}>{option.label}</option>)}
			</PersonaSelect>
			<PersonaButton type="submit" className="mt-4" disabled={!chosen} data-testid="verify-continue">{s.select}</PersonaButton>
		</form>
	);
}

function NumberControl({ step, initial, onSubmit }: { step: ProfileStepInput; initial?: string; onSubmit: (text: string) => void }) {
	const s = useVerifyStrings();
	const [value, setValue] = useState(initial ?? "");
	const ref = useAutofocus<HTMLInputElement>();
	const trimmed = value.trim();
	const parsed = /^-?\d+(\.\d+)?$/.test(trimmed) ? Number(trimmed) : NaN;
	const valid = Number.isFinite(parsed) && (step.min === undefined || parsed >= step.min) && (step.max === undefined || parsed <= step.max);
	const outOfRange = Number.isFinite(parsed) && !valid;
	return (
		<form onSubmit={(e) => { e.preventDefault(); if (valid) onSubmit(trimmed); }}>
			<PersonaInput ref={ref} aria-label={step.title} data-testid="verify-number" inputMode="decimal" autoComplete="off" placeholder={step.placeholder} value={value} onChange={(e) => setValue(e.target.value)} />
			{outOfRange && (
				<p className="mt-2 text-[13.5px] text-[#b53333] dark:text-[#e5786d]">
					{step.min !== undefined && step.max !== undefined ? s.numberBetween(step.min, step.max) : step.min !== undefined ? s.numberAtLeast(step.min) : s.numberAtMost(step.max!)}
				</p>
			)}
			<PersonaButton type="submit" className="mt-4" disabled={!valid} data-testid="verify-continue">{s.continue}</PersonaButton>
		</form>
	);
}

function TextControl({ step, initial, onSubmit, autoComplete = "off", maxLength, testid = "verify-text" }: {
	step: ProfileStepInput;
	initial?: string;
	onSubmit: (text: string) => void;
	autoComplete?: string;
	maxLength?: number;
	testid?: string;
}) {
	const s = useVerifyStrings();
	const [value, setValue] = useState(initial ?? "");
	const ref = useAutofocus<HTMLInputElement>();
	return (
		<form onSubmit={(e) => { e.preventDefault(); if (value.trim()) onSubmit(value.trim()); }}>
			<PersonaInput ref={ref} aria-label={step.title} data-testid={testid} autoComplete={autoComplete} maxLength={maxLength} placeholder={step.placeholder} value={value} onChange={(e) => setValue(e.target.value)} />
			<PersonaButton type="submit" className="mt-4" disabled={!value.trim()} data-testid="verify-continue">{s.continue}</PersonaButton>
		</form>
	);
}

const AVATAR_LINK = "cursor-pointer text-[14px] text-[#141413]/70 underline-offset-2 transition-colors hover:text-[#141413] hover:underline dark:text-[#f5f4ef]/70 dark:hover:text-[#f5f4ef]";

/**
 * The name screen with an optional avatar above the field (owner
 * 2026-12-06). The picked picture is prepared at once (square, 256px WebP)
 * and uploaded when the screen is submitted, together with the name the
 * answer carries; a failed upload keeps the learner on the screen.
 */
function NameControl({ step, initial, onSubmit }: { step: ProfileStepInput; initial?: string; onSubmit: (text: string) => void }) {
	const s = useVerifyStrings();
	const { profile } = useProfile();
	const [value, setValue] = useState(initial ?? profile.name ?? "");
	const [picture, setPicture] = useState<{ blob: Blob; url: string } | null>(null);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const fileRef = useRef<HTMLInputElement>(null);
	const ref = useAutofocus<HTMLInputElement>();
	useEffect(() => () => { if (picture) URL.revokeObjectURL(picture.url); }, [picture]);
	const pick = async (file: File | undefined) => {
		if (!file) return;
		setError(null);
		try {
			const blob = await prepareAvatar(file);
			setPicture({ blob, url: URL.createObjectURL(blob) });
		} catch { setError(s.avatarFailed); }
	};
	const submit = async () => {
		const name = value.trim();
		if (!name || busy) return;
		if (picture) {
			setBusy(true);
			try { await uploadAvatar(picture.blob); }
			catch { setError(s.avatarFailed); setBusy(false); return; }
			setBusy(false);
		}
		onSubmit(name);
	};
	const hasPicture = !!picture || !!profile.avatar;
	return (
		<form onSubmit={(e) => { e.preventDefault(); void submit(); }}>
			<div className="mb-4 flex items-center gap-3" data-testid="verify-avatar">
				<ProfileAvatar name={value || undefined} avatar={profile.avatar} preview={picture?.url} size={56} />
				<div className="flex flex-col items-start gap-1">
					<button type="button" data-testid="verify-avatar-choose" onClick={() => fileRef.current?.click()} className={AVATAR_LINK}>{hasPicture ? s.avatarChange : s.avatarAdd}</button>
					{picture && <button type="button" data-testid="verify-avatar-remove" onClick={() => setPicture(null)} className={AVATAR_LINK}>{s.avatarRemove}</button>}
				</div>
				<input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden data-testid="verify-avatar-file"
					onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; void pick(file); }} />
			</div>
			<PersonaInput ref={ref} aria-label={step.title} data-testid="verify-name" autoComplete="nickname" maxLength={PROFILE_NAME_MAX} placeholder={step.placeholder} value={value} onChange={(e) => setValue(e.target.value)} />
			{error && <p role="alert" className="mt-2 text-xs text-error">{error}</p>}
			<PersonaButton type="submit" className="mt-4" disabled={!value.trim() || busy} data-testid="verify-continue">{s.continue}</PersonaButton>
		</form>
	);
}

function LongTextControl({ step, initial, onSubmit }: { step: ProfileStepInput; initial?: string; onSubmit: (text: string) => void }) {
	const s = useVerifyStrings();
	const [value, setValue] = useState(initial ?? "");
	const ref = useAutofocus<HTMLTextAreaElement>();
	return (
		<form onSubmit={(e) => { e.preventDefault(); if (value.trim()) onSubmit(value.trim()); }}>
			<PersonaTextarea
				ref={ref}
				aria-label={step.title}
				data-testid="verify-long-text"
				placeholder={step.placeholder}
				value={value}
				onChange={(e) => setValue(e.target.value)}
				onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && value.trim()) { e.preventDefault(); onSubmit(value.trim()); } }}
			/>
			<PersonaButton type="submit" className="mt-4" disabled={!value.trim()} data-testid="verify-continue">{s.continue}</PersonaButton>
		</form>
	);
}

/** A choice list. With `other`, a last row opens a one-line box on the
 *  same screen (owner 2026-12-06: learners would rather tap than type); its
 *  words go back in the answer's `other`. */
function ChoiceControl({ step, initial, onAnswer }: { step: ProfileStepInput; initial?: QuestionAnswerData; onAnswer: (answer: QuestionAnswerData) => void }) {
	const s = useVerifyStrings();
	const options = step.options ?? [];
	const otherLabel = step.other?.trim() || undefined;
	const otherIndex = otherLabel ? options.length + 1 : 0;
	const multi = step.widget === "multi";
	const [selected, setSelected] = useState<ReadonlySet<number>>(() => new Set((initial?.answers ?? []).map((entry) => entry.index)));
	const [otherText, setOtherText] = useState(initial?.other ?? "");
	const otherRef = useRef<HTMLInputElement>(null);
	const otherOpen = otherIndex > 0 && selected.has(otherIndex);
	useEffect(() => { if (otherOpen) otherRef.current?.focus({ preventScroll: true }); }, [otherOpen]);
	const rows = [
		...options.map((option) => ({ label: option.label, value: option.value ?? option.label, description: option.description })),
		...(otherLabel ? [{ label: otherLabel, value: otherLabel, description: undefined }] : []),
	];
	const answerWith = (indices: readonly number[]) => onAnswer({
		...baseAnswer(step),
		options: rows.map((row, i) => ({ index: i + 1, label: row.label })),
		answers: indices.map((index) => ({ index, label: rows[index - 1]!.label, value: rows[index - 1]!.value })),
		...(indices.includes(otherIndex) && otherText.trim() ? { other: otherText.trim() } : {}),
	});
	const ready = selected.size > 0 && (!otherOpen || otherText.trim().length > 0);
	const submit = () => { if (ready) answerWith([...selected].sort((a, b) => a - b)); };
	return (
		<div>
			<div role={multi ? "group" : "list"} aria-label={step.title} className="flex flex-col gap-2">
				{rows.map((row, i) => (
					<PersonaChoice
						key={`${i}:${row.label}`}
						label={row.label}
						description={row.description}
						mode={multi ? "multi" : "single"}
						selected={selected.has(i + 1)}
						testid={i + 1 === otherIndex ? "verify-choice-other" : `verify-choice-${i + 1}`}
						onClick={() => {
							if (!multi) {
								if (i + 1 === otherIndex) setSelected(new Set([otherIndex]));
								else answerWith([i + 1]);
								return;
							}
							setSelected((current) => {
								const next = new Set(current);
								if (next.has(i + 1)) next.delete(i + 1); else next.add(i + 1);
								return next;
							});
						}}
					/>
				))}
			</div>
			{otherOpen && (
				<form className="mt-3" onSubmit={(e) => { e.preventDefault(); submit(); }}>
					<PersonaInput
						ref={otherRef}
						aria-label={otherLabel}
						data-testid="verify-other-text"
						autoComplete="off"
						placeholder={s.otherPlaceholder}
						value={otherText}
						onChange={(e) => setOtherText(e.target.value)}
					/>
				</form>
			)}
			{(multi || otherOpen) && (
				<PersonaButton className="mt-5" disabled={!ready} data-testid="verify-continue" onClick={submit}>
					{s.continue}
				</PersonaButton>
			)}
		</div>
	);
}

/** A school name with suggestions from the bundled lists (schools.ts) as
 *  the learner types: picking one answers with it, and "Use …" answers
 *  with exactly what was typed (a school the lists don't have). */
function SchoolControl({ step, initial, onSubmit }: { step: ProfileStepInput; initial?: string; onSubmit: (text: string) => void }) {
	const s = useVerifyStrings();
	const locale = localeForLanguage(step.language);
	const listId = useId();
	const ref = useAutofocus<HTMLInputElement>();
	const [value, setValue] = useState(initial ?? "");
	const [schools, setSchools] = useState<Awaited<ReturnType<typeof loadSchools>> | null>(null);
	const [active, setActive] = useState(-1);
	useEffect(() => {
		let live = true;
		loadSchools().then((list) => { if (live) setSchools(list); }).catch(() => { /* typed text still works */ });
		return () => { live = false; };
	}, []);
	const typed = value.trim();
	const suggestions = useMemo(() => (schools ? matchSchools(schools, typed, locale) : []), [schools, typed, locale]);
	const exact = suggestions.some((suggestion) => suggestion.name.toLowerCase() === typed.toLowerCase());
	const rows: Array<{ name: string; place: string; typed?: boolean }> = [
		...suggestions,
		...(typed && !exact ? [{ name: s.useTyped(typed), place: s.notListed, typed: true }] : []),
	];
	const pick = (index: number) => {
		const row = rows[index];
		if (row) onSubmit(row.typed ? typed : row.name);
	};
	return (
		<div>
			<PersonaInput
				ref={ref}
				role="combobox"
				aria-label={step.title}
				aria-expanded={rows.length > 0}
				aria-controls={listId}
				aria-autocomplete="list"
				aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
				data-testid="verify-school"
				autoComplete="off"
				placeholder={step.placeholder ?? s.schoolPlaceholder}
				value={value}
				onChange={(e) => { setValue(e.target.value); setActive(-1); }}
				onKeyDown={(e) => {
					if (e.nativeEvent.isComposing) return;
					if (e.key === "ArrowDown" && rows.length) { e.preventDefault(); setActive((i) => (i + 1) % rows.length); }
					else if (e.key === "ArrowUp" && rows.length) { e.preventDefault(); setActive((i) => (i <= 0 ? rows.length - 1 : i - 1)); }
					else if (e.key === "Enter") {
						e.preventDefault();
						if (active >= 0) pick(active);
						else if (typed) onSubmit(suggestions.find((suggestion) => suggestion.name.toLowerCase() === typed.toLowerCase())?.name ?? typed);
					}
				}}
			/>
			{rows.length > 0 && (
				<ul id={listId} role="listbox" aria-label={s.schoolSuggestions} className="mt-2 flex flex-col gap-1.5">
					{rows.map((row, i) => (
						<li
							key={`${i}:${row.name}`}
							id={`${listId}-${i}`}
							role="option"
							aria-selected={i === active}
							data-testid={row.typed ? "verify-school-typed" : `verify-school-${i + 1}`}
							onMouseDown={(e) => e.preventDefault()}
							onMouseEnter={() => setActive(i)}
							onClick={() => pick(i)}
							className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-[8px] border px-4 py-2.5 transition-colors ${
								i === active
									? "border-[#141413] bg-white dark:border-[#f5f4ef] dark:bg-[#30302e]"
									: "border-[#dedcd1] bg-white dark:border-[#3e3d39] dark:bg-[#30302e]"
							}`}
						>
							<span className="min-w-0 flex-1">
								<span className={`block truncate text-[15px] leading-snug ${row.typed ? "text-[#3d3d3a] dark:text-[#c2c0b6]" : "text-[#141413] dark:text-[#f5f4ef]"}`}>{row.name}</span>
								{row.place && <span className="mt-0.5 block truncate text-[12.5px] leading-snug text-[#6b6a65] dark:text-[#9c9a92]">{row.place}</span>}
							</span>
						</li>
					))}
				</ul>
			)}
		</div>
	);
}

/** Files and folders through the desktop bridge (the composer's paperclip
 *  rules: a file without a usable path is skipped, never guessed). The
 *  answer is one quoted path per line. */
function FilesControl({ initial, onSubmit }: { initial?: string; onSubmit: (text: string) => void }) {
	const [paths, setPaths] = useState<string[]>(() => (initial ?? "").split("\n").map((line) => line.trim().replace(/^`+ ?| ?`+$/g, "")).filter(Boolean));
	const s = useVerifyStrings();
	const [notice, setNotice] = useState("");
	const pickerRef = useRef<HTMLInputElement>(null);
	const desktop = typeof window !== "undefined" && Boolean(window.lh?.getPathForFile);
	const add = (more: readonly string[]) => setPaths((current) => [...current, ...more.filter((path) => !current.includes(path))]);
	const chooseFolder = async () => {
		const choose = window.lh?.chooseAttachmentFolder;
		if (!choose) return;
		setNotice("");
		try {
			const chosen = await choose();
			if (chosen !== null) add([directoryReferencePath(chosen)]);
		} catch { setNotice(s.folderError); }
	};
	return (
		<div>
			<input
				ref={pickerRef}
				type="file"
				multiple
				hidden
				onChange={(e) => {
					const resolve = window.lh?.getPathForFile;
					if (resolve && e.currentTarget.files) {
						const { paths: picked, skipped } = pathsForFiles(e.currentTarget.files, resolve);
						add(picked);
						setNotice(skipped ? s.filesSkipped(skipped) : "");
					}
					e.currentTarget.value = "";
				}}
			/>
			<div className="flex flex-col gap-2">
				<PickRow icon={<FileIcon className="size-[18px]" strokeWidth={1.7} />} label={s.uploadFiles} disabled={!desktop} testid="verify-pick-files" onClick={() => pickerRef.current?.click()} />
				<PickRow icon={<FolderIcon className="size-[18px]" strokeWidth={1.7} />} label={s.chooseFolder} disabled={!desktop} testid="verify-pick-folder" onClick={() => void chooseFolder()} />
			</div>
			{!desktop && <p className="mt-3 text-[13.5px] text-[#6b6a65] dark:text-[#9c9a92]">{s.desktopOnly}</p>}
			{notice && <p role="status" className="mt-3 text-[13.5px] text-[#6b6a65] dark:text-[#9c9a92]">{notice}</p>}
			{paths.length > 0 && (
				<ul aria-label={s.chosen} className="mt-4 flex flex-col gap-1.5">
					{paths.map((path) => (
						<li key={path} className="flex items-center gap-2.5 rounded-[8px] bg-[#f0eee6] px-3 py-2 text-[14px] text-[#141413] dark:bg-[#30302e] dark:text-[#f5f4ef]">
							<PaperclipIcon aria-hidden="true" className="size-3.5 shrink-0 text-[#6b6a65] dark:text-[#9c9a92]" />
							<span className="min-w-0 flex-1 truncate" title={path}>{filePathLabel(path)}</span>
							<button type="button" aria-label={s.remove(filePathLabel(path))} onClick={() => setPaths((current) => current.filter((entry) => entry !== path))} className="flex size-6 cursor-pointer items-center justify-center rounded text-[#6b6a65] hover:bg-black/5 dark:text-[#9c9a92] dark:hover:bg-white/10">
								<XIcon className="size-3.5" />
							</button>
						</li>
					))}
				</ul>
			)}
			<PersonaButton className="mt-5" disabled={paths.length === 0} data-testid="verify-continue" onClick={() => onSubmit(paths.map((path) => quoteFilePath(path)).join("\n"))}>
				Continue
			</PersonaButton>
		</div>
	);
}

function PickRow({ icon, label, disabled, onClick, testid }: { icon: ReactNode; label: string; disabled: boolean; onClick: () => void; testid: string }) {
	return (
		<button
			type="button"
			data-testid={testid}
			disabled={disabled}
			onClick={onClick}
			className="flex h-14 w-full cursor-pointer items-center gap-3 rounded-[8px] border border-[#dedcd1] bg-white px-4 text-left text-[16px] text-[#141413] transition-colors hover:border-[#c9c6ba] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#141413] disabled:cursor-default disabled:opacity-45 disabled:hover:bg-white dark:border-[#3e3d39] dark:bg-[#30302e] dark:text-[#f5f4ef] dark:hover:border-[#55534e] dark:focus-visible:outline-[#f5f4ef]"
		>
			<span aria-hidden="true" className="text-[#3d3d3a] dark:text-[#d6d4cb]">{icon}</span>
			{label}
		</button>
	);
}

function ReviewControl({ step, onAnswer }: { step: ProfileStepInput; onAnswer: (answer: QuestionAnswerData) => void }) {
	const s = useVerifyStrings();
	const [correcting, setCorrecting] = useState(false);
	const [corrections, setCorrections] = useState("");
	const confirmRef = useAutofocus<HTMLButtonElement>();
	const correctionsRef = useRef<HTMLTextAreaElement>(null);
	useEffect(() => { if (correcting) correctionsRef.current?.focus({ preventScroll: true }); }, [correcting]);
	return (
		<div>
			<div className="flex flex-col gap-5">
				{(step.review ?? []).map((group, gi) => (
					<section key={`${gi}:${group.topic}`} aria-label={group.topic}>
						<h2 className="text-[11.5px] font-semibold tracking-[0.08em] text-[#6b6a65] uppercase dark:text-[#9c9a92]">{group.topic}</h2>
						<ul className="mt-2 bg-white dark:bg-[#30302e] divide-y divide-[#e6e3d8] rounded-[8px] border border-[#dedcd1] dark:divide-[#3e3d39] dark:border-[#3e3d39]">
							{group.entries.map((entry, ei) => (
								<li key={ei} className="px-4 py-3 text-[15px] leading-[1.45] text-[#141413] dark:text-[#f5f4ef]">{entry}</li>
							))}
						</ul>
					</section>
				))}
			</div>
			{!correcting ? (
				<>
					<PersonaButton
						ref={confirmRef}
						className="mt-6"
						data-testid="verify-confirm"
						onClick={() => onAnswer({ ...baseAnswer(step), answers: [{ index: 1, label: "Confirm", value: "confirm" }] })}
					>
						{s.confirm}
					</PersonaButton>
					<PersonaLink testid="verify-correct" onClick={() => setCorrecting(true)}>{s.notRight}</PersonaLink>
				</>
			) : (
				<form className="mt-6" onSubmit={(e) => { e.preventDefault(); if (corrections.trim()) onAnswer({ ...baseAnswer(step), text: corrections.trim() }); }}>
					<PersonaTextarea
						ref={correctionsRef}
						aria-label={s.correctionsLabel}
						data-testid="verify-corrections"
						placeholder={s.correctionsPlaceholder}
						value={corrections}
						onChange={(e) => setCorrections(e.target.value)}
					/>
					<PersonaButton type="submit" className="mt-4" disabled={!corrections.trim()} data-testid="verify-send-corrections">{s.sendCorrections}</PersonaButton>
					<PersonaLink onClick={() => setCorrecting(false)}>{s.cancel}</PersonaLink>
				</form>
			)}
		</div>
	);
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Did the run save anything? A memory_commit result with at least one
 *  applied operation (server/memory.ts savedToMemory, the same rule). */
function savedToMemory(messages: readonly LhMessage[]): boolean {
	return messages.some((message) => {
		if (message.role !== "toolResult" || message.toolName !== "memory_commit") return false;
		const details = message.details as { ok?: boolean; results?: Array<{ ok?: boolean }> } | undefined;
		return !!details?.ok && Array.isArray(details.results) && details.results.some((result) => result?.ok);
	});
}

/** The language of the newest step the agent wrote (for the footer while
 *  it is working on the next one). */
function lastLanguage(messages: readonly LhMessage[]): string | undefined {
	for (let i = messages.length - 1; i >= 0; i--) {
		const message = messages[i]!;
		if (message.role !== "assistant") continue;
		for (let j = message.content.length - 1; j >= 0; j--) {
			const block = message.content[j]!;
			if (block.type === "toolCall" && block.name === PROFILE_STEP_TOOL) {
				const language = (block.arguments as { language?: unknown } | undefined)?.language;
				if (typeof language === "string" && language.trim()) return language.trim();
			}
		}
	}
	return undefined;
}

/** The page covers the whole window: the sidebar beside the content goes
 *  inert while it is shown (Tab and screen readers stay in the flow). */
function useInertOutside(rootRef: RefObject<HTMLElement | null>) {
	useLayoutEffect(() => {
		const touched: Array<[Element, boolean]> = [];
		for (let node = rootRef.current; node && node.parentElement && node !== document.body; node = node.parentElement) {
			for (const sibling of Array.from(node.parentElement.children)) {
				if (sibling === node || sibling.tagName !== "ASIDE") continue;
				touched.push([sibling, sibling.hasAttribute("inert")]);
				sibling.setAttribute("inert", "");
			}
		}
		return () => { for (const [element, was] of touched) if (!was) element.removeAttribute("inert"); };
	}, [rootRef]);
}
