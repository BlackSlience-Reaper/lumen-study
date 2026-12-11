import type { PluginFrontendContext, PluginSettingsRow, PluginWidgetHandle } from "lumen-study-plugin-api";
import type { ClientState, ClientStore } from "./client-state.ts";
import { language, onLanguage, t } from "./i18n.ts";
import type { RuntimeStatus } from "./runtime-report.ts";
import { FONT_SIZE_MAX, FONT_SIZE_MIN, INDENT_WIDTHS, LANGUAGE_IDS, LANGUAGE_NAMES, OVERRIDE_MAX_LENGTH, TIMEOUT_MAX, TIMEOUT_MIN, type LanguageId } from "./settings.ts";

type Ui = Pick<PluginFrontendContext["ui"], "mountSettingsRows" | "mountButton">;

/** The backend's probe reasons (also read by the model) in the interface language. */
function runtimeReason(reason: string): string {
  const s = t();
  if (/Microsoft Store placeholder/.test(reason)) return s.storePlaceholder;
  if (language() !== "zh") return reason;
  if (reason === "unrecognized version output") return s.reasonUnrecognized;
  if (reason === "did not answer within 20 seconds") return s.reasonTimeout;
  if (reason === "aborted") return s.reasonAborted;
  const exit = /^exited with code (\S+?)(?:: ([\s\S]*))?$/.exec(reason);
  if (exit) return s.reasonExit(exit[1]!, exit[2] ?? "");
  const typescript = /^(.*) cannot run TypeScript$/.exec(reason);
  if (typescript) return s.reasonNoTypeScript(typescript[1]!);
  return reason;
}

function runtimeDescription(entry: RuntimeStatus | undefined, state: ClientState): string {
  const s = t();
  if (!entry) return state.detecting ? s.detecting : s.runtimesNever;
  const zh = language() === "zh";
  const unusable = entry.unusable.map(item => {
    const reason = runtimeReason(item.reason);
    return zh ? `${item.command}（${reason}）` : `${item.command} (${reason})`;
  });
  const parts: string[] = [];
  if (entry.status === "found") {
    parts.push(entry.override ? s.runtimeOverride(entry.version ?? "") : s.runtimeFound(entry.command ?? "", entry.version ?? ""));
    if (entry.batch) parts.push(s.runtimeBatch);
  } else parts.push(entry.override ? s.runtimeOverrideMissing : s.runtimeMissing);
  if (unusable.length) parts.push(s.runtimeUnusable(unusable.join(zh ? "、" : "; ")));
  return parts.join(" · ");
}

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(language() === "zh" ? "zh-CN" : "en", { dateStyle: "short", timeStyle: "short" });
}

/** The plugin's settings page: four groups of native rows plus the runtime list. */
export function mountSettingsPage(container: HTMLElement, signal: AbortSignal, store: ClientStore, ui: Ui): () => void {
  const document = container.ownerDocument;
  const root = document.createElement("div");
  root.className = "lh-coding-settings";
  container.append(root);
  const handles: PluginWidgetHandle<unknown>[] = [];
  const set = (key: string) => async (value: unknown) => { await store.set({ [key]: value }); };

  const group = (title: () => string, hint?: () => string) => {
    const section = document.createElement("section");
    section.className = "lh-coding-settings__group";
    const head = document.createElement("div");
    head.className = "lh-coding-settings__head";
    const text = document.createElement("div");
    const label = document.createElement("p");
    label.className = "lh-coding-settings__label";
    const note = document.createElement("p");
    note.className = "lh-coding-settings__hint";
    text.append(label, note);
    head.append(text);
    const card = document.createElement("div");
    card.className = "lh-coding-settings__card";
    section.append(head, card);
    root.append(section);
    const paint = () => {
      label.textContent = title();
      note.textContent = hint?.() ?? "";
      note.hidden = !note.textContent;
    };
    return { head, card, paint };
  };

  const runtimeGroup = group(() => t().groupRuntimes, () => {
    const state = store.get();
    if (state.detecting && !state.runtimes) return t().runtimesDetecting;
    return state.runtimes ? t().runtimesHint(formatTime(state.runtimes.detectedAt)) : t().runtimesNever;
  });
  const actions = document.createElement("div");
  actions.className = "lh-coding-settings__action";
  runtimeGroup.head.append(actions);
  const redetect = ui.mountButton(actions, {
    label: t().redetect, variant: "outline", size: "sm",
    async onClick() { await store.redetect(); },
  }, { signal });
  handles.push(redetect as PluginWidgetHandle<unknown>);

  const runtimeRows = (state: ClientState): PluginSettingsRow[] => LANGUAGE_IDS.map((id: LanguageId) => ({
    key: `runtime-${id}`,
    type: "text" as const,
    label: LANGUAGE_NAMES[id],
    description: runtimeDescription(state.runtimes?.languages.find(entry => entry.language === id), state),
    value: state.settings.runtimeOverrides[id] ?? "",
    validate: (value: string) => value.length > OVERRIDE_MAX_LENGTH || /[\r\n]/.test(value) ? t().tooLong : undefined,
    async onChange(value: string) { await store.set({ runtimeOverride: { language: id, command: value } }); },
  }));

  const s = () => t();
  const questionRows = (state: ClientState): PluginSettingsRow[] => [
    {
      key: "defaultLanguage", type: "dropdown", label: s().defaultLanguage, description: s().defaultLanguageHint,
      value: state.settings.defaultLanguage,
      options: [{ value: "auto", label: s().followTopic }, ...LANGUAGE_IDS.map(id => ({ value: id, label: LANGUAGE_NAMES[id] }))],
      onChange: set("defaultLanguage"),
    },
    {
      key: "frequency", type: "dropdown", label: s().frequency, description: s().frequencyHint, value: state.settings.frequency,
      options: [{ value: "off", label: s().frequencyOff }, { value: "few", label: s().frequencyFew }, { value: "medium", label: s().frequencyMedium }, { value: "many", label: s().frequencyMany }],
      onChange: set("frequency"),
    },
    {
      key: "starter", type: "dropdown", label: s().starter, description: s().starterHint, value: state.settings.starter,
      options: [
        { value: "auto", label: s().starterAuto }, { value: "blank", label: s().starterBlank }, { value: "signature", label: s().starterSignature },
        { value: "key-lines", label: s().starterKeyLines }, { value: "fix-bug", label: s().starterFixBug },
      ],
      onChange: set("starter"),
    },
    { key: "examples", type: "toggle", label: s().examples, description: s().examplesHint, value: state.settings.examples, onChange: set("examples") },
  ];
  const editorRows = (state: ClientState): PluginSettingsRow[] => [
    {
      key: "indentWidth", type: "dropdown", label: s().indentWidth, value: String(state.settings.indentWidth),
      options: INDENT_WIDTHS.map(width => ({ value: String(width), label: String(width) })),
      async onChange(value: string) { await store.set({ indentWidth: Number(value) }); },
    },
    { key: "indentWithTabs", type: "toggle", label: s().indentWithTabs, value: state.settings.indentWithTabs, onChange: set("indentWithTabs") },
    { key: "fontSize", type: "slider", label: s().fontSize, description: `${FONT_SIZE_MIN}–${FONT_SIZE_MAX} px`, value: state.settings.fontSize, min: FONT_SIZE_MIN, max: FONT_SIZE_MAX, step: 1, onChange: set("fontSize") },
    { key: "syntaxHints", type: "toggle", label: s().syntaxHints, value: state.settings.syntaxHints, onChange: set("syntaxHints") },
    { key: "closeBrackets", type: "toggle", label: s().closeBrackets, value: state.settings.closeBrackets, onChange: set("closeBrackets") },
  ];
  const runningRows = (state: ClientState): PluginSettingsRow[] => [
    {
      key: "testTimeoutSeconds", type: "number", label: s().timeout, description: s().timeoutHint, value: state.settings.testTimeoutSeconds,
      min: TIMEOUT_MIN, max: TIMEOUT_MAX, step: 1,
      validate: (value: number) => Number.isSafeInteger(value) ? undefined : `${TIMEOUT_MIN}–${TIMEOUT_MAX}`,
      onChange: set("testTimeoutSeconds"),
    },
    { key: "expandOutputOnFailure", type: "toggle", label: s().expandOutput, value: state.settings.expandOutputOnFailure, onChange: set("expandOutputOnFailure") },
    { key: "trialRun", type: "toggle", label: s().trialRun, description: s().trialRunHint, value: state.settings.trialRun, onChange: set("trialRun") },
  ];
  const commandRows = (state: ClientState): PluginSettingsRow[] => [
    { key: "commandAutoApprove", type: "toggle", label: s().autoApprove, description: s().autoApproveHint, value: state.settings.commandAutoApprove, onChange: set("commandAutoApprove") },
  ];

  const sections = [
    { section: runtimeGroup, rows: runtimeRows },
    { section: group(() => t().groupQuestions), rows: questionRows },
    { section: group(() => t().groupEditor), rows: editorRows },
    { section: group(() => t().groupRunning), rows: runningRows },
    { section: group(() => t().groupCommands), rows: commandRows },
  ].map(({ section, rows }) => {
    section.paint();
    const handle = ui.mountSettingsRows(section.card, { rows: rows(store.get()) }, { signal });
    handles.push(handle as PluginWidgetHandle<unknown>);
    return { section, rows, handle };
  });

  const render = (state: ClientState) => {
    for (const { section, rows, handle } of sections) {
      section.paint();
      handle.update({ rows: rows(state) });
    }
    redetect.update({ label: state.detecting ? t().detecting : t().redetect, disabled: state.detecting });
  };
  const unsubscribe = store.subscribe(render);
  // The page stays mounted across an interface language change: repaint it in place.
  const offLanguage = onLanguage(() => render(store.get()));
  render(store.get());

  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    signal.removeEventListener("abort", dispose);
    unsubscribe();
    offLanguage();
    for (const handle of handles) { try { handle.dispose(); } catch { /* Keep releasing the rest. */ } }
    root.remove();
  };
  if (signal.aborted) dispose();
  else signal.addEventListener("abort", dispose, { once: true });
  return dispose;
}
