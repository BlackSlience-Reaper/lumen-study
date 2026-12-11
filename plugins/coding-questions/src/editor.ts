import { Compartment, EditorState, type Extension } from "@codemirror/state";
import { drawSelection, EditorView, keymap, lineNumbers } from "@codemirror/view";
import { standardKeymap, history, historyKeymap, indentMore, insertNewlineAndIndent } from "@codemirror/commands";
import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { bracketMatching, indentUnit, LanguageDescription, syntaxHighlighting, type LanguageSupport } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { oneDarkHighlightStyle } from "@codemirror/theme-one-dark";
import type { PluginFrontendContext, PluginQuestionAnswerState, PluginQuestionEditorHandle, PluginQuestionEditorProps, PluginProblemEditorHandle, PluginProblemEditorProps } from "lumen-study-plugin-api";
import type { ClientStore } from "./client-state.ts";
import { isReady, normalizeLineEndings, type CodingPayload, type CodingQuestionPayload } from "./contract.ts";
import { supportsSyntaxDiagnostics, syntaxDiagnosticsExtension } from "./diagnostics.ts";
import { t } from "./i18n.ts";
import { mountTestResult } from "./result-view.ts";
import { DEFAULT_SETTINGS, type Settings } from "./settings.ts";
import { readTestResult, type CodingTests } from "./test-result.ts";

export function findLanguage(name: string): LanguageDescription | null {
  return LanguageDescription.matchLanguageName(languages, name.trim(), false);
}

function codeFromAnswer(answer: PluginQuestionAnswerState): string {
  if (answer.status === "empty") return "";
  if (typeof answer.value !== "string") throw new Error("Coding answers must be strings.");
  return normalizeLineEndings(answer.value);
}

/** What editors need from the plugin activation; absent in isolated tests. */
export type EditorEnvironment = {
  store?: ClientStore;
  ui?: Pick<PluginFrontendContext["ui"], "mountBadge">;
};

type EditorPrefs = Pick<Settings, "indentWidth" | "indentWithTabs" | "fontSize" | "syntaxHints" | "closeBrackets">;

const prefsOf = (environment: EditorEnvironment): EditorPrefs => environment.store?.get().settings ?? DEFAULT_SETTINGS;

function indentExtensions(prefs: EditorPrefs): Extension {
  return [EditorState.tabSize.of(prefs.indentWidth), indentUnit.of(prefs.indentWithTabs ? "\t" : " ".repeat(prefs.indentWidth))];
}

/** Every editor is owned by one host mount; no global editor or plugin draft store. */
function createCodeView(container: HTMLElement, language: string, code: string, active: boolean, environment: EditorEnvironment, onChange?: (code: string) => void) {
  const document = container.ownerDocument;
  const frame = document.createElement("div");
  frame.className = "lh-coding-question";
  const header = document.createElement("div");
  header.className = "lh-coding-question__header";
  const label = document.createElement("span");
  label.textContent = language;
  const tools = document.createElement("span");
  tools.className = "lh-coding-question__tools";
  const status = document.createElement("span");
  status.setAttribute("role", "status");
  tools.append(status);
  header.append(label, tools);
  frame.append(header);
  container.append(frame);

  let disposed = false;
  let applyingControlledUpdate = false;
  let prefs = prefsOf(environment);
  let support: LanguageSupport | undefined;
  let languageName: string | undefined;
  const editable = new Compartment();
  const languageSupport = new Compartment();
  const indentation = new Compartment();
  const brackets = new Compartment();
  const reservedKeys = new Set(["Tab", "Shift-Tab", "Enter", "Shift-Enter", "Mod-Enter", "Escape"]);
  const languageExtensions = (): Extension => support ? [
    // Catalog support may include tag insertion, completion keymaps or other
    // editing helpers. Install only its language/parser, never those extras.
    support.language,
    ...(onChange && prefs.syntaxHints && languageName && supportsSyntaxDiagnostics(languageName) ? [syntaxDiagnosticsExtension()] : []),
  ] : [];
  const bracketExtensions = (): Extension => onChange && prefs.closeBrackets ? [closeBrackets(), keymap.of(closeBracketsKeymap)] : [];
  frame.style.setProperty("--lh-coding-font-size", `${prefs.fontSize}px`);
  const view = new EditorView({
    parent: frame,
    state: EditorState.create({
      doc: normalizeLineEndings(code),
      extensions: [
        lineNumbers(),
        history(),
        drawSelection(),
        bracketMatching(),
        indentation.of(indentExtensions(prefs)),
        brackets.of(bracketExtensions()),
        syntaxHighlighting(oneDarkHighlightStyle),
        EditorView.contentAttributes.of({ "aria-label": onChange ? t().codeAnswer : t().submittedCode }),
        editable.of([EditorState.readOnly.of(!active), EditorView.editable.of(active)]),
        languageSupport.of([]),
        keymap.of([...standardKeymap, ...historyKeymap].filter(binding => ![binding.key, binding.mac, binding.win, binding.linux].some(key => key !== undefined && reservedKeys.has(key)))),
        EditorView.updateListener.of(update => {
          if (update.docChanged && !disposed && !applyingControlledUpdate && onChange) onChange(update.state.doc.toString());
        }),
      ],
    }),
  });

  const languageDescription = findLanguage(language);
  if (!languageDescription) status.textContent = t().plainText;
  else {
    status.textContent = t().loadingHighlighting;
    void languageDescription.load().then(loaded => {
      if (disposed) return;
      support = loaded;
      languageName = languageDescription.name;
      view.dispatch({ effects: languageSupport.reconfigure(languageExtensions()) });
      status.textContent = "";
    }).catch(() => {
      if (!disposed) status.textContent = t().plainText;
    });
  }

  // Editor settings apply to editors that are already open.
  const unsubscribe = environment.store?.subscribe(state => {
    if (disposed) return;
    const next = state.settings;
    const changed = (keys: (keyof EditorPrefs)[]) => keys.some(key => next[key] !== prefs[key]);
    const effects = [
      ...(changed(["indentWidth", "indentWithTabs"]) ? [indentation.reconfigure(indentExtensions(next))] : []),
    ];
    const reLanguage = changed(["syntaxHints"]);
    const reBrackets = changed(["closeBrackets"]);
    if (changed(["fontSize"])) frame.style.setProperty("--lh-coding-font-size", `${next.fontSize}px`);
    prefs = next;
    if (reLanguage) effects.push(languageSupport.reconfigure(languageExtensions()));
    if (reBrackets) effects.push(brackets.reconfigure(bracketExtensions()));
    if (effects.length) view.dispatch({ effects });
  });

  return {
    view,
    frame,
    tools,
    update(code: string, nextActive: boolean) {
      if (disposed) return;
      const nextCode = normalizeLineEndings(code);
      const codeChanged = view.state.doc.toString() !== nextCode;
      const activeChanged = active !== nextActive;
      if (!codeChanged && !activeChanged) return;
      applyingControlledUpdate = true;
      try {
        view.dispatch({
          ...(codeChanged ? { changes: { from: 0, to: view.state.doc.length, insert: nextCode } } : {}),
          ...(activeChanged ? { effects: editable.reconfigure([EditorState.readOnly.of(!nextActive), EditorView.editable.of(nextActive)]) } : {}),
        });
        active = nextActive;
      } finally { applyingControlledUpdate = false; }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      unsubscribe?.();
      view.destroy();
      frame.remove();
    },
  };
}

type TrialTarget = { kind: "question" | "problem"; id: string; tests: CodingTests | undefined };

/** The Try run button and its latest result, below the editor. */
function mountTrialRun(container: HTMLElement, editor: ReturnType<typeof createCodeView>, environment: EditorEnvironment, target: TrialTarget, isActive: () => boolean, signal: AbortSignal): { dispose: () => void; refresh: () => void } {
  const { store, ui } = environment;
  if (!store || !ui || !target.tests || !target.id) return { dispose() {}, refresh() {} };
  const document = container.ownerDocument;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "lh-coding-try";
  button.textContent = t().tryRun;
  button.title = t().tryRunTitle;
  const output = document.createElement("div");
  output.className = "lh-coding-trial";
  container.append(output);
  let running = false;
  let disposed = false;
  let resultCleanup: (() => void) | undefined;
  let resultScope: AbortController | undefined;
  const render = () => {
    const enabled = store.get().settings.trialRun;
    if (enabled && !button.isConnected) editor.tools.append(button);
    if (!enabled) button.remove();
    button.disabled = running || !isActive();
    button.textContent = running ? t().tryRunning : t().tryRun;
  };
  const clearResult = () => {
    resultScope?.abort();
    resultScope = undefined;
    try { resultCleanup?.(); } finally { resultCleanup = undefined; output.replaceChildren(); }
  };
  const run = async () => {
    if (running || disposed || !isActive()) return;
    running = true;
    render();
    try {
      const reply = await store.call<{ result: unknown; count: number }>("trial-run", { kind: target.kind, id: target.id, code: editor.view.state.doc.toString(), tests: target.tests });
      if (disposed) return;
      const result = readTestResult(reply.result);
      clearResult();
      const heading = document.createElement("span");
      heading.className = "lh-coding-trial__label";
      heading.textContent = t().tryRunResult(reply.count);
      const header = document.createElement("div");
      header.className = "lh-coding-trial__header";
      header.append(heading);
      output.append(header);
      if (result) {
        resultScope = new AbortController();
        resultCleanup = mountTestResult(output, ui, result, AbortSignal.any([signal, resultScope.signal]), header, store.get().settings.expandOutputOnFailure);
      }
    } catch (error) {
      if (disposed) return;
      clearResult();
      const message = document.createElement("p");
      message.className = "lh-coding-trial__error";
      message.setAttribute("role", "alert");
      message.textContent = `${t().tryRunFailed}: ${error instanceof Error ? error.message : String(error)}`;
      output.append(message);
    } finally {
      running = false;
      if (!disposed) render();
    }
  };
  button.addEventListener("click", () => { void run(); });
  const unsubscribe = store.subscribe(render);
  render();
  return {
    refresh() { if (!disposed) render(); },
    dispose() {
      if (disposed) return;
      disposed = true;
      unsubscribe();
      clearResult();
      button.remove();
      output.remove();
    },
  };
}

type CodeEditorProps = Pick<PluginQuestionEditorProps, "answer" | "active" | "signal" | "onChange"> & {
  readonly input: { payload: Pick<CodingPayload, "language" | "starterCode"> & { tests?: CodingTests } };
};

function mountCodeEditor(container: HTMLElement, props: CodeEditorProps, environment: EditorEnvironment, trial?: Omit<TrialTarget, "tests">): PluginQuestionEditorHandle {
  let disposed = false;
  let active = props.active;
  const initialCode = props.answer.status === "empty" ? normalizeLineEndings(props.input.payload.starterCode ?? "") : codeFromAnswer(props.answer);
  const publish = (code: string) => {
    if (!disposed && !props.signal.aborted) props.onChange({ status: isReady(code) ? "ready" : "unready", value: code });
  };
  const editor = createCodeView(container, props.input.payload.language, initialCode, active, environment, code => {
    if (active) publish(code);
  });
  const trialRun = trial
    ? mountTrialRun(container, editor, environment, { ...trial, tests: props.input.payload.tests }, () => active && !disposed, props.signal)
    : { dispose() {}, refresh() {} };
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    props.signal.removeEventListener("abort", dispose);
    try { trialRun.dispose(); } finally { editor.dispose(); }
  };
  if (props.signal.aborted) dispose();
  else {
    props.signal.addEventListener("abort", dispose, { once: true });
    publish(initialCode);
  }
  return {
    update(next) {
      if (disposed) return;
      active = next.active;
      editor.update(codeFromAnswer(next.answer), active);
      trialRun.refresh();
    },
    focus() { if (!disposed && active) editor.view.focus(); },
    handleKeyDown(key) {
      if (disposed || !active || props.signal.aborted) return "pass";
      if (key === "Tab") { indentMore(editor.view); return "handled"; }
      if (key === "Enter" || key === "Shift+Enter") { insertNewlineAndIndent(editor.view); return "handled"; }
      return "pass";
    },
    dispose,
  };
}

export function mountAnswerEditor(container: HTMLElement, props: PluginQuestionEditorProps<CodingQuestionPayload>, environment: EditorEnvironment = {}): PluginQuestionEditorHandle {
  return mountCodeEditor(container, props, environment, { kind: "question", id: props.questionId });
}

/** Adapt only the public controlled-state vocabulary; no fabricated question identity. */
export function mountSubmissionEditor(container: HTMLElement, props: PluginProblemEditorProps<CodingPayload>, environment: EditorEnvironment = {}): PluginProblemEditorHandle {
  const handle = mountCodeEditor(container, {
    input: props.input, signal: props.signal, active: props.active,
    answer: props.submission, onChange: props.onChange,
  }, environment, { kind: "problem", id: props.problemId });
  return {
    ...handle,
    update(next) { handle.update({ answer: next.submission, active: next.active }); },
  };
}

export function mountAnswered(container: HTMLElement, props: {
  readonly input: { payload: Pick<CodingPayload, "language"> };
  readonly signal: AbortSignal;
  readonly answer: string;
}, environment: EditorEnvironment = {}): () => void {
  const editor = createCodeView(container, props.input.payload.language, props.answer, false, environment);
  const dispose = () => {
    props.signal.removeEventListener("abort", dispose);
    editor.dispose();
  };
  if (props.signal.aborted) dispose();
  else props.signal.addEventListener("abort", dispose, { once: true });
  return dispose;
}
